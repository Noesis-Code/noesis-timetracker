// Routes de Capitale, lot 1 « Activité rémunératrice » (/api/capitale/...) : validation de l'entrée et codes HTTP seulement, la logique vit dans server/lib/capitale.js.
// Session obligatoire, données du seul compte connecté (req.userId). Rien n'est journalisé (Loi 25).
const express = require('express');
const { requireAuth } = require('../lib/session');
const c = require('../lib/capitale');
const router = express.Router();

router.use('/capitale', requireAuth);
router.use(require('./capitale-paie')); // lot 3 : fréquence de paie, paies à répartir
router.use(require('./capitale-salarie')); // lot 6 : retenues, heures supplémentaires, congés payés, banque d'heures
router.use(require('./capitale-reglages')); // lot 5 : réglages globaux de Capitale (/capitale/prefs)
const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof c.CapitaleError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const idOf = (v) => (/^\d{1,12}$/.test(String(v)) ? Number(v) : NaN);
const bad = (res, msg) => res.status(400).json({ error: msg });

router.get('/capitale/activities', (req, res) => handle(res, () => ({ activities: c.listSettings(req.userId) })));
router.get('/capitale/activities/:id', (req, res) => { const id = idOf(req.params.id); if (!Number.isInteger(id)) return bad(res, 'Activité invalide.'); handle(res, () => c.getSettings(req.userId, id)); });
router.put('/capitale/activities/:id', (req, res) => { const id = idOf(req.params.id); if (!Number.isInteger(id)) return bad(res, 'Activité invalide.'); handle(res, () => c.saveSettings(req.userId, id, req.body, req.timezone)); });
router.get('/capitale/shifts', (req, res) => handle(res, () => c.listShifts(req.userId, { from: req.query.from, to: req.query.to, activityId: req.query.activityId })));
// Revenu : agrégat d'une semaine, d'un mois ou d'une année (un bloc par devise), filtre facultatif par activité.
router.get('/capitale/revenue', (req, res) => handle(res, () => c.revenue(req.userId, { gran: req.query.gran, ref: req.query.ref, activityId: req.query.activityId }, req.timezone)));
// Historique de Capitale (lecture seule) : les seuls quarts rémunérés d'une période, avec montants et détail ; mêmes paramètres que /revenue.
router.get('/capitale/history', (req, res) => handle(res, () => c.history(req.userId, { gran: req.query.gran, ref: req.query.ref, activityId: req.query.activityId }, req.timezone)));
router.get('/capitale/shifts/:entryId', (req, res) => { const id = idOf(req.params.entryId); if (!Number.isInteger(id)) return bad(res, 'Quart invalide.'); handle(res, () => c.getShift(req.userId, id)); });
// Montants d'un quart (à l'arrêt du chrono) ; idempotent : rejouer la même requête donne le même état.
router.put('/capitale/shifts/:entryId/amounts', (req, res) => { const id = idOf(req.params.entryId); if (!Number.isInteger(id)) return bad(res, 'Quart invalide.'); handle(res, () => c.saveAmounts(req.userId, id, req.body)); });
// Modifier un quart : heures (la ligne du chrono est modifiée), salaire corrigé à la main, pourboire, montant exceptionnel.
router.put('/capitale/shifts/:entryId', (req, res) => { const id = idOf(req.params.entryId); if (!Number.isInteger(id)) return bad(res, 'Quart invalide.'); handle(res, () => c.editShift(req.userId, id, req.body, req.timezone)); });

module.exports = router;
