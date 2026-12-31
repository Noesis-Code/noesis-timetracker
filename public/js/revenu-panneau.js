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
  function retirer(label, fn, off) { var b = h('button', 'cmpRemove cmpRemove--corner' + (off ? ' otRevOff' : '')); b.type = 'button'; b.setAttribute('aria-label', label); if (off) b.setAttribute('aria-disabled', 'true'); b.addEventListener('click', function (e) { e.stopPropagation(); if (!off) fn(); }); return b; } // off : dernière source, ✕ grisé (retirer viderait le modèle)
  function tableau(lignes) { // MÊME tableau que l'éditeur des modèles (.scTable / .scRow / .scCell) : Variable | Valeur, la valeur se modifie en place, au toucher ; aucun curseur
    var tab = h('div', 'scTable otRevTab'), hd = h('div', 'scRow scHeadRow');
    hd.appendChild(h('span', 'scCell scName', tr('Variable'))); hd.appendChild(h('span', 'scCell scNum scHead', tr('Valeur'))); tab.appendChild(hd);
    lignes.forEach(function (q, qi) {
      var d = R().VARS[q.k], row = h('div', 'scRow'), nm = h('span', 'scCell scName otRevNm'), c = h('span', 'scCell scNum'), i = h('input', 'scIn');
      nm.appendChild(h('span', null, tr(d[0]) + (q.k === 'g' ? ' (%)' : '')));
      i.type = 'text'; i.inputMode = 'decimal'; i.value = String(q.val).replace('.', ','); i.setAttribute('autocomplete', 'off'); i.setAttribute('aria-label', tr(d[0]));
      i.addEventListener('change', function () { var v = Number(String(i.value).replace(/\s/g, '').replace(',', '.')); if (!isFinite(v)) { i.value = String(q.val).replace('.', ','); return; } v = Math.max(d[1], Math.min(d[2], v)); q.set(v, true); });
      c.appendChild(i); row.appendChild(TMT.scenarios.badge('V' + (qi + 1))); row.appendChild(nm); row.appendChild(c); tab.appendChild(row);
    });
    return tab;
  }
  function candidats(niv, cb) { // sources de recherche : TOUTES celles du même niveau que le modèle (activité, pôle ou secteur) ; titre du secteur, activité et pôle en petit au-dessus
    loadActs(function (acts) {
      var out = [], pend = acts.length; if (!pend) { cb(out); return; }
      acts.forEach(function (a) {
        if (niv === 'activite') out.push({ act: String(a.id), cat: null, titre: a.name, sous: '' });
        loadCats(a.id, function (L) {
          (L || []).forEach(function (q) { if (niv === 'pole') out.push({ act: String(a.id), cat: String(q.key), titre: q.label, sous: a.name }); if (niv === 'secteur') (q.secteurs || []).forEach(function (z) { out.push({ act: String(a.id), cat: String(z.key), titre: z.label, sous: a.name + ' · ' + q.label }); }); });
          if (--pend === 0) cb(out);
        });
      });
    });
  }
  function recherche(lvl, unite, dejaLa, onPick) { // barre « Rechercher une source dans les pôles… » : sources du même niveau ; « Unité différente » si la relation stockée de la source n'est pas dans l'unité du modèle
    var box = h('div'), q = h('input', 'otRevNameBox'), res = h('div', 'otRevRes');
    q.type = 'text'; q.placeholder = tr('Rechercher une source dans les pôles…'); q.setAttribute('aria-label', tr('Rechercher une source')); q.setAttribute('autocomplete', 'off');
    q.addEventListener('input', function () {
      var t = q.value.trim().toLowerCase(); res.textContent = ''; if (!t) return;
      candidats(lvl, function (L) {
        var L2 = L.filter(function (c) { return c.titre.toLowerCase().indexOf(t) >= 0 && !dejaLa(c); }).slice(0, 8); res.textContent = '';
        if (!L2.length) { res.appendChild(h('p', 'otRevNote', tr('Aucune source dans cette catégorie.'))); return; }
        L2.forEach(function (c) { var b = h('button', 'otRevResBtn'); b.type = 'button'; if (c.sous) b.appendChild(h('small', null, c.sous)); b.appendChild(h('span', null, c.titre)); res.appendChild(b);
          TMT.api('GET', '/api/objectifs/sources/variables?activityId=' + encodeURIComponent(c.act) + '&cat=' + encodeURIComponent(c.cat || '')).then(function (d) { if (d && d.relation && d.relation.unite !== unite) { b.disabled = true; b.appendChild(h('small', null, tr('Unité différente'))); } }).catch(function () { /* sans relation stockée */ });
          b.addEventListener('click', function () { if (!b.disabled) onPick(c); }); });
      });
    });
    box.appendChild(q); box.appendChild(res); return box;
  }
  function render(root) { // « Paramètres du modèle » = l'ARTEFACT (modeles-maquette-complete, onglet 1) : carte 1 (nom, Catégorie · Unité · Fréquence, Sources, recherche), carte 2 (Relation, Variables). Création, révision et page de droite de la Discussion montrent CE MÊME écran.
    if (!A || !root) return;
    var m = A.model();
    if (!m) { root.classList.add('hidden'); root.textContent = ''; return; }
    var r = A.data(), sc = A.sc(), x = A.src(), again = function () { render(root); };
    root.classList.remove('hidden'); root.textContent = '';
    var c1 = h('div', 'otRevPlain'), bar = h('div', 'otRevChips');
    var niv = {}; sc.sources.forEach(function (y) { niv[A.kind(y)] = 1; }); var nk = Object.keys(niv), cat = nk.length > 1 ? tr('Mixte') : nk[0] === 'pole' ? tr('Pôle') : nk[0] === 'secteur' ? tr('Secteur') : tr('Activité');
    c1.appendChild(TMT.ui.meta(cat, A.unit(), ({ J: 'Jour', S: 'Semaine', P: 'Période', A: 'Année' })[A.st().scale] || 'Semaine'));
    c1.appendChild(h('p', 'otRevNote', tr('Sources')));
    sc.sources.forEach(function (y) { var b = chip(y.nom || actNom(y), x && y.id === x.id, A.col(y), A.kind(y)); b.addEventListener('click', function () { A.rv().src = y.id; A.touch(true); again(); }); var w = h('span', 'otRevChipW'); w.appendChild(b); w.appendChild(retirer(tr('Retirer la source'), function () { sc.sources.splice(sc.sources.indexOf(y), 1); A.rv().src = null; A.touch(true); again(); }, sc.sources.length < 2)); bar.appendChild(w); }); // retirer une source du modèle ne supprime ni ne modifie rien de ce qui est stocké
    c1.appendChild(bar);
    var lvl = nk.length === 1 ? nk[0] : (x ? A.kind(x) : 'activite'), rch = recherche(lvl, A.unit(), function (c) { return sc.sources.some(function (y) { return String(y.act) === c.act && String(y.cat || '') === String(c.cat || ''); }); }, function (c) { if (sc.sources.length >= R().MAX_SRC) return; var id = R().nouvelId(sc.sources, 'x'); sc.sources.push({ id: id, nom: c.titre, act: c.act, cat: c.cat || undefined, f: 1 }); A.rv().src = id; A.touch(true); again(); });
    c1.appendChild(rch); root.appendChild(c1);
    function corb() { if (A.peutSuppr && A.peutSuppr()) root.appendChild(TMT.scenarios.corbeille(function () { A.supprimer(); })); } // corbeille en bas, discrète, comme sur les anciens modèles
    if (!x) { corb(); return; }
    var c2 = h('div', 'otRevPlain'), rl = h('div', 'otRevRelF', x.f ? 'V1 × (1 + V4 / 100)^t × V2 − V3' : 'V1');
    c2.appendChild(h('p', 'otRevNote', tr('Relation de la source'))); c2.appendChild(rl); c2.appendChild(h('p', 'otRevNote', tr('Elle ne change jamais : seules les valeurs changent.')));
    c2.appendChild(h('p', 'otRevNote', tr('Variables de la source')));
    if (!x.f) { var tp = h('div', 'scTable otRevTab'), hp = h('div', 'scRow scHeadRow'), rp = h('div', 'scRow'), np = h('span', 'scCell scName otRevNm'), cp = h('span', 'scCell scNum'); hp.appendChild(h('span', 'scCell scName', tr('Variable'))); hp.appendChild(h('span', 'scCell scNum scHead', tr('Valeur'))); tp.appendChild(hp); np.appendChild(h('span', null, tr('Points de la ligne'))); cp.textContent = '—'; rp.appendChild(TMT.scenarios.badge('V1')); rp.appendChild(np); rp.appendChild(cp); tp.appendChild(rp); c2.appendChild(tp); c2.appendChild(h('p', 'otRevNote', tr('Cette ligne se trace directement dans le graphique.'))); root.appendChild(c2); corb(); return; } // source tracée à la main : une variable, sa valeur se règle dans le graphique
    var d0 = R().varsDe(r, x); c2.appendChild(tableau(Object.keys(R().VARS).map(function (k) { return { k: k, val: d0[k], set: function (val, fin) { x.ov = x.ov || {}; x.ov[k] = val; A.touch(fin); if (fin) again(); } }; })));
    var tb = c2.lastChild; (x.eph || []).forEach(function (e) { var row = h('div', 'scRow'), c = h('span', 'scCell scNum'); row.appendChild(h('span', 'scCell scName otRevNm', tr('Éphémère') + ' · ' + (e.date || ''))); c.textContent = String(e.valeur == null ? '' : e.valeur).replace('.', ','); row.appendChild(c); tb.appendChild(row); }); // ligne « Éphémère · date » quand une variable a une date (aucune donnée actuelle n'en a)
    root.appendChild(c2); corb();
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
  function carteAncien(m, o) { // carte 1 de l'artefact pour un ANCIEN modèle : nom, Catégorie · Unité · Fréquence, Sources (la source rattachée = une pastille C, ✕), recherche. Les données du modèle ne sont jamais supprimées : retirer la source remet « Externe ».
    var card = h('div', 'otRevPlain'), sm = h('div'), bar = h('div', 'otRevChips'), slot = h('div');
    card.appendChild(sm); card.appendChild(h('p', 'otRevNote', tr('Sources'))); card.appendChild(bar); card.appendChild(slot);
    function draw() {
      var rat = m.donnees.rat || { act: null }; bar.textContent = ''; slot.textContent = '';
      var fin = function (kind, nom, col) {
        sm.textContent = ''; sm.appendChild(TMT.ui.meta(kind === 'pole' ? 'Pôle' : kind === 'secteur' ? 'Secteur' : 'Activité', o.unite(), o.freq()));
        var b = chip(nom, true, col, kind);
        var w = h('span', 'otRevChipW'); w.appendChild(b); w.appendChild(retirer(tr('Retirer la source'), function () { m.donnees.rat = { act: null }; o.changed(); draw(); }, rat.act == null)); bar.appendChild(w);
        slot.appendChild(recherche(kind, o.unite(), function (c) { return rat.act != null && String(rat.act) === c.act && String(rat.cat || '') === String(c.cat || ''); }, function (c) { m.donnees.rat = c.cat ? { act: c.act, cat: c.cat } : { act: c.act }; o.changed(); draw(); }));
      };
      if (rat.act == null) { fin('activite', tr('Externe'), 'var(--text-light)'); return; }
      loadActs(function (acts) { var a = acts.filter(function (z) { return String(z.id) === String(rat.act); })[0], nom = a ? a.name : tr('Activité'), col = (a && a.color) || 'var(--purple)';
        if (!rat.cat) { fin('activite', nom, col); return; }
        loadCats(rat.act, function (L) { var kind = 'activite', cn = nom; (L || []).forEach(function (p, i) { if (String(p.key) === String(rat.cat)) { kind = 'pole'; cn = p.label; col = (TMT.poleColor && a && TMT.poleColor(a.color, i)) || col; } else (p.secteurs || []).forEach(function (z) { if (String(z.key) === String(rat.cat)) { kind = 'secteur'; cn = z.label; col = (TMT.poleColor && a && TMT.poleColor(a.color, i)) || col; } }); }); fin(kind, cn, col); });
      });
    }
    draw(); return card;
  }
  TMT.carteAncien = carteAncien;
  TMT.ratChamp = ratChamp;
  TMT.revenuPanneau = { init: function (a) { A = a; }, render: render };
})();
