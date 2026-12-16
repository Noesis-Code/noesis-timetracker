/* Page 1 de la Feuille de route, vue « Tâches » (27 oct. 2026 ; 6 nov. 2026 : bande de la SEMAINE en haut, liste de la JOURNÉE choisie seulement) : tâches du jour de toutes les
 * activités (à cocher : cercle rempli + coche, barrée et grisée, puis descend dans « Faites aujourd'hui »), puis la barre « Ajouter une tâche ».
 * Ajout : Noèsis PROPOSE « Activité › Pôle » (POST /api/goals/capture/propose, ne crée rien) ; la flèche ↑ accepte, « Changer » choisit ailleurs ;
 * l'envoi suit la même chaîne que l'ancienne bulle de la page 1 (TMT.captureTaskFlow : pop-up selon le mode de l'IA).
 * Données : GET /api/goals/today. Monté par objectifs-page1.js (TMT.todayView.mount / show / hide). */
(function () {
  'use strict';
  var TMT = window.TMT;
  if (!TMT) return;
  var tr = function (s, v) { return typeof window.t === 'function' ? window.t(s, v) : s; };
  var PROPOSE_MS = 900, MAX_FILES = 3, MAX_BYTES = 5 * 1024 * 1024;
  var SVGNS = 'http://www.w3.org/2000/svg';

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function svg(d, sw, ring) {
    var s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', String(sw || 1.8)); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    if (ring) { var c = document.createElementNS(SVGNS, 'circle'); c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '11'); s.appendChild(c); }
    var p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', d); s.appendChild(p);
    return s;
  }
  function minutesLabel(m) { return TMT.ui.heures(m || 0); } // UN SEUL format d'heures (composants.js)
  function localIso() { var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  // Affichage instantané (29 oct. 2026, demande d'Émilien) : la dernière réponse de chaque jour est gardée (mémoire ; aujourd'hui aussi en stockage local,
  // pour le premier affichage après ouverture de l'app) et dessinée tout de suite ; la réponse du serveur la remplace ensuite.
  var cacheByDay = {}, CACHE_KEY = 'noesis_today_v2';
  function cacheUser() { try { var p = TMT.getProfile && TMT.getProfile(); return p && p.id ? String(p.id) : ''; } catch (e) { return ''; } }
  function cacheGet(day) {
    if (cacheByDay[day]) return cacheByDay[day];
    if (day !== localIso()) return null;
    try { var s = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (s && s.u && s.u === cacheUser() && s.d === day && s.data) return (cacheByDay[day] = s.data); } catch (e) {}
    return null;
  }
  function cachePut(day, d) {
    cacheByDay[day] = d;
    if (day === localIso() && cacheUser()) { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ u: cacheUser(), d: day, data: d })); } catch (e) {} }
  }

  // ---------- Pop-up ----------
  var busyBox = null, listBox = null, counter = null, timer = null, loadSeq = 0;
  var ui = {}; // éléments de la barre d'ajout
  var state = { added: [], proposal: null, options: [], choice: null, proposedFor: '', files: [], busy: false, seq: 0, debounce: null, date: null, who: null, poleId: null, open: '', members: {}, flash: null, exp: null, essor: null, expStep: 0, review: false };

  var root = null, shown = false, dock = null, viewDay = null; // viewDay : null = aujourd'hui (défaut depuis le 9 déc. 2026 : on arrive sur le jour en cours) ; 'all' = toutes les tâches (plus atteint depuis l'écran) ; sinon le jour choisi dans la bande
  function dayIso() { return (viewDay && viewDay !== 'all') ? viewDay : localIso(); }
  function viewKey() { return viewDay === 'all' ? 'all' : dayIso(); }
  function dayKind() { var d = dayIso(), t = localIso(); return d < t ? 'past' : d > t ? 'future' : 'today'; }
  // La barre n'existe à l'écran que si la vue Aujourd'hui est réellement visible (autre volet, autre vue ou page par-dessus : masquée).
  // La zone d'écriture n'apparaît que par le bouton « + » de la barre des volets (18 nov. 2026, Émilien) ; une proposition ou l'étape Enregistrer d'Expansion la garde affichée.
  var composerOpen = false;
  function flowOn() { return !!dock && (dock.classList.contains('expSave') || (ui.proposal && !ui.proposal.classList.contains('hidden'))); }
  function syncDock() {
    if (!dock) return;
    var popOn = !!dayPop && !dayPop.classList.contains('hidden'); // le pop-up des tâches du jour touché vit dans ce bloc : il reste visible même sans la barre d'écriture
    // 7 déc. 2026 (Émilien) : sur le volet Tâches la barre « Nouvelle tâche » est là AU REPOS, à la place de la pilule des volets (composerRest) ; elle s'efface pendant que la pilule est dépliée.
    var restOn = !composerOpen && !flowOn() && !popOn && canAddHere() && !document.documentElement.classList.contains('barOpen');
    var barOn = composerOpen || flowOn() || restOn;
    var vis = !!(shown && root && root.getClientRects().length && (barOn || popOn));
    dock.classList.toggle('hidden', !vis); dock.classList.toggle('noBar', !barOn);
    document.documentElement.classList.toggle('composerOn', vis && (composerOpen || flowOn()));
    document.documentElement.classList.toggle('composerRest', vis && restOn);
  } // la barre d'ajout REMPLACE la barre des volets et le « + » (19 nov. 2026, Émilien)
  // Plus de « + » pour refermer : un toucher en dehors de la barre la referme (le texte écrit reste là), sauf pendant une proposition ou l'étape Enregistrer.
  document.addEventListener('pointerdown', function (e) { if (composerOpen && dock && !flowOn() && !dock.contains(e.target) && !(e.target.closest && e.target.closest('.cmpGlass, [role="dialog"]'))) setComposer(false); });
  // Simple membre (ni propriétaire ni responsable) : aucune barre d'ajout là où il n'a pas le droit d'écrire ; le serveur refuse de toute façon (TACHE_RESERVEE_RESPONSABLES).
  function canAddHere() {
    if (!TMT.portee) return true;
    if (!TMT.portee.anyManage()) return false; // simple membre partout
    return filt.act == null || TMT.portee.canManage(filt.act); // filtre sur une activité où il n'est que membre
  }
  function setComposer(v) {
    v = !!v; if (v && !canAddHere()) v = false;
    if (v === composerOpen) return;
    composerOpen = v; syncDock(); if (!v && ui.text && document.activeElement === ui.text) ui.text.blur();
    if (v && dock) { dock.classList.remove('tasksDockIn'); void dock.offsetWidth; dock.classList.add('tasksDockIn'); if (ui.text) ui.text.focus({ preventScroll: true }); } // apparition de droite à gauche (css/aujourdhui.css)
    try { document.dispatchEvent(new CustomEvent('tmt:composer')); } catch (e) { /* vieux navigateur */ }
  } // l'éditeur d'objectif du calendrier intégré a sa propre barre : celle-ci se masque pendant ce temps
  document.addEventListener('tmt:barre', function () { syncDock(); }); // pilule des volets dépliée / repliée : la barre d'écriture au repos s'efface / revient
  function build(container) {
    root = el('div', 'tasksToday');
    listBox = el('div', 'tasksPopList tasksTree'); listBox.id = 'tasksListBox';
    busyBox = el('div', 'goalsCalBusy'); busyBox.id = 'goalsCalBusy'; // événements « Occupé » du jour choisi, toujours juste au-dessus de la liste des tâches (rempli par objectifs-page3.js)
    root.appendChild(buildFilter()); var rdvHosts = TMT.rdvAgenda ? TMT.rdvAgenda.mount(openRdvPopup) : null; if (rdvHosts) root.appendChild(rdvHosts.card); root.appendChild(buildCal()); root.appendChild(buildCalHost()); var topRow = buildTopRow(); root.appendChild(busyBox); root.appendChild(topRow); root.appendChild(listBox); root.appendChild(buildArchive()); // ordre sous le calendrier : événements du jour, compteur, liste des tâches du jour, archive
    // La barre d'ajout est AU PREMIER PLAN, fixée au-dessus de la barre des volets (comme elle). Défilé = glissement latéral entre les pages :
    // elle prend le même décalage que la page (#tab-goals) pendant le glissement, puis disparaît avec elle.
    dock = buildAdd(); dock.classList.add('tasksDock', 'hidden'); document.body.appendChild(dock); buildDayPop(); listHome = root;
    var tab = document.getElementById('tab-goals');
    if (tab && window.MutationObserver) {
      new MutationObserver(function () { dock.style.transform = tab.style.transform || ''; dock.style.transition = tab.style.transition || ''; syncDock(); }).observe(tab, { attributes: true, attributeFilter: ['style', 'class'] }); // fin de glissement vers les statistiques : l'onglet se masque, la barre se masque dans la même image (sans attendre le balayage de 300 ms)
    }
    setInterval(syncDock, 300);
    // Clavier ouvert : la barre se pose juste au-dessus du clavier, en tout temps (et revient à sa place normale, au-dessus des volets, à la fermeture).
    TMT.ui.dockKeyboard(dock, ui.text); // code commun aux barres fixes (composants.js)
    container.appendChild(root);
  }

  // ---------- Bande de la SEMAINE (modèle B, 6 nov. 2026) : jours cliquables ; le libellé du mois déploie le mois en place (classes .goalsCal*, .cmpNav de la page 3) ----------
  var calBox = null, calExpanded = true, calAnchor = null; // 9 déc. 2026 : la période de 4 semaines est toujours ouverte (calExpanded reste vrai)
  function pad2(n) { return String(n).padStart(2, '0'); }
  function isoOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function fromIso(s) { return new Date(s + 'T12:00:00'); }
  function addDays(s, n) { var d = fromIso(s); d.setDate(d.getDate() + n); return isoOf(d); }
  function mondayOf(s) { return addDays(s, -((fromIso(s).getDay() + 6) % 7)); }
  function cap1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function buildCal() { calBox = el('div', 'tasksWeek'); calAnchor = dayIso(); paintCal(); bindCalSwipe(calBox); return calBox; }
  function paintCal() {
    if (!calBox) return;
    calBox.textContent = '';
    var loc = TMT.dateLocale || undefined, sel = dayIso(), today = localIso(), anchor = calAnchor || sel;
    var nav = el('div', 'cmpNav cmpNav--sm goalsCalNav');
    var prev = el('button', 'cmpNavArrow', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', tr('Période précédente'));
    var next = el('button', 'cmpNavArrow', '›'); next.type = 'button'; next.setAttribute('aria-label', tr('Période suivante'));
    var pStart = periodStart(anchor), pEnd = addDays(pStart, 27);
    var label = el('span', 'cmpNavLabel tasksWeekLabel'); // libellé de période, sans flèche : plus rien à ouvrir
    var dm = function (s) { return fromIso(s).toLocaleDateString(loc, { day: 'numeric', month: 'short' }); };
    label.textContent = (TMT.calNums ? 'P' + TMT.calNums.period(pStart) + ' · ' : '') + dm(pStart) + ' – ' + dm(pEnd);
    prev.addEventListener('click', function () { stepCal(-1); });
    next.addEventListener('click', function () { stepCal(1); });
    var mb = el('button', 'calMonthBtn', tr('Mois')); mb.type = 'button'; // mois en plein écran (js/calendrier-mois.js) ; choisir un jour le ferme et ouvre ce jour
    mb.addEventListener('click', function () { if (TMT.calMonth) TMT.calMonth.open({ iso: dayIso(), act: filt.act, pick: function (d) { calAnchor = d; pickDay(d); } }); });
    nav.appendChild(label); nav.appendChild(mb); calBox.appendChild(nav); // libellé du mois seul en haut ; les flèches encadrent le calendrier (centrées sur lui, elles descendent quand le mois se déploie)
    var frame = el('div', 'tasksWeekFrame'), grid = el('div', 'tasksWeekGrid');
    var head = el('div', 'goalsCalHead');
    for (var k = 0; k < 7; k++) head.appendChild(el('span', null, cap1(new Date(2024, 0, 1 + k).toLocaleDateString(loc, { weekday: 'narrow' })))); // 1er janv. 2024 = lundi
    var hw = el('div', 'tasksWeekHead'); hw.appendChild(head); calBox.appendChild(hw); // initiales des jours HORS du cadre : les flèches se centrent sur les cases des numéros
    var first = periodStart(anchor), rows = 4;
    for (var r = 0; r < rows; r++) {
      var wrow = el('div', 'calWeekRow'), week = el('div', 'goalsCalWeek'), days = el('div', 'goalsCalDays');
      if (TMT.calNums) { var wn = el('span', 'calWeekNum', 'S' + TMT.calNums.week(addDays(first, r * 7))); wn.appendChild(el('i', null, 'P' + TMT.calNums.period(addDays(first, r * 7)))); wrow.appendChild(wn); } // numéro de la semaine, à gauche de sa rangée
      for (var c = 0; c < 7; c++) {
        var di = addDays(first, r * 7 + c);
        var cell = el('button', 'goalsCalDay' + '' + (di === today ? ' today' : '') + (di === sel && viewDay !== 'all' ? ' sel' : ''), String(+di.slice(8, 10)));
        cell.type = 'button'; cell.setAttribute('data-day', di);
        // Colonne du jour : numéro (bouton existant) + tâches du jour dessous, comme le calendrier de la page 3 (mêmes classes, mêmes étiquettes).
        var col = el('div', 'goalsCalCol' + ''), chips = el('div', 'goalsCalChips'); chips.setAttribute('data-iso', di);
        (function (d) { col.addEventListener('click', function () { if (TMT.dayTap) TMT.dayTap(d, function () { pickDay(d); }); else pickDay(d); }); })(di);
        col.appendChild(cell); col.appendChild(chips); days.appendChild(col);
      }
      week.appendChild(days); wrow.appendChild(week); grid.appendChild(wrow);
    }
    frame.appendChild(prev); frame.appendChild(grid); frame.appendChild(next); calBox.appendChild(frame);
    syncCalSel(); paintBand(false);
  }
  // Étiquettes des tâches sous chaque jour de la bande / du mois (2 au plus, puis « +n »), toutes activités ou celle du filtre : GET /api/goals/days. Rafraîchies avec la liste.
  var bandCache = { key: '', at: 0, by: null }, bandSeq = 0;
  function fillBand(by) {
    if (!calBox) return;
    Array.prototype.forEach.call(calBox.querySelectorAll('.goalsCalChips'), function (box) {
      var iso = box.getAttribute('data-iso'); if (TMT.fillDayChips) TMT.fillDayChips(box, by[iso], bandBusy[iso]);
    });
  }
  var bandBusy = {};
  document.addEventListener('tmt:events', function () { bandCache = { key: '', at: 0, by: null }; paintBand(true); syncDayPop(); }); // événement créé : étiquettes et liste du jour se mettent à jour
  function paintBand(force) {
    if (!calBox || calOn) return;
    var boxes = calBox.querySelectorAll('.goalsCalChips'); if (!boxes.length) return;
    var from = boxes[0].getAttribute('data-iso'), to = boxes[boxes.length - 1].getAttribute('data-iso'), key = from + '|' + to + '|' + (filt.act == null ? '' : filt.act);
    if (bandCache.key === key && bandCache.by) { fillBand(bandCache.by); if (!force && Date.now() - bandCache.at < 5000) return; }
    var seq = ++bandSeq;
    TMT.api('GET', '/api/goals/days?from=' + from + '&to=' + to + (filt.act == null ? '' : '&activityId=' + filt.act)).then(function (d) {
      if (seq !== bandSeq) return;
      var by = {}; ((d && d.days) || []).forEach(function (x) { by[x.date] = x.tasks || []; });
      bandCache = { key: key, at: Date.now(), by: by }; fillBand(by);
    }).catch(function () {});
    if (TMT.loadEventDays) TMT.loadEventDays(from, to).then(function (d) { if (seq === bandSeq) { bandBusy = d; if (bandCache.by) fillBand(bandCache.by); } });
  }
  // Balayage sur le calendrier : change de semaine (ou de mois déployé), jamais de page (les écouteurs de page ne voient pas le geste).
  function bindCalSwipe(node) {
    var x0 = 0, y0 = 0, on = false;
    node.addEventListener('touchstart', function (e) { e.stopPropagation(); on = e.touches.length === 1; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    node.addEventListener('touchmove', function (e) { e.stopPropagation(); }, { passive: true });
    node.addEventListener('touchend', function (e) {
      e.stopPropagation(); if (!on) return; on = false;
      var t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) stepCal(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  // Début (lundi) de la période de 4 semaines (P1…P13, numérotation de calendrier-numeros.js) qui contient ce jour.
  function periodStart(iso) { var m = mondayOf(iso), w = TMT.calNums ? TMT.calNums.week(iso) : 1; return addDays(m, -((w - 1) % 4) * 7); }
  function stepCal(n) {
    calAnchor = addDays(periodStart(calAnchor || dayIso()), 28 * n);
    paintCal(); calNavChanged();
  }
  // Libellé du mois : replie / déploie (jamais au choix d'un jour). resetAnchor (calendrier importé) : en repliant, la semaine est celle du jour choisi, sinon d'aujourd'hui.
  function toggleExpand(resetAnchor) {
    if (calExpanded && resetAnchor) calAnchor = viewDay === 'all' ? localIso() : dayIso();
    calExpanded = !calExpanded; paintCal(); syncDayPop(); calNavChanged();
    if (!calExpanded) setComposer(false); // 05 : déplier le mois n'ouvre ni la barre « Nouvelle tâche » ni le clavier (elle s'ouvre au toucher d'un jour ou par « + ») ; elle se ferme au repli
  }
  function calNavChanged() { if (calOn && TMT.goalsCalNavChanged) TMT.goalsCalNavChanged(); } // la période du calendrier importé suit la semaine / le mois affiché
  // Jour choisi : la liste ne montre QUE cette journée. Futur : les ajouts sont datés de ce jour ; passé : lecture seule.
  // Jour touché (comme la page 3) : la liste sous le calendrier disparaît ; les tâches du jour s'affichent dans un pop-up au-dessus de la barre d'ajout (✕ = retour à toutes les tâches).
  var dayPopCount = null, dayPop = null, dayPopBody = null, dayPopKick = null, listHome = null;
  function buildDayPop() {
    dayPop = el('div', 'tasksPropose cmpGlass tasksDayPop hidden');
    var head = el('div', 'tasksProposeHead'); dayPopKick = el('span', 'tasksProposeKicker'); head.appendChild(dayPopKick);
    dayPopCount = el('span', 'tasksCounter tasksDayCount'); head.appendChild(dayPopCount);
    head.appendChild(TMT.ui.closeBtn(function () { if (viewDay !== 'all') pickDay(dayIso()); setComposer(false); }, tr('Fermer'))); // ✕ du pop-up : il se ferme et la barre d'ajout aussi
    dayPopBody = el('div', 'tasksProposeBody'); dayPop.appendChild(head); dayPop.appendChild(dayPopBody);
    dock.insertBefore(dayPop, dock.firstChild);
  }
  function syncDayPop() {
    if (!dayPop || !listHome) return;
    var on = false; // 9 déc. 2026 (Gaspard) : plus de pop-up, la liste du jour reste toujours sous le calendrier
    if (listBox.parentNode !== listHome) listHome.insertBefore(listBox, document.getElementById('goalsTodayArchiveSection'));
    if (TMT.paintDayBusy) TMT.paintDayBusy(viewDay === 'all' ? null : dayIso()); // événements « Occupé » du jour choisi
    dayPop.classList.toggle('hidden', !on); syncDock();
    if (root) { root.classList.toggle('dayPopOn', on); root.classList.toggle('calUnfolded', !!calExpanded); }
  }
  function pickDay(d) {
    // 10 déc. 2026 : toucher un jour n'ouvre plus la zone d'écriture (la période est toujours ouverte : elle restait ouverte, html.composerOn bloquait le défilement de la page) ; la barre « Nouvelle tâche » est déjà là au repos.
    var nv = d === localIso() ? null : d; viewDay = nv; if (!calExpanded) calAnchor = d; // retoucher le jour choisi le garde (plus de vue « toutes » depuis le 9 déc. 2026) ; la période reste affichée
    state.date = null;
    paintCal(); syncDayPop();
    var c = cacheGet(viewKey()); if (c) render(c); else { listBox.textContent = ''; }
    refresh();
  }
  // Minuit / retour au premier plan : le cercle « aujourd'hui », la nature du jour choisi (passé / futur) et la liste se mettent à jour.
  var lastToday = localIso();
  function rollDay() { var t = localIso(); if (t === lastToday) return; lastToday = t; if (!viewDay || viewDay === 'all') calAnchor = t; paintCal(); if (shown) { var c = cacheGet(viewKey()); if (c) render(c); refresh(); } }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) rollDay(); });
  setInterval(rollDay, 30000);
  function resetDay() { viewDay = null; calAnchor = localIso(); calExpanded = true; paintCal(); syncDayPop(); }

  // ---------- Calendrier de la page 3 intégré (7 nov. 2026, demande d'Émilien) : UN SEUL calendrier, celui de la page 3 (objectifs-page3.js : TMT.showGoalsCalendar, aucune copie) ----------
  // Il remplace la bande de la semaine QUAND le filtre désigne un pôle (sans secteurs) ou un secteur ; sans filtre ou avec une activité seule, la bande reste telle quelle.
  // Le jour touché dans sa grille filtre la liste d'ici (crochet calHook) ; la barre « Nouvelle tâche… » d'ici est celle qui ajoute, datée de ce jour.
  var calHost = null, calOn = false, calKey = '', calAt = 0, calSeq = 0;
  var calHook = {
    current: function () { return viewDay === 'all' ? null : dayIso(); },
    pick: function (iso) { pickDay(iso); },
    topHost: null, // posé après la construction de la rangée du haut
    nav: function () { return { anchor: calAnchor || dayIso(), expanded: calExpanded }; },
    step: function (n) { stepCal(n); },
    toggle: function () { toggleExpand(true); },
    setNav: function (iso) { calAnchor = iso; paintCal(); },
    released: function () { calSeq++; calOn = false; calKey = ''; setCalOn(false); } // la page 3 reprend son calendrier : la bande revient
  };
  function buildCalHost() { calHost = el('div', 'tasksCalHost hidden'); bindCalSwipe(calHost); return calHost; }
  function setCalOn(on) { if (calBox) calBox.classList.toggle('hidden', on); if (calHost) calHost.classList.toggle('hidden', !on); if (root) root.classList.toggle('calIntegrated', on); }
  function calCat() { return filt.act != null && filt.pole != null ? (filt.sectorKey || filt.pole) : null; } // catégorie du calendrier : le secteur, ou le pôle sans secteurs
  function syncCalSel() { if (calOn && TMT.goalsCalSetSel) TMT.goalsCalSetSel(calHook.current()); }
  function calOff() { calSeq++; calOn = false; calKey = ''; setCalOn(false); if (TMT.goalsCalUnmount) TMT.goalsCalUnmount(); }
  function syncCalendar(date, force) {
    var cat = calCat();
    if (!cat || !calHost || !TMT.showGoalsCalendar) { calOff(); return Promise.resolve(false); }
    var key = filt.act + '|' + filt.pole + '|' + (filt.sectorKey || '');
    if (!force && calOn && key === calKey && Date.now() - calAt < 3000) return Promise.resolve(true);
    calHook.topHost = periodHost;
    var seq = ++calSeq, d = date || calAnchor || dayIso();
    return TMT.showGoalsCalendar({ activityId: filt.act, poleKey: filt.pole, secteurKey: filt.sectorKey || null, date: d }, calHost, calHook).then(function (r) {
      if (seq !== calSeq) return !!r;
      if (!r) { calOff(); return false; } // pas de planning pour cette catégorie (ex. pôle qui a des secteurs) : la bande reste
      calKey = key; calAt = Date.now(); calOn = true; setCalOn(true);
      var chg = false;
      if (r.poleLabel && filt.poleLabel !== r.poleLabel) { filt.poleLabel = r.poleLabel; chg = true; }
      if (filt.sectorKey && r.sectorLabel && filt.sector !== r.sectorLabel) { filt.sector = r.sectorLabel; chg = true; }
      if (chg) paintFilter();
      syncCalSel();
      return true;
    });
  }
  // Après un ajout, un cochage ou un enregistrement : les cadres du calendrier (statuts, pastilles) se rechargent.
  function calReload() { if (!calOn || !TMT.reloadGoalsAll) return; TMT.reloadGoalsAll().then(function () { if (calOn && TMT.renderActivityGoals) TMT.renderActivityGoals(); }).catch(function () {}); }

  // ---------- Filtre (7 nov. 2026) : une ligne nue sous « Tâches | Objectifs », au-dessus du calendrier ----------
  // Un toucher déroule un panneau sur place : page 1 = « Toutes les activités » + les activités ; toucher une activité glisse vers la page 2 = ses pôles, chacun avec ses secteurs
  // dessous (choix direct, pas de 3e page). Balayage vers la droite = retour à la page 1. Les tâches sans objectif restent dans la liste de leur activité, pôle ou secteur.
  var filt = { act: null, pole: null, sector: null }, filterBox = null, fv = { open: false, browse: null, pole: null, page: 0 };
  function filtMatch(t) { return filt.act == null || (String(t.activityId) === filt.act && (filt.pole == null || t.pole === filt.pole) && (filt.sector == null || (t.sectorKey !== undefined && filt.sectorKey ? t.sectorKey === filt.sectorKey : t.sector === filt.sector))); }
  var filterRow = null, periodHost = null;
  // Rangée du haut : icône de filtre à gauche ; à sa droite, la ligne de période du calendrier importé (masquée quand le panneau de filtre est ouvert).
  function buildFilter() { filterRow = el('div', 'tasksFilterRow'); filterBox = el('div', 'tasksFilter'); periodHost = el('div', 'tasksPeriodHost'); filterRow.appendChild(filterBox); filterRow.appendChild(periodHost); filterRow.appendChild(buildRdvBtn()); paintFilter(); return filterRow; }
  // Prise de rendez-vous par des clients (10 déc. 2026, maquette P6) : le bouton n'existe que si l'endroit du filtre a la prise de rendez-vous activée (TMT.rdvAgenda.targets) ; il ouvre un panneau, jamais le pop-up directement.
  function openRdvPopup(step, act, scope) { // step (2 = disponibilités, 3 = liens), act et scope (« _ », clé de pôle ou de secteur) : facultatifs ; carte « Découvrir » : première activité réglable
    var l = ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a && a.id != null && a.canManage !== false; });
    var id = act != null ? act : (filt.act != null ? filt.act : (l.length ? l[0].id : null));
    if (id != null && TMT.rendezVous) TMT.rendezVous.open(id, function () { document.dispatchEvent(new CustomEvent('tmt:events')); }, step, scope);
  }
  var rdvBtn = null, rdvPanel = null;
  function closeRdvPanel() { if (rdvPanel) { rdvPanel.remove(); rdvPanel = null; } document.removeEventListener('click', outsideRdv, true); }
  function outsideRdv(e) { if (rdvPanel && !rdvPanel.contains(e.target) && !(rdvBtn && rdvBtn.contains(e.target))) closeRdvPanel(); }
  var rdvSig = null; // signature des endroits du filtre : le panneau ne se ferme que si elle change (loadStruct et tmt:rdvplaces repeignent sans rien changer)
  function paintRdvBtn() { // visible seulement si l'endroit du filtre est activé ; caché pendant le chargement
    if (!rdvBtn) return;
    var t = TMT.rdvAgenda && TMT.rdvAgenda.targets(filt), sig = JSON.stringify(t);
    if (sig !== rdvSig) { rdvSig = sig; closeRdvPanel(); }
    rdvBtn.classList.toggle('hidden', !t);
  }
  function buildRdvBtn() {
    var b = rdvBtn = el('button', 'caSubProjectBtn tasksFilterBtn tasksRdvBtn hidden'); b.type = 'button'; b.textContent = tr('Rendez-vous');
    b.addEventListener('click', function () {
      if (rdvPanel) { closeRdvPanel(); return; }
      var t = TMT.rdvAgenda && TMT.rdvAgenda.targets(filt); if (!t) return;
      var acts = t.one ? [] : t.many.map(function (p) { return String(p.act); }).filter(function (x, i, l) { return l.indexOf(x) === i; }), first = t.one ? null : (t.many.filter(function (p) { return !p.pole; })[0] || t.many[0]), solo = t.one || (acts.length === 1 && { act: acts[0], scope: first.sectorKey || first.pole || '_' }); // filtre sur un endroit activé, ou une seule activité avec rendez-vous (même en « Tous ») // un seul endroit : le panneau n'apporte rien, le pop-up s'ouvre directement (liens et chiffres à l'étape 3)
      if (solo) { openRdvPopup(0, solo.act, solo.scope); return; }
      rdvPanel = TMT.rdvAgenda.panel(t, function (act, scope, step) { openRdvPopup(step, act, scope); }, closeRdvPanel); filterRow.appendChild(rdvPanel);
      document.addEventListener('click', outsideRdv, true);
    });
    document.addEventListener('tmt:rdvplaces', paintRdvBtn);
    return b;
  }
  var struct = null; // { activityId: [{ key, label, secteurs: [{ key, label }] }] }, lu comme l'arbre (GET /api/objectifs/structure)
  function loadStruct() {
    return TMT.api('GET', '/api/objectifs/structure').then(function (r) { var m = {}; ((r && r.activities) || []).forEach(function (a) { m[String(a.id)] = a.poles || []; }); struct = m; return TMT.ui.couleur(0); }).then(function () { paintFilter(); }).catch(function () {});
  }
  function filtData(actId) {
    var acts = ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a && a.id != null; });
    if (filt.act != null && !acts.some(function (a) { return String(a.id) === filt.act; })) filt = { act: null, pole: null, sector: null };
    var poles = [], seen = {}, secs = {};
    ((lastData && lastData.tasks) || []).filter(function (t) { return actId != null && String(t.activityId) === String(actId); }).forEach(function (t) {
      if (!seen[t.pole]) { seen[t.pole] = true; poles.push({ key: t.pole, label: t.poleName || t.pole, idx: t.poleIndex || 0 }); secs[t.pole] = []; }
      if (t.sector && !secs[t.pole].some(function (s) { return s.label === t.sector; })) secs[t.pole].push({ label: t.sector, key: t.sectorKey || null });
    });
    // Structure de l'activité (pôles et secteurs, comme l'arbre) : toujours proposée, même sans tâche chargée (jour touché, activité sans tâche).
    var st = struct && actId != null ? struct[String(actId)] : null;
    if (st) st.forEach(function (p, i) {
      if (!seen[p.key]) { seen[p.key] = true; poles.push({ key: p.key, label: p.label || p.key, idx: i - 1000 }); secs[p.key] = []; }
      (p.secteurs || []).forEach(function (x) { if (!secs[p.key].some(function (y) { return y.label === x.label; })) secs[p.key].push({ label: x.label, key: x.key || null }); });
    });
    poles.sort(function (a, b) { return a.idx - b.idx; });
    return { acts: acts, poles: poles, secs: secs };
  }
  function applyFilt(next) { filt = next; fv.open = false; fv.browse = null; fv.pole = null; fv.page = 0; if (composerOpen && !canAddHere()) setComposer(false); else document.dispatchEvent(new CustomEvent('tmt:composer')); paintFilter(); if (lastData) render(lastData); syncCalendar(); }
  function poleColorOf(actId, key) { return TMT.scopeFilter.poleColor(struct, actId, key); } // nuance standard du pôle (composant commun)
  var fctx = { view: null, filt: function () { return filt; }, data: filtData, poleColor: poleColorOf, apply: applyFilt, set: function (n) { filt = n; }, refresh: function () { if (lastData) render(lastData); syncCalendar(); }, repaint: function () { paintFilter(); }, onOpen: function () { loadStruct(); } }; // le dessin du filtre est le composant commun js/filtre-niveau.js (partagé avec le Bilan)
  // Événements rattachés (9 déc. 2026) : le filtre actif ne garde que les événements rattachés à ce niveau ; les événements sans rattachement (importés) restent toujours visibles.
  TMT.tasksScope = { struct: function () { return struct; }, filt: function () { return filt; }, load: function () { return loadStruct(); } };
  TMT.evFilter = function (list) {
    return (list || []).filter(function (e) {
      if (!e.act || filt.act == null) return true;
      if (String(e.act) !== filt.act) return false;
      if (filt.pole != null && e.pole !== filt.pole) return false;
      if (filt.sector && e.sector !== filt.sector) return false;
      return true;
    });
  };
  function paintFilter() {
    if (!filterBox) return; fctx.view = fv; if (filterRow) filterRow.classList.toggle('open', fv.open);
    TMT.scopeFilter.paint(filterBox, fctx); paintRdvBtn();
  }

  // « Archive » (fin de l'onglet) : même gabarit que « Archives » de l'onglet Tâches (mêmes classes, CSS partagé) ; les lignes sont celles de la liste du jour,
  // mais pour toutes les activités (GET /api/goals/archive). Tâches faites des 7 derniers jours ; passé ce délai elles n'apparaissent plus, mais restent en base.
  var rowBuilder = null; // fonction de rendu d'une ligne de tâche d'Aujourd'hui (définie dans render)
  function archiveOpen() { var p = document.getElementById('goalsTodayArchivePanel'); return !!p && !p.classList.contains('hidden'); }
  function loadArchive() {
    TMT.api('GET', '/api/goals/archive').then(function (d) {
      var box = ui.archList, today = localIso(), tasks = ((d && d.tasks) || []).filter(function (x) { var dd = new Date(x.doneAt); return !isNaN(dd) && isoOf(dd) === today; }); // l'archive, c'est le jour : seulement les tâches cochées aujourd'hui
      box.textContent = '';
      if (rowBuilder) tasks.forEach(function (task) { rowBuilder(task, box); }); // même ligne que dans la liste du jour (cocher/décocher : la tâche repart dans la liste)
      ui.archEmpty.classList.toggle('hidden', tasks.length > 0);
    }).catch(function (e) { if (window.console) console.error('Archive : ' + ((e && e.message) || e)); });
  }
  function buildArchive() {
    var sec = el('div'); sec.id = 'goalsTodayArchiveSection'; sec.classList.add('hidden'); ui.archSec = sec; // visible seulement quand une tâche est cochée (jamais sur un jour passé)
    var head = el('div', 'sectionTitleRow historyHeaderClickable'); head.id = 'goalsTodayArchiveHeader'; ui.archTitle = el('p', 'sectionTitle', tr('Faites aujourd’hui')); head.appendChild(ui.archTitle);
    var panel = el('div', 'hidden'); panel.id = 'goalsTodayArchivePanel';
    ui.archList = el('div'); ui.archEmpty = el('p', 'hint hidden', tr('Aucune tâche terminée aujourd’hui.'));
    panel.appendChild(ui.archList); panel.appendChild(ui.archEmpty);
    head.addEventListener('click', function () {
      var opening = !archiveOpen();
      panel.classList.toggle('hidden', !opening);
      if (opening) { loadArchive(); window.requestAnimationFrame(function () { head.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); }
    });
    sec.appendChild(head); sec.appendChild(panel);
    return sec;
  }
  // Rangée du haut : icône de tri à gauche, compteur « faites / à faire » (X / Y, rien d'autre) à droite.
  function buildTopRow() {
    var row = el('div', 'tasksTopRow');
    counter = el('span', 'tasksCounter');
    row.appendChild(counter);
    return row;
  }
  // Barre d'ajout : [📎 à gauche] [texte] [↑ flèche d'envoi] ; au-dessus, la proposition de Noèsis.
  function buildAdd() {
    var box = el('div', 'tasksPopAdd');
    ui.proposal = el('div', 'tasksPropose cmpGlass hidden'); // verre commun (R31), comme la barre des volets
    var kick = el('div', 'tasksProposeHead');
    ui.kicker = el('span', 'tasksProposeKicker', tr('Noèsis propose'));
    ui.close = TMT.ui.closeBtn(function () {
      if (state.gen && state.gen.tasks && state.gen.tasks.length) { TMT.ui.confirm(tr('Êtes-vous sûr de vouloir effacer les tâches générées ?'), { ok: tr('Effacer'), danger: true }).then(function (yes) { if (yes) reset(); }); return; }
      if (state.exp || state.expStep) { reset(); return; }
      if (state.review && ui.text.value.trim()) { TMT.ui.confirm(tr('Êtes-vous sûr de vouloir quitter sans enregistrer ?'), { ok: tr('Quitter') }).then(function (yes) { if (yes) reset(); }); return; } // la ✕ ne l'enregistre plus : elle la supprime, après confirmation (20 nov. 2026, Émilien) ; c'est « Enregistrer » qui l'enregistre
      reset(); }, tr('Fermer')); // ✕ en haut à droite (R13)
    kick.appendChild(ui.kicker); kick.appendChild(ui.close);
    ui.body = el('div', 'tasksProposeBody'); // la seule zone qui défile, sous le titre et la ✕ qui restent en place
    ui.fields = el('div', 'tasksFields');
    ui.hint = el('p', 'tasksProposeHint', tr('Rien n’est rangé sans vous : ↑ valide ce rangement.'));
    ui.pages = el('div', 'tasksPages'); ui.track = el('div', 'tasksTrack');
    var pageA = el('div', 'tasksPage tasksPageA'); pageA.appendChild(ui.fields); pageA.appendChild(ui.hint);
    ui.tasksBox = el('div', 'tasksPage tasksPageB off');
    ui.track.appendChild(pageA); ui.track.appendChild(ui.tasksBox); ui.pages.appendChild(ui.track); ui.body.appendChild(ui.pages);
    bindSwipe(ui.pages);
    ui.proposal.appendChild(kick); ui.proposal.appendChild(ui.body);

    var bar = el('div', 'tasksComposer');
    var clip = el('label', 'tasksClip cmpSymbol');
    clip.title = tr('Joindre un document ou une image'); clip.setAttribute('aria-label', tr('Joindre un document ou une image'));
    clip.appendChild(svg('M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48', 2));
    ui.file = el('input', 'hidden'); ui.file.type = 'file'; ui.file.multiple = true;
    ui.file.accept = '.txt,.md,.markdown,.csv,.docx,.pdf,text/*,image/*';
    clip.appendChild(ui.file);
    ui.file.addEventListener('change', onPick);
    ui.text = el('textarea', 'tasksText'); ui.text.rows = 1; ui.text.maxLength = 300; ui.text.placeholder = tr('Nouvelle tâche…');
    ui.text.addEventListener('input', onType);
    ui.text.addEventListener('focus', function () { if (!composerOpen && canAddHere()) { composerOpen = true; syncDock(); try { document.dispatchEvent(new CustomEvent('tmt:composer')); } catch (e) { /* vieux navigateur */ } } }); // toucher la barre au repos = zone d'écriture ouverte (page figée derrière, comme avant) ; sans nouvelle animation
    ui.text.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    ui.send = el('button', 'cmpSend'); ui.send.type = 'button'; ui.send.setAttribute('aria-label', tr('Ajouter'));
    ui.send.addEventListener('mousedown', function (e) { e.preventDefault(); }); // garde le focus : le clavier reste ouvert
    ui.send.addEventListener('click', function () { if (state.longFired) { state.longFired = false; return; } send(); });
    bindLongPress(ui.send);
    ui.send.title = tr('Appui long : demande Expansion');
    bar.appendChild(clip); bar.appendChild(ui.text); bar.appendChild(ui.send);
    ui.exHint = el('p', 'tasksExHint hidden', tr('Appuyez longtemps sur ↑ pour utiliser Expansion')); // sous la barre, seulement si le texte parle de générer et qu'une activité a Expansion
    ui.chips = el('div', 'tasksChips'); ui.msg = el('p', 'tasksMsg'); // jamais de texte sous la barre (20 nov. 2026, Émilien) : ce que le code y écrit s'affiche dans la bulle AU-DESSUS (showToast) et la ligne reste vide
    if (typeof MutationObserver === 'function') new MutationObserver(function () { var m = ui.msg.textContent; if (m) { ui.msg.textContent = ''; showToast(m); } }).observe(ui.msg, { childList: true });
    ui.toast = el('p', 'tasksToast hidden'); ui.toast.setAttribute('role', 'status');
    ui.save = el('button', 'tasksSaveBtn', tr('Enregistrer')); ui.save.type = 'button'; // remplace la zone d'écriture à l'étape 2 d'Expansion (liste des tâches à valider)
    ui.save.addEventListener('click', function () { expSave(); });
    box.appendChild(ui.toast); box.appendChild(ui.proposal); box.appendChild(ui.save); box.appendChild(bar); box.appendChild(ui.chips); box.appendChild(ui.msg); box.appendChild(ui.exHint);
    return box;
  }

  function target() { return state.choice || state.proposal; }
  // Choix toujours pré-sélectionné (comme les activités du Chrono) : l'activité / le pôle / le secteur du filtre du volet, sinon le PLUS SOUVENT UTILISÉ sur les tâches de l'utilisateur (égalité : le plus récent).
  function usage(match) {
    var n = 0, last = 0, all = ((lastData && lastData.tasks) || []).concat(state.added || []);
    all.forEach(function (t) { if (match(t)) { n++; if ((t.id || 0) > last) last = t.id || 0; } });
    return { n: n, last: last };
  }
  function bestOf(list, match) {
    var best = null, bu = null;
    list.forEach(function (o) { var u = usage(function (t) { return match(t, o); }); if (!best || u.n > bu.n || (u.n === bu.n && u.last > bu.last)) { best = o; bu = u; } });
    return best;
  }
  function poleKeyOfOption(o) { var ps = (struct && struct[String(o.activityId)]) || [], key = String(o.categoryKey); for (var i = 0; i < ps.length; i++) { if (String(ps[i].key) === key || (ps[i].secteurs || []).some(function (x) { return String(x.key) === key; })) return String(ps[i].key); } return null; }
  function catUsed(t, o) { return String(t.activityId) === String(o.activityId) && String(t.sectorKey || t.pole) === String(o.categoryKey); }
  function defaultChoice(opts, actId) { // actId : activité déjà fixée (sinon filtre du volet, sinon la plus utilisée)
    if (!opts.length) return null;
    var act = actId != null ? actId : (filt.act != null && opts.some(function (o) { return String(o.activityId) === filt.act; }) ? filt.act : null);
    var inAct = act != null ? opts.filter(function (o) { return String(o.activityId) === String(act); }) : opts;
    if (act == null) { var seen = {}, firsts = []; opts.forEach(function (o) { if (!seen[o.activityId]) { seen[o.activityId] = true; firsts.push(o); } }); var a0 = bestOf(firsts, function (t, o) { return String(t.activityId) === String(o.activityId); }); inAct = opts.filter(function (o) { return o.activityId === a0.activityId; }); }
    if (filt.act != null && String(inAct[0].activityId) === filt.act && filt.pole != null) { var inPole = inAct.filter(function (o) { return poleKeyOfOption(o) === String(filt.pole); }); if (inPole.length) inAct = inPole; }
    var poles = {}, pf = []; inAct.forEach(function (o) { var k = poleOf(o); if (!poles[k]) { poles[k] = true; pf.push(o); } });
    var p0 = bestOf(pf, function (t, o) { return String(t.activityId) === String(o.activityId) && (t.poleName ? t.poleName === poleOf(o) : false); });
    var inP = inAct.filter(function (o) { return poleOf(o) === poleOf(p0); });
    if (filt.act != null && filt.sector != null && filt.sectorKey) { var fs0 = inP.filter(function (o) { return String(o.categoryKey) === String(filt.sectorKey); })[0]; if (fs0) return fs0; }
    return bestOf(inP, catUsed);
  }
  // « Produit → Interface » : pôle « Produit », secteur « Interface » ; « Privé » : un pôle sans secteur.
  function poleOf(o) { return String(o.categoryLabel || '').split(' → ')[0]; }
  function sectorOf(o) { var p = String(o.categoryLabel || '').split(' → '); return p.length > 1 ? p[1] : ''; }
  function actCount() { var seen = {}, n = 0; state.options.forEach(function (o) { if (!seen[o.activityId]) { seen[o.activityId] = true; n++; } }); return n; }
  function sectorsOfPole(t) { return state.options.filter(function (o) { return t && o.activityId === t.activityId && poleOf(o) === poleOf(t) && sectorOf(o); }); }
  function dateText(iso) {
    if (!iso) iso = dayIso();
    var d = new Date(iso + 'T12:00:00'); var s = d.toLocaleDateString(TMT.dateLocale || undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Un champ = libellé + valeur ; un toucher déroule SES choix juste dessous, décalés et reliés au champ par un trait (R36 : la ligne se déroule sur place).
  function fieldRow(key, label, value, locked) {
    var wrap = el('div', 'tasksFieldWrap' + (state.open === key && !locked ? ' open' : ''));
    var row = el('div', 'tasksField');
    row.appendChild(el('span', 'tasksFieldLabel', tr(label)));
    var b = el('button', 'tasksFieldValue'); b.type = 'button'; b.disabled = !!locked;
    b.appendChild(el('span', 'tasksFieldText', value));
    if (!locked) { b.setAttribute('aria-expanded', state.open === key ? 'true' : 'false'); b.addEventListener('click', function () { toggleChooser(key); }); }
    row.appendChild(b); wrap.appendChild(row);
    if (state.open === key && !locked) wrap.appendChild(chooserFor(key));
    return wrap;
  }
  // Date : le jour affiché est celui de la tâche (par défaut le jour de la vue) ; on le change dans le champ même, comme l'heure d'un enregistrement du Chrono.
  function dateRow(readOnly) {
    var wrap = el('div', 'tasksFieldWrap'), row = el('div', 'tasksField');
    row.appendChild(el('span', 'tasksFieldLabel', tr('Date')));
    if (readOnly) { var v = el('button', 'tasksFieldValue'); v.type = 'button'; v.disabled = true; v.appendChild(el('span', 'tasksFieldText', dateText(state.date))); row.appendChild(v); }
    else {
      var inp = el('input', 'tasksDateInput tasksDateInline'); inp.type = 'date'; inp.value = state.date || dayIso(); inp.setAttribute('aria-label', tr('Date'));
      inp.addEventListener('change', function () { state.date = inp.value || null; state.dateAuto = false; });
      row.appendChild(inp);
    }
    wrap.appendChild(row); return wrap;
  }
  function membersOf(activityId) {
    if (state.members[activityId]) return Promise.resolve(state.members[activityId]);
    return TMT.api('GET', '/api/activities/' + activityId + '/goals/members').then(function (d) { return (state.members[activityId] = (d && d.members) || []); }).catch(function () { return []; });
  }
  function paintProposal(readOnly) {
    if (state.exp) { paintExpansion(); return; }
    var t = target(), poleId = t ? t.activityId : state.poleId;
    var poleName = t ? t.activityName : ((state.options.filter(function (o) { return o.activityId === poleId; })[0] || {}).activityName || '');
    ui.proposal.classList.toggle('hidden', !(state.review || state.expStep || readOnly) || (!t && !state.options.length && !readOnly)); // jamais visible pendant l'écriture : seulement après ↑
    ui.kicker.textContent = readOnly ? '✓ ' + tr('Ajoutée') : state.expStep ? tr('Expansion') + ' · ' + tr('Où ranger les tâches') : tr(TMT.aiMode === 'absence' || !t ? 'À ranger' : 'Noèsis propose');
    ui.close.classList.toggle('hidden', !!readOnly);
    if (readOnly) state.open = '';
    ui.fields.textContent = '';
    ui.fields.appendChild(fieldRow('activity', 'Activité', poleName || tr('Choisir'), readOnly || actCount() < 2));
    ui.fields.appendChild(fieldRow('pole', 'Pôle', t ? poleOf(t) : tr('Choisir'), readOnly || !poleId));
    if (!t || sectorsOfPole(t).length) ui.fields.appendChild(fieldRow('secteur', 'Secteur', t && sectorOf(t) ? sectorOf(t) : tr('Choisir'), readOnly || !t));
    if (!state.expStep) ui.fields.appendChild(dateRow(readOnly)); // étape 1 d'Expansion : seulement le pôle et le secteur
    if (!state.expStep && !readOnly) ui.fields.appendChild(advBlock()); // « Avancé » : replié, un seul choix « Nature »
    if (!state.expStep && poleId && state.members[poleId] && state.members[poleId].length > 1) ui.fields.appendChild(fieldRow('who', 'Exécutant', state.who ? state.who.name : '—', readOnly));
    if (state.expStep) { ui.hint.textContent = tr('Balaie vers la gauche pour voir les tâches générées.'); ui.hint.classList.remove('hidden'); }
    else { ui.hint.textContent = tr('Rien n’est rangé sans vous : ↑ valide ce rangement.'); ui.hint.classList.toggle('hidden', !t || !!readOnly); }
    if (poleId && !state.members[poleId]) membersOf(poleId).then(function () { if (!readOnly && (target() ? target().activityId : state.poleId) === poleId) paintProposal(); });
  }
  // « Avancé » de la création manuelle d'une tâche : replié par défaut ; « Nature » (Maintenir / Développer) VIDE par défaut = l'IA décide en silence d'après le titre ; aucun choix de phase. Retoucher le choix l'annule.
  var NATURES = [['maintenance', 'Maintenir'], ['developpement', 'Développer']];
  function natureValue() { return state.nature || null; }
  function advBlock() {
    var box = el('div', 'tasksAdv'), wrap = el('div', 'objField objGuideRow' + (state.advOpen ? ' open' : ''));
    var head = el('button', 'objGuideHead objAdvHead cmpToggle'); head.type = 'button'; head.setAttribute('aria-expanded', state.advOpen ? 'true' : 'false');
    var tx = el('span', 'objGuideTxt'); tx.appendChild(el('span', 'cmpBlockTitle', tr('Avancé')));
    head.appendChild(tx); head.appendChild(el('span', 'cmpChev' + (state.advOpen ? ' open' : '')));
    head.addEventListener('click', function () { state.advOpen = !state.advOpen; paintProposal(); });
    wrap.appendChild(head); box.appendChild(wrap);
    if (!state.advOpen) return box;
    var row = el('div', 'objField objGuideRow' + (state.natureOpen ? ' open' : '')), h2 = el('button', 'objGuideHead cmpToggle'); h2.type = 'button'; h2.setAttribute('aria-expanded', state.natureOpen ? 'true' : 'false');
    var t2 = el('span', 'objGuideTxt'); t2.appendChild(el('span', 'cmpBlockTitle', tr('Nature'))); h2.appendChild(t2);
    var cur = NATURES.filter(function (n) { return n[0] === natureValue(); })[0];
    h2.appendChild(el('span', 'hint objGuideRight objNivAns', cur ? tr(cur[1]) : '')); h2.appendChild(el('span', 'cmpChev' + (state.natureOpen ? ' open' : '')));
    h2.addEventListener('click', function () { state.natureOpen = !state.natureOpen; paintProposal(); });
    row.appendChild(h2);
    if (state.natureOpen) {
      var seg = el('div', 'cmpSeg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Nature'));
      NATURES.forEach(function (n) { var b = el('button', natureValue() === n[0] ? 'active' : '', tr(n[1])); b.type = 'button'; b.setAttribute('aria-pressed', natureValue() === n[0] ? 'true' : 'false'); b.addEventListener('click', function () { state.nature = natureValue() === n[0] ? null : n[0]; state.natureOpen = false; paintProposal(); }); seg.appendChild(b); });
      row.appendChild(seg);
    }
    box.appendChild(row); return box;
  }
  function closeChooser() { state.open = ''; }
  // couleur standard (TMT.ui.couleur) : point = activité ; texte = pôle ou secteur (nuance de son pôle)
  function dotEl(color) { var d = el('span', 'tasksDot'); if (color) d.style.background = color; return d; } // pastille de couleur (couleur d'activité ; un pôle prend sa nuance, un secteur celle de son pôle)
  function choice(box, label, fn, look) { var b = el('button', 'tasksChoice', label); b.type = 'button'; if (look) { var dot = dotEl(''); b.insertBefore(dot, b.firstChild); var paint = function (c) { if (c) dot.style.background = c; }, c0 = TMT.ui.couleurSync(look.a, look.p, look.label); if (c0) paint(c0); else TMT.ui.couleur(look.a, look.p, look.label).then(paint); } b.addEventListener('click', function () { fn(); closeChooser(); paintProposal(); if (state.expStep) genEnsure(); }); box.appendChild(b); }
  function toggleChooser(key) { state.open = state.open === key ? '' : key; paintProposal(); }
  // Les choix du champ ouvert (construits sous lui par fieldRow).
  function chooserFor(key) {
    var box = el('div', 'tasksChooser');
    var t = target(), poleId = t ? t.activityId : state.poleId;
    if (key === 'activity') {
      var seen = {};
      state.options.forEach(function (o) {
        if (seen[o.activityId]) return; seen[o.activityId] = true;
        choice(box, o.activityName, function () {
          var mine = state.options.filter(function (x) { return x.activityId === o.activityId; });
          var same = t && mine.filter(function (x) { return x.categoryKey === t.categoryKey; })[0];
          state.poleId = o.activityId; state.who = null;
          state.choice = same || (mine.length === 1 ? mine[0] : defaultChoice(mine, o.activityId));
          if (!state.choice && state.proposal && state.proposal.activityId !== o.activityId) state.proposal = null;
        }, { dot: true, a: o.activityId });
      });
    } else if (key === 'pole') {
      var seenP = {};
      state.options.filter(function (o) { return o.activityId === poleId; }).forEach(function (o) {
        var pl = poleOf(o); if (seenP[pl]) return; seenP[pl] = true;
        choice(box, pl, function () { state.choice = defaultChoice(state.options.filter(function (x) { return x.activityId === o.activityId && poleOf(x) === pl; }), o.activityId) || o; }, { a: o.activityId, label: pl });
      });
    } else if (key === 'secteur') {
      sectorsOfPole(t).forEach(function (o) { choice(box, sectorOf(o), function () { state.choice = o; }, { a: o.activityId, label: poleOf(o) }); });
    } else if (key === 'who') {
      choice(box, '—', function () { state.who = null; });
      (state.members[poleId] || []).forEach(function (m) { choice(box, m.name, function () { state.who = { id: m.id, name: m.name }; }); });
    }
    return box;
  }
  // ---------- Expansion : la même barre comprend les demandes « fais-moi des tâches », « objectif », « Drive » ----------
  // Elles ne valent QUE pour les activités où Expansion est actif (GET /api/activities/:id/offer1). Les tâches proposées s'affichent dans le panneau,
  // cochées ; ↑ ou ✕ ajoute les cochées (POST document-tasks/apply). Objectifs et Drive ouvrent le panneau Expansion de l'activité choisie.
  function fold(x) { return String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  // Mots qui annoncent une génération (« fais-moi des tâches », « objectif », « Drive ») : le petit message sous la barre apparaît, SEULEMENT si une activité a Expansion.
  function expTrigger(label) {
    var x = fold(label);
    return /\bdrive\b/.test(x) || /\bobjectifs?\b/.test(x)
      || (/\b(taches|todo|to-do)\b/.test(x) && /\b(fais|fait|faire|cree|creer|genere|generer|propose|proposer|prepare|preparer|ajoute|ajouter|donne|planifie|planifier|trouve|trouver)\b/.test(x));
  }
  var hintSeq = 0;
  function updateExHint() {
    var label = ui.text.value.trim(), seq = ++hintSeq;
    if (!expTrigger(label)) { ui.exHint.classList.add('hidden'); return; }
    essorActivities().then(function (list) { if (seq === hintSeq) ui.exHint.classList.toggle('hidden', !list.length); }).catch(function () {});
  }
  // Mode blanc (même fondu que l'Horaire) pendant une demande Expansion ; il reste jusqu'à l'envoi (↑ ou ✕) ou l'abandon.
  function setExpMode(on) { document.documentElement.classList.toggle('modeExpansion', !!on); }
  // Appui long (500 ms) sur ↑ = demande Expansion ; le sujet décide du type : « drive » → Drive, « objectif » → objectifs, sinon des tâches.
  function expKind(label) {
    var x = fold(label);
    if (/\bdrive\b/.test(x)) return 'drive';
    if (/\bobjectifs?\b/.test(x)) return 'goals';
    return 'tasks';
  }
  // Pendant une demande Expansion, tout message passe par la ligne unique, centrée, sous la barre (la même que « Appuie longtemps… »).
  var EXHINT_DEF = tr('Appuyez longtemps sur ↑ pour utiliser Expansion');
  function say(text) {
    if (state.exp || document.documentElement.classList.contains('modeExpansion')) { ui.exHint.textContent = text || ''; ui.exHint.classList.toggle('hidden', !text); ui.msg.textContent = ''; }
    else ui.msg.textContent = text || '';
  }
  function expansionAsked() {
    if (state.busy) return;
    if (dayIso() < localIso()) { say(tr('Pas d’ajout dans un jour passé.')); return; } // jour passé : lecture seule
    var label = ui.text.value.trim();
    if (!label) { say(tr('Écrivez votre demande, puis appuyez longuement sur ↑ pour Expansion.')); return; }
    startExpansion(expKind(label), label);
  }
  var LONG_MS = 1000, LONG_MOVE = 10;
  // Appui sur ↑ possible seulement si le message « Appuie longtemps… » est affiché (texte qui annonce une génération ET Expansion payé sur une activité).
  function pressEligible() { return !!ui.text.value.trim() && !ui.exHint.classList.contains('hidden') && !state.exp && !state.expStep && !document.documentElement.classList.contains('modeExpansion'); } // pas pendant une demande déjà lancée : un appui court sur ↑ la valide sans toucher au mode blanc
  // Pendant l'appui (1 s) : la page fond vers le blanc rosé et le bouton grossit ; à la seconde, il reprend vite sa taille (en blanc) et la demande part.
  // Relâché avant : tout revient (fondu inverse).
  function bindLongPress(btn) {
    var timer = null, x0 = 0, y0 = 0;
    function cancel() { if (!timer) return; clearTimeout(timer); timer = null; btn.classList.remove('pressing'); setExpMode(false); }
    btn.addEventListener('pointerdown', function (e) {
      state.longFired = false; if (!pressEligible()) return;
      x0 = e.clientX; y0 = e.clientY; clearTimeout(timer);
      setExpMode(true); btn.classList.add('pressing');
      timer = setTimeout(function () {
        timer = null; state.longFired = true; btn.classList.remove('pressing'); // retour rapide à la taille standard
        if (navigator.vibrate) try { navigator.vibrate(15); } catch (er) { /* sans vibration */ }
        ui.exHint.textContent = tr('Touchez ✕ ou ↑ pour valider.'); ui.exHint.classList.remove('hidden');
        expansionAsked();
      }, LONG_MS);
    });
    btn.addEventListener('pointermove', function (e) { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > LONG_MOVE) cancel(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { btn.addEventListener(ev, cancel); });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  function essorActivities() {
    if (state.essor && Date.now() - state.essor.at < 60000) return Promise.resolve(state.essor.list);
    var cache = (TMT.getActivitiesCache && TMT.getActivitiesCache()) || [];
    var source = cache.length ? Promise.resolve(cache) : TMT.api('GET', '/api/activities?all=1&userId=' + TMT.getProfile().id).catch(function () { return []; });
    return source.then(function (acts) {
      acts = (acts || []).filter(function (a) { return a && a.id != null; });
      return Promise.all(acts.map(function (a) {
        return TMT.api('GET', '/api/activities/' + a.id + '/offer1').then(function (r) { return { id: a.id, name: a.name, essor: !!(r && r.essor) }; }).catch(function () { return { id: a.id, name: a.name, essor: false, err: true }; });
      }));
    }).then(function (l) {
      var list = l.filter(function (x) { return x.essor && (!TMT.portee || TMT.portee.canManage(x.id)); }); // génération de tâches : responsables seulement dans une activité partagée
      state.essor = { at: Date.now(), list: list, others: l.filter(function (x) { return !x.essor && !x.err; }), failed: l.some(function (x) { return x.err; }) };
      if (!list.length && state.essor.failed) state.essor.at = 0; // vérification incomplète : on réessaiera
      return list;
    });
  }
  // Message d'explication AU-DESSUS de la barre, centré (jamais plus d'une ligne sous la barre).
  function showAbove(text, linkLabel, onLink) {
    clearTimeout(state.toastT); ui.toast.textContent = text + ' ';
    if (linkLabel) { var lk = el('button', 'tasksMsgLink', linkLabel); lk.type = 'button'; lk.addEventListener('click', onLink); ui.toast.appendChild(lk); }
    ui.toast.classList.remove('hidden');
    state.toastT = setTimeout(function () { ui.toast.classList.add('hidden'); }, 12000);
  }
  function startExpansion(kind, label) {
    state.busy = true; ui.send.disabled = true; say(tr('Je regarde où Expansion est actif…'));
    essorActivities().then(function (list) {
      say('');
      if (!list.length) {
        setExpMode(false); ui.exHint.classList.add('hidden');
        if (state.essor && state.essor.failed) { showAbove(tr('Impossible de vérifier Expansion pour le moment. Réessayez dans un instant.')); return null; }
        if (window.TMT_NATIVE_SHELL) { showAbove(tr('Expansion n’est actif sur aucune de vos activités : cette demande ne marche que sur celles qui l’ont.')); return null; } // coques iOS/Android : information seule, aucun lien d'achat
        showAbove(tr('Expansion n’est actif sur aucune de vos activités : cette demande ne marche que sur celles qui l’ont.'), tr('Découvrir Expansion'), function () {
          TMT.api('GET', '/api/offer/available').then(function (r) { if (r && r.available && TMT.openOffer1CheckoutModal) TMT.openOffer1CheckoutModal(); else showAbove(tr('Expansion — à venir. Elle n’est pas encore disponible.')); })
            .catch(function () { showAbove(tr('Expansion — à venir. Elle n’est pas encore disponible.')); });
        });
        return null;
      }
      if (kind === 'tasks') return expSuggest(list, label);
      state.exp = { kind: kind, label: label, acts: list, actId: list.length === 1 ? list[0].id : null, tasks: null, checked: [], loading: false };
      closeChooser(); paintExpansion();
      if (state.exp.actId) return runExpansion();
      say(tr('Choisissez l’activité, puis touchez ↑ (ou ✕ pour fermer).'));
      return null;
    }).catch(function (e) { say((e && e.message) || tr('Erreur.')); })
      .then(function () { state.busy = false; ui.send.disabled = false; });
  }
  // Étape 1 : Noèsis suggère le pôle et le secteur (parmi les activités avec Expansion), je valide ou je change (↑ ou ✕).
  function expSuggest(list, label) {
    var ids = {}; list.forEach(function (a) { ids[a.id] = true; });
    return TMT.api('POST', '/api/goals/capture/propose', { label: label, skipAi: TMT.aiMode === 'absence' }).then(function (r) {
      var opts = ((r && r.options) || []).filter(function (o) { return ids[o.activityId]; });
      var prop = r && r.proposal && ids[r.proposal.activityId] ? r.proposal : null;
      if (!opts.length) { setExpMode(false); showAbove(tr('Ces activités n’ont pas encore de pôle ni de secteur où ranger des tâches.')); return null; }
      state.options = opts; state.proposal = prop; state.choice = null; state.proposedFor = label;
      state.poleId = list.length === 1 ? list[0].id : null; state.date = null; state.who = null; state.exp = null; state.expStep = 1;
      state.expLabel = label; state.gen = null; closeChooser(); paintProposal(); ui.proposal.classList.remove('hidden');
      say(''); genEnsure();
      return null;
    });
  }
  // Règle (30 oct. 2026, Émilien) : au plus 5 tâches générées à la fois, sauf si la demande précise le nombre.
  var MAX_GENERATED = 5;
  function explicitCount(label) { return /\b(\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|quinze|vingt)\s+(?:nouvelles?\s+|petites?\s+)?taches?\b/.test(fold(label)); }
  function genInstruction(label) { return (label + '\nNombre de tâches : si la demande précise un nombre de tâches, génère exactement ce nombre ; sinon génère au maximum ' + MAX_GENERATED + ' tâches.').slice(0, 1500); }
  function genKey() { var t = target(); return t ? t.activityId : (state.poleId || null); }
  // Génère les tâches de l'activité choisie (une fois par activité) ; la page 2 les montre, à droite.
  function genEnsure() {
    var actId = genKey(); if (!actId) { paintGenPage(); return; }
    var g = state.gen; if (g && g.actId === actId && (g.loading || g.tasks)) { paintGenPage(); return; }
    var mine = state.gen = { actId: actId, tasks: null, checked: [], loading: true };
    paintGenPage();
    TMT.api('POST', '/api/activities/' + actId + '/document-tasks/propose', { instruction: genInstruction(state.expLabel || '') }).then(function (r) {
      var list = (r && r.tasks) || [];
      if (!explicitCount(state.expLabel || '')) list = list.slice(0, MAX_GENERATED);
      mine.tasks = list; mine.checked = list.map(function () { return true; });
    }).catch(function (err) {
      var m = (err && err.message) || tr('Erreur.');
      mine.tasks = []; mine.error = m;
      if (/Module désactivé/i.test(m)) { showAbove(tr('Expansion utilise l’Assistant IA, désactivé dans Réglages > Modules.'), tr('Activer l’Assistant IA'), function () { TMT.api('PUT', '/api/profile/' + TMT.getProfile().id + '/modules', { modules: { ai: true } }).then(function () { document.dispatchEvent(new Event('visibilitychange')); state.gen = null; genEnsure(); }).catch(function (er) { showAbove((er && er.message) || tr('Erreur.')); }); }); }
      else showAbove(m);
    }).then(function () { mine.loading = false; if (state.gen === mine) paintGenPage(); });
  }
  function paintGenPage() {
    var g = state.gen, t = target();
    ui.tasksBox.textContent = '';
    if (!g) ui.tasksBox.appendChild(el('p', 'tasksProposeHint', tr('Choisissez d’abord l’activité.')));
    else {
      if (!g.loading && g.tasks && !g.tasks.length) ui.tasksBox.appendChild(el('p', 'tasksProposeHint', g.error ? g.error : tr('Aucune tâche proposée. Précisez votre demande.')));
      (g.tasks || []).forEach(function (task, i) {
        var lab = el('label', 'tasksExpRow'), cb = el('input'); cb.type = 'checkbox'; cb.checked = g.checked[i] !== false;
        cb.addEventListener('change', function () { g.checked[i] = cb.checked; });
        var txt = el('span', 'tasksExpText'); txt.appendChild(el('b', null, task.title));
        var meta = [task.day ? dateText(task.day) : '', task.minutes ? minutesLabel(task.minutes) : ''].filter(Boolean).join(' · ');
        if (meta) txt.appendChild(el('small', null, meta));
        lab.appendChild(cb); lab.appendChild(txt); ui.tasksBox.appendChild(lab);
      });
    }
    dock.classList.toggle('expSave', state.expPage === 2 && !!(g && g.tasks && g.tasks.length) && !g.loading); // page des tâches : la zone d'écriture devient « Enregistrer »
  }
  function expNext() {
    if (!genKey()) { say(tr('Choisissez d’abord l’activité.')); toggleChooser('activity'); return; }
    genEnsure(); goPage(2); paintGenPage(); say('');
  }
  function expSave() {
    var g = state.gen, t = target();
    if (!g || g.loading || !g.tasks) return;
    if (!t) { say(tr('Choisissez le pôle et le secteur d’abord.')); goPage(1); return; }
    if (g.actId !== t.activityId) { genEnsure(); say(tr('Le rangement a changé : Noèsis prépare de nouvelles tâches.')); return; }
    var picked = g.tasks.filter(function (x, i) { return g.checked[i] !== false; });
    if (!picked.length) { reset(); return; }
    ui.save.disabled = true;
    TMT.api('POST', '/api/activities/' + t.activityId + '/document-tasks/apply', { tasks: picked.map(function (x) { return { title: x.title, key: t.categoryKey, day: x.day, week: x.week, minutes: x.minutes, minMinutes: x.minMinutes, maxMinutes: x.maxMinutes }; }), refused: g.tasks.filter(function (x, i) { return g.checked[i] === false; }).map(function (x) { return x.title; }) }).then(function (r) {
      var n = (r && r.addedCount) || 0; reset(); refresh(); calReload();
      showToast(n + ' ' + tr(n > 1 ? 'tâches enregistrées' : 'tâche enregistrée'));
    }).catch(function (err) { say((err && err.message) || tr('Erreur.')); }).then(function () { ui.save.disabled = false; });
  }
  function expActName() { var e = state.exp, a = e && e.acts.filter(function (x) { return x.id === e.actId; })[0]; return a ? a.name : ''; }
  // Pages du panneau Expansion : on les parcourt en balayant DANS le panneau seulement (gauche : les tâches arrivent à droite ; droite : retour aux choix).
  function goPage(n, instant) {
    var A = ui.track.children[0], B = ui.track.children[1];
    state.expPage = n;
    (n === 2 ? B : A).classList.remove('off');
    ui.track.style.transition = instant ? 'none' : '';
    ui.track.style.transform = n === 2 ? 'translateX(-50%)' : 'translateX(0)';
    clearTimeout(state.pgT);
    if (instant) (n === 2 ? A : B).classList.add('off'); else state.pgT = setTimeout(function () { (n === 2 ? A : B).classList.add('off'); }, 280);
    dock.classList.toggle('expSave', n === 2 && !!(state.gen && state.gen.tasks && state.gen.tasks.length) && !state.gen.loading); // page des tâches : la zone d'écriture devient « Enregistrer »
  }
  // Balayage DANS le panneau : au doigt (touchstart/touchend, fiable sur iPhone) et à la souris (pointeur) ; il ne fait pas défiler la page derrière.
  function bindSwipe(node) {
    var x0 = 0, y0 = 0, on = false;
    function done(dx, dy) {
      if (Math.abs(dx) < 40 || Math.abs(dy) > Math.abs(dx) * 0.8 || !state.expStep) return;
      if (dx < 0) expNext(); else goPage(1); // gauche : les tâches arrivent à droite ; droite : retour aux choix
    }
    node.addEventListener('touchstart', function (e) { e.stopPropagation(); var t = e.changedTouches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
    node.addEventListener('touchmove', function (e) { e.stopPropagation(); }, { passive: true });
    node.addEventListener('touchend', function (e) { var t = e.changedTouches[0]; done(t.clientX - x0, t.clientY - y0); }, { passive: true });
    node.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'mouse') return; x0 = e.clientX; y0 = e.clientY; on = true; });
    node.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse' || !on) return; on = false; done(e.clientX - x0, e.clientY - y0); });
    node.addEventListener('pointercancel', function () { on = false; });
  }
  function paintTasksPage(e) {
    ui.proposal.classList.remove('hidden'); ui.close.classList.remove('hidden');
    ui.kicker.textContent = tr('Expansion') + ' · ' + tr('Nouvelles tâches');
    ui.pages.classList.add('locked'); // les choix de la page 1 sont figés une fois validés
    ui.tasksBox.textContent = '';
    if (e.tasks && !e.tasks.length) ui.tasksBox.appendChild(el('p', 'tasksProposeHint', tr('Aucune tâche proposée. Précisez votre demande.')));
    (e.tasks || []).forEach(function (t, i) {
      var lab = el('label', 'tasksExpRow'), cb = el('input'); cb.type = 'checkbox'; cb.checked = e.checked[i] !== false;
      cb.addEventListener('change', function () { e.checked[i] = cb.checked; });
      var txt = el('span', 'tasksExpText'); txt.appendChild(el('b', null, t.title));
      var meta = [t.day ? dateText(t.day) : '', t.minutes ? minutesLabel(t.minutes) : ''].filter(Boolean).join(' · ');
      if (meta) txt.appendChild(el('small', null, meta));
      lab.appendChild(cb); lab.appendChild(txt); ui.tasksBox.appendChild(lab);
    });
    ui.hint.classList.add('hidden');
    goPage(2);
    say(e.loading ? '' : e.tasks && e.tasks.length ? tr('Touchez Enregistrer pour les ajouter, ou balayez pour revenir aux choix.') : tr('Balaie vers la droite pour changer le rangement.'));
  }
  function paintExpansion() {
    var e = state.exp; if (!e) return;
    if (e.kind === 'tasks') { paintTasksPage(e); return; }
    ui.proposal.classList.remove('hidden'); ui.close.classList.remove('hidden'); ui.hint.classList.remove('hidden');
    ui.kicker.textContent = tr('Expansion') + (e.kind === 'tasks' ? ' · ' + tr('Nouvelles tâches') : e.kind === 'goals' ? ' · ' + tr('Objectifs') : ' · Drive');
    ui.fields.textContent = '';
    var wrap = el('div', 'tasksFieldWrap' + (state.open === 'exp' ? ' open' : '')), row = el('div', 'tasksField');
    row.appendChild(el('span', 'tasksFieldLabel', tr('Activité')));
    var b = el('button', 'tasksFieldValue'); b.type = 'button'; b.disabled = e.acts.length < 2 || e.loading;
    b.appendChild(el('span', 'tasksFieldText', expActName() || tr('Choisir')));
    if (!b.disabled) b.addEventListener('click', function () { state.open = state.open === 'exp' ? '' : 'exp'; paintExpansion(); });
    row.appendChild(b); wrap.appendChild(row);
    if (state.open === 'exp' && !b.disabled) {
      var box = el('div', 'tasksChooser');
      e.acts.forEach(function (a) { choice(box, a.name, function () { e.actId = a.id; e.tasks = null; }, { dot: true, a: a.id }); });
      ((state.essor && state.essor.others) || []).forEach(function (a) {
        var off = el('div', 'tasksChoice off'); off.appendChild(el('span', null, a.name)); off.appendChild(el('small', null, tr('Sans Expansion'))); box.appendChild(off);
      });
      wrap.appendChild(box);
    }
    ui.fields.appendChild(wrap);
    if (e.tasks) {
      if (!e.tasks.length) ui.fields.appendChild(el('p', 'tasksProposeHint', tr('Aucune tâche proposée. Précisez votre demande.')));
      e.tasks.forEach(function (t, i) {
        var lab = el('label', 'tasksExpRow'), cb = el('input'); cb.type = 'checkbox'; cb.checked = e.checked[i] !== false;
        cb.addEventListener('change', function () { e.checked[i] = cb.checked; });
        var txt = el('span', 'tasksExpText'); txt.appendChild(el('b', null, t.title));
        var meta = [t.categoryLabel, t.day ? dateText(t.day) : '', t.minutes ? minutesLabel(t.minutes) : ''].filter(Boolean).join(' · ');
        if (meta) txt.appendChild(el('small', null, meta));
        lab.appendChild(cb); lab.appendChild(txt); ui.fields.appendChild(lab);
      });
    }
    ui.hint.classList.add('hidden'); // un seul message, centré sous la barre
    dock.classList.toggle('expSave', !!(e.tasks && e.tasks.length) && !e.loading);
    say(e.loading ? '' : e.tasks && e.tasks.length ? tr('Touchez ✕ ou ↑ pour valider.') : tr('Touchez ↑ pour envoyer, ou ✕ pour fermer.'));
  }
  function runExpansion() {
    var e = state.exp; if (!e) return Promise.resolve();
    if (!e.actId) { say(tr('Choisissez l’activité d’abord.')); state.open = 'exp'; paintExpansion(); return Promise.resolve(); }
    if (e.loading) return Promise.resolve();
    say('');
    if (e.kind !== 'tasks') { var id = e.actId; reset(); if (TMT.openDocTasksForActivity) TMT.openDocTasksForActivity(id); return Promise.resolve(); }
    if (!e.tasks) {
      e.loading = true; paintExpansion();
      return TMT.api('POST', '/api/activities/' + e.actId + '/document-tasks/propose', { instruction: e.label.slice(0, 1500) }).then(function (r) {
        e.tasks = (r && r.tasks) || []; e.checked = e.tasks.map(function () { return true; });
      }).catch(function (err) {
        var m = (err && err.message) || tr('Erreur.');
        if (/Module désactivé/i.test(m)) { showAbove(tr('Expansion utilise l’Assistant IA, désactivé dans Réglages > Modules.'), tr('Activer l’Assistant IA'), function () { TMT.api('PUT', '/api/profile/' + TMT.getProfile().id + '/modules', { modules: { ai: true } }).then(function () { document.dispatchEvent(new Event('visibilitychange')); e.tasks = null; runExpansion(); }).catch(function (er) { showAbove((er && er.message) || tr('Erreur.')); }); }); }
        else showAbove(m);
      }).then(function () { e.loading = false; if (state.exp === e) paintExpansion(); });
    }
    var picked = e.tasks.filter(function (t, i) { return e.checked[i] !== false; });
    if (!picked.length) { reset(); return Promise.resolve(); }
    e.loading = true; paintExpansion();
    return TMT.api('POST', '/api/activities/' + e.actId + '/document-tasks/apply', { tasks: picked.map(function (t) { return { title: t.title, key: e.categoryKey || t.key, day: t.day, week: t.week, minutes: t.minutes, minMinutes: t.minMinutes, maxMinutes: t.maxMinutes }; }) }).then(function (r) {
      var n = (r && r.addedCount) || 0; reset(); refresh(); calReload();
      showToast(n + ' ' + tr(n > 1 ? 'tâches enregistrées' : 'tâche enregistrée'));
    }).catch(function (err) { e.loading = false; say((err && err.message) || tr('Erreur.')); paintExpansion(); });
  }

  function onType() {
    ui.msg.textContent = '';
    var text = ui.text.value.trim();
    clearTimeout(state.debounce);
    clearTimeout(state.flash);
    if (state.exp || state.expStep) { state.exp = null; state.gen = null; state.expStep = 0; ui.pages.classList.remove('locked'); goPage(1, true); setExpMode(false); ui.proposal.classList.add('hidden'); }
    if (state.review) { state.review = false; ui.proposal.classList.add('hidden'); closeChooser(); } // le texte a changé : on recommence la revue au prochain ↑
    clearTimeout(state.hintT); state.hintT = setTimeout(updateExHint, 250);
    if (text.length < 3) { state.proposal = null; state.choice = null; state.proposedFor = ''; ui.proposal.classList.add('hidden'); return; }
    state.debounce = setTimeout(function () { propose(text); }, PROPOSE_MS);
  }
  function propose(text) {
    if (state.proposedFor === text) return Promise.resolve();
    var seq = ++state.seq;
    return TMT.api('POST', '/api/goals/capture/propose', { label: text, skipAi: TMT.aiMode === 'absence' }).then(function (r) {
      if (seq !== state.seq) return;
      state.proposedFor = text; state.proposal = r.proposal || null; state.options = r.options || [];
      if (!state.proposal && !state.choice && state.options.length) state.choice = defaultChoice(state.options, state.poleId); // jamais à choisir d'abord pour valider
      if (state.date == null || state.dateAuto) { state.date = r.date || null; state.dateAuto = !!r.date; } // jour écrit dans le titre (règles locales du serveur) ; un jour choisi à la main prime
      if (state.choice && !state.options.some(function (o) { return o.activityId === state.choice.activityId && o.categoryKey === state.choice.categoryKey; })) state.choice = null; // un choix de l'utilisateur prime sur la proposition
      paintProposal();
    }).catch(function () { /* pas de proposition : « Changer » reste possible */ });
  }

  // Pièces jointes (mêmes contraintes que la zone de la page 1) : un document concerne UNE activité (celle du rangement choisi).
  function onPick() {
    var picked = Array.prototype.slice.call(ui.file.files || []); ui.file.value = '';
    picked.forEach(function (f) {
      if (state.files.length >= MAX_FILES) { ui.msg.textContent = tr('3 fichiers maximum.'); return; }
      var isImg = /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name || '');
      if (isImg) { // photo : réduite ici (une photo d'iPhone pèse plusieurs Mo), jamais envoyée telle quelle
        if (f.size > 30 * 1024 * 1024) { ui.msg.textContent = tr('Photo trop lourde (30 Mo max).'); return; }
        shrinkPhoto(f).then(function (o) { state.files.push(o); paintChips(); }).catch(function (e) { ui.msg.textContent = (e && e.message) || tr('Photo illisible : essaie en JPEG.'); });
        return;
      }
      if (f.size > MAX_BYTES) { ui.msg.textContent = tr('Fichier trop lourd (5 Mo max).'); return; }
      var r = new FileReader();
      r.onload = function () { state.files.push({ fileName: f.name, mimeType: f.type, dataUrl: r.result }); paintChips(); };
      r.readAsDataURL(f);
    });
  }
  // Photo réduite pour l'IA : côté 1600 px puis plus petit tant qu'elle dépasse ~380 Ko (plafond serveur 400 Ko) ; un manuscrit reste lisible.
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var side = 1600, q = 0.78, out = null;
        for (var i = 0; i < 8; i++) {
          var k = Math.min(1, side / Math.max(img.width, img.height)), cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          out = cv.toDataURL('image/jpeg', q);
          if (out.length * 0.75 <= 380 * 1024) break;
          if (q > 0.5) q -= 0.1; else side = Math.round(side * 0.8);
        }
        if (!out || out.length * 0.75 > 395 * 1024) { reject(new Error(tr('Photo trop lourde pour l’IA : prends-la de moins près.'))); return; }
        resolve({ fileName: (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', mimeType: 'image/jpeg', dataUrl: out });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error(tr('Photo illisible (format non pris en charge) : réessaie en JPEG ou PNG.'))); };
      img.src = url;
    });
  }
  function paintChips() {
    ui.chips.textContent = '';
    state.files.forEach(function (f, i) {
      var c = el('span', 'docTasksChip'); c.appendChild(document.createTextNode(f.fileName + ' '));
      var x = TMT.ui.removeBtn(null, tr('Retirer'));
      x.addEventListener('click', function () { state.files.splice(i, 1); paintChips(); });
      c.appendChild(x); ui.chips.appendChild(c);
    });
  }

  // Force le redessin complet de la zone d'écriture (Safari iOS : verre flou + transform laissaient l'invite coupée).
  function repaintText() {
    var ph = ui.text.placeholder; ui.text.placeholder = ''; void ui.text.offsetWidth; ui.text.placeholder = ph;
    var c = ui.text.closest('.tasksComposer');
    window.requestAnimationFrame(function () { if (!c) return; c.style.display = 'none'; void c.offsetHeight; c.style.display = ''; });
  }
  function reset() {
    clearTimeout(state.flash); state.exp = null; state.gen = null; state.expStep = 0; state.review = false; ui.pages.classList.remove('locked'); goPage(1, true); dock.classList.remove('expSave'); setExpMode(false); ui.exHint.classList.add('hidden'); ui.exHint.textContent = EXHINT_DEF; ui.text.value = ''; state.proposal = null; state.choice = null; state.proposedFor = ''; state.files = []; state.options = [];
    state.date = null; state.dateAuto = false; state.who = null; state.poleId = null; state.nature = null; state.advOpen = false; state.natureOpen = false; closeChooser();
    ui.proposal.classList.add('hidden'); paintChips(); ui.msg.textContent = '';
    repaintText(); // iPhone : le texte d'invite (placeholder) ne se redessinait qu'en partie (« Ajou ») après l'envoi
  }
  function flashAdded(snap) {
    state.proposal = snap.t; state.choice = null; state.date = snap.date; state.who = snap.who; state.options = [snap.t]; state.poleId = snap.t.activityId;
    paintProposal(true);
    state.flash = setTimeout(function () { state.proposal = null; state.date = null; state.who = null; state.options = []; state.poleId = null; ui.proposal.classList.add('hidden'); }, 5000);
  }
  function showToast(text) {
    clearTimeout(state.toastT); ui.toast.textContent = text; ui.toast.classList.remove('hidden');
    state.toastT = setTimeout(function () { ui.toast.classList.add('hidden'); }, 2500);
  }
  // Sans réseau : la tâche entre dans la file d'attente hors ligne existante (rangée par l'IA au retour du réseau, jamais de doublon), dans l'activité choisie, sinon celle du filtre, sinon la première où l'on peut écrire.
  function offlineActivity() {
    var t = target(); if (t) return t.activityId;
    if (filt.act != null) return filt.act;
    var l = ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a.canManage !== false; });
    return l.length ? l[0].id : null;
  }
  function queueOffline(label, actId, extra) {
    if (!TMT.offlineTask || actId == null) return Promise.reject(new Error(tr('Hors ligne — connectez-vous à internet pour continuer.')));
    return TMT.offlineTask.add(actId, label, extra); // date et exécutant gardés dans la file, rejoués au retour du réseau
  }
  function fastCommit(c) {
    var t = c.t;
    reset(); setComposer(false); showToast(tr('Tâche enregistrée')); // 07 : après l'envoi la barre se referme proprement (clavier compris)
    function fail(msg) { ui.toast.classList.add('hidden'); ui.text.value = c.label; ui.msg.textContent = msg || tr('non ajoutée'); }
    TMT.captureTaskFlow(c.label, [t.activityId], t.categoryKey, { inline: true }).then(function (flow) {
      var ok = flow && (flow.results || []).filter(function (x) { return x.ok; })[0];
      if (!ok) { var bad = flow && (flow.results || [])[0]; fail(bad && bad.error ? tr(bad.error) : ''); return null; }
      state.added.unshift({ id: ok.id, label: c.label, activityName: t.activityName, sector: t.categoryLabel.split(' → ').pop(), activityColor: null, done: false, minutes: null, justAdded: true, addedAt: Date.now() });
      var extra = { userId: TMT.getProfile().id, dueDate: c.date };
      if (c.nature) extra.nature = c.nature; // choisie dans « Avancé » ; vide = l'IA décide en silence
      if (c.who) { extra.plannedUserId = c.who.id; extra.notifyAssignee = true; }
      return TMT.api('PUT', '/api/sub-project-items/' + ok.id, extra).catch(function () { ui.msg.textContent = tr('Date ou exécutant non enregistré.'); }).then(function () { refresh(); calReload(); });
    }).catch(function (err) {
      if (err && err.offline) { queueOffline(c.label, t.activityId, { dueDate: c.date, plannedUserId: c.who && c.who.id }).catch(function (e2) { fail(e2 && e2.message); }); return; } // coupure découverte à l'envoi : même file
      fail(err && err.message);
    });
  }
  function send() {
    if (state.busy) return;
    if (state.date && state.date < localIso()) { ui.msg.textContent = tr('Pas de date dans le passé.'); return; } // même message qu'à la modification (20 nov. 2026)
    if (dayIso() < localIso()) { ui.msg.textContent = tr('Pas d’ajout dans un jour passé.'); return; } // jour passé : lecture seule
    var label = ui.text.value.trim();
    if (!label) { ui.msg.textContent = tr('Écrivez une tâche avant d’ajouter.'); return; }
    if (state.expStep === 1) { expNext(); return; }
    if (state.exp) { runExpansion(); return; }
    // Détection d'un événement (9 déc. 2026, Gaspard) : le texte ressemble à un rendez-vous (mot d'événement ou plage d'heures) -> popup « Nouvel événement » prérempli, à confirmer ; sinon, tâche comme avant.
    var evGuess = !state.review && !state.files.length && TMT.detectEvent ? TMT.detectEvent(label, state.date || dayIso(), localIso()) : null;
    if (evGuess) { TMT.openEventForm(evGuess.day, evGuess, function () { reset(); showToast(tr('Événement créé')); }); return; }
    if (navigator.onLine === false && !state.files.length) { // hors ligne connu d'avance : directement dans la file, sans proposition ni attente
      queueOffline(label, offlineActivity(), { dueDate: state.date || dayIso(), plannedUserId: state.who && state.who.id }).then(function () { reset(); showToast(tr('Tâche enregistrée')); }).catch(function (e) { ui.msg.textContent = (e && e.message) || tr('Erreur.'); });
      return;
    }
    state.busy = true; ui.send.disabled = true; ui.msg.textContent = '';
    var shown = state.review; // le panneau de revue était déjà affiché AVANT cet appui : ↑ (ou ✕) valide
    var go = shown ? Promise.resolve() : propose(label); // rien d'affiché encore : on demande d'abord la proposition
    go.then(function () {
      var t = target();
      // IA partielle ou absente : une proposition qui vient d'arriver s'AFFICHE pour que tu la revoies, elle n'est jamais appliquée dans la foulée (30 oct. 2026, Émilien).
      if (!shown) {
        state.review = true; paintProposal(); ui.proposal.classList.remove('hidden');
        ui.msg.textContent = t ? tr('Vérifiez le rangement, puis touchez ↑.') : tr('Choisissez où ranger la tâche.');
        if (!t && state.options.length) toggleChooser(state.poleId ? 'pole' : 'activity');
        return null;
      }
      if (!t) { state.review = true; paintProposal(); ui.proposal.classList.remove('hidden'); ui.msg.textContent = tr('Choisissez où ranger la tâche.'); if (state.options.length) toggleChooser(state.poleId ? 'pole' : 'activity'); return null; }
      if (state.files.length) {
        var files = state.files.slice();
        return essorActivities().then(function (list) {
          if (!list.some(function (x) { return String(x.id) === String(t.activityId); })) { // pas d'Expansion sur cette activité : on le dit, rien ne part, les fichiers restent joints
            ui.msg.textContent = tr('Lire une photo ou un document demande Expansion sur cette activité.'); return null;
          }
          if (!TMT.docTasksPrefill) { ui.msg.textContent = tr('Lecture de document indisponible pour le moment.'); return null; }
          TMT.docTasksPrefill(t.activityId, label, files, function (why) { ui.msg.textContent = why; });
          return null;
        });
      }
      // Proposition déjà affichée : validation INSTANTANÉE (↑ ou ✕). Le panneau se ferme tout de suite, « Tâche enregistrée » s'affiche en haut de la barre, l'enregistrement se termine en arrière-plan.
      if (shown) { fastCommit({ t: t, label: label, date: state.date || dayIso(), who: state.who, nature: natureValue() }); return null; }
      return TMT.captureTaskFlow(label, [t.activityId], t.categoryKey, { inline: true }).then(function (flow) {
        if (!flow) return null;
        var ok = (flow.results || []).filter(function (x) { return x.ok; })[0];
        if (!ok) { var bad = (flow.results || [])[0]; ui.msg.textContent = bad && bad.error ? tr(bad.error) : tr('non ajoutée'); return null; }
        var r = ok;
          // Montrée tout de suite dans la liste, même si Noèsis l'a placée un autre jour (« demain »…), tant que la vue reste ouverte.
          state.added.unshift({ id: r.id, label: label, activityName: t.activityName, sector: t.categoryLabel.split(' → ').pop(), activityColor: null, done: false, minutes: null, justAdded: true, addedAt: Date.now() });
          var snap = { t: t, date: state.date || dayIso(), who: state.who }, extra = { userId: TMT.getProfile().id, dueDate: snap.date }; if (natureValue()) extra.nature = natureValue();
          if (snap.who) { extra.plannedUserId = snap.who.id; extra.notifyAssignee = true; }
          var after = Object.keys(extra).length > 1 ? TMT.api('PUT', '/api/sub-project-items/' + r.id, extra).catch(function () { ui.msg.textContent = tr('Date ou exécutant non enregistré.'); }) : Promise.resolve();
          return after.then(function () {
            reset(); setComposer(false); refresh(); calReload(); showToast(tr('Tâche enregistrée'));
          });
      });
    }).catch(function (err) { ui.msg.textContent = (err && err.message) || tr('Erreur.'); })
      .then(function () { state.busy = false; ui.send.disabled = false; });
  }

  var lastData = null;
  function render(d) {
    lastData = d;
    if (filterBox && !TMT.ui.menuOpenIn(filterBox)) paintFilter();
    d = Object.assign({}, d, { tasks: (d.tasks || []).filter(filtMatch) });
    var kind = dayKind(), d0 = d;
    root.classList.toggle('dayPast', kind === 'past'); root.classList.toggle('dayFuture', kind === 'future');
    if (kind === 'past') d = Object.assign({}, d, { tasks: (d.tasks || []).filter(function (t) { return t.done; }), todoCount: 0 }); // jour passé : ce qui a été fait, rien d'autre
    var nDone = d.tasks.filter(function (t) { return t.done; }).length, nTodo = d.tasks.filter(function (t) { return !t.done && !t.upcoming && !(t.plannedUserId && t.plannedUserId !== TMT.getProfile().id) && (viewDay !== 'all' || t.dueNow !== false); }).length; // vue « toutes » : le compteur reste celui d'AUJOURD'HUI (à faire aujourd'hui, en retard ou sans date), identique à la vue du jour
    var planned = d0.plannedCount != null ? d0.plannedCount : (d0.tasks || []).filter(function (t) { return !t.done || t.dueDate === dayIso(); }).length; // jour passé : prévues ce jour-là (faites ou non)
    counter.textContent = kind === 'past' ? (nDone + planned ? nDone + ' / ' + planned : '') : (nDone + nTodo ? nDone + ' / ' + (nDone + nTodo) : ''); // rien d'affiché quand il n'y a aucune tâche // faites / total (faites + à faire) de ce qui est affiché : une tâche cochée quitte la liste mais reste comptée, +1 aux faites
    if (dayPopCount) dayPopCount.textContent = counter.textContent; // le compteur vit dans l'en-tête du pop-up du jour
    listBox.textContent = '';
    var have = {}; d.tasks.forEach(function (t) { have[t.id] = true; });
    d.tasks = state.added.filter(function (a) { return !have[a.id]; }).concat(d.tasks);
    var inDay = viewDay !== 'all'; // jour touché : la liste montre aussi les tâches FAITES du jour (le compteur « faites / total » les compte) ; vue « toutes » : les faites sont dans Archive
    if (ui.archSec) { var showArc = kind !== 'past' && nDone > 0; ui.archSec.classList.toggle('hidden', !showArc); if (showArc) ui.archTitle.textContent = tr('Faites aujourd’hui') + ' · ' + nDone; else { var ap0 = document.getElementById('goalsTodayArchivePanel'); if (ap0) ap0.classList.add('hidden'); } } // l'archive n'existe que s'il y a une tâche cochée
    if (!d.tasks.some(function (t) { return inDay || !t.done; })) { var em = el('div', 'tasksPopEmpty'); em.appendChild(svg('M19.91 10.88A8.5 8.5 0 1 1 16.34 6.69M7.5 12.8l3.5 3.4 9.6-9.9', 2)); em.appendChild(el('b', null, tr(kind === 'past' ? 'Aucune tâche ce jour-là' : 'Journée libre'))); if (kind !== 'past') em.appendChild(el('small', null, tr('Écrivez votre tâche en bas'))); listBox.appendChild(em); } // journée vide : icône, une ligne, une invitation
    function addRow(t, parent) {
      var row = el('div', 'tasksPopRow' + (t.done ? ' done' : ''));
      var cb = el('button', 'tasksPopCheck'); cb.type = 'button';
      cb.setAttribute('aria-label', tr(t.done ? 'Remettre à faire' : 'Marquer comme faite')); cb.setAttribute('aria-pressed', t.done ? 'true' : 'false');
      if (t.done) cb.appendChild(svg('M6.5 12.5l3.5 3.5 7.5-8', 2));
      cb.addEventListener('click', function () {
        if (cb.disabled) return;
        cb.disabled = true;
        // Effet immédiat : le cercle se remplit d'une coche, le texte est barré et grisé ; la tâche descend ensuite dans « Faites aujourd'hui » (et remonte si on la décoche).
        var nowDone = !t.done;
        row.classList.toggle('done', nowDone);
        cb.textContent = ''; if (nowDone) cb.appendChild(svg('M6.5 12.5l3.5 3.5 7.5-8', 2));
        cb.setAttribute('aria-pressed', nowDone ? 'true' : 'false');
        TMT.api('PUT', '/api/sub-project-items/' + t.id, { userId: TMT.getProfile().id, done: nowDone })
          .catch(function (err) { ui.msg.textContent = (err && err.message) || tr('Impossible de modifier cette tâche.'); return null; })
          .then(function (res) {
            if (res && res.objectifQuestion) TMT.ui.objectifQuestion(res);
            // Une seconde pour voir la coche et le texte barré, puis la ligne s'efface (fondu + repli) avant de passer dans l'autre section.
            leaving++;
            setTimeout(function () {
              row.style.maxHeight = row.offsetHeight + 'px';
              void row.offsetHeight;
              row.classList.add('leaving'); row.style.maxHeight = '0px';
              setTimeout(function () { leaving = Math.max(0, leaving - 1); refresh(); calReload(); }, 360);
            }, 1000);
          });
      });
      var txt = el('div', 'tasksPopText');
      txt.appendChild(el('b', null, t.label));
      var meta = el('small');
      var et = TMT.ui.etiquette({ activityName: t.activityName, activityColor: t.activityColor, poleLabel: t.poleName, secteurLabel: t.sector, poleIndex: t.poleIndex }); // étiquette partagée : nom du niveau le plus bas, couleur du pôle
      var dot = el('span', 'tasksPopDot'); if (et.color) dot.style.background = et.color;
      meta.appendChild(dot);
      meta.appendChild(document.createTextNode([et.name, t.done ? tr('terminé') : (t.justAdded ? tr('ajoutée à l’instant') : '')].filter(Boolean).join(' · ')));
      txt.appendChild(meta);
      row.appendChild(cb); row.appendChild(txt);
      var tag = TMT.taskTag && TMT.taskTag(t); if (tag) row.appendChild(tag);
      // Même icône et même panneau de modification que l'onglet Tâches de la page 2 (TMT.openGoalsTaskEditPanel) ; après enregistrement, la liste se recharge.
      if (TMT.openGoalsTaskEditPanel && !t.justAdded && t.canEdit !== false) { // simple membre d'une activité partagée : il coche seulement
        var edit = el('button', 'cmpEdit goalsTaskEditBtn'); edit.type = 'button'; edit.innerHTML = TMT.goalsTaskEditIcon ? TMT.goalsTaskEditIcon() : '';
        edit.title = tr('Modifier cette tâche'); edit.setAttribute('aria-label', tr('Modifier cette tâche'));
        edit.addEventListener('click', function (e) {
          e.stopPropagation();
          var existing = row.querySelector('.goalsTaskEditPanel');
          if (existing) { existing.remove(); row.classList.remove('goalsTaskEditing'); edit.style.display = ''; return; }
          edit.style.display = 'none';
          TMT.openGoalsTaskEditPanel(row, { id: t.id, label: t.label, dueDate: t.dueDate, activityId: t.activityId, shared: t.shared, plannedUserId: t.plannedUserId }, function () { var p = row.querySelector('.goalsTaskEditPanel'); if (p) p.remove(); refresh(); });
        });
        row.appendChild(edit);
      }
      parent.appendChild(row);
    }
    rowBuilder = addRow; // la même ligne sert à « Archive » (tâches faites : rond coché, titre barré, « terminé », icône de modification)
    paintTodo(d.tasks.filter(function (t) { return !t.done; }), addRow);
    if (inDay) d.tasks.filter(function (t) { return t.done; }).forEach(function (t) { addRow(t, listBox); }); // les tâches faites ne restent plus dans la liste du jour : elles sont dans « Archive »
    if (archiveOpen()) loadArchive();
  }
  // ---------- Tri (demande d'Émilien, 3 nov. 2026) : « Activité » (défaut, arbre replié), « Aujourd'hui », « Objectif », « Responsable » ----------
  var SORT_KEY = 'noesis_today_sort_v1', SORTS = ['activity', 'today', 'objective', 'assignee'];
  var SORT_LABELS = { activity: 'Activité', today: 'Aujourd’hui', objective: 'Objectif', assignee: 'Exécutant' };
  var sortMode = 'today', openNodes = {}; // openNodes : branches dépliées de l'arbre, gardées le temps de la session de la vue
  // Tri : toujours « Aujourd'hui » à l'arrivée dans la Feuille de route (ouverture, autre module, notification) ; gardé seulement le temps de la session (retour depuis Statistiques).
  function cmpNum(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  // Une branche repliable : ligne (nom + chevron à droite, R21) puis son contenu, visible seulement si dépliée.
  // Ligne repliable = celle de l'onglet Tâches (TMT.buildGoalsGroupRow : mêmes classes, chevron, comportement : on redessine la liste) ; ici pour les niveaux activité et pôle.
  function toggleNode(id) { if (openNodes[id]) delete openNodes[id]; else openNodes[id] = true; if (lastData) render(lastData); }
  // Niveau activité : la ligne de la liste d'activités de la vue « Objectifs » (mêmes classes .goalsCaptureActivityChip / .goalsCaptureZone, aucune copie de CSS) ; un toucher la déplie.
  function activityBranch(parent, id, t0, count, fill) {
    var open = !!openNodes[id], wrap = el('div', 'tasksActNode');
    var btn = el('button', 'goalsCaptureActivityChip cmpSepRow'); btn.type = 'button'; btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    var zone = el('span', 'goalsCaptureZone'); if (t0.activityColor) zone.style.setProperty('--c', t0.activityColor);
    zone.appendChild(el('span', 'goalsCaptureActivityChipName', t0.activityName)); btn.appendChild(zone);
    btn.appendChild(el('span', 'goalsCaptureDailyCount', String(count)));
    btn.addEventListener('click', function () { toggleNode(id); });
    wrap.appendChild(btn);
    if (open) { var body = el('div', 'tasksTreeBody'); wrap.appendChild(body); fill(body); }
    parent.appendChild(wrap);
  }
  // Nuance du pôle (celle des objectifs : TMT.poleColor, rang du pôle) ; les secteurs reprennent celle de leur pôle.
  function poleShade(t) { return t.activityColor && TMT.poleColor ? TMT.poleColor(t.activityColor, t.poleIndex || 0) : ''; }
  function branch(parent, id, label, count, depth, fill, color) {
    var open = !!openNodes[id];
    var row = TMT.buildGoalsGroupRow(label, count, open, function () { toggleNode(id); });
    if (color) row.querySelector('.activityRowName').style.color = color; // texte seulement
    if (open) { var body = el('div', 'subProjectItems tasksTreeBody'); row.appendChild(body); fill(body); }
    parent.appendChild(row);
  }
  // Ligne de tâche de l'onglet Tâches (case, texte, date, icône de modification) ; après coche ou enregistrement, la liste d'Aujourd'hui se recharge.
  function treeRow(t, parent) {
    parent.appendChild(TMT.buildGoalsTaskRow(Object.assign({}, t, { grey: !!t.upcoming }), t.catKey || t.pole, function () { var p = listBox.querySelector('.goalsTaskEditPanel'); if (p) p.remove(); refresh(); }));
  }
  function group(list, keyOf) { var order = [], map = {}; list.forEach(function (t) { var k = keyOf(t); if (!map[k]) { map[k] = []; order.push(k); } map[k].push(t); }); return order.map(function (k) { return { key: k, items: map[k] }; }); }
  // Tri « Objectif » : un groupe par objectif HEBDOMADAIRE de la semaine en cours (titre = texte de l'objectif), ses seules tâches à faire aujourd'hui ; objectif sans tâche masqué,
  // tâches sans objectif masquées ; groupes dans l'ordre de taskkind.compareContinuity : fin de période la plus proche, numéro de période, semaine.
  function paintObjectives(list) {
    var withObj = list.filter(function (t) { return t.objectiveId != null; }), without = list.filter(function (t) { return t.objectiveId == null; }), day = dayIso();
    var groups = group(withObj, function (t) { return t.objectiveId; });
    // Objectifs les PLUS PROCHES de la journée choisie : ceux qui finissent le plus tôt à partir de ce jour d'abord, puis ceux déjà échus (le plus récemment échu d'abord).
    var ahead = function (g) { return g.items[0].objectiveEnd && g.items[0].objectiveEnd >= day ? 0 : 1; };
    groups.sort(function (x, y) { var a = x.items[0], b = y.items[0]; return (ahead(x) - ahead(y)) || (ahead(x) ? cmpNum(b.objectiveEnd, a.objectiveEnd) : cmpNum(a.objectiveEnd, b.objectiveEnd)) || cmpNum(a.objectiveNumber || 0, b.objectiveNumber || 0) || cmpNum(a.objectiveWeek || 0, b.objectiveWeek || 0); });
    without.forEach(function (t) { treeRow(t, listBox); }); // tâches sans objectif : toujours visibles, en tête
    groups.forEach(function (g) { branch(listBox, 'o' + g.key, g.items[0].objectiveText || '—', g.items.length, 0, function (body) { g.items.forEach(function (t) { treeRow(t, body); }); }); });
  }
  // Tri « Responsable » : un groupe par personne responsable (la personne connectée d'abord ; une tâche sans responsable désigné est la sienne), puis les autres membres par ordre alphabétique ;
  // dans chaque groupe l'ordre du serveur (activité, paliers, échéance). Tâches à faire d'aujourd'hui, retards et sans date seulement.
  function paintAssignees(list, foreign, me) {
    var meName = (TMT.getProfile() || {}).name || '';
    var groups = group(list, function (t) { return foreign(t) ? t.plannedUserId : me; });
    groups.sort(function (x, y) { if (x.key === me) return -1; if (y.key === me) return 1; return String(x.items[0].plannedUserName || '').localeCompare(String(y.items[0].plannedUserName || '')); });
    groups.forEach(function (g) { branch(listBox, 'r' + g.key, g.key === me ? meName : (g.items[0].plannedUserName || '—'), g.items.length, 0, function (body) { g.items.forEach(function (t) { treeRow(t, body); }); }); });
  }
  function paintTodo(list, addRow) {
    var upc = list.filter(function (t) { return t.upcoming; }); list = list.filter(function (t) { return !t.upcoming; }); // tâches à venir (complément à 5 par pôle) : seulement dans l'arbre, en grisé, jamais dans les tris à plat
    var fresh = list.filter(function (t) { return t.justAdded; }); list = list.filter(function (t) { return !t.justAdded; }); // tâche ajoutée à l'instant : en tête, avant le tri
    var me = TMT.getProfile().id, foreign = function (t) { return !!t.plannedUserId && t.plannedUserId !== me; }; if (sortMode !== 'assignee') list = list.filter(function (t) { return !foreign(t); }); // tâches d'un autre membre : seulement dans le tri « Responsable »
    fresh.forEach(function (t) { addRow(t, listBox); });
    if (sortMode === 'objective') { paintObjectives(list); return; }
    if (sortMode === 'assignee') { paintAssignees(list, foreign, me); return; }
    if (sortMode !== 'activity') { list.forEach(function (t) { addRow(t, listBox); }); return; }
    group(list.concat(upc), function (t) { return t.activityId; }).forEach(function (a) {
      var inAct = function (aBody) {
        group(a.items, function (t) { return t.pole || ''; }).sort(function (x, y) { return (x.items[0].poleIndex || 0) - (y.items[0].poleIndex || 0); }).forEach(function (p) { // pôles dans l'ordre de leur rang (même ordre et même nuance que l'écran Objectifs)
          var items = p.items; // le serveur a déjà appliqué la règle des 5 par secteur (goalstoday.js) : base entière, complétée par les tâches à venir si moins de 5
          var inPole = function (pBody) {
            group(items, function (t) { return t.sector || ''; }).forEach(function (s) {
              if (!s.key) s.items.forEach(function (t) { treeRow(t, pBody); }); // tâches directement dans le pôle : visibles à l'ouverture du pôle
              else branch(pBody, 'a' + a.key + '/' + p.key + '/' + s.key, s.key, s.items.length, 2, function (sBody) { s.items.forEach(function (t) { treeRow(t, sBody); }); }, poleShade(p.items[0]));
            });
          };
          branch(aBody, 'a' + a.key + '/' + p.key, p.items[0].poleName || p.key, items.length, 1, inPole, poleShade(p.items[0]));
        });
      };
      activityBranch(listBox, 'a' + a.key, a.items[0], a.items.length, inAct);
    });
  }
  var leaving = 0; // lignes en train de s'effacer : on ne recharge pas la liste sous leurs pieds
  function refresh() {
    if (leaving > 0 || !root || !root.getClientRects().length || listBox.querySelector('.goalsTaskEditPanel')) return; // une tâche en cours de modification : la liste ne se redessine pas sous elle // vue masquée (autre volet, autre page) : rien à charger
    var seq = ++loadSeq;
    var day = viewKey(); paintBand(true);
    var t0 = Date.now(); TMT.api('GET', '/api/goals/today?today=' + localIso() + (viewDay ? '&day=' + viewDay : '')).then(function (d) { if (d && d.tasks) cachePut(day, d); if (seq === loadSeq && shown) { if (d && d.tasks) { var inSrv = {}; d.tasks.forEach(function (x) { inSrv[x.id] = true; }); state.added = state.added.filter(function (a) { return inSrv[a.id] || !(a.addedAt < t0); }); } render(d); } }) // une tâche ajoutée que le serveur a rangée à un autre jour (rééquilibrage silencieux) quitte la liste : liste et compteur « faites / prévues ce jour » restent d'accord.catch(function () {});
  }

  // Préchargement : les tâches du jour sont demandées dès l'ouverture de l'app (et au retour au premier plan), avant même d'ouvrir la Feuille de route.
  function prefetch() { if (!cacheUser()) return; var day = localIso(); TMT.api('GET', '/api/goals/today?today=' + day).then(function (d) { if (d && d.tasks) cachePut(day, d); }).catch(function () {}); }
  window.addEventListener('load', function () { setTimeout(prefetch, 800); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) prefetch(); });

  var mounted = false;
  TMT.todayView = {
    mount: function (container) { if (mounted) return; mounted = true; build(container); },
    resetSort: function () {
      resetDay(); // arrivée dans la Feuille de route depuis un autre module : tri « Aujourd'hui »
      sortMode = 'today';
      Array.prototype.forEach.call(document.querySelectorAll('.tasksSortWrap .statsPeriodMenuItem'), function (b) { b.classList.toggle('active', b.textContent === tr(SORT_LABELS.today)); });
      if (lastData) render(lastData);
    },
    syncDock: syncDock,
    toggleComposer: function () { setComposer(!composerOpen); },
    composerOpen: function () { return composerOpen; },
    canAdd: function () { return canAddHere(); },
    // Arrivée depuis l'arbre des objectifs (TMT.ouvrirCalendrierTaches) : filtre posé sur ce pôle / secteur, calendrier au bon mois, puis la vue Tâches s'affiche. -> Promise<boolean> ; échec : le filtre d'avant est remis.
    openCalendar: function (o) {
      o = o || {}; if (o.activityId == null || !o.poleKey) return Promise.resolve(false);
      var host = document.getElementById('goalsTodayView'); if (!host) return Promise.resolve(false);
      TMT.todayView.mount(host);
      var prev = filt, sk = o.secteurKey && o.secteurKey !== o.poleKey ? String(o.secteurKey) : null;
      var known = ((lastData && lastData.tasks) || []).filter(function (t) { return String(t.activityId) === String(o.activityId) && t.pole === o.poleKey && (!sk || t.sectorKey === sk); })[0];
      filt = { act: String(o.activityId), pole: o.poleKey, poleLabel: known ? known.poleName : '', sector: sk ? ((known && known.sector) || sk) : null, sectorKey: sk };
      if (o.date) calAnchor = o.date;
      return syncCalendar(o.date || null, true).then(function (ok) {
        if (!ok) { filt = prev; paintFilter(); syncCalendar(); return false; }
        fv.open = false; fv.browse = null;
        if (o.date) { calAnchor = o.date; calExpanded = true; }
        viewDay = null; paintCal(); syncDayPop(); paintFilter(); if (lastData) render(lastData);
        if (composerOpen && !canAddHere()) setComposer(false); else document.dispatchEvent(new CustomEvent('tmt:composer'));
        if (TMT.setGoalsPage1View) TMT.setGoalsPage1View('today');
        return true;
      });
    },
    show: function () { shown = true; syncDock(); var c = cacheGet(viewKey()); if (c) render(c); refresh(); syncCalendar(); clearInterval(timer); timer = setInterval(refresh, 6000); },
    hide: function () { shown = false; setComposer(false); resetDay(); filt = { act: null, pole: null, sector: null }; fv.open = false; fv.browse = null; fv.pole = null; fv.page = 0; if (filterBox) paintFilter(); // à l'arrivée sur le volet : toujours le jour actuel, toutes les activités
    openNodes = {}; var ap = document.getElementById('goalsTodayArchivePanel'); if (ap) ap.classList.add('hidden'); syncDock(); clearInterval(timer); timer = null; clearTimeout(state.debounce); state.added = []; },
  };
})();
