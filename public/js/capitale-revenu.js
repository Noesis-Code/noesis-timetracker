/* Capitale, lot 2 « Revenu et Historique » (22 déc. 2026) : (a) page « Revenu » du volet Capital (premier panneau de js/compta.js) : période (‹ ›), anneau d'UNE teinte avec le total au centre,
 * légende par activité, détail (heures payées, pourboires, exceptionnel), filtre « Toutes les activités », accès à l'Historique ; (b) fenêtre « Quart du … » ouverte par le crayon de l'Historique du
 * chrono (app.js) pour une activité rémunératrice : date, début, fin à la seconde, salaire (correction à la main), pourboire, exceptionnel, total recalculé.
 * Serveur : GET /api/capitale/revenue et PUT /api/capitale/shifts/:entryId (server/routes/capitale.js) ; montants en centimes entiers, un total PAR devise (jamais d'addition de devises).
 * Composants communs : TMT.capitale (js/capitale-activite.js : modal, toggle, money, dur, tip), .cmpNav, TMT.ui.dotsMenu, TMT.ui.dockEnregistrer (R50), .cmpGlass, .cmpBlockTitle, .cmpSepRow, .tasksFilter*.
 * Loi 25 : aucun montant gardé hors du serveur, rien en console. Maquettes : docs/produit/capitale-visuels/ (10 à 16, 33, 37). */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var DAYS_SHORT = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  var GRANS = [['week', 'Semaine'], ['month', 'Mois'], ['year', 'Année']];
  var SHADES = [1, .7, .5, .38, .3, .24, .18, .14]; // nuances de la MÊME teinte (opacité du violet), jamais une autre couleur
  var R = { gran: '', ref: null, act: null, data: null, error: '', loading: false, scopeOpen: false, host: null, seq: 0 };

  function C() { return TMT.capitale; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d); }
  function parts(iso) { var d = new Date(iso + 'T12:00:00'); return { d: d.getDate(), m: d.getMonth(), y: d.getFullYear() }; }
  function periodLabel(range, gran) {
    var a = parts(range.from), b = parts(range.to);
    if (gran === 'year') return String(a.y);
    if (gran === 'month') { var n = tr(MONTHS[a.m]); return n.charAt(0).toUpperCase() + n.slice(1) + ' ' + a.y; }
    if (a.m === b.m) return a.d + ' – ' + b.d + ' ' + tr(MONTHS_SHORT[b.m]);
    return a.d + ' ' + tr(MONTHS_SHORT[a.m]) + ' – ' + b.d + ' ' + tr(MONTHS_SHORT[b.m]);
  }
  function dayWord(iso) { var p = parts(iso), d = new Date(iso + 'T12:00:00'); return tr(DAYS_SHORT[d.getDay()]) + ' ' + p.d + ' ' + tr(MONTHS_SHORT[p.m]); }
  function actColor(id) { var l = (TMT.getActivitiesCache && TMT.getActivitiesCache()) || []; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i].color || ''; return ''; }

  // ---------- Page Revenu ----------
  function load() {
    if (!R.host) return Promise.resolve();
    var n = ++R.seq; R.loading = true;
    var q = '?x=1' + (R.gran ? '&gran=' + R.gran : '') + (R.ref ? '&ref=' + R.ref : '') + (R.act ? '&activityId=' + R.act : '');
    return C().call('GET', '/api/capitale/revenue' + q).then(function (d) {
      if (n !== R.seq) return; R.data = d; R.error = ''; R.loading = false; R.ref = R.ref || d.range.from; paint();
    }, function (e) { if (n !== R.seq) return; R.error = e.message; R.loading = false; paint(); });
  }
  function step(dir) { if (R.loading || !R.data) return; R.ref = dir < 0 ? addDays(R.data.range.from, -1) : addDays(R.data.range.to, 1); load(); }

  function header(d, S, ops) {
    S = S || R; ops = ops || { step: step, paint: paint, load: load };
    var box = el('header', 'capRevHead'), nav = el('div', 'cmpNav capRevNav');
    var prev = el('button', 'cmpNavArrow', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', tr('Période précédente'));
    var next = el('button', 'cmpNavArrow', '›'); next.type = 'button'; next.setAttribute('aria-label', tr('Période suivante'));
    next.disabled = d.range.to >= isoOf(new Date());
    nav.appendChild(prev); nav.appendChild(el('span', 'cmpNavLabel', periodLabel(d.range, d.gran))); nav.appendChild(next);
    prev.addEventListener('click', function () { ops.step(-1); }); next.addEventListener('click', function () { ops.step(1); });
    if (ops.period) nav.appendChild(TMT.ui.dotsMenu(tr('Période'), GRANS.map(function (g) { return { label: tr(g[1]), onClick: function () { ops.period(g[0]); } }; }))); // Historique : même menu « Période » que Revenu
    box.appendChild(nav);
    if (d.activities.length > 1) box.appendChild(scope(d, S, ops)); // une seule activité rémunératrice : rien à filtrer (R8)
    return box;
  }
  // Filtre discret « Toutes les activités ▾ » : même menu que le choix d'activité de la Comptabilité (.tasksFilter*).
  function scope(d, S, ops) {
    var box = el('div', 'tasksFilter capRevScope'), cur = null;
    d.activities.forEach(function (a) { if (a.id === S.act) cur = a; });
    var b = el('button', 'capRevScopeBtn'); b.type = 'button'; b.setAttribute('aria-expanded', S.scopeOpen ? 'true' : 'false');
    b.appendChild(el('span', null, cur ? cur.name : tr('Toutes les activités'))); b.appendChild(el('span', 'capRevCaret', S.scopeOpen ? '▴' : '▾'));
    b.addEventListener('click', function (e) { e.stopPropagation(); S.scopeOpen = !S.scopeOpen; ops.paint(); });
    box.appendChild(b);
    if (S.scopeOpen) {
      var panel = el('div', 'tasksFilterPanel cmpGlass capRevScopePanel');
      function choice(label, id, color) {
        var r = el('button', 'tasksChoice' + (id === S.act ? ' on' : ''), label); r.type = 'button';
        if (color) { var dot = el('span', 'tasksDot'); dot.style.background = color; r.insertBefore(dot, r.firstChild); }
        r.addEventListener('click', function (e) { e.stopPropagation(); S.scopeOpen = false; S.act = id; ops.load(); ops.paint(); });
        panel.appendChild(r);
      }
      choice(tr('Toutes les activités'), null, '');
      d.activities.forEach(function (a) { choice(a.name, a.id, actColor(a.id)); });
      box.appendChild(panel);
    }
    return box;
  }
  var NS = 'http://www.w3.org/2000/svg';
  function ring(b) {
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 140 140'); svg.setAttribute('class', 'capRevRing'); svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', tr('Revenu'));
    var r = 62, len = 2 * Math.PI * r;
    function arc(frac, from, op) {
      var c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', 70); c.setAttribute('cy', 70); c.setAttribute('r', r); c.setAttribute('fill', 'none'); c.style.stroke = 'var(--cap-tint, var(--purple))';
      c.setAttribute('stroke-width', 9); c.setAttribute('opacity', op); c.setAttribute('transform', 'rotate(-90 70 70)');
      var gap = frac < 1 ? 2.5 : 0, seg = Math.max(0.5, frac * len - gap);
      c.setAttribute('stroke-dasharray', seg + ' ' + (len - seg)); c.setAttribute('stroke-dashoffset', -from * len); svg.appendChild(c);
    }
    if (!(b.totalCents > 0)) arc(1, 0, 0.18);
    else { var at = 0; b.activities.forEach(function (a, i) { var f = a.totalCents / b.totalCents; if (f > 0) { arc(f, at, SHADES[i % SHADES.length]); at += f; } }); }
    return svg;
  }
  function detailRow(label, withTip, main, sub) {
    var row = el('div', 'capRevRow'), l = el('b', 'capRevRowLabel', label);
    if (withTip) { l.appendChild(document.createTextNode(' ')); l.appendChild(C().tip()); }
    row.appendChild(l);
    var v = el('div', 'capRevRowVal'); v.appendChild(el('b', null, main)); if (sub) v.appendChild(el('span', 'capLight', sub)); row.appendChild(v);
    return row;
  }
  function block(d, b, first) {
    var m = d.revenueVisible === false ? Object.assign({}, C(), { money: function () { return '••••'; } }) : C(), sec = el('section', 'capRevBlock'); // « Visibilité du revenu » éteinte : montants masqués
    var card = el('div', 'capRevCard cmpGlass'), top = el('div', 'capRevCardTop');
    top.appendChild(el('p', 'cmpBlockTitle', tr('Revenu') + (first ? '' : ' · ' + b.currency)));
    if (first) top.appendChild(TMT.ui.dotsMenu(tr('Période'), GRANS.map(function (g) { return { label: tr(g[1]), onClick: function () { R.gran = g[0]; var today = isoOf(new Date()); R.ref = d.range.from <= today && today <= d.range.to ? today : d.range.from; load(); } }; })));
    card.appendChild(top);
    var wrap = el('div', 'capRevRingWrap'); wrap.appendChild(ring(b));
    var mid = el('div', 'capRevRingMid'); mid.appendChild(el('b', 'capRevTotal', m.money(b.totalCents, b.currency)));
    var gname = ''; GRANS.forEach(function (g) { if (g[0] === d.gran) gname = tr(g[1]); });
    var nver = (b.versements || []).length; // lot 8 : versements à soi d'un Projet
    mid.appendChild(el('span', 'capLight', gname + (b.shifts || nver ? ' · ' + tr(b.status === 'confirmed' ? 'confirmé' : 'provisoire') : '')));
    wrap.appendChild(mid); card.appendChild(wrap);
    var leg = el('div', 'capRevLegend');
    b.activities.forEach(function (a, i) {
      var li = el('div', 'capRevLeg'), dot = el('span', 'capRevDot'); dot.style.opacity = SHADES[i % SHADES.length];
      li.appendChild(dot); li.appendChild(el('span', 'capRevLegName', a.name)); li.appendChild(el('b', 'capRevLegAmt', m.money(a.totalCents, b.currency))); leg.appendChild(li);
    });
    card.appendChild(leg); sec.appendChild(card);
    if (b.paidOn && !((b.shifts || nver) && b.status === 'provisional')) { var pp = parts(b.paidOn); sec.appendChild(el('p', 'capRevNote', tr('Paie du') + ' ' + pp.d + ' ' + tr(MONTHS_SHORT[pp.m]) + ' ' + tr('validée : montants confirmés.'))); } // 37 ; « provisoire » n'est dit qu'une fois, dans l'anneau
    var more = el('button', 'capRevHist cmpGlass'); more.type = 'button'; more.appendChild(el('b', null, tr('Détail'))); more.appendChild(el('span', 'capRevChev', '›'));
    more.addEventListener('click', function () { openDetail(d, b); }); sec.appendChild(more);
    return sec;
  }
  // Détail du revenu (heures, pourboires, congés, impôts…) : une seule ligne « Détail › » sous l'anneau l'ouvre (analyse de simplicité, 31 déc. 2026).
  function openDetail(d, b) {
    var m = d.revenueVisible === false ? Object.assign({}, C(), { money: function () { return '••••'; } }) : C(), nver = (b.versements || []).length;
    var w = C().modal(tr('Détail') + (d.blocks.length > 1 ? ' · ' + b.currency : ''), null), det = el('div', 'capRevDetail');
    if (b.shifts || !nver) det.appendChild(detailRow(tr('Heures payées'), false, m.dur(b.durationSeconds), m.money(b.wageCents, b.currency)));
    if (b.tipsOn) det.appendChild(detailRow(tr('Pourboires'), false, m.money(b.tipCents, b.currency), b.tipPerHourCents ? m.money(b.tipPerHourCents, b.currency).replace(/\u00a0(\S+)$/, '\u00a0$1/h') : ''));
    if (b.extraOn) det.appendChild(detailRow(tr('Montant exceptionnel'), false, m.money(b.extraCents, b.currency), ''));
    if (b.overtimeCents > 0) det.appendChild(detailRow(tr('Heures supplémentaires'), false, m.money(b.overtimeCents, b.currency), '')); // lot 6 : réglages Salarié
    if (b.vacationCents > 0) det.appendChild(detailRow(tr('Congés payés'), false, m.money(b.vacationCents, b.currency), ''));
    (b.versementsByForm || []).forEach(function (f) { det.appendChild(detailRow(tr(f.label), false, m.money(f.cents, b.currency), f.count > 1 ? f.count + ' ' + tr('versements') : '')); }); // lot 8 : une ligne par forme
    if (b.hasDeductions) { // lot 6 : avant impôts, impôts et cotisations, dans votre poche (retenues saisies par l'utilisateur)
      det.appendChild(detailRow(tr('Avant impôts'), false, m.money(b.grossCents, b.currency), ''));
      det.appendChild(detailRow(tr('Impôts et cotisations'), false, '−' + m.money(b.deductionsCents, b.currency), ''));
      det.appendChild(detailRow(tr('Dans votre poche'), false, m.money(b.netCents, b.currency), ''));
    }
    w.body.appendChild(det);
  }
  // Lot 6 : estimation de la prochaine paie (heures déjà faites x taux, pourboires, congés, puis retenues), calculée par le serveur ; jamais présentée comme définitive.
  function forecast(d) {
    var m = d.revenueVisible === false ? Object.assign({}, C(), { money: function () { return '••••'; } }) : C(), sec = el('section', 'capRevBlock');
    var det = el('div', 'capRevDetail');
    d.forecast.forEach(function (f) {
      var pp = parts(f.payDate), when = pp.d + ' ' + tr(MONTHS_SHORT[pp.m]);
      det.appendChild(detailRow(tr('Prochaine paie estimée') + (d.forecast.length > 1 ? ' · ' + f.name : ''), false, m.money(f.hasDeductions ? f.netCents : f.grossCents, f.currency),
        when + ' · ' + tr(f.hasDeductions ? 'dans votre poche' : 'avant impôts')));
    });
    sec.appendChild(det);
    sec.appendChild(el('p', 'capRevNote', tr('Estimation d’après les heures déjà faites : le montant définitif dépend de votre paie.')));
    return sec;
  }
  // ---------- Historique de Capitale (lecture seule) : les seuls quarts rémunérés, avec leurs montants ----------
  // Reprend la période, le filtre et les menus de Revenu (header/scope) ; le détail d'une ligne s'ouvre dans une fenêtre sans aucun champ. L'Historique du chrono reste l'endroit où l'on corrige.
  function openHistory() {
    var K = C(), H = { gran: R.gran, ref: R.ref, act: R.act, scopeOpen: false, data: null, error: '', loading: false, seq: 0 };
    var m = K.modal(tr('Historique'), function () { document.removeEventListener('click', away); });
    m.card.classList.add('capHistWin');
    function away() { if (H.scopeOpen) { H.scopeOpen = false; draw(); } }
    document.addEventListener('click', away);
    function hload() {
      var n = ++H.seq; H.loading = true;
      var q = '?x=1' + (H.gran ? '&gran=' + H.gran : '') + (H.ref ? '&ref=' + H.ref : '') + (H.act ? '&activityId=' + H.act : '');
      return K.call('GET', '/api/capitale/history' + q).then(function (d) {
        if (n !== H.seq) return; H.data = d; H.error = ''; H.loading = false; H.gran = d.gran; H.ref = H.ref || d.range.from; draw();
      }, function (e) { if (n !== H.seq) return; H.error = e.message; H.loading = false; draw(); });
    }
    var ops = { paint: draw, load: hload, period: function (g) { H.gran = g; var today = isoOf(new Date()); H.ref = H.data.range.from <= today && today <= H.data.range.to ? today : H.data.range.from; hload(); }, step: function (dir) { if (H.loading || !H.data) return; H.ref = dir < 0 ? addDays(H.data.range.from, -1) : addDays(H.data.range.to, 1); hload(); } };
    function draw() {
      var b = m.body; b.textContent = '';
      if (H.error) { b.appendChild(el('p', 'msg comptaMsg', H.error)); return; }
      if (!H.data) { b.appendChild(el('p', 'msg comptaMsg', tr('Chargement…'))); return; }
      var d = H.data, mon = d.revenueVisible === false ? Object.assign({}, K, { money: function () { return '••••'; } }) : K;
      b.appendChild(header(d, H, ops));
      if (!d.shifts.length) { b.appendChild(el('p', 'comptaEmpty', tr('Aucun quart rémunéré sur cette période.'))); return; }
      var list = null, day = '';
      d.shifts.forEach(function (s) {
        if (s.date !== day) { day = s.date; b.appendChild(el('p', 'cmpBlockTitle capHistDay', dayWord(s.date))); list = el('div', 'capList'); b.appendChild(list); }
        var row = el('button', 'capHistRow cmpSepRow'); row.type = 'button';
        var left = el('div', 'capSumLeft'); left.appendChild(el('b', null, s.activityName)); left.appendChild(el('span', 'capLight', hm(s.startTime) + ' – ' + hm(s.endTime) + ' · ' + mon.dur(s.durationSeconds)));
        row.appendChild(left); row.appendChild(el('b', 'capSumAmt', mon.money(s.grossCents, s.currency)));
        row.addEventListener('click', function () { openShiftDetail(s, mon); });
        list.appendChild(row);
      });
      if (d.truncated) b.appendChild(el('p', 'capRevNote', tr('Affichage limité aux 500 quarts les plus récents.')));
    }
    draw(); hload();
  }
  function hm(iso) { return localParts(iso).t.slice(0, 5).replace('.', ':'); }
  // Détail d'un quart rémunéré : lecture seule (aucun champ, aucun Enregistrer) ; la correction reste dans l'Historique du chrono.
  function openShiftDetail(s, mon) {
    var K = C(), w = K.modal(dayWord(s.date) + ' · ' + s.activityName, null), money = function (c) { return mon.money(c, s.currency); };
    w.card.classList.add('capShift');
    w.body.appendChild(el('p', 'capTotal', money(s.hasDeductions ? s.netCents : s.grossCents)));
    w.body.appendChild(el('p', 'capLine capCenter', mon.dur(s.durationSeconds) + ' · ' + tr(s.hasDeductions ? 'dans votre poche' : 'avant impôts')));
    var det = el('div', 'capRevDetail');
    det.appendChild(detailRow(tr('Horaire'), false, hm(s.startTime) + ' – ' + hm(s.endTime), ''));
    det.appendChild(detailRow(tr('Heures payées'), false, mon.dur(s.durationSeconds), ''));
    det.appendChild(detailRow(tr('Taux'), false, money(s.hourlyCents) + '/h', s.wageManual ? tr('Corrigé à la main') : ''));
    det.appendChild(detailRow(tr('Salaire'), false, money(s.wageCents), ''));
    if (s.overtimeCents > 0) det.appendChild(detailRow(tr('Heures supplémentaires'), false, money(s.overtimeCents), ''));
    if (s.tipCents > 0) det.appendChild(detailRow(tr('Pourboires'), false, money(s.tipCents), ''));
    if (s.extraCents > 0) det.appendChild(detailRow(tr('Montant exceptionnel'), false, money(s.extraCents), ''));
    if (s.vacationCents > 0) det.appendChild(detailRow(tr('Congés payés'), false, money(s.vacationCents), ''));
    if (s.hasDeductions) {
      det.appendChild(detailRow(tr('Avant impôts'), false, money(s.grossCents), ''));
      s.deductions.forEach(function (r) { det.appendChild(detailRow(r.name, false, '−' + money(r.cents), '')); });
      det.appendChild(detailRow(tr('Dans votre poche'), false, money(s.netCents), ''));
    }
    var pp = s.paidOn ? parts(s.paidOn) : null;
    det.appendChild(detailRow(tr('Statut'), false, tr(s.status === 'confirmed' ? 'confirmé' : 'provisoire'), pp ? tr('Paie du') + ' ' + pp.d + ' ' + tr(MONTHS_SHORT[pp.m]) : ''));
    w.body.appendChild(det);
  }
  // Premier usage : un bouton par activité (un seul « Ajouter mon salaire » s'il n'y en a qu'une) ouvre directement le pop-up Activité rémunératrice (analyse de simplicité, 30 déc. 2026).
  function emptyStart(h) {
    var acts = ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a && a.id; });
    var C0 = C();
    if (!acts.length || !C0.openSettings) { h.appendChild(el('p', 'comptaEmpty', tr('Aucun revenu pour l’instant. Ajoutez d’abord une activité dans les Réglages.'))); return; }
    h.appendChild(el('p', 'comptaEmpty', acts.length > 1 ? tr('Aucun revenu pour l’instant. Quelle activité vous est payée ?') : tr('Aucun revenu pour l’instant.')));
    acts.forEach(function (a) {
      var b = el('button', 'cmpBtn', acts.length > 1 ? a.name : tr('Ajouter mon salaire')); b.type = 'button';
      b.addEventListener('click', function () {
        C0.call('GET', '/api/capitale/activities/' + a.id).then(function (s) { C0.openSettings(a, s, { onSaved: function () { load(); } }); }, function (e) { h.appendChild(el('p', 'msg comptaMsg', e.message)); });
      });
      h.appendChild(b);
    });
  }
  function paint() {
    if (!R.host) return;
    var h = R.host; h.textContent = '';
    if (R.error) { h.appendChild(el('p', 'msg comptaMsg', R.error)); return; }
    if (!R.data) { h.appendChild(el('p', 'msg comptaMsg', tr('Chargement…'))); return; }
    var d = R.data;
    if (!d.activities.length) { emptyStart(h); return; }
    h.appendChild(header(d));
    d.blocks.forEach(function (b, i) { h.appendChild(block(d, b, i === 0)); });
    if ((d.forecast || []).length) h.appendChild(forecast(d)); // lot 6 : « Prochaine paie estimée »
    var hist = el('button', 'capRevHist cmpGlass'); hist.type = 'button'; hist.appendChild(el('b', null, tr('Historique'))); hist.appendChild(el('span', 'capRevChev', '›'));
    hist.addEventListener('click', openHistory); h.appendChild(hist);
  }
  document.addEventListener('click', function () { if (R.scopeOpen) { R.scopeOpen = false; paint(); } });
  TMT.capitaleRevenu = { mount: function (host) { R.host = host; paint(); }, load: load, ring: ring, shades: SHADES }; // ring et shades : réutilisés par l'anneau du Patrimoine (lot 4)

  // ---------- Fenêtre « Quart du … » (14) ----------
  function localParts(iso) { var d = new Date(iso); return { date: isoOf(d), t: pad(d.getHours()) + '.' + pad(d.getMinutes()) + '.' + pad(d.getSeconds()) }; }
  function parseT(s) {
    var m = /^(\d{1,2})[.:h](\d{1,2})(?:[.:m](\d{1,2}))?s?$/.exec(String(s || '').trim());
    if (!m) return null;
    var h = +m[1], mi = +m[2], se = m[3] ? +m[3] : 0;
    return h < 24 && mi < 60 && se < 60 ? [h, mi, se] : null;
  }
  function at(date, t) { var p = date.split('-'); return new Date(+p[0], +p[1] - 1, +p[2], t[0], t[1], t[2], 0); }
  // Ouvre la fenêtre d'un quart rémunéré ; onSaved() après Enregistrer (l'Historique et le Revenu se relisent).
  function openShift(entryId, onSaved) {
    var m0 = C();
    m0.call('GET', '/api/capitale/shifts/' + entryId).then(function (shift) {
      return m0.call('GET', '/api/capitale/activities/' + shift.activityId).then(function (s) { build(shift, s); });
    }).catch(function () { /* hors ligne : on garde l'Historique tel quel */ });
    function build(shift, s) {
      var K = C(), sym = K.symbol(shift.currency), sp = localParts(shift.startTime), ep = localParts(shift.endTime);
      var F = { date: sp.date, start: sp.t, end: ep.t, manual: !!shift.wageManual, wage: K.plain(shift.wageCents), tip: K.plain(shift.tipInputCents), extra: K.plain(shift.extraCents) };
      var first = JSON.stringify(F), win = K.modal('', null), m = win;
      m.card.classList.add('capShift');
      var totalEl = el('p', 'capTotal'), sub = el('p', 'capLine capCenter');
      m.body.appendChild(totalEl); m.body.appendChild(sub);
      function row(label, node, withTip) {
        var r = el('label', 'capRow cmpSepRow'), l = el('span', 'capLight', label);
        if (withTip) { l.appendChild(document.createTextNode(' ')); l.appendChild(K.tip()); }
        r.appendChild(l); r.appendChild(node); return r;
      }
      function field(key, mode, max) { var i = el('input', 'capInput'); i.type = 'text'; i.inputMode = mode || 'decimal'; i.autocomplete = 'off'; i.maxLength = max || 9; i.value = F[key]; i.addEventListener('input', function () { F[key] = i.value; refresh(); }); return i; }
      m.body.appendChild(el('p', 'cmpBlockTitle', tr('Quand')));
      var when = el('div', 'capList');
      var dIn = el('input', 'capInput capDate'); dIn.type = 'date'; dIn.value = F.date; dIn.addEventListener('input', function () { F.date = dIn.value; refresh(); });
      when.appendChild(row(tr('Date'), dIn)); when.appendChild(row(tr('Début'), field('start', 'numeric', 8))); when.appendChild(row(tr('Fin'), field('end', 'numeric', 8)));
      m.body.appendChild(when);
      m.body.appendChild(el('p', 'cmpBlockTitle', tr('Montants')));
      var amounts = el('div', 'capList');
      var sal = el('div', 'capSum cmpSepRow'), salL = el('div', 'capSumLeft'); salL.appendChild(el('b', null, tr('Salaire'))); var calc = el('span', 'capLight'); salL.appendChild(calc);
      var salR = el('div', 'capSalR'), salAmt = el('b', 'capSumAmt'); sal.appendChild(salL); sal.appendChild(salR); amounts.appendChild(sal);
      var wageIn = field('wage'); wageIn.classList.add('capSalIn');
      var man = K.toggle(tr('Corriger le salaire à la main'), F.manual, function (v) { F.manual = v; refresh(); });
      amounts.appendChild(man.row);
      var tipIn = null, extraIn = null;
      if (s.tipsOn || shift.tipInputCents) { tipIn = field('tip'); amounts.appendChild(row(tr(shift.tipMode === 'hour' ? 'Pourboire par heure' : 'Pourboire du quart'), tipIn, true)); }
      if (s.extraOn || shift.extraCents) { extraIn = field('extra'); amounts.appendChild(row(tr('Montant exceptionnel'), extraIn)); }
      m.body.appendChild(amounts);
      var hint = el('p', 'capHint'); m.body.appendChild(hint);
      var msg = el('p', 'msg'); m.body.appendChild(msg);
      var save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); save.type = 'button'; save.disabled = true; m.body.appendChild(save);
      function state() {
        var t0 = parseT(F.start), t1 = parseT(F.end), ok = !!F.date && !!t0 && !!t1, st = null, en = null;
        if (ok) { st = at(F.date, t0); en = at(F.date, t1); if (en <= st) en = new Date(en.getTime() + 86400000); }
        var w = F.manual ? K.toCents(F.wage) : null, tp = tipIn ? K.toCents(F.tip) : 0, ex = extraIn ? K.toCents(F.extra) : 0;
        if (ok && ((F.manual && w == null) || tp == null || ex == null)) ok = false;
        var sec = ok ? Math.round((en - st) / 1000) : shift.durationSeconds;
        var wage = F.manual ? (w || 0) : Math.round(shift.hourlyCents * sec / 3600);
        var tipC = tipIn ? (shift.tipMode === 'hour' ? Math.round((tp || 0) * sec / 3600) : (tp || 0)) : shift.tipCents;
        return { ok: ok, st: st, en: en, sec: sec, wage: wage, tipC: tipC, tp: tp, ex: ex, w: w, total: wage + tipC + (extraIn ? (ex || 0) : shift.extraCents) };
      }
      function refresh() {
        var x = state(), mine = K.money;
        totalEl.textContent = mine(x.total, shift.currency);
        sub.textContent = shift.activityName + ' · ' + K.dur(x.sec);
        m.title.textContent = tr('Quart du') + ' ' + (F.date ? dayWord(F.date) : '') + ' · ' + shift.activityName;
        calc.textContent = F.manual ? tr('Corrigé à la main') : tr('Calculé') + ' : ' + K.dur(x.sec) + ' × ' + K.plain(shift.hourlyCents) + ' ' + sym + '/h';
        var want = F.manual ? wageIn : salAmt; if (salR.firstChild !== want) { salR.textContent = ''; salR.appendChild(want); } // le champ garde le focus pendant la frappe
        salAmt.textContent = mine(x.wage, shift.currency);
        hint.textContent = tipIn && shift.tipMode === 'hour' && x.tp != null ? tr('Le pourboire saisi par heure est multiplié par les heures du quart') + ' : ' + K.plain(x.tp) + ' ' + sym + ' × ' + K.dur(x.sec) + ' = ' + mine(x.tipC, shift.currency) + '.' : '';
        hint.classList.toggle('hidden', !hint.textContent);
        var go = x.ok && JSON.stringify(F) !== first; save.disabled = !go; save.classList.toggle('cmpBtnInactif', !go);
      }
      TMT.ui.dockEnregistrer(save, m.veil); // R50
      save.addEventListener('click', function () {
        var x = state(); if (!x.ok) return;
        var body = { startTime: x.st.toISOString(), endTime: x.en.toISOString(), wageCents: F.manual ? x.w : null };
        if (tipIn) body.tipInputCents = x.tp; if (extraIn) body.extraCents = x.ex;
        save.disabled = true; msg.textContent = '';
        K.call('PUT', '/api/capitale/shifts/' + entryId, body).then(function () { m.close(); if (onSaved) onSaved(); if (R.host) load(); }, function (e) { msg.textContent = e.message; refresh(); });
      });
      refresh();
    }
  }
  // Montants des quarts affichés par l'Historique du chrono : { identifiantEntrée: quart } (vide hors ligne ou sans activité rémunératrice).
  function shiftsFor(entries) {
    var days = entries.map(function (e) { return e.isoDate; }).filter(Boolean).sort();
    if (!days.length) return Promise.resolve({});
    return C().call('GET', '/api/capitale/shifts?from=' + days[0] + '&to=' + days[days.length - 1]).then(function (d) {
      var map = {}; d.shifts.forEach(function (s) { map[s.timeEntryId] = s; }); return map;
    }, function () { return {}; });
  }
  function clock(iso) { return localParts(iso).t; }
  TMT.capitaleRevenu.openShift = openShift; TMT.capitaleRevenu.shiftsFor = shiftsFor; TMT.capitaleRevenu.clock = clock;
})();
