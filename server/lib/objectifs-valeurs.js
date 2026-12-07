// Valeurs numériques d'un objectif par PARAMÈTRE (ex. Bénéfice), par utilisateur (5 déc. 2026, vue « Arbre dans le temps »).
// Table objectif_valeurs (userId, objectifId, parametre, valeur) : aucune valeur par défaut, un objectif sans valeur n'a pas de ligne.
// Écriture : seulement `appliquer` (PUT /objectifs/valeurs, « Appliquer aux objectifs » du volet Graphique, après validation avant/après). `definir` sert aussi aux données de démonstration (staging).
// Les mesures connues sont listées ici (clé stable, nom court, unité) ; les quatre sont toujours proposées à la lecture.
const db = require('../db');

db.exec(`CREATE TABLE IF NOT EXISTS objectif_valeurs (
  userId TEXT NOT NULL,
  objectifId INTEGER NOT NULL,
  parametre TEXT NOT NULL,
  valeur REAL NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, objectifId, parametre)
)`);

// Les 4 MESURES du graphique (7 déc. 2026, décision d'Émilien) : Devise, Personnes, Volume, Taux. Le temps n'est PAS une mesure. La clé 'benefice' (valeurs existantes, en $) devient la mesure Devise : aucune donnée déplacée.
const PARAMETRES = [{ cle: 'benefice', nom: 'Devise', unite: '$' }, { cle: 'personnes', nom: 'Personnes', unite: 'pers.' }, { cle: 'volume', nom: 'Volume', unite: 'u.' }, { cle: 'taux', nom: 'Taux', unite: '%' }];
const cleValide = (c) => PARAMETRES.some((p) => p.cle === c);

// { parametres: [{ cle, nom, unite }], valeurs: { cle: { objectifId: valeur } } } : seulement les objectifs encore existants de la personne ; les 4 mesures sont toujours listées (une mesure sans valeur reste proposée, le graphique y est vide).
function lire(userId) {
  const rows = db.prepare(`SELECT v.objectifId, v.parametre, v.valeur FROM objectif_valeurs v
    JOIN user_objectives o ON o.id = v.objectifId AND o.userId = v.userId WHERE v.userId = ? ORDER BY v.objectifId`).all(userId);
  const valeurs = {};
  rows.forEach((r) => { if (!cleValide(r.parametre) || !Number.isFinite(r.valeur)) return; (valeurs[r.parametre] = valeurs[r.parametre] || {})[r.objectifId] = r.valeur; });
  return { parametres: PARAMETRES, valeurs };
}

function definir(userId, objectifId, parametre, valeur) {
  if (!cleValide(parametre)) throw Object.assign(new Error('Paramètre inconnu.'), { statusCode: 400 });
  const v = Number(valeur);
  if (!Number.isFinite(v)) throw Object.assign(new Error('Valeur invalide.'), { statusCode: 400 });
  if (!db.prepare('SELECT 1 FROM user_objectives WHERE id = ? AND userId = ?').get(objectifId, userId)) throw Object.assign(new Error('Objectif introuvable.'), { statusCode: 404 });
  db.prepare(`INSERT INTO objectif_valeurs (userId, objectifId, parametre, valeur, updatedAt) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(userId, objectifId, parametre) DO UPDATE SET valeur = excluded.valeur, updatedAt = excluded.updatedAt`).run(userId, objectifId, parametre, v, new Date().toISOString());
}

// « Appliquer aux objectifs » (volet Graphique, Prévision) : la personne a validé la liste avant/après ; lignes [{ objectifId, parametre, valeur }].
// Tout est vérifié AVANT d'écrire (rien d'écrit si une ligne est refusée) ; la portée est celle de l'objectif (activité partagée : responsables seulement).
function appliquer(userId, lignes) {
  if (!Array.isArray(lignes) || !lignes.length || lignes.length > 200) throw Object.assign(new Error('Aucune valeur à appliquer.'), { statusCode: 400 });
  const portee = require('./portee');
  lignes.forEach((l) => {
    if (!l || !cleValide(l.parametre)) throw Object.assign(new Error('Paramètre inconnu.'), { statusCode: 400 });
    if (typeof l.valeur !== 'number' || !Number.isFinite(l.valeur)) throw Object.assign(new Error('Valeur invalide.'), { statusCode: 400 });
    const r = db.prepare('SELECT activityId, poleKey, categoryKey FROM user_objectives WHERE id = ? AND userId = ?').get(Number(l.objectifId), userId);
    if (!r) throw Object.assign(new Error('Objectif introuvable.'), { statusCode: 404 });
    portee.exigerObjectif(userId, r.activityId, r.poleKey, r.categoryKey);
  });
  lignes.forEach((l) => definir(userId, Number(l.objectifId), l.parametre, l.valeur));
  return lire(userId);
}

function effacerObjectif(userId, objectifId) { db.prepare('DELETE FROM objectif_valeurs WHERE userId = ? AND objectifId = ?').run(userId, objectifId); }

module.exports = { PARAMETRES, lire, definir, appliquer, effacerObjectif };
