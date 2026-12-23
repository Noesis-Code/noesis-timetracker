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
console.log(failed ? failed + ' échec(s)' : 'Tout est bon'); process.exit(failed ? 1 : 0);
