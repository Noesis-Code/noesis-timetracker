// Trade 2, lot 2 : jeton courtier (Questrade) PAR utilisateur, chiffré au repos (AES-256-GCM, IV aléatoire de 12 octets).
// Clé : variable d'environnement TRADE2_TOKEN_KEY (>= 16 caractères), jamais en dur. Sans clé, rien n'est stocké (503 côté route).
// Le contexte « trade2:<userId> » est lié au chiffré (AAD) : un chiffré copié vers un autre compte ne se déchiffre plus.
// Le jeton n'est JAMAIS renvoyé, journalisé ni repris dans une erreur. Adapté de trade-tracker/server/lib/brokertoken.js (non modifié).
const crypto = require('node:crypto');
const db = require('../../db');
require('./index'); // crée trade2_broker_tokens

const TOKEN_RE = /^[A-Za-z0-9._~+\/=-]{16,512}$/;
const isValidTokenFormat = (t) => typeof t === 'string' && TOKEN_RE.test(t);
const keyOf = (env = process.env) => {
  const k = env.TRADE2_TOKEN_KEY;
  if (!k || k.length < 16) throw new Error('TRADE2_TOKEN_KEY manquante ou trop courte');
  return crypto.createHash('sha256').update(k).digest();
};
const hasEncryptionKey = (env = process.env) => { try { keyOf(env); return true; } catch (e) { return false; } };
const ctxOf = (userId) => 'trade2:' + userId;

function encrypt(plain, userId, env = process.env) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyOf(env), iv);
  c.setAAD(Buffer.from('t2|' + ctxOf(userId)));
  const data = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return 'v1.' + [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}
function decrypt(enc, userId, env = process.env) {
  const parts = String(enc).split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('format chiffré invalide');
  const [iv, tag, data] = parts.slice(1).map((x) => Buffer.from(x, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', keyOf(env), iv);
  d.setAAD(Buffer.from('t2|' + ctxOf(userId)));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}

// Un seul jeton par utilisateur : le nouveau remplace l'ancien et lève l'indicateur « à renouveler ».
function save(userId, plain, env = process.env, now = Date.now()) {
  db.prepare(`INSERT INTO trade2_broker_tokens (userId, tokenEnc, needsRenew, updatedAt) VALUES (?, ?, 0, ?)
    ON CONFLICT(userId) DO UPDATE SET tokenEnc = excluded.tokenEnc, needsRenew = 0, updatedAt = excluded.updatedAt`)
    .run(userId, encrypt(plain, userId, env), new Date(now).toISOString());
}
function get(userId, env = process.env) {
  const r = db.prepare('SELECT tokenEnc FROM trade2_broker_tokens WHERE userId = ?').get(userId);
  return r ? decrypt(r.tokenEnc, userId, env) : null;
}
const has = (userId) => !!db.prepare('SELECT 1 FROM trade2_broker_tokens WHERE userId = ?').get(userId);
const needsRenew = (userId) => !!db.prepare('SELECT 1 FROM trade2_broker_tokens WHERE userId = ? AND needsRenew = 1').get(userId);
const markRenew = (userId) => { db.prepare('UPDATE trade2_broker_tokens SET needsRenew = 1 WHERE userId = ?').run(userId); };
const remove = (userId) => Number(db.prepare('DELETE FROM trade2_broker_tokens WHERE userId = ?').run(userId).changes) > 0;

// Questrade : le jeton de renouvellement est à usage unique ; le nouveau remplace l'ancien (atomique) seulement si l'utilisateur n'en a pas collé un autre entre-temps.
function rotate(userId, oldPlain, newPlain, env = process.env, now = Date.now()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const swap = get(userId, env) === oldPlain;
    if (swap) save(userId, newPlain, env, now);
    db.exec('COMMIT');
    return swap;
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}

module.exports = { isValidTokenFormat, hasEncryptionKey, encrypt, decrypt, save, get, has, needsRenew, markRenew, remove, rotate };
