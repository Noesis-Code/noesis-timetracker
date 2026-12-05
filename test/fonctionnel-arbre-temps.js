// Test fonctionnel « Arbre dans le temps » (public/js/objectifs-temps.js + valeurs par paramètre du serveur). Usage : node test/fonctionnel-arbre-temps.js
//  A. Serveur (base réelle de démonstration, aucun appel réseau) : stockage des valeurs par paramètre, lecture seule, effacement avec l'objectif, classement Loi 25 (voir aussi privacy-tables-test.js).
//  B. Client : le VRAI fichier objectifs-temps.js tourne dans un DOM minimal (vm) alimenté par les vraies réponses du serveur :
//     palier → types d'objectifs (un point = un objectif du palier, jamais d'un autre), paramètre → seulement les objectifs qui ont une valeur et ordonnée proportionnelle à la valeur,
//     retour à « Aucun » → tous les points reviennent, axe des dates (glisser, pincer, Ctrl + molette : changer de palier ; plus de barre en bas), toucher un point → l'ancien arbre.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-arbre-temps-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
const db = require('../server/db');
require('../server/lib/seed-staging').seedStagingData(db);
require('../server/lib/seed-staging').seedDemoObjectivesOnStaging(db); // objectifs de démonstration + valeurs « Bénéfice » (comme au démarrage du serveur)
const objectifs = require('../server/lib/objectifs');
const valeurs = require('../server/lib/objectifs-valeurs');

