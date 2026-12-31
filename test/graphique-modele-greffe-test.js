// Non-régression du graphique : un modèle se GREFFE sur le moteur existant (il fournit des séries), il ne redessine rien.
// Garde de structure sur public/js/objectifs-temps.js : si quelqu'un redonne au modèle son propre tracé, ses propres bornes de zoom,
// sa propre sélection ou ses propres barres, ce test échoue. Les fonctions du graphique existant (zoom, sélection, Lignes/Barres,
// axe Y à droite) doivent rester les MÊMES avec et sans modèle : on vérifie qu'aucune n'a de variante « modèle » séparée.
const fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '../public/js/objectifs-temps.js'), 'utf8');
let failed = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  ÉCHEC  ') + m); if (!c) failed++; };
const corps = (nom) => { const i = src.indexOf('function ' + nom + '('); if (i < 0) return ''; let d = 0, k = src.indexOf('{', i); const a = k; for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) break; } } return src.slice(a, k + 1); };

// 1. plus aucun rendu propre au modèle
['modDraw', 'modSel', 'modPts', 'psel'].forEach((n) => ok(!new RegExp('\\b' + n + '\\b').test(src), 'plus de « ' + n + ' » : le modèle n’a pas de tracé à lui'));
ok(/function modelInto\(by\)/.test(src), 'le modèle fournit ses séries par modelInto() (valeur par date à la fréquence affichée)');
ok(/if \(st\.model\) modelInto\(by\)/.test(corps('buildLanes')), 'buildLanes alimente le moteur avec les séries du modèle');

