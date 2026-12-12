// Reprise d'un compte dont l'arrivée est inachevée (12 déc. 2026) : « Mot de passe oublié » = texto seulement ; la personne recommence par « Commencer » (même courriel, code, NOUVEAU mot de passe).
// Un compte TERMINÉ (numéro vérifié) ne peut JAMAIS être écrasé par un simple code courriel. Usage : node test/reprise-compte-inacheve-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-reprise-');
process.env.NODE_ENV = 'test';
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-reprise-mail-');
const fs = require('fs'), path = require('path');
const express = require('express');
const db = require('../server/db');
const { verifyPinRecord } = require('../server/lib/auth');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
const app = express(); app.set('trust proxy', 1); let ipN = 0; app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
const OLD = 'Zq7-vitrail-lumen-83', NEW = 'Xk9-fenetre-clair-42';
(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, p, body, cookie) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.7.' + Math.floor(++ipN / 200) + '.' + (ipN % 200), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const lastCode = (to) => { const f = fs.readdirSync(process.env.NOESIS_MAIL_DIR).sort().map((n) => JSON.parse(fs.readFileSync(path.join(process.env.NOESIS_MAIL_DIR, n), 'utf8'))).filter((m) => m.to === to); return f.length ? (f[f.length - 1].text.match(/\b(\d{6})\b/) || [])[1] : null; };
  const emailProof = async (email) => { await call('POST', '/email-code', { email }); return call('POST', '/email-verify', { email, code: lastCode(email), lang: 'fr', v: 2 }); };
  const pinOf = (id) => db.prepare('SELECT pin FROM users WHERE id = ?').get(id).pin;

  // Compte inachevé : arrivée jusqu'à Profil, ancien mot de passe, ancienne session.
  const email = 'inacheve@exemple.com';
  let r = await emailProof(email);
  const id = r.json.id;
  r = await call('POST', '/profile/' + id + '/set-pin', { pin: OLD, termsAccepted: true, proof: r.json.proof });
  const oldCookie = r.cookie;
  assert(r.status === 200 && r.json.onboardingStep === 'profil', 'départ : compte inachevé à l\'étape profil');
  assert((await call('GET', '/profile/' + id, null, oldCookie)).json.hasPassword === true, 'ancienne session valide avant la reprise');
  db.prepare("UPDATE users SET onboardingStep = 'details', phone = '+15145550101' WHERE id = ?").run(id); // numéro saisi mais NON vérifié

  const p1 = await emailProof(email);
  assert(p1.status === 200 && p1.json.state === 'create' && p1.json.onboardingStep === 'profil' && p1.json.termsExplicit === false && !p1.cookie, 'même courriel + code : écran « Créez » (state create), consentement à refaire, aucune session');
  // Mot de passe oublié : réponse identique à un numéro inconnu, aucun texto.
  const sms = require('../server/lib/sms');
  const f1 = await call('POST', '/password/forgot-sms', { proof: p1.json.proof, phone: '+15145550101' });
  const f2 = await call('POST', '/password/forgot-sms', { proof: p1.json.proof, phone: '+15145559999' });
  assert(f1.status === 200 && f2.status === 200 && JSON.stringify(f1.json) === JSON.stringify(f2.json) && f1.json.noPhone === undefined, 'mot de passe oublié sur compte inachevé : réponse identique à un numéro inconnu (pas de noPhone)');
  assert(!sms.testLastCode || !sms.testLastCode('+15145550101', 'reset'), 'aucun texto envoyé');
  r = await call('POST', '/password/reset-sms-verify', { proof: p1.json.proof, code: '123456' });
  assert(r.status === 401, 'aucun code texto valide possible');

  r = await call('POST', '/profile/' + id + '/set-pin', { pin: NEW, proof: p1.json.proof });
  assert(r.status === 400 && verifyPinRecord(OLD, pinOf(id)), 'sans acceptation des conditions : refusé, ancien mot de passe intact');
  r = await call('POST', '/profile/' + id + '/set-pin', { pin: NEW, termsAccepted: true }, oldCookie);
  assert(r.status === 401 && verifyPinRecord(OLD, pinOf(id)), 'session seule sans preuve ni ancien mot de passe : refusé');

  db.prepare("INSERT INTO user_passkeys (userId, credentialId, publicKey, counter, transports, createdAt) VALUES (?, 'cred-x', 'pk', 0, '', ?)").run(id, new Date().toISOString());
  r = await call('POST', '/profile/' + id + '/set-pin', { pin: NEW, termsAccepted: true, proof: p1.json.proof });
  assert(r.status === 200 && r.json.onboardingStep === 'profil' && !!r.cookie, 'set-pin avec preuve : nouveau mot de passe, étape remise à profil, nouvelle session');
  assert(verifyPinRecord(NEW, pinOf(id)) && !verifyPinRecord(OLD, pinOf(id)), 'nouveau mot de passe valide, ancien invalide');
  assert(db.prepare('SELECT termsAcceptMethod FROM users WHERE id = ?').get(id).termsAcceptMethod === 'explicite', 'consentements ré-acceptés (explicite)');
  assert((await call('GET', '/profile/' + id, null, oldCookie)).json.hasPassword === undefined, 'ancienne session révoquée (vue publique seulement)');
  assert(db.prepare('SELECT COUNT(*) n FROM user_passkeys WHERE userId = ?').get(id).n === 0, 'anciennes clés d\'accès retirées');
  const lp = await emailProof(email);
  r = await call('POST', '/session/login-password', { proof: lp.json.proof, password: OLD });
  assert(r.status === 401, 'connexion avec l\'ancien mot de passe refusée');

  // Compte TERMINÉ (numéro vérifié) : jamais écrasé.
  for (const step of [null, 'details', 'profil']) {
    const mail = 'termine' + (step || 'fini') + '@exemple.com';
    let v = await emailProof(mail);
    const tid = v.json.id;
    await call('POST', '/profile/' + tid + '/set-pin', { pin: OLD, termsAccepted: true, proof: v.json.proof });
    db.prepare('UPDATE users SET phone = ?, phoneVerifiedAt = ?, onboardingStep = ? WHERE id = ?').run('+1514555' + (1000 + ipN), new Date().toISOString(), step, tid);
    v = await emailProof(mail);
    assert(v.status === 200 && v.json.state === 'login' && !v.cookie, 'compte terminé (' + (step || 'fini') + ') : état login, jamais « Créez »');
    assert(v.json.phoneVerified === true, 'compte terminé : phoneVerified vrai (le lien « Mot de passe oublié » reste)');
    r = await call('POST', '/profile/' + tid + '/set-pin', { pin: NEW, termsAccepted: true, proof: v.json.proof });
    assert(r.status === 401 && verifyPinRecord(OLD, pinOf(tid)), 'compte terminé (' + (step || 'fini') + ') : set-pin avec preuve courriel refusé, mot de passe intact');
  }
  // Compte ancien sans numéro vérifié, arrivée finie (étape vide) : protégé aussi.
  let v = await emailProof('ancien-vide@exemple.com');
  await call('POST', '/profile/' + v.json.id + '/set-pin', { pin: OLD, termsAccepted: true, proof: v.json.proof });
  db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(v.json.id);
  v = await emailProof('ancien-vide@exemple.com');
  r = await call('POST', '/profile/' + v.json.id + '/set-pin', { pin: NEW, termsAccepted: true, proof: v.json.proof });
  assert(v.json.phoneVerified === false, 'compte sans numéro vérifié : phoneVerified faux (pas de « Mot de passe oublié » à l’écran)');
  assert(v.json.state === 'login' && r.status === 401 && verifyPinRecord(OLD, pinOf(v.json.id)), 'compte ancien sans numéro vérifié, arrivée finie : protégé (login, set-pin refusé)');
  const fo = await call('POST', '/password/forgot-sms', { proof: v.json.proof, phone: '+15145550123' });
  assert(fo.status === 409 && fo.json.noPhone === true, 'ce compte-là garde « Contactez l\'assistance »');

  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTout passe.');
  process.exit(failed ? 1 : 0);
})();
