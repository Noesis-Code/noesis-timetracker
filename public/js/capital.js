/* Volet « Capital » (22 déc. 2026) : #tab-capital, sorti de la Comptabilité (js/compta.js) pour que celle-ci soit un volet à part. Trois pages côte à côte, glissement commun TMT.slidePager,
 * points de pagination #capitalPageDots (comme Horaire et Communauté) : « Revenu » (js/capitale-revenu.js), « Comptes et actifs » puis « Partage » (js/capital-patrimoine.js : partage du patrimoine
 * avec une personne liée, et patrimoines reçus). Classes de mise en page communes : css/compta-commun.css. Aucune donnée propre ici : ce fichier ne fait que monter les pages et les charger. */
(function () {
  'use strict';
  var root = document.getElementById('tab-capital');
  if (!root) return;
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  var pagesHost = el('div', 'comptaPages'), pRev = el('div', 'comptaPanel'), pPatA = el('div', 'comptaPanel comptaPanelPat hidden'), pPatB = el('div', 'comptaPanel comptaPanelPat hidden');
  var panels = [pRev, pPatA, pPatB], panelNames = ['Revenu', 'Comptes et actifs', 'Partage'], panelAt = 0, dots = el('div', 'comptaPageDots'), pagerBound = false;
  dots.id = 'capitalPageDots'; dots.setAttribute('role', 'group');
  panels.forEach(function (p) { pagesHost.appendChild(p); }); root.appendChild(pagesHost); root.appendChild(dots);
  panelNames.forEach(function (n, k) { var d = el('button', 'goalsDotBtn' + (k ? '' : ' on')); d.type = 'button'; d.setAttribute('aria-label', tr(n)); d.appendChild(el('span', 'goalsDot')); d.addEventListener('click', function () { showPanel(k); }); dots.appendChild(d); });
  function showPanel(k) {
    panelAt = k; panels.forEach(function (p, i) { p.classList.toggle('hidden', i !== k); });
    Array.prototype.forEach.call(dots.children, function (d, i) { d.classList.toggle('on', i === k); });
  }
  function bindPager() {
    if (pagerBound || !(window.TMT && TMT.slidePager)) return; pagerBound = true;
    TMT.slidePager({ zone: pagesHost, neighbor: function (dir) {
      var t = panelAt + dir; if (t < 0 || t >= panels.length) return null;
      return { cur: panels[panelAt], nb: panels[t], host: pagesHost, commit: function () { showPanel(t); } };
    } });
  }
  if (TMT.patrimoine) TMT.patrimoine.mount(pPatA, pPatB);
  if (TMT.capitaleRevenu) TMT.capitaleRevenu.mount(pRev);
  function capitaleOn() { return !(TMT.modules && TMT.modules.isOn) || TMT.modules.isOn('capitale'); }
  // « Capitale » éteint dans Réglages : le volet n'a plus rien à montrer (sa ligne quitte le tiroir) ; s'il est affiché, on revient au premier volet.
  document.addEventListener('tmt:modules', function () { if (!capitaleOn() && !root.classList.contains('hidden') && typeof TMT.switchTab === 'function') TMT.switchTab(TMT.navBar ? TMT.navBar.firstTab() : 'chrono'); });
  function onShow() { bindPager(); if (TMT.patrimoine) TMT.patrimoine.load(); if (TMT.capitaleRevenu) TMT.capitaleRevenu.load(); }
  if (window.MutationObserver) {
    var was = root.classList.contains('hidden');
    new MutationObserver(function () { var h = root.classList.contains('hidden'); if (was && !h) onShow(); was = h; }).observe(root, { attributes: true, attributeFilter: ['class'] });
  }
  TMT.capital = { show: function (k) { showPanel(k); }, isOn: capitaleOn };
})();
