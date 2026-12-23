// Modèles du graphique Position : créer, lire, modifier, supprimer, validation, isolation entre comptes. Usage : node test/modeles-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-modeles-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
const db = require('../server/db');
require('../server/lib/seed-staging').seedStagingData(db);
const M = require('../server/lib/modeles');
let failed = 0;
const ok = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };
const users = db.prepare('SELECT id FROM users LIMIT 2').all();
const A = users[0].id, B = users[1].id;
ok(M.lister(A).map((m) => m.nom).join() === 'Feuille de temps', 'seul modèle par défaut : « Feuille de temps »');
const m = M.creer(A, { nom: ' Revenus et pertes ', donnees: { lignes: [{ nom: 'Source A', points: [{ d: '2026-12-08', v: 900 }, { d: '2026-12-01', v: 1200 }] }, { nom: 'Pertes', points: [{ d: '2026-12-01', v: -300 }] }] } });
ok(m.nom === 'Revenus et pertes' && m.donnees.lignes[0].points[0].d === '2026-12-01', 'création : nom nettoyé, points triés par date');
ok(M.lister(A).length === 2 && M.lister(B).every((m) => m.nom === 'Feuille de temps') && M.lister(B).length === 1, 'un autre compte ne voit que son propre modèle de base');
const e = (f) => { try { f(); return null; } catch (x) { return x.statusCode; } };
ok(e(() => M.creer(A, { nom: '', donnees: { lignes: [] } })) === 400, 'nom vide refusé');
ok(e(() => M.creer(A, { nom: 'x', donnees: { lignes: [{ nom: 'L', points: [{ d: 'hier', v: 1 }] }] } })) === 400, 'date invalide refusée');
ok(e(() => M.creer(A, { nom: 'x', donnees: { lignes: [{ nom: 'L', points: [{ d: '2026-12-01', v: 'abc' }] }] } })) === 400, 'valeur non numérique refusée');
ok(e(() => M.modifier(B, m.id, { nom: 'pirate', donnees: { lignes: [] } })) === 404, 'modifier le modèle d\'un autre compte : 404');
ok(M.modifier(A, m.id, { nom: 'Renommé', donnees: { lignes: [] } }).nom === 'Renommé', 'modification');
ok(e(() => M.supprimer(B, m.id)) === 404, 'supprimer chez un autre compte : 404');
M.supprimer(A, m.id);
ok(M.lister(A).length === 1, 'suppression');
// « Simulation boucle » (22 déc. 2026) : variables sur mesure, sans date ; anciens modèles conservés
const boucle = require('../public/js/boucle');
const n1 = M.creer(A, { nom: 'Boucle', donnees: { variables: boucle.EXEMPLE_NOESIS, trace: 'Clients actifs' } });
ok(n1.donnees.variables.length === boucle.EXEMPLE_NOESIS.length && n1.donnees.trace === 'Clients actifs', 'modèle à variables enregistré (sans date), courbe choisie gardée');
ok(e(() => M.creer(A, { nom: 'x', donnees: { variables: [{ nom: 'A', formule: 'B + 1' }] } })) === 400, 'formule avec nom inconnu refusée');
ok(e(() => M.creer(A, { nom: 'x', donnees: { variables: [{ nom: '', formule: '5' }] } })) === 400, 'variable sans nom refusée');
ok(M.creer(A, { nom: 'Vide', donnees: { variables: [{ nom: '', formule: '' }, { nom: 'Prix', formule: '25' }] } }).donnees.variables.length === 1, 'ligne laissée vide ignorée');
const ancien = M.creer(A, { nom: 'Ancien', donnees: { lignes: [{ nom: 'Prix d\'Expansion', points: [{ d: '2026-12-01', v: 20 }, { d: '2026-12-20', v: 25 }] }] } });
ok(ancien.donnees.variables[0].nom === 'Prix d\'Expansion' && ancien.donnees.variables[0].formule === '25', 'ancien modèle lu comme variable (valeur du dernier point)');
const mod = M.modifier(A, ancien.id, { nom: 'Ancien', donnees: { variables: [{ nom: 'Prix d\'Expansion', formule: '30' }] } });
const brut = JSON.parse(db.prepare('SELECT donnees FROM graph_modeles WHERE id = ?').get(ancien.id).donnees);
ok(mod.donnees.variables[0].formule === '30' && brut.lignes && brut.lignes[0].points.length === 2, 'modifier un ancien modèle : les anciennes lignes datées restent en base (rien perdu)');
const fi = M.creer(A, { nom: 'Finances', donnees: { variables: boucle.EXEMPLE_FINANCES, trace: 'Capital', mois: 240, seuil: 1000000 } });
ok(fi.donnees.mois === 240 && fi.donnees.seuil === 1000000, 'durée et seuil enregistrés');
const sc = M.creer(A, { nom: 'Trois scénarios', donnees: { variables: [{ nom: 'Rendement', formule: '6%' }, { nom: 'Taux', formule: '26' }], scenarios: [{ nom: 'Prudent', valeurs: { Rendement: 3, Inconnue: 9 } }, { nom: 'Réaliste', valeurs: {} }, { nom: 'Ambitieux', valeurs: { Rendement: 10, Taux: '' } }, { nom: 'Quatrième', valeurs: {} }] } });
ok(sc.donnees.scenarios.length === 3 && sc.donnees.scenarios[0].valeurs.Rendement === 3 && sc.donnees.scenarios[0].valeurs.Inconnue === undefined && sc.donnees.scenarios[2].valeurs.Taux === undefined, 'trois scénarios au plus, nombres imposés gardés, variable inconnue et case vide écartées');
ok(M.creer(A, { nom: 'Sans scénario', donnees: { variables: [{ nom: 'Prix', formule: '25' }] } }).donnees.scenarios === undefined, 'un modèle sans scénario reste sans scénario (anciens modèles intacts)');
const en = M.creer(A, { nom: 'Départ', donnees: { variables: [{ nom: 'Capital', formule: '84000', enr: true }, { nom: 'Rendement', formule: '6%' }] } });
ok(en.donnees.variables[0].enr === true && en.donnees.variables[1].enr === undefined, 'variable enregistrée (point de départ) distinguée des hypothèses du modèle');
// Unité, but unique et priorité (22 déc. 2026)
const bu = M.creer(A, { nom: 'Avec but', donnees: { variables: [{ nom: 'Heures', formule: '', unite: 'min', src: { d: 'temps', k: 'heures' } }, { nom: 'Capital net', formule: '1', unite: '$' }], but: { volet: 'temps', variable: 'heures', cible: 40, date: '2027-06-01' }, priorite: ['Capital net', 'Inconnue', 'Heures'] } });
ok(bu.donnees.variables[0].unite === 'min' && bu.donnees.but.variable === 'Heures' && bu.donnees.but.cible === 40 && bu.donnees.but.date === '2027-06-01', 'unité et but enregistrés (UN seul but)');
ok(JSON.stringify(bu.donnees.priorite) === '["Capital net","Heures"]', 'priorité : ordre gardé, variable inconnue écartée');
{ const bf = M.creer(A, { nom: 'But faux', donnees: { variables: [{ nom: 'X', formule: '1' }], but: { volet: 'temps', variable: 'Autre', cible: 5 } } }).donnees.but; ok(bf && bf.cible === 5 && bf.variable === undefined && bf.volet === undefined, 'but : une cible dans l’unité Y ; une variable absente de l’ancien format est ignorée'); }
const un = M.creer(A, { nom: 'Avec unités', donnees: { variables: [{ nom: 'Heures', formule: '2' }], unites: { y: { t: 'heure', u: 'heures' }, x: { t: 'heure', u: 'j' } } } });
ok(un.donnees.unites.y.u === 'heures' && un.donnees.unites.x === undefined, 'une seule unité enregistrée (plus d\'unité X)');
ok(M.creer(A, { nom: 'Ancienne unité', donnees: { variables: [{ nom: 'H', formule: '2' }], unites: { y: { t: 'heure', u: 'min' } } } }).donnees.unites.y.u === 'minutes', 'ancienne unité abrégée (min) relue comme « minutes »');
ok(M.creer(A, { nom: 'Pourcentage', donnees: { variables: [{ nom: 'P', formule: '2' }], unites: { y: { t: 'nombre', u: '%' } } } }).donnees.unites.y.u === '%', 'unité Nombre exacte (%)');
ok(M.creer(A, { nom: 'Unité fausse', donnees: { variables: [{ nom: 'H', formule: '2' }], unites: { y: { t: 'heure', u: 'kg' } } } }).donnees.unites === undefined, 'unité hors liste refusée');
const fr = M.creer(A, { nom: 'Réglages', donnees: { variables: [{ nom: 'H', formule: '2' }], freq: 'J', pas: 'Q', style: 'B' } });
ok(fr.donnees.freq === 'J' && fr.donnees.pas === 'Q' && fr.donnees.style === 'B', 'fréquence, intervalle et affichage enregistrés');
const fr2 = M.creer(A, { nom: 'Réglages faux', donnees: { variables: [{ nom: 'H', formule: '2' }], freq: 'J', pas: 'D', style: 'Z' } });
ok(fr2.donnees.freq === 'J' && fr2.donnees.pas === undefined && fr2.donnees.style === undefined, 'intervalle qui ne va pas avec la fréquence et affichage inconnu ignorés');
ok(M.creer(A, { nom: 'Sans réglages', donnees: { variables: [{ nom: 'H', formule: '2' }] } }).donnees.freq === undefined, 'ancien modèle sans fréquence : rien d\'ajouté (le graphique courant fait foi)');
const B2 = db.prepare('SELECT id FROM users WHERE id != ? LIMIT 1').get(A).id;
const l1 = M.lister(B2), ft = l1.filter((m) => m.nom === 'Feuille de temps');
ok(ft.length === 1 && ft[0].donnees.freq === 'J' && ft[0].donnees.pas === 'Q' && ft[0].donnees.style === 'B' && ft[0].donnees.unites.y.u === 'heures' && ft[0].donnees.variables[0].src.d === 'temps', 'modèle de base « Feuille de temps » présent par défaut (Temps, heures, 1J, 15M, barres)');
ok(M.lister(B2).filter((m) => m.nom === 'Feuille de temps').length === 1, 'créé une seule fois');
M.supprimer(B2, ft[0].id);
ok(M.lister(B2).every((m) => m.nom !== 'Feuille de temps'), 'supprimé, il ne revient pas');
// but : sa propre unité, indépendante de l'ordonnée ; anciens buts sans unité inchangés (S6)
{ const mk = (but) => M.creer(A, { nom: 'But ' + JSON.stringify(but).length + Math.random(), donnees: { variables: [{ nom: 'X', formule: '1' }], unites: { y: { t: 'devise', u: '$' } }, but } }).donnees.but;
  const b1 = mk({ cible: 100, unite: 'clients', date: '2027-01-01' }); ok(b1 && b1.cible === 100 && b1.unite === 'clients' && b1.date === '2027-01-01', 'but en clients sur une ordonnée en $ (unités indépendantes)');
  const b2 = mk({ cible: '2031-06-01', unite: 'Date' }); ok(b2 && b2.cible === '2031-06-01' && b2.unite === 'Date' && !b2.date, 'but daté : la cible est une date');
  const b3 = mk({ cible: 5000 }); ok(b3 && b3.cible === 5000 && b3.unite === undefined, 'ancien but sans unité : valeurs inchangées (unité de l’ordonnée par défaut)');
  ok(mk({ cible: 'pas une date', unite: 'Date' }) === undefined, 'but daté avec une cible qui n’est pas une date : refusé');
  const b5 = mk({ cible: 3, unite: 'kg' }); ok(b5 && b5.cible === 3 && b5.unite === undefined, 'unité de but hors liste : ignorée, la cible reste'); }
console.log(failed ? failed + ' échec(s)' : 'Tout est bon');
process.exit(failed ? 1 : 0);

