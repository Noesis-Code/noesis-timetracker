/* Noèsis TimeTracker — Feuille de route : « Arbre dans le temps » (vue d'ensemble des objectifs ; maquette v9 validée par Émilien le 5 déc. 2026 : maquettes/arbre-temps-final.html est la spécification).
 * ARRIVÉE du volet Objectifs : un SEUL tracé SVG (axe des dates en bas, une bande par activité) + UN bouton « Paramètre ». Aucun bouton de zoom, aucune ligne d'axe ni quadrillage.
 * GESTES (façon TradingView) : un doigt déplace dans le temps (limite à gauche = date d'installation), glisser sur la bande des dates (bas) zoome, glisser sur le bord droit (avec un paramètre) zoome les valeurs (ancré en bas), deux doigts et molette zooment ; le bord DROIT reste fixe pendant le zoom.
 * AXE : les années toujours visibles (’27 si la place manque, multiples de 5 plus marqués) ; les périodes (P2…P13, année = 13 périodes de 28 jours, MÊME grille que le serveur : année qui commence au premier lundi de janvier)
 *   apparaissent en fondu : d'abord 1 sur 4 (P5, P9), puis 1 sur 2 (P3, P7, P11), puis toutes.
 * DEUX NIVEAUX : un objectif annuel par année et par activité (le pluriannuel s'affiche comme un annuel) ; les objectifs périodiques n'apparaissent (fondu) que lorsque les premières périodes apparaissent.
 * SANS PARAMÈTRE : traits verticaux (3 × 14 px) reliés par un fuseau de même hauteur (couleur de l'activité à 25 %). AVEC UN PARAMÈTRE (valeurs réelles, GET /api/objectifs/valeurs) : points fins, activités empilées (le haut = le total),
 *   courbe de 1,5 px et remplissage à 40 % ; transition animée (st.pw). Les liens restent attachés aux points, même hors écran. Points proches : fusion « goutte d'eau » (filtre gooey), nombre AU-DESSUS du groupe une fois fusionnés.
 * TOUCHER UN POINT : ouvre l'ANCIEN arbre (inchangé : déléguer, fusionner, etc. y restent) avec le panneau de l'objectif (TMT.objectifsView.openEdit). Retour à cette vue : toucher de nouveau le volet Objectifs.
 * Branché par objectifs-arbre.js (show / hide) ; l'ancien arbre reste affiché dessous (invisible) pour que sa mise en page continue de publier les marges communes (--ar-*), copiées ici. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  function tr(s) { return typeof window.t === 'function' ? window.t(s) : s; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  var DAY = 86400000, MINS = 40, MAXS = 4400, SPAN0 = 3650, FADE = 36, PAST = .4, TMIN = 20, TMAX = 64, YS_MIN = .25, YS_MAX = 12; // fenêtre visible en jours : de 40 jours à environ 12 ans
  var LV = [], LEV = [[5, 9], [3, 7, 11], [2, 4, 6, 8, 10, 12, 13]], G = [4, 2, 1]; // niveau d'apparition de chaque période (P1 = repère de l'année)
  LEV.forEach(function (a, l) { a.forEach(function (i) { LV[i - 1] = l; }); });
  var st = { shown: false, param: null, vparam: null, items: [], valeurs: {}, params: [], seq: 0, ls: Math.log(SPAN0), tr: 0, pw: 0, ptw: 0, today: 0, loaded: false, inst: 0, ys: 1, axHi: false, axHiP: false };
  var tree = null, wrap = null, plot = null, host = null, btn = null, hint = null;
  var lanes = [], vmax = 1, hits = [], raf = 0, anim = false, lastSvg = '', geo = { Lm: 296, xR: 308, Lc: 274 };

  function today0() { var d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
  function ms(iso) { return Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z'); }
  function when(o) { return o.endDate ? ms(o.endDate) : today0(); }
  function cl(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function paramDef() { for (var i = 0; i < st.params.length; i++) if (st.params[i].cle === st.param) return st.params[i]; return null; }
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
  function prepare() {
    st.today = Math.round(today0() / DAY);
    st.inst = installOff();
    var vm = (st.vparam && st.valeurs[st.vparam]) || {}, by = {};
    st.items.forEach(function (o) {
      var a = o.activity; if (!a || a.id == null) return;
      var L = by[a.id] || (by[a.id] = { id: a.id, name: a.name || '', color: a.color, ann: {}, pr: [], tot: 0 }), t = when(o), y = gridYear(t), v = vm[o.id] != null ? vm[o.id] : null;
      L.tot += 1;
      if (o.timeLevel === 'annee' || o.timeLevel === 'pluriannuel') { // un seul objectif annuel par année : le pluriannuel s'affiche comme un annuel
        var n = L.ann[y] || (L.ann[y] = { y: y, d: offOf(anchor(y + 1)) - 1, v: null, n: 0, id: o.id });
        if (v != null) n.v = (n.v || 0) + v;
      } else L.pr.push({ y: y, d: offOf(anchor(y)) + (periodOf(t) - 1) * 28 + 14, own: v, id: o.id });
    });
    lanes = Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).map(function (k) {
      var L = by[k], an = Object.keys(L.ann).map(function (y) { return L.ann[y]; }).sort(function (a, b) { return a.d - b.d; });
      an.forEach(function (a) { a.n = L.pr.filter(function (p) { return p.y === a.y; }).length; });
      var pts = an.filter(function (a) { return a.v != null; }).map(function (a) { return { m: a.d, v: a.v }; });
      if (!pts.length) pts = L.pr.filter(function (p) { return p.own != null; }).map(function (p) { return { m: p.d, v: p.own }; }).sort(function (a, b) { return a.m - b.m; });
      var hasV = pts.length > 0;
      an.forEach(function (a) { if (a.v == null) a.v = interp(pts, a.d); });
      L.pr.forEach(function (p) { p.b = interp(pts, p.d); if (p.own == null) p.own = p.b; });
      L.pr.sort(function (a, b) { return a.d - b.d; });
      return { id: L.id, name: L.name, color: L.color, an: an, pr: L.pr, tot: L.tot, hasV: hasV };
    });
    // Échelle verticale stable (indépendante du zoom et du défilement) : le plus grand total empilé, tous points visibles.
    var arrs = lanes.map(function (L) { return L.an.map(function (a) { return { m: a.d, v: a.v }; }).concat(L.pr.map(function (p) { return { m: p.d, v: p.own }; })).sort(function (a, b) { return a.m - b.m; }); });
    var grid = []; arrs.forEach(function (a) { a.forEach(function (p) { grid.push(p.m); }); });
    var mx = 0; grid.forEach(function (x) { var s = 0; arrs.forEach(function (a) { s += interp(a, x); }); if (s > mx) mx = s; });
    vmax = mx > 0 ? mx * 1.12 : 1;
  }

  // ---------- Vue : fenêtre (bord droit st.tr, largeur exp(st.ls) jours) ----------
  function resetView() { st.ls = Math.log(SPAN0); st.tr = Math.exp(st.ls) - 60; } // le maintenant reste à gauche, légèrement décalé
  function limits() {
    var lo = 30, hi = 4600; lanes.forEach(function (L) { L.an.concat(L.pr).forEach(function (p) { hi = Math.max(hi, p.d + 400); }); });
    return [lo, hi]; // la limite gauche est la date d'installation (clampTr)
  }
  function setLs(v) { st.ls = cl(v, Math.log(MINS), Math.log(MAXS)); st.tr = cl(st.tr, st.inst + .97 * Math.exp(st.ls), limits()[1]); }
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
  function clampTr() { st.tr = cl(st.tr, st.inst + .97 * Math.exp(st.ls), limits()[1]); } // limite gauche : la date d'installation (moins 3 % de la fenêtre)

  function draw() {
    if (!st.shown || !plot || !host) return;
    clampTr();
    var W = plot.clientWidth || 320, H = plot.clientHeight || 300, span = Math.exp(st.ls), pL = 12, pw = st.pw, trr = st.tr, pR = lerp(12, 52, pw), Lm = W - pL - pR, xR = pL + Lm, Lc = H - 26, lanesTop = 34, nL = lanes.length;
    var laneSz = nL ? (Lc - lanesTop) / nL : 0, T = cl(laneSz * .5, TMIN, TMAX), y0 = Lc, yTop = 40, pd = paramDef(), INST = st.inst, ys = st.ys, maxc = nL > 3 ? 5 : 10;
    geo = { Lm: Lm, xR: xR, Lc: Lc };
    function pos(t) { return pL + Lm - (trr - t) * Lm / span; }
    var instX = pos(INST);
    function perOf(m) { var d = trr - (xR - m) * span / Lm, t = (st.today + d) * DAY; return gridYear(t) * 20 + periodOf(t); } // période (grille du serveur) sous une abscisse
    var o = '<defs><filter id="otGoo" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur in="SourceGraphic" stdDeviation="1.4" result="b"/><feColorMatrix in="b" mode="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 26 -12"/></filter>' +
      '<clipPath id="otCp"><rect x="0" y="' + lerp(0, 28, pw) + '" width="' + (xR + 4) + '" height="' + (Lc - lerp(0, 28, pw)) + '"/></clipPath>' +
      '<linearGradient id="otPmg" gradientUnits="userSpaceOnUse" x1="' + (pos(0) - .5) + '" y1="0" x2="' + (pos(0) + .5) + '" y2="0"><stop offset="0" class="otStopT" stop-opacity="' + lerp(PAST, 1, pw) + '"/><stop offset="1" class="otStopT" stop-opacity="1"/></linearGradient>' +
      '<mask id="otPm" maskUnits="userSpaceOnUse" mask-type="alpha" style="mask-type:alpha" x="0" y="0" width="' + W + '" height="' + H + '"><rect x="0" y="0" width="' + W + '" height="' + H + '" style="fill:url(#otPmg)"/></mask></defs>';
    if (st.axHi) o += '<rect class="otHi" x="6" y="' + Lc + '" width="' + (W - 12) + '" height="26" rx="8"/>';
    var pxD = Lm / span, pxP = 28 * pxD, tk = Lc + 2, yb = Lc + 18, ra = cl((pxP - 7) / 8, 0, 1);
    hits = [];
    // Axe : seulement de petits traits (longs pour les années, courts pour les périodes), alignés sur leur date.
    var ty0 = new Date((st.today + trr - span) * DAY).getUTCFullYear() - 1, ty1 = new Date((st.today + trr) * DAY).getUTCFullYear() + 1;
    for (var y = ty0; y <= ty1; y++) {
      var j = offOf(anchor(y)), jn = offOf(anchor(y + 1)), x = pos(j), yw = (jn - j) * pxD, big = y % 5 === 0;
      if (x > pL + 8 && x < xR - 4) {
        o += '<line class="otTk" x1="' + x + '" y1="' + tk + '" x2="' + x + '" y2="' + (tk + (big ? 9 : 7)) + '" opacity="' + (big ? .7 : .45) + '"/>';
        o += '<text class="otTx" x="' + x + '" y="' + (yb + 4) + '" font-size="' + (big ? 12 : 11) + '" font-weight="' + (big ? 600 : 400) + '" text-anchor="middle">' + (yw > 44 ? y : '’' + String(y).slice(2)) + '</text>';
      }
      for (var i = 2; i <= 13; i++) {
        var l = LV[i - 1], cx = pos(j + (i - 1) * 28); if (cx < pL + 8 || cx > xR - 4) continue;
        var a = cl((G[l] * pxP - 28) / 10, 0, 1), dt = cx - x; if (dt < 30) a *= cl((dt - 20) / 10, 0, 1);
        var dn = pos(jn) - cx; if (dn < 30) a *= cl((dn - 20) / 10, 0, 1);
        if (a > 0) {
          o += '<line class="otTk" x1="' + cx + '" y1="' + tk + '" x2="' + cx + '" y2="' + (tk + 4) + '" opacity="' + (.4 * a) + '"/>';
          o += '<text class="otTl" x="' + cx + '" y="' + (yb + 4) + '" font-size="10" text-anchor="middle" opacity="' + a + '">P' + i + '</text>';
        }
      }
    }
    // Activités : positions en pixels, valeur de chaque point (le périodique passe de la valeur de l'annuel à la sienne avec le zoom).
    var L2 = lanes.map(function (L, k) {
      var an = L.an.map(function (a) { return { m: pos(a.d), v: a.v, n: a.n, id: a.id }; }), pr = L.pr.map(function (p) { return { m: pos(p.d), v: p.b + (p.own - p.b) * ra, id: p.id }; });
      var all = an.map(function (a) { return { m: a.m, v: a.v }; }); if (ra > 0) pr.forEach(function (p) { all.push({ m: p.m, v: p.v }); });
      all.sort(function (a, b) { return a.m - b.m; });
      return { L: L, k: k, cc: lanesTop + k * laneSz + laneSz / 2, an: an, pr: pr, all: all };
    });
    function cum(k, x) { var s = 0; for (var q = k; q < L2.length; q++) s += interp(L2[q].all, x); return s; } // la couche k = somme des pôles k et suivants
    var ppd = (y0 - yTop) * ys / vmax; // pixels par unité de valeur
    function yS(c) { return y0 - c * ppd; }
    // Échelle des valeurs à droite (avec un paramètre) : niveaux imbriqués qui apparaissent en fondu selon l'espacement en pixels.
    if (st.axHiP) o += '<rect class="otHi" x="' + (xR + 1) + '" y="28" width="' + Math.max(0, W - xR - 4) + '" height="' + (Lc - 28) + '" rx="8"/>';
    if (pw > .02 && pd) {
      var vtop = (y0 - 30) / ppd, tA = {}, unit = pd.unite ? ' ' + esc(pd.unite) : '', stp = [];
      for (var e = -2; e <= 9; e++) { stp.push(Math.pow(10, e)); stp.push(5 * Math.pow(10, e)); }
      stp.forEach(function (s2) { var a2 = cl((s2 * ppd - 22) / 12, 0, 1); if (a2 <= 0) return; for (var v = 0; v <= vtop; v += s2) { var kk = String(Math.round(v * 1e6) / 1e6); tA[kk] = Math.max(tA[kk] || 0, a2); } });
      Object.keys(tA).forEach(function (kv) { var v = +kv, yy = y0 - v * ppd; if (yy < 26) return; var a3 = tA[kv] * pw; o += '<line class="otTk" x1="' + (xR + 2) + '" y1="' + yy + '" x2="' + (xR + 6) + '" y2="' + yy + '" opacity="' + (.35 * a3) + '"/><text class="otTl" x="' + (xR + 10) + '" y="' + (yy + 3.5) + '" font-size="10" opacity="' + a3 + '">' + fmt(v) + unit + '</text>'; });
    }
    var grid = [instX]; L2.forEach(function (Lk) { Lk.all.forEach(function (p) { grid.push(p.m); }); }); grid.sort(function (a, b) { return a - b; });
    var pills = '', lx0 = pL;
    // Couches superposées : la plus haute est au fond, la plus basse devant ; chacune a un fond opaque sous sa teinte.
    L2.forEach(function (Lk) {
      var L = Lk.L, k = Lk.k, cc = Lk.cc, all = Lk.all, col = esc(L.color || ''), lv = L.hasV ? 1 : 1 - pw;
      var nm = L.name.length > maxc ? L.name.slice(0, maxc - 1) + '…' : L.name, label = esc(nm + ' ' + L.tot), pwid = Math.max(54, Math.round(16 + 6.3 * (nm.length + String(L.tot).length + 1)));
      if (all.length) {
        var lx = all[all.length - 1].m, endX = lx + FADE * pw, fx = Math.max(all[0].m, instX + 1);
        var noG = perOf(all[0].m) <= perOf(instX), gx1 = noG ? fx - 1 : instX, sp2 = Math.max(endX - gx1, 2), o1 = cl((fx - gx1) / sp2, 0, 1), o2 = cl((lx - gx1) / sp2, o1, 1), o3 = Math.min(1, o2 + .5 / sp2);
        var GR = function (id, c, stops) { return '<linearGradient id="' + id + k + '" gradientUnits="userSpaceOnUse" x1="' + gx1 + '" y1="0" x2="' + endX + '" y2="0">' + stops.map(function (q) { return '<stop offset="' + q[0] + '" ' + (c ? 'style="stop-color:' + c + '"' : 'class="otStopB"') + ' stop-opacity="' + q[1] + '"/>'; }).join('') + '</linearGradient>'; };
        var g = '<g opacity="' + lv + '"><defs>' + GR('otGr', col, [[0, 0], [o1, 1], [o2, 1], [1, 0]]) + GR('otBg', null, [[0, 0], [o1, 1], [o2, 1], [1, 0]]) + GR('otSt', col, [[0, 0], [o1, 1], [o2, 1], [o3, 0]]) + '</defs>';
        var xs = [instX].concat(grid.filter(function (x) { return x > instX && x < endX; })).concat([endX]);
        var pts = xs.map(function (x) { return { x: x, y: lerp(cc - T / 2, yS(cum(k, Math.min(x, lx))), pw) }; }), bot = lerp(cc + T / 2, y0, pw);
        var ad = curve(pts, 'M') + 'L' + endX + ' ' + bot + 'L' + instX + ' ' + bot + 'Z', s = '';
        s += '<path d="' + ad + '" style="fill:url(#otBg' + k + ')"/><g mask="url(#otPm)">';
        s += '<path d="' + ad + '" style="fill:url(#otGr' + k + ')" opacity="' + lerp(.25, .17, pw) + '"/>';
        if (pw > .02) s += '<path d="' + curve(pts, 'M') + '" fill="none" style="stroke:url(#otSt' + k + ')" stroke-width="1.5" stroke-linejoin="round" opacity="' + pw + '"/>';
        var Yp = function (x) { return lerp(cc, yS(cum(k, x)), pw); }, hw = lerp(1.5, 3, pw), hh = lerp(T / 2, 3, pw);
        var shape = function (x, y) { return '<rect x="' + (x - hw) + '" y="' + (y - hh) + '" width="' + (2 * hw) + '" height="' + (2 * hh) + '" rx="' + hw + '" style="fill:' + col + '"/>'; };
        var ga = '', dots = '';
        Lk.an.forEach(function (a) {
          if (a.m < -20 || a.m > W + 20) return;
          var yy = Yp(a.m); ga += shape(a.m, yy); hits.push({ x: a.m, y: yy, id: a.id });
          if (ra > 0 && a.n > 0) { var cnt = Math.min(a.n, 6); for (var d = 0; d < cnt; d++) dots += '<circle cx="' + (a.m + (d - (cnt - 1) / 2) * 4.5) + '" cy="' + (yy + hh + 7) + '" r="1.5" style="fill:' + col + '" opacity="' + (ra * (1 - pw)) + '"/>'; }
        });
        s += '<g filter="url(#otGoo)">' + ga + '</g>' + dots;
        if (ra > 0) {
          var ps = Lk.pr.filter(function (p) { return p.m > -20 && p.m < W + 20; }).sort(function (a, b) { return a.m - b.m; }), grp = [], cur = null, GAP = 2 * hw + 3;
          ps.forEach(function (p) { if (cur && p.m - cur.last < GAP) { cur.items.push(p); cur.last = p.m; } else { cur = { items: [p], last: p.m }; grp.push(cur); } });
          var gp = '', txt = '';
          grp.forEach(function (gr) {
            var n = gr.items.length, mean = gr.items.reduce(function (s2, p) { return s2 + p.m; }, 0) / n, gm = 0, my = 1e9;
            for (var q = 0; q < n; q++) { if (q) gm = Math.max(gm, gr.items[q].m - gr.items[q - 1].m); var yq = Yp(gr.items[q].m); my = Math.min(my, yq); gp += shape(gr.items[q].m, yq); if (ra > .3) hits.push({ x: gr.items[q].m, y: yq, id: gr.items[q].id }); }
            if (n > 1) { var al = cl((GAP - 3 - gm) / 2.5, 0, 1); if (al > 0) txt += '<text x="' + mean + '" y="' + (my - hh - 6) + '" style="fill:' + col + '" font-size="10" text-anchor="middle" opacity="' + al + '">' + n + '</text>'; }
          });
          s += '<g opacity="' + ra + '"><g filter="url(#otGoo)">' + gp + '</g>' + txt + '</g>';
        }
        o += g + '<g clip-path="url(#otCp)">' + s + '</g></g></g>';
      }
      // Pastille de l'activité : au repos au-dessus du fuseau, avec un paramètre en légende en haut (texte en creux).
      pills += '<g opacity="' + lv + '"><rect x="' + pL + '" y="' + (cc - T / 2 - 22) + '" width="' + pwid + '" height="20" rx="10" style="fill:' + col + '" opacity="' + (.92 * (1 - pw)) + '"/><text class="otPillT" x="' + (pL + pwid / 2) + '" y="' + (cc - T / 2 - 8) + '" font-size="11" text-anchor="middle" opacity="' + (1 - pw) + '">' + label + '</text>' +
        '<rect x="' + lx0 + '" y="6" width="' + pwid + '" height="20" rx="10" style="fill:' + col + '" opacity="' + (.92 * pw) + '"/><text class="otPillT" x="' + (lx0 + pwid / 2) + '" y="20" font-size="11" text-anchor="middle" opacity="' + pw + '">' + label + '</text></g>';
      lx0 += pwid + 4;
    });
    // Étiquettes de valeur au bord droit : pointillé coloré (ligne finie) + valeur encadrée, décalées de 18 px, effacées si la ligne sort du cadre par le haut.
    if (pw > .02 && pd) {
      var tg = [], unit2 = pd.unite ? ' ' + esc(pd.unite) : '';
      L2.forEach(function (Lk) {
        if (!Lk.L.hasV || !Lk.all.length) return;
        var al = Lk.all, lx = al[al.length - 1].m; if (al[0].m > xR) return;
        var ended = lx < xR, xe = ended ? lx : xR; if (xe < pL) return;
        var yc = yS(cum(Lk.k, xe)), va = cl((yc - 28) / 12, 0, 1); if (va <= 0) return;
        tg.push({ Lk: Lk, va: va, y: yc, ty: cl(yc, 38, Lc - 8), ended: ended, xe: xe, val: interp(al, xe) });
      });
      tg.sort(function (a, b) { return a.ty - b.ty; }); for (var q = 1; q < tg.length; q++) if (tg[q].ty < tg[q - 1].ty + 18) tg[q].ty = tg[q - 1].ty + 18;
      tg.forEach(function (g2) {
        var c = esc(g2.Lk.L.color || '');
        if (g2.ended) o += '<line x1="' + g2.xe + '" y1="' + g2.y + '" x2="' + xR + '" y2="' + g2.y + '" style="stroke:' + c + '" stroke-width="1.2" stroke-dasharray="2 3" opacity="' + (.85 * pw * g2.va) + '"/>';
        o += '<g opacity="' + (pw * g2.va) + '"><rect class="otTagBg" x="' + (xR + 3) + '" y="' + (g2.ty - 8) + '" width="46" height="16" rx="4" style="stroke:' + c + '" stroke-width="1.2"/><text x="' + (xR + 26) + '" y="' + (g2.ty + 3.5) + '" style="fill:' + c + '" font-size="10" text-anchor="middle">' + fmt(g2.val) + unit2 + '</text></g>';
      });
    }
    var tx = pos(0); if (tx > pL && tx < xR) o += '<line class="otToday" x1="' + tx + '" y1="10" x2="' + tx + '" y2="' + Lc + '" stroke-width="1" stroke-dasharray="2 4"/>'; // pointillé « aujourd'hui », au-dessus des couches
    o += pills;
    lastSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(tr('Arbre dans le temps')) + '">' + o + '</svg>'; // noms d'activité et couleurs échappés (esc) ; le reste = nombres calculés
    if (typeof DOMParser !== 'undefined') { var doc = new DOMParser().parseFromString(lastSvg, 'image/svg+xml'); host.replaceChildren(document.importNode(doc.documentElement, true)); } // analyse XML (pas d'innerHTML) : seuls des nombres et des textes échappés (esc) y sont écrits
    hint.classList.toggle('hidden', !!st.items.length || !st.loaded);
    if (!st.items.length) hint.textContent = tr('Aucun objectif.');
    wrap.setAttribute('data-param', st.param || '');
    if (btn) { btn.textContent = pd ? pd.nom : tr('Paramètre'); btn.classList.toggle('on', !!pd); }
  }
  function animate() { // transition animée du paramètre (st.pw glisse vers st.ptw)
    if (anim) return; anim = true;
    (function step() { var d = st.ptw - st.pw; if (Math.abs(d) > .005) { st.pw += d * .18; draw(); window.requestAnimationFrame(step); } else { st.pw = st.ptw; draw(); anim = false; } })();
  }

  // ---------- Gestes : un doigt déplace, deux doigts et molette zooment (bord droit fixe) ----------
  function bindGestures() {
    var ptr = {}, d0 = 0, s0 = 0, tap = null, mode = '';
    function n() { return Object.keys(ptr).length; }
    function dist() { var k = Object.keys(ptr); return Math.abs(ptr[k[0]].x - ptr[k[1]].x) + 1; }
    function light(a, b) { if (st.axHi !== a || st.axHiP !== b) { st.axHi = a; st.axHiP = b; schedule(); } } // la zone touchée s'éclaircit pendant le geste
    plot.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true }); // le geste ne fait jamais passer à la page voisine (pager R20)
    plot.addEventListener('pointerdown', function (e) {
      if (plot.setPointerCapture) { try { plot.setPointerCapture(e.pointerId); } catch (x) { /* ignoré */ } }
      ptr[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (n() === 1) {
        tap = { x: e.clientX, y: e.clientY, ok: true };
        var r = plot.getBoundingClientRect ? plot.getBoundingClientRect() : { left: 0, top: 0 }, px = e.clientX - r.left, py = e.clientY - r.top;
        mode = py >= geo.Lc - 4 ? 'dates' : (st.pw > .5 && px >= geo.xR && py > 28 ? 'valeurs' : ''); // bande des dates = zoom du temps ; bord droit (avec un paramètre) = zoom des valeurs
        if (mode) tap.ok = false;
        light(mode === 'dates', mode === 'valeurs');
      } else { mode = ''; light(false, false); if (tap) tap.ok = false; if (n() === 2) { d0 = dist(); s0 = st.ls; } }
    });
    plot.addEventListener('pointermove', function (e) {
      if (!ptr[e.pointerId]) return;
      var prev = ptr[e.pointerId]; ptr[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (tap && (Math.abs(e.clientX - tap.x) > 8 || Math.abs(e.clientY - tap.y) > 8)) tap.ok = false;
      if (n() === 1) {
        var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
        if (mode === 'dates') setLs(st.ls + dx / geo.Lm * (Math.log(MAXS) - Math.log(MINS))); // droite = dézoome, gauche = zoome, ancré à droite
        else if (mode === 'valeurs') st.ys = cl(st.ys * Math.exp(-dy * .012), YS_MIN, YS_MAX); // vers le haut = zoom, ancré en bas
        else { var lim = limits(); st.tr = cl(st.tr - dx / geo.Lm * Math.exp(st.ls), st.inst + .97 * Math.exp(st.ls), lim[1]); }
      } else if (n() === 2) setLs(s0 + Math.log(d0 / dist()));
      schedule();
    });
    function up(e, canTap) {
      if (!ptr[e.pointerId]) return;
      var was = n(), t = tap; delete ptr[e.pointerId]; d0 = 0;
      if (was === 1 && t && t.ok && canTap) tapAt(e.clientX, e.clientY);
      if (n() === 0) { tap = null; mode = ''; light(false, false); }
    }
    plot.addEventListener('pointerup', function (e) { up(e, true); }); plot.addEventListener('pointercancel', function (e) { up(e, false); });
    plot.addEventListener('wheel', function (e) { e.preventDefault(); setLs(st.ls + e.deltaY * .0015); schedule(); }, { passive: false });
  }
  function tapAt(cx, cy) { // le point le plus proche, dans une zone de toucher de 44 px
    var r = plot.getBoundingClientRect ? plot.getBoundingClientRect() : { left: 0, top: 0 }, x = cx - r.left, y = cy - r.top, best = null, bd = 22;
    hits.forEach(function (h) { var d = Math.hypot(h.x - x, h.y - y); if (d <= bd) { bd = d; best = h; } });
    if (best) openObjectif(best.id);
  }

  // ---------- Pop-up « Paramètre » ----------
  function openParam() {
    var veil = el('div', 'cmpConfirmVeil'), card = el('div', 'cmpConfirmCard cmpGlass otPop'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', tr('Paramètre'));
    var head = el('div', 'otPopHead'), note = el('p', 'otPopNote');
    var from = document.activeElement;
    function close() { document.removeEventListener('keydown', onKey, true); veil.remove(); if (from && from.isConnected && from.focus) { try { from.focus({ preventScroll: true }); } catch (e) { /* ignoré */ } } }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }
    head.appendChild(el('b', 'cmpBlockTitle', tr('Paramètre'))); head.appendChild(TMT.ui.closeBtn(close, tr('Fermer')));
    function sayNote() { var n = st.param ? st.items.filter(function (o) { return valueOf(o) != null; }).length : 0; note.textContent = st.param ? n + ' ' + tr(n > 1 ? 'objectifs sur' : 'objectif sur') + ' ' + st.items.length + ' ' + tr(n > 1 ? 'ont une valeur.' : 'a une valeur.') : ''; note.classList.toggle('hidden', !st.param); }
    var options = [{ value: null, label: tr('Aucun') }].concat(st.params.map(function (p) { return { value: p.cle, label: p.nom }; }));
    var ruler = TMT.ui.ruler({ options: options, value: st.param, label: tr('Paramètre'), onChange: function (v) { setParam(v); sayNote(); } });
    card.appendChild(head); card.appendChild(ruler); card.appendChild(note); sayNote();
    veil.appendChild(card); veil.addEventListener('click', function (e) { if (e.target === veil) close(); });
    document.addEventListener('keydown', onKey, true); document.body.appendChild(veil);
    var first = card.querySelector('.cmpClose'); if (first && first.focus) first.focus({ preventScroll: true });
  }
  function setParam(v) { st.param = v || null; if (st.param) { st.vparam = st.param; prepare(); } st.ptw = st.param ? 1 : 0; animate(); }

  // ---------- Toucher un point : l'ancien arbre, avec le panneau de l'objectif ----------
  function openObjectif(id) {
    hide();
    if (TMT.objectifsArbre && TMT.objectifsArbre.render) TMT.objectifsArbre.render();
    if (TMT.objectifsView && TMT.objectifsView.openEdit) TMT.objectifsView.openEdit(id);
  }

  // ---------- Montage, chargement, affichage ----------
  function copyMargins() { // le cadre de l'ancien arbre (posé entre l'en-tête et la barre du bas) est la source unique des marges
    if (!tree || !wrap) return;
    ['--ar-top', '--ar-left', '--ar-right', '--ar-bot', '--ar-pad'].forEach(function (k) { var v = tree.style.getPropertyValue(k); if (v) wrap.style.setProperty(k, v); });
  }
  function build() {
    tree = document.getElementById('goalsObjArbre'); if (!tree || !tree.parentNode || wrap) return;
    wrap = el('div', 'otWrap hidden'); wrap.id = 'goalsObjTemps';
    var top = el('div', 'otTop'); btn = el('button', 'projectChip otParam', tr('Paramètre')); btn.type = 'button'; btn.addEventListener('click', openParam); top.appendChild(btn);
    plot = el('div', 'otPlot'); host = el('div', 'otSvg'); hint = el('p', 'hint cmpEmpty otEmpty hidden'); plot.appendChild(host); plot.appendChild(hint);
    plot.setAttribute('aria-label', tr('Arbre dans le temps'));
    wrap.appendChild(top); wrap.appendChild(plot);
    tree.parentNode.insertBefore(wrap, tree.nextSibling);
    bindGestures();
    if (window.MutationObserver) new MutationObserver(copyMargins).observe(tree, { attributes: true, attributeFilter: ['style'] });
    if (window.ResizeObserver) new ResizeObserver(function () { if (st.shown) schedule(); }).observe(wrap);
  }
  function load(tries) {
    var n = ++st.seq;
    return Promise.all([TMT.api('GET', '/api/objectifs?filtre=tous'), TMT.api('GET', '/api/objectifs/valeurs').catch(function () { return { parametres: [], valeurs: {} }; })]).then(function (rs) {
      if (n !== st.seq) return;
      st.items = ((rs[0] && rs[0].objectifs) || []).filter(function (o) { return !o.isMacro && !o.abandoned; }); // sans date : posé à aujourd'hui
      st.params = (rs[1] && rs[1].parametres) || []; st.valeurs = (rs[1] && rs[1].valeurs) || {};
      if (st.param && !paramDef()) { st.param = null; st.ptw = 0; st.pw = 0; }
      st.loaded = true; prepare(); draw();
    }).catch(function (e) { st.err = e && e.message; if (n === st.seq && st.shown && (tries || 0) < 3) window.setTimeout(function () { if (n === st.seq && st.shown) load((tries || 0) + 1); }, 1500); }); // réseau lent ou session pas encore prête : on réessaie, l'écran reste tel quel
  }
  function show() {
    build(); if (!wrap) return;
    st.shown = true; st.param = null; st.vparam = null; st.pw = 0; st.ptw = 0; st.ys = 1; st.axHi = st.axHiP = false;
    wrap.classList.remove('hidden'); tree.classList.add('otUnder'); document.documentElement.classList.add('otOn');
    copyMargins(); resetView(); prepare(); draw();
    load();
  }
  function hide() {
    st.shown = false; st.seq += 1;
    if (wrap) wrap.classList.add('hidden'); if (tree) tree.classList.remove('otUnder'); document.documentElement.classList.remove('otOn');
  }
  TMT.objectifsTemps = { show: show, hide: hide, isShown: function () { return st.shown; }, setParam: setParam, openParam: openParam, state: function () { return st; }, model: function () { return { lanes: lanes, vmax: vmax, hits: hits }; }, redraw: draw, svg: function () { return lastSvg; } };
})();
