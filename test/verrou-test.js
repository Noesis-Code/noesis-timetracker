// Modèle de connexion (11 déc. 2026) : mot de passe pour tous les nouveaux comptes (Apple/Google compris), consentement côté serveur, route de déverrouillage, écran de verrouillage.
// Jetons Apple/Google simulés (clé RSA locale, JWKS injecté, aucun réseau). Usage : node test/verrou-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-verrou-');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const db = require('../server/db');
const oauth = require('../server/lib/oauth');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
oauth.setJwksFetcherForTests(async () => ({ keys: [jwk] }));
const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(provider, claims) {
  const iss = provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com';
  const aud = provider === 'apple' ? 'app.test.apple' : 'client-test.google';
  const now = Math.floor(Date.now() / 1000);
  const body = b({ iss, aud, iat: now, exp: now + 600, sub: 'sub-1', email: 'zoe@exemple.com', email_verified: true, ...claims });
  const head = b({ alg: 'RS256', kid: 'k1' });
  return head + '.' + body + '.' + crypto.sign('RSA-SHA256', Buffer.from(head + '.' + body), privateKey).toString('base64url');
}
process.env.APPLE_CLIENT_IDS = 'app.test.apple';
process.env.GOOGLE_CLIENT_IDS = 'client-test.google';

const app = express();
app.set('trust proxy', 1);
let ipN = 0;
app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
app.use('/api', require('../server/routes/oauth'));
const PWD = 'Xk9#Longue-2026!';

