// Registre des fournisseurs de la couche « connexions » (24 déc. 2026). Un fournisseur = un objet de configuration :
//   { id, label, type, scopes, reads, neverDoes, authorizeUrl({state, challenge, redirectUri}), exchange({code, verifier, redirectUri}),
//     refresh({refreshToken}), revoke({accessToken, refreshToken}), sync({userId, accessToken}), purge(userId) }
// exchange/refresh renvoient { accessToken, refreshToken, expiresIn, accountLabel?, scopes? } ou lèvent ProviderError(code).
// Aucun fournisseur réel n'est branché à ce stade (lot 2 : après les décisions d'Émilien). Le fournisseur FICTIF ne sert qu'aux tests
// et au staging (CONNEXIONS_FAKE=1) : il n'appelle aucun service extérieur.
const crypto = require('crypto');

class ProviderError extends Error {
  constructor(code, message) { super(message || code); this.code = code; } // TOKEN_REFUSED | RATE_LIMITED | PROVIDER_DOWN
}

const hosted = () => !!process.env.RAILWAY_ENVIRONMENT_NAME;
function fakeEnabled() {
  if (process.env.NODE_ENV === 'test') return true;
  return process.env.CONNEXIONS_FAKE === '1' && (!hosted() || process.env.RAILWAY_ENVIRONMENT_NAME === 'staging');
}

// --- Fournisseur fictif ---
const knobs = { lastChallenge: null, used: new Set(), counter: 1, syncError: null, revokeFails: false, revokeCalls: [], data: new Map() };
const fake = {
  id: 'fake', label: 'Test fictif', type: 'test', scopes: ['lecture'],
  reads: 'des données fictives de test', neverDoes: 'Rien ne sera jamais modifié.', // texte du consentement : ce qui est lu, ce qui ne sera jamais fait (chaque fournisseur écrit le sien)
  authorizeUrl({ state, challenge, redirectUri }) {
    knobs.lastChallenge = challenge;
    return 'https://fake.invalid/authorize?' + new URLSearchParams({ client_id: 'fake', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state, redirect_uri: redirectUri, scope: 'lecture' });
  },
  async exchange({ code, verifier }) {
    if (crypto.createHash('sha256').update(String(verifier)).digest('base64url') !== knobs.lastChallenge) throw new ProviderError('TOKEN_REFUSED', 'PKCE');
    if (code === 'ok-code') return { accessToken: 'AT-1', refreshToken: 'RT-1', expiresIn: 300, accountLabel: 'Compte fictif', scopes: ['lecture'] };
    if (code === 'short-code') return { accessToken: 'AT-S', refreshToken: 'RT-S', expiresIn: 30, accountLabel: 'Compte fictif', scopes: ['lecture'] };
    throw new ProviderError('TOKEN_REFUSED', 'code refusé');
  },
  async refresh({ refreshToken }) {
    if (knobs.used.has(refreshToken) || !/^RT-/.test(refreshToken)) throw new ProviderError('TOKEN_REFUSED', 'jeton déjà utilisé');
    knobs.used.add(refreshToken);
    knobs.counter += 1;
    return { accessToken: 'AT-' + knobs.counter, refreshToken: 'RT-' + knobs.counter, expiresIn: 300 };
  },
  async revoke(tokens) { knobs.revokeCalls.push(Object.keys(tokens).sort().join(',')); if (knobs.revokeFails) throw new ProviderError('PROVIDER_DOWN'); },
  async sync({ userId, accessToken }) {
    if (knobs.syncError) throw new ProviderError(knobs.syncError);
    if (!/^AT-/.test(accessToken)) throw new ProviderError('TOKEN_REFUSED');
    knobs.data.set(userId, 3);
    return { items: 3 };
  },
  purge(userId) { const n = knobs.data.get(userId) || 0; knobs.data.delete(userId); return n; },
};

function all() { return fakeEnabled() ? [fake] : []; }
function get(id) { return all().find((p) => p.id === id) || null; }
module.exports = { ProviderError, all, get, _knobs: knobs };
