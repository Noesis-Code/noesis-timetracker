/* Module « Comptabilité » (entreprise), lot 1 (15 déc. 2026, Gaspard) : volet #tab-compta. Chaque ACTIVITÉ qui a allumé l'interrupteur « Comptabilité »
 * (fiche de l'activité, app.js : type « Projet » ; activities.comptaOn) a SA comptabilité : journal, mois verrouillés et chiffres séparés. Le volet n'existe dans la barre que si au moins
 * une activité l'a allumée (TMT.compta.hasAny, lu par modules.js tabOn) ; avec plusieurs, la puce d'en-tête permet de choisir l'activité, avec une seule rien n'est proposé.
 * Accès (15 déc. 2026, Gaspard) : AUCUN bouton dans la barre des volets ; une pilule (composant .tasksFilterRow de l'onglet Tâches, réduite à l'avatar + un bouton) en haut de l'onglet Objectifs
 * (pilule retirée le 23 déc. 2026 : plus aucun lien vers Objectifs dans l'écran).
 * Serveur : server/routes/compta.js (montants en cents, écritures jamais supprimées ni modifiées : l'annulation passe une écriture inverse). Fiche : docs/fonctionnalites/comptabilite.md.
 * Exporter (27 déc. 2026, Gaspard) : icône « télécharger » à droite du menu des sous-pages, fenêtre « Exporter » (pages à cocher, PDF ou CSV, un seul document ou documents séparés ; route /api/compta/export/page). La pilule « Outils » (comparer, saisie rapide) est retirée.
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
  var CAT = { '1500': 'Immobilisations', '1200': 'Matières premières', '6400': 'Fournitures', '6100': 'Loyer', '6200': 'Énergie', '6300': 'Assurance' };
  var CATS = { ach: ['1200', '6400', '1500'], chg: ['6100', '6200', '6300'] };
  var VERS = [['salaire', 'Salaire'], ['dividende', 'Dividende'], ['avance', 'Remboursement d’avance'], ['retrait', 'Retrait ou prélèvement']]; // lot 8 : versements à soi (comptes : server/lib/capitale-versements.js)
  var TAXES = [['detaxe', 'Sans taxe (détaxé)'], ['tps', 'TPS seulement'], ['tpstvq', 'TPS + TVQ'], ['exonere', 'Sans taxe (exonéré)']];
  var PAGES = [['home', 'Accueil'], ['saisies', 'Saisies'], ['journal', 'Journal'], ['resultats', 'Résultats'], ['facturation', 'Facturation'], ['budget', 'Budget']];
  var FILTERS = [['all', 'Tout'], ['ach', 'Achats'], ['chg', 'Charges'], ['enc', 'Paiements reçus'], ['ver', 'Versements'], ['nodoc', 'Sans justificatif']];
  var ACC = { '1010': 'Banque', '1020': 'Caisse', '1030': 'Encaissements à rapprocher', '1200': 'Stocks de matières', '1300': 'TPS à recouvrer', '1310': 'TVQ à recouvrer', '1500': 'Immobilisations', '1590': 'Amortissement cumulé', '2100': 'Fournisseurs', '2200': 'TPS à remettre', '2210': 'TVQ à remettre', '4000': 'Ventes', '5000': 'Coût des produits vendus', '5100': 'Pertes et invendus', '5200': 'Écarts de caisse', '6100': 'Loyer', '6200': 'Énergie', '6300': 'Assurance', '6400': 'Fournitures', '6900': 'Dotation à l’amortissement' };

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
  // T17 : devises étrangères (taux entré à la main, jamais automatique ; le serveur fait foi). Taux en micro-unités (entier), conversion au cent en entiers longs : aucun nombre à virgule.
  var CURS = ['USD', 'EUR', 'GBP'];
  function parseRate(str) { var m = /^(\d{1,4})(?:[.,](\d{1,6}))?$/.exec(String(str || '').replace(/\s/g, '')); if (!m) return null; var v = Number(m[1]) * 1000000 + Number((m[2] || '').concat('000000').slice(0, 6)); return v >= 1 && v <= 1000000000 ? v : null; }
  function convFx(cents, micro) { return Number((BigInt(cents) * BigInt(micro) * BigInt(2) + BigInt(1000000)) / BigInt(2000000)); }
  function fxMoney(c, cur) { return (c < 0 ? '−' : '') + (Math.abs(c) / 100).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + cur; }
  function rateText(micro) { var s = String(micro); while (s.length < 7) s = '0' + s; var f = s.slice(-6).replace(/0{1,2}$/, ''); while (f.length < 4) f += '0'; return s.slice(0, -6) + ',' + f; } // 1365000 -> « 1,3650 »
  function fxLine(f, cur, micro) { return fxMoney(f, cur) + ' × ' + rateText(micro) + ' = ' + money(convFx(f, micro)); } // « 100,00 USD × 1,3650 = 136,50 $ »
  function fxNote(text) { var p = el('p', 'comptaDetailSub', text); p.style.overflowWrap = 'anywhere'; return p; }
  // Champs « Devise » et « Taux » d'un formulaire existant (S.currency, S.rate) ; onCurrency repeint, onRate met à jour le récapitulatif.
  function fxFields(b, S, field, onCurrency, onRate) {
    var cs = el('select'); [''].concat(CURS).forEach(function (k) { var o = el('option', null, k || tr('Dollar canadien (CAD)')); o.value = k; if (S.currency === k) o.selected = true; cs.appendChild(o); });
    cs.addEventListener('change', function () { S.currency = cs.value; if (!cs.value) S.rate = ''; onCurrency(); }); b.appendChild(field('Devise', cs));
    if (!S.currency) return;
    var ri = el('input'); ri.type = 'text'; ri.inputMode = 'decimal'; ri.maxLength = 12; ri.autocomplete = 'off'; ri.placeholder = '1,3650'; ri.value = S.rate || '';
    ri.addEventListener('input', function () { S.rate = ri.value; onRate(); }); b.appendChild(field(tr('Taux du jour') + ' : ' + tr('$ CA pour 1') + ' ' + S.currency, ri));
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
  var pNb = el('div', 'comptaPanel hidden'); pagesHost.appendChild(pNb); // page voisine pendant le balayage : seulement son titre (aucun chargement, la vraie page se construit à l'arrivée)
  // Balayage entre les sous-pages (27 déc. 2026, Gaspard) : technique commune TMT.slidePager (comme Capital et Horaire), gauche = page suivante de PAGES, droite = précédente, sans boucle. Le menu et le balayage partagent S.page.
  function neighborPage(page, dir) { var i = -1; PAGES.forEach(function (p, k) { if (p[0] === page) i = k; }); var t = i + dir; return i < 0 || t < 0 || t >= PAGES.length ? null : PAGES[t][0]; }
  function resetNb() { pNb.className = 'comptaPanel hidden'; pNb.style.cssText = ''; pNb.textContent = ''; } // après un balayage la page voisine redevient cachée et sans style en ligne (sinon son titre reste affiché sous la page)
  var pagerBound = false;
  function bindPager() {
    if (pagerBound || !(window.TMT && TMT.slidePager)) return; pagerBound = true;
    TMT.slidePager({ zone: pagesHost, neighbor: function (dir) {
      var cur = pMain.querySelector('.comptaPage'), to = neighborPage(S.page, dir);
      if (!cur || !to || pageOpen) return null;
      pNb.textContent = ''; pNb.appendChild(el('p', 'cmpBlockTitle', tr(PAGES.filter(function (p) { return p[0] === to; })[0][1])));
      return { cur: cur, nb: pNb, host: pagesHost, commit: function () { S.page = to; pageOpen = false; resetNb(); build(); } };
    } });
  }
  var S = { bil: { key: '', date: '', data: null, n: 0 }, rj: { act: null, date: null, data: null, n: 0 }, act: null, gran: null, ref: todayIso(), range: null, page: 'home', filter: 'all', journal: null, summary: null, results: null, loading: false, error: '', readOnly: false };
  var lastKey = '';
  // T07 : activités d'un autre compte où je suis invité comptable (lecture seule) ; lues sur /api/compta-acces/mine, jamais copiées hors ligne. S.readOnly (unique) = l'activité affichée en est une.
  var INV = [];
  function acts() {
    var own = ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a && a.comptaOn === true; });
    return own.concat(INV.filter(function (i) { return !own.some(function (a) { return a.id === i.id; }); }));
  }
  function actName(a) { return a.readOnly ? a.name + ' (' + tr('lecture seule') + ')' : a.name; }
  function refreshInv() {
    return call('GET', '/api/compta-acces/mine').then(function (r) {
      var next = (Array.isArray(r) ? r : []).map(function (x) { return { id: x.activityId, name: x.name, ownerName: x.ownerName, readOnly: true }; });
      if (JSON.stringify(next) !== JSON.stringify(INV)) { INV = next; lastKey = ''; syncActs(); }
    }, function () { /* hors connexion ou session absente : aucun accès invité affiché */ });
  }
  function hasAny() { return acts().length > 0; }
  function syncActs() {
    var list = acts(), key = list.map(function (a) { return a.id; }).join(',');
    if (!list.some(function (a) { return a.id === S.act; })) S.act = list.length ? list[0].id : null;
    S.readOnly = list.some(function (a) { return a.id === S.act && a.readOnly; });
    if (key === lastKey) return; lastKey = key;
    try { document.dispatchEvent(new CustomEvent('tmt:modules')); } catch (e) { /* vieux navigateur */ } // la barre des volets relit tabOn('compta')
    if (!list.length && !root.classList.contains('hidden') && typeof TMT.switchTab === 'function') TMT.switchTab(TMT.navBar ? TMT.navBar.firstTab() : 'chrono');
    else if (!root.classList.contains('hidden')) load();
  }
  document.addEventListener('tmt:activites', function () { syncActs(); refreshInv(); });
  syncActs(); refreshInv();

  // ---------- chargement ----------
  var seq = 0;
  var GRANS = [['day', 'Jour'], ['week', 'Sem.'], ['period', 'Période'], ['month', 'Mois'], ['year', 'Année']];
  function curGran() { return S.gran || 'month'; } // le mois reste le défaut ; la plage (de X à Y) est calculée par le serveur (grille commune)
  function qs() { return '?activityId=' + encodeURIComponent(S.act) + '&gran=' + curGran() + '&ref=' + S.ref; }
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
  // Plan comptable de l'activité (T02) : catégories de saisie et noms des comptes personnalisés ; les listes par défaut ci-dessus servent tant que le plan n'est pas lu (ou s'il échoue).
  function applyPlan(d) {
    if (!d || !d.accounts || !d.categories) return;
    d.accounts.forEach(function (a) { if (!a.protected) CAT[a.number] = a.name; });
    CATS = { ach: d.categories.ach.map(function (a) { return a.number; }), chg: d.categories.chg.map(function (a) { return a.number; }) };
  }
  function loadPlan() { return call('GET', '/api/compta/accounts?activityId=' + encodeURIComponent(S.act)).then(applyPlan, function () { /* le plan par défaut reste utilisé */ }); }
  function load() {
    if (S.act == null) { build(); return Promise.resolve(); }
    loadPlan();
    var n = ++seq; S.loading = true; S.error = '';
    return Promise.all([call('GET', '/api/compta/summary' + qs()), call('GET', '/api/compta/journal' + qs()), call('GET', '/api/compta/results' + qs())]).then(function (r) {
      if (n !== seq) return; S.summary = r[0]; S.journal = r[1]; S.results = r[2]; S.range = r[0].range; S.loading = false; build();
    }, function (e) { if (n !== seq) return; S.loading = false; S.error = e.message; build(); });
  }

  // ---------- écran ----------
  function build() {
    bindPager(); // js/stats-avance.js (TMT.slidePager) se charge après ce fichier : on branche au premier affichage
    pMain.textContent = '';
    if (S.act == null) return;
    var list = acts(), cur = list.filter(function (a) { return a.id === S.act; })[0];
    S.readOnly = !!(cur && cur.readOnly);
    // En-tête : puce « mois · activité » avec ‹ › (composant .cmpNav--sm, R45) ; le choix d'activité n'existe que s'il y en a plusieurs.
    var head = el('header', 'comptaHead');
    var nav = el('div', 'cmpNav cmpNav--sm comptaNav');
    nav.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true }); // le balayage du libellé du mois actionne les flèches (R46) : il ne change pas de sous-page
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
    if (!S.readOnly) bar.appendChild(TMT.ui.addBtn(tr('Saisir une dépense'), function () { openForm(); })); // invité comptable (T07) : aucun bouton d'écriture
    bar.appendChild(pageMenu());
    bar.appendChild(exportBtn());
    pMain.appendChild(bar);
    if (S.readOnly) pMain.appendChild(el('p', 'comptaDetailSub comptaReadOnly', tr('Lecture seule') + ' · ' + tr('accès donné par') + ' ' + (cur.ownerName || '')));
    if (S.error) { pMain.appendChild(el('p', 'msg comptaMsg', S.error)); return; }
    if (!S.journal) { pMain.appendChild(el('p', 'msg comptaMsg', tr(S.loading ? 'Chargement…' : ''))); return; }
    var page = el('div', 'comptaPage');
    ({ home: pageHome, saisies: pageSaisies, journal: pageJournal, resultats: pageResultats, bilan: pageBilan, facturation: pageFacturation, budget: pageBudget })[S.page](page);
    pMain.appendChild(page);
  }

  // Menu des sous-pages (remplace la rangée d'onglets) : même bouton et même panneau que le choix d'activité (.tasksFilterBtn / .tasksFilterPanel / .tasksChoice).
  var pageOpen = false;
  function pageMenu() {
    var box = el('div', 'tasksFilter comptaPageMenu'), curP = PAGES.filter(function (p) { return p[0] === S.page; })[0] || (S.page === 'bilan' ? ['bilan', 'Bilan'] : PAGES[0]);
    var b = el('button', 'caSubProjectBtn tasksFilterBtn on' + (S.page === 'home' ? '' : ' comptaPageOn')); b.type = 'button'; b.setAttribute('aria-haspopup', 'menu'); if (S.page !== 'home') b.setAttribute('aria-current', 'page'); b.setAttribute('aria-expanded', pageOpen ? 'true' : 'false');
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
    b.appendChild(el('span', null, cur ? actName(cur) : '')); b.setAttribute('aria-label', tr('Activité') + ' : ' + (cur ? actName(cur) : ''));
    b.addEventListener('click', function (e) { e.stopPropagation(); scopeOpen = !scopeOpen; build(); });
    box.appendChild(b);
    if (scopeOpen) {
      var panel = el('div', 'tasksFilterPanel cmpGlass comptaScopePanel');
      list.forEach(function (a) {
        var r = el('button', 'tasksChoice' + (a.id === S.act ? ' on' : ''), actName(a)); r.type = 'button';
        var d = el('span', 'tasksDot'); if (a.color) d.style.background = a.color; r.insertBefore(d, r.firstChild);
        r.addEventListener('click', function (e) { e.stopPropagation(); scopeOpen = false; S.act = a.id; S.readOnly = !!a.readOnly; S.journal = null; load(); build(); });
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
    if (rj.act !== S.act || !rj.date) { rj.act = S.act; rj.date = addDays(todayIso(), -1); rj.data = null; }
    function label(d) { return d === addDays(todayIso(), -1) ? tr('Hier') : shortDay(d) + ' ' + d.slice(0, 4); } // « Aujourd’hui » n'est plus proposé : le dernier jour affiché est hier
    function go(n) { var d = addDays(rj.date, n); if (d > addDays(todayIso(), -1)) return; rj.date = d; rj.data = null; paint(); fetchDay(); }
    function open(id) { if (TMT.comptaFactures) TMT.comptaFactures.render(el('div'), { ro: function () { return S.readOnly; }, act: function () { return S.act; }, el: el, tr: tr, money: money, toCents: toCents, taxes: taxes, call: call, modal: modal, todayIso: todayIso, addDays: addDays, shortDay: shortDay, dayLabel: dayLabel, reload: load }, { openId: id }); }
    function paint() {
      wrap.textContent = '';
      var nav = el('div', 'cmpNav cmpNav--sm'), prev = el('button', 'cmpNavArrow', '‹'), next = el('button', 'cmpNavArrow', '›');
      prev.type = next.type = 'button'; prev.setAttribute('aria-label', tr('Jour précédent')); next.setAttribute('aria-label', tr('Jour suivant'));
      next.disabled = rj.date >= addDays(todayIso(), -1); prev.addEventListener('click', function () { go(-1); }); next.addEventListener('click', function () { go(1); });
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
    // Ventes et Résultat attendent les premières ventes (factures ou Bilan de fin de journée) : tant que les ventes sont à 0, le résultat n'est pas affiché (un résultat négatif serait trompeur).
    var noSales = !s.sales, later = tr('alimentées par les factures et le Bilan de fin de journée');
    [['Ventes', money(s.sales), noSales ? later : ''], ['Charges', money(s.expenses), tr('Achats de fournitures et charges')],
      ['Résultat', noSales ? '—' : money(s.result), noSales ? tr('après les premières ventes') : ''],
      [s.taxesDue < 0 ? 'Taxes à recouvrer' : 'Taxes à remettre', money(Math.abs(s.taxesDue)), tr('TPS + TVQ, net')]].forEach(function (f) {
      var c = el('div', 'comptaFigure cmpGlass'); c.appendChild(el('span', null, tr(f[0]))); c.appendChild(el('b', null, f[1])); if (f[2]) c.appendChild(el('small', null, f[2])); grid.appendChild(c);
    });
    box.appendChild(grid);
    box.appendChild(el('p', 'cmpBlockTitle', tr('Vue d’ensemble')));
    var ov = el('div', 'comptaOverview cmpGlass');
    [[curGran() === 'month' ? 'Saisies du mois' : 'Saisies', String(s.entries)]].concat(curGran() === 'month' ? [['Mois', tr(s.lock ? 'Verrouillé' : 'Ouvert')]] : []).forEach(function (r) {
      var row = el('div', 'comptaRow cmpSepRow'); row.appendChild(el('span', null, tr(r[0]))); row.appendChild(el('b', null, r[1])); ov.appendChild(row);
    });
    box.appendChild(ov);
    // Verrouillage : seulement pour un mois terminé (ou déjà verrouillé) ; l'historique est inscrit côté serveur.
    if (!S.readOnly && curGran() === 'month' && (s.month < todayIso().slice(0, 7) || s.lock)) {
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
    else if (inv) b.push(e.paid ? tr('payée le') + ' ' + shortDay(e.paidOn) : e.paidAmount > 0 ? tr('partiellement payée') : tr('à payer'));
    if (!e.cancelled && e.source === 'saisie' && inv) { b.push(tr(e.receipt ? 'facture jointe' : 'sans facture')); if (e.taxNoMissing) b.push(tr('n° de taxe absent')); }
    return b;
  }
  function visible(e) {
    if (e.type === 'pay' || e.source === 'annulation') return false; // paiements et annulations se lisent dans le Journal et dans le détail de la saisie
    return S.filter === 'all' || S.filter === e.type || (S.filter === 'enc' && e.type === 'bdj') ||  (S.filter === 'nodoc' && (e.type === 'ach' || e.type === 'chg') && !e.receipt && !e.cancelled);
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
        left.appendChild(el('span', 'comptaLineSub', [e.type === 'enc' ? tr('Paiement reçu') : e.type === 'bdj' ? tr('Bilan du jour') : e.type === 'vte' ? tr('Vente') : e.type === 'nc' ? tr('Note de crédit') : e.type === 'ver' ? tr('Versement à soi') : e.type === 'man' ? tr('Écriture manuelle') : e.type === 'ouv' ? tr('Soldes de départ') : e.type === 'amo' ? tr('Amortissement') : e.type === 'sto' ? tr('Stock') : tr(CAT[e.category] || '')].concat(badges(e)).filter(Boolean).join(' · ')));
        r.appendChild(left); r.appendChild(el('span', 'comptaAmount', money(e.total)));
        r.addEventListener('click', function () { openDetail(e); }); card.appendChild(r);
      });
      grp.appendChild(card); box.appendChild(grp);
    });
  }

  // ----- Journal : par jour, débit / crédit -----
  function pageJournal(box) {
    var es = S.journal.entries;
    box.appendChild(el('p', 'comptaDetailSub', tr('Les écritures sont passées automatiquement ; ce tableau sert à votre comptable.')));
    if (!es.length) box.appendChild(el('p', 'comptaEmpty', tr(curGran() === 'month' ? 'Aucune écriture ce mois-ci.' : 'Aucune écriture sur cette période.')));
    var byDay = {}; es.forEach(function (e) { (byDay[e.date] = byDay[e.date] || []).push(e); });
    Object.keys(byDay).sort().forEach(function (d) {
      var grp = el('section', 'comptaDay'); grp.appendChild(el('p', 'cmpBlockTitle', dayLabel(d)));
      byDay[d].forEach(function (e) { var c = el('div', 'comptaEntry cmpGlass'); c.appendChild(el('p', 'comptaEntryTitle', e.label)); if (e.type === 'man') c.appendChild(el('p', 'comptaDetailSub', tr('Manuelle'))); if (e.type === 'ouv') c.appendChild(el('p', 'comptaDetailSub', tr('Soldes de départ'))); c.appendChild(linesTable(e)); grp.appendChild(c); });
      box.appendChild(grp);
    });
    var items = [['Plan comptable', openPlan], ['Clôture d’exercice', openClosing], ['Immobilisations', openImmo], ['Stocks', openStocks], ['Accès comptable', openAccess], ['Bilan', function () { S.page = 'bilan'; build(); }]];
    if (!S.readOnly) items.push(['Rapprochement bancaire', openBank], ['Écriture manuelle', openManual], ['Soldes de départ', openOpening]);
    var cb = el('button', 'cmpBtn cmpBtnIdle', tr('Pour votre comptable')); cb.type = 'button';
    cb.addEventListener('click', function () { // un seul bouton : la liste des outils réservés au comptable (T02 à T18)
      var m = modal(tr('Pour votre comptable')); m.body.appendChild(el('p', 'comptaDetailSub', tr('Outils et écritures destinés à votre comptable.')));
      var l = el('div', 'comptaFormFields'); items.forEach(function (it) { var x = el('button', 'cmpBtn cmpBtnIdle', tr(it[0])); x.type = 'button'; x.addEventListener('click', function () { m.close(); it[1](); }); l.appendChild(x); }); m.body.appendChild(l);
    });
    var foot = el('div', 'comptaJournalFoot'); foot.appendChild(cb); box.appendChild(foot);
  }
  function linesTable(e) {
    var t = el('div', 'comptaLines');
    var h = el('div', 'comptaLn comptaLnHead'); h.appendChild(el('span', null, tr('Compte'))); h.appendChild(el('span', null, tr('Débit'))); h.appendChild(el('span', null, tr('Crédit'))); t.appendChild(h);
    e.lines.forEach(function (l) {
      var r = el('div', 'comptaLn'); r.appendChild(el('span', null, l.account + ' ' + tr(l.name || ACC[l.account] || '')));
      r.appendChild(el('span', 'comptaNum', l.debit ? money(l.debit) : '')); r.appendChild(el('span', 'comptaNum', l.credit ? money(l.credit) : '')); t.appendChild(r);
    });
    return t;
  }

  // ----- État des résultats -----
  function pageResultats(box) {
    var r = S.results, card = el('div', 'comptaStatement cmpGlass');
    function line(label, amount, strong) { var row = el('div', 'comptaRow cmpSepRow' + (strong ? ' strong' : '')); row.appendChild(el('span', null, label)); row.appendChild(el('b', 'comptaNum', money(amount))); card.appendChild(row); }
    function sec(title, items) { if (!items.length) return; card.appendChild(el('p', 'comptaSecTitle', tr(title))); items.forEach(function (l) { line(tr(l.name || ACC[l.account] || ''), l.amount); }); }
    sec('Produits', r.revenue); line(tr('Ventes'), r.sales, true);
    sec('Coût des produits vendus', r.cogs); line(tr('Marge brute'), r.grossMargin, true);
    sec('Charges d’exploitation', r.opex); line(tr('Charges'), r.charges, true);
    line(tr('Résultat'), r.result, true);
    box.appendChild(card);
    if (!r.sales) box.appendChild(el('p', 'comptaDetailSub', tr('Les ventes viennent des factures et du bilan de fin de journée.')));
    taxBlock(box); // T01 (27 déc. 2026) : taxes perçues, récupérables et net de la plage
    // Prévu contre réel (24 déc. 2026) : sous les chiffres, charges budgétées de la plage ; le bloc n'apparaît que s'il y en a (rien d'ajouté sinon).
    if (TMT.comptaBudget && TMT.comptaBudget.renderReelBlock) TMT.comptaBudget.renderReelBlock(box, { act: function () { return S.act; }, query: function () { return qs().replace(/^\?activityId=[^&]*/, ''); }, el: el, tr: tr, money: money, call: call });
  }

  // ----- Bilan comptable (T05, 27 déc. 2026) : actif, passif et capitaux propres à une date (GET /api/compta/balance-sheet) ; le résultat cumulé court depuis le début de l'activité (aucune clôture d'exercice) -----
  function pageBilan(box) {
    var b = S.bil, key = S.act + '|' + (S.range ? S.range.to : ''), act = S.act;
    if (b.key !== key || !b.date) { b.key = key; b.date = S.range && S.range.to < todayIso() ? S.range.to : todayIso(); b.data = null; } // défaut : fin de la plage affichée, plafonnée à aujourd'hui
    var fw = el('label', 'comptaField'), di = el('input'); di.type = 'date'; di.value = b.date; di.min = '2000-01-01'; di.max = '2100-12-31';
    fw.appendChild(el('span', 'comptaFieldLabel', tr('Bilan au'))); fw.appendChild(di); box.appendChild(fw);
    var out = el('div', 'comptaBilan'); box.appendChild(out);
    function paint() {
      out.textContent = ''; var d = b.data; if (!d) return;
      var card = el('div', 'comptaStatement cmpGlass');
      function row(label, amount, strong) { var r = el('div', 'comptaRow cmpSepRow' + (strong ? ' strong' : '')); r.appendChild(el('span', null, label)); r.appendChild(el('b', 'comptaNum', money(amount))); card.appendChild(r); }
      [['Actif', d.actif, 'Total de l’actif'], ['Passif', d.passif, 'Total du passif'], ['Capitaux propres', d.capitaux, 'Total des capitaux propres']].forEach(function (s) {
        card.appendChild(el('p', 'comptaSecTitle', tr(s[0])));
        s[1].lines.forEach(function (l, i) {
          row(l.account ? l.account + ' ' + tr(l.name) : tr(l.name), l.amount);
          if (d.immobilisations && s[0] === 'Actif' && (l.account === '1500' || l.account === '1590') && !(s[1].lines[i + 1] && s[1].lines[i + 1].account === '1590')) row(tr('Immobilisations nettes (valeur nette)'), d.immobilisations.net); // T16 : information, déjà comprise dans le total de l'actif
        });
        row(tr(s[2]), s[1].total, true);
      });
      row(d.equilibre === 0 ? tr('Actif = Passif + Capitaux propres') + ' ✓' : tr('Écart : actif − (passif + capitaux propres)'), d.equilibre, true);
      out.appendChild(card);
      out.appendChild(el('p', 'comptaDetailSub', tr('Résultat cumulé depuis le début de l’activité (aucune clôture d’exercice).')));
    }
    function fetchBil() {
      var n = ++b.n, day = b.date; b.data = null; out.textContent = '';
      call('GET', '/api/compta/balance-sheet?activityId=' + encodeURIComponent(act) + '&date=' + day).then(function (r) {
        if (n !== b.n || act !== S.act || !out.isConnected) return; b.data = r; paint();
      }, function (e) { if (n !== b.n || !out.isConnected) return; out.textContent = ''; out.appendChild(el('p', 'msg comptaMsg', e.message)); });
    }
    di.addEventListener('change', function () { if (!di.value) { di.value = b.date; return; } b.date = di.value; fetchBil(); });
    fetchBil();
  }

  // Taxes (TPS/TVQ), T01 : chiffres du journal pour la plage affichée (GET /api/compta/tax-report) ; le signe du net donne « à remettre » ou « à recouvrer ».
  function taxBlock(box) {
    var act = S.act, wrap = el('div', 'cbReelBlock');
    call('GET', '/api/compta/tax-report' + qs()).then(function (d) {
      if (!box.isConnected || act !== S.act) return;
      wrap.appendChild(el('p', 'cmpBlockTitle', tr('Taxes (TPS/TVQ)')));
      var card = el('div', 'comptaList cmpGlass');
      function row(label, amount, strong) { var rw = el('div', 'comptaRow cmpSepRow' + (strong ? ' strong' : '')); rw.appendChild(el('span', null, label)); rw.appendChild(el('b', 'comptaNum', money(amount))); card.appendChild(rw); }
      function netLabel(n, name) { return tr(name) + ' · ' + tr(n < 0 ? 'à recouvrer' : 'à remettre'); }
      [['TPS', d.tps], ['TVQ', d.tvq]].forEach(function (k) {
        row(tr(k[0]) + ' · ' + tr('perçue'), k[1].collected); row(tr(k[0]) + ' · ' + tr('récupérable'), k[1].recoverable); row(netLabel(k[1].net, k[0]), Math.abs(k[1].net), true);
      });
      row(netLabel(d.total.net, 'Total'), Math.abs(d.total.net), true);
      wrap.appendChild(card); box.appendChild(wrap);
    }, function () { /* bloc facultatif */ });
  }

  // ----- Facturation (lot 7, 23 déc. 2026) : clients, factures, soumissions ; la page vit dans js/compta-factures.js, qui reçoit les outils communs de cet écran -----
  function pageFacturation(box) {
    if (!TMT.comptaFactures) return;
    TMT.comptaFactures.render(box, { ro: function () { return S.readOnly; }, act: function () { return S.act; }, el: el, tr: tr, money: money, toCents: toCents, taxes: taxes, call: call, modal: modal, todayIso: todayIso, addDays: addDays, shortDay: shortDay, dayLabel: dayLabel, reload: load, openDetail: openDetail, openForm: openForm });
  }

  // ----- Budget et prévisions (lot 9, 23 déc. 2026) : budget par catégorie, prévu / réel, trésorerie prévue, seuil de rentabilité ; la page vit dans js/compta-budget.js (mois = celui de la plage affichée) -----
  function pageBudget(box) {
    if (!TMT.comptaBudget) return;
    TMT.comptaBudget.render(box, { ro: function () { return S.readOnly; }, act: function () { return S.act; }, month: function () { return S.ref.slice(0, 7); }, el: el, tr: tr, money: money, toCents: toCents, call: call, shortDay: shortDay });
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
  function shrink(f, maxSide) {
    return new Promise(function (ok) {
      var url = URL.createObjectURL(f), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, (maxSide || 1600) / Math.max(w, h));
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
  var recusRefused = false; // accord refusé : une seule demande par ouverture de l'application
  function importBtn(label, onFile, accept, multiple) { // composant commun .cmpBtn (variante neutre) + un <input type=file> sans capture ; multiple : onFile reçoit la liste des fichiers choisis (T10)
    var btn = el('button', 'cmpBtn cmpBtnIdle comptaImportBtn'); btn.type = 'button';
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M6 4h12M12 20V8M7 13l5-5 5 5'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path); btn.appendChild(svg); btn.appendChild(el('span', null, tr(label)));
    var inp = el('input'); inp.type = 'file'; inp.accept = accept || 'image/*,application/pdf'; if (multiple) inp.multiple = true; inp.hidden = true; inp.setAttribute('aria-hidden', 'true'); inp.tabIndex = -1;
    btn.addEventListener('click', function () { inp.click(); });
    inp.addEventListener('change', function () { var fs = Array.prototype.slice.call(inp.files || []); inp.value = ''; if (fs.length) onFile(multiple ? fs : fs[0], btn); });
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
  function receiptFileUrl(rid) { return '/api/compta/receipts/' + rid + '?activityId=' + S.act; }
  // T10 : envoie chaque fichier choisi séparément (un échec n'annule pas les réussites) ; résout { fails: ['nom : message', ...] }. send(p) reçoit le fichier préparé (contrôles de type et de taille côté navigateur, puis revérifiés par le serveur).
  function sendFiles(files, send) {
    var fails = [];
    return files.reduce(function (chain, f) {
      return chain.then(function () { return prepareFile(f).then(send); }).then(null, function (er) { fails.push((f.name || tr('Fichier')) + ' : ' + er.message); });
    }, Promise.resolve()).then(function () { return { fails: fails }; });
  }

  // T08 : bloc « paiements » d'un achat / d'une charge / d'une facture (détail), UN seul composant : « Payé · Solde », la liste des paiements (date, montant, « Annuler ce paiement » avec confirmation) et, tant qu'il reste un solde,
  // « Enregistrer un paiement » (Montant prérempli au solde, Date du paiement). doc = vue détaillée du serveur (payments, paidAmount, balance, total) ; o = { ro, cancelled, minDate, payUrl, run(promesse), msg }. Le serveur fait foi (dépassement refusé, mois verrouillé).
  function paymentsBlock(m, doc, o) {
    var paid = doc.paidAmount || 0, bal = doc.balance != null ? doc.balance : Math.max(0, doc.total - paid), facts = el('div', 'comptaFacts');
    var cur = doc.currency || '', fb = cur ? doc.foreignBalance || 0 : 0, ft = cur ? (typeof doc.foreign === 'number' ? doc.foreign : doc.foreign.total) : 0; // T17 : document en devise : payé et solde dans sa devise (CAD à côté du solde)
    [['Payé', cur ? fxMoney(ft - fb, cur) : money(paid)], ['Solde', cur ? fxMoney(fb, cur) + ' · ' + money(bal) : money(bal)]].forEach(function (x) { var r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', tr(x[0]))); r.appendChild(el('b', null, x[1])); facts.appendChild(r); });
    m.body.appendChild(facts);
    (doc.payments || []).forEach(function (p) {
      var f = el('div', 'comptaFacts'), r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', tr('Payé le') + ' ' + shortDay(p.date) + ' ' + p.date.slice(0, 4))); r.appendChild(el('b', null, p.currency ? fxMoney(p.foreign, p.currency) : money(p.amount))); f.appendChild(r); m.body.appendChild(f);
      if (p.currency) m.body.appendChild(fxNote(fxLine(p.foreign, p.currency, p.rateMicro) + ' (' + tr('encaissé ou versé') + ')'));
      if (o.ro || o.cancelled) return;
      var x = el('button', 'cmpBtn cmpBtnIdle', tr('Annuler ce paiement')); x.type = 'button';
      x.addEventListener('click', function () {
        TMT.ui.confirm(tr('Annuler ce paiement de') + ' ' + money(p.amount) + ' ?\n' + tr('Une écriture inverse est passée ; le solde est recalculé.'), { danger: true, ok: tr('Annuler ce paiement') }).then(function (ok) {
          if (ok) o.run(call('POST', '/api/compta/payments/' + p.id + '/cancel', { activityId: S.act }));
        });
      });
      m.body.appendChild(x);
    });
    if (o.ro || o.cancelled || bal <= 0 || (cur && fb <= 0)) return;
    var aw = el('label', 'comptaField'), ai = el('input'); ai.type = 'text'; ai.inputMode = 'decimal'; ai.autocomplete = 'off'; ai.maxLength = 14; ai.value = ((cur ? fb : bal) / 100).toFixed(2).replace('.', ',');
    aw.appendChild(el('span', 'comptaFieldLabel', tr('Montant') + (cur ? ' (' + cur + ')' : ''))); aw.appendChild(ai); m.body.appendChild(aw);
    var ri = null; // T17 : taux du jour du paiement, obligatoire pour un document en devise ; l'écart avec le taux du document devient un gain ou une perte de change (serveur)
    if (cur) { ri = el('input'); ri.type = 'text'; ri.inputMode = 'decimal'; ri.autocomplete = 'off'; ri.maxLength = 12; ri.placeholder = '1,3650'; var rw = el('label', 'comptaField'); rw.appendChild(el('span', 'comptaFieldLabel', tr('Taux du jour') + ' : ' + tr('$ CA pour 1') + ' ' + cur)); rw.appendChild(ri); m.body.appendChild(rw); }
    var pw = el('label', 'comptaField'), pd = el('input'); pd.type = 'date'; pd.value = todayIso(); if (o.minDate) pd.min = o.minDate; pw.appendChild(el('span', 'comptaFieldLabel', tr('Date du paiement'))); pw.appendChild(pd); m.body.appendChild(pw);
    var pay = el('button', 'cmpBtn', tr('Enregistrer un paiement')), pm = el('p', 'msg comptaMsg comptaPayMsg'); pay.type = 'button'; // pm : message sous le bouton, visible sans défiler
    function say(t) { pm.textContent = t; if (t && pm.scrollIntoView) pm.scrollIntoView({ block: 'nearest' }); }
    pay.addEventListener('click', function () {
      var amt = toCents(ai.value); say('');
      if (amt === null || amt <= 0) { say(tr('Indiquez un montant supérieur à 0, par exemple 250,00.')); return; }
      if (cur) {
        if (amt > fb) { say(tr('Ce paiement dépasse le solde restant') + ' (' + fxMoney(fb, cur) + ').'); return; }
        if (parseRate(ri.value) === null) { say(tr('Indiquez le taux du jour, par exemple 1,3650.')); return; }
        o.run(call('POST', o.payUrl, { activityId: S.act, date: pd.value || todayIso(), amount: amt, rate: ri.value.trim() })); return;
      }
      if (amt > bal) { say(tr('Ce paiement dépasse le solde restant') + ' (' + money(bal) + ').'); return; }
      o.run(call('POST', o.payUrl, { activityId: S.act, date: pd.value || todayIso(), amount: amt }));
    });
    m.body.appendChild(pay); m.body.appendChild(pm);
  }
  TMT.comptaFichiers = { importBtn: importBtn, prepare: prepareFile, fileRow: fileRow, sizeLabel: sizeLabel }; // réutilisé par compta-factures.js (pièce jointe d'une facture ou soumission, T15) : mêmes composants que les justificatifs
  TMT.comptaPaiements = { block: paymentsBlock };
  TMT.comptaDevises = { fields: fxFields, fmt: fxMoney, line: fxLine, note: fxNote, parseRate: parseRate, conv: convFx, rateText: rateText, CURS: CURS }; // T17 : réutilisé par compta-factures.js (facture et soumission en devise) // réutilisé par compta-factures.js (détail d'une facture)

  function openDetail(e, note) {
    if ((e.type === 'ach' || e.type === 'chg') && e.source === 'saisie' && !e.cancelled && e.payments === undefined) { // la liste du journal ne porte pas les paiements : relire la saisie en détail
      call('GET', '/api/compta/entries/' + e.id + '?activityId=' + encodeURIComponent(S.act)).then(function (v) { openDetail(v, note); }, function () { e.payments = []; openDetail(e, note); });
      return;
    }
    var fmsg = null, m = modal(e.label); m.body.appendChild(el('p', 'comptaDetailSub', dayLabel(e.date) + ' · ' + money(e.total)));
    if (e.cancelled) m.body.appendChild(el('p', 'comptaWarn', tr('Annulée le') + ' ' + shortDay(e.rev.date) + ' ' + tr('au moyen d’une écriture inverse. L’écriture d’origine reste au journal.')));
    m.body.appendChild(linesTable(e));
    if (e.currency) m.body.appendChild(fxNote(tr('Montant en devise') + ' : ' + fxLine(e.foreign, e.currency, e.rateMicro))); // T17 : devise d'origine ; le journal reste en CAD
    if (e.type === 'bdj' && e.source === 'saisie') m.body.appendChild(el('p', 'comptaDetailSub', tr('Écart de caisse') + ' : ' + (e.cashGap === 0 ? money(0) + ' ✓' : money(Math.abs(e.cashGap)) + ' (' + tr(e.cashGap > 0 ? 'manque' : 'excédent') + ')')));
    var repartit = e.type === 'ver' && e.versement && e.versement.status === 'confirmed'; // déjà réparti dans le Patrimoine : l'annulation est refusée par le serveur
    if (e.type === 'ver' && e.versement) { var vf = el('div', 'comptaFacts'), vr = el('div', 'comptaRow'); vr.appendChild(el('span', 'comptaDetailSub', tr('Revenu dans Capital'))); vr.appendChild(el('b', null, tr(repartit ? 'Réparti' : e.versement.status === 'cancelled' ? 'Annulé' : 'Provisoire'))); vf.appendChild(vr); m.body.appendChild(vf); }
    if (e.type === 'ach' || e.type === 'chg') {
      var inv = el('div', 'comptaFacts');
      [['Paiement', e.paid ? tr('Payée le') + ' ' + shortDay(e.paidOn) : e.paidAmount > 0 ? tr('Partiellement payée') : tr('À payer')]].concat(e.type === 'ach' && e.dueDate ? [['Échéance', shortDay(e.dueDate) + ' ' + e.dueDate.slice(0, 4)]] : []).concat(e.supplierRef ? [['N° de facture du fournisseur', e.supplierRef]] : []).concat(e.lines.some(function (l) { return l.account === '1300'; }) ? [['N° TPS du fournisseur', e.tpsNo || tr('Absent')]] : []).concat(e.lines.some(function (l) { return l.account === '1310'; }) ? [['N° TVQ du fournisseur', e.tvqNo || tr('Absent')]] : []).forEach(function (f) { var r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', tr(f[0]))); r.appendChild(el('b', null, f[1])); inv.appendChild(r); });
      m.body.appendChild(inv);
      var fb = el('div', 'comptaFileBlock'); fb.appendChild(el('span', 'comptaFieldLabel', tr('Justificatifs'))); m.body.appendChild(fb);
      var rcs = e.receipts || [], canAdd = !S.readOnly && !e.cancelled && e.source === 'saisie', canEdit = canAdd && !e.receiptsLocked; // T10 : mois verrouillé = ajout seul
      fmsg = el('p', 'msg comptaMsg'); // message sous les boutons, visible sans défiler
      function sayF(t) { fmsg.textContent = t; if (t && fmsg.scrollIntoView) fmsg.scrollIntoView({ block: 'nearest' }); }
      function reopen() { return call('GET', '/api/compta/entries/' + e.id + '?activityId=' + encodeURIComponent(S.act)).then(function (v) { m.close(); load(); openDetail(v); }); }
      rcs.forEach(function (r) { // consultables même si la saisie est annulée : ouverts dans le visualiseur du navigateur
        fb.appendChild(fileRow({ name: r.fileName, sub: sizeLabel(r.size), mime: r.mimeType, src: receiptFileUrl(r.id), href: receiptFileUrl(r.id), aside: el('span', 'comptaFileAside', tr('Voir')) }));
        if (!canEdit) return;
        var act = el('div', 'comptaFileActions');
        act.appendChild(importBtn('Remplacer', function (f, btn) {
          btn.disabled = true; sayF('');
          prepareFile(f).then(function (p) { return call('PUT', '/api/compta/receipts/' + r.id, { activityId: S.act, dataUrl: p.dataUrl, fileName: p.fileName, mimeType: p.mimeType }); })
            .then(function () { return reopen(); }, function (er) { sayF(er.message); btn.disabled = false; });
        }));
        var rm = el('button', 'comptaFileRm', tr('Retirer')); rm.type = 'button';
        rm.addEventListener('click', function () {
          TMT.ui.confirm(tr('Retirer ce justificatif') + ' (' + r.fileName + ') ?', { danger: true, ok: tr('Retirer') }).then(function (ok) {
            if (!ok) return; rm.disabled = true; sayF('');
            call('DELETE', '/api/compta/receipts/' + r.id + '?activityId=' + encodeURIComponent(S.act)).then(function () { return reopen(); }, function (er) { sayF(er.message); rm.disabled = false; });
          });
        });
        act.appendChild(rm); fb.appendChild(act);
      });
      if (!rcs.length) fb.appendChild(el('span', 'comptaDetailSub', tr('Absente')));
      if (canAdd && rcs.length < 10) fb.appendChild(importBtn('Ajouter un justificatif', function (fs, btn) {
        btn.disabled = true; sayF('');
        sendFiles(fs.slice(0, 10 - rcs.length), function (p) { return call('POST', '/api/compta/entries/' + e.id + '/receipts', { activityId: S.act, dataUrl: p.dataUrl, fileName: p.fileName, mimeType: p.mimeType }); }) // les fichiers valides sont gardés même si un autre est refusé : le détail se rouvre avec un message par fichier refusé
          .then(function (r) { return call('GET', '/api/compta/entries/' + e.id + '?activityId=' + encodeURIComponent(S.act)).then(function (v) { m.close(); load(); openDetail(v, r.fails.join('\n')); }); })
          .then(null, function (er) { sayF(er.message); btn.disabled = false; });
      }, null, true));
      if (canAdd && e.receiptsLocked) fb.appendChild(el('p', 'comptaDetailSub', tr('Mois verrouillé : vous pouvez seulement ajouter un justificatif.')));
      fb.appendChild(fmsg);
    }
    var msg = el('p', 'msg comptaMsg'); m.body.appendChild(msg);
    if (note) { if (fmsg) { fmsg.textContent = note; if (fmsg.scrollIntoView) fmsg.scrollIntoView({ block: 'nearest' }); } else msg.textContent = note; } // le message d'un envoi de justificatifs s'affiche sous « Ajouter un justificatif », visible sans défiler
    function done(p) { return p.then(function () { m.close(); return load(); }, function (er) { msg.textContent = er.message; }); }
    if ((e.type === 'ach' || e.type === 'chg') && e.source === 'saisie' && !e.cancelled) paymentsBlock(m, e, { ro: S.readOnly, cancelled: e.cancelled, minDate: e.date, payUrl: '/api/compta/entries/' + e.id + '/pay', msg: msg, run: done });
    if (repartit && !e.cancelled) m.body.appendChild(el('p', 'comptaDetailSub', tr('Ce versement est déjà réparti dans votre patrimoine : il ne s’annule plus ici.')));
    else if (!S.readOnly && !e.cancelled && e.source === 'saisie' && e.type !== 'vte' && e.type !== 'nc') { // une vente se corrige en annulant sa facture, une note de crédit en l'annulant dans Facturation
      var man = e.type === 'man' || e.type === 'bdj', cx = el('button', 'cmpBtn cmpBtnDanger', tr(man ? 'Annuler l’écriture' : 'Annuler cette saisie')); cx.type = 'button'; // R4 : action rare, tout en bas, séparée, en rouge
      cx.addEventListener('click', function () {
        TMT.ui.confirm(tr('Annuler') + ' « ' + e.label + ' » ?\n' + tr('Une écriture inverse du même montant est passée, à votre nom. L’écriture d’origine reste visible.'), { danger: true, ok: tr(man ? 'Annuler l’écriture' : 'Annuler la saisie') }).then(function (ok) {
          if (ok) done(call('POST', '/api/compta/entries/' + e.id + '/cancel', { activityId: S.act }));
        });
      });
      m.body.appendChild(cx); m.body.appendChild(el('p', 'comptaDetailSub', tr(man ? 'Une écriture enregistrée ne se supprime pas : l’annulation passe une écriture inverse, datée et signée.' : 'Une saisie enregistrée ne se supprime pas : l’annulation passe une écriture inverse, datée et signée.')));
    }
  }

  // ----- Nouvelle saisie (sans lecture de facture) -----
  function openForm(opts) {
    var payable = !!(opts && opts.payable); // « Nouvelle facture à payer » (vue Achats de Facturation) : le même formulaire d'achat, sans choix de type ni de paiement, avec échéance et n° du fournisseur
    var F = { touched: {}, type: 'ach', date: todayIso(), dueDate: addDays(todayIso(), 30), supplierRef: '', supplier: '', category: '1200', form: 'salaire', note: '', amount: '', currency: '', rate: '', taxMode: 'tpstvq', tpsNo: '', tvqNo: '', paid: false, files: [], card: '', cash: '', sales: '' };
    var m = modal(tr(payable ? 'Nouvelle facture à payer' : 'Saisir une dépense')), b = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg');
    m.card.classList.add('comptaCardSaisie'); // hauteur fixe : la fenêtre ne bouge pas entre Achat, Charge et Encaissement
    if (!payable) { var lk = el('button', 'comptaLinkBtn', tr('Facturer un client')); lk.type = 'button'; lk.addEventListener('click', function () { m.close(); S.page = 'facturation'; pageOpen = false; build(); }); m.body.appendChild(lk); } // une facture à un client se crée dans Facturation
    m.body.appendChild(b); m.body.appendChild(msg);
    var save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); save.type = 'button'; save.disabled = true;
    function seg(label, options, get, set) {
      var s = el('div', 'cmpSeg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', tr(label));
      options.forEach(function (o) { var x = el('button', get() === o[0] ? 'on' : '', tr(o[1])); x.type = 'button'; x.setAttribute('aria-pressed', get() === o[0] ? 'true' : 'false'); x.addEventListener('click', function () { set(o[0]); paint(); }); s.appendChild(x); });
      return s;
    }
    function field(label, input) { var w = el('label', 'comptaField'); w.appendChild(el('span', 'comptaFieldLabel', tr(label))); w.appendChild(input); return w; }
    function text(key, ph, mode, max) { var i = el('input'); i.type = 'text'; i.value = F[key]; i.placeholder = ph ? tr(ph) : ''; if (mode) i.inputMode = mode; i.maxLength = max || 80; i.autocomplete = 'off'; i.addEventListener('input', function () { F[key] = i.value; F.touched[key] = true; refresh(true); }); return i; }
    function missing() { // « Il manque : fournisseur, montant » (libellé de la maquette)
      var m = [];
      if (F.type === 'enc') { var k = toCents(F.card || '0'), h = toCents(F.cash || '0'); if (k == null || h == null || k + h <= 0) m.push('montant'); }
      else if (F.type === 'bdj') { var bs = toCents(F.sales), bk = toCents(F.card || '0'), bh = toCents(F.cash || '0'); if (!bs || bs <= 0) m.push('ventes'); if (bk == null || bh == null || bk + bh <= 0) m.push('montant encaissé'); }
      else if (F.type === 'ver') { var vc = toCents(F.amount); if (!vc || vc <= 0) m.push('montant'); }
      else { if (!F.supplier.trim()) m.push('fournisseur'); var c = toCents(F.amount); if (!c || c <= 0) m.push('montant'); if (F.currency && parseRate(F.rate) === null) m.push('taux'); if (payable && (!F.dueDate || F.dueDate < F.date)) m.push('échéance'); }
      return m.length ? tr('Il manque') + ' : ' + m.map(tr).join(', ') : '';
    }
    var recap = null;
    function refresh(typing) { var w = missing(); save.textContent = w || tr('Enregistrer'); save.disabled = !!w; save.classList.toggle('cmpBtnInactif', !!w); if (recap) { paintRecap(); if (typing && F.type === 'bdj' && recap.scrollIntoView) recap.scrollIntoView({ block: 'nearest' }); } } // Bilan du jour : le récapitulatif (taxes, écart de caisse) reste visible pendant la saisie des montants
    function say(t) { msg.textContent = t; if (t && msg.scrollIntoView) msg.scrollIntoView({ block: 'nearest' }); } // erreur d'enregistrement : visible sans défiler
    function paintRecap() {
      recap.textContent = '';
      if (F.type === 'bdj') { // T11 : taxes et écart de caisse en direct (même calcul que le serveur, qui fait foi)
        var bc = toCents(F.sales) || 0, bt = taxes(bc, F.taxMode), got = (toCents(F.card || '0') || 0) + (toCents(F.cash || '0') || 0), gap = bt.total - got;
        [['TPS', money(bt.tps)], ['TVQ', money(bt.tvq)], ['Total TTC', money(bt.total)], ['Encaissé', money(got)], ['Écart de caisse', gap === 0 ? money(0) + ' ✓' : money(Math.abs(gap)) + ' (' + tr(gap > 0 ? 'manque' : 'excédent') + ')']].forEach(function (r) {
          var row = el('div', 'comptaRow' + (r[0] === 'Total TTC' ? ' strong' : '')); row.appendChild(el('span', null, tr(r[0]))); row.appendChild(el('b', 'comptaNum', r[1])); recap.appendChild(row);
        });
        return;
      } var c = toCents(F.amount) || 0, t = taxes(c, F.taxMode);
      if (F.currency) { var rm = parseRate(F.rate); recap.appendChild(fxNote(c > 0 && rm ? tr('Total payé') + ' : ' + fxLine(c, F.currency, rm) : tr('Indiquez le montant et le taux.'))); return; } // T17 : en devise, ni TPS ni TVQ ; conversion affichée
      [['TPS', t.tps], ['TVQ', t.tvq], ['Total payé', t.total]].forEach(function (r) { var row = el('div', 'comptaRow' + (r[0] === 'Total payé' ? ' strong' : '')); row.appendChild(el('span', null, tr(r[0]))); row.appendChild(el('b', 'comptaNum', money(r[1]))); recap.appendChild(row); });
    }
    // Lecture automatique du reçu (photo seulement, UNE lecture par import) : la proposition préremplit les champs encore vides, jamais ceux déjà remplis ou touchés ; rien n'est enregistré.
    // Sans la fonction (serveur : RECUS_AUTO absent, compte gratuit, clé absente) la réponse est « indisponible » et rien ne change à l'écran.
    function readReceipt(f, p) {
      if ((F.type !== 'ach' && F.type !== 'chg') || !/^image\/(jpeg|png|webp)$/.test(p.mimeType) || !TMT.comptaRecus) return;
      shrink(f, 1300).then(function (b) { return b ? readUrl(b) : p.dataUrl; }, function () { return p.dataUrl; }).then(function (url) {
        var mt = (/^data:([^;,]+)/.exec(url) || [])[1] || p.mimeType;
        function send() { return call('POST', '/api/compta/recus/lire', { activityId: S.act, dataUrl: url, fileName: 'recu', mimeType: mt }); }
        return send().then(function (r) {
          if (r && r.available && r.consent === false) { // Loi 25 : l'image part chez un tiers ; accord demandé avant le premier envoi, mémorisé par compte
            if (recusRefused) return null;
            // TEXTE À FAIRE VALIDER PAR ÉMILIEN / JURISTE (libellé neutre provisoire ; aucun texte juridique rédigé)
            return TMT.ui.confirm(tr('Pour lire ce reçu, la photo est envoyée à un fournisseur d’intelligence artificielle (Anthropic), hors de Noèsis.') + '\n' + tr('Si vous refusez, la saisie reste entièrement manuelle.'), { ok: tr('Accepter') }).then(function (ok) {
              if (!ok) { recusRefused = true; return null; }
              return call('POST', '/api/compta/recus/accord', { activityId: S.act }).then(send);
            });
          }
          return r;
        });
      }).then(function (r) {
        if (!r || !r.available || !document.body.contains(m.veil)) return;
        if (r.message) { say(r.message); return; }
        if (F.type !== 'ach' && F.type !== 'chg') return;
        var done = r.fields ? TMT.comptaRecus.fill(F, r.fields, F.touched) : [];
        if (done.length) { paint(); say(tr('Champs préremplis à partir du reçu : vérifiez-les avant d’enregistrer.')); }
      }).then(null, function () { /* lecture impossible : saisie manuelle, rien à signaler */ });
    }
    function paint() {
      b.textContent = ''; recap = null;
      var tsc = el('div', 'comptaFiltersScroll'); // quatre types : la rangée défile comme celle des filtres des Saisies (même composant)
      if (!payable) tsc.appendChild(seg('Type', [['ach', 'Achat'], ['chg', 'Charge'], ['enc', 'Paiement reçu'], ['bdj', 'Bilan du jour'], ['ver', 'Versement']], function () { return F.type; }, function (v) { F.type = v; if (CATS[v]) F.category = CATS[v][0]; })); if (!payable) b.appendChild(tsc);
      var tOn = tsc.querySelector('.on'); if (tOn && tOn.scrollIntoView) tsc.scrollLeft = Math.max(0, tOn.offsetLeft - 16);
      var dr = el('div', 'comptaDate');
      var di = el('input'); di.type = 'date'; di.value = F.date; di.setAttribute('aria-label', tr('Date')); di.addEventListener('change', function () { if (di.value) { F.date = di.value; F.touched.date = true; paint(); } });
      dr.appendChild(seg('Date', [[todayIso(), 'Aujourd’hui'], [addDays(todayIso(), -1), 'Hier']], function () { return F.date; }, function (v) { F.date = v; F.touched.date = true; })); dr.appendChild(di); b.appendChild(dr);
      if (F.type === 'ver') { // versement à soi : forme, montant, note facultative ; aucun impôt ni retenue calculé
        var fsel = el('select'); VERS.forEach(function (k) { var o = el('option', null, tr(k[1])); o.value = k[0]; if (F.form === k[0]) o.selected = true; fsel.appendChild(o); }); fsel.addEventListener('change', function () { F.form = fsel.value; });
        b.appendChild(field('Versement à soi', fsel));
        b.appendChild(field('Montant', text('amount', '0,00', 'decimal')));
        b.appendChild(field('Note (facultatif)', text('note', '')));
        b.appendChild(el('p', 'comptaDetailSub', tr('Un revenu provisoire est créé dans Capital. Aucun impôt ni retenue n’est calculé : à valider avec votre comptable.')));
      } else if (F.type === 'bdj') { // ventes d'une journée NON facturées
        b.appendChild(el('p', 'comptaDetailSub', tr('Ne saisissez ici que les ventes qui ne sont pas facturées.')));
        b.appendChild(field('Ventes avant taxes', text('sales', '0,00', 'decimal')));
        var bsel = el('select'); TAXES.forEach(function (k) { var o = el('option', null, tr(k[1])); o.value = k[0]; if (F.taxMode === k[0]) o.selected = true; bsel.appendChild(o); }); bsel.addEventListener('change', function () { F.taxMode = bsel.value; paint(); }); b.appendChild(field('Taxes', bsel));
        b.appendChild(field('Comptant encaissé', text('cash', '0,00', 'decimal'))); b.appendChild(field('Carte encaissée', text('card', '0,00', 'decimal')));
        recap = el('div', 'comptaRecap cmpGlass'); b.appendChild(recap);
      } else if (F.type === 'enc') {
        b.appendChild(field('Carte', text('card', '0,00', 'decimal'))); b.appendChild(field('Comptant', text('cash', '0,00', 'decimal')));
      } else {
        b.appendChild(field('Fournisseur', text('supplier', 'Nom du fournisseur')));
        if (payable) { b.appendChild(field('N° de facture du fournisseur (facultatif)', text('supplierRef', '', null, 40))); var due = el('input'); due.type = 'date'; due.value = F.dueDate; due.addEventListener('change', function () { F.dueDate = due.value; refresh(); }); b.appendChild(field('Échéance', due)); }
        var sel = el('select'); CATS[F.type].forEach(function (k) { var o = el('option', null, tr(CAT[k])); o.value = k; if (F.category === k) o.selected = true; sel.appendChild(o); }); sel.addEventListener('change', function () { F.category = sel.value; });
        b.appendChild(field('Catégorie', sel));
        fxFields(b, F, field, function () { if (F.currency && F.taxMode !== 'exonere') F.taxMode = 'detaxe'; paint(); }, function () { refresh(true); }); // T17 : devise facultative (CAD par défaut) ; en devise, détaxé ou exonéré seulement
        b.appendChild(field(F.currency ? tr('Montant') + ' (' + F.currency + ')' : 'Montant avant taxes', text('amount', '0,00', 'decimal')));
        var tsel = el('select'); TAXES.filter(function (k) { return !F.currency || k[0] === 'detaxe' || k[0] === 'exonere'; }).forEach(function (k) { var o = el('option', null, tr(k[1])); o.value = k[0]; if (F.taxMode === k[0]) o.selected = true; tsel.appendChild(o); }); tsel.addEventListener('change', function () { F.taxMode = tsel.value; F.touched.taxMode = true; paint(); }); b.appendChild(field('Taxes', tsel));
        recap = el('div', 'comptaRecap cmpGlass'); b.appendChild(recap);
        if (F.taxMode === 'tps' || F.taxMode === 'tpstvq') {
          b.appendChild(field('N° de TPS', text('tpsNo', '123456789 RT0001')));
          if (F.taxMode === 'tpstvq') b.appendChild(field('N° de TVQ', text('tvqNo', '1234567890 TQ0001')));
          var miss = !F.tpsNo.trim() || (F.taxMode === 'tpstvq' && !F.tvqNo.trim());
          if (miss) b.appendChild(el('p', 'comptaWarn', tr('N° de taxe absent : la saisie sera marquée, vous pourrez l’enregistrer.')));
        }
        if (!payable) b.appendChild(seg('Paiement', [[true, 'Déjà payée'], [false, 'À payer']], function () { return F.paid; }, function (v) { F.paid = v; }));
        var fb = el('div', 'comptaFileBlock'); fb.appendChild(el('span', 'comptaFieldLabel', tr('Justificatifs')));
        F.files.forEach(function (fl, i) { // T10 : plusieurs fichiers, chacun retirable avant l'enregistrement
          var rm = el('button', 'comptaFileRm', tr('Retirer')); rm.type = 'button';
          rm.addEventListener('click', function () { if (fl.preview) URL.revokeObjectURL(fl.preview); F.files.splice(i, 1); paint(); });
          fb.appendChild(fileRow({ name: fl.fileName, sub: sizeLabel(fl.size) + ' · ' + tr('importée'), mime: fl.mimeType, src: fl.preview, aside: rm }));
        });
        if (F.files.length < 10) fb.appendChild(importBtn(F.files.length ? 'Ajouter un justificatif' : 'Importer', function (fs, btn) {
          btn.disabled = true; msg.textContent = '';
          var fails = [], room = 10 - F.files.length, first = null;
          fs.slice(0, room).reduce(function (ch, f) { return ch.then(function () { return prepareFile(f).then(function (p) { F.files.push(p); if (!first) first = { f: f, p: p }; }); }).then(null, function (er) { fails.push((f.name || tr('Fichier')) + ' : ' + er.message); }); }, Promise.resolve())
            .then(function () { paint(); if (fails.length) { msg.textContent = fails.join(' '); if (msg.scrollIntoView) msg.scrollIntoView({ block: 'nearest' }); } if (first && !fails.length) readReceipt(first.f, first.p); });
        }, null, true));
        b.appendChild(fb);
      }
      refresh();
    }
    m.body.appendChild(save); paint();
    TMT.ui.dockEnregistrer(save, m.veil); // R50 : le bouton remplace la barre des volets tant que la fenêtre est ouverte
    save.addEventListener('click', function () {
      if (F.type === 'ver') { // versement à soi : une route à part (journal + revenu provisoire de Capital)
        save.disabled = true;
        call('POST', '/api/compta/versements', { activityId: S.act, date: F.date, form: F.form, amount: toCents(F.amount), note: F.note.trim() }).then(function () { m.close(); S.page = 'saisies'; return load(); }, function (e) { say(e.message); save.disabled = false; });
        return;
      }
      var body = F.type === 'bdj' ? { type: 'bdj', date: F.date, sales: toCents(F.sales), taxMode: F.taxMode, card: toCents(F.card || '0'), cash: toCents(F.cash || '0') }
        : F.type === 'enc' ? { type: 'enc', date: F.date, card: toCents(F.card || '0'), cash: toCents(F.cash || '0') }
        : { type: F.type, date: F.date, supplier: F.supplier.trim(), category: F.category, amount: toCents(F.amount), taxMode: F.taxMode, tpsNo: F.tpsNo.trim(), tvqNo: F.tvqNo.trim(), paid: payable ? false : F.paid };
      if ((F.type === 'ach' || F.type === 'chg') && F.currency) { body.currency = F.currency; body.rate = F.rate.trim(); }
      if (payable) { body.dueDate = F.dueDate; body.supplierRef = F.supplierRef.trim(); }
      body.activityId = S.act; save.disabled = true;
      var files = F.type === 'enc' || F.type === 'bdj' ? [] : F.files;
      call('POST', '/api/compta/entries', body).then(function (made) {
        if (!files.length) return null;
        var fails = 0; // la saisie reste créée ; un fichier refusé n'annule pas les autres
        return files.reduce(function (ch, fl) {
          return ch.then(function () { return call('POST', '/api/compta/entries/' + made.id + '/receipts', { activityId: S.act, dataUrl: fl.dataUrl, fileName: fl.fileName, mimeType: fl.mimeType }); }).then(null, function () { fails++; });
        }, Promise.resolve()).then(function () { return fails ? made : null; });
      }).then(function (failed) {
        files.forEach(function (fl) { if (fl.preview) URL.revokeObjectURL(fl.preview); });
        m.close(); if (!payable) S.page = 'saisies';
        var p = load();
        if (failed) call('GET', '/api/compta/entries/' + failed.id + '?activityId=' + encodeURIComponent(S.act)).then(function (v) { openDetail(v, tr('La saisie est enregistrée, mais un justificatif n’a pas pu être envoyé. Touchez Ajouter un justificatif pour réessayer.')); }, function () { openDetail(failed, tr('La saisie est enregistrée, mais un justificatif n’a pas pu être envoyé. Touchez Ajouter un justificatif pour réessayer.')); });
        return p;
      }, function (e) { say(e.message); save.disabled = false; });
    });
  }

  // ---------- Écriture manuelle (T03, 27 déc. 2026) : date, libellé, 2 à 20 lignes (compte du plan effectif, débit OU crédit) ; le serveur refuse tout déséquilibre et tout mois verrouillé ----------
  function openManual() {
    if (S.act == null) return;
    var m = modal(tr('Écriture manuelle')), msg = el('p', 'msg comptaMsg'), choices = [];
    var F = { date: todayIso(), label: '', lines: [{ account: '', debit: '', credit: '' }, { account: '', debit: '', credit: '' }] };
    var b = el('div', 'comptaFormFields'), list = el('div', 'comptaManLines'), tot = el('div', 'comptaFacts'), save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer'));
    save.type = 'button'; save.disabled = true; m.body.appendChild(b); m.body.appendChild(msg);
    function sums() { var d = 0, c = 0; F.lines.forEach(function (l) { d += toCents(l.debit) || 0; c += toCents(l.credit) || 0; }); return { d: d, c: c }; }
    function lineOk(l) { var d = toCents(l.debit) || 0, c = toCents(l.credit) || 0; return !!l.account && (d > 0) !== (c > 0); }
    function missing() { // « Il manque : … »
      var w = [], t = sums();
      if (!F.label.trim()) w.push('libellé');
      if (!F.date) w.push('date');
      if (!F.lines.every(lineOk)) w.push('comptes et montants');
      else if (t.d !== t.c) w.push('équilibre');
      return w.length ? tr('Il manque') + ' : ' + w.map(tr).join(', ') : '';
    }
    function refresh() {
      var w = missing(), t = sums(); save.textContent = w || tr('Enregistrer'); save.disabled = !!w; save.classList.toggle('cmpBtnInactif', !!w);
      tot.textContent = '';
      [[tr('Total débits'), t.d], [tr('Total crédits'), t.c], [tr('Écart'), Math.abs(t.d - t.c)]].forEach(function (k) { var r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', k[0])); r.appendChild(el('b', null, money(k[1]))); tot.appendChild(r); });
    }
    function amount(l, key, label, other) { // un seul côté par ligne : saisir l'un vide l'autre
      var w = el('label', 'comptaField'), i = el('input'); i.type = 'text'; i.inputMode = 'decimal'; i.autocomplete = 'off'; i.placeholder = '0,00'; i.value = l[key]; i.maxLength = 14;
      i.addEventListener('input', function () { l[key] = i.value; if (i.value.trim()) { l[other] = ''; if (l.inputs[other]) l.inputs[other].value = ''; } refresh(); });
      l.inputs[key] = i; w.appendChild(el('span', 'comptaFieldLabel', tr(label))); w.appendChild(i); return w;
    }
    function paint() {
      list.textContent = '';
      F.lines.forEach(function (l, k) {
        var card = el('div', 'comptaManLine cmpGlass'), head = el('div', 'comptaManHead'), sel = el('select'), f = el('label', 'comptaField');
        sel.setAttribute('aria-label', tr('Compte') + ' ' + (k + 1));
        sel.appendChild(el('option', null, tr('Choisir un compte'))).value = '';
        choices.forEach(function (a) { var o = el('option', null, a.number + ' ' + tr(a.name)); o.value = a.number; sel.appendChild(o); });
        sel.value = l.account; sel.addEventListener('change', function () { l.account = sel.value; refresh(); });
        f.appendChild(el('span', 'comptaFieldLabel', tr('Compte') + ' ' + (k + 1))); f.appendChild(sel); head.appendChild(f);
        if (F.lines.length > 2) { var rm = el('button', 'cmpBtn cmpBtnIdle', tr('Retirer')); rm.type = 'button'; rm.setAttribute('aria-label', tr('Retirer la ligne') + ' ' + (k + 1)); rm.addEventListener('click', function () { F.lines.splice(k, 1); paint(); }); head.appendChild(rm); }
        card.appendChild(head);
        var amts = el('div', 'comptaManAmts'); l.inputs = {}; amts.appendChild(amount(l, 'debit', 'Débit', 'credit')); amts.appendChild(amount(l, 'credit', 'Crédit', 'debit')); card.appendChild(amts);
        list.appendChild(card);
      });
      if (F.lines.length < 20) { var add = el('button', 'cmpBtn cmpBtnIdle', tr('+ Ajouter une ligne')); add.type = 'button'; add.addEventListener('click', function () { F.lines.push({ account: '', debit: '', credit: '' }); paint(); }); list.appendChild(add); }
      refresh();
    }
    call('GET', '/api/compta/accounts?activityId=' + encodeURIComponent(S.act)).then(function (d) {
      applyPlan(d); choices = d.accounts.filter(function (a) { return !a.hidden; }).sort(function (x, y) { return x.number < y.number ? -1 : 1; });
      var df = el('label', 'comptaField'), di = el('input'); di.type = 'date'; di.value = F.date; di.addEventListener('change', function () { F.date = di.value; refresh(); });
      df.appendChild(el('span', 'comptaFieldLabel', tr('Date'))); df.appendChild(di); b.appendChild(df);
      var lf = el('label', 'comptaField'), li = el('input'); li.type = 'text'; li.maxLength = 80; li.autocomplete = 'off'; li.addEventListener('input', function () { F.label = li.value; refresh(); });
      lf.appendChild(el('span', 'comptaFieldLabel', tr('Libellé'))); lf.appendChild(li); b.appendChild(lf);
      b.appendChild(list); b.appendChild(tot); paint();
    }, function (er) { msg.textContent = er.message; });
    m.body.appendChild(save);
    TMT.ui.dockEnregistrer(save, m.veil); // R50
    save.addEventListener('click', function () {
      save.disabled = true; msg.textContent = '';
      call('POST', '/api/compta/manual-entries', { activityId: S.act, date: F.date, label: F.label.trim(), lines: F.lines.map(function (l) { return { account: l.account, debit: toCents(l.debit) || 0, credit: toCents(l.credit) || 0 }; }) })
        .then(function () { m.close(); return load(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
  }

  // ---------- Rapprochement bancaire (T06, 27 déc. 2026) : relevé CSV lu ICI (FileReader, rien n'est gardé dans le navigateur) puis envoyé à notre serveur ; correspondances PROPOSÉES, chaque ligne validée à la main ----------
  var MAX_CSV = 1048576;
  function readCsv(f) { // UTF-8, sinon Windows-1252 (relevés de banques québécoises) : décodage local
    return new Promise(function (ok, ko) {
      var r = new FileReader(); r.onerror = function () { ko(new Error(tr('Fichier illisible.'))); };
      r.onload = function () { var b = r.result; try { ok(new TextDecoder('utf-8', { fatal: true }).decode(b)); } catch (e) { ok(new TextDecoder('windows-1252').decode(b)); } };
      r.readAsArrayBuffer(f);
    });
  }
  function signed(c) { return (c > 0 ? '+' : '') + money(c); }
  function openBank() {
    if (S.act == null) return;
    var act = S.act, q = '?activityId=' + encodeURIComponent(act), tab = 'nouvelle', seq = 0;
    var m = modal(tr('Rapprochement bancaire')), facts = el('div', 'comptaFacts'), note = el('p', 'comptaDetailSub', tr('L’écart compare les mouvements importés au journal (compte 1010 Banque) : il ne remplace pas un relevé de solde officiel. Chaque ligne est validée par vous.'));
    var msg = el('p', 'msg comptaMsg'), result = el('div', 'comptaFormFields'), segBox = el('div'), listBox = el('div', 'comptaFormFields');
    m.body.appendChild(facts); m.body.appendChild(note);
    m.body.appendChild(importBtn('Importer un relevé CSV', function (f, btn) {
      msg.textContent = ''; result.textContent = '';
      if (f.size > MAX_CSV) { msg.textContent = tr('Ce fichier est trop gros (1 Mo au plus).'); return; }
      btn.disabled = true;
      readCsv(f).then(function (txt) { return call('POST', '/api/compta/bank/import', { activityId: act, csv: txt }); }).then(function (r) {
        btn.disabled = false;
        result.appendChild(el('p', 'comptaDetailSub', r.added + ' ' + tr(r.added > 1 ? 'lignes ajoutées' : 'ligne ajoutée') + ' · ' + r.duplicates + ' ' + tr(r.duplicates > 1 ? 'déjà présentes' : 'déjà présente') + ' · ' + r.invalidCount + ' ' + tr(r.invalidCount > 1 ? 'invalides' : 'invalide')));
        r.invalid.slice(0, 10).forEach(function (x) { result.appendChild(el('p', 'comptaWarn', tr('Ligne') + ' ' + x.line + ' : ' + tr(x.reason))); });
        if (r.invalidCount > 10) result.appendChild(el('p', 'comptaWarn', '… ' + (r.invalidCount - 10) + ' ' + tr('autres')));
        tab = 'nouvelle'; return refresh();
      }).catch(function (e) { btn.disabled = false; msg.textContent = e.message; });
    }, '.csv,.txt,text/csv,text/plain'));
    m.body.appendChild(result); m.body.appendChild(msg); m.body.appendChild(segBox); m.body.appendChild(listBox);
    function paintFacts(sm) {
      facts.textContent = '';
      function row(k, v, strong) { var r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', tr(k))); r.appendChild(el('b', null, v)); if (strong) r.classList.add('strong'); facts.appendChild(r); }
      row('Solde Banque au journal', money(sm.ledger)); row('Lignes importées', money(sm.statement));
      row('Écart', sm.gap == null ? '—' : sm.gap === 0 ? money(0) + ' ✓' : money(sm.gap), true);
    }
    function paintSeg(sm) {
      segBox.textContent = '';
      var seg = el('div', 'cmpSeg comptaFilters'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Filtre'));
      [['nouvelle', 'Nouvelles'], ['rapprochee', 'Rapprochées'], ['ignoree', 'Ignorées']].forEach(function (f) {
        var b = el('button', tab === f[0] ? 'on' : '', tr(f[1])); b.type = 'button'; b.setAttribute('aria-pressed', tab === f[0] ? 'true' : 'false');
        b.addEventListener('click', function () { tab = f[0]; refresh(); }); seg.appendChild(b);
      });
      segBox.appendChild(seg);
    }
    function act1(l, name, body) { msg.textContent = ''; return call('POST', '/api/compta/bank/lines/' + l.id + '/' + name, Object.assign({ activityId: act }, body || {})).then(function () { return refresh(); }, function (e) { msg.textContent = e.message; }); }
    function lineRow(l) {
      var r = el('div', 'comptaLine comptaPlanRow cmpSepRow'), main = el('span', 'comptaLineMain');
      main.appendChild(el('b', null, l.label)); main.appendChild(el('span', 'comptaLineSub', dayLabel(l.date) + ' · ' + signed(l.amount))); r.appendChild(main);
      if (l.status === 'nouvelle') {
        l.candidates.forEach(function (k) {
          var c = el('span', 'comptaLineMain'); c.appendChild(el('span', 'comptaLineSub', tr('Écriture proposée') + ' : ' + k.label + ' · ' + shortDay(k.date) + ' · ' + signed(k.amount)));
          r.appendChild(c); var rb = el('button', 'cmpBtn', tr('Rapprocher')); rb.type = 'button'; rb.addEventListener('click', function () { rb.disabled = true; act1(l, 'match', { entryId: k.id }); }); r.appendChild(rb);
        });
        var acts = el('div', 'cbActions'), cr = el('button', 'cmpBtn cmpBtnIdle', tr('Créer la saisie')), ig = el('button', 'cmpBtn cmpBtnIdle', tr('Ignorer'));
        cr.type = ig.type = 'button'; cr.addEventListener('click', function () { openCreate(l); }); ig.addEventListener('click', function () { ig.disabled = true; act1(l, 'ignore'); });
        acts.appendChild(cr); acts.appendChild(ig); r.appendChild(acts);
      } else {
        if (l.entry) r.appendChild(el('span', 'comptaLineSub', tr('Écriture liée') + ' : ' + l.entry.label + ' · ' + shortDay(l.entry.date)));
        var b = el('button', 'cmpBtn cmpBtnIdle', tr(l.status === 'rapprochee' ? 'Dé-rapprocher' : 'Rétablir')); b.type = 'button';
        b.addEventListener('click', function () { b.disabled = true; act1(l, l.status === 'rapprochee' ? 'unmatch' : 'restore'); }); r.appendChild(b);
      }
      return r;
    }
    function refresh() {
      var n = ++seq;
      return Promise.all([call('GET', '/api/compta/bank/summary' + q), call('GET', '/api/compta/bank/lines' + q + '&status=' + tab)]).then(function (r) {
        if (n !== seq) return;
        paintFacts(r[0]); paintSeg(r[0]); listBox.textContent = '';
        if (!r[1].length) { listBox.appendChild(el('p', 'comptaEmpty', tr(tab === 'nouvelle' ? 'Aucune ligne à traiter.' : 'Aucune ligne.'))); return; }
        var card = el('div', 'comptaList cmpGlass'); r[1].forEach(function (l) { card.appendChild(lineRow(l)); }); listBox.appendChild(card);
      }, function (e) { msg.textContent = e.message; });
    }
    // Créer la saisie manquante : mini-formulaire dans une fenêtre ; le montant est celui de la ligne (jamais modifiable), la date celle du relevé ; une sortie en charge / achat est payée le jour même
    function openCreate(l) {
      var out = l.amount < 0, F = { type: out ? 'chg' : 'man', supplier: l.label.slice(0, 80), category: '', taxMode: '', account: '', label: l.label.slice(0, 80) };
      var w = modal(tr('Créer la saisie')), b = el('div', 'comptaFormFields'), wm = el('p', 'msg comptaMsg'), save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')), accts = [];
      save.type = 'button'; save.disabled = true; w.body.appendChild(b); w.body.appendChild(wm);
      function missing() {
        var x = [];
        if (F.type === 'man') { if (!F.account) x.push('compte'); if (!F.label.trim()) x.push('libellé'); }
        else { if (!F.supplier.trim()) x.push('fournisseur'); if (!F.category) x.push('catégorie'); if (!F.taxMode) x.push('taxes'); }
        return x.length ? tr('Il manque') + ' : ' + x.map(tr).join(', ') : '';
      }
      function refreshSave() { var x = missing(); save.textContent = x || tr('Enregistrer'); save.disabled = !!x; save.classList.toggle('cmpBtnInactif', !!x); }
      function select(label, options, get, set) {
        var f = el('label', 'comptaField'), s = el('select'); f.appendChild(el('span', 'comptaFieldLabel', tr(label)));
        var o0 = el('option', null, tr('Choisir')); o0.value = ''; s.appendChild(o0);
        options.forEach(function (o) { var x = el('option', null, o[1]); x.value = o[0]; s.appendChild(x); });
        s.value = get(); s.addEventListener('change', function () { set(s.value); refreshSave(); }); f.appendChild(s); return f;
      }
      function input(label, get, set) { var f = el('label', 'comptaField'), i = el('input'); i.type = 'text'; i.maxLength = 80; i.autocomplete = 'off'; i.value = get(); i.addEventListener('input', function () { set(i.value); refreshSave(); }); f.appendChild(el('span', 'comptaFieldLabel', tr(label))); f.appendChild(i); return f; }
      function paint() {
        b.textContent = '';
        b.appendChild(el('p', 'comptaDetailSub', dayLabel(l.date) + ' · ' + signed(l.amount) + ' · ' + tr('montant et date du relevé')));
        if (out) {
          var seg = el('div', 'cmpSeg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Type'));
          [['chg', 'Charge'], ['ach', 'Achat'], ['man', 'Autre']].forEach(function (o) { var x = el('button', F.type === o[0] ? 'on' : '', tr(o[1])); x.type = 'button'; x.setAttribute('aria-pressed', F.type === o[0] ? 'true' : 'false'); x.addEventListener('click', function () { F.type = o[0]; F.category = ''; paint(); }); seg.appendChild(x); });
          b.appendChild(seg);
        }
        if (F.type === 'man') {
          b.appendChild(select('Compte', accts.map(function (a) { return [a.number, a.number + ' ' + tr(a.name)]; }), function () { return F.account; }, function (v) { F.account = v; }));
          b.appendChild(input('Libellé', function () { return F.label; }, function (v) { F.label = v; }));
          b.appendChild(el('p', 'comptaDetailSub', tr(out ? 'Écriture : débit du compte choisi, crédit 1010 Banque.' : 'Écriture : débit 1010 Banque, crédit du compte choisi.')));
        } else {
          b.appendChild(input('Fournisseur', function () { return F.supplier; }, function (v) { F.supplier = v; }));
          b.appendChild(select('Catégorie', (CATS[F.type] || []).map(function (a) { return [a, a + ' ' + tr(CAT[a] || ACC[a] || a)]; }), function () { return F.category; }, function (v) { F.category = v; }));
          b.appendChild(select('Taxes', TAXES.map(function (t) { return [t[0], tr(t[1])]; }), function () { return F.taxMode; }, function (v) { F.taxMode = v; }));
          b.appendChild(el('p', 'comptaDetailSub', tr('Le montant du relevé est le total payé, taxes comprises ; la saisie est payée à la date du relevé.')));
        }
        refreshSave();
      }
      call('GET', '/api/compta/accounts' + q).then(function (d) { applyPlan(d); accts = d.accounts.filter(function (a) { return !a.hidden && a.number !== '1010'; }).sort(function (x, y) { return x.number < y.number ? -1 : 1; }); paint(); }, function (e) { wm.textContent = e.message; });
      w.body.appendChild(save); TMT.ui.dockEnregistrer(save, w.veil); // R50
      save.addEventListener('click', function () {
        save.disabled = true; wm.textContent = '';
        var body = F.type === 'man' ? { type: 'man', account: F.account, label: F.label.trim() } : { type: F.type, supplier: F.supplier.trim(), category: F.category, taxMode: F.taxMode };
        call('POST', '/api/compta/bank/lines/' + l.id + '/create-entry', Object.assign({ activityId: act }, body)).then(function () { w.close(); load(); return refresh(); }, function (e) { wm.textContent = e.message; refreshSave(); });
      });
    }
    refresh();
  }

  // ---------- Soldes de départ (T04, 27 déc. 2026) : date de début + solde de chaque compte de bilan ; le serveur calcule le Capital (3000) et refuse tout le reste. Une seule écriture active : sinon lecture seule + « Annuler » ----------
  var OPEN_SKIP = { '3000': 1, '1300': 1, '1310': 1, '2200': 1, '2210': 1, '1590': 1 }; // Capital calculé ; taxes : écriture manuelle datée dans la période (le serveur refuse aussi)
  var OPEN_DEBIT = { '3100': 1, '3500': 1 };
  function openOpening() {
    if (S.act == null) return;
    var m = modal(tr('Soldes de départ')), msg = el('p', 'msg comptaMsg');
    var help = el('p', 'comptaDetailSub', tr('Indiquez le solde de chaque compte à votre date de début. Le Capital se calcule seul. Les produits et les charges n’ont pas de solde de départ.')); m.body.appendChild(help);
    var q = '?activityId=' + encodeURIComponent(S.act);
    Promise.all([call('GET', '/api/compta/opening-balances' + q), call('GET', '/api/compta/accounts' + q)]).then(function (r) {
      applyPlan(r[1]);
      if (r[0]) return showExisting(r[0]);
      showForm(r[1].accounts.filter(function (a) { return !a.hidden && /^[123]/.test(a.number) && !OPEN_SKIP[a.number]; }).sort(function (x, y) { return x.number < y.number ? -1 : 1; }));
    }, function (er) { msg.textContent = er.message; m.body.appendChild(msg); });
    function showExisting(e) {
      help.remove(); m.body.classList.add('comptaOpenBody'); // lecture seule : pas d'aide de saisie
      m.body.appendChild(el('p', 'cmpBlockTitle', tr('Au') + ' ' + shortDay(e.date) + ' ' + e.date.slice(0, 4)));
      var c = el('div', 'comptaEntry cmpGlass'); c.appendChild(linesTable(e)); m.body.appendChild(c);
      m.body.appendChild(el('p', 'comptaDetailSub', tr('Les comptes clients et fournisseurs ne sont liés à aucune facture.')));
      m.body.appendChild(msg);
      var cx = el('button', 'cmpBtn cmpBtnDanger', tr('Annuler les soldes de départ')); cx.type = 'button'; // R28 : confirmation
      cx.addEventListener('click', function () {
        TMT.ui.confirm(tr('Annuler les soldes de départ') + ' ?\n' + tr('Une écriture inverse du même montant est passée, à votre nom. L’écriture d’origine reste visible.'), { danger: true, ok: tr('Annuler les soldes de départ') }).then(function (ok) {
          if (!ok) return; cx.disabled = true; msg.textContent = '';
          call('POST', '/api/compta/entries/' + e.id + '/cancel', { activityId: S.act }).then(function () { m.close(); return load(); }, function (er) { msg.textContent = er.message; cx.disabled = false; });
        });
      });
      m.body.appendChild(cx);
    }
    function showForm(accts) {
      var F = { date: todayIso(), v: {} }, b = el('div', 'comptaFormFields'), cap = el('div', 'comptaFacts'), save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer'));
      save.type = 'button'; save.disabled = true;
      function totals() { var d = 0, c = 0, bad = false, n = 0; Object.keys(F.v).forEach(function (k) { var t = String(F.v[k]).trim(); if (!t) return; var x = toCents(t); if (!x) { bad = true; return; } n++; if (k[0] === '1' || OPEN_DEBIT[k]) d += x; else c += x; }); return { d: d, c: c, bad: bad, n: n }; }
      function refresh() {
        var t = totals(), w = [];
        if (!F.date) w.push('date');
        if (t.bad) w.push('montants valides'); else if (!t.n) w.push('au moins un solde');
        save.textContent = w.length ? tr('Il manque') + ' : ' + w.map(tr).join(', ') : tr('Enregistrer'); save.disabled = !!w.length; save.classList.toggle('cmpBtnInactif', !!w.length);
        cap.textContent = ''; var r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', tr('Capital (calculé)'))); r.appendChild(el('b', null, money(t.d - t.c))); cap.appendChild(r);
      }
      var df = el('label', 'comptaField'), di = el('input'); di.type = 'date'; di.value = F.date; di.addEventListener('change', function () { F.date = di.value; refresh(); });
      df.appendChild(el('span', 'comptaFieldLabel', tr('Date de début'))); df.appendChild(di); b.appendChild(df);
      [['1', 'Actif'], ['2', 'Passif'], ['3', 'Capitaux propres']].forEach(function (k) {
        var list = accts.filter(function (a) { return a.number[0] === k[0]; }); if (!list.length) return;
        b.appendChild(el('p', 'cmpBlockTitle', tr(k[1])));
        list.forEach(function (a) {
          var f = el('label', 'comptaField'), i = el('input'); i.type = 'text'; i.inputMode = 'decimal'; i.autocomplete = 'off'; i.placeholder = '0,00'; i.maxLength = 14;
          i.addEventListener('input', function () { F.v[a.number] = i.value; refresh(); });
          f.appendChild(el('span', 'comptaFieldLabel', a.number + ' ' + tr(a.name))); f.appendChild(i); b.appendChild(f);
        });
      });
      b.appendChild(cap); m.body.appendChild(b); m.body.appendChild(msg); m.body.appendChild(save); refresh();
      TMT.ui.dockEnregistrer(save, m.veil); // R50
      save.addEventListener('click', function () {
        save.disabled = true; msg.textContent = '';
        var lines = Object.keys(F.v).filter(function (k) { return String(F.v[k]).trim(); }).map(function (k) { return { account: k, amount: toCents(F.v[k]) }; });
        call('POST', '/api/compta/opening-balances', { activityId: S.act, date: F.date, lines: lines }).then(function () { m.close(); return load(); }, function (er) { msg.textContent = er.message; refresh(); });
      });
    }
  }

  // ---------- Clôture d'exercice (T13, 28 déc. 2026) : fenêtre ouverte depuis le bas du Journal. Une ligne par année civile ayant des écritures : résultat, statut, Clôturer / Rouvrir (propriétaire), Dossier de fin d'année (PDF imprimable) et CSV (aussi pour l'invité).
  // Le serveur impose l'ordre (clôture dans l'ordre, réouverture en sens inverse) et verrouille les 12 mois. Traitement à valider par un comptable. Serveur : /api/compta/closing, /api/compta/year-end.
  function openClosing() {
    if (S.act == null) return;
    var m = modal(tr('Clôture d’exercice')), list = el('div', 'comptaClosing'), q = '?activityId=' + encodeURIComponent(S.act);
    m.body.appendChild(el('p', 'comptaDetailSub', tr('Clôturer une année passe une écriture de clôture au 31 décembre, reporte le résultat au compte 3200 Bénéfices non répartis et verrouille les 12 mois. Traitement à valider par un comptable.'))); m.body.appendChild(list);
    function dossierUrl(y, fmt) { return '/api/compta/year-end' + q + '&year=' + y + (fmt ? '&format=' + fmt : ''); }
    function download(url, name, say) {
      return fetch(url, { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) { throw new Error(tr(d.error || 'Erreur.')); });
        return r.blob();
      }).then(function (blob) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      }, function (er) { say(er && er.message ? er.message : tr('Connexion impossible. Réessayez.')); });
    }
    function paint(d) {
      list.textContent = '';
      if (!d.years.length) list.appendChild(el('p', 'comptaEmpty', tr('Aucune écriture : rien à clôturer.')));
      d.years.slice().reverse().forEach(function (y) {
        var blk = el('div', 'comptaEntry cmpGlass'), msg = el('p', 'msg comptaMsg'), acts = el('div', 'comptaJournalFoot');
        function say(t) { msg.textContent = t; if (t && msg.scrollIntoView) msg.scrollIntoView({ block: 'nearest' }); }
        blk.appendChild(el('p', 'comptaEntryTitle', String(y.year)));
        blk.appendChild(el('p', 'comptaDetailSub', [tr(y.status === 'cloturee' ? 'Clôturée' : 'Ouverte'), tr('Résultat') + ' : ' + money(y.result)].concat(y.closedAt ? [tr('le') + ' ' + y.closedAt.slice(0, 10)] : []).join(' · ')));
        if (!S.readOnly && y.status === 'ouverte' && !y.closable) blk.appendChild(el('p', 'comptaDetailSub', tr(!y.pnl ? 'Aucun produit ni charge à clôturer.' : y.year >= d.currentYear ? 'Clôture possible une fois l’année terminée.' : 'Clôturez d’abord l’année précédente.')));
        function btn(label, idle, fn) { var b = el('button', idle ? 'cmpBtn cmpBtnIdle' : 'cmpBtn', tr(label)); b.type = 'button'; b.addEventListener('click', function () { fn(b); }); acts.appendChild(b); return b; }
        function act(b, run) { b.disabled = true; say(''); run().then(function () { return load(); }).then(function () { return call('GET', '/api/compta/closing' + q); }).then(paint, function (er) { say(er && er.message ? er.message : tr('Connexion impossible. Réessayez.')); b.disabled = false; }); }
        if (!S.readOnly && y.closable) btn('Clôturer l’année', false, function (b) {
          TMT.ui.confirm(tr('Clôturer l’année') + ' ' + y.year + ' ?\n' + tr('Une écriture de clôture est passée au 31 décembre, le résultat est reporté au compte 3200 Bénéfices non répartis et les 12 mois sont verrouillés. Traitement à valider par un comptable.'), { ok: tr('Clôturer l’année') }).then(function (ok) {
            if (ok) act(b, function () { return call('POST', '/api/compta/closing', { activityId: S.act, year: y.year }); });
          });
        });
        if (!S.readOnly && y.reopenable) btn('Rouvrir', true, function (b) {
          TMT.ui.confirm(tr('Rouvrir l’année') + ' ' + y.year + ' ?\n' + tr('L’écriture de clôture est annulée par une écriture inverse (l’originale reste visible) et les 12 mois sont déverrouillés.'), { ok: tr('Rouvrir') }).then(function (ok) {
            if (ok) act(b, function () { return call('POST', '/api/compta/closing/' + y.closingId + '/reopen', { activityId: S.act }); });
          });
        });
        btn('Dossier de fin d’année', true, function () { var w = window.open(dossierUrl(y.year), '_blank'); if (!w) say(tr('Autorisez l’ouverture de pages pour ce site, puis réessayez.')); else { try { w.opener = null; } catch (e) { /* ignoré */ } } });
        btn('CSV', true, function (b) { b.disabled = true; download(dossierUrl(y.year, 'csv'), 'compta-fin-annee-' + y.year + '.csv', say).then(function () { b.disabled = false; }); });
        blk.appendChild(acts); blk.appendChild(msg); list.appendChild(blk);
      });
    }
    call('GET', '/api/compta/closing' + q).then(paint, function (er) { list.appendChild(el('p', 'msg comptaMsg', er && er.message ? er.message : tr('Connexion impossible. Réessayez.'))); });
  }

  // ---------- Immobilisations (T16, 28 déc. 2026) : registre des biens et amortissement linéaire mensuel passé en écritures ; fenêtre ouverte depuis le bas du Journal. Durée de vie et valeur résiduelle saisies par l'utilisateur (aucun barème fiscal :
  // à valider par un comptable). L'achat d'un bien se saisit par une saisie d'achat de catégorie « 1500 Immobilisations » ; le registre n'est pas lié à cette saisie depuis l'écran (le serveur sait le faire). Le premier mois d'amortissement est le mois de l'acquisition.
  // Passation explicite, un mois par appel, une écriture par bien (annulable depuis le Journal). Sortir un bien arrête les dotations (cession : écriture manuelle). L'invité comptable consulte seulement. Serveur : /api/compta/immobilisations. -----
  function openImmo() {
    if (S.act == null) return;
    var m = modal(tr('Immobilisations')), list = el('div', 'comptaClosing'), post = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg'), q = '?activityId=' + encodeURIComponent(S.act);
    function say(t) { msg.textContent = t; if (t && msg.scrollIntoView) msg.scrollIntoView({ block: 'nearest' }); }
    m.body.appendChild(el('p', 'comptaDetailSub', tr('Chaque bien se déprécie en ligne droite : (coût − valeur résiduelle) ÷ durée en mois, à partir du mois d’acquisition. La durée et la valeur résiduelle sont les vôtres : traitement à valider par un comptable. Pour acheter un bien, saisissez un achat de catégorie 1500 Immobilisations.')));
    m.body.appendChild(list); m.body.appendChild(post); m.body.appendChild(msg);
    function done(er) { say(er && er.message ? er.message : tr('Connexion impossible. Réessayez.')); }
    function refresh() { return call('GET', '/api/compta/immobilisations' + q).then(paint, done); }
    function idxOf(mo) { return +mo.slice(0, 4) * 12 + +mo.slice(5, 7) - 1; }
    function monthOfIdx(i) { return Math.floor(i / 12) + '-' + pad((i % 12) + 1); }
    function paint(d) {
      list.textContent = ''; post.textContent = '';
      var warn = d.gap ? tr('Le coût des biens du registre') + ' (' + money(d.registerCost) + ') ' + tr('ne correspond pas au compte Immobilisations du journal') + ' (' + money(d.ledgerCost) + '). ' + tr('Saisissez l’achat en catégorie 1500, un solde de départ ou une écriture manuelle pour que la valeur nette du bilan soit juste.') : '';
      if (warn) list.appendChild(el('p', 'msg comptaMsg comptaImmoWarn', warn));
      if (!d.assets.length) list.appendChild(el('p', 'comptaEmpty', tr('Aucun bien enregistré.')));
      d.assets.forEach(function (a) {
        var blk = el('div', 'comptaEntry cmpGlass'), acts = el('div', 'comptaJournalFoot comptaImmoActs');
        blk.appendChild(el('p', 'comptaEntryTitle', a.name));
        blk.appendChild(el('p', 'comptaDetailSub', tr('Coût') + ' ' + money(a.cost) + ' · ' + tr('Amorti') + ' ' + money(a.amortized) + ' · ' + tr('Valeur nette') + ' ' + money(a.net)));
        blk.appendChild(el('p', 'comptaDetailSub', a.status === 'sorti' ? tr('Sorti du registre') : a.monthsLeft + ' ' + tr('mois restants') + ' · ' + tr('acquis le') + ' ' + a.acquiredOn));
        if (!S.readOnly && a.status === 'actif') {
          var sb = el('button', 'cmpBtn cmpBtnIdle', tr('Sortir le bien')); sb.type = 'button';
          sb.addEventListener('click', function () {
            TMT.ui.confirm(tr('Sortir le bien') + ' « ' + a.name + ' » ?\n' + tr('Plus aucun amortissement ne sera passé pour ce bien. Aucune écriture de cession n’est faite : passez-la par une écriture manuelle.'), { ok: tr('Sortir le bien') }).then(function (ok) {
              if (!ok) return; sb.disabled = true; say('');
              call('POST', '/api/compta/immobilisations/' + a.id + '/sortir', { activityId: S.act }).then(refresh, function (er) { done(er); sb.disabled = false; });
            });
          });
          acts.appendChild(sb); blk.appendChild(acts);
        }
        list.appendChild(blk);
      });
      if (d.assets.length) list.appendChild(el('p', 'comptaDetailSub', tr('Total') + ' : ' + tr('coût') + ' ' + money(d.totals.cost) + ' · ' + tr('amorti') + ' ' + money(d.totals.amortized) + ' · ' + tr('valeur nette') + ' ' + money(d.totals.net)));
      if (S.readOnly) return;
      if (d.nextMonth) {
        var sel = el('select'), f = el('label', 'comptaField'), go = el('button', 'cmpBtn', tr('Passer l’amortissement')); go.type = 'button';
        for (var i = idxOf(d.nextMonth); i <= idxOf(d.currentMonth) && i < idxOf(d.nextMonth) + 36; i++) { var o = el('option', null, monthLabel(monthOfIdx(i))); o.value = monthOfIdx(i); sel.appendChild(o); }
        f.appendChild(el('span', 'comptaFieldLabel', tr('Mois à amortir'))); f.appendChild(sel); post.appendChild(f); post.appendChild(go);
        go.addEventListener('click', function () {
          TMT.ui.confirm(tr('Passer l’amortissement de') + ' ' + monthLabel(sel.value) + ' ?\n' + tr('Une écriture est passée par bien, au dernier jour du mois : débit 6900 Dotation à l’amortissement, crédit 1590 Amortissement cumulé. Vous pouvez l’annuler depuis le Journal.') + (warn ? '\n' + warn : ''), { ok: tr('Passer l’amortissement') }).then(function (ok) {
            if (!ok) return; go.disabled = true; say('');
            call('POST', '/api/compta/immobilisations/amortissement', { activityId: S.act, month: sel.value }).then(function () { return load(); }).then(refresh, function (er) { done(er); go.disabled = false; });
          });
        });
      } else if (d.assets.length) post.appendChild(el('p', 'comptaDetailSub', tr('Aucun amortissement à passer pour le moment.')));
      post.appendChild(TMT.ui.addBtn(tr('Ajouter un bien'), openAddAsset));
    }
    function openAddAsset() {
      var w = modal(tr('Ajouter un bien')), wm = el('p', 'msg comptaMsg'), ok = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')), b = el('div', 'comptaFormFields'), F = { name: '', date: todayIso(), cost: '', residual: '', life: '' };
      ok.type = 'button'; ok.disabled = true;
      function field(label, type, key, attrs) {
        var f = el('label', 'comptaField'), i = el('input'); i.type = type; i.autocomplete = 'off'; Object.keys(attrs || {}).forEach(function (k) { i[k] = attrs[k]; }); i.value = F[key];
        i.addEventListener('input', function () { F[key] = i.value; check(); }); i.addEventListener('change', function () { F[key] = i.value; check(); });
        f.appendChild(el('span', 'comptaFieldLabel', tr(label))); f.appendChild(i); b.appendChild(f);
      }
      function check() {
        var miss = [], cost = toCents(F.cost), res = F.residual.trim() ? toCents(F.residual) : 0, life = /^\d{1,3}$/.test(F.life.trim()) ? +F.life.trim() : 0;
        if (!F.name.trim()) miss.push('nom'); if (!F.date) miss.push('date'); if (!cost) miss.push('coût'); else if (res == null || res >= cost) miss.push('valeur résiduelle inférieure au coût'); if (life < 1 || life > 600) miss.push('durée (1 à 600 mois)');
        ok.textContent = miss.length ? tr('Il manque') + ' : ' + miss.map(tr).join(', ') : tr('Enregistrer'); ok.disabled = !!miss.length; ok.classList.toggle('cmpBtnInactif', !!miss.length);
      }
      field('Nom du bien', 'text', 'name', { maxLength: 80 }); field('Date d’acquisition', 'date', 'date', { min: '2000-01-01', max: '2100-12-31' });
      field('Coût (avant taxes)', 'text', 'cost', { inputMode: 'decimal', maxLength: 14, placeholder: '0,00' }); field('Valeur résiduelle', 'text', 'residual', { inputMode: 'decimal', maxLength: 14, placeholder: '0,00' }); field('Durée de vie (en mois)', 'text', 'life', { inputMode: 'numeric', maxLength: 3, placeholder: '36' });
      w.body.appendChild(b); w.body.appendChild(wm); w.body.appendChild(ok); check();
      TMT.ui.dockEnregistrer(ok, w.veil); // R50
      ok.addEventListener('click', function () {
        ok.disabled = true; wm.textContent = '';
        call('POST', '/api/compta/immobilisations', { activityId: S.act, name: F.name.trim(), acquiredOn: F.date, cost: toCents(F.cost), residual: F.residual.trim() ? toCents(F.residual) : 0, lifeMonths: +F.life.trim() })
          .then(function () { w.close(); return refresh(); }, function (er) { wm.textContent = er.message; if (wm.scrollIntoView) wm.scrollIntoView({ block: 'nearest' }); check(); });
      });
    }
    refresh();
  }

  // ---------- Stocks (T18, 28 déc. 2026) : articles, entrées, sorties et pertes liés aux comptes 1200, 5000 et 5100 ; fenêtre ouverte depuis le bas du Journal. L'entrée suit un achat saisi en catégorie 1200 (aucune écriture de plus) ;
  // sortie et perte passent une écriture au coût moyen pondéré (annulable depuis le Journal ou ici). Quantités à 3 décimales au plus (stockées en milli-unités). L'invité consulte seulement. Serveur : /api/compta/stocks. -----
  function qtyOf(str) { var t = String(str || '').replace(/\s/g, '').replace(',', '.'); if (!/^\d{1,6}(\.\d{0,3})?$/.test(t)) return null; var p = t.split('.'); var v = +p[0] * 1000 + (p[1] ? +(p[1] + '00').slice(0, 3) : 0); return v > 0 ? v : null; }
  function qtyText(v, unit) { return (v / 1000).toLocaleString('fr-CA', { maximumFractionDigits: 3 }) + (unit ? ' ' + unit : ''); }
  var STO_KIND = { 'in': 'Entrée', out: 'Sortie', loss: 'Perte' };
  function openStocks() {
    if (S.act == null) return;
    var m = modal(tr('Stocks')), list = el('div', 'comptaClosing'), post = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg'), q = '?activityId=' + encodeURIComponent(S.act);
    function say(t) { msg.textContent = t; if (t && msg.scrollIntoView) msg.scrollIntoView({ block: 'nearest' }); }
    m.body.appendChild(el('p', 'comptaDetailSub', tr('Une entrée suit un achat saisi en catégorie 1200 Stocks de matières. Une sortie ou une perte est passée au coût moyen de l’article (débit 5000 Coût des produits vendus ou 5100 Pertes et invendus, crédit 1200). Traitement à valider par un comptable.')));
    m.body.appendChild(list); m.body.appendChild(post); m.body.appendChild(msg);
    function done(er) { say(er && er.message ? er.message : tr('Connexion impossible. Réessayez.')); }
    function refresh() { return call('GET', '/api/compta/stocks' + q).then(paint, done); }
    function paint(d) {
      list.textContent = ''; post.textContent = '';
      if (d.gap) list.appendChild(el('p', 'msg comptaMsg comptaImmoWarn', tr('La valeur du stock du registre') + ' (' + money(d.stockValue) + ') ' + tr('ne correspond pas au compte Stocks de matières du journal') + ' (' + money(d.ledgerValue) + '). ' + tr('Saisissez l’achat en catégorie 1200, un solde de départ ou une écriture manuelle pour les accorder.')));
      if (!d.items.length) list.appendChild(el('p', 'comptaEmpty', tr('Aucun article enregistré.')));
      d.items.forEach(function (a) {
        var blk = el('div', 'comptaEntry cmpGlass'), acts = el('div', 'comptaJournalFoot comptaImmoActs');
        blk.appendChild(el('p', 'comptaEntryTitle', a.name));
        blk.appendChild(el('p', 'comptaDetailSub', tr('En stock') + ' ' + qtyText(a.qty, a.unit) + ' · ' + tr('Valeur') + ' ' + money(a.value)));
        if (!S.readOnly) { var mb = el('button', 'cmpBtn cmpBtnIdle', tr('Enregistrer un mouvement')); mb.type = 'button'; mb.addEventListener('click', function () { openMove(a); }); acts.appendChild(mb); blk.appendChild(acts); }
        list.appendChild(blk);
      });
      if (d.items.length) list.appendChild(el('p', 'comptaDetailSub', tr('Valeur du stock') + ' : ' + money(d.stockValue))); list.appendChild(el('p', 'comptaDetailSub comptaStoTotal', tr('Compte 1200') + ' : ' + money(d.ledgerValue)));
      if (d.moves.length) {
        list.appendChild(el('p', 'cmpBlockTitle', tr('Derniers mouvements')));
        d.moves.forEach(function (mv) {
          var unit = (d.items.filter(function (i) { return i.id === mv.itemId; })[0] || {}).unit, r = el('div', 'comptaLine cmpSepRow comptaStoRow'), main = el('span', 'comptaLineMain');
          main.appendChild(el('b', null, tr(STO_KIND[mv.kind]) + ' · ' + mv.itemName));
          main.appendChild(el('span', 'comptaLineSub', dayLabel(mv.date) + ' · ' + qtyText(mv.qty, unit) + ' · ' + money(mv.cost) + (mv.status === 'annule' ? ' · ' + tr('annulé') : '')));
          r.appendChild(main);
          if (!S.readOnly && mv.status === 'actif') {
            var cb = el('button', 'cmpBtn cmpBtnIdle', tr('Annuler')); cb.type = 'button';
            cb.addEventListener('click', function () {
              TMT.ui.confirm(tr('Annuler ce mouvement ?') + '\n' + tr(mv.kind === 'in' ? 'La quantité et la valeur de l’entrée sont retirées du registre ; l’achat reste au journal.' : 'L’écriture inverse est passée au journal et le stock est rétabli.'), { ok: tr('Annuler') }).then(function (ok) {
                if (!ok) return; cb.disabled = true; say('');
                call('POST', '/api/compta/stocks/mouvements/' + mv.id + '/annuler', { activityId: S.act }).then(function () { return load(); }).then(refresh, function (er) { done(er); cb.disabled = false; });
              });
            });
            r.appendChild(cb);
          }
          list.appendChild(r);
        });
      }
      if (!S.readOnly) post.appendChild(TMT.ui.addBtn(tr('Ajouter un article'), openAddItem));
    }
    function openAddItem() {
      var w = modal(tr('Ajouter un article')), wm = el('p', 'msg comptaMsg'), ok = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')), b = el('div', 'comptaFormFields'), F = { name: '', unit: '' };
      ok.type = 'button'; ok.disabled = true;
      function field(label, key, max, ph) {
        var f = el('label', 'comptaField'), i = el('input'); i.type = 'text'; i.autocomplete = 'off'; i.maxLength = max; i.placeholder = ph || ''; i.value = F[key];
        i.addEventListener('input', function () { F[key] = i.value; check(); }); f.appendChild(el('span', 'comptaFieldLabel', tr(label))); f.appendChild(i); b.appendChild(f);
      }
      function check() { var miss = F.name.trim() ? [] : ['nom']; ok.textContent = miss.length ? tr('Il manque') + ' : ' + miss.map(tr).join(', ') : tr('Enregistrer'); ok.disabled = !!miss.length; ok.classList.toggle('cmpBtnInactif', !!miss.length); }
      field('Nom de l’article', 'name', 80); field('Unité (facultatif)', 'unit', 12, 'kg');
      w.body.appendChild(b); w.body.appendChild(wm); w.body.appendChild(ok); check();
      TMT.ui.dockEnregistrer(ok, w.veil); // R50
      ok.addEventListener('click', function () {
        ok.disabled = true; wm.textContent = '';
        call('POST', '/api/compta/stocks', { activityId: S.act, name: F.name.trim(), unit: F.unit.trim() })
          .then(function () { w.close(); return refresh(); }, function (er) { wm.textContent = er.message; if (wm.scrollIntoView) wm.scrollIntoView({ block: 'nearest' }); check(); });
      });
    }
    function openMove(a) {
      var w = modal(a.name), wm = el('p', 'msg comptaMsg'), ok = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')), b = el('div', 'comptaFormFields'), F = { kind: 'in', date: todayIso(), qty: '', cost: '' };
      ok.type = 'button'; ok.disabled = true;
      function check() {
        var miss = [], cost = toCents(F.cost);
        if (!F.date) miss.push('date'); if (!qtyOf(F.qty)) miss.push('quantité'); if (F.kind === 'in' && !cost) miss.push('coût');
        ok.textContent = miss.length ? tr('Il manque') + ' : ' + miss.map(tr).join(', ') : tr('Enregistrer'); ok.disabled = !!miss.length; ok.classList.toggle('cmpBtnInactif', !!miss.length);
      }
      function paintForm() {
        b.textContent = '';
        var sg = el('div', 'cmpSeg'); sg.setAttribute('role', 'group'); sg.setAttribute('aria-label', tr('Type'));
        [['in', 'Entrée'], ['out', 'Sortie'], ['loss', 'Perte']].forEach(function (o) { var x = el('button', F.kind === o[0] ? 'on' : '', tr(o[1])); x.type = 'button'; x.setAttribute('aria-pressed', F.kind === o[0] ? 'true' : 'false'); x.addEventListener('click', function () { F.kind = o[0]; paintForm(); }); sg.appendChild(x); });
        b.appendChild(sg);
        function field(label, key, type, attrs) {
          var f = el('label', 'comptaField'), i = el('input'); i.type = type; i.autocomplete = 'off'; Object.keys(attrs || {}).forEach(function (k) { i[k] = attrs[k]; }); i.value = F[key];
          i.addEventListener('input', function () { F[key] = i.value; check(); }); i.addEventListener('change', function () { F[key] = i.value; check(); }); f.appendChild(el('span', 'comptaFieldLabel', tr(label))); f.appendChild(i); b.appendChild(f);
        }
        field('Date', 'date', 'date', { min: '2000-01-01', max: '2100-12-31' }); field('Quantité' + (a.unit ? ' (' + a.unit + ')' : ''), 'qty', 'text', { inputMode: 'decimal', maxLength: 11, placeholder: '0' });
        if (F.kind === 'in') field('Coût total (avant taxes)', 'cost', 'text', { inputMode: 'decimal', maxLength: 14, placeholder: '0,00' });
        else b.appendChild(el('p', 'comptaDetailSub', tr('Le coût est calculé au coût moyen de l’article. En stock') + ' : ' + qtyText(a.qty, a.unit) + '.'));
        check();
      }
      paintForm(); w.body.appendChild(b); w.body.appendChild(wm); w.body.appendChild(ok);
      TMT.ui.dockEnregistrer(ok, w.veil); // R50
      ok.addEventListener('click', function () {
        ok.disabled = true; wm.textContent = '';
        var body = { activityId: S.act, kind: F.kind, date: F.date, qty: qtyOf(F.qty) }; if (F.kind === 'in') body.cost = toCents(F.cost);
        call('POST', '/api/compta/stocks/' + a.id + '/mouvements', body)
          .then(function () { w.close(); return load(); }).then(refresh, function (er) { wm.textContent = er.message; if (wm.scrollIntoView) wm.scrollIntoView({ block: 'nearest' }); check(); });
      });
    }
    refresh();
  }

  // ---------- Plan comptable (T02, 27 déc. 2026) : fenêtre ouverte depuis le bas du Journal ; comptes par classe, ajouter / renommer / masquer (jamais supprimer) ----------
  // Les comptes « protégés » (utilisés par le moteur : banque, taxes, clients, fournisseurs, ventes, etc.) ne se modifient pas ; masquer un compte le retire des choix sans toucher aux écritures. Serveur : /api/compta/accounts.
  var CLASSES = [['1', 'Actif'], ['2', 'Passif'], ['3', 'Capitaux'], ['4', 'Revenus'], ['5', 'Coûts'], ['6', 'Charges']];
  var TYPE_FR = { actif: 'Actif', passif: 'Passif', capitaux: 'Capitaux', revenu: 'Revenu', charge: 'Charge' };
  function typeOfNumber(n) { return /^[1-6]\d{3}$/.test(n) ? { 1: 'actif', 2: 'passif', 3: 'capitaux', 4: 'revenu', 5: 'charge', 6: 'charge' }[n[0]] : ''; }
  function openPlan() {
    if (S.act == null) return;
    var m = modal(tr('Plan comptable')), msg = el('p', 'msg comptaMsg'), plan = null;
    function apply(d) { applyPlan(d); plan = d; paint(); if (S.journal) load(); }
    function url(n) { return '/api/compta/accounts' + (n ? '/' + n : ''); }
    function row(a) {
      var r = el('div', 'comptaLine comptaPlanRow cmpSepRow'), main = el('span', 'comptaLineMain');
      main.appendChild(el('b', null, a.number + ' ' + tr(a.name)));
      var marks = [tr(TYPE_FR[a.type])]; if (a.protected) marks.push(tr('protégé')); if (a.used) marks.push(tr('utilisé')); if (a.hidden) marks.push(tr('masqué'));
      main.appendChild(el('span', 'comptaLineSub', marks.join(' · '))); r.appendChild(main);
      if (!a.protected && !S.readOnly) {
        var acts = el('div', 'cbActions'), rn = el('button', 'cmpBtn cmpBtnIdle', tr('Renommer')), hd = el('button', 'cmpBtn cmpBtnIdle', tr(a.hidden ? 'Afficher' : 'Masquer'));
        rn.type = hd.type = 'button'; rn.addEventListener('click', function () { openRename(a); });
        hd.addEventListener('click', function () { msg.textContent = ''; hd.disabled = true; call('PATCH', url(a.number), { activityId: S.act, hidden: !a.hidden }).then(apply, function (er) { msg.textContent = er.message; hd.disabled = false; }); });
        acts.appendChild(rn); acts.appendChild(hd); r.appendChild(acts);
      }
      return r;
    }
    function paint() {
      var b = m.body; b.textContent = '';
      b.appendChild(el('p', 'comptaDetailSub', tr('Masquer un compte le retire des choix, sans toucher à vos écritures. Les comptes protégés sont utilisés par la comptabilité : ils ne se modifient pas.')));
      if (!S.readOnly) b.appendChild(TMT.ui.addBtn(tr('Ajouter un compte'), openAdd));
      CLASSES.forEach(function (k) {
        var list = plan.accounts.filter(function (a) { return a.number[0] === k[0]; }); if (!list.length) return;
        b.appendChild(el('p', 'cmpBlockTitle', k[0] + ' · ' + tr(k[1])));
        var card = el('div', 'comptaList cmpGlass'); list.forEach(function (a) { card.appendChild(row(a)); }); b.appendChild(card);
      });
      b.appendChild(msg);
    }
    function openRename(a) {
      var w = modal(tr('Renommer le compte')), inp = el('input'), wm = el('p', 'msg comptaMsg'), ok = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); ok.type = 'button'; ok.disabled = true;
      inp.type = 'text'; inp.value = a.name; inp.maxLength = 60; inp.autocomplete = 'off';
      inp.addEventListener('input', function () { var v = inp.value.trim(), can = !!v && v !== a.name; ok.disabled = !can; ok.classList.toggle('cmpBtnInactif', !can); });
      var f = el('label', 'comptaField'); f.appendChild(el('span', 'comptaFieldLabel', a.number + ' · ' + tr('Nom du compte'))); f.appendChild(inp);
      w.body.appendChild(f); w.body.appendChild(wm); w.body.appendChild(ok);
      ok.addEventListener('click', function () { ok.disabled = true; call('PATCH', url(a.number), { activityId: S.act, name: inp.value.trim() }).then(function (d) { w.close(); apply(d); }, function (er) { wm.textContent = er.message; ok.disabled = false; }); });
    }
    function openAdd() {
      var w = modal(tr('Ajouter un compte')), num = el('input'), nm = el('input'), ty = el('p', 'comptaDetailSub'), wm = el('p', 'msg comptaMsg'), ok = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); ok.type = 'button'; ok.disabled = true;
      num.type = 'text'; num.inputMode = 'numeric'; num.maxLength = 4; num.autocomplete = 'off'; num.placeholder = '6150'; nm.type = 'text'; nm.maxLength = 60; nm.autocomplete = 'off';
      function refresh() {
        var n = num.value.trim(), t = typeOfNumber(n), miss = [];
        ty.textContent = t ? tr('Type') + ' : ' + tr(TYPE_FR[t]) : tr('Le type se déduit du premier chiffre : 1 actif, 2 passif, 3 capitaux, 4 revenu, 5 et 6 charge.');
        if (!t) miss.push('numéro'); if (!nm.value.trim()) miss.push('nom');
        ok.textContent = miss.length ? tr('Il manque') + ' : ' + miss.map(tr).join(', ') : tr('Enregistrer'); ok.disabled = !!miss.length; ok.classList.toggle('cmpBtnInactif', !!miss.length);
      }
      num.addEventListener('input', function () { num.value = num.value.replace(/\D/g, '').slice(0, 4); refresh(); }); nm.addEventListener('input', refresh);
      var f1 = el('label', 'comptaField'), f2 = el('label', 'comptaField');
      f1.appendChild(el('span', 'comptaFieldLabel', tr('Numéro (4 chiffres, 1000 à 6999)'))); f1.appendChild(num); f2.appendChild(el('span', 'comptaFieldLabel', tr('Nom du compte'))); f2.appendChild(nm);
      w.body.appendChild(f1); w.body.appendChild(f2); w.body.appendChild(ty); w.body.appendChild(wm); w.body.appendChild(ok); refresh();
      ok.addEventListener('click', function () { ok.disabled = true; call('POST', url(), { activityId: S.act, number: num.value.trim(), name: nm.value.trim() }).then(function (d) { w.close(); apply(d); }, function (er) { wm.textContent = er.message; ok.disabled = false; }); });
    }
    call('GET', url() + '?activityId=' + encodeURIComponent(S.act)).then(function (d) { plan = d; applyPlan(d); paint(); }, function (er) { m.body.appendChild(el('p', 'msg comptaMsg', er.message)); });
  }

  // ---------- Accès comptable (T07, 28 déc. 2026) : fenêtre ouverte depuis le bas du Journal. Propriétaire : inviter un compte Noèsis existant par son pseudo (aucun courriel, aucun compte créé), retirer l'accès
  // (immédiat). Invité : voit qui lui a donné l'accès (lecture seule) et peut le quitter. Serveur : /api/compta/access (lib/compta-acces.js) ; l'API reste la vraie protection. À valider (Loi 25) : partage de données financières. -----
  function openAccess() {
    if (S.act == null) return;
    var act = S.act, ro = S.readOnly, m = modal(tr('Accès comptable')), msg = el('p', 'msg comptaMsg'), q = '?activityId=' + encodeURIComponent(act);
    function paint(d) {
      var b = m.body; b.textContent = '';
      var rows = d.access.filter(function (x) { return !x.revokedAt; }), old = d.access.filter(function (x) { return x.revokedAt; });
      if (ro) {
        b.appendChild(el('p', 'comptaDetailSub', tr('Vous consultez cette comptabilité en lecture seule : vous pouvez la consulter et l’exporter, sans rien modifier.')));
        rows.forEach(function (x) {
          var card = el('div', 'comptaList cmpGlass'), r = el('div', 'comptaLine cmpSepRow'), left = el('span', 'comptaLineMain');
          left.appendChild(el('b', null, tr('Accès donné par') + ' ' + x.owner)); left.appendChild(el('span', 'comptaLineSub', tr('depuis le') + ' ' + shortDay(x.createdAt.slice(0, 10)) + ' ' + x.createdAt.slice(0, 4))); r.appendChild(left); card.appendChild(r); b.appendChild(card);
        });
        var lv = el('button', 'cmpBtn cmpBtnDanger', tr('Quitter l’accès')); lv.type = 'button'; b.appendChild(msg); b.appendChild(lv);
        lv.addEventListener('click', function () {
          TMT.ui.confirm(tr('Quitter l’accès à cette comptabilité ? Seule la personne qui vous l’a donné pourra vous le redonner.'), { danger: true, ok: tr('Quitter') }).then(function (ok) {
            if (!ok) return; lv.disabled = true;
            call('POST', '/api/compta/access/leave', { activityId: act }).then(function () { m.close(); S.journal = null; return refreshInv(); }, function (er) { msg.textContent = er.message; lv.disabled = false; });
          });
        });
        return;
      }
      b.appendChild(el('p', 'comptaDetailSub', tr('La personne invitée peut consulter et exporter cette comptabilité, sans rien modifier. Vous pouvez retirer son accès à tout moment.')));
      var inp = el('input'), fw = el('label', 'comptaField'), go = el('button', 'cmpBtn cmpBtnInactif', tr('Inviter')); go.type = 'button'; go.disabled = true;
      inp.type = 'text'; inp.maxLength = 80; inp.autocomplete = 'off'; inp.setAttribute('autocapitalize', 'off'); fw.appendChild(el('span', 'comptaFieldLabel', tr('Pseudo de la personne (compte Noèsis existant)'))); fw.appendChild(inp);
      inp.addEventListener('input', function () { var can = !!inp.value.trim(); go.disabled = !can; go.classList.toggle('cmpBtnInactif', !can); });
      b.appendChild(fw); b.appendChild(msg); b.appendChild(go);
      go.addEventListener('click', function () {
        go.disabled = true; msg.textContent = '';
        call('POST', '/api/compta/access', { activityId: act, viewer: inp.value.trim() }).then(function () { return call('GET', '/api/compta/access' + q); }, function (er) { msg.textContent = er.message; go.disabled = false; throw er; }).then(paint, function () { /* message déjà affiché */ });
      });
      if (rows.length) {
        b.appendChild(el('p', 'cmpBlockTitle', tr('Personnes ayant accès')));
        var card = el('div', 'comptaList cmpGlass');
        rows.forEach(function (x) {
          var r = el('div', 'comptaLine cmpSepRow'), left = el('span', 'comptaLineMain'), rm = el('button', 'cmpBtn cmpBtnIdle', tr('Retirer l’accès')); rm.type = 'button';
          left.appendChild(el('b', null, x.viewer)); left.appendChild(el('span', 'comptaLineSub', tr('depuis le') + ' ' + shortDay(x.createdAt.slice(0, 10)) + ' ' + x.createdAt.slice(0, 4)));
          rm.setAttribute('aria-label', tr('Retirer l’accès') + ' : ' + x.viewer); r.appendChild(left); r.appendChild(rm); card.appendChild(r);
          rm.addEventListener('click', function () {
            TMT.ui.confirm(tr('Retirer l’accès de') + ' ' + x.viewer + ' ? ' + tr('Il prend fin immédiatement.'), { danger: true, ok: tr('Retirer') }).then(function (ok) {
              if (!ok) return; rm.disabled = true;
              call('POST', '/api/compta/access/' + x.id + '/revoke', { activityId: act }).then(function () { return call('GET', '/api/compta/access' + q); }).then(paint, function (er) { msg.textContent = er.message; rm.disabled = false; });
            });
          });
        });
        b.appendChild(card);
      } else b.appendChild(el('p', 'comptaEmpty', tr('Personne n’a accès pour l’instant.')));
      if (old.length) {
        b.appendChild(el('p', 'cmpBlockTitle', tr('Accès retirés')));
        var oc = el('div', 'comptaList cmpGlass');
        old.forEach(function (x) { var r = el('div', 'comptaLine cmpSepRow'), left = el('span', 'comptaLineMain'); left.appendChild(el('b', null, x.viewer)); left.appendChild(el('span', 'comptaLineSub', tr('retiré le') + ' ' + shortDay(x.revokedAt.slice(0, 10)) + ' ' + x.revokedAt.slice(0, 4))); r.appendChild(left); oc.appendChild(r); });
        b.appendChild(oc);
      }
    }
    call('GET', '/api/compta/access' + q).then(paint, function (er) { m.body.appendChild(el('p', 'msg comptaMsg', er.message)); });
  }

  // ---------- Exporter (27 déc. 2026, Gaspard) : icône « télécharger » à droite du menu des sous-pages ; remplace la pilule « Outils » (comparer, saisie rapide, exporter) ----------
  // Fenêtre : pages à cocher (la page courante d'avance), format PDF | CSV, mode « un seul document » | « documents séparés » (si plusieurs pages), plage de l'écran (le choix Jour / Sem. / Période / Mois / Année vit ici).
  // Serveur : GET /api/compta/export/page (server/lib/compta-export.js). PDF = page imprimable ouverte dans un onglet (« Enregistrer en PDF » du navigateur) ; CSV = téléchargement.
  var EXPORT_PAGES = [['home', 'Accueil'], ['saisies', 'Saisies'], ['journal', 'Journal'], ['resultats', 'Résultats'], ['bilan', 'Bilan'], ['taxes', 'Rapport TPS/TVQ'], ['facturation', 'Facturation'], ['budget', 'Budget']];
  var EXPORT_SUBS = [['ventes', 'Ventes'], ['achats', 'Achats'], ['soumissions', 'Soumissions'], ['clients', 'Clients']];
  function exportBtn() {
    var b = el('button', 'cmpEdit comptaExportBtn'); b.type = 'button'; b.setAttribute('aria-label', tr('Exporter')); b.setAttribute('title', tr('Exporter'));
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('width', '22'); svg.setAttribute('height', '22');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M12 4v11M7 10l5 5 5-5M5 20h14'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path); b.appendChild(svg); b.appendChild(el('span', null, tr('Exporter'))); b.addEventListener('click', openExport); return b;
  }
  function exportUrl(ids, fmt) { return '/api/compta/export/page?activityId=' + encodeURIComponent(S.act) + '&pages=' + ids.join(',') + '&format=' + fmt + '&from=' + S.range.from + '&to=' + S.range.to; }
  function openExport() {
    if (S.act == null) return;
    var m = modal(tr('Exporter')), E = { sel: {}, subs: {}, fmt: 'pdf', mode: 'one' }, msg = el('p', 'msg comptaMsg'), busy = false;
    EXPORT_PAGES.forEach(function (p) { E.sel[p[0]] = p[0] === S.page; });
    if (curGran() !== 'year') { S.gran = 'year'; S.ref = todayIso(); S.range = null; load().then(function () { if (m.veil.isConnected) paint(); }); } // l'année en cours est présélectionnée
    EXPORT_SUBS.forEach(function (p) { E.subs[p[0]] = true; });
    function ids() { var out = []; ['home', 'saisies', 'journal', 'resultats', 'bilan', 'taxes'].forEach(function (k) { if (E.sel[k]) out.push(k); }); if (E.sel.facturation) EXPORT_SUBS.forEach(function (k) { if (E.subs[k[0]]) out.push(k[0]); }); if (E.sel.budget) out.push('budget'); return out; }
    var go = el('button', 'cmpBtn cmpBtnInactif', tr('Exporter')); go.type = 'button'; go.disabled = true;
    function seg(label, options, get, set) {
      var s = el('div', 'cmpSeg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', tr(label));
      options.forEach(function (o) { var x = el('button', get() === o[0] ? 'on' : '', tr(o[1])); x.type = 'button'; x.setAttribute('aria-pressed', get() === o[0] ? 'true' : 'false'); x.addEventListener('click', function () { set(o[0]); paint(); }); s.appendChild(x); });
      return s;
    }
    function check(label, get, set, sub) {
      var row = el('label', 'activityEditRow activityEditVis' + (sub ? ' comptaExportSub' : '')); row.appendChild(el('span', null, tr(label)));
      var sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!get(); cb.setAttribute('role', 'switch'); sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack')); row.appendChild(sw);
      cb.addEventListener('change', function () { set(cb.checked); paint(); }); return row;
    }
    function paint() {
      var b = m.body, n = ids().length; b.textContent = '';
      b.appendChild(el('p', 'comptaDetailSub', S.range ? rangeLabel(S.range) : monthLabel(S.ref.slice(0, 7))));
      b.appendChild(seg('Plage', GRANS, function () { return curGran(); }, function (g) { // la plage affichée dans l'écran suit ce choix (seul endroit où elle se règle : Jour, Sem., Période, Mois, Année)
        S.gran = g === 'month' ? null : g; S.ref = S.range && S.range.from <= todayIso() && todayIso() <= S.range.to ? todayIso() : (S.range ? S.range.from : todayIso()); S.range = null; load().then(function () { if (m.veil.isConnected) paint(); });
      }));
      b.appendChild(el('p', 'cmpBlockTitle', tr('Pages')));
      EXPORT_PAGES.forEach(function (p) {
        b.appendChild(check(p[1], function () { return E.sel[p[0]]; }, function (v) { E.sel[p[0]] = v; }));
        if (p[0] === 'facturation' && E.sel.facturation) EXPORT_SUBS.forEach(function (q) { b.appendChild(check(q[1], function () { return E.subs[q[0]]; }, function (v) { E.subs[q[0]] = v; }, true)); });
      });
      if (E.sel.bilan) b.appendChild(el('p', 'comptaDetailSub', tr('Le bilan exporté est celui de la fin de la plage.')));
      if (E.sel.budget) b.appendChild(el('p', 'comptaDetailSub', tr('Le budget exporté est celui du mois où commence la plage.')));
      b.appendChild(el('p', 'cmpBlockTitle', tr('Format')));
      b.appendChild(seg('Format', [['pdf', 'PDF'], ['csv', 'CSV']], function () { return E.fmt; }, function (v) { E.fmt = v; }));
      if (E.fmt === 'pdf') b.appendChild(el('p', 'comptaDetailSub', tr('Le PDF s’ouvre dans un onglet : choisissez Imprimer, puis Enregistrer en PDF.')));
      if (n > 1) { b.appendChild(el('p', 'cmpBlockTitle', tr('Mode'))); b.appendChild(seg('Mode', [['one', 'Un seul document'], ['sep', 'Documents séparés']], function () { return E.mode; }, function (v) { E.mode = v; })); }
      b.appendChild(msg); b.appendChild(go);
      go.disabled = !n || busy || !S.range; go.classList.toggle('cmpBtnInactif', go.disabled); go.textContent = tr(n ? 'Exporter' : 'Choisissez une page');
      TMT.ui.dockEnregistrer(go, m.veil);
    }
    function save(url, name) {
      return fetch(url, { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) { throw new Error(tr(d.error || 'Erreur.')); });
        return r.blob();
      }).then(function (blob) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      });
    }
    go.addEventListener('click', function () {
      var list = ids(); if (!list.length || !S.range || busy) return; msg.textContent = '';
      var parts = E.mode === 'sep' && list.length > 1 ? list.map(function (k) { return [k]; }) : [list], span = S.range.from + '_' + S.range.to;
      if (E.fmt === 'pdf') { // une page imprimable par document, ouverte sur le geste ; si le navigateur bloque les suivantes, un message le dit
        var blocked = 0;
        parts.forEach(function (p) { var w = window.open(exportUrl(p, 'pdf'), '_blank'); if (!w) blocked++; else { try { w.opener = null; } catch (e) { /* ignoré */ } } });
        if (blocked) { msg.textContent = tr('Autorisez l’ouverture de plusieurs pages pour ce site, puis réessayez.'); return; }
        m.close(); return;
      }
      busy = true; go.disabled = true;
      parts.reduce(function (chain, p) { return chain.then(function () { return save(exportUrl(p, 'csv'), 'compta-' + (p.length === 1 ? p[0] : 'pages') + '-' + span + '.csv'); }).then(function () { return new Promise(function (ok) { setTimeout(ok, 350); }); }); }, Promise.resolve())
        .then(function () { busy = false; m.close(); }, function (er) { busy = false; msg.textContent = er && er.message ? er.message : tr('Connexion impossible. Réessayez.'); paint(); });
    });
    paint();
  }

  // Ouverture du volet : (re)chargement ; l'état de la barre suit les activités.
  function onShow() { syncActs(); if (S.act != null) load(); }
  if (window.MutationObserver) {
    var was = root.classList.contains('hidden');
    new MutationObserver(function () { var h = root.classList.contains('hidden'); if (was && !h) onShow(); was = h; }).observe(root, { attributes: true, attributeFilter: ['class'] });
  }

  // 23 déc. 2026 (Gaspard) : la pilule « Objectifs » (retour vers la vue Objectifs) est retirée ; le tiroir des volets suffit pour quitter l'écran.
  TMT.compta = { hasAny: hasAny };
})();
