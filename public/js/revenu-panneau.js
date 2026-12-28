/* Panneau des scénarios de revenu (27 déc. 2026) : page « Réglages du graphique » (page voisine de la Discussion, balayage du N). Un modèle = une ligne (points ou formule), une activité (ou Externe), des cibles. Le tracé, lui, reste celui du graphique (js/objectifs-temps.js) : ce fichier ne dessine rien. Calcul : js/revenu.js. */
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
  function render(root) { // la page Réglages : UN modèle choisi = ses paramètres (nom, activité, type, variables ; les cibles sont au graphique, pas au modèle) ; tout se règle aussi en bougeant le graphique
    if (!A || !root) return;
    var m = A.model();
    if (!m) { root.classList.add('hidden'); root.textContent = ''; return; }
    var r = A.data(), sc = A.sc(), x = A.src(), td = A.today(), again = function () { render(root); };
    root.classList.remove('hidden'); root.textContent = '';
    var ed = h('div', 'otRevCard'), nm = h('input', 'otRevNameBox'), bar = h('div', 'otRevChips');
    nm.type = 'text'; nm.value = m.nom || ''; nm.placeholder = tr('Nom du modèle'); nm.maxLength = 60; nm.setAttribute('aria-label', tr('Nom du modèle'));
    nm.addEventListener('change', function () { m.nom = nm.value.trim() || m.nom; A.touch(true); again(); });
    var nrow = h('div', 'otRevNameRow'), cp = h('button', 'cmpAdd cmpAddSquare', null); cp.type = 'button'; cp.setAttribute('aria-label', tr('Copier ce modèle')); cp.appendChild(h('b', null, '+')); cp.addEventListener('click', function () { A.copy(); });
    nrow.appendChild(nm); nrow.appendChild(cp); ed.appendChild(nrow);
    var rx0 = sc.sources[0]; ed.appendChild(ratChamp(m.donnees.rat || (rx0 ? { act: rx0.act, cat: rx0.cat } : { act: null }), function (v) { m.donnees.rat = v; A.touch(true); again(); })); // rattachement du modèle : la couleur de sa courbe
    sc.sources.forEach(function (y) { var b = chip(y.nom || actNom(y), x && y.id === x.id, A.col(y)); b.addEventListener('click', function () { A.rv().src = y.id; A.touch(true); again(); }); bar.appendChild(b); });
    var add = chip('+ ' + tr('source'), false); add.classList.add('otRevAdd'); add.addEventListener('click', function () { formSource(root, sc, again); }); if (sc.sources.length < R().MAX_SRC) bar.appendChild(add);
    ed.appendChild(bar);
    if (!x) { ed.appendChild(h('p', 'otRevNote', tr('Aucune source : ajoutez-en une pour tracer la ligne.'))); root.appendChild(ed); return; }
    var sel = h('select'), tp = x.f ? 'f' : 'pts';
    sel.setAttribute('aria-label', tr('Activité')); A.acts().forEach(function (a) { var o = h('option', null, a.name); o.value = String(a.id); sel.appendChild(o); }); var oe = h('option', null, tr('Externe')); oe.value = ''; sel.appendChild(oe);
    sel.value = x.act == null ? '' : String(x.act); sel.addEventListener('change', function () { x.act = sel.value === '' ? null : sel.value; delete x.cat; A.touch(true); again(); }); ed.appendChild(sel);
    if (x.act != null && TMT.fillCategorySelect) { var L = A.cats(x.act); if (L && L.length) { // pôle ou secteur de l'activité : le sélecteur existant du Chrono
      var cs = h('select'); cs.setAttribute('aria-label', tr('Pôle ou secteur')); TMT.fillCategorySelect(cs, L, x.cat ? { key: x.cat, label: '' } : null);
      cs.addEventListener('change', function () { if (cs.value === '') delete x.cat; else x.cat = cs.value; A.touch(true); again(); }); ed.appendChild(cs); } }
    var seg = h('div', 'otRevSeg');
    [['pts', 'Points'], ['f', 'Formule']].forEach(function (c) {
      var b = chip(tr(c[1]), c[0] === tp);
      b.addEventListener('click', function () { if (c[0] === tp) return; if (c[0] === 'f') { delete x.pts; x.f = 1; r.unite = '$'; } else { delete x.f; delete x.ov; x.pts = [[td, 100], [td + 365, 100]]; } A.touch(true); again(); });
      seg.appendChild(b);
    });
    ed.appendChild(seg);
    if (!x.f) { var us = h('div', 'otRevSeg'); [['$', '$ ' + tr('par semaine')], ['h', tr('Heures par semaine')]].forEach(function (c) { var b = chip(c[1], (r.unite || '$') === c[0]); b.addEventListener('click', function () { r.unite = c[0]; A.touch(true); again(); }); us.appendChild(b); }); ed.appendChild(us); }
    ed.appendChild(h('p', 'otRevNote', x.f ? tr('Formule : clients × croissance × prix − coûts. Touchez la ligne sur le graphique : les variables de la période se changent en haut.') : tr('Touchez la ligne sur le graphique : la valeur de la période se change en haut.')));
    if (x.f) Object.keys(R().VARS).forEach(function (k) { var d = R().varsDe(r, x); var mod = x.ov && x.ov[k] != null; ed.appendChild(curseur(null, k, d[k], null, mod, function (val, fin) { x.ov = x.ov || {}; x.ov[k] = val; A.touch(fin); if (fin) again(); }, function () { delete x.ov[k]; A.touch(true); again(); })); });
    var dl = h('label', 'otRevField'), di = h('input'); di.type = 'month'; di.value = x.decl != null ? moisVal(x.decl) : ''; dl.appendChild(h('span', null, tr('Déclaré dès'))); dl.appendChild(di);
    di.addEventListener('change', function () { var j = moisJour(di.value); if (j == null) delete x.decl; else x.decl = j; A.touch(true); again(); }); ed.appendChild(dl);
    if (sc.sources.length > 1) { var rm = h('div', 'otRevRm'); rm.appendChild(h('span', 'otRevK', tr('Retirer cette source'))); rm.appendChild(retirer(tr('Retirer la source'), function () { sc.sources.splice(sc.sources.indexOf(x), 1); A.rv().src = null; A.touch(true); again(); })); ed.appendChild(rm); }
    root.appendChild(ed);
    var det = h('details', 'otRevCard'), sm = h('summary', null, tr('Variables des activités')); det.appendChild(sm); det.open = !!ouvert.vars; det.addEventListener('toggle', function () { ouvert.vars = det.open; });
    var seen = {}, keys = []; sc.sources.forEach(function (y) { if (y.f && !seen[R().cle(y)]) { seen[R().cle(y)] = y; keys.push(R().cle(y)); } });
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
  // « Rattaché à » (28 déc. 2026) : UN champ pour tout modèle (anciens et de revenu) = activité (ou Externe), puis pôle ou secteur ; mêmes sélecteurs que la création de tâche (fillCategorySelect). La courbe prend la couleur du pôle ; un secteur prend celle de son pôle. Stocké dans donnees.rat = { act, cat }.
  var actsMem = null, catsMem = {};
  function loadActs(cb) { if (actsMem) { cb(actsMem); return; } TMT.api('GET', '/api/activities').then(function (r) { actsMem = (Array.isArray(r) ? r : []).filter(function (a) { return !a.ficheSeule; }); cb(actsMem); }).catch(function () { actsMem = []; cb(actsMem); }); }
  function loadCats(act, cb) { var k = String(act); if (catsMem[k]) { cb(catsMem[k]); return; } TMT.api('GET', '/api/activities/' + k + '/goals/categories').then(function (d) { catsMem[k] = ((d && d.categories) || []).filter(function (q) { return q.inScope !== false; }); cb(catsMem[k]); }).catch(function () { cb([]); }); }
  function ratChamp(rat, onChange) {
    var box = h('div', 'otRatRow'), lab = h('label', null, tr('Rattaché à')), sel = h('select'), cs = h('select'), cur = { act: rat && rat.act != null ? String(rat.act) : null, cat: rat && rat.cat ? String(rat.cat) : null };
    sel.setAttribute('aria-label', tr('Rattaché à')); cs.setAttribute('aria-label', tr('Pôle ou secteur')); cs.classList.add('hidden');
    function sortie() { var o = { act: cur.act }; if (cur.act != null && cur.cat) o.cat = cur.cat; onChange(o); }
    function cats() { cs.classList.add('hidden'); if (cur.act == null || !TMT.fillCategorySelect) return; loadCats(cur.act, function (L) { if (!L.length) return; TMT.fillCategorySelect(cs, L, cur.cat ? { key: cur.cat, label: '' } : null); if (cur.cat) cs.value = cur.cat; cs.classList.remove('hidden'); }); }
    loadActs(function (L) { L.forEach(function (a) { var o = h('option', null, a.name); o.value = String(a.id); sel.appendChild(o); }); var oe = h('option', null, tr('Externe')); oe.value = ''; sel.appendChild(oe); sel.value = cur.act == null ? '' : cur.act; cats(); });
    sel.addEventListener('change', function () { cur.act = sel.value === '' ? null : sel.value; cur.cat = null; cats(); sortie(); });
    cs.addEventListener('change', function () { cur.cat = cs.value === '' ? null : cs.value; sortie(); });
    box.appendChild(lab); box.appendChild(sel); box.appendChild(cs); return box;
  }
  TMT.ratChamp = ratChamp;
  TMT.revenuPanneau = { init: function (a) { A = a; }, render: render };
})();
