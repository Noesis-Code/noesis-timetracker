/* Noèsis TimeTracker — Feuille de route : « Arbre dans le temps » (vue d'ensemble des objectifs ; maquette v25 validée par Émilien le 5 déc. 2026 : maquettes/arbre-temps-final.html est la spécification).
 * ARRIVÉE du volet Objectifs : un SEUL tracé SVG (axe des dates en bas, une bande par activité) puis, sous l'axe, UNE rangée : la pastille de paramètre (glisser à gauche/droite change le paramètre ; points d'indication)
 *   et une puce par activité (toucher = afficher/masquer ; au moins une reste affichée). Aucun bouton de zoom, aucune ligne d'axe ni quadrillage. Le tracé touche les bords de l'écran ; la colonne de prix n'existe qu'avec un paramètre.
 * GESTES (façon TradingView) : un doigt déplace dans le temps (inertie ; limite à gauche = date d'installation), glisser sur la bande des dates (bas) zoome, deux doigts et molette zooment (lissé, ancré sous le doigt),
 *   avec un paramètre : glisser sur le bord droit zoome les valeurs (ancré au point touché), glisser verticalement sur le graphique décale la vue (le 0 peut sortir du cadre).
 * AXE : les années toujours visibles (’27 si la place manque, multiples de 5 plus marqués) ; les périodes (P2…P13, année = 13 périodes de 28 jours, MÊME grille que le serveur : année qui commence au premier lundi de janvier)
 *   apparaissent en fondu : d'abord 1 sur 4 (P5, P9), puis 1 sur 2 (P3, P7, P11), puis toutes.
 * DEUX NIVEAUX : un objectif annuel par année et par activité (le pluriannuel s'affiche comme un annuel) ; les objectifs périodiques n'apparaissent (fondu) que lorsque les premières périodes apparaissent.
 * SANS PARAMÈTRE : traits verticaux (3 × 14 px) reliés par un fuseau de même hauteur (couleur de l'activité à 25 %). AVEC UN PARAMÈTRE (valeurs réelles, GET /api/objectifs/valeurs) : points fins, UNE courbe de 1,5 px par activité
 *   à SA valeur propre (plus de cumul : les courbes peuvent se croiser), remplissage à 17 % ; transition animée (st.pw). Le début de la courbe démarre à pleine opacité à la date d'installation (ligne plate), la fin s'efface sur FADE px.
 *   REMPLISSAGES : dessinés par rang (le haut d'abord, la courbe du dessous TOUJOURS en dernier, au-dessus des autres), par segments où l'ordre est constant ; AU CROISEMENT seulement, fondu horizontal doux (WR de demi-largeur) ;
 *   une courbe qui ne change pas de rang n'a aucun fondu. Aucun dégradé de haut en bas. Avant aujourd'hui (pointillé) : traits et couleurs très grisés (clip gauche + saturate 0.08).
 *   Points proches : fusion « goutte d'eau » (filtre gooey), nombre AU-DESSUS du groupe une fois fusionnés.
 * TOUCHER UN POINT : ouvre l'ANCIEN arbre (inchangé : déléguer, fusionner, etc. y restent) avec le panneau de l'objectif (TMT.objectifsView.openEdit). Retour à cette vue : toucher de nouveau le volet Objectifs.
 * Branché par objectifs-arbre.js (show / hide) ; l'ancien arbre reste affiché dessous (invisible) pour que sa mise en page continue de publier les marges communes (--ar-top, --ar-bot, --ar-pad), copiées ici. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  function tr(s) { return typeof window.t === 'function' ? window.t(s) : s; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  var DAY = 86400000, MINS = 40, MAXS = 4400, SPAN0 = 3650, FADE = 36, PAST = .4, TMIN = 20, TMAX = 64, YS_MIN = .25, YS_MAX = 12, SENS = 2.6, PINCH = .75, WR = 28; // fenêtre visible en jours : de 40 jours à environ 12 ans
  var LV = [], LEV = [[5, 9], [3, 7, 11], [2, 4, 6, 8, 10, 12, 13]], G = [4, 2, 1]; // niveau d'apparition de chaque période (P1 = repère de l'année)
  LEV.forEach(function (a, l) { a.forEach(function (i) { LV[i - 1] = l; }); });
  var st = { shown: false, param: null, vparam: null, items: [], valeurs: {}, params: [], seq: 0, ls: Math.log(SPAN0), tls: Math.log(SPAN0), tr: 0, yo: 0, pi: 0, off: {}, pw: 0, ptw: 0, today: 0, loaded: false, inst: 0, ys: 1, axHi: false, axHiP: false };
  var tree = null, wrap = null, plot = null, host = null, hint = null, legend = null, pill = null, nameEl = null, dotsEl = null, chips = [], anc = null, vel = 0, down = 0, running = false;
  var lanes = [], vmax = 1, hits = [], raf = 0, anim = false, lastSvg = '', geo = { Lm: 296, xR: 308, Lc: 274, y0: 274, yTop: 14, ppd: 1 };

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
      var hasV = pts.length > 0, lo = 1e9, hi = -1e9; // plage où la courbe suit les valeurs PROPRES de cette activité : de sa première à sa dernière valeur réelle (annuelle ou périodique)
      an.forEach(function (a) { if (a.v != null) { lo = Math.min(lo, a.d); hi = Math.max(hi, a.d); } });
      L.pr.forEach(function (p) { if (p.own != null) { lo = Math.min(lo, p.d); hi = Math.max(hi, p.d); } });
      an.forEach(function (a) { if (a.v == null) a.v = interp(pts, a.d); });
      L.pr.forEach(function (p) { p.b = interp(pts, p.d); if (p.own == null) p.own = p.b; });
      L.pr.sort(function (a, b) { return a.d - b.d; });
      return { id: L.id, name: L.name, color: L.color, an: an, pr: L.pr, tot: L.tot, hasV: hasV, lo: lo, hi: hi };
    });
    // Échelle verticale stable (indépendante du zoom et du défilement) : la plus grande valeur propre d'une courbe.
    var mx = 0; lanes.forEach(function (L) { L.an.forEach(function (a) { mx = Math.max(mx, a.v); }); L.pr.forEach(function (p) { mx = Math.max(mx, p.own); }); });
    vmax = mx > 0 ? mx * 1.12 : 1;
  }

  // ---------- Vue : fenêtre (bord droit st.tr, largeur exp(st.ls) jours) ----------
  function resetView() { st.ls = st.tls = Math.log(SPAN0); st.tr = Math.exp(st.ls) - 60; } // le maintenant reste à gauche, légèrement décalé
  function limits() {
    var lo = 30, hi = 4600; lanes.forEach(function (L) { L.an.concat(L.pr).forEach(function (p) { hi = Math.max(hi, p.d + 400); }); });
    return [lo, hi]; // la limite gauche est la date d'installation (clampTr)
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
  function clampTr() { st.tr = cl(st.tr, st.inst + .97 * Math.exp(st.ls), limits()[1]); } // limite gauche : la date d'installation (moins 3 % de la fenêtre)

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
  function draw() {
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; } // un seul dessin par image (le geste et la mise à jour différée ne se doublent pas)
    if (!st.shown || !plot || !host) return;
    clampTr();
    var W = plot.clientWidth || 320, H = plot.clientHeight || 300, span = Math.exp(st.ls), pL = 6, pw = st.pw, trr = st.tr, pR = lerp(6, 50, pw), Lm = W - pL - pR, xR = pL + Lm, Lc = H - 26, lanesTop = 8, yTop = 14, y0 = Lc;
    var vis = lanes.filter(function (L) { return !st.off[L.id]; }), nL = vis.length, laneSz = nL ? (Lc - lanesTop) / nL : 0, T = cl(laneSz * .5, TMIN, TMAX), pd = paramDef(), INST = st.inst, ys = st.ys;
    st.yo = cl(st.yo, Math.min(0, (1 - ys) * (y0 - yTop)), 40); // le 0 peut sortir du cadre, jamais plus de 40 px sous l'axe
    var yo = st.yo, ppd = ys * (y0 - yTop) / vmax; // pixels par unité de valeur
    geo = { Lm: Lm, xR: xR, Lc: Lc, y0: y0, yTop: yTop, ppd: ppd };
    function pos(t) { return pL + Lm - (trr - t) * Lm / span; }
    function yS(c) { return y0 - yo - c * ppd; }
    var instX = pos(INST), tx0 = pos(0);
    function perOf(m) { var d = trr - (xR - m) * span / Lm, t = (st.today + d) * DAY; return gridYear(t) * 20 + periodOf(t); } // période (grille du serveur) sous une abscisse
    var o = '<defs><filter id="otGoo" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur in="SourceGraphic" stdDeviation="1.4" result="b"/><feColorMatrix in="b" mode="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 26 -12"/></filter>' +
      '<filter id="otGry" filterUnits="userSpaceOnUse" x="-60" y="-60" width="' + Math.max(1, tx0 + 60) + '" height="' + (H + 120) + '"><feColorMatrix type="saturate" values="0.08"/></filter>' +
      '<clipPath id="otCp"><rect x="0" y="' + lerp(0, 10, pw) + '" width="' + (xR + 4) + '" height="' + (Lc - lerp(0, 10, pw)) + '"/></clipPath>' +
      '<clipPath id="otCL"><rect x="-60" y="0" width="' + Math.max(0, tx0 + 60) + '" height="' + H + '"/></clipPath><clipPath id="otCR"><rect x="' + tx0 + '" y="0" width="' + Math.max(0, W + 60 - tx0) + '" height="' + H + '"/></clipPath>' +
      '<linearGradient id="otPmg" gradientUnits="userSpaceOnUse" x1="' + (tx0 - .5) + '" y1="0" x2="' + (tx0 + .5) + '" y2="0"><stop offset="0" class="otStopT" stop-opacity="' + lerp(PAST, 1, pw) + '"/><stop offset="1" class="otStopT" stop-opacity="1"/></linearGradient>' +
      '<mask id="otPm" maskUnits="userSpaceOnUse" mask-type="alpha" style="mask-type:alpha" x="0" y="0" width="' + W + '" height="' + H + '"><rect x="0" y="0" width="' + W + '" height="' + H + '" style="fill:url(#otPmg)"/></mask></defs>';
    if (st.axHi) o += '<rect class="otHi" x="4" y="' + Lc + '" width="' + (W - 8) + '" height="26" rx="8"/>';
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
    function Yv(Lk, x) { return lerp(Lk.cc, yS(vAt(Lk, Math.min(x, Lk.lx))), pw); }
    L2.forEach(function (Lk) { Lk.lx = Lk.all[Lk.all.length - 1].m; });
    // Échelle des valeurs à droite (avec un paramètre) : niveaux imbriqués qui apparaissent en fondu selon l'espacement en pixels.
    if (st.axHiP) o += '<rect class="otHi" x="' + (xR + 1) + '" y="10" width="' + Math.max(0, W - xR - 2) + '" height="' + (Lc - 10) + '" rx="8"/>';
    if (pw > .02 && pd) {
      var vmx = (y0 - yo - 12) / ppd, vmn = Math.max(0, -yo / ppd), tA = {}, unit = pd.unite ? ' ' + esc(pd.unite) : '', stp = [];
      for (var e = -2; e <= 9; e++) { stp.push(Math.pow(10, e)); stp.push(5 * Math.pow(10, e)); }
      stp.forEach(function (s2) { var a2 = cl((s2 * ppd - 22) / 12, 0, 1); if (a2 <= 0) return; for (var v = Math.floor(vmn / s2) * s2, n = 0; v <= vmx && n < 400; v += s2, n++) { var kk = String(Math.round(v * 1e6) / 1e6); tA[kk] = Math.max(tA[kk] || 0, a2); } });
      Object.keys(tA).forEach(function (kv) { var v = +kv, yy = y0 - yo - v * ppd; if (yy < 12 || yy > y0 + 1) return; var a3 = tA[kv] * pw; o += '<line class="otTk" x1="' + (xR + 2) + '" y1="' + yy + '" x2="' + (xR + 5) + '" y2="' + yy + '" opacity="' + (.35 * a3) + '"/><text class="otTl" x="' + (xR + 8) + '" y="' + (yy + 3.5) + '" font-size="10" opacity="' + a3 + '">' + fmt(v) + unit + '</text>'; });
    }
    var grid = [instX]; L2.forEach(function (Lk) { Lk.all.forEach(function (p) { grid.push(p.m); }); }); grid.sort(function (a, b) { return a - b; });
    // Remplissages : dégradés propres à chaque courbe, tracé réutilisé (<use>) par rang.
    var defs = '';
    L2.forEach(function (Lk) {
      var k = Lk.k, cc = Lk.cc, all = Lk.all, col = esc(Lk.L.color || ''), lx = Lk.lx, endX = lx + FADE * pw, fx = Math.max(all[0].m, instX + 1);
      var noG = perOf(all[0].m) <= perOf(instX), gx1 = noG ? fx - 1 : instX, sp2 = Math.max(endX - gx1, 2), o1 = cl((fx - gx1) / sp2, 0, 1), o2 = cl((lx - gx1) / sp2, o1, 1), o3 = Math.min(1, o2 + .5 / sp2);
      var GR = function (id, c, stops) { return '<linearGradient id="' + id + k + '" gradientUnits="userSpaceOnUse" x1="' + gx1 + '" y1="0" x2="' + endX + '" y2="0">' + stops.map(function (q) { return '<stop offset="' + q[0] + '" ' + (c ? 'style="stop-color:' + c + '"' : 'class="otStopB"') + ' stop-opacity="' + q[1] + '"/>'; }).join('') + '</linearGradient>'; };
      defs += GR('otGr', col, [[0, pw], [o1, 1], [o2, 1], [1, 0]]) + GR('otBg', null, [[0, pw], [o1, 1], [o2, 1], [1, 0]]) + GR('otSt', col, [[0, pw], [o1, 1], [o2, 1], [o3, 0]]);
      var xs = [instX].concat(grid.filter(function (x) { return x > instX && x < endX; })).concat([endX]);
      var pts = xs.map(function (x) { return { x: x, y: lerp(cc - T / 2, yS(vAt(Lk, Math.min(x, lx))), pw) }; }), bot = lerp(cc + T / 2, y0, pw);
      Lk.ld = curve(pts, 'M'); defs += '<path id="otAd' + k + '" d="' + Lk.ld + 'L' + endX + ' ' + bot + 'L' + instX + ' ' + bot + 'Z"/>';
    });
    o += '<defs>' + defs + '</defs>';
    // Ordre de dessin : par rang (le haut d'abord, la courbe du dessous TOUJOURS en dernier, au-dessus des autres), par segments où l'ordre est constant.
    // Seul un croisement de deux courbes a un fondu horizontal doux (WR de demi-largeur) ; une courbe qui ne change pas de rang a un clip net.
    var segs = [], xe = xR + 4;
    function ov(Lk, x) { return (x > Lk.lx + FADE * pw + 1 || x < instX - 1) ? -1e9 : vAt(Lk, Math.min(x, Lk.lx)); } // une courbe hors de sa plage vivante est ignorée
    function ord(x) { return L2.map(function (_, i) { return i; }).sort(function (a, b) { return ov(L2[b], x) - ov(L2[a], x); }); }
    if (pw > .02 && L2.length > 1) { var cur = null, ps0 = ''; for (var xx = 0; xx <= xe; xx += 2) { var od = ord(xx), sg = od.join(); if (cur === null) { cur = { x0: 0, ord: od }; ps0 = sg; } else if (sg !== ps0) { cur.x1 = xx - 1; segs.push(cur); cur = { x0: xx - 1, ord: od }; ps0 = sg; } } cur.x1 = xe; segs.push(cur); }
    else segs = [{ x0: 0, x1: xe, ord: L2.map(function (_, i) { return i; }) }];
    var s = '', cps = '', pmA = pw >= .999 ? '' : ' mask="url(#otPm)"'; // à pleine opacité (paramètre actif) le masque « avant aujourd'hui » est transparent : inutile
    if (L2.length) for (var idx = 0; idx < L2.length; idx++) segs.forEach(function (sg, n) {
      var tw = sg.x1 - sg.x0 + 2 * WR, oa = cl(2 * WR / tw, 0, 1), ob = cl((tw - 2 * WR) / tw, oa, 1), last = n === segs.length - 1, i = sg.ord[idx];
      var k = L2[i].k, op = lerp(.25, .17, pw), id = n + '_' + i, sr = n > 0 && segs[n - 1].ord.indexOf(i) !== idx, er = !last && segs[n + 1].ord.indexOf(i) !== idx, cx0 = sr ? sg.x0 - WR : sg.x0, cx1 = er ? sg.x1 + WR : sg.x1;
      cps += '<clipPath id="otSg' + id + '"><rect x="' + cx0 + '" y="0" width="' + (cx1 - cx0) + '" height="' + H + '"/></clipPath>' + (!sr && !er ? '' : '<linearGradient id="otSq' + id + '" gradientUnits="userSpaceOnUse" x1="' + (sg.x0 - WR) + '" y1="0" x2="' + (sg.x1 + WR) + '" y2="0"><stop offset="0" class="otStopT" stop-opacity="' + (sr ? 0 : 1) + '"/><stop offset="' + oa + '" class="otStopT"/><stop offset="' + ob + '" class="otStopT"/><stop offset="1" class="otStopT" stop-opacity="' + (er ? 0 : 1) + '"/></linearGradient><mask id="otSm' + id + '" maskUnits="userSpaceOnUse" mask-type="alpha" style="mask-type:alpha" x="' + cx0 + '" y="0" width="' + (cx1 - cx0) + '" height="' + H + '"><rect x="' + cx0 + '" y="0" width="' + (cx1 - cx0) + '" height="' + H + '" style="fill:url(#otSq' + id + ')"/></mask>');
      s += '<g opacity="' + (L2[i].L.hasV ? 1 : 1 - pw) + '"><g clip-path="url(#otSg' + id + ')"' + (!sr && !er ? '' : ' mask="url(#otSm' + id + ')"') + '><use href="#otAd' + k + '" style="fill:url(#otBg' + k + ')"/><g' + pmA + '><use href="#otAd' + k + '" style="fill:url(#otGr' + k + ')" opacity="' + op + '"/></g></g></g>';
    });
    o += '<defs>' + cps + '</defs>';
    // Courbes, traits et points de chaque activité (au-dessus de tous les remplissages).
    L2.forEach(function (Lk) {
      var L = Lk.L, k = Lk.k, col = esc(L.color || ''), t2 = '';
      if (pw > .02) t2 += '<path d="' + Lk.ld + '" fill="none" style="stroke:url(#otSt' + k + ')" stroke-width="1.5" stroke-linejoin="round" opacity="' + pw + '"/>';
      var hw = lerp(1.5, 3, pw), hh = lerp(T / 2, 3, pw);
      var shape = function (x, y, out) { return '<rect x="' + (x - hw) + '" y="' + (y - hh) + '" width="' + (2 * hw) + '" height="' + (2 * hh) + '" rx="' + hw + '" style="fill:' + col + '"' + (out ? ' opacity="' + (1 - pw) + '"' : '') + '/>'; };
      var ga = '', dots = '';
      Lk.an.forEach(function (a) {
        if (a.m < -20 || a.m > W + 20) return;
        var yy = Yv(Lk, a.m); ga += shape(a.m, yy, a.out); if (!(a.out && pw > .5)) hits.push({ x: a.m, y: yy, id: a.id });
        if (ra > 0 && a.n > 0) { var cnt = Math.min(a.n, 6); for (var d = 0; d < cnt; d++) dots += '<circle cx="' + (a.m + (d - (cnt - 1) / 2) * 4.5) + '" cy="' + (yy + hh + 7) + '" r="1.5" style="fill:' + col + '" opacity="' + (ra * (1 - pw)) + '"/>'; }
      });
      t2 += '<g filter="url(#otGoo)">' + ga + '</g>' + dots;
      if (ra > 0) {
        var ps = Lk.pr.filter(function (p) { return p.m > -20 && p.m < W + 20; }).sort(function (a, b) { return a.m - b.m; }), grp = [], cu = null, GAP = 2 * hw + 3;
        ps.forEach(function (p) { if (cu && p.m - cu.last < GAP) { cu.items.push(p); cu.last = p.m; } else { cu = { items: [p], last: p.m }; grp.push(cu); } });
        var gp = '', txt = '';
        grp.forEach(function (gr) {
          var n = gr.items.length, mean = gr.items.reduce(function (s2, p) { return s2 + p.m; }, 0) / n, gm = 0, my = 1e9;
          for (var q = 0; q < n; q++) { if (q) gm = Math.max(gm, gr.items[q].m - gr.items[q - 1].m); var yq = Yv(Lk, gr.items[q].m); my = Math.min(my, yq); gp += shape(gr.items[q].m, yq, gr.items[q].out); if (ra > .3 && !(gr.items[q].out && pw > .5)) hits.push({ x: gr.items[q].m, y: yq, id: gr.items[q].id }); }
          if (n > 1) { var al = cl((GAP - 3 - gm) / 2.5, 0, 1); if (al > 0) txt += '<text x="' + mean + '" y="' + (my - hh - 6) + '" style="fill:' + col + '" font-size="10" text-anchor="middle" opacity="' + al + '">' + n + '</text>'; }
        });
        t2 += '<g opacity="' + ra + '"><g filter="url(#otGoo)">' + gp + '</g>' + txt + '</g>';
      }
      s += '<g opacity="' + (L.hasV ? 1 : 1 - pw) + '"' + pmA + '>' + t2 + '</g>';
    });
    // Avant aujourd'hui : traits et couleurs très grisés (clip gauche), après : couleurs pleines (clip droit).
    o += '<defs><g id="otCnt">' + s + '</g></defs><g clip-path="url(#otCp)">' + (tx0 < W + 60 ? '<g clip-path="url(#otCR)"><use href="#otCnt"/></g>' : '') + (tx0 > -60 ? '<g clip-path="url(#otCL)" filter="url(#otGry)"><use href="#otCnt"/></g>' : '') + '</g>'; // une moitié entièrement hors écran n'est pas dessinée
    // Étiquettes de valeur au bord droit : pointillé coloré (ligne finie) + valeur encadrée, décalées de 18 px, effacées si la ligne sort du cadre.
    if (pw > .02 && pd) {
      var tg = [], unit2 = pd.unite ? ' ' + esc(pd.unite) : '';
      L2.forEach(function (Lk) {
        if (!Lk.L.hasV) return;
        var lx = Lk.lx; if (Lk.all[0].m > xR) return;
        var ended = lx < xR, xe2 = ended ? lx : xR; if (xe2 < pL) return;
        var yc = yS(vAt(Lk, xe2)), va = cl((yc - 10) / 12, 0, 1) * cl((Lc - yc + 2) / 10, 0, 1); if (va <= 0) return;
        tg.push({ Lk: Lk, va: va, y: yc, ty: cl(yc, 14, Lc - 8), ended: ended, xe: xe2, val: vAt(Lk, xe2) });
      });
      tg.sort(function (a, b) { return a.ty - b.ty; }); for (var q = 1; q < tg.length; q++) if (tg[q].ty < tg[q - 1].ty + 18) tg[q].ty = tg[q - 1].ty + 18;
      tg.forEach(function (g2) {
        var c = esc(g2.Lk.L.color || '');
        if (g2.ended) o += '<line x1="' + g2.xe + '" y1="' + g2.y + '" x2="' + xR + '" y2="' + g2.y + '" style="stroke:' + c + '" stroke-width="1.2" stroke-dasharray="2 3" opacity="' + (.85 * pw * g2.va) + '"/>';
        o += '<g opacity="' + (pw * g2.va) + '"><rect class="otTagBg" x="' + (xR + 3) + '" y="' + (g2.ty - 8) + '" width="46" height="16" rx="4" style="stroke:' + c + '" stroke-width="1.2"/><text x="' + (xR + 26) + '" y="' + (g2.ty + 3.5) + '" style="fill:' + c + '" font-size="10" text-anchor="middle">' + fmt(g2.val) + unit2 + '</text></g>';
      });
    }
    if (tx0 > pL && tx0 < xR) o += '<line class="otToday" x1="' + tx0 + '" y1="4" x2="' + tx0 + '" y2="' + Lc + '" stroke-width="1" stroke-dasharray="2 4"/>'; // pointillé « aujourd'hui », au-dessus des couches
    lastSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(tr('Arbre dans le temps')) + '">' + o + '</svg>'; // noms d'activité et couleurs échappés (esc) ; le reste = nombres calculés
    if (typeof DOMParser !== 'undefined') { var doc = new DOMParser().parseFromString(lastSvg, 'image/svg+xml'); patch(host, doc.documentElement); } // analyse XML (pas d'innerHTML) : seuls des nombres et des textes échappés (esc) y sont écrits
    hint.classList.toggle('hidden', !!st.items.length || !st.loaded);
    if (!st.items.length) hint.textContent = tr('Aucun objectif.');
    wrap.setAttribute('data-param', st.param || '');
  }

  // ---------- Animation : zoom lissé, transition du paramètre, inertie ; le zoom reste ancré sous le doigt (anc) ----------
  function kick() { if (running) return; running = true; window.requestAnimationFrame(loop); }
  function loop() {
    var go = false;
    if (Math.abs(st.tls - st.ls) > .0005) { st.ls += (st.tls - st.ls) * .3; go = true; } else st.ls = st.tls;
    if (Math.abs(st.ptw - st.pw) > .005) { st.pw += (st.ptw - st.pw) * .18; go = true; } else st.pw = st.ptw;
    if (anc) st.tr = anc.day + (geo.xR - anc.px) * Math.exp(st.ls) / geo.Lm;
    if (down === 0 && Math.abs(vel) > .03) { st.tr -= vel / geo.Lm * Math.exp(st.ls); vel *= .93; go = true; } else if (down === 0) vel = 0;
    draw();
    if (go || down > 0) window.requestAnimationFrame(loop); else { running = false; anc = null; }
  }
  function dayAt(px) { return st.tr - (geo.xR - px) * Math.exp(st.ls) / geo.Lm; }
  function clampLs(v) { return cl(v, Math.log(MINS), Math.log(MAXS)); }

  // ---------- Gestes : un doigt déplace (inertie), deux doigts et molette zooment (ancrés), bande des dates = zoom du temps, bord droit = zoom vertical ----------
  function bindGestures() {
    var ptr = {}, d0 = 0, s0 = 0, tap = null, mode = '', pa = null, lastT = 0;
    function n() { return Object.keys(ptr).length; }
    function dist() { var k = Object.keys(ptr); return Math.abs(ptr[k[0]].x - ptr[k[1]].x) + 1; }
    function rect() { return plot.getBoundingClientRect ? plot.getBoundingClientRect() : { left: 0, top: 0 }; }
    function midPx() { var k = Object.keys(ptr); return (ptr[k[0]].x + ptr[k[1]].x) / 2 - rect().left; }
    function light(a, b) { if (st.axHi !== a || st.axHiP !== b) { st.axHi = a; st.axHiP = b; schedule(); } } // la zone touchée s'éclaircit pendant le geste
    plot.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true }); // le geste ne fait jamais passer à la page voisine (pager R20)
    plot.addEventListener('pointerdown', function (e) {
      if (plot.setPointerCapture) { try { plot.setPointerCapture(e.pointerId); } catch (x) { /* ignoré */ } }
      if (!running) st.tls = st.ls;
      ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; down = n(); vel = 0; lastT = e.timeStamp || 0;
      var r = rect(), px = e.clientX - r.left, py = e.clientY - r.top;
      if (n() === 1) {
        tap = { x: e.clientX, y: e.clientY, ok: true };
        mode = py >= geo.Lc - 4 ? 'dates' : (st.pw > .5 && px >= geo.xR && py > 10 ? 'valeurs' : ''); // bande des dates = zoom du temps ; bord droit (avec un paramètre) = zoom des valeurs
        if (mode) tap.ok = false;
        anc = mode === 'dates' ? { day: dayAt(px), px: px } : null;
        pa = mode === 'valeurs' ? { py: py, v: (geo.y0 - st.yo - py) / geo.ppd } : null;
        light(mode === 'dates', mode === 'valeurs');
      } else { mode = ''; pa = null; light(false, false); if (tap) tap.ok = false; if (n() === 2) { d0 = dist(); s0 = st.tls; var m = midPx(); anc = { day: dayAt(m), px: m }; } }
      kick();
    });
    plot.addEventListener('pointermove', function (e) {
      if (!ptr[e.pointerId]) return;
      var prev = ptr[e.pointerId]; ptr[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (tap && (Math.abs(e.clientX - tap.x) > 8 || Math.abs(e.clientY - tap.y) > 8)) tap.ok = false;
      if (n() === 1) {
        var dx = e.clientX - prev.x, dy = e.clientY - prev.y, ts = e.timeStamp || 0, dt = Math.max(1, ts - lastT); lastT = ts;
        if (mode === 'dates') st.tls = clampLs(st.tls + dx / geo.Lm * SENS); // droite = dézoome, gauche = zoome, ancré sous le doigt
        else if (mode === 'valeurs') { st.ys = cl(st.ys * Math.exp(-dy * .008), YS_MIN, YS_MAX); st.yo = geo.y0 - pa.py - pa.v * st.ys * (geo.y0 - geo.yTop) / vmax; } // zoom vertical ancré au point touché
        else { st.tr = st.tr - dx / geo.Lm * Math.exp(st.ls); vel = .7 * vel + .3 * (dx / dt * 16); if (st.pw > .5) st.yo -= dy; } // glisser vertical avec un paramètre : décale la vue
      } else if (n() === 2) { st.tls = clampLs(s0 + PINCH * Math.log(d0 / dist())); if (anc) anc.px = midPx(); }
      kick();
    });
    function up(e, canTap) {
      if (!ptr[e.pointerId]) return;
      var was = n(), t = tap; delete ptr[e.pointerId]; d0 = 0; down = n();
      if (was === 1 && t && t.ok && canTap) tapAt(e.clientX, e.clientY);
      if (down === 1) anc = null;
      if (down === 0) { tap = null; mode = ''; pa = null; light(false, false); }
      kick();
    }
    plot.addEventListener('pointerup', function (e) { up(e, true); }); plot.addEventListener('pointercancel', function (e) { up(e, false); });
    plot.addEventListener('wheel', function (e) { e.preventDefault(); if (!running) st.tls = st.ls; var px = (e.clientX || 0) - rect().left; anc = { day: dayAt(px), px: px }; st.tls = clampLs(st.tls + e.deltaY * .0012); kick(); }, { passive: false });
  }
  function tapAt(cx, cy) { // le point le plus proche, dans une zone de toucher de 44 px
    var r = plot.getBoundingClientRect ? plot.getBoundingClientRect() : { left: 0, top: 0 }, x = cx - r.left, y = cy - r.top, best = null, bd = 22;
    hits.forEach(function (h) { var d = Math.hypot(h.x - x, h.y - y); if (d <= bd) { bd = d; best = h; } });
    if (best) openObjectif(best.id);
  }

  // ---------- Rangée sous l'axe des dates : pastille de paramètre (glisser gauche/droite) + une puce par activité (toucher = afficher/masquer) ----------
  function options() { return [null].concat(st.params.map(function (p) { return p.cle; })); }
  function renderPill() {
    if (!pill) return;
    var pd = paramDef(), op = options(); nameEl.textContent = pd ? pd.nom : tr('Aucun paramètre'); dotsEl.textContent = '';
    op.forEach(function (_, i) { var d = el('span', 'otDot' + (i === st.pi ? ' on' : '')); dotsEl.appendChild(d); });
  }
  function stepParam(dir) { var op = options(), j = cl(st.pi + dir, 0, op.length - 1); if (j !== st.pi) setParam(op[j]); }
  function renderChips() {
    if (!legend) return;
    chips.forEach(function (c) { legend.removeChild(c); }); chips = [];
    lanes.forEach(function (L) {
      var on = !st.off[L.id], b = el('button', 'otChip' + (on ? ' on' : ' cmpGlass'), L.name || ''); b.type = 'button'; b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) b.style.background = L.color || ''; // couleur de donnée de l'activité (R16)
      b.addEventListener('click', function () {
        var now = !st.off[L.id], shown = lanes.filter(function (q) { return !st.off[q.id]; }).length;
        if (now && shown === 1) return; // au moins une activité reste affichée
        st.off[L.id] = now; renderChips(); schedule();
      });
      legend.appendChild(b); chips.push(b);
    });
  }
  function bindPill() {
    var d = null;
    pill.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
    legend.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
    pill.addEventListener('pointerdown', function (e) { if (pill.setPointerCapture) { try { pill.setPointerCapture(e.pointerId); } catch (x) { /* ignoré */ } } d = { x: e.clientX, dx: 0 }; });
    pill.addEventListener('pointermove', function (e) { if (!d) return; d.dx = e.clientX - d.x; nameEl.style.transform = 'translateX(' + cl(d.dx * .5, -30, 30) + 'px)'; });
    function end() { if (!d) return; var dx = d.dx; d = null; nameEl.style.transform = ''; if (dx < -30) stepParam(1); else if (dx > 30) stepParam(-1); }
    pill.addEventListener('pointerup', end); pill.addEventListener('pointercancel', end);
    pill.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') { e.preventDefault(); stepParam(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); stepParam(1); } });
  }
  function setParam(v) {
    st.param = v || null; st.pi = Math.max(0, options().indexOf(st.param));
    if (st.param) { st.vparam = st.param; prepare(); } st.ptw = st.param ? 1 : 0; renderPill(); kick();
  }

  // ---------- Toucher un point : l'ancien arbre, avec le panneau de l'objectif ----------
  function openObjectif(id) {
    hide();
    if (TMT.objectifsArbre && TMT.objectifsArbre.render) TMT.objectifsArbre.render();
    if (TMT.objectifsView && TMT.objectifsView.openEdit) TMT.objectifsView.openEdit(id);
  }

  // ---------- Montage, chargement, affichage ----------
  function copyMargins() { // le cadre de l'ancien arbre (posé entre l'en-tête et la barre du bas) est la source unique des marges verticales ; l'axe des prix est collé au bord de l'écran
    if (!tree || !wrap) return;
    ['--ar-top', '--ar-bot', '--ar-pad'].forEach(function (k) { var v = tree.style.getPropertyValue(k); if (v) wrap.style.setProperty(k, v); });
  }
  function build() {
    tree = document.getElementById('goalsObjArbre'); if (!tree || !tree.parentNode || wrap) return;
    wrap = el('div', 'otWrap hidden'); wrap.id = 'goalsObjTemps';
    plot = el('div', 'otPlot'); host = el('div', 'otSvg'); hint = el('p', 'hint cmpEmpty otEmpty hidden'); plot.appendChild(host); plot.appendChild(hint);
    plot.setAttribute('aria-label', tr('Arbre dans le temps'));
    legend = el('div', 'otLeg'); pill = el('button', 'otPill cmpGlass'); pill.type = 'button'; pill.setAttribute('aria-label', tr('Paramètre'));
    nameEl = el('span', 'otPillName'); dotsEl = el('span', 'otPillDots'); pill.appendChild(nameEl); pill.appendChild(dotsEl); legend.appendChild(pill);
    wrap.appendChild(plot); wrap.appendChild(legend);
    tree.parentNode.insertBefore(wrap, tree.nextSibling);
    bindGestures(); bindPill(); renderPill();
    if (window.MutationObserver) new MutationObserver(copyMargins).observe(tree, { attributes: true, attributeFilter: ['style'] });
    if (window.ResizeObserver) new ResizeObserver(function () { if (st.shown) schedule(); }).observe(wrap);
  }
  function load(tries) {
    var n = ++st.seq;
    return Promise.all([TMT.api('GET', '/api/objectifs?filtre=tous'), TMT.api('GET', '/api/objectifs/valeurs').catch(function () { return { parametres: [], valeurs: {} }; })]).then(function (rs) {
      if (n !== st.seq) return;
      st.items = ((rs[0] && rs[0].objectifs) || []).filter(function (o) { return !o.isMacro && !o.abandoned; }); // sans date : posé à aujourd'hui
      st.params = (rs[1] && rs[1].parametres) || []; st.valeurs = (rs[1] && rs[1].valeurs) || {};
      if (st.param && !paramDef()) { st.param = null; st.pi = 0; st.ptw = 0; st.pw = 0; }
      st.loaded = true; prepare(); renderPill(); renderChips(); draw();
    }).catch(function (e) { st.err = e && e.message; if (n === st.seq && st.shown && (tries || 0) < 3) window.setTimeout(function () { if (n === st.seq && st.shown) load((tries || 0) + 1); }, 1500); }); // réseau lent ou session pas encore prête : on réessaie, l'écran reste tel quel
  }
  function show() {
    build(); if (!wrap) return;
    st.shown = true; st.param = null; st.vparam = null; st.pi = 0; st.pw = 0; st.ptw = 0; st.ys = 1; st.yo = 0; st.off = {}; st.axHi = st.axHiP = false; anc = null; vel = 0; down = 0;
    wrap.classList.remove('hidden'); tree.classList.add('otUnder'); document.documentElement.classList.add('otOn');
    copyMargins(); resetView(); prepare(); renderPill(); renderChips(); draw();
    load();
  }
  function hide() {
    st.shown = false; st.seq += 1;
    if (wrap) wrap.classList.add('hidden'); if (tree) tree.classList.remove('otUnder'); document.documentElement.classList.remove('otOn');
  }
  TMT.objectifsTemps = { show: show, hide: hide, isShown: function () { return st.shown; }, setParam: setParam, state: function () { return st; }, model: function () { return { lanes: lanes, vmax: vmax, hits: hits }; }, redraw: draw, svg: function () { return lastSvg; }, geo: function () { return geo; } };
})();
