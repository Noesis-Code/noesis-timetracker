// Capitale, lot 8 « Versements à soi » (23 déc. 2026, docs/produit/comptabilite-besoins.md) : côté CAPITALE d'un versement saisi dans la Comptabilité d'un Projet
// (server/lib/compta-versements.js écrit le journal). Chaque versement est un revenu PROVISOIRE de l'activité Projet : il apparaît dans Revenu (anneau et détail, avec le libellé de sa forme),
// une tâche « Paie à répartir » (liste des tâches existante) ouvre la même répartition qu'une paie, puis il devient CONFIRMÉ et alimente le Patrimoine comme une paie.
// Salaire, dividende, remboursement d'avance et retrait : l'application ne calcule AUCUN impôt ni retenue sur ces versements (traitement à valider par un comptable).
// Montants en CENTIMES entiers. Aucun mouvement d'argent réel : du suivi. Loi 25 : aucune journalisation des montants ; table classée dans test/privacy-tables-test.js,
// cascade avec le compte, exportée sous la clé « capitale » (server/lib/dataexport.js). Les données restent si l'activité change de type.
const db = require('../db');
require('./compta'); // crée compta_entries (clé étrangère du versement)
const cap = require('./capitale');
const { CapitaleError } = cap;

db.exec(`
CREATE TABLE IF NOT EXISTS capitale_versements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  entryId INTEGER NOT NULL REFERENCES compta_entries(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  form TEXT NOT NULL,
  cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CAD',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  cancelled INTEGER NOT NULL DEFAULT 0,
  lines TEXT,
  taskItemId INTEGER,
  confirmedAt TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_capitale_versements_user ON capitale_versements(userId, activityId, date);
CREATE INDEX IF NOT EXISTS idx_capitale_versements_entry ON capitale_versements(entryId);
`);

// Quatre formes : compte du journal (côté entreprise, contre la banque 1010) et type de la répartition (le salaire est un « salaire », les autres un « montant exceptionnel »).
const FORMS = {
  salaire: { label: 'Salaire', account: '6500', kind: 'wage' },
  dividende: { label: 'Dividende', account: '3500', kind: 'extra' },
  avance: { label: 'Remboursement d’avance', account: '2300', kind: 'extra' },
  retrait: { label: 'Retrait', account: '3100', kind: 'extra' },
};
const MAX_CENTS = 100000000; // 1 000 000 $ : même plafond qu'une ligne de répartition (capitale-paie.js)
const paie = () => require('./capitale-paie'); // chargé à l'usage : capitale-paie.js dépend de capitale.js, qui charge ce fichier à l'usage

