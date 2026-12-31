/* Capitale, lot 1 « Activité rémunératrice » (22 déc. 2026) : (a) case « Activité rémunératrice ? » du panneau de l'activité > Avancé (pop-up de paramétrage à l'activation,
 * données conservées si on désactive puis réactive) ; (b) à l'arrêt du chrono d'une activité rémunératrice : pop-up « Fin de quart » (seulement les champs cochés) puis « Montant gagné
 * sur ce quart » (Provisoire). Serveur : server/routes/capitale.js, montants en centimes entiers ; le salaire est calculé par le serveur depuis les heures du chrono.
 * Lot 6 : lignes « Retenues et heures » (popup) et « Banque d'heures » (fiche) viennent de js/capitale-salarie.js.
 * Composants communs : .cmpConfirmVeil/.cmpConfirmCard/.cmpGlass, TMT.ui.closeBtn, TMT.ui.dockEnregistrer (R50), .cmpSeg, .cmpBlockTitle, .cmpSepRow, .toggleSwitch, .activityEditRow.
 * Loi 25 : aucun montant gardé hors du serveur, rien en console. Maquettes : docs/produit/capitale-visuels/ (01–03, 05–09, 33–34, 38a, 39, 39b). */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var SYMBOL = { CAD: '$', USD: 'US$', EUR: '€', GBP: '£', CHF: 'CHF' };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function call(method, url, body) {
    var o = { method: method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } };
    if (body !== undefined) o.body = JSON.stringify(body);
    return fetch(url, o).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || tr('Erreur du serveur.')); return j; }); });
  }
  // Montants : « 133,00 $ » (centimes entiers -> texte français) ; durées : « 5 h » ou « 6 h 20 » (sans les secondes).
  function money(cents, cur) {
    var n = (Math.round(cents) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
    var s = SYMBOL[cur] || '$';
    return n + '\u00a0' + s;
  }
  function dur(sec) { var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return (h ? h + '\u00a0h' : '') + (m || !h ? (h ? '\u00a0' : '') + (h && m < 10 ? '0' : '') + m + (h ? '' : '\u00a0min') : ''); }
  // Saisie « 6,80 » ou « 6.8 » -> centimes ; vide = 0 ; invalide = null.
  function toCents(v) {
    v = String(v == null ? '' : v).replace(/[\s\u00a0\u202f$]/g, '').replace(',', '.');
    if (!v) return 0;
    if (!/^\d+(\.\d{0,2})?$/.test(v)) return null;
    return Math.round(parseFloat(v) * 100);
  }
  function plain(cents) { return (cents / 100).toFixed(2).replace('.', ','); }
  function tip() { var s = el('span', 'capTip', 'TIP'); s.setAttribute('aria-label', tr('Pourboire')); return s; } // symbole du pourboire : petit rectangle gris

  // Fenêtre centrée : voile + carte de verre commune, titre à gauche, ✕ en haut à droite (R13, R31).
  function modal(title, onClose) {
    var veil = el('div', 'cmpConfirmVeil capVeil'), card = el('div', 'cmpConfirmCard cmpGlass capCard');
    veil.setAttribute('role', 'dialog'); veil.setAttribute('aria-modal', 'true'); // sur le voile : le bouton Enregistrer décollé (R50) en fait partie, la fiche d'activité derrière ne se referme pas
    var head = el('div', 'capHead'), h = el('p', 'cmpBlockTitle', title); head.appendChild(h);
    function close() { veil.remove(); if (onClose) onClose(); }
    head.appendChild(TMT.ui.closeBtn(close, tr('Fermer')));
    card.appendChild(head);
    var body = el('div', 'capBody'); card.appendChild(body); veil.appendChild(card);
    veil.addEventListener('click', function (e) { if (e.target === veil) close(); });
    document.body.appendChild(veil);
    return { veil: veil, card: card, body: body, title: h, close: close };
  }
  function toggle(label, checked, onChange) {
    var row = el('label', 'capRow cmpSepRow'), w = el('span', null, label), sw = el('span', 'toggleSwitch');
    var cb = el('input'); cb.type = 'checkbox'; cb.checked = !!checked; cb.setAttribute('role', 'switch');
    sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack'));
    row.appendChild(w); row.appendChild(sw);
    cb.addEventListener('change', function () { onChange(cb.checked); });
    return { row: row, word: w, input: cb };
  }

  // ---------- Pop-up de paramétrage (38a) ----------
  // s = paramétrage actuel ; opts.onSaved(settings) après Enregistrer ; opts.onCancel() si fermé sans enregistrer.
  function openSettings(activity, s, opts) {
    opts = opts || {};
    var F = { rate: s.hourlyCents ? plain(s.hourlyCents) : '', tipsOn: !!s.tipsOn, tipMode: s.tipMode || 'hour', extraOn: !!s.extraOn };
    var done = false;
    var m = modal(tr('Activité rémunératrice') + ' · ' + activity.name, function () { if (!done && opts.onCancel) opts.onCancel(); });
    var save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); save.type = 'button'; save.disabled = true;
    var msg = el('p', 'msg');
    var rateRow = el('label', 'capRow cmpSepRow'); rateRow.appendChild(el('span', 'capLight', tr('Salaire horaire')));
    var rate = el('input', 'capInput'); rate.type = 'text'; rate.inputMode = 'decimal'; rate.autocomplete = 'off'; rate.maxLength = 9; rate.placeholder = '0,00'; rate.value = F.rate;
    rate.setAttribute('aria-label', tr('Salaire horaire') + ' (' + (SYMBOL[s.currency] || '$') + '/h)');
    var rateBox = el('span', 'capRateBox'); rateBox.appendChild(rate); rateBox.appendChild(el('span', 'capLight', (SYMBOL[s.currency] || '$') + '/h')); rateRow.appendChild(rateBox); // unité visible dans le champ
    var tips = toggle(tr('Pourboires ?'), F.tipsOn, function (v) { F.tipsOn = v; paint(); });
    tips.word.appendChild(document.createTextNode(' ')); tips.word.appendChild(tip());
    var modeBox = el('div', 'capModeBox cmpSepRow'), extra = toggle(tr('Montant exceptionnel ?'), F.extraOn, function (v) { F.extraOn = v; });
    function paintMode() {
      modeBox.textContent = '';
      if (!F.tipsOn) return;
      var seg = el('div', 'cmpSeg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Mode du pourboire'));
      [['hour', tr('Par heure')], ['total', tr('Total du quart')]].forEach(function (o) {
        var b = el('button', F.tipMode === o[0] ? 'on' : '', o[1]); b.type = 'button'; b.setAttribute('aria-pressed', F.tipMode === o[0] ? 'true' : 'false');
        b.addEventListener('click', function () { F.tipMode = o[0]; paintMode(); });
        seg.appendChild(b);
      });
      modeBox.appendChild(seg);
    }
    function paint() { paintMode(); }
    function valid() { var c = toCents(rate.value); return c != null && c > 0; }
    function refresh() { var ok = valid(); save.disabled = !ok; save.classList.toggle('cmpBtnInactif', !ok); }
    rate.addEventListener('input', refresh);
    var rows = el('div', 'capList'); // les lignes dans leur propre conteneur : la dernière n'a pas de trait (R51) ; le bouton décollé n'en fait pas partie
    rows.appendChild(rateRow); rows.appendChild(tips.row); rows.appendChild(modeBox); rows.appendChild(extra.row);
    var paie = TMT.capitalePaie ? TMT.capitalePaie.settingsRow(activity, m.card) : null; // lot 3 : ligne « Paie » (js/capitale-paie.js)
    if (paie) { rows.appendChild(paie.row); paie.load(); }
    var sal = TMT.capitaleSalarie ? TMT.capitaleSalarie.settingsRow(activity, m.card) : null; // lot 6 : ligne « Retenues et heures » (js/capitale-salarie.js)
    if (sal) { rows.appendChild(sal.row); sal.load(); }
    m.body.appendChild(rows); m.body.appendChild(msg);
    m.body.appendChild(save); paint(); refresh();
    TMT.ui.dockEnregistrer(save, m.veil); // R50
    save.addEventListener('click', function () {
      var c = toCents(rate.value); if (!(c > 0)) return;
      save.disabled = true; msg.textContent = '';
      call('PUT', '/api/capitale/activities/' + activity.id, { enabled: true, hourlyCents: c, tipsOn: F.tipsOn, tipMode: F.tipMode, extraOn: F.extraOn })
        .then(function (r) { return (paie ? paie.save() : Promise.resolve()).then(function () { return r; }); })
        .then(function (r) { done = true; m.close(); if (opts.onSaved) opts.onSaved(r); })
        .catch(function (e) { msg.textContent = e.message; refresh(); });
    });
    try { rate.focus({ preventScroll: true }); } catch (e) { /* ignoré */ }
    return m;
  }

  // ---------- Case « Activité rémunératrice ? » du panneau de l'activité > Avancé (01b, 02, 03, 39, 39b) ----------
  // Renvoie les éléments à poser en TÊTE de « Avancé » : la ligne à interrupteur, puis le message gris quand la case est cochée.
  function advRows(a) {
    var row = el('label', 'activityEditRow activityEditVis capAdvRow'), word = el('span', null, tr('Activité rémunératrice ?'));
    var sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.setAttribute('role', 'switch'); cb.disabled = true;
    sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack')); row.appendChild(word); row.appendChild(sw);
    var note = el('button', 'capNote hidden', tr('Modifier le salaire et les pourboires.')); note.type = 'button';
    row.setAttribute('data-module', 'capitale'); note.setAttribute('data-module', 'capitale'); // lot 5 : module Capitale éteint, la case et son message quittent le panneau (css/capitale-reglages.css)
    var cur = null, bank = TMT.capitaleSalarie ? TMT.capitaleSalarie.bankLine(a) : null; // lot 6 : solde de la banque d'heures sous la case
    function paintNote() { note.classList.toggle('hidden', !cb.checked); if (bank) bank.setVisible(cb.checked); }
    call('GET', '/api/capitale/activities/' + a.id).then(function (s) { cur = s; cb.checked = !!s.enabled; cb.disabled = false; paintNote(); }, function () { /* hors ligne : la case reste inactive */ });
    function setEnabled(v) { return call('PUT', '/api/capitale/activities/' + a.id, { enabled: v }).then(function (s) { cur = s; return s; }); }
    cb.addEventListener('change', function () {
      if (!cur) { cb.checked = !cb.checked; return; }
      if (cb.checked) {
        if (cur.configured && cur.hourlyCents > 0) { // données conservées : réactivation directe, sans pop-up (39b)
          setEnabled(true).then(paintNote, function () { cb.checked = false; paintNote(); });
        } else {
          openSettings(a, cur, { onSaved: function (s) { cur = s; cb.checked = true; paintNote(); }, onCancel: function () { cb.checked = false; paintNote(); } });
        }
      } else {
        setEnabled(false).then(paintNote, function () { cb.checked = true; paintNote(); }); // décochée : données conservées (39)
      }
    });
    note.addEventListener('click', function () { if (cur) openSettings(a, cur, { onSaved: function (s) { cur = s; } }); });
    return bank ? [row, note, bank.node] : [row, note];
  }

  // ---------- Arrêt du chrono : « Fin de quart » (06, 07) puis « Montant gagné sur ce quart » (09, 34) ----------
  function activityLine(shift, color, withSalary) {
    var p = el('p', 'capLine'), n = el('span', 'capAct', shift.activityName); if (color) n.style.color = color;
    p.appendChild(n);
    p.appendChild(document.createTextNode(' · ' + dur(shift.durationSeconds) + (withSalary ? ' · ' + tr('salaire') + ' ' + money(shift.wageCents, shift.currency) : '')));
    return p;
  }
  function openAmounts(shift, s, color, next) {
    var m = modal(tr('Fin de quart'));
    var tipIn = null, extraIn = null, hint = null;
    m.body.appendChild(activityLine(shift, color, true));
    function field(label, withTip, value) {
      var w = el('label', 'capField'), l = el('span', 'capLight', label);
      if (withTip) { l.appendChild(document.createTextNode(' ')); l.appendChild(tip()); }
      var i = el('input', 'capFieldInput'); i.type = 'text'; i.inputMode = 'decimal'; i.autocomplete = 'off'; i.maxLength = 9; i.placeholder = '0,00'; i.value = value ? plain(value) : '';
      w.appendChild(l); w.appendChild(i); m.body.appendChild(w);
      return i;
    }
    var sym = SYMBOL[shift.currency] || '$';
    if (s.tipsOn) {
      if (s.tipMode === 'hour') {
        tipIn = field(tr('Pourboire par heure') + ' (' + sym + '/h)', true, shift.tipInputCents);
        hint = el('p', 'capHint'); m.body.appendChild(hint);
      } else tipIn = field(tr('Pourboire du quart') + ' (' + sym + ')', true, shift.tipInputCents);
    }
    if (s.extraOn) extraIn = field(tr('Montant exceptionnel') + ' (' + sym + ')', false, shift.extraCents);
    var save = el('button', 'cmpBtn', tr('Enregistrer')); save.type = 'button'; m.body.appendChild(save);
    var msg = el('p', 'msg'); m.body.appendChild(msg);
    function refresh() {
      var t = tipIn ? toCents(tipIn.value) : 0, x = extraIn ? toCents(extraIn.value) : 0, ok = t != null && x != null;
      save.disabled = !ok; save.classList.toggle('cmpBtnInactif', !ok);
      if (hint && t != null) hint.textContent = tr('Soit') + ' ' + money(Math.round(t * shift.durationSeconds / 3600), shift.currency) + ' ' + tr('pour') + ' ' + dur(shift.durationSeconds) + '.';
    }
    [tipIn, extraIn].forEach(function (i) { if (i) i.addEventListener('input', refresh); });
    refresh();
    TMT.ui.dockEnregistrer(save, m.veil); // R50
    save.addEventListener('click', function () {
      var body = {}; if (tipIn) body.tipInputCents = toCents(tipIn.value); if (extraIn) body.extraCents = toCents(extraIn.value);
      save.disabled = true; msg.textContent = '';
      call('PUT', '/api/capitale/shifts/' + shift.timeEntryId + '/amounts', body)
        .then(function (r) { m.close(); next(r); })
        .catch(function (e) { msg.textContent = e.message; refresh(); });
    });
    var first = tipIn || extraIn; if (first) { try { first.focus({ preventScroll: true }); } catch (e) { /* ignoré */ } }
  }
  function openSummary(shift, s, color) {
    var m = modal(tr('Montant gagné sur ce quart'));
    m.card.classList.add('capSummary');
    m.body.appendChild(el('p', 'capTotal', money(shift.totalCents, shift.currency)));
    var sub = activityLine(shift, color, false); sub.classList.add('capCenter'); m.body.appendChild(sub);
    var st = el('span', 'capStatus', tr('Provisoire')); var wrap = el('p', 'capCenter'); wrap.appendChild(st); m.body.appendChild(wrap);
    var list = el('div', 'capList');
    function line(titleNode, sub2, cents) {
      var r = el('div', 'capSum cmpSepRow'), left = el('div', 'capSumLeft'); left.appendChild(titleNode);
      if (sub2) left.appendChild(el('span', 'capLight', sub2));
      r.appendChild(left); r.appendChild(el('b', 'capSumAmt', money(cents, shift.currency))); list.appendChild(r);
    }
    var sym = SYMBOL[shift.currency] || '$';
    line(el('b', null, tr('Salaire')), dur(shift.durationSeconds) + ' × ' + plain(shift.hourlyCents) + ' ' + sym + '/h', shift.wageCents);
    if (s.tipsOn) {
      var tn = el('b', null, tr('Pourboires')); tn.appendChild(document.createTextNode(' ')); tn.appendChild(tip());
      line(tn, shift.tipMode === 'hour' ? tr('Par heure') + ' : ' + plain(shift.tipInputCents) + ' ' + sym + '/h' : tr('Total du quart'), shift.tipCents);
    }
    if (s.extraOn) line(el('b', null, tr('Montant exceptionnel')), '', shift.extraCents);
    m.body.appendChild(list);
    m.body.appendChild(el('p', 'capFoot', tr('Ajouté à Capital (Revenu).')));
  }
  // Appelé par app.js après l'enregistrement de l'arrêt du chrono (entryId = time_entries.id renvoyé par POST /api/timer/stop).
  function afterStop(entryId, activityId, color) {
    if (!entryId || !activityId) return;
    call('GET', '/api/capitale/activities/' + activityId).then(function (s) {
      if (!s.enabled) return null;
      // Rien de coché (ni pourboire, ni exceptionnel) : le quart est enregistré sans fenêtre supplémentaire (08).
      if (!s.tipsOn && !s.extraOn) return null;
      return call('GET', '/api/capitale/shifts/' + entryId).then(function (shift) {
        openAmounts(shift, s, color, function (done) { openSummary(done, s, color); });
      });
    }).catch(function () { /* hors ligne ou non rémunérée : rien à afficher, le salaire est calculé par le serveur */ });
  }

  TMT.capitale = { advRows: advRows, afterStop: afterStop, openSettings: openSettings, money: money, dur: dur, toCents: toCents, plain: plain, tip: tip, modal: modal, toggle: toggle, call: call, symbol: function (cur) { return SYMBOL[cur] || '$'; } }; // le lot 2 (capitale-revenu.js) réutilise ces composants, jamais recopiés
})();
