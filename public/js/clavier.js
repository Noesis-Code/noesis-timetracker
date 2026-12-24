/* Clavier virtuel : UN seul mécanisme pour toute l'app (24 déc. 2026, R63, Émilien : « le clavier ne doit jamais cacher le champ »).
   Mesure la hauteur du clavier (visualViewport ; app native : événements keyboardWillShow/DidShow/WillHide du plugin Keyboard, la page ne rétrécit pas),
   la publie dans --kb (px) et la classe kbOn sur <html>, puis, à chaque focus d'un champ et à chaque changement, amène le champ ENTIER dans la zone visible
   (au-dessus du clavier), avec la place de sa liste de propositions (aria-controls) si elle est affichée. Aucun écran n'a à le recopier.
   Cause du défaut d'avant : iOS ne redimensionne pas la page ; scrollIntoView() compare au viewport de MISE EN PAGE (clavier non retiré) et ne bougeait donc
   pas un champ pourtant caché ; une zone défilante déjà au bout n'avait aucune marge pour le remonter. Ici : calcul contre le viewport VISUEL, marge basse
   ajoutée à la zone défilante au besoin, et, pour une fenêtre fixe sans défilement, décalage de la fenêtre. Les feuilles qui se posent déjà au-dessus du clavier
   (Discussion Noèsis, Bibliothèque, feuilles d'accueil) sont exclues : elles gèrent leur propre position. */
