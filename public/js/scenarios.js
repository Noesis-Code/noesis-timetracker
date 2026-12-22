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
  // Éditeur d'un modèle : le NOM est le titre (champ en place), puis UN tableau variables × Prudent/Réaliste/Ambitieux au design du module Horaire (classes .horaireSheet*, R29) ; case vide = tiret pâle = simple analyse, case remplie = prévision.
  // m : le modèle modifié sur place ; onChange : appelé après chaque modification ; opts.ajout(addVar) : appelé pour brancher « + Variable » (lot suivant) ; renvoie { node, refresh }.
  function editor(m, onChange, opts) {
    var box = el('div', 'scEd'), ouvert = [], sel = null, resRef = null, tblRef = null;
    function vars() { return m.donnees.variables; }
    function scs() { if (!m.donnees.scenarios || !m.donnees.scenarios.length) m.donnees.scenarios = NOMS.map(function (n) { return { nom: n, valeurs: {} }; }); return m.donnees.scenarios; }
    function changed() { refresh(); if (onChange) onChange(); }
    function field(cls, val, ph, set, label) {
      var i = el('input', cls); i.type = 'text'; i.value = val == null ? '' : val; i.placeholder = ph || ''; i.setAttribute('autocomplete', 'off'); i.setAttribute('autocapitalize', 'off'); i.spellcheck = false;
      if (label) i.setAttribute('aria-label', label);
      i.addEventListener('input', function () { set(i.value); changed(); }); return i;
    }
    function refresh() {
      var r = calcul(m), tn = TMT.boucle.tracee(m);
      if (resRef) { resRef.textContent = ''; phrases(m).forEach(function (p) { if (p.texte) resRef.appendChild(el('div', 'scResLine', (p.nom ? p.nom + ' : ' : '') + p.texte)); }); }
      if (sel) { var names = vars().map(function (v) { return String(v.nom || '').trim(); }).filter(Boolean); sel.textContent = ''; names.forEach(function (n) { var o = el('option', null, n); o.value = n; sel.appendChild(o); }); sel.value = tn || ''; sel.disabled = !names.length; }
      void r;
    }
    function edit(cell, get, ph, set, numeric, kind) { // modification en place : le texte devient un champ, Entrée ou la sortie du champ valide (comme les tableaux du module Horaire)
      cell.classList.add('horaireSheetEdit');
      function show() { cell.classList.remove('editing'); cell.textContent = ''; var v = get(), aff = v === '' ? ph : (kind === 'date' ? new Date(v + 'T00:00:00').toLocaleDateString('fr-CA', { month: 'short', year: '2-digit' }) : v); cell.appendChild(el('span', v === '' ? 'scDash' : null, aff)); }
      cell.addEventListener('click', function () {
        if (cell.classList.contains('editing')) return; cell.classList.add('editing'); cell.textContent = '';
        var i = el('input', 'horaireSheetInput'); i.type = kind === 'date' ? 'date' : 'text'; if (numeric) i.inputMode = 'decimal'; i.value = get(); i.setAttribute('autocomplete', 'off'); i.spellcheck = false;
        i.addEventListener('input', function () { set(i.value, true); });
        i.addEventListener('blur', function () { set(i.value); show(); changed(); });
        i.addEventListener('keydown', function (e) { if (e.key === 'Enter') i.blur(); });
        cell.appendChild(i); i.focus(); i.select();
      });
      show();
    }
    function table() {
      tblRef.textContent = ''; var sc = scs(), ks = cles(vars());
      var hd = el('div', 'horaireSheetRow horaireSheetHead'); hd.appendChild(el('span', 'horaireSheetCell', tr('Variable')));
      sc.forEach(function (s) { var h = el('span', 'horaireSheetCell scHead', tr(s.nom)); h.style.color = TONE[s.nom] || ''; hd.appendChild(h); }); hd.appendChild(el('span', 'horaireSheetCell')); hd.appendChild(el('span', 'horaireSheetCell')); tblRef.appendChild(hd);
      vars().forEach(function (v, vi) {
        var row = el('div', 'horaireSheetRow'), nom = ks[vi], num = !String(v.formule || '').trim() || estNombre(v.formule);
        var c0 = el('span', 'horaireSheetCell'); edit(c0, function () { return v.nom || ''; }, tr('Nom'), function (x) { v.nom = x; }); row.appendChild(c0);
        sc.forEach(function (s) {
          var c = el('span', 'horaireSheetCell horaireSheetNum');
          if (!num) { c.appendChild(el('span', 'scDash', '–')); row.appendChild(c); return; } // une variable à formule se calcule : pas de nombre à imposer
          edit(c, function () { var x = s.valeurs && s.valeurs[nom]; return x == null ? '' : String(x); }, String(v.formule || '').trim() ? String(v.formule).trim() : '–', function (x, live) { var t = String(x).replace(',', '.').trim(); s.valeurs = s.valeurs || {}; if (t === '' || !isFinite(Number(t))) delete s.valeurs[nom]; else s.valeurs[nom] = Number(t); if (live) changed(); }, true);
          row.appendChild(c);
        });
        var cv = el('span', 'horaireSheetCell scChevCell'), cb = el('button', 'scChevBtn'); cb.type = 'button'; cb.setAttribute('aria-label', tr('Détails')); cb.setAttribute('aria-expanded', ouvert.indexOf(v) >= 0 ? 'true' : 'false'); cb.appendChild(el('span', 'cmpChev' + (ouvert.indexOf(v) >= 0 ? ' open' : ''))); cb.addEventListener('click', function () { var p = ouvert.indexOf(v); if (p >= 0) ouvert.splice(p, 1); else ouvert.push(v); table(); }); cv.appendChild(cb); row.appendChild(cv); // flèche à droite (R21) : la ligne se déroule sur place (R36)
        var rc = el('span', 'horaireSheetCell horaireSheetRemove'); // même retrait que les tableaux du module Horaire : croix officielle, puis confirmation maison ; seule la ligne du modèle part, jamais les données d'origine
        rc.appendChild(TMT.ui.removeBtn(function () { TMT.ui.confirm(tr('Supprimer la variable') + ' « ' + (v.nom || tr('Variable')) + ' » ?', { ok: tr('Supprimer'), danger: true }).then(function (yes) { if (!yes) return; vars().splice(vars().indexOf(v), 1); table(); changed(); }); }, tr('Supprimer') + ' ' + (v.nom || tr('Variable')))); row.appendChild(rc);
        tblRef.appendChild(row);
        if (ouvert.indexOf(v) >= 0) { // détail unique : la date à partir de laquelle la variable porte sa valeur, propre à chaque scénario ; tiret = le scénario ne la change pas
          var dr = el('div', 'horaireSheetRow scDetail'); dr.appendChild(el('span', 'horaireSheetCell scDetailLbl', tr('À partir de')));
          sc.forEach(function (s) {
            var c = el('span', 'horaireSheetCell horaireSheetNum');
            edit(c, function () { return (s.dates && s.dates[nom]) || ''; }, '–', function (x) { s.dates = s.dates || {}; if (/^\d{4}-\d{2}-\d{2}$/.test(x)) s.dates[nom] = x; else delete s.dates[nom]; }, false, 'date'); dr.appendChild(c);
          }); dr.appendChild(el('span', 'horaireSheetCell')); dr.appendChild(el('span', 'horaireSheetCell')); tblRef.appendChild(dr);
        }
      });
    }
    function draw() {
      box.textContent = '';
      box.appendChild(field('scTitle', m.nom, tr('Nom du modèle'), function (v) { m.nom = v; }, tr('Nom du modèle')));
      tblRef = el('div', 'horaireSheet scTable'); box.appendChild(tblRef); table();
      var add = el('button', 'cmpAdd otAdd'); add.type = 'button'; add.appendChild(el('b', null, '+')); add.appendChild(el('span', null, tr('Variable')));
      var panel = el('div', 'scPanel hidden');
      add.addEventListener('click', function () { if (opts && opts.domaines) { panel.classList.toggle('hidden'); if (!panel.classList.contains('hidden')) { panel.textContent = ''; opts.domaines(panel, function (v) { vars().push(v); panel.classList.add('hidden'); table(); changed(); }, vars().map(function (x) { return String(x.nom || '').trim(); })); } return; } vars().push({ nom: '', formule: '' }); table(); changed(); var ins = tblRef.querySelectorAll('.horaireSheetRow:last-child .horaireSheetCell:first-child'); if (ins.length) ins[ins.length - 1].click(); });
      box.appendChild(add); box.appendChild(panel); // « + Variable » ouvre juste dessous les cases de domaine (Temps, Capital, Client, Team)
      box.appendChild(el('div', 'otLabel', tr('Courbe tracée')));
      sel = el('select', 'otModIn'); sel.setAttribute('aria-label', tr('Courbe tracée')); sel.addEventListener('change', function () { m.donnees.trace = sel.value; changed(); }); box.appendChild(sel);
      function num(label, key, ph) { box.appendChild(el('div', 'otLabel', label)); var i = el('input', 'otModIn'); i.type = 'number'; i.inputMode = 'decimal'; i.step = 'any'; i.placeholder = ph; i.setAttribute('aria-label', label); i.value = m.donnees[key] == null ? '' : m.donnees[key]; i.addEventListener('input', function () { if (i.value === '') delete m.donnees[key]; else m.donnees[key] = Number(i.value); changed(); }); box.appendChild(i); }
      num(tr('Durée en mois'), 'mois', String(TMT.boucle.MOIS)); num(tr('Montant à atteindre (facultatif)'), 'seuil', '1 000 000');
      var res = el('div', 'otNote scRes'); box.appendChild(res); resRef = res;
      refresh();
    }
    draw();
    return { node: box, refresh: refresh };
  }
  TMT.scenarios = { cles: cles, phrase: phrase, phrases: phrases, vide: vide, copie: copie, corps: corps, calcul: calcul, editor: editor, mini: mini, TONE: TONE, liste: liste, vue: vue, NOMS: NOMS };
})();
