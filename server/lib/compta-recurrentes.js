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
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_compta_docs_rec ON compta_docs(recurrenteId, recPeriod) WHERE recurrenteId IS NOT NULL');

const fail = c.fail;
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function view(r) {
  const lines = JSON.parse(r.lines).map((l) => ({ description: l.description, qty: l.qtyMilli / 1000, unit: l.unitCents }));
  const cl = db.prepare('SELECT name FROM compta_clients WHERE id = ? AND userId = ? AND activityId = ?').get(r.clientId, r.userId, r.activityId);
  const sub = lines.reduce((s, l) => s + f.lineTotal(Math.round(l.qty * 1000), l.unit), 0);
  return { id: r.id, clientId: r.clientId, clientName: cl ? cl.name : '', lines, taxMode: r.taxMode, day: r.day, active: r.active === 1, lastPeriod: r.lastPeriod, total: c.taxes(sub, r.taxMode).total };
}
function load(userId, aid, id) {
  const r = db.prepare('SELECT * FROM compta_recurrentes WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
  if (!r) fail(404, 'Facture récurrente introuvable.');
  return r;
}
function list(userId, aid) { return db.prepare('SELECT * FROM compta_recurrentes WHERE userId = ? AND activityId = ? ORDER BY id').all(userId, aid).map(view); }

// Création depuis une facture existante (brouillon ou émise) : client, taxes et lignes sont lus côté serveur ; le corps ne porte que le jour du mois.
function createFromInvoice(userId, aid, invoiceId, day) {
  const d = f.loadDoc(userId, aid, invoiceId, 'inv'), v = f.docView(d);
  const cl = db.prepare('SELECT archived FROM compta_clients WHERE id = ? AND userId = ? AND activityId = ?').get(d.clientId, userId, aid);
  if (!cl) fail(404, 'Client introuvable.');
  if (cl.archived === 1) fail(409, 'Ce client est archivé.', 'client_archive');
  const lines = v.lines.map((l) => ({ description: l.description, qtyMilli: Math.round(l.qty * 1000), unitCents: l.unit }));
  const r = db.prepare('INSERT INTO compta_recurrentes (userId, activityId, clientId, lines, taxMode, day, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(userId, aid, d.clientId, JSON.stringify(lines), d.taxMode, day, new Date().toISOString());
  return view(load(userId, aid, Number(r.lastInsertRowid)));
}
function setActive(userId, aid, id, active) {
  load(userId, aid, id);
  db.prepare('UPDATE compta_recurrentes SET active = ? WHERE id = ? AND userId = ? AND activityId = ?').run(active ? 1 : 0, id, userId, aid);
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

// Génération du mois courant (idempotente). `today` : AAAA-MM-JJ (défaut : aujourd'hui, fuseau de Toronto). Retourne le nombre de brouillons créés.
function generate(userId, aid, today) {
  const t = today || c.today(), period = t.slice(0, 7), day = Number(t.slice(8));
  const due = db.prepare('SELECT * FROM compta_recurrentes WHERE userId = ? AND activityId = ? AND active = 1 AND day <= ? AND (lastPeriod IS NULL OR lastPeriod < ?) ORDER BY id').all(userId, aid, day, period);
  let made = 0;
  due.forEach((r) => {
    try {
      c.tx(() => {
        const up = db.prepare('UPDATE compta_recurrentes SET lastPeriod = ? WHERE id = ? AND (lastPeriod IS NULL OR lastPeriod < ?)').run(period, r.id, period);
        if (up.changes === 0) return; // déjà générée (appel concurrent)
        const date = period + '-' + String(r.day).padStart(2, '0');
        const lines = JSON.parse(r.lines);
        const inv = f.insertDoc(userId, aid, 'inv', { clientId: r.clientId, date, dueDate: addDays(date, 30), taxMode: r.taxMode, notes: '', lines });
        db.prepare('UPDATE compta_docs SET recurrenteId = ?, recPeriod = ? WHERE id = ?').run(r.id, period, inv.id);
        made++;
      });
    } catch (e) { /* client archivé ou total invalide : rien n'est créé, la période n'est pas marquée */ }
  });
  return made;
}

module.exports = { list, createFromInvoice, setActive, setDay, remove, generate };
