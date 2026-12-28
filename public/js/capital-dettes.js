/* Capital, Patrimoine, lot 4 « Dettes » (28 déc. 2026, mission d'Émilien) : groupe « Dettes » (hypothèque, prêt, marge, carte, autre : solde restant dû saisi à la main), ligne
 * « Valeur nette (actifs moins dettes) » et fenêtre « Valeur nette dans le temps » (total en haut, un point par mois : le dernier du mois ; aucune courbe, la liste suffit).
 * Appelé par js/capital-patrimoine.js (TMT.capitalDettes.paint, invalidate) qui lui prête ses composants (TMT.patrimoine.kit) : aucun composant recopié.
 * Les actifs gardent leur sens : la valeur nette est une ligne SÉPARÉE, jamais soustraite de l'anneau. Faits seulement : aucun taux, aucun conseil, aucune couleur de gain ou de perte.
 * Dettes et valeur nette ne sont JAMAIS partagées (ni Reçus, ni experts Trade). Serveur : /api/patrimoine/debts et /networth (server/lib/patrimoine.js). Fiche : docs/fonctionnalites/patrimoine.md */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var KINDS = [['hypotheque', 'Hypothèque'], ['pret', 'Prêt'], ['marge', 'Marge'], ['carte', 'Carte'], ['autre', 'Autre']];
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var D = { data: null, stale: true, loading: false, seq: 0, error: '', open: null, repaint: null };
  var live = [];

  function K() { return TMT.patrimoine && TMT.patrimoine.kit; }
  function kindName(k) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i][0] === k) return tr(KINDS[i][1]); return ''; }
  function dayLabel(iso) { var p = String(iso).split('-'); return Number(p[2]) + ' ' + tr(MONTHS_SHORT[Number(p[1]) - 1]) + ' ' + p[0]; }

  function fetchDebts() {
    var n = ++D.seq; D.loading = true;
    K().call('GET', '/api/patrimoine/debts').then(function (d) { if (n !== D.seq) return; D.data = d; D.stale = false; D.loading = false; D.error = ''; D.repaint(); },
      function (e) { if (n !== D.seq) return; D.loading = false; D.error = e.message; D.repaint(); });
  }

  // ---------- Formulaire d'une dette : se déroule sur place, comme celui d'un compte (R36) ----------
  function debtForm(debt) {
    var k = K(), el = k.el;
    var F = debt ? { name: debt.name, kind: debt.kind, value: (debt.balanceCents / 100).toFixed(2).replace('.', ','), note: debt.note || '' } : { name: '', kind: 'hypotheque', value: '', note: '' };
    var card = el('div', 'comptaInline'), msg = el('p', 'msg comptaMsg');
    function ok() { var v = k.toCents(F.value); return F.name.trim().length >= 2 && v != null && F.value.trim() !== ''; }
    var save = k.saveBtn('Enregistrer', ok());
    function refresh() { var g = ok(); save.disabled = !g; save.classList.toggle('cmpBtnInactif', !g); }
    function paintForm() {
      card.textContent = ''; var fs = el('div', 'comptaFormFields');
      var n = k.input(F.name, 'Nom', null, 60); n.addEventListener('input', function () { F.name = n.value; refresh(); }); fs.appendChild(k.field('Nom', n));
      fs.appendChild(TMT.capitalePatrimoine.select('Type', KINDS, function () { return F.kind; }, function (v) { F.kind = v; })); // cinq choix : liste déroulante (R42), comme le lieu et le secteur d'un compte
      var v = k.input(F.value, '0,00', 'decimal', 14); v.addEventListener('input', function () { F.value = v.value; refresh(); }); fs.appendChild(k.field('Solde restant dû ($)', v));
      var nt = k.input(F.note, '', null, 120); nt.addEventListener('input', function () { F.note = nt.value; }); fs.appendChild(k.field('Note (facultatif)', nt));
      card.appendChild(fs); card.appendChild(msg); card.appendChild(save);
      if (debt) card.appendChild(k.removeCorner(function () {
        TMT.ui.confirm(tr('Retirer cette dette ?'), { ok: tr('Supprimer'), danger: true }).then(function (y) {
          if (y) k.call('DELETE', '/api/patrimoine/debts/' + debt.id).then(function () { D.open = null; D.stale = true; D.repaint(); }, function (e) { msg.textContent = e.message; });
        });
      }, tr('Supprimer')));
    }
    save.addEventListener('click', function () {
      save.disabled = true; msg.textContent = '';
      var body = { name: F.name.trim(), kind: F.kind, balanceCents: k.toCents(F.value), note: F.note.trim() };
      k.call(debt ? 'PUT' : 'POST', '/api/patrimoine/debts' + (debt ? '/' + debt.id : ''), body).then(function () { D.open = null; D.stale = true; D.repaint(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
    paintForm(); return card;
  }

  // ---------- Fenêtre « Valeur nette dans le temps » (mêmes classes de fenêtre que Trade : voile, carte, ✕) ----------
  function openTimeline() {
    var k = K(), el = k.el;
    var veil = el('div', 'cmpConfirmVeil t2Veil'), card = el('div', 'cmpConfirmCard cmpGlass t2Card'), head = el('div', 't2CardHead'), body = el('div', 't2CardBody');
    var title = tr('Valeur nette dans le temps');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', title);
    var m = { veil: veil };
    function onKey(e) { if (e.key === 'Escape' && live[live.length - 1] === m) { e.stopPropagation(); m.close(); } } // clavier écouté sur le document : Échap ferme la fenêtre du dessus, même si le focus est resté sur le bouton d'ouverture
    m.close = function () { var i = live.indexOf(m); if (i >= 0) live.splice(i, 1); document.removeEventListener('keydown', onKey, true); veil.remove(); };
    head.appendChild(el('p', 'cmpBlockTitle', title)); head.appendChild(TMT.ui.closeBtn(m.close, tr('Fermer')));
    card.appendChild(head); card.appendChild(body); veil.appendChild(card);
    veil.addEventListener('click', function (e) { if (e.target === veil) m.close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(veil); live.push(m);
    body.appendChild(el('p', 'comptaDetailSub', tr('Chargement…')));
    k.call('GET', '/api/patrimoine/networth').then(function (d) {
      body.textContent = '';
      var pts = d.points || [];
      if (pts.length) {
        var last = pts[pts.length - 1], tot = el('div', 't2Total cmpGlass');
        tot.appendChild(el('small', null, tr('Valeur nette') + ' · ' + dayLabel(last.date))); tot.appendChild(el('b', null, k.money(last.netCents)));
        tot.appendChild(el('small', null, tr('Actifs') + ' ' + k.money(last.assetsCents) + ' · ' + tr('Dettes') + ' ' + k.money(last.debtsCents)));
        body.appendChild(tot);
      }
      if (pts.length < 2) { body.appendChild(el('p', 'comptaEmpty', tr('La valeur nette se construit au fil des jours.'))); return; }
      var byMonth = {}, order = [];
      pts.forEach(function (p) { var key = p.date.slice(0, 7); if (!byMonth[key]) order.push(key); byMonth[key] = p; }); // un point par mois : le dernier du mois
      var list = el('div', 't2List cmpGlass');
      order.reverse().forEach(function (key) {
        var p = byMonth[key], r = el('div', 't2Row cmpSepRow'), mn = el('span', 't2Main');
        mn.appendChild(el('b', null, tr(MONTHS[Number(key.slice(5, 7)) - 1]) + ' ' + key.slice(0, 4))); mn.appendChild(el('span', null, tr('au') + ' ' + dayLabel(p.date))); r.appendChild(mn);
        var end = el('span', 't2End'); end.appendChild(el('b', null, k.money(p.netCents))); r.appendChild(end); list.appendChild(r);
      });
      body.appendChild(list);
    }, function (e) { body.textContent = ''; body.appendChild(el('p', 'msg comptaMsg', e.message)); });
  }

  // ---------- Groupe « Dettes » et ligne « Valeur nette » : appelés sous la liste des actifs ----------
  function paint(box, ctx) {
    var k = K(); if (!k) return;
    var el = k.el;
    D.repaint = ctx.repaint;
    if (D.stale && !D.loading) fetchDebts();
    var d = D.data;
    box.appendChild(el('p', 'cmpBlockTitle', tr('Dettes')));
    if (!d) { box.appendChild(el('p', 'msg comptaMsg', D.error || tr('Chargement…'))); return; }
    if (D.error) box.appendChild(el('p', 'msg comptaMsg', D.error));
    box.appendChild(el('p', 'comptaDetailSub', d.debts.length + ' ' + tr(d.debts.length > 1 ? 'dettes' : 'dette') + ' · ' + k.money(d.totalCents)));
    if (d.debts.length) {
      var list = el('div', 'comptaList cmpGlass');
      d.debts.forEach(function (x) {
        var open = D.open === x.id;
        list.appendChild(k.line(x.name, kindName(x.kind) + (x.note ? ' · ' + x.note : ''), k.money(x.balanceCents), function () { D.open = open ? null : x.id; D.repaint(); }, open));
        if (open) list.appendChild(debtForm(x));
      });
      box.appendChild(list);
    } else if (D.open !== 'new') box.appendChild(el('p', 'comptaEmpty', tr('Aucune dette enregistrée.')));
    box.appendChild(TMT.ui.addBtn(tr('Ajouter une dette'), function () { D.open = D.open === 'new' ? null : 'new'; D.repaint(); }));
    if (D.open === 'new') { var f = debtForm(null); f.classList.add('cmpGlass', 'comptaFormCard'); box.appendChild(f); }
    // Valeur nette : ligne SÉPARÉE (actifs du total ci-dessus moins les dettes), montant seulement.
    var nl = el('div', 'comptaList cmpGlass');
    nl.appendChild(k.line(tr('Valeur nette'), tr('Actifs moins dettes'), k.money(d.netCents), openTimeline, false));
    if (TMT.capitalRapport) nl.appendChild(k.line(tr('Exporter pour le comptable'), tr('Fichier CSV d’une année'), null, TMT.capitalRapport.open, false)); // lot 4 « Rapports » (js/capital-rapport.js)
    box.appendChild(nl);
  }
  function invalidate() { D.stale = true; }
  TMT.capitalDettes = { paint: paint, invalidate: invalidate };
})();
