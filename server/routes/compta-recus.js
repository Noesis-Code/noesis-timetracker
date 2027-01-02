// Routes « Lecture automatique des reçus » (/api/compta/recus/...) : validation d'entrée et codes HTTP seulement, la logique vit dans server/lib/compta-recus.js.
// Mêmes contrôles que /api/compta (session, activityId, membre, Comptabilité allumée : garde de routes/compta.js ; invité comptable en lecture seule = 403 sur tout POST/DELETE).
// Bloquée par défaut (RECUS_AUTO absent) : { available:false }. Rien n'est journalisé ; l'image n'est jamais conservée ici.
const express = require('express');
const { requireAuth } = require('../lib/session');
const base = require('./compta');
const c = require('../lib/compta');
const r = require('../lib/compta-recus');
const router = express.Router();

router.use('/compta/recus', requireAuth);
router.use('/compta/recus', base.guard);

const onlyKeys = (o, keys) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k));
const fail = (res, e) => (e instanceof c.ComptaError ? res.status(e.status).json({ error: e.message, code: e.code }) : res.status(500).json({ error: 'Erreur du serveur.' }));

// État : { available, accepted } (aucun appel à l'IA).
router.get('/compta/recus/accord', (req, res) => {
  const available = r.availableFor(req.userId);
  res.json({ available, accepted: available ? r.accepted(req.userId) : false });
});
router.post('/compta/recus/accord', (req, res) => {
  if (!onlyKeys(req.body, ['activityId'])) return res.status(400).json({ error: 'Champ inconnu.' });
  if (!r.availableFor(req.userId)) return res.json({ available: false });
  r.accept(req.userId);
  res.json({ available: true, accepted: true });
});
router.delete('/compta/recus/accord', (req, res) => { r.revoke(req.userId); res.json({ accepted: false }); });
router.post('/compta/recus/lire', async (req, res) => {
  if (!onlyKeys(req.body, ['activityId', 'dataUrl', 'fileName', 'mimeType'])) return res.status(400).json({ error: 'Champ inconnu.' });
  try { res.json(await r.lire(req.userId, req.body)); } catch (e) { fail(res, e); }
});

module.exports = router;
