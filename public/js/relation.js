/* Relation d'un modèle (23 déc. 2026) : une formule libre qui combine les variables V1, V2… du tableau (par ex. « V1 × V2 × (1 − V3) »).
   UN SEUL analyseur, partagé par le serveur (require) et par l'écran (TMT.relation) : jamais eval ni Function. Le texte est découpé en jetons CONNUS seulement
   (nombres, V<n>, t, + − × ÷ ^ %, parenthèses, √ sin cos tan ln log, π e), puis lu par descente récursive. Tout autre mot (alert, constructor, __proto__…) est refusé.
   Un « % » compte comme une fraction (10 % = 0,1). Les angles sont en radians. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.TMT = root.TMT || {}; root.TMT.relation = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var A = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); }, MAX_LONG = 240, MAX_PROF = 24, FONCTIONS = { sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10, sqrt: Math.sqrt };
  function erreur(msg) { var e = new Error(msg); e.rel = true; return e; }

  function jetons(txt) {
    var s = String(txt == null ? '' : txt), out = [], i = 0, m;
    while (i < s.length) {
      var c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if ((m = /^(\d+([.,]\d+)?|[.,]\d+)/.exec(s.slice(i)))) { out.push({ t: 'num', v: parseFloat(m[0].replace(',', '.')) }); i += m[0].length; continue; }
      if ((m = /^[A-Za-zÀ-ÖØ-öø-ÿ_]+\d*/.exec(s.slice(i)))) { // un mot entier : variable V<n>, fonction ou constante connues, sinon refusé
        var w = m[0], lw = w.toLowerCase(), v = /^[Vv](\d+)$/.exec(w);
        if (v) out.push({ t: 'var', i: parseInt(v[1], 10) });
        else if (A(FONCTIONS, lw) && lw !== 'sqrt' && /^\s*\(/.test(s.slice(i + w.length))) out.push({ t: 'fn', f: lw });
        else if (lw === 't') out.push({ t: 'tps' }); // t = le temps écoulé, en périodes de la fréquence du graphique (nombre ≥ 0, fourni par l'appelant)
        else if (lw === 'e') out.push({ t: 'num', v: Math.E });
        else if (lw === 'pi') out.push({ t: 'num', v: Math.PI });
        else throw erreur('Mot inconnu : « ' + w.slice(0, 12) + ' »');
        i += w.length; continue;
      }
      if (c === 'π') { out.push({ t: 'num', v: Math.PI }); i++; continue; }
      if (c === '√') { out.push({ t: 'fn', f: 'sqrt' }); i++; continue; }
      if (c === '×' || c === '*') { out.push({ t: 'op', o: '*' }); i++; continue; }
      if (c === '÷' || c === '/') { out.push({ t: 'op', o: '/' }); i++; continue; }
      if (c === '−' || c === '-' || c === '–') { out.push({ t: 'op', o: '-' }); i++; continue; }
      if (c === '+') { out.push({ t: 'op', o: '+' }); i++; continue; }
      if (c === '^') { out.push({ t: 'op', o: '^' }); i++; continue; }
      if (c === '%') { out.push({ t: 'pct' }); i++; continue; }
      if (c === '(') { out.push({ t: '(' }); i++; continue; }
      if (c === ')') { out.push({ t: ')' }); i++; continue; }
      throw erreur('Caractère inconnu : « ' + c + ' »');
    }
    return out;
  }

  // Lecture par descente récursive. Renvoie { ast } ou { erreur }. nVars : nombre de variables du tableau (V1…Vn permis).
  function lire(txt, nVars) {
    var s = String(txt == null ? '' : txt);
    if (!s.trim()) return { erreur: 'Relation vide' };
    if (s.length > MAX_LONG) return { erreur: 'Relation trop longue' };
    try {
      var tk = jetons(s), p = 0, prof = 0;
      var suiv = function () { return tk[p]; };
      var estOp = function (t) { return t && t.t === 'op'; };
      function expr() { var a = terme(); while (estOp(suiv()) && (suiv().o === '+' || suiv().o === '-')) { var o = tk[p++].o; a = { t: o, a: a, b: terme() }; } return a; }
      function terme() { var a = unaire(); while (estOp(suiv()) && (suiv().o === '*' || suiv().o === '/')) { var o = tk[p++].o; a = { t: o, a: a, b: unaire() }; } return a; }
      function unaire() { if (estOp(suiv()) && suiv().o === '-') { p++; return { t: 'neg', a: puissance() }; } return puissance(); }
      function puissance() { var a = suffixe(); if (estOp(suiv()) && suiv().o === '^') { p++; var b = unaire(); a = { t: '^', a: a, b: b }; } return a; }
      function suffixe() { var a = primaire(); while (suiv() && suiv().t === 'pct') { p++; a = { t: 'pct', a: a }; } return a; }
      function primaire() {
        var t = tk[p];
        if (!t) throw erreur('Relation incomplète');
        if (t.t === 'num') { p++; return { t: 'num', v: t.v }; }
        if (t.t === 'tps') { p++; return { t: 'tps' }; }
        if (t.t === 'var') { p++; if (!(t.i >= 1 && t.i <= nVars)) throw erreur('La variable V' + t.i + ' n’existe pas'); return { t: 'var', i: t.i }; }
        if (t.t === 'fn') {
          p++; var u = tk[p];
          if (u && u.t === '(') { p++; if (++prof > MAX_PROF) throw erreur('Trop de parenthèses'); var a = expr(); if (!tk[p] || tk[p].t !== ')') throw erreur('Parenthèse non fermée'); p++; prof--; return { t: 'fn', f: t.f, a: a }; }
          if (t.f === 'sqrt') return { t: 'fn', f: 'sqrt', a: unaire() }; // √ suivi directement d'un nombre ou d'une variable
          throw erreur('Parenthèse attendue après ' + t.f);
        }
        if (t.t === '(') { p++; if (++prof > MAX_PROF) throw erreur('Trop de parenthèses'); var b = expr(); if (!tk[p] || tk[p].t !== ')') throw erreur('Parenthèse non fermée'); p++; prof--; return b; }
        if (t.t === ')') throw erreur('Parenthèse fermante en trop');
        if (t.t === 'op') throw erreur('Opérateur en double ou mal placé');
        throw erreur('Relation incomplète');
      }
      var ast = expr();
      if (p < tk.length) { var r = tk[p]; throw erreur(r.t === ')' ? 'Parenthèse fermante en trop' : r.t === 'op' ? 'Opérateur en double ou mal placé' : 'Il manque un opérateur'); }
      return { ast: ast };
    } catch (e) { if (e && e.rel) return { erreur: e.message }; throw e; }
  }

  var TPS = 0; // valeur de t pendant UN calcul (synchrone, jamais partagée entre deux calculs)
  function ev(n, val) {
    switch (n.t) {
      case 'num': return n.v;
      case 'tps': return TPS;
      case 'var': { var x = val(n.i); if (x == null || !isFinite(x)) throw erreur('V' + n.i + ' n’a pas de valeur'); return x; }
      case 'neg': return -ev(n.a, val);
      case 'pct': return ev(n.a, val) / 100;
      case '+': return ev(n.a, val) + ev(n.b, val);
      case '-': return ev(n.a, val) - ev(n.b, val);
      case '*': return ev(n.a, val) * ev(n.b, val);
      case '/': { var d = ev(n.b, val); if (d === 0) throw erreur('Division par zéro'); return ev(n.a, val) / d; }
      case '^': return Math.pow(ev(n.a, val), ev(n.b, val));
      case 'fn': return FONCTIONS[n.f](ev(n.a, val));
    }
    throw erreur('Relation incomplète');
  }
  // Calcule la relation : val(i) donne la valeur de Vi (un % déjà en fraction). Renvoie { v } ou { erreur }.
  function calculer(txt, nVars, val, t) {
    var r = lire(txt, nVars); if (r.erreur) return r;
    var tt = t == null ? 0 : Number(t); if (!isFinite(tt) || tt < 0) return { erreur: 'Le temps t doit être un nombre positif' };
    TPS = tt;
    try { var v = ev(r.ast, val); if (!isFinite(v)) return { erreur: 'Résultat non fini' }; return { v: v }; }
    catch (e) { if (e && e.rel) return { erreur: e.message }; throw e; }
  }
  // Validation à la saisie : lecture seule (syntaxe et variables) ; les valeurs, elles, se vérifient avec calculer().
  function valider(txt, nVars) { var r = lire(txt, nVars); return r.erreur ? { ok: false, erreur: r.erreur } : { ok: true }; }

  // Unité de la relation, quand elle se calcule : unités de base heures, minutes, jours, $ ; les décomptes (tâches, clients, personnes, nombre) et % n'ont pas de dimension.
  var SANS = { '%': 1, 'tâches': 1, clients: 1, personnes: 1, nombre: 1, '': 1 }, BASE = { heures: 1, minutes: 1, jours: 1, '$': 1 };
  function dimDe(u) { var k = String(u == null ? '' : u); if (A(SANS, k)) return {}; if (A(BASE, k)) { var d = {}; d[k] = 1; return d; } return null; }
  function mul(a, b, s) { if (!a || !b) return null; var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) { o[k] = (o[k] || 0) + s * b[k]; if (!o[k]) delete o[k]; } return o; }
  function egal(a, b) { var k, n = 0; for (k in a) { n++; if (a[k] !== b[k]) return false; } for (k in b) n--; return n === 0; }
  function constant(n) { if (n.t === 'num') return n.v; if (n.t === 'neg') { var x = constant(n.a); return x == null ? null : -x; } return null; }
  function dimAst(n, dims) {
    switch (n.t) {
      case 'num': case 'tps': return {};
      case 'var': return dimDe(dims[n.i - 1]);
      case 'neg': case 'pct': return dimAst(n.a, dims);
      case '+': case '-': { var a = dimAst(n.a, dims), b = dimAst(n.b, dims); return a && b && egal(a, b) ? a : null; }
      case '*': return mul(dimAst(n.a, dims), dimAst(n.b, dims), 1);
      case '/': return mul(dimAst(n.a, dims), dimAst(n.b, dims), -1);
      case '^': { var e = constant(n.b), d = dimAst(n.a, dims); if (!d) return null; if (!Object.keys(d).length) return {}; if (e == null || Math.round(e) !== e) return null; var o = {}; for (var k in d) o[k] = d[k] * e; return o; }
      case 'fn': { var f = dimAst(n.a, dims); if (!f) return null; if (n.f === 'sqrt') { var r = {}; for (var q in f) { if (f[q] % 2) return null; r[q] = f[q] / 2; } return r; } return Object.keys(f).length ? null : {}; }
    }
    return null;
  }
  // unites : l'unité de chaque variable (V1 = unites[0]…). Renvoie { dim } (dimension) ou null si l'unité ne se calcule pas.
  function uniteDe(txt, nVars, unites) { var r = lire(txt, nVars); if (r.erreur) return null; var d = dimAst(r.ast, unites || []); return d ? { dim: d } : null; }
  function memeUnite(dim, uniteY) { var y = dimDe(uniteY); return !!y && egal(dim, y); }
  function libelle(dim) { var k = Object.keys(dim); return k.length ? k.map(function (x) { return x + (dim[x] !== 1 ? '^' + dim[x] : ''); }).join(' × ') : 'sans unité'; }

  // Retire la variable k (1-based) de la relation et renumérote les suivantes ; renvoie le nouveau texte. Le jeton et l'opérateur voisin disparaissent ; les parenthèses vides aussi.
  function retirer(txt, k) {
    var s = String(txt == null ? '' : txt), re = /[Vv](\d+)/g, m, parts = [], last = 0, pos = null;
    while ((m = re.exec(s))) { parts.push({ a: m.index, b: m.index + m[0].length, n: parseInt(m[1], 10) }); }
    var out = '', cur = 0, drop = [];
    parts.forEach(function (x) { if (x.n === k) drop.push(x); });
    drop.slice().reverse().forEach(function (x) { // du dernier au premier : l'opérateur avant, sinon celui après
      var before = s.slice(0, x.a), after = s.slice(x.b), mb = /([×÷*\/+\-−–^]\s*)$/.exec(before), ma = /^(\s*[×÷*\/+\-−–^])/.exec(after);
      if (mb) { s = before.slice(0, before.length - mb[1].length) + after; } else if (ma) { s = before + after.slice(ma[1].length); } else { s = before + after; }
    });
    s = s.replace(/[Vv](\d+)/g, function (all, n) { n = parseInt(n, 10); return 'V' + (n > k ? n - 1 : n); });
    for (var g = 0; g < 8 && /\(\s*\)/.test(s); g++) s = s.replace(/\(\s*\)/g, '');
    s = s.replace(/\s+\)/g, ')').replace(/\(\s+/g, '(').replace(/\s{2,}/g, ' ').trim();
    return s.replace(/\s*[×÷*\/+\-−–^]$/, '').replace(/^[×÷*\/+^]\s*/, '').trim(); // plus d'opérateur qui pend au début ou à la fin
  }
  // Permute les numéros (glisser-déposer des variables) : carte[ancien - 1] = nouveau numéro (1-based).
  function renumeroter(txt, carte) { return String(txt == null ? '' : txt).replace(/[Vv](\d+)/g, function (all, n) { var q = carte[parseInt(n, 10) - 1]; return 'V' + (q || n); }); }
  // Relation par défaut des anciens modèles : somme des variables (« V1 + V2 »), ou « V1 » s'il n'y en a qu'une.
  function parDefaut(n) { var t = []; for (var i = 1; i <= Math.max(1, n); i++) t.push('V' + i); return t.join(' + '); }

  return { lire: lire, calculer: calculer, valider: valider, uniteDe: uniteDe, memeUnite: memeUnite, libelle: libelle, dimDe: dimDe, retirer: retirer, renumeroter: renumeroter, parDefaut: parDefaut, jetons: jetons };
});
