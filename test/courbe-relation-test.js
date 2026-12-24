// Courbe d'un modèle = résultat de sa RELATION évalué à chaque point du temps (t = périodes écoulées), une courbe par scénario rempli (23 déc. 2026).
global.window = {}; global.window.TMT = { boucle: require('../public/js/boucle'), relation: require('../public/js/relation') }; global.document = {};
require('../public/js/scenarios.js'); const S = global.window.TMT.scenarios;
let failed = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  ÉCHEC  ') + m); if (!c) failed++; };
const premier = (pts, seuil) => { for (let k = 0; k < pts.length; k++) if (pts[k] != null && pts[k] >= seuil) return k + 1; return null; }; // numéro du 1er mois ≥ seuil
// Revenu Noèsis : départ 400 $, croissance 10 / 15 / 20 % par mois (Bas / Moyen / Haut) ; relation V1 × (1 + V2)^t
const noesis = { nom: 'Revenu Noèsis', donnees: { mois: 36, relation: 'V1 × (1 + V2)^t', variables: [{ nom: 'Revenu Noèsis', formule: '400', unite: '$' }, { nom: 'Croissance', formule: '', unite: '%' }], scenarios: [{ nom: 'Prudent', valeurs: { Croissance: 10 } }, { nom: 'Réaliste', valeurs: { Croissance: 15 } }, { nom: 'Ambitieux', valeurs: { Croissance: 20 } }], but: { cible: 3000, unite: '$' } } };
const mois = [0, 1, 2].map((i) => { const r = S.courbeRel(noesis, i); return r.pts ? premier(r.pts, 3000) : null; });
ok(mois.join('/') === '22/15/12', 'chaque scénario franchit 3000 $ aux mois 22 / 15 / 12 (mesuré : ' + mois.join(' / ') + ')');
const c0 = S.courbeRel(noesis, 0).pts; ok(Math.abs(c0[0] - 400 * 1.1) < 1e-6 && Math.abs(c0[21] - 400 * Math.pow(1.1, 22)) < 1e-6, 'le premier point est à t = 1 (400 × 1,1) ; le mois 22 à t = 22');
// Revenu Jacopo : 3000 $ qui baisse de 100 $ par mois ; relation V1 − V2 × t
const jacopo = { nom: 'Jacopo', donnees: { mois: 36, relation: 'V1 − V2 × t', variables: [{ nom: 'Revenu Jacopo', formule: '3000', unite: '$' }, { nom: 'Baisse', formule: '100', unite: '$' }] } };
const j = S.courbeRel(jacopo, 0).pts; ok(j[0] === 2900 && j[9] === 2000 && j.every((x, k) => k === 0 || x < j[k - 1]), 'Jacopo : décroissance linéaire (2900 → 2000 au mois 10), jamais remontée');
// période de la fréquence : t dans l'unité choisie (ici des semaines : 1 mois ≈ 4,35 semaines)
const sem = S.courbeRel(jacopo, 0, (k) => (k + 1) * 30.4375 / 7).pts; ok(Math.abs(sem[0] - (3000 - 100 * 30.4375 / 7)) < 1e-6, 'tDe fourni par la fréquence du graphique : t en semaines');
// relation invalide : aucune courbe, une erreur ; variable sans valeur (analyse) : aucune courbe
const mal = JSON.parse(JSON.stringify(noesis)); mal.donnees.relation = 'V1 × (1 + V9)^t';
const rm = S.courbeRel(mal, 0); ok(!rm.pts && !!rm.erreur, 'relation invalide : rien n’est tracé (' + rm.erreur + ')');
const mal2 = JSON.parse(JSON.stringify(noesis)); mal2.donnees.relation = 'V1 ×× t'; ok(!S.courbeRel(mal2, 1).pts, 'relation mal écrite : rien n’est tracé');
const vide = JSON.parse(JSON.stringify(noesis)); vide.donnees.scenarios = [{ nom: 'Prudent', valeurs: {} }, { nom: 'Réaliste', valeurs: { Croissance: 15 } }, { nom: 'Ambitieux', valeurs: {} }];
ok(S.courbeRel(vide, 0).vide === true && !!S.courbeRel(vide, 1).pts && S.courbeRel(vide, 2).vide === true, 'seuls les scénarios dont les variables sont remplies ont une courbe (vide = analyse)');
// anciens modèles sans relation : l'écran garde leur tracé d'origine (boucle.tracee), la relation par défaut = somme des variables
ok(S.relationDe({ donnees: { variables: [{ nom: 'A', formule: '1' }, { nom: 'B', formule: '2' }] } }) === 'V1 + V2', 'ancien modèle : relation par défaut = somme des variables');

