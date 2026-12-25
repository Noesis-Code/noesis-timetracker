/* Module « Comptabilité » (entreprise), lot 1 (15 déc. 2026, Gaspard) : volet #tab-compta. Chaque ACTIVITÉ qui a allumé l'interrupteur « Comptabilité »
 * (fiche de l'activité, app.js : type « Projet » ; activities.comptaOn) a SA comptabilité : journal, mois verrouillés et chiffres séparés. Le volet n'existe dans la barre que si au moins
 * une activité l'a allumée (TMT.compta.hasAny, lu par modules.js tabOn) ; avec plusieurs, la puce d'en-tête permet de choisir l'activité, avec une seule rien n'est proposé.
 * Accès (15 déc. 2026, Gaspard) : AUCUN bouton dans la barre des volets ; une pilule (composant .tasksFilterRow de l'onglet Tâches, réduite à l'avatar + un bouton) en haut de l'onglet Objectifs
 * (pilule retirée le 23 déc. 2026 : plus aucun lien vers Objectifs dans l'écran).
 * Serveur : server/routes/compta.js (montants en cents, écritures jamais supprimées ni modifiées : l'annulation passe une écriture inverse). Fiche : docs/fonctionnalites/comptabilite.md.
 * Outils (17 déc. 2026, Gaspard) : pilule « Outils » posée à droite du « + » de la barre des volets (dans #tabbarSlot, mode « compta » de barre-volets.js) ; elle ouvre une carte : comparer avec la
 * période précédente (Jour, Sem., Période, Mois, Année : plage et ‹ › suivent ce choix, grille du serveur), saisie rapide, exports CSV / PDF / Journal (routes /api/compta/quick et /export).
 * Sous-pages (menu déroulant à droite de « Saisir », mécanisme du choix d'activité) : Accueil, Saisies, Journal, Résultats, Facturation (lot 7, js/compta-factures.js), Budget (lot 9, js/compta-budget.js). Composants communs : .cmpNav--sm (mois, R45/R46), TMT.ui.closeBtn, TMT.ui.confirm,
 * TMT.ui.addBtn, TMT.ui.dockEnregistrer (R50), .cmpSeg, .cmpBtn, .cmpBlockTitle, .cmpSepRow, .toggleSwitch. Données financières : appels fetch directs, aucune copie hors ligne, rien en console (Loi 25). */
