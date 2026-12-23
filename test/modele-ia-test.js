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

const complet = { type: 'modele', nouveau: true, nom: 'Expansion à 1 M$', unites: { y: { t: 'devise', u: '$' } },
  variables: [{ nom: 'Capital net', formule: '0', type: 'devise' }, { nom: 'Revenus', formule: '0' }],
  scenarios: [{ nom: 'Prudent', valeurs: { 'Capital net': 3, Revenus: 1000 }, dates: { Revenus: '2027-01-01' } }, { nom: 'Réaliste', valeurs: { 'Capital net': 6, Revenus: 2000 } }, { nom: 'Ambitieux', valeurs: { 'Capital net': 10, Revenus: 3000 } }],
  but: { variable: 'Capital net', cible: 1000000, date: '2031-01-01' }, priorite: ['Revenus', 'Capital net'], freq: 'S', pas: 'D', style: 'B' };
const r = envoie(complet);
ok(r.echecs.length === 0 && r.p.proposals && r.p.proposals[0].type === 'modele' && r.p.proposals[0].data.id, 'modèle complet créé par le chemin de Noèsis, sans écran');
const lib = M.lister(A).filter((m) => m.nom === 'Expansion à 1 M$');
ok(lib.length === 1, 'il apparaît dans la Bibliothèque');
const d = lib[0] && lib[0].donnees;
ok(d && d.unites.y.t === 'devise' && d.unites.y.u === '$' && !d.unites.x, 'unité exacte enregistrée, sans unité X');
ok(d && d.scenarios.length === 3 && d.scenarios[0].valeurs.Revenus === 1000 && d.scenarios[0].dates.Revenus === '2027-01-01', 'valeurs Bas/Moyen/Haut (Y) et date (X)');
ok(d && d.but && d.but.variable === 'Capital net' && d.but.cible === 1000000, 'un but, cible dans l’unité Y');
ok(d && d.freq === 'S' && d.pas === 'D' && d.style === 'B', 'fréquence, intervalle et affichage créés par Noèsis');
ok(d && JSON.stringify(d.priorite) === '["Revenus","Capital net"]', 'ordre de priorité');

const mauvais = envoie({ type: 'modele', nouveau: true, nom: 'Mélange', unites: { y: { t: 'devise', u: '$' } }, variables: [{ nom: 'Prix', formule: '25' }, { nom: 'Heures shifts', formule: '10', type: 'heure' }] });
ok(mauvais.echecs.length === 1 && /Heures shifts/.test(mauvais.echecs[0]) && /même unité/.test(mauvais.echecs[0]), 'variable d’une autre unité refusée avec un message clair');
ok(M.lister(A).every((m) => m.nom !== 'Mélange'), 'rien n’est enregistré après un refus');
const sansU = D.parseActions(A, 'Ok.\nACTIONS: ' + JSON.stringify([{ type: 'modele', nouveau: true, nom: 'X', variables: [{ nom: 'Prix', formule: '25' }] }]), 'America/Toronto');
ok(!sansU.proposals && /unité/.test(sansU.text), 'unités obligatoires : message clair');
const horsListe = envoie({ type: 'modele', nouveau: true, nom: 'Y', unites: { y: { t: 'heure', u: 'kg' } }, variables: [{ nom: 'Heures', formule: '2' }] });
ok(!horsListe.p.proposals && /unité/.test(horsListe.p.text) && M.lister(A).every((m) => m.nom !== 'Y'), 'unité hors liste refusée avec un message clair, rien d’enregistré');
console.log(failed ? failed + ' échec(s)' : 'Tout est bon');
process.exit(failed ? 1 : 0);
