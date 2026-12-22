// Routes de Capitale, lot 5 « Réglages » (/api/capitale/prefs) : validation de l'entrée et codes HTTP seulement, la logique vit dans server/lib/capitale-reglages.js.
// Montées par server/routes/capitale.js (session déjà exigée, module « Capitale » vérifié par modulegate). Données du seul compte connecté. Rien n'est journalisé (Loi 25).
const express = require('express');
const r = require('../lib/capitale-reglages');
const { CapitaleError } = require('../lib/capitale');
const router = express.Router();

const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof CapitaleError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};

router.get('/capitale/prefs', (req, res) => handle(res, () => ({ prefs: r.getPrefs(req.userId) })));
router.put('/capitale/prefs', (req, res) => handle(res, () => ({ prefs: r.savePrefs(req.userId, req.body) })));

module.exports = router;
