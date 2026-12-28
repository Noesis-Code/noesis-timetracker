// Trade 2, lot 2 : connecteurs courtier (LECTURE SEULE). Adapté de trade-tracker/server/lib/connectors/{questrade,demo,index}.js (non modifiés).
// Interface : async fetchPortfolio(userId) -> { usdCad?: number, accounts: [{ externalId, type: 'CELI'|'REER'|'CELIAPP'|'AUTRE',
//   positions: [{ symbol, name, sector, currency, quantity, avgCost, lastPrice }], transactions: [{ externalId, date, symbol, quantity, price, currency }] }] }
// (montants en dollars décimaux ; la synchro les convertit en cents entiers CAD). Des activités : les ACHATS (transactions), plus `dividends` [{ externalId, date, symbol, amount, currency }]
// et `fees` [{ externalId, date, amount, currency, category }] par compte (optionnels ; montants positifs).
// Le client HTTP est INJECTÉ : aucun appel réseau sans lui (tests : faux client). Le jeton ne figure jamais dans une erreur.
// Flux Questrade : jeton de renouvellement (usage unique, remplacé aussitôt) -> access_token en mémoire -> comptes, positions, activités (fenêtres <= 30 jours).
const crypto = require('node:crypto');
const tokens = require('./brokertoken');
const { assertReadOnlyRequest } = require('./readonlyguard');

const LOGIN_URL = 'https://login.questrade.com/oauth2/token';
const TYPES = { TFSA: 'CELI', RRSP: 'REER', FHSA: 'CELIAPP' };
const DAY = 86400e3;
const WINDOW_MS = 30 * DAY;
const redact = (msg, secrets) => secrets.filter(Boolean).reduce((m, s) => String(m).split(s).join('***'), String(msg));

class BrokerError extends Error { constructor(message, code) { super(message); this.name = 'BrokerError'; this.code = code || 'ERROR'; } }

function parseTokenResponse(j, now) {
  if (!j || !j.access_token || !j.refresh_token || !j.api_server) throw new BrokerError('Réponse OAuth Questrade invalide.', 'BAD_RESPONSE');
  let u;
  try { u = new URL(String(j.api_server)); } catch (e) { throw new BrokerError('Serveur d’API Questrade invalide.', 'BAD_RESPONSE'); }
  if (u.protocol !== 'https:' || !/(^|\.)questrade\.com$/i.test(u.hostname)) throw new BrokerError('Serveur d’API Questrade non autorisé.', 'BAD_RESPONSE');
  return { accessToken: j.access_token, refreshToken: j.refresh_token, apiServer: u.origin + '/', expiresAt: now + (Number(j.expires_in) || 1800) * 1000 };
}

// Client HTTP de production. Ne lève que pour une panne réseau, avec un message SANS URL (le jeton est dans l'URL du renouvellement).
// TEST SEULEMENT : TRADE2_TEST_QT_ORIGIN (ex. http://127.0.0.1:4010) envoie les requêtes, une fois validées par le garde-fou, vers un FAUX Questrade local.
// Inactive en production (NODE_ENV=production ou Railway), si TRADE2_BROKER=questrade est explicite, si le serveur écoute sur une interface publique, et limitée à une adresse locale : jamais un hôte réel.
function testOrigin(env) {
  const o = env && env.TRADE2_TEST_QT_ORIGIN;
  if (!o || env.NODE_ENV === 'production' || env.RAILWAY_ENVIRONMENT_NAME || env.TRADE2_BROKER === 'questrade') return null;
  const host = env.NOESIS_HOST || (env.PORT ? '0.0.0.0' : 'localhost'); // même règle que server/index.js : interface publique = variable ignorée
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) return null;
  try { const u = new URL(o); return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') ? u.origin : null; } catch (e) { return null; }
}
function createFetchHttp({ fetchImpl = globalThis.fetch, timeoutMs = 20000, env = process.env } = {}) {
  return async function http({ url, method = 'GET', headers = {} }) {
    assertReadOnlyRequest({ url, method });
    const fake = testOrigin(env);
    if (fake) { const u = new URL(url); url = fake + u.pathname + u.search; }
    let res;
    try { res = await fetchImpl(url, { method, redirect: 'error', headers: Object.assign({ Accept: 'application/json' }, headers), signal: AbortSignal.timeout(timeoutMs) }); }
    catch (e) { throw new BrokerError('Questrade injoignable (' + (e && e.name === 'TimeoutError' ? 'délai dépassé' : 'erreur réseau') + ').', 'NETWORK'); }
    let body = null;
    try { body = await res.json(); } catch (e) { /* corps vide ou non JSON */ }
    return { status: res.status, headers: { 'retry-after': res.headers && res.headers.get ? res.headers.get('retry-after') : null }, body };
  };
}

