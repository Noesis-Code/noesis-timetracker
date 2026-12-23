/* « Simulation boucle » (22 déc. 2026, Émilien) : calcul d'un modèle du Graphique, mois par mois, d'après le Sheet « Offre long terme 10 ans » · onglet « Simulation boucle ».
   Un modèle = des variables sur mesure { nom, formule }. La formule est un nombre ou une expression : + − × ÷, parenthèses, %, ARRONDI(x;n), MIN(a;b), MAX(a;b), et les noms des variables.
   Le nom d'une AUTRE variable = sa valeur du mois courant ; le nom de la variable ELLE-MÊME = sa valeur du mois précédent (0 au premier mois) : c'est la boucle.
   Un seul fichier, utilisé par le navigateur (tracé immédiat) et par le serveur (validation, Noèsis). Aucune date, aucune valeur imposée. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.TMT = root.TMT || {}).boucle = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAX_VARIABLES = 60, MAX_FORMULE = 300, MOIS = 18, MOIS_MAX = 360;

  function norm(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/\u2212/g, '-').replace(/\s+/g, ' ').trim(); }
  var isAlnum = function (c) { return !!c && /[a-z0-9_]/.test(c); };
  var FONCTIONS = { arrondi: 'round', round: 'round', min: 'min', max: 'max', si: 'if', if: 'if' };

  function arrondi(x, n) { var k = Math.pow(10, n || 0), s = x < 0 ? -1 : 1; return s * Math.round(Math.abs(x) * k + 1e-9) / k; } // comme le tableur : la moitié s'arrondit vers l'extérieur

  // Compile une formule : { ast, refs:[noms normalisés] } ou { erreur }. names = noms normalisés des variables.
  function compiler(formule, names) {
    var e = norm(formule), i = 0, refs = [], sorted = names.slice().sort(function (a, b) { return b.length - a.length; });
    if (!e) return { erreur: 'Formule vide.' };
    if (e.length > MAX_FORMULE) return { erreur: 'Formule trop longue.' };
    function ws() { while (e[i] === ' ') i++; }
    function fail(m) { var x = new Error(m); x.bad = true; throw x; }
    function expr() { // comparaison (> < >= <= =) : 1 si vraie, 0 sinon ; sert dans SI(condition; alors; sinon)
      var a = add(); ws();
      var m = /^(>=|<=|>|<|=)/.exec(e.slice(i));
      if (m) { i += m[0].length; a = { t: m[0], a: a, b: add() }; }
      return a;
    }
    function add() {
      var a = term(); ws();
      while (e[i] === '+' || e[i] === '-') { var op = e[i++], b = term(); a = { t: op, a: a, b: b }; ws(); }
      return a;
    }
    function term() {
      var a = unary(); ws();
      while (e[i] === '*' || e[i] === '\u00d7' || e[i] === '/' || e[i] === '\u00f7') { var c = e[i++], op = (c === '*' || c === '\u00d7') ? '*' : '/', b = unary(); a = { t: op, a: a, b: b }; ws(); }
      return a;
    }
    function unary() { ws(); if (e[i] === '-') { i++; return { t: 'neg', a: unary() }; } if (e[i] === '+') { i++; return unary(); } return postfix(); }
    function postfix() { var a = primary(); ws(); while (e[i] === '%') { i++; a = { t: '%', a: a }; ws(); } return a; }
    function primary() {
      ws();
      if (i >= e.length) fail('Formule incomplète.');
      if (e[i] === '(') { i++; var a = expr(); ws(); if (e[i] !== ')') fail('Parenthèse fermante manquante.'); i++; return a; }
      var k, m;
      if (/^mois(?![a-z0-9_])/.test(e.slice(i)) && names.indexOf('mois') < 0) { i += 4; return { t: 'mois' }; } // « mois » = le numéro du mois (1, 2, 3…), sauf si la personne a sa propre variable de ce nom
      for (k = 0; k < sorted.length; k++) { // nom de variable : le plus long d'abord
        var n = sorted[k]; if (!n || e.substr(i, n.length) !== n || isAlnum(e[i + n.length])) continue;
        if (isAlnum(e[i - 1]) && isAlnum(n[0])) continue;
        i += n.length; if (refs.indexOf(n) < 0) refs.push(n); return { t: 'var', n: n };
      }
      m = /^[a-z]+(?= ?\()/.exec(e.slice(i));
      if (m && FONCTIONS[m[0]]) {
        var f = FONCTIONS[m[0]]; i += m[0].length; ws(); i++; var args = []; ws();
        if (e[i] !== ')') { for (;;) { args.push(expr()); ws(); if (e[i] === ';') { i++; continue; } break; } }
        ws(); if (e[i] !== ')') fail('Parenthèse fermante manquante.'); i++;
        if (f === 'if' && args.length !== 3) fail('SI(condition; alors; sinon) attend 3 éléments.');
        if (f === 'round' && (args.length < 1 || args.length > 2)) fail('ARRONDI(valeur;décimales) attend 1 ou 2 éléments.');
        if ((f === 'min' || f === 'max') && args.length < 1) fail(m[0].toUpperCase() + ' attend au moins une valeur.');
        return { t: 'fn', f: f, args: args };
      }
      m = /^\d+([.,]\d+)?|^[.,]\d+/.exec(e.slice(i));
      if (m) { i += m[0].length; return { t: 'num', v: parseFloat(m[0].replace(',', '.')) }; }
      m = /^[^\s+\-*\/()%;<>=\u00d7\u00f7]+(?: [^\s+\-*\/()%;<>=\u00d7\u00f7]+)*/.exec(e.slice(i));
      fail('Nom inconnu : « ' + (m ? m[0].split(' ').slice(0, 3).join(' ') : e[i]) + ' ».');
    }
    try { var ast = expr(); ws(); if (i < e.length) fail('Je ne comprends pas « ' + e.slice(i, i + 12) + ' ».'); return { ast: ast, refs: refs }; }
    catch (x) { if (x && x.bad) return { erreur: x.message }; throw x; }
  }

  function ev(n, cur, prev, self) {
    switch (n.t) {
      case 'num': return n.v;
      case 'var': return n.n === self ? prev[n.n] : cur[n.n];
      case 'mois': return cur.__m;
      case '>': return ev(n.a, cur, prev, self) > ev(n.b, cur, prev, self) ? 1 : 0;
      case '<': return ev(n.a, cur, prev, self) < ev(n.b, cur, prev, self) ? 1 : 0;
      case '>=': return ev(n.a, cur, prev, self) >= ev(n.b, cur, prev, self) ? 1 : 0;
      case '<=': return ev(n.a, cur, prev, self) <= ev(n.b, cur, prev, self) ? 1 : 0;
      case '=': return Math.abs(ev(n.a, cur, prev, self) - ev(n.b, cur, prev, self)) < 1e-9 ? 1 : 0;
      case 'neg': return -ev(n.a, cur, prev, self);
      case '%': return ev(n.a, cur, prev, self) / 100;
      case '+': return ev(n.a, cur, prev, self) + ev(n.b, cur, prev, self);
      case '-': return ev(n.a, cur, prev, self) - ev(n.b, cur, prev, self);
      case '*': return ev(n.a, cur, prev, self) * ev(n.b, cur, prev, self);
      case '/': var d = ev(n.b, cur, prev, self); return d === 0 ? NaN : ev(n.a, cur, prev, self) / d;
      case 'fn':
        if (n.f === 'if') return ev(n.args[0], cur, prev, self) ? ev(n.args[1], cur, prev, self) : ev(n.args[2], cur, prev, self);
        var v = n.args.map(function (a) { return ev(a, cur, prev, self); });
        if (n.f === 'round') return arrondi(v[0], v[1]);
        return n.f === 'min' ? Math.min.apply(null, v) : Math.max.apply(null, v);
    }
    return NaN;
  }

  // calculer(variables, { mois }) → { mois, series: { nom: [valeur|null × mois] }, erreurs: { nom: message } }
  function calculer(variables, opts) {
    var N = Math.max(1, Math.min(MOIS_MAX, Math.round(Number(opts && opts.mois) || MOIS)));
    var vars = (variables || []).filter(function (v) { return v && String(v.nom || '').trim(); }).slice(0, MAX_VARIABLES);
    var res = { mois: N, series: {}, erreurs: {} }, byNorm = {}, names = [];
    vars.forEach(function (v) {
      var k = norm(v.nom);
      if (byNorm[k]) { res.erreurs[v.nom] = 'Ce nom est déjà utilisé.'; return; }
      byNorm[k] = { nom: v.nom, formule: v.formule }; names.push(k);
    });
    names.forEach(function (k) {
      var b = byNorm[k], c = String(b.formule == null ? '' : b.formule).trim() ? compiler(b.formule, names) : { ast: { t: 'num', v: NaN }, refs: [], vide: true }; // formule vide = valeur à renseigner (analyse) : pas une erreur, la courbe reste vide
      if (c.vide) b.vide = true;
      if (c.erreur) { res.erreurs[b.nom] = c.erreur; b.ko = true; } else { b.ast = c.ast; b.deps = c.refs.filter(function (r) { return r !== k; }); }
    });
    var ordre = [], etat = {};
    function visite(k, pile) { // ordre de calcul dans un même mois ; deux variables qui se demandent l'une l'autre = erreur
      if (etat[k] === 2) return true;
      if (etat[k] === 1) { pile.slice(pile.indexOf(k)).forEach(function (x) { if (!byNorm[x].ko) { byNorm[x].ko = true; res.erreurs[byNorm[x].nom] = 'Cette variable dépend de ' + (x === k && pile.length - pile.indexOf(k) === 1 ? 'elle-même' : 'une variable qui dépend d’elle') + ' dans le même mois.'; } }); return false; }
      var b = byNorm[k]; if (b.ko) { etat[k] = 2; return true; }
      etat[k] = 1; pile.push(k);
      b.deps.forEach(function (d) { if (byNorm[d] && !byNorm[d].ko) visite(d, pile); else if (byNorm[d] && byNorm[d].ko && !b.ko) { b.ko = true; res.erreurs[b.nom] = 'Dépend de « ' + byNorm[d].nom + ' », qui a une erreur.'; } });
      pile.pop(); etat[k] = 2; if (!b.ko) ordre.push(k); return true;
    }
    names.forEach(function (k) { visite(k, []); });
    ordre = ordre.filter(function (k) { return !byNorm[k].ko; }); // une boucle repérée après coup retire ses membres
    var prev = {}; names.forEach(function (k) { prev[k] = 0; res.series[byNorm[k].nom] = []; });
    for (var m = 0; m < N; m++) {
      var cur = { __m: m + 1 };
      ordre.forEach(function (k) { var x = ev(byNorm[k].ast, cur, prev, k); cur[k] = Number.isFinite(x) ? x : NaN; });
      names.forEach(function (k) { var ok = !byNorm[k].ko && Number.isFinite(cur[k]); res.series[byNorm[k].nom].push(ok ? cur[k] : null); prev[k] = ok ? cur[k] : NaN; });
    }
    names.forEach(function (k) { var s = res.series[byNorm[k].nom]; if (!byNorm[k].ko && !byNorm[k].vide && s.length && s.every(function (x) { return x === null; }) && !res.erreurs[byNorm[k].nom]) res.erreurs[byNorm[k].nom] = 'Le calcul ne donne pas de nombre (division par zéro ?).'; });
    return res;
  }

  // Dates des mois : le premier est le mois qui suit aujourd'hui (comme janvier 2027 dans le Sheet, écrit en décembre 2026).
  function dates(n, aujourdhui) {
    var t = aujourdhui ? new Date(aujourdhui + 'T00:00:00Z') : new Date(), y = t.getUTCFullYear(), mo = t.getUTCMonth() + 1, out = [];
    for (var i = 0; i < n; i++) { var yy = y + Math.floor((mo + i) / 12), mm = (mo + i) % 12 + 1; out.push(yy + '-' + (mm < 10 ? '0' : '') + mm + '-01'); }
    return out;
  }
  // Variable tracée : celle choisie, sinon la dernière (le résultat). null si aucune.
  function tracee(sc) {
    var vs = ((sc && sc.donnees && sc.donnees.variables) || []).filter(function (v) { return v && String(v.nom || '').trim(); });
    if (!vs.length) return null;
    var t = sc.donnees.trace && vs.filter(function (v) { return norm(v.nom) === norm(sc.donnees.trace); })[0];
    return (t || vs[vs.length - 1]).nom;
  }
  // Premier mois où la courbe tracée atteint le seuil : { i, date } ou null (seuil absent, jamais atteint).
  function atteint(sc, calc) {
    var d = (sc && sc.donnees) || {}, seuil = Number(d.seuil), nom = tracee(sc), s = nom && calc && calc.series[nom];
    if (!s || d.seuil == null || d.seuil === '' || !Number.isFinite(seuil)) return null;
    for (var k = 0; k < s.length; k++) if (s[k] != null && s[k] >= seuil) return { i: k + 1, date: dates(s.length)[k] };
    return null;
  }
  // Vérifie un modèle : renvoie le premier message d'erreur « Variable : message » ou null.
  function verifier(variables, opts) {
    var r = calculer(variables, opts), k = Object.keys(r.erreurs)[0];
    return k ? '« ' + k + ' » : ' + r.erreurs[k] : null;
  }

  // Exemple du Sheet « Simulation boucle » (hypothèses du Sheet, chiffres inventés à remplacer) : sert de test et d'exemple à Noèsis.
  var EXEMPLE_NOESIS = [
    { nom: 'Nouveaux partenaires par mois', formule: '5' },
    { nom: 'Nouveaux clients par partenaire actif', formule: '5' },
    { nom: 'Maximum de clients par partenaire', formule: '100' },
    { nom: 'Prix d\u2019Expansion', formule: '20' },
    { nom: 'Part Expansion', formule: '5%' },
    { nom: 'Part qui achète un service', formule: '40%' },
    { nom: 'Dépense moyenne par acheteur', formule: '50' },
    { nom: 'Commission', formule: '2%' },
    { nom: 'Départ des partenaires', formule: '3%' },
    { nom: 'Départ des clients', formule: '5%' },
    { nom: 'Marge', formule: '70%' },
    { nom: 'Cible par semaine', formule: '800' },
    { nom: 'Partenaires actifs', formule: 'ARRONDI(Partenaires actifs \u00d7 (1 \u2212 Départ des partenaires) + Nouveaux partenaires par mois; 0)' },
    { nom: 'Clients actifs', formule: 'MIN(Partenaires actifs \u00d7 Maximum de clients par partenaire; ARRONDI(Clients actifs \u00d7 (1 \u2212 Départ des clients) + Partenaires actifs \u00d7 Nouveaux clients par partenaire actif; 0))' },
    { nom: 'Abonnés Expansion', formule: 'ARRONDI(Clients actifs \u00d7 Part Expansion; 0)' },
    { nom: 'Acheteurs de services', formule: 'ARRONDI(Clients actifs \u00d7 Part qui achète un service; 0)' },
    { nom: 'Revenu abonnements', formule: 'Abonnés Expansion \u00d7 Prix d\u2019Expansion' },
    { nom: 'Commissions', formule: 'Acheteurs de services \u00d7 Dépense moyenne par acheteur \u00d7 Commission' },
    { nom: 'Revenu total', formule: 'Revenu abonnements + Commissions' },
    { nom: 'Bénéfice par semaine', formule: 'ARRONDI(Revenu total \u00d7 Marge \u00d7 12 \u00f7 52; 0)' }
  ];

  // Exemple de finances personnelles (chiffres inventés, à remplacer) : capital qui rend un %, shifts qui diminuent, Noèsis qui monte.
  var EXEMPLE_FINANCES = [
    { nom: 'Capital de départ', formule: '50000' },
    { nom: 'Rendement par an', formule: '7%' },
    { nom: 'Taux horaire des shifts', formule: '25' },
    { nom: 'Taux horaire de Noèsis', formule: '40' },
    { nom: 'Dépenses par mois', formule: '3000' },
    { nom: 'Heures par semaine sur les shifts', formule: 'SI(mois = 1; 35; MAX(0; Heures par semaine sur les shifts \u2212 0,5))' },
    { nom: 'Heures par semaine sur Noèsis', formule: 'SI(mois = 1; 5; MIN(40; Heures par semaine sur Noèsis + 0,5))' },
    { nom: 'Revenu des shifts par mois', formule: 'Heures par semaine sur les shifts \u00d7 Taux horaire des shifts \u00d7 52 \u00f7 12' },
    { nom: 'Revenu de Noèsis par mois', formule: 'Heures par semaine sur Noèsis \u00d7 Taux horaire de Noèsis \u00d7 52 \u00f7 12' },
    { nom: 'Capital', formule: 'SI(mois = 1; Capital de départ; Capital \u00d7 (1 + Rendement par an \u00f7 12)) + Revenu des shifts par mois + Revenu de Noèsis par mois \u2212 Dépenses par mois' }
  ];
  return { atteint: atteint, EXEMPLE_FINANCES: EXEMPLE_FINANCES, calculer: calculer, compiler: compiler, dates: dates, tracee: tracee, verifier: verifier, norm: norm, EXEMPLE_NOESIS: EXEMPLE_NOESIS, MAX_VARIABLES: MAX_VARIABLES, MOIS: MOIS };
});
