/* Éditeur UNIQUE d'un MODÈLE du Graphique (« Simulation boucle », 22 déc. 2026) : un nom, une courbe tracée, des variables { nom, formule } — aucune date — et jusqu'à 3 SCÉNARIOS (Prudent / Réaliste / Ambitieux) qui imposent chacun leurs nombres aux variables numériques.
   Utilisé par la Bibliothèque du Graphique (objectifs-temps.js) (objectifs-temps.js) : jamais recopié (R29).
   Le calcul est dans boucle.js ; chaque frappe recalcule et appelle onChange (le Graphique se redessine tout de suite). */
(function () {
  'use strict';
  var TMT = window.TMT || (window.TMT = {});
  var tr = function (s) { return (typeof TMT.tr === 'function') ? TMT.tr(s) : s; };
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function nb(v) { return Number(v).toLocaleString('fr-CA', { maximumFractionDigits: 2 }); }

  var NOMS = ['Prudent', 'Réaliste', 'Ambitieux']; // les 3 scénarios d'un modèle, dans cet ordre
  var ETIQ = { Prudent: 'Bas', 'Réaliste': 'Moyen', Ambitieux: 'Haut' }; // mots affichés des 3 scénarios (R5 : mêmes mots partout) ; les noms enregistrés ne changent pas
  function etiq(n) { return tr(ETIQ[n] || n); }
    // Unité du MODÈLE (23 déc. 2026) : UNE seule, exacte, choisie dans un menu groupé (Temps, Argent, Nombre) ; l'abscisse est toujours le temps, réglé par la fréquence du graphique. Enregistrée dans donnees.unites = { y: { t, u } }.
  var TYPES = [['heure', 'Temps', ['heures', 'minutes', 'jours'], 'temps'], ['devise', 'Argent', ['$'], 'capital'], ['nombre', 'Nombre', ['%', 'tâches', 'pers.'], null]];
  function voletDe(v) { return (v && v.src && v.src.d) || 'autre'; }
  function typeDe(t) { return TYPES.filter(function (x) { return x[0] === t; })[0] || null; }
  var ANC = { h: 'heures', min: 'minutes', j: 'jours', clients: 'pers.', personnes: 'pers.' }; // anciens libellés relus comme les nouveaux (« pers. » = des individus) ; valeurs jamais touchées // anciennes unités abrégées, lues comme les nouvelles
  function uniteDe(m) { var u = m && m.donnees && m.donnees.unites && m.donnees.unites.y; if (!u || !u.t || !u.u) return null; var n = ANC[u.u] || u.u, ty = typeDe(u.t); return ty && ty[2].indexOf(n) >= 0 ? { t: u.t, u: n } : null; }
  // Fréquence de base du modèle (J jour, S semaine, P période de 28 j, M mois, A année) : toute valeur « flux » (revenus, dépenses…) s'exprime « par <base> » ; t de la relation = nombre de pas de la base. Sans choix : le mois.
  var BASE_J = { J: 1, S: 7, P: 28, M: 30.4375, A: 365.25 }, BASE_NOM = { J: 'Jour', S: 'Semaine', P: 'Période', M: 'Mois', A: 'Année' }, BASE_LAB = { J: 'jour', S: 'sem.', P: 'pér.', M: 'mois', A: 'an' };
  function baseDe(m) { var b = m && m.donnees && m.donnees.base; return BASE_J[b] ? b : 'M'; }
  function facteur(base, aff) { return BASE_J[aff || base] / BASE_J[base]; } // combien de pas de la base dans un pas de la fréquence affichée
  function resFlux(m) { var u = uniteDe(m); return !!(u && u.t === 'devise' && !(m.donnees && m.donnees.stock)); } // le résultat en $ est un flux (par pas) ; un stock ne se convertit pas
  function nature(m, v) { if (v && v.flux === true) return 'flux'; if (v && v.flux === false) return 'stock'; var u = uniteVar(m, v); return u === '%' ? 'taux' : u === '$' ? 'flux' : 'stock'; }
  function conv(nat, k, y) { return y == null || k === 1 ? y : nat === 'flux' ? y * k : nat === 'taux' ? (Math.pow(1 + y / 100, k) - 1) * 100 : y; } // flux : × k ; taux par période : composé ; stock : inchangé
  function uniteAff(m, aff) { var u = uniteNom(m); return u && resFlux(m) ? u + ' / ' + tr(BASE_LAB[aff || baseDe(m)]) : u; }
  function uniteVarAff(m, v, aff) { var u = uniteVar(m, v), nat = nature(m, v); return u && (nat === 'flux' || nat === 'taux') ? u + ' / ' + tr(BASE_LAB[aff || baseDe(m)]) : u; }
  function uniteNom(m) { var u = uniteDe(m); return u ? u.u : ''; } // étiquette de l'axe Y du graphique et unité des valeurs
  function vide() { return { id: null, nom: '', donnees: { base: 'P', variables: [], scenarios: NOMS.map(function (n) { return { nom: n, valeurs: {} }; }) } }; }
  var NUM = /^\s*-?\d+([.,]\d+)?\s*%?\s*$/; // une valeur numérique simple (formule sans calcul) : un scénario peut l'imposer
  function estNombre(f) { return NUM.test(String(f == null ? '' : f)); }
  function nombreDe(f) { return Number(String(f).replace('%', '').replace(',', '.')); }
  function unique(s) { return s.filter(function (x) { return x.nom === 'Réaliste'; })[0] || s[0]; } // UN seul scénario (28 déc. 2026) : « Moyen » (Réaliste) devient la valeur unique ; Bas et Haut restent enregistrés (jamais supprimés, S6) mais ne sont plus ni affichés ni utilisés
  function liste(m) { var s = m && m.donnees && m.donnees.scenarios; return s && s.length ? [unique(s)] : [{ nom: '', valeurs: {} }]; } // un modèle sans scénario (anciens) = un seul, sans nom
  // Le modèle vu par UN scénario : mêmes variables, les nombres imposés remplacent les formules numériques.
  // Clé d'une ligne dans les scénarios : son nom ; une 2e ligne de la même variable (autre date) s'écrit « nom#2 », etc.
  function cles(vs) { var seen = {}; return vs.map(function (v) { var n = String(v.nom || '').trim(), k = n.toLowerCase(); seen[k] = (seen[k] || 0) + 1; return seen[k] > 1 ? n + '#' + seen[k] : n; }); }
  function moisDe(iso) { var q = String(iso).split('-'), t = new Date(); return (+q[0] - t.getFullYear()) * 12 + (+q[1] - (t.getMonth() + 1)) + 1; } // mois n° 1 = le mois courant
  function vue(m, i) {
    var d = m.donnees || {}, sc = liste(m)[i] || liste(m)[0], vals = sc.valeurs || {}, dts = sc.dates || {}, vs = d.variables || [], ks = cles(vs), groupes = {}, ordre = [];
    vs.forEach(function (v, j) { var n = String(v.nom || '').trim(); if (!n) return; var g = n.toLowerCase(); if (!groupes[g]) { groupes[g] = []; ordre.push(g); } groupes[g].push({ v: v, k: ks[j] }); });
    var vars = [];
    ordre.forEach(function (g) {
      var rows = groupes[g], v0 = rows[0].v, vide0 = !String(v0.formule == null ? '' : v0.formule).trim(), segs = [];
      if (!vide0 && !estNombre(v0.formule) && rows.length === 1) { vars.push(v0); return; } // une variable à formule se calcule telle quelle
      rows.forEach(function (r) { var x = vals[r.k], f = String(r.v.formule == null ? '' : r.v.formule).trim(), txt = x != null && x !== '' ? x + (/%\s*$/.test(f) ? '%' : '') : (f && estNombre(f) ? f : null); if (txt != null) segs.push({ t: String(txt), d: dts[r.k] || '' }); });
      if (!segs.length) { if (!vide0 && !estNombre(v0.formule)) vars.push(v0); return; } // case vide = simple analyse
      var exc = v0.src && v0.src.k === 'exceptionnel'; segs.sort(function (p, q) { return p.d < q.d ? -1 : p.d > q.d ? 1 : 0; });
      var f;
      if (exc) f = segs.map(function (x) { return x.d ? 'SI(mois = ' + moisDe(x.d) + '; ' + x.t + '; 0)' : 'SI(mois = 1; ' + x.t + '; 0)'; }).join(' + '); // un montant exceptionnel arrive une seule fois, à sa date
      else { f = segs[0].d ? 'SI(mois >= ' + moisDe(segs[0].d) + '; ' + segs[0].t + '; 0)' : segs[0].t; for (var k = 1; k < segs.length; k++) f = 'SI(mois >= ' + moisDe(segs[k].d || segs[k - 1].d) + '; ' + segs[k].t + '; ' + f + ')'; } // une valeur vaut à partir de sa date ; une ligne plus tardive la remplace
      vars.push({ nom: v0.nom, enr: v0.enr, formule: f });
    });
    return { id: m.id, nom: m.nom, scenario: sc.nom || '', donnees: { variables: vars, trace: d.trace, mois: d.mois, seuil: d.seuil } };
  }
  function copie(m) { var c = JSON.parse(JSON.stringify(m)); c.id = null; c.nom = (c.nom || '') + ' ' + tr('(copie)'); delete c.updatedAt; return c; }
  // Corps envoyé au serveur : lignes vides retirées, rien d'autre.
  // ---- Relation (23 déc. 2026) : la formule libre qui combine les variables V1, V2… ; l'analyseur est UN seul code partagé avec le serveur (relation.js) ----
  var REL = function () { return TMT.relation; };
  function uniteVar(m, v) { if (v && v.unite) return ANC[v.unite] || String(v.unite); if (v && v.src) return v.src.d === 'temps' ? 'heures' : '$'; var y = uniteDe(m); return y ? y.u : ''; } // chaque variable garde SA PROPRE unité (celle de sa source ; sinon celle du modèle)
  var BID = 0;
  function badge(t) { // numéro VN : cellule violette dont le chiffre est un TROU (masque SVG : on voit le fond de la feuille à travers)
    var id = 'scBm' + (++BID), n = 'http://www.w3.org/2000/svg', sv = document.createElementNS(n, 'svg'); sv.setAttribute('class', 'scVb'); sv.setAttribute('width', '20'); sv.setAttribute('height', '16'); sv.setAttribute('viewBox', '0 0 20 16'); sv.setAttribute('aria-hidden', 'true');
    sv.innerHTML = '<mask id="' + id + '"><rect width="20" height="16" fill="#fff"/><text x="10" y="12" text-anchor="middle" font-size="10" font-weight="700" fill="#000" font-family="inherit">' + t + '</text></mask><rect width="20" height="16" rx="6" mask="url(#' + id + ')" class="scVbFill"/>';
    return sv;
  }
  function debutMot(nom, t) { return (' ' + norm0(nom).replace(/[^a-z0-9$%]+/g, ' ')).indexOf(' ' + t) >= 0; } // filtre par DÉBUT DE MOT, sans casse ni accents
  function court(u) { return u === 'heures' ? 'h' : u; } // symbole court affiché (h, $, %, pers.) ; minutes et jours restent en toutes lettres
  function unitDansNom(nom, u) { var w = norm0(nom).split(/[^a-z0-9$%]+/), x = norm0(u).replace(/\.$/, ''); return w.indexOf(x) >= 0; } // « Clients · clients » : l'unité n'est pas répétée quand le nom la dit déjà
  function norm0(t) { return String(t == null ? '' : t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function relationDe(m) { var d = (m && m.donnees) || {}; return d.relation != null && String(d.relation).trim() !== '' ? String(d.relation) : (d.variables || []).length ? REL().parDefaut((d.variables || []).length) : ''; } // anciens modèles : somme des variables (V1 + V2…), ou V1
  function valeursRel(m, i) { // valeur de chaque Vk pour le scénario i : la valeur imposée, sinon le premier mois calculé ; une variable en % compte comme une fraction
    var vs = (m.donnees.variables || []), ks = cles(vs), s = liste(m)[i], v0 = vue(m, i), r = calcul(v0), out = [];
    vs.forEach(function (v, j) {
      var x = s && s.valeurs && s.valeurs[ks[j]], n = null;
      if (x != null && x !== '' && isFinite(Number(x))) n = Number(x);
      else { var se = r.series[v.nom]; if (se) for (var q = 0; q < se.length; q++) if (se[q] != null && isFinite(se[q])) { n = se[q]; break; } }
      out.push(n != null && uniteVar(m, v) === '%' ? n / 100 : n);
    });
    return out;
  }
  // Courbe de la RELATION pour le scénario i : la relation est évaluée à chaque point du temps (V1…Vn = leur valeur ce mois-là, t = tDe(k) périodes écoulées).
  // Renvoie { pts: [valeur|null × mois] } ou { erreur } (relation invalide) ; un scénario dont une variable n'a pas de valeur = analyse : aucune courbe ({ vide: true }).
  function courbeRel(m, i, tDe) {
    var d = m.donnees || {}, vs = d.variables || [], n = vs.length; if (!n) return { vide: true };
    var rel = relationDe(m), v = REL().valider(rel, n); if (!v.ok) return { erreur: v.erreur };
    var v0 = vue(m, i), r = calcul(v0), N = r.mois, pts = [], pct = vs.map(function (x) { return uniteVar(m, x) === '%'; }), vide = false;
    for (var k = 0; k < N; k++) {
      var c = REL().calculer(rel, n, function (q) { var se = r.series[vs[q - 1].nom], x = se ? se[k] : null; return x != null && isFinite(x) ? (pct[q - 1] ? x / 100 : x) : null; }, tDe ? tDe(k) : k + 1);
      if (c.erreur) { if (/pas de valeur/.test(c.erreur)) { vide = true; pts.push(null); } else return { erreur: c.erreur }; } else pts.push(c.v);
    }
    if (vide || pts.every(function (x) { return x == null; })) return { vide: true };
    return { pts: pts };
  }
  // Courbe de la relation à chaque PAS de la fréquence du modèle (o.pasJ jours : J 1, S 7, P 28, A 365,25, sinon le mois 30,4375), sur la fenêtre visible [o.dLo, o.dHi] (jours depuis aujourd'hui) : la courbe continue au-delà de la durée du modèle (variables au dernier mois connu).
  // Chaque point : { d (jours), v (résultat), t, vars (valeurs des variables à ce point) }. Mêmes erreurs que courbeRel : { erreur } / { vide:true }.
  function courbePas(m, i, o) {
    var d = m.donnees || {}, vs = d.variables || [], n = vs.length; if (!n) return { vide: true };
    var rel = relationDe(m), vv = REL().valider(rel, n); if (!vv.ok) return { erreur: vv.erreur };
    var r = calcul(vue(m, i)), N = Math.max(1, r.mois || 1), MO = 30.4375, pas = o.pasJ || MO, uJ = o.uJ || MO, kAff = facteur(baseDe(m), o.aff), rf = resFlux(m), nats = vs.map(function (x) { return nature(m, x); }), pct = vs.map(function (x) { return uniteVar(m, x) === '%'; });
    var j0 = Math.max(0, Math.floor((o.dLo || 0) / pas) - 1), j1 = Math.max(j0, Math.ceil((o.dHi || 0) / pas) + 1), sv = Math.max(1, Math.ceil((j1 - j0 + 1) / (o.max || 600))), pts = [], vide = false;
    if (j0 > 0) j0 = Math.floor(j0 / sv) * sv; if (j0 === 0 || (o.dLo || 0) <= 0) j0 = 0;
    for (var j = j0; j <= j1; j += sv) {
      var jours = j * pas, k = Math.min(N - 1, Math.max(0, Math.ceil(jours / MO - 1e-9) - 1)), t = jours / uJ, vars = vs.map(function (x) { var se = r.series[x.nom], y = se ? se[k] : null; return y != null && isFinite(y) ? y : null; });
      var c = REL().calculer(rel, n, function (q) { var y = vars[q - 1]; return y == null ? null : (pct[q - 1] ? y / 100 : y); }, t);
      var va = vars.map(function (y, q) { return conv(nats[q], kAff, y); }); // valeurs AFFICHÉES (converties à la fréquence du graphique) ; le calcul, lui, reste à la fréquence de base
      if (c.erreur) { if (/pas de valeur/.test(c.erreur)) { vide = true; pts.push({ d: jours, v: null, t: t, vars: va }); continue; } return { erreur: c.erreur }; }
      if (!isFinite(c.v)) break; pts.push({ d: jours, v: rf ? c.v * kAff : c.v, t: t, vars: va });
    }
    if (vide || !pts.some(function (p) { return p.v != null; })) return { vide: true };
    return { pts: pts, pct: pct };
  }
  function resultat(m, i) { var n = (m.donnees.variables || []).length; if (!n) return {}; var vals = valeursRel(m, i); return REL().calculer(relationDe(m), n, function (k) { return vals[k - 1]; }); }
  // État de la relation : { erreur } (bloque l'enregistrement) ou { avert } (unité différente de celle du modèle : message sans blocage) ; null si tout va bien
  function etatRelation(m) {
    var n = (m.donnees.variables || []).length; if (!n) return null;
    var rel = relationDe(m), v = REL().valider(rel, n); if (!v.ok) return { erreur: v.erreur };
    var nbs = liste(m).length || 1;
    for (var i = 0; i < nbs; i++) { var r = resultat(m, i); if (r.erreur && !/pas de valeur/.test(r.erreur)) return { erreur: r.erreur }; }
    var y = uniteDe(m), u = REL().uniteDe(rel, n, (m.donnees.variables || []).map(function (x) { return uniteVar(m, x); }));
    if (y && u && !REL().memeUnite(u.dim, y.u)) return { avert: tr('Cette relation ne donne pas des') + ' ' + y.u + '.' };
    return null;
  }
  function corps(m) {
    var d = m.donnees || {}, tous = d.variables || [], garde = function (v) { return String(v.nom || '').trim() || String(v.formule || '').trim(); }, o = { variables: tous.filter(garde).map(function (v) { var x = { nom: String(v.nom || '').trim(), formule: String(v.formule == null ? '' : v.formule).trim() }; if (v.enr) x.enr = true; if (v.src) x.src = v.src; if (v.unite) x.unite = v.unite; if (v.flux === true || v.flux === false) x.flux = v.flux; return x; }) }; o.base = baseDe(m);
    if (tous.length) { var rl = relationDe(m); for (var q = tous.length - 1; q >= 0; q--) if (!garde(tous[q])) rl = REL().retirer(rl, q + 1); if (o.variables.length && rl) o.relation = rl; } // une variable vide qui part emporte son numéro dans la relation
    if (d.scenarios && d.scenarios.length) o.scenarios = d.scenarios.slice(0, 3).map(function (s) { var v = {}; Object.keys(s.valeurs || {}).forEach(function (k) { var x = s.valeurs[k]; if (x !== '' && x != null && isFinite(Number(x))) v[k] = Number(x); }); var dt = {}; Object.keys(s.dates || {}).forEach(function (k) { if (/^\d{4}-\d{2}-\d{2}$/.test(s.dates[k] || '')) dt[k] = s.dates[k]; }); var r = { nom: s.nom, valeurs: v }; if (Object.keys(dt).length) r.dates = dt; return r; });
    if (d.trace) o.trace = d.trace; if (d.mois) o.mois = d.mois; if (d.seuil !== '' && d.seuil != null) o.seuil = d.seuil;
    var b = d.but; if (b && typeof b === 'object') { var estD = b.unite === 'Date', okc = estD ? /^\d{4}-\d{2}-\d{2}$/.test(String(b.cible || '')) : (b.cible !== '' && b.cible != null && isFinite(Number(b.cible))); if (okc) { o.but = { cible: estD ? String(b.cible) : Number(b.cible) }; if (b.unite) o.but.unite = b.unite; if (!estD && /^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) o.but.date = b.date; if (b.volet && b.variable) { o.but.volet = b.volet; o.but.variable = b.variable; } } } // le but a SA propre unité (menu d'unités ou « Date »)
    if (d.priorite && d.priorite.length) o.priorite = d.priorite.slice();
    var uy = uniteDe(m); if (uy) o.unites = { y: { t: uy.t, u: uy.u } };
    if (d.freq) { o.freq = d.freq; if (d.pas) o.pas = d.pas; if (d.style) o.style = d.style; } // réglages du graphique (fréquence, intervalle, affichage) enregistrés avec le modèle
    if (d.rat && typeof d.rat === 'object') o.rat = { act: d.rat.act == null ? null : d.rat.act, cat: d.rat.cat }; // « Rattaché à » (couleur de la courbe)
    return { nom: m.nom, donnees: o };
  }
  // Résultat de calcul du modèle (mis en mémoire tant que les variables ne changent pas : le tracé le redemande à chaque image).
  var memo = {}, nMemo = 0;
  function calcul(m) {
    var d = (m && m.donnees) || {}, k = JSON.stringify([d.variables, d.mois]);
    if (!memo[k]) { if (nMemo > 40) { memo = {}; nMemo = 0; } memo[k] = TMT.boucle.calculer(d.variables || [], { mois: d.mois }); nMemo++; }
    return memo[k];
  }

  function moisAnnee(iso) { var q = iso.split('-'); return new Date(Date.UTC(+q[0], +q[1] - 1, 1)).toLocaleDateString('fr-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  // Phrase de résultat : « Vous atteignez 1 000 000 $ en juin 2040. » ('' sans seuil).
  function phrase(m) {
    var d = (m && m.donnees) || {}, nom = TMT.boucle.tracee(m); if (d.seuil === '' || d.seuil == null || !Number.isFinite(Number(d.seuil)) || !nom) return '';
    var h = TMT.boucle.atteint(m, calcul(m));
    return h ? tr('Vous atteignez') + ' ' + nb(d.seuil) + ' $ ' + tr('en') + ' ' + moisAnnee(h.date) + '.' : tr('Le montant de') + ' ' + nb(d.seuil) + ' $ ' + tr('n’est pas atteint en') + ' ' + (d.mois || TMT.boucle.MOIS) + ' ' + tr('mois') + '.';
  }
  // Une phrase par scénario : [{ nom, texte }] ('' sans seuil). Un modèle sans scénario nommé n'a qu'une phrase, sans nom.
  function phrases(m) { return liste(m).map(function (s, i) { return { nom: s.nom, texte: phrase(vue(m, i)) }; }); }
  // Mini-graphique d'un modèle (carte de la Bibliothèque) : les courbes de ses scénarios sur une échelle commune ; Prudent rouge, Réaliste blanc, Ambitieux vert (jetons --danger, --text, --good).
  var TONE = { Prudent: 'var(--danger)', 'Réaliste': 'var(--text)', Ambitieux: 'var(--good)' };
  function mini(m) {
    var W = 120, H = 56, ser = [], lo = Infinity, hi = -Infinity;
    var d0 = m.donnees || {}, avecRel = d0.relation != null && String(d0.relation).trim() !== '', pasJ = BASE_J[baseDe(m)], duree = Math.max(1, d0.mois || 18);
    liste(m).forEach(function (x, i) { var v = vue(m, i), nom, r, s;
      if (avecRel) { var rr = courbePas(m, i, { pasJ: pasJ, uJ: pasJ, dLo: 0, dHi: duree * 30.4375, max: 48 }); if (!rr.pts) return; var q = rr.pts.filter(function (y) { return y.v != null && isFinite(y.v); }).map(function (y) { return y.v; }); if (q.length < 2) return; q.forEach(function (y) { if (y < lo) lo = y; if (y > hi) hi = y; }); ser.push({ nom: x.nom, p: q }); return; } // même données que le graphique : le résultat de la relation, une courbe par scénario rempli
      nom = TMT.boucle.tracee(v); r = calcul(v); s = nom && r.series[nom]; if (!s) return; var p = s.filter(function (y) { return y != null && isFinite(y); }); if (p.length < 2) return; p.forEach(function (y) { if (y < lo) lo = y; if (y > hi) hi = y; }); ser.push({ nom: x.nom, p: p }); });
    if (!ser.length) return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true"><line x1="2" y1="' + (H - 3) + '" x2="' + (W - 2) + '" y2="' + (H - 3) + '" stroke-width="1.5" vector-effect="non-scaling-stroke" style="stroke:var(--text-light)" opacity=".4"/></svg>'; // jamais vide : l'axe du temps seul quand il n'y a encore aucune courbe (analyse)
    if (lo > 0) lo = 0; // comme le graphique, l'échelle part de zéro
    if (!(hi > lo)) hi = lo + 1;
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' + ser.map(function (x) { var n = x.p.length, d = x.p.map(function (y, k) { return (k / (n - 1) * (W - 4) + 2).toFixed(1) + ',' + (H - 3 - (H - 6) * ((y - lo) / (hi - lo))).toFixed(1); }).join(' '); return '<polyline fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" style="stroke:' + (TONE[x.nom] || 'var(--text-light)') + '" points="' + d + '"/>'; }).join('') + '</svg>';
  }
  // Éditeur d'un modèle (maquette v15, « bulles ») : le NOM est le titre (champ en place ; opts.titreHors = le titre vit dans la barre du haut de la page), puis UN tableau variables × Prudent/Réaliste/Ambitieux en lignes de verre arrondies ; les valeurs à écrire sont en violet, sans contour ni case ; case vide = tiret pâle = simple analyse, case remplie = prévision.
  // m : le modèle modifié sur place ; onChange : appelé après chaque modification ; opts.domaines(panneau, ajouter, noms) : branche « + Variable » ; renvoie { node, refresh, titre }.
  var TRASH_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>'; // même corbeille que la liste de tâches du document (icône d'origine)
  function editor(m, onChange, opts) {
    var box = el('div', 'scEd'), tblRef = null, titre = null;
    function vars() { return m.donnees.variables; }
    function scs() { if (!m.donnees.scenarios || !m.donnees.scenarios.length) m.donnees.scenarios = NOMS.map(function (n) { return { nom: n, valeurs: {} }; }); return m.donnees.scenarios; }
    var relRefresh = null;
    function changed() { if (relRefresh) relRefresh(); if (onChange) onChange(); }
    function edit(cell, get, ph, set, numeric, kind, suf) { // modification en place : le texte devient un champ sans contour, Entrée ou la sortie du champ valide
      cell.classList.add('scEdit');
      function show() { cell.classList.remove('editing'); cell.textContent = ''; var v = get(), aff = v === '' ? ph : (kind === 'date' ? new Date(v + 'T00:00:00').toLocaleDateString('fr-CA', { month: 'short', year: '2-digit' }) : v); cell.appendChild(el('span', v === '' ? 'scDash' : null, aff)); var u = suf && v !== '' ? suf() : ''; if (u) cell.appendChild(el('span', 'scUnit', u)); }
      cell.addEventListener('click', function () {
        if (cell.classList.contains('editing')) return; cell.classList.add('editing'); cell.textContent = '';
        var i = el('input', 'scIn'); i.type = kind === 'date' ? 'date' : 'text'; if (numeric) i.inputMode = 'decimal'; i.value = get(); i.setAttribute('autocomplete', 'off'); i.spellcheck = false;
        i.addEventListener('input', function () { set(i.value, true); });
        i.addEventListener('blur', function () { set(i.value); show(); changed(); });
        i.addEventListener('keydown', function (e) { if (e.key === 'Enter') i.blur(); });
        cell.appendChild(i); i.focus();
        if (!numeric && kind !== 'date' && i.setSelectionRange) { i.setSelectionRange(0, 0); i.scrollLeft = 0; } // un nom : le curseur se place au DÉBUT du texte (à gauche)
        else if (i.select) i.select();
      });
      show();
    }
    function table() {
      tblRef.textContent = ''; var sc = [unique(scs())], ks = cles(vars());
      var hd = el('div', 'scRow scHeadRow'); hd.appendChild(el('span', 'scCell scName', tr('Variable'))); hd.appendChild(el('span', 'scCell scChevCell'));
      sc.forEach(function () { hd.appendChild(el('span', 'scCell scHead', tr('Valeur'))); }); hd.appendChild(el('span', 'scCell')); tblRef.appendChild(hd);
      vars().forEach(function (v, vi) {
        var row = el('div', 'scRow'), nom = ks[vi], num = !String(v.formule || '').trim() || estNombre(v.formule);
        var c0 = el('span', 'scCell scName scVarName');
        row.appendChild(badge('V' + (vi + 1))); // numéro posé sur le bord gauche de la ligne (moitié dehors), en « trou »
         var tx = el('span', 'scVarTxt'); c0.appendChild(tx); tx.appendChild(el('span', 'scNm', v.nom || '')); // le titre s'affiche EN ENTIER (il passe à la ligne s'il est long) ; le bloc est centré verticalement dans la cellule
        var un = uniteVar(m, v); if (un && !unitDansNom(v.nom, court(un))) tx.appendChild(el('span', 'scVu', '(' + court(un) + ')')); // l'unité vient avec la variable du catalogue : minuscule, grise, jamais répétée si le nom la dit déjà
        var ch = el('button', 'scChev'); ch.type = 'button'; ch.setAttribute('aria-expanded', dateOpen.indexOf(v) >= 0 ? 'true' : 'false'); ch.setAttribute('aria-label', tr('Date')); ch.appendChild(TMT.ui.chev(dateOpen.indexOf(v) >= 0)); ch.addEventListener('click', function () { var k = dateOpen.indexOf(v); if (k >= 0) dateOpen.splice(k, 1); else dateOpen.push(v); table(); }); // flèche ▸ : colonne fixe tout à droite (R21), déroule la date de début (facultative)
        row.appendChild(c0); var cc = el('span', 'scCell scChevCell'); cc.appendChild(ch); row.appendChild(cc); // la flèche ▸ : colonne fixe entre le titre et « Bas », la même sur chaque ligne
        sc.forEach(function (s) {
          var c = el('span', 'scCell scNum');
          if (!num) { c.appendChild(el('span', 'scDash', '–')); row.appendChild(c); return; } // une variable à formule se calcule : pas de nombre à imposer
          edit(c, function () { var x = s.valeurs && s.valeurs[nom]; return x == null ? '' : String(x); }, String(v.formule || '').trim() ? String(v.formule).trim() : '–', function (x, live) { var t = String(x).replace(',', '.').trim(); s.valeurs = s.valeurs || {}; if (t === '' || !isFinite(Number(t))) delete s.valeurs[nom]; else s.valeurs[nom] = Number(t); if (live) changed(); }, true);
          row.appendChild(c);
        });
        var rc = el('span', 'scCell scRemoveCell'); // retrait comme partout : croix officielle, puis confirmation maison ; seule la ligne du modèle part, jamais les données d'origine
        rc.appendChild(TMT.ui.removeBtn(function () { TMT.ui.confirm(tr('Supprimer la variable') + ' « ' + (v.nom || tr('Variable')) + ' » ?', { ok: tr('Supprimer'), danger: true }).then(function (yes) { if (!yes) return; var k0 = vars().indexOf(v); m.donnees.relation = REL().retirer(relationDe(m), k0 + 1); vars().splice(k0, 1); table(); changed(); if (relRefresh) relRefresh(true); }); }, tr('Supprimer') + ' ' + (v.nom || tr('Variable')))); row.appendChild(rc);
        tblRef.appendChild(row);
        if (dateOpen.indexOf(v) >= 0) { // date de début de la variable, propre à chaque scénario : sa date, propre à chaque scénario (la partie du dessus = valeurs en unité Y) ; tiret = le scénario ne la change pas
          var dr = el('div', 'scRow scDetail'); dr.appendChild(el('span', 'scCell scName', tr('Date de début'))); dr.appendChild(el('span', 'scCell scChevCell'));
          sc.forEach(function (s) { var c = el('span', 'scCell scNum'); edit(c, function () { return (s.dates && s.dates[nom]) || ''; }, '–', function (x) { s.dates = s.dates || {}; if (/^\d{4}-\d{2}-\d{2}$/.test(x)) s.dates[nom] = x; else delete s.dates[nom]; }, false, 'date'); dr.appendChild(c); });
          dr.appendChild(el('span', 'scCell')); tblRef.appendChild(dr);
        }
      });
    }
    var c2 = null, relBox = null, ratBox = null, trashBtn = null, dateOpen = [], ub = null, addBtn = null;
    function unitsOk() { return !!(uniteDe(m) && String(m.nom || '').trim()); } // étape 1 complète : un nom ET une unité
    var etape = !m.id && !vars().some(function (v) { return String(v.nom || '').trim(); }) ? 1 : 2; // ÉTAPE 1 : nom + unité, puis « Suivant » ; ÉTAPE 2 : le tableau (un ancien modèle ouvre directement l'étape 2)
    function signal() { if (opts && opts.onEtape) opts.onEtape(etape, unitsOk()); }
    function layout() { if (opts && opts.titreHors && titre) { if (etape === 1) { titre.classList.add('scNameIn'); if (titre.parentNode !== box) box.insertBefore(titre, box.firstChild); } else { titre.classList.remove('scNameIn'); if (titre.parentNode === box) box.removeChild(titre); } } if (ub) ub.style.display = etape === 1 ? '' : 'none'; [ratBox, c2, addBtn, trashBtn].forEach(function (e) { if (e) e.style.display = etape === 2 ? '' : 'none'; }); signal(); }
    var unitMenuOpen = false;
    function unitMenu(cur, onPick, avecDate, only) { // UN seul menu d'unités (Temps, Argent, Nombre ; + « Date » pour un but) : page 1, variables et but
      var pm = el('div', 'statsPeriodMenu aiArrPickMenu scUnitMenu'); pm.setAttribute('role', 'listbox');
      function item(u, label) { var on = cur === u, it = el('button', 'statsPeriodMenuItem' + (on ? ' active' : ''), tr(label || u)); it.type = 'button'; it.setAttribute('role', 'option'); it.setAttribute('aria-selected', on ? 'true' : 'false'); it.addEventListener('click', function () { onPick(u); }); pm.appendChild(it); }
      TYPES.forEach(function (t) { var us = t[2].filter(function (u) { return !only || only.indexOf(u) >= 0; }); if (!us.length) return; pm.appendChild(el('div', 'scUnitG', tr(t[1]))); us.forEach(function (u) { item(u); }); });
      if (avecDate) { pm.appendChild(el('div', 'scUnitG', tr('Date'))); item('Date'); }
      return pm;
    }
    function unitPicker(cur, onPick, only) { // le MÊME menu d'unités, en bouton déroulant autonome (création d'une variable : seulement les unités du domaine)
      var wr = el('div', 'statsPeriodMenuWrap aiArrPickWrap'), open = false;
      function d() { wr.textContent = ''; var pb = el('button', 'aiArrPick' + (cur ? ' ok' : '')); pb.type = 'button'; pb.setAttribute('aria-haspopup', 'listbox'); pb.setAttribute('aria-expanded', open ? 'true' : 'false'); pb.appendChild(el('span', null, tr(cur || 'Choisir'))); pb.appendChild(TMT.ui.chev(open)); pb.addEventListener('click', function () { open = !open; d(); }); wr.appendChild(pb); if (open) wr.appendChild(unitMenu(cur, function (u) { cur = u; open = false; onPick(u); d(); }, false, only)); }
      d(); return wr;
    }
    function freqPicker(cur, onPick) { // fréquence de base du modèle : même menu déroulant que les unités (Jour, Semaine, Période, Mois, Année)
      var wr = el('div', 'statsPeriodMenuWrap aiArrPickWrap'), open = false;
      function d() { wr.textContent = ''; var pb = el('button', 'aiArrPick ok'); pb.type = 'button'; pb.setAttribute('aria-haspopup', 'listbox'); pb.setAttribute('aria-expanded', open ? 'true' : 'false'); pb.appendChild(el('span', null, tr('Par') + ' ' + tr(BASE_LAB[cur] === 'sem.' ? 'semaine' : BASE_LAB[cur] === 'pér.' ? 'période' : BASE_LAB[cur]))); pb.appendChild(TMT.ui.chev(open)); pb.addEventListener('click', function (e) { e.stopPropagation(); open = !open; d(); }); wr.appendChild(pb);
        if (open) { var pm = el('div', 'statsPeriodMenu aiArrPickMenu scUnitMenu'); pm.setAttribute('role', 'listbox'); Object.keys(BASE_NOM).filter(function (k) { return k !== 'M' || cur === 'M'; }).forEach(function (k) { var it = el('button', 'statsPeriodMenuItem' + (cur === k ? ' active' : ''), tr(BASE_NOM[k])); it.type = 'button'; it.setAttribute('role', 'option'); it.setAttribute('aria-selected', cur === k ? 'true' : 'false'); it.addEventListener('click', function (e) { e.stopPropagation(); cur = k; open = false; onPick(k); d(); }); pm.appendChild(it); }); wr.appendChild(pm); } }
      d(); return wr;
    }
    function unitsDraw() { // page 1 : une question, un menu déroulant groupé (Temps, Argent, Nombre) : l'unité exacte en une seule sélection
      ub.textContent = ''; var d = m.donnees, cur = uniteDe(m);
      ub.appendChild(el('p', 'scQ', tr('Choisissez votre fréquence'))); ub.appendChild(freqPicker(baseDe(m), function (b) { d.base = b; changed(); })); // première question : la fréquence
      ub.appendChild(el('p', 'scQ', tr('Quelle unité voulez-vous ?')));
      var wr = el('div', 'statsPeriodMenuWrap aiArrPickWrap'), pb = el('button', 'aiArrPick' + (cur ? ' ok' : '')); pb.type = 'button'; pb.setAttribute('aria-haspopup', 'listbox'); pb.setAttribute('aria-expanded', unitMenuOpen ? 'true' : 'false');
      pb.appendChild(el('span', null, tr(cur ? cur.u : 'Choisir'))); pb.appendChild(TMT.ui.chev(unitMenuOpen));
      pb.addEventListener('click', function () { unitMenuOpen = !unitMenuOpen; unitsDraw(); });
      wr.appendChild(pb);
      if (unitMenuOpen) wr.appendChild(unitMenu(cur && cur.u, function (u) { var t = TYPES.filter(function (x) { return x[2].indexOf(u) >= 0; })[0]; d.unites = { y: { t: t[0], u: u } }; unitMenuOpen = false; unitsDraw(); layout(); table(); changed(); }));
      ub.appendChild(wr);
      ub.appendChild(el('p', 'scNote', tr('Le graphique convertit ensuite ces valeurs à la fréquence choisie (jour, semaine, période, année).')));
    }
    // « Relation » : zone de texte libre au-dessus du tableau ; au toucher, le clavier de calculatrice remplace le clavier normal
    var KEYS = [['sin(', 'sin', 'fn'], ['cos(', 'cos', 'fn'], ['tan(', 'tan', 'fn'], ['ln(', 'ln', 'fn'], ['log(', 'log', 'fn'], ['π', 'π', 'fn'], ['e', 'e', 'fn'], ['√(', '√', 'fn'], ['^', '^', 'op'], ['%', '%', 'op'], ['7'], ['8'], ['9'], ['÷', '÷', 'op'], ['⌫', '⌫', 'fn'], ['4'], ['5'], ['6'], ['×', '×', 'op'], ['(', '(', 'op'], ['1'], ['2'], ['3'], ['−', '−', 'op'], [')', ')', 'op'], ['0'], ['.'], ['+', '+', 'op'], ['C', 'C', 'fn'], ['OK', 'OK', 'ok']];
    var kb = null;
    function kbClose() { if (kb) { kb.classList.remove('open'); box.style.paddingBottom = ''; } if (relBox) relBox.classList.remove('focus'); }
    function relDraw() {
      relBox.textContent = '';
      var lab = el('label', 'scRelLab', tr('Relation')), ta = el('textarea', 'scRelIn'), msg = el('div', 'scRelMsg'), t0 = relationDe(m);
      ta.value = t0; ta.rows = 1; ta.setAttribute('wrap', 'off'); ta.setAttribute('inputmode', 'none'); ta.setAttribute('autocomplete', 'off'); ta.setAttribute('autocapitalize', 'off'); ta.spellcheck = false; ta.setAttribute('aria-label', tr('Relation'));
      function etat() { var e = etatRelation(m); msg.textContent = e ? (e.erreur || e.avert) : ''; msg.classList.toggle('bad', !!(e && e.erreur)); signal(); }
      relRefresh = function (redraw) { if (redraw && ta.value !== relationDe(m)) ta.value = relationDe(m); etat(); };
      ta.addEventListener('input', function () { m.donnees.relation = ta.value; etat(); if (onChange) onChange(); });
      function ouvre() {
        if (!kb) kb = el('div', 'scKb'); kb.textContent = '';
        var vr = el('div', 'scKbVars'); vars().forEach(function (v, i) { var b = el('button', 'scKey scKv', 'V' + (i + 1)); b.type = 'button'; b.addEventListener('pointerdown', function (e) { e.preventDefault(); ins('V' + (i + 1)); }); vr.appendChild(b); }); var bt = el('button', 'scKey scKv', 't'); bt.type = 'button'; bt.setAttribute('aria-label', tr('Temps écoulé (t)')); bt.addEventListener('pointerdown', function (e) { e.preventDefault(); ins('t'); }); vr.appendChild(bt); kb.appendChild(vr); // t = temps écoulé, en périodes de la fréquence du graphique
        var g = el('div', 'scKbGrid'); KEYS.forEach(function (k) { var b = el('button', 'scKey' + (k[2] ? ' ' + k[2] : ''), k[1] || k[0]); b.type = 'button'; b.setAttribute('aria-label', k[1] || k[0]); b.addEventListener('pointerdown', function (e) { e.preventDefault(); if (k[0] === 'OK') { ta.blur(); kbClose(); } else if (k[0] === 'C') { ta.value = ''; chg(); } else if (k[0] === '⌫') { var p = ta.selectionStart, q = ta.selectionEnd; if (p === q && p > 0) { ta.value = ta.value.slice(0, p - 1) + ta.value.slice(q); ta.setSelectionRange(p - 1, p - 1); } else { ta.value = ta.value.slice(0, p) + ta.value.slice(q); ta.setSelectionRange(p, p); } chg(); } else ins(k[0]); }); g.appendChild(b); }); kb.appendChild(g);
        if (!kb.parentNode) document.body.appendChild(kb);
        kb.classList.add('open'); relBox.classList.add('focus'); box.style.paddingBottom = (kb.offsetHeight + 16) + 'px'; try { ta.scrollIntoView({ block: 'center' }); } catch (x) { /* ignoré */ }
      }
      function chg() { m.donnees.relation = ta.value; etat(); if (onChange) onChange(); }
      function ins(txt) { var p = ta.selectionStart == null ? ta.value.length : ta.selectionStart, q = ta.selectionEnd == null ? p : ta.selectionEnd; ta.value = ta.value.slice(0, p) + txt + ta.value.slice(q); var c = p + txt.length; ta.setSelectionRange(c, c); chg(); }
      ta.addEventListener('focus', ouvre); ta.addEventListener('click', function () { if (!kb || !kb.classList.contains('open')) ouvre(); });
      relBox.appendChild(lab); relBox.appendChild(ta); relBox.appendChild(msg); etat();
    }
    function draw() {
      box.textContent = '';
      var t = el('input', 'scTitle'); t.type = 'text'; t.value = m.nom == null ? '' : m.nom; t.placeholder = tr('Nom'); t.setAttribute('aria-label', tr('Nom')); t.setAttribute('autocomplete', 'off'); t.spellcheck = false;
      t.addEventListener('input', function () { m.nom = t.value; changed(); }); titre = t; if (!(opts && opts.titreHors)) box.appendChild(t);
      ub = el('div', 'scUnits'); box.appendChild(ub); unitsDraw();
      ratBox = el('div'); ratBox.style.marginBottom = '16px'; box.appendChild(ratBox); if (TMT.carteAncien) ratBox.appendChild(TMT.carteAncien(m, { titre: t, unite: function () { var u = uniteDe(m); return u ? u.u : '–'; }, freq: function () { return BASE_NOM[baseDe(m)]; }, changed: changed })); else if (TMT.ratChamp) ratBox.appendChild(TMT.ratChamp(m.donnees.rat || { act: null }, function (v) { m.donnees.rat = v; changed(); })); // carte 1 de l'artefact (nom, Catégorie · Unité · Fréquence, Sources, recherche) ; l'ancien « Rattaché à » (ratChamp) n'est plus affiché
      c2 = el('div', 'otRevPlain'); box.appendChild(c2); c2.appendChild(el('p', 'otRevNote', tr('Relation de la source')));
      relBox = el('div', 'scRel'); c2.appendChild(relBox); c2.appendChild(el('p', 'otRevNote', tr('Variables de la source')));
      tblRef = el('div', 'scTable'); c2.appendChild(tblRef); relDraw(); table();
      var add = el('button', 'cmpAdd otAdd'); add.type = 'button'; add.appendChild(el('b', null, '+')); add.appendChild(el('span', null, tr('Variable')));
      var DOMS = [['temps', 'Temps'], ['capital', 'Capital'], ['client', 'Client'], ['team', 'Team']], DOMU = { temps: ['heures'], capital: ['$', '%', 'pers.'], client: ['pers.', '$', '%'], team: ['pers.', '$', '%', 'tâches'] }; // unités permises par domaine (comme le serveur) : Temps = heures seulement
      var srch = el('div', 'scSrch'), qIn = el('input', 'scSrchIn'), list = el('div', 'scSrchList'), mk = el('div', 'scMk'), cat = null, mkDom = null, mkUni = null;
      srch.style.display = 'none'; qIn.className = 'scSrchIn'; qIn.type = 'text'; qIn.placeholder = tr('Rechercher une variable'); qIn.setAttribute('aria-label', tr('Rechercher une variable')); qIn.setAttribute('autocomplete', 'off'); qIn.spellcheck = false; mk.style.display = 'none';
      srch.appendChild(qIn); srch.appendChild(list); srch.appendChild(mk);
      function pris(n) { return vars().some(function (v) { return norm0(v.nom).trim() === norm0(n).trim(); }); }
      function ajoute(c) { // la variable choisie devient une nouvelle ligne numérotée, ajoutée à la fin de la relation avec « × »
        var n0 = vars().length, rl = n0 ? relationDe(m).trim() : ''; if (rl && /[+−-]/.test(rl.replace(/\([^)]*\)/g, ''))) rl = '(' + rl + ')';
        var v = { nom: c.nom, formule: '', unite: c.unite }; if (c.src) v.src = c.src; if (c.id) v.cat = c.id; vars().push(v); m.donnees.relation = rl ? rl + ' × V' + (n0 + 1) : 'V' + (n0 + 1);
        fermer(); table(); relRefresh && relRefresh(true); changed();
      }
      function fermer() { add.style.display = ''; srch.style.display = 'none'; mk.style.display = 'none'; qIn.style.display = ''; list.style.display = ''; qIn.value = ''; }
      function show() {
        var t = norm0(qIn.value).trim(), g = '', txt = qIn.value.trim(); list.textContent = '';
        (cat || []).forEach(function (c) {
          var dl = DOMS.filter(function (x) { return x[0] === c.domaine; })[0]; if (t && !debutMot(c.nom, t)) return;
          if (c.domaine !== g) { g = c.domaine; list.appendChild(el('div', 'scSrchGrp', tr(dl[1]))); }
          var d = pris(c.nom), b = el('button', 'scSrchOpt' + (d ? ' dis' : ''), c.nom); b.type = 'button'; b.appendChild(el('small', null, '(' + court(c.unite) + ')')); if (d) b.disabled = true; else b.addEventListener('click', function () { ajoute(c); }); list.appendChild(b);
        });
        if (txt && !(cat || []).some(function (c) { return norm0(c.nom).trim() === t; })) { var cr = el('button', 'scSrchOpt scSrchNew', '+ ' + tr('Créer') + ' « ' + txt + ' »'); cr.type = 'button'; cr.addEventListener('click', function () { creation(txt); }); list.appendChild(cr); }
      }
      var acts = null; // activités de la personne (menu « Activité » de la création : facultatif, « Toutes » par défaut)
      function actPicker(cur, onPick) { // même menu déroulant que l'unité (mêmes classes) ; aucun nouveau contrôle
        var wr = el('div', 'statsPeriodMenuWrap aiArrPickWrap'), open = false;
        function d() { wr.textContent = ''; var nm = (acts || []).filter(function (a) { return a.id === cur; })[0], pb = el('button', 'aiArrPick ok'); pb.type = 'button'; pb.setAttribute('aria-haspopup', 'listbox'); pb.setAttribute('aria-expanded', open ? 'true' : 'false'); pb.appendChild(el('span', null, nm ? nm.name : tr('Toutes'))); pb.appendChild(TMT.ui.chev(open)); pb.addEventListener('click', function () { open = !open; d(); }); wr.appendChild(pb);
          if (open) { var pm = el('div', 'statsPeriodMenu aiArrPickMenu scUnitMenu'); pm.setAttribute('role', 'listbox'); [{ id: null, name: tr('Toutes') }].concat(acts || []).forEach(function (a) { var it = el('button', 'statsPeriodMenuItem' + (a.id === cur ? ' active' : ''), a.name); it.type = 'button'; it.setAttribute('role', 'option'); it.setAttribute('aria-selected', a.id === cur ? 'true' : 'false'); it.addEventListener('click', function () { cur = a.id; open = false; onPick(a.id); d(); }); pm.appendChild(it); }); wr.appendChild(pm); } }
        d(); return wr;
      }
      function creation(nom) { // d'abord le DOMAINE, puis l'UNITÉ (menu déroulant) seulement si le domaine en propose plusieurs
        qIn.style.display = 'none'; list.style.display = 'none'; mk.style.display = ''; mkDom = null; mkUni = null; var mkAct = null;
        if (!acts) TMT.api('GET', '/api/activities').then(function (r) { acts = (Array.isArray(r) ? r : []).filter(function (a) { return !a.ficheSeule; }).map(function (a) { return { id: a.id, name: a.name }; }); if (acts.length) dm(); }).catch(function () { acts = []; });
        function dm() {
          mk.textContent = ''; mk.appendChild(el('p', 'scMkP', '« ' + nom + ' »'));
          var sg = el('div', 'cmpSeg'); sg.setAttribute('role', 'group'); sg.setAttribute('aria-label', tr('Domaine'));
          DOMS.forEach(function (x) { var bt = el('button', mkDom === x[0] ? 'active' : '', tr(x[1])); bt.type = 'button'; bt.setAttribute('aria-pressed', mkDom === x[0] ? 'true' : 'false'); bt.addEventListener('click', function () { mkDom = x[0]; mkUni = DOMU[x[0]].length === 1 ? DOMU[x[0]][0] : null; dm(); }); sg.appendChild(bt); }); mk.appendChild(sg);
          if (mkDom && DOMU[mkDom].length > 1) { mk.appendChild(el('p', 'scMkP', tr('Quelle unité voulez-vous ?'))); mk.appendChild(unitPicker(mkUni, function (u) { mkUni = u; dm(); }, DOMU[mkDom])); }
          if (mkDom && mkUni && acts && acts.length) { mk.appendChild(el('p', 'scMkP', tr('Activité (facultatif)'))); mk.appendChild(actPicker(mkAct, function (a) { mkAct = a; })); }
          var ok = el('button', 'cmpBtn otCta' + (mkDom && mkUni ? '' : ' cmpBtnInactif'), tr('Créer et ajouter')); ok.type = 'button';
          ok.addEventListener('click', function () { if (!mkDom || !mkUni) return; TMT.api('POST', '/api/objectifs/catalogue', { domaine: mkDom, nom: nom, unite: mkUni, activite: mkAct }).then(function (c) { if (cat && !cat.some(function (x) { return x.id === c.id; })) cat.push(c); ajoute(c); }).catch(function () { /* refusé : on reste sur la création */ }); });
          mk.appendChild(ok);
        }
        dm();
      }
      qIn.addEventListener('input', show);
      add.addEventListener('click', function () { // « + Variable » : une ligne qui se déroule avec une barre de recherche (le catalogue) ; l'unité vient avec la variable
        add.style.display = 'none'; srch.style.display = ''; qIn.focus(); // le bouton devient la zone de recherche, à la même place
        if (cat) show(); else TMT.api('GET', '/api/objectifs/catalogue').then(function (r) { cat = Array.isArray(r) ? r : []; show(); }).catch(function () { cat = []; show(); });
      });
      addBtn = add; box.appendChild(add); box.appendChild(srch);
      if (opts && opts.supprimer) { // petite corbeille, sans libellé, juste sous « + Variable » (exception voulue par Émilien à R32) ; la confirmation maison est dans opts.supprimer
        trashBtn = el('button', 'historyRowIconBtn danger scTrash'); trashBtn.type = 'button'; trashBtn.setAttribute('aria-label', tr('Supprimer ce modèle')); trashBtn.innerHTML = TRASH_SVG; trashBtn.addEventListener('click', function () { opts.supprimer(); }); box.appendChild(trashBtn);
      }
      layout();
    }
    document.addEventListener('pointerdown', function (e) { // toucher ailleurs : le clavier se ferme et les trois barres disparaissent
      if (!box.isConnected) return;
      if (kb && kb.classList.contains('open') && !kb.contains(e.target) && !(relBox && relBox.contains(e.target))) kbClose();
    }, true);
    draw();
    return { node: box, refresh: function () {}, titre: titre, etape: function () { return etape; }, unitsOk: unitsOk, relationOk: function () { var e = etatRelation(m); return !(e && e.erreur); }, suivant: function () { if (etape === 1 && unitsOk()) { etape = 2; table(); layout(); signal(); changed(); } } };
  }
  function corbeille(fn) { var b = el('button', 'historyRowIconBtn danger scTrash'); b.type = 'button'; b.setAttribute('aria-label', tr('Supprimer ce modèle')); b.innerHTML = TRASH_SVG; b.addEventListener('click', fn); return b; } // la corbeille des modèles (la même sur tous les types)
  TMT.scenarios = { corbeille: corbeille, badge: badge, uniteNom: uniteNom, uniteDe: uniteDe, etiq: etiq, cles: cles, phrase: phrase, phrases: phrases, vide: vide, copie: copie, corps: corps, calcul: calcul, courbeRel: courbeRel, courbePas: courbePas, baseDe: baseDe, facteur: facteur, resFlux: resFlux, nature: nature, conv: conv, uniteAff: uniteAff, uniteVarAff: uniteVarAff, BASE_J: BASE_J, BASE_NOM: BASE_NOM, BASE_LAB: BASE_LAB, relationDe: relationDe, editor: editor, mini: mini, TONE: TONE, liste: liste, vue: vue, NOMS: NOMS };
})();