const CAD_SUFFIX = /\.(TO|V|CN|NE)$/i;
function mapAccount(a) {
  if (!a || a.number === undefined || (a.status && String(a.status).toLowerCase() !== 'active')) return null; // comptes fermés ignorés
  return { externalId: String(a.number), type: TYPES[a.type] || 'AUTRE' };
}
function mapPosition(p) {
  return { symbol: p.symbol, name: p.symbol, sector: null, currency: CAD_SUFFIX.test(p.symbol) ? 'CAD' : 'USD', quantity: p.openQuantity, avgCost: p.averageEntryPrice || 0, lastPrice: p.currentPrice == null ? null : p.currentPrice };
}
function dateWindows(startMs, endMs) {
  const out = [];
  for (let s = startMs; s <= endMs; s += WINDOW_MS + 1) out.push({ start: new Date(s).toISOString(), end: new Date(Math.min(s + WINDOW_MS, endMs)).toISOString() });
  return out;
}
// Achats seulement. Pas d'identifiant d'activité chez Questrade : empreinte stable + rang parmi les lignes identiques.
function mapBuys(activities) {
  const seen = new Map(), out = [];
  for (const t of activities) {
    if (String(t.type || '').toLowerCase() !== 'trades' || String(t.action || '').toLowerCase() !== 'buy' || !t.symbol || !t.transactionDate) continue;
    const quantity = Math.abs(Number(t.quantity)), price = Number(t.price);
    if (!(quantity > 0) || !(price > 0)) continue;
    const key = [t.transactionDate, t.settlementDate, t.type, t.action, t.symbol, t.quantity, t.price, t.netAmount, t.currency].join('|');
    const n = (seen.get(key) || 0) + 1; seen.set(key, n);
    out.push({ externalId: crypto.createHash('sha1').update(key).digest('hex').slice(0, 20) + '#' + n, date: String(t.transactionDate).slice(0, 10), symbol: t.symbol, quantity, price, currency: t.currency === 'USD' ? 'USD' : 'CAD' });
  }
  return out;
}

// Dividendes (lecture seule) : activités de type « Dividends » (action « DIV »), montant NET (netAmount) positif, devise de la ligne, date = transactionDate.
// HYPOTHÈSE (docs/trade/trade2-socle.md) : Questrade ne donne pas d'identifiant d'activité ; si un champ `id` ou `activityId` existe il entre dans l'empreinte, sinon empreinte + rang parmi les lignes identiques.
// Les lignes à montant net nul ou négatif (retenue, annulation) sont ignorées.
function mapDividends(activities) {
  const seen = new Map(), out = [];
  for (const t of activities) {
    if (String(t.type || '').toLowerCase() !== 'dividends' || !t.symbol || !t.transactionDate) continue;
    const amount = Number(t.netAmount);
    if (!(amount > 0)) continue;
    const key = ['div', t.id === undefined ? t.activityId : t.id, t.transactionDate, t.type, t.action, t.symbol, t.netAmount, t.currency].join('|');
    const n = (seen.get(key) || 0) + 1; seen.set(key, n);
    out.push({ externalId: crypto.createHash('sha1').update(key).digest('hex').slice(0, 20) + '#' + n, date: String(t.transactionDate).slice(0, 10), symbol: t.symbol, amount, currency: t.currency === 'USD' ? 'USD' : 'CAD' });
  }
  return out;
}
// Frais (lecture seule) : commission d'une transaction (champ `commission` des lignes « Trades », valeur absolue, catégorie « commission ») et lignes « Fees and rebates » à montant net négatif
// (catégorie « autre »). Un remboursement (montant positif) n'est pas un frais. Même empreinte que les dividendes.
function mapFees(activities) {
  const seen = new Map(), out = [];
  const push = (t, amount, category) => {
    const key = ['fee', category, t.id === undefined ? t.activityId : t.id, t.transactionDate, t.type, t.action, t.symbol, t.quantity, t.price, amount, t.currency].join('|');
    const n = (seen.get(key) || 0) + 1; seen.set(key, n);
    out.push({ externalId: crypto.createHash('sha1').update(key).digest('hex').slice(0, 20) + '#' + n, date: String(t.transactionDate).slice(0, 10), amount, currency: t.currency === 'USD' ? 'USD' : 'CAD', category });
  };
  for (const t of activities) {
    if (!t.transactionDate) continue;
    const type = String(t.type || '').toLowerCase();
    if (type === 'trades') { const c = Math.abs(Number(t.commission)); if (c > 0 && Number.isFinite(c)) push(t, c, 'commission'); }
    else if (type === 'fees and rebates') { const n = Number(t.netAmount); if (n < 0) push(t, Math.abs(n), 'autre'); }
  }
  return out;
}

