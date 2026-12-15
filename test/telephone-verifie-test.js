// Téléphone vérifié (11 déc. 2026) : numéro obligatoire et confirmé par texto à l'étape Détails ; mot de passe oublié par texto SEULEMENT, au numéro vérifié.
// Fournisseur simulé : en test, server/lib/sms.js garde le dernier code dans une boîte (aucun réseau). Usage : node test/telephone-verifie-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-tel-');
process.env.NODE_ENV = 'test';
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-tel-mail-');
const fs = require('fs'), path = require('path'), crypto = require('node:crypto');
const express = require('express');
const db = require('../server/db');
const sms = require('../server/lib/sms');
const { makePinRecord } = require('../server/lib/auth');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }

const app = express(); app.set('trust proxy', 1); let ipN = 0; app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
const PWD = 'Zq7-vitrail-lumen-83', NEW = 'Xk9-fenetre-clair-42';

(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, p, body, cookie, ip) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip || ('10.9.' + Math.floor(++ipN / 200) + '.' + (ipN % 200)), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const mailDir = () => fs.readdirSync(process.env.NOESIS_MAIL_DIR);
  const lastMailCode = (to) => { const f = mailDir().sort().map((n) => JSON.parse(fs.readFileSync(path.join(process.env.NOESIS_MAIL_DIR, n), 'utf8'))).filter((m) => m.to === to); return f.length ? (f[f.length - 1].text.match(/\b(\d{6})\b/) || [])[1] : null; };
  const emailProof = async (email) => { await call('POST', '/email-code', { email }); return call('POST', '/email-verify', { email, code: lastMailCode(email), lang: 'fr', v: 2 }); };
  const wrong = (c) => (c === '000000' ? '000001' : '000000');
  // Compte neuf : courriel -> mot de passe (+ consentement) -> arrivée à l'étape Profil, session posée par set-pin.
  async function arrive(email) {
    const r = await emailProof(email);
    const sp = await call('POST', '/profile/' + r.json.id + '/set-pin', { pin: PWD, termsAccepted: true, proof: r.json.proof });
    return { id: r.json.id, cookie: sp.cookie, proof: r.json.proof };
  }

  // 1. Arrivée Profil -> Détails (numéro vérifié) -> Mon IA -> Activités
  const A = await arrive('arrivee@exemple.com');
  assert(!!A.cookie, '1 compte neuf : session posée par le mot de passe');
  assert((await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudiant' }, A.cookie)).json.onboardingStep === 'details', '1 Profil -> Détails');
  let r = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Camille' }, A.cookie);
  assert(r.status === 400 && r.json.needsPhone === true && db.prepare('SELECT onboardingStep FROM users WHERE id = ?').get(A.id).onboardingStep === 'details', '1 Détails sans numéro vérifié : refusé, étape inchangée');
  r = await call('POST', '/profile/phone-code', { phone: '514 555-0101' });
  assert(r.status === 401, '1 code demandé sans session : refusé');
  r = await call('POST', '/profile/phone-code', { phone: '12345' }, A.cookie);
  assert(r.status === 400, '1 numéro invalide : refusé');
  r = await call('POST', '/profile/phone-code', { phone: '514 555-0101' }, A.cookie);
  assert(r.status === 200 && JSON.stringify(r.json) === '{"ok":true}', '1 code envoyé par texto (réponse sans le code)');
  const c1 = sms.testLastCode('+15145550101');
  assert(/^[0-9]{6}$/.test(c1 || ''), '1 le code est à 6 chiffres (boîte de test)');
  r = await call('POST', '/profile/phone-verify', { phone: '5145550101', code: wrong(c1) }, A.cookie);
  assert(r.status === 401 && !db.prepare('SELECT phoneVerifiedAt FROM users WHERE id = ?').get(A.id).phoneVerifiedAt, '1 mauvais code : refusé, numéro non vérifié');
  r = await call('POST', '/profile/phone-verify', { phone: '5145550101', code: c1 }, A.cookie);
  const urow = db.prepare('SELECT phone, phoneVerifiedAt FROM users WHERE id = ?').get(A.id);
  assert(r.status === 200 && urow.phone === '+15145550101' && !!urow.phoneVerifiedAt && r.json.phoneVerified === true, '1 bon code : numéro gardé en format international, vérification datée');
  assert((await call('POST', '/profile/phone-verify', { phone: '5145550101', code: c1 }, A.cookie)).status === 401, '1 le code est à usage unique');
  assert((await call('GET', '/profile/' + A.id, null, A.cookie)).json.phoneVerified === true, '1 le profil rapporte le numéro vérifié');
  assert((await call('PUT', '/profile/onboarding', { step: 'details', name: 'Camille' }, A.cookie)).json.onboardingStep === 'faceid', '1 Détails (numéro vérifié) -> Face ID');
  assert((await call('PUT', '/profile/onboarding', { step: 'faceid' }, A.cookie)).json.onboardingStep === 'ia', '1 Face ID -> Mon IA');
  assert((await call('PUT', '/profile/onboarding', { step: 'ia' }, A.cookie)).json.onboardingStep === 'activites', '1 Mon IA -> Activités');
  assert((await call('PUT', '/profile/onboarding', { step: 'activites' }, A.cookie)).json.onboardingStep === null, '1 Activités -> terminé');

  // 2. Expiration, essais, usage unique
  const B = await arrive('essais@exemple.com');
  await call('POST', '/profile/phone-code', { phone: '+1 514 555 0102' }, B.cookie);
  const c2 = sms.testLastCode('+15145550102');
  db.prepare("UPDATE sms_codes SET expiresAt = ? WHERE key = 'verify:+15145550102'").run(new Date(Date.now() - 1000).toISOString());
  assert((await call('POST', '/profile/phone-verify', { phone: '+15145550102', code: c2 }, B.cookie)).status === 401, '2 code expiré (10 min) : refusé');
  await call('POST', '/profile/phone-code', { phone: '+15145550102' }, B.cookie);
  const c2b = sms.testLastCode('+15145550102');
  for (let i = 0; i < 5; i++) await call('POST', '/profile/phone-verify', { phone: '+15145550102', code: wrong(c2b) }, B.cookie, '10.77.0.' + i);
  assert((await call('POST', '/profile/phone-verify', { phone: '+15145550102', code: c2b }, B.cookie, '10.77.0.9')).status === 401 && !db.prepare('SELECT phoneVerifiedAt FROM users WHERE id = ?').get(B.id).phoneVerifiedAt, '2 cinq essais ratés : le code est détruit, même le bon est refusé');

  // 3. Limites d'envoi : 5 par heure et par numéro, 20 par heure et par IP
  const send = async (ph, ip, acc) => { try { await sms.send(ph, 'verify', ip, Date.now(), acc); return 200; } catch (e) { return e.status; } };
  const lim = [];
  for (let i = 0; i < 6; i++) lim.push(await send('+15145550103', '10.88.0.1', 'compte-n' + i)); // comptes différents : seule la limite du numéro joue
  assert(lim.slice(0, 5).every((x) => x === 200) && lim[5] === 429, '3 par numéro : 5 envois, le 6e refusé (429)');
  const ipRes = [];
  for (let i = 0; i < 21; i++) ipRes.push(await send('+1514555' + String(2000 + i), '10.88.0.2', 'compte-i' + i)); // numéros et comptes différents : seule la limite de l'IP joue
  assert(ipRes.slice(0, 20).every((x) => x === 200) && ipRes[20] === 429, '3 par IP : 20 envois, le 21e refusé (429)');

  // 3b. Limite par compte sur la vérification du numéro : 5 par heure
  const E = await arrive('pumping@exemple.com');
  const pr = [];
  for (let i = 0; i < 6; i++) pr.push((await call('POST', '/profile/phone-code', { phone: '+151455530' + String(10 + i) }, E.cookie)).status);
  assert(pr.slice(0, 5).every((x) => x === 200) && pr[5] === 429, '3b par compte : 5 envois par heure (numéros différents), le 6e refusé (429)');
  // un jour : 10 au plus, même en laissant passer l'heure
  const t0 = Date.now() + 5 * 3600 * 1000; let dayRes = [];
  for (let i = 0; i < 11; i++) { try { await sms.send('+15145554' + String(100 + i), 'verify', '10.55.0.1', t0 + i * 20 * 60 * 1000, 'compte-jour'); dayRes.push(200); } catch (e) { dayRes.push(e.status); } }
  assert(dayRes.slice(0, 10).every((x) => x === 200) && dayRes[10] === 429, '3b par compte : 10 envois par jour (5 par heure respectés), le 11e refusé');

  // 4. Décision d'Émilien (15 déc. 2026) : un numéro déjà vérifié sur un autre compte peut servir aussi à celui-ci
  await call('POST', '/profile/phone-code', { phone: '+15145550101' }, B.cookie);
  r = await call('POST', '/profile/phone-verify', { phone: '+15145550101', code: sms.testLastCode('+15145550101') }, B.cookie);
  assert(r.status === 200 && r.json.phoneVerified === true, '4 numéro déjà vérifié ailleurs : accepté (un numéro peut servir à plusieurs comptes)');

  // 5. Mot de passe oublié par texto : seul chemin, aucun courriel
  const idP = A.id;
  const mailsBefore = mailDir().length;
  const login = await emailProof('arrivee@exemple.com');
  assert(login.json.state === 'login', '5 compte identifié par le code courriel : état login');
  const mailsAfterId = mailDir().length;
  const oldCookie = (await call('POST', '/session/login-password', { proof: login.json.proof, password: PWD })).cookie;
  assert(!!oldCookie && (await call('GET', '/session/me', null, oldCookie)).json.userId === idP, '5 un autre appareil est connecté');
  const login2 = await emailProof('arrivee@exemple.com');
  // Numéro saisi : il doit correspondre au numéro vérifié ; réponse identique sinon, aucun texto, aucun indice
  assert((await call('POST', '/password/forgot-sms', { proof: login2.json.proof })).status === 400, '5 numéro non saisi : refusé (400)');
  assert((await call('POST', '/password/forgot-sms', { proof: login2.json.proof, phone: 'abc' })).status === 400, '5 numéro mal formé : refusé (400)');
  const before0101 = sms.testLastCode('+15145550101');
  const good = await call('POST', '/password/forgot-sms', { proof: login2.json.proof, phone: '+1 (514) 555-0999' });
  assert(good.status === 200 && JSON.stringify(good.json) === '{"ok":true}' && !good.cookie && sms.testLastCode('+15145550999') === null && sms.testLastCode('+15145550101') === before0101, '5 faux numéro : même réponse « envoyé », aucun texto (ni au faux numéro ni au vrai)');
  r = await call('POST', '/password/forgot-sms', { proof: login2.json.proof, phone: '(514) 555-0101' });
  assert(r.status === 200 && JSON.stringify(r.json) === JSON.stringify(good.json) && !r.cookie && !/0101/.test(JSON.stringify(r.json)), '5 bon numéro (autre mise en forme, comparé en E.164) : réponse identique, jamais d\'indice sur le numéro enregistré');
  assert(sms.testLastCode('+15145550101') !== before0101, '5 bon numéro : un nouveau code est parti');
  assert(mailDir().length === mailsAfterId + 1 && mailsAfterId > mailsBefore, '5 aucun courriel de réinitialisation (seulement le code d\'identification redemandé)');
  const c5 = sms.testLastCode('+15145550101');
  assert(/^[0-9]{6}$/.test(c5 || ''), '5 le bon numéro a bien reçu un code');
  assert((await call('POST', '/password/reset-sms-verify', { proof: login2.json.proof, code: wrong(c5) })).status === 401, '5 mauvais code : refusé');
  r = await call('POST', '/password/reset-sms-verify', { proof: login2.json.proof, code: c5 });
  assert(r.status === 200 && !r.cookie && !!r.json.resetToken, '5 bon code : jeton, aucune session');
  const rt = r.json.resetToken;
  r = await call('POST', '/password/reset-sms', { resetToken: rt, password: NEW });
  assert(r.status === 200 && !!r.cookie && r.json.id === idP, '5 nouveau mot de passe : session ouverte');
  assert(!(await call('GET', '/session/me', null, oldCookie)).json.userId, '5 l\'autre appareil est déconnecté (session invalidée)');
  assert((await call('GET', '/session/me', null, r.cookie)).json.userId === idP, '5 le nouvel appareil reste connecté');
  assert((await call('POST', '/password/reset-sms', { resetToken: rt, password: NEW })).status === 401, '5 le jeton est à usage unique');
  const login3 = await emailProof('arrivee@exemple.com');
  assert((await call('POST', '/session/login-password', { proof: login3.json.proof, password: NEW })).status === 200, '5 le nouveau mot de passe fonctionne');
  assert((await call('POST', '/password/forgot-code', { email: 'arrivee@exemple.com' })).status === 404 && (await call('POST', '/password/reset-code', { email: 'arrivee@exemple.com', code: '123456' })).status === 404, '5 plus de code par courriel pour le mot de passe oublié (routes retirées)');

  // 5b. Aucune route ne permet de refaire un mot de passe avec le courriel seul
  for (const [u, b] of [['/password/forgot', { email: 'arrivee@exemple.com' }], ['/password/reset', { token: 'x'.repeat(30), password: NEW }], ['/password/forgot-code', { email: 'arrivee@exemple.com' }], ['/password/reset-code', { email: 'arrivee@exemple.com', code: '123456', password: NEW }]]) {
    assert((await call('POST', u, b)).status === 404, '5b ' + u + ' : route absente (404), plus de réinitialisation par courriel');
  }
  assert(!fs.existsSync(path.join(__dirname, '..', 'server', 'routes', 'passwordreset.js')) && !fs.existsSync(path.join(__dirname, '..', 'server', 'lib', 'passwordreset.js')), '5b fichiers du lien par courriel supprimés');
  assert(!/\?reset=|resetPwd|onbForgot/.test(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8')), '5b plus de traitement client du paramètre ?reset=');

  // 5c. Limites identiques pour un faux et un bon numéro : 5 par heure et par compte (20 par heure et par IP et 5 par numéro : voir 3)
  const C = await arrive('limites@exemple.com'); db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(C.id);
  db.prepare("UPDATE users SET phone = '+15145550166', phoneVerifiedAt = ? WHERE id = ?").run(new Date().toISOString(), C.id);
  const pc = (await emailProof('limites@exemple.com')).json.proof;
  const lr = [];
  for (let i = 0; i < 5; i++) lr.push(await call('POST', '/password/forgot-sms', { proof: pc, phone: '+151455509' + String(10 + i) }));
  assert(lr.every((x) => x.status === 200 && JSON.stringify(x.json) === '{"ok":true}'), '5c cinq faux numéros : toujours la même réponse');
  const sixBad = await call('POST', '/password/forgot-sms', { proof: pc, phone: '+15145550920' });
  const sixGood = await call('POST', '/password/forgot-sms', { proof: pc, phone: '+15145550166' });
  assert(sixBad.status === 429 && sixGood.status === 429 && sixBad.json.error === sixGood.json.error, '5c le 6e envoi est refusé (429) avec le même message, que le numéro soit faux ou bon : la limite par compte compte les deux');
  assert(sms.testLastCode('+15145550166') === null, '5c aucun texto n\'est parti pour le vrai numéro');
  const pn = [];
  const D = await arrive('numero@exemple.com'); db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(D.id);
  db.prepare("UPDATE users SET phone = '+15145550177', phoneVerifiedAt = NULL WHERE id = ?").run(D.id);
  db.prepare("UPDATE users SET phone = '+15145550188', phoneVerifiedAt = ? WHERE id = ?").run(new Date().toISOString(), D.id);
  const pd = (await emailProof('numero@exemple.com')).json.proof;
  for (let i = 0; i < 6; i++) pn.push((await call('POST', '/password/forgot-sms', { proof: pd, phone: '+15145550188' })).status);
  assert(pn.slice(0, 5).every((x) => x === 200) && pn[5] === 429, '5c bon numéro : 5 envois par heure, le 6e refusé');

  // 6. Compte ancien sans numéro vérifié : pas de réinitialisation, pas de fuite, aucun envoi
  const oldId = crypto.randomUUID();
  db.prepare("INSERT INTO users (id,name,lastName,phone,email,color,createdAt,pin,theme,shareProfile,lang,passwordStrong,onboardingStep,termsAcceptMethod) VALUES (?,?,?,?,?,?,?,?,'dark',1,'fr',1,NULL,'explicite')").run(oldId, 'Vieux', null, '5145550177', 'ancien@exemple.com', '#9C8CC8', new Date().toISOString(), makePinRecord(PWD));
  const lo = await emailProof('ancien@exemple.com');
  r = await call('POST', '/password/forgot-sms', { proof: lo.json.proof, phone: '5145550177' });
  assert(r.status === 409 && r.json.error === 'Contactez l’assistance.' && !r.cookie && sms.testLastCode('+15145550177') === null, '6 compte ancien sans numéro vérifié : « Contactez l\'assistance », aucun texto, aucun contournement par courriel');
  const lg = await call('POST', '/session/login-password', { proof: lo.json.proof, password: PWD });
  assert(lg.status === 200 && lg.json.phoneVerified === false, '6 sa connexion rapporte phoneVerified:false (le client demande « Vérifiez votre numéro »)');
  // Identification absente ou fausse : même réponse, aucun envoi
  const x1 = await call('POST', '/password/forgot-sms', { proof: 'faux.jeton' });
  const x2 = await call('POST', '/password/forgot-sms', {});
  assert(x1.status === 401 && x2.status === 401 && JSON.stringify(x1.json) === JSON.stringify(x2.json), '6 sans identification : même refus, aucune énumération');
  // Un compte ancien vérifie son numéro à la connexion (même route), puis peut refaire son mot de passe par texto
  await call('POST', '/profile/phone-code', { phone: '5145550177' }, lg.cookie);
  r = await call('POST', '/profile/phone-verify', { phone: '5145550177', code: sms.testLastCode('+15145550177') }, lg.cookie);
  assert(r.status === 200 && db.prepare('SELECT phone FROM users WHERE id = ?').get(oldId).phone === '+15145550177', '6 vérification à la connexion : numéro mémorisé en format international');

  // 7. Changer de numéro dans le profil retire la vérification
  const cur = await call('GET', '/profile/' + oldId, null, lg.cookie);
  r = await call('PUT', '/profile/' + oldId, { name: 'Vieux', lastName: cur.json.lastName || 'Nom', phone: '+15145550177', email: 'ancien@exemple.com' }, lg.cookie);
  assert(r.status === 200 && !!db.prepare('SELECT phoneVerifiedAt FROM users WHERE id = ?').get(oldId).phoneVerifiedAt, '7 même numéro enregistré : toujours vérifié');
  r = await call('PUT', '/profile/' + oldId, { name: 'Vieux', lastName: cur.json.lastName || 'Nom', phone: '+15145550188', email: 'ancien@exemple.com' }, lg.cookie);
  assert(r.status === 200 && !db.prepare('SELECT phoneVerifiedAt FROM users WHERE id = ?').get(oldId).phoneVerifiedAt, '7 autre numéro enregistré : la vérification est retirée');

  // 8. Hors test, sans fournisseur : échec propre, jamais de code montré
  const save = { n: process.env.NODE_ENV, t: process.env.NOESIS_SMS_TEST };
  process.env.NODE_ENV = 'production'; delete process.env.NOESIS_SMS_TEST;
  for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_VERIFY_SERVICE_SID']) delete process.env[k];
  let err = null; try { await sms.send('+15145550199', 'reset', '1.2.3.4'); } catch (e) { err = e; }
  assert(err && err.status === 503 && err.message === 'Service indisponible.' && sms.testLastCode('+15145550199') === null, '8 staging/production sans variables : « Service indisponible. », aucun code');
  process.env.NODE_ENV = save.n; if (save.t !== undefined) process.env.NOESIS_SMS_TEST = save.t;

  // 9. Pas de code par courriel et pas de code affiché côté client dans l'interface
  const pub = path.join(__dirname, '..', 'public');
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8'), app_ = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
  assert(/id="bsPhoneView"/.test(html) && /id="bsPhone"[^>]*type="tel"|type="tel"[^>]*id="bsPhone"/.test(html) && /Entrez le code'/.test(html) && /forgot-sms/.test(html) && /reset-sms-verify/.test(html) && /reset-sms'/.test(html) && !/forgot-code|reset-code/.test(html), '9 la feuille : « Mot de passe oublié » passe par le texto (forgot-sms, reset-sms-verify, reset-sms), plus de route courriel');
  assert(/id="onbDetailPhone"/.test(html) && /id="onbPhoneCode"/.test(html) && /class="bsOtp" id="onbPhoneOtp"/.test(html) && html.includes('id="onbSheetPhone"'), '9 Détails : champ du numéro et 6 cases (même composant bsOtp que le code courriel)');
  assert(/phone-code/.test(app_) && /phone-verify/.test(app_) && /onbPhoneOnlyStart/.test(app_) && /phoneVerified === false/.test(app_), '9 le client demande le code, le vérifie, et propose « Vérifiez votre numéro » aux anciens comptes');
  assert(!/bsBack'\)\.hidden = false/.test(html) && /\$b\('bsBack'\)\.hidden = bsReset/.test(html), '9 code du mot de passe oublié : un seul lien (« Changer de courriel » masqué)');

  srv.close();
  console.log(failed ? 'ÉCHEC : ' + failed : 'OK');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
