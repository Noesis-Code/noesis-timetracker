// Routes du module « Management » (/api/management) : validation d'entrée et codes HTTP seulement, logique dans server/lib/management.js.
// Rôles réels : Direction (propriétaire/responsable d'activité), Responsable, Acteur, Visionneur (employé relié par `uid`) ; le document est UN par activité (clé = propriétaire). Une activité à la fois (?activityId=, corps { activityId }). activité sans l'interrupteur « Management » : 403 management_off ;
// module éteint (modulegate.js) : 403 module_off. Rien n'est journalisé (Loi 25).
const express = require('express');
const { requireAuth } = require('../lib/session');
const m = require('../lib/management');
const router = express.Router();

function actId(v) { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; }
const forbidden = (res) => res.status(403).json({ error: 'Accès refusé.', code: 'management_forbidden' });
// Résout activité, document (clé = propriétaire de l'activité) et rôle réel. Direction : « Management » doit être allumé pour elle (management_off sinon).
function resolve(req, res, v) {
  const id = actId(v);
  if (!id) { res.status(400).json({ error: 'Activité invalide.' }); return null; }
  const owner = m.docOwner(id), cur = owner ? m.get(owner, id) : null;
  const r = cur ? m.roleOf(req.userId, id, cur.doc) : null;
  if (!r) { forbidden(res); return null; }
  if (r.role === 'dir' && !m.isOn(req.userId, id)) { res.status(403).json({ error: 'Management est éteint pour cette activité.', code: 'management_off' }); return null; }
  return { id, owner, cur, r };
}

router.get('/management', requireAuth, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const x = resolve(req, res, req.query.activityId); if (!x) return;
  res.json({ doc: m.viewFor(x.r.role, x.r.personId, x.cur.doc), version: x.cur.version, me: x.r });
});

router.put('/management', requireAuth, (req, res) => {
  const b = req.body || {};
  const x = resolve(req, res, b.activityId); if (!x) return;
  if (x.r.role !== 'dir') return forbidden(res); // document complet : Direction seulement
  const out = m.put(x.owner, x.id, b.doc, b.baseVersion);
  if (!out.ok) return res.status(out.status).json(out.version === undefined ? { error: out.error } : { error: out.error, version: out.version });
  res.json({ version: out.version });
});

// Opération ciblée : droit et périmètre contrôlés par le serveur, journal signé par le serveur.
router.post('/management/op', requireAuth, (req, res) => {
  const b = req.body || {};
  const x = resolve(req, res, b.activityId); if (!x) return;
  if (typeof b.op !== 'string') return res.status(400).json({ error: 'Opération invalide.' });
  const out = m.op(req.userId, x.id, b.op, b);
  if (!out.ok) return res.status(out.status).json({ error: out.error });
  res.json({ version: out.version, doc: out.doc, me: out.me });
});

module.exports = router;
