// Vérification des jetons d'identité Apple et Google (connexion en un geste). Aucune dépendance : crypto de Node, signature RS256.
// Variables Railway (identifiants PUBLICS, séparés par des virgules) : APPLE_CLIENT_IDS, GOOGLE_CLIENT_IDS. Absentes = fournisseur non configuré.
const crypto = require('node:crypto');

const PROVIDERS = {
  apple: { jwks: 'https://appleid.apple.com/auth/keys', issuers: ['https://appleid.apple.com'], env: 'APPLE_CLIENT_IDS' },
  google: { jwks: 'https://www.googleapis.com/oauth2/v3/certs', issuers: ['accounts.google.com', 'https://accounts.google.com'], env: 'GOOGLE_CLIENT_IDS' },
};
const CACHE_MS = 6 * 3600 * 1000;
const REFETCH_MIN_MS = 60 * 1000; // une clé inconnue ne déclenche pas plus d'un rechargement par minute
const CLOCK_SKEW_S = 60;
const cache = {}; // provider -> { keys: {kid: KeyObject}, at }
let injected = null; // tests : async (provider) => { keys: [JWK] }, jamais de réseau

function clientIds(provider) {
  const p = PROVIDERS[provider];
  return p ? String(process.env[p.env] || '').split(',').map((s) => s.trim()).filter(Boolean) : [];
}
function isConfigured(provider) { return clientIds(provider).length > 0; }

function setJwksFetcherForTests(fn) { injected = fn; for (const k of Object.keys(cache)) delete cache[k]; }

async function loadKeys(provider) {
  let body;
  if (injected) body = await injected(provider);
  else {
    const r = await fetch(PROVIDERS[provider].jwks, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error('jwks_http_' + r.status);
    body = await r.json();
  }
  const keys = {};
  for (const jwk of (body && body.keys) || []) {
    if (jwk.kty !== 'RSA' || !jwk.kid) continue;
    try { keys[jwk.kid] = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch (e) { /* clé illisible : ignorée */ }
  }
  cache[provider] = { keys, at: Date.now() };
  return cache[provider];
}
async function keyFor(provider, kid) {
  let c = cache[provider];
  if (!c || Date.now() - c.at > CACHE_MS) c = await loadKeys(provider);
  if (!c.keys[kid] && Date.now() - c.at > REFETCH_MIN_MS) c = await loadKeys(provider); // rotation des clés
  return c.keys[kid] || null;
}

const b64 = (s) => Buffer.from(s, 'base64url');
function fail(code) { const e = new Error(code); e.code = code; return e; }

// Renvoie { sub, email, emailVerified, name } ou lance une erreur (code : non_configure, jeton_invalide, jeton_expire, courriel_non_verifie).
async function verifyIdToken(provider, idToken, nowMs = Date.now()) {
  const ids = clientIds(provider);
  if (!ids.length) throw fail('non_configure');
  if (typeof idToken !== 'string' || idToken.length > 8192) throw fail('jeton_invalide');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw fail('jeton_invalide');
  let header, payload;
  try { header = JSON.parse(b64(parts[0]).toString('utf8')); payload = JSON.parse(b64(parts[1]).toString('utf8')); } catch (e) { throw fail('jeton_invalide'); }
  if (!header || header.alg !== 'RS256' || !header.kid || !payload || typeof payload !== 'object') throw fail('jeton_invalide');
  let key;
  try { key = await keyFor(provider, header.kid); } catch (e) { throw fail('jeton_invalide'); }
  if (!key) throw fail('jeton_invalide');
  const okSig = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, b64(parts[2]));
  if (!okSig) throw fail('jeton_invalide');
  if (!PROVIDERS[provider].issuers.includes(payload.iss)) throw fail('jeton_invalide');
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.some((a) => ids.includes(a))) throw fail('jeton_invalide');
  const now = Math.floor(nowMs / 1000);
  if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_S < now) throw fail('jeton_expire');
  if (typeof payload.nbf === 'number' && payload.nbf - CLOCK_SKEW_S > now) throw fail('jeton_invalide');
  if (typeof payload.sub !== 'string' || !payload.sub) throw fail('jeton_invalide');
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  const name = [payload.given_name, payload.family_name].filter((x) => typeof x === 'string' && x).join(' ') || (typeof payload.name === 'string' ? payload.name : '');
  return { sub: payload.sub, email, emailVerified, name: name.trim(), givenName: payload.given_name || '', familyName: payload.family_name || '' };
}

module.exports = { PROVIDERS, clientIds, isConfigured, verifyIdToken, setJwksFetcherForTests };
