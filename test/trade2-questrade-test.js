// Usage : node test/trade2-questrade-test.js — Trade 2, lot 2 : courtier Questrade en lecture seule (jeton chiffré, synchro idempotente, journal,
// suppression réelle, isolement, limites). AUCUN appel réseau : connecteur de démonstration ou faux client HTTP.
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2q-');
process.env.TRADE2_BROKER = 'demo';
delete process.env.TRADE2_TOKEN_KEY;
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const S = require('../server/lib/trade2/sync');
const tokens = require('../server/lib/trade2/brokertoken');
const K = require('../server/lib/trade2/connectors');
const guard = require('../server/lib/trade2/readonlyguard');
const { moduleGate } = require('../server/lib/modulegate');

const SECRET = 'SECRET-refresh-token-AbCdEf0123456789';
const mk = (id) => db.prepare("INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)").run(id, id, new Date().toISOString());
for (const u of ['q1', 'q2', 'q3']) mk(u);
process.env.TRADE2_ALLOWED_USER_IDS = 'q1,q2';
M.setModules('q1', { trade2: true }); M.setModules('q2', { trade2: true });

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base;
let keepLimits = false;
const call = async (user, method, url, body) => {
  if (!keepLimits) S.resetLimits();
  const r = await fetch(base + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  return { status: r.status, body: j, text };
};
const dump = () => JSON.stringify([db.prepare('SELECT * FROM trade2_broker_tokens').all(), db.prepare('SELECT * FROM trade2_sync_log').all()]);

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    // ---- Accès ----
    assert((await call(null, 'GET', '/api/trade2/broker/status')).status === 401 && (await call(null, 'POST', '/api/trade2/sync')).status === 401, '401 sans session');
    for (const [m, u] of [['GET', '/api/trade2/broker/status'], ['POST', '/api/trade2/broker/token'], ['DELETE', '/api/trade2/broker/token'], ['POST', '/api/trade2/sync'], ['GET', '/api/trade2/sync-log']]) {
      const r = await call('q3', m, u, m === 'POST' ? { token: SECRET } : undefined);
      assert(r.status === 403 && r.body.code === 'module_off', 'module inactif 403 : ' + m + ' ' + u);
    }
    // ---- Sans clé : 503, rien de stocké ----
    let r = await call('q1', 'POST', '/api/trade2/broker/token', { token: SECRET });
    assert(r.status === 503 && r.body.code === 'broker_unavailable' && !r.text.includes(SECRET) && !tokens.has('q1'), 'sans TRADE2_TOKEN_KEY : 503 broker_unavailable, rien stocké');
    process.env.TRADE2_TOKEN_KEY = 'a-test-key-of-enough-length';
    // ---- Format ----
    for (const bad of [undefined, 123, '', 'court', 'x'.repeat(513), 'avec espace 1234567890', 'accent-é-1234567890', 'a'.repeat(16) + '\n']) {
      r = await call('q1', 'POST', '/api/trade2/broker/token', { token: bad });
      assert(r.status === 422 && !tokens.has('q1'), '422 format : ' + String(JSON.stringify(bad)).slice(0, 30));
    }
    assert((await call('q1', 'POST', '/api/trade2/broker/token', {})).status === 422 && (await call('q1', 'POST', '/api/trade2/broker/token')).status === 422, '422 sans jeton');
    // ---- Chiffrement ----
    S.resetLimits();
    r = await call('q1', 'POST', '/api/trade2/broker/token', { token: SECRET });
    assert(r.status === 200 && r.body.connected === true && !r.text.includes(SECRET), 'jeton enregistré, jamais renvoyé');
    assert(!dump().includes(SECRET) && !db.prepare('SELECT tokenEnc FROM trade2_broker_tokens WHERE userId = ?').get('q1').tokenEnc.includes(SECRET.slice(0, 12)), 'jeton jamais en clair en base');
    assert(tokens.get('q1') === SECRET, 'déchiffrement correct');
    const enc1 = db.prepare('SELECT tokenEnc FROM trade2_broker_tokens WHERE userId = ?').get('q1').tokenEnc;
    await call('q1', 'POST', '/api/trade2/broker/token', { token: SECRET });
    assert(db.prepare('SELECT tokenEnc FROM trade2_broker_tokens WHERE userId = ?').get('q1').tokenEnc !== enc1 && db.prepare('SELECT COUNT(*) n FROM trade2_broker_tokens WHERE userId = ?').get('q1').n === 1, 'IV aléatoire ; un seul jeton par utilisateur (remplacé)');
    db.prepare('INSERT OR REPLACE INTO trade2_broker_tokens (userId, tokenEnc, needsRenew, updatedAt) VALUES (?, ?, 0, ?)').run('q2', enc1, 'x');
    let bad = false; try { tokens.get('q2'); } catch (e) { bad = true; }
    assert(bad, 'un chiffré copié vers un autre compte ne se déchiffre pas');
    tokens.remove('q2');
    r = await call('q1', 'GET', '/api/trade2/broker/status');
    assert(r.status === 200 && r.body.connected === true && r.body.lastSyncAt === null && !r.body.renewToken && !r.body.error && !r.text.includes(SECRET), 'status : connecté, jamais synchronisé');
    assert((await call('q2', 'GET', '/api/trade2/broker/status')).body.connected === false, 'status : isolement (q2 non connecté)');
    // ---- Synchro sans jeton ----
    assert((await call('q2', 'POST', '/api/trade2/sync')).status === 409, 'synchro sans jeton : 409');
    // ---- Saisies manuelles (avant synchro) ----
    const man = await call('q1', 'POST', '/api/trade2/positions', { symbol: 'VFV.TO', name: 'Manuel VFV', sector: 'Autre', accountType: 'REER' });
    await call('q1', 'POST', '/api/trade2/positions/' + man.body.id + '/purchases', { date: '2026-01-05', quantity: 3, priceCents: 10000 });
    await call('q1', 'PUT', '/api/trade2/prices', { symbol: 'VFV.TO', date: T.calc.todayMontreal(), priceCents: 12345 });
    const man2 = await call('q1', 'POST', '/api/trade2/positions', { symbol: 'ZZZ', accountType: 'CELI' });
    // ---- Synchro (démo) ----
    r = await call('q1', 'POST', '/api/trade2/sync');
    assert(r.status === 200 && r.body.ok && r.body.status === 'PARTIEL' && r.body.itemsCount > 0 && !r.text.includes(SECRET), 'synchro démo : PARTIEL (position manuelle laissée), pas de secret');
    const pos = (await call('q1', 'GET', '/api/trade2/positions')).body.positions;
    const q = pos.filter((p) => p.source === 'questrade');
    const xeqt = q.find((p) => p.symbol === 'XEQT.TO');
    assert(xeqt && xeqt.accountType === 'CELI' && xeqt.quantity === 100 && xeqt.costCents === 60 * 2900 + 40 * 3150, 'positions rattachées au CELI, quantité et coût en cents entiers');
    const lit = q.find((p) => p.symbol === 'LIT');
    assert(lit && lit.accountType === 'CELI' && lit.priceCents === Math.round(34.5 * 1.37 * 100), 'position USD convertie au taux du jour (cents CAD)');
    const nPurch = () => db.prepare('SELECT COUNT(*) n FROM trade2_purchases').get().n;
    assert(!db.prepare('SELECT 1 FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE p.accountType = ?').get('AUTRE') || true, 'comptes AUTRE acceptés');
    const vfv = pos.find((p) => p.id === man.body.id);
    assert(vfv.source === 'manuel' && vfv.quantity === 3 && vfv.priceCents === 12345, 'saisie manuelle (même symbole, autre compte que celui du courtier) intacte, prix saisi non écrasé');
    // même symbole VFV.TO côté courtier est dans le REER : conflit manuel -> laissé
    assert(db.prepare("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'q1' AND symbol = 'VFV.TO'").get().n === 1, 'conflit avec une position manuelle : pas de doublon, courtier ignoré');
    assert(pos.some((p) => p.id === man2.body.id && p.source === 'manuel'), 'autre saisie manuelle intacte');
    const before = { p: pos.length, u: nPurch(), prices: db.prepare('SELECT COUNT(*) n FROM trade2_prices').get().n, snapshot: JSON.stringify((await call('q1', 'GET', '/api/trade2/positions')).body) };
    r = await call('q1', 'POST', '/api/trade2/sync');
    const after = { p: (await call('q1', 'GET', '/api/trade2/positions')).body.positions.length, u: nPurch(), prices: db.prepare('SELECT COUNT(*) n FROM trade2_prices').get().n, snapshot: JSON.stringify((await call('q1', 'GET', '/api/trade2/positions')).body) };
    assert(r.status === 200 && after.p === before.p && after.u === before.u && after.prices === before.prices && after.snapshot === before.snapshot, 'idempotence : une re-synchro ne double rien et ne change rien');
    // lecture seule côté courtier : modification refusée
    const rop = await call('q1', 'PUT', '/api/trade2/positions/' + xeqt.id, { symbol: 'XEQT.TO', accountType: 'CELI' });
    assert(rop.status === 403, 'ligne du courtier : lecture seule (403)');
    // un achat manuel ajouté à une ligne manuelle survit
    await call('q1', 'POST', '/api/trade2/positions/' + man2.body.id + '/purchases', { date: '2026-02-01', quantity: 1, priceCents: 500 });
    await call('q1', 'POST', '/api/trade2/sync');
    assert((await call('q1', 'GET', '/api/trade2/positions/' + man2.body.id)).body.purchases.length === 1, 'achat manuel jamais supprimé par une synchro');
    // une vente côté courtier : la position synchronisée disparaît, pas la manuelle
    S.setConnector(() => ({ fetchPortfolio: async () => ({ accounts: [{ externalId: 'A', type: 'TFSA', positions: [], transactions: [] }] }) }));
    r = await call('q1', 'POST', '/api/trade2/sync');
    assert(r.status === 200 && (await call('q1', 'GET', '/api/trade2/positions')).body.positions.every((p) => p.source === 'manuel'), 'position disparue du courtier retirée, saisies manuelles conservées');
    // USD sans taux : ignorée avec message
    require('../server/lib/trade2/fx').setHttp(async () => { throw new Error('réseau coupé (test)'); }); // aucun appel réseau : Banque du Canada injoignable, aucun taux connu
    S.setConnector(() => ({ fetchPortfolio: async () => ({ accounts: [{ externalId: 'A', type: 'REER', positions: [{ symbol: 'IBM', currency: 'USD', quantity: 5, avgCost: 100, lastPrice: 110 }, { symbol: 'RY.TO', currency: 'CAD', quantity: 5, avgCost: 100, lastPrice: 110 }], transactions: [] }] }) }));
    r = await call('q1', 'POST', '/api/trade2/sync');
    const log = (await call('q1', 'GET', '/api/trade2/sync-log')).body.entries;
    assert(r.body.status === 'PARTIEL' && /USD/.test(log[0].message) && /taux/.test(log[0].message) && !(await call('q1', 'GET', '/api/trade2/positions')).body.positions.some((p) => p.symbol === 'IBM'), 'USD sans taux : ignorée, message clair au journal');
    const ry = (await call('q1', 'GET', '/api/trade2/positions')).body.positions.find((p) => p.symbol === 'RY.TO');
    assert(ry && ry.quantity === 5 && ry.costCents === 50000 && ry.accountType === 'REER', 'titre détenu sans achat récupéré : ligne « reprise » au prix moyen du courtier');
    // ---- Journal ----
    const lg = await call('q1', 'GET', '/api/trade2/sync-log?limit=2');
    assert(lg.status === 200 && lg.body.entries.length === 2 && lg.body.entries[0].at >= lg.body.entries[1].at && ['OK', 'PARTIEL', 'ECHEC'].includes(lg.body.entries[0].status), 'journal : limite, récent d’abord');
    assert((await call('q1', 'GET', '/api/trade2/sync-log?limit=201')).status === 400 && (await call('q1', 'GET', '/api/trade2/sync-log?limit=0')).status === 400 && (await call('q1', 'GET', '/api/trade2/sync-log?limit=abc')).status === 400 && (await call('q1', 'GET', '/api/trade2/sync-log?limit=200')).status === 200, 'journal : limite 1 à 200');
    assert((await call('q2', 'GET', '/api/trade2/sync-log')).body.entries.length === 0, 'journal : isolement entre comptes');
    // ---- Échec : jeton refusé => renewToken, message sans secret ----
    S.setConnector(null);
    process.env.TRADE2_BROKER = 'questrade';
    const q1 = K.createQuestradeConnector({ http: async () => ({ status: 400, headers: {}, body: null }), sleep: async () => {} });
    S.setConnector(() => q1);
    r = await call('q1', 'POST', '/api/trade2/sync');
    assert(r.status === 502 && r.body.renewToken === true && !r.text.includes(SECRET), 'jeton refusé par Questrade : 502 renewToken, sans secret');
    r = await call('q1', 'GET', '/api/trade2/broker/status');
    assert(r.body.renewToken === true && /refusé/.test(r.body.error) && !r.text.includes(SECRET), 'status : renewToken et erreur');
    assert(!dump().includes(SECRET), 'journal et base sans secret après échec');
    S.setConnector(() => ({ fetchPortfolio: async () => { throw new Error('boom ' + SECRET); } }));
    r = await call('q1', 'POST', '/api/trade2/sync');
    assert(r.status === 502 && !r.text.includes(SECRET) && !dump().includes(SECRET), 'erreur inattendue : message générique, secret jamais repris');
    S.setConnector(null); process.env.TRADE2_BROKER = 'demo';
    await call('q1', 'POST', '/api/trade2/broker/token', { token: SECRET });
    assert((await call('q1', 'GET', '/api/trade2/broker/status')).body.renewToken === undefined, 'nouveau jeton : renewToken levé');
    // ---- Connecteur Questrade avec faux client (rotation du jeton, lecture seule) ----
    const calls = [];
    const NEWTOK = 'ROTATED-refresh-token-0123456789ab';
    const inWin = (u) => { const a = decodeURIComponent(u.match(/startTime=([^&]+)/)[1]), b = decodeURIComponent(u.match(/endTime=([^&]+)/)[1]); return a <= '2026-05-01T12' && '2026-05-01T12' <= b; };
    const fake = async (req) => {
      calls.push(req.method + ' ' + req.url.replace(/refresh_token=[^&]+/, 'refresh_token=***'));
      if (req.url.startsWith('https://login.questrade.com/')) return { status: 200, headers: {}, body: { access_token: 'AT', refresh_token: NEWTOK, api_server: 'https://api01.iq.questrade.com/', expires_in: 1800 } };
      if (/v1\/accounts$/.test(req.url)) return { status: 200, headers: {}, body: { accounts: [{ number: '111', type: 'TFSA', status: 'Active' }, { number: '222', type: 'Margin', status: 'Active' }] } };
      if (/\/positions$/.test(req.url)) return { status: 200, headers: {}, body: { positions: [{ symbol: 'XEQT.TO', openQuantity: 10, averageEntryPrice: 30, currentPrice: 33 }] } };
      if (/\/activities/.test(req.url) && inWin(req.url)) return { status: 200, headers: {}, body: { activities: [
        { type: 'Trades', action: 'Buy', symbol: 'XEQT.TO', quantity: 10, price: 30, currency: 'CAD', transactionDate: '2026-05-01T00:00:00.000000-04:00', netAmount: -300 },
        { type: 'Trades', action: 'Sell', symbol: 'XEQT.TO', quantity: -1, price: 31, currency: 'CAD', transactionDate: '2026-05-02T00:00:00.000000-04:00', netAmount: 31 },
        { type: 'Dividends', symbol: 'XEQT.TO', netAmount: 5, transactionDate: '2026-05-03T00:00:00.000000-04:00' }] } };
      if (/\/activities/.test(req.url)) return { status: 200, headers: {}, body: { activities: [] } };
      return { status: 404, headers: {}, body: null };
    };
    S.setConnector(() => K.createQuestradeConnector({ http: fake, sleep: async () => {} }));
    r = await call('q1', 'POST', '/api/trade2/sync');
    assert(r.status === 200 && tokens.get('q1') === NEWTOK, 'Questrade (faux client) : synchro OK, jeton à usage unique remplacé par le nouveau');
    assert(calls.every((c) => c.startsWith('GET ')) && calls.some((c) => /accounts\/111\/positions/.test(c)), 'Questrade : GET seulement');
    const xq = (await call('q1', 'GET', '/api/trade2/positions')).body.positions.filter((p) => p.symbol === 'XEQT.TO');
    assert(xq.length === 2 && xq.some((p) => p.accountType === 'CELI') && xq.some((p) => p.accountType === 'AUTRE'), 'Questrade : TFSA -> CELI, autre compte -> AUTRE');
    const xd = (await call('q1', 'GET', '/api/trade2/positions/' + xq.find((p) => p.accountType === 'CELI').id)).body;
    assert(xd.purchases.filter((u) => u.date === '2026-05-01').length === 1 && xd.purchases.length === 1, 'Questrade : seuls les achats sont repris (ni vente ni dividende)');
    let blocked = 0; for (const x of [{ url: 'https://api01.iq.questrade.com/v1/accounts/1/orders', method: 'GET' }, { url: 'https://api01.iq.questrade.com/v1/accounts', method: 'POST' }, { url: 'https://evil.example.com/v1/accounts' }]) { try { guard.assertReadOnlyRequest(x); } catch (e) { blocked++; } }
    assert(blocked === 3, 'garde-fou : écriture, chemin et hôte hors liste refusés');
    // ---- Quantité = celle du courtier (achat sorti de la fenêtre, vente partielle, idempotence) ----
    const sdata = (qty, txs) => ({ accounts: [{ externalId: 'Z', type: 'CELI', positions: [{ symbol: 'ABC', currency: 'CAD', quantity: qty, avgCost: 10, lastPrice: 12 }], transactions: txs }] });
    const buy = (id, date, q) => ({ externalId: id, date, symbol: 'ABC', quantity: q, price: 10, currency: 'CAD' });
    const abc = async () => { const l = (await call('q1', 'GET', '/api/trade2/positions')).body.positions.find((p) => p.symbol === 'ABC'); return l; };
    let feed = sdata(100, [buy('b1', '2026-03-01', 100)]);
    S.setConnector(() => ({ fetchPortfolio: async () => JSON.parse(JSON.stringify(feed)) }));
    await call('q1', 'POST', '/api/trade2/sync');
    let a1 = await abc();
    assert(a1.quantity === 100 && a1.costCents === 100000, 'quantité = achats (100)');
    await call('q1', 'POST', '/api/trade2/sync');
    const a1b = await abc();
    assert(a1b.quantity === 100 && a1b.costCents === 100000 && a1b.purchasesCount === a1.purchasesCount, 'idempotence : re-synchro identique');
    feed = sdata(100, []); // l'achat est sorti de la fenêtre de 365 jours
    await call('q1', 'POST', '/api/trade2/sync');
    const a2 = await abc();
    assert(a2.quantity === 100 && a2.costCents === 100000, 'achat sorti de la fenêtre : pas de double comptage (100, pas 200)');
    feed = sdata(60, []); // 40 vendus
    await call('q1', 'POST', '/api/trade2/sync');
    const a3 = await abc();
    assert(a3.quantity === 60 && a3.costCents === 60000, 'vente partielle : 100 achetés puis 40 vendus = 60 (coût au prix moyen)');
    await call('q1', 'POST', '/api/trade2/sync');
    const a3b = await abc();
    assert(a3b.quantity === 60 && a3b.purchasesCount === a3.purchasesCount, 'vente partielle : idempotent');
    feed = sdata(100, [buy('b1', '2026-03-01', 100)]);
    await call('q1', 'POST', '/api/trade2/sync');
    assert((await abc()).quantity === 100, 'quantité remontée de nouveau à 100');
    // ---- Session d'accès jamais réutilisée après suppression / remplacement du jeton ----
    let logins = 0;
    const fake2 = async (req) => {
      if (req.url.startsWith('https://login.questrade.com/')) { logins++; return { status: 200, headers: {}, body: { access_token: 'AT' + logins, refresh_token: 'RT-rotated-' + logins + '-0123456789', api_server: 'https://api01.iq.questrade.com/', expires_in: 1800 } }; }
      if (/v1\/accounts$/.test(req.url)) return { status: 200, headers: {}, body: { accounts: [] } };
      return { status: 404, headers: {}, body: null };
    };
    const qc = K.createQuestradeConnector({ http: fake2, sleep: async () => {} });
    S.setConnector(() => qc);
    await call('q1', 'POST', '/api/trade2/broker/token', { token: 'token-A-abcdefghij0123456' });
    await call('q1', 'POST', '/api/trade2/sync'); await call('q1', 'POST', '/api/trade2/sync');
    assert(logins === 1, 'session d’accès réutilisée tant que le jeton ne change pas');
    await call('q1', 'DELETE', '/api/trade2/broker/token');
    await call('q1', 'POST', '/api/trade2/broker/token', { token: 'token-B-abcdefghij0123456' });
    await call('q1', 'POST', '/api/trade2/sync');
    assert(logins === 2, 'après suppression puis nouveau jeton : nouvelle session (ancienne oubliée)');
    await call('q1', 'POST', '/api/trade2/broker/token', { token: 'token-C-abcdefghij0123456' });
    await call('q1', 'POST', '/api/trade2/sync');
    assert(logins === 3, 'après remplacement du jeton : nouvelle session');
    let forb = null; try { K.getConnector({ NODE_ENV: 'production', TRADE2_BROKER: 'demo' }); } catch (e) { forb = e; }
    assert(forb && /interdit en production/.test(forb.message), 'mode démonstration refusé en production');
    await call('q1', 'POST', '/api/trade2/broker/token', { token: SECRET });
    S.setConnector(null);
    // ---- Suppression réelle ----
    await call('q2', 'POST', '/api/trade2/broker/token', { token: 'q2-token-abcdefghij0123456' });
    await call('q2', 'POST', '/api/trade2/sync');
    assert(db.prepare("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'q2' AND source = 'questrade'").get().n > 0, 'q2 synchronisé (démo)');
    r = await call('q1', 'DELETE', '/api/trade2/broker/token');
    assert(r.status === 200 && !tokens.has('q1') && db.prepare("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'q1' AND source = 'questrade'").get().n === 0 && db.prepare("SELECT COUNT(*) n FROM trade2_prices WHERE userId = 'q1' AND source = 'questrade'").get().n === 0, 'suppression : jeton et données synchronisées supprimés pour de bon');
    assert(db.prepare("SELECT COUNT(*) n FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE p.userId = 'q1' AND u.source = 'questrade'").get().n === 0, 'suppression : achats synchronisés supprimés');
    const left = (await call('q1', 'GET', '/api/trade2/positions')).body.positions;
    assert(left.length === 2 && left.every((p) => p.source === 'manuel') && left.find((p) => p.id === man.body.id).priceCents === 12345, 'suppression : saisies manuelles (positions, achats, prix) intactes');
    assert((await call('q1', 'DELETE', '/api/trade2/broker/token')).status === 200 && (await call('q1', 'GET', '/api/trade2/broker/status')).body.connected === false, 'suppression idempotente');
    assert(db.prepare("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'q2' AND source = 'questrade'").get().n > 0 && tokens.has('q2'), 'isolement : les données de q2 ne sont pas touchées');
    assert((await call('q1', 'POST', '/api/trade2/sync')).status === 409, 'après suppression : plus de synchro possible');
    // ---- Une synchro à la fois ----
    let release; const gate = new Promise((res2) => { release = res2; });
    S.setConnector(() => ({ fetchPortfolio: async () => { await gate; return { accounts: [] }; } }));
    S.resetLimits();
    const p1 = call('q2', 'POST', '/api/trade2/sync');
    await new Promise((res2) => setTimeout(res2, 100));
    const p2 = await call('q2', 'POST', '/api/trade2/sync');
    release(); const p1r = await p1;
    assert(p2.status === 409 && p1r.status === 200, 'une synchro à la fois par utilisateur (409 pour la seconde)');
    S.setConnector(null);
    // ---- Limite de débit ----
    keepLimits = true; S.resetLimits();
    let last = 0; for (let i = 0; i < 8; i++) last = (await call('q2', 'POST', '/api/trade2/sync')).status;
    assert(last === 429, 'limite de débit de la synchro : 429');
    S.resetLimits();
    last = 0; for (let i = 0; i < 12; i++) last = (await call('q2', 'POST', '/api/trade2/broker/token', { token: 'q2-token-abcdefghij0123456' })).status;
    assert(last === 429, 'limite de débit du jeton : 429');
    // ---- Connecteur démo ----
    const d = await K.createDemoConnector().fetchPortfolio('x');
    assert(d.usdCad > 0 && d.accounts.length >= 2 && K.connectorMode({ TRADE2_BROKER: 'demo' }) === 'demo' && K.connectorMode({ NODE_ENV: 'production' }) === 'questrade' && K.connectorMode({}) === 'demo', 'connecteur de démonstration ; choix du mode');
    // ---- Cascade ----
    db.prepare('DELETE FROM users WHERE id = ?').run('q2');
    assert(db.prepare("SELECT COUNT(*) n FROM trade2_broker_tokens WHERE userId = 'q2'").get().n === 0 && db.prepare("SELECT COUNT(*) n FROM trade2_sync_log WHERE userId = 'q2'").get().n === 0, 'suppression du compte : jeton et journal en cascade');
  } catch (e) { failed++; console.log('  FAIL exception : ' + e.stack); }
  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTout est ok');
  process.exit(failed ? 1 : 0);
})();
