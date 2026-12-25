/* Fusion d'un document Management local avec celui du serveur après un 409 (fonction pure, testée par test/management-test.js).
 * Le serveur possède le lien employé-compte : P[].uid, P[].ancien, P[].ancienDate viennent du serveur (par identifiant de personne) ; tout le reste vient du brouillon local. */
(function (root) {
  'use strict';
  function mergeOwned(local, server) {
    var sp = {}, out = JSON.parse(JSON.stringify(local || {}));
    ((server && server.P) || []).forEach(function (p) { if (p && p.id) sp[p.id] = p; });
    (out.P || []).forEach(function (p) {
      var s = sp[p.id];
      delete p.uid; delete p.ancien; delete p.ancienDate;
      if (s) { if (s.uid) p.uid = s.uid; if (s.ancien) p.ancien = s.ancien; if (s.ancienDate) p.ancienDate = s.ancienDate; }
    });
    return out;
  }
  var api = { mergeOwned: mergeOwned };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else (root.TMT = root.TMT || {}).managementMerge = api;
})(typeof window !== 'undefined' ? window : this);
