// Relation d'un modèle : analyseur partagé (serveur + écran). Précédences, parenthèses, %, fonctions, injection, variable supprimée, division par zéro, renumérotation, unités. Usage : node test/relation-test.js
const R = require('../public/js/relation');
let failed = 0;
const ok = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };
const val = (a) => (i) => a[i - 1];
const c = (t, a) => R.calculer(t, (a || []).length, val(a || []));
const near = (r, x) => r.v != null && Math.abs(r.v - x) < 1e-9;

ok(near(c('2 + 3 × 4'), 14), 'précédence : × avant +');
ok(near(c('(2 + 3) × 4'), 20), 'parenthèses');
ok(near(c('2 ^ 3 ^ 2'), 512), '^ associatif à droite');
ok(near(c('−2 ^ 2'), -4), 'le moins unaire passe après la puissance');
ok(near(c('10 ÷ 4'), 2.5) && near(c('10 / 4'), 2.5), 'division (÷ et /)');
ok(near(c('50%'), 0.5) && near(c('200 × 10%'), 20), '% = fraction');
ok(near(c('V1 × V2 × (1 − V3)', [100, 45, 0.1]), 4050), 'relation de la maquette');
ok(near(c('√(16)'), 4) && near(c('√16'), 4), 'racine');
ok(near(c('sin(0)'), 0) && near(c('cos(0)'), 1) && near(c('ln(e)'), 1) && near(c('log(100)'), 2) && near(c('tan(0)'), 0), 'fonctions');
ok(near(c('π'), Math.PI) && near(c('2 × π'), 2 * Math.PI) && near(c('e'), Math.E), 'constantes π et e');
ok(near(c('1,5 + 1'), 2.5), 'virgule décimale');
ok(near(c('V1 + V2', [1, 2]), 3), 'variables');

const mal = (t, n) => R.valider(t, n === undefined ? 2 : n);
ok(!mal('V3').ok && /V3/.test(mal('V3').erreur), 'variable inexistante refusée');
ok(!mal('(V1 + V2').ok && /non fermée/.test(mal('(V1 + V2').erreur), 'parenthèse non fermée');
ok(!mal('V1 + V2)').ok, 'parenthèse en trop');
ok(!mal('V1 × × V2').ok && /Opérateur/.test(mal('V1 × × V2').erreur), 'opérateur double');
ok(!mal('V1 +').ok && !mal('').ok && !mal('   ').ok, 'relation incomplète ou vide');
ok(!mal('V1 V2').ok, 'opérateur manquant');
ok(/Division/.test(c('V1 ÷ V2', [5, 0]).erreur), 'division par zéro');
ok(/non fini/.test(c('ln(0)').erreur || c('ln(0)') .erreur || 'x') || c('ln(0)').erreur, 'ln(0) refusé');
ok(c('√(0 − 4)').erreur === 'Résultat non fini', 'racine négative : résultat non fini');
ok(/n’a pas de valeur/.test(c('V1', [undefined]).erreur), 'variable sans valeur');

// injection : seuls les jetons connus passent
['alert(1)', 'constructor', 'constructor(1)', '__proto__', 'process', 'V1; V2', 'V1 + this', 'toString(V1)', 'Math.PI', '1 + 1; alert(1)', '`x`', 'V1[0]', 'V1.constructor', 'require("fs")', 'sqrt(4)', 'Function("return 1")()'].forEach((t) => ok(!mal(t).ok, 'refusé : ' + t));
ok(!mal('(' .repeat(40) + 'V1' + ')'.repeat(40)).ok, 'imbrication excessive refusée');
ok(!mal('V1 + ' .repeat(200) + 'V1').ok, 'relation trop longue refusée');

// renumérotation
ok(R.retirer('V1 × V2 × V3', 2) === 'V1 × V2', 'retirer V2 : V3 devient V2');
ok(R.retirer('V1 × V2 × V3', 1) === 'V1 × V2', 'retirer V1 : l’opérateur suivant part aussi');
ok(R.retirer('V1 × (V2 + V3)', 3) === 'V1 × (V2)', 'retirer V3 dans une parenthèse');
ok(R.retirer('V1 × (V2)', 2) === 'V1', 'parenthèse vide retirée');
ok(R.retirer('V1', 1) === '', 'dernière variable retirée : relation vide');
ok(R.renumeroter('V1 + V2 × V3', [2, 1, 3]) === 'V2 + V1 × V3', 'permutation des numéros (glisser-déposer)');
ok(R.parDefaut(3) === 'V1 + V2 + V3' && R.parDefaut(1) === 'V1' && R.parDefaut(0) === 'V1', 'relation par défaut : somme, ou V1');

// unités
const u = (t, us, y) => { const x = R.uniteDe(t, us.length, us); return x ? (R.memeUnite(x.dim, y) ? 'ok' : 'autre') : 'inconnue'; };
ok(u('V1 × V2', ['clients', '$'], '$') === 'ok', 'clients × $ = $');
ok(u('V1 × V2', ['heures', '$'], '$') === 'autre', 'heures × $ ≠ $ : avertissement');
ok(u('V1 + V2', ['$', 'heures'], '$') === 'inconnue', 'somme d’unités différentes : inconnue');
ok(u('V1 × (1 − V2)', ['$', '%'], '$') === 'ok', '% sans dimension');
ok(u('V1 ÷ V2', ['$', 'heures'], '$') === 'autre', '$ ÷ heures');
ok(u('V1 ÷ V2', ['$', '$'], '%') === 'ok', '$ ÷ $ = sans dimension (%)');
ok(u('sin(V1)', ['$'], '$') === 'inconnue', 'fonction sur un montant : inconnue');
ok(u('V1', ['constructor'], '$') === 'inconnue', 'unité inconnue ou piégée : inconnue');

// t = temps écoulé en périodes (nombre ≥ 0, fourni par l'appelant) : même analyseur, jamais eval
const ct = (txt, a, t) => R.calculer(txt, (a || []).length, val(a || []), t);
ok(near(ct('V2 × (1 + V3)^t', [0, 400, 0.1], 22), 400 * Math.pow(1.1, 22)), 't : V2 × (1 + V3)^t à t = 22');
ok(near(ct('V2 × (1 + V3)^t', [0, 400, 0.1], 0), 400) && near(ct('t', [], 0), 0), 't = 0 : l’exposant vaut 1, t seul vaut 0');
ok(near(ct('V1 − V2 × t', [3000, 100], 5), 2500), 't dans une décroissance linéaire');
ok(near(ct('2^t', [], 30), Math.pow(2, 30)) && ct('2^t', [], 1e6).erreur, 't grand : calcul exact, ou refus si le résultat n’est plus fini');
ok(near(ct('(1 + 15%)^t', [], 3), Math.pow(1.15, 3)), 'pourcentage dans l’exposant : 15 % = 0,15');
ok(ct('t', [], -1).erreur && ct('t', [], NaN).erreur && ct('t', [], Infinity).erreur, 't négatif ou non fini refusé');
ok(!mal('t2').ok && !mal('T t').ok && !mal('t(1)').ok && !mal('constructor').ok && !mal('alert(t)').ok && !mal('t;1').ok && !mal('(t)()').ok, 't : rien d’autre que le jeton t (injection refusée)');
ok(near(ct('T + 1', [], 2), 3), 'T majuscule = t');
ok(!R.uniteDe('V1 × t', 1, ['$']) === false && R.uniteDe('V1 × t', 1, ['$']).dim.$ === 1, 't n’a pas de dimension : $ × t reste en $');
console.log(failed ? failed + ' échec(s)' : 'Tout est bon');
process.exit(failed ? 1 : 0);
