// « Simulation boucle » : le calcul du modèle contre les valeurs du Sheet « Offre long terme 10 ans » · « Simulation boucle ». Usage : node test/boucle-test.js
const B = require('../public/js/boucle');
let failed = 0;
const ok = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const r = B.calculer(B.EXEMPLE_NOESIS, { mois: 18 });
ok(!Object.keys(r.erreurs).length, 'l\'exemple du Sheet se calcule sans erreur ' + JSON.stringify(r.erreurs));
ok(same(r.series['Partenaires actifs'], [5, 10, 15, 20, 24, 28, 32, 36, 40, 44, 48, 52, 55, 58, 61, 64, 67, 70]), 'partenaires actifs = colonne B du Sheet (18 mois)');
ok(same(r.series['Clients actifs'], [25, 74, 145, 238, 346, 469, 606, 756, 918, 1092, 1277, 1473, 1674, 1880, 2091, 2306, 2526, 2750]), 'clients actifs = colonne C du Sheet');
ok(same(r.series['Abonnés Expansion'], [1, 4, 7, 12, 17, 23, 30, 38, 46, 55, 64, 74, 84, 94, 105, 115, 126, 138]), 'abonnés Expansion = colonne D');
ok(same(r.series['Acheteurs de services'], [10, 30, 58, 95, 138, 188, 242, 302, 367, 437, 511, 589, 670, 752, 836, 922, 1010, 1100]), 'acheteurs de services = colonne E');
ok(same(r.series['Revenu total'], [30, 110, 198, 335, 478, 648, 842, 1062, 1287, 1537, 1791, 2069, 2350, 2632, 2936, 3222, 3530, 3860]), 'revenu total = colonne H');
ok(same(r.series['Bénéfice par semaine'], [5, 18, 32, 54, 77, 105, 136, 172, 208, 248, 289, 334, 380, 425, 474, 520, 570, 624]), 'bénéfice par semaine = colonne I (208 $ au mois 9)');
ok(B.tracee({ donnees: { variables: B.EXEMPLE_NOESIS } }) === 'Bénéfice par semaine', 'la courbe tracée par défaut est la dernière variable (le résultat)');

// changer une variable change le résultat
const v2 = B.EXEMPLE_NOESIS.map((v) => v.nom === 'Prix d\u2019Expansion' ? { nom: v.nom, formule: '25' } : v);
ok(B.calculer(v2, { mois: 18 }).series['Bénéfice par semaine'][8] > 208, 'Expansion à 25 $ : le bénéfice du mois 9 monte');

// syntaxe
const c = (f, extra) => B.calculer([{ nom: 'A', formule: '10' }, { nom: 'B', formule: f }].concat(extra || []), { mois: 3 });
ok(same(c('A + 5 × 2').series.B, [20, 20, 20]), 'priorité des opérations');
ok(same(c('(A + 5) ÷ 3').series.B, [5, 5, 5]), 'parenthèses et division');
ok(same(c('A × 50 %').series.B, [5, 5, 5]), 'pourcentage');
ok(same(c('-A + 1').series.B, [-9, -9, -9]), 'moins unaire');
ok(same(c('B + A').series.B, [10, 20, 30]), 'son propre nom = le mois précédent (0 au premier mois)');
ok(same(c('arrondi(2,5; 0)').series.B, [3, 3, 3]), 'ARRONDI, virgule décimale, la moitié vers l\'extérieur');
ok(same(c('MAX(A; 3; 12)').series.B, [12, 12, 12]) && same(c('min(A;3)').series.B, [3, 3, 3]), 'MIN et MAX, majuscules ou non');
ok(same(B.calculer([{ nom: 'Prix d\u2019Expansion', formule: '25' }, { nom: 'Total', formule: 'prix d\'expansion*2' }], { mois: 1 }).series.Total, [50]), 'accents, apostrophes et majuscules sans importance dans les noms');
ok(same(B.calculer([{ nom: 'Clients', formule: '5' }, { nom: 'Clients actifs', formule: 'Clients × 2' }], { mois: 1 }).series['Clients actifs'], [10]), 'le nom le plus long est reconnu d\'abord');

// erreurs (jamais de calcul silencieusement faux)
ok(/inconnu/i.test(c('A + Z').erreurs.B || ''), 'nom inconnu signalé');
ok(/incomplète|manquante/i.test(c('(A + 1').erreurs.B || '') && !!c('A +').erreurs.B, 'formule incomplète signalée');
ok(!!c('A ÷ 0').erreurs.B && c('A ÷ 0').series.B[0] === null, 'division par zéro : pas de nombre, erreur dite');
const cyc = B.calculer([{ nom: 'X', formule: 'Y + 1' }, { nom: 'Y', formule: 'X + 1' }], { mois: 2 });
ok(!!cyc.erreurs.X && !!cyc.erreurs.Y && cyc.series.X[0] === null, 'deux variables qui se demandent l\'une l\'autre : erreur');
ok(!!B.calculer([{ nom: 'A', formule: '1' }, { nom: 'a', formule: '2' }]).erreurs.a, 'nom en double refusé');
ok(B.verifier([{ nom: 'A', formule: '1 +' }]) !== null && B.verifier(B.EXEMPLE_NOESIS) === null, 'verifier : message ou null');

// dates : le premier mois est le mois suivant (janvier 2027 écrit en décembre 2026)
ok(same(B.dates(3, '2026-12-22'), ['2027-01-01', '2027-02-01', '2027-03-01']), 'dates des mois');
ok(same(B.dates(2, '2026-11-05'), ['2026-12-01', '2027-01-01']), 'dates : passage d\'année');
// finances personnelles : capital, rendement, transition des shifts vers Noèsis, seuil
const fin = B.calculer(B.EXEMPLE_FINANCES, { mois: 240 }), S = fin.series;
ok(!Object.keys(fin.erreurs).length, 'exemple finances sans erreur');
ok(S['Heures par semaine sur les shifts'][0] === 35 && S['Heures par semaine sur les shifts'][2] === 34 && S['Heures par semaine sur Noèsis'][2] === 6, 'transition : shifts qui baissent, Noèsis qui monte (SI et mois)');
ok(Math.abs(S['Capital'][0] - (50000 + 35 * 25 * 52 / 12 + 5 * 40 * 52 / 12 - 3000)) < 1e-6, 'capital du mois 1 = départ + revenus − dépenses');
const att = B.atteint({ donnees: { variables: B.EXEMPLE_FINANCES, trace: 'Capital', seuil: 1000000 } }, fin);
ok(att && att.i > 1 && S['Capital'][att.i - 1] >= 1000000 && S['Capital'][att.i - 2] < 1000000, 'premier mois à 1 000 000 $ trouvé');
ok(B.atteint({ donnees: { variables: B.EXEMPLE_FINANCES, trace: 'Capital', seuil: 1e12 } }, fin) === null && B.atteint({ donnees: { variables: B.EXEMPLE_FINANCES } }, fin) === null, 'seuil jamais atteint ou absent : null');
ok(same(B.calculer([{ nom: 'A', formule: 'SI(mois >= 3; 10; 1)' }], { mois: 4 }).series.A, [1, 1, 10, 10]), 'SI et comparaisons');
console.log(failed ? failed + ' échec(s)' : 'Tout est bon');
process.exit(failed ? 1 : 0);
