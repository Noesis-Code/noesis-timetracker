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
ok(/class=\\"otZone\\"/.test(src) && /zone\(kM, kH, 'var\(--good\)'\) \+ zone\(kM, kB, 'var\(--danger\)'\)/.test(src), 'zones translucides vert (Moyen→Haut) et rouge (Moyen→Bas) dessinées par chronoPaint du moteur');
ok(/da > 0 && !st\.model/.test(corps('chronoPaint')), 'un modèle : pas de points');
ok(!/st\.model/.test(corps('bindGestures')), 'gestes : un seul chemin pour le graphique et le modèle (aucune variante modèle dans bindGestures)');
ok(/mode = py >= geo\.Lc - 4 \? 'dates' : \(st\.pw > \.5 && px >= geo\.xR && py > 10 \? 'valeurs'/.test(corps('bindGestures')), 'glisser sur l\'axe des ordonnées (zone à droite de geo.xR) = zoom/échelle verticale : même zone et même code qu\'au graphique existant');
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
console.log(failed ? failed + ' échec(s)' : 'Tout est bon'); process.exit(failed ? 1 : 0);
