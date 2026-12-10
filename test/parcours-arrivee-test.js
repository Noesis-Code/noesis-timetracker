// Parcours d'arrivée : courriel (connexion ou création), puis profil -> détails -> IA -> activités avec reprise. Usage : node test/parcours-arrivee-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-arrivee-');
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
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.1.' + Math.floor(++ipN / 200) + '.' + (ipN % 200), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const PWD = 'Zq7-vitrail-lumen-83';

  // Création : courriel inconnu
  let r = await call('POST', '/email-continue', { email: 'camille@exemple.com', password: PWD });
  assert(r.status === 401 && r.json.error === 'Courriel ou mot de passe incorrect.', 'création sans acceptation des conditions : même réponse d un mauvais mot de passe');
  r = await call('POST', '/email-continue', { email: 'camille@exemple.com', password: 'court', termsAccepted: true });
  assert(r.status === 401, 'mot de passe faible : même réponse (aucune énumération)');
  r = await call('POST', '/email-continue', { email: 'pas-un-courriel', password: PWD, termsAccepted: true });
  assert(r.status === 400, 'courriel invalide : refusé');
  r = await call('POST', '/email-continue', { email: 'camille@exemple.com', password: PWD, termsAccepted: true });
  assert(r.status === 201 && r.json.isNew === true && r.json.onboardingStep === 'profil', 'nouveau courriel : compte créé à l\'étape « profil »');
  const cookie = r.cookie, id = r.json.id;
  assert(db.prepare('SELECT shareProfile FROM users WHERE id = ?').get(id).shareProfile === 0 && r.json.shareProfile === false, 'profil non partagé pendant le début du parcours');

  // Étapes
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudiant' });
  assert(r.status === 401, 'sans session : 401');
  r = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Camille' }, cookie);
  assert(r.status === 400, 'étape sautée : refusée');
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'astronaute' }, cookie);
  assert(r.status === 400, 'type de profil inconnu : refusé');
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'etudiant' }, cookie);
  assert(r.status === 200 && r.json.onboardingStep === 'details' && r.json.accountType === 'individu', 'profil : étape suivante « détails »');
  r = await call('GET', '/profile/' + id, null, cookie);
  assert(r.json.onboardingStep === 'details', 'reprise : le profil rapporte l\'étape en cours');
  r = await call('PUT', '/profile/onboarding', { step: 'details', name: '   ' }, cookie);
  assert(r.status === 400, 'détails : prénom vide refusé');
  r = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Camille' }, cookie);
  assert(r.status === 200 && r.json.name === 'Camille' && r.json.onboardingStep === 'ia', 'détails : prénom enregistré, étape « ia »');
  assert(db.prepare('SELECT shareProfile FROM users WHERE id = ?').get(id).shareProfile === 1, 'détails : partage du profil rétabli (valeur par défaut des comptes)');
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'parent' }, cookie);
  assert(r.status === 200 && r.json.onboardingStep === 'ia' && db.prepare('SELECT profileType FROM users WHERE id = ?').get(id).profileType === 'etudiant', 'étape déjà passée : rien ne change');
  r = await call('PUT', '/profile/onboarding', { step: 'ia' }, cookie);
  assert(r.json.onboardingStep === 'activites', 'IA passée : étape « activités »');
  r = await call('PUT', '/profile/onboarding', { step: 'activites' }, cookie);
  assert(r.json.onboardingStep === null, 'dernière étape : parcours terminé (null)');
  r = await call('GET', '/profile/' + id, null, cookie);
  assert(r.json.onboardingStep === null, 'profil terminé : plus d\'étape');

  // Connexion : courriel connu, aucun parcours
  r = await call('POST', '/email-continue', { email: 'CAMILLE@exemple.com', password: 'mauvais-mot-de-passe' });
  assert(r.status === 401, 'courriel connu, mauvais mot de passe : 401');
  const sameBad = await call('POST', '/email-continue', { email: 'CAMILLE@exemple.com', password: 'court', termsAccepted: true });
  const sameUnk = await call('POST', '/email-continue', { email: 'inconnu@exemple.com', password: 'court', termsAccepted: true });
  const noTerms = await call('POST', '/email-continue', { email: 'inconnu@exemple.com', password: PWD });
  assert(sameBad.status === sameUnk.status && sameBad.status === noTerms.status && JSON.stringify(sameBad.json) === JSON.stringify(sameUnk.json) && JSON.stringify(sameBad.json) === JSON.stringify(noTerms.json), 'courriel connu ou inconnu : même code et même message tant que la création est impossible');
  assert(!db.prepare('SELECT 1 FROM users WHERE email = ?').get('inconnu@exemple.com'), 'aucun compte créé dans ces cas');
  r = await call('POST', '/email-continue', { email: 'camille@exemple.com', password: PWD });
  assert(r.status === 200 && r.json.id === id && !r.json.isNew && !r.json.onboardingStep, 'courriel connu : connexion directe, pas de parcours');

  // Entreprise : le nom de l'entreprise devient le nom du compte ; doublon accepté (suffixe)
  r = await call('POST', '/email-continue', { email: 'direction@atelier.com', password: PWD, termsAccepted: true });
  const c2 = r.cookie, id2 = r.json.id;
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'entreprise' }, c2);
  assert(r.json.accountType === 'entreprise', 'type entreprise : compte entreprise');
  r = await call('PUT', '/profile/onboarding', { step: 'details', name: 'Camille' }, c2);
  assert(r.status === 200 && r.json.name === 'Camille' && /^#[0-9a-f]+$/.test(r.json.lastName || ''), 'nom déjà pris : accepté, repère « #xxxx » sur le nom de famille');

  // Un compte ancien (sans étape) n'est jamais renvoyé dans le parcours
  db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(id2);
  r = await call('PUT', '/profile/onboarding', { step: 'profil', profileType: 'parent' }, c2);
  assert(r.status === 200 && r.json.onboardingStep === null && db.prepare('SELECT accountType FROM users WHERE id = ?').get(id2).accountType === 'entreprise', 'compte terminé : appel sans effet');

  srv.close();
  if (failed) { console.log(failed + ' échec(s)'); process.exit(1); }
  console.log('Tout est OK');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