// un point à chaque pas de la FRÉQUENCE du modèle, sur la fenêtre visible ; la courbe continue au-delà de la durée du modèle (24 mois ici) ; point d'abord à aujourd'hui (t = 0)
{ const pas = { A: 365.25, S: 7, J: 1, M: 30.4375 }, fen = { dLo: -100, dHi: 6 * 365.25 }; // 6 ans devant soi
  const A = S.courbePas(noesis, 1, { pasJ: pas.A, uJ: pas.A, dLo: fen.dLo, dHi: fen.dHi, max: 500 }).pts, Mo = S.courbePas(noesis, 1, { pasJ: pas.M, uJ: pas.M, dLo: fen.dLo, dHi: fen.dHi, max: 500 }).pts, Se = S.courbePas(noesis, 1, { pasJ: pas.S, uJ: pas.S, dLo: fen.dLo, dHi: fen.dHi, max: 500 }).pts;
  ok(A[0].d === 0 && Math.abs(A[0].v - 400) < 1e-6 && Math.abs(A[1].d - 365.25) < 1e-6 && Math.abs(A[1].v - 400 * Math.pow(1.15, 1)) < 1e-6 && A.length >= 4, 'fréquence annuelle : un point par année (t = 0, 1, 2, 3 ans), départ à 400');
  ok(Mo.length > A.length * 8 && Se.length > Mo.length * 3, 'fréquence plus fine = plus de points (année < mois < semaine : ' + [A.length, Mo.length, Se.length].join(' < ') + ')');
  ok(Mo[40].d > 24 * 30.4375 && Mo[40].v > Mo[30].v && Math.abs(Mo[40].v - 400 * Math.pow(1.15, 40)) < 1e-3, 'la courbe continue au-delà des 24 mois du modèle (mois 40 = 400 × 1,15^40)');
  ok(Mo[1].vars && Mo[1].vars[1] === 15 && Mo[1].vars[0] === 400, 'chaque point garde les valeurs des variables (400 et 15 %)'); }
// fréquence de base + conversion : 400 $/mois affiché par année = ×12 ; par semaine = ÷ (30,4375 ÷ 7) ; un taux se compose ; un stock ne change pas ; t reste en mois
{ const nf = Object.assign({}, noesis, { donnees: Object.assign({}, noesis.donnees, { unites: { y: { t: 'devise', u: '$' } } }) }); const f = (aff) => S.courbePas(nf, 1, { pasJ: 30.4375, uJ: 30.4375, dLo: -1, dHi: 35, max: 500, aff }).pts[1]; const base = f('M'), an = f('A'), sem = f('S');
  ok(Math.abs(an.v / base.v - 12) < 1e-6 && Math.abs(an.vars[0] - 4800) < 1e-6, '400 $/mois affiché par année = 4 800 $/an (× 12), le résultat aussi');
  ok(Math.abs(sem.vars[0] - 400 * 7 / 30.4375) < 1e-6 && Math.abs(sem.v / base.v - 7 / 30.4375) < 1e-9, 'par semaine : divisé par le nombre de semaines du mois');
  ok(Math.abs(an.vars[1] - (Math.pow(1.15, 12) - 1) * 100) < 1e-6 && Math.abs(sem.vars[1] - (Math.pow(1.15, 7 / 30.4375) - 1) * 100) < 1e-9, 'un taux de croissance se convertit en composé : 15 %/mois = ' + an.vars[1].toFixed(1) + ' %/an');
  ok(Math.abs(an.t - 1) < 1e-9, 't reste en mois (de la base) quelle que soit la fréquence affichée');
  ok(S.conv('stock', 12, 50) === 50 && S.nature({ donnees: {} }, { unite: 'pers.' }) === 'stock' && S.nature({ donnees: {} }, { unite: '$', flux: false }) === 'stock' && S.uniteAff(nf, 'A') === '$ / an' && S.uniteAff(nf, 'M') === '$ / mois', 'un stock (clients, capital) ne se divise pas ; unité affichée « $ / mois », « $ / an »'); }
console.log(failed ? failed + ' échec(s)' : 'Tout est bon'); process.exit(failed ? 1 : 0);
