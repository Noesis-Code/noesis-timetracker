/* Discussion avec Noèsis, volet GRAPHIQUE seulement : page 2 = bibliothèque des modèles, page 3 = fiche du modèle choisi (22 déc. 2026 : « Simulation boucle », variables sur mesure sans date).
   Mêmes modèles, mêmes routes (/api/objectifs/modeles), même éditeur (TMT.scenarios.editor) et même tracé (TMT.objectifsTemps) que le Graphique : aucune logique dupliquée.
   Toute écriture est un geste explicite : Enregistrer, Supprimer (confirmé). Un seul chemin pour voir le modèle : « Afficher au graphique ». */
(function () {
  'use strict';
  var TMT = window.TMT || (window.TMT = {});
  var tr = function (s) { return (typeof TMT.tr === 'function') ? TMT.tr(s) : s; };
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  // host = { page, go(i), close() } fournis par la fenêtre. UNE seule page (la 2e) : liste des modèles, ou fiche du modèle en cours (view). La fiche vit tant que la fenêtre vit : rien n'est enregistré avant « Enregistrer ».
  function attach(host) {
    var models = [], draft = null, base = '', view = 'liste', msg = '', saveBtn = null;
    var S = function () { return TMT.scenarios; };

    function load() { return TMT.api('GET', '/api/objectifs/modeles').then(function (d) { models = Array.isArray(d) ? d : []; }, function () { models = models || []; }); }
    function dirty() { return !!draft && JSON.stringify(S().corps(draft)) !== base; }
    function render() { if (view === 'liste' || !draft) { view = 'liste'; page2(); } else page3(); }
    function select(m) { if (!(draft && m && draft.id === m.id)) { draft = m ? copy(m) : null; base = draft ? JSON.stringify(S().corps(draft)) : ''; } view = 'fiche'; msg = ''; page3(); }

    // ---------- Page 2 : bibliothèque ----------
    function page2() {
      var p = host.page; p.textContent = '';
      var box = el('div', 'dnPageBox'); p.appendChild(box);
      box.appendChild(el('div', 'dnPageTitle', tr('Modèles')));
      if (draft && !draft.id) { var cur = el('button', 'dnRow on'); cur.type = 'button'; var ct = el('span', 'dnRowTxt'); ct.appendChild(el('span', 'dnRowTitle', draft.nom || tr('Nouveau modèle'))); ct.appendChild(el('span', 'dnRowSub', tr('Non enregistré'))); cur.appendChild(ct); cur.appendChild(el('span', 'dnDot')); cur.addEventListener('click', function () { view = 'fiche'; page3(); }); box.appendChild(cur); }
      if (!models.length && !draft) box.appendChild(el('p', 'hint dnNotice', tr('Aucun scénario pour l’instant.')));
      models.forEach(function (m) {
        var b = el('button', 'dnRow' + (draft && draft.id === m.id ? ' on' : '')); b.type = 'button';
        var t = el('span', 'dnRowTxt'); t.appendChild(el('span', 'dnRowTitle', m.nom || tr('Sans nom'))); t.appendChild(el('span', 'dnRowSub', (function (n) { return n + ' ' + tr(n === 1 ? 'variable' : 'variables'); })(((m.donnees && m.donnees.variables) || []).length))); b.appendChild(t);
        if (draft && draft.id === m.id) b.appendChild(el('span', 'dnDot'));
        b.addEventListener('click', function () { select(m); });
        box.appendChild(b);
      });
      var add = el('button', 'dnBtn dnBtnWide', '+ ' + tr('Nouveau modèle')); add.type = 'button'; add.addEventListener('click', function () { nouveau(); });
      box.appendChild(add);
    }
    function nouveau() { draft = S().vide(); base = JSON.stringify(S().corps(draft)) + 'neuf'; view = 'fiche'; msg = ''; page3(); host.go(1); }
    // Noèsis crée le modèle (ou modifie celui qui est ouvert) et l'ENREGISTRE tout de suite, sans fiche ouverte au préalable ; l'utilisateur le voit dans la fiche et peut le modifier ou le supprimer.
    function applique(d) {
      if (d.nouveau) draft = null;
      if (!draft) { draft = S().vide(); base = JSON.stringify(S().corps(draft)) + 'neuf'; }
      draft.nom = d.nom || draft.nom; draft.donnees = { variables: (d.variables || []).map(function (v) { return { nom: v.nom || '', formule: v.formule || '' }; }) };
      if (d.scenarios) draft.donnees.scenarios = d.scenarios; if (d.trace) draft.donnees.trace = d.trace; if (d.mois) draft.donnees.mois = d.mois; if (d.seuil != null) draft.donnees.seuil = d.seuil;
      view = 'fiche'; msg = ''; page3();
      return save().then(function () { msg = tr('Modèle enregistré.'); page3(); }, fail);
    }
    function snapshot() { if (view === 'liste' || !draft) return null; var c = S().corps(draft); return { id: draft.id || undefined, nom: c.nom, variables: c.donnees.variables, scenarios: c.donnees.scenarios, trace: c.donnees.trace, mois: c.donnees.mois, seuil: c.donnees.seuil }; }

    // ---------- Page 3 : fiche ----------
    function refreshBtns() { if (saveBtn) saveBtn.disabled = !dirty(); }
    function save() { // Promise du modèle enregistré
      return TMT.api(draft.id ? 'PUT' : 'POST', '/api/objectifs/modeles' + (draft.id ? '/' + draft.id : ''), S().corps(draft)).then(function (m) {
        return load().then(function () { var s = (m && m.id) ? models.filter(function (x) { return x.id === m.id; })[0] : null; if (s) { draft = copy(s); base = JSON.stringify(S().corps(draft)); } render(); return draft; });
      });
    }
    function fail(e) { msg = (e && e.message) || tr('Impossible pour l’instant.'); page3(); }
    function addToGraph() { var o = TMT.objectifsTemps; if (!o || !o.showScenario) return false; o.showScenario(copy(draft)); return true; }
    function page3() {
      var p = host.page; p.textContent = ''; saveBtn = null;
      var box = el('div', 'dnPageBox'); p.appendChild(box);
      if (!draft) { view = 'liste'; page2(); return; }
      var top = el('button', 'dnMini', '‹ ' + tr('Modèles')); top.type = 'button'; top.addEventListener('click', function () { view = 'liste'; page2(); }); box.appendChild(top);
      box.appendChild(S().editor(draft, refreshBtns).node);
      if (msg) box.appendChild(el('p', 'hint dnNotice', msg));
      var sv = el('button', 'dnBtn dnBtnWide', tr('Enregistrer')); sv.type = 'button'; sv.disabled = !dirty();
      sv.addEventListener('click', function () { sv.disabled = true; msg = ''; save().then(function () { msg = tr('Modèle enregistré.'); page3(); }, fail); });
      saveBtn = sv; box.appendChild(sv);
      var acts = el('div', 'dnActs');
      var gr = el('button', 'dnBtn', tr('Afficher au graphique')); gr.type = 'button';
      gr.addEventListener('click', function () { gr.disabled = true; msg = ''; (dirty() || !draft.id ? save() : Promise.resolve(draft)).then(function () { if (addToGraph()) host.close(); else fail({ message: tr('Le graphique n’est pas disponible.') }); }, fail); });
      acts.appendChild(gr);
      var cp = el('button', 'dnBtn', tr('Copier ce scénario')); cp.type = 'button';
      cp.addEventListener('click', function () { draft = S().copie(draft); base = ''; msg = ''; page3(); });
      acts.appendChild(cp);
      box.appendChild(acts);
      if (draft.id) {
        var del = el('button', 'dnMini', tr('Supprimer ce modèle')); del.type = 'button';
        del.addEventListener('click', function () { TMT.ui.confirm(tr('Supprimer ce modèle ?'), { ok: tr('Supprimer'), danger: true }).then(function (ok) { if (ok) TMT.api('DELETE', '/api/objectifs/modeles/' + draft.id).then(function () { draft = null; base = ''; view = 'liste'; return load(); }).then(function () { page2(); host.go(1); }, fail); }); });
        box.appendChild(del);
      }
    }

    return { refresh: function () { return load().then(render); }, nouveau: nouveau, applique: applique, snapshot: snapshot, bibliotheque: function () { view = 'liste'; page2(); host.go(1); } };
  }
  TMT.dnModeles = { attach: attach };
})();
