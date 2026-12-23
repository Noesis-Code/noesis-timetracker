// Routes de Capitale, lot 3 « Paie » (/api/capitale/...) : validation de l'entrée et codes HTTP seulement, la logique vit dans server/lib/capitale-paie.js.
// Montées par server/routes/capitale.js (session déjà exigée). Données du seul compte connecté (req.userId). Rien n'est journalisé (Loi 25).
const express = require('express');
const p = require('../lib/capitale-paie');
const { CapitaleError } = require('../lib/capitale');
const router = express.Router();

const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof CapitaleError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const idOf = (v) => (/^\d{1,12}$/.test(String(v)) ? Number(v) : NaN);
const payId = (v) => (/^v\d{1,12}$/.test(String(v)) ? String(v) : idOf(v)); // « v12 » : versement à soi d'un Projet (lot 8) ; sinon une paie
const bad = (res, msg) => res.status(400).json({ error: msg });
const today = (req) => (p.validIso(req.query.today) ? req.query.today : undefined); // date locale de l'appareil (même convention que /api/goals/today)

router.get('/capitale/activities/:id/paie', (req, res) => { const id = idOf(req.params.id); if (!Number.isInteger(id)) return bad(res, 'Activité invalide.'); handle(res, () => p.getPaie(req.userId, id, today(req))); });
router.put('/capitale/activities/:id/paie', (req, res) => { const id = idOf(req.params.id); if (!Number.isInteger(id)) return bad(res, 'Activité invalide.'); handle(res, () => p.savePaie(req.userId, id, req.body, today(req))); });
// Paies à répartir (crée celles qui sont échues) ; ?status=confirmed pour les paies validées.
router.get('/capitale/payouts', (req, res) => handle(res, () => p.listPayouts(req.userId, { status: req.query.status }, today(req))));
router.get('/capitale/payouts/:id', (req, res) => { const id = payId(req.params.id); if (typeof id !== 'string' && !Number.isInteger(id)) return bad(res, 'Paie invalide.'); handle(res, () => p.getPayout(req.userId, id)); });
// Valider la répartition : idempotent (rejouer ne double rien).
router.put('/capitale/payouts/:id/validate', (req, res) => { const id = payId(req.params.id); if (typeof id !== 'string' && !Number.isInteger(id)) return bad(res, 'Paie invalide.'); handle(res, () => p.validate(req.userId, id, req.body, today(req))); });

module.exports = router;
