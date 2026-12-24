// Catalogue de variables (23 déc. 2026) : celles de l'app + celles que la personne crée une seule fois ; unité « pers. » ; formule vide = à renseigner ; Noèsis cherche/crée au catalogue. Usage : node test/catalogue-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-catalogue-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
let failed = 0; const ok = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };
const db = require('../server/db'); require('../server/lib/seed-staging').seedStagingData(db);
const C = require('../server/lib/catalogue'), M = require('../server/lib/modeles'), D = require('../server/lib/discussion-noesis');
const A = db.prepare('SELECT id FROM users LIMIT 1').get().id, B = db.prepare('SELECT id FROM users LIMIT 1 OFFSET 1').get().id;
const L0 = C.lister(A);
ok(['Heures', 'Capital net', 'Revenus', 'Dépenses', 'Montant exceptionnel'].every((n) => L0.some((v) => v.nom === n && v.src)), 'les variables de l’app alimentent le catalogue (avec leur source)');
const c1 = C.creer(A, { domaine: 'client', nom: 'Clients actifs', unite: 'pers.' });
ok(c1.unite === 'pers.' && /^cat:/.test(c1.id) && C.lister(A).some((v) => v.nom === 'Clients actifs'), 'variable créée, enregistrée au catalogue');
ok(C.creer(A, { domaine: 'client', nom: 'clients ACTIFS', unite: '$' }).id === c1.id && C.lister(A).filter((v) => /actifs/i.test(v.nom)).length === 1, 'créée une seule fois (même nom, casse et accents ignorés)');
ok(!C.lister(B).some((v) => v.nom === 'Clients actifs'), 'le catalogue est personnel');
ok(C.creer(A, { domaine: 'temps', nom: 'Heures de vol' }).unite === 'heures', 'Temps : une seule unité, aucun choix');
let e = ''; ok(C.creer(A, { domaine: 'temps', nom: 'Faux', unite: '$' }).unite === 'heures', 'Temps impose heures (unité demandée ignorée)');
try { C.creer(A, { domaine: 'client', nom: 'Mauvaise', unite: 'kg' }); e = 'passé'; } catch (x) { e = x.message; } ok(/Unité refusée/.test(e), 'unité hors domaine refusée');
try { C.creer(A, { domaine: 'banane', nom: 'X', unite: '$' }); e = 'passé'; } catch (x) { e = x.message; } ok(/domaine/.test(e), 'domaine inconnu refusé');
// retirer d'un modèle ne retire pas du catalogue ; formule vide acceptée (analyse) ; migration clients/personnes -> pers.
const m = M.creer(A, { nom: 'Analyse', donnees: { variables: [{ nom: 'Clients actifs', formule: '', unite: 'clients', cat: c1.id }], relation: 'V1', unites: { y: { t: 'nombre', u: 'personnes' } } } });
ok(m.donnees.variables[0].formule === '' && m.donnees.variables[0].unite === 'pers.' && m.donnees.unites.y.u === 'pers.', 'formule vide acceptée ; clients/personnes relus comme « pers. »');
M.modifier(A, m.id, { nom: 'Analyse', donnees: { variables: [], unites: { y: { t: 'nombre', u: 'pers.' } } } });
ok(C.lister(A).some((v) => v.id === c1.id), 'retirer la variable du modèle la garde au catalogue');
ok(!M.lister(A).find((x) => x.id === m.id).donnees.scenarios || M.lister(A).find((x) => x.id === m.id).donnees.scenarios.every((s) => !Object.keys(s.valeurs || {}).length), 'scénarios vides : jamais de valeur de départ');
// Noèsis : réutilise ce qui existe, crée avec domaine, refuse une unité hors domaine, ne remplit pas les scénarios
const envoie = (action) => { const p = D.parseActions(A, 'Voilà.\nACTIONS: ' + JSON.stringify([action]), 'America/Toronto'); return { p, ech: D.creerModeles(A, p) }; };
const r1 = envoie({ type: 'modele', nouveau: true, base: 'mois', nom: 'Par Noèsis', unites: { y: { t: 'devise', u: '$' } }, variables: [{ nom: 'Revenus', formule: '' }, { nom: 'Taux de départ', formule: '', domaine: 'client', unite: '%' }], relation: 'V1 × V2' });
const mo = M.lister(A).find((x) => x.nom === 'Par Noèsis');
ok(r1.ech.length === 0 && mo && mo.donnees.variables[0].src && mo.donnees.variables[0].unite === '$' && mo.donnees.variables[1].unite === '%', 'Noèsis réutilise « Revenus » (source et unité du catalogue) et crée « Taux de départ »');
ok(C.lister(A).some((v) => v.nom === 'Taux de départ' && v.domaine === 'client'), 'la variable créée par Noèsis est au catalogue');
const r2 = D.parseActions(A, 'Ok.\nACTIONS: ' + JSON.stringify([{ type: 'modele', nouveau: true, base: 'mois', nom: 'Mauvais', unites: { y: { t: 'devise', u: '$' } }, variables: [{ nom: 'Poids', formule: '', domaine: 'temps', unite: 'kg' }], relation: 'V1' }]), 'America/Toronto');
ok(r2.proposals && C.lister(A).find((v) => v.nom === 'Poids').unite === 'heures', 'domaine Temps : unité imposée par le domaine');
const r3 = D.parseActions(A, 'Ok.\nACTIONS: ' + JSON.stringify([{ type: 'modele', nouveau: true, base: 'mois', nom: 'Mauvais2', unites: { y: { t: 'devise', u: '$' } }, variables: [{ nom: 'Poids2', formule: '', domaine: 'client', unite: 'kg' }], relation: 'V1' }]), 'America/Toronto');
ok(!r3.proposals && /Unité refusée/.test(r3.text), 'unité hors domaine refusée par Noèsis avec un message');
ok(!mo.donnees.scenarios || mo.donnees.scenarios.every((s) => !Object.keys(s.valeurs || {}).length), 'Noèsis ne remplit pas les scénarios');
console.log(failed ? failed + ' échec(s)' : 'Tout est bon'); process.exit(failed ? 1 : 0);
