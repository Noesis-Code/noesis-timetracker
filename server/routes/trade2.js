// Routes du module « Trade » (Trade 2, /api/trade2/...) : validation d'entrée et codes HTTP seulement, la logique vit dans server/lib/trade2/.
// Session obligatoire, données du seul compte connecté (req.userId). Module inactif : 403 module_off (modulegate.js). Seul le journal de synchro du courtier (sans secret) est conservé.
// Fiche : docs/trade/trade2-socle.md
const express = require('express');
const { requireAuth } = require('../lib/session');
const t = require('../lib/trade2');
const sync = require('../lib/trade2/sync');
const ex = require('../lib/trade2/experts');
const dump = require('../lib/trade2/exportdata');
const erase = require('../lib/trade2/erase');
const router = express.Router();

router.use('/trade2', requireAuth);
const handle = (res, fn, status) => {
  try { res.set('Cache-Control', 'no-store'); res.status(status || 200).json(fn()); } catch (e) {
    if (e instanceof t.Trade2Error) return res.status(e.status).json(Object.assign({ error: e.message }, e.code ? { code: e.code } : {}, e.renewToken ? { renewToken: true } : {}));
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
// Async (synchro courtier) : même format d'erreur ; rien de secret dans les messages.
const handleAsync = async (res, fn) => {
  res.set('Cache-Control', 'no-store');
  try { res.json(await fn()); } catch (e) {
    if (e instanceof t.Trade2Error) return res.status(e.status).json(Object.assign({ error: e.message }, e.code ? { code: e.code } : {}, e.renewToken ? { renewToken: true } : {}));
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const tooMany = (res) => res.status(429).json({ error: 'Trop de demandes pour l’instant. Réessayez dans quelques minutes.' });
const idOf = (v) => (/^\d{1,12}$/.test(String(v)) ? Number(v) : NaN);
const str = (v) => (typeof v === 'string' ? v : undefined);
const withId = (req, res, label, fn) => { const id = idOf(req.params.id); if (!Number.isInteger(id)) return res.status(400).json({ error: label + ' invalide.' }); return fn(id); };

router.get('/trade2/portfolio', (req, res) => handle(res, () => t.getPortfolio(req.userId)));
router.get('/trade2/positions', (req, res) => handle(res, () => ({ positions: t.listPositions(req.userId) })));
router.get('/trade2/allocation', (req, res) => handle(res, () => t.getAllocation(req.userId, str(req.query.by) || 'sector')));
router.get('/trade2/history', (req, res) => handle(res, () => t.getHistory(req.userId, { freq: str(req.query.freq), by: str(req.query.by), symbol: str(req.query.symbol) })));
router.get('/trade2/positions/:id', (req, res) => withId(req, res, 'Position', (id) => handle(res, () => t.getPosition(req.userId, id))));
router.post('/trade2/positions', (req, res) => handle(res, () => t.addPosition(req.userId, req.body, 'manuel'), 201));
router.put('/trade2/positions/:id', (req, res) => withId(req, res, 'Position', (id) => handle(res, () => t.updatePosition(req.userId, id, req.body))));
router.delete('/trade2/positions/:id', (req, res) => withId(req, res, 'Position', (id) => handle(res, () => t.removePosition(req.userId, id))));
router.post('/trade2/positions/:id/purchases', (req, res) => withId(req, res, 'Position', (id) => handle(res, () => t.addPurchase(req.userId, id, req.body, 'manuel'), 201)));
router.put('/trade2/purchases/:id', (req, res) => withId(req, res, 'Achat', (id) => handle(res, () => t.updatePurchase(req.userId, id, req.body))));
router.delete('/trade2/purchases/:id', (req, res) => withId(req, res, 'Achat', (id) => handle(res, () => t.removePurchase(req.userId, id))));
// Export Loi 25 (lot 6b) : téléchargement JSON des données Trade du compte connecté, sans jeton, code ni empreinte.
router.get('/trade2/export', (req, res) => {
  handle(res, () => {
    const out = dump.exportTrade(req.userId);
    res.set('Content-Disposition', 'attachment; filename="trade-donnees-' + new Date().toISOString().slice(0, 10) + '.json"');
    return out;
  });
});
// Suppression globale (lot 8a, irréversible) : résumé de ce qui sera effacé, puis effacement avec { confirm: "SUPPRIMER" } exact. Patrimoine et compte conservés (sauf la ligne source trade2).
router.get('/trade2/data/summary', (req, res) => handle(res, () => erase.summary(req.userId)));
router.delete('/trade2/data', (req, res) => {
  if (!req.body || req.body.confirm !== erase.CONFIRM_WORD) {
    return res.set('Cache-Control', 'no-store').status(400).json({ error: 'Pour confirmer la suppression de toutes vos données Trade, saisissez exactement le mot ' + erase.CONFIRM_WORD + '.', code: 'confirm_required' });
  }
  if (sync.limited(req.userId, 'erase')) return tooMany(res);
  return handle(res, () => erase.deleteAll(req.userId));
});
router.put('/trade2/prices', (req, res) => handle(res, () => t.setPrice(req.userId, req.body)));

// ---- Courtier Questrade (lecture seule, lot 2) : le jeton n'est jamais renvoyé ----
router.post('/trade2/broker/token', (req, res) => {
  if (sync.limited(req.userId, 'token')) return tooMany(res);
  return handle(res, () => sync.saveToken(req.userId, req.body && req.body.token));
});
router.get('/trade2/broker/status', (req, res) => handle(res, () => sync.status(req.userId)));
router.delete('/trade2/broker/token', (req, res) => handle(res, () => sync.deleteToken(req.userId)));
router.post('/trade2/sync', (req, res) => {
  if (sync.limited(req.userId, 'sync')) return tooMany(res);
  return handleAsync(res, () => sync.sync(req.userId));
});
router.get('/trade2/sync-log', (req, res) => {
  const q = req.query.limit;
  handle(res, () => sync.syncLog(req.userId, q === undefined ? undefined : (/^\d{1,6}$/.test(String(q)) ? Number(q) : NaN)));
});

// ---- Experts (lot 3) : option de comparaison, partage expert, abonnements. Voir server/lib/trade2/experts.js ----
router.get('/trade2/prefs', (req, res) => handle(res, () => ex.getPrefs(req.userId)));
router.put('/trade2/prefs', (req, res) => handle(res, () => ex.setPrefs(req.userId, req.body)));
router.get('/trade2/expert/settings', (req, res) => handle(res, () => ex.getExpertSettings(req.userId)));
router.put('/trade2/expert/settings', (req, res) => handle(res, () => ex.putExpertSettings(req.userId, req.body)));
router.get('/trade2/expert/followers', (req, res) => handle(res, () => ex.listFollowers(req.userId)));
router.post('/trade2/expert/followers/:id/accept', (req, res) => withId(req, res, 'Abonné', (id) => handle(res, () => ex.acceptFollower(req.userId, id))));
router.post('/trade2/expert/followers/:id/refuse', (req, res) => withId(req, res, 'Abonné', (id) => handle(res, () => ex.refuseFollower(req.userId, id))));
router.delete('/trade2/expert/followers/:id', (req, res) => withId(req, res, 'Abonné', (id) => handle(res, () => ex.removeFollower(req.userId, id))));
router.get('/trade2/experts', (req, res) => handle(res, () => ex.listExperts(req.userId)));
router.post('/trade2/experts/follow', (req, res) => {
  if (ex.limited(req.userId, 'follow')) return tooMany(res);
  return handle(res, () => ex.follow(req.userId, req.body));
});
const expertId = (req, res, fn) => (/^[\w.-]{1,64}$/.test(req.params.id) ? fn(req.params.id) : handle(res, () => { throw new t.Trade2Error(404, 'Expert introuvable.'); }));
router.delete('/trade2/experts/:id', (req, res) => expertId(req, res, (id) => handle(res, () => ex.unfollow(req.userId, id))));
router.get('/trade2/experts/:id/portfolio', (req, res) => expertId(req, res, (id) => handle(res, () => ex.expertPortfolio(req.userId, id))));
router.get('/trade2/experts/:id/positions/:symbol', (req, res) => expertId(req, res, (id) => handle(res, () => ex.expertPosition(req.userId, id, req.params.symbol))));
router.get('/trade2/experts/:id/compare', (req, res) => expertId(req, res, (id) => handle(res, () => ex.compare(req.userId, id))));

module.exports = router;
