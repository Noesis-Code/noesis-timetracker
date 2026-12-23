/* Capitale, lot 6 « Salarié » (23 déc. 2026) : ligne « Retenues et heures » du pop-up de paramétrage d'une activité rémunératrice (capitale-activite.js) et sa fenêtre « Salarié · Activité »,
 * quatre lignes repliées (une fenêtre simple chacune) : Retenues (liste libre de retenues nommées en % du brut), Heures supplémentaires (seuil par semaine + taux majoré), Congés payés (% ajouté au brut),
 * Banque d'heures (solde, entrées et sorties datées). AUCUN taux n'est proposé : tout vient de l'utilisateur. Le brut, le net et la prévision de paie sont calculés par le serveur (Revenu, Paie).
 * Serveur : server/routes/capitale-salarie.js, pourcentages à 2 décimales, heures en minutes entières. Composants communs : TMT.capitale (modal, call, toggle…), TMT.ui (chev, addBtn, removeBtn, dockEnregistrer R50, heures),
 * .capRow/.capPaieRow/.cmpSepRow/.cmpSeg/.cmpBlockTitle. Loi 25 : aucun montant gardé hors du serveur, rien en console. Maquettes : docs/produit/capitale-visuels/lot6-salarie/. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

  function C() { return TMT.capitale; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function url(id, tail) { return '/api/capitale/activities/' + id + tail; }
  function localIso() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function dateText(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? (+p[2]) + ' ' + tr(MONTHS_SHORT[+p[1] - 1]) + ' ' + p[0] : ''; }
  // « 7,25 » ou « 7.25 » -> nombre ; vide -> null ; invalide -> NaN.
  function parseNum(v) { v = String(v == null ? '' : v).replace(/[\s\u00a0\u202f%]/g, '').replace(',', '.'); if (!v) return null; return /^\d+(\.\d{0,2})?$/.test(v) ? parseFloat(v) : NaN; }
  function numText(n) { return String(n).replace('.', ','); }
  function pctText(n) { return numText(n) + '\u00a0%'; }
  function hm(min) { return (min > 0 ? '+' : min < 0 ? '−' : '') + (min ? TMT.ui.heures(Math.abs(min)).replace(' ', '\u00a0') : '0\u00a0h'); }
  // Durée saisie : « 1,5 » (heures), « 1h30 » ou « 1:30 » -> minutes entières ; vide ou invalide -> NaN.
  function parseMin(v) {
    v = String(v || '').trim().toLowerCase().replace(/\s/g, '');
    var m = /^(\d{1,4})[h:](\d{1,2})$/.exec(v);
    if (m) return +m[1] * 60 + +m[2] < 60 * 1000 && +m[2] < 60 ? +m[1] * 60 + +m[2] : NaN;
    var n = parseNum(v.replace(/h$/, '')); return n == null || isNaN(n) ? NaN : Math.round(n * 60);
  }

  // Fenêtre posée à la place de la précédente (un seul voile, la précédente est repliée puis rendue à la fermeture).
  function child(host, title, onClose) {
    if (host) host.style.display = 'none';
    var m = C().modal(title, function () { if (host) host.style.display = ''; if (onClose) onClose(); });
    if (host) m.veil.classList.add('capVeilClear'); // sans fenêtre à remplacer (ouverture depuis la fiche de l'activité), le voile reste
    return m;
  }
  function row(label, node) { var r = el('label', 'capRow cmpSepRow'); r.appendChild(el('span', 'capLight', label)); r.appendChild(node); return r; }
  function input(value, label, max, mode) { var i = el('input', 'capInput'); i.type = 'text'; i.inputMode = mode || 'decimal'; i.autocomplete = 'off'; i.maxLength = max || 6; i.value = value == null ? '' : value; i.setAttribute('aria-label', label); return i; }
  function saveBtn(m, label) {
    var b = el('button', 'cmpBtn cmpBtnInactif', label || tr('Enregistrer')); b.type = 'button'; b.disabled = true; m.body.appendChild(b);
    TMT.ui.dockEnregistrer(b, m.veil); // R50
    return { btn: b, enable: function (ok) { b.disabled = !ok; b.classList.toggle('cmpBtnInactif', !ok); } };
  }

  // ---------- Retenues ----------
  function openRetenues(host, activity, D, done) {
    var m = child(host, tr('Retenues') + ' · ' + activity.name, done), list = D.retenues.map(function (r) { return { name: r.name, pct: numText(r.pct) }; }), first = JSON.stringify(list);
    m.body.appendChild(el('p', 'capHint', tr('Indiquez vos propres pourcentages du brut (impôt, cotisations, assurance…). Aucun taux n’est proposé : ils dépendent de votre pays et de l’année.')));
    var box = el('div', 'capList'), msg = el('p', 'msg'), sv = null;
    function total() { var t = 0, ok = true; list.forEach(function (r) { var n = parseNum(r.pct); if (n == null || isNaN(n) || n > 100 || !r.name.trim()) ok = false; else t += n; }); return ok && t <= 100 ? t : null; }
    function refresh() { var ok = total() != null && JSON.stringify(list) !== first; if (sv) sv.enable(ok); }
    function paint() {
      box.textContent = '';
      list.forEach(function (r, idx) {
        var line = el('div', 'capRow cmpSepRow capRetRow'), n = input(r.name, tr('Nom de la retenue'), 40, 'text'), p = input(r.pct, tr('Pourcentage du brut'), 6);
        n.classList.add('capRetName'); n.placeholder = tr('Nom'); p.placeholder = '0'; p.classList.add('capRetPct');
        n.addEventListener('input', function () { r.name = n.value; refresh(); }); p.addEventListener('input', function () { r.pct = p.value; refresh(); });
        line.appendChild(n); line.appendChild(p); line.appendChild(el('span', 'capLight', '%'));
        line.appendChild(TMT.ui.removeBtn(function () { list.splice(idx, 1); paint(); refresh(); }, tr('Retirer cette retenue')));
        box.appendChild(line);
      });
      if (list.length < 10) box.appendChild(TMT.ui.addBtn(tr('Ajouter une retenue'), function () { list.push({ name: '', pct: '' }); paint(); refresh(); var ins = box.querySelectorAll('.capRetName'); if (ins.length) { try { ins[ins.length - 1].focus(); } catch (e) { /* ignoré */ } } }));
    }
    m.body.appendChild(box); m.body.appendChild(msg);
    sv = saveBtn(m); paint(); refresh();
    sv.btn.addEventListener('click', function () {
      if (total() == null) return;
      var body = { retenues: list.map(function (r) { return { name: r.name.trim(), pct: parseNum(r.pct) }; }) };
      sv.enable(false); msg.textContent = '';
      C().call('PUT', url(activity.id, '/salarie'), body).then(function () { m.close(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
  }

  // ---------- Heures supplémentaires ----------
  function openOvertime(host, activity, D, done) {
    var m = child(host, tr('Heures supplémentaires') + ' · ' + activity.name, done);
    var thr = input(D.overtime.thresholdHours == null ? '' : numText(D.overtime.thresholdHours), tr('Seuil par semaine (heures)'), 6), mult = input(numText(D.overtime.multiplier), tr('Taux majoré'), 5);
    var first = thr.value + '|' + mult.value, multRow = row(tr('Taux majoré'), mult), msg = el('p', 'msg'), sv = null;
    thr.placeholder = tr('Aucun');
    var list = el('div', 'capList'); list.appendChild(row(tr('Seuil par semaine (heures)'), thr)); list.appendChild(multRow);
    m.body.appendChild(el('p', 'capHint', tr('Les heures au-delà du seuil, chaque semaine (du lundi au dimanche), sont payées au taux majoré. Sans seuil, aucune majoration.')));
    m.body.appendChild(list); m.body.appendChild(msg);
    function vals() { var t = parseNum(thr.value), x = parseNum(mult.value); return { t: t, x: x, ok: !isNaN(t) && (t == null || (t >= 1 && t <= 168)) && (t == null || (x != null && !isNaN(x) && x >= 1 && x <= 5)) }; }
    function refresh() { multRow.classList.toggle('hidden', !thr.value.trim()); var v = vals(); if (sv) sv.enable(v.ok && (thr.value + '|' + mult.value) !== first); }
    thr.addEventListener('input', refresh); mult.addEventListener('input', refresh);
    sv = saveBtn(m); refresh();
    sv.btn.addEventListener('click', function () {
      var v = vals(); if (!v.ok) return;
      var body = { overtimeThresholdHours: v.t }; if (v.t != null) body.overtimeMultiplier = v.x;
      sv.enable(false); msg.textContent = '';
      C().call('PUT', url(activity.id, '/salarie'), body).then(function () { m.close(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
  }

  // ---------- Congés payés ----------
  function openVacation(host, activity, D, done) {
    var m = child(host, tr('Congés payés') + ' · ' + activity.name, done);
    var p = input(D.vacationPct == null ? '' : numText(D.vacationPct), tr('Congés payés (% du salaire)'), 6), first = p.value, msg = el('p', 'msg'), sv = null;
    p.placeholder = tr('Aucun');
    var list = el('div', 'capList'); list.appendChild(row(tr('Pourcentage du salaire'), p));
    m.body.appendChild(el('p', 'capHint', tr('Ce pourcentage de votre salaire (heures supplémentaires comprises) s’ajoute au brut.')));
    m.body.appendChild(list); m.body.appendChild(msg);
    function refresh() { var n = parseNum(p.value); if (sv) sv.enable(!isNaN(n) && (n == null || n <= 100) && p.value !== first); }
    p.addEventListener('input', refresh);
    sv = saveBtn(m); refresh();
    sv.btn.addEventListener('click', function () {
      var n = parseNum(p.value); if (isNaN(n) || (n != null && n > 100)) return;
      sv.enable(false); msg.textContent = '';
      C().call('PUT', url(activity.id, '/salarie'), { vacationPct: n }).then(function () { m.close(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
  }

  // ---------- Banque d'heures ----------
  function openBank(host, activity, D, done) {
    var m = child(host, tr('Banque d’heures') + ' · ' + activity.name, done), B = D.bank, sign = 1;
    var total = el('p', 'capTotal'), sub = el('p', 'capLine capCenter', tr('Heures à récupérer')), list = el('div', 'capList capBankList');
    m.body.appendChild(total); m.body.appendChild(sub); m.body.appendChild(list);
    m.body.appendChild(el('p', 'cmpBlockTitle', tr('Ajouter')));
    var seg = el('div', 'cmpSeg'), when = el('input', 'capInput capDate'), dur = input('', tr('Durée'), 7), note = input('', tr('Note'), 60, 'text'), msg = el('p', 'msg'), sv = null;
    seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Sens'));
    function paintSeg() { seg.textContent = ''; [[1, tr('Entrée')], [-1, tr('Sortie')]].forEach(function (o) { var b = el('button', sign === o[0] ? 'on' : '', o[1]); b.type = 'button'; b.setAttribute('aria-pressed', sign === o[0] ? 'true' : 'false'); b.addEventListener('click', function () { sign = o[0]; paintSeg(); }); seg.appendChild(b); }); }
    when.type = 'date'; when.value = localIso(); when.min = '2000-01-01'; when.max = '2099-12-31'; when.setAttribute('aria-label', tr('Date'));
    dur.placeholder = tr('1,5 ou 1 h 30'); note.placeholder = tr('Facultatif'); note.classList.add('capRetName');
    var form = el('div', 'capList'); form.appendChild(row(tr('Date'), when)); form.appendChild(row(tr('Durée (heures)'), dur)); form.appendChild(row(tr('Note'), note));
    var segBox = el('div', 'capModeBox cmpSepRow'); segBox.appendChild(seg); form.appendChild(segBox);
    m.body.appendChild(form); m.body.appendChild(msg);
    function paint() {
      total.textContent = hm(B.balanceMinutes);
      list.textContent = '';
      B.entries.forEach(function (e) {
        var r = el('div', 'capRow cmpSepRow capBankRow'), left = el('span', 'capBankLeft');
        left.appendChild(el('b', null, dateText(e.date))); if (e.note) left.appendChild(el('span', 'capLight', e.note));
        r.appendChild(left); r.appendChild(el('b', 'capBankAmt', hm(e.minutes)));
        r.appendChild(TMT.ui.removeBtn(function () { C().call('DELETE', url(activity.id, '/banque/' + e.id)).then(function (d) { B = d.bank; paint(); }, function (er) { msg.textContent = er.message; }); }, tr('Retirer cette ligne')));
        list.appendChild(r);
      });
      list.classList.toggle('hidden', !B.entries.length);
    }
    function refresh() { var n = parseMin(dur.value); if (sv) sv.enable(!!when.value && n > 0 && n <= 100000); }
    dur.addEventListener('input', refresh); when.addEventListener('input', refresh);
    sv = saveBtn(m, tr('Ajouter')); paintSeg(); paint(); refresh();
    sv.btn.addEventListener('click', function () {
      var n = parseMin(dur.value); if (!(n > 0)) return;
      sv.enable(false); msg.textContent = '';
      C().call('POST', url(activity.id, '/banque'), { date: when.value, minutes: sign * n, note: note.value.trim() }).then(function (d) { B = d.bank; dur.value = ''; note.value = ''; paint(); refresh(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
  }

  // ---------- Fenêtre « Salarié · Activité » ----------
  function summary(D) {
    return {
      ret: D.retenues.length ? D.retenues.length + ' ' + tr(D.retenues.length > 1 ? 'retenues' : 'retenue') : tr('Aucune'),
      ot: D.overtime.thresholdHours != null ? tr('Après') + ' ' + numText(D.overtime.thresholdHours) + '\u00a0h · ×' + numText(D.overtime.multiplier) : tr('Aucune'),
      vac: D.vacationPct != null ? pctText(D.vacationPct) : tr('Aucun'),
      bank: hm(D.bank.balanceMinutes),
    };
  }
  function openWindow(activity, hostCard, onClose) {
    var m = child(hostCard, tr('Retenues et heures') + ' · ' + activity.name, onClose), box = el('div', 'capList');
    m.body.appendChild(box);
    function load() { return C().call('GET', url(activity.id, '/salarie')).then(paint, function (e) { box.textContent = ''; box.appendChild(el('p', 'msg', e.message)); }); }
    function paint(D) {
      var S = summary(D); box.textContent = '';
      [[tr('Retenues'), S.ret, openRetenues], [tr('Heures supplémentaires'), S.ot, openOvertime], [tr('Congés payés'), S.vac, openVacation], [tr('Banque d’heures'), S.bank, openBank]].forEach(function (x) {
        var r = el('button', 'capRow cmpSepRow capPaieRow'); r.type = 'button';
        r.appendChild(el('b', null, x[0])); r.appendChild(el('span', 'capPaieVal', x[1])); r.appendChild(TMT.ui.chev(false));
        r.addEventListener('click', function () { x[2](m.card, activity, D, load); });
        box.appendChild(r);
      });
    }
    load();
    return m;
  }

  // Ligne du pop-up de paramétrage (même gabarit que la ligne « Paie »). Renvoie { row, load, save } : rien à enregistrer avec l'activité, chaque fenêtre enregistre elle-même.
  function settingsRow(activity, hostCard) {
    var r = el('button', 'capRow cmpSepRow capPaieRow'); r.type = 'button';
    var val = el('span', 'capPaieVal');
    r.appendChild(el('b', null, tr('Retenues et heures'))); r.appendChild(val); r.appendChild(TMT.ui.chev(false));
    r.addEventListener('click', function () { openWindow(activity, hostCard, function () { refresh(); }); });
    function refresh() { return C().call('GET', url(activity.id, '/salarie')).then(function (D) { val.textContent = D.retenues.length ? D.retenues.length + ' ' + tr(D.retenues.length > 1 ? 'retenues' : 'retenue') : ''; }, function () { /* hors ligne : valeur vide */ }); }
    return { row: r, load: refresh, save: function () { return Promise.resolve(); } };
  }

  // Ligne grise de la fiche de l'activité (Avancé) : « Banque d'heures : +1 h 30 » seulement quand la banque contient quelque chose ; toucher l'ouvre.
  function bankLine(activity) {
    var b = el('button', 'capNote hidden', ''); b.type = 'button'; b.setAttribute('data-module', 'capitale');
    var shown = false, has = false;
    function paint() { b.classList.toggle('hidden', !(shown && has)); }
    function load() { return C().call('GET', url(activity.id, '/salarie')).then(function (D) { has = D.bank.entries.length > 0; b.textContent = tr('Banque d’heures') + ' : ' + hm(D.bank.balanceMinutes); paint(); }, function () { /* hors ligne : masquée */ }); }
    b.addEventListener('click', function () { C().call('GET', url(activity.id, '/salarie')).then(function (D) { openBank(null, activity, D, load); }, function () { /* hors ligne */ }); });
    load();
    return { node: b, setVisible: function (v) { shown = !!v; if (shown) load(); else paint(); } };
  }

  TMT.capitaleSalarie = { settingsRow: settingsRow, openWindow: openWindow, bankLine: bankLine };
})();
