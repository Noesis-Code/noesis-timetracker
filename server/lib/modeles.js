// MODÈLES du graphique Position (18 déc. 2026, décision d'Émilien) : un modèle = un tableau nommé et enregistré (lignes = sources de revenus, pertes…, points = date + valeur), projeté en courbes dans le volet Graphique.
// Aucune valeur par défaut : un modèle n'existe que si la personne l'a créé. Données privées de la personne (effacées avec le compte, exportées avec ses données).
// Forme : { lignes: [{ nom, points: [{ d: 'AAAA-MM-JJ', v: nombre }] }] }. Les leviers de la Prévision viendront dans un lot ultérieur.
const crypto = require('crypto');
const db = require('../db');

db.exec(`CREATE TABLE IF NOT EXISTS graph_modeles (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  nom TEXT NOT NULL,
  donnees TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_graph_modeles_user ON graph_modeles (userId)');

const MAX_MODELES = 50, MAX_LIGNES = 30, MAX_POINTS = 400;
const bad = (msg) => Object.assign(new Error(msg), { statusCode: 400 });

function nettoyer(body) {
  const nom = String((body && body.nom) || '').trim().slice(0, 60);
  if (!nom) throw bad('Donne un nom au modèle.');
  const src = body && body.donnees && Array.isArray(body.donnees.lignes) ? body.donnees.lignes : [];
  if (src.length > MAX_LIGNES) throw bad('Trop de lignes.');
  const lignes = src.map((l) => {
    const n = String((l && l.nom) || '').trim().slice(0, 60);
    if (!n) throw bad('Chaque ligne a un nom.');
    const pts = Array.isArray(l.points) ? l.points : [];
    if (pts.length > MAX_POINTS) throw bad('Trop de points.');
    const points = pts.map((p) => {
      const v = Number(p && p.v);
      if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(String(p.d)) || !Number.isFinite(v)) throw bad('Point invalide.');
      return { d: String(p.d), v };
    }).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    return { nom: n, points };
  });
  return { nom, donnees: { lignes } };
}
const sortie = (r) => ({ id: r.id, nom: r.nom, donnees: JSON.parse(r.donnees), updatedAt: r.updatedAt });

function lister(userId) { return db.prepare('SELECT * FROM graph_modeles WHERE userId = ? ORDER BY updatedAt DESC').all(userId).map(sortie); }
function creer(userId, body) {
  if (db.prepare('SELECT COUNT(*) n FROM graph_modeles WHERE userId = ?').get(userId).n >= MAX_MODELES) throw bad('Trop de modèles.');
  const m = nettoyer(body), id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO graph_modeles (id, userId, nom, donnees, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)').run(id, userId, m.nom, JSON.stringify(m.donnees), now, now);
  return sortie(db.prepare('SELECT * FROM graph_modeles WHERE id = ?').get(id));
}
function modifier(userId, id, body) {
  if (!db.prepare('SELECT 1 FROM graph_modeles WHERE id = ? AND userId = ?').get(id, userId)) throw Object.assign(new Error('Modèle introuvable.'), { statusCode: 404 });
  const m = nettoyer(body);
  db.prepare('UPDATE graph_modeles SET nom = ?, donnees = ?, updatedAt = ? WHERE id = ? AND userId = ?').run(m.nom, JSON.stringify(m.donnees), new Date().toISOString(), id, userId);
  return sortie(db.prepare('SELECT * FROM graph_modeles WHERE id = ?').get(id));
}
function supprimer(userId, id) {
  if (!db.prepare('DELETE FROM graph_modeles WHERE id = ? AND userId = ?').run(id, userId).changes) throw Object.assign(new Error('Modèle introuvable.'), { statusCode: 404 });
  return { ok: true };
}

module.exports = { lister, creer, modifier, supprimer };
