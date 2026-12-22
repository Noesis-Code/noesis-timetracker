/* Discussion avec Noèsis, volet GRAPHIQUE seulement (19 déc. 2026, Émilien) : pages 2 (bibliothèque des modèles) et 3 (fiche du modèle choisi).
   Les modèles sont ceux du Graphique (routes /api/objectifs/modeles, tracé par TMT.objectifsTemps) : aucune logique dupliquée, seulement l'écran dans la fenêtre.
   Toute écriture est un geste explicite de l'utilisateur : Enregistrer, Supprimer (confirmé), Exporter (liste avant validation). */
(function () {
  'use strict';
  var TMT = window.TMT || (window.TMT = {});
  var tr = function (s) { return (typeof TMT.tr === 'function') ? TMT.tr(s) : s; };
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function vide() { return { id: null, nom: '', donnees: { lignes: [{ nom: '', points: [{ d: '', v: '' }] }] } }; }

  // host = { page, go(i), close() } fournis par la fenêtre. UNE seule page (la 2e) : liste des modèles, ou fiche du modèle en cours (view). La fiche vit tant que la fenêtre vit : rien n'est enregistré avant « Enregistrer ».
  function attach(host) {
    var models = [], draft = null, base = '', view = 'liste', msg = '', exp = null, both = false;

    function load() { return TMT.api('GET', '/api/objectifs/modeles').then(function (d) { models = Array.isArray(d) ? d : []; }, function () { models = models || []; }); }
    function dirty() { return !!draft && JSON.stringify(draft) !== base; }
    function render() { if (view === 'liste' || !draft) { view = 'liste'; page2(); } else page3(); }
    function select(m) { if (!(draft && m && draft.id === m.id)) { draft = m ? copy(m) : null; base = JSON.stringify(draft); } view = 'fiche'; msg = ''; exp = null; both = false; page3(); }

    // ---------- Page 2 : bibliothèque ----------
    function page2() {
      var p = host.page; p.textContent = '';
      var box = el('div', 'dnPageBox'); p.appendChild(box);
      box.appendChild(el('div', 'dnPageTitle', tr('Modèles')));
      if (draft && !draft.id) { var cur = el('button', 'dnRow on'); cur.type = 'button'; var ct = el('span', 'dnRowTxt'); ct.appendChild(el('span', 'dnRowTitle', draft.nom || tr('Nouveau modèle'))); ct.appendChild(el('span', 'dnRowSub', tr('Non enregistré'))); cur.appendChild(ct); cur.appendChild(el('span', 'dnDot')); cur.addEventListener('click', function () { view = 'fiche'; page3(); }); box.appendChild(cur); }
      if (!models.length && !draft) box.appendChild(el('p', 'hint dnNotice', tr('Aucun modèle pour l’instant.')));
      models.forEach(function (m) {
        var b = el('button', 'dnRow' + (draft && draft.id === m.id ? ' on' : '')); b.type = 'button';
        var t = el('span', 'dnRowTxt'); t.appendChild(el('span', 'dnRowTitle', m.nom || tr('Sans nom'))); t.appendChild(el('span', 'dnRowSub', ((m.donnees && m.donnees.lignes) || []).length + ' ' + tr('lignes'))); b.appendChild(t);
        if (draft && draft.id === m.id) b.appendChild(el('span', 'dnDot'));
        b.addEventListener('click', function () { select(m); });
        box.appendChild(b);
      });
      var add = el('button', 'dnBtn dnBtnWide', '+ ' + tr('Nouveau modèle')); add.type = 'button'; add.addEventListener('click', function () { nouveau(); });
      box.appendChild(add);
    }
    function nouveau() { draft = vide(); base = JSON.stringify(vide()) + 'neuf'; view = 'fiche'; msg = ''; exp = null; both = false; page3(); host.go(1); }
    // Noèsis crée le modèle (ou modifie celui qui est ouvert) et l'ENREGISTRE tout de suite, sans fiche ouverte au préalable ; l'utilisateur le voit dans la fiche et peut le modifier ou le supprimer.
    function applique(d) {
      if (d.nouveau) draft = null;
      var lignes = (d.lignes || []).map(function (l) { return { nom: l.nom || '', points: (l.points && l.points.length ? l.points : [{ d: '', v: '' }]).map(function (p) { return { d: p.d, v: p.v }; }) }; });
      if (!draft) { draft = vide(); base = JSON.stringify(vide()) + 'neuf'; }
      draft.nom = d.nom || draft.nom; draft.donnees = { lignes: lignes }; view = 'fiche'; msg = ''; exp = null; both = false; page3();
      return save().then(function () { msg = tr('Modèle enregistré.'); page3(); }, fail);
    }
    function snapshot() { return view !== 'liste' && draft ? payload() : null; }

    // ---------- Page 3 : fiche ----------
    function field(cls, val, ph, type, set) { var i = el('input', cls); i.type = type || 'text'; i.value = val == null ? '' : val; i.placeholder = ph || ''; i.addEventListener('input', function () { set(i.value); refreshBtns(); }); return i; }
    var btnsRef = null;
    function refreshBtns() { if (btnsRef) btnsRef.save.disabled = !dirty(); }
    function payload() { return { nom: draft.nom, donnees: { lignes: draft.donnees.lignes.map(function (l) { return { nom: l.nom, points: l.points.filter(function (p) { return p.d && p.v !== '' && p.v != null; }).map(function (p) { return { d: p.d, v: Number(p.v) }; }) }; }) } }; }
    function save() { // Promise du modèle enregistré
      return TMT.api(draft.id ? 'PUT' : 'POST', '/api/objectifs/modeles' + (draft.id ? '/' + draft.id : ''), payload()).then(function (m) {
        return load().then(function () { var s = (m && m.id) ? models.filter(function (x) { return x.id === m.id; })[0] : null; if (s) { draft = copy(s); base = JSON.stringify(draft); } render(); return draft; });
      });
    }
    function fail(e) { msg = (e && e.message) || tr('Impossible pour l’instant.'); page3(); }
    function addToGraph() {
      var o = TMT.objectifsTemps; if (!o || !o.state) return false;
      o.state().model = copy(draft); if (o.redraw) o.redraw(); return true; // même mécanisme que la bibliothèque du Graphique : le tracé du modèle s'affiche
    }
    function ensureSaved() { return dirty() || !draft.id ? save() : Promise.resolve(draft); }
    function page3() {
      var p = host.page; p.textContent = ''; btnsRef = null;
      var box = el('div', 'dnPageBox'); p.appendChild(box);
      if (!draft) { view = 'liste'; page2(); return; }
      if (view === 'export') { exportView(box); return; }
      var top = el('button', 'dnMini', '‹ ' + tr('Modèles')); top.type = 'button'; top.addEventListener('click', function () { view = 'liste'; page2(); }); box.appendChild(top);
      box.appendChild(field('dnIn dnInName', draft.nom, tr('Nom du modèle'), 'text', function (v) { draft.nom = v; }));
      draft.donnees.lignes.forEach(function (l, li) {
        var card = el('div', 'dnLine');
        card.appendChild(field('dnIn', l.nom, tr('Nom de la ligne'), 'text', function (v) { l.nom = v; }));
        l.points.forEach(function (pt, pi) {
          var r = el('div', 'dnPt');
          r.appendChild(field('dnIn', pt.d, tr('Date'), 'date', function (v) { pt.d = v; }));
          r.appendChild(field('dnIn', pt.v, tr('Valeur'), 'number', function (v) { pt.v = v; }));
          if (l.points.length > 1) { var x = el('button', 'cmpRemove'); x.type = 'button'; x.setAttribute('aria-label', tr('Retirer')); x.addEventListener('click', function () { l.points.splice(pi, 1); page3(); }); r.appendChild(x); }
          card.appendChild(r);
        });
        var ap = el('button', 'dnMini', '+ ' + tr('Point')); ap.type = 'button'; ap.addEventListener('click', function () { l.points.push({ d: '', v: '' }); page3(); }); card.appendChild(ap);
        if (draft.donnees.lignes.length > 1) { var rl = el('button', 'dnMini', tr('Retirer la ligne')); rl.type = 'button'; rl.addEventListener('click', function () { draft.donnees.lignes.splice(li, 1); page3(); }); card.appendChild(rl); }
        box.appendChild(card);
      });
      var al = el('button', 'dnMini', '+ ' + tr('Ligne')); al.type = 'button'; al.addEventListener('click', function () { draft.donnees.lignes.push({ nom: '', points: [{ d: '', v: '' }] }); page3(); }); box.appendChild(al);
      if (msg) box.appendChild(el('p', 'hint dnNotice', msg));
      var sv = el('button', 'dnBtn dnBtnWide', tr('Enregistrer')); sv.type = 'button'; sv.disabled = !dirty();
      sv.addEventListener('click', function () { sv.disabled = true; msg = ''; save().then(function () { msg = tr('Modèle enregistré.'); page3(); }, fail); });
      btnsRef = { save: sv }; box.appendChild(sv);
      var acts = el('div', 'dnActs');
      function act(label, fn) { var b = el('button', 'dnBtn', label); b.type = 'button'; b.addEventListener('click', function () { b.disabled = true; msg = ''; ensureSaved().then(fn, fail); }); acts.appendChild(b); return b; }
      act(tr('Exporter vers les objectifs'), function () { view = 'export'; both = false; exp = null; page3(); });
      act(tr('Ajouter au graphique'), function () { if (addToGraph()) host.close(); else fail({ message: tr('Le graphique n’est pas disponible.') }); });
      act(tr('Les deux'), function () { view = 'export'; both = true; exp = null; page3(); });
      box.appendChild(acts);
      if (draft.id) {
        var del = el('button', 'dnMini', tr('Supprimer ce modèle')); del.type = 'button';
        del.addEventListener('click', function () { TMT.ui.confirm(tr('Supprimer ce modèle ?'), { ok: tr('Supprimer'), danger: true }).then(function (ok) { if (ok) TMT.api('DELETE', '/api/objectifs/modeles/' + draft.id).then(function () { draft = null; base = ''; view = 'liste'; return load(); }).then(function () { page2(); host.go(1); }, fail); }); });
        box.appendChild(del);
      }
    }

    // ---------- Export vers les objectifs : liste avant validation ----------
    function exportView(box) {
      box.appendChild(el('div', 'dnPageTitle', tr('Exporter vers les objectifs')));
      if (!exp) { exp = { cadre: null, a: null, p: null, rows: null, done: false }; TMT.api('GET', '/api/discussion-noesis/cadre').then(function (r) { exp.cadre = r.activites || []; if (exp.cadre.length === 1) exp.a = exp.cadre[0]; page3(); }, function () { exp = null; view = 'fiche'; fail(); }); box.appendChild(el('p', 'hint dnNotice', tr('Chargement…'))); return; }
      if (!exp.cadre) { box.appendChild(el('p', 'hint dnNotice', tr('Chargement…'))); return; }
      function pills(label, items, cur, pick) {
        box.appendChild(el('div', 'dnLbl', label)); var row = el('div', 'dnPills');
        items.forEach(function (it) { var b = el('button', 'dnPill' + (cur && cur.id === it.id ? ' on' : ''), it.name); b.type = 'button'; b.addEventListener('click', function () { pick(it); }); row.appendChild(b); });
        box.appendChild(row);
      }
      if (exp.done) { // résultat
        box.appendChild(el('p', 'dnNotice', exp.rows.filter(function (x) { return x.done; }).length + ' ' + tr('objectif(s) créé(s).')));
        exp.rows.filter(function (x) { return x.blocked; }).forEach(function (x) { box.appendChild(el('p', 'hint dnNotice', x.titre + ' : ' + tr(x.raison || 'non créé'))); });
        var ok = el('button', 'dnBtn dnBtnWide', tr('Terminé')); ok.type = 'button'; ok.addEventListener('click', function () { if (both) { addToGraph(); host.close(); } else { view = 'fiche'; exp = null; page3(); } }); box.appendChild(ok); return;
      }
      pills(tr('Activité'), exp.cadre.map(function (a) { return { id: a.id, name: a.name, poles: a.poles }; }), exp.a, function (it) { exp.a = it; exp.p = null; exp.rows = null; page3(); });
      if (exp.a && !exp.a.poles.length) box.appendChild(el('p', 'hint dnNotice', tr('Cette activité n’a pas encore de pôle.'))); else if (exp.a) pills(tr('Pôle'), exp.a.poles.map(function (q) { return { id: q.key, name: q.label }; }), exp.p, function (it) { exp.p = it; exp.rows = null; apercu(); });
      if (exp.rows) {
        box.appendChild(el('p', 'dnNotice', tr('Voulez-vous exporter ces données vers vos objectifs ?')));
        var lst = el('div', 'dnList');
        exp.rows.forEach(function (x) { var r = el('div', 'dnListRow' + (x.blocked ? ' off' : '')); r.appendChild(el('span', '', x.titre + ' · ' + x.fin)); r.appendChild(el('span', 'dnListTo', x.blocked ? tr(x.raison || 'non exportable') : '→ ' + tr('Objectif'))); lst.appendChild(r); });
        box.appendChild(lst);
        var go = el('button', 'dnBtn dnBtnWide', tr('Exporter')); go.type = 'button'; go.disabled = !exp.rows.some(function (x) { return !x.blocked; });
        go.addEventListener('click', function () { go.disabled = true; TMT.api('POST', '/api/discussion-noesis/modele-export', { modelId: draft.id, activityId: exp.a.id, poleKey: exp.p.id, apply: true }).then(function (r) { exp.rows = r.lignes || []; exp.done = true; document.dispatchEvent(new CustomEvent('tmt:noesis-ecrit', { detail: 'objectif' })); page3(); }, function (e) { go.disabled = false; msg = (e && e.message) || ''; }); });
        var no = el('button', 'dnBtn dnBtnNo dnBtnWide', tr('Pas maintenant')); no.type = 'button'; no.addEventListener('click', function () { view = 'fiche'; exp = null; both = false; page3(); });
        box.appendChild(go); box.appendChild(no);
      } else if (exp.p) box.appendChild(el('p', 'hint dnNotice', tr('Chargement…')));
      if (!exp.p) { var back = el('button', 'dnMini', tr('Retour à la fiche')); back.type = 'button'; back.addEventListener('click', function () { view = 'fiche'; exp = null; both = false; page3(); }); box.appendChild(back); }
    }
    function apercu() {
      TMT.api('POST', '/api/discussion-noesis/modele-export', { modelId: draft.id, activityId: exp.a.id, poleKey: exp.p.id, apply: false }).then(function (r) { exp.rows = r.lignes || []; page3(); }, function (e) { exp.rows = []; msg = (e && e.message) || ''; page3(); });
    }

    return { refresh: function () { return load().then(render); }, nouveau: nouveau, applique: applique, snapshot: snapshot, bibliotheque: function () { view = 'liste'; page2(); host.go(1); } };
  }
  TMT.dnModeles = { attach: attach };
})();
