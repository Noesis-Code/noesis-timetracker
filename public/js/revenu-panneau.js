/* Panneau des scénarios de revenu (27 déc. 2026) : se déroule SOUS le graphique, sur place (R36, aucune fenêtre). Pastilles de scénarios, vues Détail / Comparer, réglage de la source choisie (points : on les glisse sur la ligne ;
   formule : un curseur par variable), cibles (étapes), variables des activités. Le tracé, lui, reste celui du graphique (js/objectifs-temps.js) : ce fichier ne dessine rien. Calcul : js/revenu.js. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {}, A = null, DAY = 86400000, ouvert = {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  function h(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function R() { return TMT.revenu; }
  function mois(j) { return new Date(j * DAY).toLocaleDateString('fr-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  function moisVal(j) { var d = new Date(j * DAY); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); }
  function moisJour(v) { var q = /^(\d{4})-(\d{2})$/.exec(v || ''); return q ? Math.floor(Date.UTC(+q[1], +q[2] - 1, 1) / DAY) : null; }
  function actNom(x) { if (x.act == null) return tr('Externe'); var a = A.acts().filter(function (q) { return String(q.id) === String(x.act); })[0]; return a ? a.name : tr('Activité'); }
  function chip(txt, on, col) { var b = h('button', 'otRevChip', null); b.type = 'button'; b.setAttribute('aria-pressed', on ? 'true' : 'false'); if (col) { var d = h('i', 'dot'); d.style.background = col; b.appendChild(d); } b.appendChild(document.createTextNode(txt)); return b; }
  function retirer(label, fn) { var b = h('button', 'cmpRemove cmpRemove--corner'); b.type = 'button'; b.setAttribute('aria-label', label); b.addEventListener('click', function (e) { e.stopPropagation(); fn(); }); return b; }
  function curseur(lab, k, val, def, mod, set, reset) { // un curseur par variable ; la ligne bouge en direct, la valeur s'écrit à la fin du geste
    var d = R().VARS[k], row = h('div', 'otRevRow'), out = h('output', null, String(val)), inp = h('input'), top = h('div', 'otRevTop');
    inp.type = 'range'; inp.min = d[1]; inp.max = d[2]; inp.step = d[3]; inp.value = val; top.appendChild(h('label', null, tr(d[0]) + (k === 'g' ? ' (%)' : ''))); top.appendChild(out);
    inp.addEventListener('input', function () { out.textContent = inp.value; set(+inp.value, false); }); inp.addEventListener('change', function () { set(+inp.value, true); });
    row.appendChild(top); row.appendChild(inp);
    if (mod) { var l = h('button', 'otRevLink', tr('Rétablir la valeur de l’activité')); l.type = 'button'; l.addEventListener('click', reset); row.appendChild(l); }
    return row;
  }
  function render(root) {
    if (!A || !root) return;
    var m = A.model();
    if (!m) { root.classList.add('hidden'); root.textContent = ''; return; }
    var r = A.data(), v = A.rv(), sc = A.sc(), x = A.src(), td = A.today(), D = v.vue !== 'C', again = function () { render(root); };
    root.classList.remove('hidden'); root.textContent = '';
    // pastilles de scénarios + vues
    var top = h('div', 'otRevChips');
    r.scenarios.forEach(function (s, i) {
      var b = chip(A.nomSc(s, i), i === v.sc); b.classList.add('otRevSc');
      b.addEventListener('click', function () {
        if (i !== v.sc) { v.sc = i; v.src = null; A.touch(true); again(); return; }
        var inp = h('input', 'otRevName'); inp.type = 'text'; inp.value = s.nom; inp.placeholder = A.nomSc(s, i); inp.maxLength = 40; b.textContent = ''; b.appendChild(inp); inp.focus();
        var fin = function () { s.nom = inp.value.trim(); A.touch(true); again(); }; inp.addEventListener('blur', fin); inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') inp.blur(); });
      });
      if (r.scenarios.length > 1) b.appendChild(retirer(tr('Retirer le scénario'), function () { r.scenarios.splice(i, 1); v.sc = Math.min(v.sc, r.scenarios.length - 1); v.src = null; A.touch(true); again(); }));
      top.appendChild(b);
    });
    if (r.scenarios.length < R().MAX_SC) { var plus = h('button', 'cmpAdd cmpAddSquare', null); plus.type = 'button'; plus.setAttribute('aria-label', tr('Copier ce scénario')); plus.appendChild(h('b', null, '+')); plus.addEventListener('click', function () { r.scenarios.push(R().copie(r, v.sc)); v.sc = r.scenarios.length - 1; v.src = null; A.touch(true); again(); }); top.appendChild(plus); }
    root.appendChild(top);
    var seg = h('div', 'otRevSeg');
    [['D', 'Détail'], ['C', 'Comparer']].forEach(function (c) { var b = chip(tr(c[1]), (c[0] === 'C') === !D); b.addEventListener('click', function () { v.vue = c[0]; A.touch(true); again(); }); seg.appendChild(b); });
    root.appendChild(seg);
    // résultats : quand chaque cible est atteinte, par scénario
    if (r.cibles.length) {
      var res = h('div', 'otRevRes'); (D ? [sc] : r.scenarios).forEach(function (s) { var i = r.scenarios.indexOf(s); r.cibles.forEach(function (c) { var j = R().atteint(r, s, c, td), ln = h('div', 'otRevLn'); ln.appendChild(h('span', 'otRevK', A.nomSc(s, i) + ' · ' + (c.nom || tr('Cible')))); ln.appendChild(h('span', j == null ? 'otRevBad' : 'otRevOk', j == null ? tr('jamais atteinte') : tr('dès') + ' ' + mois(j))); res.appendChild(ln); }); }); root.appendChild(res);
    }
    if (D) {
      var ed = h('div', 'otRevCard'), bar = h('div', 'otRevChips');
      sc.sources.forEach(function (y) { var b = chip(y.nom || tr('Source'), x && y.id === x.id, A.col(y)); b.addEventListener('click', function () { v.src = y.id; A.touch(true); again(); }); bar.appendChild(b); });
      var add = chip('+ ' + tr('source'), false); add.classList.add('otRevAdd'); add.addEventListener('click', function () { formSource(root, sc, again); }); if (sc.sources.length < R().MAX_SRC) bar.appendChild(add);
      ed.appendChild(bar);
      if (!x) ed.appendChild(h('p', 'otRevNote', tr('Aucune source : ajoutez-en une pour tracer la ligne de ce scénario.')));
      else {
        var nt = h('div', 'otRevNoteRow'); ed.appendChild(nt); nt.appendChild(h('p', 'otRevNote', actNom(x) + ' · ' + (x.f ? tr('calculée avec les variables de l’activité ; les valeurs changées ici ne valent que pour ce scénario.') : tr('double-touchez la ligne sur le graphique, puis glissez ses points (mois et montant) ; le zoom règle leur nombre.'))));
        if (x.f) Object.keys(R().VARS).forEach(function (k) { var d = R().varsDe(r, x), mod = x.ov && x.ov[k] != null; ed.appendChild(curseur(null, k, d[k], null, mod, function (val, fin) { x.ov = x.ov || {}; x.ov[k] = val; A.touch(fin); if (fin) again(); }, function () { delete x.ov[k]; A.touch(true); again(); })); });
        var dl = h('label', 'otRevField'), di = h('input'); di.type = 'month'; di.value = x.decl != null ? moisVal(x.decl) : ''; dl.appendChild(h('span', null, tr('Déclaré dès'))); dl.appendChild(di);
        di.addEventListener('change', function () { var j = moisJour(di.value); if (j == null) delete x.decl; else x.decl = j; A.touch(true); again(); }); ed.appendChild(dl);
        nt.appendChild(retirer(tr('Retirer la source'), function () { sc.sources.splice(sc.sources.indexOf(x), 1); v.src = null; A.touch(true); again(); }));
      }
      root.appendChild(ed);
    }
    // cibles
    var cb = h('div', 'otRevCard'); cb.appendChild(h('b', 'otRevH', tr('Cibles')));
    r.cibles.forEach(function (c, i) {
      var row = h('div', 'otRevCible'), nm = h('input'), mt = h('input'), mo = h('input');
      nm.type = 'text'; nm.value = c.nom; nm.placeholder = tr('Nom de la cible'); nm.maxLength = 40; mt.type = 'number'; mt.inputMode = 'numeric'; mt.value = c.montant; mt.setAttribute('aria-label', tr('Montant par semaine')); mo.type = 'month'; mo.value = moisVal(c.jour); mo.setAttribute('aria-label', tr('Mois'));
      nm.addEventListener('change', function () { c.nom = nm.value.trim(); A.touch(true); again(); }); mt.addEventListener('change', function () { c.montant = +mt.value || 0; A.touch(true); again(); }); mo.addEventListener('change', function () { var j = moisJour(mo.value); if (j != null) c.jour = j; A.touch(true); again(); });
      row.appendChild(nm); row.appendChild(mt); row.appendChild(mo); row.appendChild(retirer(tr('Retirer la cible'), function () { r.cibles.splice(i, 1); A.touch(true); again(); })); cb.appendChild(row);
    });
    if (r.cibles.length < R().MAX_CIB) { var pc = h('button', 'cmpAdd', null); pc.type = 'button'; pc.appendChild(h('b', null, '+')); pc.appendChild(document.createTextNode(tr('cible'))); pc.addEventListener('click', function () { r.cibles.push({ nom: '', montant: 1000, jour: td + 365 }); A.touch(true); again(); }); cb.appendChild(pc); }
    root.appendChild(cb);
    // variables des activités (repliées)
    var det = h('details', 'otRevCard'), sm = h('summary', null, tr('Variables des activités')); det.appendChild(sm); det.open = !!ouvert.vars; det.addEventListener('toggle', function () { ouvert.vars = det.open; });
    var seen = {}, keys = []; r.scenarios.forEach(function (s) { s.sources.forEach(function (y) { if (y.f && !seen[R().cle(y)]) { seen[R().cle(y)] = y; keys.push(R().cle(y)); } }); });
    if (!keys.length) det.appendChild(h('p', 'otRevNote', tr('Aucune source calculée pour le moment.')));
    keys.forEach(function (k) {
      det.appendChild(h('b', 'otRevH', actNom(seen[k]))); var vals = R().varsDe(r, { act: seen[k].act });
      Object.keys(R().VARS).forEach(function (q) { det.appendChild(curseur(null, q, vals[q], null, false, function (val, fin) { r.vars[k] = r.vars[k] || {}; r.vars[k][q] = val; A.touch(fin); }, null)); });
    });
    root.appendChild(det);
  }
  function formSource(root, sc, again) { // « + source » : un nom, une activité (ou Externe), points ou formule
    var A2 = A, f = h('div', 'otRevCard otRevForm'), nm = h('input'), sel = h('select'), tp = 'pts', segr = h('div', 'otRevSeg'), ok = h('button', 'otRevOkBtn', tr('Ajouter')), bts = [];
    nm.type = 'text'; nm.placeholder = tr('Nom de la source'); nm.maxLength = 40; nm.setAttribute('aria-label', tr('Nom de la source'));
    A2.acts().forEach(function (a) { var o = h('option', null, a.name); o.value = String(a.id); sel.appendChild(o); }); var oe = h('option', null, tr('Externe')); oe.value = ''; sel.appendChild(oe);
    [['pts', 'Points'], ['f', 'Formule']].forEach(function (c) { var b = chip(tr(c[1]), c[0] === tp); b.addEventListener('click', function () { tp = c[0]; bts.forEach(function (q, i) { q.setAttribute('aria-pressed', i === (tp === 'pts' ? 0 : 1) ? 'true' : 'false'); }); }); bts.push(b); segr.appendChild(b); });
    ok.type = 'button'; ok.addEventListener('click', function () {
      var r = A2.data(), td = A2.today(), id = R().nouvelId(sc.sources, 'x'), q = { id: id, nom: nm.value.trim(), act: sel.value === '' ? null : sel.value };
      if (tp === 'f') q.f = 1; else q.pts = [[td, 100], [td + 365, 100]];
      sc.sources.push(q); A2.rv().src = id; A2.touch(true); again();
    });
    f.appendChild(nm); f.appendChild(sel); f.appendChild(segr); f.appendChild(ok);
    var old = root.querySelector('.otRevForm'); if (old) old.remove(); root.insertBefore(f, root.querySelector('.otRevCard')); nm.focus();
  }
  TMT.revenuPanneau = { init: function (a) { A = a; }, render: render };
})();
