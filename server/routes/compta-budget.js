// Routes « Budget et prévisions » (/api/compta/budget | treasury | breakeven) : validation stricte (400) et codes HTTP seulement ; la logique vit dans server/lib/compta-budget.js.
// Mêmes contrôles que /api/compta (session, activityId, membre de l'activité, Comptabilité allumée sinon 403) : middleware de routes/compta.js. Rien n'est journalisé.
// Les prévisions sont des estimations calculées du journal et des factures ; seuls le budget et la marque fixe / variable d'une charge sont saisis.
const express = require('express');
const { requireAuth } = require('../lib/session');
const base = require('./compta');
const c = require('../lib/compta');
const b = require('../lib/compta-budget');
const router = express.Router();

router.use('/compta', requireAuth);
router.use(['/compta/budget', '/compta/budget-vs-actual', '/compta/treasury', '/compta/breakeven'], base.guard);

const bad = (res, msg) => res.status(400).json({ error: msg });
const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};

router.get('/compta/budget', (req, res) => {
  if (!b.validMonth(req.query.month)) return bad(res, 'Mois invalide (AAAA-MM).');
  handle(res, () => b.budget(req.userId, req.aid, req.query.month));
});
// Corps { activityId, month, lines: [{ account, cents }] } : un montant (cents entiers, 0 = retirer) par catégorie de produits ou de charges du plan comptable.
router.put('/compta/budget', (req, res) => {
  const body = req.body || {};
  if (!b.validMonth(body.month)) return bad(res, 'Mois invalide (AAAA-MM).');
  if (!Array.isArray(body.lines) || body.lines.length === 0 || body.lines.length > b.MAX_LINES) return bad(res, 'Budget invalide (une à ' + b.MAX_LINES + ' catégories).');
  const seen = new Set();
  for (const l of body.lines) {
    if (!l || typeof l !== 'object' || !b.isBudgetAccount(l.account, req.userId, req.aid)) return bad(res, 'Catégorie invalide.');
    if (!Number.isInteger(l.cents) || l.cents < 0 || l.cents > c.MAX_CENTS) return bad(res, 'Montant invalide (0 à 10 000 000 $).');
    if (seen.has(l.account)) return bad(res, 'Catégorie en double.');
    seen.add(l.account);
  }
  handle(res, () => b.saveBudget(req.userId, req.aid, body.month, body.lines.map((l) => ({ account: l.account, cents: l.cents }))));
});
// Prévu contre réel de la plage affichée par Résultats (mêmes paramètres que /compta/results : gran + ref, from + to ou month).
router.get('/compta/budget-vs-actual', (req, res) => {
  const r = base.rangeOfReq(req); if (!r) return bad(res, 'Période invalide.');
  handle(res, () => b.budgetVsActual(req.userId, req.aid, r));
});
router.get('/compta/treasury', (req, res) => handle(res, () => b.treasury(req.userId, req.aid)));
router.get('/compta/breakeven', (req, res) => handle(res, () => b.breakeven(req.userId, req.aid)));
// Marque d'une charge : { activityId, account, kind: 'fixe' | 'variable' | 'auto' } (auto = détection automatique).
router.put('/compta/breakeven/mark', (req, res) => {
  const body = req.body || {};
  if (!b.isBudgetAccount(body.account, req.userId, req.aid) || !b.isExpense(body.account)) return bad(res, 'Catégorie de charge invalide.');
  if (!['fixe', 'variable', 'auto'].includes(body.kind)) return bad(res, 'Choisissez fixe, variable ou automatique.');
  handle(res, () => { b.setMark(req.userId, req.aid, body.account, body.kind); return b.breakeven(req.userId, req.aid); });
});

module.exports = router;
