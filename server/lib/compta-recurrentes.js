// T14 : fréquences hebdomadaire, mensuelle (défaut), trimestrielle (trimestres civils), annuelle : voir periodOf et docs/fonctionnalites/comptabilite.md.
// Comptabilité, lot 7 (suite) « Factures récurrentes mensuelles » (24 déc. 2026, demande de Gaspard) : un modèle (client, lignes, taxes, jour du mois 1 à 28) crée UN brouillon
// par mois, jamais autre chose : aucun envoi de courriel, aucune émission (le numéro F-AAAA-001 se prend à l'émission, un brouillon n'en consomme pas ; l'utilisateur émet lui-même).
// Génération idempotente à la lecture de la liste des factures : un modèle actif dont le jour est atteint et dont la période AAAA-MM n'est pas déjà générée donne un brouillon daté du jour
// prévu. La période est marquée par un UPDATE conditionnel (lastPeriod) dans la même transaction que l'insertion, et un index UNIQUE (recurrenteId, recPeriod) garantit zéro doublon ;
// un mois manqué ne rattrape rien (un seul brouillon, celui du mois courant) ; supprimer un brouillon ne le régénère pas. Montants en cents, taxes recalculées par le serveur.
// Tables : ON DELETE CASCADE vers users et activities (Loi 25), exportées sous la clé « compta ». Supprimer un modèle laisse les brouillons déjà créés (le lien est simplement retiré).
const db = require('../db');
const c = require('./compta');
const f = require('./compta-factures');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_recurrentes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  clientId INTEGER NOT NULL,
  lines TEXT NOT NULL,
  taxMode TEXT NOT NULL,
  day INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  lastPeriod TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_recurrentes_user ON compta_recurrentes(userId, activityId);
