// Prise de rendez-vous (5 déc. 2026, décision d'Émilien, phase 1) : ligne « Rendez-vous » SOUS « Avancé » des réglages d'une activité, d'un pôle ou d'un secteur (Réglages > Activités).
// La ligne se déroule sur place (R36), fermée par défaut ; composants existants seulement (.activityEditRow, .cmpChev, .cmpSeg, .toggleSwitch, .cmpBtn, .cmpBlockTitle).
// Un secteur reprend les réglages de son pôle (et un pôle ceux de l'activité) tant qu'il n'a pas les siens ; « Reprendre ceux du pôle » rend l'héritage. Droits décidés par le serveur (server/lib/rendezvous.js).
// Les disponibilités sont OFFERTES aux clients (page publique /rdv/<jeton>) : ce n'est pas un horaire de tâches. Un rendez-vous pris devient une tâche du jour.
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  function tr(s) { return typeof window.t === 'function' ? window.t(s) : s; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  var DAYS = [[1, 'Lundi'], [2, 'Mardi'], [3, 'Mercredi'], [4, 'Jeudi'], [5, 'Vendredi'], [6, 'Samedi'], [7, 'Dimanche']]; // la semaine commence le lundi
  var DUR_MIN = 5, DUR_MAX = 240, BUF_MAX = 60; // minutes entières, pas d'une minute
  var DEF_FROM = '09:00', DEF_TO = '17:00';

  // key : '_' pour l'activité, sinon la clé du pôle ou du secteur. onMsg(texte) : message d'erreur. onChange() : appelé à chaque modification, pour que le bouton Enregistrer de la fiche (le seul) s'allume.
  // Le bloc n'a PAS de bouton Enregistrer : la fiche appelle root.rdv.dirty() puis root.rdv.save(). Il reste caché tant que le serveur n'a pas répondu et disparaît s'il refuse (pas responsable).
  function block(activityId, key, onMsg, onChange, onReady, onFail) {
    var url = '/api/activities/' + activityId + '/rendez-vous/' + encodeURIComponent(key || '_');
    var root = el('div', 'rdvBody hidden'), body = root; // le contenu seul : le pop-up (open) porte le titre, le choix de portée et Enregistrer
    function say(m) { if (onMsg) onMsg(m || ''); }

    var data = null, st = null, stepN = 1; // st : copie modifiable { enabled, duration, buffer, avail } ; stepN : étape de l'assistant (1 durée, 2 créneaux, 3 lien et message)
    function same() { return JSON.stringify(st) === JSON.stringify(data.settings); }
    function changed() { if (onChange) onChange(); }
    function slider(label, min, max, get, set) { // composant unique .cmpSlider (css/composants.css)
      var w = el('div', 'cmpSlider'), head = el('div', 'cmpSliderHead'), val = el('span', 'cmpSliderVal', get() + ' min');
      var r = el('input'); r.type = 'range'; r.min = min; r.max = max; r.step = 1; r.value = get(); r.setAttribute('aria-label', tr(label));
      r.addEventListener('input', function () { set(Number(r.value)); val.textContent = r.value + ' min'; changed(); });
      head.appendChild(el('span', null, tr(label))); head.appendChild(val); w.appendChild(head); w.appendChild(r);
      return w;
    }
    function paint() {
      body.textContent = '';
      if (data.inherited) body.appendChild(el('p', 'hint', tr(data.source === 'pole' ? 'Réglages du pôle.' : 'Réglages de l’activité.')));
      // 1. Actif
      var act = el('label', 'activityEditRow activityEditVis');
      var sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = st.enabled; cb.setAttribute('role', 'switch');
      sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack'));
      act.appendChild(el('span', null, tr('Prise de rendez-vous'))); act.appendChild(sw);
      cb.addEventListener('change', function () { st.enabled = cb.checked; paint(); changed(); });
      body.appendChild(act);
      if (!st.enabled) { stepN = 1; body.appendChild(revertBtn()); if (root.rdv && root.rdv.onStep) root.rdv.onStep(); return; }
      body.appendChild(el('p', 'hint', tr('Étape') + ' ' + stepN + ' ' + tr('sur') + ' 3'));
      // Étape 1 : durée et battement, réglés au curseur (valeur exacte en minutes, jamais une liste)
      if (stepN === 1) body.appendChild(slider('Durée', DUR_MIN, DUR_MAX, function () { return st.duration; }, function (v) { st.duration = v; }));
      if (stepN === 1) body.appendChild(slider('Battement', 0, BUF_MAX, function () { return st.buffer; }, function (v) { st.buffer = v; }));
      // 3. Disponibilités par jour (offertes aux clients) : interrupteur + nom du jour, puis la plage dessous
      // Étape 2 : les créneaux offerts
      if (stepN === 2) body.appendChild(el('p', 'cmpBlockTitle', tr('Disponibilités')));
      var days = el('div', 'rdvDays');
      DAYS.forEach(function (d) {
        var r = st.avail[String(d[0])];
        var row = el('div', 'rdvDay');
        var head = el('label', 'rdvDayHead' + (r ? ' on' : ''));
        var dsw = el('span', 'toggleSwitch'), dcb = el('input'); dcb.type = 'checkbox'; dcb.checked = !!r; dcb.setAttribute('role', 'switch');
        dsw.appendChild(dcb); dsw.appendChild(el('span', 'toggleSwitchTrack'));
        head.appendChild(el('span', null, tr(d[1]))); head.appendChild(dsw);
        dcb.addEventListener('change', function () { if (dcb.checked) st.avail[String(d[0])] = { from: DEF_FROM, to: DEF_TO }; else delete st.avail[String(d[0])]; paint(); changed(); });
        row.appendChild(head);
        if (r) {
          var rg = el('div', 'rdvRange');
          ['from', 'to'].forEach(function (f, k) {
            if (k) rg.appendChild(el('span', null, '–'));
            var i = el('input'); i.type = 'time'; i.step = 900; i.value = r[f]; i.setAttribute('aria-label', tr(d[1]) + ' ' + tr(f === 'from' ? 'de' : 'à'));
            i.addEventListener('change', function () { if (i.value) r[f] = i.value; else i.value = r[f]; changed(); });
            rg.appendChild(i);
          });
          row.appendChild(rg);
        }
        days.appendChild(row);
      });
      if (stepN === 2) body.appendChild(days);
      if (stepN === 3) paintLast();
      if (root.rdv && root.rdv.onStep) root.rdv.onStep();
    }
    function paintLast() {
      // 4. Message type du courriel envoyé au client (confirmation, déplacement, annulation)
      body.appendChild(el('p', 'cmpBlockTitle', tr('Message du courriel')));
      var ta = el('textarea', 'rdvMsg'); ta.rows = 3; ta.maxLength = 500; ta.value = st.message || ''; ta.placeholder = tr('Bonjour, voici les détails de ton rendez-vous.'); ta.setAttribute('aria-label', tr('Message du courriel'));
      ta.addEventListener('input', function () { st.message = ta.value; changed(); });
      body.appendChild(ta);
      // Lien à partager (créé à l'activation)
      if (!data.token) body.appendChild(el('p', 'hint', tr('Le lien apparaît dès que tu termines et actives.')));
      if (data.token) {
        var link = location.origin + '/rdv/' + data.token;
        var lrow = el('div', 'rdvLink');
        var inp = el('input'); inp.type = 'text'; inp.readOnly = true; inp.value = link; inp.setAttribute('aria-label', tr('Lien de réservation'));
        inp.addEventListener('focus', function () { inp.select(); });
        var cp = el('button', 'activityEditCancel', tr('Copier')); cp.type = 'button';
        cp.addEventListener('click', function () {
          var done = function () { cp.textContent = tr('Copié'); setTimeout(function () { cp.textContent = tr('Copier'); }, 1500); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, function () { inp.select(); });
          else { inp.select(); try { document.execCommand('copy'); done(); } catch (e) { /* sélectionné : copie manuelle */ } }
        });
        lrow.appendChild(inp); lrow.appendChild(cp); body.appendChild(lrow);
      }
      if (data.token && data.stats) { // trois chiffres : rendez-vous pris, visites (ouvertures du lien), taux
        body.appendChild(el('p', 'cmpBlockTitle', tr('Résultats')));
        var sr = el('div', 'rdvStats');
        [[data.stats.bookings, 'Rendez-vous'], [data.stats.visits, 'Visites'], [data.stats.rate + ' %', 'Taux']].forEach(function (x) { var c = el('div', 'rdvStat'); c.appendChild(el('b', null, String(x[0]))); c.appendChild(el('span', 'hint', tr(x[1]))); sr.appendChild(c); });
        body.appendChild(sr);
      }
      body.appendChild(revertBtn());
    }
    function revertBtn() { // « Reprendre l'héritage » : seulement pour un pôle ou un secteur qui a ses propres réglages
      var wrap = el('div', 'rdvSave');
      if (data.canRevert) {
        var rv = el('button', 'activityEditCancel', tr('Reprendre l’héritage')); rv.type = 'button';
        rv.addEventListener('click', function () { say(''); TMT.api('DELETE', url).then(function (d) { data = d; st = copy(d.settings); paint(); changed(); }).catch(function (e) { say(e && e.message); }); });
        wrap.appendChild(rv);
      }
      return wrap;
    }
    function copy(s) { return JSON.parse(JSON.stringify(s)); }
    root.rdv = { step: function () { return stepN; }, enabled: function () { return !!st && st.enabled; }, wasActive: function () { return !!data && !!data.settings.enabled; }, hasToken: function () { return !!data && !!data.token; }, goto: function (n) { stepN = Math.max(1, Math.min(3, n)); paint(); }, onStep: null, dirty: function () { return !!data && !same(); }, save: function () { return TMT.api('PUT', url, st).then(function (d) { data = d; st = copy(d.settings); paint(); }); } };
    TMT.api('GET', url).then(function (d) { data = d; st = copy(d.settings); root.classList.remove('hidden'); paint(); if (onReady) onReady(); }).catch(function (e) { if (onFail) onFail(e); else root.remove(); });
    return root;
  }
  // Pop-up « Rendez-vous » (7 déc. 2026, demande d'Émilien) : la ligne « Rendez-vous » de Avancé ouvre une fenêtre ; on y choisit la portée (toute l'activité, un pôle ou un secteur) puis on règle.
  // Un pôle ou un secteur sans réglages propres reprend ceux du niveau au-dessus ; le pop-up a son propre Enregistrer.
  function open(activityId, onSaved) {
    var veil = el('div', 'cmpConfirmVeil rdvVeil'), card = el('div', 'cmpConfirmCard cmpGlass rdvCard'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    var head = el('div', 'cmpConfirmHead rdvHead'), x = TMT.ui.closeBtn(null), back = el('button', 'rdvBack hidden', '‹'); back.type = 'button'; back.setAttribute('aria-label', tr('Précédent')); head.appendChild(back); head.appendChild(x);
    var sel = el('select', 'rdvScope'); sel.setAttribute('aria-label', tr('Portée'));
    var holder = el('div', 'rdvHolder'), msg = el('p', 'msg'), save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); save.type = 'button'; save.disabled = true;
    card.appendChild(head); card.appendChild(el('p', 'cmpBlockTitle', tr('Rendez-vous'))); card.appendChild(sel); card.appendChild(holder); card.appendChild(msg); card.appendChild(save);
    veil.appendChild(card);
    var cur = null, current = '_';
    // Bouton du bas : « Continuer » aux étapes 1 et 2 ; à l'étape 3 « Terminer et activer » (première activation) ou « Enregistrer » ; interrupteur éteint : « Enregistrer » seulement si quelque chose a changé.
    var finished = false; // vrai une fois enregistré : le lien est alors affiché, le bouton devient « Terminer »
    function sync() {
      if (!cur || !cur.rdv) return;
      var r = cur.rdv, on = r.enabled(), n = r.step(), d = r.dirty(), label, active;
      back.classList.toggle('hidden', !(on && n > 1));
      if (on && n < 3) { label = tr('Continuer'); active = true; }
      else if (on) { label = finished ? tr('Terminer') : tr(r.wasActive() ? 'Enregistrer' : 'Terminer et activer'); active = finished || d || !r.wasActive(); }
      else { label = tr('Enregistrer'); active = d; }
      save.textContent = label; save.disabled = !active; save.classList.toggle('cmpBtnInactif', !active);
    }
    function load(key) { current = key; finished = false; holder.textContent = ''; msg.textContent = ''; save.disabled = true; save.classList.add('cmpBtnInactif'); cur = block(activityId, key, function (m) { msg.textContent = m || ''; }, sync, function () { cur.rdv.onStep = sync; sync(); }); holder.appendChild(cur); }
    function add(v, label) { var o = el('option', null, label); o.value = v; sel.appendChild(o); }
    add('_', tr('Toute l’activité'));
    TMT.api('GET', '/api/objectifs/structure').then(function (st) {
      var a = ((st && st.activities) || []).filter(function (z) { return String(z.id) === String(activityId); })[0];
      ((a && a.poles) || []).forEach(function (p) { add(p.key, tr('Pôle') + ' : ' + p.label); (p.secteurs || []).forEach(function (s) { add(s.key, tr('Secteur') + ' : ' + s.label); }); });
    }).catch(function () { /* reste « Toute l'activité » */ });
    sel.addEventListener('change', function () {
      var to = sel.value;
      if (!(cur && cur.rdv.dirty())) { load(to); return; }
      TMT.ui.confirm(tr('Abandonner les changements non enregistrés ?'), { ok: tr('Abandonner'), danger: true }).then(function (ok) { if (ok) load(to); else sel.value = current; });
    });
    function close() { document.removeEventListener('keydown', onKey, true); veil.remove(); }
    function onKey(e) { if (e.key === 'Escape' && veil.isConnected && !document.querySelector('.cmpConfirmVeil:not(.rdvVeil)')) { e.preventDefault(); close(); } }
    x.addEventListener('click', close);
    veil.addEventListener('click', function (e) { if (e.target === veil) close(); });
    back.addEventListener('click', function () { cur.rdv.goto(cur.rdv.step() - 1); });
    save.addEventListener('click', function () {
      var r = cur.rdv;
      if (r.enabled() && r.step() < 3) { r.goto(r.step() + 1); return; }
      if (finished || (r.enabled() && !r.dirty() && r.wasActive())) { close(); if (onSaved) onSaved(); return; }
      save.disabled = true;
      r.save().then(function () { if (r.enabled() && r.hasToken()) { finished = true; sync(); } else { close(); if (onSaved) onSaved(); } }).catch(function (e) { msg.textContent = (e && e.message) || tr('Erreur.'); sync(); });
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(veil); load('_');
  }
  // Bloc « Rendez-vous » du panneau de modification d'une TÂCHE de rendez-vous (7 déc. 2026) : déplacer ou annuler ; le client est prévenu par courriel (serveur), repli visible si l'envoi échoue.
  // Caché tant que le serveur ne confirme pas que la tâche est bien un rendez-vous de cette personne.
  function taskBlock(task, onDone) {
    var root = el('div', 'rdvTask hidden');
    function fail(m) { return TMT.ui.confirm(m, { ok: 'OK' }); }
    function after(r) { // repli : si le courriel n'est pas parti, on le dit et on donne l'adresse
      var p = r && r.mail === 'failed' ? TMT.ui.confirm(tr('Le courriel n’a pas pu partir. Écris toi-même à') + ' ' + (r.name || '') + ' : ' + (r.email || ''), { ok: 'OK' }) : Promise.resolve();
      return p.then(function () { if (onDone) onDone(); });
    }
    TMT.api('GET', '/api/rendez-vous/' + task.id).then(function (d) {
      var p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: d.tz || 'America/Toronto', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(d.start)).forEach(function (x) { p[x.type] = x.value; });
      root.appendChild(el('p', 'cmpBlockTitle', tr('Rendez-vous')));
      root.appendChild(el('p', 'hint', (d.name || '') + (d.email ? ' · ' + d.email : '')));
      if (d.mail === 'failed') root.appendChild(el('p', 'hint', tr('Le courriel de confirmation n’a pas pu partir. Écris toi-même à') + ' ' + (d.email || '') + '.'));
      var di = el('input'); di.type = 'date'; di.value = p.year + '-' + p.month + '-' + p.day; di.setAttribute('aria-label', tr('Jour'));
      var ti = el('input'); ti.type = 'time'; ti.step = 300; ti.value = p.hour + ':' + p.minute; ti.setAttribute('aria-label', tr('Heure'));
      var rg = el('div', 'rdvRange'); rg.appendChild(di); rg.appendChild(el('span', null, '·')); rg.appendChild(ti);
      var mv = el('button', 'cmpBtn', tr('Déplacer')); mv.type = 'button';
      mv.addEventListener('click', function () {
        if (!di.value || !ti.value) return;
        mv.disabled = true;
        TMT.api('POST', '/api/rendez-vous/' + task.id + '/deplacer', { date: di.value, time: ti.value }).then(after, function (e) { mv.disabled = false; fail((e && e.message) || tr('Erreur.')); });
      });
      var cn = el('button', 'cmpBtn cmpBtnDanger', tr('Annuler le rendez-vous')); cn.type = 'button';
      cn.addEventListener('click', function () {
        TMT.ui.confirm(tr('Annuler ce rendez-vous ? Le client sera prévenu par courriel.'), { ok: tr('Annuler le rendez-vous'), danger: true }).then(function (ok) {
          if (!ok) return;
          TMT.api('POST', '/api/rendez-vous/' + task.id + '/annuler').then(after, function (e) { fail((e && e.message) || tr('Erreur.')); });
        });
      });
      root.appendChild(rg); root.appendChild(mv); root.appendChild(cn);
      root.classList.remove('hidden');
    }).catch(function () { root.remove(); });
    return root;
  }
  TMT.rendezVous = { block: block, open: open, taskBlock: taskBlock };
})();
