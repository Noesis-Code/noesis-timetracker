/* Barre des volets (chantier B, 20 oct. 2026 ; R18 de docs/regles/regles-rangement.md).
 * 7 déc. 2026 (Émilien, maquette validée) : au repos seul le « + » en verre fort est visible, À GAUCHE. Le toucher DÉPLIE la pilule des volets (même effet d'ouverture que le choix des couleurs
 * des activités : swatchPop, styles.css) ; choisir un volet la REPLIE. À la place de la pilule : volet Tâches = barre « Nouvelle tâche » (zone d'écriture de aujourdhui.js, classe composerRest) ;
 * volet Objectifs (Feuille de route) = bouton « Modifier » de la taille de la pilule (bascule le mode édition de l'arbre, TMT.objectifsArbre.setEdit) ; Chrono, Communauté, Graphique : « + » seul.
 * Tâches et Objectifs sont DEUX volets indépendants (18 nov. 2026) ; l'ancien volet « Feuille de route » (identifiant « goals ») est migré en Tâches + Objectifs aux mêmes places.
 * Plus d'appui long ni de « + » d'ajout : ajouter, retirer et ordonner les volets se fait UNIQUEMENT dans Réglages > Modules (js/modules.js, via TMT.navBar).
 * Règle Q1 : au moins un des volets Chrono, Tâches, Objectifs ou Horaire reste dans la barre ; 5 volets visibles au plus (18 nov. 2026), le reste défile.
 * L'ordre est mémorisé par compte (localStorage) ; l'app s'ouvre sur l'onglet le plus à gauche (modules.js → TMT.navBar.firstTab).
 * Trade Tracker est un onglet ajoutable : l'ajouter connecte le module « trade » (TMT.modules.setTrade).
 * 26 oct. 2026 (Émilien) : volet Horaire (module « horaire »).
 * 18 déc. 2026 (Émilien) : le profil (#whoami) et les réglages (#profileSettingsBtn) quittent la barre du haut : lignes « Profil » et « Réglages » en haut du tiroir (index.html), toujours présentes (plus de règle « profil seulement avec Communauté »).
 * 17 déc. 2026 (Gaspard) : dans l'écran Comptabilité, la pilule « Outils » (js/compta.js) occupe l'emplacement (mode « compta »), à droite du « + » qui garde sa place. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var nav = document.querySelector('.tabbar');
  var pill = document.getElementById('tabbarPill');
  var fab = document.getElementById('tabbarFab');
  var slot = document.getElementById('tabbarSlot');
  var modifyBtn = document.getElementById('tabbarModify');
  var drawer = document.getElementById('tabbarDrawer'), drawerOv = document.getElementById('tabbarDrawerOv');
  var list0 = drawer && drawer.querySelector('.cmpDrawerList');
  if (!nav || !pill || !fab || !slot || !modifyBtn || !drawer || !drawerOv || !list0) return;
  // 18 déc. 2026 (Émilien) : le « + » ouvre un TIROIR qui sort de la gauche (.cmpDrawer, composants.css) ; les boutons des volets (jamais recréés) y sont déplacés en liste verticale. La pilule reste un emplacement vide.
  Array.prototype.slice.call(pill.querySelectorAll('.tabBtn')).forEach(function (b) { list0.appendChild(b); });
  modifyBtn.textContent = tr('Modifier');
  var barOpen = false; // tiroir ouvert par le « + »
  // 18 déc. 2026 (Émilien) : le tiroir montre les 7 MODULES en 3 volets (noms provisoires) ; il ne suit plus l'ordre de Réglages > Modules, seulement la visibilité. Boutons .tabBtn existants réutilisés (jamais recréés).
  var GROUPS = [['Allocation', ['chrono', 'capital']], ['Communauté', ['community', 'producteur']], ['Stratégie', ['bilan', 'objectives', 'tasks']]];
  var NAMES = { chrono: 'Temps', community: 'Client', bilan: 'Graphique', objectives: 'Objectifs', tasks: 'Tâches', horaire: 'Horaire', trade: 'Trade Tracker' };
  var ALL = ['chrono', 'tasks', 'objectives', 'bilan', 'horaire', 'community', 'trade'];
  var KEEP = ['chrono', 'tasks', 'objectives', 'horaire']; // au moins un de ces trois doit rester dans la barre (26 oct. 2026)
  var treeEdit = false; // mode édition de l'arbre (événement « tmt:arbre-edit »)

  function pid() { var p = typeof TMT.getProfile === 'function' ? TMT.getProfile() : null; return p && p.id; }
  function key() { return 'noesis-bar:' + (pid() || ''); }
  function mods() { return TMT.modules || null; }
  function tabAllowed(tab) { var m = mods(); return !(m && m.tabOn) || m.tabOn(tab); }
  function tradeOn() { var m = mods(); return !!(m && m.tradeOn && m.tradeOn()); }
  function btnOf(tab) { return list0.querySelector('.tabBtn[data-tab="' + tab + '"]'); }

  var ORDER = ['chrono', 'bilan', 'objectives', 'tasks', 'community', 'horaire', 'trade']; // ordre voulu par Émilien (16 déc. 2026) : Chrono, Graphique, Feuille de route, Tâches, Communauté
  function defaults() { var d = ORDER.slice(0, 6); if (tradeOn()) d.push('trade'); return d; }
  function load() {
    var list = null;
    try { list = JSON.parse(localStorage.getItem(key()) || 'null'); } catch (e) { /* illisible : défaut */ }
    if (!Array.isArray(list)) return defaults();
    // Migration (18 nov. 2026) : l'ancien volet « goals » (Feuille de route) devient Tâches puis Objectifs, à la même place ; aucun autre réglage touché.
    if (list.indexOf('goals') !== -1) {
      var mig = [];
      list.forEach(function (x) { if (x === 'goals') { if (mig.indexOf('tasks') === -1) mig.push('tasks'); if (mig.indexOf('objectives') === -1) mig.push('objectives'); } else mig.push(x); });
      list = mig; save(list);
    }
    list = list.filter(function (x, i) { return ALL.indexOf(x) !== -1 && list.indexOf(x) === i; });
    try { if (list.length && list.indexOf('bilan') === -1 && !localStorage.getItem(key() + ':bilan')) { var gi = list.indexOf('objectives'); list.splice(gi === -1 ? list.length : gi + 1, 0, 'bilan'); localStorage.setItem(key() + ':bilan', '1'); localStorage.setItem(key(), JSON.stringify(list)); } } catch (e) { /* stockage indisponible : le volet reste ajoutable dans Réglages > Modules */ } /* une seule fois par compte : le volet Bilan apparaît après la Feuille de route ; le retirer ensuite reste possible */
    // Migration (16 déc. 2026) : nouvel ordre des volets, une seule fois par profil ; les volets retirés le restent.
    try { if (list.length && !localStorage.getItem(key() + ':ordre2')) { list.sort(function (a, b) { return ORDER.indexOf(a) - ORDER.indexOf(b); }); save(list); localStorage.setItem(key() + ':ordre2', '1'); } } catch (e) { /* stockage indisponible */ }
    return list.length ? list : defaults();
  }
  function save(list) { try { localStorage.setItem(key(), JSON.stringify(list)); } catch (e) { /* stockage plein */ } }
  function visibleOrder() { return load().filter(tabAllowed); }
  function mayRemove(tab) { return visibleOrder().some(function (x) { return x !== tab && KEEP.indexOf(x) !== -1; }); }

  var extras = []; // intitulés et lignes grisées (non-boutons) du tiroir
  function mkEl(tag, cls, txt) { var e = document.createElement(tag); e.className = cls; e.textContent = txt; extras.push(e); return e; }
  // Ligne du tiroir qui ouvre un écran sans volet propre (Capital, Comptabilité, Management) : même chemin que les pilules d'accès (TMT.switchTab) ; sans activité qui l'allume, l'écran montre son état vide.
  // Icônes des lignes Capital et Team (19 déc. 2026, Émilien) : seule définition, même gabarit SVG trait que les volets (viewBox 24, trait 2, bouts ronds). Client = bonhomme cerclé, dans index.html.
  var MOD_ICONS = {
    capital: '<circle cx="12" cy="12" r="9"/><path d="M14.6 9.4c-.4-.9-1.3-1.4-2.6-1.4-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.3 0-2.2-.5-2.6-1.4"/><path d="M12 6.5V8m0 8v1.5"/>',
    compta: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>', // Comptabilité : un registre (même gabarit trait que les autres)
    management: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2"/><path d="M19 8v6M16 11h6"/>',
    trade2: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>'
  };
  function modRow(label, screen) {
    var row = mkEl('button', 'cmpDrawerRow cmpDrawerMod', tr(label)); row.type = 'button'; row.setAttribute('data-screen', screen);
    if (MOD_ICONS[screen]) row.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + MOD_ICONS[screen] + '</svg>');
    row.addEventListener('click', function () { if (screen === 'trade2') { if (typeof TMT.openTrade2 === 'function') TMT.openTrade2(); } else if (typeof TMT.switchTab === 'function') TMT.switchTab(screen); setOpen(false); });
    return row;
  }
  function paintMods() { // la ligne de l'écran affiché est en violet comme les autres volets
    extras.forEach(function (n) { var s = n.getAttribute && n.getAttribute('data-screen'); if (!s) return; var on = shown(byId('tab-' + s)); setCls(n, 'on', on); if (on) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current'); });
  }
  function layoutDrawer() {
    var on = function (tab) { var b = btnOf(tab); return !!b && load().indexOf(tab) !== -1 && tabAllowed(tab); };
    var capSub = ['horaire', 'trade'].filter(on);
    extras.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); }); extras = [];
    Array.prototype.forEach.call(list0.querySelectorAll('.tabBtn'), function (b) { if (NAMES[b.dataset.tab]) { var l = b.querySelector('.tabLabel'), n = tr(NAMES[b.dataset.tab]); if (l) l.textContent = n; b.setAttribute('aria-label', n); } });
    GROUPS.forEach(function (g) {
      list0.appendChild(mkEl('div', 'cmpDrawerGroup', tr(g[0])));
      g[1].forEach(function (tab) {
        if (tab === 'capital') {
          if (!(mods() && mods().isOn && !mods().isOn('capitale'))) list0.appendChild(modRow('Capital', 'capital')); // 22 déc. 2026 : Capital ouvre Revenu, Comptes et actifs, Partage (js/capital.js) ; sa ligne quitte le tiroir si « Capitale » est éteint
          if (TMT.compta && TMT.compta.hasAny && TMT.compta.hasAny()) list0.appendChild(modRow('Comptabilité', 'compta')); // volet à part (js/compta.js), seulement si une activité est de type Projet (ou a la Comptabilité allumée tant que son type n'est pas choisi)
          capSub.forEach(function (t) { list0.appendChild(btnOf(t)); });
          if (mods() && mods().isOn && mods().isOn('trade2')) list0.appendChild(modRow('Trade', 'trade2')); // module Trade (Trade 2) : ligne visible seulement s'il est actif
        } else if (tab === 'producteur') list0.appendChild(modRow('Team', 'management')); // Team ouvre Management (js/management.js)
        else { var b = btnOf(tab); if (b) list0.appendChild(b); }
      });
    });
    ['activity', 'stats'].forEach(function (t) { var b = btnOf(t); if (b) list0.appendChild(b); });
  }

  // Pose l'ordre et la visibilité sur les boutons existants (aucun n'est recréé : les écouteurs de app.js/trade.js restent).
  function refresh() {
    var list = load();
    layoutDrawer();
    // « Mon IA » (Réglages) sert à organiser la Feuille de route : retirée de la barre, le réglage disparaît (demande d'Émilien, 26 oct. 2026).
    document.documentElement.classList.toggle('noRoadmapBar', visibleOrder().indexOf('tasks') === -1 && visibleOrder().indexOf('objectives') === -1);
    Array.prototype.forEach.call(list0.querySelectorAll('.tabBtn'), function (b) {
      var on = list.indexOf(b.dataset.tab) !== -1 && tabAllowed(b.dataset.tab);
      b.classList.toggle('barOut', !on);
      b.tabIndex = on ? 0 : -1;
    });
    var nShown = visibleOrder().length;
        syncAction();
  }

  // ----- Bouton d'action (le « + » à droite) -----
  function byId(id) { return document.getElementById(id); }
  function shown(el) { return !!el && !!el.getClientRects().length; }
  // Quelle action le volet affiché donne-t-il au bouton ? 'tasks' (zone d'écriture), 'tree' (mode édition de l'arbre) ou rien (bouton absent).
  function actionKind() {
    var t = btnOf('tasks'), o = btnOf('objectives');
    var onTasks = !!t && t.classList.contains('active'), onObj = !!o && o.classList.contains('active');
    if ((!onTasks && !onObj) || document.documentElement.classList.contains('goalsActOpen')) return null;
    if (shown(byId('goalsDetailPage'))) return null; // une page ouverte par-dessus le volet
    if (TMT.portee && !TMT.portee.anyManage()) return null; // simple membre partout : rien à créer ni à modifier, le « + » disparaît
    if (onTasks) return shown(byId('goalsTodayView')) && TMT.todayView && TMT.todayView.toggleComposer && (!TMT.todayView.canAdd || TMT.todayView.canAdd()) ? 'tasks' : null;
    return shown(byId('goalsActivitiesView')) ? 'tree' : null;
  }
  function pressed(kind) {
    if (kind === 'tasks') return !!(TMT.todayView && TMT.todayView.composerOpen && TMT.todayView.composerOpen());
    return kind === 'tree' && treeEdit;
  }
  var LABELS = { tasks: 'Nouvelle tâche', tree: 'Modifier l’arbre' };
  function setCls(el, c, on) { if (el && el.classList.contains(c) !== on) el.classList.toggle(c, on); } // jamais de réécriture inutile : l'observateur ci-dessous n'est pas relancé en boucle
  // Ce qui occupe la place de la pilule quand elle est repliée : barre d'écriture (Tâches), bouton « Modifier » (Feuille de route) ou rien (Chrono, Communauté, Graphique).
  function syncAction() {
    var kind = actionKind(), nShown = visibleOrder().length;
    publishSlot(); paintMods();
    var bl =btnOf('bilan'), graph = !barOpen && !!bl && bl.classList.contains('active') && !!byId('tabbarGraph'); // volet Graphique : ses réglages (activité, temps, mesure) prennent la place de la pilule repliée
    var outils = !barOpen && shown(byId('tab-compta')) && !!slot.querySelector('.tabbarOutils'); // écran Comptabilité (js/compta.js) : sa pilule « Outils » prend la place de la pilule repliée, à droite du « + »
    var mode = barOpen ? 'pill' : graph ? 'graph' : outils ? 'compta' : kind === 'tasks' ? 'compose' : kind === 'tree' ? 'edit' : 'none';
    if (slot.getAttribute('data-mode') !== mode) slot.setAttribute('data-mode', mode);
    setCls(document.documentElement, 'barOpen', barOpen);
    if (fab.getAttribute('aria-expanded') !== String(barOpen)) { fab.setAttribute('aria-expanded', String(barOpen)); fab.setAttribute('aria-label', tr(barOpen ? 'Fermer' : 'Modules')); } // le « + » devient ✕ : « Fermer »
    var dOpen = drawer.classList.contains('open'); if (dOpen !== barOpen) { drawer.classList.toggle('open', barOpen); drawerOv.classList.toggle('open', barOpen); }
    var slots = document.querySelectorAll ? document.querySelectorAll('.arAddSlot') : []; // « + » de l'arbre (téléphone tourné, barre masquée)
    Array.prototype.forEach.call(slots, function (s) { if (!kind) s.removeAttribute('aria-pressed'); else { s.setAttribute('aria-label', tr(LABELS[kind])); s.setAttribute('aria-pressed', pressed(kind) ? 'true' : 'false'); } });
    if (kind === 'tree') { var pr = pressed(kind); modifyBtn.setAttribute('aria-pressed', pr ? 'true' : 'false'); modifyBtn.textContent = tr(pr ? 'Terminé' : 'Modifier'); } else { modifyBtn.removeAttribute('aria-pressed'); modifyBtn.textContent = tr('Modifier'); } // enfoncé : « Terminé » (15 déc. 2026, Émilien)
  }
  // Publie la place de l'emplacement (--slot-l, --slot-r) : la barre « Nouvelle tâche » (corps de page, aujourdhui.css) s'y aligne exactement, sur téléphone comme sur ordinateur.
  var pubL = null, pubR = null;
  function publishSlot() {
    var r = slot.getBoundingClientRect(); if (!r.width) return;
    var l = Math.round(r.left) + 'px', rr = Math.round(window.innerWidth - r.right) + 'px';
    if (l !== pubL) { pubL = l; document.documentElement.style.setProperty('--slot-l', l); }
    if (rr !== pubR) { pubR = rr; document.documentElement.style.setProperty('--slot-r', rr); }
  }
  window.addEventListener('resize', publishSlot);
  function setOpen(v) {
    v = !!v; if (v === barOpen) return;
    barOpen = v; syncAction();
    try { if (v) { var f = list0.querySelector('.tabBtn.active:not(.barOut)') || fab; f.focus({ preventScroll: true }); } else if (drawer.contains(document.activeElement)) fab.focus({ preventScroll: true }); } catch (e) { /* focus indisponible */ }
    try { document.dispatchEvent(new CustomEvent('tmt:barre')); } catch (e) { /* vieux navigateur */ } // la zone d'écriture (aujourdhui.js) se met à l'écart pendant que la pilule est dépliée
  }
  function act() {
    var kind = actionKind(), a = TMT.objectifsArbre;
    if (kind === 'tasks') TMT.todayView.toggleComposer();
    else if (kind === 'tree' && a && a.setEdit && a.isEdit) { a.setEdit(!a.isEdit()); } // l'arbre peut ne pas être encore chargé : rien ne se passe
  }
  fab.addEventListener('click', function () { setOpen(!barOpen); });
  list0.addEventListener('click', function (e) { if (e.target && e.target.closest && e.target.closest('.tabBtn, #whoami, #profileSettingsBtn')) setOpen(false); }); // choisir un volet, le profil ou les réglages ferme le tiroir (les deux lignes gardent leurs propres écouteurs, app.js)
  // Pas de ✕ dans le tiroir (décision d'Émilien, 18 déc. 2026, exception à R13) : c'est le « + » du bas qui tourne en ✕ et referme.
  drawerOv.addEventListener('click', function () { setOpen(false); }); // un toucher sur le voile le ferme aussi
  document.addEventListener('keydown', function (e) { if (barOpen && e.key === 'Escape') setOpen(false); });
  modifyBtn.addEventListener('click', act);
  document.addEventListener('click', function (e) { var s = e.target && e.target.closest && e.target.closest('.arAddSlot'); if (s) act(); }); // « + » de l'arbre (téléphone tourné)
  document.addEventListener('tmt:arbre-edit', function (e) { treeEdit = !!(e.detail && e.detail.on); syncAction(); });
  document.addEventListener('tmt:composer', syncAction);
  if (window.MutationObserver) {
    var mo = new MutationObserver(syncAction);
    [document.documentElement, list0, byId('tab-goals'), byId('tab-compta'), byId('tab-capital'), byId('tab-management'), byId('goalsTodayView'), byId('goalsActivitiesView'), byId('goalsDetailPage')].forEach(function (n) {
      if (n) mo.observe(n, { attributes: true, attributeFilter: ['class', 'style'], subtree: n === list0 });
    });
  }

  // ----- Volets de la barre : ordre, ajout, retrait (appelés par Réglages > Modules) -----
  // Ordre de gauche à droite dans la barre = ordre de haut en bas dans Réglages > Modules ; `tabs` = les volets visibles dans leur nouvel ordre.
  function setOrder(tabs) {
    var hidden = load().filter(function (t) { return tabs.indexOf(t) === -1; });
    save(tabs.concat(hidden));
    refresh();
  }
  // Volets absents de la barre qu'on peut ajouter. Tout volet absent s'ajoute, même si son module est éteint ; l'ajouter l'active (comme Trade).
  function addable() {
    var shownTabs = visibleOrder();
    return ALL.filter(function (tab) {
      if (shownTabs.indexOf(tab) !== -1) return false;
      if (tab === 'horaire') { var m = mods(); return !(m && m.horaireAllowed) || m.horaireAllowed(); } // Horaire : comptes entreprise seulement (28 oct. 2026)
      if (tab === 'management') return false; // jamais proposé à la main : on y entre par la pilule de l'onglet Communauté, quand une activité l'allume
      if (tab === 'trade') return tradeOn(); // Trade Tracker est en pause (26 oct. 2026) : proposé seulement une fois connecté
      return true;
    });
  }
  // -> Promise<{ok, message?}>
  function addTab(tab) {
    function done() { var l = load(); if (l.indexOf(tab) === -1) l.push(tab); save(l); refresh(); return { ok: true }; }
    if (!tabAllowed(tab) && mods() && mods().setTab) return mods().setTab(tab).then(function (r) { return r && r.ok ? done() : (r || { ok: false }); });
    return Promise.resolve(done());
  }
  // Retrait d'un volet sans module propre (Bilan, Trade Tracker) : il quitte la barre, ses données restent.
  function removeTab(tab) {
    if (!mayRemove(tab)) return;
    var wasActive = btnOf(tab) && btnOf(tab).classList.contains('active');
    try { localStorage.setItem(key() + ':bilan', '1'); } catch (e) { /* stockage indisponible */ } // le retrait de Bilan ne doit pas être défait par la remise en place « une seule fois » de load()
    save(load().filter(function (x) { return x !== tab; }));
    refresh();
    if (wasActive && typeof TMT.switchTab === 'function') TMT.switchTab(firstTab());
  }

  // ----- Onglet d'ouverture : le plus à gauche (Trade, simple page superposée, ne compte pas) -----
  function firstTab() {
    var f = visibleOrder().filter(function (t) { return t !== 'trade'; })[0];
    return f || 'chrono';
  }
  TMT.navBar = { action: act, firstTab: firstTab, refresh: refresh, order: visibleOrder, setOrder: setOrder, addable: addable, add: addTab, remove: removeTab, mayRemove: mayRemove };

  document.addEventListener('tmt:modules', refresh); document.addEventListener('tmt:activites', refresh);
  refresh();
})();
