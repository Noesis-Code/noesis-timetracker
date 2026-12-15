// Codes par texto (11 déc. 2026, Émilien) : vérifier un numéro de téléphone et refaire un mot de passe oublié.
// Fournisseur : Twilio Verify (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID ; aucune valeur dans le dépôt).
// Sans ces variables : en test seulement (NOESIS_SMS_TEST=1 ou NODE_ENV=test) le code est généré ici et gardé dans une boîte de test ;
// ailleurs (staging, production) l'envoi échoue proprement (« Service indisponible. ») et aucun code n'est jamais montré au client.
// Limites : 5 envois par heure et par numéro, 20 par heure et par IP ; un code vaut 10 min, 5 essais, usage unique, comparaison à temps constant.
const crypto = require('node:crypto');
const db = require('../db');

const TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const PER_PHONE = 5;
const PER_IP = 20;
const PER_ACCOUNT_DAY = 10; // en plus des 5 par heure et par compte (contre l'envoi massif de textos)
const HOUR = 60 * 60 * 1000;
const PURPOSES = ['verify', 'reset']; // verify : vérification d'un numéro ; reset : mot de passe oublié
const iso = (ms) => new Date(ms).toISOString();

class SmsError extends Error { constructor(status, message) { super(message); this.status = status; } }
const UNAVAILABLE = 'Service indisponible.';

const testMode = () => process.env.NOESIS_SMS_TEST === '1' || process.env.NODE_ENV === 'test';
// Staging seulement (jamais en production) : un code fixe de 6 chiffres, posé par Émilien dans la variable STAGING_SMS_CODE de Railway (jamais dans le dépôt), remplace l'envoi réel pour tester l'arrivée tant que Twilio refuse.
const stagingCode = () => (process.env.RAILWAY_ENVIRONMENT_NAME === 'staging' && /^[0-9]{6}$/.test(String(process.env.STAGING_SMS_CODE || ''))) ? String(process.env.STAGING_SMS_CODE) : '';
const configured = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_VERIFY_SERVICE_SID);

// Fenêtres glissantes en mémoire (une seule instance).
const hits = new Map();
function slide(key, max, windowMs, now = Date.now()) {
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] >= windowMs) hits.delete(k);
  return arr.length > max;
}

const keyOf = (purpose, phone) => purpose + ':' + phone;
const hash = (salt, key, code) => crypto.createHmac('sha256', salt).update(key + ':' + code).digest('hex');

// Boîte de test (jamais alimentée hors test) : dernier code par numéro.
const outbox = new Map();
function testLastCode(phone) { return testMode() ? (outbox.get(phone) || null) : null; }

async function twilio(path, params) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const r = await fetch('https://verify.twilio.com/v2/Services/' + encodeURIComponent(process.env.TWILIO_VERIFY_SERVICE_SID) + path, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(sid + ':' + process.env.TWILIO_AUTH_TOKEN).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, json: j };
}

// Même contrôle pour un envoi réel et pour un envoi « à blanc » (numéro qui ne correspond pas au compte) : la réponse ne doit rien divulguer.
// account : identifiant du compte pour lequel le code est demandé (5 par heure et par compte en plus du numéro et de l'IP).
function throttle(phone, ip, account, now = Date.now()) {
  if (!testMode() && !stagingCode() && !configured()) throw new SmsError(503, UNAVAILABLE);
  const ipLim = slide('i:' + (ip || 'inconnu'), PER_IP, HOUR, now), phoneLim = slide('p:' + phone, PER_PHONE, HOUR, now), accLim = account ? (slide('a:' + account, PER_PHONE, HOUR, now) | slide('ad:' + account, PER_ACCOUNT_DAY, 24 * HOUR, now)) : false;
  if (ipLim || phoneLim || accLim) throw new SmsError(429, 'Trop de codes demandés, réessayez plus tard.');
}
// Envoi « à blanc » : mêmes limites, même délai approximatif, aucun texto.
async function sendBlank(phone, ip, account, now = Date.now()) {
  throttle(phone, ip, account, now);
  if (!testMode()) await new Promise((r) => setTimeout(r, 300 + crypto.randomInt(0, 601)));
}