// 2. le moteur est partagé : zoom, défilement, sélection, axe Y n'ont AUCUNE variante modèle
const sans = ['clampTr', 'setScale', 'tapAt', 'chRows'];
ok(!/st\.model/.test(corps('clampTr')), 'défilement : mêmes bornes avec et sans modèle');
ok(/st\.model \? \[ZMIN, ZMAX\]/.test(corps('clampLs')), 'zoom du temps d\'un modèle : libre (ZMIN à ZMAX), aucune borne par fréquence');
const sc = fs.readFileSync(require('path').join(__dirname, '../public/js/scenarios.js'), 'utf8');
ok(/Prudent: 'var\(--danger\)', 'Réaliste': 'var\(--text\)', Ambitieux: 'var\(--good\)'/.test(sc), 'Bas = rouge, Moyen = ligne blanche (couleur du texte), Haut = vert (couleurs sémantiques existantes)');
ok(/da > 0 && !st\.model/.test(corps('chronoPaint')), 'un modèle : pas de points');
ok(!/st\.model/.test(corps('bindGestures')), 'gestes : un seul chemin pour le graphique et le modèle (aucune variante modèle dans bindGestures)');
ok(/mode = py >= geo\.Lc - 4 \? 'dates' : \(st\.pw > \.5 && px >= geo\.xR - \(modAx\(\) \? 4 : 0\) && py > 10 \? 'valeurs'/.test(corps('bindGestures')), 'glisser sur l\'axe des ordonnées (zone à droite de geo.xR) = zoom/échelle verticale : même zone et même code qu\'au graphique existant');
ok(/mode === 'valeurs'\) \{ st\.ys = cl\(st\.ys \* Math\.exp\(-dy \* \.008\), ysMin\(\), ysMax\(\)\)/.test(corps('bindGestures')), 'le zoom vertical passe par ysMin()/ysMax() (seules bornes, élargies pour un modèle)');
ok(/YS_MIN_MOD = \.02, YS_MAX_MOD = 400/.test(src) && /function ysMax\(\) \{ return st\.model \? YS_MAX_MOD : YS_MAX; \}/.test(src) && /if \(st\.model\) return YS_MIN_MOD/.test(src), 'zoom des valeurs (axe vertical) d\'un modèle : plage élargie, la fenêtre de 24 périodes n\'est que le cadrage initial');
ok(!/st\.model/.test(corps('tapAt')), 'toucher / sélection : la même fonction avec et sans modèle (trait vertical + valeurs sur l’axe des ordonnées)');
ok(!/st\.model/.test(corps('setScale')) && /prepare\(\)/.test(corps('setScale')), 'changer la fréquence recalcule les points du modèle à la fréquence affichée par le même chemin');
ok(/function isCH\(\) \{ return !!st\.model \|\|/.test(src), 'un modèle prend le tracé des courbes datées (lignes, barres, repère, étiquettes au bord droit)');
ok(/Object\.keys\(tA\)\.forEach/.test(src), 'axe Y : graduations à droite, les mêmes avec et sans modèle');
ok(/st\.cstyle === 'B'/.test(corps('chronoPaint')) && /if \(st\.model\)/.test(corps('chronoPaint')), 'Barres : même fonction, un modèle y trace une barre par scénario');

// 3. horizon fini : 24 périodes de la fréquence de base, pas de série infinie
const mi = corps('modelInto');
ok(/hz = 24 \* SC\.BASE_J\[base\]/.test(mi) && /dHi: hz/.test(mi) && /q\.d <= hz/.test(mi), 'la série couvre 24 périodes de la fréquence de base, rien au-delà');

// 4. les limites de zoom sont celles des fréquences du graphique (aucune borne propre au modèle)
ok(/var ZB = \{ J: \[1\.5, 90\], S: \[14, 400\], P: \[56, 1100\], A: \[365, 5500\] \}/.test(src), 'bornes de zoom par fréquence inchangées');
// 5. scénarios de revenu (27 déc. 2026) : plus d'écart automatique ni de zones ; le modèle ne fait que fournir des lignes au moteur
ok(!/otZone/.test(src) && !/zone\(k/.test(src), 'plus de zones translucides ni d\'écart automatique Bas/Moyen/Haut');
ok(/if \(md\.revenu\) \{ if \(m === revL\(\)\[0\]\) revenuInto\(by\)/.test(corps('modelInto')), 'un modèle de revenu fournit ses lignes par revenuInto() au moteur existant');
ok(/function revenuInto\(by\)/.test(src) && !/<polyline/.test(corps('revenuInto')) && !/innerHTML/.test(corps('revenuInto')), 'revenuInto ne dessine rien : il remplit des séries');
ok(/revCibleMax\(\)/.test(src), 'les cibles entrent dans l\'échelle verticale');
const R = require('../public/js/revenu.js');
const r = R.vide(); const scn = r.scenarios[0]; scn.sources.push({ id: 'x1', nom: 'A', act: '1', pts: [[100, 0], [200, 1000]] }, { id: 'x2', nom: 'B', act: null, pts: [[150, 500]] });
ok(R.points(scn.sources[0].pts, 50) === 0 && R.points(scn.sources[0].pts, 150) === 500 && R.points(scn.sources[0].pts, 900) === 1000, 'points : 0 avant le premier, interpolation linéaire, valeur tenue après le dernier');
ok(R.total(r, scn, 150, 100) === 1000, 'la ligne d\'un scnénario = la somme de ses sources');
r.vars['7'] = { clients: 10, prix: 20, couts: 0, g: 0 }; const f = { id: 'f', f: 1, act: '7' };
ok(Math.round(R.valeur(r, f, 100, 100)) === Math.round(200 / 4.33) && Math.round(R.valeur(Object.assign({}, r, {}), Object.assign({}, f, { ov: { prix: 40 } }), 100, 100)) === Math.round(400 / 4.33), 'formule : variables de l\'activité, écart propre au scnénario (surcharge)');
ok(R.atteint(r, scn, { montant: 900 }, 100, 400) != null && R.atteint(r, scn, { montant: 99999 }, 100, 400) == null, 'cible : jour où elle est atteinte, ou jamais');
ok(R.pasZoom(2000) === 91 && R.pasZoom(400) === 30 && R.pasZoom(100) === 7, 'zoom large = trimestres, moyen = mois, serré = semaines');
const sp = R.poser({ pts: [[10, 5], [20, 5]] }, 20, 15, 123); ok(JSON.stringify(sp.pts) === '[[10,5],[15,120]]', 'un point glissé quitte son jour et se pose au nouveau');
const net = R.nettoyer({ scenarios: [{ id: 'a', nom: 'X', sources: [{ id: 'q', nom: 'S', act: null, pts: [[1, 2], ['x', 1]] }] }], cibles: [{ nom: 'c', montant: 5, jour: 9 }, { montant: 'z' }], vars: { 1: { clients: 5000, prix: 3 } } });
ok(net.scenarios[0].sources[0].pts.length === 1 && net.cibles.length === 1 && net.vars['1'].clients === 1000, 'nettoyer : formes invalides retirées, valeurs bornées');
// 6. modification sur le graphique lui-même (27 déc. 2026) : pas de réglages sous le graphique, double-tap = modification, « Bibliothèque » devient « Enregistrer », valeurs négatives
ok(!/otRev hidden'\); frame\.appendChild/.test(src), 'aucun panneau de réglages sous le graphique');
ok(/mqOk\(\)/.test(corps('revBtn')) && /modifOn/.test(corps('revBtn')) && /tabbarModify otModifBtn/.test(src) && !/otSave/.test(corps('revBtn')), 'croix collée à une courbe SEULEMENT : un seul bouton blanc « Modifier » remplace Bibliothèque, fréquence et N (le « + » reste) ; plus d\'Enregistrer dans la barre du bas');
ok(/function revDiscard\(\)/.test(src) && /revDiscard\(\); st\.revSnapM = null; closeSheet/.test(src), 'sans enregistrer, rien n\'est gardé');
ok(!/Math\.max\(0, \(\(v\.clients/.test(fs.readFileSync(require('path').join(__dirname, '../public/js/revenu.js'), 'utf8')), 'aucun plancher à 0 dans la formule');
ok(/ybn = ng \* ppd/.test(src) && /function yS\(c\) \{ return y0 - yo - ybn - c \* ppd; \}/.test(src), 'l\'axe des valeurs s\'étend sous le 0');
ok(require('../public/js/revenu.js').valeur({ vars: {} }, { f: 1, act: 'a', ov: { clients: 1, prix: 1, couts: 500 } }, 0, 0) < 0, 'un bénéfice négatif reste négatif');
// 7. la sélection dans la Bibliothèque fait le mode (28 déc. 2026) : plus de Détail / Comparer, tri par unité, formule = point glissé + question
ok(!/Détail|Comparer/.test(fs.readFileSync(require('path').join(__dirname, '../public/js/revenu-panneau.js'), 'utf8')), 'plus de boutons Détail / Comparer');
ok(/function revM1\(\) \{ var l = revL\(\); return l\.length === 1 && st\.model\.length === 1/.test(src), 'un seul modèle choisi = modification, plusieurs = comparaison');
const RV = require('../public/js/revenu.js'), fx = { f: 1, act: null, ov: { clients: 30, prix: 25, couts: 600, g: 8 } }, v8 = RV.valeur({ vars: {} }, fx, 243, 0);
ok(Math.abs(RV.valeur({ vars: {} }, Object.assign({}, fx, { ov: Object.assign({}, fx.ov, { g: RV.resoudre({ vars: {} }, fx, 'g', 243, v8 * 1.5, 0).nouveau }) }), 243, 0) - v8 * 1.5) < v8 * 0.05, 'la valeur calculée atteint bien le montant demandé');
ok(RV.resoudre({ vars: {} }, fx, 'couts', 243, 100000, 0).ok === false && RV.nettoyer({ unite: 'h' }).unite === 'h' && RV.nettoyer({}).unite === '$', 'hors limite = impossible ; l\'unité est gardée');
// 8. rattachement d'une source à une activité, un pôle ou un secteur (28 déc. 2026) ; le mot « scénario » n'est plus dans les réglages ; « + » copie un modèle
const PNL = fs.readFileSync(require('path').join(__dirname, '../public/js/revenu-panneau.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//, '');
ok(!/cénario/i.test(PNL.replace(/\/\/.*$/gm, '')), 'plus de « scénario » dans les réglages');
ok(/TMT\.fillCategorySelect/.test(PNL) && /window\.TMT\.fillCategorySelect = fillCategorySelect/.test(fs.readFileSync(require('path').join(__dirname, '../public/app.js'), 'utf8')), 'le sélecteur existant de pôle / secteur est réutilisé');
ok(/TMT\.poleColor/.test(corps('revCol')) && /function revCopy\(\)/.test(src), 'la couleur est celle du pôle ; « + » copie un modèle');
ok(require('../public/js/revenu.js').nettoyer({ scenarios: [{ sources: [{ act: '3', cat: 'c2', pts: [] }, { act: null, cat: 'c2', pts: [] }] }] }).scenarios[0].sources.map(function (q) { return q.cat || '-'; }).join() === 'c2,-', 'cat gardé seulement avec une activité');
// 9. croix de repérage, Bibliothèque par unité, le N à part (28 déc. 2026) : mode Lignes seulement ; Barres inchangé
ok(!/revDrag|revGrille|revAsk|data-h|otRevPt/.test(src) && !/lastTap/.test(src) && /lq\.armed/.test(corps('bindGestures')) && /> 10/.test(corps('bindGestures')), 'aucun point ni poignée (0 point par défaut) ; la croix se pose par un appui long immobile (500 ms, 10 px), doigt retiré, plus de double toucher');
ok(/if \(st\.cross\) \{ st\.cross = null/.test(corps('revTap')), 'un simple toucher retire la croix');
ok(!/Math\.max\(7, CHSPAN/.test(src) && /RVU\.fixer\(x, j, v, w\)/.test(corps('placeCross')), 'l\'écart est local : le pas de la fréquence, rien d\'étalé aux périodes voisines');
ok(!/lbls\.push/.test(corps('chronoPaint')) && /legSync\(\)/.test(corps('chronoPaint')) && /function legItems/.test(src) && /document\.addEventListener\('pointerdown', legDown, true\)/.test(src) && /TMT\.ui\.pastille\(it\.kind, it\.col\)/.test(src) && !/rotate\(/.test(corps('chronoPaint')), 'légende repliable : plus de nom écrit sur les courbes ; une flèche ouvre un panneau (un modèle par ligne, ou une source par ligne) fermé par un toucher n\'importe où ; pastille C partagée');
ok(!/crCell/.test(corps('crossMod')) && /otCrTag/.test(corps('crossMod')) && /c\.xR \+ 2/.test(corps('crossMod')) && /c\.Lc \+ 4/.test(corps('crossMod')), 'la croix : date à l\'axe et valeur sur l\'axe des ordonnées, plus de cellule blanche en haut');
ok(/revTap\(x, y\)/.test(corps('tapAt')) && /st\.cstyle === 'B'\) return false/.test(corps('revTap')) && /crossPlace\(lq\.qx, lq\.qy\)/.test(corps('bindGestures')) && /st\.cross = \{ mod: true, d: dayAt\(x\), v: vAtY\(/.test(corps('crossPlace')) && /st\.cross = \{ mod: true, d: snapD\(dayAt\(x\)\), lid: n0\.id \}/.test(corps('crossPlace')), 'la croix se pose PARTOUT (libre : date et valeur sous le doigt) ; à moins de STICK px d\'une courbe elle s\'y colle (Lignes seulement)');
ok(/crossOn\(\)/.test(corps('bindGestures')) && /mode === 'xc'\) \{[^\n]*var rq/.test(corps('bindGestures')) && /function crossOn\(\)/.test(src) && /GELÉ/.test(corps('bindGestures')) && /crossDrag\(xc, ddx, ddy\)/.test(corps('bindGestures')) && /q\.px \+ dx/.test(corps('crossDrag')) && /q\.py \+ dy/.test(corps('crossDrag')), 'croix affichée : graphique gelé, le doigt posé n\'importe où déplace la croix, de façon relative, sur les deux axes quand elle est libre');
ok(/var STICK = 6, UNSTICK = 6/.test(src) && /cr\.lid = n1\.id/.test(corps('crossDrag')) && /Math\.abs\(q\.pull\) > UNSTICK/.test(corps('crossDrag')) && /cr\.skip/.test(corps('crossDrag')) && /L\.fn\(st\.today \+ cr\.d\)/.test(corps('crossMod')) && /cr\.v/.test(corps('crossMod')), 'collée : à moins de ~1 mm (4 px) d\'une courbe, valeur lue sur la courbe ; on la décolle en tirant (4 px) ; libre sinon');
ok(/otCrPlus/.test(corps('crossMod')) && !/stuck \? '<rect class="otCrTag" x="' \+ vx/.test(corps('crossMod')) && /tgToast\(tr\('Cible ajoutée'\)\)/.test(corps('tgAsk')) && /TMT\.ui\.confirm/.test(corps('tgAsk')) && /function tgToast\(txt\)/.test(src) && /tasksToast cmpGlass/.test(corps('tgToast')), 'le petit « + » à côté de l\'étiquette de valeur (collée ou libre) ouvre un pop-up (valeur exacte préremplie) puis pose la cible et affiche « Cible ajoutée » (bulle de verre existante) ; la cellule blanche du haut seulement quand la croix est collée');
ok(!/libLpDone|cardPress|libSel/.test(src), 'plus d\'appui long dans la Bibliothèque : la sélection se fait par le petit « + » de chaque carte');
ok(/tgOn\(\) && st\.cstyle !== 'B'\) o \+= revOverlay/.test(src), 'Barres : cibles et noms au bout limités au mode Lignes');
ok(/crField\(/.test(corps('placeCross')) && /RVU\.fixer\(/.test(corps('placeCross')) && /RVU\.locPoser\(/.test(corps('placeCross')), 'valeur modifiable en haut : champ pour une courbe à points, variables de la période pour une formule');
{ const RV2 = require('../public/js/revenu.js'), r2 = RV2.vide(), f2 = { id: 'f', f: 1, act: null, ov: { clients: 10, prix: 20, couts: 0, g: 0 } }, b0 = RV2.valeur(r2, f2, 100, 0); RV2.locPoser(r2, f2, 100, 28, 'prix', 40); ok(Math.abs(RV2.valeur(r2, f2, 128, 0) - RV2.valeur({ vars: {} }, Object.assign({}, f2, { loc: null }), 128, 0)) < 1e-6 && Math.abs(RV2.valeur(r2, f2, 72, 0) - RV2.valeur({ vars: {} }, Object.assign({}, f2, { loc: null }), 72, 0)) < 1e-6, 'la période voisine garde sa valeur');
  { const fp = RV2.fixer({ pts: [[0, 5], [300, 5]] }, 100, 50, 28); ok(RV2.points(fp.pts, 72) === 5 && RV2.points(fp.pts, 128) === 5 && RV2.points(fp.pts, 100) === 50, 'courbe à points : seule la période modifiée change'); }
  ok(Math.abs(RV2.valeur(r2, f2, 100, 0) - 2 * b0) < 1e-6 && Math.abs(RV2.valeur(r2, f2, 140, 0) - b0) < 1e-6 && RV2.valeur(r2, f2, 114, 0) > b0 && RV2.valeur(r2, f2, 114, 0) < 2 * b0, 'formule : écart local à une seule période, les autres gardent le modèle, la courbe relie sans saut vertical');
  RV2.locPoser(r2, f2, 100, 28, 'prix', 20); ok(RV2.locDe(f2, 100) === null, 'revenir à la valeur du modèle retire l\'écart'); ok(RV2.fixer({ pts: [[10, 5]] }, 20, 7.5).pts.length === 2, 'courbe à points : la valeur de la période est un point exact'); }
ok(/mfb\.addEventListener\('click', mqStart\)/.test(src), 'le bouton « Modifier » (le même que la page Objectifs) ouvre les questions');
ok(/function bibN\(on\)/.test(src) && /bibN\(bib\)/.test(corps('showSheet')) && /'Modèles', 'Discussion'/.test(corps('discToggle')) && !/Réglages/.test(corps('discToggle')), 'le N DANS la Bibliothèque : la Discussion seule (Modèles | Discussion), sans réglages du graphique');
ok(/function openN\(\)/.test(src) && /#tabbarAi/.test(src) && /'Discussion', 'Réglages'/.test(corps('openN')) && /if \(st\.sheet === 'par'/.test(corps('openN')), 'le N HORS Bibliothèque (barre des volets) : Discussion | Réglages, deux N distincts');
ok(/function pageEl\(p\)/.test(src) && /disc\.mode === 'lib'/.test(corps('pageEl')) && !/\['Modèles', 0\], \['Discussion', 1\], \['Réglages'/.test(src), 'balayage : (A) Modèles | Discussion dans la Bibliothèque, (B) Discussion | Réglages hors Bibliothèque');
ok(/TMT\.revenuPanneau\.render/.test(corps('revPanel')) && /Choisis une courbe/.test(corps('regFill')) && !/cible/i.test(fs.readFileSync(require('path').join(__dirname, '../public/js/revenu-panneau.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//, '').replace(/\/\/.*$/gm, '')), 'Réglages = le même éditeur que la page du modèle, sans cibles ; sans modèle choisi : invitation');
ok(/modEdit\(TMT\.scenarios\.vide\(\)\)/.test(corps('parShow')) && !/revNew/.test(src), '+ Modèle : la page de création d\'avant (aucune ligne à 0)');
ok(/function tgList\(\)/.test(src) && /tgYHit/.test(corps('bindGestures')) && /tgAsk\(st\.crYTag\.v\)/.test(corps('bindGestures')) && /tgMigre\(\)/.test(corps('modLoad')) && /cmpRemove|removeBtn/.test(src) && /franchit|rows\[i\]\.v\[k\]/.test(corps('revOverlay')), 'cibles : du graphique (par unité), posées en touchant l\'étiquette Y de la croix, ✕ rouge, franchissement marqué, migrées hors des modèles');
ok(/mesSeg\(\[LB\.all, LB\['\$'\], LB\.h\]/.test(corps('modNodes')) && /u !== 'all'/.test(corps('modNodes')) && /libU\(m\) !== u\) return/.test(corps('modNodes')) && !/otSub/.test(corps('modNodes')), 'Bibliothèque : filtre d\'unité (cmpSeg existant) sous la recherche, « Toutes » par défaut');
ok(/cmpRemove cmpRemove--pick/.test(corps('modNodes')) && /libPick\(m\)/.test(corps('modNodes')) && /revEdit\(m\)/.test(corps('modNodes')) && /modEdit\(JSON/.test(corps('modNodes')) && !/otLibMeta', ns/.test(corps('modNodes')), 'carte : titre + unité (pas de nom de source), « + » rond en haut à droite = choisir ; toucher ailleurs = réglages (revenu : revEdit, anciens : le tableau d\'avant)');
ok(/libU\(x\) !== u\) \{ scDrop\(x\)/.test(corps('libPick')) && /scPut\(JSON/.test(corps('libPick')) && /if \(libOn\(m\)\) scDrop\(m\)/.test(corps('libPick')) && /Unité différente/.test(corps('libPick')), '« + » : choisit / retire ; une autre unité retire d\'abord la sélection précédente (message court)');
ok(!/showSheet\('rev'/.test(corps('revEdit')) && /closeAll\(\)/.test(corps('revEdit')) && /openN\(\); discSlide\(1\)/.test(corps('revEdit')), 'toucher un modèle de revenu ailleurs que sur le « + » : la page Réglages du graphique existante, aucune feuille nouvelle');
const cmp = fs.readFileSync(require('path').join(__dirname, '../public/css/composants.css'), 'utf8');
ok(/\.cmpRemove--pick \{ width: 20px; height: 20px; background-color: var\(--purple\)/.test(cmp) && /\.cmpRemove--pick\.on \{ background-color: var\(--good\)/.test(cmp) && !/#[0-9a-fA-F]{6}/.test(cmp.split('\n').filter((l) => /cmpRemove--pick/.test(l)).join('').replace(/%2315111C/g, '')), '« + » violet puis ✓ vert : variante de .cmpRemove (R29), couleurs par variables',);
ok(/ratChamp\(/.test(fs.readFileSync(require('path').join(__dirname, '../public/js/revenu-panneau.js'), 'utf8')) && /TMT\.ratChamp/.test(fs.readFileSync(require('path').join(__dirname, '../public/js/scenarios.js'), 'utf8')) && /md\.rat \? revCol\(md\.rat\)/.test(corps('modelInto')) && /rt \? revCol\(rt\)/.test(corps('revenuInto')), '« Rattaché à » : un seul champ, le même pour les anciens modèles et ceux de revenu ; la courbe prend la couleur du pôle');
ok(/if \(!isCH\(\) \|\| st\.cstyle === 'B'\) return false/.test(corps('revTap')) && /function crossOn\(\)[^\n]*isCH\(\)/.test(src) && /rvId = 'mod'/.test(corps('modelInto')) && /function lineVal\(/.test(src), 'appui long : la grande croix (libre, collée, « + » cible) pour TOUS les modèles et courbes datées, Barres inchangé');
ok(/\['dblclick', 'selectstart', 'contextmenu', 'dragstart'\]\.forEach/.test(corps('bindGestures')) && /\.otPlot \*[^}]*user-select: none; -webkit-touch-callout: none/.test(fs.readFileSync(require('path').join(__dirname, '../public/css/objectifs-temps.css'), 'utf8')), 'aucune loupe de sélection : user-select / touch-callout coupés et double toucher natif annulé, sur le tracé seulement');
ok(!/scénario/i.test(corps('modNodes')), 'plus de « scénario » dans la Bibliothèque');
ok(/function modAx\(\)/.test(src) && /function uniAx\(\)/.test(src) && /var AXU = \{ J: 7, S: 28, P: 365\.25, A: 365\.25 \}/.test(src) && /uniAx\(\) \? \[2 \* \(AXT/.test(corps('clampLs')) && /if \(uniAx\(\)\) \{ daA = 0/.test(src), 'axe d\'un modèle (Lignes) : une seule fréquence d\'axe, aucune graduation intermédiaire, zoom avant bloqué à 2 graduations, dézoom bloqué à ~8 px entre traits');
ok(/function rvF\(\)[^\n]*365\.25 \/ 7/.test(src) && /\* rvF\(\)/.test(corps('revenuInto')) && /tgBase\(g\) \* rvF\(\)/.test(corps('tgList')) && /b: v \/ rvF\(\)/.test(corps('tgAdd')) && /mq\.V = v \/ rvF\(\)/.test(src) && /function perLab\(\)/.test(src), 'ordonnées : l\'unité et les valeurs (courbes, croix, cibles, résultat visé) suivent la fréquence (jour = semaine/7, période = 4 semaines, année = 365,25/7), sans recalcul du modèle');
ok(/function segSync\(\)/.test(src) && /segSync\(\); st\.cross = null/.test(corps('scSync')) && /st\.cstyleAna = 'B'; st\.cstyle = 'L'/.test(corps('segSync')) && /st\.param !== 'chrono' \|\| !!st\.model/.test(corps('renderSeg')), 'prévision (un modèle affiché) : pas de pilule Lignes | Barres, seul le mode Lignes ; l\'analyse la retrouve avec son mode');
console.log(failed ? failed + ' échec(s)' : 'Tout est bon'); process.exit(failed ? 1 : 0);
