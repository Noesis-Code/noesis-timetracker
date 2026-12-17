/* Noèsis — Agenda : mois en plein écran (16 déc. 2026, demande de Gaspard, maquette docs/maquettes/calendrier-mois.html).
 * Un mois entier (6 rangées qui remplissent l'écran), mêmes points d'événements et mêmes pastilles de nombre de tâches que la grille de Tâches (TMT.fillDayChips, aucun nom affiché).
 * Fermeture ✕ en haut à droite (R13), flèches ‹ › ET balayage pour changer de mois (R45/R46). Toucher un jour ferme le mois et choisit ce jour (opts.pick).
 * Composants existants seulement : TMT.ui.closeBtn, .cmpNav/.cmpNavArrow/.cmpNavLabel, .goalsCalCol/.goalsCalDay/.goalsCalChips (classes de la grille de Tâches).
 * API : TMT.calMonth.open({ iso, act, pick(iso) }). */
(function () {
  var TMT = window.TMT; if (!TMT) return;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function isoOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function fromIso(s) { return new Date(s + 'T12:00:00'); }
  function addDays(s, n) { var d = fromIso(s); d.setDate(d.getDate() + n); return isoOf(d); }
  function cap1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function tr(s) { return (typeof window.t === 'function') ? window.t(s) : s; }

  var veil = null, state = null, seq = 0;

  function close() { if (veil) { veil.remove(); veil = null; } state = null; document.removeEventListener('keydown', onKey, true); }
  function onKey(e) { if (e.key === 'Escape' && veil) { e.preventDefault(); close(); } }

  function step(n) { var d = fromIso(state.month + '-01'); d.setMonth(d.getMonth() + n); state.month = isoOf(d).slice(0, 7); paint(); }

  function paint() {
    if (!veil || !state) return;
    var loc = TMT.dateLocale || undefined, today = isoOfToday(), first = state.month + '-01', fd = fromIso(first);
    veil.textContent = '';
    var head = el('div', 'calMonthHead'); head.appendChild(TMT.ui.closeBtn(close, tr('Fermer'))); veil.appendChild(head);
    var nav = el('div', 'cmpNav cmpNav--sm calMonthNav');
    var prev = el('button', 'cmpNavArrow', '‹'), next = el('button', 'cmpNavArrow', '›');
    prev.type = 'button'; next.type = 'button'; prev.setAttribute('aria-label', tr('Mois précédent')); next.setAttribute('aria-label', tr('Mois suivant'));
    prev.addEventListener('click', function () { step(-1); }); next.addEventListener('click', function () { step(1); });
    nav.appendChild(prev); nav.appendChild(el('span', 'cmpNavLabel', cap1(fd.toLocaleDateString(loc, { month: 'long', year: 'numeric' })))); nav.appendChild(next); veil.appendChild(nav);
    var dh = el('div', 'goalsCalHead calMonthDays');
    for (var k = 0; k < 7; k++) dh.appendChild(el('span', null, cap1(new Date(2024, 0, 1 + k).toLocaleDateString(loc, { weekday: 'narrow' })))); // 1er janv. 2024 = lundi
    veil.appendChild(dh);
    var grid = el('div', 'tasksWeekGrid calMonthGrid'), start = addDays(first, -((fd.getDay() + 6) % 7));
    for (var r = 0; r < 6; r++) {
      var row = el('div', 'goalsCalDays calMonthRow');
      for (var c = 0; c < 7; c++) {
        var di = addDays(start, r * 7 + c), out = di.slice(0, 7) !== state.month;
        var col = el('div', 'goalsCalCol' + (out ? ' out' : '')), cell = el('button', 'goalsCalDay' + (out ? ' out' : '') + (di === today ? ' today' : '') + (di === state.iso ? ' sel' : ''), String(+di.slice(8, 10)));
        cell.type = 'button'; cell.setAttribute('data-day', di);
        var chips = el('div', 'goalsCalChips'); chips.setAttribute('data-iso', di);
        (function (d) { col.addEventListener('click', function () { var f = state && state.pick; close(); if (f) f(d); }); })(di);
        col.appendChild(cell); col.appendChild(chips); row.appendChild(col);
      }
      grid.appendChild(row);
    }
    veil.appendChild(grid); fill(start, addDays(start, 41), grid);
  }
  function isoOfToday() { return isoOf(new Date()); }

  // Points d'événements et nombre de tâches de chaque jour (mêmes sources que la grille de Tâches : /api/goals/days et TMT.loadEventDays).
  function fill(from, to, grid) {
    var my = ++seq, act = state.act, by = {}, busy = {};
    function put() { Array.prototype.forEach.call(grid.querySelectorAll('.goalsCalChips'), function (b) { var i = b.getAttribute('data-iso'); if (TMT.fillDayChips) TMT.fillDayChips(b, by[i], busy[i]); }); }
    TMT.api('GET', '/api/goals/days?from=' + from + '&to=' + to + (act == null ? '' : '&activityId=' + act)).then(function (d) {
      if (my !== seq || !veil) return; ((d && d.days) || []).forEach(function (x) { by[x.date] = x.tasks || []; }); put();
    }).catch(function () {});
    if (TMT.loadEventDays) TMT.loadEventDays(from, to).then(function (d) { if (my === seq && veil) { busy = d || {}; put(); } });
  }

  function bindSwipe(node) {
    var x0 = 0, y0 = 0, on = false;
    node.addEventListener('touchstart', function (e) { on = e.touches.length === 1; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    node.addEventListener('touchend', function (e) {
      if (!on) return; on = false; var t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  function open(opts) {
    opts = opts || {}; close();
    var iso = opts.iso || isoOfToday();
    state = { month: iso.slice(0, 7), iso: iso, act: opts.act == null ? null : opts.act, pick: opts.pick };
    veil = el('div', 'calMonth'); veil.setAttribute('role', 'dialog'); veil.setAttribute('aria-modal', 'true'); veil.setAttribute('aria-label', tr('Mois'));
    document.body.appendChild(veil); bindSwipe(veil); document.addEventListener('keydown', onKey, true); paint();
  }
  TMT.calMonth = { open: open, close: close };
})();
