/* Discussion avec Noèsis (19 déc. 2026, Émilien) : ouverte par le N (#tabbarAi), pop-up centré (forme A validée), ✕ en haut à droite.
   UNE discussion par volet (Temps et Capital partagent la leur), la MÊME Noèsis partout ; fil persisté par compte (GET/POST /api/discussion-noesis).
   Composants communs réutilisés : .communityMembersModal / .cmpGlass / .cmpClose / .cmpSend (R29), messages .discussionMsg du verre calme, barre d'écriture .tasksComposer. */
(function () {
  'use strict';
  var TMT = window.TMT || (window.TMT = {});
  var tr = function (s) { return (typeof TMT.tr === 'function') ? TMT.tr(s) : s; };
  var TITRES = { 'temps-capital': 'Temps · Capital', graphique: 'Graphique', objectifs: 'Objectifs', taches: 'Tâches', client: 'Client', team: 'Team' };
  // UN SEUL mapping des icônes de discussion (pastille d'en-tête et liste) : l'icône du MODULE, celle du tiroir (R15, jamais redessinée), en TROU dans un rond blanc cassé
  // (même technique de masque que le bouton N). Source = le SVG du bouton de volet ou de la ligne du tiroir ; sans source, le N.
  // 'capital' et 'temps' sont les deux moitiés de la discussion partagée : l'en-tête montre le volet d'où on l'a ouverte, la liste montre Temps.
  var ICONE_MODULE = { temps: '.tabbar .tabBtn[data-tab="chrono"] svg', capital: '.cmpDrawerMod[data-screen="capital"] svg', graphique: '.tabbar .tabBtn[data-tab="bilan"] svg', objectifs: '.tabbar .tabBtn[data-tab="objectives"] svg', taches: '.tabbar .tabBtn[data-tab="tasks"] svg', client: '.tabbar .tabBtn[data-tab="community"] svg', team: '.cmpDrawerMod[data-screen="management"] svg' };
  var nSeq = 0;
  function iconeN(size) { // repli : le N en trou dans un rond (même dessin que le bouton N de la barre)
    var id = 'dnHole' + (++nSeq), s = document.createElement('span'); s.className = 'dnIcon'; s.style.width = s.style.height = size + 'px';
    s.innerHTML = '<svg viewBox="-450 -353 1777 1777" fill="currentColor" aria-hidden="true" focusable="false"><mask id="' + id + '" maskUnits="userSpaceOnUse" x="-450" y="-353" width="1777" height="1777"><rect x="-450" y="-353" width="1777" height="1777" fill="white"/><g fill="black"><polygon points="183,293 287,461 287,616 183,675"/><polygon points="287,628 287,863 184,863 184,687"/><polygon points="192,262 293,262 468,557 367,555"/><polygon points="374,565 475,568 536,670 536,835"/><polygon points="556,262 616,262 659,286 661,616 556,673"/><polygon points="661,629 662,863 557,863 556,686"/><polygon points="729,151 612,186 635,253 708,287"/></g></mask><circle cx="438" cy="535" r="888.5" mask="url(#' + id + ')"/></svg>';
    return s;
  }
  function icone(key, size) {
    var src = ICONE_MODULE[key] && document.querySelector(ICONE_MODULE[key]);
    if (!src) return iconeN(size);
    var id = 'dnHole' + (++nSeq), s = document.createElement('span'); s.className = 'dnIcon'; s.style.width = s.style.height = size + 'px';
    s.innerHTML = '<svg viewBox="0 0 36 36" fill="currentColor" aria-hidden="true" focusable="false"><mask id="' + id + '" maskUnits="userSpaceOnUse" x="0" y="0" width="36" height="36"><rect width="36" height="36" fill="white"/><g transform="translate(7 7) scale(.9167)" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + src.innerHTML + '</g></mask><circle cx="18" cy="18" r="18" mask="url(#' + id + ')"/></svg>';
    return s;
  }
  function quand(iso) {
    if (!iso) return tr('Aucun message');
    var d = new Date(iso), n = new Date(), min = Math.round((n - d) / 60000), day0 = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    if (d.getTime() >= day0) return tr('Dernier message') + ' : ' + (min < 1 ? tr('à l’instant') : min < 60 ? tr('il y a') + ' ' + min + ' min' : tr('il y a') + ' ' + Math.floor(min / 60) + ' h');
    if (d.getTime() >= day0 - 86400000) return tr('Hier');
    return d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });
  }
  var ui = null, volet = null, origine = 'temps', files = [], busy = false;

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function shown(id) { var n = document.getElementById(id); return !!n && !n.classList.contains('hidden'); }

  // Volet courant : une clé par discussion (Temps et Capital ensemble).
  function voletCourant() {
    if (document.querySelector('.otWrap:not(.hidden)')) return 'graphique';
    if ((shown('tab-capital') || shown('tab-compta'))) return 'temps-capital';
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
    var clip = TMT.ui.attachBtn(function (list) { addFiles(list); }, { multiple: true, label: tr('Joindre une photo, un reçu ou un PDF') }); clip.classList.add('dnClip'); // R15/R39 : l'icône et le sélecteur de l'app, jamais redessinés
    var pick = clip.querySelector('input');
    var text = el('textarea', 'dnText'); text.rows = 1; text.maxLength = 2000; text.placeholder = tr('Message à Noèsis…');
    var send = el('button', 'cmpSend'); send.type = 'button'; send.setAttribute('aria-label', tr('Envoyer'));
    bar.appendChild(clip); bar.appendChild(text); bar.appendChild(send);
    // Pages : 1 = discussion ; 2 = bibliothèque des modèles ; 3 = fiche du modèle (Graphique seulement). Balayage : TMT.slidePager, points : .goalsDotBtn (composants communs).
    var pages = el('div', 'dnPages'), p1 = el('div', 'dnPage'), p2 = el('div', 'dnPage hidden'), p3 = el('div', 'dnPage hidden'), dots = el('div', 'dnDots hidden');
    p1.appendChild(thread); p1.appendChild(chips); p1.appendChild(bar); pages.appendChild(p1); pages.appendChild(p2); pages.appendChild(p3);
    card.appendChild(head); card.appendChild(menu); card.appendChild(pages);
    root.appendChild(card); root.appendChild(dots); document.body.appendChild(root);
    ui = { pages: pages, pg: [p1, p2, p3], dots: dots, page: 0, root: root, tag: tag, menu: menu, thread: thread, chips: chips, text: text, send: send, pick: pick };
    tag.addEventListener('click', function () { if (menu.classList.contains('hidden')) ouvrirListe(); else fermerListe(); });
        close.addEventListener('click', hide);
    root.addEventListener('click', function (e) { if (e.target === root) hide(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !root.classList.contains('hidden')) hide(); });
    send.addEventListener('mousedown', function (e) { e.preventDefault(); });
    send.addEventListener('click', envoyer);
    text.addEventListener('input', fit); text.addEventListener('focus', function () { [100, 350, 700].forEach(function (d) { window.setTimeout(kb, d); }); }); text.addEventListener('blur', function () { window.setTimeout(kb, 150); });
    var vv = window.visualViewport; if (vv) { vv.addEventListener('resize', kb); vv.addEventListener('scroll', kb); }
    text.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); envoyer(); } });
  }

  // Liste des discussions (pastille déroulante) : une ligne par discussion, icône ronde, titre, sous-titre, point blanc si non lu.
  function fermerListe() { ui.menu.classList.add('hidden'); ui.root.classList.remove('dnOpen'); ui.tag.setAttribute('aria-expanded', 'false'); }
  function ouvrirListe() {
    ui.menu.classList.remove('hidden'); ui.root.classList.add('dnOpen'); ui.tag.setAttribute('aria-expanded', 'true');
    TMT.api('GET', '/api/discussion-noesis/resume').then(function (r) {
      ui.menu.textContent = '';
      (r.discussions || []).forEach(function (d) {
        var it = el('button', 'dnMenuItem' + (d.volet === volet ? ' on' : '')); it.type = 'button'; it.setAttribute('role', 'option'); it.setAttribute('data-volet', d.volet);
        it.appendChild(icone(d.volet === 'temps-capital' ? 'temps' : d.volet, 26));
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
  // ---- Pages du volet Graphique ----
  var modeles = null, pagerBound = false;
  function showPage(i) {
    ui.page = i; ui.pg.forEach(function (p, k) { p.classList.toggle('hidden', k !== i); });
    ui.root.classList.toggle('dnP0', i === 0);
    ui.dots.textContent = '';
    for (var k = 0; k < 2; k++) (function (k) { var d = el('button', 'goalsDotBtn' + (k === Math.min(i, 1) ? ' on' : '')); d.type = 'button'; d.setAttribute('aria-label', tr(['Discussion', 'Modèles'][k])); d.appendChild(el('span', 'goalsDot')); d.addEventListener('click', function () { showPage(k); }); ui.dots.appendChild(d); })(k); // 2 points : la fiche d'un modèle est un sous-écran de la page Modèles
  }
  var emb = false;
  function paged(on) { // 3 pages seulement dans le Graphique ; les autres volets restent à une page ; intégrée à la Bibliothèque, la discussion n'a qu'UNE page (la Bibliothèque est l'autre)
    if (emb) on = false;
    ui.dots.classList.toggle('hidden', !on); ui.root.classList.toggle('dnPaged', on);
    if (!on) { ui.page = 0; ui.pg.forEach(function (p, k) { p.classList.toggle('hidden', k !== 0); }); ui.root.classList.add('dnP0'); return; }
    if (!modeles && TMT.dnModeles) modeles = TMT.dnModeles.attach({ page: ui.pg[1], go: showPage, close: hide });
    if (modeles) modeles.refresh();
    if (!pagerBound && TMT.slidePager) {
      pagerBound = true;
      TMT.slidePager({ zone: ui.pages, neighbor: function (dir) { if (volet !== 'graphique') return null; var t = ui.page + dir; if (t < 0 || t > 1) return null; return { cur: ui.pg[ui.page], nb: ui.pg[t], host: ui.pages, commit: function () { showPage(t); } }; } });
    }
    showPage(0);
  }
  function aller(cible) { // conduit à l'écran voulu, depuis n'importe quel volet
    if ((cible === 'modeles' || cible === 'nouveau_modele') && volet === 'graphique' && modeles) { if (cible === 'nouveau_modele') modeles.nouveau(); else { modeles.bibliotheque(); } return; }
    var tab = { temps: 'chrono', graphique: 'bilan', modeles: 'bilan', objectifs: 'objectives', taches: 'tasks' }[cible], b = tab && document.querySelector('.tabbar .tabBtn[data-tab="' + tab + '"]');
    hide(); if (b) b.click();
    if (cible === 'modeles' || cible === 'nouveau_modele') window.setTimeout(function () { show(); allerVolet('graphique'); if (modeles) { if (cible === 'nouveau_modele') modeles.nouveau(); else modeles.bibliotheque(); } }, 500); // depuis un autre volet : on passe au Graphique puis la fenêtre s'ouvre sur ses pages
  }
  function proposal(m, p, i) {
    var box = el('div', 'dnProp'); box.appendChild(el('div', 'dnPropTitle', tr(p.titre || '')));
    if (p.avant) { var a = el('div', 'dnPropRow'); a.appendChild(el('span', 'dnPropLbl', tr('Avant'))); a.appendChild(el('span', '', tr(p.avant))); box.appendChild(a); }
    var n = el('div', 'dnPropRow'); n.appendChild(el('span', 'dnPropLbl', tr(p.avant ? 'Après' : p.type === 'aller' ? 'Aller à' : 'Contenu'))); n.appendChild(el('span', '', p.apres || '')); box.appendChild(n);
    if (p.status === 'done') { box.appendChild(el('div', 'dnPropState', tr(p.type === 'aller' ? 'Ouvert' : p.type === 'modele' ? 'Modèle enregistré : balayez vers la gauche pour le voir' : p.type === 'variable' ? 'Variable créée : elle est dans la Bibliothèque' : 'Enregistré'))); return box; }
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
  // Zone d'écriture : le texte grandit vers le haut jusqu'à 120 px, puis défile dans la cellule.
  function fit() { var t = ui.text; t.style.height = 'auto'; var h = Math.min(t.scrollHeight, 120); t.style.height = Math.max(emb ? 40 : 36, h) + 'px'; t.style.overflowY = t.scrollHeight > 120 ? 'auto' : 'hidden'; }
  // Clavier ouvert : la fenêtre se cale sur la zone visible, la barre d'écriture reste au-dessus du clavier.
  var kbBase = 0, kbW = 0;
  function kb() {
    if (!ui || (ui.root.classList.contains('hidden') && !emb)) return;
    var vv = window.visualViewport; if (!vv) return;
    if (window.innerWidth !== kbW) { kbW = window.innerWidth; kbBase = 0; }
    var open = ui.root.classList.contains('dnKb');
    if (!open) kbBase = Math.max(kbBase, window.innerHeight, vv.height); // hauteur sans clavier (sur Android la fenêtre elle-même rétrécit : on garde la plus grande vue)
    open = kbBase - vv.height > 120 || document.documentElement.classList.contains('kbOpen');
    if (nativeKb > 0) open = true; // app native : la hauteur vient de l'événement du clavier, pas de visualViewport
    ui.root.classList.toggle('dnKb', open); // la position et la hauteur suivent la zone visible via le pincement continu de app.js (#noesisDiscussion), le même que les autres fenêtres
    if (emb) embKb(open ? (nativeKb > 0 ? nativeKb : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))) : 0); // discussion posée dans la Bibliothèque : c'est la FEUILLE qui monte au-dessus du clavier
    if (open) scrollEnd();
  }
  // Cause du clavier qui cachait la barre d'écriture dans la Bibliothèque : la discussion y est posée dans la feuille (fixe en bas) et kb() ne s'occupait que de la fenêtre pop-up (cachée) ; la feuille ne bougeait donc jamais. Elle remonte maintenant de la hauteur du clavier (--otKb, objectifs-temps.css).
  function embKb(h) { document.documentElement.style.setProperty('--otKb', (h > 0 ? h : 0) + 'px'); }
  // App native (Capacitor, Keyboard resize « none ») : la page ne rétrécit pas et visualViewport ne bouge pas. Même technique que les feuilles d'accueil (index.html, bsKb) : la hauteur du clavier vient des événements keyboardWillShow / keyboardDidShow / keyboardWillHide.
  var nativeKb = 0;
  function nativeKbSet(h) {
    h = h > 0 ? Math.round(h) : 0; if (h === nativeKb) return; nativeKb = h;
    if (!ui) return;
    if (emb) embKb(h);
    ui.root.style.setProperty('--dnKbH', h + 'px'); ui.root.classList.toggle('dnKbNative', h > 0); ui.root.classList.toggle('dnKb', h > 0);
    if (h > 0) { scrollEnd(); window.setTimeout(scrollEnd, 120); }
  }
  window.addEventListener('keyboardWillShow', function (e) { nativeKbSet(e && e.keyboardHeight); });
  window.addEventListener('keyboardDidShow', function (e) { nativeKbSet(e && e.keyboardHeight); });
  window.addEventListener('keyboardWillHide', function () { nativeKbSet(0); });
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
  function addFiles(list) {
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
    ui.text.value = ''; fit(); files = []; drawChips();
    TMT.api('POST', '/api/discussion-noesis', { volet: volet, text: t, files: sent, tz: (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return undefined; } })(), modele: (volet === 'graphique' && modeles) ? modeles.snapshot() : undefined }).then(function (r) {
      wait.remove();
      if (r.messages && r.messages[1]) { ui.thread.appendChild(bubble(r.messages[1])); scrollEnd(); ((r.messages[1].proposals) || []).forEach(function (p) { if (p.type === 'modele' && p.data && modeles) modeles.applique(p.data); if (p.type === 'variable' && p.data) creerVariable(p.data); }); } // le modèle est créé/modifié et enregistré tout de suite
      else if (r.messages && r.messages[0]) { /* pas de réponse : l'avis s'affiche */ }
      if (r.notice) notice(r.notice);
    }, function (e) { wait.remove(); notice((e && e.message) || tr('Envoi impossible pour l’instant.')); })
      .then(function () { busy = false; ui.send.disabled = false; });
  }

  // Noèsis crée une variable de la Bibliothèque (nom, unité, valeur d'aujourd'hui) : enregistrée tout de suite, comme à la main.
  function creerVariable(d) {
    return TMT.api('POST', '/api/mesures/variables', { nom: d.nom, unite: d.unite || '', nature: 'Stock', origine: 'Hypothèse' }).then(function (r) {
      return d.valeur != null && r && r.id ? TMT.api('POST', '/api/mesures/variables/' + r.id + '/releves', { date: new Date().toISOString().slice(0, 10), valeur: d.valeur }) : null;
    }).then(function () { if (TMT.objectifsTemps && TMT.objectifsTemps.rafraichir) TMT.objectifsTemps.rafraichir(); }).catch(function () { notice(tr('Variable non enregistrée.')); });
  }
  // Pastille déroulante : passer à la discussion d'un autre volet (la même Noèsis, un fil par volet).
  function allerVolet(k) {
    volet = k; ui.tag.textContent = ''; ui.tag.appendChild(icone(k === 'temps-capital' ? origine : k, 24)); ui.tag.appendChild(el('span', 'dnTagTxt', tr(TITRES[k] || 'Noèsis'))); ui.tag.appendChild(el('span', 'dnChev'));
    ui.thread.textContent = ''; files = []; drawChips(); ui.text.value = '';
    paged(k === 'graphique');
    refresh().catch(function () { notice(tr('Discussion indisponible pour l’instant.')); });
  }
  function show() {
    if (!ui) build();
    fermerListe(); ui.root.classList.remove('hidden');
    origine = (shown('tab-capital') || shown('tab-compta')) ? 'capital' : 'temps';
    allerVolet(voletCourant());
  }
  function hide() { if (ui) ui.root.classList.add('hidden'); }
  // Intégrée à la Bibliothèque du Graphique : la même fenêtre (fil, chips, barre d'écriture) est posée dans la page « Discussion » de la Bibliothèque ; le sélecteur de discussion (tag) passe dans la barre du haut, à la place de la recherche. Une seule discussion, jamais une 2e fenêtre.
  function mount(host) {
    if (!ui) build(); emb = true; fermerListe();
    var card = ui.root.firstChild; ui.card = card; card.classList.add('dnEmb'); host.appendChild(card);
    origine = 'temps'; allerVolet('graphique');
    return { tag: ui.tag };
  }
  function unmount() {
    if (!ui || !emb) return; emb = false; embKb(0); fermerListe();
    var card = ui.card, head = card.querySelector('.dnHead'); card.classList.remove('dnEmb'); if (head) head.insertBefore(ui.tag, head.firstChild);
    ui.root.insertBefore(card, ui.root.firstChild); ui.root.classList.add('hidden');
  }

  document.addEventListener('click', function (e) { var n = e.target.closest && e.target.closest('#tabbarAi'); if (n) { e.preventDefault(); show(); } });
  TMT.discussionNoesis = { mount: mount, unmount: unmount, open: show, close: hide, volet: function () { return volet; } };
})();
