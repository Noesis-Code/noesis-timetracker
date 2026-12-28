/* Comptabilité, lot 9 « Budget et prévisions » (23 déc. 2026) : page « Budget » du volet Comptabilité (js/compta.js l'appelle par TMT.comptaBudget.render). Quatre vues (sélecteur .cmpSeg) :
 * Budget (un montant par catégorie pour le mois, remplissable par la moyenne des 3 derniers mois ou par le mois précédent), Prévu / réel (écart en $ et en %, « au-dessus / sous le budget »),
 * Trésorerie (8 semaines) et Seuil de rentabilité. TOUT est calculé par le serveur à partir du journal et des factures (server/lib/compta-budget.js) ; seuls le budget et la marque fixe / variable
 * d'une charge se saisissent. Les prévisions sont des ESTIMATIONS et le disent. Composants communs : .cmpSeg, .comptaFiltersScroll, .cmpGlass, .cmpBtn, .comptaFigure, .toggleSwitch, .cmpSepRow.
 * Aucune couleur nouvelle (écarts en texte neutre, jamais rouge ni vert). Données financières : appels fetch directs, aucune copie hors ligne, rien en console (Loi 25). */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var VIEWS = [['budget', 'Budget'], ['reel', 'Prévu / réel'], ['treso', 'Trésorerie'], ['seuil', 'Seuil']];
  var B = { view: 'budget', act: null, month: null, token: 0, data: null, treso: null, seuil: null, edit: {}, msg: '' };

  var cmpSigned = function (money, c) { return (c > 0 ? '+' : '') + money(c); };
  // Ligne « prévu contre réel » (3 lignes : nom et écart en $, « Réel … · Prévu … », écart en % et sa position) : partagée par la vue Prévu / réel et par le bloc de la page Résultats.
  function reelRow(a, name, budget, actual, gap, extra) {
    var el = a.el, tr = a.tr, money = a.money, r = el('div', 'cbReel cmpSepRow'), top = el('div', 'cbReelTop');
    top.appendChild(el('b', null, name)); top.appendChild(el('span', 'comptaAmount', cmpSigned(money, gap))); r.appendChild(top);
    r.appendChild(el('span', 'comptaLineSub', tr('Réel') + ' ' + money(actual) + ' · ' + tr('Prévu') + ' ' + money(budget)));
    if (extra) r.appendChild(el('span', 'comptaLineSub', extra)); return r;
  }
  function gapText(tr, c) {
    var word = c.position === 'above' ? 'au-dessus du budget' : c.position === 'below' ? 'sous le budget' : 'dans le budget';
    return c.gapPct == null ? tr('sans budget') : (c.gapPct > 0 ? '+' : c.gapPct < 0 ? '−' : '') + Math.abs(c.gapPct) + '\u00a0% · ' + tr(word);
  }
  // Bloc « Prévu contre réel » sous l'état des résultats : charges budgétées de la plage affichée (GET /api/compta/budget-vs-actual, calculé par le serveur) ; rien s'il n'y a aucune charge budgétée.
  function renderReelBlock(box, a) {
    var act = a.act(), q = a.query();
    a.call('GET', '/api/compta/budget-vs-actual?activityId=' + encodeURIComponent(act) + q).then(function (d) {
      if (!box.isConnected || act !== a.act() || !d.categories.length) return;
      var el = a.el, tr = a.tr, wrap = el('div', 'cbReelBlock');
      wrap.appendChild(el('p', 'cmpBlockTitle cbTitle', tr('Prévu contre réel')));
      var card = el('div', 'comptaList cmpGlass');
      d.categories.forEach(function (c) { card.appendChild(reelRow(a, tr(c.name), c.budget, c.actual, c.gap, gapText(tr, c))); });
      var t = d.totals; card.appendChild(reelRow(a, tr('Charges'), t.budget, t.actual, t.gap, gapText(tr, { gapPct: t.gapPct, position: t.gap > 0 ? 'above' : t.gap < 0 ? 'below' : 'on' })));
      wrap.appendChild(card); wrap.appendChild(el('p', 'comptaDetailSub', tr('Estimation : écart = réel moins prévu, charges budgétées seulement.')));
      box.appendChild(wrap);
    }, function () { /* bloc facultatif : rien à afficher en cas d'erreur */ });
  }

  function render(box, a) {
    var el = a.el, tr = a.tr, money = a.money, RO = !!(a.ro && a.ro()); // RO : invité comptable (T07), lecture seule
    var act = a.act(), month = a.month();
    if (B.act !== act || B.month !== month) { B.act = act; B.month = month; B.data = null; B.treso = null; B.seuil = null; B.edit = {}; B.msg = ''; }
    var tok = ++B.token;
    function url(p, extra) { return '/api/compta/' + p + '?activityId=' + encodeURIComponent(act) + (extra || ''); }
    function mine() { return tok === B.token && box.isConnected; }
    function fail(e) { if (mine()) { box.textContent = ''; box.appendChild(seg()); box.appendChild(el('p', 'msg comptaMsg', e.message)); } }
    function load() {
      var need = B.view === 'treso' ? (B.treso ? null : ['treasury', 'treso', '']) : B.view === 'seuil' ? (B.seuil ? null : ['breakeven', 'seuil', '']) : (B.data ? null : ['budget', 'data', '&month=' + month]);
      if (!need) return paint();
      paint(true);
      a.call('GET', url(need[0], need[2])).then(function (d) { if (!mine()) return; B[need[1]] = d; paint(); }, fail);
    }
    function seg() {
      var wrap = el('div', 'comptaFiltersScroll'), s = el('div', 'cmpSeg'); s.setAttribute('role', 'group');
      VIEWS.forEach(function (v) {
        var x = el('button', B.view === v[0] ? 'on' : '', tr(v[1])); x.type = 'button'; x.setAttribute('aria-pressed', B.view === v[0] ? 'true' : 'false');
        x.addEventListener('click', function () { if (B.view !== v[0]) { B.view = v[0]; B.msg = ''; load(); } }); s.appendChild(x);
      });
      wrap.appendChild(s); return wrap;
    }
    function inputValue(c) { return c > 0 ? (c / 100).toFixed(2).replace('.', ',') : ''; }
    function signed(c) { return (c > 0 ? '+' : '') + money(c); }
    function note(t) { return el('p', 'comptaDetailSub', tr(t)); }
    function figure(label, value, sub) { var f = el('div', 'comptaFigure cmpGlass'); f.appendChild(el('span', null, tr(label))); f.appendChild(el('b', null, value)); if (sub) f.appendChild(el('small', null, sub)); return f; }
    function line(left, sub, right, rightSub) {
      var r = el('div', 'cbLine cmpSepRow'), l = el('span', 'comptaLineMain'); l.appendChild(el('b', null, left)); if (sub) l.appendChild(el('span', 'comptaLineSub', sub)); r.appendChild(l);
      var rr = el('span', 'cbRight'); rr.appendChild(el('span', 'comptaAmount', right)); if (rightSub) rr.appendChild(el('span', 'comptaLineSub', rightSub)); r.appendChild(rr); return r;
    }

    // ----- Budget : un montant par catégorie -----
    function viewBudget() {
      var d = B.data, card = el('div', 'comptaList cmpGlass'), inputs = {};
      box.appendChild(note('Montant prévu par catégorie pour le mois affiché.'));
      d.categories.forEach(function (c) {
        var row = el('label', 'cbRow cmpSepRow'), i = el('input'); i.type = 'text'; i.inputMode = 'decimal'; i.autocomplete = 'off'; i.placeholder = '0,00'; i.maxLength = 12;
        i.setAttribute('aria-label', tr(c.name) + ' (' + tr(c.kind === 'revenu' ? 'prévu' : 'budget') + ')');
        i.value = B.edit[c.account] != null ? B.edit[c.account] : inputValue(c.budget); i.disabled = RO;
        row.appendChild(el('span', null, tr(c.name))); row.appendChild(i); card.appendChild(row); inputs[c.account] = i;
        i.addEventListener('input', function () { B.edit[c.account] = i.value; sync(); });
      });
      box.appendChild(card);
      if (RO) return;
      var acts = el('div', 'cbActions');
      function fill(label, key, enabled) {
        var b = el('button', 'cmpBtn cmpBtnIdle', tr(label)); b.type = 'button'; b.disabled = !enabled;
        b.addEventListener('click', function () { d.categories.forEach(function (c) { var v = inputValue(c[key]); B.edit[c.account] = v; inputs[c.account].value = v; }); sync(); }); acts.appendChild(b);
      }
      fill('Moyenne 3 mois', 'avg3', d.avgMonths > 0); fill('Mois précédent', 'prevBudget', d.hasPrevBudget);
      box.appendChild(acts);
      var msg = el('p', 'msg comptaMsg', B.msg), save = el('button', 'cmpBtn', tr('Enregistrer')); save.type = 'button';
      function dirty() { return d.categories.some(function (c) { return B.edit[c.account] != null && B.edit[c.account].trim() !== inputValue(c.budget); }); }
      function sync() { save.disabled = !dirty(); }
      save.addEventListener('click', function () {
        var lines = [];
        for (var k = 0; k < d.categories.length; k++) {
          var c = d.categories[k], raw = (B.edit[c.account] != null ? B.edit[c.account] : inputValue(c.budget)).trim(), cents = raw === '' ? 0 : a.toCents(raw);
          if (cents == null || cents > 1000000000) { B.msg = tr('Montant invalide pour') + ' « ' + tr(c.name) + ' ».'; msg.textContent = B.msg; return; }
          lines.push({ account: c.account, cents: cents });
        }
        save.disabled = true;
        a.call('PUT', '/api/compta/budget', { activityId: act, month: month, lines: lines }).then(function (r) { B.data = r; B.edit = {}; B.msg = ''; if (mine()) paint(); }, function (e) { B.msg = e.message; msg.textContent = e.message; sync(); });
      });
      box.appendChild(msg); box.appendChild(save); sync();
    }

    // ----- Prévu / réel -----
    function viewReel() {
      var d = B.data;
      if (!d.hasBudget) { box.appendChild(el('p', 'comptaEmpty', tr('Aucun budget pour ce mois. Saisissez-le dans « Budget ».'))); return; }
      var card = el('div', 'comptaList cmpGlass');
      var reelLine = function (name, budget, actual, gap, extra) { return reelRow(a, name, budget, actual, gap, extra); };
      d.categories.filter(function (c) { return c.budget > 0 || c.actual !== 0; }).forEach(function (c) {
        card.appendChild(reelLine(tr(c.name), c.budget, c.actual, c.gap, gapText(tr, c)));
      });
      var t = d.totals; card.appendChild(reelLine(tr('Résultat'), t.resultBudget, t.resultActual, t.resultActual - t.resultBudget));
      box.appendChild(card);
      box.appendChild(note('Écart = réel moins prévu, calculé du journal.'));
    }

    // ----- Trésorerie prévue -----
    function viewTreso() {
      var d = B.treso;
      box.appendChild(note('Estimation : votre solde bancaire, plus les factures à recevoir, moins les factures à payer à leur échéance, moins les charges récurrentes détectées et le budget restant des mois à venir (estimation, sans ventes prévues).'));
      if (d.empty) { box.appendChild(el('p', 'comptaEmpty', tr('Aucune écriture pour l’instant : la prévision apparaît dès votre première saisie.'))); return; }
      var g = el('div', 'comptaFigures');
      g.appendChild(figure('Solde actuel', money(d.bank), tr('Banque')));
      g.appendChild(figure('Solde le plus bas', money(d.lowest.cents), tr('semaine du') + ' ' + a.shortDay(d.lowest.from)));
      box.appendChild(g);
      var card = el('div', 'comptaList cmpGlass');
      d.weeks.forEach(function (w) { card.appendChild(line(tr('Semaine du') + ' ' + a.shortDay(w.from), (w.inflow > 0 ? '+' + money(w.inflow) : money(0)) + ' · ' + (w.outflow > 0 ? '−' + money(w.outflow) : money(0)) + (w.budget > 0 ? ' · ' + tr('dont budget estimé') + ' ' + money(w.budget) : ''), money(w.balance))); });
      box.appendChild(card);
      if (d.overdue.count > 0) box.appendChild(note(d.overdue.count + ' ' + tr(d.overdue.count > 1 ? 'factures en retard comptées aujourd’hui' : 'facture en retard comptée aujourd’hui') + ' (' + money(d.overdue.cents) + ').'));
    }

    // ----- Seuil de rentabilité -----
    var REASONS = { no_data: 'Pas assez de données : il faut des ventes enregistrées au cours des 3 derniers mois complets.', no_fixed: 'Aucune charge fixe détectée : marquez une charge comme fixe ci-dessous.', bad_margin: 'Vos charges variables dépassent vos ventes : aucun seuil possible.' };
    function viewSeuil() {
      var d = B.seuil;
      box.appendChild(note('Estimation sur les 3 derniers mois complets : charges fixes divisées par le taux de marge.'));
      if (d.threshold == null) box.appendChild(el('p', 'comptaEmpty', tr(REASONS[d.reason] || REASONS.no_data)));
      else {
        var g = el('div', 'comptaFigures'), part = d.threshold > 0 ? Math.round(d.currentSales * 100 / d.threshold) : 0;
        g.appendChild(figure('Seuil mensuel', money(d.threshold), tr('marge') + ' ' + (d.marginBp / 100).toFixed(1).replace('.', ',') + '\u00a0%'));
        g.appendChild(figure('Ventes du mois', money(d.currentSales), part + '\u00a0% ' + tr('du seuil')));
        box.appendChild(g);
      }
      if (!d.charges.length) return;
      box.appendChild(el('p', 'cmpBlockTitle cbTitle', tr('Charges fixes ou variables')));
      var card = el('div', 'comptaList cmpGlass');
      d.charges.forEach(function (c) {
        var row = el('label', 'activityEditRow activityEditVis cbMark cmpSepRow'), left = el('span', 'comptaLineMain');
        left.appendChild(el('span', null, tr(c.name))); left.appendChild(el('span', 'comptaLineSub', money(c.avg) + ' ' + tr('par mois') + (c.mark ? '' : ' · ' + tr('automatique'))));
        row.appendChild(left);
        var sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!c.fixed; cb.disabled = RO; cb.setAttribute('role', 'switch'); cb.setAttribute('aria-label', tr('Fixe') + ' : ' + tr(c.name));
        sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack')); row.appendChild(sw);
        cb.addEventListener('change', function () {
          var kind = cb.checked === c.detected ? 'auto' : cb.checked ? 'fixe' : 'variable'; // retrouver l'état détecté = retour à la détection automatique
          a.call('PUT', '/api/compta/breakeven/mark', { activityId: act, account: c.account, kind: kind }).then(function (r) { B.seuil = r; if (mine()) paint(); }, function (e) { cb.checked = !cb.checked; B.msg = e.message; if (mine()) paint(); });
        });
        card.appendChild(row);
      });
      box.appendChild(card);
      box.appendChild(note('Interrupteur allumé = charge fixe. Une charge qui revient chaque mois est détectée comme fixe.'));
      if (B.msg) box.appendChild(el('p', 'msg comptaMsg', B.msg));
    }

    function paint(loading) {
      box.textContent = '';
      box.appendChild(seg());
      if (loading) { box.appendChild(el('p', 'msg comptaMsg', tr('Chargement…'))); return; }
      ({ budget: viewBudget, reel: viewReel, treso: viewTreso, seuil: viewSeuil })[B.view]();
    }
    load();
  }

  TMT.comptaBudget = { render: render, renderReelBlock: renderReelBlock };
})();
