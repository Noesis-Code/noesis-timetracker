/* Noèsis TimeTracker — Feuille de route : « Arbre dans le temps » (vue d'ensemble des objectifs, 5 déc. 2026, ordre d'Émilien).
 * ARRIVÉE du volet Objectifs : seulement (1) les POINTS d'objectifs posés directement sur le fond, l'axe du temps allant de GAUCHE à DROITE (maintenant à gauche), (2) l'AXE DES DATES du bas, (3) UN bouton « Paramètre ».
 * TROIS paliers de zoom, chacun ne montre QUE les objectifs de son type (le même que l'arbre : `timeLevel` du serveur) : périodique (fenêtre d'un an), annuel (5 ans), pluriannuel (10 ans).
 * AXE DES DATES (en bas, seule zone qui capte le geste) : glisser horizontalement dessus = changer de palier (vers la droite : zoomer vers le périodique ; vers la gauche : reculer vers le pluriannuel), pincer à deux doigts = idem
 *   (écarter = périodique, rapprocher = pluriannuel), Ctrl + molette sur ordinateur (vers l'avant = zoomer). Aucune barre ni bouton de zoom : le geste vit sur l'axe lui-même.
 * BOUTON « Paramètre » : pop-up en verre CENTRÉ (✕ en haut à droite) avec la règle graduée (TMT.ui.ruler, composants.js). Choisir un paramètre (ex. Bénéfice) ne garde que les objectifs qui ont une valeur pour lui
 *   et place chaque point de haut en bas proportionnellement à sa valeur (GET /api/objectifs/valeurs, lecture seule : la saisie viendra avec le simulateur) ; « Aucun » ré-affiche tous les points.
 * TOUCHER UN POINT : ouvre l'ANCIEN arbre (inchangé : déléguer, fusionner, etc. y restent) avec le panneau de l'objectif (TMT.objectifsView.openEdit). Retour à cette vue : toucher de nouveau le volet Objectifs.
 * Branché par objectifs-arbre.js (showBase / reopen / hide) ; l'ancien arbre reste affiché dessous (invisible) pour que sa mise en page continue de publier les marges communes (--ar-*), copiées ici. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  function tr(s) { return typeof window.t === 'function' ? window.t(s) : s; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  var DAY = 86400000, STEP = 56; // STEP : glissement (px) sur l'axe qui change d'un palier
  var PALIERS = [ // du plus fin au plus large ; span = jours visibles
    { key: 'periode', nom: 'Périodique', span: 365, tick: 'month' },
    { key: 'annee', nom: 'Annuel', span: 5 * 365, tick: 'year' },
    { key: 'pluriannuel', nom: 'Pluriannuel', span: 10 * 365, tick: 'year' }
  ];
  var st = { shown: false, palier: 'pluriannuel', t0: 0, param: null, items: [], valeurs: {}, params: [], seq: 0 };
  var tree = null, wrap = null, plot = null, yax = null, ticks = null, btn = null, hint = null;
  var dots = {}, raf = 0;

  function today0() { var d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
  function ms(iso) { return Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z'); }
  function when(o) { return o.endDate ? ms(o.endDate) : today0(); }
  function idx() { for (var i = 0; i < PALIERS.length; i++) if (PALIERS[i].key === st.palier) return i; return 2; }
  function pal() { return PALIERS[idx()]; }
  function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function lang() { return document.documentElement.lang || 'fr'; }
  function valueOf(o) { var m = st.valeurs[st.param]; return m && m[o.id] != null ? m[o.id] : null; }
  function paramDef() { for (var i = 0; i < st.params.length; i++) if (st.params[i].cle === st.param) return st.params[i]; return null; }
  function ofPalier() { return st.items.filter(function (o) { return !o.timeLevel || o.timeLevel === st.palier; }); } // sans palier connu : visible à tous les paliers, jamais perdu
  // Points affichés : le palier d'abord ; avec un paramètre, seulement ceux qui ont une valeur (les autres disparaissent).
  function shownItems() { var l = ofPalier(); return st.param ? l.filter(function (o) { return valueOf(o) != null; }) : l; }
  function niceMax(v) { v *= 1.1; var e = Math.pow(10, Math.floor(Math.log10(v))), s = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]; for (var i = 0; i < s.length; i++) if (s[i] * e >= v) return s[i] * e; return 10 * e; }

  function resetT0() { st.t0 = today0() - pal().span * DAY / 12; } // le maintenant reste à gauche, légèrement décalé
  function schedule() { if (raf) return; raf = window.requestAnimationFrame(function () { raf = 0; draw(); }); }

  // ---------- Dessin : points, repères d'axe, légende ----------
  function monthName(t) { return new Date(t).toLocaleDateString(lang(), { month: 'short', timeZone: 'UTC' }).replace('.', ''); }
  function drawTicks(W) {
    var P = pal(), span = P.span * DAY, t0 = st.t0, d = new Date(t0), out = [];
    ticks.textContent = '';
    if (P.tick === 'month') {
      var y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, step = Math.max(1, Math.ceil(48 / (W / 12)));
      for (var k = 0; k < 40; k++) { var t = Date.UTC(y, m + k, 1); if (t > t0 + span) break; if (k % step === 0 && t >= t0) out.push({ t: t, s: new Date(t).getUTCMonth() === 0 ? String(new Date(t).getUTCFullYear()) : monthName(t) }); }
    } else {
      var y0 = d.getUTCFullYear() + 1, stepY = Math.max(1, Math.ceil(44 / (W / (P.span / 365))));
      for (var yy = y0; Date.UTC(yy, 0, 1) <= t0 + span; yy++) if ((yy - y0) % stepY === 0) out.push({ t: Date.UTC(yy, 0, 1), s: String(yy) });
    }
    out.forEach(function (o) { var s = el('span', null, o.s); s.style.left = ((o.t - t0) / span * 100) + '%'; ticks.appendChild(s); });
  }
  function draw() {
    if (!st.shown || !plot) return;
    var P = pal(), span = P.span * DAY, t0 = st.t0, W = plot.clientWidth, H = plot.clientHeight, all = shownItems(), pd = paramDef();
    var anyIn = false, used = {};
    // Ordonnée : sans paramètre, une ligne par activité (couleur de l'activité) ; avec un paramètre, proportionnelle à la valeur (du haut = la plus grande), sur une échelle propre au palier (stable pendant le défilement).
    var lanes = [], ymax = 0;
    if (st.param) { ymax = all.length ? niceMax(Math.max.apply(null, all.map(function (o) { return valueOf(o); }))) : 1; }
    else { ofPalier().forEach(function (o) { if (lanes.indexOf(o.activity.id) < 0) lanes.push(o.activity.id); }); lanes.sort(function (a, b) { return a - b; }); }
    var placed = [];
    all.slice().sort(function (a, b) { return when(a) - when(b); }).forEach(function (o) {
      var x = (when(o) - t0) / span;
      if (x < 0.02 || x > 0.98) return; // un point à cheval sur le bord du tracé serait coupé en deux : il apparaît en entrant franchement
      anyIn = true;
      var yPct, v = st.param ? valueOf(o) : null;
      if (st.param) {
        var qx = x * W, qy = (90 - v / ymax * 80) / 100 * H, tr2 = 0; // même année, même valeur : décalés l'un de l'autre (horizontalement) pour ne pas se superposer
        while (tr2 < 6 && placed.some(function (q) { return Math.abs(q.x - qx) < 14 && Math.abs(q.y - qy) < 14; })) { tr2 += 1; qx += (tr2 % 2 ? 1 : -1) * Math.ceil(tr2 / 2) * 14; }
        placed.push({ x: qx, y: qy }); yPct = qy / H * 100; x = qx / W;
      }
      else {
        var li = lanes.indexOf(o.activity.id); yPct = 8 + (li + 0.5) / lanes.length * 84;
        var px = x * W, py = yPct / 100 * H, tries = 0;
        while (tries < 4 && placed.some(function (q) { return Math.abs(q.x - px) < 14 && Math.abs(q.y - py) < 14; })) { tries += 1; py += (tries % 2 ? 1 : -1) * Math.ceil(tries / 2) * 14; }
        placed.push({ x: px, y: py }); yPct = py / H * 100;
      }
      var d = dots[o.id];
      if (!d) { d = dots[o.id] = el('button', 'otDot'); d.type = 'button'; d.setAttribute('data-id', String(o.id)); d.addEventListener('click', function () { openObjectif(Number(this.getAttribute('data-id'))); }); }
      d.style.setProperty('--pc', (o.activity && o.activity.color) || 'var(--text-light)');
      d.style.left = (x * 100) + '%'; d.style.top = yPct + '%'; d.setAttribute('data-x', (x * 100).toFixed(2)); d.setAttribute('data-y', yPct.toFixed(2));
      d.setAttribute('aria-label', o.title + (o.endDate ? ' · ' + o.endDate : '') + (v != null ? ' · ' + fmt(v) + ' ' + (pd ? pd.unite : '') : ''));
      if (!d.parentNode) plot.appendChild(d);
      used[o.id] = true;
    });
    Object.keys(dots).forEach(function (k) { if (!used[k]) { if (dots[k].parentNode) dots[k].parentNode.removeChild(dots[k]); delete dots[k]; } });
    // Repères d'axe très discrets (texte seul, aucun trait) : 0, moitié, maximum — seulement avec un paramètre.
    yax.textContent = '';
    if (st.param && all.length) [0, 0.5, 1].forEach(function (f) { var s = el('span', null, f ? fmt(ymax * f) + ' ' + (pd ? pd.unite : '') : '0'); s.style.top = (90 - f * 80) + '%'; yax.appendChild(s); });
    drawTicks(W);
    hint.classList.toggle('hidden', !!all.length || !st.loaded);
    if (!all.length) hint.textContent = tr(st.param ? 'Aucun objectif n’a de valeur pour ce paramètre à ce palier.' : 'Aucun objectif à ce palier.');
    wrap.setAttribute('data-palier', st.palier); wrap.setAttribute('data-param', st.param || '');
    btn.textContent = pd ? pd.nom : tr('Paramètre'); btn.classList.toggle('on', !!pd);
  }

  // ---------- Paliers ----------
  function setPalier(key) {
    var next = null; PALIERS.forEach(function (p) { if (p.key === key) next = p; });
    if (!next || next.key === st.palier) return false;
    st.palier = next.key; resetT0(); draw(); return true;
  }
  function stepPalier(delta) { var i = Math.max(0, Math.min(PALIERS.length - 1, idx() + delta)); return setPalier(PALIERS[i].key); }
  function bindAxis() {
    var pts = {}, base = 0, d0 = 0, last = 0, wheelAt = 0;
    function n() { return Object.keys(pts).length; }
    function pd2() { var k = Object.keys(pts), a = pts[k[0]], b = pts[k[1]]; return Math.hypot(a.x - b.x, a.y - b.y); }
    ticks.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true }); // le glissement sur l'axe ne fait jamais passer à la page voisine (pager R20)
    ticks.addEventListener('pointerdown', function (e) {
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (ticks.setPointerCapture) { try { ticks.setPointerCapture(e.pointerId); } catch (x) { /* ignoré */ } }
      if (n() === 1) base = e.clientX; else if (n() === 2) { d0 = last = pd2(); }
    });
    ticks.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return; pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (n() === 2) { last = pd2(); return; }
      if (n() !== 1) return;
      var dx = e.clientX - base; // vers la droite : zoomer (périodique) ; vers la gauche : reculer (pluriannuel)
      while (dx >= STEP) { stepPalier(-1); base += STEP; dx -= STEP; }
      while (dx <= -STEP) { stepPalier(1); base -= STEP; dx += STEP; }
    });
    function up(e) {
      if (!pts[e.pointerId]) return;
      if (n() === 2 && d0) { var r = last / d0; d0 = 0; if (r > 1.3) stepPalier(-1); else if (r < 0.77) stepPalier(1); }
      delete pts[e.pointerId]; if (n() === 1) base = pts[Object.keys(pts)[0]].x;
    }
    ticks.addEventListener('pointerup', up); ticks.addEventListener('pointercancel', up);
    ticks.addEventListener('wheel', function (e) { // ordinateur : Ctrl + molette (ou pincer du pavé tactile) ; vers l'avant = étirer = zoomer
      if (!e.ctrlKey) return; e.preventDefault(); var t = Date.now(); if (t - wheelAt < 250) return; wheelAt = t; stepPalier(e.deltaY < 0 ? -1 : 1);
    }, { passive: false });
  }

  // ---------- Pop-up « Paramètre » ----------
  function openParam() {
    var veil = el('div', 'cmpConfirmVeil'), card = el('div', 'cmpConfirmCard cmpGlass otPop'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', tr('Paramètre'));
    var head = el('div', 'otPopHead'), note = el('p', 'otPopNote');
    var from = document.activeElement;
    function close() { document.removeEventListener('keydown', onKey, true); veil.remove(); if (from && from.isConnected && from.focus) { try { from.focus({ preventScroll: true }); } catch (e) { /* ignoré */ } } }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }
    head.appendChild(el('b', 'cmpBlockTitle', tr('Paramètre'))); head.appendChild(TMT.ui.closeBtn(close, tr('Fermer')));
    function sayNote() { var n = st.param ? shownItems().length : 0; note.textContent = st.param ? n + ' ' + tr(n > 1 ? 'objectifs sur' : 'objectif sur') + ' ' + ofPalier().length + ' ' + tr(n > 1 ? 'ont une valeur.' : 'a une valeur.') : ''; note.classList.toggle('hidden', !st.param); }
    var options = [{ value: null, label: tr('Aucun') }].concat(st.params.map(function (p) { return { value: p.cle, label: p.nom }; }));
    var ruler = TMT.ui.ruler({ options: options, value: st.param, label: tr('Paramètre'), onChange: function (v) { setParam(v); sayNote(); } });
    card.appendChild(head); card.appendChild(ruler); card.appendChild(note); sayNote();
    veil.appendChild(card); veil.addEventListener('click', function (e) { if (e.target === veil) close(); });
    document.addEventListener('keydown', onKey, true); document.body.appendChild(veil);
    var first = card.querySelector('.cmpClose'); if (first && first.focus) first.focus({ preventScroll: true });
  }
  function setParam(v) { st.param = v || null; draw(); }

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
    var row = el('div', 'otPlotRow'); plot = el('div', 'otPlot'); yax = el('div', 'otY'); hint = el('p', 'hint cmpEmpty otEmpty hidden'); plot.appendChild(hint); row.appendChild(plot); row.appendChild(yax);
    ticks = el('div', 'otTicks');
    ticks.setAttribute('aria-label', tr('Axe des dates'));
    wrap.appendChild(top); wrap.appendChild(row); wrap.appendChild(ticks);
    tree.parentNode.insertBefore(wrap, tree.nextSibling);
    bindAxis();
    if (window.MutationObserver) new MutationObserver(copyMargins).observe(tree, { attributes: true, attributeFilter: ['style'] });
    if (window.ResizeObserver) new ResizeObserver(function () { if (st.shown) schedule(); }).observe(wrap);
  }
  function widest() { for (var i = PALIERS.length - 1; i >= 0; i--) if (st.items.some(function (o) { return o.timeLevel === PALIERS[i].key; })) return PALIERS[i].key; return 'pluriannuel'; }
  function load(tries) {
    var n = ++st.seq;
    return Promise.all([TMT.api('GET', '/api/objectifs?filtre=tous'), TMT.api('GET', '/api/objectifs/valeurs').catch(function () { return { parametres: [], valeurs: {} }; })]).then(function (rs) {
      if (n !== st.seq) return;
      st.items = ((rs[0] && rs[0].objectifs) || []).filter(function (o) { return !o.isMacro && !o.abandoned; }); // sans date : posé à aujourd'hui
      st.params = (rs[1] && rs[1].parametres) || []; st.valeurs = (rs[1] && rs[1].valeurs) || {};
      if (st.param && !paramDef()) st.param = null;
      st.loaded = true;
      if (!st.arrived) { st.arrived = true; st.palier = widest(); } // ouverture : le plus large palier qui a des objectifs (même règle que l'arbre)
      resetT0(); draw();
    }).catch(function (e) { st.err = e && e.message; if (n === st.seq && st.shown && (tries || 0) < 3) window.setTimeout(function () { if (n === st.seq && st.shown) load((tries || 0) + 1); }, 1500); }); // réseau lent ou session pas encore prête : on réessaie, l'écran reste tel quel
  }
  function show() {
    build(); if (!wrap) return;
    st.shown = true; st.arrived = false; st.param = null;
    wrap.classList.remove('hidden'); tree.classList.add('otUnder'); document.documentElement.classList.add('otOn');
    copyMargins(); resetT0(); draw();
    load();
  }
  function hide() {
    st.shown = false; st.seq += 1;
    if (wrap) wrap.classList.add('hidden'); if (tree) tree.classList.remove('otUnder'); document.documentElement.classList.remove('otOn');
  }
  TMT.objectifsTemps = { show: show, hide: hide, isShown: function () { return st.shown; }, setPalier: setPalier, stepPalier: stepPalier, setParam: setParam, openParam: openParam, state: function () { return st; } };
})();
