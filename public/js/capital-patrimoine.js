/* Capital, pages Patrimoine (20 déc. 2026, décision d'Émilien) : deux pages à DROITE de l'écran Comptabilité (js/compta.js), qu'on atteint en glissant vers la gauche.
 *  - Page « Comptes et actifs » (Collecter) : liste de ses comptes bancaires, placements et actifs libres (or, pièces, autres), saisie manuelle (UN seul « + », .cmpAdd),
 *    aide de Noèsis à remplir (proposition à valider, jamais enregistrée seule) et import d'un fichier Excel (menu ⋯). Aucune connexion à un agrégateur.
 *  - Page « Partager / Reçus » : une personne, puis quoi partager, puis un seul niveau (montants ou pourcentages), UNE question à la fois dans une fenêtre (shareWizard) ; consentement explicite et daté ; chacun garde le contrôle.
 * Serveur : server/routes/patrimoine.js (montants en cents, jamais de montant au niveau Pourcentages). Composants communs : TMT.ui.addBtn, removeBtn, confirm, .cmpSeg, .cmpBtn,
 * .cmpGlass, .cmpBlockTitle, .cmpSepRow, .toggleSwitch. Fiche : docs/fonctionnalites/patrimoine.md. Données financières : appels fetch directs, aucune copie hors ligne, rien en console. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var KINDS = [['bank', 'Banque'], ['invest', 'Placement'], ['actions', 'Actions'], ['or', 'Or'], ['pieces', 'Pièces'], ['cash', 'Cash'], ['crypto', 'Crypto'], ['immobilier', 'Immobilier'], ['autre', 'Autre']]; // lot 4 : actions, cash et crypto ont leur propre type
  function hasQty(k) { return k !== 'bank' && k !== 'invest' && k !== 'cash'; } // quantité : nombre d'actions, onces, pièces, unités
  var MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var P = { accounts: [], shares: [], people: [], received: [], loaded: false, error: '', openA: null, openR: null, host: null };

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
      TMT.capitalePatrimoine.paint(box, { menu: moreMenu(), accounts: P.accounts, openId: function () { return P.openA; }, setOpen: function (id) { P.openA = id; }, accForm: accForm, repaint: paint });
      box.appendChild(TMT.ui.addBtn(tr('Ajouter un actif'), function () { P.openA = P.openA === 'new' ? null : 'new'; paint(); }));
      if (P.openA === 'new') { var nf0 = accForm(null); nf0.classList.add('cmpGlass', 'comptaFormCard'); box.appendChild(nf0); }
      box.appendChild(importMsg);
      if (TMT.capitalDettes) TMT.capitalDettes.paint(box, { repaint: paint }); // lot 4 : groupe « Dettes » et ligne « Ce que vous possédez moins ce que vous devez », sous les actifs (js/capital-dettes.js)
      return;
    }
    box.appendChild(TMT.ui.addBtn(tr('Ajouter'), function () { P.openA = P.openA === 'new' ? null : 'new'; paint(); }));
    if (P.openA === 'new') { var nf = accForm(null); nf.classList.add('cmpGlass', 'comptaFormCard'); box.appendChild(nf); }
    box.appendChild(importMsg);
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
      fs.appendChild(X ? X.select('Type', KINDS, function () { return F.kind; }, function (v) { F.kind = v; paintForm(); }) : seg('Type', KINDS, function () { return F.kind; }, function (v) { F.kind = v; paintForm(); })); // neuf types : liste déroulante (R42)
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
  // Import d'un fichier Excel enregistré en CSV (nom ; type ; valeur) : lu dans l'appareil, envoyé tout ou rien ; aucun relevé n'est conservé.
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
  var importMsg = el('p', 'comptaDetailSub');
  var importInp = null;
  function pickFile() {
    if (!importInp) {
      importInp = el('input'); importInp.type = 'file'; importInp.accept = '.csv,text/csv,text/plain'; importInp.hidden = true; document.body.appendChild(importInp); // un seul champ, réutilisé : rien ne s'accumule si on annule
      importInp.addEventListener('change', function () {
        var f = importInp.files && importInp.files[0]; importInp.value = ''; if (!f) return;
        if (f.size > 1000000) { importMsg.textContent = tr('Fichier trop volumineux.'); return; }
        importMsg.textContent = '';
        f.text().then(function (txt) {
          var r = parseCsv(txt); if (r.error) throw new Error(r.error);
          return call('POST', '/api/patrimoine/import', { rows: r.rows });
        }).then(function () { importMsg.textContent = ''; return load(); }, function (e) { importMsg.textContent = e.message; });
      });
    }
    importMsg.textContent = tr('Fichier Excel : nom ; type ; valeur');
    importInp.click();
  }
  // UN seul menu ⋯ (composant commun TMT.ui.dotsMenu) pour tout ce qui n'est pas l'action principale : importer un fichier, exporter pour le comptable.
  function moreMenu() {
    var items = [{ label: tr('Importer un fichier Excel'), onClick: pickFile }];
    if (TMT.capitalRapport) items.push({ label: tr('Exporter pour le comptable'), onClick: TMT.capitalRapport.open });
    return TMT.ui.dotsMenu(tr('Plus'), items);
  }

  // ---------- Page 2 : Partager et Reçus ----------
  function free() { return P.people.filter(function (p) { return !P.shares.some(function (s) { return s.toUserId === p.userId; }); }); } // un seul partage par personne : on le modifie plutôt que d'en créer un second
  function levelText(def, levels) { var v = Object.keys(levels || {}).map(function (k) { return levels[k]; }), m = v.indexOf('total') >= 0, p = v.indexOf('pct') >= 0; return tr(m && p ? 'Montants et pourcentages' : (v.length ? (m ? 'Montants' : 'Pourcentages') : (def === 'total' ? 'Montants' : 'Pourcentages'))); }
  function paintB(box) {
    box.appendChild(el('p', 'cmpBlockTitle', tr('Partager mon patrimoine')));
    box.appendChild(el('p', 'comptaDetailSub', tr('Réservé à la personne que vous choisissez. Aucun abonné, aucun code.')));
    if (free().length) box.appendChild(TMT.ui.addBtn(tr('Partager avec une personne'), function () { shareWizard(null); }));
    else if (!P.people.length) box.appendChild(el('p', 'comptaDetailSub', tr('Aucune personne liée. Liez-vous d’abord à quelqu’un dans Communauté.')));
    if (P.shares.length) {
      var list = el('div', 'comptaList cmpGlass');
      P.shares.forEach(function (s) {
        var n = s.accountIds.length;
        list.appendChild(line(s.name, levelText(s.level, s.levels) + ' · ' + n + ' ' + tr(n > 1 ? 'comptes' : 'compte') + ' · ' + dateLabel(s.consentAt) + (s.linked === false ? ' · ' + tr('lien interrompu') : ''), null, function () { shareWizard(s); }, false));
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
  // Partage en UNE QUESTION À LA FOIS (modèle : « Nouvel objectif », js/objectifs-creer.js) : fenêtre avec ‹ retour (.cmpNavArrow) et ✕ (TMT.ui.closeBtn) en haut, bouton fixe en bas.
  // Étapes : Qui ? (liste) -> Quoi partager ? (liste : tout, placements, banques, choisir) -> Voit : montants ou pourcentages (UN seul niveau pour tout le partage). La phrase de consentement
  // dit ce que l'autre voit ; la date est celle de l'enregistrement. Le serveur et la route PUT /api/patrimoine/shares ne changent pas (un niveau par compte = le même pour tous).
  function namesOf(list) { return list.length > 1 ? list.slice(0, -1).join(', ') + ' ' + tr('et') + ' ' + list[list.length - 1] : list[0]; }
  var liveShare = null;
  function shareWizard(s) {
    if (liveShare) liveShare.close();
    var vals = s ? Object.keys(s.levels || {}).map(function (k) { return s.levels[k]; }) : [];
    var lv0 = vals.length && vals.every(function (x) { return x === vals[0]; }) ? vals[0] : (s ? s.level : 'pct');
    var mixed = !!s && vals.some(function (x) { return x !== vals[0]; }); // niveaux différents d'un compte à l'autre : conservés tant que l'étape « Voit » n'est pas changée
    var F = s ? { to: s.toUserId, name: s.name, level: lv0, levels: Object.assign({}, s.levels), touched: false, ids: s.accountIds.slice(), scope: 'sel', kinds: s.autoKinds.slice() }
      : { to: free().length ? free()[0].userId : '', name: free().length ? free()[0].name : '', level: 'pct', levels: {}, touched: true, ids: [], scope: 'all', kinds: [] };
    var allIds = P.accounts.map(function (a) { return a.id; });
    function ofKinds(ks) { return P.accounts.filter(function (a) { return ks.indexOf(a.kind) >= 0; }).map(function (a) { return a.id; }); }
    var SC = { all: allIds, invest: ofKinds(['invest', 'actions']), bank: ofKinds(['bank']) };
    function same(x, y) { return x.length > 0 && x.length === y.length && x.every(function (i) { return y.indexOf(i) >= 0; }); }
    if (s) F.scope = same(SC.all, F.ids) ? 'all' : same(SC.invest, F.ids) ? 'invest' : same(SC.bank, F.ids) ? 'bank' : 'sel';
    var kinds0 = F.kinds.slice(); // inclusion automatique : celle du partage existant, jamais modifiée ici ; aucune pour un nouveau partage
    var steps = s ? ['what', 'level'] : ['who', 'what', 'level'], at = 0;
    var veil = el('div', 'cmpConfirmVeil t2Veil'), card = el('div', 'cmpConfirmCard cmpGlass t2Card'), head = el('div', 't2CardHead'), body = el('div', 't2CardBody'), foot = el('div', 'capShareFoot');
    var title = tr('Partager mon patrimoine');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', title);
    var m = { close: function () { document.removeEventListener('keydown', onKey, true); veil.remove(); if (liveShare === m) liveShare = null; } };
    function onKey(e) { if (e.key === 'Escape' && !document.querySelector('.cmpConfirmVeil:not(.t2Veil)')) { e.stopPropagation(); m.close(); } }
    var back = el('button', 'cmpNavArrow', '‹'); back.type = 'button'; back.setAttribute('aria-label', tr('Retour'));
    back.addEventListener('click', function () { if (at > 0) { at--; paintStep(); } });
    head.appendChild(back); head.appendChild(el('p', 'cmpBlockTitle', title));
    if (s) head.appendChild(removeCorner(function () {
      TMT.ui.confirm(tr('Retirer ce partage ? La personne ne verra plus vos chiffres.'), { ok: tr('Retirer'), danger: true }).then(function (y) {
        if (y) call('DELETE', '/api/patrimoine/shares/' + s.id).then(function () { m.close(); return load(); }, function (e) { msg.textContent = e.message; });
      });
    }, tr('Retirer le partage')));
    head.appendChild(TMT.ui.closeBtn(m.close, tr('Fermer')));
    var msg = el('p', 'msg comptaMsg'), next = saveBtn('Suivant', false); next.classList.add('capShareNext');
    foot.appendChild(msg); foot.appendChild(next);
    card.appendChild(head); card.appendChild(body); card.appendChild(foot); veil.appendChild(card);
    veil.addEventListener('click', function (e) { if (e.target === veil) m.close(); });
    document.addEventListener('keydown', onKey, true);
    function ids() { return F.scope === 'sel' ? F.ids : SC[F.scope]; }
    function ok() { var k = steps[at]; return k === 'who' ? !!F.to : k === 'what' ? ids().length > 0 : true; }
    function refresh() { var g = ok(); next.disabled = !g; next.classList.toggle('cmpBtnInactif', !g); }
    function realLevels() { var o = {}; ids().forEach(function (i) { o[F.touched ? F.level : (F.levels[i] || F.level)] = 1; }); return Object.keys(o); } // niveaux réels des comptes retenus
    function consent() {
      var who = F.name || tr('Cette personne'), t;
      var am = [], pc = []; // d'après les niveaux RÉELS des comptes retenus (ceux enregistrés tant que l'étape « Voit » n'est pas touchée)
      P.accounts.forEach(function (x) { if (ids().indexOf(x.id) >= 0) ((F.touched ? F.level : (F.levels[x.id] || F.level)) === 'total' ? am : pc).push(x.name); });
      t = !pc.length ? who + ' ' + tr('verra vos montants.') : !am.length ? who + ' ' + tr('verra le cash et des pourcentages par compte, jamais un montant. Les pourcentages se calculent sur les seuls comptes partagés.')
        : who + ' ' + tr('verra les montants de') + ' ' + namesOf(am) + ' ' + tr('et seulement les pourcentages de') + ' ' + namesOf(pc) + '.';
      var a = kinds0;
      if (a.length) t += ' ' + tr('Les nouveaux comptes de type') + ' ' + namesOf(a.map(kindName)) + ' ' + tr('seront inclus automatiquement.');
      return t;
    }
    function paintStep() {
      var k = steps[at]; body.textContent = ''; msg.textContent = '';
      back.style.visibility = at === 0 ? 'hidden' : 'visible';
      next.textContent = at === steps.length - 1 ? tr('Enregistrer') : tr('Suivant');
      var fs = el('div', 'comptaFormFields');
      if (k === 'who') {
        fs.appendChild(el('p', 'cmpBlockTitle', tr('Avec qui ?')));
        var sel = el('select'); sel.setAttribute('aria-label', tr('Personne'));
        free().forEach(function (p) { var o = el('option', null, p.name); o.value = p.userId; if (p.userId === F.to) o.selected = true; sel.appendChild(o); });
        sel.addEventListener('change', function () { F.to = sel.value; var p = free().filter(function (x) { return x.userId === sel.value; })[0]; F.name = p ? p.name : ''; refresh(); });
        fs.appendChild(field('Personne', sel));
      } else if (k === 'what') {
        fs.appendChild(el('p', 'cmpBlockTitle', tr('Que partager ?')));
        var opts = [['all', 'Tout']]; if (SC.invest.length) opts.push(['invest', 'Seulement les placements']); if (SC.bank.length) opts.push(['bank', 'Seulement les banques']); opts.push(['sel', 'Choisir']);
        fs.appendChild(TMT.capitalePatrimoine.select('Partager', opts, function () { return F.scope; }, function (v) { F.scope = v; paintStep(); }));
        if (F.scope === 'sel') P.accounts.forEach(function (a) {
          fs.appendChild(toggleRow(a.name + ' · ' + kindName(a.kind), F.ids.indexOf(a.id) >= 0, function (v) { var n = F.ids.indexOf(a.id); if (v && n < 0) F.ids.push(a.id); if (!v && n >= 0) F.ids.splice(n, 1); refresh(); }));
        });
      } else {
        fs.appendChild(el('p', 'cmpBlockTitle', tr('Voit : montants / pourcentages')));
        fs.appendChild(seg('Voit : montants / pourcentages', [['total', 'Montants'], ['pct', 'Pourcentages']], function () { var r = realLevels(); return r.length > 1 ? '' : (r[0] || F.level); }, function (v) { F.level = v; F.touched = true; paintStep(); }));
        if (realLevels().length > 1) fs.appendChild(el('p', 'comptaDetailSub', tr('Mixte : montants sur certains comptes, pourcentages sur d’autres. Ils restent tels quels tant que vous ne choisissez pas ici.')));
        fs.appendChild(el('p', 'comptaDetailSub', consent()));
        fs.appendChild(el('p', 'comptaDetailSub', tr('En enregistrant, vous consentez à ce partage, daté d’aujourd’hui. Vous pouvez le changer ou le retirer quand vous voulez.')));
      }
      body.appendChild(fs); refresh();
    }
    next.addEventListener('click', function () {
      if (at < steps.length - 1) { at++; paintStep(); return; }
      next.disabled = true; msg.textContent = '';
      var lv = {}; ids().forEach(function (i) { lv[i] = F.touched ? F.level : (F.levels[i] || F.level); });
      call('PUT', '/api/patrimoine/shares', { toUserId: F.to, level: F.level, accountIds: ids(), levels: lv, autoKinds: kinds0, consent: true }).then(function () { m.close(); return load(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
    document.body.appendChild(veil); liveShare = m; paintStep();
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
