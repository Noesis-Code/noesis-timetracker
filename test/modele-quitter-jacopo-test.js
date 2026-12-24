// « Quitter Jacopo » de bout en bout par le chemin de Noèsis (réponse simulée de l'IA, texte exact d'Émilien) : modèle créé, variables du catalogue avec leur activité, relation avec t, courbes. Usage : node test/modele-quitter-jacopo-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-quitter-jacopo-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
const db = require('../server/db');
require('../server/lib/seed-staging').seedStagingData(db);
const M = require('../server/lib/modeles'), D = require('../server/lib/discussion-noesis'), C = require('../server/lib/catalogue');
global.window = {}; global.window.TMT = { boucle: require('../public/js/boucle'), relation: require('../public/js/relation') }; global.document = {};
require('../public/js/scenarios.js'); const S = global.window.TMT.scenarios;
let failed = 0; const ok = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };
const A = db.prepare('SELECT id FROM users LIMIT 1').get().id, now = new Date().toISOString();
['Jacopo', 'Noèsis'].forEach((n) => { const r = db.prepare('INSERT INTO activities (name, ownerId, createdAt) VALUES (?, ?, ?)').run(n, A, now); db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(r.lastInsertRowid, A, '#888888', now); });
const envoie = (action) => { const p = D.parseActions(A, 'Voilà.\nACTIONS: ' + JSON.stringify([action]), 'America/Toronto'); const echecs = D.creerModeles(A, p); return { p, echecs }; };
// ce que Noèsis enverrait pour le texte d'Émilien (Bas/Moyen/Haut = Prudent/Réaliste/Ambitieux ; V1 en scénarios vides ; fréquence mensuelle = pas de freq)
const action = { type: 'modele', nouveau: true, base: 'mois', nom: 'Quitter Jacopo', mois: 24, unites: { y: { t: 'devise', u: '$' } },
  variables: [{ nom: 'Revenu Jacopo', formule: '', domaine: 'capital', unite: '$', activite: 'Jacopo' }, { nom: 'Revenu Noèsis de départ', formule: '', domaine: 'capital', unite: '$', activite: 'Noèsis' }, { nom: 'Croissance Noèsis', formule: '', domaine: 'capital', unite: '%', activite: 'Noèsis' }],
  relation: 'V2 × (1 + V3)^t',
  scenarios: [{ nom: 'Prudent', valeurs: { 'Revenu Noèsis de départ': 400, 'Croissance Noèsis': 10 } }, { nom: 'Réaliste', valeurs: { 'Revenu Noèsis de départ': 400, 'Croissance Noèsis': 15 } }, { nom: 'Ambitieux', valeurs: { 'Revenu Noèsis de départ': 400, 'Croissance Noèsis': 20 } }] };
const r = envoie(action);
ok(r.echecs.length === 0 && r.p.proposals && r.p.proposals[0].type === 'modele' && r.p.proposals[0].data.id, 'le modèle est créé (V1 non utilisée dans la relation : acceptée sans erreur)');
const m = M.lister(A).find((x) => x.nom === 'Quitter Jacopo'); const d = m && m.donnees;
ok(d && d.variables.length === 3 && d.relation === 'V2 × (1 + V3)^t' && d.mois === 24 && !d.freq && !d.but, 'visible dans la Bibliothèque avec ses 3 variables, sa relation, 24 mois, sans but, sans fréquence imposée');
ok(d && d.scenarios.length === 3 && !('Revenu Jacopo' in d.scenarios[0].valeurs) && d.scenarios[2].valeurs['Croissance Noèsis'] === 20, 'scénarios : seulement les valeurs données (rien pour Revenu Jacopo)');
const cat = C.lister(A).filter((v) => v.perso); const g = (n) => cat.find((v) => v.nom === n);
ok(g('Revenu Jacopo') && g('Revenu Jacopo').activiteNom === 'Jacopo' && g('Croissance Noèsis').activiteNom === 'Noèsis' && g('Croissance Noèsis').unite === '%', 'variables créées au catalogue avec domaine, unité et activité');
const c24 = () => [0, 1, 2].every((i) => S.courbeRel(m, i).pts.length === 24);
const fin = [0, 1, 2].map((i) => { const c = S.courbeRel(m, i); return c.pts ? c.pts[c.pts.length - 1] : null; });
ok(fin.every((x) => x) && fin[0] < fin[1] && fin[1] < fin[2] && c24(), 'chaque scénario a une courbe de 24 points, Bas < Moyen < Haut (mois 24 : ' + fin.map((x) => Math.round(x)).join(' / ') + ' $)');
// activité inconnue : refus propre, rien de créé
const avant = M.lister(A).length, inc = envoie(Object.assign({}, action, { nom: 'Autre', variables: [{ nom: 'Revenu X', formule: '', domaine: 'capital', unite: '$', activite: 'Inexistante' }, action.variables[1], action.variables[2]] }));
ok(M.lister(A).length === avant && !inc.p.proposals, 'activité inconnue : le modèle n’est pas créé');
const p2 = D.parseActions(A, 'x\nACTIONS: ' + JSON.stringify([Object.assign({}, action, { nom: 'Autre', variables: [{ nom: 'Revenu Y', formule: '', domaine: 'capital', unite: '$', activite: 'Inexistante' }, action.variables[1], action.variables[2]] })]), 'America/Toronto');
ok(/activité inconnue/i.test(JSON.stringify(p2)), 'le message dit « activité inconnue »');
// variable du catalogue réutilisée (pas de doublon) ; sans activité = « Toutes »
const re = envoie(Object.assign({}, action, { nom: 'Second', variables: [{ nom: 'Revenu Jacopo', formule: '' }, { nom: 'Frais', formule: '', domaine: 'capital', unite: '$' }], relation: 'V2' }));
ok(re.echecs.length === 0 && C.lister(A).filter((v) => v.nom === 'Revenu Jacopo').length === 1 && !C.lister(A).find((v) => v.nom === 'Frais').activite, 'un nom du catalogue est réutilisé ; sans activité = Toutes');
// fréquence de base : une valeur sans durée est refusée avec un message clair ; la base est enregistrée
const sansBase = Object.assign({}, action, { nom: 'SansBase' }); delete sansBase.base; const pb = D.parseActions(A, 'x\nACTIONS: ' + JSON.stringify([sansBase]), 'America/Toronto');
ok(!pb.proposals && /fréquence de base/.test(JSON.stringify(pb)), 'sans fréquence de base : refusé (« indiquez la fréquence de base… »), rien n’est créé');
ok(d.base === 'M', 'la fréquence de base du modèle (mois) est enregistrée');
console.log(failed ? failed + ' échec(s)' : 'Tout est bon'); process.exit(failed ? 1 : 0);
