/* Capital, pages Patrimoine (20 déc. 2026, décision d'Émilien) : deux pages à DROITE de l'écran Comptabilité (js/compta.js), qu'on atteint en glissant vers la gauche.
 *  - Page « Comptes et actifs » (Collecter) : liste de ses comptes bancaires, placements et actifs libres (or, pièces, autres), saisie manuelle (UN seul « + », .cmpAdd),
 *    aide de Noèsis à remplir (proposition à valider, jamais enregistrée seule) et import d'un fichier CSV. Aucune connexion à un agrégateur.
 *  - Page « Partager / Reçus » : une personne + un niveau (Total, Pourcentages) + les comptes cochés ; consentement explicite et daté ; chacun garde le contrôle.
 * Serveur : server/routes/patrimoine.js (montants en cents, jamais de montant au niveau Pourcentages). Composants communs : TMT.ui.addBtn, removeBtn, confirm, .cmpSeg, .cmpBtn,
 * .cmpGlass, .cmpBlockTitle, .cmpSepRow, .toggleSwitch. Fiche : docs/fonctionnalites/patrimoine.md. Données financières : appels fetch directs, aucune copie hors ligne, rien en console. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var KINDS = [['bank', 'Banque'], ['invest', 'Placement'], ['actions', 'Actions'], ['or', 'Or'], ['pieces', 'Pièces'], ['cash', 'Cash'], ['crypto', 'Crypto'], ['immobilier', 'Immobilier'], ['autre', 'Autre']]; // lot 4 : actions, cash et crypto ont leur propre type
  function hasQty(k) { return k !== 'bank' && k !== 'invest' && k !== 'cash'; } // quantité : nombre d'actions, onces, pièces, unités
  var MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var P = { accounts: [], shares: [], people: [], received: [], loaded: false, error: '', openA: null, openS: null, openR: null, host: null };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function money(c) { return (c / 100).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '\u00a0$'; } // espace insécable : le montant ne passe jamais sur deux lignes
  function toCents(str) { var s = String(str || '').replace(/\s/g, '').replace(',', '.'); if (!/^\d+(\.\d{0,2})?$/.test(s)) return null; return Math.round(parseFloat(s) * 100); }
  function kindName(k) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i][0] === k) return tr(KINDS[i][1]); return ''; }
  function dateLabel(iso) { var d = new Date(iso); return d.getDate() + ' ' + tr(MONTHS_SHORT[d.getMonth()]) + ' ' + d.getFullYear(); }
  function pctLabel(n) { return String(n).replace('.', ',') + '\u00a0%'; }
  function call(method, url, body) {
    return fetch(url, { method: method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(tr(d.error || 'Erreur.')); return d; }); },
        function () { throw new Error(tr('Connexion impossible. Réessayez.')); });
  }
  function load() {
    return call('GET', '/api/patrimoine').then(function (d) { P.accounts = d.accounts; P.shares = d.shares; P.people = d.people; P.received = d.received; P.loaded = true; P.error = ''; if (TMT.capitalePatrimoine) TMT.capitalePatrimoine.invalidate(); if (TMT.capitalDettes) TMT.capitalDettes.invalidate(); paint(); },
      function (e) { P.error = e.message; paint(); });
  }
  function reload(msgEl) { return load().then(null, function (e) { if (msgEl) msgEl.textContent = e.message; }); }

  // ---------- éléments communs ----------
  function field(label, input) { var w = el('label', 'comptaField'); w.appendChild(el('span', 'comptaFieldLabel', tr(label))); w.appendChild(input); return w; }
  function input(value, ph, mode, max) { var i = el('input'); i.type = 'text'; i.value = value == null ? '' : value; i.placeholder = ph ? tr(ph) : ''; if (mode) i.inputMode = mode; i.maxLength = max || 80; i.autocomplete = 'off'; return i; }
  function seg(label, options, get, set) {
    var s = el('div', 'cmpSeg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', tr(label));
    options.forEach(function (o) { var x = el('button', get() === o[0] ? 'on' : '', tr(o[1])); x.type = 'button'; x.setAttribute('aria-pressed', get() === o[0] ? 'true' : 'false'); x.addEventListener('click', function () { set(o[0]); }); s.appendChild(x); });
    var sc = el('div', 'comptaFiltersScroll'); sc.appendChild(s); return sc;
  }
  function removeCorner(fn, label) { var b = TMT.ui.removeBtn(fn, label); b.classList.add('cmpRemove--corner'); b.setAttribute('aria-label', label); return b; } // croix rouge officielle (R32, R43), coin haut droit de la fiche, toujours après confirmation
  function saveBtn(label, ok) { var b = el('button', 'cmpBtn' + (ok ? '' : ' cmpBtnInactif'), tr(label)); b.type = 'button'; b.disabled = !ok; return b; }
  function toggleRow(label, checked, onChange) {
    var row = el('label', 'activityEditRow activityEditVis'); row.appendChild(el('span', null, label));
    var sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = checked; cb.setAttribute('role', 'switch'); sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack')); row.appendChild(sw);
    cb.addEventListener('change', function () { onChange(cb.checked); }); return row;
  }
  function line(main, sub, amount, onClick, open) {
    var b = el('button', 'comptaLine cmpSepRow'); b.type = 'button'; b.setAttribute('aria-expanded', open ? 'true' : 'false');
    var m = el('span', 'comptaLineMain'); m.appendChild(el('b', null, main)); m.appendChild(el('span', 'comptaLineSub', sub)); b.appendChild(m);
    if (amount != null) b.appendChild(el('span', 'comptaAmount', amount));
    b.addEventListener('click', onClick); return b;
  }

  // ---------- Page 1 : Comptes et actifs ----------
  function paintA(box) {
    var total = P.accounts.reduce(function (t, a) { return t + a.valueCents; }, 0);
    box.appendChild(el('p', 'comptaDetailSub', P.accounts.length + ' ' + tr(P.accounts.length > 1 ? 'comptes et actifs' : 'compte ou actif') + ' · ' + money(total)));
    if (TMT.capitalePatrimoine) { // lot 4 : anneau, filtres secteur et lieu, une ligne par type (js/capitale-patrimoine.js) ; la liste ci-dessous reste le repli
      box.textContent = '';
      if (!P.accounts.length && P.openA !== 'new') box.appendChild(el('p', 'comptaEmpty', tr('Aucun compte ni actif pour l’instant.')));
      TMT.capitalePatrimoine.paint(box, { accounts: P.accounts, openId: function () { return P.openA; }, setOpen: function (id) { P.openA = id; }, accForm: accForm, repaint: paint });
      box.appendChild(TMT.ui.addBtn(tr('Ajouter un actif'), function () { P.openA = P.openA === 'new' ? null : 'new'; paint(); }));
      if (P.openA === 'new') { var nf0 = accForm(null); nf0.classList.add('cmpGlass', 'comptaFormCard'); box.appendChild(nf0); }
      box.appendChild(importBlock());
      if (TMT.capitalDettes) TMT.capitalDettes.paint(box, { repaint: paint }); // lot 4 : groupe « Dettes » et ligne « Valeur nette », sous les actifs (js/capital-dettes.js)
      return;
    }
    box.appendChild(TMT.ui.addBtn(tr('Ajouter'), function () { P.openA = P.openA === 'new' ? null : 'new'; paint(); }));
    if (P.openA === 'new') { var nf = accForm(null); nf.classList.add('cmpGlass', 'comptaFormCard'); box.appendChild(nf); }
    box.appendChild(importBlock());
    if (!P.accounts.length) { if (P.openA !== 'new') box.appendChild(el('p', 'comptaEmpty', tr('Aucun compte ni actif pour l’instant.'))); return; }
    var list = el('div', 'comptaList cmpGlass');
    P.accounts.forEach(function (a) {
      var open = P.openA === a.id;
      var sub = kindName(a.kind) + (a.qty ? ' · ' + String(a.qty).replace('.', ',') : '') + (a.source === 'import' ? ' · ' + tr('importé') : '');
      list.appendChild(line(a.name, sub, money(a.valueCents), function () { P.openA = open ? null : a.id; paint(); }, open));
      if (open) list.appendChild(accForm(a));
    });
    box.appendChild(list);
  }
  // Formulaire d'un compte ou actif : se déroule sur place (R36). Un seul formulaire pour la saisie manuelle, l'or, les pièces et les autres actifs.
  function accForm(acc) {
    var F = acc ? { name: acc.name, kind: acc.kind, qty: acc.qty == null ? '' : String(acc.qty).replace('.', ','), value: (acc.valueCents / 100).toFixed(2).replace('.', ','), note: acc.note || '' } : { name: '', kind: 'bank', qty: '', value: '', note: '' };
    var X = TMT.capitalePatrimoine; if (X) { var xf = X.initF(acc); for (var xk in xf) F[xk] = xf[xk]; }
    var describe = '', helpMsg = '';
    var card = el('div', 'comptaInline');
    var msg = el('p', 'msg comptaMsg');
    function ok() { var v = toCents(F.value || '0'); return F.name.trim().length > 0 && v != null && (F.qty === '' || /^\d+([.,]\d+)?$/.test(F.qty)) && (!X || X.valid(F)); }
    function paintForm() {
      card.textContent = '';
      var fs = el('div', 'comptaFormFields');
      if (!acc) { // aide de Noèsis : une phrase libre devient une PROPOSITION de champs, à vérifier et à enregistrer soi-même
        var d = input(describe, 'Ex. 10 pièces d’or Maple Leaf 1 oz', null, 200); d.addEventListener('input', function () { describe = d.value; ask.disabled = !describe.trim(); ask.classList.toggle('cmpBtnInactif', !describe.trim()); });
        var ask = el('button', 'cmpBtn cmpBtnIdle', tr('Noèsis propose')); ask.type = 'button'; ask.disabled = !describe.trim(); ask.classList.toggle('cmpBtnInactif', !describe.trim());
        ask.addEventListener('click', function () {
          ask.disabled = true; msg.textContent = '';
          call('POST', '/api/patrimoine/suggest', { text: describe }).then(function (s) {
            F.name = s.name; F.kind = s.kind; F.qty = s.qty ? String(s.qty).replace('.', ',') : '';
            helpMsg = tr('Noèsis propose ce type, cette quantité et ce nom. Ajoutez la valeur, vérifiez, puis enregistrez.'); paintForm();
          }, function (e) { msg.textContent = e.message; ask.disabled = false; });
        });
        fs.appendChild(field('Décrire l’actif à Noèsis', d)); fs.appendChild(ask);
        if (helpMsg) fs.appendChild(el('p', 'comptaDetailSub', helpMsg));
      }
      var n = input(F.name, 'Nom', null, 80); n.addEventListener('input', function () { F.name = n.value; refresh(); });
      fs.appendChild(field('Nom', n));
      fs.appendChild(seg('Type', KINDS, function () { return F.kind; }, function (v) { F.kind = v; paintForm(); }));
      if (hasQty(F.kind)) { var q = input(F.qty, '', 'decimal', 12); q.addEventListener('input', function () { F.qty = q.value.trim(); refresh(); }); fs.appendChild(field(F.kind === 'actions' ? 'Nombre d’actions' : 'Quantité', q)); }
      var v = input(F.value, '0,00', 'decimal', 14); v.addEventListener('input', function () { F.value = v.value; refresh(); }); fs.appendChild(field(F.kind === 'immobilier' ? 'Valeur actuelle ($)' : X && X.physical(F.kind) ? 'Valeur du jour ($)' : 'Valeur ($)', v));
      if (F.kind === 'immobilier') { var nt = input(F.note, '', null, 120); nt.addEventListener('input', function () { F.note = nt.value; }); fs.appendChild(field('Adresse ou note (facultatif)', nt)); }
      if (X) X.fields(F, fs, refresh);
      card.appendChild(fs); card.appendChild(msg);
      card.appendChild(save);
      if (acc) card.appendChild(removeCorner(function () {
        TMT.ui.confirm(tr('Retirer ce compte ? Il sortira aussi des partages.'), { ok: tr('Supprimer'), danger: true }).then(function (y) {
          if (y) call('DELETE', '/api/patrimoine/accounts/' + acc.id).then(function () { P.openA = null; return load(); }, function (e) { msg.textContent = e.message; });
        });
      }, tr('Supprimer')));
    }
    var save = saveBtn('Enregistrer', ok());
    function refresh() { var g = ok(); save.disabled = !g; save.classList.toggle('cmpBtnInactif', !g); }
    save.addEventListener('click', function () {
      var body = { name: F.name.trim(), kind: F.kind, valueCents: toCents(F.value || '0') };
      if (hasQty(F.kind) && F.qty !== '') body.qty = Number(F.qty.replace(',', '.'));
      if (F.kind === 'immobilier') body.note = F.note.trim();
      if (X) X.body(F, acc, body);
      save.disabled = true; msg.textContent = '';
      call(acc ? 'PUT' : 'POST', '/api/patrimoine/accounts' + (acc ? '/' + acc.id : ''), body).then(function () { P.openA = null; return load(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
    paintForm(); return card;
  }
  // Import d'un fichier CSV (nom ; type ; valeur) : lu dans l'appareil, envoyé tout ou rien ; aucun relevé n'est conservé.
  function typeOf(s) {
    var w = String(s || '').trim().toLowerCase();
    if (/immobili|maison|condo|appartement|terrain|chalet|duplex|logement/.test(w)) return 'immobilier';
    if (/banque|bank|compte|ch[eè]que|[ée]pargne|caisse/.test(w)) return 'bank';
    if (/placement|invest|reer|rrsp|celi|tfsa|reee|cri|courtage|action/.test(w)) return 'invest';
    if (/pi[èe]ce/.test(w)) return 'pieces';
    if (/\bor\b|lingot|gold/.test(w)) return 'or';
    return 'autre';
  }
  function parseCsv(text) {
    var lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(function (l) { return l.trim(); }), rows = [];
    if (!lines.length) return { error: tr('Le fichier est vide.') };
    var sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length && lines[0].indexOf(';') >= 0 ? ';' : (lines[0].indexOf('\t') >= 0 ? '\t' : ',');
    for (var i = 0; i < lines.length; i++) {
      var c = lines[i].split(sep).map(function (x) { return x.trim().replace(/^"|"$/g, ''); });
      if (i === 0 && toCents(c[2]) == null && /nom|name|compte|type|valeur/i.test(lines[0])) continue; // ligne d'en-tête
      var v = c.length > 2 ? toCents(c[2]) : 0;
      if (!c[0] || v == null) return { error: tr('Ligne') + ' ' + (i + 1) + ' : ' + tr('nom ou valeur illisible.') };
      rows.push({ name: c[0].slice(0, 80), kind: typeOf(c[1]), valueCents: v });
    }
    return rows.length ? { rows: rows } : { error: tr('Le fichier est vide.') };
  }
  function importBlock() {
    var w = el('div', 'comptaFileBlock'), msg = el('p', 'comptaDetailSub');
    var btn = el('button', 'cmpBtn cmpBtnIdle comptaImportBtn'); btn.type = 'button';
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M6 4h12M12 20V8M7 13l5-5 5 5'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path); btn.appendChild(svg); btn.appendChild(el('span', null, tr('Importer un fichier')));
    var inp = el('input'); inp.type = 'file'; inp.accept = '.csv,text/csv,text/plain'; inp.hidden = true; inp.setAttribute('aria-hidden', 'true'); inp.tabIndex = -1;
    btn.addEventListener('click', function () { inp.click(); });
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
      if (f.size > 1000000) { msg.textContent = tr('Fichier trop volumineux.'); return; }
      btn.disabled = true; msg.textContent = '';
      f.text().then(function (txt) {
        var r = parseCsv(txt); if (r.error) throw new Error(r.error);
        return call('POST', '/api/patrimoine/import', { rows: r.rows });
      }).then(function () { return load(); }, function (e) { msg.textContent = e.message; btn.disabled = false; });
    });
    var row = el('div', 'comptaImport'); row.appendChild(btn); row.appendChild(inp); w.appendChild(row);
    w.appendChild(el('p', 'comptaDetailSub', tr('Fichier CSV : nom ; type ; valeur')));
    w.appendChild(msg); return w;
  }

  // ---------- Page 2 : Partager et Reçus ----------
  function free() { return P.people.filter(function (p) { return !P.shares.some(function (s) { return s.toUserId === p.userId; }); }); } // un seul partage par personne : on le modifie plutôt que d'en créer un second
  function levelText(def, levels) { var v = Object.keys(levels || {}).map(function (k) { return levels[k]; }), m = v.indexOf('total') >= 0, p = v.indexOf('pct') >= 0; return tr(m && p ? 'Montants et pourcentages' : (v.length ? (m ? 'Montants' : 'Pourcentages') : (def === 'total' ? 'Montants' : 'Pourcentages'))); }
  function paintB(box) {
    box.appendChild(el('p', 'cmpBlockTitle', tr('Partager mon patrimoine')));
    box.appendChild(el('p', 'comptaDetailSub', tr('Réservé à la personne que vous choisissez. Aucun abonné, aucun code.')));
    if (free().length) box.appendChild(TMT.ui.addBtn(tr('Partager avec une personne'), function () { P.openS = P.openS === 'new' ? null : 'new'; paint(); }));
    else if (!P.people.length) box.appendChild(el('p', 'comptaDetailSub', tr('Aucune personne liée. Liez-vous d’abord à quelqu’un dans Communauté.')));
    if (P.openS === 'new') { var ns = shareForm(null); ns.classList.add('cmpGlass', 'comptaFormCard'); box.appendChild(ns); }
    if (P.shares.length) {
      var list = el('div', 'comptaList cmpGlass');
      P.shares.forEach(function (s) {
        var open = P.openS === s.id, n = s.accountIds.length;
        list.appendChild(line(s.name, levelText(s.level, s.levels) + ' · ' + n + ' ' + tr(n > 1 ? 'comptes' : 'compte') + ' · ' + dateLabel(s.consentAt) + (s.linked === false ? ' · ' + tr('lien interrompu') : ''), null, function () { P.openS = open ? null : s.id; paint(); }, open));
        if (open) list.appendChild(shareForm(s));
      });
      box.appendChild(list);
    }
    box.appendChild(el('p', 'cmpBlockTitle', tr('Reçus')));
    if (!P.received.length) { box.appendChild(el('p', 'comptaEmpty', tr('Personne n’a encore partagé avec vous.'))); return; }
    var rl = el('div', 'comptaList cmpGlass');
    P.received.forEach(function (r) {
      var open = P.openR === r.id;
      rl.appendChild(line(r.name, tr(r.level === 'total' ? 'Montants' : r.level === 'pct' ? 'Pourcentages' : 'Montants et pourcentages') + ' · ' + dateLabel(r.consentAt), r.level === 'total' ? money(r.total) : r.cashPct != null ? pctLabel(r.cashPct) + ' ' + tr('cash') : null, function () { P.openR = open ? null : r.id; paint(); }, open));
      if (open) rl.appendChild(receivedDetail(r));
    });
    box.appendChild(rl);
  }
  function receivedDetail(r) {
    var d = el('div', 'comptaInline capShareDetail'), facts = el('div', 'comptaFacts'), hasPct = false, cashN = 0;
    r.accounts.forEach(function (a) {
      var row = el('div', 'comptaRow'); row.appendChild(el('span', null, a.name + ' · ' + kindName(a.kind)));
      row.appendChild(el('b', null, a.level === 'total' ? money(a.valueCents) : pctLabel(a.pct))); facts.appendChild(row);
      if (a.level === 'pct') { hasPct = true; if (a.kind === 'bank' || a.kind === 'cash') cashN++; }
    });
    if (hasPct && cashN !== 1) { var c = el('div', 'comptaRow'); c.appendChild(el('span', null, tr('Cash'))); c.appendChild(el('b', null, pctLabel(r.cashPct))); facts.appendChild(c); } // un seul compte bancaire ou cash : sa ligne dit déjà le %, pas de doublon
    d.appendChild(facts);
    d.appendChild(el('p', 'comptaDetailSub', tr(r.level === 'total' ? 'Vous voyez tous les montants des comptes partagés.' : r.level === 'pct' ? 'Vous voyez des pourcentages sur les comptes partagés, aucun montant.' : 'Vous voyez des montants sur certains comptes et seulement des pourcentages sur les autres.')));
    var msg = el('p', 'msg comptaMsg'); d.appendChild(msg);
    d.appendChild(removeCorner(function () {
      TMT.ui.confirm(tr('Vous retirer de ce partage ? Vous ne verrez plus ces chiffres.'), { ok: tr('Me retirer'), danger: true }).then(function (y) {
        if (y) call('DELETE', '/api/patrimoine/shares/' + r.id).then(function () { P.openR = null; return load(); }, function (e) { msg.textContent = e.message; });
      });
    }, tr('Me retirer')));
    return d;
  }
  // Partage : personne + niveau par défaut + comptes cochés, chacun à son niveau (Montant ou %) + types inclus automatiquement ; la phrase de consentement dit ce que l'autre voit ; la date est celle de l'enregistrement.
  function namesOf(list) { return list.length > 1 ? list.slice(0, -1).join(', ') + ' ' + tr('et') + ' ' + list[list.length - 1] : list[0]; }
  function shareForm(s) {
    var F = s ? { to: s.toUserId, name: s.name, level: s.level, ids: s.accountIds.slice(), levels: Object.assign({}, s.levels), auto: s.autoKinds.length > 0, kinds: s.autoKinds.slice() }
      : { to: free().length ? free()[0].userId : '', name: free().length ? free()[0].name : '', level: 'pct', ids: [], levels: {}, auto: false, kinds: [] };
    var card = el('div', 'comptaInline'), msg = el('p', 'msg comptaMsg');
    var save = saveBtn('Enregistrer', false);
    function ok() { return !!F.to && F.ids.length > 0; }
    function refresh() { var g = ok(); save.disabled = !g; save.classList.toggle('cmpBtnInactif', !g); }
    function add(id) { if (F.ids.indexOf(id) < 0) { F.ids.push(id); F.levels[id] = F.level; } } // un compte coché prend le niveau par défaut du partage
    function preset() { var inv = P.accounts.filter(function (a) { return a.kind === 'invest' || a.kind === 'actions'; }).map(function (a) { return a.id; }), bk = P.accounts.filter(function (a) { return a.kind === 'bank'; }).map(function (a) { return a.id; }); return { invest: inv, bank: bk }; }
    function cur() { var p = preset(), same = function (x) { return x.length > 0 && x.length === F.ids.length && x.every(function (i) { return F.ids.indexOf(i) >= 0; }); }; return same(p.invest) ? 'invest' : same(p.bank) ? 'bank' : 'sel'; }
    function lvl(id) { return F.levels[id] || F.level; }
    function consent() {
      var who = F.name || tr('Cette personne'), am = [], pc = [];
      P.accounts.forEach(function (a) { if (F.ids.indexOf(a.id) >= 0) (lvl(a.id) === 'total' ? am : pc).push(a.name); });
      var t = !pc.length ? who + ' ' + tr('verra vos montants.') : !am.length ? who + ' ' + tr('verra le cash et des pourcentages par compte, jamais un montant. Les pourcentages se calculent sur les seuls comptes partagés.')
        : who + ' ' + tr('verra les montants de') + ' ' + namesOf(am) + ' ' + tr('et seulement les pourcentages de') + ' ' + namesOf(pc) + '.';
      if (F.auto && F.kinds.length) t += ' ' + tr('Les nouveaux comptes de type') + ' ' + namesOf(F.kinds.map(kindName)) + ' ' + tr('seront inclus automatiquement, au niveau par défaut.');
      return t;
    }
    function paintForm() {
      card.textContent = ''; var fs = el('div', 'comptaFormFields');
      if (s) fs.appendChild(el('p', 'comptaDetailSub', s.name));
      else {
        var sel = el('select'); sel.setAttribute('aria-label', tr('Personne'));
        free().forEach(function (p) { var o = el('option', null, p.name); o.value = p.userId; if (p.userId === F.to) o.selected = true; sel.appendChild(o); });
        sel.addEventListener('change', function () { F.to = sel.value; var p = free().filter(function (x) { return x.userId === sel.value; })[0]; F.name = p ? p.name : ''; paintForm(); });
        fs.appendChild(field('Personne', sel));
      }
      fs.appendChild(el('span', 'comptaFieldLabel', tr('Niveau par défaut')));
      fs.appendChild(seg('Niveau par défaut', [['total', 'Montant'], ['pct', 'Pourcentage']], function () { return F.level; }, function (v) { F.level = v; paintForm(); }));
      var accs = el('div', 'comptaFormFields');
      fs.appendChild(el('span', 'comptaFieldLabel', tr('Comptes partagés')));
      fs.appendChild(seg('Comptes', [['invest', 'Placements'], ['bank', 'Banques'], ['sel', 'Sélection']], cur, function (v) { if (v !== 'sel') { F.ids = []; preset()[v].forEach(add); paintForm(); } }));
      P.accounts.forEach(function (a) {
        var on = F.ids.indexOf(a.id) >= 0, w = el('div', 'capShareAcc');
        w.appendChild(toggleRow(a.name + ' · ' + kindName(a.kind), on, function (v) { var k = F.ids.indexOf(a.id); if (v) add(a.id); else if (k >= 0) { F.ids.splice(k, 1); delete F.levels[a.id]; } paintForm(); }));
        if (on) w.appendChild(seg('Niveau de ' + a.name, [['total', 'Montant'], ['pct', '%']], function () { return lvl(a.id); }, function (v) { F.levels[a.id] = v; paintForm(); }));
        accs.appendChild(w);
      });
      fs.appendChild(accs);
      fs.appendChild(toggleRow(tr('Inclure automatiquement les nouveaux comptes de ces types'), F.auto, function (v) {
        F.auto = v; if (v && !F.kinds.length) P.accounts.forEach(function (a) { if (F.ids.indexOf(a.id) >= 0 && F.kinds.indexOf(a.kind) < 0) F.kinds.push(a.kind); }); paintForm();
      }));
      if (F.auto) {
        KINDS.forEach(function (k) {
          fs.appendChild(toggleRow(tr(k[1]), F.kinds.indexOf(k[0]) >= 0, function (v) { var n = F.kinds.indexOf(k[0]); if (v && n < 0) F.kinds.push(k[0]); if (!v && n >= 0) F.kinds.splice(n, 1); paintForm(); }));
        });
      }
      fs.appendChild(el('p', 'comptaDetailSub', consent()));
      fs.appendChild(el('p', 'comptaDetailSub', tr('En enregistrant, vous consentez à ce partage, daté d’aujourd’hui. Vous pouvez le changer ou le retirer quand vous voulez.')));
      card.appendChild(fs); card.appendChild(msg); card.appendChild(save); refresh();
      if (s) card.appendChild(removeCorner(function () {
        TMT.ui.confirm(tr('Retirer ce partage ? La personne ne verra plus vos chiffres.'), { ok: tr('Retirer'), danger: true }).then(function (y) {
          if (y) call('DELETE', '/api/patrimoine/shares/' + s.id).then(function () { P.openS = null; return load(); }, function (e) { msg.textContent = e.message; });
        });
      }, tr('Retirer le partage')));
    }
    save.addEventListener('click', function () {
      save.disabled = true; msg.textContent = '';
      var lv = {}; F.ids.forEach(function (i) { lv[i] = lvl(i); });
      call('PUT', '/api/patrimoine/shares', { toUserId: F.to, level: F.level, accountIds: F.ids, levels: lv, autoKinds: F.auto ? F.kinds : [], consent: true }).then(function () { P.openS = null; return load(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
    paintForm(); return card;
  }

  // ---------- montage ----------
  function paint() {
    if (!P.host) return;
    [P.host.a, P.host.b].forEach(function (h) { h.textContent = ''; });
    if (P.error) { P.host.a.appendChild(el('p', 'msg comptaMsg', P.error)); return; }
    if (!P.loaded) { P.host.a.appendChild(el('p', 'msg comptaMsg', tr('Chargement…'))); return; }
    paintA(P.host.a); paintB(P.host.b);
  }
  TMT.patrimoine = { mount: function (a, b) { P.host = { a: a, b: b }; paint(); }, load: load, repaint: paint,
    kit: { el: el, money: money, toCents: toCents, call: call, field: field, input: input, seg: seg, saveBtn: saveBtn, removeCorner: removeCorner, line: line } }; // composants prêtés à js/capital-dettes.js
})();
