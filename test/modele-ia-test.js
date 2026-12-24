// Noèsis crée un modèle du début à la fin, sans écran : parseActions (validation) puis creerModeles (enregistrement) ; le modèle apparaît dans la Bibliothèque. Usage : node test/modele-ia-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-modele-ia-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
const db = require('../server/db');
require('../server/lib/seed-staging').seedStagingData(db);
const M = require('../server/lib/modeles');
const D = require('../server/lib/discussion-noesis');
let failed = 0;
const ok = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };
const A = db.prepare('SELECT id FROM users LIMIT 1').get().id;
const envoie = (action) => { const p = D.parseActions(A, 'Voilà.\nACTIONS: ' + JSON.stringify([action]), 'America/Toronto'); const echecs = D.creerModeles(A, p); return { p, echecs }; };

const complet = { type: 'modele', nouveau: true, base: 'mois', nom: 'Expansion à 1 M$', unites: { y: { t: 'devise', u: '$' } },
  variables: [{ nom: 'Capital net', formule: '0', unite: '$' }, { nom: 'Revenus', formule: '0' }], relation: 'V1 + V2',
  scenarios: [{ nom: 'Prudent', valeurs: { 'Capital net': 3, Revenus: 1000 }, dates: { Revenus: '2027-01-01' } }, { nom: 'Réaliste', valeurs: { 'Capital net': 6, Revenus: 2000 } }, { nom: 'Ambitieux', valeurs: { 'Capital net': 10, Revenus: 3000 } }],
  but: { cible: 1000000, date: '2031-01-01' }, priorite: ['Revenus', 'Capital net'], freq: 'S', pas: 'D', style: 'B' };
const r = envoie(complet);
ok(r.echecs.length === 0 && r.p.proposals && r.p.proposals[0].type === 'modele' && r.p.proposals[0].data.id, 'modèle complet créé par le chemin de Noèsis, sans écran');
const lib = M.lister(A).filter((m) => m.nom === 'Expansion à 1 M$');
ok(lib.length === 1, 'il apparaît dans la Bibliothèque');
const d = lib[0] && lib[0].donnees;
ok(d && d.unites.y.t === 'devise' && d.unites.y.u === '$' && !d.unites.x, 'unité exacte enregistrée, sans unité X');
ok(d && d.scenarios.length === 3 && d.scenarios[0].valeurs.Revenus === 1000 && d.scenarios[0].dates.Revenus === '2027-01-01', 'valeurs Bas/Moyen/Haut (Y) et date (X)');
ok(d && d.but && d.but.cible === 1000000 && d.but.date === '2031-01-01', 'un but, cible dans l’unité Y');
ok(d && d.freq === 'S' && d.pas === 'D' && d.style === 'B', 'fréquence, intervalle et affichage créés par Noèsis');
ok(d && d.relation === 'V1 + V2', 'relation enregistrée');
ok(d && JSON.stringify(d.priorite) === '["Revenus","Capital net"]', 'ordre de priorité');

// chaque variable garde sa propre unité : plus de refus « mêmes unités »
const mixte = envoie({ type: 'modele', nouveau: true, base: 'mois', nom: 'Mélange', unites: { y: { t: 'devise', u: '$' } }, variables: [{ nom: 'Prix', formule: '25', unite: '$' }, { nom: 'Heures shifts', formule: '10', unite: 'heures' }], relation: 'V1 × V2' });
ok(mixte.echecs.length === 0 && M.lister(A).some((m) => m.nom === 'Mélange'), 'variables d’unités différentes acceptées');
const rel = (relation, nom) => envoie({ type: 'modele', nouveau: true, base: 'mois', nom, unites: { y: { t: 'devise', u: '$' } }, variables: [{ nom: 'Prix', formule: '25' }, { nom: 'Clients', formule: '10' }], relation });
const refus = (relation, nom, re, label) => { const p = D.parseActions(A, 'Ok.\nACTIONS: ' + JSON.stringify([{ type: 'modele', nouveau: true, base: 'mois', nom, unites: { y: { t: 'devise', u: '$' } }, variables: [{ nom: 'Prix', formule: '25' }, { nom: 'Clients', formule: '10' }], relation }]), 'America/Toronto'); ok(!p.proposals && re.test(p.text) && !M.lister(A).some((m) => m.nom === nom), label); };
refus('V1 × V3', 'Rel inexistante', /V3/, 'relation avec variable inexistante refusée avec un message, rien enregistré');
refus('(V1 + V2', 'Rel parenthèse', /non fermée/, 'parenthèse non fermée refusée avec un message');
refus('alert(1)', 'Rel injection', /relation/i, 'injection refusée');
refus(undefined, 'Sans relation', /relation/i, 'relation absente : refusée, Noèsis corrige');
const r5 = rel('V1 × V2', 'Rel ok'); ok(r5.echecs.length === 0 && M.lister(A).find((m) => m.nom === 'Rel ok').donnees.relation === 'V1 × V2', 'relation valide enregistrée');
const sansU = D.parseActions(A, 'Ok.\nACTIONS: ' + JSON.stringify([{ type: 'modele', nouveau: true, base: 'mois', nom: 'X', variables: [{ nom: 'Prix', formule: '25' }] }]), 'America/Toronto');
ok(!sansU.proposals && /unité/.test(sansU.text), 'unités obligatoires : message clair');
const horsListe = envoie({ type: 'modele', nouveau: true, base: 'mois', nom: 'Y', unites: { y: { t: 'heure', u: 'kg' } }, variables: [{ nom: 'Heures', formule: '2' }] });
ok(!horsListe.p.proposals && /unité/.test(horsListe.p.text) && M.lister(A).every((m) => m.nom !== 'Y'), 'unité hors liste refusée avec un message clair, rien d’enregistré');
console.log(failed ? failed + ' échec(s)' : 'Tout est bon');
process.exit(failed ? 1 : 0);
