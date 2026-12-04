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
function bootClient(items, vals) {
  const tree = mkEl('div'); tree.id = 'goalsObjArbre'; const host = mkEl('div'); host.appendChild(tree);
  const html = mkEl('html'); const body = mkEl('body');
  const document = { documentElement: html, body, activeElement: null, createElement: mkEl, getElementById: (i) => (i === 'goalsObjArbre' ? tree : null), addEventListener() {}, removeEventListener() {} };
  const calls = [];
  const TMT = { api: (m, u) => (u.startsWith('/api/objectifs/valeurs') ? Promise.resolve(vals) : Promise.resolve({ objectifs: items })), ui: { closeBtn: (f) => { const b = mkEl('button'); b.classList.add('cmpClose'); b.addEventListener('click', f); return b; }, ruler: null },
    objectifsArbre: { render: () => calls.push(['arbre.render']) }, objectifsView: { openEdit: (id) => calls.push(['openEdit', id]) } };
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
  const plot = wrap.querySelector('otPlot');
  const dotsOf = () => plot.children.filter((x) => x.classList.contains('otDot'));
  const idOf = (d) => Number(d.getAttribute('data-id'));
  const byId = {}; items.forEach((o) => { byId[o.id] = o; });
  assert(st.palier === 'pluriannuel', 'arrivée : le plus large palier qui a des objectifs (pluriannuel)');
  // À l'arrivée : seulement points + bande + UN bouton (pas de liste, pas de courbe)
  assert(wrap.children.length === 3 && wrap.children[0].children.length === 1 && wrap.children[0].children[0].tag === 'button', 'arrivée : un seul bouton « Paramètre », puis le tracé, l’axe des dates (plus de bande)');
  assert(wrap.children[0].children[0]._text === 'Paramètre', 'le bouton s’appelle « Paramètre »');
  // 1. Palier -> types : chaque point est un objectif du palier
  types.forEach((t) => {
    c.T.setPalier(t);
    // on balaie toute la fenêtre du monde par pas d'une demi-fenêtre pour voir tous les points du palier
    const seen = new Set();
    const span = { periode: 365, annee: 1825, pluriannuel: 3650 }[t] * 86400000;
    const st2 = c.T.state(); st2.w0 = st2.t0 - span * 0.25; st2.w1 = st2.t0 + span * 3; // la vue n'a plus de défilement : on balaie la fenêtre en posant t0, puis on redessine
    for (let x = st2.w0; x <= st2.w1; x += span / 2) { st2.t0 = x; c.T.setParam(c.T.state().param); dotsOf().forEach((d) => seen.add(idOf(d))); }
    const want = items.filter((o) => o.timeLevel === t && !o.abandoned).map((o) => o.id);
    assert([...seen].every((i) => byId[i].timeLevel === t), 'palier ' + t + ' : aucun objectif d’un autre type');
    assert(want.every((i) => seen.has(i)), 'palier ' + t + ' : tous ses objectifs sont atteignables en défilant (' + want.length + ')');
  });
  // 2. Paramètre -> seulement les objectifs qui ont une valeur ; ordonnée proportionnelle
  c.T.setPalier('annee'); const s2 = c.T.state(); s2.w0 = s2.t0 - 1825 * 86400000 * 0.25; s2.w1 = s2.t0 + 1825 * 86400000 * 3; s2.t0 = s2.w0; c.T.setParam(null);
  const sansParam = dotsOf().length;
  assert(sansParam > 0, 'palier annuel : des points sans paramètre');
  c.T.setParam('benefice');
  const avecId = new Set(); const span1 = 1825 * 86400000; const all = {};
  for (let x = s2.w0; x <= s2.w1; x += span1 / 2) { s2.t0 = x; c.T.setParam('benefice'); dotsOf().forEach((d) => { avecId.add(idOf(d)); all[idOf(d)] = d; }); }
  assert(avecId.size > 0 && [...avecId].every((i) => lecture.valeurs.benefice[i] != null), 'avec Bénéfice : seulement des objectifs qui ont une valeur (les autres disparaissent)');
  assert([...avecId].every((i) => byId[i].timeLevel === 'annee'), 'avec Bénéfice : toujours seulement le type du palier');
  assert(!wrap.querySelector('otEmpty') || wrap.querySelector('otEmpty').classList.contains('hidden'), 'avec Bénéfice : aucune ligne « sans valeur »');
  const pairs = [...avecId].map((i) => ({ v: lecture.valeurs.benefice[i], y: Number(all[i].getAttribute('data-y')) }));
  const ymax = (() => { let v = Math.max(...pairs.map((p) => p.v)) * 1.1; const e = Math.pow(10, Math.floor(Math.log10(v))); for (const s of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (s * e >= v) return s * e; return 10 * e; })();
  assert(pairs.every((p) => Math.abs(p.y - (90 - p.v / ymax * 80)) < 0.02), 'ordonnée = 90 − valeur / maximum × 80 (proportionnelle à la valeur, du haut vers le bas)');
  const sorted = pairs.slice().sort((a, b) => b.v - a.v);
  assert(sorted.every((p, k) => k === 0 || p.y >= sorted[k - 1].y), 'plus la valeur est grande, plus le point est haut');
  assert(new Set(pairs.map((p) => p.v)).size >= 2, 'au moins deux valeurs différentes donnent deux hauteurs différentes');
  assert(wrap.children[1].children[1].children.length === 3, 'repères d’axe : trois étiquettes de texte seulement (0, moitié, maximum)');
  // 3. Retour sans paramètre
  c.T.setParam(null);
  s2.t0 = s2.w0; c.T.setParam(null);
  assert(dotsOf().length === sansParam, 'retour à « Aucun » : tous les points reviennent (' + sansParam + ')');
  assert(wrap.children[1].children[1].children.length === 0, 'retour à « Aucun » : plus de repères d’axe');
  // 4. Axe : étirer = changer de palier, bornes
  c.T.setPalier('pluriannuel'); assert(c.T.stepPalier(1) === false && c.T.state().palier === 'pluriannuel', 'pluriannuel est le dernier palier');
  assert(c.T.stepPalier(-1) === true && c.T.state().palier === 'annee', 'étirer (-1) : pluriannuel → annuel');
  assert(c.T.stepPalier(-1) === true && c.T.state().palier === 'periode', 'étirer (-1) : annuel → périodique');
  assert(c.T.stepPalier(-1) === false && c.T.state().palier === 'periode', 'périodique est le premier palier');
  // 4b. Axe des dates : plus de bande en bas, glisser / pincer / Ctrl+molette changent de palier
  const ticksEl = wrap.children[2]; assert(ticksEl.classList.contains('otTicks') && !wrap.querySelector('otStrip') && !wrap.querySelector('otScroll') && !wrap.querySelector('otWin'), 'plus de barre en bas : le dernier élément est l’axe des dates');
  const src = rd('public/js/objectifs-temps.js'), cssT = rd('public/css/objectifs-temps.css');
  assert(!/otStrip|otScroll|otWin|otSpacer|otBar|otCap|layoutStrip/.test(src + cssT), 'code et CSS de la bande retirés (R26)');
  const ptr = (t, id, x, y) => ticksEl.fire(t, { pointerId: id, clientX: x, clientY: y });
  c.T.setPalier('annee'); ptr('pointerdown', 1, 100, 0); ptr('pointermove', 1, 170, 0); ptr('pointerup', 1, 170, 0);
  assert(c.T.state().palier === 'periode', 'glisser vers la droite sur l’axe : annuel → périodique');
  ptr('pointerdown', 1, 200, 0); ptr('pointermove', 1, 80, 0); ptr('pointerup', 1, 80, 0);
  assert(c.T.state().palier === 'pluriannuel', 'glisser vers la gauche (deux crans) : périodique → pluriannuel');
  ptr('pointerdown', 1, 100, 0); ptr('pointerdown', 2, 140, 0); ptr('pointermove', 2, 260, 0); ptr('pointerup', 2, 260, 0); ptr('pointerup', 1, 100, 0);
  assert(c.T.state().palier === 'annee', 'pincer (écarter) : pluriannuel → annuel');
  ptr('pointerdown', 1, 100, 0); ptr('pointerdown', 2, 300, 0); ptr('pointermove', 2, 150, 0); ptr('pointerup', 2, 150, 0); ptr('pointerup', 1, 100, 0);
  assert(c.T.state().palier === 'pluriannuel', 'pincer (rapprocher) : annuel → pluriannuel');
  ticksEl.fire('wheel', { ctrlKey: true, deltaY: -10 });
  assert(c.T.state().palier === 'annee', 'Ctrl + molette vers l’avant : zoomer d’un palier');
  // 5. Toucher un point : ancien arbre + panneau de l'objectif
  c.T.setPalier('annee'); c.T.state().t0 = s2.w0; c.T.setParam(null);
  const d0 = dotsOf()[0]; d0.click();
  assert(!c.T.isShown() && wrap.classList.contains('hidden') && !c.tree.classList.contains('otUnder'), 'toucher un point : la vue se ferme, l’ancien arbre est de nouveau là');
  assert(c.calls.some((x) => x[0] === 'arbre.render') && c.calls.some((x) => x[0] === 'openEdit' && x[1] === idOf(d0)), 'toucher un point : le détail existant de CET objectif s’ouvre');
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
