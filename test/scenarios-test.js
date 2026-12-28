// Scénarios d'un modèle (22 déc. 2026) : chaque scénario impose ses nombres ; le calcul reste celui de boucle.js.
global.window = {}; global.window.TMT = { boucle: require('../public/js/boucle'), relation: require('../public/js/relation') }; global.document = {};
require('../public/js/scenarios.js'); const S = global.window.TMT.scenarios, B = global.window.TMT.boucle;
let failed = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  ÉCHEC  ') + m); if (!c) failed++; };
// relation : anciens modèles = somme des variables (V1 + V2…), ou V1 ; une variable vide qui part emporte son numéro
const a2 = S.corps({ nom: 'A', donnees: { variables: [{ nom: 'X', formule: '1' }, { nom: 'Y', formule: '2' }] } }), a1 = S.corps({ nom: 'A', donnees: { variables: [{ nom: 'X', formule: '1' }] } });
ok(a2.donnees.relation === 'V1 + V2' && a1.donnees.relation === 'V1', 'ancien modèle sans relation : somme des variables, ou V1');
ok(S.corps({ nom: 'A', donnees: { relation: 'V1 × V2 × V3', variables: [{ nom: 'X', formule: '1' }, { nom: '', formule: '' }, { nom: 'Z', formule: '3' }] } }).donnees.relation === 'V1 × V2', 'variable vide retirée : relation renumérotée');
const cb = S.corps({ nom: 'B', donnees: { variables: [{ nom: 'X', formule: '1' }], unites: { y: { t: 'devise', u: '$' } }, but: { cible: 100, unite: 'pers.', date: '2027-01-01' } } }).donnees.but, cd = S.corps({ nom: 'B', donnees: { variables: [{ nom: 'X', formule: '1' }], but: { cible: '2031-06-01', unite: 'Date', date: '2027-01-01' } } }).donnees.but;
ok(cb && cb.cible === 100 && cb.unite === 'pers.' && cb.date === '2027-01-01' && cd.cible === '2031-06-01' && cd.unite === 'Date' && !cd.date, 'le but part avec sa propre unité (clients, ou Date)');
const m = { id: 'x', nom: 'Million', donnees: { variables: B.EXEMPLE_FINANCES, trace: 'Capital', mois: 240, seuil: 1000000 } };
ok(S.liste(m).length === 1 && S.liste(m)[0].nom === '', 'un modèle sans scénario : un seul scénario, sans nom');
const rend = B.EXEMPLE_FINANCES.find((v) => /rendement/i.test(v.nom)); ok(!!rend, 'les finances types ont un rendement (' + (rend && rend.formule) + ')');
const m3 = JSON.parse(JSON.stringify(m)); m3.donnees.scenarios = [{ nom: 'Prudent', valeurs: { [rend.nom]: 1 } }, { nom: 'Réaliste', valeurs: {} }, { nom: 'Ambitieux', valeurs: { [rend.nom]: 15 } }];
const ph = S.phrases(m3); ok(ph.length === 1 && ph[0].texte, 'UN seul scénario (Moyen) : une phrase ; Bas et Haut ne sont plus utilisés');
ok(S.corps(m3).donnees.scenarios.length === 3, 'Bas et Haut restent enregistrés (jamais supprimés)');
const fin = (i) => { const v = S.vue(m3, i), r = S.calcul(v), s = r.series.Capital; return s[s.length - 1]; };
ok(fin(0) > 0 && S.liste(m3)[0].nom === 'Réaliste', 'le scénario unique est Réaliste (Moyen)');
ok(S.vue(m3, 1).donnees.variables.every((v, i) => v.formule === B.EXEMPLE_FINANCES[i].formule), 'un scénario sans nombre imposé garde les formules du modèle');
ok(/%$/.test(S.vue(m3, 2).donnees.variables.find((v) => v.nom === rend.nom).formule) === /%\s*$/.test(rend.formule), 'un taux en % reste un taux en %');
ok(S.corps(m3).donnees.scenarios.length === 3, 'le corps envoyé garde les scénarios');
// dates : une variable vaut à partir de sa date ; une 2e ligne plus tardive la remplace ; un montant exceptionnel n'arrive qu'une fois
const d1 = new Date(), iso = (n) => { const x = new Date(d1.getFullYear(), d1.getMonth() + n, 1); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-01'; };
const md = { nom: 'D', donnees: { variables: [{ nom: 'Apport', formule: '' }, { nom: 'Apport', formule: '' }, { nom: 'Bonus', formule: '', src: { d: 'capital', k: 'exceptionnel' } }, { nom: 'Total', formule: 'Apport + Bonus' }], mois: 8, trace: 'Total', scenarios: [{ nom: 'Réaliste', valeurs: { Apport: 100, 'Apport#2': 300, Bonus: 1000 }, dates: { Apport: iso(1), 'Apport#2': iso(4), Bonus: iso(2) } }] } };
const sr = S.calcul(S.vue(md, 0)).series; ok(sr.Apport[0] === 0 && sr.Apport[1] === 100 && sr.Apport[3] === 100 && sr.Apport[4] === 300 && sr.Apport[7] === 300, 'une 2e ligne plus tardive remplace la première à partir de sa date (' + sr.Apport.join(',') + ')');
ok(sr.Bonus.filter((x) => x === 1000).length === 1 && sr.Bonus[2] === 1000, 'un montant exceptionnel arrive une seule fois, à sa date (' + sr.Bonus.join(',') + ')');
ok(S.corps(md).donnees.scenarios[0].dates['Apport#2'] === iso(4), 'le corps envoyé garde les dates');
console.log(failed ? failed + ' échec(s)' : 'Tout est bon'); process.exit(failed ? 1 : 0);
