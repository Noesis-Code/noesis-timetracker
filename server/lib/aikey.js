// Clé API personnelle de l'utilisateur (« Noèsis utilise mon IA », 14 déc. 2026, décision d'Émilien).
// Stockée chiffrée au repos (AES-256-GCM), jamais renvoyée au client (fournisseur + 4 derniers caractères seulement).
// Pour un compte qui en a une, aibudget.fetchAnthropic appelle l'API avec SA clé, aux frais de l'utilisateur, sans budget ni plafond Noèsis.
// Clé maîtresse : AI_KEY_SECRET (ou DRIVE_TOKEN_KEY déjà présente), 64 hex ou 32 caractères et plus. Sans elle : repli de développement
// seulement hors serveur hébergé (aucun RAILWAY_ENVIRONMENT_NAME) ou en test ; sur un serveur hébergé, l'enregistrement est refusé (503).
const crypto = require('crypto');
const db = require('../db');

const PROVIDERS = ['anthropic', 'openai', 'google']; // un seul fournisseur actif par compte (enregistrer remplace) ; un de plus = une entrée ici + aiproviders.js
db.exec(`
CREATE TABLE IF NOT EXISTS ai_user_keys (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  blob TEXT NOT NULL,
  last4 TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
`);

function httpError(status, message) { return Object.assign(new Error(message), { statusCode: status }); }
function masterKey() {
  const k = String(process.env.AI_KEY_SECRET || process.env.DRIVE_TOKEN_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(k)) return Buffer.from(k, 'hex');
  if (k.length >= 32) return crypto.createHash('sha256').update(k, 'utf8').digest();
  if (!process.env.RAILWAY_ENVIRONMENT_NAME || process.env.NODE_ENV === 'test') return crypto.createHash('sha256').update('noesis-dev-ai-key-only', 'utf8').digest();
  return null;
}
function encrypt(plain, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return 'v1.' + [iv, c.getAuthTag(), ct].map((b) => b.toString('base64url')).join('.');
}
function decrypt(blob, key) {
  const p = String(blob).split('.');
  if (p[0] !== 'v1' || p.length !== 4) throw new Error('clé illisible');
  const [iv, tag, ct] = p.slice(1).map((s) => Buffer.from(s, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
}

// Clé en clair d'un compte, ou null (usage interne serveur seulement : ne jamais l'envoyer au client ni la journaliser).
function getKey(userId) {
  if (!userId) return null;
  const row = db.prepare('SELECT provider, blob FROM ai_user_keys WHERE userId = ?').get(String(userId));
  const mk = masterKey();
  if (!row || !mk) return null;
  try { return { provider: row.provider, key: decrypt(row.blob, mk) }; } catch (e) { return null; }
}
function status(userId) {
  const row = db.prepare('SELECT provider, last4 FROM ai_user_keys WHERE userId = ?').get(String(userId));
  return row ? { configured: true, provider: row.provider, last4: row.last4 } : { configured: false };
}
function remove(userId) { return db.prepare('DELETE FROM ai_user_keys WHERE userId = ?').run(String(userId)).changes > 0; }

// Validation par un appel minimal (1 jeton de sortie, modèle léger) avec la clé proposée.
async function validate(provider, key) {
  if (provider === 'openai' || provider === 'google') { // liste des modèles : aucun nom de modèle, aucun jeton consommé
    let r;
    try { r = await require('./aiproviders').validateKey(provider, key); } catch (e) { throw httpError(502, 'Impossible de vérifier la clé pour le moment. Réessayez.'); }
    if (r.invalid) throw httpError(400, "Cette clé n'est pas valide. Vérifiez-la chez votre fournisseur.");
    if (!r.ok && r.status !== 429) throw httpError(400, "Cette clé n'a pas pu être vérifiée (réponse du fournisseur : " + r.status + ').');
    return true;
  }
  if (provider !== 'anthropic') throw httpError(400, 'Fournisseur non pris en charge.');
  const ab = require('./aibudget');
  let res;
  try {
    res = await ab.fetchAnthropic('cle-api-validation', undefined, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: require('./aimodels').FAST, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }),
    }, null, { apiKey: key });
  } catch (e) { throw httpError(502, 'Impossible de vérifier la clé pour le moment. Réessayez.'); }
  if (res.status === 401 || res.status === 403) throw httpError(400, "Cette clé n'est pas valide. Vérifiez-la chez votre fournisseur.");
  if (!res.ok && res.status !== 429) throw httpError(400, "Cette clé n'a pas pu être vérifiée (réponse du fournisseur : " + res.status + ').');
  return true;
}
async function save(userId, provider, rawKey) {
  provider = String(provider || 'anthropic').toLowerCase();
  if (!PROVIDERS.includes(provider)) throw httpError(400, 'Fournisseur non pris en charge.');
  const key = String(rawKey || '').trim();
  if (key.length < 20 || key.length > 300 || /\s/.test(key)) throw httpError(400, "Cette clé n'a pas le bon format.");
  const mk = masterKey();
  if (!mk) throw httpError(503, "L'enregistrement de clé n'est pas disponible sur ce serveur.");
  await validate(provider, key);
  db.prepare(`INSERT INTO ai_user_keys (userId, provider, blob, last4, createdAt) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(userId) DO UPDATE SET provider = excluded.provider, blob = excluded.blob, last4 = excluded.last4, createdAt = excluded.createdAt`)
    .run(String(userId), provider, encrypt(key, mk), key.slice(-4), new Date().toISOString());
  return status(userId);
}

// Limite de débit : 8 enregistrements par heure et par compte (chacun coûte un appel de validation chez le fournisseur).
const hits = new Map();
function limited(userId, now = Date.now()) {
  const arr = (hits.get(userId) || []).filter((t) => now - t < 3600000); arr.push(now); hits.set(userId, arr);
  return arr.length > 8;
}

module.exports = { getKey, status, save, remove, limited, encrypt, decrypt, masterKey, PROVIDERS };
