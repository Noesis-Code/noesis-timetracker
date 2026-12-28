// Routes du volet Capital, pages Patrimoine (/api/patrimoine/...) : validation de l'entrée et codes HTTP seulement, la logique vit dans server/lib/patrimoine.js.
// Session obligatoire, données du seul compte connecté (req.userId). Rien n'est journalisé (Loi 25). Fiche : docs/fonctionnalites/patrimoine.md
const express = require('express');
const { requireAuth } = require('../lib/session');
const p = require('../lib/patrimoine');
const rapport = require('../lib/patrimoine-rapport');
const router = express.Router();

router.use('/patrimoine', requireAuth);
const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof p.PatrimoineError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const idOf = (req) => (/^\d{1,12}$/.test(req.params.id) ? Number(req.params.id) : NaN);

router.get('/patrimoine', (req, res) => handle(res, () => ({ accounts: p.listAccounts(req.userId), shares: p.ownShares(req.userId), people: p.people(req.userId), received: p.received(req.userId) })));
router.get('/patrimoine/summary', (req, res) => handle(res, () => p.summary(req.userId, { sector: req.query.sector, place: req.query.place })));
router.post('/patrimoine/accounts', (req, res) => handle(res, () => p.addAccount(req.userId, req.body || {}, 'manuel')));
router.post('/patrimoine/import', (req, res) => handle(res, () => p.importRows(req.userId, (req.body || {}).rows)));
router.post('/patrimoine/suggest', (req, res) => handle(res, () => p.suggest((req.body || {}).text)));
router.put('/patrimoine/accounts/:id', (req, res) => { const id = idOf(req); if (!Number.isInteger(id)) return res.status(400).json({ error: 'Compte invalide.' }); handle(res, () => p.updateAccount(req.userId, id, req.body || {})); });
router.delete('/patrimoine/accounts/:id', (req, res) => { const id = idOf(req); if (!Number.isInteger(id)) return res.status(400).json({ error: 'Compte invalide.' }); handle(res, () => p.removeAccount(req.userId, id)); });
router.get('/patrimoine/debts', (req, res) => handle(res, () => p.listDebts(req.userId)));
router.post('/patrimoine/debts', (req, res) => handle(res, () => p.addDebt(req.userId, req.body || {})));
router.put('/patrimoine/debts/:id', (req, res) => { const id = idOf(req); if (!Number.isInteger(id)) return res.status(400).json({ error: 'Dette invalide.' }); handle(res, () => p.updateDebt(req.userId, id, req.body || {})); });
router.delete('/patrimoine/debts/:id', (req, res) => { const id = idOf(req); if (!Number.isInteger(id)) return res.status(400).json({ error: 'Dette invalide.' }); handle(res, () => p.removeDebt(req.userId, id)); });
router.get('/patrimoine/networth', (req, res) => handle(res, () => p.networth(req.userId)));
// Export pour le comptable (CSV, année civile) : le compte connecté seulement, produit à la demande, jamais conservé ni journalisé.
router.get('/patrimoine/report', (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const out = rapport.report(req.userId, typeof req.query.year === 'string' || req.query.year === undefined ? req.query.year : 'x');
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="patrimoine-' + out.year + '.csv"').send(out.csv);
  } catch (e) {
    if (e instanceof rapport.RapportError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
});
router.put('/patrimoine/shares', (req, res) => handle(res, () => p.setShare(req.userId, req.body)));
router.delete('/patrimoine/shares/:id', (req, res) => { const id = idOf(req); if (!Number.isInteger(id)) return res.status(400).json({ error: 'Partage invalide.' }); handle(res, () => p.removeShare(req.userId, id)); });

module.exports = router;
