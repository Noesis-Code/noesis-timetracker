/* Scénarios de revenu du Graphique (27 déc. 2026) : un scénario = un nom + des SOURCES de revenu dans le temps ; sa ligne = la somme de ses sources. Les scénarios sont indépendants.
   Une source : rattachée à une activité (couleur de l'activité) ou « Externe » (act = null) ; soit des POINTS [jour, $/semaine] (interpolation linéaire, valeur tenue après le dernier), soit une FORMULE
   clients × croissance × prix − coûts avec les variables de l'activité (définies une fois par activité ; un scénario ne garde que ses écarts « ov »). Aucun tracé ici : calcul pur, partagé par l'écran et le serveur. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.TMT = root.TMT || {}; root.TMT.revenu = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MOIS_J = 30.4375, SEM = 4.33, MAX_SC = 8, MAX_SRC = 12, MAX_PTS = 400, MAX_CIB = 8, MAX_LOC = 120;
  var VARS = { clients: ['Clients au départ', 0, 1000, 1], prix: ['Prix par client et par mois', 0, 500, 1], couts: ['Coûts fixes par mois', 0, 5000, 50], g: ['Croissance par mois', 0, 20, .5] }; // [libellé, min, max, pas]
  var num = function (v, d) { v = Number(v); return isFinite(v) ? v : d; };
  var cle = function (src) { return src && src.act != null ? String(src.act) : 'ext'; };
  function vide() { return { scenarios: [{ id: 's1', nom: '', sources: [] }], cibles: [], vars: {}, unite: '$' }; } // unite : '$' (par semaine) ou 'h' (heures par semaine) ; on ne compare que des modèles de même unité
  function varsDe(rev, src) { var o = { clients: 0, prix: 0, couts: 0, g: 0 }, a = (rev.vars || {})[cle(src)] || {}, v = src.ov || {}; Object.keys(o).forEach(function (k) { if (a[k] != null) o[k] = Number(a[k]); if (v[k] != null) o[k] = Number(v[k]); }); return o; }
  function points(pts, jour) { // interpolation linéaire ; avant le premier point : 0 ; après le dernier : la valeur tenue
    if (!pts || !pts.length || jour < pts[0][0]) return 0;
    for (var i = 1; i < pts.length; i++) if (jour <= pts[i][0]) { var a = pts[i - 1], b = pts[i]; return b[0] === a[0] ? b[1] : a[1] + (b[1] - a[1]) * (jour - a[0]) / (b[0] - a[0]); }
    return pts[pts.length - 1][1];
  }
  function formule(rev, src, ov, jour, today) { // $ par semaine d'une source calculée ; ov : écarts en plus de ceux de la source
    var v = varsDe(rev, ov ? Object.assign({}, src, { ov: Object.assign({}, src.ov, ov) }) : src), t = Math.max(0, (jour - today) / MOIS_J);
    return ((v.clients * Math.pow(1 + v.g / 100, t)) * v.prix - v.couts) / SEM; // pas de plancher à 0 : un bénéfice peut être négatif
  }
  function valeur(rev, src, jour, today) { // $ par semaine
    if (src.f) { // formule : le modèle, plus les écarts LOCAUX (loc) saisis à une période ; l'écart vaut 0 dès la période voisine (w = pas de la fréquence) : seule cette période change, la courbe relie les points, jamais de saut vertical
      var b = formule(rev, src, null, jour, today); (src.loc || []).forEach(function (e) { var k = 1 - Math.abs(jour - e.j) / (e.w || 28); if (k > 0) b += k * (formule(rev, src, e.ov, e.j, today) - formule(rev, src, null, e.j, today)); }); return b;
    }
    return points(src.pts, jour);
  }
  function locDe(src, jour) { return (src.loc || []).filter(function (e) { return e.j === jour; })[0] || null; }
  function locPoser(rev, src, jour, w, k, val) { // écart local d'une variable à CETTE période seulement (les autres périodes gardent les valeurs du modèle) ; revenir à la valeur du modèle retire l'écart
    var e = locDe(src, jour), d = VARS[k], nv = Math.max(d[1], Math.min(d[2], Number(val)));
    if (!e) { e = { j: jour, w: Math.max(1, Math.round(w) || 28), ov: {} }; src.loc = (src.loc || []).concat([e]).slice(-MAX_LOC); }
    e.ov[k] = nv; src.loc = src.loc.filter(function (z) { return z !== e || Object.keys(z.ov).some(function (q) { return Math.abs(z.ov[q] - varsDe(rev, Object.assign({}, src, { loc: null }))[q]) > 1e-9; }); }); if (!src.loc.length) delete src.loc; return src;
  }
  function fixer(src, jour, v, w) { // source à points : la valeur de cette période (un point posé à ce jour, valeur exacte) ; w = pas de la fréquence : les périodes voisines gardent leur valeur (un point d'ancrage à jour ± w s'il n'y en a pas)
    var old = src.pts || [], p = old.filter(function (q) { return q[0] !== jour; });
    if (w > 0) [jour - w, jour + w].forEach(function (d) { if (!p.some(function (q) { return q[0] === d; }) && !(old.length === 0)) p.push([d, Math.round(points(old, d) * 100) / 100]); });
    p.push([jour, Math.round(Number(v) * 100) / 100]); p.sort(function (a, b) { return a[0] - b[0]; }); src.pts = p.slice(0, MAX_PTS); return src;
  }
  function declare(src, jour) { return src.decl == null || jour >= src.decl; }
  function total(rev, sc, jour, today, seulDeclare) { return sc.sources.reduce(function (a, x) { return a + ((seulDeclare && !declare(x, jour)) ? 0 : valeur(rev, x, jour, today)); }, 0); }
  function atteint(rev, sc, cible, today, jours) { for (var j = today; j <= today + (jours || 3650); j += 7) if (total(rev, sc, j, today) >= cible.montant) return j; return null; } // premier jour (pas d'une semaine) où le total atteint le montant ; null = jamais
  function fin(rev) { var m = 0; rev.scenarios.forEach(function (s) { s.sources.forEach(function (x) { (x.pts || []).forEach(function (p) { m = Math.max(m, p[0]); }); if (x.decl != null) m = Math.max(m, x.decl); }); }); rev.cibles.forEach(function (c) { m = Math.max(m, c.jour); }); return m; }
  function resoudre(rev, src, k, jour, V, today) { // « Pour atteindre V en ce mois, quelle variable ajuster ? » : la valeur que prendrait la variable k pour que la formule vaille V (par semaine) au jour demandé ; ok = dans les bornes de la variable
    var v = varsDe(rev, src), t = Math.max(0, (jour - today) / MOIS_J), g = 1 + v.g / 100, A = V * SEM, nv;
    if (k === 'clients') nv = (A + v.couts) / (v.prix * Math.pow(g, t));
    else if (k === 'prix') nv = (A + v.couts) / (v.clients * Math.pow(g, t));
    else if (k === 'couts') nv = v.clients * Math.pow(g, t) * v.prix - A;
    else { var q = (A + v.couts) / (v.clients * v.prix); nv = t > 0 && q > 0 ? (Math.pow(q, 1 / t) - 1) * 100 : NaN; }
    var d = VARS[k], st = d[3] < 1 ? d[3] : 1, ok = isFinite(nv) && nv >= d[1] && nv <= d[2]; if (ok) nv = Math.round(nv / st) * st;
    return { ancien: v[k], nouveau: ok ? nv : null, ok: ok };
  }
  function pasZoom(spanJ) { return spanJ > 730 ? 91 : spanJ > 240 ? 30 : 7; } // le pas des points suit le zoom horizontal : large = trimestres, moyen = mois, serré = semaines
  function poser(src, ancien, jour, v) { // un point glissé : il quitte son jour d'origine (s'il en avait un) et se pose au jour voulu (jamais deux au même jour)
    var p = (src.pts || []).filter(function (q) { return q[0] !== ancien && q[0] !== jour; });
    p.push([jour, Math.round(v / 10) * 10]); p.sort(function (a, b) { return a[0] - b[0]; }); src.pts = p.slice(0, MAX_PTS); return src;
  }
  function nouvelId(liste, pre) { var n = 1; while (liste.some(function (x) { return x.id === pre + n; })) n++; return pre + n; }
  function copie(rev, i) { var o = JSON.parse(JSON.stringify(rev.scenarios[i])); o.id = nouvelId(rev.scenarios, 's'); o.nom = ''; return o; }
  function nettoyer(r) { // valide un bloc venu de l'écran ou de Noèsis : formes, bornes, longueurs ; rien d'autre n'est gardé
    var o = vide(); o.scenarios = []; if (!r || typeof r !== 'object') return o; o.unite = r.unite === 'h' ? 'h' : '$';
    var txt = function (s, n) { return String(s == null ? '' : s).trim().slice(0, n); };
    (Array.isArray(r.scenarios) ? r.scenarios : []).slice(0, MAX_SC).forEach(function (s, i) {
      var sc = { id: txt(s && s.id, 12) || 's' + (i + 1), nom: txt(s && s.nom, 40), sources: [] };
      (Array.isArray(s && s.sources) ? s.sources : []).slice(0, MAX_SRC).forEach(function (x, k) {
        if (!x || typeof x !== 'object') return;
        var q = { id: txt(x.id, 12) || 'x' + (k + 1), nom: txt(x.nom, 40), act: x.act == null || x.act === '' ? null : txt(x.act, 40) }; if (q.act != null && x.cat) q.cat = txt(x.cat, 40); // cat : pôle ou secteur de l'activité
        if (x.f) { q.f = 1; var ov = {}; Object.keys(VARS).forEach(function (kk) { if (x.ov && x.ov[kk] != null && isFinite(Number(x.ov[kk]))) ov[kk] = Math.max(VARS[kk][1], Math.min(VARS[kk][2], Number(x.ov[kk]))); }); if (Object.keys(ov).length) q.ov = ov; var lc = []; (Array.isArray(x.loc) ? x.loc : []).slice(0, MAX_LOC).forEach(function (e) { if (!e || !isFinite(Number(e.j))) return; var o2 = {}; Object.keys(VARS).forEach(function (kk) { if (e.ov && e.ov[kk] != null && isFinite(Number(e.ov[kk]))) o2[kk] = Math.max(VARS[kk][1], Math.min(VARS[kk][2], Number(e.ov[kk]))); }); if (Object.keys(o2).length) var le = { j: Math.round(Number(e.j)), w: Math.max(1, Math.min(400, Number(e.w) || 28)), ov: o2 }; if (e.man) le.man = 1; lc.push(le); }); if (lc.length) q.loc = lc; }
        else q.pts = (Array.isArray(x.pts) ? x.pts : []).slice(0, MAX_PTS).filter(function (p) { return Array.isArray(p) && isFinite(Number(p[0])) && isFinite(Number(p[1])); }).map(function (p) { return [Math.round(Number(p[0])), Number(p[1])]; }).sort(function (a, b) { return a[0] - b[0]; });
        if (x.decl != null && isFinite(Number(x.decl))) q.decl = Math.round(Number(x.decl));
        sc.sources.push(q);
      });
      o.scenarios.push(sc);
    });
    (Array.isArray(r.cibles) ? r.cibles : []).slice(0, MAX_CIB).forEach(function (c) { if (c && isFinite(Number(c.montant)) && isFinite(Number(c.jour))) o.cibles.push({ nom: txt(c.nom, 40), montant: Number(c.montant), jour: Math.round(Number(c.jour)) }); });
    var v = r.vars && typeof r.vars === 'object' ? r.vars : {};
    Object.keys(v).slice(0, 24).forEach(function (a) { var w = v[a], k = txt(a, 40); if (!k || !w || typeof w !== 'object') return; var z = {}; Object.keys(VARS).forEach(function (kk) { if (w[kk] != null && isFinite(Number(w[kk]))) z[kk] = Math.max(VARS[kk][1], Math.min(VARS[kk][2], Number(w[kk]))); }); if (Object.keys(z).length) o.vars[k] = z; });
    if (!o.scenarios.length) o.scenarios.push({ id: 's1', nom: '', sources: [] });
    return o;
  }
  return { MOIS_J: MOIS_J, SEM: SEM, VARS: VARS, MAX_SC: MAX_SC, MAX_SRC: MAX_SRC, MAX_CIB: MAX_CIB, vide: vide, varsDe: varsDe, points: points, valeur: valeur, total: total, atteint: atteint, fin: fin, pasZoom: pasZoom, resoudre: resoudre, poser: poser, fixer: fixer, locDe: locDe, locPoser: locPoser, formule: formule, copie: copie, nouvelId: nouvelId, nettoyer: nettoyer, cle: cle, declare: declare };
});
