/* Verrou (11 déc. 2026, Émilien) : au LANCEMENT À FROID seulement (app fermée puis rouverte, ou page rechargée), quand une session existe et que le compte a un mot de passe,
   la feuille de l'accueil (#bsSheet, vue #bsLockView, posée sur le N, fond uni) demande UNIQUEMENT Face ID (lancé seul s'il est activé) ou le mot de passe. Jamais de courriel ni de code.
   Aucun verrou au retour d'arrière-plan, quelle que soit la durée. Le verrou est LOCAL : la session serveur reste. La ✕ = déconnexion locale, retour à « Commencer » (aucun lien « Déconnexion »).
   Mot de passe : POST /api/session/unlock (compte de la session courante, mêmes 3 essais puis 30 min que la connexion).
   Face ID : navigateur/PWA = clé d'accès WebAuthn existante (TMT.passkey) ; coque NATIVE iOS (clés d'accès désactivées dans native-shell.js) = plugin Capacitor de biométrie locale
   (@aparajita/capacitor-biometric-auth, nom natif « BiometricAuthNative » ; Face ID / Touch ID sur iPhone, empreinte ou visage sur Android, code de l'appareil à défaut), qui ne sert qu'à lever ce verrou : aucune donnée biométrique ni mot de passe n'est stocké. Sans le plugin (build qui ne l'embarque pas), repli sur le mot de passe seul. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var BIO_KEY = 'noesis_bio_lock';          // biométrie locale activée sur cet appareil (coque native)
  var BIO_DECLINED = 'noesis_bio_declined'; // « Plus tard » : la proposition n'est plus refaite (Réglages reste)
  var SKIP_KEY = 'noesis_no_lock_once';     // posé par app.js avant un rechargement qui suit immédiatement une connexion (nouveau mot de passe choisi)
  var locked = false, busy = false, started = false, afterUnlock = null; // started : le verrou de démarrage a déjà joué dans ce lancement

  function $(id) { return document.getElementById(id); }
  function T(s) { try { if (window.NoesisI18n && NoesisI18n.t) return NoesisI18n.t(s); } catch (e) { /* français */ } return s; }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* rien */ } return null; }
  function api(m, u, b) { return TMT.api(m, u, b); }
  function profile() { return TMT.getProfile ? TMT.getProfile() : null; }

  // ----- Biométrie locale (coque native) -----
  function nativePlugin() { var P = window.Capacitor && window.Capacitor.Plugins; return (P && P.BiometricAuthNative) || null; }
  function nativeShell() { return window.TMT_NATIVE_SHELL === 'ios' || window.TMT_NATIVE_SHELL === 'android'; }
  function nativePossible() { return nativeShell() && !!nativePlugin(); }
  function nativeAvailable() {
    var P = nativePlugin();
    if (!nativeShell() || !P || typeof P.checkBiometry !== 'function') return Promise.resolve(false);
    return Promise.resolve(P.checkBiometry()).then(function (r) { return !!(r && (r.isAvailable || r.deviceIsSecure)); }, function () { return false; }); // biométrie enrôlée, ou à défaut le code de l'appareil
  }
  function nativeAuth() {
    return Promise.resolve(nativePlugin().authenticate({ reason: T('Déverrouiller Noèsis'), cancelTitle: T('Annuler'), allowDeviceCredential: true }));
  }
  function nativeOn() { return ls(BIO_KEY) === '1' && nativePossible(); }
  // ----- Clé d'accès WebAuthn (navigateur / PWA) -----
  function webOn() { try { return !!(TMT.passkey && TMT.passkey.supported() && ls('noesis_passkey_device') === '1'); } catch (e) { return false; } }
  function faceIdOn() { return nativeOn() || webOn(); }

  // ----- Feuille (index.html : #bsSheet > #bsLockView, ouverte par window.bsLockOpen après le N de chargement) -----
  function eligible(p) { return !!(p && p.hasPassword === true && !p.needsPassword); } // onboardingStep n'exclut plus : un compte avec mot de passe et une arrivée inachevée passe par le verrou AVANT la reprise (11 déc. 2026)
  function say(m) { var el = $('bsMsg'); if (el) el.textContent = m || ''; }
  function sync() { var go = $('bsLockGo'); if (go) go.disabled = busy || !$('bsLockPwd').value.trim(); }
  function unlock() {
    locked = false; busy = false;
    var app = $('app'); if (app) app.removeAttribute('inert');
    $('bsLockPwd').value = ''; say('');
    if (typeof window.bsLockClose === 'function') window.bsLockClose();
    // Le clavier du champ mot de passe fait défiler la page sous la feuille (iOS) : à l'ouverture de l'app le Chrono doit être en haut, anneau complet.
    try { var ae = document.activeElement; if (ae && ae.blur) ae.blur(); } catch (e) { /* rien */ }
    var top0 = function () { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; }; top0(); requestAnimationFrame(top0); setTimeout(top0, 350);
    var cb = afterUnlock; afterUnlock = null; if (cb) cb(); // connexion Apple/Google : la suite du parcours seulement après le mot de passe
  }
  // Lancement à froid seulement : app.js appelle engage(profil, true) au démarrage ; tout autre appel (retour au premier plan) est ignoré.
  function engage(p, force) {
    if (force !== true || locked || started || !eligible(p)) return false;
    // Seule exception : un rechargement voulu par l'app juste après une connexion (flag de session, consommé ici), pour ne pas verrouiller à la sortie d'un choix de mot de passe.
    var skip = false; try { skip = sessionStorage.getItem(SKIP_KEY) === '1'; sessionStorage.removeItem(SKIP_KEY); } catch (e) { /* rien */ }
    started = true;
    if (skip) return false;
    if (typeof window.bsLockOpen !== 'function' || !window.bsLockOpen({ name: p.onboardingStep ? '' : (p.name || ''), email: p.email || '', faceId: faceIdOn() })) return false;
    locked = true;
    var app = $('app'); if (app) app.setAttribute('inert', '');
    return true;
  }
  // La feuille est montée (après le N de chargement) : Face ID se lance seul s'il est activé ; annulé ou échoué, le champ mot de passe reste là.
  // Face ID automatique, jamais un bouton : une seule tentative par affichage de la feuille (aucune relance après un échec ou une annulation) ; sinon le champ mot de passe prend le focus.
  var autoTried = false;
  function focusPwd() { var f = $('bsLockPwd'); if (f) try { f.focus(); } catch (e) { /* rien */ } }
  window.addEventListener('bsLockShown', function () {
    if (!locked) return;
    autoTried = false;
    if (faceIdOn()) setTimeout(function () { if (locked && !autoTried) { autoTried = true; faceId(true); } }, 350);
    else focusPwd();
  });
  function submit() {
    var pw = $('bsLockPwd').value.trim();
    if (!pw || busy) return;
    busy = true; sync(); say('');
    api('POST', '/api/session/unlock', { password: pw }).then(unlock, function (e) {
      busy = false; $('bsLockPwd').value = ''; sync();
      say((e && e.message) || T('Réessayez')); // session expirée (needsLogin) : api() recharge vers la connexion complète
    });
  }
  function faceId(auto) {
    if (busy) return;
    var p = profile();
    if (nativeOn()) {
      nativeAuth().then(unlock, function () { focusPwd(); });
    } else if (webOn()) {
      busy = true;
      api('POST', '/api/passkey/login/options', {})
        .then(function (r) { return TMT.passkey.get(r.options); })
        .then(function (a) { return api('POST', '/api/passkey/login/verify', { response: a }); })
        .then(function (r) {
          if (p && r && r.id === p.id) { unlock(); return; }
          // la clé choisie est celle d'un autre compte : la session a changé, on repart de la connexion complète
          api('POST', '/api/session/logout', {}).catch(function () {}).then(function () { location.reload(); });
        })
        .catch(function (err) { focusPwd(); if (!(err && (err.name === 'NotAllowedError' || err.name === 'AbortError'))) say((err && err.message) || T('Face ID n’a pas pu vous reconnaître.')); })
        .then(function () { busy = false; sync(); });
    }
  }

  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t || !locked) return;
    if (t.closest('#bsLockGo')) submit();
    else if (t.closest('#bsLockForgot')) {
      var pr = profile();
      if (typeof window.bsForgotStart === 'function') window.bsForgotStart((pr && pr.email) || '', true); // code par courriel, nouveau mot de passe, puis l'app
    }
  });
  document.addEventListener('input', function (e) { if (e.target && e.target.id === 'bsLockPwd') sync(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.id === 'bsLockPwd') submit(); });

  // ----- Proposition « Activer Face ID ? » (une seule fois, juste après la création du mot de passe) et Réglages -----
  function offer() {
    if (!nativeShell()) return TMT.passkeyOffer ? TMT.passkeyOffer() : Promise.resolve(); // navigateur / PWA : proposition existante (clé d'accès)
    var none = Promise.resolve();
    if (ls(BIO_DECLINED) === '1' || ls(BIO_KEY) === '1' || !nativePossible()) return none;
    return nativeAvailable().then(function (ok) {
      if (!ok) return;
      return TMT.ui.confirm(T('Activer Face ID ?') + '\n' + T('Déverrouillez Noèsis plus vite la prochaine fois.'), { closeLabel: T('Fermer'), choices: [{ value: true, label: T('Activer') }, { value: false, label: T('Plus tard'), quiet: true }] }).then(function (yes) {
        if (yes !== true) { ls(BIO_DECLINED, '1'); return; }
        return nativeAuth().then(function () { ls(BIO_KEY, '1'); }, function () { /* annulé : activable dans Réglages */ });
      });
    }).catch(function () {});
  }
  // Écran « Face ID » de l'arrivée (13 déc. 2026) : mêmes mécanismes que offer(), sans fenêtre de confirmation (l'écran EST la question).
  // faceIdProbe() : vrai seulement sur téléphone ou tablette dont la biométrie est disponible, jamais déjà activée ni refusée ; ordinateur = faux (l'écran est sauté).
  function faceIdProbe() {
    if (/^(localhost|127.0.0.1)$|staging/.test(location.hostname)) return Promise.resolve(true); // staging et poste de développement : l'écran s'affiche toujours pour pouvoir le tester (jamais en production) ; « Oui » lance la vraie biométrie ou clé d'accès
    if (nativeShell()) {
      if (ls(BIO_DECLINED) === '1' || ls(BIO_KEY) === '1' || !nativePossible()) return Promise.resolve(false);
      return nativeAvailable().then(function (ok) { return !!ok; }, function () { return false; });
    }
    try { if (localStorage.getItem('noesis_passkey_declined') === '1' || localStorage.getItem('noesis_passkey_device') === '1') return Promise.resolve(false); } catch (e) { return Promise.resolve(false); }
    var mobile = /iPhone|iPad|Android/.test(navigator.userAgent || '') || (/Macintosh/.test(navigator.userAgent || '') && navigator.maxTouchPoints > 1);
    if (!mobile || !(TMT.passkey && TMT.passkey.supported() && window.PublicKeyCredential && window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable)) return Promise.resolve(false);
    return window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(function (ok) { return !!ok; }, function () { return false; });
  }
  // « Oui » : vraie configuration (coque native : biométrie locale ; navigateur / PWA : clé d'accès). Annulé ou échec = rien d'enregistré, activable plus tard dans Réglages.
  function faceIdAccept(quiet) {
    if (nativeShell()) return nativeAuth().then(function () { ls(BIO_KEY, '1'); ls(BIO_DECLINED, null); return true; }, function () { return false; });
    return (TMT.passkeyActivate ? TMT.passkeyActivate(quiet === true) : Promise.resolve(null)).then(function (list) { return !!list; }, function () { return false; });
  }
  // Réglages > Sécurité, coque native : le bloc Face ID sert à activer / désactiver la biométrie locale (les clés d'accès n'y existent pas).
  var settings = null;
  function paintSettings() { if (settings) settings.btn.textContent = T(ls(BIO_KEY) === '1' ? 'Désactiver vos données biométriques sur cet appareil' : 'Activer vos données biométriques sur cet appareil'); }
  function bindSettings(blk, list, btn, msg) {
    settings = null;
    if (!nativePossible()) return Promise.resolve(false);
    return nativeAvailable().then(function (ok) {
      if (!ok) return false;
      settings = { btn: btn, msg: msg };
      blk.classList.remove('hidden'); list.classList.add('hidden'); paintSettings();
      return true;
    });
  }
  function settingsClick() {
    if (!settings) return false;
    var m = settings.msg, b = settings.btn;
    m.textContent = '';
    if (ls(BIO_KEY) === '1') { ls(BIO_KEY, null); paintSettings(); m.textContent = T('Face ID désactivé.'); return true; }
    b.disabled = true;
    nativeAuth().then(function () { ls(BIO_KEY, '1'); ls(BIO_DECLINED, null); paintSettings(); m.textContent = T('Face ID activé.'); }, function () { /* annulé */ }).then(function () { b.disabled = false; });
    return true;
  }

  TMT.lock = {
    eligible: eligible,
    engage: engage,                         // engage(profil, true) : lancement à froid uniquement
    isLocked: function () { return locked; },
    release: function () { locked = false; busy = false; afterUnlock = null; var app = $('app'); if (app) app.removeAttribute('inert'); }, // sortie du verrou par « Mot de passe oublié » (nouveau mot de passe = nouvelle session)
    offerFaceId: offer,
    faceIdProbe: faceIdProbe, faceIdAccept: faceIdAccept, // écran Face ID de l'arrivée
    bindSettings: bindSettings,
    settingsActive: function () { return !!settings; },
    settingsClick: settingsClick,
    clear: function () { ls(BIO_KEY, null); ls(BIO_DECLINED, null); locked = false; } // déconnexion explicite : le verrou (et la biométrie locale) disparaissent
  };
})();
