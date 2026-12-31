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
  function chip(txt, on, col, kind) { var b = h('button', 'otRevChip', null); b.type = 'button'; b.setAttribute('aria-pressed', on ? 'true' : 'false'); if (col) b.appendChild(TMT.ui.pastille(kind || 'activite', col)); b.appendChild(document.createTextNode(txt)); return b; }
  function retirer(label, fn) { var b = h('button', 'cmpRemove cmpRemove--corner'); b.type = 'button'; b.setAttribute('aria-label', label); b.addEventListener('click', function (e) { e.stopPropagation(); fn(); }); return b; }
  function tableau(lignes) { // MÊME tableau que l'éditeur des modèles (.scTable / .scRow / .scCell) : Variable | Valeur, la valeur se modifie en place, au toucher ; aucun curseur
    var tab = h('div', 'scTable otRevTab'), hd = h('div', 'scRow scHeadRow');
    hd.appendChild(h('span', 'scCell scName', tr('Variable'))); hd.appendChild(h('span', 'scCell scNum scHead', tr('Valeur'))); tab.appendChild(hd);
    lignes.forEach(function (q, qi) {
      var d = R().VARS[q.k], row = h('div', 'scRow'), nm = h('span', 'scCell scName otRevNm'), c = h('span', 'scCell scNum'), i = h('input', 'scIn');
      nm.appendChild(h('span', null, tr(d[0]) + (q.k === 'g' ? ' (%)' : '')));
      if (q.mod) { var l = h('button', 'otRevLink', tr('Rétablir la valeur de l’activité')); l.type = 'button'; l.addEventListener('click', q.reset); nm.appendChild(l); }
      i.type = 'text'; i.inputMode = 'decimal'; i.value = String(q.val).replace('.', ','); i.setAttribute('autocomplete', 'off'); i.setAttribute('aria-label', tr(d[0]));
      i.addEventListener('change', function () { var v = Number(String(i.value).replace(/\s/g, '').replace(',', '.')); if (!isFinite(v)) { i.value = String(q.val).replace('.', ','); return; } v = Math.max(d[1], Math.min(d[2], v)); q.set(v, true); });
      c.appendChild(i); row.appendChild(TMT.scenarios.badge('V' + (qi + 1))); row.appendChild(nm); row.appendChild(c); tab.appendChild(row);
    });
    return tab;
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
    sc.sources.forEach(function (y) { var b = chip(y.nom || actNom(y), x && y.id === x.id, A.col(y), A.kind(y)); b.addEventListener('click', function () { A.rv().src = y.id; A.touch(true); again(); }); if (sc.sources.length > 1) { var w = h('span', 'otRevChipW'); w.appendChild(b); w.appendChild(retirer(tr('Retirer la source'), function () { sc.sources.splice(sc.sources.indexOf(y), 1); A.rv().src = null; A.touch(true); again(); })); bar.appendChild(w); } else bar.appendChild(b); }); // ✕ de retrait sur chaque pastille quand il reste plusieurs sources
    var add = chip('+ ' + tr('source'), false); add.classList.add('otRevAdd'); add.addEventListener('click', function () { formSource(root, sc, again); }); if (sc.sources.length < R().MAX_SRC) bar.appendChild(add);
    var niv = {}; sc.sources.forEach(function (y) { niv[A.kind(y)] = 1; }); var nk = Object.keys(niv), cat = nk.length > 1 ? tr('Mixte') : nk[0] === 'pole' ? tr('Pôle') : nk[0] === 'secteur' ? tr('Secteur') : tr('Activité');
    ed.appendChild(h('p', 'otRevNote otRevSum', tr('Catégorie') + ' : ' + cat + ' · ' + tr('Unité de mesure') + ' : ' + A.unit() + ' · ' + tr('Fréquence') + ' : ' + tr(({ J: 'Jour', S: 'Semaine', P: 'Période', A: 'Année' })[A.st().scale] || 'Semaine'))); // lecture seule : la catégorie est le niveau des sources, l'unité celle du résultat, la fréquence se règle dans le graphique
    ed.appendChild(bar);
    if (!x) { ed.appendChild(h('p', 'otRevNote', tr('Aucune source : ajoutez-en une pour tracer la ligne.'))); root.appendChild(ed); return; }
    var sel = h('select'), tp = x.f ? 'f' : 'pts';
    sel.setAttribute('aria-label', tr('Activité')); A.acts().forEach(function (a) { var o = h('option', null, a.name); o.value = String(a.id); sel.appendChild(o); }); var oe = h('option', null, tr('Externe')); oe.value = ''; sel.appendChild(oe);
    sel.value = x.act == null ? '' : String(x.act); sel.addEventListener('change', function () { x.act = sel.value === '' ? null : sel.value; delete x.cat; A.touch(true); again(); }); ed.appendChild(sel);
    if (x.act != null && TMT.fillCategorySelect) { var L = A.cats(x.act); if (L && L.length) { // pôle ou secteur de l'activité : le sélecteur existant du Chrono
      var cs = h('select'); cs.setAttribute('aria-label', tr('Pôle ou secteur')); TMT.fillCategorySelect(cs, L, x.cat ? { key: x.cat, label: '' } : null);
      cs.addEventListener('change', function () { if (cs.value === '') delete x.cat; else x.cat = cs.value; A.touch(true); again(); }); ed.appendChild(cs); } }
    if (x.f) { var rl = h('div', 'otRevRel'); rl.appendChild(h('span', 'otRevK', tr('Relation de la source'))); rl.appendChild(h('div', 'otRevRelF', 'V1 × (1 + V4 / 100)^t × V2 − V3')); rl.appendChild(h('small', 'otRevNote', tr('Elle ne change jamais : seules les valeurs changent.'))); ed.appendChild(rl); } // la formule d'un modèle de revenus est fixe (Clients, Prix, Coûts, Croissance = V1 à V4)
    if (x.f) { var d0 = R().varsDe(r, x); ed.appendChild(tableau(Object.keys(R().VARS).map(function (k) { return { k: k, val: d0[k], mod: !!(x.ov && x.ov[k] != null), set: function (val, fin) { x.ov = x.ov || {}; x.ov[k] = val; A.touch(fin); if (fin) again(); }, reset: function () { delete x.ov[k]; A.touch(true); again(); } }; }))); }
    var dl = h('label', 'otRevField'), di = h('input'); di.type = 'month'; di.value = x.decl != null ? moisVal(x.decl) : ''; dl.appendChild(h('span', null, tr('Déclaré dès'))); dl.appendChild(di);
    di.addEventListener('change', function () { var j = moisJour(di.value); if (j == null) delete x.decl; else x.decl = j; A.touch(true); again(); }); ed.appendChild(dl);
    
    root.appendChild(ed);
    var det = h('details', 'otRevCard'), sm = h('summary', null, tr('Variables des activités')); det.appendChild(sm); det.open = !!ouvert.vars; det.addEventListener('toggle', function () { ouvert.vars = det.open; });
    var seen = {}, keys = []; sc.sources.forEach(function (y) { if (y.f && !seen[R().cle(y)]) { seen[R().cle(y)] = y; keys.push(R().cle(y)); } });
    if (!keys.length) det.appendChild(h('p', 'otRevNote', tr('Aucune source calculée pour le moment.')));
    keys.forEach(function (k) {
      det.appendChild(h('b', 'otRevH', actNom(seen[k]))); var vals = R().varsDe(r, { act: seen[k].act });
      det.appendChild(tableau(Object.keys(R().VARS).map(function (q) { return { k: q, val: vals[q], mod: false, set: function (val, fin) { r.vars[k] = r.vars[k] || {}; r.vars[k][q] = val; A.touch(fin); } }; })));
    });
    root.appendChild(det);
  }
  function formSource(root, sc, again) { // « + source » : un nom, une activité (ou Externe), points ou formule
    var A2 = A, f = h('div', 'otRevCard otRevForm'), nm = h('input'), sel = h('select'), tp = 'pts', segr = h('div', 'otRevSeg'), ok = h('button', 'otRevOkBtn', tr('Ajouter')), bts = [];
    nm.type = 'text'; nm.placeholder = tr('Nom de la source'); nm.maxLength = 40; nm.setAttribute('aria-label', tr('Nom de la source'));
    A2.acts().forEach(function (a) { var o = h('option', null, a.name); o.value = String(a.id); sel.appendChild(o); }); var oe = h('option', null, tr('Externe')); oe.value = ''; sel.appendChild(oe);
    ok.type = 'button'; ok.addEventListener('click', function () {
      var r = A2.data(), td = A2.today(), id = R().nouvelId(sc.sources, 'x'), q = { id: id, nom: nm.value.trim(), act: sel.value === '' ? null : sel.value };
      q.pts = [[td, 100], [td + 365, 100]]; // la ligne se place dans le graphique (aucun choix Points | Formule dans l'éditeur)
      sc.sources.push(q); A2.rv().src = id; A2.touch(true); again();
    });
    f.appendChild(nm); f.appendChild(sel); f.appendChild(ok);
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
