// Compte existant : jamais « Créez votre mot de passe » pour un courriel déjà associé à un compte (11 déc. 2026).
// Cas : ancien code à 4 chiffres, aucun mot de passe (pin retiré, lié à Apple/Google ou non), mot de passe fort, compte neuf. Usage : node test/compte-existant-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-existant-');
process.env.NODE_ENV = 'test';
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-existant-mail-');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const express = require('express');
const db = require('../server/db');
const { makePinRecord, verifyPinRecord } = require('../server/lib/auth');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
const app = express(); app.set('trust proxy', 1); let ipN = 0; app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, p, body, cookie) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.2.' + Math.floor(++ipN / 200) + '.' + (ipN % 200), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const lastCode = (to) => { const f = fs.readdirSync(process.env.NOESIS_MAIL_DIR).sort().map((n) => JSON.parse(fs.readFileSync(path.join(process.env.NOESIS_MAIL_DIR, n), 'utf8'))).filter((m) => m.to === to); return f.length ? (f[f.length - 1].text.match(/\b(\d{6})\b/) || [])[1] : null; };
  const verify = async (email, extra) => { await call('POST', '/email-code', { email }); return call('POST', '/email-verify', { email, code: lastCode(email), lang: 'fr', v: 2, ...(extra || {}) }); };
  const loginPw = async (email, password) => { const v = await verify(email); return call('POST', '/session/login-password', { proof: v.json.proof, password }); };
  const mk = (email, pin, strong, step) => { const id = crypto.randomUUID(); db.prepare("INSERT INTO users (id,name,lastName,phone,email,color,createdAt,pin,theme,shareProfile,lang,passwordStrong,onboardingStep) VALUES (?,?,?,?,?,?,?,?,'dark',1,'fr',?,?)").run(id, 'Emilien', null, '', email, '#9C8CC8', new Date().toISOString(), pin ? makePinRecord(pin) : null, strong, step); return id; };
  const STRONG = 'Zq7-vitrail-lumen-83', NEW = 'Xk9-fenetre-clair-42';

  // (c) ancien code à 4 chiffres
  const oldId = mk('ancien@exemple.com', '1234', 0, null);
  let r = await verify('ancien@exemple.com');
  assert(r.status === 200 && r.json.state === 'login' && r.json.legacyCode === true && r.json.name === 'Emilien' && !r.cookie && r.json.isNew === undefined, 'ancien code : « Bienvenue » + code demandé (legacyCode), aucune session, jamais de création');
  r = await call('POST', '/session/login-password', { proof: r.json.proof, password: '1234' });
  assert(r.status === 200 && r.json.hasPassword === true && r.json.mustChangePassword === true && r.json.noPassword === false && !r.json.isNew, 'ancien code correct : session + migration (mustChangePassword), pas de création');
  const oldCookie = r.cookie;
  r = await call('POST', '/profile/' + oldId + '/set-pin', { pin: NEW }, oldCookie);
  assert(r.status === 401 && verifyPinRecord('1234', db.prepare('SELECT pin FROM users WHERE id = ?').get(oldId).pin), 'garde : changer le code sans l ancien code est refusé, rien n est écrasé');
  r = await call('POST', '/profile/' + oldId + '/set-pin', { pin: NEW, currentPin: '1234' }, oldCookie);
  assert(r.status === 200 && db.prepare('SELECT passwordStrong FROM users WHERE id = ?').get(oldId).passwordStrong === 1, 'migration avec l ancien code : nouveau mot de passe fort enregistré');

  // (b) mot de passe fort : jamais écrasé sans preuve
  const strongId = mk('fort@exemple.com', STRONG, 1, null);
  r = await verify('fort@exemple.com');
  assert(r.status === 200 && r.json.state === 'login' && !r.json.legacyCode && !r.cookie, 'mot de passe fort : « Bienvenue » + mot de passe, pas de session');
  r = await call('POST', '/profile/' + strongId + '/set-pin', { pin: NEW });
  assert(r.status === 401, 'garde : set-pin sans session sur un compte avec mot de passe fort refusé');
  r = await loginPw('fort@exemple.com', STRONG);
  const strongCookie = r.cookie;
  assert(r.status === 200 && r.json.hasPassword === true && r.json.noPassword === false && r.json.mustChangePassword === false, 'mot de passe fort correct : entre dans l app');
  r = await call('POST', '/profile/' + strongId + '/set-pin', { pin: NEW }, strongCookie);
  assert(r.status === 401 && verifyPinRecord(STRONG, db.prepare('SELECT pin FROM users WHERE id = ?').get(strongId).pin), 'garde : session ouverte mais sans mot de passe actuel, set-pin refusé, rien n est écrasé');

  // (d) compte existant sans aucun mot de passe (pin retiré), onboarding terminé, une activité « Test », lié ou non à Apple/Google
  for (const oauth of [false, true]) {
    const email = oauth ? 'sanspin-lie@exemple.com' : 'sanspin@exemple.com';
    const id = mk(email, null, 1, null);
    if (oauth) db.prepare("INSERT INTO user_oauth (provider, sub, userId, createdAt) VALUES ('apple', ?, ?, ?)").run('sub-' + id, id, new Date().toISOString());
    r = await verify(email);
    assert(r.status === 200 && r.json.state === 'choose' && !r.json.isNew && !r.cookie && !!r.json.proof && !r.json.onboardingStep, 'sans mot de passe' + (oauth ? ' (lié)' : '') + ' : compte reconnu (état choose), preuve remise, AUCUNE session');
    const pf = r.json.proof;
    r = await call('POST', '/session/login-password', { proof: pf, password: NEW });
    assert(r.status === 409 && !r.cookie, 'sans mot de passe : login-password refusé (il faut en choisir un)');
    r = await call('POST', '/profile/' + id + '/set-pin', { pin: 'abc', proof: pf });
    assert(r.status === 400 && !r.cookie, 'mot de passe faible refusé');
    r = await call('POST', '/profile/' + id + '/set-pin', { pin: NEW, termsAccepted: true, proof: pf });
    const row = db.prepare('SELECT pin, termsAcceptMethod, passwordStrong FROM users WHERE id = ?').get(id); const ck2 = r.cookie;
    assert(r.status === 200 && !!ck2 && verifyPinRecord(NEW, row.pin) && row.passwordStrong === 1 && row.termsAcceptMethod === 'explicite', 'reprise : mot de passe défini + consentement explicite (case) ; la session naît ici');
    r = await call('GET', '/profile/' + id, null, ck2);
    assert(r.json.hasPassword === true && r.json.needsPassword === false, 'ensuite : mot de passe présent, plus de demande');
    r = await call('POST', '/profile/' + id + '/set-pin', { pin: 'Aa1-autre-mdp-77' }, ck2);
    assert(r.status === 401, 'garde : une fois défini, ne s écrase plus sans l actuel');
  }
  // sans session (UUID connu seulement) : refus
  const lone = mk('seul@exemple.com', null, 1, null);
  r = await call('POST', '/profile/' + lone + '/set-pin', { pin: NEW });
  assert(r.status === 401, 'garde : poser un mot de passe sans preuve du courriel (session) est refusé');

  // (a) compte neuf : création
  r = await verify('neuf@exemple.com');
  assert(r.status === 201 && r.json.isNew === true && r.json.state === 'create' && !r.cookie && r.json.onboardingStep === 'profil', 'courriel inconnu : création, étape profil, aucune session avant le mot de passe');

  // statique : libellés et branches du client
  const pub = path.join(__dirname, '..', 'public');
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8'), app_ = fs.readFileSync(path.join(pub, 'app.js'), 'utf8'), i18n = fs.readFileSync(path.join(pub, 'i18n.js'), 'utf8');
  assert(/bsPwdOpen = function \(noTerms, knownName, title, displayName\)/.test(html) && /Choisissez un mot de passe/.test(html) && /legacyCode/.test(html), 'feuille : titre « Bienvenue {nom}. » + « Choisissez un mot de passe » pour un compte reconnu, ancien code dit dans la vue Bienvenue');
  assert(/p\.isNew !== true && !p\.onboardingStep/.test(app_) && /profile\.onboardingStep \? undefined : profile\.name/.test(app_), 'client : compte reconnu sans mot de passe -> bsPwdOpen avec le prénom (email-verify et démarrage)');
  assert(/"Choisissez un mot de passe": "Choose a password"/.test(i18n) && /"Entrez votre ancien code à chiffres"/.test(i18n), 'traductions EN');
  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nOK');
  process.exit(failed ? 1 : 0);
})();
