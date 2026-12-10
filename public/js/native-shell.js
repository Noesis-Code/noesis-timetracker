/* Coque native iOS (Capacitor) : les fichiers de l'app sont dans le paquet (capacitor://localhost), les données viennent du serveur de production.
   Chargé en tout premier. Sans effet dans le navigateur et sur Android (qui charge directement le site par server.url). */
(function () {
  'use strict';
  var cap = window.Capacitor;
  var platform = '';
  try { platform = cap && typeof cap.getPlatform === 'function' ? cap.getPlatform() : ''; } catch (e) {}
  // Coques iOS et Android : pas d'achat ni de paiement externe pour Expansion (Apple 3.1.1, règles Google Play). L'achat se fait sur le site web.
  if (platform === 'ios' || platform === 'android') {
    window.TMT_NATIVE_SHELL = platform;
    try { document.documentElement.classList.add('coqueNative'); } catch (e) {}
    // Toute requête de la coque porte X-TMT-Coque : le serveur refuse alors de créer une session de paiement.
    var shellFetch = window.fetch;
    if (typeof shellFetch === 'function') {
      window.fetch = function (input, init) {
        try {
          init = init || {};
          var h = new Headers(init.headers || (input && input.headers) || undefined);
          h.set('X-TMT-Coque', platform);
          init.headers = h;
        } catch (e) { /* en-tête non posé : la requête part telle quelle */ }
        return shellFetch.call(window, input, init);
      };
    }
  }
  if (platform !== 'ios') return;

  var SERVER = 'https://web-production-15a4a.up.railway.app';
  window.TMT_SERVER_ORIGIN = SERVER;
  // Chemins servis par le serveur (le reste, css/js/icônes, est dans le paquet).
  var SERVER_PATH = /^\/(api|mcp|healthz)(\/|\?|$)/;
  function remote(u) { return typeof u === 'string' && SERVER_PATH.test(u) ? SERVER + u : u; }

  // fetch : l'adresse relative /api/... est préfixée ; CapacitorHttp (activé dans la config) envoie ensuite la requête en natif, avec le cookie de session.
  var nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = function (input, init) {
      if (typeof input === 'string') return nativeFetch.call(window, remote(input), init);
      if (input && typeof input.url === 'string') {
        try {
          var u = new URL(input.url);
          if (u.origin === location.origin && SERVER_PATH.test(u.pathname)) return nativeFetch.call(window, new Request(SERVER + u.pathname + u.search, input), init);
        } catch (e) { /* adresse non analysable : laissée telle quelle */ }
      }
      return nativeFetch.call(window, input, init);
    };
  }
  var xhrOpen = window.XMLHttpRequest && XMLHttpRequest.prototype.open;
  if (xhrOpen) {
    XMLHttpRequest.prototype.open = function (method, url) {
      var args = Array.prototype.slice.call(arguments);
      args[1] = remote(typeof url === 'string' ? url : String(url));
      return xhrOpen.apply(this, args);
    };
  }

  // Service worker et Web Push : inexistants en natif. Retirés pour que le code de l'app les saute sans erreur.
  try { delete Navigator.prototype.serviceWorker; } catch (e) {}
  try { delete window.PushManager; } catch (e) {}
  // Clés d'accès (Face ID) : liées au domaine du site, pas à capacitor://localhost. Masquées en natif.
  try { delete window.PublicKeyCredential; } catch (e) {}
  // L'app installée n'a pas à proposer « Ajouter à l'écran d'accueil ».
  try { Object.defineProperty(navigator, 'standalone', { value: true, configurable: true }); } catch (e) {}
  // Clavier : sans barre ^ v ✓ au-dessus, et la page ne se déplace pas (resize « none » dans capacitor.config.js) : visualViewport ne change donc PAS.
  // UN seul mécanisme natif, branché sur les événements du plugin : hauteur exposée par window.TMT_KB_NATIVE (px), --kb-native sur :root, classe kbOpen,
  // événement 'tmt-kb' (lu par dockKeyboard de composants.js et par le code clavier d'app.js), puis le champ focalisé est remis dans la zone visible.
  try {
    var kb = cap.Plugins && cap.Plugins.Keyboard;
    if (kb) {
      kb.setAccessoryBarVisible({ isVisible: false });
    }
  } catch (e) {}
  var KB_MARGIN = 8, rootEl = document.documentElement, lifted = null, fitTimer = 0;
  window.TMT_KB_NATIVE = 0;
  function isField(el) {
    return !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && ['text', 'search', 'tel', 'email', 'password', 'number', 'url', 'date', 'time'].indexOf(el.type) !== -1) || el.isContentEditable === true);
  }
  function unlift() { if (lifted) { try { lifted.style.translate = ''; } catch (e) {} lifted = null; } }
  // Champ focalisé : défile le conteneur défilant le plus proche (centre), puis, pour un pop-up centré qui ne défile pas, remonte la carte du pop-up de l'écart restant.
  function fit() {
    var el = document.activeElement;
    if (!window.TMT_KB_NATIVE || !isField(el)) return;
    unlift();
    var limit = window.innerHeight - window.TMT_KB_NATIVE - KB_MARGIN;
    var r = el.getBoundingClientRect();
    if (r.bottom <= limit && r.top >= 0) return;
    var p = el.parentElement, scroller = null, fixedChild = null, node = el;
    while (p && p !== document.body) {
      var cs = getComputedStyle(p);
      if (!scroller && /(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1) scroller = p;
      if (cs.position === 'fixed') { fixedChild = node; break; }
      node = p; p = p.parentElement;
    }
    if (scroller) { try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) {} r = el.getBoundingClientRect(); }
    var over = r.bottom - limit;
    if (over > 0 && fixedChild) {
      var room = Math.max(0, fixedChild.getBoundingClientRect().top - KB_MARGIN); // la carte ne sort pas par le haut
      var dy = Math.min(over, room);
      if (dy > 0) { fixedChild.style.translate = '0 ' + (-Math.round(dy)) + 'px'; lifted = fixedChild; }
    }
  }
  function later() { clearTimeout(fitTimer); fitTimer = setTimeout(fit, 60); }
  function setKb(h) {
    h = h > 0 ? Math.round(h) : 0;
    window.TMT_KB_NATIVE = h;
    rootEl.style.setProperty('--kb-native', h + 'px');
    rootEl.classList.toggle('kbOpen', h > 0);
    if (!h) { clearTimeout(fitTimer); unlift(); }
    try { window.dispatchEvent(new CustomEvent('tmt-kb', { detail: { height: h } })); } catch (e) {}
    if (h) later();
  }
  window.addEventListener('keyboardWillShow', function (e) { setKb(e && e.keyboardHeight); });
  window.addEventListener('keyboardDidShow', function (e) { setKb(e && e.keyboardHeight); });
  window.addEventListener('keyboardWillHide', function () { setKb(0); });
  window.addEventListener('keyboardDidHide', function () { setKb(0); });
  // Passage d'un champ à l'autre clavier ouvert : pas de nouvel événement du plugin.
  document.addEventListener('focusin', function (e) { if (window.TMT_KB_NATIVE && isField(e.target)) { unlift(); later(); } }, true);
})();
