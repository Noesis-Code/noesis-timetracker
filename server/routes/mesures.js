// Mesures du Graphique : variables libres et séries « Dans l'app » (logique dans server/lib/mesures.js).
const express = require('express');
const mesures = require('../lib/mesures');
const router = express.Router();
function run(fn) {
  return (req, res) => {
    if (!req.userId) return res.status(400).json({ error: 'userId requis.' });
    try { res.json(fn(req)); } catch (err) {
      if (err && err.statusCode) return res.status(err.statusCode).json({ error: err.message });
      console.error('[mesures] ' + req.method + ' ' + req.originalUrl.split('?')[0], err);
      res.status(500).json({ error: 'Impossible pour le moment : réessayez dans un instant.' });
    }
  };
}
router.get('/mesures', run((req) => mesures.lire(req.userId)));
router.post('/mesures/variables', run((req) => mesures.creer(req.userId, req.body)));
router.put('/mesures/variables/:id', run((req) => mesures.modifier(req.userId, req.params.id, req.body)));
router.post('/mesures/variables/:id/releves', run((req) => mesures.releve(req.userId, req.params.id, req.body)));
module.exports = router;
