/* Éditeur UNIQUE d'un modèle du Graphique (« Simulation boucle », 22 déc. 2026) : un nom, une courbe tracée, des variables sur mesure { nom, formule } — aucune date.
   Utilisé par la feuille « Scénarios » du Graphique (objectifs-temps.js) ET par la fenêtre Noèsis (discussion-noesis-modeles.js) : jamais recopié (R29).
   Le calcul est dans boucle.js ; chaque frappe recalcule et appelle onChange (le Graphique se redessine tout de suite). */
(function () {
  'use strict';
  var TMT = window.TMT || (window.TMT = {});
  var tr = function (s) { return (typeof TMT.tr === 'function') ? TMT.tr(s) : s; };
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function nb(v) { return Number(v).toLocaleString('fr-CA', { maximumFractionDigits: 2 }); }

  function vide() { return { id: null, nom: '', donnees: { variables: [{ nom: '', formule: '' }] } }; }
  function copie(m) { var c = JSON.parse(JSON.stringify(m)); c.id = null; c.nom = (c.nom || '') + ' ' + tr('(copie)'); delete c.updatedAt; return c; }
  // Corps envoyé au serveur : lignes vides retirées, rien d'autre.
  function corps(m) {
    var d = m.donnees || {}, o = { variables: (d.variables || []).filter(function (v) { return String(v.nom || '').trim() || String(v.formule || '').trim(); }).map(function (v) { return { nom: String(v.nom || '').trim(), formule: String(v.formule == null ? '' : v.formule).trim() }; }) };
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
    return h ? tr('Vous atteignez') + ' ' + nb(d.seuil) + ' ' + tr('en') + ' ' + moisAnnee(h.date) + '.' : tr('Le seuil de') + ' ' + nb(d.seuil) + ' ' + tr('n’est pas atteint en') + ' ' + (d.mois || TMT.boucle.MOIS) + ' ' + tr('mois') + '.';
  }
  // m : le modèle modifié sur place ; onChange : appelé après chaque modification ; renvoie { node, refresh }.
  function editor(m, onChange) {
    var box = el('div', 'scEd'), rows = [], sel = null, resRef = null;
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
      if (resRef) resRef.textContent = phrase(m);
      if (sel) { // choix de la courbe : les noms des variables
        var cur = tn || '', names = vars().map(function (v) { return String(v.nom || '').trim(); }).filter(Boolean);
        sel.textContent = ''; names.forEach(function (n) { var o = el('option', null, n); o.value = n; sel.appendChild(o); }); sel.value = cur; sel.disabled = !names.length;
      }
    }
    function draw() {
      box.textContent = ''; rows = [];
      box.appendChild(field('otModIn', m.nom, tr('Nom du scénario'), function (v) { m.nom = v; }, tr('Nom du scénario')));
      var lab = el('div', 'otLabel', tr('Courbe tracée')); box.appendChild(lab);
      sel = el('select', 'otModIn'); sel.setAttribute('aria-label', tr('Courbe tracée'));
      sel.addEventListener('change', function () { m.donnees.trace = sel.value; changed(); }); box.appendChild(sel);
      var res = el('div', 'otNote scRes'); box.appendChild(res); resRef = res; // résultat en une phrase, sous la courbe tracée
      function num(label, key, ph) { var l = el('div', 'otLabel', label); box.appendChild(l); var i = el('input', 'otModIn'); i.type = 'number'; i.inputMode = 'decimal'; i.step = 'any'; i.placeholder = ph; i.setAttribute('aria-label', label); i.value = m.donnees[key] == null ? '' : m.donnees[key]; i.addEventListener('input', function () { if (i.value === '') delete m.donnees[key]; else m.donnees[key] = Number(i.value); changed(); }); box.appendChild(i); }
      num(tr('Durée en mois'), 'mois', String(TMT.boucle.MOIS)); num(tr('Seuil à atteindre (facultatif)'), 'seuil', '1 000 000');
      vars().forEach(function (v, vi) {
        var card = el('div', 'otModLine'); card.style.position = 'relative';
        card.appendChild(field('otModIn', v.nom, tr('Nom de la variable'), function (x) { v.nom = x; }));
        card.appendChild(field('otModIn', v.formule, tr('Valeur ou formule'), function (x) { v.formule = x; }));
        var note = el('div', 'otNote scNote'); card.appendChild(note); rows.push({ v: v, note: note });
        if (vars().length > 1) { var rm = el('button', 'cmpRemove cmpRemove--corner'); rm.type = 'button'; rm.setAttribute('aria-label', tr('Retirer')); rm.addEventListener('click', function () { vars().splice(vi, 1); draw(); changed(); }); card.appendChild(rm); }
        box.appendChild(card);
      });
      var add = el('button', 'cmpAdd otAdd'); add.type = 'button'; add.appendChild(el('b', null, '+')); add.appendChild(el('span', null, tr('Variable')));
      add.addEventListener('click', function () { vars().push({ nom: '', formule: '' }); draw(); var ins = box.querySelectorAll('.otModLine .otModIn'); if (ins.length >= 2) ins[ins.length - 2].focus(); changed(); });
      box.appendChild(add); refresh();
    }
    draw();
    return { node: box, refresh: refresh };
  }
  TMT.scenarios = { phrase: phrase, vide: vide, copie: copie, corps: corps, calcul: calcul, editor: editor };
})();
