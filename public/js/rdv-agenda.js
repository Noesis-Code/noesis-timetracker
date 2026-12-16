// Prise de rendez-vous dans l'agenda (9 déc. 2026, maquettes P1 à P4 validées par Gaspard) : carte « Découvrir », panneau du bouton « Rendez-vous », fiche plein écran d'un rendez-vous ou d'un événement perso,
// bloc « Rendez-vous » du Bilan. Composants existants seulement (.cmpBtn, TMT.ui.closeBtn, .cmpChev, .cmpSepRow, .cmpBlockTitle, .statsSection, TMT.openEventForm en mode édition).
// Données : GET /api/rendez-vous/places, GET /api/rendez-vous/summary (Bilan), GET /api/rdv-bookings/:id, POST /api/rdv-bookings/:id/annuler, GET /api/calendar/user-events/:id.
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  function tr(s) { return typeof window.t === 'function' ? window.t(s) : s; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function api(m, u, b) { return TMT.api(m, u, b); }
  var LATER_KEY = 'tmt_rdv_plus_tard';
  function later() { try { return localStorage.getItem(LATER_KEY) === '1'; } catch (e) { return false; } }
  function summary() { return api('GET', '/api/rendez-vous/summary').catch(function () { return null; }); }

  // ---------- Agenda : carte « Découvrir » et bouton « Rendez-vous » du filtre (10 déc. 2026, maquette P6 validée par Gaspard) ----------
  // Le bouton est INVISIBLE tant qu'aucun endroit (activité, pôle ou secteur) n'a la prise de rendez-vous activée. Ensuite sa visibilité suit le filtre : un endroit activé vaut pour ses descendants
  // (activité > pôle > secteur), jamais pour ses ancêtres ni ses voisins. Données : GET /api/rendez-vous/places (réglages effectifs activés de cette personne).
  var places = null; // null = pas encore chargé (tout reste caché : pas de flash)
  // Cibles du filtre { act, pole, sector, sectorKey } : null = bouton caché ; { one: place } = un seul endroit (panneau Disponibilités / Liens) ; { many: [places] } = filtre « Tous ».
  function targets(f) {
    if (!places || !places.length) return null;
    f = f || {};
    if (f.act == null) return { many: places };
    var act = String(f.act), mine = places.filter(function (p) { return String(p.act) === act; });
    var actPlace = mine.filter(function (p) { return !p.pole; })[0];
    function one(scope) { return { one: { act: act, scope: scope } }; }
    if (f.pole == null) return actPlace ? one('_') : null;
    var poleKey = f.pole, sk = f.sectorKey || null;
    if (!sk && f.sector) { var m = mine.filter(function (p) { return p.pole === poleKey && p.sectorLabel === f.sector; })[0]; if (m) sk = m.sectorKey; }
    var polePlace = mine.filter(function (p) { return p.pole === poleKey && !p.sectorKey; })[0];
    if (!(f.sector || sk)) return actPlace || polePlace ? one(poleKey) : null;
    var secPlace = sk ? mine.filter(function (p) { return p.sectorKey === sk; })[0] : null;
    return actPlace || polePlace || secPlace ? one(sk || poleKey) : null;
  }
  // Panneau du bouton (mêmes composants que la maquette : .rdvAgendaList cmpGlass + .rdvAgendaLine cmpSepRow). open(act, scope, step) ouvre le pop-up.
  function panel(t, open, close) {
    var list = el('div', 'rdvAgendaList cmpGlass rdvAgendaPanel');
    function line(title, sub, fn) {
      var b = el('button', 'rdvAgendaLine cmpSepRow'); b.type = 'button';
      var x = el('span', 'rdvAgendaLineT'); x.appendChild(el('b', null, title)); x.appendChild(el('small', null, sub)); b.appendChild(x); b.appendChild(el('span', 'cmpChev'));
      b.addEventListener('click', function () { close(); fn(); }); list.appendChild(b);
    }
    if (t.one) {
      var o = t.one, here = places.filter(function (p) { return String(p.act) === o.act && (o.scope === '_' ? !p.pole : (p.sectorKey || p.pole) === o.scope); })[0];
      line(tr('Mes disponibilités'), tr('Durée et créneaux offerts'), function () { open(o.act, o.scope, 2); });
      line(tr('Mes liens de réservation'), here ? here.links + ' ' + tr(here.links > 1 ? 'liens' : 'lien') + ' · ' + here.bookings + ' ' + tr('rendez-vous') : tr('Disponibilités et liens'), function () { open(o.act, o.scope, 3); });
    } else t.many.forEach(function (p) {
      line([p.actName, p.poleLabel, p.sectorLabel].filter(Boolean).join(' › '), tr('Disponibilités et liens'), function () { open(p.act, p.sectorKey || p.pole || '_'); });
    });
    return list;
  }
  // Carte « Découvrir » (au-dessus de l'agenda) : visible tant que rien n'est activé et que « Plus tard » n'a pas été touché. openPopup() ouvre le pop-up (aujourdhui.js).
  function mount(openPopup) {
    var card = el('div', 'rdvAgendaCard cmpGlass hidden');
    card.appendChild(el('b', null, tr('Prise de rendez-vous')));
    card.appendChild(el('p', null, tr('Laissez vos clients réserver un moment avec vous, sans compte.')));
    var btns = el('div', 'rdvAgendaBtns'), go = el('button', 'cmpBtn', tr('Découvrir')), lt = el('button', 'cmpBtn cmpBtnInactif', tr('Plus tard'));
    go.type = 'button'; lt.type = 'button'; btns.appendChild(go); btns.appendChild(lt); card.appendChild(btns);
    go.addEventListener('click', function () { openPopup(); });
    lt.addEventListener('click', function () { try { localStorage.setItem(LATER_KEY, '1'); } catch (e) { /* stockage refusé : la carte reste */ } card.classList.add('hidden'); });
    var seq = 0;
    function refresh() {
      var n = ++seq;
      api('GET', '/api/rendez-vous/places').then(function (d) { return (d && d.places) || []; }, function () { return null; }).then(function (l) {
        if (n !== seq) return;
        places = l; card.classList.toggle('hidden', !l || l.length > 0 || later());
        document.dispatchEvent(new CustomEvent('tmt:rdvplaces'));
      });
    }
    document.addEventListener('tmt:events', refresh); refresh();
    return { card: card };
  }

  // ---------- Fiche plein écran ----------
  function longDate(iso) { var p = String(iso).split('-'), s = new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString(TMT.dateLocale || undefined, { weekday: 'long', day: 'numeric', month: 'long' }); return s.charAt(0).toUpperCase() + s.slice(1); }
  function hm(s) { return String(s || '').replace(/^0(\d:)/, '$1'); }
  function initials(n) { return String(n || '').trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase(); }
  function fiche(title, load) { // coque : titre + ✕ (R13) ; load(body, close, reload) remplit le corps
    var ov = el('div', 'rdvFiche'), head = el('div', 'rdvFicheHead'), body = el('div', 'rdvFicheBody');
    function close() { ov.remove(); }
    head.appendChild(el('h2', null, tr(title))); head.appendChild(TMT.ui.closeBtn(close, tr('Fermer'))); ov.appendChild(head); ov.appendChild(body); document.body.appendChild(ov);
    function reload() { load(body, close, reload); }
    reload();
  }
  function row(box, label, value, cls) { var r = el('div', 'rdvFicheRow cmpSepRow'); r.appendChild(el('span', null, tr(label))); r.appendChild(el('span', cls || null, value)); box.appendChild(r); return r; }
  function noteBox(label, text) { if (!text) return null; var b = el('div', 'rdvFicheBox'); b.appendChild(el('small', null, tr(label))); b.appendChild(el('p', null, text)); return b; }
  function say(m) { return TMT.ui.confirm(m, { ok: 'OK' }); }
  function affLabel(act, pole, sectorKey, sectorLabel) { // « Activité · Pôle · Secteur » ou « Aucun »
    if (act == null || act === '') return tr('Aucun');
    var a = ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (x) { return String(x.id) === String(act); })[0], parts = [a ? a.name : ''];
    var st = TMT.tasksScope ? TMT.tasksScope.struct() : null, ps = (st && st[String(act)]) || [], p = pole ? ps.filter(function (z) { return z.key === pole; })[0] : null;
    if (p) parts.push(p.label || p.key);
    if (sectorLabel) parts.push(sectorLabel);
    return parts.filter(Boolean).join(' · ') || tr('Aucun');
  }
  function openRdv(id) {
    fiche('Rendez-vous', function (body, close, reload) {
      api('GET', '/api/rdv-bookings/' + id).then(function (d) {
        body.textContent = '';
        var idb = el('div', 'rdvFicheId'); idb.appendChild(el('span', 'rdvFicheAv', initials(d.name)));
        var who = el('div'); who.appendChild(el('b', null, d.name || '')); who.appendChild(el('span', null, tr(d.client ? 'Compte Noèsis' : 'Sans compte Noèsis'))); idb.appendChild(who); body.appendChild(idb);
        var rows = el('div', 'rdvFicheRows'); body.appendChild(rows);
        row(rows, 'Date', longDate(d.date)); row(rows, 'Heure', hm(d.time) + ' – ' + hm(d.endTime) + (d.duration ? ' · ' + d.duration + ' min' : '')); row(rows, 'Réservé via', d.via || '—'); row(rows, 'Courriel', d.email || '—');
        var more = false, tog = el('button', 'rdvFicheMore'), extra = [], mod = null;
        tog.type = 'button'; rows.appendChild(tog);
        function paint() {
          extra.forEach(function (x) { x.remove(); }); extra = [];
          if (more) {
            var a = row(rows, 'Lien utilisé', String(d.linkUrl || '—').replace(/^https?:\/\//, ''), 'rdvFicheLink'), b = row(rows, 'Activité liée', d.activityName || '—'), c = row(rows, 'Calendrier', d.calendarName || '—');
            [a, b, c].forEach(function (x) { rows.insertBefore(x, tog); extra.push(x); });
          }
          tog.textContent = tr(more ? 'Moins de détails' : 'Plus de détails') + (more ? ' ▴' : ' ▾'); rows.appendChild(tog);
          if (mod) mod.classList.toggle('hidden', !more);
        }
        var nb = noteBox('Note du client', d.note);
        function build2() {
          if (nb) body.appendChild(nb);
          if (d.client) { // seulement avec un compte client (aujourd'hui : jamais)
            body.appendChild(el('p', 'cmpBlockTitle', tr('Associé par le client (compte Noèsis seulement)')));
            [['Pôle', d.client.pole], ['Secteur', d.client.sector]].forEach(function (x) {
              if (!x[1]) return; var o = typeof x[1] === 'string' ? { name: x[1] } : x[1], bx = el('div', 'rdvFicheBox'); bx.appendChild(el('small', null, tr(x[0]))); bx.appendChild(el('b', null, o.name || o.label || '')); if (o.description) bx.appendChild(el('p', null, o.description)); body.appendChild(bx);
            });
          }
          mod = el('button', 'cmpBtn hidden', tr('Modifier')); mod.type = 'button';
          mod.addEventListener('click', function () {
            var af = d.aff || {};
            TMT.openEventForm(d.date, { title: tr('Rendez-vous') + ' – ' + (d.name || ''), from: d.time, to: d.endTime, edit: { kind: 'rdv', id: d.id, note: d.note || '', act: af.act, pole: af.pole, sectorKey: af.sectorKey, sector: af.sector, duration: d.duration, name: d.name, email: d.email } }, reload);
          });
          var cn = el('button', 'cmpBtn rdvFicheCancel', tr('Annuler le rendez-vous')); cn.type = 'button';
          cn.addEventListener('click', function () {
            TMT.ui.confirm(tr('Annuler ce rendez-vous ? Le client sera prévenu par courriel.'), { ok: tr('Annuler le rendez-vous'), danger: true }).then(function (ok) {
              if (!ok) return;
              api('POST', '/api/rdv-bookings/' + d.id + '/annuler').then(function (r) {
                var p = r && r.mail === 'failed' ? say(tr('Le courriel n’a pas pu partir. Écrivez vous-même à') + ' ' + (d.name || '') + ' : ' + (d.email || '')) : Promise.resolve();
                p.then(function () { close(); document.dispatchEvent(new CustomEvent('tmt:events')); });
              }, function (e) { say((e && e.message) || tr('Erreur.')); });
            });
          });
          body.appendChild(mod); body.appendChild(cn);
        }
        build2(); tog.addEventListener('click', function () { more = !more; paint(); }); paint();
      }).catch(function () { body.textContent = ''; body.appendChild(el('p', 'hint', tr('Erreur.'))); });
    });
  }
  function openOwn(id) {
    fiche('Événement', function (body, close, reload) {
      var sc = TMT.tasksScope, ready = sc ? sc.load().catch(function () {}) : Promise.resolve();
      Promise.all([api('GET', '/api/calendar/user-events/' + id), ready]).then(function (r) {
        var d = r[0]; body.textContent = '';
        body.appendChild(el('h3', 'rdvFicheName', d.title || tr('Événement')));
        var rows = el('div', 'rdvFicheRows'); body.appendChild(rows);
        row(rows, 'Date', longDate(d.day)); row(rows, 'Heure', d.allDay ? tr('Journée entière') : hm(d.from) + ' – ' + hm(d.to));
        row(rows, 'Rattaché à', affLabel(d.activityId, d.poleKey, d.sectorKey, d.sectorLabel));
        var nb = noteBox('Note', d.note); if (nb) body.appendChild(nb);
        var mod = el('button', 'cmpBtn', tr('Modifier')); mod.type = 'button';
        mod.addEventListener('click', function () {
          TMT.openEventForm(d.day, { title: d.title, from: d.from, to: d.to, allDay: !!d.allDay, edit: { kind: 'own', id: id, note: d.note || '', act: d.activityId, pole: d.poleKey, sectorKey: d.sectorKey, sector: d.sectorLabel } }, reload);
        });
        body.appendChild(mod);
      }).catch(function () { body.textContent = ''; body.appendChild(el('p', 'hint', tr('Erreur.'))); });
    });
  }

  // ---------- Bilan : bloc « Rendez-vous » sous la Répartition (masqué tant que la prise de rendez-vous est éteinte) ----------
  function bilan() {
    var pie = document.getElementById('statsPieBlock'), tab = document.getElementById('tab-stats'); if (!pie || !tab) return;
    var blk = el('div', 'statsSection rdvBilan hidden'), tit = el('div', 'sectionTitleRow'); tit.appendChild(el('p', 'sectionTitle', tr('Rendez-vous'))); blk.appendChild(tit);
    blk.appendChild(el('p', 'hint', tr('Combien de personnes ouvrent votre lien, et combien réservent.')));
    var nums = el('div', 'rdvBilanNums'); blk.appendChild(nums); pie.parentNode.insertBefore(blk, pie.nextSibling);
    var seq = 0;
    function refresh() {
      if (tab.classList.contains('hidden')) return; var n = ++seq;
      summary().then(function (d) {
        if (n !== seq) return; var on = !!(d && d.enabled); blk.classList.toggle('hidden', !on); if (!on) return;
        nums.textContent = '';
        [[d.bookings, 'Rendez-vous'], [d.visits, 'Visites'], [(d.rate || 0) + ' %', 'Taux']].forEach(function (x) { var c = el('div'); c.appendChild(el('b', null, String(x[0] || 0))); c.appendChild(el('span', null, tr(x[1]))); nums.appendChild(c); });
      });
    }
    if (window.MutationObserver) new MutationObserver(refresh).observe(tab, { attributes: true, attributeFilter: ['class'] });
    refresh();
  }
  // 16 déc. 2026 (Émilien) : bloc « Rendez-vous » retiré de la page Statistiques du Chrono (les statistiques sont dans la feuille Rendez-vous).

  TMT.rdvAgenda = { mount: mount, targets: targets, panel: panel, openRdv: openRdv, openOwn: openOwn };
})();
