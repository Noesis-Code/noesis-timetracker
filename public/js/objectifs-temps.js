/* Noèsis TimeTracker — volet GRAPHIQUE (ex-Bilan) : « Arbre dans le temps » (vue d'ensemble des objectifs ; maquette v32 validée par Émilien le 7 déc. 2026 = la spécification ; le tracé reste celui de la v25 du 5 déc.).
 * À L'OUVERTURE DU VOLET (js/bilan-blocs.js) : en haut la pastille « Analyse | Prévision » (Prévision par défaut ; Analyse : le futur grisonne puis disparaît, le passé s'illumine), puis UN SEUL tracé SVG (axe des dates en bas, une bande par activité) qui prend toute la hauteur, aucun texte explicatif.
 *   En bas, au-dessus de la barre des volets : bulle 1 = [activité | temps collés], bulle 2 séparée = la MESURE (Devise, Personnes, Volume, Taux ; glisser à gauche/droite la change ; le temps n'est PAS une mesure). Équation de référence (jamais affichée) : résultat = temps × rendement ; rendement = mesure ÷ heure.
 *   Activité : appui long 500 ms (annulé au-delà de 10 px, mécanique des activités, R27) = barre de puces, on glisse pour choisir, on touche pour en surligner 2, 3 ou toutes (une courbe par activité, légende sous le tracé) ; toucher la bulle = feuille du bas (activité, puis pôle/secteur avec le composant de la création de tâche : TMT.floatingWhereMenu).
 *   Temps : feuille du bas, réglages PROVISOIRES (heures par semaine, jours, pauses, vacances ; en mémoire seulement). Mesure : feuille du bas, tableau des valeurs de l'activité (curseurs .cmpSlider) ; en Prévision seulement : « Appliquer aux objectifs » (avant → après validé ligne par ligne, PUT /api/objectifs/valeurs) ; Enregistrer et « Nouveau paramètre » restent inactifs (aucune table de scénarios). Analyse : lecture seule.
 *   Aucun bouton de zoom, aucune ligne d'axe ni quadrillage. Le tracé touche les bords de l'écran ; la colonne de prix n'existe que lorsque la mesure a des valeurs.
 * GESTES (façon TradingView) : un doigt déplace dans le temps (inertie ; limite à gauche = date d'installation), glisser sur la bande des dates (bas) zoome, deux doigts et molette zooment (lissé, ancré sous le doigt),
 *   avec un paramètre : glisser sur le bord droit zoome les valeurs (ancré au point touché), glisser verticalement sur le graphique décale la vue (le 0 peut sortir du cadre).
 * AXE : les années toujours visibles (’27 si la place manque, multiples de 5 plus marqués) ; les périodes (P2…P13, année = 13 périodes de 28 jours, MÊME grille que le serveur : année qui commence au premier lundi de janvier)
 *   apparaissent en fondu : d'abord 1 sur 4 (P5, P9), puis 1 sur 2 (P3, P7, P11), puis toutes.
 * DEUX NIVEAUX : un objectif annuel par année et par activité (le pluriannuel s'affiche comme un annuel) ; les objectifs périodiques n'apparaissent (fondu) que lorsque les premières périodes apparaissent.
 * SANS VALEUR : tracé vide (les anciennes barres verticales et fuseaux de la chronologie sont supprimés). AVEC UN PARAMÈTRE (valeurs réelles, GET /api/objectifs/valeurs) : points fins et UNE courbe de 1,5 px par activité ; transition animée (st.pw). Le début démarre à la date d'installation, la fin s'efface sur FADE px.
 *   CUMULATIF (défaut) : courbes empilées (chaque courbe = somme cumulée, jamais de croisement), bande de halo doux par activité ; « Comparer » (feuille Activité, provisoire en mémoire) : courbes libres sans remplissage. Aucune barre : sans valeur, le tracé reste vide.
 *   Points proches : fusion « goutte d'eau » (filtre gooey), nombre AU-DESSUS du groupe une fois fusionnés.
 * TOUCHER UN POINT : ouvre le volet Objectifs (l'arbre, inchangé : déléguer, fusionner, etc. y restent) avec le panneau de l'objectif (TMT.objectifsView.openEdit).
 * Branché par bilan-blocs.js (show(conteneur) / hide) : le graphique vit dans le conteneur du Bilan, qui publie ses propres marges (--ar-top, --ar-bot, --ar-pad) lues ici par héritage CSS. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  function tr(s) { return typeof window.t === 'function' ? window.t(s) : s; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  var MID_W = [1.5, 2.4, 3.3, 4.2, 5.1], DAY = 86400000, MINS = 40, MAXS = 4400, ZMIN = 1, ZMAX = 7300, SPAN0 = 3650, FADE = 36, PAST = .4, TMIN = 20, TMAX = 64, YS_MIN = .25, YS_MAX = 12, YS_MIN_MOD = .02, YS_MAX_MOD = 400, SENS = 2.6, PINCH = 1, WR = 28; // fenêtre visible en jours : de 40 jours à environ 12 ans
  var LV = [], LEV = [[5, 9], [3, 7, 11], [2, 4, 6, 8, 10, 12, 13]], G = [4, 2, 1]; // niveau d'apparition de chaque période (P1 = repère de l'année)
  LEV.forEach(function (a, l) { a.forEach(function (i) { LV[i - 1] = l; }); });
  var CHRONO = { cle: 'chrono', nom: 'Chrono', unite: 'h' }, MESURES = { cle: 'mesures', nom: 'Mesures', unite: '' }, MCOL = ((window.NOESIS_THEME_PALETTES && window.NOESIS_THEME_PALETTES.DARK_PALETTE) || []).slice(2, 8); /* palette de DONNÉES des activités (theme-palette.js) : celle de l'interface est trop proche pour distinguer des courbes */
  var st = { shown: false, born: false, chrono: [], param: null, vparam: null, items: [], valeurs: {}, params: [CHRONO], seq: 0, ls: Math.log(SPAN0), tls: Math.log(SPAN0), tr: 0, yo: 0, pi: 0, off: {}, pw: 0, ptw: 0, today: 0, loaded: false, inst: 0, ys: 1, axHi: false, axHiP: false,
    mode: 'A', ana: 1, scale: 'P', acts: [], vol: { chrono: true }, vq: '', sc: {}, lastAct: null, lastPole: null, mes: { variables: [], dansLapp: { taches: {}, argent: {} } }, msel: { temps: true }, msub: {}, mesView: '', exp: {}, cats: {}, q: '', draft: {}, init: false, tm: 1, time: { hpw: 40, pau: 45, days: [1, 1, 1, 1, 1, 0, 0], vac: 4 }, sheet: '', cmp: false, cstyle: 'L', selBar: null };
  st.cdiv = 'C'; st.catDays = {}; st.memDays = {}; st.shared = {}; st.pend = {}; // Chrono : « Découper par » (C = catégories, M = membres) ; détails par activité (pôles / secteurs, membres) chargés à la demande ; activités partagées
  var asxP = null, wrap = null, plot = null, host = null, hint = null, pill = null, nameEl = null, bubAct = null, badgeEl = null, actName = null, timeBtn = null, band = null, dim = null, sheet = null, shTitle = null, shBody = null, shFoot = null, anc = null, vel = 0, down = 0, running = false;
  var TM0 = 40 - 45 * 5 / 60; // temps de référence : 40 h par semaine, 45 min de pause par jour, 5 jours (facteur 1 avec les réglages d'origine)
  var geoV = 1, lanes = [], vmax = 1, hits = [], raf = 0, anim = false, lastSvg = '', geo = { Lm: 296, xR: 308, Lc: 274, y0: 274, yTop: 14, ppd: 1 };

  function today0() { var d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
  function ms(iso) { return Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z'); }
  function when(o) { return o.endDate ? ms(o.endDate) : today0(); }
  function cl(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function paramDef() { if (st.model) return { cle: 'modele', nom: '', unite: modUnit() }; /* un modèle se greffe sur le tracé des courbes datées : l'axe porte son unité */ for (var i = 0; i < st.params.length; i++) if (st.params[i].cle === st.param) return st.params[i]; return null; }
  function valueOf(o) { var m = st.valeurs[st.param]; return m && m[o.id] != null ? m[o.id] : null; }

  // ---------- Calendrier de périodes : le même que le serveur (goals.yearAnchor / objectifs.gridOf) ----------
  function anchor(y) { var j = Date.UTC(y, 0, 1); return j + ((8 - new Date(j).getUTCDay()) % 7) * DAY; } // premier lundi de janvier (le 1er si c'est un lundi)
  function gridYear(t) { var y = new Date(t).getUTCFullYear(); if (t >= anchor(y + 1)) return y + 1; if (t < anchor(y)) return y - 1; return y; }
  function periodOf(t) { var w = Math.min(52, Math.floor((t - anchor(gridYear(t))) / (7 * DAY)) + 1); return Math.min(13, Math.ceil(w / 4)); }
  function installOff() { // jour d'installation = création du profil (profil du navigateur, champ createdAt) ; à défaut, aujourd'hui
    var p = null; try { p = TMT.getProfile && TMT.getProfile(); } catch (e) { p = null; }
    var d = p && p.createdAt ? new Date(p.createdAt) : null;
    return d && !isNaN(d) ? Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY) - Math.round(today0() / DAY) : 0;
  }
  function offOf(t) { return Math.round(t / DAY) - st.today; } // millisecondes (minuit UTC) → jours depuis aujourd'hui

  // ---------- Données : deux niveaux par activité ----------
  function interp(a, x) { if (!a.length) return 0; if (x <= a[0].m) return a[0].v; for (var i = 1; i < a.length; i++) if (x <= a[i].m) { var f = (x - a[i - 1].m) / ((a[i].m - a[i - 1].m) || 1); return lerp(a[i - 1].v, a[i].v, f); } return a[a.length - 1].v; }
  function isOn(id) { return !st.off[id] || !!st.sc[id]; } // une activité compte si elle est choisie OU si un de ses pôles / secteurs l'est (choix indépendants)
  function inScope(o) { var id = o.activity && o.activity.id; if (!st.off[id]) return true; var s = st.sc[id]; return !!(s && (s.p[o.poleKey] || (o.categoryKey && s.s[o.categoryKey]))); } // pôles et secteurs précis choisis dans une activité (aucun choix = toute l'activité)
  function scLabels(id) { var s = st.sc[id], r = []; if (s) { Object.keys(s.p).forEach(function (k) { r.push(s.l[k]); }); Object.keys(s.s).forEach(function (k) { r.push(s.l[k]); }); } return r; }
  function draftOf(p) { return st.draft[p] || (st.draft[p] = {}); } // valeurs simulées (en mémoire), par mesure : jamais écrites sans « Appliquer aux objectifs »
  function hasDraft() { var d = st.draft[st.vparam]; return !!d && Object.keys(d).length > 0; }
  function listActs() { var m = {}; (st.allActs || []).forEach(function (a) { if (a && a.id != null) m[a.id] = { id: a.id, name: a.name || '', color: a.color }; }); // toutes les activités créées, avec ou sans objectif
    st.items.forEach(function (o) { var a = o.activity; if (a && a.id != null && !m[a.id]) m[a.id] = { id: a.id, name: a.name || '', color: a.color }; }); st.acts = Object.keys(m).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return m[k]; }); }
  function firstAct() { for (var i = 0; i < st.acts.length; i++) if (st.items.some(function (o) { return o.activity && o.activity.id === st.acts[i].id; })) return st.acts[i].id; return st.acts[0] ? st.acts[0].id : null; }
  function defaultOff() { var o = {}; if (st.param !== 'chrono') { var f0 = firstAct(); st.acts.forEach(function (a) { if (a.id !== f0) o[a.id] = true; }); } return o; } // Chrono : toutes les activités ; une autre mesure : la première seulement
  function laneOn(L) { if (st.model) return true; if (st.param !== 'chrono') return isOn(L.id); return !!L.sub || !st.off[L.id]; } // Chrono : la ligne d'une activité n'existe que si l'activité est choisie ; ses pôles / secteurs / membres sont des lignes à part
  function resetSel() { var f0 = firstAct(); st.off = defaultOff(); st.sc = {}; st.exp = {}; st.lastPole = null; st.q = ''; st.lastAct = f0; if (asx) asx.input.value = ''; applySel(); }
  function prepare() {
    st.today = Math.round(today0() / DAY);
    st.inst = installOff();
    listActs();
    var r = buildLanes(true);
    if (hasDraft()) { var r0 = buildLanes(false); r.mx = Math.max(r.mx, r0.mx); } // l'échelle ne suit pas la simulation : un curseur déplacé se voit sur la courbe
    lanes = r.lanes; vmax = r.mx > 0 ? r.mx * 1.12 : 1; st.vfix = null; // nouvelle sélection, fréquence ou données : l'échelle verticale se recalcule une fois
    if (st.param === 'chrono' && !st.model) ensureDetail();
  }
  function fetchDetail(kind, id) { // jour par jour : temps par pôle et secteur (kind 'cat') ou par membre (kind 'mem') d'une activité ; additif, ne touche pas à /api/stats
    var k = kind + id; if (st.pend[k]) return; st.pend[k] = 1;
    var url = kind === 'cat' ? '/api/category-chart?activityId=' + id + '&granularity=day&sectors=1' : '/api/community/activity-stats?activityId=' + id + '&chartGranularity=day';
    TMT.api('GET', url).then(function (d) { return kind === 'cat' ? (d && d.points) || [] : (d && d.dailyBreakdown) || []; }).catch(function () { return []; }).then(function (pts) {
      delete st.pend[k]; (kind === 'cat' ? st.catDays : st.memDays)[id] = pts; if (st.shown) { prepare(); draw(); }
    });
  }
  function ensureDetail() {
    st.acts.forEach(function (a) { if (st.sc[a.id] && st.catDays[a.id] === undefined) fetchDetail('cat', a.id); });
    if (st.cdiv === 'M' && nShown() === 1 && oneShown() && st.shared[oneShown().id] && st.memDays[oneShown().id] === undefined) fetchDetail('mem', oneShown().id);
  }
  function bucketStart(t) { // début du palier de la fréquence choisie (jour, semaine du lundi, période de la grille, année de la grille)
    if (st.scale === 'J') return t;
    if (st.scale === 'S') return t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
    if (st.scale === 'P') return anchor(gridYear(t)) + (periodOf(t) - 1) * 28 * DAY;
    return anchor(gridYear(t));
  }
  function memberOn() { var a = oneShown(); return st.cdiv === 'M' && nShown() === 1 && !!a && !!st.shared[a.id]; } // « Découper par Membres » : une seule activité affichée, et partagée
  function catPart(cd, fn) { return (cd || []).map(function (p) { var sec = 0; (p.categories || []).forEach(function (e) { if (fn(e)) sec += e.seconds || 0; }); return { iso: p.isoDate, sec: sec }; }); }
  function subSeries() { // lignes en plus des activités : pôles et secteurs choisis (Catégories) ou un membre par ligne (Membres) ; temps du pôle = pôle + ses secteurs
    var out = [];
    if (memberOn()) {
      var a0 = oneShown(), md = st.memDays[a0.id] || [], ms2 = {}, ord = [], used = {};
      md.forEach(function (d) { (d.members || []).forEach(function (m) { if (!ms2[m.userId]) { ms2[m.userId] = { id: m.userId, name: m.name, base: m.color, items: [] }; ord.push(ms2[m.userId]); } }); });
      ord.forEach(function (m, i) { var col = m.base || a0.color || ''; if (used[col] && TMT.poleColor) col = TMT.poleColor(m.base || a0.color, i) || col; used[col] = 1; m.col = col; });
      ord.forEach(function (m) { md.forEach(function (d) { var f = (d.members || []).filter(function (x) { return x.userId === m.id; })[0]; m.items.push({ iso: d.isoDate, sec: f ? f.seconds || 0 : 0 }); }); out.push({ key: 'm:' + a0.id + ':' + m.id, act: a0.id, kind: 'mem', name: m.name || '', color: m.col, cov: false, items: m.items }); });
      return out;
    }
    st.acts.forEach(function (a) {
      var s = st.sc[a.id], cd = st.catDays[a.id]; if (!s || !cd) return;
      catsOf(a.id).forEach(function (c, i) {
        var col = (TMT.poleColor && a.color ? TMT.poleColor(a.color, i) : a.color) || '', actOn = !st.off[a.id];
        if (s.p[c.key]) out.push({ key: 'p:' + a.id + ':' + c.key, act: a.id, kind: 'pole', name: c.label, color: col, cov: actOn, items: catPart(cd, function (e) { return e.category === c.key || e.parentKey === c.key; }) });
        (c.secteurs || []).forEach(function (x) { if (s.s[x.key]) out.push({ key: 's:' + a.id + ':' + x.key, act: a.id, kind: 'sec', name: x.label, color: col, cov: actOn || !!s.p[c.key], items: catPart(cd, function (e) { return e.category === x.key; }) }); }); // un secteur n'a jamais de couleur propre : celle de son pôle
      });
    });
    return out;
  }
  function chronoInto(by) { // temps chronométré (heures) par activité (et par pôle, secteur ou membre choisis) et par palier ; un point par palier, zéros compris, de la première saisie à aujourd'hui
    var days = st.chrono || [], acc = {}, mn = Infinity, mx = -Infinity, half = { J: 0, S: 3, P: 14, A: 182 }[st.scale] || 0, skip = memberOn() ? oneShown().id : null;
    function put(key, meta, t, sec) { var A = acc[key] || (acc[key] = { meta: meta, bk: {} }), b = bucketStart(t); A.bk[b] = (A.bk[b] || 0) + sec; }
    days.forEach(function (dd) { var t = ms(dd.isoDate); mn = Math.min(mn, t); mx = Math.max(mx, t); (dd.activities || []).forEach(function (e) { if (e.activityId === skip) return; put(e.activityId, { id: Number(e.activityId), name: e.name, color: e.color, kind: 'act', act: Number(e.activityId), cov: false }, t, e.seconds || 0); }); });
    subSeries().forEach(function (S) { S.items.forEach(function (it) { if (!(it.sec > 0)) return; var t = ms(it.iso); mn = Math.min(mn, t); mx = Math.max(mx, t); put(S.key, { id: S.key, name: S.name, color: S.color, kind: S.kind, act: S.act, cov: S.cov, sub: true }, t, it.sec); }); });
    if (mn === Infinity) return; mx = Math.max(mx, today0());
    var keys = {}; for (var t = mn; t <= mx; t += DAY) keys[bucketStart(t)] = 1;
    var ks = Object.keys(keys).map(Number).sort(function (a, b) { return a - b; });
    Object.keys(acc).forEach(function (id) {
      var A = acc[id], m = A.meta, pr = ks.map(function (b) { return { y: gridYear(b), d: Math.min(0, Math.round(b / DAY) + half - st.today), own: (A.bk[b] || 0) / 3600, id: null }; });
      by[id] = { id: m.id, name: m.name || '', color: m.color, ann: {}, pr: pr, tot: pr.length, kind: m.kind, act: m.act, cov: m.cov, sub: m.sub };
    });
  }
  // ---------- Mesures (20 déc. 2026) : « Dans l'app » (temps, tâches faites, argent de la Comptabilité) + « Mes variables » (relevés datés) ; plusieurs à la fois, unités différentes ramenées à une base 100 au 1er relevé ----------
  var MSUB = { taches: { unit: 'tâches', subs: [['faites', 'Tâches faites', 'Flux', 'taches'], ['creees', 'Tâches créées', 'Flux', 'tachesCreees'], ['attente', 'Tâches en attente', 'Stock', 'tachesAttente']] }, argent: { unit: '$', subs: [['net', 'Capital net', 'Flux', 'argent'], ['revenus', 'Revenus', 'Flux', 'argentRevenus'], ['depenses', 'Dépenses', 'Flux', 'argentDepenses']] } }; // sous-mesures : seulement ce que les données de l'app calculent déjà (cf. server/lib/mesures.js)
  function subOn(k) { var m = st.msub[k] || {}, a = MSUB[k].subs.filter(function (u) { return m[u[0]]; }); return a.length ? a : [MSUB[k].subs[0]]; }
  function mesDefs() { // les mesures cochées : { key, name, unit, nature, pts : [{ t, v }] }
    var out = [], sel = st.msel || {}, dl = st.mes.dansLapp || {};
    function month(o) { return Object.keys(o || {}).sort().map(function (m) { return { t: ms(m + '-01'), v: o[m] }; }); }
    if (sel.temps) { var by = {}; (st.chrono || []).forEach(function (d) { var sec = 0; (d.activities || []).forEach(function (e) { if (isOn(Number(e.activityId))) sec += e.seconds || 0; }); if (sec > 0) by[d.isoDate] = (by[d.isoDate] || 0) + sec / 3600; }); out.push({ key: 'temps', name: tr('Temps'), unit: 'h', nature: 'Flux', pts: Object.keys(by).sort().map(function (k) { return { t: ms(k), v: by[k] }; }) }); }
    ['taches', 'argent'].forEach(function (k) { if (!sel[k]) return; subOn(k).forEach(function (u) { out.push({ key: k + ':' + u[0], name: tr(u[1]), unit: MSUB[k].unit, nature: u[2], pts: month(dl[u[3]]) }); }); });
    (st.mes.variables || []).forEach(function (v) { if (sel['v' + v.id]) out.push({ key: 'v' + v.id, name: v.nom, unit: v.unite || '', nature: v.nature, pts: (v.releves || []).map(function (r) { return { t: ms(r.date), v: r.valeur }; }) }); });
    return out;
  }
  function mesComp() { var k = Object.keys(st.msel || {}).filter(function (x) { return st.msel[x]; }); return k.length > 0 && !(k.length === 1 && k[0] === 'temps'); } /* une autre mesure que le temps est cochée : tracé comparatif */
  function mesSame(defs) { return defs.every(function (d) { return d.unit === defs[0].unit; }); }
  function mesuresInto(by) {
    var defs = mesDefs(), same = mesSame(defs), half = { J: 0, S: 3, P: 14, A: 182 }[st.scale] || 0;
    defs.forEach(function (D, i) {
      var pts = D.pts.filter(function (p) { return p.t <= today0(); }).sort(function (a, b) { return a.t - b.t; }); if (!pts.length) return; /* un relevé daté après aujourd'hui n'est pas une donnée enregistrée */
      var base = 0; if (!same) for (var q = 0; q < pts.length; q++) if (pts[q].v) { base = pts[q].v; break; }
      var bk = {}; pts.forEach(function (p) { var b = bucketStart(p.t), v = same ? p.v : (base ? 100 * p.v / base : 0), A = bk[b] || (bk[b] = { n: 0, s: 0, last: 0 }); A.n += 1; A.s += v; A.last = v; });
      var ks = Object.keys(bk).map(Number).sort(function (x, y) { return x - y; }), keys = [], last = null; /* un point par palier de la première valeur à aujourd'hui : flux = 0 sans relevé ; stock et taux = dernière valeur reportée */
      var seen = {}; for (var t = ks[0]; t <= Math.max(ks[ks.length - 1], today0()); t += DAY) { var kb = bucketStart(t); if (!seen[kb]) { seen[kb] = 1; keys.push(kb); } }
      var pr = keys.map(function (b) { var A = bk[b], v; if (A) { v = D.nature === 'Flux' ? A.s : D.nature === 'Taux' ? A.s / A.n : A.last; last = v; } else v = D.nature === 'Flux' ? 0 : (last == null ? 0 : last); return { y: gridYear(b), d: Math.min(0, Math.round(b / DAY) + half - st.today), own: v, id: null }; }); /* donnée enregistrée : jamais après aujourd'hui (le centre du palier en cours est ramené à aujourd'hui) */
      by['m:' + D.key] = { id: 'm:' + D.key, name: D.name, color: MCOL[i % MCOL.length], ann: {}, pr: pr, tot: pr.length, kind: 'mes', act: null, cov: false };
    });
  }
  function mesLegend() { /* légende des mesures cochées (et la mention de la base 100 quand les unités diffèrent) */
    if (!legEl) return; legEl.textContent = ''; var on = st.param === 'mesures'; legEl.classList.toggle('hidden', !on); if (!on) return;
    var defs = mesDefs(); defs.forEach(function (D, i) { var s = el('span', 'otLg'), d = el('i'); d.style.background = MCOL[i % MCOL.length]; s.appendChild(d); s.appendChild(document.createTextNode(D.name + (D.unit && mesSame(defs) ? ' (' + D.unit + ')' : ''))); legEl.appendChild(s); });
    if (defs.length > 1 && !mesSame(defs)) legEl.appendChild(el('span', 'otLg', tr('Unités différentes : courbes ramenées à une base 100 (1er relevé)')));
  }
  function mesApply() { /* Chrono seul = le tracé de toujours ; sinon le tracé comparatif des mesures cochées */
    var k = Object.keys(st.msel || {}).filter(function (x) { return st.msel[x]; }); if (!k.length) st.msel.temps = true;
    var comp = mesComp(); st.params = [CHRONO, MESURES];
    if (comp) st.cstyle = 'L'; st.param = comp ? 'mesures' : 'chrono'; st.vparam = st.param; st.pi = comp ? 1 : 0; st.cmp = comp; st.selBar = null; st.cross = null;
    renderSeg(); renderPill(); mesLegend(); st.ptw = 1; prepare(); draw(); kick();
  }
  function fetchMes() { return TMT.api('GET', '/api/mesures').then(function (d) { if (d && d.variables) { st.mes = d; if (st.shown) { mesApply(); if (st.sheet === 'par') parSheet(); } } }).catch(function () { /* repli : aucune variable */ }); }
  function mesToggle(key) { st.msel[key] = !st.msel[key]; if (!st.msel[key]) delete st.msub[key]; mesApply(); parSheet(); }
  function mesRow(key, name, meta, openFn) { /* ligne : case à cocher + nom + (flèche vers le détail pour une variable) */
    var on = !!st.msel[key], r = el('div', 'otMesRow cmpSepRow'), cb = el('button', 'otRowApply'), box = el('span', 'otCb' + (on ? ' on' : ''), on ? '✓' : ''), tx = el('button', 'otMesTxt');
    cb.type = 'button'; cb.style.width = 'auto'; cb.setAttribute('role', 'checkbox'); cb.setAttribute('aria-checked', on ? 'true' : 'false'); cb.setAttribute('aria-label', name); cb.appendChild(box); cb.addEventListener('click', function () { mesToggle(key); });
    tx.type = 'button'; tx.appendChild(el('span', 'otMesName', name)); tx.appendChild(el('span', 'otMesMeta', meta)); r.appendChild(cb); r.appendChild(tx);
    if (openFn) { tx.addEventListener('click', openFn); r.appendChild(el('span', 'cmpChev')); } else { tx.style.cursor = 'default'; tx.addEventListener('click', function () { mesToggle(key); }); }
    return r;
  }
  function mesTiles() { /* tuiles des volets (otTiles vol : icône + nom) : Temps, Tâches, Capital ; une tuile choisie montre dessous ses sous-mesures (otTiles, 3,5 par ligne, comme les activités) */
    var q = norm(st.vq).trim(), box = el('div', 'otTiles vol'), out = [box], MODS = [['temps', 'Temps', '.tabBtn[data-tab="chrono"] svg'], ['taches', 'Tâches', '.tabBtn[data-tab="tasks"] svg'], ['argent', 'Capital', '.cmpDrawerMod[data-screen="capital"] svg']];
    MODS.forEach(function (m) {
      if (q && norm(tr(m[1])).indexOf(q) < 0) return;
      var on = !!st.msel[m[0]], b = el('button', 'otTile vol' + (on ? ' on' : '')), src = document.querySelector ? document.querySelector(m[2]) : null;
      b.type = 'button'; b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.setAttribute('aria-label', tr(m[1]));
      if (src && src.cloneNode) { var ic = src.cloneNode(true); ic.setAttribute('class', 'otVolIcon'); ic.setAttribute('aria-hidden', 'true'); b.appendChild(ic); }
      b.appendChild(el('span', 'otTileName', tr(m[1]))); b.addEventListener('click', function () { mesToggle(m[0]); }); box.appendChild(b);
    });
    var one = oneShown(), subs = [];
    if (st.msel.temps && !mesComp()) { var o = [['C', 'Par catégorie']]; if (nShown() === 1 && one && st.shared[one.id]) o.push(['M', 'Par membre']); subs.push(['Temps', o.map(function (c) { return { id: 't' + c[0], name: tr(c[1]), color: MCOL[0], on: (memberOn() ? 'M' : 'C') === c[0], click: function () { st.cdiv = c[0]; st.selBar = null; st.cross = null; prepare(); parSheet(); draw(); } }; })]); }
    ['taches', 'argent'].forEach(function (k) {
      if (!st.msel[k]) return; var cur = subOn(k).map(function (u) { return u[0]; }), defs = mesDefs();
      subs.push([k === 'taches' ? 'Tâches' : 'Capital', MSUB[k].subs.map(function (u) { var i = defs.map(function (d) { return d.key; }).indexOf(k + ':' + u[0]); return { id: k + u[0], name: tr(u[1]), color: MCOL[(i < 0 ? 0 : i) % MCOL.length], on: cur.indexOf(u[0]) >= 0, click: function () { var m = st.msub[k] = {}; cur.forEach(function (x) { m[x] = true; }); if (m[u[0]]) { if (cur.length > 1) delete m[u[0]]; } else m[u[0]] = true; mesApply(); parSheet(); } }; })]);
    });
    subs.forEach(function (g) { var row = el('div', 'otTiles'); g[1].forEach(function (t) { row.appendChild(tileEl({ id: t.id, mid: 'mes' + t.id, name: t.name, color: t.color }, t.on, false, t.click)); }); out.push(el('div', 'otLabel otSubLabel', tr(g[0])), row); window.requestAnimationFrame(function () { fitTiles(row); }); });
    return out;
  }
  function mesSeg(opts, cur, set) { var s = el('div', 'cmpSeg'); opts.forEach(function (o) { var b = el('button', o === cur ? 'on' : '', tr(o)); b.type = 'button'; b.setAttribute('aria-pressed', o === cur ? 'true' : 'false'); b.addEventListener('click', function () { set(o); [].forEach.call(s.children, function (k, i) { k.className = opts[i] === o ? 'on' : ''; k.setAttribute('aria-pressed', opts[i] === o ? 'true' : 'false'); }); }); s.appendChild(b); }); return s; }
  function mesField(lab, val, ph, set) { var f = el('label', 'otMesField'), i = el('input'); i.type = 'text'; i.value = val || ''; i.placeholder = ph || ''; i.addEventListener('input', function () { set(i.value); }); f.appendChild(el('span', 'otLabel', lab)); f.appendChild(i); return f; }
  function buildLanes(withDraft) {
    var vm = (st.vparam && st.valeurs[st.vparam]) || {}, dr = withDraft && st.vparam ? (st.draft[st.vparam] || {}) : {}, by = {};
    if (st.model) modelInto(by); else if (st.param === 'chrono') chronoInto(by); else if (st.param === 'mesures') mesuresInto(by); else st.items.forEach(function (o) {
      var a = o.activity; if (!a || a.id == null || !inScope(o)) return;
      var L = by[a.id] || (by[a.id] = { id: a.id, name: a.name || '', color: a.color, ann: {}, pr: [], tot: 0 }), t = when(o), y = gridYear(t), v = dr[o.id] != null ? dr[o.id] : (vm[o.id] != null ? vm[o.id] : null);
      L.tot += 1;
      if (o.timeLevel === 'annee' || o.timeLevel === 'pluriannuel') { // un seul objectif annuel par année : le pluriannuel s'affiche comme un annuel
        var n = L.ann[y] || (L.ann[y] = { y: y, d: offOf(anchor(y + 1)) - 1, v: null, n: 0, id: o.id });
        if (v != null) n.v = (n.v || 0) + v;
      } else L.pr.push({ y: y, d: offOf(anchor(y)) + (periodOf(t) - 1) * 28 + 14, own: v, id: o.id });
    });
    var ls2 = Object.keys(by).map(function (k) { // clés entières d'abord (activités, par id croissant), puis les lignes de pôle, secteur ou membre dans l'ordre de création
      var L = by[k], an = Object.keys(L.ann).map(function (y) { return L.ann[y]; }).sort(function (a, b) { return a.d - b.d; });
      an.forEach(function (a) { a.n = L.pr.filter(function (p) { return p.y === a.y; }).length; });
      var pts = an.filter(function (a) { return a.v != null; }).map(function (a) { return { m: a.d, v: a.v }; });
      if (!pts.length) pts = L.pr.filter(function (p) { return p.own != null; }).map(function (p) { return { m: p.d, v: p.own }; }).sort(function (a, b) { return a.m - b.m; });
      var hasV = pts.length > 0, lo = 1e9, hi = -1e9; // plage où la courbe suit les valeurs PROPRES de cette activité : de sa première à sa dernière valeur réelle (annuelle ou périodique)
      an.forEach(function (a) { if (a.v != null) { lo = Math.min(lo, a.d); hi = Math.max(hi, a.d); } });
      L.pr.forEach(function (p) { if (p.own != null) { lo = Math.min(lo, p.d); hi = Math.max(hi, p.d); } });
      an.forEach(function (a) { if (a.v == null) a.v = interp(pts, a.d); });
      L.pr.forEach(function (p) { p.b = interp(pts, p.d); if (p.own == null) p.own = p.b; });
      L.pr.sort(function (a, b) { return a.d - b.d; });
      return { id: L.id, name: L.name, color: L.color, an: an, pr: L.pr, tot: L.tot, hasV: hasV, lo: lo, hi: hi, kind: L.kind, act: L.act, cov: L.cov, sub: L.sub, rvId: L.rvId, fn: L.fn, dash: L.dash, w: L.w, op: L.op, lab: L.lab };
    });
    // Échelle verticale stable (indépendante du zoom et du défilement) : la plus grande valeur propre d'une courbe AFFICHÉE (les activités masquées ne comptent pas).
    var mx = 0, shown = ls2.filter(function (L) { return isOn(L.id); });
    if (st.cmp) shown.forEach(function (L) { L.an.forEach(function (a) { mx = Math.max(mx, a.v); }); L.pr.forEach(function (p) { mx = Math.max(mx, p.own); }); });
    else { // cumulatif : le haut de la pile = somme des valeurs de toutes les activités affichées, à chaque date où une valeur existe
      var ds = {}; shown.forEach(function (L) { L.an.forEach(function (a) { ds[a.d] = 1; }); L.pr.forEach(function (p) { ds[p.d] = 1; }); });
      Object.keys(ds).forEach(function (d) { var tot = 0; shown.forEach(function (L) { var pp = L.an.map(function (a) { return { m: a.d, v: a.v }; }).concat(L.pr.map(function (p) { return { m: p.d, v: p.own }; })).sort(function (a, b) { return a.m - b.m; }); tot += interp(pp, +d); }); mx = Math.max(mx, tot); });
    }
    return { lanes: ls2, mx: mx };
  }

  // ---------- Vue : fenêtre (bord droit st.tr, largeur exp(st.ls) jours) ----------
  var SCALES = [['J', 'Jour', 14, 7, 18], ['S', 'Semaine', 77, 28, 112], ['P', 'Période', 168, 56, 364], ['A', 'Année', 1460, 730, 3650]]; // fréquence : [clé, nom, largeur par défaut, minimum, maximum] de la fenêtre en jours ; l'axe des dates montre l'unité de la fréquence (jours, semaines, périodes, années), le zoom reste dans la plage où elle se lit
  function scaleSpan() { for (var i = 0; i < SCALES.length; i++) if (SCALES[i][0] === st.scale) return SCALES[i][2]; return SPAN0; }
  function applyView(now) { st.tls = Math.log(scaleSpan()); st.ttr = 0; if (now) { st.ls = st.tls; st.tr = 0; st.ttr = null; } } // ouverture et changement d'échelle : Analyse, aujourd'hui au bord droit ; la fenêtre glisse vers sa cible (loop)
  var FUT = .35; // distance de la Prévision, en part de la fenêtre : glisser au-delà d'aujourd'hui la révèle (Analyse en 0, Prévision à FUT)
  function limits() {
    var lo = 30, hi = 4600; lanes.forEach(function (L) { L.an.concat(L.pr).forEach(function (p) { hi = Math.max(hi, p.d + 400); }); });
    return [lo, hi]; // le futur s'atteint en glissant ; la limite gauche est la plus ancienne donnée (clampTr)
  }
  function schedule() { if (raf) return; raf = window.requestAnimationFrame(function () { raf = 0; draw(); }); }

  function curve(p, m) { // courbe cubique monotone (lisse, sans dépassement) passant par tous les points
    var q = [p[0]], i; for (i = 1; i < p.length; i++) if (p[i].x - q[q.length - 1].x > .5) q.push(p[i]); p = q; var n = p.length;
    if (n < 2) return m + p[0].x + ' ' + p[0].y;
    var dx = [], sl = [], t = []; for (i = 0; i < n - 1; i++) { dx[i] = p[i + 1].x - p[i].x; sl[i] = (p[i + 1].y - p[i].y) / dx[i]; }
    t[0] = sl[0]; t[n - 1] = sl[n - 2]; for (i = 1; i < n - 1; i++) t[i] = sl[i - 1] * sl[i] <= 0 ? 0 : (sl[i - 1] + sl[i]) / 2;
    for (i = 0; i < n - 1; i++) { if (sl[i] === 0) { t[i] = t[i + 1] = 0; } else { var a = t[i] / sl[i], b = t[i + 1] / sl[i], s = a * a + b * b; if (s > 9) { var tau = 3 / Math.sqrt(s); t[i] = tau * a * sl[i]; t[i + 1] = tau * b * sl[i]; } } }
    var d = m + p[0].x + ' ' + p[0].y; for (i = 0; i < n - 1; i++) d += 'C' + (p[i].x + dx[i] / 3) + ' ' + (p[i].y + t[i] * dx[i] / 3) + ' ' + (p[i + 1].x - dx[i] / 3) + ' ' + (p[i + 1].y - t[i + 1] * dx[i] / 3) + ' ' + p[i + 1].x + ' ' + p[i + 1].y;
    return d;
  }
  function clampTr() { var lim = limits(), lo = st.inst; if (isCH()) lanes.forEach(function (L) { L.pr.concat(L.an).forEach(function (p) { if (p.d < lo) lo = p.d; }); }); st.tr = Math.min(lim[1], Math.max(Math.min(lo + .97 * Math.exp(st.ls), 0), st.tr)); } // limite gauche : la date d'installation, ou la 1re donnée du Chrono si elle est plus ancienne (on remonte jusqu'à elle) // limite gauche : la date d'installation (moins 3 % de la fenêtre)

  // Mise à jour EN PLACE : la nouvelle image est comparée à celle déjà affichée et seuls les attributs qui changent sont réécrits (la structure ne change presque jamais d'une image à l'autre) :
  // reconstruire les ~450 éléments du tracé à chaque image coûtait presque tout le temps de dessin sur téléphone.
  function same(a, b) {
    if (a.nodeName !== b.nodeName) return false;
    if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return true; }
    if (a.nodeType !== 1) return true;
    var i, n, at = b.attributes;
    for (i = 0; i < at.length; i++) { n = at[i]; if (a.getAttribute(n.name) !== n.value) a.setAttribute(n.name, n.value); }
    for (i = a.attributes.length - 1; i >= 0; i--) if (!b.hasAttribute(a.attributes[i].name)) a.removeAttribute(a.attributes[i].name);
    var ca = a.childNodes, cb = b.childNodes;
    var m = Math.min(ca.length, cb.length);
    for (i = 0; i < m; i++) if (!same(ca[i], cb[i])) a.replaceChild(document.importNode(cb[i], true), ca[i]);
    while (a.childNodes.length > cb.length) a.removeChild(a.lastChild);
    for (i = m; i < cb.length; i++) a.appendChild(document.importNode(cb[i], true));
    return true;
  }
  function patch(hostEl, root) { var cur = hostEl.firstElementChild; if (cur && same(cur, root)) return; hostEl.replaceChildren(document.importNode(root, true)); }
  // ---------- Mon temps (19 déc. 2026) : fréquence Jour = une barre flottante par session du Chrono, posée à l'heure où elle a eu lieu, sur 24 h fixes (minuit en bas) ; une session qui chevauche minuit est coupée en deux ; les secteurs ne s'affichent jamais (la couleur est celle du pôle) ----------
  // pas = [clé, libellé, valeur, repère d'étiquette] : en Jour, la valeur est le pas des graduations (en heures, axe 0→24 h) ; ailleurs, la valeur est la longueur d'UNE unité (en jours) et l'axe va de 0 au nombre d'unités du cadre (semaine 0→7, 0→14, 0→84 ; période 0→4, 0→28, 0→56 ; année 0→13, 0→52, 0→364)
  // UN SEUL affichage des libellés de fréquence et d'intervalle (R29) : « 1J », « 30M », et la demi-unité « 1/2J » en vraie fraction (1 petit en haut à gauche, barre oblique, 2 petit en bas à droite, puis la lettre).
  function freqLab(node, txt) {
    node.textContent = ''; var m = /^1\/2(.*)$/.exec(txt);
    if (m) { var fr = el('span', 'otFrac'); fr.appendChild(el('sup', null, '1')); fr.appendChild(document.createTextNode('\u2044')); fr.appendChild(el('sub', null, '2')); var w = el('span', 'otFreqTxt'); w.appendChild(fr); w.appendChild(document.createTextNode(m[1])); node.appendChild(w); } else node.textContent = txt;
    return node;
  }
  // Plafond du dézoom vertical en Chrono (heures) : le nombre d'heures RÉEL d'une case de la fréquence — jour 24 h, semaine 168 h, période 672 h, année 8 760 h (8 784 si bissextile, selon l'année affichée) ; le plancher est 0, le zoom max ne change pas.
  function hoursCap() { var h = { J: 24, S: 168, P: 672 }[st.scale]; if (h) return h; var y = new Date((st.today + Math.round(st.tr || 0)) * DAY).getUTCFullYear(); return (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 8784 : 8760; }
  function ysMax() { return st.model ? YS_MAX_MOD : YS_MAX; }
  function ysMin() { if (st.model) return YS_MIN_MOD; return st.param === 'chrono' && geoV > 0 ? Math.min(1, geoV / hoursCap()) : YS_MIN; }
  function isCH() { return !!st.model || st.param === 'chrono' || st.param === 'mesures'; } /* tracé dédié des courbes datées (Chrono, ou Mesures cochées) */

  // ---------- Chrono : tracé dédié (lignes par activité + total blanc, ou barres empilées) ----------
  var chBars = [], chLines = [], chTip = null, tipEl = null, tipKey = '', CHHALF = { J: 0, S: 3, P: 14, A: 182 }, CHSPAN = { J: 1, S: 7, P: 28, A: 364 };
  function chRows(c, ext) { // un enregistrement par palier : heures de chaque activité affichée (0 = pas de valeur) et total
    var ds = {};
    c.L2.forEach(function (Lk, i) { Lk.L.pr.forEach(function (p) { var r = ds[p.d] || (ds[p.d] = { d: p.d, v: [], t: 0 }); if (p.own > 0 || (st.model && p.own < 0)) { r.v[i] = p.own; if (st.model) r.t = Math.max(r.t, p.own); else if (!Lk.L.cov) r.t += p.own; } }); }); // le total ne compte pas deux fois : une ligne couverte par une autre (pôle sous son activité, secteur sous son pôle) n'y entre pas
    var rows = Object.keys(ds).map(function (k) { return ds[k]; }).sort(function (a, b) { return a.d - b.d; });
    rows.forEach(function (r) { r.x = c.pos(r.d); });
    var ok = function (r) { return r.x > -60 && r.x < c.W + 60; };
    if (!ext) return rows.filter(ok);
    var a = -1, b = -1; rows.forEach(function (r, i) { if (ok(r)) { if (a < 0) a = i; b = i; } });
    if (a < 0) { var k = 0; while (k < rows.length && rows[k].x <= -60) k++; return k > 0 && k < rows.length ? rows.slice(k - 1, k + 1) : []; } // aucune ligne dans la fenêtre : les deux paliers qui l'encadrent
    return rows.slice(Math.max(0, a - 1), b + 2); // + le palier voisin de chaque côté : les segments gardent leur vraie pente jusqu'au bord, jamais à plat
  }
  function fmtA(v) { var r = Math.round(v * 100) / 100; return Math.abs(r - Math.round(r)) < 1e-6 ? fmt(r) : String(r).replace('.', ','); } // étiquette d'axe : décimales gardées (1,5 et non 2)
  function fmtY(v, u) { // étiquette de l'axe des ordonnées : jamais la fréquence (donnée par l'axe du bas) ; milliers « k », millions « M », milliards « G » (1 décimale utile au plus) ; heures et petites valeurs inchangées
    var a = Math.abs(v), q = a >= 1e9 ? [1e9, 'G'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'k'] : null, un = String(u || '').replace(/\s*\/\s*.*$/, '');
    if (!q) return fmtA(v) + (un ? ' ' + esc(un) : '');
    var r = Math.round(v / q[0] * 10) / 10; return String(r).replace('.', ',') + ' ' + q[1] + esc(un);
  }
  function hh(v) { if (st.model) return Math.abs(v) >= 100 ? Math.round(v).toLocaleString('fr-CA') : fmtA(v); return (Math.round(v * 10) / 10 + '').replace('.', ',') + (st.param === 'mesures' ? '' : ' h'); }
  function numPer(t) { // une SEMAINE ou une PÉRIODE se dit par son NUMÉRO dans l'année, jamais par une date : « 12 (2027) » ; t = jour en ms (UTC)
    var d = new Date(t);
    if (st.scale === 'S') { var q = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())), n = (q.getUTCDay() + 6) % 7; q.setUTCDate(q.getUTCDate() - n + 3); var w1 = new Date(Date.UTC(q.getUTCFullYear(), 0, 4)); return (1 + Math.round(((q - w1) / DAY - 3 + ((w1.getUTCDay() + 6) % 7)) / 7)) + ' (' + d.getUTCFullYear() + ')'; }
    var y = d.getUTCFullYear(), a = anchor(y); if (t < a) { y--; a = anchor(y); } return Math.min(13, 1 + Math.floor((t - a) / (28 * DAY))) + ' (' + y + ')';
  }
  function chLabel(d) { var lg = 'fr'; try { lg = document.documentElement.lang || 'fr'; } catch (e) { /* repli */ } var t = (st.today + d - (CHHALF[st.scale] || 0)) * DAY, f = new Date(t).toLocaleDateString(lg, { weekday: st.scale === 'J' ? 'short' : undefined, day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); if (st.model && (st.scale === 'S' || st.scale === 'P')) return (st.scale === 'S' ? tr('Semaine') : tr('Période')) + ' ' + numPer(t); /* modèles : numéro, jamais une date */ return st.scale === 'A' ? String(new Date(t).getUTCFullYear()) : (st.scale === 'S' ? tr('Semaine du') + ' ' : st.scale === 'P' ? tr('Période du') + ' ' : '') + f; }
  function yAt(pp, x) { for (var i = 1; i < pp.length; i++) if (pp[i][0] >= x) { var p = pp[i - 1], q = pp[i], t = q[0] === p[0] ? 1 : (x - p[0]) / (q[0] - p[0]); return p[1] + t * (q[1] - p[1]); } return pp.length ? pp[pp.length - 1][1] : null; }
  function chronoPaint(c) {
    var rows = chRows(c), lrows = chRows(c, true), out = '', i; chBars = []; chLines = [];
    if (st.cstyle === 'B') {
      var bw = Math.max(2, Math.min(44, (CHSPAN[st.scale] || 7) * c.pxD * .62));
      if (st.model) { var nm = c.L2.length || 1, b1 = bw / nm; rows.forEach(function (r) { if (r.t <= 0) return; chBars.push({ d: r.d, x: r.x, w: bw, top: c.yS(r.t), bot: c.yS(0) }); c.L2.forEach(function (Lk, k) { var v = r.v[k]; if (!v) return; var y1 = c.yS(v), y2 = c.yS(0); out += '<rect x="' + (r.x - bw / 2 + k * b1) + '" y="' + y1 + '" width="' + Math.max(1, b1 - .6) + '" height="' + Math.max(.5, y2 - y1) + '" rx="1.5" style="fill:' + esc(Lk.L.color || '') + '" opacity="' + (st.selBar != null && st.selBar !== r.d ? .35 : 1) + '"/>'; }); }); return out; } // un modèle : une barre par scénario côte à côte (les scénarios ne s'additionnent pas)
      rows.forEach(function (r) {
        if (r.t <= 0) return; var acc = 0; chBars.push({ d: r.d, x: r.x, w: bw, top: c.yS(r.t), bot: c.yS(0) });
        c.L2.forEach(function (Lk, k) { var v = r.v[k]; if (!v || Lk.L.cov) return; var y1 = c.yS(acc + v), y2 = c.yS(acc); out += '<rect x="' + (r.x - bw / 2) + '" y="' + y1 + '" width="' + bw + '" height="' + Math.max(.5, y2 - y1 - 1) + '" rx="2" style="fill:' + esc(Lk.L.color || '') + '" opacity="' + (st.selBar != null && st.selBar !== r.d ? .35 : 1) + '"/>'; acc += v; });
      });
      return out;
    }
    legHide(); legData = st.model && modAx() && revAny() ? legItems(c) : null;
    var tEnd = Math.min(c.pos(0), c.xR), tToday = c.pos(0), lbls = []; // les lignes vont toujours jusqu'à la ligne d'aujourd'hui (à 0 h elles restent à plat), jamais un vide avant les pointillés
    c.L2.forEach(function (Lk, k) { // une ligne par activité ; à 0 h elle descend à 0 et reste plate
      if (lrows.length < 2) return;
      var lastAll = lrows[lrows.length - 1]; chLines.push({ id: Lk.L.rvId || Lk.L.id, p: lrows.map(function (r) { return [r.x, c.yS(r.v[k] || 0)]; }), r: lrows.map(function (r) { return [r.d, r.v[k] || 0]; }), fn: !!Lk.L.fn }); // toute courbe datée peut recevoir la croix (collage) ; r : valeurs par jour pour les courbes sans formule
      var cls = 'otLn' + (Lk.L.kind === 'pole' ? ' otLnPole' : Lk.L.kind === 'sec' ? ' otLnSec' : ''), pp = lrows.map(function (r) { return [r.x, c.yS(r.v[k] || 0)]; }), stl = 'stroke:' + esc(Lk.L.color || '') + revStyle(Lk.L);
      if (lastAll.x < c.xR && tEnd > lastAll.x) pp.push([tEnd, c.yS(lastAll.v[k] || 0)]); // activité : trait normal ; pôle : un peu plus fin, sa nuance ; secteur : pointillé du secteur de la Feuille de route, couleur de son pôle
      // plus de nom écrit sur les courbes : la légende repliable (flèche en bas à droite) les remplace
      var pl = function (a) { return a.length > 1 ? '<polyline class="' + cls + '" points="' + a.map(function (q) { return q[0] + ',' + q[1]; }).join(' ') + '" fill="none" style="' + stl + '" stroke-linejoin="round" stroke-linecap="round"/>' : ''; };
      out += pl(pp);
    });
    lbls.sort(function (u, v) { return v.y - u.y; }); lbls.forEach(function (u, k) { if (k && u.y > lbls[k - 1].y - 13) u.y = lbls[k - 1].y - 13; out += '<text x="' + (tToday - 6) + '" y="' + (u.y - 7) + '" text-anchor="end" dominant-baseline="central" font-size="11" style="fill:' + esc(u.col) + '">' + esc(u.txt) + '</text>'; }); // noms décalés à la verticale s'ils se chevauchent
    var gap = 1e9; for (var q = 1; q < rows.length; q++) gap = Math.min(gap, rows[q].x - rows[q - 1].x);
    var da = rows.length < 2 ? 1 : cl((gap - 6) / 6, 0, 1); // un point par pas de la fréquence (jour, semaine, période, année) ; trop serrés, ils s'estompent puis disparaissent, comme les étiquettes (jamais de chevauchement)
    if (da > 0 && !st.model) c.L2.forEach(function (Lk, k) { rows.forEach(function (r) { if (r.x < c.pL || r.x > c.xR) return; out += '<circle class="otDot" cx="' + r.x + '" cy="' + c.yS(r.v[k] || 0) + '" r="4" style="fill:' + esc(Lk.L.color || '') + '" opacity="' + da + '"/>'; }); });
    legSync();
    return out;
  }
  // LÉGENDE REPLIABLE (Lignes, modèles de revenus) : une flèche sans cadre sous le tracé, à droite ; elle ouvre un panneau flottant par-dessus le tracé (une ligne par modèle, ou par source pour un seul modèle) ; un toucher n'importe où la referme sans rien déclencher d'autre
  var legData = null, legOpen = false, legBtn = null, legPanel = null, legBound = false;
  function legItems(c) {
    var td = st.today, d = st.cross && st.cross.mod && st.cross.d != null ? st.cross.d : Math.max(0, Math.round(st.tr || 0)), un = revUnit(), out = [], L = revL();
    if (L.length > 1) L.forEach(function (m, mi) { var r = m.donnees.revenu, lid = 'rm' + mi + '_' + (m.id || 'n'), col = '', w = 0, v = RVU.total(r, r.scenarios[0], td + d, td, true) * rvF(); c.L2.forEach(function (Lk) { if (Lk.L.rvId === lid) { col = Lk.L.color || ''; w = Lk.L.w || 0; } }); out.push({ nom: m.nom || tr('Modèle'), kind: 'activite', col: col, v: v, un: un, w: w }); });
    else if (L.length) { var m0 = L[0], r0 = m0.donnees.revenu, sc = revM() ? revSc() : r0.scenarios[0]; sc.sources.forEach(function (x) { out.push({ nom: x.nom || revActNom(x), kind: revKind(x), col: revCol(x), v: RVU.valeur(r0, x, td + d, td) * rvF(), un: un }); }); }
    return out;
  }
  function legHide() { if (legBtn) legBtn.classList.add('hidden'); if (legPanel) legPanel.classList.add('hidden'); }
  function legClose() {
    if (!legOpen) return; legOpen = false; if (legPanel) legPanel.classList.add('hidden'); if (legBtn) legBtn.firstChild.classList.remove('open');
    document.removeEventListener('pointerdown', legDown, true);
    var sw = function (e) { e.stopPropagation(); e.preventDefault(); document.removeEventListener('click', sw, true); }; document.addEventListener('click', sw, true); window.setTimeout(function () { document.removeEventListener('click', sw, true); }, 500); // le toucher qui ferme ne déclenche rien d'autre (ni son clic)
  }
  function legDown(e) { e.stopPropagation(); legClose(); }
  function legOpenNow() { if (legOpen) return; legOpen = true; document.addEventListener('pointerdown', legDown, true); schedule(); }
  function legSync() {
    if (!plot) return; if (!legData || !legData.length) { legHide(); if (legOpen) legClose(); return; }
    if (!legBtn) { legBtn = el('button', 'otLegBtn'); legBtn.type = 'button'; legBtn.setAttribute('aria-label', tr('Légende')); legBtn.appendChild(TMT.ui.chev(false)); legBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); }); legBtn.addEventListener('click', function () { if (legOpen) legClose(); else legOpenNow(); }); plot.appendChild(legBtn); legPanel = el('div', 'otLegPanel hidden'); legPanel.setAttribute('role', 'list'); plot.appendChild(legPanel); }
    legBtn.classList.remove('hidden'); legBtn.style.top = Math.round(geo.Lc) + 'px'; try { var nb = bibNEl && bibNEl.offsetParent ? bibNEl : document.getElementById('tabbarAi'); if (nb) { var rN = nb.getBoundingClientRect(), rP = plot.getBoundingClientRect(); legBtn.style.right = 'auto'; legBtn.style.left = Math.round(rN.left + rN.width / 2 - rP.left - 22) + 'px'; var rc = legBtn.firstChild.getBoundingClientRect(); if (rc.width) legBtn.style.left = (parseFloat(legBtn.style.left) + Math.round(rN.left + rN.width / 2 - (rc.left + rc.width / 2)) + 4) + 'px'; } } catch (e) { /* repli : coin droit */ } // la flèche est centrée sur le N, juste au-dessus ; aucune valeur dans la légende (les valeurs vivent sur l'axe des ordonnées) legBtn.firstChild.classList.toggle('open', legOpen);
    if (!legOpen) { legPanel.classList.add('hidden'); return; }
    legPanel.textContent = ''; legData.forEach(function (it) { var row = el('div', 'otLegRow'); row.setAttribute('role', 'listitem'); row.appendChild(TMT.ui.pastille(it.kind, it.col)); row.appendChild(el('span', 'otLegNm', it.nom)); if (it.w && Math.abs(it.w - 2.4) > .05) { var lw = el('span', 'otLegW'); lw.style.height = it.w + 'px'; lw.style.background = it.col || 'var(--text)'; row.appendChild(lw); } legPanel.appendChild(row); });
    legPanel.classList.remove('hidden'); legPanel.style.bottom = Math.max(8, Math.round((plot.clientHeight || 0) - geo.Lc + 4)) + 'px';
  }
  var crBar = null, crKey = '';
  function crField(lab, val, set, fin, unit) { // champ du repère : la valeur se change ici, à cette période seulement
    var f = el('label', 'otCrF'), i = el('input'); i.type = 'text'; i.inputMode = 'decimal'; i.value = String(val).replace('.', ','); i.setAttribute('aria-label', lab);
    i.addEventListener('input', function () { var v = parseFloat(i.value.replace(/\s/g, '').replace(',', '.')); if (isFinite(v)) set(v); }); i.addEventListener('change', fin);
    f.appendChild(el('span', null, lab)); f.appendChild(i); if (unit) f.appendChild(el('span', 'otCrU', unit)); return f;
  }
  var tgBtn = null, TGC = 'color-mix(in srgb, var(--purple) 50%, var(--text-light))'; // ligne de cible : violet GRISÉ (violet de l'app mêlé de gris sable), fine
  function placeTg() { // ✕ rouge officielle cerclée (R32) à gauche de la cible choisie
    if (!tgBtn || !plot) return; var h = null; (st.tgHits || []).forEach(function (q) { if (q.id === st.tgSel) h = q; });
    if (!h || !tgOn() || st.cstyle === 'B') { tgBtn.classList.add('hidden'); return; }
    tgBtn.classList.remove('hidden'); tgBtn.style.left = Math.round((geo.xR || 0) - 19) + 'px'; tgBtn.style.top = Math.round(h.y - 6) + 'px'; // la ✕ rouge prend la place exacte du « + » (à côté de l'étiquette de valeur, sur l'axe des ordonnées)
  }
  function placeCross() { // l'édition de la valeur : s'ouvre en touchant la petite cellule blanche de la croix ; période et valeur sont lues dans la croix elle-même (date à l'axe, valeur en haut et sur l'axe Y)
    revBtn(); placeTg(); if (!crBar) return;
    var p = st.crossPt, on = !!(st.crEdit && p && st.cross && st.cross.mod && st.model && st.cstyle !== 'B' && isCH() && revM());
    if (!on) { crBar.classList.add('hidden'); crKey = ''; return; }
    var m = revM(), x = revSrc(), ed = !!(x && String(x.id) === String(p.lid)), td = st.today, j = td + p.d, r = m.donnees.revenu, u = modUnit();
    if (!ed) { crBar.classList.add('hidden'); return; }
    var key = [p.lid, p.d, st.scale, x.f ? 'f' : 'p'].join('|'); crBar.classList.remove('hidden');
    if (key === crKey) return;
    crKey = key; crBar.textContent = '';
    var row = el('div', 'otCrRow'), fin = function () { revTouch(true); revPanel(); }, w = CHSPAN[st.scale] || 1;
    if (!x.f) row.appendChild(crField(tr('Valeur'), fmtA(RVU.valeur(r, x, j, td)), function (v) { RVU.fixer(x, j, v, w); revTouch(false); }, fin, u));
    else { var cur = RVU.varsDe(r, Object.assign({}, x, { ov: Object.assign({}, x.ov, (RVU.locDe(x, j) || {}).ov) })), LB = { clients: 'Clients', prix: 'Prix', couts: 'Coûts', g: 'Croissance' }, UN = { prix: '$', couts: '$', g: '%' };
      Object.keys(RVU.VARS).forEach(function (k) { row.appendChild(crField(tr(LB[k]), fmtA(cur[k]), function (v) { RVU.locPoser(r, x, j, w, k, v); revTouch(false); }, fin, UN[k])); }); }
    crBar.appendChild(row);
  }
  function placeTip() { // fenêtre de détails d'une barre ou du repère (mode Lignes) : verre calme à côté de la barre (3 mm à 1 cm), jamais hors du tracé, le moins possible sur les autres barres
    if (!tipEl) return;
    var d = chTip; if (!(isCH() && d)) { tipEl.classList.add('hidden'); tipKey = ''; return; }
    var key = d.d + '|' + d.total + '|' + d.items.map(function (i) { return i.n + i.v; }).join(',');
    if (key !== tipKey) {
      tipKey = key; tipEl.textContent = '';
      tipEl.appendChild(el('div', 'otTipT', d.label));
      if (!st.model) { var tot = el('div', 'otTipRow otTipTot'); tot.appendChild(el('span', 'otTipN', tr('Total'))); tot.appendChild(el('span', 'otTipV', hh(d.total))); tipEl.appendChild(tot); }
      d.items.forEach(function (it) { var row = el('div', 'otTipRow'), dot = el('i', 'otTipDot'); dot.style.background = it.rawCol; row.appendChild(dot); row.appendChild(el('span', 'otTipN', it.n)); row.appendChild(el('span', 'otTipV', hh(it.v))); tipEl.appendChild(row); });
    }
    tipEl.classList.remove('hidden');
    var b = d.b, bar = d.bar; tipEl.style.maxWidth = Math.max(120, b.x1 - b.x0) + 'px';
    var tw = Math.min(tipEl.offsetWidth || 190, b.x1 - b.x0), th = Math.min(tipEl.offsetHeight || (56 + 22 * d.items.length), b.y1 - b.y0), best = null;
    function area(x, y) { var a = 0; chBars.forEach(function (q) { var ox = Math.min(x + tw, q.x + q.w / 2) - Math.max(x, q.x - q.w / 2), oy = Math.min(y + th, q.bot) - Math.max(y, q.top); if (ox > 0 && oy > 0) a += ox * oy; }); return a; }
    function tryAt(x, y, g) { if (x < b.x0 || x + tw > b.x1 || y < b.y0 || y + th > b.y1) return; var a = area(x, y); if (!best || a < best.a - .5 || (Math.abs(a - best.a) <= .5 && g < best.g)) best = { x: x, y: y, a: a, g: g }; }
    [12, 24, 36].forEach(function (g) {
      [bar.top, (bar.top + bar.bot) / 2 - th / 2, bar.bot - th].forEach(function (y0) {
        var y = cl(y0, b.y0, b.y1 - th);
        tryAt(bar.x + bar.w / 2 + g, y, g); tryAt(bar.x - bar.w / 2 - g - tw, y, g);
      });
      tryAt(cl(bar.x - tw / 2, b.x0, b.x1 - tw), bar.top - g - th, g); // au-dessus de la barre
    });
    if (!best) best = { x: cl(bar.x - tw / 2, b.x0, b.x1 - tw), y: cl(bar.top - 12 - th, b.y0, b.y1 - th) }; // aucune place entière : au plus près, toujours dans le tracé
    tipEl.style.left = Math.round(best.x) + 'px'; tipEl.style.top = Math.round(best.y) + 'px';
  }
  function lineVal(id, d) { // valeur d'une courbe sans formule à un jour (interpolation entre ses points tracés)
    var q = chLines.filter(function (z) { return z.id === id; })[0], r = q && q.r; if (!r || !r.length) return null; if (d <= r[0][0]) return r[0][1]; for (var i = 1; i < r.length; i++) if (d <= r[i][0]) { var a = r[i - 1], b = r[i]; return b[0] === a[0] ? b[1] : a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0]); } return r[r.length - 1][1];
  }
  function crDot(x, y, col) { return '<circle class="otCrDot" cx="' + x + '" cy="' + y + '" r="3" style="fill:' + esc(col || '') + '"/>'; } // LE point de la grande croix, réutilisé tel quel au franchissement d'une cible (même forme, même rayon, même remplissage)
  function crossMod(c) { // la croix : posée PARTOUT (libre : date et valeur sous le doigt) ; à moins de STICK px d'une courbe elle s'y COLLE (point gardé, valeur lue sur la courbe, cellule blanche en haut) ; dans les deux cas : date à l'axe du bas, valeur à l'axe de droite, et le petit « + » qui pose une cible
    var cr = st.cross, k = -1, L = null, x, y, v, stuck = false; c.L2.forEach(function (Lk, i) { if (cr.lid != null && (Lk.L.rvId || Lk.L.id) === cr.lid) k = i; }); st.crossPt = null; st.crYTag = null;
    if (k >= 0 && c.L2[k].L.pr.length) { L = c.L2[k].L; cr.d = Math.min(cr.d, L.pr[L.pr.length - 1].d); v = L.fn ? L.fn(st.today + cr.d) : lineVal(cr.lid, cr.d); stuck = v != null; }
    else { if (cr.lid != null) { cr.lid = null; if (cr.v == null) cr.v = 0; } v = cr.v; } // la courbe n'est plus là : la croix reste où elle était, libre
    x = c.pos(cr.d); y = c.yS(v); st.crossPt = { x: x, y: y, d: cr.d, v: v, lid: stuck ? cr.lid : null };
    if (x < c.pL || x > c.xR || y < 4 || y > c.Lc) return '';
    var onTg = null; if (tgOn()) tgList().forEach(function (g) { var yy = c.yS(g.montant); if (Math.abs(yy - y) <= STICK) { onTg = g; y = yy; } }); // la croix arrive sur une cible : ses deux lignes se superposent exactement, une seule étiquette de valeur (celle de la cible), pas de « + » ; la ✕ rouge de retrait prend sa place
    if (onTg) { st.tgSel = onTg.id; st.tgAuto = true; } else if (st.tgAuto) { st.tgSel = null; st.tgAuto = false; }
    var u = modUnit(), vt = hh(v) + (u ? ' ' + u : ''), vw = vt.length * 6.6 + 20, vx = cl(x - vw / 2, c.pL + 2, c.xR - vw - 2), dl = chLabel(snapD(cr.d) + (CHHALF[st.scale] || 0)), dw = dl.length * 6 + 14, dx = cl(x, c.pL + dw / 2, c.W - dw / 2), wT = c.W - c.xR - 2, ty = cl(y, 12, c.Lc - 8);
    st.crYTag = wT > 12 && !onTg ? { x: c.xR - 40, y: ty, v: v } : null; // zone du « + » et de l'étiquette : 44 px de haut, 40 px à gauche de l'axe
    return '<line class="otCross" x1="' + x + '" y1="4" x2="' + x + '" y2="' + c.Lc + '"/><line class="otCross" x1="' + c.pL + '" y1="' + y + '" x2="' + c.xR + '" y2="' + y + '"/>' + (stuck ? crDot(x, y, L.color) : '') +
      (wT > 12 && !onTg ? '<rect class="otCrTag" x="' + (c.xR + 2) + '" y="' + (ty - 8) + '" width="' + wT + '" height="16" rx="4"/><text class="otCrTxt" x="' + (c.xR + 2 + wT / 2) + '" y="' + (ty + 3.5) + '" font-size="10" text-anchor="middle">' + esc(hh(v)) + '</text>' +
        '<rect class="otCrTag otCrPlus" x="' + (c.xR - 20) + '" y="' + (ty - 8) + '" width="16" height="16" rx="4"/><path class="otCrPlusP" d="M' + (c.xR - 12) + ' ' + (ty - 4) + 'v8M' + (c.xR - 16) + ' ' + ty + 'h8" fill="none" stroke-width="1.6" stroke-linecap="round"/>' : '') +
      '<rect class="otCrTag" x="' + (dx - dw / 2) + '" y="' + (c.Lc + 4) + '" width="' + dw + '" height="16" rx="4"/><text class="otCrTxt" x="' + dx + '" y="' + (c.Lc + 15.5) + '" font-size="10" text-anchor="middle">' + esc(dl) + '</text>';
  }
  function chronoOverlay(c) {
    var rows = chRows(c), o = ''; chTip = null;
    if (st.cstyle === 'B') {
      var r = null; rows.forEach(function (q) { if (q.d === st.selBar) r = q; });
      if (!r || r.t <= 0) return '';
      var bw = Math.max(2, Math.min(44, (CHSPAN[st.scale] || 7) * c.pxD * .62));
      var sx0 = Math.max(r.x - bw / 2 - 1.5, c.pL), sx1 = Math.min(r.x + bw / 2 + 1.5, c.xR), sy0 = Math.max(c.yS(r.t) - 1.5, 10), sy1 = Math.min(c.yS(0) + 1.5, c.Lc); // le cadre reste dans le tracé : son bas ne descend jamais plus bas que l'axe des abscisses
      if (sx1 <= sx0 || sy1 <= sy0) return ''; // barre hors du tracé : pas de fenêtre ; la barre choisie s'éclaire, les autres s'assombrissent (aucun contour)
      var items = []; for (var k = c.L2.length - 1; k >= 0; k--) if (r.v[k] && !c.L2[k].L.cov) items.push({ n: c.L2[k].L.name || '', v: r.v[k], rawCol: c.L2[k].L.color || '' });
      chTip = { d: r.d, label: chLabel(r.d), total: r.t, items: items, bar: { x: (sx0 + sx1) / 2, w: sx1 - sx0 - 3, top: sy0, bot: sy1 }, b: { x0: c.pL + 2, x1: c.xR - 2, y0: 4, y1: c.Lc - 2 } };
      return o;
    }
    if (st.cross && st.cross.mod) return crossMod(c);
    if (!st.cross || !rows.length) return '';
    var best = null, bd = 1e9; rows.forEach(function (q) { var dd = Math.abs(q.x - st.cross.x); if (dd < bd) { bd = dd; best = q; } });
    if (!best) return '';
    o += '<line class="otCross" x1="' + best.x + '" y1="4" x2="' + best.x + '" y2="' + c.Lc + '"/>';
    // lignes : pas de pancarte (19 déc. 2026, Émilien) ; les valeurs sont sur l'axe de droite et en haut et en bas du repère en pointillés. La fenêtre de détails est réservée aux barres.
    var tags = []; c.L2.forEach(function (Lk, k) { if (best.v[k]) tags.push({ y: c.yS(best.v[k]), txt: hh(best.v[k]), col: esc(Lk.L.color || '') }); });
    tags.sort(function (a, b) { return a.y - b.y; }); tags.forEach(function (g, q) { g.ty = Math.max(14, Math.min(c.Lc - 8, g.y)); if (q && g.ty < tags[q - 1].ty + 17) g.ty = tags[q - 1].ty + 17; });
    var wT = c.W - c.xR - 2;
    tags.forEach(function (g) { o += g.tot ? '<rect class="otCrTag" x="' + (c.xR + 2) + '" y="' + (g.ty - 8) + '" width="' + wT + '" height="16" rx="4"/><text class="otCrTxt" x="' + (c.xR + 2 + wT / 2) + '" y="' + (g.ty + 3.5) + '" font-size="10" text-anchor="middle">' + g.txt + '</text>' : '<rect class="otTagBg" x="' + (c.xR + 2) + '" y="' + (g.ty - 8) + '" width="' + wT + '" height="16" rx="4" style="stroke:' + g.col + '" stroke-width="1.2"/><text x="' + (c.xR + 2 + wT / 2) + '" y="' + (g.ty + 3.5) + '" style="fill:' + g.col + '" font-size="10" text-anchor="middle">' + g.txt + '</text>'; });
    var tt = st.model ? '' : tr('Total') + ' ' + hh(best.t), tw = tt.length * 6.4 + 20, tx = cl(best.x - tw / 2, c.pL + 2, c.xR - tw - 2);
    if (tt) o += '<rect class="otCrTag" x="' + tx + '" y="4" width="' + tw + '" height="20" rx="6"/><text class="otCrTxt" x="' + (tx + tw / 2) + '" y="17.5" font-size="11" font-weight="700" text-anchor="middle">' + esc(tt) + '</text>'; // le total, tout en haut (pas pour un modèle : ses scénarios ne s'additionnent pas)
    var dl = chLabel(best.d), dw = dl.length * 6 + 14, dx = cl(best.x, c.pL + dw / 2, c.W - dw / 2);
    return o + '<rect class="otCrTag" x="' + (dx - dw / 2) + '" y="' + (c.Lc + 4) + '" width="' + dw + '" height="16" rx="4"/><text class="otCrTxt" x="' + dx + '" y="' + (c.Lc + 15.5) + '" font-size="10" text-anchor="middle">' + esc(dl) + '</text>';
  }
  function draw() {
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; } // un seul dessin par image (le geste et la mise à jour différée ne se doublent pas)
    if (!st.shown || !plot || !host) return;
    clampTr(); st.ana = cl(1 - st.tr / (FUT * Math.exp(st.ls)), 0, 1); st.mode = st.ana < .5 ? 'P' : 'A'; // Analyse (1) ↔ Prévision (0) : suit la position de défilement
    var W = plot.clientWidth || 320, H = plot.clientHeight || 300, span = Math.exp(st.ls), pL = 6, pw = st.pw, trr = st.tr, pR = lerp(6, Math.max(38, st.axNeed || 38), pw), Lm = W - pL - pR, xR = pL + Lm, Lc = H - 26, lanesTop = 8, yTop = 14, y0 = Lc;
    var vis = lanes.filter(laneOn), nL = vis.length, laneSz = nL ? (Lc - lanesTop) / nL : 0, T = cl(laneSz * .5, TMIN, TMAX), pd = paramDef(), INST = st.inst, ys = st.ys, ana = st.ana, tmf = st.tm > 0 ? st.tm : 1; // tmf : le temps règle les valeurs affichées (résultat = temps × rendement)
    st.yo = cl(st.yo, Math.min(0, (1 - ys) * (y0 - yTop)), 40); // le 0 peut sortir du cadre, jamais plus de 40 px sous l'axe
    var vEff = vmax; // Chrono : l'échelle suit les valeurs VISIBLES, le plus haut pic de l'écran monte jusqu'en haut du tracé
    if (isCH() && st.vfix == null) { var byD = {}, vm2 = 0; vis.forEach(function (L) { L.pr.forEach(function (p) { var px = pL + Lm - (trr - p.d) * Lm / span; if (!st.model && (px < pL || px > xR) || !(p.own > 0)) return; /* un modèle a un horizon fini : l'échelle verticale prend toute sa série */ if (st.cstyle === 'B' && !st.model) { if (L.cov) return; byD[p.d] = (byD[p.d] || 0) + p.own; vm2 = Math.max(vm2, byD[p.d]); } else vm2 = Math.max(vm2, p.own); }); }); if (revAny()) { vm2 = Math.max(vm2, revCibleMax(), revUnit() === 'h' ? 10 : 1000); var vng = 0; vis.forEach(function (L) { L.pr.forEach(function (p) { if (p.own < 0) vng = Math.max(vng, -p.own); }); }); if (revD()) revD().cibles.forEach(function (g) { if (g.montant < 0) vng = Math.max(vng, -g.montant); }); st.vng = vng * 1.08; } else st.vng = 0; if (vm2 > 0) st.vfix = vm2 * 1.08; } // Chrono : l'échelle se règle une fois (ouverture, fréquence, sélection) sur ce qui est visible ; défiler ou zoomer le temps ne la change JAMAIS (seul le zoom vertical, l'axe ou le pincement la changent)
    if (isCH() && st.vfix > 0) vEff = st.vfix;
    var ng = revAny() ? (st.vng || 0) : 0; vEff += ng; // valeurs négatives : l'axe s'étend sous le 0
    geoV = vEff - ng;
    if (st.param === 'chrono' && !st.model) { var mn = ysMin(); if (st.ys < mn) { st.ys = ys = mn; st.yo = cl(st.yo, Math.min(0, (1 - ys) * (y0 - yTop)), 40); } } // un changement de fréquence ne laisse jamais l'axe au-dessus des heures réelles d'une case
    var yo = st.yo, ppd = ys * (y0 - yTop) / vEff, ybn = ng * ppd; // pixels par unité de valeur ; yb : hauteur sous le 0
    geo = { Lm: Lm, xR: xR, Lc: Lc, y0: y0, yTop: yTop, ppd: ppd, ng: ng, yb: ybn };
    function pos(t) { return pL + Lm - (trr - t) * Lm / span; }
    function yS(c) { return y0 - yo - ybn - c * ppd; }
    var instX = pos(INST), tx0 = pos(0), aujSans = !!st.model; /* règle d'Émilien : ligne « aujourd'hui » et grisé seulement quand un modèle a À LA FOIS du passé réel et une prévision ; aucun modèle n'a de passé réel pour l'instant (courbes projetées seulement) : ni ligne ni grisé */
    function perOf(m) { var d = trr - (xR - m) * span / Lm, t = (st.today + d) * DAY; return gridYear(t) * 20 + periodOf(t); } // période (grille du serveur) sous une abscisse
    var o = '<defs><filter id="otGoo" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur in="SourceGraphic" stdDeviation="1.4" result="b"/><feColorMatrix in="b" mode="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 26 -12"/></filter>' +
      '<filter id="otGry" filterUnits="userSpaceOnUse" x="-60" y="-60" width="' + Math.max(1, tx0 + 60) + '" height="' + (H + 120) + '"><feColorMatrix type="saturate" values="' + lerp(.08, 1, ana) + '"/></filter>' + // avant aujourd'hui : grisé en Prévision, en couleurs en Analyse
      '<filter id="otGryF" filterUnits="userSpaceOnUse" x="' + (tx0 - 1) + '" y="-60" width="' + Math.max(1, W + 61 - tx0) + '" height="' + (H + 120) + '"><feColorMatrix type="saturate" values="' + lerp(1, .08, Math.min(1, ana * 2)) + '"/></filter>' + // après aujourd'hui : grisonne puis disparaît en Analyse
      '<clipPath id="otCp"><rect x="0" y="' + lerp(0, 10, pw) + '" width="' + (xR + 4) + '" height="' + (Lc - lerp(0, 10, pw)) + '"/></clipPath>' +
      '<clipPath id="otCL"><rect x="-60" y="0" width="' + Math.max(0, tx0 + 60) + '" height="' + H + '"/></clipPath><clipPath id="otCR"><rect x="' + tx0 + '" y="0" width="' + Math.max(0, W + 60 - tx0) + '" height="' + H + '"/></clipPath>' +
      '<linearGradient id="otPmg" gradientUnits="userSpaceOnUse" x1="' + (tx0 - .5) + '" y1="0" x2="' + (tx0 + .5) + '" y2="0"><stop offset="0" class="otStopT" stop-opacity="' + lerp(PAST, 1, pw) + '"/><stop offset="1" class="otStopT" stop-opacity="1"/></linearGradient>' +
      '<mask id="otPm" maskUnits="userSpaceOnUse" mask-type="alpha" style="mask-type:alpha" x="0" y="0" width="' + W + '" height="' + H + '"><rect x="0" y="0" width="' + W + '" height="' + H + '" style="fill:url(#otPmg)"/></mask></defs>';
    var pxD = Lm / span, pxP = 28 * pxD, tk = Lc + 2, yb = Lc + 18, ra = cl((pxP - 7) / 8, 0, 1);
    hits = [];
    // Axe : seulement de petits traits (longs pour les années, courts pour les périodes), alignés sur leur date.
    var ty0 = new Date((st.today + trr - span) * DAY).getUTCFullYear() - 1, ty1 = new Date((st.today + trr) * DAY).getUTCFullYear() + 1;
    if (uniAx()) { // AXE UNIQUE des dates (modèle en Lignes ou Barres, analyse du Chrono : mêmes traits, mêmes nuances, mêmes inscriptions, mêmes bornes de zoom) : TOUJOURS un trait par unité de la fréquence (jour, semaine, période, année), même quand l'inscription disparaît ; les traits à inscription sont plus marqués (nuance de la ligne du 0), les autres plus gris (nuance des traits de l'axe des ordonnées)
      var put = function (jj, lab, big) { var gx = pos(jj); if (gx <= pL + 4 || gx >= xR - 2) return; o += '<line class="otTk" x1="' + gx + '" y1="' + tk + '" x2="' + gx + '" y2="' + (tk + 9) + '" opacity="' + (lab ? TK_MARK : TK_SOFT) + '"/>'; if (lab && gx > pL + 8 && gx < xR - 10) o += '<text class="' + (big ? 'otTx' : 'otTl') + '" x="' + gx + '" y="' + (yb + 4) + '" font-size="' + (big ? 12 : 10) + '" text-anchor="middle">' + esc(lab) + '</text>'; };
      if (st.scale === 'J') { var lgJ = 'fr'; try { lgJ = document.documentElement.lang || 'fr'; } catch (e) { /* repli */ } var t0 = (st.today + Math.floor(trr - span) - 31) * DAY, t1 = (st.today + trr + 7) * DAY, mxs = [], d0m = new Date(t0), mm = Date.UTC(d0m.getUTCFullYear(), d0m.getUTCMonth(), 1); for (; mm <= t1 && mxs.length < 200; ) { var dmm = new Date(mm); mxs.push([pos(offOf(mm)), mm]); mm = Date.UTC(dmm.getUTCFullYear(), dmm.getUTCMonth() + 1, 1); }
        var t00 = Math.floor(t0 / DAY) * DAY; for (var tw = t00, kd = 0; kd < 500 && tw <= t1; kd++, tw += DAY) { var dw = new Date(tw), gxd = pos(offOf(tw)), lb = ''; if (dw.getUTCDate() === 1) lb = dw.toLocaleDateString(lgJ, { month: 'short', timeZone: 'UTC' }); else if ((pxD >= 34 || dw.getUTCDay() === 1) && !mxs.some(function (m) { return Math.abs(gxd - m[0]) < 26; })) lb = String(dw.getUTCDate()); /* ≥ 34 px par jour : chaque jour s'écrit ; sinon seulement le lundi */ put(offOf(tw), lb, dw.getUTCDate() === 1); } /* nom du mois au 1er du mois ; numéro du jour du mois chaque lundi ; un trait chaque jour */ }
      else for (var ym = ty0; ym <= ty1; ym++) { var jm = offOf(anchor(ym)), jn = offOf(anchor(ym + 1));
        if (st.scale === 'S') { for (var kw = 0, jw = jm; jw < jn; kw++, jw += 7) put(jw, (pxD * 7 >= 34 ? kw < 53 : kw < 52 && kw % 4 === 0) ? 'S' + (1 + kw) : '', false); }
        else if (st.scale === 'P') { for (var kp = 0, jp = jm; jp < jn; kp++, jp += 28) put(jp, pxD * 28 >= 20 ? 'P' + Math.min(kp + 1, 13) : kp === 0 ? String(ym) : '', kp === 0); } /* P1 à P13 tant que ≥ 28 px par période, l'année dessous ; sinon seule l'année s'écrit */
        else put(jm, (365.25 * pxD >= 34 || ym % 5 === 0) ? String(ym) : '', true); }
    } else
    for (var y = ty0; y <= ty1; y++) {
      var j = offOf(anchor(y)), jn = offOf(anchor(y + 1)), x = pos(j), yw = (jn - j) * pxD, big = y % 5 === 0;
      if (x > pL + 8 && x < xR - 4) {
        o += '<line class="otTk" x1="' + x + '" y1="' + tk + '" x2="' + x + '" y2="' + (tk + (big ? 9 : 7)) + '" opacity="' + (big ? .7 : .45) + '"/>';
        if (yw > 20 || big) o += '<text class="otTx" x="' + x + '" y="' + (yb + 4) + '" font-size="' + (big ? 12 : 11) + '" font-weight="' + (big ? 600 : 400) + '" text-anchor="middle">' + (yw > 44 ? y : '’' + String(y).slice(2)) + '</text>';
      }
      for (var i = 2; i <= 13; i++) {
        var l = LV[i - 1], cx = pos(j + (i - 1) * 28); if (cx < pL + 8 || cx > xR - 4) continue;
        var a = st.scale !== 'J' ? cl((pxP - 14) / 8, 0, 1) : 0; var dt = cx - x; if (dt < 30) a *= cl((dt - 20) / 10, 0, 1);
        var dn = pos(jn) - cx; if (dn < 30) a *= cl((dn - 20) / 10, 0, 1);
        if (a > 0) {
          o += '<line class="otTk" x1="' + cx + '" y1="' + tk + '" x2="' + cx + '" y2="' + (tk + 4) + '" opacity="' + (.4 * a) + '"/>';
          o += '<text class="otTl" x="' + cx + '" y="' + (yb + 4) + '" font-size="10" text-anchor="middle" opacity="' + a + '">P' + i + '</text>';
        }
      }
    }
    // Repères de l'axe des dates (19 déc. 2026, modèle TradingView) : ils suivent le NIVEAU DE ZOOM, jamais la fréquence (la fréquence ne règle que la valeur de chaque point). Du plus large au plus fin : années, mois, semaines (S), jours, heures ; chaque niveau apparaît en fondu quand il tient et cède la place au suivant, jamais deux niveaux superposés. Les périodes (P) remplacent les mois quand la fréquence est Période.
    var dLo = trr - span, dHi = trr, yTx = []; for (var yy2 = ty0; yy2 <= ty1; yy2++) { var yx = pos(offOf(anchor(yy2))); if (yx > pL && yx < xR) yTx.push(yx); }
    var nearY = function (cx2) { for (var q2 = 0; q2 < yTx.length; q2++) if (Math.abs(cx2 - yTx[q2]) < 17) return true; return false; };
    var fin = st.scale === 'J' ? 3 : st.scale === 'S' ? 2 : 1, daA = fin > 2 ? cl((pxD - 12) / 6, 0, 1) : 0, weA = cl((7 * pxD - 14) / 8, 0, 1), wkA = 0, moA = st.scale === 'J' ? cl((30 * pxD - 24) / 10, 0, 1) * (1 - daA) : 0, /* jamais de repère plus fin que la fréquence choisie : Période n'affiche pas les semaines, on écarte seulement les périodes */ lgA = 'fr'; try { lgA = document.documentElement.lang || 'fr'; } catch (e) { /* repli */ }
    if (uniAx()) { daA = 0; weA = 0; wkA = 0; moA = 0; } // l'axe d'un modèle n'a aucun repère plus fin
    if (moA > 0) { // mois : le 1er de chaque mois, nom court (janvier cède la place à l'année)
      var mt = new Date((st.today + Math.floor(dLo) - 31) * DAY); mt = Date.UTC(mt.getUTCFullYear(), mt.getUTCMonth(), 1);
      for (var km = 0; km < 120 && mt <= (st.today + dHi + 31) * DAY; km++) {
        var md = new Date(mt), mx = pos(offOf(mt)); mt = Date.UTC(md.getUTCFullYear(), md.getUTCMonth() + 1, 1);
        if (mx <= pL + 4 || mx >= xR - 2) continue;
        o += '<line class="otTk" x1="' + mx + '" y1="' + tk + '" x2="' + mx + '" y2="' + (tk + 4) + '" opacity="' + (.4 * moA) + '"/>';
        if (!nearY(mx) && mx > pL + 8 && mx < xR - 10) o += '<text class="otTl" x="' + mx + '" y="' + (yb + 4) + '" font-size="10" text-anchor="middle" opacity="' + moA + '">' + esc(md.toLocaleDateString(lgA, { month: 'short', timeZone: 'UTC' }).replace('.', '')) + '</text>';
      }
    }
    if (wkA > 0) { // semaines : S1, S2… (grille du serveur)
      var t7 = (st.today + Math.floor(dLo) - 7) * DAY; t7 -= ((new Date(t7).getUTCDay() + 6) % 7) * DAY;
      for (var kw = 0; kw < 80 && t7 <= (st.today + dHi + 7) * DAY; kw++, t7 += 7 * DAY) {
        var wx = pos(offOf(t7)), wn = Math.floor((t7 - anchor(gridYear(t7))) / (7 * DAY)) + 1;
        if (wx > pL + 4 && wx < xR - 2) o += '<line class="otTk" x1="' + wx + '" y1="' + tk + '" x2="' + wx + '" y2="' + (tk + 4) + '" opacity="' + (.4 * wkA) + '"/>';
        if (wx > pL + 8 && wx < xR - 4 && !nearY(wx)) o += '<text class="otTl" x="' + wx + '" y="' + (yb + 4) + '" font-size="10" text-anchor="middle" opacity="' + wkA + '">S' + wn + '</text>';
      }
    }
    if (daA > 0) { // jours : le numéro du jour ; très zoomé, les heures (6 h, puis 3 h) entre les jours
      var hOk = st.scale === 'J' ? 1 : 0, haA = hOk * cl((.25 * pxD - 26) / 8, 0, 1), hbA = hOk * cl((.125 * pxD - 26) / 8, 0, 1);
      for (var kd = Math.floor(dLo) - 1, kn = 0; kd <= dHi + 1 && kn < 80; kd++, kn++) {
        var dx2 = pos(kd), dd = new Date((st.today + kd) * DAY);
        if (dx2 > pL + 4 && dx2 < xR - 2) o += '<line class="otTk" x1="' + dx2 + '" y1="' + tk + '" x2="' + dx2 + '" y2="' + (tk + 4) + '" opacity="' + (.4 * daA) + '"/>';
        if (dx2 > pL + 8 && dx2 < xR - 4 && !nearY(dx2)) o += '<text class="otTl" x="' + dx2 + '" y="' + (yb + 4) + '" font-size="10" text-anchor="middle" opacity="' + daA + '">' + dd.getUTCDate() + '</text>';
        if (haA > 0 || hbA > 0) [3, 6, 9, 12, 15, 18, 21].forEach(function (h) {
          var ha = h % 6 === 0 ? Math.max(haA, hbA) : hbA, hx = pos(kd + h / 24); if (ha <= 0 || hx <= pL + 8 || hx >= xR - 12) return;
          o += '<line class="otTk" x1="' + hx + '" y1="' + tk + '" x2="' + hx + '" y2="' + (tk + 3) + '" opacity="' + (.3 * ha) + '"/><text class="otTl" x="' + hx + '" y="' + (yb + 4) + '" font-size="9" text-anchor="middle" opacity="' + ha + '">' + h + ' h</text>';
        });
      }
    }
    var CH = isCH(); // Chrono : tracé dédié (lignes par activité + total, ou barres empilées), sans halo ni points
    // Activités affichées : positions en pixels, valeur propre de chaque point (le périodique passe de la valeur de l'annuel à la sienne avec le zoom).
    var L2 = vis.map(function (L, k) {
      // Hors de la plage de ses valeurs réelles, un point n'a pas de valeur à lui : il ne prolonge pas la courbe (jamais de valeur reprise d'ailleurs) et s'efface avec un paramètre.
      var outOf = function (d) { return L.hasV && (d < L.lo || d > L.hi); };
      var an = L.an.map(function (a) { return { m: pos(a.d), v: a.v, n: a.n, id: a.id, out: outOf(a.d) }; }), pr = L.pr.map(function (p) { return { m: pos(p.d), v: p.b + (p.own - p.b) * ra, id: p.id, out: outOf(p.d) }; });
      var all = an.filter(function (a) { return !a.out; }).map(function (a) { return { m: a.m, v: a.v }; }); if (ra > 0) pr.forEach(function (p) { if (!p.out) all.push({ m: p.m, v: p.v }); });
      if (!all.length) pr.forEach(function (p) { if (!p.out) all.push({ m: p.m, v: p.v }); }); // activité dont toutes les valeurs sont périodiques et dézoomées : ces valeurs-là tracent la courbe
      all.sort(function (a, b) { return a.m - b.m; });
      return { L: L, k: k, cc: lanesTop + k * laneSz + laneSz / 2, an: an, pr: pr, all: all };
    }).filter(function (Lk) { return Lk.all.length; });
    function vAt(Lk, x) { return interp(Lk.all, x); }
    function cv(Lk, x) { var s = 0, j = st.cmp ? Lk.i : 0; for (; j <= Lk.i; j++) s += vAt(L2[j], Math.min(x, L2[j].lx)); return s; } // cumulatif (défaut) : chaque courbe = somme cumulée des activités jusqu'à elle (jamais de croisement) ; « Comparer » : la valeur propre
    function Yv(Lk, x) { return lerp(Lk.cc, yS(cv(Lk, x)), pw); }
    L2.forEach(function (Lk, q) { Lk.lx = Lk.all[Lk.all.length - 1].m; Lk.i = q; });
    // Échelle des valeurs à droite (avec un paramètre) : niveaux imbriqués qui apparaissent en fondu selon l'espacement en pixels.
    if (pw > .02 && pd) {
      var ppl = ppd / tmf, vmx = (y0 - yo - ybn - 12) / ppl, vmn = ng ? -(yo + ybn) / ppl : Math.max(0, -yo / ppl), tA = {}, unit = pd.unite || '', stp = []; // ppl : pixels par unité AFFICHÉE (valeur × facteur du temps)
      for (var e = -2; e <= 9; e++) { stp.push(Math.pow(10, e)); stp.push(5 * Math.pow(10, e)); }
      stp.forEach(function (s2) { var a2 = cl((s2 * ppl - 22) / 12, 0, 1); if (a2 <= 0) return; for (var v = Math.floor(vmn / s2) * s2, n = 0; v <= vmx && n < 400; v += s2, n++) { var kk = String(Math.round(v * 1e6) / 1e6); tA[kk] = Math.max(tA[kk] || 0, a2); } });
      Object.keys(tA).forEach(function (kv) { var v = +kv, yy = y0 - yo - ybn - v * ppl; if (yy < 12 || yy > y0 + 1) return; var a3 = tA[kv] * pw; o += '<line class="otTk" x1="' + (xR + 2) + '" y1="' + yy + '" x2="' + (xR + 5) + '" y2="' + yy + '" opacity="' + (TK_SOFT * a3) + '"/><text class="otTl" x="' + (xR + 8) + '" y="' + (yy + 3.5) + '" font-size="10" opacity="' + a3 + '">' + fmtY(v, unit) + '</text>'; });
    }
    var grid = [instX]; L2.forEach(function (Lk) { Lk.all.forEach(function (p) { grid.push(p.m); }); }); grid.sort(function (a, b) { return a - b; });
    // Remplissages (cumulatif) : une bande par activité entre sa courbe et celle du dessous, halo doux vertical de sa couleur (opaque en haut, transparent en bas). Dessinées de la plus haute à la plus basse : chaque bande recouvre le fond de la précédente, aucun mélange de couleurs.
    var defs = '';
    (CH ? [] : L2).forEach(function (Lk) {
      var k = Lk.k, cc = Lk.cc, all = Lk.all, col = esc(Lk.L.color || ''), lx = Lk.lx, endX = lx, fx = Math.max(all[0].m, instX + 1);
      var noG = perOf(all[0].m) <= perOf(instX), gx1 = noG ? fx - 1 : instX, sp2 = Math.max(endX + FADE - gx1, 2), o1 = cl((fx - gx1) / sp2, 0, 1), o2 = cl((lx - gx1) / sp2, o1, 1), o3 = Math.min(1, o2 + .5 / sp2);
      var GR = function (id, c, stops) { return '<linearGradient id="' + id + k + '" gradientUnits="userSpaceOnUse" x1="' + gx1 + '" y1="0" x2="' + (endX + FADE) + '" y2="0">' + stops.map(function (q) { return '<stop offset="' + q[0] + '" ' + (c ? 'style="stop-color:' + c + '"' : 'class="otStopT"') + ' stop-opacity="' + q[1] + '"/>'; }).join('') + '</linearGradient>'; };
      defs += GR('otHg', null, [[0, pw], [o1, 1], [1, 1]]) + GR('otSt', col, [[0, pw], [o1, 1], [1, 1]]);
      defs += '<mask id="otFm' + k + '" maskUnits="userSpaceOnUse" mask-type="alpha" style="mask-type:alpha" x="0" y="0" width="' + W + '" height="' + H + '"><rect x="0" y="0" width="' + W + '" height="' + H + '" style="fill:url(#otHg' + k + ')"/></mask>';
      defs += '<linearGradient id="otVg' + k + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:' + col + '" stop-opacity="' + lerp(.25, .4, pw) + '"/><stop offset="1" style="stop-color:' + col + '" stop-opacity="' + lerp(.25, .4, pw) + '"/></linearGradient>';
      var xs = [instX].concat(grid.filter(function (x) { return x > instX && x < endX; })).concat([endX]);
      var pts = xs.map(function (x) { return { x: x, y: lerp(cc - T / 2, yS(cv(Lk, Math.min(x, lx))), pw) }; }), bot = lerp(cc + T / 2, y0, pw);
      Lk.ld = curve(pts, 'M'); defs += '<path id="otAd' + k + '" d="' + Lk.ld + 'L' + endX + ' ' + bot + 'L' + instX + ' ' + bot + 'Z"/>';
    });
    o += '<defs>' + defs + '</defs>';
    var s = '', pmA = pw >= .999 ? '' : ' mask="url(#otPm)"'; // à pleine opacité (paramètre actif) le masque « avant aujourd'hui » est transparent : inutile
    for (var idx = (CH ? 0 : L2.length) - 1; idx >= 0; idx--) { // de la bande du haut à celle du bas ; « Comparer » : courbes libres, sans remplissage
      var Lf = L2[idx], k = Lf.k, fo = st.cmp || !Lf.L.hasV ? 0 : pw;
      if (fo > .001) s += '<g opacity="' + fo + '" mask="url(#otFm' + k + ')"><use href="#otAd' + k + '" class="otBgFill"/><g' + pmA + '><use href="#otAd' + k + '" style="fill:url(#otVg' + k + ')"/></g></g>';
    }
    // Courbes, traits et points de chaque activité (au-dessus de tous les remplissages).
    (CH ? [] : L2).forEach(function (Lk) {
      var L = Lk.L, k = Lk.k, col = esc(L.color || ''), t2 = '';
      if (pw > .02) t2 += '<path d="' + Lk.ld + '" fill="none" style="stroke:url(#otSt' + k + ')" stroke-width="1.5" stroke-linejoin="round" opacity="' + pw + '"/>';
      var hw = 3, hh = 3; // points fins sur la courbe (les anciennes barres verticales de la chronologie n'existent plus)
      var shape = function (x, y, out) { return '<rect x="' + (x - hw) + '" y="' + (y - hh) + '" width="' + (2 * hw) + '" height="' + (2 * hh) + '" rx="' + hw + '" style="fill:' + col + '"' + '' + '/>'; };
      var ga = '', dots = '';
      Lk.an.forEach(function (a) {
        if (a.m < -20 || a.m > W + 20) return;
        var yy = Yv(Lk, a.m); ga += shape(a.m, yy, a.out); if (!a.out && pw > .5) hits.push({ x: a.m, y: yy, id: a.id });
        
      });
      t2 += '<g filter="url(#otGoo)">' + ga + '</g>' + dots;
      if (ra > 0) {
        var ps = Lk.pr.filter(function (p) { return p.m > -20 && p.m < W + 20; }).sort(function (a, b) { return a.m - b.m; }), grp = [], cu = null, GAP = 2 * hw + 3;
        ps.forEach(function (p) { if (cu && p.m - cu.last < GAP) { cu.items.push(p); cu.last = p.m; } else { cu = { items: [p], last: p.m }; grp.push(cu); } });
        var gp = '', txt = '';
        grp.forEach(function (gr) {
          var n = gr.items.length, mean = gr.items.reduce(function (s2, p) { return s2 + p.m; }, 0) / n, gm = 0, my = 1e9;
          for (var q = 0; q < n; q++) { if (q) gm = Math.max(gm, gr.items[q].m - gr.items[q - 1].m); var yq = Yv(Lk, gr.items[q].m); my = Math.min(my, yq); gp += shape(gr.items[q].m, yq, gr.items[q].out); if (ra > .3 && !gr.items[q].out && pw > .5) hits.push({ x: gr.items[q].m, y: yq, id: gr.items[q].id }); }
          if (n > 1) { var al = cl((GAP - 3 - gm) / 2.5, 0, 1); if (al > 0) txt += '<text x="' + mean + '" y="' + (my - hh - 6) + '" style="fill:' + col + '" font-size="10" text-anchor="middle" opacity="' + al + '">' + n + '</text>'; }
        });
        t2 += '<g opacity="' + ra + '"><g filter="url(#otGoo)">' + gp + '</g>' + txt + '</g>';
      }
      if (L.hasV && pw > .02) s += '<g opacity="' + pw + '"' + pmA + '>' + t2 + '</g>';
    });
    if (CH) s += chronoPaint({ L2: L2, pos: pos, yS: yS, W: W, pL: pL, xR: xR, Lc: Lc, pxD: Lm / span });
    // Avant aujourd'hui : traits et couleurs très grisés (clip gauche), après : couleurs pleines (clip droit).
    o += '<defs><g id="otCnt">' + s + '</g></defs><g clip-path="url(#otCp)">' + (aujSans ? '<use href="#otCnt"/>' : '') + (tx0 < W + 60 && ana < 1 && !aujSans ? '<g clip-path="url(#otCR)" filter="url(#otGryF)" opacity="' + (1 - Math.max(0, ana * 2 - 1)) + '"><use href="#otCnt"/></g>' : '') + (tx0 > -60 && !aujSans ? '<g clip-path="url(#otCL)"' + (ana < .999 && !aujSans ? ' filter="url(#otGry)"' : '') + '><use href="#otCnt"/></g>' : '') + '</g>'; // une moitié entièrement hors écran n'est pas dessinée (le futur disparaît tout à fait en Analyse)
    // Étiquettes de valeur au bord droit : pointillé coloré (ligne finie) + valeur encadrée, décalées de 18 px, effacées si la ligne sort du cadre.
    if (pw > .02 && pd && !CH) {
      var tg = [], unit2 = pd.unite ? ' ' + esc(pd.unite) : '';
      L2.forEach(function (Lk) {
        if (!Lk.L.hasV) return;
        var lx = Lk.lx; if (Lk.all[0].m > xR) return;
        var ended = lx < xR, xe2 = ended ? lx : xR; if (xe2 < pL) return;
        var yc = yS(cv(Lk, xe2)), va = cl((yc - 10) / 12, 0, 1) * cl((Lc - yc + 2) / 10, 0, 1); if (va <= 0) return;
        tg.push({ Lk: Lk, va: va, y: yc, ty: cl(yc, 14, Lc - 8), ended: ended, xe: xe2, val: cv(Lk, xe2) * tmf });
      });
      tg.sort(function (a, b) { return a.ty - b.ty; }); for (var q = 1; q < tg.length; q++) if (tg[q].ty < tg[q - 1].ty + 18) tg[q].ty = tg[q - 1].ty + 18;
      tg.forEach(function (g2) {
        var c = esc(g2.Lk.L.color || '');
        if (g2.ended) o += '<line x1="' + g2.xe + '" y1="' + g2.y + '" x2="' + xR + '" y2="' + g2.y + '" style="stroke:' + c + '" stroke-width="1.2" stroke-dasharray="2 3" opacity="' + (.85 * pw * g2.va) + '"/>';
        o += '<g opacity="' + (pw * g2.va) + '"><rect class="otTagBg" x="' + (xR + 3) + '" y="' + (g2.ty - 8) + '" width="46" height="16" rx="4" style="stroke:' + c + '" stroke-width="1.2"/><text x="' + (xR + 26) + '" y="' + (g2.ty + 3.5) + '" style="fill:' + c + '" font-size="10" text-anchor="middle">' + fmt(g2.val) + unit2 + '</text></g>';
      });
    }
    if (tx0 > pL && tx0 < xR && !aujSans) o += '<line class="otToday" x1="' + tx0 + '" y1="4" x2="' + tx0 + '" y2="' + Lc + '" stroke-width="1" stroke-dasharray="2 4"/>'; // pointillé « aujourd'hui », au-dessus des couches
    if (CH) o += chronoOverlay({ L2: L2, pos: pos, yS: yS, W: W, pL: pL, xR: xR, Lc: Lc, pxD: Lm / span });
    if (CH && tgOn() && st.cstyle !== 'B') o += revOverlay({ L2: L2, pos: pos, yS: yS, W: W, pL: pL, xR: xR, Lc: Lc, yT: yTop, span: span, tr: trr, c: { L2: L2, pos: pos, yS: yS, W: W, pL: pL, xR: xR, Lc: Lc, pxD: Lm / span }, hs: Math.max(8, Math.min(44, pxD * (st.scale === 'J' ? (pxD > 12 ? 1 : 30.4) : 28))) });
    if (st.cross && !CH) { // réticule : deux traits pointillés (les pointillés de l'app), date exacte (au jour près) sur l'axe du bas, valeur sur l'axe de droite
      var cd = Math.round(dayAt(cl(st.cross.x, pL, xR))), cxp = pos(cd), cyp = cl(st.cross.y, yTop, Lc), lg = 'fr'; try { lg = document.documentElement.lang || 'fr'; } catch (e) { /* repli */ }
      var dl = new Date((st.today + cd) * DAY).toLocaleDateString(lg, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }), dw = dl.length * 6 + 14, dx = cl(cxp, pL + dw / 2, W - dw / 2);
      o += '<line class="otCross" x1="' + cxp + '" y1="4" x2="' + cxp + '" y2="' + Lc + '"/>';
      if (pw > .5 && pd) {
        var cv2 = (y0 - yo - cyp) / ppd * tmf, vl = (Math.abs(cv2) >= 100 ? Math.round(cv2) + '' : (Math.round(cv2 * 10) / 10 + '').replace('.', ',')) + (pd.unite ? ' ' + pd.unite : '');
        o += '<line class="otCross" x1="' + pL + '" y1="' + cyp + '" x2="' + xR + '" y2="' + cyp + '"/><rect class="otCrTag" x="' + (xR + 2) + '" y="' + (cyp - 8) + '" width="' + (W - xR - 2) + '" height="16" rx="4"/><text class="otCrTxt" x="' + (xR + 2 + (W - xR - 2) / 2) + '" y="' + (cyp + 3.5) + '" font-size="10" text-anchor="middle">' + esc(vl) + '</text>';
      }
      o += '<rect class="otCrTag" x="' + (dx - dw / 2) + '" y="' + (Lc + 4) + '" width="' + dw + '" height="16" rx="4"/><text class="otCrTxt" x="' + dx + '" y="' + (Lc + 15.5) + '" font-size="10" text-anchor="middle">' + esc(dl) + '</text>';
    }
    lastSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(tr('Arbre dans le temps')) + '">' + o + '</svg>'; // noms d'activité et couleurs échappés (esc) ; le reste = nombres calculés
    if (typeof DOMParser !== 'undefined') { var doc = new DOMParser().parseFromString(lastSvg, 'image/svg+xml'); patch(host, doc.documentElement); } // analyse XML (pas d'innerHTML) : seuls des nombres et des textes échappés (esc) y sont écrits
    try { // règle : une étiquette de l'axe des valeurs n'est jamais coupée ; si elle s'allonge, la marge de droite s'élargit (les courbes se décalent vers la gauche)
      var need = 38, tl = host.querySelectorAll('text.otTl'); for (var ti = 0; ti < tl.length; ti++) { var tx = parseFloat(tl[ti].getAttribute('x')); if (tx >= xR && tl[ti].getComputedTextLength) need = Math.max(need, Math.ceil(tx - xR + tl[ti].getComputedTextLength() + 6)); }
      if (Math.abs(need - (st.axNeed || 38)) > 1) { st.axNeed = need; schedule(); }
    } catch (e) { /* mesure indisponible : marge par défaut */ }
    placeTip(); placeCross();
    hint.classList.toggle('hidden', !!st.items.length || !st.loaded || !!st.model || (st.param === 'mesures' && hasData('mesures')));
    if (!st.items.length) hint.textContent = tr('Aucun objectif.');
    wrap.setAttribute('data-param', st.param || '');
  }

  // ---------- Animation : zoom lissé, transition du paramètre, inertie ; le zoom reste ancré sous le doigt (anc) ----------
  function kick() { if (running) return; running = true; window.requestAnimationFrame(loop); }
  function loop() {
    var go = false;
    if (Math.abs(st.tls - st.ls) > .0005) { st.ls += (st.tls - st.ls) * .3; go = true; } else st.ls = st.tls;
    if (Math.abs(st.ptw - st.pw) > .005) { st.pw += (st.ptw - st.pw) * .18; go = true; } else st.pw = st.ptw;
    if (st.ttr != null) { if (down > 0 || anc) st.ttr = null; else if (Math.abs(st.ttr - st.tr) > .01 * Math.exp(st.ls)) { st.tr += (st.ttr - st.tr) * .45; go = true; } else { st.tr = st.ttr; st.ttr = null; } } // la barre se rapproche ou s'éloigne de l'abscisse au changement de mode
    if (anc) st.tr = anc.day + (geo.xR - anc.px) * Math.exp(st.ls) / geo.Lm;
    if (down === 0 && Math.abs(vel) > .03) { st.tr -= vel / geo.Lm * Math.exp(st.ls); vel *= .93; go = true; } else if (down === 0) { vel = 0; var bd = FUT * Math.exp(st.ls); if (st.ttr == null && !anc && st.tr > .002 * bd && st.tr < bd * .998) { st.ttr = st.tr < bd / 2 ? 0 : bd; go = true; } } // au relâchement, aimantation au bord le plus proche (Analyse ou Prévision), jamais à moitié
    draw();
    if (go || down > 0) window.requestAnimationFrame(loop); else { running = false; anc = null; }
  }
  function dayAt(px) { return st.tr - (geo.xR - px) * Math.exp(st.ls) / geo.Lm; }
  function uniAx() { return isCH(); } // UNE seule règle d'axe des dates pour toutes les vues datées : analyse du Chrono (sans modèle), Lignes, Barres, prévision
  function modAx() { return !!(st.model && isCH() && st.cstyle !== 'B'); } // axe des modèles en Lignes : nouvelle règle d'axe (Chrono et Barres inchangés)
  var TK_MARK = .7, TK_SOFT = .35; // nuances de l'axe des dates : trait à inscription = le blanc des gros traits d'axe (.7) ; trait sans inscription = le gris des traits de l'axe des ordonnées (.35) ; même LONGUEUR pour tous
  var AXT = { J: 1, S: 7, P: 28, A: 365.25 }; // jours entre deux TRAITS : dézoom bloqué quand ils ne sont plus distincts (~8 px)
  var AXU = { J: 7, S: 28, P: 365.25, A: 365.25 }; // jours entre deux graduations : semaine, période, année
  function axUnit() { return AXU[st.scale] || 7; }
  var ZB = { J: [1.5, 90], S: [14, 400], P: [56, 1100], A: [365, 5500] }; // bornes du zoom par fréquence (largeur visible en jours) : l'axe ne descend jamais sous l'unité de la fréquence (heures seulement en Jour)
  function clampLs(v) { var b = uniAx() ? [2 * (AXT[st.scale] || 1), Math.max(2 * (AXT[st.scale] || 1) + 1, (st.scale === 'P' ? 365.25 / 36 : (AXT[st.scale] || 1) / 8) * (geo && geo.Lm ? geo.Lm : 280))] : st.model ? [ZMIN, ZMAX] : (ZB[st.scale] || [ZMIN, ZMAX]); /* modèle en Lignes : zoom avant bloqué à 2 graduations, dézoom bloqué quand elles se touchent (< 36 px) ; Année : EXACTEMENT 5 ans à l'écran (bloc de 5 ans) */  /* un modèle se zoome à volonté : aucune borne par fréquence */ return cl(v, Math.log(b[0]), Math.log(b[1])); /* scénarios tracés : l'échelle Année s'élargit jusqu'à 70 ans pour voir toute la durée */ }

  // ---------- Gestes : un doigt déplace (inertie), deux doigts et molette zooment (ancrés), bande des dates = zoom du temps, bord droit = zoom vertical ----------
  function bindGestures() {
    var ptr = {}, d0 = 0, s0 = 0, tap = null, mode = '', pa = null, lastT = 0, cr = false, crTm = 0, xc = null, tgPend = null, lp = null; // cr : réticule en cours de déplacement
    function n() { return Object.keys(ptr).length; }
    function dist() { var k = Object.keys(ptr); return Math.hypot(ptr[k[0]].x - ptr[k[1]].x, ptr[k[0]].y - ptr[k[1]].y) + 12; }
    function rect() { return plot.getBoundingClientRect ? plot.getBoundingClientRect() : { left: 0, top: 0 }; }
    function midPx() { var k = Object.keys(ptr); return (ptr[k[0]].x + ptr[k[1]].x) / 2 - rect().left; }
    function midPy() { var k = Object.keys(ptr); return (ptr[k[0]].y + ptr[k[1]].y) / 2 - rect().top; }
    var ys0 = 1;
    function light(a, b) { if (st.axHi !== a || st.axHiP !== b) { st.axHi = a; st.axHiP = b; schedule(); } } // la zone touchée s'éclaircit pendant le geste
    ['dblclick', 'selectstart', 'contextmenu', 'dragstart'].forEach(function (k) { plot.addEventListener(k, function (e) { e.preventDefault(); }); }); // ni loupe de sélection, ni menu, ni zoom natif au double toucher : SEULEMENT sur le tracé
    plot.addEventListener('touchstart', function (e) { e.stopPropagation(); if (e.cancelable && e.touches.length === 1 && !(e.target.closest && e.target.closest('input, textarea, select, button, label, [contenteditable]'))) e.preventDefault(); }, { passive: false }); // le geste ne fait jamais passer à la page voisine (pager R20) ; iOS : sans preventDefault le double toucher / l'appui déclenche la loupe de sélection (bulle ovale en verre) puis un pointercancel, et la croix n'arrive jamais. Les pointeurs (pointerdown/up) restent émis.
    ['contextmenu', 'selectstart', 'gesturestart', 'dragstart'].forEach(function (k) { plot.addEventListener(k, function (e) { e.preventDefault(); }); }); // aucune loupe ni menu natif sur le tracé
    plot.addEventListener('pointerdown', function (e) {
      var rp0 = rect(); closeBand(); // toucher le tracé referme la barre de puces
      if (tgYHit(e.clientX - rp0.left, e.clientY - rp0.top)) { tgPend = { x: e.clientX, y: e.clientY }; return; }
      if (crossOn() && e.target && e.target.closest && e.target.closest('button')) return; // « Modifier », la croix rouge de cible : leurs zones gardent la priorité
      if (n() >= 1 && crossOn()) { st.cross = null; st.crEdit = false; mode = ''; xc = null; lp = null; } // DEUX doigts : le zoom se fait et la croix s'enlève en même temps
      else if (crossOn()) { ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; down = 1; mode = 'xc'; tap = null; lp = null; xc = { fx: e.clientX - rp0.left, fy: e.clientY - rp0.top, lx: e.clientX - rp0.left, ly: e.clientY - rp0.top, px: st.crossPt.x, py: st.crossPt.y, pull: 0, moved: false, t0: Date.now() }; if (plot.setPointerCapture) { try { plot.setPointerCapture(e.pointerId); } catch (x) { /* ignoré */ } } return; } // croix affichée : le graphique est GELÉ, le doigt, où qu'il se pose, ne déplace QUE la croix (mouvement relatif)
      var qx = e.clientX - rp0.left, qy = e.clientY - rp0.top;
      if (st.cross && !st.cross.mod) { st.cross = null; schedule(); } // un nouveau toucher retire le réticule (celui des modèles se retire en touchant à côté d'une courbe)
      if (plot.setPointerCapture) { try { plot.setPointerCapture(e.pointerId); } catch (x) { /* ignoré */ } }
      if (!running) st.tls = st.ls;
      ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; down = n(); vel = 0; lastT = e.timeStamp || 0;
      var r = rect(), px = e.clientX - r.left, py = e.clientY - r.top;
      if (n() === 1) {
        tap = { x: e.clientX, y: e.clientY, ok: true, t: Date.now() };
        mode = py >= geo.Lc - 4 ? 'dates' : (st.pw > .5 && px >= geo.xR - (modAx() ? 4 : 0) && py > 10 ? 'valeurs' : ''); // bande des dates = zoom du temps ; bord droit (avec un paramètre) = zoom des valeurs
        if (mode) tap.ok = false;
        anc = mode === 'dates' ? { day: dayAt(px), px: px } : null;
        pa = mode === 'valeurs' ? { py: py, v: (geo.y0 - st.yo - (geo.yb || 0) - py) / geo.ppd } : null;
        light(mode === 'dates', mode === 'valeurs'); lp = null;
        if (!mode && isCH() && st.cstyle !== 'B' && !st.cross && !tgPend && qx >= 6 && qx <= geo.xR && qy >= geo.yTop && qy <= geo.Lc) { var lq = lp = { x: e.clientX, y: e.clientY, qx: qx, qy: qy, armed: false, moved: false }; window.clearTimeout(crTm); crTm = window.setTimeout(function () { if (lp === lq && !lq.moved && n() === 1) lq.armed = true; }, 500); } // appui long (500 ms, annulé au-delà de 10 px) : la croix apparaît quand le doigt est RETIRÉ, s'il n'a pas bougé
        else if (!mode) { var t0 = Date.now(), cx0 = px, cy0 = py; window.clearTimeout(crTm); crTm = window.setTimeout(function () { // appui long (500 ms, comme les activités) : le réticule apparaît sous le doigt
          if (Date.now() - t0 < 450 || !tap || !tap.ok || n() !== 1 || (isCH() && st.cstyle === 'B') || tgOn()) return;
          tap.ok = false; cr = true; st.cross = { x: cx0, y: cy0 }; kick();
        }, 500); }
      } else { window.clearTimeout(crTm); mode = ''; pa = null; light(false, false); if (tap) tap.ok = false; if (n() === 2) { d0 = dist(); s0 = st.tls; var m = midPx(); anc = { day: dayAt(m), px: m }; if (modAx() && st.pw > .5) { ys0 = st.ys; var my = midPy(); pa = { py: my, v: (geo.y0 - st.yo - (geo.yb || 0) - my) / geo.ppd }; } } }
      kick();
    });
    plot.addEventListener('pointermove', function (e) {
      if (!ptr[e.pointerId]) return;
      var prev = ptr[e.pointerId]; ptr[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (mode === 'xc') { if (xc.fresh && st.crossPt) { xc.px = st.crossPt.x; xc.py = st.crossPt.y; xc.fresh = false; } var rq = rect(), fx = e.clientX - rq.left, fy = e.clientY - rq.top, ddx = fx - xc.lx, ddy = fy - xc.ly; xc.lx = fx; xc.ly = fy; if (Math.abs(fx - xc.fx) > 4 || Math.abs(fy - xc.fy) > 4) xc.moved = true; if (xc.moved) crossDrag(xc, ddx, ddy); return; } // déplacement RELATIF : la croix ne saute pas sous le doigt, elle suit son mouvement
      if (cr) { var rr = rect(); st.cross = { x: e.clientX - rr.left, y: e.clientY - rr.top }; kick(); return; } // le doigt déplace le réticule, la vue ne bouge pas
      if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) { lp.moved = true; lp = null; window.clearTimeout(crTm); }
      if (tap && (Math.abs(e.clientX - tap.x) > 8 || Math.abs(e.clientY - tap.y) > 8)) { tap.ok = false; window.clearTimeout(crTm); }
      if (n() === 1) {
        var dx = e.clientX - prev.x, dy = e.clientY - prev.y, ts = e.timeStamp || 0, dt = Math.max(1, ts - lastT); lastT = ts;
        if (mode === 'dates') st.tls = clampLs(st.tls + dx / geo.Lm * SENS); // droite = dézoome, gauche = zoome, ancré sous le doigt
        else if (mode === 'valeurs') { st.ys = cl(st.ys * Math.exp(-dy * .008), ysMin(), ysMax()); var pn = st.ys * (geo.y0 - geo.yTop) / (geoV + (geo.ng || 0)); st.yo = geo.y0 - (geo.ng || 0) * pn - pa.py - pa.v * pn; } // zoom vertical ancré au point touché
        else { if (modAx()) st.tls = st.ls; /* défilement pur : l'échelle des dates ne bouge pas */ st.tr = st.tr - dx / geo.Lm * Math.exp(st.ls); vel = .7 * vel + .3 * (dx / dt * 16); if (st.pw > .5) st.yo -= dy; } // glisser vertical avec un paramètre : décale la vue
      } else if (n() === 2) { st.tls = clampLs(s0 + PINCH * Math.log(d0 / dist())); if (anc) anc.px = midPx(); if (pa && modAx() && st.pw > .5) { st.ys = cl(ys0 * dist() / d0, ysMin(), ysMax()); var pn2 = st.ys * (geo.y0 - geo.yTop) / (geoV + (geo.ng || 0)); st.yo = geo.y0 - (geo.ng || 0) * pn2 - pa.py - pa.v * pn2; } /* Lignes : le pincement zoome AUSSI la vue verticale, en synchro, chaque axe dans ses limites */ }
      kick();
    });
    function up(e, canTap) {
      if (!ptr[e.pointerId]) return;
      window.clearTimeout(crTm); var wasCr = cr; cr = false; var lq = lp; lp = null; // le réticule reste affiché après le relâchement
      var was = n(), t = tap; delete ptr[e.pointerId]; d0 = 0; down = n();
      if (mode === 'xc' && xc && !xc.moved && Date.now() - xc.t0 < 500 && canTap) { st.cross = null; st.crEdit = false; schedule(); } // un simple toucher immobile (court) la retire ; un doigt posé longtemps sans bouger ne fait rien
      else if (lq && lq.armed && !lq.moved && was === 1 && !st.cross) { crossPlace(lq.qx, lq.qy); var c2 = st.cross; if (c2.lid != null && revM()) { rv().src = c2.lid; revTouch(false); revPanel(); } kick(); } // appui long immobile puis doigt retiré : la grande croix (aussi quand iOS annule le toucher après la pression)
      else if (!wasCr && was === 1 && t && t.ok && canTap) tapAt(e.clientX, e.clientY);
      if (down === 1) anc = null;
      if (down === 0) { tap = null; mode = ''; pa = null; light(false, false); }
      kick();
    }
    plot.addEventListener('pointerup', function (e) { if (tgPend) { var q = tgPend; tgPend = null; if (Math.hypot(e.clientX - q.x, e.clientY - q.y) < 10 && st.crYTag) tgAsk(st.crYTag.v); return; } up(e, true); }); plot.addEventListener('pointercancel', function (e) { up(e, !!(tap && tap.ok && !cr && n() === 1 && Date.now() - tap.t < 450)); }); // iOS annule parfois le 2e toucher d'un double toucher (loupe) : un toucher immobile et court annulé compte comme un relâchement, sinon le double toucher n'est jamais compté
    plot.addEventListener('wheel', function (e) { e.preventDefault(); if (crossOn()) { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; st.cross = null; st.crEdit = false; } if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { st.tr += e.deltaX / geo.Lm * Math.exp(st.ls); st.ttr = null; vel = 0; kick(); return; } if (!running) st.tls = st.ls; var px = (e.clientX || 0) - rect().left; anc = { day: dayAt(px), px: px }; st.tls = clampLs(st.tls + e.deltaY * .0012); kick(); }, { passive: false });
  }
  function tapAt(cx, cy) { // le point le plus proche, dans une zone de toucher de 44 px
    var r = plot.getBoundingClientRect ? plot.getBoundingClientRect() : { left: 0, top: 0 }, x = cx - r.left, y = cy - r.top, best = null, bd = 22;
    if (isCH() && st.cstyle === 'B') { // barres : toucher une barre la choisit (détails en haut), toucher ailleurs la retire
      var hit = null, hd = 1e9; chBars.forEach(function (b) { var dd = Math.abs(b.x - x); if (dd <= Math.max(b.w / 2 + 8, 14) && dd < hd) { hd = dd; hit = b; } });
      st.selBar = hit && hit.d !== st.selBar ? hit.d : null; schedule(); return;
    }
    if (revTap(x, y)) return;
    hits.forEach(function (h) { var d = Math.hypot(h.x - x, h.y - y); if (d <= bd) { bd = d; best = h; } });
    if (best && best.id != null) openObjectif(best.id);
  }

  // ---------- Bulles du bas : [activité | temps] puis la mesure ; pastille Analyse | Prévision ; barre de puces ; feuilles du bas ----------
  function options() { return st.params.map(function (p) { return p.cle; }); }
  function hasData(k) { if (k === 'mesures') return mesDefs().some(function (D) { return D.pts.length; }); if (k === 'chrono') return (st.chrono || []).some(function (d) { return d.activities && d.activities.length; }); var m = st.valeurs[k]; return !!m && Object.keys(m).length > 0; }
  function nShown() { return st.acts.filter(function (a) { return isOn(a.id); }).length; }
  function oneShown() { for (var i = 0; i < st.acts.length; i++) if (isOn(st.acts[i].id)) return st.acts[i]; return null; }
  function renderPill() {
    if (!pill) return;
    
  }
  function renderBubble() {
    if (!bubAct) return;
    var n = nShown(), one = oneShown(), tot = st.acts.length, nm = '';
    if (n === 1 && one) { nm = one.name; var sl = scLabels(one.id); if (sl.length) nm += ' › ' + sl.join(', '); } else if (tot) nm = n === tot ? tr('Toutes') : n + ' ' + tr('activités');
    bubAct.setAttribute('aria-label', tr('Activité') + (nm ? ' : ' + nm : '')); // la pastille n'a ni lettre ni nom : le nom reste pour les lecteurs d'écran
    badgeEl.textContent = ''; // pastille(s) .dot standard de l'app, couleur de donnée de l'activité (R16) ; une par activité affichée
    var dots = st.acts.filter(function (a) { return isOn(a.id); }), nd = Math.min(8, dots.length), top = nd > 4 ? Math.ceil(nd / 2) : 0; // 8 activités au plus par compte ; à partir de 5 : deux rangées régulières (5 = 3 + 2, 8 = 4 + 4). Un compte qui en a davantage : les 8 premières seulement, les autres restent dans le pop-up des mesures
    var r1 = el('span', 'otDotRow'), r2 = top ? el('span', 'otDotRow') : null;
    dots.slice(0, nd).forEach(function (a, i) { var d = el('i', 'dot'); d.style.background = a.color || ''; (r2 && i >= top ? r2 : r1).appendChild(d); });
    badgeEl.appendChild(r1); if (r2) badgeEl.appendChild(r2);
    freqLab(timeBtn, '1' + st.scale); timeBtn.setAttribute('aria-label', tr('Fréquence') + ' : ' + tr(SCALES.filter(function (c) { return c[0] === st.scale; })[0][1])); /* une seule lettre (J S P A), comme TradingView */
  }
  function applySel() { // après un changement d'activités affichées
    prepare(); renderBubble(); if (band && band.classList.contains('on')) bandHtml(); if (st.sheet === 'act') actRefresh(); if (st.sheet === 'par') parSheet(); draw();
  }
  function setAct(id) { st.acts.forEach(function (a) { st.off[a.id] = a.id !== id; }); applySel(); }
  function togAct(id) { var sel = !st.off[id]; st.lastAct = id; if (sel && nShown() === 1 && !st.sc[id]) { applySel(); return; } st.off[id] = sel; applySel(); } // choisir / retirer l'activité sans toucher à ses pôles ni secteurs ; au moins une donnée reste affichée
  function bandHtml() {
    band.textContent = ''; band.setAttribute('data-k', 'act');
    st.acts.forEach(function (a) {
      var b = el('button', 'otBandItem' + (st.off[a.id] ? '' : ' on')), bd = el('i', 'dot'); b.type = 'button'; b.setAttribute('aria-pressed', st.off[a.id] ? 'false' : 'true');
      bd.style.background = a.color || ''; b.appendChild(bd); b.appendChild(el('span', null, a.name)); b.addEventListener('click', function () { togAct(a.id); }); band.appendChild(b);
    });
  }
  function showBand() { band.classList.add('on'); var fq = band.getAttribute('data-k') === 'freq', g = document.getElementById('tabbarGraph'); if (g) g.classList.toggle('freqOpen', fq); if (fq) return; if (wrap) wrap.classList.add('bandOn'); if (g) g.classList.add('bandHide'); } // fréquence : la barre prend la place de l'activité et de la mesure, la cellule fréquence reste ; activités : la rangée entière disparaît // la rangée du bas se masque pendant que la barre est déroulée
  function closeBand() { if (band) band.classList.remove('on'); if (wrap) wrap.classList.remove('bandOn'); var g = document.getElementById('tabbarGraph'); if (g) { g.classList.remove('bandHide'); g.classList.remove('freqOpen'); } }
  function bindAct() { // appui long 500 ms (annulé au-delà de 10 px) = barre de puces : on glisse pour choisir, on touche pour surligner 2, 3 ou toutes ; simple toucher = feuille du bas
    var tm = null, lp = false, dn = false, sx = 0, mv = false;
    function pick(x) { var c = band.children, best = -1, bd = 1e9; for (var i = 0; i < c.length; i++) { var r = c[i].getBoundingClientRect(), d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0; if (d < bd) { bd = d; best = i; } } if (best < 0 || !st.acts[best]) return; if (!(nShown() === 1 && oneShown() === st.acts[best])) setAct(st.acts[best].id); }
    bubAct.addEventListener('pointerdown', function (e) { dn = true; lp = false; mv = false; sx = e.clientX; window.clearTimeout(tm); tm = window.setTimeout(function () { lp = true; bandHtml(); showBand(); }, 500); });
    document.addEventListener('pointermove', function (e) { if (!dn) return; if (!lp && Math.abs(e.clientX - sx) > 10) { window.clearTimeout(tm); mv = true; } if (lp) pick(e.clientX); });
    function fin() { if (!dn) return; dn = false; window.clearTimeout(tm); if (lp) lp = false; else if (!mv) actSheet(); }
    document.addEventListener('pointerup', fin); document.addEventListener('pointercancel', function () { dn = false; window.clearTimeout(tm); lp = false; });
    bubAct.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  function bindPill() { // une seule mesure (Chrono) : la bulle ne se glisse plus, un toucher ouvre la feuille
    pill.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
    pill.addEventListener('click', function () { modLibrary(); }); // un toucher ouvre directement la Bibliothèque des modèles
  }
  function setParam(v) {
    window.setTimeout(renderSeg, 0);
    st.param = v || null; st.pi = Math.max(0, options().indexOf(st.param));
    if (st.param) { st.vparam = st.param; prepare(); } st.ptw = st.param && hasData(st.param) ? 1 : 0; renderPill(); kick(); // une mesure sans valeur : le graphique garde ses traits (aucune courbe inventée)
  }

  // ---------- Feuilles du bas (exception décidée par Émilien le 7 déc. 2026 pour les paramètres du graphique) : titre centré, ✕ en haut à droite, gros bouton en bas, aucune poignée ----------
  function buildSheet() {
    if (sheet) return;
    dim = el('div', 'otDim'); dim.addEventListener('click', function () { if (Date.now() - (st.sheetAt || 0) < 350) return; closeSheet(); }); // le clic qui suit l'ouverture (relâchement du doigt) ne ferme pas la feuille
    sheet = el('div', 'otSheet cmpGlass cmpSheet'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true');
    var head = el('div', 'cmpSheetHead'); shTitle = el('span', 'cmpSheetTitle otSheetTitle');
    var x = TMT.ui && TMT.ui.closeBtn ? TMT.ui.closeBtn(closeSheet, tr('Fermer')) : el('button', 'cmpClose'); x.classList.add('cmpSheetX');
    if (!(TMT.ui && TMT.ui.closeBtn)) { x.type = 'button'; x.setAttribute('aria-label', tr('Fermer')); x.addEventListener('click', closeSheet); }
    head.appendChild(shTitle); head.appendChild(x);
    shBody = el('div', 'cmpSheetBody otSheetBody'); shFoot = el('div', 'otSheetFoot');
    sheet.appendChild(head); sheet.appendChild(shBody); sheet.appendChild(shFoot);
    document.body.appendChild(dim); document.body.appendChild(sheet);
    kbWatch();
  }
  // Clavier du téléphone (23 déc. 2026) : la feuille monte au-dessus du clavier (--otKb, la même variable que la Discussion) et le champ touché se cale en haut de la zone visible, avec ses propositions dessous. iOS/Android : visualViewport ; app native : événements keyboardWillShow/DidShow/WillHide.
  var kbH = 0, kbNat = 0, kbBase = 0, kbW = 0;
  function kbPlace(el) { // met le champ en haut de la zone visible de la feuille (la liste de propositions reste dessous)
    if (!el || !shBody || !sheet.contains(el) || kbH <= 0) return;
    var srch = /scSrchIn/.test(el.className); if (srch) shBody.scrollTop = 0; // recherche : on part de la place naturelle du champ (juste sous les variables) et on ne défile que du strict nécessaire
    var r = el.getBoundingClientRect(), b = shBody.getBoundingClientRect(); var bas = window.innerHeight - kbH, besoin = /scSrchIn/.test(el.className) ? 188 + 8 : 0, d = 0; // UNE seule position : on ne défile que du strict nécessaire (champ entier + au moins 3 propositions au-dessus du clavier), puis on ne bouge plus à la frappe
    if (r.bottom + besoin > bas) d = r.bottom + besoin - bas; if (r.top - d < b.top + 8) d = r.top - b.top - 8; if (d) shBody.scrollTop += d; kbList();
  }
  function kbList() { // la liste de propositions prend l'espace restant entre le champ et le clavier (elle défile)
    var ls = sheet && sheet.querySelector('.scSrchList'); if (!ls) return;
    if (kbH <= 0) { ls.style.maxHeight = ''; ls.style.height = ''; return; }
    var top = ls.getBoundingClientRect().top, bas = window.innerHeight - kbH; var hh = Math.max(188, Math.floor(bas - top - 8)) + 'px'; ls.style.maxHeight = hh; ls.style.height = hh; // hauteur FIXE : filtrer ne change plus la mise en page, le champ ne bouge pas
  }
  function kbApply() {
    var vv = window.visualViewport, h = kbNat;
    if (!h && vv) { if (window.innerWidth !== kbW) { kbW = window.innerWidth; kbBase = 0; } if (kbH <= 0) kbBase = Math.max(kbBase, window.innerHeight, vv.height); h = kbBase - vv.height > 120 || document.documentElement.classList.contains('kbOpen') ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0; }
    if (!sheet || !sheet.classList.contains('on')) h = 0;
    if (h === kbH) return; kbH = h; if (h <= 0) kbList();
    document.documentElement.style.setProperty('--otKb', h + 'px'); document.documentElement.classList.toggle('otKbOn', h > 0);
    var sg = segEl && segEl.getBoundingClientRect(), segB = sg && sg.height ? sg.bottom : (segEl && segEl.classList.contains('hidden') && plot ? plot.getBoundingClientRect().top + (st.segH || 48) : 0), top = Math.max(24, segB ? Math.ceil(segB) + 16 : 0); /* pilule cachée (prévision) : sa place reste celle du bas de la pilule en analyse */ document.documentElement.style.setProperty('--otTop', top + 'px'); // jamais plus haut que le sélecteur Lignes | Barres (ni que la zone sûre) : 16 px de marge, propre à la feuille Bibliothèque
    if (h > 0) { var fo = document.activeElement; [0, 120, 320, 600, 900].forEach(function (d) { window.setTimeout(function () { kbPlace(fo); }, d); }); }
  }
  var kbOn = false;
  function kbWatch() {
    if (kbOn) return; kbOn = true;
    var vv = window.visualViewport; if (vv) { vv.addEventListener('resize', kbApply); vv.addEventListener('scroll', kbApply); }
    window.addEventListener('keyboardWillShow', function (e) { kbNat = Math.round((e && e.keyboardHeight) || 0); kbApply(); });
    window.addEventListener('keyboardDidShow', function (e) { kbNat = Math.round((e && e.keyboardHeight) || 0); kbApply(); });
    window.addEventListener('keyboardWillHide', function () { kbNat = 0; kbApply(); });
    sheet.addEventListener('transitionend', function (e) { if (e.target === sheet && kbH > 0 && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && sheet.contains(document.activeElement)) kbPlace(document.activeElement); }); // la feuille a fini de monter : position et hauteur de liste recalculées une dernière fois
    sheet.addEventListener('focusin', function (e) { var t = e.target; if (!/^(INPUT|TEXTAREA)$/.test(t.tagName)) return; [0, 250, 500, 800].forEach(function (d) { window.setTimeout(function () { if (document.activeElement === t) kbPlace(t); }, d); }); });
  }
  function showSheet(kind, title, nodes, foot) {
    buildSheet(); closeBand(); if (kind !== 'n' && !(disc && disc.open && disc.mode === 'lib' && (kind === 'par' || kind === 'mod'))) discReset();
    var keep = st.sheet === kind ? shBody.scrollTop : 0;
    st.sheet = kind; sheet.classList.toggle('otActSheet', kind === 'act' || ((kind === 'par' || kind === 'time') && st.mode !== 'P')); sheet.classList.toggle('otSrchSheet', kind === 'act' || kind === 'par'); shTitle.classList.remove('otTitleSearch'); shTitle.textContent = title; shBody.textContent = ''; shFoot.textContent = '';
    var bib = kind === 'par' || kind === 'mod' || kind === 'rev'; sheet.classList.toggle('otBib', bib || kind === 'n'); if (!bib) bibBar(null); bibN(bib); // la Bibliothèque (et la page d'un modèle) monte aux 3/4 de l'écran et porte le N de la Discussion seule ; le N de la barre des volets (page Graphique) a, lui, Discussion | Réglages
    dim.classList.toggle('otDimClear', kind === 'mod'); // modèles : le graphique reste lisible derrière la feuille (chaque frappe le redessine)
    nodes.forEach(function (n) { shBody.appendChild(n); }); if (bib) shBody.appendChild(bibDock()); (foot || []).forEach(function (n) { shFoot.appendChild(n); });
    shFoot.classList.toggle('hidden', !foot || !foot.length);
    if (!sheet.classList.contains('on')) st.sheetAt = Date.now();
    sheet.classList.add('on'); document.documentElement.classList.add('otSheetOpen'); dim.classList.add('on'); shBody.scrollTop = keep;
    if (kind === 'mod') { kick(); window.setTimeout(kick, 320); }
  }
  var bibBarEl = null, dockEl = null;
  function bibDock() { if (!dockEl) { dockEl = el('div', 'otBibDock'); if (shBody) shBody.appendChild(dockEl); } return dockEl; } // « Afficher » et le N sont DANS la page des Modèles (le corps de la feuille) : ils glissent avec elle, rien n'est fixe au-dessus
  function bibBar(label, check, fn, violet) { // bouton du bas, à GAUCHE du N : même forme que le bouton « Bibliothèque » (verre, bords arrondis) ; label null = masqué
    if (!bibBarEl) { bibBarEl = el('button', 'otBibBar cmpGlass'); bibBarEl.type = 'button'; bibDock().insertBefore(bibBarEl, bibDock().firstChild); }
    bibBarEl.textContent = ''; bibBarEl.classList.toggle('on', !!label); bibBarEl.classList.toggle('cmpGlass', !violet); bibBarEl.classList.toggle('cmpBtn', !!violet); bibBarEl.classList.remove('cmpBtnInactif'); if (!label) return;
    if (check === 'plus') bibBarEl.appendChild(el('b', null, '+'));
    bibBarEl.appendChild(el('span', null, label)); bibBarEl.onclick = fn;
  }
  function closeAll() { discReset(); st.sheet = ''; bibN(false); bibBar(null); if (sheet) { sheet.classList.remove('on'); document.documentElement.classList.remove('otSheetOpen'); dim.classList.remove('on'); } }
  var bibNEl = null;
  function bibN(on) { // N de la Discussion DANS la Bibliothèque (tel qu'avant le 27 déc.) : flottant au-dessus d'elle, la Discussion seule, aucun réglage du graphique ; même icône que la barre des volets
    if (on && !bibNEl) {
      bibNEl = el('button', 'otBibN'); bibNEl.type = 'button'; bibNEl.setAttribute('aria-label', tr('Noèsis'));
      var src = document.getElementById('tabbarAi'), ic = src && src.querySelector('svg'); if (ic) { var w = el('span', 'otBibNIc'); w.innerHTML = ic.outerHTML.split('tabAiHole').join('bibAiHole'); bibNEl.appendChild(w); }
      bibNEl.addEventListener('click', function () { discToggle(); }); bibDock().appendChild(bibNEl);
    }
    if (bibNEl) bibNEl.classList.toggle('on', !!on); document.documentElement.classList.toggle('otBibOpen', !!on);
  }
  // Deux N distincts. (A) dans la Bibliothèque : glisse vers la Discussion seule, points Modèles | Discussion. (B) N de la barre des volets sur le Graphique : Discussion | Réglages (la courbe choisie).
  var disc = null;
  function discBuild(mode, names) { // crée (une fois) la coque et refait les points du mode demandé
    if (!disc) { disc = { open: false, page: 0, busy: false, mode: mode, reg: el('div', 'otDiscPage otRegPage hidden'), host: el('div', 'otDiscPage hidden'), dotBox: el('div', 'otDiscDots hidden'), dots: [], tag: null, bound: false }; sheet.appendChild(disc.host); sheet.appendChild(disc.reg); disc.reg.appendChild(el('div', 'otRev')); sheet.appendChild(disc.dotBox); }
    disc.mode = mode; disc.dotBox.textContent = ''; disc.dots = [];
    names.forEach(function (n, k) { var d = el('button', 'goalsDotBtn'); d.type = 'button'; d.setAttribute('aria-label', tr(n)); d.appendChild(el('span', 'goalsDot')); d.addEventListener('click', function () { if (disc.mode === 'lib' || k === 0 || revAny()) discSlide(k); }); disc.dotBox.appendChild(d); disc.dots.push(d); });
    if (!disc.bound && TMT.slidePager) { disc.bound = true; TMT.slidePager({ zone: sheet, neighbor: function (dir) { if (!disc.open || disc.busy) return null; var t = disc.page + dir; if (t < 0 || t > (disc.mode === 'lib' ? 1 : (revAny() ? 1 : 0))) return null; return { cur: pageEl(disc.page), nb: pageEl(t), host: sheet, start: function () { if (disc.mode === 'n' && t === 1) regShow(); }, commit: function () { discSet(t); } }; } }); }
  }
  function discHead(p) { // barre du haut : (A) la recherche des modèles ou le sélecteur de discussion ; (B) le sélecteur de discussion ou le titre des réglages
    if (!disc || !disc.open) return; disc.page = p;
    if (disc.mode === 'lib') { if (p === 1 && !disc.saved) disc.saved = [].slice.call(shTitle.childNodes); } // l'en-tête de la page de gauche (recherche ou nom du modèle) est gardé tel quel
    while (shTitle.firstChild) shTitle.removeChild(shTitle.firstChild); shTitle.classList.add('otTitleSearch');
    if (disc.mode === 'lib') { if (p === 1) shTitle.appendChild(disc.tag); else { (disc.saved || []).forEach(function (n) { shTitle.appendChild(n); }); disc.saved = null; } }
    else if (p === 0) shTitle.appendChild(disc.tag); else { var mm = !mqOn() && revM(); if (mm) { var ti = el('input', 'scTitle'); ti.type = 'text'; ti.value = mm.nom || ''; ti.placeholder = tr('Nom du modèle'); ti.maxLength = 60; ti.setAttribute('aria-label', tr('Nom du modèle')); ti.setAttribute('autocomplete', 'off'); ti.spellcheck = false; ti.addEventListener('change', function () { mm.nom = ti.value.trim() || mm.nom; ti.value = mm.nom; revTouch(true); }); shTitle.appendChild(ti); } else shTitle.appendChild(el('span', 'otRegTitle', mqOn() ? tr('Réglages du graphique') : tr('Paramètres du modèle'))); } // le nom du modèle est le TITRE (touchez-le pour le modifier)
    disc.dots.forEach(function (d, k) { d.classList.toggle('on', k === p); });
  }
  function discToggle() { // (A) le N de la Bibliothèque : glisse vers la Discussion ; on revient par le balayage inverse ou le point ; retoucher le N (page de gauche) ferme
    if (disc && disc.open && disc.mode === 'n') { if (disc.page === 1) discSlide(0); return; } // page de droite (hors Bibliothèque) : le N posé dans la page, à droite d'« Enregistrer », ramène à la Discussion
    if (!TMT.discussionNoesis || !sheet || (st.sheet !== 'par' && st.sheet !== 'mod' && st.sheet !== 'rev')) return;
    if (disc && disc.open && disc.mode === 'n') discReset();
    discBuild('lib', ['Modèles', 'Discussion']);
    if (disc.open && disc.page === 0) { discReset(); return; }
    if (!disc.open) { disc.open = true; disc.tag = TMT.discussionNoesis.mount(disc.host).tag; disc.dotBox.classList.remove('hidden'); disc.dots.forEach(function (d, k) { d.classList.toggle('on', k === 0); }); }
    discSlide(1);
  }
  function openN() { // (B) le N de la barre des volets, sur le Graphique
    if (!TMT.discussionNoesis) return;
    if (st.sheet === 'par' || st.sheet === 'mod' || st.sheet === 'rev') return; // dans la Bibliothèque, le N est celui de la Bibliothèque
    if (st.sheet === 'n') { closeSheet(); return; }
    st.mq = null; st.mqM = null; showSheet('n', '', [], null); shBody.classList.add('hidden');
    discBuild('n', ['Discussion', 'Réglages']);
    disc.open = true; disc.page = 0; disc.tag = TMT.discussionNoesis.mount(disc.host).tag; disc.host.classList.remove('hidden'); disc.reg.classList.add('hidden'); disc.dotBox.classList.toggle('hidden', !revAny()); // les points n'existent que s'il y a une page à droite
    discHead(0);
  }
  function pageEl(p) { return disc.mode === 'lib' ? (p ? disc.host : shBody) : (p === 1 ? disc.reg : disc.host); }
  function regFill() { // page Réglages (B) : le MÊME éditeur que la page de modification d'un modèle ; sans courbe choisie, une invitation
    var box = disc.reg.firstChild; revPanel();
    if (!revM() && revL().length > 1 && TMT.revenuPanneau) { // plusieurs modèles, aucune croix collée : une section par modèle, ses paramètres tels que dans la Bibliothèque (lecture seule ; pour modifier, choisir un seul modèle)
      box.classList.remove('hidden'); box.textContent = '';
      revL().forEach(function (m) { var sec = el('div', 'otRevSec'), hd = el('div', 'otRevSecH'), body = el('div'), s0 = m.donnees.revenu.scenarios[0].sources[0]; hd.appendChild(TMT.ui.pastille('activite', s0 ? revCol(s0) : REV_GRIS)); hd.appendChild(el('span', null, m.nom || tr('Modèle'))); sec.appendChild(hd); sec.appendChild(body); box.appendChild(sec); revOv = m; try { TMT.revenuPanneau.render(body); } finally { revOv = null; } });
    } else if (!revM()) { box.classList.remove('hidden'); box.textContent = ''; box.appendChild(el('p', 'otNote', tr('Choisis une courbe sur le graphique : un seul modèle à la fois.'))); }
  }
  function regShow() { regFill(); if (revM()) { bibBar(mqOn() ? tr('Valider') : tr('Appliquer aux objectifs'), false, mqOn() ? mqValider : revApply, true); disc.reg.appendChild(bibBarEl); bibBarEl.classList.add('otRegBar'); bibN(true); disc.reg.appendChild(bibNEl); revBtn(); } } // page Réglages : contenu, « Enregistrer » et N appartiennent à la page ; posés AVANT le glissement pour arriver avec elle
  function discSet(p) {
    if (disc.mode === 'lib') { shBody.classList.toggle('hidden', p === 1); disc.host.classList.toggle('hidden', p !== 1); discHead(p); return; }
    disc.host.classList.toggle('hidden', p !== 0); disc.reg.classList.toggle('hidden', p !== 1); discHead(p);
    if (p === 1) regShow(); else { if (bibBarEl && bibBarEl.parentNode === disc.reg) { bibBarEl.classList.remove('otRegBar'); bibDock().insertBefore(bibBarEl, bibDock().firstChild); bibBar(null); } regNBack(); }
  }
  function regNBack() { if (bibNEl && disc && bibNEl.parentNode === disc.reg) { bibDock().appendChild(bibNEl); bibNEl.classList.remove('on'); if (st.sheet === 'n') document.documentElement.classList.remove('otBibOpen'); } } // le N posé dans la page Réglages retourne dans son bloc (caché hors Bibliothèque)
  function discSlide(p) { // même glissement que le balayage de l'app : les deux pages se déplacent ensemble
    if (!disc || !disc.open || disc.busy || p === disc.page) return;
    var cur = pageEl(disc.page), nb = pageEl(p), dir = p > disc.page ? 1 : -1, cr = cur.getBoundingClientRect(), hr = sheet.getBoundingClientRect(), w = cr.width + 16, ease = 'transform .28s cubic-bezier(.22,.8,.3,1)';
    disc.busy = true; if (disc.mode === 'n' && p === 1) regShow(); nb.classList.remove('hidden');
    nb.style.cssText += ';position:absolute;left:' + (cr.left - hr.left) + 'px;top:' + (cr.top - hr.top) + 'px;width:' + cr.width + 'px;height:' + cr.height + 'px;pointer-events:none;transform:translateX(' + dir * w + 'px);';
    sheet.style.overflowX = 'hidden'; void nb.offsetWidth;
    void sheet.offsetWidth;
    cur.style.transition = ease; nb.style.transition = ease; cur.style.transform = 'translateX(' + (-dir * w) + 'px)'; nb.style.transform = 'translateX(0)';
    window.setTimeout(function () {
      [cur, nb].forEach(function (v) { v.style.transition = ''; v.style.transform = ''; }); ['position', 'left', 'top', 'width', 'height', 'pointerEvents'].forEach(function (k) { nb.style[k] = ''; });
      sheet.style.overflowX = ''; cur.classList.add('hidden'); disc.busy = false; discSet(p);
    }, 300);
  }
  function discReset() { if (disc && disc.open) { if (disc.mode === 'lib' && disc.page === 1 && disc.saved) { disc.page = 0; discHead(0); } disc.open = false; disc.page = 0; disc.dotBox.classList.add('hidden'); disc.host.classList.add('hidden'); disc.reg.classList.add('hidden'); shBody.classList.remove('hidden'); if (bibBarEl && bibBarEl.parentNode === disc.reg) { bibBarEl.classList.remove('otRegBar'); bibDock().insertBefore(bibBarEl, bibDock().firstChild); } regNBack(); if (TMT.discussionNoesis) TMT.discussionNoesis.unmount(); } }
  document.addEventListener('click', function (e) { var n = st.shown && e.target && e.target.closest ? e.target.closest('#tabbarAi') : null; if (n) { e.preventDefault(); e.stopPropagation(); openN(); } }, true); // sur le Graphique, le N ouvre sa Discussion ici (avant le pop-up général)
  function closeSheet() { discReset(); if (st.sheet === 'mod') { scRevert(); kick(); parSheet(); return; } if (st.sheet === 'rev') { revDiscard(); st.revSnapM = null; st.revSnap = null; prepare(); kick(); parSheet(); return; } st.sheet = ''; bibN(false); bibBar(null); if (sheet) { sheet.classList.remove('on'); document.documentElement.classList.remove('otSheetOpen'); dim.classList.remove('on'); } }
  function cta(label, cls, fn) { var b = el('button', 'cmpBtn otCta ' + cls, label); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function slider(label, min, max, step, get, set, suffix) { // composant unique .cmpSlider (css/composants.css) : valeur en violet à droite
    var w = el('div', 'cmpSlider'), head = el('div', 'cmpSliderHead'), val = el('span', 'cmpSliderVal', fmt(get()) + suffix);
    head.appendChild(el('span', 'otSliderLabel', label)); head.appendChild(val); w.appendChild(head);
    if (set) { var r = el('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = get(); r.setAttribute('aria-label', label); r.addEventListener('input', function () { var v = Number(r.value); set(v); val.textContent = fmt(v) + suffix; }); w.appendChild(r); }
    return w;
  }

  // Feuille Activités (16 déc. 2026, Émilien) : recherche en haut (activité, pôle ou secteur, par mot-clé) ; en dessous, une case par activité (deux rangées, 6 cases au plus à l'écran, la 7e en glissant) ;
  // case choisie = pleine de la couleur de l'activité, nom transparent ; puis les pôles de la dernière activité touchée (nuance de leur rang), flèche à droite = secteurs. Tout se choisit à plusieurs.
  var asx = null; // morceaux de la feuille ouverte, mis à jour sur place (la recherche garde le clavier)
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function catsOf(id) { return st.cats[id] || []; }
  function loadCats() {
    return Promise.all(st.acts.map(function (a) {
      if (st.cats[a.id]) return null;
      return TMT.api('GET', '/api/activities/' + a.id + '/goals/categories').then(function (d) { st.cats[a.id] = ((d && d.categories) || []).filter(function (c) { return c.inScope !== false; }); }).catch(function () { st.cats[a.id] = []; });
    })).then(function () { if (st.sheet === 'act') actRefresh(); });
  }
  function scOf(id) { return st.sc[id] || (st.sc[id] = { p: {}, s: {}, l: {} }); }
  function scClean(id) { var s = st.sc[id]; if (s && !Object.keys(s.p).length && !Object.keys(s.s).length) delete st.sc[id]; }
  function selPole(a, c) { // toucher un pôle : le choisir / le retirer, sans toucher à ses secteurs ; ses secteurs s'affichent dans la 3e section
    st.lastAct = a.id; st.lastPole = { act: a.id, key: c.key };
    var s = scOf(a.id); if (s.p[c.key]) { delete s.p[c.key]; } else { s.p[c.key] = 1; s.l[c.key] = c.label; }
    scClean(a.id); if (!nShown()) st.off[a.id] = false; applySel(); // choisir un pôle ne choisit pas l'activité ; il en reste toujours au moins une à l'écran
  }
  function selSec(a, c, x) { // toucher un secteur : le choisir / le retirer, sans toucher au pôle ni aux autres secteurs
    st.lastAct = a.id;
    var s = scOf(a.id);
    if (s.s[x.key]) delete s.s[x.key]; else { s.s[x.key] = 1; s.l[x.key] = x.label; }
    scClean(a.id); if (!nShown()) st.off[a.id] = false; applySel();
  }
  function svgEl(tag, attrs) { var n = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); }); return n; }
  function tileEl(a, on, odd, click) { // a = { id, name, color } : activité, pôle ou secteur (même case)
    var b = el('button', 'otTile' + (on ? ' on' : '') + (odd ? ' odd' : '')); b.type = 'button'; b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.setAttribute('aria-label', a.name);
    if (!on) { b.appendChild(el('span', 'otTileName', a.name)); } // non choisie : fond plein, nom en blanc, aucun contour
    else { b.style.borderColor = a.color || ''; // case pleine de la couleur de l'activité, nom découpé dans la couleur (on voit le fond à travers)
      var svg = svgEl('svg', { 'class': 'otTileSvg', width: '100%', height: '100%' }), id = 'otm' + (a.mid || a.id), mk = svgEl('mask', { id: id, maskUnits: 'userSpaceOnUse', x: '0', y: '0', width: '100%', height: '100%' }), tx = svgEl('text', { x: '50%', y: '50%', 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: 'black' });
      mk.appendChild(svgEl('rect', { width: '100%', height: '100%', rx: '12', fill: 'white' })); tx.textContent = a.name; mk.appendChild(tx); svg.appendChild(mk);
      svg.appendChild(svgEl('rect', { width: '100%', height: '100%', rx: '12', fill: a.color || 'white', mask: 'url(#' + id + ')' })); b.appendChild(svg);
    }
    b.addEventListener('click', click || function () { togAct(a.id); });
    return b;
  }
  function fitTiles(box) { // noms trop longs : coupés par « … » dans les cases pleines (le texte SVG ne se coupe pas seul)
    if (!box.querySelectorAll) return;
    Array.prototype.forEach.call(box.querySelectorAll('.otTileSvg text'), function (t) { var w = t.ownerSVGElement.getBoundingClientRect().width - Number(t.ownerSVGElement.getAttribute('data-pad') || 16), s = t.textContent; if (!w || !t.getComputedTextLength) return; while (s.length > 1 && t.getComputedTextLength() > w) { s = s.slice(0, -1); t.textContent = s + '…'; } });
  }
  function renderTiles() {
    var box = asx.tiles, n = st.acts.length; box.textContent = '';
    box.className = 'otTiles';
    st.acts.forEach(function (a, i) { box.appendChild(tileEl(a, !st.off[a.id], false)); });
    window.requestAnimationFrame(function () { fitTiles(box); });
  }
  function renderPoles() { // 2e et 3e sections : les pôles de la dernière activité touchée, puis les secteurs du dernier pôle touché (deux niveaux indépendants : toucher une autre activité change les pôles, pas les secteurs)
    var box = asx.poles, a = null; box.textContent = '';
    st.acts.forEach(function (x) { if (x.id === st.lastAct) a = x; }); if (!a) return;
    var cs = catsOf(a.id), s = st.sc[a.id];
    function sec(label, tiles) { box.appendChild(el('div', 'otSep')); box.appendChild(el('div', 'otLabel', tr(label))); box.appendChild(tiles); }
    if (cs.length) {
      var pt = el('div', 'otTiles');
      cs.forEach(function (c, i) { var col = (TMT.poleColor && a.color ? TMT.poleColor(a.color, i) : a.color) || ''; pt.appendChild(tileEl({ id: c.key, mid: 'p' + a.id + '_' + i, name: c.label, color: col }, !!(s && s.p[c.key]), false, function () { selPole(a, c); })); });
      sec('Pôles', pt);
    }
    var lp = st.lastPole, la = null, lc = null, li = 0;
    if (lp) { st.acts.forEach(function (x) { if (x.id === lp.act) la = x; }); if (la) catsOf(la.id).forEach(function (c, i) { if (c.key === lp.key) { lc = c; li = i; } }); }
    if (la && lc && (lc.secteurs || []).length) {
      var ls = st.sc[la.id], col2 = (TMT.poleColor && la.color ? TMT.poleColor(la.color, li) : la.color) || '', xt = el('div', 'otTiles');
      lc.secteurs.forEach(function (x) { xt.appendChild(tileEl({ id: x.key, mid: 's' + la.id + '_' + x.key, name: x.label, color: col2 }, !!(ls && ls.s[x.key]), false, function () { selSec(la, lc, x); })); });
      sec('Secteurs', xt);
    }
    window.requestAnimationFrame(function () { fitTiles(box); });
  }
  function renderResults() {
    var box = asx.results, q = norm(st.q).trim(), n = 0; box.textContent = '';
    st.acts.forEach(function (a) {
      var hit = function (label, path, onTap, sel, col) { var r = el('button', 'otResRow' + (sel ? ' on' : '')), d = el('i', 'dot'); r.type = 'button'; d.style.background = col || ''; r.appendChild(d); var t = el('span', 'otResName', label); r.appendChild(t); if (path) r.appendChild(el('span', 'otResPath', path)); r.addEventListener('click', onTap); box.appendChild(r); n++; };
      if (norm(a.name).indexOf(q) >= 0) hit(a.name, '', function () { togAct(a.id); }, !st.off[a.id], a.color);
      catsOf(a.id).forEach(function (c, i) {
        var col = (TMT.poleColor && a.color ? TMT.poleColor(a.color, i) : a.color) || '', s = st.sc[a.id];
        if (norm(c.label).indexOf(q) >= 0) hit(c.label, a.name, function () { selPole(a, c); }, !!(s && s.p[c.key]), col);
        (c.secteurs || []).forEach(function (x) { if (norm(x.label).indexOf(q) >= 0) hit(x.label, a.name + ' › ' + c.label, function () { selSec(a, c, x); }, !!(s && (s.s[x.key] || s.p[c.key])), col); });
      });
    });
    if (!n) box.appendChild(el('p', 'otNote', tr('Aucun résultat')));
  }
  function actRefresh() { if (!asx) { actSheet(); return; } actPaint(); }
  function actPaint() {
    var q = norm(st.q).trim(); asx.results.classList.toggle('hidden', !q); asx.browse.classList.toggle('hidden', !!q);
    if (q) renderResults(); else { renderTiles(); renderPoles(); }
  }
  function headSearch(val, label, onInput, ph) { // même recherche que la Communauté : loupe à gauche, verre, coins ronds
    var wrapS = el('div', 'otSearchWrap'), input = el('input', 'otSearch'), ic = svgEl('svg', { 'class': 'communitySearchIcon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    ic.appendChild(svgEl('circle', { cx: '11', cy: '11', r: '7' })); ic.appendChild(svgEl('path', { d: 'M20 20l-3.5-3.5' }));
    input.type = 'text'; input.placeholder = tr(ph || 'Rechercher'); input.value = val; input.setAttribute('aria-label', label); input.setAttribute('autocomplete', 'off'); input.setAttribute('enterkeyhint', 'search');
    input.addEventListener('input', function () { onInput(input.value); });
    wrapS.appendChild(ic); wrapS.appendChild(input); return { wrap: wrapS, input: input };
  }
  function actSheet() {
    var root = el('div', 'otAS'), results = el('div', 'otResults hidden'), browse = el('div', 'otBrowse'), tiles = el('div', 'otTiles'), poles = el('div', 'otPoles');
    var hs = headSearch(st.q, tr('Rechercher une activité, un pôle ou un secteur'), function (v) { st.q = v; actRefresh(); }), wrapS = hs.wrap, input = hs.input;
    browse.appendChild(el('div', 'otLabel', tr('Activités'))); browse.appendChild(tiles); browse.appendChild(poles); root.appendChild(results); root.appendChild(browse);
    var rst = el('button', 'otOpt otReset', tr('Réinitialiser')); rst.type = 'button'; rst.addEventListener('click', resetSel);
    asx = { root: root, input: input, results: results, browse: browse, tiles: tiles, poles: poles };
    if (!st.lastAct || !st.acts.some(function (a) { return a.id === st.lastAct; })) { var one = oneShown(); st.lastAct = one ? one.id : (st.acts[0] && st.acts[0].id); }
    showSheet('act', '', [root], [rst]); // « Comparer » retiré d'ici (16 déc. 2026) : ira dans les paramètres, à l'étape suivante
    shTitle.textContent = ''; shTitle.classList.add('otTitleSearch'); shTitle.appendChild(wrapS);
    actPaint(); loadCats();
  }

  // Feuille Temps : réglages PROVISOIRES (en mémoire, aucune plage de dates : le zoom les remplace)
  function setScale(k) { st.scale = k; st.tls = clampLs(!st.model && uniAx() ? Math.log({ J: 35, S: 100, P: 380, A: 2900 }[k] || 100) : st.tls); /* analyse : à chaque fréquence, une largeur d'ouverture où les traits sont distincts (P1 à P13 pour la Période) */ st.selBar = null; st.cross = null; if (st.param === 'chrono' || revAny()) prepare(); renderBubble(); kick(); } // la fréquence règle la valeur de chaque point ; le zoom de l'axe des dates ne bouge pas
  function timeSheet() { // Fréquence : pop-up centré, même format que celui des mesures (✕ en haut à droite) : les 4 fréquences, puis le pas (facultatif, aucun par défaut ; retoucher le pas choisi le désélectionne)
    if (st.sheet === 'time') { closeSheet(); return; }
    closeBand(); freqSheet();
  }
  function freqSheet() {
    var f = el('div', 'otStyle');
    SCALES.forEach(function (c) { var b = el('button', 'otOpt' + (st.scale === c[0] ? ' on' : '')); freqLab(b, '1' + c[0]); b.setAttribute('aria-label', tr(c[1])); b.type = 'button'; b.setAttribute('aria-pressed', st.scale === c[0] ? 'true' : 'false'); b.addEventListener('click', function () { st.mfq = c[0]; setScale(c[0]); freqSheet(); }); f.appendChild(b); });
    showSheet('time', tr('Fréquence'), [el('div', 'otLabel', tr('Fréquence')), f]);
  }
  // ---------- Modèles (22 déc. 2026, « Simulation boucle ») : un modèle = des variables sur mesure { nom, formule } calculées mois par mois (boucle.js), sans date. Plusieurs modèles peuvent être tracés ensemble : chacun montre sa courbe choisie. ----------
  var TONES = ['var(--purple)', 'var(--text)', 'var(--text-light)'], DASHES = ['', '7 5', '2 5'];
  function scVal(x) { return ((x.donnees && x.donnees.scenarios) || []).some(function (y) { return Object.keys(y.valeurs || {}).length > 0; }); }
  function scVue(x) { var d = x.donnees || {}; return !!d.freq && !scVal(x) && (d.variables || []).some(function (v) { return v.src && v.src.d === 'temps'; }); } // modèle de réglages (ex. « Feuille de temps ») : il règle le graphique du Temps, il ne le remplace pas
  function scSync() { var l = (st.scenes || []).filter(function (x) { return !scVue(x); }); st.model = l.length ? l : null; segSync(); st.cross = null; st.selBar = null; if (st.loaded && lanes) prepare(); revPanel(); } // le tracé reprend les séries du modèle (ou redevient celui d'avant)
  function vueCourante() { return { freq: st.scale, style: st.cstyle === 'B' ? 'B' : 'L' }; } // les réglages du graphique à cet instant
  function vueApplique(m) { // ouvrir un modèle applique ses réglages au graphique ; la personne peut ensuite les changer sans toucher au modèle (seul « Afficher » les enregistre)
    var d = m && m.donnees; if (!d || !d.freq) return;
    if (d.style === 'L') st.cstyle = 'L'; else if (d.style === 'B') st.cstyle = 'B';
    st.selBar = null; st.cross = null; st.vfix = null; setScale(d.freq); renderSeg();
  }
  function scIs(x, m) { return x === m || (!!m.id && x.id === m.id); }
  function scPut(m) { st.scenes = st.scenes || []; var k = -1, first = !st.scenes.length; st.scenes.forEach(function (x, i) { if (scIs(x, m)) k = i; }); if (k >= 0) st.scenes[k] = m; else st.scenes.push(m); scSync(); if (first && !scVue(m)) { var bs = TMT.scenarios.baseDe(m), fq = { J: 'J', S: 'S', P: 'P', M: 'P', A: 'A' }[bs] || 'P'; if (st.scale !== fq) setScale(fq); var hz = fq === 'P' ? 13 * 28 / 1.12 : 24 * TMT.scenarios.BASE_J[bs]; /* Période : environ 1 an à l'ouverture (P1 à P13 lisibles) */ st.tls = clampLs(Math.log(hz * 1.12)); st.ttr = Math.min(hz * 1.05, Math.exp(st.tls) * .96); } /* premier modèle : l'échelle laisse voir toute sa durée dans la Prévision */ } // un modèle se trace en Prévision (à droite d'aujourd'hui) : la vue s'y place
  function scDrop(m) { st.scenes = (st.scenes || []).filter(function (x) { return !scIs(x, m); }); scSync(); }
  function scRevert() { // les modèles tracés reviennent à leur version enregistrée ; un modèle jamais enregistré disparaît du tracé
    st.scenes = (st.scenes || []).map(function (x) { return x.id ? (st.modeles || []).filter(function (y) { return y.id === x.id; })[0] || null : null; }).filter(Boolean); scSync();
  }
  function modLoad() { return TMT.api('GET', '/api/objectifs/modeles').then(function (d) { st.modeles = Array.isArray(d) ? d : []; tgMigre(); }).catch(function () { st.modeles = st.modeles || []; }).then(scRevert); }
  // ---------- Scénarios de revenu (27 déc. 2026) : le modèle fournit des lignes (une par source, ou une par scénario) au moteur existant ; ce bloc n'ajoute que les cibles, les noms au bout des lignes et les points glissables ----------
  var RVU = TMT.revenu, REV_GRIS = 'var(--text-light)', REV_TIRETS = ['', '6 4', '2 4', '8 3 2 3'], revEl = null, revTm = 0;
  function rv() { return st.rev || (st.rev = { sc: 0, src: null }); }
  function revL() { return (st.model || []).filter(function (m) { return m.donnees && m.donnees.revenu; }); } // les modèles de revenu choisis dans la Bibliothèque
  function revAny() { return revL().length > 0; }
  function tgOn() { return revAny() || !!(st.model && st.model.length); } // cibles : tout modèle (de revenu ou ancien), unité = celle du modèle
  var revOv = null; // page Réglages à plusieurs modèles : le modèle dont on dessine la section (lecture seule)
  function revM1() { var l = revL(); return l.length === 1 && st.model.length === 1 ? l[0] : null; }
  function revM() { if (revOv) return revOv; if (st.mqM && st.sheet === 'n') return st.mqM; return revM1(); } // Modifier avec plusieurs modèles : le temps du flux, seul le modèle de la courbe visée est « le modèle » (les autres restent affichés, inchangés)
  function mqModelOf() { var m1 = revM1(); if (m1) return m1; var p = st.crossPt, mt = p && p.lid != null ? /^rm(\d+)_/.exec(String(p.lid)) : null; return mt ? (revL()[+mt[1]] || null) : null; } // UN seul modèle choisi = on le modifie ; deux ou plus = comparaison (aucun bouton Détail / Comparer)
  function revUnit() { var l = revL(); if (!l.length && st.model && st.model[0]) return libU(st.model[0]); return l.length && l[0].donnees.revenu.unite === 'h' ? 'h' : '$'; }
  function revD() { var m = revM(); return m ? m.donnees.revenu : null; }
  function revSc() { var r = revD(); if (!r) return null; var v = rv(); v.sc = cl(v.sc, 0, r.scenarios.length - 1); return r.scenarios[v.sc]; }
  function revSrc() { var s = revSc(); if (!s) return null; var id = rv().src; for (var i = 0; i < s.sources.length; i++) if (s.sources[i].id === id) return s.sources[i]; return s.sources[0] || null; }
  function revActNom(x) { var a = (st.allActs || []).filter(function (q) { return String(q.id) === String(x.act); })[0]; return a ? a.name : tr('Activité'); }
  var revCatsMem = {};
  function revCats(act, then) { // pôles et secteurs d'une activité (mis en mémoire) ; then() quand la liste arrive
    var k = String(act), c = revCatsMem[k]; if (c && c.list) return c.list; if (!c) { c = revCatsMem[k] = { list: null }; TMT.api('GET', '/api/activities/' + k + '/goals/categories').then(function (d) { c.list = ((d && d.categories) || []).filter(function (q) { return q.inScope !== false; }); prepare(); kick(); revPanel(); }).catch(function () { c.list = []; }); } return null;
  }
  function revCol(x) { if (x.act == null) return REV_GRIS; var a = (st.allActs || []).filter(function (q) { return String(q.id) === String(x.act); })[0], col = (a && a.color) || 'var(--purple)';
    if (x.cat && a) { var L = revCats(x.act); if (L) L.forEach(function (p, i) { if (String(p.key) === String(x.cat) || (p.secteurs || []).some(function (s) { return String(s.key) === String(x.cat); })) col = (TMT.poleColor && TMT.poleColor(a.color, i)) || col; }); } return col; }
  function revKind(x) { if (x.act == null || !x.cat) return 'activite'; var L = revCats(x.act), k = 'activite'; if (L) L.forEach(function (p) { if (String(p.key) === String(x.cat)) k = 'pole'; else if ((p.secteurs || []).some(function (s) { return String(s.key) === String(x.cat); })) k = 'secteur'; }); return k; } // niveau de la source : activité, pôle ou secteur
  function revStyle(L) { return (L.dash ? ';stroke-dasharray:' + L.dash : '') + (L.w ? ';stroke-width:' + L.w : '') + (L.op != null ? ';opacity:' + L.op : ''); }
  var TGK = 'tmtCiblesGraphique';
  function tgAll() { try { var a = JSON.parse(window.localStorage.getItem(TGK) || '[]'); return Array.isArray(a) ? a.filter(function (g) { return g && isFinite(g.montant); }) : []; } catch (e) { return []; } }
  function tgSave(a) { try { window.localStorage.setItem(TGK, JSON.stringify(a)); } catch (e) { /* stockage refusé : les cibles restent en mémoire */ } }
  function rvF() { return revAny() && modAx() ? ({ J: 1 / 7, S: 1, P: 4, A: 365.25 / 7 }[st.scale] || 1) : 1; } // les flux (revenus, coûts, heures) sont calculés PAR SEMAINE ; l'axe les affiche par jour, semaine, période (4 semaines) ou année (365,25 / 7) : simple multiplication, aucun recalcul du modèle ; stocks et taux ne se convertissent pas
  function tgBase(g) { return g.b != null ? g.b : g.montant; } // valeur de la cible PAR SEMAINE (les anciennes cibles étaient en semaine)
  function tgList() { var u = revUnit(); return tgAll().filter(function (g) { return g.u === u; }).map(function (g) { return Object.assign({}, g, { montant: tgBase(g) * rvF() }); }); } // la valeur d'une cible suit la fréquence affichée // une cible vaut pour tous les modèles affichés de la même unité
  function tgMigre() { // les cibles qui étaient DANS un modèle deviennent des cibles du graphique (une fois, sans doublon) ; le modèle n'en garde plus
    var a = tgAll(), ch = false; (st.modeles || []).forEach(function (m) {
      var r = m.donnees && m.donnees.revenu; if (!r || !Array.isArray(r.cibles) || !r.cibles.length) return;
      r.cibles.forEach(function (c) { var u = r.unite === 'h' ? 'h' : '$'; if (!a.some(function (g) { return g.u === u && g.montant === c.montant && g.nom === (c.nom || ''); }) && a.length < 40) a.push({ id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nom: c.nom || '', montant: c.montant, u: u }); });
      r.cibles = []; ch = true; if (m.id) TMT.api('PUT', '/api/objectifs/modeles/' + m.id, { nom: m.nom, donnees: { variables: [], revenu: r, rat: m.donnees.rat } }).catch(function () { /* repris au prochain chargement */ });
    }); if (ch) tgSave(a);
  }
  function tgAsk(v0) { // le « + » de la croix : petit pop-up centré (composant TMT.ui.confirm : ✕ en haut à droite, bouton principal violet) pour entrer la VALEUR EXACTE de la cible, préremplie avec la valeur de la croix
    if (!TMT.ui || !TMT.ui.confirm) return;
    TMT.ui.confirm(tr('Valeur de la cible') + (modUnit() ? ' (' + modUnit() + ')' : ''), { ok: tr('Ajouter'), input: { value: String(Math.round(v0 * 100) / 100).replace('.', ','), inputMode: 'decimal', label: tr('Valeur de la cible') } }).then(function (txt) {
      if (txt === false || txt == null) return; var v = parseFloat(String(txt).replace(/\s/g, '').replace(',', '.')); if (!isFinite(v)) return;
      var g = tgAdd(v); if (g) { st.cross = null; st.crEdit = false; st.tgAuto = false; st.tgSel = g.id; tgToast(tr('Cible ajoutée')); schedule(); } else tgToast(tr('8 cibles au plus'));
    });
  }
  function tgAdd(v) { var a = tgAll(); if (a.filter(function (g) { return g.u === revUnit(); }).length >= 8) return null; var g = { id: 'g' + Date.now().toString(36), nom: tr('Cible'), montant: Math.round(v * 100) / 100, b: v / rvF(), u: revUnit() }; a.push(g); tgSave(a); return g; }
  var tgToastEl = null, tgToastTm = 0;
  function tgToast(txt) { // message court (le même verre que la bulle de la barre d'ajout des tâches), au-dessus du bouton du bas
    if (!plot) return; if (!tgToastEl) { tgToastEl = el('p', 'otToast tasksToast cmpGlass hidden'); tgToastEl.setAttribute('role', 'status'); plot.appendChild(tgToastEl); }
    tgToastEl.textContent = txt; tgToastEl.classList.remove('hidden'); window.clearTimeout(tgToastTm); tgToastTm = window.setTimeout(function () { tgToastEl.classList.add('hidden'); }, 1800);
  }
  function tgDel(id) { tgSave(tgAll().filter(function (g) { return g.id !== id; })); if (st.tgSel === id) st.tgSel = null; schedule(); }
  function revCibleMax() { var m = 0; tgList().forEach(function (c) { m = Math.max(m, c.montant); }); return m; }
  function exDays(srcs, td) { var o = []; srcs.forEach(function (x) { (x.pts || []).forEach(function (q) { o.push(q[0] - td); }); (x.loc || []).forEach(function (e) { o.push(e.j - td - e.w, e.j - td, e.j - td + e.w); }); }); return o; } // jours échantillonnés en plus du pas de 7 jours : les valeurs posées restent exactes sur la courbe
  function revenuInto(by) {
    var td = st.today, L = revL(), un = !!revM1();
    function lane(id, name, col, f, x, end, ex) { var ds = {}, pts = [], d; for (d = 0; d <= end; d += 7) ds[d] = 1; (ex || []).forEach(function (e) { e = Math.round(e); if (e >= 0 && e <= end) ds[e] = 1; }); Object.keys(ds).map(Number).sort(function (a, b) { return a - b; }).forEach(function (k) { pts.push({ y: 0, d: k, own: f(td + k), id: null }); }); by[id] = Object.assign({ id: id, name: name, color: col, ann: {}, pr: pts, tot: pts.length, kind: 'mod', fn: f }, x || {}); } // fn : la valeur de la ligne à un jour (repère de lecture)
    var ne = {}, exG = []; L.forEach(function (m) { exG = exG.concat(exDays(m.donnees.revenu.scenarios[0].sources, td)); }); // les mêmes jours pour toutes les lignes : aucune ligne ne tombe à 0 entre deux échantillons d'une autre
    var rk = {}; // règle d'Émilien (31 déc.) : modèles d'une MÊME activité classés par valeur à droite : le plus négatif en rouge, le plus positif en vert, ceux du milieu à la couleur de l'activité ; à partir de 4 modèles, le milieu se distingue par l'épaisseur
    if (!un && L.length > 1) { var grp = {}, dv = Math.max(0, Math.round(st.tr || 0)); L.forEach(function (m, mi) { var r = m.donnees.revenu, x0 = r.scenarios[0].sources[0], key = x0 && x0.act != null ? String(x0.act) : 'ext'; (grp[key] = grp[key] || []).push({ mi: mi, v: RVU.total(r, r.scenarios[0], td + dv, td, true) * rvF() }); });
      Object.keys(grp).forEach(function (k) { var g = grp[k].sort(function (a, b) { return a.v - b.v; }); g.forEach(function (e, i) { rk[e.mi] = g.length < 2 ? null : i === 0 ? { c: 'var(--danger)' } : i === g.length - 1 ? { c: 'var(--good)' } : { c: '', w: g.length >= 4 ? MID_W[Math.min(i - 1, MID_W.length - 1)] : 0 }; }); }); }
    L.forEach(function (m, mi) {
      var r = m.donnees.revenu, r0 = m.donnees, v = rv(), end = Math.min(3650, Math.max(730, RVU.fin(r) - td) + 365), sc = un ? revSc() : r.scenarios[0], sel = un ? revSrc() : null;
      if (un) {
        sc.sources.forEach(function (x) {
          var col = revCol(x), dash = '', on = sel && sel.id === x.id;
          lane('rv' + x.id, x.nom || tr('Source'), col, function (j) { return RVU.valeur(r, x, j, td) * rvF(); }, { rvId: x.id, dash: dash, w: on ? 3 : 2, op: on ? 1 : .65, lab: x.nom || revActNom(x) || m.nom || '' }, end, exG);
          if (x.decl != null) lane('rvd' + x.id, (x.nom || '') + ' (' + tr('déclaré') + ')', col, function (j) { return j < x.decl ? 0 : RVU.valeur(r, x, j, td) * rvF(); }, { w: 1.5 }, end);
        });
        if (sc.sources.length > 1) lane('rvt', tr('Total'), sc.sources[0] ? revCol(sc.sources[0]) : REV_GRIS, function (j) { return RVU.total(r, sc, j, td) * rvF(); }, { w: 1.3, lab: tr('Total') }, end, exG);
      } else {
        var x0 = sc.sources[0], rt = null, col = rt ? revCol(rt) : x0 ? revCol(x0) : REV_GRIS, key = rt ? (rt.act != null ? String(rt.act) : 'ext') : x0 && x0.act != null ? String(x0.act) : 'ext', k = ne[key] = (ne[key] || 0), lid = 'rm' + mi + '_' + (m.id || 'n');
        ne[key]++; // une même activité : tirets différents pour distinguer ses modèles
        var rr = rk[mi]; lane(lid, m.nom || tr('Modèle'), rr && rr.c ? rr.c : col, function (j) { return RVU.total(r, sc, j, td, true) * rvF(); }, { rvId: lid, w: rr && rr.w ? rr.w : 2.4, lab: m.nom || '' }, end, exG); // aucun pointillé pour distinguer un modèle (le pointillé est réservé aux secteurs) // rvId : on peut toucher la ligne d'un modèle pour y poser le repère de lecture
      }
    });
  }
  function revOverlay(c) { // cibles du graphique (pointillé jaune, nom, valeur à l'axe, franchissement) au-dessus du tracé, jamais grisées
    var o = '', rows = chRows(c.c, true), td = st.today, y, y00 = c.yS(0); if (y00 >= c.yT && y00 <= c.Lc) o += '<line x1="' + c.pL + '" y1="' + y00 + '" x2="' + c.xR + '" y2="' + y00 + '" style="stroke:var(--text)" stroke-width="1.2" opacity=".55"/>';
    st.tgHits = []; var wT = c.W - c.xR - 2;
    tgList().forEach(function (g) { // cibles du graphique : ligne horizontale jaune, nom à gauche, valeur sur l'axe des ordonnées ; la courbe qui la franchit y est marquée (période)
      y = c.yS(g.montant); if (y < c.yT || y > c.Lc) return; var sel = st.tgSel === g.id; st.tgHits.push({ id: g.id, y: y });
      o += '<line x1="' + c.pL + '" y1="' + y + '" x2="' + c.xR + '" y2="' + y + '" style="stroke:' + TGC + '" stroke-width="1" opacity="' + (sel ? .95 : .7) + '" stroke-dasharray="3 3"/><text x="' + (c.pL + 4) + '" y="' + (y - 5) + '" style="fill:' + TGC + '" font-size="11">' + esc(g.nom || tr('Cible')) + '</text>';
      if (wT > 12) o += '<rect class="otTagBg" x="' + (c.xR + 2) + '" y="' + (y - 8) + '" width="' + wT + '" height="16" rx="4" style="stroke:' + TGC + '" stroke-width="1"/><text x="' + (c.xR + 2 + wT / 2) + '" y="' + (y + 3.5) + '" style="fill:' + TGC + '" font-size="10" text-anchor="middle">' + esc(hh(g.montant)) + '</text>';
      c.L2.forEach(function (Lk, k) {
        if (!(Lk.L.rvId || Lk.L.id === 'rvt')) return;
        for (var i = 1; i < rows.length; i++) { var a = rows[i - 1].v[k] || 0, b = rows[i].v[k] || 0; if (a < g.montant && b >= g.montant) { var t = (g.montant - a) / (b - a), x = rows[i - 1].x + t * (rows[i].x - rows[i - 1].x); if (x >= c.pL && x <= c.xR) o += crDot(x, y, Lk.L.color) ; break; }
        }
      });
    });
    return o;
  }
  var CHSTEP = { J: 1, S: 10, P: 31, A: 380 };
  function snapD(day) { // la période de la fréquence la plus proche d'un jour de l'axe (début du palier), en jours depuis aujourd'hui
    var t = (st.today + Math.round(day)) * DAY, a = bucketStart(t), b = bucketStart(a + (CHSTEP[st.scale] || 1) * DAY), r = Math.abs(t - a) <= Math.abs(b - t) ? a : b;
    return Math.max(0, Math.round(r / DAY) - st.today);
  }
  function crossOn() { return !!(st.crossPt && st.cross && st.cross.mod && isCH() && st.cstyle !== 'B'); } // croix affichée : graphique gelé, tout le tracé déplace la croix
  function tgYHit(x, y) { var t = st.crYTag; return !!(t && st.cross && st.cross.mod && tgOn() && x >= t.x && Math.abs(y - t.y) <= 22); } // le petit « + » à côté de l'étiquette de valeur (axe des ordonnées) : le toucher pose une cible à la valeur de la croix
  var STICK = 6, UNSTICK = 6; // 1 mm sur un iPhone = ~6 pt : à moins de 1 mm d'une courbe la croix s'y colle automatiquement ; au-delà elle s'en sépare (un seul seuil, Émilien, 30 déc. 2026)
  function vAtY(py) { return (geo.y0 - st.yo - (geo.yb || 0) - py) / geo.ppd; } // la valeur sous une ordonnée du tracé (inverse de yS)
  function nearLine(px, py, only) { // la courbe de modèle la plus proche d'un point du tracé : { id, dist } (distance au segment le plus proche)
    var best = null; chLines.forEach(function (L) { if (only != null && L.id !== only) return; for (var i = 1; i < L.p.length; i++) { var a = L.p[i - 1], b = L.p[i], dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy, t = q ? cl(((px - a[0]) * dx + (py - a[1]) * dy) / q, 0, 1) : 0, d = Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy)); if (!best || d < best.dist) best = { id: L.id, dist: d }; } }); return best;
  }
  function crossPlace(px, py) { // pose la croix là où l'on touche : collée si une courbe est à moins de STICK px, libre sinon
    var n0 = nearLine(px, py), x = cl(px, 6, geo.xR);
    if (n0 && n0.dist <= STICK) st.cross = { mod: true, d: snapD(dayAt(x)), lid: n0.id };
    else st.cross = { mod: true, d: dayAt(x), v: vAtY(cl(py, geo.yTop, geo.Lc)), lid: null };
    st.crEdit = false;
  }
  function crossDrag(q, dx, dy) { // le doigt déplace la croix (relatif) : libre, elle suit le doigt ; collée, elle suit la courbe dans le temps et ne se décolle que si l'on tire de UNSTICK px
    var cr = st.cross, p = st.crossPt; if (!cr || !p) return;
    if (cr.lid != null) {
      q.px = cl(q.px + dx, 6, geo.xR); q.pull += dy;
      if (Math.abs(q.pull) > UNSTICK) { cr.skip = cr.lid; cr.lid = null; q.px = p.x; q.py = cl(p.y + q.pull, geo.yTop, geo.Lc); cr.d = dayAt(q.px); cr.v = vAtY(q.py); }
      else cr.d = snapD(dayAt(q.px));
    } else {
      q.px = cl(q.px + dx, 6, geo.xR); q.py = cl(q.py + dy, geo.yTop, geo.Lc); cr.d = dayAt(q.px); cr.v = vAtY(q.py);
      var n1 = nearLine(q.px, q.py); if (cr.skip != null && !(n1 && n1.id === cr.skip && n1.dist <= STICK)) cr.skip = null; // une courbe qu'on vient de quitter ne recolle pas tant qu'on est encore dessus
      if (n1 && n1.dist <= STICK && n1.id !== cr.skip) { cr.lid = n1.id; cr.d = snapD(dayAt(q.px)); q.pull = 0; }
    }
    kick();
  }
  function revTap(x, y) { // Lignes : un toucher choisit la ligne d'une cible ou retire la croix ; la croix se pose par un appui long immobile (bindGestures)
    if (!isCH() || st.cstyle === 'B') return false;
    var tg = null, td2 = 12; (st.tgHits || []).forEach(function (h) { var d = Math.abs(h.y - y); if (d < td2) { td2 = d; tg = h; } });
    if (tg && !st.cross && tgOn()) { st.tgSel = tg.id; schedule(); return true; } // toucher la ligne d'une cible la choisit (✕ rouge pour la retirer)
    if (st.tgSel) { st.tgSel = null; schedule(); }
    if (st.cross) { st.cross = null; st.crEdit = false; schedule(); return true; }
    return true;
  }
  function revTouch(final) { var m = revM(); if (!m) return; if (final) prepare(); else lanes = buildLanes(false).lanes; kick(); revBtn(); } // pendant un geste l'échelle verticale reste figée ; au relâchement elle se recalcule
  function revSaveNow(m) { window.clearTimeout(revTm); revTm = window.setTimeout(function () { if (m.sav) { revSaveNow(m); return; } m.sav = 1; TMT.api(m.id ? 'PUT' : 'POST', '/api/objectifs/modeles' + (m.id ? '/' + m.id : ''), { nom: m.nom, donnees: { variables: [], revenu: m.donnees.revenu, rat: m.donnees.rat } }).then(function (res) { if (res && res.id && !m.id) m.id = res.id; if (m.id) { st.modeles = st.modeles || []; var cp = JSON.parse(JSON.stringify({ id: m.id, nom: m.nom, donnees: m.donnees })), k = -1; st.modeles.forEach(function (z, i) { if (z.id === m.id) k = i; }); if (k >= 0) st.modeles[k] = Object.assign({}, st.modeles[k], cp); else st.modeles.push(cp); } }).catch(function () { /* l'écran garde la version locale */ }).then(function () { m.sav = 0; }); }, 50); }
  function revPanel() { var m = revM(); if (m && st.revSnapM !== m) { revDiscard(); st.revSnapM = m; st.revSnap = revSnapOf(m); } else if (!m) { revDiscard(); st.revSnapM = null; st.revSnap = null; } if (TMT.revenuPanneau) { var tg = st.sheet === 'rev' && revBoxEl ? revBoxEl : (disc && disc.reg ? disc.reg.firstChild : null); if (tg) { if (mqOn()) mqRender(tg); else TMT.revenuPanneau.render(tg); } } revBtn(); }
  var revBoxEl = null;
  function revDelete() { var m = revM(); if (!m || !m.id) return; TMT.ui.confirm(tr('Supprimer ce modèle ?'), { ok: tr('Supprimer'), danger: true }).then(function (ok) { if (!ok) return; TMT.api('DELETE', '/api/objectifs/modeles/' + m.id).then(function () { scDrop(m); st.rev = { sc: 0, src: null }; closeAll(); prepare(); kick(); modLoad(); }); }); } // supprime le modèle, toujours après confirmation maison
  function revSnapOf(m) { return JSON.stringify([m.nom, m.donnees.revenu, m.donnees.rat || null]); }
  function revDiscard() { var m = st.revSnapM; if (m && st.revSnap != null) { var q = JSON.parse(st.revSnap); m.nom = q[0]; m.donnees.revenu = q[1]; if (q[2]) m.donnees.rat = q[2]; else delete m.donnees.rat; } } // sans « Enregistrer », rien n'est gardé
  function revDirty() { var m = revM(); return !!m && (!m.id || st.revSnap != null) && (!m.id || st.revSnap != null && revSnapOf(m) !== st.revSnap); }
  function revCopy() { var m = revM(); if (!m) return; var c = JSON.parse(JSON.stringify({ nom: m.nom + ' (' + tr('copie') + ')', donnees: m.donnees })); c.id = null; (st.scenes || []).slice().forEach(function (z) { scDrop(z); }); st.rev = { sc: 0, src: null }; st.vfix = null; scPut(c); prepare(); kick(); revPanel(); } // une variante = une copie d'un modèle avec d'autres valeurs
  function revBtn() { // croix collée à une courbe : le bouton blanc « Modifier » remplace Bibliothèque, fréquence et N (le « + » reste) ; sinon les boutons normaux ; « Enregistrer » n'est plus dans la barre du bas
    if (!pill) return; var dirty = revDirty(), mf = mqOk(), nm = pill.querySelector('.otMeasureName'), bg = document.getElementById('tabbarGraph'); if (bg) bg.classList.toggle('modifOn', mf);
    
    if (bibBarEl && ((disc && disc.open && disc.mode === 'n' && disc.page === 1) || st.sheet === 'rev')) { bibBarEl.classList.toggle('cmpBtnInactif', mqOn() ? !mqChanged() : !dirty); }
  }
  var REV_VN = [['clients', 'Clients au départ', 'pers.'], ['prix', 'Prix par client et par mois', '$'], ['couts', 'Coûts fixes par mois', '$'], ['g', 'Croissance par mois', '%']];
  function revApply() { // « Appliquer aux objectifs » : écrit les variables (V1 à V4) et la relation des sources PRÉSENTES du modèle dans le stockage des sources (rien n'est jamais supprimé), puis enregistre le modèle
    var m = revM(); if (!m || !revDirty()) return; var r = revD(), sc = revSc(), un = revUnit(), puts = [];
    sc.sources.forEach(function (x) { if (x.act == null || !x.f) return; var v = RVU.varsDe(r, x); puts.push(TMT.api('PUT', '/api/objectifs/sources/variables', { activityId: String(x.act), cat: x.cat || '', variables: REV_VN.map(function (q) { return { nom: tr(q[1]), unite: q[2], valeur: v[q[0]] }; }), relation: { formule: 'V1 × (1 + V4 / 100)^t × V2 − V3', unite: un }, uniteModele: un })); });
    Promise.all(puts).then(function () { revCommit(); }).catch(function (e) { tgToast((e && e.message) || tr('Enregistrement impossible.')); });
  }
  function revCommit() { var m = revM(); if (!m || !revDirty()) return; st.revSnap = revSnapOf(m); revSaveNow(m); revBtn(); kick(); }
  // ---------- « Modifier » (croix collée à une courbe) : questions écrites d'avance dans la Discussion, puis le tableau à droite (page Réglages) ----------
  // Résultat visé = le TOTAL du modèle à la date de la croix ; les variables choisies se répartissent à proportions égales (un même facteur) pour l'atteindre ; la relation ne change jamais ; une ligne corrigée à la main ne bouge plus et les autres se réajustent. Seules les sources calculées (variables) sont proposées : une source tracée à points n'a pas de variable.
  var MQV = { clients: ['Clients', ''], prix: ['Prix', '$'], couts: ['Coûts', '$'], g: ['Croissance', '%'] };
  function mqOk() { var p = st.crossPt; return !!(p && p.lid != null && st.cross && st.cross.mod && st.cstyle !== 'B' && isCH() && mqModelOf() && st.sheet !== 'n'); }
  function mqOn() { return !!(st.mq && st.mq.rows && disc && disc.open && disc.mode === 'n' && st.sheet === 'n'); }
  function mqDateLabel(j) { var t = j * DAY, d = new Date(t), lg = 'fr'; try { lg = document.documentElement.lang || 'fr'; } catch (e) { /* repli */ }
    if (st.scale === 'A') return tr('l’année') + ' ' + d.getUTCFullYear();
    if (st.scale === 'S') return tr('la semaine') + ' ' + numPer(t);
    if (st.scale === 'P') return tr('la période') + ' ' + numPer(t);
    var f = d.toLocaleDateString(lg, { weekday: st.scale === 'J' ? 'long' : undefined, day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); return tr('le') + ' ' + f; }
  function mqVars(r, x, j) { return RVU.varsDe(r, Object.assign({}, x, { ov: Object.assign({}, x.ov, (RVU.locDe(x, j) || {}).ov) })); }
  function mqTotal(mq, s) { var r = revD(), sc = revSc(), td = st.today, tot = 0;
    sc.sources.forEach(function (x) { var mine = mq.rows.filter(function (q) { return q.x === x; }); if (!mine.length) { tot += RVU.valeur(r, x, mq.j, td); return; } var ov = mqVars(r, x, mq.j); mine.forEach(function (q) { var d = RVU.VARS[q.k]; ov[q.k] = (q.man || s == null) ? q.apres : cl(q.avant * s, d[1], d[2]); }); tot += RVU.formule(r, x, ov, mq.j, td); });
    return tot; }
  function mqSolve(mq) { // résolution numérique (recherche d'un changement de signe puis dichotomie) sur UN facteur commun des variables non corrigées à la main
    var free = mq.rows.filter(function (q) { return !q.man; }); mq.msg = ''; if (!free.length) return;
    var f = function (s) { return mqTotal(mq, s) - mq.V; }, prev = f(0), s0 = 0, best = null, i, s, cur, a, b, k;
    for (i = 1; i <= 600; i++) { s = 30 * i / 600; cur = f(s);
      if (prev === 0 || prev * cur < 0) { a = s0; b = s; for (k = 0; k < 50; k++) { var mid = (a + b) / 2; if (f(a) * f(mid) <= 0) b = mid; else a = mid; } var root = (a + b) / 2; if (best == null || Math.abs(root - 1) < Math.abs(best - 1)) best = root; }
      prev = cur; s0 = s; }
    if (best == null) { free.forEach(function (q) { q.apres = q.avant; }); mq.msg = 'hors'; return; }
    free.forEach(function (q) { var d = RVU.VARS[q.k]; q.apres = Math.round(cl(q.avant * best, d[1], d[2]) * 100) / 100; });
  }
  function mqChanged() { return !!(st.mq && st.mq.rows && st.mq.rows.some(function (q) { return Math.abs(q.apres - q.avant) > 1e-9; })); }
  function mqStart() { // le bouton blanc « Modifier » : la Discussion s'ouvre, Noèsis pose ses questions (écrites d'avance, sans IA)
    if (!mqOk() || !TMT.discussionNoesis) return;
    var mqm = mqModelOf(), j0 = st.crossPt.d;
    openN(); if (!disc || !disc.open) return;
    st.mqM = mqm; var r = revD(), sc = revSc(), td = st.today, j = td + j0, calc = sc.sources.filter(function (x) { return x.f; }), un = revUnit();
    var mq = st.mq = { j: j, V: RVU.total(r, sc, j, td), srcs: [], rows: null, msg: '' }, D = TMT.discussionNoesis;
    if (!calc.length) { D.script({ q: tr('Aucune source de ce modèle n’a de variable à modifier.'), unit: '', onSend: function () {} }); return; }
    function fin(keys) { // construit le tableau, résout, charge la page Réglages et GLISSE vers elle (aucun message intermédiaire)
      mq.rows = []; mq.srcs.forEach(function (x) { var v = mqVars(r, x, j); keys.forEach(function (k) { if (v[k] != null) mq.rows.push({ x: x, k: k, avant: v[k], apres: v[k], man: false }); }); });
      mqSolve(mq); revPanel(); discSlide(1);
    }
    function qVars() {
      var ch = Object.keys(MQV).map(function (k) { return { id: k, label: tr(MQV[k][0]) + (MQV[k][1] ? ' (' + MQV[k][1] + ')' : '') }; });
      D.script({ q: tr('Quelle valeur change ?'), choices: ch, onSend: function (ks) { fin(ks); } });
    }
    function qSrc() {
      if (calc.length === 1) { mq.srcs = calc.slice(); qVars(); return; }
      D.script({ q: tr('Quelle source se modifie ?'), choices: calc.map(function (x) { return { id: x.id, label: x.nom || tr('Source') }; }), onSend: function (ids) { mq.srcs = calc.filter(function (x) { return ids.indexOf(x.id) >= 0; }); qVars(); } });
    }
    D.script({ top: true, q: tr('Quelle valeur voulez-vous') + ' ' + mqDateLabel(j) + ' ?', unit: un + ' / ' + perLab(), onSend: function (v) { mq.V = v / rvF(); qSrc(); } });
  }
  function mqRender(box) { // le tableau : MÊMES classes que le tableau des modèles (.scTable / .scRow / .scCell) ; le résultat visé est fixe en haut
    var mq = st.mq, un = revUnit(); box.classList.remove('hidden'); box.textContent = '';
    var top = el('div', 'otMqTop'); top.appendChild(el('span', 'otMqLab', tr('Résultat visé'))); top.appendChild(el('span', 'otMqVal', fmtA(mq.V * rvF()) + ' ' + un + ' / ' + perLab())); box.appendChild(top);
    var tab = el('div', 'scTable otMqTab'), hd = el('div', 'scRow scHeadRow'); ['Variable', 'Avant', 'Après'].forEach(function (t, i) { hd.appendChild(el('span', 'scCell ' + (i ? 'scNum scHead' : 'scName'), tr(t))); }); tab.appendChild(hd);
    var nom = function (x) { return x.nom || tr('Source'); };
    var qk = Object.keys(MQV), grp = null;
    mq.rows.slice().sort(function (a, b) { return mq.srcs.indexOf(a.x) - mq.srcs.indexOf(b.x); }).forEach(function (q) { // disposition « par source » : une ligne d'en-tête par source (pastille de sa couleur), puis ses variables avec leur badge V
      if (q.x !== grp) { grp = q.x; var gr = el('div', 'scRow scGroup'), gc = el('span', 'scCell scName'), dt = TMT.ui.pastille(revKind(q.x), revCol(q.x)); gc.appendChild(dt); gc.appendChild(document.createTextNode(nom(q.x))); gr.appendChild(gc); tab.appendChild(gr); }
      var row = el('div', 'scRow'), d = RVU.VARS[q.k];
      row.appendChild(TMT.scenarios.badge('V' + (qk.indexOf(q.k) + 1)));
      row.appendChild(el('span', 'scCell scName', tr(MQV[q.k][0]) + (MQV[q.k][1] ? ' (' + MQV[q.k][1] + ')' : '')));
      row.appendChild(el('span', 'scCell scNum', fmtA(q.avant)));
      var c = el('span', 'scCell scNum'), i = el('input', 'scIn'); i.type = 'text'; i.inputMode = 'decimal'; i.value = fmtA(q.apres); i.setAttribute('autocomplete', 'off'); i.setAttribute('aria-label', tr('Après') + ' : ' + nom(q.x) + ' ' + tr(MQV[q.k][0]));
      i.addEventListener('change', function () { var v = Number(String(i.value).replace(/\s/g, '').replace(',', '.')); if (!isFinite(v)) { i.value = fmtA(q.apres); return; } q.apres = Math.round(cl(v, d[1], d[2]) * 100) / 100; q.man = true; mqSolve(mq); mqRender(box); revBtn(); });
      c.appendChild(i); row.appendChild(c); tab.appendChild(row);
    });
    box.appendChild(tab);
    var tot = mqTotal(mq, null); if (mq.msg === 'hors' || Math.abs(tot - mq.V) > Math.max(.5, Math.abs(mq.V) * .005)) box.appendChild(el('p', 'otNote', mq.msg === 'hors' ? tr('Ce résultat ne peut pas être atteint avec ces valeurs.') : tr('Résultat obtenu') + ' : ' + fmtA(tot * rvF()) + ' ' + un + ' / ' + perLab()));
  }
  function mqValider() { // « avant → après » validé : les écarts s'écrivent à CETTE période seulement, comme avant ; une ligne corrigée à la main est marquée manuelle
    var mq = st.mq, r = revD(), w = CHSPAN[st.scale] || 1; if (!mq || !mq.rows || !mqChanged()) return;
    mq.rows.forEach(function (q) { if (Math.abs(q.apres - q.avant) < 1e-9) return; RVU.locPoser(r, q.x, mq.j, w, q.k, q.apres); var e = RVU.locDe(q.x, mq.j); if (e && q.man) e.man = 1; });
    st.mq = null; revTouch(true); revCommit(); st.mqM = null; closeSheet(); kick();
  }
  if (TMT.revenuPanneau) TMT.revenuPanneau.init({ st: function () { return st; }, rv: rv, model: revM, peutSuppr: function () { return !revOv && !!(revM() && revM().id); }, supprimer: revDelete, data: revD, sc: revSc, src: revSrc, col: revCol, kind: revKind, unit: revUnit, cats: revCats, copy: revCopy, touch: revTouch, acts: function () { return st.allActs || []; }, today: function () { return st.today; }, span: function () { return Math.exp(st.ls); }, redo: function () { revPanel(); }, dirty: revDirty, hh: function () { return hh; } });
  function tPeriodes(fq) { return function (k) { var j = (k + 1) * 30.4375; return fq === 'J' ? j : fq === 'S' ? j / 7 : fq === 'P' ? j / 28 : fq === 'A' ? j / 365.25 : k + 1; }; } // t : périodes écoulées depuis le début (aujourd'hui) à ce point mensuel, dans l'unité de la fréquence du modèle (mois par défaut)
  // Un modèle ne dessine RIEN lui-même : modelInto() lui fait fournir ses séries (valeur par date, à la fréquence affichée) au tracé des courbes datées du graphique (axes, zoom, sélection, Lignes/Barres)
  function perLab() { return { J: tr('j'), S: tr('sem.'), P: tr('période'), A: tr('an') }[st.scale] || tr('sem.'); }
  function modUnit() { if (revAny()) return revUnit() + ' / ' + perLab(); var m = st.model && st.model[0]; return m ? String(TMT.scenarios.uniteAff(m, st.scale) || '') : ''; }
  function modelInto(by) {
    var SC = TMT.scenarios;
    (st.model || []).forEach(function (m, mi) {
      var md = m.donnees || {}; if (md.revenu) { if (m === revL()[0]) revenuInto(by); return; } var base = SC.baseDe(m), hz = 24 * SC.BASE_J[base], rel = md.relation != null && String(md.relation).trim() !== '', plusieurs = st.model.length > 1;
      SC.liste(m).forEach(function (x, i) {
        var pts = [];
        if (rel) { var rr = SC.courbePas(m, i, { pasJ: SC.BASE_J[st.scale], uJ: SC.BASE_J[base], dLo: 0, dHi: hz, max: 500, aff: st.scale }); if (!rr.pts) return; rr.pts.forEach(function (q) { if (q.v != null && q.d <= hz + 1e-6) pts.push({ y: 0, d: Math.round(q.d), own: q.v, id: null }); }); }
        else { var nom = TMT.boucle.tracee(SC.vue(m, i)), r = SC.calcul(SC.vue(m, i)), sr = nom && r.series[nom]; if (!sr) return; var ds = TMT.boucle.dates(sr.length, new Date(st.today * DAY).toISOString().slice(0, 10)); sr.forEach(function (v, k) { if (v == null) return; var q = ds[k].split('-'); pts.push({ y: 0, d: Math.floor(Date.UTC(+q[0], +q[1] - 1, +q[2]) / DAY) - st.today, own: v, id: null }); }); }
        if (!pts.length) return;
        by['mod' + mi + '_' + i] = { id: 'mod' + mi + '_' + i, name: (plusieurs ? (m.nom || '') + ' · ' : '') + SC.etiq(x.nom), sc: x.nom, color: md.rat ? revCol(md.rat) : SC.TONE[x.nom] || TONES[(mi + i) % TONES.length], ann: {}, pr: pts, tot: pts.length, kind: 'mod' }; // « Rattaché à » : la courbe prend la couleur du pôle (tirets pour distinguer les scénarios d'un même modèle)
        by['mod' + mi + '_' + i].rvId = 'mod' + mi + '_' + i; // la croix peut se coller à la courbe d'un ancien modèle ; sa valeur est lue sur ses points (interpolation)
      });
    });
  }
  function modLibrary() { closeBand(); parSheet(); modLoad().then(function () { if (st.sheet === 'par') parSheet(); }); } // la coque s'ouvre tout de suite, les modèles arrivent ensuite // ouvre la Bibliothèque des modèles
  function modEdit(m) { // éditeur partagé (scenarios.js) : chaque frappe redessine le graphique ; l'unique bouton du bas enregistre le modèle et le trace sur le graphique
    var sc = TMT.scenarios, msg = el('div', 'otNote hidden'); var ratSeen = JSON.stringify(m.donnees.rat || null);
    function hasVal() { return ((m.donnees.variables || []).some(function (v) { return String(v.nom || '').trim(); }) || !!(m.donnees && m.donnees.freq)) && (!ed || ed.relationOk()); } // vide = analyse : un modèle s'enregistre avec ses variables, même sans valeur dans les scénarios // un modèle de réglages (avec fréquence) s'enregistre même sans valeurs
    function changed() { if (bibBarEl && st.sheet === 'mod') bibBarEl.classList.toggle('cmpBtnInactif', ed && ed.etape() === 1 ? !ed.unitsOk() : !hasVal()); var rk = JSON.stringify(m.donnees.rat || null); if (rk !== ratSeen) { ratSeen = rk; prepare(); } kick(); } // « Rattaché à » changé : les couleurs des courbes sont recalculées
    scPut(m); vueApplique(m); var ed = null, etapeBar = 0;
    function barre(n) { // la barre du bas suit l'étape : « Suivant » (étape 1), puis « Afficher » (étape 2)
      if (etapeBar === n && bibBarEl && bibBarEl.classList.contains('on')) { changed(); return; } etapeBar = n;
      if (n === 1) bibBar(tr('Suivant'), false, function () { if (ed.unitsOk()) ed.suivant(); }, true);
      else bibBar(tr('Appliquer aux objectifs'), false, function () {
        if (!hasVal()) return; // rien dans le tableau ou relation invalide : bouton grisé (R35)
        Object.assign(m.donnees, vueCourante()); // le modèle garde les réglages du graphique au moment de l'enregistrement
        TMT.api(m.id ? 'PUT' : 'POST', '/api/objectifs/modeles' + (m.id ? '/' + m.id : ''), sc.corps(m)).then(function (r) { scDrop(m); if (r && r.id) { r.donnees.lignes = undefined; scPut(r); } closeAll(); kick(); }).catch(function (e) { msg.textContent = (e && e.message) || tr('Enregistrement impossible.'); msg.classList.remove('hidden'); });
      }, true);
      changed();
    }
    var supp = m.id ? function () { TMT.ui.confirm(tr('Supprimer ce modèle ?'), { ok: tr('Supprimer'), danger: true }).then(function (ok) { if (ok) TMT.api('DELETE', '/api/objectifs/modeles/' + m.id).then(function () { scDrop(m); modLibrary(); }); }); } : null; // petite corbeille sous « + Variable » (une seule place)
    ed = sc.editor(m, changed, { supprimer: supp, titreHors: true, onEtape: function (n) { if (ed) { barre(n); entete(n); } } });
    var body = [ed.node, msg];
    showSheet('mod', '', body, null);
    function entete(n) { // page 1 d'un nouveau modèle : l'en-tête dit « Nouveau modèle » et le champ « Nom » est dans la page ; ensuite le nom prend la place de la recherche, à gauche de la croix
      shTitle.textContent = ''; shTitle.classList.add('otTitleSearch'); // titre ALIGNÉ À GAUCHE (✕ à droite), comme la Bibliothèque
      if (n === 1) shTitle.textContent = tr('Nouveau modèle'); else shTitle.appendChild(ed.titre);
    }
    entete(ed.etape()); barre(ed.etape());
  }
  function showScenario(m) { scPut(m); kick(); }
  function afficherModele(m) { closeAll(); if (m && m.id) { st.modeles = st.modeles || []; if (!st.modeles.some(function (x) { return x.id === m.id; })) st.modeles.push(m); } showScenario(m); } // « Ouvrir le modèle » (carte de la Discussion) : tout se ferme et le graphique montre le modèle // « Afficher au graphique » depuis la fenêtre Noèsis

  // Feuille Paramètres (toucher la mesure) : les valeurs de l'activité affichée pour cette mesure, une ligne par objectif. Prévision : curseurs (le tracé bouge en direct, en mémoire) ; Analyse : lecture seule.
  function paramRows() {
    var one = oneShown(), out = []; if (!one || !st.vparam) return out;
    var vm = st.valeurs[st.vparam] || {};
    st.items.forEach(function (o) { if (o.activity && o.activity.id === one.id && inScope(o) && vm[o.id] != null) out.push({ o: o, v0: vm[o.id] }); });
    out.sort(function (a, b) { return when(a.o) - when(b.o); });
    return out;
  }
  function curVal(r) { var d = st.draft[st.vparam]; return d && d[r.o.id] != null ? d[r.o.id] : r.v0; }
  function revMini(m) { // petit tracé d'un modèle de revenu : 24 mois de sa ligne (calcul local, jamais une saisie)
    var r = m.donnees.revenu, sc = r.scenarios[0], td = st.today, v = [], lo = 0, hi = 1, i, d;
    for (i = 0; i <= 24; i++) { var q = RVU.total(r, sc, td + Math.round(i * 30.4375), td, true); v.push(q); lo = Math.min(lo, q); hi = Math.max(hi, q); }
    var x0 = sc.sources[0], col = x0 ? revCol(x0) : REV_GRIS; d = v.map(function (q, k) { return (k ? 'L' : 'M') + (k * 100 / 24).toFixed(1) + ' ' + (52 - (q - lo) / (hi - lo) * 48).toFixed(1); }).join('');
    return '<svg viewBox="0 0 100 56" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" fill="none" stroke-width="2.4" vector-effect="non-scaling-stroke" style="stroke:' + esc(col) + '"/></svg>';
  }
  function libU(m) { if (m.donnees && m.donnees.revenu) return m.donnees.revenu.unite === 'h' ? 'h' : '$'; var u = String(TMT.scenarios.uniteAff(m, 'S') || '').trim().toLowerCase(); return u === '' || /^\$/.test(u) ? '$' : /^h/.test(u) ? 'h' : 'o:' + u; } // unité d'un modèle : $ ou heures (filtre) ; les autres unités d'anciens modèles ne se voient que dans « Toutes »
  function libOn(m) { return (st.scenes || []).some(function (x) { return scIs(x, m); }); }
  function libPick(m) { // le petit « + » : choisit ou retire un modèle de la comparaison ; un modèle d'une AUTRE unité retire d'abord ceux de l'unité précédente
    var du = false;
    if (libOn(m)) scDrop(m);
    else { var u = libU(m); (st.scenes || []).slice().forEach(function (x) { if (libU(x) !== u) { scDrop(x); du = true; } }); scPut(JSON.parse(JSON.stringify(m))); if (scVue(m)) vueApplique(m); }
    st.libMsg = du ? tr('Unité différente : l’ancienne sélection est retirée.') : '';
    st.rev = { sc: 0, src: null }; st.vfix = null; st.cross = null; prepare(); kick(); parSheet();
  }
  function revEdit(m) { // toucher la carte ailleurs que sur le « + » : le graphique montre ce modèle seul et ouvre ses réglages (la page Réglages du graphique, comme avant) ; aucune feuille nouvelle
    var one = (st.scenes || []).length === 1 && scIs(st.scenes[0], m);
    if (!one) { (st.scenes || []).slice().forEach(scDrop); scPut(JSON.parse(JSON.stringify(m))); }
    st.rev = { sc: 0, src: null }; st.vfix = null; st.cross = null; prepare(); closeAll(); kick(); revPanel();
    if (TMT.discussionNoesis) { openN(); discSlide(1); }
  }
  function modNodes() { // la Bibliothèque : le filtre d'unité (sous la recherche, « Toutes » par défaut), puis les modèles ; chaque carte = mini-graphique, titre, unité, et le petit « + » en haut à droite
    var n = [], q = norm(st.vq).trim(), SC = TMT.scenarios, u = st.libUnit === 'h' || st.libUnit === '$' ? st.libUnit : 'all', old = [], rev = [], LB = { all: 'Toutes', '$': '$ par semaine', h: 'Heures par semaine' };
    n.push(mesSeg([LB.all, LB['$'], LB.h], LB[u], function (o) { st.libUnit = o === LB.h ? 'h' : o === LB['$'] ? '$' : 'all'; parSheet(); }));
    if (st.libMsg) { var mn = el('p', 'otLibMsg', st.libMsg); st.libMsg = ''; n.push(mn); window.setTimeout(function () { if (mn.parentNode) mn.parentNode.removeChild(mn); }, 3200); }
    (st.modeles || []).forEach(function (m) {
      if (q && norm(m.nom).indexOf(q) < 0) return;
      if (u !== 'all' && libU(m) !== u) return;
      if (m.donnees && m.donnees.revenu) rev.push(m); else old.push(m);
    });
    var g = el('div', 'otLibGrid'); // une seule grille, sans titre : les modèles d'avant (sans valeurs d'abord), puis ceux de revenu
    function item(m, isRev) {
      var wr = el('div', 'otLibItem'), card = el('button', 'otLibCard'), gr = el('span', 'otLibGr'), on = libOn(m), pk = el('button', 'cmpRemove cmpRemove--pick' + (on ? ' on' : '')), unit = isRev ? (libU(m) === 'h' ? 'h' : '$') + ' / ' + tr('sem.') : String(SC.uniteAff(m, st.scale) || '');
      card.type = 'button'; gr.innerHTML = isRev ? revMini(m) : SC.mini(m); // le SVG vient du calcul local, jamais d'une saisie
      card.classList.toggle('otLibOn', on); card.appendChild(gr); card.appendChild(el('span', 'otLibName', m.nom || tr('Sans nom'))); if (unit) card.appendChild(el('span', 'otLibMeta', unit));
      card.addEventListener('click', function () { if (isRev) revEdit(m); else modEdit(JSON.parse(JSON.stringify(m))); });
      pk.type = 'button'; pk.setAttribute('aria-label', tr('Choisir ce modèle')); pk.setAttribute('aria-pressed', on ? 'true' : 'false'); pk.addEventListener('click', function () { libPick(m); });
      wr.appendChild(card); wr.appendChild(pk); g.appendChild(wr);
    }
    old.sort(function (a, b) { var f = function (m) { return (m.donnees && m.donnees.scenarios || []).some(function (x) { return Object.keys(x.valeurs || {}).length > 0; }) ? 1 : 0; }; return f(a) - f(b); }).forEach(function (m) { item(m, false); });
    rev.forEach(function (m) { item(m, true); });
    if (g.children.length) n.push(g);
    if (!g.children.length) n.push(el('div', 'otNote', tr(q ? 'Aucun modèle.' : 'Aucun modèle. Créez le premier.')));
    return n;
  }
  function parShow(nodes, foot) {
    var hs = headSearch(st.vq, tr('Rechercher dans la bibliothèque'), function (v) { st.vq = v; parSheet(); }, 'Rechercher dans la bibliothèque'), had = document.activeElement === (asxP && asxP.input);
    showSheet('par', '', nodes, foot); bibBar(tr('Modèle'), 'plus', function () { modEdit(TMT.scenarios.vide()); }); shTitle.textContent = ''; shTitle.classList.add('otTitleSearch'); shTitle.appendChild(hs.wrap); asxP = hs; if (st.vq && had !== false && hs.input.focus) { try { hs.input.focus(); } catch (e) { /* ignoré */ } }
  }
  var segEl = null, legEl = null;
  function segSync() { if (st.model) { if (st.cstyle === 'B') { st.cstyleAna = 'B'; st.cstyle = 'L'; } } else if (st.cstyleAna) { st.cstyle = st.cstyleAna; st.cstyleAna = null; } renderSeg(); } // PRÉVISION (un modèle affiché) : seul le mode Lignes existe, la pilule Lignes | Barres n'est pas affichée ; au retour à l'ANALYSE, la pilule revient avec le mode d'avant
  function renderSeg() { // pilule du haut : Lignes | Barres (Chrono) ; remplace la rangée « Affichage » de la feuille Paramètres
    if (!segEl) return; segEl.textContent = '';
    [['L', 'Lignes'], ['B', 'Barres']].forEach(function (c) { var b = el('button', 'otSegBtn' + ((st.cstyle === 'B') === (c[0] === 'B') ? ' on' : ''), tr(c[1])); b.type = 'button'; b.setAttribute('aria-pressed', (st.cstyle === 'B') === (c[0] === 'B') ? 'true' : 'false'); b.addEventListener('click', function () { st.cstyle = c[0]; if (c[0] === 'L') st.pas = {}; st.vfix = null; st.selBar = null; st.cross = null; renderSeg(); schedule(); }); segEl.appendChild(b); });
    segEl.classList.toggle('hidden', st.param !== 'chrono' || !!st.model); if (!segEl.classList.contains('hidden') && segEl.offsetHeight) st.segH = segEl.offsetHeight;
  }
  function parReset() { var b = el('button', 'otOpt otReset', tr('Réinitialiser')); b.type = 'button'; b.addEventListener('click', function () { st.msel = { temps: true }; st.msub = {}; st.vq = ''; mesApply(); parSheet(); }); return b; } // en bas, à la place de celui de la feuille Activités
  function parSheet() { parShow(modNodes(), []); } // la Bibliothèque : les modèles, rien d'autre
  function applySheet() { // liste avant → après, validée ligne par ligne ; jamais de changement silencieux
    var rows = paramRows().filter(function (r) { return curVal(r) !== r.v0; }), pd = paramDef(), unit = pd && pd.unite ? ' ' + pd.unite : '', nodes = [el('div', 'otSub', tr('Avant → après'))], msg = el('div', 'otNote hidden');
    if (!rows.length) nodes.push(el('div', 'otNote', tr('Rien à appliquer : les objectifs sont déjà alignés.')));
    rows.forEach(function (r) {
      var ok = st.ap[r.o.id] !== false, b = el('button', 'otRowApply'), cb = el('span', 'otCb' + (ok ? ' on' : ''), ok ? '✓' : ''); b.type = 'button'; b.setAttribute('role', 'checkbox'); b.setAttribute('aria-checked', ok ? 'true' : 'false');
      b.appendChild(cb); b.appendChild(el('span', 'otRowTitle', r.o.title || '')); b.appendChild(el('span', 'otRowVals', fmt(r.v0) + unit + ' → ' + fmt(curVal(r)) + unit));
      b.addEventListener('click', function () { st.ap[r.o.id] = !(st.ap[r.o.id] !== false); applySheet(); }); nodes.push(b);
    });
    nodes.push(msg);
    var go = cta(tr('Valider'), '', function () {
      var lignes = rows.filter(function (r) { return st.ap[r.o.id] !== false; }).map(function (r) { return { objectifId: r.o.id, parametre: st.vparam, valeur: curVal(r) }; });
      if (!lignes.length) { closeSheet(); return; }
      go.disabled = true;
      TMT.api('PUT', '/api/objectifs/valeurs', { lignes: lignes }).then(function (res) {
        if (res && res.valeurs) st.valeurs = res.valeurs; var d = draftOf(st.vparam); lignes.forEach(function (l) { delete d[l.objectifId]; });
        prepare(); renderBubble(); draw(); closeSheet();
      }).catch(function (e) { go.disabled = false; msg.textContent = (e && e.message) || tr('Impossible pour le moment : réessayez dans un instant.'); msg.classList.remove('hidden'); });
    });
    showSheet('apply', tr('Appliquer aux objectifs'), nodes, rows.length ? [go] : null);
  }

  // ---------- Toucher un point : le volet Objectifs, avec le panneau de l'objectif ----------
  function openObjectif(id) {
    hide();
    if (TMT.switchTab) TMT.switchTab('objectives');
    if (TMT.objectifsArbre && TMT.objectifsArbre.render) TMT.objectifsArbre.render();
    if (TMT.objectifsView && TMT.objectifsView.openEdit) TMT.objectifsView.openEdit(id);
  }

  // ---------- Montage, chargement, affichage ----------
  function build(container) {
    if (!container || wrap) return;
    wrap = el('div', 'otWrap hidden'); wrap.id = 'goalsObjTemps';
    var frame = el('div', 'otFrame');
    plot = el('div', 'otPlot'); host = el('div', 'otSvg'); hint = el('p', 'hint cmpEmpty otEmpty hidden'); plot.appendChild(host); plot.appendChild(hint); tipEl = el('div', 'otTip cmpGlass hidden'); plot.appendChild(tipEl);
    crBar = el('div', 'otCrBar cmpGlass hidden'); crBar.addEventListener('pointerdown', function (e) { e.stopPropagation(); }); tgBtn = TMT.ui && TMT.ui.removeBtn ? TMT.ui.removeBtn(function () { if (st.tgSel) tgDel(st.tgSel); }, tr('Retirer la cible')) : null; if (tgBtn) { tgBtn.classList.add('hidden'); tgBtn.style.cssText = 'position:absolute;z-index:4'; tgBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); }); plot.appendChild(tgBtn); }
    plot.appendChild(crBar); // repère de lecture : le doigt sur ses champs ne déplace jamais le graphique
    plot.setAttribute('aria-label', tr('Arbre dans le temps'));
    segEl = el('div', 'otSeg cmpGlass'); frame.appendChild(segEl); renderSeg();
    legEl = el('div', 'otLegend hidden'); frame.appendChild(legEl);
    frame.appendChild(plot);
    var bub = el('div', 'otBub'), b1 = el('div', 'otBub1 cmpGlass');
    bubAct = el('button', 'otAct'); bubAct.type = 'button'; bubAct.setAttribute('aria-label', tr('Activité'));
    badgeEl = el('span', 'otDots'); bubAct.appendChild(badgeEl);
    timeBtn = el('button', 'otTime cmpGlass'); timeBtn.type = 'button'; timeBtn.setAttribute('aria-label', tr('Fréquence')); timeBtn.addEventListener('click', timeSheet);
    pill = el('button', 'otMeasure otLib'); pill.type = 'button'; pill.setAttribute('aria-label', tr('Bibliothèque')); nameEl = pill; // UN bouton : loupe à gauche, le mot « Bibliothèque » ; il ouvre la Bibliothèque des modèles
    var lic = svgEl('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', 'class': 'otLibIc' }); lic.appendChild(svgEl('circle', { cx: '11', cy: '11', r: '7' })); lic.appendChild(svgEl('path', { d: 'M20 20l-3.5-3.5' })); pill.appendChild(lic); pill.appendChild(el('span', 'otMeasureName', tr('Bibliothèque')));
    b1.appendChild(pill); bub.appendChild(b1); bub.appendChild(timeBtn);
    var mfb = el('button', 'tabbarModify otModifBtn', tr('Modifier')); mfb.type = 'button'; mfb.addEventListener('click', mqStart); mfb.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true }); bub.appendChild(mfb); // le MÊME bouton « Modifier » que la page Objectifs (.tabbarModify, barre-volets.css) ; visible seulement croix collée à une courbe // se lit comme une phrase : [activités · mesure] collées, puis la fréquence à droite (16 déc. 2026, Émilien)
    band = el('div', 'otBand cmpGlass');
    bub.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true }); band.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
    wrap.appendChild(frame);
    var slotEl = document.getElementById('tabbarSlot'); // la rangée remplace la barre des volets repliée : elle vit dans son emplacement (js/barre-volets.js, mode « graph »), le « + » la déploie en volets
    if (slotEl) { bub.classList.add('tabbarGraph'); bub.id = 'tabbarGraph'; slotEl.appendChild(bub); } else wrap.appendChild(bub);
    if (slotEl) { slotEl.appendChild(band); band.classList.add('inSlot'); } else wrap.appendChild(band); // la barre de fréquence vit dans l'emplacement de la barre des volets (comme la rangée du bas) : même place, même plan, le « + » reste
    document.addEventListener('click', function (e) { var t = e.target && e.target.closest ? e.target.closest('.tabFab') : null; if (t) closeBand(); }, true); // le « + » reprend la main : la fréquence disparaît, la barre des volets s'ouvre normalement
    container.appendChild(wrap);
    bindGestures(); bindPill(); bindAct(); renderPill(); renderBubble();
    if (window.ResizeObserver) new ResizeObserver(function () { if (st.shown) schedule(); }).observe(wrap);
  }
  function load(tries) {
    var n = ++st.seq;
    var pid = null; try { pid = TMT.getProfile && TMT.getProfile() && TMT.getProfile().id; } catch (e) { pid = null; }
    return Promise.all([TMT.api('GET', '/api/objectifs?filtre=tous'), TMT.api('GET', '/api/objectifs/valeurs').catch(function () { return { parametres: [], valeurs: {} }; }), pid ? TMT.api('GET', '/api/activities?all=1&userId=' + pid).catch(function () { return []; }) : Promise.resolve([]), TMT.api('GET', '/api/stats?granularity=day').catch(function () { return { dailyBreakdown: [] }; }), TMT.api('GET', '/api/community').catch(function () { return { activities: [] }; })]).then(function (rs) {
      if (n !== st.seq) return;
      st.allActs = (Array.isArray(rs[2]) ? rs[2] : ((rs[2] && rs[2].activities) || [])).filter(function (a) { return !(a && a.ficheSeule); });
      st.items = ((rs[0] && rs[0].objectifs) || []).filter(function (o) { return !o.isMacro && !o.abandoned; }); // sans date : posé à aujourd'hui
      st.chrono = (rs[3] && rs[3].dailyBreakdown) || [];
      st.shared = {}; ((rs[4] && rs[4].activities) || []).forEach(function (a) { if (a && a.activityId != null && (a.members || []).length >= 2) st.shared[a.activityId] = true; });
      st.params = [CHRONO, MESURES]; st.valeurs = (rs[1] && rs[1].valeurs) || {};
      if (st.param && !paramDef()) { st.param = null; st.pi = 0; st.ptw = 0; st.pw = 0; }
      listActs();
      if (!st.init) { st.init = true; st.off = defaultOff(); } // à l'ouverture : une seule activité (la première), les autres se comparent par appui long ou par la feuille
      st.loaded = true;
      if (!st.param && options().length) setParam(options()[0]); else prepare(); // Devise par défaut
      Object.keys(st.catDays).forEach(function (id) { fetchDetail('cat', id); }); Object.keys(st.memDays).forEach(function (id) { fetchDetail('mem', id); }); // détails déjà affichés : relus en silence, remplacés à leur arrivée
      st.ptw = st.param && hasData(st.param) ? 1 : 0; if (!st.shown) st.pw = st.ptw;
      renderPill(); renderBubble(); draw(); kick(); fetchMes();
    }).catch(function (e) { st.err = e && e.message; if (n === st.seq && st.shown && (tries || 0) < 3) window.setTimeout(function () { if (n === st.seq && st.shown) load((tries || 0) + 1); }, 1500); }); // réseau lent ou session pas encore prête : on réessaie, l'écran reste tel quel
  }
  function initState() { // au lancement de l'app (et après un verrouillage) : Chrono, Analyse, Semaine, toutes les activités ; ensuite ces choix restent tant que l'app reste ouverte
    st.born = true; st.param = 'chrono'; st.vparam = 'chrono'; st.pi = 0; st.pw = 1; st.ptw = 1; st.ys = 1; st.yo = 0; st.off = {}; st.init = false; st.sc = {}; st.vol = { chrono: true }; st.vq = ''; st.lastAct = null; st.exp = {}; st.q = ''; st.draft = {}; st.mode = 'A'; st.scale = 'S'; st.cmp = false; st.ana = 1; st.axHi = st.axHiP = false;
  }
  function show(container) {
    build(container); if (!wrap) return;
    if (!st.born) initState();
    st.shown = true; st.sheet = ''; anc = null; vel = 0; down = 0;
    wrap.classList.remove('hidden');
    applyView(true); prepare(); renderPill(); renderBubble(); draw();
    load(); // actualisation discrète : ce qui est déjà en mémoire s'affiche tout de suite
  }
  document.addEventListener('tmt:activites', function () { if (st.loaded) load(); }); // une couleur ou un nom changé dans les Réglages : le graphique relit les activités
  function hide() {
    st.shown = false; st.seq += 1; revDiscard(); st.revSnapM = null; closeSheet(); closeBand();
    if (wrap) wrap.classList.add('hidden');
  }
  var pre = 0; // préchargement : les données sont déjà là quand on ouvre le Graphique (aucun chargement visible)
  function tryPre() { if (st.loaded || pre > 8) return; pre += 1; var p = null; try { p = TMT.getProfile && TMT.getProfile(); } catch (e) { p = null; } if (p && p.id && !st.shown) { if (!st.born) initState(); load(); } window.setTimeout(tryPre, 3000); }
  window.setTimeout(tryPre, 2000);
  TMT.objectifsTemps = { rafraichir: function () { fetchMes(); modLoad().then(function () { if (st.sheet === 'par') parSheet(); }); }, openModels: modLibrary, showScenario: showScenario, afficherModele: afficherModele, tip: function () { return chTip; }, show: show, prepare: prepare, hide: hide, isShown: function () { return st.shown; }, setParam: setParam, toggleActivity: togAct, closeSheet: closeSheet, state: function () { return st; }, model: function () { return { lanes: lanes, vmax: vmax, hits: hits }; }, redraw: draw, svg: function () { return lastSvg; }, geo: function () { return geo; } };
})();
