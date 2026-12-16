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

    var data = null, st = null, stepN = 1, adjDay = null; // st : copie modifiable { enabled, duration, buffer, avail } ; stepN : étape de l'assistant (1 durée, 2 créneaux, 3 lien et message)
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
      if (stepN === 1) autoTasksBlock();
      // 3. Disponibilités par jour (offertes aux clients) : interrupteur + nom du jour, puis la plage dessous
      // Étape 2 : les créneaux offerts
      if (stepN === 2) { body.appendChild(el('p', 'cmpBlockTitle', tr('Un jour précis'))); body.appendChild(dayAdjust()); body.appendChild(el('p', 'cmpBlockTitle', tr('Semaine type'))); }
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
    // Tâches de chaque rendez-vous (9 déc. 2026, maquettes P3/P4) : interrupteur, nombre de tâches (1 à 5), une carte par tâche (titre, durée en minutes, moment). Réglages `autoTasks` et `tasks`.
    var TASKS_MAX = 5, openTask = -1;
    var WHEN = [['veille', 'la veille'], ['jour', 'le jour même'], ['lendemain', 'le lendemain']];
    var TASK_DEFS = [{ title: 'Préparer le rendez-vous', minutes: 15, when: 'veille' }, { title: 'Envoyer le compte rendu', minutes: 10, when: 'lendemain' }];
    function whenLabel(w) { var x = WHEN.filter(function (k) { return k[0] === w; })[0]; return tr(x ? x[1] : WHEN[1][1]); }
    function newTask(n) { var d = TASK_DEFS[n]; return d ? { title: tr(d.title), minutes: d.minutes, when: d.when } : { title: tr('Tâche') + ' ' + (n + 1), minutes: 15, when: 'jour' }; }
    function autoTasksBlock() {
      var row = el('label', 'activityEditRow activityEditVis'), sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!st.autoTasks; cb.setAttribute('role', 'switch');
      sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack')); row.appendChild(el('span', null, tr('Créer des tâches pour chaque rendez-vous'))); row.appendChild(sw);
      cb.addEventListener('change', function () { st.autoTasks = cb.checked; if (cb.checked && !(st.tasks && st.tasks.length)) st.tasks = [newTask(0)]; openTask = -1; paint(); changed(); });
      body.appendChild(row);
      if (!st.autoTasks) return;
      var list = st.tasks = st.tasks || [];
      var stp = el('div', 'rdvStep'), ctl = el('span', 'rdvStepCtl'), minus = el('button', null, '−'), plus = el('button', null, '+'), num = el('b', null, String(list.length));
      minus.type = 'button'; plus.type = 'button'; minus.setAttribute('aria-label', tr('Moins')); plus.setAttribute('aria-label', tr('Plus'));
      minus.disabled = list.length <= 1; plus.disabled = list.length >= TASKS_MAX;
      minus.addEventListener('click', function () { if (list.length > 1) { list.pop(); openTask = -1; paint(); changed(); } });
      plus.addEventListener('click', function () { if (list.length < TASKS_MAX) { list.push(newTask(list.length)); paint(); changed(); } });
      ctl.appendChild(minus); ctl.appendChild(num); ctl.appendChild(plus); stp.appendChild(el('span', null, tr('Nombre de tâches'))); stp.appendChild(ctl); body.appendChild(stp);
      list.forEach(function (tk, i) {
        var card = el('div', 'rdvTaskCard' + (openTask === i ? ' open' : '')), head = el('button', 'rdvTaskHead'); head.type = 'button'; head.setAttribute('aria-expanded', openTask === i ? 'true' : 'false');
        head.appendChild(el('small', null, tr('Tâche') + ' ' + (i + 1)));
        if (openTask !== i) { head.appendChild(el('b', null, tk.title || tr('Tâche') + ' ' + (i + 1))); head.appendChild(el('span', null, tr('Durée') + ' ' + tk.minutes + ' min · ' + whenLabel(tk.when))); }
        head.addEventListener('click', function () { openTask = openTask === i ? -1 : i; paint(); });
        card.appendChild(head);
        if (openTask === i) {
          var ti = el('input'); ti.type = 'text'; ti.maxLength = 100; ti.value = tk.title || ''; ti.setAttribute('aria-label', tr('Titre'));
          ti.addEventListener('input', function () { tk.title = ti.value; changed(); });
          var mi = el('input'); mi.type = 'number'; mi.min = 5; mi.max = 240; mi.step = 5; mi.value = tk.minutes; mi.setAttribute('aria-label', tr('Durée') + ' (min)');
          mi.addEventListener('input', function () { var v = Math.round(Number(mi.value)); if (v >= 1 && v <= 240) { tk.minutes = v; changed(); } });
          var seg = el('div', 'cmpSeg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Moment'));
          WHEN.forEach(function (w) { var b = el('button', null, tr(w[1])); b.type = 'button'; b.setAttribute('aria-pressed', tk.when === w[0] ? 'true' : 'false'); b.addEventListener('click', function () { tk.when = w[0]; paint(); changed(); }); seg.appendChild(b); });
          var mrow = el('label', 'rdvTaskMin'); mrow.appendChild(el('span', null, tr('Durée') + ' (min)')); mrow.appendChild(mi);
          card.appendChild(ti); card.appendChild(mrow); card.appendChild(seg);
        }
        body.appendChild(card);
      });
    }
    // Un jour précis : on touche une heure pour l'offrir ou la retirer ; une heure déjà prise est grisée. Sans réglage du jour : la semaine type.
    function isoPlus(n) { var d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
    function wdOf(iso) { var p = iso.split('-').map(Number); return ((new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay() + 6) % 7) + 1; }
    function toM(t) { var p = t.split(':'); return Number(p[0]) * 60 + Number(p[1]); }
    function toT(m) { return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); }
    function rangeGrid(r) { var out = []; if (!r) return out; for (var m = toM(r.from); m + st.duration <= toM(r.to); m += st.duration + st.buffer) out.push(toT(m)); return out; }
    function dayAdjust() {
      var box = el('div', 'rdvAdj'), chips = el('div', 'rdvChips'), grid = el('div', 'rdvSlots');
      var NAMES = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
      if (!adjDay) adjDay = isoPlus(0);
      for (var i = 0; i < 28; i++) (function (iso) {
        var p = iso.split('-').map(Number), b = el('button', 'rdvChip', NAMES[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()] + ' ' + p[2]); b.type = 'button'; b.setAttribute('aria-pressed', iso === adjDay ? 'true' : 'false');
        b.addEventListener('click', function () { adjDay = iso; paint(); });
        chips.appendChild(b);
      })(isoPlus(i));
      var base = rangeGrid(st.avail[String(wdOf(adjDay))]), ov = (st.slots = st.slots || {})[adjDay] || {};
      var cand = base.length ? base.slice() : rangeGrid({ from: DEF_FROM, to: DEF_TO });
      Object.keys(ov).forEach(function (t) { if (cand.indexOf(t) < 0) cand.push(t); });
      cand.sort(); var taken = (data.taken && data.taken[adjDay]) || [], spans = (data.takenSpans && data.takenSpans[adjDay]) || [], other = (data.elsewhere && data.elsewhere[adjDay]) || [];
      // Chevauchement (durée + battement de chaque côté) : un rendez-vous déjà pris grise l'heure ; une heure offerte ailleurs demande confirmation (champs absents = rien).
      function clash(t, o) { var B = Math.max(st.buffer, o.buffer || 0), s0 = toM(t), o0 = toM(o.time); return s0 < o0 + (o.duration || 0) + B && s0 + st.duration + B > o0; }
      function wheres(t) { var seen = [], out = []; other.forEach(function (o) { if (clash(t, o) && seen.indexOf(o.where) < 0) { seen.push(o.where); out.push('« ' + o.where + ' »'); } }); return out; }
      cand.forEach(function (t) {
        var offered = ov[t] === true || (base.indexOf(t) >= 0 && ov[t] !== false), b = el('button', 'rdvSlot', t.replace(/^0/, '')); b.type = 'button';
        b.setAttribute('aria-pressed', offered ? 'true' : 'false');
        var busy = taken.indexOf(t) >= 0 || spans.some(function (o) { var B = st.buffer, o0 = toM(o.time), s0 = toM(t); return s0 < o0 + o.duration + B && s0 + st.duration + B > o0; });
        if (busy) { b.disabled = true; b.setAttribute('aria-label', t + ' ' + tr('pris')); b.classList.add('taken'); }
        b.addEventListener('click', function () {
          var w = offered ? [] : wheres(t);
          if (w.length) { // heure déjà offerte pour un AUTRE endroit de la même personne : confirmer, sinon l'heure n'est pas cochée
            TMT.ui.confirm(tr('Cette heure est déjà offerte pour') + ' ' + w.join(', ') + '. ' + tr('Êtes-vous sûr de vouloir bloquer deux créneaux pour des activités différentes ? Si un rendez-vous est pris, l’heure sera bloquée pour les deux.'), { choices: [{ value: 'oui', label: tr('Oui, bloquer les deux') }, { value: false, label: tr('Annuler'), quiet: true }] }).then(function (v) { if (v === 'oui') apply(); });
          } else apply();
        });
        function apply() {
          var o = st.slots[adjDay] = st.slots[adjDay] || {}, inBase = base.indexOf(t) >= 0;
          if (offered) { if (inBase) o[t] = false; else delete o[t]; } else { if (inBase) delete o[t]; else o[t] = true; }
          if (!Object.keys(o).length) delete st.slots[adjDay];
          paint(); changed();
        }
        grid.appendChild(b);
      });
      box.appendChild(chips); box.appendChild(grid);
      box.appendChild(el('p', 'hint', tr('Touchez une heure pour l’offrir ou la retirer. Une heure grisée est déjà prise.')));
      return box;
    }
    function copyRow(link, label) {
      var lrow = el('div', 'rdvLink'), inp = el('input'); inp.type = 'text'; inp.readOnly = true; inp.value = link; inp.setAttribute('aria-label', tr(label));
      inp.addEventListener('focus', function () { inp.select(); });
      var cp = el('button', 'activityEditCancel', tr('Copier')); cp.type = 'button';
      cp.addEventListener('click', function () {
        var done = function () { cp.textContent = tr('Copié'); setTimeout(function () { cp.textContent = tr('Copier'); }, 1500); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, function () { inp.select(); });
        else { inp.select(); try { document.execCommand('copy'); done(); } catch (e) { /* sélectionné : copie manuelle */ } }
      });
      lrow.appendChild(inp); lrow.appendChild(cp); return lrow;
    }
    // Plateformes : un lien de réservation par plateforme (Zoom, Teams, téléphone…) ; le client ne la saisit pas, elle vient du lien.
    function platformsBlock() {
      var wrap = el('div', 'rdvPlats');
      body.appendChild(el('p', 'cmpBlockTitle', tr('Plateformes')));
      st.platforms = st.platforms || [];
      st.platforms.forEach(function (pl, i) {
        var row = el('div', 'rdvPlat');
        var nm = el('input'); nm.type = 'text'; nm.maxLength = 40; nm.value = pl.name || ''; nm.placeholder = tr('Nom (Zoom, Teams…)'); nm.setAttribute('aria-label', tr('Nom de la plateforme'));
        nm.addEventListener('input', function () { pl.name = nm.value; changed(); });
        var ur = el('input'); ur.type = 'text'; ur.maxLength = 300; ur.value = pl.url || ''; ur.placeholder = 'https://'; ur.setAttribute('aria-label', tr('Adresse de la réunion'));
        ur.addEventListener('input', function () { pl.url = ur.value; changed(); });
        var rm = el('button', 'cmpRemove'); rm.type = 'button'; rm.setAttribute('aria-label', tr('Supprimer'));
        rm.addEventListener('click', function () { st.platforms.splice(i, 1); paint(); changed(); });
        row.appendChild(rm); row.appendChild(nm); row.appendChild(ur);
        var tk = pl.id && data.platformLinks && data.platformLinks[pl.id];
        if (tk) row.appendChild(copyRow(location.origin + '/rdv/' + tk, 'Lien de réservation'));
        wrap.appendChild(row);
      });
      if (st.platforms.length < 5) { var add = el('button', 'activityEditCancel', tr('Ajouter une plateforme')); add.type = 'button'; add.addEventListener('click', function () { st.platforms.push({ name: '', url: '' }); paint(); changed(); }); wrap.appendChild(add); }
      body.appendChild(wrap);
    }
    function paintLast() {
      // 4. Message type du courriel envoyé au client (confirmation, déplacement, annulation)
      body.appendChild(el('p', 'cmpBlockTitle', tr('Message du courriel')));
      var ta = el('textarea', 'rdvMsg'); ta.rows = 3; ta.maxLength = 500; ta.value = st.message || ''; ta.placeholder = tr('Bonjour, voici les détails de votre rendez-vous.'); ta.setAttribute('aria-label', tr('Message du courriel'));
      ta.addEventListener('input', function () { st.message = ta.value; changed(); });
      body.appendChild(ta);
      platformsBlock();
      // Lien à partager (créé à l'activation)
      if (!data.token) body.appendChild(el('p', 'hint', tr('Le lien apparaît dès que vous terminez et activez.')));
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
  function open(activityId, onSaved, startStep, scopeKey) { // scopeKey (facultatif) : portée pré-sélectionnée ('_', clé de pôle ou de secteur) ; startStep (2 ou 3, facultatif) : étape ouverte d'emblée (carte « Prise de rendez-vous » de l'agenda)
    var veil = el('div', 'cmpConfirmVeil rdvVeil'), card = el('div', 'cmpConfirmCard cmpGlass rdvCard'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    var head = el('div', 'cmpConfirmHead rdvHead'), x = TMT.ui.closeBtn(null), back = el('button', 'rdvBack hidden', '‹'); back.type = 'button'; back.setAttribute('aria-label', tr('Précédent')); head.appendChild(back); head.appendChild(x);
    var sel = el('div', 'tasksFilter'); // portée : cascade commune du filtre de Tâches (TMT.scopeFilter, activité fixe) : « Tous les pôles » = l'activité, puis pôle, puis « Tous les secteurs » ou un secteur
    var holder = el('div', 'rdvHolder'), msg = el('p', 'msg'), save = el('button', 'cmpBtn cmpBtnInactif', tr('Enregistrer')); save.type = 'button'; save.disabled = true;
    // Deux feuilles (16 déc. 2026, Émilien) : Réglages, et à droite Statistiques (tableau simple : rendez-vous par semaine, par période, par année, sur plusieurs années).
    var setPane = el('div', 'rdvPane'), statPane = el('div', 'rdvPane hidden rdvHist'), seg = el('div', 'cmpSeg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', tr('Feuille'));
    var segS = el('button', null, tr('Réglages')), segT = el('button', null, tr('Statistiques')); segS.type = segT.type = 'button'; segS.setAttribute('aria-pressed', 'true'); segT.setAttribute('aria-pressed', 'false'); segS.className = 'active'; seg.appendChild(segS); seg.appendChild(segT);
    setPane.appendChild(sel); setPane.appendChild(holder); setPane.appendChild(msg); setPane.appendChild(save);
    card.appendChild(head); card.appendChild(el('p', 'cmpBlockTitle', tr('Rendez-vous'))); card.appendChild(seg); card.appendChild(setPane); card.appendChild(statPane);
    function table(title, rows) {
      statPane.appendChild(el('p', 'cmpBlockTitle', tr(title))); var tb = el('div', 'retTable');
      rows.forEach(function (r) { var row = el('div', 'retTRow'); row.appendChild(el('span', 'retLabel', r[0])); row.appendChild(el('span', 'retVal', String(r[1]))); tb.appendChild(row); });
      statPane.appendChild(tb);
    }
    function paintStats() {
      statPane.textContent = ''; statPane.appendChild(el('p', 'hint', tr('Chargement…')));
      TMT.api('GET', '/api/activities/' + encodeURIComponent(activityId) + '/rendez-vous/' + encodeURIComponent(current) + '/historique').then(function (h) {
        statPane.textContent = '';
        table('Par semaine', h.weeks.map(function (w) { return [tr('Semaine') + ' ' + w.n + ' · ' + w.year, w.count]; }));
        table('Par période', h.periods.map(function (q) { return [tr('Période') + ' ' + q.n + ' · ' + q.year, q.count]; }));
        table('Par année', h.years.map(function (y) { return [String(y.year), y.count]; }));
        statPane.appendChild(el('p', 'hint', tr('Total') + ' : ' + h.total));
      }).catch(function () { statPane.textContent = ''; statPane.appendChild(el('p', 'hint', tr('Statistiques indisponibles pour le moment.'))); });
    }
    function showPane(stats) { setPane.classList.toggle('hidden', stats); statPane.classList.toggle('hidden', !stats); segS.setAttribute('aria-pressed', stats ? 'false' : 'true'); segT.setAttribute('aria-pressed', stats ? 'true' : 'false'); segS.classList.toggle('active', !stats); segT.classList.toggle('active', stats); if (stats) paintStats(); }
    segS.addEventListener('click', function () { showPane(false); }); segT.addEventListener('click', function () { showPane(true); });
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
    function load(key) { current = key; finished = false; holder.textContent = ''; msg.textContent = ''; save.disabled = true; save.classList.add('cmpBtnInactif'); cur = block(activityId, key, function (m) { msg.textContent = m || ''; }, sync, function () { cur.rdv.onStep = sync; if (startStep) { var n0 = startStep; startStep = 0; if (cur.rdv.enabled()) cur.rdv.goto(n0); } sync(); }); holder.appendChild(cur); }
    var struct = null, fv = { open: false, browse: String(activityId), pole: null, page: 0 };
    function filtOf(key) { // portée courante → choix du filtre ('_' = activité ; clé de pôle ; clé de secteur)
      var f = { act: String(activityId), pole: null, sector: null };
      ((struct && struct[String(activityId)]) || []).forEach(function (p) {
        if (p.key === key) { f.pole = p.key; f.poleLabel = p.label; }
        (p.secteurs || []).forEach(function (x) { if (x.key === key) { f.pole = p.key; f.poleLabel = p.label; f.sector = x.label; f.sectorKey = x.key; } });
      });
      return f;
    }
    function paintScope() { TMT.scopeFilter.paint(sel, sctx); }
    function pick(next) { // choix final : le panneau se ferme ; changer de portée avec des modifications non enregistrées demande confirmation
      fv.open = false; fv.pole = null; fv.page = 0; paintScope();
      var to = next.sectorKey || next.pole || '_';
      if (to === current) return;
      if (!(cur && cur.rdv.dirty())) { load(to); paintScope(); return; }
      TMT.ui.confirm(tr('Abandonner les changements non enregistrés ?'), { ok: tr('Abandonner'), danger: true }).then(function (ok) { if (ok) { load(to); paintScope(); } });
    }
    var sctx = { view: fv, fixedAct: String(activityId), filt: function () { return filtOf(current); },
      data: function (a) { var d = TMT.scopeFilter.structData(struct, a); return d; }, poleColor: function (a, k) { return TMT.scopeFilter.poleColor(struct, a, k); },
      apply: pick, repaint: paintScope, onOpen: function () {} };
    TMT.api('GET', '/api/objectifs/structure').then(function (r) {
      struct = {}; ((r && r.activities) || []).forEach(function (a) { struct[String(a.id)] = a.poles || []; });
      paintScope();
    }).catch(function () { struct = {}; paintScope(); });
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
      r.save().then(function () { document.dispatchEvent(new CustomEvent('tmt:events')); /* le bouton Rendez-vous de Tâches relit les endroits activés, aussi depuis Réglages */ if (r.enabled() && r.hasToken()) { finished = true; sync(); } else { close(); if (onSaved) onSaved(); } }).catch(function (e) { msg.textContent = (e && e.message) || tr('Erreur.'); sync(); });
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(veil); load(scopeKey || '_');
  }
  // Bloc « Rendez-vous » du panneau de modification d'une TÂCHE de rendez-vous (7 déc. 2026) : déplacer ou annuler ; le client est prévenu par courriel (serveur), repli visible si l'envoi échoue.
  // Caché tant que le serveur ne confirme pas que la tâche est bien un rendez-vous de cette personne.
  function taskBlock(task, onDone) {
    var root = el('div', 'rdvTask hidden');
    function fail(m) { return TMT.ui.confirm(m, { ok: 'OK' }); }
    function after(r) { // repli : si le courriel n'est pas parti, on le dit et on donne l'adresse
      var p = r && r.mail === 'failed' ? TMT.ui.confirm(tr('Le courriel n’a pas pu partir. Écrivez directement à') + ' ' + (r.name || '') + ' : ' + (r.email || ''), { ok: 'OK' }) : Promise.resolve();
      return p.then(function () { if (onDone) onDone(); });
    }
    TMT.api('GET', '/api/rendez-vous/' + task.id).then(function (d) {
      var p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: d.tz || 'America/Toronto', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(d.start)).forEach(function (x) { p[x.type] = x.value; });
      root.appendChild(el('p', 'cmpBlockTitle', tr('Rendez-vous')));
      root.appendChild(el('p', 'hint', (d.name || '') + (d.email ? ' · ' + d.email : '')));
      if (d.mail === 'failed') root.appendChild(el('p', 'hint', tr('Le courriel de confirmation n’a pas pu partir. Écrivez directement à') + ' ' + (d.email || '') + '.'));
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
