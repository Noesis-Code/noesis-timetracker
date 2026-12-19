/* Noèsis — Bilan. Historique (5 déc. 2026, décision d'Émilien) : les tableaux de temps (Feuille de temps, Répartition, Graphique) sont de retour à droite du Chrono (19 déc. 2026 : cette page est retirée, la Répartition est en haut du Chrono),
 * et les autres blocs (Jours travaillés, Moyenne, Proportion, Graphiques, Avancement, Tâches urgentes et récurrentes…) sont retirés du Bilan (interface et code ; les données et les routes /api/bilan/* restent).
 * 6 déc. 2026 (Émilien) : le Bilan affiche, plein écran à l'ouverture, le graphique « Arbre dans le temps » (js/objectifs-temps.js, déplacé tel quel depuis Objectifs).
 * Le conteneur publie ses propres marges (--ar-top = bas de l'en-tête, --ar-bot, --ar-pad = hauteur de la barre du bas) que le graphique lit par héritage CSS. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var host = null;
  function build() {
    var tab = document.getElementById('tab-stats'); if (!tab || host) return;
    host = el('div', 'bilanBlocs'); host.id = 'bilanBlocs';
    tab.appendChild(host);
    if (window.ResizeObserver) new ResizeObserver(fit).observe(document.documentElement);
  }
  function fit() { // marges propres du Bilan : sous l'en-tête, au-dessus de la barre du bas
    if (!host || host.classList.contains('hidden')) return;
    var bar = document.getElementById('tabbarPill'), top = Math.round(host.parentNode.getBoundingClientRect().top);
    host.style.setProperty('--ar-top', top + 'px'); host.style.setProperty('--ar-bot', '0px');
    host.style.setProperty('--ar-pad', (bar && bar.getClientRects().length ? Math.round(window.innerHeight - bar.getBoundingClientRect().top + 8) : 84) + 'px');
  }
  TMT.bilanBlocs = {
    open: function () { build(); if (!host) return; host.classList.remove('hidden'); fit(); if (TMT.objectifsTemps) TMT.objectifsTemps.show(host); },
    close: function () { if (TMT.objectifsTemps) TMT.objectifsTemps.hide(); if (host) host.classList.add('hidden'); }
  };
})();
