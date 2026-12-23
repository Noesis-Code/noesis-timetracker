/* Capitale, lot 5 « Réglages » (22 déc. 2026) : ligne « Capitale » de Réglages > Paramètres (images 25 à 31 de docs/produit/capitale-visuels/).
 *  - Modules : deux interrupteurs INDÉPENDANTS, « Capitale » et « Trade » (Trade n'est proposé qu'aux comptes autorisés ; éteint, rien n'est supprimé).
 *  - Capitale allumé : « Activités rémunératrices » en lecture seule (taux par heure, TIP), Partage, puis « Paramétrage avancé » (fermé par défaut) : activités rémunératrices (choisir l'activité,
 *    puis le pop-up du lot 1), devise par activité, pourboires, visibilité du revenu, arrondi des heures, période affichée, définition du quart, et à la FIN « Lier Capitale et Trade à une activité » + couleur.
 *  - Les réglages Trade (Courtier, Sécurité…) n'existent pas encore côté interface : rien n'est inventé ici (voir le compte rendu du lot).
 * Serveur : /api/capitale/prefs et /api/capitale/activities (server/lib/capitale-reglages.js, capitale.js). Teinte des anneaux : variable CSS --cap-tint sur <html> (violet par défaut).
 * Composants communs : TMT.capitale (modal, toggle, money, tip, call, openSettings), TMT.ui (chev, dockEnregistrer R50), .cmpSeg, .cmpBlockTitle, .cmpSepRow, .cmpGlass, .toggleSwitch.
 * Loi 25 : aucun montant gardé hors du serveur, rien en console. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var CURS = [['CAD', '$ CA'], ['USD', '$ US'], ['EUR', '€'], ['GBP', '£'], ['CHF', 'CHF']];
  // Palette EXISTANTE des activités (public/theme-palette.js) ; '' = violet par défaut (jeton --purple). Les noms sont ceux des 9 couleurs en place.
  var COLORS = [['', 'Violet (défaut)'], ['#a03933', 'Corail'], ['#99253c', 'Framboise'], ['#659eca', 'Bleu clair'], ['#9c7718', 'Moutarde'], ['#46492f', 'Olive'], ['#0b5661', 'Turquoise'], ['#7462a6', 'Iris'], ['#83585c', 'Vieux rose'], ['#706b61', 'Gris chaud']];
  var S = { mods: null, tradeAvail: false, prefs: null, settings: [], shares: 0, advOpen: false, msg: '', loading: false };
  var body = document.getElementById('capReglBody'), head = document.getElementById('capReglHead');

  function C() { return TMT.capitale; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function pid() { var p = typeof TMT.getProfile === 'function' ? TMT.getProfile() : null; return p && p.id; }
  function acts() { return ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a && a.active !== false; }); }
  function actById(id) { var l = acts(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function capOn() { return !S.mods || S.mods.capitale !== false; }
  function curLabel(code) { for (var i = 0; i < CURS.length; i++) if (CURS[i][0] === code) return CURS[i][1]; return '$ CA'; }

  // ---------- teinte des anneaux (Revenu et Patrimoine) : activité liée à Capitale, sinon couleur choisie, sinon violet ----------
  function applyTint() {
    var v = '';
    if (S.prefs && capOn()) { var a = S.prefs.capitaleActivityId ? actById(S.prefs.capitaleActivityId) : null; v = (a && a.color) || (S.prefs.capitaleActivityId ? '' : S.prefs.color) || ''; }
    if (v) document.documentElement.style.setProperty('--cap-tint', v); else document.documentElement.style.removeProperty('--cap-tint');
  }

  // ---------- chargement ----------
  function loadMods() {
    return C().call('GET', '/api/profile/' + encodeURIComponent(pid()) + '/modules').then(function (d) {
      S.mods = d.modules; S.tradeAvail = (d.list || []).some(function (m) { return m.id === 'trade2'; });
    });
  }
  function loadCap() {
    if (!capOn()) { S.prefs = null; S.settings = []; applyTint(); return Promise.resolve(); }
    return Promise.all([
      C().call('GET', '/api/capitale/prefs').then(function (d) { S.prefs = d.prefs; }),
      C().call('GET', '/api/capitale/activities').then(function (d) { S.settings = d.activities || []; }),
      C().call('GET', '/api/patrimoine').then(function (d) { var ids = {}; (d.shares || []).forEach(function (x) { ids[x.toUserId] = 1; }); S.shares = Object.keys(ids).length; }, function () { S.shares = 0; })
    ]).then(applyTint);
  }
  function loadAll() {
    if (!pid() || S.loading) return Promise.resolve();
    S.loading = true; S.msg = '';
    return loadMods().then(loadCap).catch(function (e) { S.msg = e.message; }).then(function () { S.loading = false; paint(); });
  }
  function save(patch) {
    S.msg = '';
    return C().call('PUT', '/api/capitale/prefs', patch).then(function (d) { S.prefs = d.prefs; applyTint(); paint(); }, function (e) { S.msg = e.message; paint(); });
  }
  function setModule(id, v) {
    var p = TMT.modules && TMT.modules.setModule ? TMT.modules.setModule(patchOf(id, v)) : Promise.resolve({ ok: false, message: tr('Erreur du serveur.') });
    return p.then(function (r) {
      if (!r.ok) { S.msg = r.message || ''; return null; }
      S.mods = r.modules || S.mods;
      return loadCap();
    }).then(function () { return loadMods(); }).catch(function () { /* l'état affiché reste celui du serveur au prochain chargement */ }).then(paint);
  }
  function patchOf(id, v) { var o = {}; o[id] = v; return o; }

  // ---------- éléments ----------
  function rowBtn(label, value, onClick, valueNode) {
    var b = el('button', 'capRow cmpSepRow capReglRowBtn'); b.type = 'button';
    b.appendChild(el('b', 'capReglRowLabel', label));
    var right = el('span', 'capReglRowRight');
    if (valueNode) right.appendChild(valueNode); else if (value) right.appendChild(el('b', 'capReglVal', value));
    right.appendChild(TMT.ui.chev(false)); b.appendChild(right);
    b.addEventListener('click', onClick); return b;
  }
  function dot(color) { var d = el('span', 'capReglDot'); d.style.background = color || 'var(--purple)'; return d; }
  function rateText(s) { return C().money(s.hourlyCents, s.currency) + '/h'; }
  function paidActs() { return S.settings.filter(function (s) { return s.enabled; }); }
  function actName(s) { var a = actById(s.activityId); return a ? a.name : ''; }
  function actColor(s) { var a = actById(s.activityId); return a && a.color || ''; }
  function actLine(s, onClick) { // dot, nom (couleur de l'activité, R53), taux par heure, TIP
    var r = el(onClick ? 'button' : 'div', 'capRow cmpSepRow capReglAct'); if (onClick) r.type = 'button';
    var left = el('span', 'capReglActLeft'); left.appendChild(dot(actColor(s)));
    var n = el('b', 'capReglActName', actName(s)); if (actColor(s)) n.style.color = actColor(s); left.appendChild(n); r.appendChild(left);
    var right = el('span', 'capReglRowRight'); right.appendChild(el('b', 'capReglRate', rateText(s))); if (s.tipsOn) right.appendChild(C().tip());
    if (onClick) right.appendChild(TMT.ui.chev(false));
    r.appendChild(right); if (onClick) r.addEventListener('click', onClick); return r;
  }
  function segment(label, options, cur, onPick) {
    var w = el('div', 'capReglSegBox'); w.appendChild(el('span', 'capLight', label));
    var seg = el('div', 'cmpSeg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
    options.forEach(function (o) { var b = el('button', cur === o[0] ? 'on' : '', o[1]); b.type = 'button'; b.setAttribute('aria-pressed', cur === o[0] ? 'true' : 'false'); b.addEventListener('click', function () { if (cur !== o[0]) onPick(o[0]); }); seg.appendChild(b); });
    w.appendChild(seg); return w;
  }

  // ---------- pop-ups ----------
  function chooseActivity() { // 27c : choisir l'activité d'abord, puis le pop-up de paramétrage du lot 1
    var m = C().modal(tr('Activités rémunératrices'));
    var list = paidActs();
    if (!list.length) { m.body.appendChild(el('p', 'capLight', tr('Aucune activité rémunératrice. Activez-la dans l’activité, sous Avancé.'))); return; }
    m.body.appendChild(el('p', 'capLight capReglIntro', tr('Choisissez l’activité à paramétrer.')));
    var box = el('div', 'capList');
    list.forEach(function (s) {
      box.appendChild(actLine(s, function () {
        m.close();
        C().openSettings({ id: s.activityId, name: actName(s) }, s, { onSaved: function () { loadCap().then(paint); } });
      }));
    });
    m.body.appendChild(box);
  }
  function currencyModal() { // 27e : devise de chaque activité rémunératrice
    var m = C().modal(tr('Devise par activité')), list = paidActs(), pick = {};
    var box = el('div', 'capList');
    list.forEach(function (s) {
      pick[s.activityId] = s.currency;
      var r = el('label', 'capRow cmpSepRow'); var n = el('b', 'capReglActName', actName(s)); if (actColor(s)) n.style.color = actColor(s); r.appendChild(n);
      var sel = el('select', 'capReglSelect'); sel.setAttribute('aria-label', tr('Devise') + ' · ' + actName(s));
      CURS.forEach(function (c) { var o = el('option', null, c[1]); o.value = c[0]; if (c[0] === s.currency) o.selected = true; sel.appendChild(o); });
      sel.addEventListener('change', function () { pick[s.activityId] = sel.value; refresh(); });
      r.appendChild(sel); box.appendChild(r);
    });
    if (!list.length) box.appendChild(el('p', 'capLight', tr('Aucune activité rémunératrice.')));
    m.body.appendChild(box);
    m.body.appendChild(el('p', 'capLight', tr('Les montants de l’activité s’affichent dans cette devise.')));
    var msg = el('p', 'msg'); m.body.appendChild(msg);
    var btn = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); btn.type = 'button'; btn.disabled = true; m.body.appendChild(btn);
    function changed() { return list.filter(function (s) { return pick[s.activityId] !== s.currency; }); }
    function refresh() { var ok = changed().length > 0; btn.disabled = !ok; btn.classList.toggle('cmpBtnInactif', !ok); }
    TMT.ui.dockEnregistrer(btn, m.veil); // R50
    btn.addEventListener('click', function () {
      btn.disabled = true; msg.textContent = '';
      Promise.all(changed().map(function (s) { return C().call('PUT', '/api/capitale/activities/' + s.activityId, { currency: pick[s.activityId] }); }))
        .then(function () { return loadCap(); }).then(function () { m.close(); paint(); if (TMT.capitaleRevenu && TMT.capitaleRevenu.load) TMT.capitaleRevenu.load(); })
        .catch(function (e) { msg.textContent = e.message; refresh(); });
    });
  }
  function choiceModal(title, items, cur, onPick, note) { // liste à choix unique : point de couleur, nom, coche sur le choix actuel
    var m = C().modal(title), box = el('div', 'capList');
    items.forEach(function (it) {
      var r = el('button', 'capRow cmpSepRow capReglChoice'); r.type = 'button';
      var left = el('span', 'capReglActLeft'); if (it.color !== undefined) left.appendChild(dot(it.color)); left.appendChild(el('b', null, it.label)); r.appendChild(left);
      if (it.id === cur) r.appendChild(el('span', 'capReglCheck', '✓'));
      r.addEventListener('click', function () { m.close(); onPick(it.id); }); box.appendChild(r);
    });
    m.body.appendChild(box); if (note) m.body.appendChild(el('p', 'capLight', note));
  }
  function linkModal(key, title) {
    var items = [{ id: null, label: tr('Aucune') }].concat(acts().map(function (a) { return { id: a.id, label: a.name, color: a.color || '' }; }));
    choiceModal(title, items, S.prefs[key], function (id) { var p = {}; p[key] = id; save(p); });
  }
  function colorModal() {
    choiceModal(tr('Couleur'), COLORS.map(function (c) { return { id: c[0], label: tr(c[1]), color: c[0] }; }), S.prefs.color || '', function (id) { save({ color: id }); }, tr('Une seule couleur pour les anneaux, en nuances.'));
  }
  function openShare() { // la page « Partage » du volet Capital (3e point), comme depuis le volet
    var x = document.getElementById('settingsCloseBtn'); if (x) x.click();
    if (typeof TMT.switchTab === 'function') TMT.switchTab('capital');
    setTimeout(function () { var d = document.querySelectorAll('#capitalPageDots .goalsDotBtn'); if (d[2]) d[2].click(); }, 60);
  }

  // ---------- page ----------
  function section(title) { return el('p', 'cmpBlockTitle capReglTitle', title); }
  function linkedLabel(id) { var a = id ? actById(id) : null; return a ? a.name : tr('Aucune'); }
  function advanced() {
    var card = el('div', 'cmpGlass capReglCard capReglAdv');
    var h = el('button', 'capReglAdvHead'); h.type = 'button'; h.setAttribute('aria-expanded', S.advOpen ? 'true' : 'false');
    h.appendChild(el('b', null, tr('Paramétrage avancé'))); h.appendChild(TMT.ui.chev(S.advOpen));
    h.addEventListener('click', function () { S.advOpen = !S.advOpen; paint(); }); card.appendChild(h);
    if (!S.advOpen) return card;
    var rows = el('div', 'capList'), p = S.prefs;
    rows.appendChild(rowBtn(tr('Activités rémunératrices'), '', chooseActivity));
    rows.appendChild(rowBtn(tr('Devise par activité'), '', currencyModal));
    rows.appendChild(C().toggle(tr('Pourboires'), p.tipsEnabled, function (v) { save({ tipsEnabled: v }); }).row);
    rows.appendChild(C().toggle(tr('Visibilité du revenu'), p.revenueVisible, function (v) { save({ revenueVisible: v }); }).row);
    rows.appendChild(segment(tr('Arrondi des heures'), [[0, tr('Aucun')], [5, tr('5 min')], [15, tr('15 min')]], p.hoursRounding, function (v) { save({ hoursRounding: v }); }));
    var per = el('label', 'capRow cmpSepRow'); per.appendChild(el('span', null, tr('Période affichée')));
    var sel = el('select', 'capReglSelect'); sel.setAttribute('aria-label', tr('Période affichée'));
    [['week', tr('Semaine')], ['month', tr('Mois')], ['year', tr('Année')]].forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; if (o[0] === p.period) op.selected = true; sel.appendChild(op); });
    sel.addEventListener('change', function () { save({ period: sel.value }); }); per.appendChild(sel); rows.appendChild(per);
    rows.appendChild(segment(tr('Définition du quart'), [['punch', tr('Punch à punch')], ['day', tr('Journée')]], p.shiftDef, function (v) { save({ shiftDef: v }); }));
    // tout à la fin : lier Capitale et Trade à une activité, puis la couleur (seulement si Capitale n'est lié à aucune activité)
    rows.appendChild(el('p', 'capReglLinkTitle', tr('Lier Capitale et Trade à une activité')));
    rows.appendChild(rowBtn(tr('Capitale'), linkedLabel(p.capitaleActivityId), function () { linkModal('capitaleActivityId', tr('Capitale')); }));
    if (S.mods && S.mods.trade2) rows.appendChild(rowBtn(tr('Trade'), linkedLabel(p.tradeActivityId), function () { linkModal('tradeActivityId', tr('Trade')); }));
    if (!p.capitaleActivityId) {
      var cur = COLORS.filter(function (c) { return c[0] === (p.color || ''); })[0] || COLORS[0], v = el('span', 'capReglColorVal');
      v.appendChild(dot(cur[0])); v.appendChild(el('b', 'capReglVal', tr(cur[1])));
      rows.appendChild(rowBtn(tr('Couleur'), '', colorModal, v));
    }
    card.appendChild(rows); return card;
  }
  function paint() {
    if (!body) return;
    body.textContent = '';
    if (!S.mods) { body.appendChild(el('p', 'msg capReglMsg', S.msg || tr(S.loading ? 'Chargement…' : ''))); return; }
    body.appendChild(section(tr('Modules')));
    var mods = el('div', 'capList capReglMods');
    mods.appendChild(C().toggle(tr('Capitale'), capOn(), function (v) { setModule('capitale', v); }).row);
    if (S.tradeAvail) mods.appendChild(C().toggle(tr('Trade'), !!S.mods.trade2, function (v) { setModule('trade2', v); }).row);
    body.appendChild(mods);
    if (S.msg) body.appendChild(el('p', 'msg capReglMsg', S.msg));
    if (capOn() && S.prefs) {
      body.appendChild(section(tr('Activités rémunératrices')));
      var card = el('div', 'cmpGlass capReglCard'), list = paidActs();
      if (list.length) { var box = el('div', 'capList'); list.forEach(function (s) { box.appendChild(actLine(s)); }); card.appendChild(box); }
      else card.appendChild(el('p', 'capLight capReglEmpty', tr('Aucune activité rémunératrice pour l’instant.')));
      body.appendChild(card);
      body.appendChild(el('p', 'capLight capReglFoot', tr('Les activités se créent dans les Réglages de l’app.')));
      body.appendChild(section(tr('Partage')));
      var sh = el('button', 'cmpGlass capReglCard capReglShare'); sh.type = 'button';
      var txt = el('span', 'capReglShareTxt'); txt.appendChild(el('b', null, tr('Partage'))); txt.appendChild(el('span', 'capLight', S.shares + ' ' + tr(S.shares > 1 ? 'personnes' : 'personne')));
      sh.appendChild(txt); sh.appendChild(TMT.ui.chev(false)); sh.addEventListener('click', openShare); body.appendChild(sh);
      body.appendChild(advanced());
    }
  }

  // ---------- branchements ----------
  if (head) head.addEventListener('click', function () { var t = document.getElementById('settingsSubTitle'); if (t && head.getAttribute('aria-expanded') === 'true') t.textContent = ''; loadAll(); }); // sous-page sans titre (images 26 à 31)
  var first = true;
  document.addEventListener('tmt:modules', function () { // modules connus (profil chargé) : teinte des anneaux dès le démarrage
    if (first && pid()) { first = false; loadMods().then(loadCap).catch(function () { /* hors ligne : violet */ }).then(paint); }
    else if (S.mods && TMT.modules) { S.mods.capitale = TMT.modules.isOn('capitale'); applyTint(); }
  });
  document.addEventListener('tmt:activites', function () { applyTint(); if (S.mods) paint(); });
  TMT.capitaleReglages = { prefs: function () { return S.prefs; }, tint: applyTint, reload: loadAll };
})();
