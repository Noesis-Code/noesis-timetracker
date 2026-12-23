// CATALOGUE de variables (23 déc. 2026) : les variables qu'une personne peut mettre dans ses modèles du Graphique. Elles viennent de deux endroits :
//  - celles de l'app (Temps : Heures ; Capital : Capital net, Revenus, Dépenses, Montant exceptionnel), toujours là, qui portent leur source (src) ;
//  - celles que la personne crée (domaine Temps, Capital, Client ou Team + unité), enregistrées UNE fois dans son compte et réutilisables par tous ses modèles.
// Retirer une variable d'un modèle ne la retire jamais du catalogue. Données privées : effacées avec le compte, exportées avec ses données.
const db = require('../db');

db.exec(`CREATE TABLE IF NOT EXISTS variables_catalogue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  domaine TEXT NOT NULL,
  nom TEXT NOT NULL,
  unite TEXT NOT NULL,
  createdAt TEXT NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_variables_catalogue_user ON variables_catalogue (userId)');
try { db.exec('ALTER TABLE variables_catalogue ADD COLUMN activite INTEGER'); } catch (e) { /* colonne déjà là */ } // activité facultative attachée à la variable (vide = « Toutes »)

const DOMAINES = ['temps', 'capital', 'client', 'team'];
// Unités proposées par domaine (Temps : heures seulement, donc aucun choix ; les autres : un menu). « pers. » = des individus, le sens vient du domaine.
const UNITES = { temps: ['heures'], capital: ['$', '%', 'pers.'], client: ['pers.', '$', '%'], team: ['pers.', '$', '%', 'tâches'] };
const DE_L_APP = [
  { domaine: 'temps', nom: 'Heures', unite: 'heures', src: { d: 'temps', k: 'heures' } },
  { domaine: 'capital', nom: 'Capital net', unite: '$', src: { d: 'capital', k: 'net' } },
  { domaine: 'capital', nom: 'Revenus', unite: '$', src: { d: 'capital', k: 'revenus' } },
  { domaine: 'capital', nom: 'Dépenses', unite: '$', src: { d: 'capital', k: 'depenses' } },
  { domaine: 'capital', nom: 'Montant exceptionnel', unite: '$', src: { d: 'capital', k: 'exceptionnel' } },
];
const MAX_PERSO = 300;
const bad = (msg) => Object.assign(new Error(msg), { statusCode: 400 });
const norm = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

function lister(userId) {
  const app = DE_L_APP.map((v) => Object.assign({ id: 'app:' + v.domaine + ':' + v.src.k }, v));
  const perso = db.prepare('SELECT c.id, c.domaine, c.nom, c.unite, c.activite, a.name AS activiteNom FROM variables_catalogue c LEFT JOIN activities a ON a.id = c.activite WHERE c.userId = ? ORDER BY c.domaine, c.nom COLLATE NOCASE').all(userId).map((r) => { const o = { id: 'cat:' + r.id, domaine: r.domaine, nom: r.nom, unite: r.unite, perso: true }; if (r.activite && r.activiteNom) { o.activite = r.activite; o.activiteNom = r.activiteNom; } return o; });
  return app.concat(perso);
}
// Cherche par nom (tous domaines) : la variable de l'app d'abord, puis une des siennes.
// Activité de l'utilisateur par son NOM (sans casse ni accents) ; null si inconnue.
function activiteParNom(userId, nom) { const n = norm(nom); return db.prepare('SELECT a.id, a.name FROM activities a JOIN activity_members m ON m.activityId = a.id WHERE m.userId = ?').all(userId).find((a) => norm(a.name) === n) || null; }
function activiteDe(userId, id) { return db.prepare('SELECT a.id, a.name FROM activities a JOIN activity_members m ON m.activityId = a.id WHERE a.id = ? AND m.userId = ?').get(Number(id), userId) || null; }
function trouver(userId, nom) { const n = norm(nom); return lister(userId).find((v) => norm(v.nom) === n) || null; }
// Crée une variable (une seule fois : un nom déjà au catalogue est renvoyé tel quel). Le domaine impose les unités permises ; un domaine à une seule unité n'en demande pas.
function creer(userId, body) {
  const domaine = String((body && body.domaine) || ''), nom = String((body && body.nom) || '').trim().slice(0, 60);
  if (!DOMAINES.includes(domaine)) throw bad('Choisissez le domaine : Temps, Capital, Client ou Team.');
  if (!nom) throw bad('Donnez un nom à la variable.');
  const deja = trouver(userId, nom); if (deja) return deja;
  const permises = UNITES[domaine], unite = permises.length === 1 ? permises[0] : String((body && body.unite) || '');
  if (!permises.includes(unite)) throw bad('Unité refusée pour « ' + domaine + ' » : ' + permises.join(', ') + '.');
  if (db.prepare('SELECT COUNT(*) AS n FROM variables_catalogue WHERE userId = ?').get(userId).n >= MAX_PERSO) throw bad('Votre catalogue de variables est plein.');
  let act = null; if (body && body.activite != null && body.activite !== '') { act = activiteDe(userId, body.activite); if (!act) throw bad('Activité inconnue.'); }
  const r = db.prepare('INSERT INTO variables_catalogue (userId, domaine, nom, unite, activite, createdAt) VALUES (?, ?, ?, ?, ?, ?)').run(userId, domaine, nom, unite, act ? act.id : null, new Date().toISOString());
  const o = { id: 'cat:' + r.lastInsertRowid, domaine, nom, unite, perso: true }; if (act) { o.activite = act.id; o.activiteNom = act.name; } return o;
}
module.exports = { lister, trouver, creer, activiteParNom, DOMAINES, UNITES, DE_L_APP };
