// Connexion par code (10 déc. 2026, Émilien) : un code à 6 chiffres envoyé au courriel prouve l'adresse (création ou connexion).
// Valable 10 min, usage unique, 5 essais au plus, un seul code vivant par adresse ; seule une empreinte salée est gardée ; comparaison en temps constant.
const crypto = require('node:crypto');
const db = require('../db');

const TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const iso = (ms) => new Date(ms).toISOString();
const hash = (salt, email, code) => crypto.createHmac('sha256', salt).update(email + ':' + code).digest('hex');

// Fenêtres glissantes en mémoire (une seule instance) : au plus 5 codes par heure pour une même adresse.
const hits = new Map();
function mailLimited(email, now = Date.now()) {
  const arr = (hits.get(email) || []).filter((t) => now - t < 60 * 60 * 1000);
  arr.push(now);
  hits.set(email, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] >= 60 * 60 * 1000) hits.delete(k);
  return arr.length > 5;
}

function issue(email, now = Date.now()) {
  db.prepare('DELETE FROM email_codes WHERE email = ? OR expiresAt < ?').run(email, iso(now));
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO email_codes (email, salt, codeHash, attempts, createdAt, expiresAt) VALUES (?,?,?,?,?,?)').run(email, salt, hash(salt, email, code), 0, iso(now), iso(now + TTL_MS));
  return code;
}

// Compte un essai raté ; au 5e, le code est détruit.
function fail(email) {
  db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?').run(email);
  db.prepare('DELETE FROM email_codes WHERE email = ? AND attempts >= ?').run(email, MAX_ATTEMPTS);
}

// true si le code est bon (il n'est pas consommé : voir consume). Un mauvais code compte un essai.
function check(email, code, now = Date.now()) {
  const row = db.prepare('SELECT salt, codeHash, attempts, expiresAt FROM email_codes WHERE email = ?').get(email);
  // Même travail avec ou sans code en attente (pas de différence de durée).
  const salt = row ? row.salt : '0'.repeat(32);
  const a = Buffer.from(hash(salt, email, String(code)), 'hex');
  const b = Buffer.from(row ? row.codeHash : '0'.repeat(64), 'hex');
  const same = crypto.timingSafeEqual(a, b);
  if (!row) return false;
  if (row.expiresAt <= iso(now) || row.attempts >= MAX_ATTEMPTS) { db.prepare('DELETE FROM email_codes WHERE email = ?').run(email); return false; }
  if (!same) { fail(email); return false; }
  return true;
}

// Usage unique, atomique : true une seule fois.
function consume(email, now = Date.now()) {
  return Number(db.prepare('DELETE FROM email_codes WHERE email = ? AND expiresAt > ?').run(email, iso(now)).changes) === 1;
}

module.exports = { TTL_MS, MAX_ATTEMPTS, mailLimited, issue, check, fail, consume };
