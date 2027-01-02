/* Comptabilité, lot 7 « Facturation aux clients » (23 déc. 2026) : page « Facturation » du volet Comptabilité (js/compta.js l'appelle par TMT.comptaFactures.render).
 * Quatre listes (Ventes, Achats = factures à payer, Soumissions, Clients, sélecteur .cmpSeg), un bouton d'ajout (.cmpAdd), « Mes mentions » (nom, adresse, n° TPS / TVQ saisis par l'utilisateur : rien de prérempli).
 * Fenêtres : composant modal() de compta.js (✕ en haut à droite), TMT.ui.dockEnregistrer (R50), TMT.ui.confirm (R28), .cmpBtn, .cmpSeg, .comptaField. Aucune couleur nouvelle.
 * Serveur : server/routes/compta-factures.js (montants en cents ; numéro, taxes et journal calculés côté serveur, qui fait foi). PDF : page imprimable ouverte dans un onglet (« Enregistrer en PDF »).
 * Données financières : appels fetch directs, aucune copie hors ligne, rien en console (Loi 25). Fiche : docs/fonctionnalites/comptabilite.md (lot 7). */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var VIEWS = [['inv', 'Ventes'], ['ach', 'Achats'], ['quo', 'Soumissions'], ['cli', 'Clients']];
  // Puces d'état (chacune avec compteur ; montant en plus pour les factures à recevoir ou en retard). 'brouillon' = « À envoyer ».
  var INV_FILTERS = [['all', 'Toutes'], ['brouillon', 'À envoyer'], ['recevoir', 'À recevoir'], ['retard', 'En retard'], ['payee', 'Payées'], ['annulee', 'Annulées']];
  var ACH_FILTERS = [['all', 'Toutes'], ['apayer', 'À payer'], ['retard', 'En retard'], ['payee', 'Payées']]; // vue « Achats » (24 déc. 2026) : factures de fournisseurs à payer, statut calculé par le serveur
  var QUO_FILTERS = [['all', 'Toutes'], ['envoyee', 'Envoyée'], ['acceptee', 'Acceptée'], ['refusee', 'Refusée'], ['expiree', 'Expirée']];
  var SORTS = [['date', 'Date'], ['echeance', 'Échéance'], ['montant', 'Montant']];
  var AMOUNT_FILTERS = { recevoir: 1, retard: 1, apayer: 1 };
  var TAXES = [['tpstvq', 'TPS + TVQ'], ['tps', 'TPS seulement'], ['detaxe', 'Détaxé'], ['exonere', 'Exonéré']];
  var QUO_STATUS = [['envoyee', 'Envoyée'], ['acceptee', 'Acceptée'], ['refusee', 'Refusée']];
  var F = { view: 'inv', filter: 'all', afilter: 'all', qfilter: 'all', q: '', sort: 'date', act: null, inv: [], ach: [], quo: [], cli: [], rec: 0, loaded: false, token: 0 };

  function norm(x) { return String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function matches(d, q, view) { // recherche par client ou numéro (sans accent ni casse)
    var n = norm(q).trim(); if (!n) return true;
    return norm(view === 'cli' ? d.name + ' ' + (d.email || '') : view === 'ach' ? (d.supplier || '') + ' ' + (d.supplierRef || '') : (d.clientName || '') + ' ' + (d.number || '')).indexOf(n) !== -1;
  }
  function sortRows(rows, sort) { // copie triée : Date récente d'abord, Échéance la plus proche d'abord, Montant le plus grand d'abord
    var r = rows.slice(); // Array.sort est stable : l'ordre du serveur départage les égalités
    if (sort === 'echeance') r.sort(function (x, y) { return String(x.dueDate || '').localeCompare(String(y.dueDate || '')); });
    else if (sort === 'montant') r.sort(function (x, y) { return (y.total || 0) - (x.total || 0); });
    else r.sort(function (x, y) { return String(y.date || '').localeCompare(String(x.date || '')); });
    return r;
  }
  // T08 : une facture ou un achat partiellement payé reste dans « À recevoir » / « À payer » (pas de puce de plus) ; les montants des puces sont les SOLDES restants.
  function inChip(d, status) { return status === 'all' || d.status === status || (d.status === 'partielle' && (status === 'recevoir' || status === 'apayer')); }
  function owed(d) { return d.balance != null ? d.balance : d.total || 0; }
  function countBy(rows, status) { var c = 0, sum = 0; rows.forEach(function (d) { if (inChip(d, status)) { c++; sum += AMOUNT_FILTERS[status] ? owed(d) : d.total || 0; } }); return { n: c, sum: sum }; }

  function render(box, a, opts) { // opts.openId : n'ouvre que le détail de cette facture (rapport du jour de l'Accueil), sans peindre la page
    var el = a.el, tr = a.tr, RO = !!(a.ro && a.ro()); // RO : invité comptable (T07), lecture seule : aucun bouton d'écriture (le serveur refuse de toute façon, 403 compta_lecture_seule)
    if (F.act !== a.act()) { F.act = a.act(); F.inv = []; F.ach = []; F.quo = []; F.cli = []; F.rec = 0; F.loaded = false; }
    var tok = ++F.token;
    function url(p, extra) { return '/api/compta/' + p + '?activityId=' + encodeURIComponent(F.act) + (extra || ''); }
    function refresh() { // relit les trois listes puis repeint (la page garde ses données entre deux affichages)
      Promise.all([a.call('GET', url('factures')), a.call('GET', url('soumissions')), a.call('GET', url('clients')), a.call('GET', url('recurrentes')), a.call('GET', url('achats'))]).then(function (r) {
        if (tok !== F.token || !box.isConnected) return; F.inv = r[0]; F.quo = r[1]; F.cli = r[2]; F.rec = r[3].length; F.ach = r[4]; F.loaded = true; paint();
      }, function (e) { if (tok === F.token && box.isConnected) { box.textContent = ''; box.appendChild(el('p', 'msg comptaMsg', e.message)); } });
    }
    function done() { a.reload(); } // le journal et les chiffres ont pu changer : compta.js recharge, puis rappelle render

    var STATUS = { brouillon: 'brouillon', recevoir: 'à recevoir', apayer: 'à payer', retard: 'en retard', partielle: 'partiellement payée', payee: 'payée', creditee: 'créditée', annulee: 'annulée', envoyee: 'envoyée', acceptee: 'acceptée', refusee: 'refusée', expiree: 'expirée' };
    function statusText(d) { return tr(STATUS[d.status]) + (d.status === 'payee' && d.paidOn ? ' ' + tr('le') + ' ' + a.shortDay(d.paidOn) : '') + (d.balance != null && d.status !== 'payee' && d.status !== 'annulee' && d.status !== 'creditee' ? ' · ' + tr('solde') + ' ' + a.money(d.balance) : '') + (d.creditNotes && d.status !== 'creditee' ? ' · ' + d.creditNotes + ' ' + tr(d.creditNotes > 1 ? 'notes de crédit' : 'note de crédit') : ''); }
    function pdf(kind, id) {
      var w = window.open('/api/compta/' + kind + '/' + id + '/pdf?activityId=' + encodeURIComponent(F.act), '_blank');
      if (w) { try { w.opener = null; } catch (e) { /* ignoré */ } }
    }
    function field(label, input) { var w = el('label', 'comptaField'); w.appendChild(el('span', 'comptaFieldLabel', tr(label))); w.appendChild(input); return w; }
    function input(val, max, mode) { var i = el('input'); i.type = 'text'; i.value = val || ''; i.maxLength = max || 80; i.autocomplete = 'off'; if (mode) i.inputMode = mode; return i; }
    function dateInput(val) { var i = el('input'); i.type = 'date'; i.value = val; return i; }
    function btn(label, cls, fn) { var b = el('button', 'cmpBtn' + (cls ? ' ' + cls : ''), tr(label)); b.type = 'button'; b.addEventListener('click', fn); return b; }
    function seg(options, get, set) {
      var s = el('div', 'cmpSeg'); s.setAttribute('role', 'group');
      options.forEach(function (o) { var x = el('button', get() === o[0] ? 'on' : '', tr(o[1])); x.type = 'button'; x.setAttribute('aria-pressed', get() === o[0] ? 'true' : 'false'); x.addEventListener('click', function () { set(o[0]); }); s.appendChild(x); });
      return s;
    }
    function facts(rows) { var f = el('div', 'comptaFacts'); rows.forEach(function (r) { var row = el('div', 'comptaRow' + (r[2] ? ' strong' : '')); row.appendChild(el('span', 'comptaDetailSub', r[0])); row.appendChild(el('b', null, r[1])); f.appendChild(row); }); return f; }
    function totals(d) {
      if (d.currency && TMT.comptaDevises) { var dv = TMT.comptaDevises, w = el('div'); w.appendChild(facts([[tr('Total'), dv.fmt(d.foreign.total, d.currency), true]])); w.appendChild(dv.note(dv.line(d.foreign.total, d.currency, d.rateMicro))); return w; } // T17 : « 100,00 USD × 1,3650 = 136,50 $ »
      var rows = [[tr('Sous-total'), a.money(d.subtotal)]];
      if (d.taxMode === 'tps' || d.taxMode === 'tpstvq') rows.push(['TPS', a.money(d.tps)]);
      if (d.taxMode === 'tpstvq') rows.push(['TVQ', a.money(d.tvq)]);
      rows.push([tr('Total'), a.money(d.total), true]); return facts(rows);
    }
    function qtyText(q) { return String(q).replace('.', ','); }

    function openFull(d) { // une facture émise s'ouvre avec ses paiements (la liste n'en porte pas)
      if (d.kind === 'inv' && d.status !== 'brouillon' && d.status !== 'annulee') a.call('GET', url('factures/' + d.id)).then(openDoc, function () { openDoc(d); });
      else openDoc(d);
    }
    // ----- Détail d'une facture ou d'une soumission -----
    function openDoc(d) {
      var isInv = d.kind === 'inv', m = a.modal((isInv ? tr('Facture') : tr('Soumission')) + ' ' + (d.number || tr('(brouillon)'))), msg = el('p', 'msg comptaMsg');
      m.body.appendChild(el('p', 'comptaDetailSub', d.clientName + ' · ' + a.dayLabel(d.date) + ' · ' + (isInv ? tr('échéance') : tr('valide jusqu’au')) + ' ' + a.shortDay(d.dueDate) + ' · ' + statusText(d)));
      var ls = el('div', 'comptaFacts');
      var mny = d.currency && TMT.comptaDevises ? function (c) { return TMT.comptaDevises.fmt(c, d.currency); } : a.money; // T17 : lignes dans la devise du document
      d.lines.forEach(function (l) { var r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', l.description + ' (' + qtyText(l.qty) + ' × ' + mny(l.unit) + ')')); r.appendChild(el('b', null, mny(l.total))); ls.appendChild(r); });
      m.body.appendChild(ls); m.body.appendChild(totals(d));
      if (d.notes) { var nt = el('p', 'comptaDetailSub'); nt.style.whiteSpace = 'pre-wrap'; nt.style.overflowWrap = 'anywhere'; nt.textContent = d.notes; m.body.appendChild(nt); }
      function run(p) { return p.then(function () { m.close(); done(); }, function (er) { msg.textContent = er.message; }); }
      var more = el('div'), moreBtn = null; // actions rares d'une facture : repliées sous « Plus » (un seul bouton, même style que les autres actions secondaires)
      more.style.display = 'none'; more.style.flexDirection = 'column'; more.style.gap = '8px';
      moreBtn = btn('Plus', 'cmpBtnIdle', function () { var open = more.style.display === 'none'; more.style.display = open ? 'flex' : 'none'; moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false'); }); moreBtn.setAttribute('aria-expanded', 'false');
      if (!RO && isInv && d.status === 'brouillon') {
        m.body.appendChild(btn('Émettre la facture', '', function () { // un numéro est consommé : une confirmation d'une ligne avant d'émettre (analyse de simplicité, 31 déc. 2026)
          TMT.ui.confirm(tr('Émettre cette facture ?') + '\n' + tr('Elle recevra son numéro et ne pourra plus être modifiée.'), { ok: tr('Émettre') }).then(function (ok) { if (ok) run(a.call('POST', '/api/compta/factures/' + d.id + '/emettre', { activityId: F.act })); });
        }));
        m.body.appendChild(btn('Modifier', 'cmpBtnIdle', function () { m.close(); openEditor('inv', d); }));
      }
      if (!RO && isInv && d.status !== 'brouillon' && d.status !== 'annulee') { // envoi par courriel : geste explicite, après aperçu modifiable ; en premier, visible sans défiler (analyse de simplicité, 30 déc. 2026)
        m.body.appendChild(btn('Envoyer par courriel', '', function () { m.close(); openMail(d, 'facture'); }));
        var sent = el('p', 'comptaDetailSub'); m.body.appendChild(sent); showSent(d.id, sent);
      }
      if (isInv && d.status !== 'brouillon' && d.status !== 'annulee' && TMT.comptaPaiements) TMT.comptaPaiements.block(m, d, { ro: RO, cancelled: false, minDate: d.date, payUrl: '/api/compta/factures/' + d.id + '/payer', msg: msg, run: run }); // T08 : Payé · Solde, paiements (annulables), « Enregistrer un paiement » (composant unique de compta.js)
      if (isInv && d.status !== 'brouillon' && d.status !== 'annulee') { var cnBox = el('div'); cnBox.style.display = 'flex'; cnBox.style.flexDirection = 'column'; cnBox.style.gap = '8px'; m.body.appendChild(cnBox); showNotes(d, cnBox, m, run); } // T09 : notes de crédit de la facture (rien d'affiché s'il n'y en a pas)
      if (!RO && isInv && !d.currency && d.status !== 'brouillon' && d.status !== 'annulee' && d.status !== 'creditee') more.appendChild(btn('Note de crédit', 'cmpBtnIdle', function () { m.close(); openCredit(d); }));
      if (!RO && isInv && (d.status === 'recevoir' || d.status === 'retard' || d.status === 'partielle')) {
        more.appendChild(btn('Relance', 'cmpBtnIdle', function () { a.call('GET', url('factures/' + d.id + '/relance')).then(function (r) { m.close(); openReminder(r.text, d); }, function (er) { msg.textContent = er.message; }); }));
      }
      if (!RO && !isInv && !d.invoiceId) {
        m.body.appendChild(seg(QUO_STATUS, function () { return d.stored; }, function (v) { run(a.call('POST', '/api/compta/soumissions/' + d.id + '/statut', { activityId: F.act, status: v })); }));
        if (d.stored === 'envoyee') m.body.appendChild(btn('Modifier', 'cmpBtnIdle', function () { m.close(); openEditor('quo', d); }));
        if (d.status === 'envoyee' || d.status === 'acceptee') m.body.appendChild(btn('Transformer en facture', '', function () { run(a.call('POST', '/api/compta/soumissions/' + d.id + '/facturer', { activityId: F.act })); }));
      }
      if (!isInv && d.invoiceId) m.body.appendChild(el('p', 'comptaDetailSub', tr('Déjà transformée en facture (brouillon ou émise).')));
      attachBlock(d, m); // T15 : pièce jointe (un fichier) ; jamais jointe au courriel ni à la page imprimable
      (isInv ? more : m.body).appendChild(btn('Aperçu / PDF', 'cmpBtnIdle', function () { pdf(isInv ? 'factures' : 'soumissions', d.id); }));
      if (!RO && isInv && d.status !== 'annulee') more.appendChild(btn('Répéter cette facture', 'cmpBtnIdle', function () { m.close(); openRepeat(d); }));
      if (isInv) { m.body.appendChild(moreBtn); m.body.appendChild(more); }
      m.body.appendChild(msg);
      if (!RO && isInv && d.status === 'brouillon') { // R4 : action rare, tout en bas, en rouge
        var del = btn('Supprimer le brouillon', 'cmpBtnDanger', function () {
          TMT.ui.confirm(tr('Supprimer ce brouillon ?') + '\n' + tr('Aucun numéro n’a été utilisé.'), { danger: true, ok: tr('Supprimer') }).then(function (ok) { if (ok) run(a.call('DELETE', '/api/compta/factures/' + d.id + '?activityId=' + encodeURIComponent(F.act))); });
        }); m.body.appendChild(del);
      }
      if (!RO && isInv && d.status !== 'brouillon' && d.status !== 'annulee' && d.creditNotes) m.body.appendChild(el('p', 'comptaDetailSub', tr('Annulez d’abord les notes de crédit pour pouvoir annuler cette facture.')));
      else if (!RO && isInv && d.status !== 'brouillon' && d.status !== 'annulee') {
        m.body.appendChild(btn('Annuler la facture', 'cmpBtnDanger', function () {
          TMT.ui.confirm(tr('Annuler') + ' « ' + d.number + ' » ?\n' + tr('Une écriture inverse est passée au journal ; la facture garde son numéro et passe à « annulée ».'), { danger: true, ok: tr('Annuler la facture') })
            .then(function (ok) { if (ok) run(a.call('POST', '/api/compta/factures/' + d.id + '/annuler', { activityId: F.act })); });
        }));
        m.body.appendChild(el('p', 'comptaDetailSub', tr('Une facture émise ne se modifie plus : annulez-la et créez-en une nouvelle.')));
      }
    }
    // ----- T15 : pièce jointe d'une facture ou d'une soumission (UN fichier ; composants des justificatifs de compta.js : importBtn, fileRow ; le serveur fait foi des droits : état du document, mois verrouillé) -----
    function attachBlock(d, m) {
      var FX = TMT.comptaFichiers; if (!FX) return;
      var box = el('div', 'comptaFileBlock'), fm = el('p', 'msg comptaMsg'), path = '/api/compta/documents/' + d.id + '/fichier', q = '?activityId=' + encodeURIComponent(F.act);
      m.body.appendChild(box);
      function say(t) { fm.textContent = t; if (t && fm.scrollIntoView) fm.scrollIntoView({ block: 'nearest' }); } // message visible sans défiler
      function send(f, btn) {
        btn.disabled = true; say('');
        FX.prepare(f).then(function (p) { return a.call('PUT', path, { activityId: F.act, dataUrl: p.dataUrl, fileName: p.fileName, mimeType: p.mimeType }); })
          .then(paint, function (er) { say(er.message); btn.disabled = false; });
      }
      function paint(st) {
        box.textContent = ''; box.appendChild(el('span', 'comptaFieldLabel', tr('Pièce jointe')));
        var at = st.attachment;
        if (at) {
          box.appendChild(FX.fileRow({ name: at.fileName, sub: FX.sizeLabel(at.size), mime: at.mimeType, src: path + q, href: path + q, aside: el('span', 'comptaFileAside', tr('Voir')) }));
          if (!RO && st.canChange) {
            var act = el('div', 'comptaFileActions'); act.appendChild(FX.importBtn('Remplacer', send));
            var rm = el('button', 'comptaFileRm', tr('Retirer')); rm.type = 'button';
            rm.addEventListener('click', function () {
              TMT.ui.confirm(tr('Retirer cette pièce jointe') + ' (' + at.fileName + ') ?', { danger: true, ok: tr('Retirer') }).then(function (ok) {
                if (!ok) return; rm.disabled = true; say('');
                a.call('DELETE', path + q).then(paint, function (er) { say(er.message); rm.disabled = false; });
              });
            });
            act.appendChild(rm); box.appendChild(act);
          } else if (!RO) box.appendChild(el('p', 'comptaDetailSub', tr(st.reason === 'mois_verrouille' ? 'Mois verrouillé : vous pouvez seulement ajouter un fichier.' : 'Ce document est en lecture seule.')));
        } else if (!RO && st.canAdd) box.appendChild(FX.importBtn('Joindre un fichier', send));
        else if (!RO) box.appendChild(el('p', 'comptaDetailSub', tr('Ce document est en lecture seule.')));
        else { box.remove(); return; } // invité en lecture seule sans fichier : rien à montrer
        box.appendChild(fm);
      }
      a.call('GET', path + '/info' + q).then(paint, function () { box.remove(); });
    }
    // ----- Notes de crédit (T09) : section du détail d'une facture, détail d'une note, fenêtre de création -----
    function showNotes(d, box, m, run) {
      a.call('GET', url('notes-credit', '&invoiceId=' + d.id)).then(function (notes) {
        if (!notes.length || !box.isConnected) return;
        box.appendChild(el('p', 'comptaDetailSub', tr('Notes de crédit')));
        notes.forEach(function (n) {
          var f = el('div', 'comptaFacts'), r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', n.number + ' · ' + a.shortDay(n.date) + (n.status === 'annulee' ? ' · ' + tr('annulée') : '')));
          r.appendChild(el('b', null, '−' + a.money(n.total))); f.appendChild(r); box.appendChild(f);
          box.appendChild(btn('Voir', 'cmpBtnIdle', function () { openNote(n); }));
          box.appendChild(btn('PDF', 'cmpBtnIdle', function () { pdf('notes-credit', n.id); }));
          if (!RO && n.status === 'emise') box.appendChild(btn('Annuler la note', 'cmpBtnIdle', function () {
            TMT.ui.confirm(tr('Annuler la note') + ' « ' + n.number + ' » ?\n' + tr('Une écriture inverse est passée au journal ; la note garde son numéro et le solde de la facture est rétabli.'), { danger: true, ok: tr('Annuler la note') })
              .then(function (ok) { if (ok) run(a.call('POST', '/api/compta/notes-credit/' + n.id + '/annuler', { activityId: F.act })); });
          }));
        });
      }, function () { /* la facture reste lisible sans ses notes */ });
    }
    function openNote(n) {
      var m = a.modal(tr('Note de crédit') + ' ' + n.number);
      m.body.appendChild(el('p', 'comptaDetailSub', n.clientName + ' · ' + a.dayLabel(n.date) + ' · ' + tr('facture') + ' ' + (n.invoiceNumber || '') + (n.status === 'annulee' ? ' · ' + tr('annulée') : '')));
      var ls = el('div', 'comptaFacts');
      n.lines.forEach(function (l) { var r = el('div', 'comptaRow'); r.appendChild(el('span', 'comptaDetailSub', l.description + ' (' + qtyText(l.qty) + ' × ' + a.money(l.unit) + ')')); r.appendChild(el('b', null, a.money(l.total))); ls.appendChild(r); });
      m.body.appendChild(ls); m.body.appendChild(totals(n));
      m.body.appendChild(btn('Aperçu / PDF', 'cmpBtnIdle', function () { pdf('notes-credit', n.id); }));
    }
    function openCredit(d) {
      a.call('GET', url('notes-credit', '&invoiceId=' + d.id)).then(function (notes) {
        var used = {}; notes.forEach(function (n) { if (n.status === 'emise') n.lines.forEach(function (l) { if (l.line != null) used[l.line] = (used[l.line] || 0) + Math.round(l.qty * 1000); }); });
        var rem = d.lines.map(function (l, i) { return Math.round(l.qty * 1000) - (used[i] || 0); });
        var C = { date: a.todayIso(), all: false, qty: d.lines.map(function () { return '0'; }) };
        var m = a.modal(tr('Note de crédit')), b = el('div', 'comptaFormFields'), recap = el('div', 'comptaRecap cmpGlass'), msg = el('p', 'msg comptaMsg');
        function parseQty(s) { var t = String(s || '0').replace(/\s/g, '').replace(',', '.'); return /^\d+(\.\d{1,3})?$/.test(t) ? Math.round(parseFloat(t) * 1000) : null; }
        function qtys() { return d.lines.map(function (l, i) { return C.all ? Math.max(0, rem[i]) : (parseQty(C.qty[i]) || 0); }); }
        function sub() { var q = qtys(); return d.lines.reduce(function (s2, l, i) { return s2 + Math.floor((q[i] * l.unit * 2 + 1000) / 2000); }, 0); }
        function refresh() {
          recap.textContent = ''; var s2 = sub(), t = a.taxes(s2, d.taxMode);
          [['Sous-total', s2]].concat(d.taxMode === 'tps' || d.taxMode === 'tpstvq' ? [['TPS', t.tps]] : [], d.taxMode === 'tpstvq' ? [['TVQ', t.tvq]] : [], [['Total de la note', t.total]]).forEach(function (r) {
            var row = el('div', 'comptaRow' + (r[0] === 'Total de la note' ? ' strong' : '')); row.appendChild(el('span', null, tr(r[0]))); row.appendChild(el('b', 'comptaNum', a.money(r[1]))); recap.appendChild(row);
          });
        }
        function paint() {
          b.textContent = '';
          var di = dateInput(C.date); di.addEventListener('change', function () { if (di.value) C.date = di.value; }); b.appendChild(field('Date', di));
          b.appendChild(seg([['all', 'Tout le reste'], ['lines', 'Lignes']], function () { return C.all ? 'all' : 'lines'; }, function (v) { C.all = v === 'all'; paint(); }));
          if (!C.all) d.lines.forEach(function (l, i) {
            var card = el('div', 'comptaFactLine'), qi = input(C.qty[i], 10, 'decimal');
            card.appendChild(el('p', 'comptaDetailSub', l.description + ' (' + tr('restant') + ' : ' + qtyText(rem[i] / 1000) + ' × ' + a.money(l.unit) + ')'));
            qi.setAttribute('aria-label', tr('Quantité à créditer')); qi.addEventListener('input', function () { C.qty[i] = qi.value; refresh(); });
            card.appendChild(field('Quantité à créditer', qi)); b.appendChild(card);
          });
          b.appendChild(recap); refresh();
        }
        m.card.classList.add('comptaCardSaisie'); m.body.style.paddingBottom = '24px'; m.body.appendChild(b); paint();
        var save = el('button', 'cmpBtn', tr('Enregistrer')); save.type = 'button'; m.body.appendChild(save); TMT.ui.dockEnregistrer(save, m.veil); m.body.appendChild(msg);
        function say(t) { msg.textContent = t; if (t && msg.scrollIntoView) msg.scrollIntoView({ block: 'nearest' }); } // message visible sans défiler
        save.addEventListener('click', function () {
          say('');
          var body = { activityId: F.act, date: C.date };
          if (!C.date) { say(tr('Date invalide.')); return; }
          if (C.all) { if (sub() <= 0) { say(tr('Il ne reste rien à créditer sur cette facture.')); return; } body.all = true; }
          else {
            body.lines = [];
            for (var i = 0; i < d.lines.length; i++) {
              var q = parseQty(C.qty[i]);
              if (q === null) { say(tr('Quantité invalide (supérieure à 0, trois décimales au plus).')); return; }
              if (q > rem[i]) { say(tr('La quantité à créditer dépasse la quantité restante de') + ' « ' + d.lines[i].description + ' ».'); return; }
              if (q > 0) body.lines.push({ line: i, qty: q / 1000 });
            }
            if (!body.lines.length) { say(tr('Indiquez au moins une quantité à créditer.')); return; }
          }
          save.disabled = true;
          a.call('POST', '/api/compta/factures/' + d.id + '/notes-credit', body).then(function () { m.close(); done(); }, function (er) { say(er.message); save.disabled = false; });
        });
      }, function () { /* message déjà affiché par la page */ });
    }
    // ----- Détail d'une facture à payer : la fenêtre de détail d'une saisie (compta.js) : écriture, facture jointe, paiement daté -----
    function openAchat(id) { a.call('GET', url('achats/' + id)).then(function (v) { a.openDetail(v); }, function () { /* achat introuvable : rien */ }); }

    // ----- Facture récurrente : fréquence (semaine, mois, trimestre, année) puis ses champs ; à chaque période, un BROUILLON est créé (rien n'est envoyé ni émis) -----
    var DOWS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'], MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'], NTH = ['1er', '2e', '3e'];
    function sel(list, val, off) { var s = el('select'); list.forEach(function (t, i) { var o = el('option', null, tr(t)); o.value = String(i + (off || 0)); s.appendChild(o); }); s.value = String(val); return s; }
    function freqText(r) {
      var d = r.day, f = r.freq || 'mensuelle';
      if (f === 'hebdomadaire') return tr('Chaque') + ' ' + tr(DOWS[(r.dow || 1) - 1]);
      if (f === 'trimestrielle') return tr('Le') + ' ' + d + ' ' + tr('du') + ' ' + tr(NTH[(r.month || 1) - 1]) + ' ' + tr('mois de chaque trimestre');
      if (f === 'annuelle') return tr('Le') + ' ' + d + ' ' + tr(MONTHS[(r.month || 1) - 1]) + ' ' + tr('de chaque année');
      return tr('Le') + ' ' + d + ' ' + tr('de chaque mois');
    }
    function openRepeat(d) {
      var m = a.modal(tr('Répéter cette facture')), msg = el('p', 'msg comptaMsg'), fq = 'mensuelle', di = input(String(Math.min(28, Number(a.todayIso().slice(8)))), 2, 'numeric');
      var dw = sel(DOWS, 0, 1), ms = sel(MONTHS, Number(a.todayIso().slice(5, 7)), 0), mq = sel(NTH, 0, 1), fields = el('div'), seg0 = el('div', 'comptaFiltersScroll');
      dw.value = '1'; ms.value = String(Number(a.todayIso().slice(5, 7)) - 1); mq.value = '1';
      m.body.appendChild(el('p', 'comptaDetailSub', tr('Un brouillon sera créé à chaque période, à vérifier et à émettre par vous : rien n’est envoyé.')));
      m.body.appendChild(seg0); m.body.appendChild(fields); m.body.appendChild(msg);
      function paintF() {
        seg0.textContent = ''; seg0.appendChild(seg([['hebdomadaire', 'Chaque semaine'], ['mensuelle', 'Chaque mois'], ['trimestrielle', 'Chaque trimestre'], ['annuelle', 'Chaque année']], function () { return fq; }, function (v) { fq = v; msg.textContent = ''; paintF(); }));
        fields.textContent = '';
        if (fq === 'hebdomadaire') fields.appendChild(field('Jour de la semaine', dw));
        if (fq === 'annuelle') fields.appendChild(field('Mois', ms));
        if (fq === 'trimestrielle') fields.appendChild(field('Mois du trimestre', mq));
        if (fq !== 'hebdomadaire') fields.appendChild(field('Jour du mois (1 à 28)', di));
      }
      paintF();
      var save = el('button', 'cmpBtn', tr('Enregistrer')); save.type = 'button'; m.body.appendChild(save); TMT.ui.dockEnregistrer(save, m.veil);
      save.addEventListener('click', function () {
        var body = { activityId: F.act, invoiceId: d.id, freq: fq };
        if (fq === 'hebdomadaire') body.dow = Number(dw.value);
        else {
          var n = /^\d{1,2}$/.test(di.value.trim()) ? Number(di.value.trim()) : 0;
          if (n < 1 || n > 28) { msg.textContent = tr('Le jour du mois doit être entre 1 et 28.'); msg.scrollIntoView({ block: 'nearest' }); return; }
          body.day = n;
          if (fq === 'trimestrielle') body.month = Number(mq.value);
          if (fq === 'annuelle') body.month = Number(ms.value) + 1;
        }
        save.disabled = true;
        a.call('POST', '/api/compta/recurrentes', body).then(function () { m.close(); done(); }, function (er) { msg.textContent = er.message; msg.scrollIntoView({ block: 'nearest' }); save.disabled = false; });
      });
    }
    function openRecurrentes() {
      a.call('GET', url('recurrentes')).then(function (rows) {
        var m = a.modal(tr('Factures récurrentes')), msg = el('p', 'msg comptaMsg');
        if (!rows.length) m.body.appendChild(el('p', 'comptaEmpty', tr('Aucune facture récurrente.')));
        rows.forEach(function (r) {
          var card = el('div', 'comptaList cmpGlass'), row = el('div', 'comptaLine cmpSepRow'), left = el('span', 'comptaLineMain');
          left.appendChild(el('b', null, r.clientName));
          left.appendChild(el('span', 'comptaLineSub', freqText(r) + (r.active ? '' : ' · ' + tr('en pause'))));
          row.appendChild(left); row.appendChild(el('span', 'comptaAmount', a.money(r.total))); card.appendChild(row); m.body.appendChild(card);
          m.body.appendChild(btn(r.active ? 'Pause' : 'Reprendre', 'cmpBtnIdle', function () {
            a.call('PATCH', '/api/compta/recurrentes/' + r.id + '?activityId=' + encodeURIComponent(F.act), { activityId: F.act, active: !r.active }).then(function () { m.close(); refresh(); openRecurrentes(); }, function (er) { msg.textContent = er.message; });
          }));
          m.body.appendChild(btn('Supprimer', 'cmpBtnDanger', function () {
            TMT.ui.confirm(tr('Supprimer cette facture récurrente ?') + '\n' + tr('Les brouillons déjà créés sont conservés.'), { danger: true, ok: tr('Supprimer') }).then(function (ok) {
              if (ok) a.call('DELETE', '/api/compta/recurrentes/' + r.id + '?activityId=' + encodeURIComponent(F.act)).then(function () { m.close(); refresh(); }, function (er) { msg.textContent = er.message; });
            });
          }));
        });
        m.body.appendChild(msg);
      }, function () { /* message déjà affiché par la page */ });
    }
    function openReminder(text, d) {
      var m = a.modal(tr('Relance')), ta = el('textarea'); ta.value = text; ta.rows = 9; ta.readOnly = true; ta.setAttribute('aria-label', tr('Relance'));
      m.body.appendChild(el('p', 'comptaDetailSub', tr('Texte prêt à copier : rien n’est envoyé.'))); m.body.appendChild(el('div', 'comptaField')).appendChild(ta);
      var note = el('p', 'comptaDetailSub');
      m.body.appendChild(btn('Copier', '', function () {
        var ok = function () { note.textContent = tr('Copié.'); }, no = function () { ta.focus(); ta.select(); note.textContent = tr('Sélectionné : copiez-le avec un appui long.'); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, no); else no();
      }));
      if (d && !RO) m.body.appendChild(btn('Envoyer par courriel', 'cmpBtnIdle', function () { m.close(); openMail(d, 'relance'); }));
      m.body.appendChild(note);
    }
    // ----- Envoi par courriel (24 déc. 2026) : aperçu modifiable, jamais automatique. Tant que le fournisseur est « simulé », rien ne part et la fenêtre le dit avant ET après -----
    var SIMULE = 'Envoi simulé : aucun courriel n’est parti. Un fournisseur doit être connecté.';
    function localDay(iso) { var t = new Date(iso); return isNaN(t) ? String(iso).slice(0, 10) : a.shortDay(t.toLocaleDateString('sv-SE')); }
    function showSent(id, p) { // dernière tentative du journal pour cette facture (texte honnête : « simulé » n'est pas « envoyé »)
      a.call('GET', url('courriel/journal', '&docId=' + id)).then(function (rows) {
        var r = rows && rows[0]; if (!r || !p.isConnected) return;
        p.textContent = r.status === 'envoye' ? tr('Envoyé le') + ' ' + localDay(r.createdAt) + ' ' + tr('à') + ' ' + (r.replaced ? tr('l’adresse de test') : r.to)
          : r.status === 'simule' ? tr('Envoi simulé le') + ' ' + localDay(r.createdAt) + ' ' + tr('pour') + ' ' + r.to + ' · ' + tr('aucun courriel n’est parti.') : tr('Échec de l’envoi') + ' : ' + localDay(r.createdAt) + ' ' + tr('à') + ' ' + r.to + (r.detail ? ' (' + r.detail + ')' : '') + ' · ' + tr('réessayez par Envoyer.');
      }, function () { /* ligne facultative */ });
    }
    function openMail(d, kind) {
      a.call('POST', url('factures/' + d.id + '/courriel/apercu'), { activityId: F.act, kind: kind }).then(function (P) {
        var m = a.modal(tr(kind === 'relance' ? 'Relance par courriel' : 'Facture par courriel')), b = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg');
        if (P.note) m.body.appendChild(el('p', 'comptaDetailSub', tr(P.note)));
        m.body.appendChild(el('p', 'comptaDetailSub', tr('Vérifiez puis modifiez au besoin : rien ne part avant que vous appuyiez sur Envoyer. La facture est jointe en PDF (') + P.attachment + ').'));
        m.body.appendChild(b);
        var ti = input(P.to, 120), si = input(P.subject, 200), xa = el('textarea'); ti.type = 'email'; xa.rows = 10; xa.maxLength = 5000; xa.value = P.text;
        b.appendChild(field('Destinataire', ti)); b.appendChild(field('Objet', si)); b.appendChild(field('Message', xa));
        var send = el('button', 'cmpBtn', tr('Envoyer')); send.type = 'button'; m.body.appendChild(msg); m.body.appendChild(send); // message AU-DESSUS du bouton : visible sans défiler
        function say(t) { msg.textContent = t; if (t && msg.scrollIntoView) msg.scrollIntoView({ block: 'nearest' }); }
        send.addEventListener('click', function () {
          if (!ti.value.trim() || !si.value.trim() || !xa.value.trim()) { say(tr('Il manque') + ' : ' + tr('destinataire, objet et message')); return; }
          send.disabled = true; msg.textContent = '';
          a.call('POST', url('factures/' + d.id + '/courriel/envoyer'), { activityId: F.act, kind: kind, to: ti.value.trim(), subject: si.value.trim(), text: xa.value }).then(function (r) {
            say(r.simulated ? tr(r.note || SIMULE) : r.mode === 'test' ? tr(r.note) : tr('Courriel envoyé à') + ' ' + r.to + '.'); // jamais de succès trompeur : simulé = rien n'est parti ; test = l'adresse de test a reçu, pas le client
          }, function (er) { say(er.message); send.disabled = false; });
        });
      }, function (er) { var m = a.modal(tr('Courriel')); m.body.appendChild(el('p', 'msg comptaMsg', er.message)); });
    }
    function openMailSettings() {
      a.call('GET', url('courriel/reglages')).then(function (S) {
        var m = a.modal(tr('Courriel et signature')), b = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg'), bcc = S.bccSelf;
        if (S.note) m.body.appendChild(el('p', 'comptaDetailSub', tr(S.note)));
        m.body.appendChild(el('p', 'comptaDetailSub', tr('Ces informations servent à l’envoi de vos factures et relances. Votre courriel de compte est proposé comme adresse d’expéditeur ; vous pouvez le changer. Les courriels partent de l’adresse de Noèsis sous le nom affiché ; vos clients répondent à « Répondre à » (à défaut, à cette adresse d’expéditeur).')));
        m.body.appendChild(b); m.body.appendChild(msg);
        var fe = input(S.fromEmail, 120), fn = input(S.fromName, 80), re = input(S.replyTo, 120), sg = el('textarea'); fe.type = 'email'; re.type = 'email'; sg.rows = 4; sg.maxLength = 1000; sg.value = S.signature;
        b.appendChild(field('Adresse d’expéditeur', fe)); b.appendChild(field('Nom affiché', fn)); b.appendChild(field('Répondre à', re)); b.appendChild(field('Signature', sg));
        var bw = el('div', 'comptaField'); bw.appendChild(el('span', 'comptaFieldLabel', tr('Copie cachée à moi-même')));
        function paintBcc() { bw.querySelectorAll('.cmpSeg').forEach(function (x) { x.remove(); }); bw.appendChild(seg([[true, 'Oui'], [false, 'Non']], function () { return bcc; }, function (v) { bcc = v; paintBcc(); })); }
        paintBcc(); b.appendChild(bw);
        var save = el('button', 'cmpBtn', tr('Enregistrer')); save.type = 'button'; m.body.appendChild(save); TMT.ui.dockEnregistrer(save, m.veil);
        save.addEventListener('click', function () {
          save.disabled = true;
          a.call('PUT', '/api/compta/courriel/reglages', { activityId: F.act, fromEmail: fe.value.trim(), fromName: fn.value.trim(), replyTo: re.value.trim(), signature: sg.value.trim(), bccSelf: bcc, provider: S.provider })
            .then(function () { m.close(); }, function (er) { msg.textContent = er.message; save.disabled = false; });
        });
      }, function () { /* message déjà affiché par la page */ });
    }

    // ----- Éditeur de facture / de soumission -----
    function openEditor(kind, d, pickId) {
      var isInv = kind === 'inv', clients = F.cli.filter(function (c) { return !c.archived || (d && d.clientId === c.id); });
      var D = d ? { clientId: d.clientId, date: d.date, dueDate: d.dueDate, taxMode: d.taxMode, notes: d.notes || '', currency: d.currency || '', rate: d.currency ? TMT.comptaDevises.rateText(d.rateMicro) : '', lines: d.lines.map(function (l) { return { description: l.description, qty: qtyText(l.qty), unit: (l.unit / 100).toFixed(2).replace('.', ',') }; }) }
        : { clientId: pickId != null ? pickId : clients.length ? clients[0].id : null, date: a.todayIso(), dueDate: a.addDays(a.todayIso(), 30), taxMode: 'tpstvq', notes: '', currency: '', rate: '', lines: [{ description: '', qty: '1', unit: '' }] };
      var dv = TMT.comptaDevises, m = a.modal(d ? (isInv ? tr('Facture') + ' ' + tr('(brouillon)') : tr('Soumission') + ' ' + d.number) : tr(isInv ? 'Nouvelle facture' : 'Nouvelle soumission')), b = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg');
      m.card.classList.add('comptaCardSaisie'); m.body.appendChild(b); m.body.appendChild(msg);
      var save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); save.type = 'button'; save.disabled = true;
      function parseQty(s) { var t = String(s || '').replace(/\s/g, '').replace(',', '.'); return /^\d+(\.\d{1,3})?$/.test(t) && parseFloat(t) > 0 ? parseFloat(t) : null; }
      function lineOk(l) { return l.description.trim() && parseQty(l.qty) != null && a.toCents(l.unit) > 0; }
      function missing() {
        var w = []; if (D.clientId == null) w.push('client'); if (D.dueDate < D.date) w.push('échéance'); if (!D.lines.length || !D.lines.every(lineOk)) w.push('lignes'); if (D.currency && dv.parseRate(D.rate) === null) w.push('taux');
        return w.length ? tr('Il manque') + ' : ' + w.map(tr).join(', ') : '';
      }
      var recap = el('div', 'comptaRecap cmpGlass');
      function sub() { return D.lines.reduce(function (s, l) { var q = parseQty(l.qty), u = a.toCents(l.unit); return s + (q && u ? Math.floor((Math.round(q * 1000) * u * 2 + 1000) / 2000) : 0); }, 0); }
      function refresh() {
        var w = missing(); save.textContent = w || tr('Enregistrer'); save.disabled = !!w; save.classList.toggle('cmpBtnInactif', !!w);
        recap.textContent = ''; var t = a.taxes(sub(), D.taxMode);
        if (D.currency) { var rm = dv.parseRate(D.rate); recap.appendChild(dv.note(sub() > 0 && rm ? tr('Total') + ' : ' + dv.line(sub(), D.currency, rm) : tr('Indiquez les montants et le taux.'))); return; } // T17 : en devise, ni TPS ni TVQ
        [['Sous-total', sub()]].concat(D.taxMode === 'tps' || D.taxMode === 'tpstvq' ? [['TPS', t.tps]] : [], D.taxMode === 'tpstvq' ? [['TVQ', t.tvq]] : [], [['Total', t.total]]).forEach(function (r) {
          var row = el('div', 'comptaRow' + (r[0] === 'Total' ? ' strong' : '')); row.appendChild(el('span', null, tr(r[0]))); row.appendChild(el('b', 'comptaNum', a.money(r[1]))); recap.appendChild(row);
        });
      }
      function paint() {
        b.textContent = '';
        if (!clients.length) { b.appendChild(el('p', 'comptaDetailSub', tr('Ajoutez d’abord un client.'))); b.appendChild(btn('Nouveau client', '', function () { m.close(); openClient(null, function (c) { F.cli.push(c); openEditor(kind, d, c.id); }); })); return; } // le client créé est déjà choisi à la réouverture
        var cs = el('select'); clients.forEach(function (c) { var o = el('option', null, c.name); o.value = c.id; if (D.clientId === c.id) o.selected = true; cs.appendChild(o); });
        cs.addEventListener('change', function () { D.clientId = Number(cs.value); refresh(); }); b.appendChild(field('Client', cs));
        var di = dateInput(D.date), du = dateInput(D.dueDate);
        di.addEventListener('change', function () { if (di.value) { D.date = di.value; refresh(); } }); du.addEventListener('change', function () { if (du.value) { D.dueDate = du.value; refresh(); } });
        b.appendChild(field('Date', di)); b.appendChild(field(isInv ? 'Échéance' : 'Valide jusqu’au', du));
        dv.fields(b, D, field, function () { if (D.currency && D.taxMode !== 'exonere') D.taxMode = 'detaxe'; paint(); }, refresh); // T17 : devise facultative (CAD par défaut), taux entré à la main ; en devise, détaxé ou exonéré seulement
        D.lines.forEach(function (l, i) {
          var card = el('div', 'comptaFactLine');
          var top = el('div', 'comptaFactLineHead'), dsc = input(l.description, 200); dsc.placeholder = tr('Description'); dsc.setAttribute('aria-label', tr('Description'));
          dsc.addEventListener('input', function () { l.description = dsc.value; refresh(); }); top.appendChild(dsc);
          if (D.lines.length > 1) top.appendChild(TMT.ui.removeBtn(function () { D.lines.splice(i, 1); paint(); }, tr('Retirer la ligne')));
          card.appendChild(top);
          var row = el('div', 'comptaFactLineRow'), qi = input(l.qty, 10, 'decimal'), pu = input(l.unit, 12, 'decimal'); pu.placeholder = '0,00';
          qi.addEventListener('input', function () { l.qty = qi.value; refresh(); }); pu.addEventListener('input', function () { l.unit = pu.value; refresh(); });
          row.appendChild(field('Quantité', qi)); row.appendChild(field(D.currency ? tr('Prix unitaire') + ' (' + D.currency + ')' : 'Prix unitaire', pu)); card.appendChild(row); b.appendChild(card);
        });
        if (D.lines.length < 50) b.appendChild(TMT.ui.addBtn(tr('Ajouter une ligne'), function () { D.lines.push({ description: '', qty: '1', unit: '' }); paint(); }));
        var ts = el('select'); TAXES.filter(function (k) { return !D.currency || k[0] === 'detaxe' || k[0] === 'exonere'; }).forEach(function (k) { var o = el('option', null, tr(k[1])); o.value = k[0]; if (D.taxMode === k[0]) o.selected = true; ts.appendChild(o); });
        ts.addEventListener('change', function () { D.taxMode = ts.value; refresh(); }); b.appendChild(field('Taxes', ts));
        var ni = el('textarea'); ni.rows = 3; ni.maxLength = 500; ni.value = D.notes; ni.addEventListener('input', function () { D.notes = ni.value; }); b.appendChild(field('Notes (facultatif)', ni));
        b.appendChild(recap); refresh();
      }
      paint(); m.body.appendChild(save); TMT.ui.dockEnregistrer(save, m.veil);
      save.addEventListener('click', function () {
        var body = { activityId: F.act, clientId: D.clientId, date: D.date, dueDate: D.dueDate, taxMode: D.taxMode, notes: D.notes.trim(),
          lines: D.lines.map(function (l) { return { description: l.description.trim(), qty: parseQty(l.qty), unit: a.toCents(l.unit) }; }) };
        if (D.currency) { body.currency = D.currency; body.rate = D.rate.trim(); }
        save.disabled = true;
        (d ? a.call('PUT', '/api/compta/' + (isInv ? 'factures/' : 'soumissions/') + d.id, body) : a.call('POST', '/api/compta/' + (isInv ? 'factures' : 'soumissions'), body)).then(function () { m.close(); done(); }, function (er) { msg.textContent = er.message; save.disabled = false; });
      });
    }

    // ----- Facture à partir du temps (T12) : période + taux horaire -> heures du chrono proposées (décochables) -> BROUILLON ; rien d'automatique, aucun numéro, aucune écriture -----
    function openTime() {
      var clients = F.cli.filter(function (c) { return !c.archived; }), t0 = a.todayIso(), y = Number(t0.slice(0, 4)), mo = Number(t0.slice(5, 7));
      var last = new Date(y, mo, 0).getDate(), D = { clientId: clients.length ? clients[0].id : null, from: t0.slice(0, 7) + '-01', to: t0.slice(0, 7) + '-' + (last < 10 ? '0' : '') + last, rate: '', taxMode: 'tpstvq', groupBy: 'jour', items: null, off: {} }, tk = 0;
      var m = a.modal(tr('Facture à partir du temps')), b = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg'), listBox = el('div'), recap = el('div', 'comptaRecap cmpGlass');
      m.card.classList.add('comptaCardSaisie'); m.body.appendChild(b); m.body.appendChild(msg);
      var save = el('button', 'cmpBtn cmpBtnInactif', tr('Créer le brouillon')); save.type = 'button'; save.disabled = true;
      function say(t) { msg.textContent = t; if (t && msg.scrollIntoView) msg.scrollIntoView({ block: 'nearest' }); } // message visible sans défiler
      function hm(sec) { var mn = Math.round(sec / 60); return Math.floor(mn / 60) + ' h ' + (mn % 60 < 10 ? '0' : '') + (mn % 60); }
      function picked() { return (D.items || []).filter(function (i) { return !D.off[i.id]; }); }
      function lineGroups() { // mêmes règles que le serveur : arrondi au centième d'heure sur le TOTAL de chaque ligne (jour ou période)
        var p = picked(), g = {}; if (D.groupBy === 'tout') return p.length ? [p.reduce(function (s, i) { return s + i.seconds; }, 0)] : [];
        p.forEach(function (i) { g[i.date] = (g[i.date] || 0) + i.seconds; }); return Object.keys(g).sort().map(function (k) { return g[k]; });
      }
      function figures() { var u = a.toCents(D.rate) || 0, sub = 0, h = 0; lineGroups().forEach(function (sec) { var cs = Math.round(sec / 36); h += cs; sub += Math.floor((cs * 10 * u * 2 + 1000) / 2000); }); return { hours: h / 100, sub: sub, t: a.taxes(sub, D.taxMode) }; }
      function missing() {
        var w = []; if (D.clientId == null) w.push('client'); if (!(a.toCents(D.rate) > 0)) w.push('taux horaire'); if (!picked().length) w.push('heures');
        return w.length ? tr('Il manque') + ' : ' + w.map(tr).join(', ') : '';
      }
      function refresh() {
        var w = missing(); save.textContent = w || tr('Créer le brouillon'); save.disabled = !!w; save.classList.toggle('cmpBtnInactif', !!w);
        recap.textContent = ''; var f = figures(), rows = [['Heures', String(f.hours).replace('.', ',') + ' h'], ['Sous-total', a.money(f.sub)]].concat(D.taxMode === 'tps' || D.taxMode === 'tpstvq' ? [['TPS', a.money(f.t.tps)]] : [], D.taxMode === 'tpstvq' ? [['TVQ', a.money(f.t.tvq)]] : [], [['Total', a.money(f.t.total)]]);
        rows.forEach(function (r) { var row = el('div', 'comptaRow' + (r[0] === 'Total' ? ' strong' : '')); row.appendChild(el('span', null, tr(r[0]))); row.appendChild(el('b', 'comptaNum', r[1])); recap.appendChild(row); });
      }
      function paintItems() {
        listBox.textContent = '';
        if (D.items === null) return;
        if (!D.items.length) { listBox.appendChild(el('p', 'comptaDetailSub', tr('Aucune heure à facturer sur cette période.'))); return; }
        D.items.forEach(function (i) {
          var row = el('label', 'activityEditRow activityEditVis'), txt = el('span', null, a.shortDay(i.date) + ' · ' + hm(i.seconds) + (i.note ? ' · ' + i.note : ''));
          var sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !D.off[i.id]; sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack'));
          cb.addEventListener('change', function () { if (cb.checked) delete D.off[i.id]; else D.off[i.id] = true; refresh(); });
          row.appendChild(txt); row.appendChild(sw); listBox.appendChild(row);
        });
      }
      function load(keepMsg) { // relit les heures proposées (jamais celles déjà facturées) ; tout est coché par défaut
        var my = ++tk; if (keepMsg !== true) msg.textContent = ''; D.items = null; D.off = {}; paintItems(); refresh();
        if (!D.from || !D.to) return;
        a.call('GET', '/api/compta/temps-facturable?activityId=' + encodeURIComponent(F.act) + '&from=' + D.from + '&to=' + D.to).then(function (r) { if (my !== tk || !m.card.isConnected) return; D.items = r.items; paintItems(); refresh(); },
          function (er) { if (my === tk && m.card.isConnected) { say(er.message); } });
      }
      if (!clients.length) { b.appendChild(el('p', 'comptaDetailSub', tr('Ajoutez d’abord un client.'))); b.appendChild(btn('Nouveau client', '', function () { m.close(); openClient(null); })); return; }
      var cs = el('select'); clients.forEach(function (c) { var o = el('option', null, c.name); o.value = c.id; cs.appendChild(o); });
      cs.addEventListener('change', function () { D.clientId = Number(cs.value); refresh(); }); b.appendChild(field('Client', cs));
      var fi = dateInput(D.from), ti = dateInput(D.to), pr = el('div', 'comptaFactLineRow');
      fi.addEventListener('change', function () { D.from = fi.value; load(); }); ti.addEventListener('change', function () { D.to = ti.value; load(); });
      pr.appendChild(field('Du', fi)); pr.appendChild(field('Au', ti)); b.appendChild(pr);
      var ri = input('', 12, 'decimal'); ri.placeholder = '0,00'; ri.addEventListener('input', function () { D.rate = ri.value; refresh(); }); b.appendChild(field('Taux horaire ($/h)', ri));
      var ts = el('select'); TAXES.forEach(function (k) { var o = el('option', null, tr(k[1])); o.value = k[0]; if (D.taxMode === k[0]) o.selected = true; ts.appendChild(o); });
      ts.addEventListener('change', function () { D.taxMode = ts.value; refresh(); }); b.appendChild(field('Taxes', ts));
      b.appendChild(seg([['jour', 'Par jour'], ['tout', 'Total']], function () { return D.groupBy; }, function (v) { D.groupBy = v; b.querySelectorAll('.cmpSeg button').forEach(function (x, k) { var on = (k === 0) === (v === 'jour'); x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); }); refresh(); }));
      b.appendChild(recap); b.appendChild(listBox); refresh(); load();
      m.body.appendChild(save); TMT.ui.dockEnregistrer(save, m.veil);
      save.addEventListener('click', function () {
        var body = { activityId: F.act, clientId: D.clientId, from: D.from, to: D.to, rate: a.toCents(D.rate), taxMode: D.taxMode, groupBy: D.groupBy, timeEntryIds: picked().map(function (i) { return i.id; }) };
        save.disabled = true; say('');
        a.call('POST', '/api/compta/factures/depuis-temps', body).then(function (draft) { m.close(); done(); openDoc(draft); }, function (er) { say(er.message); save.disabled = false; if (er.code === 'heures_deja_facturees') load(true); });
      });
    }

    // ----- Fiche client -----
    function openClient(c, onCreated) { // onCreated (facultatif) : rappelé avec le client créé, au lieu de revenir à la liste
      var C = { name: c ? c.name : '', address: c ? c.address : '', email: c ? c.email : '', taxNo: c ? c.taxNo : '' };
      var m = a.modal(c ? c.name : tr('Nouveau client')), b = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg');
      m.body.appendChild(b); m.body.appendChild(msg);
      var save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); save.type = 'button'; save.disabled = true;
      function refresh() { var w = C.name.trim() ? '' : tr('Il manque') + ' : ' + tr('nom'); save.textContent = w || tr('Enregistrer'); save.disabled = !!w; save.classList.toggle('cmpBtnInactif', !!w); }
      var ni = input(C.name, 80), ai = el('textarea'), ei = input(C.email, 120), ti = input(C.taxNo, 30);
      ai.rows = 2; ai.maxLength = 200; ai.value = C.address; ei.inputMode = 'email'; ei.type = 'email';
      ni.addEventListener('input', function () { C.name = ni.value; refresh(); }); ai.addEventListener('input', function () { C.address = ai.value; }); ei.addEventListener('input', function () { C.email = ei.value; }); ti.addEventListener('input', function () { C.taxNo = ti.value; });
      b.appendChild(field('Nom', ni)); b.appendChild(field('Adresse', ai)); b.appendChild(field('Courriel', ei)); b.appendChild(field('N° de taxes', ti));
      if (c) {
        b.appendChild(btn(c.archived ? 'Désarchiver' : 'Archiver', 'cmpBtnIdle', function () { saveIt(!c.archived); }));
        b.appendChild(btn('Supprimer le client', 'cmpBtnDanger', function () { // R4 : action rare, en bas, en rouge ; refusée par le serveur si des documents existent
          TMT.ui.confirm(tr('Supprimer') + ' « ' + c.name + ' » ?', { danger: true, ok: tr('Supprimer') }).then(function (ok) {
            if (ok) a.call('DELETE', '/api/compta/clients/' + c.id + '?activityId=' + encodeURIComponent(F.act)).then(function () { m.close(); done(); }, function (er) { msg.textContent = er.message; });
          });
        }));
      }
      m.body.appendChild(save); refresh(); TMT.ui.dockEnregistrer(save, m.veil);
      function saveIt(archived) {
        var body = { activityId: F.act, name: C.name.trim(), address: C.address.trim(), email: C.email.trim(), taxNo: C.taxNo.trim(), archived: archived };
        save.disabled = true;
        a.call(c ? 'PUT' : 'POST', '/api/compta/clients' + (c ? '/' + c.id : ''), body).then(function (nc) { m.close(); if (!c && onCreated && nc && nc.id != null) onCreated(nc); else done(); }, function (er) { msg.textContent = er.message; save.disabled = false; });
      }
      save.addEventListener('click', function () { saveIt(c ? c.archived : false); });
    }

    // ----- Mentions de l'activité (rien de prérempli ; le PDF ne porte que ce qui est saisi ici) -----
    function openBiz() {
      a.call('GET', url('mentions')).then(function (B) {
        var m = a.modal(tr('Mes mentions')), b = el('div', 'comptaFormFields'), msg = el('p', 'msg comptaMsg');
        m.body.appendChild(el('p', 'comptaDetailSub', tr('Ces informations figurent sur vos PDF. Vérifiez les mentions exigées par votre juridiction.')));
        m.body.appendChild(b); m.body.appendChild(msg);
        var ni = input(B.name, 80), ai = el('textarea'), ei = input(B.email, 120), ps = input(B.tpsNo, 30), vs = input(B.tvqNo, 30);
        ai.rows = 2; ai.maxLength = 200; ai.value = B.address; ei.type = 'email';
        b.appendChild(field('Nom', ni)); b.appendChild(field('Adresse', ai)); b.appendChild(field('Courriel', ei)); b.appendChild(field('N° de TPS', ps)); b.appendChild(field('N° de TVQ', vs));
        var save = el('button', 'cmpBtn', tr('Enregistrer')); save.type = 'button'; m.body.appendChild(save); TMT.ui.dockEnregistrer(save, m.veil);
        save.addEventListener('click', function () {
          save.disabled = true;
          a.call('PUT', '/api/compta/mentions', { activityId: F.act, name: ni.value.trim(), address: ai.value.trim(), email: ei.value.trim(), tpsNo: ps.value.trim(), tvqNo: vs.value.trim() })
            .then(function () { m.close(); }, function (er) { msg.textContent = er.message; save.disabled = false; });
        });
      }, function () { /* message déjà affiché par la page */ });
    }

    // ----- Page -----
    function paint() {
      box.textContent = '';
      var vs = el('div', 'comptaFiltersScroll'); vs.appendChild(seg(VIEWS, function () { return F.view; }, function (v) { F.view = v; paint(); })); box.appendChild(vs); // quatre vues : même rangée défilante que les puces, « Soumissions » n'est plus coupé
      var addDef = F.view === 'inv' ? ['Nouvelle facture', function () { openEditor('inv', null); }] : F.view === 'ach' ? ['Nouvelle facture à payer', function () { a.openForm({ payable: true }); }] : F.view === 'quo' ? ['Nouvelle soumission', function () { openEditor('quo', null); }] : ['Nouveau client', function () { openClient(null); }];
      if (F.loaded && !F[F.view].length) { // rien dans cette vue : ni puces, ni recherche, ni tri ; une phrase et UN bouton (analyse de simplicité, 31 déc. 2026)
        box.appendChild(el('p', 'comptaEmpty', tr(F.view === 'inv' ? 'Aucune facture pour l’instant. Créez la première pour la suivre jusqu’au paiement.' : F.view === 'ach' ? 'Aucune facture à payer. Ajoutez celles de vos fournisseurs pour ne rien oublier.' : F.view === 'quo' ? 'Aucune soumission. Proposez un prix à un client, puis transformez-la en facture.' : 'Aucun client. Ajoutez-en un pour le facturer en quelques gestes.')));
        if (!RO) box.appendChild(TMT.ui.addBtn(tr(addDef[0]), addDef[1]));
        if (!RO && F.view !== 'ach') box.appendChild(btn('Mes mentions', 'cmpBtnIdle', openBiz)); // les mentions légales restent réglables avant la première facture
        if (!RO && F.view === 'inv') box.appendChild(btn('Courriel et signature', 'cmpBtnIdle', openMailSettings));
        return;
      }
      if (F.view !== 'cli') {
        var isInv = F.view === 'inv', isAch = F.view === 'ach', defs = isInv ? INV_FILTERS : isAch ? ACH_FILTERS : QUO_FILTERS, all = F[F.view];
        var chips = defs.map(function (o) {
          var c = countBy(all, o[0]); // calculé sur les données déjà chargées, sans nouvelle route
          return [o[0], tr(o[1]) + ' · ' + c.n + ((isInv || isAch) && AMOUNT_FILTERS[o[0]] ? ' · ' + a.money(c.sum) : '')];
        });
        var sc = el('div', 'comptaFiltersScroll');
        sc.appendChild(seg(chips, function () { return isInv ? F.filter : isAch ? F.afilter : F.qfilter; }, function (v) { if (isInv) F.filter = v; else if (isAch) F.afilter = v; else F.qfilter = v; paint(); })); box.appendChild(sc);
        requestAnimationFrame(function () { var on = sc.querySelector('.on'); if (on) sc.scrollLeft = on.offsetLeft - (sc.clientWidth - on.offsetWidth) / 2; }); // la puce active reste visible
        if (!RO && isInv && F.rec > 0) { box.appendChild(btn('Récurrentes (' + F.rec + ')', 'cmpBtnIdle', openRecurrentes)); }
      }
      var tools = el('div', F.view === 'cli' ? null : 'comptaFactLineRow'), si = el('input'); // recherche : la liste seule est repeinte, le champ garde le focus
      si.type = 'search'; si.value = F.q; si.maxLength = 60; si.autocomplete = 'off'; si.placeholder = tr(F.view === 'cli' ? 'Rechercher un client' : 'Rechercher'); si.setAttribute('aria-label', si.placeholder);
      si.addEventListener('input', function () { F.q = si.value; paintList(); });
      var sw = el('div', 'comptaField'); sw.appendChild(si); tools.appendChild(sw);
      if (F.view !== 'cli') {
        var so = el('select'); so.setAttribute('aria-label', tr('Trier par'));
        SORTS.forEach(function (o) { var op = el('option', null, tr('Trier') + ' : ' + tr(o[1])); op.value = o[0]; if (F.sort === o[0]) op.selected = true; so.appendChild(op); });
        so.addEventListener('change', function () { F.sort = so.value; paintList(); });
        var sf = el('div', 'comptaField'); sf.appendChild(so); tools.appendChild(sf);
      }
      box.appendChild(tools);
      if (!RO) box.appendChild(TMT.ui.addBtn(tr(addDef[0]), addDef[1]));
      if (!RO && F.view === 'inv') box.appendChild(btn('Facture à partir du temps', 'cmpBtnIdle', openTime)); // T12 : brouillon prérempli avec les heures du chrono
      list = el('div'); box.appendChild(list); paintList();
      if (!RO && F.view !== 'ach') box.appendChild(btn('Mes mentions', 'cmpBtnIdle', openBiz)); // les mentions figurent sur les PDF de vente : inutiles pour les achats
      if (!RO && F.view === 'inv') box.appendChild(btn('Courriel et signature', 'cmpBtnIdle', openMailSettings));
    }
    var list = null;
    function paintList() {
      if (!list || !list.isConnected) return;
      list.textContent = '';
      var st = F.view === 'inv' ? F.filter : F.view === 'ach' ? F.afilter : F.qfilter;
      var rows = F.view === 'cli' ? F.cli.filter(function (d) { return matches(d, F.q, 'cli'); })
        : sortRows(F[F.view].filter(function (d) { return inChip(d, st) && matches(d, F.q, F.view); }), F.sort);
      if (!rows.length) {
        var filtered = F.q.trim() || (F.view !== 'cli' && st !== 'all');
        list.appendChild(el('p', 'comptaEmpty', tr(filtered ? 'Aucun résultat pour ce filtre.' : F.view === 'inv' ? 'Aucune facture.' : F.view === 'ach' ? 'Aucune facture à payer.' : F.view === 'quo' ? 'Aucune soumission.' : 'Aucun client.')));
        return;
      }
      var card = el('div', 'comptaList cmpGlass');
      rows.forEach(function (d) {
        var r = el('button', 'comptaLine cmpSepRow' + (d.status === 'annulee' || d.archived ? ' cancelled' : '')); r.type = 'button';
        var left = el('span', 'comptaLineMain');
        if (F.view === 'cli') {
          left.appendChild(el('b', null, d.name)); left.appendChild(el('span', 'comptaLineSub', [d.email, d.archived ? tr('archivé') : ''].filter(Boolean).join(' · ') || tr('Aucun courriel')));
          r.appendChild(left); if (RO) r.tabIndex = -1; else r.addEventListener('click', function () { openClient(d); }); // invité : fiche client en lecture seule non offerte
        } else if (F.view === 'ach') {
          left.appendChild(el('b', null, d.supplier + (d.supplierRef ? ' · ' + d.supplierRef : '')));
          left.appendChild(el('span', 'comptaLineSub', a.shortDay(d.date) + ' · ' + statusText(d) + (d.status === 'payee' ? '' : ' · ' + tr('échéance') + ' ' + a.shortDay(d.dueDate))));
          r.appendChild(left); r.appendChild(el('span', 'comptaAmount', a.money(d.total))); r.addEventListener('click', function () { openAchat(d.id); });
        } else {
          left.appendChild(el('b', null, (d.number || tr('Facture')) + ' · ' + d.clientName));
          left.appendChild(el('span', 'comptaLineSub', a.shortDay(d.date) + ' · ' + statusText(d) + (d.currency ? ' · ' + d.currency : '') + (d.recurrente ? ' · ' + tr('Récurrente') : '')));
          r.appendChild(left); r.appendChild(el('span', 'comptaAmount', a.money(d.total))); r.addEventListener('click', function () { openFull(d); });
        }
        card.appendChild(r);
      });
      list.appendChild(card);
    }
    if (opts && opts.openId) { a.call('GET', url('factures/' + opts.openId)).then(openDoc, function () { /* facture introuvable : rien */ }); return; }
    paint(); refresh();
  }

  TMT.comptaFactures = { render: render };
})();
