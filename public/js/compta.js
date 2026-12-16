/* Module « Comptabilité » (entreprise), lot 1 (15 déc. 2026, Gaspard) : volet #tab-compta. Chaque ACTIVITÉ qui a allumé l'interrupteur « Comptabilité »
 * (fiche de l'activité, app.js ; activities.comptaOn) a SA comptabilité : journal, mois verrouillés et chiffres séparés. Le volet n'existe dans la barre que si au moins
 * une activité l'a allumée (TMT.compta.hasAny, lu par modules.js tabOn) ; avec plusieurs, la puce d'en-tête permet de choisir l'activité, avec une seule rien n'est proposé.
 * Accès (15 déc. 2026, Gaspard) : AUCUN bouton dans la barre des volets ; une pilule (composant .tasksFilterRow de l'onglet Tâches, réduite à l'avatar + un bouton) en haut de l'onglet Objectifs
 * affiche « Comptabilité » et ouvre cet écran ; dans l'écran elle affiche « Objectifs » et ramène à la vue Objectifs (voir « Pilule d'accès » plus bas).
 * Serveur : server/routes/compta.js (montants en cents, écritures jamais supprimées ni modifiées : l'annulation passe une écriture inverse). Fiche : docs/fonctionnalites/comptabilite.md.
 * Sous-pages (texte souligné .cmpSubTabs, R44) : Accueil, Saisies, Journal, Résultats. Composants communs : .cmpNav--sm (mois, R45/R46), TMT.ui.closeBtn, TMT.ui.confirm,
 * TMT.ui.addBtn, TMT.ui.attachBtn, TMT.ui.dockEnregistrer (R50), .cmpSeg, .cmpBtn, .cmpBlockTitle, .cmpSepRow, .toggleSwitch. Données financières : appels fetch directs, aucune copie hors ligne, rien en console (Loi 25). */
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
  var TAXES = [['detaxe', 'Détaxé'], ['tps', 'TPS seulement'], ['tpstvq', 'TPS + TVQ'], ['exonere', 'Exonéré']];
  var PAGES = [['home', 'Accueil'], ['saisies', 'Saisies'], ['journal', 'Journal'], ['resultats', 'Résultats']];
  var FILTERS = [['all', 'Tout'], ['ach', 'Achats'], ['chg', 'Charges'], ['enc', 'Encaissements'], ['nodoc', 'Sans justificatif']];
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
  var S = { act: null, month: todayIso().slice(0, 7), page: 'home', filter: 'all', journal: null, summary: null, results: null, loading: false, error: '' };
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
  function qs() { return '?activityId=' + encodeURIComponent(S.act) + '&month=' + S.month; }
  function load() {
    if (S.act == null) { build(); return Promise.resolve(); }
    var n = ++seq; S.loading = true; S.error = '';
    return Promise.all([call('GET', '/api/compta/summary' + qs()), call('GET', '/api/compta/journal' + qs()), call('GET', '/api/compta/results' + qs())]).then(function (r) {
      if (n !== seq) return; S.summary = r[0]; S.journal = r[1]; S.results = r[2]; S.loading = false; build();
    }, function (e) { if (n !== seq) return; S.loading = false; S.error = e.message; build(); });
  }

  // ---------- écran ----------
  function build() {
    root.textContent = '';
    if (S.act == null) return;
    var list = acts(), cur = list.filter(function (a) { return a.id === S.act; })[0];
    // En-tête : puce « mois · activité » avec ‹ › (composant .cmpNav--sm, R45) ; le choix d'activité n'existe que s'il y en a plusieurs.
    var head = el('header', 'comptaHead');
    var nav = el('div', 'cmpNav cmpNav--sm comptaNav');
    var prev = el('button', 'cmpNavArrow', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', tr('Mois précédent'));
    var next = el('button', 'cmpNavArrow', '›'); next.type = 'button'; next.setAttribute('aria-label', tr('Mois suivant'));
    var lab = el('span', 'cmpNavLabel'); lab.appendChild(document.createTextNode(monthLabel(S.month)));
    nav.appendChild(prev); nav.appendChild(lab); nav.appendChild(next);
    function go(n) { S.month = addMonths(S.month, n); load(); }
    prev.addEventListener('click', function () { go(-1); }); next.addEventListener('click', function () { go(1); });
    // R46 : le balayage du libellé actionne la flèche (mécanisme commun de .cmpNav, composants.js)
    head.appendChild(nav);
    if (list.length > 1) head.appendChild(scopeChip(list, cur));
    else lab.appendChild(document.createTextNode(' · ' + (cur ? cur.name : '')));
    root.appendChild(head);
    var tabs = el('div', 'cmpSubTabs comptaTabs'); tabs.setAttribute('role', 'tablist');
    PAGES.forEach(function (p) {
      var b = el('button', S.page === p[0] ? 'on' : '', tr(p[1])); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.page === p[0] ? 'true' : 'false');
      b.addEventListener('click', function () { S.page = p[0]; build(); }); tabs.appendChild(b);
    });
    root.appendChild(tabs);
    if (S.error) { root.appendChild(el('p', 'msg comptaMsg', S.error)); return; }
    if (!S.journal) { root.appendChild(el('p', 'msg comptaMsg', tr(S.loading ? 'Chargement…' : ''))); return; }
    var page = el('div', 'comptaPage');
    ({ home: pageHome, saisies: pageSaisies, journal: pageJournal, resultats: pageResultats })[S.page](page);
    root.appendChild(page);
  }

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
  document.addEventListener('click', function (e) { if (scopeOpen && !(e.target.closest && e.target.closest('.comptaScope'))) { scopeOpen = false; if (!root.classList.contains('hidden')) build(); } });

  // ----- Accueil : 4 chiffres + Vue d'ensemble -----
  function pageHome(box) {
    var s = S.summary, grid = el('div', 'comptaFigures');
    // Ventes et Résultat attendent le Bilan de fin de journée (à venir) : tant que les ventes sont à 0, le résultat n'est pas affiché (un résultat négatif serait trompeur).
    var noSales = !s.sales, later = tr('alimentées par le Bilan de fin de journée (à venir)');
    [['Ventes', money(s.sales), noSales ? later : ''], ['Charges', money(s.expenses), tr('Achats de fournitures et charges')], ['Résultat', noSales ? '—' : money(s.result), noSales ? tr('après les ventes du Bilan (à venir)') : ''],
      [s.taxesDue < 0 ? 'Taxes à recouvrer' : 'Taxes à remettre', money(Math.abs(s.taxesDue)), tr('TPS + TVQ, net')]].forEach(function (f) {
      var c = el('div', 'comptaFigure cmpGlass'); c.appendChild(el('span', null, tr(f[0]))); c.appendChild(el('b', null, f[1])); if (f[2]) c.appendChild(el('small', null, f[2])); grid.appendChild(c);
    });
    box.appendChild(grid);
    box.appendChild(el('p', 'cmpBlockTitle', tr('Vue d’ensemble')));
    var ov = el('div', 'comptaOverview cmpGlass');
    [['Saisies du mois', String(s.entries)], ['Mois', tr(s.lock ? 'Verrouillé' : 'Ouvert')]].forEach(function (r) {
      var row = el('div', 'comptaRow cmpSepRow'); row.appendChild(el('span', null, tr(r[0]))); row.appendChild(el('b', null, r[1])); ov.appendChild(row);
    });
    box.appendChild(ov);
    // Verrouillage : seulement pour un mois terminé (ou déjà verrouillé) ; l'historique est inscrit côté serveur.
    if (S.month < todayIso().slice(0, 7) || s.lock) {
      var row = el('label', 'activityEditRow activityEditVis comptaLockRow'); row.appendChild(el('span', null, tr('Mois verrouillé')));
      var sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!s.lock; cb.setAttribute('role', 'switch'); sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack')); row.appendChild(sw);
      cb.addEventListener('change', function () {
        var want = cb.checked;
        var go = function () { call('PUT', '/api/compta/months/' + S.month + '/lock', { activityId: S.act, locked: want }).then(load, function (e) { cb.checked = !want; S.error = ''; box.appendChild(el('p', 'msg comptaMsg', e.message)); }); };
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
    var add = TMT.ui.addBtn(tr('Saisir'), function () { openForm(); }); box.appendChild(add);
    var seg = el('div', 'cmpSeg comptaFilters'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Filtre'));
    FILTERS.forEach(function (f) {
      var b = el('button', S.filter === f[0] ? 'on' : '', tr(f[1])); b.type = 'button'; b.setAttribute('aria-pressed', S.filter === f[0] ? 'true' : 'false');
      b.addEventListener('click', function () { S.filter = f[0]; build(); }); seg.appendChild(b);
    });
    var sc = el('div', 'comptaFiltersScroll'); sc.appendChild(seg); box.appendChild(sc);
    var rows = S.journal.entries.filter(visible);
    if (!rows.length) { box.appendChild(el('p', 'comptaEmpty', tr('Aucune saisie ce mois-ci.'))); return; }
    var byDay = {}; rows.forEach(function (e) { (byDay[e.date] = byDay[e.date] || []).push(e); });
    Object.keys(byDay).sort().reverse().forEach(function (d) {
      var grp = el('section', 'comptaDay'); grp.appendChild(el('p', 'cmpBlockTitle', dayLabel(d)));
      var card = el('div', 'comptaList cmpGlass');
      byDay[d].forEach(function (e) {
        var r = el('button', 'comptaLine cmpSepRow' + (e.cancelled ? ' cancelled' : '')); r.type = 'button';
        var left = el('span', 'comptaLineMain'); left.appendChild(el('b', null, e.label));
        left.appendChild(el('span', 'comptaLineSub', [e.type === 'enc' ? tr('Encaissement') : tr(CAT[e.category] || '')].concat(badges(e)).filter(Boolean).join(' · ')));
        r.appendChild(left); r.appendChild(el('span', 'comptaAmount', money(e.total)));
        r.addEventListener('click', function () { openDetail(e); }); card.appendChild(r);
      });
      grp.appendChild(card); box.appendChild(grp);
    });
  }

  // ----- Journal : par jour, débit / crédit -----
  function pageJournal(box) {
    var es = S.journal.entries;
    if (!es.length) { box.appendChild(el('p', 'comptaEmpty', tr('Aucune écriture ce mois-ci.'))); return; }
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
  function openDetail(e) {
    var m = modal(e.label); m.body.appendChild(el('p', 'comptaDetailSub', dayLabel(e.date) + ' · ' + money(e.total)));
    if (e.cancelled) m.body.appendChild(el('p', 'comptaWarn', tr('Annulée le') + ' ' + shortDay(e.rev.date) + ' ' + tr('au moyen d’une écriture inverse. L’écriture d’origine reste au journal.')));
    m.body.appendChild(linesTable(e));
    if (e.type === 'ach' || e.type === 'chg') {
      var inv = el('div', 'comptaFacts');
      [['Paiement', e.paid ? tr('Payée le') + ' ' + shortDay(e.paidOn) : tr('À payer')], ['Facture', tr(e.receipt ? 'Jointe' : 'Absente')]].concat(e.lines.some(function (l) { return l.account === '1300'; }) ? [['N° TPS du fournisseur', e.tpsNo || tr('Absent')]] : []).concat(e.lines.some(function (l) { return l.account === '1310'; }) ? [['N° TVQ du fournisseur', e.tvqNo || tr('Absent')]] : []).forEach(function (f) { var r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', tr(f[0]))); r.appendChild(el('b', null, f[1])); inv.appendChild(r); });
      m.body.appendChild(inv);
    }
    var msg = el('p', 'msg comptaMsg'); m.body.appendChild(msg);
    function done(p) { return p.then(function () { m.close(); return load(); }, function (er) { msg.textContent = er.message; }); }
    if ((e.type === 'ach' || e.type === 'chg') && !e.cancelled && !e.paid) {
      var pay = el('button', 'cmpBtn', tr('Enregistrer le paiement')); pay.type = 'button';
      pay.addEventListener('click', function () { done(call('POST', '/api/compta/entries/' + e.id + '/pay', { activityId: S.act, date: todayIso() })); }); m.body.appendChild(pay);
    }
    if (!e.cancelled && e.source === 'saisie') {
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
  function openForm() {
    var F = { type: 'ach', date: todayIso(), supplier: '', category: '1200', amount: '', taxMode: 'tpstvq', tpsNo: '', tvqNo: '', paid: false, receipt: false, card: '', cash: '' };
    var m = modal(tr('Nouvelle saisie')), b = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg');
    m.body.appendChild(b); m.body.appendChild(msg);
    var save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); save.type = 'button'; save.disabled = true;
    function seg(label, options, get, set) {
      var s = el('div', 'cmpSeg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', tr(label));
      options.forEach(function (o) { var x = el('button', get() === o[0] ? 'on' : '', tr(o[1])); x.type = 'button'; x.setAttribute('aria-pressed', get() === o[0] ? 'true' : 'false'); x.addEventListener('click', function () { set(o[0]); paint(); }); s.appendChild(x); });
      return s;
    }
    function field(label, input) { var w = el('label', 'comptaField'); w.appendChild(el('span', 'comptaFieldLabel', tr(label))); w.appendChild(input); return w; }
    function text(key, ph, mode) { var i = el('input'); i.type = 'text'; i.value = F[key]; i.placeholder = ph ? tr(ph) : ''; if (mode) i.inputMode = mode; i.maxLength = 80; i.autocomplete = 'off'; i.addEventListener('input', function () { F[key] = i.value; refresh(); }); return i; }
    function missing() { // « Il manque : fournisseur, montant » (libellé de la maquette)
      var m = [];
      if (F.type === 'enc') { var k = toCents(F.card || '0'), h = toCents(F.cash || '0'); if (k == null || h == null || k + h <= 0) m.push('montant'); }
      else { if (!F.supplier.trim()) m.push('fournisseur'); var c = toCents(F.amount); if (!c || c <= 0) m.push('montant'); }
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
      b.appendChild(seg('Type', [['ach', 'Achat'], ['chg', 'Charge'], ['enc', 'Encaissement']], function () { return F.type; }, function (v) { F.type = v; if (v !== 'enc') F.category = CATS[v][0]; }));
      var dr = el('div', 'comptaDate');
      var di = el('input'); di.type = 'date'; di.value = F.date; di.setAttribute('aria-label', tr('Date')); di.addEventListener('change', function () { if (di.value) { F.date = di.value; paint(); } });
      dr.appendChild(seg('Date', [[todayIso(), 'Aujourd’hui'], [addDays(todayIso(), -1), 'Hier']], function () { return F.date; }, function (v) { F.date = v; })); dr.appendChild(di); b.appendChild(dr);
      if (F.type === 'enc') {
        b.appendChild(field('Carte', text('card', '0,00', 'decimal'))); b.appendChild(field('Comptant', text('cash', '0,00', 'decimal')));
      } else {
        b.appendChild(field('Fournisseur', text('supplier', 'Nom du fournisseur')));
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
        b.appendChild(seg('Paiement', [[true, 'Déjà payée'], [false, 'À payer']], function () { return F.paid; }, function (v) { F.paid = v; }));
        var att = el('div', 'comptaAttach'); var st = el('span', null, tr(F.receipt ? 'Facture jointe' : 'Aucune facture jointe'));
        att.appendChild(TMT.ui.attachBtn(function (files) { F.receipt = files.length > 0; st.textContent = tr('Facture jointe'); }, { label: tr('Joindre la facture') })); att.appendChild(st); b.appendChild(att);
      }
      refresh();
    }
    m.body.appendChild(save); paint();
    TMT.ui.dockEnregistrer(save, m.veil); // R50 : le bouton remplace la barre des volets tant que la fenêtre est ouverte
    save.addEventListener('click', function () {
      var body = F.type === 'enc' ? { type: 'enc', date: F.date, card: toCents(F.card || '0'), cash: toCents(F.cash || '0') }
        : { type: F.type, date: F.date, supplier: F.supplier.trim(), category: F.category, amount: toCents(F.amount), taxMode: F.taxMode, tpsNo: F.tpsNo.trim(), tvqNo: F.tvqNo.trim(), paid: F.paid, receipt: F.receipt };
      body.activityId = S.act; save.disabled = true;
      call('POST', '/api/compta/entries', body).then(function () { m.close(); S.page = 'saisies'; return load(); }, function (e) { msg.textContent = e.message; save.disabled = false; });
    });
  }

  // Ouverture du volet : (re)chargement ; l'état de la barre suit les activités.
  function onShow() { syncActs(); if (S.act != null) load(); }
  if (window.MutationObserver) {
    var was = root.classList.contains('hidden');
    new MutationObserver(function () { var h = root.classList.contains('hidden'); if (was && !h) onShow(); was = h; }).observe(root, { attributes: true, attributeFilter: ['class'] });
  }

  // ---------- Pilule d'accès (15 déc. 2026) : seule porte d'entrée du module, dans l'onglet Objectifs ----------
  // Même composant que « profil | Tous | Rendez-vous » (Tâches) : .tasksFilterRow (css/barre-volets.css), réduit à l'avatar et un bouton ; le trait fin est dans css/compta.css.
  // Visible seulement si hasAny() et si le volet Objectifs est allumé dans la barre (le module garde Objectifs allumé, voir switchTab). Le libellé suit l'écran : « Comptabilité » -> « Objectifs ».
  var pillRow = el('div', 'tasksFilterRow comptaPill hidden'), pillBtn = el('button', 'caSubProjectBtn tasksFilterBtn comptaPillBtn'); pillBtn.type = 'button';
  pillRow.appendChild(pillBtn); document.body.appendChild(pillRow);
  function inModule() { return !root.classList.contains('hidden'); }
  function paintPill() {
    var objOn = !!document.querySelector('.tabBtn.active[data-tab="objectives"]');
    pillRow.classList.toggle('hidden', !(hasAny() && objOn));
    pillBtn.textContent = tr(inModule() ? 'Objectifs' : 'Comptabilité');
  }
  pillBtn.addEventListener('click', function () { if (typeof TMT.switchTab === 'function') TMT.switchTab(inModule() ? 'objectives' : 'compta'); });
  if (window.MutationObserver) {
    var po = new MutationObserver(paintPill);
    po.observe(root, { attributes: true, attributeFilter: ['class'] });
    document.querySelectorAll('.tabBtn').forEach(function (b) { po.observe(b, { attributes: true, attributeFilter: ['class'] }); });
  }
  document.addEventListener('tmt:activites', paintPill); document.addEventListener('tmt:modules', paintPill);
  paintPill();
  TMT.compta = { hasAny: hasAny };
})();
