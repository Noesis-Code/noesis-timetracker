// Usage : node test/trade2-oauth-test.js — Trade 2, lot 9 : connexion à Questrade PAR BOUTON (OAuth 2.0, code d'autorisation) en plus du collage du jeton.
// AUCUN appel réseau : le client Questrade est un faux client HTTP injecté.
const express = require('express');
const crypto = require('node:crypto');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2o-');
process.env.TRADE2_BROKER = 'demo';
delete process.env.TRADE2_TOKEN_KEY; delete process.env.TRADE2_QT_CLIENT_ID; delete process.env.TRADE2_QT_REDIRECT_URI; delete process.env.TRADE2_TEST_QT_ORIGIN;
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const S = require('../server/lib/trade2/sync');
const O = require('../server/lib/trade2/oauth');
const tokens = require('../server/lib/trade2/brokertoken');
const K = require('../server/lib/trade2/connectors');
const guard = require('../server/lib/trade2/readonlyguard');
const { moduleGate } = require('../server/lib/modulegate');

const CLIENT = 'testclient-public-key';
const REDIRECT = 'http://localhost:3976/api/trade2/broker/oauth/callback';
const CODE = 'AUTHCODE-abcdefghijkl0123456789';
const NEWTOK = 'OAUTH-refresh-token-0123456789abcdef';
const mk = (id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, id, new Date().toISOString());
for (const u of ['o1', 'o2', 'o3']) mk(u);
process.env.TRADE2_ALLOWED_USER_IDS = 'o1,o2';
M.setModules('o1', { trade2: true }); M.setModules('o2', { trade2: true });

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base, keepLimits = false;
const call = async (user, method, url, body) => {
  if (!keepLimits) S.resetLimits();
  const r = await fetch(base + url, { method, redirect: 'manual', headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  return { status: r.status, body: j, text, loc: r.headers.get('location'), headers: r.headers };
};
const stateOf = (u) => new URL(u).searchParams.get('state');
const startUrl = async (user) => (await call(user, 'GET', '/api/trade2/broker/oauth/start')).body.url;
const dumpStates = () => JSON.stringify(db.prepare('SELECT * FROM trade2_oauth_states').all());
const nStates = (u) => db.prepare('SELECT COUNT(*) n FROM trade2_oauth_states WHERE userId = ?').get(u).n;

// Faux Questrade : enregistre les appels, réponses réglables.
let calls = [], mode = 'ok';
const fake = async (req) => {
  calls.push(req.method + ' ' + req.url);
  if (mode === 'network') throw new Error('réseau coupé ' + CODE);
  if (!req.url.startsWith('https://login.questrade.com/oauth2/token?grant_type=authorization_code')) return { status: 404, headers: {}, body: null };
  if (mode === 'refused') return { status: 400, headers: {}, body: { code: 1014, message: 'Bad request' } };
  if (mode === 'server') return { status: 500, headers: {}, body: null };
  const good = { access_token: 'AT-oauth', refresh_token: NEWTOK, api_server: 'https://api01.iq.questrade.com/', expires_in: 1800 };
  if (mode === 'invalid') return { status: 200, headers: {}, body: { access_token: 'AT' } };
  if (mode === 'evilhost') return { status: 200, headers: {}, body: Object.assign({}, good, { api_server: 'https://api.evil.example.com/' }) };
  if (mode === 'http') return { status: 200, headers: {}, body: Object.assign({}, good, { api_server: 'http://api01.iq.questrade.com/' }) };
  return { status: 200, headers: {}, body: good };
};
const useFake = () => { S.setConnector(() => K.createQuestradeConnector({ http: fake, sleep: async () => {} })); };
const cb = (user, q) => call(user, 'GET', '/api/trade2/broker/oauth/callback' + (q ? '?' + q : ''));
const noSecret = (r, extra) => { const all = (r.loc || '') + r.text; return ![CODE, NEWTOK, 'AT-oauth'].concat(extra || []).some((s) => s && all.includes(s)); };

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    // ---- Indisponible sans configuration ----
    process.env.TRADE2_TOKEN_KEY = 'a-test-key-of-enough-length';
    let r = await call('o1', 'GET', '/api/trade2/broker/oauth/start');
    assert(r.status === 503 && r.body.code === 'oauth_unavailable' && nStates('o1') === 0, 'start sans configuration : 503 indisponible, aucun départ créé');
    r = await call('o1', 'GET', '/api/trade2/broker/status');
    assert(r.status === 200 && r.body.oauthAvailable === false && r.body.connected === false, 'status : oauthAvailable false sans configuration');
    process.env.TRADE2_QT_CLIENT_ID = CLIENT; process.env.TRADE2_QT_REDIRECT_URI = REDIRECT;
    delete process.env.TRADE2_TOKEN_KEY;
    r = await call('o1', 'GET', '/api/trade2/broker/oauth/start');
    assert(r.status === 503 && r.body.code === 'broker_unavailable', 'start sans TRADE2_TOKEN_KEY : 503 broker_unavailable');
    assert((await call('o1', 'GET', '/api/trade2/broker/status')).body.oauthAvailable === false, 'status : oauthAvailable false sans clé de chiffrement');
    process.env.TRADE2_TOKEN_KEY = 'a-test-key-of-enough-length';
    for (const bad of [['', REDIRECT], [CLIENT, 'ftp://x.example.com/cb'], [CLIENT, 'http://exemple.com/cb'], [CLIENT, 'https://x.example.com/cb#frag'], ['mauvais id!', REDIRECT], [CLIENT, 'pas une adresse']]) {
      assert(O.config({ TRADE2_QT_CLIENT_ID: bad[0], TRADE2_QT_REDIRECT_URI: bad[1] }) === null, 'configuration invalide refusée : ' + JSON.stringify(bad[1]).slice(0, 40));
    }
    assert(O.config({ TRADE2_QT_CLIENT_ID: CLIENT, TRADE2_QT_REDIRECT_URI: 'https://app.example.com/api/trade2/broker/oauth/callback' }) !== null, 'adresse https acceptée');

    // ---- Accès ----
    assert((await call(null, 'GET', '/api/trade2/broker/oauth/start')).status === 401, 'start sans session : 401');
    r = await call('o3', 'GET', '/api/trade2/broker/oauth/start');
    assert(r.status === 403 && r.body.code === 'module_off', 'start, module inactif : 403');
    r = await call('o3', 'GET', '/api/trade2/broker/oauth/callback?code=' + CODE + '&state=x');
    assert(r.status === 403 && !r.text.includes(CODE), 'callback, module inactif : 403');

    // ---- Départ : state aléatoire, haché, expiration ----
    r = await call('o1', 'GET', '/api/trade2/broker/oauth/start');
    assert(r.status === 200 && r.headers.get('cache-control') === 'no-store' && r.headers.get('referrer-policy') === 'no-referrer', 'start : 200, no-store et no-referrer');
    const u1 = new URL(r.body.url);
    assert(u1.origin + u1.pathname === 'https://login.questrade.com/oauth2/authorize' && u1.searchParams.get('client_id') === CLIENT && u1.searchParams.get('response_type') === 'code' && u1.searchParams.get('redirect_uri') === REDIRECT, 'start : adresse d’autorisation Questrade (client_id, response_type=code, redirect_uri exacte)');
    const st1 = u1.searchParams.get('state');
    assert(Buffer.from(st1, 'base64url').length >= 32, 'state : au moins 32 octets aléatoires');
    const rowS = db.prepare('SELECT * FROM trade2_oauth_states WHERE userId = ?').get('o1');
    assert(rowS.stateHash === crypto.createHash('sha256').update(st1).digest('hex') && !dumpStates().includes(st1), 'state : stocké haché (SHA-256), jamais en clair');
    assert(rowS.expiresAt - rowS.createdAt === 600000, 'state : expire en 10 minutes');
    assert(stateOf(await startUrl('o1')) !== st1, 'deux départs : deux states différents');
    assert(!r.text.includes('refresh_token') && !r.text.includes('access_token') && tokens.has('o1') === false, 'start : aucun jeton demandé ni stocké');
    r = await call('o1', 'GET', '/api/trade2/broker/status');
    assert(r.body.oauthAvailable === true && !r.text.includes(CLIENT) && !r.text.includes(REDIRECT), 'status : oauthAvailable true, configuration jamais révélée');
    db.prepare('DELETE FROM trade2_oauth_states').run();

    // ---- Callback sans session ----
    calls = []; useFake();
    r = await cb(null, 'code=' + CODE + '&state=' + st1);
    assert(r.status === 302 && r.loc === '/?trade2=error&reason=expired' && calls.length === 0 && noSecret(r, [st1]), 'callback sans session : redirection vers l’accueil (expiré), aucun échange');

    // ---- Refus de l'utilisateur ----
    let url = await startUrl('o1'), st = stateOf(url);
    r = await cb('o1', 'error=access_denied&state=' + st);
    assert(r.status === 302 && r.loc === '/?trade2=error&reason=denied' && calls.length === 0 && nStates('o1') === 0 && !tokens.has('o1') && noSecret(r, [st]), 'refus : redirection denied, aucun échange, départ retiré');
    r = await cb('o1', 'error=access_denied');
    assert(r.loc === '/?trade2=error&reason=denied', 'refus sans state : denied');

    // ---- Code sans départ ----
    r = await cb('o1', 'code=' + CODE + '&state=' + 'a'.repeat(43));
    assert(r.loc === '/?trade2=error&reason=expired' && calls.length === 0, 'code avec state inconnu : refusé sans échange');
    r = await cb('o1', 'code=' + CODE);
    assert(r.loc === '/?trade2=error&reason=expired' && calls.length === 0, 'code sans départ ni state : refusé sans échange');
    r = await cb('o1', 'state=' + st);
    assert(r.loc === '/?trade2=error&reason=exchange' && calls.length === 0, 'retour sans code : exchange');
    r = await cb('o1', 'code=' + encodeURIComponent('<script>') + '&state=' + st);
    assert(r.loc === '/?trade2=error&reason=exchange' && calls.length === 0, 'code mal formé refusé avant tout échange');

    // ---- state d'un autre compte ----
    url = await startUrl('o2'); const st2 = stateOf(url);
    r = await cb('o1', 'code=' + CODE + '&state=' + st2);
    assert(r.loc === '/?trade2=error&reason=expired' && calls.length === 0 && nStates('o2') === 1, 'state d’un autre compte refusé (et son départ reste valable pour lui)');
    // un seul départ chez o1 ? non : o1 en a zéro ; test du state absent avec le départ d'o2 : o1 n'a rien
    db.prepare('DELETE FROM trade2_oauth_states').run();

    // ---- Expiration ----
    O.start('o1', process.env, Date.now() - 11 * 60e3);
    const expired = db.prepare('SELECT 1 FROM trade2_oauth_states WHERE userId = ?').get('o1');
    assert(!!expired, 'départ ancien présent avant nettoyage');
    // le state d'un départ expiré n'est plus connu : fabriquons-en un à la main avec un state connu
    const known = crypto.randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM trade2_oauth_states').run();
    db.prepare('INSERT INTO trade2_oauth_states (userId, stateHash, createdAt, expiresAt) VALUES (?, ?, ?, ?)').run('o1', crypto.createHash('sha256').update(known).digest('hex'), Date.now() - 700000, Date.now() - 100000);
    r = await cb('o1', 'code=' + CODE + '&state=' + known);
    assert(r.loc === '/?trade2=error&reason=expired' && calls.length === 0 && nStates('o1') === 0, 'state expiré : refusé sans échange, nettoyé');
    // purge des expirés au départ suivant
    db.prepare('INSERT INTO trade2_oauth_states (userId, stateHash, createdAt, expiresAt) VALUES (?, ?, ?, ?)').run('o2', 'x'.repeat(64), 1, 2);
    await startUrl('o1');
    assert(!db.prepare("SELECT 1 FROM trade2_oauth_states WHERE stateHash = ?").get('x'.repeat(64)), 'états expirés nettoyés');
    db.prepare('DELETE FROM trade2_oauth_states').run();

    // ---- Échange réussi ----
    url = await startUrl('o1'); st = stateOf(url);
    r = await cb('o1', 'code=' + CODE + '&state=' + st);
    assert(r.status === 302 && r.loc === '/?trade2=connected' && r.headers.get('cache-control') === 'no-store' && r.headers.get('referrer-policy') === 'no-referrer' && noSecret(r, [st]), 'échange réussi : 302 /?trade2=connected, aucun secret, en-têtes no-store et no-referrer');
    assert(calls.length === 1 && calls[0].startsWith('GET https://login.questrade.com/oauth2/token?') && calls[0].includes('grant_type=authorization_code') && calls[0].includes('code=' + CODE) && calls[0].includes('client_id=' + CLIENT) && calls[0].includes('redirect_uri=' + encodeURIComponent(REDIRECT)), 'échange : GET sur login.questrade.com avec les paramètres exacts');
    assert(tokens.get('o1') === NEWTOK && !JSON.stringify(db.prepare('SELECT * FROM trade2_broker_tokens').all()).includes(NEWTOK.slice(0, 14)), 'jeton enregistré chiffré, jamais en clair en base');
    r = await call('o1', 'GET', '/api/trade2/broker/status');
    assert(r.body.connected === true && !r.body.renewToken && !r.text.includes(NEWTOK), 'status : connecté après l’échange, jeton jamais renvoyé');
    assert(nStates('o1') === 0, 'state à usage unique : consommé');
    r = await cb('o1', 'code=' + CODE + '&state=' + st);
    assert(r.loc === '/?trade2=error&reason=expired' && calls.length === 1, 'rejeu du même state : refusé, aucun second échange');
    // la session d'accès est en cache : la synchro suivante ne redemande pas de jeton de renouvellement
    const synced = []; S.setConnector(() => ({ fetchPortfolio: async () => { synced.push(1); return { accounts: [] }; } }));
    assert((await call('o1', 'POST', '/api/trade2/sync')).status === 200 && synced.length === 1, 'synchronisation possible juste après la connexion par bouton');
    useFake();
    // l'ancien jeton (collé) est remplacé
    await call('o1', 'POST', '/api/trade2/broker/token', { token: 'pasted-token-abcdefghij0123456' });
    url = await startUrl('o1'); calls = [];
    await cb('o1', 'code=' + CODE + '&state=' + stateOf(url));
    assert(tokens.get('o1') === NEWTOK && db.prepare('SELECT COUNT(*) n FROM trade2_broker_tokens WHERE userId = ?').get('o1').n === 1, 'le jeton obtenu remplace l’ancien (un seul jeton par compte)');

    // ---- Réponses invalides de Questrade ----
    for (const [m, label] of [['invalid', 'réponse invalide'], ['evilhost', 'api_server hors *.questrade.com'], ['http', 'api_server en http'], ['refused', 'code refusé (400)'], ['server', 'erreur 500 (sans nouvelle tentative)'], ['network', 'réseau coupé']]) {
      mode = m; calls = [];
      await call('o1', 'POST', '/api/trade2/broker/token', { token: 'pasted-token-abcdefghij0123456' });
      url = await startUrl('o1');
      r = await cb('o1', 'code=' + CODE + '&state=' + stateOf(url));
      assert(r.status === 302 && r.loc === '/?trade2=error&reason=exchange' && noSecret(r, [stateOf(url)]) && tokens.get('o1') === 'pasted-token-abcdefghij0123456' && calls.length === 1, label + ' : reason=exchange, jeton précédent intact, un seul essai, aucun secret');
    }
    mode = 'ok';

    // ---- state absent : TOUJOURS refusé, rien consommé ----
    db.prepare('DELETE FROM trade2_oauth_states').run(); calls = [];
    r = await cb('o1', 'code=' + CODE);
    assert(r.loc === '/?trade2=error&reason=expired' && calls.length === 0, 'sans state et sans départ : refusé');
    await startUrl('o1');
    r = await cb('o1', 'code=' + CODE);
    assert(r.loc === '/?trade2=error&reason=expired' && calls.length === 0 && nStates('o1') === 1, 'sans state et un seul départ en attente : refusé, départ intact');
    await startUrl('o1'); r = await cb('o1', 'code=' + CODE);
    assert(r.loc === '/?trade2=error&reason=expired' && calls.length === 0 && nStates('o1') === 2, 'sans state et deux départs : refusé, départs intacts');
    r = await cb('o1', 'error=access_denied');
    assert(r.loc === '/?trade2=error&reason=denied' && nStates('o1') === 2, 'refus sans state : aucun départ en attente supprimé');
    // attaque : la victime a un départ en attente, l'attaquant lui fait ouvrir un retour avec SON code, sans state
    db.prepare('DELETE FROM trade2_oauth_states').run(); await startUrl('o1');
    await call('o1', 'POST', '/api/trade2/broker/token', { token: 'victim-token-abcdefghij0123456' }); calls = [];
    r = await cb('o1', 'code=ATTACKER-code-0123456789abcdef');
    assert(r.loc === '/?trade2=error&reason=expired' && calls.length === 0 && tokens.get('o1') === 'victim-token-abcdefghij0123456' && nStates('o1') === 1, 'attaque (code étranger sans state, départ de la victime en attente) : refusée, jeton de la victime inchangé');
    db.prepare('DELETE FROM trade2_oauth_states').run();
    for (let i = 0; i < 8; i++) await startUrl('o1');
    assert(nStates('o1') === 5, 'au plus 5 départs en attente par compte');
    db.prepare('DELETE FROM trade2_oauth_states').run();

    // ---- Connecteur de démonstration : aucun réseau ----
    S.setConnector(null);
    url = await startUrl('o2'); calls = [];
    r = await cb('o2', 'code=' + CODE + '&state=' + stateOf(url));
    assert(r.loc === '/?trade2=connected' && tokens.has('o2') && calls.length === 0 && !tokens.get('o2').includes(CODE), 'mode démonstration : jeton fictif enregistré, aucun appel réseau');
    tokens.remove('o2');
    // sans connecteur capable d'échanger : unavailable
    S.setConnector(() => ({ fetchPortfolio: async () => ({ accounts: [] }) }));
    url = await startUrl('o2');
    r = await cb('o2', 'code=' + CODE + '&state=' + stateOf(url));
    assert(r.loc === '/?trade2=error&reason=unavailable' && !tokens.has('o2'), 'connecteur sans échange : unavailable');
    // configuration retirée entre-temps
    useFake(); url = await startUrl('o2'); delete process.env.TRADE2_QT_CLIENT_ID; calls = [];
    r = await cb('o2', 'code=' + CODE + '&state=' + stateOf(url));
    assert(r.loc === '/?trade2=error&reason=unavailable' && calls.length === 0, 'configuration absente au retour : unavailable, aucun échange');
    process.env.TRADE2_QT_CLIENT_ID = CLIENT;
    db.prepare('DELETE FROM trade2_oauth_states').run();

    // ---- Limite de débit ----
    keepLimits = true; S.resetLimits();
    let last = 0; for (let i = 0; i < 12; i++) last = (await call('o2', 'GET', '/api/trade2/broker/oauth/start')).status;
    assert(last === 429, 'limite de débit du départ : 429 au-delà de 10 par 10 minutes');
    assert((await call('o1', 'GET', '/api/trade2/broker/oauth/start')).status === 200, 'limite par compte (un autre compte n’est pas touché)');
    keepLimits = false; S.resetLimits(); db.prepare('DELETE FROM trade2_oauth_states').run();

    // ---- Liste blanche ----
    const base0 = 'https://login.questrade.com/oauth2/token?';
    const P = (o) => base0 + new URLSearchParams(o).toString();
    const ok = { grant_type: 'authorization_code', code: CODE, client_id: CLIENT, redirect_uri: REDIRECT };
    const accepted = (x) => { try { guard.assertReadOnlyRequest(x); return true; } catch (e) { return false; } };
    assert(accepted({ url: P(ok) }) && accepted({ url: P({ grant_type: 'refresh_token', refresh_token: 'abcdefgh12345678' }) }), 'garde-fou : authorization_code avec les 4 paramètres exacts accepté ; refresh_token toujours accepté');
    assert(!accepted({ url: P(Object.assign({}, ok, { extra: '1' })) }), 'garde-fou : paramètre en plus refusé');
    for (const k of ['code', 'client_id', 'redirect_uri']) { const o = Object.assign({}, ok); delete o[k]; assert(!accepted({ url: P(o) }), 'garde-fou : paramètre manquant refusé (' + k + ')'); }
    assert(!accepted({ url: P(ok) + '&code=AUTRE-CODE-1234567890' }), 'garde-fou : paramètre en double refusé');
    assert(!accepted({ url: P(ok), method: 'POST' }) && !accepted({ url: P(ok) + '#x' }), 'garde-fou : POST et fragment refusés');
    assert(!accepted({ url: P(Object.assign({}, ok, { redirect_uri: 'javascript:alert(1)' })) }) && !accepted({ url: P(Object.assign({}, ok, { code: 'court' })) }) && !accepted({ url: P(Object.assign({}, ok, { client_id: 'a b' })) }), 'garde-fou : redirect_uri, code ou client_id invalides refusés');
    assert(!accepted({ url: P(Object.assign({}, ok, { grant_type: 'password' })) }) && !accepted({ url: P(Object.assign({}, ok, { grant_type: 'client_credentials' })) }) && !accepted({ url: 'https://login.questrade.com/oauth2/authorize?client_id=' + CLIENT + '&response_type=code' }), 'garde-fou : autres grants et chemin /authorize refusés');
    assert(!accepted({ url: P(ok).replace('login.questrade.com', 'login.evil.example.com') }) && !accepted({ url: P(ok).replace('https:', 'http:') }), 'garde-fou : autre hôte et http refusés');

    // ---- Adresse de test : inactive en production, locale seulement ----
    assert(K.testOrigin({ TRADE2_TEST_QT_ORIGIN: 'http://127.0.0.1:4010' }) === 'http://127.0.0.1:4010' && K.testOrigin({ TRADE2_TEST_QT_ORIGIN: 'http://127.0.0.1:4010', TRADE2_BROKER: 'questrade' }) === null && K.testOrigin({ TRADE2_TEST_QT_ORIGIN: 'http://127.0.0.1:4010', PORT: '3000' }) === null && K.testOrigin({ TRADE2_TEST_QT_ORIGIN: 'http://127.0.0.1:4010', NOESIS_HOST: '0.0.0.0' }) === null && K.testOrigin({ TRADE2_TEST_QT_ORIGIN: 'http://127.0.0.1:4010', NODE_ENV: 'production' }) === null && K.testOrigin({ TRADE2_TEST_QT_ORIGIN: 'http://127.0.0.1:4010', RAILWAY_ENVIRONMENT_NAME: 'staging' }) === null && K.testOrigin({ TRADE2_TEST_QT_ORIGIN: 'http://evil.example.com' }) === null && K.testOrigin({}) === null, 'variable de test : inactive en production, sur Railway, avec TRADE2_BROKER=questrade et sur interface publique, adresse locale seulement');
    let hit = null;
    await K.createFetchHttp({ env: { TRADE2_TEST_QT_ORIGIN: 'http://127.0.0.1:4010' }, fetchImpl: async (u) => { hit = u; return { status: 200, headers: { get: () => null }, json: async () => ({}) }; } })({ url: P(ok) });
    assert(hit && hit.startsWith('http://127.0.0.1:4010/oauth2/token?'), 'variable de test : requête validée puis envoyée au faux Questrade local');
    hit = null; let refused = false;
    try { await K.createFetchHttp({ env: { TRADE2_TEST_QT_ORIGIN: 'http://127.0.0.1:4010' }, fetchImpl: async (u) => { hit = u; return {}; } })({ url: 'https://login.questrade.com/oauth2/token?grant_type=authorization_code&code=' + CODE }); } catch (e) { refused = true; }
    assert(refused && hit === null, 'variable de test : le garde-fou s’applique avant la redirection locale');

    // ---- Non-régression du collage manuel ----
    S.setConnector(null);
    r = await call('o1', 'POST', '/api/trade2/broker/token', { token: 'pasted-token-abcdefghij0123456' });
    assert(r.status === 200 && r.body.connected === true && tokens.get('o1') === 'pasted-token-abcdefghij0123456' && !r.text.includes('pasted-token'), 'collage manuel du jeton inchangé : 200 connecté, jamais renvoyé');
    assert((await call('o1', 'POST', '/api/trade2/broker/token', { token: 'court' })).status === 422, 'collage manuel : format refusé (422)');
    r = await call('o1', 'POST', '/api/trade2/sync');
    assert(r.status === 200 && r.body.ok, 'synchro après collage manuel : ok');

    // ---- Suppression des données ----
    await startUrl('o1'); await startUrl('o2');
    r = await call('o1', 'DELETE', '/api/trade2/broker/token');
    assert(r.status === 200 && !tokens.has('o1') && nStates('o1') === 0 && nStates('o2') === 1, 'retrait de Questrade : jeton et départs en attente effacés (isolement)');
    await startUrl('o1'); await call('o1', 'POST', '/api/trade2/broker/token', { token: 'pasted-token-abcdefghij0123456' });
    r = await call('o1', 'DELETE', '/api/trade2/data', { confirm: 'SUPPRIMER' });
    assert(r.status === 200 && !tokens.has('o1') && nStates('o1') === 0, 'suppression globale : jeton et départs effacés');
    db.prepare('DELETE FROM users WHERE id = ?').run('o2');
    assert(nStates('o2') === 0, 'suppression du compte : départs effacés en cascade');
  } catch (e) { failed++; console.log('  FAIL exception : ' + e.stack); }
  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTout est ok');
  process.exit(failed ? 1 : 0);
})();
