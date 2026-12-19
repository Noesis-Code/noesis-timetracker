/* Discussion avec Noèsis (19 déc. 2026, Émilien) : ouverte par le N (#tabbarAi), pop-up centré (forme A validée), ✕ en haut à droite.
   UNE discussion par volet (Temps et Capital partagent la leur), la MÊME Noèsis partout ; fil persisté par compte (GET/POST /api/discussion-noesis).
   Composants communs réutilisés : .communityMembersModal / .cmpGlass / .cmpClose / .cmpSend (R29), messages .discussionMsg du verre calme, barre d'écriture .tasksComposer. */
(function () {
  'use strict';
  var TMT = window.TMT || (window.TMT = {});
  var tr = function (s) { return (typeof TMT.tr === 'function') ? TMT.tr(s) : s; };
  var TITRES = { 'temps-capital': 'Temps · Capital', graphique: 'Graphique', objectifs: 'Objectifs', taches: 'Tâches', client: 'Client', team: 'Team' };
  var ui = null, volet = null, files = [], busy = false;

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function shown(id) { var n = document.getElementById(id); return !!n && !n.classList.contains('hidden'); }

  // Volet courant : une clé par discussion (Temps et Capital ensemble).
  function voletCourant() {
    if (document.querySelector('.otWrap:not(.hidden)')) return 'graphique';
    if (shown('tab-compta')) return 'temps-capital';
    var b = document.querySelector('.tabbar .tabBtn.active'), t = b ? b.getAttribute('data-tab') : 'chrono';
    return { chrono: 'temps-capital', bilan: 'graphique', objectives: 'objectifs', tasks: 'taches', community: 'client' }[t] || 'team';
  }

  function build() {
    var root = el('div', 'communityMembersModal hidden dnModal'); root.id = 'noesisDiscussion'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
    var card = el('div', 'communityMembersModalCard cmpGlass dnCard');
    var head = el('div', 'communityMembersModalHeader dnHead');
    var tag = el('button', 'dnTag'); tag.type = 'button'; tag.setAttribute('aria-haspopup', 'listbox'); tag.setAttribute('aria-expanded', 'false');
    var menu = el('div', 'dnMenu hidden cmpGlass'); menu.setAttribute('role', 'listbox');
    var close = el('button', 'cmpClose'); close.type = 'button'; close.setAttribute('aria-label', tr('Fermer'));
    head.appendChild(tag); head.appendChild(close); head.appendChild(menu);
    var thread = el('div', 'discussionList chatThread dnThread'); thread.setAttribute('aria-live', 'polite');
    var chips = el('div', 'dnChips');
    var bar = el('div', 'tasksComposer dnBar');
    var clip = el('label', 'tasksClip cmpSymbol'); clip.title = tr('Joindre une photo, un reçu ou un PDF'); clip.setAttribute('aria-label', tr('Joindre une photo, un reçu ou un PDF'));
    clip.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
    var pick = el('input', 'hidden'); pick.type = 'file'; pick.multiple = true; pick.accept = 'image/*,application/pdf'; clip.appendChild(pick);
    var text = el('textarea', 'tasksText'); text.rows = 1; text.maxLength = 2000; text.placeholder = tr('Message à Noèsis…');
    var send = el('button', 'cmpSend'); send.type = 'button'; send.setAttribute('aria-label', tr('Envoyer'));
    bar.appendChild(clip); bar.appendChild(text); bar.appendChild(send);
    card.appendChild(head); card.appendChild(thread); card.appendChild(chips); card.appendChild(bar);
    root.appendChild(card); document.body.appendChild(root);
    ui = { root: root, tag: tag, menu: menu, thread: thread, chips: chips, text: text, send: send, pick: pick };
    tag.addEventListener('click', function () { var o = menu.classList.contains('hidden'); menu.classList.toggle('hidden', !o); tag.setAttribute('aria-expanded', o ? 'true' : 'false'); });
    Object.keys(TITRES).forEach(function (k) {
      var it = el('button', 'dnMenuItem', tr(TITRES[k])); it.type = 'button'; it.setAttribute('role', 'option'); it.setAttribute('data-volet', k);
      it.addEventListener('click', function () { menu.classList.add('hidden'); tag.setAttribute('aria-expanded', 'false'); allerVolet(k); });
      menu.appendChild(it);
    });
    close.addEventListener('click', hide);
    root.addEventListener('click', function (e) { if (e.target === root) hide(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !root.classList.contains('hidden')) hide(); });
    send.addEventListener('mousedown', function (e) { e.preventDefault(); });
    send.addEventListener('click', envoyer);
    text.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); envoyer(); } });
    pick.addEventListener('change', onPick);
  }

  function bubble(m) {
    var mine = m.role === 'user';
    var card = el('div', 'discussionMsg feedPost dnMsg' + (mine ? ' dnMine' : ' dnNoesis'));
    if (m.text) card.appendChild(el('div', 'discussionMsgBody', m.text));
    (m.files || []).forEach(function (f) { card.appendChild(el('div', 'attachmentName dnFile', '📎 ' + f.name)); });
    if (m.proposals) m.proposals.forEach(function (p, i) { card.appendChild(proposal(m, p, i)); });
    return card;
  }
  // Proposition de Noèsis : avant / après, validée ou refusée par l'utilisateur (seul moment où quelque chose est enregistré).
  function aller(cible) { // conduit à l'écran voulu, depuis n'importe quel volet
    var tab = { temps: 'chrono', graphique: 'bilan', modeles: 'bilan', objectifs: 'objectives', taches: 'tasks' }[cible], b = tab && document.querySelector('.tabbar .tabBtn[data-tab="' + tab + '"]');
    hide(); if (b) b.click();
    if (cible === 'modeles') window.setTimeout(function () { if (TMT.objectifsTemps && TMT.objectifsTemps.openModels) TMT.objectifsTemps.openModels(); }, 400);
  }
  function proposal(m, p, i) {
    var box = el('div', 'dnProp'); box.appendChild(el('div', 'dnPropTitle', tr(p.titre || '')));
    if (p.avant) { var a = el('div', 'dnPropRow'); a.appendChild(el('span', 'dnPropLbl', tr('Avant'))); a.appendChild(el('span', '', tr(p.avant))); box.appendChild(a); }
    var n = el('div', 'dnPropRow'); n.appendChild(el('span', 'dnPropLbl', tr(p.avant ? 'Après' : 'Aller à'))); n.appendChild(el('span', '', p.apres || '')); box.appendChild(n);
    if (p.status === 'done') { box.appendChild(el('div', 'dnPropState', tr(p.type === 'aller' ? 'Ouvert' : 'Enregistré'))); return box; }
    if (p.status === 'refused') { box.appendChild(el('div', 'dnPropState', tr('Refusé'))); return box; }
    var row = el('div', 'dnPropBtns'), ok = el('button', 'cmpBtn', tr(p.type === 'aller' ? 'Ouvrir' : 'Valider')), no = el('button', 'cmpBtn cmpBtnIdle', tr('Refuser'));
    ok.type = 'button'; no.type = 'button';
    function decide(act, b) {
      ok.disabled = no.disabled = true;
      TMT.api('POST', '/api/discussion-noesis/' + m.id + '/propositions/' + i + '/' + act, {}).then(function () {
        if (act === 'valider' && p.type === 'aller') aller(p.cible); else refresh();
        if (act === 'valider' && p.type !== 'aller') document.dispatchEvent(new CustomEvent('tmt:noesis-ecrit', { detail: p.type }));
      }, function (e) { ok.disabled = no.disabled = false; notice((e && e.message) || tr('Impossible pour l’instant.')); });
    }
    ok.addEventListener('click', function () { decide('valider'); }); no.addEventListener('click', function () { decide('refuser'); });
    row.appendChild(ok); row.appendChild(no); box.appendChild(row); return box;
  }
  function scrollEnd() { ui.thread.scrollTop = ui.thread.scrollHeight; }
  function draw(list) {
    ui.thread.textContent = '';
    if (!list.length) ui.thread.appendChild(el('p', 'hint dnEmpty', tr('Demandez à Noèsis ce que vous voulez : un temps à saisir, une dépense, une tâche, un modèle.')));
    list.forEach(function (m) { ui.thread.appendChild(bubble(m)); });
    scrollEnd();
  }
  function refresh() { return TMT.api('GET', '/api/discussion-noesis?volet=' + encodeURIComponent(volet)).then(function (r) { draw(r.messages || []); }); }
  function notice(t) { var p = el('p', 'hint dnNotice', t); ui.thread.appendChild(p); scrollEnd(); }

  function drawChips() {
    ui.chips.textContent = '';
    files.forEach(function (f, i) {
      var c = el('span', 'dnChip'); c.appendChild(el('span', 'dnChipName', f.name));
      var x = el('button', 'cmpRemove'); x.type = 'button'; x.setAttribute('aria-label', tr('Retirer'));
      x.addEventListener('click', function () { files.splice(i, 1); drawChips(); });
      c.appendChild(x); ui.chips.appendChild(c);
    });
  }
  function toB64(file) { // images réduites (1600 px, JPEG) pour tenir dans la limite d'envoi ; PDF tel quel
    return new Promise(function (ok, ko) {
      var r = new FileReader();
      r.onerror = function () { ko(new Error('lecture')); };
      r.onload = function () {
        var url = String(r.result);
        if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return ok({ name: file.name, mime: file.type, data: url.split(',')[1] });
        var img = new Image();
        img.onerror = function () { ok({ name: file.name, mime: file.type, data: url.split(',')[1] }); };
        img.onload = function () {
          var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          ok({ name: file.name, mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] });
        };
        img.src = url;
      };
      r.readAsDataURL(file);
    });
  }
  function onPick() {
    var list = Array.prototype.slice.call(ui.pick.files || []); ui.pick.value = '';
    list.slice(0, 3 - files.length).forEach(function (f) {
      if (!/^(image\/|application\/pdf$)/.test(f.type)) { notice(tr('Une photo, un reçu ou un PDF seulement.')); return; }
      toB64(f).then(function (o) { if (files.length < 3) { files.push(o); drawChips(); } }, function () { notice(tr('Cette pièce jointe est illisible.')); });
    });
  }

  function envoyer() {
    var t = ui.text.value.trim();
    if (busy || (!t && !files.length)) return;
    busy = true; ui.send.disabled = true;
    var empty = ui.thread.querySelector('.dnEmpty'); if (empty) empty.remove();
    var sent = files.slice(), wait = el('div', 'discussionMsg feedPost dnMsg dnNoesis dnWait', tr('Noèsis réfléchit…'));
    ui.thread.appendChild(bubble({ role: 'user', text: t, files: sent.map(function (f) { return { name: f.name }; }) })); ui.thread.appendChild(wait); scrollEnd();
    ui.text.value = ''; files = []; drawChips();
    TMT.api('POST', '/api/discussion-noesis', { volet: volet, text: t, files: sent, tz: (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return undefined; } })() }).then(function (r) {
      wait.remove();
      if (r.messages && r.messages[1]) { ui.thread.appendChild(bubble(r.messages[1])); scrollEnd(); }
      else if (r.messages && r.messages[0]) { /* pas de réponse : l'avis s'affiche */ }
      if (r.notice) notice(r.notice);
    }, function (e) { wait.remove(); notice((e && e.message) || tr('Envoi impossible pour l’instant.')); })
      .then(function () { busy = false; ui.send.disabled = false; });
  }

  // Pastille déroulante : passer à la discussion d'un autre volet (la même Noèsis, un fil par volet).
  function allerVolet(k) {
    volet = k; ui.tag.textContent = tr(TITRES[k] || 'Noèsis');
    Array.prototype.forEach.call(ui.menu.children, function (b) { b.classList.toggle('on', b.getAttribute('data-volet') === k); });
    ui.thread.textContent = ''; files = []; drawChips(); ui.text.value = '';
    refresh().catch(function () { notice(tr('Discussion indisponible pour l’instant.')); });
  }
  function show() {
    if (!ui) build();
    ui.menu.classList.add('hidden'); ui.root.classList.remove('hidden');
    allerVolet(voletCourant());
  }
  function hide() { if (ui) ui.root.classList.add('hidden'); }

  document.addEventListener('click', function (e) { var n = e.target.closest && e.target.closest('#tabbarAi'); if (n) { e.preventDefault(); show(); } });
  TMT.discussionNoesis = { open: show, close: hide, volet: function () { return volet; } };
})();
