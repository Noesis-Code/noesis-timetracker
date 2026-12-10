// Modifications proposées (Essor). Logique : server/lib/changeproposals.js.
const express = require('express');
const db = require('../db');
const changeproposals = require('../lib/changeproposals');
const { requireOffer1Access, activityHasEssor } = require('../lib/offer1access');
const { requireAuth } = require('../lib/session');

const router = express.Router();

// Membre de l'activité ET Essor sur cette activité.
function guard(req, res, next) {
  const id = Number(req.params.id);
  const member = Number.isInteger(id) && db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(id, req.userId);
  if (!member) return res.status(403).json({ error: "Vous n'êtes pas membre de cette activité." });
  if (!activityHasEssor(id, req.userId)) return res.status(403).json({ error: 'essor_required' });
  next();
}
function fail(res, e) { res.status(e.statusCode || 500).json({ error: e.statusCode ? e.message : 'Erreur serveur.' }); }
const mw = [requireAuth, requireOffer1Access, guard];

router.get('/activities/:id/change-proposals', ...mw, (req, res) => {
  try { res.json({ proposals: changeproposals.list(Number(req.params.id), req.userId) }); } catch (e) { fail(res, e); }
});
// Demande à l'IA de chercher de nouvelles modifications (propositions seulement ; plafond IA quotidien partagé).
router.post('/activities/:id/change-proposals/generate', ...mw, async (req, res) => {
  try {
    // Étape 1 Expansion : s'il reste des périodes vides sous un objectif annuel, la demande sert à les proposer (UN seul appel IA par demande) ; sinon, recherche habituelle.
    const yp = await require('../lib/yearplanproposals').generate(req.userId, Number(req.params.id));
    // Étape 4 : sinon, tâches proposées pour les objectifs de la semaine encore sans tâche (UN appel IA, jamais deux dans la même demande).
    const skip = (x) => x.nothing || x.configured === false || x.notEssor;
    const wt = skip(yp) ? await require('../lib/weeklytaskproposals').generate(req.userId, Number(req.params.id)) : yp;
    const r = skip(yp) && skip(wt) ? await changeproposals.generate(req.userId, Number(req.params.id), {}) : (skip(yp) ? wt : yp);
    // Étape 5 : report proposé des tâches qui dépassent la capacité de la semaine (sans IA, gratuit, Expansion seulement).
    const wl = require('../lib/weekloadproposals').generate(req.userId, Number(req.params.id));
    res.json({ ...r, added: (r.added || 0) + wl.added, proposals: changeproposals.list(Number(req.params.id), req.userId) });
  } catch (e) { fail(res, e); }
});
router.post('/activities/:id/change-proposals/apply', ...mw, (req, res) => {
  try { res.json(changeproposals.apply(req.userId, Number(req.params.id), (req.body || {}).ids)); } catch (e) { fail(res, e); }
});
router.post('/activities/:id/change-proposals/check', ...mw, (req, res) => {
  try { const b = req.body || {}; res.json(changeproposals.setChecked(Number(req.params.id), b.id, b.checked === true || b.checked === 1 || b.checked === '1')); } catch (e) { fail(res, e); }
});
router.post('/activities/:id/change-proposals/dismiss', ...mw, (req, res) => {
  try { res.json(changeproposals.dismiss(Number(req.params.id), (req.body || {}).ids)); } catch (e) { fail(res, e); }
});

module.exports = router;