function createQuestradeConnector({ http, env = process.env, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), lookbackDays = 365, retries = 2, baseDelayMs = 1000 } = {}) {
  const sessions = new Map(); // userId -> { accessToken, apiServer, expiresAt } (mémoire seulement)
  async function request(req, secrets, maxRetries = retries) {
    assertReadOnlyRequest(req);
    for (let attempt = 0; ; attempt++) {
      let res = null, netErr = null;
      try { res = await http(req); } catch (e) { netErr = e; }
      if (res && res.status < 400) return res;
      if (res && res.status !== 429 && res.status < 500) return res;
      if (attempt >= maxRetries) throw new BrokerError('Questrade indisponible (' + (netErr ? redact(netErr.message, secrets) : 'HTTP ' + res.status) + ').', 'UNAVAILABLE');
      const ra = res && res.status === 429 ? Number(res.headers && res.headers['retry-after']) : NaN;
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 60000) : Math.min(baseDelayMs * 2 ** attempt, 30000));
    }
  }
  async function session(userId, force) {
    const cur = sessions.get(userId);
    if (!force && cur && cur.expiresAt - 60000 > now()) return cur;
    sessions.delete(userId);
    const refresh = tokens.get(userId, env);
    if (!refresh) throw new BrokerError('Aucun jeton Questrade enregistré.', 'NO_TOKEN');
    const res = await request({ url: LOGIN_URL + '?grant_type=refresh_token&refresh_token=' + encodeURIComponent(refresh), method: 'GET' }, [refresh]);
    if (res.status === 400 || res.status === 401) throw new BrokerError('Questrade a refusé le jeton enregistré : générez-en un nouveau dans le portail API Questrade et collez-le.', 'TOKEN_RENEW');
    if (res.status >= 400) throw new BrokerError('Renouvellement Questrade refusé (HTTP ' + res.status + ').', 'HTTP');
    const t = parseTokenResponse(res.body, now());
    try { tokens.rotate(userId, refresh, t.refreshToken, env, now()); } // le nouveau jeton remplace l'ancien AVANT tout autre appel
    catch (e) { throw new BrokerError('Sauvegarde du nouveau jeton Questrade impossible.', 'SAVE'); }
    const s = { accessToken: t.accessToken, apiServer: t.apiServer, expiresAt: t.expiresAt };
    sessions.set(userId, s);
    return s;
  }
  async function call(userId, path) {
    for (let again = 0; ; again++) {
      const s = await session(userId, again > 0);
      const res = await request({ url: s.apiServer + path, method: 'GET', headers: { Authorization: 'Bearer ' + s.accessToken } }, [s.accessToken]);
      if (res.status === 401 && again === 0) { sessions.delete(userId); continue; }
      if (res.status >= 400) throw new BrokerError('Questrade a refusé la requête ' + path.split('?')[0].replace(/\/\d+\//, '/<compte>/') + ' (HTTP ' + res.status + ').', 'HTTP');
      return res.body || {};
    }
  }
  const list = (body, key, what) => { if (!body || !Array.isArray(body[key])) throw new BrokerError('Réponse Questrade vide ou invalide (' + what + ').', 'BAD_RESPONSE'); return body[key]; };
  return {
    name: 'questrade',
    forget(userId) { sessions.delete(userId); },
    // Connexion par bouton (lot 9) : échange le code d'autorisation (usage unique : jamais de nouvelle tentative) contre le jeton de renouvellement, chiffré et enregistré
    // (remplace l'ancien), et garde l'accès en mémoire comme le fait le renouvellement. Le code n'est jamais repris dans une erreur.
    async exchangeCode(userId, code, cfg) {
      sessions.delete(userId);
      const url = LOGIN_URL + '?' + new URLSearchParams({ grant_type: 'authorization_code', code, client_id: cfg.clientId, redirect_uri: cfg.redirectUri }).toString();
      const res = await request({ url, method: 'GET' }, [code], 0);
      if (res.status >= 400) throw new BrokerError('Questrade a refusé le code d’autorisation (HTTP ' + res.status + ').', 'EXCHANGE');
      const t = parseTokenResponse(res.body, now());
      try { tokens.save(userId, t.refreshToken, env, now()); } catch (e) { throw new BrokerError('Sauvegarde du jeton Questrade impossible.', 'SAVE'); }
      sessions.set(userId, { accessToken: t.accessToken, apiServer: t.apiServer, expiresAt: t.expiresAt });
    },
    // Tout ou rien : une erreur sur un compte fait échouer la synchro (une synchro « réussie » incomplète effacerait des positions valides).
    async fetchPortfolio(userId) {
      const accounts = [];
      for (const a of list(await call(userId, 'v1/accounts'), 'accounts', 'comptes')) {
        const m = mapAccount(a); if (!m) continue;
        const n = encodeURIComponent(a.number);
        const pos = list(await call(userId, 'v1/accounts/' + n + '/positions'), 'positions', 'positions');
        const acts = [];
        for (const w of dateWindows(now() - lookbackDays * DAY, now())) acts.push(...(await call(userId, 'v1/accounts/' + n + '/activities?startTime=' + encodeURIComponent(w.start) + '&endTime=' + encodeURIComponent(w.end))).activities || []);
        accounts.push(Object.assign({}, m, { positions: pos.filter((p) => p.openQuantity > 0).map(mapPosition), transactions: mapBuys(acts), dividends: mapDividends(acts), fees: mapFees(acts) }));
      }
      return { accounts }; // Questrade n'expose pas de taux de change : les positions en USD seront ignorées par la synchro
    },
  };
}

// Connecteur de démonstration : données fictives, aucun réseau, taux fourni.
function createDemoConnector() {
  return {
    name: 'demo',
    // Connexion par bouton en démonstration : aucun réseau, un jeton fictif est enregistré (chiffré) à la place de celui de Questrade.
    async exchangeCode(userId) { tokens.save(userId, 'DEMO-OAUTH-' + crypto.randomBytes(12).toString('hex')); },
    async fetchPortfolio() {
      return { usdCad: 1.37, accounts: [
        { externalId: 'DEMO-CELI', type: 'CELI', positions: [
          { symbol: 'XEQT.TO', name: 'iShares Core Equity ETF', sector: 'Marché large', currency: 'CAD', quantity: 100, avgCost: 30, lastPrice: 33.5 },
          { symbol: 'LIT', name: 'Lithium Démo', sector: 'Lithium', currency: 'USD', quantity: 10, avgCost: 30, lastPrice: 34.5 }],
        transactions: [
          { externalId: 'D1', date: '2026-03-03', symbol: 'XEQT.TO', quantity: 60, price: 29, currency: 'CAD' },
          { externalId: 'D2', date: '2026-06-10', symbol: 'XEQT.TO', quantity: 40, price: 31.5, currency: 'CAD' },
          { externalId: 'D3', date: '2026-07-01', symbol: 'LIT', quantity: 10, price: 30, currency: 'USD' }] },
        { externalId: 'DEMO-REER', type: 'REER', positions: [
          { symbol: 'VFV.TO', name: 'Vanguard S&P 500', sector: 'Marché large', currency: 'CAD', quantity: 20, avgCost: 120, lastPrice: 130.25 }],
        transactions: [{ externalId: 'D4', date: '2026-04-15', symbol: 'VFV.TO', quantity: 20, price: 120, currency: 'CAD' }] },
        { externalId: 'DEMO-CASH', type: 'AUTRE', positions: [], transactions: [] },
      ] };
    },
  };
}

// Choix du connecteur : TRADE2_BROKER (demo|questrade) l'emporte ; sinon Questrade en production (NODE_ENV=production ou Railway), démonstration ailleurs (tests, poste de dev).
function connectorMode(env = process.env) {
  if (env.TRADE2_BROKER === 'demo' || env.TRADE2_BROKER === 'questrade') return env.TRADE2_BROKER;
  return env.NODE_ENV === 'production' || env.RAILWAY_ENVIRONMENT_NAME ? 'questrade' : 'demo';
}
let questrade = null;
function getConnector(env = process.env) {
  if (connectorMode(env) === 'demo') {
    if (env.NODE_ENV === 'production') throw new BrokerError('Le mode démonstration est interdit en production : définissez TRADE2_BROKER=questrade.', 'DEMO_FORBIDDEN');
    return createDemoConnector();
  }
  return questrade || (questrade = createQuestradeConnector({ http: createFetchHttp(), env }));
}

const forget = (userId) => { if (questrade) questrade.forget(userId); };
module.exports = { forget, BrokerError, createQuestradeConnector, createDemoConnector, createFetchHttp, testOrigin, connectorMode, getConnector, mapBuys, mapDividends, mapFees, mapAccount, dateWindows };