(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, p, body, cookie) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.1.' + Math.floor(++ipN / 200) + '.' + (ipN % 200), ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined || body === null ? undefined : JSON.stringify(body) });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };

  // 1. Compte NEUF Apple : sans mot de passe, il doit en créer un ; le serveur tient l'obligation et le consentement
  let r = await call('POST', '/auth/apple', { idToken: token('apple', { sub: 'ap-1', email: 'pomme@exemple.com' }) });
  assert(r.status === 201 && r.json.isNew === true && r.json.user.hasPassword === false && r.json.user.needsPassword === true && r.json.user.onboardingStep === 'profil', 'Apple neuf : sans mot de passe, étape profil, needsPassword');
  const idA = r.json.user.id; let cA = r.cookie;
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudiant', termsAccepted: true }, cA);
  assert(r.status === 400 && r.json.needsPassword === true, 'Apple : profil sans mot de passe refusé par le serveur');
  r = await call('POST', '/profile/' + idA + '/set-pin', { pin: PWD }, cA);
  assert(r.status === 400 && !db.prepare('SELECT pin FROM users WHERE id = ?').get(idA).pin, 'Apple : mot de passe sans consentement explicite refusé');
  r = await call('POST', '/profile/' + idA + '/set-pin', { pin: 'court', termsAccepted: true }, cA);
  assert(r.status === 400, 'Apple : mot de passe trop faible refusé');
  r = await call('POST', '/profile/' + idA + '/set-pin', { pin: PWD, termsAccepted: true }, cA); cA = r.cookie || cA;
  assert(r.status === 200 && db.prepare('SELECT termsAcceptMethod FROM users WHERE id = ?').get(idA).termsAcceptMethod === 'explicite', 'Apple : mot de passe + consentement explicite enregistré ensemble');
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudiant' }, cA);
  assert(r.status === 200 && r.json.onboardingStep === 'details', 'Apple : profil accepté sans case (consentement déjà enregistré)');

  // 2. Google neuf : même garde
  r = await call('POST', '/auth/google', { idToken: token('google', { sub: 'go-1', email: 'goog@exemple.com' }) });
  const idG = r.json.user.id; const cG = r.cookie;
  r = await call('POST', '/profile/' + idG + '/set-pin', { pin: PWD, termsAccepted: false }, cG);
  assert(r.status === 400, 'Google : termsAccepted=false refusé');

  // 3. Compte Apple/Google EXISTANT sans mot de passe : needsPassword à la reprise ; un compte courriel sans mot de passe ne l'est pas
  db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(idG);
  r = await call('GET', '/profile/' + idG, null, cG);
  assert(r.json.hasPassword === false && r.json.needsPassword === true, 'Google existant sans mot de passe : needsPassword (reprise)');
  r = await call('POST', '/profile/' + idG + '/set-pin', { pin: PWD }, cG);
  assert(r.status === 200, 'compte existant hors parcours : mot de passe créé sans case (déjà passé)');
  r = await call('GET', '/profile/' + idG, null, r.cookie || cG);
  assert(r.json.hasPassword === true && r.json.needsPassword === false, 'après création : plus de reprise');
  db.prepare("INSERT INTO users (id, name, email, color, createdAt, passwordStrong) VALUES ('mail-1', 'Courriel', 'seul@exemple.com', '#9C8CC8', datetime('now'), 1)").run();
  let cM = ''; require('../server/lib/session').setSessionCookie({ secure: false }, { append: (k, v) => { cM = v.split(';')[0]; } }, 'mail-1');
  r = await call('GET', '/profile/mail-1', null, cM);
  assert(r.json.hasPassword === false && r.json.needsPassword === true, 'compte courriel déjà créé sans mot de passe : reprise « Choisissez un mot de passe » (11 déc. 2026, plus de saisie libre sans mot de passe)');

  // 4. Déverrouillage : mot de passe du compte de la SESSION COURANTE, sans code courriel
  r = await call('POST', '/session/unlock', { password: PWD });
  assert(r.status === 401, 'déverrouillage sans session : 401');
  r = await call('POST', '/session/unlock', { password: PWD }, cA);
  assert(r.status === 200 && r.json.ok === true, 'bon mot de passe : déverrouillé, sans courriel ni code');
  r = await call('POST', '/session/unlock', { password: 'Mauvais#Mot-2026!' }, cA);
  assert(r.status === 401 && /incorrect/i.test(r.json.error), 'mauvais mot de passe : refusé (message vouvoyé / neutre)');
  r = await call('POST', '/session/unlock', { password: 'x'.repeat(200) }, cA);
  assert(r.status === 401, 'mot de passe démesuré : refusé');
  // autre compte : le mot de passe de Google n'ouvre pas la session Apple, et inversement (même mot de passe ici : chacun est vérifié sur SON compte)
  db.prepare('UPDATE users SET pin = ? WHERE id = ?').run(require('../server/lib/auth').makePinRecord('Autre#Compte-2026!'), idG);
  r = await call('POST', '/session/unlock', { password: 'Autre#Compte-2026!' }, cA);
  assert(r.status === 401, 'le mot de passe d\'un autre compte ne déverrouille pas cette session');
  // limiteur : 3 échecs = blocage 30 min, même avec le bon mot de passe
  r = await call('POST', '/session/unlock', { password: 'Mauvais#Mot-2026!' }, cA);
  r = await call('POST', '/session/unlock', { password: 'Mauvais#Mot-2026!' }, cA);
  r = await call('POST', '/session/unlock', { password: PWD }, cA);
  assert(r.status === 429 && /30 minutes/.test(r.json.error), '3 échecs : blocage 30 min, message vouvoyé, même avec le bon mot de passe');
  assert(db.prepare('SELECT pinLockedUntil FROM users WHERE id = ?').get(idG).pinLockedUntil === null, 'le blocage ne touche pas les autres comptes');
  // compte sans mot de passe
  r = await call('POST', '/session/unlock', { password: PWD }, cM);
  assert(r.status === 409 && r.json.needsPassword === true, 'compte sans mot de passe : rien à déverrouiller (409)');
  // déverrouiller ne donne aucune revérification
  db.prepare('UPDATE users SET pinFailCount = 0, pinLockedUntil = NULL WHERE id = ?').run(idA);
  r = await call('POST', '/session/unlock', { password: PWD }, cA);
  const ex = await call('POST', '/profile/export', {}, cA);
  assert(r.status === 200 && ex.status !== 200, 'déverrouiller ne vaut pas revérification (export toujours protégé)');

  // 5. Écran de verrouillage (statique)
  const pub = path.join(__dirname, '..', 'public');
  const lock = fs.readFileSync(path.join(pub, 'js/verrou.js'), 'utf8');
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  assert(!/LOCK_GRACE_MS|GRACE_MS|2 \* 60 \* 60|noesis_last_active|visibilitychange|pagehide|setInterval|stale\(/.test(lock), 'plus de délai de 2 h, d\'horodatage d\'activité, d\'écouteur d\'arrière-plan ni de minuteur : le retour au premier plan ne verrouille jamais');
  assert(/function engage\(p, force\) \{\s*if \(force !== true \|\| locked \|\| started \|\| !eligible\(p\)\) return false;/.test(lock) && /bsLockOpen/.test(lock) && /noesis_no_lock_once/.test(lock), 'verrou : lancement à froid seulement (engage(profil, true)), exception du flag de rechargement conservée');
  assert(/BiometricAuthNative/.test(lock) && /nativeAvailable/.test(lock) && /if \(!nativeShell\(\) \|\| !P/.test(lock), 'biométrie native : repli sans plugin');
  assert(!/localStorage\.setItem\([^)]*(pwd|password|pin)/i.test(lock), 'aucun mot de passe stocké');
  const lockBlock = html.slice(html.indexOf('id="bsLockView"'), html.indexOf('id="bsMsg"'));
  assert(!/id="lockScreen"/.test(html) && !/type="email"|id="bsLockEmail"|id="bsLockCode"/.test(lockBlock) && /id="bsLockPwd"/.test(lockBlock) && /autocomplete="current-password"/.test(lockBlock) && /autocomplete="username"/.test(lockBlock), 'verrou = vue #bsLockView de la feuille (ancien #lockScreen supprimé) : mot de passe seul, identifiant lié caché, jamais courriel ni code');
  assert(/id="bsLockGo"[^>]*>Continuer/.test(lockBlock) && /id="bsLockBio"[^>]*>Face ID/.test(lockBlock) && /class="spLk" id="bsLockForgot">Mot de passe oublié \?/.test(lockBlock) && !/Déconnexion/.test(lockBlock), 'verrou : Continuer, Face ID, « Mot de passe oublié ? », aucun lien « Déconnexion » (la ✕ déconnecte)');
  assert(/#bootSplash\.bsLock \.spN/.test(html) && !/#bootSplash\.bsLock[^{]*\{[^}]*(url\(|\.bsFx)/.test(html), 'verrou : posé sur le N, fond uni, aucune image');
  assert(/id="bsPwdNew"[^>]*autocomplete="new-password"/.test(html) && /id="bsUser"[^>]*autocomplete="username"/.test(html), 'création : new-password + identifiant lié');
  assert(!/onbProfileTerms/.test(html) && !/onbProfileTerms/.test(fs.readFileSync(path.join(pub, 'app.js'), 'utf8')), 'case de consentement retirée de l\'étape Profil');
  assert(/\/js\/verrou\.js/.test(fs.readFileSync(path.join(pub, 'sw.js'), 'utf8')), 'verrou.js précaché');
  assert(/id="bsPassView"/.test(html) && !/bsPwdBox/.test(html) && /id="bsPwd"[^>]*autocomplete="current-password"/.test(html) && /Bienvenue \{name\}/.test(html), 'feuille : vue « Bienvenue {prénom} » dédiée, plus de #bsPwdBox');
  const appJs = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
  assert(/id="bsClose"/.test(html) && /id="forcePwdLogout"[^>]*aria-label="Fermer"/.test(html) && /!\$b\('bsLockView'\)\.hidden\) \{ if \(t\.closest\('#bsClose'\)/.test(html), 'chaque vue d\'accès a une ✕ (feuille, verrou, migration de l\'ancien code)');
  assert(/window\.bsPwdExit/.test(appJs) && !/location\.reload\(\); return; \} \/\/ reprise/.test(html), 'sortie de « Créez votre mot de passe » = déconnexion locale (pas de boucle)');
  assert(/id="forcePwdForgot"/.test(html) && /\/api\/password\/forgot/.test(appJs) && !/Se déconnecter<\/button>\s*<\/div>\s*<\/div>\s*<script src="\/theme-palette/.test(html), 'migration : « Mot de passe oublié ? » par courriel, plus de « Se déconnecter » doublon');
  assert(/T\('Bienvenue \{name\}\.'/.test(html) && /"Bienvenue \{name\}\.": "Welcome \{name\}\."/.test(fs.readFileSync(path.join(pub, 'i18n.js'), 'utf8')), 'titre « Bienvenue {prénom} » sans point d\'exclamation, traduit');
  const comp = fs.readFileSync(path.join(pub, 'css/composants.css'), 'utf8');
  assert(!/\.cmpEye::before[^\n]*circle/.test(comp), 'œil : plus de pupille, seulement la fente');
  assert(/id="bsPwdConfirm"[^>]*autocomplete="new-password"/.test(html) && html.indexOf('id="bsPwdConfirm"') < html.indexOf('id="bsTerms"') && html.indexOf('id="bsTerms"') < html.indexOf('id="bsPwdNewGo"'), 'création : confirmation puis case de consentement, puis Continuer');
  const rules = html.match(/<p[^>]*>10 caractères ou plus[^<]*<\/p>/g) || [];
  assert(rules.length >= 3 && rules.every((r) => /data-rule-for="/.test(r) && / hidden>/.test(r)), 'phrase des règles : cachée d\'emblée partout (création et lien « oublié » = même vue, migration, Réglages)');
  assert(!/id="bsLockView"[\s\S]{0,900}10 caractères/.test(html) && !/id="bsPassView"[\s\S]{0,700}10 caractères/.test(html), 'aucune phrase de règles sur la connexion ni le déverrouillage');
  assert(/data-rule-for/.test(fs.readFileSync(path.join(pub, 'js/saisie.js'), 'utf8')), 'comportement unique d\'affichage de la règle dans saisie.js');
  assert(/#bootSplash \.spChk input:checked \{[^}]*background: var\(--purple\)/.test(html) && !/good-rgb/.test(html + fs.readFileSync(path.join(pub, 'styles.css'), 'utf8')), 'case de consentement : cochée = carré violet de lapp (jeton), aucun vert');
  const css = fs.readFileSync(path.join(pub, 'css/reglages.css'), 'utf8');

  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nOK');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
