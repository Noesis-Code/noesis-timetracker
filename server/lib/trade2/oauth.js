// Trade 2, lot 9 : connexion à Questrade PAR BOUTON (OAuth 2.0, code d'autorisation), EN PLUS du collage manuel du jeton (qui reste le repli).
// Flux : GET /broker/oauth/start -> { url } (adresse d'autorisation Questrade) ; Questrade renvoie l'utilisateur à TRADE2_QT_REDIRECT_URI avec `code` (et `state`) ;
// GET /broker/oauth/callback échange le code côté serveur (connecteur Questrade, garde-fou lecture seule), enregistre le jeton chiffré, puis redirige sans AUCUN secret dans l'adresse.
// Configuration : TRADE2_QT_CLIENT_ID (clé publique de l'application du API Centre) et TRADE2_QT_REDIRECT_URI (adresse de retour EXACTE enregistrée chez Questrade ;
// jamais déduite de l'en-tête Host). Sans elles : flux indisponible, le collage du jeton reste. Le `state` n'est stocké que haché (SHA-256), usage unique, 10 min.
// Fiche : docs/trade/trade2-socle.md (« Connexion Questrade par bouton »).
const crypto = require('node:crypto');
const db = require('../../db');
const t2 = require('./index');
const tokens = require('./brokertoken');

const AUTHORIZE_URL = 'https://login.questrade.com/oauth2/authorize';
const TTL_MS = 10 * 60e3;
const MAX_PENDING = 5; // départs en attente par compte (les plus anciens sont retirés)
const CLIENT_ID_RE = /^[A-Za-z0-9._~-]{1,128}$/;
const CODE_RE = /^[A-Za-z0-9._~+\/=-]{8,512}$/;
const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const hash = (state) => crypto.createHash('sha256').update(String(state)).digest('hex');

// Configuration valide ou null. L'adresse de retour : https, ou http seulement vers une machine locale (essais) ; sans fragment ni identifiants.
function config(env = process.env) {
  const clientId = String(env.TRADE2_QT_CLIENT_ID || '').trim(), redirectUri = String(env.TRADE2_QT_REDIRECT_URI || '').trim();
  if (!CLIENT_ID_RE.test(clientId)) return null;
  let u; try { u = new URL(redirectUri); } catch (e) { return null; }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && local)) || u.hash || u.username || u.password) return null;
  return { clientId, redirectUri };
}
const available = (env = process.env) => !!config(env) && tokens.hasEncryptionKey(env);

const purge = (now) => { db.prepare('DELETE FROM trade2_oauth_states WHERE expiresAt <= ?').run(now); };

// Crée un départ : renvoie l'adresse d'autorisation. Aucun jeton n'est demandé à ce stade.
function start(userId, env = process.env, now = Date.now()) {
  if (!tokens.hasEncryptionKey(env)) throw new t2.Trade2Error(503, 'Connexion au courtier indisponible : clé de chiffrement non configurée.', 'broker_unavailable');
  const cfg = config(env);
  if (!cfg) throw new t2.Trade2Error(503, 'La connexion par bouton n’est pas disponible pour l’instant. Collez un jeton à la place.', 'oauth_unavailable');
  purge(now);
  const state = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO trade2_oauth_states (userId, stateHash, createdAt, expiresAt) VALUES (?, ?, ?, ?)').run(userId, hash(state), now, now + TTL_MS);
  db.prepare('DELETE FROM trade2_oauth_states WHERE userId = ? AND id NOT IN (SELECT id FROM trade2_oauth_states WHERE userId = ? ORDER BY id DESC LIMIT ?)').run(userId, userId, MAX_PENDING);
  const q = new URLSearchParams({ client_id: cfg.clientId, response_type: 'code', redirect_uri: cfg.redirectUri, state });
  return { url: AUTHORIZE_URL + '?' + q.toString() };
}

// Consomme (usage unique) le départ de CET utilisateur. `state` fourni : il doit correspondre (haché), être de ce compte et non expiré.
// `state` absent (Questrade peut ne pas le renvoyer) : accepté seulement s'il existe exactement UN départ en attente non expiré pour ce compte.
function consume(userId, state, now = Date.now()) {
  purge(now);
  if (state !== undefined && state !== null && state !== '') {
    if (typeof state !== 'string' || !STATE_RE.test(state)) return false;
    const row = db.prepare('SELECT id FROM trade2_oauth_states WHERE stateHash = ? AND userId = ?').get(hash(state), userId);
    return !!row && Number(db.prepare('DELETE FROM trade2_oauth_states WHERE id = ?').run(row.id).changes) === 1;
  }
  const rows = db.prepare('SELECT id FROM trade2_oauth_states WHERE userId = ?').all(userId);
  return rows.length === 1 && Number(db.prepare('DELETE FROM trade2_oauth_states WHERE id = ?').run(rows[0].id).changes) === 1;
}
const clear = (userId) => { db.prepare('DELETE FROM trade2_oauth_states WHERE userId = ?').run(userId); };

// Retour de Questrade. Renvoie { ok: true } ou { ok: false, reason: denied|expired|exchange|unavailable }. Ne lève jamais ; rien de secret dans le résultat.
// `connector` : connecteur du courtier (méthode exchangeCode) fourni par la route.
async function complete(userId, q, connector, env = process.env, now = Date.now()) {
  const query = q || {};
  if (query.error !== undefined) { // refus de l'utilisateur chez Questrade : le départ correspondant est retiré
    try { consume(userId, typeof query.state === 'string' ? query.state : undefined, now); } catch (e) { /* sans importance */ }
    return { ok: false, reason: 'denied' };
  }
  const cfg = config(env);
  if (!cfg || !tokens.hasEncryptionKey(env)) return { ok: false, reason: 'unavailable' };
  if (typeof query.code !== 'string' || !CODE_RE.test(query.code)) return { ok: false, reason: 'exchange' };
  let valid = false;
  try { valid = consume(userId, query.state, now); } catch (e) { valid = false; }
  if (!valid) return { ok: false, reason: 'expired' }; // aucun départ correspondant : le code est refusé sans être échangé
  if (!connector || typeof connector.exchangeCode !== 'function') return { ok: false, reason: 'unavailable' };
  try { await connector.exchangeCode(userId, query.code, cfg); } catch (e) { return { ok: false, reason: 'exchange' }; }
  return { ok: true };
}

module.exports = { config, available, start, consume, clear, complete, AUTHORIZE_URL, TTL_MS };
