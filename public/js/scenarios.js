/* Éditeur UNIQUE d'un MODÈLE du Graphique (« Simulation boucle », 22 déc. 2026) : un nom, une courbe tracée, des variables { nom, formule } — aucune date — et jusqu'à 3 SCÉNARIOS (Prudent / Réaliste / Ambitieux) qui imposent chacun leurs nombres aux variables numériques.
   Utilisé par la Bibliothèque du Graphique (objectifs-temps.js) (objectifs-temps.js) ET par la fenêtre Noèsis (discussion-noesis-modeles.js) : jamais recopié (R29).
   Le calcul est dans boucle.js ; chaque frappe recalcule et appelle onChange (le Graphique se redessine tout de suite). */
(function () {
  'use strict';
  var TMT = window.TMT || (window.TMT = {});
  var tr = function (s) { return (typeof TMT.tr === 'function') ? TMT.tr(s) : s; };
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function nb(v) { return Number(v).toLocaleString('fr-CA', { maximumFractionDigits: 2 }); }

  var NOMS = ['Prudent', 'Réaliste', 'Ambitieux']; // les 3 scénarios d'un modèle, dans cet ordre
  function vide() { return { id: null, nom: '', donnees: { variables: [{ nom: '', formule: '' }], scenarios: NOMS.map(function (n) { return { nom: n, valeurs: {} }; }) } }; }
  var NUM = /^\s*-?\d+([.,]\d+)?\s*%?\s*$/; // une valeur numérique simple (formule sans calcul) : un scénario peut l'imposer
  function estNombre(f) { return NUM.test(String(f == null ? '' : f)); }
  function nombreDe(f) { return Number(String(f).replace('%', '').replace(',', '.')); }
  function liste(m) { var s = m && m.donnees && m.donnees.scenarios; return s && s.length ? s : [{ nom: '', valeurs: {} }]; } // un modèle sans scénario (anciens) = un seul, sans nom
  // Le modèle vu par UN scénario : mêmes variables, les nombres imposés remplacent les formules numériques.
  function vue(m, i) {
    var d = m.donnees || {}, sc = liste(m)[i] || liste(m)[0], vals = sc.valeurs || {};
    var vars = (d.variables || []).map(function (v) { var n = String(v.nom || '').trim(), x = vals[n]; if (x == null || x === '' || !estNombre(v.formule)) return v; return { nom: v.nom, enr: v.enr, formule: /%\s*$/.test(String(v.formule)) ? x + '%' : String(x) }; });
    return { id: m.id, nom: m.nom, scenario: sc.nom || '', donnees: { variables: vars, trace: d.trace, mois: d.mois, seuil: d.seuil } };
  }
  function copie(m) { var c = JSON.parse(JSON.stringify(m)); c.id = null; c.nom = (c.nom || '') + ' ' + tr('(copie)'); delete c.updatedAt; return c; }
  // Corps envoyé au serveur : lignes vides retirées, rien d'autre.
  function corps(m) {
    var d = m.donnees || {}, o = { variables: (d.variables || []).filter(function (v) { return String(v.nom || '').trim() || String(v.formule || '').trim(); }).map(function (v) { var x = { nom: String(v.nom || '').trim(), formule: String(v.formule == null ? '' : v.formule).trim() }; if (v.enr) x.enr = true; return x; }) };
    if (d.scenarios && d.scenarios.length) o.scenarios = d.scenarios.slice(0, 3).map(function (s) { var v = {}; Object.keys(s.valeurs || {}).forEach(function (k) { var x = s.valeurs[k]; if (x !== '' && x != null && isFinite(Number(x))) v[k] = Number(x); }); return { nom: s.nom, valeurs: v }; });
    if (d.trace) o.trace = d.trace; if (d.mois) o.mois = d.mois; if (d.seuil !== '' && d.seuil != null) o.seuil = d.seuil;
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
  // m : le modèle modifié sur place ; onChange : appelé après chaque modification ; opts.biblio : variables de la bibliothèque [{ nom, valeur }] ; renvoie { node, refresh }.
  function editor(m, onChange, opts) {
    var box = el('div', 'scEd'), rows = [], sel = null, resRef = null, gridRef = null, biblio = (opts && opts.biblio) || [];
    function vars() { return m.donnees.variables; }
    function changed() { refresh(); if (onChange) onChange(); }
    function field(cls, val, ph, set, extra) {
      var i = el('input', cls); i.type = 'text'; i.value = val == null ? '' : val; i.placeholder = ph || ''; i.setAttribute('autocomplete', 'off'); i.setAttribute('autocapitalize', 'off'); i.spellcheck = false;
      if (extra) i.setAttribute('aria-label', extra);
      i.addEventListener('input', function () { set(i.value); changed(); }); return i;
    }
    function refresh() {
      var r = calcul(m), tn = TMT.boucle.tracee(m);
      rows.forEach(function (x) {
        var v = x.v, nom = String(v.nom || '').trim(), e = r.erreurs[nom], s = r.series[nom];
        if (!nom && !String(v.formule || '').trim()) { x.note.textContent = ''; return; }
        if (e) { x.note.textContent = tr('Erreur') + ' : ' + tr(e); return; }
        if (!s || s[0] == null) { x.note.textContent = ''; return; }
        var a = s[0], z = s[s.length - 1];
        x.note.textContent = (a === z ? nb(a) : nb(a) + ' → ' + nb(z));
      });
      if (resRef) { resRef.textContent = ''; phrases(m).forEach(function (p) { if (p.texte) resRef.appendChild(el('div', 'scResLine', (p.nom ? p.nom + ' : ' : '') + p.texte)); }); }
      if (sel) { // choix de la courbe : les noms des variables
        var cur = tn || '', names = vars().map(function (v) { return String(v.nom || '').trim(); }).filter(Boolean);
        sel.textContent = ''; names.forEach(function (n) { var o = el('option', null, n); o.value = n; sel.appendChild(o); }); sel.value = cur; sel.disabled = !names.length;
      }
    }
    function grille() { // variables × scénarios : une case par variable numérique et par scénario ; vide = la valeur du modèle
      gridRef.textContent = ''; var sc = m.donnees.scenarios; if (!sc || !sc.length) return;
      var nums = vars().filter(function (v) { return !v.enr && String(v.nom || '').trim() && estNombre(v.formule); }); // seules les hypothèses reçoivent un nombre par scénario if (!nums.length) return;
      var cols = '1fr' + sc.map(function () { return ' 72px'; }).join('');
      var hd = el('div', 'scGridRow scGridHead'); hd.style.gridTemplateColumns = cols; hd.appendChild(el('span', null, tr('Variable'))); sc.forEach(function (s) { hd.appendChild(el('span', null, tr(s.nom))); }); gridRef.appendChild(hd);
      nums.forEach(function (v) {
        var nom = String(v.nom).trim(), row = el('div', 'scGridRow cmpSepRow'); row.style.gridTemplateColumns = cols; row.appendChild(el('span', 'scGridName', nom));
        sc.forEach(function (s) {
          var i = el('input', 'otModIn scCell'); i.type = 'text'; i.inputMode = 'decimal'; i.setAttribute('autocomplete', 'off'); i.setAttribute('aria-label', nom + ' — ' + tr(s.nom)); i.placeholder = String(nombreDe(v.formule)); i.value = s.valeurs && s.valeurs[nom] != null ? s.valeurs[nom] : '';
          i.addEventListener('input', function () { s.valeurs = s.valeurs || {}; var t = i.value.replace(',', '.').trim(); if (t === '' || !isFinite(Number(t))) delete s.valeurs[nom]; else s.valeurs[nom] = Number(t); changed(); });
          row.appendChild(i);
        }); gridRef.appendChild(row);
      });
    }
    function draw() {
      box.textContent = ''; rows = [];
      box.appendChild(field('otModIn', m.nom, tr('Nom du modèle'), function (v) { m.nom = v; }, tr('Nom du modèle')));
      var lab = el('div', 'otLabel', tr('Courbe tracée')); box.appendChild(lab);
      sel = el('select', 'otModIn'); sel.setAttribute('aria-label', tr('Courbe tracée'));
      sel.addEventListener('change', function () { m.donnees.trace = sel.value; changed(); }); box.appendChild(sel);
      function num(label, key, ph) { var l = el('div', 'otLabel', label); box.appendChild(l); var i = el('input', 'otModIn'); i.type = 'number'; i.inputMode = 'decimal'; i.step = 'any'; i.placeholder = ph; i.setAttribute('aria-label', label); i.value = m.donnees[key] == null ? '' : m.donnees[key]; i.addEventListener('input', function () { if (i.value === '') delete m.donnees[key]; else m.donnees[key] = Number(i.value); changed(); }); box.appendChild(i); }
      num(tr('Durée en mois'), 'mois', String(TMT.boucle.MOIS)); num(tr('Montant à atteindre (facultatif)'), 'seuil', '1 000 000');
      function cartes(titre, enr) {
        var list = vars().filter(function (v) { return !!v.enr === enr; }); if (!list.length && enr) return;
        box.appendChild(el('div', 'otLabel', titre));
        list.forEach(function (v) {
          var card = el('div', 'otModLine'); card.style.position = 'relative';
          card.appendChild(field('otModIn', v.nom, tr('Nom'), function (x) { v.nom = x; grille(); }));
          card.appendChild(field('otModIn', v.formule, tr(enr ? 'Valeur de départ' : 'Valeur ou formule'), function (x) { v.formule = x; grille(); }));
          var note = el('div', 'otNote scNote'); card.appendChild(note); rows.push({ v: v, note: note });
          if (vars().length > 1) { var rm = el('button', 'cmpRemove cmpRemove--corner'); rm.type = 'button'; rm.setAttribute('aria-label', tr('Retirer')); rm.addEventListener('click', function () { vars().splice(vars().indexOf(v), 1); draw(); changed(); }); card.appendChild(rm); }
          box.appendChild(card);
        });
      }
      cartes(tr('Point de départ'), true);
      if (biblio.length) { // une variable enregistrée (Capital, Chrono, Tâches…) : son nom et sa valeur d'aujourd'hui entrent dans le modèle comme point de départ
        var pick = el('select', 'otModIn'); pick.setAttribute('aria-label', tr('Variable enregistrée'));
        var o0 = el('option', null, '+ ' + tr('Variable enregistrée')); o0.value = ''; pick.appendChild(o0);
        biblio.forEach(function (b, k) { var o = el('option', null, b.nom + (b.unite ? ' (' + b.unite + ')' : '')); o.value = String(k); pick.appendChild(o); });
        pick.addEventListener('change', function () { var b = biblio[Number(pick.value)]; if (!b) return; var vv = vars(); if (vv.length === 1 && !vv[0].nom && !vv[0].formule) vv.pop(); vv.push({ nom: b.nom, formule: String(b.valeur), enr: true }); draw(); changed(); });
        box.appendChild(pick);
      }
      cartes(tr('Hypothèses'), false);
      var add = el('button', 'cmpAdd otAdd'); add.type = 'button'; add.appendChild(el('b', null, '+')); add.appendChild(el('span', null, tr('Hypothèse')));
      add.addEventListener('click', function () { vars().push({ nom: '', formule: '' }); draw(); var ins = box.querySelectorAll('.otModLine .otModIn'); if (ins.length >= 2) ins[ins.length - 2].focus(); changed(); });
      box.appendChild(add);
      box.appendChild(el('div', 'otLabel', tr('Scénarios')));
      gridRef = el('div', 'scGrid'); box.appendChild(gridRef);
      var sc = m.donnees.scenarios;
      if (!sc || sc.length < 3) {
        var ad = el('button', 'cmpAdd otAdd'); ad.type = 'button'; ad.appendChild(el('b', null, '+')); ad.appendChild(el('span', null, tr('Scénario')));
        ad.addEventListener('click', function () {
          if (!m.donnees.scenarios || !m.donnees.scenarios.length) m.donnees.scenarios = [{ nom: NOMS[1], valeurs: {} }]; // le modèle d'avant devient « Réaliste »
          var used = m.donnees.scenarios.map(function (s) { return s.nom; }), nom = NOMS.filter(function (n) { return used.indexOf(n) < 0; })[0]; if (!nom) return;
          m.donnees.scenarios.push({ nom: nom, valeurs: {} }); m.donnees.scenarios.sort(function (a, b) { return NOMS.indexOf(a.nom) - NOMS.indexOf(b.nom); }); draw(); changed();
        }); box.appendChild(ad);
      }
      var res = el('div', 'otNote scRes'); box.appendChild(res); resRef = res; // résultat : une phrase par scénario
      grille(); refresh();
    }
    draw();
    return { node: box, refresh: refresh };
  }
  TMT.scenarios = { phrase: phrase, phrases: phrases, vide: vide, copie: copie, corps: corps, calcul: calcul, editor: editor, liste: liste, vue: vue, NOMS: NOMS };
})();
