// VERROU des règles validées par Émilien sur le Graphique : chaque règle = une assertion nommée. Si un changement ailleurs en défait une, ce test échoue.
// À relancer avant TOUT push qui touche public/js/objectifs-temps.js, revenu-panneau.js, scenarios.js ou leurs CSS.
const fs = require('fs'), path = require('path');
const rd = (f) => fs.readFileSync(path.join(__dirname, '../public/' + f), 'utf8');
const T = rd('js/objectifs-temps.js'), P = rd('js/revenu-panneau.js'), SC = rd('js/scenarios.js'), CSS = rd('css/graphique-revenu.css'), CMP = rd('js/composants.js'), CMPC = rd('css/composants.css');
let failed = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  ÉCHEC  ') + m); if (!c) failed++; };
const i0 = T.indexOf("if (uniAx()) { // AXE UNIQUE des dates"), i1 = T.indexOf('    var CH = isCH();', i0), AX = i0 >= 0 && i1 > i0 ? T.slice(i0, i1) : '';
ok(AX.length > 200, 'axe des dates d’un modèle (Lignes) présent');
// (a) axe Lignes
ok(/var AXT = \{ J: 1, S: 7, P: 28, A: 365\.25 \}/.test(T), 'axe : un trait par unité (J 1 j, S 7 j, P 28 j, A 365,25 j)');
ok(/var TK_MARK = \.7, TK_SOFT = \.35/.test(T), 'axe : opacité 0,7 avec inscription, 0,35 sans (nuances de l’axe des ordonnées)');
ok(/opacity="' \+ \(lab \? TK_MARK : TK_SOFT\)/.test(AX), 'axe : le trait prend 0,7 avec inscription et 0,35 sans');
ok(/\(tk \+ 9\)/.test(AX) && !/\(lab \? 9 : 5\)/.test(AX), 'axe : tous les traits ont la MÊME longueur');
ok(!/<line[^>]*x1="' \+ pL/.test(AX) && !/otAxis/.test(AX), 'axe : aucune ligne d’axe sous les dates (seule la ligne du 0 existe)');
ok(/pxD >= 34 \|\| dw\.getUTCDay\(\) === 1/.test(AX), 'axe Jour : chaque jour s’écrit à partir de 34 px, sinon le lundi');
ok(/pxD \* 7 >= 34 \? kw < 53 : kw < 52 && kw % 4 === 0\) \? 'S' \+ \(1 \+ kw\)/.test(AX), 'axe Semaine : S1, S2… puis seulement S1 S5 S9 S13');
ok(/pxD \* 28 >= 20 \? 'P' \+ Math\.min\(kp \+ 1, 13\) : kp === 0 \? String\(ym\)/.test(AX), 'axe Période : P1 à P13 tant que ≥ 20 px (1 an tient en 13 numéros), sinon seule l’année au début de chaque année');
ok(/365\.25 \* pxD >= 34 \|\| ym % 5 === 0\) \? String\(ym\)/.test(AX), 'axe Année : chaque année, puis seulement 2025, 2030… (blocs de 5 ans)');
ok(/\(st\.scale === 'P' \? 365\.25 \/ 36 : \(AXT\[st\.scale\] \|\| 1\) \/ 8\) \* \(geo && geo\.Lm \? geo\.Lm : 280\)/.test(T), 'dézoom borné à ~8 px entre deux traits (Jour, Semaine, Année) ; EXCEPTION Période : ~7,5 ans (365,25 j par 36 px), un trait par période, années écrites');
ok(/var hz = fq === 'P' \? 13 \* 28 \/ 1\.12/.test(T), 'ouverture en Période : environ 1 an (P1 à P13 visibles)');
ok(/\[2 \* \(AXT\[st\.scale\] \|\| 1\), /.test(T), 'zoom avant bloqué à 2 graduations');
ok(!/setScale\([^)]*\)[^;]*(ls|tls)[^;]*auto/i.test(T) && /function setScale\(k\) \{ st\.scale = k;/.test(T), 'aucun changement automatique de fréquence (setScale n’est appelé que par le choix)');
// (b) croix
ok(/STICK = 6, UNSTICK = 6/.test(T), 'croix : seuil de collage 6 px (1 mm)');
ok(/function numPer\(/.test(T) && /tr\('Semaine'\) : tr\('Période'\)\) \+ ' ' \+ numPer\(t\)/.test(T), 'étiquette de la croix : « Période N (année) » / « Semaine N », jamais une date');
// (c) Paramètres du modèle
ok(/shTitle\.appendChild\(ti\)/.test(T) && /ti = el\('input', 'scTitle'\)/.test(T), 'Paramètres : le TITRE est le nom du modèle (modifiable au toucher)');
ok(/TMT\.ui\.meta\(/.test(P) && /meta: function/.test(CMP) && /\.cmpMeta/.test(CMPC), 'Paramètres : ligne Catégorie · Unité · Fréquence en symboles (composant partagé)');
ok(/TMT\.ui\.pastille|chip\(/.test(P) && /retirer\(tr\('Retirer la source'\)/.test(P), 'Paramètres : pastilles de sources avec ✕ rouge');
ok(/Rechercher une source dans les pôles/.test(P) && /Unité différente/.test(P), 'Paramètres : barre de recherche de source avec « Unité différente »');
ok(/Relation de la source/.test(P) && /Variables de la source/.test(P) && /TMT\.scenarios\.badge\('V'/.test(P), 'Paramètres : relation, variables, badges V');
ok(/otRevPlain/.test(P) && !/otRevCard'\), rl/.test(P) && /\.otRevPlain \{[^}]*flex-direction: column/.test(CSS), 'Paramètres : sections posées sur le fond, sans cadre');
ok(/Appliquer aux objectifs/.test(T) && /overscroll-behavior-y: none/.test(CSS), 'Paramètres : barre du bas « Appliquer aux objectifs » fixe (aucun rebond)');
ok(/otRevChipW \.cmpRemove--corner \{ top: -6px; right: -6px/.test(CSS), 'Paramètres : ✕ dans l’angle de la pastille');
ok(/function corb\(\)/.test(P) && /TMT\.scenarios\.corbeille/.test(P) && /function revDelete/.test(T) && /TMT\.ui\.confirm\(tr\('Supprimer ce modèle \?'\)/.test(T), 'Paramètres : corbeille de suppression (confirmation maison) sur TOUS les modèles, y compris revenus');
ok(/Points de la ligne/.test(P) && /x\.f \? 'V1 ×/.test(P), 'Paramètres : tableau des variables aussi pour une source tracée à la main (pas de modèle sans tableau)');
ok(/function fmtY\(v, u\)/.test(T) && /replace\(\/\\s\*\\\/\\s\*\.\*\$\//.test(T), 'ordonnées : jamais la fréquence dans l\u2019étiquette (« 8 M$ », pas « / période »)');
ok(/\[1e9, 'G'\]/.test(T) && /\[1e6, 'M'\]/.test(T) && /\[1e3, 'k'\]/.test(T) && /fmtY\(v, unit\)/.test(T), 'ordonnées : abréviations k, M, G (au plus 1 décimale), axe branché sur fmtY');
ok(/aujSans = !!st\.model/.test(T) && /!aujSans\) o \+= '<line class="otToday"/.test(T) && /ana < \.999 && !aujSans/.test(T), 'aujourd\u2019hui : aucune ligne ni grisé pour un modèle sans passé réel (analyse seule / prévision seule)');
ok(!/otLegV/.test(T) && /color: var\(--text\); display: flex/.test(CSS) && /rN\.left \+ rN\.width \/ 2/.test(T), 'légende : flèche blanche centrée sur le N, aucune valeur dans la légende');
ok(/c: 'var\(--danger\)'/.test(T) && /c: 'var\(--good\)'/.test(T), 'courbes d\u2019une même activité : le plus négatif en rouge, le plus positif en vert');
ok(/g.length >= 4 \? MID_W\[/.test(T) && /MID_W = \[1\.5, 2\.4, 3\.3, 4\.2, 5\.1\]/.test(T), 'courbes : à partir de 4 modèles d\u2019une même activité, le milieu se distingue par l\u2019épaisseur (valeurs communes)');
ok(!/dash: REV_TIRETS\[k % 4\], w: 2\.4/.test(T), 'courbes : aucun pointillé pour distinguer un modèle');
ok(/function mqModelOf\(\)/.test(T) && /isCH\(\) && mqModelOf\(\) && st\.sheet !== 'n'/.test(T) && /\^rm\(\\d\+\)_/.test(T), 'Modifier : présent avec plusieurs modèles dès que la croix est collée à une courbe (le modèle de la courbe)');
ok(/un = !!revM1\(\)/.test(T) && /st\.mqM = mqm/.test(T) && /st\.mqM = null; closeSheet\(\)/.test(T), 'Modifier à plusieurs modèles : seuls le modèle visé est édité et enregistré, les autres restent affichés et inchangés');
ok(!/REV_TIRETS\[/.test(T) && !/dash: '2 3'/.test(T) && !/dash: '2 4', w: 1\.5/.test(T) && !/\.dash = \['', '6 4'/.test(T), 'pointillé : jamais pour distinguer un modèle, une source Externe, un total ou un ancien modèle (réservé aux secteurs)');
ok(/function uniAx\(\) \{ return true; \}/.test(T) && /uniAx\(\) \? \[2 \* \(AXT/.test(T) && /function anaOuv\(k\) \{ return Math\.log\(\{ J: 35, S: 100, P: 380, A: 2900/.test(T), 'axe unique : la même règle (traits, nuances, inscriptions, bornes de zoom) pour l’analyse du Chrono sans modèle, Lignes et Barres ; ouverture lisible à chaque fréquence');
ok(!/for \(var y = ty0; y <= ty1; y\+\+\) \{\n      var j = offOf/.test(T) && !/daA/.test(T) && !/nearY/.test(T), 'axe unique : l’ancien axe (années/périodes en fondu) est supprimé de TOUTES les vues');
if (failed) { console.log(failed + ' échec(s)'); process.exit(1); } console.log('Tout est bon');
