/* Noèsis — Bilan. Page vide pour l'instant (5 déc. 2026, décision d'Émilien) : les tableaux de temps (Feuille de temps, Répartition, Graphique) sont de retour à droite du Chrono,
 * et les autres blocs (Jours travaillés, Moyenne, Proportion, Graphiques, Avancement, Tâches urgentes et récurrentes…) sont retirés du Bilan (interface et code ; les données et les routes /api/bilan/* restent).
 * Un volet Graphique viendra après maquette. En attendant : un seul état vide sobre. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s, v) { return typeof window.t === 'function' ? window.t(s, v) : s; };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var host = null;
  function build() {
    var pages = document.getElementById('statsPages'); if (!pages || host) return;
    host = el('div', 'bilanBlocs'); host.id = 'bilanBlocs';
    host.appendChild(el('p', 'hint', tr('Rien à afficher pour le moment.')));
    pages.parentNode.insertBefore(host, pages);
  }
  TMT.bilanBlocs = {
    open: function () { build(); if (host) host.classList.remove('hidden'); },
    close: function () { if (host) host.classList.add('hidden'); }
  };
})();
