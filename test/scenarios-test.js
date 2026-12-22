// Scénarios d'un modèle (22 déc. 2026) : chaque scénario impose ses nombres ; le calcul reste celui de boucle.js.
global.window = {}; global.window.TMT = { boucle: require('../public/js/boucle') }; global.document = {};
require('../public/js/scenarios.js'); const S = global.window.TMT.scenarios, B = global.window.TMT.boucle;
let failed = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  ÉCHEC  ') + m); if (!c) failed++; };
const m = { id: 'x', nom: 'Million', donnees: { variables: B.EXEMPLE_FINANCES, trace: 'Capital', mois: 240, seuil: 1000000 } };
ok(S.liste(m).length === 1 && S.liste(m)[0].nom === '', 'un modèle sans scénario : un seul scénario, sans nom');
const rend = B.EXEMPLE_FINANCES.find((v) => /rendement/i.test(v.nom)); ok(!!rend, 'les finances types ont un rendement (' + (rend && rend.formule) + ')');
const m3 = JSON.parse(JSON.stringify(m)); m3.donnees.scenarios = [{ nom: 'Prudent', valeurs: { [rend.nom]: 1 } }, { nom: 'Réaliste', valeurs: {} }, { nom: 'Ambitieux', valeurs: { [rend.nom]: 15 } }];
const ph = S.phrases(m3); ok(ph.length === 3 && ph.every((p) => p.texte), 'une phrase par scénario');
const fin = (i) => { const v = S.vue(m3, i), r = S.calcul(v), s = r.series.Capital; return s[s.length - 1]; };
ok(fin(0) < fin(1) && fin(1) < fin(2), 'Prudent < Réaliste < Ambitieux sur le capital final (' + [0, 1, 2].map((i) => Math.round(fin(i))).join(' / ') + ')');
ok(S.vue(m3, 1).donnees.variables.every((v, i) => v.formule === B.EXEMPLE_FINANCES[i].formule), 'un scénario sans nombre imposé garde les formules du modèle');
ok(/%$/.test(S.vue(m3, 2).donnees.variables.find((v) => v.nom === rend.nom).formule) === /%\s*$/.test(rend.formule), 'un taux en % reste un taux en %');
ok(S.corps(m3).donnees.scenarios.length === 3, 'le corps envoyé garde les scénarios');
console.log(failed ? failed + ' échec(s)' : 'Tout est bon'); process.exit(failed ? 1 : 0);
