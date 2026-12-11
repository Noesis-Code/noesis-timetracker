// Apple/Google : même règle que courriel + code, l'identification est suivie du mot de passe (11 déc. 2026).
// Cause constatée : POST /auth/apple pose la session pleine et renvoie hasPassword:true ; le client (bsOAuthDone) n'avait de vue que pour « sans mot de passe » et entrait directement.
// Usage : node test/oauth-mot-de-passe-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-oauthmdp-');
process.env.NODE_ENV = 'test';
const fs = require('fs'), path = require('path'), crypto = require('node:crypto');
const express = require('express');
const db = require('../server/db');
const oauth = require('../server/lib/oauth');
const { makePinRecord } = require('../server/lib/auth');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
oauth.setJwksFetcherForTests(async () => ({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }));
const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(sub, email) {
  const now = Math.floor(Date.now() / 1000), head = b({ alg: 'RS256', kid: 'k1' });
  const body = b({ iss: 'https://appleid.apple.com', aud: 'app.test.apple', iat: now, exp: now + 600, sub, email, email_verified: true });
  return head + '.' + body + '.' + crypto.sign('RSA-SHA256', Buffer.from(head + '.' + body), privateKey).toString('base64url');
}
process.env.APPLE_CLIENT_IDS = 'app.test.apple';
const app = express(); app.set('trust proxy', 1); let ipN = 0; app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
app.use('/api', require('../server/routes/oauth'));
(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, p, body, cookie) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.7.' + Math.floor(++ipN / 200) + '.' + (ipN % 200), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const STRONG = 'Zq7-vitrail-lumen-83';
  const mk = (email, pin) => { const id = crypto.randomUUID(); db.prepare("INSERT INTO users (id,name,lastName,phone,email,color,createdAt,pin,theme,shareProfile,lang,passwordStrong,onboardingStep) VALUES (?,?,?,?,?,?,?,?,'dark',1,'fr',?,NULL)").run(id, 'Emilien', null, '', email, '#9C8CC8', new Date().toISOString(), pin ? makePinRecord(pin) : null, pin ? 1 : 0); db.prepare("INSERT INTO user_oauth (provider, sub, userId, createdAt) VALUES ('apple', ?, ?, ?)").run('sub-' + id, id, new Date().toISOString()); return id; };

  // Algorithme de connexion : Apple prouve la personne, JAMAIS de session avant le mot de passe.
  const ap = (idTok, extra) => call('POST', '/auth/apple', Object.assign({ idToken: idTok, v: 2 }, extra || {}));
  // (1) lié Apple, AVEC mot de passe : état login, aucun cookie
  const withId = mk('avec@exemple.com', STRONG);
  let r = await ap(token('sub-' + withId, 'avec@exemple.com'));
  assert(r.status === 200 && r.json.state === 'login' && !r.json.isNew && !r.cookie && !!r.json.proof && !r.json.user, 'avec mot de passe : état login, preuve remise, AUCUN cookie, aucune donnée de profil');
  const proofW = r.json.proof;
  let me = await call('GET', '/session/me');
  assert(!me.json.userId, 'avec mot de passe : pas de session');
  let u = await call('POST', '/session/login-password', { proof: proofW, password: 'faux-mot-de-passe-1A!' });
  assert(u.status === 401 && !u.cookie, 'avec mot de passe : un mauvais mot de passe est refusé, aucune session');
  u = await call('POST', '/session/login-password', { proof: proofW, password: STRONG });
  assert(u.status === 200 && !!u.cookie && u.json.id === withId, 'avec mot de passe : le bon mot de passe ouvre la session');
  me = await call('GET', '/session/me', null, u.cookie);
  assert(me.json.userId === withId, 'la session ouverte est bien celle du compte');
  u = await call('POST', '/session/login-password', { proof: proofW, password: STRONG });
  assert(u.status === 401 && !u.cookie, 'la preuve est à usage unique');
  const other = mk('autre@exemple.com', 'Aa1-autre-mdp-77x');
  u = await call('POST', '/session/login-password', { proof: 'x.y', password: STRONG });
  assert(u.status === 401, 'preuve forgée : refusée');
  assert(other !== withId, 'comptes distincts');

  // (2) lié Apple, SANS mot de passe : « Bienvenue {nom}. / Choisissez » ; aucune session
  const noId = mk('sans@exemple.com', null);
  r = await ap(token('sub-' + noId, 'sans@exemple.com'));
  assert(r.status === 200 && r.json.state === 'choose' && !r.cookie && !r.json.isNew && r.json.name === 'Emilien', 'sans mot de passe : état choose, aucune session, prénom pour « Bienvenue Emilien. »');

  // (3) compte neuf
  r = await ap(token('sub-neuf', 'neuf@exemple.com'), { name: 'Zoe' });
  assert(r.status === 201 && r.json.isNew === true && r.json.state === 'create' && !r.cookie && r.json.onboardingStep === 'profil', 'compte neuf : état create, aucune session, parcours d\'arrivée (« Créez »)');

  // (4) éligibilité du verrou (verrou.js exécuté)
  {
    const vm = require('vm');
    const els = {}; const stub = (id) => els[id] || (els[id] = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, value: '', classList: { add() {}, remove() {} } });
    const win = { TMT: {}, addEventListener() {} };
    const ctx = { window: win, document: { getElementById: stub, addEventListener() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, sessionStorage: { getItem() { return null; }, removeItem() {} }, setTimeout, Event: function () {}, console };
    ctx.window.window = win; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'verrou.js'), 'utf8'), ctx);
    const L = win.TMT.lock;
    assert(L.eligible({ hasPassword: true, needsPassword: false, onboardingStep: 'profil' }) === true, 'verrou : hasPassword + onboardingStep inachevé = éligible (le verrou passe avant la reprise)');
    assert(L.eligible({ hasPassword: true, needsPassword: false, onboardingStep: null }) === true && L.eligible({ hasPassword: false, needsPassword: true }) === false && L.eligible({ hasPassword: true, needsPassword: true }) === false, 'verrou : éligibilité inchangée pour les autres cas');
    assert(typeof L.engageNow === 'undefined', 'verrou : plus d\'entrée « session déjà ouverte » pour Apple/Google (la session naît du mot de passe)');
  }

  // (5) rattachement Apple par courriel : mot de passe gardé si le courriel a été PROUVÉ par un code, retiré sinon
  const mkMail = (email, proven) => { const id = crypto.randomUUID(); db.prepare("INSERT INTO users (id,name,lastName,phone,email,color,createdAt,pin,theme,shareProfile,lang,passwordStrong,onboardingStep,emailProvenAt) VALUES (?,?,?,?,?,?,?,?,'dark',1,'fr',1,NULL,?)").run(id, 'Lea' + id.slice(0, 4), null, '', email, '#9C8CC8', new Date().toISOString(), makePinRecord(STRONG), proven ? new Date().toISOString() : null); return id; };
  const prId = mkMail('prouve@exemple.com', true), npId = mkMail('nonprouve@exemple.com', false);
  r = await ap(token('sub-pr', 'prouve@exemple.com'));
  assert(r.status === 200 && r.json.id === prId && r.json.state === 'login' && !!db.prepare('SELECT pin FROM users WHERE id = ?').get(prId).pin, 'courriel prouvé : rattachement Apple, mot de passe conservé (état login)');
  r = await ap(token('sub-np', 'nonprouve@exemple.com'));
  assert(r.status === 200 && r.json.id === npId && r.json.state === 'choose' && !db.prepare('SELECT pin FROM users WHERE id = ?').get(npId).pin, 'courriel non prouvé (NULL, comptes existants) : mot de passe retiré (état choose)');

  // (6) ancien client (sans v:2) : message clair, aucun compte créé, aucune session
  r = await call('POST', '/auth/apple', { idToken: token('sub-vieux', 'vieux@exemple.com') });
  assert(r.status === 409 && /Mise à jour requise/.test(r.json.error) && !r.cookie && !db.prepare('SELECT 1 FROM users WHERE email = ?').get('vieux@exemple.com'), 'ancien client : 409 « Mise à jour requise », aucun compte, aucune session');

  // Client : chaque cas a sa vue dans la feuille, aucune entrée directe
  const root = path.join(__dirname, '..', 'public');
  const app_ = fs.readFileSync(path.join(root, 'app.js'), 'utf8'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(/window\.bsOAuthDone = window\.bsEmailDone/.test(app_) && /authPending = \{ proof: p\.proof/.test(app_), 'client : Apple/Google passent par les mêmes vues que le courriel (preuve gardée en attente du mot de passe)');
  assert(/if \(j\.state === 'login'\) \{[^}]*showPass\(j\.name, false\)/.test(html) && /v: 2/.test(html) && !/removeSplash\(\); \/\/ compte neuf/.test(html), 'accueil : jamais d\'entrée directe après Apple/Google (la feuille reste ouverte), protocole v:2');
  srv.close();
  if (failed) { console.log(failed + ' échec(s)'); process.exit(1); }
  console.log('Tout passe.'); process.exit(0);
})();
