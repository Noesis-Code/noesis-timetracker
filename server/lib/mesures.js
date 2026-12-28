// Mesures du Graphique (20 déc. 2026) : « Dans l'app » (calculées par Noèsis, lecture seule : tâches faites, argent de la Comptabilité par mois)
// et « Mes variables » (créées par la personne : nom, unité, nature stock / flux / taux, origine observée / hypothèse / calculée ; valeurs = relevés datés saisis à la main).
// Tables additives, ON DELETE CASCADE vers users (effacées avec le compte). Les anciennes mesures (objectif_valeurs) restent intactes.
const db = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS mes_variables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nom TEXT NOT NULL,
  unite TEXT NOT NULL DEFAULT '',
  nature TEXT NOT NULL DEFAULT 'Stock',
  origine TEXT NOT NULL DEFAULT 'Observée',
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mes_variables_user ON mes_variables(userId);
CREATE TABLE IF NOT EXISTS mes_releves (
  variableId INTEGER NOT NULL REFERENCES mes_variables(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  valeur REAL NOT NULL,
  PRIMARY KEY (variableId, date)
);
`);

const NATURES = ['Stock', 'Flux', 'Taux'], ORIGINES = ['Observée', 'Hypothèse', 'Calculée'];
const fail = (status, msg) => { throw Object.assign(new Error(msg), { statusCode: status }); };
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));

function propre(userId, id) {
  const v = db.prepare('SELECT id, nom, unite, nature, origine FROM mes_variables WHERE id = ? AND userId = ?').get(Number(id), userId);
  if (!v) fail(404, 'Variable introuvable.');
  return v;
}
function champs(b) {
  const nom = String((b && b.nom) || '').trim().slice(0, 80), unite = String((b && b.unite) || '').trim().slice(0, 20);
  if (!nom) fail(400, 'Le nom est requis.');
  const nature = NATURES.includes(b.nature) ? b.nature : 'Stock', origine = ORIGINES.includes(b.origine) ? b.origine : 'Observée';
  return { nom, unite, nature, origine };
}
function lire(userId) {
  const vars = db.prepare('SELECT id, nom, unite, nature, origine FROM mes_variables WHERE userId = ? ORDER BY id').all(userId);
  const rel = db.prepare('SELECT variableId, date, valeur FROM mes_releves WHERE userId = ? ORDER BY date').all(userId), by = {};
  rel.forEach((r) => { (by[r.variableId] = by[r.variableId] || []).push({ date: r.date, valeur: r.valeur }); });
  return { variables: vars.map((v) => Object.assign({}, v, { releves: by[v.id] || [] })), dansLapp: dansLapp(userId) };
}
function creer(userId, b) {
  const c = champs(b || {});
  const r = db.prepare('INSERT INTO mes_variables (userId, nom, unite, nature, origine, createdAt) VALUES (?, ?, ?, ?, ?, ?)').run(userId, c.nom, c.unite, c.nature, c.origine, new Date().toISOString());
  return { id: Number(r.lastInsertRowid) };
}
function modifier(userId, id, b) {
  propre(userId, id); const c = champs(b || {});
  db.prepare('UPDATE mes_variables SET nom = ?, unite = ?, nature = ?, origine = ? WHERE id = ? AND userId = ?').run(c.nom, c.unite, c.nature, c.origine, Number(id), userId);
  return { ok: true };
}
function releve(userId, id, b) { // un relevé daté ; le même jour remplace le précédent
  propre(userId, id); const date = String((b && b.date) || ''), valeur = Number(b && b.valeur);
  if (!isDate(date)) fail(400, 'Date invalide.');
  if (!Number.isFinite(valeur) || Math.abs(valeur) > 1e12) fail(400, 'Valeur invalide.');
  db.prepare('INSERT INTO mes_releves (variableId, userId, date, valeur) VALUES (?, ?, ?, ?) ON CONFLICT(variableId, date) DO UPDATE SET valeur = excluded.valeur').run(Number(id), userId, date, valeur);
  return { ok: true };
}
function dansLapp(userId) { // séries mensuelles { 'AAAA-MM': valeur } : calculées ici, jamais saisies
  const out = { taches: {}, tachesCreees: {}, tachesAttente: {}, argent: {}, argentRevenus: {}, argentDepenses: {} };
  try {
    db.prepare("SELECT substr(doneAt, 1, 7) AS m, COUNT(*) AS n FROM sub_project_items WHERE done = 1 AND doneBy = ? AND doneAt IS NOT NULL GROUP BY m").all(userId).forEach((r) => { if (r.m) out.taches[r.m] = r.n; });
    const cr = {}, fa = {}; // créées / terminées dans les sous-projets de l'utilisateur ; « en attente » = cumul créées − cumul terminées (stock, un point par mois où ça bouge)
    db.prepare('SELECT substr(i.createdAt, 1, 7) AS m, COUNT(*) AS n FROM sub_project_items i JOIN sub_projects p ON p.id = i.subProjectId WHERE p.createdBy = ? GROUP BY m').all(userId).forEach((r) => { if (r.m) { out.tachesCreees[r.m] = r.n; cr[r.m] = r.n; } });
    db.prepare('SELECT substr(i.doneAt, 1, 7) AS m, COUNT(*) AS n FROM sub_project_items i JOIN sub_projects p ON p.id = i.subProjectId WHERE p.createdBy = ? AND i.done = 1 AND i.doneAt IS NOT NULL GROUP BY m').all(userId).forEach((r) => { if (r.m) fa[r.m] = r.n; });
    let st = 0; Object.keys(Object.assign({}, cr, fa)).sort().forEach((m) => { st += (cr[m] || 0) - (fa[m] || 0); out.tachesAttente[m] = st; });
  } catch (e) { /* table absente : aucune série */ }
  try {
    db.prepare(`SELECT substr(e.date, 1, 7) AS m,
        SUM(CASE WHEN l.account = '4000' THEN l.credit - l.debit WHEN substr(l.account, 1, 1) IN ('5', '6') THEN l.credit - l.debit ELSE 0 END) AS r,
        SUM(CASE WHEN l.account = '4000' THEN l.credit - l.debit ELSE 0 END) AS rev,
        SUM(CASE WHEN l.account != '4000' AND substr(l.account, 1, 1) IN ('5', '6') THEN l.debit - l.credit ELSE 0 END) AS dep
      FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId WHERE e.userId = ? AND e.type <> 'clo' GROUP BY m`).all(userId).forEach((r) => { out.argent[r.m] = Math.round(r.r) / 100; out.argentRevenus[r.m] = Math.round(r.rev) / 100; out.argentDepenses[r.m] = Math.round(r.dep) / 100; });
  } catch (e) { /* table absente : aucune série */ }
  return out;
}
module.exports = { lire, creer, modifier, releve, dansLapp };
