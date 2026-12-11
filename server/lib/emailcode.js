// Connexion par code (10 déc. 2026, Émilien) : un code à 6 chiffres envoyé au courriel prouve l'adresse (création, connexion ou revérification).
// Valable 10 min, usage unique, un seul code vivant par (adresse, usage) ; seule une empreinte salée est gardée ; comparaison en temps constant.
// Usages cloisonnés : 'login' (connexion/création) et 'reauth' (export, suppression) ne se remplacent jamais.
// Essais : 5 faux codes au plus par source (IP) et par code, sans toucher au code en cours (un tiers ne peut pas le détruire) ;
// plafond global de 25 faux codes, au-delà le code est détruit (contre une attaque répartie sur beaucoup d'adresses IP).
const crypto = require('node:crypto');
const db = require('../db');

const TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;          // par source
const MAX_GLOBAL = 25;           // toutes sources confondues
const PURPOSES = ['login', 'reauth', 'reset'];
const iso = (ms) => new Date(ms).toISOString();
const hash = (salt, email, purpose, code) => crypto.createHmac('sha256', salt).update(email + ':' + purpose + ':' + code).digest('hex');
const okPurpose = (p) => (PURPOSES.includes(p) ? p : 'login');

// Fenêtres glissantes en mémoire (une seule instance).
const hits = new Map();
function slide(key, max, windowMs, now = Date.now()) {
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] >= windowMs) hits.delete(k);
  return arr.length > max;
}
// Au plus 5 codes par heure pour une même adresse ; au plus 30 demandes par quart d'heure pour une même IP.
const mailLimited = (email, purpose = 'login') => slide('m:' + purpose + ':' + email, 5, 60 * 60 * 1000);
const ipLimited = (ip) => slide('i:' + ip, 30, 15 * 60 * 1000);

// Faux codes d'une même source pour un même code : au-delà de 5, cette source est refusée (le code, lui, reste valable).
const fails = new Map();
const failKey = (email, purpose, ip) => purpose + ':' + email + ':' + ip;
function sourceBlocked(email, purpose, ip, now = Date.now()) {
  const e = fails.get(failKey(email, purpose, ip));
  return !!e && e.until > now && e.n >= MAX_ATTEMPTS;
}
function sourceFail(email, purpose, ip, now = Date.now()) {
  const k = failKey(email, purpose, ip);
  let e = fails.get(k);
  if (!e || e.until <= now) e = { n: 0, until: now + TTL_MS };
  e.n += 1; fails.set(k, e);
  if (fails.size > 5000) for (const [kk, v] of fails) if (v.until <= now) fails.delete(kk);
}

function issue(email, purpose = 'login', now = Date.now()) {
  purpose = okPurpose(purpose);
  db.prepare('DELETE FROM email_codes WHERE (email = ? AND purpose = ?) OR expiresAt < ?').run(email, purpose, iso(now));
  for (const k of [...fails.keys()]) if (k.startsWith(purpose + ':' + email + ':')) fails.delete(k); // nouveau code = compteurs remis à zéro
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO email_codes (email, purpose, salt, codeHash, attempts, createdAt, expiresAt) VALUES (?,?,?,?,?,?,?)').run(email, purpose, salt, hash(salt, email, purpose, code), 0, iso(now), iso(now + TTL_MS));
  return code;
}

// Compte un faux code (global) ; au plafond global, le code est détruit.
function fail(email, purpose = 'login') {
  db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ? AND purpose = ?').run(email, okPurpose(purpose));
  db.prepare('DELETE FROM email_codes WHERE email = ? AND purpose = ? AND attempts >= ?').run(email, okPurpose(purpose), MAX_GLOBAL);
}

// true si le code est bon (il n'est pas consommé : voir consume). Un faux code compte pour sa source (ip) et au global.
function check(email, code, purpose = 'login', ip = '', now = Date.now()) {
  purpose = okPurpose(purpose);
  if (sourceBlocked(email, purpose, ip, now)) return false;
  const row = db.prepare('SELECT salt, codeHash, expiresAt FROM email_codes WHERE email = ? AND purpose = ?').get(email, purpose);
  // Même travail avec ou sans code en attente (pas de différence de durée).
  const salt = row ? row.salt : '0'.repeat(32);
  const a = Buffer.from(hash(salt, email, purpose, String(code)), 'hex');
  const b = Buffer.from(row ? row.codeHash : '0'.repeat(64), 'hex');
  const same = crypto.timingSafeEqual(a, b);
  if (!row) return false;
  if (row.expiresAt <= iso(now)) { db.prepare('DELETE FROM email_codes WHERE email = ? AND purpose = ?').run(email, purpose); return false; }
  if (!same) { sourceFail(email, purpose, ip, now); fail(email, purpose); return false; }
  return true;
}

// Usage unique, atomique : true une seule fois.
function consume(email, purpose = 'login', now = Date.now()) {
  return Number(db.prepare('DELETE FROM email_codes WHERE email = ? AND purpose = ? AND expiresAt > ?').run(email, okPurpose(purpose), iso(now)).changes) === 1;
}

module.exports = { TTL_MS, MAX_ATTEMPTS, MAX_GLOBAL, mailLimited, ipLimited, issue, check, fail, consume };