(function () {
  'use strict';
  var root = document.getElementById('tab-compta');
  if (!root) return;
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var CAT = { '1200': 'Matières premières', '6400': 'Fournitures', '6100': 'Loyer', '6200': 'Énergie', '6300': 'Assurance' };
  var CATS = { ach: ['1200', '6400'], chg: ['6100', '6200', '6300'] };
  var VERS = [['salaire', 'Salaire'], ['dividende', 'Dividende'], ['avance', 'Remboursement d’avance'], ['retrait', 'Retrait ou prélèvement']]; // lot 8 : versements à soi (comptes : server/lib/capitale-versements.js)
  var TAXES = [['detaxe', 'Détaxé'], ['tps', 'TPS seulement'], ['tpstvq', 'TPS + TVQ'], ['exonere', 'Exonéré']];
  var PAGES = [['home', 'Accueil'], ['saisies', 'Saisies'], ['journal', 'Journal'], ['resultats', 'Résultats'], ['facturation', 'Facturation'], ['budget', 'Budget']];
  var FILTERS = [['all', 'Tout'], ['ach', 'Achats'], ['chg', 'Charges'], ['enc', 'Encaissements'], ['ver', 'Versements'], ['nodoc', 'Sans justificatif']];
  var ACC = { '1010': 'Banque', '1020': 'Caisse', '1030': 'Encaissements à rapprocher', '1200': 'Stocks de matières', '1300': 'TPS à recouvrer', '1310': 'TVQ à recouvrer', '2100': 'Fournisseurs', '2200': 'TPS à remettre', '2210': 'TVQ à remettre', '4000': 'Ventes', '5000': 'Coût des produits vendus', '5100': 'Pertes et invendus', '5200': 'Écarts de caisse', '6100': 'Loyer', '6200': 'Énergie', '6300': 'Assurance', '6400': 'Fournitures' };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayIso() { return isoOf(new Date()); }
  function addDays(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d); }
  function addMonths(m, n) { var y = +m.slice(0, 4), k = +m.slice(5, 7) - 1 + n; y += Math.floor(k / 12); k = ((k % 12) + 12) % 12; return y + '-' + pad(k + 1); }
  function monthLabel(m) { var s = MONTHS_SHORT[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); return s.charAt(0).toUpperCase() + s.slice(1); } // « Déc. 2026 » comme la puce de la maquette
  function dayLabel(iso) { var d = new Date(iso + 'T12:00:00'); var s = tr(DAYS[d.getDay()]) + ' ' + (d.getDate() === 1 ? '1er' : d.getDate()) + ' ' + tr(MONTHS_SHORT[d.getMonth()]); return s.charAt(0).toUpperCase() + s.slice(1); }
  // Montants : cents entiers -> « 1 234,56 $ » (format fr-CA, un seul partout).
  function money(c) { var neg = c < 0, v = Math.abs(c) / 100; var s = v.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $'; return neg ? '−' + s : s; }
  function toCents(str) { var s = String(str || '').replace(/\s/g, '').replace(',', '.'); if (!/^\d+(\.\d{0,2})?$/.test(s)) return null; return Math.round(parseFloat(s) * 100); }
  // Taxes (miroir du serveur, qui fait foi) : TPS 5 %, TVQ 9,975 %, arrondi au cent.
  function taxes(ht, mode) {
    var tps = mode === 'tps' || mode === 'tpstvq' ? Math.floor((ht * 5 * 2 + 100) / 200) : 0, tvq = mode === 'tpstvq' ? Math.floor((ht * 9975 * 2 + 100000) / 200000) : 0;
    return { tps: tps, tvq: tvq, total: ht + tps + tvq };
  }

  // ---------- appels serveur (directs, sans copie hors ligne) ----------
  function call(method, url, body) {
    return fetch(url, { method: method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(tr(d.error || 'Erreur.')); e.code = d.code; throw e; } return d; }); },
        function () { throw new Error(tr('Connexion impossible. Réessayez.')); });
  }

  // ---------- activités qui ont la Comptabilité allumée ----------
  // 22 déc. 2026 : la Comptabilité est un volet à part, une seule page (Accueil, Saisies, Journal, Résultats) ; Revenu, Comptes et actifs, Partage vivent dans le volet Capital (js/capital.js, #tab-capital).
  var pagesHost = el('div', 'comptaPages'), pMain = el('div', 'comptaPanel');
  pagesHost.appendChild(pMain); root.appendChild(pagesHost);
  var S = { rj: { act: null, date: null, data: null, n: 0 }, act: null, gran: null, cmp: false, ref: todayIso(), range: null, page: 'home', filter: 'all', journal: null, summary: null, results: null, loading: false, error: '' };
  var lastKey = '';
  function acts() { return ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a && a.comptaOn === true; }); }
  function hasAny() { return acts().length > 0; }
  function syncActs() {
    var list = acts(), key = list.map(function (a) { return a.id; }).join(',');
    if (!list.some(function (a) { return a.id === S.act; })) S.act = list.length ? list[0].id : null;
    if (key === lastKey) return; lastKey = key;
    try { document.dispatchEvent(new CustomEvent('tmt:modules')); } catch (e) { /* vieux navigateur */ } // la barre des volets relit tabOn('compta')
    if (!list.length && !root.classList.contains('hidden') && typeof TMT.switchTab === 'function') TMT.switchTab(TMT.navBar ? TMT.navBar.firstTab() : 'chrono');
    else if (!root.classList.contains('hidden')) load();
  }
  document.addEventListener('tmt:activites', syncActs);
  syncActs();

  // ---------- chargement ----------
  var seq = 0;
  var GRANS = [['day', 'Jour'], ['week', 'Sem.'], ['period', 'Période'], ['month', 'Mois'], ['year', 'Année']];
  function curGran() { return S.gran || 'month'; } // le mois reste le défaut ; la plage (de X à Y) est calculée par le serveur (grille commune)
  function qs(cmp) { return '?activityId=' + encodeURIComponent(S.act) + '&gran=' + curGran() + '&ref=' + S.ref + (cmp && S.cmp ? '&compare=1' : ''); }
  function rangeLabel(r) {
    var g = curGran();
    if (g === 'month') return monthLabel(r.from.slice(0, 7));
    if (g === 'year') return r.from.slice(0, 4);
    if (g === 'day') return shortDay(r.from) + ' ' + r.from.slice(0, 4);
    return (g === 'period' ? 'P' + r.n + ' · ' : '') + shortDay(r.from) + ' – ' + shortDay(r.to);
  }
  function step(n) { // plage voisine : le jour avant le début, ou le jour après la fin
    if (S.loading) return;
    S.ref = S.range ? (n < 0 ? addDays(S.range.from, -1) : addDays(S.range.to, 1)) : addMonths(S.ref.slice(0, 7), n) + '-01';
    load();
  }
  function load() {
    if (S.act == null) { build(); return Promise.resolve(); }
    var n = ++seq; S.loading = true; S.error = '';
    return Promise.all([call('GET', '/api/compta/summary' + qs(true)), call('GET', '/api/compta/journal' + qs()), call('GET', '/api/compta/results' + qs())]).then(function (r) {
      if (n !== seq) return; S.summary = r[0]; S.journal = r[1]; S.results = r[2]; S.range = r[0].range; S.loading = false; build(); paintTools();
    }, function (e) { if (n !== seq) return; S.loading = false; S.error = e.message; build(); });
  }

  // ---------- écran ----------
  function build() {
    pMain.textContent = '';
    if (S.act == null) return;
    var list = acts(), cur = list.filter(function (a) { return a.id === S.act; })[0];
    // En-tête : puce « mois · activité » avec ‹ › (composant .cmpNav--sm, R45) ; le choix d'activité n'existe que s'il y en a plusieurs.
    var head = el('header', 'comptaHead');
    var nav = el('div', 'cmpNav cmpNav--sm comptaNav');
    var prev = el('button', 'cmpNavArrow', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', tr(curGran() === 'month' ? 'Mois précédent' : 'Période précédente'));
    var next = el('button', 'cmpNavArrow', '›'); next.type = 'button'; next.setAttribute('aria-label', tr(curGran() === 'month' ? 'Mois suivant' : 'Période suivante'));
    var lab = el('span', 'cmpNavLabel'); lab.appendChild(document.createTextNode(S.range ? rangeLabel(S.range) : monthLabel(S.ref.slice(0, 7))));
    nav.appendChild(prev); nav.appendChild(lab); nav.appendChild(next);
    prev.addEventListener('click', function () { step(-1); }); next.addEventListener('click', function () { step(1); });
    // R46 : le balayage du libellé actionne la flèche (mécanisme commun de .cmpNav, composants.js)
    head.appendChild(nav);
    if (list.length > 1) head.appendChild(scopeChip(list, cur));
    else lab.appendChild(document.createTextNode(' · ' + (cur ? cur.name : '')));
    pMain.appendChild(head);
    // Rangée unique : « Saisir » à gauche (accès rapide à la saisie, sur toutes les sous-pages), menu déroulant des sous-pages à droite (même mécanisme que le choix d'activité).
    var bar = el('div', 'comptaBar');
    bar.appendChild(TMT.ui.addBtn(tr('Saisir'), function () { openForm(); }));
    bar.appendChild(pageMenu());
    pMain.appendChild(bar);
    if (S.error) { pMain.appendChild(el('p', 'msg comptaMsg', S.error)); return; }
    if (!S.journal) { pMain.appendChild(el('p', 'msg comptaMsg', tr(S.loading ? 'Chargement…' : ''))); return; }
    var page = el('div', 'comptaPage');
    ({ home: pageHome, saisies: pageSaisies, journal: pageJournal, resultats: pageResultats, facturation: pageFacturation, budget: pageBudget })[S.page](page);
    pMain.appendChild(page);
  }

  // Menu des sous-pages (remplace la rangée d'onglets) : même bouton et même panneau que le choix d'activité (.tasksFilterBtn / .tasksFilterPanel / .tasksChoice).
  var pageOpen = false;
  function pageMenu() {
    var box = el('div', 'tasksFilter comptaPageMenu'), curP = PAGES.filter(function (p) { return p[0] === S.page; })[0] || PAGES[0];
    var b = el('button', 'caSubProjectBtn tasksFilterBtn on'); b.type = 'button'; b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', pageOpen ? 'true' : 'false');
    b.appendChild(el('span', null, tr(curP[1]))); b.setAttribute('aria-label', tr('Sous-page') + ' : ' + tr(curP[1]));
    b.addEventListener('click', function (e) { e.stopPropagation(); pageOpen = !pageOpen; build(); var nb = pMain.querySelector('.comptaPageMenu .tasksFilterBtn'); if (nb) nb.focus(); });
    box.appendChild(b);
    if (pageOpen) {
      var panel = el('div', 'tasksFilterPanel cmpGlass comptaPagePanel'); panel.setAttribute('role', 'menu');
      PAGES.forEach(function (p) {
        var r = el('button', 'tasksChoice' + (p[0] === S.page ? ' on' : ''), tr(p[1])); r.type = 'button'; r.setAttribute('role', 'menuitemradio'); r.setAttribute('aria-checked', p[0] === S.page ? 'true' : 'false');
        r.addEventListener('click', function (e) { e.stopPropagation(); pageOpen = false; S.page = p[0]; build(); });
        panel.appendChild(r);
      });
      box.appendChild(panel);
    }
    return box;
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pageOpen) { pageOpen = false; if (!root.classList.contains('hidden')) build(); } });

  // Choix de l'activité (plusieurs activités allumées) : même bouton et même panneau que le filtre de Tâches (classes communes .tasksFilterBtn / .tasksFilterPanel / .tasksChoice).
  var scopeOpen = false;
  function scopeChip(list, cur) {
    var box = el('div', 'tasksFilter comptaScope');
    var b = el('button', 'caSubProjectBtn tasksFilterBtn on'); b.type = 'button'; b.setAttribute('aria-expanded', scopeOpen ? 'true' : 'false');
    b.appendChild(el('span', null, cur ? cur.name : '')); b.setAttribute('aria-label', tr('Activité') + ' : ' + (cur ? cur.name : ''));
    b.addEventListener('click', function (e) { e.stopPropagation(); scopeOpen = !scopeOpen; build(); });
    box.appendChild(b);
    if (scopeOpen) {
      var panel = el('div', 'tasksFilterPanel cmpGlass comptaScopePanel');
      list.forEach(function (a) {
        var r = el('button', 'tasksChoice' + (a.id === S.act ? ' on' : ''), a.name); r.type = 'button';
        var d = el('span', 'tasksDot'); if (a.color) d.style.background = a.color; r.insertBefore(d, r.firstChild);
        r.addEventListener('click', function (e) { e.stopPropagation(); scopeOpen = false; S.act = a.id; S.journal = null; load(); build(); });
        panel.appendChild(r);
      });
      box.appendChild(panel);
    }
    return box;
  }
  document.addEventListener('click', function (e) {
    var inScope = e.target.closest && e.target.closest('.comptaScope'), inPage = e.target.closest && e.target.closest('.comptaPageMenu');
    if ((scopeOpen && !inScope) || (pageOpen && !inPage)) { scopeOpen = false; pageOpen = false; if (!root.classList.contains('hidden')) build(); }
  });

  // ----- Rapport du jour (24 déc. 2026, demande de Gaspard) : ventes et factures d'UNE journée, calculées par le serveur (GET /api/compta/rapport-jour) ; ‹ › jour par jour, jamais après aujourd'hui -----
  function rapportJour() {
    var wrap = el('section', 'comptaDay'), rj = S.rj;
    if (rj.act !== S.act || !rj.date) { rj.act = S.act; rj.date = todayIso(); rj.data = null; }
    function label(d) { var t = todayIso(); return d === t ? tr('Aujourd’hui') : d === addDays(t, -1) ? tr('Hier') : shortDay(d) + ' ' + d.slice(0, 4); }
    function go(n) { var d = addDays(rj.date, n); if (d > todayIso()) return; rj.date = d; rj.data = null; paint(); fetchDay(); }
    function open(id) { if (TMT.comptaFactures) TMT.comptaFactures.render(el('div'), { act: function () { return S.act; }, el: el, tr: tr, money: money, toCents: toCents, taxes: taxes, call: call, modal: modal, todayIso: todayIso, addDays: addDays, shortDay: shortDay, dayLabel: dayLabel, reload: load }, { openId: id }); }
    function paint() {
      wrap.textContent = '';
      var nav = el('div', 'cmpNav cmpNav--sm'), prev = el('button', 'cmpNavArrow', '‹'), next = el('button', 'cmpNavArrow', '›');
      prev.type = next.type = 'button'; prev.setAttribute('aria-label', tr('Jour précédent')); next.setAttribute('aria-label', tr('Jour suivant'));
      next.disabled = rj.date >= todayIso(); prev.addEventListener('click', function () { go(-1); }); next.addEventListener('click', function () { go(1); });
      nav.appendChild(prev); nav.appendChild(el('span', 'cmpNavLabel', label(rj.date))); nav.appendChild(next);
      wrap.appendChild(el('p', 'cmpBlockTitle', tr('Ventes et factures'))); wrap.appendChild(nav);
      var d = rj.data; if (!d) return;
      var card = el('div', 'comptaList cmpGlass');
      function head(title, g) { var r = el('div', 'comptaRow cmpSepRow'); r.appendChild(el('span', null, tr(title))); r.appendChild(el('b', null, g.count + ' · ' + money(g.total))); card.appendChild(r); }
      function items(g) {
        g.items.forEach(function (i) {
          var r = el('button', 'comptaLine cmpSepRow'); r.type = 'button'; var left = el('span', 'comptaLineMain'); left.appendChild(el('b', null, i.number + ' · ' + i.clientName));
          r.appendChild(left); r.appendChild(el('span', 'comptaAmount', money(i.total))); r.addEventListener('click', function () { open(i.id); }); card.appendChild(r);
        });
      }
      head('Factures émises', d.issued); items(d.issued); head('Paiements reçus', d.payments); items(d.payments);
      [['À recevoir', d.receivable], ['dont en retard', d.overdue]].forEach(function (x) { var r = el('div', 'comptaRow cmpSepRow'); r.appendChild(el('span', null, tr(x[0]))); r.appendChild(el('b', null, money(x[1]))); card.appendChild(r); });
      wrap.appendChild(card);
    }
    function fetchDay() {
      var n = ++rj.n, day = rj.date, act = S.act;
      call('GET', '/api/compta/rapport-jour?activityId=' + encodeURIComponent(act) + '&date=' + day).then(function (r) {
        if (n !== rj.n || act !== S.act || !wrap.isConnected) return; rj.data = r; paint();
      }, function () { /* silencieux : le bloc reste sans chiffres, la page garde ses messages */ });
    }
    paint(); fetchDay();
    return wrap;
  }

  // ----- Accueil : 4 chiffres + Vue d'ensemble -----
  function pageHome(box) {
    box.appendChild(rapportJour());
    var s = S.summary, grid = el('div', 'comptaFigures');
    // Ventes et Résultat attendent le Bilan de fin de journée (à venir) : tant que les ventes sont à 0, le résultat n'est pas affiché (un résultat négatif serait trompeur).
    var noSales = !s.sales, later = tr('alimentées par le Bilan de fin de journée (à venir)');
    var pv = s.prev; // comparaison (Outils) : « préc. X $ · +Y % » sous le montant, écart avec la plage précédente de même nature
    function vs(now, before, abs) { // abs : montant affiché sans signe (taxes) ; l'écart se lit alors sur les valeurs absolues tant que le sens (à recouvrer / à remettre) ne change pas
      if (!pv) return null;
      if (abs && (now < 0) === (before < 0)) { now = Math.abs(now); before = Math.abs(before); }
      var small = el('small'), pct = before ? Math.round((now - before) / Math.abs(before) * 100) : null;
      small.appendChild(document.createTextNode(tr('préc.') + ' ' + money(before)));
      if (pct != null) small.appendChild(el('span', 'comptaDelta', (pct > 0 ? '+' : pct < 0 ? '−' : '') + Math.abs(pct) + '\u00a0%')); // sur sa ligne : « préc. 2 100,00 $ » ne se coupe jamais
      return small;
    }
    [['Ventes', money(s.sales), noSales ? later : '', vs(s.sales, pv && pv.sales)], ['Charges', money(s.expenses), tr('Achats de fournitures et charges'), vs(s.expenses, pv && pv.expenses)],
      ['Résultat', noSales ? '—' : money(s.result), noSales ? tr('après les ventes du Bilan (à venir)') : '', noSales ? null : vs(s.result, pv && pv.result)],
      [s.taxesDue < 0 ? 'Taxes à recouvrer' : 'Taxes à remettre', money(Math.abs(s.taxesDue)), tr('TPS + TVQ, net'), vs(s.taxesDue, pv && pv.taxesDue, true)]].forEach(function (f) {
      var c = el('div', 'comptaFigure cmpGlass'); c.appendChild(el('span', null, tr(f[0]))); c.appendChild(el('b', null, f[1])); if (f[3]) c.appendChild(f[3]); else if (f[2]) c.appendChild(el('small', null, f[2])); grid.appendChild(c);
    });
    box.appendChild(grid);
    box.appendChild(el('p', 'cmpBlockTitle', tr('Vue d’ensemble')));
    var ov = el('div', 'comptaOverview cmpGlass');
    [[curGran() === 'month' ? 'Saisies du mois' : 'Saisies', String(s.entries)]].concat(curGran() === 'month' ? [['Mois', tr(s.lock ? 'Verrouillé' : 'Ouvert')]] : []).forEach(function (r) {
      var row = el('div', 'comptaRow cmpSepRow'); row.appendChild(el('span', null, tr(r[0]))); row.appendChild(el('b', null, r[1])); ov.appendChild(row);
    });
    box.appendChild(ov);
    // Verrouillage : seulement pour un mois terminé (ou déjà verrouillé) ; l'historique est inscrit côté serveur.
    if (curGran() === 'month' && (s.month < todayIso().slice(0, 7) || s.lock)) {
      var row = el('label', 'activityEditRow activityEditVis comptaLockRow'); row.appendChild(el('span', null, tr('Mois verrouillé')));
      var sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!s.lock; cb.setAttribute('role', 'switch'); sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack')); row.appendChild(sw);
      cb.addEventListener('change', function () {
        var want = cb.checked;
        var go = function () { call('PUT', '/api/compta/months/' + s.month + '/lock', { activityId: S.act, locked: want }).then(load, function (e) { cb.checked = !want; S.error = ''; box.appendChild(el('p', 'msg comptaMsg', e.message)); }); };
        if (!want) { TMT.ui.confirm(tr('Déverrouiller ce mois ? Des écritures pourront de nouveau y être ajoutées.'), { ok: tr('Déverrouiller') }).then(function (ok) { if (ok) go(); else cb.checked = true; }); } else go();
      });
      box.appendChild(row);
    }
  }

  // ----- Saisies -----
  function shortDay(iso) { var d = new Date(iso + 'T12:00:00'); return (d.getDate() === 1 ? '1' : d.getDate()) + ' ' + tr(MONTHS_SHORT[d.getMonth()]); }
  function badges(e) { // mots de la maquette : « à payer », « payée le 1 déc. », « facture jointe », « sans facture »
    var b = [], inv = e.type === 'ach' || e.type === 'chg';
    if (e.cancelled) b.push(tr('annulée')); else if (e.source === 'annulation') b.push(tr('annulation'));
    else if (inv) b.push(e.paid ? tr('payée le') + ' ' + shortDay(e.paidOn) : tr('à payer'));
    if (!e.cancelled && e.source === 'saisie' && inv) { b.push(tr(e.receipt ? 'facture jointe' : 'sans facture')); if (e.taxNoMissing) b.push(tr('n° de taxe absent')); }
    return b;
  }
  function visible(e) {
    if (e.type === 'pay' || e.source === 'annulation') return false; // paiements et annulations se lisent dans le Journal et dans le détail de la saisie
    return S.filter === 'all' || S.filter === e.type || (S.filter === 'nodoc' && (e.type === 'ach' || e.type === 'chg') && !e.receipt && !e.cancelled);
  }
  function pageSaisies(box) {
    var vis = S.journal.entries.filter(visible), tot = vis.filter(function (e) { return !e.cancelled; }).reduce(function (a, e) { return a + e.total; }, 0);
    box.appendChild(el('p', 'comptaDetailSub', vis.length + ' ' + tr(vis.length > 1 ? 'saisies' : 'saisie') + ' · ' + money(tot)));
    var seg = el('div', 'cmpSeg comptaFilters'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Filtre'));
    FILTERS.forEach(function (f) {
      var b = el('button', S.filter === f[0] ? 'on' : '', tr(f[1])); b.type = 'button'; b.setAttribute('aria-pressed', S.filter === f[0] ? 'true' : 'false');
      b.addEventListener('click', function () { S.filter = f[0]; build(); }); seg.appendChild(b);
    });
    var sc = el('div', 'comptaFiltersScroll'); sc.appendChild(seg); box.appendChild(sc); requestAnimationFrame(function () { var on = sc.querySelector('.on'); if (on) sc.scrollLeft = on.offsetLeft - (sc.clientWidth - on.offsetWidth) / 2; }); // le filtre actif reste visible
    var rows = S.journal.entries.filter(visible);
    if (!rows.length) { box.appendChild(el('p', 'comptaEmpty', tr(curGran() === 'month' ? 'Aucune saisie ce mois-ci.' : 'Aucune saisie sur cette période.'))); return; }
    var byDay = {}; rows.forEach(function (e) { (byDay[e.date] = byDay[e.date] || []).push(e); });
    Object.keys(byDay).sort().reverse().forEach(function (d) {
      var grp = el('section', 'comptaDay'); grp.appendChild(el('p', 'cmpBlockTitle', dayLabel(d)));
      var card = el('div', 'comptaList cmpGlass');
      byDay[d].forEach(function (e) {
        var r = el('button', 'comptaLine cmpSepRow' + (e.cancelled ? ' cancelled' : '')); r.type = 'button';
        var left = el('span', 'comptaLineMain'); left.appendChild(el('b', null, e.label));
        left.appendChild(el('span', 'comptaLineSub', [e.type === 'enc' ? tr('Encaissement') : e.type === 'vte' ? tr('Vente') : e.type === 'ver' ? tr('Versement à soi') : tr(CAT[e.category] || '')].concat(badges(e)).filter(Boolean).join(' · ')));
        r.appendChild(left); r.appendChild(el('span', 'comptaAmount', money(e.total)));
        r.addEventListener('click', function () { openDetail(e); }); card.appendChild(r);
      });
      grp.appendChild(card); box.appendChild(grp);
    });
  }

  // ----- Journal : par jour, débit / crédit -----
  function pageJournal(box) {
    var es = S.journal.entries;
    if (!es.length) { box.appendChild(el('p', 'comptaEmpty', tr(curGran() === 'month' ? 'Aucune écriture ce mois-ci.' : 'Aucune écriture sur cette période.'))); return; }
    var byDay = {}; es.forEach(function (e) { (byDay[e.date] = byDay[e.date] || []).push(e); });
    Object.keys(byDay).sort().forEach(function (d) {
      var grp = el('section', 'comptaDay'); grp.appendChild(el('p', 'cmpBlockTitle', dayLabel(d)));
      byDay[d].forEach(function (e) { var c = el('div', 'comptaEntry cmpGlass'); c.appendChild(el('p', 'comptaEntryTitle', e.label)); c.appendChild(linesTable(e)); grp.appendChild(c); });
      box.appendChild(grp);
    });
  }
  function linesTable(e) {
    var t = el('div', 'comptaLines');
    var h = el('div', 'comptaLn comptaLnHead'); h.appendChild(el('span', null, tr('Compte'))); h.appendChild(el('span', null, tr('Débit'))); h.appendChild(el('span', null, tr('Crédit'))); t.appendChild(h);
    e.lines.forEach(function (l) {
      var r = el('div', 'comptaLn'); r.appendChild(el('span', null, l.account + ' ' + tr(ACC[l.account] || l.name)));
      r.appendChild(el('span', 'comptaNum', l.debit ? money(l.debit) : '')); r.appendChild(el('span', 'comptaNum', l.credit ? money(l.credit) : '')); t.appendChild(r);
    });
    return t;
  }

  // ----- État des résultats -----
  function pageResultats(box) {
    var r = S.results, card = el('div', 'comptaStatement cmpGlass');
    function line(label, amount, strong) { var row = el('div', 'comptaRow cmpSepRow' + (strong ? ' strong' : '')); row.appendChild(el('span', null, label)); row.appendChild(el('b', 'comptaNum', money(amount))); card.appendChild(row); }
    function sec(title, items) { if (!items.length) return; card.appendChild(el('p', 'comptaSecTitle', tr(title))); items.forEach(function (l) { line(tr(ACC[l.account] || l.name), l.amount); }); }
    sec('Produits', r.revenue); line(tr('Ventes'), r.sales, true);
    sec('Coût des produits vendus', r.cogs); line(tr('Marge brute'), r.grossMargin, true);
    sec('Charges d’exploitation', r.opex); line(tr('Charges'), r.charges, true);
    line(tr('Résultat'), r.result, true);
    box.appendChild(card);
    if (!r.sales) box.appendChild(el('p', 'comptaDetailSub', tr('Les ventes sont alimentées par le Bilan de fin de journée (à venir).')));
    // Prévu contre réel (24 déc. 2026) : sous les chiffres, charges budgétées de la plage ; le bloc n'apparaît que s'il y en a (rien d'ajouté sinon).
    if (TMT.comptaBudget && TMT.comptaBudget.renderReelBlock) TMT.comptaBudget.renderReelBlock(box, { act: function () { return S.act; }, query: function () { return qs().replace(/^\?activityId=[^&]*/, ''); }, el: el, tr: tr, money: money, call: call });
  }

  // ----- Facturation (lot 7, 23 déc. 2026) : clients, factures, soumissions ; la page vit dans js/compta-factures.js, qui reçoit les outils communs de cet écran -----
  function pageFacturation(box) {
    if (!TMT.comptaFactures) return;
    TMT.comptaFactures.render(box, { act: function () { return S.act; }, el: el, tr: tr, money: money, toCents: toCents, taxes: taxes, call: call, modal: modal, todayIso: todayIso, addDays: addDays, shortDay: shortDay, dayLabel: dayLabel, reload: load, openDetail: openDetail, openForm: openForm });
  }

  // ----- Budget et prévisions (lot 9, 23 déc. 2026) : budget par catégorie, prévu / réel, trésorerie prévue, seuil de rentabilité ; la page vit dans js/compta-budget.js (mois = celui de la plage affichée) -----
  function pageBudget(box) {
    if (!TMT.comptaBudget) return;
    TMT.comptaBudget.render(box, { act: function () { return S.act; }, month: function () { return S.ref.slice(0, 7); }, el: el, tr: tr, money: money, toCents: toCents, call: call, shortDay: shortDay });
  }

  // ----- Détail d'une saisie : écriture D/C, paiement, annulation -----
  function modal(title) {
    var veil = el('div', 'cmpConfirmVeil comptaVeil'), card = el('div', 'cmpConfirmCard cmpGlass comptaCard'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    var head = el('div', 'comptaCardHead'); head.appendChild(el('p', 'cmpBlockTitle', title));
    var x = TMT.ui.closeBtn(function () { veil.remove(); }, tr('Fermer')); head.appendChild(x); card.appendChild(head);
    var body = el('div', 'comptaCardBody'); card.appendChild(body); veil.appendChild(card);
    veil.addEventListener('click', function (e) { if (e.target === veil) veil.remove(); });
    document.body.appendChild(veil);
    return { veil: veil, card: card, body: body, close: function () { veil.remove(); } };
  }
  // ----- Facture importée (UN bouton « Importer » : le sélecteur natif du téléphone propose lui-même photo, photothèque ou fichier ; aucun menu dessiné ici, aucun attribut capture) -----
  var MAX_RECEIPT = 5 * 1024 * 1024, RECEIPT_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
  var EXT_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' };
  function mimeOf(f) { var t = (f.type || '').toLowerCase(); if (t) return t; var x = /\.([a-z0-9]+)$/i.exec(f.name || ''); return x ? EXT_MIME[x[1].toLowerCase()] || '' : ''; }
  function sizeLabel(n) { return n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(n / 1024)) + ' Ko'; }
  function readUrl(blob) { return new Promise(function (ok, ko) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = function () { ko(new Error(tr('Fichier illisible.'))); }; r.readAsDataURL(blob); }); }
  // Photo : côté long 1600 px, JPEG 0,85 (reste très en dessous de 5 Mo, facture toujours lisible). Petite image ou décodage impossible (HEIC hors Safari) : envoyée telle quelle.
  function shrink(f) {
    return new Promise(function (ok) {
      var url = URL.createObjectURL(f), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, 1600 / Math.max(w, h));
        if (k === 1 && f.size <= 1572864) return ok(null);
        var cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob(function (b) { ok(b); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); ok(null); };
      img.src = url;
    });
  }
  function prepareFile(f) {
    var mime = mimeOf(f);
    if (RECEIPT_MIME.indexOf(mime) < 0) return Promise.reject(new Error(tr('Ce type de fichier n’est pas accepté : choisissez une photo ou un PDF.')));
    return (/^image\/(jpeg|png|webp)$/.test(mime) ? shrink(f) : Promise.resolve(null)).then(function (b) {
      var out = b ? 'image/jpeg' : mime, name = b ? (f.name || 'facture').replace(/\.[^.]*$/, '') + '.jpg' : (f.name || 'facture'), blob = new Blob([b || f], { type: out });
      if (blob.size > MAX_RECEIPT) throw new Error(tr('Ce fichier est trop lourd (5 Mo au plus).'));
      return readUrl(blob).then(function (u) { return { dataUrl: u, fileName: name, mimeType: out, size: blob.size, preview: out.indexOf('image/') === 0 ? URL.createObjectURL(blob) : '' }; });
    });
  }
  function importBtn(label, onFile) { // composant commun .cmpBtn (variante neutre) + un <input type=file> sans capture
    var btn = el('button', 'cmpBtn cmpBtnIdle comptaImportBtn'); btn.type = 'button';
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M6 4h12M12 20V8M7 13l5-5 5 5'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path); btn.appendChild(svg); btn.appendChild(el('span', null, tr(label)));
    var inp = el('input'); inp.type = 'file'; inp.accept = 'image/*,application/pdf'; inp.hidden = true; inp.setAttribute('aria-hidden', 'true'); inp.tabIndex = -1;
    btn.addEventListener('click', function () { inp.click(); });
    inp.addEventListener('change', function () { var f = inp.files && inp.files[0]; inp.value = ''; if (f) onFile(f, btn); });
    var w = el('div', 'comptaImport'); w.appendChild(btn); w.appendChild(inp); return w;
  }
  function fileRow(o) { // o : { name, sub, mime, src, href?, aside }
    var r = el(o.href ? 'a' : 'div', 'comptaFile');
    if (o.href) { r.href = o.href; r.target = '_blank'; r.rel = 'noopener'; }
    var th = el('span', 'comptaFileThumb', tr(o.mime === 'application/pdf' ? 'PDF' : 'PHOTO'));
    if (o.src && o.mime.indexOf('image/') === 0) { var im = new Image(); im.alt = ''; im.onload = function () { th.textContent = ''; th.appendChild(im); }; im.src = o.src; }
    var info = el('span', 'comptaFileInfo'); info.appendChild(el('b', null, o.name)); info.appendChild(el('span', 'comptaDetailSub', o.sub));
    r.appendChild(th); r.appendChild(info); r.appendChild(o.aside); return r;
  }
  function receiptUrl(id) { return '/api/compta/entries/' + id + '/receipt?activityId=' + S.act; }

  function openDetail(e, note) {
    var m = modal(e.label); m.body.appendChild(el('p', 'comptaDetailSub', dayLabel(e.date) + ' · ' + money(e.total)));
    if (e.cancelled) m.body.appendChild(el('p', 'comptaWarn', tr('Annulée le') + ' ' + shortDay(e.rev.date) + ' ' + tr('au moyen d’une écriture inverse. L’écriture d’origine reste au journal.')));
    m.body.appendChild(linesTable(e));
    var repartit = e.type === 'ver' && e.versement && e.versement.status === 'confirmed'; // déjà réparti dans le Patrimoine : l'annulation est refusée par le serveur
    if (e.type === 'ver' && e.versement) { var vf = el('div', 'comptaFacts'), vr = el('div', 'comptaRow'); vr.appendChild(el('span', 'comptaDetailSub', tr('Revenu dans Capital'))); vr.appendChild(el('b', null, tr(repartit ? 'Réparti' : e.versement.status === 'cancelled' ? 'Annulé' : 'Provisoire'))); vf.appendChild(vr); m.body.appendChild(vf); }
    if (e.type === 'ach' || e.type === 'chg') {
      var inv = el('div', 'comptaFacts');
      [['Paiement', e.paid ? tr('Payée le') + ' ' + shortDay(e.paidOn) : tr('À payer')]].concat(e.type === 'ach' && e.dueDate ? [['Échéance', shortDay(e.dueDate) + ' ' + e.dueDate.slice(0, 4)]] : []).concat(e.supplierRef ? [['N° de facture du fournisseur', e.supplierRef]] : []).concat(e.lines.some(function (l) { return l.account === '1300'; }) ? [['N° TPS du fournisseur', e.tpsNo || tr('Absent')]] : []).concat(e.lines.some(function (l) { return l.account === '1310'; }) ? [['N° TVQ du fournisseur', e.tvqNo || tr('Absent')]] : []).forEach(function (f) { var r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', tr(f[0]))); r.appendChild(el('b', null, f[1])); inv.appendChild(r); });
      m.body.appendChild(inv);
      var fb = el('div', 'comptaFileBlock'); fb.appendChild(el('span', 'comptaFieldLabel', tr('Facture'))); m.body.appendChild(fb);
      if (e.receipt && e.receiptFile) { // consultable même si la saisie est annulée : ouverte dans le visualiseur du navigateur
        fb.appendChild(fileRow({ name: e.receiptFile.fileName, sub: tr('Toucher pour ouvrir'), mime: e.receiptFile.mimeType, src: receiptUrl(e.id), href: receiptUrl(e.id), aside: el('span', 'comptaFileAside', tr('Voir')) }));
      } else if (e.cancelled || e.source !== 'saisie') fb.appendChild(el('span', 'comptaDetailSub', tr('Absente')));
      else fb.appendChild(importBtn('Importer', function (f, btn) {
        btn.disabled = true; msg.textContent = '';
        prepareFile(f).then(function (p) { return call('PUT', '/api/compta/entries/' + e.id + '/receipt', { activityId: S.act, dataUrl: p.dataUrl, fileName: p.fileName, mimeType: p.mimeType }); })
          .then(function (v) { m.close(); load(); openDetail(v); }, function (er) { msg.textContent = er.message; btn.disabled = false; });
      }));
    }
    var msg = el('p', 'msg comptaMsg'); m.body.appendChild(msg); if (note) msg.textContent = note;
    function done(p) { return p.then(function () { m.close(); return load(); }, function (er) { msg.textContent = er.message; }); }
    if ((e.type === 'ach' || e.type === 'chg') && !e.cancelled && !e.paid) {
      var pw = el('label', 'comptaField'), pd = el('input'); pd.type = 'date'; pd.value = todayIso(); pd.min = e.date; pw.appendChild(el('span', 'comptaFieldLabel', tr('Date du paiement'))); pw.appendChild(pd); m.body.appendChild(pw);
      var pay = el('button', 'cmpBtn', tr('Enregistrer le paiement')); pay.type = 'button';
      pay.addEventListener('click', function () { done(call('POST', '/api/compta/entries/' + e.id + '/pay', { activityId: S.act, date: pd.value || todayIso() })); }); m.body.appendChild(pay);
    }
    if (repartit && !e.cancelled) m.body.appendChild(el('p', 'comptaDetailSub', tr('Ce versement est déjà réparti dans votre patrimoine : il ne s’annule plus ici.')));
    else if (!e.cancelled && e.source === 'saisie' && e.type !== 'vte') { // une vente se corrige en annulant sa facture (Facturation)
      var cx = el('button', 'cmpBtn cmpBtnDanger', tr('Annuler cette saisie')); cx.type = 'button'; // R4 : action rare, tout en bas, séparée, en rouge
      cx.addEventListener('click', function () {
        TMT.ui.confirm(tr('Annuler') + ' « ' + e.label + ' » ?\n' + tr('Une écriture inverse du même montant est passée, à votre nom. L’écriture d’origine reste visible.'), { danger: true, ok: tr('Annuler la saisie') }).then(function (ok) {
          if (ok) done(call('POST', '/api/compta/entries/' + e.id + '/cancel', { activityId: S.act }));
        });
      });
      m.body.appendChild(cx); m.body.appendChild(el('p', 'comptaDetailSub', tr('Une saisie enregistrée ne se supprime pas : l’annulation passe une écriture inverse, datée et signée.')));
    }
  }

  // ----- Nouvelle saisie (sans lecture de facture) -----
  function openForm(opts) {
    var payable = !!(opts && opts.payable); // « Nouvelle facture à payer » (vue Achats de Facturation) : le même formulaire d'achat, sans choix de type ni de paiement, avec échéance et n° du fournisseur
    var F = { type: 'ach', date: todayIso(), dueDate: addDays(todayIso(), 30), supplierRef: '', supplier: '', category: '1200', form: 'salaire', note: '', amount: '', taxMode: 'tpstvq', tpsNo: '', tvqNo: '', paid: false, file: null, card: '', cash: '' };
    var m = modal(tr(payable ? 'Nouvelle facture à payer' : 'Nouvelle saisie')), b = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg');
    m.card.classList.add('comptaCardSaisie'); // hauteur fixe : la fenêtre ne bouge pas entre Achat, Charge et Encaissement
    m.body.appendChild(b); m.body.appendChild(msg);
    var save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); save.type = 'button'; save.disabled = true;
    function seg(label, options, get, set) {
      var s = el('div', 'cmpSeg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', tr(label));
      options.forEach(function (o) { var x = el('button', get() === o[0] ? 'on' : '', tr(o[1])); x.type = 'button'; x.setAttribute('aria-pressed', get() === o[0] ? 'true' : 'false'); x.addEventListener('click', function () { set(o[0]); paint(); }); s.appendChild(x); });
      return s;
    }
    function field(label, input) { var w = el('label', 'comptaField'); w.appendChild(el('span', 'comptaFieldLabel', tr(label))); w.appendChild(input); return w; }
    function text(key, ph, mode, max) { var i = el('input'); i.type = 'text'; i.value = F[key]; i.placeholder = ph ? tr(ph) : ''; if (mode) i.inputMode = mode; i.maxLength = max || 80; i.autocomplete = 'off'; i.addEventListener('input', function () { F[key] = i.value; refresh(); }); return i; }
    function missing() { // « Il manque : fournisseur, montant » (libellé de la maquette)
      var m = [];
      if (F.type === 'enc') { var k = toCents(F.card || '0'), h = toCents(F.cash || '0'); if (k == null || h == null || k + h <= 0) m.push('montant'); }
      else if (F.type === 'ver') { var vc = toCents(F.amount); if (!vc || vc <= 0) m.push('montant'); }
      else { if (!F.supplier.trim()) m.push('fournisseur'); var c = toCents(F.amount); if (!c || c <= 0) m.push('montant'); if (payable && (!F.dueDate || F.dueDate < F.date)) m.push('échéance'); }
      return m.length ? tr('Il manque') + ' : ' + m.map(tr).join(', ') : '';
    }
    var recap = null;
    function refresh() { var w = missing(); save.textContent = w || tr('Enregistrer'); save.disabled = !!w; save.classList.toggle('cmpBtnInactif', !!w); if (recap) paintRecap(); }
    function paintRecap() {
      recap.textContent = ''; var c = toCents(F.amount) || 0, t = taxes(c, F.taxMode);
      [['TPS', t.tps], ['TVQ', t.tvq], ['Total payé', t.total]].forEach(function (r) { var row = el('div', 'comptaRow' + (r[0] === 'Total payé' ? ' strong' : '')); row.appendChild(el('span', null, tr(r[0]))); row.appendChild(el('b', 'comptaNum', money(r[1]))); recap.appendChild(row); });
    }
    function paint() {
      b.textContent = ''; recap = null;
      var tsc = el('div', 'comptaFiltersScroll'); // quatre types : la rangée défile comme celle des filtres des Saisies (même composant)
      if (!payable) tsc.appendChild(seg('Type', [['ach', 'Achat'], ['chg', 'Charge'], ['enc', 'Encaissement'], ['ver', 'Versement']], function () { return F.type; }, function (v) { F.type = v; if (CATS[v]) F.category = CATS[v][0]; })); if (!payable) b.appendChild(tsc);
      var tOn = tsc.querySelector('.on'); if (tOn && tOn.scrollIntoView) tsc.scrollLeft = Math.max(0, tOn.offsetLeft - 16);
      var dr = el('div', 'comptaDate');
      var di = el('input'); di.type = 'date'; di.value = F.date; di.setAttribute('aria-label', tr('Date')); di.addEventListener('change', function () { if (di.value) { F.date = di.value; paint(); } });
      dr.appendChild(seg('Date', [[todayIso(), 'Aujourd’hui'], [addDays(todayIso(), -1), 'Hier']], function () { return F.date; }, function (v) { F.date = v; })); dr.appendChild(di); b.appendChild(dr);
      if (F.type === 'ver') { // versement à soi : forme, montant, note facultative ; aucun impôt ni retenue calculé
        var fsel = el('select'); VERS.forEach(function (k) { var o = el('option', null, tr(k[1])); o.value = k[0]; if (F.form === k[0]) o.selected = true; fsel.appendChild(o); }); fsel.addEventListener('change', function () { F.form = fsel.value; });
        b.appendChild(field('Versement à soi', fsel));
        b.appendChild(field('Montant', text('amount', '0,00', 'decimal')));
        b.appendChild(field('Note (facultatif)', text('note', '')));
        b.appendChild(el('p', 'comptaDetailSub', tr('Un revenu provisoire est créé dans Capital. Aucun impôt ni retenue n’est calculé : à valider avec votre comptable.')));
      } else if (F.type === 'enc') {
        b.appendChild(field('Carte', text('card', '0,00', 'decimal'))); b.appendChild(field('Comptant', text('cash', '0,00', 'decimal')));
      } else {
        b.appendChild(field('Fournisseur', text('supplier', 'Nom du fournisseur')));
        if (payable) { b.appendChild(field('N° de facture du fournisseur (facultatif)', text('supplierRef', '', null, 40))); var due = el('input'); due.type = 'date'; due.value = F.dueDate; due.addEventListener('change', function () { F.dueDate = due.value; refresh(); }); b.appendChild(field('Échéance', due)); }
        var sel = el('select'); CATS[F.type].forEach(function (k) { var o = el('option', null, tr(CAT[k])); o.value = k; if (F.category === k) o.selected = true; sel.appendChild(o); }); sel.addEventListener('change', function () { F.category = sel.value; });
        b.appendChild(field('Catégorie', sel));
        b.appendChild(field('Montant avant taxes', text('amount', '0,00', 'decimal')));
        var tsel = el('select'); TAXES.forEach(function (k) { var o = el('option', null, tr(k[1])); o.value = k[0]; if (F.taxMode === k[0]) o.selected = true; tsel.appendChild(o); }); tsel.addEventListener('change', function () { F.taxMode = tsel.value; paint(); }); b.appendChild(field('Taxes', tsel));
        recap = el('div', 'comptaRecap cmpGlass'); b.appendChild(recap);
        if (F.taxMode === 'tps' || F.taxMode === 'tpstvq') {
          b.appendChild(field('N° de TPS', text('tpsNo', '123456789 RT0001')));
          if (F.taxMode === 'tpstvq') b.appendChild(field('N° de TVQ', text('tvqNo', '1234567890 TQ0001')));
          var miss = !F.tpsNo.trim() || (F.taxMode === 'tpstvq' && !F.tvqNo.trim());
          if (miss) b.appendChild(el('p', 'comptaWarn', tr('N° de taxe absent : la saisie sera marquée, vous pourrez l’enregistrer.')));
        }
        if (!payable) b.appendChild(seg('Paiement', [[true, 'Déjà payée'], [false, 'À payer']], function () { return F.paid; }, function (v) { F.paid = v; }));
        var fb = el('div', 'comptaFileBlock'); fb.appendChild(el('span', 'comptaFieldLabel', tr('Facture')));
        if (F.file) {
          var rm = el('button', 'comptaFileRm', tr('Retirer')); rm.type = 'button';
          rm.addEventListener('click', function () { if (F.file.preview) URL.revokeObjectURL(F.file.preview); F.file = null; paint(); });
          fb.appendChild(fileRow({ name: F.file.fileName, sub: sizeLabel(F.file.size) + ' · ' + tr('importée'), mime: F.file.mimeType, src: F.file.preview, aside: rm }));
        }
        fb.appendChild(importBtn(F.file ? 'Remplacer' : 'Importer', function (f, btn) {
          btn.disabled = true; msg.textContent = '';
          prepareFile(f).then(function (p) { if (F.file && F.file.preview) URL.revokeObjectURL(F.file.preview); F.file = p; paint(); }, function (er) { msg.textContent = er.message; btn.disabled = false; });
        }));
        b.appendChild(fb);
      }
      refresh();
    }
    m.body.appendChild(save); paint();
    TMT.ui.dockEnregistrer(save, m.veil); // R50 : le bouton remplace la barre des volets tant que la fenêtre est ouverte
    save.addEventListener('click', function () {
      if (F.type === 'ver') { // versement à soi : une route à part (journal + revenu provisoire de Capital)
        save.disabled = true;
        call('POST', '/api/compta/versements', { activityId: S.act, date: F.date, form: F.form, amount: toCents(F.amount), note: F.note.trim() }).then(function () { m.close(); S.page = 'saisies'; return load(); }, function (e) { msg.textContent = e.message; save.disabled = false; });
        return;
      }
      var body = F.type === 'enc' ? { type: 'enc', date: F.date, card: toCents(F.card || '0'), cash: toCents(F.cash || '0') }
        : { type: F.type, date: F.date, supplier: F.supplier.trim(), category: F.category, amount: toCents(F.amount), taxMode: F.taxMode, tpsNo: F.tpsNo.trim(), tvqNo: F.tvqNo.trim(), paid: payable ? false : F.paid };
      if (payable) { body.dueDate = F.dueDate; body.supplierRef = F.supplierRef.trim(); }
      body.activityId = S.act; save.disabled = true;
      var file = F.type === 'enc' ? null : F.file;
      call('POST', '/api/compta/entries', body).then(function (made) {
        if (!file) return null;
        return call('PUT', '/api/compta/entries/' + made.id + '/receipt', { activityId: S.act, dataUrl: file.dataUrl, fileName: file.fileName, mimeType: file.mimeType })
          .then(function () { return null; }, function () { return made; }); // la saisie reste créée ; sinon on ouvre son détail pour réessayer
      }).then(function (failed) {
        if (file && file.preview) URL.revokeObjectURL(file.preview);
        m.close(); if (!payable) S.page = 'saisies';
        var p = load();
        if (failed) openDetail(failed, tr('La saisie est enregistrée, mais la facture n’a pas pu être envoyée. Touchez Importer pour réessayer.'));
        return p;
      }, function (e) { msg.textContent = e.message; save.disabled = false; });
    });
  }

  // ---------- Outils (17 déc. 2026) : pilule à droite du « + » + carte (comparer, saisie rapide, exporter) ----------
  // La pilule vit dans #tabbarSlot (à la place de la pilule des volets repliée, mode « compta » de barre-volets.js) ; elle n'est affichée que dans l'écran Comptabilité, barre repliée.
  var toolsOpen = false, tools = el('div', 'tabbarOutils'), toolsBtn = el('button', 'tabbarOutilsBtn'), card = el('div', 'comptaTools cmpGlass'), toolsSeg = el('div', 'cmpSeg'), qMsg = el('p', 'comptaDetailSub comptaToolsMsg'), qTimer = 0;
  toolsBtn.type = 'button'; toolsBtn.setAttribute('aria-expanded', 'false'); toolsBtn.setAttribute('aria-controls', 'comptaToolsCard');
  toolsBtn.setAttribute('aria-label', tr('Outils')); toolsBtn.setAttribute('title', tr('Outils'));
  var toolIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); toolIcon.setAttribute('viewBox', '0 0 24 24'); toolIcon.setAttribute('aria-hidden', 'true'); toolIcon.setAttribute('class', 'tabbarOutilsIcon');
  var toolPath = document.createElementNS('http://www.w3.org/2000/svg', 'path'); toolPath.setAttribute('d', 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z'); toolIcon.appendChild(toolPath); toolsBtn.appendChild(toolIcon);
  card.id = 'comptaToolsCard';
  card.appendChild(el('p', 'cmpBlockTitle', tr('Comparer avec la période précédente')));
  toolsSeg.setAttribute('role', 'group'); toolsSeg.setAttribute('aria-label', tr('Comparer avec la période précédente'));
  GRANS.forEach(function (g) {
    var b = el('button', '', tr(g[1])); b.type = 'button'; b.dataset.gran = g[0];
    b.addEventListener('click', function () {
      if (S.gran === g[0] && S.cmp) { S.gran = null; S.cmp = false; } // un second toucher retire la comparaison et ramène au mois
      else { S.gran = g[0]; S.cmp = true; }
      S.ref = S.range && S.range.from <= todayIso() && todayIso() <= S.range.to ? todayIso() : (S.range ? S.range.from : todayIso()); S.range = null;
      paintTools(); load();
    });
    toolsSeg.appendChild(b);
  });
  card.appendChild(toolsSeg);
  card.appendChild(el('p', 'cmpBlockTitle', tr('Saisie rapide')));
  var qRow = el('div', 'comptaQuick'), qIn = el('input'), qSend = el('button', 'cmpSend'), qBusy = false;
  qIn.type = 'text'; qIn.placeholder = tr('Montant · fournisseur…'); qIn.maxLength = 120; qIn.autocomplete = 'off'; qIn.enterKeyHint = 'send'; qIn.setAttribute('aria-label', tr('Saisie rapide'));
  qSend.type = 'button'; qSend.setAttribute('aria-label', tr('Ajouter')); qSend.disabled = true;
  qIn.addEventListener('input', function () { qSend.disabled = !qIn.value.trim(); });
  function say(txt) { qMsg.textContent = txt; clearTimeout(qTimer); if (txt) qTimer = setTimeout(function () { qMsg.textContent = ''; }, 6000); }
  function sendQuick() {
    var t = qIn.value.trim(); if (!t || qBusy || S.act == null) return;
    qBusy = true; qSend.disabled = true;
    call('POST', '/api/compta/quick', { activityId: S.act, text: t }).then(function (e) {
      var ht = e.lines.filter(function (l) { return l.account === e.category; })[0];
      qIn.value = ''; qBusy = false; say(tr('Enregistré') + ' : ' + e.supplier + ' · ' + money(ht ? ht.debit : e.total) + ' ' + tr('avant taxes'));
      load();
    }, function (er) { qBusy = false; qSend.disabled = !qIn.value.trim(); say(er.message); });
  }
  qSend.addEventListener('click', sendQuick);
  qIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sendQuick(); } });
  qRow.appendChild(qIn); qRow.appendChild(qSend); card.appendChild(qRow); card.appendChild(qMsg);
  card.appendChild(el('p', 'cmpBlockTitle', tr('Exporter')));
  var exRow = el('div', 'comptaExport');
  [['csv', 'CSV'], ['pdf', 'PDF'], ['journal', 'Journal']].forEach(function (f) {
    var b = el('button', 'cmpBtn cmpBtnIdle', tr(f[1])); b.type = 'button'; b.addEventListener('click', function () { exportAs(f[0]); }); exRow.appendChild(b);
  });
  card.appendChild(exRow);
  tools.appendChild(card); tools.appendChild(toolsBtn); (slotEl() || document.body).appendChild(tools);
  function slotEl() { return document.getElementById('tabbarSlot'); }
  // Export de la plage affichée : CSV et Journal en téléchargement (UTF-8 avec BOM, point-virgule), PDF = page imprimable ouverte dans un onglet (« Enregistrer en PDF »).
  function exportAs(fmt) {
    if (S.act == null || !S.range) return;
    var url = '/api/compta/export?activityId=' + encodeURIComponent(S.act) + '&format=' + fmt + '&from=' + S.range.from + '&to=' + S.range.to;
    if (fmt === 'pdf') { var w = window.open(url, '_blank'); if (!w) say(tr('Autorisez l’ouverture de la page pour enregistrer en PDF.')); else { try { w.opener = null; } catch (e) { /* ignoré */ } } return; }
    fetch(url, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) { throw new Error(tr(d.error || 'Erreur.')); });
      return r.blob();
    }).then(function (blob) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'compta-' + (fmt === 'csv' ? 'saisies' : 'journal') + '-' + S.range.from + '_' + S.range.to + '.csv';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    }, function (er) { say(er && er.message ? er.message : tr('Connexion impossible. Réessayez.')); });
  }
  function paintTools() {
    toolsBtn.setAttribute('aria-expanded', toolsOpen ? 'true' : 'false'); tools.classList.toggle('open', toolsOpen);
    Array.prototype.forEach.call(toolsSeg.children, function (b) { var on = S.cmp && curGran() === b.dataset.gran; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function setTools(v) { toolsOpen = !!v; paintTools(); }
  toolsBtn.addEventListener('click', function () { setTools(!toolsOpen); });
  document.addEventListener('pointerdown', function (e) { if (toolsOpen && !(e.target.closest && e.target.closest('.tabbarOutils'))) setTools(false); }); // un toucher ailleurs referme
  document.addEventListener('keydown', function (e) { // Échap ferme la carte d'Outils (posé une seule fois) : seulement si elle est ouverte et qu'aucune autre fenêtre ne l'a déjà traité ; le focus revient au bouton Outils
    if (e.key !== 'Escape' || e.defaultPrevented || !toolsOpen) return;
    e.preventDefault(); setTools(false); try { toolsBtn.focus(); } catch (er) { /* bouton absent de l'écran */ }
  });
  document.addEventListener('tmt:barre', function () { setTools(false); }); // la barre des volets s'ouvre : la pilule lui cède la place
  paintTools();

  // Ouverture du volet : (re)chargement ; l'état de la barre suit les activités.
  function onShow() { syncActs(); if (S.act != null) load(); }
  if (window.MutationObserver) {
    var was = root.classList.contains('hidden');
    new MutationObserver(function () { var h = root.classList.contains('hidden'); if (was && !h) onShow(); if (h) setTools(false); was = h; }).observe(root, { attributes: true, attributeFilter: ['class'] });
  }

  // 23 déc. 2026 (Gaspard) : la pilule « Objectifs » (retour vers la vue Objectifs) est retirée ; le tiroir des volets suffit pour quitter l'écran.
  TMT.compta = { hasAny: hasAny };
})();
