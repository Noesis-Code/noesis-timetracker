// Routes du module « Management » (/api/management) : validation d'entrée et codes HTTP seulement, logique dans server/lib/management.js.
// Propriétaire seul (req.userId), une activité à la fois (?activityId=, corps { activityId }). Compte non entreprise : 403 ; activité sans l'interrupteur « Management » : 403 management_off ;
// module éteint (modulegate.js) : 403 module_off. Rien n'est journalisé (Loi 25).
const express = require('express');
const { requireAuth } = require('../lib/session');
const m = require('../lib/management');
const modules = require('../lib/modules');
const router = express.Router();

function allowed(req, res, next) {
  if (!modules.isManagementAllowed(req.userId)) return res.status(403).json({ error: 'Réservé aux comptes entreprise.' });
  next();
}
function actId(v) { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; }
function checkActivity(req, res, v) {
  const id = actId(v);
  if (!id) { res.status(400).json({ error: 'Activité invalide.' }); return null; }
  if (!m.isOn(req.userId, id)) { res.status(403).json({ error: 'Management est éteint pour cette activité.', code: 'management_off' }); return null; }
  return id;
}

router.get('/management', requireAuth, allowed, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const id = checkActivity(req, res, req.query.activityId); if (!id) return;
  res.json(m.get(req.userId, id));
});

router.put('/management', requireAuth, allowed, (req, res) => {
  const b = req.body || {};
  const id = checkActivity(req, res, b.activityId); if (!id) return;
  const out = m.put(req.userId, id, b.doc, b.baseVersion);
  if (!out.ok) return res.status(out.status).json(out.version === undefined ? { error: out.error } : { error: out.error, version: out.version });
  res.json({ version: out.version });
});

module.exports = router;
