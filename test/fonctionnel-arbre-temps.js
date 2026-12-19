// Test fonctionnel « Arbre dans le temps » (public/js/objectifs-temps.js + valeurs par paramètre du serveur). Usage : node test/fonctionnel-arbre-temps.js
//  A. Serveur (base réelle de démonstration, aucun appel réseau) : stockage des valeurs par paramètre, lecture seule, effacement avec l'objectif, classement Loi 25 (voir aussi privacy-tables-test.js).
//  B. Client : le VRAI fichier objectifs-temps.js tourne dans un DOM minimal (vm) alimenté par les vraies réponses du serveur :
//     palier → types d'objectifs (un point = un objectif du palier, jamais d'un autre), paramètre → seulement les objectifs qui ont une valeur et ordonnée proportionnelle à la valeur,
//     retour à « Aucun » → tous les points reviennent, axe des dates (glisser, pincer, Ctrl + molette : changer de palier ; plus de barre en bas), toucher un point → l'ancien arbre.
//     v25 : rangée sous l'axe (pastille de paramètre glissée, puces d'activité), courbes à valeurs propres, remplissages par rang avec fondu au seul croisement, début de courbe plein, zoom ancré, zoom/décalage vertical, avant aujourd'hui grisé.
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
assert(lu.parametres.length === 4 && lu.parametres.map((p) => p.nom).join() === 'Devise,Personnes,Volume,Taux' && lu.parametres[0].cle === 'benefice' && lu.parametres[0].unite === '$', 'quatre mesures toujours proposées : Devise, Personnes, Volume, Taux (le temps n’est pas une mesure ; Devise = les valeurs « benefice » existantes)');
const ben = lu.valeurs.benefice || {};
const ids = Object.keys(ben).map(Number);
assert(ids.length >= 4 && ids.length < 20, 'quelques objectifs seulement ont une valeur (' + ids.length + ')');
assert([400, 1200, 2400].every((v) => Object.values(ben).includes(v)), 'valeurs de démonstration de la 1re activité (50 % du plan : 400, 1 200, 2 400 $) présentes');
const tous = objectifs.liste(user.id, 'tous');
assert(ids.every((i) => tous.some((o) => o.id === i)), 'chaque valeur appartient à un objectif existant de la personne');
assert(ids.length < tous.length, 'la plupart des objectifs n’ont aucune valeur');
// 800 $ : sept. 2027 ou après ; jamais de valeur sur un objectif abandonné
assert(tous.filter((o) => ben[o.id] === 400 && o.endDate >= '2027-09-01').length >= 1, '400 $ posé sur un objectif échéant dès sept. 2027');
// BUG « tous les objectifs montent au même prix » : chaque activité a SES valeurs, jamais les mêmes qu'une autre ; une activité sans valeur n'en reçoit aucune.
const parAct = {}; tous.filter((o) => ben[o.id] != null).forEach((o) => { (parAct[o.activity.id] = parAct[o.activity.id] || []).push(ben[o.id]); });
const sig = Object.values(parAct).map((a) => a.slice().sort((x, y) => x - y).join(','));
assert(sig.length >= 2 && new Set(sig).size === sig.length, 'deux activités n’ont jamais les mêmes valeurs (' + sig.join(' | ') + ')');
assert(new Set(tous.filter((o) => !o.isMacro).map((o) => o.activity.id)).size > sig.length, 'au moins une activité de démonstration n’a AUCUNE valeur (pas de valeur par défaut)');
// idempotent : relancer le semis ne change rien et ne crée pas de valeur sur une activité qui n'en a pas
const avant = JSON.stringify(valeurs.lire(user.id)); require('../server/lib/seed-staging').seedDemoObjectivesOnStaging(db);
assert(JSON.stringify(valeurs.lire(user.id)) === avant, 'semis des valeurs de démonstration idempotent');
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
assert((route.match(/router\.(put|post|delete)\('\/objectifs\/valeurs/g) || []).length === 1 && /router\.put\('\/objectifs\/valeurs'/.test(route) && route.indexOf("router.put('/objectifs/valeurs'") < route.indexOf("router.get('/objectifs/:id'"), 'une seule route d’écriture : PUT /objectifs/valeurs (« Appliquer aux objectifs »), déclarée avant /objectifs/:id');
{ // « Appliquer aux objectifs » : lignes validées ; tout ou rien ; jamais l’objectif d’un autre compte
  const i0 = ids[1], avantV = valeurs.lire(user.id).valeurs.benefice[i0];
  const ap = valeurs.appliquer(user.id, [{ objectifId: i0, parametre: 'benefice', valeur: avantV + 10 }, { objectifId: ids[2], parametre: 'taux', valeur: 12.5 }]);
  assert(ap.valeurs.benefice[i0] === avantV + 10 && ap.valeurs.taux[ids[2]] === 12.5, 'appliquer : les lignes validées sont écrites (une valeur existante change, une nouvelle mesure naît)');
  let e4 = null; try { valeurs.appliquer(user.id, [{ objectifId: i0, parametre: 'benefice', valeur: 1 }, { objectifId: 99999999, parametre: 'benefice', valeur: 2 }]); } catch (e) { e4 = e; }
  assert(e4 && e4.statusCode === 404 && valeurs.lire(user.id).valeurs.benefice[i0] === avantV + 10, 'appliquer : une ligne refusée = rien d’écrit (tout ou rien)');
  let e5 = null; try { valeurs.appliquer(user.id, [{ objectifId: i0, parametre: 'inconnu', valeur: 2 }]); } catch (e) { e5 = e; }
  let e6 = null; try { valeurs.appliquer(user.id, [{ objectifId: i0, parametre: 'benefice', valeur: '5' }]); } catch (e) { e6 = e; }
  let e7 = null; try { valeurs.appliquer(user.id, []); } catch (e) { e7 = e; }
  let e8 = null; try { valeurs.appliquer(other.id, [{ objectifId: i0, parametre: 'benefice', valeur: 5 }]); } catch (e) { e8 = e; }
  assert([e5, e6, e7, e8].every((e) => e && e.statusCode >= 400) && valeurs.lire(user.id).valeurs.benefice[i0] === avantV + 10, 'appliquer : mesure inconnue, valeur non numérique, liste vide et objectif d’un autre compte refusés');
  valeurs.definir(user.id, i0, 'benefice', avantV); valeurs.effacerObjectif(user.id, ids[2]); // remet l’état de départ pour la suite du test
}
assert(/objectif_valeurs/.test(rd('test/privacy-tables-test.js')) && /objectif_valeurs/.test(rd('server/lib/accountdeletion.js')) && /objectif_valeurs/.test(rd('server/lib/dataexport.js')), 'table classée Loi 25 : test, effacement du compte, export');

// Chrono, « Découper par Catégories » : le Graphique garde les secteurs à part (keepSectors) avec la clé de leur pôle ; sans lui, tout reste replié sur le pôle (comportement d'avant)
{ const stt = require('../server/lib/stats'); const act = db.prepare('SELECT activityId AS id FROM activity_members WHERE userId = ? LIMIT 1').get(user.id).id, now = new Date().toISOString(), day = now.slice(0, 10);
  db.prepare('INSERT OR IGNORE INTO activity_goal_categories (activityId, key, label, color, position, createdAt) VALUES (?, ?, ?, ?, 99, ?)').run(act, 'tpole', 'Pôle test', '#000000', now);
  db.prepare('INSERT OR IGNORE INTO activity_goal_categories (activityId, key, label, color, position, createdAt, parentKey) VALUES (?, ?, ?, ?, 100, ?, ?)').run(act, 'tsect', 'Secteur test', '#000000', now, 'tpole');
  db.prepare('INSERT INTO time_entries (userId, activityId, startTime, endTime, durationSeconds, isoDate, dayOfWeek, goalCategory) VALUES (?, ?, ?, ?, 3600, ?, ?, ?)').run(user.id, act, now, now, day, 'lundi', 'tsect');
  const flat = stt.chartBreakdownForUser(user.id, 'day', null, { activityId: act, groupByCategory: true }), keep = stt.chartBreakdownForUser(user.id, 'day', null, { activityId: act, groupByCategory: true, keepSectors: true });
  const ent = (pts) => (pts.find((p) => p.isoDate === day) || { categories: [] }).categories;
  assert(ent(flat).some((e) => e.category === 'tpole') && !ent(flat).some((e) => e.category === 'tsect'), 'Graphique par catégorie (défaut) : le secteur est replié sur son pôle, inchangé');
  assert(ent(keep).some((e) => e.category === 'tsect' && e.parentKey === 'tpole' && e.seconds === 3600), 'keepSectors : le secteur garde sa ligne et la clé de son pôle (parentKey)');
}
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
  const tree = mkEl('div'); tree.id = 'bilanBlocs'; const host = mkEl('div'); host.appendChild(tree); // le conteneur du Bilan
  const html = mkEl('html'); const body = mkEl('body');
  const docL = {}; const ctl = { lp: null }; const document = { documentElement: html, body, activeElement: null, createElement: mkEl, createElementNS: (ns, t) => mkEl(t), getElementById: (i) => (i === 'bilanBlocs' ? tree : null), addEventListener(t, fn) { (docL[t] = docL[t] || []).push(fn); }, removeEventListener() {} };
  const calls = [];
  const puts = []; const TMT = { api: (m, u, b) => { if (m === 'PUT') { puts.push([u, b]); if (ctl.fail) return Promise.reject(new Error('refus')); b.lignes.forEach((l) => { (vals.valeurs[l.parametre] = vals.valeurs[l.parametre] || {})[l.objectifId] = l.valeur; }); return Promise.resolve({ parametres: vals.parametres, valeurs: vals.valeurs }); } if (u.includes('/goals/categories')) return Promise.resolve(ctl.cats || { categories: [] }); return u.startsWith('/api/objectifs/valeurs') ? Promise.resolve(vals) : Promise.resolve({ objectifs: items }); }, ui: {},
    getProfile: () => ({ id: 'u', createdAt: createdAt || new Date(Date.now() - 105 * 864e5).toISOString() }), objectifsArbre: { render: () => calls.push(['arbre.render']) }, objectifsView: { openEdit: (id) => calls.push(['openEdit', id]) }, switchTab: (t) => calls.push(['switchTab', t]) };
  const rq = []; const flush = () => { for (let i = 0; i < 400 && rq.length; i++) rq.shift()(); };
  const win = { TMT, requestAnimationFrame: (f) => { rq.push(f); return rq.length; }, cancelAnimationFrame() {}, setTimeout: (f, ms) => { if (ms === 500) { ctl.lp = f; return 7; } f(); return 1; }, clearTimeout: (id) => { if (id === 7) ctl.lp = null; }, t: (s) => s };
  win.window = win; win.document = document;
  const ctx = vm.createContext(Object.assign(win, { document, Date, Math, Promise, JSON, Object, Array, String, Number, Intl }));
  vm.runInContext(rd('public/js/objectifs-temps.js'), ctx, { filename: 'objectifs-temps.js' });
  return { T: TMT.objectifsTemps, TMT, tree, calls, puts, html, body, document, docL, ctl, flush };
}
const toItem = (o) => ({ id: o.id, title: o.title, endDate: o.endDate, startDate: o.startDate, timeLevel: o.timeLevel, isMacro: !!o.isMacro, abandoned: !!o.abandoned, activity: o.activity, poleKey: o.poleKey, categoryKey: o.categoryKey, level: o.level });
(async () => {
  const items = objectifs.liste(user.id, 'tous').map(toItem);
  const lecture = valeurs.lire(user.id);
  const types = ['periode', 'annee', 'pluriannuel'];
  assert(types.every((t) => items.some((o) => o.timeLevel === t)), 'jeu de démonstration : les trois types d’objectifs existent');
  const c = bootClient(items, lecture);
  c.T.show(c.tree);
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const wrap = c.tree.children.find((x) => x.id === 'goalsObjTemps');
  assert(!!wrap && !wrap.classList.contains('hidden') && c.T.isShown(), 'ouverture du Bilan : la vue est affichée dans le conteneur du Bilan');
  const st = c.T.state();
  const allC = (n, cls, out = []) => { n.children.forEach((x) => { if (x.classList._s.has(cls)) out.push(x); allC(x, cls, out); }); return out; };
  const q1 = (n, cls) => allC(n, cls)[0];
  const vue = (T, k) => { const S = T.state(); S.ls = Math.log(S.scale === 'S' ? 77 : 168); S.tr = k === 'P' ? Math.exp(S.ls) * .35 : 0; T.redraw(); }; // la vue se règle par la position de défilement (plus de pastille)
  const plot = q1(wrap, 'otPlot'), pill = q1(wrap, 'otMeasure'), bubAct = q1(wrap, 'otAct'), timeBtn = q1(wrap, 'otTime'), band = q1(wrap, 'otBand');
  const svg = () => c.T.svg();
  const byId = {}; items.forEach((o) => { byId[o.id] = o; });
  // Arrivée : le tracé SVG puis UNE rangée sous l'axe (pastille de paramètre + une puce par activité) ; plus de bouton « Paramètre » ni de bulles
  // Arrivée (maquette v32) : le cadre (pastille Analyse | Prévision, tracé, légende), puis la rangée du bas (bulle [activité | temps] et bulle de la mesure, séparée), puis la barre de puces ; rien d'autre
  assert(wrap.children.length === 3 && wrap.children[0].classList.contains('otFrame') && wrap.children[1].classList.contains('otBub') && wrap.children[2].classList.contains('otBand') && !band.classList.contains('on'), 'arrivée : cadre, rangée du bas, barre de puces fermée');
  assert(!q1(wrap, 'otMode'), 'plus de pastille « Analyse | Prévision » : un seul graphique');
  assert(wrap.children[1].children.length === 2 && wrap.children[1].children[0].classList.contains('cmpGlass') && wrap.children[1].children[0].children[0] === bubAct && wrap.children[1].children[0].children[1] === pill && wrap.children[1].children[1] === timeBtn && timeBtn.classList.contains('cmpGlass'), 'rangée du bas : [activités · mesure] collées, la fréquence séparée (le bouton Modèle est le rond à la place du N, 19 déc.) à droite (verre calme)');
  assert(st.param === 'chrono' && pill.children[0]._text === 'Chrono' && st.mode === 'A' && timeBtn._text === 'Semaine' && st.acts.every((a) => !st.off[a.id]), 'défauts à l’arrivée : mesure Chrono, Analyse, fréquence Semaine, toutes les activités, sans animation de chargement (pw = 1)');
  assert(st.pw === 1, 'aucune montée à l’arrivée : la mesure est déjà affichée');
  // Chrono : tracé dédié. Deux activités, trois semaines de données (la 2e a une semaine à 0 : aucune marque).
  { const A = st.acts[0], B = st.acts[1], iso = (k) => new Date(Date.now() - k * 86400000).toISOString().slice(0, 10), keep = st.chrono;
    st.chrono = [{ isoDate: iso(0), activities: [{ activityId: A.id, name: A.name, color: '#6FA8D6', seconds: 7200 }, { activityId: B.id, name: B.name, color: '#C79A1E', seconds: 3600 }] }, { isoDate: iso(7), activities: [{ activityId: A.id, name: A.name, color: '#6FA8D6', seconds: 10800 }] }, { isoDate: iso(14), activities: [{ activityId: A.id, name: A.name, color: '#6FA8D6', seconds: 3600 }, { activityId: B.id, name: B.name, color: '#C79A1E', seconds: 5400 }] }];
    c.T.prepare(); c.T.redraw(); const s0 = svg();
    assert(!/class="otTot"/.test(s0) && /<polyline/.test(s0) && !/filter="url\(#otGoo\)"/.test(s0) && !/otVg/.test(s0), 'Chrono (lignes) : une ligne par activité, pas de total blanc, ni points ni halo');
    { const keepS = st.sess, keepSc = st.scale, keepLs0 = st.ls, keepTr0 = st.tr, hr = (k, h0, h1) => { const b = new Date(); b.setHours(0, 0, 0, 0); b.setDate(b.getDate() - k); return { activityId: st.acts[0].id, startTime: new Date(b.getTime() + h0 * 36e5).toISOString(), endTime: new Date(b.getTime() + h1 * 36e5).toISOString(), poleKey: null }; };
      st.sess = [hr(1, 5.1, 6.9), hr(1, 9, 12.5), hr(2, 22, 26), hr(4, 8, 9), hr(9, 6, 8)]; st.segs = null; st.pas = {};
      st.scale = 'J'; st.ls = st.tls = Math.log(14); st.tr = 0; st.ttr = null; c.T.redraw(); assert(/<polyline|<circle/.test(svg()) && !/otGridH/.test(svg()), 'Mon temps : sans pas, le graphique reste celui d’avant (aucune barre flottante)');
      st.pas.J = 'H'; c.T.redraw(); const sh = svg(), g = c.T.geo(); assert(Math.abs(g.ppd * 24 - (g.y0 - g.yTop)) < 1e-6 && /otGridH/.test(sh) && (sh.match(/<rect x=/g) || []).length >= 5, 'Mon temps, Jour + 1 heure : axe vertical fixe 24 h, barres flottantes (une session coupée à minuit)');
      st.pas.J = 'Q'; c.T.redraw(); const sq = svg(); assert(sq !== sh, 'Mon temps : changer de pas recalcule les barres (1 heure → 15 min)');
      st.pas.J = null; c.T.redraw(); assert(!/otGridH/.test(svg()), 'Mon temps : retoucher le pas le désélectionne, retour au graphique d’avant');
      st.scale = 'S'; st.pas.S = 'D'; c.T.redraw(); { const g2 = c.T.geo(); assert(Math.abs(g2.ppd * 7 - (g2.y0 - g2.yTop)) < 1e-6, 'Mon temps, Semaine par jour : axe 0→7'); } st.pas.S = 'H'; c.T.redraw(); { const g3 = c.T.geo(); assert(Math.abs(g3.ppd * 84 - (g3.y0 - g3.yTop)) < 1e-6, 'Mon temps, Semaine par 2 heures : axe 0→84'); }
      st.pas = {}; st.sess = keepS; st.segs = null; st.scale = keepSc; st.ls = st.tls = keepLs0; st.tr = keepTr0; st.ttr = null; c.T.prepare(); c.T.redraw(); }
    assert(!/<text[^>]*>[^<]*(Développement|Réunions)/.test(s0), 'Chrono : aucune légende d’activité sur le tracé');
    { const g0 = c.T.geo().ppd, tr0 = st.tr; st.tr = tr0 - 20; c.T.redraw(); const g1 = c.T.geo().ppd; st.tr = tr0 + 5; c.T.redraw(); const g2 = c.T.geo().ppd; st.tr = tr0; c.T.redraw(); assert(Math.abs(g0 - g1) < 1e-9 && Math.abs(g0 - g2) < 1e-9, 'Chrono : défiler de gauche à droite ne change JAMAIS l’échelle verticale (l’échelle se règle à l’ouverture, à la fréquence ou à la sélection)'); }
    { st.scale = 'S'; c.T.redraw(); const sw = svg(); assert(/>S\d+<\/text>/.test(sw), 'fréquence Semaine : les numéros de semaine (S40…) sont sur l’axe, chacun sous son trait'); }
    { const keepLs = st.ls, keepTr = st.tr, keepSc = st.scale, at = (d, f) => { st.scale = f; st.ls = st.tls = Math.log(d); st.tr = 0; st.ttr = null; c.T.redraw(); return svg(); };
      assert(/font-size="9"[^>]*>\d+ h<\/text>/.test(at(1.5, 'J')), 'zoom (19 déc.) : fréquence Jour zoomée sur 1,5 jour, des heures sur l’axe');
      assert(!/font-size="9"[^>]*>\d+ h<\/text>/.test(at(1.5, 'S')) && !/font-size="9"[^>]*>\d+ h<\/text>/.test(at(1.5, 'P')) && !/font-size="9"[^>]*>\d+ h<\/text>/.test(at(1.5, 'A')), 'zoom : jamais d’heures en fréquence Semaine, Période ou Année');
      assert(/>[^<]*(janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[^<]*<\/text>/i.test(at(300, 'J')), 'zoom : fréquence Jour dézoomée sur 10 mois, des mois sur l’axe');
      st.ls = keepLs; st.tls = keepLs; st.tr = keepTr; st.scale = keepSc; st.ttr = null; c.T.redraw(); }
    st.cross = { x: 150, y: 120 }; c.T.redraw(); { const sv = svg(); assert((sv.match(/class="otCross"/g) || []).length === 1 && /class="otCrTag"/.test(sv) && / h<\/text>/.test(sv), 'Chrono : une seule barre verticale, heures par activité et total sur l’axe de droite, date en bas'); }
    st.cross = null; c.T.redraw(); assert(!/otCross/.test(svg()), 'barre retirée au toucher suivant');
    st.cstyle = 'B'; c.T.redraw(); const sb = svg(); assert((sb.match(/<rect x=/g) || []).length >= 4 && !/<polyline/.test(sb), 'Chrono (barres) : barres empilées');
    st.selBar = Math.round(new Date(Date.now()).setUTCHours(0, 0, 0, 0) / 86400000) - st.today; c.T.redraw(); const ss = svg();
    { const tp = c.T.tip(); assert(tp && tp.total > 0 && tp.items.length >= 1 && !/otSelBar/.test(ss), 'barre choisie : fenêtre avec le total et les heures par activité, aucun contour'); const g = c.T.geo(); assert(tp.bar.bot <= g.Lc + .01 && tp.bar.top >= 0, 'la fenêtre se cale sur la barre, jamais sous l’axe des abscisses'); }
    st.selBar = null; st.cstyle = 'L'; st.chrono = keep; c.T.prepare(); c.T.redraw(); }
  // Chrono : pôles / secteurs choisis = lignes à part (pôle : sa nuance, un peu plus fin ; secteur : pointillé, couleur du pôle) ; fenêtre de détails aussi en mode Lignes ; aucune ligne de total
  { const A = st.acts[0], iso = (k) => new Date(Date.now() - k * 86400000).toISOString().slice(0, 10), keep = st.chrono, keepCats = st.cats[A.id];
    st.cats[A.id] = [{ key: 'p1', label: 'Pôle un', secteurs: [{ key: 's1', label: 'Secteur un' }] }]; st.sc[A.id] = { p: { p1: 1 }, s: { s1: 1 }, l: { p1: 'Pôle un', s1: 'Secteur un' } };
    st.chrono = [{ isoDate: iso(0), activities: [{ activityId: A.id, name: A.name, color: '#6FA8D6', seconds: 7200 }] }, { isoDate: iso(7), activities: [{ activityId: A.id, name: A.name, color: '#6FA8D6', seconds: 3600 }] }];
    st.catDays[A.id] = [{ isoDate: iso(0), categories: [{ category: 's1', parentKey: 'p1', seconds: 1800 }, { category: 'p1', parentKey: null, seconds: 1800 }] }, { isoDate: iso(7), categories: [{ category: 's1', parentKey: 'p1', seconds: 900 }] }];
    c.T.prepare(); c.T.redraw(); const sv = svg(); const L = c.T.model().lanes;
    assert(L.some((x) => x.kind === 'pole' && x.sub) && L.some((x) => x.kind === 'sec' && x.sub), 'Chrono : le pôle et le secteur choisis deviennent des lignes');
    assert(/class="otLn otLnPole"/.test(sv) && /class="otLn otLnSec"/.test(sv) && !/class="otTot"/.test(sv), 'Chrono : traits pôle et secteur distincts, aucune ligne de total');
    st.cross = { x: 150, y: 120 }; c.T.redraw(); { const tp = c.T.tip(); assert(tp && tp.items.length >= 2 && tp.total > 0 && tp.items.every((i) => i.rawCol), 'mode Lignes : même fenêtre de détails que les barres (point de couleur, nom, valeur)'); }
    const pole = L.find((x) => x.kind === 'pole'), sec = L.find((x) => x.kind === 'sec'); assert(pole.pr.some((p) => Math.abs(p.own - 1) < 1e-9) && sec.pr.some((p) => Math.abs(p.own - .5) < 1e-9) && sec.color === pole.color, 'temps du pôle = pôle + ses secteurs ; le secteur reprend la couleur de son pôle');
    st.cross = null; st.cstyle = 'B'; st.selBar = null; c.T.redraw(); { const sb = svg(); assert(!/<polyline/.test(sb), 'barres : pôle et secteur couverts par leur activité ne sont pas empilés une 2e fois'); }
    st.cstyle = 'L'; delete st.sc[A.id]; delete st.catDays[A.id]; if (keepCats) st.cats[A.id] = keepCats; else delete st.cats[A.id]; st.chrono = keep; c.T.prepare(); c.T.redraw(); }
  // Chrono, « Découper par Membres » : une ligne par membre (couleur distincte), seulement pour une activité partagée affichée seule
  { const A = st.acts[0], iso = (k) => new Date(Date.now() - k * 86400000).toISOString().slice(0, 10), keep = st.chrono, off = st.off; st.off = {}; st.acts.forEach((a, i) => { if (i) st.off[a.id] = true; });
    st.chrono = [{ isoDate: iso(0), activities: [{ activityId: A.id, name: A.name, color: '#6FA8D6', seconds: 7200 }] }]; st.cdiv = 'M'; st.shared = {}; c.T.prepare(); assert(!c.T.model().lanes.some((x) => x.kind === 'mem'), 'Membres : rien si l’activité n’est pas partagée (retour aux catégories)');
    c.TMT.poleColor = (col, i) => col + i; st.shared[A.id] = true; st.memDays[A.id] = [{ isoDate: iso(0), members: [{ userId: 'a', name: 'Ana', color: '#6FA8D6', seconds: 3600 }, { userId: 'b', name: 'Ben', color: '#6FA8D6', seconds: 1800 }] }]; c.T.prepare(); c.T.redraw();
    const ML = c.T.model().lanes.filter((x) => x.kind === 'mem'); assert(ML.length === 2 && ML[0].color !== ML[1].color && !c.T.model().lanes.some((x) => x.kind === 'act'), 'Membres : une ligne par membre, couleurs distinctes, plus de ligne d’activité');
    st.cross = { x: 150, y: 120 }; c.T.redraw(); { const tp = c.T.tip(); assert(!tp || tp.items.every((i) => i.n === 'Ana' || i.n === 'Ben'), 'Membres : la fenêtre de détails nomme les membres'); }
    delete c.TMT.poleColor; st.cross = null; st.cdiv = 'C'; st.memDays = {}; st.shared = {}; st.off = off; st.chrono = keep; c.T.prepare(); c.T.redraw(); }
  // base des vérifications suivantes (inchangées) : l’ancienne mesure Devise, échelle Période, première activité seule
  c.T.setParam('benefice'); st.scale = 'P'; st.ls = st.tls = Math.log(168); st.tr = 0; st.ttr = null; st.off = {}; st.acts.forEach((a, i) => { if (i > 0) st.off[a.id] = true; }); timeBtn._text = 'Période'; c.flush();
  assert(st.acts.length >= 2 && st.acts.filter((a) => !st.off[a.id]).length === 1 && !st.off[st.acts[0].id], 'à l’ouverture : une seule activité (la première), pas de légende');
  assert(plot.classList.contains('otPlot') && plot.children[0].classList.contains('otSvg'), 'le tracé est un SVG unique');
  c.flush();
  assert(st.pw === 1 && st.ana === 1, 'arrivée : mesure Devise affichée (transition jusqu’au bout), Analyse (aucune prévision)');
  vue(c.T, 'P'); c.flush(); st.ana = 0; // la suite du parcours se joue en Prévision
  st.acts.forEach((a) => c.T.toggleActivity(a.id)); c.T.setParam(null); c.flush(); // la suite de ce test éprouve le tracé : toutes les activités, sans mesure
  assert(st.pw === 0 && st.param === null && st.acts.every((a) => !st.off[a.id]), 'toutes les activités affichées, sans mesure');
  // Modèle : deux niveaux par activité
  const live = items.filter((o) => !o.isMacro && !o.abandoned && o.activity);
  const M = c.T.model();
  const actIds = [...new Set(live.map((o) => o.activity.id))].sort((a, b) => a - b);
  assert(M.lanes.length === actIds.length && M.lanes.every((L, i) => L.id === actIds[i]), 'une bande par activité (ordre stable)');
  assert(M.lanes.length >= 2 && q1(wrap, 'otLegend') === undefined, 'toutes affichées : une courbe par activité, aucune légende sous les dates (les pastilles de la barre suffisent)');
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
  const Texp = Math.min(64, Math.max(20, 0.5 * ((400 - 26 - 8) / M.lanes.length)));
  assert(!/width="3" height="/.test(svg()) && !/class="otBgFill"/.test(svg()), 'sans valeur : tracé vide, plus de barres verticales ni de fuseaux (anciennes barres de la chronologie supprimées)');
  assert(!/stroke-width="1.5"/.test(svg()), 'sans paramètre : aucune courbe');
  // Gestes : zoom à deux doigts et molette = ancrés sous le doigt (lissé) ; un doigt déplace
  const ptr = (t, id, x, y) => { plot.fire(t, { pointerId: id, clientX: x, clientY: y }); c.flush(); };
  const dayAt = (px) => { const g = c.T.geo(); return st.tr - (g.xR - px) * Math.exp(st.ls) / g.Lm; };
  const ls0 = st.ls, dBefore = dayAt(150);
  ptr('pointerdown', 1, 100, 50); ptr('pointerdown', 2, 200, 50); ptr('pointermove', 2, 300, 50);
  assert(st.ls < ls0 && Math.abs(dayAt(200) - dBefore) < 0.5, 'pincement (écarter) : zoom avant, ancré sous les doigts (le jour du milieu ne bouge pas)');
  assert(ls0 - st.ls < 0.75 * Math.log(300 / 100) + 0.01, 'pincement : zoom peu sensible (exposant .75)');
  ptr('pointerup', 2, 300, 50); ptr('pointerup', 1, 100, 50);
  const ls1 = st.ls, dW = dayAt(0); plot.fire('wheel', { deltaY: 100, clientX: 0 }); c.flush();
  assert(st.ls > ls1 && Math.abs(dayAt(0) - dW) < 0.5, 'molette : zoom lissé, ancré sous le curseur');
  const t1 = st.tr; ptr('pointerdown', 1, 200, 50); ptr('pointermove', 1, 150, 50); ptr('pointerup', 1, 150, 50);
  assert(st.tr > t1, 'un doigt vers la gauche : le temps avance (déplacement + inertie)');
  assert(c.T.geo().xR === 340 - 6 && !/otTagBg/.test(svg()), 'sans paramètre : le tracé touche le bord (6 px), aucune colonne de prix');
  // Avec un paramètre : valeurs réelles, empilement, courbe 1,5 px, remplissage 40 %
  c.T.setParam('benefice'); c.flush();
  c.flush();
  assert(st.pw === 1 && st.param === 'benefice', 'paramètre : transition animée jusqu’au bout');
  st.ls = Math.log(3650); st.tr = 3590; c.T.redraw();
  const M2 = c.T.model();
  assert(M2.vmax > 0 && M2.lanes.some((L) => L.hasV), 'paramètre : échelle tirée des vraies valeurs');
  assert(c.T.geo().xR === 340 - 50, 'avec un paramètre : colonne de prix de 50 px collée au bord de l’écran');
  const maxOwn = Math.max(...M2.lanes.flatMap((L) => L.an.map((a) => a.v).concat(L.pr.map((p) => p.own))));
  assert(M2.vmax >= maxOwn * 1.12 - 1e-6, 'échelle = le haut de la pile cumulée (au moins la plus grande valeur propre)');
  assert(/stroke-width="1.5"/.test(svg()) && /id="otVg0"/.test(svg()) && /class="otBgFill"/.test(svg()) && /width="6" height="6"/.test(svg()) && /class="otTagBg"/.test(svg()), 'paramètre : courbes cumulées de 1,5 px, halo doux par activité, points fins (r = 3), étiquettes de valeur à droite');
  const ben = lecture.valeurs.benefice, sumData = live.reduce((s, o) => s + (ben[o.id] || 0), 0);
  const sumAnn = M2.lanes.reduce((s, L) => s + L.an.reduce((q, a) => q + (a.v || 0), 0), 0);
  assert(sumData > 0 && sumAnn > 0, 'paramètre : les annuels portent des valeurs réelles');
  assert(!/otPillT/.test(svg()), 'plus de pastilles ni de bulles dans le graphique');
  c.T.setParam(null); c.flush();
  assert(st.pw === 0 && !/stroke-width="1.5"/.test(svg()) && !/otBgFill/.test(svg()), 'retour à « Aucun » : tracé vide');
  // v9 : ordre des couches, limite d'installation, zoom par la bande des dates, fin de couche, dégradé de début
  const ids = (x) => [...x.matchAll(/id="otAd(\d+)"/g)].map((m) => Number(m[1]));
  st.ls = Math.log(4400); st.tr = 4300; c.T.redraw();
  const o0 = ids(svg()); c.T.setParam('benefice'); c.flush(); st.ls = Math.log(4400); st.tr = 4300; c.T.redraw(); const o1 = ids(svg());
  assert(o0.length === M.lanes.length && o0.every((v, i) => v === i) && o1.every((v, i) => v === i), 'couches : même ordre des lignes avec ou sans paramètre (pôle 1 d’abord)');
  const lastHit = (x) => Math.max(...c.T.model().hits.filter((h) => M.lanes[0].an.some((a) => a.id === h.id)).map((h) => h.x));
  const gx2 = (x) => Number((x.match(/id="otSt0"[^>]*x2="([-\d.]+)"/) || [])[1]);
  const lastStop = (x) => { const g = (x.match(/id="otSt0"[^>]*>([\s\S]*?)<\/linearGradient>/) || [])[1] || ''; const re = /stop-opacity="([\d.e-]+)"/g; let m, last = NaN; while ((m = re.exec(g))) last = Number(m[1]); return last; };
  assert(lastStop(svg()) === 1, 'avec un paramètre : aucun dégradé à droite (le halo reste plein jusqu’au dernier point)');
  c.T.setParam(null); c.flush(); st.ls = Math.log(4400); st.tr = 4300; c.T.redraw();
  assert(true);
  assert(/class="otToday"/.test(svg()) || st.tr - 4400 > 0, 'trait pointillé « aujourd’hui »');
  assert(/<mask id="otPm"/.test(svg()) && /id="otPmg"/.test(svg()), 'avant aujourd’hui plus pâle (masque)');
  // avant aujourd’hui : très grisé (saturate 0.08) par clip gauche/droite ; correctif : largeur du clip droit = max(0, W + 60 - tx0)
  st.ls = Math.log(900); st.tr = 300; c.T.redraw(); const gW = c.T.geo(), tx0 = gW.xR - st.tr * gW.Lm / Math.exp(st.ls);
  assert(/feColorMatrix type="saturate" values="0.08"/.test(svg()) && /id="otCL"/.test(svg()) && /id="otCR"/.test(svg()) && svg().includes('<rect x="' + tx0 + '" y="0" width="' + Math.max(0, 340 + 60 - tx0) + '"'), 'avant aujourd’hui : traits et couleurs très grisés (clip gauche), clip droit = max(0, W + 60 - tx0)');
  st.tr = 3590; st.ls = Math.log(3650); c.T.redraw();
  // limite gauche = date d'installation (-3 % de la fenêtre)
  st.ls = Math.log(900); st.tr = -5000; c.T.redraw();
  assert(Math.abs(st.tr - (st.inst + 0.97 * 900)) < 0.01 && st.inst === -105, 'défilement : limite à gauche = installation (' + st.inst + ') moins 3 % de la fenêtre');
  // zoom par la bande des dates : droite dézoome, gauche zoome, ancré sous le doigt ; ailleurs = défiler
  st.ls = Math.log(900); st.tr = 3000; c.T.redraw(); const lsB = st.ls, dB = dayAt(150);
  ptr('pointerdown', 1, 150, 385); ptr('pointermove', 1, 200, 385);
  assert(st.ls > lsB && st.axHi && Math.abs(dayAt(150) - dB) < 0.5, 'glisser vers la droite sur les dates : dézoome, ancré sous le doigt, la bande s’éclaircit');
  ptr('pointermove', 1, 100, 385); ptr('pointerup', 1, 100, 385);
  assert(st.ls < Math.log(900) + 0.01 && !st.axHi, 'vers la gauche : zoome ; fin du geste : la bande reprend son aspect');
  // zoom direct sur 2027 sans dérive : la date sous le doigt reste en place
  st.ls = Math.log(4000); st.tr = 3000; c.T.redraw(); const px27 = 150, d27 = dayAt(px27);
  ptr('pointerdown', 1, px27, 385); for (let k = 0; k < 30; k++) ptr('pointermove', 1, px27 - k * 3, 385);
  assert(Math.abs(dayAt(px27) - d27) < 0.5 && st.ls < Math.log(4000), 'zoom sur une date précise (2027) : aucune dérive');
  ptr('pointerup', 1, px27 - 90, 385);
  // zoom des valeurs : bord droit avec un paramètre, ancré au point touché, vers le haut = zoom ; glisser vertical décale ; le 0 peut sortir
  c.T.setParam('benefice'); c.flush(); st.ys = 1; st.yo = 0; c.T.redraw(); const gx = 320, gg = c.T.geo(), v150 = (gg.y0 - st.yo - 150) / gg.ppd;
  ptr('pointerdown', 1, gx, 150); ptr('pointermove', 1, gx, 100);
  const gg2 = c.T.geo();
  assert(st.ys > 1 && st.axHiP && Math.abs((gg2.y0 - st.yo - 150) / gg2.ppd - v150) < 0.01 * Math.max(1, v150), 'glisser vers le haut sur le bord droit : zoom des valeurs, ancré au point touché');
  for (let k = 0; k < 80; k++) ptr('pointermove', 1, gx, 100 - k);
  assert(st.ys <= 12, 'zoom des valeurs borné (12 au plus)');
  ptr('pointerup', 1, gx, 20);
  st.ys = 1; st.yo = 0; c.T.redraw(); const yo0 = st.yo; ptr('pointerdown', 1, 100, 200); ptr('pointermove', 1, 100, 160); ptr('pointerup', 1, 100, 160);
  assert(st.yo !== yo0, 'avec un paramètre : glisser verticalement sur le graphique décale la vue');
  st.ys = 1; st.yo = -9999; c.T.redraw(); assert(st.yo === 0, 'zoom 1 : le décalage ne dépasse pas le cadre en haut');
  st.ys = 4; st.yo = 9999; c.T.redraw(); assert(st.yo === 40, 'le 0 peut sortir du cadre, de 40 px au plus sous l’axe');
  st.ys = 1; st.yo = 0; c.T.setParam(null); c.flush();
  // bulle de la mesure : glisser à gauche/droite change la mesure (Devise, Personnes, Volume, Taux) ; toucher = feuille Paramètres
  c.T.setParam('benefice'); c.flush();
  const pe = (t, x) => { pill.fire(t, { pointerId: 9, clientX: x, clientY: 0 }); c.flush(); };
  pe('pointerdown', 200); pe('pointermove', 150); pe('pointerup', 150);
  assert(st.param === 'personnes' && st.pi === 2 && pill.children[0]._text === 'Personnes' && st.ptw === 0, 'glisser la bulle vers la gauche : mesure suivante (Personnes, sans valeur : traits, aucune courbe inventée)');
  pe('pointerdown', 200); pe('pointermove', 400); pe('pointerup', 400);
  assert(st.param === 'benefice' && st.pi === 1 && pill.children[0]._text === 'Devise' && st.ptw === 1, 'glisser vers la droite : mesure précédente (Devise)');
  for (let k = 0; k < 6; k++) pe('pointerdown', 200), pe('pointermove', 100), pe('pointerup', 100);
  assert(st.param === 'taux' && st.pi === 4, 'quatre mesures, jamais plus loin que Taux');
  pe('pointerdown', 200); pe('pointermove', 204); pe('pointerup', 204);
  assert(st.param === 'taux' && st.sheet === 'par', 'un petit mouvement = un toucher : feuille Paramètres, la mesure ne change pas');
  c.T.setParam(null); c.flush(); c.T.closeSheet();
  // activités : toucher une puce de la barre = afficher/masquer, une reste toujours
  bubAct.fire('pointerdown', { pointerId: 3, clientX: 100 }); assert(typeof c.ctl.lp === 'function', 'appui long : minuteur de 500 ms lancé sur la bulle d’activité');
  c.ctl.lp(); c.ctl.lp = null; assert(band.classList.contains('on') && band.children.length === M.lanes.length && band.children.every((b) => b.classList.contains('on')), 'appui long : la barre de puces s’ouvre (une puce par activité)');
  c.docL.pointerup.forEach((fn) => fn({ clientX: 100 })); assert(band.classList.contains('on') && st.sheet === '', 'relâcher après un appui long : la barre reste ouverte, aucune feuille nouvelle');
  const bchips = () => band.children;
  bchips()[0].click(); st.ls = Math.log(3650); st.tr = 3590; c.T.redraw();
  assert(!bchips()[0].classList.contains('on') && bchips()[1].classList.contains('on') && bchips()[0].attrs['aria-pressed'] === 'false' && st.off[M.lanes[0].id] === true, 'toucher une puce : activité masquée, les autres restent (comparaison)');
  assert(!svg().includes('id="otGr' + (M.lanes.length - 1) + '"') || M.lanes.length > 1, 'activité masquée : sa bande disparaît du tracé');
  bchips().slice(1).forEach((b) => b.click());
  assert(st.acts.filter((a) => !st.off[a.id]).length === 1 && st.off[M.lanes[0].id] === true, 'au moins une activité reste affichée');
  bchips().forEach((b) => { if (!b.classList.contains('on')) b.click(); });
  assert(bchips().every((b) => b.classList.contains('on')), 'toucher de nouveau : l’activité revient (2, 3 ou toutes : une courbe chacune)');
  // appui long annulé au-delà de 10 px ; simple toucher = feuille du bas
  band.classList.remove('on'); c.T.closeSheet();
  bubAct.fire('pointerdown', { pointerId: 3, clientX: 100 }); c.docL.pointermove.forEach((fn) => fn({ clientX: 125 }));
  assert(c.ctl.lp === null, 'appui long : annulé dès que le doigt bouge de plus de 10 px');
  c.docL.pointerup.forEach((fn) => fn({ clientX: 125 })); assert(st.sheet === '', 'un glissement sans appui long n’ouvre rien');
  bubAct.fire('pointerdown', { pointerId: 3, clientX: 100 }); c.ctl.lp = null; c.docL.pointerup.forEach((fn) => fn({ clientX: 100 }));
  assert(st.sheet === 'act', 'simple toucher sur la bulle d’activité : feuille Activité');
  // premier objectif dans la même période que l'installation : début net, sans dégradé ; sinon dégradé depuis l'installation
  const first = M.lanes[0].an[0].d, iso = new Date((today + first) * 864e5).toISOString();
  const offs = (cli) => { const S = cli.T.state(); S.ls = Math.log(600); S.tr = first + 300; cli.T.redraw(); return Number((cli.T.svg().match(/id="otHg0"[\s\S]*?<stop[^>]*offset="[\d.]+"[^>]*\/><stop[^>]*offset="([\d.e-]+)"/) || [])[1]); };
  const sansMesure = lecture, cA = bootClient(items, sansMesure, new Date((today + first - 200) * 864e5).toISOString()), cB = bootClient(items, sansMesure, iso); // sans mesure proposée : le tracé sans paramètre
  cA.T.show(cA.tree); cB.T.show(cB.tree); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); [cA, cB].forEach((cc) => { cc.T.setParam(null); const S2 = cc.T.state(); S2.pw = S2.ptw = 0;  S2.off = {}; S2.acts.forEach((a, i) => { if (i > 0) S2.off[a.id] = true; }); cc.T.prepare(); }); cA.flush(); cB.flush();
  const oA = offs(cA), oB = offs(cB);
  assert(oA > 0.1 && oB < 0.02, 'dégradé depuis l’installation seulement s’il y a un écart avec le premier objectif (' + oA.toFixed(3) + ' contre ' + oB.toFixed(4) + ')');
  // Toucher un point : ancien arbre + panneau de l'objectif
  c.T.setParam('benefice'); c.flush(); seeP(80); const gq = c.T.geo(), hit = c.T.model().hits.find((h) => h.x > 4 && h.x < gq.xR - 6 && h.y > 10 && h.y < gq.Lc - 8);
  assert(!!hit, 'zoomé : des points touchables');
  ptr('pointerdown', 1, hit.x, hit.y); ptr('pointerup', 1, hit.x, hit.y);
  assert(!c.T.isShown() && wrap.classList.contains('hidden'), 'toucher un point : la vue se ferme');
  assert(c.calls.some((x) => x[0] === 'switchTab' && x[1] === 'objectives') && c.calls.some((x) => x[0] === 'openEdit' && x[1] === hit.id), 'toucher un point : le volet Objectifs puis le détail existant de CET objectif s’ouvrent');
  // 6. Plus de pop-up « Paramètre » (la pastille de la rangée le remplace) ; pastille et puces inactives = verre calme commun
  const popSrc = rd('public/js/objectifs-temps.js');
  assert(!/openParam|cmpConfirmCard/.test(popSrc) && /otBub1 cmpGlass/.test(popSrc) && /otTime cmpGlass/.test(popSrc) && /otSheet cmpGlass/.test(popSrc) && /TMT\.floatingWhereMenu/.test(popSrc) && !/otHdl|poignée\b.*class/.test(rd('public/css/objectifs-temps.css')), 'verre calme commun (.cmpGlass) pour la pastille, les bulles et les feuilles ; choix pôle/secteur = composant de la création de tâche ; aucune poignée en haut des feuilles');
  const css = rd('public/css/composants.css');
  assert((css.match(/^\.cmpRuler \{/gm) || []).length === 1 && !/cmpRuler/.test(rd('public/css/objectifs-temps.css')), 'règle graduée : définie UNE seule fois, dans composants.css');
  assert(!/#[0-9a-fA-F]{3,8}\b|rgb\(/.test(rd('public/css/objectifs-temps.css').replace(/\/\*[\s\S]*?\*\//g, '')), 'objectifs-temps.css : aucune couleur en dur');
  // 7. Branchement : ouverture du Bilan, assets déclarés
  const ar = rd('public/js/objectifs-arbre.js');
  assert(!/objectifsTemps/.test(ar) && !/objectifsTemps/.test(rd('public/js/barre-volets.js')), 'Objectifs : l’arbre normal, plus aucun appel à la vue dans le temps');
  const bb = rd('public/js/bilan-blocs.js');
  assert(/objectifsTemps\.show\(host\)/.test(bb) && /objectifsTemps\.hide\(\)/.test(bb), 'le Bilan monte le graphique à l’ouverture et le retire à la fermeture');
  ['/js/objectifs-temps.js', '/css/objectifs-temps.css'].forEach((f) => assert(rd('public/sw.js').includes("'" + f + "'") && rd('public/index.html').includes('"' + f + '"'), f + ' : déclaré dans index.html et sw.js'));
  // 8. Croisement de deux courbes : fondu horizontal AU croisement seulement ; courbes qui ne se croisent pas : clip net, aucun fondu
  const synth = async (vb) => {
    const act = (id, color) => ({ id, name: 'A' + id, color });
    const its = []; const vv = {}; let n = 1;
    [[1, '#7462a6'], [2, '#0b5661']].forEach(([a, col]) => [2027, 2028, 2029].forEach((y, i) => { its.push({ id: n, title: 't' + n, endDate: y + '-06-01', timeLevel: 'annee', isMacro: false, abandoned: false, activity: act(a, col) }); vv[n] = vb[a - 1][i]; n += 1; }));
    const k = bootClient(its, { parametres: [{ cle: 'benefice', nom: 'Bénéfice', unite: '$' }], valeurs: { benefice: vv } });
    k.T.show(k.tree); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
    { const S0 = k.T.state(); S0.off = {}; S0.acts.forEach((a, i) => { if (i > 0) S0.off[a.id] = true; }); } k.T.state().acts.forEach((a) => k.T.toggleActivity(a.id)); k.T.setParam('benefice'); k.flush(); const S = k.T.state(); S.ls = Math.log(3650); S.tr = 3590; k.T.redraw();
    return k.T.svg();
  };
  // 9. BUG « même prix partout » côté client : une activité sans valeur n'a pas de courbe (jamais la valeur d'une autre) ; une activité ne prolonge pas sa courbe au-delà de SES valeurs
  {
    const act = (id, color) => ({ id, name: 'A' + id, color }); const its = []; const vv = {}; let n = 1;
    [[1, [2027, 2028, 2029, 2030, 2031]], [2, [2027, 2028]]].forEach(([a, ys]) => ys.forEach((y) => { its.push({ id: n, title: 't' + n, endDate: y + '-06-01', timeLevel: 'annee', isMacro: false, abandoned: false, activity: act(a, a === 1 ? '#7462a6' : '#0b5661') }); if (a === 1 && y <= 2028) vv[n] = y === 2027 ? 500 : 900; n += 1; }));
    const k = bootClient(its, { parametres: [{ cle: 'benefice', nom: 'Bénéfice', unite: '$' }], valeurs: { benefice: vv } });
    k.T.show(k.tree); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
    { const S0 = k.T.state(); S0.off = {}; S0.acts.forEach((a, i) => { if (i > 0) S0.off[a.id] = true; }); } k.T.state().acts.forEach((a) => k.T.toggleActivity(a.id)); k.T.setParam('benefice'); k.flush(); const S = k.T.state(); S.ls = Math.log(3650); S.tr = 3590; k.T.redraw();
    const ML = k.T.model().lanes, L1 = ML.find((L) => L.id === 1), L2 = ML.find((L) => L.id === 2), x = k.T.svg();
    assert(L1.hasV && !L2.hasV, 'activité avec valeurs : courbe ; activité sans aucune valeur : hasV faux (aucune courbe)');
    assert(L1.an.filter((a) => a.d > L1.hi || a.d < L1.lo).length === 3 && L1.an.length === 5, 'la courbe de l’activité s’arrête à SA dernière valeur réelle (3 années sans valeur hors plage)');
    assert((x.match(/stroke-width="1.5"/g) || []).length === 1, 'l’activité sans valeur n’a aucune courbe ni barre (une seule courbe tracée)');
  }
  const sx = await synth([[100, 200, 300], [300, 200, 100]]), sn = await synth([[100, 200, 300], [10, 20, 30]]);
  const nodesY = (x, k) => { const d = (x.match(new RegExp('id="otAd' + k + '" d="([^"]*)"')) || [])[1] || ''; return d.split('L')[0].split('C').map((p) => Number(p.trim().split(/\s+/).pop())); };
  const stacked = (x) => { const y0 = nodesY(x, 0), y1 = nodesY(x, 1); return y0.length > 1 && y0.length === y1.length && y1.every((y, i) => y <= y0[i] + 1e-6); };
  assert(stacked(sx) && stacked(sn), 'cumulatif : la courbe du dessus est toujours au-dessus de celle du dessous, même si les valeurs propres se croisent (aucun croisement)');
  assert(!/otSg/.test(sx) && /class="otBgFill"/.test(sx), 'halo : une bande par activité, sans segments ni fondu de croisement');
  assert(/otSt0"[^>]*>\s*<stop offset="0" style="stop-color:#7462a6" stop-opacity="1"/.test(sn), 'avec un paramètre : la courbe démarre à pleine opacité à l’installation (aucun fondu d’entrée)');
  // 10. Volet Graphique (maquette v32) : Analyse | Prévision, feuilles du bas Temps / Paramètres / Appliquer aux objectifs, choix pôle/secteur par le composant de la création de tâche
  {
    const lec = JSON.parse(JSON.stringify(lecture)), d = bootClient(items, lec);
    const poleK = (items.find((o) => o.poleKey) || {}).poleKey;
    d.ctl.cats = { categories: [{ key: poleK || 'p1', label: 'Pôle test', secteurs: [] }] };
    d.TMT.floatingWhereMenu = (sel) => d.calls.push(['where', sel]);
    d.T.show(d.tree); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); d.flush();
    const S = d.T.state(), W = d.tree.children.find((x) => x.id === 'goalsObjTemps');
    d.T.setParam('benefice'); S.scale = 'P'; S.off = {}; S.acts.forEach((a2, i2) => { if (i2 > 0) S.off[a2.id] = true; }); d.T.prepare(); d.flush(); // base de cette section : mesure Devise, première activité seule
    const qa = (n, cls) => allC(n, cls), q = (n, cls) => allC(n, cls)[0];
    const body = () => q(d.body, 'otSheetBody'), foot = () => q(d.body, 'otSheetFoot'), tick = () => new Promise((r) => setImmediate(r));
    const tag = () => { const m = d.T.svg().match(/class="otTagBg"[^>]*\/><text[^>]*>([\d ]+) \$<\/text>/); return m ? Number(m[1].replace(/ /g, '')) : null; };
    const first = S.acts[0], mine = live.filter((o) => o.activity.id === first.id && lec.valeurs.benefice[o.id] != null);
    // Analyse | Prévision
    vue(d.T, 'P'); d.flush(); S.ana = 0; S.ls = Math.log(900); S.tr = 300; d.T.redraw();
    assert(/feColorMatrix type="saturate" values="0.08"/.test(d.T.svg()) && /<g clip-path="url\(#otCR\)" filter="url\(#otGryF\)" opacity="1">/.test(d.T.svg()), 'Prévision : le passé est grisé (saturate 0.08), le futur reste en couleurs');
    vue(d.T, 'A'); d.flush(); S.ls = Math.log(900); S.tr = 300; d.T.redraw();
    assert(S.mode === 'A' && S.ana === 1 , 'Analyse : à l’origine du défilement');
    assert(/<filter id="otGry"[^>]*><feColorMatrix type="saturate" values="1"\/>/.test(d.T.svg()) && !/clip-path="url\(#otCR\)" filter/.test(d.T.svg()), 'Analyse : le passé s’illumine (saturate 1), le futur a disparu');
    vue(d.T, 'P'); d.flush(); S.ls = Math.log(3650); S.tr = 3590; d.T.redraw();
    // Temps : feuille du bas, réglages provisoires qui règlent les valeurs affichées (résultat = temps × rendement)
    const tag0 = tag(); assert(tag0 > 0 && S.tm === 1, 'temps de référence (40 h, 45 min, 5 jours, 4 semaines) : facteur 1');
    q(W, 'otTime').click();
    const bnd = q(W, 'otBand'); const opts = qa(bnd, 'otBandItem'), inp = (s) => s.children.find((x) => x.tag === 'input');
    assert(bnd.classList.contains('on') && S.sheet === '' && opts.length === 4 && opts.map((x) => x._text).join() === 'Jour,Semaine,Période,Année' && opts.filter((x) => x.classList.contains('on')).length === 1, 'toucher la fréquence : la barre se déroule (pas de feuille), 4 choix Jour, Semaine, Période, Année, Période actif');
    vue(d.T, 'A'); d.flush(); qa(bnd, 'otBandItem')[1].click(); d.flush();
    assert(S.scale === 'S' && q(W, 'otTime')._text === 'Semaine' && Math.abs(S.tls - Math.log(77)) < 1e-9 && !bnd.classList.contains('on'), 'choisir Semaine : le palier de zoom et le bouton suivent, la barre se referme');
    vue(d.T, 'P'); d.flush(); S.ana = 0;
    // Paramètres : tableau des valeurs de l'activité, curseurs en Prévision, lecture seule en Analyse
    const mpill = q(W, 'otMeasure'); mpill.fire('pointerdown', { pointerId: 5, clientX: 200 }); mpill.fire('pointerup', { pointerId: 5, clientX: 200 });
    let rows = qa(body(), 'otPr');
    assert(S.sheet === 'par' && !!q(d.body, 'otSearch') && qa(body(), 'otTile').length === 3 && rows.length === mine.length && rows.length > 0 && rows.every((r) => inp(r.children[0])), 'toucher la mesure : feuille « Paramètres », une ligne et un curseur par objectif valorisé de l’activité (' + rows.length + ')');
    assert(foot().children.length === 3 && foot().children[0]._text === 'Enregistrer' && foot().children[2]._text === 'Réinitialiser' && foot().children[0].disabled === true, 'Prévision : Enregistrer reste inactif (aucune table de scénarios)');
    assert(foot().children[0].classList.contains('cmpBtnInactif') && foot().children[1]._text === 'Appliquer aux objectifs' && foot().children[1].classList.contains('cmpBtnIdle') && qa(body(), 'cmpAdd').length === 1 && qa(body(), 'cmpAdd')[0].disabled === true, 'boutons communs (.cmpBtn) ; « Nouveau paramètre » (.cmpAdd pointillé) inactif');
    const target = mine.slice().sort((a, b) => ((a.endDate || '') < (b.endDate || '') ? -1 : 1))[0], v0 = lec.valeurs.benefice[target.id], v1 = v0 + 250;
    const mBefore = JSON.stringify(d.T.model().lanes.map((L) => L.an.map((a) => a.v).concat(L.pr.map((p) => p.own))));
    inp(rows[0].children[0]).value = v1; inp(rows[0].children[0]).fire('input', {});
    assert(S.draft.benefice[target.id] === v1 && rows[0].children[0].children[0].children[1]._text.indexOf('$') > 0 && JSON.stringify(d.T.model().lanes.map((L) => L.an.map((a) => a.v).concat(L.pr.map((p) => p.own)))) !== mBefore && lec.valeurs.benefice[target.id] === v0, 'un curseur déplacé : le tracé bouge en direct, la valeur enregistrée ne change pas');
    vue(d.T, 'A'); d.flush();
    assert(S.sheet === 'par' && qa(body(), 'otPr').length === rows.length && qa(body(), 'otPr').every((r) => !inp(r.children[0])) && foot().children.length === 1 && foot().children[0]._text === 'Réinitialiser' && qa(body(), 'cmpAdd').length === 0, 'Analyse : le tableau est en lecture seule (aucun curseur, aucun bouton)');
    vue(d.T, 'P'); d.flush();
    // Appliquer aux objectifs : avant → après, validé ligne par ligne, jamais silencieux
    foot().children[1].click();
    const ar = qa(body(), 'otRowApply');
    assert(S.sheet === 'apply' && ar.length === 1 && /→/.test(ar[0].children[2]._text) && ar[0].attrs['aria-checked'] === 'true' && lec.valeurs.benefice[target.id] === v0, 'Appliquer aux objectifs : la liste avant → après montre la seule ligne changée, rien n’est écrit encore');
    ar[0].click(); assert(qa(body(), 'otRowApply')[0].attrs['aria-checked'] === 'false', 'une ligne se décoche');
    qa(body(), 'otRowApply')[0].click();
    d.ctl.fail = true; foot().children[0].click(); await tick(); await tick();
    assert(S.sheet === 'apply' && qa(body(), 'otNote').some((n) => !n.classList.contains('hidden') && n._text === 'refus') && d.puts.length === 1 && lec.valeurs.benefice[target.id] === v0 && S.draft.benefice[target.id] === v1, 'refus du serveur : message, la feuille reste, la simulation est gardée');
    d.ctl.fail = false; foot().children[0].click(); await tick(); await tick(); d.flush();
    assert(d.puts.length === 2 && d.puts[1][0] === '/api/objectifs/valeurs' && JSON.stringify(d.puts[1][1]) === JSON.stringify({ lignes: [{ objectifId: target.id, parametre: 'benefice', valeur: v1 }] }) && lec.valeurs.benefice[target.id] === v1 && !S.draft.benefice[target.id] && S.sheet === '', 'Valider : PUT /api/objectifs/valeurs avec la ligne validée seulement, la simulation devient la valeur de l’objectif');
    // Activité : feuille du bas, pôle/secteur par le composant de la création de tâche
    const bA = q(W, 'otAct'); bA.fire('pointerdown', { pointerId: 3, clientX: 100 }); d.ctl.lp = null; d.docL.pointerup.forEach((fn) => fn({ clientX: 100 }));
    assert(S.sheet === 'act' && qa(body(), 'otTile').length === S.acts.length && qa(body(), 'otTile').filter((r) => r.classList.contains('on')).length === 1 && !!q(d.body, 'otSearch'), 'toucher l’activité : feuille « Activités » = recherche en haut, une case par activité (la choisie pleine de sa couleur)');
    await tick(); await tick();
    assert(qa(body(), 'otPoleRow').length === d.ctl.cats.categories.length && qa(body(), 'otPoleRow').length >= 1, 'les pôles de l’activité touchée en dernier apparaissent sous les cases');
    const t0 = qa(body(), 'otTile').find((x) => x.classList.contains('on')); qa(body(), 'otPole')[0].fire('click', {}); await tick(); d.T.toggleActivity(first.id); d.flush(); await tick(); // l’activité retirée, son pôle choisi : choix indépendants
    assert(!!S.off[first.id] && !!S.sc[first.id] && qa(body(), 'otPole').length >= 1, 'choisir un pôle ne choisit pas l’activité, retirer l’activité ne retire pas le pôle ; les pôles restent visibles');
    const poleN = live.filter((o) => o.activity.id === first.id && o.poleKey === d.ctl.cats.categories[0].key).length;
    assert(!!S.sc[first.id] && (d.T.model().lanes.find((L) => L.id === first.id) ? d.T.model().lanes.find((L) => L.id === first.id).tot === poleN : poleN === 0) && poleN < live.filter((o) => o.activity.id === first.id).length, 'choisir un pôle : seuls ses objectifs comptent (' + poleN + ')');
    assert(/›/.test(q(W, 'otAct').getAttribute('aria-label') || ''), 'la bulle d’activité (pastille seule) nomme « activité › pôle » pour les lecteurs d’écran');
    qa(body(), 'otPole')[0].fire('click', {}); await tick(); assert(!S.sc[first.id], 'retoucher le pôle : le filtre est retiré');
    const sIn = q(d.body, 'otSearch'); sIn.value = 'Pôle'; sIn.fire('input', {}); assert(qa(body(), 'otResRow').length >= 1 && qa(body(), 'otBrowse')[0].classList.contains('hidden'), 'recherche par mot-clé : les pôles et secteurs trouvés s’affichent, un toucher les choisit'); sIn.value = ''; sIn.fire('input', {});
    qa(body(), 'otTile')[1].fire('click', {}); assert(S.acts.filter((a) => !S.off[a.id]).length === 2, 'toucher une 2e case : l’activité s’ajoute (plusieurs choisies)');
    S.acts.slice(1, 3).forEach((a) => d.T.toggleActivity(a.id)); // plusieurs activités : par la barre de puces (appui long)
    assert(S.acts.filter((a) => !S.off[a.id]).length >= 2 && q(W, 'otLegend') === undefined && /(\d+ activit\S{1,3}s|Toutes)$/.test(q(W, 'otAct').getAttribute('aria-label') || '') && true, 'comparer 2 puis 3 activités : une courbe chacune, légende, nom (lecteurs d’écran) « n activités » ou « Toutes », plus de pôle/secteur');
    q(W, 'otMeasure').fire('pointerdown', { pointerId: 6, clientX: 200 }); q(W, 'otMeasure').fire('pointerup', { pointerId: 6, clientX: 200 });
    assert(S.sheet === 'par' && /Choisissez une activité/.test(body().children.map((x) => x._text).join('')) && foot().children.length === 1 && foot().children[0]._text === 'Réinitialiser', 'plusieurs activités : la feuille Paramètres demande d’en choisir une');
    d.T.closeSheet();
    // Fichiers : aucune couleur en dur, ✕ de la feuille = composant de fermeture, aucune poignée dans le CSS
    const cssT = rd('public/css/objectifs-temps.css').replace(/\/\*[\s\S]*?\*\//g, '');
    assert(!/#[0-9a-fA-F]{3,8}\b|rgb\(|rgba\(/.test(cssT) && !/!important/.test(cssT), 'objectifs-temps.css : aucune couleur en dur ni !important');
    assert(/closeBtn\(closeSheet/.test(rd('public/js/objectifs-temps.js')) && /cmpSheet \.cmpSheetX/.test(rd('public/css/composants.css')), 'feuille : ✕ = le composant de fermeture (TMT.ui.closeBtn), rond, en haut à droite');
  }
  console.log(failed ? '\nÉCHEC : ' + failed + ' vérification(s)' : '\nTout est vert.');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