// Envoie un code à un numéro déjà au format international. Lève SmsError (429 limite, 503 indisponible).
async function send(phone, purpose, ip, now = Date.now(), account = '') {
  if (!PURPOSES.includes(purpose) || !/^\+[1-9]\d{7,14}$/.test(phone)) throw new SmsError(400, 'Indiquez un numéro de téléphone valide.');
  throttle(phone, ip, account, now);
  const key = keyOf(purpose, phone);
  let salt = '', codeHash = '', code = '';
  if (testMode() || stagingCode()) {
    code = stagingCode() || String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    salt = crypto.randomBytes(16).toString('hex'); codeHash = hash(salt, key, code);
  } else {
    let r;
    try { r = await twilio('/Verifications', { To: phone, Channel: 'sms', Locale: 'fr' }); } catch (e) { r = { ok: false }; }
    if (!r.ok) { console.error('[sms] envoi refusé par le fournisseur (statut ' + (r.status || 'réseau') + (r.json && r.json.code ? ', code Twilio ' + r.json.code : '') + (r.json && r.json.message ? ' : ' + String(r.json.message).replace(/\+?\d[\d\s().-]{6,}\d/g, '[numéro]').slice(0, 160) : '') + ')'); throw new SmsError(503, UNAVAILABLE); } // jamais le numéro ni le code dans les journaux
  }
  // Un seul code vivant par (usage, numéro) ; le nouveau remet les essais à zéro.
  db.prepare('DELETE FROM sms_codes WHERE expiresAt < ?').run(iso(now));
  db.prepare('INSERT OR REPLACE INTO sms_codes (key, salt, codeHash, attempts, createdAt, expiresAt) VALUES (?,?,?,?,?,?)').run(key, salt, codeHash, 0, iso(now), iso(now + TTL_MS));
  if (testMode() && !stagingCode()) {
    outbox.set(phone, code);
    if (process.env.NODE_ENV !== 'test') console.log('[sms test] code pour ' + phone + ' : ' + code);
  }
}

// true si le code est bon (et il est consommé : usage unique). Chaque vérification compte comme un essai, bon ou faux.
async function verify(phone, purpose, code, now = Date.now()) {
  if (!PURPOSES.includes(purpose) || !/^\+[1-9]\d{7,14}$/.test(phone) || !/^[0-9]{6}$/.test(String(code || ''))) return false;
  const key = keyOf(purpose, phone);
  const row = db.prepare('SELECT salt, codeHash, attempts, expiresAt FROM sms_codes WHERE key = ?').get(key);
  if (!row) return false;
  if (row.expiresAt <= iso(now) || row.attempts >= MAX_ATTEMPTS) { db.prepare('DELETE FROM sms_codes WHERE key = ?').run(key); return false; }
  db.prepare('UPDATE sms_codes SET attempts = attempts + 1 WHERE key = ?').run(key);
  let good;
  if (testMode() || stagingCode()) {
    const a = Buffer.from(hash(row.salt, key, String(code)), 'hex'), b = Buffer.from(row.codeHash, 'hex');
    good = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else {
    let r;
    try { r = await twilio('/VerificationCheck', { To: phone, Code: String(code) }); } catch (e) { r = { ok: false, json: {} }; }
    good = !!(r.ok && r.json && r.json.status === 'approved');
  }
  if (!good) { if (row.attempts + 1 >= MAX_ATTEMPTS) db.prepare('DELETE FROM sms_codes WHERE key = ?').run(key); return false; }
  return Number(db.prepare('DELETE FROM sms_codes WHERE key = ? AND expiresAt > ?').run(key, iso(now)).changes) === 1; // usage unique, atomique
}

module.exports = { sendBlank, TTL_MS, MAX_ATTEMPTS, PER_PHONE, PER_IP, PER_ACCOUNT_DAY, SmsError, UNAVAILABLE, testMode, configured, send, verify, testLastCode, stagingCodeActive: () => !!stagingCode() };