(function () {
  'use strict';
  var root = document.documentElement, vv = window.visualViewport;
  var nat = 0, kb = 0, M = 12, LISTE = 132; // marge sous le champ ; 3 lignes de 44 px
  var pads = [], shifts = [], timers = [];
  var OWN = '.tasksDock, #noesisDiscussion, .otSheet, .cmpSheetUp, #bootSplash, #onbSteps.onbSheetLow';

  function isField(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'TEXTAREA') return !el.readOnly;
    if (el.isContentEditable) return true;
    return el.tagName === 'INPUT' && !el.readOnly && ['text', 'search', 'tel', 'email', 'password', 'number', 'url', 'date', 'time', ''].indexOf(el.type) !== -1;
  }
  function visibleBottom() {
    if (nat > 0) return window.innerHeight - nat;
    return vv ? vv.offsetTop + vv.height : window.innerHeight;
  }
  function visibleTop() { return nat > 0 ? 0 : (vv ? vv.offsetTop : 0); }
  function measure() {
    var h = nat > 0 ? nat : (vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0);
    if (nat <= 0 && h < 100) h = 0; // barres du navigateur, arrondis : pas un clavier
    return h;
  }
  function scrollable(a) {
    if (!a || a === document.body || a === root) return false;
    var o = window.getComputedStyle(a).overflowY;
    return (o === 'auto' || o === 'scroll') && a.scrollHeight > a.clientHeight + 1;
  }
  function restore() {
    pads.forEach(function (p) { p.el.style.paddingBottom = p.old; });
    shifts.forEach(function (s) { s.el.style.translate = s.old; });
    pads = []; shifts = [];
  }
  function lower(el) { // bas à garder visible : le champ, plus la place de sa liste de propositions
    var r = el.getBoundingClientRect(), extra = 0, id = el.getAttribute && el.getAttribute('aria-controls'), ls = id && document.getElementById(id);
    if (ls && ls.getClientRects().length) extra = Math.min(LISTE, Math.max(0, ls.getBoundingClientRect().height) || LISTE);
    return r.bottom + extra;
  }
  function reveal(el) {
    if (kb <= 0 || !isField(el) || !el.isConnected || (el.closest && el.closest(OWN))) return;
    var bas = visibleBottom() - M, haut = visibleTop() + M;
    // Fiche entière visible si elle tient ; sinon le champ seul.
    var box = el.closest && el.closest('.catNewPole, .catEditForm, .goalMainCard'), want = el;
    if (box) { var br = box.getBoundingClientRect(); if (br.height <= bas - haut) want = box; }
    var a = el.parentElement, guard = 0;
    while (a && guard++ < 12) {
      var wb = want === el ? lower(el) : Math.max(lower(el), want.getBoundingClientRect().bottom), wt = want.getBoundingClientRect().top;
      var d = 0;
      if (wb > bas) d = wb - bas; else if (wt < haut) d = wt - haut;
      if (!d) break;
      if (scrollable(a)) {
        var ar = a.getBoundingClientRect(), winB = Math.min(bas, ar.bottom), winT = Math.max(haut, ar.top);
        d = wb > winB ? wb - winB : (wt < winT ? wt - winT : 0);
        if (d > 0) {
          var max = a.scrollHeight - a.clientHeight, room = max - a.scrollTop;
          if (room < d) { // zone défilante déjà au bout : on lui donne la marge manquante
            var cs = window.getComputedStyle(a), old = a.style.paddingBottom;
            pads.push({ el: a, old: old });
            a.style.paddingBottom = (parseFloat(cs.paddingBottom) || 0) + (d - room) + 'px';
          }
        }
        if (d) a.scrollTop += d;
      }
      a = a.parentElement;
    }
    var se = document.scrollingElement; // page elle-même
    if (se && se.scrollHeight > se.clientHeight + 1) {
      var wb2 = lower(el), wt2 = want.getBoundingClientRect().top, d2 = wb2 > bas ? wb2 - bas : (wt2 < haut ? wt2 - haut : 0);
      if (d2) window.scrollBy(0, d2);
    }
    // Encore caché (fenêtre fixe sans défilement) : la fenêtre fixe monte de ce qui manque.
    var rest = lower(el) - bas;
    if (rest > 0) {
      var f = el.parentElement;
      while (f && f !== document.body) { if (window.getComputedStyle(f).position === 'fixed') break; f = f.parentElement; }
      if (f && f !== document.body) {
        var cur = parseFloat((f.style.translate || '0 0').split(' ')[1]) || 0;
        shifts.push({ el: f, old: f.style.translate });
        f.style.translate = '0 ' + Math.round(cur - rest) + 'px';
      }
    }
  }
  function revealSoon(el) {
    timers.forEach(clearTimeout); timers = [];
    [0, 120, 300, 600, 1000].forEach(function (d) { timers.push(setTimeout(function () { if (document.activeElement === el) reveal(el); }, d)); });
  }
  function apply() {
    var h = measure();
    if (h === kb) return;
    var was = kb; kb = h;
    root.style.setProperty('--kb', h + 'px'); root.classList.toggle('kbOn', h > 0);
    if (h <= 0) { restore(); return; }
    if (was <= 0 || h !== was) { var a = document.activeElement; if (isField(a)) revealSoon(a); }
  }
  var raf = 0;
  function soon() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; apply(); if (kb > 0 && isField(document.activeElement)) reveal(document.activeElement); }); }

  root.style.setProperty('--kb', '0px');
  if (vv) { vv.addEventListener('resize', soon); vv.addEventListener('scroll', soon); }
  window.addEventListener('keyboardWillShow', function (e) { nat = Math.round((e && e.keyboardHeight) || 0); apply(); });
  window.addEventListener('keyboardDidShow', function (e) { nat = Math.round((e && e.keyboardHeight) || 0); apply(); });
  window.addEventListener('keyboardWillHide', function () { nat = 0; apply(); });
  document.addEventListener('focusin', function (e) {
    if (!isField(e.target)) return;
    apply(); revealSoon(e.target);
  }, true);
  document.addEventListener('focusout', function () {
    window.setTimeout(function () { if (!isField(document.activeElement)) { if (nat <= 0) apply(); } }, 120);
  }, true);
  window.TMT = window.TMT || {};
  window.TMT.clavier = { hauteur: function () { return kb; }, afficher: function (el) { reveal(el || document.activeElement); } };
})();