let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
const rd = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// ---------------- A. Serveur ----------------
const user = db.prepare("SELECT id FROM users WHERE name = 'Emilien' AND lastName = 'Staging'").get();
assert(!!user, 'compte de démonstration présent');
const lu = valeurs.lire(user.id);
assert(lu.parametres.length === 1 && lu.parametres[0].cle === 'benefice' && lu.parametres[0].nom === 'Bénéfice', 'un seul paramètre connu avec valeurs : Bénéfice');
const ben = lu.valeurs.benefice || {};
const ids = Object.keys(ben).map(Number);
assert(ids.length >= 4 && ids.length < 20, 'quelques objectifs seulement ont une valeur (' + ids.length + ')');
assert([800, 2400, 4800].every((v) => Object.values(ben).includes(v)), 'valeurs de démonstration 800, 2 400 et 4 800 $ présentes');
const tous = objectifs.liste(user.id, 'tous');
assert(ids.every((i) => tous.some((o) => o.id === i)), 'chaque valeur appartient à un objectif existant de la personne');
assert(ids.length < tous.length, 'la plupart des objectifs n’ont aucune valeur');
// 800 $ : sept. 2027 ou après ; jamais de valeur sur un objectif abandonné
assert(tous.filter((o) => ben[o.id] === 800 && o.endDate >= '2027-09-01').length >= 1, '800 $ posé sur un objectif échéant dès sept. 2027');
assert(tous.filter((o) => ben[o.id] != null).every((o) => !o.abandoned), 'aucune valeur sur un objectif abandonné');
// lecture isolée : un autre compte n'en voit aucune
const other = db.prepare("SELECT id FROM users WHERE id <> ? AND id NOT IN (SELECT DISTINCT userId FROM objectif_valeurs) LIMIT 1").get(user.id);
assert(other && Object.keys(valeurs.lire(other.id).valeurs).length === 0, 'un autre compte ne voit pas ces valeurs');
// refus : paramètre inconnu, valeur invalide, objectif d'autrui
let e1 = null; try { valeurs.definir(user.id, ids[0], 'inconnu', 1); } catch (e) { e1 = e; }
assert(e1 && e1.statusCode === 400, 'paramètre inconnu refusé');
let e2 = null; try { valeurs.definir(user.id, ids[0], 'benefice', 'abc'); } catch (e) { e2 = e; }
assert(e2 && e2.statusCode === 400, 'valeur non numérique refusée');
let e3 = null; try { valeurs.definir(other.id, ids[0], 'benefice', 5); } catch (e) { e3 = e; }
assert(e3 && e3.statusCode === 404, 'objectif d’un autre compte refusé');
// mise à jour + effacement avec l'objectif
valeurs.definir(user.id, ids[0], 'benefice', 1234);
assert(valeurs.lire(user.id).valeurs.benefice[ids[0]] === 1234, 'une valeur se met à jour (même clé, pas de doublon)');
const delOne = tous.find((o) => ben[o.id] != null && !o.isBig) || tous.find((o) => ben[o.id] != null);
try { objectifs.supprimer(user.id, delOne.id, true); } catch (e) { /* déjà confirmé */ }
assert(!db.prepare('SELECT 1 FROM objectif_valeurs WHERE objectifId = ?').get(delOne.id), 'supprimer l’objectif efface ses valeurs');
// source : route de lecture seule, déclarée AVANT /objectifs/:id, aucune écriture
const route = rd('server/routes/objectifs.js');
assert(route.indexOf("router.get('/objectifs/valeurs'") > 0 && route.indexOf("router.get('/objectifs/valeurs'") < route.indexOf("router.get('/objectifs/:id'"), 'GET /objectifs/valeurs déclarée avant /objectifs/:id');
assert(!/router\.(put|post|delete)\('\/objectifs\/valeurs/.test(route), 'aucune route d’écriture des valeurs (la saisie viendra avec le simulateur)');
assert(/objectif_valeurs/.test(rd('test/privacy-tables-test.js')) && /objectif_valeurs/.test(rd('server/lib/accountdeletion.js')) && /objectif_valeurs/.test(rd('server/lib/dataexport.js')), 'table classée Loi 25 : test, effacement du compte, export');

// ---------------- B. Client (le vrai fichier, DOM minimal) ----------------
function mkClassList(n) { const s = new Set(); return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), toggle: (c, f) => { const on = f === undefined ? !s.has(c) : !!f; on ? s.add(c) : s.delete(c); return on; }, contains: (c) => s.has(c), _s: s }; }
function mkEl(tag) {
  const n = { tag, children: [], parentNode: null, attrs: {}, listeners: {}, style: { _v: {}, setProperty(k, v) { this._v[k] = v; }, getPropertyValue(k) { return this._v[k] || ''; } }, classList: null, clientWidth: 340, clientHeight: 400, scrollLeft: 0, _text: '',
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = n; n.children.push(c); return c; },
    removeChild(c) { n.children = n.children.filter((x) => x !== c); c.parentNode = null; return c; },
    insertBefore(c, ref) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = n; const i = ref ? n.children.indexOf(ref) : -1; if (i < 0) n.children.push(c); else n.children.splice(i, 0, c); return c; },
    get nextSibling() { const p = n.parentNode; if (!p) return null; const i = p.children.indexOf(n); return p.children[i + 1] || null; },
    setAttribute(k, v) { n.attrs[k] = String(v); }, getAttribute(k) { return n.attrs[k] === undefined ? null : n.attrs[k]; },
    addEventListener(t, f) { (n.listeners[t] = n.listeners[t] || []).push(f); }, removeEventListener() {},
    fire(t, ev) { (n.listeners[t] || []).forEach((f) => f.call(n, Object.assign({ target: n, preventDefault() {}, cancelable: false }, ev))); },
    click() { n.fire('click', {}); }, focus() {}, remove() { if (n.parentNode) n.parentNode.removeChild(n); }, scrollTo(o) { n.scrollLeft = o.left; },
    querySelector(sel) { const cls = sel.replace('.', ''); const walk = (x) => { for (const c of x.children) { if (c.classList._s.has(cls)) return c; const r = walk(c); if (r) return r; } return null; }; return walk(n); },
  };
  n.classList = mkClassList(n);
  Object.defineProperty(n, 'className', { get: () => [...n.classList._s].join(' '), set: (v) => { n.classList._s.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => n.classList._s.add(c)); } });
  Object.defineProperty(n, 'textContent', { get: () => n._text, set: (v) => { n.children.forEach((c) => { c.parentNode = null; }); n.children = []; n._text = String(v); } });
  return n;
}
function bootClient(items, vals, createdAt) {
  const tree = mkEl('div'); tree.id = 'goalsObjArbre'; const host = mkEl('div'); host.appendChild(tree);
  const html = mkEl('html'); const body = mkEl('body');
  const document = { documentElement: html, body, activeElement: null, createElement: mkEl, getElementById: (i) => (i === 'goalsObjArbre' ? tree : null), addEventListener() {}, removeEventListener() {} };
  const calls = [];
  const TMT = { api: (m, u) => (u.startsWith('/api/objectifs/valeurs') ? Promise.resolve(vals) : Promise.resolve({ objectifs: items })), ui: { closeBtn: (f) => { const b = mkEl('button'); b.classList.add('cmpClose'); b.addEventListener('click', f); return b; }, ruler: null },
    getProfile: () => ({ id: 'u', createdAt: createdAt || new Date(Date.now() - 105 * 864e5).toISOString() }), objectifsArbre: { render: () => calls.push(['arbre.render']) }, objectifsView: { openEdit: (id) => calls.push(['openEdit', id]) } };
  const win = { TMT, requestAnimationFrame: (f) => { f(); return 0; }, setTimeout: (f) => { f(); return 1; }, clearTimeout() {}, t: (s) => s };
  win.window = win; win.document = document;
  const ctx = vm.createContext(Object.assign(win, { document, Date, Math, Promise, JSON, Object, Array, String, Number, Intl }));
  vm.runInContext(rd('public/js/objectifs-temps.js'), ctx, { filename: 'objectifs-temps.js' });
  return { T: TMT.objectifsTemps, TMT, tree, calls, html, document };
}
const toItem = (o) => ({ id: o.id, title: o.title, endDate: o.endDate, startDate: o.startDate, timeLevel: o.timeLevel, isMacro: !!o.isMacro, abandoned: !!o.abandoned, activity: o.activity });
(async () => {
  const items = objectifs.liste(user.id, 'tous').map(toItem);
  const lecture = valeurs.lire(user.id);
  const types = ['periode', 'annee', 'pluriannuel'];
  assert(types.every((t) => items.some((o) => o.timeLevel === t)), 'jeu de démonstration : les trois types d’objectifs existent');
  const c = bootClient(items, lecture);
  c.T.show();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const wrap = c.tree.parentNode.children.find((x) => x.id === 'goalsObjTemps');
  assert(!!wrap && !wrap.classList.contains('hidden') && c.tree.classList.contains('otUnder') && c.T.isShown(), 'arrivée : la vue est affichée, l’ancien arbre reste dessous');
  const st = c.T.state();
  const plot = wrap.children[1];
  const svg = () => c.T.svg();
  const byId = {}; items.forEach((o) => { byId[o.id] = o; });
  // Arrivée : un seul bouton « Paramètre » puis le tracé (plus d'axe séparé, plus de points HTML)
  assert(wrap.children.length === 2 && wrap.children[0].children.length === 1 && wrap.children[0].children[0].tag === 'button' && wrap.children[0].children[0]._text === 'Paramètre', 'arrivée : un seul bouton « Paramètre », puis le tracé');
  assert(plot.classList.contains('otPlot') && plot.children[0].classList.contains('otSvg'), 'le tracé est un SVG unique');
  assert(st.pw === 0 && st.param === null, 'arrivée : sans paramètre');
  // Modèle : deux niveaux par activité
  const live = items.filter((o) => !o.isMacro && !o.abandoned && o.activity);
  const M = c.T.model();
  const actIds = [...new Set(live.map((o) => o.activity.id))].sort((a, b) => a - b);
  assert(M.lanes.length === actIds.length && M.lanes.every((L, i) => L.id === actIds[i]), 'une bande par activité (ordre stable)');
  assert(M.lanes.every((L) => L.tot === live.filter((o) => o.activity.id === L.id).length), 'chaque objectif compte dans la pastille de son activité');
  assert(M.lanes.every((L) => new Set(L.an.map((a) => a.y)).size === L.an.length), 'UN seul objectif annuel par année et par activité');
  const isAnn = (o) => o.timeLevel === 'annee' || o.timeLevel === 'pluriannuel';
  const nPr = M.lanes.reduce((s, L) => s + L.pr.length, 0);
  assert(nPr === live.filter((o) => !isAnn(o)).length && live.some(isAnn), 'périodiques = points (' + nPr + ') ; annuel et pluriannuel = marques annuelles');
  assert(M.lanes.every((L) => L.an.every((a) => a.n === L.pr.filter((p) => p.y === a.y).length)), 'le nombre sous un annuel = ses objectifs périodiques de l’année');
  // Calendrier de périodes : le même que le serveur (premier lundi de janvier, 13 × 28 jours)
  const T = require('../server/lib/objectifs-temps');
  assert(T.PERIODS_PER_YEAR === 13 && T.PERIOD_DAYS === 28, 'périodes : 13 × 28 jours (constantes du serveur)');
  const now = new Date(), today = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5);
  const dated = M.lanes.reduce((s, L) => s + L.pr.filter((p) => byId[p.id].endDate).length, 0);
  assert(dated > 0 && M.lanes.every((L) => L.pr.every((p) => { const iso = byId[p.id].endDate; if (!iso) return true; const g = objectifs.gridOf(iso); return p.d === Math.round(Date.parse(g.grid + 'T00:00:00Z') / 864e5) - today + (g.period - 1) * 28 + 14; })), 'chaque objectif périodique tombe dans la même période que sur le serveur (gridOf)');
  // Axe : années toujours visibles, périodes en fondu, jamais de mois ni de ligne d'axe
  const lab = (s) => [...s.matchAll(/class="otTl"[^>]*opacity="([\d.e-]+)">P(\d+)</g)].filter((m) => Number(m[1]) > 0.02).map((m) => Number(m[2]));
  const seeP = (days) => { st.ls = Math.log(days); st.tr = days - 60; c.T.redraw(); return [...new Set(lab(svg()))]; };
  seeP(3650);
  assert(/class="otTx"/.test(svg()) && lab(svg()).length === 0, 'dézoomé : années visibles, aucune période');
  assert(!/(janv|févr|mars|avr|juin|juil|août|sept|oct|nov|déc)/i.test(svg().replace(/aria-label="[^"]*"/, '')), 'aucun mois sur l’axe');
  assert(![...svg().matchAll(/<line [^>]*y1="([d.]+)"[^>]*y2="([d.]+)"/g)].some((m) => m[1] === m[2]), 'aucune ligne horizontale d’axe ni quadrillage (seulement de petits traits verticaux)');
  const p1 = seeP(900), p2 = seeP(440), p3 = seeP(250), p4 = [];
  for (let k = 0; k < 40; k++) { st.ls = Math.log(200); st.tr = 200 + k * 10; c.T.redraw(); lab(svg()).forEach((i) => { if (!p4.includes(i)) p4.push(i); }); }
  assert(p1.every((i) => [5, 9].includes(i)), 'premier fondu : 1 période sur 4 (P5, P9) seulement — ' + p1.join(','));
  assert(p2.some((i) => [3, 7, 11].includes(i)), 'puis 1 sur 2 (P3, P7, P11) — ' + p2.join(','));
  assert([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].every((i) => p4.includes(i)), 'zoomé : toutes les périodes P2 à P13');
  assert(p3.length >= p1.length && p4.length >= p3.length && p4.length > p1.length, 'les périodes apparaissent régulièrement avec le zoom');
  // Périodiques : jamais avant que les périodes apparaissent
  seeP(3650);
  assert(!/<circle/.test(svg()) && c.T.model().hits.every((h) => M.lanes.some((L) => L.an.some((a) => a.id === h.id))), 'dézoomé : aucun point périodique (ni petits points sous les annuels), seulement des annuels touchables');
  // Sans paramètre : fuseau 25 %, traits 3 × 14
  st.ls = Math.log(3650); st.tr = 3590; c.T.redraw();
  const Texp = Math.min(64, Math.max(20, 0.5 * ((400 - 26 - 34) / M.lanes.length)));
  assert(/opacity="0.25"/.test(svg()) && new RegExp('width="3" height="' + Texp + '"').test(svg()), 'sans paramètre : fuseau à 25 % et traits de 3 × ' + Texp + ' px (0,5 × la place d’une catégorie, entre 20 et 64)');
  assert(!/stroke-width="1.5"/.test(svg()), 'sans paramètre : aucune courbe');
  // Gestes : zoom à deux doigts et molette = bord droit fixe ; un doigt déplace
  const ptr = (t, id, x, y) => plot.fire(t, { pointerId: id, clientX: x, clientY: y });
  const tr0 = st.tr, ls0 = st.ls;
  ptr('pointerdown', 1, 100, 50); ptr('pointerdown', 2, 200, 50); ptr('pointermove', 2, 300, 50);
  assert(st.ls < ls0 && st.tr === tr0, 'pincement (écarter) : zoom avant, bord droit fixe');
  ptr('pointerup', 2, 300, 50); ptr('pointerup', 1, 100, 50);
  const ls1 = st.ls; plot.fire('wheel', { deltaY: 100 });
  assert(st.ls > ls1 && st.tr === tr0, 'molette : zoom, bord droit fixe');
  const t1 = st.tr; ptr('pointerdown', 1, 200, 50); ptr('pointermove', 1, 150, 50); ptr('pointerup', 1, 150, 50);
  assert(st.tr > t1, 'un doigt vers la gauche : le temps avance (déplacement)');
  // Avec un paramètre : valeurs réelles, empilement, courbe 1,5 px, remplissage 40 %
  c.T.setParam('benefice');
  assert(st.pw === 1 && st.param === 'benefice', 'paramètre : transition animée jusqu’au bout');
  st.ls = Math.log(3650); st.tr = 3590; c.T.redraw();
  const M2 = c.T.model();
  assert(M2.vmax > 0 && M2.lanes.some((L) => L.hasV), 'paramètre : échelle tirée des vraies valeurs');
  assert(/stroke-width="1.5"/.test(svg()) && /opacity="0.17"/.test(svg()) && /width="6" height="6"/.test(svg()) && /class="otTagBg"/.test(svg()), 'paramètre : courbe de 1,5 px, remplissage à 17 %, points fins (r = 3), étiquettes de valeur à droite');
  const ben = lecture.valeurs.benefice, sumData = live.reduce((s, o) => s + (ben[o.id] || 0), 0);
  const sumAnn = M2.lanes.reduce((s, L) => s + L.an.reduce((q, a) => q + (a.v || 0), 0), 0);
  assert(sumData > 0 && sumAnn > 0, 'paramètre : les annuels portent des valeurs réelles');
  assert((svg().match(/class="otPillT"/g) || []).length === 2 * M2.lanes.length, 'pastilles : au repos à gauche de chaque pôle et en légende en haut');
  c.T.setParam(null);
  assert(st.pw === 0 && /opacity="0.25"/.test(svg()) && !/stroke-width="1.5"/.test(svg()), 'retour à « Aucun » : traits et fuseau reviennent');
  // v9 : ordre des couches, limite d'installation, zoom par la bande des dates, fin de couche, dégradé de début
  const ids = (x) => [...x.matchAll(/id="otGr(\d+)"/g)].map((m) => Number(m[1]));
  st.ls = Math.log(4400); st.tr = 4300; c.T.redraw();
  const o0 = ids(svg()); c.T.setParam('benefice'); st.ls = Math.log(4400); st.tr = 4300; c.T.redraw(); const o1 = ids(svg());
  assert(o0.length === M.lanes.length && o0.every((v, i) => v === i) && o1.every((v, i) => v === i), 'couches : même ordre des lignes avec ou sans paramètre (pôle 1 d’abord)');
  const lastHit = (x) => Math.max(...c.T.model().hits.filter((h) => M.lanes[0].an.some((a) => a.id === h.id)).map((h) => h.x));
  const gx2 = (x) => Number((x.match(/id="otGr0"[^>]*x2="([-\d.]+)"/) || [])[1]);
  assert(Math.abs(gx2(svg()) - (lastHit() + 36)) < 0.01, 'avec un paramètre : le halo continue 36 px après le dernier point');
  c.T.setParam(null); st.ls = Math.log(4400); st.tr = 4300; c.T.redraw();
  assert(Math.abs(gx2(svg()) - lastHit()) < 0.01, 'sans paramètre : aucun dégradé après le dernier objectif');
  assert(/class="otToday"/.test(svg()) || st.tr - 4400 > 0, 'trait pointillé « aujourd’hui »');
  assert(/<mask id="otPm"/.test(svg()) && /id="otPmg"/.test(svg()) && /class="otStopB"/.test(svg()), 'avant aujourd’hui plus pâle (masque) et fond opaque sous chaque couche');
  // limite gauche = date d'installation (-3 % de la fenêtre)
  st.ls = Math.log(900); st.tr = -5000; c.T.redraw();
  assert(Math.abs(st.tr - (st.inst + 0.97 * 900)) < 0.01 && st.inst === -105, 'défilement : limite à gauche = installation (' + st.inst + ') moins 3 % de la fenêtre');
  // zoom par la bande des dates : droite dézoome, gauche zoome, ancré à droite ; ailleurs = défiler
  st.ls = Math.log(900); st.tr = 3000; c.T.redraw(); const trB = st.tr, lsB = st.ls;
  ptr('pointerdown', 1, 150, 385); ptr('pointermove', 1, 200, 385);
  assert(st.ls > lsB && st.tr === trB && st.axHi, 'glisser vers la droite sur les dates : dézoome (bord droit fixe), la bande s’éclaircit');
  ptr('pointermove', 1, 100, 385); ptr('pointerup', 1, 100, 385);
  assert(st.ls < Math.log(900) + 0.01 && !st.axHi, 'vers la gauche : zoome ; fin du geste : la bande reprend son aspect');
  // zoom des valeurs : bord droit avec un paramètre, ancré en bas, vers le haut = zoom
  c.T.setParam('benefice'); st.ys = 1; const gx = c.T.model && 340 - 20;
  ptr('pointerdown', 1, gx, 150); ptr('pointermove', 1, gx, 100);
  assert(st.ys > 1 && st.axHiP, 'glisser vers le haut sur le bord droit : zoom des valeurs (ancré en bas)');
  for (let k = 0; k < 80; k++) ptr('pointermove', 1, gx, 100 - k);
  assert(st.ys <= 12, 'zoom des valeurs borné (12 au plus)');
  ptr('pointerup', 1, gx, 20); c.T.setParam(null);
  // premier objectif dans la même période que l'installation : début net, sans dégradé ; sinon dégradé depuis l'installation
  const first = M.lanes[0].an[0].d, iso = new Date((today + first) * 864e5).toISOString();
  const offs = (cli) => { const S = cli.T.state(); S.ls = Math.log(600); S.tr = first + 300; cli.T.redraw(); return Number((cli.T.svg().match(/id="otGr0"[\s\S]*?<stop[^>]*offset="[\d.]+"[^>]*\/><stop[^>]*offset="([\d.e-]+)"/) || [])[1]); };
  const cA = bootClient(items, lecture, new Date((today + first - 200) * 864e5).toISOString()), cB = bootClient(items, lecture, iso);
  cA.T.show(); cB.T.show(); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  const oA = offs(cA), oB = offs(cB);
  assert(oA > 0.1 && oB < 0.02, 'dégradé depuis l’installation seulement s’il y a un écart avec le premier objectif (' + oA.toFixed(3) + ' contre ' + oB.toFixed(4) + ')');
  // Toucher un point : ancien arbre + panneau de l'objectif
  seeP(80); const hit = c.T.model().hits[0];
  assert(!!hit, 'zoomé : des points touchables');
  ptr('pointerdown', 1, hit.x, hit.y); ptr('pointerup', 1, hit.x, hit.y);
  assert(!c.T.isShown() && wrap.classList.contains('hidden') && !c.tree.classList.contains('otUnder'), 'toucher un point : la vue se ferme, l’ancien arbre est de nouveau là');
  assert(c.calls.some((x) => x[0] === 'arbre.render') && c.calls.some((x) => x[0] === 'openEdit' && x[1] === hit.id), 'toucher un point : le détail existant de CET objectif s’ouvre');
  // 6. Pop-up « Paramètre » : verre centré, ✕, règle graduée composant commun
  const popSrc = rd('public/js/objectifs-temps.js');
  assert(/cmpConfirmCard cmpGlass/.test(popSrc) && /TMT\.ui\.closeBtn/.test(popSrc) && /TMT\.ui\.ruler/.test(popSrc), 'pop-up : verre commun .cmpGlass, ✕ commun, règle graduée commune (TMT.ui.ruler)');
  const css = rd('public/css/composants.css');
  assert((css.match(/^\.cmpRuler \{/gm) || []).length === 1 && !/cmpRuler/.test(rd('public/css/objectifs-temps.css')), 'règle graduée : définie UNE seule fois, dans composants.css');
  assert(!/#[0-9a-fA-F]{3,8}\b|rgb\(/.test(rd('public/css/objectifs-temps.css').replace(/\/\*[\s\S]*?\*\//g, '')), 'objectifs-temps.css : aucune couleur en dur');
  // 7. Branchement : arrivée du volet Objectifs, « + » toujours présent (il découvre l’arbre en création), assets déclarés
  const ar = rd('public/js/objectifs-arbre.js');
  assert(/TMT\.objectifsTemps\.show\(\)/.test(ar) && /TMT\.objectifsTemps\.hide\(\)/.test(ar), 'l’arbre appelle la vue dans le temps à l’arrivée et à la sortie du volet');
  const bv = rd('public/js/barre-volets.js');
  assert(!bv.includes('objectifsTemps.isShown()) return null') && bv.includes('objectifsTemps.hide(); a.setEdit(true)'), 'le « + » reste visible sur la nouvelle vue et ouvre l’arbre en mode création');
  ['/js/objectifs-temps.js', '/css/objectifs-temps.css'].forEach((f) => assert(rd('public/sw.js').includes("'" + f + "'") && rd('public/index.html').includes('"' + f + '"'), f + ' : déclaré dans index.html et sw.js'));
  console.log(failed ? '\nÉCHEC : ' + failed + ' vérification(s)' : '\nTout est vert.');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
