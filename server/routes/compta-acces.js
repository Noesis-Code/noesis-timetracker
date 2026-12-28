// Routes « Accès comptable » (T07) : /api/compta/access (propriétaire : inviter, liste, retirer ; invité : voir son accès, se retirer) et /api/compta-acces/mine (activités où je suis invité).
// Même garde que le reste de /api/compta (routes/compta.js, montée avant ce fichier) : session, activityId, comptabilité allumée ; un invité n'atteint jamais l'invitation ni le retrait d'un
// autre (la garde répond 403 « compta_lecture_seule » à toute écriture, sauf « leave »). Logique et messages : server/lib/compta-acces.js.
const express = require('express');
const { requireAuth } = require('../lib/session');
const a = require('../lib/compta-acces');
const router = express.Router();

const bad = (res, msg) => res.status(400).json({ error: msg });
const handle = (res, fn, status) => {
  try { res.status(status || 200).json(fn()); } catch (e) {
    if (e instanceof a.AccesError) return res.status(e.status).json({ error: e.message, code: e.code });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const idOf = (req) => (/^\d{1,12}$/.test(req.params.id) ? Number(req.params.id) : null);
const onlyKeys = (b, keys) => !!b && typeof b === 'object' && !Array.isArray(b) && Object.keys(b).every((k) => keys.includes(k));

// Hors /api/compta (pas d'activityId) : activités dont un propriétaire m'a donné l'accès en lecture seule, pour le volet Comptabilité.
router.get('/compta-acces/mine', requireAuth, (req, res) => handle(res, () => a.invitedActivities(req.userId)));

router.get('/compta/access', (req, res) => handle(res, () => (req.readOnly ? { role: 'viewer', access: a.listViewer(req.viewerId, req.aid) } : { role: 'owner', access: a.listOwner(req.userId, req.aid) })));
router.post('/compta/access', (req, res) => {
  if (!onlyKeys(req.body, ['activityId', 'viewer'])) return bad(res, 'Demande invalide.');
  handle(res, () => a.invite(req.userId, req.aid, req.body.viewer), 201);
});
router.post('/compta/access/leave', (req, res) => {
  if (!onlyKeys(req.body, ['activityId'])) return bad(res, 'Demande invalide.');
  if (!req.readOnly) return res.status(404).json({ error: 'Accès introuvable.', code: 'introuvable' }); // le propriétaire ne « se retire » pas
  handle(res, () => a.leave(req.viewerId, req.aid));
});
router.post('/compta/access/:id/revoke', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => a.revoke(req.userId, req.aid, id));
});

module.exports = router;
