// Preuve d'identification (11 déc. 2026, algorithme de connexion) : remise par Apple, Google ou le code courriel,
// elle prouve QUI se présente mais n'ouvre AUCUNE session. Seul un mot de passe (vérifié par checkPin), ou le choix du premier mot de passe, l'échange contre la session.
// Jeton signé (HMAC, même secret que la session), lié à UN compte, valable 10 min, à usage unique (consume) ; il ne donne accès à aucune route de données.
const crypto = require('node:crypto');
const { getSecret } = require('./session');

const TTL_MS = 10 * 60 * 1000;
const used = new Map(); // jti -> exp (une seule instance)

// kind : 'proof' (identification) ou 'smsreset' (code reçu par texto vérifié, autorise UN nouveau mot de passe) ; les deux jetons ne s'échangent jamais.
function sign(b64, kind) { return crypto.createHmac('sha256', getSecret()).update((kind || 'proof') + ':' + b64).digest('base64url'); }

function issue(userId, now = Date.now(), kind = 'proof') {
  const b64 = Buffer.from(JSON.stringify({ u: userId, e: now + TTL_MS, j: crypto.randomBytes(12).toString('hex') })).toString('base64url');
  return b64 + '.' + sign(b64, kind);
}

// Renvoie { userId, jti } ou null (forme, signature, expiration, déjà utilisée).
function read(token, now = Date.now(), kind = 'proof') {
  if (typeof token !== 'string' || token.length > 400) return null;
  const i = token.lastIndexOf('.');
  if (i < 1) return null;
  const b64 = token.slice(0, i), a = Buffer.from(token.slice(i + 1)), b = Buffer.from(sign(b64, kind));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let p; try { p = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!p || typeof p.u !== 'string' || typeof p.j !== 'string' || !(p.e > now) || used.has(p.j)) return null;
  return { userId: p.u, jti: p.j, exp: p.e };
}

// userId attendu : le jeton doit être celui de CE compte.
function valid(token, userId) { const r = read(token); return !!r && r.userId === userId; }

function consume(token, now = Date.now(), kind = 'proof') {
  const r = read(token, now, kind);
  if (!r) return false;
  used.set(r.jti, r.exp);
  if (used.size > 2000) for (const [k, e] of used) if (e <= now) used.delete(k);
  return true;
}

module.exports = { TTL_MS, issue, read, valid, consume };
