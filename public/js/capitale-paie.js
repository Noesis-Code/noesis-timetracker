/* Capitale, lot 3 « Paie » (22 déc. 2026) : (a) ligne « Paie » du pop-up de paramétrage d'une activité rémunératrice (capitale-activite.js) et sa fenêtre « Paie · Activité » : trois modes
 * (Intervalle, Jour fixe, Dates précises), un seul visible à la fois (R2) ; (b) tâche « Paie à répartir » (liste des tâches existante, aujourdhui.js) : son ouverture montre la fenêtre de
 * répartition par type (Salaire, Pourboires, Montant exceptionnel) vers Bancaire, Cash, Crypto, Actions ou Autre, « Diviser », crayon, « Montant erroné », « Prochaine paie », « Valider ».
 * Serveur : server/routes/capitale-paie.js, centimes entiers, devise de l'activité. Valider alimente le Patrimoine existant et confirme les quarts de la période. Aucun mouvement d'argent : du suivi.
 * Composants communs : TMT.capitale (modal, money, toCents, plain, tip, call), TMT.ui (editBtn, removeBtn, addBtn, chev, dockEnregistrer R50), .cmpSeg, .cmpSepRow, .cmpBlockTitle.
 * Loi 25 : aucun montant gardé hors du serveur, rien en console. Maquettes : docs/produit/capitale-visuels/ (35, 36 à 36d, 38a à 38d). */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
  var UNITS = [['day', 'jours'], ['week', 'semaines'], ['month', 'mois']];
  var PERS = [['week', 'semaine'], ['month', 'mois'], ['year', 'année']];
  var DESTS = [['bank', 'Bancaire'], ['cash', 'Cash'], ['crypto', 'Crypto'], ['stocks', 'Actions'], ['other', 'Autre']];
  var KINDS0 = [['wage', 'Salaire'], ['tip', 'Pourboires'], ['extra', 'Montant exceptionnel']];
  var MAX_PARTS = 8;

  function C() { return TMT.capitale; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function localIso() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dateText(iso, withYear) { var p = String(iso || '').split('-'); if (p.length !== 3) return ''; return (+p[2]) + ' ' + tr(MONTHS_SHORT[+p[1] - 1]) + (withYear === false ? '' : ' ' + p[0]); }
  function destName(d) { for (var i = 0; i < DESTS.length; i++) if (DESTS[i][0] === d) return tr(DESTS[i][1]); return ''; }
  function link(text, onClick) { var b = el('button', 'capLink', text); b.type = 'button'; b.addEventListener('click', onClick); return b; }

  // Liste déroulante discrète : texte à droite et chevron (même habillage partout dans ces fenêtres).
  function selectBox(options, value, onChange, label) {
    var w = el('span', 'capSelWrap'), s = el('select', 'capSelect');
    options.forEach(function (o) { var op = el('option', null, o[1]); op.value = String(o[0]); s.appendChild(op); });
    s.value = String(value); s.setAttribute('aria-label', label || '');
    s.addEventListener('change', function () { onChange(s.value); });
    w.appendChild(s); w.appendChild(TMT.ui.chev(true));
    return { wrap: w, select: s };
  }
  // Date choisie par le sélecteur natif (posé en transparence sur le texte « 20 déc. 2026 » : le format reste le nôtre).
  function dateBox(value, onChange, label, placeholder) {
    var w = el('span', 'capDateBox'), t = el('span', 'capDateText', value ? dateText(value) : placeholder || ''), i = el('input', 'capDateNative');
    i.type = 'date'; i.min = '2000-01-01'; i.max = '2099-12-31'; i.value = value || ''; i.setAttribute('aria-label', label || '');
    i.addEventListener('change', function () { t.textContent = i.value ? dateText(i.value) : placeholder || ''; onChange(i.value); });
    w.appendChild(t); w.appendChild(i);
    return { wrap: w, input: i, text: t };
  }

  // ---------- Fréquence de paie ----------
  function defaults() { return { configured: false, mode: 'interval', every: 2, unit: 'week', firstDate: localIso(), per: 'month', days: [15], month: 1, dates: [] }; }
  function pluralWord(n, unit) { return unit === 'day' ? 'jours' : unit === 'week' ? 'semaines' : 'mois'; }
  function daysList(days, mk) { var l = days.map(mk); return l.length > 1 ? l.slice(0, -1).join(', ') + ' ' + tr('et') + ' ' + l[l.length - 1] : String(l[0]); }
  // Texte du bas de la fenêtre (« Paie : toutes les 2 semaines ») et valeur courte de la ligne « Paie ».
  function describe(F, short) {
    if (!F || !F.configured) return short ? tr('À définir') : '';
    if (F.mode === 'interval') {
      if (F.every === 1) { var one = F.unit === 'day' ? 'tous les jours' : F.unit === 'week' ? 'chaque semaine' : 'chaque mois'; return short ? tr(one).charAt(0).toUpperCase() + tr(one).slice(1) : tr('Paie') + ' : ' + tr(one); }
      if (short && F.every === 2 && F.unit === 'week') return tr('Aux deux semaines');
      var lead = F.unit === 'week' ? 'toutes les' : 'tous les';
      return (short ? '' : tr('Paie') + ' : ') + (short ? tr(lead).charAt(0).toUpperCase() + tr(lead).slice(1) : tr(lead)) + ' ' + F.every + ' ' + tr(pluralWord(F.every, F.unit));
    }
    if (F.mode === 'fixed') {
      var d;
      if (F.per === 'week') d = tr('chaque') + ' ' + daysList(F.days, function (x) { return tr(WEEKDAYS[x - 1]); });
      else if (F.per === 'month') d = tr('le') + ' ' + daysList(F.days, function (x) { return x; }).replace(/ et /, ' ' + tr('et') + ' ' + tr('le') + ' ') + ' ' + tr('de chaque mois');
      else d = tr('le') + ' ' + daysList(F.days, function (x) { return x; }).replace(/ et /, ' ' + tr('et') + ' ' + tr('le') + ' ') + ' ' + tr(MONTHS[F.month - 1]) + ' ' + tr('de chaque année');
      return short ? d.charAt(0).toUpperCase() + d.slice(1) : tr('Paie') + ' : ' + d;
    }
    var ds = (F.dates || []).filter(Boolean).sort();
    if (!ds.length) return short ? tr('À définir') : '';
    if (short) return ds.length === 1 ? dateText(ds[0]) : ds.length + ' ' + tr('dates');
    return tr('Paie') + ' : ' + tr('le') + ' ' + daysList(ds, dateText).replace(/ et /, ' ' + tr('et') + ' ' + tr('le') + ' ');
  }
  // Ce qui part au serveur ; null si le paramétrage n'est pas complet.
  function payload(F) {
    if (F.mode === 'interval') return F.every >= 1 && F.firstDate ? { mode: 'interval', every: F.every, unit: F.unit, firstDate: F.firstDate } : null;
    if (F.mode === 'fixed') return F.days.length ? { mode: 'fixed', per: F.per, days: F.days, month: F.per === 'year' ? F.month : undefined } : null;
    var ds = (F.dates || []).filter(Boolean); return ds.length ? { mode: 'dates', dates: ds } : null;
  }

  // Fenêtre « Paie · Activité » (38b, 38c, 38d). Les changements restent dans F ; ils partent avec l'Enregistrer du pop-up de paramétrage.
  function openSchedule(activity, F, onChange) {
    var m = C().modal(tr('Paie') + ' · ' + activity.name, function () { F.dates = (F.dates || []).filter(Boolean); onChange(); });
    m.veil.classList.add('capVeilClear'); // le pop-up de paramétrage reste en dessous : un seul voile
    var seg = el('div', 'cmpSeg capModes'), box = el('div', 'capList'), sum = el('p', 'capPaieSum');
    seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Mode de paie'));
    function touch() { F.configured = true; F.dirty = true; sum.textContent = describe(F, false); }
    function paintBox() {
      box.textContent = '';
      function row(label, node) { var r = el('div', 'capRow cmpSepRow'); r.appendChild(el('span', 'capLight', label)); r.appendChild(node); return r; }
      if (F.mode === 'interval') {
        var ev = []; for (var i = 1; i <= 30; i++) ev.push([i, String(i)]); if (F.every > 30) ev.push([F.every, String(F.every)]);
        box.appendChild(row(tr('Tous les'), selectBox(ev, F.every, function (v) { F.every = +v; touch(); }, tr('Tous les')).wrap));
        box.appendChild(row(tr('Unité'), selectBox(UNITS.map(function (u) { return [u[0], tr(u[1])]; }), F.unit, function (v) { F.unit = v; touch(); }, tr('Unité')).wrap));
        var first = dateBox(F.firstDate, function (v) { if (v) { F.firstDate = v; touch(); } }, tr('Première paie'));
        first.wrap.appendChild(TMT.ui.chev(true)); box.appendChild(row(tr('Première paie'), first.wrap));
      } else if (F.mode === 'fixed') {
        box.appendChild(row(tr('Chaque'), selectBox(PERS.map(function (p) { return [p[0], tr(p[1])]; }), F.per, function (v) { F.per = v; F.days = [Math.min(F.days[0] || 1, v === 'week' ? 5 : 15)]; touch(); paintBox(); }, tr('Chaque')).wrap));
        if (F.per === 'year') box.appendChild(row(tr('En'), selectBox(MONTHS.map(function (n, k) { return [k + 1, tr(n)]; }), F.month, function (v) { F.month = +v; F.days = [Math.min(F.days[0], new Date(2024, +v, 0).getDate())]; touch(); paintBox(); }, tr('En')).wrap));
        var max = F.per === 'week' ? 7 : F.per === 'month' ? 31 : new Date(2024, F.month, 0).getDate(), dv = [];
        for (var d = 1; d <= max; d++) dv.push([d, F.per === 'week' ? tr(WEEKDAYS[d - 1]) : String(d)]);
        box.appendChild(row(tr('Le'), selectBox(dv, F.days[0], function (v) { F.days = [+v]; touch(); }, tr('Le')).wrap));
      } else {
        (F.dates || []).forEach(function (iso, idx) {
          var r = el('div', 'capRow cmpSepRow capDateLine'), db = dateBox(iso, function (v) { F.dates[idx] = v; touch(); }, tr('Date de paie'), tr('Choisir une date'));
          db.wrap.classList.add('capDateBoxLine'); r.appendChild(db.wrap);
          r.appendChild(TMT.ui.removeBtn(function () { F.dates.splice(idx, 1); touch(); paintBox(); }, tr('Retirer cette date'))); // retrait dans la fenêtre seule : rien n'est supprimé avant « Enregistrer »
          box.appendChild(r);
        });
        if ((F.dates || []).length < 24) box.appendChild(TMT.ui.addBtn(tr('Ajouter une date'), function () {
          F.dates = F.dates || []; F.dates.push(''); paintBox();
          var ins = box.querySelectorAll('.capDateNative'), last = ins[ins.length - 1];
          if (last) { try { last.focus(); if (last.showPicker) last.showPicker(); } catch (e) { /* ignoré : le toucher ouvre le sélecteur */ } }
        }));
      }
    }
    function paintSeg() {
      seg.textContent = '';
      [['interval', 'Intervalle'], ['fixed', 'Jour fixe'], ['dates', 'Dates précises']].forEach(function (o) {
        var b = el('button', F.mode === o[0] ? 'on' : '', tr(o[1])); b.type = 'button'; b.setAttribute('aria-pressed', F.mode === o[0] ? 'true' : 'false');
        b.addEventListener('click', function () { F.mode = o[0]; if (o[0] === 'dates' && !(F.dates || []).length) F.dates = []; touch(); paintSeg(); paintBox(); });
        seg.appendChild(b);
      });
    }
    paintSeg(); paintBox(); sum.textContent = describe(F, false);
    m.body.appendChild(seg); m.body.appendChild(box); m.body.appendChild(sum);
    return m;
  }

  // Ligne « Paie » du pop-up de paramétrage (38a) : mot en gras à gauche, valeur violette et chevron à droite. Renvoie { row, load, save }.
  function settingsRow(activity, hostCard) {
    var F = defaults(), loaded = false;
    var row = el('button', 'capRow cmpSepRow capPaieRow'); row.type = 'button';
    var word = el('b', null, tr('Paie')), val = el('span', 'capPaieVal'), chev = TMT.ui.chev(false);
    row.appendChild(word); row.appendChild(val); row.appendChild(chev);
    function paint() { val.textContent = loaded ? describe(F, true) : ''; }
    row.addEventListener('click', function () {
      if (!loaded) return;
      if (hostCard) hostCard.style.visibility = 'hidden'; // 38b : la fenêtre « Paie » prend la place du pop-up de paramétrage
      openSchedule(activity, F, function () { if (hostCard) hostCard.style.visibility = ''; paint(); });
    });
    row.disabled = true;
    return {
      row: row,
      load: function () {
        return C().call('GET', '/api/capitale/activities/' + activity.id + '/paie?today=' + localIso()).then(function (s) { if (s && s.configured) F = Object.assign(defaults(), s, { dirty: false }); }, function () { /* hors ligne ou neuve : défauts */ })
          .then(function () { loaded = true; row.disabled = false; paint(); });
      },
      save: function () { // après l'enregistrement de l'activité ; rien à envoyer si la fréquence n'a pas été touchée
        if (!F.dirty) return Promise.resolve();
        var p = payload(F); if (!p) return Promise.resolve();
        return C().call('PUT', '/api/capitale/activities/' + activity.id + '/paie?today=' + localIso(), p).then(function () { F.dirty = false; });
      },
    };
  }

  // ---------- Tâche « Paie à répartir » : fenêtre de répartition (36, 36b, 36c, 36d) ----------
  function openPayout(id, onDone) {
    var K = C();
    K.call('GET', '/api/capitale/payouts/' + id).then(build).catch(function () { /* hors ligne : la tâche reste telle quelle */ });
    function build(D) {
      if (D.status === 'confirmed') { return; }
      var cur = D.currency, S = { edit: false, parts: {}, next: '' }, blocks = [];
      var KINDS = KINDS0.map(function (k) { return D.formLabel && D.totals[k[0]] > 0 ? [k[0], D.formLabel] : k; }); // lot 8 : un versement à soi porte le nom de sa forme (Salaire, Dividende…)
      KINDS.forEach(function (k) { S.parts[k[0]] = [{ dest: 'bank', raw: K.plain(D.totals[k[0]]), units: '' }]; });
      var m = K.modal(tr('Paie à répartir'));
      m.card.classList.add('capPayout');
      m.body.appendChild(el('p', 'capTotal', K.money(D.totals.total, cur)));
      m.body.appendChild(el('p', 'capLine capCenter', tr(D.formLabel ? 'Versement du' : 'Paie du') + ' ' + dateText(D.payDate, false) + ' · ' + (D.formLabel ? D.formLabel : D.label)));
      if (D.deductionsCents > 0) m.body.appendChild(el('p', 'capLine capCenter', tr('Net') + ' · ' + tr('brut') + ' ' + K.money(D.grossCents, cur) + ' − ' + tr('retenues') + ' ' + K.money(D.deductionsCents, cur))); // lot 6 : la répartition porte sur le NET
      var head = el('div', 'capPayHead'); head.appendChild(el('b', 'cmpBlockTitle', tr('Répartition')));
      var pencil = TMT.ui.editBtn(function () { S.edit = !S.edit; paintAll(); }, tr('Répartir à la main')); head.appendChild(pencil);
      m.body.appendChild(head);
      var list = el('div', 'capPayList'); m.body.appendChild(list);
      var nextBox = el('div', 'capPayNext'); m.body.appendChild(nextBox);
      var msg = el('p', 'msg'); m.body.appendChild(msg);
      var ok = el('button', 'cmpBtn cmpBtnInactif', tr('Valider')); ok.type = 'button'; ok.disabled = true; m.body.appendChild(ok);
      TMT.ui.dockEnregistrer(ok, m.veil); // R50 : « Valider » prend la place de la barre des volets

      function cents(p) { return K.toCents(p.raw); }
      function rest(kind) { var t = D.totals[kind], s = 0, bad = false; S.parts[kind].forEach(function (p) { var c = cents(p); if (c == null) bad = true; else s += c; }); return bad ? null : t - s; }
      function balanced() { return KINDS.every(function (k) { return D.totals[k[0]] === 0 || rest(k[0]) === 0; }); }
      function refreshOk() {
        var good = balanced() && (!D.needsNextDate || !!S.next);
        ok.disabled = !good; ok.classList.toggle('cmpBtnInactif', !good);
      }
      function partLabel(p) { return destName(p.dest) + (p.dest === 'stocks' && p.units ? ' · ' + p.units + ' ' + tr(+p.units > 1 ? 'actions' : 'action') : ''); }

      function paintKind(k) {
        var kind = k[0], total = D.totals[kind], parts = S.parts[kind], sec = el('section', 'capPayKind');
        var top = el('div', 'capRevRow capPayTop'), t = el('b', 'capRevRowLabel', tr(k[1]));
        if (kind === 'tip') { t.appendChild(document.createTextNode(' ')); t.appendChild(K.tip()); }
        top.appendChild(t); top.appendChild(el('b', 'capSumAmt', K.money(total, cur))); sec.appendChild(top);
        var restLine = el('p', 'capRest'), recalc = link(tr('Recalculer la répartition'), function () { recompute(kind); paintAll(); });
        function paintRest() {
          var r = rest(kind); restLine.classList.toggle('bad', r !== 0 && parts.length > 1);
          restLine.textContent = r === 0 ? tr('Reste à répartir') + ' : ' + K.money(0, cur) : r == null ? tr('Montant erroné : saisissez un montant valide.') : r > 0 ? tr('Montant erroné') + ' : ' + tr('reste') + ' ' + K.money(r, cur) + ' ' + tr('à répartir') + '.' : tr('Montant erroné') + ' : ' + K.money(-r, cur) + ' ' + tr('en trop') + '.';
          recalc.classList.toggle('hidden', r === 0);
          refreshOk();
        }
        if (!S.edit) { // lecture : une ligne par part, nom gris à gauche et montant à droite (36)
          parts.forEach(function (p) { var r = el('div', 'capPayLine'); r.appendChild(el('span', 'capLight', partLabel(p))); r.appendChild(el('span', 'capPayAmt', K.money(cents(p) || 0, cur))); sec.appendChild(r); });
          return sec;
        }
        parts.forEach(function (p, idx) { // modification : destination (et nombre d'actions, et montant s'il y a plusieurs parts) par ligne (36c)
          var r = el('div', 'capRow cmpSepRow capPayPart');
          if (parts.length === 1) r.appendChild(el('span', 'capLight', tr('Destination')));
          var dest = selectBox(DESTS.map(function (d) { return [d[0], tr(d[1])]; }), p.dest, function (v) { p.dest = v; if (v !== 'stocks') p.units = ''; paintAll(); }, tr('Destination'));
          r.appendChild(dest.wrap);
          if (p.dest === 'stocks') {
            var u = el('input', 'capUnits'); u.type = 'text'; u.inputMode = 'numeric'; u.autocomplete = 'off'; u.maxLength = 9; u.placeholder = tr('Nombre'); u.value = p.units; u.setAttribute('aria-label', tr('Nombre d’actions'));
            u.addEventListener('input', function () { p.units = u.value.replace(/\D/g, ''); u.value = p.units; });
            r.appendChild(u); r.appendChild(el('span', 'capLight capUnitsWord', tr('actions')));
          }
          if (parts.length > 1) {
            var a = el('input', 'capInput capPayInput'); a.type = 'text'; a.inputMode = 'decimal'; a.autocomplete = 'off'; a.maxLength = 12; a.value = p.raw; a.setAttribute('aria-label', tr('Montant'));
            a.addEventListener('input', function () { p.raw = a.value; paintRest(); });
            r.appendChild(a); r.appendChild(el('span', 'capLight capSym', K.symbol(cur)));
          }
          sec.appendChild(r);
        });
        if (parts.length === 1) sec.appendChild(link(tr('Diviser'), function () { split(kind); paintAll(); }));
        else { sec.appendChild(restLine); sec.appendChild(recalc); if (parts.length < MAX_PARTS) sec.appendChild(link(tr('Ajouter une part'), function () { var r = rest(kind); parts.push({ dest: nextDest(parts), raw: K.plain(r > 0 ? r : 0), units: '' }); paintAll(); })); paintRest(); }
        return sec;
      }
      function nextDest(parts) { for (var i = 0; i < DESTS.length; i++) if (!parts.some(function (p) { return p.dest === DESTS[i][0]; })) return DESTS[i][0]; return 'other'; }
      function split(kind) { var ps = S.parts[kind], total = D.totals[kind], a = Math.ceil(total / 2); ps[0].raw = K.plain(a); ps.push({ dest: nextDest(ps), raw: K.plain(total - a), units: '' }); }
      function recompute(kind) { // « Recalculer la répartition » : la dernière part reprend ce qui reste ; sinon partage égal
        var ps = S.parts[kind], total = D.totals[kind], others = 0, bad = false;
        ps.slice(0, -1).forEach(function (p) { var c = cents(p); if (c == null) bad = true; else others += c; });
        if (!bad && total - others >= 0) { ps[ps.length - 1].raw = K.plain(total - others); return; }
        var each = Math.floor(total / ps.length); ps.forEach(function (p, i) { p.raw = K.plain(i === ps.length - 1 ? total - each * (ps.length - 1) : each); });
      }
      function paintNext() {
        nextBox.textContent = '';
        if (!D.needsNextDate) return;
        var r = el('div', 'capRow capPayNextRow'); r.appendChild(el('span', 'capLight', tr('Prochaine paie')));
        var d = dateBox(S.next, function (v) { S.next = v; refreshOk(); }, tr('Prochaine paie'), tr('Choisir une date')); d.input.min = (D.payDate > localIso() ? D.payDate : localIso()); d.wrap.classList.add('capDateField'); d.wrap.appendChild(TMT.ui.chev(true));
        r.appendChild(d.wrap); nextBox.appendChild(r);
      }
      function paintAll() {
        list.textContent = '';
        KINDS.forEach(function (k) { if (D.totals[k[0]] > 0) list.appendChild(paintKind(k)); });
        pencil.setAttribute('aria-pressed', S.edit ? 'true' : 'false'); paintNext(); refreshOk();
      }
      ok.addEventListener('click', function () {
        if (ok.disabled) return;
        var lines = []; KINDS.forEach(function (k) { S.parts[k[0]].forEach(function (p) { var c = cents(p); if (c > 0) lines.push({ kind: k[0], dest: p.dest, amountCents: c, units: p.dest === 'stocks' && p.units ? +p.units : null }); }); });
        ok.disabled = true; msg.textContent = '';
        K.call('PUT', '/api/capitale/payouts/' + id + '/validate?today=' + localIso(), { lines: lines, nextPayDate: D.needsNextDate ? S.next : undefined })
          .then(function () { m.close(); invalidate(); if (onDone) onDone(); }, function (e) { msg.textContent = e.message; refreshOk(); });
      });
      paintAll();
    }
  }

  // ---------- Liste des tâches : repérer et ouvrir « Paie à répartir » ----------
  var pending = null, pendingAt = 0, pendingBusy = null;
  function invalidate() { pending = null; pendingAt = 0; }
  function loadPending() {
    if (pending && Date.now() - pendingAt < 15000) return Promise.resolve(pending);
    if (pendingBusy) return pendingBusy;
    pendingBusy = C().call('GET', '/api/capitale/payouts?today=' + localIso()).then(function (d) {
      var map = {}; (d.payouts || []).forEach(function (p) { if (p.taskItemId) map[p.taskItemId] = p.id; });
      pending = map; pendingAt = Date.now(); pendingBusy = null; return map;
    }, function () { pendingBusy = null; return {}; }); // hors ligne : la tâche reste une tâche ordinaire
    return pendingBusy;
  }
  // Appelé par aujourdhui.js pour chaque ligne de tâche : si c'est une « Paie à répartir » en attente, toucher le texte ouvre la répartition.
  function hook(rowEl, task, refresh) {
    if (!task || typeof task.label !== 'string' || task.label.indexOf('Paie à répartir') !== 0) return;
    loadPending().then(function (map) {
      var pid = map[task.id], txt = rowEl.querySelector('.tasksPopText');
      if (!pid || !txt) return;
      txt.classList.add('capPayTask'); txt.setAttribute('role', 'button'); txt.tabIndex = 0;
      function open() { openPayout(pid, function () { if (refresh) refresh(); document.dispatchEvent(new CustomEvent('tmt:events')); }); }
      txt.addEventListener('click', open);
      txt.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
  }

  TMT.capitalePaie = { settingsRow: settingsRow, openSchedule: openSchedule, openPayout: openPayout, hook: hook, describe: describe };
})();
