/* Fusion d'un document Management local avec celui du serveur après un 409 (fonction pure, testée par test/management-test.js).
 * Le serveur possède le lien employé-compte : P[].uid, P[].ancien, P[].ancienDate viennent du serveur (par identifiant de personne) ; tout le reste vient du brouillon local. */
(function (root) {
  'use strict';
  var J = function (x) { return JSON.stringify(x === undefined ? null : x); };
  var STATE = ['st', 'doneAt', 'aheadH', 'blockedAt', 'blockedH', 'msg', 'co', 'chk', 'doneBy', 'ob']; // champs de tâche que les rôles non-Direction modifient par opération (sans `base`)
  // Objet indexé par clé (BIL par site, ABS par personne) : le serveur fait foi, sauf pour ce que la Direction a changé elle-même depuis `base`.
  function mergeKeyed(local, server, base) {
    var out = {}, l = local && typeof local === 'object' ? local : {}, s = server && typeof server === 'object' ? server : {}, b = base && typeof base === 'object' ? base : null;
    Object.keys(s).forEach(function (k) {
      if (b && !(k in l) && k in b) return; // supprimé localement : suppression gardée
      out[k] = b && k in l && J(l[k]) !== J(b[k]) ? l[k] : s[k];
    });
    Object.keys(l).forEach(function (k) {
      if (k in s) return;
      if (b && k in b && J(l[k]) === J(b[k])) return; // retiré côté serveur, inchangé ici : retrait repris
      out[k] = l[k];
    });
    return out;
  }
  // Fusion à trois voies (brouillon local, serveur, `base` = dernier document synchronisé, facultatif).
  // Serveur : liens de comptes (P), bilans (BIL), absences (ABS), journal (LOG), état des tâches modifié par opération. Local : configuration et tâches de la Direction.
  function mergeOwned(local, server, base) {
    var sp = {}, out = JSON.parse(JSON.stringify(local || {})), sv = server || {}, bs = base && typeof base === 'object' ? base : null;
    (sv.P || []).forEach(function (p) { if (p && p.id) sp[p.id] = p; });
    (out.P || []).forEach(function (p) {
      var s = sp[p.id];
      delete p.uid; delete p.ancien; delete p.ancienDate; delete p.ci; delete p.pi;
      if (s) { if (s.ci) p.ci = s.ci; if (s.pi) p.pi = s.pi; if (s.uid) p.uid = s.uid; if (s.ancien) p.ancien = s.ancien; if (s.ancienDate) p.ancienDate = s.ancienDate; }
    });
    if (sv.BIL) out.BIL = mergeKeyed(out.BIL, sv.BIL, bs && bs.BIL);
    if (Array.isArray(sv.INC)) out.INC = sv.INC; // incidents signalés : le serveur seul les écrit
    if (sv.NOTES && typeof sv.NOTES === 'object') out.NOTES = sv.NOTES; else delete out.NOTES; // notes sur les tâches : le serveur seul les écrit
    if (Array.isArray(sv.CONG)) out.CONG = sv.CONG; else delete out.CONG; // demandes de congé : le serveur seul les écrit
    if (sv.ABSC && typeof sv.ABSC === 'object') out.ABSC = sv.ABSC; else delete out.ABSC; // congés acceptés du jour (calculés par le serveur)
    if (Array.isArray(sv.RJ)) out.RJ = sv.RJ; else delete out.RJ; // historique du Rapport du jour : le serveur seul l'écrit
    if (sv.RGEN && typeof sv.RGEN === 'object') out.RGEN = sv.RGEN; else delete out.RGEN; // tâches récurrentes : jours générés et archive appartiennent au serveur (REC reste celui de la Direction)
    if (Array.isArray(sv.ARCH)) out.ARCH = sv.ARCH; else delete out.ARCH;
    ['TM', 'OBJ', 'CH'].forEach(function (k) { if (sv[k] && typeof sv[k] === 'object') out[k] = sv[k]; else delete out[k]; }); // chrono sur les tâches : totaux et chrono en cours calculés par le serveur (jamais enregistrés) ; OPT reste celui de la Direction
    if (sv.ABS) out.ABS = mergeKeyed(out.ABS, sv.ABS, bs && bs.ABS);
    if (Array.isArray(sv.LOG)) { // le serveur fait foi ; on y ajoute en tête les entrées locales pas encore envoyées
      var seen = {}; sv.LOG.forEach(function (l) { seen[J(l)] = 1; });
      out.LOG = (Array.isArray(out.LOG) ? out.LOG : []).filter(function (l) { return !seen[J(l)]; }).concat(sv.LOG);
    }
    if (Array.isArray(sv.T)) {
      var lt = {}, bt = {}, st = {};
      (out.T || []).forEach(function (t) { if (t && t.id !== undefined) lt[t.id] = t; });
      ((bs && bs.T) || []).forEach(function (t) { if (t && t.id !== undefined) bt[t.id] = t; });
      sv.T.forEach(function (t) { if (t && t.id !== undefined) st[t.id] = t; });
      if (!Array.isArray(out.T)) out.T = [];
      sv.T.forEach(function (s) {
        var l = lt[s.id], b = bt[s.id];
        if (!l) { if (!b || J(b) !== J(s)) out.T.push(JSON.parse(JSON.stringify(s))); return; } // créée côté serveur, ou supprimée ici mais modifiée depuis (sinon : suppression gardée)
        var keys = b ? Object.keys(s).concat(Object.keys(b)).concat(Object.keys(l)) : STATE;
        keys.forEach(function (k) {
          if (b && J(l[k]) !== J(b[k])) return; // la Direction l'a changé : version locale
          if (k in s) l[k] = JSON.parse(JSON.stringify(s[k])); else delete l[k];
        });
      });
      if (bs && Array.isArray(bs.T)) out.T = out.T.filter(function (t) { return !(t && t.rid && !st[t.id] && bt[t.id] && J(t) === J(bt[t.id])); }); // occurrence archivée par le serveur, inchangée ici : retirée
    }
    return out;
  }
  var api = { mergeOwned: mergeOwned };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else (root.TMT = root.TMT || {}).managementMerge = api;
})(typeof window !== 'undefined' ? window : this);
