// Objectifs de la Feuille de route (4 nov. 2026) : toute la logique est dans server/lib/objectifs.js.
// `contexte` et `proposition` ne créent rien ; seule la validation (POST /objectifs) écrit.
const express = require('express');
const objectifs = require('../lib/objectifs');

const db = require('../db');

const router = express.Router();
const idemInFlight = new Map();

function run(fn) {
  return async (req, res) => {
    if (!req.userId) return res.status(400).json({ error: 'userId requis.' });
    try { res.json(await fn(req)); } catch (err) {
      if (err && err.statusCode) return res.status(err.statusCode).json(Object.assign({ error: err.message }, err.extra || {}));
      console.error('[objectifs] ' + req.method + ' ' + req.originalUrl.split('?')[0], err);
      res.status(500).json({ error: 'Impossible pour le moment : réessayez dans un instant.' });
    }
  };
}

router.get('/objectifs', run((req) => ({ objectifs: objectifs.liste(req.userId, String(req.query.filtre || 'en_cours'), { liens: req.query.liens === '1' }) })));
router.post('/objectifs/contexte', run((req) => objectifs.contexte(req.userId, req.body || {})));
router.post('/objectifs/macro/titre', run((req) => require('../lib/objectifs-resume').titreMacro(req.userId, req.body || {})));
router.get('/objectifs/ordre', run((req) => require('../lib/objectifs-ordre').lire(req.userId, String(req.query.level || ''), req.query.scope, req.query.anchor)));
router.put('/objectifs/ordre', run((req) => require('../lib/objectifs-ordre').ecrire(req.userId, req.body || {})));
router.get('/objectifs/resume-annuel', run((req) => require('../lib/objectifs-resume').resumeAnnuel(req.userId, req.query.activityId, req.query.year, req.query.ids)));
router.get('/objectifs/modeles', run((req) => require('../lib/modeles').lister(req.userId))); // modèles du graphique Position (tableaux enregistrés)
router.get('/objectifs/catalogue', run((req) => require('../lib/catalogue').lister(req.userId))); // variables du catalogue (de l'app + les siennes)
router.post('/objectifs/catalogue', run((req) => require('../lib/catalogue').creer(req.userId, req.body)));
router.get('/objectifs/sources/variables', run((req) => require('../lib/source-variables').lire(req.userId, req.query))); // variables et relation d'UNE source (activité, pôle ou secteur)
router.put('/objectifs/sources/variables', run((req) => require('../lib/source-variables').ecrire(req.userId, req.body)));
router.post('/objectifs/modeles', run((req) => require('../lib/modeles').creer(req.userId, req.body)));
router.put('/objectifs/modeles/:id', run((req) => require('../lib/modeles').modifier(req.userId, req.params.id, req.body)));
router.delete('/objectifs/modeles/:id', run((req) => require('../lib/modeles').supprimer(req.userId, req.params.id)));
router.get('/objectifs/valeurs', run((req) => require('../lib/objectifs-valeurs').lire(req.userId))); // valeurs par paramètre (vue « dans le temps »)
router.put('/objectifs/valeurs', run((req) => require('../lib/objectifs-valeurs').appliquer(req.userId, req.body && req.body.lignes))); // « Appliquer aux objectifs » : lignes validées avant/après par la personne (jamais écrit sans sa validation)
router.get('/objectifs/structure', run((req) => objectifs.structure(req.userId)));
router.get('/objectifs/reglage', run((req) => ({ anon: objectifs.anonOptIn(req.userId) })));
router.put('/objectifs/reglage', run((req) => objectifs.setAnon(req.userId, !(req.body && req.body.anon === false))));
router.post('/objectifs/case', run((req) => ({ occupant: objectifs.occupant(req.userId, req.body || {}) })));
router.get('/objectifs/temps', run((req) => require('../lib/tempsbudget').etat(req.userId, { activityId: req.query.activityId, level: req.query.level, poleKey: req.query.poleKey || null, categoryKey: req.query.categoryKey || null, endDate: req.query.endDate || null, inner: req.query.inner || null })));
router.post('/objectifs/temps/plan', run((req) => { const b = req.body || {}; return require('../lib/tempsbudget').plan(req.userId, b, b.apply === true); }));
router.post('/objectifs/niveau/questions', run((req) => require('../lib/objectifs-niveau').questions(req.userId, req.body || {}, require('../lib/dates').userToday())));
router.post('/objectifs/temps/suggestion', run((req) => require('../lib/objectifs-heures').suggest(req.userId, req.body || {}, require('../lib/dates').userToday())));
router.post('/objectifs/inferieurs/proposition', run((req) => require('../lib/objectifs-inferieurs').plan(req.userId, req.body || {}, require('../lib/dates').userToday())));
router.post('/objectifs/inferieurs/trou', run((req) => require('../lib/objectifs-trou').proposer(req.userId, req.body || {}, require('../lib/dates').userToday())));
router.post('/objectifs/redessin', run((req) => { // fenêtre « Modifications proposées » du redessin des enfants : proposition, glisser-déposer (reorder) et « Place » (place) ; rien n'est écrit
  const R = require('../lib/objectifs-redessin'), b = req.body || {}, rows = Array.isArray(b.rows) ? b.rows.slice(0, 20) : [], n = Math.max(1, Math.min(13, Number(b.n) || 13));
  if (b.action === 'reorder') return { rows: R.reorder(rows, Array.isArray(b.order) ? b.order : []).map((r) => Object.assign({}, r, { moved: R.moved(r) })) };
  if (b.action === 'place') { const out = R.place(rows, b.id, Number(b.cell), n, Number(b.minCell) || 1); if (!out) throw Object.assign(new Error('Case indisponible.'), { statusCode: 400 }); return { rows: out.map((r) => Object.assign({}, r, { moved: R.moved(r) })) }; }
  if (b.action === 'refus') return R.refuser(req.userId, b);
  if (b.action === 'appliquer') { const out = b.parentId ? R.appliquer(req.userId, b, require('../lib/dates').userToday()) : { moved: [] }; return Object.assign(out, objectifs.appliquerReorganisation(req.userId, b)); }
  const d = R.proposer(req.userId, b, require('../lib/dates').userToday()), ro = objectifs.reorganisation(req.userId, b); // + réorganisation des objectifs qui SUIVENT le nouvel (schéma v46, bloc 4)
  return Object.assign({}, d, { moves: ro.moves, needed: !!(d.needed || ro.moves.length) });
}));
// Allocation d'heures par catégorie (saisie dans l'arbre seul) : valeur à une date, colonne sur plusieurs lignes, total par ligne de l'arbre
router.post('/objectifs/allocation/lignes', run((req) => require('../lib/allocation').lignes(req.userId, req.body || {}, (req.body || {}).rows || (req.body || {}).dates)));
router.post('/objectifs/allocation/repartition', run((req) => require('../lib/allocation').repartition(req.userId, req.body || {}, (req.body || {}).row, (req.body || {}).today)));
router.post('/objectifs/inferieurs/appliquer', run((req) => require('../lib/objectifs-inferieurs').appliquer(req.userId, req.body || {})));
router.post('/objectifs/rattachement', run((req) => objectifs.rattachement(req.userId, req.body || {})));
router.post('/objectifs/proposition', run((req) => objectifs.proposer(req.userId, req.body || {})));
// Clé d'idempotence (création d'un objectif mis en file hors ligne, 20 nov. 2026) : même clé rejouée => objectif déjà créé, sans doublon ; les règles (échéance, case, parent) s'appliquent à la 1re réception.
router.post('/objectifs', run(async (req) => {
  const rawKey = req.get('Idempotency-Key'), idemKey = rawKey ? 'obj:' + String(rawKey).slice(0, 96) : null;
  if (idemKey) {
    const prev = db.prepare('SELECT response FROM idempotency_keys WHERE userId = ? AND key = ?').get(req.userId, idemKey);
    if (prev) { try { return JSON.parse(prev.response); } catch (_) { /* illisible : on recrée */ } }
    if (idemInFlight.has(req.userId + '|' + idemKey)) return idemInFlight.get(req.userId + '|' + idemKey);
  }
  const work = (async () => { objectifs.checkEcheance(req.body || {}, null, true); return objectifs.creer(req.userId, req.body || {}); })(); // échéance obligatoire, jamais passée
  if (!idemKey) return work;
  const fl = req.userId + '|' + idemKey; idemInFlight.set(fl, work); const clear = () => idemInFlight.delete(fl); work.then(clear, clear);
  const out = await work;
  db.prepare('INSERT OR REPLACE INTO idempotency_keys (userId, key, response, createdAt) VALUES (?, ?, ?, ?)').run(req.userId, idemKey, JSON.stringify(out), new Date().toISOString());
  return out;
}));
router.post('/objectifs/macro', run((req) => objectifs.fusionnerEnMacro(req.userId, req.body || {})));
router.post('/objectifs/:id/inferieurs/generer', run((req) => require('../lib/objectifs-inferieurs').genererPour(req.userId, req.params.id, require('../lib/dates').userToday())));
router.get('/objectifs/:id/reorganisation', run((req) => objectifs.reorganisationDe(req.userId, req.params.id)));
router.post('/objectifs/:id/reorganisation', run((req) => objectifs.appliquerReorganisationDe(req.userId, req.params.id, Array.isArray((req.body || {}).moves) ? req.body.moves : [])));
router.get('/objectifs/:id', run((req) => objectifs.get(req.userId, req.params.id)));
router.put('/objectifs/:id/periodes/:n/semaines/:i', run((req) => objectifs.semaine(req.userId, req.params.id, req.params.n, req.params.i, req.body && req.body.done === true)));
router.post('/objectifs/:id/atteint', run((req) => require('../lib/objectifs-atteint').repondre(req.userId, req.params.id, String((req.body || {}).action || ''))));
router.post('/objectifs/:id/bilan', run((req) => objectifs.bilan(req.userId, req.params.id, String((req.body || {}).action || ''), (req.body || {}).period)));
router.put('/objectifs/:id/colonnes-vides', run((req) => objectifs.setEmptyColumns(req.userId, req.params.id, (req.body || {}).emptyColumns)));
router.put('/objectifs/:id/titre', run((req) => objectifs.renommer(req.userId, req.params.id, (req.body || {}).title)));
router.put('/objectifs/:id/resume', run((req) => objectifs.resumer(req.userId, req.params.id, (req.body || {}).resume)));
router.put('/objectifs/:id/description', run((req) => objectifs.decrire(req.userId, req.params.id, (req.body || {}).description)));
router.post('/objectifs/:id/parts/apercu', run((req) => objectifs.changerPart(req.userId, req.params.id, req.body || {}, false)));
router.put('/objectifs/:id/parts', run((req) => objectifs.changerPart(req.userId, req.params.id, req.body || {}, true)));
router.get('/objectifs/:id/jours', run((req) => objectifs.joursDefaut(req.userId, req.params.id, req.query.minutes)));
router.put('/objectifs/:id/parametres', run((req) => objectifs.parametres(req.userId, req.params.id, req.body || {})));
router.put('/objectifs/:id/echeance', run((req) => objectifs.modifierEcheance(req.userId, req.params.id, (req.body || {}).endDate)));
router.get('/objectifs/:id/macro', run((req) => objectifs.macroDe(req.userId, req.params.id)));
router.put('/objectifs/:id/macro', run((req) => objectifs.setMacro(req.userId, req.params.id, (req.body || {}).isMacro === true, (req.body || {}).anchor)));
router.put('/objectifs/:id/activite', run((req) => objectifs.deplacer(req.userId, req.params.id, (req.body || {}).activityId)));
router.delete('/objectifs/:id', run((req) => objectifs.supprimer(req.userId, req.params.id, String(req.query.confirm || '') === '1')));
router.put('/objectifs/:id/parent', run((req) => objectifs.lier(req.userId, req.params.id, (req.body || {}).parentId == null ? null : Number((req.body || {}).parentId), (req.body || {}).rel)));
router.get('/objectifs/:id/refus', run((req) => ({ refus: objectifs.refusDe(req.userId, req.params.id) })));
router.post('/objectifs/:id/refus', run((req) => objectifs.refuser(req.userId, req.params.id, Number((req.body || {}).candidateId))));

module.exports = router;
