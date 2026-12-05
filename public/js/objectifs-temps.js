/* Noèsis TimeTracker — Feuille de route : « Arbre dans le temps » (vue d'ensemble des objectifs ; version finale validée par Émilien le 5 déc. 2026 : maquettes/arbre-temps-final.html est la spécification).
 * ARRIVÉE du volet Objectifs : un SEUL tracé SVG (axe des dates en bas, une bande par activité) + UN bouton « Paramètre ». Aucun bouton de zoom, aucune ligne d'axe ni quadrillage.
 * GESTES (façon TradingView) : un doigt déplace dans le temps, deux doigts (pincement) et molette zooment ; le bord DROIT reste fixe pendant le zoom.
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
  var DAY = 86400000, MINS = 40, MAXS = 4400, SPAN0 = 3650; // fenêtre visible en jours : de 40 jours à environ 12 ans
  var LV = [], LEV = [[5, 9], [3, 7, 11], [2, 4, 6, 8, 10, 12, 13]], G = [4, 2, 1]; // niveau d'apparition de chaque période (P1 = repère de l'année)
  LEV.forEach(function (a, l) { a.forEach(function (i) { LV[i - 1] = l; }); });
  var st = { shown: false, param: null, vparam: null, items: [], valeurs: {}, params: [], seq: 0, ls: Math.log(SPAN0), tr: 0, pw: 0, ptw: 0, today: 0, loaded: false };
  var tree = null, wrap = null, plot = null, host = null, btn = null, hint = null;
  var lanes = [], vmax = 1, hits = [], raf = 0, anim = false, lastSvg = '';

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
  function offOf(t) { return Math.round(t / DAY) - st.today; } // millisecondes (minuit UTC) → jours depuis aujourd'hui

  // ---------- Données : deux niveaux par activité ----------
  function interp(a, x) { if (!a.length) return 0; if (x <= a[0].m) return a[0].v; for (var i = 1; i < a.length; i++) if (x <= a[i].m) { var f = (x - a[i - 1].m) / ((a[i].m - a[i - 1].m) || 1); return lerp(a[i - 1].v, a[i].v, f); } return a[a.length - 1].v; }
  function prepare() {
    st.today = Math.round(today0() / DAY);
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
    var lo = 30, hi = 4600; lanes.forEach(function (L) { L.an.concat(L.pr).forEach(function (p) { lo = Math.min(lo, p.d + 60); hi = Math.max(hi, p.d + 400); }); });
    return [lo, hi];
  }
  function setLs(v) { st.ls = cl(v, Math.log(MINS), Math.log(MAXS)); }
  function schedule() { if (raf) return; raf = window.requestAnimationFrame(function () { raf = 0; draw(); }); }

  function draw() {
    if (!st.shown || !plot || !host) return;
    var W = plot.clientWidth || 320, H = plot.clientHeight || 300, span = Math.exp(st.ls), pL = 12, Lm = W - 24, Lc = H - 34, lanesTop = 34, nL = lanes.length, pw = st.pw, trr = st.tr;
    var laneSz = nL ? (Lc - lanesTop) / nL : 0, y0 = Lc - 6, yTop = 40, pd = paramDef();
    function pos(t) { return pL + Lm - (trr - t) * Lm / span; }
    var o = '<defs><filter id="otGoo" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur in="SourceGraphic" stdDeviation="1.4" result="b"/><feColorMatrix in="b" mode="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 26 -12"/></filter></defs>';
    var pxD = Lm / span, pxP = 28 * pxD, tk = Lc + 4, yb = Lc + 28, ra = cl((pxP - 7) / 8, 0, 1);
    hits = [];
    // Axe : seulement de petits traits (longs pour les années, courts pour les périodes), alignés sur leur date.
    var ty0 = new Date((st.today + trr - span) * DAY).getUTCFullYear() - 1, ty1 = new Date((st.today + trr) * DAY).getUTCFullYear() + 1;
    for (var y = ty0; y <= ty1; y++) {
      var j = offOf(anchor(y)), jn = offOf(anchor(y + 1)), x = pos(j), yw = (jn - j) * pxD, big = y % 5 === 0;
      if (x > pL + 8 && x < W - 8) {
        o += '<line class="otTk" x1="' + x + '" y1="' + tk + '" x2="' + x + '" y2="' + (tk + (big ? 13 : 10)) + '" opacity="' + (big ? .7 : .45) + '"/>';
        o += '<text class="otTx" x="' + x + '" y="' + (yb + 4) + '" font-size="' + (big ? 12 : 11) + '" font-weight="' + (big ? 600 : 400) + '" text-anchor="middle">' + (yw > 44 ? y : '’' + String(y).slice(2)) + '</text>';
      }
      for (var i = 2; i <= 13; i++) {
        var l = LV[i - 1], cx = pos(j + (i - 1) * 28); if (cx < pL + 8 || cx > W - 8) continue;
        var a = cl((G[l] * pxP - 28) / 10, 0, 1), dt = cx - x; if (dt < 30) a *= cl((dt - 20) / 10, 0, 1);
        var dn = pos(jn) - cx; if (dn < 30) a *= cl((dn - 20) / 10, 0, 1);
        if (a > 0) {
          o += '<line class="otTk" x1="' + cx + '" y1="' + tk + '" x2="' + cx + '" y2="' + (tk + 5) + '" opacity="' + (.4 * a) + '"/>';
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
    function cum(k, x) { var s = 0; for (var q = 0; q <= k; q++) s += interp(L2[q].all, x); return s; }
    function yS(c) { return y0 - c / vmax * (y0 - yTop); }
    var grid = []; L2.forEach(function (Lk) { Lk.all.forEach(function (p) { grid.push(p.m); }); }); grid.sort(function (a, b) { return a - b; });
    var maxc = nL > 3 ? 5 : 10, lx = pL;
    L2.forEach(function (Lk) {
      var L = Lk.L, k = Lk.k, cc = Lk.cc, all = Lk.all, col = esc(L.color || ''), lv = L.hasV ? 1 : 1 - pw;
      var nm = L.name.length > maxc ? L.name.slice(0, maxc - 1) + '…' : L.name, label = esc(nm + ' ' + L.tot), pwid = Math.max(54, Math.round(16 + 6.3 * (nm.length + String(L.tot).length + 1)));
      var g = '<g opacity="' + lv + '">';
      if (all.length) {
        var left = lerp(all[0].m, grid[0], pw), right = lerp(all[all.length - 1].m, grid[grid.length - 1], pw);
        var xs = [left].concat(grid.filter(function (x) { return x > left && x < right; })).concat([right]), top_ = '', bot_ = '', line = '';
        xs.forEach(function (x, i) { var yt = lerp(cc - 7, yS(cum(k, x)), pw); top_ += (i ? 'L' : 'M') + x + ' ' + yt; line += (i ? 'L' : 'M') + x + ' ' + yt; });
        for (var i = xs.length - 1; i >= 0; i--) { var x2 = xs[i]; bot_ += 'L' + x2 + ' ' + lerp(cc + 7, k ? yS(cum(k - 1, x2)) : y0, pw); }
        g += '<path d="' + top_ + bot_ + 'Z" style="fill:' + col + '" opacity="' + lerp(.25, .4, pw) + '"/>';
        if (pw > .02) g += '<path d="' + line + '" fill="none" style="stroke:' + col + '" stroke-width="1.5" stroke-linejoin="round" opacity="' + pw + '"/>';
        var Yp = function (x) { return lerp(cc, yS(cum(k, x)), pw); }, hw = lerp(1.5, 3, pw), hh = lerp(7, 3, pw);
        var shape = function (x, y) { return '<rect x="' + (x - hw) + '" y="' + (y - hh) + '" width="' + (2 * hw) + '" height="' + (2 * hh) + '" rx="' + hw + '" style="fill:' + col + '"/>'; };
        var ga = '', dots = '';
        Lk.an.forEach(function (a) {
          if (a.m < -20 || a.m > W + 20) return;
          var yy = Yp(a.m); ga += shape(a.m, yy); hits.push({ x: a.m, y: yy, id: a.id });
          if (ra > 0 && a.n > 0) { var cnt = Math.min(a.n, 6); for (var d = 0; d < cnt; d++) dots += '<circle cx="' + (a.m + (d - (cnt - 1) / 2) * 4.5) + '" cy="' + (yy + hh + 7) + '" r="1.5" style="fill:' + col + '" opacity="' + ra + '"/>'; }
        });
        g += '<g filter="url(#otGoo)">' + ga + '</g>' + dots;
        if (ra > 0) {
          var ps = Lk.pr.filter(function (p) { return p.m > -20 && p.m < W + 20; }), grp = [], cur = null, GAP = 2 * hw + 3;
          ps.forEach(function (p) { if (cur && p.m - cur.last < GAP) { cur.items.push(p); cur.last = p.m; } else { cur = { items: [p], last: p.m }; grp.push(cur); } });
          var gp = '', txt = '';
          grp.forEach(function (gr) {
            var n = gr.items.length, mean = gr.items.reduce(function (s, p) { return s + p.m; }, 0) / n, gm = 0, my = 1e9;
            for (var q = 0; q < n; q++) { if (q) gm = Math.max(gm, gr.items[q].m - gr.items[q - 1].m); var yq = Yp(gr.items[q].m); my = Math.min(my, yq); gp += shape(gr.items[q].m, yq); if (ra > .3) hits.push({ x: gr.items[q].m, y: yq, id: gr.items[q].id }); }
            if (n > 1) { var al = cl((GAP - 3 - gm) / 2.5, 0, 1); if (al > 0) txt += '<text x="' + mean + '" y="' + (my - hh - 6) + '" style="fill:' + col + '" font-size="10" text-anchor="middle" opacity="' + al + '">' + n + '</text>'; }
          });
          g += '<g opacity="' + ra + '"><g filter="url(#otGoo)">' + gp + '</g>' + txt + '</g>';
        }
      }
      // Pastille de l'activité : au repos à gauche de sa bande, avec un paramètre en légende en haut (texte en creux).
      g += '<rect x="' + pL + '" y="' + (lanesTop + k * laneSz + 2) + '" width="' + pwid + '" height="20" rx="10" style="fill:' + col + '" opacity="' + (.92 * (1 - pw)) + '"/><text class="otPillT" x="' + (pL + pwid / 2) + '" y="' + (lanesTop + k * laneSz + 16) + '" font-size="11" text-anchor="middle" opacity="' + (1 - pw) + '">' + label + '</text>';
      g += '<rect x="' + lx + '" y="6" width="' + pwid + '" height="20" rx="10" style="fill:' + col + '" opacity="' + (.92 * pw) + '"/><text class="otPillT" x="' + (lx + pwid / 2) + '" y="20" font-size="11" text-anchor="middle" opacity="' + pw + '">' + label + '</text></g>';
      lx += pwid + 4;
      o += g;
    });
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
    var ptr = {}, d0 = 0, s0 = 0, tap = null;
    function n() { return Object.keys(ptr).length; }
    function dist() { var k = Object.keys(ptr); return Math.abs(ptr[k[0]].x - ptr[k[1]].x) + 1; }
    plot.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true }); // le geste ne fait jamais passer à la page voisine (pager R20)
    plot.addEventListener('pointerdown', function (e) {
      if (plot.setPointerCapture) { try { plot.setPointerCapture(e.pointerId); } catch (x) { /* ignoré */ } }
      ptr[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (n() === 1) tap = { x: e.clientX, y: e.clientY, ok: true }; else { if (tap) tap.ok = false; if (n() === 2) { d0 = dist(); s0 = st.ls; } }
    });
    plot.addEventListener('pointermove', function (e) {
      if (!ptr[e.pointerId]) return;
      var prev = ptr[e.pointerId].x; ptr[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (tap && (Math.abs(e.clientX - tap.x) > 8 || Math.abs(e.clientY - tap.y) > 8)) tap.ok = false;
      if (n() === 1) { var lim = limits(); st.tr = cl(st.tr - (e.clientX - prev) / ((plot.clientWidth || 320) - 24) * Math.exp(st.ls), lim[0], lim[1]); }
      else if (n() === 2) setLs(s0 + Math.log(d0 / dist()));
      schedule();
    });
    function up(e, canTap) {
      if (!ptr[e.pointerId]) return;
      var was = n(), t = tap; delete ptr[e.pointerId]; d0 = 0;
      if (was === 1 && t && t.ok && canTap) tapAt(e.clientX, e.clientY);
      if (n() === 0) tap = null;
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
    st.shown = true; st.param = null; st.vparam = null; st.pw = 0; st.ptw = 0;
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
