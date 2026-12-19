// Limites de l'application, UNE seule source partagée par le client (<script src="/js/limites.js">) et le serveur (require).
// 19 déc. 2026 (Émilien) : 8 activités au plus par compte ; un compte qui en a déjà plus les garde toutes, il ne peut seulement plus en créer.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Limites = api;
})(typeof self !== 'undefined' ? self : this, function () {
  return { MAX_ACTIVITES: 8 };
});
