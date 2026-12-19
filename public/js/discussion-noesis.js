/* Discussion avec Noèsis (19 déc. 2026, Émilien) : ouverte par le N (#tabbarAi), pop-up centré (forme A validée), ✕ en haut à droite.
   UNE discussion par volet (Temps et Capital partagent la leur), la MÊME Noèsis partout ; fil persisté par compte (GET/POST /api/discussion-noesis).
   Composants communs réutilisés : .communityMembersModal / .cmpGlass / .cmpClose / .cmpSend (R29), messages .discussionMsg du verre calme, barre d'écriture .tasksComposer. */
(function () {
  'use strict';
  var TMT = window.TMT || (window.TMT = {});
  var tr = function (s) { return (typeof TMT.tr === 'function') ? TMT.tr(s) : s; };
  var TITRES = { 'temps-capital': 'Temps · Capital', graphique: 'Graphique', objectifs: 'Objectifs', taches: 'Tâches', client: 'Client', team: 'Team' };
  // UN SEUL mapping des icônes de discussion (pastille d'en-tête et liste). Aujourd'hui : le N partout. Pour l'icône du MODULE (celle du tiroir),
  // passer MODULE_ICONS à true : l'icône est alors recopiée du bouton de volet indiqué (voir ICONE_MODULE).
  var MODULE_ICONS = false;
  var ICONE_MODULE = { 'temps-capital': 'chrono', graphique: 'bilan', objectifs: 'objectives', taches: 'tasks', client: 'community', team: 'activity' };
  var nSeq = 0;
  function iconeN(size) { // le N en trou dans un rond (même dessin que le bouton N de la barre)
    var id = 'dnHole' + (++nSeq), s = document.createElement('span'); s.className = 'dnIcon'; s.style.width = s.style.height = size + 'px';
    s.innerHTML = '<svg viewBox="-450 -353 1777 1777" fill="currentColor" aria-hidden="true" focusable="false"><mask id="' + id + '" maskUnits="userSpaceOnUse" x="-450" y="-353" width="1777" height="1777"><rect x="-450" y="-353" width="1777" height="1777" fill="white"/><g fill="black"><polygon points="183,293 287,461 287,616 183,675"/><polygon points="287,628 287,863 184,863 184,687"/><polygon points="192,262 293,262 468,557 367,555"/><polygon points="374,565 475,568 536,670 536,835"/><polygon points="556,262 616,262 659,286 661,616 556,673"/><polygon points="661,629 662,863 557,863 556,686"/><polygon points="729,151 612,186 635,253 708,287"/></g></mask><circle cx="438" cy="535" r="888.5" mask="url(#' + id + ')"/></svg>';
    return s;
  }
  function icone(key, size) {
    if (MODULE_ICONS) {
      var b = document.querySelector('.tabbar .tabBtn[data-tab="' + ICONE_MODULE[key] + '"] svg');
      if (b) { var w = document.createElement('span'); w.className = 'dnIcon dnIconMod'; w.style.width = w.style.height = size + 'px'; w.innerHTML = b.outerHTML; return w; }
    }
    return iconeN(size);
  }
  function quand(iso) {
    if (!iso) return tr('Aucun message');
    var d = new Date(iso), n = new Date(), min = Math.round((n - d) / 60000), day0 = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    if (d.getTime() >= day0) return tr('Dernier message') + ' : ' + (min < 1 ? tr('à l’instant') : min < 60 ? tr('il y a') + ' ' + min + ' min' : tr('il y a') + ' ' + Math.floor(min / 60) + ' h');
    if (d.getTime() >= day0 - 86400000) return tr('Hier');
    return d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });
  }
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
    var card = el('div', 'communityMembersModalCard dnCard'); // fond OPAQUE (exception à R31 voulue par Émilien, 19 déc. 2026 : pas de verre transparent pour cette fenêtre)
    var head = el('div', 'communityMembersModalHeader dnHead');
    var tag = el('button', 'dnTag'); tag.type = 'button'; tag.setAttribute('aria-haspopup', 'listbox'); tag.setAttribute('aria-expanded', 'false');
    var menu = el('div', 'dnMenu hidden'); menu.setAttribute('role', 'listbox');
    var close = el('button', 'cmpClose'); close.type = 'button'; close.setAttribute('aria-label', tr('Fermer'));
    head.appendChild(tag); head.appendChild(close);
    var thread = el('div', 'discussionList chatThread dnThread'); thread.setAttribute('aria-live', 'polite');
    var chips = el('div', 'dnChips');
    var bar = el('div', 'dnBar');
    var clip = el('label', 'dnClip'); clip.title = tr('Joindre une photo, un reçu ou un PDF'); clip.setAttribute('aria-label', tr('Joindre une photo, un reçu ou un PDF'));
    clip.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
    var pick = el('input', 'hidden'); pick.type = 'file'; pick.multiple = true; pick.accept = 'image/*,application/pdf'; clip.appendChild(pick);
    var text = el('textarea', 'dnText'); text.rows = 1; text.maxLength = 2000; text.placeholder = tr('Message à Noèsis…');
    var send = el('button', 'cmpSend'); send.type = 'button'; send.setAttribute('aria-label', tr('Envoyer'));
    bar.appendChild(clip); bar.appendChild(text); bar.appendChild(send);
    card.appendChild(head); card.appendChild(menu); card.appendChild(thread); card.appendChild(chips); card.appendChild(bar);
    root.appendChild(card); document.body.appendChild(root);
    ui = { root: root, tag: tag, menu: menu, thread: thread, chips: chips, text: text, send: send, pick: pick };
    tag.addEventListener('click', function () { if (menu.classList.contains('hidden')) ouvrirListe(); else fermerListe(); });
        close.addEventListener('click', hide);
    root.addEventListener('click', function (e) { if (e.target === root) hide(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !root.classList.contains('hidden')) hide(); });
    send.addEventListener('mousedown', function (e) { e.preventDefault(); });
    send.addEventListener('click', envoyer);
    text.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); envoyer(); } });
    pick.addEventListener('change', onPick);
  }

  // Liste des discussions (pastille déroulante) : une ligne par discussion, icône ronde, titre, sous-titre, point blanc si non lu.
  function fermerListe() { ui.menu.classList.add('hidden'); ui.root.classList.remove('dnOpen'); ui.tag.setAttribute('aria-expanded', 'false'); }
  function ouvrirListe() {
    ui.menu.classList.remove('hidden'); ui.root.classList.add('dnOpen'); ui.tag.setAttribute('aria-expanded', 'true');
    TMT.api('GET', '/api/discussion-noesis/resume').then(function (r) {
      ui.menu.textContent = '';
      (r.discussions || []).forEach(function (d) {
        var it = el('button', 'dnMenuItem' + (d.volet === volet ? ' on' : '')); it.type = 'button'; it.setAttribute('role', 'option'); it.setAttribute('data-volet', d.volet);
        it.appendChild(icone(d.volet, 26));
        var t = el('span', 'dnMenuTxt'); t.appendChild(el('span', 'dnMenuTitle', tr(TITRES[d.volet] || d.titre))); t.appendChild(el('span', 'dnMenuSub', quand(d.last))); it.appendChild(t);
        if (d.unread && d.volet !== volet) it.appendChild(el('span', 'dnDot'));
        it.addEventListener('click', function () { fermerListe(); allerVolet(d.volet); });
        ui.menu.appendChild(it);
      });
    }, function () { fermerListe(); });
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
    var row = el('div', 'dnPropBtns'), ok = el('button', 'dnBtn', tr(p.type === 'aller' ? 'Ouvrir' : 'Valider')), no = el('button', 'dnBtn dnBtnNo', tr('Refuser'));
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
    volet = k; ui.tag.textContent = ''; ui.tag.appendChild(icone(k, 24)); ui.tag.appendChild(el('span', 'dnTagTxt', tr(TITRES[k] || 'Noèsis'))); ui.tag.appendChild(el('span', 'dnChev'));
    ui.thread.textContent = ''; files = []; drawChips(); ui.text.value = '';
    refresh().catch(function () { notice(tr('Discussion indisponible pour l’instant.')); });
  }
  function show() {
    if (!ui) build();
    fermerListe(); ui.root.classList.remove('hidden');
    allerVolet(voletCourant());
  }
  function hide() { if (ui) ui.root.classList.add('hidden'); }

  document.addEventListener('click', function (e) { var n = e.target.closest && e.target.closest('#tabbarAi'); if (n) { e.preventDefault(); show(); } });
  TMT.discussionNoesis = { open: show, close: hide, volet: function () { return volet; } };
})();
