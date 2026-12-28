// Routes « Rapprochement bancaire » (T06) : /api/compta/bank/... Validation stricte (champs inconnus refusés) et codes HTTP seulement ; la logique vit dans server/lib/compta-banque.js.
// Mêmes contrôles que /api/compta (session, activityId, membre de l'activité, Comptabilité allumée sinon 403) : middleware de routes/compta.js. Le texte du CSV n'est jamais conservé ni journalisé.
const express = require('express');
const { requireAuth } = require('../lib/session');
const base = require('./compta');
const c = require('../lib/compta');
const b = require('../lib/compta-banque');
const router = express.Router();

router.use('/compta/bank', requireAuth);
router.use('/compta/bank', base.guard);

const bad = (res, msg) => res.status(400).json({ error: msg });
const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const idOf = (req) => (/^\d{1,12}$/.test(req.params.id) ? Number(req.params.id) : null);
const onlyKeys = (o, keys) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k));

router.post('/compta/bank/import', (req, res) => {
  if (!onlyKeys(req.body, ['activityId', 'csv'])) return bad(res, 'Champ inconnu.');
  if (typeof req.body.csv !== 'string') return bad(res, 'Le contenu du relevé est manquant.');
  handle(res, () => b.importCsv(req.userId, req.aid, req.body.csv));
});
router.get('/compta/bank/lines', (req, res) => {
  const status = req.query.status === undefined ? 'nouvelle' : req.query.status;
  if (!b.STATUSES.includes(status)) return bad(res, 'Statut invalide.');
  handle(res, () => b.listLines(req.userId, req.aid, status));
});
router.get('/compta/bank/summary', (req, res) => handle(res, () => b.summary(req.userId, req.aid)));

router.post('/compta/bank/lines/:id/match', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  if (!onlyKeys(req.body, ['activityId', 'entryId']) || !Number.isInteger(req.body.entryId) || req.body.entryId <= 0) return bad(res, 'Écriture invalide.');
  handle(res, () => b.match(req.userId, req.aid, id, req.body.entryId));
});
[['ignore', b.ignore], ['restore', b.restore], ['unmatch', b.unmatch]].forEach(([name, fn]) => {
  router.post('/compta/bank/lines/:id/' + name, (req, res) => {
    const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
    if (!onlyKeys(req.body, ['activityId'])) return bad(res, 'Champ inconnu.');
    handle(res, () => fn(req.userId, req.aid, id));
  });
});
router.post('/compta/bank/lines/:id/create-entry', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const q = req.body;
  if (!onlyKeys(q, ['activityId', 'type', 'supplier', 'category', 'taxMode', 'account', 'label'])) return bad(res, 'Champ inconnu.');
  if (!['chg', 'ach', 'man'].includes(q.type)) return bad(res, 'Type de saisie invalide.');
  const str = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
  if (q.supplier !== undefined && !str(q.supplier, 80)) return bad(res, 'Fournisseur invalide (80 caractères au plus).');
  if (q.label !== undefined && !str(q.label, 80)) return bad(res, 'Libellé invalide (80 caractères au plus).');
  if (q.type === 'man') {
    if (typeof q.account !== 'string') return bad(res, 'Choisissez un compte.');
    if (q.category !== undefined || q.taxMode !== undefined || q.supplier !== undefined) return bad(res, 'Champ inconnu.');
  } else {
    if (typeof q.category !== 'string' || typeof q.taxMode !== 'string') return bad(res, 'Catégorie et taxes obligatoires.');
    if (q.account !== undefined || q.label !== undefined) return bad(res, 'Champ inconnu.');
  }
  handle(res, () => b.createFromLine(req.userId, req.aid, id, q));
});

module.exports = router;
