// VARIABLES ET RELATION D'UNE SOURCE (30 déc. 2026, décision d'Émilien) : une source = une activité, un pôle ou un secteur (activityId + cat : clé du pôle ou du secteur, '' pour l'activité).
// Elle porte ses variables (nom, unité propre, valeur, durable ou éphémère avec une date) et UNE relation (formule qui les combine en un résultat dans l'unité du modèle).
// Écrit seulement par « Appliquer aux objectifs » (écran Paramètres du modèle) ; jamais par « Modifier ». Additif : rien n'est supprimé (une variable retirée est seulement marquée `removed`), données privées par compte.
const crypto = require('crypto');
const db = require('../db');

db.exec(`CREATE TABLE IF NOT EXISTS source_variables (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  activityId TEXT NOT NULL,
  catKey TEXT NOT NULL DEFAULT '',
  rang INTEGER NOT NULL DEFAULT 0,
  nom TEXT NOT NULL,
  unite TEXT NOT NULL DEFAULT '',
  valeur REAL,
  ephemere INTEGER NOT NULL DEFAULT 0,
  date TEXT,
  removed INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_source_variables_src ON source_variables (userId, activityId, catKey)');
db.exec(`CREATE TABLE IF NOT EXISTS source_relations (
  userId TEXT NOT NULL,
  activityId TEXT NOT NULL,
  catKey TEXT NOT NULL DEFAULT '',
  formule TEXT NOT NULL DEFAULT '',
  unite TEXT NOT NULL DEFAULT '',
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, activityId, catKey)
)`);

const MAX_VARS = 30;
const bad = (msg) => Object.assign(new Error(msg), { statusCode: 400 });
const cle = (q) => {
  const activityId = String((q && q.activityId) || '').trim();
  if (!/^\d{1,12}$/.test(activityId)) throw bad('Activité invalide.');
  const catKey = String((q && (q.cat != null ? q.cat : q.catKey)) || '').trim().slice(0, 80);
  return { activityId, catKey };
};

function acces(userId, activityId) { if (!db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(Number(activityId), userId)) throw Object.assign(new Error('Activité introuvable.'), { statusCode: 404 }); }
function lire(userId, q) {
  const k = cle(q); acces(userId, k.activityId);
  const variables = db.prepare('SELECT id, rang, nom, unite, valeur, ephemere, date FROM source_variables WHERE userId = ? AND activityId = ? AND catKey = ? AND removed = 0 ORDER BY rang, rowid').all(userId, k.activityId, k.catKey)
    .map((r) => ({ id: r.id, nom: r.nom, unite: r.unite, valeur: r.valeur, ephemere: !!r.ephemere, date: r.date || null }));
  const rel = db.prepare('SELECT formule, unite FROM source_relations WHERE userId = ? AND activityId = ? AND catKey = ?').get(userId, k.activityId, k.catKey);
  return { activityId: k.activityId, cat: k.catKey, variables, relation: rel ? { formule: rel.formule, unite: rel.unite } : null };
}

function ecrire(userId, body) {
  body = body || {};
  const k = cle(body), now = new Date().toISOString(); acces(userId, k.activityId);
  const vars = Array.isArray(body.variables) ? body.variables : [];
  if (vars.length > MAX_VARS) throw bad('Trop de variables.');
  const propres = vars.map((v, i) => {
    const nom = String((v && v.nom) || '').trim().slice(0, 60);
    if (!nom) throw bad('Chaque variable a un nom.');
    const valeur = v.valeur == null || v.valeur === '' ? null : Number(v.valeur);
    if (valeur != null && !Number.isFinite(valeur)) throw bad('Valeur invalide.');
    const ephemere = v.ephemere ? 1 : 0, date = v.date ? String(v.date) : null;
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('Date invalide.');
    if (ephemere && !date) throw bad('Une valeur éphémère a une date.');
    return { id: v.id && /^[\w-]{8,64}$/.test(String(v.id)) ? String(v.id) : crypto.randomUUID(), rang: i, nom, unite: String(v.unite || '').trim().slice(0, 20), valeur, ephemere, date };
  });
  let rel = null;
  if (body.relation && String(body.relation.formule || '').trim()) {
    const formule = String(body.relation.formule).trim().slice(0, 200);
    if (!/^[V0-9+\-−×÷*/^().,t\s]+$/.test(formule)) throw bad('Relation invalide.');
    (formule.match(/V(\d+)/g) || []).forEach((m) => { if (Number(m.slice(1)) < 1 || Number(m.slice(1)) > propres.length) throw bad('La relation cite une variable qui n\'existe pas.'); });
    const unite = String(body.relation.unite || '').trim().slice(0, 20);
    if (body.uniteModele && unite !== String(body.uniteModele).trim()) throw bad('Unité différente : le résultat de la relation doit être dans l\'unité du modèle.');
    rel = { formule, unite };
  }
  db.exec('BEGIN');
  try {
    const garde = new Set(propres.map((p) => p.id));
    db.prepare('SELECT id FROM source_variables WHERE userId = ? AND activityId = ? AND catKey = ? AND removed = 0').all(userId, k.activityId, k.catKey)
      .forEach((r) => { if (!garde.has(r.id)) db.prepare('UPDATE source_variables SET removed = 1, updatedAt = ? WHERE id = ? AND userId = ?').run(now, r.id, userId); }); // retirée = marquée, jamais effacée
    propres.forEach((p) => {
      const ex = db.prepare('SELECT id FROM source_variables WHERE id = ? AND userId = ?').get(p.id, userId);
      if (ex) db.prepare('UPDATE source_variables SET rang = ?, nom = ?, unite = ?, valeur = ?, ephemere = ?, date = ?, removed = 0, updatedAt = ? WHERE id = ? AND userId = ?').run(p.rang, p.nom, p.unite, p.valeur, p.ephemere, p.date, now, p.id, userId);
      else db.prepare('INSERT INTO source_variables (id, userId, activityId, catKey, rang, nom, unite, valeur, ephemere, date, removed, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)').run(p.id, userId, k.activityId, k.catKey, p.rang, p.nom, p.unite, p.valeur, p.ephemere, p.date, now);
    });
    if (rel) db.prepare('INSERT INTO source_relations (userId, activityId, catKey, formule, unite, updatedAt) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(userId, activityId, catKey) DO UPDATE SET formule = excluded.formule, unite = excluded.unite, updatedAt = excluded.updatedAt').run(userId, k.activityId, k.catKey, rel.formule, rel.unite, now);
  db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return lire(userId, k);
}

module.exports = { lire, ecrire };
