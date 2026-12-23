// Clé API personnelle (« Noèsis utilise mon IA ») : GET / PUT / DELETE /api/ai-key. La clé n'est jamais renvoyée. Voir server/lib/aikey.js.
const express = require('express');
const aikey = require('../lib/aikey');
const { requireAuth } = require('../lib/session');
const router = express.Router();

router.get('/api/ai-key', requireAuth, (req, res) => { res.set('Cache-Control', 'no-store'); res.json(aikey.status(req.userId)); });
router.put('/api/ai-key', requireAuth, async (req, res) => {
  if (aikey.limited(req.userId)) return res.status(429).json({ error: "Trop d'essais. Réessayez plus tard." });
  try {
    const b = req.body || {};
    res.set('Cache-Control', 'no-store');
    res.json(await aikey.save(req.userId, b.provider, b.key));
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('[aikey] enregistrement', err.message);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});
router.delete('/api/ai-key', requireAuth, (req, res) => { aikey.remove(req.userId); res.json({ ok: true }); });

module.exports = router;
