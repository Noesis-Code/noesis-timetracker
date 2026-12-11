/* Écran de verrouillage (11 déc. 2026, Émilien) : sur un appareil où la personne est déjà connectée (session valide), l'app rouverte ou revenue au premier plan demande
   UNIQUEMENT Face ID (lancé seul s'il est activé) ou le mot de passe. Jamais de courriel ni de code. Le verrou est LOCAL : la session serveur reste.
   Mot de passe : POST /api/session/unlock (compte de la session courante, mêmes 3 essais puis 30 min que la connexion).
   Face ID : navigateur/PWA = clé d'accès WebAuthn existante (TMT.passkey) ; coque NATIVE iOS (clés d'accès désactivées dans native-shell.js) = plugin Capacitor de biométrie locale
   (@aparajita/capacitor-biometric-auth, nom natif « BiometricAuthNative » ; Face ID / Touch ID sur iPhone, empreinte ou visage sur Android, code de l'appareil à défaut), qui ne sert qu'à lever ce verrou : aucune donnée biométrique ni mot de passe n'est stocké. Sans le plugin (build qui ne l'embarque pas), repli sur le mot de passe seul. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var LOCK_GRACE_MS = 2 * 60 * 60 * 1000; // délai de grâce (décision d'Émilien, 11 déc. 2026) : le verrou n'apparaît qu'après 2 h ou plus hors du premier plan ; en dessous, retour direct dans l'app
  var LAST_KEY = 'noesis_last_active';      // dernière activité au premier plan (horodatage), lue au retour et au démarrage à froid
  var BIO_KEY = 'noesis_bio_lock';          // biométrie locale activée sur cet appareil (coque native)
  var BIO_DECLINED = 'noesis_bio_declined'; // « Plus tard » : la proposition n'est plus refaite (Réglages reste)
  var SKIP_KEY = 'noesis_no_lock_once';     // posé par app.js avant un rechargement qui suit immédiatement une connexion (nouveau mot de passe choisi)
  var locked = false, busy = false, started = false; // started : le verrou de démarrage a déjà joué dans ce lancement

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

  // ----- Écran -----
  function touch() { ls(LAST_KEY, String(Date.now())); }
  function stale() { var last = Number(ls(LAST_KEY)); return !last || Date.now() - last >= LOCK_GRACE_MS; } // jamais vu = on verrouille
  function appVisible() { var a = $('app'); return !!a && !a.classList.contains('hidden'); }
  function eligible(p, force) { return !!(p && p.hasPassword === true && !p.needsPassword && !p.onboardingStep && (force || appVisible())); }
  function say(m) { var el = $('lockMsg'); if (el) el.textContent = m || ''; }
  function sync() { var go = $('lockGo'); if (go) go.disabled = busy || !$('lockPwd').value.trim(); }
  function show() {
    var el = $('lockScreen'), app = $('app');
    if (!el) return;
    el.classList.remove('hidden');
    if (app) app.setAttribute('inert', '');
    document.documentElement.classList.add('verrouille');
    var pr = profile(); $('lockUser').value = (pr && pr.email) || ''; // identifiant lié, invisible : le gestionnaire de mots de passe remplit le champ (Face ID)
    $('lockPwd').value = ''; say(''); sync();
    $('lockBio').classList.toggle('hidden', !faceIdOn());
  }
  function unlock() {
    locked = false; busy = false; touch();
    var el = $('lockScreen'), app = $('app');
    if (el) el.classList.add('hidden');
    if (app) app.removeAttribute('inert');
    document.documentElement.classList.remove('verrouille');
    $('lockPwd').value = ''; say('');
  }
  function engage(p, force) {
    if (locked || (force === true && started) || !eligible(p, force === true)) return false;
    if (force === true) {
      // Lancement à froid (app fermée puis rouverte, ou page rechargée) : verrou TOUJOURS, quel que soit le temps écoulé (11 déc. 2026, Émilien).
      // Seule exception : un rechargement voulu par l'app juste après une connexion (flag de session, consommé ici), pour ne pas verrouiller à la sortie d'un choix de mot de passe.
      var skip = false; try { skip = sessionStorage.getItem(SKIP_KEY) === '1'; sessionStorage.removeItem(SKIP_KEY); } catch (e) { /* rien */ }
      if (skip) { touch(); started = true; return false; }
      started = true;
    } else if (!stale()) { touch(); return false; } // simple retour au premier plan : le délai de grâce de 2 h s'applique
    locked = true; show();
    if (faceIdOn()) setTimeout(function () { if (locked) faceId(true); }, 350); // lancé seul ; annulé ou échoué, le champ mot de passe reste là
    else setTimeout(function () { try { $('lockPwd').focus(); } catch (e) { /* rien */ } }, 80);
    return true;
  }
  function submit() {
    var pw = $('lockPwd').value.trim();
    if (!pw || busy) return;
    busy = true; sync(); say('');
    api('POST', '/api/session/unlock', { password: pw }).then(unlock, function (e) {
      busy = false; $('lockPwd').value = ''; sync();
      say((e && e.message) || T('Réessayez')); // session expirée (needsLogin) : api() recharge vers la connexion complète
    });
  }
  function faceId(auto) {
    if (busy) return;
    var p = profile();
    if (nativeOn()) {
      nativeAuth().then(unlock, function () { if (!auto) say(T('Face ID n’a pas pu vous reconnaître.')); });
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
        .catch(function (err) { if (!auto && !(err && (err.name === 'NotAllowedError' || err.name === 'AbortError'))) say((err && err.message) || T('Face ID n’a pas pu vous reconnaître.')); })
        .then(function () { busy = false; sync(); });
    }
  }

  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t || !locked) return;
    if (t.closest('#lockGo')) submit(); else if (t.closest('#lockBio')) faceId(false);
  });
  document.addEventListener('input', function (e) { if (e.target && e.target.id === 'lockPwd') sync(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.id === 'lockPwd') submit(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { if (!locked) touch(); return; }
    engage(profile()); // retour au premier plan : verrouille si la dernière activité remonte à 2 h ou plus (sinon, rafraîchit l'horodatage)
  });
  window.addEventListener('pagehide', function () { if (!locked) touch(); });
  setInterval(function () { if (!locked && document.visibilityState === 'visible' && profile() && appVisible()) touch(); }, 60 * 1000); // l'app ouverte reste « active » ; un système qui la tue sans événement laisse au pire 1 min d'écart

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
  // Réglages > Sécurité, coque native : le bloc Face ID sert à activer / désactiver la biométrie locale (les clés d'accès n'y existent pas).
  var settings = null;
  function paintSettings() { if (settings) settings.btn.textContent = T(ls(BIO_KEY) === '1' ? 'Désactiver Face ID sur cet appareil' : 'Activer Face ID sur cet appareil'); }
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
    GRACE_MS: LOCK_GRACE_MS,
    engage: engage,                         // engage(profil, force) : force = démarrage, avant l'affichage de l'app
    isLocked: function () { return locked; },
    offerFaceId: offer,
    bindSettings: bindSettings,
    settingsActive: function () { return !!settings; },
    settingsClick: settingsClick,
    clear: function () { ls(BIO_KEY, null); ls(BIO_DECLINED, null); locked = false; } // déconnexion explicite : le verrou (et la biométrie locale) disparaissent
  };
})();
