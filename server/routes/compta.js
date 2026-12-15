// Routes du module « Comptabilité » (/api/compta/...) : validation stricte de l'entrée et codes HTTP seulement, la logique vit dans
// server/lib/compta.js. Session obligatoire, données du seul compte connecté (req.userId), jamais d'identifiant de compte dans l'URL.
// Chaque requête porte activityId (query ou corps) : l'utilisateur doit être membre de cette activité ET l'avoir allumée (comptaOn,
// panneau d'édition de l'activité) ; sinon 403 code « compta_off ». Chaque activité a sa propre comptabilité. Rien n'est journalisé (Loi 25).
const express = require('express');
const { requireAuth } = require('../lib/session');
const c = require('../lib/compta');
const router = express.Router();

router.use('/compta', requireAuth);
router.use('/compta', (req, res, next) => {
  const raw = req.method === 'GET' ? req.query.activityId : (req.body || {}).activityId !== undefined ? req.body.activityId : req.query.activityId;
  const aid = typeof raw === 'number' ? raw : (/^\d{1,12}$/.test(String(raw)) ? Number(raw) : NaN);
  if (!Number.isInteger(aid) || aid <= 0) return res.status(400).json({ error: 'Activité invalide.' });
  if (!c.activityAllowed(req.userId, aid)) return res.status(403).json({ error: 'La comptabilité n\'est pas activée pour cette activité.', code: 'compta_off' });
  req.aid = aid;
  next();
});

const bad = (res, msg) => res.status(400).json({ error: msg });
const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const cents = (v) => Number.isInteger(v) && v >= 0 && v <= c.MAX_CENTS;
const text = (v, max) => (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v.trim() : null);
// N° de taxe : facultatif, 30 caractères au plus, lettres, chiffres, espaces et tirets.
const taxNo = (v) => (v === undefined || v === null || v === '' ? '' : (typeof v === 'string' && v.trim().length <= 30 && /^[A-Za-z0-9 -]+$/.test(v.trim()) ? v.trim() : null));

router.get('/compta/journal', (req, res) => {
  if (!c.isMonth(req.query.month)) return bad(res, 'Mois invalide (AAAA-MM).');
  handle(res, () => c.journal(req.userId, req.aid, req.query.month));
});
router.get('/compta/summary', (req, res) => {
  if (!c.isMonth(req.query.month)) return bad(res, 'Mois invalide (AAAA-MM).');
  handle(res, () => c.summary(req.userId, req.aid, req.query.month));
});
router.get('/compta/results', (req, res) => {
  if (!c.isMonth(req.query.month)) return bad(res, 'Mois invalide (AAAA-MM).');
  handle(res, () => c.results(req.userId, req.aid, req.query.month));
});

router.post('/compta/entries', (req, res) => {
  const b = req.body || {};
  if (!['ach', 'chg', 'enc'].includes(b.type)) return bad(res, 'Type de saisie invalide.');
  if (!c.isDate(b.date)) return bad(res, 'Date invalide.');
  if (b.type === 'enc') {
    if (!cents(b.card) || !cents(b.cash)) return bad(res, 'Montants invalides.');
    if (b.card + b.cash <= 0) return bad(res, 'Indiquez un montant encaissé.');
    return handle(res, () => c.createEntry(req.userId, req.aid, { type: 'enc', date: b.date, card: b.card, cash: b.cash }));
  }
  const supplier = text(b.supplier, 80);
  if (!supplier) return bad(res, 'Le fournisseur est obligatoire.');
  if (!c.CATEGORIES[b.type].includes(b.category)) return bad(res, 'Catégorie invalide.');
  if (!cents(b.amount) || b.amount <= 0) return bad(res, 'Le montant doit être supérieur à 0.');
  if (!c.TAX_MODES.includes(b.taxMode)) return bad(res, 'Taxes invalides.');
  const tpsNo = taxNo(b.tpsNo), tvqNo = taxNo(b.tvqNo);
  if (tpsNo === null || tvqNo === null) return bad(res, 'N° de taxe invalide.');
  if (typeof b.paid !== 'boolean' || (b.receipt !== undefined && typeof b.receipt !== 'boolean')) return bad(res, 'Saisie invalide.');
  handle(res, () => c.createEntry(req.userId, req.aid, { type: b.type, date: b.date, supplier, category: b.category, amount: b.amount, taxMode: b.taxMode, tpsNo, tvqNo, paid: b.paid, receipt: !!b.receipt }));
});

const idOf = (req) => (/^\d{1,12}$/.test(req.params.id) ? Number(req.params.id) : null);
router.post('/compta/entries/:id/pay', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const date = (req.body || {}).date === undefined ? c.today() : req.body.date;
  if (!c.isDate(date)) return bad(res, 'Date invalide.');
  handle(res, () => c.pay(req.userId, req.aid, id, date));
});
router.post('/compta/entries/:id/cancel', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => c.cancel(req.userId, req.aid, id));
});
router.put('/compta/months/:month/lock', (req, res) => {
  if (!c.isMonth(req.params.month)) return bad(res, 'Mois invalide (AAAA-MM).');
  if (!req.body || typeof req.body.locked !== 'boolean') return bad(res, 'Indiquez verrouillé ou non.');
  handle(res, () => c.setLock(req.userId, req.aid, req.params.month, req.body.locked));
});

module.exports = router;
