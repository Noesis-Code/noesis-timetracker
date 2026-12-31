/* Capitale, lot 4 « Patrimoine » (22 déc. 2026) : vue d'ensemble de la page « Comptes et actifs » (js/capital-patrimoine.js, qui l'appelle) : (filtres secteur et lieu retirés le 31 déc. 2026,
 * simplification ; un seul menu ⋯ en haut), anneau d'UNE teinte (composant du Revenu : TMT.capitaleRevenu.ring), total, une ligne par type de compte ou, sous filtre, une ligne par compte ou actif.
 * Champs ajoutés au formulaire d'un compte : lieu, secteur, et pour les placements physiques valeur à l'achat, date d'achat, valeur du jour (saisie à la main : la source des cours
 * du marché n'est pas décidée, aucune API externe) avec « Mis à jour … ».
 * Serveur : GET /api/patrimoine/summary (server/lib/patrimoine.js). Composants communs : .cmpGlass, .cmpBlockTitle, .cmpSepRow, .tasksFilter*, .tasksChoice, TMT.ui.addBtn, .comptaField.
 * Mise en page : css/capitale-patrimoine.css. Aucune couleur nouvelle, aucun texte légal, rien en console. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var SECTORS = [['consommation', 'Consommation'], ['energie', 'Énergie'], ['finance', 'Finance'], ['immobilier', 'Immobilier'], ['industrie', 'Industrie'], ['matieres', 'Matières premières'], ['minier', 'Minier'],
    ['sante', 'Santé'], ['services', 'Services publics'], ['technologie', 'Technologie'], ['telecom', 'Télécommunications']];
  var PLACES = [['physique', 'Physique'], ['celi', 'CELI'], ['reer', 'REER'], ['cri', 'CRI'], ['reee', 'REEE']];
  var PURCHASE = ['or', 'pieces', 'crypto', 'autre']; // actifs qui ont une valeur à l'achat (facultative) et une valeur du jour
  var MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var S = { sector: '', place: '', openKind: null, data: null, stale: true, loading: false, seq: 0, error: '' };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function money(c) { return (c / 100).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '\u00a0$'; }
  function signed(c) { return (c >= 0 ? '+' : '\u2212') + money(Math.abs(c)); }
  function shade(i) { var sh = TMT.capitaleRevenu && TMT.capitaleRevenu.shades; return sh ? sh[i % sh.length] : 1; }
  function nameOf(list, id) { for (var i = 0; i < list.length; i++) if (list[i][0] === id) return list[i][1]; return ''; }
  function isoLocal(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function updatedLabel(iso) {
    if (!iso) return '';
    var d = new Date(iso); if (isNaN(d.getTime())) return '';
    if (isoLocal(d) === isoLocal(new Date())) return tr('Mis à jour aujourd’hui');
    return tr('Mis à jour le') + ' ' + d.getDate() + ' ' + tr(MONTHS[d.getMonth()]);
  }

  function fetchSummary(repaint) {
    var n = ++S.seq; S.loading = true;
    var q = '?sector=' + encodeURIComponent(S.sector) + '&place=' + encodeURIComponent(S.place);
    fetch('/api/patrimoine/summary' + q, { credentials: 'same-origin' }).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Erreur.'); return d; }); }).then(function (d) {
      if (n !== S.seq) return; S.data = d; S.stale = false; S.loading = false; S.error = '';
      repaint();
    }, function (e) { if (n !== S.seq) return; S.loading = false; S.error = tr(e && e.message ? e.message : 'Connexion impossible. Réessayez.'); repaint(); });
  }

  // Un seul nom par type, le même sur toutes les pages (le serveur renvoie « Compte bancaire » et « Investissement »).
  var CAT = { bank: 'Banque', invest: 'Placement', autre: 'Autre' };
  function catLabel(c) { return CAT[c.kind] || c.label; }

  function accountRow(a, i, ctx, withKind) {
    var open = ctx.openId() === a.id, wrap = el('div', 'capPatItem');
    var b = el('button', 'capPatRow'); b.type = 'button'; b.setAttribute('aria-expanded', open ? 'true' : 'false');
    var dot = el('span', 'capRevDot'); dot.style.opacity = shade(i); b.appendChild(dot);
    var m = el('span', 'capPatMain'), place = a.place ? nameOf(PLACES, a.place) : '';
    m.appendChild(el('b', null, a.name + (place && S.place ? ' · ' + place : '')));
    var sub = [];
    if (withKind) sub.push(tr(catLabel(S.data.categories.filter(function (c) { return c.kind === a.kind; })[0])));
    if (a.qty) sub.push(String(a.qty).replace('.', ','));
    if (place && !S.place) sub.push(place);
    if (a.sector) sub.push(tr(nameOf(SECTORS, a.sector)));
    if (sub.length) m.appendChild(el('span', 'capLight', sub.join(' · ')));
    if (a.purchaseCents != null) m.appendChild(el('span', 'capLight', tr('achat') + ' ' + money(a.purchaseCents)));
    if (a.kind === 'or' || a.kind === 'pieces' || a.kind === 'crypto') { var up = updatedLabel(a.valueUpdatedAt); if (up) m.appendChild(el('span', 'capLight', up)); }
    b.appendChild(m);
    var v = el('span', 'capPatVal'); v.appendChild(el('b', null, money(a.valueCents)));
    if (a.purchaseCents != null) v.appendChild(el('span', 'capLight', signed(a.valueCents - a.purchaseCents)));
    b.appendChild(v);
    b.addEventListener('click', function () { ctx.setOpen(open ? null : a.id); ctx.repaint(); });
    wrap.appendChild(b);
    if (open) wrap.appendChild(ctx.accForm(a));
    return wrap;
  }

  function paint(box, ctx) {
    if (S.stale && !S.loading) fetchSummary(ctx.repaint);
    var d = S.data;
    if (!d) { box.appendChild(el('p', 'msg comptaMsg', S.error || tr('Chargement…'))); return; }
    if (S.error) box.appendChild(el('p', 'msg comptaMsg', S.error));
    var any = ctx.accounts.length > 0;
    if (any && ctx.menu) { var bar = el('div', 'capPatFilters'); bar.appendChild(ctx.menu); box.appendChild(bar); } // un seul menu ⋯ (importer, exporter)
    if (any) {
      var items = d.categories.map(function (c) { return { cents: c.valueCents }; });
      var card = el('section', 'capPatCard cmpGlass');
      card.appendChild(el('p', 'cmpBlockTitle capPatTitle', tr('Patrimoine')));
      var wrap = el('div', 'capRevRingWrap');
      if (TMT.capitaleRevenu && TMT.capitaleRevenu.ring) {
        var svg = TMT.capitaleRevenu.ring({ totalCents: d.totalCents, currency: 'CAD', activities: items.map(function (x) { return { totalCents: x.cents }; }) });
        svg.setAttribute('aria-label', tr('Patrimoine') + ' ' + money(d.totalCents)); wrap.appendChild(svg);
      }
      var mid = el('div', 'capRevRingMid'); mid.appendChild(el('b', 'capRevTotal', money(d.totalCents)));
      mid.appendChild(el('span', 'capLight', tr('Total'))); wrap.appendChild(mid); card.appendChild(wrap);
      var leg = el('div', 'capPatList');
      if (!d.accounts.length) leg.appendChild(el('p', 'comptaEmpty', tr('Aucun compte ni actif pour l’instant.')));
      else d.categories.forEach(function (c, i) {
        var open = S.openKind === c.kind || d.accounts.some(function (a) { return a.kind === c.kind && ctx.openId() === a.id; });
        var b = el('button', 'capPatRow capPatCat'); b.type = 'button'; b.setAttribute('aria-expanded', open ? 'true' : 'false');
        var dot = el('span', 'capRevDot'); dot.style.opacity = shade(i); b.appendChild(dot);
        b.appendChild(el('b', 'capPatMain', tr(catLabel(c)))); b.appendChild(el('b', 'capPatVal', money(c.valueCents))); b.appendChild(el('span', 'capRevChev' + (open ? ' capPatChevOpen' : ''), '›'));
        b.addEventListener('click', function () { S.openKind = open ? null : c.kind; if (open) ctx.setOpen(null); ctx.repaint(); });
        leg.appendChild(b);
        if (open) { var inner = el('div', 'capPatInner'); d.accounts.filter(function (a) { return a.kind === c.kind; }).forEach(function (a) { inner.appendChild(accountRow(a, i, ctx, false)); }); leg.appendChild(inner); }
      });
      card.appendChild(leg); box.appendChild(card);
    }
  }

  // ---- Champs du formulaire d'un compte (lieu, secteur, achat, date d'achat) ----
  function select(label, options, get, set) {
    var s = el('select'); s.setAttribute('aria-label', tr(label));
    options.forEach(function (o) { var x = el('option', null, tr(o[1])); x.value = o[0]; if (get() === o[0]) x.selected = true; s.appendChild(x); });
    s.addEventListener('change', function () { set(s.value); });
    var w = el('label', 'comptaField'); w.appendChild(el('span', 'comptaFieldLabel', tr(label))); w.appendChild(s); return w;
  }
  function initF(acc) {
    return { sector: acc && acc.sector ? acc.sector : '', place: acc && acc.place ? acc.place : '', placeSet: !!acc, purchase: acc && acc.purchaseCents != null ? (acc.purchaseCents / 100).toFixed(2).replace('.', ',') : '', purchasedAt: acc && acc.purchasedAt ? acc.purchasedAt : '' };
  }
  function toCents(str) { var s = String(str || '').replace(/\s/g, '').replace(',', '.'); if (!/^\d+(\.\d{0,2})?$/.test(s)) return null; return Math.round(parseFloat(s) * 100); }
  function placeOf(F) { return F.placeSet ? F.place : (['or', 'pieces', 'cash', 'autre'].indexOf(F.kind) >= 0 ? 'physique' : ''); } // même défaut que le serveur tant que le lieu n'est pas choisi
  function fields(F, parent, onChange) {
    if (PURCHASE.indexOf(F.kind) >= 0) {
      var p = el('input'); p.type = 'text'; p.inputMode = 'decimal'; p.maxLength = 14; p.autocomplete = 'off'; p.placeholder = '0,00'; p.value = F.purchase;
      p.addEventListener('input', function () { F.purchase = p.value; onChange(); });
      var w = el('label', 'comptaField'); w.appendChild(el('span', 'comptaFieldLabel', tr('Valeur à l’achat ($), facultatif'))); w.appendChild(p); parent.appendChild(w);
      var d = el('input'); d.type = 'date'; d.value = F.purchasedAt; d.max = isoLocal(new Date());
      d.addEventListener('change', function () { F.purchasedAt = d.value; onChange(); });
      var w2 = el('label', 'comptaField'); w2.appendChild(el('span', 'comptaFieldLabel', tr('Date d’achat'))); w2.appendChild(d); parent.appendChild(w2);
    }
  }
  function valid(F) { return PURCHASE.indexOf(F.kind) < 0 || F.purchase === '' || toCents(F.purchase) != null; }
  function body(F, acc, b) {
    b.sector = F.sector || null;
    b.place = placeOf(F) || null;
    if (PURCHASE.indexOf(F.kind) >= 0) { b.purchaseCents = F.purchase === '' ? null : toCents(F.purchase); b.purchasedAt = F.purchasedAt || null; }
    else { b.purchaseCents = null; b.purchasedAt = null; }
    return b;
  }

  TMT.capitalePatrimoine = { paint: paint, invalidate: function () { S.stale = true; }, initF: initF, select: select, fields: fields, valid: valid, body: body, physical: function (k) { return PURCHASE.indexOf(k) >= 0; } };
  })();
