/* Mode diagnostic INVISIBLE (17 nov. 2026) : envoie au serveur des MESURES DE MISE EN PAGE (jamais de texte ni de donnée personnelle).
   Actif seulement si localStorage.noesis_diag === '1' (posé par ?diag=1, retiré par ?diag=0) ET si le serveur est en staging
   (GET /api/diag/mesures répond 404 ailleurs). Aucun élément d'interface. Voir docs/journal/diagnostic-mesures-iphone.md. */
(function () {
  'use strict';
  try {
    var q = new URLSearchParams(location.search).get('diag');
    if (q === '1') localStorage.setItem('noesis_diag', '1');
    else if (q === '0') localStorage.removeItem('noesis_diag');
    var manual = localStorage.getItem('noesis_diag') === '1';
  } catch (e) { manual = false; }
  // Sans drapeau (app installée iOS : localStorage séparé de Safari), le serveur dit s'il faut mesurer (/api/session/me : diag:true, staging seulement).
  if (manual) boot();
  else {
    var run = function () {
      fetch('/api/session/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); })
        .then(function (j) { if (j && j.diag === true) boot(); }).catch(function () {});
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  }
  function boot() {

  var fixTag = 'A', MAX = 20, sent = 0, timer = null, debounce = null, cacheVersion = '', ok = null;

  function rect(el) {
    if (!el) return undefined;
    var r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, width: r.width };
  }
  function bg(el) { return el ? getComputedStyle(el).backgroundColor : undefined; }
  function safeArea() {
    var t = document.createElement('div');
    t.setAttribute('aria-hidden', 'true');
    t.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;width:0;height:0;' +
      'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(t);
    var c = getComputedStyle(t), out = { top: c.paddingTop, right: c.paddingRight, bottom: c.paddingBottom, left: c.paddingLeft };
    t.remove();
    return out;
  }
  function probes() {
    var out = {}, names = ['100vh', '100dvh', '100svh', '100lvh'];
    names.forEach(function (n) {
      var d = document.createElement('div');
      d.setAttribute('aria-hidden', 'true');
      d.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;top:0;left:0;width:1px;height:' + n;
      document.body.appendChild(d);
      out['h' + n.slice(3)] = d.getBoundingClientRect().height;
      d.remove();
    });
    return out;
  }
  function visibleTab() {
    var t = document.querySelector('.tab:not(.hidden)');
    return t ? t.id : '';
  }
  function arbreRoot() { return document.querySelector('.objArbre') || document.getElementById('objArbre') || document.querySelector('.goalsGrid'); }
  function arbre() {
    var root = arbreRoot();
    if (!root) return undefined;
    var rows = root.querySelectorAll('.goalsGridRow');
    var first = rows[0], cells = first ? first.children : [];
    var marker = root.querySelector('.goalsRowMarker'), bubble = root.querySelector('.goalsGridCell--filled');
    var rr = root.getBoundingClientRect();
    return {
      rows: rows.length, cols: cells.length,
      dateColWidth: marker ? marker.getBoundingClientRect().width : undefined,
      firstColWidth: cells[0] ? cells[0].getBoundingClientRect().width : undefined,
      leftToFirstBubble: bubble ? bubble.getBoundingClientRect().left - rr.left : undefined
    };
  }
  function measure(event) {
    var vv = window.visualViewport, el = document.elementFromPoint(innerWidth / 2, innerHeight - 2), htm = document.documentElement;
    var tab = visibleTab(), a = arbre();
    return {
      at: new Date().toISOString(), event: event, userAgent: navigator.userAgent,
      standalone: !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true,
      orientation: (screen.orientation && screen.orientation.type) || (innerWidth > innerHeight ? 'landscape' : 'portrait'),
      innerWidth: innerWidth, innerHeight: innerHeight,
      visualViewport: vv ? { width: vv.width, height: vv.height, offsetTop: vv.offsetTop, offsetLeft: vv.offsetLeft, scale: vv.scale } : undefined,
      fixTag: fixTag, clientHeight: htm.clientHeight, bodyHeight: document.body.getBoundingClientRect().height, outerHeight: window.outerHeight, availHeight: screen.availHeight, probes: probes(),
      screenWidth: screen.width, screenHeight: screen.height, safeArea: safeArea(), scrollY: window.scrollY,
      htmlClasses: htm.className, htmlBg: bg(htm), bodyBg: bg(document.body),
      rects: { topbar: rect(document.querySelector('.topbar')),
        objArbre: rect(arbreRoot()), tabbarPill: rect(document.getElementById('tabbarPill')), dock: rect(document.querySelector('.objDock')) },
      bottomEl: el ? { tag: el.tagName, id: el.id, className: String(el.className || ''), bg: bg(el), parentBg: bg(el.parentElement) } : undefined,
      arbre: a, viewRows: a ? a.rows : (tab ? document.querySelectorAll('#' + tab + ' li').length : 0),
      cacheVersion: cacheVersion, activeTab: tab
    };
  }
  function send(event) {
    if (sent >= MAX || ok === false) return;
    sent += 1;
    try {
      fetch('/api/diag/mesures', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(measure(event)) }).catch(function () {});
    } catch (e) { /* silencieux */ }
  }
  function later(event) { clearTimeout(debounce); debounce = setTimeout(function () { send(event); }, 500); }
  function goalsOpen() { var g = document.getElementById('tab-goals'); return g && !g.classList.contains('hidden'); }


  // ---- Écran Chrono (17 déc. 2026) : où sont le titre, l'avatar, les activités, et que fait le balayage. Mesures seulement. ----
  function cs(el, p) { return el ? String(getComputedStyle(el)[p]) : ''; }
  function chronoSnap(samples) {
    var q = function (s) { return document.querySelector(s); };
    var title = q('.topbarDefault .chronoTitle'), main = q('main#content'), tab = q('#tab-chrono'), av = q('#whoami'), root = document.documentElement;
    var tr = title ? title.getBoundingClientRect() : null, hit = tr ? document.elementFromPoint(tr.left + tr.width / 2, tr.top + tr.height / 2) : null;
    var ar = av ? av.getBoundingClientRect() : null, hitA = ar ? document.elementFromPoint(ar.left + ar.width / 2, ar.top + ar.height / 2) : null;
    var d = { rects: { whoami: rect(av), gear: rect(document.getElementById('profileSettingsBtn')), title: rect(title), btn: rect(q('#activityButtons button')), tab: rect(tab), main: rect(main), idle: rect(q('#chronoIdle')), hist: rect(q('#chronoIdle ~ * button, #chronoHistorySection')), topbar: rect(q('.topbar')) },
      mainOx: cs(main, 'overflowX'), mainOy: cs(main, 'overflowY'), mainPos: cs(main, 'position'), tabTransform: cs(tab, 'transform'),
      titlePos: cs(title, 'position'), titleTop: cs(title, 'top'), titleZ: cs(title, 'zIndex'), titleOpacity: cs(title, 'opacity'),
      titleVis: cs(title, 'visibility') + '/' + cs(title, 'display'), titleHit: hit ? (hit.tagName + '#' + hit.id + '.' + String(hit.className || '').slice(0, 40)) : '',
      hitAvatar: hitA ? (hitA.tagName + '#' + hitA.id + '.' + String(hitA.className || '').slice(0, 40)) : '',
      topbarH: root.style.getPropertyValue('--topbar-h'), pageX: window.pageXOffset, pageY: window.pageYOffset };
    if (samples && samples.length) { d.samples = {}; samples.slice(0, 16).forEach(function (x, i) { d.samples['s' + i] = x; }); }
    return d;
  }
  var chronoSent = 0;
  function sendChrono(event, samples) {
    if (chronoSent >= 250 || ok === false) return;
    chronoSent += 1;
    try {
      var m = measure(event); m.chrono = chronoSnap(samples);
      fetch('/api/diag/mesures', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) }).catch(function () {});
    } catch (e) { /* silencieux */ }
  }
  function sampleStr(t0, x) {
    var q = function (s) { var e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; };
    var ti = q('.topbarDefault .chronoTitle'), bt = q('#activityButtons button'), tab = document.getElementById('tab-chrono'), main = document.querySelector('main#content');
    var f = function (v) { return v == null ? '-' : Math.round(v * 10) / 10; };
    return [Date.now() - t0, f(x), ti && f(ti.left), ti && f(ti.top), bt && f(bt.left), bt && f(bt.top), tab ? cs(tab, 'transform') : '', main ? cs(main, 'overflowX') : ''].join(',');
  }
  function watchChrono() {
    // Écoute sur window en capture, posée AVANT celle du glisseur (qui, au relâchement, arrête la propagation) : sinon le relevé ne voit jamais la fin du geste.
    var g = null, inZone = function (e) { var t = e.target; return t && t.closest && t.closest('#tab-chrono, #tab-stats'); };
    window.addEventListener('touchstart', function (e) { if (!inZone(e) || !e.touches[0]) return; g = { t0: Date.now(), last: 0, samples: [sampleStr(Date.now(), e.touches[0].clientX)] }; }, { passive: true, capture: true });
    window.addEventListener('touchmove', function (e) {
      if (!g || !e.touches[0]) return; var now = Date.now(); if (now - g.last < 90 || g.samples.length >= 15) return; g.last = now;
      g.samples.push(sampleStr(g.t0, e.touches[0].clientX));
    }, { passive: true, capture: true });
    var end = function () {
      if (!g) return; var gg = g; g = null; if (gg.samples.length < 3) return; // simple toucher : rien à relever
      gg.samples.push(sampleStr(gg.t0, null));
      setTimeout(function () { gg.samples.push(sampleStr(gg.t0, null)); sendChrono('chrono-balayage', gg.samples); }, 500);
    };
    window.addEventListener('touchend', end, { passive: true, capture: true });
    window.addEventListener('touchcancel', end, { passive: true, capture: true });
    setTimeout(function () { sendChrono('chrono-repos'); }, 1500);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') setTimeout(function () { sendChrono('chrono-repos-retour'); }, 800); });
    window.addEventListener('resize', function () { setTimeout(function () { sendChrono('chrono-resize'); }, 600); });
  }

  function start() {
    fetch('/sw.js', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (t) {
      var m = /CACHE_VERSION\s*=\s*'([^']+)'/.exec(t); if (m) cacheVersion = m[1];
    }).catch(function () {}).then(function () { return fetch('/api/diag/mesures', { credentials: 'same-origin' }); }).then(function (r) {
      ok = r.ok; if (!ok) return;
      send('start'); watchChrono();
      // Changement d'onglet / sous-onglet / ouverture de l'arbre : classes des onglets et de <html>.
      var obs = new MutationObserver(function () { later('changement'); });
      document.querySelectorAll('.tab').forEach(function (t) { obs.observe(t, { attributes: true, attributeFilter: ['class'] }); });
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
      window.addEventListener('orientationchange', function () { later('orientation'); });
      window.addEventListener('resize', function () { later('resize'); });
      timer = setInterval(function () { if (sent >= MAX) clearInterval(timer); else if (goalsOpen()) send('periodique'); }, 5000);
    }).catch(function () {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }
})();
