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
  function block(activityId, key, onMsg, onChange) {
    var url = '/api/activities/' + activityId + '/rendez-vous/' + encodeURIComponent(key || '_');
    var root = el('div', 'catStrategie hidden');
    var head = el('button', 'activityEditRow cmpSepRow'); head.type = 'button';
    var chev = TMT.ui.chev(false); head.appendChild(el('span', null, tr('Rendez-vous'))); head.appendChild(chev);
    var body = el('div', 'catStrategieBody rdvBody hidden');
    root.appendChild(head); root.appendChild(body);
    head.addEventListener('click', function () { var show = body.classList.toggle('hidden') === false; TMT.ui.setChev(chev, show); });
    function say(m) { if (onMsg) onMsg(m || ''); }

    var data = null, st = null; // st : copie modifiable { enabled, duration, buffer, avail }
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
      if (!st.enabled) { body.appendChild(revertBtn()); return; }
      // 2. Durée et battement : une seule durée par lien, réglée au curseur
      body.appendChild(slider('Durée', DUR_MIN, DUR_MAX, function () { return st.duration; }, function (v) { st.duration = v; }));
      body.appendChild(slider('Battement', 0, BUF_MAX, function () { return st.buffer; }, function (v) { st.buffer = v; }));
      // 3. Disponibilités par jour (offertes aux clients) : interrupteur + nom du jour, puis la plage dessous
      body.appendChild(el('p', 'cmpBlockTitle', tr('Disponibilités')));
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
      body.appendChild(days);
      // 4. Lien à partager (créé à l'enregistrement)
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
    root.rdv = { dirty: function () { return !!data && !same(); }, save: function () { return TMT.api('PUT', url, st).then(function (d) { data = d; st = copy(d.settings); paint(); }); } };
    TMT.api('GET', url).then(function (d) { data = d; st = copy(d.settings); root.classList.remove('hidden'); paint(); }).catch(function () { root.remove(); });
    return root;
  }
  TMT.rendezVous = { block: block };
})();
