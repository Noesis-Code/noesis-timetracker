// Aide commune aux tests fonctionnels HTTP (test/fonctionnel-*.js) : serveur réel sur données temporaires, sans réseau externe.
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function makeCounter() {
  const c = { failed: 0, passed: 0 };
  c.assert = (cond, label) => { if (cond) { c.passed++; console.log('  ok  ' + label); } else { c.failed++; console.log('  FAIL ' + label); } };
  return c;
}

const MAIL_DIRS = new Map();
async function startServer(extraEnv) { // extraEnv (optionnel) : variables ajoutées à celles du serveur de test
  const dir = require('./lib/tmpdir').mkTmp('tmt-fonc-');
  const port = require('./lib/freeport')();
  const env = Object.assign({}, process.env, {
    NOESIS_DATA_DIR: dir, PORT: String(port), NOESIS_HOST: '127.0.0.1',
    ANTHROPIC_API_KEY: '', RAILWAY_ENVIRONMENT_NAME: '', NODE_ENV: 'test', NOESIS_BACKDATE_LIMIT_OFF: '1',
    NOESIS_MAIL_DIR: process.env.NOESIS_MAIL_DIR || path.join(dir, 'mail'), // les courriels (codes de connexion) sont écrits ici au lieu d'être envoyés
  }, extraEnv || {});
  const mailDir = process.env.NOESIS_MAIL_DIR || path.join(dir, 'mail');
  fs.mkdirSync(mailDir, { recursive: true });
  const child = spawn('node', [path.join(__dirname, '..', 'server', 'index.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/api/session/me'); if (r.status) break; } catch (e) { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) { child.kill(); throw new Error('serveur non démarré : ' + out); }
  }
  const stop = () => { child.kill(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignoré */ } };
  MAIL_DIRS.set(base, mailDir);
  return { base, dir, stop, child };
}

// Client HTTP avec témoin de session (cookie) conservé.
function client(base, tz) {
  let cookie = '';
  async function call(method, url, body) {
    const headers = { 'Content-Type': 'application/json', 'X-Client-Tz': tz || 'America/Toronto' };
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
    let json = null, raw = '';
    try { raw = Buffer.from(await res.arrayBuffer()).toString('utf8'); json = JSON.parse(raw); } catch (e) { /* corps non JSON : `text` le garde (exports CSV, pages) */ }
    return { status: res.status, body: json, text: raw, headers: res.headers };
  }
  // Connexion par code (10 déc. 2026) : demande le code, le lit dans le dossier des courriels de test, puis le soumet (avec le mot de passe si le compte en a un).
  async function codeLogin(email, password) {
    await call('POST', '/api/email-code', { email });
    const dir = MAIL_DIRS.get(base);
    const mails = fs.readdirSync(dir).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'))).filter((m) => m.to === String(email).toLowerCase());
    const code = mails.length ? (mails[mails.length - 1].text.match(/[0-9]{6}/) || [])[0] : '';
    const v = await call('POST', '/api/email-verify', { email, code, lang: 'fr', v: 2 });
    if (v.status !== 200 || !v.body || v.body.state !== 'login') return v; // compte neuf ou sans mot de passe : preuve seulement, aucune session
    if (password === undefined) return { status: 200, body: Object.assign({ needsPassword: true }, v.body), headers: v.headers };
    return call('POST', '/api/session/login-password', { proof: v.body.proof, password });
  }
  // Compte neuf ou sans mot de passe (client actuel) : code -> preuve -> premier mot de passe avec consentement = session.
  async function codeCreate(email, password) {
    const v = await codeLogin(email);
    if (!v.body || !v.body.proof) return v;
    const r = await call('POST', '/api/profile/' + v.body.id + '/set-pin', { pin: password, termsAccepted: true, proof: v.body.proof });
    return { status: v.status, body: Object.assign({ isNew: v.body.isNew }, r.body), headers: r.headers, setPinStatus: r.status };
  }
  // Création de profil (POST /api/profile) : le courriel doit être prouvé par un code. Sauf si le test fournit lui-même emailCode (même vide, pour tester le refus), on le demande et on le lit ici.
  async function proveEmail(email) {
    await call('POST', '/api/email-code', { email });
    const mails = fs.readdirSync(MAIL_DIRS.get(base)).sort().map((n) => JSON.parse(fs.readFileSync(path.join(MAIL_DIRS.get(base), n), 'utf8'))).filter((m) => m.to === String(email).trim().toLowerCase());
    return mails.length ? (mails[mails.length - 1].text.match(/[0-9]{6}/) || [])[0] : '';
  }
  async function post(u, b) {
    b = b || {};
    if (u === '/api/profile' && !('emailCode' in b) && b.email) b = Object.assign({}, b, { emailCode: await proveEmail(b.email) });
    return call('POST', u, b);
  }
  return { codeLogin, codeCreate, proveEmail, setTz: (z) => { tz = z; }, get: (u) => call('GET', u), post, put: (u, b) => call('PUT', u, b || {}), patch: (u, b) => call('PATCH', u, b || {}), del: (u, b) => call('DELETE', u, b) };
}

// Crée un profil (connecte le client) puis une activité personnelle.
async function newUser(base, tag, tz, extra) {
  const c = client(base, tz);
  const r = await c.post('/api/profile', {
    name: 'Test' + tag, lastName: 'Fonc' + tag, phone: '5145550100', email: `t${tag}@exemple.test`, pin: 'Xk9#Longue-2026!', termsAccepted: true, ...(extra || {}),
  });
  if (r.status !== 201) throw new Error('création de profil échouée : ' + JSON.stringify(r.body));
  const a = await c.post('/api/activities', { name: 'Activité ' + tag });
  if (a.status !== 201) throw new Error("création d'activité échouée : " + JSON.stringify(a.body));
  return { c, id: r.body.id, activityId: a.body.id };
}

module.exports = { startServer, client, makeCounter, newUser };