`);
// Colonnes de liaison sur compta_docs (migration idempotente) puis index unique de non-doublon.
const cols = db.prepare('PRAGMA table_info(compta_docs)').all().map((x) => x.name);
if (!cols.includes('recurrenteId')) db.exec('ALTER TABLE compta_docs ADD COLUMN recurrenteId INTEGER');
if (!cols.includes('recPeriod')) db.exec('ALTER TABLE compta_docs ADD COLUMN recPeriod TEXT');
// T14 (autres fréquences) : colonnes ajoutées à compta_recurrentes, migration idempotente sans destruction ; un modèle existant devient 'mensuelle' (valeur par défaut), rien d'autre ne change.
const rcols = db.prepare('PRAGMA table_info(compta_recurrentes)').all().map((x) => x.name);
if (!rcols.includes('freq')) db.exec("ALTER TABLE compta_recurrentes ADD COLUMN freq TEXT NOT NULL DEFAULT 'mensuelle'");
if (!rcols.includes('dow')) db.exec('ALTER TABLE compta_recurrentes ADD COLUMN dow INTEGER');
if (!rcols.includes('month')) db.exec('ALTER TABLE compta_recurrentes ADD COLUMN month INTEGER');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_compta_docs_rec ON compta_docs(recurrenteId, recPeriod) WHERE recurrenteId IS NOT NULL');

const fail = c.fail;
const FREQS = ['hebdomadaire', 'mensuelle', 'trimestrielle', 'annuelle'];
const p2 = (n) => String(n).padStart(2, '0');
const dn = (iso) => Math.round(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000); // numéro de jour (UTC, sans fuseau)
const fromDn = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
// Période courante d'une fréquence : clé (mensuelle 'AAAA-MM' inchangée, hebdomadaire 'AAAA-Snn' ISO 8601 lundi-dimanche, trimestrielle 'AAAA-Tn' civile, annuelle 'AAAA'), début et fin.
function periodOf(freq, t) {
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  if (freq === 'hebdomadaire') {
    const n = dn(t), mon = n - (((n + 3) % 7)), thu = mon + 3, ty = Number(fromDn(thu).slice(0, 4));
    return { key: ty + '-S' + p2(Math.floor((thu - dn(ty + '-01-01')) / 7) + 1), start: fromDn(mon), end: fromDn(mon + 6), mon };
  }
  if (freq === 'trimestrielle') { const q = Math.floor((m - 1) / 3); return { key: y + '-T' + (q + 1), start: y + '-' + p2(q * 3 + 1) + '-01', end: y + '-' + p2(q * 3 + 3) + '-31', q }; }
  if (freq === 'annuelle') return { key: String(y), start: y + '-01-01', end: y + '-12-31' };
  return { key: t.slice(0, 7), start: t.slice(0, 7) + '-01', end: t.slice(0, 7) + '-31' };
}
// Date prévue du brouillon dans la période courante.
function plannedDate(r, t) {
  const P = periodOf(r.freq, t);
  if (r.freq === 'hebdomadaire') return fromDn(P.mon + r.dow - 1);
  if (r.freq === 'trimestrielle') return t.slice(0, 4) + '-' + p2(P.q * 3 + r.month) + '-' + p2(r.day);
  if (r.freq === 'annuelle') return t.slice(0, 4) + '-' + p2(r.month) + '-' + p2(r.day);
  return t.slice(0, 7) + '-' + p2(r.day);
}
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function view(r) {
  const lines = JSON.parse(r.lines).map((l) => ({ description: l.description, qty: l.qtyMilli / 1000, unit: l.unitCents }));
  const cl = db.prepare('SELECT name FROM compta_clients WHERE id = ? AND userId = ? AND activityId = ?').get(r.clientId, r.userId, r.activityId);
  const sub = lines.reduce((s, l) => s + f.lineTotal(Math.round(l.qty * 1000), l.unit), 0);
  return { id: r.id, clientId: r.clientId, clientName: cl ? cl.name : '', lines, taxMode: r.taxMode, day: r.freq === 'hebdomadaire' ? null : r.day, freq: r.freq, dow: r.dow, month: r.month, active: r.active === 1, lastPeriod: r.lastPeriod, total: c.taxes(sub, r.taxMode).total };
}
function load(userId, aid, id) {
  const r = db.prepare('SELECT * FROM compta_recurrentes WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
  if (!r) fail(404, 'Facture récurrente introuvable.');
  return r;
}
function list(userId, aid) { return db.prepare('SELECT * FROM compta_recurrentes WHERE userId = ? AND activityId = ? ORDER BY id').all(userId, aid).map(view); }

// Création depuis une facture existante (brouillon ou émise) : client, taxes et lignes sont lus côté serveur ; le corps ne porte que le jour du mois.
function createFromInvoice(userId, aid, invoiceId, sch) {
  const d = f.loadDoc(userId, aid, invoiceId, 'inv'), v = f.docView(d);
  const cl = db.prepare('SELECT archived FROM compta_clients WHERE id = ? AND userId = ? AND activityId = ?').get(d.clientId, userId, aid);
  if (!cl) fail(404, 'Client introuvable.');
  if (cl.archived === 1) fail(409, 'Ce client est archivé.', 'client_archive');
  if (d.currency) fail(409, 'Une facture en devise étrangère ne peut pas devenir récurrente : le taux de change change d’une facture à l’autre.', 'facture_devise'); // T17
  const lines = v.lines.map((l) => ({ description: l.description, qtyMilli: Math.round(l.qty * 1000), unitCents: l.unit }));
  const r = db.prepare('INSERT INTO compta_recurrentes (userId, activityId, clientId, lines, taxMode, day, freq, dow, month, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, aid, d.clientId, JSON.stringify(lines), d.taxMode, sch.day, sch.freq, sch.dow, sch.month, new Date().toISOString());
  return view(load(userId, aid, Number(r.lastInsertRowid)));
}
function setActive(userId, aid, id, active) {
  load(userId, aid, id);
  db.prepare('UPDATE compta_recurrentes SET active = ? WHERE id = ? AND userId = ? AND activityId = ?').run(active ? 1 : 0, id, userId, aid);
  return view(load(userId, aid, id));
}
// Changement de fréquence : sans régénération indue. lastPeriod = clé de la nouvelle période courante si un brouillon de ce modèle est déjà daté dans cette période, sinon NULL.
function setSchedule(userId, aid, id, sch, today) {
  load(userId, aid, id);
  const t = today || c.today(), P = periodOf(sch.freq, t);
  const has = db.prepare('SELECT 1 FROM compta_docs WHERE recurrenteId = ? AND userId = ? AND activityId = ? AND date >= ? AND date <= ? LIMIT 1').get(id, userId, aid, P.start, P.end);
  db.prepare('UPDATE compta_recurrentes SET freq = ?, day = ?, dow = ?, month = ?, lastPeriod = ? WHERE id = ? AND userId = ? AND activityId = ?').run(sch.freq, sch.day, sch.dow, sch.month, has ? P.key : null, id, userId, aid);
  return view(load(userId, aid, id));
}
function setDay(userId, aid, id, day) {
  load(userId, aid, id);
  db.prepare('UPDATE compta_recurrentes SET day = ? WHERE id = ? AND userId = ? AND activityId = ?').run(day, id, userId, aid);
  return view(load(userId, aid, id));
}
function remove(userId, aid, id) {
  load(userId, aid, id);
  c.tx(() => {
    db.prepare('UPDATE compta_docs SET recurrenteId = NULL, recPeriod = NULL WHERE recurrenteId = ? AND userId = ? AND activityId = ?').run(id, userId, aid); // les brouillons restent
    db.prepare('DELETE FROM compta_recurrentes WHERE id = ? AND userId = ? AND activityId = ?').run(id, userId, aid);
  });
  return { ok: true };
}

// Génération de la période courante de chaque modèle (idempotente). `today` : AAAA-MM-JJ (défaut : aujourd'hui, fuseau de Toronto). Retourne le nombre de brouillons créés.
// Un seul brouillon par modèle et par période, jamais de rattrapage ; les clés ne se comparent qu'entre clés de même fréquence (mensuelle : ordre des chaînes comme avant ; autres : égalité).
function generate(userId, aid, today) {
  const t = today || c.today();
  const all = db.prepare('SELECT * FROM compta_recurrentes WHERE userId = ? AND activityId = ? AND active = 1 ORDER BY id').all(userId, aid);
  let made = 0;
  all.forEach((r) => {
    const P = periodOf(r.freq, t), date = plannedDate(r, t), monthly = r.freq === 'mensuelle';
    if (t < date) return;
    if (r.lastPeriod && (monthly ? r.lastPeriod >= P.key : r.lastPeriod === P.key)) return;
    try {
      c.tx(() => {
        const up = monthly
          ? db.prepare('UPDATE compta_recurrentes SET lastPeriod = ? WHERE id = ? AND (lastPeriod IS NULL OR lastPeriod < ?)').run(P.key, r.id, P.key)
          : db.prepare('UPDATE compta_recurrentes SET lastPeriod = ? WHERE id = ? AND (lastPeriod IS NULL OR lastPeriod <> ?)').run(P.key, r.id, P.key);
        if (up.changes === 0) return; // déjà générée (appel concurrent)
        const lines = JSON.parse(r.lines);
        const inv = f.insertDoc(userId, aid, 'inv', { clientId: r.clientId, date, dueDate: addDays(date, 30), taxMode: r.taxMode, notes: '', lines });
        db.prepare('UPDATE compta_docs SET recurrenteId = ?, recPeriod = ? WHERE id = ?').run(r.id, P.key, inv.id);
        made++;
      });
    } catch (e) { /* client archivé ou total invalide : rien n'est créé, la période n'est pas marquée */ }
  });
  return made;
}

module.exports = { list, createFromInvoice, setActive, setSchedule, setDay, remove, generate, FREQS };
