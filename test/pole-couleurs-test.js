// Couleurs de pôles (règle R47) : le standard design est la règle « plus clair / plus foncé » de l'ancienne fonction subProjectShade (public/app.js au commit 1efce081), déplacée à l'identique dans
// public/theme-palette.js (source unique) : TMT.poleColor(couleurActivité, index) donne EXACTEMENT les mêmes valeurs. Table ci-dessous = 9 couleurs d'activité × 5 rangs, calculées depuis 1efce081.
const fs = require('fs');
const path = require('path');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const P = require('../public/theme-palette.js');
const NEW = {"#a03933":["#f4dddc","#e6b2b0","#d78783","#c85952","#a03933"],"#99253c":["#f7dce1","#ebabb7","#de798d","#d03b59","#99253c"],"#659ECA":["#d5e5f1","#b9d3e7","#9dc1dd","#81b0d4","#659ECA"],"#9c7718":["#f3e2b4","#e8c569","#daa622","#bb8e1d","#9c7718"],"#46492f":["#e2e3d4","#b8bc97","#8e9560","#696d46","#46492f"],"#0b5661":["#afedf6","#20cce6","#15a4b8","#107c8b","#0b5661"],"#7462a6":["#e4e1ee","#c7c0db","#aba0c9","#8f80b7","#7462a6"],"#83585c":["#eae0e1","#d2bcbe","#ba989c","#a3757a","#83585c"],"#706b61":["#e4e2e0","#c6c3bd","#a9a49c","#8d877c","#706b61"]}; // table des 5 nuances de la palette du 5 déc. 2026 (règle des nuances inchangée)

const NEWP = ['#a03933', '#99253c', '#659ECA', '#9c7718', '#46492f', '#0b5661', '#7462a6', '#83585c', '#706b61'];
const LUXE = ['#531D28', '#7D3C2C', '#957637', '#183F2B', '#1A5854', '#659ECA', '#202E65', '#311B4B', '#9F323A'];
assert(P.DARK_PALETTE.length === 9 && P.DARK_PALETTE.every((c, i) => c === NEWP[i]) && P.LEGACY_LUXE_PALETTE.every((c, i) => c === LUXE[i]) && P.LIGHT_PALETTE.length === 9 && P.LEGACY_MINERAL_PALETTE.length === 9 && P.LEGACY_MINERAL_PALETTE[0] === '#A04B52', 'palette du 5 déc. (9 couleurs) ; Luxe gardée en LEGACY_LUXE_PALETTE, Minéral en LEGACY_MINERAL_PALETTE');
assert(Object.keys(NEW).every((c) => NEW[c].every((v, i) => P.poleColor(c, i) === v)) && require('../server/lib/theme').isInPalette('#531D28', 'dark') && require('../server/lib/theme').isInPalette('#8f521f', 'dark') && require('../server/lib/theme').isInPalette('#8c474d', 'light') && require('../server/lib/theme').isInPalette('#7b5190', 'dark') && P.LEGACY_V1_PALETTE.join() === '#8f521f,#8c474d,#7b5190,#7d5889' && require('../server/lib/theme').isInPalette('#a03933', 'light'), 'table des 5 nuances par couleur ; anciennes couleurs Luxe toujours valides (isInPalette)');
const L = (c) => P.labLightness(c);
let bad = 0;
P.DARK_PALETTE.forEach((c) => {
  const r = [0, 1, 2, 3, 4].map((i) => P.poleColor(c, i)), l = r.map(L);
  const ok = l.every((v, i) => i === 0 || v < l[i - 1]) && r[4] === c && Math.abs(l[0] - 90) < 1.5 && new Set(r).size === 5;
  if (!ok) { bad++; console.log('    écart ' + c + ' : ' + r.join(' ')); }
});
assert(bad === 0, 'chaque couleur d’activité est le rang LE PLUS FONCÉ de ses 5 nuances (toutes différentes, la plus claire à L* 90)');
assert(P.poleColor('#a03933', 5) === P.poleColor('#a03933', 0) && P.poleColor('#a03933', 6) === P.poleColor('#a03933', 1) && P.poleColor('#a03933', -1) === P.poleColor('#a03933', 4), 'au-delà de 5 pôles : index % 5');
assert(P.poleColor('#a03933', null) === '#a03933' && P.poleColor('#a03933', undefined) === '#a03933', 'sans index : la couleur de l’activité elle-même');
assert(P.poleColor('pas-une-couleur', 1) === 'pas-une-couleur', 'valeur invalide : rendue telle quelle');
assert(P.LIGHT_PALETTE.every((c) => /^#[0-9a-f]{6}$/i.test(P.poleColor(c, 2))) && P.LEGACY_DARK_PALETTE.every((c) => /^#[0-9a-f]{6}$/i.test(P.poleColor(c, 3))), 'toute couleur d’activité (claire, LEGACY_*) donne ses 5 nuances par la même règle');
assert(P.POLE_TINTS === undefined, 'aucun tableau de teintes inventé (POLE_TINTS supprimé)');
const h = (a) => require('crypto').createHash('sha1').update(a.join(',')).digest('hex');
assert(P.LEGACY_DARK_PALETTE.length === 16 && P.LEGACY_LIGHT_PALETTE.length === 8 && P.LEGACY_PROFILE_PALETTE.length === 9 && P.LEGACY_DARK_PALETTE[0] === '#9E2E2E' && P.LEGACY_LIGHT_PALETTE[7] === '#C089D2' && P.LEGACY_PROFILE_PALETTE[8] === '#A678B0', 'palettes LEGACY_* intactes');
const pal = fs.readFileSync(path.join(__dirname, '..', 'public', 'theme-palette.js'), 'utf8');
assert(pal.includes('var HI = 90;') && pal.includes('POLE_SHADE_COUNT = 5') && pal.includes('rank === POLE_SHADE_COUNT - 1'), 'la règle : 5 rangs, la couleur de l’activité = le rang le plus foncé (28 nov. 2026)');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'node_modules' || e.name === '.git' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]);
const files = ['public', 'trade-tracker/public'].filter((d) => fs.existsSync(path.join(__dirname, '..', d))).flatMap((d) => walk(path.join(__dirname, '..', d))).filter((p) => p.endsWith('.js') || p.endsWith('.html'));
const BAN = ['subProjectShade', 'SUB_PROJECT_SHADE_COUNT', 'POLE_TINTS', 'function hexToHsl', 'function hslToHex'];
const old = files.filter((p) => !p.endsWith('theme-palette.js') && BAN.some((x) => fs.readFileSync(p, 'utf8').includes(x)));
assert(old.length === 0, 'une seule source : aucune copie de la règle ni ancien nom ailleurs que dans theme-palette.js (' + (old.length ? old.map((p) => path.basename(p)).join(', ') : 'rien') + ')');
const users = files.filter((p) => fs.readFileSync(p, 'utf8').includes('TMT.poleColor(')).map((p) => path.basename(p)).sort();
assert(['app.js', 'aujourdhui.js', 'composants.js', 'objectifs-creer.js', 'objectifs-document-taches.js', 'objectifs-page2-objectif.js', 'stats-avance.js'].every((n) => users.indexOf(n) >= 0), 'tous les appels passent par TMT.poleColor (' + users.join(', ') + ')');
assert(pal.includes('root.TMT.poleColor = root.NOESIS_THEME_PALETTES.poleColor'), 'TMT.poleColor est publiée par theme-palette.js (chargé avant app.js)');
console.log(failed ? '\npole-couleurs-test : ' + failed + ' ÉCHEC(S)' : '\npole-couleurs-test : OK');
process.exit(failed ? 1 : 0);
