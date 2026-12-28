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
const oauth = require('../lib/trade2/oauth');
const div = require('../lib/trade2/dividends');
const imp = require('../lib/trade2/importcsv');
const plan = require('../lib/trade2/plan');
const alerts = require('../lib/trade2/alerts');
const router = express.Router();

// ---- Connexion Questrade par bouton (lot 9) : retour de Questrade ----
// Déclarée AVANT requireAuth : l'utilisateur revient de Questrade dans son navigateur ; sans session il est renvoyé à l'accueil (message « expiré »), jamais une page JSON.
// Redirection (302) vers /?trade2=connected ou /?trade2=error&reason=... : JAMAIS de code, de jeton ni de state dans l'adresse. Le code n'est ni journalisé ni repris dans une erreur.
const noLeak = (res) => { res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); };
const back = (res, reason) => res.redirect(302, reason ? '/?trade2=error&reason=' + reason : '/?trade2=connected');
router.get('/trade2/broker/oauth/callback', async (req, res) => {
  noLeak(res);
  try {
    if (!req.userId) return back(res, 'expired');
    if (sync.limited(req.userId, 'oauthcb')) return back(res, 'unavailable');
    const r = await oauth.complete(req.userId, req.query, sync.activeConnector());
    return back(res, r.ok ? null : r.reason);
  } catch (e) { return back(res, 'exchange'); }
});

router.use('/trade2', requireAuth);
const handle = (res, fn, status) => {
  try { res.set('Cache-Control', 'no-store'); res.status(status || 200).json(fn()); } catch (e) {
    if (e instanceof t.Trade2Error) return res.status(e.status).json(Object.assign({ error: e.message }, e.code ? { code: e.code } : {}, e.renewToken ? { renewToken: true } : {}));
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
// Async (synchro courtier) : même format d'erreur ; rien de secret dans les messages.
const handleAsync = async (res, fn, status) => {
  res.set('Cache-Control', 'no-store');
  try { const out = await fn(); res.status(status || 200).json(out); } catch (e) {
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
// Dividendes et frais payés (lot « dividendes et rendement ») : faits seulement. Une ligne `questrade` est en lecture seule (403) ; seules les saisies `manual` se modifient.
router.get('/trade2/dividends', (req, res) => handle(res, () => div.listDividends(req.userId, { year: str(req.query.year) })));
router.post('/trade2/dividends', (req, res) => handleAsync(res, () => div.addDividend(req.userId, req.body), 201));
router.put('/trade2/dividends/:id', (req, res) => withId(req, res, 'Versement', (id) => handleAsync(res, () => div.updateDividend(req.userId, id, req.body))));
router.delete('/trade2/dividends/:id', (req, res) => withId(req, res, 'Versement', (id) => handle(res, () => div.removeDividend(req.userId, id))));
router.get('/trade2/fees', (req, res) => handle(res, () => div.listFees(req.userId, { year: str(req.query.year) })));
router.post('/trade2/fees', (req, res) => handleAsync(res, () => div.addFee(req.userId, req.body), 201));
router.put('/trade2/fees/:id', (req, res) => withId(req, res, 'Frais', (id) => handleAsync(res, () => div.updateFee(req.userId, id, req.body))));
router.delete('/trade2/fees/:id', (req, res) => withId(req, res, 'Frais', (id) => handle(res, () => div.removeFee(req.userId, id))));
// Projection et cibles (lot 14) : hypothèses et cibles saisies par l'utilisateur, aucune valeur par défaut ; calculs seulement, jamais un conseil. Voir server/lib/trade2/plan.js
router.get('/trade2/projection', (req, res) => handle(res, () => plan.getProjection(req.userId)));
router.put('/trade2/projection', (req, res) => handle(res, () => plan.putProjection(req.userId, req.body)));
router.delete('/trade2/projection', (req, res) => handle(res, () => plan.deleteProjection(req.userId)));
router.get('/trade2/targets', (req, res) => handle(res, () => plan.getTargets(req.userId, str(req.query.by))));
router.put('/trade2/targets', (req, res) => handle(res, () => plan.putTargets(req.userId, str(req.query.by), req.body)));
router.delete('/trade2/targets', (req, res) => handle(res, () => plan.deleteTargets(req.userId, str(req.query.by))));
router.put('/trade2/prices', (req, res) => handle(res, () => t.setPrice(req.userId, req.body)));

// ---- Courtier Questrade (lecture seule, lot 2) : le jeton n'est jamais renvoyé ----
router.post('/trade2/broker/token', (req, res) => {
  if (sync.limited(req.userId, 'token')) return tooMany(res);
  return handle(res, () => sync.saveToken(req.userId, req.body && req.body.token));
});
// Connexion par bouton : renvoie l'adresse d'autorisation de Questrade (le navigateur y est envoyé par le client). Aucun jeton demandé ici.
router.get('/trade2/broker/oauth/start', (req, res) => {
  noLeak(res);
  if (sync.limited(req.userId, 'oauth')) return tooMany(res);
  return handle(res, () => oauth.start(req.userId));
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
// Préférences : l'interrupteur global « Alertes » (alertsEnabled, éteint par défaut, lot 5) voyage avec les autres préférences ; experts.js n'en connaît rien.
const prefsOut = (userId) => Object.assign(ex.getPrefs(userId), { alertsEnabled: alerts.getEnabled(userId) });
router.get('/trade2/prefs', (req, res) => handle(res, () => prefsOut(req.userId)));
router.put('/trade2/prefs', (req, res) => handle(res, () => {
  const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (b.alertsEnabled !== undefined && typeof b.alertsEnabled !== 'boolean') throw new t.Trade2Error(400, 'Valeur invalide.');
  if (b.compareEnabled !== undefined || b.autoSync !== undefined || b.alertsEnabled === undefined) ex.setPrefs(req.userId, b); // lève 400 si la valeur est invalide ou si rien n'est envoyé
  if (b.alertsEnabled !== undefined) alerts.setEnabled(req.userId, b.alertsEnabled);
  return prefsOut(req.userId);
}));
// Alertes (lot 5) : seuils fixés par l'utilisateur, créées désactivées, message neutre. Voir server/lib/trade2/alerts.js
router.get('/trade2/alerts', (req, res) => handle(res, () => alerts.listAlerts(req.userId)));
router.post('/trade2/alerts', (req, res) => handle(res, () => alerts.createAlert(req.userId, req.body), 201));
router.put('/trade2/alerts/:id', (req, res) => withId(req, res, 'Alerte', (id) => handle(res, () => alerts.updateAlert(req.userId, id, req.body))));
router.delete('/trade2/alerts/:id', (req, res) => withId(req, res, 'Alerte', (id) => handle(res, () => alerts.removeAlert(req.userId, id))));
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

// Import CSV (positions et achats) : aperçu sans écriture, puis enregistrement TOUT OU RIEN (le fichier est ré-analysé ici). Le texte n'est jamais conservé ni journalisé.
const importRoute = (name) => (req, res) => {
  res.set('Cache-Control', 'no-store');
  imp[name](req.userId, req.body && req.body.text).then((out) => res.status(200).json(out), (e) => {
    if (e instanceof t.Trade2Error) return res.status(e.status).json(Object.assign({ error: e.message }, e.code ? { code: e.code } : {}, e.errors ? { errors: e.errors, errorsCount: e.errorsCount } : {}));
    return res.status(500).json({ error: 'Erreur du serveur.' });
  });
};
router.post('/trade2/import/preview', importRoute('preview'));
router.post('/trade2/import/commit', importRoute('commit'));

module.exports = router;
