// Valeurs numériques d'un objectif par PARAMÈTRE (ex. Bénéfice), par utilisateur (5 déc. 2026, vue « Arbre dans le temps »).
// Table objectif_valeurs (userId, objectifId, parametre, valeur) : aucune valeur par défaut, un objectif sans valeur n'a pas de ligne.
// Lecture seule côté interface pour l'instant : la SAISIE viendra avec le simulateur (aucune route d'écriture). `definir` sert aux données de démonstration (staging).
// Les paramètres connus sont listés ici (clé stable, nom court, unité) ; un paramètre sans valeur pour cette personne n'est pas proposé à la lecture.
const db = require('../db');

db.exec(`CREATE TABLE IF NOT EXISTS objectif_valeurs (
  userId TEXT NOT NULL,
  objectifId INTEGER NOT NULL,
  parametre TEXT NOT NULL,
  valeur REAL NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, objectifId, parametre)
)`);

const PARAMETRES = [{ cle: 'benefice', nom: 'Bénéfice', unite: '$' }];
const cleValide = (c) => PARAMETRES.some((p) => p.cle === c);

// { parametres: [{ cle, nom, unite }], valeurs: { cle: { objectifId: valeur } } } : seulement les objectifs encore existants de la personne, seulement les paramètres qui ont au moins une valeur.
function lire(userId) {
  const rows = db.prepare(`SELECT v.objectifId, v.parametre, v.valeur FROM objectif_valeurs v
    JOIN user_objectives o ON o.id = v.objectifId AND o.userId = v.userId WHERE v.userId = ? ORDER BY v.objectifId`).all(userId);
  const valeurs = {};
  rows.forEach((r) => { if (!cleValide(r.parametre) || !Number.isFinite(r.valeur)) return; (valeurs[r.parametre] = valeurs[r.parametre] || {})[r.objectifId] = r.valeur; });
  return { parametres: PARAMETRES.filter((p) => valeurs[p.cle]), valeurs };
}

function definir(userId, objectifId, parametre, valeur) {
  if (!cleValide(parametre)) throw Object.assign(new Error('Paramètre inconnu.'), { statusCode: 400 });
  const v = Number(valeur);
  if (!Number.isFinite(v)) throw Object.assign(new Error('Valeur invalide.'), { statusCode: 400 });
  if (!db.prepare('SELECT 1 FROM user_objectives WHERE id = ? AND userId = ?').get(objectifId, userId)) throw Object.assign(new Error('Objectif introuvable.'), { statusCode: 404 });
  db.prepare(`INSERT INTO objectif_valeurs (userId, objectifId, parametre, valeur, updatedAt) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(userId, objectifId, parametre) DO UPDATE SET valeur = excluded.valeur, updatedAt = excluded.updatedAt`).run(userId, objectifId, parametre, v, new Date().toISOString());
}

function effacerObjectif(userId, objectifId) { db.prepare('DELETE FROM objectif_valeurs WHERE userId = ? AND objectifId = ?').run(userId, objectifId); }

module.exports = { PARAMETRES, lire, definir, effacerObjectif };
