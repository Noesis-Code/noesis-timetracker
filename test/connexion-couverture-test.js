// Tableau de couverture de l'algorithme de connexion (docs/produit/algorithme-connexion.md) : UN chemin = au moins un test qui ÉCHOUE
// si l'app ou le serveur laisse entrer sans mot de passe. Règle : rien n'ouvre de session avant le mot de passe ; la preuve d'identification seule ne donne aucune donnée.
// Jetons Apple/Google simulés (clé RSA locale), courriels écrits dans un dossier. Usage : node test/connexion-couverture-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-couverture-');
process.env.NODE_ENV = 'test';
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-couverture-mail-');
const fs = require('fs'), path = require('path'), crypto = require('node:crypto'), vm = require('vm');
const express = require('express');
const db = require('../server/db');
const oauth = require('../server/lib/oauth');
const { makePinRecord } = require('../server/lib/auth');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
oauth.setJwksFetcherForTests(async () => ({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(provider, sub, email) {
  const now = Math.floor(Date.now() / 1000), head = b64({ alg: 'RS256', kid: 'k1' });
  const body = b64({ iss: provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com', aud: provider === 'apple' ? 'app.test.apple' : 'client-test.google', iat: now, exp: now + 600, sub, email, email_verified: true });
  return head + '.' + body + '.' + crypto.sign('RSA-SHA256', Buffer.from(head + '.' + body), privateKey).toString('base64url');
}
process.env.APPLE_CLIENT_IDS = 'app.test.apple';
process.env.GOOGLE_CLIENT_IDS = 'client-test.google';

const app = express(); app.set('trust proxy', 1); let ipN = 0; app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
app.use('/api', require('../server/routes/oauth'));
const PWD = 'Zq7-vitrail-lumen-83', NEW = 'Xk9-fenetre-clair-42';

(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, p, body, cookie) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.8.' + Math.floor(++ipN / 200) + '.' + (ipN % 200), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const lastCode = (to) => { const f = fs.readdirSync(process.env.NOESIS_MAIL_DIR).sort().map((n) => JSON.parse(fs.readFileSync(path.join(process.env.NOESIS_MAIL_DIR, n), 'utf8'))).filter((m) => m.to === to); return f.length ? (f[f.length - 1].text.match(/\b(\d{6})\b/) || [])[1] : null; };
  const emailProof = async (email) => { await call('POST', '/email-code', { email }); return call('POST', '/email-verify', { email, code: lastCode(email), lang: 'fr', v: 2 }); };
  const mk = (email, pin, extra) => { const id = crypto.randomUUID(); db.prepare("INSERT INTO users (id,name,lastName,phone,email,color,createdAt,pin,theme,shareProfile,lang,passwordStrong,onboardingStep,termsAcceptMethod) VALUES (?,?,?,?,?,?,?,?,'dark',1,'fr',?,?,'explicite')").run(id, 'Lea', null, '', email, '#9C8CC8', new Date().toISOString(), pin ? makePinRecord(pin) : null, pin ? 1 : 0, (extra && extra.step) || null); return id; };
  const link = (provider, id, sub) => db.prepare('INSERT INTO user_oauth (provider, sub, userId, createdAt) VALUES (?, ?, ?, ?)').run(provider, sub, id, new Date().toISOString());

  // Garde commune à CHAQUE chemin : la réponse d'identification n'ouvre rien ; la preuve seule (en paramètre, en témoin, en en-tête) ne donne aucune donnée ; seul le mot de passe échange la preuve contre la session.
  async function noEntryWithoutPassword(label, idResp, userId) {
    assert(!idResp.cookie, label + ' : aucun témoin de session posé à l\'identification');
    assert(!!idResp.json.proof && !idResp.json.user, label + ' : une preuve est remise, aucune donnée de profil');
    const pr = idResp.json.proof;
    const me = await call('GET', '/session/me', null, 'noesis_session=' + encodeURIComponent(pr));
    const ex = await call('GET', '/profile/export', null, 'noesis_session=' + encodeURIComponent(pr));
    const un = await call('POST', '/session/unlock', { password: PWD, proof: pr }, 'noesis_session=' + encodeURIComponent(pr));
    const me2 = await call('GET', '/session/me?proof=' + encodeURIComponent(pr));
    assert(!me.json.userId && !me2.json.userId && ex.status === 401 && un.status === 401, label + ' : la preuve utilisée comme témoin, comme paramètre ou pour déverrouiller ne donne ni session ni donnée');
    const sp = await call('POST', '/profile/' + userId + '/set-pin', { pin: NEW, termsAccepted: true });
    assert(sp.status === 401 && !sp.cookie, label + ' : set-pin sans preuve ni session refusé');
    return pr;
  }
  async function loginStep(label, userId, idResp, pwd) {
    const pr = await noEntryWithoutPassword(label, idResp, userId);
    let r = await call('POST', '/session/login-password', { proof: pr, password: 'Mauvais-mot-de-passe-1!' });
    assert(r.status === 401 && !r.cookie, label + ' : mauvais mot de passe = aucune session');
    r = await call('POST', '/session/login-password', { proof: pr, password: pwd });
    assert(r.status === 200 && !!r.cookie && r.json.id === userId, label + ' : bon mot de passe = session');
    const again = await call('POST', '/session/login-password', { proof: pr, password: pwd });
    assert(again.status === 401 && !again.cookie, label + ' : preuve à usage unique');
    return r.cookie;
  }
  async function chooseStep(label, userId, idResp) {
    const pr = await noEntryWithoutPassword(label, userId && idResp, userId);
    let r = await call('POST', '/session/login-password', { proof: pr, password: NEW });
    assert(r.status === 409 && !r.cookie, label + ' : sans mot de passe, login-password ne donne rien');
    r = await call('POST', '/profile/' + userId + '/set-pin', { pin: NEW, termsAccepted: true, proof: 'forgee.' + pr });
    assert(r.status === 401 && !r.cookie, label + ' : preuve falsifiée refusée par set-pin');
    r = await call('POST', '/profile/' + userId + '/set-pin', { pin: NEW, termsAccepted: true, proof: pr });
    assert(r.status === 200 && !!r.cookie && r.json.hasPassword === true, label + ' : le premier mot de passe choisi ouvre la session');
    r = await call('POST', '/profile/' + userId + '/set-pin', { pin: 'Aa1-autre-mdp-77', proof: pr });
    assert(r.status === 401 || r.status === 400, label + ' : la preuve ne sert pas deux fois');
    return r.cookie;
  }

  // 1. Courriel neuf
  let r = await emailProof('neuf@exemple.com');
  assert(r.status === 201 && r.json.state === 'create', '1 courriel neuf : état create');
  await chooseStep('1 courriel neuf', r.json.id, r);
  // 2. Courriel existant avec mot de passe
  const idWith = mk('avec@exemple.com', PWD);
  r = await emailProof('avec@exemple.com');
  assert(r.json.state === 'login', '2 courriel existant avec mot de passe : état login');
  await loginStep('2 courriel avec mot de passe', idWith, r, PWD);
  // 3. Courriel existant sans mot de passe
  const idNo = mk('sans@exemple.com', null);
  r = await emailProof('sans@exemple.com');
  assert(r.json.state === 'choose', '3 courriel existant sans mot de passe : état choose');
  await chooseStep('3 courriel sans mot de passe', idNo, r);
  // 4-6. Apple, puis 7-9 Google : neuf, existant avec, existant sans
  for (const [provider, n] of [['apple', 4], ['google', 7]]) {
    const P = provider === 'apple' ? 'Apple' : 'Google';
    const idt = (sub, email) => token(provider, sub, email);
    r = await call('POST', '/auth/' + provider, { idToken: idt('n-' + provider, provider + '-neuf@exemple.com'), v: 2 });
    assert(r.status === 201 && r.json.state === 'create', n + ' ' + P + ' neuf : état create');
    await chooseStep(n + ' ' + P + ' neuf', r.json.id, r);
    const iw = mk(provider + '-avec@exemple.com', PWD); link(provider, iw, 'w-' + provider);
    r = await call('POST', '/auth/' + provider, { idToken: idt('w-' + provider, provider + '-avec@exemple.com'), v: 2 });
    assert(r.json.state === 'login', (n + 1) + ' ' + P + ' existant avec mot de passe : état login');
    await loginStep((n + 1) + ' ' + P + ' avec mot de passe', iw, r, PWD);
    const is = mk(provider + '-sans@exemple.com', null); link(provider, is, 's-' + provider);
    r = await call('POST', '/auth/' + provider, { idToken: idt('s-' + provider, provider + '-sans@exemple.com'), v: 2 });
    assert(r.json.state === 'choose', (n + 2) + ' ' + P + ' existant sans mot de passe : état choose');
    await chooseStep((n + 2) + ' ' + P + ' sans mot de passe', is, r);
    // client ancien (sans v:2) : jamais de session, jamais de compte
    const old = await call('POST', '/auth/' + provider, { idToken: idt('v-' + provider, provider + '-vieux@exemple.com') });
    assert(old.status === 409 && !old.cookie && !db.prepare('SELECT 1 FROM users WHERE email = ?').get(provider + '-vieux@exemple.com'), P + ' : ancien client = message clair, aucun compte, aucune session');
  }
  // 10. Mot de passe oublié : code par TEXTO au numéro vérifié -> nouveau mot de passe -> session (jamais avant), aucun courriel
  const sms = require('../server/lib/sms');
  const idF = mk('oubli@exemple.com', PWD);
  db.prepare("UPDATE users SET phone = '+15145550142', phoneVerifiedAt = ? WHERE id = ?").run(new Date().toISOString(), idF);
  const nMails = () => fs.readdirSync(process.env.NOESIS_MAIL_DIR).length;
  const pf = (await emailProof('oubli@exemple.com')).json.proof;
  const mails0 = nMails();
  r = await call('POST', '/password/forgot-sms', { proof: pf, phone: '514 555 0142' });
  assert(r.status === 200 && !r.cookie && JSON.stringify(r.json) === '{"ok":true}', '10 mot de passe oublié : code envoyé par texto, aucune session');
  assert(nMails() === mails0, '10 aucun courriel envoyé pour le mot de passe oublié');
  const cF = sms.testLastCode('+15145550142');
  r = await call('POST', '/password/reset-sms-verify', { proof: pf, code: cF === '000000' ? '000001' : '000000' });
  assert(r.status === 401 && !r.cookie && !r.json.resetToken, '10 mauvais code : refusé, aucune session');
  r = await call('POST', '/password/reset-sms-verify', { proof: pf, code: cF });
  assert(r.status === 200 && !r.cookie && !!r.json.resetToken, '10 bon code : jeton d\'un seul nouveau mot de passe, aucune session');
  const rt = r.json.resetToken;
  r = await call('POST', '/password/reset-sms', { resetToken: pf, password: NEW });
  assert(r.status === 401 && !r.cookie, '10 la preuve d\'identification n\'est pas un jeton de réinitialisation');
  r = await call('POST', '/password/reset-sms', { resetToken: rt, password: 'faible' });
  assert(r.status === 400 && !r.cookie, '10 mot de passe faible : refusé, aucune session');
  r = await call('POST', '/password/reset-sms', { resetToken: rt, password: NEW });
  assert(r.status === 200 && !!r.cookie && r.json.id === idF, '10 code + nouveau mot de passe : session');
  const me = await call('GET', '/session/me', null, r.cookie);
  assert(me.json.userId === idF, '10 la session est celle du compte');
  r = await call('POST', '/password/reset-sms', { resetToken: rt, password: NEW });
  assert(r.status === 401 && !r.cookie, '10 le jeton est à usage unique');
  r = await call('POST', '/password/reset-sms-verify', { proof: pf, code: cF });
  assert(r.status === 401, '10 le code est à usage unique');
  for (let i = 0; i < 3; i++) await call('POST', '/session/login-password', { proof: (await emailProof('oubli@exemple.com')).json.proof, password: 'Mauvais-1-mot-de-passe!' });
  r = await call('POST', '/session/login-password', { proof: (await emailProof('oubli@exemple.com')).json.proof, password: NEW });
  assert(r.status === 429 && !r.cookie, '10 verrou de 30 min : 3 échecs, même le bon mot de passe est refusé');

  // 11. Arrivée inachevée, reprise : même séquence, le mot de passe d'abord, puis la reprise à l'étape où l'on s'était arrêté
  // 13 déc. 2026 : plus de reprise d'une arrivée inachevée ; le nouveau code remet le compte à zéro (création neuve, sans mot de passe).
  const idR = mk('reprise@exemple.com', PWD, { step: 'details' }); db.prepare('UPDATE users SET onboardingStartedAt = createdAt WHERE id = ?').run(idR); // compte NEUF en arrivée
  r = await emailProof('reprise@exemple.com');
  assert(r.json.state === 'resume' && r.json.onboardingStep === 'details' && !!r.cookie && !r.json.proof && db.prepare('SELECT pin FROM users WHERE id = ?').get(idR).pin !== null, '11 arrivée inachevée avec mot de passe : session posée, reprise à l\'étape sauvegardée, aucun mot de passe demandé, rien remis à zéro');
  { mk('complet-11@exemple.com', PWD); r = await emailProof('complet-11@exemple.com'); assert(r.json.state === 'login' && !r.cookie && !!r.json.proof, '11 compte terminé : mot de passe demandé, aucune session'); }
  { await call('POST', '/email-code', { email: 'reprise@exemple.com' }); r = await call('POST', '/email-verify', { email: 'reprise@exemple.com', code: '000000', lang: 'fr', v: 2 }); assert(r.status === 401 && !r.cookie, '11 code faux : rien'); }
  const idR2 = mk('reprise2@exemple.com', null, { step: 'profil' });
  r = await emailProof('reprise2@exemple.com');
  assert(r.json.state === 'choose' && r.json.onboardingStep === 'profil', '11 arrivée inachevée sans mot de passe : choix du mot de passe avant tout, étape conservée');
  await chooseStep('11 arrivée inachevée sans mot de passe', idR2, r);

  // 12. Verrou à froid : session existante + mot de passe ; la session seule ne suffit pas côté app, le déverrouillage exige le mot de passe, jamais de session sans mot de passe côté serveur pour les chemins ci-dessus
  const cV = (await call('POST', '/session/login-password', { proof: (await emailProof('avec@exemple.com')).json.proof, password: PWD })).cookie;
  let u = await call('POST', '/session/unlock', { password: 'Mauvais-1-mot-de-passe!' }, cV);
  assert(u.status === 401, '12 verrou : mauvais mot de passe refusé');
  u = await call('POST', '/session/unlock', { password: PWD }, cV);
  assert(u.status === 200, '12 verrou : bon mot de passe');
  const pub = path.join(__dirname, '..', 'public');
  const lockSrc = fs.readFileSync(path.join(pub, 'js/verrou.js'), 'utf8'), html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8'), appJs = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
  // Exécution réelle de verrou.js : Face ID configuré -> UNE tentative automatique ; échec -> champ mot de passe ; pas de relance ; jamais de bouton.
  function lockHarness(faceConfigured, apiImpl) {
    const els = {}; const calls = []; const listeners = {};
    const stub = (id) => els[id] || (els[id] = { id, attrs: {}, focused: 0, value: '', hidden: false, disabled: false, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, focus() { this.focused += 1; }, classList: { add() {}, remove() {} } });
    const win = { TMT: { api: (m, u, bd) => { calls.push(u); return apiImpl(m, u, bd); }, getProfile: () => ({ id: 'x', name: 'Lea', email: 'l@x.com', hasPassword: true }), passkey: { supported: () => true, get: () => Promise.reject(Object.assign(new Error('annulé'), { name: 'NotAllowedError' })) } }, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, bsLockOpen: () => true, bsLockClose() {} };
    const ctx = { window: win, document: { getElementById: stub, addEventListener() {} }, localStorage: { getItem: (k) => (k === 'noesis_passkey_device' && faceConfigured ? '1' : null), setItem() {}, removeItem() {} }, sessionStorage: { getItem() { return null; }, removeItem() {} }, setTimeout: (f) => { f(); return 0; }, Event: function () {}, console };
    win.window = win; vm.createContext(ctx); vm.runInContext(lockSrc, ctx);
    return { L: win.TMT.lock, els, calls, show: () => (listeners.bsLockShown || []).forEach((f) => f()), stub };
  }
  for (const configured of [true, false]) {
    const h = lockHarness(configured, (m, u) => (u.indexOf('/passkey/login/options') >= 0 ? Promise.resolve({ options: {} }) : Promise.resolve({})));
    assert(h.L.engage({ hasPassword: true, needsPassword: false, name: 'Lea' }, true) === true, '12 verrou à froid (' + (configured ? 'Face ID configuré' : 'Face ID non configuré') + ') : la feuille s\'ouvre, l\'app est inerte');
    assert(h.els.app && h.els.app.attrs.inert === '', '12 verrou : #app inert tant que le mot de passe n\'est pas donné');
    h.show(); await new Promise((ok) => setImmediate(ok)); await new Promise((ok) => setImmediate(ok));
    const tries = h.calls.filter((u) => u.indexOf('/passkey/login/options') >= 0).length;
    if (configured) {
      assert(tries === 1, '12 verrou : Face ID configuré -> une tentative automatique à l\'affichage');
      assert(h.els.bsLockPwd.focused >= 1 && h.els.app.attrs.inert === '', '12 verrou : tentative annulée -> le champ mot de passe prend le focus, l\'app reste verrouillée');
      await new Promise((ok) => setImmediate(ok));
      assert(h.calls.filter((u) => u.indexOf('/passkey/login/options') >= 0).length === 1, '12 verrou : pas de relance après l\'annulation (garde anti-boucle)');
    } else {
      assert(tries === 0 && h.els.bsLockPwd.focused >= 1, '12 verrou : Face ID non configuré -> directement le champ mot de passe, aucune tentative');
    }
  }
  assert(!/id="bsLockBio"|id="bsPassFace"/.test(html), '12 jamais de bouton Face ID dans les vues Bienvenue');
  // 13. Retour d'arrière-plan : jamais de verrou
  assert(!/visibilitychange|pagehide|appStateChange|resume/.test(lockSrc) && /force !== true/.test(lockSrc), '13 retour d\'arrière-plan : aucun écouteur, le verrou ne joue qu\'au lancement à froid (engage(profil, true))');
  const hb = lockHarness(false, () => Promise.resolve({}));
  assert(hb.L.engage({ hasPassword: true, needsPassword: false }, false) === false && hb.L.engage({ hasPassword: true, needsPassword: false }) === false, '13 retour d\'arrière-plan : engage sans force = jamais de verrou');
  // Client : aucune entrée sans mot de passe
  assert(!/removeSplash\(\);\s*\/\/ compte neuf/.test(html) && /bsHold\(\); \/\/ jamais d'entrée directe/.test(html), 'client : Apple/Google ne referment jamais l\'accueil sans mot de passe');
  assert(!/api\('POST', '\/api\/email-verify'/.test(appJs) && !/setSessionCookie/.test(html + appJs), 'client : aucune ouverture de session côté client');
  // Serveur : aucune route d'identification ne pose le témoin
  const oauthSrc = fs.readFileSync(path.join(__dirname, '..', 'server/routes/oauth.js'), 'utf8').split('async function signIn')[1].split("router.post('/auth/apple'")[0];
  assert(!/setSessionCookie\(/.test(oauthSrc), 'serveur : /auth/apple et /auth/google ne posent jamais le témoin de session');
  const ev = fs.readFileSync(path.join(__dirname, '..', 'server/routes/profile.js'), 'utf8').split("router.post('/email-verify'")[1].split("router.post('/session/login-password'")[0];
  assert((ev.match(/setSessionCookie\(/g) || []).length === 2 && /checkPin\(known, pin\)/.test(ev) && ev.indexOf("state: 'resume'") > 0 && ev.indexOf("state: 'resume'") < ev.indexOf('checkPin(known, pin)'), 'serveur : /email-verify ne pose le témoin que pour la reprise d\'un compte inachevé (code valide consommé) ou après checkPin, jamais pour un compte neuf ou terminé sans mot de passe');

  // 14. BUG de Gaspard (11 déc. 2026) : créer ou choisir son mot de passe ne mène JAMAIS à l'app tant que l'arrivée (Profil, Détails + Face ID, Mon IA, Activités) n'est pas faite.
  // Cause prouvée : un compte EXISTANT sans mot de passe dont l'étape est vide (null) était lu comme « arrivée terminée » ; après le mot de passe le client appelait proceedAfterProfile() (l'app) au lieu de reprendre à Profil.
  const withPreuve = async (email, create) => { const v = await emailProof(email); const sp = await call('POST', '/profile/' + v.json.id + '/set-pin', { pin: NEW, termsAccepted: true, proof: v.json.proof }); return { v, sp, id: v.json.id }; };
  // (a) compte existant sans mot de passe, étape vide, aucune trace d'arrivée
  const idA = mk('gaspard-a@exemple.com', null);
  let g = await withPreuve('gaspard-a@exemple.com');
  assert(g.sp.status === 200 && g.sp.json.onboardingStep === 'profil' && db.prepare('SELECT onboardingStep FROM users WHERE id = ?').get(idA).onboardingStep === 'profil', '14a compte sans mot de passe, étape vide, arrivée jamais faite : après le mot de passe, l\'étape est Profil');
  let ck = g.sp.cookie;
  let blocked = await call('GET', '/activities', null, ck);
  assert(blocked.status === 403 && blocked.json.needsOnboarding === true, '14a côté serveur : la session ne donne pas accès aux données de l\'app à l\'étape Profil');
  assert((await call('GET', '/profile/' + idA, null, ck)).json.onboardingStep === 'profil', '14a le profil rapporte Profil (reprise)');
  assert((await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudiant' }, ck)).json.onboardingStep === 'details', '14a Profil -> Détails');
  blocked = await call('GET', '/activities', null, ck);
  assert(blocked.status === 403, '14a toujours fermé à l\'étape Détails');
  db.prepare("UPDATE users SET phone = '+15145550143', phoneVerifiedAt = ? WHERE id = ?").run(new Date().toISOString(), idA); // numéro vérifié (parcours complet : test/telephone-verifie-test.js)
  assert((await call('PUT', '/profile/onboarding', { step: 'details', name: 'Gaspard' }, ck)).json.onboardingStep === 'faceid', '14a Détails -> Face ID');
  blocked = await call('GET', '/activities', null, ck);
  assert(blocked.status !== 403 || !blocked.json.needsOnboarding, '14a Mon IA et Activités ont besoin des routes de l\'app : ouvertes');
  // (b) étape vide MAIS arrivée déjà faite (type de profil répondu) : pas de reprise ; (b2) idem avec une activité créée
  const idB = mk('gaspard-b@exemple.com', null); db.prepare("UPDATE users SET profileType = 'parent' WHERE id = ?").run(idB);
  g = await withPreuve('gaspard-b@exemple.com');
  assert(g.sp.status === 200 && g.sp.json.onboardingStep === null, '14b arrivée déjà faite (profil répondu) : pas de reprise, rien d\'inventé');
  const idB2 = mk('gaspard-b2@exemple.com', null); db.prepare("INSERT INTO activities (name, ownerId, createdAt) VALUES ('Test', ?, ?)").run(idB2, new Date().toISOString());
  g = await withPreuve('gaspard-b2@exemple.com');
  assert(g.sp.json.onboardingStep === null, '14b compte déjà utilisé (une activité) : pas de reprise');
  // (b3) étape explicite en cours (ex. details) : conservée
  const idB3 = mk('gaspard-b3@exemple.com', null, { step: 'details' }); db.prepare("UPDATE users SET onboardingStartedAt = createdAt, pin = 'x', termsAcceptMethod = 'explicite' WHERE id = ?").run(idB3);
  g = await withPreuve('gaspard-b3@exemple.com');
  assert(g.v.json.state === 'resume' && g.v.json.onboardingStep === 'details' && !!g.v.cookie, '14b étape en cours (Détails) : reprise à Détails, session posée, sans mot de passe');
  // (c) nouveau compte
  g = await withPreuve('gaspard-c@exemple.com');
  assert(g.v.json.state === 'create' && g.sp.json.onboardingStep === 'profil', '14c nouveau compte : après le mot de passe, étape Profil');
  // chemin hérité : session déjà ouverte sans mot de passe (ancien client) ; la réponse de set-pin dit l'étape
  const idL = mk('gaspard-l@exemple.com', null);
  const cL = (await call('POST', '/profile/' + idL + '/set-pin', { pin: NEW, termsAccepted: true, proof: (await emailProof('gaspard-l@exemple.com')).json.proof })).cookie;
  assert(!!cL, '14 chemin hérité : session obtenue');
  // client : l'étape vient du serveur
  assert(/'onboardingStep' in r\) profile\.onboardingStep = r\.onboardingStep/.test(appJs) && /if \(profile\.onboardingStep\) onbResume\(profile\.onboardingStep\); else proceedAfterProfile\(\);/.test(appJs), '14 client : après le mot de passe, reprise à l\'étape renvoyée par le serveur ; l\'app seulement si aucune étape');

  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nOK');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
