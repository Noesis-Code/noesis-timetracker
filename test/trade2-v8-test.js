// Usage : node test/trade2-v8-test.js — Trade 2, lot 8a : positions en USD (taux Banque du Canada), historique des autres investissements, synchro automatique
// quotidienne opt-in, ligne « Trade (courtier) » de Patrimoine, suppression globale. AUCUN appel réseau (client HTTP du taux injecté, connecteur factice).
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2v8-');
process.env.TRADE2_BROKER = 'demo';
process.env.TRADE2_TOKEN_KEY = 'a-test-key-of-enough-length';
delete process.env.TRADE2_AUTOSYNC;
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const X = require('../server/lib/trade2/experts');
const S = require('../server/lib/trade2/sync');
const FX = require('../server/lib/trade2/fx');
const AUTO = require('../server/lib/trade2/autosync');
const P = require('../server/lib/patrimoine');
const { buildUserExport } = require('../server/lib/dataexport');
const { moduleGate } = require('../server/lib/modulegate');

const now0 = new Date().toISOString();
const mk = (id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, id, now0);
const USERS = ['v1', 'v2', 'v3', 'v4', 'vf', 'z9'];
USERS.forEach(mk);
process.env.TRADE2_ALLOWED_USER_IDS = 'v1,v2,v3,v4,vf';
['v1', 'v2', 'v3', 'v4', 'vf'].forEach((u) => M.setModules(u, { trade2: true }));
const TODAY = T.calc.todayMontreal();
const day = (n) => T.calc.addDays(TODAY, n);
const addAcc = (u, name, kind, cents, source) => Number(db.prepare('INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES (?, ?, ?, NULL, ?, ?, ?)').run(u, name, kind, cents, source || 'manuel', now0).lastInsertRowid);
const lines = (u) => db.prepare("SELECT * FROM patrimoine_accounts WHERE userId = ? AND source = 'trade2'").all(u);
const cnt = (sql, ...a) => Number(db.prepare(sql).get(...a).n);

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base;
const call = async (user, method, url, body) => {
  S.resetLimits(); X.resetLimits();
  const r = await fetch(base + '/api/trade2' + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  return { status: r.status, body: j, text };
};
const obs = (pairs) => ({ status: 200, body: { observations: pairs.map(([d, v]) => ({ d, FXUSDCAD: { v: String(v) } })) } });

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    // ================= 1. Taux USD/CAD =================
    assert(FX.parseObservations(obs([['2026-12-22', '1.3712'], ['bidon', '1.3'], ['2026-12-21', '99'], ['2026-12-20', 'abc']]).body).length === 1, 'parse Valet : seules les observations valides sont gardées');
    let calls = 0, mode = 'ok';
    FX.setHttp(async (url) => { calls++; assert(/^https:\/\/www\.bankofcanada\.ca\/valet\/observations\/FXUSDCAD\/json\?recent=5$/.test(url), 'adresse Valet attendue'); if (mode === 'fail') throw new Error('réseau coupé'); return obs([[day(-1), '1.4000'], [day(-2), '1.3900']]); });
    const t0 = Date.now();
    db.exec('DELETE FROM trade2_fx');
    let fx = await FX.load(t0);
    assert(calls === 1 && fx.rate === 1.4 && fx.date === day(-1) && !fx.stale, 'premier appel : taux de la Banque du Canada');
    fx = await FX.load(t0 + 11 * 3600e3);
    assert(calls === 1 && fx.rate === 1.4, 'cache de 12 h : aucun nouvel appel à 11 h');
    mode = 'fail';
    fx = await FX.load(t0 + 13 * 3600e3);
    assert(calls === 2 && fx.rate === 1.4 && fx.stale === true, 'après 12 h, panne : repli sur le dernier taux connu (stale)');
    assert(FX.rateOn(day(-2)) === 1.39 && FX.rateOn(day(0)) === 1.4 && FX.rateOn(day(-30)) === null, 'taux à une date : jour ouvrable précédent, null si inconnu (> 7 jours)');
    db.exec('DELETE FROM trade2_fx');
    let err = null; try { await FX.load(t0); } catch (e) { err = e; }
    assert(err && err.status === 502 && err.code === 'fx_unavailable' && /taux/i.test(err.message) && /réessayez/.test(err.message), 'sans taux ni repli : erreur claire (vouvoiement)');
    FX.setHttp(async () => ({ status: 200, body: { observations: [] } }));
    err = null; try { await FX.load(t0); } catch (e) { err = e; }
    assert(err && err.code === 'fx_unavailable', 'réponse vide : erreur claire');

    // ---- Synchro avec positions USD (le connecteur ne fournit pas de taux) ----
    mode = 'ok'; calls = 0; db.exec('DELETE FROM trade2_fx');
    FX.setHttp(async () => { calls++; if (mode === 'fail') throw new Error('réseau coupé'); return obs([[day(-1), '1.4000']]); });
    db.prepare('INSERT INTO trade2_fx (date, rate, fetchedAt) VALUES (?, ?, ?)').run('2026-06-30', 1.3, '2000-01-01T00:00:00.000Z'); // taux historique connu (achat du 1er juillet)
    const usdData = { accounts: [{ externalId: 'A', type: 'CELI', positions: [
      { symbol: 'LIT', name: 'Lithium', sector: 'Lithium', currency: 'USD', quantity: 10, avgCost: 30, lastPrice: 34.5 },
      { symbol: 'XEQT.TO', name: 'XEQT', sector: 'Marché large', currency: 'CAD', quantity: 10, avgCost: 30, lastPrice: 33 }],
    transactions: [{ externalId: 'T1', date: '2026-07-01', symbol: 'LIT', quantity: 10, price: 30, currency: 'USD' }, { externalId: 'T2', date: '2026-07-02', symbol: 'XEQT.TO', quantity: 10, price: 30, currency: 'CAD' }] }] };
    S.setConnector(() => ({ fetchPortfolio: async () => usdData }));
    await call('v1', 'POST', '/broker/token', { token: 'SECRET-token-AbCdEf0123456789' });
    let r = await call('v1', 'POST', '/sync');
    assert(r.status === 200 && r.body.status === 'OK' && calls === 1, 'USD converti : statut OK (plus de PARTIEL pour « USD sans taux »), un appel au taux');
    const lit = (await call('v1', 'GET', '/positions')).body.positions.find((p) => p.symbol === 'LIT');
    assert(lit && lit.priceCents === Math.round(34.5 * 1.4 * 100) && lit.originCurrency === 'USD' && lit.currency === 'CAD', 'position USD : prix au taux du jour, devise d’origine conservée (USD), montants en CAD');
    assert(db.prepare("SELECT priceCents FROM trade2_purchases WHERE positionId = ? AND externalId LIKE '%T1'").get(lit.id).priceCents === Math.round(30 * 1.3 * 100), 'achat USD converti au taux de sa date (connu : 1,30)');
    const xe = (await call('v1', 'GET', '/positions')).body.positions.find((p) => p.symbol === 'XEQT.TO');
    assert(xe.originCurrency === null, 'position CAD : aucune devise d’origine');
    const lg = (await call('v1', 'GET', '/sync-log')).body.entries[0];
    assert(/USD converti/.test(lg.message) && /1,4000/.test(lg.message) && /Banque du Canada/.test(lg.message) && !/SECRET/.test(lg.message), 'taux utilisé journalisé, sans secret');
    // Panne du taux (cache expiré) : repli puis, sans repli, PARTIEL et position conservée
    db.exec("UPDATE trade2_fx SET fetchedAt = '2000-01-01T00:00:00.000Z'"); mode = 'fail';
    r = await call('v1', 'POST', '/sync');
    assert(r.body.status === 'OK' && /dernier taux connu/.test((await call('v1', 'GET', '/sync-log')).body.entries[0].message), 'Banque du Canada injoignable : repli sur le dernier taux connu, signalé au journal');
    db.exec('DELETE FROM trade2_fx');
    r = await call('v1', 'POST', '/sync');
    assert(r.body.status === 'PARTIEL' && /taux de change USD\/CAD introuvable/.test(r.body.message) && /réessayez/.test(r.body.message), 'aucun taux : PARTIEL avec message clair');
    assert((await call('v1', 'GET', '/positions')).body.positions.some((p) => p.symbol === 'LIT'), 'aucun taux : la position USD déjà importée n’est pas retirée');
    mode = 'ok';
    // Connecteur avec son propre taux (démonstration) : prioritaire, aucun appel
    calls = 0; S.setConnector(() => ({ fetchPortfolio: async () => Object.assign({ usdCad: 1.5 }, usdData) }));
    await call('v1', 'POST', '/sync');
    assert(calls === 0 && (await call('v1', 'GET', '/positions')).body.positions.find((p) => p.symbol === 'LIT').priceCents === Math.round(34.5 * 1.5 * 100), 'taux du connecteur prioritaire : aucun appel à la Banque du Canada');
    S.setConnector(null);

    // ================= 2. Historique des autres investissements =================
    mk('h1'); process.env.TRADE2_ALLOWED_USER_IDS += ',h1'; M.setModules('h1', { trade2: true });
    const hp = T.addPosition('h1', { symbol: 'AAA', accountType: 'CELI' }, 'manuel');
    T.addPurchase('h1', hp.id, { date: day(-40), quantity: 10, priceCents: 1000 }, 'manuel');
    assert(cnt('SELECT COUNT(*) n FROM trade2_snapshots WHERE userId = ?', 'h1') === 0, 'aucun autre investissement : aucun instantané écrit');
    let h = (await call('h1', 'GET', '/history?freq=court')).body;
    assert(h.others && h.others.startsAt === null && h.others.points.length === 0 && h.points.length === 31 && Array.isArray(h.series), 'historique sans instantané : série « autres » vide, format actuel inchangé');
    const orId = addAcc('h1', 'Or', 'or', 50000);
    await call('h1', 'GET', '/portfolio'); await call('h1', 'GET', '/portfolio'); await call('h1', 'GET', '/history');
    assert(cnt('SELECT COUNT(*) n FROM trade2_snapshots WHERE userId = ? AND date = ?', 'h1', TODAY) === 1 && cnt('SELECT othersCents n FROM trade2_snapshots WHERE userId = ?', 'h1') === 50000, 'lecture du portefeuille/historique : un seul instantané du jour');
    db.prepare('UPDATE patrimoine_accounts SET valueCents = 60000 WHERE id = ?').run(orId);
    await call('h1', 'GET', '/portfolio');
    assert(cnt('SELECT COUNT(*) n FROM trade2_snapshots WHERE userId = ?', 'h1') === 1 && cnt('SELECT othersCents n FROM trade2_snapshots WHERE userId = ?', 'h1') === 60000, 'même jour : upsert du jour (le dernier montant l’emporte)');
    db.prepare('INSERT INTO trade2_snapshots (userId, date, othersCents) VALUES (?, ?, ?)').run('h1', day(-10), 40000);
    h = (await call('h1', 'GET', '/history?freq=court')).body;
    const at = (series, d) => (series.find((p) => p.date === d) || {}).valueCents;
    assert(h.others.startsAt === day(-10) && h.others.points.length === 11 && at(h.others.points, day(-10)) === 40000 && at(h.others.points, day(-5)) === 40000 && at(h.others.points, day(0)) === 60000 && at(h.others.points, day(-11)) === undefined, 'série « Autres investissements » : démarre au premier instantané, valeur au dernier instantané connu');
    assert(at(h.points, day(-11)) === 10000 && at(h.points, day(-10)) === 50000 && at(h.points, day(0)) === 70000, 'total court = courtier + autres (autres seulement dès le premier instantané)');
    const hm = (await call('h1', 'GET', '/history?freq=moyen&by=account')).body, hl = (await call('h1', 'GET', '/history?freq=long')).body;
    assert(hm.others.points.length > 0 && hl.others.points.length > 0 && at(hl.points, hl.to) === 70000 && at(hm.points, hm.to) === 70000, 'moyen et long : même série et total incluant les autres');
    const hv = (await call('h1', 'GET', '/history?by=value&symbol=AAA')).body;
    assert(!('others' in hv) && at(hv.points, day(0)) === 10000, 'by=value : valeur seule, sans autres investissements');
    assert((await call('h1', 'GET', '/history?freq=bidon')).status === 400, 'format et validations existants conservés');

    // ================= 3. Préférence et synchro automatique =================
    assert((await call('v2', 'GET', '/prefs')).body.autoSync === false, 'autoSync : faux par défaut');
    for (const bad of [{}, { autoSync: 'oui' }, { autoSync: 1 }, { compareEnabled: 'x' }, { autoSync: true, compareEnabled: null }]) assert((await call('v2', 'PUT', '/prefs', bad)).status === 400, 'prefs invalide refusé : ' + JSON.stringify(bad));
    await call('v2', 'PUT', '/prefs', { compareEnabled: true });
    r = await call('v2', 'PUT', '/prefs', { autoSync: true });
    assert(r.body.autoSync === true && r.body.compareEnabled === true, 'autoSync activé sans perdre compareEnabled');
    r = await call('v2', 'PUT', '/prefs', { autoSync: false });
    assert(r.body.autoSync === false && r.body.compareEnabled === true, 'autoSync désactivé');
    assert(AUTO.startTrade2AutoSync({ TRADE2_AUTOSYNC: '0' }) === false, 'TRADE2_AUTOSYNC=0 : la tâche ne démarre pas');
    assert((await AUTO.runDaily({ env: { TRADE2_AUTOSYNC: '0' }, syncFn: async () => { throw new Error('ne doit pas être appelée'); } })).disabled === true, 'TRADE2_AUTOSYNC=0 : rien ne s’exécute');
    // comptes : v2 (jeton + autoSync), v3 (jeton, sans autoSync), v4 (autoSync, sans jeton), vf (jeton + autoSync, module éteint), v1 (jeton + autoSync, jeton à renouveler)
    await call('v2', 'PUT', '/prefs', { autoSync: true });
    await call('v3', 'POST', '/broker/token', { token: 'SECRET-v3-token-0123456789abcdef' });
    await call('v2', 'POST', '/broker/token', { token: 'SECRET-v2-token-0123456789abcdef' });
    await call('v4', 'PUT', '/prefs', { autoSync: true });
    await call('vf', 'POST', '/broker/token', { token: 'SECRET-vf-token-0123456789abcdef' }); await call('vf', 'PUT', '/prefs', { autoSync: true });
    M.setModules('vf', { trade2: false });
    await call('v1', 'PUT', '/prefs', { autoSync: true }); db.prepare('UPDATE trade2_broker_tokens SET needsRenew = 1 WHERE userId = ?').run('v1');
    assert(AUTO.eligible().map((x) => x.userId).sort().join() === 'v2,vf', 'comptes éligibles : jeton + autoSync (+ jeton non refusé)');
    const ranFor = []; let clock = Date.parse(TODAY + 'T11:30:00Z'); // 6 h 30 à Montréal (hiver)
    const fake = async (id, nowMs, o) => { ranFor.push(id + ':' + o.kind); };
    let out = await AUTO.runDaily({ now: () => clock, syncFn: fake });
    assert(ranFor.join() === 'v2:auto' && out.ran === 1, 'tâche : seul le compte éligible avec module actif est synchronisé (kind auto)');
    out = await AUTO.runDaily({ now: clock + 3600e3, syncFn: fake });
    assert(ranFor.length === 1 && out.ran === 0, 'au plus une exécution par compte et par jour');
    assert(db.prepare('SELECT autoSyncDate d FROM trade2_prefs WHERE userId = ?').get('v2').d === TODAY, 'la date du jour est retenue');
    await AUTO.runDaily({ now: clock + 24 * 3600e3, syncFn: fake });
    assert(ranFor.length === 2, 'le lendemain : nouvelle exécution');
    // Synchro réelle (connecteur factice) : journal 'auto', statut, quota manuel intact, snapshot
    S.setConnector(() => ({ fetchPortfolio: async () => usdData }));
    db.prepare('UPDATE trade2_prefs SET autoSyncDate = NULL WHERE userId = ?').run('v2');
    out = await AUTO.runDaily({ now: Date.now() });
    const e0 = db.prepare("SELECT kind, status, message FROM trade2_sync_log WHERE userId = 'v2' ORDER BY id DESC LIMIT 1").get();
    assert(out.ran === 1 && e0.kind === 'auto' && e0.status === 'OK' && !/SECRET/.test(e0.message), 'synchro automatique réelle : journal kind auto, sans secret');
    assert((await call('v2', 'GET', '/broker/status')).body.lastSyncAt && cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'v2'") === 2, 'statut : dernière synchro (auto) prise en compte, données reprises');
    S.resetLimits();
    let manual = 0; for (let i = 0; i < 6; i++) if (!S.limited('v2', 'sync')) manual++;
    assert(manual === 6, 'la tâche automatique n’a pas consommé le quota manuel (6 synchros manuelles possibles)');
    // Échec du courtier : journal auto ECHEC ; jeton refusé : renewToken
    S.resetLimits(); db.prepare('UPDATE trade2_prefs SET autoSyncDate = NULL WHERE userId = ?').run('v2');
    const { BrokerError } = require('../server/lib/trade2/connectors');
    S.setConnector(() => ({ fetchPortfolio: async () => { throw new BrokerError('Questrade a refusé le jeton enregistré SECRET-v2-token', 'TOKEN_RENEW'); } }));
    out = await AUTO.runDaily({ now: Date.now() });
    const e1 = db.prepare("SELECT kind, status, message FROM trade2_sync_log WHERE userId = 'v2' ORDER BY id DESC").all();
    assert(out.failed === 1 && e1.filter((x) => x.kind === 'auto' && x.status === 'ECHEC').length === 1, 'échec : une seule entrée ECHEC kind auto au journal');
    r = await call('v2', 'GET', '/broker/status');
    assert(r.body.renewToken === true && r.body.error, 'jeton refusé : renewToken dans le statut');
    assert(AUTO.eligible().every((x) => x.userId !== 'v2'), 'jeton à renouveler : plus éligible tant qu’il n’est pas remplacé');
    S.setConnector(null);

    // ================= 4. Ligne « Trade (courtier) » de Patrimoine =================
    mk('p1'); mk('p2'); process.env.TRADE2_ALLOWED_USER_IDS += ',p1,p2'; M.setModules('p1', { trade2: true }); M.setModules('p2', { trade2: true });
    addAcc('p1', 'Épargne', 'bank', 700000); addAcc('p1', 'Or', 'or', 200000); addAcc('p2', 'Autre compte', 'bank', 1);
    const before = (await call('p1', 'GET', '/portfolio')).body;
    assert(lines('p1').length === 0 && before.totalCents === 200000, 'sans position : aucune ligne Trade');
    const pp = await call('p1', 'POST', '/positions', { symbol: 'ZZZ', accountType: 'CELI' });
    await call('p1', 'POST', '/positions/' + pp.body.id + '/purchases', { date: day(-5), quantity: 10, priceCents: 5000 });
    let ln = lines('p1');
    assert(ln.length === 1 && ln[0].name === 'Trade (courtier)' && ln[0].kind === 'invest' && ln[0].valueCents === 50000 && ln[0].qty === null, 'achat saisi : UNE ligne « Trade (courtier) », kind invest, montant seulement (pas de quantité)');
    const after = (await call('p1', 'GET', '/portfolio')).body;
    assert(after.totalCents === 200000 + 50000 && after.others.valueCents === 200000 && after.others.items.every((i) => i.name !== 'Trade (courtier)') && after.broker.valueCents === 50000, 'total de Trade : la ligne n’est jamais comptée (courtier 500 $ + autres 2 000 $, une seule fois)');
    assert((await call('p1', 'GET', '/allocation?by=sector')).body.totalCents === 250000, 'répartition : pas de double comptage');
    const sum = P.summary('p1');
    assert(sum.totalCents === 700000 + 200000 + 50000 && sum.accounts.filter((a) => a.source === 'trade2').length === 1, 'Patrimoine : la ligne est comptée une seule fois dans le total');
    await call('p1', 'PUT', '/prices', { symbol: 'ZZZ', date: TODAY, priceCents: 6000 });
    ln = lines('p1');
    assert(ln.length === 1 && ln[0].valueCents === 60000, 'prix saisi : la ligne est mise à jour, jamais dupliquée');
    await call('p1', 'POST', '/positions/' + pp.body.id + '/purchases', { date: day(-1), quantity: 5, priceCents: 6000 });
    assert(lines('p1').length === 1 && lines('p1')[0].valueCents === 90000, 'nouvel achat : montant mis à jour');
    const ex = buildUserExport('p1');
    assert(ex.patrimoine.accounts.filter((a) => a.source === 'trade2').length === 1 && ex.patrimoine.accounts.length === 3, 'export Loi 25 Patrimoine : la ligne est incluse comme les autres');
    assert(ex.trade2.positions.length === 1 && require('../server/lib/trade2/exportdata').exportTrade('p1').others.every((o) => o.source !== 'trade2'), 'export Trade : la ligne n’est pas répétée dans « autres »');
    assert(lines('p2').length === 0 && cnt("SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = 'p2'") === 1, 'isolement : un autre compte n’a rien');
    // Suppression de la dernière position : la ligne disparaît
    const del = await call('p1', 'DELETE', '/positions/' + pp.body.id);
    assert(del.status === 200 && lines('p1').length === 0 && cnt("SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = 'p1'") === 2, 'portefeuille courtier vide : la ligne est supprimée, les autres lignes restent');
    // Suppression du jeton / données synchronisées
    S.setConnector(() => ({ fetchPortfolio: async () => usdData }));
    await call('p1', 'POST', '/broker/token', { token: 'SECRET-p1-token-0123456789abcdef' });
    await call('p1', 'POST', '/sync');
    assert(lines('p1').length === 1 && lines('p1')[0].valueCents > 0, 'après synchro : la ligne reflète le portefeuille courtier');
    await call('p1', 'DELETE', '/broker/token');
    assert(lines('p1').length === 0, 'suppression du jeton et des données synchronisées : la ligne est supprimée');
    S.setConnector(null);

    // ================= 5. Suppression globale =================
    mk('d1'); mk('d2'); mk('de'); process.env.TRADE2_ALLOWED_USER_IDS += ',d1,d2,de'; ['d1', 'd2', 'de'].forEach((u) => M.setModules(u, { trade2: true }));
    const seed = async (u) => {
      const p = T.addPosition(u, { symbol: 'S' + u.toUpperCase(), accountType: 'CELI' }, 'manuel');
      T.addPurchase(u, p.id, { date: day(-3), quantity: 2, priceCents: 1000 }, 'manuel');
      T.setPrice(u, { symbol: 'S' + u.toUpperCase(), date: TODAY, priceCents: 1100 });
      addAcc(u, 'Mon or', 'or', 12345);
      await call(u, 'GET', '/portfolio'); // instantané + ligne Trade
      await call(u, 'POST', '/broker/token', { token: 'SECRET-' + u + '-token-0123456789abcdef' });
      S.log(u, 'OK', 'Synchro de test', 1, 'sync');
      await call(u, 'PUT', '/prefs', { compareEnabled: true, autoSync: true });
    };
    await seed('d1'); await seed('d2'); await seed('de');
    // de est expert avec d1 comme abonné ; d1 est expert avec d2 comme abonné et suit de
    const expAck = { enabled: true, exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION, consent: true, mode: 'code', showAmounts: false, delayHours: 24 };
    const code = (await call('de', 'PUT', '/expert/settings', Object.assign({ displayName: 'Expert E' }, expAck))).body.code;
    await call('d1', 'POST', '/experts/follow', { code, consent: true });
    const code1 = (await call('d1', 'PUT', '/expert/settings', Object.assign({ displayName: 'Expert D1' }, expAck))).body.code;
    await call('d2', 'POST', '/experts/follow', { code: code1, consent: true });
    const sumD1 = await call('d1', 'GET', '/data/summary');
    const c = sumD1.body;
    assert(sumD1.status === 200 && c.positions === 1 && c.purchases === 1 && c.prices === 1 && c.snapshots === 1 && c.syncLog >= 1 && c.brokerToken === 1 && c.preferences === 1 && c.expertSettings === 1 && c.expertFollowers === 1 && c.followedExperts === 1 && c.patrimoineLine === 1 && c.total > 0 && /conservés/.test(c.kept), 'résumé : compte ce qui sera effacé');
    assert((await call(null, 'GET', '/data/summary')).status === 401 && (await call(null, 'DELETE', '/data', { confirm: 'SUPPRIMER' })).status === 401, '401 sans session');
    for (const [m, u, b] of [['GET', '/data/summary'], ['DELETE', '/data', { confirm: 'SUPPRIMER' }]]) { const x = await call('z9', m, u, b); assert(x.status === 403 && x.body.code === 'module_off', '403 module inactif : ' + m + ' ' + u); }
    for (const bad of [undefined, {}, { confirm: 'supprimer' }, { confirm: 'SUPPRIMER ' }, { confirm: true }, { confirm: 'OUI' }]) {
      const x = await call('d1', 'DELETE', '/data', bad);
      assert(x.status === 400 && x.body.code === 'confirm_required' && /SUPPRIMER/.test(x.body.error) && /saisissez/.test(x.body.error), 'mauvais mot de confirmation : 400 ' + JSON.stringify(bad));
    }
    assert(cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'd1'") === 1, 'rien n’est effacé sans confirmation exacte');
    S.setConnector(() => ({ forget() {}, fetchPortfolio: async () => ({ accounts: [] }) }));
    r = await call('d1', 'DELETE', '/data', { confirm: 'SUPPRIMER' });
    assert(r.status === 200 && r.body.ok && r.body.deleted.positions === 1 && r.body.deleted.brokerToken === 1 && r.body.deleted.expertFollowers === 1 && r.body.deleted.patrimoineLine === 1 && /conservés/.test(r.body.kept) && !/SECRET/.test(r.text), 'suppression : 200 avec les compteurs effacés');
    const none = (t, col) => cnt('SELECT COUNT(*) n FROM ' + t + ' WHERE ' + col + " = 'd1'") === 0;
    assert(['trade2_positions', 'trade2_prices', 'trade2_snapshots', 'trade2_sync_log', 'trade2_broker_tokens', 'trade2_prefs', 'trade2_experts'].every((t) => none(t, 'userId')) && none('trade2_follows', 'followerId') && none('trade2_follows', 'expertId') && cnt("SELECT COUNT(*) n FROM trade2_purchases WHERE positionId NOT IN (SELECT id FROM trade2_positions)") === 0, 'tout est effacé : jeton, journal, positions, achats, prix, instantanés, préférences, expert, abonnements');
    assert(cnt("SELECT COUNT(*) n FROM trade2_follows WHERE expertId = 'de' AND followerId = 'd1'") === 0 && cnt("SELECT COUNT(*) n FROM trade2_follows WHERE followerId = 'd2'") === 0, 'les abonnés de l’expert supprimé sont retirés (et son abonnement à un autre expert)');
    assert(lines('d1').length === 0 && cnt("SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = 'd1' AND name = 'Mon or'") === 1 && cnt("SELECT COUNT(*) n FROM users WHERE id = 'd1'") === 1, 'Patrimoine : seule la ligne trade2 disparaît ; autres investissements saisis et compte conservés');
    assert(cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'd2'") === 1 && cnt("SELECT COUNT(*) n FROM trade2_broker_tokens WHERE userId = 'd2'") === 1 && cnt("SELECT COUNT(*) n FROM trade2_experts WHERE userId = 'de'") === 1 && lines('d2').length === 1 && cnt("SELECT COUNT(*) n FROM trade2_prefs WHERE userId = 'd2' AND autoSync = 1") === 1, 'isolement : les autres comptes (d2, de) sont intacts');
    const exp = buildUserExport('d1').trade2;
    assert(exp.positions.length === 0 && exp.purchases.length === 0 && exp.prices.length === 0 && exp.snapshots.length === 0 && exp.syncLog.length === 0 && exp.prefs.length === 0 && exp.expert.length === 0 && exp.expertFollowers.length === 0 && exp.expertsFollowed.length === 0 && exp.brokerConnected === false, 'export Loi 25 vide après suppression');
    assert(!buildUserExport('d1').patrimoine.accounts.some((a) => a.source === 'trade2') && buildUserExport('d1').patrimoine.accounts.some((a) => a.name === 'Mon or'), 'export Patrimoine : sans la ligne trade2, avec les saisies');
    r = await call('d1', 'DELETE', '/data', { confirm: 'SUPPRIMER' });
    assert(r.status === 200 && r.body.deleted.total === 0 && Object.values(r.body.deleted).every((v) => v === 0), 'idempotent : second appel 200, compteurs à 0');
    assert((await call('d1', 'GET', '/data/summary')).body.total === 0, 'résumé à 0 après suppression');
    assert((await call('d1', 'GET', '/prefs')).body.autoSync === false && (await call('d1', 'GET', '/broker/status')).body.connected === false, 'autoSync et jeton remis à zéro');
    // limite de débit
    S.resetLimits(); let st = []; for (let i = 0; i < 7; i++) { const x = await fetch(base + '/api/trade2/data', { method: 'DELETE', headers: { 'Content-Type': 'application/json', 'x-user': 'd2' }, body: JSON.stringify({ confirm: 'SUPPRIMER' }) }); st.push(x.status); }
    assert(st.slice(0, 5).every((s) => s === 200) && st[5] === 429, 'limite de débit : 5 suppressions par 10 min, puis 429');
    // ---- Revue : lecture après suppression, réservation atomique, course avec la suppression ----
    await call('d2', 'GET', '/portfolio'); await call('d2', 'GET', '/history');
    assert(cnt("SELECT COUNT(*) n FROM trade2_snapshots WHERE userId = 'd2'") === 0 && lines('d2').length === 0 && cnt("SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = 'd2' AND name = 'Mon or'") === 1, 'après suppression globale : deux lectures ne recréent ni instantané ni ligne trade2');
    mk('r1'); process.env.TRADE2_ALLOWED_USER_IDS += ',r1'; M.setModules('r1', { trade2: true });
    await call('r1', 'POST', '/broker/token', { token: 'SECRET-r1-token-0123456789abcdef' }); await call('r1', 'PUT', '/prefs', { autoSync: true });
    let n = 0; const slow = async (id) => { if (id === 'r1') n++; await new Promise((r) => setTimeout(r, 30)); };
    await Promise.all([AUTO.runDaily({ syncFn: slow }), AUTO.runDaily({ syncFn: slow })]);
    await AUTO.runDaily({ syncFn: slow });
    assert(n === 1, 'deux balayages concurrents puis un troisième : une seule synchro (réservation atomique)');
    const logsBefore = cnt("SELECT COUNT(*) n FROM trade2_sync_log WHERE userId = 'r1'");
    db.prepare('UPDATE trade2_prefs SET autoSyncDate = NULL WHERE userId = ?').run('r1');
    const E = require('../server/lib/trade2/erase');
    await AUTO.runDaily({ syncFn: async (id) => { E.deleteAll(id); throw new T.Trade2Error(409, 'Aucun jeton enregistré : connectez d’abord votre compte Questrade.'); } });
    assert(cnt("SELECT COUNT(*) n FROM trade2_sync_log WHERE userId = 'r1'") === 0 && logsBefore >= 0, 'suppression pendant la synchro : aucune ligne de journal recréée');
    await call('r1', 'POST', '/broker/token', { token: 'SECRET-r1-token-0123456789abcdef' }); await call('r1', 'PUT', '/prefs', { autoSync: true });
    await AUTO.runDaily({ isEnabled: (id) => { E.deleteAll(id); return true; }, syncFn: async () => { throw new Error('ne doit pas être appelée'); } });
    assert(cnt("SELECT COUNT(*) n FROM trade2_sync_log WHERE userId = 'r1'") === 0 && cnt("SELECT COUNT(*) n FROM trade2_prefs WHERE userId = 'r1'") === 0, 'suppression entre l’éligibilité et la réservation : rien n’est lancé ni journalisé');
    S.setConnector(null);
  } catch (e) { failed++; console.log('  FAIL exception : ' + (e && e.stack || e)); }
  srv.close();
  if (failed) { console.log('\n' + failed + ' échec(s)'); process.exit(1); }
  console.log('\nTous les tests Trade 2 lot 8a passent.');
  process.exit(0);
})();