function currencyOf(userId, activityId) {
  const r = db.prepare('SELECT currency FROM capitale_activities WHERE userId = ? AND activityId = ?').get(userId, activityId);
  return r ? r.currency : 'CAD';
}
// Appelé par compta-versements.js dans la transaction du journal.
function add(userId, activityId, entryId, v) {
  const r = db.prepare('INSERT INTO capitale_versements (userId, activityId, entryId, date, form, cents, currency, note, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, activityId, entryId, v.date, v.form, v.cents, currencyOf(userId, activityId), v.note || '', new Date().toISOString());
  return Number(r.lastInsertRowid);
}
// Tâche « Paie à répartir » créée APRÈS l'enregistrement : un échec ne défait jamais le versement (il reste visible dans Revenu et dans GET /capitale/payouts).
function makeTask(userId, activityId, id, v) {
  let itemId = null;
  try { itemId = paie().createTask(userId, activityId, v.date, 'Paie à répartir · ' + FORMS[v.form].label); } catch (e) { itemId = null; }
  if (itemId) db.prepare('UPDATE capitale_versements SET taskItemId = ? WHERE id = ? AND userId = ?').run(itemId, id, userId);
}

// Annulation (compta.cancel) : un versement encore provisoire disparaît de Revenu (la tâche est classée faite) ; déjà réparti dans le Patrimoine, il ne s'annule pas ici.
function onCancel(userId, entryId) {
  const v = db.prepare('SELECT * FROM capitale_versements WHERE entryId = ? AND userId = ?').get(entryId, userId);
  if (!v || v.cancelled) return;
  if (v.status === 'confirmed') require('./compta').fail(409, 'Ce versement est déjà réparti dans votre patrimoine : il ne s’annule plus ici.', 'versement_reparti');
  db.prepare('UPDATE capitale_versements SET cancelled = 1 WHERE id = ? AND userId = ?').run(v.id, userId);
  if (v.taskItemId) db.prepare('UPDATE sub_project_items SET done = 1, doneBy = ?, doneAt = ? WHERE id = ? AND done = 0').run(userId, new Date().toISOString(), v.taskItemId);
}
function statusOf(userId, entryId) {
  const v = db.prepare('SELECT status, cancelled FROM capitale_versements WHERE entryId = ? AND userId = ?').get(entryId, userId);
  return v ? { status: v.cancelled ? 'cancelled' : v.status === 'confirmed' ? 'confirmed' : 'provisional' } : null;
}

// ---- Revenu (lu par capitale.revenue) ----
// Versements non annulés de la plage ; filtre facultatif par activité. Les activités Projet qui ont des versements rejoignent la liste des activités de Revenu.
function inRange(userId, range, activityId) {
  const rows = db.prepare(`SELECT v.*, a.name AS activityName FROM capitale_versements v JOIN activities a ON a.id = v.activityId AND a.active = 1
    JOIN activity_members m ON m.activityId = v.activityId AND m.userId = v.userId WHERE v.userId = ? AND v.cancelled = 0 AND v.date >= ? AND v.date <= ?${activityId ? ' AND v.activityId = ?' : ''} ORDER BY v.date, v.id`)
    .all(...[userId, range.from, range.to].concat(activityId ? [activityId] : []));
  return rows.map((r) => ({ id: r.id, activityId: r.activityId, activityName: r.activityName, date: r.date, form: r.form, label: FORMS[r.form].label, cents: r.cents, currency: r.currency, confirmed: r.status === 'confirmed' }));
}
function activitiesOf(userId) {
  return db.prepare(`SELECT v.activityId AS id, a.name, (SELECT currency FROM capitale_versements x WHERE x.userId = v.userId AND x.activityId = v.activityId ORDER BY x.id DESC LIMIT 1) AS currency
    FROM capitale_versements v JOIN activities a ON a.id = v.activityId AND a.active = 1 JOIN activity_members m ON m.activityId = v.activityId AND m.userId = v.userId
    WHERE v.userId = ? AND v.cancelled = 0 GROUP BY v.activityId ORDER BY v.activityId`).all(userId);
}

// ---- Répartition (même fenêtre que « Paie à répartir ») ----
// Identifiant public « v12 » : distinct des paies (capitale_payouts) dans les mêmes routes /capitale/payouts.
const idOfPublic = (id) => { const m = /^v(\d{1,12})$/.exec(String(id)); return m ? Number(m[1]) : null; };
function row(userId, id) {
  const r = db.prepare('SELECT v.*, a.name AS activityName FROM capitale_versements v JOIN activities a ON a.id = v.activityId WHERE v.id = ? AND v.userId = ?').get(id, userId);
  if (!r) throw new CapitaleError(404, 'Versement introuvable.');
  return r;
}
function totalsOf(r) { const k = FORMS[r.form].kind; return { wage: k === 'wage' ? r.cents : 0, tip: 0, extra: k === 'extra' ? r.cents : 0 }; }
function view(r) {
  const t = totalsOf(r), confirmed = r.status === 'confirmed';
  const out = {
    id: 'v' + r.id, activityId: r.activityId, activityName: r.activityName, payDate: r.date, periodFrom: r.date, periodTo: r.date, label: 'Versement à soi', formLabel: FORMS[r.form].label,
    currency: r.currency, status: confirmed ? 'confirmed' : 'pending', taskItemId: r.taskItemId, totals: Object.assign({}, t, { total: r.cents }),
    grossCents: r.cents, deductions: [], deductionsCents: 0, needsNextDate: false, confirmedAt: r.confirmedAt || null,
  };
  if (confirmed) { try { out.lines = JSON.parse(r.lines || '[]'); } catch (e) { out.lines = []; } }
  return out;
}
function list(userId, status) {
  return db.prepare(`SELECT v.*, a.name AS activityName FROM capitale_versements v JOIN activities a ON a.id = v.activityId AND a.active = 1 JOIN activity_members m ON m.activityId = v.activityId AND m.userId = v.userId
    WHERE v.userId = ? AND v.cancelled = 0 AND v.status = ? ORDER BY v.date, v.id`).all(userId, status).map(view);
}
function get(userId, publicId) { return view(row(userId, idOfPublic(publicId))); }
function validate(userId, publicId, body) {
  const r0 = row(userId, idOfPublic(publicId));
  if (r0.cancelled) throw new CapitaleError(409, 'Ce versement est annulé.');
  if (r0.status === 'confirmed') return view(r0); // idempotent : déjà réparti, rien n'est doublé
  const lines = paie().cleanLines((body || {}).lines, totalsOf(r0));
  db.exec('BEGIN');
  try {
    const now = new Date().toISOString();
    const upd = db.prepare("UPDATE capitale_versements SET status = 'confirmed', lines = ?, confirmedAt = ? WHERE id = ? AND userId = ? AND status = 'pending' AND cancelled = 0")
      .run(JSON.stringify(lines.map((l) => ({ kind: l.kind, dest: l.dest, amountCents: l.amountCents, units: l.units }))), now, r0.id, userId);
    if (!upd.changes) { db.exec('ROLLBACK'); return view(row(userId, r0.id)); }
    if (r0.taskItemId) db.prepare('UPDATE sub_project_items SET done = 1, doneBy = ?, doneAt = ? WHERE id = ? AND done = 0').run(userId, now, r0.taskItemId);
    paie().feedPatrimoine(userId, lines);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
  return view(row(userId, r0.id));
}

module.exports = { FORMS, MAX_CENTS, add, makeTask, onCancel, statusOf, inRange, activitiesOf, idOfPublic, list, get, validate };
