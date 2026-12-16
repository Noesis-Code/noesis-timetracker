// Routes du module « Management » (/api/management) : validation d'entrée et codes HTTP seulement, logique dans server/lib/management.js.
// Propriétaire seul (req.userId). Compte non entreprise : 403 ; module inactif : 403 module_off (modulegate.js). Rien n'est journalisé (Loi 25).
const express = require('express');
const { requireAuth } = require('../lib/session');
const m = require('../lib/management');
const modules = require('../lib/modules');
const router = express.Router();

function allowed(req, res, next) {
  if (!modules.isManagementAllowed(req.userId)) return res.status(403).json({ error: 'Réservé aux comptes entreprise.' });
  next();
}

router.get('/management', requireAuth, allowed, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(m.get(req.userId));
});

router.put('/management', requireAuth, allowed, (req, res) => {
  const b = req.body || {};
  const out = m.put(req.userId, b.doc, b.baseVersion);
  if (!out.ok) return res.status(out.status).json(out.version === undefined ? { error: out.error } : { error: out.error, version: out.version });
  res.json({ version: out.version });
});

module.exports = router;
