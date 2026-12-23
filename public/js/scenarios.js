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
  var TYPES = [['heure', 'Temps', ['heures', 'minutes', 'jours'], 'temps'], ['devise', 'Argent', ['$'], 'capital'], ['nombre', 'Nombre', ['%', 'tâches', 'clients', 'personnes'], null]];
  function voletDe(v) { return (v && v.src && v.src.d) || 'autre'; }
  function typeDe(t) { return TYPES.filter(function (x) { return x[0] === t; })[0] || null; }
  var ANC = { h: 'heures', min: 'minutes', j: 'jours' }; // anciennes unités abrégées, lues comme les nouvelles
  function uniteDe(m) { var u = m && m.donnees && m.donnees.unites && m.donnees.unites.y; if (!u || !u.t || !u.u) return null; var n = ANC[u.u] || u.u, ty = typeDe(u.t); return ty && ty[2].indexOf(n) >= 0 ? { t: u.t, u: n } : null; }
  function uniteNom(m) { var u = uniteDe(m); return u ? u.u : ''; } // étiquette de l'axe Y du graphique et unité des valeurs
  function vide() { return { id: null, nom: '', donnees: { variables: [{ nom: '', formule: '' }], scenarios: NOMS.map(function (n) { return { nom: n, valeurs: {} }; }) } }; }
  var NUM = /^\s*-?\d+([.,]\d+)?\s*%?\s*$/; // une valeur numérique simple (formule sans calcul) : un scénario peut l'imposer
  function estNombre(f) { return NUM.test(String(f == null ? '' : f)); }
  function nombreDe(f) { return Number(String(f).replace('%', '').replace(',', '.')); }
  function liste(m) { var s = m && m.donnees && m.donnees.scenarios; return s && s.length ? s : [{ nom: '', valeurs: {} }]; } // un modèle sans scénario (anciens) = un seul, sans nom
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
  function corps(m) {
    var d = m.donnees || {}, o = { variables: (d.variables || []).filter(function (v) { return String(v.nom || '').trim() || String(v.formule || '').trim(); }).map(function (v) { var x = { nom: String(v.nom || '').trim(), formule: String(v.formule == null ? '' : v.formule).trim() }; if (v.enr) x.enr = true; if (v.src) x.src = v.src; return x; }) };
    if (d.scenarios && d.scenarios.length) o.scenarios = d.scenarios.slice(0, 3).map(function (s) { var v = {}; Object.keys(s.valeurs || {}).forEach(function (k) { var x = s.valeurs[k]; if (x !== '' && x != null && isFinite(Number(x))) v[k] = Number(x); }); var dt = {}; Object.keys(s.dates || {}).forEach(function (k) { if (/^\d{4}-\d{2}-\d{2}$/.test(s.dates[k] || '')) dt[k] = s.dates[k]; }); var r = { nom: s.nom, valeurs: v }; if (Object.keys(dt).length) r.dates = dt; return r; });
    if (d.trace) o.trace = d.trace; if (d.mois) o.mois = d.mois; if (d.seuil !== '' && d.seuil != null) o.seuil = d.seuil;
    var b = d.but; if (b && b.volet && b.variable && b.cible !== '' && b.cible != null && isFinite(Number(b.cible))) { o.but = { volet: b.volet, variable: b.variable, cible: Number(b.cible) }; if (/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) o.but.date = b.date; }
    if (d.priorite && d.priorite.length) o.priorite = d.priorite.slice();
    var uy = uniteDe(m); if (uy) o.unites = { y: { t: uy.t, u: uy.u } };
    if (d.freq) { o.freq = d.freq; if (d.pas) o.pas = d.pas; if (d.style) o.style = d.style; } // réglages du graphique (fréquence, intervalle, affichage) enregistrés avec le modèle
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
    liste(m).forEach(function (x, i) { var v = vue(m, i), nom = TMT.boucle.tracee(v), r = calcul(v), s = nom && r.series[nom]; if (!s) return; var p = s.filter(function (y) { return y != null && isFinite(y); }); if (p.length < 2) return; p.forEach(function (y) { if (y < lo) lo = y; if (y > hi) hi = y; }); ser.push({ nom: x.nom, p: p }); });
    if (!ser.length) return '';
    if (!(hi > lo)) hi = lo + 1;
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' + ser.map(function (x) { var n = x.p.length, d = x.p.map(function (y, k) { return (k / (n - 1) * (W - 4) + 2).toFixed(1) + ',' + (H - 3 - (H - 6) * ((y - lo) / (hi - lo))).toFixed(1); }).join(' '); return '<polyline fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" style="stroke:' + (TONE[x.nom] || 'var(--text-light)') + '" points="' + d + '"/>'; }).join('') + '</svg>';
  }
  // Éditeur d'un modèle (maquette v15, « bulles ») : le NOM est le titre (champ en place ; opts.titreHors = le titre vit dans la barre du haut de la page), puis UN tableau variables × Prudent/Réaliste/Ambitieux en lignes de verre arrondies ; les valeurs à écrire sont en violet, sans contour ni case ; case vide = tiret pâle = simple analyse, case remplie = prévision.
  // m : le modèle modifié sur place ; onChange : appelé après chaque modification ; opts.domaines(panneau, ajouter, noms) : branche « + Variable » ; renvoie { node, refresh, titre }.
  function editor(m, onChange, opts) {
    var box = el('div', 'scEd'), tblRef = null, titre = null;
    function vars() { return m.donnees.variables; }
    function scs() { if (!m.donnees.scenarios || !m.donnees.scenarios.length) m.donnees.scenarios = NOMS.map(function (n) { return { nom: n, valeurs: {} }; }); return m.donnees.scenarios; }
    function changed() { if (onChange) onChange(); }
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
      tblRef.textContent = ''; var sc = scs(), ks = cles(vars());
      var hd = el('div', 'scRow scHeadRow'); hd.appendChild(el('span', 'scCell scName', tr('Variable')));
      sc.forEach(function (s) { hd.appendChild(el('span', 'scCell scHead', etiq(s.nom))); }); hd.appendChild(el('span', 'scCell')); tblRef.appendChild(hd);
      vars().forEach(function (v, vi) {
        var row = el('div', 'scRow'), nom = ks[vi], num = !String(v.formule || '').trim() || estNombre(v.formule);
        var c0 = el('span', 'scCell scName'), nb0 = el('span', 'scNmBox'), nm = el('span', 'scNm'); edit(nm, function () { return v.nom || ''; }, tr('Nom'), function (x) { v.nom = x; });
        nb0.appendChild(nm); c0.appendChild(nb0); row.appendChild(c0);
        sc.forEach(function (s) {
          var c = el('span', 'scCell scNum');
          if (!num) { c.appendChild(el('span', 'scDash', '–')); row.appendChild(c); return; } // une variable à formule se calcule : pas de nombre à imposer
          edit(c, function () { var x = s.valeurs && s.valeurs[nom]; return x == null ? '' : String(x); }, String(v.formule || '').trim() ? String(v.formule).trim() : '–', function (x, live) { var t = String(x).replace(',', '.').trim(); s.valeurs = s.valeurs || {}; if (t === '' || !isFinite(Number(t))) delete s.valeurs[nom]; else s.valeurs[nom] = Number(t); if (live) changed(); }, true, null, function () { return uniteNom(m); });
          row.appendChild(c);
        });
        var rc = el('span', 'scCell scRemoveCell'); // retrait comme partout : croix officielle, puis confirmation maison ; seule la ligne du modèle part, jamais les données d'origine
        rc.appendChild(TMT.ui.removeBtn(function () { TMT.ui.confirm(tr('Supprimer la variable') + ' « ' + (v.nom || tr('Variable')) + ' » ?', { ok: tr('Supprimer'), danger: true }).then(function (yes) { if (!yes) return; vars().splice(vars().indexOf(v), 1); table(); changed(); }); }, tr('Supprimer') + ' ' + (v.nom || tr('Variable')))); row.appendChild(rc);
        tblRef.appendChild(row);
        { // partie ABSCISSE (X) de la variable : sa date, propre à chaque scénario (la partie du dessus = valeurs en unité Y) ; tiret = le scénario ne la change pas
          var dr = el('div', 'scRow scDetail'); dr.appendChild(el('span', 'scCell scName', tr('Date')));
          sc.forEach(function (s) { var c = el('span', 'scCell scNum'); edit(c, function () { return (s.dates && s.dates[nom]) || ''; }, '–', function (x) { s.dates = s.dates || {}; if (/^\d{4}-\d{2}-\d{2}$/.test(x)) s.dates[nom] = x; else delete s.dates[nom]; }, false, 'date'); dr.appendChild(c); });
          dr.appendChild(el('span', 'scCell')); tblRef.appendChild(dr);
        }
      });
    }
    var adv = null, advOpen = false, ub = null, addBtn = null;
    function unitsOk() { return !!(uniteDe(m) && String(m.nom || '').trim()); } // étape 1 complète : un nom ET une unité
    var etape = !m.id && !vars().some(function (v) { return String(v.nom || '').trim(); }) ? 1 : 2; // ÉTAPE 1 : nom + unité, puis « Suivant » ; ÉTAPE 2 : le tableau (un ancien modèle ouvre directement l'étape 2)
    function signal() { if (opts && opts.onEtape) opts.onEtape(etape, unitsOk()); }
    function layout() { if (opts && opts.titreHors && titre) { if (etape === 1) { titre.classList.add('scNameIn'); if (titre.parentNode !== box) box.insertBefore(titre, box.firstChild); } else { titre.classList.remove('scNameIn'); if (titre.parentNode === box) box.removeChild(titre); } } if (ub) ub.style.display = etape === 1 ? '' : 'none'; [tblRef, addBtn, adv].forEach(function (e) { if (e) e.style.display = etape === 2 ? '' : 'none'; }); signal(); }
    var unitMenu = false;
    function unitsDraw() { // une question, un menu déroulant groupé (Temps, Argent, Nombre) : l'unité exacte en une seule sélection
      ub.textContent = ''; var d = m.donnees, cur = uniteDe(m);
      ub.appendChild(el('p', 'scQ', tr('Quelle unité voulez-vous ?')));
      var wr = el('div', 'statsPeriodMenuWrap aiArrPickWrap'), pb = el('button', 'aiArrPick' + (cur ? ' ok' : '')); pb.type = 'button'; pb.setAttribute('aria-haspopup', 'listbox'); pb.setAttribute('aria-expanded', unitMenu ? 'true' : 'false');
      pb.appendChild(el('span', null, tr(cur ? cur.u : 'Choisir'))); pb.appendChild(TMT.ui.chev(unitMenu));
      pb.addEventListener('click', function () { unitMenu = !unitMenu; unitsDraw(); });
      wr.appendChild(pb);
      if (unitMenu) {
        var pm = el('div', 'statsPeriodMenu aiArrPickMenu scUnitMenu'); pm.setAttribute('role', 'listbox');
        TYPES.forEach(function (t) {
          pm.appendChild(el('div', 'scUnitG', tr(t[1])));
          t[2].forEach(function (u) { var on = cur && cur.u === u, it = el('button', 'statsPeriodMenuItem' + (on ? ' active' : ''), tr(u)); it.type = 'button'; it.setAttribute('role', 'option'); it.setAttribute('aria-selected', on ? 'true' : 'false'); it.addEventListener('click', function () { d.unites = { y: { t: t[0], u: u } }; unitMenu = false; unitsDraw(); layout(); table(); advDraw(); changed(); }); pm.appendChild(it); });
        });
        wr.appendChild(pm);
      }
      ub.appendChild(wr); ub.appendChild(el('p', 'scNote', tr('Le temps (jours, semaines…) se règle avec la fréquence du graphique.')));
    }
    function noms() { var seen = {}, out = []; vars().forEach(function (v) { var n = String(v.nom || '').trim(), k = n.toLowerCase(); if (n && !seen[k]) { seen[k] = 1; out.push(n); } }); return out; }
    function ordre() { var p = (m.donnees.priorite || []).filter(function (n) { return noms().indexOf(n) >= 0; }); noms().forEach(function (n) { if (p.indexOf(n) < 0) p.push(n); }); return p; }
    function glisser(list) { // réordonnancement = glisser-déposer, à la poignée ≡
      [].slice.call(list.querySelectorAll('.scHandle')).forEach(function (h) {
        h.addEventListener('pointerdown', function (e) {
          e.preventDefault(); var row = h.parentNode; try { h.setPointerCapture(e.pointerId); } catch (x) { /* ignoré */ } row.classList.add('drag');
          function mv(ev) { var rows = [].slice.call(list.children).filter(function (r) { return r !== row; }); for (var i = 0; i < rows.length; i++) { var b = rows[i].getBoundingClientRect(); if (ev.clientY < b.top + b.height / 2) { list.insertBefore(row, rows[i]); return; } } list.appendChild(row); }
          function up() { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); row.classList.remove('drag'); m.donnees.priorite = [].slice.call(list.children).map(function (r) { return r.getAttribute('data-nom'); }); changed(); }
          h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
        });
      });
    }
    function advDraw() { // « Avancé » : bouton classique violet à droite ; dessous, UN seul but par modèle (volet, variable, cible, date) puis l'ordre de priorité des variables
      adv.textContent = ''; var wrap = el('div', 'objField objGuideRow' + (advOpen ? ' open' : '')), head = el('button', 'objGuideHead objAdvHead cmpToggle'); head.type = 'button'; head.setAttribute('aria-expanded', advOpen ? 'true' : 'false');
      var tx = el('span', 'objGuideTxt'); tx.appendChild(el('span', 'cmpBlockTitle', tr('Avancé'))); head.appendChild(tx); head.appendChild(el('span', 'cmpChev' + (advOpen ? ' open' : '')));
      head.addEventListener('click', function () { advOpen = !advOpen; advDraw(); }); wrap.appendChild(head); adv.appendChild(wrap); if (!advOpen) return;
      var d = m.donnees, b = d.but || null;
      adv.appendChild(el('div', 'otLabel', tr('But')));
      var sg = el('div', 'cmpSeg'); sg.setAttribute('role', 'group'); sg.setAttribute('aria-label', tr('Volet'));
      var yt = uniteDe(m), vOpts = yt ? (yt.t === 'heure' ? [['temps', 'Temps', true]] : yt.t === 'devise' ? [['capital', 'Capital', true]] : [['autre', 'Nombre', true]]) : [['temps', 'Temps', true], ['capital', 'Capital', true]]; // le but s'exprime dans l'unité Y du modèle
      vOpts.forEach(function (o) {
        var bt = el('button', b && b.volet === o[0] ? 'active' : '', tr(o[1])); bt.type = 'button'; bt.setAttribute('aria-pressed', b && b.volet === o[0] ? 'true' : 'false'); if (!o[2]) { bt.disabled = true; bt.setAttribute('aria-disabled', 'true'); }
        bt.addEventListener('click', function () { d.but = { volet: o[0], variable: '', cible: '', date: '' }; advDraw(); changed(); }); sg.appendChild(bt);
      }); adv.appendChild(sg);
      if (b && b.volet) {
        var cand = vars().filter(function (v) { return String(v.nom || '').trim() && voletDe(v) === b.volet; }), vs = [], seen = {}; cand.forEach(function (v) { var k = String(v.nom).trim(); if (!seen[k.toLowerCase()]) { seen[k.toLowerCase()] = 1; vs.push(v); } });
        if (!vs.length) adv.appendChild(el('div', 'otNote', tr('Aucune variable de ce volet dans ce modèle.')));
        else {
          var sv = el('div', 'cmpSeg scButVars'); sv.setAttribute('role', 'group'); sv.setAttribute('aria-label', tr('Variable'));
          vs.forEach(function (v) { var n = String(v.nom).trim(), bt = el('button', b.variable === n ? 'active' : '', n); bt.type = 'button'; bt.setAttribute('aria-pressed', b.variable === n ? 'true' : 'false'); bt.addEventListener('click', function () { b.variable = n; advDraw(); changed(); }); sv.appendChild(bt); });
          adv.appendChild(sv);
          if (b.variable) {
            var u = uniteNom(m), tb = el('div', 'scTable scAdvTable'), r1 = el('div', 'scRow'), r2 = el('div', 'scRow'), c1 = el('span', 'scCell scNum'), c2 = el('span', 'scCell scNum');
            r1.appendChild(el('span', 'scCell scName', tr('Cible'))); edit(c1, function () { return b.cible === '' || b.cible == null ? '' : String(b.cible); }, '–', function (x, live) { var t = String(x).replace(',', '.').trim(); b.cible = t !== '' && isFinite(Number(t)) ? Number(t) : ''; if (live) changed(); }, true, null, function () { return u; }); r1.appendChild(c1);
            r2.appendChild(el('span', 'scCell scName', tr('Date'))); edit(c2, function () { return b.date || ''; }, '–', function (x) { b.date = /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : ''; }, false, 'date'); r2.appendChild(c2);
            tb.appendChild(r1); tb.appendChild(r2); adv.appendChild(tb);
          }
        }
        var rm = el('div', 'scAdvRm'); rm.appendChild(TMT.ui.removeBtn(function () { delete d.but; advDraw(); changed(); }, tr('Retirer le but'))); adv.appendChild(rm);
      }
      var ns = ordre(); if (ns.length > 1) {
        adv.appendChild(el('div', 'otLabel', tr('Priorité'))); var lst = el('div', 'scPrio');
        ns.forEach(function (n, i) { var r = el('div', 'scRow scPrioRow'); r.setAttribute('data-nom', n); r.appendChild(el('span', 'scHandle', '≡')); r.appendChild(el('span', 'scCell scName', n)); lst.appendChild(r); });
        adv.appendChild(lst); glisser(lst);
      }
    }
    function draw() {
      box.textContent = '';
      var t = el('input', 'scTitle'); t.type = 'text'; t.value = m.nom == null ? '' : m.nom; t.placeholder = tr('Nom'); t.setAttribute('aria-label', tr('Nom')); t.setAttribute('autocomplete', 'off'); t.spellcheck = false;
      t.addEventListener('input', function () { m.nom = t.value; changed(); }); titre = t; if (!(opts && opts.titreHors)) box.appendChild(t);
      ub = el('div', 'scUnits'); box.appendChild(ub); unitsDraw();
      tblRef = el('div', 'scTable'); box.appendChild(tblRef); table();
      var add = el('button', 'cmpAdd otAdd'); add.type = 'button'; add.appendChild(el('b', null, '+')); add.appendChild(el('span', null, tr('Variable')));
      var panel = el('div', 'scPanel hidden');
      add.addEventListener('click', function () { var yt = uniteDe(m), ty = yt && typeDe(yt.t); if (opts && opts.domaines && !(ty && !ty[3])) { panel.classList.toggle('hidden'); if (!panel.classList.contains('hidden')) { panel.textContent = ''; opts.domaines(panel, function (v) { vars().push(v); panel.classList.add('hidden'); table(); changed(); }, vars().map(function (x) { return String(x.nom || '').trim(); }), ty ? ty[3] : null); } return; } vars().push({ nom: '', formule: '' }); table(); changed(); });
      addBtn = add; box.appendChild(add); box.appendChild(panel); adv = el('div', 'tasksAdv scAdvBox'); box.appendChild(adv); advDraw(); layout(); // « + Variable » ouvre juste dessous les cases de domaine (Temps, Capital, Client, Team)
    }
    draw();
    return { node: box, refresh: function () {}, titre: titre, etape: function () { return etape; }, unitsOk: unitsOk, suivant: function () { if (etape === 1 && unitsOk()) { etape = 2; table(); advDraw(); layout(); changed(); } } };
  }
  TMT.scenarios = { uniteNom: uniteNom, uniteDe: uniteDe, etiq: etiq, cles: cles, phrase: phrase, phrases: phrases, vide: vide, copie: copie, corps: corps, calcul: calcul, editor: editor, mini: mini, TONE: TONE, liste: liste, vue: vue, NOMS: NOMS };
})();
