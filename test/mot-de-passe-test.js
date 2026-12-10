// Mot de passe fort (26 oct. 2026, demande d'Émilien) : 10 caractères ou plus avec minuscule, majuscule, chiffre et caractère spécial ;
// un compte encore protégé par l'ancien code à 4 chiffres s'y connecte une dernière fois, puis DOIT choisir un mot de passe fort.
// Usage : node test/mot-de-passe-test.js (règles pures + serveur réel sur données temporaires)
const path = require('path');
const dir = require('./lib/tmpdir').mkTmp('tmt-mdp-regles-');
process.env.NOESIS_DATA_DIR = dir; // auth.js ouvre la base : on la garde hors des vraies données
const auth = require('../server/lib/auth');
const { DatabaseSync } = require('node:sqlite');
const { startServer, makeCounter, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  // --- règles pures ---
  const ok = (pw, who) => auth.checkPasswordStrength(pw, who).ok;
  assert(ok('Xk9#Longue-2026!'), 'mot de passe fort accepté');
  assert(ok('sansmajuscule-ni-chiffre'), 'aucune exigence de composition : seulement 10 caractères');
  assert(!ok('Court1!a'), 'moins de 10 caractères refusé');
  assert(!ok('Azerty-123456-Ok!'), 'mot de passe courant refusé');
  assert(!ok('Bonjour-Noesis-2026!'), 'le nom de l\'app est refusé');
  assert(!ok('Camille#Longue-2026!', { name: 'Camille', lastName: 'Dupont', email: 'c@exemple.test' }), 'contenant le prénom refusé');
  assert(!ok('Xk9#Dupont-2026!', { name: 'Camille', lastName: 'Dupont', email: 'c@exemple.test' }), 'contenant le nom refusé');
  assert(!ok('Xk9#' + 'a'.repeat(130) + 'B1!'), 'plus de 128 caractères refusé');
  assert(ok('Xk9#Longue-2026!', { name: 'Camille', lastName: 'Dupont', email: 'c@exemple.test' }), 'sans lien avec la personne : accepté');

  // --- serveur ---
  const s = await startServer();
  try {
    const base = { name: 'Camille', lastName: 'Mdp', phone: '5145550160', email: 'camille.mdp@exemple.test', termsAccepted: true };
    const d1 = client(s.base);
    assert((await d1.post('/api/profile', Object.assign({}, base, { pin: '1234' }))).status === 400, 'création : code à 4 chiffres refusé');
    assert((await d1.post('/api/profile', Object.assign({}, base, { pin: 'court' }))).status === 400, 'création : moins de 10 caractères refusé');
    const cr = await d1.post('/api/profile', Object.assign({}, base, { pin: 'Xk9#Longue-2026!' }));
    assert(cr.status === 201 && cr.body.id, 'création : mot de passe fort accepté');
    const d1b = client(s.base);
    const lg = await d1b.codeLogin('camille.mdp@exemple.test', 'Xk9#Longue-2026!');
    assert(lg.status === 200 && lg.body.mustChangePassword === false, 'connexion avec mot de passe fort : aucun changement exigé');
    assert((await d1b.codeLogin('camille.mdp@exemple.test', 'x'.repeat(500))).status === 401, 'connexion : mot de passe démesuré refusé sans calcul');

    // Ancien compte (code à 4 chiffres, passwordStrong = 0)
    const db = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    db.prepare("INSERT INTO users (id, name, lastName, email, pin, createdAt) VALUES ('ancien1', 'Ancien', 'Compte', 'ancien@exemple.test', ?, datetime('now'))").run(auth.makePinRecord('1234'));
    db.close();
    const d2 = client(s.base);
    const old = await d2.codeLogin('ancien@exemple.test', '1234');
    assert(old.status === 200 && old.body.mustChangePassword === true, 'ancien compte : entre avec l\'ancien code, changement exigé');
    const blocked = await d2.get('/api/activities?userId=ancien1');
    assert(blocked.status === 403 && blocked.body.mustChangePassword === true, 'ancien compte : le reste de l\'app est bloqué tant que le mot de passe n\'est pas changé');
    assert((await d2.get('/api/session/me')).status === 200, 'ancien compte : la session reste lisible');
    assert((await d2.post('/api/profile/ancien1/set-pin', { currentPin: '1234', pin: '4321' })).status === 400, 'changement : nouveau code faible refusé');
    assert((await d2.post('/api/profile/ancien1/set-pin', { currentPin: '9999', pin: 'Zr7#Autre-Mot-2026!' })).status === 401, 'changement : mauvais ancien code refusé');
    assert((await d2.post('/api/profile/ancien1/set-pin', { currentPin: '1234', pin: 'Zr7#Autre-Mot-2026!' })).status === 200, 'changement : mot de passe fort accepté');
    assert((await d2.get('/api/activities?userId=ancien1')).status === 200, 'après le changement : l\'app est de nouveau accessible');
    const d3 = client(s.base);
    const again = await d3.codeLogin('ancien@exemple.test', 'Zr7#Autre-Mot-2026!');
    assert(again.status === 200 && again.body.mustChangePassword === false, 'reconnexion avec le nouveau mot de passe : plus rien d\'exigé');
    assert((await client(s.base).codeLogin('ancien@exemple.test', '1234')).status === 401, 'l\'ancien code ne marche plus');
    // Connexion par courriel + mot de passe (nom d'utilisateur oublié)
    const em = client(s.base);
    const okMail = await em.codeLogin('Ancien@Exemple.test', 'Zr7#Autre-Mot-2026!');
    assert(okMail.status === 200 && okMail.body.id === 'ancien1', 'connexion par courriel (casse ignorée) : bon mot de passe accepté');
    assert((await em.get('/api/activities?userId=ancien1')).status === 200, 'connexion par courriel : la session est posée');
    assert((await client(s.base).codeLogin('ancien@exemple.test', 'faux')).status === 401, 'connexion par courriel : mauvais mot de passe refusé');
  } finally { s.stop(); }

  // Double vérification : serveur neuf (la limite de connexions par minute repart de zéro)
  const s2 = await startServer();
  try {
    const db = new DatabaseSync(path.join(s2.dir, 'noesis.db'));
    db.prepare("INSERT INTO users (id, name, lastName, email, pin, createdAt, passwordStrong) VALUES ('ancien1', 'Ancien', 'Compte', 'ancien@exemple.test', ?, datetime('now'), 1)").run(auth.makePinRecord('Zr7#Autre-Mot-2026!'));
    db.close();
    // Double vérification : le mot de passe seul ne suffit plus pour un compte avec courriel (verify-pin et login-email)
    const vp = await client(s2.base).post('/api/profile/ancien1/verify-pin', { pin: 'Zr7#Autre-Mot-2026!' });
    assert(vp.status === 409 && vp.body.needsCode === true, 'compte avec courriel : verify-pin refuse le mot de passe seul');
    const le = await client(s2.base).post('/api/login-email', { email: 'ancien@exemple.test', password: 'Zr7#Autre-Mot-2026!' });
    const lu = await client(s2.base).post('/api/login-email', { email: 'inconnu@exemple.test', password: 'Zr7#Autre-Mot-2026!' });
    assert(le.status === 409 && JSON.stringify(le.body) === JSON.stringify(lu.body), 'login-email : mot de passe seul refusé, même réponse pour un courriel connu ou inconnu');
    // Anciens comptes : personne n'est verrouillé dehors
    const db2 = new DatabaseSync(path.join(s2.dir, 'noesis.db'));
    db2.prepare("INSERT INTO users (id, name, lastName, email, pin, createdAt) VALUES ('ancien2', 'Sans', 'Courriel', NULL, ?, datetime('now'))").run(auth.makePinRecord('1234'));
    db2.close();
    const sc = await client(s2.base).post('/api/profile/ancien2/verify-pin', { pin: '1234' });
    assert(sc.status === 200 && sc.body.mustChangePassword === true, 'ancien compte SANS courriel : le mot de passe (ancien code à 4 chiffres) suffit encore, changement exigé');
    const fresh = client(s2.base);
    const viaCode = await fresh.codeLogin('ancien@exemple.test', 'Zr7#Autre-Mot-2026!');
    assert(viaCode.status === 200 && viaCode.body.id === 'ancien1', 'ancien compte avec courriel : code puis mot de passe, accepté');
    const nopw = await client(s2.base).codeLogin('ancien@exemple.test');
    assert(nopw.status === 200 && nopw.body.needsPassword === true, 'compte avec mot de passe : le code seul ne connecte pas');
  } finally { s2.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
