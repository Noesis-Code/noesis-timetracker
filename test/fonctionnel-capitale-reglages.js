// Test fonctionnel : Capitale lot 5 « Réglages » : modules « Capitale » et « Trade » indépendants (comptes existants intacts), réglages globaux (validation, valeurs invalides,
// isolation entre comptes), devise par activité propagée aux quarts et aux paies, interrupteur général Pourboires, lien d'activité et couleur (palette existante), période par défaut.
// Usage : node test/fonctionnel-capitale-reglages.js (serveur réel, données temporaires).
const { startServer, client, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
process.env.NOESIS_DATA_DIR = process.env.NOESIS_DATA_DIR || require('./lib/tmpdir').mkTmp('tmt-capregl-');

// ---- Modules (unitaire, base du processus) ----
const db = require('../server/db');
const M = require('../server/lib/modules');
const gate = require('../server/lib/modulegate');
db.prepare("INSERT INTO users (id, name, createdAt) VALUES ('m1', 'Test', '2026-01-01')").run();
db.prepare("INSERT INTO users (id, name, createdAt) VALUES ('m2', 'Test', '2026-01-01')").run();
process.env.TRADE2_ALLOWED_USER_IDS = 'm1';
let m = M.getModules('m1');
assert(m.capitale === true && m.trade2 === false, 'compte existant (colonne NULL) : Capitale reste actif, Trade éteint');
assert(M.MODULES.capitale.requires.length === 0 && M.MODULES.trade2.requires.length === 0 && M.MODULES.trade2.label === 'Trade' && M.MODULES.capitale.label === 'Capitale', 'Capitale et Trade : modules sans prérequis');
let r = M.setModules('m1', { trade2: true });
assert(r.ok && M.isEnabled('m1', 'trade2') && M.isEnabled('m1', 'capitale'), 'Trade activé seul : Capitale reste actif');
r = M.setModules('m1', { capitale: false });
assert(r.ok && !M.isEnabled('m1', 'capitale') && M.isEnabled('m1', 'trade2'), 'Capitale éteint seul : Trade reste actif (indépendants)');
r = M.setModules('m1', { trade2: false });
assert(r.ok && !M.isEnabled('m1', 'capitale') && !M.isEnabled('m1', 'trade2'), 'les deux éteints : accepté');
r = M.setModules('m1', { capitale: true });
assert(r.ok && M.isEnabled('m1', 'capitale') && !M.isEnabled('m1', 'trade2'), 'Capitale rallumé seul : Trade reste éteint');
r = M.setModules('m2', { trade2: true });
assert(!r.ok && r.status === 403 && !M.isEnabled('m2', 'trade2'), 'Trade refusé pour un compte hors liste');
assert(!M.list('m2').some((x) => x.id === 'trade2') && M.list('m2').some((x) => x.id === 'capitale'), 'liste : Trade seulement pour un compte autorisé, Capitale pour tous');
M.setModules('m1', { capitale: false });
assert(gate.blockedModule('m1', '/api/capitale/activities', 'GET') === 'capitale' && gate.blockedModule('m1', '/api/capitale/prefs', 'PUT') === 'capitale' && gate.blockedModule('m1', '/api/trade2/x', 'GET') === 'trade2', 'portail : /api/capitale/* suit Capitale, /api/trade2/* suit Trade');
M.setModules('m1', { capitale: true });
assert(gate.blockedModule('m1', '/api/capitale/prefs', 'GET') === null, 'portail : Capitale allumé, rien de bloqué');
assert(M.defaults().capitale === true && M.defaults().trade2 === false, 'nouveau compte : Capitale actif, Trade éteint');

// Export Loi 25 (base du processus) : les réglages sont dans la clé « capitale ».
db.prepare("INSERT INTO capitale_prefs (userId, period, hoursRounding, color, updatedAt) VALUES ('m1', 'month', 15, '#7462a6', '2026-12-22')").run();
const ex = require('../server/lib/dataexport').buildUserExport('m1');
assert(ex.capitale && Array.isArray(ex.capitale.prefs) && ex.capitale.prefs.length === 1 && ex.capitale.prefs[0].period === 'month' && ex.capitale.prefs[0].hoursRounding === 15, 'export : les réglages sont dans la clé « capitale »');

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'cr1'); const o = await newUser(s.base, 'cr2');
    const { c, activityId: A } = u;
    const H = 3600 * 1000;
    assert((await client(s.base).get('/api/capitale/prefs')).status === 401, 'sans session : 401');
    // Valeurs par défaut
    let r = await c.get('/api/capitale/prefs');
    const d = r.body.prefs;
    assert(r.status === 200 && d.revenueVisible === true && d.hoursRounding === 0 && d.period === 'week' && d.shiftDef === 'punch' && d.tipsEnabled === true && d.capitaleActivityId === null && d.tradeActivityId === null && d.color === '', 'réglages par défaut (rien de lié, violet)');
    // Enregistrement partiel, valeurs conservées
    r = await c.put('/api/capitale/prefs', { hoursRounding: 15, period: 'month', shiftDef: 'day', revenueVisible: false });
    assert((await c.get('/api/capitale/revenue?gran=week')).body.revenueVisible === false, 'visibilité du revenu éteinte : la page Revenu le sait (montants masqués)');
    assert(r.status === 200 && r.body.prefs.hoursRounding === 15 && r.body.prefs.period === 'month' && r.body.prefs.shiftDef === 'day' && r.body.prefs.revenueVisible === false && r.body.prefs.tipsEnabled === true, 'réglages enregistrés');
    r = await c.put('/api/capitale/prefs', { hoursRounding: 5 });
    assert(r.body.prefs.hoursRounding === 5 && r.body.prefs.period === 'month', 'un envoi partiel ne touche pas le reste');
    // Valeurs invalides
    const bads = [{ capitaleActivityId: true }, { tradeActivityId: [1] }, { hoursRounding: 7 }, { hoursRounding: '5' }, { period: 'jour' }, { shiftDef: 'x' }, { revenueVisible: 'oui' }, { tipsEnabled: 1 }, { color: 'rouge' }, { color: '#123456' }, { color: 5 }, { capitaleActivityId: 'abc' }, { capitaleActivityId: 0 }, { tradeActivityId: 1.5 }];
    for (const b of bads) assert((await c.put('/api/capitale/prefs', b)).status === 400, 'refusé : ' + JSON.stringify(b));
    assert((await c.put('/api/capitale/prefs', [1])).status === 400, 'corps non objet refusé');
    assert((await c.get('/api/capitale/prefs')).body.prefs.hoursRounding === 5, 'les refus ne changent rien');
    // Lien d'activité et couleur
    assert((await c.put('/api/capitale/prefs', { capitaleActivityId: o.activityId })).status === 404, 'activité d’un autre compte refusée');
    r = await c.put('/api/capitale/prefs', { capitaleActivityId: A, tradeActivityId: A });
    assert(r.status === 200 && r.body.prefs.capitaleActivityId === A && r.body.prefs.tradeActivityId === A, 'Capitale et Trade liés à la même activité');
    r = await c.put('/api/capitale/prefs', { tradeActivityId: null });
    assert(r.body.prefs.tradeActivityId === null && r.body.prefs.capitaleActivityId === A, 'un lien se retire seul (« Aucune »)');
    r = await c.put('/api/capitale/prefs', { capitaleActivityId: null, color: '#7462A6' });
    assert(r.status === 200 && r.body.prefs.color === '#7462a6', 'couleur de la palette existante acceptée');
    r = await c.put('/api/capitale/prefs', { color: '' });
    assert(r.body.prefs.color === '', 'couleur vide = violet par défaut');
    // Isolation
    assert((await o.c.get('/api/capitale/prefs')).body.prefs.hoursRounding === 0, 'les réglages d’un compte ne passent pas à l’autre');
    // Devise par activité propagée
    await c.put('/api/capitale/prefs', { period: 'week' });
    r = await c.put('/api/capitale/activities/' + A, { enabled: true, hourlyCents: 2200, tipsOn: true, tipMode: 'total' });
    assert(r.status === 200 && r.body.currency === 'CAD', 'activité rémunérée en CAD');
    const now = Date.now(); const iso = (t) => new Date(t).toISOString();
    const e1 = (await c.post('/api/history', { activityId: A, startTime: iso(now - 6 * H), endTime: iso(now - 4 * H) })).body.id;
    assert((await c.get('/api/capitale/shifts/' + e1)).body.currency === 'CAD', 'quart en CAD');
    r = await c.put('/api/capitale/activities/' + A, { currency: 'EUR' });
    assert(r.status === 200 && r.body.currency === 'EUR' && r.body.hourlyCents === 2200 && r.body.enabled === true, 'devise changée : le reste du paramétrage est conservé');
    assert((await c.get('/api/capitale/shifts/' + e1)).body.currency === 'EUR' && (await c.get('/api/capitale/shifts/' + e1)).body.totalCents === 4400, 'quart existant : symbole EUR, montant inchangé (aucune conversion)');
    r = await c.get('/api/capitale/revenue?gran=week');
    assert(r.body.blocks.length === 1 && r.body.blocks[0].currency === 'EUR' && r.body.blocks[0].totalCents === 4400 && r.body.activities[0].currency === 'EUR', 'Revenu : un seul bloc, en EUR');
    assert((await c.put('/api/capitale/activities/' + A, { currency: 'JPY' })).status === 400, 'devise inconnue refusée');
    for (const cur of ['USD', 'GBP', 'CHF', 'CAD']) assert((await c.put('/api/capitale/activities/' + A, { currency: cur })).body.currency === cur, 'devise ' + cur + ' acceptée');
    // Période affichée : défaut de Revenu
    await c.put('/api/capitale/prefs', { period: 'year' });
    assert((await c.get('/api/capitale/revenue')).body.gran === 'year' && (await c.get('/api/capitale/revenue?gran=month')).body.gran === 'month', 'Revenu : période par défaut = réglage ; un choix explicite l’emporte');
    // Pourboires : interrupteur général
    assert((await c.get('/api/capitale/activities/' + A)).body.tipsOn === true, 'pourboires actifs sur l’activité');
    await c.put('/api/capitale/prefs', { tipsEnabled: false });
    r = await c.get('/api/capitale/activities/' + A);
    assert(r.body.tipsOn === false, 'interrupteur éteint : l’activité ne demande plus de pourboire');
    await c.put('/api/capitale/activities/' + A, { hourlyCents: 2300, tipsOn: false, tipMode: 'hour' });
    await c.put('/api/capitale/prefs', { tipsEnabled: true });
    r = await c.get('/api/capitale/activities/' + A);
    assert(r.body.tipsOn === true && r.body.tipMode === 'total' && r.body.hourlyCents === 2300, 'rallumé : le réglage de l’activité est retrouvé tel quel');
    // Module éteint : 403, données conservées ; réactivé : tout revient
    const pid = u.id;
    assert((await c.put('/api/profile/' + pid + '/modules', { modules: { capitale: false } })).status === 200, 'Capitale éteint');
    r = await c.get('/api/capitale/prefs');
    assert(r.status === 403 && r.body.code === 'module_off' && r.body.module === 'capitale', 'Capitale éteint : /api/capitale/* répond 403 module_off');
    assert((await c.get('/api/capitale/revenue')).status === 403 && (await c.get('/api/history?activityId=' + A)).status !== 403, 'Revenu bloqué, le chrono (noyau) reste libre');
    assert((await c.get('/api/profile/' + pid + '/modules')).body.modules.capitale === false, 'état du module relu');
    await c.put('/api/profile/' + pid + '/modules', { modules: { capitale: true } });
    r = await c.get('/api/capitale/activities/' + A);
    assert(r.status === 200 && r.body.hourlyCents === 2300 && r.body.enabled, 'réactivé : paramétrage conservé');
    assert((await o.c.get('/api/capitale/prefs')).status === 200, 'l’autre compte n’est pas touché');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})();
