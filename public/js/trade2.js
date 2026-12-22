/* Module « Trade » (Trade 2, lot 4 : interface 1, 22 déc. 2026). Page plein écran #trade2Page (css/trade2.css), ouverte par la ligne « Trade » du tiroir (barre-volets.js)
 * quand le module trade2 est actif (TMT.modules.isOn('trade2'), Réglages > Modules). Fermeture = croix ✕ (R13). Maquette : docs/trade/module-complet-maquette.html (A1 à A4, B1 à B4).
 * Écrans : mise en route (connexion Questrade par jeton), Portefeuille, Répartition + Positions, « Mes investissements », détail des achats (saisie manuelle), Paramètres de Trade
 * (Courtier, Comptes, Autres investissements, Synchronisation, Mes données), Synchronisation (journal). Serveur : /api/trade2/* (docs/trade/trade2-socle.md), montants en cents, CAD.
 * Données financières : appels fetch directs, aucune copie hors ligne, rien en console (Loi 25). Composants communs : TMT.ui.closeBtn/confirm/addBtn/editBtn/removeBtn/chev/dockEnregistrer,
 * .cmpSubTabs, .cmpSeg, .cmpBtn, .cmpGlass, .cmpBlockTitle, .cmpSepRow. Le camembert est redessiné ici (donut app.js : cx=cy=50, rayons 46 et 27, classes .pie* de styles.css). */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var page = document.getElementById('trade2Page');
  if (!page) return;
  var head = document.getElementById('trade2Header'), body = document.getElementById('trade2Body');
  var NB = '\u00a0', MINUS = '\u2212';
  var ACCOUNTS = [['CELI', 'CELI'], ['REER', 'REER'], ['CELIAPP', 'CELIAPP'], ['AUTRE', 'Autre']];
  var MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var TOKEN_RE = /^[A-Za-z0-9._~+\/=-]{16,512}$/;
  var S = { loaded: false, error: '', tab: 'portefeuille', by: 'sector', pf: null, positions: [], alloc: {}, broker: { connected: false }, skip: false, syncing: false, msg: '', msgErr: false, log: null };
  var live = []; // fenêtres ouvertes : { render } ; redessinées après chaque rechargement des données
  var fab = null, msgTimer = 0;

  // ---------- petits outils ----------
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function group(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NB); }
  function money(c) { if (c == null) return '—'; var a = Math.round(Math.abs(c) / 100); return (c < 0 && a ? MINUS : '') + group(a) + NB + '$'; }
  function money2(c) { if (c == null) return '—'; var v = (Math.abs(c) / 100).toFixed(2).split('.'); return (c < 0 ? MINUS : '') + group(v[0]) + ',' + v[1] + NB + '$'; }
  function signed(c) { return (c > 0 ? '+' : c < 0 ? MINUS : '') + (c ? NB : '') + money(Math.abs(c)); }
  function pct(p) { if (p == null) return '—'; var a = Math.abs(p).toFixed(1).replace('.', ','); return (p > 0 ? '+' + NB : p < 0 ? MINUS + NB : '') + a + NB + '%'; }
  function share(p) { return String(Math.round(p * 10) / 10).replace('.', ',') + NB + '%'; }
  function qty(n) { var s = String(Math.round(n * 1e6) / 1e6).replace('.', ','); return s + NB + (n > 1 ? 'parts' : 'part'); }
  function tone(n) { return n > 0 ? ' t2Pos' : n < 0 ? ' t2Neg' : ''; }
  function accountLabel(k) { for (var i = 0; i < ACCOUNTS.length; i++) if (ACCOUNTS[i][0] === k) return ACCOUNTS[i][1]; return k; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function timeLabel(iso) { var d = new Date(iso); return isNaN(d) ? '' : pad(d.getHours()) + NB + 'h' + NB + pad(d.getMinutes()); }
  function dayKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dateLong(iso) { var p = String(iso).slice(0, 10).split('-'); return +p[2] + (p[2] === '01' ? 'er' : '') + NB + MONTHS[+p[1] - 1] + NB + p[0]; }
  function whenLabel(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    var t = new Date(), y = new Date(); y.setDate(t.getDate() - 1);
    var day = dayKey(d) === dayKey(t) ? 'Aujourd’hui' : dayKey(d) === dayKey(y) ? 'Hier' : d.getDate() + NB + MONTHS[d.getMonth()];
    return day + NB + timeLabel(iso);
  }
  function todayIso() { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal' }).format(new Date()); } catch (e) { return dayKey(new Date()); } }
  function parseNum(s) { var n = Number(String(s || '').replace(/[\s\u00a0]/g, '').replace(',', '.')); return isFinite(n) ? n : NaN; }
  function toCents(s) { var n = parseNum(s); return n > 0 ? Math.round(n * 100) : NaN; }
  function plain(n) { return String(Math.round(n * 100) / 100).replace('.', ','); }

  function call(method, url, data) {
    return fetch(url, { method: method, credentials: 'same-origin', cache: 'no-store', headers: data ? { 'Content-Type': 'application/json' } : undefined, body: data ? JSON.stringify(data) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) {
            var e = new Error(d && d.code === 'module_off' ? 'Trade n’est pas activé pour ce compte.' : (d && d.error) || 'Une erreur est survenue. Réessayez.');
            e.status = r.status; e.data = d || {}; throw e;
          }
          return d;
        });
      }, function () {
        var e = new Error(navigator.onLine === false ? 'Hors ligne : connectez-vous à internet pour continuer.' : 'Connexion impossible. Réessayez.'); e.network = true; throw e;
      });
  }

  // ---------- fenêtres (pop-up centré à ✕, verre commun) ----------
  function popup(title, extraCls) {
    var veil = el('div', 'cmpConfirmVeil t2Veil'), card = el('div', 'cmpConfirmCard cmpGlass t2Card' + (extraCls ? ' ' + extraCls : ''));
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', title);
    var h = el('div', 't2CardHead'), t = el('p', 'cmpBlockTitle', title);
    var m = { veil: veil, card: card, head: h, title: t, body: el('div', 't2CardBody'), render: null };
    var x = TMT.ui.closeBtn(function () { m.close(); }, 'Fermer');
    h.appendChild(t); h.appendChild(x); card.appendChild(h); card.appendChild(m.body); veil.appendChild(card);
    m.close = function () { var i = live.indexOf(m); if (i >= 0) live.splice(i, 1); veil.remove(); };
    veil.addEventListener('click', function (e) { if (e.target === veil) m.close(); });
    veil.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); m.close(); } });
    document.body.appendChild(veil); live.push(m);
    return m;
  }
  function field(label, input) { var w = el('label', 't2Field'); w.appendChild(el('span', 't2FieldLabel', label)); w.appendChild(input); return w; }
  function input(value, ph, mode, max) { var i = el('input'); i.type = 'text'; i.value = value == null ? '' : value; i.placeholder = ph || ''; if (mode) i.inputMode = mode; i.maxLength = max || 80; i.autocomplete = 'off'; i.setAttribute('autocapitalize', 'off'); return i; }
  function seg(label, options, get, set) {
    var s = el('div', 'cmpSeg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label);
    function paint() { Array.prototype.forEach.call(s.children, function (b, i) { b.setAttribute('aria-pressed', get() === options[i][0] ? 'true' : 'false'); }); }
    options.forEach(function (o) { s.appendChild(btn('', o[1], function () { set(o[0]); paint(); })); });
    paint(); return s;
  }
  // Fenêtre de saisie : champs + bouton Enregistrer décollé qui remplace la barre des volets (R50). check() rend le texte de ce qui manque ou ''.
  function formWindow(title, build, label, check, save) {
    var m = popup(title, 't2Form'), fields = el('div', 't2Fields'), msg = el('p', 't2Msg err'); msg.setAttribute('role', 'alert');
    var ok = btn('cmpBtn', label);
    m.body.appendChild(fields); m.body.appendChild(msg); m.body.appendChild(ok);
    function refresh() { var w = check(); ok.textContent = w || label; ok.disabled = !!w; ok.classList.toggle('cmpBtnInactif', !!w); }
    build(fields, refresh);
    TMT.ui.dockEnregistrer(ok, m.veil);
    ok.addEventListener('click', function () {
      ok.disabled = true; msg.textContent = '';
      save().then(function () { m.close(); return refresh2(); }, function (e) { msg.textContent = e.message; refresh(); });
    });
    refresh();
    return m;
  }

  // ---------- chargement ----------
  function load() {
    return Promise.all([
      call('GET', '/api/trade2/portfolio'), call('GET', '/api/trade2/positions'), call('GET', '/api/trade2/broker/status'),
      call('GET', '/api/trade2/allocation?by=sector'), call('GET', '/api/trade2/allocation?by=account')
    ]).then(function (r) {
      S.pf = r[0]; S.positions = r[1].positions || []; S.broker = r[2] || { connected: false }; S.alloc = { sector: r[3], account: r[4] }; S.loaded = true; S.error = '';
    }, function (e) { S.error = e.message; S.loaded = true; });
  }
  function refresh2() { return load().then(function () { render(); live.slice().forEach(function (m) { if (m.render) m.render(); }); }); }
  function flash(text, err) {
    S.msg = text; S.msgErr = !!err; clearTimeout(msgTimer); render();
    msgTimer = setTimeout(function () { S.msg = ''; render(); }, 6000);
  }

  // ---------- synchronisation ----------
  function sync() {
    if (S.syncing) return Promise.resolve();
    S.syncing = true; paintFab(); live.slice().forEach(function (m) { if (m.render) m.render(); });
    return call('POST', '/api/trade2/sync').then(function () { S.syncing = false; return refresh2().then(function () { flash('Synchronisation terminée.'); }); }, function (e) {
      S.syncing = false;
      return refresh2().then(function () {
        flash(e.message, true);
        if (e.data && e.data.renewToken) openBroker();
      });
    });
  }
  function paintFab() {
    if (!fab) return;
    fab.hidden = !(S.loaded && !S.error && S.broker && S.broker.connected && !onboarding());
    fab.classList.toggle('busy', S.syncing); fab.disabled = S.syncing; fab.setAttribute('aria-busy', S.syncing ? 'true' : 'false');
  }

  // ---------- mise en route ----------
  function onboarding() { return !S.skip && !S.broker.connected && !S.positions.length && !(S.pf && S.pf.others && S.pf.others.items.length); }
  function renderWelcome() {
    var w = el('div', 't2Welcome');
    w.appendChild(el('h2', null, 'Bienvenue dans Trade'));
    w.appendChild(el('p', null, 'Connectez Questrade pour voir tous vos placements au même endroit. Le jeton est chiffré et ne peut que lire vos comptes : Trade ne passe aucun ordre.'));
    var tok = input('', 'Collez votre jeton', null, 512); tok.type = 'password'; tok.setAttribute('aria-label', 'Jeton Questrade');
    w.appendChild(field('Jeton Questrade', tok));
    var go = btn('cmpBtn cmpBtnInactif', 'Connecter'); go.disabled = true;
    var msg = el('p', 't2Msg err'); msg.setAttribute('role', 'alert');
    tok.addEventListener('input', function () { var v = TOKEN_RE.test(tok.value.trim()); go.disabled = !v; go.classList.toggle('cmpBtnInactif', !v); });
    go.addEventListener('click', function () { connect(tok.value.trim(), go, msg); });
    w.appendChild(go); w.appendChild(msg);
    w.appendChild(TMT.ui.addBtn('Saisir mes positions à la main', function () { S.skip = true; render(); openPositionForm(); }));
    body.appendChild(w);
  }
  // Jeton enregistré, puis première synchronisation ; un échec de synchro garde le jeton (le message dit pourquoi).
  function connect(token, go, msg) {
    go.disabled = true; msg.textContent = '';
    return call('POST', '/api/trade2/broker/token', { token: token }).then(function () {
      S.syncing = true; return call('POST', '/api/trade2/sync').then(function () { return null; }, function (e) { return e; });
    }, function (e) { go.disabled = false; msg.textContent = e.message; throw e; }).then(function (syncErr) {
      S.syncing = false; return refresh2().then(function () { if (syncErr) flash(syncErr.message, true); else flash('Questrade est connecté.'); });
    }, function () { /* message déjà affiché */ });
  }

  // ---------- écran principal ----------
  function render() {
    body.textContent = ''; paintFab();
    if (!S.loaded) { body.appendChild(el('p', 't2Loading', 'Chargement…')); return; }
    if (S.error) {
      var box = el('div', 't2Welcome'); box.appendChild(el('p', 't2Msg err', S.error));
      box.appendChild(btn('cmpBtn', 'Réessayer', function () { S.loaded = false; render(); refresh2(); })); body.appendChild(box); return;
    }
    if (onboarding()) { renderWelcome(); return; }
    var tabs = el('div', 'cmpSubTabs'); tabs.setAttribute('role', 'tablist');
    [['portefeuille', 'Portefeuille'], ['repartition', 'Répartition']].forEach(function (t) {
      var b = btn('', t[1], function () { S.tab = t[0]; render(); }); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.tab === t[0] ? 'true' : 'false'); tabs.appendChild(b);
    });
    body.appendChild(tabs);
    if (S.msg) { var m = el('p', 't2Msg' + (S.msgErr ? ' err' : ''), S.msg); m.setAttribute('role', S.msgErr ? 'alert' : 'status'); body.appendChild(m); }
    if (S.tab === 'portefeuille') renderPortfolio(); else renderAllocation();
  }
  function row(main, sub, end, endSub, endTone, action, noChev) {
    var r = el(action ? 'button' : 'div', 't2Row cmpSepRow'); if (action) { r.type = 'button'; r.addEventListener('click', action); }
    var m = el('span', 't2Main'); m.appendChild(el('b', null, main)); if (sub != null && sub !== '') m.appendChild(el('span', null, sub)); r.appendChild(m);
    if (end != null) { var e = el('span', 't2End'); e.appendChild(el('b', null, end)); if (endSub != null) e.appendChild(el('span', endTone || '', endSub)); r.appendChild(e); }
    if (action && !noChev) r.appendChild(TMT.ui.chev(false));
    return r;
  }
  function renderPortfolio() {
    var pf = S.pf, b = pf.broker;
    var total = el('div', 't2Total cmpGlass'); total.appendChild(el('small', null, 'Total des investissements')); total.appendChild(el('b', null, money(pf.totalCents)));
    if (b.positionsCount) total.appendChild(el('small', tone(b.gainCents).trim(), signed(b.gainCents) + ' · ' + pct(b.returnPct) + ' (courtier)'));
    body.appendChild(total);
    var l1 = el('div', 't2List cmpGlass');
    l1.appendChild(row(S.broker.connected ? 'Courtier Questrade' : 'Positions', S.broker.connected ? (S.broker.lastSyncAt ? 'Synchronisé ' + timeLabel(S.broker.lastSyncAt) : 'Pas encore synchronisé') : 'Saisies à la main', money(b.valueCents), null, null, S.broker.connected ? openBroker : null));
    l1.appendChild(row('Autres investissements', 'Saisies à la main', money(pf.others.valueCents), null, null, openOthers));
    body.appendChild(l1);
    if (b.accounts.length) {
      var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', 'Comptes'));
      var l2 = el('div', 't2List cmpGlass');
      b.accounts.forEach(function (a) { l2.appendChild(row(accountLabel(a.accountType), share(a.sharePct) + ' du courtier', money(a.valueCents), pct(a.returnPct), tone(a.returnPct))); });
      g.appendChild(l2); body.appendChild(g);
    } else if (!S.positions.length) {
      body.appendChild(el('p', 't2Empty', 'Aucune position pour l’instant.'));
      body.appendChild(TMT.ui.addBtn('Ajouter une position', function () { openPositionForm(); }));
    }
  }

  // ---------- répartition + positions ----------
  function positionRow(p, action) { return row(p.symbol, accountLabel(p.accountType), money(p.valueCents), pct(p.performancePct), tone(p.performancePct), action); }
  function renderAllocation() {
    var top = S.positions.slice().sort(function (a, b) { return b.valueCents - a.valueCents; }).slice(0, 3);
    var g = el('div', 't2Group'), h = el('div', 't2Head'); h.appendChild(el('p', 'cmpBlockTitle', 'Aperçu des positions'));
    if (S.positions.length) { var all = btn('t2Link', 'Voir tout ›', function () { openAll(); }); all.setAttribute('aria-label', 'Voir toutes les positions'); h.appendChild(all); }
    g.appendChild(h);
    if (!top.length) { g.appendChild(el('p', 't2Empty', 'Aucune position pour l’instant.')); g.appendChild(TMT.ui.addBtn('Ajouter une position', function () { openPositionForm(); })); body.appendChild(g); return; }
    var l = el('div', 't2List cmpGlass'); top.forEach(function (p) { l.appendChild(positionRow(p, function () { openPosition(p.id); })); }); g.appendChild(l); body.appendChild(g);
    body.appendChild(seg('Regroupement', [['sector', 'Par secteur'], ['account', 'Par compte']], function () { return S.by; }, function (v) { S.by = v; render(); }));
    body.appendChild(pie(S.alloc[S.by]));
  }
  function slicePath(a0, a1) {
    var cx = 50, cy = 50, ro = 46, ri = 27, big = a1 - a0 > Math.PI ? 1 : 0;
    function pt(r, a) { return (cx + r * Math.cos(a)).toFixed(3) + ' ' + (cy + r * Math.sin(a)).toFixed(3); }
    return 'M ' + pt(ro, a0) + ' A ' + ro + ' ' + ro + ' 0 ' + big + ' 1 ' + pt(ro, a1) + ' L ' + pt(ri, a1) + ' A ' + ri + ' ' + ri + ' 0 ' + big + ' 0 ' + pt(ri, a0) + ' Z';
  }
  // Camembert : teintes de la règle des pôles (TMT.poleColor, nuances du violet) pour les 5 plus grosses parts, le reste regroupé en « Autres » (gris sable).
  function pie(a) {
    var wrap = el('div', 'pieWrap'), groups = (a && a.groups) || [], total = (a && a.totalCents) || 0;
    if (!groups.length || !total) { wrap.appendChild(el('p', 't2Empty', 'Rien à répartir pour l’instant.')); return wrap; }
    var items = groups.slice(0, 5).map(function (g) { return { label: g.label, value: g.valueCents, pct: g.pct }; });
    if (groups.length > 5) { var rest = groups.slice(5); items.push({ label: 'Reste', value: rest.reduce(function (t, g) { return t + g.valueCents; }, 0), pct: rest.reduce(function (t, g) { return t + g.pct; }, 0), rest: true }); }
    var base = (getComputedStyle(document.documentElement).getPropertyValue('--purple') || '').trim(), rgb = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(base); // --purple est un jeton enregistré : le navigateur le rend en rgb(), TMT.poleColor attend un hexadécimal
    if (rgb) base = '#' + [1, 2, 3].map(function (i) { return ('0' + (+rgb[i]).toString(16)).slice(-2); }).join('');
    if (!/^#[0-9a-f]{6}$/i.test(base)) base = '#9C8CC8';
    items.forEach(function (it, i) { it.color = it.rest ? 'var(--grey-violet)' : (typeof TMT.poleColor === 'function' ? TMT.poleColor(base, i) : base); });
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'pieSvg'); svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Répartition des investissements : ' + items.map(function (it) { return it.label + ' ' + share(it.pct); }).join(', ') + ' — total ' + money(total));
    var ang = -Math.PI / 2;
    items.forEach(function (it) {
      var sweep = it.value / total * Math.PI * 2, gap = items.length > 1 ? 0.035 : 0, p = document.createElementNS(ns, 'path');
      var s0 = ang + Math.min(gap / 2, sweep / 2), s1 = Math.max(s0, ang + sweep - Math.min(gap / 2, sweep / 2));
      if (items.length === 1) { s1 = s0 + Math.PI * 2 - 0.0001; }
      p.setAttribute('d', slicePath(s0, s1)); p.setAttribute('fill', it.color); p.setAttribute('class', 'pieSlice');
      var tt = document.createElementNS(ns, 'title'); tt.textContent = it.label + ' — ' + money(it.value) + ' (' + share(it.pct) + ')'; p.appendChild(tt); svg.appendChild(p); ang += sweep;
    });
    var area = el('div', 'pieChartArea'); area.appendChild(svg);
    var c = el('div', 'pieCenter'); c.appendChild(el('span', 'pieCenterValue', money(total))); c.appendChild(el('span', 'pieCenterLabel', 'Investi')); area.appendChild(c); wrap.appendChild(area);
    var lg = el('div', 'pieLegend');
    items.forEach(function (it) {
      var r = el('div', 'pieLegendRow'), d = el('span', 'pieLegendDot'); d.style.background = it.color;
      r.appendChild(d); r.appendChild(el('span', 'pieLegendLabel', it.label)); r.appendChild(el('span', 'pieLegendValue', share(it.pct))); lg.appendChild(r);
    });
    wrap.appendChild(lg); return wrap;
  }

  // ---------- « Mes investissements » : toutes les positions, rangées par secteur ou par compte ----------
  function openAll() {
    var m = popup('Mes investissements'), by = S.by;
    m.render = function () {
      m.body.textContent = '';
      m.body.appendChild(seg('Regroupement', [['sector', 'Par secteur'], ['account', 'Par compte']], function () { return by; }, function (v) { by = v; m.render(); }));
      var al = (S.alloc[by] || {}).groups || [], pctOf = {}; al.forEach(function (g) { pctOf[g.key] = g.pct; });
      var groups = {}, order = [];
      S.positions.forEach(function (p) { var k = by === 'account' ? p.accountType : 's:' + (p.sector || 'Autre'); if (!groups[k]) { groups[k] = { key: k, label: by === 'account' ? accountLabel(p.accountType) : (p.sector || 'Autre'), items: [], value: 0 }; order.push(k); } groups[k].items.push(p); groups[k].value += p.valueCents; });
      order.sort(function (a, b) { return groups[b].value - groups[a].value; });
      if (!order.length) m.body.appendChild(el('p', 't2Empty', 'Aucune position pour l’instant.'));
      order.forEach(function (k) {
        var g = groups[k], box = el('div', 't2Group');
        box.appendChild(el('p', 'cmpBlockTitle', g.label + (pctOf[k] != null ? ' · ' + share(pctOf[k]) : '')));
        var l = el('div', 't2List cmpGlass');
        g.items.sort(function (a, b) { return b.valueCents - a.valueCents; }).forEach(function (p) {
          l.appendChild(row(p.symbol, (by === 'account' ? (p.sector || 'Autre') : accountLabel(p.accountType)) + ' · ' + qty(p.quantity), money(p.valueCents), pct(p.performancePct), tone(p.performancePct), function () { openPosition(p.id); }));
        });
        box.appendChild(l); m.body.appendChild(box);
      });
      m.body.appendChild(el('p', 't2Note', 'Toucher une ligne ouvre le détail des achats.'));
      m.body.appendChild(TMT.ui.addBtn('Ajouter une position', function () { openPositionForm(); }));
    };
    m.render();
  }

  // ---------- détail d'une position : quand j'ai investi ----------
  function openPosition(id) {
    var m = popup('…'), d = null;
    m.render = function () {
      call('GET', '/api/trade2/positions/' + id).then(function (p) { d = p; paint(); }, function (e) { if (e.status === 404) { m.close(); return; } m.body.textContent = ''; m.body.appendChild(el('p', 't2Msg err', e.message)); });
    };
    function paint() {
      var manual = d.source === 'manuel';
      m.title.textContent = d.symbol; m.card.setAttribute('aria-label', d.symbol);
      var old = m.head.querySelector('.cmpEdit'); if (old) old.remove();
      if (manual) { var ed = TMT.ui.editBtn(function () { openPositionForm(d); }, 'Modifier la position'); m.head.insertBefore(ed, m.head.lastChild); }
      m.body.textContent = '';
      var box = el('div', 't2Total cmpGlass'); box.appendChild(el('small', null, 'Valeur actuelle · ' + qty(d.quantity))); box.appendChild(el('b', null, money(d.valueCents)));
      box.appendChild(el('small', tone(d.gainCents).trim(), signed(d.gainCents) + ' · ' + pct(d.performancePct)));
      box.appendChild(el('small', null, d.name + ' · ' + accountLabel(d.accountType) + (d.sector ? ' · ' + d.sector : '')));
      m.body.appendChild(box);
      var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', 'Mes achats'));
      var l = el('div', 't2List cmpGlass');
      d.purchases.forEach(function (u) {
        var r = row(dateLong(u.date), qty(u.quantity) + ' à ' + money2(u.priceCents), money(u.costCents), pct(u.performancePct), tone(u.performancePct), manual && u.source === 'manuel' ? function () { openPurchaseForm(d, u); } : null, true);
        if (manual && u.source === 'manuel') {
          var w = el('div', 't2PurchaseRow cmpSepRow'); r.classList.remove('cmpSepRow'); w.appendChild(r);
          w.appendChild(TMT.ui.removeBtn(function () { removePurchase(u); }, 'Supprimer l’achat du ' + dateLong(u.date))); l.appendChild(w);
        } else l.appendChild(r);
      });
      l.appendChild(row('Prix moyen', null, d.avgPriceCents == null ? '—' : money2(d.avgPriceCents)));
      var last = row('Dernier prix', null, d.priceCents == null ? '—' : money2(d.priceCents), null, null, manual ? function () { openPriceForm(d); } : null);
      l.appendChild(last);
      g.appendChild(l); m.body.appendChild(g);
      if (manual) m.body.appendChild(TMT.ui.addBtn('Ajouter un achat', function () { openPurchaseForm(d, null); }));
      else m.body.appendChild(el('p', 't2Note', 'Données du courtier, en lecture seule.'));
    }
    function removePurchase(u) {
      TMT.ui.confirm('Supprimer l’achat du ' + dateLong(u.date) + ' ?', { ok: 'Supprimer', danger: true }).then(function (yes) {
        if (!yes) return;
        call('DELETE', '/api/trade2/purchases/' + u.id).then(function () { return refresh2(); }, function (e) { flash(e.message, true); });
      });
    }
    m.render();
  }

  // ---------- saisie manuelle ----------
  function openPositionForm(pos) {
    var edit = !!pos, F = { symbol: edit ? pos.symbol : '', name: edit && pos.name !== pos.symbol ? pos.name : '', sector: edit && pos.sector !== 'Autre' ? pos.sector : '', account: edit ? pos.accountType : 'CELI', date: todayIso(), qty: '', price: '' };
    var holder = {};
    holder.m = formWindow(edit ? 'Modifier la position' : 'Nouvelle position', function (box, refresh) {
      function bind(key, i) { i.addEventListener('input', function () { F[key] = i.value; refresh(); }); return i; }
      var sy = bind('symbol', input(F.symbol, 'XEQT', null, 20)); sy.setAttribute('autocapitalize', 'characters');
      box.appendChild(field('Symbole', sy));
      box.appendChild(field('Nom (facultatif)', bind('name', input(F.name, 'iShares Tout-en-un actions', null, 80))));
      box.appendChild(field('Secteur (facultatif)', bind('sector', input(F.sector, 'Autre', null, 40))));
      var cw = el('div', 't2Field'); cw.appendChild(el('span', 't2FieldLabel', 'Compte')); cw.appendChild(seg('Compte', ACCOUNTS, function () { return F.account; }, function (v) { F.account = v; refresh(); })); box.appendChild(cw);
      if (!edit) {
        var di = el('input'); di.type = 'date'; di.value = F.date; di.max = todayIso(); di.setAttribute('aria-label', 'Date du premier achat'); di.addEventListener('input', function () { F.date = di.value; refresh(); });
        box.appendChild(field('Date du premier achat', di));
        box.appendChild(field('Quantité', bind('qty', input('', '0', 'decimal', 20))));
        box.appendChild(field('Prix à l’achat ($)', bind('price', input('', '0,00', 'decimal', 20))));
      }
      if (edit) {
        var dr = el('div', 't2Danger'); dr.appendChild(el('span', null, 'Supprimer cette position'));
        dr.appendChild(TMT.ui.removeBtn(function () {
          TMT.ui.confirm('Supprimer ' + pos.symbol + ' et ses achats ?', { ok: 'Supprimer', danger: true }).then(function (yes) {
            if (!yes) return;
            call('DELETE', '/api/trade2/positions/' + pos.id).then(function () { holder.m.close(); return refresh2(); }, function (e) { flash(e.message, true); }); // la fenêtre du détail se ferme d'elle-même (404)
          });
        }, 'Supprimer la position'));
        box.appendChild(dr);
      }
    }, 'Enregistrer', function () {
      if (!F.symbol.trim()) return 'Il manque le symbole';
      if (!edit) { if (!(parseNum(F.qty) > 0)) return 'Il manque la quantité'; if (!(toCents(F.price) > 0)) return 'Il manque le prix'; if (!F.date) return 'Il manque la date'; }
      return '';
    }, function () {
      var data = { symbol: F.symbol.trim(), name: F.name.trim() || undefined, sector: F.sector.trim() || undefined, accountType: F.account };
      if (edit) return call('PUT', '/api/trade2/positions/' + pos.id, data).then(function () { return null; });
      return call('POST', '/api/trade2/positions', data).then(function (made) {
        return call('POST', '/api/trade2/positions/' + made.id + '/purchases', { date: F.date, quantity: parseNum(F.qty), priceCents: toCents(F.price) }).catch(function (e) {
          return call('DELETE', '/api/trade2/positions/' + made.id).catch(function () {}).then(function () { throw e; });
        });
      });
    });
    return holder.m;
  }
  function openPurchaseForm(pos, u) {
    var F = { date: u ? u.date : todayIso(), qty: u ? plain(u.quantity) : '', price: u ? plain(u.priceCents / 100) : '' };
    return formWindow(u ? 'Modifier l’achat' : 'Nouvel achat', function (box, refresh) {
      var di = el('input'); di.type = 'date'; di.value = F.date; di.max = todayIso(); di.setAttribute('aria-label', 'Date'); di.addEventListener('input', function () { F.date = di.value; refresh(); });
      box.appendChild(field('Date', di));
      var q = input(F.qty, '0', 'decimal', 20); q.addEventListener('input', function () { F.qty = q.value; refresh(); }); box.appendChild(field('Quantité', q));
      var p = input(F.price, '0,00', 'decimal', 20); p.addEventListener('input', function () { F.price = p.value; refresh(); }); box.appendChild(field('Prix à l’achat ($)', p));
    }, 'Enregistrer', function () {
      if (!F.date) return 'Il manque la date'; if (!(parseNum(F.qty) > 0)) return 'Il manque la quantité'; if (!(toCents(F.price) > 0)) return 'Il manque le prix'; return '';
    }, function () {
      var data = { date: F.date, quantity: parseNum(F.qty), priceCents: toCents(F.price) };
      return u ? call('PUT', '/api/trade2/purchases/' + u.id, data) : call('POST', '/api/trade2/positions/' + pos.id + '/purchases', data);
    });
  }
  function openPriceForm(pos) {
    var F = { date: todayIso(), price: pos.priceCents ? plain(pos.priceCents / 100) : '' };
    return formWindow('Dernier prix de ' + pos.symbol, function (box, refresh) {
      var di = el('input'); di.type = 'date'; di.value = F.date; di.max = todayIso(); di.setAttribute('aria-label', 'Date'); di.addEventListener('input', function () { F.date = di.value; refresh(); });
      box.appendChild(field('Date', di));
      var p = input(F.price, '0,00', 'decimal', 20); p.addEventListener('input', function () { F.price = p.value; refresh(); }); box.appendChild(field('Prix ($)', p));
      box.appendChild(el('p', 't2Note', 'Le prix sert à valoriser cette position. Il est saisi à la main.'));
    }, 'Enregistrer', function () { return !F.date ? 'Il manque la date' : !(toCents(F.price) > 0) ? 'Il manque le prix' : ''; }, function () {
      return call('PUT', '/api/trade2/prices', { symbol: pos.symbol, date: F.date, priceCents: toCents(F.price) });
    });
  }

  // ---------- Paramètres de Trade ----------
  function openSettings() {
    var m = popup('Paramètres de Trade');
    m.render = function () {
      m.body.textContent = '';
      var l = el('div', 't2List cmpGlass'), accs = (S.pf && S.pf.broker.accounts || []).map(function (a) { return accountLabel(a.accountType); });
      var b = row('Courtier Questrade', S.broker.connected ? 'Connecté · lecture seule' : 'Non connecté', null, null, null, openBroker);
      l.appendChild(b);
      l.appendChild(row('Comptes', accs.length ? accs.join(', ') : 'Aucun compte', null, null, null, openAccounts));
      l.appendChild(row('Autres investissements', 'Cash, or, achats physiques', null, null, null, openOthers));
      l.appendChild(row('Synchronisation', S.broker.lastSyncAt ? 'Dernière : ' + whenLabel(S.broker.lastSyncAt) : 'Jamais synchronisé', null, null, null, openSync));
      l.appendChild(row('Mes données', 'Ce que Trade conserve', null, null, null, openData));
      m.body.appendChild(l);
    };
    m.render();
  }
  function openAccounts() {
    var m = popup('Comptes');
    m.render = function () {
      m.body.textContent = '';
      var accs = (S.pf && S.pf.broker.accounts) || [];
      if (!accs.length) { m.body.appendChild(el('p', 't2Empty', 'Aucun compte pour l’instant. Ils apparaissent avec vos positions.')); return; }
      var l = el('div', 't2List cmpGlass');
      accs.forEach(function (a) { l.appendChild(row(accountLabel(a.accountType), a.positionsCount + (a.positionsCount > 1 ? ' positions' : ' position'), money(a.valueCents), pct(a.returnPct), tone(a.returnPct))); });
      m.body.appendChild(l);
    };
    m.render();
  }
  function openOthers() {
    var m = popup('Autres investissements');
    m.render = function () {
      m.body.textContent = '';
      var items = (S.pf && S.pf.others.items) || [], KIND = { invest: 'Placement', or: 'Or', pieces: 'Pièces et métaux', autre: 'Autre' };
      if (!items.length) { m.body.appendChild(el('p', 't2Empty', 'Aucun autre investissement. Ils se saisissent dans Patrimoine (Capital).')); return; }
      var l = el('div', 't2List cmpGlass');
      items.forEach(function (o) { l.appendChild(row(o.name, KIND[o.kind] || 'Autre', money(o.valueCents))); });
      l.appendChild(row('Total', null, money(S.pf.others.valueCents)));
      m.body.appendChild(l); m.body.appendChild(el('p', 't2Note', 'Saisies à la main dans Patrimoine : jamais synchronisés.'));
    };
    m.render();
  }
  function openData() {
    var m = popup('Mes données');
    m.body.appendChild(el('p', 't2Note', 'Vos positions, vos achats et le journal de synchronisation font partie de l’export de votre compte (Réglages). Retirer Questrade supprime pour de bon le jeton et les données qui en viennent ; vos saisies à la main sont conservées.'));
  }

  // ---------- Courtier Questrade ----------
  function openBroker() {
    var m = popup('Courtier Questrade'), tok = null;
    m.render = function () {
      m.body.textContent = ''; var c = S.broker.connected;
      var box = el('div', 't2Total t2Status cmpGlass');
      box.appendChild(el('small', null, 'État')); box.appendChild(el('b', '', c ? 'Connecté · lecture seule' : 'Non connecté'));
      if (c && S.broker.lastSyncAt) box.appendChild(el('small', null, 'Dernière synchronisation : ' + whenLabel(S.broker.lastSyncAt)));
      m.body.appendChild(box);
      if (S.broker.renewToken) { var w = el('p', 't2Msg err', 'Questrade a refusé le jeton. Collez-en un nouveau.'); w.setAttribute('role', 'alert'); m.body.appendChild(w); }
      else if (S.broker.error) { var w2 = el('p', 't2Msg err', S.broker.error); w2.setAttribute('role', 'alert'); m.body.appendChild(w2); }
      tok = input('', 'Collez votre jeton', null, 512); tok.type = 'password'; tok.setAttribute('aria-label', 'Jeton Questrade');
      m.body.appendChild(field(c ? 'Nouveau jeton' : 'Jeton Questrade', tok));
      m.body.appendChild(el('p', 't2Note', 'Le jeton est chiffré et ne peut que lire vos comptes. Trade ne passe aucun ordre.'));
      var msg = el('p', 't2Msg err'); msg.setAttribute('role', 'alert'); m.body.appendChild(msg);
      var go = btn('cmpBtn cmpBtnInactif', c ? 'Remplacer le jeton' : 'Connecter'); go.disabled = true;
      tok.addEventListener('input', function () { var v = TOKEN_RE.test(tok.value.trim()); go.disabled = !v; go.classList.toggle('cmpBtnInactif', !v); });
      m.body.appendChild(go);
      go.addEventListener('click', function () {
        go.disabled = true; msg.textContent = '';
        var was = S.broker.connected;
        call('POST', '/api/trade2/broker/token', { token: tok.value.trim() }).then(function () {
          m.close(); S.syncing = true; paintFab();
          return call('POST', '/api/trade2/sync').then(function () { return null; }, function (e) { return e; }).then(function (err) {
            S.syncing = false; return refresh2().then(function () { if (err) flash(err.message, true); else flash(was ? 'Jeton remplacé et synchronisé.' : 'Questrade est connecté.'); });
          });
        }, function (e) { msg.textContent = e.message; go.disabled = false; });
      });
      if (c) {
        var dr = el('div', 't2Danger'); dr.appendChild(el('span', null, 'Retirer Questrade et ses données'));
        dr.appendChild(TMT.ui.removeBtn(function () {
          TMT.ui.confirm('Retirer Questrade ? Le jeton, les positions, les achats et les prix qui en viennent seront supprimés. Vos saisies à la main sont conservées.', { ok: 'Retirer', danger: true }).then(function (yes) {
            if (!yes) return;
            call('DELETE', '/api/trade2/broker/token').then(function () { return refresh2(); }, function (e) { msg.textContent = e.message; });
          });
        }, 'Retirer Questrade'));
        m.body.appendChild(dr);
      }
    };
    m.render();
  }

  // ---------- Synchronisation : journal ----------
  function openSync() {
    var m = popup('Synchronisation');
    m.render = function () {
      call('GET', '/api/trade2/sync-log?limit=30').then(function (d) { S.log = d.entries || []; paint(); }, function (e) { S.log = null; paint(e.message); });
    };
    function paint(err) {
      m.body.textContent = '';
      var box = el('div', 't2Total t2Status cmpGlass'); box.appendChild(el('small', null, S.syncing ? 'En cours…' : 'Dernière synchronisation'));
      box.appendChild(el('b', null, S.syncing ? 'Questrade' : S.broker.lastSyncAt ? whenLabel(S.broker.lastSyncAt) : 'Jamais'));
      m.body.appendChild(box);
      if (err) m.body.appendChild(el('p', 't2Msg err', err));
      var LAB = { OK: ['OK', ''], PARTIEL: ['Partiel', ''], ECHEC: ['Échec', ''] };
      if (S.log && S.log.length) {
        var l = el('div', 't2List cmpGlass');
        S.log.forEach(function (e) { var s = LAB[e.status] || [e.status, '']; l.appendChild(row(whenLabel(e.at), e.message, s[0])); });
        m.body.appendChild(l);
      } else if (!err) m.body.appendChild(el('p', 't2Empty', 'Aucune synchronisation pour l’instant.'));
      if (S.broker.connected) { var go = btn('cmpBtn', 'Synchroniser maintenant', function () { sync().then(function () { if (m.render) m.render(); }); }); go.disabled = S.syncing; go.classList.toggle('cmpBtnInactif', S.syncing); m.body.appendChild(go); }
      var tk = btn('cmpBtn cmpBtnIdle', S.broker.connected ? 'Coller un nouveau jeton' : 'Connecter Questrade', function () { openBroker(); }); m.body.appendChild(tk);
    }
    m.render();
  }

  // ---------- ouverture / fermeture ----------
  function buildHeader() {
    head.textContent = '';
    var src = document.querySelector('#profileSettingsBtn svg'); // R15 : l'engrenage existant, jamais redessiné
    var g = btn('menuBtn', '', openSettings); g.setAttribute('aria-label', 'Paramètres de Trade'); g.title = 'Paramètres de Trade';
    if (src) g.appendChild(src.cloneNode(true)); else g.textContent = '⚙';
    head.appendChild(g); head.appendChild(TMT.ui.closeBtn(close, 'Fermer'));
  }
  function open() {
    if (!(TMT.modules && TMT.modules.isOn && TMT.modules.isOn('trade2'))) return;
    page.classList.remove('hidden');
    if (!fab) {
      fab = btn('t2Fab', '', function () { sync(); }); fab.setAttribute('aria-label', 'Synchroniser'); fab.title = 'Synchroniser';
      fab.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12A9 9 0 0 1 18.5 5.8L21 8"/><path d="M21 3v5h-5"/><path d="M3 21v-5h5"/></svg>';
      fab.hidden = true; page.appendChild(fab);
    }
    buildHeader(); S.loaded = false; S.error = ''; render(); refresh2();
  }
  function close() {
    page.classList.add('hidden'); clearTimeout(msgTimer); S.msg = '';
    live.slice().forEach(function (m) { m.close(); });
    document.querySelectorAll('.t2Veil').forEach(function (v) { v.remove(); });
    S.pf = null; S.positions = []; S.alloc = {}; S.log = null; S.skip = false; S.loaded = false; // aucune donnée financière gardée une fois la page fermée
    body.textContent = '';
  }
  document.addEventListener('click', function (e) { // un volet de la barre ou une autre ligne du tiroir : la page se ferme
    if (page.classList.contains('hidden')) return;
    if (e.target.closest && e.target.closest('#tabbarDrawer .tabBtn, .tabbar .tabBtn, #tabbarDrawer .cmpDrawerMod:not([data-screen="trade2"])')) close();
  }, true);
  document.addEventListener('tmt:modules', function () { if (!page.classList.contains('hidden') && !(TMT.modules && TMT.modules.isOn('trade2'))) close(); });

  TMT.openTrade2 = open;
  TMT.closeTrade2 = close;
})();
