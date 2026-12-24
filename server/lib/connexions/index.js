// Couche commune des connexions (24 déc. 2026) : parcours d'autorisation OAuth 2.0 avec PKCE et state, jetons chiffrés,
// renouvellement, synchro, retrait réel, journal sans secret. Conception : docs/produit/connexions-couche-commune.md et -donnees.md.
// Aucun fournisseur réel branché (providers.js) ; staging et clés de test seulement.
const crypto = require('crypto');
const db = require('../../db');
const secretbox = require('../secretbox');
const providers = require('./providers');

class ConnexionError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const MESSAGES = {
  needs_reconnect: "Cette connexion n'est plus autorisée. Reconnectez-la.",
  rate_limited: 'Le fournisseur limite les demandes pour l’instant. Réessayez dans quelques minutes.',
  provider_down: 'Le fournisseur est indisponible pour l’instant. Réessayez plus tard.',
};
const STATUS_OF = { TOKEN_REFUSED: 'NEEDS_RECONNECT', RATE_LIMITED: 'RATE_LIMITED', PROVIDER_DOWN: 'PROVIDER_DOWN' };
const CODE_OF = { TOKEN_REFUSED: 'needs_reconnect', RATE_LIMITED: 'rate_limited', PROVIDER_DOWN: 'provider_down' };
const HTTP_OF = { TOKEN_REFUSED: 409, RATE_LIMITED: 429, PROVIDER_DOWN: 502 };
const STATE_TTL_MS = 10 * 60 * 1000;
const RENEW_MARGIN_MS = 60 * 1000;

db.exec(`
CREATE TABLE IF NOT EXISTS connexions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '',
  accountLabel TEXT,
  consentAt TEXT NOT NULL,
  consentVersion TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  lastSyncAt TEXT,
  lastError TEXT,
  UNIQUE (userId, provider)
);
CREATE TABLE IF NOT EXISTS connexions_tokens (
  connectionId INTEGER PRIMARY KEY REFERENCES connexions(id) ON DELETE CASCADE,
  accessEnc TEXT NOT NULL,
  refreshEnc TEXT,
  expiresAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS connexions_states (
  stateHash TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  verifierEnc TEXT NOT NULL,
  consentVersion TEXT NOT NULL,
  expiresAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS connexions_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT,
  items INTEGER
);
CREATE INDEX IF NOT EXISTS idx_connexions_log_user ON connexions_log(userId, id);
`);

