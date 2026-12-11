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

  // (1) lié Apple, onboarding terminé, AVEC mot de passe : le serveur pose la session pleine ; le client doit donc exiger le mot de passe lui-même
  const withId = mk('avec@exemple.com', STRONG);
  let r = await call('POST', '/auth/apple', { idToken: token('sub-' + withId, 'avec@exemple.com') });
  assert(r.status === 200 && r.json.user.hasPassword === true && r.json.user.needsPassword === false && !r.json.isNew && !r.json.user.onboardingStep && !!r.cookie, 'avec mot de passe : réponse hasPassword:true + session posée (cause : le client n\'avait pas de vue pour ce cas et entrait)');
  const me = await call('GET', '/session/me', null, r.cookie);
  assert(me.json.userId === withId, 'avec mot de passe : session pleine dès le retour OAuth (le serveur ne l\'impose pas : le verrou client la précède)');
  let u = await call('POST', '/session/unlock', { password: 'faux-mot-de-passe-1A!' }, r.cookie);
  assert(u.status === 401, 'avec mot de passe : un mauvais mot de passe est refusé par /session/unlock');
  u = await call('POST', '/session/unlock', { password: STRONG }, r.cookie);
  assert(u.status === 200, 'avec mot de passe : le bon mot de passe déverrouille');

  // (2) lié Apple, onboarding terminé, SANS mot de passe
  const noId = mk('sans@exemple.com', null);
  r = await call('POST', '/auth/apple', { idToken: token('sub-' + noId, 'sans@exemple.com') });
  assert(r.status === 200 && r.json.user.hasPassword === false && r.json.user.needsPassword === true && !r.json.isNew && !r.json.user.onboardingStep && r.json.user.name === 'Emilien', 'sans mot de passe : needsPassword:true, compte reconnu avec son prénom (« Bienvenue Emilien. » + « Choisissez »)');

  // (3) compte neuf
  r = await call('POST', '/auth/apple', { idToken: token('sub-neuf', 'neuf@exemple.com'), name: 'Zoe' });
  assert(r.status === 201 && r.json.isNew === true && r.json.user.hasPassword === false && r.json.user.needsPassword === true && !!r.json.user.onboardingStep, 'compte neuf : isNew, aucun mot de passe, parcours d\'arrivée (« Créez »)');


  // (4) VRAI test d'éligibilité du verrou : verrou.js exécuté (vm), profil hasPassword + onboardingStep
  {
    const vm = require('vm');
    const els = {}; const stub = (id) => els[id] || (els[id] = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, value: '', classList: { add() {}, remove() {} } });
    const win = { TMT: {}, addEventListener() {}, bsLockNow: () => true };
    const ctx = { window: win, document: { getElementById: stub, addEventListener() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, sessionStorage: { getItem() { return null; }, removeItem() {} }, setTimeout, Event: function () {}, console };
    ctx.window.window = win; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'verrou.js'), 'utf8'), ctx);
    const L = win.TMT.lock;
    assert(L.eligible({ hasPassword: true, needsPassword: false, onboardingStep: 'profil' }) === true, 'verrou : hasPassword + onboardingStep inachevé = éligible (le verrou passe avant la reprise)');
    assert(L.eligible({ hasPassword: true, needsPassword: false, onboardingStep: null }) === true && L.eligible({ hasPassword: false, needsPassword: true }) === false && L.eligible({ hasPassword: true, needsPassword: true }) === false, 'verrou : éligibilité inchangée pour les autres cas (sans mot de passe : jamais de verrou)');
    let called = 0; assert(L.engageNow({ name: 'Emilien', email: 'e@x.com' }, () => { called++; }) === true && els.app.attrs.inert === '' && called === 0, 'engageNow : #app reçoit inert, la suite ne démarre pas');
  }
  const fnb = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert(fnb.includes("hasPassword === true) { if (typeof onbExit === 'function') onbExit();"), 'bsOAuthDone : si le verrou ne s ouvre pas, déconnexion locale (onbExit), jamais d entrée (fail-closed)');

  // (5) rattachement Apple par courriel : mot de passe gardé si le courriel a été PROUVÉ par un code, retiré sinon
  const mkMail = (email, proven) => { const id = crypto.randomUUID(); db.prepare("INSERT INTO users (id,name,lastName,phone,email,color,createdAt,pin,theme,shareProfile,lang,passwordStrong,onboardingStep,emailProvenAt) VALUES (?,?,?,?,?,?,?,?,'dark',1,'fr',1,NULL,?)").run(id, 'Lea' + id.slice(0, 4), null, '', email, '#9C8CC8', new Date().toISOString(), makePinRecord(STRONG), proven ? new Date().toISOString() : null); return id; };
  const prId = mkMail('prouve@exemple.com', true), npId = mkMail('nonprouve@exemple.com', false);
  r = await call('POST', '/auth/apple', { idToken: token('sub-pr', 'prouve@exemple.com') });
  assert(r.status === 200 && r.json.user.id === prId && r.json.user.hasPassword === true && !!db.prepare('SELECT pin FROM users WHERE id = ?').get(prId).pin, 'courriel prouvé : rattachement Apple, mot de passe conservé');
  r = await call('POST', '/auth/apple', { idToken: token('sub-np', 'nonprouve@exemple.com') });
  assert(r.status === 200 && r.json.user.id === npId && r.json.user.hasPassword === false && !db.prepare('SELECT pin FROM users WHERE id = ?').get(npId).pin, 'courriel non prouvé (NULL, comptes existants) : ancien comportement, mot de passe retiré');
  const cookiePr = (await call('POST', '/auth/apple', { idToken: token('sub-pr', 'prouve@exemple.com') })).cookie;
  r = await call('PUT', '/profile/' + prId, { email: 'autre@exemple.com' }, cookiePr);
  
  assert(r.status === 200 && db.prepare('SELECT emailProvenAt FROM users WHERE id = ?').get(prId).emailProvenAt === null, 'PUT /profile : changer le courriel remet emailProvenAt à NULL');

  // Client : chaque cas a sa vue dans la feuille, aucune entrée directe
  const root = path.join(__dirname, '..', 'public');
  const app_ = fs.readFileSync(path.join(root, 'app.js'), 'utf8'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), lock = fs.readFileSync(path.join(root, 'js', 'verrou.js'), 'utf8');
  const fn = app_.slice(app_.indexOf('window.bsOAuthDone'), app_.indexOf('function isStandaloneMode'));
  assert(/known \? user\.name : undefined/.test(fn) && /hasPassword === true && TMT\.lock && TMT\.lock\.engageNow && TMT\.lock\.engageNow\(user, go\)\) return;/.test(fn) && fn.indexOf('bsPwdOpen') < fn.indexOf('engageNow'), 'bsOAuthDone : sans mot de passe = « Bienvenue {nom}. / Choisissez », avec mot de passe = verrou avant la suite, neuf = « Créez », go() seulement ensuite');
  assert(/j\.user\.needsPassword \|\| j\.user\.hasPassword/.test(html) && /window\.bsLockNow = function/.test(html), 'accueil : la feuille reste ouverte pour un compte avec mot de passe (plus de removeSplash direct)');
  assert(/function engageNow\(p, then\)/.test(lock) && /afterUnlock = then/.test(lock) && /var cb = afterUnlock; afterUnlock = null; if \(cb\) cb\(\);/.test(lock), 'verrou : engageNow ouvre la vue mot de passe, la suite (afterUnlock) ne part qu\'après déverrouillage');
  assert(/!\$b\('bsLockView'\)\.hidden\) \{ if \(t\.closest\('#bsClose'\) && typeof window\.bsPwdExit/.test(html), 'sortie : ✕ = déconnexion locale (retour à Commencer), pas de boucle');
  srv.close();
  if (failed) { console.log(failed + ' échec(s)'); process.exit(1); }
  console.log('Tout passe.'); process.exit(0);
})();
