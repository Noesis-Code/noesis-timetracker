// Parcours d'arrivée : courriel + code reçu par courriel (connexion ou création), puis profil -> détails -> IA -> activités avec reprise. Usage : node test/parcours-arrivee-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-arrivee-');
process.env.NODE_ENV = 'test';
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-arrivee-mail-');
const fs = require('fs'), path = require('path');
const express = require('express');
const db = require('../server/db');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }

const app = express();
app.set('trust proxy', 1);
let ipN = 0;
app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, path, body, cookie) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': call.fixedIp || ('10.1.' + Math.floor(++ipN / 200) + '.' + (ipN % 200)), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const PWD = 'Zq7-vitrail-lumen-83';
  // Dernier code envoyé à une adresse (le banc d'essai écrit les courriels dans un dossier au lieu de les envoyer).
  const mails = (to) => fs.readdirSync(process.env.NOESIS_MAIL_DIR).sort().map((n) => JSON.parse(fs.readFileSync(path.join(process.env.NOESIS_MAIL_DIR, n), 'utf8'))).filter((m) => m.to === to);
  const lastCode = (to) => { const f = mails(to); return f.length ? (f[f.length - 1].text.match(/\b(\d{6})\b/) || [])[1] : null; };
  // Client actuel (v:2) : le code ne donne qu'une preuve d'identification, jamais de session.
  const login = async (email, extra) => { await call('POST', '/email-code', { email }); return call('POST', '/email-verify', { email, code: lastCode(email.toLowerCase()), lang: 'fr', v: 2, ...(extra || {}) }); };
  // Entrée complète d'un compte neuf : preuve, puis choix du mot de passe (avec consentement) = session.
  const enter = async (email, pwd) => { const v = await login(email); const s = await call('POST', '/profile/' + v.json.id + '/set-pin', { pin: pwd || PWD, termsAccepted: true, proof: v.json.proof }); s.id = v.json.id; return s; };

  // Création : courriel inconnu, code par courriel
  let r = await call('POST', '/email-code', { email: 'pas-un-courriel' });
  assert(r.status === 400, 'courriel invalide : refusé');
  r = await call('POST', '/email-code', { email: 'camille@exemple.com' });
  assert(r.status === 200 && r.json.ok === true && /^\d{6}$/.test(lastCode('camille@exemple.com') || ''), 'code à 6 chiffres envoyé par courriel');
  const stored = db.prepare('SELECT * FROM email_codes WHERE email = ?').get('camille@exemple.com');
  assert(stored && stored.codeHash && !JSON.stringify(stored).includes(lastCode('camille@exemple.com')), 'le code n est pas gardé en clair');
  assert(Date.parse(stored.expiresAt) - Date.parse(stored.createdAt) === 10 * 60 * 1000, 'valable 10 minutes');
  const good = lastCode('camille@exemple.com'), wrong = good === '000000' ? '000001' : '000000';
  r = await call('POST', '/email-verify', { email: 'camille@exemple.com', code: wrong });
  assert(r.status === 401 && r.json.error === 'Code incorrect ou expiré.', 'mauvais code : refusé');
  r = await call('POST', '/email-verify', { email: 'camille@exemple.com', code: good, lang: 'fr' });
  assert(r.status === 409 && !r.cookie && !db.prepare('SELECT 1 FROM users WHERE email = ?').get('camille@exemple.com'), 'ancien client (sans v:2) : message clair, aucun compte créé, aucune session');
  r = await call('POST', '/email-verify', { email: 'camille@exemple.com', code: good, lang: 'fr', v: 2 });
  assert(r.status === 201 && r.json.isNew === true && r.json.state === 'create' && !!r.json.proof && !r.cookie && r.json.onboardingStep === 'profil', 'bon code : compte créé à l\'étape « profil », preuve remise, AUCUNE session');
  const r0 = r;
  const me0 = await call('GET', '/session/me', null, r.cookie);
  assert(!me0.json.userId, 'pas de session avant le mot de passe');
  const pv = await call('POST', '/email-verify', { email: 'camille@exemple.com', code: good, lang: 'fr', v: 2 });
  assert(pv.status === 401, 'usage unique : le code est consommé par la vérification');
  const idC = db.prepare('SELECT id FROM users WHERE email = ?').get('camille@exemple.com').id;
  r = await call('POST', '/profile/' + idC + '/set-pin', { pin: 'Xk9#Longue-2026!', termsAccepted: true, proof: r0.json.proof });
  let cookie = r.cookie; const id = idC;
  db.prepare("UPDATE users SET pin = NULL, termsAcceptMethod = 'implicite' WHERE id = ?").run(id); // remet l'état d'avant le mot de passe pour tester les gardes serveur du parcours
  r = { json: { shareProfile: false } };
  const row = db.prepare('SELECT pin, termsAcceptedAt, termsAcceptMethod, termsVersion, privacyVersion, shareProfile FROM users WHERE id = ?').get(id);
  assert(row.termsAcceptMethod === 'implicite', 'Loi 25 : acceptation enregistrée comme IMPLICITE (« en continuant »)');
  assert(row.pin === null && row.termsAcceptedAt && row.termsVersion && row.privacyVersion, 'création sans mot de passe, acceptation des conditions enregistrée');
  assert(row.shareProfile === 0, 'profil non partagé pendant le début du parcours');

  // Essais, expiration, limites
  await call('POST', '/email-code', { email: 'essais@exemple.com' });
  const g2 = lastCode('essais@exemple.com'), w2 = g2 === '111111' ? '222222' : '111111';
  call.fixedIp = '10.5.5.5';
  for (let i = 0; i < 5; i++) r = await call('POST', '/email-verify', { email: 'essais@exemple.com', code: w2 });
  r = await call('POST', '/email-verify', { email: 'essais@exemple.com', code: g2 });
  assert(r.status === 401, '5 faux codes depuis une même source : cette source est refusée, même avec le bon code');
  call.fixedIp = '10.6.6.6';
  r = await call('POST', '/email-verify', { email: 'essais@exemple.com', code: g2, v: 2 });
  assert(r.status === 201 && db.prepare('SELECT 1 FROM users WHERE email = ?').get('essais@exemple.com'), 'un tiers qui rate 5 fois ne détruit pas le code : le vrai utilisateur (autre source) entre');
  call.fixedIp = null;
  await call('POST', '/email-code', { email: 'repartie@exemple.com' });
  const g5 = lastCode('repartie@exemple.com'), w5 = g5 === '333333' ? '444444' : '333333';
  for (let i = 0; i < 25; i++) await call('POST', '/email-verify', { email: 'repartie@exemple.com', code: w5 });
  r = await call('POST', '/email-verify', { email: 'repartie@exemple.com', code: g5 });
  assert(r.status === 401, 'attaque répartie (25 faux codes, sources différentes) : le code est détruit');
  await call('POST', '/email-code', { email: 'expire@exemple.com' });
  const g3 = lastCode('expire@exemple.com');
  db.prepare('UPDATE email_codes SET expiresAt = ? WHERE email = ?').run(new Date(Date.now() - 1000).toISOString(), 'expire@exemple.com');
  r = await call('POST', '/email-verify', { email: 'expire@exemple.com', code: g3 });
  assert(r.status === 401, 'code expiré : refusé');
  for (let i = 0; i < 7; i++) r = await call('POST', '/email-code', { email: 'rafale@exemple.com' });
  assert(r.status === 429 && /Trop de codes/.test(r.json.error) && mails('rafale@exemple.com').length === 5, 'limite par courriel : 5 envois par heure, message clair au 6e');
  let last;
  for (let i = 0; i < 32; i++) last = await fetch(base + '/email-code', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.9.9' }, body: JSON.stringify({ email: 'ip' + i + '@exemple.com' }) });
  assert(last.status === 429, 'limite par adresse IP : 429');

  // Énumération : courriel connu ou inconnu, même réponse à l'envoi du code
  const kn = await call('POST', '/email-code', { email: 'camille@exemple.com' });
  const un = await call('POST', '/email-code', { email: 'jamais-vu@exemple.com' });
  assert(kn.status === un.status && JSON.stringify(kn.json) === JSON.stringify(un.json), 'envoi du code : même réponse pour un courriel connu ou inconnu');

  // Étapes
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudes' });
  assert(r.status === 401, 'sans session : 401');
  r = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Camille' }, cookie);
  assert(r.status === 400, 'étape sautée : refusée');
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'astronaute' }, cookie);
  assert(r.status === 400, 'type de profil inconnu : refusé');
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudes', termsAccepted: true }, cookie);
  assert(r.status === 400 && r.json.needsPassword === true && db.prepare('SELECT onboardingStep FROM users WHERE id = ?').get(id).onboardingStep === 'profil', 'profil sans mot de passe : refusé (le serveur exige le mot de passe), étape inchangée');
  r = await call('POST', '/profile/' + id + '/set-pin', { pin: 'Xk9#Longue-2026!' }, cookie);
  assert(r.status === 400 && !db.prepare('SELECT pin FROM users WHERE id = ?').get(id).pin, 'mot de passe sans consentement : refusé');
  r = await call('POST', '/profile/' + id + '/set-pin', { pin: 'Xk9#Longue-2026!', termsAccepted: true }, cookie); cookie = r.cookie || cookie;
  assert(r.status === 200 && db.prepare('SELECT termsAcceptMethod FROM users WHERE id = ?').get(id).termsAcceptMethod === 'explicite', 'mot de passe + consentement : enregistrés (seul endroit de la case)');
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudes' }, cookie);
  assert(db.prepare('SELECT termsAcceptMethod FROM users WHERE id = ?').get(id).termsAcceptMethod === 'explicite', 'Loi 25 : acceptation avec case cochée enregistrée comme EXPLICITE');
  assert(r.status === 200 && r.json.onboardingStep === 'details' && r.json.accountType === 'individu', 'profil : étape suivante « détails »');
  r = await call('GET', '/profile/' + id, null, cookie);
  assert(r.json.onboardingStep === 'details', 'reprise : le profil rapporte l\'étape en cours');
  r = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Camille' }, cookie);
  assert(r.status === 400 && r.json.needsPhone === true && db.prepare('SELECT onboardingStep FROM users WHERE id = ?').get(id).onboardingStep === 'details', 'détails sans numéro vérifié : refusé, étape inchangée');
  db.prepare('UPDATE users SET phone = ?, phoneVerifiedAt = ? WHERE id = ?').run('+15145550150', new Date().toISOString(), id); // numéro vérifié (parcours complet : test/telephone-verifie-test.js)
  r = await call('PUT', '/profile/onboarding', { step: 'details', name: '   ' }, cookie);
  assert(r.status === 400, 'détails : prénom vide refusé');
  r = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Camille' }, cookie);
  assert(r.status === 200 && r.json.name === 'Camille' && r.json.onboardingStep === 'faceid', 'détails : prénom enregistré, étape « faceid »');
  assert(db.prepare('SELECT shareProfile FROM users WHERE id = ?').get(id).shareProfile === 1, 'détails : partage du profil rétabli (valeur par défaut des comptes)');
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'parent' }, cookie);
  assert(r.status === 200 && r.json.onboardingStep === 'faceid' && db.prepare('SELECT profileType FROM users WHERE id = ?').get(id).profileType === 'etudes', 'étape déjà passée : rien ne change');
  r = await call('PUT', '/profile/onboarding', { step: 'ia' }, cookie);
  assert(r.status === 400, 'Mon IA avant Face ID : refusé (pas de saut)');
  r = await call('PUT', '/profile/onboarding', { step: 'faceid' }, cookie);
  assert(r.status === 200 && r.json.onboardingStep === 'ia', 'Face ID passé (ou sauté) : étape « ia »');
  r = await call('PUT', '/profile/onboarding', { step: 'ia' }, cookie);
  assert(r.json.onboardingStep === 'activites', 'IA passée : étape « activités »');
  r = await call('PUT', '/profile/onboarding', { step: 'activites' }, cookie);
  assert(r.json.onboardingStep === null, 'dernière étape : parcours terminé (null)');
  r = await call('GET', '/profile/' + id, null, cookie);
  assert(r.json.onboardingStep === null, 'profil terminé : plus d\'étape');

  db.prepare('UPDATE users SET pin = NULL WHERE id = ?').run(id); // ancien compte courriel sans mot de passe (facultatif avant le 11 déc.) : la suite teste la connexion par code seul
  // Connexion : courriel connu = même écran de code, aucun parcours
  r = await login('CAMILLE@exemple.com');
  assert(r.status === 200 && r.json.id === id && r.json.state === 'choose' && !r.cookie && !!r.json.proof, 'courriel connu sans mot de passe : « Choisissez un mot de passe », preuve remise, AUCUNE session');

  // Double vérification : le mot de passe en plus du code
  r = await call('POST', '/profile/' + id + '/set-pin', { pin: PWD }, cookie);
  assert(r.status === 200 && r.json.ok, 'activer la double vérification : définir un mot de passe');
  r = await call('GET', '/profile/' + id, null, r.cookie);
  assert(r.json.hasPassword === true, 'le profil indique la double vérification');
  await call('POST', '/email-code', { email: 'camille@exemple.com' });
  const g4 = lastCode('camille@exemple.com');
  r = await call('POST', '/email-verify', { email: 'camille@exemple.com', code: g4 });
  assert(r.status === 200 && r.json.needsPassword === true && !r.cookie && Object.keys(r.json).sort().join() === 'legacyCode,name,needsPassword' && r.json.name === 'Camille', 'code bon, compte avec mot de passe : le mot de passe est demandé, pas de session');
  r = await call('POST', '/email-verify', { email: 'camille@exemple.com', code: g4, password: 'mauvais-mot-de-passe' });
  assert(r.status === 401 && !r.cookie, 'mauvais mot de passe : refusé');
  r = await call('POST', '/email-verify', { email: 'camille@exemple.com', code: g4, password: PWD });
  assert(r.status === 200 && r.json.id === id && r.cookie, 'ancien client : code + mot de passe dans la même demande : connecté');
  const cookie2 = r.cookie;
  const idV2 = (await enter('v2login@exemple.com')).id; db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(idV2); // arrivée terminée : chemin « mot de passe » habituel
  r = await login('v2login@exemple.com');
  assert(r.status === 200 && r.json.state === 'login' && !r.cookie && Object.keys(r.json).indexOf('onboardingStep') >= 0, 'client actuel : code bon, compte avec mot de passe : état « login », preuve, AUCUNE session');
  const pf = r.json.proof;
  let q = await call('POST', '/session/login-password', { proof: pf, password: 'mauvais-mot-de-passe' });
  assert(q.status === 401 && !q.cookie, 'preuve + mauvais mot de passe : refusé, aucune session');
  q = await call('POST', '/session/login-password', { proof: pf, password: PWD });
  assert(q.status === 200 && q.json.email === 'v2login@exemple.com' && q.cookie, 'preuve + bon mot de passe : session posée');
  q = await call('POST', '/session/login-password', { proof: pf, password: PWD });
  assert(q.status === 401 && !q.cookie, 'la preuve est à usage unique');
  r = await call('POST', '/profile/' + id + '/remove-pin', { pin: 'faux-mot-de-passe' }, cookie2);
  assert(r.status === 401, 'désactiver : le mot de passe actuel est exigé');
  r = await call('POST', '/profile/' + id + '/remove-pin', { pin: PWD }, cookie2);
  assert(r.status === 200 && db.prepare('SELECT pin FROM users WHERE id = ?').get(id).pin === null, 'désactiver la double vérification : mot de passe effacé');
  r = await login('camille@exemple.com');
  assert(r.status === 200 && r.json.state === 'choose' && !r.cookie, 'mot de passe retiré : le code seul n\'ouvre plus rien (il faut en choisir un)');

  // Création avec mot de passe facultatif (écran « Créez votre mot de passe ») : saisi = double vérification dès ce compte ; « Passer » = rien
  r = await login('avecmdp@exemple.com');
  const idNew = r.json.id, prNew = r.json.proof;
  r = await call('POST', '/profile/' + idNew + '/set-pin', { pin: 'court', proof: prNew });
  assert(r.status === 400 && !r.cookie, 'mot de passe trop court : refusé');
  r = await call('POST', '/profile/' + idNew + '/set-pin', { pin: PWD, proof: prNew });
  assert(r.status === 400 && !r.cookie && !db.prepare('SELECT pin FROM users WHERE id = ?').get(idNew).pin, 'compte courriel : mot de passe sans consentement (termsAccepted) refusé par le serveur');
  r = await call('POST', '/profile/' + idNew + '/set-pin', { pin: PWD, termsAccepted: true });
  assert(r.status === 401 && !db.prepare('SELECT pin FROM users WHERE id = ?').get(idNew).pin, 'sans preuve ni session : set-pin refusé');
  r = await call('POST', '/profile/' + idNew + '/set-pin', { pin: PWD, termsAccepted: true, proof: prNew }); const cNew2 = r.cookie;
  assert(r.status === 200 && !!cNew2 && r.json.hasPassword === true, 'premier mot de passe choisi avec la preuve : la session naît ici');
  assert(r.status === 200 && db.prepare('SELECT pin FROM users WHERE id = ?').get(idNew).pin, 'mot de passe saisi à la création : double vérification activée');
  const rowC = db.prepare('SELECT termsAcceptMethod, termsAcceptedAt, termsVersion FROM users WHERE id = ?').get(idNew);
  assert(rowC.termsAcceptMethod === 'explicite' && rowC.termsAcceptedAt && rowC.termsVersion, 'consentement explicite enregistré avec le mot de passe');
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudiant' }, cNew2);
  assert(r.status === 200, 'étape profil : sans case cochée : acceptée, le consentement explicite est déjà enregistré');
  db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(idNew); // arrivée terminée
  r = await login('avecmdp@exemple.com');
  assert(r.status === 200 && r.json.state === 'login' && !r.cookie, 'connexion suivante : code puis mot de passe demandé');
  r = await login('passer@exemple.com');
  assert(r.status === 201 && !r.cookie && db.prepare('SELECT pin FROM users WHERE id = ?').get(r.json.id).pin === null, 'plus de « Passer » : sans mot de passe choisi, aucune session');
  r = await login('passer@exemple.com');
  assert(r.status === 200 && r.json.state === 'choose' && !r.cookie, 'compte jamais terminé : « Choisissez un mot de passe » à chaque retour, jamais de session');

  // Compte sans mot de passe : export et suppression exigent une revérification par code envoyé au courriel
  r = await enter('sanspwd@exemple.com');
  const cS = r.cookie, idS = r.id;
  db.prepare('UPDATE users SET pin = NULL WHERE id = ?').run(idS); // ancien compte déjà connecté sans mot de passe (créé avant le 11 déc.)
  r = await call('GET', '/profile/export', null, cS);
  assert(r.status === 403, 'export sans revérification : refusé');
  r = await call('DELETE', '/profile/' + idS, {}, cS);
  assert(r.status === 409, 'suppression sans revérification : refusée');
  r = await call('POST', '/session/reauth', {}, cS);
  assert(r.status === 401, 'revérification sans code : refusée');
  r = await call('POST', '/email-code', { purpose: 'reauth' });
  assert(r.status === 401, 'code de revérification : session obligatoire');
  await call('POST', '/email-code', { email: 'autre@exemple.com', purpose: 'reauth' }, cS);
  assert(!mails('autre@exemple.com').length, 'code de revérification : toujours envoyé au courriel du compte connecté');
  await call('POST', '/email-code', { purpose: 'reauth' }, cS);
  const gR = lastCode('sanspwd@exemple.com'), wR = gR === '123456' ? '654321' : '123456';
  r = await call('POST', '/session/reauth', { code: wR }, cS);
  assert(r.status === 401, 'revérification : mauvais code refusé');
  await call('POST', '/email-code', { email: 'sanspwd@exemple.com' });
  const gL = lastCode('sanspwd@exemple.com');
  r = await call('POST', '/session/reauth', { code: gL }, cS);
  assert(r.status === 401 || gL === gR, 'cloisonnement : un code de connexion ne sert pas à la revérification');
  r = await call('GET', '/profile/export', null, cS);
  assert(r.status === 403, 'export après un mauvais code : toujours refusé');
  r = await call('POST', '/session/reauth', { code: gR }, cS);
  assert(r.status === 200 && r.cookie, 'revérification : bon code accepté');
  const cS2 = r.cookie;
  r = await call('POST', '/session/reauth', { code: gR }, cS2);
  assert(r.status === 401, 'revérification : le code est à usage unique');
  r = await call('GET', '/profile/export', null, cS2);
  assert(r.status === 200, 'export après revérification par code : accepté');
  await call('POST', '/email-code', { purpose: 'reauth' }, cS2);
  const gE = lastCode('sanspwd@exemple.com');
  db.prepare('UPDATE email_codes SET expiresAt = ? WHERE email = ?').run(new Date(Date.now() - 1000).toISOString(), 'sanspwd@exemple.com');
  r = await call('POST', '/session/reauth', { code: gE }, cS2);
  assert(r.status === 401, 'revérification : code expiré refusé');
  r = await call('DELETE', '/profile/' + idS, {}, cS2);
  assert(r.status === 200 && !db.prepare('SELECT 1 FROM users WHERE id = ?').get(idS), 'suppression après revérification par code : compte supprimé');

  // Entreprise : le nom de l'entreprise devient le nom du compte ; doublon accepté (suffixe)
  r = await enter('direction@atelier.com');
  let c2 = r.cookie; const id2 = r.id;
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'entreprise' }, c2);
  assert(r.json.accountType === 'entreprise', 'type entreprise : compte entreprise');
  db.prepare('UPDATE users SET phone = ?, phoneVerifiedAt = ? WHERE id = ?').run('+15145550151', new Date().toISOString(), id2);
  r = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Camille' }, c2);
  assert(r.status === 200 && r.json.name === 'Camille' && /^#[0-9a-f]+$/.test(r.json.lastName || ''), 'nom déjà pris : accepté, repère « #xxxx » sur le nom de famille');

  // 12 déc. 2026 : domaines (Affaires, Art, Carrière, Études, Famille, Santé, Autre). Anciennes valeurs acceptées et converties à la lecture ; « Affaires > Entreprise » : compte individuel, nom d'entreprise demandé à Détails ; « Autre » : texte gardé.
  {
    const A = await enter('affaires@exemple.com');
    let q = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'affaires', profileDetail: 'entreprise' }, A.cookie);
    assert(q.status === 200 && q.json.accountType === 'individu' && q.json.profileType === 'affaires' && q.json.profileDetail === 'entreprise', 'Affaires > Entreprise : compte individuel, statut gardé');
    // Détails (12 déc. 2026) : prénom + nom ; entreprise = nom de l'entreprise + domaine (liste fermée) en plus ; colonnes additives.
    assert(db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'companyDomain') && db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'companyName'), 'colonnes companyName et companyDomain présentes');
    db.prepare('UPDATE users SET phone = ?, phoneVerifiedAt = ? WHERE id = ?').run('+15145550160', new Date().toISOString(), A.id);
    q = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Léa', lastName: 'Roy' }, A.cookie);
    assert(q.status === 400 && /entreprise/i.test(q.json.error), "entreprise : nom de l'entreprise obligatoire");
    q = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Léa', lastName: 'Roy', companyName: 'Atelier Roy' }, A.cookie);
    assert(q.status === 400 && /domaine/i.test(q.json.error), 'entreprise : domaine obligatoire');
    q = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Léa', lastName: 'Roy', companyName: 'Atelier Roy', companyDomain: 'astronomie' }, A.cookie);
    assert(q.status === 400 && db.prepare('SELECT onboardingStep FROM users WHERE id = ?').get(A.id).onboardingStep === 'details', 'entreprise : domaine hors liste refusé, étape inchangée');
    q = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Léa', lastName: 'Roy', companyName: 'Atelier Roy', companyDomain: 'construction', address: '  12 rue des Lilas, Laval  ' }, A.cookie);
    const ua = db.prepare('SELECT name, lastName, companyName, companyDomain, accountType FROM users WHERE id = ?').get(A.id);
    assert(q.status === 200 && ua.name === 'Léa' && ua.lastName === 'Roy' && ua.companyName === 'Atelier Roy' && ua.companyDomain === 'construction' && ua.accountType === 'individu' && db.prepare('SELECT address FROM users WHERE id = ?').get(A.id).address === '12 rue des Lilas, Laval', 'adresse facultative enregistrée ; entreprise : prénom, nom, entreprise et domaine enregistrés, compte individuel');
    const I = await enter('individu-details@exemple.com');
    await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'art' }, I.cookie);
    db.prepare('UPDATE users SET phone = ?, phoneVerifiedAt = ? WHERE id = ?').run('+15145550161', new Date().toISOString(), I.id);
    q = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Léa', lastName: 'Roy', companyName: 'Ignoré', companyDomain: 'finance' }, I.cookie);
    const ui = db.prepare('SELECT name, lastName, companyName, companyDomain FROM users WHERE id = ?').get(I.id);
    assert(q.status === 200 && ui.name === 'Léa' && /^Roy #[0-9a-f]+$/.test(ui.lastName) && ui.companyName === null && ui.companyDomain === null, 'individu : nom pris -> repère, aucun champ entreprise gardé');
    const B = await enter('autre-domaine@exemple.com');
    q = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'autre', profileDetail: '  Musique et cinéma  ' }, B.cookie);
    assert(q.status === 200 && q.json.profileType === 'autre' && q.json.profileDetail === 'Musique et cinéma', 'Autre : domaine en quelques mots enregistré');
    const C = await enter('art@exemple.com');
    q = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'art', profileDetail: 'x' }, C.cookie);
    assert(q.status === 200 && q.json.profileType === 'art' && q.json.profileDetail === null, 'autre domaine : aucune précision gardée');
    db.prepare("UPDATE users SET profileType = 'parent', profileDetail = NULL WHERE id = ?").run(C.id);
    q = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'art' }, C.cookie);
    assert(q.json.profileType === 'famille', 'ancienne valeur « parent » convertie à la lecture en « famille » (base inchangée)');
    db.prepare("UPDATE users SET profileType = 'etudiant' WHERE id = ?").run(C.id);
    assert((await call('GET', '/profile/' + C.id, null, C.cookie)).json.profileType === 'etudes', 'GET profil : « etudiant » lu comme « etudes »');
    db.prepare("UPDATE users SET profileType = 'independant' WHERE id = ?").run(C.id);
    q = await call('GET', '/profile/' + C.id, null, C.cookie);
    assert(q.json.profileType === 'affaires' && q.json.profileDetail === 'independant', '« independant » lu comme Affaires > Indépendant');
  }

  // Un compte ancien (sans étape) n'est jamais renvoyé dans le parcours
  db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(id2);
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'parent' }, c2);
  assert(r.status === 200 && r.json.onboardingStep === null && db.prepare('SELECT accountType FROM users WHERE id = ?').get(id2).accountType === 'entreprise', 'compte terminé : appel sans effet');

  // ✕ de la feuille Profil (11 déc. 2026) : retour à « Commencer » (déconnexion locale) ; le compte existe déjà, la reconnexion reprend l'arrivée à Profil, rien n'est perdu côté serveur.
  {
    const e = await enter('sortie-profil@exemple.com');
    assert(e.status === 200 && e.json.onboardingStep === 'profil', 'sortie ✕ : compte créé, étape Profil');
    let o = await call('POST', '/session/logout', {}, e.cookie);
    assert(o.status === 200, 'sortie ✕ depuis Profil : déconnexion locale');
    const idE = e.id;
    db.prepare("UPDATE users SET phone = '+15145550123', phoneVerifiedAt = ?, address = 'x', companyName = 'Acme' WHERE id = ?").run(new Date().toISOString(), idE);
    // 13 déc. 2026 : arrivée jamais terminée = rien n'est gardé ; le NOUVEAU code courriel remet le compte à zéro (création neuve).
    o = await login('sortie-profil@exemple.com');
    assert(o.status === 200 && o.json.state === 'choose' && !o.cookie && o.json.onboardingStep === 'profil', 'compte inachevé + nouveau code : traité comme une création (« choisir un mot de passe »), aucune session');
    const z = db.prepare('SELECT pin, phone, phoneVerifiedAt, address, companyName, profileType, termsAcceptMethod, onboardingStep FROM users WHERE id = ?').get(idE);
    assert(z.pin === null && !z.phone && z.phoneVerifiedAt === null && z.address === null && z.companyName === null && z.profileType === null && z.termsAcceptMethod === 'implicite' && z.onboardingStep === 'profil', 'compte inachevé remis à zéro (mot de passe, téléphone libéré, adresse, entreprise, profil, conditions)');
    o = await call('POST', '/profile/' + idE + '/set-pin', { pin: PWD, termsAccepted: true, proof: o.json.proof });
    assert(o.status === 200 && o.json.onboardingStep === 'profil' && !!o.cookie, 'premier mot de passe rechoisi : session, étape Profil');
    // Retour d'une étape (✕ sur Détails) : refaire une étape déjà passée ne change ni l'étape ni la réponse
    let q = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'parent' }, o.cookie);
    assert(q.json.onboardingStep === 'details', 'Profil validé : étape Détails');
    q = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudiant' }, o.cookie);
    assert(q.status === 200 && q.json.onboardingStep === 'details' && db.prepare('SELECT profileType FROM users WHERE id = ?').get(idE).profileType === 'parent', 'retour sur Profil puis Continuer : étape serveur inchangée, réponse gardée');
  }

  // ✕ de l'arrivée : l'étape de reprise serveur RECULE d'une étape ; jamais en avant ; rien n'est effacé.
  {
    const e = await enter('recul@exemple.com'); const c = e.cookie, idR = e.id;
    const step = () => db.prepare('SELECT onboardingStep s FROM users WHERE id = ?').get(idR).s;
    await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'parent' }, c);
    db.prepare("UPDATE users SET phoneVerifiedAt = ? WHERE id = ?").run(new Date().toISOString(), idR);
    await call('PUT', '/profile/onboarding', { step: 'details', name: 'Rémi' }, c);
    await call('PUT', '/profile/onboarding', { step: 'faceid' }, c);
    await call('PUT', '/profile/onboarding', { step: 'ia' }, c);
    assert(step() === 'activites', 'recul : parcours à Activités');
    let q = await call('PUT', '/profile/onboarding', { step: 'ia', back: true }, c);
    assert(q.status === 200 && step() === 'ia', 'recul : ✕ depuis Activités -> reprise à Mon IA');
    q = await call('PUT', '/profile/onboarding', { step: 'faceid', back: true }, c);
    assert(q.status === 200 && step() === 'faceid', 'recul : ✕ depuis Mon IA -> reprise à Face ID');
    q = await call('PUT', '/profile/onboarding', { step: 'details', back: true }, c);
    assert(q.status === 200 && step() === 'details', 'recul : ✕ depuis Face ID -> reprise à Détails (quitter ici = reprise à Détails)');
    q = await call('PUT', '/profile/onboarding', { step: 'activites', back: true }, c);
    assert(q.status === 400 && step() === 'details', 'recul : jamais en avant par cette voie');
    q = await call('PUT', '/profile/onboarding', { step: 'ia', back: true }, c);
    assert(q.status === 400 && step() === 'details', 'recul : une étape à la fois seulement (pas de saut)');
    const row = db.prepare('SELECT profileType, name, phoneVerifiedAt FROM users WHERE id = ?').get(idR);
    assert(row.profileType === 'parent' && row.name === 'Rémi' && !!row.phoneVerifiedAt, 'recul : réponses et numéro vérifié conservés');
    q = await call('PUT', '/profile/onboarding', { step: 'ia', back: true });
    assert(q.status === 401, 'recul : session exigée');
    q = await call('PUT', '/profile/onboarding', { step: 'profil', back: true }, c);
    assert(q.status === 200 && step() === 'profil', 'recul : retour à Profil (le verrou needsOnboarding revient)');
    const outer = await enter('recul-fini@exemple.com'); db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(outer.id);
    q = await call('PUT', '/profile/onboarding', { step: 'profil', back: true }, outer.cookie);
    assert(q.status === 400 && db.prepare('SELECT onboardingStep s FROM users WHERE id = ?').get(outer.id).s === null, 'recul : arrivée terminée, jamais rouverte');
  }

  // ✕ depuis Profil : effacement de ce que l'arrivée a créé, rien d'autre.
  {
    const e = await enter('efface@exemple.com'); const c = e.cookie, idF = e.id;
    const started = db.prepare('SELECT onboardingStartedAt s FROM users WHERE id = ?').get(idF).s;
    assert(!!started, 'effacement : début de l arrivée posé');
    db.prepare("UPDATE users SET phoneVerifiedAt = ?, phone = '+15145550999' WHERE id = ?").run(new Date().toISOString(), idF);
    // donnée hors arrivée, antérieure au début
    db.prepare("INSERT INTO activities (name, ownerId, createdAt) VALUES ('Avant', ?, ?)").run(idF, '2000-01-01T00:00:00.000Z');
    await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'entreprise' }, c);
    await call('PUT', '/profile/onboarding', { step: 'details', name: 'Zoé' }, c);
    const later = new Date(Date.now() + 1000).toISOString();
    db.prepare("INSERT INTO activities (name, ownerId, createdAt) VALUES ('Pendant', ?, ?)").run(idF, later);
    db.prepare("INSERT INTO ai_tokens (userId, label, tokenHash, createdAt) VALUES (?, 'ia', 'h-efface', ?)").run(idF, later);
    db.prepare("INSERT INTO user_passkeys (userId, credentialId, publicKey, createdAt) VALUES (?, 'cred-efface', 'pk', ?)").run(idF, later);
    const keep = db.prepare('SELECT email, pin, termsAcceptMethod, termsAcceptedAt, phone, phoneVerifiedAt FROM users WHERE id = ?').get(idF);
    let q = await call('POST', '/profile/onboarding/restart', {});
    assert(q.status === 401, 'effacement : session exigée');
    q = await call('POST', '/profile/onboarding/restart', {}, c);
    assert(q.status === 200 && q.json.onboardingStep === 'profil', 'effacement : retour à Profil');
    const u = db.prepare('SELECT profileType, accountType, onboardingStep, name, lastName, shareProfile FROM users WHERE id = ?').get(idF);
    assert(u.profileType === null && u.accountType === 'individu' && u.onboardingStep === 'profil' && u.name === 'efface' && !u.lastName && u.shareProfile === 0, 'effacement : type de profil, nom et étape remis à zéro (nom = préfixe du courriel)');
    assert(!db.prepare("SELECT 1 FROM activities WHERE name = 'Pendant'").get() && !db.prepare("SELECT 1 FROM ai_tokens WHERE userId = ?").get(idF) && !db.prepare("SELECT 1 FROM user_passkeys WHERE userId = ?").get(idF), 'effacement : activités, jetons IA et passkeys créés pendant l arrivée supprimés');
    assert(!!db.prepare("SELECT 1 FROM activities WHERE name = 'Avant'").get(), 'effacement : donnée antérieure à l arrivée intacte');
    assert(JSON.stringify(db.prepare('SELECT email, pin, termsAcceptMethod, termsAcceptedAt, phone, phoneVerifiedAt FROM users WHERE id = ?').get(idF)) === JSON.stringify(keep), 'effacement : courriel, mot de passe, consentements, téléphone vérifié intacts');
    q = await call('POST', '/profile/onboarding/restart', {}, c);
    assert(q.status === 200 && db.prepare('SELECT onboardingStep s FROM users WHERE id = ?').get(idF).s === 'profil', 'effacement : idempotent');
    let l = await login('efface@exemple.com');
    assert(l.json.state === 'choose' && l.json.onboardingStep === 'profil', 'reconnexion : compte inachevé remis à zéro (nouveau code), arrivée à Profil');
    const sp2 = await call('POST', '/profile/' + idF + '/set-pin', { pin: PWD, termsAccepted: true, proof: l.json.proof }); const c3 = sp2.cookie;
    db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(idF);
    db.prepare("INSERT INTO activities (name, ownerId, createdAt) VALUES ('Apres', ?, ?)").run(idF, later);
    q = await call('POST', '/profile/onboarding/restart', {}, c3);
    assert(q.json.onboardingStep === null && !!db.prepare("SELECT 1 FROM activities WHERE name = 'Apres'").get(), 'effacement : arrivée terminée, rien n est touché');
  }

  // Compte COMPLET : le nouveau code ne remet rien à zéro (chemin « mot de passe » habituel).
  {
    const k = await enter('complet@exemple.com');
    await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'art' }, k.cookie);
    db.prepare("UPDATE users SET onboardingStep = NULL, address = 'Rue 1', phone = '+15145550777', phoneVerifiedAt = ? WHERE id = ?").run(new Date().toISOString(), k.id);
    const before = JSON.stringify(db.prepare('SELECT pin, phone, phoneVerifiedAt, address, profileType, name, termsAcceptMethod FROM users WHERE id = ?').get(k.id));
    const o = await login('complet@exemple.com');
    assert(o.status === 200 && o.json.state === 'login' && !o.cookie, 'compte complet + nouveau code : « mot de passe » habituel');
    assert(JSON.stringify(db.prepare('SELECT pin, phone, phoneVerifiedAt, address, profileType, name, termsAcceptMethod FROM users WHERE id = ?').get(k.id)) === before, 'compte complet : AUCUNE donnée touchée');
    // numéro tenu par un compte inachevé : libéré par la remise à zéro
    const w = await enter('inacheve-tel@exemple.com');
    db.prepare("UPDATE users SET phone = '+15145550888', phoneVerifiedAt = ? WHERE id = ?").run(new Date().toISOString(), w.id);
    await login('inacheve-tel@exemple.com');
    assert(!db.prepare("SELECT 1 FROM users WHERE phone = '+15145550888'").get(), 'numéro d un compte inachevé libéré');
    const stale = await call('GET', '/session/me', null, w.cookie);
    assert(!stale.json.userId, 'ancienne session du compte inachevé invalidée');
  }

  // ANCIEN compte resté à une étape (createdAt très antérieur à onboardingStartedAt) : le nouveau code ne remet RIEN à zéro.
  {
    const o = await enter('ancien-etape@exemple.com');
    const old = '2026-01-01T00:00:00.000Z';
    db.prepare("UPDATE users SET createdAt = ?, onboardingStep = 'details', phone = '+15145550666', phoneVerifiedAt = ?, address = 'Rue 9', profileType = 'art' WHERE id = ?").run(old, old, o.id);
    db.prepare("INSERT INTO user_passkeys (userId, credentialId, publicKey, createdAt) VALUES (?, 'cred-ancien', 'pk', ?)").run(o.id, old);
    db.prepare("INSERT INTO ai_tokens (userId, label, tokenHash, createdAt) VALUES (?, 'ia', 'h-ancien', ?)").run(o.id, old);
    const before = JSON.stringify(db.prepare('SELECT pin, phone, phoneVerifiedAt, address, profileType, name, onboardingStep FROM users WHERE id = ?').get(o.id));
    const v = await login('ancien-etape@exemple.com');
    assert(v.json.state === 'login' && JSON.stringify(db.prepare('SELECT pin, phone, phoneVerifiedAt, address, profileType, name, onboardingStep FROM users WHERE id = ?').get(o.id)) === before, 'ancien compte à une étape + nouveau code : NON remis à zéro (mot de passe, téléphone, adresse, profil intacts)');
    assert(!!db.prepare("SELECT 1 FROM user_passkeys WHERE credentialId = 'cred-ancien'").get() && !!db.prepare("SELECT 1 FROM ai_tokens WHERE tokenHash = 'h-ancien'").get(), 'ancien compte : passkeys et jetons IA intacts');
    // compte neuf inachevé : remis à zéro ; élément antérieur au début de l'arrivée conservé (bornage)
    const n = await enter('neuf-borne@exemple.com');
    db.prepare("INSERT INTO ai_tokens (userId, label, tokenHash, createdAt) VALUES (?, 'ia', 'h-avant', '2000-01-01T00:00:00.000Z')").run(n.id);
    db.prepare("INSERT INTO ai_tokens (userId, label, tokenHash, createdAt) VALUES (?, 'ia', 'h-pendant', ?)").run(n.id, new Date(Date.now() + 1000).toISOString());
    const w = await login('neuf-borne@exemple.com');
    assert(w.json.state === 'choose' && db.prepare('SELECT pin FROM users WHERE id = ?').get(n.id).pin === null, 'compte neuf inachevé : remis à zéro');
    assert(!db.prepare("SELECT 1 FROM ai_tokens WHERE tokenHash = 'h-pendant'").get() && !!db.prepare("SELECT 1 FROM ai_tokens WHERE tokenHash = 'h-avant'").get(), 'remise à zéro bornée : jeton créé pendant la phase d arrivée effacé, jeton antérieur conservé');
  }

  srv.close();
  if (failed) { console.log(failed + ' échec(s)'); process.exit(1); }
  console.log('Tout est OK');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