const nowIso = () => new Date().toISOString();
const aad = (userId, provider) => 'conn|' + userId + '|' + provider;
// Journal : jamais de jeton, de code, d'adresse complète ni d'identifiant du fournisseur ; message court.
function log(userId, provider, kind, status, message, items) {
  db.prepare('INSERT INTO connexions_log (userId, provider, at, kind, status, message, items) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(userId, provider, nowIso(), kind, status, message ? String(message).slice(0, 300) : null, items == null ? null : items);
}
function allowed(userId) {
  const v = String(process.env.CONNEXIONS_ALLOWED_USER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return v.includes('*') || v.includes(String(userId));
}
// Limites en mémoire (une seule instance) : par compte, fournisseur et genre d'action.
const hits = new Map();
const LIMITS = { start: [10, 10 * 60 * 1000], sync: [6, 10 * 60 * 1000] };
function limited(userId, provider, kind) {
  const [max, win] = LIMITS[kind], key = userId + '|' + provider + '|' + kind, t = Date.now();
  const arr = (hits.get(key) || []).filter((x) => t - x < win);
  if (arr.length >= max) { hits.set(key, arr); return true; }
  arr.push(t); hits.set(key, arr); return false;
}
function providerOf(id) {
  const p = providers.get(String(id));
  if (!p) throw new ConnexionError(404, 'Fournisseur inconnu.', 'unknown_provider');
  return p;
}
function connOf(userId, provider) {
  return db.prepare('SELECT * FROM connexions WHERE userId = ? AND provider = ?').get(userId, provider) || null;
}
const view = (c) => (c ? { status: c.status, accountLabel: c.accountLabel, scopes: c.scopes ? c.scopes.split(',') : [], consentAt: c.consentAt, createdAt: c.createdAt, lastSyncAt: c.lastSyncAt, lastError: c.lastError } : null);

function list(userId) {
  return providers.all().map((p) => ({ id: p.id, label: p.label, type: p.type, scopes: p.scopes, reads: p.reads || '', neverDoes: p.neverDoes || '', connection: view(connOf(userId, p.id)) }));
}

function start(userId, providerId, body, baseUrl) {
  const p = providerOf(providerId);
  if (!allowed(userId)) throw new ConnexionError(403, 'Cette fonction n’est pas encore ouverte à votre compte.', 'not_allowed');
  if (!body || body.consent !== true || typeof body.consentVersion !== 'string' || !body.consentVersion.trim() || body.consentVersion.length > 40) throw new ConnexionError(400, 'Votre consentement est requis pour connecter ce compte.', 'consent_required');
  if (!secretbox.available()) throw new ConnexionError(503, "Le chiffrement n'est pas configuré sur ce serveur.", 'no_key');
  if (!baseUrl) throw new ConnexionError(503, "L'adresse publique du serveur n'est pas configurée.", 'no_base_url');
  if (limited(userId, p.id, 'start')) throw new ConnexionError(429, 'Trop de demandes pour l’instant. Réessayez dans quelques minutes.', 'rate_limited');
  db.prepare('DELETE FROM connexions_states WHERE expiresAt < ?').run(Date.now());
  const state = crypto.randomBytes(32).toString('base64url'), verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  db.prepare('INSERT INTO connexions_states (stateHash, userId, provider, verifierEnc, consentVersion, expiresAt) VALUES (?, ?, ?, ?, ?, ?)')
    .run(secretbox.blindIndex(state, 'state'), userId, p.id, secretbox.seal(verifier, 'state|' + userId), body.consentVersion.trim(), Date.now() + STATE_TTL_MS);
  const redirectUri = baseUrl.replace(/\/$/, '') + '/api/connexions/' + p.id + '/callback';
  return { authorizeUrl: p.authorizeUrl({ state, challenge, redirectUri }), expiresInSec: STATE_TTL_MS / 1000 };
}

function saveTokens(connId, userId, provider, t, keepRefresh) {
  const refresh = t.refreshToken || keepRefresh || null;
  db.prepare('INSERT OR REPLACE INTO connexions_tokens (connectionId, accessEnc, refreshEnc, expiresAt) VALUES (?, ?, ?, ?)')
    .run(connId, secretbox.seal(t.accessToken, aad(userId, provider)), refresh ? secretbox.seal(refresh, aad(userId, provider)) : null, Date.now() + (Number(t.expiresIn) || 300) * 1000);
}
function fail(userId, provider, kind, e, conn) {
  const code = e && STATUS_OF[e.code] ? e.code : null;
  if (!code) { log(userId, provider, kind, 'ECHEC', 'Erreur inattendue'); return new ConnexionError(500, 'Erreur du serveur.', 'server_error'); }
  if (conn) db.prepare('UPDATE connexions SET status = ?, lastError = ? WHERE id = ?').run(STATUS_OF[code], CODE_OF[code], conn.id);
  log(userId, provider, kind, 'ECHEC', MESSAGES[CODE_OF[code]]);
  return new ConnexionError(HTTP_OF[code], MESSAGES[CODE_OF[code]], CODE_OF[code]);
}

// Retour du fournisseur. Renvoie { ok, code? } : jamais de détail technique ni de secret.
async function callback(userId, providerId, query, baseUrl) {
  const p = providerOf(providerId);
  const q = query || {};
  const row = typeof q.state === 'string' && q.state ? db.prepare('SELECT * FROM connexions_states WHERE stateHash = ?').get(secretbox.blindIndex(q.state, 'state')) : null;
  if (row) db.prepare('DELETE FROM connexions_states WHERE stateHash = ?').run(row.stateHash); // à usage unique, même en cas d'échec
  if (!row || row.userId !== userId || row.provider !== p.id || row.expiresAt < Date.now()) { log(userId, p.id, 'connexion', 'ECHEC', 'Demande expirée ou invalide'); return { ok: false, code: 'invalid_state' }; }
  if (q.error) { log(userId, p.id, 'connexion', 'ECHEC', 'Autorisation refusée'); return { ok: false, code: 'denied' }; }
  if (typeof q.code !== 'string' || !q.code || q.code.length > 2000) { log(userId, p.id, 'connexion', 'ECHEC', 'Réponse incomplète'); return { ok: false, code: 'invalid_response' }; }
  let t;
  try {
    t = await p.exchange({ code: q.code, verifier: secretbox.open(row.verifierEnc, 'state|' + userId), redirectUri: baseUrl.replace(/\/$/, '') + '/api/connexions/' + p.id + '/callback' });
  } catch (e) { const err = fail(userId, p.id, 'connexion', e); return { ok: false, code: err.code }; }
  db.exec('BEGIN');
  try {
    const old = connOf(userId, p.id);
    if (old) db.prepare('DELETE FROM connexions WHERE id = ?').run(old.id);
    const r = db.prepare('INSERT INTO connexions (userId, provider, status, scopes, accountLabel, consentAt, consentVersion, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(userId, p.id, 'CONNECTED', (t.scopes || p.scopes || []).join(','), t.accountLabel ? String(t.accountLabel).slice(0, 80) : null, nowIso(), row.consentVersion, nowIso());
    saveTokens(Number(r.lastInsertRowid), userId, p.id, t);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); log(userId, p.id, 'connexion', 'ECHEC', 'Enregistrement impossible'); return { ok: false, code: 'server_error' }; }
  log(userId, p.id, 'connexion', 'OK', 'Connexion établie');
  return { ok: true };
}

// Jeton d'accès valide (usage serveur seulement). Renouvelle si besoin ; le nouveau jeton de rafraîchissement est enregistré AVANT tout autre appel.
const renewing = new Map();
async function accessToken(conn, p) {
  const tk = db.prepare('SELECT accessEnc, refreshEnc, expiresAt FROM connexions_tokens WHERE connectionId = ?').get(conn.id);
  if (!tk) throw fail(conn.userId, p.id, 'renouvellement', { code: 'TOKEN_REFUSED' }, conn);
  const open = (v) => secretbox.open(v, aad(conn.userId, p.id));
  if (tk.expiresAt - Date.now() > RENEW_MARGIN_MS) return open(tk.accessEnc);
  if (!tk.refreshEnc) throw fail(conn.userId, p.id, 'renouvellement', { code: 'TOKEN_REFUSED' }, conn);
  if (renewing.has(conn.id)) return renewing.get(conn.id);
  const job = (async () => {
    try {
      const t = await p.refresh({ refreshToken: open(tk.refreshEnc) });
      saveTokens(conn.id, conn.userId, p.id, t, open(tk.refreshEnc));
      log(conn.userId, p.id, 'renouvellement', 'OK', 'Jeton renouvelé');
      return t.accessToken;
    } catch (e) { throw e instanceof ConnexionError ? e : fail(conn.userId, p.id, 'renouvellement', e, conn); } finally { renewing.delete(conn.id); }
  })();
  renewing.set(conn.id, job);
  return job;
}

const running = new Set();
async function sync(userId, providerId) {
  const p = providerOf(providerId);
  if (!allowed(userId)) throw new ConnexionError(403, 'Cette fonction n’est pas encore ouverte à votre compte.', 'not_allowed');
  const conn = connOf(userId, p.id);
  if (!conn) throw new ConnexionError(404, "Ce compte n'est pas connecté.", 'not_connected');
  if (running.has(conn.id)) throw new ConnexionError(409, 'Une synchronisation est déjà en cours.', 'busy');
  if (limited(userId, p.id, 'sync')) throw new ConnexionError(429, 'Trop de demandes pour l’instant. Réessayez dans quelques minutes.', 'rate_limited');
  running.add(conn.id);
  try {
    const token = await accessToken(conn, p);
    let r;
    try { r = await p.sync({ userId, accessToken: token }); } catch (e) { throw fail(userId, p.id, 'synchro', e, conn); }
    db.prepare('UPDATE connexions SET status = ?, lastSyncAt = ?, lastError = NULL WHERE id = ?').run('CONNECTED', nowIso(), conn.id);
    log(userId, p.id, 'synchro', 'OK', 'Synchronisation terminée', r && r.items);
    return { ok: true, items: (r && r.items) || 0 };
  } finally { running.delete(conn.id); }
}

// Retrait RÉEL : révocation chez le fournisseur (au mieux), suppression des jetons, de la connexion ET des données synchronisées. Le journal reste, sans secret.
async function disconnect(userId, providerId) {
  const p = providerOf(providerId);
  const conn = connOf(userId, p.id);
  if (!conn) throw new ConnexionError(404, "Ce compte n'est pas connecté.", 'not_connected');
  let revoked = true;
  try {
    const tk = db.prepare('SELECT accessEnc, refreshEnc FROM connexions_tokens WHERE connectionId = ?').get(conn.id);
    if (tk && p.revoke) await p.revoke({ accessToken: secretbox.open(tk.accessEnc, aad(userId, p.id)), refreshToken: tk.refreshEnc ? secretbox.open(tk.refreshEnc, aad(userId, p.id)) : null });
  } catch (e) { revoked = false; }
  let purged = 0;
  try { purged = (p.purge && p.purge(userId)) || 0; } catch (e) { /* journalisé ci-dessous */ }
  db.prepare('DELETE FROM connexions WHERE id = ?').run(conn.id); // jetons en cascade
  log(userId, p.id, 'retrait', revoked ? 'OK' : 'PARTIEL', revoked ? 'Connexion retirée, données supprimées' : 'Retirée chez nous ; révocation chez le fournisseur non confirmée (révoquez-la dans votre compte chez lui)', purged);
  return { ok: true, revoked, purged };
}

function recentLog(userId, providerId, limit) {
  return db.prepare('SELECT at, kind, status, message, items FROM connexions_log WHERE userId = ? AND provider = ? ORDER BY id DESC LIMIT ?').all(userId, providerId, Math.min(Number(limit) || 50, 200));
}
module.exports = { ConnexionError, allowed, list, start, callback, sync, disconnect, recentLog, MESSAGES, _resetLimits: () => hits.clear() };
