/* Module « Trade » (Trade 2, lots 4 à 6 : interface 1, Historique, Experts, Autres investissements et Mes données, 22 déc. 2026). Page plein écran #trade2Page (css/trade2.css), ouverte par la ligne « Trade » du tiroir (barre-volets.js)
 * quand le module trade2 est actif (TMT.modules.isOn('trade2'), Réglages > Modules). Les fenêtres se ferment par la croix ✕ ; la page se quitte par un volet ou le tiroir (écart à R13, 27 déc.). Maquette : docs/trade/module-complet-maquette.html (A1 à A4, B1 à B8).
 * Écrans : mise en route (connexion Questrade par bouton OAuth, jeton collé en repli ; retour : handleReturn), Portefeuille, Répartition + Positions, « Mes investissements », détail des achats (saisie manuelle), Paramètres de Trade
 * (Courtier, Comptes, Autres investissements, Synchronisation, Mes données), Synchronisation (journal), Historique (courbes SVG écrites ici, plein écran, choix d'une valeur), Partage (option « Me comparer à des experts », experts suivis, devenir expert), onglet Expert (écarts, répartition et achats de l'expert ; maquette C1 à C7). Serveur : /api/trade2/* (docs/trade/trade2-socle.md), montants en cents, CAD.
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
  var CONSENT = 'Vous allez être redirigé vers Questrade pour vous y connecter et autoriser Trade à lire vos comptes. Trade ne peut ni acheter ni vendre, et ne voit jamais votre mot de passe Questrade. Vous pourrez retirer l’accès à tout moment.';
  var RETURN_MSG = { denied: 'La connexion à Questrade a été refusée. Réessayez, ou collez un jeton.', expired: 'La connexion à Questrade a expiré. Réessayez, ou collez un jeton.', failed: 'La connexion à Questrade a échoué. Réessayez, ou collez un jeton.' };
  var S = { loaded: false, error: '', tab: 'portefeuille', by: 'sector', pf: null, positions: [], alloc: {}, broker: { connected: false }, skip: false, syncing: false, msg: '', msgErr: false, log: null, compare: false, autoSync: false, alerts: false, experts: { experts: [], pending: [] }, sel: '', mine: null, paste: false };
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
    veil.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); var top = live[live.length - 1] || m; top.close(); } });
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
      call('GET', '/api/trade2/allocation?by=sector'), call('GET', '/api/trade2/allocation?by=account'), call('GET', '/api/trade2/prefs'),
      call('GET', '/api/trade2/fees').catch(function () { return null; }),
      call('GET', '/api/trade2/allocation?by=currency'), call('GET', '/api/trade2/allocation?by=country')
    ]).then(function (r) {
      S.fees = r[6];
      S.pf = r[0]; S.positions = r[1].positions || []; S.broker = r[2] || { connected: false }; S.alloc = { sector: r[3], account: r[4], currency: r[7], country: r[8] }; S.compare = !!(r[5] && r[5].compareEnabled); S.autoSync = !!(r[5] && r[5].autoSync); S.alerts = !!(r[5] && r[5].alertsEnabled); S.loaded = true; S.error = '';
    }, function (e) { S.error = e.message; S.loaded = true; }).then(function () {
      if (!S.compare || S.error) { S.experts = { experts: [], pending: [] }; return null; } // option désactivée : aucune donnée d'expert n'est demandée ni gardée
      return call('GET', '/api/trade2/experts').then(function (d) { S.experts = { experts: d.experts || [], pending: d.pending || [] }; }, function () { /* l'onglet Expert dira que la liste est indisponible */ });
    }).then(function () {
      if (S.error) return null; // réglages de mon propre mode expert : repère de la ligne Partage
      return call('GET', '/api/trade2/expert/settings').then(function (d) { S.mine = d; }, function () { S.mine = null; });
    });
  }
  function refresh2() { S.targets = {}; return load().then(function () { render(); live.slice().forEach(function (m) { if (m.render) m.render(); }); }); }
  function flash(text, err, keep) { // keep : le message reste jusqu'au prochain message ou à la fermeture (retour de Questrade, que l'écran de verrouillage peut retarder)
    S.msg = text; S.msgErr = !!err; clearTimeout(msgTimer); render();
    if (!keep) msgTimer = setTimeout(function () { S.msg = ''; render(); }, 6000);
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
  // Connexion par bouton (OAuth) : le serveur renvoie l'adresse d'autorisation de Questrade, le navigateur y est envoyé. Le retour est traité par handleReturn().
  function startOAuth(go, msg, label) {
    go.disabled = true; go.classList.add('cmpBtnInactif'); go.textContent = 'Ouverture de Questrade…'; go.setAttribute('aria-busy', 'true'); msg.textContent = '';
    function restore() { go.disabled = false; go.classList.remove('cmpBtnInactif'); go.textContent = label; go.removeAttribute('aria-busy'); }
    return call('GET', '/api/trade2/broker/oauth/start').then(function (d) {
      var u = d && typeof d.url === 'string' ? d.url : '';
      if (u.indexOf('https://login.questrade.com/') !== 0) throw new Error('La connexion à Questrade est indisponible. Réessayez, ou collez un jeton.');
      window.location.assign(u); setTimeout(restore, 15000); // retour arrière du navigateur : le bouton redevient utilisable
    }).catch(function (e) { msg.textContent = e.message; restore(); });
  }
  function renderWelcome() {
    var w = el('div', 't2Welcome'), oa = !!S.broker.oauthAvailable, pasting = !oa || S.paste;
    w.appendChild(el('h2', null, 'Bienvenue dans Trade'));
    if (S.msg) { var fm = el('p', 't2Msg' + (S.msgErr ? ' err' : ''), S.msg); fm.setAttribute('role', S.msgErr ? 'alert' : 'status'); w.appendChild(fm); }
    var msg = el('p', 't2Msg err'); msg.setAttribute('role', 'alert');
    var ob = oa ? btn(pasting ? 'cmpBtn cmpBtnIdle' : 'cmpBtn', 'Connecter Questrade', function () { startOAuth(ob, msg, 'Connecter Questrade'); }) : null;
    if (!pasting) {
      w.appendChild(el('p', null, 'Connectez Questrade pour voir tous vos placements au même endroit.'));
      w.appendChild(el('p', 't2Note', CONSENT));
      w.appendChild(ob); w.appendChild(msg);
      w.appendChild(btn('cmpBtn cmpBtnIdle', 'Coller un jeton à la place', function () { S.paste = true; render(); }));
      w.appendChild(btn('cmpBtn cmpBtnIdle', 'Guide de connexion', openGuide));
    } else {
      w.appendChild(el('p', null, 'Connectez Questrade pour voir tous vos placements au même endroit. Le jeton est chiffré et ne peut que lire vos comptes : Trade ne passe aucun ordre.'));
      var tok = input('', 'Collez votre jeton', null, 512); tok.type = 'password'; tok.setAttribute('aria-label', 'Jeton Questrade');
      w.appendChild(field('Jeton Questrade', tok));
      var go = btn('cmpBtn cmpBtnInactif', 'Connecter'); go.disabled = true;
      tok.addEventListener('input', function () { var v = TOKEN_RE.test(tok.value.trim()); go.disabled = !v; go.classList.toggle('cmpBtnInactif', !v); });
      go.addEventListener('click', function () { connect(tok.value.trim(), go, msg); });
      w.appendChild(go); w.appendChild(msg);
      if (oa) w.appendChild(ob);
      w.appendChild(btn('cmpBtn cmpBtnIdle', 'Guide de connexion', openGuide));
    }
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
    if (S.tab === 'expert' && !S.compare) S.tab = 'portefeuille';
    var tabs = el('div', 'cmpSubTabs'), wrap = el('div', 't2TabsWrap'), menuTab = S.compare && S.experts.experts.length > 1; tabs.setAttribute('role', 'tablist');
    var defs = [['portefeuille', 'Portefeuille'], ['repartition', 'Répartition'], ['historique', 'Historique']];
    if (S.compare && !menuTab) defs.push(['expert', 'Expert']);
    defs.forEach(function (t) {
      var b = btn('', t[1], function () { S.tab = t[0]; render(); }); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.tab === t[0] ? 'true' : 'false'); tabs.appendChild(b);
    });
    wrap.appendChild(tabs);
    if (menuTab) tabs.appendChild(expertMenu(wrap));
    body.appendChild(wrap);
    if (S.msg) { var m = el('p', 't2Msg' + (S.msgErr ? ' err' : ''), S.msg); m.setAttribute('role', S.msgErr ? 'alert' : 'status'); body.appendChild(m); }
    if (S.tab === 'portefeuille') renderPortfolio(); else if (S.tab === 'historique') renderHistory(); else if (S.tab === 'expert') renderExpert(); else renderAllocation();
  }
  function row(main, sub, end, endSub, endTone, action, noChev) {
    var r = el(action ? 'button' : 'div', 't2Row cmpSepRow'); if (action) { r.type = 'button'; r.addEventListener('click', action); }
    var m = el('span', 't2Main'); m.appendChild(el('b', null, main)); if (sub != null && sub !== '') m.appendChild(el('span', null, sub)); r.appendChild(m);
    if (end != null) { var e = el('span', 't2End'); e.appendChild(el('b', null, end)); if (endSub != null) e.appendChild(el('span', endTone || '', endSub)); r.appendChild(e); }
    if (action && !noChev) r.appendChild(TMT.ui.chev(false));
    return r;
  }
  function feesThisYear() { var y = Number(todayIso().slice(0, 4)), g = S.fees && S.fees.byYear ? S.fees.byYear.filter(function (x) { return x.year === y; })[0] : null; return g ? g.totalCents : 0; }
  function renderPortfolio() {
    var pf = S.pf, b = pf.broker;
    var total = el('div', 't2Total cmpGlass'); total.appendChild(el('small', null, 'Total des investissements')); total.appendChild(el('b', null, money(pf.totalCents)));
    if (b.positionsCount) total.appendChild(el('small', tone(b.gainCents).trim(), signed(b.gainCents) + ' · ' + pct(b.returnPct) + ' (courtier)'));
    if (pf.irr && pf.irr.pct != null) total.appendChild(el('small', null, 'TRI annualisé · ' + pct(pf.irr.pct)));
    else if (pf.irr && pf.irr.message && pf.irr.reason !== 'no_data') total.appendChild(el('small', null, pf.irr.message));
    if (pf.twr && pf.twr.pct != null) total.appendChild(el('small', null, 'Rendement pondéré dans le temps · ' + pct(pf.twr.pct)));
    body.appendChild(total);
    var l1 = el('div', 't2List cmpGlass');
    l1.appendChild(row(S.broker.connected ? 'Courtier Questrade' : 'Positions', S.broker.connected ? (S.broker.lastSyncAt ? 'Synchronisé ' + timeLabel(S.broker.lastSyncAt) : 'Pas encore synchronisé') : 'Saisies à la main', money(b.valueCents), null, null, S.broker.connected ? openBroker : null));
    l1.appendChild(row('Autres investissements', 'Saisies à la main', money(pf.others.valueCents), null, null, openOthers));
    l1.appendChild(row('Dividendes', 'Total reçu', money(pf.dividendsCents || 0), null, null, openDividends));
    l1.appendChild(row('Frais payés', 'Année ' + todayIso().slice(0, 4), S.fees ? money(feesThisYear()) : '—', null, null, openFees));
    l1.appendChild(row('Projection', 'Selon vos hypothèses', null, null, null, openProjection));
    body.appendChild(l1);
    if (b.accounts.length) {
      var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', 'Comptes'));
      var l2 = el('div', 't2List cmpGlass');
      b.accounts.forEach(function (a) { l2.appendChild(row(accountLabel(a.accountType), share(a.sharePct) + ' du courtier', money(a.valueCents), pct(a.returnPct), tone(a.returnPct))); });
      g.appendChild(l2); body.appendChild(g);
    }
    if (S.positions.length) body.appendChild(el('p', 't2Note', 'Votre portefeuille courtier apparaît dans Patrimoine (Capitale) sous « Trade (courtier) », avec le montant seulement.'));
    if (!b.accounts.length && !S.positions.length) {
      body.appendChild(el('p', 't2Empty', 'Aucune position pour l’instant.'));
      body.appendChild(TMT.ui.addBtn('Ajouter une position', function () { openPositionForm(); }));
    }
  }

  // ---------- répartition + positions ----------
  function positionRow(p, action) { return row(p.symbol, accountLabel(p.accountType), money(p.valueCents), pct(p.performancePct), tone(p.performancePct), action); }
  var BY_ALLOC = [['sector', 'Secteur'], ['account', 'Compte'], ['currency', 'Devise'], ['country', 'Pays']];
  // Groupe d'une position selon le regroupement (clés identiques à celles du serveur, server/lib/trade2/calc.js allocation).
  function groupOf(p, by) {
    if (by === 'account') return { key: p.accountType, label: accountLabel(p.accountType) };
    if (by === 'currency') { var c = p.originCurrency || 'CAD'; return { key: 'c:' + c, label: c }; }
    if (by === 'country') return p.country ? { key: 'p:' + p.country.toLowerCase(), label: p.country } : { key: 'non-precise', label: 'Non précisé' };
    return { key: 's:' + (p.sector || 'Autre'), label: p.sector || 'Autre' };
  }
  function renderAllocation() {
    var top = S.positions.slice().sort(function (a, b) { return b.valueCents - a.valueCents; }).slice(0, 3);
    var g = el('div', 't2Group'), h = el('div', 't2Head'); h.appendChild(el('p', 'cmpBlockTitle', 'Aperçu des positions'));
    if (S.positions.length) { var all = btn('t2Link', 'Voir tout ›', function () { openAll(); }); all.setAttribute('aria-label', 'Voir toutes les positions'); h.appendChild(all); }
    g.appendChild(h);
    if (!top.length) { g.appendChild(el('p', 't2Empty', 'Aucune position pour l’instant.')); g.appendChild(TMT.ui.addBtn('Ajouter une position', function () { openPositionForm(); })); body.appendChild(g); return; }
    var l = el('div', 't2List cmpGlass'); top.forEach(function (p) { l.appendChild(positionRow(p, function () { openPosition(p.id); })); }); g.appendChild(l); body.appendChild(g);
    body.appendChild(seg('Regroupement', BY_ALLOC, function () { return S.by; }, function (v) { S.by = v; render(); }));
    if (S.by === 'country' && !S.positions.some(function (p) { return p.country; })) body.appendChild(el('p', 't2Empty', 'Aucun pays saisi. Ajoutez-le dans la fiche d’une position.')); // état neutre : le pays n'est jamais déduit
    else {
      var tg = targetsOf(S.by);
      body.appendChild(pie(S.alloc[S.by], tg));
      if (tg) { var lc = el('div', 't2List cmpGlass'); lc.appendChild(row('Cibles', tg.targets.length ? (tg.message || 'Total ' + share(tg.totalPct)) : 'Aucune cible', null, null, null, function () { openTargets(S.by); })); body.appendChild(lc); }
    }
  }
  // ---------- cibles de répartition (saisies par l'utilisateur ; l'écart est un fait : réel - cible, jamais un jugement ni un titre à transiger) ----------
  var tgLoading = {};
  function normLabel(s) { return String(s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function gapText(g) { var a = Math.abs(g); return (g > 0 ? '+' : g < 0 ? MINUS : '') + a.toFixed(1).replace('.', ',') + NB + (a < 2 ? 'point' : 'points'); }
  function targetLine(r) { return 'Cible ' + share(r.targetPct) + ' · écart ' + gapText(r.gapPoints); }
  function targetsOf(by) { // null tant que les cibles ne sont pas chargées (l'écran se redessine à l'arrivée)
    if (S.targets && S.targets[by]) return S.targets[by];
    if (!tgLoading[by]) {
      tgLoading[by] = true;
      call('GET', '/api/trade2/targets?by=' + by).then(function (d) { return d; }, function () { return { by: by, targets: [], rows: [], totalPct: null, message: null }; }).then(function (d) {
        tgLoading[by] = false; S.targets = S.targets || {}; S.targets[by] = d; if (S.tab === 'repartition' && S.by === by) render();
      });
    }
    return null;
  }
  // Teintes du violet cendré par TMT.poleColor (R47), partagées par le camembert et les courbes.
  function shade(i) {
    var base = (getComputedStyle(document.documentElement).getPropertyValue('--purple') || '').trim(), rgb = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(base); // --purple est un jeton enregistré : le navigateur le rend en rgb(), TMT.poleColor attend un hexadécimal
    if (rgb) base = '#' + [1, 2, 3].map(function (k) { return ('0' + (+rgb[k]).toString(16)).slice(-2); }).join('');
    if (!/^#[0-9a-f]{6}$/i.test(base)) base = '#9C8CC8';
    return typeof TMT.poleColor === 'function' ? TMT.poleColor(base, i) : base;
  }
  function slicePath(a0, a1) {
    var cx = 50, cy = 50, ro = 46, ri = 27, big = a1 - a0 > Math.PI ? 1 : 0;
    function pt(r, a) { return (cx + r * Math.cos(a)).toFixed(3) + ' ' + (cy + r * Math.sin(a)).toFixed(3); }
    return 'M ' + pt(ro, a0) + ' A ' + ro + ' ' + ro + ' 0 ' + big + ' 1 ' + pt(ro, a1) + ' L ' + pt(ri, a1) + ' A ' + ri + ' ' + ri + ' 0 ' + big + ' 0 ' + pt(ri, a0) + ' Z';
  }
  // Camembert : teintes de la règle des pôles (TMT.poleColor, nuances du violet) pour les 5 plus grosses parts, le reste regroupé en « Autres » (gris sable).
  function tgRow(tg, label) { var n = normLabel(label); for (var i = 0; i < tg.rows.length; i++) if (tg.rows[i].norm === n) return tg.rows[i]; return null; }
  function pie(a, tg) {
    var wrap = el('div', 'pieWrap'), groups = (a && a.groups) || [], total = (a && a.totalCents) || 0, pctOnly = !!(a && a.pctOnly); // pctOnly (vue d'un expert sans montants) : tranches en pourcentage, aucun montant ni total
    if (pctOnly) { groups = groups.map(function (g) { return { label: g.label, valueCents: g.pct, pct: g.pct }; }); total = groups.reduce(function (t, g) { return t + g.valueCents; }, 0); }
    if (!groups.length || !total) { wrap.appendChild(el('p', 't2Empty', 'Rien à répartir pour l’instant.')); return wrap; }
    var items = groups.slice(0, 5).map(function (g) { return { label: g.label, value: g.valueCents, pct: g.pct }; });
    if (groups.length > 5) { var rest = groups.slice(5); items.push({ label: 'Reste', value: rest.reduce(function (t, g) { return t + g.valueCents; }, 0), pct: rest.reduce(function (t, g) { return t + g.pct; }, 0), rest: true }); }
    items.forEach(function (it, i) { it.color = it.rest ? 'var(--grey-violet)' : shade(i); });
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'pieSvg'); svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Répartition des investissements : ' + items.map(function (it) { return it.label + ' ' + share(it.pct); }).join(', ') + (pctOnly ? '' : ' — total ' + money(total)));
    var ang = -Math.PI / 2;
    items.forEach(function (it) {
      var sweep = it.value / total * Math.PI * 2, gap = items.length > 1 ? 0.035 : 0, p = document.createElementNS(ns, 'path');
      var s0 = ang + Math.min(gap / 2, sweep / 2), s1 = Math.max(s0, ang + sweep - Math.min(gap / 2, sweep / 2));
      if (items.length === 1) { s1 = s0 + Math.PI * 2 - 0.0001; }
      p.setAttribute('d', slicePath(s0, s1)); p.setAttribute('fill', it.color); p.setAttribute('class', 'pieSlice');
      var tt = document.createElementNS(ns, 'title'); tt.textContent = it.label + ' — ' + (pctOnly ? share(it.pct) : money(it.value) + ' (' + share(it.pct) + ')'); p.appendChild(tt); svg.appendChild(p); ang += sweep;
    });
    var area = el('div', 'pieChartArea'); area.appendChild(svg);
    var c = el('div', 'pieCenter'); c.appendChild(el('span', 'pieCenterValue', pctOnly ? '100' + NB + '%' : money(total))); c.appendChild(el('span', 'pieCenterLabel', (a && a.centerLabel) || 'Investi')); area.appendChild(c); wrap.appendChild(area);
    var lg = el('div', 'pieLegend'), shown = {};
    items.forEach(function (it) {
      var r = el('div', 'pieLegendRow'), d = el('span', 'pieLegendDot'); d.style.background = it.color;
      r.appendChild(d); r.appendChild(el('span', 'pieLegendLabel', it.label)); r.appendChild(el('span', 'pieLegendValue', share(it.pct))); lg.appendChild(r);
      var tr = tg && !it.rest ? tgRow(tg, it.label) : null;
      if (tr) { shown[tr.norm] = true; lg.appendChild(el('p', 't2Note', targetLine(tr))); }
    });
    wrap.appendChild(lg);
    if (tg && tg.rows.length) { // catégories ciblées absentes de la légende (absentes du portefeuille ou regroupées dans « Reste ») : mêmes faits, réel 0,0 % si absente
      var more = tg.rows.filter(function (r) { return !shown[r.norm]; });
      if (more.length) { var lm = el('div', 't2List cmpGlass'); more.forEach(function (r) { lm.appendChild(row(r.label, targetLine(r), 'Réel' + NB + share(r.actualPct))); }); wrap.appendChild(lm); }
    }
    return wrap;
  }

  // ---------- Historique : courbes SVG (lot 5) ----------
  var NS = 'http://www.w3.org/2000/svg';
  var FREQS = [['court', 'Court · 31 jours'], ['moyen', 'Moyen · 365 jours'], ['long', 'Long · depuis le 1er achat']];
  var FREQ_SPAN = { court: '31 jours', moyen: '365 jours', long: 'depuis le premier achat' };
  var BYS = [['sector', 'Secteur'], ['account', 'Moyen d’investissement'], ['value', 'Valeur']];
  var HOLD_MS = 350, HOLD_SLOP = 8;
  function svgEl(tag, attrs, text) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; }
  function dayMon(iso) { var p = String(iso).slice(0, 10).split('-'); return +p[2] + NB + MONTHS[+p[1] - 1]; }
  function monthYear(iso) { var p = String(iso).slice(0, 10).split('-'); return MONTHS[+p[1] - 1] + NB + p[0]; }
  function dayNum(iso) { var p = String(iso).slice(0, 10).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5; }
  function histUrl(freq, by, symbol) { return '/api/trade2/history?freq=' + freq + '&by=' + by + (symbol ? '&symbol=' + encodeURIComponent(symbol) : ''); }
  function histEmpty(d) { return !d || !d.points || d.points.length < 2 || !d.points.some(function (p) { return p.valueCents > 0; }); }
  function histEmptyView(box) {
    box.appendChild(el('p', 't2Empty', 'Aucun historique pour l’instant.'));
    box.appendChild(el('p', 't2Empty t2EmptyHint', 'L’historique se construit à partir de vos achats : ajoutez une position avec la date de ses achats, ou connectez Questrade.'));
    box.appendChild(TMT.ui.addBtn('Ajouter une position', function () { openPositionForm(); }));
  }
  // Échelle à valeurs rondes (en cents, jamais sous 1 $ d'écart) : 1, 2, 2,5 ou 5 fois une puissance de 10.
  function niceScale(lo, hi) {
    if (!(hi > lo)) { var c = Math.max(Math.abs(hi), 10000); lo = hi - c * 0.05; hi = hi + c * 0.05; }
    var raw = (hi - lo) / 3, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), f = raw / mag;
    var step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    if (step % 100) step = raw <= 100 ? 100 : raw <= 200 ? 200 : 500;
    var a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, ticks = [];
    for (var v = a; v <= b + step / 2; v += step) ticks.push(Math.round(v));
    return { lo: a, hi: b, ticks: ticks };
  }
  function sumAt(series, i) { return series.reduce(function (t, s) { return t + (s.points[i].valueCents || 0); }, 0); }
  // Note sous la courbe : date exacte du premier instantané des autres investissements, ou phrase sobre s'il n'y en a pas encore.
  function othersNote(d) {
    if (d.by === 'value') return null;
    if (d.others && d.others.startsAt) return el('p', 't2Note', 'L’historique des autres investissements commence le ' + dateLong(d.others.startsAt) + '.');
    if (S.pf && S.pf.others && S.pf.others.items && S.pf.others.items.length) return el('p', 't2Note', 'L’historique des autres investissements n’a pas encore commencé : il se construit jour après jour.');
    return null;
  }
  function chartSummary(series) {
    var n = series[0].points.length, a = sumAt(series, 0), b = sumAt(series, n - 1);
    return 'Historique des investissements du ' + dateLong(series[0].points[0].date) + ' au ' + dateLong(series[0].points[n - 1].date) + '. Début : ' + money(a) + '. Fin : ' + money(b) +
      '. Variation : ' + signed(b - a) + (a > 0 ? ' (' + pct((b - a) / a * 100) + ')' : '') + '.' + (series.length > 1 ? ' Courbes : ' + series.map(function (s) { return s.label; }).join(', ') + '.' : '') +
      ' Appui long ou flèches gauche et droite pour lire une date.';
  }
  // Autres investissements : série à part, à partir du premier instantané ; avant, valueCents est null (aucune courbe, jamais de zéro inventé).
  function othersSeries(d, dateOf) {
    var o = d.by !== 'value' && d.others, have = {};
    if (!o || !o.points || !o.points.length || !d.series || !d.series.length) return null;
    if (!d.series.some(function (s) { return s.points.some(function (p) { return p.valueCents > 0; }); })) return null; // aucun courtier : le total est déjà la seule série
    o.points.forEach(function (p) { have[p.date] = p.valueCents; });
    return { label: o.label || 'Autres investissements', points: d.points.map(function (p) { return { date: p.date, valueCents: have[p.date] == null ? null : have[p.date] }; }) };
  }
  function seriesFor(d) {
    if (d.by === 'value') return [{ label: d.symbol, color: 'var(--purple)', points: d.points }];
    var ot = othersSeries(d);
    if (ot) {
      var base = d.series.map(function (s, i) { return { label: d.series.length > 1 ? s.label : 'Courtier', color: shade(i), points: s.points }; });
      ot.color = shade(base.length); base.push(ot); return base;
    }
    if (d.series && d.series.length > 1) return d.series.map(function (s, i) { return { label: s.label, color: shade(i), points: s.points }; });
    return [{ label: 'Total', color: 'var(--purple)', points: d.points }];
  }

  // Courbe(s) : SVG tracé à la largeur réelle (redessiné si elle change), échelle des montants à droite (marge mesurée, R60), échelle des dates en bas.
  // Appui long (350 ms) ou maintien à la souris : repère et bulle sous le doigt, qui le suivent ; relâcher les efface. Flèches du clavier = même repère.
  // cfg : { series: [{ label, color, points: [{ date, valueCents }] }], height, summary, purchases?: [achats], onPurchase?(achat) }
  function chart(cfg) {
    var series = cfg.series, n = series[0].points.length, H = cfg.height || 200, W = 0, geo = null, muted = false;
    var st = { idx: -1, timer: 0, pend: null, on: false };
    var wrap = el('div', 't2Chart'); wrap.tabIndex = 0; wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', cfg.summary); wrap.style.height = H + 'px';
    var svg = svgEl('svg', { height: H, width: '100%' }); wrap.appendChild(svg);
    var tip = el('div', 't2Tip'); tip.hidden = true; tip.setAttribute('role', 'status'); wrap.appendChild(tip);
    var cur = null, dots = [];
    function draw(labW, retried) {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      var all = []; series.forEach(function (s) { s.points.forEach(function (p) { if (p.valueCents != null) all.push(p.valueCents); }); });
      var sc = niceScale(Math.min.apply(null, all), Math.max.apply(null, all));
      labW = labW || Math.max.apply(null, sc.ticks.map(function (t) { return money(t).length; })) * 7.8 + 10;
      var L = 8, R = Math.max(L + 40, W - labW), T = 16, B = H - 32;
      function X(i) { return n > 1 ? L + (R - L) * i / (n - 1) : L; }
      function Y(v) { return B - (v - sc.lo) / (sc.hi - sc.lo) * (B - T); }
      var maxLab = 0;
      sc.ticks.forEach(function (t) {
        svg.appendChild(svgEl('line', { x1: L, x2: R, y1: Y(t).toFixed(1), y2: Y(t).toFixed(1), 'class': t === sc.lo ? 't2Axis' : 't2Grid' }));
        var tx = svgEl('text', { x: R + 6, y: (Y(t) + 4.5).toFixed(1), 'class': 't2AxisText' }, money(t)); svg.appendChild(tx);
        maxLab = Math.max(maxLab, tx.getComputedTextLength ? tx.getComputedTextLength() : 0);
      });
      if (!retried && maxLab && 6 + maxLab > W - R) { draw(Math.ceil(maxLab) + 10, true); return; } // R60 : un montant n'est jamais coupé, la marge de l'axe s'élargit
      var d0 = series[0].points[0].date, d1 = series[0].points[n - 1].date, span = dayNum(d1) - dayNum(d0), fmt = span <= 62 ? dayMon : monthYear;
      var marks = [0, 1, 2];
      marks.forEach(function (k, j) {
        var i = Math.round(k * (n - 1) / (marks.length - 1));
        svg.appendChild(svgEl('text', { x: X(i).toFixed(1), y: H - 8, 'class': 't2AxisText', 'text-anchor': j === 0 ? 'start' : j === marks.length - 1 ? 'end' : 'middle' }, fmt(series[0].points[i].date)));
      });
      series.forEach(function (s) {
        var pts = s.points.map(function (p, i) { return p.valueCents == null ? '' : X(i).toFixed(1) + ',' + Y(p.valueCents).toFixed(1); }).filter(Boolean).join(' ');
        if (!pts) return;
        var ln = svgEl('polyline', { points: pts, 'class': 't2Line', fill: 'none' }); ln.style.stroke = s.color; svg.appendChild(ln);
        if (s.points[n - 1].valueCents == null) return;
        var dot = svgEl('circle', { cx: X(n - 1).toFixed(1), cy: Y(s.points[n - 1].valueCents).toFixed(1), r: 4 }); dot.style.fill = s.color; svg.appendChild(dot);
      });
      if (cfg.purchases && cfg.purchases.length) drawPurchases(X, Y, L, R, B, d0, d1);
      cur = svgEl('line', { y1: T, y2: B, 'class': 't2Cursor' }); cur.style.display = 'none'; svg.appendChild(cur);
      dots = series.map(function (s) { var c = svgEl('circle', { r: 5, 'class': 't2CursorDot' }); c.style.fill = s.color; c.style.display = 'none'; svg.appendChild(c); return c; });
      geo = { L: L, R: R, X: X, Y: Y };
    }
    // Points d'achat : un cercle par achat ; étiquette (date, parts et prix) posée au-dessus ou en dessous seulement si elle ne recouvre rien.
    function drawPurchases(X, Y, L, R, B, d0, d1) {
      var s = series[0], span = Math.max(1, dayNum(d1) - dayNum(d0)), boxes = [], items = [];
      cfg.purchases.forEach(function (u) {
        var i = 0; for (var k = 0; k < n; k++) if (s.points[k].date <= u.date) i = k;
        var x = L + (R - L) * Math.min(1, Math.max(0, (dayNum(u.date) - dayNum(d0)) / span)), y = Y(s.points[i].valueCents);
        items.push({ u: u, x: x, y: y }); boxes.push({ x0: x - 9, x1: x + 9, y0: y - 9, y1: y + 9 });
      });
      var line = []; // points échantillonnés de la courbe : une étiquette évite de la recouvrir si elle le peut
      for (var q = 1; q < n; q++) { var ax = X(q - 1), ay = Y(s.points[q - 1].valueCents), bx = X(q), by = Y(s.points[q].valueCents), m = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / 5)); for (var z = 0; z <= m; z++) line.push([ax + (bx - ax) * z / m, ay + (by - ay) * z / m]); }
      items.forEach(function (it) {
        var l1 = dateLong(it.u.date), l2 = qty(it.u.quantity) + NB + 'à' + NB + money2(it.u.priceCents), w = Math.max(l1.length, l2.length) * 7.2 + 4;
        var cands = [['start', 22], ['end', -34], ['end', 22], ['start', -34], ['middle', 22], ['middle', -34], ['end', -74], ['start', -74], ['end', 62], ['start', 62]], tried = [];
        cands.forEach(function (c) {
          var tx = it.x + (c[0] === 'start' ? 8 : c[0] === 'end' ? -8 : 0), x0 = c[0] === 'start' ? tx : c[0] === 'end' ? tx - w : tx - w / 2, base = it.y + c[1];
          var b = { x0: x0, x1: x0 + w, y0: base - 14, y1: base + 21, tx: tx, base: base, anchor: c[0] };
          if (b.x0 < 0 || b.x1 > R + 2 || b.y0 < 2 || b.y1 > B + 4) return;
          if (boxes.some(function (o) { return b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0; })) return;
          b.onLine = line.some(function (pt) { return pt[0] > b.x0 && pt[0] < b.x1 && pt[1] > b.y0 && pt[1] < b.y1; }); tried.push(b);
        });
        var pickB = tried.filter(function (b) { return !b.onLine; })[0] || tried[0];
        if (pickB) {
          boxes.push(pickB);
          var t = svgEl('text', { x: pickB.tx.toFixed(1), y: pickB.base.toFixed(1), 'class': 't2BuyText', 'text-anchor': pickB.anchor });
          t.appendChild(svgEl('tspan', { x: pickB.tx.toFixed(1) }, l1)); t.appendChild(svgEl('tspan', { x: pickB.tx.toFixed(1), dy: 16 }, l2)); svg.appendChild(t);
        }
        var g = svgEl('g', { 'class': 't2Buy', tabindex: 0, role: 'button', 'aria-label': 'Achat du ' + dateLong(it.u.date) + ' : ' + l2 });
        g.appendChild(svgEl('circle', { cx: it.x.toFixed(1), cy: it.y.toFixed(1), r: 22, 'class': 't2BuyHit' }));
        g.appendChild(svgEl('circle', { cx: it.x.toFixed(1), cy: it.y.toFixed(1), r: 6, 'class': 't2BuyDot' }));
        function go() { if (!muted && cfg.onPurchase) cfg.onPurchase(it.u); }
        g.addEventListener('click', go); g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
        svg.appendChild(g);
      });
    }
    function show(i, py) {
      if (!geo) return;
      i = Math.max(0, Math.min(n - 1, i)); var x = geo.X(i);
      cur.setAttribute('x1', x.toFixed(1)); cur.setAttribute('x2', x.toFixed(1)); cur.style.display = '';
      series.forEach(function (s, k) { if (s.points[i].valueCents == null) { dots[k].style.display = 'none'; return; } dots[k].setAttribute('cx', x.toFixed(1)); dots[k].setAttribute('cy', geo.Y(s.points[i].valueCents).toFixed(1)); dots[k].style.display = ''; });
      tip.textContent = '';
      tip.appendChild(el('b', null, dateLong(series[0].points[i].date)));
      series.forEach(function (s) {
        if (s.points[i].valueCents == null) return; // l'historique de cette série n'a pas encore commencé à cette date
        var r = el('span', 't2TipRow');
        if (series.length > 1) { var dt = el('span', 't2TipDot'); dt.style.background = s.color; r.appendChild(dt); r.appendChild(el('span', 't2TipLabel', s.label)); }
        r.appendChild(el('span', 't2TipVal', money(s.points[i].valueCents))); tip.appendChild(r);
      });
      tip.hidden = false;
      var tw = tip.offsetWidth, th = tip.offsetHeight, y = py == null ? geo.Y(series[0].points[i].valueCents || 0) : py;
      var box = wrap.closest('.trade2Body, .t2CardBody'), room = box ? wrap.getBoundingClientRect().top - box.getBoundingClientRect().top - 4 : 0; // la bulle peut dépasser le haut de la courbe, jamais la zone visible
      tip.style.left = Math.max(4, Math.min(W - tw - 4, x - tw / 2)) + 'px';
      tip.style.top = Math.max(-Math.max(0, room), y - th - 20) + 'px';
      st.idx = i;
    }
    function hide() { tip.hidden = true; if (cur) cur.style.display = 'none'; dots.forEach(function (c) { c.style.display = 'none'; }); st.idx = -1; }
    function at(clientX, clientY) {
      var r = wrap.getBoundingClientRect(); if (!geo) return;
      show(Math.round((clientX - r.left - geo.L) / (geo.R - geo.L) * (n - 1)), clientY - r.top);
    }
    function stop() {
      clearTimeout(st.timer); st.timer = 0; st.pend = null;
      if (st.on) { st.on = false; wrap.classList.remove('t2Holding'); hide(); muted = true; setTimeout(function () { muted = false; }, 80); }
    }
    wrap.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      stop(); var p = st.pend = { x: e.clientX, y: e.clientY, id: e.pointerId };
      st.timer = setTimeout(function () {
        st.timer = 0; if (st.pend !== p) return; st.on = true; wrap.classList.add('t2Holding');
        try { wrap.setPointerCapture(p.id); } catch (err) { /* sans capture le repère suit quand même */ }
        at(p.x, p.y);
      }, HOLD_MS);
    });
    wrap.addEventListener('pointermove', function (e) {
      if (st.on) { at(e.clientX, e.clientY); return; }
      if (st.pend && (Math.abs(e.clientX - st.pend.x) > HOLD_SLOP || Math.abs(e.clientY - st.pend.y) > HOLD_SLOP)) { clearTimeout(st.timer); st.timer = 0; st.pend = null; } // le doigt bouge : c'est un défilement, pas un appui long
    });
    ['pointerup', 'pointercancel'].forEach(function (ev) { wrap.addEventListener(ev, stop); });
    wrap.addEventListener('pointerleave', function () { if (!st.on) { clearTimeout(st.timer); st.timer = 0; st.pend = null; } });
    wrap.addEventListener('touchmove', function (e) { if (st.on) e.preventDefault(); }, { passive: false }); // l'appui long déclenché, le glissement ne fait plus défiler la page
    wrap.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    wrap.addEventListener('keydown', function (e) {
      if (e.target !== wrap) return;
      var i = st.idx < 0 ? n - 1 : st.idx, k = e.key;
      if (k === 'ArrowLeft') i -= e.shiftKey ? 7 : 1; else if (k === 'ArrowRight') i += e.shiftKey ? 7 : 1; else if (k === 'Home') i = 0; else if (k === 'End') i = n - 1;
      else if (k === 'Escape' && st.idx >= 0) { e.stopPropagation(); hide(); return; } else return;
      e.preventDefault(); show(i, null);
    });
    wrap.addEventListener('blur', hide);
    function fit() { var w = Math.round(wrap.clientWidth); if (w && w !== W) { W = w; draw(); } }
    if (typeof ResizeObserver === 'function') { var ro = new ResizeObserver(function () { if (!wrap.isConnected) { ro.disconnect(); return; } fit(); }); ro.observe(wrap); }
    else requestAnimationFrame(fit);
    return wrap;
  }

  // Vue normale : le court terme (31 jours), un seul trait.
  function renderHistory() {
    var box = el('div', 't2Group'); box.appendChild(el('p', 't2Loading', 'Chargement…')); body.appendChild(box);
    call('GET', histUrl('court', 'sector')).then(function (d) {
      if (!box.isConnected) return; box.textContent = '';
      if (histEmpty(d)) { histEmptyView(box); return; }
      var h = el('div', 't2Head'); h.appendChild(el('p', 'cmpBlockTitle', '31 derniers jours'));
      var fs = btn('t2Link', '⤢ Plein écran', function () { openHistoryFull(); }); fs.setAttribute('aria-label', 'Afficher l’historique en plein écran'); h.appendChild(fs); box.appendChild(h);
      box.appendChild(el('p', 't2Note', 'Du ' + dateLong(d.from) + ' au ' + dateLong(d.to)));
      var card = el('div', 't2ChartCard cmpGlass'), ss = seriesFor({ by: 'sector', points: d.points });
      card.appendChild(chart({ series: ss, height: 200, summary: chartSummary(ss) })); box.appendChild(card);
      box.appendChild(histTotal(d, 'court'));
      var on0 = othersNote(d); if (on0) box.appendChild(on0);
      box.appendChild(el('p', 't2Note', 'Appui long sur la courbe : la date exacte et le montant s’affichent sous le doigt et le suivent.'));
    }, function (e) { if (!box.isConnected) return; box.textContent = ''; var m = el('p', 't2Msg err', e.message); m.setAttribute('role', 'alert'); box.appendChild(m); });
  }
  function histTotal(d, freq) {
    var t = el('div', 't2Total cmpGlass'), last = d.points[d.points.length - 1];
    t.appendChild(el('small', null, 'Au ' + dateLong(last.date))); t.appendChild(el('b', null, money(last.valueCents)));
    if (d.returnPct != null) t.appendChild(el('small', tone(d.returnPct).trim(), pct(d.returnPct) + ' ' + (freq === 'long' ? FREQ_SPAN.long : 'sur ' + FREQ_SPAN[freq]) + ', apports exclus' + (d.others && d.others.points && d.others.points.length ? ' (courtier seulement)' : '')));
    if (d.by === 'value' && d.quantity) t.appendChild(el('small', null, qty(d.quantity) + ' · prix moyen ' + (d.avgPriceCents == null ? '—' : money2(d.avgPriceCents))));
    return t;
  }

  // Menu déroulant : un bouton, une liste en verre posée PAR-DESSUS la page (position absolue, rien ne se décale).
  function pick(label, options, get, set) {
    var w = el('div', 't2Pick'), cap = el('span', 't2FieldLabel', label), b = btn('t2PickBtn', ''), list = el('div', 't2PickList'), open = false;
    b.setAttribute('aria-haspopup', 'listbox'); b.setAttribute('aria-expanded', 'false'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', label); list.hidden = true;
    function name() { for (var i = 0; i < options.length; i++) if (options[i][0] === get()) return options[i][1]; return ''; }
    function paint() { b.textContent = name(); b.setAttribute('aria-label', label + ' : ' + name()); Array.prototype.forEach.call(list.children, function (x, i) { x.setAttribute('aria-selected', options[i][0] === get() ? 'true' : 'false'); }); }
    function setOpen(v) { open = v; list.hidden = !v; b.setAttribute('aria-expanded', v ? 'true' : 'false'); w.classList.toggle('open', v); }
    options.forEach(function (o) {
      var x = btn('t2PickOpt', o[1], function () { setOpen(false); b.focus(); if (get() !== o[0]) { set(o[0]); paint(); } });
      x.setAttribute('role', 'option'); list.appendChild(x);
    });
    b.addEventListener('click', function () {
      var v = !open; document.querySelectorAll('.t2Pick.open').forEach(function (p) { p._close(); }); setOpen(v);
      if (v) { var s = list.querySelector('[aria-selected="true"]') || list.firstChild; if (s) s.focus(); }
    });
    w.addEventListener('keydown', function (e) {
      if (!open) return;
      if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); b.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); var all = Array.prototype.slice.call(list.children), i = all.indexOf(document.activeElement); all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus(); }
    });
    w._close = function () { setOpen(false); };
    paint(); w.appendChild(cap); w.appendChild(b); w.appendChild(list); return w;
  }
  document.addEventListener('click', function (e) { document.querySelectorAll('.t2Pick.open').forEach(function (p) { if (!p.contains(e.target)) p._close(); }); }, true);
  function symbolsOf() { // positions regroupées par symbole (tous comptes), les plus grosses d'abord
    var by = {}, order = [];
    S.positions.forEach(function (p) { if (!by[p.symbol]) { by[p.symbol] = { symbol: p.symbol, name: p.name, value: 0, cost: 0 }; order.push(p.symbol); } by[p.symbol].value += p.valueCents; by[p.symbol].cost += p.costCents; });
    return order.map(function (k) { return by[k]; }).sort(function (a, b) { return b.value - a.value; });
  }

  // Plein écran : Fréquence (long par défaut) et Trié par ; « Valeur » demande de choisir la valeur puis montre ses achats.
  function openHistoryFull() {
    var m = popup('Historique', 't2Full'), F = { freq: 'long', by: 'sector', symbol: '' }, menus = el('div', 't2Menus'), out = el('div', 't2Group'), seq = 0;
    m.body.appendChild(menus); m.body.appendChild(out);
    function menusPaint() {
      menus.textContent = '';
      menus.appendChild(pick('Fréquence', FREQS, function () { return F.freq; }, function (v) { F.freq = v; load(); }));
      menus.appendChild(pick('Trié par', BYS, function () { return F.by; }, function (v) {
        if (v !== 'value') { F.by = v; menusPaint(); load(); return; }
       
        openValuePicker(function (sym) { F.by = 'value'; F.symbol = sym; menusPaint(); load(); }, function () { menusPaint(); });
      }));
      if (F.by === 'value') { var v = pick('Valeur', symbolsOf().map(function (s) { return [s.symbol, s.symbol]; }), function () { return F.symbol; }, function (s) { F.symbol = s; load(); }); v.classList.add('t2PickWide'); menus.appendChild(v); }
    }
    function load() {
      var id = ++seq; out.textContent = ''; out.appendChild(el('p', 't2Loading', 'Chargement…'));
      call('GET', histUrl(F.freq, F.by, F.symbol)).then(function (d) {
        if (id !== seq || !m.veil.isConnected) return; out.textContent = '';
        if (histEmpty(d)) { histEmptyView(out); return; }
        out.appendChild(el('p', 't2Note', 'Du ' + dateLong(d.from) + (F.freq === 'long' ? ' (premier investissement)' : '') + ' au ' + dateLong(d.to)));
        var ss = seriesFor(d), card = el('div', 't2ChartCard cmpGlass');
        card.appendChild(chart({ series: ss, height: 240, summary: chartSummary(ss), purchases: d.by === 'value' ? d.purchases : null, onPurchase: function (u) { openBuy(u, d.symbol); } })); out.appendChild(card);
        if (d.by === 'value') out.appendChild(el('p', 't2Note', d.purchases && d.purchases.length ? 'Toucher un point d’achat ouvre son détail.' : 'Aucun achat sur cette période.'));
        if (ss.length > 1) {
          var lg = el('div', 'pieLegend');
          ss.forEach(function (s) {
            var r = el('div', 'pieLegendRow'), dt = el('span', 'pieLegendDot'); dt.style.background = s.color;
            r.appendChild(dt); r.appendChild(el('span', 'pieLegendLabel', s.label)); r.appendChild(el('span', 'pieLegendValue', money(s.points[s.points.length - 1].valueCents))); lg.appendChild(r);
          });
          out.appendChild(lg);
        }
        out.appendChild(histTotal(d, F.freq));
        var on1 = othersNote(d); if (on1) out.appendChild(on1);
      }, function (e) { if (id !== seq || !m.veil.isConnected) return; out.textContent = ''; var x = el('p', 't2Msg err', e.message); x.setAttribute('role', 'alert'); out.appendChild(x); });
    }
    m.render = load; menusPaint(); load();
  }
  // Choix de la valeur (tri « Valeur ») : une ligne par symbole, avec montant et performance. Fermer sans choisir laisse le tri inchangé.
  function openValuePicker(onChoose, onCancel) {
    var m = popup('Choisir une valeur'), done = false, close0 = m.close;
    m.close = function () { close0(); if (!done) onCancel(); };
    var list = symbolsOf();
    if (!list.length) { m.body.appendChild(el('p', 't2Empty', 'Aucune position pour l’instant.')); return; }
    var l = el('div', 't2List cmpGlass');
    list.forEach(function (v) {
      var perf = v.cost > 0 ? (v.value - v.cost) / v.cost * 100 : null;
      l.appendChild(row(v.symbol, v.name, money(v.value), pct(perf), tone(perf), function () { done = true; m.close(); onChoose(v.symbol); }));
    });
    m.body.appendChild(l);
  }
  // Détail d'un achat (toucher un point de la courbe d'une valeur).
  function openBuy(u, symbol) {
    var m = popup('Achat du ' + dateLong(u.date)), l = el('div', 't2List cmpGlass');
    l.appendChild(row('Valeur', null, symbol)); l.appendChild(row('Date', null, dateLong(u.date))); l.appendChild(row('Quantité', null, qty(u.quantity)));
    l.appendChild(row('Prix', null, money2(u.priceCents))); l.appendChild(row('Coût', null, money2(Math.round(u.quantity * u.priceCents)))); l.appendChild(row('Compte', null, accountLabel(u.accountType)));
    m.body.appendChild(l);
  }

  // ---------- « Mes investissements » : toutes les positions, rangées par secteur ou par compte ----------
  function openAll() {
    var m = popup('Mes investissements'), by = S.by;
    m.render = function () {
      m.body.textContent = '';
      m.body.appendChild(seg('Regroupement', BY_ALLOC, function () { return by; }, function (v) { by = v; m.render(); }));
      var al = (S.alloc[by] || {}).groups || [], pctOf = {}; al.forEach(function (g) { pctOf[g.key] = g.pct; });
      var groups = {}, order = [];
      S.positions.forEach(function (p) { var gp = groupOf(p, by), k = gp.key; if (!groups[k]) { groups[k] = { key: k, label: gp.label, items: [], value: 0 }; order.push(k); } groups[k].items.push(p); groups[k].value += p.valueCents; });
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
      var ed = TMT.ui.editBtn(function () { openPositionForm(d); }, manual ? 'Modifier la position' : 'Modifier le pays'); m.head.insertBefore(ed, m.head.lastChild); // ligne du courtier : la fenêtre n'ouvre que le champ Pays
      m.body.textContent = '';
      var box = el('div', 't2Total cmpGlass'); box.appendChild(el('small', null, 'Valeur actuelle · ' + qty(d.quantity))); box.appendChild(el('b', null, money(d.valueCents)));
      box.appendChild(el('small', tone(d.gainCents).trim(), signed(d.gainCents) + ' · ' + pct(d.performancePct)));
      box.appendChild(el('small', null, d.name + ' · ' + accountLabel(d.accountType) + (d.sector ? ' · ' + d.sector : '') + (d.country ? ' · ' + d.country : '')));
      if (d.originCurrency === 'USD') box.appendChild(el('small', null, 'Convertie depuis USD'));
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
      if (d.originCurrency === 'USD') m.body.appendChild(el('p', 't2Note', 'Cette position est en dollars US ; les montants sont convertis en dollars canadiens au taux de la Banque du Canada. Chaque achat est converti au taux de sa date quand il est connu, sinon au taux du jour. Le coût d’une ligne de reprise (sans achats détaillés) est converti au taux du jour : il peut différer du coût réel. Le taux utilisé figure au journal de synchronisation.'));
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
    var edit = !!pos, broker = edit && pos.source !== 'manuel', F = { symbol: edit ? pos.symbol : '', name: edit && pos.name !== pos.symbol ? pos.name : '', sector: edit && pos.sector !== 'Autre' ? pos.sector : '', country: edit && pos.country ? pos.country : '', account: edit ? pos.accountType : 'CELI', date: todayIso(), qty: '', price: '' };
    var holder = {};
    holder.m = formWindow(broker ? 'Pays de la position' : edit ? 'Modifier la position' : 'Nouvelle position', function (box, refresh) {
      function bind(key, i) { i.addEventListener('input', function () { F[key] = i.value; refresh(); }); return i; }
      if (broker) { box.appendChild(field('Pays (facultatif)', bind('country', input(F.country, 'Canada', null, 40)))); return; } // donnée du courtier en lecture seule : seul le pays est à vous
      var sy = bind('symbol', input(F.symbol, 'XEQT', null, 20)); sy.setAttribute('autocapitalize', 'characters');
      box.appendChild(field('Symbole', sy));
      box.appendChild(field('Nom (facultatif)', bind('name', input(F.name, 'iShares Tout-en-un actions', null, 80))));
      box.appendChild(field('Secteur (facultatif)', bind('sector', input(F.sector, 'Autre', null, 40))));
      box.appendChild(field('Pays (facultatif)', bind('country', input(F.country, 'Canada', null, 40))));
      var cw = el('div', 't2Field'); cw.appendChild(el('span', 't2FieldLabel', 'Compte')); cw.appendChild(seg('Compte', ACCOUNTS, function () { return F.account; }, function (v) { F.account = v; refresh(); })); box.appendChild(cw);
      if (!edit) {
        var di = el('input'); di.type = 'date'; di.value = F.date; di.max = todayIso(); di.setAttribute('aria-label', 'Date du premier achat'); di.addEventListener('input', function () { F.date = di.value; refresh(); });
        box.appendChild(field('Date du premier achat', di));
        box.appendChild(field('Quantité', bind('qty', input('', '0', 'decimal', 20))));
        box.appendChild(field('Prix à l’achat ($)', bind('price', input('', '0,00', 'decimal', 20))));
      }
      if (!edit) box.appendChild(btn('cmpBtn cmpBtnIdle', 'Importer un fichier CSV', function () { holder.m.close(); openImport(); }));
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
      if (broker) return '';
      if (!F.symbol.trim()) return 'Il manque le symbole';
      if (!edit) { if (!(parseNum(F.qty) > 0)) return 'Il manque la quantité'; if (!(toCents(F.price) > 0)) return 'Il manque le prix'; if (!F.date) return 'Il manque la date'; }
      return '';
    }, function () {
      if (broker) return call('PUT', '/api/trade2/positions/' + pos.id, { country: F.country.trim() || null }).then(function () { return null; });
      var data = { symbol: F.symbol.trim(), name: F.name.trim() || undefined, sector: F.sector.trim() || undefined, country: F.country.trim() || undefined, accountType: F.account };
      if (edit) return call('PUT', '/api/trade2/positions/' + pos.id, data).then(function () { return null; });
      return call('POST', '/api/trade2/positions', data).then(function (made) {
        return call('POST', '/api/trade2/positions/' + made.id + '/purchases', { date: F.date, quantity: parseNum(F.qty), priceCents: toCents(F.price) }).catch(function (e) {
          return call('DELETE', '/api/trade2/positions/' + made.id).catch(function () {}).then(function () { throw e; });
        });
      });
    });
    return holder.m;
  }
  // ---------- import d'un fichier CSV (positions et achats) : lu dans l'appareil, aperçu serveur sans écriture, puis tout ou rien ; le fichier n'est jamais conservé ----------
  function openImport() {
    var m = popup('Importer un fichier CSV', 't2Form'), fields = el('div', 't2Fields'), msg = el('p', 't2Msg err'), ok = btn('cmpBtn cmpBtnInactif', 'Importer'), text = null, busy = false, done = '';
    msg.setAttribute('role', 'alert'); ok.disabled = true;
    var inp = el('input'); inp.type = 'file'; inp.accept = '.csv,text/csv,text/plain'; inp.hidden = true; inp.setAttribute('aria-hidden', 'true'); inp.tabIndex = -1;
    var pick = btn('cmpBtn cmpBtnIdle', 'Choisir un fichier', function () { inp.click(); });
    var result = el('div', 't2Fields');
    m.body.appendChild(fields); m.body.appendChild(msg); m.body.appendChild(ok);
    fields.appendChild(el('p', 't2Note', 'Une ligne par achat. En-tête attendu :'));
    fields.appendChild(el('p', 't2Note', 'symbole;quantité;prix;devise;date d’achat;type de compte;secteur;pays'));
    fields.appendChild(el('p', 't2Note', 'Prix par titre. Devise : CAD ou USD. Date : AAAA-MM-JJ. Compte : CELI, REER, CELIAPP ou AUTRE. Secteur et pays facultatifs (le pays est celui que vous indiquez, jamais déduit). Séparateur ; ou ,'));
    fields.appendChild(el('p', 't2Note', 'Le fichier est lu dans votre appareil, vérifié, puis oublié : il n’est pas conservé.'));
    fields.appendChild(pick); fields.appendChild(inp); fields.appendChild(result);
    function setOk(on) { ok.disabled = !on || busy; ok.classList.toggle('cmpBtnInactif', ok.disabled); }
    function showErr(e) { msg.textContent = e.message; }
    function paint(d) {
      result.textContent = '';
      var sum = d.purchases + (d.purchases > 1 ? ' achats' : ' achat') + ' dans ' + d.positions + (d.positions > 1 ? ' nouvelles positions' : ' nouvelle position');
      if (d.positions === 0 && d.purchases > 0) sum = d.purchases + (d.purchases > 1 ? ' achats à ajouter' : ' achat à ajouter') + ' à vos positions';
      result.appendChild(el('p', 'cmpBlockTitle', d.errorsCount ? 'Aperçu : à corriger' : 'Aperçu'));
      result.appendChild(el('p', 't2Note', d.errorsCount ? 'Rien ne sera importé tant que le fichier contient des erreurs.' : sum + '.'));
      if (d.ignored) result.appendChild(el('p', 't2Note', d.ignored + (d.ignored > 1 ? ' lignes déjà enregistrées seront ignorées.' : ' ligne déjà enregistrée sera ignorée.')));
      if (!d.errorsCount && !d.purchases) result.appendChild(el('p', 't2Note', 'Il n’y a rien de nouveau à importer.'));
      if (d.errorsCount) {
        var le = el('div', 't2List cmpGlass');
        d.errors.forEach(function (x) { le.appendChild(row(x.line ? 'Ligne ' + x.line : 'Fichier', x.message)); });
        result.appendChild(le);
        if (d.errorsCount > d.errors.length) result.appendChild(el('p', 't2Note', '… et ' + (d.errorsCount - d.errors.length) + ' autres erreurs.'));
      }
      if (d.rows.length) {
        var l = el('div', 't2List cmpGlass');
        d.rows.forEach(function (r) { l.appendChild(row(r.symbol + ' · ' + qty(r.quantity), dateLong(r.date) + ' · ' + accountLabel(r.accountType) + (r.currency === 'USD' ? ' · USD converti' : ''), money2(r.priceCents), r.status === 'duplicate' ? 'Déjà enregistré' : null)); });
        result.appendChild(l);
        if (d.lines > d.rowsShown) result.appendChild(el('p', 't2Note', 'Les ' + d.rowsShown + ' premières lignes valides sont affichées sur ' + d.lines + '.'));
      }
      setOk(d.ok);
    }
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
      msg.textContent = ''; result.textContent = ''; setOk(false);
      if (f.size > 1000000) { msg.textContent = 'Fichier trop volumineux : 1 Mo au plus.'; return; }
      busy = true; pick.disabled = true;
      f.text().then(function (txt) { text = txt; return call('POST', '/api/trade2/import/preview', { text: txt }); }).then(function (d) { busy = false; pick.disabled = false; paint(d); }, function (e) {
        busy = false; pick.disabled = false; text = null; showErr(e);
      });
    });
    ok.addEventListener('click', function () {
      if (!text) return;
      busy = true; setOk(false); pick.disabled = true; msg.textContent = '';
      call('POST', '/api/trade2/import/commit', { text: text }).then(function (d) {
        text = null; done = d.purchases + (d.purchases > 1 ? ' achats importés.' : ' achat importé.');
        fields.textContent = ''; var f = el('p', 't2Msg', done); f.setAttribute('role', 'status'); fields.appendChild(f);
        ok.textContent = 'Fermer'; ok.disabled = false; ok.classList.remove('cmpBtnInactif'); busy = false;
        ok.onclick = function () { m.close(); };
        return refresh2();
      }, function (e) {
        busy = false; pick.disabled = false; showErr(e);
        if (e.data && e.data.errors) paint({ ok: false, errorsCount: e.data.errorsCount, errors: e.data.errors, rows: [], positions: 0, purchases: 0, ignored: 0, lines: 0, rowsShown: 0 }); else setOk(true);
      });
    });
    TMT.ui.dockEnregistrer(ok, m.veil);
    return m;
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

  // ---------- dividendes et frais payés (faits seulement : montants reçus ou payés, jamais de jugement ni de comparaison) ----------
  function sourceLabel(r) { return r.source === 'questrade' ? 'Questrade' : 'Saisi à la main'; }
  function lineRow(r, title, onEdit, onRemove, removeLabel) {
    var sub = dateLong(r.date) + ' · ' + sourceLabel(r), end = r.currency === 'USD' ? (r.cadCents != null ? money2(r.cadCents) : '—') : money2(r.amountCents);
    var rr = row(title, sub, end, r.currency === 'USD' ? money2(r.amountCents).replace(NB + '$', NB + '$ US') : null, null, r.source === 'manual' ? onEdit : null, true);
    var w = el('div', 't2PurchaseRow cmpSepRow'); rr.classList.remove('cmpSepRow'); w.appendChild(rr);
    if (r.source === 'manual') w.appendChild(TMT.ui.removeBtn(onRemove, removeLabel));
    else { var ph = TMT.ui.removeBtn(function () {}, ''); ph.classList.add('t2NoRemove'); ph.disabled = true; ph.tabIndex = -1; ph.setAttribute('aria-hidden', 'true'); w.appendChild(ph); } // ligne du courtier (lecture seule) : même colonne que les lignes saisies, sans bouton, pour aligner les montants
    return w;
  }
  function removeLine(url, what) {
    TMT.ui.confirm(what, { ok: 'Supprimer', danger: true }).then(function (yes) {
      if (!yes) return;
      call('DELETE', url).then(function () { return refresh2(); }, function (e) { flash(e.message, true); });
    });
  }
  function yearGroup(year, totalCents, lines) {
    var g = el('div', 't2Group'), h = el('div', 't2Head'); h.appendChild(el('p', 'cmpBlockTitle', year + ' · ' + money2(totalCents))); g.appendChild(h);
    var l = el('div', 't2List cmpGlass'); lines.forEach(function (x) { l.appendChild(x); }); g.appendChild(l); return g;
  }
  function openDividends() {
    var m = popup('Dividendes'), D = null, failed = '';
    function paint() {
      m.body.textContent = '';
      if (failed) { m.body.appendChild(el('p', 't2Msg err', failed)); return; }
      if (!D) { m.body.appendChild(el('p', 't2Note', 'Chargement…')); return; }
      var box = el('div', 't2Total cmpGlass'); box.appendChild(el('small', null, 'Total reçu')); box.appendChild(el('b', null, money2(D.totalCents))); m.body.appendChild(box);
      if (!D.dividends.length && !D.announced.length) m.body.appendChild(el('p', 't2Empty', 'Aucun dividende enregistré.'));
      D.byYear.forEach(function (y) {
        var rows = D.dividends.filter(function (r) { return String(r.date).slice(0, 4) === String(y.year); }).map(function (r) {
          return lineRow(r, r.symbol, function () { openDividendForm(r); }, function () { removeLine('/api/trade2/dividends/' + r.id, 'Supprimer le dividende de ' + r.symbol + ' du ' + dateLong(r.date) + ' ?'); }, 'Supprimer le dividende de ' + r.symbol);
        });
        if (rows.length) m.body.appendChild(yearGroup(y.year, y.totalCents, rows));
      });
      if (D.announced.length) {
        var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', 'Versements annoncés')); var l = el('div', 't2List cmpGlass');
        D.announced.forEach(function (r) {
          l.appendChild(lineRow(r, r.symbol, function () { openDividendForm(r); }, function () { removeLine('/api/trade2/dividends/' + r.id, 'Supprimer le versement annoncé de ' + r.symbol + ' ?'); }, 'Supprimer le versement annoncé de ' + r.symbol));
        });
        g.appendChild(l); g.appendChild(el('p', 't2Note', 'Ces versements sont saisis par vous. Ils ne sont pas comptés dans le total.')); m.body.appendChild(g);
      }
      m.body.appendChild(TMT.ui.addBtn('Ajouter un dividende', function () { openDividendForm(null); }));
      m.body.appendChild(el('p', 't2Note', 'Les montants en dollars US sont convertis en dollars canadiens au taux de la Banque du Canada de la date du versement. Les versements lus chez Questrade sont en lecture seule.'));
    }
    m.render = function () { call('GET', '/api/trade2/dividends').then(function (d) { D = d; failed = ''; paint(); }, function (e) { failed = e.message; paint(); }); };
    paint(); m.render();
  }
  function openDividendForm(r) {
    var edit = !!r, F = { symbol: edit ? r.symbol : '', date: edit ? r.date : todayIso(), amount: edit ? plain(r.amountCents / 100) : '', currency: edit ? r.currency : 'CAD', rate: edit && r.currency === 'USD' && r.fxRate ? plain(r.fxRate) : '' }, rateBox = null;
    return formWindow(edit ? 'Modifier le dividende' : 'Nouveau dividende', function (box, refresh) {
      var s = input(F.symbol, 'XEQT', null, 20); s.setAttribute('autocapitalize', 'characters'); s.addEventListener('input', function () { F.symbol = s.value; refresh(); }); box.appendChild(field('Symbole', s));
      var di = el('input'); di.type = 'date'; di.value = F.date; di.setAttribute('aria-label', 'Date du versement'); di.addEventListener('input', function () { F.date = di.value; refresh(); }); box.appendChild(field('Date du versement', di));
      var a = input(F.amount, '0,00', 'decimal', 20); a.addEventListener('input', function () { F.amount = a.value; refresh(); }); box.appendChild(field('Montant', a));
      box.appendChild(pick('Devise', [['CAD', 'Dollars canadiens'], ['USD', 'Dollars US']], function () { return F.currency; }, function (v) { F.currency = v; refresh(); }));
      rateBox = el('div'); rateBox.hidden = true;
      var t = input(F.rate, '1,3500', 'decimal', 10); t.addEventListener('input', function () { F.rate = t.value; refresh(); }); rateBox.appendChild(field('Taux de change (facultatif)', t));
      rateBox.appendChild(el('p', 't2Note', 'Le taux n’a pas pu être trouvé pour cette date. Indiquez-le vous-même (dollars canadiens pour 1 dollar US).')); box.appendChild(rateBox);
      if (edit && F.rate) rateBox.hidden = false;
      box.appendChild(el('p', 't2Note', 'Une date à venir crée un versement annoncé : il n’est pas compté dans le total.'));
    }, 'Enregistrer', function () {
      if (!F.symbol.trim()) return 'Il manque le symbole'; if (!F.date) return 'Il manque la date'; if (!(toCents(F.amount) > 0)) return 'Il manque le montant';
      if (F.currency === 'USD' && F.rate.trim() && !(parseNum(F.rate) > 0)) return 'Le taux est invalide'; return '';
    }, function () {
      var data = { symbol: F.symbol.trim(), payDate: F.date, amountCents: toCents(F.amount), currency: F.currency };
      if (F.currency === 'USD' && F.rate.trim()) data.fxRate = parseNum(F.rate);
      var p = edit ? call('PUT', '/api/trade2/dividends/' + r.id, data) : call('POST', '/api/trade2/dividends', data);
      return p.catch(function (e) { if (e.data && e.data.code === 'fx_unavailable' && rateBox) rateBox.hidden = false; throw e; });
    });
  }
  // ---------- projection (hypothèses saisies par l'utilisateur : aucune valeur préremplie ; calcul fondé uniquement sur elles, jamais une prévision) ----------
  function openProjection() {
    var m = popup('Projection'), D = null, failed = '';
    function paint() {
      m.body.textContent = '';
      if (failed) { m.body.appendChild(el('p', 't2Msg err', failed)); return; }
      if (!D) { m.body.appendChild(el('p', 't2Note', 'Chargement…')); return; }
      if (!D.assumptions) {
        m.body.appendChild(el('p', 't2Empty', 'Saisissez vos hypothèses pour voir la projection.'));
        m.body.appendChild(btn('cmpBtn', 'Saisir mes hypothèses', function () { openProjectionForm(null); })); return;
      }
      var a = D.assumptions, r = D.result, box = el('div', 't2Total cmpGlass');
      box.appendChild(el('small', null, 'Montant projeté dans ' + a.years + NB + (a.years > 1 ? 'ans' : 'an')));
      box.appendChild(el('b', null, r.tooLarge ? 'Trop élevé pour être affiché' : money(r.finalCents))); m.body.appendChild(box);
      var l = el('div', 't2List cmpGlass');
      l.appendChild(row('Valeur de départ', 'Votre portefeuille Trade aujourd’hui', money(r.startCents)));
      l.appendChild(row('Cotisations totales', a.years * 12 + ' versements mensuels', money(r.contributionsCents)));
      if (!r.tooLarge) l.appendChild(row('Croissance supposée', 'Selon votre rendement annuel', signed(r.growthCents)));
      m.body.appendChild(l);
      var h = el('div', 't2List cmpGlass'); h.appendChild(row('Mes hypothèses', share(a.returnPct) + ' par an · ' + money2(a.monthlyCents) + ' par mois · ' + a.years + NB + (a.years > 1 ? 'ans' : 'an'), null, null, null, function () { openProjectionForm(a); })); m.body.appendChild(h);
      m.body.appendChild(el('p', 't2Note', D.note));
      m.body.appendChild(btn('cmpBtn cmpBtnIdle', 'Effacer mes hypothèses', function () {
        TMT.ui.confirm('Effacer vos hypothèses de projection ?', { ok: 'Effacer', danger: true }).then(function (yes) {
          if (!yes) return;
          call('DELETE', '/api/trade2/projection').then(function () { m.render(); }, function (e) { failed = e.message; paint(); });
        });
      }));
    }
    m.render = function () { call('GET', '/api/trade2/projection').then(function (d) { D = d; failed = ''; paint(); }, function (e) { failed = e.message; paint(); }); };
    paint(); m.render();
  }
  function openProjectionForm(a) {
    var F = { ret: a ? plain(a.returnPct) : '', monthly: a ? plain(a.monthlyCents / 100) : '', years: a ? String(a.years) : '' };
    return formWindow('Mes hypothèses', function (box, refresh) {
      var r = input(F.ret, '', 'decimal', 8); r.addEventListener('input', function () { F.ret = r.value; refresh(); }); box.appendChild(field('Rendement annuel (%)', r));
      var c = input(F.monthly, '', 'decimal', 12); c.addEventListener('input', function () { F.monthly = c.value; refresh(); }); box.appendChild(field('Cotisation mensuelle ($, 0 si aucune)', c));
      var y = input(F.years, '', 'numeric', 3); y.addEventListener('input', function () { F.years = y.value; refresh(); }); box.appendChild(field('Horizon (années)', y));
      box.appendChild(el('p', 't2Note', 'Ces valeurs sont les vôtres : Trade n’en propose aucune. Rendement de ' + MINUS + '50 à 100 %, cotisation de 0 à 1 000 000 $, horizon de 1 à 80 ans.'));
    }, 'Enregistrer', function () {
      if (!F.ret.trim()) return 'Il manque le rendement'; if (!F.monthly.trim()) return 'Il manque la cotisation'; if (!F.years.trim()) return 'Il manque l’horizon';
      var r = parseNum(F.ret), c = parseNum(F.monthly), y = parseNum(F.years);
      if (!(r >= -50 && r <= 100)) return 'Le rendement est invalide'; if (!(c >= 0 && c <= 1000000)) return 'La cotisation est invalide'; if (!(y >= 1 && y <= 80 && y === Math.floor(y))) return 'L’horizon est invalide'; return '';
    }, function () {
      return call('PUT', '/api/trade2/projection', { returnPct: Math.round(parseNum(F.ret) * 100) / 100, monthlyCents: Math.round(parseNum(F.monthly) * 100), years: parseNum(F.years) });
    });
  }
  function openTargets(by) {
    var cur = S.targets && S.targets[by] ? S.targets[by] : { targets: [] }, names = [], vals = {}, totalEl = null, nameIn = null, listBox = null, refreshFn = null;
    function addName(label) { var n = normLabel(label); if (!n) return; for (var i = 0; i < names.length; i++) if (normLabel(names[i]) === n) return; names.push(label.replace(/\s+/g, ' ').trim()); }
    ((S.alloc[by] && S.alloc[by].groups) || []).forEach(function (g) { addName(g.label); });
    cur.targets.forEach(function (t) { addName(t.label); vals[normLabel(t.label)] = plain(t.pct); });
    function entries() { var out = [], bad = false; names.forEach(function (n) { var v = vals[normLabel(n)]; if (v == null || !String(v).trim()) return; var p = parseNum(v); if (!(p >= 0 && p <= 100)) bad = true; else out.push({ label: n, pct: Math.round(p * 100) / 100 }); }); return { list: out, bad: bad }; }
    function paintTotal() { var e = entries(); totalEl.textContent = 'Total des cibles : ' + share(e.list.reduce(function (t, x) { return t + x.pct; }, 0)); }
    function paintList() {
      listBox.textContent = '';
      names.forEach(function (n) {
        var i = input(vals[normLabel(n)] || '', '', 'decimal', 6); i.addEventListener('input', function () { vals[normLabel(n)] = i.value; paintTotal(); if (refreshFn) refreshFn(); });
        listBox.appendChild(field(n + ' (%)', i));
      });
    }
    var w = formWindow('Cibles · ' + (BY_ALLOC.filter(function (b) { return b[0] === by; })[0] || ['', ''])[1], function (box, refresh) {
      refreshFn = refresh; listBox = el('div', 't2Fields'); box.appendChild(listBox);
      nameIn = input('', 'Nom de la catégorie', null, 40); var add = btn('cmpBtn cmpBtnIdle', 'Ajouter une catégorie', function () { if (!nameIn.value.trim()) return; addName(nameIn.value); nameIn.value = ''; paintList(); });
      box.appendChild(field('Autre catégorie', nameIn)); box.appendChild(add);
      totalEl = el('p', 't2Note'); totalEl.setAttribute('role', 'status'); box.appendChild(totalEl);
      box.appendChild(el('p', 't2Note', 'Ces cibles sont les vôtres : Trade n’en propose aucune. Elles servent seulement à afficher l’écart avec votre répartition réelle.'));
      paintList(); paintTotal();
    }, 'Enregistrer', function () { var e = entries(); if (e.bad) return 'Un pourcentage est invalide'; return e.list.length ? '' : 'Il manque une cible'; }, function () {
      return call('PUT', '/api/trade2/targets?by=' + by, { targets: entries().list });
    });
    if (cur.targets.length) {
      var rm = btn('cmpBtn cmpBtnIdle', 'Effacer mes cibles', function () {
        TMT.ui.confirm('Effacer vos cibles de cette vue ?', { ok: 'Effacer', danger: true }).then(function (yes) {
          if (!yes) return;
          call('DELETE', '/api/trade2/targets?by=' + by).then(function () { w.close(); return refresh2(); }, function (e) { flash(e.message, true); });
        });
      });
      w.body.appendChild(rm);
    }
    return w;
  }
  function openFees() {
    var m = popup('Frais payés'), D = null, failed = '';
    function paint() {
      m.body.textContent = '';
      if (failed) { m.body.appendChild(el('p', 't2Msg err', failed)); return; }
      if (!D) { m.body.appendChild(el('p', 't2Note', 'Chargement…')); return; }
      if (!D.fees.length) m.body.appendChild(el('p', 't2Empty', 'Aucun frais enregistré.'));
      D.byYear.forEach(function (y) {
        var rows = D.fees.filter(function (r) { return String(r.date).slice(0, 4) === String(y.year); }).map(function (r) {
          return lineRow(r, r.category, function () { openFeeForm(r); }, function () { removeLine('/api/trade2/fees/' + r.id, 'Supprimer les frais du ' + dateLong(r.date) + ' ?'); }, 'Supprimer les frais du ' + dateLong(r.date));
        });
        m.body.appendChild(yearGroup(y.year, y.totalCents, rows));
      });
      m.body.appendChild(TMT.ui.addBtn('Ajouter des frais', function () { openFeeForm(null); }));
      m.body.appendChild(el('p', 't2Note', 'Ce sont les frais que vous avez payés, en dollars canadiens. Les frais lus chez Questrade sont en lecture seule.'));
    }
    m.render = function () { call('GET', '/api/trade2/fees').then(function (d) { D = d; failed = ''; paint(); }, function (e) { failed = e.message; paint(); }); };
    paint(); m.render();
  }
  function openFeeForm(r) {
    var edit = !!r, F = { date: edit ? r.date : todayIso(), amount: edit ? plain(r.amountCents / 100) : '', currency: edit ? r.currency : 'CAD', cat: edit ? r.category : '', rate: edit && r.currency === 'USD' && r.fxRate ? plain(r.fxRate) : '' }, rateBox = null;
    return formWindow(edit ? 'Modifier les frais' : 'Nouveaux frais', function (box, refresh) {
      var di = el('input'); di.type = 'date'; di.value = F.date; di.max = todayIso(); di.setAttribute('aria-label', 'Date'); di.addEventListener('input', function () { F.date = di.value; refresh(); }); box.appendChild(field('Date', di));
      var a = input(F.amount, '0,00', 'decimal', 20); a.addEventListener('input', function () { F.amount = a.value; refresh(); }); box.appendChild(field('Montant', a));
      box.appendChild(pick('Devise', [['CAD', 'Dollars canadiens'], ['USD', 'Dollars US']], function () { return F.currency; }, function (v) { F.currency = v; refresh(); }));
      var c = input(F.cat, 'commission, change, autre…', null, 30); c.addEventListener('input', function () { F.cat = c.value; refresh(); }); box.appendChild(field('Catégorie (facultatif)', c));
      rateBox = el('div'); rateBox.hidden = true;
      var t = input(F.rate, '1,3500', 'decimal', 10); t.addEventListener('input', function () { F.rate = t.value; refresh(); }); rateBox.appendChild(field('Taux de change (facultatif)', t));
      rateBox.appendChild(el('p', 't2Note', 'Le taux n’a pas pu être trouvé pour cette date. Indiquez-le vous-même (dollars canadiens pour 1 dollar US).')); box.appendChild(rateBox);
      if (edit && F.rate) rateBox.hidden = false;
    }, 'Enregistrer', function () {
      if (!F.date) return 'Il manque la date'; if (!(toCents(F.amount) > 0)) return 'Il manque le montant';
      if (F.currency === 'USD' && F.rate.trim() && !(parseNum(F.rate) > 0)) return 'Le taux est invalide'; return '';
    }, function () {
      var data = { date: F.date, amountCents: toCents(F.amount), currency: F.currency, category: F.cat.trim() || 'autre' };
      if (F.currency === 'USD' && F.rate.trim()) data.fxRate = parseNum(F.rate);
      var p = edit ? call('PUT', '/api/trade2/fees/' + r.id, data) : call('POST', '/api/trade2/fees', data);
      return p.catch(function (e) { if (e.data && e.data.code === 'fx_unavailable' && rateBox) rateBox.hidden = false; throw e; });
    });
  }

  // ---------- alertes (lot 5) : seuils fixés par l'utilisateur, aucun proposé ni prérempli ; le message ne dit que le nom du seuil, la valeur constatée et la date ----------
  function alertSub(a) { return (a.enabled ? 'Activée' : 'Désactivée') + (a.lastTriggeredAt ? ' · atteinte ' + whenLabel(a.lastTriggeredAt).toLowerCase() : ''); }
  function openAlerts() {
    var m = popup('Alertes'), D = null, failed = '', busy = false;
    function notifNote() {
      var ok = typeof Notification !== 'undefined' && Notification.permission === 'granted';
      return ok ? null : el('p', 't2Note', 'Les notifications ne sont pas autorisées sur cet appareil : vous ne recevrez pas les alertes.');
    }
    function globalSwitch() {
      var l = el('div', 't2List cmpGlass'), sw = el('label', 't2Row cmpSepRow t2Switch'), mm = el('span', 't2Main');
      mm.appendChild(el('b', null, 'Alertes')); mm.appendChild(el('span', null, S.alerts ? 'Activées' : 'Désactivées'));
      var tg = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = S.alerts; cb.disabled = busy; cb.setAttribute('role', 'switch'); cb.setAttribute('aria-label', 'Alertes');
      tg.appendChild(cb); tg.appendChild(el('span', 'toggleSwitchTrack')); sw.appendChild(mm); sw.appendChild(tg); l.appendChild(sw);
      cb.addEventListener('change', function () {
        if (busy) return; busy = true; cb.disabled = true;
        call('PUT', '/api/trade2/prefs', { alertsEnabled: cb.checked }).then(function (r) { S.alerts = !!(r && r.alertsEnabled); busy = false; render(); paint(); }, function (e) { busy = false; failed = e.message; cb.checked = S.alerts; paint(); });
      });
      return l;
    }
    function paint() {
      m.body.textContent = '';
      m.body.appendChild(globalSwitch());
      m.body.appendChild(el('p', 't2Note', 'Vous choisissez vous-même chaque seuil. Trade n’en propose aucun et ne donne aucun conseil.'));
      var nn = notifNote(); if (nn) m.body.appendChild(nn);
      if (failed) { var f = el('p', 't2Msg err', failed); f.setAttribute('role', 'alert'); m.body.appendChild(f); }
      if (!D) { if (!failed) m.body.appendChild(el('p', 't2Note', 'Chargement…')); return; }
      if (!D.alerts.length) m.body.appendChild(el('p', 't2Empty', 'Aucune alerte pour l’instant.'));
      else {
        var l = el('div', 't2List cmpGlass');
        D.alerts.forEach(function (a) {
          var w = el('div', 't2PurchaseRow cmpSepRow'), rr = row(a.name, alertSub(a), null, null, null, function () { openAlertForm(a); }, true);
          rr.classList.remove('cmpSepRow'); w.appendChild(rr);
          var tg = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = a.enabled; cb.setAttribute('role', 'switch'); cb.setAttribute('aria-label', 'Activer l’alerte ' + a.name);
          tg.appendChild(cb); tg.appendChild(el('span', 'toggleSwitchTrack')); w.appendChild(tg);
          cb.addEventListener('change', function () {
            cb.disabled = true;
            call('PUT', '/api/trade2/alerts/' + a.id, { enabled: cb.checked }).then(function () { m.render(); }, function (e) { failed = e.message; cb.checked = a.enabled; cb.disabled = false; paint(); });
          });
          l.appendChild(w);
        });
        m.body.appendChild(l);
      }
      if (D.alerts.length < D.max) m.body.appendChild(TMT.ui.addBtn('Ajouter une alerte', function () { openAlertForm(null); }));
    }
    m.render = function () { call('GET', '/api/trade2/alerts').then(function (d) { D = d; failed = ''; paint(); }, function (e) { failed = e.message; paint(); }); };
    paint(); m.render();
  }
  function openAlertForm(a) {
    var edit = !!a, F = { kind: edit ? a.kind : 'allocation', by: edit && a.by ? a.by : 'sector', cat: edit && a.category ? a.category : '', op: edit ? a.op : 'above', thr: edit ? (a.kind === 'value' ? plain(a.thresholdCents / 100) : plain(a.thresholdPct)) : '', label: edit && a.label ? a.label : '' };
    var dyn = null, refreshFn = null;
    function thrValid() { var n = parseNum(F.thr); if (!F.thr.trim() || !(n >= 0)) return false; return F.kind === 'value' ? n <= 1000000000 : (n <= 100 && Math.abs(n * 10 - Math.round(n * 10)) < 1e-9); }
    function paintDyn() {
      dyn.textContent = '';
      if (F.kind === 'allocation') {
        dyn.appendChild(pick('Vue', BY_ALLOC, function () { return F.by; }, function (v) { F.by = v; F.cat = ''; paintDyn(); refreshFn(); }));
        var names = ((S.alloc[F.by] && S.alloc[F.by].groups) || []).map(function (g) { return [g.label, g.label]; });
        var ci = input(F.cat, 'Nom de la catégorie', null, 40); ci.addEventListener('input', function () { F.cat = ci.value; refreshFn(); });
        if (names.length) dyn.appendChild(pick('Catégories présentes', [['', 'Choisir dans la liste']].concat(names), function () { for (var i = 0; i < names.length; i++) if (normLabel(names[i][0]) === normLabel(F.cat)) return names[i][0]; return ''; }, function (v) { F.cat = v; ci.value = v; refreshFn(); }));
        dyn.appendChild(field(names.length ? 'Ou saisissez une catégorie' : 'Catégorie', ci));
      }
      dyn.appendChild(seg('Sens', [['above', 'Plus de'], ['below', 'Moins de']], function () { return F.op; }, function (v) { F.op = v; refreshFn(); }));
      var ti = input(F.thr, '', 'decimal', 14); ti.addEventListener('input', function () { F.thr = ti.value; refreshFn(); });
      dyn.appendChild(field(F.kind === 'value' ? 'Seuil ($)' : 'Seuil (%)', ti));
    }
    var w = formWindow(edit ? 'Modifier l’alerte' : 'Nouvelle alerte', function (box, refresh) {
      refreshFn = refresh;
      box.appendChild(seg('Type', [['allocation', 'Répartition'], ['value', 'Valeur totale']], function () { return F.kind; }, function (v) { if (F.kind !== v) { F.kind = v; F.thr = ''; paintDyn(); refresh(); } }));
      dyn = el('div', 't2Fields'); box.appendChild(dyn);
      var ni = input(F.label, '', null, 40); ni.addEventListener('input', function () { F.label = ni.value; refresh(); }); box.appendChild(field('Nom (facultatif)', ni));
      box.appendChild(el('p', 't2Note', 'Ce seuil est le vôtre : Trade n’en propose aucun. Une alerte est créée désactivée ; vous l’activez vous-même. Elle ne vous prévient qu’une fois chaque fois que le seuil est atteint.'));
      paintDyn();
    }, 'Enregistrer', function () {
      if (F.kind === 'allocation' && !F.cat.trim()) return 'Il manque la catégorie';
      if (!F.thr.trim()) return 'Il manque le seuil';
      if (!thrValid()) return 'Le seuil est invalide';
      var lb = F.label.replace(/\s+/g, ' ').trim(); if (lb && (lb.length < 2 || lb.length > 40)) return 'Le nom est invalide (2 à 40 caractères)';
      return '';
    }, function () {
      var n = parseNum(F.thr), lb = F.label.replace(/\s+/g, ' ').trim() || null;
      var data = F.kind === 'value' ? { kind: 'value', op: F.op, thresholdCents: Math.round(n * 100), label: lb } : { kind: 'allocation', by: F.by, category: F.cat.replace(/\s+/g, ' ').trim(), op: F.op, thresholdPct: Math.round(n * 10) / 10, label: lb };
      return edit ? call('PUT', '/api/trade2/alerts/' + a.id, data) : call('POST', '/api/trade2/alerts', data);
    });
    if (edit) {
      w.body.appendChild(btn('cmpBtn cmpBtnIdle', 'Supprimer cette alerte', function () {
        TMT.ui.confirm('Supprimer cette alerte ?', { ok: 'Supprimer', danger: true }).then(function (yes) {
          if (!yes) return;
          call('DELETE', '/api/trade2/alerts/' + a.id).then(function () { w.close(); return refresh2(); }, function (e) { flash(e.message, true); });
        });
      }));
    }
    return w;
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
      l.appendChild(row('Synchronisation', (S.autoSync ? 'Automatique chaque jour · ' : '') + (S.broker.lastSyncAt ? 'Dernière : ' + whenLabel(S.broker.lastSyncAt) : 'Jamais synchronisé'), null, null, null, openSync));
      l.appendChild(row('Alertes', S.alerts ? 'Activées' : 'Désactivées', null, null, null, openAlerts));
      l.appendChild(row('Partage', (S.compare ? 'Comparaison avec des experts : activée' : 'Comparaison avec des experts : désactivée') + (S.mine && S.mine.enabled ? ' · Mode expert actif' : ''), null, null, null, openShare));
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
  // ---------- Autres investissements (lot 6b) : mêmes données que Patrimoine (patrimoine_accounts), via /api/patrimoine ----------
  var OTHER_TYPES = [['cash', 'Cash liquide'], ['or', 'Or ou argent physique'], ['pieces', 'Achat physique'], ['crypto', 'Crypto'], ['actions', 'Actions'], ['invest', 'Placement'], ['autre', 'Autre']];
  function otherLabel(k) { for (var i = 0; i < OTHER_TYPES.length; i++) if (OTHER_TYPES[i][0] === k) return OTHER_TYPES[i][1]; return 'Autre'; }
  function isOtherKind(k) { for (var i = 0; i < OTHER_TYPES.length; i++) if (OTHER_TYPES[i][0] === k) return true; return false; }
  function openOthers() {
    var m = popup('Autres investissements'), items = null, err = '';
    m.render = function () {
      call('GET', '/api/patrimoine/summary').then(function (d) { items = (d.accounts || []).filter(function (a) { return isOtherKind(a.kind) && a.source !== 'trade2'; }); /* la ligne « Trade (courtier) » (source trade2) reflète le portefeuille courtier : jamais comptée deux fois */ err = ''; paint(); }, function (e) { items = null; err = e.message; paint(); });
    };
    function paint() {
      m.body.textContent = '';
      if (err) { m.body.appendChild(errBox({ message: err }, function () { m.render(); })); return; }
      if (!items) { m.body.appendChild(el('p', 't2Loading', 'Chargement…')); return; }
      var total = items.reduce(function (t, a) { return t + a.valueCents; }, 0);
      if (!items.length) {
        m.body.appendChild(el('p', 't2Empty', 'Aucun autre investissement pour l’instant.'));
        m.body.appendChild(el('p', 't2Note', 'Cash, or, achats physiques, crypto : saisissez-les à la main pour les compter dans votre total.'));
      } else {
        var box = el('div', 't2Total cmpGlass'); box.appendChild(el('small', null, 'Total des autres investissements')); box.appendChild(el('b', null, money(total))); m.body.appendChild(box);
        var l = el('div', 't2List cmpGlass');
        items.forEach(function (o) {
          var sub = otherLabel(o.kind) + (o.qty ? ' · ' + String(o.qty).replace('.', ',') : '') + (o.valueUpdatedAt ? ' · mis à jour le ' + dateLong(o.valueUpdatedAt) : '');
          l.appendChild(row(o.name, sub, money(o.valueCents), null, null, function () { openOtherForm(o); }));
        });
        m.body.appendChild(l);
      }
      m.body.appendChild(TMT.ui.addBtn('Ajouter un investissement', function () { openOtherForm(null); }));
      m.body.appendChild(el('p', 't2Note', 'Vous mettez la valeur à jour vous-même : elle ne change pas toute seule. Ce sont les mêmes données que dans Patrimoine (Capital) : une saisie faite ici apparaît là-bas, et inversement. Votre portefeuille courtier, lui, apparaît dans Patrimoine sous « Trade (courtier) » et n’est pas compté ici.'));
    }
    m.render();
  }
  function openOtherForm(o) {
    var edit = !!o, F = { kind: edit ? o.kind : 'cash', name: edit ? o.name : '', value: edit ? (o.valueCents / 100).toFixed(2).replace('.', ',') : '', qty: edit && o.qty ? String(o.qty).replace('.', ',') : '' };
    var holder = {};
    holder.m = formWindow(edit ? 'Modifier l’investissement' : 'Nouvel investissement', function (box, refresh) {
      function bind(key, i) { i.addEventListener('input', function () { F[key] = i.value; refresh(); }); return i; }
      box.appendChild(pick('Type', OTHER_TYPES, function () { return F.kind; }, function (v) { F.kind = v; refresh(); }));
      box.appendChild(field('Nom', bind('name', input(F.name, 'Pièces d’or Maple Leaf', null, 80))));
      box.appendChild(field('Valeur actuelle ($ CAD)', bind('value', input(F.value, '0,00', 'decimal', 20))));
      box.appendChild(field('Quantité (facultatif)', bind('qty', input(F.qty, '0', 'decimal', 20))));
      box.appendChild(el('p', 't2Note', 'Vous mettez cette valeur à jour vous-même, quand vous le souhaitez.'));
      if (edit) {
        var dr = el('div', 't2Danger'), dmsg = el('p', 't2Msg err'); dmsg.setAttribute('role', 'alert'); dr.appendChild(el('span', null, 'Supprimer cet investissement'));
        dr.appendChild(TMT.ui.removeBtn(function () {
          TMT.ui.confirm('Supprimer « ' + o.name + ' » ? Il disparaît aussi de Patrimoine (Capital).', { ok: 'Supprimer', danger: true }).then(function (yes) {
            if (!yes) return;
            call('DELETE', '/api/patrimoine/accounts/' + o.id).then(function () { holder.m.close(); return refresh2(); }, function (e) { dmsg.textContent = e.message; });
          });
        }, 'Supprimer l’investissement'));
        box.appendChild(dr); box.appendChild(dmsg);
      }
    }, 'Enregistrer', function () {
      if (!F.name.trim()) return 'Il manque le nom';
      if (!(toCents(F.value) > 0)) return 'Il manque la valeur';
      if (F.qty.trim() && !(parseNum(F.qty) > 0)) return 'La quantité est invalide';
      return '';
    }, function () {
      var data = { name: F.name.trim(), kind: F.kind, valueCents: toCents(F.value), qty: F.qty.trim() ? parseNum(F.qty) : null };
      return edit ? call('PUT', '/api/patrimoine/accounts/' + o.id, data) : call('POST', '/api/patrimoine/accounts', data);
    });
    return holder.m;
  }

  // ---------- Mes données (lot 6b) : ce que Trade conserve, export JSON, retraits qui existent déjà ----------
  function exportTrade() {
    return call('GET', '/api/trade2/export').then(function (d) {
      var a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })); a.download = 'trade-donnees-' + todayIso() + '.json';
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    });
  }
  function openData() {
    var m = popup('Mes données');
    var g1 = el('div', 't2Group'); g1.appendChild(el('p', 'cmpBlockTitle', 'Ce que Trade conserve'));
    var l1 = el('div', 't2List cmpGlass');
    [['Positions', 'Vos valeurs, saisies à la main ou venues de Questrade, avec leur compte.'],
     ['Achats', 'La date, la quantité et le prix de chaque achat.'],
     ['Prix saisis', 'Les prix que vous avez entrés à la main.'],
     ['Journal de synchronisation', 'La date et le résultat de chaque synchronisation, sans aucun jeton.'],
     ['Experts suivis', 'Les experts que vous suivez et la date de votre accord.'],
     ['Préférences', 'Votre choix de vous comparer ou non à des experts.'],
     ['Jeton Questrade', 'Chiffré, jamais affiché ni exporté ; il ne peut que lire vos comptes.']
    ].forEach(function (r) { l1.appendChild(row(r[0], r[1])); });
    g1.appendChild(l1); m.body.appendChild(g1);
    var ex = el('div', 't2Group'), msg = el('p', 't2Msg'), go = btn('cmpBtn', 'Exporter mes données Trade');
    msg.setAttribute('role', 'status');
    go.addEventListener('click', function () {
      go.disabled = true; go.classList.add('cmpBtnInactif'); msg.className = 't2Msg'; msg.textContent = '';
      exportTrade().then(function () { msg.textContent = 'Le fichier a été téléchargé.'; }, function (e) { msg.className = 't2Msg err'; msg.setAttribute('role', 'alert'); msg.textContent = e.message; }).then(function () { go.disabled = false; go.classList.remove('cmpBtnInactif'); });
    });
    ex.appendChild(go); ex.appendChild(msg);
    ex.appendChild(el('p', 't2Note', 'Un fichier JSON avec ces données et vos autres investissements. Il ne contient jamais le jeton Questrade ni le code d’un expert.'));
    m.body.appendChild(ex);
    var g2 = el('div', 't2Group'); g2.appendChild(el('p', 'cmpBlockTitle', 'Retirer des données'));
    var l2 = el('div', 't2List cmpGlass');
    l2.appendChild(row('Retirer Questrade', 'Supprime le jeton, les positions, les achats et les prix du courtier.', null, null, null, openBroker));
    l2.appendChild(row('Supprimer une position', 'Ouvrez une position, puis Modifier.', null, null, null, openAll));
    l2.appendChild(row('Supprimer un achat', 'Ouvrez une position, puis la croix rouge de l’achat.', null, null, null, openAll));
    l2.appendChild(row('Se retirer d’un expert', 'Dans Partage, « Se retirer ».', null, null, null, openShare));
    g2.appendChild(l2); m.body.appendChild(g2);
    m.body.appendChild(el('p', 't2Note', 'Vos saisies à la main sont conservées quand vous retirez Questrade.'));
    var g3 = el('div', 't2Group'); g3.appendChild(el('p', 'cmpBlockTitle', 'Tout supprimer'));
    g3.appendChild(btn('cmpBtn cmpBtnDanger', 'Supprimer toutes mes données Trade', function () { openEraseAll(); }));
    g3.appendChild(el('p', 't2Note', 'Suppression définitive de tout ce que Trade conserve. Exportez vos données d’abord.'));
    m.body.appendChild(g3);
  }

  // ---------- Suppression globale (irréversible, lot 8b) : (a) résumé, (b) saisie du mot SUPPRIMER. Texte : docs/trade/suppression-donnees-texte.md (proposé, à valider par Émilien avant staging). ----------
  var ERASE_WORD = 'SUPPRIMER';
  var ERASE_ROWS = [['positions', 'Positions'], ['purchases', 'Achats'], ['prices', 'Prix saisis'], ['snapshots', 'Historique quotidien', 0, 'Des autres investissements'], ['syncLog', 'Journal de synchronisation'], ['brokerToken', 'Jeton Questrade', 1],
    ['projection', 'Hypothèses de projection', 1], ['targets', 'Cibles de répartition'], ['alerts', 'Alertes'], ['preferences', 'Préférences', 1], ['expertSettings', 'Réglages du mode expert', 1], ['expertFollowers', 'Abonnés à votre mode expert'], ['followedExperts', 'Experts que vous suivez'], ['patrimoineLine', 'Ligne « Trade (courtier) »', 1, 'Dans Patrimoine']];
  function openEraseAll() {
    var m = popup('Supprimer mes données Trade'), sent = false;
    m.render = null;
    function stepA() {
      m.title.textContent = 'Supprimer mes données Trade'; m.card.setAttribute('aria-label', m.title.textContent);
      m.body.textContent = ''; m.body.appendChild(el('p', 't2Loading', 'Chargement…'));
      call('GET', '/api/trade2/data/summary').then(function (d) {
        if (!m.veil.isConnected) return; m.body.textContent = '';
        m.body.appendChild(el('p', 't2Note t2Para', 'Cette action est définitive. Elle efface toutes les données que Trade conserve à votre sujet, sans aucun moyen de les récupérer.'));
        var rows = ERASE_ROWS.filter(function (r) { return Number(d[r[0]]) > 0; });
        if (!rows.length) { m.body.appendChild(el('p', 't2Empty', 'Trade ne conserve aucune donnée à votre sujet pour l’instant.')); m.body.appendChild(btn('cmpBtn cmpBtnIdle', 'Fermer', function () { m.close(); })); return; }
        var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', 'Ce qui sera effacé')); var l = el('div', 't2List cmpGlass');
        rows.forEach(function (r) { l.appendChild(row(r[1], r[3] || null, r[2] ? 'Oui' : String(Number(d[r[0]])))); });
        g.appendChild(l); m.body.appendChild(g);
        var k = el('div', 't2Group'); k.appendChild(el('p', 'cmpBlockTitle', 'Ce qui reste'));
        k.appendChild(el('p', 't2Note t2Para', 'Vos autres investissements saisis dans Patrimoine et votre compte ne sont pas supprimés.')); m.body.appendChild(k);
        var ex = el('div', 't2Group'), msg = el('p', 't2Msg'), lk = btn('t2Link t2LinkStart', 'Exporter mes données Trade');
        msg.setAttribute('role', 'status');
        ex.appendChild(el('p', 't2Note t2Para', 'Exportez d’abord vos données : une fois supprimées, elles ne peuvent plus être exportées.'));
        lk.addEventListener('click', function () { lk.disabled = true; msg.className = 't2Msg'; msg.textContent = ''; exportTrade().then(function () { msg.textContent = 'Le fichier a été téléchargé.'; }, function (e) { msg.className = 't2Msg err'; msg.setAttribute('role', 'alert'); msg.textContent = e.message; }).then(function () { lk.disabled = false; }); });
        ex.appendChild(lk); ex.appendChild(msg); m.body.appendChild(ex);
        m.body.appendChild(btn('cmpBtn cmpBtnDanger', 'Continuer', stepB));
        m.body.appendChild(btn('cmpBtn cmpBtnIdle', 'Annuler', function () { m.close(); }));
      }, function (e) { if (!m.veil.isConnected) return; m.body.textContent = ''; m.body.appendChild(errBox(e, stepA)); });
    }
    function stepB() {
      m.title.textContent = 'Confirmer la suppression'; m.card.setAttribute('aria-label', m.title.textContent);
      m.body.textContent = '';
      m.body.appendChild(el('p', 't2Note t2Para', 'Pour confirmer, saisissez le mot ' + ERASE_WORD + ' en majuscules. Rien n’est effacé avant que vous ne touchiez « Supprimer définitivement ».'));
      var w = input('', ERASE_WORD, null, 20); w.setAttribute('autocapitalize', 'characters'); w.setAttribute('autocorrect', 'off'); w.spellcheck = false; w.setAttribute('aria-label', 'Mot de confirmation');
      m.body.appendChild(field('Mot de confirmation', w));
      var msg = el('p', 't2Msg err'); msg.setAttribute('role', 'alert'); m.body.appendChild(msg);
      var go = btn('cmpBtn cmpBtnDanger cmpBtnInactif', 'Supprimer définitivement'); go.disabled = true; m.body.appendChild(go);
      m.body.appendChild(btn('cmpBtn cmpBtnIdle', 'Annuler', function () { m.close(); }));
      function ok() { return w.value === ERASE_WORD && !sent; }
      w.addEventListener('input', function () { var v = ok(); go.disabled = !v; go.classList.toggle('cmpBtnInactif', !v); });
      go.addEventListener('click', function () {
        if (!ok()) return; // aucun envoi sans le mot exact
        sent = true; go.disabled = true; go.classList.add('cmpBtnInactif'); w.disabled = true; msg.textContent = '';
        call('DELETE', '/api/trade2/data', { confirm: ERASE_WORD }).then(function () {
          close(); // page Trade fermée, aucune donnée gardée ; le prochain affichage repart de « Bienvenue dans Trade »
          if (TMT.ui && TMT.ui.confirm) TMT.ui.confirm('Toutes vos données Trade ont été supprimées. Vos autres investissements saisis dans Patrimoine et votre compte sont conservés.', { ok: 'Fermer' });
        }, function (e) { sent = false; w.disabled = false; msg.textContent = e.message; var v = ok(); go.disabled = !v; go.classList.toggle('cmpBtnInactif', !v); });
      });
      w.focus();
    }
    stepA();
  }

  // ---------- Courtier Questrade ----------
  // ---------- Guide de connexion (27 déc. 2026, demande de Gaspard) : pas à pas pour Questrade, texte aligné sur docs/connecteurs/questrade.md ----------
  function openGuide() {
    var m = popup('Guide : connecter Questrade'), oa = !!S.broker.oauthAvailable;
    function section(title, steps) {
      m.body.appendChild(el('p', 'cmpBlockTitle', title));
      var ol = el('ol', 't2Steps'); steps.forEach(function (t) { ol.appendChild(el('li', 't2Note', t)); }); m.body.appendChild(ol);
    }
    m.body.appendChild(el('p', 't2Note', 'Trade lit vos comptes, vos positions et vos achats passés, en lecture seule. Il ne peut ni acheter, ni vendre, ni rien modifier chez Questrade, et il ne voit jamais votre mot de passe Questrade.'));
    section('Avant de commencer', ['Ayez un compte Questrade actif.', 'Pour la méthode du jeton, ayez accès au portail Questrade (section « API centre »).']);
    if (oa) section('Méthode du bouton', ['Touchez « Connecter Questrade ».', 'Connectez-vous chez Questrade et autorisez l’accès en lecture.', 'Vous revenez dans Trade : « Questrade est connecté. » La première synchronisation démarre.']);
    section('Méthode du jeton' + (oa ? ' (si le bouton ne marche pas)' : ''), ['Connectez-vous au portail Questrade, ouvrez l’« API centre », puis créez ou ouvrez votre application personnelle.', 'Générez un jeton d’actualisation et ne cochez que les droits de lecture.', 'Dans Trade, touchez « Coller un jeton à la place », collez le jeton, puis touchez « Connecter ».', 'Un jeton ne sert qu’une fois : Trade garde le nouveau, chiffré, après chaque synchronisation. Ne réutilisez pas l’ancien.']);
    section('Retirer l’accès', ['Dans Trade : Paramètres de Trade > Courtier Questrade > « Retirer Questrade et ses données ».', 'Chez Questrade : portail > API centre > révoquez l’application ou le jeton.']);
    section('Si ça ne marche pas', ['« La connexion a été refusée » : réessayez et acceptez l’accès, ou collez un jeton.', '« La connexion a expiré » : touchez de nouveau « Connecter Questrade ».', '« Questrade a refusé le jeton » : générez un nouveau jeton et collez-le.']);
  }
  function openBroker() {
    var m = popup('Courtier Questrade'), tok = null, paste = false;
    m.render = function () {
      m.body.textContent = ''; var c = S.broker.connected;
      var box = el('div', 't2Total t2Status cmpGlass');
      box.appendChild(el('small', null, 'État')); box.appendChild(el('b', '', c ? 'Connecté · lecture seule' : 'Non connecté'));
      if (c && S.broker.lastSyncAt) box.appendChild(el('small', null, 'Dernière synchronisation : ' + whenLabel(S.broker.lastSyncAt)));
      m.body.appendChild(box);
      if (S.broker.renewToken) { var w = el('p', 't2Msg err', 'Questrade a refusé le jeton. Collez-en un nouveau.'); w.setAttribute('role', 'alert'); m.body.appendChild(w); }
      else if (S.broker.error) { var w2 = el('p', 't2Msg err', S.broker.error); w2.setAttribute('role', 'alert'); m.body.appendChild(w2); }
      var oa = !!S.broker.oauthAvailable, pasting = !oa || paste;
      var msg = el('p', 't2Msg err'); msg.setAttribute('role', 'alert');
      var olabel = c ? 'Reconnecter Questrade' : 'Connecter Questrade';
      var ob = oa ? btn(pasting ? 'cmpBtn cmpBtnIdle' : 'cmpBtn', olabel, function () { startOAuth(ob, msg, olabel); }) : null;
      if (!pasting) {
        m.body.appendChild(el('p', 't2Note', CONSENT));
        m.body.appendChild(ob); m.body.appendChild(msg);
        m.body.appendChild(btn('cmpBtn cmpBtnIdle', 'Coller un jeton à la place', function () { paste = true; m.render(); }));
        m.body.appendChild(btn('cmpBtn cmpBtnIdle', 'Guide de connexion', openGuide));
      } else {
        tok = input('', 'Collez votre jeton', null, 512); tok.type = 'password'; tok.setAttribute('aria-label', 'Jeton Questrade');
        m.body.appendChild(field(c ? 'Nouveau jeton' : 'Jeton Questrade', tok));
        m.body.appendChild(el('p', 't2Note', 'Le jeton est chiffré et ne peut que lire vos comptes. Trade ne passe aucun ordre.'));
        m.body.appendChild(msg);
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
        if (oa) m.body.appendChild(ob);
        m.body.appendChild(btn('cmpBtn cmpBtnIdle', 'Guide de connexion', openGuide));
      }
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

  // ---------- Synchronisation automatique (opt-in, lot 8b) : interrupteur lié à PUT /prefs { autoSync } ----------
  function autoSyncBlock(m) {
    var g = el('div', 't2Group'), connected = !!S.broker.connected, busy = false;
    var l = el('div', 't2List cmpGlass'), sw = el('label', 't2Row cmpSepRow t2Switch'), mm = el('span', 't2Main');
    mm.appendChild(el('b', null, 'Synchroniser chaque jour')); mm.appendChild(el('span', null, S.autoSync ? 'Activée' : 'Désactivée'));
    var tg = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = S.autoSync; cb.disabled = !connected && !S.autoSync; cb.setAttribute('role', 'switch'); cb.setAttribute('aria-label', 'Synchroniser chaque jour');
    tg.appendChild(cb); tg.appendChild(el('span', 'toggleSwitchTrack')); sw.appendChild(mm); sw.appendChild(tg); l.appendChild(sw); g.appendChild(l);
    var msg = el('p', 't2Msg err'); msg.setAttribute('role', 'alert');
    cb.addEventListener('change', function () {
      if (busy) return; busy = true; cb.disabled = true; msg.textContent = '';
      call('PUT', '/api/trade2/prefs', { autoSync: cb.checked }).then(function (r) { S.autoSync = !!(r && r.autoSync); busy = false; render(); if (m.render) m.render(); }, function (e) { busy = false; cb.checked = S.autoSync; cb.disabled = !connected && !S.autoSync; msg.textContent = e.message; });
    });
    g.appendChild(el('p', 't2Note', 'Trade se synchronise avec votre courtier chaque matin, vers 6 h 30, avec votre jeton enregistré. Vous pouvez l’arrêter à tout moment.'));
    if (!connected && !S.autoSync) g.appendChild(el('p', 't2Note', 'Aucun jeton n’est enregistré : enregistrez d’abord votre jeton Questrade pour activer la synchronisation automatique.'));
    if (S.autoSync) {
      var last = null; (S.log || []).some(function (e) { if (e.kind === 'auto') { last = e; return true; } return false; });
      g.appendChild(el('p', 't2Note', last ? 'Dernière synchronisation automatique : ' + whenLabel(last.at) + ' · ' + (last.status === 'OK' ? 'réussie' : last.status === 'PARTIEL' ? 'partielle' : 'échec') + '.' : 'Aucune synchronisation automatique pour l’instant : la première aura lieu demain matin.'));
      if (S.broker.renewToken) {
        var w = el('p', 't2Msg err', 'Questrade a refusé le jeton : la synchronisation automatique est en pause. Collez un nouveau jeton pour la reprendre.'); w.setAttribute('role', 'alert'); g.appendChild(w);
        g.appendChild(btn('t2Link t2LinkStart', 'Renouveler le jeton', function () { openBroker(); }));
      } else if (S.broker.error) { var w2 = el('p', 't2Msg err', S.broker.error); w2.setAttribute('role', 'alert'); g.appendChild(w2); }
    }
    g.appendChild(msg);
    return g;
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
      m.body.appendChild(autoSyncBlock(m));
      var LAB = { OK: ['OK', ''], PARTIEL: ['Partiel', ''], ECHEC: ['Échec', ''] };
      if (S.log && S.log.length) {
        var l = el('div', 't2List cmpGlass');
        S.log.forEach(function (e) { var s = LAB[e.status] || [e.status, '']; l.appendChild(row(whenLabel(e.at), (e.kind === 'auto' ? 'Automatique · ' : '') + e.message, s[0])); }); // le message (dont le taux USD/CAD utilisé) est celui du serveur
        m.body.appendChild(l);
      } else if (!err) m.body.appendChild(el('p', 't2Empty', 'Aucune synchronisation pour l’instant.'));
      if (S.broker.connected) { var go = btn('cmpBtn', 'Synchroniser maintenant', function () { sync().then(function () { if (m.render) m.render(); }); }); go.disabled = S.syncing; go.classList.toggle('cmpBtnInactif', S.syncing); m.body.appendChild(go); }
      var tk = btn('cmpBtn cmpBtnIdle', S.broker.connected ? 'Coller un nouveau jeton' : 'Connecter Questrade', function () { openBroker(); }); m.body.appendChild(tk);
    }
    m.render();
  }

  // ---------- Experts (lot 6a) : option de comparaison, onglet Expert, suivre, devenir expert ----------
  function pts(d) { var a = Math.round(Math.abs(d) * 10) / 10; return a ? (d > 0 ? '+' : MINUS) + NB + String(a).replace('.', ',') : '0'; }
  function exName(x) { return (x && x.displayName) || 'Expert'; }
  function exUrl(x, tail) { return '/api/trade2/experts/' + encodeURIComponent(x.id) + tail; }
  function errBox(e, retry) {
    var b = el('div', 't2Group'), m = el('p', 't2Msg err', e.message); m.setAttribute('role', 'alert'); b.appendChild(m);
    if (retry) b.appendChild(btn('cmpBtn cmpBtnIdle', 'Réessayer', retry));
    return b;
  }
  // Vue retardée de l'expert : date de la photo et délai (le serveur ne renvoie que la date ; le délai réel est d'au moins delayHours).
  function asOfNote(nm, asOf, h) {
    if (!asOf) return '';
    return h > 0 ? 'Portefeuille de ' + nm + ' tel qu’il était le ' + dateLong(asOf) + ' (délai de ' + h + NB + 'h).' : 'Portefeuille de ' + nm + ' au ' + dateLong(asOf) + ' (sans délai).';
  }
  function scopeNote(nm, d) { return d && d.scope === 'visible' ? 'Vous comparez la partie visible du portefeuille de ' + nm + '.' : ''; }
  function copyText(t, done) {
    function fb() { var a = el('textarea'); a.value = t; a.readOnly = true; a.style.cssText = 'position:fixed;opacity:0;top:0;left:0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e) { /* rien à faire */ } a.remove(); done(); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, fb); else fb();
  }
  function curExpert() {
    var xs = S.experts.experts;
    for (var i = 0; i < xs.length; i++) if (xs[i].id === S.sel) return xs[i];
    if (xs.length) { S.sel = xs[0].id; return xs[0]; }
    return null;
  }
  // L'expert n'existe plus pour moi (404 : retiré, partage coupé, module désactivé) : message clair et retrait de ma liste.
  function expertGone(x) {
    S.experts.experts = S.experts.experts.filter(function (y) { return y.id !== x.id; }); if (S.sel === x.id) S.sel = '';
    call('DELETE', exUrl(x, '')).then(null, function () { /* déjà retiré */ });
    flash(exName(x) + ' ne partage plus ses positions avec vous : cet expert a été retiré de votre liste.', true);
  }
  // Onglet Expert devenu menu déroulant (plusieurs experts) : liste posée PAR-DESSUS le contenu, rien ne se décale.
  function expertMenu(wrap) {
    var cur = curExpert(), xs = S.experts.experts, open = false, list = el('div', 't2PickList');
    wrap.classList.add('t2Pick'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Experts suivis'); list.hidden = true;
    var b = btn('t2TabMenu', ''); b.appendChild(el('span', 't2TabName', exName(cur))); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.tab === 'expert' ? 'true' : 'false');
    b.setAttribute('aria-haspopup', 'listbox'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-label', 'Expert : ' + exName(cur));
    function setOpen(v) { open = v; list.hidden = !v; b.setAttribute('aria-expanded', v ? 'true' : 'false'); wrap.classList.toggle('open', v); }
    xs.forEach(function (x) {
      var o = btn('t2PickOpt', exName(x), function () { S.sel = x.id; S.tab = 'expert'; render(); }); o.setAttribute('role', 'option'); o.setAttribute('aria-selected', x.id === cur.id ? 'true' : 'false'); list.appendChild(o);
    });
    var add = btn('t2PickOpt t2PickAdd', '＋ Suivre un expert', function () { setOpen(false); b.focus(); openFollow(); }); add.setAttribute('role', 'option'); add.setAttribute('aria-selected', 'false'); list.appendChild(add);
    b.addEventListener('click', function () {
      var v = !open; document.querySelectorAll('.t2Pick.open').forEach(function (p) { if (p !== wrap) p._close(); }); setOpen(v);
      if (v) { var s = list.querySelector('[aria-selected="true"]') || list.firstChild; if (s) s.focus(); }
    });
    wrap.addEventListener('keydown', function (e) {
      if (!open) return;
      if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); b.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); var all = Array.prototype.slice.call(list.children), i = all.indexOf(document.activeElement); all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus(); }
    });
    wrap._close = function () { setOpen(false); };
    wrap.appendChild(list);
    return b;
  }

  // ---------- Onglet Expert ----------
  function renderExpert() {
    var cur = curExpert();
    if (!cur) {
      var w = el('div', 't2Welcome'), pend = S.experts.pending;
      w.appendChild(el('h2', null, 'Comparez-vous à un expert'));
      w.appendChild(el('p', null, pend.length ? 'Votre demande attend l’accord de l’expert. Elle apparaîtra ici dès qu’il vous aura accepté.' : 'Suivez un expert pour comparer la répartition de vos placements à la sienne. Il vous faut son code ou son identifiant public.'));
      if (pend.length) { var l = el('div', 't2List cmpGlass'); pend.forEach(function (x) { l.appendChild(row(exName(x), 'En attente d’accord', null)); }); w.appendChild(l); }
      w.appendChild(btn('cmpBtn', 'Suivre un expert', function () { openFollow(); }));
      body.appendChild(w); return;
    }
    var box = el('div', 't2Group'); box.appendChild(el('p', 't2Loading', 'Chargement…')); body.appendChild(box);
    call('GET', exUrl(cur, '/compare')).then(function (d) {
      if (!box.isConnected) return; paintCompare(box, cur, d);
    }, function (e) {
      if (!box.isConnected) return;
      if (e.status === 404) { expertGone(cur); return; }
      if (e.status === 403 && e.data && e.data.code === 'compare_off') { S.compare = false; render(); return; }
      box.textContent = ''; box.appendChild(errBox(e, function () { render(); }));
    });
  }
  function paintCompare(box, cur, d) {
    box.textContent = ''; var nm = exName(cur), secs = d.bySector || [];
    var hasMine = secs.some(function (s) { return s.myPct > 0; }), hasEx = secs.some(function (s) { return s.expertPct > 0; });
    if (!hasMine && !hasEx) { box.appendChild(el('p', 't2Empty', 'Ni vous ni ' + nm + ' n’avez de position pour l’instant.')); return; }
    var top = secs[0], c1 = btn('t2Total t2Tap cmpGlass', '', function () { openGaps(cur, d); });
    c1.appendChild(el('small', null, 'Écart par secteur ›')); c1.appendChild(el('b', null, Math.abs(top.diffPoints) >= 0.05 ? top.sector + NB + pts(top.diffPoints) : 'Aucun écart'));
    c1.appendChild(el('small', null, 'Le plus grand écart avec ' + nm)); box.appendChild(c1);
    var c2 = btn('t2Total t2Tap cmpGlass', '', function () { openExpertPortfolio(cur); });
    c2.appendChild(el('small', null, 'Écart global avec ' + nm + ' ›')); c2.appendChild(el('b', null, share(d.globalGapPct)));
    var items = secs.slice(0, 5).map(function (s, i) { return { label: s.sector, me: s.myPct, ex: s.expertPct, color: shade(i) }; });
    if (secs.length > 5) { var rest = secs.slice(5); items.push({ label: 'Reste', me: rest.reduce(function (t, s) { return t + s.myPct; }, 0), ex: rest.reduce(function (t, s) { return t + s.expertPct; }, 0), color: 'var(--grey-violet)' }); }
    [['Moi', 'me'], [nm, 'ex']].forEach(function (k) {
      var st = el('div', 't2Stack'); st.setAttribute('role', 'img'); st.setAttribute('aria-label', k[0] + ' : ' + items.map(function (it) { return it.label + ' ' + share(it[k[1]]); }).join(', '));
      items.forEach(function (it) { if (it[k[1]] > 0) { var sg = el('i'); sg.style.width = it[k[1]] + '%'; sg.style.background = it.color; st.appendChild(sg); } });
      c2.appendChild(st); c2.appendChild(el('small', 't2StackName', k[0]));
    });
    var lg = el('div', 't2Dots'); items.forEach(function (it) { var s = el('span'), dt = el('i'); dt.style.background = it.color; s.appendChild(dt); s.appendChild(document.createTextNode(it.label)); lg.appendChild(s); }); c2.appendChild(lg);
    box.appendChild(c2);
    if (!hasMine) box.appendChild(el('p', 't2Note', 'Vous n’avez pas encore de position : l’écart est de 50 % et vient seulement de la composition de ' + nm + '. Il diminue dès que vous ajoutez vos positions.'));
    else if (!hasEx) box.appendChild(el('p', 't2Note', nm + ' n’a aucune position pour l’instant : l’écart est de 50 % et diminuera quand il en ajoutera.'));
    else box.appendChild(el('p', 't2Note', 'Écart global : la part de votre portefeuille à déplacer, secteur par secteur, pour ressembler à celui de ' + nm + '. Toucher une carte ouvre le détail.'));
    var sn = scopeNote(nm, d); if (sn) box.appendChild(el('p', 't2Note', sn));
    var an = asOfNote(nm, d.expertAsOf, d.delayHours); if (an) box.appendChild(el('p', 't2Note', an));
  }
  // Popup 1 : écarts par secteur puis par valeur (seulement celles que je détiens), puis celles que l'expert n'a pas.
  function openGaps(cur, d) {
    var nm = exName(cur), m = popup('Écart avec ' + nm);
    function section(title, rows, label, empty) {
      var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', title));
      if (!rows.length) g.appendChild(el('p', 't2Note', empty));
      else { var l = el('div', 't2List cmpGlass'); rows.forEach(function (r) { l.appendChild(row(label(r), 'Moi ' + share(r.myPct) + ' · ' + nm + ' ' + share(r.expertPct), pts(r.diffPoints))); }); g.appendChild(l); }
      m.body.appendChild(g);
    }
    var vals = d.byValue || [], bySym = function (r) { return r.symbol; };
    section('Par secteur (pourcentage du portefeuille)', d.bySector || [], function (r) { return r.sector; }, 'Aucun secteur à comparer.');
    section('Par valeur (les plus proches d’abord)', vals.filter(function (r) { return r.expertHolds; }), bySym, 'Aucune valeur en commun avec ' + nm + '.');
    var only = vals.filter(function (r) { return !r.expertHolds; });
    if (only.length) section('Que ' + nm + ' n’a pas', only, bySym, '');
    m.body.appendChild(el('p', 't2Note', 'Seulement les valeurs que vous détenez. Écart en points de pourcentage : + si vous en avez davantage.'));
    var sn = scopeNote(nm, d); if (sn) m.body.appendChild(el('p', 't2Note', sn));
    var an = asOfNote(nm, d.expertAsOf, d.delayHours); if (an) m.body.appendChild(el('p', 't2Note', an));
  }
  // Popup 2 : répartition de l'expert (camembert du lot 4) puis ses valeurs, par poids décroissant.
  function openExpertPortfolio(cur) {
    var nm = exName(cur), m = popup('Répartition de ' + nm);
    m.render = function () {
      call('GET', exUrl(cur, '/portfolio')).then(function (d) {
        m.body.textContent = ''; var ps = d.positions || [];
        if (!ps.length) { m.body.appendChild(el('p', 't2Empty', nm + ' n’a aucune position pour l’instant.')); return; }
        var amounts = d.showAmounts === true, secs = d.sectors || [], vis = amounts ? secs.reduce(function (t, s) { return t + (s.valueCents || 0); }, 0) : 0; // aucun total réel : la somme de la partie visible seulement
        m.body.appendChild(pie({ pctOnly: !amounts, totalCents: vis, centerLabel: 'Partie visible', groups: secs.map(function (s) { return { label: s.sector, valueCents: s.valueCents || 0, pct: s.pct }; }) }));
        var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', 'Valeurs, par poids décroissant'));
        var l = el('div', 't2List cmpGlass');
        ps.forEach(function (p) {
          var go = function () { openExpertBuys(cur, p, function () { m.render(); }); };
          l.appendChild(amounts ? row(p.symbol + ' · ' + share(p.weightPct), 'Achetée ' + money(p.costCents), money(p.valueCents), pct(p.performancePct), tone(p.performancePct), go)
            : row(p.symbol, p.sector || 'Autre', share(p.weightPct), pct(p.performancePct), tone(p.performancePct), go));
        });
        g.appendChild(l); m.body.appendChild(g);
        var an = asOfNote(nm, d.asOf, d.delayHours); if (an) m.body.appendChild(el('p', 't2Note', an));
        m.body.appendChild(el('p', 't2Note', amounts ? 'Pourcentages calculés sur la partie visible du portefeuille. Toucher une valeur ouvre ses dates d’achat. Lecture seule.' : nm + ' ne montre pas les montants : seulement le poids de chaque valeur dans la partie visible de son portefeuille et sa performance. Toucher une valeur ouvre ses dates d’achat. Lecture seule.'));
      }, function (e) {
        if (e.status === 404) { m.close(); expertGone(cur); return; }
        m.body.textContent = ''; m.body.appendChild(errBox(e, function () { m.render(); }));
      });
    };
    m.render();
  }
  // Popup 3 : dates d'achat d'une valeur de l'expert, avec le prix à l'achat.
  function openExpertBuys(cur, p, stale) {
    var nm = exName(cur), m = popup(p.symbol + ' · ' + nm);
    m.render = function () {
      call('GET', exUrl(cur, '/positions/' + encodeURIComponent(p.symbol))).then(function (d) {
        m.body.textContent = '';
        var amounts = d.showAmounts === true;
        var box = el('div', 't2Total cmpGlass'); box.appendChild(el('small', null, 'Performance totale')); box.appendChild(el('b', tone(d.performancePct).trim(), pct(d.performancePct)));
        box.appendChild(el('small', null, d.name + ' · ' + (d.sector || 'Autre') + (!amounts && d.weightPct != null ? ' · ' + share(d.weightPct) + ' de la partie visible' : ''))); m.body.appendChild(box);
        var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', 'Achats'));
        var bs = d.purchases || [];
        if (!bs.length) g.appendChild(el('p', 't2Note', 'Aucun achat à afficher.'));
        else {
          var l = el('div', 't2List cmpGlass');
          bs.forEach(function (u) { l.appendChild(amounts ? row(dateLong(u.date), 'Prix à l’achat ' + money2(u.priceCents), money(Math.round(u.quantity * u.priceCents)), qty(u.quantity)) : row(dateLong(u.date))); });
          g.appendChild(l);
        }
        m.body.appendChild(g);
        var an = asOfNote(nm, d.asOf, d.delayHours); if (an) m.body.appendChild(el('p', 't2Note', an));
        m.body.appendChild(el('p', 't2Note', amounts ? 'Lecture seule.' : nm + ' ne montre pas les quantités ni les prix : seulement les dates d’achat. Lecture seule.'));
      }, function (e) {
        if (e.status === 404 && /Position/.test(e.message)) { m.body.textContent = ''; m.body.appendChild(el('p', 't2Empty', 'Cette valeur n’est plus affichée dans le portefeuille de ' + nm + '.')); if (stale) stale(); return; } // la ligne périmée disparaît de la liste (rechargée) sans attendre
        if (e.status === 404) { m.close(); expertGone(cur); return; }
        m.body.textContent = ''; m.body.appendChild(errBox(e, function () { m.render(); }));
      });
    };
    m.render();
  }

  // ---------- Partage : option de comparaison, experts suivis, devenir expert ----------
  function openShare() {
    var m = popup('Partage'), data = null, mine = null, err = '', note = '', busy = false;
    m.render = function () {
      Promise.all([call('GET', '/api/trade2/experts'), call('GET', '/api/trade2/expert/settings').then(null, function () { return null; })]).then(function (r) { data = r[0]; mine = r[1]; err = ''; paint(); }, function (e) { data = null; err = e.message; paint(); });
    };
    function leave(x, pending) {
      var nm = exName(x);
      TMT.ui.confirm(pending ? 'Annuler votre demande auprès de ' + nm + ' ?' : 'Vous retirer de ' + nm + ' ? Vous ne verrez plus ses positions.', { ok: pending ? 'Annuler la demande' : 'Me retirer', danger: true }).then(function (yes) {
        if (!yes) return;
        call('DELETE', exUrl(x, '')).then(function () { if (S.sel === x.id) S.sel = ''; return refresh2(); }, function (e) { if (e.status === 404) return refresh2(); note = e.message; paint(); });
      });
    }
    function followRow(x, pending) {
      var r = el('div', 't2Row cmpSepRow'), mm = el('span', 't2Main'); mm.appendChild(el('b', null, exName(x)));
      mm.appendChild(el('span', null, pending ? 'En attente d’accord · demandé le ' + dateLong(x.requestedAt) : 'Suivi depuis le ' + dateLong(x.consentAt || x.requestedAt)));
      r.appendChild(mm); var b = btn('t2Leave', pending ? 'Annuler' : 'Se retirer', function () { leave(x, pending); }); b.setAttribute('aria-label', (pending ? 'Annuler la demande auprès de ' : 'Se retirer de ') + exName(x)); r.appendChild(b); return r;
    }
    function paint() {
      m.body.textContent = '';
      if (mine && mine.enabled) m.body.appendChild(expertBanner(mine, function () { openExpert(); }, function () { openExpert(true); })); // rappel en tête tant que le mode expert est actif
      var sw = el('label', 't2Row cmpSepRow t2Switch'), mm = el('span', 't2Main'); mm.appendChild(el('b', null, 'Me comparer à des experts')); mm.appendChild(el('span', null, 'Ajoutez l’onglet Expert'));
      var tg = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = S.compare; cb.disabled = busy; cb.setAttribute('role', 'switch'); cb.setAttribute('aria-label', 'Me comparer à des experts');
      tg.appendChild(cb); tg.appendChild(el('span', 'toggleSwitchTrack')); sw.appendChild(mm); sw.appendChild(tg);
      cb.addEventListener('change', function () {
        busy = true; note = ''; cb.disabled = true;
        call('PUT', '/api/trade2/prefs', { compareEnabled: cb.checked }).then(function () { busy = false; if (S.tab === 'expert' && !cb.checked) S.tab = 'portefeuille'; return refresh2(); }, function (e) { busy = false; note = e.message; paint(); });
      });
      var l0 = el('div', 't2List cmpGlass'); l0.appendChild(sw); m.body.appendChild(l0);
      m.body.appendChild(el('p', 't2Note', S.compare ? 'Vous pouvez suivre des experts et comparer votre répartition à la leur.' : 'Désactivée : aucun onglet Expert et aucune donnée d’expert à l’écran.'));
      if (note || err) { var w = el('p', 't2Msg err', note || err); w.setAttribute('role', 'alert'); m.body.appendChild(w); }
      if (S.compare) m.body.appendChild(TMT.ui.addBtn('Suivre un expert', function () { openFollow(); }));
      if (data && (data.experts.length || data.pending.length)) {
        var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', 'Experts suivis'));
        var l = el('div', 't2List cmpGlass'); data.experts.forEach(function (x) { l.appendChild(followRow(x, false)); }); data.pending.forEach(function (x) { l.appendChild(followRow(x, true)); });
        g.appendChild(l); if (!S.compare) g.appendChild(el('p', 't2Note', 'Vous pouvez vous retirer à tout moment, même si la comparaison est désactivée.')); m.body.appendChild(g);
      } else if (!data && !err) m.body.appendChild(el('p', 't2Loading', 'Chargement…'));
      var g2 = el('div', 't2Group'), l2 = el('div', 't2List cmpGlass');
      l2.appendChild(row(mine && mine.enabled ? 'Mode expert' : 'Devenir expert', mine && mine.enabled ? 'Réglages, abonnés et code' + (mine.pendingCount ? ' · ' + countText(mine.pendingCount, 'demande', 'demandes') : '') : 'Partager mes positions avec d’autres', null, null, null, function () { openExpert(); }));
      g2.appendChild(l2); g2.appendChild(el('p', 't2Note', 'Devenir expert partage vos positions Trade avec vos abonnés. Le mode expert ne montre jamais votre patrimoine.')); m.body.appendChild(g2);
    }
    m.render(); paint();
  }

  function consentRow(text, onChange) {
    var l = el('label', 't2Consent'), c = el('input'); c.type = 'checkbox'; c.addEventListener('change', function () { onChange(c.checked); });
    l.appendChild(c); l.appendChild(el('span', null, text)); return l;
  }
  // Suivre un expert : code ou identifiant public + case de consentement obligatoire.
  function openFollow() {
    var F = { code: '', ok: false };
    return formWindow('Suivre un expert', function (box, refresh) {
      box.appendChild(el('p', 't2Note', 'Saisissez le code ou l’identifiant public que l’expert vous a remis. Selon son réglage, il vous accepte ou vous laisse entrer avec son code.'));
      var c = input('', 'TR-XXXX-XXXX-XXXX-XXXX', null, 64); c.setAttribute('autocapitalize', 'characters'); c.spellcheck = false; c.addEventListener('input', function () { F.code = c.value; refresh(); });
      box.appendChild(field('Code ou identifiant de l’expert', c));
      box.appendChild(el('p', 't2Note', 'L’expert verra votre prénom. Vous verrez ses positions. Vous pourrez vous retirer à tout moment.'));
      box.appendChild(consentRow('Vous acceptez que l’expert voie votre prénom.', function (v) { F.ok = v; refresh(); }));
    }, 'Suivre', function () { return !F.code.trim() ? 'Il manque le code' : !F.ok ? 'Cochez la case pour continuer' : ''; }, function () {
      var v = F.code.trim(), compact = v.replace(/[\s-]/g, '').toUpperCase(), data = { consent: true };
      if (/^TR[A-Z0-9]{16}$/.test(compact)) data.code = v; else data.expertId = v;
      return call('POST', '/api/trade2/experts/follow', data).then(function (r) {
        var nm = r.displayName || 'l’expert';
        S.msg = r.status === 'accepted' ? 'Vous suivez ' + nm + '.' : 'Demande envoyée à ' + nm + ' : en attente de son accord.'; S.msgErr = false; clearTimeout(msgTimer); msgTimer = setTimeout(function () { S.msg = ''; render(); }, 6000);
        if (r.status === 'accepted') { S.tab = 'expert'; S.sel = r.id; }
      });
    });
  }

  // Devenir expert : activation (consentement explicite), réglages, abonnés. Le code n'est montré qu'une fois, dans sa propre fenêtre (jamais rechargé).
  function openCode(res) {
    var m = popup('Votre code de partage');
    function copyBtn(text, label, done, cls) { var b = btn(cls, label, function () { copyText(text, function () { b.textContent = done; setTimeout(function () { b.textContent = label; }, 3000); }); }); return b; }
    var box = el('div', 't2Total cmpGlass'); box.appendChild(el('small', null, 'Code à communiquer (mode « Avec mon code »)')); box.appendChild(el('b', 't2Code', res.code)); m.body.appendChild(box);
    m.body.appendChild(copyBtn(res.code, 'Copier le code', 'Code copié', 'cmpBtn'));
    m.body.appendChild(el('p', 't2Note', 'Ce code ne sera plus jamais affiché : copiez-le maintenant. Vous pourrez en générer un nouveau ; l’ancien et l’identifiant public changeront alors.'));
    var b2 = el('div', 't2Total cmpGlass'); b2.appendChild(el('small', null, 'Identifiant public (mode « Sur invitation »)')); b2.appendChild(el('b', 't2Code', res.publicId)); m.body.appendChild(b2);
    m.body.appendChild(copyBtn(res.publicId, 'Copier l’identifiant', 'Identifiant copié', 'cmpBtn cmpBtnIdle'));
    m.body.appendChild(el('p', 't2Note', 'Vos abonnés voient vos positions et votre nom d’affichage, jamais votre nom de famille ni vos données personnelles.'));
  }
  // ---------- Mode expert contrôlé (lot 7b, 23 déc. 2026) : réglages en 2 temps puis avertissement ----------
  // Texte de l'avertissement : docs/trade/mode-expert-avertissement.md (version 1, validé par Émilien le 23 déc. 2026 à 11 h 15, cité par Gaspard). La version envoyée au serveur est celle de GET /expert/settings (exposureAckVersion).
  var DELAYS = [[0, '0 h'], [24, '24 h'], [48, '48 h'], [168, '7 jours'], [720, '30 jours']];
  function hoursText(h) { return h === 0 ? 'aucun délai' : h + NB + (h > 1 ? 'heures' : 'heure'); }
  function nk(v) { return String(v).trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); } // même comparaison que le serveur : sans casse ni accents
  function countText(n, one, many) { return n + NB + (n > 1 ? many : one); }
  function modeText(m) { return m === 'code' ? 'Avec mon code' : 'Sur invitation'; }
  // Bandeau de rappel (Partage) : réglages EFFECTIFS, c'est-à-dire ce que les abonnés voient vraiment.
  function expertBanner(mine, manage, readAck) {
    var box = el('div', 't2Group');
    function line(text, label, fn, aria, cls) {
      var b = el('div', 't2Banner' + (cls ? ' ' + cls : '')); b.setAttribute('role', 'status'); b.appendChild(el('span', null, text));
      var x = btn('t2Link', label, fn); x.setAttribute('aria-label', aria); b.appendChild(x); box.appendChild(b);
    }
    var n = mine.followersCount || 0;
    line('Mode expert actif : ' + countText(n, 'abonné', 'abonnés') + ' · ' + modeText(mine.mode) + ' · ' + (mine.effectiveShowAmounts ? 'montants' : 'pourcentages') + ' · délai ' + mine.effectiveDelayHours + NB + 'h', 'Gérer', manage, 'Gérer le mode expert');
    if (mine.ackRequired) line('Reconnaissance requise : vos abonnés ne voient que des pourcentages avec un délai d’au moins 24' + NB + 'h tant que vous n’avez pas lu l’avertissement.', 'Lire l’avertissement', readAck, 'Lire l’avertissement du mode expert', 't2BannerAck');
    return box;
  }
  function bullets(items) { var u = el('ul', 't2Bullets'); items.forEach(function (t) { u.appendChild(el('li', null, t)); }); return u; }
  function lead(label, text) { var p = el('p', 't2Note t2Para'); p.appendChild(el('b', null, label)); p.appendChild(document.createTextNode(' ' + text)); return p; }

  function openExpert(readOnly) {
    var m = popup('Devenir expert'), dock = null, cfg = null, F = null, base = '';
    function killDock() { if (dock) { dock.remove(); dock = null; } }
    function snapOf(f) { return JSON.stringify([f.name.trim(), f.mode, f.amounts, f.delay, f.hs, f.hc]); }
    function snap() { return snapOf(F); }
    function newF(c) {
      return { name: c.enabled ? c.displayName : '', mode: c.enabled ? c.mode : 'invitation', amounts: !!(c.enabled && c.showAmounts), delay: c.enabled ? c.delayHours : 24, hs: c.enabled ? (c.hiddenSymbols || []).slice() : [], hc: c.enabled ? (c.hiddenSectors || []).slice() : [], ok: false };
    }
    function inList(list, v) { return list.some(function (x) { return nk(x) === nk(v); }); }
    function toggle(list, v, on) { var rest = list.filter(function (x) { return nk(x) !== nk(v); }); if (on) rest.push(v); return rest; }
    // Ce qui élargit l'exposition (même règle que le serveur) ; un ancien expert sans reconnaissance doit la donner à sa prochaine validation.
    function needsAck() {
      if (!cfg.enabled || cfg.ackRequired) return true;
      return (F.mode === 'code' && cfg.mode !== 'code') || (F.amounts && !cfg.showAmounts) || F.delay < cfg.delayHours;
    }
    function body(c, note) { m.body.textContent = ''; killDock(); if (note) { var w = el('p', 't2Msg err', note); w.setAttribute('role', 'alert'); m.body.appendChild(w); } return c; }
    function load1() {
      m.body.textContent = ''; m.body.appendChild(el('p', 't2Loading', 'Chargement…'));
      call('GET', '/api/trade2/expert/settings').then(function (c) { cfg = c; F = newF(c); if (readOnly && c.enabled) showWarning(true); else showForm(); }, function (e) { m.body.textContent = ''; m.body.appendChild(errBox(e, load1)); });
    }
    // Rechargement après un changement venu d'ailleurs (abonné accepté, retiré) : seulement si rien n'a été modifié ici.
    function reload() {
      call('GET', '/api/trade2/expert/settings').then(function (c) { if (!m.veil.isConnected || !m.mode || m.mode !== 'form') return; var dirty = snap() !== base; cfg = c; if (!dirty) { F = newF(c); showForm(); } }, function () { /* l'écran reste tel quel */ });
    }

    // Temps (a) : réglages.
    function showForm(note) {
      m.mode = 'form'; m.render = cfg.enabled ? reload : null; // activation : jamais de rechargement (le code est affiché dans sa propre fenêtre)
      var on = !!cfg.enabled; m.title.textContent = on ? 'Mode expert' : 'Devenir expert'; m.card.setAttribute('aria-label', m.title.textContent);
      body(null, note);
      var fields = el('div', 't2Fields'), msg = el('p', 't2Msg err'), ok = btn('cmpBtn', on ? 'Enregistrer' : 'Continuer'), refresh;
      msg.setAttribute('role', 'alert');
      m.body.appendChild(fields);
      if (!on) fields.appendChild(el('p', 't2Note', 'Devenez expert pour partager vos positions Trade avec les personnes de votre choix. Elles ne voient jamais votre nom de famille ni vos autres données. Réglez d’abord ce qu’elles verront.'));
      var ni = input(F.name, 'Votre prénom ou un pseudo', null, 40); ni.addEventListener('input', function () { F.name = ni.value; refresh(); }); fields.appendChild(field('Nom d’affichage', ni));
      // Mode
      var mw = el('div', 't2Field'), mn = el('p', 't2Note'); mw.appendChild(el('span', 't2FieldLabel', 'Qui peut me suivre'));
      function paintMode() { mn.textContent = F.mode === 'code' ? 'Quiconque a votre code vous suit d’emblée : le code remis vaut accord.' : 'Vous acceptez ou refusez chaque personne qui demande à vous suivre.'; }
      mw.appendChild(seg('Qui peut me suivre', [['invitation', 'Sur invitation'], ['code', 'Avec mon code']], function () { return F.mode; }, function (v) { F.mode = v; paintMode(); refresh(); })); mw.appendChild(mn); paintMode(); fields.appendChild(mw);
      // Montants ou pourcentages
      var aw = el('div', 't2Field'), an = el('p', 't2Note'); aw.appendChild(el('span', 't2FieldLabel', 'Ce que vos abonnés voient'));
      function paintAmounts() { an.textContent = F.amounts ? 'Montants et quantités : vos abonnés voient les montants, les quantités et les prix des positions visibles.' : 'Seulement des pourcentages : vos abonnés voient le poids de chaque position et sa performance, jamais un montant.'; }
      var asg = seg('Ce que vos abonnés voient', [['pct', 'Pourcentages'], ['amt', 'Montants']], function () { return F.amounts ? 'amt' : 'pct'; }, function (v) { F.amounts = v === 'amt'; paintAmounts(); refresh(); });
      asg.children[0].setAttribute('aria-label', 'Seulement des pourcentages'); asg.children[1].setAttribute('aria-label', 'Montants et quantités'); aw.appendChild(asg); aw.appendChild(an); paintAmounts(); fields.appendChild(aw);
      // Délai
      var dw = el('div', 't2Field'), opts = DELAYS.slice();
      if (!opts.some(function (o) { return o[0] === F.delay; })) { opts.push([F.delay, F.delay + ' h']); opts.sort(function (a, b) { return a[0] - b[0]; }); }
      dw.appendChild(pick('Délai d’affichage', opts, function () { return F.delay; }, function (v) { F.delay = v; refresh(); }));
      dw.appendChild(el('p', 't2Note', 'Vos abonnés voient votre portefeuille avec un retard. Le délai réel est d’au moins ce nombre d’heures : un achat n’a qu’une date, sans heure.')); fields.appendChild(dw);
      // Visibilité : positions et secteurs, tout visible par défaut ; les secteurs viennent de mes positions (aucune faute de frappe possible).
      var syms = symbolsOf().map(function (s) { return s.symbol; }), secs = [];
      S.positions.forEach(function (p) { var k = p.sector || 'Autre'; if (!inList(secs, k)) secs.push(k); });
      F.hs.forEach(function (v) { if (!inList(syms, v)) syms.push(v); }); F.hc.forEach(function (v) { if (!inList(secs, v)) secs.push(v); });
      var vw = el('div', 't2Group'); vw.appendChild(el('p', 'cmpBlockTitle', 'Visibilité'));
      vw.appendChild(el('p', 't2Note', 'Tout est visible par défaut. Cochez « Masquer » pour retirer un secteur ou une position : elle ne compte plus nulle part, ni pour vos abonnés ni dans leur comparaison.'));
      function hideList(title, items, list, key) {
        if (!items.length) return;
        var g = el('div', 't2Group'); g.appendChild(el('p', 't2FieldLabel', title)); var l = el('div', 't2List cmpGlass');
        items.forEach(function (v) {
          var r = el('label', 't2Row cmpSepRow t2Hide'), c = el('input'); c.type = 'checkbox'; c.checked = inList(F[key], v); c.setAttribute('aria-label', 'Masquer ' + v);
          var nm = el('span', 't2Main'); nm.appendChild(el('b', null, v)); var st = el('span', null, c.checked ? 'Masqué' : 'Visible'); nm.appendChild(st);
          c.addEventListener('change', function () { F[key] = toggle(F[key], v, c.checked); st.textContent = c.checked ? 'Masqué' : 'Visible'; refresh(); });
          r.appendChild(nm); var side = el('span', 't2HideSide'); side.appendChild(c); side.appendChild(el('span', null, 'Masquer')); r.appendChild(side); l.appendChild(r);
        });
        g.appendChild(l); vw.appendChild(g);
      }
      hideList('Secteurs', secs, F.hc, 'hc'); hideList('Positions', syms, F.hs, 'hs');
      if (!secs.length && !syms.length) vw.appendChild(el('p', 't2Note', 'Vous n’avez pas encore de position : celles que vous ajouterez seront visibles, sauf si vous les masquez ici.'));
      fields.appendChild(vw);
      if (on) {
        var l = el('div', 't2List cmpGlass'), idr = row('Identifiant public', null, cfg.publicId, null, null, function () { copyText(cfg.publicId, function () { var b = idr.querySelector('.t2End b'); b.textContent = 'Copié'; setTimeout(function () { b.textContent = cfg.publicId; }, 2500); }); }, true);
        l.appendChild(idr);
        l.appendChild(row('Mes abonnés', countText(cfg.followersCount || 0, 'abonné', 'abonnés') + (cfg.pendingCount ? ' · ' + countText(cfg.pendingCount, 'demande', 'demandes') : ''), null, null, null, openFollowers));
        l.appendChild(row('Régénérer le code', 'L’ancien code et l’identifiant public changent', null, null, null, function () {
          TMT.ui.confirm('Régénérer le code ? L’ancien code et l’identifiant public ne fonctionneront plus ; vos abonnés actuels restent.', { ok: 'Régénérer', danger: true }).then(function (yes) {
            if (!yes) return;
            call('PUT', '/api/trade2/expert/settings', { regenerateCode: true }).then(function (r) { m.close(); openCode(r); return refresh2(); }, function (e) { flash(e.message, true); });
          });
        }));
        fields.appendChild(l);
        var dr = el('div', 't2Danger'); dr.appendChild(el('span', null, 'Désactiver le partage'));
        dr.appendChild(TMT.ui.removeBtn(function () {
          TMT.ui.confirm('Désactiver le partage ? Vos abonnés seront retirés et ne verront plus vos positions.', { ok: 'Désactiver', danger: true }).then(function (yes) {
            if (!yes) return;
            call('PUT', '/api/trade2/expert/settings', { enabled: false }).then(function () { m.close(); return refresh2(); }, function (e) { flash(e.message, true); });
          });
        }, 'Désactiver le partage'));
        fields.appendChild(dr);
      }
      m.body.appendChild(msg); m.body.appendChild(ok); dock = TMT.ui.dockEnregistrer(ok, m.veil);
      base = snapOf(newF(cfg)); // l'état ENREGISTRÉ : revenir ici depuis l'avertissement (Annuler) garde les modifications en cours
      refresh = function () {
        var w = !F.name.trim() ? 'Il manque le nom' : (on && snap() === base && !cfg.ackRequired) ? 'Enregistrer' : '';
        ok.textContent = w || (on ? 'Enregistrer' : 'Continuer'); ok.disabled = !!w; ok.classList.toggle('cmpBtnInactif', !!w);
      };
      ok.addEventListener('click', function () {
        msg.textContent = '';
        if (needsAck()) { showWarning(false); return; } // aucun envoi avant la confirmation
        ok.disabled = true;
        send(false).then(function () { m.close(); return refresh2(); }, function (e) { return fail(e, msg, refresh); });
      });
      refresh();
    }

    function payload(withAck, ackOnly) {
      var d = {};
      if (!ackOnly) {
        d = { displayName: F.name.trim(), mode: F.mode, showAmounts: F.amounts, delayHours: F.delay, hiddenSymbols: F.hs, hiddenSectors: F.hc };
        if (!cfg.enabled) { d.enabled = true; d.consent = true; }
      }
      if (withAck) { d.exposureAck = true; d.exposureAckVersion = cfg.exposureAckVersion; }
      return d;
    }
    function send(withAck, ackOnly) { return call('PUT', '/api/trade2/expert/settings', payload(withAck, ackOnly)); }
    // Le serveur répond 400 exposure_ack quand la reconnaissance manque ou que la version du texte a changé : on relit la version et on réaffiche l'avertissement.
    function fail(e, msg, refresh) {
      if (e.data && e.data.code === 'exposure_ack') {
        return call('GET', '/api/trade2/expert/settings').then(function (c) { cfg = c; showWarning(false, 'L’avertissement doit être lu et confirmé de nouveau (texte mis à jour). Relisez-le puis cochez la case.'); }, function (e2) { msg.textContent = e2.message; });
      }
      msg.textContent = e.message; if (refresh) refresh();
    }

    // Temps (b) : écran d'avertissement. Rien n'est envoyé avant la case cochée ET le bouton ; Annuler revient aux réglages (rien n'est perdu, rien n'est activé).
    function showWarning(ackOnly, note) {
      m.mode = 'warn'; m.render = null;
      m.title.textContent = 'Avant de devenir expert'; m.card.setAttribute('aria-label', 'Avant de devenir expert');
      body(null, note); F.ok = false;
      var wrap = el('div', 't2Fields'), nbH = ackOnly ? cfg.delayHours : F.delay, amounts = ackOnly ? cfg.showAmounts : F.amounts, mode = ackOnly ? cfg.mode : F.mode;
      var hs = (ackOnly ? cfg.hiddenSymbols : F.hs) || [], hc = (ackOnly ? cfg.hiddenSectors : F.hc) || [];
      m.body.appendChild(wrap);
      wrap.appendChild(el('p', 't2Note t2Para', 'Devenir expert permet à d’autres personnes de suivre votre portefeuille Trade. Lisez ce qui suit avant d’activer.'));
      var sg = el('div', 't2Group'); sg.appendChild(el('p', 'cmpBlockTitle', 'Vos réglages')); var sl = el('div', 't2List cmpGlass');
      sl.appendChild(row('Mode', null, modeText(mode))); sl.appendChild(row('Affichage', null, amounts ? 'Montants et quantités' : 'Pourcentages'));
      sl.appendChild(row('Délai', null, hoursText(nbH))); sl.appendChild(row('Masqués', null, countText(hc.length, 'secteur', 'secteurs') + ' · ' + countText(hs.length, 'position', 'positions')));
      sg.appendChild(sl); wrap.appendChild(sg);
      var g1 = el('div', 't2Group'); g1.appendChild(el('p', 'cmpBlockTitle', 'Ce que vos abonnés verront'));
      g1.appendChild(el('p', 't2Note', 'Selon vos réglages :'));
      g1.appendChild(bullets(['vos positions visibles et leur poids en pourcentage de la partie visible de votre portefeuille ;', 'les dates d’achat ;', 'les montants, les quantités et les prix seulement si vous choisissez de les montrer ;', 'votre nom d’affichage, jamais votre nom de famille.']));
      wrap.appendChild(g1);
      var g2 = el('div', 't2Group'); g2.appendChild(el('p', 'cmpBlockTitle', 'Ce qu’ils ne verront jamais'));
      g2.appendChild(bullets(['votre patrimoine, vos autres investissements et vos comptes ;', 'votre jeton Questrade et votre journal de synchronisation ;', 'les positions et les secteurs que vous masquez.'])); wrap.appendChild(g2);
      wrap.appendChild(lead('Délai :', (nbH === 0 ? 'vos abonnés voient votre portefeuille sans délai (réglable).' : 'vos abonnés voient votre portefeuille avec un retard de ' + hoursText(nbH) + ' (réglable).')));
      wrap.appendChild(lead('Mode « Avec mon code » :', 'quiconque possède votre code peut vous suivre sans que vous l’acceptiez. Ne diffusez le code qu’aux personnes de votre choix. Vous pouvez régénérer le code ou retirer un abonné à tout moment ; le retrait est immédiat.'));
      wrap.appendChild(lead('À savoir :', 'ce qu’un abonné a déjà vu peut avoir été noté ou capturé ; il n’est pas possible de le reprendre. Le statut « Expert » reste affiché dans les Paramètres de Trade tant qu’il est actif. Vous pouvez le désactiver à tout moment : vos abonnés sont alors retirés.'));
      var label = !cfg.enabled ? 'Activer le mode expert' : ackOnly ? 'Confirmer' : 'Confirmer et enregistrer';
      var msg = el('p', 't2Msg err'); msg.setAttribute('role', 'alert');
      var go = btn('cmpBtn cmpBtnInactif', label); go.disabled = true;
      wrap.appendChild(consentRow('Vous avez lu ce qui précède et vous choisissez de devenir expert.', function (v) { F.ok = v; go.disabled = !v; go.classList.toggle('cmpBtnInactif', !v); }));
      var cancel = btn('cmpBtn cmpBtnIdle', 'Annuler', function () { if (ackOnly) m.close(); else showForm(); });
      m.body.appendChild(msg); m.body.appendChild(cancel); m.body.appendChild(go); dock = TMT.ui.dockEnregistrer(go, m.veil);
      go.addEventListener('click', function () {
        if (!F.ok || go.disabled) return;
        go.disabled = true; go.classList.add('cmpBtnInactif'); msg.textContent = '';
        send(true, ackOnly).then(function (r) { m.close(); if (r && r.code && F.mode === 'code') openCode(r); /* le code ne sert qu'en mode « Avec mon code » ; en mode « Sur invitation », l'identifiant public reste dans « Mode expert » */ return refresh2().then(function () { if (r && r.code && F.mode !== 'code' && !ackOnly) flash('Mode expert activé. Votre identifiant public se trouve dans « Mode expert ».'); }); }, function (e) {
          go.disabled = !F.ok; go.classList.toggle('cmpBtnInactif', !F.ok);
          if (e.data && e.data.code === 'exposure_ack') return fail(e, msg, null);
          msg.textContent = e.message;
        });
      });
    }
    load1();
  }
  // Mes abonnés (prénom seulement) : accepter, refuser, retirer.
  function openFollowers() {
    var m = popup('Mes abonnés'), note = '', last = null;
    function act(method, url) { return call(method, url).then(function () { note = ''; return refresh2(); }, function (e) { note = e.message; paint(); }); }
    m.render = function () { call('GET', '/api/trade2/expert/followers').then(function (d) { last = d.followers || []; note = ''; paint(); }, function (e) { m.body.textContent = ''; m.body.appendChild(errBox(e, m.render)); }); };
    function frow(f, pending) {
      var r = el('div', 't2Row cmpSepRow t2Fol'), mm = el('span', 't2Main'); mm.appendChild(el('b', null, f.name || 'Abonné'));
      mm.appendChild(el('span', null, pending ? 'Demande du ' + dateLong(f.requestedAt) : 'Depuis le ' + dateLong(f.consentAt || f.requestedAt))); r.appendChild(mm);
      var a = el('span', 't2Acts'), base = '/api/trade2/expert/followers/' + encodeURIComponent(f.id);
      function b(txt, fn) { var x = btn('t2Leave', txt, fn); x.setAttribute('aria-label', txt + ' ' + (f.name || 'l’abonné')); return x; }
      if (pending) { a.appendChild(b('Accepter', function () { act('POST', base + '/accept'); })); a.appendChild(b('Refuser', function () { act('POST', base + '/refuse'); })); }
      else a.appendChild(b('Retirer', function () { TMT.ui.confirm('Retirer ' + (f.name || 'cet abonné') + ' ? Cette personne ne verra plus vos positions.', { ok: 'Retirer', danger: true }).then(function (yes) { if (yes) act('DELETE', base); }); }));
      r.appendChild(a); return r;
    }
    function paint() {
      var list = last || []; m.body.textContent = '';
      if (note) { var w = el('p', 't2Msg err', note); w.setAttribute('role', 'alert'); m.body.appendChild(w); }
      var pend = list.filter(function (f) { return f.status === 'pending'; }), acc = list.filter(function (f) { return f.status === 'accepted'; });
      if (!list.length) m.body.appendChild(el('p', 't2Empty', 'Personne ne vous suit pour l’instant.'));
      [['Demandes en attente', pend, true], ['Abonnés', acc, false]].forEach(function (s) {
        if (!s[1].length) return; var g = el('div', 't2Group'); g.appendChild(el('p', 'cmpBlockTitle', s[0])); var l = el('div', 't2List cmpGlass'); s[1].forEach(function (f) { l.appendChild(frow(f, s[2])); }); g.appendChild(l); m.body.appendChild(g);
      });
      m.body.appendChild(el('p', 't2Note', 'Vos abonnés ne voient que vos positions et votre nom d’affichage. Vous pouvez en retirer à tout moment.'));
    }
    m.body.appendChild(el('p', 't2Loading', 'Chargement…')); m.render();
  }
  // Échap ferme la fenêtre du dessus (le menu ouvert et les confirmations gardent la priorité).
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.defaultPrevented || page.classList.contains('hidden') || !live.length) return;
    if (document.querySelector('.cmpConfirmVeil:not(.t2Veil)') || document.querySelector('.t2Pick.open')) return;
    live[live.length - 1].close();
  });

  // ---------- ouverture / fermeture ----------
  function buildHeader() {
    head.textContent = '';
    var g = btn('cmpBtn cmpBtnIdle', 'Réglage module', openSettings); g.setAttribute('aria-label', 'Réglage module'); // 27 déc. 2026 (Gaspard) : le libellé remplace l'engrenage
    head.appendChild(g); // pas de croix ✕ ici (demande de Gaspard, 27 déc. 2026) : on quitte Trade par un volet de la barre ou par le tiroir (bouton « + » en bas à gauche), pas par Échap (il ne ferme que les fenêtres)
  }
  function open() {
    if (!(TMT.modules && TMT.modules.isOn && TMT.modules.isOn('trade2'))) return;
    page.classList.remove('hidden');
    if (!fab) {
      fab = btn('t2Fab', '', function () { sync(); }); fab.setAttribute('aria-label', 'Synchroniser'); fab.title = 'Synchroniser';
      fab.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12A9 9 0 0 1 18.5 5.8L21 8"/><path d="M21 3v5h-5"/><path d="M3 21v-5h5"/></svg>';
      fab.hidden = true; page.appendChild(fab);
    }
    buildHeader(); S.loaded = false; S.error = ''; render(); return refresh2();
  }
  function close() {
    page.classList.add('hidden'); clearTimeout(msgTimer); S.msg = '';
    live.slice().forEach(function (m) { m.close(); });
    document.querySelectorAll('.t2Veil').forEach(function (v) { v.remove(); });
    S.pf = null; S.positions = []; S.alloc = {}; S.log = null; S.skip = false; S.loaded = false; S.compare = false; S.autoSync = false; S.alerts = false; S.experts = { experts: [], pending: [] }; S.sel = ''; S.mine = null; S.paste = false; // aucune donnée financière gardée une fois la page fermée
    body.textContent = '';
  }
  document.addEventListener('click', function (e) { // un volet de la barre ou une autre ligne du tiroir : la page se ferme
    if (page.classList.contains('hidden')) return;
    if (e.target.closest && e.target.closest('#tabbarDrawer .tabBtn, .tabbar .tabBtn, #tabbarDrawer .cmpDrawerMod:not([data-screen="trade2"])')) close();
  }, true);
  document.addEventListener('tmt:modules', function () { if (!page.classList.contains('hidden') && !(TMT.modules && TMT.modules.isOn('trade2'))) close(); });

  // ---------- Retour de Questrade (connexion par bouton) : /?trade2=connected ou /?trade2=error&reason=denied|expired|exchange|unavailable ----------
  // L'adresse est nettoyée aussitôt (le paramètre ne se rejoue pas au rechargement) ; les autres paramètres (?notif=…) ne sont pas touchés.
  // La page Trade s'ouvre seulement une fois les modules connus (session active) et le module Trade activé ; sinon rien d'autre que le nettoyage.
  function handleReturn() {
    var q; try { q = new URLSearchParams(location.search); } catch (e) { return; }
    var res = q.get('trade2'), reason = q.get('reason');
    if (res !== 'connected' && res !== 'error') return;
    q.delete('trade2'); q.delete('reason');
    var rest = q.toString();
    try { history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash); } catch (e) { /* navigateur ancien */ }
    var tries = 0;
    (function wait() {
      var M = TMT.modules;
      if (M && M.trade2Allowed && M.trade2Allowed() && M.isOn('trade2')) return run();
      if (++tries < 40) setTimeout(wait, 500); // ~20 s ; au-delà : aucune action
    })();
    function run() {
      var p = open();
      if (!p) return;
      p.then(function () {
        if (res === 'connected') {
          flash('Questrade est connecté.');
          return S.broker && S.broker.connected ? sync() : null;
        }
        flash(Object.prototype.hasOwnProperty.call(RETURN_MSG, reason) ? RETURN_MSG[reason] : RETURN_MSG.failed, true, true);
      });
    }
  }
  handleReturn();

  TMT.openTrade2 = open;
  TMT.closeTrade2 = close;
})();
