(function () {
  'use strict';

  // Espace de noms partagé entre app.js et les fichiers Objectifs
  // (objectifs-page1.js/-page2.js/-page3.js, public/js/) — chantier de
  // restructuration du 28 septembre 2026 (demande d'Emilien) : chaque page
  // du volet Objectifs a désormais son propre fichier JS/CSS, chargé par
  // index.html ; ce qu'elles doivent encore partager (fonctions utilitaires,
  // état en cours) passe par ici plutôt que par une variable de ce fichier.
  window.TMT = window.TMT || {};

  // ===================== ÉTAT / STOCKAGE PROFIL =====================
  var STORAGE_KEY = 'noesis_profile';
  var profile = null; // { id, name, color, theme }
  var activitiesCache = [];
  var timerInterval = null;
  var timerStartMs = null;
  // Écart (ms) entre l'horloge du serveur et celle du téléphone, appris des réponses du chrono (serverNow) et gardé pour l'hors ligne. Corrige le chrono d'un téléphone en avance/en retard ; ignoré sous 5 s.
  // clockSkewFrom : écart mesuré au milieu de la requête (envoi -> réponse) pour neutraliser la latence ; recalculé à chaque réponse (aucune dérive) ; valeur absurde (NaN, > 1 jour, réponse avant l'envoi) = ignorée, on garde l'écart précédent.
  function clockSkewFrom(serverNow, sentAt, recvAt, previous) {
    if (typeof serverNow !== 'number' || !isFinite(serverNow)) return previous;
    if (!isFinite(sentAt) || !isFinite(recvAt) || recvAt < sentAt) return previous;
    var d = serverNow - (sentAt + recvAt) / 2;
    if (!isFinite(d) || Math.abs(d) > 86400000) return previous;
    return Math.abs(d) < 5000 ? 0 : Math.round(d);
  }
  var clockSkewMs = 0;
  try { clockSkewMs = clockSkewFrom(Date.now() + Number(localStorage.getItem('tmtClockSkew')), Date.now(), Date.now(), 0) || 0; } catch (e) { /* stockage indisponible */ }
  function nowMs() { return Date.now() + clockSkewMs; }
  function noteServerNow(serverNow, sentAt) {
    var next = clockSkewFrom(serverNow, sentAt, Date.now(), clockSkewMs);
    if (next === clockSkewMs) return;
    clockSkewMs = next;
    try { localStorage.setItem('tmtClockSkew', String(clockSkewMs)); } catch (e) { /* ignoré */ }
  }
  // Rattachement OPTIONNEL de la session en cours à une CATÉGORIE Objectifs
  // (17 septembre 2026, suppression totale des sous-projets — remplace le
  // rattachement sous-projet du 4 septembre 2026). null = aucune catégorie,
  // et c'est le cas normal. `chronoRunningActivityId` sert de garde
  // anti-réponse-en-vol : la liste des catégories arrive de façon
  // asynchrone, et on ne veut pas peupler le sélecteur avec celles d'une
  // activité qu'on vient de quitter (même motif que viewProfileUserId).
  var chronoRunningActivityId = null;
  var chronoRunningCategory = null;
  // Couleur de base de l'activité en cours (mémorisée pour le sélecteur pôle/secteur).
  var chronoRunningActivityColor = null;
  // Périodes indépendantes par section de Statistiques — 30 août 2026, sur
  // demande d'Emilien : plus de sélecteur global (#statsPeriodSwitch), chaque
  // section choisit sa propre période via son menu "⋮" (voir plus bas).
  // (currentPiePeriod retirée le 1er septembre 2026 : la Répartition n'a plus
  // de période à elle, elle suit celle de la Feuille de temps ci-dessous —
  // voir renderPieFromTimesheet.)
  // Mode "Aujourd'hui" de la Répartition (3 septembre 2026) : quand il est
  // actif, le camembert est DÉSYNCHRONISÉ de la Feuille de temps et n'affiche
  // que la journée en cours. Toujours false par défaut, et systématiquement
  // remis à false à chaque ouverture de l'onglet Statistiques (voir
  // switchTab) — la synchronisation reste le comportement normal.
  var pieTodayMode = false;
  var pieWeekMode = false; // 2 oct. 2026 : 3 états du bouton — synchronisé → Aujourd'hui → Semaine (depuis lundi) → synchronisé
  // Dernière réponse de la Feuille de temps, gardée pour pouvoir
  // resynchroniser le camembert instantanément au second clic, sans refetch.
  var lastTimesheetPieData = null;
  // Graphique : plus de "période" au sens plage depuis le 1er septembre 2026
  // (demande d'Emilien) — le Graphique couvre toujours tout l'historique
  // (voir totalRangeForUser côté serveur), seule la granularité des points
  // se choisit ('day' | 'week' | 'month', 'day' par défaut).
  var currentTimesheetPeriod = 'week'; // 'week' | 'month' | 'year'
  var currentTimesheetOffset = 0; // décalage en semaines calendaires ; repart à 0 à chaque ouverture de l'onglet Statistiques
  var currentTimesheetMonthOffset = 0; // décalage en mois (vue calendrier) ; repart à 0 lui aussi
  var currentTimesheetYearOffset = 0; // décalage en années (vue Année)
  var currentTimesheetPeriodOffset = 0; // décalage en périodes de 4 semaines (vue Période)
  var currentHistoryWeekOffset = 0; // idem, pour l'historique modifiable du Chrono (#chronoHistoryPanel)
  // Ni la Feuille de temps (retiré le 1er septembre 2026) ni le Graphique
  // (retiré le même jour, demande d'Emilien : « supprimer le mode plein
  // écran de graphique ») n'ont plus de plein écran : plus de variable
  // d'état ici, voir #statsTimesheetBlock et #statsChartBlock.
  // ----- Pincement à deux doigts pour zoomer le Graphique : essayé le
  // 2 septembre 2026 (demande d'Emilien : « comme sur TradingView »),
  // reconstruit le même jour après une première régression signalée
  // (« je ne peux pas voir tous les jours en même temps [...] cela bug »),
  // puis ANNULÉ ENTIÈREMENT à la demande d'Emilien après un nouveau
  // problème (saut visuel pendant le pincement) : « On annule la dernière
  // modification de pincement. On repasse à la version d'avant graphique
  // simple. » Le Graphique n'a donc plus aucune capacité de zoom — tous les
  // jours sont dessinés à un espacement fixe (CHART_DAY_SPACING ci-dessous),
  // le panoramique est le simple défilement horizontal natif de
  // `.chartScroll`. Historique complet des trois tentatives : voir
  // noesis-timetracker-journal-statistiques.md.
  var CHART_DAY_SPACING = 56; // espacement fixe entre deux points, en pixels
  var currentTheme = 'dark';
  var currentLang = 'fr'; // 'fr' par défaut depuis le 9 sept. 2026 (nouveaux comptes) ; voir applyLang plus bas
  // Langue appliquée dès le chargement du script (avant tout rendu construit au niveau racine avec t()) :
  // sans cela, les listes dessinées au démarrage (ex. sélecteur « Recherche » des projets) restaient en français.
  try {
    var earlyProfile = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (earlyProfile && earlyProfile.lang === 'en' && window.NoesisI18n) currentLang = NoesisI18n.setLang('en');
  } catch (e) { /* ignore */ }

  // ----- Verrouillage d'orientation (30 août 2026, demande d'Emilien) -----
  // NOTE (1er septembre 2026) : ce commentaire décrit l'état du 30 août. Depuis,
  // les plein écrans de Statistiques ne font plus de rotation CSS (Feuille de
  // temps et Graphique), et celui de la Feuille de temps a été retiré tout
  // court — seuls les deux plein écrans de Communauté
  // (#communityActivityTimesheetBlock / #communityActivityChartBlock) simulent
  // encore un paysage par rotation CSS. lockPortraitOrientation() reste appelée
  // au chargement de l'app et par ces deux boutons-là.
  // La Feuille de temps et le Graphique simulaient un plein écran paysage par
  // rotation CSS, pensée pour un téléphone qui reste physiquement tenu en
  // portrait. Le 30 août 2026, la rotation automatique réelle du téléphone
  // entrait encore en conflit avec cette rotation forcée malgré le correctif
  // CSS @media (orientation: ...) posé plus tôt le même jour (ce correctif
  // évite que l'affichage casse une fois la rotation réelle survenue, mais ne
  // l'empêche pas de survenir). Demande explicite d'Emilien : empêcher
  // purement et simplement l'app de tourner automatiquement, plutôt que de
  // continuer à s'adapter après coup. Deux mécanismes complémentaires :
  //   1. `public/manifest.webmanifest` : "orientation": "portrait" (verrouille
  //      la rotation quand l'app est installée sur l'écran d'accueil,
  //      Android/Chrome uniquement — non supporté par iOS Safari).
  //   2. Ici, la Screen Orientation API en best-effort : fonctionne aussi en
  //      onglet navigateur classique sur Android/Chrome (pas besoin d'être
  //      installée), mais reste silencieusement sans effet si non supportée
  //      (iOS Safari ne l'implémente pas du tout) ou si le navigateur exige un
  //      contexte plein écran/geste utilisateur qu'on n'a pas — d'où l'appel
  //      répété au moment des clics plein écran ci-dessous (un clic est un
  //      geste utilisateur, ça augmente les chances de succès). Le correctif
  //      CSS @media (orientation: ...) reste en place tel quel comme filet de
  //      sécurité pour les cas où ce verrouillage ne prend pas (iOS en
  //      particulier) : si jamais la rotation survient malgré tout, l'affichage
  //      ne casse toujours pas.
  function lockPortraitOrientation() {
    try {
      if (screen.orientation && typeof screen.orientation.lock === 'function') {
        screen.orientation.lock('portrait').catch(function () {});
      }
    } catch (err) { /* API non supportée ou verrouillage refusé : on ignore, le CSS prend le relais */ }
  }
  lockPortraitOrientation();

  // Palettes de couleurs d'activités, une par thème. Les 8 couleurs suivent
  // l'ordre de l'arc-en-ciel (rouge, orange, jaune, vert, cyan, bleu, indigo,
  // violet) ; chaque couleur sombre a sa jumelle claire au même index (même
  // teinte, seule la luminosité change) : changer de thème garde "la même"
  // couleur d'activité. Comme seules ces couleurs sont sélectionnables, on
  // n'a plus besoin de calculer une couleur de texte au cas par cas : c'est
  // le thème actif qui décide.
  //
  // Valeurs lues depuis public/theme-palette.js (chargé juste avant ce
  // fichier dans index.html, comme i18n.js) plutôt que recopiées ici — source
  // unique partagée avec server/lib/theme.js depuis le 1er septembre 2026
  // (Design, voir l'audit doublons/code mort). Pour changer une couleur,
  // modifier public/theme-palette.js — pas cette ligne.
  var PALETTES = {
    dark: NOESIS_THEME_PALETTES.DARK_PALETTE,
  };

  function loadProfile() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function saveProfile(p) {
    // Un serveur pas encore redémarré depuis la mise à jour "langue" renvoie
    // un profil SANS champ `lang`. On garde alors la langue déjà connue au
    // lieu de la perdre silencieusement (sans ça, elle retombe sur le
    // français au rendu suivant, ce qui donnait l'impression que le bouton
    // "Anglais" ne faisait rien).
    if (p && p.lang === undefined && profile && profile.lang) p.lang = profile.lang;
    profile = p;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); } catch (e) { /* ignore */ }
    applyTheme(p.theme);
    renderIdentityHeader();
  }
  function clearProfile() {
    if (window.TMT && TMT.lock) TMT.lock.clear(); // déconnexion explicite : plus de verrou ni de biométrie locale
    // 25 septembre 2026 : aucune donnée hors ligne ne survit à la déconnexion.
    clearOfflineData();
    profile = null;
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  }

  // ===================== UTILITAIRES =====================
  function $(id) { return document.getElementById(id); }
  function pad(n) { return n < 10 ? '0' + n : String(n); }

  // Stats / camembert : sous 1 min = 0 ; ensuite à la minute, 30 s et moins vers le bas, 31 s et plus vers le haut (1 min 30 s -> 1 min, 1 min 31 s -> 2 min).
  function formatHMStats(seconds) {
    return TMT.ui.heures(seconds < 60 ? 0 : Math.ceil((seconds - 30) / 60));
  }

  // Partout (sauf la confirmation d'arrêt) : même arrondi que formatHMStats ; sous 1 min rien ne s'affiche (la donnée reste en base).
  function formatHM(seconds) {
    return formatHMStats(seconds);
  }

  // Déconnexion forcée par le serveur (7 septembre 2026 — correctif du
  // bouton "Se déconnecter de tous les appareils", server/lib/session.js) :
  // un rejet 401 portant `needsLogin: true` signifie que le témoin de
  // session de CET appareil vient d'être invalidé (epoch changée par un
  // autre appareil, ou expiration à 180 jours) — jusqu'ici rien ne le
  // distinguait d'une erreur ordinaire côté client, l'appareil restait
  // affiché comme connecté et se contentait d'accumuler des messages
  // "Non authentifié" éparpillés au lieu de redemander le code. `location.
  // reload()` refait passer par la section DÉMARRAGE plus bas, qui redemande
  // le PIN une seule fois exactement comme au premier chargement post-
  // chantier session (voir plus bas). `sessionLostHandled` évite de
  // recharger plusieurs fois si plusieurs appels échouent d'un coup
  // (plusieurs minuteurs de rafraîchissement en parallèle, par exemple).
  var sessionLostHandled = false;
  function handleSessionLost() {
    if (sessionLostHandled) return;
    sessionLostHandled = true;
    // 18 oct. 2026 : garde-fou anti-boucle (un appel 401 au démarrage hors connexion
    // rechargeait la page à l'infini → écran noir). Au plus 1 rechargement / 15 s.
    try {
      var last = Number(sessionStorage.getItem('noesisSessionLostAt') || 0);
      if (Date.now() - last < 15000) {
        // Déjà rechargé à l'instant et toujours sans session : redemande le code ici plutôt que d'afficher une app vide.
        if (profile) { if (profile.email) askEmailCode(profile.email); else { showOnboarding(); showOnbPinStep({ id: profile.id, name: profile.name, lastName: profile.lastName || '', color: profile.color, hasPin: true }); } }
        return;
      }
      sessionStorage.setItem('noesisSessionLostAt', String(Date.now()));
    } catch (e) {}
    if (!profile) return; // pas connecté : rien à recharger, l'écran de connexion s'affiche
    // Feuille d'accueil encore là (démarrage sans session) : on l'ouvre ici, sans recharger. Un rechargement relançait le démarrage, qui redemandait un code : deux codes en 150 ms, le premier invalidé (11 déc. 2026).
    if (profile.email && window.bsCodeOpen && window.bsCodeOpen(profile.email)) { showOnboarding(); return; }
    location.reload();
  }

  // Fuseau horaire IANA du téléphone/navigateur (9 septembre 2026, demande
  // d'Emilien : « assure-toi que le fuseau horaire de l'app s'ajuste
  // automatiquement au fuseau horaire du téléphone de l'utilisateur »).
  // Calculé une seule fois : il ne peut pas changer en cours de page (un
  // changement de fuseau système ne s'applique qu'au prochain chargement),
  // et Intl.DateTimeFormat().resolvedOptions().timeZone est disponible sur
  // tous les navigateurs ciblés par l'app sans bibliothèque supplémentaire.
  // Lu côté serveur par server/lib/session.js (en-tête X-Client-Tz), avec
  // repli silencieux sur America/Toronto si jamais indisponible ou invalide
  // — aucun risque de casser un appel si cette détection échoue.
  var clientTimezone = null;
  try {
    clientTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch (e) { /* ignore — repli serveur sur le fuseau par défaut */ }

  // Portée d'appartenance (19 nov. 2026) : ce que je gère par activité, lu dans GET .../goals/categories (champ managed) ; sert à ne montrer que les actions permises (rien de grisé).
  var porteeCache = {};
  function notePortee(url, data) {
    var m = /^\/api\/activities\/(\d+)\/goals\/categories(\?|$)/.exec(url);
    if (m && data && data.managed) porteeCache[m[1]] = data.managed;
  }

  // 19 oct. 2026 (anti-rebond IA) : 4e argument facultatif `opts.signal` (AbortController) pour annuler une requête IA devenue obsolète.
  function apiRaw(method, url, body, opts) {
    // 25 septembre 2026 (consultation et modifications hors ligne) : voir le
    // bloc « DONNÉES HORS LIGNE » juste en dessous. Toutes les lectures (GET)
    // passent par une copie locale ; certaines écritures (pôles/secteurs)
    // sont mises en file d'attente sans réseau.
    if (method === 'GET') {
      return apiNetwork(method, url, body).then(function (data) {
        notePortee(url, data);
        offlineCachePut(url, data);
        setOfflineDataBanner(null);
        return data;
      }, function (err) {
        if (!err || !err.offline) throw err;
        return offlineCacheGet(url).then(function (entry) {
          if (!entry) throw err;
          setOfflineDataBanner(entry.savedAt);
          // serverNow d'une copie locale est périmé : il fausserait l'écart d'horloge.
          if (entry.data && typeof entry.data === 'object' && 'serverNow' in entry.data) { var copy = Object.assign({}, entry.data); delete copy.serverNow; return copy; }
          return entry.data;
        });
      });
    }
    var write = matchOfflineWrite(method, url);
    if (write) {
      if (navigator.onLine === false) return queueOfflineWrite(method, url, body, write);
      return apiNetwork(method, url, body).catch(function (err) {
        if (err && err.offline) return queueOfflineWrite(method, url, body, write, !!err.timedOut);
        throw err;
      });
    }
    return apiNetwork(method, url, body, opts);
  }
  // Une écriture sur les pôles, secteurs ou objectifs remet à zéro les couleurs standard (TMT.ui.couleur) : l'ordre et les nuances suivent aussitôt les Réglages et l'arbre.
  function api(method, url, body, opts) {
    var p = apiRaw(method, url, body, opts);
    if (method !== 'GET' && /\/goals\/categories|\/objectifs\b/.test(String(url))) { var reset = function () { if (window.TMT.ui && window.TMT.ui.couleursReset) window.TMT.ui.couleursReset(); }; p.then(reset, reset); }
    return p;
  }

  // ===================== DONNÉES HORS LIGNE (25 septembre 2026) =====================
  // Cadré avec Emilien via AskUserQuestion :
  //  - LECTURE : copie automatique dans l'appli de chaque réponse GET réussie
  //    (IndexedDB « noesis-api-cache », une entrée par profil + adresse, sans
  //    userId/markRead dans la clé). Hors ligne, la copie est servie et un
  //    bandeau indique « Données hors ligne du … ». Discussions : TEXTE
  //    UNIQUEMENT (rectification d'Emilien) — toute pièce jointe/image
  //    (`attachments`, chaînes `data:`) est retirée avant d'être gardée.
  //  - PRÉCHARGEMENT LÉGER (preloadOfflineData) au démarrage en ligne :
  //    activités, fenêtre Activité (pôles/secteurs, Objectifs, discussion,
  //    stats de la période par défaut), Statistiques/Feuille de temps par
  //    défaut. Tout écran ouvert en ligne est aussi gardé.
  //  - ÉCRITURE : pôles et secteurs — ajouter, renommer, retirer,
  //    réordonner — possibles hors ligne. Appliqués tout de suite à la copie
  //    locale (l'écran montre le changement), mis en file (localStorage),
  //    envoyés au retour du réseau. Conflit (le pôle/secteur a changé
  //    ailleurs entre-temps) : la dernière modification demande
  //    confirmation (« … a été modifié pendant que tu étais hors ligne.
  //    Souhaites-tu appliquer tes modifications hors ligne ? »).
  // Effacé à la déconnexion (clearProfile) : rien ne reste sur l'appareil.
  var OFFLINE_CACHE_DB = 'noesis-api-cache';

  function offlineCacheKey(url) {
    var parts = String(url).split('?');
    var params = (parts[1] || '').split('&').filter(function (p) {
      var k = p.split('=')[0];
      return p && k !== 'userId' && k !== 'markRead';
    }).sort();
    return (profile ? profile.id : '') + '|' + parts[0] + (params.length ? '?' + params.join('&') : '');
  }

  function offlineCacheDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB indisponible')); return; }
      var req = indexedDB.open(OFFLINE_CACHE_DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('responses'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  // Texte uniquement : pièces jointes et images (data:) retirées.
  function stripOfflineMedia(value) {
    if (typeof value === 'string') return value.indexOf('data:') === 0 ? null : value;
    if (Array.isArray(value)) return value.map(stripOfflineMedia);
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).forEach(function (k) {
        out[k] = k === 'attachments' && Array.isArray(value[k]) ? [] : stripOfflineMedia(value[k]);
      });
      return out;
    }
    return value;
  }

  function offlineCachePut(url, data) {
    if (!profile) return Promise.resolve();
    var key = offlineCacheKey(url);
    var entry = { savedAt: Date.now(), data: stripOfflineMedia(data) };
    return offlineCacheDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction('responses', 'readwrite');
        tx.objectStore('responses').put(entry, key);
        tx.oncomplete = tx.onerror = tx.onabort = function () { db.close(); resolve(); };
      });
    }).catch(function () { /* pas de copie : rien de grave */ });
  }

  function offlineCacheGet(url) {
    if (!profile) return Promise.resolve(null);
    var key = offlineCacheKey(url);
    return offlineCacheDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction('responses', 'readonly');
        var req = tx.objectStore('responses').get(key);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { resolve(null); };
        tx.oncomplete = function () { db.close(); };
      });
    }).catch(function () { return null; });
  }

  // Modifie une copie locale en place (modifications hors ligne).
  function offlineCacheUpdate(url, fn) {
    return offlineCacheGet(url).then(function (entry) {
      if (!entry) return null;
      fn(entry.data);
      var key = offlineCacheKey(url);
      return offlineCacheDb().then(function (db) {
        return new Promise(function (resolve) {
          var tx = db.transaction('responses', 'readwrite');
          tx.objectStore('responses').put(entry, key);
          tx.oncomplete = tx.onerror = tx.onabort = function () { db.close(); resolve(entry.data); };
        });
      });
    }).catch(function () { return null; });
  }

  function clearOfflineData() {
    try { indexedDB.deleteDatabase(OFFLINE_CACHE_DB); indexedDB.deleteDatabase('noesis-offline'); } catch (e) { /* ignore */ }
    try { localStorage.removeItem('noesis_today_v1'); localStorage.removeItem('noesis_modules'); } catch (e) { /* ignore */ }
    try {
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf('noesis-offline:') === 0) localStorage.removeItem(k); });
    } catch (e) { /* ignore */ }
  }

  // ----- Bandeau hors ligne (données affichées + modifications en attente) -----
  var offlineBannerState = { savedAt: null, note: '', noteTimer: null };
  function renderOfflineBanner() {
    var el = document.getElementById('offlineBanner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'offlineBanner';
      el.className = 'offlineBanner hidden';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    var lines = [];
    if (offlineBannerState.savedAt) {
      var d = new Date(offlineBannerState.savedAt);
      lines.push(t('Hors ligne — données enregistrées du {date}', {
        date: pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()),
      }));
    }
    var pending = loadOfflineWrites().length;
    if (pending) lines.push(t('{n} modification(s) en attente — la synchronisation se fera au retour du réseau.', { n: pending }));
    if (offlineBannerState.note) lines.push(offlineBannerState.note);
    el.textContent = lines.join('\n');
    el.classList.toggle('hidden', !lines.length);
  }
  function setOfflineDataBanner(savedAt) {
    if (savedAt === null && offlineBannerState.savedAt === null) { renderOfflineBanner(); return; }
    // Plusieurs écrans peuvent servir des copies d'âges différents : on
    // affiche la plus ancienne.
    offlineBannerState.savedAt = savedAt === null ? null
      : (offlineBannerState.savedAt ? Math.min(offlineBannerState.savedAt, savedAt) : savedAt);
    renderOfflineBanner();
  }
  function setOfflineBannerNote(note) {
    offlineBannerState.note = note || '';
    if (offlineBannerState.noteTimer) clearTimeout(offlineBannerState.noteTimer);
    if (note) offlineBannerState.noteTimer = setTimeout(function () { setOfflineBannerNote(''); }, 10000);
    renderOfflineBanner();
  }

  // ----- Modifications hors ligne : pôles et secteurs -----
  var OFFLINE_WRITE_PATTERNS = [
    { re: /^\/api\/activities\/(\d+)\/goals\/categories$/, method: 'POST', kind: 'addPole' },
    { re: /^\/api\/activities\/(\d+)\/goals\/categories-reorder$/, method: 'PUT', kind: 'reorderPoles' },
    { re: /^\/api\/activities\/(\d+)\/goals\/categories\/([^\/?]+)\/secteurs$/, method: 'POST', kind: 'addSecteur' },
    { re: /^\/api\/activities\/(\d+)\/goals\/categories\/([^\/?]+)\/secteurs-reorder$/, method: 'PUT', kind: 'reorderSecteurs' },
    { re: /^\/api\/activities\/(\d+)\/goals\/categories\/([^\/?]+)\/secteurs\/([^\/?]+)$/, method: 'PUT', kind: 'renameSecteur' },
    { re: /^\/api\/activities\/(\d+)\/goals\/categories\/([^\/?]+)\/secteurs\/([^\/?]+)$/, method: 'DELETE', kind: 'removeSecteur' },
    { re: /^\/api\/activities\/(\d+)\/goals\/categories\/([^\/?]+)$/, method: 'PUT', kind: 'renamePole' },
    { re: /^\/api\/activities\/(\d+)\/goals\/categories\/([^\/?]+)$/, method: 'DELETE', kind: 'removePole' },
  ];
  function matchOfflineWrite(method, url) {
    var path = String(url).split('?')[0];
    for (var i = 0; i < OFFLINE_WRITE_PATTERNS.length; i++) {
      var p = OFFLINE_WRITE_PATTERNS[i];
      if (p.method !== method) continue;
      var m = path.match(p.re);
      if (m && m[2] !== 'auto-task') return { kind: p.kind, activityId: m[1], poleKey: m[2] || null, secteurKey: m[3] || null };
    }
    return null;
  }
  function loadOfflineWrites() { return offlineStoreGet('writes') || []; }
  function saveOfflineWrites(list) { offlineStoreSet('writes', list && list.length ? list : null); }
  function categoriesUrl(activityId) { return '/api/activities/' + activityId + '/goals/categories'; }

  function findCategoryEntity(doc, key) {
    var cats = (doc && doc.categories) || [];
    for (var i = 0; i < cats.length; i++) {
      if (String(cats[i].key) === String(key)) return { type: 'pole', entity: cats[i], list: cats, index: i };
      var secs = cats[i].secteurs || [];
      for (var j = 0; j < secs.length; j++) {
        if (String(secs[j].key) === String(key)) return { type: 'secteur', entity: secs[j], list: secs, index: j, pole: cats[i] };
      }
    }
    return null;
  }

  function reorderByKeys(list, keys) {
    var byKey = {};
    list.forEach(function (x) { byKey[String(x.key)] = x; });
    var out = keys.map(function (k) { return byKey[String(k)]; }).filter(Boolean);
    list.forEach(function (x) { if (out.indexOf(x) === -1) out.push(x); });
    list.length = 0;
    Array.prototype.push.apply(list, out);
  }

  // `maybeSent` : la requête a été abandonnée par délai, le serveur a peut-être déjà créé l'élément : on note les clés connues
  // AVANT l'ajout local pour que le rejeu adopte l'élément créé au lieu d'en créer un second (voir flushOfflineWrites).
  function queueOfflineWrite(method, url, body, w, maybeSent) {
    var op = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), method: method, url: url, body: body || null,
      kind: w.kind, activityId: w.activityId, at: Date.now(), before: null, tmpKey: null };
    if (w.kind === 'addPole' || w.kind === 'addSecteur') op.tmpKey = 'tmp-' + op.id;
    return offlineCacheUpdate(categoriesUrl(w.activityId), function (doc) {
      var cats = doc.categories || (doc.categories = []);
      var targetKey = w.secteurKey || w.poleKey;
      var found = targetKey ? findCategoryEntity(doc, targetKey) : null;
      if (found) op.before = { label: found.entity.label, type: found.type };
      var label = body && typeof body.label === 'string' ? body.label.trim() : '';
      if (maybeSent && (w.kind === 'addPole' || w.kind === 'addSecteur')) {
        var known = w.kind === 'addPole' ? cats : ((found && found.entity.secteurs) || []);
        op.knownKeys = known.map(function (x) { return String(x.key); });
      }
      if (w.kind === 'addPole') cats.unshift({ key: op.tmpKey, label: label, secteurs: [] });
      else if (w.kind === 'addSecteur' && found) (found.entity.secteurs || (found.entity.secteurs = [])).push({ key: op.tmpKey, label: label, parentKey: w.poleKey });
      else if ((w.kind === 'renamePole' || w.kind === 'renameSecteur') && found) found.entity.label = label;
      else if ((w.kind === 'removePole' || w.kind === 'removeSecteur') && found) found.list.splice(found.index, 1);
      else if (w.kind === 'reorderPoles') { op.before = { order: cats.map(function (c) { return String(c.key); }) }; reorderByKeys(cats, (body && body.keys) || []); }
      else if (w.kind === 'reorderSecteurs' && found) {
        op.before = { order: (found.entity.secteurs || []).map(function (s) { return String(s.key); }) };
        reorderByKeys(found.entity.secteurs || [], (body && body.keys) || []);
      }
    }).then(function () {
      var list = loadOfflineWrites();
      list.push(op);
      saveOfflineWrites(list);
      renderOfflineBanner();
      registerOfflineWritesListener();
      return { ok: true, queuedOffline: true };
    });
  }

  // Envoi au retour du réseau, dans l'ordre de saisie.
  var offlineWritesFlushing = null;
  function flushOfflineWrites() {
    if (offlineWritesFlushing) return offlineWritesFlushing;
    var ops = loadOfflineWrites();
    if (!ops.length || !profile) return Promise.resolve(true);
    var tmpMap = {};
    var fresh = {};
    var notes = [];
    var touched = {};
    function resolveTmp(s) {
      return String(s).replace(/tmp-[0-9]+-[a-z0-9]+/g, function (k) { return tmpMap[k] || k; });
    }
    function freshDoc(activityId) {
      if (fresh[activityId]) return Promise.resolve(fresh[activityId]);
      return apiNetwork('GET', categoriesUrl(activityId)).then(function (doc) { fresh[activityId] = doc; return doc; });
    }
    function typeLabel(type) { return type === 'secteur' ? t('secteur') : t('pôle'); }
    function step(i) {
      if (i >= ops.length) return Promise.resolve(true);
      var op = ops[i];
      var url = resolveTmp(op.url);
      var body = op.body ? JSON.parse(resolveTmp(JSON.stringify(op.body))) : undefined;
      var w = matchOfflineWrite(op.method, url) || {};
      var targetKey = w.secteurKey || w.poleKey;
      function remove() { var rest = loadOfflineWrites().filter(function (o) { return o.id !== op.id; }); saveOfflineWrites(rest); }
      return freshDoc(op.activityId).then(function (doc) {
        var ask = null;   // question de conflit hors ligne (fenêtre maison, plus de confirm natif)
        var needsCheck = targetKey && !/^tmp-/.test(targetKey) && op.kind !== 'addPole';
        if (needsCheck && op.kind !== 'addSecteur') {
          var cur = findCategoryEntity(doc, targetKey);
          if (op.kind === 'reorderPoles' || op.kind === 'reorderSecteurs') {
            var order = op.kind === 'reorderPoles'
              ? (doc.categories || []).map(function (c) { return String(c.key); })
              : (cur && cur.entity.secteurs ? cur.entity.secteurs.map(function (s) { return String(s.key); }) : []);
            if (op.before && op.before.order && order.join(',') !== op.before.order.join(',')) {
              ask = t('L\'ordre a été modifié pendant que vous étiez hors ligne. Souhaitez-vous appliquer vos modifications hors ligne ?');
            }
          } else if (!cur) {
            notes.push(t('Le {type} « {label} » a été retiré ailleurs : votre modification hors ligne est ignorée.',
              { type: typeLabel(op.before && op.before.type), label: (op.before && op.before.label) || targetKey }));
            return 'skip';
          } else if (op.before && cur.entity.label !== op.before.label) {
            ask = t('Le {type} « {label} » a été modifié pendant que vous étiez hors ligne. Souhaitez-vous appliquer vos modifications hors ligne ?',
              { type: typeLabel(cur.type), label: cur.entity.label });
          }
        } else if (op.kind === 'reorderPoles' && op.before && op.before.order) {
          var ord = (doc.categories || []).map(function (c) { return String(c.key); });
          if (ord.join(',') !== op.before.order.map(resolveTmp).join(',')) {
            ask = t('L\'ordre a été modifié pendant que vous étiez hors ligne. Souhaitez-vous appliquer vos modifications hors ligne ?');
          }
        }
        return (ask ? TMT.ui.confirm(ask, { ok: t('Appliquer') }) : Promise.resolve(true)).then(function (go) {
        if (!go) return 'skip';
        if (op.tmpKey) {
          // Ajout déjà envoyé lors d'un essai interrompu (réponse perdue) : on adopte l'entrée créée au lieu d'en créer une seconde.
          var list0 = op.kind === 'addPole' ? (doc.categories || [])
            : (((findCategoryEntity(doc, w.poleKey) || {}).entity || {}).secteurs || []);
          var label0 = body && body.label ? String(body.label).trim() : '';
          if (op.knownKeys) {
            var known0 = {};
            op.knownKeys.forEach(function (k) { known0[k] = true; });
            var twin = list0.filter(function (x) { return !known0[String(x.key)] && String(x.label).trim() === label0; })[0];
            if (twin) { tmpMap[op.tmpKey] = String(twin.key); return 'sent'; }
          } else {
            op.knownKeys = list0.map(function (x) { return String(x.key); });
            saveOfflineWrites(loadOfflineWrites().map(function (o) { return o.id === op.id ? op : o; }));
          }
        }
        return apiNetwork(op.method, url, body).then(function (res) {
          if (op.tmpKey) {
            // Nouvelle clé attribuée par le serveur : la seule entrée de même
            // libellé absente de l'état précédent.
            var before = op.kind === 'addPole' ? (doc.categories || [])
              : (((findCategoryEntity(doc, w.poleKey) || {}).entity || {}).secteurs || []);
            var known = {};
            before.forEach(function (x) { known[String(x.key)] = true; });
            var after = (res && (res.categories || res.secteurs)) || [];
            var label = body && body.label ? String(body.label).trim() : '';
            var created = after.filter(function (x) { return !known[String(x.key)] && String(x.label).trim() === label; })[0] ||
              after.filter(function (x) { return !known[String(x.key)]; })[0];
            if (created) tmpMap[op.tmpKey] = String(created.key);
          }
          delete fresh[op.activityId];
          return 'sent';
        });
        });
      }).then(function (result) {
        touched[op.activityId] = true;
        remove();
        return step(i + 1);
      }, function (err) {
        if (err && (err.offline || isTransientApiError(err))) return false;
        notes.push(t('Modification hors ligne non appliquée : {error}', { error: err.message }));
        touched[op.activityId] = true;
        remove();
        return step(i + 1);
      });
    }
    offlineWritesFlushing = step(0).then(function (ok) {
      offlineWritesFlushing = null;
      if (ok && !notes.length) notes.push(t('Modifications hors ligne synchronisées.'));
      setOfflineBannerNote(notes.join(' '));
      Object.keys(touched).forEach(function (activityId) {
        if (String(activityId) === String(currentCommunityActivityId)) activityGoalsCategoriesRefresh(activityId);
        else if (String(activityId) === String(TMT.currentGoalsActivityId)) reloadGoalsAll();
      });
      return ok;
    }, function () { offlineWritesFlushing = null; return false; });
    return offlineWritesFlushing;
  }

  var offlineWritesListening = false;
  function registerOfflineWritesListener() {
    if (offlineWritesListening) return;
    offlineWritesListening = true;
    window.addEventListener('online', function () { if (profile) flushOfflineWrites(); });
  }

  // Préchargement léger (au démarrage en ligne) : ce qu'il faut pour
  // consulter l'essentiel sans réseau. Lectures seulement, erreurs ignorées ;
  // chaque réponse est gardée par api() elle-même. `markRead=0` : précharger
  // la discussion ne doit jamais marquer ses messages comme lus.
  // Allégé (3 oct. 2026) : au plus une fois par session ET seulement si le
  // dernier préchargement a plus de 12 min, lancé en période d'inactivité,
  // 3 requêtes simultanées au plus, pas de messages pour les activités non
  // partagées (le serveur répondait 400 à chacune).
  var PRELOAD_MIN_AGE_MS = 12 * 60 * 1000;
  var preloadDoneThisSession = false;
  function preloadOfflineData() {
    if (!profile || navigator.onLine === false || preloadDoneThisSession) return;
    var lastKey = 'tmtPreloadAt:' + profile.id;
    try {
      var last = Number(localStorage.getItem(lastKey)) || 0;
      if (Date.now() - last < PRELOAD_MIN_AGE_MS) { preloadDoneThisSession = true; return; }
    } catch (e) { /* stockage indisponible : on précharge */ }
    preloadDoneThisSession = true;
    try { localStorage.setItem(lastKey, String(Date.now())); } catch (e2) { /* ignoré */ }
    var id = profile.id;
    var today = toDateValue(new Date());
    var urls = [
      '/api/stats/today?userId=' + id,
      '/api/stats?userId=' + id + '&granularity=day',
      '/api/stats/timesheet?userId=' + id + '&period=week&weekOffset=0',
      '/api/stats/timesheet?userId=' + id + '&period=month&monthOffset=0',
      '/api/activities?all=1&userId=' + id,
      '/api/category-stats/activities?userId=' + id + '&from=2000-01-01&to=' + today,
    ];
    if (modOn('community')) urls.push('/api/community?userId=' + id);
    (activitiesCache || []).forEach(function (a) {
      urls.push('/api/activities/' + a.id + '/goals/categories');
      urls.push('/api/activities/' + a.id + '/goals/all');
      urls.push('/api/category-stats?userId=' + id + '&activityId=' + encodeURIComponent(a.id) + '&period=week');
      if (a.membersCount > 1) urls.push('/api/community/activity-messages?userId=' + id + '&activityId=' + a.id + '&markRead=0');
    });
    var i = 0;
    function next() {
      if (i >= urls.length || !profile) return;
      var url = urls[i++];
      api('GET', url).then(function (data) {
        // Arbres périodiques de l'onglet Objectifs : un par pôle.
        var m = url.match(/^\/api\/activities\/(\d+)\/goals\/categories$/);
        if (m && data && data.categories) {
          data.categories.forEach(function (c) {
            urls.push('/api/activities/' + m[1] + '/goals/all-for-pole?poleKey=' + encodeURIComponent(c.key));
          });
        }
      }).catch(function () { /* ignoré */ }).then(next);
    }
    // 3 files en parallèle au plus, démarrées en période d'inactivité.
    function start() { next(); next(); next(); }
    if (window.requestIdleCallback) window.requestIdleCallback(start, { timeout: 10000 });
    else setTimeout(start, 3000);
  }

  // 20 oct. 2026 (Basic, réseau lent) : délai maximal d'une requête, sinon un lien qui ne répond jamais laisse l'écran figé.
  // Une requête abandonnée par délai est traitée exactement comme une coupure réseau (err.offline, même message) :
  // les mécanismes de rejeu existants s'appliquent (file hors ligne, chrono hors ligne, détection des doublons).
  // Appels lents par nature (IA, Drive, fichiers) : délai long, sinon une réponse en cours de calcul serait coupée puis redemandée.
  var API_TIMEOUT_MS = 20000, API_SLOW_TIMEOUT_MS = 120000;
  var API_SLOW_RE = /\/(auto-task|rewrite|weekly-proposals|document-tasks|change-proposals|drive|goals\/capture|import|attachments|activity-messages|feedback|offer|strategy|recalc|overload|unfinished|realism)(\/|\?|$)/;
  function apiTimeoutFor(url, body) {
    if (API_SLOW_RE.test(String(url).split('?')[0])) return API_SLOW_TIMEOUT_MS;
    return body !== undefined && JSON.stringify(body).length > 200000 ? API_SLOW_TIMEOUT_MS : API_TIMEOUT_MS;
  }
  // fetch avec délai maximal ; le signal éventuel de l'appelant (anti-rebond IA) reste honoré.
  function fetchWithTimeout(url, opts, ms) {
    if (typeof AbortController !== 'function' || !(ms > 0)) return fetch(url, opts);
    var ctrl = new AbortController();
    var timedOut = false;
    var timer = setTimeout(function () { timedOut = true; ctrl.abort(); }, ms);
    var outer = opts.signal;
    if (outer) {
      if (outer.aborted) ctrl.abort();
      else outer.addEventListener('abort', function () { ctrl.abort(); });
    }
    var o = Object.assign({}, opts, { signal: ctrl.signal });
    return fetch(url, o).then(function (r) { clearTimeout(timer); return r; }, function (e) {
      clearTimeout(timer);
      if (timedOut && e) e.timedOut = true;
      throw e;
    });
  }

  // 11 déc. 2026 : serveur en redéploiement (502/503/504, y compris la réponse JSON de la passerelle) ou coupure : jamais « Erreur serveur ».
  // Un seul réessai après ~3 s, seulement pour une lecture (GET) ou pour la vérification du code / la connexion ; jamais pour l'envoi d'un code courriel (/email-code) ni une autre écriture.
  var MSG_UNAVAILABLE = 'Connexion momentanément indisponible. Réessayez dans un instant.';
  function apiRetryable(method, url) { return method === 'GET' || /\/(email-verify|login-email)(\?|$)/.test(String(url)); }
  function apiNetwork(method, url, body, extra) {
    return apiNetworkOnce(method, url, body, extra).catch(function (err) {
      var gateway = err && (err.status === 502 || err.status === 503 || err.status === 504) && !err.offline;
      var cut = err && err.offline && !err.timedOut && navigator.onLine !== false && method !== 'GET'; // coupure réseau : réessai pour la connexion seulement (un GET hors ligne se replie sur la copie locale sans attendre)
      if (!(gateway || cut) || !apiRetryable(method, url) || (extra && extra.noRetry)) throw err;
      return new Promise(function (ok) { setTimeout(ok, 3000); }).then(function () { return apiNetworkOnce(method, url, body, extra); });
    });
  }
  function apiNetworkOnce(method, url, body, extra) {
    var opts = { method: method, headers: {} };
    if (extra && extra.signal) opts.signal = extra.signal;
    // `extra.tz` : fuseau noté à la saisie (chrono hors ligne rejoué plus tard) ; sinon celui du téléphone maintenant.
    var sendTz = (extra && extra.tz) || clientTimezone;
    if (sendTz) opts.headers['X-Client-Tz'] = sendTz;
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    // 22 septembre 2026 (capture hors ligne) : une coupure réseau est
    // désormais marquée `err.offline = true` — échec brut de fetch (pas de
    // service worker) ou réponse 503 `{ offline: true }` fabriquée par
    // public/sw.js. Message d'erreur inchangé pour tous les autres appelants.
    return fetchWithTimeout(url, opts, (extra && extra.timeoutMs !== undefined) ? extra.timeoutMs : apiTimeoutFor(url, body)).then(function (r) {
      // 16 oct. 2026 : une réponse non JSON (redémarrage, route absente) faisait afficher le message
      // BRUT du navigateur (anglais : « The string did not match the expected pattern »). Message maison.
      // 502/503/504 sans JSON = serveur en redémarrage ou injoignable : même message qu'une coupure réseau.
      return r.json().catch(function () { var badErr = new Error(t(r.status === 502 || r.status === 503 || r.status === 504 ? MSG_UNAVAILABLE : 'Erreur serveur')); badErr.status = r.status; throw badErr; }).then(function (data) {
        if (!r.ok) {
          if (data.needsLogin) handleSessionLost();
          if (data.mustChangePassword) showForcePassword();
          if (data.mustAddEmail) showForceEmail();
          // Code technique (« offer1_required ») renvoyé par une route réservée : jamais montré tel quel.
          var gatewayDown = (r.status === 502 || r.status === 503 || r.status === 504) && !data.offline && !data.error; // la passerelle répond en JSON sans champ `error` pendant un redéploiement
          var apiErr = new Error(t(gatewayDown ? MSG_UNAVAILABLE : !data.error ? 'Erreur serveur' : /^[a-z0-9_]+$/.test(data.error) ? 'Accès refusé.' : data.error));
          apiErr.status = r.status;
          if (data.code) apiErr.code = data.code;
          if (data.needsCode) apiErr.needsCode = true;
          if (data.needsReauth) apiErr.needsReauth = true;
          if (data.offline) apiErr.offline = true;
          throw apiErr;
        }
        return data;
      });
    }, function (netErr) {
      netErr.offline = true;
      // Message brut du navigateur (« Load failed », « Failed to fetch ») = anglais : remplacé par le texte de l'app.
      try { netErr.message = t('Connexion impossible. Réessayez.'); } catch (e2) {}
      throw netErr;
    });
  }

  // Erreur passagère (serveur en redémarrage, 5xx, 401/408/425/429, réponse non JSON sans statut) : la file hors ligne garde l'élément et réessaie plus tard au lieu de le perdre.
  function isTransientApiError(err) {
    if (!err) return false;
    var st = err.status;
    return st === undefined ? false : (st >= 500 || st === 401 || st === 408 || st === 425 || st === 429);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ===================== PIÈCES JOINTES (partagées) =====================
  // Demande d'Emilien (29 août 2026) : pouvoir attacher une photo (prise
  // directement à l'appareil photo) ou un document à un enregistrement déjà
  // validé, depuis le panneau "Historique" (voir buildChronoHistoryEntry
  // plus bas). Réutilisées depuis le 31 août 2026 par la sous-partie
  // "Communauté" de la zone Discussion du Profil (voir plus bas), sur le
  // même principe : une pièce jointe s'ajoute à un message déjà envoyé.
  // Les fonctions ci-dessous sont génériques, partagées entre ces contextes.
  var MAX_NOTE_ATTACHMENTS = 4; // doit rester identique à MAX_ATTACHMENTS_PER_NOTE côté serveur (server/lib/attachments.js)
  var MAX_ATTACHMENT_SOURCE_BYTES = 8 * 1024 * 1024; // garde-fou avant traitement (même principe que MAX_AVATAR_SOURCE_BYTES) ; le serveur revalide de toute façon la taille décodée (5 Mo)

  function humanFileSize(bytes) {
    if (bytes < 1024) return bytes + ' o';
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' Ko';
    return (bytes / (1024 * 1024)).toFixed(1) + ' Mo';
  }

  // ----- Visionneuse d'image plein écran (3 septembre 2026) -----
  // Remplace `window.open(dataUrl, '_blank')`, qui ne pouvait PAS fonctionner :
  // Chrome et Safari bloquent depuis 2017 toute navigation de premier niveau
  // vers une URL `data:`, et les pièces jointes de Noèsis sont justement
  // stockées en data URL (voir note_attachments/profile_post_attachments dans
  // server/db.js). Dans l'app installée sur l'écran d'accueil, il n'y avait de
  // toute façon aucun onglet où ouvrir quoi que ce soit — d'où l'impression que
  // « les images ne s'ouvrent pas ».
  //
  // Une seule visionneuse pour toute l'app, posée au niveau du <body> (voir
  // #imageViewerModal dans index.html) : elle sert les pièces jointes du
  // Profil, de Communauté, du fil d'une activité et d'un sous-projet, quel que
  // soit l'auteur de l'image.
  function openImageViewer(dataUrl, fileName) {
    if (!dataUrl) return;
    $('imageViewerImg').src = dataUrl;
    $('imageViewerImg').alt = fileName || '';
    $('imageViewerName').textContent = fileName || '';
    $('imageViewerModal').classList.remove('hidden');
  }

  function closeImageViewer() {
    $('imageViewerModal').classList.add('hidden');
    // L'image est libérée à la fermeture : une data URL de plusieurs mégaoctets
    // n'a aucune raison de rester en mémoire une fois la visionneuse fermée.
    $('imageViewerImg').removeAttribute('src');
    $('imageViewerName').textContent = '';
  }

  $('imageViewerClose').addEventListener('click', closeImageViewer);
  // Clic n'importe où sur le fond noir (pas sur l'image elle-même) : ferme,
  // comme n'importe quelle visionneuse.
  $('imageViewerModal').addEventListener('click', function (e) {
    if (e.target === this) closeImageViewer();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('imageViewerModal').classList.contains('hidden')) closeImageViewer();
  });

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () { resolve(reader.result); };
      reader.readAsDataURL(file);
    });
  }

  // Redimensionne une photo de pièce jointe SANS la recadrer en carré
  // (contrairement à resizeImageFile, réservée à l'avatar) : on garde le
  // cadrage d'origine et on limite seulement la plus grande dimension, pour
  // rester lisible (photo d'un lieu, d'un document papier, etc.) sans le
  // poids d'un fichier natif d'appareil photo (plusieurs Mo).
  function resizeAttachmentPhoto(file, maxDim, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // Une ligne de pièce jointe : miniature pour une image, icône générique
  // sinon, nom + poids, un lien "Ouvrir" pour les documents (l'image est déjà
  // cliquable via sa miniature) et un bouton de suppression. `onRemoved` est
  // rappelé avec l'id de la pièce jointe une fois la suppression confirmée
  // côté serveur. `deleteApiPath` (31 août 2026) : préfixe de la route DELETE
  // à appeler avant `att.id` — par défaut '/api/attachments/' (note_attachments,
  // Chrono/Mes notes) ; passer '/api/profile/post-attachments/' pour un
  // message déjà envoyé de la zone Discussion (profile_post_attachments,
  // table différente, donc route différente — bug corrigé ici : ce paramètre
  // manquait, la suppression y échouait avec "Pièce jointe introuvable").
  // Passer explicitement `null` pour une pièce jointe encore locale, pas
  // encore envoyée au serveur (composeur de la zone Discussion) : la
  // suppression retire alors juste la ligne, sans aucun appel réseau.
  function buildAttachmentRow(att, onRemoved, deleteApiPath) {
    var row = document.createElement('div');
    row.className = 'attachmentRow';
    var isImage = att.mimeType && att.mimeType.indexOf('image/') === 0;

    if (isImage && att.dataUrl) {
      var thumb = document.createElement('img');
      thumb.className = 'attachmentThumb';
      thumb.src = att.dataUrl;
      thumb.alt = att.fileName;
      thumb.title = t('Voir en grand');
      thumb.style.cursor = 'zoom-in';
      thumb.addEventListener('click', function () { openImageViewer(att.dataUrl, att.fileName); });
      row.appendChild(thumb);
    } else {
      var icon = document.createElement('span');
      icon.className = 'attachmentIcon';
      icon.textContent = '📄';
      row.appendChild(icon);
    }

    var info = document.createElement('div');
    info.className = 'attachmentInfo';
    var nameEl = document.createElement('span');
    nameEl.className = 'attachmentName';
    nameEl.textContent = att.fileName;
    nameEl.title = att.fileName;
    var sizeEl = document.createElement('span');
    sizeEl.className = 'meta';
    sizeEl.textContent = humanFileSize(att.sizeBytes);
    info.appendChild(nameEl);
    info.appendChild(sizeEl);
    row.appendChild(info);

    if (!isImage && att.dataUrl) {
      var openLink = document.createElement('a');
      openLink.className = 'iconBtn attachmentOpen';
      openLink.textContent = t('Ouvrir');
      openLink.href = att.dataUrl;
      openLink.target = '_blank';
      openLink.rel = 'noopener';
      openLink.download = att.fileName;
      row.appendChild(openLink);
    }

    var removeBtn = TMT.ui.removeBtn(null, t('Supprimer cette pièce jointe'));
    removeBtn.addEventListener('click', function () {
      TMT.ui.confirm(t('Supprimer cette pièce jointe ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
      if (deleteApiPath === null) { onRemoved(att.id); return; }
      api('DELETE', (deleteApiPath || '/api/attachments/') + att.id + '?userId=' + profile.id)
        .then(function () { onRemoved(att.id); })
        .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
    });
    });
    row.appendChild(removeBtn);

    return row;
  }

  function renderAttachmentList(container, attachments, onRemoved, deleteApiPath) {
    container.innerHTML = '';
    (attachments || []).forEach(function (att) { container.appendChild(buildAttachmentRow(att, onRemoved, deleteApiPath)); });
  }

  // Version en lecture seule de buildAttachmentRow (pas de bouton de
  // suppression) : pour une pièce jointe qui n'appartient pas à la personne
  // qui la regarde — un message "Communauté" d'un profil suivi, dans le flux
  // "Suivi" de Communauté (buildFollowingPostCard, plus bas). Un bouton de
  // suppression y serait de toute façon refusé par le serveur (403, "Ce
  // n'est pas ta pièce jointe" — voir DELETE /profile/post-attachments/:id),
  // donc mieux vaut ne pas le proposer du tout.
  function buildAttachmentRowReadOnly(att) {
    var row = document.createElement('div');
    row.className = 'attachmentRow';
    var isImage = att.mimeType && att.mimeType.indexOf('image/') === 0;

    if (isImage && att.dataUrl) {
      var thumb = document.createElement('img');
      thumb.className = 'attachmentThumb';
      thumb.src = att.dataUrl;
      thumb.alt = att.fileName;
      thumb.title = t('Voir en grand');
      thumb.style.cursor = 'zoom-in';
      thumb.addEventListener('click', function () { openImageViewer(att.dataUrl, att.fileName); });
      row.appendChild(thumb);
    } else {
      var icon = document.createElement('span');
      icon.className = 'attachmentIcon';
      icon.textContent = '📄';
      row.appendChild(icon);
    }

    var info = document.createElement('div');
    info.className = 'attachmentInfo';
    var nameEl = document.createElement('span');
    nameEl.className = 'attachmentName';
    nameEl.textContent = att.fileName;
    nameEl.title = att.fileName;
    var sizeEl = document.createElement('span');
    sizeEl.className = 'meta';
    sizeEl.textContent = humanFileSize(att.sizeBytes);
    info.appendChild(nameEl);
    info.appendChild(sizeEl);
    row.appendChild(info);

    if (!isImage && att.dataUrl) {
      var openLink = document.createElement('a');
      openLink.className = 'iconBtn attachmentOpen';
      openLink.textContent = t('Ouvrir');
      openLink.href = att.dataUrl;
      openLink.target = '_blank';
      openLink.rel = 'noopener';
      openLink.download = att.fileName;
      row.appendChild(openLink);
    }

    return row;
  }

  // Point d'entrée unique pour une pièce jointe choisie via le sélecteur de
  // fichier natif du téléphone (30 août 2026, demande d'Emilien : accès
  // direct aux options du système — photothèque / appareil photo / fichiers —
  // sans passer par un menu Photo/Document intermédiaire, qui existait dans
  // un premier passage). Le type MIME du fichier choisi détermine le
  // traitement : redimensionnement pour une image (même logique
  // qu'auparavant pour "Photo"), lecture brute sinon (même logique
  // qu'auparavant pour "Document"). Partagé entre chaque carte d'historique
  // (buildChronoHistoryEntry) et chaque message "Communauté" de la zone
  // Discussion (buildPostCard, dans mountProfilePostsComposer, plus bas).
  function handleAttachmentFilePick(file, msgEl, uploadFn) {
    if (!file) return;
    var isImage = /^image\//.test(file.type);
    if (file.size > MAX_ATTACHMENT_SOURCE_BYTES) {
      msgEl.textContent = isImage
        ? t('Photo trop lourde (8 Mo max) — choisis-en une autre.')
        : t('Fichier trop lourd (8 Mo max) — choisis-en un autre.');
      return;
    }
    if (isImage) {
      msgEl.textContent = t('Traitement de la photo...');
      resizeAttachmentPhoto(file, 1600, 0.82).then(function (dataUrl) {
        uploadFn(file.name, 'image/jpeg', dataUrl);
      }).catch(function () { msgEl.textContent = t('Impossible de traiter cette photo.'); });
    } else {
      readFileAsDataUrl(file).then(function (dataUrl) {
        uploadFn(file.name, file.type || 'application/octet-stream', dataUrl);
      }).catch(function () { msgEl.textContent = t('Impossible de lire ce fichier.'); });
    }
  }

  // Couleur de texte fixe pour un thème donné (blanc en sombre, foncé en
  // clair) — valable pour n'importe quelle couleur des deux palettes,
  // puisqu'elles sont justement construites pour ça (voir PALETTES).
  function textColorForTheme(theme) {
    return '#ffffff'; // sombre uniquement
  }

  // Applique le thème clair/sombre à toute l'app (attribut sur <html>, lu
  // par styles.css) et mémorise le thème actif pour le reste du script.
  function applyTheme(theme) {
    currentTheme = 'dark'; // thème clair supprimé (30 sept. 2026) : toujours sombre, quelle que soit la valeur stockée
    document.documentElement.setAttribute('data-theme', currentTheme);
  }

  // ----- Langue (voir public/i18n.js) -----
  // Même principe que le thème : un réglage par profil, appliqué à toute
  // l'app. La traduction des textes STATIQUES de index.html se fait en une
  // fois ici (parcours du DOM au démarrage) ; les textes construits par ce
  // script passent par t() au moment où ils sont créés.
  function applyLang(lang) {
    currentLang = NoesisI18n.setLang(lang);
    NoesisI18n.translateStaticDom(document.body);
    NoesisI18n.watchDefaultNames(document.body);
    return currentLang;
  }

  // Locale à utiliser pour les dates affichées (noms de jours/mois produits
  // par le navigateur lui-même, pas par notre dictionnaire).
  function dateLocale() {
    return currentLang === 'en' ? 'en-GB' : 'fr-FR';
  }

  function renderLangSwitch() {
    document.querySelectorAll('#langSwitch .themeBtn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.langChoice === currentLang);
    });
  }

  // Construit une rangée de pastilles de couleur dans containerEl, pour la
  // palette du thème actif. `selected` est la couleur pré-sélectionnée (si
  // elle ne fait pas partie de la palette courante, on retombe sur la
  // première couleur et on prévient l'appelant via onSelect). Retourne la
  // couleur effectivement sélectionnée au départ.
  function renderColorSwatches(containerEl, selected, onSelect, compact) {
    var palette = PALETTES[currentTheme];
    containerEl.className = 'colorSwatches' + (compact ? ' compact' : '');
    containerEl.innerHTML = '';
    var legacy = (NOESIS_THEME_PALETTES.LEGACY_DARK_PALETTE || []).concat(NOESIS_THEME_PALETTES.LEGACY_LUXE_PALETTE || [], NOESIS_THEME_PALETTES.LEGACY_V1_PALETTE || []);
    // Ancienne couleur par défaut d'une activité existante : conservée telle quelle (aucune pastille cochée).
    var isLegacy = !!(selected && legacy.indexOf(selected) !== -1 && palette.indexOf(selected) === -1);
    var current = (selected && (palette.indexOf(selected) !== -1 || isLegacy)) ? selected : palette[0];
    palette.forEach(function (c) {
      var sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'swatch' + (c === current ? ' selected' : '');
      sw.style.backgroundColor = c;
      sw.title = c;
      sw.addEventListener('click', function () {
        containerEl.querySelectorAll('.swatch').forEach(function (el) { el.classList.remove('selected'); });
        sw.classList.add('selected');
        onSelect(c);
      });
      containerEl.appendChild(sw);
    });
    if (current !== selected) onSelect(current);
    return current;
  }
  window.TMT = window.TMT || {}; window.TMT.renderColorSwatches = renderColorSwatches; // réutilisé par la création d'objectif (nouvelle activité)

  // ===================== ONBOARDING =====================
  // Efface l'écran de chargement animé de public/index.html (#bootSplash).
  // La fonction elle-même vit dans index.html, hors de app.js, pour qu'un
  // app.js qui ne se chargerait pas ne laisse pas l'écran affiché
  // indéfiniment (voir le filet de sécurité à cet endroit). Ici on ne fait
  // que dire QUAND : dès que l'un des deux écrans de l'app est prêt à être
  // montré. Idempotent, donc sans risque à appeler plusieurs fois.
  // mode 'welcome' (premier lancement, aucun profil) : l'écran devient l'accueil (N, phrase, 2 boutons) et ne
  // s'efface que par un appui (voir window.bsWelcomeAction juste dessous).
  function dismissBootSplash(mode) {
    if (typeof window.hideBootSplash === 'function') window.hideBootSplash(mode === 'welcome' ? 'welcome' : undefined);
  }
  // « Commencer » ouvre la feuille de l'accueil (index.html) : plus d'écran de création derrière.

  // Connexion Apple/Google réussie (script de l'accueil, index.html) : même enregistrement du profil qu'après /api/login-email.
  // Courriel + code réussi dans la feuille de l'accueil (index.html, #bsSheet) : même suite que l'ancien écran (mot de passe facultatif, profil, détails, IA, activités).
  // Mot de passe à créer : compte neuf, ou parcours d'arrivée à l'étape « profil » sans mot de passe (reprise). Strictement `false` : Apple/Google et anciens profils locaux n'en ont pas.
  function onbNeedsPwd(p) { return !!p && p.hasPassword === false && (p.isNew === true || p.onboardingStep === 'profil' || p.needsPassword === true); } // needsPassword : compte Apple/Google existant sans mot de passe (11 déc. 2026)
  // Algorithme de connexion (11 déc. 2026) : le code courriel, Apple et Google ne donnent qu'une PREUVE d'identification (jeton court, un seul usage) ; aucune session n'existe avant le mot de passe.
  // authPending : la preuve en attente du choix du premier mot de passe (compte neuf ou sans mot de passe) ; la session naît de set-pin.
  var authPending = null;
  // Activation silencieuse de Face ID AU CLIC SUR « Terminé » (dernière page de l'arrivée) : iOS exige un geste de l'utilisateur. Échec, annulation ou délai de 20 s = aucun bruit, activable dans Réglages > Sécurité.
  // Le choix (écran Face ID de la feuille) vit dans window.bsFaceWanted et son double sessionStorage, qui survit au rechargement/à la reprise.
  function faceWanted() { var v = window.bsFaceWanted === true; try { v = v || sessionStorage.getItem('noesis_face_wanted') === '1'; } catch (e) { /* rien */ } return v; }
  function faceWantedClear() { window.bsFaceWanted = false; try { sessionStorage.removeItem('noesis_face_wanted'); } catch (e) { /* rien */ } }
  function faceIdAfterArrival() {
    var run = (TMT.lock && TMT.lock.faceIdAccept) ? TMT.lock.faceIdAccept(true) : Promise.resolve(false);
    Promise.race([run, new Promise(function (res) { setTimeout(res, 20000); })]).catch(function () {});
  }
  // Enregistrement depuis la vue de la feuille (index.html : bsPwdSave) ; la promesse refusée porte le message affiché sous le champ.
  window.bsPwdSave = function (pw, termsAccepted) {
    var problem = passwordProblem(pw);
    if (problem) return Promise.reject({ message: problem });
    var ap = authPending;
    var body = { pin: pw, termsAccepted: termsAccepted === true };
    if (ap) body.proof = ap.proof;
    return api('POST', '/api/profile/' + (ap ? ap.id : profile.id) + '/set-pin', body).then(function (r) {
      if (ap) { authPending = null; var np = Object.assign({}, r); delete np.ok; if (ap.isNew) np.isNew = true; saveProfile(np); } // la session vient d'être posée par le serveur
      if (r && 'onboardingStep' in r) profile.onboardingStep = r.onboardingStep; // étape décidée par le serveur (arrivée jamais faite = Profil), pas celle gardée en local
      profile.hasPassword = true; profile.needsPassword = false; if (termsAccepted === true) profile.termsExplicit = true; // consentement explicite enregistré ici, seul endroit où la case existe
      saveProfile(profile);
      // « Activer Face ID ? » n'est plus proposé ici : une seule proposition, à l'étape Détails de la création (onbResume).
      setTimeout(function () { if (profile.onboardingStep) onbResume(profile.onboardingStep); else proceedAfterProfile(); }, 0);
    });
  };
  // Choix du premier mot de passe : compte neuf (« Créez ») ou compte reconnu sans mot de passe (« Bienvenue {nom}. / Choisissez un mot de passe »). p : réponse de /email-verify ou /auth/apple|google (state create | choose, proof).
  window.bsEmailDone = function (p) {
    authPending = { proof: p.proof, id: p.id, isNew: p.isNew === true };
    var known = p.isNew !== true && !p.onboardingStep;
    if (window.bsPwdOpen && window.bsPwdOpen(p.termsExplicit === true, known ? p.name : undefined, undefined, p.name)) return;
    authPending = null; clearProfile(); location.reload(); // feuille déjà effacée : retour à « Commencer », aucune session n'a été posée
  };
  // Arrivée inachevée reprise par code courriel (state 'resume') : session posée par le serveur, reprise à l'étape sauvegardée, sans mot de passe.
  window.bsResumeDone = function (p) {
    authPending = null;
    var np = Object.assign({}, p); delete np.state;
    saveProfile(np);
    setTimeout(function () { if (np.onboardingStep) onbResume(np.onboardingStep); else proceedAfterProfile(); }, 0);
  };
  window.bsOAuthDone = window.bsEmailDone; // Apple/Google : mêmes vues que le courriel
  // Connexion réussie par mot de passe (ou code oublié + nouveau mot de passe) : la session existe, p est le profil.
  window.bsLoginDone = function (p, pin) {
    authPending = null;
    if (TMT.lock && TMT.lock.release) TMT.lock.release(); // sortie d'un verrou par « Mot de passe oublié »
    saveProfile(p);
    if (p.mustChangePassword) showForcePassword(pin, function () { onbAfterAuth(p); }); else onbAfterAuth(p);
  };
  // Face ID à l'arrivée sur « Bienvenue {nom}. » (navigateur / PWA : clé d'accès existante sur cet appareil). Une seule tentative par affichage, lancée par la feuille ; onFail : annulé, échoué ou indisponible -> le champ mot de passe prend le focus.
  window.bsFaceIdAvailable = function () { return passkeyOnDevice(); };
  window.bsFaceId = function (closeSheet, say, onFail) {
    if (!passkeyOnDevice()) { if (onFail) onFail(); return; }
    api('POST', '/api/passkey/login/options', {})
      .then(function (r) { return TMT.passkey.get(r.options); })
      .then(function (assertion) { return api('POST', '/api/passkey/login/verify', { response: assertion }); })
      .then(function (r) { return api('GET', '/api/profile/' + r.id); })
      .then(function (p) { try { localStorage.setItem('noesis_passkey_device', '1'); } catch (e) {} closeSheet(); saveProfile(p); onbAfterAuth(p); })
      .catch(function (err) {
        if (onFail) onFail();
        if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return; // annulé : aucun message
        if (say) say((err && err.message) || t('Face ID n’a pas pu vous connecter.'));
      });
  };

  // ⚠️ 11 septembre 2026 (demande d'Emilien) : tant que Noèsis tourne dans
  // un onglet de navigateur "classique" (pas encore ajoutée à l'écran
  // d'accueil), l'écran d'onboarding ne doit montrer QUE les étapes pour
  // créer le raccourci — jamais la création de profil ni la recherche
  // d'un profil existant. `display-mode: standalone` couvre Chrome/Edge/
  // Android (desktop et mobile) une fois l'app installée/ajoutée à
  // l'écran d'accueil ; `navigator.standalone` est le seul signal
  // équivalent sur Safari iOS (qui n'implémente pas display-mode pour les
  // PWA ajoutées à l'écran d'accueil). Il n'existe aucun événement fiable
  // "le raccourci vient d'être créé" — cette détection se refait à CHAQUE
  // chargement de page, ce qui est exactement le comportement voulu : le
  // message d'installation reste tant que l'app n'a pas été relancée
  // depuis son icône, et disparaît définitivement dès que c'est le cas.
  function isStandaloneMode() {
    try { if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) return true; } catch (e) { /* hors coque native */ } // application des boutiques (Android/iOS) : déjà installée
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }

  function showOnboarding(welcome) {
    $('onboarding').classList.remove('hidden');
    $('app').classList.add('hidden');
    // Premier lancement (aucun profil connu) : c'est l'affichage de
    // l'onboarding, et non showApp(), qui marque la fin du "chargement" —
    // il n'y a rien d'autre à attendre à ce stade.
    dismissBootSplash(welcome ? 'welcome' : undefined);
  }

  // Mesure la hauteur réelle de .topbar (marge de sécurité iOS/Android
  // comprise) et l'expose en variable CSS --topbar-h, consommée par #app
  // (padding-top) — ajouté le 2 septembre 2026 quand .topbar est passée de
  // `position: sticky` à `position: fixed` (demande d'Emilien : « je
  // souhaite que la barre du haut reste bloquée et qu'elle ne soit pas
  // flottante quand je tire vers le bas »). .topbar étant sortie du flux de
  // #app, il faut lui rendre sa place ailleurs, exactement comme
  // padding-bottom le fait déjà pour .tabbar (fixed elle aussi). Appelée à
  // l'ouverture de l'app (offsetHeight vaut 0 tant que #app est masqué) et à
  // chaque redimensionnement/rotation, la hauteur pouvant changer avec
  // l'orientation (env(safe-area-inset-top) diffère portrait/paysage).
  function syncTopbarHeightVar() {
    var topbarEl = document.querySelector('.topbar');
    if (!topbarEl) return;
    document.documentElement.style.setProperty('--topbar-h', topbarEl.offsetHeight + 'px');
  }
  window.addEventListener('resize', syncTopbarHeightVar);
  window.addEventListener('orientationchange', syncTopbarHeightVar);
  // 18 déc. 2026 : la rangée réservée sous l'heure (--top-row) change avec le volet affiché, sans redimensionnement de la fenêtre : la barre est observée.
  if (window.ResizeObserver) { var topbarRO = document.querySelector('.topbar'); if (topbarRO) new ResizeObserver(syncTopbarHeightVar).observe(topbarRO); }

  // « Quelle activité ? » (Chrono) : élément .chronoTitle de la barre du haut, placé par le CSS seul (barre-volets.css), sans mesure JavaScript.

  // ⚠️ 10 septembre 2026, demande d'Emilien : « je souhaite que les fenêtres
  // des abonnés abonnements et bloqué s'arrête toujours légèrement au dessus
  // (laisser un espace) de la barre des volets ». Même principe que
  // --topbar-h juste au-dessus : la hauteur réelle de `.tabbar` est mesurée et
  // publiée en variable CSS, pour que le panneau puisse s'arrêter au-dessus
  // d'elle sans qu'aucune valeur ne soit écrite en dur.
  //
  // Elle n'est PAS constante : `.tabbar` réserve `env(safe-area-inset-bottom)`
  // en padding, qui diffère d'un appareil à l'autre et entre portrait et
  // paysage — une valeur figée serait fausse sur la moitié des téléphones.
  function syncTabbarHeightVar() {
    var tabbarEl = document.querySelector('.tabbar');
    if (!tabbarEl) return;
    document.documentElement.style.setProperty('--tabbar-h', tabbarEl.offsetHeight + 'px');
  }
  window.addEventListener('resize', syncTabbarHeightVar);
  window.addEventListener('orientationchange', syncTabbarHeightVar);

  // ⚠️ syncSettingsHeaderHeightVar() et la variable --settings-header-h ont été
  // RETIRÉES le 26 septembre 2026, en même temps que le passage du panneau
  // Réglages à une carte flex (voir styles.css). Elles existaient pour une
  // seule raison : le bandeau "Réglages" était posé EN SURIMPRESSION de la zone
  // défilante (position: absolute), qui devait donc réserver en padding la
  // hauteur exacte du bandeau — variable selon la langue et la taille de
  // police système, d'où la mesure en JS. Le bandeau est désormais un FRÈRE de
  // cette zone dans le flux de la carte : il ne recouvre plus rien, et plus
  // aucune règle CSS ne lit cette variable.
  //
  // Cette fonction avait déjà disparu une fois par accident (collision
  // d'écritures du 10 septembre 2026, voir noesis-timetracker-profil.md) puis
  // été restaurée. Ce retrait-ci est DELIBÉRÉ : ne pas la réintroduire sans
  // remettre d'abord le bandeau en position absolue.

  // 3 septembre 2026 (demande d'Emilien : « je souhaite que la section
  // flottante dans communauté [...] soit une prolongation de la barre du
  // haut [...] que cette section ne bouge pas du tout »). Même principe
  // qu'au-dessus pour --topbar-h : #communitySearchBar est passée de
  // `position: sticky` à `position: fixed` (voir styles.css), donc sortie du
  // flux de #tab-community, qui doit récupérer l'espace perdu via un
  // padding-top dédié (--community-searchbar-h). Appelée depuis loadCommunity()
  // — inutile de l'appeler plus tôt : le volet est encore masqué
  // (`display:none` via .hidden) tant qu'on n'a pas cliqué sur l'onglet, et
  // offsetHeight y vaudrait 0 — puis à chaque redimensionnement/rotation
  // comme pour la topbar (les filtres "Recherche" peuvent passer sur 2
  // lignes selon la largeur, changeant la hauteur réelle de la barre).
  function syncCommunitySearchBarHeightVar() {
    var barEl = $('communitySearchBar');
    if (!barEl) return;
    document.documentElement.style.setProperty('--community-searchbar-h', barEl.offsetHeight + 'px');
  }
  window.addEventListener('resize', syncCommunitySearchBarHeightVar);
  window.addEventListener('orientationchange', syncCommunitySearchBarHeightVar);

  // 2 septembre 2026, suite (Design) : sur mobile, quand le clavier virtuel
  // est ouvert (un champ texte a le focus) et qu'on fait défiler la page,
  // .topbar et .tabbar (toutes deux position: fixed) pouvaient donner
  // l'impression de "flotter"/se déplacer avec le contenu — signalé par
  // Emilien, captures à l'appui. Limité aux écrans tactiles (pointer:
  // coarse) — sur desktop, aucun clavier virtuel n'est en jeu.
  var _isCoarsePointer = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  function _isTextInputEl(el) {
    return !!el && (el.tagName === 'TEXTAREA' ||
      (el.tagName === 'INPUT' && ['text', 'search', 'tel', 'email', 'password', 'number', 'url', 'date', 'time'].indexOf(el.type) !== -1));
  }

  // ⚠️ 3 septembre 2026 (Design) : la première version de ce correctif
  // fermait le clavier au premier ÉVÉNEMENT `scroll` reçu pendant qu'un champ
  // avait le focus. Un ajustement à 600ms (voir historique dans le journal
  // du volet) n'a pas suffi : sur certains champs/claviers, le navigateur
  // redéclenche un micro-scroll d'ajustement à CHAQUE caractère tapé (pas
  // seulement à l'ouverture), pas seulement une fois au focus — Emilien ne
  // pouvait alors taper qu'un seul caractère avant fermeture. Remplacé par
  // la détection demandée explicitement par Emilien : fermer le clavier
  // uniquement au TOUCHER de l'écran EN DEHORS du champ qui a le focus, plus
  // aucun lien avec le défilement. Un clavier virtuel natif ne fait pas
  // partie du DOM de la page : un `touchstart` ne peut donc jamais être émis
  // "sur le clavier" lui-même (l'OS l'intercepte avant qu'il n'atteigne la
  // page) — vérifier que la cible du toucher n'est pas le champ actif
  // suffit à distinguer "toucher pour continuer à écrire" de "toucher
  // ailleurs pour fermer le clavier", sans jamais réagir à un scroll.
  if (_isCoarsePointer) {
    document.addEventListener('touchstart', function (e) {
      var active = document.activeElement;
      if (!_isTextInputEl(active)) return;
      var target = e.target;
      if (target === active || (active.contains && active.contains(target))) return;
      // Un bouton / une croix touchés : le champ GARDE le focus jusqu'au clic (le clavier ne se ferme qu'après l'action, voir plus bas) ; sinon le clavier se ferme au toucher, la page bouge et le clic de la ✕ est perdu (retour testeur, 23 nov. 2026).
      if (target && target.closest && target.closest('button, .btn, .iconBtn, [data-keep-kb], .chatComposerRow, label, a, select')) return;
      active.blur();
    }, { capture: true, passive: true });
  }

  // 3 oct. 2026 (demande d'Emilien : « pour l'ensemble de l'application ») — clavier iPhone/PWA :
  // à la prise de focus d'un champ texte, on garde le champ (et son formulaire, boutons compris)
  // dans la zone visible pendant l'ouverture du clavier. Le pincement continu ci-dessous
  // redimensionne la page plein écran à la hauteur du viewport visuel image par image ; iOS, lui,
  // ne fait défiler vers le champ qu'à la première frappe. On suit donc la même cadence :
  // à chaque image pendant ~1,5 s et à chaque changement du viewport visuel, scrollIntoView
  // « nearest » (gère les zones de défilement imbriquées, ne bouge pas si le champ est déjà visible).
  if (_isCoarsePointer) {
    document.addEventListener('focusin', function (e) {
      var el = e.target;
      if (!_isTextInputEl(el)) return;
      var vv = window.visualViewport;
      var box = (el.closest && el.closest('.catNewPole, .catEditForm, .goalMainCard')) || el;
      var until = Date.now() + 1500, raf = 0;
      function step() {
        raf = 0;
        if (document.activeElement !== el) return;
        try { box.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (err) {}
        if (Date.now() < until) raf = requestAnimationFrame(step);
      }
      function onResize() { until = Date.now() + 600; if (!raf) raf = requestAnimationFrame(step); }
      function onBlur() {
        el.removeEventListener('blur', onBlur);
        if (vv) vv.removeEventListener('resize', onResize);
        until = 0;
      }
      el.addEventListener('blur', onBlur);
      if (vv) vv.addEventListener('resize', onResize);
      raf = requestAnimationFrame(step);
    }, true);
  }

  // ⚠️ 3 septembre 2026 (Design) : masquage complet de .tabbar tant qu'un
  // champ texte avait le focus (voir historique dans le journal du volet) —
  // RETIRÉ le 27 septembre 2026, sur demande d'Emilien (« la barre des
  // volets disparaît » pendant un réordonnancement de projets — un focus
  // résiduel pouvait laisser la classe posée sans clavier visiblement
  // ouvert). .tabbar rejoint désormais le pincement continu ci-dessous
  // (pinBottomBars), comme #topbar/#activityPage/#goalsDetailPage — plus
  // jamais masquée ni déplacée hors de tout contrôle.

  // 16 septembre 2026 (Design) : Emilien a signalé, après le passage
  // précédent (ajout de `interactive-widget=resizes-content` à la balise
  // viewport, index.html), que le problème reste présent par endroits — et a
  // tranché que ce n'est PAS du cas par cas : « je souhaite toujours que
  // l'entête de l'application reste fixe quand j'ouvre le clavier et que les
  // données defilent en dessous ». `resizes-content` DEVRAIT suffire à lui
  // seul (le navigateur redimensionne alors réellement le viewport de mise
  // en page, donc .topbar — position:fixed;top:0 — n'a structurellement plus
  // de raison de bouger), mais son support dépend de la version du
  // navigateur (Safari iOS 17.4+, Chrome/Android 2023+) et n'a pas pu être
  // confirmé sur l'appareil d'Emilien. Ce correctif ne dépend pas de ce
  // support : il compense DIRECTEMENT, en JS, l'écart entre le viewport
  // visuel (`window.visualViewport`) et le viewport de mise en page pendant
  // qu'un champ texte a le focus. Si `resizes-content` est actif et honoré,
  // cet écart (`visualViewport.offsetTop`) vaut 0 et rien ne change ; s'il
  // ne l'est pas (navigateur trop ancien, ou tout autre cas de panning), la
  // .topbar est translatée exactement de la distance dont la page a
  // "panné", annulant l'effet de flottement quelle que soit sa cause
  // précise — sans hypothèse sur pourquoi le panning a eu lieu, juste sur le
  // fait qu'il ait eu lieu. `visualViewport.offsetTop` est un signal de
  // POSITION (où est le coin supérieur gauche du viewport visuel), pas de
  // hauteur de clavier — ce n'est pas la même mesure que celle abandonnée
  // aux onzième/douzième passages pour `.tabbar` (`visualViewport.height`,
  // rendue peu fiable par les barres d'accessoires du clavier) : rien
  // n'indique que ce signal-ci souffre du même défaut, mais à confirmer par
  // Emilien sur son téléphone comme tout correctif clavier/viewport de ce
  // journal.
  // 20 septembre 2026 (Design), 2e correction du jour — deux retours d'Emilien
  // après déploiement du 1er correctif (qui ne pinçait que .topbar) :
  // (1) le même symptôme (en-tête qui sort de l'écran pendant que le clavier
  //     est ouvert) se reproduit sur #goalsDetailPage (page détail d'une
  //     période d'Objectifs) — jamais couvert par le 1er correctif ;
  // (2) régression constatée sur cet écran : l'en-tête y devient TRANSPARENT
  //     (le texte de la liste en dessous se voit à travers) pendant que le
  //     clavier est ouvert.
  // Cause des deux, ET du 1er correctif lui-même ayant introduit (2) :
  // #goalsDetailPage / #activityPage (même gabarit, .communityMembersModal)
  // sont des pages PLEIN ÉCRAN en position:fixed;inset:0 — exposées au même
  // bug WebKit que .topbar (le viewport visuel panne sans que l'élément fixed
  // ne suive). Le 1er correctif ne pinçait QUE leur .activityPageHeader (un
  // simple enfant flex, PAS lui-même position:fixed) sans toucher au
  // conteneur plein écran qui, lui, continuait de panner de façon compensée
  // nulle part — l'en-tête (translaté seul) se retrouvait donc DÉSYNCHRONISÉ
  // du reste de la page (resté en place), les deux blocs se chevauchant
  // partiellement : l'en-tête n'a pas de fond opaque qui lui soit propre (il
  // hérite du fond de la carte), donc le contenu de la liste — qui, lui,
  // n'avait pas bougé — se voyait au travers de la zone où l'en-tête venait
  // d'être déplacé. Correctif : pincer le conteneur PLEIN ÉCRAN entier
  // (#activityPage, #goalsDetailPage), pas seulement son en-tête — en-tête et
  // contenu se déplacent alors ENSEMBLE, comme un seul bloc rigide, exactement
  // comme .topbar (élément unique, pas de composition tête+corps). Ceci
  // corrige aussi, par le même mécanisme, un 3e symptôme signalé le même jour
  // (curseur du composeur de Discussion qui rendait plus bas que la zone de
  // saisie) : ce composeur vit lui aussi dans #activityPage, donc partageait
  // la même absence de compensation avant ce passage-ci.
  // Jamais #goalsActivitySwitcher (page 1 d'Objectifs, .tab normale, pas
  // position:fixed — suit déjà le panning comme tout contenu en flux normal,
  // le pincer serait un DOUBLE décalage). getClientRects().length sert de
  // test de visibilité (pas offsetParent, toujours nul sur un élément fixed
  // quel que soit son état — piège déjà documenté pour #goalsScrubZone).
  //
  // 3e retour du même jour : l'en-tête « fait un saut » à l'ouverture du
  // clavier avant de se stabiliser — la lecture de vv.offsetTop différée de
  // deux requestAnimationFrame (nécessaire contre le bug WebKit 237851, voir
  // plus bas) crée un délai perceptible où l'élément reste non compensé avant
  // de se corriger d'un coup.
  //
  // 20 septembre 2026 (Design), 3e correction du jour — nouveau retour
  // d'Emilien après déploiement du 2e correctif (celui qui pince la page
  // PLEIN ÉCRAN entière au lieu du seul en-tête) : le saut reste perceptible
  // (« aucun mouvement » attendu, comme c'est déjà le cas en Communauté/
  // Profil/section Tâches), les pastilles Tâches/Statistiques/Discussion
  // apparaissent et disparaissent, et surtout — régression bien plus grave —
  // en section Discussion le clavier ouvert fait disparaître à la fois les
  // bulles du fil ET le composeur : plus aucun moyen d'écrire.
  //
  // Cause de cette régression, trouvée en relisant la CSS de #activityPage/
  // #goalsDetailPage (.communityMembersModal, position:fixed;inset:0) : le
  // 2e correctif ne compensait que la POSITION (translateY) de la page
  // plein écran, jamais sa HAUTEUR. Or `inset:0` donne à cette page 100 % du
  // viewport de mise en page (le viewport NON réduit par le clavier, tant
  // que `resizes-content` n'est pas honoré — même bug que celui compensé
  // plus haut) : sa hauteur réelle reste donc celle de l'écran plein, clavier
  // fermé, même quand le clavier est ouvert. #activityPageScroll.chatMode
  // (mode conversation, voir plus bas dans ce fichier) construit sa chaîne
  // flex — en-tête fixe, liste de messages qui grandit, composeur collé en
  // bas — à l'intérieur de CETTE hauteur non réduite : le composeur se colle
  // donc au bas d'une page bien plus haute que ce qui est réellement visible
  // à l'écran une fois le clavier ouvert, et se retrouve de fait hors-écran,
  // sous la ligne visible — exactement le symptôme rapporté (composeur et
  // bulles du haut du fil disparus, un grand vide au-dessus). Correctif :
  // en plus de translateY(vv.offsetTop), fixer explicitement la HAUTEUR de
  // la page plein écran à `vv.height` (hauteur du viewport VISUEL, donc déjà
  // réduite par le clavier) pendant qu'elle est pincée. `inset:0` pose
  // top:0/right:0/bottom:0/left:0 ; poser une hauteur explicite alors que
  // top ET bottom sont déjà fixés est un cas sur-contraint que la CSS résout
  // en ignorant `bottom` — la page garde donc son sommet en place et prend
  // exactement la hauteur demandée. Combinée à translateY(vv.offsetTop), la
  // page occupe alors exactement la portion du viewport de mise en page qui
  // correspond au viewport visuel actuellement affiché : la chaîne flex de
  // chatMode se recalcule sur cette hauteur réduite, et le composeur reste
  // collé au bas de ce qui est RÉELLEMENT visible. #topbar n'a pas ce besoin
  // — barre fine à hauteur intrinsèque, jamais étirée à 100 % du viewport —
  // et garde donc la seule translation.
  //
  // Pour le saut et le scintillement des pastilles, cause distincte mais de
  // même famille — un problème de FRÉQUENCE de correction, pas de calcul :
  // l'ancien mécanisme ne recalculait qu'aux événements `resize`/`scroll` du
  // viewport visuel (discrets, pas nécessairement un par image du panoramique
  // natif que fait le navigateur pour amener le champ actif au-dessus du
  // clavier), avec en plus un délai de deux `requestAnimationFrame` avant la
  // valeur corrigée. Le résultat : la page pincée peut rester en retard sur
  // le panoramique natif puis "rattraper" d'un coup — perçu comme un saut ; et
  // les pastilles du sélecteur, juste sous l'en-tête, dans la même page
  // translatée, subissent le même à-coup au ras du bord visible, ce qui peut
  // se lire comme une disparition/réapparition plutôt qu'un simple
  // mouvement (hypothèse la plus probable, à confirmer par Emilien après ce
  // correctif — aucun autre code ne masque #activityPageSectionSwitch selon
  // l'état du clavier ou du focus). Remplacé par une boucle
  // `requestAnimationFrame` continue, active tant qu'un champ texte a le
  // focus : elle relit et réapplique vv.offsetTop/vv.height à CHAQUE image
  // plutôt qu'à chaque événement, donc suit le panoramique natif image par
  // image (plus de rattrapage tardif) et absorbe le bug WebKit 237851 en un
  // seul rafraîchissement (~16 ms, imperceptible) au lieu d'un délai de deux
  // images fixé à l'avance.
  if (_isCoarsePointer && window.visualViewport) {
    (function () {
      var pinBars = document.querySelectorAll('#topbar');
      var pinPages = document.querySelectorAll('#activityPage, #goalsDetailPage, #communityGroupCreateModal'); // la fenêtre « Créer une communauté » suit la zone visible (clavier ouvert) au lieu de faire remonter toute l'app
      // 27 septembre 2026 (Design) : .tabbar rejoint ce pincement continu, en
      // remplacement du masquage complet (.tabbarHidden, retiré ci-dessus) —
      // ancrée en BAS (pas en haut comme #topbar), sa formule de compensation
      // diffère : translateY(vv.offsetTop + vv.height − hauteur du document)
      // plutôt que translateY(vv.offsetTop), pour la remonter au-dessus du
      // clavier plutôt que la pousser dans le mauvais sens.
      var pinBottomBars = document.querySelectorAll('.tabbar');
      if (!pinBars.length && !pinPages.length && !pinBottomBars.length) return;
      var vv = window.visualViewport;
      var pinned = false;
      var unpinTimer = null;
      // 20 oct. 2026 (Basic, Android) : avec `interactive-widget=resizes-content` la hauteur de mise en page rétrécit
      // AVEC le clavier (clientHeight = vv.height), l'écart seul ne le détectait plus et la barre d'onglets
      // recouvrait les puces sous le champ. On compare donc à la hauteur relevée avant l'ouverture (au focus).
      var baseH = 0, baseW = 0;
      function kbIsOpen() {
        var de = document.documentElement;
        if (de.clientWidth !== baseW) { baseW = de.clientWidth; baseH = de.clientHeight; }
        return (Math.max(baseH, de.clientHeight) - vv.height) > 100;
      }
      // 28 septembre 2026 (bug clavier — Emilien, capture à l'appui du 28
      // septembre) : le HUD de diagnostic temporaire posé ici le même jour
      // (texte vert en surimpression, position:fixed en haut à gauche,
      // affichant vv.height/offsetTop/scroller.*/champ.rect.bottom en
      // direct) a servi sa fonction — la capture d'Emilien montrant ce texte
      // EST la capture qui devait confirmer la cause. Retiré comme prévu par
      // son propre commentaire (« à retirer dès que la cause sera confirmée
      // par capture ») ; aucune logique de pincement modifiée, seul
      // l'affichage de diagnostic disparaît.
      // 17 septembre 2026 (Design, 30e passage) : Emilien a confirmé, après
      // déploiement réel de ce mécanisme (28e/29e passages), que l'en-tête
      // continue à disparaître EN APP INSTALLÉE (PWA sur l'écran d'accueil)
      // — jamais reproduit ni signalé en onglet Safari. Cause trouvée par
      // recherche documentée, pas par hypothèse : bug WebKit connu et non
      // corrigé à ce jour, spécifique au mode standalone (bugs.webkit.org,
      // ticket 237851, « visualViewport.offsetTop is sometimes 0 when soft
      // keyboard is open on web app mode ») — `visualViewport.offsetTop`
      // peut être lu à 0 par erreur à certains instants. La boucle rAF
      // continue (voir pinLoop plus bas) absorbe ce cas sans code dédié :
      // une lecture à 0 par erreur ne dure jamais plus d'une image.
      function applyPin() {
        // 5 oct. 2026 (Emilien) : bulle Discussion et 3 points masqués tant que le clavier est ouvert.
        document.documentElement.classList.toggle('kbOpen', kbIsOpen());
        var yT = 'translateY(' + Math.round(vv.offsetTop) + 'px)';
        var h = Math.round(vv.height) + 'px';
        for (var i = 0; i < pinBars.length; i++) {
          if (pinBars[i].getClientRects().length) pinBars[i].style.transform = yT;
        }
        for (var i = 0; i < pinPages.length; i++) {
          if (pinPages[i].getClientRects().length) {
            pinPages[i].style.transform = yT;
            pinPages[i].style.height = h;
          }
        }
        if (pinBottomBars.length) {
          // ⚠️ 27 septembre 2026, encore un passage (Design) : masquer .tabbar
          // sur simple FOCUS d'un champ texte (version précédente) reproduisait
          // exactement le bug d'origine du 26 septembre (`.tabbarHidden`) — un
          // champ d'un projet déplié garde le focus pendant un glisser-déposer
          // (déplacer un nœud dans le DOM ne le fait PAS perdre le focus), donc
          // la barre disparaissait sans qu'aucun clavier ne soit réellement
          // affiché. Le focus seul n'est pas un signal fiable de « clavier
          // ouvert ». Remplacé par un signal basé sur le viewport RÉEL : le
          // clavier n'est considéré ouvert que si la hauteur visible a
          // significativement rétréci par rapport à la hauteur du document —
          // ce qui ne peut pas arriver pendant un simple réordonnancement,
          // seulement quand un clavier virtuel est effectivement déployé.
          // 100px de marge absorbe la barre d'adresse mobile/le safe-area/les
          // arrondis, tout en restant bien en dessous d'un clavier réel
          // (généralement 200-350px sur téléphone).
          var keyboardOpen = kbIsOpen();
          for (var i = 0; i < pinBottomBars.length; i++) {
            pinBottomBars[i].style.display = keyboardOpen ? 'none' : '';
          }
        }
      }
      function pinLoop() {
        if (!pinned) return;
        applyPin();
        requestAnimationFrame(pinLoop);
      }
      document.addEventListener('focusin', function (e) {
        if (!_isTextInputEl(e.target)) return;
        if (unpinTimer) { clearTimeout(unpinTimer); unpinTimer = null; }
        if (!pinned) { baseW = document.documentElement.clientWidth; baseH = document.documentElement.clientHeight; pinned = true; pinLoop(); }
      }, true);
      document.addEventListener('focusout', function (e) {
        if (!_isTextInputEl(e.target)) return;
        // Même délai d'absorption que le mécanisme tabbarHidden ci-dessus,
        // pour la même raison (passage d'un champ à l'autre dans un même
        // formulaire sans réinitialiser la position entre les deux).
        unpinTimer = setTimeout(function () {
          if (_isTextInputEl(document.activeElement)) return;
          pinned = false;
          for (var i = 0; i < pinBars.length; i++) pinBars[i].style.transform = '';
          for (var i = 0; i < pinPages.length; i++) {
            pinPages[i].style.transform = '';
            pinPages[i].style.height = '';
          }
          // Filet de sécurité : si la boucle s'arrête pendant que .tabbar est
          // masquée (ex. clavier fermé au même instant que le blur), la
          // réafficher explicitement plutôt que de compter sur une dernière
          // frame d'applyPin() qui pourrait ne jamais s'exécuter.
          for (var i = 0; i < pinBottomBars.length; i++) pinBottomBars[i].style.display = '';
          document.documentElement.classList.remove('kbOpen');
        }, 80);
      }, true);
    })();
  }

  // 10 oct. 2026 (Design, retour testeur iPhone) : un bouton touché clavier ouvert = UN geste (action + fermeture du
  // clavier). Sans ça, le 1er toucher fait perdre le focus à l'input, le clavier se ferme, la mise en page bouge et le
  // clic rate le bouton. mousedown.preventDefault garde le focus (donc la mise en page) jusqu'au click ; le blur suit
  // le gestionnaire du click (setTimeout 0). Exclus : zones d'écriture (.chatComposerRow : l'envoi garde le clavier),
  // [data-keep-kb], champs/labels/liens/select.
  if (_isCoarsePointer) {
    document.addEventListener('mousedown', function (e) {
      var a = document.activeElement;
      if (!a || !_isTextInputEl(a)) return;
      var t = e.target && e.target.closest ? e.target.closest('button, .btn, .iconBtn') : null;
      if (!t || t.disabled || t.closest('.chatComposerRow, [data-keep-kb]')) return;
      e.preventDefault();
    }, true);
    document.addEventListener('click', function (e) {
      var a = document.activeElement;
      if (!a || !_isTextInputEl(a)) return;
      var t = e.target && e.target.closest ? e.target.closest('button, .btn, .iconBtn') : null;
      if (!t || t.closest('.chatComposerRow, [data-keep-kb]')) return;
      setTimeout(function () {
        var b = document.activeElement;
        if (b && b === a && _isTextInputEl(b)) b.blur();
      }, 0);
    }, false);
  }

  // 10 oct. 2026 : hauteur visible réelle pour #onboarding (100vh en standalone ne rétrécit pas avec le clavier).
  if (window.visualViewport) {
    (function () {
      var vv = window.visualViewport, root = document.documentElement;
      function setVvh() { root.style.setProperty('--vvh', Math.round(vv.height) + 'px'); }
      vv.addEventListener('resize', setVvh);
      setVvh();
      document.addEventListener('focusin', function (e) {
        var el = e.target;
        if (!_isTextInputEl(el) || !el.closest || !el.closest('#onboarding')) return;
        if (el.closest('.cmpSheetUp')) return; // champ d'une fenêtre montante : la page derrière ne bouge jamais (sinon elle défile et cache l'Identité, 14 déc. 2026)
        setTimeout(function () {
          if (document.activeElement === el) { try { el.scrollIntoView({ block: 'center' }); } catch (err) {} }
        }, 350);
      }, true);
    })();
  }

  // 3 septembre 2026, suite (Design) : Emilien souhaite qu'un volet dont le
  // contenu tient déjà entièrement dans l'écran (ex. Chrono, Activité selon
  // ce qu'ils contiennent à l'instant) ne présente AUCUN mouvement au
  // toucher — pas seulement un défilement sans effet, mais une page
  // réellement figée. `overscroll-behavior-y: none` (2 septembre 2026, plus
  // haut dans styles.css) empêche déjà le rebond élastique quand il existe
  // un vrai défilement ; ceci va plus loin pour le cas où il n'y en a AUCUN
  // besoin : `overflow: hidden` sur <html>/<body> retire toute possibilité
  // de tirer/glisser la page, quel que soit le comportement d'un navigateur
  // particulier vis-à-vis du rebond. La classe `.noScrollNeeded` (voir
  // styles.css) n'est posée que lorsque le contenu réel ne dépasse pas la
  // fenêtre visible ; retirée dès qu'un onglet a besoin de défiler.
  // Recalculée à chaque changement d'onglet (switchTab/openProfile), au
  // redimensionnement/rotation, ET via un ResizeObserver sur #app — ce
  // dernier couvre les cas où le contenu change de hauteur en différé (une
  // liste chargée après un appel réseau, un panneau qu'on déplie), sans
  // avoir à ajouter un appel dédié dans chaque volet.
  // ⚠️ 3 septembre 2026, suite (Design) : la première version de cette
  // fonction comparait `scrollHeight` à `window.innerHeight` — Emilien a
  // signalé que le mouvement persistait malgré tout sur Chrono/Activité,
  // sans exception. Cause probable : `window.innerHeight` est une mesure
  // JS historiquement incohérente avec la mise en page réelle sur mobile
  // (elle peut refléter le plus grand viewport possible, barre d'adresse
  // masquée comprise, ou ignorer différemment la zone de sécurité selon le
  // navigateur/contexte PWA installée), alors que `#app { min-height: 100vh
  // }` est, lui, calculé par le moteur de rendu à partir d'une notion de
  // viewport qui peut légèrement différer. Un écart de quelques pixels
  // entre les deux suffisait à ce que `needsScroll` soit TOUJOURS vrai,
  // même quand le contenu ne dépassait pas réellement l'écran — la classe
  // `noScrollNeeded` n'était alors jamais posée. Remplacé par la
  // comparaison canonique pour détecter un dépassement (`scrollHeight` vs
  // `clientHeight` du MÊME élément) : les deux valeurs sont mesurées par le
  // moteur de rendu dans le même repère, sans dépendre d'une API JS de
  // viewport séparée.
  // ⚠️ 12 septembre 2026 (Design) : ce gel doit rester propre à l'app
  // INSTALLÉE — Emilien a signalé qu'après le passage en production, un
  // écran affiché uniquement dans un onglet de navigateur normal (l'écran
  // d'instructions « Ajouter à l'écran d'accueil », #onbInstallPwa) se
  // retrouvait avec son texte coupé, impossible à faire défiler pour le
  // lire en entier — le gel s'appliquait aussi là où un vrai besoin de
  // défilement existe légitimement, hors de l'app installée. Explicitement
  // scopé à `isStandaloneMode()` (définie plus haut, déjà utilisée pour
  // #onbInstallPwa) : en dehors de ce mode, le document se comporte comme
  // une page web normale, jamais gelé.
  function _documentNeedsScroll() {
    var docEl = document.documentElement;
    if (!(docEl.scrollHeight > docEl.clientHeight + 1)) return false;
    // La page garde une réserve en bas (141 px) pour que le contenu puisse défiler SOUS la barre flottante. Si le contenu s'arrête déjà au-dessus de la barre, il n'y a rien à défiler :
    // sans ce test, Chrono (7 activités) dépassait de 17 px et la page bougeait de 18 px au toucher (relevé iPhone du 17 déc. 2026).
    var main = document.getElementById('content'), bar = document.getElementById('tabbarPill') || document.querySelector('.tabbar');
    if (main && bar) {
      var barTop = bar.getBoundingClientRect().top, contentBottom = main.getBoundingClientRect().bottom + (window.pageYOffset || 0);
      if (barTop > 0 && contentBottom <= barTop) return false;
    }
    return true;
  }
  function refreshScrollLock() {
    var lock = isStandaloneMode() && !_documentNeedsScroll();
    document.documentElement.classList.toggle('noScrollNeeded', lock);
    document.body.classList.toggle('noScrollNeeded', lock);
  }
  window.addEventListener('resize', refreshScrollLock);
  window.addEventListener('orientationchange', refreshScrollLock);
  if (window.ResizeObserver) {
    new ResizeObserver(refreshScrollLock).observe($('app'));
    if ($('content')) new ResizeObserver(refreshScrollLock).observe($('content'));
  }

  // ⚠️ 3 septembre 2026, encore une suite (Design) : `noScrollNeeded`
  // (overflow: hidden sur <html>/<body>) reste, en théorie, dépendant du
  // même genre de subtilités de mesure que le passage précédent essayait
  // déjà de corriger — et Emilien a de nouveau constaté du mouvement sur
  // Chrono/Activité malgré cette classe. Plutôt que de continuer à
  // fiabiliser une mesure de hauteur, ceinture ET bretelles : on intercepte
  // directement le geste tactile lui-même. `touchmove` avec
  // `preventDefault()` annule le défilement/rebond natif du navigateur pour
  // CE geste précis, sans dépendre d'aucun calcul de hauteur au moment où
  // le doigt bouge — la vérification "le document a-t-il besoin de
  // défiler ?" est refaite à CHAQUE mouvement (pas mise en cache), donc
  // aucun risque de bloquer un futur besoin réel de défilement une fois le
  // contenu chargé/déplié. Ne bloque QUE si ni le document entier NI un
  // conteneur interne sous le doigt (panneau Réglages, graphique à
  // défilement horizontal, liste de discussion...) n'a besoin de défiler —
  // sinon le geste est laissé intact pour que ces zones défilent
  // normalement.
  function _isScrollableAncestor(el) {
    while (el && el !== document.body && el !== document.documentElement) {
      var cs = window.getComputedStyle(el);
      var canScrollY = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1;
      var canScrollX = (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1;
      if (canScrollY || canScrollX) return true;
      el = el.parentElement;
    }
    return false;
  }
  document.addEventListener('touchmove', function (e) {
    if (!isStandaloneMode()) return;
    if (_isTextInputEl(e.target)) return; // jamais dans un champ : sinon le geste de sélection/collage (poignées, loupe) est annulé
    // 10 oct. 2026 : l'écran d'inscription/connexion doit toujours pouvoir défiler (petits écrans).
    if ($('onboarding') && !$('onboarding').classList.contains('hidden')) return;
    if (_documentNeedsScroll()) return;
    if (_isScrollableAncestor(e.target)) return;
    e.preventDefault();
  }, { passive: false });

  function showApp() {
    if (window.bsArrivalEnd) window.bsArrivalEnd(); // fin de l'arrivée : le fond de l'accueil s'efface
    $('onboarding').classList.add('hidden');
    $('app').classList.remove('hidden');
    syncTopbarHeightVar();
    // Mesurée ici et pas plus tôt : `.tabbar` vit dans #app, dont
    // offsetHeight vaut 0 tant que l'écran d'onboarding est affiché.
    syncTabbarHeightVar();
    refreshScrollLock();
    $('settingsName').value = profile.name;
    $('settingsLastName').value = profile.lastName || '';
    $('settingsPhone').value = profile.phone || '';
    $('settingsEmail').value = profile.email || '';
    // Option Contact (7 septembre 2026, demande d'Emilien) — voir
    // contactShareEmail/contactSharePhone dans server/db.js et le
    // commentaire sur #settingsContactShareEmail dans index.html.
    $('settingsContactShareEmail').checked = !!profile.contactShareEmail;
    $('settingsContactSharePhone').checked = !!profile.contactSharePhone;
    $('settingsScoreShared').checked = !!profile.scoreShared;
    $('settingsCommunitiesShown').checked = profile.communitiesShown !== false;
    syncIdentitySaveState(true);
    renderIdentityHeader();
    // Vérifie tout de suite s'il y a des invitations/demandes de suivi en
    // attente, pour que le point rouge sur l'icône "avion en papier" soit à
    // jour dès l'ouverture de l'app, même si on ne visite pas encore Profil.
    loadPendingInvites();
    loadFollowRequests();
    refreshUnreadBadges();
    // Ré-enregistre l'appareil côté serveur à chaque ouverture si la
    // permission est déjà accordée (30 sept. 2026, CO·15) — jamais de demande
    // de permission ici (pas de geste utilisateur).
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') subscribePushSilently();
    // L'écran de chargement animé reste affiché jusqu'ici : #app est certes
    // déjà visible (et mesuré : syncTopbarHeightVar/refreshScrollLock sont
    // passés juste au-dessus, donc aucun sursaut de mise en page au moment
    // du fondu), mais la grille du Chrono est encore vide tant que ce
    // premier chargement n'est pas retombé. On signale "prêt" dès que tout
    // est retombé — que ça ait réussi OU échoué (hors ligne : mieux vaut
    // montrer l'app vide que garder l'écran de chargement). L'effacement
    // réel attend en plus la fin de l'ident : voir hideBootSplash() dans
    // public/index.html.
    refreshActivities().then(function () {
      renderActivityGrid();
      // `return` (4 septembre 2026, second passage) : on attend aussi l'état
      // du chrono — et, s'il tourne, le sélecteur de sous-projet — avant de
      // se déclarer prêt. Sans ce `return`, l'app s'ouvrait sur la grille des
      // activités et basculait ensuite sur le chronomètre en cours.
      return syncChronoStatus();
    }).then(dismissBootSplash, dismissBootSplash).then(function () { return refreshConsentState(true); }).catch(function () {});
    // 25 septembre 2026 (données hors ligne) : modifications en attente
    // envoyées d'abord, puis préchargement léger (voir DONNÉES HORS LIGNE).
    registerOfflineWritesListener();
    renderOfflineBanner();
    refreshActivities().catch(function () {}).then(function () {
      return flushOfflineWrites();
    }).then(function () { setTimeout(preloadOfflineData, 2000); });
    // Ouverture depuis une notification alors que l'app était fermée : on
    // arrive sur /?notif=community ou /?notif=profile (voir server/lib/push.js
    // et notificationclick dans public/sw.js).
    if (location.search.indexOf('notif=') !== -1) openTabFromNotification(location.href);
    else showAnnouncement(false);
  }

  // Appelé juste après la création/sélection d'un profil pendant l'onboarding.
  // Les activités sont PERSONNELLES : un profil tout juste créé n'en a
  // jamais aucune (ce n'est pas parce que d'autres personnes en ont créé
  // qu'on en hérite).
  function proceedAfterProfile(askActivities) {
    // Récupérer un profil existant depuis un nouvel appareil peut ramener une
    // langue différente de celle utilisée pendant l'onboarding (l'anglais par
    // défaut, tant qu'aucun profil n'est connu). Dans ce cas on recharge une
    // fois : le profil vient d'être enregistré localement, la page repart donc
    // directement dans la bonne langue. Si le serveur ne renvoie PAS de langue
    // du tout (pas encore redémarré depuis la mise à jour), on ne recharge
    // pas : on garde la langue courante et on continue l'onboarding
    // normalement, plutôt que de sauter l'étape "Créez vos activités".
    if (profile.lang && profile.lang !== currentLang) { location.reload(); return; }
    // Abonnement automatique aux notifications push sur CET appareil (10
    // septembre 2026, demande d'Emilien — voir le commentaire complet sur
    // autoSubscribePushOnLogin plus bas) : le clic qui a mené ici (sur
    // "Créer" ou "Valider le code") est le geste utilisateur qui autorise le
    // navigateur à demander la permission. S'applique aussi bien à une
    // création de profil qu'à une connexion à un profil existant sur cet
    // appareil, les deux chemins passant par ici.
    autoSubscribePushOnLogin();
    // Premier lancement simplifié (décision d'Émilien, 22 oct. 2026) : plus d'étape « Choix des modules » (le serveur pose les modules par
    // défaut, réglables dans Réglages) ni d'étape « Créez vos activités » (une activité par défaut est créée, nommée d'après le prénom).
    // Création d'un compte individu : il crée lui-même au moins une activité (étape « Créez vos activités ») ; entreprise ou connexion : activité au nom du profil.
    if (askActivities === true) { showOnboardingActivitiesStep(); return; }
    api('GET', '/api/activities?userId=' + profile.id).then(function (acts) {
      if (acts.length > 0) return;
      return api('POST', '/api/activities', { name: (profile.name || '').trim() || t('Mon activité'), color: PALETTES[currentTheme][0], userId: profile.id });
    }).then(function () { showApp(); }).catch(function () { showApp(); });
  }

  // ----- Étape « Créez vos activités » (14 déc. 2026, Émilien) : même fiche qu'en Réglages dès l'arrivée. On tape le nom (couleur à gauche du nom) : l'activité est créée, puis sa fiche complète (membres, catégories, réglages) se déroule. « Ajouter une activité » en ouvre une autre. -----
  var onbNewActivityColor = PALETTES[currentTheme][0];
  var onbActIds = []; // activités créées pendant l'arrivée
  function onbActSync() { var dn = document.querySelector('.onbDraftName'), provisional = dn && !dn.value.trim() && document.querySelector('.onbDraft') && document.querySelector('.onbDraft')._actId ? 1 : 0; $('onbNewActivitySave').disabled = (onbActIds.length - provisional) <= 0 && !(dn && dn.value.trim()); }
  function onbNextColor() {
    var pal = PALETTES[currentTheme], used = (activitiesCache || []).map(function (x) { return x.color; });
    onbNewActivityColor = pal.filter(function (c) { return used.indexOf(c) < 0; })[0] || pal[onbActIds.length % pal.length];
  }
  // Une activité enroulée = la ligne de la liste de Réglages (pastille, nom, « N membres · Publique », crayon) ; touchée, elle déroule la même fiche sur place.
  function onbSubtitle(act) { return ''; } // plus de « Publique / Confidentielle » sous le nom
  function onbItem(box, act, list) {
    box.innerHTML = ''; box.className = 'onbFiche onbFicheRolled'; box._create = null; box._actId = act.id;
    var row = document.createElement('button'); row.type = 'button'; row.className = 'onbAddedRow';
    var dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = act.color;
    var tx = document.createElement('span'); tx.className = 'onbAddedName';
    var nm = document.createElement('b'); nm.textContent = act.name; var sub = document.createElement('small'); sub.textContent = onbSubtitle(act); tx.appendChild(nm); if (sub.textContent) tx.appendChild(sub);
    var pen = document.createElement('span'); pen.className = 'historyRowIconBtn activityEditPen onbAddedPen'; pen.setAttribute('aria-hidden', 'true'); pen.innerHTML = TMT.ui.editIcon(); // même icône et même classes que la ligne de Réglages
    row.appendChild(dot); row.appendChild(tx); row.appendChild(pen); box.appendChild(row);
    row.addEventListener('click', function () {
      onbRollAll();
      refreshActivities().then(function (l2) {
        var fresh = (l2 || []).filter(function (z) { return z.id === act.id; })[0] || act;
        box.innerHTML = ''; box.className = 'onbFiche'; box._actId = act.id;
        var roll = function (u) { onbItem(box, u || fresh, l2); };
        buildActivityEditBubble(box, fresh, l2, { arrival: true, onCancel: function () { roll(); }, onSaved: function (u) { roll(u); } });
      });
    });
  }
  function onbRollAll() { // « Ajouter une activité » enregistre et enroule celle qui est ouverte
    Array.prototype.slice.call(document.querySelectorAll('.onbDraft')).forEach(function (b) { var n = b.querySelector('.onbDraftName'); if (n && !n.value.trim()) { if (b._actId) { var rid = b._actId; onbActIds = onbActIds.filter(function (x) { return x !== rid; }); api('DELETE', '/api/activities/' + rid, { userId: profile.id }).catch(function () { /* dernière activité : gardée */ }); } b.remove(); } }); // un brouillon sans nom disparaît (et son activité provisoire)
    var drafts = Array.prototype.slice.call(document.querySelectorAll('.onbDraft'));
    return Promise.all(drafts.map(function (b) { return b._create ? b._create() : Promise.resolve(true); })).then(function () {
      return Promise.all(Array.prototype.map.call(document.querySelectorAll('.onbDraft .onbParams, .onbFiche:not(.onbFicheRolled)'), function (p) { var h = p.querySelector('.activityEditBubble') || p; return h._flush ? h._flush().catch(function (err) { showMsg($('onbMsg'), err.message); }) : Promise.resolve(); }));
    }).then(function () {
      var open = Array.prototype.slice.call(document.querySelectorAll('.onbDraft, .onbFiche:not(.onbFicheRolled)')).filter(function (b) { return b._actId; });
      return refreshActivities().then(function (l) { open.forEach(function (b) { var act = (l || []).filter(function (z) { return z.id === b._actId; })[0]; if (act) onbItem(b, act, l); }); onbSyncAdd(); });
    });
  }
  function onbSyncAdd() { $('onbAddActivity').classList.toggle('hidden', !!document.querySelector('.onbDraftFramed')); } // le bouton « Ajouter » devient le cadre de la nouvelle activité, et revient à l'enregistrement
  // La première activité (guidée) : le nom avec sa pastille, les couleurs dessous, puis les paramètres sous une phrase ; les suivantes : mêmes champs, sans les phrases.
  function onbAddDraft(guided, first) {
    if (document.querySelector('.onbDraftName')) { document.querySelector('.onbDraftName').focus(); return; }
    var box = document.createElement('div'); box.className = 'onbDraft' + (first ? '' : ' onbDraftFramed'); // première activité : sans cadre ni Enregistrer (elle s'enregistre seule) ; les suivantes : cadre pointillé + Enregistrer
    var line = document.createElement('div'); line.className = 'activityRowHeader activityEditNameLine';
    var dot = document.createElement('button'); dot.type = 'button'; dot.className = 'activityColorDot'; dot.style.background = onbNewActivityColor; dot.setAttribute('aria-label', t('Changer la couleur'));
    var inp = document.createElement('input'); inp.type = 'text'; inp.className = guided ? 'spIn onbDraftName' : 'onbDraftName'; // première activité : même champ d'écriture que tout le parcours (.spIn) inp.maxLength = 60; inp.autocomplete = 'off'; inp.placeholder = t("Nom de l'activité") || "Nom de l'activité";
    var sw = document.createElement('div'); sw.className = 'colorSwatches'; if (!guided) sw.classList.add('hidden');
    var params = document.createElement('div'); params.className = 'onbParams';
    var made = null, busy = false, lastName = '';
    inp.placeholder = t("Nom de l'activité");
    renderColorSwatches(sw, onbNewActivityColor, function (c) {
      onbNewActivityColor = c; dot.style.background = c;
      if (!guided) { sw.classList.add('hidden'); inp.classList.remove('hidden'); line.classList.remove('colorOpen'); }
      if (made) api('PUT', '/api/activities/' + made.id, { userId: profile.id, color: c }).then(function () { made.color = c; refreshActivities(); }).catch(function (err) { showMsg($('onbMsg'), err.message); });
    }, true); // même format de couleurs (compact, comme Réglages) pour toutes les activités de l'arrivée
    sw.classList.add('hidden'); // renderColorSwatches écrase className : « hidden » après l'appel, comme en Réglages
    // Première activité : pas de pastille, les couleurs sont dessous. Les suivantes : comme en Réglages, la pastille à gauche déroule les couleurs.
    if (!guided) {
      line.appendChild(dot);
      dot.addEventListener('click', function (ev) { ev.stopPropagation(); var open = sw.classList.toggle('hidden') === false; inp.classList.toggle('hidden', open); line.classList.toggle('colorOpen', open); });
    }
    if (guided) { box.classList.add('onbDraftGuided'); box.appendChild(inp); box.appendChild(sw); box.appendChild(params); } else { line.appendChild(inp); line.appendChild(sw); box.appendChild(line); box.appendChild(params); } // comme la ligne d'une activité en Réglages : les couleurs prennent la place du nom, dans la même ligne
    var saveBtn = document.createElement('button'); saveBtn.type = 'button'; saveBtn.className = 'cmpBtn onbDraftSave'; saveBtn.textContent = t('Enregistrer'); if (!first) box.appendChild(saveBtn);
    saveBtn.addEventListener('click', function () { if (!inp.value.trim()) { inp.focus(); return; } onbRollAll(); });
    function create() {
      var name = inp.value.trim(); if (busy) return Promise.resolve(!!made);
      if (made) { if (name && name !== lastName) { lastName = name; return api('PUT', '/api/activities/' + made.id, { userId: profile.id, name: name }).then(function () { made.name = name; return true; }).catch(function (err) { showMsg($('onbMsg'), err.message); return true; }); } return Promise.resolve(true); }
      busy = true; // créée tout de suite sous un nom provisoire : les paramètres sont cliquables avant d'avoir écrit le titre
      return api('POST', '/api/activities', { name: name || t('Nouvelle activité'), color: onbNewActivityColor, userId: profile.id }).then(function (m) {
        made = m; lastName = name; onbActIds.push(m.id); box._actId = m.id; busy = false;
        return refreshActivities().then(function (list) {
          var act = (list || []).filter(function (z) { return z.id === m.id; })[0] || m; made = act;
          params.innerHTML = '';
          buildActivityEditBubble(params, act, list, { noCancel: true, noName: true, titles: !!guided });
          onbNextColor(); onbActSync(); return true;
        });
      }).catch(function (err) { busy = false; showMsg($('onbMsg'), err.message); return false; });
    }
    box._create = create;
    inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } });
    inp.addEventListener('blur', function () { setTimeout(function () { if (inp.isConnected && inp.value.trim() && !line.classList.contains('colorOpen')) create(); }, 150); });
    inp.addEventListener('input', onbActSync);
    $('onbAddedActs').appendChild(box); try { inp.focus(); } catch (ex) { /* rien */ }
    onbActSync(); onbSyncAdd();
    create();
  }
  $('onbAddActivity').addEventListener('click', function () {
    var d = document.querySelector('.onbDraft');
    if (d && d.classList.contains('onbDraftFramed')) { d.querySelector('.onbDraftName').focus(); return; }
    onbRollAll().then(function () { onbAddDraft(false); });
  });
  function showOnboardingActivitiesStep() {
    ['onbExisting', 'onbPinStep'].forEach(function (id) { $(id).classList.add('hidden'); });
    $('onbActivities').classList.remove('hidden');
    $('onbMsg').textContent = '';
    $('onbAddedActs').innerHTML = ''; onbActIds = [];
    refreshActivities().then(function (list) { // reprise : les activités déjà créées gardent leur fiche
      (list || []).filter(function (z) { return z.isOwner; }).forEach(function (act) { var box = document.createElement('div'); $('onbAddedActs').appendChild(box); onbActIds.push(act.id); onbItem(box, act, list); });
      onbNextColor(); if (!onbActIds.length) onbAddDraft(false, true); onbActSync(); onbSyncAdd();
    });
  }
  $('onbNewActivitySave').addEventListener('click', function () {
    if (faceWanted()) { faceWantedClear(); faceIdAfterArrival(); } // dans la pile du geste (aucun await avant) ; ne bloque pas la sortie de l'arrivée
    $('onbNewActivitySave').disabled = true;
    var d = document.querySelector('.onbDraft');
    onbRollAll().then(function () {
      if (!onbActIds.length) { $('onbNewActivitySave').disabled = false; return; }
      onbFinish(); showApp();
    });
  });

  // Liens « J'ai déjà un profil » et « Créer un nouveau profil » retirés (10 déc. 2026) : un seul chemin, le courriel + code de la feuille de l'accueil.

  // Identité complète (nom de famille, téléphone, email) demandée dès la
  // création du profil, en plus du prénom/pseudo (29 août 2026, demande
  // d'Emilien) — même validation légère de format que côté serveur (voir
  // EMAIL_RE/PHONE_RE dans server/routes/profile.js), le serveur revalide de
  // toute façon en dernier recours.
  // Contrôles de saisie : règle unique dans public/js/saisie.js (objet Saisie), partagée avec le serveur.
  var MSG_EMAIL = 'Indiquez une adresse courriel valide (ex. nom@domaine.com).';
  var MSG_PHONE = 'Indiquez un numéro de téléphone avec au moins 7 chiffres.';
  // Message d'erreur sous le champ : rouge du système, amené à l'écran (jamais caché sous la barre Enregistrer fixe).
  function showMsg(el, text, isError) {
    if (isError === undefined) isError = true;
    el.textContent = text; el.style.color = isError ? 'var(--danger)' : '';
    if (text && isError && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // Courriel + code : UNE seule interface, la feuille de l'accueil (index.html, #bsSheet : 6 cases, puis « Bienvenue {nom}. » avec le mot de passe si la double vérification est active).
  // Tout chemin qui demandait le courriel ou le code (session perdue, profil mémorisé sans session) l'ouvre par window.bsCodeOpen.
  function askEmailCode(email) {
    if (window.bsCodeOpen && window.bsCodeOpen(email)) { showOnboarding(); return; }
    clearProfile(); location.reload(); // accueil déjà effacé (utilisation en cours) : retour à « Commencer », aucune donnée supprimée
  }
  function onbAfterAuth(p) {
    if (p.onboardingStep) onbResume(p.onboardingStep);
    else if (p.phoneVerified === false) onbPhoneOnlyStart(); // compte ancien sans numéro vérifié : une étape unique « Vérifiez votre numéro », sans contournement
    else proceedAfterProfile();
  }

  // ----- Parcours d'arrivée d'un nouveau compte : profil -> détails -> connexion d'IA -> activités (étape gardée côté serveur : reprise après une sortie) -----
  var ONB_PROFILE_TYPES = [['affaires', 'Affaires'], ['art', 'Art'], ['carriere', 'Carrière'], ['etudes', 'Études'], ['famille', 'Famille'], ['sante', 'Santé'], ['autre', 'Autre']]; // un mot chacun, ordre alphabétique, « Autre » en dernier (12 déc. 2026)
  var ONB_BIZ_TYPES = [['entreprise', 'Entreprise'], ['independant', 'Indépendant'], ['autre', 'Autre']]; // statut d'« Affaires »
  var onbProfileType = '';
  var onbAiHome = null;
  function onbStepSave(body) {
    return api('PUT', '/api/profile/onboarding', body).then(function (r) {
      profile.onboardingStep = r.onboardingStep; profile.accountType = r.accountType; profile.profileType = r.profileType; profile.profileDetail = r.profileDetail;
      if (r.name) { profile.name = r.name; profile.lastName = r.lastName; }
      saveProfile(profile);
      return r;
    });
  }
  var onbDraft = { type: '', detail: '', name: '', last: '', company: '', domain: '', address: '', phone: '' }; // réponses déjà saisies de l'arrivée : restaurées quand on revient en arrière par la ✕ (11 déc. 2026)
  window.bsArrivalWanted = function () { return !!(profile && (profile.onboardingStep || profile.phoneVerified === false)); }; // le fond de l'accueil reste sous les feuilles de l'arrivée (index.html, removeSplash)
  var onbCurStep = null; // étape affichée du parcours d'arrivée (pour le balayage « étape précédente »)
  // Transition entre les écrans d'arrivée (13 déc. 2026, remplace la page qui glissait par-dessus) : la coquille et le fond ne bougent pas ; seul le contenu change.
  // Avant : boutons et champs sortent vers la gauche (retour : vers la droite) pendant que ceux du nouvel écran entrent depuis la droite (retour : depuis la gauche), léger fondu ; le titre « roule » (l'ancien monte et sort, le nouveau arrive du bas). ~320 ms. Sans animation si prefers-reduced-motion.
  function onbSheetVisible() { return ['onbSteps', 'onbActivities'].map($).filter(function (e) { return e && !e.classList.contains('hidden'); })[0] || null; }
  function onbParts(sheet, steps) { // éléments animés d'une feuille : enfants visibles du panneau actif (ou de la feuille Activités), sans la ✕
    var host = sheet;
    if (steps) { host = [].filter.call(sheet.children, function (c) { return /Step$/.test(c.id || '') && !c.classList.contains('hidden'); })[0]; if (!host) return []; }
    return [].filter.call(host.children, function (c) { return !c.classList.contains('hidden') && !c.classList.contains('cmpClose') && !c.classList.contains('cmpSheetUp') && !c.classList.contains('cmpSheetUpOv'); });
  }
  function onbSlide(dir, change) {
    var sheet = onbSheetVisible(), reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!sheet || !sheet.animate || reduce) { change(); return; }
    var fwd = dir !== 'back', ease = 'cubic-bezier(.22, .61, .36, 1)', dx = fwd ? 36 : -36;
    var ghost = sheet.cloneNode(true); // copie de l'écran quitté : seul son contenu s'anime, par-dessus le nouveau
    var isSteps = sheet.id === 'onbSteps', outs = onbParts(ghost, isSteps); // AVANT de retirer les identifiants : onbParts repère l'étape visible par son id (sinon la page quittée ne glisse pas et reste figée sous la nouvelle)
    ghost.setAttribute('inert', ''); ghost.setAttribute('aria-hidden', 'true'); // les identifiants de la copie restent : les règles CSS en #onbSteps (titre violet, police) s'y appliquent encore, sinon le titre devient blanc et change de format ; l'original est avant dans la page, donc c'est lui que $() trouve
    ghost.style.cssText = 'background:none;-webkit-backdrop-filter:none;backdrop-filter:none;box-shadow:none;pointer-events:none;z-index:3;animation:none;overflow:hidden';
    [].forEach.call(ghost.querySelectorAll('.cmpClose'), function (n) { n.style.display = 'none'; });
    var top = sheet.scrollTop;
    sheet.parentNode.insertBefore(ghost, sheet.nextSibling);
    ghost.scrollTop = top;
    change();
    var cur = onbSheetVisible(), ins = cur ? onbParts(cur, cur.id === 'onbSteps') : [];
    function roll(el, from, to, delay, dur) { try { return el.animate([{ translate: from[0], opacity: from[1] }, { translate: to[0], opacity: to[1] }], { duration: dur, delay: delay, easing: ease, fill: 'backwards' }); } catch (e) { return null; } }
    // 13 déc. 2026 (Émilien) : défilement continu comme un balayage — la page quittée glisse vers la gauche (retour : vers la droite) pendant que la nouvelle entre de l'autre côté, les deux ensemble, même durée. Le titre ne bouge pas : l'ancien reste jusqu'à la fin du glissement, le nouveau apparaît dès que la page est en place.
    var W = Math.round(sheet.clientWidth || window.innerWidth || 390), D = 380, sx = sheet.style.overflowX;
    sheet.style.overflowX = 'hidden'; ghost.style.overflowX = 'hidden';
    var sgn = fwd ? 1 : -1;
    outs.forEach(function (el) { var lead = el.classList.contains('lead'); if (lead) roll(el, ['0 0', 1], ['0 0', 1], 0, D); else roll(el, ['0 0', 1], [(-sgn * W) + 'px 0', 1], 0, D); el.style.opacity = lead ? '1' : '0'; if (lead) setTimeout(function () { el.style.opacity = '0'; }, D); });
    ins.forEach(function (el) { var lead = el.classList.contains('lead'); if (lead) roll(el, ['0 0', 0], ['0 0', 1], D, 1); else roll(el, [(sgn * W) + 'px 0', 1], ['0 0', 1], 0, D); });
    setTimeout(function () { sheet.style.overflowX = sx; }, D + 160);
    setTimeout(function () { if (ghost.parentNode) ghost.parentNode.removeChild(ghost); }, D + 60);
  }
  // Feuilles montantes de Profil : « Autre » (texte) et « Affaires » (statut). Aucune translation de la page.
  function onbSheetOpen(id) {
    ['onbSheetOther', 'onbSheetBiz', 'onbSheetPhone'].forEach(function (x) { var e = $(x); e.classList.toggle('open', x === id); if (x === id) e.removeAttribute('inert'); else e.setAttribute('inert', ''); });
    var st = $('onbSteps'); st.scrollTop = 0; st.style.overflowY = 'hidden'; // la page derrière ne bouge pas tant qu'une fenêtre est ouverte (sinon elle défile et cache les champs)
    $('onbSheetOv').classList.add('open');
    if (id === 'onbSheetOther') {
      $('onbOtherText').value = onbDraft.detail && onbDraft.type === 'autre' ? onbDraft.detail : '';
      $('onbOtherGo').disabled = !$('onbOtherText').value.trim();
      setTimeout(function () { try { $('onbOtherText').focus(); } catch (e) { /* rien */ } }, 350);
    }
    if (id === 'onbSheetPhone') setTimeout(function () { try { $('onbPhoneCode').focus({ preventScroll: true }); } catch (e) { /* rien */ } }, 350); // sans défilement : sinon la page derrière glisse et la feuille monte trop haut
  }
  function onbSheetClose() {
    if ($('onbSheetPhone').classList.contains('open')) onbDetailSync(); // fenêtre du code fermée : le bouton Continuer redevient actif
    ['onbSheetOther', 'onbSheetBiz', 'onbSheetPhone'].forEach(function (x) { var e = $(x); e.classList.remove('open', 'bsKbOn'); e.style.removeProperty('--bsKb'); e.setAttribute('inert', ''); });
    $('onbSheetOv').classList.remove('open'); $('onbSteps').style.overflowY = '';
    try { if (document.activeElement) document.activeElement.blur(); } catch (e) { /* rien */ }
  }
  $('onbSteps').addEventListener('scroll', function () { if (this.scrollTop && $('onbSheetOv').classList.contains('open')) this.scrollTop = 0; }); // filet : fenêtre ouverte = page derrière immobile
  function onbKb(h) { ['onbSheetOther', 'onbSheetBiz', 'onbSheetPhone'].forEach(function (x) { var e = $(x); e.style.setProperty('--bsKb', (h > 0 ? Math.round(h) : 0) + 'px'); e.classList.toggle('bsKbOn', h > 0); }); }
  window.addEventListener('keyboardWillShow', function (e) { onbKb(e && e.keyboardHeight); });
  window.addEventListener('keyboardWillHide', function () { onbKb(0); });
  function onbShowStepPanel(id) {
    ['onbExisting', 'onbPinStep', 'onbActivities'].forEach(function (x) { $(x).classList.add('hidden'); });
    $('onbSteps').classList.remove('hidden');
    ['onbProfileStep', 'onbDetailStep', 'onbFaceStep', 'onbAiStep'].forEach(function (x) { $(x).classList.toggle('hidden', x !== id); });
    $('onbMsg').textContent = '';
    spReqPaint(); window.requestAnimationFrame(spReqPaint); setTimeout(spReqPaint, 300); // astérisque toujours collé à la fin de l'invite, jamais au début
    if (id !== 'onbAiStep' && onbAiHome) { onbAiHome.appendChild($('aiConnectBox')); }
  }
  // Face ID (13 déc. 2026) : étape sautée (enregistrée côté serveur sans rien afficher) quand l'appareil n'a pas de biométrie (ordinateur) ; résultat gardé pour tout le parcours.
  var onbFaceOk = null;
  function onbFaceProbe() {
    return Promise.resolve(false); // 14 déc. 2026 (Émilien) : Face ID n'est plus une étape de ce parcours ; il vient juste après la création du mot de passe (feuille d'accueil, vue bsFaceView)
    if (onbFaceOk !== null) return Promise.resolve(onbFaceOk);
    if (!(window.TMT && TMT.lock && TMT.lock.faceIdProbe)) return Promise.resolve(false);
    return TMT.lock.faceIdProbe().then(function (ok) { onbFaceOk = !!ok; return onbFaceOk; }, function () { return false; });
  }
  // Astérisque des champs obligatoires (css/composants.css, .spReqWrap) : le span reprend le texte de l'invite (ou de l'option vide) pour se coller à sa fin.
  function spReqPaint() {
    [].forEach.call(document.querySelectorAll('.spReqWrap'), function (w) {
      var f = w.querySelector('.spIn'), i = w.querySelector('.spReq i');
      if (f && i) i.textContent = f.tagName === 'SELECT' ? ((f.options[0] && f.options[0].textContent) || '') : (f.placeholder || '');
    });
  }
  function onbResume(step, dir) {
    if (step !== 'faceid') { onbResumeInner(step, dir); return; }
    onbFaceProbe().then(function (ok) {
      if (ok) { onbResumeInner('faceid', dir); return; }
      onbStepSave({ step: 'faceid' }).catch(function () {}).then(function () { onbResumeInner('ia', dir); });
    });
  }
  function onbResumeInner(step, dir) {
    if (step === 'profil' && onbNeedsPwd(profile) && window.bsPwdOpen && window.bsPwdOpen()) return; // reprise : le mot de passe d'abord (feuille de l'ouverture)
    showOnboarding();
    if (onbDraft.id !== profile.id) onbDraft = { id: profile.id, type: '', detail: '', name: '', last: '', company: '', domain: '', address: '', phone: '' }; // autre compte : aucune réponse reprise
    onbCurStep = step === 'profil' || step === 'details' || step === 'faceid' || step === 'ia' ? step : 'activites';
    if (dir) onbSlide(dir, function () { onbResumeShow(step); }); else onbResumeShow(step);
  }
  function onbResumeShow(step) {
    onbSheetClose();
    if (step === 'profil') {
      onbShowStepPanel('onbProfileStep');
      var box = $('onbProfileChoices'); box.textContent = '';
      onbProfileType = onbDraft.type; // le consentement est donné à l'étape du mot de passe (courriel, Apple et Google) ; le serveur le vérifie
      ONB_PROFILE_TYPES.forEach(function (o) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'cmpChoice' + (onbProfileType === o[0] ? ' on' : ''); b.setAttribute('data-type', o[0]); b.textContent = t(o[1]);
        // Toucher un choix : page suivante tout de suite ; « Affaires » et « Autre » ouvrent d'abord une feuille sur la même page.
        b.addEventListener('click', function () {
          onbProfileType = o[0]; onbDraft.type = o[0];
          box.querySelectorAll('.cmpChoice').forEach(function (x) { x.classList.toggle('on', x === b); });
          if (o[0] === 'affaires') { onbSheetOpen('onbSheetBiz'); return; }
          if (o[0] === 'autre') { onbSheetOpen('onbSheetOther'); return; }
          onbProfileGo(o[0], '');
        });
        box.appendChild(b);
      });
    } else if (step === 'details') {
      var company = onbIsCompany(); // « Affaires » > « Entreprise » : le compte reste individuel ; entreprise = nom de l'entreprise + domaine en plus (12 déc. 2026)
      onbShowStepPanel('onbDetailStep');
      onbPhoneOnly = false; onbDetailMode(false);
      $('onbDetailLead').textContent = t('Identité'); // titre de la page Détails (individu et entreprise, 13 déc. 2026)
      $('onbDetailName').placeholder = t('Prénom'); $('onbDetailLast').placeholder = t('Nom'); $('onbDetailAddress').placeholder = t('Adresse (facultatif)'); $('onbDetailAddress').value = onbDraft.address;
      $('onbDetailCompany').placeholder = t("Nom légal de l'entreprise");
      var dom = $('onbDetailDomain'); dom.setAttribute('aria-label', t('Domaine'));
      Array.prototype.forEach.call(dom.options, function (o) { if (!o.hasAttribute('data-fr')) o.setAttribute('data-fr', o.textContent); o.textContent = t(o.getAttribute('data-fr')); });
      $('onbDetailName').value = onbDraft.name; $('onbDetailLast').value = onbDraft.last; $('onbDetailCompany').value = onbDraft.company; dom.value = onbDraft.domain;
      onbCcInit(); $('onbDetailPhone').value = onbDraft.phone;
      onbDetailSync(); spReqPaint();
    } else if (step === 'faceid') {
      onbShowStepPanel('onbFaceStep');
      var ua = navigator.userAgent || '', android = window.TMT_NATIVE_SHELL === 'android' || /Android/.test(ua);
      $('onbFaceLead').textContent = t(android ? 'Voulez-vous configurer le verrouillage de votre appareil pour les prochaines utilisations ?' : 'Voulez-vous configurer votre Face ID pour les prochaines utilisations ?');
      $('onbFaceYes').disabled = false; $('onbFaceLater').disabled = false;
    } else if (step === 'ia') {
      onbShowStepPanel('onbAiStep');
      var ai = $('aiConnectBox');
      if (!onbAiHome) onbAiHome = ai.parentNode;
      $('onbAiHost').appendChild(ai);
      ai.dispatchEvent(new Event('tmt:show')); // « Connecter mon IA » (js/connexion-ia.js) se dessine et lit son état
    } else {
      onbGoActivities();
    }
  }
  // Écran Face ID : un toucher = écran suivant. « Oui » lance la vraie configuration (annulée ou échouée : rien d'enregistré, activable dans Réglages) ; « Passer » n'a aucun effet (même bouton que Mon IA).
  function onbFaceNext() {
    $('onbFaceYes').disabled = true; $('onbFaceLater').disabled = true;
    onbStepSave({ step: 'faceid' }).then(function () { onbResume('ia', 'fwd'); })
      .catch(function (err) { showMsg($('onbMsg'), err.message); $('onbFaceYes').disabled = false; $('onbFaceLater').disabled = false; });
  }
  $('onbFaceYes').addEventListener('click', function () {
    $('onbFaceYes').disabled = true; $('onbFaceLater').disabled = true;
    (TMT.lock && TMT.lock.faceIdAccept ? TMT.lock.faceIdAccept() : Promise.resolve(false)).catch(function () {}).then(onbFaceNext);
  });
  $('onbFaceLater').addEventListener('click', onbFaceNext);
  function onbGoActivities() {
    onbCurStep = 'activites';
    if (onbAiHome) onbAiHome.appendChild($('aiConnectBox'));
    $('onbSteps').classList.add('hidden');
    proceedAfterProfile(true);
  }
  function onbFinish() {
    if (!profile || !profile.onboardingStep) return;
    onbStepSave({ step: 'activites' }).catch(function () {});
  }
  var onbProfileBusy = false;
  function onbProfileGo(type, detail) {
    if (onbProfileBusy) return; onbProfileBusy = true;
    onbDraft.detail = detail || '';
    onbStepSave({ step: 'profil', profileType: type, profileDetail: detail || undefined })
      .then(function () { onbSheetClose(); onbResume('details', 'fwd'); })
      .catch(function (err) { onbSheetClose(); showMsg($('onbMsg'), err.message); })
      .then(function () { onbProfileBusy = false; });
  }
  $('onbOtherText').addEventListener('input', function () { $('onbOtherGo').disabled = !$('onbOtherText').value.trim(); });
  $('onbOtherText').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('onbOtherGo').click(); } });
  $('onbOtherGo').addEventListener('click', function () { var v = $('onbOtherText').value.trim(); if (v) onbProfileGo('autre', v); });
  $('onbSheetOtherClose').addEventListener('click', onbSheetClose);
  $('onbSheetBizClose').addEventListener('click', onbSheetClose);
  $('onbSheetPhoneClose').addEventListener('click', onbSheetClose);
  $('onbSheetOv').addEventListener('click', onbSheetClose);
  ONB_BIZ_TYPES.forEach(function (o) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'cmpChoice'; b.setAttribute('data-biz', o[0]); b.textContent = t(o[1]);
    b.addEventListener('click', function () { onbProfileGo('affaires', o[0]); });
    $('onbBizChoices').appendChild(b);
  });
  // Détails : prénom (ou entreprise) + numéro de téléphone OBLIGATOIRE, confirmé par un code reçu par texto (11 déc. 2026). Le numéro vérifié sert à refaire un mot de passe oublié.
  // onbPhoneOnly : compte ancien sans numéro vérifié, étape unique « Vérifiez votre numéro » (ni prénom ni suite du parcours).
  var onbPhoneOnly = false, onbPhoneTyped = '', onbResendTimer = null, onbResendAt = 0;
  function onbNeedsPhone() { return !profile.phoneVerified; }
  // Pays du téléphone (14 déc. 2026, Émilien) : drapeau + indicatif à gauche du numéro. Noms par Intl.DisplayNames, drapeaux par les lettres du pays ; défaut = région de la langue de l'appareil, sinon Canada.
  var ONB_CC = 'AF93,AL355,DZ213,AS1,AD376,AO244,AI1,AG1,AR54,AM374,AW297,AU61,AT43,AZ994,BS1,BH973,BD880,BB1,BY375,BE32,BZ501,BJ229,BM1,BT975,BO591,BA387,BW267,BR55,VG1,BN673,BG359,BF226,BI257,KH855,CM237,CA1,CV238,KY1,CF236,TD235,CL56,CN86,CO57,KM269,CG242,CD243,CK682,CR506,CI225,HR385,CU53,CW599,CY357,CZ420,DK45,DJ253,DM1,DO1,EC593,EG20,SV503,GQ240,ER291,EE372,SZ268,ET251,FK500,FO298,FJ679,FI358,FR33,GF594,PF689,GA241,GM220,GE995,DE49,GH233,GI350,GR30,GL299,GD1,GP590,GU1,GT502,GN224,GW245,GY592,HT509,HN504,HK852,HU36,IS354,IN91,ID62,IR98,IQ964,IE353,IL972,IT39,JM1,JP81,JO962,KZ7,KE254,KI686,XK383,KW965,KG996,LA856,LV371,LB961,LS266,LR231,LY218,LI423,LT370,LU352,MO853,MG261,MW265,MY60,MV960,ML223,MT356,MH692,MQ596,MR222,MU230,YT262,MX52,FM691,MD373,MC377,MN976,ME382,MS1,MA212,MZ258,MM95,NA264,NR674,NP977,NL31,NC687,NZ64,NI505,NE227,NG234,NU683,KP850,MK389,MP1,NO47,OM968,PK92,PW680,PS970,PA507,PG675,PY595,PE51,PH63,PL48,PT351,PR1,QA974,RE262,RO40,RU7,RW250,WS685,SM378,ST239,SA966,SN221,RS381,SC248,SL232,SG65,SX1,SK421,SI386,SB677,SO252,ZA27,KR82,SS211,ES34,LK94,BL590,SH290,KN1,LC1,MF590,PM508,VC1,SD249,SR597,SE46,CH41,SY963,TW886,TJ992,TZ255,TH66,TL670,TG228,TK690,TO676,TT1,TN216,TR90,TM993,TC1,TV688,UG256,UA380,AE971,GB44,US1,UY598,VI1,UZ998,VU678,VA39,VE58,VN84,WF681,YE967,ZM260,ZW263';
  function onbCcFlag(iso) { return String.fromCodePoint(0x1F1E6 + iso.charCodeAt(0) - 65, 0x1F1E6 + iso.charCodeAt(1) - 65); }
  var onbCc = null; // pays choisi : { iso, code }
  function onbCcPaint() { if (onbCc) $('onbDetailCcLabel').innerHTML = '<span>' + onbCcFlag(onbCc.iso) + ' +' + onbCc.code + '</span><span aria-hidden="true">▾</span>'; }
  function onbCcPick(iso) {
    var rows = $('onbCcList').children, hit = null;
    Array.prototype.forEach.call(rows, function (r) { var on = r.getAttribute('data-iso') === iso; r.classList.toggle('active', on); if (on) hit = r; });
    if (hit) onbCc = { iso: iso, code: hit.getAttribute('data-code') };
    onbDraft.cc = iso; onbCcPaint();
  }
  function onbCcMenu(open) { // menu déroulant du pays : un toucher sur l'étiquette l'ouvre/le ferme ; il s'ouvre sur le pays choisi
    var m = $('onbCcList'); if (open === undefined) open = m.classList.contains('hidden');
    m.classList.toggle('hidden', !open); $('onbDetailCcLabel').setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { var cur = m.querySelector('.active'); if (cur) m.scrollTop = Math.max(0, cur.offsetTop - 96); }
  }
  function onbCcInit() {
    var box = $('onbCcList'); if (box.children.length) return;
    var nm; try { nm = new Intl.DisplayNames([document.documentElement.lang || 'fr'], { type: 'region' }); } catch (e) { nm = null; }
    var list = ONB_CC.split(',').map(function (x) { var iso = x.slice(0, 2); return { iso: iso, code: x.slice(2), name: (nm && nm.of(iso)) || iso }; });
    list.sort(function (p, q) { return p.name.localeCompare(q.name, 'fr'); });
    list.forEach(function (c) {
      var r = document.createElement('button'); r.type = 'button'; r.className = 'statsPeriodMenuItem spCcRow'; r.setAttribute('data-iso', c.iso); r.setAttribute('data-code', c.code);
      r.innerHTML = '<span aria-hidden="true">' + onbCcFlag(c.iso) + '</span><span class="spCcName"></span><span class="spCcCode">+' + c.code + '</span>';
      r.querySelector('.spCcName').textContent = c.name;
      r.addEventListener('click', function () { onbCcPick(c.iso); onbCcMenu(false); onbDetailSync(); });
      box.appendChild(r);
    });
    var reg = ((navigator.language || '').split('-')[1] || '').toUpperCase(); if (!box.querySelector('[data-iso="' + reg + '"]')) reg = 'CA';
    onbCcPick(onbDraft.cc || reg);
  }
  // Numéro complet au format international : « + » ou « 00 » tapé = tel quel ; sinon indicatif du pays choisi + numéro (0 d'appel retiré hors Amérique du Nord).
  function onbPhoneE164() {
    var raw = $('onbDetailPhone').value.trim(); if (!raw || !window.Saisie) return '';
    if (/^(\+|00)/.test(raw)) return Saisie.toE164(raw);
    var code = onbCc ? onbCc.code : '1', d = raw.replace(/\D/g, '');
    if (code === '1') { if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1); } else d = d.replace(/^0+/, '');
    return d ? Saisie.toE164('+' + code + d) : '';
  }
  function onbIsCompany() { return (profile.profileType === 'affaires' && profile.profileDetail === 'entreprise'); }
  function onbDetailMode(code) { // code : true = les 6 cases ; false = le formulaire
    var needPhone = onbNeedsPhone();
    $('onbDetailName').classList.toggle('hidden', code || onbPhoneOnly);
    $('onbDetailLast').classList.toggle('hidden', code || onbPhoneOnly);
    $('onbDetailAddress').classList.toggle('hidden', code || onbPhoneOnly);
    var co = onbIsCompany() && !onbPhoneOnly; // entreprise : deux sections (entreprise + adresse, puis responsable sans adresse) ; individu : liste simple, adresse en dernier
    $('onbDetailSecCo').classList.toggle('hidden', code || !co);
    $('onbDetailSecResp').classList.toggle('hidden', code || !co);
    if (co) $('onbDetailSecResp').parentNode.insertBefore($('onbDetailAddress'), $('onbDetailSecResp')); else $('onbDetailNext').parentNode.insertBefore($('onbDetailAddress'), $('onbDetailNext'));
    $('onbDetailCompany').classList.toggle('hidden', code || onbPhoneOnly || !onbIsCompany());
    $('onbDetailDomain').classList.toggle('hidden', code || onbPhoneOnly || !onbIsCompany());
    $('onbDetailPhone').classList.toggle('hidden', code || !needPhone); $('onbDetailPhoneRow').classList.toggle('hidden', code || !needPhone);
    $('onbDetailNext').classList.toggle('hidden', code);
    if (onbPhoneOnly) $('onbDetailLead').textContent = t('Cellulaire');
  }
  function onbDetailSync() {
    var okName = onbPhoneOnly || (!!$('onbDetailName').value.trim() && !!$('onbDetailLast').value.trim() && (!onbIsCompany() || (!!$('onbDetailCompany').value.trim() && !!$('onbDetailDomain').value)));
    var okPhone = !onbNeedsPhone() || !!onbPhoneE164();
    $('onbDetailNext').disabled = !(okName && okPhone);
    var phoneTyped = $('onbDetailPhone').value.trim(), phoneHint = t("Ce numéro ne semble pas valide pour le pays choisi.");
    if (onbNeedsPhone() && phoneTyped && !onbPhoneE164()) showMsg($('onbMsg'), phoneHint, false); else if ($('onbMsg').textContent === phoneHint) $('onbMsg').textContent = '';
  }
  function onbOtpPaint() { var v = $('onbPhoneCode').value, bx = $('onbPhoneOtp').children; for (var i = 0; i < 6; i++) bx[i].textContent = v.charAt(i); }
  function onbResendTick() {
    var b = $('onbPhoneResend'), n = Math.ceil((onbResendAt - Date.now()) / 1000);
    if (n > 0) { b.disabled = true; b.textContent = t('Renvoyer le code ({s} s)').replace('{s}', n); }
    else { b.disabled = false; b.textContent = t('Renvoyer le code'); if (onbResendTimer) { clearInterval(onbResendTimer); onbResendTimer = null; } }
  }
  function onbResendStart() { onbResendAt = Date.now() + 30000; if (onbResendTimer) clearInterval(onbResendTimer); onbResendTimer = setInterval(onbResendTick, 500); onbResendTick(); }
  function onbPhoneCodeOpen() {
    $('onbPhoneCode').value = ''; onbOtpPaint(); onbResendStart(); onbSheetOpen('onbSheetPhone'); // feuille montante sur la même page (14 déc. 2026)
  }
  function onbDetailAfterPhone() {
    if (onbPhoneOnly) { onbPhoneOnly = false; $('onbSteps').classList.add('hidden'); $('onbSteps').classList.remove('onbSheetLow'); proceedAfterProfile(); return Promise.resolve(); }
    return onbStepSave({ step: 'details', name: $('onbDetailName').value.trim(), lastName: $('onbDetailLast').value.trim(), address: $('onbDetailAddress').value.trim(), companyName: onbIsCompany() ? $('onbDetailCompany').value.trim() : undefined, companyDomain: onbIsCompany() ? $('onbDetailDomain').value : undefined }).then(function () { onbResume('faceid', 'fwd'); });
  }
  $('onbDetailName').addEventListener('input', function () { onbDraft.name = $('onbDetailName').value; onbDetailSync(); });
  $('onbDetailLast').addEventListener('input', function () { onbDraft.last = $('onbDetailLast').value; onbDetailSync(); });
  $('onbDetailAddress').addEventListener('input', function () { onbDraft.address = $('onbDetailAddress').value; });
  $('onbDetailCompany').addEventListener('input', function () { onbDraft.company = $('onbDetailCompany').value; onbDetailSync(); });
  $('onbDetailDomain').addEventListener('change', function () { onbDraft.domain = $('onbDetailDomain').value; onbDetailSync(); });
  $('onbDetailPhone').addEventListener('input', function () { onbDraft.phone = $('onbDetailPhone').value; onbDetailSync(); });
  $('onbDetailCcLabel').addEventListener('click', function (e) { e.stopPropagation(); onbCcMenu(); });
  document.addEventListener('click', function (e) { var m = $('onbCcList'); if (m && !m.classList.contains('hidden') && !e.target.closest('#onbCcList')) onbCcMenu(false); });
  $('onbDetailNext').addEventListener('click', function () {
    if (!onbPhoneOnly && $('onbDetailNext').disabled) return;
    $('onbDetailNext').disabled = true;
    if (onbNeedsPhone()) {
      onbPhoneTyped = onbPhoneE164();
      api('POST', '/api/profile/phone-code', { phone: onbPhoneTyped })
        .then(function () { $('onbMsg').textContent = ''; onbPhoneCodeOpen(); })
        .catch(function (err) { showMsg($('onbMsg'), err.message); $('onbDetailNext').disabled = false; });
      return;
    }
    onbDetailAfterPhone().catch(function (err) { showMsg($('onbMsg'), err.message); $('onbDetailNext').disabled = false; });
  });
  var onbPhoneBusy = false;
  $('onbPhoneCode').addEventListener('input', function () {
    var el = $('onbPhoneCode'); el.value = el.value.replace(/\D/g, '').slice(0, 6); onbOtpPaint();
    if (el.value.length !== 6 || onbPhoneBusy) return; // 6 chiffres : validé tout de suite, sans bouton
    onbPhoneBusy = true;
    api('POST', '/api/profile/phone-verify', { phone: onbPhoneTyped, code: el.value })
      .then(function (r) { profile.phoneVerified = true; profile.phone = r.phone; saveProfile(profile); $('onbMsg').textContent = ''; onbSheetClose(); return onbDetailAfterPhone(); })
      .catch(function (err) { el.value = ''; onbOtpPaint(); showMsg($('onbMsg'), err.message); try { el.focus(); } catch (e) { /* rien */ } if (err && err.status === 409) { onbSheetClose(); $('onbDetailNext').disabled = false; } })
      .then(function () { onbPhoneBusy = false; });
  });
  $('onbPhoneResend').addEventListener('click', function () {
    var b = $('onbPhoneResend'); if (b.disabled) return;
    b.disabled = true;
    api('POST', '/api/profile/phone-code', { phone: onbPhoneTyped })
      .then(function () { $('onbPhoneCode').value = ''; onbOtpPaint(); onbResendStart(); showMsg($('onbMsg'), t('Un nouveau code a été envoyé.')); })
      .catch(function (err) { showMsg($('onbMsg'), err.message); onbResendTick(); });
  });
  function onbPhoneOnlyStart() {
    // Feuille vitrée de l'accueil (numéro, puis 6 cases) : même présentation que le texto du mot de passe oublié ; le clavier y est déjà géré.
    if (window.bsPhoneVerifyStart && window.bsPhoneVerifyStart(function (r) {
      profile.phoneVerified = true; profile.phone = r.phone; saveProfile(profile);
      proceedAfterProfile();
    })) return;
    showOnboarding();
    onbPhoneOnly = true; onbCurStep = 'phone';
    onbShowStepPanel('onbDetailStep');
    $('onbSteps').classList.add('onbSheetLow'); // feuille basse sans ✕ ni flèche, montée avec le N qui descend (index.html : bsPhoneOnlyOpen)
    if (window.bsPhoneOnlyOpen) window.bsPhoneOnlyOpen();
    onbDetailMode(false);
    onbCcInit(); $('onbDetailPhone').value = '';
    onbDetailSync();
  }
  $('onbAiSkip').addEventListener('click', function () {
    $('onbAiSkip').disabled = true;
    onbStepSave({ step: 'ia' })
      .then(function () { onbSlide('fwd', onbGoActivities); })
      .catch(function (err) { showMsg($('onbMsg'), err.message); })
      .then(function () { $('onbAiSkip').disabled = false; });
  });
  // Flèche ‹ en haut à droite (exception à R13, décision d'Émilien 11 déc. 2026) : retour au début sans rien enregistrer ; en se reconnectant, le parcours reprend à la même étape.
  function onbExit() {
    var done = function () { clearProfile(); location.reload(); }; // ✕ : retour au bouton « Commencer »
    api('POST', '/api/session/logout').then(done, done);
  }
  // ✕ de l'arrivée (11 déc. 2026, R13) : UNE étape en arrière (Activités > Mon IA > Détails > Profil), sans se déconnecter, réponses conservées (onbDraft), serveur inchangé (étape monotone : une étape déjà passée ne se refait pas). Sur Profil : retour à « Commencer » en place (déconnexion locale, comme les ✕ de connexion) ; le compte existe déjà, il se reconnecte et le serveur reprend l'arrivée à l'étape non terminée.
  // Recul : le serveur redescend l'étape de reprise (quitter l'app ici = reprise à CETTE étape) ; s'il refuse, l'affichage recule quand même (aucune régression).
  var onbBackBusy = false;
  function onbGoBack(prev) {
    if (onbBackBusy) return; onbBackBusy = true;
    var go = function (target, twice) { // twice : Face ID sauté en reculant (deux étapes serveur d'un coup)
      var p = onbStepSave({ step: prev, back: true }).catch(function () {});
      if (twice) p = p.then(function () { return onbStepSave({ step: target, back: true }).catch(function () {}); });
      p.then(function () { onbBackBusy = false; onbResume(target, 'back'); });
    };
    if (prev === 'faceid') onbFaceProbe().then(function (ok) { if (ok) go('faceid'); else go('details', true); });
    else go(prev);
  }
  function onbClose() {
    // 13 déc. 2026 (Émilien) : ✕ à partir de la 2e page = retour à la page précédente (comme le balayage) ; seule la 1re page (profil) quitte vers « Commencer ».
    var ONB_PREV = { details: 'profil', faceid: 'details', ia: 'faceid', activites: 'ia' };
    if (ONB_PREV[onbCurStep]) { onbGoBack(ONB_PREV[onbCurStep]); return; }
    // 13 déc. 2026 (décision d'Émilien) : ✕ dans une étape d'arrivée = tout repart de zéro (déconnexion locale, retour à « Commencer ») ; le serveur remet le compte inachevé à zéro au prochain code courriel.
    var sp = document.getElementById('bootSplash');
    if (sp && sp.classList.contains('bsArrival') && window.bsLockExit) { $('onbSteps').classList.add('hidden'); $('onboarding').classList.add('hidden'); onbDraft = { id: '', type: '', detail: '', name: '', last: '', company: '', domain: '', address: '', phone: '' }; window.bsLockExit(); return; }
    onbExit();
  }
  $('onbStepsClose').addEventListener('click', onbClose);
  // Sortie de la feuille « Créez votre mot de passe » (✕) et du verrou (✕) : même déconnexion locale, retour au bouton « Commencer » ; aucune donnée supprimée.
  window.bsPwdExit = onbExit;
  // ✕ du verrou : même déconnexion locale, SANS rechargement (l'accueil est posé en place par index.html, le N de chargement n'est pas rejoué).
  window.bsLockLogout = function (cb) { authPending = null; var d = function () { clearProfile(); if (cb) cb(); }; api('POST', '/api/session/logout').then(d, d); };
  $('onbActivitiesBack').addEventListener('click', onbClose);
  // Balayage horizontal (≥ 60 px, plus horizontal que vertical, hors champ de saisie) = étape précédente, sans enregistrer. Première étape (profil) : sans effet.
  (function () {
    var PREV = { details: 'profil', faceid: 'details', ia: 'faceid', activites: 'ia' };
    var sx = null, sy = null;
    function start(e) {
      sx = null;
      if (e.touches.length !== 1 || (e.target.closest && e.target.closest('input, textarea, select, button, a, label, [contenteditable]'))) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    }
    function end(e) {
      if (sx == null) return;
      var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      var prev = PREV[onbCurStep];
      if (prev) onbGoBack(prev);
    }
    ['onbSteps', 'onbActivities'].forEach(function (id) {
      $(id).addEventListener('touchstart', start, { passive: true });
      $(id).addEventListener('touchend', end, { passive: true });
    });
  })();

  // ⚠️ 7 septembre 2026 (incident 2026-001) : cet écran chargeait TOUT
  // l'annuaire (`GET /api/users` sans paramètre) puis filtrait côté client —
  // c'est ce qui rendait la liste complète des membres lisible par n'importe
  // qui, sans session. Le filtrage est désormais fait PAR LE SERVEUR.
  // ⚠️ 10 septembre 2026 (chantier "Connexion / Création de compte", demande
  // directe d'Emilien) : les deux champs prénom/nom sont fusionnés en un
  // seul champ #onbSearch ("nom complet"), et la correspondance EXACTE
  // d'origine est remplacée par une recherche par SOUS-CHAÎNE façon
  // « ctrl+f » (voir `GET /users?q=` dans server/routes/profile.js). Pour
  // limiter le risque d'énumération sur cette route publique et non
  // authentifiée (compromis validé avec Emilien) : un seuil minimal de
  // caractères tapés avant que la recherche ne parte (ONB_SEARCH_MIN_LENGTH,
  // doit rester synchronisé avec USERS_SEARCH_MIN_LENGTH côté serveur), et un
  // plafond de résultats déjà appliqué côté serveur.
  // `onbSearchSeq` : garde anti-réponse-en-vol, même principe que
  // viewProfileUserId sur la page de visite. Deux frappes rapides peuvent
  // revenir dans le désordre ; seule la dernière a le droit de dessiner.
  var ONB_SEARCH_MIN_LENGTH = 3;
  var onbSearchSeq = 0;
  function loadUserListForOnboarding() {
    var q = $('onbSearch').value.trim();
    var seq = ++onbSearchSeq;
    if (q.length < ONB_SEARCH_MIN_LENGTH) { renderOnbUserList([], seq, q); return; }
    api('GET', '/api/users?q=' + encodeURIComponent(q))
      .then(function (users) { renderOnbUserList(users, seq, q); })
      .catch(function (err) {
        // 10 oct. 2026 (trame 4) : le message du serveur (limite de 20 recherches par minute) est affiché tel quel.
        if (err && err.message && seq === onbSearchSeq && !err.offline) {
          var box = $('onbUserList');
          box.innerHTML = '';
          var p = document.createElement('p');
          p.className = 'hint';
          p.textContent = err.message;
          box.appendChild(p);
          return;
        }
        renderOnbUserList([], seq, q);
      });
  }
  function renderOnbUserList(users, seq, q) {
    if (seq !== onbSearchSeq) return;
    var box = $('onbUserList');
    box.innerHTML = '';
    onbSelectUser(null);
    if (q.length < ONB_SEARCH_MIN_LENGTH) {
      box.innerHTML = '<p class="hint">' + t('Tapez au moins 3 caractères de votre nom complet pour retrouver votre profil.') + '</p>';
      return;
    }
    if (users.length === 0) {
      // Un profil qui n'a pas coché « Être trouvable à la connexion » n'apparaît jamais dans cette recherche (voir GET /api/users) : on indique la voie qui marche, la connexion par courriel (29 oct. 2026).
      var none = document.createElement('p');
      none.className = 'hint switchLink'; // switchLink : le lien prend la couleur des autres liens de l'écran
      none.appendChild(document.createTextNode(t('Aucun profil trouvé.') + ' ' + t('Vous avez choisi de ne pas être trouvable ?') + ' '));
      var viaMail = document.createElement('a');
      viaMail.href = '#';
      viaMail.textContent = t('Connectez-vous avec votre courriel.');
      viaMail.addEventListener('click', function (ev) { ev.preventDefault(); clearProfile(); location.reload(); }); // retour à l'accueil : feuille courriel + code
      none.appendChild(viaMail);
      box.appendChild(none);
      return;
    }
    users.forEach(function (u) {
      var chip = document.createElement('div');
      chip.className = 'userChip';
      // 10 septembre 2026 (Connexion / Création de compte, demande directe
      // d'Emilien, revenant sur le choix précédent qui n'affichait que
      // l'initiale du nom de famille) : le nom complet (prénom + nom de
      // famille) est affiché ici, pour distinguer sans ambiguïté les
      // homonymes. Voir la mention ajoutée aux conditions d'utilisation
      // (section recherche de profil) documentant que le nom complet d'un
      // profil peut apparaître à l'écran dès qu'une suite de 3 caractères
      // qu'il contient est tapée par un visiteur.
      var displayName = u.lastName ? (u.name + ' ' + u.lastName) : u.name;
      u.displayName = displayName;
      chip.innerHTML = '<span class="dot" style="background:' + u.color + '"></span><span>' + escapeHtml(displayName) + '</span>';
      chip.addEventListener('click', function () { onbSelectUser(u, chip); });
      box.appendChild(chip);
      // Un seul profil trouvé et nom tapé en entier : choisi d'office.
      if (users.length === 1 && fold(q) === fold(displayName)) onbSelectUser(u, chip);
    });
  }
  // Nom valide choisi : le bouton Continuer s'allume ; il ouvre l'écran du mot de passe (Face ID automatique s'il est activé sur l'appareil).
  var onbSelectedUser = null;
  function fold(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(); }
  function onbSelectUser(u, chip) {
    onbSelectedUser = u || null;
    Array.prototype.forEach.call($('onbUserList').querySelectorAll('.userChip'), function (c) { c.classList.toggle('selected', c === chip); });
    $('onbContinueBtn').disabled = !onbSelectedUser;
  }
  $('onbContinueBtn').addEventListener('click', function () { if (onbSelectedUser) showOnbPinStep(onbSelectedUser, true); });
  $('onbSearch').addEventListener('input', function () { loadUserListForOnboarding(); });

  // ----- Étape "code PIN" (récupérer un profil existant, ou lui en définir
  // un s'il n'en a pas encore — comptes créés avant cette protection) -----
  var pendingPinUser = null;

  // Mot de passe fort (26 oct. 2026) : règle unique dans public/js/saisie.js (10 caractères ou plus), le serveur reste l'autorité.
  function passwordProblem(pw) { var p = Saisie.passwordProblem(pw); return p ? t(p) : ''; }
  // Les comptes qui ont encore l'ancien code à 4 chiffres choisissent un mot de passe fort avant d'aller plus loin (le serveur bloque le reste : lib/session.js).
  var forceKnownPin = '', forceAfter = null;
  function showForcePassword(knownPin, after) {
    // Écran déjà ouvert et appel venu d'une requête de fond (le serveur répond « mot de passe à changer » à chacune) : on ne vide pas ce que la personne est en train de taper (29 oct. 2026).
    if (!$('forcePwd').classList.contains('hidden') && !knownPin && !after) return;
    forceKnownPin = knownPin || '';
    forceAfter = after || null;
    $('forcePwdCurrent').classList.toggle('hidden', !!forceKnownPin);
    $('forcePwdCurrent').value = ''; $('forcePwdNew').value = ''; $('forcePwdConfirm').value = ''; $('forcePwdMsg').textContent = '';
    $('forcePwd').classList.remove('hidden');
  }
  $('forcePwdSave').addEventListener('click', function () {
    var cur = forceKnownPin || $('forcePwdCurrent').value.trim();
    var pw = $('forcePwdNew').value.trim();
    var problem = passwordProblem(pw);
    if (problem) { showMsg($('forcePwdMsg'), problem); return; }
    if (pw !== $('forcePwdConfirm').value.trim()) { showMsg($('forcePwdMsg'), t('Les deux mots de passe ne correspondent pas.')); return; }
    var p = profile || loadProfile();
    if (!p) return;
    $('forcePwdSave').disabled = true;
    api('POST', '/api/profile/' + p.id + '/set-pin', { pin: pw, currentPin: cur })
      .then(function () {
        $('forcePwd').classList.add('hidden');
        if (forceAfter) forceAfter(); else { try { sessionStorage.setItem('noesis_no_lock_once', '1'); } catch (e) {} window.location.reload(); } // vient de se connecter : pas de verrou au rechargement
      })
      .catch(function (err) { showMsg($('forcePwdMsg'), err.message); })
      .finally(function () { $('forcePwdSave').disabled = false; });
  });
  // ----- Œil « voir le mot de passe » sur chaque champ mot de passe (26 oct. 2026, demande d'Émilien) : un appui montre les caractères, un second les masque -----
  document.querySelectorAll('input[type=password]').forEach(function (input) {
    var wrap = document.createElement('span');
    wrap.className = 'cmpPwdWrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    input.style.paddingRight = '44px';
    var eye = document.createElement('button');
    eye.type = 'button';
    eye.className = 'cmpEye';
    eye.setAttribute('aria-pressed', 'false');
    eye.setAttribute('aria-label', t('Afficher le mot de passe'));
    eye.addEventListener('click', function () {
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.setAttribute('aria-pressed', show ? 'true' : 'false');
      eye.setAttribute('aria-label', t(show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'));
    });
    wrap.appendChild(eye);
  });

  // ----- Courriel obligatoire pour tout le monde (26 oct. 2026) : les comptes plus anciens sans courriel valable l'ajoutent avant d'aller plus loin -----
  function showForceEmail() { $('forceEmailMsg').textContent = ''; $('forceEmail').classList.remove('hidden'); }
  $('forceEmailSave').addEventListener('click', function () {
    var email = $('forceEmailInput').value.trim();
    if (!Saisie.isValidEmail(email)) { showMsg($('forceEmailMsg'), t(MSG_EMAIL)); return; }
    var p = profile || loadProfile();
    if (!p) return;
    $('forceEmailSave').disabled = true;
    api('PUT', '/api/profile/' + p.id, { email: email })
      .then(function () { $('forceEmail').classList.add('hidden'); window.location.reload(); })
      .catch(function (err) { $('forceEmailMsg').textContent = err.message; })
      .finally(function () { $('forceEmailSave').disabled = false; });
  });

  // ✕ : déconnexion locale puis retour au bouton « Commencer » (aucune donnée supprimée).
  $('forcePwdLogout').addEventListener('click', function () {
    api('POST', '/api/session/logout').catch(function () {}).then(function () { $('forcePwd').classList.add('hidden'); clearProfile(); location.reload(); });
  });
  function showOnbPinStep(user, fromSearch) {
    // Connexion par code (10 déc. 2026) : session perdue = nouveau code envoyé au courriel du profil (puis mot de passe si la double vérification est active).
    // Garde-fou : cette fonction est aussi appelée directement (hors clic
    // sur une carte de résultat de recherche) par le flux de
    // revérification de session au démarrage — voir plus bas,
    // `showOnboarding(); showOnbPinStep(match);`. Si l'app n'est pas
    // encore en mode autonome (raccourci), l'écran d'installation doit
    // rester affiché plutôt que de laisser passer l'étape code PIN.
    pendingPinUser = user;
    $('onbExisting').classList.add('hidden');
    $('onbPinStep').classList.remove('hidden');
    $('onbMsg').textContent = '';
    $('onbPinInput').value = '';
    $('onbPinConfirmInput').value = '';
    // 8 septembre 2026, puis 10 septembre 2026 (Connexion / Création de
    // compte, demande d'Emilien) : afficher le nom complet ici aussi, pour
    // confirmer sans ambiguïté quel profil homonyme a été retrouvé avant de
    // saisir son code PIN. `user.displayName` est déjà calculé par
    // renderOnbUserList ci-dessus ; le repli sert à l'autre appelant de cette
    // fonction (revérification d'un profil local mémorisé, voir ~L11800),
    // qui fournit un objet `user` sans `displayName`.
    var displayName = user.displayName || (user.lastName ? (user.name + ' ' + user.lastName) : user.name);
    if (user.hasPin) {
      $('onbPinStepTitle').textContent = t('Mot de passe de {name}', { name: displayName });
      $('onbPinStepHint').classList.add('hidden');
      $('onbPinConfirmInput').classList.add('hidden');
    } else {
      $('onbPinStepTitle').textContent = t('Définissez un mot de passe pour {name}', { name: displayName });
      $('onbPinStepHint').textContent = t('Ce profil n\'a pas encore de mot de passe (créé avant l\'ajout de cette protection). Définissez-en un maintenant.');
      $('onbPinStepHint').classList.remove('hidden');
      $('onbPinConfirmInput').classList.remove('hidden');
    }
    // Face ID automatique (26 oct. 2026, demande d'Émilien) : si Face ID a déjà été activé sur CET appareil, le choix du nom lance tout de suite la vérification
    // (Face ID, empreinte… selon le téléphone) ; annulée ou échouée, le mot de passe reste là. Seulement après un geste (clic sur le nom), jamais au démarrage.
    if (fromSearch === true && user.hasPin && passkeyOnDevice()) { passkeyLogin($('onbMsg'), $('onbPinSubmit')); return; }
    $('onbPinInput').focus();
  }

  // Face ID / Touch ID (clés d'accès WebAuthn, 26 oct. 2026) : la clé choisie par le téléphone désigne le compte, rien à taper.
  // Lien « Se connecter avec Face ID » sous Valider (écran du mot de passe), même format que « Mot de passe oublié ? » ; seulement si l'appareil sait faire Face ID.
  (function () {
    var row = $('onbFaceIdRow'), link = $('onbFaceIdLink');
    if (!row || !link || !(window.TMT && TMT.passkey && TMT.passkey.supported())) return;
    row.classList.remove('hidden');
    link.addEventListener('click', function (e) { e.preventDefault(); passkeyLogin($('onbMsg'), $('onbPinSubmit')); });
  })();
  function passkeyOnDevice() { try { return !!(TMT.passkey && TMT.passkey.supported() && localStorage.getItem('noesis_passkey_device') === '1'); } catch (e) { return false; } }
  function passkeyLogin(msgEl, btn) {
    if (!(TMT.passkey && TMT.passkey.supported())) return;
    msgEl.textContent = '';
    btn.disabled = true;
    api('POST', '/api/passkey/login/options', {})
      .then(function (r) { return TMT.passkey.get(r.options); })
      .then(function (assertion) { return api('POST', '/api/passkey/login/verify', { response: assertion }); })
      .then(function (r) { return api('GET', '/api/profile/' + r.id); })
      .then(function (p) { try { localStorage.setItem('noesis_passkey_device', '1'); } catch (e) {} saveProfile(p); pendingPinUser = null; proceedAfterProfile(); })
      .catch(function (err) {
        // Annulé par la personne (NotAllowedError) : aucun message.
        if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return;
        msgEl.textContent = (err && err.message) || t('Face ID n’a pas pu vous connecter.');
      })
      .finally(function () { btn.disabled = false; });
  }

  $('onbPinCancel').addEventListener('click', function (e) {
    e.preventDefault();
    pendingPinUser = null;
    $('onbPinStep').classList.add('hidden');
    $('onbExisting').classList.remove('hidden');
  });

  $('onbPinSubmit').addEventListener('click', function () {
    if (!pendingPinUser) return;
    var pin = $('onbPinInput').value.trim();
    $('onbMsg').textContent = '';

    if (!pendingPinUser.hasPin) {
      var confirmPin = $('onbPinConfirmInput').value.trim();
      var setProblem = passwordProblem(pin);
      if (setProblem) { showMsg($('onbMsg'), setProblem); return; }
      if (pin !== confirmPin) { showMsg($('onbMsg'), t('Les deux mots de passe ne correspondent pas.')); return; }
      $('onbPinSubmit').disabled = true;
      api('POST', '/api/profile/' + pendingPinUser.id + '/set-pin', { pin: pin })
        .then(function () {
          saveProfile({ id: pendingPinUser.id, name: pendingPinUser.name, color: pendingPinUser.color, theme: pendingPinUser.theme || 'dark' });
          pendingPinUser = null;
          proceedAfterProfile();
        })
        .catch(function (err) { $('onbMsg').textContent = err.message; })
        .finally(function () { $('onbPinSubmit').disabled = false; });
    } else {
      $('onbPinSubmit').disabled = true;
      api('POST', '/api/profile/' + pendingPinUser.id + '/verify-pin', { pin: pin })
        .then(function (p) {
          saveProfile(p);
          pendingPinUser = null;
          if (p.mustChangePassword) showForcePassword(pin, proceedAfterProfile); // ancien code à 4 chiffres : mot de passe fort exigé
          else proceedAfterProfile();
        })
        .catch(function (err) {
          if (err && err.needsCode) { pendingPinUser = null; $('onbPinStep').classList.add('hidden'); $('onbExisting').classList.add('hidden'); askEmailCode(profile && profile.email); return; }
          $('onbMsg').textContent = err.message;
        })
        .finally(function () { $('onbPinSubmit').disabled = false; });
    }
  });

  // ===================== NAVIGATION ONGLETS =====================
  var tabButtons = document.querySelectorAll('.tabBtn');
  tabButtons.forEach(function (btn) {
    btn.addEventListener('click', function () { switchTab(btn.dataset.tab); });
  });

  // Modules désactivés (js/modules.js) : un onglet masqué se replie sur Chrono ; sans modules.js, tout est actif.
  function tabAllowed(tab) { return !(window.TMT && TMT.modules && TMT.modules.tabOn) || TMT.modules.tabOn(tab); }
  function firstTab() { return tabAllowed('chrono') ? 'chrono' : (tabAllowed('tasks') ? 'tasks' : (tabAllowed('horaire') ? 'horaire' : 'community')); }
  function modOn(id) { return !(window.TMT && TMT.modules) || TMT.modules.isOn(id); }
  // Pages de statistiques de temps à droite du Chrono (feuille de temps, répartition, graphique ; public/js/stats-avance.js). Ne touche pas aux autres onglets : le glissement les gère.
  function enterStats(ctx) {
    if (TMT.setStatsContext) TMT.setStatsContext(ctx);
    if (ctx !== 'chrono' || !modOn('stats')) return;
    // La Feuille de temps repart toujours sur "Semaine, semaine en cours"
    // à chaque ouverture de l'onglet (comportement déjà établi le 29 août
    // 2026) — Répartition/Graphique, eux, gardent la période choisie
    // précédemment (comme l'ancien sélecteur global #statsPeriodSwitch).
    currentTimesheetPeriod = 'week';
    currentTimesheetOffset = 0;
    currentTimesheetMonthOffset = 0;
    currentTimesheetYearOffset = 0;
    currentTimesheetPeriodOffset = 0;
    syncPeriodMenuActive($('tsPeriodMenu'), 'week');
    // La Répartition repart toujours SYNCHRONISÉE sur la Feuille de temps
    // (3 septembre 2026, demande d'Emilien : « je souhaite que la
    // répartition soit par défaut synchronisée à la feuille de temps »).
    // Remis à zéro à l'ENTRÉE dans l'onglet plutôt qu'à la sortie : même
    // résultat observable, mais ça couvre aussi le tout premier affichage
    // et une réouverture de l'app directement sur cet onglet. Pas de
    // repeinture ici — loadTimesheet() juste en dessous s'en charge.
    pieTodayMode = false;
    pieWeekMode = false;
    syncPieTodayBtn();
    loadTimesheet();
  }
  // Ouvre les pages de statistiques de temps (à droite du Chrono) sans glissement.
  function openStats(ctx, n) {
    enterStats(ctx);
    switchTab('stats', { prepared: true });
  }

  // 18 nov. 2026 (Émilien) : Tâches et Objectifs sont deux volets distincts qui partagent la même section #tab-goals ; l'ancien identifiant « goals » (liens profonds, notifications) mène à Objectifs.
  function switchTab(tab, opts) {
    if (tab === 'goals') tab = 'objectives';
    if (!tabAllowed(tab)) tab = firstTab();
    var goalsView = tab === 'tasks' ? 'today' : tab === 'objectives' ? 'activities' : null;
    if (goalsView) tab = 'goals';
    var bilan = tab === 'bilan'; if (bilan) tab = 'stats'; /* le volet Bilan = la page de statistiques, toutes les informations dans une seule colonne ; 'stats' seul = pages de statistiques à droite du Chrono */
    // 5 oct. 2026 (Emilien) : Historique/Archives reviennent enroulés (et sans réserve d'espace) à chaque changement d'onglet.
    collapseChronoHistory();
    if (TMT.collapseGoalsHistory) TMT.collapseGoalsHistory();
    document.querySelectorAll('.tab').forEach(function (el) { el.classList.add('hidden'); });
    $('tab-' + tab).classList.remove('hidden');
    var barTab = bilan ? 'bilan' : tab === 'stats' ? 'chrono' : goalsView === 'today' ? 'tasks' : goalsView === 'activities' ? 'objectives' : tab === 'compta' ? 'objectives' : tab === 'management' ? 'community' : tab; /* Management (16 déc. 2026) : idem, on y entre par la pilule de l'onglet Communauté (js/management.js) ; la barre garde Communauté allumé. */ /* Comptabilité (15 déc. 2026) : pas de volet dans la barre, on y entre par la pilule de l'onglet Objectifs (js/compta.js) ; la barre garde Objectifs allumé */
    tabButtons.forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === barTab);
      if (b.dataset.tab === barTab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); // onglet courant annoncé par les lecteurs d'écran
    });
    // Tout onglet de la barre du bas quitte forcément le Profil (voir plus
    // bas, openProfile()) — la topbar revient donc à son état par défaut
    // (photo + "Noèsis" à gauche) si elle était dans son état "Profil ouvert"
    // (3 septembre 2026, demande d'Emilien). Sans effet, donc inoffensif, si
    // elle y était déjà. syncTopbarHeightVar() recalcule --topbar-h : la
    // hauteur de la barre change entre les deux états (une ligne contre
    // deux).
    // ⚠️ 29 septembre 2026 : #topbarProfile n'existe plus. Le Profil est
    // devenu une PAGE superposée (#profilePage), la barre supérieure ne bascule
    // donc plus entre deux états et il n'y a plus rien à remettre ici. Les deux
    // lignes retirées visaient des éléments désormais absents d'index.html —
    // les laisser aurait levé une TypeError au premier changement d'onglet,
    // c'est-à-dire une panne totale (voir noesis-timetracker-alerte-app-js-
    // 2026-09-10.md, la règle sur les $('id') non gardés).
    syncTopbarHeightVar();
    // On quitte forcément la vue Réglages (dans #tab-profile) en rejoignant
    // un onglet principal — l'icône "⚙️" de la topbar ne doit donc plus
    // rester violette (1er septembre 2026, demande d'Emilien).
    $('profileSettingsBtn').classList.remove('active');

    if (tab === 'stats' || tab === 'chrono') window.scrollTo(0, 0); // les deux pages sont alignées en haut : on n'arrive jamais à mi-défilement (Statistiques arrivait sous l'avatar)
    if (tab === 'stats') {
      // Page de statistiques à gauche de Chrono (stats de temps) ou de la Feuille de route (tâches/objectifs) : voir enterStats().
      if (bilan) { enterStats('chrono'); if (TMT.bilanShow) TMT.bilanShow(); }
      else { if (TMT.bilanHide) TMT.bilanHide(); if (!(opts && opts.prepared)) enterStats('chrono'); }
      refreshScrollLock();
    }
    else {
      if (TMT.bilanHide) TMT.bilanHide();
      if (tab === 'community') loadCommunity();
      else if (tab === 'goals') { if (TMT.resetGoalsPage1View) TMT.resetGoalsPage1View(goalsView); if (TMT.objectifsArbre && TMT.objectifsArbre.prefetch) TMT.objectifsArbre.prefetch(); TMT.loadGoalsTab(); if (TMT.objectifsArbre && TMT.objectifsArbre.reopen) TMT.objectifsArbre.reopen(); maybeShowAiNotice(); } // 29 oct. 2026 (Émilien) : on revient toujours sur « Aujourd'hui »
      else if (tab === 'chrono') {
        currentHistoryWeekOffset = 0;
        $('chronoHistoryPanel').classList.add('hidden');
      }
    }
    // Mesure immédiate pour la partie du DOM déjà en place ; le
    // ResizeObserver posé sur #app rattrape les listes/blocs qui arrivent
    // après un appel réseau (loadCommunity/loadActivityTab/etc. ci-dessus).
    refreshScrollLock();
  }

  // ===================== PROFIL (accès par clic sur le prénom) =====================
  // Depuis le 30 août 2026 (demande d'Emilien), Profil n'est plus un onglet
  // de la barre du bas — remplacé par "Activité" — mais reste le même
  // panneau plein écran qu'avant, ouvert en cliquant sur le prénom en haut
  // à droite (#whoami). La flèche "←" de fermeture (#profileCloseBtn), sa
  // fonction closeProfile() et l'état lastMainTab qui ne servait qu'à elle
  // ont été retirés le 31 août 2026 (demande d'Emilien, « supprimer le
  // bouton pour revenir en arrière dans profil ») : on quitte désormais
  // Profil en tapant n'importe quel onglet de la barre du bas, qui appelle
  // déjà switchTab() indépendamment de l'état de Profil (voir tabButtons
  // plus haut) — aucun remplacement nécessaire.
  // 29 septembre 2026 (épuration visuelle, demande d'Emilien) : le Profil
  // n'est plus un onglet doublé d'un état de barre supérieure — c'est une
  // PAGE superposée, montée comme #activityPage. On ne quitte donc plus
  // l'onglet courant pour l'ouvrir : il reste derrière, et la croix le
  // redécouvre. C'est aussi ce qui permet d'ouvrir le Profil depuis
  // n'importe où sans avoir à mémoriser d'où l'on venait (l'ancien
  // lastMainTab, retiré le 31 août, n'a pas à revenir).
  function openProfile() {
    if (!modOn('community')) return;
    $('profilePage').classList.remove('hidden');
    showProfileMain();
    loadPendingInvites();
    loadFollowRequests();
    renderLangSwitch();
    renderShareSettings();
    loadProfileProjects();
    loadProfileDiscussion();
    refreshScrollLock();
  }

  // Les fenêtres filles se referment AVEC la page : sans ça, fermer le Profil
  // en laissant « Abonnés » ouvert laisserait une fenêtre orpheline posée sur
  // un onglet auquel elle n'appartient pas.
  function closeProfilePage() {
    closeFollowsPanel();
    closeNotifPanel();
    closeProjectsPanel();
    closeSettingsPanel();
    $('profilePage').classList.add('hidden');
    refreshScrollLock();
  }
  $('whoami').addEventListener('click', openProfile);
  $('profilePageClose').addEventListener('click', closeProfilePage);
  // Clic sur la zone « en dehors » qui entoure la carte — forme identique à
  // celle d'#activityPage et de Réglages. Le test sur e.target est
  // indispensable : sans lui, tout clic DANS la page la refermerait.
  $('profilePage').addEventListener('click', function (e) {
    if (e.target === $('profilePage') && $('profileSettingsPanel').classList.contains('hidden')) closeProfilePage();
  });

  // ===================== ACTIVITÉ =====================
  // Une seule liste depuis le 30 août 2026 (fin de journée, demande
  // d'Emilien) : la gestion des activités (venue de Profil) et le suivi des
  // activités partagées (venu de Communauté > Membres) ne forment plus deux
  // listes empilées mais une seule — voir loadSettingsActivities, qui appelle
  // les deux API d'un coup, et renderActivitiesSettings, qui les fusionne.
  function loadActivityTab() {
    if (!profile) return;
    loadSettingsActivities();
    // La liste des invitations est affichée dans le Profil (arbitrage
    // d'Emilien du 30 août 2026), pas ici — mais on la recharge quand même en
    // passant, pour tenir à jour le compteur qui allume son point rouge.
    loadPendingInvites();
    renderNewActivitySwatches();
  }

  // ===================== ACTIVITÉS (cache partagé, couleurs personnelles) =====================
  function refreshActivities() {
    return api('GET', '/api/activities?userId=' + profile.id).then(function (acts) {
      activitiesCache = acts;
      offlineStoreSet('activities', acts);
      try { document.dispatchEvent(new CustomEvent('tmt:activites')); } catch (e) { /* vieux navigateur */ } // volet Comptabilité (js/compta.js) : activités qui l'ont allumée
      return acts;
    }, function (err) {
      // 23 septembre 2026 (chrono hors ligne) : sans réseau, on reprend la
      // dernière liste connue pour pouvoir quand même lancer un chrono.
      var cached = err && err.offline ? offlineStoreGet('activities') : null;
      if (!cached) throw err;
      activitiesCache = cached;
      return cached;
    });
  }

  // ===================== CHRONO HORS LIGNE (23 septembre 2026) =====================
  // Cadré avec Emilien via AskUserQuestion : démarrer ET arrêter un chrono
  // sans réseau, synchronisés au retour du réseau ; en cas de conflit (un
  // chrono tourne déjà côté serveur, lancé depuis un autre appareil), on
  // GARDE celui du serveur — rien n'est jamais écrasé.
  //
  // Tout est stocké dans localStorage, par profil (une seule page écrit/lit,
  // le service worker n'intervient pas ici) :
  //   activities        dernière liste d'activités (grille du Chrono) ;
  //   cats:<activityId> derniers pôles/secteurs connus (sélecteur) ;
  //   chrono            un seul enregistrement :
  //     { origin: 'offline' | 'server', activity: {id,name,color},
  //       startTime, category: {key,label}|null,
  //       stop: null | { startTime, endTime, category? } }
  //   origin 'offline' = démarré sans réseau (inconnu du serveur) ;
  //   origin 'server'  = copie du chrono en cours côté serveur, gardée pour
  //   l'afficher et pouvoir l'ARRÊTER si l'appli est rouverte hors ligne.
  //
  // Synchronisation (flushOfflineChrono), au retour du réseau / au
  // chargement / au retour au premier plan :
  //   offline, en cours  → POST /timer/start avec son startTime (sauf si un
  //                        chrono tourne déjà côté serveur : abandonné,
  //                        message) ;
  //   offline, arrêté    → POST /history (session terminée, comme une saisie
  //                        manuelle) ;
  //   server, arrêté     → POST /timer/stop SEULEMENT si le serveur a encore
  //                        exactement ce chrono ; sinon il a déjà été arrêté
  //                        ailleurs (et donc enregistré) : message, rien envoyé.
  function offlineStoreKey(name) { return 'noesis-offline:' + (profile ? profile.id : '') + ':' + name; }
  function offlineStoreGet(name) {
    try { var raw = localStorage.getItem(offlineStoreKey(name)); return raw ? JSON.parse(raw) : null; }
    catch (e) { return null; }
  }
  function offlineStoreSet(name, value) {
    try {
      if (value === null || value === undefined) localStorage.removeItem(offlineStoreKey(name));
      else localStorage.setItem(offlineStoreKey(name), JSON.stringify(value));
    } catch (e) { /* stockage indisponible : pas de mode hors ligne */ }
  }
  function loadOfflineChrono() { return offlineStoreGet('chrono'); }
  // Le fuseau du téléphone est noté une fois dans l'enregistrement : le jour de l'entrée suit le fuseau de la saisie, pas celui de la relecture.
  function saveOfflineChrono(rec) { if (rec && !rec.tz && clientTimezone) rec.tz = clientTimezone; offlineStoreSet('chrono', rec); }
  function offlineChronoHasPending(rec) { return !!rec && (rec.origin === 'offline' || !!rec.stop); }
  // Sessions déjà arrêtées hors ligne, en attente d'envoi, quand un nouveau chrono démarre avant le retour du réseau (sinon la session arrêtée serait écrasée). Envoyées dans l'ordre, avant le chrono courant.
  function loadChronoDone() { return offlineStoreGet('chronoDone') || []; }
  function parkPendingChronoStop() {
    var rec = loadOfflineChrono();
    if (!rec || !rec.stop) return;
    var list = loadChronoDone();
    list.push(rec);
    offlineStoreSet('chronoDone', list);
    saveOfflineChrono(null);
  }

  function formatClock(iso) {
    var d = new Date(iso);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  // `tappedAt` (Date.now() au toucher) : démarrage abandonné par délai, le serveur l'a peut-être enregistré ; on garde l'heure du
  // toucher pour que le rejeu reconnaisse ce même chrono (écart < 2 s) au lieu de croire à un chrono d'un autre appareil.
  function startOfflineChrono(activity, tappedAt) {
    var rec = {
      origin: 'offline',
      activity: { id: activity.id, name: activity.name, color: activity.color },
      startTime: new Date(nowMs() - (tappedAt ? Math.max(0, Date.now() - tappedAt) : 0)).toISOString(),
      category: null,
      stop: null,
    };
    saveOfflineChrono(rec);
    enterRunning(rec.activity, rec.startTime, null);
    $('chronoStatus').textContent = t('Hors ligne — le chrono sera synchronisé au retour du réseau.');
  }

  // Rend une promesse : true si plus rien n'est en attente, false si on
  // n'a pas pu joindre le serveur (nouvel essai plus tard).
  var offlineChronoFlushing = null;
  function flushChronoRecord(rec, notes, onDone) {
    function done() { onDone(); return true; }
    function toHistory(start, end, category) {
      var body = { userId: profile.id, activityId: rec.activity.id, startTime: start, endTime: end };
      if (category !== undefined) body.category = category;
      return api('POST', '/api/history', body, { tz: rec.tz }).catch(function (err) {
        // Pôle/secteur retiré entre-temps : on enregistre quand même, sans.
        if (err.offline || category === undefined || category === null) throw err;
        delete body.category;
        return api('POST', '/api/history', body, { tz: rec.tz });
      });
    }
    var statusSentAt = Date.now();
    return api('GET', '/api/timer/status?userId=' + profile.id).then(function (status) {
      noteServerNow(status.serverNow, statusSentAt);
      if (rec.origin === 'offline' && rec.stop) {
        var cat = rec.stop.category !== undefined ? rec.stop.category : (rec.category ? rec.category.key : undefined);
        // Rejeu après une coupure en plein envoi (entrée créée, réponse perdue) : même activité et même départ déjà dans l'historique = rien à recréer.
        return api('GET', '/api/history?userId=' + profile.id + '&period=week&date=' + String(rec.stop.startTime).slice(0, 10)).then(function (rows) {
          var t1 = new Date(rec.stop.startTime).getTime();
          return (rows || []).some(function (r) { return String(r.activityId) === String(rec.activity.id) && Math.abs(new Date(r.startTime).getTime() - t1) <= 2000; });
        }, function (err) { if (err.offline || isTransientApiError(err)) throw err; return false; }).then(function (already) {
          if (already) return done();
          return toHistory(rec.stop.startTime, rec.stop.endTime, cat).then(function () {
            notes.push(t('Session hors ligne enregistrée ({activity}).', { activity: rec.activity.name }));
            return done();
          });
        });
      }
      if (rec.origin === 'offline') {
        if (status.running && status.activity && String(status.activity.id) === String(rec.activity.id) &&
            Math.abs(new Date(status.startTime).getTime() - new Date(rec.startTime).getTime()) <= 2000) {
          return done(); // rejeu : ce chrono hors ligne a déjà été démarré côté serveur
        }
        if (status.running) {
          notes.push(t('Un chrono tournait déjà sur un autre appareil : votre chrono hors ligne ({activity}, {time}) n\'a pas été repris.',
            { activity: rec.activity.name, time: formatClock(rec.startTime) }));
          return done();
        }
        var startBody = { userId: profile.id, activityId: rec.activity.id, startTime: rec.startTime };
        if (rec.category && rec.category.key) startBody.category = rec.category.key;
        return api('POST', '/api/timer/start', startBody, { tz: rec.tz }).catch(function (err) {
          if (err.offline || !startBody.category) throw err;
          delete startBody.category;
          return api('POST', '/api/timer/start', startBody, { tz: rec.tz });
        }).then(function (data) {
          if (data && data.alreadyRunning) {
            notes.push(t('Un chrono tournait déjà sur un autre appareil : votre chrono hors ligne ({activity}, {time}) n\'a pas été repris.',
              { activity: rec.activity.name, time: formatClock(rec.startTime) }));
          }
          return done();
        });
      }
      // origin 'server', arrêté hors ligne.
      var same = status.running && status.activity && String(status.activity.id) === String(rec.activity.id) &&
        Math.abs(new Date(status.startTime).getTime() - new Date(rec.startTime).getTime()) <= 2000;
      if (!same && !status.running) {
        // Plus aucun chrono côté serveur : soit l'arrêt a déjà été enregistré
        // (doublon à ne pas recréer), soit il est perdu — on l'enregistre.
        var isoRef = String(rec.stop.startTime).slice(0, 10);
        return api('GET', '/api/history?userId=' + profile.id + '&period=week&date=' + isoRef).then(function (rows) {
          var t0 = new Date(rec.stop.startTime).getTime();
          var dup = (rows || []).some(function (r) {
            return String(r.activityId) === String(rec.activity.id) && Math.abs(new Date(r.startTime).getTime() - t0) <= 2000;
          });
          if (dup) {
            notes.push(t('Ce chrono avait déjà été arrêté sur un autre appareil : votre arrêt hors ligne n\'a pas été appliqué.'));
            return done();
          }
          var cat2 = rec.stop.category !== undefined ? rec.stop.category : (rec.category ? rec.category.key : undefined);
          return toHistory(rec.stop.startTime, rec.stop.endTime, cat2).then(function () {
            notes.push(t('Arrêt hors ligne synchronisé ({activity}).', { activity: rec.activity.name }));
            return done();
          });
        });
      }
      if (!same) {
        notes.push(t('Ce chrono avait déjà été arrêté sur un autre appareil : votre arrêt hors ligne n\'a pas été appliqué.'));
        return done();
      }
      var stopBody = { userId: profile.id, startTime: rec.stop.startTime, endTime: rec.stop.endTime };
      if (rec.stop.category !== undefined) stopBody.category = rec.stop.category;
      return api('POST', '/api/timer/stop', stopBody, { tz: rec.tz }).then(function () {
        notes.push(t('Arrêt hors ligne synchronisé ({activity}).', { activity: rec.activity.name }));
        return done();
      });
    }).catch(function (err) {
      if (err && (err.offline || isTransientApiError(err))) return false;
      // Refus définitif du serveur (activité supprimée, heures invalides…) :
      // on ne bloque pas l'appli indéfiniment.
      // Heures et activité dans le message : la session refusée (heure future, chevauchement) n'est pas gardée, l'utilisateur sait quoi ressaisir.
      var from = rec.stop ? rec.stop.startTime : rec.startTime;
      notes.push(t('Chrono hors ligne non synchronisé ({activity}, {from}–{to}) : {error}', { activity: rec.activity.name, from: formatClock(from), to: rec.stop ? formatClock(rec.stop.endTime) : '…', error: err.message }));
      return done();
    });
  }
  function flushOfflineChrono() {
    if (offlineChronoFlushing) return offlineChronoFlushing;
    if (!loadChronoDone().length && !offlineChronoHasPending(loadOfflineChrono())) return Promise.resolve(true);
    var notes = [];
    function drain() {
      var list = loadChronoDone();
      if (!list.length) return Promise.resolve(true);
      return flushChronoRecord(list[0], notes, function () {
        var rest = loadChronoDone().slice(1);
        offlineStoreSet('chronoDone', rest.length ? rest : null);
      }).then(function (ok) { return ok ? drain() : false; });
    }
    offlineChronoFlushing = drain().then(function (ok) {
      var cur = loadOfflineChrono();
      if (!ok || !offlineChronoHasPending(cur)) return ok;
      return flushChronoRecord(cur, notes, function () { saveOfflineChrono(null); });
    }).then(function (ok) {
      offlineChronoFlushing = null;
      if (notes.length) $('chronoStatus').textContent = notes.join(' ');
      else if (ok) $('chronoStatus').textContent = '';
      if (ok && !$('chronoHistoryPanel').classList.contains('hidden')) loadChronoHistory();
      return ok;
    });
    return offlineChronoFlushing;
  }

  window.addEventListener('online', function () {
    // Retour du réseau : le bandeau « données enregistrées du … » n'a plus lieu d'être.
    offlineBannerState.savedAt = null;
    renderOfflineBanner();
    if (profile && (offlineChronoHasPending(loadOfflineChrono()) || loadChronoDone().length)) syncChronoStatus();
  });

  // ===================== CHRONO =====================
  function showChronoBlock(which) {
    ['chronoIdle', 'chronoRunning'].forEach(function (id) {
      $(id).classList.toggle('hidden', id !== which);
    });
  }

  function renderActivityGrid() {
    var box = $('activityButtons');
    box.innerHTML = '';
    $('noActivitiesHint').classList.toggle('hidden', activitiesCache.length > 0);
    activitiesCache.forEach(function (a) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'activityChoiceBtn';
      btn.style.backgroundColor = a.color;
      btn.style.color = 'var(--bg)'; // titres des activités du Chrono : en creux (toléré par Émilien, 5 déc. 2026)
      btn.textContent = a.name;
      btn.addEventListener('click', function () { startActivity(a); });
      box.appendChild(btn);
    });
  }

  // Chrono : le temps écoulé s'affiche en heures:minutes:secondes, mis à jour chaque seconde (pas de centièmes).
  // Horloge du téléphone changée en cours de chrono (heure remise, fuseau, heure d'été) : le temps monotone (performance.now) ne suit pas ce saut ; écart > 5 s = on relit l'heure du serveur (nouvel écart d'horloge), jamais de durée négative.
  var liveTickWall = 0, liveTickMono = 0;
  function liveClockJumped() {
    var wall = Date.now(), mono = (window.performance && performance.now) ? performance.now() : null;
    var jumped = mono !== null && liveTickWall && Math.abs((wall - liveTickWall) - (mono - liveTickMono)) > 5000;
    liveTickWall = wall; liveTickMono = mono === null ? 0 : mono;
    return jumped;
  }
  function updateLiveTimer() {
    if (liveClockJumped() && profile) { try { syncChronoStatus(); } catch (e) { /* ignoré */ } }
    var elapsedMs = Math.max(0, nowMs() - timerStartMs);
    var h = Math.floor(elapsedMs / 3600000);
    var m = Math.floor((elapsedMs % 3600000) / 60000);
    var s = Math.floor((elapsedMs % 60000) / 1000);
    $('liveTimer').textContent = pad(h) + ':' + pad(m) + ':' + pad(s);
    // Lecteur d'écran : #liveTimer est role="timer" (jamais annoncé seconde par seconde) ; une annonce polie toutes les 10 minutes pleines.
    if (s === 0 && m % 10 === 0 && (h > 0 || m > 0)) announceChrono(t('Temps écoulé') + ' : ' + (h > 0 ? h + ' h ' : '') + m + ' min');
  }
  function announceChrono(text) {
    var el = $('chronoAnnounce');
    if (el) el.textContent = text;
  }
  function startLiveTimer(startTimeIso) {
    timerStartMs = new Date(startTimeIso).getTime();
    stopLiveTimer();
    updateLiveTimer();
    announceChrono(t('Chrono en cours') + ' : ' + ($('runningActivityLabel').textContent || ''));
    timerInterval = setInterval(updateLiveTimer, 1000);
  }
  function stopLiveTimer() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  }

  // ===================== CHRONO → CATÉGORIE (rattachement optionnel) =====================
  // 17 septembre 2026 (suppression totale des sous-projets, cadré avec
  // Emilien via AskUserQuestion, citation directe : « je souhaite que les
  // catégories remplacent les sous-projets dans le chrono. C'est-à-dire que
  // lorsqu'on lance le chrono [...] on peut choisir la catégorie à laquelle
  // elle appartient. ») — REMPLACE ENTIÈREMENT le sélecteur de sous-projet
  // du Chrono (décision d'Emilien du 3-4 septembre 2026, conservée pour le
  // reste : le clic sur une activité démarre toujours le chrono
  // immédiatement, le sélecteur apparaît juste sous le chronomètre une fois
  // la session lancée). Ne rien choisir reste le cas normal et ne coûte
  // aucun geste — une activité a toujours au moins une catégorie
  // (server/lib/goals.js#categoriesForActivity), donc le sélecteur est
  // désormais TOUJOURS proposé (à la différence des sous-projets, absents
  // par défaut).
  function chronoScopeList(list) {
    var out = [];
    (list || []).forEach(function (c) {
      if (c.inScope === false) (c.secteurs || []).forEach(function (x) { out.push({ key: x.key, label: x.label, secteurs: [] }); });
      else out.push(c);
    });
    return out;
  }
  function fetchChronoCategories(activityId) {
    // Le .catch garantit qu'une panne d'Objectifs ne bloque jamais le
    // Chrono — même principe que le flux Suivi vis-à-vis des sondages.
    // 23 septembre 2026 (chrono hors ligne) : dernière liste connue gardée
    // par activité, pour pouvoir choisir un pôle/secteur sans réseau.
    return api('GET', '/api/activities/' + activityId + '/goals/categories?userId=' + profile.id)
      .then(function (data) {
        var list = (data && data.categories) || [], gone = {}, now = new Date(), iso = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
        ((data && data.absorbed) || []).forEach(function (x) { if (x.fromDate <= iso) gone[x.key] = true; }); // fusion : le Chrono ne propose plus que la branche absorbante (le passé reste lisible)
        list = chronoScopeList(list); // portée : un pôle hors portée (simple conteneur) n'est pas proposé, seuls ses secteurs le sont
        list = list.filter(function (c) { return !gone[c.key]; }).map(function (c) { return c.secteurs && c.secteurs.some(function (x) { return gone[x.key]; }) ? Object.assign({}, c, { secteurs: c.secteurs.filter(function (x) { return !gone[x.key]; }) }) : c; });
        offlineStoreSet('cats:' + activityId, list);
        return list;
      })
      .catch(function () { return offlineStoreGet('cats:' + activityId) || []; });
  }

  // `current` est le rattachement DÉJÀ en place ({key, label, frozen} ou
  // null). S'il ne figure plus dans la liste active (catégorie retirée
  // depuis), il est quand même proposé, épinglé en fin de liste et marqué —
  // sans quoi le simple fait d'ouvrir le sélecteur suffirait à effacer un
  // rattachement existant (même principe que fillSubProjectSelect avant lui).
  function fillCategorySelect(sel, list, current) {
    var currentKey = current && current.key ? String(current.key) : null;
    sel.innerHTML = '';
    var none = document.createElement('option');
    none.value = '';
    none.textContent = t('Aucun pôle');
    sel.appendChild(none);
    var found = false;
    list.forEach(function (c) {
      var o = document.createElement('option');
      o.value = String(c.key);
      o.textContent = c.label;
      if (currentKey && String(c.key) === currentKey) found = true;
      sel.appendChild(o);
      // 20 septembre 2026 (discussion Objectifs — Logique métier, chantier
      // « Pôles & secteurs », exposition) : GET .../goals/categories renvoie
      // désormais un champ additif `secteurs` par pôle (server/routes/goals.js)
      // — regroupés ici dans un <optgroup> juste après l'option du pôle
      // lui-même, pour que le Chrono puisse rattacher le temps au pôle ENTIER
      // (option ci-dessus) OU à l'un de ses secteurs (option du groupe),
      // conformément à noesis-timetracker-poles-secteurs.md (« secteur...
      // sélectionnable au Chrono »). Rien ne change tant qu'aucun secteur
      // n'existe pour un pôle donné (c.secteurs vide ou absent).
      if (c.secteurs && c.secteurs.length) {
        var grp = document.createElement('optgroup');
        grp.label = c.label;
        c.secteurs.forEach(function (s) {
          var so = document.createElement('option');
          so.value = String(s.key);
          so.textContent = s.label;
          if (currentKey && String(s.key) === currentKey) found = true;
          grp.appendChild(so);
        });
        sel.appendChild(grp);
      }
    });
    if (currentKey && !found) {
      var kept = document.createElement('option');
      kept.value = currentKey;
      kept.textContent = (current.label || t('Pôle')) + ' (' + t('retirée') + ')';
      sel.appendChild(kept);
    }
    sel.value = currentKey ? currentKey : '';
  }

  // 21 septembre 2026 (demande directe d'Emilien : « Je souhaite que ce soit
  // un vrai menu déroulant et pas simplement un menu flottant [...] Le menu
  // déroulant sort. Par défaut, il est sélectionné : Aucun pôle sélectionné
  // pour cet enregistrement. Lorsque je clique sur le bouton, le menu
  // déroulant sort et cela pousse le bouton stop vers le bas. [...] lorsque
  // je sélectionne le pôle, s'affiche [...] tous les différents secteurs
  // [...] Cela encadre en violet les secteurs sélectionnés. [...] un bouton à
  // droite de chaque secteur avec marqué visualiser. ») — widget en div qui
  // s'étend dans le flux du document (voir #categoryPicker dans styles.css :
  // aucun position:absolute/fixed sur le panneau, contrairement à un <select>
  // natif) plutôt qu'un second <select>. `list` a la même forme que pour
  // fillCategorySelect ci-dessus ([{key,label,secteurs:[{key,label}]}]) —
  // même source de données (fetchChronoCategories), aucun changement côté
  // serveur nécessaire pour ce widget-ci.
  //
  // Cliquer un secteur COMMIT et ferme (rattache le temps à ce secteur
  // précis). Cliquer un pôle qui a des secteurs rattache le temps au pôle
  // ENTIER *immédiatement* (comportement inchangé du <select> natif — un pôle
  // reste sélectionnable seul) tout en affichant ses secteurs juste après,
  // pour affiner sans rouvrir le menu.
  function createCategoryPicker(container, onCommit, onVisualiser) {
    var state = { list: [], current: null, open: false, drill: null };

    function poleOf(secteurKey) {
      for (var i = 0; i < state.list.length; i++) {
        var secteurs = state.list[i].secteurs || [];
        for (var j = 0; j < secteurs.length; j++) {
          if (String(secteurs[j].key) === String(secteurKey)) return state.list[i];
        }
      }
      return null;
    }

    function labelFor(key) {
      if (!key) return null;
      for (var i = 0; i < state.list.length; i++) {
        var c = state.list[i];
        if (String(c.key) === String(key)) return c.label;
        var secteurs = c.secteurs || [];
        for (var j = 0; j < secteurs.length; j++) {
          if (String(secteurs[j].key) === String(key)) return c.label + ' · ' + secteurs[j].label;
        }
      }
      return null;
    }

    function close() {
      state.open = false;
      state.drill = null;
      render();
    }

    function commit(key) {
      state.current = key ? String(key) : null;
      close();
      onCommit(state.current);
    }


    // Cliquer un pôle qui a des secteurs : ATTACHE le pôle immédiatement
    // (même geste qu'avant) ET affiche ses secteurs pour affiner sans
    // rouvrir le menu.
    function commitPoleAndDrill(pole) {
      state.current = String(pole.key);
      state.drill = pole;
      onCommit(state.current);
      render();
    }

    function buildRow(label, rowValue, secteur, pole) {
      var row = document.createElement('div');
      row.className = 'categoryPickerRow';
      var isSelected = rowValue === null ? state.current === null : state.current === String(rowValue);
      if (isSelected) row.classList.add('categoryPickerRow--selected');

      var main = document.createElement('button');
      main.type = 'button';
      main.className = 'categoryPickerRowMain';
      main.textContent = label;
      main.addEventListener('click', function () {
        if (pole && pole.secteurs && pole.secteurs.length) {
          commitPoleAndDrill(pole);
          return;
        }
        // 22 septembre 2026, demande d'Emilien : un pôle SANS secteur (donc
        // affiché ici avec `secteur` = lui-même et son bouton Visualiser, voir
        // l'appel buildRow(..., c, c) plus bas) doit rester ouvert et se
        // teinter en violet exactement comme un secteur — pas seulement quand
        // on est déjà drillé (state.drill).
        // 30 sept. 2026 (Gaspard CH·04/CH·08) : le choix final referme le menu.
        commit(rowValue);
      });
      row.appendChild(main);

      // Le bouton « Visualiser » n'apparaît que si `onVisualiser` est fourni.
      if (secteur && onVisualiser) {
        var visBtn = document.createElement('button');
        visBtn.type = 'button';
        visBtn.className = 'categoryPickerVisualiserBtn';
        visBtn.textContent = t('Visualiser');
        visBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          // 22 septembre 2026, demande d'Emilien : « lorsque l'utilisateur
          // n'a créé que des pôles [...] et n'a pas créé de secteur [...]
          // alors automatiquement le bouton visualiser [...] s'applique à
          // l'identique pour les pôles que pour les secteurs » — deux
          // contextes possibles ici : drillé sur les secteurs d'un pôle
          // (state.drill posé, comportement du 21 septembre, inchangé), ou
          // pôle SANS secteur affiché directement au niveau racine (voir
          // l'appel buildRow(..., c, c) plus bas) — `pole` porte alors ce
          // même pôle et sert de repli.
          var owningPole = state.drill || pole;
          var poleIndex = state.list.indexOf(owningPole);
          var poleLabel = owningPole ? owningPole.label : secteur.label;
          onVisualiser(secteur.key, secteur.label, poleLabel, poleIndex);
        });
        row.appendChild(visBtn);
      }

      return row;
    }

    function render() {
      container.innerHTML = '';

      // 22 septembre 2026, demande d'Emilien (capture d'écran à l'appui) :
      // « supprimer la case supérieure avec l'inscription du pôle » — sur
      // ses deux captures, le libellé du pôle apparaissait À LA FOIS dans ce
      // bouton fermé ET en surbrillance dans la liste rouverte juste en
      // dessous (violet plein, voir .categoryPickerRow--selected) : pure
      // redondance. Ce bouton ne s'affiche donc plus qu'à l'état FERMÉ ; une
      // fois le panneau ouvert, la liste elle-même (avec sa ligne en
      // surbrillance et, si drillé, le bouton « ← Tous les pôles ») est le
      // seul affichage — recliquer la ligne déjà sélectionnée referme
      // (commit()/close()), exactement comme choisir une nouvelle valeur.
      if (!state.open) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'categoryPickerBtn';
        btn.setAttribute('aria-expanded', 'false');
        var labelSpan = document.createElement('span');
        labelSpan.textContent = labelFor(state.current) || t('Aucun pôle sélectionné...');
        btn.appendChild(labelSpan);
        btn.appendChild(TMT.ui.chev(false));
        btn.addEventListener('click', function () {
          // Ouverture : si la sélection en cours est un secteur, entrer
          // directement dans la liste de ses secteurs (évite un clic
          // supplémentaire pour revoir sa propre sélection en surbrillance).
          state.drill = state.current ? poleOf(state.current) : null;
          state.open = true;
          render();
        });
        container.appendChild(btn);
        return;
      }

      var panel = document.createElement('div');
      panel.className = 'categoryPickerPanel';

      if (state.drill) {
        var back = document.createElement('button');
        back.type = 'button';
        back.className = 'categoryPickerBack';
        back.textContent = '← ' + t('Tous les pôles');
        back.addEventListener('click', function () { state.drill = null; render(); });
        panel.appendChild(back);

        panel.appendChild(buildRow(t('Aucun secteur sélectionné...'), state.drill.key, null));
        (state.drill.secteurs || []).forEach(function (s) {
          panel.appendChild(buildRow(s.label, s.key, s));
        });
      } else {
        panel.appendChild(buildRow(t('Aucun pôle sélectionné...'), null, null));
        state.list.forEach(function (c) {
          // 22 septembre 2026, demande d'Emilien : « lorsque l'utilisateur
          // n'a créé que des pôles [...] et n'a pas créé de secteur [...]
          // alors automatiquement le bouton visualiser et tout le mécanisme
          // [...] s'applique à l'identique pour les pôles que pour les
          // secteurs. Si 1 pôle n'a pas de secteur mais que les autres en
          // ont alors le bouton visualiser apparaît uniquement pour ce
          // pôle. » — un pôle sans secteur ne drille jamais (ci-dessus,
          // pole.secteurs vide), ses tâches sont donc directement les
          // siennes : il reçoit le bouton Visualiser comme une ligne de
          // secteur (buildRow(..., c, c) — `c` sert à la fois de "secteur"
          // pour le bouton et de "pole" pour le clic). Un pôle QUI A des
          // secteurs garde son comportement inchangé (pas de bouton ici, il
          // drille — le bouton apparaît sur SES secteurs une fois drillé).
          var hasSecteurs = c.secteurs && c.secteurs.length;
          panel.appendChild(buildRow(c.label, c.key, hasSecteurs ? null : c, c));
        });
      }

      container.appendChild(panel);
    }

    return {
      setList: function (list, current) {
        state.list = list || [];
        state.current = current && current.key ? String(current.key) : null;
        state.open = false;
        state.drill = null;
        render();
      },
      setCurrentKey: function (key) {
        state.current = key ? String(key) : null;
        if (!state.open) render();
      },
    };
  }

  var chronoCategoryPicker = createCategoryPicker($('chronoCategoryPicker'), function (value) {
    $('chronoCategoryMsg').textContent = '';
    // 23 septembre 2026 : chrono démarré hors ligne — inconnu du serveur,
    // le choix est gardé localement et envoyé avec le démarrage.
    var offlineRec = loadOfflineChrono();
    if (offlineRec && offlineRec.origin === 'offline' && !offlineRec.stop) {
      offlineRec.category = value ? { key: value, label: '' } : null;
      saveOfflineChrono(offlineRec);
      chronoRunningCategory = offlineRec.category;
      return;
    }
    api('POST', '/api/timer/category', { userId: profile.id, category: value })
      .then(function (data) { chronoRunningCategory = data.category || null; })
      .catch(function (err) {
        $('chronoCategoryMsg').textContent = err.message;
        // Le serveur a refusé : on remet le widget sur ce qu'il porte
        // vraiment, plutôt que de laisser l'écran mentir sur l'état réel.
        chronoCategoryPicker.setCurrentKey(chronoRunningCategory ? chronoRunningCategory.key : null);
      });
  }, null); // 28 septembre 2026 : demande d'Emilien de supprimer entièrement
  // l'option de visualisation des tâches depuis le Chrono (elle avait déjà
  // été retirée de l'étape Arrêt le 22 septembre ; `stopCategoryPicker`
  // passait déjà `null` ici). `buildRow` (createCategoryPicker) ne construit
  // le bouton Visualiser que si `onVisualiser` est fourni — passer `null`
  // suffit donc à faire disparaître le bouton dans tous les contextes du
  // sélecteur pôle/secteur, sans dupliquer `buildRow`/`render()`. Le choix
  // d'un pôle ou d'un secteur pour l'enregistrement du chrono reste inchangé
  // (commitStay/teinte violette/panneau qui reste ouvert).

  function renderChronoCategorySelector(activity, category) {
    var wrap = $('chronoCategoryWrap');
    $('chronoCategoryMsg').textContent = '';
    wrap.classList.add('hidden');
    // Rend une promesse (au lieu de ne rien rendre) pour que l'appelant
    // puisse attendre que le sélecteur soit peuplé — voir enterRunning().
    if (!activity) return Promise.resolve();
    return fetchChronoCategories(activity.id).then(function (list) {
      // Garde anti-réponse-en-vol : l'activité a pu changer entre-temps.
      if (chronoRunningActivityId !== activity.id) return;
      if (!list.length && !(category && category.key)) return;
      chronoCategoryPicker.setList(list, category);
      wrap.classList.remove('hidden');
    });
  }

  function enterRunning(activity, startTimeIso, category) {
    $('runningActivityLabel').textContent = activity.name;
    $('runningActivityLabel').style.backgroundColor = activity.color;
    $('runningActivityLabel').style.color = 'var(--bg)'; // en creux comme les boutons du Chrono (5 déc. 2026)
    chronoRunningActivityId = activity.id;
    chronoRunningCategory = category || null;
    chronoRunningActivityColor = activity.color;
    var categoriesReady = renderChronoCategorySelector(activity, chronoRunningCategory);
    startLiveTimer(startTimeIso);
    closeStopConfirm();
    showChronoBlock('chronoRunning');
    // Rendue pour que l'appelant puisse attendre que TOUT le bloc "chrono en
    // cours" soit peint, sélecteur de catégorie compris (voir showApp() :
    // l'écran de chargement ne s'efface pas avant). Les autres appelants
    // ignorent simplement la valeur de retour, comme avant.
    return categoriesReady;
  }

  // Rend sa promesse depuis le 4 septembre 2026 : showApp() attend qu'elle
  // soit retombée avant d'effacer l'écran de chargement, sans quoi l'app
  // s'ouvre sur la grille des activités puis bascule sur le chronomètre une
  // fois la réponse arrivée — c'est exactement le clignotement signalé par
  // Emilien (« voir les activités lorsque le chrono est déjà lancé »).
  function showChronoIdle() {
    stopLiveTimer();
    chronoRunningActivityId = null;
    chronoRunningCategory = null;
    chronoRunningActivityColor = null;
    renderActivityGrid();
    showChronoBlock('chronoIdle');
  }

  // 23 septembre 2026 (chrono hors ligne) : affiche l'état LOCAL tant que
  // la synchronisation n'a pas pu se faire.
  function showLocalChrono(rec) {
    if (!rec || rec.stop) {
      showChronoIdle();
      if (rec && rec.stop) $('chronoStatus').textContent = t('Session enregistrée hors ligne — elle sera synchronisée au retour du réseau.');
      return;
    }
    var ready = enterRunning(rec.activity, rec.startTime, rec.category);
    $('chronoStatus').textContent = t('Hors ligne — le chrono sera synchronisé au retour du réseau.');
    return ready;
  }

  function syncChronoStatus() {
    var rec = loadOfflineChrono();
    if (offlineChronoHasPending(rec) || loadChronoDone().length) {
      return flushOfflineChrono().then(function (ok) {
        if (!ok) return showLocalChrono(loadOfflineChrono());
        return syncChronoStatusFromServer();
      });
    }
    return syncChronoStatusFromServer();
  }

  function syncChronoStatusFromServer() {
    var sentAt = Date.now();
    return api('GET', '/api/timer/status?userId=' + profile.id).then(function (data) {
      noteServerNow(data.serverNow, sentAt);
      if (!data.running) {
        saveOfflineChrono(null);
        showChronoIdle();
        return;
      }
      // Copie locale du chrono serveur (voir CHRONO HORS LIGNE plus haut).
      saveOfflineChrono({ origin: 'server', activity: data.activity, startTime: data.startTime, category: data.category || null, stop: null });
      // Même chrono déjà affiché (retour au premier plan) : on ne refait pas l'écran, sinon le récapitulatif d'arrêt en cours de saisie se ferme.
      if (chronoRunningActivityId === data.activity.id && timerStartMs === new Date(data.startTime).getTime() &&
          (chronoRunningCategory ? chronoRunningCategory.key : null) === (data.category ? data.category.key : null) &&
          !$('chronoRunning').classList.contains('hidden')) return;
      return enterRunning(data.activity, data.startTime, data.category);
    }).catch(function (err) {
      var rec = err && err.offline ? loadOfflineChrono() : null;
      if (rec) return showLocalChrono(rec);
      showChronoBlock('chronoIdle');
    });
  }

  // 21 septembre 2026 : le choix se fait désormais via chronoCategoryPicker
  // (voir sa création plus haut, juste avant renderChronoCategorySelector) —
  // même appel POST /api/timer/category qu'avant, seul le déclencheur change.

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && profile) syncChronoStatus();
  });

  function startActivity(activity) {
    $('chronoStatus').textContent = '';
    parkPendingChronoStop();
    // 23 septembre 2026 : sans réseau, démarrage local (voir CHRONO HORS LIGNE).
    if (navigator.onLine === false) { startOfflineChrono(activity); return; }
    var startSentAt = Date.now();
    api('POST', '/api/timer/start', { userId: profile.id, activityId: activity.id })
      .then(function (data) {
        noteServerNow(data.serverNow, startSentAt);
        saveOfflineChrono({ origin: 'server', activity: data.activity, startTime: data.startTime, category: data.category || null, stop: null });
        enterRunning(data.activity, data.startTime, data.category);
        try { $('stopBtn').focus({ preventScroll: true }); } catch (e) { /* ignoré */ } // la grille disparaît : le focus clavier passe sur STOP
      })
      .catch(function (err) {
        if (err.offline) { startOfflineChrono(activity, err.timedOut ? startSentAt : 0); return; }
        $('chronoStatus').textContent = err.message;
      });
  }

  // STOP n'enregistre plus directement la session : il affiche d'abord un
  // récapitulatif des heures de début/fin (pré-remplies, modifiables) qu'il
  // faut valider — voir #stopConfirmPanel. Annuler laisse le chrono tourner
  // sans rien changer.
  // Inclut les secondes (pas seulement HH:mm) — sans ça, une session
  // démarrée/arrêtée à moins d'une minute d'écart se retrouvait avec des
  // champs identiques une fois arrondis à la minute, et "Valider" restait
  // bloqué ("l'heure de fin doit être après le début") alors que la session
  // avait bien duré quelques secondes. Voir aussi step="1" sur les champs
  // heure dans index.html : sans cet attribut, le sélecteur natif du
  // navigateur ignore de toute façon les secondes qu'on lui donne.
  //
  // Chaque heure est représentée par DEUX champs natifs séparés (date +
  // heure, 31 août 2026, demande d'Emilien) plutôt qu'un seul
  // <input type="datetime-local"> : ça évite le débordement déjà rencontré
  // avec ce type de champ, et surtout ça permet de donner à la date une
  // largeur volontairement plus petite qu'à l'heure via CSS
  // (.stopDateInput/.stopTimeInput) — impossible à contrôler avec un champ
  // combiné, dont on ne peut pas styler les segments internes séparément.
  // Conservée telle quelle : utilisée par l'édition d'une session dans
  // l'historique (voir plus bas), qui garde un unique champ datetime-local
  // — seul le récapitulatif du STOP passe aux deux champs séparés ci-dessous.
  function toDatetimeLocalValue(dateLike) {
    var d = new Date(dateLike);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function toDateValue(dateLike) {
    var d = new Date(dateLike);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function toTimeValue(dateLike) {
    var d = new Date(dateLike);
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  // Recombine les deux champs (date incomplète ou absente si l'un des deux
  // n'est pas encore rempli) en un seul Date, ou une Date invalide sinon —
  // même contrat que `new Date(datetimeLocalValue)` utilisé auparavant.
  function combineDateTime(dateStr, timeStr) {
    if (!dateStr || !timeStr) return new Date(NaN);
    return new Date(dateStr + 'T' + timeStr);
  }
  var stopExact = null;
  function stopDateOf(which) {
    var d = $(which === 'start' ? 'stopStartDateInput' : 'stopEndDateInput').value, tm = $(which === 'start' ? 'stopStartTimeInput' : 'stopEndTimeInput').value;
    if (stopExact && stopExact[which] && d + 'T' + tm === stopExact[which].key && isFinite(stopExact[which].ms)) return new Date(stopExact[which].ms);
    return combineDateTime(d, tm);
  }

  function updateStopDurationLabel() {
    var start = stopDateOf('start');
    var end = stopDateOf('end');
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
      $('stopDurationLabel').textContent = t('Durée : —');
      $('stopConfirmMsg').textContent = (!isNaN(start.getTime()) && !isNaN(end.getTime()) && end <= start) ? t('La fin doit suivre le début.') : ''; // 11 : explique le bouton grisé
      $('stopConfirmBtn').disabled = true;
      return;
    }
    $('stopConfirmBtn').disabled = false;
    $('stopConfirmMsg').textContent = '';
    var totalSeconds = Math.round((end - start) / 1000);
    var durationLabel;
    if (totalSeconds < 60) {
      // Moins d'une minute : afficher les secondes plutôt que "0h00", qui
      // donnerait l'impression trompeuse qu'aucune durée n'a été enregistrée.
      durationLabel = totalSeconds + ' s';
    } else {
      var totalMinutes = Math.floor(totalSeconds / 60);
      durationLabel = Math.floor(totalMinutes / 60) + 'h' + pad(totalMinutes % 60);
    }
    $('stopDurationLabel').textContent = t('Durée : {duration}', { duration: durationLabel });
  }

  // 21 septembre 2026 : même widget que le sélecteur du chrono en cours
  // (createCategoryPicker), mais son commit ne fait qu'écrire
  // stopCategoryPickerValue — la valeur choisie n'est envoyée qu'à la
  // validation du récapitulatif (stopConfirmBtn ci-dessous), jamais tout de
  // suite, contrairement au sélecteur du chrono en cours qui appelle
  // /api/timer/category immédiatement.
  var stopCategoryPickerValue = null;
  // 22 septembre 2026, demande d'Emilien : plus de bouton/mécanisme
  // Visualiser à l'étape Arrêt — `onVisualiser` à `null` (voir la garde
  // correspondante dans buildRow ci-dessus).
  var stopCategoryPicker = createCategoryPicker($('stopCategoryPicker'), function (value) {
    stopCategoryPickerValue = value;
  }, null);

  // Raccourci Temps vers Capital (18 déc. 2026) : « Rentrée » / « Dépense » facultatives, saisies dans le récapitulatif de l'arrêt et enregistrées dans la Comptabilité de l'activité (route /api/compta/entries, la même que l'écran Comptabilité). Ligne absente si l'activité n'a pas la compta allumée.
  var stopComptaKind = null;
  function stopComptaPaint() {
    $('stopComptaIn').setAttribute('aria-pressed', stopComptaKind === 'in' ? 'true' : 'false');
    $('stopComptaOut').setAttribute('aria-pressed', stopComptaKind === 'out' ? 'true' : 'false');
    $('stopComptaAmount').classList.toggle('hidden', !stopComptaKind);
  }
  function stopComptaPick(kind) {
    stopComptaKind = stopComptaKind === kind ? null : kind;
    if (!stopComptaKind) $('stopComptaAmount').value = '';
    stopComptaPaint();
    if (stopComptaKind) $('stopComptaAmount').focus();
  }
  $('stopComptaIn').addEventListener('click', function () { stopComptaPick('in'); });
  $('stopComptaOut').addEventListener('click', function () { stopComptaPick('out'); });
  function stopComptaCents() {
    var s = $('stopComptaAmount').value.replace(/\s/g, '').replace(',', '.');
    if (!stopComptaKind || !s) return 0;
    if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
    var c = Math.round(parseFloat(s) * 100);
    return c > 0 ? c : 0;
  }
  // Après l'arrêt enregistré : l'entrée de compta, à la date de l'arrêt. Un échec ne défait jamais l'arrêt : message court, montant rappelé.
  function postStopCompta(activityId, endDate, kind, cents) {
    var body = { activityId: activityId, date: toDateValue(endDate) };
    if (kind === 'in') { body.type = 'enc'; body.card = cents; body.cash = 0; }
    else { body.type = 'ach'; body.supplier = $('runningActivityLabel').textContent || t('Dépense'); body.category = '6400'; body.amount = cents; body.taxMode = 'detaxe'; body.tpsNo = ''; body.tvqNo = ''; body.paid = true; }
    return fetch('/api/compta/entries', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw new Error('compta'); })
      .catch(function () {
        $('chronoStatus').textContent = t('Arrêt enregistré, mais la saisie de compta a échoué ({kind} {amount}).', { kind: t(kind === 'in' ? 'Rentrée' : 'Dépense'), amount: (cents / 100).toFixed(2).replace('.', ',') + ' $' });
      });
  }

  function openStopConfirm() {
    $('stopConfirmMsg').textContent = '';
    stopComptaKind = null; $('stopComptaAmount').value = ''; stopComptaPaint();
    var comptaActs = ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a && a.id === chronoRunningActivityId && a.comptaOn === true; });
    $('stopComptaWrap').classList.toggle('hidden', !comptaActs.length);
    // Dernière chance de corriger la catégorie avant d'enregistrer (demande
    // d'Emilien). Le bloc reste masqué s'il n'y a rien à proposer — et dans ce
    // cas le STOP n'envoie PAS le champ, pour ne jamais effacer par omission
    // un rattachement que l'écran n'a pas pu afficher.
    $('stopCategoryWrap').classList.add('hidden');
    stopCategoryPickerValue = chronoRunningCategory ? chronoRunningCategory.key : null;
    if (chronoRunningActivityId) {
      (function (activityId) {
        fetchChronoCategories(activityId).then(function (list) {
          if (chronoRunningActivityId !== activityId) return;
          if (!list.length && !chronoRunningCategory) return;
          stopCategoryPicker.setList(list, chronoRunningCategory);
          $('stopCategoryWrap').classList.remove('hidden');
        });
      })(chronoRunningActivityId);
    }
    $('stopStartDateInput').value = toDateValue(timerStartMs);
    $('stopStartTimeInput').value = toTimeValue(timerStartMs);
    var now = new Date(nowMs());
    $('stopEndDateInput').value = toDateValue(now);
    $('stopEndTimeInput').value = toTimeValue(now);
    // Instants exacts gardés : tant qu'un champ n'est pas modifié, on envoie l'instant exact (l'heure locale seule est ambiguë au retour à l'heure normale : 01:30 existe deux fois).
    stopExact = {
      start: { key: $('stopStartDateInput').value + 'T' + $('stopStartTimeInput').value, ms: new Date(timerStartMs).getTime() },
      end: { key: $('stopEndDateInput').value + 'T' + $('stopEndTimeInput').value, ms: now.getTime() },
    };
    updateStopDurationLabel();
    $('stopBtn').classList.add('hidden');
    $('chronoRunning').classList.add('stopConfirming');
    $('stopConfirmPanel').classList.remove('hidden');
  }

  function closeStopConfirm() {
    $('stopConfirmPanel').classList.add('hidden');
    $('chronoRunning').classList.remove('stopConfirming');
    $('stopBtn').classList.remove('hidden');
  }

  $('stopBtn').addEventListener('click', openStopConfirm);
  $('stopStartDateInput').addEventListener('input', updateStopDurationLabel);
  $('stopStartTimeInput').addEventListener('input', updateStopDurationLabel);
  $('stopEndDateInput').addEventListener('input', updateStopDurationLabel);
  $('stopEndTimeInput').addEventListener('input', updateStopDurationLabel);
  $('stopCancelBtn').addEventListener('click', closeStopConfirm);
  $('stopCloseBtn').addEventListener('click', closeStopConfirm);

  $('stopConfirmBtn').addEventListener('click', function () {
    var startDate = stopDateOf('start');
    var endDate = stopDateOf('end');
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      $('stopConfirmMsg').textContent = t('Heures invalides.');
      return;
    }
    if (endDate <= startDate) {
      $('stopConfirmMsg').textContent = t("L'heure de fin doit être après l'heure de début.");
      return;
    }
    var comptaCents = $('stopComptaWrap').classList.contains('hidden') ? 0 : stopComptaCents();
    if (comptaCents === null) { $('stopConfirmMsg').textContent = t('Montant invalide.'); return; }
    var comptaKind = comptaCents ? stopComptaKind : null, comptaActivityId = chronoRunningActivityId;
    $('stopConfirmBtn').disabled = true;
    $('stopCancelBtn').disabled = true;
    var stopPayload = {
      userId: profile.id,
      startTime: startDate.toISOString(),
      endTime: endDate.toISOString(),
    };
    // Champ envoyé UNIQUEMENT si le sélecteur a pu être affiché. Absent, le
    // serveur garde la catégorie choisie pendant la session — c'est
    // volontairement l'inverse d'un `null` implicite, qui détacherait.
    if (!$('stopCategoryWrap').classList.contains('hidden')) {
      stopPayload.category = stopCategoryPickerValue || null;
    }
    // 23 septembre 2026 (chrono hors ligne) : arrêt gardé localement quand
    // le serveur est injoignable (ou que le chrono n'y existe pas encore).
    function stopLocally() {
      var rec = loadOfflineChrono();
      if (!rec) {
        rec = {
          origin: 'server',
          activity: { id: chronoRunningActivityId, name: $('runningActivityLabel').textContent, color: chronoRunningActivityColor },
          startTime: new Date(timerStartMs).toISOString(),
          category: chronoRunningCategory,
          stop: null,
        };
      }
      rec.stop = { startTime: stopPayload.startTime, endTime: stopPayload.endTime };
      if (stopPayload.category !== undefined) rec.stop.category = stopPayload.category;
      saveOfflineChrono(rec);
      closeStopConfirm();
      showLocalChrono(rec);
      flushOfflineChrono().then(function (ok) { if (ok) syncChronoStatusFromServer(); });
      if (comptaKind) postStopCompta(comptaActivityId, endDate, comptaKind, comptaCents);
    }
    var localRec = loadOfflineChrono();
    if (localRec && localRec.origin === 'offline') {
      stopLocally();
      $('stopConfirmBtn').disabled = false;
      $('stopCancelBtn').disabled = false;
      return;
    }
    api('POST', '/api/timer/stop', stopPayload)
      .then(function (data) {
        saveOfflineChrono(null);
        stopLiveTimer();
        chronoRunningActivityId = null;
        chronoRunningCategory = null;
        chronoRunningActivityColor = null;
        $('chronoStatus').textContent = t(data.message) + ' (' + data.elapsed + ')';
        renderActivityGrid();
        showChronoBlock('chronoIdle');
        closeStopConfirm();
        // Si l'historique est déjà ouvert, la session qui vient d'être
        // enregistrée doit y apparaître immédiatement sans qu'il faille
        // refermer/rouvrir le panneau.
        if (!$('chronoHistoryPanel').classList.contains('hidden')) loadChronoHistory();
        if (comptaKind) postStopCompta(comptaActivityId, endDate, comptaKind, comptaCents);
      })
      .catch(function (err) {
        if (err.offline) { stopLocally(); return; }
        $('stopConfirmMsg').textContent = err.message;
        // Chrono peut-être déjà arrêté depuis un autre appareil : on relit l'état du serveur (le message reste dit dans l'écran d'attente).
        var shownMsg = err.message;
        syncChronoStatusFromServer().then(function () {
          if ($('chronoRunning').classList.contains('hidden')) $('chronoStatus').textContent = shownMsg;
        });
      })
      .finally(function () {
        $('stopConfirmBtn').disabled = false;
        $('stopCancelBtn').disabled = false;
      });
  });

  // buildHistoryCard(entry, onDeleted) a été retirée le 4 septembre 2026 en
  // même temps que la section "Mes notes" du Profil (demande d'Emilien), dont
  // elle était l'unique appelante depuis le retrait de l'historique de la
  // semaine du Chrono. Ne pas la confondre avec buildChronoHistoryEntry
  // ci-dessous, qui est une fonction distincte, toujours utilisée par le
  // panneau "Historique" du Chrono et laissée strictement inchangée.

  // ===================== HISTORIQUE MODIFIABLE (Chrono) =====================
  // Demande d'Emilien (29 août 2026) : pouvoir corriger la date/l'heure d'une
  // session déjà enregistrée, ou la supprimer, depuis l'onglet Chrono —
  // explicitement séparé de buildHistoryCard (retirée le 4 septembre 2026
  // avec la section "Mes notes" — voir le commentaire juste au-dessus). Les
  // deux fonctions étaient indépendantes : la suppression de l'une n'a rien
  // changé à celle-ci.
  // 28 septembre 2026 (suite, même jour) — demande directe d'Emilien :
  // « appliquer à l'historique des enregistrements du Chrono le même
  // principe que celui qu'on vient d'appliquer à l'Historique de la page
  // Objectifs [...] adapte le principe aux champs propres au Chrono ». Ce
  // gabarit compact (grouper par jour + ligne resserrée avec actions en
  // icônes) a d'abord été construit pour C. Objectifs — PAGE 1
  // (renderGoalsTasksHistory/buildGoalsTasksHistoryRow, public/js/
  // objectifs-page1.js, encart « suite (9)/(11) » de
  // noesis-timetracker-chantiers-en-cours.md) — RÉUTILISÉ ici tel quel,
  // jamais recopié : les classes .historyDayHeader/.historyDayList/
  // .historyEntryCompact/.historyRowTop/.historyRowLabel/.historyRowIconBtn/
  // .historyRowMeta vivent dans public/css/objectifs-page1.css mais sont
  // chargées EN MÊME TEMPS que ce fichier (tous les CSS/JS de index.html
  // sont chargés sans condition, jamais par onglet) — aucune classe n'est
  // dupliquée ici. Adapté aux champs propres au Chrono (absents côté
  // Objectifs, qui n'a ni plage horaire ni pièce jointe, et dont les tâches
  // n'ont pas de "note" séparée) : plage horaire + durée, note, pièces
  // jointes déjà attachées — tous conservés, réagencés en ligne compacte.
  // `.historyEntry` (l'ANCIEN gabarit plein format, boutons Modifier/
  // Supprimer pleine largeur) N'EST PAS touché : cette fonction n'émet plus
  // cette classe, mais elle reste utilisée telle quelle par le flux "En ce
  // moment" de Communauté (voir styles.css, ~ligne 886) — un autre
  // appelant, un autre territoire.

  function buildChronoHistoryEntry(entry, onChanged) {
    var row = document.createElement('div');
    row.className = 'historyEntryCompact';

    var activity = activitiesCache.find(function (a) { return a.id === entry.activityId; }) || { name: entry.activity, color: '#CCCCCC' };

    // Plage horaire seule (HH:MM → HH:MM) : le jour est désormais porté une
    // seule fois par l'en-tête de groupe (.historyDayHeader, voir
    // renderChronoHistory) — avant ce chantier, chaque carte répétait sa
    // propre date en toutes lettres.
    function timeRangeLabel() {
      var s = new Date(entry.startTime), e = new Date(entry.endTime);
      return pad(s.getHours()) + ':' + pad(s.getMinutes()) + ' → ' + pad(e.getHours()) + ':' + pad(e.getMinutes());
    }

    // `display` (comme côté Objectifs) : tout ce qui se voit en lecture,
    // remplacé par `editFields` pendant l'édition — jamais les deux affichés
    // en même temps. Pas de style dédié (`.historyRowDisplay`, simple
    // conteneur), même convention que le gabarit d'origine.
    var display = document.createElement('div');
    display.className = 'historyRowDisplay';

    var top = document.createElement('div');
    top.className = 'historyRowTop';
    var dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = activity.color;
    top.appendChild(dot);

    var label = document.createElement('span');
    label.className = 'historyRowLabel';
    label.textContent = entry.activity;
    top.appendChild(label);

    var duration = document.createElement('span');
    duration.className = 'meta';
    duration.textContent = formatHM(entry.durationSeconds);
    top.appendChild(duration);

    var editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'historyRowIconBtn';
    editBtn.setAttribute('aria-label', t('Modifier'));
    editBtn.innerHTML = TMT.ui.editIcon();
    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'cmpRemove cmpRemove--corner';
    delBtn.setAttribute('aria-label', t('Supprimer'));
    top.appendChild(editBtn);
    display.appendChild(top);

    var metaLine = document.createElement('div');
    metaLine.className = 'historyRowMeta';
    // La catégorie rattachée s'affiche À CÔTÉ de la plage horaire, jamais
    // mêlée à elle : c'est un classement, pas une mesure. (17 septembre
    // 2026 : remplace le sous-projet, entry.categoryLabel au lieu de
    // entry.subProjectName — voir decorateWithCategory, server/routes/history.js.)
    metaLine.textContent = timeRangeLabel() + (entry.categoryLabel ? ' · ' + entry.categoryLabel : '');
    display.appendChild(metaLine);

    if (entry.note) {
      var noteEl = document.createElement('div');
      noteEl.className = 'note';
      noteEl.textContent = entry.note;
      display.appendChild(noteEl);
    }

    // 28 septembre 2026 (passage précédent), demande d'Emilien : « supprimer
    // l'icône épingle avec la possibilité d'insérer des photos [...] dans les
    // activités enregistrées. C'est inutile. Et relié à rien. » — le bouton
    // trombone, l'input caché et l'envoi (`POST /api/history/:id/attachments`)
    // avaient déjà été retirés de cette carte à ce moment-là. Des pièces
    // jointes déjà attachées avant ce retrait (s'il en existe) restent
    // affichées ci-dessous, consultables et supprimables (`attachBox`,
    // inchangé) — seule la possibilité d'en AJOUTER de nouvelles reste
    // absente. La route serveur elle-même n'est pas touchée (convention du
    // projet : masquer côté client, ne pas supprimer côté serveur).
    var attachBox = document.createElement('div');
    attachBox.className = 'attachmentList';
    display.appendChild(attachBox);

    function refreshEntryAttachments() {
      renderAttachmentList(attachBox, entry.attachments, function (removedId) {
        entry.attachments = (entry.attachments || []).filter(function (a) { return a.id !== removedId; });
        refreshEntryAttachments();
      });
    }
    refreshEntryAttachments();

    row.appendChild(display);

    var editFields = document.createElement('div');
    editFields.className = 'historyEditFields hidden';
    editFields.innerHTML =
      '<p class="stopFieldLabel">' + t('Heure de début') + '</p>' +
      '<input type="datetime-local" class="historyEditStart" step="1">' +
      '<p class="stopFieldLabel">' + t('Heure de fin') + '</p>' +
      '<input type="datetime-local" class="historyEditEnd" step="1">' +
      // Corriger la catégorie d'une session déjà enregistrée — y compris
      // d'une session ANTÉRIEURE à ce chantier, donc sans rattachement
      // (arbitrage d'Emilien : « oui, toutes les sessions »). Toujours
      // proposé : une activité a toujours au moins une catégorie (17
      // septembre 2026, remplace le sous-projet — voir le commentaire de
      // #chronoCategoryWrap plus haut dans ce fichier).
      '<div class="historyEditCategoryWrap hidden">' +
        '<p class="stopFieldLabel">' + t('Pôle') + '</p>' +
        '<select class="historyEditCategory subProjectSelect"></select>' +
      '</div>' +
      '<p class="historyEditMsg msg"></p>' +
      '<div class="rowActions">' +
        '<button type="button" class="iconBtn historyEditCancel">' + t('Annuler') + '</button>' +
        '<button type="button" class="iconBtn historyEditSave">' + t('Enregistrer') + '</button>' +
      '</div>';
    row.appendChild(editFields);
    // R32 : croix rouge officielle en haut à droite de la zone d'édition (plus de corbeille).
    editFields.appendChild(delBtn);

    var startInput = editFields.querySelector('.historyEditStart');
    var endInput = editFields.querySelector('.historyEditEnd');
    var editMsg = editFields.querySelector('.historyEditMsg');
    var saveBtn = editFields.querySelector('.historyEditSave');
    var cancelBtn = editFields.querySelector('.historyEditCancel');
    var categoryWrap = editFields.querySelector('.historyEditCategoryWrap');
    var categorySelect = editFields.querySelector('.historyEditCategory');

    editBtn.addEventListener('click', function () {
      editMsg.textContent = '';
      startInput.value = toDatetimeLocalValue(entry.startTime);
      endInput.value = toDatetimeLocalValue(entry.endTime);
      categoryWrap.classList.add('hidden');
      fetchChronoCategories(entry.activityId).then(function (list) {
        var current = entry.goalCategory
          ? { key: entry.goalCategory, label: entry.categoryLabel }
          : null;
        if (!list.length && !current) return;
        fillCategorySelect(categorySelect, list, current);
        categoryWrap.classList.remove('hidden');
      });
      // Même bascule que buildGoalsTasksHistoryRow (Objectifs) : `display`
      // masqué, `editFields` affiché, `.isEditing` pour l'encadré visuel —
      // remplace l'ancienne bascule editFields/actions (boutons pleine
      // largeur, retirés de cette carte).
      row.classList.add('isEditing');
      display.classList.add('hidden');
      editFields.classList.remove('hidden');
    });
    cancelBtn.addEventListener('click', function () {
      row.classList.remove('isEditing');
      editFields.classList.add('hidden');
      display.classList.remove('hidden');
    });
    saveBtn.addEventListener('click', function () {
      var newStart = new Date(startInput.value);
      var newEnd = new Date(endInput.value);
      if (isNaN(newStart.getTime()) || isNaN(newEnd.getTime())) {
        editMsg.textContent = t('Heures invalides.');
        return;
      }
      if (newEnd <= newStart) {
        editMsg.textContent = t("L'heure de fin doit être après l'heure de début.");
        return;
      }
      var oldMs = new Date(entry.endTime) - new Date(entry.startTime);
      var deltaMs = Math.abs((newEnd - newStart) - oldMs);
      // Garde-fou (tâche 1348) : le serveur refuse les heures incohérentes
      // (message affiché ici, l'écran reste ouvert) ; ici on demande une
      // confirmation centrée si la durée change de plus de 4 h.
      if (deltaMs > 4 * 3600 * 1000) {
        TMT.confirmDelete({
          title: t('Confirmer la modification'),
          text: t('La durée de cette entrée change de plus de 4 h. Confirmer ?'),
          confirmLabel: t('Confirmer'),
          onConfirm: function () { doSave(); return Promise.resolve(); },
        });
        return;
      }
      doSave();
      function doSave() {
      saveBtn.disabled = true;
      cancelBtn.disabled = true;
      var payload = {
        userId: profile.id,
        startTime: newStart.toISOString(),
        endTime: newEnd.toISOString(),
      };
      // Même règle qu'au STOP : champ envoyé seulement si le sélecteur a pu
      // être affiché, pour ne jamais détacher par omission.
      if (!categoryWrap.classList.contains('hidden')) {
        payload.category = categorySelect.value || null;
      }
      api('PUT', '/api/history/' + entry.id, payload)
        .then(function () { onChanged(); })
        .catch(function (err) {
          editMsg.textContent = err.message;
          saveBtn.disabled = false;
          cancelBtn.disabled = false;
        });
      }
    });

    delBtn.addEventListener('click', function () {
      TMT.ui.confirm(t('Supprimer définitivement cet enregistrement ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
      api('DELETE', '/api/history/' + entry.id + '?userId=' + profile.id).then(onChanged).catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
    });
    });

    return row;
  }

  // Même algorithme que mondayOf() côté serveur (server/lib/dates.js) — lundi
  // de la semaine contenant la date de référence — pour afficher un libellé
  // de semaine cohérent avec la période réellement demandée à l'API.
  function chronoHistoryWeekLabel(offset) {
    var ref = new Date();
    ref.setDate(ref.getDate() - offset * 7);
    var day = ref.getDay();
    var diff = day === 0 ? -6 : 1 - day;
    var monday = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + diff);
    var sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    if (offset === 0) return t('Cette semaine');
    var fmt = function (d) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); };
    return fmt(monday) + ' – ' + fmt(sunday);
  }

  function loadChronoHistory() {
    if (!profile) return;
    var ref = new Date();
    ref.setDate(ref.getDate() - currentHistoryWeekOffset * 7);
    var isoRef = ref.getFullYear() + '-' + pad(ref.getMonth() + 1) + '-' + pad(ref.getDate());
    api('GET', '/api/history?userId=' + profile.id + '&period=week&date=' + isoRef).then(renderChronoHistory);
  }

  // 28 septembre 2026 (suite, même jour) — demande directe d'Emilien : même
  // principe de regroupement que renderGoalsTasksHistory (Objectifs — Page
  // 1) : un en-tête de jour (.historyDayHeader) une seule fois, puis les
  // enregistrements de ce jour dans une liste compacte (.historyDayList)
  // juste en dessous — jamais de nouvelle requête réseau, un simple
  // regroupement de la réponse déjà chargée. Regroupé sur entry.isoDate
  // (toujours renseigné par le serveur, voir server/routes/history.js) —
  // l'ordre des groupes suit l'ordre d'arrivée des entrées, déjà trié par
  // le serveur (ORDER BY t.startTime DESC), donc déjà par jour décroissant.
  function renderChronoHistory(entries) {
    var box = $('historyList');
    box.innerHTML = '';
    var groups = [];
    var groupByDay = {};
    entries = entries.filter(function (e) { return e.durationSeconds >= 60; }); // sous 1 min : jamais affiché
    entries.forEach(function (entry) {
      var key = entry.isoDate || '';
      if (!groupByDay[key]) {
        groupByDay[key] = { day: key, entries: [] };
        groups.push(groupByDay[key]);
      }
      groupByDay[key].entries.push(entry);
    });
    groups.forEach(function (group) {
      var header = document.createElement('div');
      header.className = 'historyDayHeader';
      header.textContent = group.day ? calendarDayLabel(group.day) : '';
      box.appendChild(header);
      var list = document.createElement('div');
      list.className = 'historyDayList';
      group.entries.forEach(function (entry) { list.appendChild(buildChronoHistoryEntry(entry, loadChronoHistory)); });
      box.appendChild(list);
    });
    $('historyEmptyHint').classList.toggle('hidden', entries.length > 0);
    $('historyWeekLabel').textContent = chronoHistoryWeekLabel(currentHistoryWeekOffset);
    $('historyNextWeek').disabled = currentHistoryWeekOffset === 0;
  }

  // Toute la ligne d'en-tête ("Historique") est cliquable pour déplier/
  // replier le panneau — c'est elle-même le bouton, sans aucune flèche à
  // côté (demande d'Emilien du 31 août 2026 ; la flèche #historyToggleBtn,
  // conservée comme simple repère visuel depuis le 30 août, est retirée du
  // DOM cette fois-ci).
  // 3 oct. 2026 (demande d'Emilien) : à l'ouverture, la page remonte pour que l'en-tête
  // « Historique » soit tout en haut (sous la barre du haut) ; une réserve d'espace sous la
  // section permet cette remontée même si l'historique est court, et la page reste
  // défilable vers les activités. À la fermeture : retour à la position d'avant.
  var chronoHistoryScrollBack = null, chronoHistoryRO = null;
  function chronoHistoryFitSpacer() {
    var sec = $('chronoHistorySection');
    if (!sec || $('chronoHistoryPanel').classList.contains('hidden')) return;
    var top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 56;
    var bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tabbar-h')) || 64;
    // Sans remettre le padding à 0 (cela forçait une mise en page qui écrasait le défilement quand
    // la liste est vide) : hauteur « de base » = hauteur actuelle moins la réserve déjà posée.
    var base = sec.offsetHeight - (parseFloat(sec.style.paddingBottom) || 0);
    var pad = Math.max(0, window.innerHeight - top - bar - base);
    sec.style.paddingBottom = pad + 'px';
  }
  function chronoHistoryScrollToTop() {
    var top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 56;
    var y = $('chronoHistoryHeader').getBoundingClientRect().top + window.scrollY - top - 8;
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  }
  function collapseChronoHistory() {
    var panel = $('chronoHistoryPanel');
    if (!panel) return;
    panel.classList.add('hidden');
    $('chronoHistoryHeader').setAttribute('aria-expanded', 'false');
    if (chronoHistoryRO) { chronoHistoryRO.disconnect(); chronoHistoryRO = null; }
    var sec = $('chronoHistorySection');
    if (sec) sec.style.paddingBottom = '';
    chronoHistoryScrollBack = null;
  }
  $('chronoHistoryHeader').addEventListener('click', function () {
    var opening = $('chronoHistoryPanel').classList.contains('hidden');
    $('chronoHistoryPanel').classList.toggle('hidden', !opening);
    $('chronoHistoryHeader').setAttribute('aria-expanded', opening ? 'true' : 'false');
    if (opening) {
      chronoHistoryScrollBack = window.scrollY;
      currentHistoryWeekOffset = 0; loadChronoHistory();
      chronoHistoryFitSpacer();
      if (typeof ResizeObserver === 'function' && !chronoHistoryRO) {
        chronoHistoryRO = new ResizeObserver(function () { chronoHistoryFitSpacer(); });
        chronoHistoryRO.observe($('chronoHistoryPanel'));
      }
      window.requestAnimationFrame(chronoHistoryScrollToTop);
    } else {
      if (chronoHistoryRO) { chronoHistoryRO.disconnect(); chronoHistoryRO = null; }
      $('chronoHistorySection').style.paddingBottom = '';
      if (chronoHistoryScrollBack != null) window.scrollTo({ top: chronoHistoryScrollBack, behavior: 'smooth' });
      chronoHistoryScrollBack = null;
    }
  });
  $('historyPrevWeek').addEventListener('click', function () { currentHistoryWeekOffset += 1; loadChronoHistory(); });
  $('historyNextWeek').addEventListener('click', function () {
    if (currentHistoryWeekOffset === 0) return;
    currentHistoryWeekOffset -= 1;
    loadChronoHistory();
  });

  // ===================== STATISTIQUES =====================
  // Menu "⋮" de choix de période, générique aux trois sections (Feuille de
  // temps, Répartition, Graphique) — 30 août 2026, demande d'Emilien :
  // chaque section a sa propre période, plus de sélecteur global. `btn` est
  // le bouton "⋮", `menu` son panneau déroulant (.statsPeriodMenu), et
  // `onSelect(period)` est appelé au clic sur une option — c'est à l'appelant
  // de mettre à jour son état et de recharger ses données.
  function setupStatsPeriodMenu(btn, menu, onSelect) {
    btn.addEventListener('click', function (e) {
      // stopPropagation() évite que ce même clic soit aussi capté par
      // l'écouteur "clic en dehors" juste plus bas, qui refermerait le menu
      // aussitôt ouvert (même mécanisme que .notifPanel en Profil).
      e.stopPropagation();
      var willOpen = menu.classList.contains('hidden');
      closeAllStatsPeriodMenus();
      if (willOpen) menu.classList.remove('hidden');
    });
    menu.querySelectorAll('.statsPeriodMenuItem').forEach(function (item) {
      item.addEventListener('click', function () {
        menu.classList.add('hidden');
        if (item.classList.contains('active')) return;
        menu.querySelectorAll('.statsPeriodMenuItem').forEach(function (b) { b.classList.toggle('active', b === item); });
        onSelect(item.dataset.period);
      });
    });
  }
  function closeAllStatsPeriodMenus() {
    document.querySelectorAll('.statsPeriodMenu').forEach(function (m) { m.classList.add('hidden'); });
  }
  // Referme tout menu de période ouvert au clic n'importe où en dehors de
  // lui (ou de son bouton "⋮") — même mécanisme que .notifPanel en Profil.
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.statsPeriodMenuWrap, .statsPeriodMenu')) closeAllStatsPeriodMenus();
  });
  // 1er oct. 2026 : un appui long sur le graphique (lecture des données) ne produit pas de « click » —
  // on referme donc aussi le menu dès le début du toucher en dehors de lui.
  document.addEventListener('pointerdown', function (e) {
    if (!e.target.closest('.statsPeriodMenuWrap, .statsPeriodMenu')) closeAllStatsPeriodMenus();
  }, true);
  // Aligne l'état visuel (option en surbrillance) d'un menu de période sur
  // une période donnée, sans déclencher onSelect — utilisé quand la période
  // est remise à "Semaine" par programme (ex : réouverture de l'onglet).
  function syncPeriodMenuActive(menu, period) {
    menu.querySelectorAll('.statsPeriodMenuItem').forEach(function (b) { b.classList.toggle('active', b.dataset.period === period); });
  }
  // Câblage complet d'un menu de période : `get`/`set` lisent/écrivent l'état
  // de l'appelant, `onChange` recharge ses données. Renvoie { sync } qui remet
  // la coche du menu sur `get()` (sans rien recharger).
  function bindPeriodMenu(o) {
    setupStatsPeriodMenu(o.btn, o.menu, function (value) { o.set(value); o.onChange(); });
    return { sync: function () { syncPeriodMenuActive(o.menu, o.get()); } };
  }

  // (Le menu "⋮" de la Répartition a été retiré le 1er septembre 2026 : le
  // camembert suit désormais la période de la Feuille de temps — voir
  // renderPieFromTimesheet plus bas.)
  setupStatsPeriodMenu($('tsPeriodBtn'), $('tsPeriodMenu'), function (period) {
    currentTimesheetPeriod = period;
    // Reprend systématiquement "en cours" (semaine ou mois) au changement de
    // période, plutôt que de convertir un décalage semaine en décalage mois
    // (les deux ne correspondent à rien l'un pour l'autre).
    if (period === 'period') currentTimesheetPeriodOffset = 0;
    else if (period === 'month') currentTimesheetMonthOffset = 0;
    else if (period === 'year') currentTimesheetYearOffset = 0;
    else currentTimesheetOffset = 0;
    loadTimesheet();
  });

  // Remplace loadPieStats() (retirée le 1er septembre 2026, demande
  // d'Emilien : « la répartition indique les données affichées en temps réel
  // dans la feuille de temps et se modifie automatiquement avec elle »). Le
  // camembert ne fait plus d'appel serveur à lui : il est redessiné à partir
  // de la réponse que la Feuille de temps vient de recevoir (loadTimesheet
  // ci-dessous), qui porte désormais un champ `breakdown` couvrant
  // exactement les jours affichés par la grille. Conséquences voulues :
  // aucune divergence possible entre les deux sections (mêmes données, même
  // réponse), une requête HTTP de moins, et un camembert qui se remet à jour
  // tout seul à chaque changement de période ou de flèche ‹ › de la grille,
  // sans avoir à s'abonner à quoi que ce soit.
  // Peinture du camembert à partir d'un objet { label, breakdown }. Les deux
  // sources ont volontairement la même forme : la réponse de
  // GET /stats/timesheet (mode synchronisé) et celle de GET /stats/today
  // (mode "Aujourd'hui") — un seul chemin de rendu, pas de code en double.
  // 23 nov. 2026 : une semaine s'écrit « S47 » (numéro de la grille des périodes), jamais en dates ; les autres libellés (période, jour) restent tels quels.
  function gridRangeLabel(data) {
    if (data && data.weekNumber && /^Semaine du /.test(data.label || '')) return 'S' + data.weekNumber;
    return t(data.label);
  }
  function renderPieBreakdown(data) {
    var breakdown = (data && data.breakdown) || { totalSeconds: 0, activities: [] };
    $('statsLabel').textContent = data && data.label ? gridRangeLabel(data) : '';
    // Plus de total écrit au-dessus du camembert depuis le 6 septembre
    // 2026 (Emilien : « le temps total est marqué deux fois ») : renderPie
    // l'affiche déjà au centre du donut. Idem dans les quatre autres
    // Répartitions de l'app.
    // Zone d'appui n° 2 et n° 3 : une part du camembert et une ligne de sa
    // légende ouvrent le détail par sous-projet de cette activité, sur la
    // fenêtre de jours que le camembert résume — jamais une autre.
    // ⚠️ La période vient de la réponse elle-même : en mode « Aujourd'hui » le
    // camembert est volontairement désynchronisé de la grille, et le détail
    // doit suivre le camembert d'où part l'appui, pas la grille.
    // Filtre d'ouverture sur LA FENÊTRE DE CE CAMEMBERT : demandé ici, et le
    // camembert est repeint quand la réponse arrive (l'appel est réentrant,
    // voir ensureCategoryGate).
    var bStart = breakdown.start;
    var bEnd = breakdown.end;
    ensureCategoryGate(bStart, bEnd, function () { renderPieBreakdown(data); });
    renderPie(breakdown.activities || [], breakdown.totalSeconds, {
      canTap: function (a) { return csCanOpen(a.activityId, bStart, bEnd); },
      onActivityTap: function (a) {
        if (!bStart || !bEnd) return;
        openCategoryStats({
          activityId: a.activityId, name: a.name,
          // La couleur de l'activité est déjà à l'écran : on la transmet pour
          // que la barre de la fenêtre soit teintée dès l'ouverture, sans
          // attendre la réponse du serveur (6 septembre 2026).
          color: a.color,
          from: bStart, to: bEnd,
        });
      },
    });
  }

  function renderPieFromTimesheet(data) {
    // La grille et le camembert peuvent regarder deux fenêtres différentes
    // (mode « Aujourd'hui ») : on retient donc CELLE DE LA GRILLE à part, pour
    // les appuis sur les cases de la Feuille de temps.
    if (data && data.breakdown && data.breakdown.start && data.breakdown.end) {
      lastStatsGridRange = { from: data.breakdown.start, to: data.breakdown.end };
    }
    // Mémorisée même en mode "Aujourd'hui" : c'est ce qui permet de
    // resynchroniser instantanément au second clic, sans redemander au
    // serveur une réponse qu'on a déjà.
    lastTimesheetPieData = data;
    // Affordance des cases de la grille : la liste des activités ouvrables sur
    // cette fenêtre est demandée si on ne l'a pas encore, et le rattrapage DOM
    // passe deux fois — tout de suite avec ce qu'on sait, puis à l'arrivée de
    // la réponse. Les cases viennent d'être réécrites en innerHTML juste
    // au-dessus (loadTimesheet), il n'y a donc pas d'écouteur à reposer.
    if (lastStatsGridRange) {
      ensureCategoryGate(lastStatsGridRange.from, lastStatsGridRange.to, applyGridGate);
      applyGridGate();
    }
    // Désynchronisé : la grille continue de se rafraîchir normalement, elle
    // ne pilote simplement plus le camembert tant que le mode est actif.
    if (pieTodayMode || pieWeekMode) return;
    renderPieBreakdown(data);
  }

  // ----- Bouton "Aujourd'hui" (3 septembre 2026, demande d'Emilien) -----
  function syncPieTodayBtn() {
    var btn = $('statsPieTodayBtn');
    if (!btn) return;
    btn.classList.toggle('active', pieTodayMode || pieWeekMode);
    btn.setAttribute('aria-pressed', (pieTodayMode || pieWeekMode) ? 'true' : 'false');
    // Le bouton annonce l'ACTION du prochain clic ; sa taille ne change jamais (largeur fixe en CSS).
    btn.textContent = pieTodayMode ? t('Semaine') : (pieWeekMode ? t('Synchroniser') : t("Aujourd'hui"));
  }

  // 6 oct. 2026 (Emilien) : filtre Public / Confidentiel / Tous de l'onglet Statistiques (temps).
  var statsVisibility = 'all';
  function statsVisParam() { return statsVisibility === 'all' ? '' : '&visibility=' + statsVisibility; }
  function syncStatsVisBtn() {
    var labels = { all: t('Tous'), public: t('Public'), confidential: t('Confidentiel') };
    $('statsVisBtnLabel').textContent = labels[statsVisibility];
    $('statsVisMenu').querySelectorAll('.statsPeriodMenuItem').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-vis') === statsVisibility);
    });
  }
  $('statsVisBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var menu = $('statsVisMenu');
    var willOpen = menu.classList.contains('hidden');
    closeAllStatsPeriodMenus();
    if (willOpen) menu.classList.remove('hidden');
  });
  $('statsVisMenu').addEventListener('click', function (e) {
    var item = e.target.closest('.statsPeriodMenuItem');
    if (!item) return;
    this.classList.add('hidden');
    var v = item.getAttribute('data-vis') || 'all';
    if (v === statsVisibility) return;
    statsVisibility = v;
    syncStatsVisBtn();
    loadTimesheet();
    if (pieTodayMode) loadPieToday(); else if (pieWeekMode) loadPieWeek();
  });
  syncStatsVisBtn();

  function loadPieToday() {
    if (!profile) return;
    api('GET', '/api/stats/today?userId=' + profile.id + statsVisParam()).then(function (data) {
      // L'utilisateur a pu re-cliquer (ou quitter l'onglet) pendant la
      // requête : ne rien peindre si le mode n'est plus actif, sinon une
      // réponse tardive écraserait le camembert resynchronisé.
      if (!pieTodayMode) return;
      renderPieBreakdown(data);
    });
  }

  function loadPieWeek() {
    if (!profile) return;
    api('GET', '/api/stats/week-so-far?userId=' + profile.id + statsVisParam()).then(function (data) {
      if (!pieWeekMode) return;
      renderPieBreakdown(data);
    });
  }

  // mode : 'sync' | 'today' | 'week'
  function setPieMode(mode) {
    pieTodayMode = mode === 'today';
    pieWeekMode = mode === 'week';
    syncPieTodayBtn();
    if (pieTodayMode) loadPieToday();
    else if (pieWeekMode) loadPieWeek();
    else if (lastTimesheetPieData) renderPieBreakdown(lastTimesheetPieData);
    else loadTimesheet(); // resynchronisation avant toute réponse de la grille
  }

  $('statsPieTodayBtn').addEventListener('click', function () {
    setPieMode(pieTodayMode ? 'week' : (pieWeekMode ? 'sync' : 'today'));
  });

  // ----- Section Camembert : répartition de la période en cours, une part
  // par activité, couleur = couleur déjà attribuée à l'activité (identité
  // stable, jamais générée) — remplace l'ancienne .barList. -----
  function donutSlicePath(cx, cy, rOuter, rInner, startAngle, endAngle) {
    // Cas particulier du tour COMPLET (une seule activité enregistrée, donc
    // 100 % — signalé par Emilien le 3 septembre 2026 : « je souhaite qu'on
    // voie tout de même un cercle de la couleur de l'activité »).
    //
    // Un arc SVG dont le point d'arrivée est exactement le point de départ
    // n'est pas dessiné : c'est la règle du format (un arc a besoin de deux
    // points distincts pour être défini), pas un bug de navigateur. Avec une
    // part unique, `endAngle - startAngle` vaut exactement 2π, donc les deux
    // extrémités coïncident et l'anneau disparaissait entièrement — alors que
    // le total au centre et la légende, eux, s'affichaient normalement.
    //
    // On dessine donc l'anneau en quatre demi-arcs : deux pour le contour
    // extérieur (sens horaire), deux pour le contour intérieur parcouru en
    // SENS INVERSE. Les deux sous-tracés ayant des sens d'enroulement
    // opposés, la règle de remplissage par défaut (nonzero) évide le centre —
    // le trou du donut est obtenu exactement comme pour une part partielle,
    // sans `fill-rule` particulier ni élément d'un autre type.
    if (endAngle - startAngle >= Math.PI * 2 - 1e-6) {
      var mid = startAngle + Math.PI; // point diamétralement opposé
      var oax = cx + rOuter * Math.cos(startAngle), oay = cy + rOuter * Math.sin(startAngle);
      var obx = cx + rOuter * Math.cos(mid), oby = cy + rOuter * Math.sin(mid);
      var iax = cx + rInner * Math.cos(startAngle), iay = cy + rInner * Math.sin(startAngle);
      var ibx = cx + rInner * Math.cos(mid), iby = cy + rInner * Math.sin(mid);
      return 'M' + oax + ',' + oay +
        ' A' + rOuter + ',' + rOuter + ' 0 0 1 ' + obx + ',' + oby +
        ' A' + rOuter + ',' + rOuter + ' 0 0 1 ' + oax + ',' + oay + ' Z' +
        ' M' + iax + ',' + iay +
        ' A' + rInner + ',' + rInner + ' 0 0 0 ' + ibx + ',' + iby +
        ' A' + rInner + ',' + rInner + ' 0 0 0 ' + iax + ',' + iay + ' Z';
    }

    var x1o = cx + rOuter * Math.cos(startAngle), y1o = cy + rOuter * Math.sin(startAngle);
    var x2o = cx + rOuter * Math.cos(endAngle), y2o = cy + rOuter * Math.sin(endAngle);
    var x1i = cx + rInner * Math.cos(endAngle), y1i = cy + rInner * Math.sin(endAngle);
    var x2i = cx + rInner * Math.cos(startAngle), y2i = cy + rInner * Math.sin(startAngle);
    var largeArc = (endAngle - startAngle) > Math.PI ? 1 : 0;
    return 'M' + x1o + ',' + y1o +
      ' A' + rOuter + ',' + rOuter + ' 0 ' + largeArc + ' 1 ' + x2o + ',' + y2o +
      ' L' + x1i + ',' + y1i +
      ' A' + rInner + ',' + rInner + ' 0 ' + largeArc + ' 0 ' + x2i + ',' + y2i + ' Z';
  }

  TMT.donutSlicePath = donutSlicePath; // réutilisé par la carte « Tâches faites à la date prévue » (js/stats-avance.js)
  // `ids` (optionnel, ajouté le 2 septembre 2026) : où dessiner. Sans lui,
  // le camembert de l'onglet Statistiques, exactement comme avant — la
  // Répartition (#statsPieBlock) n'a aucun changement de comportement. Avec
  // lui, la page de visite d'un profil (#viewProfilePie, voir
  // openProfileViewModal plus bas) réutilise ce même rendu sur ses propres
  // conteneurs, plutôt que d'en recopier une seconde version — même principe
  // que mountProfilePostsComposer(ids), déjà utilisé pour partager le
  // composeur de messages entre Profil et Communauté.
  // `ids.legend` (21 septembre 2026, Statistiques — Pôles & secteurs) :
  // liste OPTIONNELLE et DISTINCTE de `activities` pour la légende seule.
  // Absente — comportement strictement inchangé pour tout appelant existant
  // (Répartition de l'onglet Statistiques, page de visite d'un profil) : les
  // tranches ET la légende viennent de `activities`, une ligne par entrée.
  // Présente (Répartition par pôle/secteur d'une activité) : les tranches
  // restent une par part de `activities` (un secteur y reste une tranche
  // séparée, même couleur que son pôle), mais la légende se dessine à partir
  // de `ids.legend`, regroupée au niveau pôle — jamais de détail secteur à la
  // légende (voir groupCategoryPartsByPole, plus bas dans ce fichier).
  function renderPie(activities, totalSeconds, ids) {
    var wrapId = (ids && ids.wrap) || 'statsPie';
    var emptyHintId = (ids && ids.emptyHint) || 'statsPieEmptyHint';
    var legendItems = (ids && ids.legend) || activities;
    var wrap = $(wrapId);
    wrap.innerHTML = '';
    // 30 sept. 2026 (Gaspard ST·05) : total à 0 = vide aussi (parts à 0 s).
    var pieIsEmpty = activities.length === 0 || totalSeconds === 0;
    $(emptyHintId).classList.toggle('hidden', !pieIsEmpty);
    if (pieIsEmpty) return;

    var svgNS = 'http://www.w3.org/2000/svg';
    var cx = 50, cy = 50, rOuter = 46, rInner = 27;
    var gap = activities.length > 1 ? 0.035 : 0; // radians — équivalent du "surface gap" entre parts

    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('class', 'pieSvg');
    svg.setAttribute('role', 'img');
    // Alternative texte : titre + chaque part (nom, durée, pourcentage) + total, pour qui ne voit pas le graphique.
    svg.setAttribute('aria-label', ((ids && ids.ariaLabel) || t('Répartition du temps par activité')) + ' : '
      + activities.map(function (a) { return a.name + ' ' + formatHMStats(a.seconds) + ' (' + a.percent + ' %)'; }).join(', ')
      + ' — ' + t('Total') + ' ' + formatHMStats(totalSeconds));

    // Centre du donut — total par défaut, ou `ids.centerOverride` ({ value,
    // label }, 22 septembre 2026 — voir `ids.onGroupTap` plus bas) affiché à
    // la place quand un pôle est sélectionné en Répartition par catégorie.
    var centerVal = document.createElement('span');
    centerVal.className = 'pieCenterValue';
    var centerLabel = document.createElement('span');
    centerLabel.className = 'pieCenterLabel';
    if (ids && ids.centerOverride) {
      centerVal.textContent = ids.centerOverride.value;
      centerLabel.textContent = ids.centerOverride.label || '';
    } else {
      centerVal.textContent = formatHMStats(totalSeconds);
      centerLabel.textContent = 'total';
    }

    var angle = -Math.PI / 2; // départ à midi, sens horaire
    activities.forEach(function (a) {
      var frac = totalSeconds > 0 ? a.seconds / totalSeconds : 0;
      var sweep = frac * Math.PI * 2;
      var start = angle + Math.min(gap / 2, sweep / 2);
      var end = angle + sweep - Math.min(gap / 2, sweep / 2);
      if (end < start) end = start;
      var path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', donutSlicePath(cx, cy, rOuter, rInner, start, end));
      path.setAttribute('fill', a.color);
      path.setAttribute('class', 'pieSlice');
      var title = document.createElementNS(svgNS, 'title');
      title.textContent = a.name + ' — ' + formatHMStats(a.seconds) + ' (' + a.percent + '%)';
      path.appendChild(title);
      // `ids.canTap` est un filtre OPTIONNEL par activité (4 septembre 2026) :
      // absent, toutes les parts sont cliquables comme avant ; présent, seules
      // celles qui ont du temps rattaché à un sous-projet sur la période
      // affichée reçoivent l'affordance ET l'écouteur.
      if (ids && ids.onActivityTap && a.activityId && (!ids.canTap || ids.canTap(a))) {
        path.setAttribute('class', 'pieSlice pieSlice-tappable');
        path.addEventListener('click', function () { ids.onActivityTap(a); });
      }
      // `ids.onGroupTap` (22 septembre 2026, Statistiques — Répartition par
      // catégorie, demande d'Emilien — remplace le `tapReveal` du 21
      // septembre) : cliquer une tranche sélectionne son GROUPE (son pôle —
      // `a.groupKey`, posé par groupCategoryPartsByPole sur chaque part).
      // La sélection est à bascule (même groupe recliqué → désélection) et
      // c'est l'appelant (renderGroupedCategoryPie) qui redessine ensuite le
      // centre et la légende en fonction — cette fonction ne fait que
      // relayer le clic, elle ne connaît rien du regroupement. Jamais combiné
      // avec `onActivityTap` par aucun appelant actuel.
      if (ids && ids.onGroupTap) {
        path.classList.add('pieSlice-tappable');
        path.addEventListener('click', function () { ids.onGroupTap(a.groupKey); });
      }
      svg.appendChild(path);
      angle += sweep;
    });

    var chartArea = document.createElement('div');
    chartArea.className = 'pieChartArea';
    chartArea.appendChild(svg);

    var center = document.createElement('div');
    center.className = 'pieCenter';
    center.appendChild(centerVal);
    center.appendChild(centerLabel);
    chartArea.appendChild(center);
    wrap.appendChild(chartArea);

    // Légende toujours présente dès 2 activités — seule couleur ne suffit
    // jamais pour identifier une part (voir dataviz : legend obligatoire).
    var legend = document.createElement('div');
    legend.className = 'pieLegend';
    legendItems.forEach(function (a) {
      var row = document.createElement('div');
      row.className = 'pieLegendRow';
      var dot = document.createElement('span');
      dot.className = 'pieLegendDot';
      dot.style.background = a.color;
      var label = document.createElement('span');
      label.className = 'pieLegendLabel';
      label.textContent = a.name;
      var value = document.createElement('span');
      value.className = 'pieLegendValue';
      value.textContent = formatHMStats(a.seconds) + ' · ' + a.percent + '%';
      row.appendChild(dot); row.appendChild(label); row.appendChild(value);
      // ⚠️ 4 septembre 2026 (Chrono — sous-projets, débordement signalé) :
      // paramètre OPTIONNEL `ids.onActivityTap`. Absent — c'est le cas de tous
      // les appelants existants, y compris la page de visite d'un profil — le
      // comportement est strictement celui d'avant. Présent, une ligne de
      // légende ouvre le détail par sous-projet : c'est de loin la cible la
      // plus facile à viser au doigt, une case de Feuille de temps ne fait que
      // quelques pixels.
      if (ids && ids.onActivityTap && a.activityId && (!ids.canTap || ids.canTap(a))) {
        row.classList.add('pieLegendRow-tappable');
        row.setAttribute('role', 'button');
        row.setAttribute('tabindex', '0');
        row.addEventListener('click', function () { ids.onActivityTap(a); });
      }
      // `ids.onGroupTap` : une ligne de légende EN AFFICHAGE PAR DÉFAUT (un
      // pôle, `a.groupKey` posé par groupCategoryPartsByPole) est cliquable
      // au même titre que sa tranche — cible plus facile à viser au doigt.
      // Une ligne de la légende par SECTEUR (après sélection d'un pôle) n'a
      // pas de `groupKey` : il n'y a rien de plus fin à sélectionner, elle
      // reste inerte.
      if (ids && ids.onGroupTap && a.groupKey != null) {
        row.classList.add('pieLegendRow-tappable');
        row.setAttribute('role', 'button');
        row.setAttribute('tabindex', '0');
        row.addEventListener('click', function () { ids.onGroupTap(a.groupKey); });
      }
      legend.appendChild(row);
    });
    wrap.appendChild(legend);
  }

  // ===================== DÉTAIL PAR SOUS-PROJET =====================
  // 4 septembre 2026, demande d'Emilien : « l'appli permet d'observer les stat
  // par sous projet lorsque l'utilisateur appuie rapidement sur la couleur de
  // l'activité dans feuille de temps ou répartition. Alors une fenêtre
  // identique à la fenêtre qui permet d'observer les autres utilisateurs dans
  // communauté s'ouvre. » Plus : « Je souhaite que les couleurs attribué aux
  // enregistrements des sous-projets soient des nuances de la couleur
  // attribuées a l'activité par l'utilisateur. »
  //
  // ⚠️ LE GRAPHIQUE N'EST PAS CONCERNÉ — précision explicite d'Emilien le même
  // jour : « sauf sur le graphie car je souhaite conserver l'option d'afficher
  // le nombre d'heure enregistré lorsque l'utilisateur appuie sur le
  // graphique ». Aucun écouteur n'est posé sur #statsChart ni sur
  // #communityActivityChart, et leur infobulle reste intacte.
  //
  // ⛔ Ce bloc affiche du TEMPS, jamais de l'AVANCEMENT. Le pourcentage
  // d'avancement d'un sous-projet vient uniquement des cases cochées de sa
  // todolist (contrat R1-R6, figé) : les deux chiffres se lisent côte à côte,
  // jamais l'un dans l'autre.

  // ----- Clarté perçue (lisibilité du texte sur une couleur d'activité) -----
  // Les couleurs des pôles ne se calculent plus ici : elles sont fixes dans public/theme-palette.js (TMT.poleColor, règle R47).
  // Luminance relative (WCAG) d'une couleur #rrggbb.
  function relLuminance(hex) { return window.NOESIS_THEME_PALETTES.relLuminance(hex); } // source unique : public/theme-palette.js (même fonction que la règle des couleurs de pôles)

  // Clarté CIE L* d'une couleur — l'axe perceptuellement uniforme de la
  // luminosité. Deux couleurs séparées de 12 unités de L* se distinguent
  // toujours autant, qu'on soit dans les tons clairs ou dans les tons foncés,
  // ce qui n'est vrai NI de la luminosité HSL NI du rapport de contraste WCAG.
  function labLightness(hex) { return window.NOESIS_THEME_PALETTES.labLightness(hex); } // source unique : public/theme-palette.js

  // 16 septembre 2026 (Objectifs — B, 8e passage) : couleur de texte lisible
  // sur un fond de nuance calculée (TMT.poleColor() plus bas) — utilisée
  // pour les badges de catégorie de la grille d'Objectifs (renderGoalsGridHead()).
  // Différent de textColorForTheme (plus haut) : celle-ci suppose un fond
  // toujours issu de la palette contrainte par thème (8 couleurs, toujours
  // assez sombre en thème sombre / assez claire en thème clair pour un texte
  // fixe). Les nuances de TMT.poleColor() couvrent au contraire une bande
  // de clarté volontairement large (L* 22 à 90, voir son commentaire) pour
  // rester distinguables entre elles — certaines sont donc bien plus claires
  // que ce que textColorForTheme suppose. Seuil à mi-bande (56) plutôt que
  // 50 : la couleur d'origine de l'activité, souvent dans les tons moyens à
  // foncés d'un thème sombre, reste alors du côté "texte blanc" comme avant.
  function readableTextOn(hex) {
    return labLightness(hex) > 56 ? '#222222' : '#ffffff';
  }

  // Texte EN CREUX (couleur du fond de l'app), quelle que soit la nuance : réservé à l'arbre des objectifs (demande d'Émilien, 5 déc. 2026).
  function creuxTextOn() { return 'var(--bg)'; }

  // 17 septembre 2026 (discussion "Objectifs — Titres des catégories"),
  // demande d'Emilien : badge de catégorie sans remplissage — fond
  // transparent, texte et liseré dans la couleur de la catégorie (voir
  // renderGoalsGridHead() plus bas). Sans fond rempli, la nuance n'a plus
  // aucun contraste automatique avec ce qu'il y a derrière (contrairement à
  // avant, où readableTextOn() ci-dessus choisissait le texte en fonction du
  // FOND rempli) : une nuance trop sombre en thème sombre, ou trop claire en
  // thème clair, devient difficile à lire en petit texte. Les 5 nuances de
  // TMT.poleColor() couvrent volontairement L* 22 à 90 (voir son
  // commentaire plus bas) pour rester distinguables ENTRE ELLES — ça ne
  // suffit pas à garantir une bonne lisibilité en TEXTE. Corrige seulement
  // au-delà du même seuil L* 56 que readableTextOn() (mi-bande), et mélange
  // proportionnellement vers le blanc (thème sombre) ou le noir (thème
  // clair) — jusqu'à 60 % à l'extrême de la bande, jamais 100 % : la teinte
  // d'origine reste identifiable, seule la clarté est corrigée.
  function eclairciPourLisibilite(hex) {
    var L = labLightness(hex);
    var seuil = 56;
    var vers, ecart;
    if (L >= seuil) return hex;
    vers = '#ffffff';
    ecart = Math.min((seuil - L) / seuil, 1);
    var amount = ecart * 0.6;
    var r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    var r2 = parseInt(vers.slice(1, 3), 16), g2 = parseInt(vers.slice(3, 5), 16), b2 = parseInt(vers.slice(5, 7), 16);
    r = Math.round(r + (r2 - r) * amount);
    g = Math.round(g + (g2 - g) * amount);
    b = Math.round(b + (b2 - b) * amount);
    return '#' + [r, g, b].map(function (v) { return v.toString(16).padStart(2, '0'); }).join('');
  }
  // Nombre de couleurs de pôle standards par activité (theme-palette.js, TMT.poleColor) : sert à étaler les rangs des membres d'une activité partagée.
  var POLE_TINT_COUNT = 5;


  // ----- La fenêtre -----
  // Elle reprend la structure du volet Statistiques : une Feuille de temps,
  // puis une Répartition qui la résume. Les deux sortent d'UN SEUL appel
  // (GET /api/category-timesheet) — c'est ce qui rend leur synchronisation
  // impossible à casser : elles ne peuvent pas parler de deux périodes
  // différentes puisqu'elles viennent de la même réponse.
  //
  // `categoryStatsToken` est la garde anti-réponse-en-vol : deux appuis
  // rapprochés sur deux activités ne doivent pas laisser la réponse la plus
  // lente peindre par-dessus la plus récente.
  var categoryStatsToken = 0;
  var csCtx = null;              // { activityId, memberId, name }
  var csPeriod = 'week';         // 'week' | 'period'
  var csPeriodOffset = 0;
  var csWeekOffset = 0;
  var csMonthOffset = 0;
  var csTodayMode = false;       // Répartition désynchronisée sur la journée
  // Granularité du Graphique de la fenêtre. Volontairement INDÉPENDANTE de
  // csPeriod : dans le volet Statistiques aussi, le Graphique couvre tout
  // l'historique et ne suit pas les flèches ‹ › de la Feuille de temps.
  var csChartGranularity = 'day'; // 'day' | 'week' | 'month'
  var csLastData = null;         // dernière réponse, pour resynchroniser sans refetch
  // Pôle sélectionné dans la Répartition par catégorie de CETTE fenêtre (22
  // septembre 2026) — voir renderGroupedCategoryPie. `{ key: null }` : aucune
  // sélection, affichage par défaut.
  var csDrilldownSelection = { key: null };
  // Fenêtre de jours réellement affichée par la grille du volet Statistiques.
  var lastStatsGridRange = null;
  // ----- Filtre d'ouverture (4 septembre 2026, demande d'Emilien : « je
  // souhaite que les activités qui n'ont pas encore enregistré de sous-projets
  // dans chrono, n'ont pas l'option et ne s'ouvrent pas » — 17 septembre 2026,
  // suppression totale des sous-projets : même filtre, désormais sur le temps
  // rattaché à une catégorie plutôt qu'à un sous-projet) -----
  //
  // La liste est calculée SUR LA PÉRIODE AFFICHÉE (sa réponse à la question du
  // 4 septembre : « Sur la période affichée (recommandé) ») : une activité dont
  // le seul temps rattaché date de mars n'a aucune raison d'être cliquable dans
  // la semaine en cours, la fenêtre s'ouvrirait vide.
  //
  // D'où un cache indexé PAR FENÊTRE, et non une simple liste : la grille et le
  // camembert peuvent regarder deux fenêtres différentes en même temps (mode
  // « Aujourd'hui »), et une seule liste globale ferait répondre l'une pour
  // l'autre. Le cache n'est jamais vidé : sur la durée d'une session, les
  // fenêtres consultées se comptent en dizaines, et une entrée périmée ne peut
  // que rendre cliquable une activité qui l'était il y a une minute.
  var csGateCache = {};      // "from|to" -> [activityId]
  // "from|to" -> tableau des rappels à jouer quand la réponse arrivera. Une
  // même fenêtre est demandée par PLUSIEURS peintures (la grille et le
  // camembert, dans cet ordre) : un simple drapeau ferait perdre le rappel de
  // la seconde, qui ne se repeindrait jamais.
  var csGateInFlight = {};

  function csGateIds(from, to) {
    if (!from || !to) return null;
    var key = from + '|' + to;
    return Object.prototype.hasOwnProperty.call(csGateCache, key) ? csGateCache[key] : null;
  }

  // `after` n'est rappelé QUE si la liste vient d'arriver : une fenêtre déjà
  // connue sort tout de suite, ce qui rend l'appel réentrant sans risque (une
  // peinture peut demander le filtre, et le filtre redemander la peinture).
  function ensureCategoryGate(from, to, after) {
    if (!profile || !from || !to) return;
    var key = from + '|' + to;
    if (Object.prototype.hasOwnProperty.call(csGateCache, key)) return;
    if (csGateInFlight[key]) {
      // Requête déjà partie pour cette fenêtre : on s'ajoute à sa file plutôt
      // que d'en lancer une seconde.
      if (after) csGateInFlight[key].push(after);
      return;
    }
    csGateInFlight[key] = after ? [after] : [];
    api('GET', '/api/category-stats/activities?userId=' + profile.id
      + '&from=' + from + '&to=' + to).then(function (data) {
      var waiting = csGateInFlight[key] || [];
      delete csGateInFlight[key];
      csGateCache[key] = (data && data.activityIds) || [];
      waiting.forEach(function (fn) { fn(); });
    }).catch(function () {
      delete csGateInFlight[key];
      // Rien en cache : pas d'affordance plutôt qu'une fausse, et la prochaine
      // peinture redemandera.
    });
  }

  function csCanOpen(activityId, from, to) {
    var ids = csGateIds(from, to);
    return !!ids && ids.indexOf(Number(activityId)) !== -1;
  }

  // Repasse sur les cases DÉJÀ peintes de la Feuille de temps du volet
  // Statistiques pour poser ou retirer l'affordance. Nécessaire parce que la
  // grille est dessinée avant que la liste ne soit revenue du serveur : sans
  // ce rattrapage, la première peinture d'une fenêtre inconnue resterait sans
  // aucune case cliquable jusqu'au rendu suivant.
  function applyGridGate() {
    var r = lastStatsGridRange;
    ['tsGrid', 'tsCalendar'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      Array.prototype.forEach.call(el.querySelectorAll('[data-activity-id]'), function (cell) {
        var ok = !!r && csCanOpen(cell.getAttribute('data-activity-id'), r.from, r.to);
        cell.classList.toggle('tsSlot-tappable', ok);
      });
    });
  }

  // ⚠️ GARDE DE VERSION — ajoutée le 6 septembre 2026 après un vrai incident.
  //
  // index.html et app.js sont deux fichiers que le navigateur met en cache
  // SÉPARÉMENT. À un redéploiement, un téléphone peut donc se retrouver, le
  // temps d'un chargement, avec le nouvel HTML et l'ancien script — ou
  // l'inverse. C'est exactement ce qu'Emilien a vu : l'ancien app.js écrivait
  // dans une ligne que le nouvel index.html ne contenait plus, l'exception
  // traversait tout le rendu, et la fenêtre s'ouvrait vide avec un message
  // d'erreur brut affiché en bas de l'écran.
  //
  // On ne peut pas empêcher ce décalage depuis le script — mais on peut le
  // reconnaître et le DIRE en une phrase actionnable, au lieu de laisser une
  // erreur technique sous les yeux de quelqu'un qui n'y peut rien. Le
  // rechargement remet forcément les deux fichiers en phase (voir le bloc de
  // mise à jour en tête d'index.html, qui compare l'empreinte /api/version).
  var CATEGORY_STATS_REQUIRED_IDS = [
    'categoryStatsModal', 'categoryStatsTitle', 'categoryStatsClose',
    'categoryStatsScroll', 'categoryStatsMsg',
    'csTimesheetBlock', 'csTsGrid', 'csTsCalendar', 'csTsFrozenCol',
    'csPieBlock', 'categoryStatsPie',
    'csChartBlock', 'csChart', 'csChartLegend',
  ];

  function categoryStatsMarkupMissing() {
    return CATEGORY_STATS_REQUIRED_IDS.filter(function (id) { return !$(id); });
  }

  function openCategoryStats(opts) {
    if (!profile || !opts || !opts.activityId) return;

    var missing = categoryStatsMarkupMissing();
    if (missing.length) {
      console.warn('[Noesis] Fenêtre catégories : balisage absent (' + missing.join(', ')
        + ') — index.html et app.js ne sont pas de la même version.');
      // On n'ouvre PAS une fenêtre à moitié construite. Si le message a sa
      // place dans le document, on s'en sert ; sinon la console suffit, mieux
      // vaut ne rien faire qu'afficher une erreur technique.
      if ($('categoryStatsMsg')) {
        $('categoryStatsMsg').textContent = t("L'application vient d'être mise à jour. Recharge la page.");
        if ($('categoryStatsModal')) $('categoryStatsModal').classList.remove('hidden');
      }
      return;
    }

    // ⚠️ Garde de dernier recours, et VRAI filtre : même si une couleur restait
    // cliquable par accident (rattrapage DOM pas encore passé, cache arrivé
    // entre-temps), une activité sans temps rattaché sur la fenêtre d'où part
    // l'appui n'ouvre rien.
    if (!csCanOpen(opts.activityId, opts.from, opts.to)) return;
    csCtx = { activityId: Number(opts.activityId), memberId: opts.memberId || null, name: opts.name || '' };
    csPeriod = 'week';
    csWeekOffset = 0;
    csMonthOffset = 0;
    csPeriodOffset = 0;
    csTodayMode = false;
    csLastData = null;
    csChartGranularity = 'day';
    syncCsTodayBtn();
    syncPeriodMenuActive($('csTsPeriodMenu'), 'week');
    syncPeriodMenuActive($('csChartPeriodMenu'), 'day');
    $('categoryStatsModal').classList.remove('hidden');
    // La zone défilante repart du haut : sans ça, ouvrir une seconde activité
    // afficherait sa fenêtre à la position laissée par la précédente.
    if ($('categoryStatsScroll')) $('categoryStatsScroll').scrollTop = 0;
    $('categoryStatsTitle').textContent = csCtx.name;
    // ⚠️ 6 septembre 2026, Emilien : « il y a un délai entre le moment où la
    // fenêtre s'ouvre et où la barre du haut se colore ; je souhaite que dès
    // que la fenêtre s'ouvre, la barre soit déjà colorée ».
    //
    // La barre était peinte à l'arrivée de la réponse serveur — donc un
    // aller-retour réseau après l'ouverture. Or la couleur est DÉJÀ à l'écran
    // au moment de l'appui : c'est celle de la part du camembert ou de la case
    // de la grille sur laquelle on vient d'appuyer. L'appelant la transmet
    // maintenant dans `opts.color`, et on peint tout de suite.
    //
    // `renderCategoryStats` repeindra ensuite avec `data.baseColor`. Ce n'est
    // pas redondant : sur une activité partagée dont on regarde le temps d'un
    // AUTRE membre, la couleur de référence est la sienne, pas celle qu'on a
    // sous le doigt. Les deux coïncident dans le cas courant — on regarde son
    // propre temps — et l'écart éventuel se corrige sans clignotement, une
    // couleur en remplaçant une autre.
    //
    // Sans couleur transmise, on repart du neutre : ouvrir une seconde
    // activité ne doit pas afficher un instant la couleur de la précédente.
    paintCategoryStatsHeader(opts.color || null);
    loadCategoryStats();
    loadCategoryChart();
  }

  function closeCategoryStats() {
    categoryStatsToken++;   // toute réponse encore en vol devient périmée
    categoryChartToken++;
    csCtx = null;
    $('categoryStatsModal').classList.add('hidden');
  }

  function loadCategoryStats() {
    if (!profile || !csCtx) return;
    var token = ++categoryStatsToken;
    $('categoryStatsMsg').textContent = '';

    var url = '/api/category-timesheet?userId=' + profile.id
      + '&activityId=' + csCtx.activityId
      + '&period=' + csPeriod
      + (csPeriod === 'period' ? '&periodOffset=' + csPeriodOffset : '&weekOffset=' + csWeekOffset)
      + (csCtx.memberId ? '&memberId=' + encodeURIComponent(csCtx.memberId) : '');

    api('GET', url).then(function (data) {
      if (token !== categoryStatsToken) return;
      $('categoryStatsMsg').textContent = '';
      csLastData = data;
      renderCategoryStats(data);
    }).catch(function (err) {
      if (token !== categoryStatsToken) return;
      $('categoryStatsMsg').textContent = err.message;
    });
  }

  // Nom complet, avec repli si le nom de famille manque.
  function categoryStatsFullName(name, lastName) {
    return lastName ? (name + ' ' + lastName) : (name || '');
  }

  // Couleur d'une case ou d'une part : la couleur de l'activité pour le temps
  // NON rattaché, une nuance de celle-ci pour chaque catégorie.
  // `fallbackRank` (6 septembre 2026) : le rang de nuance porté par la part
  // elle-même (`shadeIndex`), utilisé quand la réponse ne contient pas la
  // table `shadeByCategory`.
  //
  // ⚠️ Pourquoi ce repli existe : les trois réponses du serveur ne portent PAS
  // le rang de la même façon. /category-timesheet et /category-chart
  // envoient la table complète `shadeByCategory` (la grille et le graphique
  // doivent colorer des cases dont ils n'ont pas la part sous la main), tandis
  // que /category-stats — celle du mode « Aujourd'hui » et de la page solo —
  // met un `shadeIndex` sur CHAQUE part et pas de table. Sans ce repli, le rang
  // était introuvable, `TMT.poleColor(base, null, ...)` renvoyait la couleur
  // de base, et TOUTES les catégories ressortaient de la couleur de l'activité
  // — exactement ce qu'Emilien a vu en appuyant sur « Aujourd'hui ».
  //
  // Les deux sources donnent le même rang (`shadeRanks` côté serveur, position
  // parmi toutes les catégories de l'activité, retirées comprises) : le repli
  // ne peut donc pas produire une couleur différente de la table, il comble
  // juste son absence. La règle de couleur reste unique, ici.
  function categoryColorFor(data, category, fallbackRank) {
    if (category === null || category === undefined) return data.baseColor;
    var rank = data.shadeByCategory ? data.shadeByCategory[category] : undefined;
    if (rank === undefined || rank === null) rank = fallbackRank;
    return TMT.poleColor(data.baseColor, rank === undefined ? null : rank);
  }

  // ⚠️ 6 septembre 2026, demande d'Emilien : « je souhaite que la barre
  // supérieure soit de la même couleur que l'activité ». La barre d'en-tête de
  // la fenêtre prend donc la couleur que CE membre a choisie pour cette
  // activité — la même que sa part dans le camembert d'où l'on vient, et la
  // même que celle réservée au temps « Sans catégorie » à l'intérieur.
  //
  // Le texte suit textColorForTheme, comme les boutons d'activité du Chrono :
  // les couleurs d'activité viennent d'une palette contrainte par thème (voir
  // public/theme-palette.js), dont c'est justement la raison d'être — blanc
  // fixe en sombre, foncé fixe en clair, lisible par construction sur les huit
  // couleurs. Pas de calcul de contraste par couleur, qui rouvrirait le
  // problème réglé le 28 août.
  // La classe `tinted` fait le reste en CSS : le bouton de fermeture, qui a
  // normalement le fond d'une carte et une bordure grise, devient transparent
  // avec une bordure de la couleur du texte. Sans ça il resterait une petite
  // boîte pâle posée sur la barre colorée.
  function paintCategoryStatsHeader(color) {
    var bar = $('categoryStatsModal').querySelector('.viewProfileIdentity');
    if (!bar) return;
    bar.classList.toggle('tinted', !!color);
    bar.style.background = color || '';
    bar.style.color = color ? textColorForTheme(currentTheme) : '';
  }

  function renderCategoryStats(data) {
    // ⚠️ 6 septembre 2026 : « supprimer l'inscription temps tout en haut ».
    // La ligne « Mon temps » / « Temps de X » a disparu. Sur une activité
    // partagée, l'information qu'elle portait — on regarde le temps d'UNE
    // personne, pas le total de l'activité — reste indispensable : elle passe
    // dans le titre lui-même, et seulement quand ce n'est PAS son propre temps.
    // Chez soi, le titre est le seul nom de l'activité, comme demandé.
    $('categoryStatsTitle').textContent = data.isSelf
      ? (data.activityName || '')
      : (data.activityName || '') + ' · '
        + categoryStatsFullName(data.memberName, data.memberLastName);
    paintCategoryStatsHeader(data.baseColor);

    // ----- La grille, dessinée par les fonctions de la Feuille de temps -----
    var ids = {
      grid: 'csTsGrid', calendar: 'csTsCalendar', frozen: 'csTsFrozenCol',
      weekLabel: 'csTsWeekLabel', prevBtn: 'csTsPrevWeek', nextBtn: 'csTsNextWeek',
      emptyHint: 'csTsEmptyHint',
      colorOf: function (slot) { return categoryColorFor(data, slot.category); },
      tappable: false,
    };
    if (data.period === 'month' || data.period === 'period') renderTimesheetMonth(data, ids);
    else renderTimesheetWeek(data, ids);

    // ----- La répartition, synchronisée sur la grille ci-dessus -----
    if (!csTodayMode) renderCategoryPie(data.breakdown, gridRangeLabel(data), data);
  }

  // ===================== PÔLES & SECTEURS — CAMEMBERT/LÉGENDE =====================
  // 21 septembre 2026, segment Statistiques : « chaque secteur doit apparaître
  // comme une part de camembert séparée, de la même couleur que son pôle
  // parent » (noesis-timetracker-poles-secteurs.md), et rappel du même doc —
  // la légende, elle, reste STRICTEMENT au niveau pôle (jamais le détail
  // secteur, exactement comme l'Objectifs/la Feuille de temps/le Graphique).
  //
  // Reçoit les parts « à plat » telles que categoryBreakdownForRange les
  // renvoie (une part par pôle OU par secteur, `parentKey`/`parentName`
  // additifs posés par le serveur) et produit, à partir de la MÊME source
  // (jamais deux calculs qui pourraient diverger) :
  //   - `slices` : les mêmes parts, réordonnées pour que toutes celles d'un
  //     même pôle (son propre temps direct s'il existe + chacun de ses
  //     secteurs) soient CONTIGUËS dans le camembert — sinon la tranche d'un
  //     AUTRE pôle pourrait s'intercaler entre deux tranches de même couleur,
  //     cassant la lecture du regroupement visuel. Le petit espace physique
  //     entre deux parts (déjà dessiné par `gap` dans renderPie, entre TOUTE
  //     paire de tranches consécutives) suffit à distinguer un secteur de son
  //     pôle sans rien ajouter au tracé lui-même.
  //   - `legend` : une entrée par PÔLE (son temps direct + tous ses secteurs
  //     additionnés) plus la part « Sans pôle » — jamais une ligne par
  //     secteur. Le pourcentage de chaque ligne est recalculé sur le temps
  //     total du groupe plutôt que sommé depuis les pourcentages déjà
  //     arrondis de chaque part, pour éviter un écart d'arrondi cumulé.
  // Les groupes restent triés par temps total décroissant, comme le tri par
  // part avant ce chantier — comportement inchangé tant qu'aucune part n'a de
  // `parentKey` (toute activité qui n'utilise pas encore les secteurs).
  function groupCategoryPartsByPole(colored, totalSeconds) {
    var order = [];
    var groups = {};
    colored.forEach(function (c) {
      var groupKey = c.parentKey || c.category || 'none';
      // 22 septembre 2026 (sélection d'un pôle, voir renderGroupedCategoryPie
      // plus bas) : posé directement sur la part/tranche, pour que renderPie
      // puisse relayer le clic d'une tranche sans rien connaître du
      // regroupement lui-même.
      c.groupKey = groupKey;
      if (!groups[groupKey]) {
        groups[groupKey] = {
          groupKey: groupKey,
          // Une part de secteur peut arriver avant celle de son pôle (l'ordre
          // d'entrée suit le tri par temps décroissant du serveur, pas la
          // hiérarchie) — le nom du pôle depuis `parentName` sert de premier
          // repli ; la branche `!c.parentKey` plus bas le remplace par le nom
          // exact de la part-pôle elle-même dès qu'elle apparaît, y compris
          // pour reprendre son éventuel suffixe « (retirée) ».
          name: c.parentKey ? (c.parentName || t('Pôle')) : c.ownName,
          color: c.color,
          seconds: 0,
          parts: [],
        };
        order.push(groupKey);
      }
      var g = groups[groupKey];
      g.parts.push(c);
      g.seconds += c.seconds;
      if (!c.parentKey) { g.name = c.ownName; g.color = c.color; }
    });
    order.sort(function (ka, kb) { return groups[kb].seconds - groups[ka].seconds; });

    var slices = [];
    order.forEach(function (key) {
      var g = groups[key];
      // Au sein d'un même groupe : le temps direct du pôle d'abord (s'il
      // existe), puis ses secteurs par temps décroissant — ordre purement
      // visuel, ces parts étant de toute façon indiscernables à la seule
      // couleur.
      g.parts.sort(function (a, b) {
        if (!a.parentKey !== !b.parentKey) return a.parentKey ? 1 : -1;
        return b.seconds - a.seconds;
      });
      slices = slices.concat(g.parts);
    });

    var legend = order.map(function (key) {
      var g = groups[key];
      return {
        groupKey: g.groupKey,
        name: g.name,
        color: g.color,
        seconds: g.seconds,
        percent: totalSeconds > 0 ? Math.round((g.seconds / totalSeconds) * 100) : 0,
        // Exposé pour la sélection d'un pôle (22 septembre 2026) : ses
        // propres parts (son temps direct éventuel + chacun de ses secteurs),
        // pour construire le détail par secteur sans recalculer quoi que ce
        // soit — toujours la même source que les tranches et la ligne
        // ci-dessus, jamais un second calcul qui pourrait diverger.
        parts: g.parts,
      };
    });
    return { slices: slices, legend: legend };
  }

  // Sélection d'un pôle en Répartition par catégorie (22 septembre 2026,
  // demande d'Emilien, remplace le `tapReveal` du 21 septembre) : « lorsque
  // je clique sur un pôle [...] au milieu, il ne s'affiche uniquement le
  // temps du pôle sans le nom. Et en bas, au lieu d'avoir toutes les heures
  // par pôle, il ne s'affiche que les heures par secteur du pôle
  // sélectionné. » Un second clic sur le même pôle (sa tranche — la légende
  // par secteur, elle, n'est plus cliquable, voir renderPie) désélectionne
  // et revient à l'affichage par défaut.
  //
  // `selection` est un petit objet `{ key }` mutable, propre à CHAQUE écran
  // (une instance pour la fenêtre flottante, une pour la page d'activité
  // solo — voir csDrilldownSelection/soloDrilldownSelection plus bas) : les
  // deux écrans partagent cette fonction mais jamais leur état de sélection.
  //
  // ⚠️ Le camembert lui-même (les tranches) NE CHANGE PAS avec la sélection —
  // seuls le centre et la légende du bas sont concernés, Emilien ne demande
  // rien de plus.
  function renderGroupedCategoryPie(pieIds, colored, totalSeconds, selection) {
    var grouped = groupCategoryPartsByPole(colored, totalSeconds);
    var selected = null;
    if (selection.key != null) {
      selected = grouped.legend.filter(function (g) { return g.groupKey === selection.key; })[0] || null;
      // La clé sélectionnée peut ne plus exister (nouvelle période, nouvelle
      // activité, pôle retiré entre-temps) : on oublie silencieusement plutôt
      // que d'afficher une sélection fantôme.
      if (!selected) selection.key = null;
    }

    var legendItems = grouped.legend;
    var centerOverride = null;
    if (selected) {
      // Détail par SECTEUR du pôle sélectionné : sa propre liste `parts`
      // (temps direct du pôle éventuel + chacun de ses secteurs), jamais
      // recalculée depuis autre chose que ce que le camembert affiche déjà.
      // Le temps direct du pôle (non rattaché à un secteur précis) garde une
      // ligne à part — masquer ce temps ferait que les lignes affichées ne
      // totaliseraient plus le temps du pôle montré au centre.
      legendItems = selected.parts.map(function (p) {
        return {
          name: p.parentKey ? p.ownName : t('Sans secteur'),
          color: p.color,
          seconds: p.seconds,
          percent: selected.seconds > 0 ? Math.round((p.seconds / selected.seconds) * 100) : 0,
        };
      }).sort(function (a, b) { return b.seconds - a.seconds; });
      // « uniquement le temps du pôle sans le nom » : la valeur seule, le
      // libellé du centre (normalement « total ») est vidé plutôt que
      // remplacé par le nom du pôle.
      centerOverride = { value: formatHMStats(selected.seconds), label: '' };
    }

    renderPie(grouped.slices, totalSeconds, {
      wrap: pieIds.wrap,
      emptyHint: pieIds.emptyHint,
      legend: legendItems,
      centerOverride: centerOverride,
      onGroupTap: function (groupKey) {
        selection.key = selection.key === groupKey ? null : groupKey;
        renderGroupedCategoryPie(pieIds, colored, totalSeconds, selection);
      },
    });
  }

  function renderCategoryPie(breakdown, label, data) {
    var parts = (breakdown && breakdown.categories) || [];
    $('csStatsLabel').textContent = label ? t(label) : '';

    var colored = parts.map(function (p) {
      var ownName = (p.category === null ? t('Sans pôle') : (p.name || t('Pôle')))
        + (p.frozen ? ' (' + t('retirée') + ')' : '');
      return {
        category: p.category,
        parentKey: p.parentKey,
        parentName: p.parentName,
        ownName: ownName,
        // Nom affiché au survol de LA TRANCHE (infobulle SVG, `renderPie`) :
        // « <pôle> · <secteur> » pour une part de secteur — jamais affiché à
        // la légende (voir groupCategoryPartsByPole ci-dessus), seulement ici
        // où chaque secteur reste une tranche à part.
        name: p.parentKey ? ((p.parentName || t('Pôle')) + ' · ' + ownName) : ownName,
        seconds: p.seconds,
        percent: p.percent,
        // Le rang de la part est passé en repli : en mode « Aujourd'hui »,
        // c'est le seul endroit où il se trouve (voir categoryColorFor).
        color: categoryColorFor(data, p.category, p.shadeIndex),
      };
    });
    var totalSeconds = breakdown ? breakdown.totalSeconds : 0;
    // Nouvelle donnée (nouvelle période, bascule « Aujourd'hui », nouvelle
    // activité) : on repart toujours de l'affichage par défaut plutôt que de
    // garder une sélection qui pourrait ne plus avoir de sens.
    csDrilldownSelection.key = null;
    // Le camembert est dessiné par renderPie, la fonction de la Répartition,
    // appelée telle quelle : mêmes proportions, même trou central. Centre et
    // légende du bas sont gérés par renderGroupedCategoryPie ci-dessus — voir
    // son commentaire (sélection d'un pôle, 22 septembre 2026).
    renderGroupedCategoryPie(
      { wrap: 'categoryStatsPie', emptyHint: 'categoryStatsPieEmptyHint' },
      colored, totalSeconds, csDrilldownSelection
    );
  }

  // ----- Bouton « Aujourd'hui » : désynchronise la répartition -----
  // Même mécanisme que #statsPieTodayBtn dans le volet Statistiques : la
  // grille continue de vivre sa vie, seule la répartition se recale sur la
  // journée en cours. Un second appui resynchronise, sans redemander au
  // serveur une réponse déjà reçue (csLastData).
  function syncCsTodayBtn() {
    var btn = $('csPieTodayBtn');
    if (!btn) return;
    btn.classList.toggle('active', csTodayMode);
    btn.setAttribute('aria-pressed', csTodayMode ? 'true' : 'false');
  }

  function loadCsToday() {
    if (!profile || !csCtx) return;
    var token = categoryStatsToken;
    var today = toDateValue(new Date());
    var url = '/api/category-stats?userId=' + profile.id
      + '&activityId=' + csCtx.activityId + '&from=' + today + '&to=' + today
      + (csCtx.memberId ? '&memberId=' + encodeURIComponent(csCtx.memberId) : '');
    api('GET', url).then(function (data) {
      // L'utilisateur a pu re-cliquer (ou fermer) pendant la requête : ne rien
      // peindre si le mode n'est plus actif, sinon une réponse tardive
      // écraserait la répartition resynchronisée.
      if (!csTodayMode || token !== categoryStatsToken) return;
      renderCategoryPie(data, "Aujourd'hui", data);
    }).catch(function (err) { $('categoryStatsMsg').textContent = err.message; });
  }

  $('csPieTodayBtn').addEventListener('click', function () {
    csTodayMode = !csTodayMode;
    syncCsTodayBtn();
    if (csTodayMode) loadCsToday();
    else if (csLastData) renderCategoryPie(csLastData.breakdown, gridRangeLabel(csLastData), csLastData);
  });

  $('csTsPrevWeek').addEventListener('click', function () {
    if (csPeriod === 'period') csPeriodOffset += 1; else csWeekOffset += 1;
    loadCategoryStats();
  });
  $('csTsNextWeek').addEventListener('click', function () {
    if (csPeriod === 'period') { if (csPeriodOffset === 0) return; csPeriodOffset -= 1; }
    else { if (csWeekOffset === 0) return; csWeekOffset -= 1; }
    loadCategoryStats();
  });
  setupStatsPeriodMenu($('csTsPeriodBtn'), $('csTsPeriodMenu'), function (period) {
    csPeriod = period === 'period' ? 'period' : 'week';
    csWeekOffset = 0;
    csMonthOffset = 0;
    csPeriodOffset = 0;
    loadCategoryStats();
  });

  // ============ STATISTIQUES D'UNE ACTIVITÉ SOLO, PAR CATÉGORIE ============
  // Discussion « Activité solo », 5 septembre 2026. Demande d'Emilien :
  // « lorsqu'un sous-projet a été créé, une section statistique apparaît comme
  // pour les activités partagées [...] cette statistique montre les
  // statistiques de l'activité par sous-projets. »
  //
  // 17 septembre 2026 (suppression totale des sous-projets) : la section
  // affiche désormais la répartition par CATÉGORIE Objectifs, et non plus par
  // sous-projet. Conséquence directe sur son affordance d'ouverture — voir
  // syncSoloStatsTab ci-dessous.
  //
  // ⚠️ Ce que cette section NE fait pas, et c'est le point de conception :
  // elle ne réutilise PAS renderCategoryStats (la fenêtre flottante du
  // chantier « Chrono — sous-projets », devenu « Chrono — catégories »).
  // Celle-ci dessine désormais une grille de Feuille de temps complète en plus
  // du camembert, avec son propre état (csCtx, csTodayMode, ses offsets de
  // semaine) — s'y accrocher rendrait cette section dépendante d'un écran qui
  // bouge vite, et l'y faire entrer demanderait de le paramétrer de bout en
  // bout. Les deux écrans partagent ce qui est STABLE : la route,
  // TMT.poleColor et renderPie. Rien d'autre.
  //
  // ⚠️ Le temps enregistré SANS catégorie forme sa propre part. Le
  // rattachement à une catégorie au démarrage du chrono est optionnel et
  // c'est le cas normal : masquer cette part donnerait un camembert dont les
  // tranches ne font pas le total affiché juste au-dessus.
  var currentSoloStatsPeriod = 'week';
  // Pôle sélectionné dans la Répartition par catégorie de CETTE section (22
  // septembre 2026) — propre à la page d'activité solo, jamais partagée avec
  // csDrilldownSelection (fenêtre flottante) — voir renderGroupedCategoryPie.
  var soloDrilldownSelection = { key: null };

  // 17 septembre 2026 : l'ancienne affordance (« la section n'existe qu'à
  // partir du premier sous-projet ») n'a plus de sens — une catégorie existe
  // TOUJOURS (au moins la catégorie par défaut, voir goals.js), le Chrono ne
  // propose d'ailleurs plus que des catégories depuis la suppression des
  // sous-projets. La section apparaît donc désormais dès que l'activité a du
  // temps RATTACHÉ À UNE CATÉGORIE, déjà enregistré — même condition, adaptée,
  // que le filtre d'ouverture de la fenêtre flottante (csCanOpen ci-dessus) :
  // une section qui s'ouvre doit toujours avoir quelque chose à montrer.
  // Appelée depuis loadActivityPage() (recherche "syncSoloStatsTab" pour son
  // appelant), pas depuis le rendu de la liste des sous-projets comme avant —
  // ce rendu-là n'a plus aucun rapport avec cette section.
  // 10 oct. 2026 (Emilien) : les statistiques de la fenêtre Activité sont PAR MEMBRE : inutiles seul. Une activité non
  // partagée (< 2 membres) n'a donc ni onglet « Statistiques » ni rangée d'onglets (supprimée, pas masquée : aucun vide
  // sous le titre) et ouvre directement « Pôles & secteurs ». Seule règle : currentActivityIsShared.
  function syncActivityTabs() {
    var sw = $('activityPageSectionSwitch');
    if (sw) sw.classList.toggle('hidden', !currentActivityIsShared);
    $('activityPageTabStats').classList.toggle('hidden', !currentActivityIsShared);
    if (!currentActivityIsShared && activityPageSection === 'stats') setActivityPageSection('sub');
  }

  function renderSoloCategoryPie(data) {
    var parts = data.categories || [];
    var colored = parts.map(function (p) {
      var ownName = (p.category === null ? t('Sans pôle') : (p.name || t('Pôle')))
        + (p.frozen ? ' (' + t('retirée') + ')' : '');
      return {
        category: p.category,
        parentKey: p.parentKey,
        parentName: p.parentName,
        ownName: ownName,
        // Voir renderCategoryPie/groupCategoryPartsByPole : même distinction
        // « nom de tranche (pôle · secteur) » vs « nom de légende (pôle
        // seul) » ici, sur la même donnée de secteurs.
        name: p.parentKey ? ((p.parentName || t('Pôle')) + ' · ' + ownName) : ownName,
        seconds: p.seconds,
        percent: p.percent,
        color: TMT.poleColor(data.baseColor, p.shadeIndex),
      };
    });
    // Nouvelle donnée (nouvelle période, nouvelle activité) : on repart de
    // l'affichage par défaut — voir renderCategoryPie.
    soloDrilldownSelection.key = null;
    // Centre et légende du bas gérés par renderGroupedCategoryPie (sélection
    // d'un pôle, 22 septembre 2026) — voir son commentaire.
    renderGroupedCategoryPie(
      { wrap: 'soloStatsPie', emptyHint: 'soloStatsPieEmptyHint' },
      colored, data.totalSeconds, soloDrilldownSelection
    );
  }

  // ⚠️ Pourquoi `period` et non `from`/`to` : la fenêtre flottante s'ouvre
  // toujours DEPUIS un écran qui affiche déjà une fenêtre de jours, et lui
  // transmet ses bornes. Ici il n'y a rien au-dessus — c'est periodRange, côté
  // serveur, qui convertit la période. La même source que partout ailleurs,
  // plutôt qu'un second calcul de dates en JS qui divergerait au premier
  // changement de règle.
  function loadSoloCategoryStats() {
    if (!profile || !currentCommunityActivityId) return;
    var activityId = currentCommunityActivityId;
    $('soloStatsMsg').textContent = '';
    api('GET', '/api/category-stats?userId=' + profile.id
      + '&activityId=' + encodeURIComponent(activityId)
      + '&period=' + currentSoloStatsPeriod)
      .then(function (data) {
        // Garde anti-réponse-en-vol : l'activité regardée a pu changer pendant
        // la requête (même motif que loadSubProjects et loadDiscussion).
        if (String(activityId) !== String(currentCommunityActivityId)) return;
        $('soloStatsLabel').textContent = t(data.periodLabel || '');
        renderSoloCategoryPie(data);
      })
      .catch(function (err) { $('soloStatsMsg').textContent = err.message; });
  }

  setupStatsPeriodMenu($('soloStatsPeriodBtn'), $('soloStatsPeriodMenu'), function (period) {
    currentSoloStatsPeriod = period;
    loadSoloCategoryStats();
  });

  // ----- Section Graphique de la fenêtre (5 septembre 2026) -----
  // « Les mêmes fonctions que dans stat » : c'est littéralement renderChart et
  // buildChartSeries du volet Statistiques qui dessinent, l'infobulle au doigt
  // et le recentrage sur les données les plus récentes compris. Le seul code
  // propre à cette section est l'ADAPTATEUR ci-dessous, qui rhabille les
  // points « par catégorie » du serveur dans la forme que buildChartSeries
  // attend — ce qui évite de toucher à cette fonction-là, partagée avec la
  // page de visite d'un profil.
  var categoryChartToken = 0;

  // `categories` (serveur) -> `activities` (forme attendue par
  // buildChartSeries). L'identité d'une série doit rester STABLE d'un point à
  // l'autre : la clé de catégorie elle-même pour une catégorie, 'none' pour
  // le temps non rattaché — un `null` ferait fusionner toutes les séries sans
  // identifiant.
  function categoryChartPoints(data) {
    return (data.points || []).map(function (p) {
      return Object.assign({}, p, {
        activities: (p.categories || []).map(function (e) {
          return {
            activityId: e.category === null ? 'none' : e.category,
            name: e.category === null ? t('Sans pôle') : (e.name || t('Pôle')),
            color: categoryColorFor(data, e.category),
            seconds: e.seconds,
          };
        }),
      });
    });
  }

  var CATEGORY_CHART_IDS = {
    box: 'csChart', wrap: 'csChartWrap', legend: 'csChartLegend',
    tooltip: 'csChartTooltip', emptyHint: 'csChartEmptyHint',
  };

  function loadCategoryChart() {
    if (!profile || !csCtx) return;
    var token = ++categoryChartToken;
    var url = '/api/category-chart?userId=' + profile.id
      + '&activityId=' + csCtx.activityId
      + '&granularity=' + csChartGranularity
      + (csCtx.memberId ? '&memberId=' + encodeURIComponent(csCtx.memberId) : '');

    api('GET', url).then(function (data) {
      if (token !== categoryChartToken) return;
      renderChart(categoryChartPoints(data), CATEGORY_CHART_IDS);
    }).catch(function () {
      if (token !== categoryChartToken) return;
      // Un graphique en échec ne doit pas emporter la fenêtre : la grille et
      // la répartition, servies par un autre appel, restent affichées.
      renderChart([], CATEGORY_CHART_IDS);
    });
  }

  setupStatsPeriodMenu($('csChartPeriodBtn'), $('csChartPeriodMenu'), function (g) {
    csChartGranularity = g === 'week' || g === 'period' ? g : 'day';
    loadCategoryChart();
  });

  $('categoryStatsClose').addEventListener('click', closeCategoryStats);
  $('categoryStatsModal').addEventListener('click', function (e) {
    // Appui sur le fond (hors de la carte) = fermeture, comme les autres
    // fenêtres flottantes de l'app.
    if (e.target === this) closeCategoryStats();
  });

  // ----- Zone d'appui n° 1 : les cases colorées de la Feuille de temps -----
  // Écouteur DÉLÉGUÉ sur les deux conteneurs, posé une seule fois : la grille
  // est réécrite en innerHTML à chaque rendu, un écouteur par case serait
  // reposé des centaines de fois (672 cases en vue Semaine).
  function bindTimesheetCategoryTap(containerId) {
    var el = $(containerId);
    if (!el) return;
    el.addEventListener('click', function (e) {
      var slot = e.target.closest('[data-activity-id]');
      if (!slot || !lastStatsGridRange) return;
      openCategoryStats({
        activityId: Number(slot.getAttribute('data-activity-id')),
        name: slot.getAttribute('data-activity-name') || '',
        // La case EST peinte de la couleur de l'activité : on la relit sur
        // elle plutôt que d'ajouter un attribut de plus sur 672 cases. Le
        // navigateur renvoie un « rgb(...) », qui convient tel quel comme
        // fond — la barre est ainsi teintée dès l'ouverture (6 septembre 2026).
        color: slot.style.backgroundColor || '',
        from: lastStatsGridRange.from,
        to: lastStatsGridRange.to,
      });
    });
  }
  bindTimesheetCategoryTap('tsGrid');
  bindTimesheetCategoryTap('tsCalendar');

  // ----- Section Graphique : une courbe d'évolution par activité sur la
  // période sélectionnée, plus une courbe Total agrégeant toutes les
  // activités — remplace l'ancien "Détail par jour" (renderDaily) et,
  // depuis le 29 août 2026, l'ancienne bascule barres/courbe (barres
  // retirées à la demande d'Emilien : uniquement la courbe désormais).
  // Légende obligatoire dès que la courbe Total s'ajoute à celle(s)
  // d'activité (voir dataviz : légende dès 2 séries), et survol en
  // crosshair + infobulle flottante (pattern par défaut pour un graphique
  // en courbe, voir dataviz : interaction). -----

  // Étiquette d'un point du Graphique. Utilitaire générique, partagé avec la
  // Communauté (renderActivityChart plus bas, jamais modifiée par
  // Statistiques) : ses points n'ont pas de `granularity`, donc ils passent
  // toujours par la branche jour ci-dessous, comportement inchangé pour eux.
  // Pour Statistiques (1er septembre 2026, granularité semaine/mois du
  // Graphique), le serveur envoie déjà `shortLabel`/`fullLabel` tout formatés
  // (voir chartBreakdownForUser, server/lib/stats.js) — pas de calcul de date
  // ici pour ces deux cas.
  function dayChartLabel(d, shortForm) {
    if (d.granularity === 'week' || d.granularity === 'month' || d.granularity === 'period') {
      // Mois : en anglais, nom du mois formaté par le navigateur (le serveur envoie du français).
      if (d.granularity === 'month' && currentLang === 'en' && d.isoDate) {
        return new Date(d.isoDate + 'T00:00:00').toLocaleDateString(dateLocale(), { month: shortForm ? 'short' : 'long', year: 'numeric' });
      }
      return shortForm ? d.shortLabel : t(d.fullLabel);
    }
    var dateObj = new Date(d.isoDate + 'T00:00:00');
    var dm = pad(dateObj.getDate()) + '/' + pad(dateObj.getMonth() + 1);
    return shortForm ? dm : (t(d.dayOfWeek) + ' ' + dm);
  }

  // Construit, à partir du détail journalier de la période, une série par
  // activité (temps en secondes par jour, zéro pour les jours sans cette
  // activité) plus une série Total (somme déjà fournie par jour). Couleur
  // de chaque activité = sa couleur déjà attribuée (identité stable,
  // jamais recalculée) ; couleur du Total = textColorForTheme (blanc en
  // sombre, noir en clair), comme demandé. Ordre = temps total décroissant
  // sur la période, comme la légende du Camembert, Total toujours en
  // dernier.
  function buildChartSeries(sortedDays) {
    var byActivity = {};
    var order = [];
    sortedDays.forEach(function (d) {
      (d.activities || []).forEach(function (a) {
        if (!byActivity[a.activityId]) {
          byActivity[a.activityId] = { activityId: a.activityId, name: a.name, color: a.color, deleted: false, total: 0 };
          order.push(a.activityId);
        }
        byActivity[a.activityId].total += a.seconds;
        byActivity[a.activityId].name = a.name;
        byActivity[a.activityId].color = a.color;
        // Activité supprimée (plus de rattachement de l'utilisateur) : absente de la légende,
        // mais son temps reste dans la bulle. `deleted` = vrai dès qu'une entrée le dit.
        if (a.deleted) byActivity[a.activityId].deleted = true;
      });
    });

    var activities = order.map(function (id) { return byActivity[id]; })
      .sort(function (a, b) { return b.total - a.total; });

    var series = activities.map(function (act) {
      return {
        id: act.activityId,
        name: act.name,
        color: act.color,
        isTotal: false,
        deleted: act.deleted,
        values: sortedDays.map(function (d) {
          var found = (d.activities || []).find(function (a) { return a.activityId === act.activityId; });
          return found ? found.seconds : 0;
        }),
      };
    });

    series.push({
      id: '__total__',
      name: t('Total'),
      color: '#ffffff', // courbe Total : blanche comme avant (pas un titre sur cellule colorée, donc hors règle « en creux »)
      isTotal: true,
      values: sortedDays.map(function (d) { return d.totalSeconds; }),
    });

    return series;
  }

  // ⚠️ 5 septembre 2026 (chantier « Chrono — sous-projets », débordement
  // signalé sur le Graphique) : `ids` OPTIONNEL, mêmes valeurs par défaut que
  // les ids du volet Statistiques. Absent, tout se passe exactement comme
  // avant pour l'appelant de l'onglet Stats ; présent, la MÊME fonction
  // dessine le graphique de la fenêtre de détail par sous-projet.
  //
  // Emilien demande « les mêmes fonctions que dans stat » : les cloner aurait
  // été le plus court chemin pour que les deux divergent au premier
  // ajustement. Même choix que pour renderTimesheetWeek/renderTimesheetMonth
  // la veille.
  function chartIds(ids) {
    return {
      box: (ids && ids.box) || 'statsChart',
      wrap: (ids && ids.wrap) || 'statsChartWrap',
      legend: (ids && ids.legend) || 'statsChartLegend',
      tooltip: (ids && ids.tooltip) || 'chartTooltip',
      emptyHint: (ids && ids.emptyHint) || 'statsChartEmptyHint',
    };
  }

  // Résumé lu à la place du tracé : période couverte, puis le total de chaque série (Total, activités).
  function chartSummary(sorted, series) {
    var parts = series.filter(function (s) { return !s.deleted; }).map(function (s) {
      var sum = 0; (s.values || []).forEach(function (v) { sum += Number(v) || 0; });
      return s.name + ' ' + formatHM(sum);
    });
    return t('Graphique du temps par jour') + ' ' + sorted[0].isoDate + ' → ' + sorted[sorted.length - 1].isoDate + ' : ' + parts.join(', ');
  }

  function renderChartLegend(series, legendId) {
    var legend = $(legendId || 'statsChartLegend');
    legend.innerHTML = '';
    series.forEach(function (s) {
      if (s.deleted) return; // légende : jamais d'activité supprimée
      var row = document.createElement('div');
      row.className = 'chartLegendRow' + (s.isTotal ? ' chartLegendTotal' : '');
      var dot = document.createElement('span');
      dot.className = 'chartLegendDot';
      dot.style.background = s.color;
      var label = document.createElement('span');
      label.className = 'chartLegendLabel';
      label.textContent = s.name;
      row.appendChild(dot); row.appendChild(label);
      legend.appendChild(row);
    });
  }

  // ⚠️ 14 septembre 2026 (à la demande d'Emilien, « je voulais justement
  // utiliser le même pattern ») : ce rendu (SVG + crosshair/infobulle au
  // survol) portait trois implémentations quasi identiques — ici, et dans
  // renderActivityChart (page d'une activité partagée) et
  // renderChart(VIEW_PROFILE_CHART_IDS) (page de visite d'un profil). Réunifiées en une
  // seule fonction, suivant exactement le même principe déjà appliqué au
  // Chrono↔Sous-projets le 5 septembre 2026 (voir chartIds/SP_CHART_IDS
  // ci-dessus) : ce qui varie par appelant (ids DOM, axe des séries via
  // `buildSeries`, dimensions) passe par `idsIn`, le reste — tracé, étiquettes
  // éclaircies selon densité, survol, légende, recadrage sur les dernières
  // données — ne vit plus qu'ici. Les trois appelants gardent leurs valeurs
  // par défaut d'origine (largeur minimale, dépendance à `box.clientWidth`,
  // hauteur/paddings) via ces options, pour un rendu visuellement inchangé.
  // Le seuil d'éclaircissement des étiquettes (`minLabelPx`, plus bas) reste
  // ce qu'il était dans les trois implémentations avant cette réunification :
  // du code mort, jamais atteint — vérifié par test, pas supposé. La largeur
  // du graphique garantit toujours un espacement ≥56px entre deux points
  // (CHART_DAY_SPACING), donc `stepW` ne descend jamais sous le seuil de 34px
  // qui déclencherait l'éclaircissement (vestige d'un ancien zoom tactile
  // retiré). Ce refactor ne change donc aucun comportement visuel ici.
  function renderChart(days, idsIn) {
    var C = chartIds(idsIn);
    var opts = idsIn || {};
    var buildSeries = opts.buildSeries || buildChartSeries;
    var minWidthFloor = opts.minWidthFloor != null ? opts.minWidthFloor : 280;
    var useClientWidth = opts.useClientWidth !== false;
    var height = opts.height || 180;
    var padTop = opts.padTop != null ? opts.padTop : 14;
    var padBottom = opts.padBottom != null ? opts.padBottom : 26;

    var box = $(C.box);
    box.innerHTML = '';
    var hasData = days && days.length > 0;
    $(C.emptyHint).classList.toggle('hidden', hasData);
    $(C.legend).innerHTML = '';
    $(C.tooltip).classList.add('hidden');
    if (!hasData) return;

    var sorted = days.slice().sort(function (a, b) { return a.isoDate < b.isoDate ? -1 : 1; });
    var total = sorted.length;

    // Espacement fixe entre les points (voir CHART_DAY_SPACING en haut du
    // fichier — plus de zoom, voir son commentaire) : tous les jours sont
    // toujours dessinés, le graphique s'élargit avec l'historique et défile
    // horizontalement nativement dans .chartScroll (styles.css) au besoin.
    var padSide = 8;
    var minWidth = useClientWidth ? Math.max(minWidthFloor, box.clientWidth || minWidthFloor) : minWidthFloor;
    var width = Math.max(minWidth, padSide * 2 + CHART_DAY_SPACING * total);
    var innerW = width - padSide * 2;
    var stepW = innerW / total;

    function xFor(i) { return padSide + stepW * (i + 0.5); }

    var series = buildSeries(sorted);
    var maxSeconds = sorted.reduce(function (m, d) { return Math.max(m, d.totalSeconds); }, 0) || 1;

    var plotH = height - padTop - padBottom;

    function yFor(seconds) { return padTop + plotH - (seconds / maxSeconds) * plotH; }

    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.setAttribute('class', 'chartSvg');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', chartSummary(sorted, series)); // alternative texte résumée du graphique
    svg.style.width = width + 'px';
    svg.style.height = height + 'px';

    var baseline = document.createElementNS(svgNS, 'line');
    baseline.setAttribute('x1', 0); baseline.setAttribute('x2', width);
    baseline.setAttribute('y1', height - padBottom); baseline.setAttribute('y2', height - padBottom);
    baseline.setAttribute('class', 'chartAxisLine');
    svg.appendChild(baseline);

    // Le Total est dessiné en dernier (donc visuellement au-dessus des
    // courbes d'activité) : c'est la synthèse, elle doit rester lisible.
    var ordered = series.slice().sort(function (a, b) { return (a.isTotal ? 1 : 0) - (b.isTotal ? 1 : 0); });

    ordered.forEach(function (s) {
      var points = s.values.map(function (v, i) { return { x: xFor(i), y: yFor(v) }; });
      var pathD = points.map(function (p, i) { return (i === 0 ? 'M' : 'L') + p.x + ',' + p.y; }).join(' ');
      var line = document.createElementNS(svgNS, 'path');
      line.setAttribute('d', pathD);
      line.setAttribute('class', 'chartLine' + (s.isTotal ? ' chartLineTotal' : ''));
      line.style.stroke = s.color;
      svg.appendChild(line);

      points.forEach(function (p) {
        var dot = document.createElementNS(svgNS, 'circle');
        dot.setAttribute('cx', p.x); dot.setAttribute('cy', p.y); dot.setAttribute('r', 4);
        dot.setAttribute('class', 'chartDot');
        dot.style.fill = s.color;
        svg.appendChild(dot);
      });
    });

    // Étiquettes de l'axe X éclaircies selon l'espacement courant : à
    // l'espacement d'origine (56px) une étiquette par point tient déjà
    // large, mais un fort pincement "vers l'intérieur" peut resserrer les
    // points bien plus que la place que prend une étiquette, où une
    // étiquette par point se chevaucherait. Un pas minimal en pixels entre
    // deux étiquettes (~34px, assez pour "27/08") détermine combien en
    // sauter ; le dernier point garde toujours la sienne pour ne pas perdre
    // le repère du bord droit (le plus récent).
    var minLabelPx = 34;
    var labelStride = Math.max(1, Math.ceil(minLabelPx / stepW));
    sorted.forEach(function (d, i) {
      if (i % labelStride !== 0 && i !== total - 1) return;
      var x = xFor(i);
      var label = document.createElementNS(svgNS, 'text');
      label.setAttribute('x', x); label.setAttribute('y', height - 8);
      label.setAttribute('class', 'chartAxisLabel');
      label.setAttribute('text-anchor', 'middle');
      label.textContent = dayChartLabel(d, true);
      var halfLabel = label.textContent.length * 2.7; // 02 : étiquette du premier/dernier point jamais coupée par le bord
      if (x - halfLabel < 2) { label.setAttribute('x', 2); label.setAttribute('text-anchor', 'start'); }
      else if (x + halfLabel > width - 2) { label.setAttribute('x', width - 2); label.setAttribute('text-anchor', 'end'); }
      svg.appendChild(label);
    });

    // ----- Survol : crosshair vertical + infobulle listant chaque série au
    // jour survolé/touché (voir dataviz : interaction obligatoire par défaut
    // sur un graphique en courbe). -----
    var crosshair = document.createElementNS(svgNS, 'line');
    crosshair.setAttribute('y1', padTop); crosshair.setAttribute('y2', height - padBottom);
    crosshair.setAttribute('class', 'chartCrosshair hidden');
    svg.appendChild(crosshair);

    var hoverLayer = document.createElementNS(svgNS, 'rect');
    hoverLayer.setAttribute('x', 0); hoverLayer.setAttribute('y', 0);
    hoverLayer.setAttribute('width', width); hoverLayer.setAttribute('height', height);
    hoverLayer.setAttribute('class', 'chartHoverLayer');
    svg.appendChild(hoverLayer);

    var tooltip = $(C.tooltip);
    var wrapEl = $(C.wrap);

    function showTooltipAt(i) {
      var d = sorted[i];
      crosshair.setAttribute('x1', xFor(i)); crosshair.setAttribute('x2', xFor(i));
      crosshair.classList.remove('hidden');

      tooltip.innerHTML = '';
      var dateEl = document.createElement('div');
      dateEl.className = 'chartTooltipDate';
      dateEl.textContent = dayChartLabel(d);
      tooltip.appendChild(dateEl);

      ordered.slice().reverse().forEach(function (s) {
        // Bulle : seulement les séries > 0 (activités supprimées incluses) + le Total.
        if (!s.isTotal && !(s.values[i] >= 60)) return;
        var row = document.createElement('div');
        row.className = 'chartTooltipRow';
        var dot = document.createElement('span');
        dot.className = 'chartTooltipDot';
        dot.style.background = s.color;
        var label = document.createElement('span');
        label.className = 'chartTooltipLabel';
        label.textContent = s.name;
        var value = document.createElement('span');
        value.className = 'chartTooltipValue';
        value.textContent = formatHM(s.values[i]);
        row.appendChild(dot); row.appendChild(label); row.appendChild(value);
        tooltip.appendChild(row);
      });

      // Positionnée par rapport à .chartWrap (pas .chartScroll, qui défile
      // horizontalement), pour ne jamais être coupée par le scroll.
      var svgRect = svg.getBoundingClientRect();
      var wrapRect = wrapEl.getBoundingClientRect();
      var px = svgRect.left - wrapRect.left + (xFor(i) / width) * svgRect.width;
      var py = svgRect.top - wrapRect.top + (yFor(d.totalSeconds) / height) * svgRect.height;
      tooltip.style.left = px + 'px';
      tooltip.style.top = (py - 10) + 'px';
      tooltip.classList.remove('hidden');
    }

    function hideTooltip() {
      crosshair.classList.add('hidden');
      tooltip.classList.add('hidden');
    }

    function indexFromEvent(evt) {
      var rect = svg.getBoundingClientRect();
      var relX = ((evt.clientX - rect.left) / rect.width) * width;
      var i = Math.round((relX - padSide) / stepW - 0.5);
      if (i < 0) i = 0;
      if (i > total - 1) i = total - 1;
      return i;
    }

    hoverLayer.addEventListener('pointermove', function (evt) { showTooltipAt(indexFromEvent(evt)); });
    hoverLayer.addEventListener('pointerenter', function (evt) { showTooltipAt(indexFromEvent(evt)); });
    hoverLayer.addEventListener('pointerleave', function () { hideTooltip(); });

    box.appendChild(svg);
    renderChartLegend(series, C.legend);

    // 3 septembre 2026, demande d'Emilien : « par défaut, la section
    // graphique doit afficher les six dernières données du calendrier [...]
    // même si j'ai touché le graphique avant [...] peu importe qu'on soit en
    // mode jour, semaine ou mois. » Le Graphique n'a plus aucun zoom (voir
    // CHART_DAY_SPACING plus haut) : chaque point garde son espacement fixe
    // de 56px, ce qui correspond à peu près à six points visibles sur la
    // largeur d'un écran de téléphone. On se contente donc de replacer le
    // défilement horizontal de .chartScroll sur son bord droit (les données
    // les plus récentes) à CHAQUE rendu de cette fonction — premier
    // chargement, changement de granularité (Jour/Semaine/Mois) ou retour
    // sur l'onglet Statistiques après l'avoir quitté (switchTab('stats')
    // appelle systématiquement loadStats() → loadChartStats() →
    // renderChart(), voir plus haut) — plutôt que de laisser le navigateur
    // conserver la position laissée par un défilement précédent de
    // l'utilisateur. Aucun mécanisme de zoom/geste réintroduit : un simple
    // repositionnement de scrollLeft, sans toucher à l'espacement des points.
    var chartScrollWrap = box.parentElement;
    if (chartScrollWrap && chartScrollWrap.classList.contains('chartScroll')) {
      chartScrollWrap.scrollLeft = chartScrollWrap.scrollWidth;
    }
  }

  // ----- Ni le Graphique ni la Feuille de temps n'ont de mode plein écran :
  // la Feuille de temps a perdu le sien le 1er septembre 2026 (demande
  // d'Emilien : « supprimer l'option de passage en plein écran »), le
  // Graphique le sien plus tard le même jour (demande d'Emilien :
  // « supprimer le mode plein écran de graphique »). Pour le Graphique : le
  // bouton #chartFullscreenBtn, la variable chartFullscreenActive, la
  // fonction exitChartFullscreen() et les règles #statsChartBlock.fullscreen
  // de styles.css ont tous été retirés — y compris l'étirement de hauteur du
  // SVG qui n'avait de sens qu'en plein écran (renderChart() pose maintenant
  // toujours une hauteur inline fixe). L'exclusion mutuelle qui existait
  // entre les deux plein écrans — chacun appelait la sortie de l'autre pour
  // ne jamais laisser body.scrollLock verrouillé par l'un pendant que
  // l'autre se ferme (29 août 2026) — n'a donc plus d'objet et a été retirée
  // des deux côtés (voir switchTab() et openProfile() plus haut). Pour la
  // Feuille de temps : le bouton #tsFullscreenBtn, la variable
  // statsFullscreenActive, la fonction exitStatsFullscreen() et les règles
  // #statsTimesheetBlock.fullscreen de styles.css ont eux aussi été retirés.
  // Conséquence traitée dans les deux demandes : les menus "⋮" (Semaine/Mois
  // pour la Feuille de temps, Jour/Semaine/Mois pour le Graphique), qui
  // n'étaient révélés qu'en plein écran par la classe .fullscreenOnly, sont
  // désormais toujours visibles — sans quoi la vue "Mois" de la Feuille de
  // temps et le choix de granularité du Graphique seraient devenus
  // inaccessibles. .fullscreenOnly n'a donc plus aucun usage et a été
  // retirée de styles.css. Les deux vues restent entièrement consultables
  // hors plein écran : comme la grille "Semaine" de la Feuille de temps, le
  // Graphique défile déjà horizontalement dans .chartScroll pour les
  // longues périodes. -----

  // ===================== FEUILLE DE TEMPS (heatmap hebdomadaire) =====
  // Grille jour × quart d'heure, dans l'esprit de l'onglet "Feuille de temps"
  // du Google Sheet d'origine. Une SEMAINE à la fois, qui ne défile QUE
  // horizontalement (les 24 heures ne tiennent pas dans la largeur d'un
  // téléphone) — la colonne des jours reste figée à gauche pendant ce
  // défilement.
  //
  // ⚠️ 1er septembre 2026 (~03h00 heure de Toronto) — RETOUR EN ARRIÈRE
  // demandé par Emilien : « je souhaite annuler les dernières modifications.
  // Revenir à la version précédente de la feuille de temps qui défile que de
  // gauche à droite. Cependant, je souhaite que lorsque je clique sur une
  // flèche, cela me montre toujours des semaines de lundi à dimanche. Seule
  // modification que l'on garde. »
  //
  // Ont donc été RETIRÉS (livrés plus tôt dans la journée, tous annulés) :
  // le défilement vertical et son chargement progressif vers le passé
  // (`tsDays`, `tsLoadOlder`, tranches de 30 jours), le cadre de hauteur fixe
  // à 7 lignes, le verrouillage d'axe et l'avance par à-coups d'une journée,
  // la sélection préalable de la section (classe `tsActive` + liséré violet),
  // la ligne d'heures figée en haut, et le calcul du camembert sur les seuls
  // jours visibles. Côté serveur, `timesheetRangeForUser` et les paramètres
  // `endDate`/`days`/`breakdownFrom`/`breakdownTo` de `GET /stats/timesheet`
  // ont disparu avec eux.
  //
  // A été GARDÉ, et c'est le seul écart avec l'état d'avant : la semaine
  // affichée est une VRAIE semaine calendaire, du lundi au dimanche. C'est
  // `timesheetForUser` (server/lib/stats.js) qui le porte — elle utilisait
  // depuis le matin une fenêtre glissante de 7 jours se terminant sur
  // aujourd'hui. Conséquence assumée, signalée à Emilien : en début de
  // semaine, la semaine en cours contient forcément des jours à venir, donc
  // vides. C'était précisément ce que la fenêtre glissante évitait — mais
  // Emilien préfère des semaines lundi→dimanche lisibles d'un coup d'œil.
  //
  // Le camembert de la Répartition redevient alimenté par la réponse de cette
  // même requête (`renderPieFromTimesheet(data)`), exactement comme cette
  // discussion l'avait conçu : les jours affichés et les jours visibles sont
  // de nouveau la même chose, il n'y a plus rien à recalculer au défilement.
  //
  // Ces deux flèches naviguent en semaines ou en mois selon la période
  // choisie dans le menu "⋮" (currentTimesheetPeriod) : mêmes boutons, mêmes
  // ids, comportement adapté à la vue affichée.
  $('tsPrevWeek').addEventListener('click', function () {
    if (currentTimesheetPeriod === 'period') currentTimesheetPeriodOffset += 1;
    else if (currentTimesheetPeriod === 'year') currentTimesheetYearOffset += 1;
    else currentTimesheetOffset += 1;
    loadTimesheet();
  });
  $('tsNextWeek').addEventListener('click', function () {
    if (currentTimesheetPeriod === 'period') {
      if (currentTimesheetPeriodOffset === 0) return;
      currentTimesheetPeriodOffset -= 1;
    } else if (currentTimesheetPeriod === 'year') {
      if (currentTimesheetYearOffset === 0) return;
      currentTimesheetYearOffset -= 1;
    } else {
      if (currentTimesheetOffset === 0) return;
      currentTimesheetOffset -= 1;
    }
    loadTimesheet();
  });

  // Dispatch selon la période choisie : "Semaine" (heatmap 15 min) ou "Mois"
  // (calendrier 2h, voir renderTimesheetMonth).
  // ⚠️ 1er septembre 2026 (discussion Répartition, débordement autorisé par
  // Emilien sur cette fonction qui appartient à la Feuille de temps) : la
  // même réponse alimente aussi le camembert, via renderPieFromTimesheet.
  // Deux lignes, aucune logique de la Feuille de temps modifiée.
  function loadTimesheet() {
    if (!profile) return;
    if (currentTimesheetPeriod === 'year') {
      api('GET', '/api/stats/timesheet?userId=' + profile.id + '&period=year&yearOffset=' + currentTimesheetYearOffset + statsVisParam()).then(function (data) {
        renderTimesheetYear(data);
        renderPieFromTimesheet(data);
      });
    } else if (currentTimesheetPeriod === 'period') {
      api('GET', '/api/stats/timesheet?userId=' + profile.id + '&period=period&periodOffset=' + currentTimesheetPeriodOffset + statsVisParam()).then(function (data) {
        renderTimesheetMonth(data);
        renderPieFromTimesheet(data);
      });
    } else {
      api('GET', '/api/stats/timesheet?userId=' + profile.id + '&period=week&weekOffset=' + currentTimesheetOffset + statsVisParam()).then(function (data) {
        renderTimesheetWeek(data);
        renderPieFromTimesheet(data);
      });
    }
  }

  // ⚠️ 4 septembre 2026 (chantier « Chrono — sous-projets », débordement
  // signalé) : second paramètre `ids` OPTIONNEL. Absent, tout se passe
  // exactement comme avant sur les ids du volet Statistiques. Présent, la
  // MÊME fonction dessine la grille de la fenêtre de détail par sous-projet,
  // avec ses propres ids et sa propre règle de couleur.
  //
  // Demande d'Emilien : « je souhaite afficher la feuille de temps avec le
  // même visuel et les mêmes fonctionnalités ». Une seconde implémentation
  // aurait divergé au premier ajustement — le projet en a déjà l'exemple avec
  // la copie parallèle de l'onglet Activité.
  function tsIds(ids) {
    return {
      grid: (ids && ids.grid) || 'tsGrid',
      calendar: (ids && ids.calendar) || 'tsCalendar',
      frozen: (ids && ids.frozen) || 'tsFrozenCol',
      weekLabel: (ids && ids.weekLabel) || 'tsWeekLabel',
      prevBtn: (ids && ids.prevBtn) || 'tsPrevWeek',
      nextBtn: (ids && ids.nextBtn) || 'tsNextWeek',
      emptyHint: (ids && ids.emptyHint) || 'tsEmptyHint',
      // Couleur d'une case : celle de l'activité par défaut, une nuance de
      // sous-projet dans la fenêtre de détail.
      colorOf: (ids && ids.colorOf) || function (slot) { return slot.color; },
      // Attributs d'appui : seulement sur la grille du volet Statistiques.
      // Dans la fenêtre on est déjà au niveau le plus fin, il n'y a rien à
      // ouvrir en dessous.
      tappable: !ids || ids.tappable !== false,
      // Filtre par case, consulté seulement quand `tappable` est vrai : une
      // activité sans temps rattaché sur la fenêtre affichée n'a ni curseur ni
      // écouteur (4 septembre 2026). Le rattrapage applyGridGate repasse
      // ensuite, la liste arrivant du serveur après cette peinture.
      canTap: (ids && ids.canTap) || function (slot) {
        return !!lastStatsGridRange
          && csCanOpen(slot.activityId, lastStatsGridRange.from, lastStatsGridRange.to);
      },
    };
  }

  function renderTimesheetWeek(data, idsIn) {
    var I = tsIds(idsIn);
    $(I.grid).classList.remove('hidden');
    $(I.calendar).classList.add('hidden');
    // Marque le cadre défilant comme étant en vue "Semaine" : styles.css s'en
    // sert pour retirer la colonne des libellés de la grille (voir
    // .tsWeekScroll là-bas). Le même conteneur sert aux deux vues, d'où le
    // retrait symétrique dans renderTimesheetMonth.
    $(I.grid).parentNode.classList.add('tsWeekScroll');
    if ($(I.calendar).closest('.timesheetBlock')) $(I.calendar).closest('.timesheetBlock').classList.remove('tsYearView');
    $(I.frozen).classList.remove('hidden');
    $(I.frozen).classList.remove('tsFrozenCal');

    // 29 oct. 2026 (Émilien) : la semaine s'écrit « Du 26/10 au 01/11 » (sans le mot « Semaine ») et la semaine en cours « En cours » (sans dates) ; les dates ne se coupent jamais (espaces insécables).
    // 23 nov. 2026 (Émilien) : la semaine s'écrit par son numéro (S1 à S52, même grille que les périodes) ; la semaine en cours reste « En cours ».
    $(I.weekLabel).textContent = data.isCurrentWeek ? t('En cours') : (data.weekNumber ? 'S' + data.weekNumber : t(data.label));
    $(I.nextBtn).disabled = data.isCurrentWeek;
    $(I.prevBtn).disabled = !data.hasMoreBefore;

    var hasAnyEntry = data.days.some(function (day) { return day.slots.some(function (s) { return !!s; }); });
    $(I.emptyHint).classList.toggle('hidden', hasAnyEntry);

    // ⚠️ 2 septembre 2026 — DEUX blocs construits séparément.
    // Le coin et les libellés de jour vont dans #tsFrozenCol, qui n'est PAS
    // dans la zone défilante (voir index.html et .tsFrozenCol dans
    // styles.css) : c'est ce qui les empêche de partir vers la gauche quand
    // Emilien tire la feuille vers la droite, là où `position: sticky`
    // échouait sur son iPhone. La grille ne contient plus que la ligne des
    // heures et les créneaux.
    // Les deux blocs listent les MÊMES jours dans le MÊME ordre — c'est la
    // seule chose qui garantit que « Mer 02/09 » soit en face de la bonne
    // rangée de créneaux. Une seule boucle les remplit tous les deux, pour
    // qu'il soit impossible de faire diverger l'un sans l'autre.
    var frozen = '<div class="tsCorner"></div>';
    var html = '';
    for (var h = 0; h < 24; h++) {
      html += '<div class="tsHourLabel" style="grid-column: span 4;">' + h + 'h</div>';
    }

    data.days.forEach(function (day) {
      var dateObj = new Date(day.isoDate + 'T00:00:00');
      frozen += '<div class="tsDayLabel">' + t(day.dayOfWeek).slice(0, 3) + ' ' + pad(dateObj.getDate()) + '/' + pad(dateObj.getMonth() + 1) + '</div>';
      day.slots.forEach(function (slot, i) {
        var slotLabel = pad(Math.floor(i / 4)) + ':' + pad((i % 4) * 15);
        if (slot) {
          // data-activity-id/-name : cible de l'appui qui ouvre le détail par
          // catégorie (4 septembre 2026, converti le 17 septembre 2026). Des
          // attributs plutôt qu'un écouteur par case — la grille en compte
          // 672 en vue Semaine et est réécrite en innerHTML à chaque rendu.
          var slotName = slot.name || t('Sans pôle');
          // ⚠️ Les attributs data-* restent posés sur TOUTES les cases dès que
          // la grille est cliquable : ils sont la prise d'applyGridGate, qui
          // repasse poser la classe quand la liste des activités ouvrables
          // arrive. Seule la classe — donc l'affordance — dépend du filtre.
          html += '<div class="tsSlot tsSlot-filled' + (I.tappable && I.canTap(slot) ? ' tsSlot-tappable' : '')
            + '"' + (I.tappable ? ' data-activity-id="' + slot.activityId + '" data-activity-name="' + escapeHtml(slotName) + '"' : '')
            + ' style="background:' + I.colorOf(slot)
            + '" title="' + escapeHtml(slotName) + ' · ' + slotLabel + '"></div>';
        } else {
          html += '<div class="tsSlot" title="' + slotLabel + '"></div>';
        }
      });
    });

    $(I.frozen).innerHTML = frozen;
    $(I.grid).innerHTML = html;

    // Ouvre la grille sur les heures où il y a du temps (1 h avant la première
    // case remplie) au lieu de minuit : à 390 px on ne voit que ~5 h sur 24.
    // Seulement si la grille n'a pas déjà été défilée par l'utilisateur (la position
    // posée ici est mémorisée : changer de semaine la recale sur les nouvelles heures).
    var scroller = $(I.grid).parentNode;
    if (scroller && (scroller.scrollLeft === 0 || scroller.scrollLeft === scroller._autoLeft)) {
      var firstSlot = 96;
      data.days.forEach(function (day) { day.slots.forEach(function (slot, i) { if (slot && i < firstSlot) firstSlot = i; }); });
      var hourEl = firstSlot < 96 ? $(I.grid).children[Math.max(0, Math.floor(firstSlot / 4) - 1)] : null;
      if (hourEl && $(I.grid).getBoundingClientRect().width > 0) {
        scroller.scrollLeft = Math.max(0, hourEl.getBoundingClientRect().left - $(I.grid).getBoundingClientRect().left);
        scroller._autoLeft = scroller.scrollLeft; // position posée par programme : un changement de semaine la recale, un défilement de l'utilisateur non
      }
    }
  }

  // ----- Feuille de temps, vue "Mois" (calendrier) — ajoutée le 30 août
  // 2026 à la demande d'Emilien : semaines en lignes (libellé "dd/mm -
  // dd/mm" figé à gauche, comme les jours de la vue Semaine), jours de la
  // semaine en colonnes (Lun à Dim), chaque case-jour décomposée en 12
  // sections de 2h (voir MONTH_SLOT_MINUTES côté serveur). Les jours "hors
  // mois" qui complètent la première/dernière semaine (data.inMonth: false)
  // sont affichés atténués plutôt que masqués, comme un calendrier
  // classique. Les noms de jours passent par t() puis .slice(0, 3), même
  // mécanisme que .tsDayLabel dans renderTimesheetWeek ci-dessus (traduction
  // cohérente avec le reste de l'app). -----
  var TS_CAL_WEEKDAY_NAMES = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  // Mois abrégé pour tenir sur une ligne (Émilien, 29 oct. 2026) : « Septembre 2026 » -> « Sept. 2026 » ; en anglais, les trois premières lettres.
  var MONTH_SHORT_FR = { 'Janvier': 'Janv.', 'Février': 'Févr.', 'Mars': 'Mars', 'Avril': 'Avr.', 'Mai': 'Mai', 'Juin': 'Juin', 'Juillet': 'Juil.', 'Août': 'Août', 'Septembre': 'Sept.', 'Octobre': 'Oct.', 'Novembre': 'Nov.', 'Décembre': 'Déc.' };
  function monthShortLabel(txt) {
    var m = /^(\S+) (\d{4})$/.exec(txt || '');
    if (!m) return txt;
    return (MONTH_SHORT_FR[m[1]] || m[1].slice(0, 3)) + ' ' + m[2];
  }
  function renderTimesheetMonth(data, idsIn) {
    var I = tsIds(idsIn);
    $(I.calendar).classList.remove('hidden');
    $(I.grid).classList.add('hidden');
    // ⚠️ 2 septembre 2026 — la vue "Mois" avait exactement le même défaut que
    // la vue "Semaine" (« le bug des journées qui se décalent vers la droite
    // est présent pour le mode mois ») et pour exactement la même raison : sa
    // colonne de libellés de semaine (.tsCalWeekLabel) était figée par
    // `position: sticky` À L'INTÉRIEUR de .tsCalendarGrid, ce qu'un navigateur
    // n'est pas tenu d'honorer sur un élément de grille. Elle est donc traitée
    // comme celle de la vue Semaine : sortie dans #tsFrozenCol, qui prend ici
    // les métriques du calendrier (classe tsFrozenCal, voir styles.css).
    $(I.grid).parentNode.classList.remove('tsWeekScroll');
    if ($(I.calendar).closest('.timesheetBlock')) $(I.calendar).closest('.timesheetBlock').classList.remove('tsYearView');
    $(I.frozen).classList.remove('hidden');
    $(I.frozen).classList.add('tsFrozenCal');

    $(I.weekLabel).textContent = data.weekNumbers ? data.label : monthShortLabel(t(data.label)); // seule la semaine en cours s'écrit « En cours » ; le mois et l'année gardent leur nom, sans « en cours » (Émilien, 29 oct. 2026)
    $(I.nextBtn).disabled = data.isCurrentMonth || data.isCurrentPeriod;
    $(I.prevBtn).disabled = !data.hasMoreBefore;

    var hasAnyEntry = data.weeks.some(function (week) {
      return week.some(function (day) { return day.slots.some(function (s) { return !!s; }); });
    });
    $(I.emptyHint).classList.toggle('hidden', hasAnyEntry);

    // Même découpage qu'en vue Semaine : le coin et les libellés de semaine
    // vont dans le bloc figé, le calendrier ne garde que les 7 colonnes de
    // jours. Une seule boucle remplit les deux, pour qu'une semaine ne puisse
    // pas se retrouver en face de la mauvaise ligne.
    var frozen = '<div class="tsCalCorner"></div>';
    var html = '';
    TS_CAL_WEEKDAY_NAMES.forEach(function (name) {
      html += '<div class="tsCalHeaderCell">' + t(name).slice(0, 3) + '</div>';
    });

    data.weeks.forEach(function (week, wi) {
      var firstDate = new Date(week[0].isoDate + 'T00:00:00');
      var lastDate = new Date(week[6].isoDate + 'T00:00:00');
      frozen += '<div class="tsCalWeekLabel">' + (data.weekNumbers ? 'S' + escapeHtml(String(data.weekNumbers[wi])) : pad(firstDate.getDate()) + '/' + pad(firstDate.getMonth() + 1)
        + ' - ' + pad(lastDate.getDate()) + '/' + pad(lastDate.getMonth() + 1)) + '</div>';

      week.forEach(function (day) {
        var dateObj = new Date(day.isoDate + 'T00:00:00');
        html += '<div class="tsCalDay' + (day.inMonth ? '' : ' tsCalDay-outside') + '">';
        html += '<div class="tsCalDayNum">' + dateObj.getDate() + '</div>';
        html += '<div class="tsCalDaySlots">';
        day.slots.forEach(function (slot, i) {
          var slotLabel = pad(i * 2) + 'h-' + pad(i * 2 + 2) + 'h';
          if (slot) {
            var calName = slot.name || t('Sans pôle');
            html += '<div class="tsCalSlot' + (I.tappable && I.canTap(slot) ? ' tsSlot-tappable' : '')
              + '"' + (I.tappable ? ' data-activity-id="' + slot.activityId + '" data-activity-name="' + escapeHtml(calName) + '"' : '')
              + ' style="background:' + I.colorOf(slot)
              + '" title="' + escapeHtml(calName) + ' · ' + slotLabel + '"></div>';
          } else {
            html += '<div class="tsCalSlot" title="' + slotLabel + '"></div>';
          }
        });
        html += '</div></div>';
      });
    });

    $(I.frozen).innerHTML = frozen;
    $(I.calendar).innerHTML = '<div class="tsCalendarGrid">' + html + '</div>';
  }

  // ----- Feuille de temps, vue "Année" : colonnes = 12 mois, lignes = pôles
  // (activités ; les secteurs remontent au pôle). Même structure que la vue
  // Mois (colonne figée + calendrier), mêmes classes. Chaque case porte la
  // durée du mois et une barre proportionnelle au mois le plus chargé. -----
  // Nom du mois dans la langue courante (le dictionnaire ne traduit pas les noms de mois : « Février » restait en français en mode anglais).
  function monthNameLocal(m) {
    var n = new Date(2000, m, 1).toLocaleDateString(dateLocale(), { month: 'long' });
    return n.charAt(0).toUpperCase() + n.slice(1);
  }
  function renderTimesheetYear(data, idsIn) {
    var I = tsIds(idsIn);
    $(I.calendar).classList.remove('hidden');
    $(I.grid).classList.add('hidden');
    $(I.grid).parentNode.classList.remove('tsWeekScroll');
    $(I.frozen).classList.remove('hidden');
    $(I.frozen).classList.add('tsFrozenCal');
    if ($(I.calendar).closest('.timesheetBlock')) $(I.calendar).closest('.timesheetBlock').classList.add('tsYearView'); // lignes plus hautes (points par jour)

    $(I.weekLabel).textContent = data.label;
    $(I.nextBtn).disabled = data.isCurrentYear;
    $(I.prevBtn).disabled = !data.hasMoreBefore;
    $(I.emptyHint).classList.toggle('hidden', data.rows.length > 0);

    // Un point gris par jour du mois, coloré (couleur de l'activité) quand la journée compte un enregistrement chrono ; heure totale du mois au-dessus.
    var year = parseInt(String(data.start).slice(0, 4), 10);
    var frozen = '<div class="tsCalCorner"></div>';
    var html = '';
    for (var pi = 1; pi <= 13; pi++) html += '<div class="tsCalHeaderCell">P' + escapeHtml(String(pi)) + '</div>';
    data.rows.forEach(function (r) {
      var rowName = r.name || t('Sans pôle');
      frozen += '<div class="tsCalWeekLabel" style="overflow:hidden;text-overflow:ellipsis;display:block;line-height:var(--cal-row)" title="' + escapeHtml(rowName) + '">' + escapeHtml(rowName) + '</div>';
      (r.periods || []).forEach(function (sec, p) {
        var litP = {};
        ((r.periodDays && r.periodDays[p]) || []).forEach(function (d) { litP[d] = true; });
        html += '<div class="tsCalDay tsYearCell" title="' + escapeHtml(rowName) + ' · P' + (p + 1) + '">';
        html += '<div class="tsCalDayNum">' + (sec >= 60 ? formatHM(sec) : '') + '</div>';
        html += '<div class="tsYearDots">';
        for (var dp = 1; dp <= 28; dp++) html += '<i class="tsYearDot"' + (litP[dp] ? ' style="background:' + r.color + '"' : '') + '></i>';
        html += '</div></div>';
      });
    });
    $(I.frozen).innerHTML = frozen;
    $(I.calendar).innerHTML = '<div class="tsCalendarGrid" style="grid-template-columns:repeat(13,minmax(56px,1fr))">' + html + '</div>';

    // Ouvre la vue sur le mois en cours (dernière colonne visible), pas sur janvier ; une année passée s'ouvre sur janvier.
    var yScroller = $(I.calendar).parentNode;
    if (yScroller && yScroller.clientWidth > 0) {
      var cw = yScroller.scrollWidth / 13;
      yScroller.scrollLeft = data.isCurrentYear && data.currentPeriod ? Math.max(0, Math.round(data.currentPeriod * cw - yScroller.clientWidth)) : 0;
    }
  }

  // ===================== COMMUNAUTÉ =====================
  // Le sélecteur "Communauté / Membres" qui vivait ici (et son gestionnaire
  // de clic) a été retiré le 30 août 2026 : la section "Membres" a déménagé
  // en bloc dans l'onglet Activité — voir loadActivityTab plus haut.
  // Communauté ne garde plus, depuis le 30 août 2026 (nouvelle demande de
  // simplification d'Emilien), que la recherche et le Suivi (liste + flux) —
  // sans titres de section ni textes d'intro fixes (voir index.html). "En ce
  // moment" (loadLiveFeed) a été retiré de cet onglet : le flux "Partagée"
  // avait déjà été retiré plus tôt dans la journée (doublon avec le détail
  // par activité de l'onglet Activité). Les demandes de suivi reçues
  // (loadFollowRequests) restent chargées depuis Profil, pas ici.
  function loadCommunity() {
    if (!profile) return;
    // 2 septembre 2026 : l'onglet ne s'ouvre plus sur une zone de recherche
    // vide. La saisie et les filtres sont remis à zéro (comme avant pour la
    // saisie), puis la liste d'exploration est chargée — voir
    // loadCommunityDiscovery plus haut.
    setCommunityPage(0, true); // l'onglet s'ouvre toujours sur la page 1 (membres)
    $('communitySearchInput').value = '';
    communitySeekingFilter.length = 0;
    buildCommunitySeekingFilters();
    // 6 septembre 2026 : la rangée de filtres démarre repliée à l'ouverture
    // de l'onglet — elle ne se déploie qu'au clic dans la zone de texte (voir
    // collapseCommunitySearchBarRow, plus bas dans ce fichier). AVANT
    // syncCommunitySearchBarHeightVar (appelée par collapse…) pour que sa
    // mesure de hauteur tienne compte de l'état replié dès le départ, et
    // après buildCommunitySeekingFilters ci-dessus pour que cette hauteur
    // inclue les filtres déjà rendus (ils peuvent passer sur 2 lignes selon
    // la largeur de l'écran).
    collapseCommunitySearchBarRow();
    $('communitySearchResults').innerHTML = '';
    loadCommunityDiscovery();
    loadFollowingFeed();
  }

  // ⚠️ 6 septembre 2026, demande d'Emilien : « les options partenaires,
  // clients, financement [...] se déploient et soient visibles uniquement
  // lorsque l'utilisateur clique sur la zone de texte et qu'ils se replient
  // (invisible) lorsque l'utilisateur clique en dehors de la zone noire de
  // l'entête ». .searchBarExpanded sur #communitySearchBar pilote
  // #communitySeekingFilters — voir styles.css. Le clic sur une étiquette de
  // filtre (mousedown preventDefault, renderSeekingPicker) ne fait JAMAIS
  // perdre le focus au champ, donc jamais collapse par mégarde — même
  // mécanisme que .followsWrap/.notifWrap/.settingsWrap plus loin dans ce
  // fichier, garde `e.isTrusted` comprise (utile ailleurs sur ce projet pour
  // ignorer un clic synthétique qui bouillonnerait jusqu'à `document`).
  function expandCommunitySearchBarRow() {
    $('communitySearchBar').classList.add('searchBarExpanded');
    syncCommunitySearchBarHeightVar();
  }
  function collapseCommunitySearchBarRow() {
    $('communitySearchBar').classList.remove('searchBarExpanded');
    syncCommunitySearchBarHeightVar();
  }
  $('communitySearchInput').addEventListener('focus', expandCommunitySearchBarRow);
  document.addEventListener('click', function (e) {
    if (!e.isTrusted) return;
    if (!$('communitySearchBar').classList.contains('searchBarExpanded')) return;
    if (e.target.closest('#communitySearchBar')) return;
    collapseCommunitySearchBarRow();
  });

  // La recherche reste live au fil de la frappe (écouteur 'input' plus bas, loadCommunityDiscovery).
  // Le bouton « Rechercher » est retiré (chantier Communauté) : la recherche part avec Entrée.
  $('communitySearchInput').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    clearTimeout(communitySearchDebounce);
    loadCommunityDiscovery();
  });

  // ----- Activité sélectionnée dans l'onglet Activité -----
  // Depuis le 30 août 2026 (fin de journée), il n'y a plus qu'UNE liste
  // d'activités dans l'app (voir renderActivitiesSettings) : partagée ou non,
  // chaque activité y est une ligne. Sélectionner une activité PARTAGÉE
  // déplie, juste sous sa ligne, tout ce qui concerne ses autres membres —
  // discussion, statistiques, feuille de temps, enregistrements et notes.
  var currentCommunityActivityId = '';
  // Vrai quand l'activité sélectionnée est partagée (>= 2 membres). Posée au
  // clic sur la ligne, lue par loadActivityDetail pour décider s'il faut
  // afficher la partie "membres" du détail — voir #communityActivityMembersPart
  // dans index.html (ajoutée le 3 septembre 2026 avec les sous-projets).
  var currentActivityIsShared = false;

  // ⭐ 10 septembre 2026, demande d'Emilien : « Gaspard et moi avons la même
  // couleur dans les stats des activités que l'on partage [...] cinq nuances
  // de la même couleur comme pour les sous-projets ».
  //
  // Les parts du camembert et les courbes du graphique prenaient la couleur
  // personnelle du membre (`activity_members.color`). Rien n'empêche deux
  // membres d'avoir choisi la même : ils devenaient alors indistinguables,
  // exactement le cas de la capture. On garde donc ici la couleur de
  // l'ACTIVITÉ, et chaque membre reçoit une de ses cinq nuances — même
  // fonction (TMT.poleColor) et même palette que les sous-projets, pour que
  // les deux sections de cette page se lisent de la même façon.
  var currentActivityColor = '';

  // Rang de nuance par membre, mémorisé PAR ACTIVITÉ.
  //
  // ⚠️ Le rang doit être STABLE : si on numérotait les membres dans l'ordre du
  // camembert (trié par temps décroissant), la couleur de Gaspard changerait
  // dès qu'il passe devant Emilien. On indexe donc sur les identifiants triés,
  // et l'ensemble ne fait que GRANDIR au fil des réponses reçues — un membre
  // absent d'une période donnée ne décale personne.
  var activityMemberIds = {};   // activityId -> tableau d'identifiants triés
  var sharedStatsActivityId = ''; // activité affichée dans la 3e page du Chrono (statistiques des activités partagées)

  function rememberActivityMembers(activityId, lists) {
    var key = String(activityId);
    var known = activityMemberIds[key] || [];
    var seen = {};
    known.forEach(function (id) { seen[id] = true; });
    (lists || []).forEach(function (list) {
      (list || []).forEach(function (m) {
        if (m && m.userId && !seen[m.userId]) { seen[m.userId] = true; known.push(String(m.userId)); }
      });
    });
    known.sort();
    activityMemberIds[key] = known;
  }

  // Couleur d'un membre dans les statistiques de l'activité ouverte. Repli sur
  // sa couleur personnelle si la couleur de l'activité n'est pas connue
  // (aucune régression possible : c'est le comportement d'avant).
  function activityMemberColor(userId, fallbackColor, activityId) {
    if (!currentActivityColor || !userId) return fallbackColor;
    var known = activityMemberIds[String(activityId || sharedStatsActivityId)] || [];
    var index = known.indexOf(String(userId));
    if (index < 0) return fallbackColor;
    // Un seul membre : rien à distinguer, on garde sa couleur telle quelle.
    if (known.length < 2) return fallbackColor;

    // ⚠️ Les rangs sont ÉTALÉS sur toute l'échelle, au lieu d'être pris dans
    // l'ordre 0, 1, 2… Un sous-projet garde un rang fixe parce qu'il ne doit
    // jamais changer de couleur quand on en ajoute un autre ; ici c'est
    // l'inverse qui compte — Emilien veut d'abord DISTINGUER deux personnes.
    // À deux membres, prendre les rangs 0 et 1 donnait deux nuances claires
    // presque jumelles ; étalés, ils prennent les deux extrêmes de l'échelle.
    // Conséquence assumée : arriver à trois membres redistribue les nuances.
    var last = POLE_TINT_COUNT - 1;
    var rank = known.length > POLE_TINT_COUNT
      ? index % POLE_TINT_COUNT
      : Math.round((index * last) / (known.length - 1));
    return TMT.poleColor(currentActivityColor, rank);
  }

  // Le bloc de détail est un élément unique, déplacé d'une ligne à l'autre au
  // fil des sélections. Il doit être détaché AVANT que la liste ne soit vidée
  // (box.innerHTML = ''), sans quoi il serait détruit avec elle.
  // On garde une référence directe au nœud : tant qu'il est détaché, il n'est
  // plus dans le document, donc getElementById (le $ de ce fichier) ne le
  // retrouve PAS — ni lui, ni aucun de ses enfants.
  var activityDetailNode = null;

  function activityDetailEl() {
    if (!activityDetailNode) activityDetailNode = $('communityActivityDetail');
    return activityDetailNode;
  }


  // ⚠️ 3 septembre 2026 (Activité — général) : l'hôte par défaut n'est plus
  // #activityDetailAnchor (bas de l'onglet Activité) mais #activityPageBody,
  // la zone défilante de la nouvelle page d'activité. #activityDetailAnchor
  // reste déclaré dans index.html comme filet de repli, mais n'est plus
  // utilisé en fonctionnement normal.
  function attachActivityDetail(host) {
    var detail = activityDetailEl();
    if (!detail) return;
    (host || $('activityPageBody') || $('activityDetailAnchor')).appendChild(detail);
  }

  function loadActivityDetail(shouldScroll) {
    if (!profile) return;
    if (!currentCommunityActivityId) {
      activityDetailEl().classList.add('hidden');
      return;
    }

    // Nouvelle activité : on repart d'un fil vide côté affichage, sinon la
    // signature du fil précédent empêcherait le premier rendu (et le
    // défilement automatique vers le dernier message).
    // (Le fil de discussion a déménagé dans la Page 2 d'Objectifs — voir
    // TMT.discussion plus bas ; cette fenêtre n'en porte plus.)

    // Activité NON partagée : rien à comparer entre membres, aucun fil de
    // membres — on n'affiche que les sous-projets, et on n'appelle même pas
    // les routes /community/activity-* (elles refusent d'ailleurs une
    // activité solo par 400, voir checkSharedActivityAccess).
    // ⚠️ 3 septembre 2026 (Activité — général) : ces deux parties ne sont plus
    // affichées/masquées par le seul partage — elles sont devenues deux des
    // TROIS SECTIONS de la page d'activité. C'est setActivityPageSection() qui
    // tranche, en tenant compte à la fois de la section choisie ET du partage
    // (une activité non partagée n'a ni statistiques ni fil).
    setActivityPageSection(activityPageSection);
    if (!currentActivityIsShared) {
      activityDetailEl().classList.remove('hidden');
      if (shouldScroll) activityDetailEl().scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    // ⚠️ 3 septembre 2026 (Activité — général) : l'appel à
    // /api/community/activity-feed a été retiré ici avec le flux des
    // enregistrements des autres membres (« les notes », demande d'Emilien).
    // Il portait aussi la garde « l'activité a-t-elle disparu ? » — celle-ci
    // est reprise telle quelle dans le .catch de loadActivityStats, le seul
    // appel restant à faire la même vérification d'accès.
    // ⚠️ La ROUTE serveur et sharedFeedForUser ne sont PAS supprimées : elles
    // appartiennent à Communauté et servent encore ailleurs. Signalées comme
    // sans appelant depuis cette page, décision à Emilien.
    activityDetailEl().classList.remove('hidden');
    if (shouldScroll) activityDetailEl().scrollIntoView({ behavior: 'smooth', block: 'start' });

  }


  // ===================== PAGE D'UNE ACTIVITÉ =====================
  // 3 septembre 2026, discussion "Activité — général". Demande d'Emilien :
  // « lorsque je clique sur l'activité, cela m'amène automatiquement sur une
  // nouvelle page. Le nom de l'activité doit être inscrit en haut en gros.
  // Sous le nom, on me propose d'accéder à trois sections. »
  //
  // LES QUATRE RÈGLES D'OUVERTURE, toutes tranchées par Emilien le même jour.
  // Elles tiennent en deux questions : l'activité est-elle partagée, a-t-elle
  // au moins un sous-projet ?
  //
  //   partagée ? | sous-projets ? | ce qui se passe au clic
  //   -----------|----------------|--------------------------------------------
  //   non        | non            | AUCUNE page. Formulaire "nouveau sous-projet"
  //              |                | déplié sur place, dans la ligne. « Je souhaite
  //              |                | qu'il n'y ait pas d'ouverture de nouvelle page
  //              |                | pour les activités qui ne sont pas partagées et
  //              |                | qui n'ont pas de sous-projet. »
  //   non        | oui            | Page, section Sous-projets SEULE (ni statistiques
  //              |                | ni fil : il n'y a personne d'autre). Sélecteur
  //              |                | masqué — un seul bouton serait du bruit.
  //   oui        | non            | Page ouverte sur STATISTIQUES : la section par
  //              |                | défaut n'aurait rien à montrer.
  //   oui        | oui            | Page ouverte sur Sous-projets (section par défaut).
  //
  // ⚠️ La question « a-t-elle des sous-projets ? » n'est PAS posée au serveur
  // au moment du clic : elle se lit sur `a.progress`, ajouté à GET /api/activities.
  // C'est l'application directe de la règle R3 du contrat d'avancement
  // (noesis-timetracker-contrat-avancement.md) : une activité sans aucun
  // sous-projet est ABSENTE de la Map renvoyée par progressForActivities, donc
  // son `progress` vaut null. L'absence EST l'information. Aucune requête
  // supplémentaire, aucune latence au clic, et surtout aucun second calcul.
  var activityPageSection = 'sub';

  // Affiche l'une des trois sections du sélecteur. Elles ne sont ni
  // déplacées ni reconstruites : ce sont les parties déjà existantes de
  // #communityActivityDetail, simplement masquées ou montrées. C'est ce qui
  // permet de ne rien casser chez "Sous-projets" ni dans les statistiques par
  // activité — leur code ne sait même pas que ce sélecteur existe.
  // ⚠️ 16 septembre 2026 (discussion Objectifs — C, sur demande directe
  // d'Emilien : « fusionner dans la fenêtre des activités les sections
  // sous-projet et objectif ») : la section "sub" (Tâches) affiche
  // maintenant DEUX blocs à la fois — #activitySubProjectsBlock ET
  // #activityGoalsCategoriesBlock (catégories d'objectifs, ex-4e bouton
  // "Objectifs"/data-section="goals", retiré du sélecteur). Le volet
  // Objectifs de la barre du bas (switchTab('goals'), namespace différent,
  // sans lien avec activityPageSection) n'est pas concerné.
  function setActivityPageSection(name) {
    if (name === 'stats' && !currentActivityIsShared) name = 'sub'; // activité seule : pas de statistiques par membre
    activityPageSection = name;
    document.querySelectorAll('#activityPageSectionSwitch .periodBtn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.section === name);
    });
    var stats = $('communityActivityMembersPart');
    var soloStats = $('activitySoloStatsBlock');
    // 15 septembre 2026 (demande d'Emilien — « je souhaite que la fenêtre
    // activité soit les réglages du volet objectif ») : "gérer mes
    // catégories", disponible que l'activité soit solo ou partagée
    // (contrairement à stats/disc, jamais conditionnée par
    // currentActivityIsShared). **16 septembre 2026 (C) : fusionné dans la
    // section "sub" (Tâches) au lieu d'être son propre bouton — voir le
    // commentaire au-dessus de cette fonction.**
    var goalsCats = $('activityGoalsCategoriesBlock');
    // #subProjectDetail (le sous-projet ouvert) n'a pas besoin d'être traité
    // ici : il est soit DANS une ligne de #subProjectsList, soit sur son ancre
    // — dans les deux cas à l'intérieur de ce qu'on masque ou montre.
    // 17 septembre 2026 (discussion Objectifs — C, demande explicite
    // d'Emilien : « supprimer complètement les sous-projets [...] c'est les
    // catégories qui remplacent ») : #activitySubProjectsBlock et son ancre
    // restent désormais TOUJOURS masqués, quelle que soit la section — masque,
    // ne supprime pas : le code et les données restent intacts (filet de
    // sécurité, voir chantiers-en-cours.md) le temps que chrono/stats/
    // discussion/sondages/rappels soient basculés sur les catégories, mais
    // l'écran ne montre plus jamais cette liste (son seul élément encore
    // utile, le "+", a déménagé dans #activityGoalsCategoriesBlock).
    // Une activité non partagée n'a ni statistiques ni fil, quelle que soit la
    // section demandée : le partage a toujours le dernier mot.
    if (stats) stats.classList.toggle('hidden', name !== 'stats' || !currentActivityIsShared);
    if (name === 'stats' && currentActivityIsShared && TMT.caTasks) TMT.caTasks.onShow(); // page « Tâches par membre » (seule page de cette fenêtre)
    // ⚠️ Les deux blocs « Statistiques » sont mutuellement exclusifs et ne se
    // ressemblent que de nom : celui du partagé compare les MEMBRES, celui du
    // solo compare les SOUS-PROJETS. Aucun des deux n'est jamais affiché dans
    // le contexte de l'autre.
    if (soloStats) soloStats.classList.toggle('hidden', name !== 'stats' || currentActivityIsShared);
    // Fusionné avec "sub" (Tâches) le 16 septembre 2026 — voir le commentaire
    // au-dessus de cette fonction : plus de section "goals" séparée.
    if (goalsCats) goalsCats.classList.toggle('hidden', name !== 'sub');
    // Les données ne sont demandées qu'au moment où la section devient visible :
    // un camembert dessiné dans un bloc masqué n'a aucune dimension (même
    // piège que le défilement du fil et le cadrage du graphique, plus bas).
    if (name === 'stats' && !currentActivityIsShared) loadSoloCategoryStats();
    // 26 septembre 2026, demande directe d'Emilien : « par défaut, lorsqu'on
    // arrive sur la section catégorie, tous les pôles soient enroulés [...]
    // même si on les a déployé et qu'on part et qu'on revient » — l'état
    // déplié/replié (activityGoalsCategoriesOpen, déclaré plus bas dans ce
    // fichier) ne doit donc jamais survivre à une arrivée sur cette section.
    // Réinitialisé ICI (à chaque (re)sélection de l'onglet), jamais dans
    // loadActivityGoalsCategories()/renderActivityGoalsCategoriesPanel() —
    // ces deux-là sont aussi appelées après une simple mutation (renommer/
    // créer/retirer/déplacer un pôle ou un secteur, via
    // activityGoalsCategoriesRefresh), où un pôle en cours de consultation
    // ne doit surtout pas se replier tout seul.
    if (name === 'sub') {
      activityGoalsCategoriesOpen = {};
      // Arrivée sur l'onglet : jamais en mode édition, zone d'écriture sur « nouveau pôle ».
      activityGoalsCategoriesEditMode = false;
      catComposerPoleKey = null;
      loadActivityGoalsCategories(currentCommunityActivityId);
    }
    catSyncComposer();
  }

  // ⚠️ 5 septembre 2026 (discussion « Activité solo ») — UNE PAGE DANS LES DEUX
  // CAS, mais pas les mêmes sections. Demande d'Emilien, verbatim : « lorsque
  // je clique sur une activité solo, une fenêtre s'ouvre identique aux
  // fenêtres partagées, mais sans les sections discussions et statistiques.
  // Uniquement l'option d'ajouter des sous-projets et des tâches. »
  //
  //   activité PARTAGÉE → trois sections : Sous-projets / Statistiques / Discussion.
  //   activité SOLO     → une seule : Sous-projets. Le sélecteur est masqué —
  //                       un sélecteur à un seul bouton n'est pas un choix.
  //
  // ⚠️ Historique de ce geste, pour qui le relira : il a changé trois fois en
  // deux jours. Page à trois sections (3 sept) → bloc déplié dans la ligne du
  // volet (4 sept, matin) → page à une section (5 sept, ici). Le mécanisme
  // « déplié dans le volet » (openActivityInline, detachInlineDetail,
  // closeActivityInline, le bandeau #activityInlineHeader) a été RETIRÉ
  // entièrement plutôt que laissé en sommeil : deux chemins d'affichage pour
  // le même bloc, dont un mort, est exactement ce qui rend ce fichier difficile
  // à relire.
  //
  // ⚠️ LA RÈGLE « solo sans sous-projet → aucune page » RESTE CADUQUE, et c'est
  // volontaire. Elle répondait à « ne pas ouvrir une page vide » ; la page
  // porte maintenant elle-même de quoi créer le premier sous-projet, et son
  // formulaire s'ouvre tout seul dans ce cas précis. Le second formulaire qui
  // se dépliait dans la ligne (openInlineSubProjectForm) reste supprimé — il
  // faisait doublon avec #newSubProjectCard.
  //
  // Ce que le solo ne montre PAS, et pourquoi :
  //   · pas de Statistiques — Emilien, 4 septembre : « je souhaite que les
  //     stats des activités solos ne soient plus disponibles depuis le volet
  //     activité étant donné qu'elles seront désormais disponibles depuis le
  //     volet stats » ;
  //   · pas de Discussion, ni de sondage dans ses sous-projets — on est seul.
  // Tout le reste est identique au partagé : même fenêtre, même en-tête, même
  // anneau d'avancement global, mêmes sous-projets avec leur avancement local,
  // leurs tâches et leur rattachement au chrono.
  //
  // ⚠️ 5 septembre 2026, second passage : le formulaire de création ne
  // s'ouvre PLUS tout seul sur une activité sans sous-projet (Emilien : « je
  // souhaite supprimer le nouveau sous-projet qui s'affiche automatiquement. Il
  // apparaît uniquement lorsque je clique sur + »). Le drapeau
  // pendingOpenNewSubProjectForm et son point de consommation dans
  // renderSubProjectsList ont été retirés, pas neutralisés.

  function openActivityPage(a, sharedInfo, row) {
    if (!profile || !a) return;
    var isShared = !!sharedInfo || a.membersCount > 1;

    currentCommunityActivityId = String(a.id);
    currentActivityIsShared = isShared;

    $('activityPageDot').style.background = a.color;
    $('activityPageName').textContent = a.name;
    // Base des nuances de membres (voir activityMemberColor).
    currentActivityColor = a.color || '';
    if (TMT.caTasks) TMT.caTasks.onActivity(); // page « Tâches par membre » : données à recharger pour cette activité

    // ⚠️ 5 septembre 2026, second passage — une activité SOLO a elle aussi
    // une section Statistiques, mais seulement à partir du moment où elle a du
    // temps rattaché à une catégorie. Sans ça, il n'y a rien à répartir : le
    // sélecteur disparaît avec elle plutôt que de n'offrir qu'un onglet
    // « Statistiques » qui ne mène nulle part.
    //
    // 17 septembre 2026 (suppression totale des sous-projets) : cette
    // condition portait auparavant sur a.progress.subProjectCount (donnée déjà
    // chargée, aucune requête) — elle porte maintenant sur du temps RATTACHÉ À
    // UNE CATÉGORIE, qui n'est pas une donnée synchrone disponible ici. On
    // ouvre donc d'abord fermé (comme avant pour une activité toute neuve),
    // puis refreshSoloStatsAvailability() ci-dessous corrige sans délai
    // perceptible via le même filtre que la fenêtre flottante
    // (/api/category-stats/activities, csCanOpen) — même principe que
    // l'ancienne « RECALCULÉE à l'arrivée des sous-projets ». La Discussion,
    // elle, reste strictement réservée au partagé.
    syncActivityTabs();
    // 15 septembre 2026 (7e passage, demande d'Emilien — « je souhaite que la
    // fenêtre activité soit les réglages du volet objectif ») : le sélecteur
    // n'est plus jamais masqué en entier, même pour une activité NON partagée
    // sans sous-projet — la section "Objectifs" (gérer mes catégories) y est
    // toujours disponible, contrairement à Statistiques/Discussion qui,
    // elles, restent conditionnées ci-dessus.

    // Une activité partagée sans sous-projet ouvre sur Statistiques : sa
    // section par défaut n'aurait rien à montrer (règle d'Emilien du
    // 3 septembre). En solo, Sous-projets est la seule section possible.
    //
    // 18 septembre 2026 : `activityHasSubProjects` n'existe plus depuis la
    // suppression totale des sous-projets (17 septembre) — chaque appel sur
    // une activité PARTAGÉE (isShared === true) levait un ReferenceError, qui
    // interrompait toute la fonction avant l'affichage de la page
    // (`$('activityPage').classList.remove('hidden')` plus bas n'était jamais
    // atteint) : aucune activité partagée ne s'ouvrait plus au clic, d'où
    // Statistiques/Discussion en apparence disparues. Correctif minimal
    // documenté ici, pas une hypothèse sur la nouvelle règle : on ouvre
    // désormais systématiquement sur "Tâches" ('sub'), comme c'était déjà le
    // cas en solo — à ajuster si Emilien précise la condition qui remplace
    // « avait des sous-projets » dans le nouveau modèle (catégories/tâches).
    setActivityPageSection('sub');

    $('activityPage').classList.remove('hidden');
    // La zone défilante repart du haut : rouvrir une activité ne doit pas
    // hériter du défilement de la précédente.
    $('activityPageScroll').scrollTop = 0;

    loadActivityDetail(false);
    // Rafraîchit la liste derrière la page (surlignage de la ligne ouverte,
    // pastilles de non-lus) sans bloquer l'affichage.
    loadSettingsActivities();
  }

  function closeActivityPage() {
    $('activityPage').classList.add('hidden');
    currentCommunityActivityId = '';
    loadSettingsActivities();
  }

  $('activityPageClose').addEventListener('click', closeActivityPage);

  // L'activité affichée, relue dans la dernière liste rendue plutôt que
  // mémorisée à l'ouverture : renommée ou repartagée depuis un autre
  // appareil, c'est bien son état courant qu'on veut, pas celui du clic.
  function currentActivityRecord() {
    if (!currentCommunityActivityId) return null;
    var list = lastRenderedActivities || [];
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === String(currentCommunityActivityId)) return list[i];
    }
    return null;
  }

  $('activityPageMembersBtn').addEventListener('click', function () {
    var a = currentActivityRecord();
    if (!a) return;
    openCommunityMembersModal(a.id, a.name, { activity: a, solo: !currentActivityIsShared });
  });

  // ===================== OBJECTIFS — GESTION DES CATÉGORIES (15 septembre 2026) =====================
  // « je souhaite que la fenêtre activité soit les réglages du volet
  // objectif » (Emilien) : ce panneau vit dans #activityPage (nouvelle
  // section "Objectifs", voir setActivityPageSection ci-dessus et
  // #activityGoalsCategoriesBlock dans index.html) plutôt que dans #tab-goals
  // lui-même, qui reste une pure vue de consultation/planification.
  //
  // Deux états, cadrés avec Emilien (voir server/lib/goals.js) :
  //  · NON personnalisée : les 3 catégories fixes historiques, affichées en
  //    lecture seule + un seul bouton "Personnaliser mes catégories" (table
  //    rase à l'activation, ne reprend rien des 3 fixes) ;
  //  · personnalisée : 1 à MAX_CUSTOM_CATEGORIES (5) catégories, chacune
  //    éditable (nom, couleur) et retirable (jamais la dernière), plus un
  //    formulaire d'ajout tant que le plafond n'est pas atteint.
  var currentActivityGoalsCategories = [];
  var currentActivityGoalsMax = 5;
  var currentActivityGoalsMaxSecteurs = 10;

  function loadActivityGoalsCategories(activityId) {
    if (!activityId) return;
    var msg = $('activityGoalsCategoriesMsg');
    if (msg) msg.textContent = '';
    // 16 septembre 2026 (discussion "Objectifs — D", 5e passage), demande
    // d'Emilien : « [l'objectif] se répertorie [...] sous l'objectif dans la
    // fenêtre des activités section tâches » — /goals/all est le MÊME point
    // d'entrée que reloadGoalsAll() (onglet Objectifs), rappelé ici en
    // parallèle pour cette même activité afin de lire les textes hebdomadaires
    // déjà saisis (period.weeklies[].text) sans dupliquer la logique côté
    // serveur. .catch(() => null) : une activité qui n'a encore aucune
    // catégorie lisible ici ne doit pas empêcher l'affichage du panneau
    // catégories lui-même, seulement priver ce second bloc de contenu.
    Promise.all([
      api('GET', '/api/activities/' + activityId + '/goals/categories'),
      api('GET', '/api/activities/' + activityId + '/goals/all').catch(function () { return null; }),
    ]).then(function (results) {
      // Garde-fou : l'activité affichée a pu changer (fermeture/réouverture
      // rapide) pendant que cette requête était en vol — même principe que
      // reloadGoalsAll()/loadActivityDetail() ailleurs dans ce fichier.
      if (String(activityId) !== String(currentCommunityActivityId)) return;
      // 17 septembre 2026 (bulle IA de classement automatique) : un
      // rechargement RÉEL des données signifie que les tâches ajoutées via
      // la bulle "auto-task" depuis le dernier appel sont maintenant
      // correctement filées sous leur catégorie côté serveur (tasksByCategory
      // ci-dessus) — la zone neutre peut être vidée. Voir le commentaire de
      // categoryAutoTaskPending, plus bas dans ce fichier.
      categoryAutoTaskPending = [];
      renderActivityGoalsCategoriesPanel(results[0], results[1]);
    }).catch(function (err) {
      if (msg) msg.textContent = err.message;
    });
  }

  // Reconstruit le panneau ET, si la grille de la page 1 (#tab-goals) affiche
  // actuellement CETTE MÊME activité, rafraîchit ses colonnes — sans ce
  // second appel, une catégorie ajoutée/renommée/retirée depuis la fenêtre
  // activité n'apparaîtrait qu'au prochain changement d'activité dans
  // l'onglet Objectifs.
  function activityGoalsCategoriesRefresh(activityId) {
    loadActivityGoalsCategories(activityId);
    if (String(activityId) === String(TMT.currentGoalsActivityId)) reloadGoalsAll();
    notifyCategoriesChanged(activityId);
  }

  // 16 oct. 2026 : événement commun « pôles/secteurs modifiés » (ajout, renommage,
  // suppression, déplacement) — les écrans qui gardent une liste en mémoire (sélecteur
  // du Chrono en cours) la rechargent ici au lieu d'afficher des pôles supprimés.
  function notifyCategoriesChanged(activityId) {
    try { document.dispatchEvent(new CustomEvent('tmt:categories-changed', { detail: { activityId: String(activityId) } })); } catch (e) { /* ignoré */ }
  }
  document.addEventListener('tmt:categories-changed', function (ev) {
    var id = ev && ev.detail && ev.detail.activityId;
    if (!id || chronoRunningActivityId == null || String(chronoRunningActivityId) !== id) return;
    var act = (activitiesCache || []).filter(function (x) { return String(x.id) === id; })[0];
    if (act) renderChronoCategorySelector(act, chronoRunningCategory);
  });

  // 16 septembre 2026 (8e passage, demande d'Emilien, couleur 100%
  // automatique) : plus de pastille de couleur ni de sélecteur de couleur
  // dans ce panneau — la couleur d'une catégorie n'est plus choisie, elle se
  // calcule à l'affichage (nuance de la couleur de l'activité, voir
  // renderGoalsGridHead()/renderGoalsGrid()). Plus de bouton "Personnaliser
  // mes catégories" non plus (#activityGoalsCategoryActivateWrap, retiré
  // d'index.html) : une activité a toujours au moins une catégorie —
  // renommer/ajouter/retirer/réordonner la matérialise au besoin côté
  // serveur (ensureDefaultCategory(), server/lib/goals.js), donc CHAQUE ligne
  // est éditable de la même façon, qu'elle soit déjà réellement enregistrée
  // (c.custom === true) ou encore purement synthétique (c.custom === false,
  // uniquement possible pour la toute première catégorie d'une activité
  // neuve, jamais encore renommée/complétée d'une 2e) — le serveur absorbe
  // la différence, ce panneau n'a plus à la distinguer visuellement.

  // 17 septembre 2026 (discussion C, cadré avec Emilien via AskUserQuestion,
  // citation directe : « lorsqu'on clique sur le plus, on ajoute
  // automatiquement une catégorie, mais je souhaite rajouter en bas une
  // bulle spéciale automatique pour ajouter une tâche. La tâche, après, va
  // s'ajouter automatiquement grâce à une IA dans l'une des catégories
  // créées. ») — bulle sous TOUTES les catégories (#activityGoalsCategoriesList,
  // tout en bas, voir renderActivityGoalsCategoriesPanel), pas liée à une
  // catégorie précise : POST .../goals/categories/auto-task
  // (server/lib/goalstaskclassify.js) choisit toujours la catégorie la plus
  // probable, jamais de blocage ni de confirmation demandée.
  //
  // Réponse d'Emilien (3e question) : « la tâche fraîchement ajoutée [...]
  // reste visible en dessous de la catégorie [lire : sous la bulle] jusqu'au
  // rafraîchissement de la page lorsque je sors de la page tâche et que j'y
  // reviens — à ce moment-là la tâche est rangée dans la catégorie. » Donc
  // PAS de bascule immédiate sous sa vraie catégorie : après un ajout réussi,
  // seul un rendu depuis le CACHE (lastActivityGoalsCategoriesData, inchangé)
  // est déclenché, jamais activityGoalsCategoriesRefresh/loadActivityGoalsCategories
  // — la tâche reste listée ici, dans cette zone neutre, tant qu'aucun
  // rechargement réel des données n'a eu lieu. categoryAutoTaskPending est
  // vidé au seul endroit où un tel rechargement réel se produit : dans
  // loadActivityGoalsCategories() (voir plus haut dans ce fichier), déclenché
  // entre autres chaque fois qu'on rouvre la section Tâches (voir l'appel
  // sur name === 'sub', plus bas).
  var categoryAutoTaskPending = [];

  // ----- Capture hors ligne (22 septembre 2026) -----
  // Voir l'en-tête de public/offline-queue.js pour les décisions d'Emilien.
  // Hors ligne, l'IA ne peut pas choisir le pôle/secteur : la tâche est mise
  // en file d'attente (IndexedDB) et affichée dans une zone « À classer » de
  // la bulle de capture (categoryAutoTaskOffline = copie en mémoire de la
  // file). Au retour du réseau, elle est envoyée à la même route auto-task
  // qu'en ligne, puis passe dans categoryAutoTaskPending (« ✓ rangée
  // dans… »), exactement comme une capture en ligne.
  //
  // Une seule voie d'envoi à la fois (jamais de doublon) : Background Sync
  // si le navigateur l'offre (le service worker vide la file et nous
  // prévient par message AUTOTASK_SYNCED), sinon la page elle-même, à
  // l'événement 'online' et au chargement.
  var categoryAutoTaskOffline = [];
  // 20 nov. 2026 : objectifs créés sans réseau, dans la même file (kind 'objectif') ; affichés dans l'arbre (objectifs-arbre.js), jamais dans la bulle des tâches.
  var offlineObjectifs = [];
  var autoTaskQueue = window.NoesisAutoTaskQueue || null;

  function rerenderAutoTaskBubbleFromCache() {
    if (!lastActivityGoalsCategoriesData || !currentCommunityActivityId) return;
    renderActivityGoalsCategoriesPanel(lastActivityGoalsCategoriesData, lastActivityGoalsPlanningData);
  }

  function reloadOfflineAutoTasks() {
    if (!autoTaskQueue) return Promise.resolve();
    return autoTaskQueue.list().then(function (items) {
      items.sort(function (a, b) { return a.id - b.id; });
      categoryAutoTaskOffline = items.filter(function (it) { return it.kind !== 'objectif'; });
      offlineObjectifs = items.filter(function (it) { return it.kind === 'objectif'; });
      rerenderAutoTaskBubbleFromCache();
      if (window.TMT.objectifsArbre && window.TMT.objectifsArbre.render) window.TMT.objectifsArbre.render();
    }).catch(function () { /* IndexedDB indisponible : rien à afficher */ });
  }

  function backgroundSyncRegistration() {
    if (!('serviceWorker' in navigator) || !('SyncManager' in window)) return Promise.resolve(null);
    return navigator.serviceWorker.ready.then(function (reg) {
      return reg && reg.sync ? reg : null;
    }).catch(function () { return null; });
  }

  function applyAutoTaskSyncResult(result) {
    if (!result) return reloadOfflineAutoTasks();
    var objSynced = false;
    (result.synced || []).forEach(function (s) {
      if (s.kind === 'objectif') { objSynced = true; return; }
      categoryAutoTaskPending.push({ activityId: String(s.activityId), label: s.label, categoryLabel: s.categoryLabel || '' });
    });
    (result.failed || []).forEach(function (f) {
      if (f.kind === 'objectif' || f.kept) return; // reste dans la file (marqué en échec) et s'affiche dans l'arbre
      categoryAutoTaskPending.push({ activityId: String(f.activityId), label: f.label, failed: true, error: f.error || '' });
    });
    return reloadOfflineAutoTasks().then(function () {
      if (objSynced && window.TMT.objectifsArbre && window.TMT.objectifsArbre.refresh) window.TMT.objectifsArbre.refresh();
    });
  }

  function syncOfflineAutoTasks() {
    if (!autoTaskQueue) return;
    backgroundSyncRegistration().then(function (reg) {
      if (reg) {
        // Déclenché tout de suite par le navigateur si le réseau est là.
        return reg.sync.register(autoTaskQueue.SYNC_TAG).catch(function () {
          return autoTaskQueue.flush().then(applyAutoTaskSyncResult);
        });
      }
      if (navigator.onLine === false) return;
      return autoTaskQueue.flush().then(applyAutoTaskSyncResult);
    }).catch(function () { /* nouvel essai au prochain 'online' ou chargement */ });
  }

  function enqueueOfflineAutoTask(activityId, label, extra) {
    if (!autoTaskQueue) return Promise.reject(new Error(t('Hors ligne — connectez-vous à internet pour continuer.')));
    return autoTaskQueue.add({ activityId: activityId, label: label, tz: clientTimezone, dueDate: extra && extra.dueDate, plannedUserId: extra && extra.plannedUserId }).then(function () {
      return reloadOfflineAutoTasks();
    }).then(function () {
      syncOfflineAutoTasks();
    });
  }

  // Création d'un objectif sans réseau (objectifs-creer.js) : même file, même voie d'envoi.
  window.TMT.offlineObjectifs = {
    add: function (activityId, label, body) {
      if (!autoTaskQueue) return Promise.reject(new Error(t('Hors ligne — connectez-vous à internet pour continuer.')));
      return autoTaskQueue.addObjectif({ activityId: activityId, label: label, body: body, tz: clientTimezone }).then(function () { return reloadOfflineAutoTasks(); }).then(function () { syncOfflineAutoTasks(); });
    },
    list: function () { return offlineObjectifs.slice(); },
  };
  // Barre « Nouvelle tâche… » de la vue Tâches (aujourdhui.js) sans réseau : même file que la capture hors ligne (rangée par l'IA au retour du réseau, jamais de doublon).
  window.TMT.offlineTask = { add: function (activityId, label, extra) { return enqueueOfflineAutoTask(activityId, label, extra); } };

  if (autoTaskQueue) {
    window.addEventListener('online', syncOfflineAutoTasks);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', function (event) {
        if (event.data && event.data.type === 'AUTOTASK_SYNCED') applyAutoTaskSyncResult(event.data.result);
      });
    }
    reloadOfflineAutoTasks().then(syncOfflineAutoTasks);
  }


  // 22 septembre 2026 (Emilien, demande directe : « un point lumineux qui ne
  // se décroche pas du périmètre »). Après deux techniques CSS ratées
  // (mask-composite: exclude, puis isolation+z-index:-1 — voir le commentaire
  // au-dessus de .activityGoalsCategoryAutoTaskBubble dans styles.css), le
  // contour est tracé en SVG : le <rect> est dimensionné ici sur la VRAIE
  // taille de la bulle (layoutGlow, ré-appelé à chaque redimensionnement via
  // ResizeObserver), et le trait animé (stroke-dasharray/-dashoffset,
  // longueur exacte via getTotalLength()) épouse donc littéralement le
  // contour — il ne peut pas s'en détacher ni couper un virage, quelle que
  // soit la longueur de la traînée.
  // 25 septembre 2026 (restructuration du volet Objectifs en 3 pages) :
  // extraite de buildCategoryAutoTaskBubble() (inchangée par ailleurs) pour
  // être réutilisée telle quelle par buildGoalsCaptureBubble() (nouvelle
  // bulle de la page 1) — même effet visuel, un seul endroit à corriger si
  // jamais un 5e correctif est nécessaire.
  function attachAutoTaskGlow(wrap) {
    var glowSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    glowSvg.setAttribute('class', 'activityGoalsCategoryAutoTaskGlow');
    glowSvg.setAttribute('aria-hidden', 'true');
    // 26 septembre 2026, demande directe d'Emilien (page 1) : « je souhaite
    // que le fuseau passe directement sur le contour [...] à l'endroit même
    // du contour, et que le contour ait la largeur du fuseau. Seule la
    // couleur différente montre le mouvement. » — le contour fixe n'est
    // plus une bordure CSS séparée (voir styles.css) : c'est un second
    // <rect>, à la géométrie STRICTEMENT IDENTIQUE au <rect> animé
    // (posée une seule fois pour les deux, ci-dessous, dans layoutGlow()),
    // dessiné en dessous. Les deux sont garantis superposés au pixel près
    // par construction — seule leur couleur (CSS) diffère.
    var baseRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    baseRect.setAttribute('class', 'autoTaskGlowBase');
    var glowRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    glowRect.setAttribute('class', 'autoTaskGlowMove');
    glowSvg.appendChild(baseRect);
    glowSvg.appendChild(glowRect);
    wrap.appendChild(glowSvg);
    function layoutGlow() {
      var w = wrap.offsetWidth, h = wrap.offsetHeight;
      if (!w || !h) return;
      glowSvg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      var rx = 13;
      [baseRect, glowRect].forEach(function (r) {
        r.setAttribute('x', 1);
        r.setAttribute('y', 1);
        r.setAttribute('width', Math.max(0, w - 2));
        r.setAttribute('height', Math.max(0, h - 2));
        r.setAttribute('rx', rx);
        r.setAttribute('ry', rx);
      });
      var perim = glowRect.getTotalLength ? glowRect.getTotalLength() : 2 * (w + h);
      var dash = perim * 0.3;
      glowRect.style.strokeDasharray = dash + ' ' + Math.max(0, perim - dash);
      glowSvg.style.setProperty('--glowPerimeter', (-perim) + 'px');
    }
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(layoutGlow).observe(wrap);
    } else {
      setTimeout(layoutGlow, 0);
    }
  }

  window.TMT.attachAutoTaskGlow = attachAutoTaskGlow;


  // 17 septembre 2026 (maquette approuvée par Emilien, citation directe :
  // « Prends exemple sur la bulle d'écriture dans la section discussion »
  // + « je souhaite le remplacer par un bouton ajouter comme pour la
  // discussion ») — même gabarit que .chatComposerRow : un seul champ
  // (textarea, plus de paragraphe d'explication séparé au-dessus — le
  // placeholder porte l'explication) et le bouton "Ajouter" posé À
  // L'INTÉRIEUR de la bulle (.iconBtn, positionné en absolute), jamais un
  // bloc .subProjectItemAdd distinct.
  function buildCategoryAutoTaskBubble(activityId) {
    // 22 septembre 2026, demande directe d'Emilien : « je ne souhaite pas
    // que le message de validation ou d'erreur soit affiché dans la bulle
    // d'écriture [...] un message juste en dessous. » — `outer` porte donc
    // désormais le dataset (activityId/pendingCount, voir l'appelant) et
    // contient DEUX éléments frères : `wrap` (la bulle bordée : zone de
    // texte + bouton + point lumineux, inchangée) et `pendingList`
    // (✓/✗ de classement), ce dernier ajouté APRÈS `wrap` plutôt que dedans
    // — voir plus bas.
    var outer = document.createElement('div');
    outer.className = 'activityGoalsCategoryAutoTaskWrapOuter';

    var wrap = document.createElement('div');
    wrap.className = 'activityGoalsCategoryAutoTaskBubble';
    outer.appendChild(wrap);

    attachAutoTaskGlow(wrap);

    var textarea = document.createElement('textarea');
    // 22 septembre 2026, demande directe d'Emilien : « agrandir la zone
    // d'écriture ». 2 → 4 lignes visibles (min-height assorti dans
    // styles.css) — même bulle, plus de place pour écrire une tâche avant
    // de faire défiler.
    textarea.rows = 4;
    textarea.maxLength = 300;
    textarea.placeholder = t('Nouvelle tâche… Noèsis choisit son pôle');

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'iconBtn btnBrique';
    btn.textContent = t('Ajouter');

    var msg = document.createElement('p');
    msg.className = 'msg';

    function submit() {
      if (btn.disabled) return; // appel IA déjà en cours : pas de double envoi (Entrée)
      var label = textarea.value.trim();
      if (!label) { msg.textContent = t('Écrivez une tâche avant d\'ajouter.'); return; }
      msg.textContent = '';
      btn.disabled = true;
      // Hors ligne connu d'avance : directement en file, sans attendre
      // l'échec réseau.
      if (navigator.onLine === false && autoTaskQueue) {
        enqueueOfflineAutoTask(activityId, label)
          .then(function () { textarea.value = ''; })
          .catch(function (err) { msg.textContent = err.message; })
          .then(function () { btn.disabled = false; });
        return;
      }
      api('POST', '/api/activities/' + activityId + '/goals/categories/auto-task', { userId: profile.id, label: label })
        .catch(function (err) {
          // Coupure découverte à l'envoi : même mise en file.
          if (!err.offline || !autoTaskQueue) throw err;
          return enqueueOfflineAutoTask(activityId, label).then(function () {
            textarea.value = '';
            return { queuedOffline: true };
          });
        })
        .then(function (item) {
          if (item && item.queuedOffline) return;
          textarea.value = '';
          categoryAutoTaskPending.push({
            activityId: String(activityId),
            label: label,
            categoryLabel: (item && item.categoryLabel) || (item && item.categoryKey) || '',
            // 22 septembre 2026 (Capture — tâche libre) : rattachement
            // SUGGÉRÉ à l'objectif hebdomadaire en cours (server/lib/
            // goalstaskclassify.js#suggestWeeklyObjective) — jamais
            // persisté, simple indication affichée une fois ici.
            suggestedObjectiveText: (item && item.suggestedObjective && item.suggestedObjective.text) || '',
          });
          // Rendu depuis le cache, volontairement PAS un rafraîchissement
          // réseau — voir le commentaire au-dessus de categoryAutoTaskPending.
          renderActivityGoalsCategoriesPanel(lastActivityGoalsCategoriesData, lastActivityGoalsPlanningData);
        })
        .catch(function (err) { msg.textContent = err.message; })
        .then(function () { btn.disabled = false; });
    }
    btn.addEventListener('click', submit);
    textarea.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    });
    wrap.appendChild(textarea);
    wrap.appendChild(btn);
    wrap.appendChild(msg);

    var pendingHere = categoryAutoTaskPending.filter(function (p) { return !p.activityId || p.activityId === String(activityId); });
    if (pendingHere.length) {
      var pendingList = document.createElement('div');
      pendingList.className = 'activityGoalsCategoryAutoTaskPending';
      pendingHere.forEach(function (p) {
        var row = document.createElement('p');
        row.className = 'meta activityGoalsCategoryAutoTaskPendingRow';
        if (p.failed) {
          // 22 septembre 2026 (capture hors ligne) : envoyée au retour du
          // réseau mais refusée par le serveur (activité quittée, etc.).
          row.classList.add('isFailed');
          row.textContent = '✗ ' + p.label + ' — ' + t('non ajoutée') + (p.error ? ' : ' + p.error : '');
        } else {
          // 22 septembre 2026, demande directe d'Emilien : « le signe validé
          // [soit] en vert » — voir .isFailed (rouge) déjà existant, même
          // patron.
          row.classList.add('isSuccess');
          row.textContent = '✓ ' + p.label + (p.categoryLabel ? ' — ' + t('rangée dans') + ' ' + p.categoryLabel : '');
        }
        pendingList.appendChild(row);
        // 22 septembre 2026 (Capture — tâche libre) : suggestion d'objectif —
        // ligne à part, jamais fusionnée avec la ligne de classement, pour
        // rester lisible comme une indication distincte et facultative
        // (jamais un tag posé, voir le commentaire au-dessus de submit()).
        if (p.suggestedObjectiveText) {
          var objRow = document.createElement('p');
          objRow.className = 'meta activityGoalsCategoryAutoTaskPendingObjective';
          objRow.textContent = '↳ ' + t('contribue peut-être à') + ' : « ' + p.suggestedObjectiveText + ' »';
          pendingList.appendChild(objRow);
        }
      });
      // Hors de `wrap` : la ligne ✓/✗ n'est plus dans la bulle d'écriture
      // (demande d'Emilien), affichée juste en dessous.
      outer.appendChild(pendingList);
    }

    // 22 septembre 2026 (capture hors ligne) : zone « À classer » — tâches
    // en file d'attente, pas encore classées faute de réseau.
    var offlineHere = categoryAutoTaskOffline.filter(function (o) { return o.activityId === String(activityId); });
    if (offlineHere.length) {
      var offlineZone = document.createElement('div');
      offlineZone.className = 'activityGoalsCategoryAutoTaskOffline';
      var offlineTitle = document.createElement('p');
      offlineTitle.className = 'activityGoalsCategoryAutoTaskOfflineTitle';
      offlineTitle.textContent = t('À classer') + ' (' + offlineHere.length + ')';
      offlineZone.appendChild(offlineTitle);
      offlineHere.forEach(function (o) {
        var row = document.createElement('p');
        row.className = 'meta activityGoalsCategoryAutoTaskOfflineRow';
        if (o.failed) { row.classList.add('isFailed'); row.textContent = '✗ ' + o.label + ' — ' + t('non ajoutée') + (o.error ? ' : ' + t(o.error) : ''); } // refusée à la synchronisation : reste visible avec le message du serveur
        else row.textContent = '⏳ ' + o.label + ' — ' + t('la synchronisation se fera au retour du réseau');
        offlineZone.appendChild(row);
      });
      wrap.appendChild(offlineZone);
    }

    return outer;
  }

  // ===================== ONGLET « CATÉGORIES » (fenêtre Activité) =====================
  // Reconstruit DE ZÉRO le 1er octobre 2026 (« rien n'y marche », Émilien) sur la
  // mécanique de la liste des ACTIVITÉS (renderActivitiesSettings) : mêmes classes
  // (.activityRow, .activityRowHeader, .activityDragHandle, .activityNameInput,
  // .activityDeleteX, .activityMergeBtn, .activityEditBar), même appui long
  // (500 ms, annulé au-delà de 10 px), même glisser-déposer à la poignée ≡ (la ligne
  // n'est translatée que visuellement, le DOM et le serveur ne bougent qu'au
  // relâchement), mêmes fenêtres (.communityMembersModal).
  //
  // Comportement :
  //  · liste de PÔLES ; toucher une ligne la déplie/replie et révèle ses SECTEURS ;
  //  · couleur : seulement les pôles, AUTOMATIQUE selon leur position dans la liste
  //    (TMT.poleColor, teinte standard de pôle de l'activité) — aucun sélecteur ;
  //  · ajout : zone d'écriture #catComposer (frère de #activityPageScroll, voir
  //    index.html), collée au-dessus du clavier ; la cible est « nouveau pôle » ou
  //    un pôle précis (touche « + Nouveau secteur » sous un pôle déplié) ;
  //  · appui long → mode édition : ≡ glisser (pôles entre eux, secteurs dans leur
  //    pôle), nom éditable, ✎ description, ⇄ déplacer un secteur vers un autre pôle
  //    (fenêtre « Déplacer vers… »), ✕ retirer (fenêtre de choix, jamais confirm()).
  // Routes serveur INCHANGÉES (goals/categories…, secteurs…, /move, removal-preview) :
  // l'historique et les tâches d'un secteur suivent sa clé.
  var activityGoalsCategoriesEditMode = false;
  var lastActivityGoalsCategoriesData = null;
  var lastActivityGoalsPlanningData = null;
  // Pôles dépliés (clé absente = replié) ; remis à zéro à chaque arrivée sur
  // l'onglet (setActivityPageSection).
  var activityGoalsCategoriesOpen = {};
  var catComposerPoleKey = null;   // pôle cible de la zone d'écriture, null = nouveau pôle

  function catMsg(text) {
    var m = $('activityGoalsCategoriesMsg');
    if (m) m.textContent = text || '';
  }

  // La grille de la page 1 d'Objectifs suit les pôles/secteurs de l'activité affichée.
  function catSyncGrid(activityId) {
    if (String(activityId) === String(TMT.currentGoalsActivityId)) reloadGoalsAll();
    notifyCategoriesChanged(activityId);
  }

  function catRerender() {
    if (lastActivityGoalsCategoriesData) renderActivityGoalsCategoriesPanel(lastActivityGoalsCategoriesData, lastActivityGoalsPlanningData);
  }

  // ----- Mode édition (appui long, comme bindActivityLongPress) -----
  var catLongPressTimer = null;
  function bindCatLongPress(el) {
    function cancel() {
      if (catLongPressTimer) { clearTimeout(catLongPressTimer); catLongPressTimer = null; }
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', cancel);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('pointerleave', cancel);
    }
    var startX = 0, startY = 0;
    function onMove(e) {
      if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) cancel();
    }
    el.addEventListener('pointerdown', function (e) {
      if (activityGoalsCategoriesEditMode) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select, button, a')) return;
      startX = e.clientX; startY = e.clientY;
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', cancel);
      el.addEventListener('pointercancel', cancel);
      el.addEventListener('pointerleave', cancel);
      catLongPressTimer = setTimeout(function () {
        cancel();
        catEnterEditMode();
      }, 500);
    });
  }

  function catEnterEditMode() {
    if (activityGoalsCategoriesEditMode || !lastActivityGoalsCategoriesData) return;
    activityGoalsCategoriesEditMode = true;
    catRerender();
  }

  function catExitEditMode() {
    activityGoalsCategoriesEditMode = false;
    if (currentCommunityActivityId) activityGoalsCategoriesRefresh(currentCommunityActivityId);
    else catRerender();
  }

  // ----- Glisser-déposer à la poignée (copie de bindActivityDrag, généralisée) -----
  // o.container : parent des éléments à réordonner ; o.itemSel : leur sélecteur ;
  // o.onDrop(elementsDansLeNouvelOrdre). Les voisins s'écartent de la hauteur de
  // l'élément tiré (les groupes de pôle n'ont pas tous la même hauteur).
  // ⚠️ L'élément tiré n'est PAS déplacé dans le DOM pendant le geste (réinsérer un
  // nœud relâche la capture du pointeur) : transform seulement, DOM au relâchement.
  function bindCatDrag(handle, item, o) {
    handle.addEventListener('click', function (e) { e.stopPropagation(); });
    handle.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var list = $('activityGoalsCategoriesList');
      list.classList.add('dragging');
      var items = Array.prototype.filter.call(o.container.children, function (el) { return el.matches(o.itemSel); });
      var mids = items.map(function (el) {
        var r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
      var fromIndex = items.indexOf(item);
      var startY = e.clientY;
      var targetIndex = fromIndex;
      var cs = getComputedStyle(o.container);
      var step = item.getBoundingClientRect().height + (parseFloat(cs.rowGap || cs.gap) || 0);

      handle.setPointerCapture(e.pointerId);
      item.classList.add('dragging');

      function layoutGap() {
        for (var i = 0; i < items.length; i++) {
          if (i === fromIndex) continue;
          var shift = 0;
          if (targetIndex > fromIndex && i > fromIndex && i <= targetIndex) shift = -step;
          else if (targetIndex < fromIndex && i >= targetIndex && i < fromIndex) shift = step;
          items[i].style.transform = shift ? 'translateY(' + shift + 'px)' : '';
        }
      }

      function onMove(ev) {
        item.style.transform = 'translateY(' + (ev.clientY - startY) + 'px)';
        var idx = 0;
        for (var i = 0; i < mids.length; i++) {
          if (ev.clientY > mids[i]) idx = i;
        }
        if (idx !== targetIndex) { targetIndex = idx; layoutGap(); }
      }

      function onUp() {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        item.classList.remove('dragging');
        list.classList.remove('dragging');
        item.style.transform = '';
        items.forEach(function (el) { el.style.transform = ''; });
        if (targetIndex === fromIndex) return;
        var ordered = items.slice();
        ordered.splice(fromIndex, 1);
        ordered.splice(targetIndex, 0, item);
        o.onDrop(ordered);
      }

      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  }

  // ----- Glisser d'un SECTEUR : dans son pôle OU vers un autre pôle (1er oct. 2026) -----
  // Même mécanique que bindCatDrag (pointer events + setPointerCapture sur la poignée,
  // l'élément tiré n'est jamais déplacé dans le DOM pendant le geste). En mode édition
  // les secteurs de TOUS les pôles sont visibles : chaque pôle (en-tête + secteurs) est
  // une zone de dépôt ; un trait violet montre où le secteur sera inséré. Au relâchement :
  // même pôle -> route d'ordre ; autre pôle -> route /move (clé conservée : tâches et
  // historique suivent). Auto-défilement en bord de zone ; lâché hors zone = annulé.
  // 28 oct. 2026 : la mécanique vit désormais dans TMT.ui.groupDrag (public/js/composants.js), partagée avec la grille Horaire (R27/R29).
  function bindCatSecteurDrag(handle, row, o) {
    TMT.ui.groupDrag(handle, row, {
      list: function () { return $('activityGoalsCategoriesList'); },
      scroller: function () { return $('activityPageScroll') || $('activityGoalsCategoriesList'); },
      groupSel: '.catGroup', rowsWrap: function (g) { return g.querySelector('.catSecteurs'); }, rowSel: '.catSecteurRow', wrap: o.wrap,
      lineClass: 'catDropLine', targetClass: 'catDropTarget',
      onReorder: function (rows) { o.onReorder(rows.map(function (el) { return el.dataset.secteurKey; })); },
      onMoveTo: function (wrap, index) { o.onMoveTo(wrap.dataset.poleKey, index); },
    });
  }

  // ----- Appels serveur (routes existantes) -----
  function catFailRefresh(activityId, err) {
    catMsg(err && err.message);
    activityGoalsCategoriesRefresh(activityId);
  }

  // Réordonne localement (les couleurs des pôles suivent la position, donc on
  // repeint tout de suite), puis persiste.
  function reorderPoles(activityId, keys) {
    var data = lastActivityGoalsCategoriesData;
    if (data) {
      var byKey = {};
      data.categories.forEach(function (c) { byKey[c.key] = c; });
      data.categories = keys.map(function (k) { return byKey[k]; }).filter(Boolean);
      catRerender();
    }
    api('PUT', '/api/activities/' + activityId + '/goals/categories-reorder', { keys: keys })
      .then(function () { catSyncGrid(activityId); })
      .catch(function (err) { catFailRefresh(activityId, err); });
  }

  function reorderPoleSecteur(activityId, pole, keys) {
    var byKey = {};
    (pole.secteurs || []).forEach(function (s) { byKey[s.key] = s; });
    pole.secteurs = keys.map(function (k) { return byKey[k]; }).filter(Boolean);
    catRerender();
    api('PUT', '/api/activities/' + activityId + '/goals/categories/' + pole.key + '/secteurs-reorder', { keys: keys })
      .then(function () { catSyncGrid(activityId); })
      .catch(function (err) { catFailRefresh(activityId, err); });
  }

  function movePoleSecteurToPole(activityId, fromPoleKey, secteurKey, targetPoleKey, targetIndex) {
    return api('PUT', '/api/activities/' + activityId + '/goals/categories/' + fromPoleKey + '/secteurs/' + secteurKey + '/move', {
      targetPoleKey: targetPoleKey,
      targetIndex: targetIndex,
    }).then(function () { activityGoalsCategoriesRefresh(activityId); });
  }

  // Renommer : le champ garde sa valeur, la liste n'est PAS repeinte (comme le nom
  // d'une activité) — sinon un toucher sur « ✕ » juste après la saisie serait perdu.
  function renameCategoryItem(activityId, entity, input, poleKey) {
    var value = input.value.trim();
    if (!value || value === entity.label) { input.value = entity.label; return; }
    var url = '/api/activities/' + activityId + '/goals/categories/' + (poleKey ? poleKey + '/secteurs/' : '') + entity.key;
    api('PUT', url, { label: value })
      .then(function () { entity.label = value; catMsg(''); catSyncGrid(activityId); })
      .catch(function (err) { input.value = entity.label; catMsg(err.message); });
  }

  function removeActivityGoalsCategory(key, tasks) {
    var activityId = currentCommunityActivityId;
    return api('DELETE', '/api/activities/' + activityId + '/goals/categories/' + key, tasks ? { tasks: tasks } : undefined)
      .then(function () { activityGoalsCategoriesRefresh(activityId); });
  }

  function removePoleSecteur(activityId, poleKey, secteurKey, tasks, assignments, extra) {
    return api('DELETE', '/api/activities/' + activityId + '/goals/categories/' + poleKey + '/secteurs/' + secteurKey, extra || (tasks ? { tasks: tasks } : { assignments: assignments || {} }))
      .then(function () { activityGoalsCategoriesRefresh(activityId); });
  }

  // Créations : résolvent true si créé (la zone d'écriture se vide), false sinon
  // (le message d'erreur est dans la zone d'écriture, visible au-dessus du clavier).
  function catComposerError(text) { var m = $('catComposerMsg'); if (m) m.textContent = text || ''; }

  // Création d'un pôle depuis la ligne de saisie inline (nom + description) :
  // POST de création puis PUT de la description sur la clé créée (routes existantes).
  function createActivityGoalsCategory(activityId, label, description, onError) {
    if (!label) { onError(t('Nom de pôle requis.')); return Promise.resolve(false); }
    if (currentActivityGoalsCategories.length >= currentActivityGoalsMax) {
      onError(t('Maximum de pôles atteint ({max}).', { max: currentActivityGoalsMax }));
      return Promise.resolve(false);
    }
    return api('POST', '/api/activities/' + activityId + '/goals/categories', { label: label, atTop: true })
      .then(function (res) {
        var last = res && res.categories && res.categories[0];
        if (description && last && last.label === label && String(last.key).indexOf('tmp-') !== 0) {
          return api('PUT', '/api/activities/' + activityId + '/goals/categories/' + last.key, { label: last.label, description: description });
        }
      })
      .then(function () { activityGoalsCategoriesRefresh(activityId); return true; })
      .catch(function (err) { onError(err.message); return false; });
  }

  // Ligne de saisie d'un nouveau pôle : ajoutée EN HAUT de la liste, conservée entre
  // deux repeints (catNewPoleRow) tant qu'elle n'est ni validée ni annulée.
  var catNewPoleRow = null;
  function catCloseNewPole() {
    if (catNewPoleRow && catNewPoleRow.parentNode) catNewPoleRow.parentNode.removeChild(catNewPoleRow);
    catNewPoleRow = null;
  }
  function catOpenNewPole() {
    var list = $('activityGoalsCategoriesList');
    if (!list || activityGoalsCategoriesEditMode) return;
    if (catNewPoleRow) { catCloseNewPole(); return; } // 2e appui sur + : referme sans enregistrer (comme #addActivityBtn)
    if (catComposerPoleKey) { catComposerPoleKey = null; catSyncComposer(); }
    catCloseNewSecteur();
    var activityId = currentCommunityActivityId;
    var group = document.createElement('div');
    group.className = 'catGroup catNewPole';
    var row = document.createElement('div');
    row.className = 'activityRow catPole';
    var header = document.createElement('div');
    header.className = 'activityRowHeader';
    var dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = TMT.poleColor(currentActivityColor, 0);
    var title = document.createElement('span');
    title.className = 'activityRowName';
    title.textContent = t('Nouveau pôle');
    header.appendChild(dot);
    header.appendChild(title);
    row.appendChild(header);
    var fields = document.createElement('div');
    fields.className = 'catNewPoleFields';
    var nameIn = document.createElement('input');
    nameIn.type = 'text'; nameIn.maxLength = 40; nameIn.autocomplete = 'off';
    nameIn.placeholder = t('Nom du pôle');
    nameIn.enterKeyHint = 'next';
    var descIn = document.createElement('textarea');
    descIn.rows = 3; descIn.maxLength = 200; descIn.autocomplete = 'off';
    descIn.placeholder = t('Décrivez ce pôle en une ou deux phrases : à quoi il sert, quelles tâches il contient. Plus c’est précis, mieux Noèsis planifie pour vous.');
    descIn.enterKeyHint = 'send';
    var msg = document.createElement('p');
    msg.className = 'msg';
    var actions = document.createElement('div');
    actions.className = 'catNewPoleActions';
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'iconBtn'; cancel.textContent = t('Annuler');
    var add = document.createElement('button');
    add.type = 'button'; add.className = 'iconBtn btnBrique'; add.textContent = t('Ajouter');
    actions.appendChild(cancel);
    actions.appendChild(add);
    fields.appendChild(nameIn);
    fields.appendChild(descIn);
    fields.appendChild(msg);
    fields.appendChild(actions);
    row.appendChild(fields);
    group.appendChild(row);
    function submit() {
      if (add.disabled || !nameIn.value.trim()) return;
      add.disabled = true;
      msg.textContent = '';
      createActivityGoalsCategory(activityId, nameIn.value.trim(), descIn.value.trim(), function (m) { msg.textContent = m; })
        .then(function (ok) { if (ok) catCloseNewPole(); })
        .then(function () { add.disabled = false; });
    }
    add.addEventListener('mousedown', function (e) { e.preventDefault(); });
    add.addEventListener('click', submit);
    cancel.addEventListener('click', catCloseNewPole);
    nameIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); descIn.focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); catCloseNewPole(); }
    });
    descIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); catCloseNewPole(); }
    });
    catNewPoleRow = group;
    list.appendChild(group);
    nameIn.focus();
    if (group.scrollIntoView) group.scrollIntoView({ block: 'nearest' });
  }
  $('catAddPoleBtn').addEventListener('click', catOpenNewPole);

  // ----- Ligne de saisie d'un nouveau SECTEUR (dans son pôle, titre + description) -----
  var catNewSecteurState = null;   // { poleKey, name, desc } tant que la ligne est ouverte
  function catCloseNewSecteur() {
    catNewSecteurState = null;
    Array.prototype.forEach.call(document.querySelectorAll('.catNewSecteur'), function (el) {
      if (el.parentNode) el.parentNode.removeChild(el);
    });
  }
  function catBuildNewSecteurForm(activityId, pole) {
    var st = catNewSecteurState;
    var box = document.createElement('div');
    box.className = 'catNewSecteur catNewPole';
    var fields = document.createElement('div');
    fields.className = 'catNewPoleFields';
    var nameIn = document.createElement('input');
    nameIn.type = 'text'; nameIn.maxLength = 40; nameIn.autocomplete = 'off';
    nameIn.placeholder = t('Nom du secteur'); nameIn.enterKeyHint = 'next'; nameIn.value = st.name;
    var descIn = document.createElement('textarea');
    descIn.rows = 3; descIn.maxLength = 200; descIn.autocomplete = 'off';
    descIn.placeholder = t('Décrivez ce secteur en une ou deux phrases : à quoi il sert, quelles tâches il contient. Plus c’est précis, mieux Noèsis planifie pour vous.');
    descIn.enterKeyHint = 'send'; descIn.value = st.desc;
    var msg = document.createElement('p'); msg.className = 'msg';
    var actions = document.createElement('div'); actions.className = 'catNewPoleActions';
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'iconBtn'; cancel.textContent = t('Annuler');
    var add = document.createElement('button');
    add.type = 'button'; add.className = 'iconBtn btnBrique'; add.textContent = t('Ajouter');
    actions.appendChild(cancel); actions.appendChild(add);
    fields.appendChild(nameIn); fields.appendChild(descIn); fields.appendChild(msg); fields.appendChild(actions);
    box.appendChild(fields);
    // Au toucher d'un champ (clavier qui s'ouvre) : remonte la zone au-dessus du clavier.
    nameIn.addEventListener('input', function () { st.name = nameIn.value; });
    descIn.addEventListener('input', function () { st.desc = descIn.value; });
    function submit() {
      var label = nameIn.value.trim();
      if (add.disabled) return;
      if (!label) { msg.textContent = t('Nom de secteur requis.'); return; }
      add.disabled = true; msg.textContent = '';
      var description = descIn.value.trim();
      api('POST', '/api/activities/' + activityId + '/goals/categories/' + pole.key + '/secteurs', { label: label })
        .then(function (res) {
          var last = res && res.secteurs && res.secteurs[res.secteurs.length - 1];
          if (description && last && last.label === label && String(last.key).indexOf('tmp-') !== 0) {
            return api('PUT', '/api/activities/' + activityId + '/goals/categories/' + pole.key + '/secteurs/' + last.key, { label: last.label, description: description });
          }
        })
        .then(function () {
          activityGoalsCategoriesOpen[pole.key] = true;
          catNewSecteurState = null;
          activityGoalsCategoriesRefresh(activityId);
        })
        .catch(function (err) { msg.textContent = err.message; })
        .then(function () { add.disabled = false; });
    }
    add.addEventListener('mousedown', function (e) { e.preventDefault(); });
    add.addEventListener('click', submit);
    cancel.addEventListener('click', catCloseNewSecteur);
    nameIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); descIn.focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); catCloseNewSecteur(); }
    });
    descIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); catCloseNewSecteur(); }
    });
    return box;
  }

  function createPoleSecteur(activityId, poleKey, label) {
    if (!label) { catComposerError(t('Nom de secteur requis.')); return Promise.resolve(false); }
    return api('POST', '/api/activities/' + activityId + '/goals/categories/' + poleKey + '/secteurs', { label: label })
      .then(function (res) {
        activityGoalsCategoriesOpen[poleKey] = true;
        activityGoalsCategoriesRefresh(activityId);
        var last = res && res.secteurs && res.secteurs[res.secteurs.length - 1];
        if (last && last.label === label && String(last.key).indexOf('tmp-') !== 0) {
          catOpenEdit(activityId, { key: last.key, label: last.label, poleKey: poleKey, description: '' });
        }
        return true;
      })
      .catch(function (err) { catComposerError(err.message); return false; });
  }

  // ----- Zone d'écriture (ajout d'un pôle ou d'un secteur) -----
  function catSetComposerTarget(poleKey, focus) {
    catComposerPoleKey = poleKey || null;
    catSyncComposer();
    if (focus) { var input = $('activityGoalsCategoryAddInput'); if (input) input.focus(); }
  }

  function catSyncComposer() {
    var box = $('catComposer');
    if (!box) return;
    var addPoleBtn = $('catAddPoleBtn');
    if (addPoleBtn) addPoleBtn.classList.toggle('hidden', activityGoalsCategoriesEditMode || !catCanAll());
    if (addPoleBtn) {
      var poleFull = currentActivityGoalsCategories.length >= currentActivityGoalsMax;
      addPoleBtn.disabled = poleFull;
      addPoleBtn.classList.toggle('disabled', poleFull);
      addPoleBtn.title = poleFull ? t('Maximum {max} pôles par activité', { max: currentActivityGoalsMax }) : t('Ajouter un pôle');
    }
    if (activityGoalsCategoriesEditMode) { catCloseNewPole(); catCloseNewSecteur(); }
    var pole = null;
    if (catComposerPoleKey) {
      pole = currentActivityGoalsCategories.filter(function (c) { return c.key === catComposerPoleKey; })[0] || null;
      if (!pole && lastActivityGoalsCategoriesData) catComposerPoleKey = null;
    }
    // La zone d'écriture ne sert plus qu'à ajouter un SECTEUR (cible = un pôle) ;
    // l'ajout d'un pôle passe par la ligne de saisie inline (« + » de l'en-tête).
    box.classList.toggle('hidden', !(activityPageSection === 'sub' && !activityGoalsCategoriesEditMode && pole && catCan(pole.key) && !catNewPoleRow));
    $('catComposerTarget').classList.toggle('hidden', !pole);
    if (pole) $('catComposerTargetLabel').textContent = t('Secteur dans « {name} »', { name: pole.label });
    $('activityGoalsCategoryAddInput').placeholder = t(pole ? 'Nouveau secteur…' : 'Nouveau pôle…');
  }

  function catComposerSubmit() {
    var input = $('activityGoalsCategoryAddInput');
    var btn = $('catComposerAddBtn');
    var activityId = currentCommunityActivityId;
    var label = (input.value || '').trim();
    if (!activityId || !label || btn.disabled) return;
    btn.disabled = true;
    catComposerError('');
    var req = catComposerPoleKey
      ? createPoleSecteur(activityId, catComposerPoleKey, label)
      : Promise.resolve(false);
    req.then(function (ok) { if (ok) input.value = ''; }).then(function () { btn.disabled = false; });
  }

  $('catComposerAddBtn').addEventListener('mousedown', function (e) { e.preventDefault(); });
  $('catComposerAddBtn').addEventListener('click', catComposerSubmit);
  $('activityGoalsCategoryAddInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); catComposerSubmit(); }
  });
  $('catComposerTargetClear').addEventListener('click', function () { catSetComposerTarget(null, false); });

  // ----- Rendu -----
  function renderActivityGoalsCategoriesPanel(data, planningData) {
    lastActivityGoalsCategoriesData = data;
    lastActivityGoalsPlanningData = planningData;
    currentActivityGoalsCategories = data.categories || [];
    currentActivityGoalsMax = data.maxCategories || 5;
    currentActivityGoalsMaxSecteurs = data.maxSecteurs || 10;
    var list = $('activityGoalsCategoriesList');
    if (!list) return;
    var activityId = currentCommunityActivityId;
    var edit = activityGoalsCategoriesEditMode;

    list.innerHTML = '';
    list.className = 'activitiesList catList' + (edit ? ' editing' : '');

    if (edit && currentActivityGoalsCategories.length) {
      var bar = document.createElement('div');
      bar.className = 'activityEditBar';
      var hint = document.createElement('span');
      hint.className = 'meta';
      hint.textContent = t('Glissez pour réordonner, touchez le nom pour le modifier.');
      var done = document.createElement('button');
      done.type = 'button';
      done.className = 'iconBtn';
      done.textContent = t('Terminer');
      done.addEventListener('click', catExitEditMode);
      bar.appendChild(hint);
      bar.appendChild(done);
      list.appendChild(bar);
    }

    if (catNewPoleRow && !edit) list.appendChild(catNewPoleRow); else catNewPoleRow = null;
    currentActivityGoalsCategories.forEach(function (pole, index) {
      list.appendChild(buildCatGroup(activityId, pole, index, list, edit));
    });
    catSyncComposer();
  }


  // Structure (créer, modifier, retirer, réordonner) : responsables seulement (20 nov. 2026) ; un simple membre ne voit aucun de ces contrôles. Le serveur refuse de toute façon (403).
  function catManagedInfo() { return lastActivityGoalsCategoriesData && lastActivityGoalsCategoriesData.managed; }
  function catCanAll() { var m = catManagedInfo(); return !m || !!m.all; }
  function catCan(key) { var m = catManagedInfo(); return !m || !!m.all || (key != null && (m.keys || []).indexOf(String(key)) >= 0); }
  function catSmallButton(glyph, label, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    if (glyph === '✎') { b.className = 'historyRowIconBtn'; b.innerHTML = TMT.ui.editIcon(); }
    else { b.className = 'activityMergeBtn'; b.textContent = glyph; }
    b.setAttribute('aria-label', label);
    b.addEventListener('click', function (e) { e.stopPropagation(); onClick(); });
    return b;
  }

  function catNameInput(activityId, entity, poleKey) {
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'activityNameInput';
    input.maxLength = 40;
    input.value = entity.label;
    input.addEventListener('click', function (e) { e.stopPropagation(); });
    input.addEventListener('blur', function () { renameCategoryItem(activityId, entity, input, poleKey); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    return input;
  }

  // ----- Modification d'un pôle/secteur SUR PLACE (3 oct. 2026, demande d'Emilien) -----
  // La ligne se transforme en formulaire (titre + description, corbeille / Annuler / Enregistrer),
  // plus de fenêtre séparée. Clavier : au toucher d'un champ la zone est remontée au-dessus du
  // clavier (même technique que le formulaire « Nouveau secteur »), sans focus automatique.
  var catEditState = null; // { key, poleKey, label, description, name, desc }
  function catEditMatches(key, poleKey) {
    return !!catEditState && catEditState.key === key && (catEditState.poleKey || null) === (poleKey || null);
  }
  function catOpenEdit(activityId, o) {
    catCloseNewPole();
    catCloseNewSecteur();
    catEditState = { activityId: activityId, key: o.key, poleKey: o.poleKey || null, label: o.label, description: o.description || '', name: o.label, desc: o.description || '' };
    catRerender();
    window.requestAnimationFrame(function () {
      var f = document.querySelector('.catEditForm');
      if (f && f.scrollIntoView) f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }
  // ---------- Stratégie d'une catégorie (18 nov. 2026, décision d'Émilien) puis MODÈLE MODULABLE (19 nov. 2026) ----------
  // Ligne « Stratégie » de la fiche d'une catégorie (activité, pôle, secteur), PAR CATÉGORIE : elle se déroule sur place (R36) en SIX lignes de famille (Nature, Temps, Tâches, Objectifs, Personne, Ajustement) ;
  // chaque famille se déroule sur place et montre ses variables. Valeur de Noèsis (ou vide) en gris atténué ; valeur modifiée en violet clair avec un petit point ; « Revenir à la valeur de Noèsis » quand ce niveau l'a modifiée.
  // La ligne Ajustement porte le mode (Propose | Auto) et la liste des RÈGLES « signal, seuil, durée, action » : règles de Noèsis (désactivables, jamais supprimables) et règles « À moi » (croix rouge).
  // Seules les règles dont le moteur existe sont actives ; les autres sont enregistrées et dites « pas encore active ». L'héritage descend (activité -> pôle -> secteur), le niveau inférieur ne change jamais le supérieur.
  // ENREGISTREMENT : à chaque choix (comme avant ; un bouton du bas ne servirait qu'aux champs numériques et la fiche a déjà celui de la Répartition). Voir docs/ia/strategie-modele.md.
  // Composants existants : .activityEditRow, .cmpSepRow, .cmpSeg, .cmpChev (TMT.ui.chev), .cmpAdd (TMT.ui.addBtn), .cmpRemove, .objTimeRow, .toggleSwitch. Écriture : propriétaire et responsables de la catégorie (le serveur décide).
  function buildStrategieBlock(activityId, key, open, onChange) {
    var url = '/api/activities/' + activityId + '/strategie-categorie/' + (key || '_');
    var root = document.createElement('div'); root.className = 'catStrategie';
    var body = document.createElement('div'); body.className = 'catStrategieBody' + (open ? '' : ' hidden');
    var data = null, loading = false, openIds = {};
    if (!open) {
      var head = document.createElement('button'); head.type = 'button'; head.className = 'activityEditRow cmpSepRow'; // R22 : trait d'un bord à l'autre sous « Stratégie » (comme sous « Responsables ») ; aucun trait sous la dernière option
      var hl = document.createElement('span'); hl.textContent = t('Stratégie');
      var hc = TMT.ui.chev(false);
      head.appendChild(hl); head.appendChild(hc); root.appendChild(head);
      head.addEventListener('click', function () { var show = body.classList.toggle('hidden') === false; TMT.ui.setChev(hc, show); if (show && !data) load(); });
    }
    root.appendChild(body);
    function load() {
      if (loading) return; loading = true;
      api('GET', url).then(function (d) { data = d; paint(); }).catch(function (e) { body.textContent = e.message; }).then(function () { loading = false; });
    }
    function put(doc) { // doc : patch du document de stratégie de CETTE catégorie ; null efface (retour à la valeur du dessus ou de Noèsis)
      return api('PUT', url, { doc: doc }).then(function (d) { data = d; paint(); if (onChange) onChange(); }).catch(function (e) { var m = body.querySelector('.msg'); if (m) m.textContent = e.message; });
    }
    function patch(fam, field, v) { var f = {}, d = {}; f[field] = v; d[fam] = f; return put(d); }
    function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
    function val(fam, f) { var o = data.doc[fam]; return o ? o[f] : undefined; }
    function srcOf(fam, f) { return data.source[fam + '.' + f] || null; }
    function mod(fam, f) { return !!data.modifie[fam + '.' + f]; }
    function mine(fam, f) { return srcOf(fam, f) === 'propre'; }
    function valueSpan(text, modified) { return el('span', 'catStrategieV' + (modified ? ' modified' : ' inherited'), text == null || text === '' ? '—' : text); }
    function revert(onClick) { var b = el('button', 'linkBtn catRevert', t('Revenir à la valeur de Noèsis')); b.type = 'button'; b.addEventListener('click', onClick); return b; }
    // Une ligne qui se déroule sur place (R36) : libellé à gauche, résumé de la valeur + chevron à droite (R21) ; l'état ouvert survit au rafraîchissement.
    function fold(id, label, summary, build, cls) {
      var wrap = el('div', 'catStrategieL' + (cls ? ' ' + cls : ''));
      var row = el('button', 'activityEditRow cmpSepRow'); row.type = 'button';
      var l = typeof label === 'string' ? el('span', null, label) : label;
      var hc = TMT.ui.chev(!!openIds[id]);
      var right = el('span', 'catStrategieR'); if (summary) right.appendChild(summary); right.appendChild(hc);
      row.appendChild(l); row.appendChild(right); wrap.appendChild(row);
      var panel = el('div', 'catStrategieQ' + (openIds[id] ? '' : ' hidden')); build(panel); wrap.appendChild(panel);
      row.addEventListener('click', function () { var show = panel.classList.toggle('hidden') === false; openIds[id] = show; TMT.ui.setChev(hc, show); });
      return wrap;
    }
    var YN = [{ value: true, label: 'Oui' }, { value: false, label: 'Non' }];
    function optLabel(options, v) { var f = null; options.forEach(function (o) { if (o.value === v) f = o; }); return f ? t(f.label) : null; }
    // Variable à choix : bascule (3 options au plus) ou menu ; retoucher le choix du niveau l'efface.
    function choice(fam, f, label, options) {
      var cur = val(fam, f), m = mod(fam, f);
      return fold(fam + '.' + f, label, valueSpan(optLabel(options, cur), m && cur != null), function (panel) {
        var s;
        if (options.length > 3) {
          s = el('select'); s.disabled = !data.canEdit; s.setAttribute('aria-label', t(label));
          var o0 = el('option', null, '—'); o0.value = ''; s.appendChild(o0);
          options.forEach(function (o, i) { var e = el('option', null, t(o.label)); e.value = String(i); s.appendChild(e); });
          s.value = ''; options.forEach(function (o, i) { if (mine(fam, f) && o.value === cur) s.value = String(i); });
          s.addEventListener('change', function () { patch(fam, f, s.value === '' ? null : options[Number(s.value)].value); });
        } else {
          s = el('div', 'periodSwitch cmpSeg');
          options.forEach(function (o) {
            var b = el('button', 'periodBtn' + (mine(fam, f) && cur === o.value ? ' active' : ''), t(o.label)); b.type = 'button'; b.disabled = !data.canEdit;
            b.addEventListener('click', function () { patch(fam, f, mine(fam, f) && cur === o.value ? null : o.value); });
            s.appendChild(b);
          });
        }
        panel.appendChild(s);
        if (mine(fam, f) && data.canEdit) panel.appendChild(revert(function () { patch(fam, f, null); }));
      });
    }
    // Variable à plusieurs choix (jours, phases) : boutons à cocher dans une bascule.
    function multi(fam, f, label, options) {
      var cur = val(fam, f) || [], m = mod(fam, f);
      var txt = cur.length ? options.filter(function (o) { return cur.indexOf(o.value) >= 0; }).map(function (o) { return t(o.label); }).join(' ') : null;
      return fold(fam + '.' + f, label, valueSpan(txt, m && cur.length > 0), function (panel) {
        var s = el('div', 'periodSwitch cmpSeg');
        options.forEach(function (o) {
          var on = cur.indexOf(o.value) >= 0, b = el('button', 'periodBtn' + (on ? ' active' : ''), t(o.label)); b.type = 'button'; b.disabled = !data.canEdit;
          b.addEventListener('click', function () { var n = cur.filter(function (x) { return x !== o.value; }); if (!on) n.push(o.value); patch(fam, f, n.length ? n : null); });
          s.appendChild(b);
        });
        panel.appendChild(s);
        if (mine(fam, f) && data.canEdit) panel.appendChild(revert(function () { patch(fam, f, null); }));
      });
    }
    // Variable numérique ou texte : champ de la ligne « .objTimeRow » ; enregistrée quand on quitte le champ.
    function field(fam, f, label, unit, kind) {
      var cur = val(fam, f), m = mod(fam, f);
      return fold(fam + '.' + f, label, valueSpan(cur == null ? null : cur + (unit ? ' ' + unit : ''), m && cur != null), function (panel) {
        var r = el('div', 'objTimeRow'), l = el('span', null, t(label));
        var i = el('input'); i.type = 'text'; i.autocomplete = 'off'; i.disabled = !data.canEdit; i.setAttribute('aria-label', t(label));
        if (kind === 'text') i.maxLength = 300; else { i.inputMode = 'decimal'; i.maxLength = 6; i.className = 'objNumIn'; }
        i.value = mine(fam, f) && cur != null ? String(cur) : '';
        i.addEventListener('change', function () {
          var raw = i.value.trim(), v = raw === '' ? null : kind === 'text' ? raw : parseFloat(raw.replace(',', '.'));
          if (v !== null && kind !== 'text' && !isFinite(v)) { i.value = ''; return; }
          if (v !== null && kind === 'int') v = Math.round(v);
          patch(fam, f, v);
        });
        r.appendChild(l); r.appendChild(i); panel.appendChild(r);
        if (mine(fam, f) && data.canEdit) panel.appendChild(revert(function () { patch(fam, f, null); }));
      });
    }
    var SIG = { chrono_vs_prevu: 'Chrono contre prévu', planifie_vs_prevu: 'Tâches contre prévu', retard_periode: 'Retard de la période', surcharge_jour: 'Surcharge d’un jour', taches_en_retard: 'Tâches en retard', taches_reportees: 'Tâches reportées', regularite: 'Régularité', duree_reelle_vs_estimee: 'Durée réelle', objectif_atteint: 'Objectif non atteint', difficulte_declaree: 'Difficulté déclarée', objectif_modifie: 'Objectif modifié' };
    var ACT = { proposer_temps: 'Proposer le temps', reporter_suivante: 'Reporter à la suite', marquer: 'Marquer', proposer_taches: 'Proposer des tâches', proposer_reduction: 'Proposer moins', proposer_revision: 'Proposer une révision', avertir: 'Prévenir' };
    var UNIT = { '%': '%', n: '', j: 'j', sem: 'sem' };
    function menu(label, items, cur, labels, disabled, onPick) {
      var r = el('div', 'objTimeRow'), l = el('span', null, t(label)), s = el('select'); s.disabled = disabled; s.setAttribute('aria-label', t(label));
      items.forEach(function (id) { var o = el('option', null, t(labels[id] || id)); o.value = id; s.appendChild(o); }); s.value = cur;
      s.addEventListener('change', function () { onPick(s.value); }); r.appendChild(l); r.appendChild(s); return r;
    }
    function numRow(label, cur, unit, disabled, onPick) {
      var r = el('div', 'objTimeRow'), l = el('span', null, t(label)), i = el('input'); i.type = 'text'; i.inputMode = 'decimal'; i.maxLength = 5; i.autocomplete = 'off'; i.disabled = disabled; i.value = String(cur); i.setAttribute('aria-label', t(label));
      var u = el('span', 'catStrategieU', unit || ''); i.addEventListener('change', function () { var v = parseFloat(i.value.replace(',', '.')); if (!isFinite(v) || v < 0) { i.value = String(cur); return; } onPick(v); });
      var box = el('span', 'objHoursVal'); box.appendChild(i); if (unit) box.appendChild(u); r.appendChild(l); r.appendChild(box); return r;
    }
    function ruleFold(r) {
      var sg = data.signaux.filter(function (s) { return s.id === r.signal; })[0] || {}, unit = UNIT[sg.unite] || '';
      var title = el('span', 'catRuleTitle'); title.appendChild(el('span', null, t(SIG[r.signal] || r.signal) + ' → ' + t(ACT[r.action] || r.action)));
      if (r.pasActive) title.appendChild(el('small', null, t('pas encore active')));
      var sum = el('span', 'catRuleTag' + (r.actif ? '' : ' off'), r.origine === 'moi' ? t('À moi') : 'Noèsis');
      var w = fold('regle.' + r.id, title, sum, function (panel) {
        var ro = !data.canEdit, nr = r.origine === 'noesis';
        function pr(c, v) { var o = {}; o[c] = v; var q = {}; q[r.id] = o; return put({ ajustement: { regles: q } }); }
        panel.appendChild(menu('Si', Object.keys(SIG), r.signal, SIG, ro || nr, function (v) { pr('signal', v); }));
        panel.appendChild(numRow('dépasse', r.seuil, unit, ro, function (v) { pr('seuil', v); }));
        panel.appendChild(numRow('pendant (sem.)', r.duree, '', ro, function (v) { pr('duree', Math.round(v)); }));
        panel.appendChild(menu('alors', data.actions, r.action, ACT, ro || nr, function (v) { pr('action', v); }));
        var sr = el('div', 'objTimeRow'), sl = el('span', null, t('Active')), sw = el('label', 'toggleSwitch'), inp = el('input'); inp.type = 'checkbox'; inp.checked = r.actif; inp.disabled = ro; inp.setAttribute('role', 'switch'); inp.setAttribute('aria-label', t('Active'));
        inp.addEventListener('change', function () { pr('actif', inp.checked); }); sw.appendChild(inp); sw.appendChild(el('span', 'toggleSwitchTrack')); sr.appendChild(sl); sr.appendChild(sw); panel.appendChild(sr);
        if (r.pasActive) panel.appendChild(el('p', 'hint', t('Pas encore active : enregistrée seulement.')));
        if (nr && r.modifie && !ro) panel.appendChild(revert(function () { var q = {}; q[r.id] = null; put({ ajustement: { regles: q } }); }));
      }, 'catRule' + (r.origine === 'moi' ? ' catRuleMine' : ''));
      if (r.origine === 'moi' && data.canEdit) { var x = el('button', 'cmpRemove cmpRemove--corner'); x.type = 'button'; x.setAttribute('aria-label', t('Retirer')); x.addEventListener('click', function () { var q = {}; q[r.id] = null; put({ ajustement: { regles: q } }); }); w.appendChild(x); }
      return w;
    }
    function rulesFold() {
      var n = data.regles.length;
      return fold('regles', t('Règles'), valueSpan(String(n), data.regles.some(function (r) { return r.origine === 'moi' || r.modifie; })), function (panel) {
        data.regles.forEach(function (r) { panel.appendChild(ruleFold(r)); });
        if (data.canEdit && data.regles.filter(function (r) { return r.origine === 'moi'; }).length < 12) {
          var a = TMT.ui.addBtn(t('Ajouter une règle'), function () {
            var id = 'u_' + Math.random().toString(36).slice(2, 8), q = {}; q[id] = { signal: 'taches_reportees', seuil: 1, duree: 0, action: 'avertir', actif: true }; openIds['regle.' + id] = true; put({ ajustement: { regles: q } });
          });
          panel.appendChild(a);
        }
      });
    }
    function famille(id, label, summary, vars) {
      return fold('fam.' + id, t(label), summary, function (panel) { panel.classList.add('catStrategieF'); vars.forEach(function (v) { panel.appendChild(v); }); });
    }
    function sumOf(fam, f, options, unit) { var v = val(fam, f); var txt = options ? optLabel(options, v) : (v == null ? null : v + (unit ? ' ' + unit : '')); return valueSpan(txt, mod(fam, f) && v != null); }
    function paint() {
      body.textContent = '';
      var kind = val('nature', 'kind');
      var KIND = [{ value: 'projet', label: 'Construire' }, { value: 'progression', label: 'Progresser' }];
      var SENS = [{ value: 'monter', label: 'Monter' }, { value: 'descendre', label: 'Descendre' }, { value: 'maintenir', label: 'Maintenir' }];
      var RYT = [{ value: 'regulier', label: 'Régulier' }, { value: 'espaces', label: 'Par paliers' }, { value: 'libre', label: 'À mon rythme' }];
      var STR = [{ value: 'lineaire', label: 'Linéaire' }, { value: 'paliers', label: 'Par paliers' }, { value: 'libre', label: 'Libre' }];
      var nat = [choice('nature', 'kind', 'Construire ou progresser', KIND)];
      if (kind === 'progression') {
        nat.push(choice('nature', 'sens', 'Monter, descendre, maintenir', SENS));
        if (val('nature', 'sens')) {
          nat.push(choice('nature', 'famille', 'Ce qui progresse', data.familles.map(function (f) { return { value: f.id, label: f.label }; })));
          if (val('nature', 'famille')) { nat.push(choice('nature', 'rythme', 'Rythme', RYT)); nat.push(field('nature', 'unite', 'Unité', '', 'text')); nat.push(choice('nature', 'structure', 'Structure', STR)); }
        }
      } else if (kind === 'projet') nat.push(choice('nature', 'reformer', 'Réparer l’existant d’abord', YN));
      var DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(function (d, i) { return { value: i + 1, label: d }; });
      var PH = [{ value: 'reformer', label: 'Réformer' }, { value: 'developper', label: 'Développer' }, { value: 'maintenir', label: 'Maintenir' }];
      var DEC = [{ value: 'aucun', label: 'Aucun' }, { value: 'periodes', label: 'Périodes' }, { value: 'semaines', label: 'Semaines' }];
      var NIV = [{ value: 'debutant', label: 'Débutant' }, { value: 'intermediaire', label: 'Intermédiaire' }, { value: 'avance', label: 'Avancé' }];
      var MOD = [{ value: 'propose', label: 'Propose' }, { value: 'auto', label: 'Auto' }];
      var FRQ = [{ value: 'hebdo', label: 'Chaque semaine' }, { value: 'mensuel', label: 'Chaque mois' }, { value: 'periode', label: 'Chaque période' }];
      var modeFold = choice('ajustement', 'mode', 'Mode', MOD);
      if (val('ajustement', 'mode') === 'auto') modeFold.lastChild.appendChild(el('p', 'hint', t('Auto : pas encore actif, Noèsis propose toujours.')));
      body.appendChild(famille('nature', 'Nature', sumOf('nature', 'kind', KIND), nat));
      body.appendChild(famille('temps', 'Temps', sumOf('temps', 'heuresSemaine', null, 'h'), [field('temps', 'heuresSemaine', 'Heures par semaine', 'h', 'num'), multi('temps', 'jours', 'Jours', DAYS)]));
      body.appendChild(famille('taches', 'Tâches', sumOf('taches', 'parSemaine', null, '/sem'), [field('taches', 'parSemaine', 'Nombre par semaine', '', 'int'), field('taches', 'tailleMin', 'Taille (min)', 'min', 'int'), multi('taches', 'phases', 'Phases', PH), choice('taches', 'maintenance', 'Maintenance', YN)]));
      body.appendChild(famille('objectifs', 'Objectifs', sumOf('objectifs', 'decoupage', DEC), [choice('objectifs', 'decoupage', 'Découpage', DEC), field('objectifs', 'jalons', 'Jalons', '', 'int')]));
      body.appendChild(famille('personne', 'Personne', sumOf('personne', 'niveau', NIV), [choice('personne', 'niveau', 'Niveau', NIV), field('personne', 'dispoHeures', 'Disponibilités (h/sem)', 'h', 'num'), field('personne', 'contraintes', 'Contraintes', '', 'text')]));
      body.appendChild(famille('ajustement', 'Ajustement', sumOf('ajustement', 'mode', MOD), [modeFold, choice('ajustement', 'frequence', 'Révision', FRQ), field('ajustement', 'ampleurMaxPct', 'Ampleur max (%)', '%', 'int'), rulesFold()]));
      var msg = el('p', 'msg'); body.appendChild(msg);
    }
    // Clic en dehors : les lignes déroulées se referment ; l'écouteur disparaît avec le bloc (retiré du DOM).
    var wasIn = false;
    function outside(e) {
      if (!root.isConnected) { if (wasIn) document.removeEventListener('pointerdown', outside, true); return; }
      wasIn = true; if (root.contains(e.target)) return;
      var any = Object.keys(openIds).some(function (k) { return openIds[k]; });
      if (any) { openIds = {}; if (data) paint(); }
    }
    document.addEventListener('pointerdown', outside, true); // pointerdown et non click : sur iPhone un toucher sur une zone non cliquable ne produit pas de click
    if (open) load();
    return root;
  }
  // ---------- Répartition des tâches par membre (18 nov. 2026, décision d'Émilien) ----------
  // Ligne « Répartition des tâches » (19 nov. 2026 : tableau, enregistré par le bouton du bas de la fiche ; remplace aussi l'ancien « Part des tâches (%) », lu par le Bilan) JUSTE APRÈS la Stratégie, par catégorie (activité, pôle, secteur), seulement si l'activité a plusieurs membres : un pourcentage par membre (le total fait 100 %), héritage
  // du dessus si vide. Quand une part change, l'app PROPOSE d'ajuster les autres catégories : chaque ligne se valide ou se refuse (refus mémorisé) ; si c'est impossible, elle propose de changer la part du dessus
  // (aucun message d'erreur). Ces parts décident le responsable des tâches rangées. Composants existants : .activityEditRow, .cmpChev, .iconBtn ; seul le propriétaire modifie.
  function buildRepartitionBlock(activityId, key, open, onChange) {
    var url = '/api/activities/' + activityId + '/repartition/' + (key || '_');
    var root = document.createElement('div'); root.className = 'catStrategie hidden';
    var body = document.createElement('div'); body.className = 'catStrategieBody' + (open ? '' : ' hidden');
    var data = null, edit = {}, baseH = {}, prop = null;
    if (!open) {
      var head = document.createElement('button'); head.type = 'button'; head.className = 'activityEditRow';
      var hl = document.createElement('span'); hl.textContent = t('Répartition des tâches');
      var hc = TMT.ui.chev(false);
      head.appendChild(hl); head.appendChild(hc); root.appendChild(head);
      head.addEventListener('click', function () { var show = body.classList.toggle('hidden') === false; TMT.ui.setChev(hc, show); });
    }
    root.appendChild(body);
    // 19 nov. 2026 : TABLEAU SIMPLE de CETTE catégorie : nom | heures par semaine (modifiable) | pourcentage (calculé = heures / total, lecture seule) ; ligne Total. Les heures sont persistées côté serveur (category_shares.hours),
    // les pourcentages restent écrits dans la répartition existante. Plus de bouton « Enregistrer » propre au bloc : root.rep donne son état au bouton du bas de la fiche (R50, R35). Le niveau supérieur propose d'ajuster les niveaux
    // inférieurs (Accepter / Refuser) ; un niveau inférieur ne propose jamais de changer celui du dessus.
    function show(d) {
      data = d; edit = {}; baseH = {};
      var src = d.hours ? { m: d.hours, b: d.hours } : d.plannedHours ? { m: d.plannedHours, b: {} } : d.effectiveHours ? { m: d.effectiveHours, b: d.effectiveHours } : { m: {}, b: {} }; // propres, sinon temps prévu déjà saisi (pôle, à enregistrer), sinon hérités
      baseH = src.b; (d.membres || []).forEach(function (m) { var v = src.m[m.userId]; edit[m.userId] = v == null ? '' : String(v); });
      paint(); if (onChange) onChange();
    }
    function hrs(u) { var x = parseFloat(String(edit[u] == null ? '' : edit[u]).replace(',', '.')); return x > 0 ? Math.round(x * 10) / 10 : 0; }
    function totalH() { return data.membres.reduce(function (s, m) { return s + hrs(m.userId); }, 0); }
    function pcts() { // pour cent de chaque membre : calculés sur les heures (somme 100, plus grand reste) ; sans heures, les parts déjà posées (lecture seule)
      var T = totalH(), ids = data.membres.map(function (m) { return m.userId; }), o = {};
      if (T > 0) { var base = {}, rest = [], miss; ids.forEach(function (u) { var v = hrs(u) * 100 / T; base[u] = Math.floor(v); rest.push([u, v - base[u]]); }); miss = 100 - ids.reduce(function (s, u) { return s + base[u]; }, 0); rest.sort(function (a, b) { return b[1] - a[1]; }).forEach(function (r) { if (miss > 0) { base[r[0]]++; miss--; } }); return base; }
      var st = data.own || data.effective || {}; ids.forEach(function (u) { o[u] = st[u] == null ? null : st[u]; }); return o;
    }
    function names(o) { return data.membres.map(function (m) { return m.name + ' ' + (o[m.userId] || 0) + ' %'; }).join(' · '); }
    function changed() { if (!data || !data.canEdit) return false; return data.membres.some(function (m) { return hrs(m.userId) !== (baseH[m.userId] || 0); }); }
    function valid() { return !!data && totalH() > 0; }
    function err(m) { var e = body.querySelector('.msg'); if (e) e.textContent = m || ''; }
    function save(payload) {
      api('PUT', url, payload).then(function (d) { prop = d.proposition || null; show(d); }).catch(function (e) { err(e.message); });
    }
    function applyLines(lines, accept) {
      var p = accept ? { acceptees: lines.map(function (l) { return { key: l.key, apres: l.apres }; }) } : { refusees: lines.map(function (l) { return { key: l.key, apres: l.apres }; }) };
      api('POST', url + '/appliquer', p).then(function (d) {
        prop.lignes = (prop.lignes || []).filter(function (x) { return lines.indexOf(x) < 0; });
        show(d);
      }).catch(function (e) { err(e.message); });
    }
    function proposalLine(l, text) {
      var row = document.createElement('div'); row.className = 'catStrategieQ';
      var q = document.createElement('p'); q.className = 'hint'; q.textContent = text; row.appendChild(q);
      var a = document.createElement('button'); a.type = 'button'; a.className = 'cmpBtn'; a.textContent = t('Accepter');
      var r = document.createElement('button'); r.type = 'button'; r.className = 'cmpBtn cmpBtnIdle'; r.textContent = t('Refuser');
      a.addEventListener('click', function () { applyLines([l], true); }); r.addEventListener('click', function () { applyLines([l], false); });
      row.appendChild(a); row.appendChild(r); return row;
    }
    function paint() {
      body.textContent = '';
      if (!data.own && data.effective) { var hint = document.createElement('p'); hint.className = 'hint'; hint.textContent = t('Hérité'); body.appendChild(hint); }
      // Tableau standard (composant partagé .retTable de css/composants.css, le même que « Ajuste ton temps ») : membre | heures par semaine (on touche la valeur : le champ est discret, dans la cellule) | pourcentage calculé (lecture seule) ; Total en pied.
      var tH = document.createElement('b'), tP = document.createElement('b'), pc = {};
      function refresh() { var p = pcts(), s = 0, any = false; data.membres.forEach(function (m) { var n = pc[m.userId]; if (n) n.textContent = p[m.userId] == null ? '' : p[m.userId] + ' %'; if (p[m.userId] != null) { s += p[m.userId]; any = true; } }); var T = totalH(); tH.textContent = T > 0 ? TMT.ui.heures(Math.round(T * 60)) : ''; tP.textContent = any ? s + ' %' : ''; }
      function cell(tag, quiet, end, last) { var c = document.createElement(tag); c.className = 'retVal' + (end ? ' retVal--end' : '') + (quiet ? ' retValQuiet' : ''); return c; }
      var tb = document.createElement('div'); tb.className = 'retTable retTable--3';
      var hd = document.createElement('div'); hd.className = 'retTRow';
      [[t('Membre'), false], [t('h / sem.'), true], ['%', true]].forEach(function (x) { var c = cell('span', true, x[1]); c.textContent = x[0]; hd.appendChild(c); }); tb.appendChild(hd);
      data.membres.forEach(function (m) {
        var r = document.createElement('div'); r.className = 'retTRow';
        var nm = cell('span', false, false); nm.textContent = m.name;
        var v = cell('label', false, true);
        var i = document.createElement('input'); i.type = 'text'; i.className = 'retInput'; i.inputMode = 'decimal'; i.maxLength = 5; i.autocomplete = 'off'; i.value = edit[m.userId]; i.placeholder = '0'; i.disabled = !data.canEdit; i.setAttribute('aria-label', m.name + ' (h)'); i.setAttribute('data-u', m.userId);
        i.addEventListener('input', function () { edit[m.userId] = i.value; refresh(); if (onChange) onChange(); });
        var hu = document.createElement('span'); hu.textContent = ' h'; v.appendChild(i); v.appendChild(hu);
        var pp = cell('span', false, true); pp.classList.add('repPct'); pc[m.userId] = pp;
        r.appendChild(nm); r.appendChild(v); r.appendChild(pp); tb.appendChild(r);
      });
      var tr0 = document.createElement('div'); tr0.className = 'retTRow retTotal'; var tl = cell('b', false, false); tl.textContent = t('Total');
      var tv = cell('span', false, true); tv.appendChild(tH); var tpw = cell('span', false, true); tpw.classList.add('repPct'); tpw.appendChild(tP);
      tr0.appendChild(tl); tr0.appendChild(tv); tr0.appendChild(tpw); tb.appendChild(tr0); body.appendChild(tb); refresh();
      var msg = document.createElement('p'); msg.className = 'msg'; body.appendChild(msg);
      if (data.canEdit && data.own) { var rs = document.createElement('button'); rs.type = 'button'; rs.className = 'activityEditRow cmpSepRow'; rs.textContent = t('Reprendre celle du dessus'); rs.addEventListener('click', function () { save({ shares: null }); }); body.appendChild(rs); }
      if (prop && prop.lignes && prop.lignes.length) {
        var pt = document.createElement('p'); pt.className = 'hint'; pt.textContent = t('Pour garder le total, ajuster :'); body.appendChild(pt);
        prop.lignes.forEach(function (l) { body.appendChild(proposalLine(l, l.nom + ' : ' + names(l.avant) + ' → ' + names(l.apres))); });
      }
      root.classList.remove('hidden');
    }
    root.rep = {
      changed: changed, valid: valid,
      // Enregistre les heures modifiées (bouton du bas de la fiche) ; résout vrai si l'app propose d'ajuster des niveaux inférieurs (la fiche reste alors ouverte pour les valider ou les refuser).
      save: function () { var h = {}; data.membres.forEach(function (m) { h[m.userId] = hrs(m.userId); }); return api('PUT', url, { hours: h }).then(function (d) { prop = d.proposition || null; show(d); return !!(prop && prop.lignes && prop.lignes.length); }); }
    };
    api('GET', url).then(function (d) { if (d.multi) show(d); }).catch(function () { /* reste masquée */ });
    return root;
  }
  TMT.buildStrategieBlock = buildStrategieBlock; TMT.buildRepartitionBlock = buildRepartitionBlock; // 18 nov. 2026 : ces deux lignes vivent dans la fiche d'une catégorie (js/objectifs-creer.js), plus dans Réglages
  function catBuildEditForm(activityId) {
    var st = catEditState;
    var box = document.createElement('div');
    box.className = 'catEditForm catNewPole';
    var fields = document.createElement('div');
    fields.className = 'catNewPoleFields';
    var nameIn = document.createElement('input');
    nameIn.type = 'text'; nameIn.maxLength = 40; nameIn.autocomplete = 'off';
    nameIn.placeholder = t(st.poleKey ? 'Nom du secteur' : 'Nom du pôle'); nameIn.enterKeyHint = 'next'; nameIn.value = st.name;
    var descIn = document.createElement('textarea');
    descIn.rows = 3; descIn.maxLength = 200; descIn.autocomplete = 'off';
    descIn.placeholder = t(st.poleKey ? 'Décrivez ce secteur en une ou deux phrases : à quoi il sert, quelles tâches il contient. Plus c’est précis, mieux Noèsis planifie pour vous.' : 'Décrivez ce pôle en une ou deux phrases : à quoi il sert, quelles tâches il contient. Plus c’est précis, mieux Noèsis planifie pour vous.');
    descIn.enterKeyHint = 'send'; descIn.value = st.desc;
    var msg = document.createElement('p'); msg.className = 'msg';
    var actions = document.createElement('div'); actions.className = 'catNewPoleActions';
    var del = document.createElement('button');
    del.type = 'button'; del.className = 'cmpRemove'; // croix rouge standard en haut à droite (demande d'Émilien, 25 oct. 2026), plus de corbeille
    del.setAttribute('aria-label', t('Supprimer'));
    del.disabled = !st.poleKey && currentActivityGoalsCategories.length <= 1;
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'iconBtn'; cancel.textContent = t('Annuler');
    var save = document.createElement('button');
    save.type = 'button'; save.className = 'iconBtn btnBrique'; save.textContent = t('Enregistrer');
    actions.appendChild(cancel); actions.appendChild(save);
    fields.appendChild(nameIn); fields.appendChild(descIn);
    // Rendez-vous (7 déc. 2026) : les réglages se font dans le pop-up de l'activité (portée au choix), plus ici.
    fields.appendChild(msg); fields.appendChild(actions);
    box.appendChild(fields);
    box.appendChild(del);
    nameIn.addEventListener('input', function () { st.name = nameIn.value; });
    descIn.addEventListener('input', function () { st.desc = descIn.value; });
    function close() { catEditState = null; catRerender(); }
    function doSave() {
      if (save.disabled) return;
      var value = descIn.value.trim();
      var newLabel = nameIn.value.trim() || st.label;
      var textChanged = !(value === st.description && newLabel === st.label); 
      if (!textChanged) { close(); return; }
      save.disabled = true; msg.textContent = '';
      var url = '/api/activities/' + activityId + '/goals/categories/' + (st.poleKey ? st.poleKey + '/secteurs/' : '') + st.key;
      Promise.resolve()
        .then(function () { return textChanged ? api('PUT', url, { label: newLabel, description: value }) : null; })
        .then(function () { catEditState = null; activityGoalsCategoriesRefresh(activityId); })
        .catch(function (err) { msg.textContent = err.message; })
        .then(function () { save.disabled = false; });
    }
    save.addEventListener('mousedown', function (e) { e.preventDefault(); });
    save.addEventListener('click', doSave);
    cancel.addEventListener('click', close);
    del.addEventListener('click', function () {
      var o = { activityId: activityId, key: st.key, label: st.label, poleKey: st.poleKey };
      catEditState = null; catRerender();
      openCategoryRemoveModal(o);
    });
    nameIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); descIn.focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    descIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); doSave(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    return box;
  }

  function buildCatGroup(activityId, pole, index, list, edit) {
    var group = document.createElement('div');
    group.className = 'catGroup';
    group.dataset.categoryKey = pole.key;

    var row = document.createElement('div');
    row.className = 'activityRow catPole' + (edit ? ' editing' : '');
    var header = document.createElement('div');
    header.className = 'activityRowHeader';

    var dot = document.createElement('span');
    dot.className = 'dot';
    // Couleur AUTOMATIQUE : nuance de la couleur de l'activité selon la position.
    dot.style.background = TMT.poleColor(currentActivityColor, index);

    if (edit) {
      var handle = document.createElement('span');
      handle.className = 'activityDragHandle';
      handle.setAttribute('aria-label', t('Déplacer ce pôle'));
      handle.textContent = '≡';
      bindCatDrag(handle, group, {
        container: list, itemSel: '.catGroup',
        onDrop: function (ordered) {
          ordered.forEach(function (el) { list.appendChild(el); });
          reorderPoles(activityId, ordered.map(function (el) { return el.dataset.categoryKey; }));
        },
      });
      if (catCanAll()) header.appendChild(handle); // réordonner les pôles = propriétaire / responsable d'activité
      header.appendChild(dot);
      if (catCan(pole.key)) header.appendChild(catNameInput(activityId, pole, null));
      else { var plain = document.createElement('span'); plain.className = 'activityRowName'; plain.textContent = pole.label; header.appendChild(plain); }
      // 6 oct. 2026 (Emilien) : en mode déplacement (appui long), plus de croix à droite des pôles.
      row.appendChild(header);
      group.appendChild(row);
      group.appendChild(buildCatSecteurs(activityId, pole, true));
      return group;
    }

    var isOpen = !!activityGoalsCategoriesOpen[pole.key];
    if (catEditMatches(pole.key, null)) {
      row.appendChild(catBuildEditForm(activityId));
      group.appendChild(row);
      if (isOpen) group.appendChild(buildCatSecteurs(activityId, pole, false));
      return group;
    }
    var name = document.createElement('span');
    name.className = 'activityRowName';
    name.textContent = pole.label;
    var chevron = TMT.ui.chev(isOpen);
    header.appendChild(dot);
    header.appendChild(name);
    if (catCan(pole.key)) header.appendChild(catSmallButton('✎', t('Modifier la description'), function () {
      catOpenEdit(activityId, { key: pole.key, label: pole.label, poleKey: null, description: pole.description || '' });
    }));
    header.appendChild(chevron);
    header.classList.add('clickable');
    header.addEventListener('click', function () {
      activityGoalsCategoriesOpen[pole.key] = !activityGoalsCategoriesOpen[pole.key];
      catRerender();
    });
    if (catCan(pole.key)) bindCatLongPress(row);
    row.appendChild(header);
    if (pole.description) {
      var cap = document.createElement('p');
      cap.className = 'meta';
      cap.textContent = pole.description;
      row.appendChild(cap);
    }
    group.appendChild(row);
    group.appendChild(catMembersBlock(activityId, pole.key));
    if (isOpen) group.appendChild(buildCatSecteurs(activityId, pole, false));
    return group;
  }

  // Membres d'un pôle ou d'un secteur (19 nov. 2026) : seulement pour une activité partagée ; le bloc (js/membres-ui.js) se cache de lui-même si le serveur ne donne aucun droit à ce visiteur.
  var catPopupShared = false;
  function catMembersBlock(activityId, key) {
    var holder = document.createElement('div');
    if (catPopupShared && TMT.membres) holder.appendChild(TMT.membres.categoryBlock(activityId, key, function (m) { if (m) TMT.ui.confirm(m, { ok: "OK" }); }));
    return holder;
  }

  function buildCatSecteurs(activityId, pole, edit) {
    var wrap = document.createElement('div');
    wrap.className = 'catSecteurs';
    wrap.dataset.poleKey = pole.key;

    (pole.secteurs || []).forEach(function (s) {
      var row = document.createElement('div');
      row.className = 'catSecteurRow';
      row.dataset.secteurKey = s.key;
      if (catEditMatches(s.key, pole.key)) {
        row.appendChild(catBuildEditForm(activityId));
        wrap.appendChild(row);
        return;
      }
      var header = document.createElement('div');
      header.className = 'activityRowHeader';

      if (edit) {
        var handle = document.createElement('span');
        handle.className = 'activityDragHandle';
        handle.setAttribute('aria-label', t('Déplacer ce secteur'));
        handle.textContent = '≡';
        bindCatSecteurDrag(handle, row, {
          wrap: wrap,
          onReorder: function (keys) { reorderPoleSecteur(activityId, pole, keys); },
          onMoveTo: function (targetPoleKey, index) {
            movePoleSecteurToPole(activityId, pole.key, s.key, targetPoleKey, index)
              .catch(function (err) { catFailRefresh(activityId, err); });
          },
        });
        if (catCan(pole.key)) header.appendChild(handle);
        if (catCan(s.key)) header.appendChild(catNameInput(activityId, s, pole.key));
        else { var plainS = document.createElement('span'); plainS.className = 'activityRowName'; plainS.textContent = s.label; header.appendChild(plainS); }
        // 6 oct. 2026 (Emilien) : en mode déplacement, plus d'icône modifier à droite des secteurs.
        row.appendChild(header);
      } else {
        var name = document.createElement('span');
        name.className = 'activityRowName';
        name.textContent = s.label;
        header.appendChild(name);
        if (catCan(s.key)) header.appendChild(catSmallButton('✎', t('Modifier la description'), function () {
          catOpenEdit(activityId, { key: s.key, label: s.label, poleKey: pole.key, description: s.description || '' });
        }));
        row.appendChild(header);
        if (s.description) {
          var cap = document.createElement('p');
          cap.className = 'meta';
          cap.textContent = s.description;
          row.appendChild(cap);
        }
        if (catCan(pole.key) || catCan(s.key)) bindCatLongPress(row);
      }
      wrap.appendChild(row);
      if (!edit) wrap.appendChild(catMembersBlock(activityId, s.key));
    });

    if (!edit && catCan(pole.key)) {
      var add = TMT.ui.addBtn(t('Nouveau secteur'), null);
      if ((pole.secteurs || []).length >= currentActivityGoalsMaxSecteurs) {
        add.disabled = true;
        add.textContent = t('Maximum {max} secteurs par pôle', { max: currentActivityGoalsMaxSecteurs });
      }
      add.addEventListener('click', function () {
        if (add.disabled) return;
        // 1er oct. 2026 : même principe que « + » des pôles — ligne de saisie
        // (titre + description) créée DANS le pôle ; 2e appui = referme sans enregistrer.
        var wasHere = catNewSecteurState && catNewSecteurState.poleKey === pole.key;
        catCloseNewSecteur();
        if (wasHere) return;
        catNewSecteurState = { poleKey: pole.key, name: '', desc: '' };
        var form = catBuildNewSecteurForm(activityId, pole);
        wrap.insertBefore(form, add);
        // Pas de focus automatique : le clavier ne s'ouvre qu'au toucher d'un champ.
        if (form.scrollIntoView) form.scrollIntoView({ block: 'nearest' });
      });
      if (catNewSecteurState && catNewSecteurState.poleKey === pole.key) wrap.appendChild(catBuildNewSecteurForm(activityId, pole));
      wrap.appendChild(add);
    }
    return wrap;
  }

  // ----- Fenêtres (.communityMembersModal) -----
  // Suppression d'un pôle/secteur : confirmation unique « tout supprimer » (3 oct. 2026) ;
  // jamais window.confirm.
  function openCategoryRemoveModal(o) {
    var modal = $('categoryRemoveModal');
    if (!modal) return;
    var isPole = !o.poleKey;
    // Secteur contenant des tâches (19 oct. 2026) : choix explicite supprimer / déplacer / annuler.
    if (!isPole && o.taskCount === undefined) {
      api('GET', '/api/activities/' + o.activityId + '/goals/categories/' + o.key + '/removal-preview').then(function (r) {
        o.taskCount = (r && r.taskCount) || 0;
        if (o.taskCount > 0) openSecteurTasksChoiceModal(o); else openCategoryRemoveModal(o);
      }).catch(function () { o.taskCount = 0; openCategoryRemoveModal(o); });
      return;
    }
    var msg = $('categoryRemoveMsg');
    var delBtn = $('categoryRemoveDeleteTasksBtn');
    var keepBtn = $('categoryRemoveKeepTasksBtn');
    $('categoryRemoveTitle').textContent = t(isPole ? 'Supprimer le pôle « {name} » ?' : 'Supprimer le secteur « {name} » ?', { name: o.label });
    $('categoryRemoveText').textContent = t(isPole
      ? 'Êtes-vous sûr de vouloir supprimer le pôle ? Les secteurs affiliés ainsi que les tâches seront également supprimés.'
      : 'Êtes-vous sûr de vouloir supprimer le secteur ? Ses objectifs sont supprimés à partir de la période en cours (les périodes passées sont conservées) et ses tâches ouvertes passent aux autres secteurs.');
    msg.textContent = '';
    keepBtn.classList.add('hidden');
    delBtn.textContent = t('Supprimer');
    delBtn.classList.remove('hidden');
    delBtn.disabled = false;
    var assignBox = $('categoryRemoveAssign');
    if (!assignBox) {
      assignBox = document.createElement('div');
      assignBox.id = 'categoryRemoveAssign';
      $('categoryRemoveText').insertAdjacentElement('afterend', assignBox);
    }
    assignBox.innerHTML = '';
    var assignments = {};
    var selects = [];
    modal.classList.remove('hidden');

    function close() { modal.classList.add('hidden'); }
    function refreshDelState() {
      delBtn.disabled = selects.some(function (sel) { return !sel.value; });
    }
    // Secteur : redistribution des tâches ouvertes selon le mode de Noèsis
    // (autonome = automatique, partiel = proposition à valider, absence = choix libre).
    if (!isPole) {
      delBtn.disabled = true;
      api('GET', '/api/activities/' + o.activityId + '/goals/categories/' + o.poleKey + '/secteurs/' + o.key + '/redistribution').then(function (info) {
        var mode = info.mode;
        (info.tasks || []).forEach(function (tk) {
          if (info.proposals && info.proposals[tk.id]) assignments[tk.id] = info.proposals[tk.id];
        });
        if (mode !== 'autonome' && (info.tasks || []).length && (info.targets || []).length) {
          var cap = document.createElement('p');
          cap.className = 'meta';
          cap.textContent = mode === 'partiel' ? t('Noèsis propose où placer les tâches de ce secteur — validez ou changez.') : t('Choisissez où placer les tâches de ce secteur.');
          assignBox.appendChild(cap);
          info.tasks.forEach(function (tk) {
            var rowEl = document.createElement('label');
            rowEl.className = 'meta';
            rowEl.style.display = 'flex'; rowEl.style.gap = '8px'; rowEl.style.alignItems = 'center'; rowEl.style.margin = '6px 0';
            var nm = document.createElement('span'); nm.style.flex = '1'; nm.textContent = tk.name;
            var sel = document.createElement('select');
            if (mode === 'absence') { var ph = document.createElement('option'); ph.value = ''; ph.textContent = '—'; sel.appendChild(ph); }
            info.targets.forEach(function (tg) {
              var op = document.createElement('option'); op.value = tg.key; op.textContent = tg.label; sel.appendChild(op);
            });
            if (assignments[tk.id]) sel.value = assignments[tk.id];
            sel.addEventListener('change', function () { assignments[tk.id] = sel.value; refreshDelState(); });
            rowEl.appendChild(nm); rowEl.appendChild(sel);
            assignBox.appendChild(rowEl);
            selects.push(sel);
          });
        }
        refreshDelState();
      }).catch(function (err) { msg.textContent = err.message; });
    }
    delBtn.onclick = function () {
      delBtn.disabled = true;
      var p = isPole
        ? removeActivityGoalsCategory(o.key, 'delete')
        : removePoleSecteur(o.activityId, o.poleKey, o.key, null, assignments);
      p.then(close).catch(function (err) { msg.textContent = err.message; })
        .then(function () { delBtn.disabled = false; });
    };
    $('categoryRemoveClose').onclick = close;
    modal.onclick = function (e) { if (e.target === modal) close(); }; // clic hors fenêtre = croix
    $('categoryRemoveCancelBtn').onclick = close;
  }

  // Suppression d'un secteur qui contient des tâches : (1) supprimer aussi ses tâches (irréversible,
  // confirmation explicite), (2) les déplacer vers un autre secteur (même pôle ou autre pôle, liste
  // groupée par pôle), (3) annuler. Même fenêtre que les autres confirmations de suppression.
  function openSecteurTasksChoiceModal(o) {
    var n = o.taskCount;
    function nTasks() { return t(n > 1 ? '{n} tâches' : '{n} tâche', { n: n }); }
    // Gabarit de la fenêtre de confirmation existante (showCaptureConfirmModal, objectifs-page1.js).
    var overlay = document.createElement('div');
    overlay.className = 'goalTaskEditModal goalsCaptureConfirmModal goalsPlacementModal aiModeModal';
    var card = document.createElement('div');
    card.className = 'goalTaskEditCard cmpGlass';
    var header = document.createElement('div');
    header.className = 'goalTaskEditHeader';
    var title = document.createElement('p');
    title.className = 'sectionTitle';
    title.textContent = t('Supprimer le secteur « {name} » ?', { name: o.label });
    var closeBtn = TMT.ui.closeBtn(null, t('Fermer'));
    header.appendChild(title); header.appendChild(closeBtn);
    card.appendChild(header);
    var body = document.createElement('div');
    body.className = 'goalsPlacementScroll';
    card.appendChild(body);
    var actions = document.createElement('div');
    actions.className = 'goalsCaptureConfirmActions';
    card.appendChild(actions);
    function close() { overlay.remove(); }
    closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });

    function btn(label, brique, fn) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = brique ? 'iconBtn btnBrique' : 'iconBtn'; b.textContent = label;
      b.addEventListener('click', fn);
      actions.appendChild(b);
      return b;
    }
    function render(text, extra) {
      body.innerHTML = ''; actions.innerHTML = '';
      var box = document.createElement('div');
      box.className = 'goalsPlacementBox';
      var p = document.createElement('p'); p.textContent = text; box.appendChild(p);
      if (extra) box.appendChild(extra);
      var msg = document.createElement('p'); msg.className = 'msg'; box.appendChild(msg);
      body.appendChild(box);
      return msg;
    }
    function run(extra, b, msg) {
      b.disabled = true; msg.textContent = '';
      removePoleSecteur(o.activityId, o.poleKey, o.key, null, null, extra).then(close)
        .catch(function (err) { msg.textContent = err.message; b.disabled = false; });
    }
    function stepChoice() {
      render(t('Ce secteur contient {tasks}. Que faire de ces tâches ?', { tasks: nTasks() }));
      btn(t('Supprimer'), true, stepConfirmDelete);
      btn(t('Déplacer'), false, stepMove);
      btn(t('Annuler'), false, close);
    }
    function stepConfirmDelete() {
      var msg = render(t('Le secteur et ses {tasks} seront supprimés définitivement. Cette action est irréversible.', { tasks: nTasks() }));
      var ok = btn(t('Confirmer'), true, function () { run({ mode: 'delete' }, ok, msg); });
      btn(t('Annuler'), false, close);
    }
    function stepMove() {
      // Sélecteur pôle › secteur de l'app (menu flottant groupé par pôle, comme « Où » de la capture).
      var sel = document.createElement('select');
      currentActivityGoalsCategories.forEach(function (pole) {
        var list = (pole.secteurs || []).filter(function (s) { return s.key !== o.key; });
        if (!list.length) return;
        var grp = document.createElement('optgroup'); grp.label = pole.label;
        list.forEach(function (s) { var op = document.createElement('option'); op.value = s.key; op.textContent = s.label; grp.appendChild(op); });
        sel.appendChild(grp);
      });
      var field = document.createElement('label'); field.className = 'goalsPlacementField';
      var cap = document.createElement('span'); cap.className = 'meta'; cap.textContent = t('Où');
      var wrap = document.createElement('div'); wrap.className = 'goalsPlacementWhere';
      wrap.appendChild(sel); field.appendChild(cap); field.appendChild(wrap);
      var msg = render(t('Choisissez le secteur qui recevra les {tasks}.', { tasks: nTasks() }), field);
      if (TMT.floatingWhereMenu) TMT.floatingWhereMenu(sel);
      var ok = btn(t('Confirmer'), true, function () { run({ mode: 'move', target: sel.value }, ok, msg); });
      if (!sel.options.length) { ok.disabled = true; msg.textContent = t('Aucun autre secteur disponible.'); }
      btn(t('Annuler'), false, close);
    }
    stepChoice();
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }

  // Confirmation de suppression générique (même fenêtre que le retrait d'un pôle/secteur) :
  // o = { title, text, onConfirm() -> Promise }.
  TMT.confirmDelete = function (o) {
    var modal = $('categoryRemoveModal');
    if (!modal) { o.onConfirm(); return; }
    var msg = $('categoryRemoveMsg'), delBtn = $('categoryRemoveDeleteTasksBtn'), keepBtn = $('categoryRemoveKeepTasksBtn');
    $('categoryRemoveTitle').textContent = o.title;
    $('categoryRemoveText').textContent = o.text;
    var assignBox = $('categoryRemoveAssign');
    if (assignBox) assignBox.innerHTML = '';
    msg.textContent = '';
    keepBtn.classList.add('hidden');
    delBtn.textContent = o.confirmLabel || t('Supprimer');
    delBtn.classList.remove('hidden');
    delBtn.disabled = false;
    modal.style.zIndex = '500';
    modal.classList.remove('hidden');
    function close() { modal.classList.add('hidden'); modal.style.zIndex = ''; }
    delBtn.onclick = function () {
      delBtn.disabled = true;
      Promise.resolve(o.onConfirm()).then(close).catch(function (err) { msg.textContent = err && err.message ? err.message : ''; })
        .then(function () { delBtn.disabled = false; });
    };
    $('categoryRemoveClose').onclick = close;
    modal.onclick = function (e) { if (e.target === modal) close(); }; // clic hors fenêtre = croix
    $('categoryRemoveCancelBtn').onclick = close;
  };

  // Plafonds de temps facultatifs (7 oct. 2026) : moyenne historique + max/jour et max/semaine.
  // Feuille flottante de choix d'une durée (heures 0-99 + minutes par 5), style
  // sélecteur d'heure iOS : deux roues scroll-snap. opts : { title, minutes, onDone(min) }.
  // « Réinitialiser » = 0:00 ; ✓ valide ; ✕ ou toucher dehors ferme sans changer. opts.minuteStep (facultatif, défaut 5) : pas de la roue des minutes ; opts.maxHours (facultatif, défaut 99) : plafond des heures ; à ce plafond les minutes valent 0 (ex. 168 h = les heures d'une semaine).
  function openDurationPicker(opts) {
    var maxH = Number(opts.maxHours) > 0 ? Math.floor(Number(opts.maxHours)) : 99, maxMin = maxH === 99 ? 99 * 60 + 59 : maxH * 60;
    var ROW = 44, init = Math.max(0, Math.min(maxMin, Number(opts.minutes) || 0));
    var ov = document.createElement('div'); ov.className = 'durPickerOverlay';
    var sheet = document.createElement('div'); sheet.className = 'durPickerSheet cmpGlass';
    sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', t(opts.title || 'Cible'));
    function close() { document.removeEventListener('keydown', onKey); ov.remove(); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    var head = document.createElement('div'); head.className = 'durPickerHead';
    var ttl = document.createElement('span'); ttl.textContent = t(opts.title || 'Cible');
    var x = document.createElement('button'); x.type = 'button'; x.className = 'cmpClose'; x.textContent = '✕'; x.setAttribute('aria-label', t('Fermer'));
    x.addEventListener('click', close);
    head.appendChild(ttl); head.appendChild(x);
    var wheels = document.createElement('div'); wheels.className = 'durPickerWheels';
    var band = document.createElement('div'); band.className = 'durPickerBand'; wheels.appendChild(band);
    function wheel(values, sel, label, unit) {
      var col = document.createElement('div'); col.className = 'durPickerCol';
      var sc = document.createElement('div'); sc.className = 'durPickerScroll'; sc.setAttribute('aria-label', label);
      values.forEach(function (v) {
        var it = document.createElement('div'); it.className = 'durPickerItem'; it.textContent = (unit === 'm' && v < 10 ? '0' : '') + v;
        it.addEventListener('click', function () { sc.scrollTo({ top: values.indexOf(v) * ROW, behavior: 'smooth' }); });
        sc.appendChild(it);
      });
      var lab = document.createElement('span'); lab.className = 'durPickerUnit'; lab.textContent = label;
      col.appendChild(sc); col.appendChild(lab); wheels.appendChild(col);
      var idx = Math.max(0, values.indexOf(sel));
      setTimeout(function () { sc.scrollTop = idx * ROW; }, 0);
      return { get: function () { return values[Math.max(0, Math.min(values.length - 1, Math.round(sc.scrollTop / ROW)))]; }, set: function (v) { sc.scrollTo({ top: Math.max(0, values.indexOf(v)) * ROW, behavior: 'smooth' }); } };
    }
    var hours = []; for (var h = 0; h <= maxH; h++) hours.push(h);
    var mins = []; var step = [5, 10, 15, 20, 30].indexOf(Number(opts.minuteStep)) >= 0 ? Number(opts.minuteStep) : 5; for (var m = 0; m < 60; m += step) mins.push(m);
    var curMin = init % 60; if (mins.indexOf(curMin) < 0) { mins.push(curMin); mins.sort(function (p, q) { return p - q; }); }
    var hW = wheel(hours, Math.floor(init / 60), t('Heures'), 'h');
    var mW = wheel(mins, curMin, t('Minutes'), 'm');
    var bar = document.createElement('div'); bar.className = 'durPickerBar';
    var reset = document.createElement('button'); reset.type = 'button'; reset.className = 'durPickerReset'; reset.textContent = t('Réinitialiser');
    reset.addEventListener('click', function () { hW.set(0); mW.set(0); setTimeout(function () { opts.onDone(0); close(); }, 0); });
    var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'durPickerOk'; ok.textContent = '✓'; ok.setAttribute('aria-label', t('Valider'));
    ok.addEventListener('click', function () { var v = Math.min(maxMin, hW.get() * 60 + mW.get()); close(); opts.onDone(v); });
    bar.appendChild(reset); bar.appendChild(ok);
    sheet.appendChild(head); sheet.appendChild(wheels); sheet.appendChild(bar);
    ov.appendChild(sheet); document.body.appendChild(ov);
    return { close: close };
  }
  TMT.openDurationPicker = openDurationPicker;
  // « Déplacer vers… » : change un secteur de pôle (PUT …/secteurs/:key/move, qui
  // garde la clé du secteur, donc son historique et ses tâches). Ajouté en fin de
  // liste du pôle cible.
  function openCategoryMoveModal(o) {
    var modal = $('categoryMoveModal');
    if (!modal) return;
    var box = $('categoryMoveList');
    var msg = $('categoryMoveMsg');
    $('categoryMoveTitle').textContent = t('Déplacer « {name} » vers…', { name: o.secteur.label });
    msg.textContent = '';
    box.innerHTML = '';
    modal.classList.remove('hidden');
    function close() { modal.classList.add('hidden'); }
    currentActivityGoalsCategories.forEach(function (pole, index) {
      if (pole.key === o.pole.key) return;
      var row = document.createElement('div');
      row.className = 'activityRow';
      var header = document.createElement('div');
      header.className = 'activityRowHeader clickable';
      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = TMT.poleColor(currentActivityColor, index);
      var name = document.createElement('span');
      name.className = 'activityRowName';
      name.textContent = pole.label;
      header.appendChild(dot);
      header.appendChild(name);
      header.addEventListener('click', function () {
        msg.textContent = '';
        movePoleSecteurToPole(o.activityId, o.pole.key, o.secteur.key, pole.key, (pole.secteurs || []).length)
          .then(close)
          .catch(function (err) { msg.textContent = err.message; });
      });
      row.appendChild(header);
      box.appendChild(row);
    });
    $('categoryMoveClose').onclick = close;
    modal.onclick = function (e) { if (e.target === modal) close(); }; // clic hors fenêtre = croix
  }

  // Clic sur le fond noir, hors de la carte : referme, comme la page de visite
  // d'un profil. Le test sur e.target évite de refermer quand le clic vient
  // d'un élément intérieur qui a laissé remonter l'événement.
  $('activityPage').addEventListener('click', function (e) {
    if (e.target === $('activityPage')) closeActivityPage();
  });

  document.querySelectorAll('#activityPageSectionSwitch .periodBtn').forEach(function (b) {
    b.addEventListener('click', function () { setActivityPageSection(b.dataset.section); });
  });

  // ===================== OBJECTIFS (planning annuel) =====================
  // Chantier 1 de la feuille de route produit (12 septembre 2026), voir
  // server/lib/goals.js pour toute la logique serveur et les règles cadrées
  // avec Emilien. Deux principes qui gouvernent tout ce qui suit :
  //   1. Propre à CETTE activité (partagée ou solo) — chargé/affiché sans
  //      condition de partage ni de sous-projets, contrairement aux sections
  //      Statistiques/Discussion ci-dessus (voir setActivityPageSection).
  //   2. Les 3 objectifs hebdomadaires sont TOUJOURS saisis par l'utilisateur
  //      lui-même : ce fichier n'écrit jamais leur texte à sa place, il ne
  //      fait qu'afficher une estimation de TEMPS suggérée pour un texte déjà
  //      écrit (voir formatEstimateHint) — jamais le contenu de l'objectif.

  TMT.currentGoalsPlanning = null;

  TMT.currentGoalsViewPeriodNumber = null;

  // Objectifs est devenu son propre volet le 13 septembre 2026 (n'est plus
  // une section de la page d'activité) : il a donc besoin de savoir
  // lui-même QUELLE activité regarder, une à la fois, indépendamment de
  // currentCommunityActivityId (qui reste celle ouverte dans la page
  // d'activité, potentiellement différente ou vide). TMT.currentGoalsActivityIndex
  // indexe dans activitiesCache, la même liste et le même ordre que l'onglet
  // Activité — voir openGoalsForActivity()/loadGoalsTab() plus bas.
  TMT.currentGoalsActivityId = '';

  TMT.currentGoalsActivityIndex = 0;

  TMT.currentGoalsActivityIsShared = false;

  // 16 septembre 2026 (8e passage) : couleur de L'ACTIVITÉ affichée, posée
  // par openGoalsForActivity() — source de base pour les nuances
  // automatiques des badges de catégorie (TMT.poleColor(), voir
  // renderGoalsGridHead()/renderGoalsGrid() plus bas, couleur 100%
  // automatique, plus aucune couleur choisie/stockée par catégorie).
  TMT.currentGoalsActivityColor = '';


  // 14 septembre 2026 (second passage, demande d'Emilien) : 3 plannings
  // indépendants par activité — un par catégorie fixe, les 3 sous-catégories
  // identifiées pour structurer une entreprise (reprises du concept CRM
  // historique, voir server/lib/goals.js).
  //
  // Troisième passage, même jour (« je souhaite qu'il y ait 3 arbres
  // visibles [...] que l'on puisse les comparer ») : la page 1 ne bascule
  // plus d'une catégorie à l'autre par onglet — les 3 sont TOUJOURS TOUTES
  // LES TROIS chargées ensemble dans TMT.currentGoalsAllPlannings (un seul appel
  // à /goals/all, voir reloadGoalsAll() plus bas) et affichées côte à côte
  // dans une grille (renderGoalsGrid()). TMT.currentGoalsCategory ne désigne
  // plus « la catégorie affichée sur la page 1 » mais « la catégorie
  // actuellement ouverte sur la PAGE 2 » (détail d'une période précise,
  // choisie en cliquant une cellule de la grille — voir openGoalsDetail()) ;
  // TMT.currentGoalsPlanning reste le planning de CETTE seule catégorie, pour
  // tout ce que la page 2 affiche/édite (inchangé). (La vue "Répartition"
  // qui bascule ensuite mentionnée ici a depuis été retirée entièrement —
  // voir le commentaire juste en dessous, 7e passage.)
  TMT.GOALS_CATEGORIES = ['entreprise', 'communaute', 'produit'];

  TMT.GOALS_CATEGORY_LABELS = { entreprise: 'Entreprise', communaute: 'Communauté', produit: 'Produit' };

  TMT.currentGoalsCategory = 'entreprise';

  TMT.currentGoalsAllPlannings = null;


  // 21 septembre 2026 (« Secteurs dans l'arbre périodique », demande
  // explicite d'Emilien : « On ne change pas l'arbre. Cependant, les
  // secteurs deviennent les pôles. Et les pôles, on les insère comme des
  // boutons au-dessus des secteurs et en dessous du nom de l'activité. ») —
  // pôle actuellement sélectionné pour la barre de boutons/la grille (repli
  // sur le premier pôle réel à chaque (re)chargement, voir reloadGoalsAll()
  // plus bas), et colonnes de la grille pour CE pôle (ses secteurs actifs,
  // ou lui-même en repli s'il n'en a aucun — GET .../goals/all-for-pole,
  // server/routes/goals.js, goals.gridColumnsForPole côté serveur). Tant
  // qu'aucun pôle réel n'existe encore, ces deux variables restent vides/
  // nulles et la grille continue d'afficher les pôles eux-mêmes, strictement
  // comme avant ce chantier (voir goalsPoles()/activeGoalsCategories() juste
  // en dessous).
  TMT.currentGoalsSelectedPoleKey = '';

  TMT.currentGoalsGridColumns = null;

  TMT.currentGoalsMaxSecteurs = 10;

  // 26 septembre 2026 (page 2, point d) : rang du pôle actuellement affiché
  // dans goalsPoles() — même rôle que TMT.currentGoalsActivityIndex mais pour le
  // balayage/les flèches de #goalsActivityHeader, qui naviguent désormais
  // les pôles plutôt que les activités. Tenu à jour par
  // renderGoalsPoleSwitcher() (repli sur l'index du pôle sélectionné) et par
  // openGoalsForPole() (navigation circulaire, mêmes règles que
  // openGoalsForActivity()).
  TMT.currentGoalsPoleIndex = 0;

  // ⚠️ 26 septembre 2026 : currentGoalsPoleDropdownOpen/goalsPoleDropdownDocClickHandler
  // (menu déroulant de pôles, 21 septembre 2026) retirées — le sélecteur de
  // pôle est désormais intégré au cadre d'en-tête (renderGoalsPoleSwitcher()/
  // openGoalsForPole() plus bas), plus de menu déroulant à ouvrir/fermer.

  // 15 septembre 2026 (7e passage, discussion Objectifs — B, cadré avec
  // Emilien par AskUserQuestion : catégories personnalisables par activité) :
  // TMT.GOALS_CATEGORIES/TMT.GOALS_CATEGORY_LABELS restent le REPLI pour une
  // activité qui n'a jamais activé la personnalisation (3 catégories fixes
  // historiques) — activeGoalsCategories() est désormais la source unique
  // pour tout rendu (grille, en-tête, page 2), qu'elle renvoie ces 3-ci ou
  // les 1 à 5 catégories personnalisées de l'activité en cours
  // (TMT.currentGoalsAllPlannings.categories, posé par reloadGoalsAll() à partir
  // de GET .../goals/all). currentGoalsView/renderGoalsViewToggle()/
  // renderGoalsDistribution() (vue "Répartition") sont retirés entièrement
  // (demande d'Emilien : « un seul mode : la grille (arbre) »).
  // Liste des PÔLES actifs de l'activité affichée (repli sur les 3
  // catégories fixes historiques si l'activité n'a jamais activé la
  // personnalisation) — c'était le corps entier d'activeGoalsCategories()
  // avant ce chantier ; conservée à l'identique pour la nouvelle barre de
  // boutons de pôles (renderGoalsPoleDropdown() plus bas) et comme source de
  // repli quand aucun pôle réel n'existe encore (voir activeGoalsCategories()
  // juste en dessous).
  function goalsPoles() {
    if (TMT.currentGoalsAllPlannings && TMT.currentGoalsAllPlannings.categories) return TMT.currentGoalsAllPlannings.categories;
    return TMT.GOALS_CATEGORIES.map(function (k) { return { key: k, label: TMT.GOALS_CATEGORY_LABELS[k], color: null, custom: false }; });
  }

  window.TMT.goalsPoles = goalsPoles;


  // 21 septembre 2026 (« Secteurs dans l'arbre périodique ») : SEULE la
  // SOURCE de données change ici — renderGoalsGridHead()/renderGoalsGrid()
  // (plus bas) restent identiques à avant ce chantier, demande explicite
  // d'Emilien (« on ne change pas l'arbre »). Une fois un pôle réel
  // sélectionné et ses colonnes chargées (TMT.currentGoalsGridColumns, posé par
  // reloadGoalsGridForPole() plus bas), la grille affiche les SECTEURS de ce
  // pôle (ou le pôle lui-même en repli s'il n'a aucun secteur) au lieu des
  // pôles eux-mêmes. Tant que ça n'a jamais été le cas (aucun pôle réel,
  // TMT.currentGoalsGridColumns encore vide/nul), repli strictement inchangé sur
  // goalsPoles() ci-dessus — comportement identique à l'ancienne
  // activeGoalsCategories() pour toute activité non personnalisée.
  function activeGoalsCategories() {
    if (TMT.currentGoalsGridColumns && TMT.currentGoalsGridColumns.length) return TMT.currentGoalsGridColumns;
    return goalsPoles();
  }

  window.TMT.activeGoalsCategories = activeGoalsCategories;


  function goalPeriodByNumber(data, n) {
    var periods = (data && data.periods) || [];
    for (var i = 0; i < periods.length; i++) {
      if (periods[i].periodNumber === n) return periods[i];
    }
    return null;
  }

  window.TMT.goalPeriodByNumber = goalPeriodByNumber;


  function formatGoalPeriodDates(start, end) {
    return subProjectDueLabel(start) + ' – ' + subProjectDueLabel(end);
  }

  window.TMT.formatGoalPeriodDates = formatGoalPeriodDates;


  // Même piège de fuseau que subProjectDueLabel() plus bas : 'T00:00:00'
  // force une lecture en heure LOCALE plutôt qu'UTC.
  function calendarDayLabel(isoDay) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDay || ''))) return '';
    var d = new Date(isoDay + 'T00:00:00');
    return d.toLocaleDateString(dateLocale(), { weekday: 'short', day: '2-digit', month: '2-digit' });
  }

  window.TMT.calendarDayLabel = calendarDayLabel;


  // ===================== OBJECTIFS — chargement des 3 catégories =====================
  // 14 septembre 2026 (troisième passage, demande d'Emilien) : remplace
  // loadActivityGoals()/loadGoalsDistribution() — la grille de la page 1 a
  // désormais besoin des 3 catégories À LA FOIS (comparaison côte à côte),
  // exactement comme la vue Répartition en avait déjà besoin ; un seul appel
  // à /goals/all sert donc maintenant les DEUX vues de la page 1 ET, si elle
  // est ouverte, la page 2 (détail d'une seule catégorie, TMT.currentGoalsCategory)
  // — plus besoin de l'ancien GET /goals?category= séparé.
  // Page 2 (détail) : ne se rafraîchit que si elle est ouverte, pour la
  // seule catégorie qu'elle affiche (TMT.currentGoalsCategory, pôle OU secteur
  // depuis le 21 septembre 2026) — même garde-fou qu'avant (ne pas
  // recalculer ce qu'on ne regarde pas). Factorisée hors de reloadGoalsAll()
  // pour être appelée aussi depuis reloadGoalsGridForPole() ci-dessous (page
  // 2 ouverte sur un secteur, dont le planning n'arrive que par CET appel-
  // ci, pas par /goals/all).
  function refreshGoalsDetailPageIfOpen() {
    var byCategory = (TMT.currentGoalsAllPlannings && TMT.currentGoalsAllPlannings.byCategory) || {};
    var detailPlanning = byCategory[TMT.currentGoalsCategory];
    if (!detailPlanning) return;
    TMT.currentGoalsPlanning = detailPlanning;
    if (TMT.currentGoalsViewPeriodNumber == null || !goalPeriodByNumber(detailPlanning, TMT.currentGoalsViewPeriodNumber)) {
      TMT.currentGoalsViewPeriodNumber = detailPlanning.currentPeriodNumber;
    }
  }


  function reloadGoalsAll() {
    var activityId = TMT.currentGoalsActivityId;
    if (!activityId) return Promise.resolve();
    return api('GET', '/api/activities/' + activityId + '/goals/all').then(function (data) {
      // Garde-fou : l'activité affichée peut avoir changé (balayage) pendant
      // que cette requête était en vol — une réponse en retard ne doit
      // jamais écraser ce qui est déjà affiché (même principe que
      // loadActivityDetail() ailleurs).
      if (activityId !== TMT.currentGoalsActivityId) return;
      TMT.currentGoalsAllPlannings = data;
      if (TMT.updateGoalsNoPoleState) TMT.updateGoalsNoPoleState(!(data.categories && data.categories.length));

      // 21 septembre 2026 (« Secteurs dans l'arbre périodique ») : dès qu'un
      // premier pôle RÉEL existe (personnalisation activée), la grille
      // affiche désormais ses secteurs plutôt que les pôles eux-mêmes — voir
      // activeGoalsCategories()/reloadGoalsGridForPole(). Tant qu'aucun pôle
      // réel n'existe (activité jamais personnalisée), comportement
      // STRICTEMENT inchangé : la barre de boutons de pôles reste masquée et
      // la grille affiche directement goalsPoles() (repli d'
      // activeGoalsCategories()), exactement comme avant ce chantier.
      var poles = goalsPoles();
      if (!TMT.goalsHasNoRealCategory(poles)) {
        var stillValid = poles.some(function (p) { return p.key === TMT.currentGoalsSelectedPoleKey; });
        if (!stillValid) TMT.currentGoalsSelectedPoleKey = poles[0].key;
        TMT.renderGoalsPoleSwitcher();
        return reloadGoalsGridForPole(TMT.currentGoalsSelectedPoleKey);
      }

      TMT.currentGoalsSelectedPoleKey = '';
      TMT.currentGoalsGridColumns = null;
      TMT.renderGoalsPoleSwitcher();

      // Page 1, vue grille (seul mode désormais) : toujours à jour, l'en-tête
      // de colonnes puis les cellules, pour les catégories actives.
      TMT.renderGoalsGridHead();
      TMT.renderGoalsGrid();
      refreshGoalsDetailPageIfOpen();
    }).catch(function (err) {
      var msg = $('activityGoalsMsg');
      if (msg) msg.textContent = err.message;
    });
  }

  window.TMT.reloadGoalsAll = reloadGoalsAll;


  // 21 septembre 2026 (« Secteurs dans l'arbre périodique ») : charge les
  // colonnes de la grille pour UN SEUL pôle (GET .../goals/all-for-pole,
  // server/routes/goals.js) — ses secteurs actifs, ou lui-même en repli s'il
  // n'en a aucun (goals.gridColumnsForPole, serveur). Fusionne les plannings
  // reçus dans TMT.currentGoalsAllPlannings.byCategory (plutôt que dans un objet
  // séparé) précisément pour que renderGoalsGrid() — INCHANGÉE, elle lit
  // `TMT.currentGoalsAllPlannings.byCategory[c.key]` — les trouve sans qu'aucune
  // ligne de cette fonction n'ait à bouger. Appelée par reloadGoalsAll() ci-
  // dessus (chargement/rafraîchissement de l'onglet) et par le clic sur un
  // bouton de la barre de pôles (renderGoalsPoleDropdown()).
  function reloadGoalsGridForPole(poleKey) {
    var activityId = TMT.currentGoalsActivityId;
    if (!activityId || !poleKey) return Promise.resolve();
    return api('GET', '/api/activities/' + activityId + '/goals/all-for-pole?poleKey=' + encodeURIComponent(poleKey) + '&year=' + (TMT.goalsTreeYear || new Date().getFullYear())).then(function (data) {
      // Même garde-fou que reloadGoalsAll() : activité changée, ou pôle
      // changé de nouveau (clic rapide sur un autre bouton) pendant que cette
      // requête était en vol.
      if (activityId !== TMT.currentGoalsActivityId || poleKey !== TMT.currentGoalsSelectedPoleKey) return;
      TMT.currentGoalsGridColumns = data.columns || [];
      TMT.currentGoalsMaxSecteurs = data.maxSecteurs || TMT.currentGoalsMaxSecteurs;
      if (TMT.currentGoalsAllPlannings) {
        TMT.currentGoalsAllPlannings.byCategory = TMT.currentGoalsAllPlannings.byCategory || {};
        var fetched = data.byCategory || {};
        Object.keys(fetched).forEach(function (k) { TMT.currentGoalsAllPlannings.byCategory[k] = fetched[k]; });
      }
      TMT.renderGoalsGridHead();
      TMT.renderGoalsGrid();
      refreshGoalsDetailPageIfOpen();
    }).catch(function (err) {
      var msg = $('activityGoalsMsg');
      if (msg) msg.textContent = err.message;
    });
  }

  window.TMT.reloadGoalsGridForPole = reloadGoalsGridForPole;

  // {activityId: {total, byCategory}} — voir GET /api/goals/capture/badges
  // (server/routes/goals.js). Rempli par loadGoalsCaptureBadges(), consommé
  // par renderGoalsCaptureActivities() (badge par activité, page 1) — le
  // détail byCategory sert, lui, à la page 2 (badge par nœud de l'arbre
  // périodique, voir renderGoalsGrid() plus haut dans ce fichier, laissé
  // pour un futur passage si besoin d'affiner : le total par activité suffit
  // à ce stade pour le badge de la page 1 lui-même).
  TMT.goalsCaptureBadges = {};


  function loadGoalsCaptureBadges() {
    var d = new Date();
    var todayIso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return api('GET', '/api/goals/capture/badges?today=' + todayIso)
      .then(function (data) {
        TMT.goalsCaptureBadges = (data && data.activities) || {};
        TMT.renderGoalsCaptureActivities();
      })
      .catch(function () { /* pas bloquant — les badges resteront simplement à jour au prochain chargement */ });
  }

  window.TMT.loadGoalsCaptureBadges = loadGoalsCaptureBadges;




  // ===================== OUTILS CONSERVÉS DE L'ANCIENNE UI SOUS-PROJETS =====================
  // L'interface des sous-projets a été supprimée (décision d'Émilien, 19 oct. 2026).
  // Ne restent que ces deux utilitaires, encore appelés par Objectifs (dates de période, liens dans les tâches).

  // ----- Date de clôture affichée sur la ligne (4 septembre 2026) -----
  //
  // ⚠️ PIÈGE DE FUSEAU, à ne jamais retirer : `new Date('2026-03-12')` est
  // interprété en UTC par la spécification JavaScript. À Montréal (UTC-4) cette
  // date retombe donc au 11 mars à 20 h, et `toLocaleDateString` affiche
  // **la veille**. Le suffixe 'T00:00:00' force une lecture en heure LOCALE —
  // exactement la précaution déjà prise par `dayChartLabel` pour l'axe du
  // Graphique.
  //
  // L'année n'est écrite que si elle n'est pas l'année en cours : sur la ligne
  // d'un sous-projet, à côté d'un nom déjà tronqué par l'ellipse, « 12/03/2026 »
  // mange une place que « 12/03 » économise sans rien perdre.
  function subProjectDueLabel(isoDay) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDay || ''))) return '';
    var d = new Date(isoDay + 'T00:00:00');
    var opts = { day: '2-digit', month: '2-digit' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString(dateLocale(), opts);
  }

  // ----- Liens cliquables dans le texte d'une tâche -----
  //
  // ⚠️ CONSTRUIT EN NŒUDS DOM, JAMAIS EN innerHTML, et ce n'est pas une
  // préférence de style : le texte vient d'une TÂCHE, qu'un autre membre de
  // l'activité peut avoir écrite. Passer par innerHTML ferait de chaque
  // todolist partagée une porte d'entrée pour du HTML injecté. Ici le texte
  // reste du texte (createTextNode), seuls les fragments reconnus comme URL
  // deviennent des <a>.
  //
  // ⚠️ SEULS http:// et https:// (et « www. », préfixé en https://) sont
  // transformés. C'est ce qui rend « javascript:... » ou « data:... »
  // impossibles à faire passer : ils ne correspondent tout simplement pas au
  // motif, et restent du texte.
  var LINK_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;

  // La ponctuation finale d'une phrase n'appartient pas au lien : « voir
  // https://exemple.com. » ne doit pas produire une URL terminée par un point.
  // Exception pour la parenthèse fermante quand le lien en ouvre une (les URL
  // de Wikipédia, par exemple).
  function trimUrlTail(url) {
    var m = url.match(/[.,;:!?»"']+$/);
    if (m) url = url.slice(0, url.length - m[0].length);
    while (/[)\]}]$/.test(url)) {
      var open = url.charAt(url.length - 1) === ')' ? '(' : (url.charAt(url.length - 1) === ']' ? '[' : '{');
      if (url.indexOf(open) !== -1) break;   // la parenthèse fait partie du lien
      url = url.slice(0, -1);
    }
    return url;
  }

  function appendLinkified(node, text) {
    var str = String(text == null ? '' : text);
    var last = 0;
    LINK_RE.lastIndex = 0;
    var match;
    while ((match = LINK_RE.exec(str)) !== null) {
      var raw = trimUrlTail(match[0]);
      if (!raw) continue;
      if (match.index > last) {
        node.appendChild(document.createTextNode(str.slice(last, match.index)));
      }
      var a = document.createElement('a');
      a.className = 'subProjectItemLink';
      a.href = /^https?:\/\//i.test(raw) ? raw : ('https://' + raw);
      a.textContent = raw;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      // Le clic ouvre le lien et RIEN d'autre : ni cochage de la tâche, ni
      // ouverture/fermeture du sous-projet si la ligne gagne un jour un
      // écouteur de clic.
      a.addEventListener('click', function (e) { e.stopPropagation(); });
      node.appendChild(a);
      last = match.index + raw.length;
    }
    if (last < str.length) node.appendChild(document.createTextNode(str.slice(last)));
  }

  // Point rouge sur les puces d'activité de la Feuille de route (Page 1).
  function syncUnreadChipDots() {
    var by = TMT.unreadByActivity || {};
    document.querySelectorAll('.goalsCaptureActivityChip[data-activity-id]').forEach(function (chip) {
      var dot = chip.querySelector('.goalsCaptureUnreadDot');
      var n = 0; // plus de point sur les puces d'activité (demande d'Émilien, 30 oct. 2026) : seule la pastille avec le nombre de tâches reste
      if (n && !dot) {
        dot = document.createElement('span');
        dot.className = 'goalsCaptureUnreadDot';
        chip.appendChild(dot);
      } else if (!n && dot) dot.remove();
    });
  }
  TMT.syncUnreadChipDots = syncUnreadChipDots;

  function refreshUnreadBadges() {
    if (!profile || !modOn('sharing')) return;
    api('GET', '/api/community/unread-messages?userId=' + profile.id).then(function (data) {
      document.querySelectorAll('#activitiesList .unreadBadge').forEach(function (badge) {
        var n = data.byActivity[badge.dataset.activityId] || 0;
        badge.textContent = n;
        badge.classList.toggle('hidden', !n);
      });
      TMT.unreadByActivity = data.byActivity || {};
      syncUnreadChipDots();
      // Aucun point sur les icônes de la barre d'onglets (demande d'Émilien, 30 oct. 2026).
    }).catch(function () { /* sans conséquence : la pastille reste telle quelle */ });
  }

  // ----- Plein écran retiré le 3 septembre 2026 (Activité — général),
  // demande d'Emilien : « aligne-le. Plus de plein écran nulle part. »
  // Cette page était la dernière à en avoir un : la Feuille de temps de
  // l'onglet Statistiques a perdu le sien le 1er septembre 2026, le
  // Graphique le 2 septembre. Ont disparu ici : les boutons
  // #caTsFullscreenBtn / #caChartFullscreenBtn (index.html), les variables
  // activityTimesheetFullscreenActive / activityChartFullscreenActive, les
  // fonctions exitActivityTimesheetFullscreen() / exitActivityChartFullscreen()
  // et leur exclusion mutuelle (chacune appelait la sortie de l'autre pour ne
  // jamais laisser body.scrollLock verrouillé par l'un pendant que l'autre se
  // ferme), leurs points d'appel (switchTab, openProfile, loadActivityDetail,
  // rafraîchissement de la liste d'activités), et les règles
  // #communityActivityTimesheetBlock.fullscreen /
  // #communityActivityChartBlock.fullscreen de styles.css.
  // L'étirement de hauteur du SVG qui n'avait de sens qu'en plein écran a été
  // retiré aussi : renderActivityChart() pose désormais toujours une hauteur
  // inline fixe, exactement comme renderChart() côté Statistiques.
  // Les deux sections restent entièrement consultables en vue normale
  // (.timesheetScroll et .chartScroll défilent déjà horizontalement).
  // ⚠️ Règle générale posée par Emilien le même jour : les sections
  // statistiques de cette page s'alignent TOUJOURS sur les modifications
  // apportées par les discussions Statistiques (Feuille de temps /
  // Répartition / Graphique). Le code reste dupliqué — c'est un choix assumé,
  // voir le commentaire de la section "STATISTIQUES D'UNE ACTIVITÉ" — mais le
  // comportement, lui, ne doit plus diverger. -----

  // ⚠️ 3 septembre 2026 (Activité — général) : toute la Feuille de temps de
  // cette page a été retirée ici — demande d'Emilien, « je souhaite supprimer
  // la feuille de temps de la section statistiques des activités ».
  // Étaient concernés : les écouteurs #caTsPrevWeek/#caTsNextWeek,
  // loadActivityTimesheet(), renderActivityTimesheet() et la variable
  // currentActivityTimesheetOffset — tous strictement propres à ce bloc,
  // aucun autre appelant (vérifié sur l'ensemble des fichiers du projet).
  // ⚠️ Côté serveur, RIEN n'a été supprimé : la route
  // GET /api/community/activity-timesheet et activityTimesheetForUser
  // (server/lib/community.js) sont toujours là, simplement sans appelant.
  // Les retirer est une décision distincte, signalée à Emilien — ce projet a
  // déjà failli perdre server/lib/period.js sur une conclusion trop rapide.

  // Une ligne de la liste des membres. Extraite telle quelle de
  // openCommunityMembersModal (5 septembre 2026) pour être partagée avec le cas
  // SOLO, qui la construit sans passer par le serveur — aucun caractère du
  // rendu n'a changé.
  // ⚠️ 10 septembre 2026 (demande d'Emilien : « je souhaite également que le
  // propriétaire de l'activité puisse exclure des membres d'une activité,
  // seulement le propriétaire ») — deuxième paramètre OPTIONNEL `opts` :
  //   opts.canExclude  : affiche le bouton "Exclure" sur cette ligne (le
  //                      propriétaire consulte SA liste ; jamais sur sa
  //                      propre ligne, voir plus bas).
  //   opts.onExcluded  : rappel après une exclusion réussie, pour rafraîchir
  //                      la liste affichée sans refermer la modale.
  // Sans `opts` (ou dans le cas SOLO), comportement strictement inchangé.
  function buildActivityMemberRow(m, opts) {
    opts = opts || {};
    // ⚠️ 10 septembre 2026 (demande d'Emilien : nom affiché au complet
    // prénom+nom, comme partout ailleurs — connexion, découverte Communauté)
    // — m.lastName vient d'activityMembersForUser (server/lib/community.js).
    // Absent pour le cas SOLO (openCommunityMembersModal construit
    // directement `profile`, qui a bien un lastName) : fullName() gère déjà
    // l'absence de nom de famille sans rien afficher de faux.
    var displayName = fullName(m.name, m.lastName);
    var row = document.createElement('div');
    row.className = 'activityRow';
    row.innerHTML =
      '<div class="activityRowHeader">' +
      '<span class="dot" style="background:' + m.color + '"></span>' +
      '<span class="activityRowName">' + escapeHtml(displayName) + (profile && m.userId === profile.id ? t(' (vous)') : '') + '</span>' +
      (m.isRunning ? '<span class="memberLiveDot" title="' + t('Chrono en cours sur cette activité') + '"></span>' : '') +
      '</div>';

    // ⚠️ 10 septembre 2026 (demande d'Emilien : « le bouton exclure les
    // membres [doit se situer] au même niveau que le nom complet des
    // membres ») — ajouté DANS .activityRowHeader (même ligne que le nom),
    // pas dans un .rowActions séparé en dessous comme au premier jet.
    // 8 nov. 2026 (demande d'Émilien) : « Exclure » et « Ajouter / Retirer comme responsable » sont rangés dans un petit menu « ⋯ » (composant commun TMT.ui.dotsMenu) à côté du nom.
    var menuItems = [];
    if (opts.canExclude && profile && m.userId !== profile.id) {
      menuItems.push({ label: t('Exclure'), danger: true, onClick: function () {
        TMT.ui.confirm(t('Exclure {name} de "{activity}" ? Cette personne gardera son historique déjà enregistré, dans sa propre activité personnelle. Elle ne fait plus partie de "{activity}" ensuite.', { name: displayName, activity: opts.activityName }), { ok: t('Exclure') }).then(function (ok) { if (!ok) return;
          api('DELETE', '/api/activities/' + opts.activityId + '/members/' + m.userId, { userId: profile.id })
            .then(function (res) { TMT.ui.confirm(t(res.message), { ok: "OK" }); if (opts.onExcluded) opts.onExcluded(); })
            .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
        });
      } });
    }
    (opts.extraItems || []).forEach(function (it) { menuItems.push(it); });
    if (menuItems.length) row.querySelector('.activityRowHeader').appendChild(TMT.ui.dotsMenu(t('Paramètres du membre'), menuItems));

    return row;
  }

  // Les deux boutons sous la liste. Demande d'Emilien, 5 septembre 2026 :
  // « en dessous il y a un bouton ajouter membre pour le créateur de l'activité
  // uniquement ou alors pour les activités solo et un autre bouton quitter la
  // communauté pour les activités partagées ».
  //
  // ⚠️ « Ajouter un membre » envoie EXACTEMENT la même invitation que le bouton
  // « Partager » du menu « ⋮ » (POST /activities/:id/invite) : aucune seconde
  // route, aucun second mécanisme. Seule la règle d'AFFICHAGE diffère —
  // « Partager » reste ouvert à tout membre (choix d'origine, non touché),
  // celui-ci est réservé au créateur. Différence voulue par Emilien, signalée.
  // ⚠️ 10 septembre 2026, DEUXIÈME passage (demande d'Emilien, revenant sur le
  // premier jet) : pendant la recherche, la liste des membres ET la rangée de
  // boutons (« Ajouter un membre »/« Quitter la communauté ») disparaissent
  // complètement — seule la barre de recherche reste visible. Taper 3 lettres
  // fait apparaître des suggestions ; cliquer UNE suggestion (et non plus
  // remplir le champ + bouton « Inviter » séparé, choix du premier jet
  // abandonné) affiche directement une confirmation « Voulez-vous inviter
  // {nom complet} à rejoindre cette activité ? » avec Valider/Annuler.
  // Toujours GET /users/search (choix déjà confirmé) ; toujours
  // POST /activities/:id/invite tel quel à la validation, aucune route
  // nouvelle. Les personnes déjà membres restent masquées des suggestions.
  //
  // ⚠️ « Quitter la communauté » appelle POST /activities/:id/separate, le même
  // que « Séparer ». Ce n'est PAS une suppression : on repart avec sa propre
  // activité personnelle du même nom et tout son historique déjà enregistré.
  // Le libellé change, le comportement non — et la confirmation le dit en
  // toutes lettres, parce que « quitter » se lit facilement comme « perdre ».
  var ADD_MEMBER_SEARCH_MIN_LENGTH = 1;
  var addMemberSearchSeq = 0;
  function renderActivityMembersActions(a, isShared) {
    var box = $('activityMembersActions');
    if (!box) return;
    box.innerHTML = '';
    box.classList.add('hidden');
    if (!a || !profile) return;

    // La liste des membres vit hors de ce panneau (#communityMembersModalList,
    // remplie par loadMembers() dans openCommunityMembersModal) — masquée elle
    // aussi pendant la recherche, demande explicite d'Emilien.
    var membersListBox = $('communityMembersModalList');

    var actionsRow = document.createElement('div');
    actionsRow.className = 'rowActions';

    var canAdd = a.isOwner || a.isActivityManager === true || !isShared;

    if (isShared) {
      var leaveBtn = document.createElement('button');
      leaveBtn.type = 'button';
      leaveBtn.className = 'iconBtn btnBrique btnDanger';
      leaveBtn.textContent = t('Quitter la communauté');
      leaveBtn.addEventListener('click', function () {
        TMT.ui.confirm(t('Quitter "{activity}" ? Vous gardez votre propre activité personnelle du même nom, avec tout votre historique déjà enregistré. Les autres membres ne sont pas concernés.', { activity: a.name }), { ok: t('Quitter') }).then(function (ok) { if (!ok) return;
        api('POST', '/api/activities/' + a.id + '/separate', { userId: profile.id })
          .then(function (res) {
            $('communityMembersModal').classList.add('hidden');
            // L'activité vient de changer de nature : elle n'est plus partagée,
            // sa page n'a donc plus les mêmes sections. On la referme plutôt que
            // de laisser à l'écran une fenêtre qui ne lui correspond plus.
            closeActivityPage();
            refreshActivities().then(renderActivityGrid);
            TMT.ui.confirm(t(res.message), { ok: "OK" });
          })
          .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
      });
      });
      actionsRow.appendChild(leaveBtn);
    }

    box.appendChild(actionsRow);

    if (canAdd) {
      // Panneau de recherche, construit une seule fois, masqué par défaut.
      // Trois "vues" internes, une seule visible à la fois :
      //   1. searchInput + suggestBox (recherche en cours)
      //   2. confirmBox (une suggestion a été cliquée)
      // 1er oct. 2026 (Emilien) : plus de bouton « Ajouter un membre » — une barre de recherche de membres
      // est toujours présente TOUT EN HAUT, au-dessus des membres déjà présents.
      var oldWrap = document.getElementById('activityMembersSearchWrap');
      if (oldWrap && oldWrap.parentNode) oldWrap.parentNode.removeChild(oldWrap);
      var panel = document.createElement('div');
      panel.id = 'activityMembersSearchWrap';
      panel.className = 'activityMembersSearchWrap';

      var searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'memberSearchInput';
      searchInput.placeholder = t('Ajouter un nouveau membre…');
      searchInput.autocomplete = 'off';
      searchInput.enterKeyHint = 'search';
      var searchRow = document.createElement('div');
      searchRow.className = 'chatComposerRow communitySearchRow';
      // Même barre que celle de Communauté : loupe à gauche, plus de bouton « Rechercher » (la recherche part en tapant ou avec Entrée).
      searchRow.insertAdjacentHTML('beforeend', '<svg class="communitySearchIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>');
      searchRow.appendChild(searchInput);

      var suggestBox = document.createElement('div');

      var confirmBox = document.createElement('div');
      confirmBox.className = 'hidden';
      var confirmMsg = document.createElement('p');
      confirmMsg.className = 'hint';
      var confirmRow = document.createElement('div');
      confirmRow.className = 'rowActions';
      var validateBtn = document.createElement('button');
      validateBtn.type = 'button';
      validateBtn.className = 'iconBtn';
      validateBtn.textContent = t('Valider');
      var confirmCancelBtn = document.createElement('button');
      confirmCancelBtn.type = 'button';
      confirmCancelBtn.className = 'iconBtn';
      confirmCancelBtn.textContent = t('Annuler');
      confirmRow.appendChild(validateBtn);
      confirmRow.appendChild(confirmCancelBtn);
      confirmBox.appendChild(confirmMsg);
      confirmBox.appendChild(confirmRow);

      panel.appendChild(searchRow);
      panel.appendChild(suggestBox);
      panel.appendChild(confirmBox);
      if (membersListBox && membersListBox.parentNode) membersListBox.parentNode.insertBefore(panel, membersListBox);
      else box.appendChild(panel);

      var selectedUser = null;

      function showSearchView() {
        selectedUser = null;
        confirmBox.classList.add('hidden');
        searchRow.classList.remove('hidden');
        suggestBox.classList.remove('hidden');
      }

      function showConfirmView(u) {
        selectedUser = u;
        searchRow.classList.add('hidden');
        suggestBox.classList.add('hidden');
        confirmMsg.textContent = t('Voulez-vous inviter {name} à rejoindre cette activité ?', { name: fullName(u.name, u.lastName) });
        confirmBox.classList.remove('hidden');
      }

      // Referme entièrement le panneau et rétablit la vue normale (rangée de
      // boutons + liste des membres) — appelé après une invitation envoyée,
      // ou pour fermer la recherche.
      function closeSearchPanel() {
        searchInput.value = '';
        suggestBox.innerHTML = '';
        showSearchView();
        if (membersListBox) membersListBox.classList.remove('hidden');
      }

      // Membres déjà présents (+ moi-même), à exclure des suggestions — choix
      // confirmé d'Emilien. Chargé une seule fois à l'ouverture du panneau :
      // le résultat de "Membres · {name}" affiché juste au-dessus est la même
      // information, elle ne peut pas changer pendant que le panneau est ouvert
      // sans que la modale entière ne se referme.
      var existingMemberIds = null;
      function loadExistingMemberIds() {
        if (!isShared) { existingMemberIds = [profile.id]; return Promise.resolve(); }
        return api('GET', '/api/community/activity-members?userId=' + profile.id + '&activityId=' + a.id)
          .then(function (data) { existingMemberIds = data.members.map(function (m) { return m.userId; }); })
          .catch(function () { existingMemberIds = [profile.id]; });
      }

      function runAddMemberSearch() {
        var q = searchInput.value.trim();
        var seq = ++addMemberSearchSeq;
        if (membersListBox) membersListBox.classList.toggle('hidden', q.length >= ADD_MEMBER_SEARCH_MIN_LENGTH);
        if (q.length < ADD_MEMBER_SEARCH_MIN_LENGTH) {
          suggestBox.innerHTML = '';
          return;
        }
        api('GET', '/api/users/search?userId=' + profile.id + '&q=' + encodeURIComponent(q))
          .then(function (users) {
            if (seq !== addMemberSearchSeq) return;
            var hideIds = existingMemberIds || [profile.id];
            var filtered = users.filter(function (u) { return hideIds.indexOf(u.id) === -1; });
            suggestBox.innerHTML = '';
            if (filtered.length === 0) {
              suggestBox.innerHTML = '<p class="hint">' + t('Aucun profil trouvé.') + '</p>';
              return;
            }
            suggestBox.className = 'activitiesList';
            filtered.forEach(function (u) {
              var row = document.createElement('div');
              row.className = 'activityRow discoveryLine';
              var label = document.createElement('div');
              label.className = 'discoverRow';
              label.appendChild(buildSmallAvatar(u.avatar, u.name, u.color));
              var textWrap = document.createElement('div');
              textWrap.className = 'discoverRowText';
              var nameEl = document.createElement('span');
              nameEl.className = 'discoverRowName';
              nameEl.textContent = fullName(u.name, u.lastName);
              textWrap.appendChild(nameEl);
              var subLine = document.createElement('span');
              subLine.className = 'meta';
              subLine.textContent = u.projectsCount > 0 ? t('{n} projet(s)', { n: u.projectsCount }) : t('Aucun projet');
              textWrap.appendChild(subLine);
              label.appendChild(textWrap);
              row.appendChild(label);
              var actionsWrap = document.createElement('div');
              actionsWrap.className = 'rowActions';
              var inviteBtn = document.createElement('button');
              inviteBtn.type = 'button';
              inviteBtn.className = 'iconBtn';
              inviteBtn.textContent = t('Inviter');
              inviteBtn.addEventListener('click', function () { showConfirmView(u); });
              actionsWrap.appendChild(inviteBtn);
              row.appendChild(actionsWrap);
              suggestBox.appendChild(row);
            });
          })
          .catch(function () { if (seq === addMemberSearchSeq) suggestBox.innerHTML = ''; });
      }
      var addMemberDebounce = null;
      searchInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(addMemberDebounce); runAddMemberSearch(); } });
      searchInput.addEventListener('input', function () {
        clearTimeout(addMemberDebounce);
        addMemberDebounce = setTimeout(runAddMemberSearch, 250);
      });

      validateBtn.addEventListener('click', function () {
        if (!selectedUser) return;
        validateBtn.disabled = true;
        api('POST', '/api/activities/' + a.id + '/invite', { userId: profile.id, pseudo: selectedUser.name })
          .then(function (res) {
            TMT.ui.confirm(t(res.message), { ok: "OK" });
            closeSearchPanel();
          })
          .catch(function (err) {
            TMT.ui.confirm(err.message, { ok: "OK" });
            validateBtn.disabled = false;
          });
      });
      confirmCancelBtn.addEventListener('click', function () {
        // Annule uniquement CETTE invitation-là — retour à la recherche, pas
        // fermeture complète du panneau (choix explicite d'Emilien : les deux
        // boutons Valider/Annuler n'accompagnent que l'écran de confirmation).
        showSearchView();
        searchInput.value = '';
      });

      loadExistingMemberIds();
    }

    box.classList.toggle('hidden', !actionsRow.children.length);
  }

  // ⚠️ 5 septembre 2026 (Activité solo) — troisième paramètre OPTIONNEL `opts`,
  // sur le modèle déjà employé plusieurs fois dans ce fichier. Sans lui, le
  // comportement est strictement celui d'avant, et c'est le cas de l'appelant
  // historique : « Voir les membres » du menu « ⋮ ».
  //
  //   opts.activity : l'activité, pour construire les boutons sous la liste.
  //                   Absent → aucun bouton, la zone reste masquée.
  //   opts.solo     : l'activité n'a qu'un seul membre. La route
  //                   /community/activity-members est gardée par
  //                   checkSharedActivityAccess, qui REFUSE toute activité de
  //                   moins de deux membres. On ne demande donc pas au serveur
  //                   une liste qu'on connaît déjà — c'est moi, et moi seul.
  //                   Aucune garde n'a eu à être assouplie pour cet écran.
  function openCommunityMembersModal(activityId, activityName, opts) {
    if (!profile) return;
    opts = opts || {};
    renderActivityMembersActions(opts.activity || null, !opts.solo);

    if (opts.solo) {
      $('communityMembersModalTitle').textContent = t('Membres · {name}', { name: activityName });
      var soloBox = $('communityMembersModalList');
      soloBox.innerHTML = '';
      soloBox.appendChild(buildActivityMemberRow({
        userId: profile.id,
        name: profile.name,
        // La couleur de l'activité plutôt que celle du profil : c'est celle-ci
        // qu'on voit partout ailleurs sur cet écran (pastille de l'en-tête,
        // parts du camembert).
        color: (opts.activity && opts.activity.color) || profile.color,
        isRunning: false,
      }));
      $('communityMembersModal').classList.remove('hidden');
      return;
    }

    // ⚠️ 10 septembre 2026 (exclusion de membre par le/la propriétaire) :
    // extrait en fonction RE-APPELABLE (au lieu d'un .then() inline) pour
    // pouvoir rafraîchir la liste après une exclusion, sans refermer la
    // modale ni la retraverser depuis la grille d'activités.
    function loadMembers() {
      return Promise.all([api('GET', '/api/community/activity-members?userId=' + profile.id + '&activityId=' + activityId), TMT.responsables ? TMT.responsables.load(activityId) : Promise.resolve(null)]).then(function (both) {
        var data = both[0], respSt = both[1];
        $('communityMembersModalTitle').textContent = t('Membres · {name}', { name: data.activityName });
        var box = $('communityMembersModalList');
        box.innerHTML = '';
        var canExclude = !!(opts.activity && opts.activity.isOwner);
        data.members.forEach(function (m) {
          box.appendChild(buildActivityMemberRow(m, {
            canExclude: canExclude,
            activityId: activityId,
            activityName: data.activityName,
            onExcluded: refreshAfterExclude,
            extraItems: respSt ? TMT.responsables.items(activityId, respSt, m.userId, function (e) { if (e) TMT.ui.confirm(e.message, { ok: "OK" }); loadMembers(); }) : [], // Ajouter / Retirer comme responsable
          }));
        });
        $('communityMembersModal').classList.remove('hidden');
      });
    }
    // Une exclusion change le nombre de membres : la grille d'activités
    // derrière la modale (pastille "X membres") et la page détaillée de
    // l'activité si elle est ouverte doivent le refléter, en plus de la liste
    // affichée dans la modale elle-même.
    function refreshAfterExclude() {
      refreshActivities().then(renderActivityGrid);
      if (currentCommunityActivityId) loadActivityDetail(false);
      loadMembers();
    }
    loadMembers();
  }

  $('communityMembersModalClose').addEventListener('click', function () {
    $('communityMembersModal').classList.add('hidden');
  });
  // Clic sur le fond assombri (en dehors de la carte) pour fermer, comme un
  // panneau modal standard.
  $('communityMembersModal').addEventListener('click', function (e) {
    if (e.target === this) this.classList.add('hidden');
  });
  var legalTermsOpenBtn = $('openLegalTermsBtn');
  if (legalTermsOpenBtn) {
    legalTermsOpenBtn.addEventListener('click', function () {
      $('legalTermsModal').classList.remove('hidden');
    });
  }
  var onbLegalTermsLink = $('onbLegalTermsLink');
  if (onbLegalTermsLink) {
    onbLegalTermsLink.addEventListener('click', function (e) {
      e.preventDefault();
      $('legalTermsModal').classList.remove('hidden');
    });
  }
  // 11 septembre 2026 (nuit, suite), même case à cocher que ci-dessus, second
  // lien : ouvre #privacyPolicyModal sans cocher automatiquement la case —
  // même patron exact que onbLegalTermsLink juste au-dessus.
  var onbPrivacyPolicyLink = $('onbPrivacyPolicyLink');
  if (onbPrivacyPolicyLink) {
    onbPrivacyPolicyLink.addEventListener('click', function (e) {
      e.preventDefault();
      $('privacyPolicyModal').classList.remove('hidden');
    });
  }
  $('legalTermsModalClose').addEventListener('click', function () {
    $('legalTermsModal').classList.add('hidden');
  });
  $('legalTermsModal').addEventListener('click', function (e) {
    if (e.target === this) this.classList.add('hidden');
  });
  // Politique de confidentialité / mentions légales (10 septembre 2026,
  // demande directe d'Emilien) : même patron exact que legalTermsModal
  // juste au-dessus — lecture seule, aucune logique propre.
  var privacyPolicyOpenBtn = $('openPrivacyPolicyBtn');
  if (privacyPolicyOpenBtn) {
    privacyPolicyOpenBtn.addEventListener('click', function () {
      $('privacyPolicyModal').classList.remove('hidden');
    });
  }
  $('privacyPolicyModalClose').addEventListener('click', function () {
    $('privacyPolicyModal').classList.add('hidden');
  });
  $('privacyPolicyModal').addEventListener('click', function (e) {
    if (e.target === this) this.classList.add('hidden');
  });
  var legalNoticesOpenBtn = $('openLegalNoticesBtn');
  if (legalNoticesOpenBtn) {
    legalNoticesOpenBtn.addEventListener('click', function () {
      $('legalNoticesModal').classList.remove('hidden');
    });
  }
  $('legalNoticesModalClose').addEventListener('click', function () {
    $('legalNoticesModal').classList.add('hidden');
  });
  $('legalNoticesModal').addEventListener('click', function (e) {
    if (e.target === this) this.classList.add('hidden');
  });

  // ===================== CONFORMITÉ (10 oct. 2026, trames 2, 3, 4, 8) =====
  // Liens §2.4 : ouvrent la Politique sans rien cocher. Liens Gouvernance : page publique (aucune connexion requise).
  document.querySelectorAll('.policy24Link').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      $('privacyPolicyModal').classList.remove('hidden');
    });
  });
  document.querySelectorAll('.governanceLink').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      $('governanceModal').classList.remove('hidden');
    });
  });
  $('governanceModalClose').addEventListener('click', function () {
    $('governanceModal').classList.add('hidden');
  });
  $('governanceModal').addEventListener('click', function (e) {
    if (e.target === this) this.classList.add('hidden');
  });

  // Relit les consentements côté serveur : alimente les interrupteurs de Réglages et, si `maybeInvite`,
  // affiche l'invite (trame 3) aux seuls comptes dont marketingConsentAt est NULL, jamais pendant un chrono en cours.
  function refreshConsentState(maybeInvite) {
    if (!profile) return Promise.resolve();
    return api('GET', '/api/profile/' + profile.id).then(function (p) {
      $('settingsMarketingConsent').checked = !!p.marketingConsent;
      $('settingsDirectoryConsent').checked = p.directoryConsent !== false;
      $('settingsHideCompanyRow').classList.toggle('hidden', p.accountType !== 'entreprise'); // option réservée aux comptes entreprise
      $('settingsHideCompany').checked = !!p.hideCompany;
      if (maybeInvite && p.marketingConsentAsked === false && $('chronoRunning').classList.contains('hidden')) {
        $('marketingInviteModal').classList.remove('hidden');
      }
    });
  }
  // Trame 13 : info IA a l'ouverture de la Feuille de route. Aucun blocage : l'IA marche sans clic ; hors ligne, fermer sans enregistrer.
  function maybeShowAiNotice() {
    if (!profile) return;
    api('GET', '/api/profile/' + profile.id).then(function (p) {
      if (p.aiNoticeCurrentVersion && p.aiNoticeVersion !== p.aiNoticeCurrentVersion) $('aiNoticeModal').classList.remove('hidden');
    }).catch(function () {});
  }
  function ackAiNotice() {
    api('PUT', '/api/profile/ai-notice-ack').catch(function () { /* hors ligne : rien d'enregistré, la fenêtre reviendra */ })
      .then(function () { $('aiNoticeModal').classList.add('hidden'); });
  }
  $('aiNoticeAck').addEventListener('click', ackAiNotice);
  $('aiNoticeClose').addEventListener('click', ackAiNotice);
  function putMarketingConsent(consent) {
    return api('PUT', '/api/profile/marketing-consent', { consent: consent });
  }
  ['marketingInviteYes', 'marketingInviteNo'].forEach(function (id) {
    $(id).addEventListener('click', function () {
      var consent = id === 'marketingInviteYes';
      putMarketingConsent(consent).then(function () {
        $('settingsMarketingConsent').checked = consent;
      }).catch(function () { /* hors ligne : rien n'est enregistré, l'invite reviendra à la prochaine ouverture */ })
        .then(function () { $('marketingInviteModal').classList.add('hidden'); });
    });
  });
  $('settingsMarketingConsent').addEventListener('change', function () {
    var box = this;
    var consent = box.checked;
    var msg = $('settingsMarketingMsg');
    msg.textContent = '';
    putMarketingConsent(consent).then(function () {
      if (!consent) msg.textContent = t('Votre accord est retiré. Vos données ne servent plus qu\'au fonctionnement de l\'application.');
    }).catch(function (err) {
      box.checked = !consent;
      msg.textContent = err.message || '';
    });
  });
  $('settingsHideCompany').addEventListener('change', function () {
    var box = this, hidden = box.checked;
    api('PUT', '/api/profile/hide-company', { hidden: hidden }).catch(function () { box.checked = !hidden; });
  });
  $('settingsDirectoryConsent').addEventListener('change', function () {
    var box = this;
    var consent = box.checked;
    api('PUT', '/api/profile/directory-consent', { consent: consent }).catch(function () { box.checked = !consent; });
  });

  // ===================== SUIVI (Recherche / Demandes / Suivi / Partagée) =====
  // Entièrement indépendant du partage d'activité ci-dessus : suivre
  // quelqu'un ne donne accès à aucune de ses activités partagées, et
  // partager une activité avec quelqu'un ne le fait pas suivre.

  // ----- Découverte de membres (2 septembre 2026, demande d'Emilien) -----
  // Un seul chemin de chargement pour les trois cas — texte saisi, filtres
  // "Recherche" actifs, ou rien du tout : c'est le serveur qui décide quoi
  // renvoyer (voir GET /api/users/search, server/routes/follows.js). Sans
  // aucun critère, la liste n'est plus vide mais devient une sélection de
  // profils à découvrir, d'où le message d'accompagnement qui change.
  var communitySearchDebounce = null;
  var communitySeekingFilter = []; // clés de SEEKING_TAGS, modifiées en place par le sélecteur

  function loadCommunityDiscovery() {
    if (!profile || communityPage === 1) return; // page 2 (communautés) : la recherche de membres ne tourne pas
    var q = $('communitySearchInput').value.trim();
    var url = '/api/users/search?userId=' + profile.id +
      '&q=' + encodeURIComponent(q) +
      '&seeking=' + encodeURIComponent(communitySeekingFilter.join(','));
    var isDiscovery = !q && communitySeekingFilter.length === 0;
    api('GET', url).then(function (list) {
      // isDiscovery (5 septembre 2026) : rangée de ronds sans nom en
      // découverte passive, lignes détaillées dès qu'une recherche/un filtre
      // est actif — voir renderSearchResults ci-dessous.
      // ⚠️ 30 septembre 2026 : la phrase d'accompagnement (#communityDiscoverHint)
      // pilotée ici a été retirée sur demande d'Emilien — voir index.html.
      renderSearchResults(list, isDiscovery);
      // 30 septembre 2026, demande d'Emilien : dès que des résultats de
      // recherche s'affichent (nom tapé ou filtre), la page remonte tout en
      // haut pour qu'il les voie. window.scrollTo seul : ne touche ni au
      // focus du champ ni au clavier.
      if (!isDiscovery) window.scrollTo(0, 0);
    });
  }

  // ⚠️ Appelée depuis loadCommunity() (ouverture de l'onglet), JAMAIS au
  // chargement du script : renderSeekingPicker lit SEEKING_TAGS, déclaré
  // (var) bien plus bas dans ce fichier — donc encore `undefined` au moment
  // où ces lignes-ci s'exécutent. La fonction, elle, est bien hoistée ; c'est
  // la donnée qui ne l'est pas. Reconstruire le sélecteur à chaque ouverture
  // le remet aussi visuellement à zéro en même temps que le tableau de
  // filtres, sans avoir à gérer d'état d'affichage à part.
  function buildCommunitySeekingFilters() {
    renderSeekingPicker($('communitySeekingFilters'), communitySeekingFilter, function () {
      // Un filtre se déclenche immédiatement : pas de debounce ici, ce n'est
      // pas de la frappe (un clic = une intention nette, pas une saisie en
      // cours), contrairement au champ texte ci-dessous.
      clearTimeout(communitySearchDebounce);
      loadCommunityDiscovery();
    });
  }

  $('communitySearchInput').addEventListener('input', function () {
    clearTimeout(communitySearchDebounce);
    communitySearchDebounce = setTimeout(communityPage === 1 ? loadCommunityGroups : (communityPage === 2 ? loadNetCrm : loadCommunityDiscovery), 250);
  });

  // Petite pastille d'identité : la photo de profil si elle existe, sinon
  // l'initiale sur fond de la couleur du profil — même repli que
  // #avatarDisplayInitial sur son propre profil (voir renderIdentity plus
  // bas), en plus petit et sans aucune interaction. Utilisée par les lignes
  // de découverte de Communauté et par l'en-tête de la page de visite.
  function buildSmallAvatar(avatar, name, color) {
    var el = document.createElement('span');
    el.className = 'smallAvatar';
    if (avatar) {
      var img = document.createElement('img');
      img.src = avatar;
      img.alt = '';
      el.appendChild(img);
      el.style.background = 'transparent';
    } else {
      el.textContent = name ? name.trim().charAt(0).toUpperCase() : '?';
      el.style.background = color || 'var(--purple)';
    }
    return el;
  }

  TMT.buildSmallAvatar = buildSmallAvatar; // 19 nov. 2026 : les bulles du pop-up « Ajouter un membre » (js/membres-ui.js) reprennent celles des suggestions de Communauté

  // Nom complet (prénom + nom de famille) — ajouté le 3 septembre 2026,
  // sixième passage (demande d'Emilien : « le nom des utilisateurs doit
  // toujours s'afficher en entier [...] que ce soit dans la zone des
  // quelques profils à découvrir ou que ce soit dans les posts »). Même
  // règle que renderIdentityHeader/renderViewProfileIdentity plus bas dans
  // ce fichier (qui, elles, l'appliquaient déjà à leur propre carte
  // d'identité) : lastName est facultatif tant qu'un profil créé avant le
  // 29 août 2026 ne l'a pas renseigné.
  function fullName(name, lastName) {
    return lastName ? (name + ' ' + lastName) : name;
  }

  // Rend un texte de message en détectant les URL (http(s):// et www.) pour
  // en faire des liens cliquables — ajouté le 3 septembre 2026, sixième
  // passage (demande d'Emilien : « si un utilisateur publie un lien, les
  // autres utilisateurs puissent cliquer directement dessus »). Construit
  // uniquement avec createTextNode/createElement (jamais innerHTML) : le
  // texte de l'utilisateur ne passe jamais par un parseur HTML, donc aucun
  // risque d'injection, exactement comme le textContent qu'elle remplace.
  function linkifyText(text) {
    var frag = document.createDocumentFragment();
    if (!text) return frag;
    var urlRe = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
    var lastIndex = 0;
    var match;
    while ((match = urlRe.exec(text)) !== null) {
      if (match.index > lastIndex) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      var raw = match[0];
      // La ponctuation de fin de phrase collée à l'URL (., ,, ;, :, !, ?,
      // parenthèse/crochet fermant) n'en fait presque jamais partie —
      // retirée du lien et remise après, en texte normal.
      var trail = '';
      var clean = raw.replace(/[.,;:!?)\]}]+$/, function (m) { trail = m; return ''; });
      var href = /^https?:\/\//i.test(clean) ? clean : ('https://' + clean);
      var a = document.createElement('a');
      a.href = href;
      a.textContent = clean;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'msgLink';
      a.addEventListener('click', function (ev) { ev.stopPropagation(); });
      frag.appendChild(a);
      if (trail) frag.appendChild(document.createTextNode(trail));
      lastIndex = match.index + raw.length;
    }
    if (lastIndex < text.length) frag.appendChild(document.createTextNode(text.slice(lastIndex)));
    return frag;
  }

  // isDiscovery (5 septembre 2026, demande d'Emilien : « les quelques profils
  // à découvrir soient uniquement sous forme de rond sur lesquels on clique
  // pour ouvrir le profil ») : rendu en rangée de ronds cliquables
  // (.discoveryCircles), sans nom ni bouton — le clic ouvre directement la
  // page de visite du profil (openProfileViewModal). Réservé à la découverte
  // PASSIVE (champ vide, aucun filtre — voir isDiscovery dans
  // loadCommunityDiscovery ci-dessus) : une recherche active par nom ou par
  // filtre garde les lignes détaillées ci-dessous, confirmé par Emilien au
  // même passage — c'est d'ailleurs le seul endroit où l'on peut encore
  // suivre quelqu'un trouvé par ce biais (voir la note plus haut dans
  // index.html sur l'absence de bouton "Suivre" dans #viewProfileModal).
  function renderSearchResults(list, isDiscovery) {
    var box = $('communitySearchResults');
    box.innerHTML = '';
    var pg1 = $('communityPage1'); if (pg1) pg1.classList.toggle('searchEmpty', list.length === 0 && !isDiscovery); // 09 : recherche sans résultat = UN seul message d'état vide (celui du fil se masque)
    if (list.length === 0) {
      box.className = 'activitiesList';
      box.innerHTML = '<p class="hint">' + t('Aucun membre trouvé.') + '</p>';
      return;
    }
    if (isDiscovery) {
      box.className = 'discoveryCircles';
      list.forEach(function (u) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'discoveryCircleBtn';
        var name = fullName(u.name, u.lastName);
        btn.setAttribute('aria-label', name);
        btn.title = name;
        btn.appendChild(buildSmallAvatar(u.avatar, u.name, u.color));
        btn.addEventListener('click', function () { openProfileViewModal(u.id, u.name, u.color); });
        box.appendChild(btn);
      });
      return;
    }
    box.className = 'activitiesList';
    list.forEach(function (u) {
      var row = document.createElement('div');
      // .discoveryLine (styles.css, 3 septembre 2026, demande d'Emilien) :
      // identité + bouton toujours sur UNE ligne, alignés, quel que soit le
      // bouton affiché (Suivre / Demande envoyée / Se désabonner — clarifié
      // par Emilien : « toutes les lignes de la découverte »).
      row.className = 'activityRow discoveryLine';

      // ⚠️ 2 septembre 2026 : la ligne ne portait qu'une pastille de couleur
      // et un nom. Elle porte désormais la photo de profil, le nombre de
      // projets et les badges "Recherche" — c'est ce qui fait la différence
      // entre une liste de pseudos et une vraie liste de découverte : on
      // peut décider d'ouvrir un profil sans l'avoir ouvert.
      var label = document.createElement('div');
      label.className = 'discoverRow';
      label.appendChild(buildSmallAvatar(u.avatar, u.name, u.color));

      var textWrap = document.createElement('div');
      textWrap.className = 'discoverRowText';
      var nameEl = document.createElement('span');
      nameEl.className = 'discoverRowName';
      // Nom complet (prénom + nom de famille) depuis le 3 septembre 2026,
      // sixième passage — voir fullName() plus haut. u.lastName vient de
      // GET /api/users/search (server/routes/follows.js).
      nameEl.textContent = fullName(u.name, u.lastName);
      textWrap.appendChild(nameEl);

      var subLine = document.createElement('span');
      subLine.className = 'meta';
      subLine.textContent = u.projectsCount > 0
        ? t('{n} projet(s)', { n: u.projectsCount })
        : t('Aucun projet');
      textWrap.appendChild(subLine);
      label.appendChild(textWrap);

      var badges = buildSeekingBadges(u.seeking, false);
      if (badges) label.appendChild(badges);

      // Clic sur la ligne d'identité (pas sur les boutons Suivre/Se
      // désabonner ci-dessous, des éléments distincts) : ouvre la page de
      // visite de son profil — voir openProfileViewModal, section "PAGE DE
      // VISITE DE PROFIL" plus bas. ⚠️ 2 septembre 2026 : plus conditionné au
      // suivi accepté. L'aperçu (identité, projets, statistiques) étant
      // désormais public pour tout membre identifié (voir canViewProjects,
      // server/routes/profile.js), le clic mène toujours à quelque chose —
      // c'est même le geste central de la découverte : regarder un profil
      // AVANT de décider de le suivre.
      label.style.cursor = 'pointer';
      label.addEventListener('click', function () { openProfileViewModal(u.id, u.name, u.color); });
      row.appendChild(label);

      var actionsWrap = document.createElement('div');
      actionsWrap.className = 'rowActions';

      if (u.followStatus === 'accepted') {
        actionsWrap.appendChild(buildUnfollowButton(u.followId, u.name, function () {
          u.followStatus = 'none'; u.followId = null;
          renderSearchResults(list, isDiscovery);
          loadFollowingFeed();
        }));
      } else if (u.followStatus === 'pending') {
        var cancelBtn = document.createElement('button');
        cancelBtn.className = 'iconBtn';
        cancelBtn.textContent = t('Demande envoyée');
        cancelBtn.title = t('Annuler la demande');
        cancelBtn.addEventListener('click', function () {
          api('DELETE', '/api/follows/' + u.followId + '?userId=' + profile.id)
            .then(function () {
              u.followStatus = 'none'; u.followId = null;
              renderSearchResults(list, isDiscovery);
            })
            .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
        });
        actionsWrap.appendChild(cancelBtn);
      } else {
        var followBtn = document.createElement('button');
        followBtn.className = 'iconBtn';
        followBtn.textContent = t('Suivre');
        followBtn.addEventListener('click', function () {
          followBtn.disabled = true;
          api('POST', '/api/follows', { followerId: profile.id, followeeId: u.id })
            .then(function (r) {
              u.followStatus = 'pending'; u.followId = r.id;
              renderSearchResults(list, isDiscovery);
            })
            .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); followBtn.disabled = false; });
        });
        actionsWrap.appendChild(followBtn);
      }

      row.appendChild(actionsWrap);
      box.appendChild(row);
    });
  }

  // ----- Demandes de suivi reçues (même principe que les invitations
  // d'activité, mais un mécanisme entièrement séparé) -----
  // Chargée depuis l'onglet Profil (voir switchTab) — le reste du système de
  // Suivi (recherche, fil d'actualité) reste dans Communauté.
  // ⚠️ 10 septembre 2026, demande d'Emilien : le panneau de l'avion en papier
  // n'affiche plus aucun titre de section, et une SEULE phrase quand il n'y a
  // ni invitation ni demande de suivi.
  //
  // S'appuie sur notifPendingCounts, déjà tenu à jour par renderInvitesList et
  // renderFollowRequests (c'est lui qui allume le point rouge de l'icône) —
  // plutôt que de relire le DOM des deux listes, qui donnerait un résultat
  // faux le temps que la seconde réponse arrive. Les deux rendus appellent
  // cette fonction, donc le dernier arrivé tranche avec les deux compteurs à
  // jour.
  function syncNotifPanelEmptyHint() {
    var hint = $('profileNotifEmptyHint');
    if (!hint) return;
    var vide = (notifPendingCounts.invites || 0) === 0
      && (notifPendingCounts.followRequests || 0) === 0;
    hint.classList.toggle('hidden', !vide);
  }

  function loadFollowRequests() {
    if (!modOn('community')) return;
    if (!profile) return;
    api('GET', '/api/follows/requests?userId=' + profile.id).then(renderFollowRequests).catch(function () { /* module Communauté désactivé ou hors ligne */ });
  }

  function renderFollowRequests(list) {
    notifPendingCounts.followRequests = list.length;
    refreshNotifDot();
    var box = $('followRequestsList');
    box.innerHTML = '';
    // ⚠️ 10 septembre 2026 : cette liste n'affiche plus « Aucune demande en
    // attente. » pour elle-même. Le panneau porte désormais UNE seule phrase,
    // et seulement si les deux listes sont vides — voir
    // syncNotifPanelEmptyHint() juste en dessous.
    syncNotifPanelEmptyHint();
    if (list.length === 0) return;
    list.forEach(function (r) {
      var row = document.createElement('div');
      row.className = 'activityRow';
      // Cible du renvoi depuis une notification (28 septembre 2026, demande
      // du segment Notifications) : sans cet attribut, `?notif=follow` ne
      // pouvait viser que la LISTE entière — avec trois demandes en attente,
      // on ouvrait le bon panneau sans désigner laquelle. Lu par
      // openTabFromNotification() sous la forme
      // '#followRequestsList [data-follow-id="…"]'. Ne pas retirer sans
      // prévenir Notifications : c'est un contrat entre deux segments.
      row.dataset.followId = r.id;

      var label = document.createElement('p');
      label.className = 'meta';
      label.innerHTML = '<span class="dot" style="background:' + r.followerColor + '"></span> ' + t('{name} souhaite vous suivre.', { name: escapeHtml(r.followerName) });
      row.appendChild(label);

      var actionsWrap = document.createElement('div');
      actionsWrap.className = 'rowActions';

      var acceptBtn = document.createElement('button');
      acceptBtn.className = 'iconBtn';
      acceptBtn.textContent = t('Accepter');
      acceptBtn.addEventListener('click', function () {
        api('POST', '/api/follows/' + r.id + '/accept', { userId: profile.id })
          .then(loadFollowRequests)
          .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
      });

      var declineBtn = document.createElement('button');
      declineBtn.className = 'iconBtn danger';
      declineBtn.textContent = t('Refuser');
      declineBtn.addEventListener('click', function () {
        api('POST', '/api/follows/' + r.id + '/decline', { userId: profile.id })
          .then(loadFollowRequests)
          .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
      });

      actionsWrap.appendChild(acceptBtn);
      actionsWrap.appendChild(declineBtn);
      row.appendChild(actionsWrap);
      box.appendChild(row);
    });
  }

  // ----- Abonnés & Abonnements (créée dans Réglages le 30 août 2026,
  // déplacée sur la vue principale du Profil le 1er septembre 2026 — voir
  // #profileFollowsBtn/#profileFollowsPanel plus bas), chargée uniquement à
  // l'ouverture de ce panneau. ⚠️ 1er septembre 2026, même jour, second
  // passage (demande d'Emilien : « je souhaite que l'option se désabonner
  // apparaisse dans le menu déroulant du bouton abonnés et abonnement dans
  // le profil. Déplace cette option de la communauté ») : le bouton "Se
  // désabonner", jusqu'ici seulement dans "Mes abonnements" de Communauté
  // (#followingList, retiré de #tab-community — voir index.html), vit
  // désormais ici, sur la liste Abonnements uniquement. La liste Abonnés
  // reste en lecture seule (on ne peut retirer que ses propres
  // abonnements, jamais empêcher quelqu'un de nous suivre depuis ici). -----
  function loadFollowConnections() {
    if (!profile) return;
    api('GET', '/api/follows/followers?userId=' + profile.id).then(renderSettingsFollowers);
    api('GET', '/api/follows/following?userId=' + profile.id).then(renderSettingsFollowing);
    // Bloqués (8 septembre 2026, demande d'Emilien) — voir renderBlockedUsers
    // et le commentaire au-dessus de #settingsBlockedList dans index.html.
    api('GET', '/api/blocks?userId=' + profile.id).then(renderBlockedUsers);
  }

  // Construit le bouton "Se désabonner" (icône rouge, confirmation,
  // DELETE /api/follows/:id) — partagé depuis le 1er septembre 2026 entre la
  // recherche de Communauté (renderSearchResults, ci-dessus) et la liste
  // "Abonnements" de Profil (renderNameOnlyList, mode actionable,
  // ci-dessous), qui avaient chacune leur propre copie identique de ce même
  // mécanisme jusque-là — voir noesis-timetracker-audit-doublons-code-mort.md
  // (point B5) et noesis-timetracker-journal-communaute.md. `onDone` reçoit
  // le contrôle après la suppression réussie : chaque appelant rafraîchit
  // sa propre liste à sa façon (recherche : met à jour l'entrée en place ;
  // Abonnements : recharge tout depuis le serveur).
  function buildUnfollowButton(followId, name, onDone) {
    var btn = document.createElement('button');
    btn.className = 'iconBtn danger';
    btn.textContent = t('Se désabonner');
    // 30 sept. 2026 (Gaspard CO·14) : confirmation en deux temps DANS le
    // bouton (2e appui = confirmer) au lieu de window.confirm(), qui ne
    // répondait pas dans certains contextes (PWA) : le bouton semblait mort.
    // Un 404 (déjà désabonné) vaut succès.
    var armTimer = null;
    var label = btn.textContent;
    btn.addEventListener('click', function () {
      if (!btn.classList.contains('armed')) {
        btn.classList.add('armed');
        btn.textContent = t('Confirmer le désabonnement ?');
        armTimer = setTimeout(function () {
          btn.classList.remove('armed');
          btn.textContent = label;
        }, 4000);
        return;
      }
      clearTimeout(armTimer);
      btn.disabled = true;
      api('DELETE', '/api/follows/' + followId + '?userId=' + profile.id)
        .then(onDone)
        .catch(function (err) {
          if (err && /introuvable/i.test(err.message || '')) { onDone(); return; }
          btn.disabled = false;
          btn.classList.remove('armed');
          btn.textContent = label;
          TMT.ui.confirm(err.message, { ok: "OK" });
        });
    });
    return btn;
  }

  // Bloquer un abonné (8 septembre 2026, demande d'Emilien). Le retire
  // aussitôt de "Abonnés" (voir renderSettingsFollowers) et l'envoie dans
  // "Bloqués" — POST /api/blocks (server/routes/follows.js) fait les deux
  // côté serveur en une seule opération.
  function buildBlockButton(userId, name, onDone) {
    var btn = document.createElement('button');
    btn.className = 'iconBtn danger';
    btn.textContent = t('Bloquer');
    btn.addEventListener('click', function () {
      TMT.ui.confirm(t('Bloquer {name} ? Cette personne sera retirée de vos abonnés et ne pourra plus vous suivre tant que vous ne l\'aurez pas débloquée.', { name: name }), { ok: t('Bloquer') }).then(function (ok) { if (!ok) return;
      api('POST', '/api/blocks', { blockedId: userId })
        .then(onDone)
        .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
    });
    });
    return btn;
  }

  // Débloquer (liste "Bloqués") — la personne pourra à nouveau envoyer une
  // demande de suivi, qu'il faudra accepter comme toute autre demande.
  function buildUnblockButton(blockId, name, onDone) {
    var btn = document.createElement('button');
    btn.className = 'iconBtn';
    btn.textContent = t('Débloquer');
    btn.addEventListener('click', function () {
      api('DELETE', '/api/blocks/' + blockId)
        .then(onDone)
        .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
    });
    return btn;
  }

  // `mode` : 'none' (lecture seule), 'unfollow' (Abonnements), 'block'
  // (Abonnés — bouton "Bloquer" ajouté le 8 septembre 2026) ou 'unblock'
  // (Bloqués). Trois listes du même panneau "Abonnés & Abonnements"
  // partagent ce même rendu plutôt que d'avoir chacune leur copie.
  function renderNameOnlyList(boxId, emptyHintId, list, mode) {
    var box = $(boxId);
    box.innerHTML = '';
    $(emptyHintId).classList.toggle('hidden', list.length > 0);
    list.forEach(function (f) {
      var row = document.createElement('div');
      // .discoveryLine (styles.css, 3 septembre 2026, demande d'Emilien) :
      // uniquement quand la ligne porte un bouton d'action — pour qu'il
      // reste toujours aligné avec le nom, tronqué en "…" avec un espace
      // devant lui plutôt que collé. La liste en lecture seule (mode='none')
      // n'a aucun bouton à aligner et garde donc sa mise en page d'origine.
      row.className = 'activityRow' + (mode !== 'none' ? ' discoveryLine' : '');
      var label = document.createElement('p');
      label.className = 'meta';
      // Nom complet (prénom + nom de famille) depuis le 3 septembre 2026,
      // sixième passage — f.lastName vient de GET /follows/following,
      // GET /follows/followers et GET /blocks (server/routes/follows.js).
      label.innerHTML = '<span class="dot" style="background:' + f.color + '"></span> ' + escapeHtml(fullName(f.name, f.lastName));
      // Clic sur le nom : ouvre la page de visite de son profil (voir
      // openProfileViewModal, section "PAGE DE VISITE DE PROFIL" plus haut).
      // ⚠️ 2 septembre 2026 : proposé sur toutes les listes de ce panneau,
      // y compris "Bloqués" (consultation en lecture seule, sans effet sur
      // le blocage). L'aperçu (identité, projets, statistiques) étant public
      // pour tout membre identifié (voir canViewProjects,
      // server/routes/profile.js), ça reste sans risque.
      label.style.cursor = 'pointer';
      label.addEventListener('click', function () { openProfileViewModal(f.userId, f.name, f.color); });
      row.appendChild(label);

      if (mode === 'unfollow') {
        var actionsWrap = document.createElement('div');
        actionsWrap.className = 'rowActions';
        actionsWrap.appendChild(buildUnfollowButton(f.followId, f.name, function () {
          loadFollowConnections(); loadFollowingFeed();
        }));
        row.appendChild(actionsWrap);
      } else if (mode === 'block') {
        var blockActionsWrap = document.createElement('div');
        blockActionsWrap.className = 'rowActions';
        blockActionsWrap.appendChild(buildBlockButton(f.userId, f.name, function () {
          loadFollowConnections();
        }));
        row.appendChild(blockActionsWrap);
      } else if (mode === 'unblock') {
        var unblockActionsWrap = document.createElement('div');
        unblockActionsWrap.className = 'rowActions';
        unblockActionsWrap.appendChild(buildUnblockButton(f.blockId, f.name, function () {
          loadFollowConnections();
        }));
        row.appendChild(unblockActionsWrap);
      }

      box.appendChild(row);
    });
  }

  // ⚠️ 10 septembre 2026, demande d'Emilien : les trois listes ne sont plus
  // empilées mais deviennent trois vues exclusives, choisies par les boutons
  // #followsSwitch, avec un titre unique qui reste fixe au-dessus de la zone
  // défilante (voir #profileFollowsPanel dans index.html et styles.css).
  var FOLLOWS_SECTIONS = {
    followers: { btn: 'followsTabFollowers', box: 'followsSectionFollowers', title: 'Abonnés' },
    following: { btn: 'followsTabFollowing', box: 'followsSectionFollowing', title: 'Abonnements' },
    blocked:   { btn: 'followsTabBlocked',   box: 'followsSectionBlocked',   title: 'Bloqués' },
  };
  var followsSection = 'followers';

  function setFollowsSection(name) {
    if (!FOLLOWS_SECTIONS[name]) name = 'followers';
    followsSection = name;
    Object.keys(FOLLOWS_SECTIONS).forEach(function (key) {
      var cfg = FOLLOWS_SECTIONS[key];
      var actif = key === name;
      $(cfg.btn).classList.toggle('active', actif);
      $(cfg.box).classList.toggle('hidden', !actif);
    });
    $('followsPanelTitle').textContent = t(FOLLOWS_SECTIONS[name].title);
    // La position de défilement appartient à la vue qu'on quitte : on repart
    // toujours du haut de la nouvelle, jamais au milieu de la précédente.
    $('followsScroll').scrollTop = 0;
  }

  Object.keys(FOLLOWS_SECTIONS).forEach(function (key) {
    $(FOLLOWS_SECTIONS[key].btn).addEventListener('click', function (e) {
      // Sans ça, le clic remonte jusqu'à l'écouteur « clic en dehors » du
      // document, qui refermerait le panneau qu'on vient d'utiliser.
      e.stopPropagation();
      setFollowsSection(key);
    });
  });

  function renderSettingsFollowers(list) {
    renderNameOnlyList('settingsFollowersList', 'settingsFollowersEmptyHint', list, 'block');
  }

  function renderSettingsFollowing(list) {
    renderNameOnlyList('settingsFollowingList', 'settingsFollowingEmptyHint', list, 'unfollow');
  }

  function renderBlockedUsers(list) {
    renderNameOnlyList('settingsBlockedList', 'settingsBlockedEmptyHint', list, 'unblock');
  }


  // Carte d'un message "Communauté" (profile_posts) de quelqu'un qu'on suit,
  // dans le flux "Suivi" — 1er septembre 2026, demande d'Emilien : « les
  // messages se publient sur son profil, à la fois et dans les fils de la
  // communauté pour les gens qui le suivent ». Même structure visuelle que
  // buildProfilePostCard (mountProfilePostsComposer, plus bas) SAUF : pas de
  // bouton de suppression (pas son message), pièces jointes en lecture
  // seule (buildAttachmentRowReadOnly), et le nom de l'auteur est affiché
  // (buildProfilePostCard ne montre jamais que "toi").
  // Bloquer un auteur (App Store 1.2 / Google Play) : confirmation puis POST /api/blocks existant ; le fil est ensuite rechargé (ses publications et sondages disparaissent).
  function confirmBlockMember(userId, name, onDone) {
    TMT.ui.confirm(t('Bloquer {name} ? Ses publications disparaîtront de votre fil et cette personne ne pourra plus vous suivre tant que vous ne l\'aurez pas débloquée.', { name: name }), { ok: t('Bloquer') }).then(function (ok) {
      if (!ok) return;
      api('POST', '/api/blocks', { blockedId: userId })
        .then(function () { if (onDone) onDone(); loadFollowingFeed(); })
        .catch(function (err) { TMT.ui.confirm(err.message, { ok: 'OK' }); });
    });
  }

  // Appui long (500 ms, TMT.ui.holdDrag, R27) sur une publication d'un autre membre : petite fenêtre centrée à deux choix, chacun confirmé.
  function openPostActions(entry) {
    var name = fullName(entry.userName, entry.userLastName);
    TMT.ui.confirm('', { closeLabel: t('Fermer'), choices: [
      { value: 'report', label: t('Signaler cette publication') },
      { value: 'block', label: t('Bloquer cet auteur') },
    ] }).then(function (choice) {
      if (choice === 'report') {
        TMT.ui.confirm(t('Signaler cette publication à l\'équipe Noèsis ? Elle disparaîtra de votre fil.'), { ok: t('Signaler') }).then(function (ok) {
          if (!ok) return;
          api('POST', '/api/community/posts/' + entry.id + '/report', {})
            .then(function () { loadFollowingFeed(); })
            .catch(function (err) { TMT.ui.confirm(err.message, { ok: 'OK' }); });
        });
      } else if (choice === 'block') {
        confirmBlockMember(entry.userId, name);
      }
    });
  }

  function buildFollowingPostCard(entry) {
    // Mes propres publications défilent désormais dans ce flux, mêlées à celles
    // des membres que je suis (3 septembre 2026, demande d'Emilien) — voir
    // followingFeedForUser, server/lib/community.js. Elles prennent le violet
    // plein pour se repérer d'un coup d'œil sans casser l'ordre chronologique.
    var isMine = !!(profile && entry.userId === profile.id);
    var isAnnouncement = !!entry.isAnnouncement; // annonce Noèsis : ni profil à ouvrir, ni suppression

    var card = document.createElement('div');
    // .feedPost (styles.css, 3 septembre 2026, demande d'Emilien : « le nom
    // des utilisateurs doit toujours s'afficher en entier [...] dans les
    // posts ») : désactive la troncature générique de .discussionMsgAuthor
    // pour CETTE carte précisément — posée qu'on soit l'auteur ou non, sans
    // quoi elle resterait indiscernable de buildPostCard/buildPollCard
    // (Profil, sondages), qui gardent leur troncature.
    card.className = 'discussionMsg feedPost' + (isMine ? ' feedMine' : '');
    // Même repère que dans le fil d'une activité : sert au renvoi précis
    // depuis une notification (voir focusFromNotification).
    card.dataset.postId = entry.id;

    var when = new Date(entry.createdAt);
    var dateLabel = when.toLocaleDateString(dateLocale(), { weekday: 'short', day: '2-digit', month: '2-digit' });
    var timeLabel = pad(when.getHours()) + ':' + pad(when.getMinutes());

    var top = document.createElement('div');
    top.className = 'discussionMsgTop';

    // Clic sur le nom de l'auteur : ouvre sa page de visite de profil
    // (#viewProfileModal / openProfileViewModal, déjà utilisée par
    // renderSearchResults et renderNameOnlyList) — demande d'Emilien du
    // 2 septembre 2026 : « avoir accès directement à leur profil ».
    // Toujours activable ici, contrairement à renderSearchResults (qui doit
    // distinguer Suivre/Demande envoyée/Se désabonner) : une entrée de ce
    // flux ne peut provenir que d'un abonnement accepté avec profil partagé
    // (voir followingFeedForUser, server/lib/community.js), condition qui
    // suffit déjà à canViewProjects côté serveur (server/routes/profile.js).
    // Photo de profil en petit à la place de la pastille de couleur (3
    // septembre 2026, demande d'Emilien : « dans les postes, il doit y avoir
    // à la place du point de couleur la photo de profil en petit ») — même
    // repli sur l'initiale que la zone de découverte, via buildSmallAvatar
    // (ci-dessus, déjà utilisée par renderSearchResults). entry.userAvatar
    // vient de followingFeedForUser (server/lib/community.js), qui ne
    // sélectionnait jusqu'ici que userName/userColor.
    var authorSpan = document.createElement('span');
    authorSpan.className = 'discussionMsgAuthor';
    authorSpan.appendChild(buildSmallAvatar(entry.userAvatar, entry.userName, entry.userColor));
    // Nom complet (prénom + nom de famille) depuis le 3 septembre 2026,
    // sixième passage — entry.userLastName vient de followingFeedForUser
    // (server/lib/community.js), voir fullName() plus haut.
    authorSpan.appendChild(document.createTextNode(
      ' ' + fullName(entry.userName, entry.userLastName) + (isMine ? t(' (vous)') : '')));
    // Ouvrir sa PROPRE page de visite de profil depuis son propre message
    // n'aurait aucun sens : le clic n'est proposé que sur les autres.
    if (!isMine && !isAnnouncement) {
      authorSpan.style.cursor = 'pointer';
      authorSpan.addEventListener('click', function () { openProfileViewModal(entry.userId, entry.userName, entry.userColor); });
      if (TMT.ui.holdDrag) TMT.ui.holdDrag(card, { holdMs: 500, onHold: function () { openPostActions(entry); } });
    }
    top.appendChild(authorSpan);

    var metaSpan = document.createElement('span');
    metaSpan.className = 'meta';
    metaSpan.textContent = dateLabel + ' · ' + timeLabel;
    top.appendChild(metaSpan);

    // La liste séparée de mes messages ayant disparu de cet onglet, c'est ici
    // que je dois pouvoir supprimer les miens — sinon la suppression depuis
    // Communauté disparaîtrait avec elle. Même règle que partout : chacun ne
    // supprime que ses propres traces.
    if (isMine) {
      var del = TMT.ui.removeBtn(null, t('Supprimer ce message'));
      del.addEventListener('click', function () {
        TMT.ui.confirm(t('Supprimer ce message ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
        api('DELETE', '/api/profile/posts/' + entry.id + '?userId=' + profile.id)
          .then(function () { refreshAllProfilePostsComposers(); loadFollowingFeed(); })
          .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
      });
      });
      top.appendChild(del);
    }

    card.appendChild(top);

    var body = document.createElement('div');
    body.className = 'discussionMsgBody';
    // Liens cliquables depuis le 3 septembre 2026, sixième passage — voir
    // linkifyText() plus haut.
    body.appendChild(linkifyText(entry.body));
    card.appendChild(body);

    if (entry.attachments && entry.attachments.length) {
      var attachBox = document.createElement('div');
      attachBox.className = 'attachmentList';
      entry.attachments.forEach(function (att) { attachBox.appendChild(buildAttachmentRowReadOnly(att)); });
      card.appendChild(attachBox);
    }

    return card;
  }

  // 2 septembre 2026 : le flux ne reçoit plus que des messages "Communauté"
  // (profile_posts) depuis le retrait de l'ancienne branche de sessions
  // notées côté serveur (voir followingFeedForUser, server/lib/community.js)
  // — chaque entrée est donc toujours affichée via buildFollowingPostCard.
  //
  // ⚠️ 3 septembre 2026 (discussion "Sondages", débordement signalé) : le flux
  // mêle désormais deux sources, triées ensemble par date décroissante — les
  // messages (inchangés, /community/following-feed) et les SONDAGES des mêmes
  // personnes (/polls/following). C'est la conséquence directe du cadrage
  // d'Emilien : un sondage « est un post qui défile », il n'a donc pas de
  // bloc à lui dans cet onglet, il se lit au milieu des messages.
  //
  // Deux précautions volontaires :
  //   - AUCUNE ligne de server/lib/community.js n'a été touchée. La fusion se
  //     fait ici, côté client, à partir de deux réponses. Le jour où
  //     Communauté voudra une seule réponse serveur, pollsForFollowing()
  //     (server/lib/polls.js) est déjà écrite pour être appelée depuis
  //     followingFeedForUser.
  //   - Le .catch sur l'appel des sondages renvoie une liste vide : une panne
  //     du socle des sondages ne doit pas faire disparaître les messages, qui
  //     eux marchaient très bien avant.
  function loadFollowingFeed() {
    if (!profile) return;
    Promise.all([
      api('GET', '/api/community/following-feed?userId=' + profile.id),
      api('GET', '/api/polls/following?userId=' + profile.id).catch(function () { return []; }),
    ]).then(function (results) {
      var posts = results[0] || [];
      var followedPolls = results[1] || [];
      var merged = posts.map(function (e) { return { at: e.createdAt, kind: 'post', data: e }; })
        .concat(followedPolls.map(function (p) { return { at: p.createdAt, kind: 'poll', data: p }; }));
      // Les deux sources sont déjà triées chacune de son côté ; le tri
      // commun se fait sur la chaîne ISO, comparable telle quelle.
      merged.sort(function (a, b) { return a.at < b.at ? 1 : (a.at > b.at ? -1 : 0); });

      var box = $('followingFeed');
      box.innerHTML = '';
      $('followingFeedEmptyHint').classList.toggle('hidden', merged.length > 0);
      merged.forEach(function (item) {
        box.appendChild(item.kind === 'poll'
          // Violet plein pour les miens, exactement comme buildFollowingPostCard
          // le fait déjà pour mes messages dans ce même flux.
          ? buildPollCard(item.data, loadFollowingFeed, { mineStyle: 'feedMine' })
          : buildFollowingPostCard(item.data));
      });
    });
  }

  // ===================== PROFIL =====================

  // ----- Photo de profil -----
  // Depuis le 29 août 2026 (demande d'Emilien), la photo ne se modifie plus
  // depuis Réglages : cliquer sur l'avatar de la vue principale du Profil
  // ouvre directement le sélecteur de fichier et enregistre aussitôt la
  // nouvelle photo (plus de brouillon en attente ni de bouton "Enregistrer"
  // séparé pour la photo — voir les écouteurs plus bas).
  var MAX_AVATAR_SOURCE_BYTES = 8 * 1024 * 1024; // 8 Mo — garde-fou avant même de tenter de traiter le fichier

  // Bandeau lecture seule affiché en haut de la vue principale du Profil
  // (avatar + nom, voir #profileMain dans index.html). Le nom de famille
  // (facultatif tant qu'un profil créé avant le 29 août 2026 ne l'a pas
  // renseigné) s'affiche accolé au prénom quand il est connu.
  function renderIdentityHeader() {
    if (!profile) return;
    $('identityDisplayName').textContent = profile.lastName ? (profile.name + ' ' + profile.lastName) : profile.name;
    if (profile.avatar) {
      $('avatarDisplayImg').src = profile.avatar;
      $('avatarDisplayImg').classList.remove('hidden');
      $('avatarDisplayInitial').classList.add('hidden');
      $('avatarDisplayCircle').style.background = 'transparent';
      $('avatarRemoveBtn').classList.remove('hidden');
    } else {
      $('avatarDisplayImg').classList.add('hidden');
      $('avatarDisplayImg').removeAttribute('src');
      $('avatarDisplayInitial').classList.remove('hidden');
      $('avatarDisplayInitial').textContent = profile.name ? profile.name.trim().charAt(0).toUpperCase() : '?';
      $('avatarDisplayCircle').style.background = profile.color || 'var(--purple)';
      $('avatarRemoveBtn').classList.add('hidden');
    }
    // Miniature #whoami de la topbar (3 septembre 2026, demande d'Emilien :
    // « remplacer le nom de l'utilisateur en haut à droite par sa photo de
    // profil ») — remplace l'ancien texte #whoamiName. Même logique photo/
    // initiale que l'avatar de la page Profil ci-dessus, juste une cible et
    // une taille différentes (voir .whoamiAvatar, styles.css). Regroupée ici
    // plutôt que dupliquée : tout appelant de renderIdentityHeader() (showApp,
    // saveProfile, changement d'avatar…) tient donc déjà les deux avatars à
    // jour sans code supplémentaire.
    if (profile.avatar) {
      $('whoamiAvatarImg').src = profile.avatar;
      $('whoamiAvatarImg').classList.remove('hidden');
      $('whoamiAvatarInitial').classList.add('hidden');
      $('whoamiAvatar').style.background = 'transparent';
    } else {
      $('whoamiAvatarImg').classList.add('hidden');
      $('whoamiAvatarImg').removeAttribute('src');
      $('whoamiAvatarInitial').classList.remove('hidden');
      $('whoamiAvatarInitial').textContent = profile.name ? profile.name.trim().charAt(0).toUpperCase() : '?';
      $('whoamiAvatar').style.background = profile.color || 'var(--purple)';
    }
  }

  // Recadre l'image choisie en carré (centre), la limite à `size`x`size` et
  // l'encode en JPEG à la qualité donnée — l'avatar n'étant jamais affiché
  // plus grand que 72px, inutile d'envoyer/stocker une photo de plusieurs Mo.
  function resizeImageFile(file, size, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var side = Math.min(img.width, img.height);
          var sx = (img.width - side) / 2, sy = (img.height - side) / 2;
          var canvas = document.createElement('canvas');
          canvas.width = size; canvas.height = size;
          canvas.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, size, size);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // Clic direct sur l'avatar = ouvre le sélecteur de fichier ; la nouvelle
  // photo est enregistrée aussitôt sélectionnée (PUT immédiat), sans passer
  // par le bouton "Enregistrer" de Réglages (retiré de là, voir index.html).
  $('avatarDisplayCircle').addEventListener('click', function () { $('avatarFileInput').click(); });

  $('avatarFileInput').addEventListener('change', function () {
    var file = this.files[0];
    this.value = ''; // permet de resélectionner le même fichier ensuite si besoin
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      $('avatarMsg').textContent = t('Format non supporté — choisis une image PNG, JPEG ou WebP.');
      return;
    }
    if (file.size > MAX_AVATAR_SOURCE_BYTES) {
      $('avatarMsg').textContent = t('Image trop lourde (8 Mo max) — choisis-en une autre.');
      return;
    }
    $('avatarMsg').textContent = t('Traitement de la photo...');
    resizeImageFile(file, 256, 0.82).then(function (dataUrl) {
      return api('PUT', '/api/profile/' + profile.id, { avatar: dataUrl });
    }).then(function (p) {
      saveProfile(p);
      $('avatarMsg').textContent = t('Photo mise à jour.');
    }).catch(function (err) {
      $('avatarMsg').textContent = err.message || t('Impossible de mettre à jour la photo.');
    });
  });

  $('avatarRemoveBtn').addEventListener('click', function () {
    TMT.ui.confirm(t('Retirer la photo de profil ?'), { ok: t('Retirer'), danger: true }).then(function (ok) { if (!ok) return;
    api('PUT', '/api/profile/' + profile.id, { avatar: null })
      .then(function (p) {
        saveProfile(p);
        $('avatarMsg').textContent = t('Photo retirée.');
      })
      .catch(function (err) { $('avatarMsg').textContent = err.message; });
  });
  });

  // Apparence, Sécurité et Import vivent sur une page "Réglages" séparée
  // (échange de vue #profileMain <-> #profileSettingsPanel), ouverte par le
  // bouton "⚙️" à côté du titre "Identité" et refermée par le bouton "←".
  // ===================== NOTIFICATIONS =====================
  // Un seul point rouge, sur l'icône "avion en papier" de Profil : il
  // s'allume dès qu'une invitation d'activité OU une demande de suivi est en
  // attente. Les invitations avaient migré vers l'onglet Activité (avec un
  // second point rouge sur cet onglet) plus tôt le 30 août 2026 ; Emilien a
  // tranché le même jour pour qu'elles restent dans ce panneau — d'où le
  // retour à un point unique. Pas d'appel réseau dédié : alimenté par
  // renderInvitesList/renderFollowRequests ci-dessous, qui chargent déjà ces
  // deux listes par ailleurs (showApp, ouverture du Profil).
  var notifPendingCounts = { invites: 0, followRequests: 0 };
  // 30 sept. 2026 (Gaspard PR·07) : la pastille de la bulle n'était
  // alimentée qu'à l'ouverture de l'app/du Profil — une demande reçue pendant
  // l'usage n'apparaissait pas. On rafraîchit au retour au premier plan et
  // toutes les 60 s tant que l'app est visible.
  function refreshPendingBadges() {
    if (!profile || document.hidden || $('app').classList.contains('hidden')) return;
    loadPendingInvites();
    loadFollowRequests();
    refreshUnreadBadges();
  }
  document.addEventListener('visibilitychange', refreshPendingBadges);
  setInterval(refreshPendingBadges, 60000);
  function refreshNotifDot() {
    var none = notifPendingCounts.invites === 0 && notifPendingCounts.followRequests === 0;
    var profileDot = $('profileNotifDot');
    if (profileDot) profileDot.classList.toggle('hidden', none);
    // Même point rouge sur le prénom de la barre du haut : c'est le seul
    // toujours visible depuis les autres onglets, le Profil n'étant plus
    // dans la barre du bas.
  }

  // ----- Menu des Réglages : une section dépliée à la fois -----
  // Le panneau ⚙️ n'affiche que la liste des titres ; cliquer un titre déplie
  // sa section et referme les autres. Rouvrir Réglages repart toujours de la
  // liste refermée, pour ne pas retomber sur la section consultée la dernière
  // fois sans l'avoir demandé.
  // Cale une section en haut de la zone défilante du panneau — depuis le 9
  // septembre 2026 (fenêtre plein écran), cette zone est #profileSettingsScroll
  // (position: absolute à l'intérieur de #profileSettingsPanel, qui ne défile
  // plus lui-même — voir styles.css) plutôt que le panneau entier : c'est
  // elle qui est le parent de référence des offsetTop de ses sections, pas
  // besoin de calculer des rectangles.
  // On LIT scroll-padding-top sur l'élément au lieu de le figer ici : le
  // navigateur accroche sur (offsetTop - scroll-padding-top), et si notre
  // calcul s'en écartait, l'accrochage re-décalerait la section juste après
  // notre propre défilement.
  function scrollSettingsSectionIntoView(section) {
    var panel = $('profileSettingsScroll');
    if (!panel || !section) return;
    var pad = parseFloat(getComputedStyle(panel).scrollPaddingTop) || 0;
    var top = Math.max(0, section.offsetTop - pad);
    try {
      panel.scrollTo({ top: top, behavior: 'smooth' });
    } catch (e) {
      // Navigateur sans scrollTo({}) : on saute directement, sans animation.
      panel.scrollTop = top;
    }
  }

  // ----- Accordéon imbriqué (9 septembre 2026, réorganisation du panneau
  // Réglages demandée par Emilien — voir noesis-timetracker-parametres.md) -----
  // Trois groupes fusionnent plusieurs anciennes sections en une seule entrée
  // de premier niveau (.settingsGroup, corps .settingsGroupBody) qui contient
  // à son tour plusieurs .settingsSection (mêmes ids, markup inchangé). Les
  // sections restées autonomes (Notifications, Partage, Aide et suggestions)
  // gardent exactement le comportement d'avant : un seul header partage la
  // classe .settingsSectionHeader dans les deux cas (groupe ou section), ce
  // qui permet de réutiliser tel quel tout le CSS existant (.open, chevron,
  // bordure violette) sans dupliquer une seule règle de style.
  //
  // Referme un conteneur (section OU groupe) sans toucher à ses voisins —
  // fonction générique réutilisée par les trois niveaux de remise à zéro
  // ci-dessous.
  function closeSettingsContainer(container) {
    container.classList.remove('open');
    var ownChev = container.querySelector('.settingsSectionHeader .cmpChev');
    if (ownChev) TMT.ui.setChev(ownChev, false);
    var isGroup = container.classList.contains('settingsGroup');
    var body = container.querySelector(isGroup ? '.settingsGroupBody' : '.settingsSectionBody');
    // Le premier .settingsSectionHeader rencontré dans l'ordre du document
    // est toujours celui du conteneur lui-même (son propre bouton précède
    // dans le HTML toute sous-section qu'il contient) — pas besoin de :scope.
    var head = container.querySelector('.settingsSectionHeader');
    if (body) body.classList.add('hidden');
    if (head) head.setAttribute('aria-expanded', 'false');
  }

  // Referme TOUT ce qui est ouvert dans le panneau, y compris les
  // sous-sections d'un groupe fusionné — un groupe rouvert repart donc
  // toujours sans sous-section pré-ouverte, comme le panneau lui-même
  // (convention déjà en vigueur : liste refermée à chaque réouverture).
  // ⚠️ Cible #profileSettingsScroll (et non plus #profileSettingsPanel) pour
  // ce sélecteur d'ENFANTS DIRECTS depuis le 9 septembre 2026 (fenêtre plein
  // écran, discussion Design) : les sections/groupes de premier niveau ne
  // sont plus des enfants directs de #profileSettingsPanel (qui ne contient
  // plus que le bouton "←" et #profileSettingsScroll) — voir index.html et
  // le commentaire de #profileSettingsScroll dans styles.css.
  function closeAllSettingsSections() {
    $('profileSettingsPanel').classList.remove('settingsDrill'); // maquette 25 oct. 2026 : retour à la liste
    if (TMT.paintAiModeValue) TMT.paintAiModeValue(); // la valeur de « Mon IA » suit le mode choisi
    document.querySelectorAll('#settingsParamsCard .settingsParamsCard > .settingsSection, #settingsParamsCard .settingsParamsCard > .settingsGroup').forEach(function (top) {
      closeSettingsContainer(top);
      if (top.classList.contains('settingsGroup')) {
        top.querySelectorAll('.settingsSection').forEach(closeSettingsContainer);
      }
    });
  }

  document.querySelectorAll('#profileSettingsPanel .settingsSectionHeader').forEach(function (head) {
    head.addEventListener('click', function () {
      var container = head.parentElement; // .settingsSection ou .settingsGroup
      if (!container) return;
      var isNested = container.parentElement && container.parentElement.classList.contains('settingsGroupBody');
      var willOpen = !container.classList.contains('open');
      if (isNested) {
        // Sous-section À L'INTÉRIEUR d'un groupe fusionné : une seule
        // ouverte à la fois DANS CE GROUPE, sans jamais refermer le groupe
        // lui-même (resté ouvert) ni toucher aux autres sections/groupes de
        // premier niveau.
        var group = container.parentElement.parentElement; // .settingsGroup
        group.querySelectorAll('.settingsSection').forEach(closeSettingsContainer);
      } else {
        // Titre de premier niveau (section autonome ou groupe fusionné) :
        // comportement inchangé depuis le 2 septembre 2026, un seul ouvert
        // à la fois — referme aussi les sous-sections de tout groupe qu'on
        // vient de refermer au passage.
        closeAllSettingsSections();
      }
      if (!willOpen) return;
      container.classList.add('open');
      TMT.ui.setChev(head.querySelector('.cmpChev'), true);
      var body = container.classList.contains('settingsGroup')
        ? container.querySelector('.settingsGroupBody')
        : container.querySelector('.settingsSectionBody');
      if (body) body.classList.remove('hidden');
      if (body && body.querySelector('#passkeyBlock') && TMT.loadPasskeys) TMT.loadPasskeys(); // liste des appareils Face ID
      if (body && body.querySelector('#settingsDoubleVerif') && TMT.syncDoubleVerif) TMT.syncDoubleVerif(); // état de la double vérification
      head.setAttribute('aria-expanded', 'true');
      // Maquette Réglages (25 oct. 2026) : une section ouverte est un sous-écran (« ‹ Retour » + titre), pas un accordéon.
      if (!isNested) {
        $('settingsSubTitle').textContent = head.querySelector('.sectionTitle').textContent;
        $('profileSettingsPanel').classList.add('settingsDrill');
        $('profileSettingsScroll').scrollTop = 0;
        return;
      }
      // La section/le groupe qu'on vient d'ouvrir se cale en haut du panneau :
      // son contenu est donc visible en entier d'un coup, sans que le bas soit
      // coupé par le bord du panneau (demande d'Emilien, 2 septembre 2026).
      // Fait après le retrait de .hidden, pour que la hauteur prise en
      // compte soit la hauteur DÉPLIÉE.
      scrollSettingsSectionIntoView(container);
    });
  });

  // Réglages est un panneau FLOTTANT depuis le 1er septembre 2026 : il ne
  // remplace plus #profileMain, il se superpose à la page en cours, comme le
  // panneau des invitations. showProfileMain() ne fait donc plus que refermer
  // ce panneau et s'assurer que la page Profil est visible.
  function showProfileMain() {
    closeSettingsPanel();
    $('profileMain').classList.remove('hidden');
    // L'icône "⚙️" redevient neutre dès qu'on quitte la vue Réglages —
    // voir showProfileSettings ci-dessous et .topIconBtn.active (styles.css).
    $('profileSettingsBtn').classList.remove('active');
  }
  function closeSettingsPanel() {
    var panel = $('profileSettingsPanel');
    $('profileSettingsBtn').classList.remove('active');
    // Rien à glisser si le panneau est déjà fermé — cette fonction est
    // appelée par prudence avant l'ouverture de chaque autre panneau
    // flottant (voir plus bas), pas seulement au clic sur "←"/l'icône.
    if (panel.classList.contains('hidden')) return;
    // Fermeture instantanée, comme Profil et Activité.
    panel.classList.add('hidden');
  }

  // Ouvre le panneau flottant des Réglages. Referme d'abord celui des
  // invitations : les deux icônes de la barre du haut s'excluent
  // mutuellement (demande d'Emilien, 1er septembre 2026).
  // ===================== FLUX CALENDRIER DES ÉCHÉANCES =====================
  // Discussion "Calendrier des clôtures" (4 septembre 2026). Section
  // Profil > Réglages > Calendrier. Le serveur fait tout le travail
  // (server/lib/calendarfeed.js) ; ici on ne fait qu'afficher l'état et
  // déclencher les trois gestes : créer, régénérer, désactiver.
  //
  // ⚠️ Aucun partage natif (navigator.share) sur cette adresse, contrairement
  // au bloc "Partage" juste à côté : cette URL vaut mot de passe, et une
  // feuille de partage système invite précisément à l'envoyer à quelqu'un.
  // Copie explicite seulement, avec l'avertissement écrit au-dessus.
  function renderCalendarFeedState(state) {
    loadExternalCalendar();
    loadExternalCalendarSettings();
    var section = $('calendarFeedSection');
    if (!section) return;
    // Fonction éteinte côté serveur : la section n'apparaît pas du tout.
    // Elle est désactivée par défaut, c'est le cas normal tant qu'Emilien
    // n'a pas posé NOESIS_CALENDAR_FEED=1 chez l'hébergeur.
    if (!state || !state.enabled) { section.classList.add('hidden'); return; }
    section.classList.remove('hidden');
    // 8 oct. 2026 : les boutons Apple/Google sont toujours visibles ; le lien
    // n'est créé (donc rien n'est exporté) qu'au clic sur l'un d'eux.
    $('calendarFeedOff').classList.add('hidden');
    $('calendarFeedOn').classList.remove('hidden');
    // Même correctif défensif que pour les trois boutons plus bas : cette
    // ligne de « dernière lecture » n'est plus dans index.html, et l'écrire
    // sans garde faisait échouer tout le rendu de la section.
    var calFeedLastAccess = $('calendarFeedLastAccess');
    if (state.hasFeed) {
      $('calendarFeedUrl').value = state.url || '';
      if (calFeedLastAccess) calFeedLastAccess.textContent = state.lastAccessAt
        ? t('Dernière lecture par un calendrier : ') + new Date(state.lastAccessAt).toLocaleString(dateLocale())
        : t('Jamais relu par un calendrier pour le moment.');
    } else {
      $('calendarFeedUrl').value = '';
      if (calFeedLastAccess) calFeedLastAccess.textContent = '';
    }
  }

  // Activités (et leurs pôles) à exporter dans le calendrier : curseurs,
  // même composant que les notifications. Tout est activé par défaut.
  var calExportOpen = {};
  function renderCalendarExportList(data) {
    var wrap = $('calendarExportList'), rows = $('calendarExportRows');
    if (!wrap || !rows) return;
    rows.innerHTML = '';
    var acts = (data && data.activities) || [];
    wrap.classList.toggle('hidden', !acts.length);
    function row(label, checked, disabled, indent, onChange) {
      var r = document.createElement('div'); r.className = 'notifRow';
      if (indent) r.style.paddingLeft = '18px';
      var l = document.createElement('span'); l.className = 'notifRowLabel'; l.textContent = label;
      var sw = document.createElement('label'); sw.className = 'toggleSwitch';
      var inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = checked; inp.disabled = disabled; inp.setAttribute('role', 'switch'); inp.setAttribute('aria-label', label);
      inp.addEventListener('change', function () { onChange(inp.checked); });
      var tr = document.createElement('span'); tr.className = 'toggleSwitchTrack';
      sw.appendChild(inp); sw.appendChild(tr); r.appendChild(l); r.appendChild(sw);
      rows.appendChild(r);
    }
    function save(activityId, poleKey, included) {
      api('PUT', '/api/calendar/export-selection', { activityId: activityId, poleKey: poleKey, included: included })
        .then(renderCalendarExportList)
        .catch(function (err) { $('calendarFeedMsg').textContent = err.message; refreshCalendarExportList(); });
    }
    acts.forEach(function (a) {
      var open = !!calExportOpen[a.id] && a.included;
      var r = document.createElement('div'); r.className = 'notifRow';
      var l = document.createElement('div'); l.setAttribute('role', 'button'); l.tabIndex = 0; l.className = 'notifRowLabel calExportName';
      l.style.cssText = 'flex:1;cursor:pointer';
      l.style.display = 'flex'; l.style.alignItems = 'center';
      var ln = document.createElement('span'); ln.textContent = a.name; l.appendChild(ln); l.appendChild(TMT.ui.chev(open));
      l.addEventListener('click', function (ev) { ev.stopPropagation(); if (!a.included) return; calExportOpen[a.id] = !open; renderCalendarExportList(data); });
      var sw = document.createElement('label'); sw.className = 'toggleSwitch';
      var inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = a.included; inp.setAttribute('role', 'switch'); inp.setAttribute('aria-label', a.name);
      inp.addEventListener('change', function () {
        // Désélectionnée : repliée. Resélectionnée : dépliée, tous les pôles cochés (serveur).
        calExportOpen[a.id] = inp.checked;
        save(a.id, '', inp.checked);
      });
      var tr = document.createElement('span'); tr.className = 'toggleSwitchTrack';
      sw.appendChild(inp); sw.appendChild(tr); r.appendChild(l); r.appendChild(sw);
      rows.appendChild(r);
      if (open) a.poles.forEach(function (p) {
        row(p.label, p.included, false, true, function (v) { save(a.id, p.key, v); });
      });
    });
  }
  function refreshCalendarExportList() {
    api('GET', '/api/calendar/export-selection').then(renderCalendarExportList).catch(function () {});
  }

  function refreshCalendarFeedSection() {
    if (!profile) return;
    $('calendarFeedMsg').textContent = '';
    api('GET', '/api/calendar/feed?userId=' + encodeURIComponent(profile.id))
      .then(function (st) { renderCalendarFeedState(st); if (st && st.enabled) refreshCalendarExportList(); })
      // Une panne de ce flux ne doit jamais empêcher Réglages de s'ouvrir :
      // la section se referme, tout le reste du panneau est intact.
      .catch(function () { renderCalendarFeedState(null); });
  }

  function issueCalendarFeed(msgText) {
    var msg = $('calendarFeedMsg');
    msg.textContent = t('Création du lien...');
    return api('POST', '/api/calendar/feed', { userId: profile.id })
      .then(function (state) {
        renderCalendarFeedState(state);
        refreshCalendarExportList();
        msg.textContent = t(msgText);
      })
      .catch(function (err) { msg.textContent = err.message; });
  }

  // Infobulle commune : <button class="infoTipBtn" data-tip="texte"> ; bulle ouverte au clic, fermée par reclic ou clic ailleurs.
  (function () {
    var pop = null, cur = null;
    function close() { if (pop) { pop.remove(); pop = null; } if (cur) { cur.setAttribute('aria-expanded', 'false'); cur = null; } }
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.infoTipBtn');
      if (!b) { if (!(pop && pop.contains(e.target))) close(); return; }
      e.preventDefault(); e.stopPropagation();
      var same = cur === b; close(); if (same) return;
      pop = document.createElement('div'); pop.className = 'infoTipPop'; pop.setAttribute('role', 'tooltip');
      pop.textContent = t(b.getAttribute('data-tip') || '');
      var card = b.closest('.settingsFlat') || b.closest('.extCalRulesBlock') || b.parentNode;
      card.style.position = 'relative'; card.appendChild(pop);
      pop.style.top = (b.getBoundingClientRect().bottom - card.getBoundingClientRect().top + 6) + 'px';
      cur = b; b.setAttribute('aria-expanded', 'true');
    });
  })();
  // Agenda externe (lecture) : Noèsis lit les plages occupées de plusieurs flux ICS pour alléger la liste du jour.
  var externalCalendarListOpen = false;
  function renderExternalCalendarUrls(urls) {
    var btn = $('externalCalendarListBtn');
    var box = $('externalCalendarList');
    if (!btn || !box) return;
    urls = urls || [];
    var rb = $('extCalRulesBlock');
    if (rb) {
      rb.classList.toggle('hidden', !urls.length);
      rb.querySelectorAll('input,button.cmpAdd,#extCalSettingsSaveBtn,.extCalSeg button,.historyRowIconBtn').forEach(function (el) { el.disabled = !urls.length; });
    }
    btn.classList.toggle('hidden', !urls.length);
    if (!urls.length) { externalCalendarListOpen = false; box.classList.add('hidden'); box.innerHTML = ''; return; }
    TMT.ui.toggleLabel(btn, t('URL enregistrées') + ' (' + urls.length + ')', externalCalendarListOpen);
    box.classList.toggle('hidden', !externalCalendarListOpen);
    box.innerHTML = '';
    urls.forEach(function (u) {
      var row = document.createElement('div');
      row.className = 'externalCalendarRow';
      var txt = document.createElement('span');
      txt.className = 'externalCalendarRowUrl';
      txt.textContent = u.icsUrl;
      txt.title = u.icsUrl;
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'cmpRemove cmpRemove--corner';
      del.setAttribute('aria-label', t('Supprimer cette adresse'));
      del.addEventListener('click', function () {
        TMT.confirmDelete({
          title: t('Supprimer cette adresse ?'),
          text: t('Noèsis ne lira plus cet agenda.'),
          onConfirm: function () {
            return api('DELETE', '/api/calendar/external/' + u.id + '?userId=' + profile.id)
              .then(function (res) { renderExternalCalendarUrls(res && res.urls); });
          }
        });
      });
      row.appendChild(txt); row.appendChild(del);
      box.appendChild(row);
    });
  }
  function loadExternalCalendar() {
    if (!profile || !$('externalCalendarUrl')) return;
    api('GET', '/api/calendar/external?userId=' + profile.id)
      .then(function (res) { renderExternalCalendarUrls(res && res.urls); })
      .catch(function () {});
  }
  // Capacité par jour selon l'agenda : RÈGLES « si le titre contient … -> aucune tâche / temps limité » (heures affichées, minutes stockées).
  var extCalRules = [];
  function extCalRulesFromDom() {
    var out = [];
    var rows = $('extCalRules').querySelectorAll('.extCalRule');
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var mode = r.dataset.mode === 'limit' ? 'limit' : 'none';
      var h = r.querySelector('.extCalHrs').value.trim().replace(',', '.');
      out.push({ words: r.querySelector('input[type=text]').value, mode: mode, maxMinutes: mode === 'limit' && h !== '' ? Math.round(Number(h) * 60) : null });
    }
    return out;
  }
  function renderExtCalRules() {
    var box = $('extCalRules');
    if (!box) return;
    box.innerHTML = '';
    extCalRules.forEach(function (rule, idx) {
      var row = document.createElement('div');
      row.className = 'extCalRule extCalRuleBox';
      row.dataset.mode = rule.mode === 'limit' ? 'limit' : 'none';
      var lab = document.createElement('label');
      lab.className = 'extCalLbl';
      lab.textContent = t('Si le titre contient');
      var words = document.createElement('input');
      words.type = 'text'; words.className = 'calendarFeedUrl'; words.autocomplete = 'off';
      words.placeholder = idx === 0 ? t('vacances, congé') : t('bureau');
      words.value = Array.isArray(rule.words) ? rule.words.join(', ') : (rule.words || '');
      var line = document.createElement('div');
      line.className = 'extCalLine';
      var seg = document.createElement('div');
      seg.className = 'extCalSeg cmpSeg';
      var hrs = document.createElement('input');
      hrs.type = 'number'; hrs.className = 'calendarFeedUrl extCalHrs'; hrs.min = '0'; hrs.max = '24'; hrs.step = '0.5';
      hrs.setAttribute('inputmode', 'decimal'); hrs.placeholder = t('max. h');
      hrs.value = rule.maxMinutes == null ? '' : rule.maxMinutes / 60;
      function setMode(m) {
        row.dataset.mode = m;
        hrs.classList.toggle('hidden', m !== 'limit');
        seg.querySelectorAll('button').forEach(function (bt) {
          var on = bt.dataset.m === m;
          bt.classList.toggle('on', on); bt.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      }
      [['none', t('Aucune tâche')], ['limit', t('Temps limité')]].forEach(function (o) {
        var bt = document.createElement('button');
        bt.type = 'button'; bt.dataset.m = o[0]; bt.textContent = o[1];
        bt.addEventListener('click', function () { setMode(o[0]); });
        seg.appendChild(bt);
      });
      setMode(row.dataset.mode);
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'cmpRemove cmpRemove--corner';
      del.setAttribute('aria-label', t('Supprimer cette règle'));
      del.addEventListener('click', function () {
        extCalRules = extCalRulesFromDom();
        extCalRules.splice(idx, 1);
        renderExtCalRules();
      });
      line.appendChild(seg); line.appendChild(hrs);
      row.appendChild(del); row.appendChild(lab); row.appendChild(words); row.appendChild(line);
      box.appendChild(row);
    });
    var rb = $('extCalRulesBlock');
  }
  function loadExternalCalendarSettings() {
    if (!profile || !$('extCalRules')) return;
    api('GET', '/api/calendar/external-settings?userId=' + profile.id).then(function (s) {
      if (!s) return;
      extCalRules = s.rules || [];
      renderExtCalRules();
    }).catch(function () {});
  }
  if ($('extCalAddRuleBtn')) $('extCalAddRuleBtn').addEventListener('click', function () {
    extCalRules = extCalRulesFromDom();
    if (extCalRules.length >= 20) { $('extCalSettingsMsg').textContent = t('Vous pouvez créer 20 règles au maximum.'); return; }
    extCalRules.push({ words: [], mode: 'none', maxMinutes: null });
    renderExtCalRules();
  });
  // 18 oct. 2026 : enregistrement automatique (plus de bouton) : 600 ms après la dernière frappe / le dernier clic sur une règle.
  var extCalSaveTimer = null, extCalSaveSeq = 0;
  function saveExtCalNow() {
    if (!profile) return;
    var msg = $('extCalSettingsMsg');
    var seq = ++extCalSaveSeq;
    api('PUT', '/api/calendar/external-settings', {
      userId: profile.id,
      rules: extCalRulesFromDom(),
      defaultMinutes: null // 18 oct. 2026 : plafond « tous les autres jours » supprimé (les heures par jour se règlent déjà dans la feuille des activités)
    }).then(function () { if (seq === extCalSaveSeq) msg.textContent = t('Enregistré.'); })
      .catch(function (err) { if (seq === extCalSaveSeq) msg.textContent = err.message; });
  }
  function scheduleExtCalSave() {
    $('extCalSettingsMsg').textContent = '';
    clearTimeout(extCalSaveTimer);
    extCalSaveTimer = setTimeout(saveExtCalNow, 600);
  }
  if ($('extCalRulesBlock')) {
    $('extCalRulesBlock').addEventListener('input', function (e) { if (e.target.closest('input')) scheduleExtCalSave(); });
    $('extCalRulesBlock').addEventListener('click', function (e) { if (e.target.closest('.extCalSeg button, .historyRowIconBtn')) setTimeout(scheduleExtCalSave, 0); });
    $('extCalRulesBlock').addEventListener('focusout', function (e) { if (e.target.closest('input') && extCalSaveTimer) { clearTimeout(extCalSaveTimer); extCalSaveTimer = null; saveExtCalNow(); } });
  }
  $('externalCalendarListBtn').addEventListener('click', function () {
    externalCalendarListOpen = !externalCalendarListOpen;
    loadExternalCalendar();
  });
  $('externalCalendarSaveBtn').addEventListener('click', function () {
    if (!profile) return;
    var msg = $('externalCalendarMsg');
    var url = $('externalCalendarUrl').value.trim();
    msg.textContent = '';
    if (!url) { msg.textContent = t('Collez d\u2019abord l\u2019adresse de votre agenda.'); return; }
    api('POST', '/api/calendar/external', { userId: profile.id, icsUrl: url })
      .then(function (res) {
        msg.textContent = t('Agenda enregistré.');
        $('externalCalendarUrl').value = '';
        renderExternalCalendarUrls(res && res.urls);
      })
      .catch(function (err) { msg.textContent = err.message; });
  });

  $('calendarFeedCreateBtn').addEventListener('click', function () {
    if (!profile) return;
    issueCalendarFeed('Lien créé. Collez-le dans votre calendrier comme un abonnement.');
  });

  // ⚠️ 10 septembre 2026 — CORRECTIF BLOQUANT, hors périmètre de ce chantier.
  //
  // La section Calendrier d'index.html a été simplifiée (son commentaire sur
  // place le dit : les deux raccourcis Apple/Google sont « désormais les SEULS
  // gestes disponibles ici »), ce qui a retiré #calendarFeedRenewBtn,
  // #calendarFeedRevokeBtn, #calendarFeedCopyBtn et #calendarFeedLastAccess —
  // mais les écouteurs ci-dessous, eux, sont restés.
  //
  // Or ils sont posés AU CHARGEMENT DU SCRIPT : `$('calendarFeedRenewBtn')`
  // renvoyait null, `.addEventListener` levait une TypeError, et **tout app.js
  // à partir de cette ligne cessait de s'exécuter** — l'application entière ne
  // démarrait plus, ni onboarding ni écran principal, sur un écran vide.
  // Reproduit en bac à sable sur les fichiers tels qu'ils étaient sur le
  // disque, AVANT toute modification de ce chantier.
  //
  // Correctif volontairement MINIMAL et réversible : les quatre références
  // deviennent défensives, elles ne décident pas si ces boutons doivent
  // revenir ou disparaître pour de bon — c'est une question produit qui
  // appartient aux discussions Calendrier/Paramètres. Si le balisage revient,
  // ces écouteurs se rebranchent tout seuls, sans rien changer ici.
  var calFeedRenewBtn = $('calendarFeedRenewBtn');
  if (calFeedRenewBtn) calFeedRenewBtn.addEventListener('click', function () {
    if (!profile) return;
    TMT.ui.confirm(t("Régénérer l'adresse ? L'ancienne cessera immédiatement de fonctionner, et vous devrez refaire l'abonnement sur chaque appareil."), { ok: t('Régénérer') }).then(function (ok) { if (!ok) return;
    issueCalendarFeed('Lien créé. Collez-le dans votre calendrier comme un abonnement.');
  });
  });

  var calFeedRevokeBtn = $('calendarFeedRevokeBtn');
  if (calFeedRevokeBtn) calFeedRevokeBtn.addEventListener('click', function () {
    if (!profile) return;
    TMT.ui.confirm(t("Désactiver le calendrier ? L'adresse cesse de fonctionner et les échéances disparaîtront de votre agenda."), { ok: t('Désactiver') }).then(function (ok) { if (!ok) return;
    api('DELETE', '/api/calendar/feed?userId=' + encodeURIComponent(profile.id))
      .then(function (state) {
        renderCalendarFeedState(state);
        $('calendarFeedMsg').textContent = t('Calendrier désactivé.');
      })
      .catch(function (err) { $('calendarFeedMsg').textContent = err.message; });
  });
  });

  var calFeedCopyBtn = $('calendarFeedCopyBtn');
  if (calFeedCopyBtn) calFeedCopyBtn.addEventListener('click', function () {
    var url = $('calendarFeedUrl').value;
    if (!url) return;
    var msg = $('calendarFeedMsg');
    var done = function () { msg.textContent = t('Copié — collez-le dans votre calendrier.'); };
    var failed = function () { msg.textContent = t('Impossible de copier automatiquement — sélectionne le texte à la main.'); };
    // legacyCopy() est le repli déjà utilisé par le bloc "Partage"
    // (déclaration de fonction, donc hissée : elle est définie plus bas dans
    // ce fichier mais parfaitement appelable ici).
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(function () { if (legacyCopy(url)) done(); else failed(); });
      return;
    }
    if (legacyCopy(url)) done(); else failed();
  });

  // Raccourcis d'abonnement en un clic (7 septembre 2026, demande d'Emilien).
  // 'webcal:' est le schéma standard pour une souscription calendrier : le
  // système d'exploitation (ou le navigateur) route ce schéma vers l'app de
  // calendrier par défaut sans jamais charger de page — assigner
  // location.href ne fait donc PAS quitter Réglages, contrairement à un lien
  // http normal. On dérive ce lien de l'adresse déjà affichée plutôt que de
  // refaire un appel serveur : c'est la même adresse, juste un autre schéma.
  function calendarFeedWebcalUrl() {
    var url = $('calendarFeedUrl').value;
    return url ? url.replace(/^https:/, 'webcal:') : '';
  }

  // Crée le lien au premier clic (jamais avant) puis appelle cb(webcalUrl).
  function ensureCalendarFeedThen(cb) {
    if (!profile) return;
    var webcal = calendarFeedWebcalUrl();
    if (webcal) { cb(webcal); return; }
    $('calendarFeedMsg').textContent = t('Création du lien...');
    api('POST', '/api/calendar/feed', { userId: profile.id })
      .then(function (state) {
        renderCalendarFeedState(state);
        $('calendarFeedMsg').textContent = '';
        cb(calendarFeedWebcalUrl());
      })
      .catch(function (err) { $('calendarFeedMsg').textContent = err.message; });
  }

  $('calendarFeedAppleBtn').addEventListener('click', function () {
    ensureCalendarFeedThen(function (webcal) { if (webcal) window.location.href = webcal; });
  });

  $('calendarFeedGoogleBtn').addEventListener('click', function () {
    // Fenêtre ouverte tout de suite (clic utilisateur) pour ne pas être bloquée après l'appel réseau.
    var w = window.open('about:blank', '_blank');
    ensureCalendarFeedThen(function (webcal) {
      var url = 'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent(webcal);
      if (w) { try { w.opener = null; } catch (e) {} w.location.href = url; } else window.location.href = url;
    });
  });

  function showProfileSettings() {
    if (TMT.paintAiModeValue) TMT.paintAiModeValue();
    closeNotifPanel();
    closeFollowsPanel();
    // Quatrième panneau flottant de la barre supérieure depuis le 4 septembre
    // 2026 (Projets) : l'exclusion mutuelle passe de trois à quatre.
    closeProjectsPanel();
    closeAllSettingsSections();
    // #profileSettingsScroll est la zone qui défile depuis le 9 septembre
    // 2026 (fenêtre plein écran) — #profileSettingsPanel lui-même ne défile
    // plus (voir styles.css).
    $('profileSettingsScroll').scrollTop = 0;
    // Le panneau ne passe plus par openProfile() : c'est donc lui qui doit
    // rafraîchir SES propres commandes (thème coché, langue cochée, adresse
    // de partage). Sans ça, après un rechargement de page, la langue et le
    // thème actifs n'apparaissaient plus cochés.
    renderLangSwitch();
    renderShareSettings();
    var settingsPanelEl = $('profileSettingsPanel');
    settingsPanelEl.classList.remove('hidden');
    $('profileSettingsScroll').scrollTop = 0;
    // Ouverture instantanée, comme Profil et Activité (retrait de .hidden seul).
    // Violette tant que Réglages est la vue affichée (1er septembre 2026,
    // demande d'Emilien : même comportement "sélectionné = violet" que les
    // onglets de la barre du bas).
    $('profileSettingsBtn').classList.add('active');
    loadActivityTab(); // section « Activités » (ancien onglet Activité, chantier B)
    renderNotificationsSection();
    if (TMT.renderAiModeSection) TMT.renderAiModeSection();
    refreshCalendarFeedSection();
  }
  // Le bouton "⚙️" a vécu dans .topbar du 31 août au 2 septembre 2026
  // (demande d'Emilien), accessible depuis n'importe quel onglet — puis
  // Emilien a précisé, le 2 septembre (deuxième passage), qu'il voulait ces
  // icônes sur la page Profil elle-même (voir index.html, .identityHeader) :
  // il n'est donc plus nécessaire d'ouvrir explicitement #tab-profile avant
  // de basculer sur la vue Réglages, le bouton n'étant de toute façon visible
  // que lorsque Profil est déjà affiché.
  // Ancien onglet Activité (retiré le 20 oct. 2026) : ses fonctions vivent dans Réglages > « Activités ».
  function openActivitiesSettings() { showProfileSettings(); }
  TMT.openActivitiesSettings = openActivitiesSettings;
  $('profileSettingsBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    if ($('profileSettingsPanel').classList.contains('hidden')) showProfileSettings();
    else closeSettingsPanel();
  });

  // Croix de fermeture (26 septembre 2026, demande d'Emilien : « remplacer
  // flèche desktop + swipe tactile par une croix ✕ + clic sur le fond, même
  // mécanisme qu'Activité »). Elle a pris la place du « ← » flottant, dans le
  // bandeau plutôt qu'en surimpression — voir index.html et styles.css.
  // L'écouteur, lui, est rigoureusement le même qu'avant.
  // « Quitter sans enregistrer ? » si l'identité, une activité en cours de modification, une catégorie en cours de modification ou un mot de passe saisi n'est pas enregistré ; sinon fermeture directe.
  function settingsHasUnsaved() {
    if (!$('settingsSaveBtn').disabled) return true;
    if (document.querySelector('.activityEditBubble .activityEditActions .cmpBtn:not(:disabled)')) return true;
    if (catEditState && catEditState.activityId != null && (catEditState.name !== catEditState.label || catEditState.desc !== catEditState.description) && document.querySelector('.catEditForm:not(.activityEditBubble)')) return true;
    return ['settingsCurrentPin', 'settingsNewPin', 'settingsNewPinConfirm'].some(function (id) { var el = $(id); return !!(el && el.value); });
  }
  $('settingsCloseBtn').addEventListener('click', function () { TMT.ui.fermerAvecConfirmation(closeSettingsPanel, settingsHasUnsaved); });

  // Clic sur la zone « en dehors » qui entoure la carte : referme, comme
  // #activityPage (voir son propre écouteur, même forme exacte). Le test
  // `e.target === panel` est indispensable : sans lui, n'importe quel clic
  // à l'intérieur de la carte remonterait jusqu'ici et refermerait le panneau
  // qu'on vient d'ouvrir.
  //
  // ⚠️ Ce geste n'est atteignable que sur écran large : la carte est plafonnée
  // à 480px, il reste donc des marges cliquables de part et d'autre. Sur
  // téléphone elle occupe toute la largeur et rien ne dépasse — la croix est
  // alors le seul moyen de fermeture, d'où le retrait de son ancien masquage
  // sur pointeur tactile (styles.css). Activité vit exactement la même
  // situation depuis le 3 septembre 2026.
  // (Clic sur le fond retiré le 19 oct. 2026 : seule la croix ferme Réglages.)

  // ⚠️ Le geste de retour tactile (balayage gauche → droite sur le panneau,
  // 9 septembre 2026) a été RETIRÉ le 26 septembre 2026 à la demande d'Emilien,
  // en même temps que le « ← » qu'il remplaçait au doigt. La croix du bandeau
  // le remplace sur tous les appareils — un seul geste à apprendre, le même
  // que pour fermer une activité. Ses écouteurs touchstart/touchend sur
  // #profileSettingsPanel sont supprimés, pas neutralisés : le panneau ne
  // capte plus aucun événement tactile de son côté.

  // Referme le panneau des Réglages au clic n'importe où en dehors de lui (ou
  // de son icône) — même mécanisme que le panneau des invitations. Devenu
  // inatteignable en pratique depuis le passage plein écran (le panneau
  // couvre tout l'écran, plus de "dehors" à cliquer) : laissé tel quel
  // plutôt que retiré, sans effet sur le comportement, au cas où une future
  // ouverture partielle le rendrait de nouveau pertinent. ⚠️ Le panneau
  // lui-même a déménagé hors de .settingsWrap le 9 septembre 2026 (voir son
  // nouvel emplacement, juste avant </main> dans index.html) — le clic
  // dedans doit donc être vérifié séparément de .settingsWrap (qui ne
  // contient plus que l'icône ⚙️), sans quoi tout clic à l'intérieur du
  // panneau plein écran refermerait celui-ci immédiatement.
  // ⚠️ Correctif du 10 septembre 2026 (signalé par Emilien, porté depuis le
  // chantier Paramètres lors de la réconciliation du même jour) : les modales de
  // documents légaux (#legalTermsModal, #privacyPolicyModal,
  // #legalNoticesModal) sont volontairement placées au niveau du <body>,
  // hors de #profileSettingsPanel (voir leur commentaire dans index.html —
  // nécessaire pour échapper au display: none de #app/du panneau). Ce clic
  // « en dehors » les considérait donc comme un clic hors Réglages : cliquer
  // la croix d'une de ces modales (ou n'importe où dedans) refermait
  // Réglages en plus de la modale, renvoyant Emilien jusqu'au Profil. Ces
  // trois modales ne sont jamais ouvertes que depuis Réglages : un clic
  // dedans doit rester sans effet sur le panneau lui-même.
  // 19 oct. 2026 (Émilien) : Réglages ne se ferme QUE par la croix ✕. L'ancien écouteur « clic hors du panneau » est
  // retiré : un clic sur une bascule dont la ligne était reconstruite (cible détachée du DOM) refermait la page.

  // ===================== NOTIFICATIONS PUSH (Réglages) =====================
  // 1er septembre 2026, demande d'Emilien : recevoir une notification sur le
  // téléphone quand quelqu'un écrit dans le fil d'une activité partagée,
  // invite sur une activité, ou demande à suivre. Côté serveur :
  // server/lib/push.js + server/routes/push.js ; côté réception :
  // le bloc "push" de public/sw.js.
  //
  // Refonte du 10 septembre 2026 (demande d'Emilien) : la section Notifications
  // de Réglages ne porte plus de bouton "Activer/Désactiver" ni "Envoyer un
  // test" (supprimés). L'ABONNEMENT du navigateur (par APPAREIL — voir
  // push_subscriptions dans server/db.js) est désormais déclenché
  // automatiquement par autoSubscribePushOnLogin(), appelée juste après la
  // création d'un profil ou la connexion à un profil existant sur cet
  // appareil (voir proceedAfterProfile()) : un clic sur "Créer"/"Valider le
  // code" est un geste utilisateur suffisant pour que le navigateur accepte
  // la demande d'autorisation, sans exiger de bouton dédié. Ce que Réglages
  // affiche maintenant, ce sont deux PRÉFÉRENCES par PROFIL (pas par
  // appareil, voir server/db.js) : une bascule "Communauté" et une bascule
  // par activité — pour choisir QUELLES notifications arrivent, l'abonnement
  // lui-même n'étant plus un réglage visible. Les invitations, demandes de
  // suivi et notifications de l'application elle-même restent toujours
  // actives (aucune bascule pour elles).

  var pushPublicKey = null;    // clé VAPID du serveur, chargée une seule fois
  var pushServerEnabled = null; // null = pas encore su

  // La clé VAPID voyage en base64url ; l'API du navigateur attend un tableau
  // d'octets. Conversion standard, rien de spécifique à Noèsis.
  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(base64);
    var output = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
    return output;
  }

  // Le navigateur sait-il faire des notifications push du tout ? (Un onglet
  // Safari sur iPhone répond non tant que l'app n'est pas installée sur
  // l'écran d'accueil.)
  function pushSupported() {
    return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
  }

  function currentPushSubscription() {
    if (!pushSupported()) return Promise.resolve(null);
    return navigator.serviceWorker.ready
      .then(function (reg) { return reg.pushManager.getSubscription(); })
      .catch(function () { return null; });
  }

  function loadPushConfig() {
    if (pushServerEnabled !== null) return Promise.resolve();
    return api('GET', '/api/push/public-key')
      .then(function (data) { pushServerEnabled = !!data.enabled; pushPublicKey = data.publicKey || null; })
      .catch(function () { pushServerEnabled = false; });
  }

  // Abonne CET appareil, sans aucun message affiché — appelée automatiquement
  // (voir plus bas) ou en filet de sécurité au premier clic sur une bascule
  // (voir ensurePushSubscribedForToggle) si l'appel automatique n'a pour une
  // raison quelconque pas abouti (hors-ligne au moment de la création du
  // profil, par exemple). Ne lève jamais : résout `false` sur tout échec ou
  // refus, `true` si l'appareil est abonné (déjà ou à l'instant).
  function subscribePushSilently() {
    if (!pushSupported() || !profile) return Promise.resolve(false);
    return loadPushConfig().then(function () {
      if (!pushServerEnabled) return false;
      if (Notification.permission === 'denied') return false;
      return currentPushSubscription().then(function (existing) {
        // 30 sept. 2026 (Gaspard CO·15) : un appareil déjà abonné côté
        // navigateur n'était jamais ré-enregistré côté serveur (base
        // réinitialisée, profil récupéré, abonnement purgé sur 404/410) :
        // plus aucune notification sans qu'il y paraisse. POST /push/subscribe
        // est idempotent (upsert sur l'endpoint) — on le rejoue à chaque appel.
        if (existing) {
          return api('POST', '/api/push/subscribe', { userId: profile.id, subscription: existing.toJSON() })
            .then(function () { return true; });
        }
        return Notification.requestPermission().then(function (permission) {
          if (permission !== 'granted') return false;
          return navigator.serviceWorker.ready.then(function (reg) {
            // userVisibleOnly est obligatoire : c'est l'engagement que chaque
            // push affichera bien une notification visible, et non un
            // traitement silencieux en arrière-plan. Les navigateurs
            // refusent sans.
            return reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(pushPublicKey),
            });
          }).then(function (sub) {
            return api('POST', '/api/push/subscribe', { userId: profile.id, subscription: sub.toJSON() })
              .then(function () { return true; });
          });
        });
      });
    }).catch(function () { return false; });
  }

  // Appelée juste après la création d'un profil OU la connexion à un profil
  // existant sur cet appareil (voir proceedAfterProfile()) — le seul moment
  // où le navigateur accepte la demande d'autorisation, puisqu'elle suit
  // directement un geste de la personne. Volontairement "fire-and-forget" :
  // ne doit jamais retarder ni faire échouer la suite de l'onboarding (même
  // principe que server/lib/push.js : une notification — ou son réglage — ne
  // doit jamais faire échouer l'action qui l'a déclenchée).
  function autoSubscribePushOnLogin() {
    subscribePushSilently();
  }

  // Filet de sécurité : si cet appareil n'est pour une raison ou une autre
  // pas encore abonné au moment où la personne touche une bascule (l'appel
  // automatique à la connexion a pu échouer, ou n'a pas encore eu lieu sur un
  // profil créé avant ce chantier), on tente l'abonnement à cet instant — un
  // clic sur une bascule est lui aussi un geste utilisateur valable. Ne
  // bloque jamais l'enregistrement de la préférence elle-même : voir les
  // appelants plus bas.
  function ensurePushSubscribedForToggle() {
    if (!pushSupported() || !pushServerEnabled) return Promise.resolve();
    return currentPushSubscription().then(function (existing) {
      if (existing) return;
      if (Notification.permission === 'denied') {
        $('pushMsg').textContent = t("Les notifications sont bloquées pour ce site dans les réglages de votre navigateur.");
        return;
      }
      return subscribePushSilently().then(function (ok) {
        if (!ok) $('pushMsg').textContent = t("Impossible d'activer les notifications.");
      });
    }).catch(function () { /* la préférence se sauvegarde quand même, voir les appelants */ });
  }

  // Liste des activités avec bascule on/off (remplace le bouton "Activer les
  // notifications" — demande d'Emilien du 10 septembre 2026 : « le nom de
  // chaque activité créée par l'utilisateur et un bouton on/off »).
  function renderNotifyActivityList(acts) {
    var box = $('notifActivityList');
    if (!box) return;
    box.innerHTML = '';
    if (acts.length === 0) {
      box.innerHTML = '<p class="hint">' + t('Aucune activité ajoutée pour l\'instant.') + '</p>';
      return;
    }
    acts.forEach(function (a) {
      var row = document.createElement('div');
      row.className = 'notifRow';
      row.innerHTML = '<span class="notifRowLabel">' + escapeHtml(a.name) + '</span>' +
        '<label class="toggleSwitch"><input type="checkbox" data-activity-id="' + a.id + '" role="switch" aria-label="' + escapeHtml(a.name) + '"' + (a.notifyEnabled ? ' checked' : '') + '><span class="toggleSwitchTrack"></span></label>';
      box.appendChild(row);
    });
  }

  // Met la section Notifications de Réglages dans l'état réel : message
  // d'aide si l'appareil/le serveur ne peut pas faire de push, sinon la
  // bascule "Communauté" + la liste des activités. Appelée à chaque
  // ouverture de Réglages, comme l'ancien refreshPushSection : l'autorisation
  // peut avoir été retirée depuis les réglages du navigateur entre-temps.
  function renderNotificationsSection() {
    var msg = $('pushMsg');
    var communityToggle = $('notifCommunityToggle');
    var activityList = $('notifActivityList');
    if (!msg || !communityToggle || !activityList) return;

    msg.textContent = '';
    communityToggle.disabled = true;
    communityToggle.checked = false;
    activityList.innerHTML = '';

    if (!pushSupported()) {
      msg.textContent = t('Cet appareil ne gère pas les notifications.');
      return;
    }

    loadPushConfig().then(function () {
      if (!pushServerEnabled) {
        msg.textContent = t('Les notifications ne sont pas configurées sur ce serveur.');
        return;
      }
      if (Notification.permission === 'denied') {
        msg.textContent = t('Les notifications sont bloquées pour ce site dans les réglages de votre navigateur.');
        return;
      }
      communityToggle.disabled = false;
      // Préférences relues depuis le serveur plutôt que le profil mis en
      // cache localement (voir saveProfile) : certains chemins de connexion
      // (set-pin) ne renvoient pas communityNotifyEnabled — sans cette
      // relecture, la bascule pourrait afficher un état obsolète.
      api('GET', '/api/profile/' + profile.id).then(function (p) {
        communityToggle.checked = !!p.communityNotifyEnabled;
      }).catch(function () { communityToggle.checked = true; });
      api('GET', '/api/activities?userId=' + profile.id).then(renderNotifyActivityList).catch(function () {});
    });
  }

  // ⚠️ Gardes défensives (incident du 10 septembre 2026) : ces deux éléments
  // sont posés dans index.html (voir le commentaire au-dessus de
  // #notifCommunityToggle dans ce fichier). Un décalage entre app.js et
  // index.html — HTML pas encore redéployé, ou perdu par une synchronisation
  // (OneDrive) — a fait planter TOUT le script au chargement (un
  // $(...).addEventListener sur null, en haut du fichier, empêchait la
  // moindre ligne suivante de s'exécuter : plus aucun profil ne pouvait
  // ouvrir l'app, connecté ou non, jusqu'à ce que ce fichier soit corrigé).
  // Ce garde-fou ne remplace pas la correction du HTML : il évite seulement
  // qu'un futur décalage du même genre reproduise une panne totale — au pire,
  // la section Notifications resterait inerte, sans rien casser d'autre.
  var notifCommunityToggleEl = $('notifCommunityToggle');
  if (notifCommunityToggleEl) {
    notifCommunityToggleEl.addEventListener('change', function () {
      if (!profile) return;
      var checkbox = this;
      var enabled = checkbox.checked;
      checkbox.disabled = true;
      ensurePushSubscribedForToggle(); // lancé sans l'attendre : une permission ou un service worker qui ne répond pas ne doit pas bloquer la case
      Promise.resolve().then(function () {
        return api('PUT', '/api/profile/' + profile.id + '/notify-community', { enabled: enabled });
      }).catch(function (err) {
        checkbox.checked = !enabled;
        $('pushMsg').textContent = err.message || t("Impossible d'activer les notifications.");
      }).then(function () { checkbox.disabled = false; });
    });
  }

  var notifActivityListEl = $('notifActivityList');
  if (notifActivityListEl) {
    notifActivityListEl.addEventListener('change', function (e) {
      var checkbox = e.target.closest('input[type="checkbox"][data-activity-id]');
      if (!checkbox || !profile) return;
      var activityId = checkbox.dataset.activityId;
      var enabled = checkbox.checked;
      checkbox.disabled = true;
      ensurePushSubscribedForToggle(); // lancé sans l'attendre : une permission ou un service worker qui ne répond pas ne doit pas bloquer la case
      Promise.resolve().then(function () {
        return api('PUT', '/api/activities/' + activityId, { notifyEnabled: enabled });
      }).catch(function (err) {
        checkbox.checked = !enabled;
        $('pushMsg').textContent = err.message || t("Impossible d'activer les notifications.");
      }).then(function () { checkbox.disabled = false; });
    });
  }

  // Clic sur une notification alors que l'app est déjà ouverte : le service
  // worker nous envoie l'adresse à ouvrir plutôt que de lancer une deuxième
  // fenêtre (voir notificationclick dans public/sw.js).
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (event) {
      if (event.data && event.data.type === 'NOTIFICATION_CLICK') openTabFromNotification(event.data.url);
    });
  }

  // ----- Renvoi à l'endroit EXACT de la notification -----
  // 2 septembre 2026, demande d'Emilien : « lorsqu'une notification apparaît
  // sur le téléphone et que l'utilisateur clique dessus, cela renvoie
  // exactement à l'endroit précis de la notification ».
  //
  // L'adresse portée par la notification décrit sa cible (voir la section
  // "Adresses de renvoi" dans server/lib/push.js) :
  //   ?notif=activity&activityId=..&messageId=..  le message d'un fil d'activité
  //   ?notif=post&postId=..                       une publication du flux Suivi
  //   ?notif=invite / ?notif=follow               les panneaux du Profil
  // Les deux anciennes formes (community/profile) restent acceptées : un
  // téléphone dont l'app n'a pas encore été rechargée continue d'envoyer
  // celles-là, et elles doivent rester utilisables.
  //
  // Deux chemins d'arrivée, même fonction : l'app était fermée (elle s'ouvre
  // sur l'adresse, voir showApp) ou déjà ouverte (le service worker nous
  // transmet l'adresse par message, voir notificationclick dans sw.js).

  // Le contenu visé n'est presque jamais dans le DOM au moment du clic : il
  // faut d'abord que l'onglet charge ses données depuis le serveur. On attend
  // donc que l'élément apparaisse, sans bloquer, et on abandonne au bout de
  // ~4 s (contenu supprimé entre-temps, ou trop ancien pour être encore dans
  // la liste chargée) — dans ce cas on est simplement au bon endroit, sans
  // surbrillance, ce qui reste correct.
  // Attend qu'un élément apparaisse dans le DOM (le contenu visé arrive du
  // serveur, il n'est jamais là au moment du clic sur la notification), puis
  // appelle `done`. Abandonne silencieusement au bout de ~4 s.
  function whenElementReady(selector, done, tries) {
    tries = tries === undefined ? 40 : tries;
    var el = document.querySelector(selector);
    if (el) { done(el); return; }
    if (tries <= 0) return;
    setTimeout(function () { whenElementReady(selector, done, tries - 1); }, 100);
  }

  function focusWhenReady(selector, tries) {
    whenElementReady(selector, function (el) { focusElement(el); }, tries);
  }

  // 28 septembre 2026 (discussion Notifications, décisions d'Emilien — voir
  // noesis-timetracker-notifications-deep-link.md) : cible précise d'abord,
  // puis repli sur un conteneur si elle n'apparaît pas (élément traité
  // entre-temps depuis un autre appareil, publication trop ancienne...).
  // Le repli n'est tenté qu'une fois la cible précise abandonnée (~4 s).
  function focusWhenReadyOr(selector, fallbackSelector) {
    var tries = 40;
    (function poll() {
      var el = document.querySelector(selector);
      if (el) { focusElement(el); return; }
      if (tries-- <= 0) { if (fallbackSelector) focusWhenReady(fallbackSelector, 10); return; }
      setTimeout(poll, 100);
    })();
  }

  // Ouvre une activité précise du volet Objectifs depuis une notification.
  // switchTab('goals') déclenche loadGoalsTab(), qui affiche la Page 1 une
  // fois la liste des activités chargée. Au démarrage à froid (cache vide),
  // loadGoalsTab() et openGoalsPeriodFromNotification() lançaient chacune
  // leur propre refreshActivities() : si la seconde répondait la première,
  // la Page 1 s'affichait PAR-DESSUS l'activité ouverte (constaté en bac à
  // sable le 28 sept. 2026). On attend donc que la liste soit en cache —
  // la Page 1 a alors déjà été posée par loadGoalsTab() — avant d'ouvrir
  // l'activité, qui passe ainsi toujours en dernier.
  function openGoalsActivityFromNotification(activityId, category, periodNumber) {
    var tries = 60;
    (function poll() {
      var list = TMT.getActivitiesCache && TMT.getActivitiesCache();
      if (list && list.length) {
        setTimeout(function () { TMT.openGoalsPeriodFromNotification(activityId, category, periodNumber); }, 0);
        return;
      }
      if (tries-- > 0) setTimeout(poll, 100);
    })();
  }

  // Tâche visée par le rappel de 6 h : on ouvre l'onglet Tâches (Feuille de route) et on surligne la ligne [data-task-id] dès qu'elle est affichée (les secteurs y sont repliés : la ligne n'existe qu'une fois son secteur déplié).
  function focusGoalsTaskFromNotification(activityId, taskId) {
    if (TMT.switchTab) TMT.switchTab('tasks');
    focusWhenReady('#goalsTodayView [data-task-id="' + taskId + '"]', 40);
  }

  // Identifiant issu de l'adresse d'une notification (entier ou UUID de
  // profil), filtré avant d'être injecté dans un sélecteur CSS — jamais de
  // texte arbitraire (guillemets, crochets...).
  function notifIdParam(params, name) {
    var v = String(params.get(name) || '');
    return /^[A-Za-z0-9-]{1,64}$/.test(v) ? v : null;
  }

  function focusElement(el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // Halo violet bref : dans un fil de vingt messages, sans ça on ne sait pas
    // lequel a déclenché la notification. Retiré tout seul — c'est un repère,
    // pas un état.
    el.classList.add('notifHighlight');
    setTimeout(function () { el.classList.remove('notifHighlight'); }, 2400);
  }

  // Ouvre le panneau flottant des invitations/demandes de suivi du Profil,
  // exactement comme le clic sur son icône (mêmes exclusions mutuelles).
  function openNotifPanelForNotification() {
    openProfile();
    closeSettingsPanel();
    closeFollowsPanel();
    closeProjectsPanel();
    $('profileNotifPanel').classList.remove('hidden');
    $('profileNotifBtn').classList.add('active');
  }

  // Annonce diffusee a tous (30 sept. 2026, scripts/send-announcement.js) :
  // fenetre modale avec le texte COMPLET, affichee une seule fois par profil
  // (marquee « vue » des l'affichage). force=true (?notif=announcement) rouvre
  // la derniere annonce meme deja vue.
  var announcementShowing = false;
  function showAnnouncement(force) {
    var modal = $('announcementModal');
    if (!profile || !modal || announcementShowing || !modal.classList.contains('hidden')) return;
    announcementShowing = true;
    api('GET', '/api/announcements/pending' + (force ? '?latest=1' : '')).then(function (data) {
      var a = data && data.announcement;
      if (!a) return;
      $('announcementModalTitle').textContent = a.title;
      $('announcementModalBody').textContent = a.body;
      modal.classList.remove('hidden');
      api('POST', '/api/announcements/' + a.id + '/seen', {}).catch(function () {});
    }).catch(function () {}).then(function () { announcementShowing = false; });
  }
  $('announcementModalClose').addEventListener('click', function () {
    $('announcementModal').classList.add('hidden');
  });
  $('announcementModal').addEventListener('click', function (e) {
    if (e.target === $('announcementModal')) $('announcementModal').classList.add('hidden');
  });
  document.addEventListener('visibilitychange', function () {
    // Pas d'annonce par-dessus une saisie en cours (clavier ouvert) : elle reviendra au prochain retour.
    var ae = document.activeElement;
    if (document.visibilityState === 'visible' && !(ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName))) showAnnouncement(false);
  });

  function openTabFromNotification(url) {
    var params = null;
    try {
      params = new URL(url, location.origin).searchParams;
    } catch (err) {
      return;
    }
    var target = params.get('notif');
    if (!target) return;

    // L'adresse est nettoyée tout de suite : un rechargement ultérieur ne doit
    // pas rejouer la même bascule.
    if (location.search.indexOf('notif=') !== -1) {
      history.replaceState(null, '', location.pathname);
    }

    if (target === 'announcement') { showAnnouncement(true); return; }

    // Module désactivé (Réglages > Modules) : la notification est ignorée sans erreur.
    var NOTIF_MODULES = { activity: ['roadmap', 'sharing'], post: ['community'], follow: ['community'], community: ['community'], profile: ['community'],
      invite: ['sharing'], drivesync: ['roadmap', 'ai'], taskassigned: ['roadmap'], trade: ['trade'] };
    if ((NOTIF_MODULES[target] || []).some(function (m) { return !modOn(m); })) return;

    // Nouvel achat Trade Tracker (POST /api/trade-events -> push.js#notifyTradePurchase) : ouvre la page plein écran Trade Tracker.
    if (target === 'trade') {
      if (TMT.openTrade) { TMT.openTrade(); focusWhenReady('#tradePageTitle', 20); }
      return;
    }

    if (target === 'activity') {
      // 20 oct. 2026 : l'écran Discussion n'existe plus (retiré le 15 oct.). Une ancienne notification de
      // message d'activité (?notif=activity) ouvre l'écran le plus proche : la Page 2 de cette activité.
      var activityId = notifIdParam(params, 'activityId');
      switchTab('goals');
      if (activityId) openGoalsActivityFromNotification(activityId, null, null);
      return;
    }

    // Rappel d'échéance (adresse ?notif=activity ; l'ancien ?notif=subproject des notifications déjà reçues va au même endroit) :
    // les sous-projets n'ont plus d'écran, on ouvre la Page 2 de l'activité, comme 'activity' ci-dessus.
    if (target === 'subproject') {
      var dueActivityId = notifIdParam(params, 'activityId');
      switchTab('goals');
      if (dueActivityId) openGoalsActivityFromNotification(dueActivityId, null, null);
      return;
    }

    // Publication (28 septembre 2026, décision d'Emilien — discussion
    // Notifications) : on atterrit sur le PROFIL DE L'AUTEUR, onglet
    // Publications, sa nouvelle publication surlignée — plus sur le flux
    // Suivi de Communauté. authorId est ajouté à l'adresse par
    // server/lib/push.js#notifyCommunityPost ; data-post-id est posé par
    // Paramètres & Profil dans buildViewProfilePostCard() (contrat entre
    // segments). Sans authorId (notification reçue avant cette mise à
    // jour) : ancien comportement, flux Suivi de Communauté.
    if (target === 'post') {
      var postId = notifIdParam(params, 'postId');
      var postAuthorId = notifIdParam(params, 'authorId');
      switchTab('community');
      if (postAuthorId && profile && String(postAuthorId) !== String(profile.id)) {
        // Nom/couleur inconnus ici : l'en-tête se complète dès la réponse de
        // /profile/:id/public (renderViewProfileIdentity). Si /public répond
        // après le passage sur Publications, openProfileViewModal rattrape
        // déjà ce cas (chargement des publications dans son .then()).
        openProfileViewModal(postAuthorId, '', null);
        setViewProfileSection('messages');
        if (postId) focusWhenReadyOr('#viewProfilePostsList [data-post-id="' + postId + '"]', '#viewProfileMessagesSection');
        return;
      }
      if (postId) focusWhenReady('#followingFeed [data-post-id="' + postId + '"]');
      return;
    }

    if (target === 'invite') {
      openNotifPanelForNotification();
      loadPendingInvites();
      focusWhenReady('#invitesList');
      return;
    }

    // Demande de suivi (28 septembre 2026, décision d'Emilien) : la demande
    // PRÉCISE est surlignée — followId ajouté par push.js, data-follow-id
    // posé par Paramètres & Profil dans renderFollowRequests(). Repli sur la
    // liste entière si la ligne n'existe plus (demande déjà traitée
    // ailleurs) ou si followId est absent (ancienne notification).
    if (target === 'follow') {
      var followId = notifIdParam(params, 'followId');
      openNotifPanelForNotification();
      loadFollowRequests();
      if (followId) focusWhenReadyOr('#followRequestsList [data-follow-id="' + followId + '"]', '#followRequestsList');
      else focusWhenReady('#followRequestsList');
      return;
    }

    // Surveillance Drive (16 oct. 2026) : tâches ajoutées/proposées depuis le dossier ; ouvre la page
    // Ajouter de l'activité (qui affiche le pop-up des tâches ajoutées). Voir objectifs-document-taches.js.
    if (target === 'drivesync') {
      var dsActivityId = notifIdParam(params, 'activityId');
      switchTab('goals');
      if (dsActivityId && window.TMT && TMT.openDocTasksForActivity) TMT.openDocTasksForActivity(String(dsActivityId));
      return;
    }

    // 5 oct. 2026 (Emilien) : tâche attribuée par un autre membre (server/lib/taskassignnotif.js).
    // Destination : Feuille de route, page 2, détail de la période (objectif périodique + hebdomadaires)
    // où la tâche est répertoriée, semaine surlignée.
    if (target === 'taskassigned') {
      var taActivityId = notifIdParam(params, 'activityId');
      var taCategory = params.get('category');
      var taPeriod = Number(params.get('periodNumber'));
      var taWeek = Number(params.get('weekIndex'));
      switchTab('goals');
      if (!taActivityId) return;
      if (taCategory && taPeriod) {
        openGoalsActivityFromNotification(taActivityId, taCategory, taPeriod);
        if (taWeek >= 1 && taWeek <= 53) focusWhenReady('#goalWeekCard' + taWeek, 60);
      } else {
        openGoalsActivityFromNotification(taActivityId, null, null);
        var taTask = notifIdParam(params, 'taskId');
        if (taTask) focusGoalsTaskFromNotification(taActivityId, taTask);
      }
      return;
    }

    // Anciennes adresses, encore envoyées par les notifications déjà reçues
    // avant cette mise à jour.
    if (target === 'community') { switchTab('community'); return; }
    if (target === 'profile') { openProfile(); return; }
  }

  // "Abonnés & Abonnements" (1er septembre 2026, demande d'Emilien : «
  // déplacer la section abonnés et abonnements des réglages vers le bouton
  // abonnement dans le profil »). Vivait dans Réglages depuis le 30 août
  // 2026 (#profileSettingsPanel). Devenue une icône dédiée dans
  // .identityHeader le 2 septembre 2026 (demande d'Emilien : « créer un
  // icône simple pour abonnés et abonnements [...] à gauche de l'icône
  // invitation [...] qu'une fois sélectionné, il exclut invitation et
  // paramètres ») — même principe que .notifWrap/.settingsWrap : panneau
  // flottant ancré sous sa propre icône, exclusion mutuelle avec les deux
  // autres (voir closeFollowsPanel plus bas, et closeNotifPanel/
  // closeSettingsPanel qui l'appellent désormais aussi à leur ouverture).
  // loadFollowConnections() (inchangée, toujours scopée à l'appelant) n'est
  // appelée qu'à l'ouverture effective du panneau — pas à chaque ouverture
  // du Profil.
  // ⚠️ 29 septembre 2026 (décision d'Emilien) : ce n'est plus un panneau
  // flottant ancré sous son icône mais une FENÊTRE, « dans le même style que
  // les profils des autres utilisateurs ou que les membres de la fenêtre
  // d'activité ». Conséquences sur ce bloc :
  //   - plus de bascule ouvert/fermé au clic sur le carré : le carré OUVRE,
  //     la croix (ou le fond) FERME — comme toute autre fenêtre de l'app ;
  //   - l'écouteur « clic en dehors » sur document a été SUPPRIMÉ, pas
  //     seulement neutralisé : .followsWrap n'existe plus, donc son
  //     `closest()` aurait toujours renvoyé null et la fenêtre se serait
  //     refermée au premier clic à l'intérieur d'elle-même ;
  //   - la classe « active » sur le carré n'a plus de sens (la fenêtre
  //     recouvre la page), mais closeFollowsPanel la retire encore par
  //     sécurité, au cas où un autre appelant l'aurait posée.
  // Tout le reste est inchangé : setFollowsSection('followers') au démarrage
  // (convention du 10 septembre : on rouvre toujours sur « Abonnés ») et
  // loadFollowConnections() à l'ouverture effective seulement.
  $('profileFollowsBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    closeSettingsPanel();
    closeNotifPanel();
    closeProjectsPanel();
    setFollowsSection('followers');
    loadFollowConnections();
    $('profileFollowsPanel').classList.remove('hidden');
  });
  function closeFollowsPanel() {
    $('profileFollowsPanel').classList.add('hidden');
    $('profileFollowsBtn').classList.remove('active');
  }
  $('followsPanelClose').addEventListener('click', closeFollowsPanel);
  $('profileFollowsPanel').addEventListener('click', function (e) {
    if (e.target === $('profileFollowsPanel')) closeFollowsPanel();
  });

  // Bascule l'affichage du panneau déroulant (#profileNotifPanel) listant
  // invitations et demandes de suivi en attente — sur demande d'Emilien (29
  // août 2026), c'est désormais le SEUL endroit où ces deux listes sont
  // visibles (elles ne sont plus affichées en permanence sur la vue
  // principale du Profil). stopPropagation() évite que le clic soit aussi
  // capté par l'écouteur "clic en dehors" juste en dessous, qui refermerait
  // le panneau aussitôt ouvert.
  // Icône "violette quand sélectionnée" comme les onglets de la barre du bas
  // (1er septembre 2026, demande d'Emilien) : la classe "active" suit
  // l'ouverture/fermeture du panneau, aussi bien au clic sur l'icône qu'à la
  // fermeture "en dehors" juste en dessous — voir .topIconBtn.active dans
  // styles.css.
  function closeNotifPanel() {
    $('profileNotifPanel').classList.add('hidden');
    $('profileNotifBtn').classList.remove('active');
  }

  // ⚠️ 29 septembre 2026 : fenêtre, plus panneau flottant — voir le
  // commentaire détaillé du carré « Abonnés » juste au-dessus, qui vaut mot
  // pour mot ici (pas de bascule, écouteur « clic en dehors » supprimé et non
  // neutralisé, .notifWrap n'existant plus).
  $('profileNotifBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    {
      closeSettingsPanel(); closeFollowsPanel(); closeProjectsPanel();
      // ⚠️ 10 septembre 2026 : ces deux listes n'étaient rechargées qu'à
      // l'ouverture du Profil (openProfile). Une invitation ou une demande de
      // suivi arrivée depuis restait invisible tant qu'on ne quittait pas le
      // Profil pour y revenir — et, depuis ce chantier, le panneau affichait
      // alors « Aucune invitation ni demande de suivi. » alors qu'il y en
      // avait. Rechargées à l'ouverture du panneau, comme le fait déjà son
      // voisin Abonnés & Abonnements avec loadFollowConnections().
      loadPendingInvites();
      loadFollowRequests();
    }
    $('profileNotifPanel').classList.remove('hidden');
  });
  $('notifPanelClose').addEventListener('click', closeNotifPanel);
  $('profileNotifPanel').addEventListener('click', function (e) {
    if (e.target === $('profileNotifPanel')) closeNotifPanel();
  });

  // « Enregistrer » gris et inactif tant que rien n'a changé, violet dès qu'il y a un changement (maquette Réglages, 25 oct. 2026).
  var identityBaseline = '';
  function identityState() {
    return JSON.stringify(['settingsName', 'settingsLastName', 'settingsPhone', 'settingsEmail'].map(function (id) { return $(id).value.trim(); })
      .concat([$('settingsContactShareEmail').checked, $('settingsContactSharePhone').checked]));
  }
  var identityJustSaved = false; // vrai juste après un enregistrement réussi : le bouton pâle dit « Enregistré » jusqu'à la prochaine modification
  function syncIdentitySaveState(resetBaseline) {
    if (resetBaseline) identityBaseline = identityState();
    var dirty = identityState() !== identityBaseline;
    if (dirty) identityJustSaved = false;
    $('settingsSaveBtn').disabled = !dirty;
    $('settingsSaveBtn').classList.toggle('cmpBtnInactif', !dirty);
    $('settingsSaveBtn').textContent = (!dirty && identityJustSaved) ? t('Enregistré') : t('Enregistrer');
  }
  // Le message d'erreur sous le formulaire doit se voir : rouge du système, amené à l'écran (il restait sous le bouton fixe).
  function showIdentityMsg(text, isError) {
    var m = $('settingsMsg'); m.textContent = text; m.style.color = isError ? 'var(--danger)' : '';
    if (text && isError && m.scrollIntoView) m.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  // Partage du score : enregistré à l'instant (route à part), pas par « Enregistrer ».
  $('settingsScoreShared').addEventListener('change', function () {
    var box = $('settingsScoreShared'); var shared = box.checked;
    api('PUT', '/api/profile/score-sharing', { shared: shared })
      .then(function () { profile.scoreShared = shared; })
      .catch(function () { box.checked = !shared; });
  });

  // Montrer mes autres communautés aux membres : enregistré à l'instant, comme le score.
  $('settingsCommunitiesShown').addEventListener('change', function () {
    var box = $('settingsCommunitiesShown'); var shared = box.checked;
    api('PUT', '/api/profile/communities-sharing', { shared: shared })
      .then(function () { profile.communitiesShown = shared; })
      .catch(function () { box.checked = !shared; });
  });

  ['settingsName', 'settingsLastName', 'settingsPhone', 'settingsEmail', 'settingsContactShareEmail', 'settingsContactSharePhone'].forEach(function (id) {
    $(id).addEventListener('input', function () { showIdentityMsg('', false); syncIdentitySaveState(false); });
    $(id).addEventListener('change', function () { syncIdentitySaveState(false); });
  });
  TMT.ui.dockEnregistrer($('settingsSaveBtn'), $('profileSettingsPanel')); // R50 : Enregistrer décollé, à la place de la barre des volets
  $('settingsSaveBtn').addEventListener('click', function () {
    $('settingsSaveBtn').disabled = true;
    // La photo ne fait plus partie de ce formulaire (voir plus haut,
    // avatarDisplayCircle/avatarFileInput) — seuls nom/nom de famille/
    // téléphone/email sont envoyés ici. lastName/phone/email ne sont inclus
    // dans le payload que s'ils sont renseignés : un champ laissé vide (cas
    // courant pour un profil créé avant l'ajout de ces champs, le 29 août
    // 2026) n'est donc pas envoyé, plutôt que d'être refusé par le serveur
    // (qui interdit d'enregistrer une valeur vide sur ces champs une fois
    // qu'ils existent — voir server/routes/profile.js).
    // Seuls les champs MODIFIÉS sont validés et envoyés : un ancien téléphone au format non conforme ne bloque plus l'enregistrement du courriel.
    var payload = { name: $('settingsName').value.trim() };
    var lastName = $('settingsLastName').value.trim();
    var phone = $('settingsPhone').value.trim();
    var email = $('settingsEmail').value.trim();
    if (lastName && lastName !== String(profile.lastName || '')) payload.lastName = lastName;
    if (phone && phone !== String(profile.phone || '') && !Saisie.isValidPhone(phone)) { showIdentityMsg(t(MSG_PHONE), true); syncIdentitySaveState(false); return; } // 01 : refus côté client (le serveur refuse aussi)
    if (phone && phone !== String(profile.phone || '')) payload.phone = phone;
    if (email && email.toLowerCase() !== String(profile.email || '').toLowerCase() && !Saisie.isValidEmail(email)) { showIdentityMsg(t(MSG_EMAIL), true); syncIdentitySaveState(false); return; }
    if (email && email !== String(profile.email || '')) payload.email = email;
    // contactShareEmail/contactSharePhone : contrairement à lastName/phone/
    // email ci-dessus, une case à cocher a toujours un état défini (cochée
    // ou non) — envoyée systématiquement, jamais omise du payload.
    payload.contactShareEmail = $('settingsContactShareEmail').checked;
    payload.contactSharePhone = $('settingsContactSharePhone').checked;
    api('PUT', '/api/profile/' + profile.id, payload)
      .then(function (p) {
        // saveProfile(p) appelle déjà renderIdentityHeader(), qui met à jour
        // #identityDisplayName ET la miniature #whoami (voir plus haut) — la
        // ligne "$('whoamiName')..." devenue inutile depuis le 3 septembre
        // 2026 (remplacement du nom en topbar par une photo) a été retirée.
        saveProfile(p);
        showIdentityMsg(t('Profil mis à jour.'), false);
        identityJustSaved = true;
        syncIdentitySaveState(true);
      })
      .catch(function (err) { showIdentityMsg(err.message || t('Enregistrement impossible.'), true); })
      .finally(function () { syncIdentitySaveState(false); });
  });

  // ----- Apparence : thème sombre unique (le sélecteur clair/sombre a été retiré le 30 sept. 2026) -----
  // Un profil encore enregistré en 'light' est basculé une fois côté serveur (couleurs d'activités adaptées par la route existante).
  function migrateLightThemeProfile() {
    if (!profile || profile.theme !== 'light') return;
    api('PUT', '/api/profile/' + profile.id, { theme: 'dark' })
      .then(function (p) { saveProfile(p); refreshActivities().then(renderActivityGrid); })
      .catch(function () { /* réessayé au prochain démarrage */ });
  }

  // ----- Langue (français / anglais) -----
  // Un rechargement complet de la page suit l'enregistrement : c'est le
  // moyen le plus sûr de tout remettre dans la bonne langue d'un coup
  // (textes statiques ET listes déjà rendues), plutôt que de retraduire à
  // chaud une interface déjà construite — d'autant que le dictionnaire ne
  // traduit que dans le sens français -> anglais.
  document.querySelectorAll('#langSwitch .themeBtn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var chosen = btn.dataset.langChoice;
      if (chosen === currentLang) return;
      $('langMsg').textContent = '';
      api('PUT', '/api/profile/' + profile.id, { lang: chosen })
        .then(function (p) {
          // Le serveur doit confirmer la nouvelle langue. S'il renvoie autre
          // chose (ou rien du tout), c'est qu'il tourne encore sur la version
          // d'avant la mise à jour : on le dit clairement au lieu de recharger
          // dans l'ancienne langue, ce qui donnait l'impression que le bouton
          // ne faisait rien.
          if (p.lang !== chosen) {
            $('langMsg').textContent = t('Impossible de changer la langue pour le moment.');
            return;
          }
          saveProfile(p);
          $('langMsg').textContent = t('Langue mise à jour.');
          location.reload();
        })
        .catch(function (err) { $('langMsg').textContent = err.message; });
    });
  });

  // ----- Face ID : activer sur cet appareil, liste des appareils, retrait (Réglages > Sécurité) -----
  function renderPasskeys(list) {
    var box = $('passkeyList');
    if (!box) return;
    box.innerHTML = '';
    if (!list.length) { var none = document.createElement('p'); none.className = 'hint'; none.textContent = t('Aucun appareil pour l’instant.'); box.appendChild(none); return; }
    list.forEach(function (k) {
      var row = document.createElement('div');
      row.className = 'passkeyRow';
      var name = document.createElement('span');
      name.className = 'passkeyName';
      name.textContent = k.label || t('Appareil');
      var meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = new Date(k.createdAt).toLocaleDateString(dateLocale());
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'cmpRemove'; del.setAttribute('aria-label', t('Retirer'));
      del.addEventListener('click', function () {
        TMT.ui.confirm(t('Retirer Face ID de cet appareil ?') + '\n' + t('Vous pourrez toujours vous connecter avec le code reçu par courriel.'), { ok: t('Retirer'), danger: true, closeLabel: t('Fermer') }).then(function (yes) {
          if (!yes) return;
          withReauth(function () { return api('DELETE', '/api/passkey/' + k.id); }, t('Confirmez votre identité pour retirer Face ID.'), t('Retirer')).then(function (r) { if (!r) return; renderPasskeys(r.passkeys || []); try { localStorage.removeItem('noesis_passkey_device'); } catch (e) {} }).catch(function (err) { $('passkeyMsg').textContent = err.message; });
        });
      });
      row.appendChild(name); row.appendChild(meta); row.appendChild(del);
      box.appendChild(row);
    });
  }
  // Revérification récente (moins de 5 min) exigée pour activer ou retirer Face ID : si le serveur la réclame, même fenêtre que l'export (mot de passe ou code courriel), puis nouvel essai.
  function withReauth(call, msg, okLabel) {
    return call().catch(function (err) {
      if (!(err && err.needsReauth)) throw err;
      return askReauth(msg, okLabel).then(function (body) {
        if (body === false) return null;
        return api('POST', '/api/session/reauth', body).then(call);
      });
    });
  }
  // Active Face ID sur cet appareil : options, création de la clé par l'appareil, vérification. Rend la liste des appareils (null si annulé).
  // quiet : activation silencieuse (fin de l'arrivée) ; si une revérification est réclamée, on saute sans ouvrir de fenêtre.
  TMT.passkeyActivate = function (quiet) {
    var opts = function () { return api('POST', '/api/passkey/register/options', {}); };
    return (quiet ? opts().catch(function (err) { if (err && err.needsReauth) return null; throw err; }) : withReauth(opts, t('Confirmez votre identité pour activer Face ID.'), t('Activer')))
      .then(function (r) { return r ? TMT.passkey.create(r.options) : null; })
      .then(function (cred) { return cred ? api('POST', '/api/passkey/register/verify', { response: cred, label: TMT.passkey.deviceName() }) : null; })
      .then(function (r) {
        if (!r) return null;
        try { localStorage.setItem('noesis_passkey_device', '1'); localStorage.removeItem('noesis_passkey_declined'); } catch (e) {} // cet appareil a Face ID : « Mon courriel » le lancera seul
        return r.passkeys || [];
      });
  };
  // Proposition unique après une connexion par code : appareil avec Face ID/Touch ID, aucune clé, jamais refusée. « Plus tard » ou ✕ = on ne redemande plus (Réglages > Sécurité reste).
  TMT.passkeyOffer = function () {
    var none = Promise.resolve();
    try { if (localStorage.getItem('noesis_passkey_declined') === '1' || localStorage.getItem('noesis_passkey_device') === '1') return none; } catch (e) { return none; } // refusé ou déjà activé sur cet appareil : aucune proposition
    if (!(TMT.passkey && TMT.passkey.supported() && window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable)) return none;
    return window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(function (ok) {
      if (!ok) return;
      return TMT.ui.confirm(t('Activer Face ID ?') + '\n' + t('Connectez-vous plus vite la prochaine fois.'), { closeLabel: t('Fermer'), choices: [{ value: true, label: t('Activer') }, { value: false, label: t('Plus tard'), quiet: true }] }).then(function (yes) {
        if (yes !== true) { try { localStorage.setItem('noesis_passkey_declined', '1'); } catch (e) {} return; }
        return TMT.passkeyActivate().catch(function () {});
      });
    }).catch(function () {});
  };
  TMT.loadPasskeys = function () {
    var blk = $('passkeyBlock');
    if (!blk) return;
    var ok = !!(TMT.passkey && TMT.passkey.supported());
    blk.classList.remove('hidden'); // toujours visible sous le mot de passe (15 déc. 2026, Émilien) ; indisponible = bouton grisé et message
    if (!ok) {
      $('passkeyAddBtn').disabled = true; $('passkeyMsg').textContent = t('Face ID n’est pas disponible dans ce navigateur. Utilisez l’application sur votre téléphone.');
      if (TMT.lock) TMT.lock.bindSettings(blk, $('passkeyList'), $('passkeyAddBtn'), $('passkeyMsg')).then(function (nat) { if (nat) { $('passkeyAddBtn').disabled = false; $('passkeyMsg').textContent = ''; } });
      return;
    } // coque native : biométrie locale à la place des clés d'accès
    $('passkeyAddBtn').disabled = false;
    $('passkeyMsg').textContent = '';
    api('GET', '/api/passkey/list').then(function (r) { renderPasskeys(r.passkeys || []); }).catch(function () {});
  };
  if ($('passkeyAddBtn')) $('passkeyAddBtn').addEventListener('click', function () {
    var msg = $('passkeyMsg');
    msg.textContent = '';
    if (TMT.lock && TMT.lock.settingsActive()) { TMT.lock.settingsClick(); return; }
    var btn = $('passkeyAddBtn');
    btn.disabled = true;
    TMT.passkeyActivate()
      .then(function (list) {
        if (!list) return;
        renderPasskeys(list);
        msg.textContent = t('Face ID activé.');
      })
      .catch(function (err) {
        if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return;
        msg.textContent = (err && err.message) || t('Face ID n’a pas pu être activé.');
      })
      .finally(function () { btn.disabled = false; });
  });

  // Double vérification (10 déc. 2026) : le mot de passe est une option en plus du code reçu par courriel.
  // Interrupteur actif = un mot de passe existe (changer : actuel + nouveau) ; en l'allumant sans mot de passe, seuls les champs « nouveau » apparaissent ; l'éteindre l'efface (mot de passe actuel exigé).
  var hasPasswordNow = false;
  function renderDoubleVerif() {
    $('settingsDoubleVerif').checked = hasPasswordNow || !$('settingsPwdBlock').classList.contains('hidden');
    $('settingsPwdBlock').classList.toggle('hidden', !$('settingsDoubleVerif').checked);
    $('settingsCurrentPin').classList.toggle('hidden', !hasPasswordNow);
    $('settingsPinSaveBtn').textContent = t(hasPasswordNow ? 'Changer mon mot de passe' : 'Activer');
  }
  TMT.syncDoubleVerif = function () {
    api('GET', '/api/profile/' + profile.id).then(function (p) {
      hasPasswordNow = !!p.hasPassword;
      $('settingsPwdBlock').classList.toggle('hidden', !hasPasswordNow);
      renderDoubleVerif();
    }).catch(function () {});
  };
  $('settingsDoubleVerif').addEventListener('change', function () {
    var on = this.checked;
    $('settingsPinMsg').textContent = '';
    if (on) { $('settingsPwdBlock').classList.remove('hidden'); renderDoubleVerif(); return; }
    if (!hasPasswordNow) { $('settingsPwdBlock').classList.add('hidden'); renderDoubleVerif(); return; }
    TMT.ui.confirm(t('Saisissez votre mot de passe pour désactiver la double vérification.'), { ok: t('Désactiver'), closeLabel: t('Fermer'), input: { type: 'password', maxLength: 128, label: t('Mot de passe'), placeholder: t('Mot de passe') } }).then(function (pwd) {
      if (pwd === false) { renderDoubleVerif(); return; }
      api('POST', '/api/profile/' + profile.id + '/remove-pin', { pin: String(pwd || '').trim() })
        .then(function () { hasPasswordNow = false; $('settingsPwdBlock').classList.add('hidden'); renderDoubleVerif(); showMsg($('settingsPinMsg'), t('Double vérification désactivée.'), false); })
        .catch(function (err) { showMsg($('settingsPinMsg'), err.message); renderDoubleVerif(); });
    });
  });
  $('settingsPinSaveBtn').addEventListener('click', function () {
    var currentPin = $('settingsCurrentPin').value.trim();
    var newPin = $('settingsNewPin').value.trim();
    var newPinConfirm = $('settingsNewPinConfirm').value.trim();
    var newProblem = passwordProblem(newPin);
    if (newProblem) { showMsg($('settingsPinMsg'), newProblem); return; }
    if (newPin !== newPinConfirm) { showMsg($('settingsPinMsg'), t('Les deux mots de passe ne correspondent pas.')); return; }
    $('settingsPinSaveBtn').disabled = true;
    api('POST', '/api/profile/' + profile.id + '/set-pin', { pin: newPin, currentPin: currentPin })
      .then(function () {
        var activated = !hasPasswordNow;
        hasPasswordNow = true; renderDoubleVerif();
        showMsg($('settingsPinMsg'), t(activated ? 'Double vérification activée.' : 'Mot de passe mis à jour.'), false);
        $('settingsCurrentPin').value = '';
        $('settingsNewPin').value = '';
        $('settingsNewPinConfirm').value = '';
      })
      .catch(function (err) { showMsg($('settingsPinMsg'), err.message); })
      .finally(function () { $('settingsPinSaveBtn').disabled = false; });
  });

  // "Se déconnecter de tous les appareils" (7 septembre 2026, section
  // Sécurité du panneau Réglages). Contrairement au bouton de déconnexion
  // habituel (qui n'efface QUE le profil local de CET appareil), cette
  // action révoque côté serveur tous les témoins déjà posés sur TOUS les
  // appareils, y compris celui-ci (voir POST /api/session/logout-all,
  // server/routes/session.js) — le profil local n'est volontairement PAS
  // effacé : au rechargement, l'app le retrouve, constate qu'il n'a plus de
  // témoin valide et redemande le code, exactement comme sur un nouvel
  // appareil (voir plus haut, section "DÉMARRAGE").
  $('settingsLogoutAllBtn').addEventListener('click', function () {
    TMT.ui.confirm(t('Se déconnecter de TOUS les appareils, y compris celui-ci ? Chacun redemandera votre code à la prochaine ouverture.'), { ok: t('Se déconnecter') }).then(function (ok) { if (!ok) return;
    $('settingsLogoutAllBtn').disabled = true;
    api('POST', '/api/session/logout-all')
      .then(function () {
        location.reload();
      })
      .catch(function (err) {
        $('settingsLogoutAllMsg').textContent = err.message;
        $('settingsLogoutAllBtn').disabled = false;
      });
  });
  });

  // Export de mes données personnelles (7 septembre 2026, candidate n°1 de
  // l'audit des sections manquantes du panneau Réglages — voir
  // noesis-timetracker-parametres.md). GET /api/profile/export renvoie déjà
  // du JSON (server/lib/dataexport.js) : on passe par le même helper api()
  // que le reste de l'app (gère needsLogin/erreurs de façon cohérente)
  // plutôt qu'un fetch dédié, puis on reconstruit un fichier téléchargeable
  // à partir de l'objet reçu — pas besoin d'un second aller-retour réseau.
  // 30 oct. 2026 (confidentialité) : l'export contient des noms de tiers ; il redemande d'abord le mot de passe (fenêtre commune).
  // Revérification (export, suppression) : mot de passe si le compte en a un, sinon code à 6 chiffres envoyé à son courriel (même fenêtre commune, aucun nouveau bouton).
  function askReauth(msg, okLabel) {
    return api('GET', '/api/profile/' + profile.id).then(function (p) {
      if (p.hasPassword) return TMT.ui.confirm(msg, { ok: okLabel, closeLabel: t('Fermer'), input: { type: 'password', maxLength: 128, label: t('Mot de passe'), placeholder: t('Mot de passe') } }).then(function (pwd) { return pwd === false ? false : { password: pwd }; });
      return api('POST', '/api/email-code', { purpose: 'reauth' }).then(function () {
        return TMT.ui.confirm(t('Un code a été envoyé à {email}. Il est valable 10 minutes.', { email: p.email }), { ok: okLabel, closeLabel: t('Fermer'), input: { type: 'text', maxLength: 6, label: t('Code à 6 chiffres'), placeholder: t('Code à 6 chiffres') } });
      }).then(function (code) { return code === false ? false : { code: code }; });
    });
  }
  $('exportDataBtn').addEventListener('click', function () {
    $('exportDataMsg').textContent = '';
    askReauth(t('Saisissez votre mot de passe pour exporter vos données.'), t('Exporter mes données')).then(function (body) {
    if (body === false) return;
    $('exportDataBtn').disabled = true;
    api('POST', '/api/session/reauth', body)
      .then(function () { return api('GET', '/api/profile/export'); })
      .then(function (data) {
        var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        var fileDate = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = 'noesis-export-' + fileDate + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      })
      .catch(function (err) {
        $('exportDataMsg').textContent = err.message;
      })
      .finally(function () {
        $('exportDataBtn').disabled = false;
      });
    });
  });

  // ===================== AIDE ET SUGGESTIONS (8 septembre 2026, demande d'Emilien) =====================
  // Un seul champ de texte libre (+ pièce jointe optionnelle : photo ou
  // document, 2 max), envoyé par courriel à l'adresse confidentielle de
  // Noèsis. Pas de FAQ : aucune loi québécoise ne l'impose (la Loi 25
  // encadre les données, pas l'UX) — décision confirmée avec Emilien.
  // Réutilise l'infrastructure de pièces jointes existante
  // (handleAttachmentFilePick / renderAttachmentList / pollAutoGrow) plutôt
  // que d'en dupliquer une nouvelle.
  (function initFeedbackSection() {
    var categorySwitch = $('feedbackCategorySwitch');
    var messageInput = $('feedbackMessageInput');
    var pendingList = $('feedbackPendingList');
    var attachBtn = $('feedbackAttachBtn');
    var attachInput = $('feedbackAttachInput');
    var sendBtn = $('feedbackSendBtn');
    var msgEl = $('feedbackMsg');
    if (!categorySwitch || !messageInput || !sendBtn) return;

    var feedbackCategory = 'suggestion';
    var feedbackAttachments = [];

    categorySwitch.querySelectorAll('[data-feedback-category]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        feedbackCategory = btn.getAttribute('data-feedback-category');
        categorySwitch.querySelectorAll('[data-feedback-category]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
      });
    });

    // Transit seulement (Loi 25) : deleteApiPath = null, exactement comme
    // les pièces jointes en attente de mountMessageThread — pas d'appel
    // serveur pour retirer une pièce pas encore envoyée.
    function renderFeedbackPending() {
      if (pendingList) pendingList.classList.toggle('hidden', feedbackAttachments.length === 0);
      renderAttachmentList(pendingList, feedbackAttachments, function (removedId) {
        feedbackAttachments = feedbackAttachments.filter(function (a) { return a.id !== removedId; });
        renderFeedbackPending();
      }, null);
      if (attachBtn) attachBtn.disabled = feedbackAttachments.length >= 2;
    }

    if (attachBtn && attachInput) {
      attachBtn.addEventListener('click', function () {
        if (feedbackAttachments.length >= 2) return;
        attachInput.click();
      });
      attachInput.addEventListener('change', function () {
        var file = attachInput.files[0];
        attachInput.value = '';
        if (feedbackAttachments.length >= 2) return;
        handleAttachmentFilePick(file, msgEl, function (fileName, mimeType, dataUrl) {
          feedbackAttachments.push({
            id: 'pending-' + Date.now() + '-' + Math.random().toString(36).slice(2),
            fileName: fileName,
            mimeType: mimeType,
            sizeBytes: Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4),
            dataUrl: dataUrl,
          });
          if (msgEl) msgEl.textContent = '';
          renderFeedbackPending();
        });
      });
    }

    if (messageInput) pollAutoGrow(messageInput);

    sendBtn.addEventListener('click', function () {
      var message = (messageInput.value || '').trim();
      if (!message) {
        if (msgEl) msgEl.textContent = t('Écrivez un message avant d\'envoyer.');
        return;
      }
      sendBtn.disabled = true;
      if (msgEl) msgEl.textContent = '';
      api('POST', '/api/feedback', {
        category: feedbackCategory,
        message: message,
        attachments: feedbackAttachments,
      })
        .then(function () {
          messageInput.value = '';
          feedbackAttachments = [];
          renderFeedbackPending();
          if (msgEl) msgEl.textContent = t('Message envoyé. Merci !');
        })
        .catch(function () {
          if (msgEl) msgEl.textContent = t('L\'envoi a échoué, réessayez plus tard');
        })
        .finally(function () {
          sendBtn.disabled = false;
        });
    });
  })();

  // ===================== MES NOTES — SUPPRIMÉE LE 4 SEPTEMBRE 2026 =====================
  // Demande d'Emilien : « je souhaite supprimer les notes », cadrée en
  // « Tout supprimer, interface et serveur ». loadProfileNotes/renderNotesList
  // retirées ici, #notesList/#notesEmptyHint retirés d'index.html, et
  // GET /api/notes retirée de server/routes/history.js. buildHistoryCard, dont
  // c'était l'unique appelant, est retirée du même coup (voir plus haut, zone
  // Chrono) — buildChronoHistoryEntry, l'autre carte d'historique, est une
  // fonction indépendante et reste en place, inchangée.
  // Les notes déjà saisies restent en base (colonne time_entries.note, non
  // touchée) : plus rien ne les lit, rien n'est effacé. Le Chrono n'offre de
  // toute façon plus aucun moyen d'en écrire depuis le 31 août 2026.

  // ===================== SECTION "PROJETS" (Profil) =====================
  // Voir le commentaire au-dessus de #projectsList/#newProjectCard dans
  // index.html, et profile_projects / SEEKING_TAGS dans server/db.js et
  // server/routes/profile.js. Gestion complète ici (ajout, modification,
  // suppression, réordonnancement par glisser-déposer) ; la même donnée
  // est consultée en lecture seule par les abonnés depuis #viewProfileModal
  // (voir openProfileViewModal, plus bas dans ce fichier).
  //
  // Copie cliente des tags fixes "Recherche" — clés IDENTIQUES à
  // SEEKING_TAGS côté serveur (server/routes/profile.js) ; libellés/
  // symboles/couleurs propres à l'affichage, sans équivalent côté serveur
  // (qui ne connaît que la clé). À étendre des DEUX côtés à la fois si
  // Emilien demande un jour une nouvelle catégorie de recherche.
  var SEEKING_TAGS = [
    { key: 'partners', label: 'Partenaires', icon: [['path', { d: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1' }], ['path', { d: 'M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 10 18.7l1-1' }]] },
    { key: 'clients', label: 'Clients', icon: [['rect', { x: 3, y: 7, width: 18, height: 13, rx: 2 }], ['path', { d: 'M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7' }]] },
    { key: 'funding', label: 'Financement', icon: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v10M14.5 9.5h-3.25a1.75 1.75 0 0 0 0 3.5h1.5a1.75 1.75 0 0 1 0 3.5H9.5' }]] },
  ];
  // Icône de pastille « je cherche » : trait seul, sans couleur (currentColor).
  function seekingIconEl(tag) {
    var NS = 'http://www.w3.org/2000/svg';
    var el = document.createElement('span');
    el.className = 'seekingIcon';
    el.setAttribute('aria-hidden', 'true');
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    tag.icon.forEach(function (shape) {
      var node = document.createElementNS(NS, shape[0]);
      Object.keys(shape[1]).forEach(function (k) { node.setAttribute(k, shape[1][k]); });
      svg.appendChild(node);
    });
    el.appendChild(svg);
    return el;
  }
  function seekingTagByKey(key) {
    for (var i = 0; i < SEEKING_TAGS.length; i++) { if (SEEKING_TAGS[i].key === key) return SEEKING_TAGS[i]; }
    return null;
  }

  // Catégories/secteurs fixes d'un projet (2 septembre 2026, chantier
  // "Simplification du formulaire de saisie Projets" — texte libre avant
  // cette date). Copie EXACTE de PROJECT_CATEGORIES côté serveur
  // (server/routes/profile.js), mêmes valeurs et même ordre : utilisées
  // telles quelles comme value/texte des <option> du <select>, pas de clé
  // technique séparée ici contrairement à SEEKING_TAGS (le serveur écarte
  // silencieusement toute valeur hors liste, voir sanitizeCategory()).
  var PROJECT_CATEGORIES = [
    'Commerce & e-commerce',
    'Mode & habillement',
    'Finance & investissement',
    'Technologie & logiciel',
    'Services professionnels & conseil',
    'Alimentation & restauration',
    'Santé & bien-être',
    'Éducation & formation',
    'Immobilier',
    'Marketing & création de contenu',
    'Artisanat & fabrication',
    'Autre',
  ];

  // Dropdown "maison" pour la catégorie/secteur d'un projet (remplace le
  // <select> natif utilisé jusqu'au 2 septembre 2026 — voir
  // fillProjectCategorySelect dans l'historique). Demande d'Emilien ce
  // jour-là (discussion Profil) : la liste déroulante doit s'ouvrir
  // TOUJOURS vers le bas, ne montrer que 5 options à la fois, et défiler
  // "de manière saccadée" sans jamais couper une option en deux — un
  // <select> natif ne permet de contrôler aucun de ces trois points (son
  // popup est entièrement géré par le navigateur), d'où ce composant
  // reconstruit en HTML/CSS/JS "maison" (aucune bibliothèque tierce, comme
  // partout ailleurs dans ce projet — voir la convention).
  //
  // Structure : un bouton déclencheur (affiche le libellé courant) suivi
  // dans le DOM par la liste d'options — donc TOUJOURS en dessous du
  // bouton, jamais en recouvrement absolu (même principe "en flux, pas en
  // overlay" que les autres panneaux pliables du projet, ex. palier 3 /
  // #newActivityCard). La liste a une hauteur maximale calée exactement sur
  // 5 lignes (voir .categoryDropdownOption/.categoryDropdownMenu dans
  // styles.css, hauteur de ligne fixe en px) et scroll-snap-type: y
  // mandatory + scroll-snap-align: start + scroll-snap-stop: always sur
  // chaque ligne, pour que le défilement s'arrête toujours pile sur une
  // frontière d'option, jamais au milieu.
  //
  // Expose volontairement une interface proche d'un <select> natif — une
  // propriété `.value` lisible ET modifiable (via Object.defineProperty) —
  // pour que le reste du code (lecture au moment d'enregistrer, reset du
  // formulaire d'ajout) continue à écrire `categorySelect.value` sans rien
  // changer d'autre. `selected` (chaîne) présélectionne l'option
  // correspondante si elle existe dans PROJECT_CATEGORIES, sinon l'option
  // vide reste active — même comportement de repli que sanitizeCategory()
  // côté serveur.
  function buildCategoryDropdown(selected) {
    var wrap = document.createElement('div');
    wrap.className = 'categoryDropdown';

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'categoryDropdownTrigger';
    var label = document.createElement('span');
    label.className = 'categoryDropdownLabel';
    var arrow = TMT.ui.chev(false);
    trigger.appendChild(label);
    trigger.appendChild(arrow);

    var menu = document.createElement('div');
    menu.className = 'categoryDropdownMenu hidden';

    var allValues = [''].concat(PROJECT_CATEGORIES);
    var optionEls = {};
    var currentValue = PROJECT_CATEGORIES.indexOf(selected) !== -1 ? selected : '';

    function optionLabel(val) {
      return val ? t(val) : t('Catégorie / secteur (optionnel)');
    }
    function renderLabel() {
      label.textContent = optionLabel(currentValue);
    }
    function setActive(val) {
      if (optionEls[currentValue]) optionEls[currentValue].classList.remove('active');
      currentValue = val;
      if (optionEls[currentValue]) optionEls[currentValue].classList.add('active');
      renderLabel();
    }

    function onDocClick(ev) { if (!wrap.contains(ev.target)) close(); }
    function close() {
      menu.classList.add('hidden');
      wrap.classList.remove('open');
      TMT.ui.setChev(arrow, false);
      document.removeEventListener('click', onDocClick, true);
    }
    function open() {
      wrap.classList.add('open');
      TMT.ui.setChev(arrow, true);
      menu.classList.remove('hidden');
      // Aligne le défilement sur l'option active à l'ouverture (sans
      // animation) plutôt que de toujours rouvrir en haut de liste.
      if (optionEls[currentValue]) optionEls[currentValue].scrollIntoView({ block: 'nearest' });
      document.addEventListener('click', onDocClick, true);
    }
    trigger.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (menu.classList.contains('hidden')) open(); else close();
    });

    allValues.forEach(function (val) {
      var opt = document.createElement('div');
      opt.className = 'categoryDropdownOption';
      if (val === currentValue) opt.classList.add('active');
      opt.textContent = optionLabel(val);
      opt.addEventListener('click', function (ev) {
        ev.stopPropagation();
        setActive(val);
        close();
      });
      optionEls[val] = opt;
      menu.appendChild(opt);
    });

    renderLabel();
    wrap.appendChild(trigger);
    wrap.appendChild(menu);

    Object.defineProperty(wrap, 'value', {
      get: function () { return currentValue; },
      set: function (val) { setActive(PROJECT_CATEGORIES.indexOf(val) !== -1 ? val : ''); },
    });

    return wrap;
  }

  // Nom affiché sur une CASE de la page de visite d'un profil (5 septembre
  // 2026, demande d'Emilien : « que la fenêtre des autres utilisateurs ne
  // montre que le nom du projet et l'icône de recherche, enlevez le nom de
  // l'icône de recherche après le tiret »). Ses projets de test sont nommés
  // "Teste 1 - partenaires", "Teste 2 - clients", etc. : la partie après
  // " - " ne fait que répéter en toutes lettres ce que le badge
  // (buildSeekingBadges) affiche déjà en icône, et se faisait couper au
  // milieu par l'ellipse de la case ("Teste 3 -"). On coupe donc PROPREMENT
  // au séparateur plutôt que de laisser le CSS couper n'importe où.
  // ⚠️ Purement un affichage de la case compacte : le nom ENTIER reste
  // stocké tel quel (aucune requête ne le modifie) et s'affiche toujours en
  // entier dans le panneau de détail au clic, ainsi qu'en `title` de la case
  // (info-bulle/lecteur d'écran) — rien n'est perdu, seulement replié.
  // `' - '` (espace-tiret-espace) et non un tiret nu : un nom de projet peut
  // légitimement contenir un tiret sans espace ("Teste-1"), qu'on ne veut
  // surtout pas tronquer par erreur.
  function projectCaseDisplayName(name) {
    var idx = name.indexOf(' - ');
    return idx === -1 ? name : name.slice(0, idx).trim();
  }

  // Sélecteur multi-tags (formulaire d'ajout/modification d'un projet) : un
  // bouton par tag, actif/inactif au clic. `selected` (tableau de clés) est
  // modifié EN PLACE — l'appelant le relit tel quel au moment d'enregistrer,
  // pas de callback ni de valeur de retour (plus simple qu'un vrai
  // composant contrôlé, suffisant ici : jamais plus de trois tags, jamais
  // reconstruit pendant qu'on interagit avec lui).
  // `onChange` (optionnel, ajouté le 2 septembre 2026) : appelé après chaque
  // bascule de tag. Sans lui, le comportement est strictement celui d'avant
  // — le formulaire de projet relit simplement `selected` au moment
  // d'enregistrer. Avec lui, le même composant sert de barre de filtres à la
  // découverte de Communauté (#communitySeekingFilters), qui doit relancer
  // la recherche à chaque clic plutôt qu'attendre un bouton.
  function renderSeekingPicker(containerEl, selected, onChange) {
    containerEl.innerHTML = '';
    SEEKING_TAGS.forEach(function (tag) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seekingTagBtn';
      btn.appendChild(seekingIconEl(tag));
      btn.appendChild(document.createTextNode(t(tag.label)));
      // ⚠️ 5 septembre 2026 (demande d'Emilien, filtres de découverte
      // #communitySeekingFilters : « je peux continuer à cliquer dessus tout
      // en conservant mon clavier ouvert [...] le seul endroit où je peux
      // cliquer en dehors de mon clavier qui ne ferme pas mon clavier »).
      // preventDefault() sur mousedown bloque le blur implicite du champ
      // texte actif juste avant (communitySearchInput, seul champ de la
      // barre depuis le retrait de Publier le 29 septembre 2026)
      // sans empêcher le click de se déclencher ensuite normalement —
      // technique standard pour une barre d'outils utilisable clavier
      // ouvert. Sans effet ailleurs où cette fonction est réutilisée (le
      // sélecteur "Recherche" du formulaire de projet) : aucun champ n'y est
      // nécessairement focalisé au moment du clic, et le comportement du
      // clic lui-même (refresh/onChange ci-dessous) est inchangé.
      btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
      function refresh() {
        var active = selected.indexOf(tag.key) !== -1;
        btn.classList.toggle('active', active);
      }
      btn.addEventListener('click', function () {
        var idx = selected.indexOf(tag.key);
        if (idx === -1) selected.push(tag.key); else selected.splice(idx, 1);
        refresh();
        if (onChange) onChange();
      });
      refresh();
      containerEl.appendChild(btn);
    });
  }

  // Badges "Recherche". `detailed=false` (liste compacte, chez soi comme
  // dans #viewProfileModal) : symboles seuls en pastilles colorées —
  // demande d'Emilien, « un symbole ou code couleur » — avec le libellé en
  // info-bulle (title) pour l'accessibilité. `detailed=true` (vue détail
  // dépliée) : symbole + libellé complet, « en toutes lettres ». Renvoie
  // null si `seeking` est vide : un projet sans recherche n'affiche AUCUN
  // badge, jamais de pastille neutre (confirmé avec Emilien).
  function buildSeekingBadges(seeking, detailed) {
    if (!seeking || seeking.length === 0) return null;
    var wrap = document.createElement('div');
    wrap.className = detailed ? 'seekingBadgesFullRow' : 'seekingBadges';
    seeking.forEach(function (key) {
      var tag = seekingTagByKey(key);
      if (!tag) return;
      var el = document.createElement('span');
      if (detailed) {
        el.className = 'seekingBadgeFull';
        el.appendChild(seekingIconEl(tag));
        el.appendChild(document.createTextNode(t(tag.label)));
      } else {
        el.className = 'seekingBadgeDot';
        el.title = t(tag.label);
        el.appendChild(seekingIconEl(tag));
      }
      wrap.appendChild(el);
    });
    return wrap;
  }

  // Champs "étiquette : valeur" de la vue détail d'un projet (description
  // complète, lien externe, date de début, catégorie) — chacun omis s'il
  // est vide. Partagé entre le panneau d'édition (chez soi, ci-dessous) et
  // #viewProfileModal (lecture seule chez un abonnement, plus bas).
  function buildProjectDetailFields(p) {
    var frag = document.createDocumentFragment();
    if (p.description) {
      var d = document.createElement('p');
      d.className = 'projectDetailField';
      var dStrong = document.createElement('strong');
      dStrong.textContent = t('Description') + ' :';
      var dSpan = document.createElement('span');
      dSpan.style.whiteSpace = 'pre-wrap';
      dSpan.textContent = ' ' + p.description;
      d.appendChild(dStrong); d.appendChild(dSpan);
      frag.appendChild(d);
    }
    if (p.externalLink) {
      var l = document.createElement('p');
      l.className = 'projectDetailField';
      var lStrong = document.createElement('strong');
      lStrong.textContent = t('Lien') + ' :';
      var a = document.createElement('a');
      a.href = /^https?:\/\//i.test(p.externalLink) ? p.externalLink : ('https://' + p.externalLink);
      a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = p.externalLink;
      l.appendChild(lStrong); l.appendChild(document.createTextNode(' ')); l.appendChild(a);
      frag.appendChild(l);
    }
    if (p.startDate) {
      var s = document.createElement('p');
      s.className = 'projectDetailField';
      var sStrong = document.createElement('strong');
      sStrong.textContent = t('Début') + ' :';
      s.appendChild(sStrong); s.appendChild(document.createTextNode(' ' + p.startDate));
      frag.appendChild(s);
    }
    if (p.category) {
      var c = document.createElement('p');
      c.className = 'projectDetailField';
      var cStrong = document.createElement('strong');
      cStrong.textContent = t('Catégorie') + ' :';
      c.appendChild(cStrong); c.appendChild(document.createTextNode(' ' + t(p.category)));
      frag.appendChild(c);
    }
    return frag;
  }

  function loadProfileProjects() {
    if (!profile) return;
    api('GET', '/api/profile/' + profile.id + '/projects?viewerId=' + profile.id).then(renderProjectsList);
  }

  // ⚠️ 26 septembre 2026, demande d'Emilien : les deux boutons ▲▼ sont
  // remplacés par le glisser-déposer à la poignée déjà utilisé ailleurs dans
  // l'app (Pôles, Secteurs, Activités, Sous-projets). moveProject() est donc
  // retirée avec eux.
  //
  // Copiée de bindActivityDrag (même mécanique au pixel près, mêmes pièges
  // évités — voir son commentaire). Deux différences seulement : la liste
  // ciblée (#projectsList) et la route de persistance
  // (PUT /api/profile/projects/reorder, qui attend `orderedIds`).
  //
  // Contrairement aux Activités, AUCUN mode édition à ouvrir : la poignée est
  // toujours visible, exactement là où vivaient les ▲▼ (choix d'Emilien au
  // cadrage) — ce panneau EST déjà l'espace de gestion des projets, y ajouter
  // un appui long n'aurait fait qu'une étape de plus.
  function bindProjectDrag(handle, row) {
    // ⚠️ Trouvé par le test, pas à l'œil : `pointerdown` et `click` sont deux
    // événements DISTINCTS. Arrêter le premier (plus bas) n'empêche pas le
    // second de remonter jusqu'à .activityRowHeader.clickable, qui déplie le
    // projet — un simple tapotement sur la poignée, sans glisser, ouvrait donc
    // le panneau d'édition. Les Activités n'ont pas ce problème : leur en-tête
    // n'est pas cliquable en mode édition, seul moment où leur poignée existe.
    // Ici la poignée est toujours là, il faut donc neutraliser le clic aussi.
    handle.addEventListener('click', function (e) { e.stopPropagation(); });
    handle.addEventListener('pointerdown', function (e) {
      // 28 septembre 2026 (Design) : voir anyProjectRowExpanded()/
      // updateProjectDragHandlesState() plus bas — le glissement est
      // désactivé tant qu'un projet est déplié, à la racine du bug du
      // clavier qui clignote une milliseconde pendant le geste.
      if (handle.classList.contains('dragDisabled')) return;
      e.preventDefault();
      // Sans ceci, le pointerdown remonte jusqu'à l'en-tête de la ligne, qui
      // déplie le projet : on ouvrirait le panneau en commençant à glisser.
      e.stopPropagation();
      var box = $('projectsList');
      var rows = Array.prototype.slice.call(box.querySelectorAll('.activityRow'));
      var mids = rows.map(function (el) {
        var r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
      var fromIndex = rows.indexOf(row);
      var startY = e.clientY;
      var targetIndex = fromIndex;
      var step = row.getBoundingClientRect().height +
        parseFloat(getComputedStyle(box).rowGap || getComputedStyle(box).gap || 0) || 0;

      handle.setPointerCapture(e.pointerId);
      row.classList.add('dragging');
      box.classList.add('dragging');

      function layoutGap() {
        for (var i = 0; i < rows.length; i++) {
          if (i === fromIndex) continue;
          var shift = 0;
          if (targetIndex > fromIndex && i > fromIndex && i <= targetIndex) shift = -step;
          else if (targetIndex < fromIndex && i >= targetIndex && i < fromIndex) shift = step;
          rows[i].style.transform = shift ? 'translateY(' + shift + 'px)' : '';
        }
      }

      function onMove(ev) {
        row.style.transform = 'translateY(' + (ev.clientY - startY) + 'px)';
        var idx = 0;
        for (var i = 0; i < mids.length; i++) {
          if (ev.clientY > mids[i]) idx = i;
        }
        if (idx !== targetIndex) { targetIndex = idx; layoutGap(); }
      }

      function onUp() {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        row.classList.remove('dragging');
        box.classList.remove('dragging');
        row.style.transform = '';
        rows.forEach(function (el) { el.style.transform = ''; });

        if (targetIndex !== fromIndex) {
          var ordered = rows.slice();
          ordered.splice(fromIndex, 1);
          ordered.splice(targetIndex, 0, row);
          // Réordonne le DOM tout de suite : le résultat est visible sans
          // attendre l'aller-retour serveur. renderProjectsList() rendra
          // ensuite la liste faisant autorité (elle rafraîchit aussi la bande
          // de pastilles de la barre supérieure, qui suit le même ordre).
          ordered.forEach(function (el) { box.appendChild(el); });
          api('PUT', '/api/profile/projects/reorder', {
            userId: profile.id,
            orderedIds: ordered.map(function (el) { return Number(el.dataset.projectId); }),
          }).then(renderProjectsList)
            .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); loadProfileProjects(); });
        }
      }

      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  }

  // 28 septembre 2026 (Design, mandat transverse « Cohérence d'interaction »)
  // — Retour d'Emilien après le correctif du clavier qui clignote pendant un
  // réordonnancement (voir l'encart Design du 27 septembre, `keyboardOpen`
  // dans applyPin()) : la cause profonde restait qu'un champ texte du
  // panneau déplié d'un projet peut brièvement reprendre le focus au tout
  // début du geste de glissement, assez pour que le clavier réel s'ouvre puis
  // se referme aussitôt. Plutôt que de continuer à traquer chaque scénario,
  // Emilien propose de couper le geste à la racine : le glissement n'est
  // possible QUE quand aucun projet n'est déplié — il confirme n'avoir jamais
  // vu ce bug quand les deux sont repliés. Portée : Projets uniquement (Profil)
  // — les Activités ne sont draggables qu'en mode édition dédié
  // (activitiesEditMode), qui n'a pas de panneau dépliable concurrent, donc
  // pas concernées.
  //
  // `.activitySettingsPanel` sert aussi au panneau imbriqué "+ Ajouter des
  // détails" (projectMoreDetails) : querySelector() s'arrête au premier
  // trouvé dans l'ordre du document, toujours le panneau EXTÉRIEUR (ajouté à
  // `row` avant que `moreDetails` ne soit ajouté DANS ce panneau) — même
  // hypothèse déjà faite par openProjectsPanel plus bas, reprise ici.
  function anyProjectRowExpanded() {
    var listBox = $('projectsList');
    if (!listBox) return false;
    var rows = listBox.querySelectorAll('.activityRow');
    for (var i = 0; i < rows.length; i++) {
      var panel = rows[i].querySelector('.activitySettingsPanel');
      if (panel && !panel.classList.contains('hidden')) return true;
    }
    return false;
  }

  // Recalcule l'état (activée/désactivée) de CHAQUE poignée de la liste — à
  // appeler après tout dépliage/repliage d'un projet, pas seulement au rendu
  // initial : l'état peut changer sans nouveau rendu (clic sur l'en-tête,
  // ouverture directe depuis une pastille de la barre supérieure).
  function updateProjectDragHandlesState() {
    var listBox = $('projectsList');
    if (!listBox) return;
    var disabled = anyProjectRowExpanded();
    var handles = listBox.querySelectorAll('.activityDragHandle');
    for (var i = 0; i < handles.length; i++) {
      handles[i].classList.toggle('dragDisabled', disabled);
      handles[i].setAttribute('aria-disabled', disabled ? 'true' : 'false');
      handles[i].title = disabled ? t('Repliez les projets pour pouvoir les réordonner') : '';
    }
  }

  // ===================== PROJETS DANS LA BARRE SUPÉRIEURE (4 sept. 2026) =====================
  // Demande d'Emilien, verbatim : « déplacer les projets dans la zone du
  // profil (une fois créé les projet n'affiche que le nom et les logo des
  // recherches, les details apparaissent lorsqu'on clic dessus) », précisée au
  // cadrage par « Dans la barre supérieure, sous l'identité ».
  //
  // Deux niveaux, un seul jeu de données :
  //   renderTopbarProjects(list) — la bande toujours visible, une pastille par
  //     projet, strictement nom + badges "Recherche" (aucune description,
  //     aucun bouton d'action).
  //   openProjectsPanel(projectId) — le panneau flottant #profileProjectsPanel,
  //     qui contient TOUTE la gestion (le contenu déplacé tel quel depuis
  //     #profileMain : #newProjectCard, #projectsList, #projectsEmptyHint).
  //
  // ⚠️ Pourquoi un panneau flottant plutôt qu'un dépliage sur place : .topbar
  // est en `position: fixed` et sa hauteur pilote --topbar-h (padding-top de
  // #app, voir syncTopbarHeightVar). Déplier un formulaire d'édition
  // directement dans la barre la ferait grandir sans limite et pousserait
  // toute la page — et sur un écran de téléphone, la barre finirait par le
  // recouvrir. Les trois icônes voisines (abonnés/invitations/réglages)
  // règlent déjà exactement ce problème de cette façon ; ce panneau reprend
  // .notifPanel telle quelle et entre dans la même exclusion mutuelle, qui
  // passe donc de trois à quatre panneaux.
  function renderTopbarProjects(list) {
    var strip = $('topbarProjectsList');
    if (!strip) return;
    strip.innerHTML = '';
    list.forEach(function (p) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'projectChip';
      chip.title = p.name;

      var nameSpan = document.createElement('span');
      nameSpan.className = 'projectChipName';
      nameSpan.textContent = p.name;
      chip.appendChild(nameSpan);

      // Mêmes badges que dans la liste dépliée (symboles seuls en pastilles
      // colorées, libellé en info-bulle) : buildSeekingBadges est appelée
      // telle quelle, aucune variante à maintenir.
      var badges = buildSeekingBadges(p.seeking, false);
      if (badges) chip.appendChild(badges);

      chip.addEventListener('click', function (e) {
        e.stopPropagation();
        openProjectsPanel(p.id);
      });
      strip.appendChild(chip);
    });
    // La bande change la hauteur de .topbar (une ligne de plus, ou aucune si
    // aucun projet) : --topbar-h doit suivre, sinon le haut de la page passe
    // sous la barre. Les projets arrivent par un appel réseau, donc APRÈS le
    // syncTopbarHeightVar() d'openProfile().
    syncTopbarHeightVar();
  }

  // `projectId` null = ouvrir le panneau sans rien déplier (cas du "+").
  function openProjectsPanel(projectId) {
    closeSettingsPanel();
    closeNotifPanel();
    closeFollowsPanel();
    exitProjectsEditMode();
    $('profileProjectsPanel').classList.remove('hidden');
    $('profileProjectsPanel').classList.toggle('projectsAddMode', projectId === null || projectId === undefined);
    $('newProjectCard').classList.add('hidden');
    var rows = $('projectsList').querySelectorAll('.activityRow');
    var target = null;
    rows.forEach(function (row) {
      var panel = row.querySelector('.activitySettingsPanel');
      if (!panel) return;
      var match = projectId !== null && projectId !== undefined && row.dataset.projectId === String(projectId);
      // Un seul projet déplié à la fois : le panneau est déjà borné en hauteur
      // (.notifPanel, max-height 60vh), inutile d'y empiler des formulaires.
      panel.classList.toggle('hidden', !match);
      if (match) target = row;
    });
    updateProjectDragHandlesState();
    // Défilement calé À LA MAIN dans le panneau plutôt que par
    // scrollIntoView() : celui-ci fait défiler TOUS les ancêtres qui le
    // peuvent, y compris la bande horizontale de la barre supérieure — la
    // pastille qu'on venait de toucher se retrouvait alors à moitié sortie de
    // l'écran. Ici, seul le panneau bouge.
    var panelBox = $('projectsScroll');
    panelBox.scrollTop = target ? Math.max(0, target.offsetTop - panelBox.offsetTop) : 0;
  }

  function closeProjectsPanel() {
    exitProjectsEditMode();
    $('profileProjectsPanel').classList.add('hidden');
    $('newProjectCard').classList.add('hidden');
  }

  // « Projets » est une fenêtre (même gabarit qu'Abonnés) : ✕ ou clic sur le fond pour la refermer.
  $('projectsPanelClose').addEventListener('click', closeProjectsPanel);
  $('profileProjectsPanel').addEventListener('click', function (e) {
    if (e.target === $('profileProjectsPanel')) closeProjectsPanel();
  });

  // Mode « réordonner » (appui long sur un projet, comme les Activités) :
  // projets repliés, poignées visibles, bouton « Terminer » pour en sortir.
  var projectsEditMode = false;
  var lastProjectsList = [];
  function exitProjectsEditMode() {
    if (!projectsEditMode) return;
    projectsEditMode = false;
    renderProjectsList(lastProjectsList);
  }
  var projectLongPressTimer = null;
  function bindProjectLongPress(el) {
    var startX = 0, startY = 0;
    function cancel() {
      if (projectLongPressTimer) { clearTimeout(projectLongPressTimer); projectLongPressTimer = null; }
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', cancel);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('pointerleave', cancel);
    }
    function onMove(e) {
      if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) cancel();
    }
    el.addEventListener('pointerdown', function (e) {
      if (projectsEditMode || lastProjectsList.length < 2) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select, button, a')) return;
      startX = e.clientX; startY = e.clientY;
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', cancel);
      el.addEventListener('pointercancel', cancel);
      el.addEventListener('pointerleave', cancel);
      projectLongPressTimer = setTimeout(function () {
        cancel();
        projectsEditMode = true;
        renderProjectsList(lastProjectsList);
      }, 500);
    });
  }

  function renderProjectsList(list) {
    lastProjectsList = list;
    if (list.length < 2) projectsEditMode = false;
    // Bande compacte de la barre supérieure (4 septembre 2026) : rendue à
    // partir de la MÊME liste, dans la même passe — aucune requête de plus, et
    // aucun risque que les deux affichages divergent.
    renderTopbarProjects(list);
    var box = $('projectsList');
    box.innerHTML = '';
    $('projectsEmptyHint').classList.toggle('hidden', list.length > 0);
    if (projectsEditMode) {
      var editBar = document.createElement('div');
      editBar.className = 'activityEditBar';
      var editHint = document.createElement('span');
      editHint.className = 'meta';
      editHint.textContent = t('Glissez pour réordonner.');
      var editDone = document.createElement('button');
      editDone.type = 'button'; editDone.className = 'iconBtn';
      editDone.textContent = t('Terminer');
      editDone.addEventListener('click', exitProjectsEditMode);
      editBar.appendChild(editHint);
      editBar.appendChild(editDone);
      box.appendChild(editBar);
    }

    list.forEach(function (p, index) {
      var row = document.createElement('div');
      row.className = 'activityRow';
      // Repère utilisé par openProjectsPanel(projectId) pour déplier le bon
      // projet quand on arrive ici depuis une pastille de la barre supérieure.
      // String() explicite : les ids de projet sont des ENTIERS côté serveur
      // (rowid SQLite), alors qu'un dataset est toujours une chaîne — comparer
      // les deux avec === renverrait faux à tous les coups.
      row.dataset.projectId = String(p.id);

      var header = document.createElement('div');
      header.className = 'activityRowHeader clickable';

      // Poignée de glissement (26 septembre 2026) — remplace les ▲▼. Même
      // caractère « ≡ » et même classe .activityDragHandle que les Activités :
      // aucun style à écrire, et le geste se reconnaît d'une liste à l'autre.
      // ⭐ Placée À GAUCHE du nom, comme chez les Activités (demande d'Emilien,
      // 26 septembre 2026 — elle était d'abord en fin d'en-tête, là où
      // vivaient les ▲▼).
      var handle = document.createElement('span');
      handle.className = 'activityDragHandle';
      handle.setAttribute('aria-label', t('Déplacer ce projet'));
      handle.textContent = '≡';
      // Une seule ligne : rien à réordonner, une poignée n'aurait aucun sens.
      if (list.length > 1 && projectsEditMode) {
        bindProjectDrag(handle, row);
        header.appendChild(handle);
      }
      if (!projectsEditMode) bindProjectLongPress(row);

      var nameSpan = document.createElement('span');
      nameSpan.className = 'activityRowName';
      nameSpan.textContent = p.name;
      header.appendChild(nameSpan);

      var badges = buildSeekingBadges(p.seeking, false);
      if (badges) header.appendChild(badges);

      row.appendChild(header);

      // L'aperçu tronqué de la description a été retiré le 4 septembre 2026
      // (demande d'Emilien : « une fois créé les projet n'affiche que le nom et
      // les logo des recherches, les details apparaissent lorsqu'on clic
      // dessus ») : la ligne repliée ne porte plus que le nom et les badges
      // "Recherche". La description reste visible dans le panneau déplié
      // ci-dessous. truncateProjectDescription garde son autre appelant (page
      // de visite d'un profil tiers, #viewProfileModal) — non touché.

      var panel = document.createElement('div');
      panel.className = 'activitySettingsPanel hidden';

      // Palier 1 (toujours visible dans le panneau déplié) : nom + description.
      var nameInput = document.createElement('input');
      nameInput.type = 'text'; nameInput.placeholder = t('Nom du projet'); nameInput.value = p.name;

      var descInput = document.createElement('textarea');
      descInput.rows = 3; descInput.placeholder = t('Description'); descInput.value = p.description || '';

      // Palier 2 (toujours visible) : Recherche.
      var seekingHint = document.createElement('p');
      seekingHint.className = 'hint'; seekingHint.textContent = t('Recherche (optionnel)');

      var seekingBox = document.createElement('div');
      seekingBox.className = 'seekingTagPicker';
      var selectedSeeking = (p.seeking || []).slice();
      renderSeekingPicker(seekingBox, selectedSeeking);

      // Catégorie/secteur : remontée au palier 2 (toujours visible, avant
      // le bouton "+ Ajouter des détails") le 2 septembre 2026, demande
      // d'Emilien (discussion Profil) — jusque-là dans le palier 3 replié
      // avec lien/date, voir buildCategoryDropdown plus haut pour le détail
      // du dropdown "maison" qui remplace le <select> natif.
      var categorySelect = buildCategoryDropdown(p.category || '');

      // Palier 3 (2 septembre 2026, chantier "Simplification du formulaire
      // de saisie Projets") : lien/date, replié par défaut derrière un
      // bouton "+ Ajouter des détails" — même pattern que #newActivityCard
      // (bouton qui bascule .hidden), repris ici pour le panneau d'édition
      // de CHAQUE projet existant (pas seulement le formulaire d'ajout).
      // Toujours replié à l'ouverture, même si des valeurs y sont déjà
      // saisies — cohérent avec "replié par défaut" du cadrage, et évite de
      // traiter différemment un projet selon qu'il a déjà des détails ou
      // non.
      var moreBtn = document.createElement('button');
      moreBtn.type = 'button'; moreBtn.className = 'cmpAdd';
      moreBtn.innerHTML = '<b>+</b>' + t('Ajouter des détails');

      var moreDetails = document.createElement('div');
      moreDetails.className = 'activitySettingsPanel projectMoreDetails hidden';
      moreBtn.addEventListener('click', function () { moreDetails.classList.toggle('hidden'); });

      var linkInput = document.createElement('input');
      linkInput.type = 'text'; linkInput.placeholder = t('Lien externe (optionnel)'); linkInput.value = p.externalLink || '';

      var dateHint = document.createElement('p');
      dateHint.className = 'hint'; dateHint.textContent = t('Date de début (optionnel)');

      var dateInput = document.createElement('input');
      dateInput.type = 'date'; dateInput.value = p.startDate || '';

      moreDetails.appendChild(linkInput);
      moreDetails.appendChild(dateHint);
      moreDetails.appendChild(dateInput);

      var saveMsg = document.createElement('p');
      saveMsg.className = 'meta';

      var saveBtn = document.createElement('button');
      saveBtn.type = 'button'; saveBtn.className = 'iconBtn'; saveBtn.textContent = t('Enregistrer');
      saveBtn.addEventListener('click', function () {
        var name = nameInput.value.trim();
        if (!name) { saveMsg.textContent = t('Le nom du projet est requis.'); return; }
        saveMsg.textContent = '';
        api('PUT', '/api/profile/projects/' + p.id, {
          userId: profile.id, name: name, description: descInput.value.trim(),
          seeking: selectedSeeking,
          externalLink: linkInput.value.trim(), startDate: dateInput.value, category: categorySelect.value,
        }).then(function () {
          loadProfileProjects();
        }).catch(function (err) { saveMsg.textContent = err.message; });
      });

      var delBtn = document.createElement('button');
      delBtn.type = 'button'; delBtn.className = 'iconBtn danger'; delBtn.textContent = t('Supprimer');
      delBtn.addEventListener('click', function () {
        TMT.ui.confirm(t('Supprimer ce projet ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
        api('DELETE', '/api/profile/projects/' + p.id + '?userId=' + profile.id)
          .then(loadProfileProjects)
          .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
      });
      });

      var actionsWrap = document.createElement('div');
      actionsWrap.className = 'rowActions';
      actionsWrap.appendChild(saveBtn);
      actionsWrap.appendChild(delBtn);

      panel.appendChild(nameInput);
      panel.appendChild(descInput);
      panel.appendChild(seekingHint);
      panel.appendChild(seekingBox);
      panel.appendChild(categorySelect);
      panel.appendChild(moreBtn);
      panel.appendChild(moreDetails);
      panel.appendChild(saveMsg);
      panel.appendChild(actionsWrap);
      row.appendChild(panel);

      // Clic sur la ligne (hors ▲▼, qui isolent leur propre clic) :
      // ouvre/referme le panneau d'édition — même principe que le clic sur
      // une activité SOLO dans #tab-activity (renderActivitiesSettings).
      header.addEventListener('click', function () {
        if (projectsEditMode) return;
        panel.classList.toggle('hidden');
        updateProjectDragHandlesState();
      });

      box.appendChild(row);
    });

    updateProjectDragHandlesState();
  }

  // Le "+" vit désormais dans la bande de la barre supérieure (4 septembre
  // 2026) : il ouvre le panneau flottant ET y déplie le formulaire d'ajout,
  // plutôt que de basculer un formulaire déjà à l'écran. stopPropagation()
  // évite que le clic soit aussitôt capté par l'écouteur "clic en dehors"
  // posé plus bas.
  $('addProjectBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var alreadyAdding = !$('profileProjectsPanel').classList.contains('hidden')
      && !$('newProjectCard').classList.contains('hidden');
    if (alreadyAdding) { closeProjectsPanel(); return; }
    openProjectsPanel(null);
    $('newProjectCard').classList.remove('hidden');
  });

  var newProjectSeeking = [];
  renderSeekingPicker($('newProjectSeeking'), newProjectSeeking);

  // Dropdown de catégorie construit une seule fois ici et monté à la place
  // de #newProjectCategoryMount (voir commentaire dans index.html), avec
  // l'id "newProjectCategory" repris sur le dropdown lui-même — tout le
  // reste du code (resetNewProjectForm, newProjectSave) continue donc à
  // écrire/lire $('newProjectCategory').value sans rien changer d'autre.
  var newProjectCategoryDropdown = buildCategoryDropdown('');
  newProjectCategoryDropdown.id = 'newProjectCategory';
  $('newProjectCategoryMount').replaceWith(newProjectCategoryDropdown);

  // Palier 3 du formulaire d'ajout : replié par défaut derrière "+ Ajouter
  // des détails" — même bouton/pattern que #newActivityCard (dixième
  // passage) et que le panneau d'édition de chaque projet existant
  // ci-dessus (moreBtn/moreDetails dans renderProjectsList).
  $('newProjectMoreBtn').addEventListener('click', function () {
    $('newProjectMoreDetails').classList.toggle('hidden');
  });

  // startDate pré-rempli à la date du jour (2 septembre 2026, chantier
  // "Simplification du formulaire de saisie Projets") : reste un champ
  // modifiable, ce n'est qu'une valeur de départ pratique — la plupart des
  // projets ajoutés démarrent le jour même de leur saisie. toDateValue
  // (voir plus haut dans ce fichier, récapitulatif du STOP) donne la date
  // LOCALE au format attendu par <input type=date>, jamais l'UTC.
  function resetNewProjectForm() {
    $('newProjectName').value = ''; $('newProjectDesc').value = '';
    $('newProjectLink').value = '';
    $('newProjectStartDate').value = toDateValue(new Date());
    $('newProjectCategory').value = '';
    newProjectSeeking.length = 0;
    renderSeekingPicker($('newProjectSeeking'), newProjectSeeking);
    $('newProjectMoreDetails').classList.add('hidden');
  }
  resetNewProjectForm();

  $('newProjectSave').addEventListener('click', function () {
    var name = $('newProjectName').value.trim();
    var msg = $('newProjectMsg');
    if (!name) { msg.textContent = t('Le nom du projet est requis.'); return; }
    msg.textContent = '';
    api('POST', '/api/profile/projects', {
      userId: profile.id, name: name, description: $('newProjectDesc').value.trim(),
      seeking: newProjectSeeking,
      externalLink: $('newProjectLink').value.trim(), startDate: $('newProjectStartDate').value,
      category: $('newProjectCategory').value,
    }).then(function () {
      resetNewProjectForm();
      $('newProjectCard').classList.add('hidden');
      loadProfileProjects();
    }).catch(function (err) { msg.textContent = err.message; });
  });

  // ===================== PAGE DE VISITE DE PROFIL (#viewProfileModal) =====
  // Voir le commentaire dans index.html, juste au-dessus de la modale.
  // Entièrement en LECTURE SEULE : aucun bouton d'édition, de suppression,
  // de réordonnancement ni de pièce jointe ici — visiter un profil ne
  // modifie jamais rien, ni chez le visiteur ni chez le visité.
  //
  // ⚠️ 2 septembre 2026 (demande d'Emilien) : ne montrait que les projets, et
  // seulement à un abonné accepté. Montre désormais, dans l'ordre qu'il a
  // fixé — identité, Projets, Statistiques (Répartition + Graphique
  // seulement), Messages. Les trois premières sections sont un APERÇU PUBLIC
  // (tout membre identifié), les messages restent réservés aux abonnés
  // acceptés : c'est le serveur qui tranche (canViewProjects/canViewPosts
  // dans server/routes/profile.js), ce panneau se contente d'afficher ce
  // qu'il a bien voulu renvoyer, et `canSeePosts` lui évite d'appeler la
  // route des messages juste pour se prendre un 403.
  //
  // Ouverte depuis renderNameOnlyList (Abonnés & Abonnements, ci-dessous) et
  // renderSearchResults (découverte de Communauté, plus haut) au clic sur la
  // ligne d'identité (jamais sur le bouton d'action de la ligne, un élément
  // distinct, donc jamais concerné par ce clic).
  var viewProfileUserId = null;        // profil actuellement visité (null = modale fermée)
  var viewProfilePiePeriod = 'week';   // période propre au camembert de CETTE page
  var viewProfileChartGranularity = 'day';
  // ⚠️ 2 septembre 2026, suite (demande d'Emilien : « je souhaite que la
  // partie message soit une option qui peut être sélectionnée au même niveau
  // que statistique. Je vois les statistiques par défaut ou je peux choisir
  // de regarder les messages de l'utilisateur ») : Statistiques et Messages
  // ne s'empilent plus, ce sont deux vues alternatives du même espace.
  var viewProfileSection = 'stats';    // 'stats' | 'messages' — 'stats' par défaut à chaque ouverture
  var viewProfileCanSeePosts = false;  // renseigné par GET /profile/:id/public (canSeePosts)
  // 7 septembre 2026, chantier « minimisation + confidentialité par défaut » :
  // renseigné par le champ canSeeContent de la même réponse. Gouverne les
  // STATISTIQUES et le DÉTAIL DES PROJETS, qui ne sont plus visibles de tout
  // membre identifié mais des seuls abonnés acceptés. Volontairement une
  // variable distincte de viewProfileCanSeePosts, comme les deux gardes le
  // sont côté serveur.
  var viewProfileCanSeeContent = false;
  var viewProfilePostsLoaded = false;  // les messages ne sont chargés qu'à la première sélection

  // Bascule entre les deux vues. Volontairement séparée de leur CHARGEMENT :
  // les statistiques sont chargées à l'ouverture du profil (c'est la vue par
  // défaut, elle doit être prête tout de suite), les messages seulement à la
  // première sélection de leur onglet — inutile d'aller les chercher tant
  // que personne ne les regarde, et ça évite un appel systématique qui se
  // serait de toute façon soldé par un refus pour un non-abonné.
  // ⚠️ 2 septembre 2026 (demande d'Emilien : « lorsque je passe de
  // statistiques à message, je souhaite que cela reste dans le même format,
  // qu'il n'y ait pas une diminution de la section, même s'il n'y a pas
  // beaucoup de commentaires ») : les deux vues n'ont pas la même hauteur
  // naturelle — deux graphiques d'un côté, parfois deux lignes de texte de
  // l'autre —, et la carte se rétractait brutalement à la bascule.
  //
  // On mesure donc la hauteur réelle de la vue Statistiques une fois qu'elle
  // est dessinée, et on la pose en `min-height` sur les DEUX vues. Mesurer
  // plutôt que fixer une valeur en dur dans le CSS : la hauteur des
  // statistiques dépend du nombre d'activités (légende du camembert) et de
  // la largeur de l'écran, une constante serait fausse la moitié du temps.
  // La mesure n'est possible que sur un élément visible, d'où l'appel depuis
  // le rendu des statistiques (la vue par défaut) et non depuis la bascule.
  function syncViewProfilePaneHeight() {
    var stats = $('viewProfileStatsSection');
    if (stats.classList.contains('hidden')) return; // rien à mesurer, on garde la valeur précédente
    var h = stats.offsetHeight;
    if (!h) return;
    stats.style.minHeight = h + 'px';
    $('viewProfileMessagesSection').style.minHeight = h + 'px';
  }

  function setViewProfileSection(section) {
    viewProfileSection = section === 'messages' ? 'messages' : 'stats';
    var onStats = viewProfileSection === 'stats';
    // La hauteur est figée AVANT de masquer la vue courante : une fois
    // `hidden` posé, offsetHeight vaut 0 et il n'y a plus rien à mesurer.
    syncViewProfilePaneHeight();
    $('viewProfileStatsSection').classList.toggle('hidden', !onStats);
    $('viewProfileMessagesSection').classList.toggle('hidden', onStats);
    $('viewProfileTabStats').classList.toggle('active', onStats);
    $('viewProfileTabMessages').classList.toggle('active', !onStats);
    if (!onStats && !viewProfilePostsLoaded) {
      viewProfilePostsLoaded = true;
      loadViewProfilePosts(viewProfileCanSeePosts);
    }
  }

  $('viewProfileTabStats').addEventListener('click', function () { setViewProfileSection('stats'); });
  $('viewProfileTabMessages').addEventListener('click', function () { setViewProfileSection('messages'); });

  function openProfileViewModal(userId, name, color) {
    viewProfileUserId = userId;

    // Remise à zéro complète : la modale est réutilisée d'un profil à
    // l'autre, il ne doit jamais rester une miette du précédent affichée le
    // temps que les réponses arrivent.
    // Le nom affiché ici n'est que le prénom connu de la ligne cliquée : le
    // nom COMPLET (avec le nom de famille) arrive avec la réponse de
    // /profile/:id/public et remplace celui-ci — voir
    // renderViewProfileIdentity. Cet affichage immédiat évite un en-tête
    // vide le temps de la requête.
    $('viewProfileIdentityName').textContent = name;
    $('viewProfileAvatarImg').classList.add('hidden');
    $('viewProfileAvatarImg').removeAttribute('src');
    $('viewProfileAvatarInitial').classList.remove('hidden');
    $('viewProfileAvatarInitial').textContent = name ? name.trim().charAt(0).toUpperCase() : '?';
    $('viewProfileAvatar').style.background = color || 'var(--purple)';
    // Le point vert repart masqué : l'état du chrono du profil PRÉCÉDENT ne
    // doit jamais rester affiché le temps que la réponse arrive.
    $('viewProfileLiveDot').classList.add('hidden');
    // Suivre + Contact (7 septembre 2026, demande d'Emilien) : la rangée
    // appartient au profil PRÉCÉDENT tant que la réponse de /public n'est
    // pas revenue — masquée et vidée comme le reste, voir
    // renderViewProfileFollowRow plus bas, appelée une fois cette réponse
    // arrivée.
    $('viewProfileActionsRow').classList.add('hidden');
    renderViewProfileScore(null);
    $('viewProfileFollowSlot').innerHTML = '';
    $('viewProfileContactSlot').innerHTML = '';
    $('viewProfileContactSlot').classList.add('hidden');
    $('viewProfileProjectsList').innerHTML = '';
    $('viewProfileProjectsEmptyHint').classList.add('hidden');
    // Le détail déplié appartient au profil PRÉCÉDENT — jamais de fuite d'un
    // projet à l'autre le temps que la nouvelle liste arrive.
    $('viewProfileProjectDetail').classList.add('hidden');
    $('viewProfileProjectDetail').innerHTML = '';
    $('viewProfileProjectsMsg').textContent = '';
    clearViewProfileStats();
    $('viewProfilePostsList').innerHTML = '';
    $('viewProfilePostsEmptyHint').classList.add('hidden');
    $('viewProfilePostsLockedHint').classList.add('hidden');
    $('viewProfileProjectsLockedHint').classList.add('hidden');
    $('viewProfileStatsLockedHint').classList.add('hidden');
    $('viewProfilePieBlock').classList.remove('hidden');
    $('viewProfileChartBlock').classList.remove('hidden');
    if (TMT.visitorStats) TMT.visitorStats.reset();
    // Sondages du profil visité (3 septembre 2026, discussion "Sondages") :
    // remis à zéro ET remasqués comme le reste — le bloc se réaffichera de
    // lui-même si ce profil-ci en a (voir mountPolls, plus bas). Chargé plus
    // bas dans cette même fonction, après la remise à zéro complète.
    $('viewProfilePollsList').innerHTML = '';
    $('viewProfilePollsEmptyHint').classList.add('hidden');
    $('viewProfilePollsBlock').classList.add('hidden');

    // Période/granularité remises à leur valeur par défaut à chaque
    // ouverture — même principe que l'onglet Statistiques, qui repart
    // systématiquement sur la fenêtre en cours plutôt que de garder celle
    // choisie la fois précédente sur un autre profil.
    viewProfilePiePeriod = 'week';
    viewProfileChartGranularity = 'day';
    viewProfilePieMenu.sync();
    viewProfileChartMenu.sync();

    // Le sélecteur repart lui aussi sur "Statistiques" à chaque ouverture, y
    // compris si "Messages" était affiché sur le profil précédent. La
    // hauteur figée par syncViewProfilePaneHeight est remise à zéro : celle
    // du profil précédent n'a aucune raison de valoir pour celui-ci (nombre
    // d'activités différent, donc légende de camembert différente).
    viewProfileCanSeePosts = false;
    viewProfileCanSeeContent = false;
    viewProfilePostsLoaded = false;
    $('viewProfileStatsSection').style.minHeight = '';
    $('viewProfileMessagesSection').style.minHeight = '';
    setViewProfileSection('stats');

    // Le contenu de la modale peut être long (projets + deux graphiques +
    // messages) : on la rouvre toujours en haut, jamais là où le défilement
    // du profil précédent s'était arrêté. ⚠️ C'est #viewProfileScroll qui
    // défile, plus la carte elle-même, depuis que l'en-tête d'identité a été
    // sorti du défilement (voir styles.css).
    $('viewProfileScroll').scrollTop = 0;

    $('viewProfileModal').classList.remove('hidden');

    api('GET', '/api/profile/' + userId + '/public?viewerId=' + profile.id)
      .then(function (card2) {
        // Même garde que loadViewProfileStats : la modale a pu être refermée
        // ou rouverte sur quelqu'un d'autre pendant la requête.
        if (viewProfileUserId !== userId) return;
        renderViewProfileIdentity(card2);
        renderViewProfileScore(card2);
        renderViewProfileFollowRow(card2);
        viewProfileCanSeePosts = !!card2.canSeePosts;
        // 7 septembre 2026 : statistiques et détail des projets ne partent
        // plus en parallèle de cette requête — ils attendent de savoir si
        // l'accès est accordé, exactement comme les publications le font
        // déjà. Sans ça, on déclencherait deux 403 à chaque visite d'un
        // profil qu'on ne suit pas.
        viewProfileCanSeeContent = !!card2.canSeeContent;
        loadViewProfileProjects();
        loadViewProfileStats();
        // Cas de course réel : on peut cliquer "Messages" AVANT que cette
        // réponse n'arrive. Le clic ne savait pas encore si l'accès était
        // accordé, il n'a donc rien chargé — c'est ici qu'on rattrape.
        if (viewProfileSection === 'messages') {
          viewProfilePostsLoaded = true;
          loadViewProfilePosts(viewProfileCanSeePosts);
        }
      })
      .catch(function (err) { $('viewProfileProjectsMsg').textContent = err.message; });

    // (Projets et statistiques sont chargés dans le .then() de /public
    //  ci-dessus, une fois canSeeContent connu.)
    // Sondages du profil visité (3 septembre 2026, discussion "Sondages") :
    // premier niveau d'accès (tout membre identifié), comme les projets et
    // les statistiques juste au-dessus — et contrairement aux messages,
    // réservés aux abonnés acceptés. mountPolls porte sa propre garde
    // anti-réponse-en-vol, sur le même principe que viewProfileUserId.
    viewProfilePollsMount.load();
  }

  // Score d'exécution du profil visité : le serveur ne l'envoie que si le membre a choisi de l'afficher.
  function renderViewProfileScore(card) {
    var s = card && card.score;
    $('viewProfileScoreBlock').classList.toggle('hidden', !s);
    $('viewProfileScorePoles').innerHTML = '';
    if (!s) return;
    $('viewProfileScoreValue').textContent = String(s.score);
    (s.poles || []).forEach(function (p) {
      var row = document.createElement('div');
      row.className = 'viewProfileScoreRow';
      var top = document.createElement('div');
      top.className = 'viewProfileScoreRowTop';
      var name = document.createElement('span'); name.textContent = p.label;
      var val = document.createElement('span'); val.textContent = String(p.score);
      top.appendChild(name); top.appendChild(val);
      var bar = document.createElement('div'); bar.className = 'viewProfileScoreBar';
      var fill = document.createElement('i'); fill.style.width = Math.max(0, Math.min(100, p.score)) + '%';
      bar.appendChild(fill);
      row.appendChild(top); row.appendChild(bar);
      $('viewProfileScorePoles').appendChild(row);
    });
  }

  function renderViewProfileIdentity(card) {
    // Nom COMPLET (prénom + nom de famille quand il existe), exactement
    // comme sa propre carte Identité l'affiche pour soi — demande d'Emilien
    // du 2 septembre 2026. Un seul endroit dans la page porte le nom depuis
    // ce même passage : celui de l'en-tête de la modale a été retiré.
    $('viewProfileIdentityName').textContent = card.lastName ? (card.name + ' ' + card.lastName) : card.name;
    // Point vert « chrono en cours » (3 septembre 2026, demande d'Emilien) :
    // instantané au moment de l'ouverture du profil — cette page ne
    // s'abonne à rien et ne se rafraîchit pas toute seule.
    $('viewProfileLiveDot').classList.toggle('hidden', !card.chronoRunning);
    if (card.avatar) {
      $('viewProfileAvatarImg').src = card.avatar;
      $('viewProfileAvatarImg').classList.remove('hidden');
      $('viewProfileAvatarInitial').classList.add('hidden');
      $('viewProfileAvatar').style.background = 'transparent';
    } else {
      $('viewProfileAvatarImg').classList.add('hidden');
      $('viewProfileAvatarImg').removeAttribute('src');
      $('viewProfileAvatarInitial').classList.remove('hidden');
      $('viewProfileAvatarInitial').textContent = card.name ? card.name.trim().charAt(0).toUpperCase() : '?';
      $('viewProfileAvatar').style.background = card.color || 'var(--purple)';
    }
  }

  // ----- Suivre + Contact de la page de visite (7 septembre 2026, demande
  // d'Emilien : « ajouter une option contact et suivre directement sur la
  // fenêtre des profils utilisateurs [...] pour que les autres puissent le
  // contacter. Mail ou téléphone ») -----
  // ⚠️ Ceci REVIENT sur le cadrage du 2 septembre 2026, qui excluait
  // délibérément un bouton "Suivre" et les compteurs d'abonnés de cette
  // page (voir noesis-timetracker-journal-profil.md) — seul le bouton
  // Suivre est repris ici, PAS les compteurs, qu'Emilien a explicitement
  // choisi de laisser de côté à cette occasion.
  //
  // `card` est l'objet renvoyé par GET /profile/:userId/public, qui porte
  // désormais aussi `followId`/`followStatus` (même calcul que
  // relationFor() dans server/routes/follows.js, voir followRelation() côté
  // serveur) et `contactEmail`/`contactPhone` (jamais `phone`/`email`
  // eux-mêmes) — null/absent tant que le propriétaire n'a pas activé le
  // canal correspondant ET que ce visiteur n'est pas un abonné accepté.
  function renderViewProfileFollowRow(card) {
    var row = $('viewProfileActionsRow');
    var contactSlot = $('viewProfileContactSlot');
    contactSlot.innerHTML = '';
    contactSlot.classList.add('hidden');
    var oldRdv = row.querySelector('.viewProfileRdvBtn'); if (oldRdv) oldRdv.remove(); // bouton « Réserver » du profil précédent

    // Jamais de bouton Suivre ni de contact sur SON PROPRE profil — on ne
    // se suit ni ne se contacte soi-même. Ce cas ne devrait normalement pas
    // se présenter (rien n'ouvre #viewProfileModal sur soi-même), mais
    // mieux vaut une rangée simplement masquée qu'un bouton absurde si ça
    // arrivait malgré tout.
    var blockSlot = $('viewProfileBlockSlot');
    blockSlot.innerHTML = '';
    blockSlot.classList.add('hidden');
    if (card.isSelf) {
      $('viewProfileFollowSlot').innerHTML = '';
      row.classList.add('hidden');
      return;
    }
    // « Bloquer » tout en bas de la fenêtre, séparé, violet (R4/R28), avec confirmation.
    var blockBtn = document.createElement('button');
    blockBtn.type = 'button'; blockBtn.className = 'cmpBtn'; blockBtn.textContent = t('Bloquer');
    blockBtn.addEventListener('click', function () {
      confirmBlockMember(card.id, fullName(card.name, card.lastName), closeProfileViewModal);
    });
    blockSlot.appendChild(blockBtn);
    blockSlot.classList.remove('hidden');

    renderViewProfileFollowButton(card);

    var links = [];
    if (card.contactEmail) links.push(buildViewProfileContactLink('mailto:' + card.contactEmail, '✉️', card.contactEmail));
    if (card.contactPhone) links.push(buildViewProfileContactLink('tel:' + card.contactPhone, '📞', card.contactPhone));
    if (links.length) {
      links.forEach(function (a) { contactSlot.appendChild(a); });
      contactSlot.classList.remove('hidden');
    }

    // Prise de rendez-vous (7 déc. 2026) : si ce membre a un lien de réservation actif, « Réserver » ouvre la même page publique /rdv/<jeton>.
    if (card.rdvToken) {
      var rdvBtn = document.createElement('button');
      rdvBtn.type = 'button'; rdvBtn.className = 'cmpBtn viewProfileRdvBtn'; rdvBtn.textContent = t('Réserver');
      rdvBtn.addEventListener('click', function () { window.open('/rdv/' + encodeURIComponent(card.rdvToken), '_blank', 'noopener'); });
      row.appendChild(rdvBtn);
    }

    row.classList.remove('hidden');
  }

  // Bouton Suivre / Demande envoyée / Se désabonner — même mécanique que
  // dans renderSearchResults (découverte de Communauté), simplement rendue
  // ici dans un seul slot au lieu d'une ligne de liste, et réutilisant
  // buildUnfollowButton tel quel (voir plus haut dans ce fichier). Séparée
  // de renderViewProfileFollowRow pour pouvoir se re-rendre seule après
  // chaque action (suivre/annuler/se désabonner), sans toucher au slot
  // Contact à côté. `target` fige le profil concerné au moment du clic :
  // si la modale a été refermée ou rouverte sur quelqu'un d'autre pendant
  // l'appel, la réponse est ignorée — même garde que partout ailleurs sur
  // cette page (viewProfileUserId).
  function renderViewProfileFollowButton(card) {
    var slot = $('viewProfileFollowSlot');
    slot.innerHTML = '';
    var target = card.id;

    if (card.followStatus === 'accepted') {
      slot.appendChild(buildUnfollowButton(card.followId, card.name, function () {
        if (viewProfileUserId !== target) return;
        card.followStatus = 'none';
        card.followId = null;
        renderViewProfileFollowButton(card);
        // Se désabonner retire l'accès "abonné accepté" à l'instant même :
        // le contact affiché à côté (chargé avec l'accès d'AVANT ce clic)
        // n'a plus lieu d'être visible sans réouvrir la page — voir la même
        // règle côté serveur (canSeePosts) dans GET /profile/:userId/public.
        card.contactEmail = null;
        card.contactPhone = null;
        var contactSlot = $('viewProfileContactSlot');
        contactSlot.innerHTML = '';
        contactSlot.classList.add('hidden');
        loadFollowingFeed();
      }));
      return;
    }

    if (card.followStatus === 'pending') {
      var cancelBtn = document.createElement('button');
      cancelBtn.className = 'iconBtn';
      cancelBtn.textContent = t('Demande envoyée');
      cancelBtn.title = t('Annuler la demande');
      cancelBtn.addEventListener('click', function () {
        api('DELETE', '/api/follows/' + card.followId + '?userId=' + profile.id)
          .then(function () {
            if (viewProfileUserId !== target) return;
            card.followStatus = 'none';
            card.followId = null;
            renderViewProfileFollowButton(card);
          })
          .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
      });
      slot.appendChild(cancelBtn);
      return;
    }

    var followBtn = document.createElement('button');
    followBtn.className = 'iconBtn';
    followBtn.textContent = t('Suivre');
    followBtn.addEventListener('click', function () {
      followBtn.disabled = true;
      api('POST', '/api/follows', { followerId: profile.id, followeeId: card.id })
        .then(function (r) {
          if (viewProfileUserId !== target) return;
          card.followStatus = 'pending';
          card.followId = r.id;
          renderViewProfileFollowButton(card);
        })
        .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); followBtn.disabled = false; });
    });
    slot.appendChild(followBtn);
  }

  // Lien mailto:/tel: habillé comme .iconBtn (voir styles.css) — un <a>, pas
  // un <button> : cliquer doit ouvrir l'app mail/téléphone du visiteur, pas
  // déclencher un appel réseau côté Noèsis.
  function buildViewProfileContactLink(href, icon, label) {
    var a = document.createElement('a');
    a.className = 'iconBtn viewProfileContactLink';
    a.href = href;
    a.textContent = icon + ' ' + label;
    return a;
  }

  // ----- Statistiques du profil visité : Répartition + Graphique -----
  // Un seul appel serveur pour les deux sections (GET /profile/:id/stats),
  // comme l'onglet Statistiques le fait depuis que le camembert est alimenté
  // par la réponse de la Feuille de temps : deux sections nourries par une
  // même réponse ne peuvent pas diverger. Un changement de période ou de
  // granularité recharge simplement l'ensemble — deux graphiques, c'est
  // assez peu pour ne pas justifier deux routes.
  // 7 septembre 2026 : le détail des projets est réservé aux abonnés
  // acceptés. Le NOMBRE de projets, lui, reste visible de tous — il vient de
  // la recherche (GET /users/search), pas d'ici.
  function loadViewProfileProjects() {
    if (!viewProfileUserId || !profile) return;
    var target = viewProfileUserId;
    if (!viewProfileCanSeeContent) {
      $('viewProfileProjectsLockedHint').classList.remove('hidden');
      $('viewProfileProjectsEmptyHint').classList.add('hidden');
      $('viewProfileProjectsList').innerHTML = '';
      $('viewProfileProjectDetail').classList.add('hidden');
      return;
    }
    $('viewProfileProjectsLockedHint').classList.add('hidden');
    api('GET', '/api/profile/' + target + '/projects?viewerId=' + profile.id)
      .then(function (list) {
        if (viewProfileUserId !== target) return;
        renderViewProfileProjects(list);
      })
      .catch(function (err) { $('viewProfileProjectsMsg').textContent = err.message; });
  }

  // Vide camembert + graphique + libellé de la page de visite (réouverture
  // sur un autre profil, ou accès refusé). L'infobulle repart masquée : celle
  // du profil PRÉCÉDENT n'a aucune raison de rester affichée.
  function clearViewProfileStats() {
    $('viewProfilePie').innerHTML = '';
    $('viewProfilePieEmptyHint').classList.add('hidden');
    $('viewProfileStatsLabel').textContent = '';
    $('viewProfileChart').innerHTML = '';
    $('viewProfileChartLegend').innerHTML = '';
    $('viewProfileChartTooltip').classList.add('hidden');
    $('viewProfileChartEmptyHint').classList.add('hidden');
  }

  function loadViewProfileStats() {
    if (!viewProfileUserId || !profile) return;
    var target = viewProfileUserId;
    if (!viewProfileCanSeeContent) {
      $('viewProfileStatsLockedHint').classList.remove('hidden');
      // Les deux blocs sont MASQUÉS, pas seulement vidés : laisser leurs
      // cadres « Répartition »/« Graphique » avec leurs menus « ⋮ » donnerait
      // l'impression d'un chargement en cours, ou pire, d'un profil sans
      // aucune activité — deux lectures fausses.
      $('viewProfilePieBlock').classList.add('hidden');
      $('viewProfileChartBlock').classList.add('hidden');
      clearViewProfileStats();
      if (TMT.visitorStats) TMT.visitorStats.lock();
      syncViewProfilePaneHeight();
      return;
    }
    $('viewProfileStatsLockedHint').classList.add('hidden');
    $('viewProfilePieBlock').classList.remove('hidden');
    $('viewProfileChartBlock').classList.remove('hidden');
    if (TMT.visitorStats) TMT.visitorStats.unlock(target);
    api('GET', '/api/profile/' + target + '/stats?viewerId=' + profile.id +
        '&period=' + viewProfilePiePeriod + '&granularity=' + viewProfileChartGranularity)
      .then(function (data) {
        // La modale a pu être refermée (ou rouverte sur quelqu'un d'autre)
        // pendant la requête : on ne dessine jamais les chiffres d'un profil
        // dans la page d'un autre.
        if (viewProfileUserId !== target) return;
        var breakdown = data.breakdown || { totalSeconds: 0, activities: [] };
        $('viewProfileStatsLabel').textContent = data.label ? t(data.label) : '';
        renderPie(breakdown.activities || [], breakdown.totalSeconds, { wrap: 'viewProfilePie', emptyHint: 'viewProfilePieEmptyHint' });
        renderChart(data.chart || [], VIEW_PROFILE_CHART_IDS);
        syncViewProfilePaneHeight();
      })
      .catch(function (err) { $('viewProfileProjectsMsg').textContent = err.message; });
  }

  var viewProfilePieMenu = bindPeriodMenu({
    btn: $('viewProfilePiePeriodBtn'), menu: $('viewProfilePiePeriodMenu'),
    get: function () { return viewProfilePiePeriod; },
    set: function (v) { viewProfilePiePeriod = v; },
    onChange: loadViewProfileStats,
  });
  var viewProfileChartMenu = bindPeriodMenu({
    btn: $('viewProfileChartPeriodBtn'), menu: $('viewProfileChartPeriodMenu'),
    get: function () { return viewProfileChartGranularity; },
    set: function (v) { viewProfileChartGranularity = v; },
    onChange: loadViewProfileStats,
  });

  // 14 septembre 2026 : rendu réunifié dans renderChart (voir son commentaire
  // plus haut, au-dessus de sa définition) — cette page utilise le même axe
  // par activité que l'onglet Statistiques (buildChartSeries, inchangé), donc
  // seuls les ids/dimensions propres à cette page lui sont passés. Hauteur et
  // paddings plus compacts qu'ailleurs (160/12/24 au lieu de 180/14/26) et
  // largeur minimale sans dépendance à box.clientWidth : valeurs reprises
  // telles quelles de l'ancienne implémentation pour un rendu inchangé.
  var VIEW_PROFILE_CHART_IDS = {
    box: 'viewProfileChart', wrap: 'viewProfileChartWrap',
    legend: 'viewProfileChartLegend', tooltip: 'viewProfileChartTooltip',
    emptyHint: 'viewProfileChartEmptyHint',
    height: 160, padTop: 12, padBottom: 24,
    minWidthFloor: 280, useClientWidth: false,
  };
  // ----- Messages "Communauté" du profil visité (abonnés acceptés) -----
  // `allowed` vient de canSeePosts (GET /profile/:id/public) : quand l'accès
  // n'est pas accordé, on n'appelle même pas la route — le serveur a déjà
  // répondu, inutile de lui demander un 403 pour le plaisir.
  function loadViewProfilePosts(allowed) {
    if (!viewProfileUserId || !profile) return;
    var target = viewProfileUserId;
    if (!allowed) {
      $('viewProfilePostsLockedHint').classList.remove('hidden');
      $('viewProfilePostsEmptyHint').classList.add('hidden');
      $('viewProfilePostsList').innerHTML = '';
      return;
    }
    $('viewProfilePostsLockedHint').classList.add('hidden');
    api('GET', '/api/profile/' + target + '/posts?viewerId=' + profile.id)
      .then(function (list) {
        if (viewProfileUserId !== target) return;
        var box = $('viewProfilePostsList');
        box.innerHTML = '';
        $('viewProfilePostsEmptyHint').classList.toggle('hidden', list.length > 0);
        list.forEach(function (post) { box.appendChild(buildViewProfilePostCard(post)); });
        box.scrollTop = box.scrollHeight;
      })
      .catch(function (err) { $('viewProfileProjectsMsg').textContent = err.message; });
  }

  // Carte d'un message en lecture seule — mêmes classes que le fil de son
  // propre profil (.discussionMsg), sans le bouton de suppression ni le
  // trombone, et avec des pièces jointes non supprimables
  // (buildAttachmentRowReadOnly, déjà écrite pour le flux "Suivi").
  function buildViewProfilePostCard(post) {
    var card = document.createElement('div');
    card.className = 'discussionMsg';
    // Cible du renvoi depuis une notification de publication (28 septembre
    // 2026, décision d'Emilien relayée par Notifications) : le clic ne mène
    // plus au flux Suivi de Communauté mais au PROFIL DE L'AUTEUR, onglet
    // Publications, avec la publication concernée en surbrillance. Le même
    // attribut existe déjà sur les cartes du flux Suivi
    // (buildFollowingPostCard) ; ici il est lu sous la forme
    // '#viewProfilePostsList [data-post-id="…"]'. `id` est bien renvoyé par
    // GET /api/profile/:userId/posts (SELECT id, body, createdAt).
    // Ne pas retirer sans prévenir Notifications.
    card.dataset.postId = post.id;

    var head = document.createElement('div');
    head.className = 'rowTop';
    var when = document.createElement('span');
    when.className = 'meta';
    var d = new Date(post.createdAt);
    when.textContent = d.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' }) + ' · ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    head.appendChild(when);
    card.appendChild(head);

    if (post.body) {
      var body = document.createElement('p');
      body.className = 'note';
      // Liens cliquables depuis le 3 septembre 2026 — voir linkifyText() plus haut.
      body.appendChild(linkifyText(post.body));
      card.appendChild(body);
    }

    if (post.attachments && post.attachments.length > 0) {
      var attWrap = document.createElement('div');
      attWrap.className = 'attachmentList';
      post.attachments.forEach(function (att) { attWrap.appendChild(buildAttachmentRowReadOnly(att)); });
      card.appendChild(attWrap);
    }

    return card;
  }

  // 5 septembre 2026, demande d'Emilien : « je souhaite que les projets
  // apparaissent comme sur le profil avec des cases qui peuvent défiler de
  // gauche à droite [...] les détails des projets n'apparaissent que
  // lorsqu'on clic sur le projet ». Remplace l'ancienne liste verticale de
  // .activityRow (nom + description toujours visible + panneau dépliable
  // par ligne) par une bande horizontale de "cases" compactes (nom + badges
  // seulement, jamais de description) et un panneau de détail UNIQUE sous la
  // bande, rempli au clic — même principe que la bande de pastilles de son
  // PROPRE profil (renderTopbarProjects, 4 septembre 2026), mais un vrai
  // panneau plutôt qu'un dépliage sur place : contrairement à une pastille
  // dans .topbar (position: fixed, panneau flottant obligatoire), une case
  // ici peut se permettre de pousser le contenu qui suit, la page défile
  // déjà (#viewProfileScroll).
  function renderViewProfileProjects(list) {
    var box = $('viewProfileProjectsList');
    var detailBox = $('viewProfileProjectDetail');
    box.innerHTML = '';
    detailBox.innerHTML = '';
    detailBox.classList.add('hidden');
    $('viewProfileProjectsEmptyHint').classList.toggle('hidden', list.length > 0);

    // Un seul projet déplié à la fois, dans CE panneau — jamais un panneau
    // par case, sinon la bande elle-même grandirait à chaque clic.
    var openProjectId = null;

    list.forEach(function (p) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'viewProfileProjectCase';
      // Nom complet en info-bulle : rien n'est perdu, seulement replié sur
      // la case elle-même (voir projectCaseDisplayName ci-dessus).
      card.title = p.name;

      var nameSpan = document.createElement('span');
      nameSpan.className = 'viewProfileProjectCaseName';
      nameSpan.textContent = projectCaseDisplayName(p.name);
      card.appendChild(nameSpan);

      var badges = buildSeekingBadges(p.seeking, false);
      if (badges) card.appendChild(badges);

      card.addEventListener('click', function () {
        var wasOpen = openProjectId === p.id;
        box.querySelectorAll('.viewProfileProjectCase.active').forEach(function (el) {
          el.classList.remove('active');
        });
        // Re-cliquer la case déjà ouverte referme le détail (pas de nouveau
        // clic ailleurs nécessaire pour le masquer).
        if (wasOpen) {
          openProjectId = null;
          detailBox.classList.add('hidden');
          detailBox.innerHTML = '';
          return;
        }
        openProjectId = p.id;
        card.classList.add('active');
        detailBox.innerHTML = '';
        // Le nom est répété ici : la case qui l'a ouvert peut être défilée
        // hors de vue une fois le panneau affiché, surtout sur un écran
        // étroit avec plusieurs projets.
        var title = document.createElement('p');
        title.className = 'activityRowName';
        title.textContent = p.name;
        detailBox.appendChild(title);
        var fullBadges = buildSeekingBadges(p.seeking, true);
        if (fullBadges) detailBox.appendChild(fullBadges);
        detailBox.appendChild(buildProjectDetailFields(p));
        if (!p.description && !p.externalLink && !p.startDate && !p.category && !fullBadges) {
          var none = document.createElement('p');
          none.className = 'hint';
          none.textContent = t('Aucun détail supplémentaire pour ce projet.');
          detailBox.appendChild(none);
        }
        detailBox.classList.remove('hidden');
      });

      box.appendChild(card);
    });
  }

  // Fermeture : `viewProfileUserId` repasse à null, ce qui neutralise au
  // passage toute réponse encore en vol (voir les gardes `viewProfileUserId
  // !== target` plus haut) — sans ça, une réponse lente pourrait redessiner
  // des chiffres dans une modale déjà refermée, ou pire, rouverte sur
  // quelqu'un d'autre.
  function closeProfileViewModal() {
    viewProfileUserId = null;
    $('viewProfileModal').classList.add('hidden');
  }
  $('viewProfileModalClose').addEventListener('click', closeProfileViewModal);
  // Clic sur le fond assombri (en dehors de la carte) pour fermer, comme
  // #communityMembersModal.
  $('viewProfileModal').addEventListener('click', function (e) {
    if (e.target === this) closeProfileViewModal();
  });

  // ===================== ZONE DE DISCUSSION (Profil) =====================
  // Remplace la zone "Note" du Chrono, retirée le 31 août 2026 (demande
  // d'Emilien : « ajouter une zone de discussion sur le profil [...] et
  // retirer la zone note dans chrono ») — voir #profileDiscussionBlock dans
  // index.html. Recentrée sur un seul fil personnel plus tard le même jour
  // (nouvelle demande d'Emilien : « que la discussion sur le profil ne soit
  // que pour la communauté [...] enlever l'option membre puisqu'elle se
  // trouve déjà dans activité ») : la sous-partie "Membres"
  // (profileDiscussionMembers*, qui réutilisait TEL QUEL le fil d'une
  // activité partagée — table activity_messages, routes
  // /api/community/activity-messages) a été retirée d'ici. Ce fil reste
  // accessible sans aucun changement depuis l'onglet Activité
  // (currentCommunityActivityId, loadDiscussion, renderDiscussion, jamais
  // touchés par ce chantier) : le dupliquer dans Profil était redondant.
  // Reste "Communauté" (profileDiscussionCommunity*) : fil personnel,
  // routes /api/profile/posts (server/routes/profile.js). Comme l'ancien
  // bouton "Envoyer à la communauté" qu'il remplace, personne d'autre que
  // l'auteur ne le lit ailleurs dans l'app pour l'instant — voir le
  // commentaire sur profile_posts dans server/db.js.

  // ----- Sous-partie "Communauté" (profile_posts) -----
  // Depuis le 1er septembre 2026 (demande d'Emilien : « créer une zone pour
  // écrire à sa communauté exactement comme il y a dans le profil [...] que
  // les deux zones soient identiques »), ce composeur + ce fil ont existé à
  // DEUX emplacements — la zone Discussion du Profil (#profileDiscussionBlock,
  // ids profileDiscussion*) et une zone jumelle dans Communauté
  // (#communityMyPostsBlock, ids communityMyPosts*) — pour la MÊME donnée
  // (toujours "mes" profile_posts, quel que soit l'endroit d'où on les
  // regarde). mountProfilePostsComposer(ids) fabrique une instance
  // indépendante (son propre état de pièces jointes "en attente") à partir
  // d'un jeu d'ids DOM ; chaque instance est ensuite gardée dans
  // profilePostsComposers pour pouvoir rafraîchir les autres après un
  // envoi/suppression fait depuis l'une d'elles (voir
  // refreshAllProfilePostsComposers, tout en bas). ⚠️ 29 septembre 2026
  // (épuration visuelle) : l'instance de Communauté a été retirée (demande
  // d'Emilien de supprimer l'option Publier de cet onglet) — il ne reste
  // donc plus qu'UNE instance (Profil), le mécanisme multi-instances ci-dessus
  // restant inchangé pour autant qu'un futur chantier en ajoute une autre.
  var profilePostsComposers = [];

  // ===================== FIL DE DISCUSSION — FACTORY GÉNÉRIQUE =====================
  // Généralisée le 3 septembre 2026 par la discussion "Sous-projets", à partir
  // de mountProfilePostsComposer(ids) (Communauté, 1er septembre 2026).
  //
  // POURQUOI : l'app avait déjà DEUX rendus de messages, et aucun n'était
  // réutilisable tel quel pour un fil par sous-projet —
  //   1. renderDiscussion (fil d'une activité) : multi-auteur, mais SINGLETON,
  //      câblé sur des ids fixes et sur currentCommunityActivityId. Propriété
  //      de la discussion "Général" : non modifié par ce chantier.
  //   2. mountProfilePostsComposer : bien une factory paramétrée par des ids,
  //      mais câblée en dur sur /api/profile/posts et MONO-auteur (.mine
  //      toujours vrai, ni nom ni couleur d'auteur).
  // Le fil d'un sous-projet est multi-auteur ET doit vivre sur ses propres
  // ids. Plutôt que d'écrire un TROISIÈME système, la factory existante est
  // généralisée ici : sa source de données et son mode d'affichage deviennent
  // des paramètres.
  //
  // ⚠️ mountProfilePostsComposer reste juste en dessous, sous la forme d'un
  // appel préconfiguré : la zone Discussion du Profil et la zone "écrire à sa
  // communauté" gardent EXACTEMENT le même comportement qu'avant (mêmes
  // routes, rendu mono-auteur, pièces jointes, rafraîchissement mutuel des
  // deux instances). Aucun de leurs appelants n'a été touché.
  //
  // cfg :
  //   ids               { list, emptyHint, input, sendBtn, msg,
  //                       pendingList?, attachBtn?, attachInput? }
  //   registry          tableau d'instances rafraîchies ensemble
  //   attachments       true = trombone au composeur ET sur chaque message
  //   multiAuthor       true = nom + couleur d'auteur, .mine sur les siens seulement
  //   listUrl()         url de lecture — renvoyer null quand le fil n'a pas
  //                     encore de contexte (aucun sous-projet ouvert, p. ex.)
  //   messagesOf(data)  extrait le tableau de messages de la réponse
  //   createUrl()       url d'envoi
  //   createBody(body)  corps de la requête d'envoi
  //   deleteUrl(m)      url de suppression d'un message
  //   attachUrl(m)      url d'ajout d'une pièce jointe (si attachments)
  //   attachDeletePath  chemin de suppression d'une pièce jointe (si attachments)
  //   pollMs            si défini : rafraîchissement périodique, et garde
  //                     anti-redessin (sans elle, un rafraîchissement
  //                     périodique ferait sauter le défilement à chaque tour)
  function mountMessageThread(cfg) {
    // [{ tempId, fileName, mimeType, sizeBytes, dataUrl }] — pièces jointes
    // choisies AVANT l'envoi, gardées en mémoire côté client, propres à CETTE
    // instance.
    var pendingAttachments = [];
    var renderedSignature = '';
    var pollTimer = null;

    // ⚠️ 6 septembre 2026, demande d'Emilien : « je souhaite que lorsqu'on
    // arrive au bout, elle s'agrandisse [...] à la ligne ». Réutilise
    // pollAutoGrow (défini plus bas dans ce fichier — déclaration de
    // fonction, donc "hoistée" et déjà disponible ici) plutôt que d'écrire un
    // second mécanisme : même comportement, même piège déjà résolu (hauteur
    // remise à 'auto' avant lecture de scrollHeight, garde sur élément masqué).
    // Commun aux trois instances de mountMessageThread (Communauté, Profil,
    // chat de sous-projet) — étendre à toutes les trois plutôt qu'une option
    // par instance a été confirmé par Emilien (le "en dessous" existait déjà
    // côté Profil et sous-projet ; seule Communauté avait un <input> une
    // ligne à convertir en <textarea>, voir index.html).

    function renderPending() {
      if (!cfg.attachments) return;
      var box = $(cfg.ids.pendingList);
      box.classList.toggle('hidden', pendingAttachments.length === 0);
      renderAttachmentList(box, pendingAttachments.map(function (p) {
        return { id: p.tempId, fileName: p.fileName, mimeType: p.mimeType, sizeBytes: p.sizeBytes, dataUrl: p.dataUrl };
      }), function (removedTempId) {
        pendingAttachments = pendingAttachments.filter(function (p) { return p.tempId !== removedTempId; });
        renderPending();
      }, null);
      $(cfg.ids.attachBtn).disabled = pendingAttachments.length >= MAX_NOTE_ATTACHMENTS;
    }

    // Une carte de message : texte + (si cfg.attachments) pièces jointes déjà
    // envoyées et trombone pour en ajouter une + suppression du message.
    // En mono-auteur (Profil/Communauté), `mine` est toujours vrai : ce fil
    // n'affiche que les messages de l'auteur courant. En multi-auteur
    // (sous-projet), on affiche le nom et la couleur de chacun et seul
    // l'auteur voit la croix de suppression — même règle que le fil d'une
    // activité, où le propriétaire n'a aucun droit particulier.
    function buildPostCard(post) {
      var mine = cfg.multiAuthor ? !!(profile && post.userId === profile.id) : true;

      var msg = document.createElement('div');
      // Le liséré violet ne sert QU'EN multi-auteur, à distinguer mes messages
      // de ceux des autres. Dans un fil mono-auteur (Profil, Communauté), tout
      // est de moi : le marquer sur chaque carte ne distingue rien et fait du
      // bruit — retiré le 3 septembre 2026 (demande d'Emilien : « sur mon
      // profil, le message doit être normal, sans aucune distinction »).
      msg.className = 'discussionMsg' + (cfg.multiAuthor && mine ? ' mine' : '');
      msg.dataset.messageId = post.id;

      var when = new Date(post.createdAt);
      var dateLabel = when.toLocaleDateString(dateLocale(), { weekday: 'short', day: '2-digit', month: '2-digit' });
      var timeLabel = pad(when.getHours()) + ':' + pad(when.getMinutes());

      // post.userName/userColor peuvent être absents depuis le 9 septembre
      // 2026 (sur-effacement corrigé, voir server/db.js) : l'auteur d'un
      // message de sous-projet peut avoir supprimé son compte — le message
      // survit (ON DELETE SET NULL), seul son auteur disparaît.
      var authorHtml = cfg.multiAuthor
        ? '<span class="dot" style="background:' + (post.userColor || 'transparent') + '"></span>' +
          escapeHtml(post.userName || t('Compte supprimé')) + (mine ? t(' (vous)') : '')
        : escapeHtml(profile ? profile.name : '') + t(' (vous)');

      var top = document.createElement('div');
      top.className = 'discussionMsgTop';
      top.innerHTML = '<span class="discussionMsgAuthor">' + authorHtml + '</span>' +
        '<span class="meta">' + dateLabel + ' · ' + timeLabel + '</span>';

      if (mine) {
        var del = TMT.ui.removeBtn(null, t('Supprimer ce message'));
        del.addEventListener('click', function () {
          TMT.ui.confirm(t('Supprimer ce message ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
          api('DELETE', cfg.deleteUrl(post))
            .then(refreshRegistry)
            .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
        });
        });
        top.appendChild(del);
      }
      msg.appendChild(top);

      var body = document.createElement('div');
      body.className = 'discussionMsgBody';
      // Liens cliquables depuis le 3 septembre 2026 — voir linkifyText() plus haut.
      body.appendChild(linkifyText(post.body));
      msg.appendChild(body);

      if (!cfg.attachments) return msg;

      var attachBox = document.createElement('div');
      attachBox.className = 'attachmentList';
      renderAttachmentList(attachBox, post.attachments, null, cfg.attachDeletePath);
      var attachMenuWrap = document.createElement('div');
      attachMenuWrap.className = 'attachmentMenuWrap';
      var attachMenuBtn = document.createElement('button');
      attachMenuBtn.type = 'button'; attachMenuBtn.className = 'menuBtn attachMenuIconBtn';
      attachMenuBtn.setAttribute('aria-label', t('Ajouter une pièce jointe'));
      attachMenuBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
      attachMenuBtn.disabled = (post.attachments || []).length >= MAX_NOTE_ATTACHMENTS;
      var attachInput = document.createElement('input');
      attachInput.type = 'file'; attachInput.className = 'hidden';
      attachMenuWrap.appendChild(attachMenuBtn);
      attachMenuWrap.appendChild(attachInput);
      var attachMsg = document.createElement('p');
      attachMsg.className = 'meta attachmentMsg';

      function uploadPostAttachment(fileName, mimeType, dataUrl) {
        attachMsg.textContent = t('Envoi...');
        api('POST', cfg.attachUrl(post), { userId: profile.id, fileName: fileName, mimeType: mimeType, dataUrl: dataUrl })
          .then(function () { refreshRegistry(); })
          .catch(function (err) { attachMsg.textContent = err.message; });
      }

      attachMenuBtn.addEventListener('click', function () { attachInput.click(); });
      attachInput.addEventListener('change', function () {
        var file = this.files[0];
        this.value = '';
        handleAttachmentFilePick(file, attachMsg, uploadPostAttachment);
      });

      msg.appendChild(attachBox);
      msg.appendChild(attachMsg);
      msg.appendChild(attachMenuWrap);

      return msg;
    }

    function renderPosts(posts) {
      // Une instance peut n'avoir AUCUNE liste : depuis le 3 septembre 2026, le
      // composeur de #tab-community publie dans le flux d'actualité plus bas
      // (#followingFeed) au lieu d'avoir sa propre liste. On sort proprement
      // plutôt que de faire dépendre le composeur d'un élément absent.
      var box = cfg.ids.list ? $(cfg.ids.list) : null;
      if (!box) return;
      $(cfg.ids.emptyHint).classList.toggle('hidden', posts.length > 0);

      // Garde anti-redessin, uniquement quand le fil se rafraîchit tout seul
      // (cfg.pollMs) : sans elle, chaque tour reconstruirait le fil à
      // l'identique et ferait sauter le défilement. Les instances sans
      // polling (Profil/Communauté) redessinent comme avant — comportement
      // strictement inchangé pour elles.
      if (cfg.pollMs) {
        var signature = posts.map(function (m) {
          return m.id + ':' + (m.attachments ? m.attachments.length : 0) + ':' + (m.body || '').length;
        }).join(',');
        if (signature === renderedSignature) return;
        renderedSignature = signature;
      }

      box.innerHTML = '';
      // Ordre d'affichage (3 septembre 2026, suite, demande d'Emilien : « je
      // souhaite que tous les nouveaux postes créés par l'utilisateur et qui
      // s'affichent sur son profil, s'affichent les uns par-dessus aux
      // autres, le plus récent tout en haut »). `posts` arrive du serveur
      // trié du plus ancien au plus récent (même convention qu'un fil de
      // discussion classique — voir GET /profile/posts, server/routes/
      // profile.js) : un fil de chat (sous-projet, multi-auteur) veut cet
      // ordre tel quel, avec le plus récent en bas et le défilement calé
      // dessus (comportement par défaut, inchangé). `cfg.newestFirst`
      // inverse les deux à la fois pour un flux personnel façon "mes
      // publications" : le plus récent devient la première carte du DOM
      // (donc tout en haut de la liste) et la liste s'ouvre sur le haut
      // plutôt que défilée vers le bas. N'affecte que les instances qui
      // l'activent explicitement (voir mountProfilePostsComposer plus bas) —
      // le fil d'un sous-projet n'est pas touché.
      var ordered = cfg.newestFirst ? posts.slice().reverse() : posts;
      ordered.forEach(function (post) { box.appendChild(buildPostCard(post)); });
      box.scrollTop = cfg.newestFirst ? 0 : box.scrollHeight;
    }

    function load() {
      if (!profile) return;
      var url = cfg.listUrl();
      if (!url) return;   // pas de contexte (aucun sous-projet ouvert) : rien à charger
      // Recalcule la hauteur à chaque fois que ce fil redevient pertinent
      // (onglet ouvert, sous-projet sélectionné) : le garde-fou de
      // pollAutoGrow (élément masqué → scrollHeight de 0) est sans effet une
      // fois le champ visible, exactement comme pour l'ouverture d'un
      // formulaire de sondage.
      pollAutoGrow($(cfg.ids.input));
      api('GET', url).then(function (data) {
        // Le contexte a pu changer pendant la requête (autre sous-projet
        // ouvert entre-temps) : on ne dessine pas une réponse périmée.
        if (cfg.listUrl() !== url) return;
        renderPosts(cfg.messagesOf(data));
      }).catch(function () { /* contexte disparu : rien à afficher */ });
    }

    function reset() {
      pendingAttachments = [];
      renderPending();
      renderedSignature = '';
      if (cfg.ids.list) $(cfg.ids.list).innerHTML = '';
      $(cfg.ids.input).value = '';
      pollAutoGrow($(cfg.ids.input));
      $(cfg.ids.msg).textContent = '';
      load();
    }

    // Crée le message puis, s'il y avait des pièces jointes en attente, les
    // envoie une par une dans l'ordre choisi — pas de notion serveur de
    // "brouillon", uniquement un état client temporaire.
    function send() {
      if (!profile) return;
      var input = $(cfg.ids.input);
      var body = input.value.trim();
      var msgEl = $(cfg.ids.msg);
      if (!body) { msgEl.textContent = t('Écrivez un message avant d\'envoyer.'); return; }

      msgEl.textContent = '';
      $(cfg.ids.sendBtn).disabled = true;
      var pending = cfg.attachments ? pendingAttachments.slice() : [];
      api('POST', cfg.createUrl(), cfg.createBody(body))
        .then(function (created) {
          if (!pending.length) return;
          var chain = Promise.resolve();
          pending.forEach(function (p) {
            chain = chain.then(function () {
              return api('POST', cfg.attachUrl(created),
                { userId: profile.id, fileName: p.fileName, mimeType: p.mimeType, dataUrl: p.dataUrl });
            });
          });
          return chain;
        })
        .then(function () {
          input.value = '';
          pollAutoGrow(input);
          pendingAttachments = [];
          renderPending();
          renderedSignature = '';
          refreshRegistry();
          if (cfg.onSent) cfg.onSent();
        })
        .catch(function (err) { msgEl.textContent = err.message; })
        .then(function () { $(cfg.ids.sendBtn).disabled = false; });
    }

    function refreshRegistry() {
      if (cfg.registry) cfg.registry.forEach(function (c) { c.load(); });
      else load();
    }

    function startPolling() {
      stopPolling();
      if (!cfg.pollMs) return;
      pollTimer = setInterval(function () {
        // Onglet quitté, contexte perdu, ou app en arrière-plan (téléphone
        // verrouillé) : rien à recharger. Même prudence que le fil d'activité.
        if (!cfg.listUrl()) { stopPolling(); return; }
        if (document.hidden) return;
        load();
      }, cfg.pollMs);
    }

    function stopPolling() {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
    }

    if (cfg.attachments) {
      $(cfg.ids.attachBtn).addEventListener('click', function () {
        // 21 oct. 2026 : la « + » des sondages est retirée du composeur du Profil ; l'option vit dans
        // l'épingle (ce bouton) : menu « Pièce jointe / Sondage » quand l'utilisateur peut créer un sondage.
        var pollBtn = cfg.ids.pollBtn ? $(cfg.ids.pollBtn) : null;
        if (!pollBtn || pollBtn.classList.contains('hidden')) { $(cfg.ids.attachInput).click(); return; }
        var old = document.querySelector('.msgMenuPop');
        if (old) old.remove();
        var pop = document.createElement('div');
        pop.className = 'msgMenuPop';
        [[t('Pièce jointe'), function () { $(cfg.ids.attachInput).click(); }], [t('Sondage'), function () { pollBtn.click(); }]].forEach(function (o) {
          var b = document.createElement('button');
          b.type = 'button'; b.textContent = o[0];
          b.addEventListener('click', function () { pop.remove(); o[1](); });
          pop.appendChild(b);
        });
        var r = this.getBoundingClientRect();
        pop.style.bottom = (window.innerHeight - r.top + 4) + 'px';
        pop.style.left = Math.max(8, r.left) + 'px';
        document.body.appendChild(pop);
        setTimeout(function () {
          document.addEventListener('click', function close() { pop.remove(); document.removeEventListener('click', close); });
        }, 0);
      });
      $(cfg.ids.attachInput).addEventListener('change', function () {
        var file = this.files[0];
        this.value = '';
        handleAttachmentFilePick(file, $(cfg.ids.msg), function (fileName, mimeType, dataUrl) {
          pendingAttachments.push({
            tempId: 'pending-' + Date.now() + '-' + Math.random().toString(36).slice(2),
            fileName: fileName,
            mimeType: mimeType,
            sizeBytes: Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4),
            dataUrl: dataUrl,
          });
          $(cfg.ids.msg).textContent = '';
          renderPending();
        });
      });
    }
    $(cfg.ids.sendBtn).addEventListener('click', send);
    // Entrée = envoyer, Maj+Entrée = retour à la ligne — même convention que
    // le fil de discussion de l'onglet Activité.
    $(cfg.ids.input).addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    // Agrandissement automatique à la frappe (voir la note en tête de
    // mountMessageThread) — se déclenche aussi bien sur un retour à la ligne
    // explicite (Maj+Entrée) que sur un retour automatique en fin de ligne.
    $(cfg.ids.input).addEventListener('input', function () { pollAutoGrow($(cfg.ids.input)); });

    var instance = { load: load, reset: reset, startPolling: startPolling, stopPolling: stopPolling };
    if (cfg.registry) cfg.registry.push(instance);
    return instance;
  }

  // Appel préconfiguré — le fil "Communauté" d'un profil (profile_posts),
  // monté deux fois (zone Discussion du Profil + zone "écrire à sa
  // communauté"). Mono-auteur, pièces jointes, deux instances qui se
  // rafraîchissent mutuellement. ⚠️ 3 septembre 2026, suite (demande
  // d'Emilien : « les nouveaux postes [...] le plus récent tout en haut ») :
  // `newestFirst: true` — voir renderPosts, dans mountMessageThread
  // ci-dessus. Seule l'instance du Profil (`profileDiscussionCommunityList`)
  // a réellement une liste à réordonner ; celle de Communauté n'en a plus
  // depuis le 3 septembre (ses messages publiés apparaissent dans
  // #followingFeed, pas ici) — le drapeau est sans effet visible pour elle,
  // gardé pour cohérence des deux instances de ce même appel.
  function mountProfilePostsComposer(ids, onSent) {
    return mountMessageThread({
      ids: ids,
      onSent: onSent,
      registry: profilePostsComposers,
      attachments: true,
      multiAuthor: false,
      newestFirst: true,
      listUrl: function () { return '/api/profile/posts?userId=' + profile.id; },
      messagesOf: function (data) { return data; },
      createUrl: function () { return '/api/profile/posts'; },
      createBody: function (body) { return { userId: profile.id, body: body }; },
      deleteUrl: function (post) { return '/api/profile/posts/' + post.id + '?userId=' + profile.id; },
      attachUrl: function (post) { return '/api/profile/posts/' + post.id + '/attachments'; },
      attachDeletePath: '/api/profile/post-attachments/',
      // Depuis le 3 septembre 2026, un nouveau message apparaît AUSSI dans mon
      // propre flux d'actualité (voir followingFeedForUser côté serveur) :
      // l'instance de #tab-community passe donc un rappel `onSent` qui recharge
      // #followingFeed. Celle du Profil n'en a pas besoin — sa liste
      // personnelle se rafraîchit déjà toute seule.
    });
  }

  // Conservée après la généralisation du 3 septembre 2026 (le rafraîchissement
  // mutuel des deux instances est désormais fait par mountMessageThread
  // lui-même, via cfg.registry) : plus aucun appelant dans ce fichier, mais
  // gardée comme filet pour une session concurrente qui l'appellerait encore.
  // À retirer par Profil ou Communauté lors d'un prochain audit de code mort.
  function refreshAllProfilePostsComposers() {
    profilePostsComposers.forEach(function (c) { c.load(); });
  }

  // ⚠️ 3 septembre 2026, huitième passage (Profil) : `list`/`emptyHint`
  // retirés — cette instance n'a plus SA PROPRE liste. Les messages envoyés
  // ici apparaissent désormais dans le flux fusionné de la page de profil
  // (#profileDiscussionCommunityList, rendu par renderProfileFeed, plus bas
  // dans ce fichier), mêlés aux sondages, trié une seule fois pour les deux.
  // `onSent: renderProfileFeed` recharge le flux fusionné de la page de
  // profil juste après un envoi.
  var profileDiscussionComposer = mountProfilePostsComposer({
    input: 'profileDiscussionCommunityInput', pendingList: 'profileDiscussionPendingList',
    attachBtn: 'profileDiscussionAttachBtn', attachInput: 'profileDiscussionAttachInput', pollBtn: 'profilePollsAddBtn',
    sendBtn: 'profileDiscussionCommunitySendBtn', msg: 'profileDiscussionCommunityMsg',
  }, function () { renderProfileFeed(); });
  // ⚠️ 29 septembre 2026 (épuration visuelle, demande d'Emilien : « Dans
  // Communauté, je souhaite supprimer l'option Publier ») : la seconde
  // instance qui vivait ici (communityDiscussionComposer, montée sur
  // #communityMyPostsBlock dans #tab-community depuis le 1er septembre 2026)
  // est retirée avec les champs qui la portaient (communityMyPostsInput/
  // AttachBtn/AttachInput/PendingList/SendBtn/Msg, voir index.html) —
  // publier reste possible, mais uniquement depuis Profil (profileDiscussionComposer
  // ci-dessus). Le flux "Suivi" (#followingFeed) continue de montrer ces
  // publications, y compris les miennes, sans changement de son côté.

  // ===================== FLUX DU PROFIL — FUSIONNÉ (3 septembre 2026, huitième passage) =====================
  // Demande d'Emilien, verbatim : « Toutes les postes présents sur le profil
  // doivent être rangées du plus récent au moins récent. [...] Les images de
  // même que les graphiques ou que les documents doivent se comporter comme
  // des posts normaux. Ils doivent respecter la hiérarchie temporelle. »
  // (« le graphique » désigne ici un sondage — ses barres de résultat en ont
  // l'apparence — et « un doc » une pièce jointe non-image sur un message.)
  //
  // État avant ce passage : #profileDiscussionBlock (messages, pièces
  // jointes incluses — images ET documents, déjà traités comme un simple
  // attribut du message) et #profilePollsBlock (sondages) étaient deux blocs
  // DOM empilés l'un sous l'autre, chacun trié en interne (le plus récent en
  // premier) mais JAMAIS entre eux : un sondage plus récent qu'un message
  // s'affichait quand même en dessous, parce que son bloc entier venait
  // après. D'où le symptôme exact observé par Emilien (capture d'écran) :
  // Message(04/09) → Image(03/09, plus ancienne) → Sondage(04/09) au lieu de
  // Message+Sondage(04/09) → Image(03/09).
  //
  // Fusionné ici selon EXACTEMENT le même principe que loadFollowingFeed
  // (Communauté, discussion "Sondages", 3 septembre 2026, un peu plus haut
  // dans ce fichier) : deux réponses serveur indépendantes, fusionnées et
  // triées ensemble côté client par date décroissante, dans une seule liste.
  // AUCUNE route serveur touchée par ce chantier.
  function buildProfileFeedPostCard(post) {
    // Sœur de buildPostCard (mountMessageThread, plus haut) mais autonome :
    // sur SA PROPRE page de profil, on garde le même niveau de contrôle
    // qu'avant ce chantier (pièces jointes modifiables après coup — ajouter,
    // retirer — contrairement à buildFollowingPostCard qui les affiche en
    // lecture seule), seul l'endroit où la carte est rendue a changé.
    var msg = document.createElement('div');
    msg.className = 'discussionMsg';
    msg.dataset.messageId = post.id;

    var when = new Date(post.createdAt);
    var dateLabel = when.toLocaleDateString(dateLocale(), { weekday: 'short', day: '2-digit', month: '2-digit' });
    var timeLabel = pad(when.getHours()) + ':' + pad(when.getMinutes());

    var top = document.createElement('div');
    top.className = 'discussionMsgTop';
    top.innerHTML = '<span class="discussionMsgAuthor">' + escapeHtml(profile ? profile.name : '') + t(' (vous)') + '</span>' +
      '<span class="meta">' + dateLabel + ' · ' + timeLabel + '</span>';

    var del = TMT.ui.removeBtn(null, t('Supprimer ce message'));
    del.addEventListener('click', function () {
      TMT.ui.confirm(t('Supprimer ce message ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
      api('DELETE', '/api/profile/posts/' + post.id + '?userId=' + profile.id)
        .then(renderProfileFeed)
        .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
    });
    });
    top.appendChild(del);
    msg.appendChild(top);

    var body = document.createElement('div');
    body.className = 'discussionMsgBody';
    body.appendChild(linkifyText(post.body));
    msg.appendChild(body);

    var attachBox = document.createElement('div');
    attachBox.className = 'attachmentList';
    renderAttachmentList(attachBox, post.attachments, null, '/api/profile/post-attachments/');
    var attachMenuWrap = document.createElement('div');
    attachMenuWrap.className = 'attachmentMenuWrap';
    var attachMenuBtn = document.createElement('button');
    attachMenuBtn.type = 'button'; attachMenuBtn.className = 'menuBtn attachMenuIconBtn';
    attachMenuBtn.setAttribute('aria-label', t('Ajouter une pièce jointe'));
    attachMenuBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
    attachMenuBtn.disabled = (post.attachments || []).length >= MAX_NOTE_ATTACHMENTS;
    var attachInput = document.createElement('input');
    attachInput.type = 'file'; attachInput.className = 'hidden';
    attachMenuWrap.appendChild(attachMenuBtn);
    attachMenuWrap.appendChild(attachInput);
    var attachMsg = document.createElement('p');
    attachMsg.className = 'meta attachmentMsg';

    attachMenuBtn.addEventListener('click', function () { attachInput.click(); });
    attachInput.addEventListener('change', function () {
      var file = this.files[0];
      this.value = '';
      handleAttachmentFilePick(file, attachMsg, function (fileName, mimeType, dataUrl) {
        attachMsg.textContent = t('Envoi...');
        api('POST', '/api/profile/posts/' + post.id + '/attachments',
          { userId: profile.id, fileName: fileName, mimeType: mimeType, dataUrl: dataUrl })
          .then(renderProfileFeed)
          .catch(function (err) { attachMsg.textContent = err.message; });
      });
    });

    msg.appendChild(attachBox);
    msg.appendChild(attachMsg);
    msg.appendChild(attachMenuWrap);

    return msg;
  }

  // Rend le flux fusionné dans #profileDiscussionCommunityList (conservé tel
  // quel comme conteneur — seul son contenu change de nature). Appelée à
  // l'ouverture du Profil, après l'envoi d'un message, après l'ajout/retrait
  // d'une pièce jointe, après la suppression d'un message, et après la
  // création d'un sondage depuis #profilePollsBlock (voir profilePollsMount,
  // ids.onCreated, plus bas).
  function renderProfileFeed() {
    if (!profile) return;
    Promise.all([
      api('GET', '/api/profile/posts?userId=' + profile.id),
      api('GET', '/api/polls?userId=' + profile.id + '&scope=profile&scopeId=' + profile.id)
        .catch(function () { return { polls: [] }; }),
    ]).then(function (results) {
      var posts = results[0] || [];
      var polls = (results[1] && results[1].polls) || [];
      var merged = posts.map(function (p) { return { at: p.createdAt, kind: 'post', data: p }; })
        .concat(polls.map(function (p) { return { at: p.createdAt, kind: 'poll', data: p }; }));
      // Les deux sources sont déjà triées chacune de son côté ; le tri commun
      // se fait sur la chaîne ISO, comparable telle quelle (même méthode que
      // loadFollowingFeed, plus haut).
      merged.sort(function (a, b) { return a.at < b.at ? 1 : (a.at > b.at ? -1 : 0); });

      var box = $('profileDiscussionCommunityList');
      box.innerHTML = '';
      $('profileDiscussionCommunityEmptyHint').classList.toggle('hidden', merged.length > 0);
      merged.forEach(function (item) {
        box.appendChild(item.kind === 'poll'
          ? buildPollCard(item.data, renderProfileFeed, { mineStyle: 'none' })
          : buildProfileFeedPostCard(item.data));
      });
    });
  }

  // Appelée par openProfile() (Design, plus haut dans ce fichier) à chaque
  // ouverture du Profil — signature inchangée pour ne pas avoir à toucher
  // cet appel, hors périmètre Communauté.
  function loadProfileDiscussion() {
    profileDiscussionComposer.reset();
    // Sondages du Profil (3 septembre 2026, discussion "Sondages") : accroché
    // au même point d'entrée que la zone Discussion, pour ne pas avoir à
    // toucher openProfile() (propriété de Design).
    profilePollsMount.reset();
    // ⚠️ 3 septembre 2026, huitième passage : rend le flux fusionné —
    // profileDiscussionComposer.reset()/profilePollsMount.reset() ci-dessus
    // ne dessinent plus rien eux-mêmes (voir leurs configurations plus bas),
    // c'est renderProfileFeed qui s'en charge désormais, en une seule liste.
    renderProfileFeed();
  }

  // ===================== SONDAGES (socle réutilisable) =====================
  // Discussion "Sondages" (11ᵉ discussion, 3 septembre 2026).
  //
  // Cadrage d'Emilien : « Les sondages n'apparaissent jamais dans les
  // discussions, ils sont toujours des post qui défile sur le volet
  // communauté, sur le profil ou dans un sous projet d'une activité. » D'où
  // deux briques, et pas une de plus :
  //
  //   buildPollCard(poll, onChanged, opts) — UNE carte de sondage, autonome.
  //     Utilisée aussi bien par les listes montées ci-dessous que par le flux
  //     "Suivi" (loadFollowingFeed, plus haut), où les sondages des personnes
  //     suivies défilent mêlés à leurs messages. Tout le comportement de vote
  //     est là : un seul endroit à relire pour comprendre ce qui se passe au
  //     clic.
  //
  //   mountPolls(ids) — une LISTE + (optionnellement) un composeur, montée sur
  //     un jeu d'ids DOM. Même motif que mountProfilePostsComposer(ids) juste
  //     au-dessus : trois instances aujourd'hui (Communauté, Profil, page de
  //     visite d'un profil), zéro duplication.
  //
  // ⚠️ Le serveur ne renvoie AUCUN résultat tant qu'on n'a pas voté (ni
  // compte, ni nom, ni total — voir serializePoll dans server/lib/polls.js) :
  // il n'y a donc rien à masquer ici, et rien à trouver dans l'inspecteur
  // réseau. Ce fichier ne fait qu'afficher ce qu'il a reçu. Ne jamais
  // « optimiser » en demandant tout au serveur pour filtrer côté client.

  var pollsMounts = [];

  function refreshAllPolls() {
    pollsMounts.forEach(function (m) { m.load(); });
    // Le flux Suivi porte désormais les sondages : sans ce rafraîchissement,
    // un sondage créé depuis le composeur de Communauté n'apparaîtrait qu'au
    // prochain passage sur l'onglet. Uniquement si l'onglet est à l'écran,
    // pour ne pas déclencher une requête depuis le Chrono.
    var tab = $('tab-community');
    if (profile && tab && !tab.classList.contains('hidden')) loadFollowingFeed();
  }

  function pollStampLabel(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' }) + ' · ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function pollDayLabel(iso) {
    return new Date(iso).toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  // Champs de saisie du formulaire de sondage : des <textarea> qui reviennent à
  // la ligne et grandissent avec le texte, plutôt que des <input> d'une seule
  // ligne (3 septembre 2026, demande d'Emilien : « les zones d'écriture,
  // questions, réponses [...] doivent s'agrandir automatiquement en revenant à
  // la ligne si le texte est plus long »).
  //
  // ⚠️ Deux pièges, tous les deux vus en bac à sable :
  //   - il FAUT remettre height à 'auto' avant de lire scrollHeight, sinon la
  //     hauteur ne fait que croître et ne redescend jamais quand on efface ;
  //   - un élément masqué (display:none, cas du formulaire replié) a un
  //     scrollHeight de 0 — recalculer une hauteur à ce moment-là écraserait
  //     les champs à 0px. D'où le garde-fou ci-dessous, et le recalcul fait à
  //     l'OUVERTURE du formulaire, jamais avant.
  function pollAutoGrow(el) {
    if (!el || !el.offsetParent) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }

  // Amène le haut du formulaire de sondage juste sous la barre supérieure
  // (3 septembre 2026, demande d'Emilien : « que le nouveau sondage qui est en
  // train d'être créé soit automatiquement tout en haut de l'écran à la limite
  // avec la barre supérieure, car parfois le sondage disparaît sous le
  // clavier »).
  //
  // La hauteur de .topbar est LUE, jamais codée en dur : elle change d'un
  // appareil à l'autre avec l'encoche (safe-area-inset-top). Et le défilement
  // est instantané, pas 'smooth' : une animation se fait interrompre par le
  // repositionnement que le navigateur mobile opère lui-même à l'ouverture du
  // clavier, et le formulaire s'arrête alors n'importe où.
  // Le formulaire ne PEUT remonter en haut que s'il reste de quoi défiler en
  // dessous de lui. Sur une page courte (aucun sondage encore publié), le
  // défilement bute et le formulaire reste au milieu de l'écran — c'est
  // exactement le cas où le clavier le recouvre. On ajoute donc, le temps de
  // la saisie, une réserve de défilement en bas de page ; elle disparaît à la
  // fermeture. En padding sur <body> plutôt qu'en élément inséré : rien à
  // nettoyer dans le DOM d'un autre volet, et strictement réversible.
  function setPollScrollRoom(on) {
    document.body.style.paddingBottom = on ? '70vh' : '';
  }

  // Ce qui masque le haut de l'écran n'est PAS seulement .topbar : dans
  // Communauté, la barre de recherche est collante juste en dessous et
  // recouvrait encore le début du formulaire (constaté sur capture, pas
  // déduit du CSS). On mesure donc tout ce qui est réellement épinglé en
  // haut, sans nommer d'id appartenant à un autre volet : n'importe quel
  // élément fixed/sticky posé près du bord supérieur compte. Les barres du
  // BAS sont écartées par le seuil sur leur position verticale.
  function topObstructionBottom() {
    var bottom = 0;
    var all = document.body.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var pos = getComputedStyle(el).position;
      if (pos !== 'fixed' && pos !== 'sticky') continue;
      var r = el.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) continue;
      if (r.top > 140 || r.height > 320) continue;
      if (r.bottom > bottom) bottom = r.bottom;
    }
    return bottom;
  }

  function bringFormUnderTopbar(form) {
    if (!form || form.classList.contains('hidden')) return;
    var y = window.pageYOffset + form.getBoundingClientRect().top - topObstructionBottom() - 8;
    window.scrollTo(0, Math.max(0, y));
  }

  function bindPollAutoGrow(el) {
    el.addEventListener('input', function () { pollAutoGrow(el); });
  }

  // opts.authorClickable : false sur la page de visite d'un profil, où
  // l'auteur EST le profil déjà ouvert — un clic n'y ferait que réinitialiser
  // la modale sur elle-même.
  function buildPollCard(poll, onChanged, opts) {
    opts = opts || {};
    var card = document.createElement('div');
    // Comment un sondage DONT JE SUIS L'AUTEUR se distingue — décidé par
    // l'emplacement, pas par la carte (3 septembre 2026, demande d'Emilien :
    // « dans le volet communauté [...] affiché en violet [...] dans le profil,
    // le sondage doit être normal comme tous les autres messages sans aucune
    // particularité »). Exactement la règle déjà appliquée aux messages par
    // buildPostCard/buildFollowingPostCard :
    //   'feedMine' → violet plein, comme mes publications du flux Communauté ;
    //   'mine'     → liséré violet à gauche, utile dans un fil MULTI-auteur
    //                (sous-projet) pour repérer les siens parmi ceux des autres ;
    //   'none'     → rien du tout, cas d'un fil mono-auteur (Profil) où tout
    //                est de moi et où marquer chaque carte ne distingue rien.
    var mineStyle = opts.mineStyle || 'mine';
    card.className = 'discussionMsg pollCard' +
      (poll.isMine && mineStyle !== 'none' ? ' ' + mineStyle : '');
    card.dataset.pollId = poll.id;

    var msgEl = document.createElement('p');
    msgEl.className = 'msg';

    // ----- en-tête : auteur, date, actions de l'auteur -----
    var top = document.createElement('div');
    top.className = 'discussionMsgTop';

    // poll.author.id/name/color peuvent être absents depuis le 9 septembre
    // 2026 (sur-effacement corrigé, voir server/db.js) : un sondage 'profile'
    // (page personnelle, sans "membre restant" à qui transférer) perd son
    // auteur si celui-ci supprime son compte — le sondage et les votes des
    // autres survivent. Pas de profil à visiter dans ce cas : pas de clic.
    var author = document.createElement('span');
    author.className = 'discussionMsgAuthor';
    author.innerHTML = '<span class="dot" style="background:' + (poll.author.color || 'transparent') + '"></span> ' +
      escapeHtml(poll.author.name || t('Compte supprimé')) + (poll.isMine ? t(' (vous)') : '');
    if (poll.author.id && !poll.isMine && opts.authorClickable !== false) {
      author.style.cursor = 'pointer';
      author.addEventListener('click', function () {
        openProfileViewModal(poll.author.id, poll.author.name, poll.author.color);
      });
    }
    top.appendChild(author);

    var stamp = document.createElement('span');
    stamp.className = 'meta';
    stamp.textContent = pollStampLabel(poll.createdAt);
    top.appendChild(stamp);

    // Clore et supprimer : l'AUTEUR SEUL (choix d'Emilien du 3 septembre
    // 2026). Le serveur refuse de toute façon quiconque d'autre — ces boutons
    // sont un raccourci, pas le contrôle d'accès.
    if (poll.isMine) {
      if (!poll.isClosed) {
        // Un vrai bouton encadré, pas un pictogramme (3 septembre 2026, demande
        // d'Emilien : « je souhaite modifier l'icône clore ce sondage [...] un
        // bouton finir encadré »). L'ancien "⏹" ne disait pas ce qu'il faisait
        // et se confondait avec la croix de suppression juste à côté.
        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'iconBtn pollCloseBtn';
        closeBtn.textContent = t('Finir');
        closeBtn.title = t('Clore ce sondage');
        closeBtn.addEventListener('click', function () {
          TMT.ui.confirm(t('Clore ce sondage ? Plus personne ne pourra voter.'), { ok: t('Clore') }).then(function (ok) { if (!ok) return;
          api('POST', '/api/polls/' + poll.id + '/close', { userId: profile.id })
            .then(function () { if (onChanged) onChanged(); })
            .catch(function (err) { msgEl.textContent = err.message; });
        });
        });
        top.appendChild(closeBtn);
      }
      var del = TMT.ui.removeBtn(null, t('Supprimer ce sondage'));
      del.addEventListener('click', function () {
        TMT.ui.confirm(t('Supprimer ce sondage et tous ses votes ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
        api('DELETE', '/api/polls/' + poll.id + '?userId=' + profile.id)
          .then(function () { if (onChanged) onChanged(); })
          .catch(function (err) { msgEl.textContent = err.message; });
      });
      });
      top.appendChild(del);
    }
    card.appendChild(top);

    // ----- question et étiquettes -----
    var q = document.createElement('p');
    q.className = 'pollQuestion';
    q.textContent = poll.question;
    card.appendChild(q);

    var flags = [];
    if (poll.multiChoice) flags.push(t('Plusieurs réponses possibles'));
    // Annoncé AVANT le vote, pas après : c'est ce qui décide si on répond
    // franchement. Le serveur ne renvoie de toute façon aucun nom sur un
    // sondage anonyme (serializePoll) — cette étiquette informe, elle ne
    // protège rien à elle seule.
    if (poll.anonymous) flags.push(t('Vote anonyme'));
    if (poll.allowSuggestions) flags.push(t('Réponse libre autorisée'));
    if (poll.isClosed) flags.push(t('Clos'));
    else if (poll.closesAt) flags.push(t('Ouvert jusqu\'au') + ' ' + pollDayLabel(poll.closesAt));
    if (flags.length) {
      var flagEl = document.createElement('p');
      flagEl.className = 'meta pollFlags';
      flagEl.textContent = flags.join(' · ');
      card.appendChild(flagEl);
    }

    // ----- vote (seulement si ouvert et pas encore voté) -----
    if (!poll.isClosed && !poll.hasVoted) {
      var choices = document.createElement('div');
      choices.className = 'pollOptions';
      // Nom de groupe unique : plusieurs sondages cohabitent dans le même
      // flux, et deux groupes de boutons radio homonymes se
      // désélectionneraient mutuellement.
      var groupName = 'poll-' + poll.id + '-' + Math.random().toString(36).slice(2);
      poll.options.forEach(function (o) {
        var lab = document.createElement('label');
        lab.className = 'pollChoice';
        var inp = document.createElement('input');
        inp.type = poll.multiChoice ? 'checkbox' : 'radio';
        inp.name = groupName;
        inp.value = String(o.id);
        var span = document.createElement('span');
        span.textContent = o.label;
        lab.appendChild(inp);
        lab.appendChild(span);
        choices.appendChild(lab);
      });

      // ----- « Autre » : une réponse libre proposée par le votant -----
      // (3 septembre 2026, demande d'Emilien.) Volontairement une option de
      // plus dans la MÊME liste, avec le même bouton radio/case que les
      // autres : elle obéit donc toute seule au choix simple ou multiple, sans
      // règle particulière à écrire. Le champ de saisie n'apparaît qu'une fois
      // « Autre » coché — sinon il invite à écrire alors que rien ne le
      // demande.
      var otherInput = null;
      var otherToggle = null;
      if (poll.allowSuggestions) {
        var otherLab = document.createElement('label');
        otherLab.className = 'pollChoice pollChoiceOther';
        otherToggle = document.createElement('input');
        otherToggle.type = poll.multiChoice ? 'checkbox' : 'radio';
        otherToggle.name = groupName;
        // dataset plutôt qu'une valeur numérique : la collecte des ids plus bas
        // doit pouvoir écarter cette case sans la confondre avec une option.
        otherToggle.dataset.other = '1';

        var otherBody = document.createElement('span');
        otherBody.className = 'pollOtherBody';
        var otherLabel = document.createElement('span');
        otherLabel.textContent = t('Autre');
        otherInput = document.createElement('textarea');
        otherInput.className = 'pollAutoGrow pollOtherInput hidden';
        otherInput.rows = 1;
        otherInput.maxLength = 120;
        otherInput.placeholder = t('Votre réponse...');
        bindPollAutoGrow(otherInput);
        otherBody.appendChild(otherLabel);
        otherBody.appendChild(otherInput);

        otherLab.appendChild(otherToggle);
        otherLab.appendChild(otherBody);
        choices.appendChild(otherLab);

        // Le champ suit l'état de la case — y compris quand c'est le choix
        // d'une AUTRE option qui la décoche (boutons radio).
        var syncOther = function () {
          otherInput.classList.toggle('hidden', !otherToggle.checked);
          if (otherToggle.checked) {
            pollAutoGrow(otherInput);
            otherInput.focus();
          }
        };
        choices.addEventListener('change', syncOther);
        // Cliquer dans le champ ne doit pas décocher la case qui l'a ouvert
        // (il est à l'intérieur du <label>).
        otherInput.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); });
      }

      card.appendChild(choices);

      var actions = document.createElement('div');
      actions.className = 'rowActions';
      var voteBtn = document.createElement('button');
      voteBtn.type = 'button';
      voteBtn.className = 'iconBtn';
      voteBtn.textContent = t('Voter');
      voteBtn.addEventListener('click', function () {
        var chosen = Array.prototype.slice.call(choices.querySelectorAll('input'))
          .filter(function (i) { return i.checked && i.dataset.other !== '1'; })
          .map(function (i) { return Number(i.value); });
        var suggestion = (otherToggle && otherToggle.checked && otherInput)
          ? otherInput.value.trim() : '';
        if (otherToggle && otherToggle.checked && !suggestion) {
          msgEl.textContent = t('Écrivez votre réponse.');
          otherInput.focus();
          return;
        }
        if (!chosen.length && !suggestion) { msgEl.textContent = t('Choisissez une réponse.'); return; }

        // Validation préalable EXIGÉE par Emilien (3 septembre 2026) : « Non
        // [pas modifiable], mais demande de validation préalable avant
        // enregistrement ». Le vote étant définitif côté serveur, c'est la
        // seule chose qui rattrape un clic à côté — d'où le rappel des
        // réponses choisies dans la confirmation, plutôt qu'un « Confirmer ? »
        // sec qui ne laisse rien vérifier.
        var pickedList = poll.options
          .filter(function (o) { return chosen.indexOf(o.id) !== -1; })
          .map(function (o) { return o.label; });
        // La réponse libre est rappelée comme les autres dans la confirmation :
        // c'est celle qu'on vient de taper, donc celle qu'on relit le mieux.
        if (suggestion) pickedList.push(suggestion);
        var picked = pickedList.join(', ');
        TMT.ui.confirm(t('Votre vote est définitif et ne pourra plus être modifié.') + '\n\n' + picked + '\n\n' + t('Confirmer ce vote ?'), { ok: t('Voter') }).then(function (ok) { if (!ok) return;

        voteBtn.disabled = true;
        msgEl.textContent = '';
        api('POST', '/api/polls/' + poll.id + '/vote', { userId: profile.id, optionIds: chosen, suggestion: suggestion })
          .then(function () { if (onChanged) onChanged(); })
          .catch(function (err) { msgEl.textContent = err.message; voteBtn.disabled = false; });
      });
      });
      actions.appendChild(voteBtn);
      card.appendChild(actions);
    }

    // ----- résultats -----
    if (poll.resultsVisible) {
      var total = poll.totalVoters || 0;
      var res = document.createElement('div');
      res.className = 'pollResults';
      poll.options.forEach(function (o) {
        var row = document.createElement('div');
        row.className = 'pollResult' + (poll.myVote.indexOf(o.id) !== -1 ? ' chosen' : '');
        // Pourcentage de VOTANTS, pas de votes : sur un sondage à choix
        // multiple la somme des barres peut donc dépasser 100%, et c'est la
        // lecture juste (« 60% des gens ont coché Lundi »).
        var pct = total ? Math.round((o.count / total) * 100) : 0;

        var head = document.createElement('div');
        head.className = 'pollResultTop';
        var lab = document.createElement('span');
        lab.className = 'pollResultLabel';
        lab.textContent = o.label;
        var num = document.createElement('span');
        num.className = 'meta pollResultCount';
        num.textContent = pct + '% · ' + o.count;
        head.appendChild(lab);
        head.appendChild(num);
        row.appendChild(head);

        var bar = document.createElement('div');
        bar.className = 'pollBar';
        var fill = document.createElement('div');
        fill.className = 'pollBarFill';
        fill.style.width = pct + '%';
        bar.appendChild(fill);
        row.appendChild(bar);

        if (o.voters && o.voters.length) {
          var v = document.createElement('p');
          v.className = 'meta pollVoters';
          v.textContent = o.voters.map(function (x) { return x.name; }).join(', ');
          row.appendChild(v);
        }
        res.appendChild(row);
      });
      card.appendChild(res);

      var tot = document.createElement('p');
      tot.className = 'meta pollTotal';
      tot.textContent = total === 1 ? t('1 personne a voté') : String(total) + ' ' + t('personnes ont voté');
      card.appendChild(tot);
    } else {
      var hidden = document.createElement('p');
      hidden.className = 'hint pollHiddenHint';
      hidden.textContent = t('Vote pour voir les résultats.');
      card.appendChild(hidden);
    }

    card.appendChild(msgEl);
    return card;
  }

  // ids.scopeId accepte une valeur OU une fonction : la page de visite d'un
  // profil change de cible à chaque ouverture, elle passe donc une fonction.
  // Sans ids.form, l'instance est en lecture + vote seulement (aucun
  // composeur) — c'est le cas de la page de visite d'un profil.
  function mountPolls(ids) {
    var MAX_POLL_OPTIONS = 10;

    function scopeIdValue() {
      return typeof ids.scopeId === 'function' ? ids.scopeId() : ids.scopeId;
    }

    function hasComposer() { return !!ids.form; }

    function renumberOptions() {
      var box = $(ids.optionsBox);
      Array.prototype.slice.call(box.children).forEach(function (row, i) {
        var field = row.querySelector('textarea');
        if (field) field.placeholder = t('Réponse') + ' ' + (i + 1);
        var rm = row.querySelector('button');
        if (rm) rm.classList.toggle('hidden', box.children.length <= 2);
      });
    }

    // Recalcule la hauteur de TOUS les champs du formulaire. Appelée à
    // l'ouverture : tant que le formulaire est replié, les champs n'ont aucune
    // hauteur mesurable (voir pollAutoGrow).
    function growAllFields() {
      pollAutoGrow($(ids.question));
      Array.prototype.slice.call($(ids.optionsBox).querySelectorAll('textarea'))
        .forEach(pollAutoGrow);
    }

    function addOptionRow() {
      var box = $(ids.optionsBox);
      if (box.children.length >= MAX_POLL_OPTIONS) return;
      var row = document.createElement('div');
      row.className = 'pollFormOptionRow';
      var input = document.createElement('textarea');
      input.className = 'pollAutoGrow';
      input.rows = 1;
      input.maxLength = 120;
      bindPollAutoGrow(input);
      row.appendChild(input);
      var rm = TMT.ui.removeBtn(null, t('Retirer cette réponse'));
      rm.addEventListener('click', function () {
        if (box.children.length <= 2) return;
        box.removeChild(row);
        renumberOptions();
        $(ids.addOptionBtn).disabled = false;
      });
      row.appendChild(rm);
      box.appendChild(row);
      renumberOptions();
      pollAutoGrow(input);
      $(ids.addOptionBtn).disabled = box.children.length >= MAX_POLL_OPTIONS;
    }

    function resetForm() {
      if (!hasComposer()) return;
      $(ids.form).classList.add('hidden');
      setPollScrollRoom(false);
      $(ids.question).value = '';
      $(ids.question).style.height = 'auto';
      $(ids.multi).checked = false;
      if (anonymousBox()) anonymousBox().checked = false;
      if (ids.allowSuggestions) $(ids.allowSuggestions).checked = false;
      $(ids.closesAt).value = '';
      $(ids.msg).textContent = '';
      $(ids.optionsBox).innerHTML = '';
      addOptionRow();
      addOptionRow();
      $(ids.addOptionBtn).disabled = false;
      // Le panneau "Option" (choix multiple, vote anonyme, date de clôture) se
      // referme avec le formulaire : on ne rouvre jamais sur des réglages
      // hérités du sondage précédent.
      $(ids.advanced).classList.add('hidden');
      syncPrivacyHint();
    }

    // ⚠️ `anonymous` et `privacyHint` sont FACULTATIFS, et doivent le rester.
    // Le vote anonyme est arrivé après que la discussion Sous-projets eut
    // branché son propre bloc sur le contrat de la veille : rendre ces deux ids
    // obligatoires aurait fait lever mountPolls chez elle — c'est-à-dire casser
    // le volet d'une autre discussion, à distance, sans que rien ne le signale.
    // Règle générale du socle, dans le même esprit que le registre de gardes :
    // un hôte qui n'a pas suivi la dernière évolution perd la fonctionnalité
    // nouvelle, jamais celles qu'il avait déjà.
    function anonymousBox() {
      return ids.anonymous ? $(ids.anonymous) : null;
    }

    function isAnonymousChecked() {
      var box = anonymousBox();
      return !!(box && box.checked);
    }

    // L'avertissement sous le formulaire doit dire la vérité : promettre « le
    // nom des votants est visible » au-dessus d'un sondage anonyme serait pire
    // que ne rien écrire. Il suit donc la case "Vote anonyme".
    function syncPrivacyHint() {
      if (!ids.privacyHint) return;
      $(ids.privacyHint).textContent = isAnonymousChecked()
        ? t("Vote anonyme : personne ne voit qui a voté quoi, pas même vous. Personne ne voit les résultats avant d'avoir voté.")
        : t("Le vote n'est pas anonyme : le nom des votants est visible une fois qu'on a voté. Personne ne voit les résultats avant d'avoir voté.");
    }

    function load() {
      if (!profile) return;
      var sid = scopeIdValue();
      if (!sid) return;
      api('GET', '/api/polls?userId=' + encodeURIComponent(profile.id) +
        '&scope=' + encodeURIComponent(ids.scope) + '&scopeId=' + encodeURIComponent(sid))
        .then(function (data) {
          // Garde anti-réponse-en-vol, même principe que viewProfileUserId
          // côté page de visite : la cible a pu changer pendant la requête.
          if (scopeIdValue() !== sid) return;
          if (ids.addBtn) $(ids.addBtn).classList.toggle('hidden', !data.canCreate);
          // Liste FACULTATIVE (4 septembre 2026) : dans Communauté, le bloc
          // n'a plus que le formulaire de création — les sondages y défilent
          // dans #followingFeed, mêlés aux messages, au lieu d'être épinglés
          // au-dessus. On garde quand même cet appel : c'est lui qui dit si
          // le "+" doit apparaître (data.canCreate).
          if (!ids.list) return;
          var box = $(ids.list);
          box.innerHTML = '';
          if (ids.emptyHint) $(ids.emptyHint).classList.toggle('hidden', data.polls.length > 0);
          data.polls.forEach(function (p) {
            box.appendChild(buildPollCard(p, refreshAllPolls, {
              authorClickable: ids.authorClickable !== false,
              mineStyle: ids.mineStyle,
            }));
          });
          // Un bloc en lecture seule sans aucun sondage n'a rien à dire : on
          // l'efface plutôt que d'afficher un titre vide sur la page de
          // quelqu'un d'autre.
          if (ids.root && !hasComposer()) {
            $(ids.root).classList.toggle('hidden', data.polls.length === 0);
          }
        })
        .catch(function () {
          // Les sondages sont un ajout : leur panne ne doit jamais casser
          // l'écran qui les accueille (même esprit que le principe posé pour
          // les notifications dans server/lib/push.js).
          if (ids.root && !hasComposer()) $(ids.root).classList.add('hidden');
        });
    }

    function create() {
      if (!profile) return;
      var question = $(ids.question).value.trim();
      // querySelectorAll('textarea') et non 'input' : les champs de réponse
      // sont des <textarea> depuis le 3 septembre 2026 (voir pollAutoGrow) —
      // et la case "Plusieurs réponses possibles" est justement un <input>
      // qu'il ne faut surtout pas ramasser ici.
      var options = Array.prototype.slice.call($(ids.optionsBox).querySelectorAll('textarea'))
        .map(function (i) { return i.value.trim(); })
        .filter(function (v) { return v.length > 0; });
      var msgEl = $(ids.msg);
      if (!question) { msgEl.textContent = t('Écrivez une question.'); return; }
      if (options.length < 2) { msgEl.textContent = t('Il faut au moins deux réponses possibles.'); return; }

      msgEl.textContent = '';
      $(ids.createBtn).disabled = true;
      api('POST', '/api/polls', {
        userId: profile.id,
        scope: ids.scope,
        scopeId: scopeIdValue(),
        question: question,
        options: options,
        multiChoice: $(ids.multi).checked,
        anonymous: isAnonymousChecked(),
        allowSuggestions: !!(ids.allowSuggestions && $(ids.allowSuggestions).checked),
        closesAt: $(ids.closesAt).value || null,
      })
        .then(function () {
          resetForm();
          // Les deux instances (Communauté et Profil) montrent la même donnée :
          // on les rafraîchit toutes plutôt que la seule qui a servi à créer,
          // sinon l'autre reste périmée — même choix que
          // refreshAllProfilePostsComposers pour les messages.
          refreshAllPolls();
          // ⚠️ Ajouté le 3 septembre 2026, huitième passage (Profil) : hook
          // optionnel, sans effet sur les instances qui ne le fixent pas (voir
          // ids.onChanged plus haut dans ce fichier pour le même principe).
          // profilePollsMount s'en sert pour rafraîchir le flux fusionné de la
          // page de profil (renderProfileFeed) juste après la création d'un
          // sondage depuis SON composeur — refreshAllPolls() seul ne suffit
          // plus, cette instance n'a plus de liste à elle (voir load()).
          if (ids.onCreated) ids.onCreated();
        })
        .catch(function (err) { msgEl.textContent = err.message; })
        .then(function () { $(ids.createBtn).disabled = false; });
    }

    function reset() {
      resetForm();
      load();
    }

    if (hasComposer()) {
      $(ids.addBtn).addEventListener('click', function () {
        var form = $(ids.form);
        form.classList.toggle('hidden');
        setPollScrollRoom(!form.classList.contains('hidden'));
        if (!form.classList.contains('hidden')) {
          // Les champs viennent d'apparaître : c'est le premier moment où leur
          // hauteur est mesurable (voir pollAutoGrow).
          growAllFields();
          bringFormUnderTopbar(form);
          $(ids.question).focus();
          // Second passage après l'ouverture du clavier : sur téléphone,
          // c'est LUI qui fait remonter la page à sa façon juste après le
          // focus, et écrase le premier défilement.
          setTimeout(function () { bringFormUnderTopbar(form); }, 350);
        }
      });
      // Croix d'annulation : referme et remet tout à zéro, sans rien
      // enregistrer (3 septembre 2026). Facultative, comme les autres ids
      // arrivés après coup — un hôte qui ne l'a pas garde son formulaire.
      if (ids.cancelBtn) {
        $(ids.cancelBtn).addEventListener('click', function () { resetForm(); });
      }
      $(ids.addOptionBtn).addEventListener('click', addOptionRow);
      // "Option" : choix multiple et date de clôture, repliés par défaut
      // (3 septembre 2026, demande d'Emilien). Ce sont les deux seuls réglages
      // facultatifs du sondage — la question et les réponses restent, elles,
      // toujours visibles.
      bindPollAutoGrow($(ids.question));
      $(ids.optionsBtn).addEventListener('click', function () {
        $(ids.advanced).classList.toggle('hidden');
      });
      if (anonymousBox()) anonymousBox().addEventListener('change', syncPrivacyHint);
      $(ids.createBtn).addEventListener('click', create);
      resetForm();
    }

    var instance = { load: load, reset: reset };
    pollsMounts.push(instance);
    return instance;
  }

  // ⚠️ 29 septembre 2026 (épuration visuelle) : communityPollsMount, qui
  // montait ici le formulaire de création de sondage de Communauté
  // (#communityPollsBlock/#communityPollsForm), est retiré — son seul
  // déclencheur ("+", communityPollsAddBtn) vivait dans le composeur
  // "Publier" retiré au même chantier (voir la note sur communityDiscussionComposer,
  // plus haut). Créer un sondage reste possible depuis Profil
  // (profilePollsMount, ci-dessous) ; les sondages des personnes suivies
  // (et les miens) continuent de défiler dans #followingFeed sans changement,
  // ce mount n'ayant jamais eu de liste propre (voir son ancienne définition).

  var profilePollsMount = mountPolls({
    scope: 'profile',
    scopeId: function () { return profile && profile.id; },
    // Profil : fil mono-auteur, tout est de moi — aucune distinction, comme
    // pour les messages (voir buildPostCard).
    mineStyle: 'none',
    // ⚠️ 3 septembre 2026, huitième passage (Profil) : `list`/`emptyHint`
    // retirés — mes sondages n'ont plus leur propre liste ici, ils
    // apparaissent mêlés à mes messages dans le flux fusionné de la page de
    // profil (voir renderProfileFeed, un peu plus haut dans ce fichier).
    // `onCreated` le rafraîchit juste après la création d'un sondage depuis
    // ce composeur — refreshAllPolls() seul ne suffit plus (voir load()).
    onCreated: function () { renderProfileFeed(); },
    root: 'profilePollsBlock', addBtn: 'profilePollsAddBtn', form: 'profilePollsForm',
    question: 'profilePollsQuestion', optionsBox: 'profilePollsOptions',
    addOptionBtn: 'profilePollsAddOptionBtn', optionsBtn: 'profilePollsOptionsBtn',
    advanced: 'profilePollsAdvanced', multi: 'profilePollsMulti',
    anonymous: 'profilePollsAnonymous', privacyHint: 'profilePollsPrivacyHint',
    allowSuggestions: 'profilePollsAllowSuggestions', cancelBtn: 'profilePollsCancelBtn',
    closesAt: 'profilePollsClosesAt', createBtn: 'profilePollsCreateBtn',
    msg: 'profilePollsMsg',
  });

  // Page de visite d'un profil : lecture + vote, jamais de création.
  var viewProfilePollsMount = mountPolls({
    scope: 'profile',
    scopeId: function () { return viewProfileUserId; },
    mineStyle: 'none',
    root: 'viewProfilePollsBlock', list: 'viewProfilePollsList',
    emptyHint: 'viewProfilePollsEmptyHint', authorClickable: false,
  });

  // Déplacé en haut à droite de Réglages, au-dessus d'Identité (29 août
  // 2026, demande d'Emilien) — anciennement un lien texte en bas de la
  // section Identité.
  $('logoutBtn').addEventListener('click', function () {
    TMT.ui.confirm(t('Se déconnecter de ce profil sur cet appareil ?'), { ok: t('Se déconnecter') }).then(function (ok) { if (!ok) return;
    // Système de session (chantier 1, 6 septembre 2026) : efface aussi le
    // témoin de session côté serveur, pas seulement le profil mémorisé
    // localement — sinon "se déconnecter" ne déconnectait plus vraiment
    // rien puisque l'appareil resterait authentifié pour ce profil.
    api('POST', '/api/session/logout', {}).catch(function () {}).then(function () {
      clearProfile();
      location.reload();
    });
  });
  });

  // ----- Partage (adresse publique de l'app + invitation par pseudo) -----
  // ⚠️ 11 septembre 2026, demande d'Emilien : « je souhaite que l'utilisateur
  // n'ait pas besoin de rentrer l'URL [...] qu'elle soit automatiquement
  // rentrée [...] supprimer le bouton enregistrer l'adresse [...] ajouter un
  // QR code ». Ancienne justification de la saisie manuelle (commentaire
  // d'origine, 30 août 2026) : « Noèsis n'est pas encore déployée, l'adresse
  // de la page ouverte (localhost) ne servirait à personne d'autre ». Cette
  // condition ne tient plus depuis le déploiement en production le 30 août
  // 2026 (adresse stable, voir noesis-timetracker-deploiement.md) : l'adresse
  // partagée est désormais TOUJOURS celle de la page réellement ouverte
  // (location.origin), plus jamais tapée à la main ni mémorisée. Toujours
  // rien de stocké côté serveur ni entre profils — même principe de
  // confidentialité que l'ancien mécanisme (voir la politique de
  // confidentialité, section 4.4), simplement sans plus rien à retenir : il
  // n'y a plus qu'UNE seule adresse possible, celle sur laquelle on se
  // trouve.
  function currentShareUrl() {
    return (window.TMT_SERVER_ORIGIN || location.origin || '').replace(/\/+$/, '');
  }

  // Une adresse locale (localhost, 127.0.0.1, réseau privé) reste utile entre
  // deux appareils du même wifi, mais pas au-delà : on le signale plutôt que
  // de le cacher, pour ne pas laisser croire qu'un lien partagé depuis chez
  // soi fonctionnera pour tout le monde.
  function isLocalShareUrl(url) {
    try {
      var h = new URL(url).hostname;
      return h === 'localhost' || h === '127.0.0.1' || h === '::1' ||
        /^192\.168\./.test(h) || /^10\./.test(h) || /^172\.(1[6-9]|2[0-9]|3[01])\./.test(h);
    } catch (e) { return false; }
  }

  // QR code (11 septembre 2026, demande d'Emilien) — généré ENTIÈREMENT dans
  // le navigateur via public/qrcode.js (bibliothèque tierce vendue
  // localement, voir l'en-tête de ce fichier) : aucune adresse envoyée à un
  // service tiers, fonctionne hors ligne comme le reste de l'app (voir
  // sw.js, où ce fichier est ajouté à l'enveloppe SHELL). typeNumber à 0
  // laisse la bibliothèque choisir automatiquement la plus petite taille de
  // QR qui contient l'adresse.
  function renderShareQrCode(url) {
    var box = $('shareQrCode');
    if (!box) return;
    box.innerHTML = '';
    if (!url) return;
    if (typeof qrcode !== 'function') {
      // qrcode.js n'est plus chargé au démarrage : on le charge ici, puis on redessine.
      if (window.loadLazyScript) window.loadLazyScript('lazyQrcode', function () { renderShareQrCode(url); });
      return;
    }
    try {
      var qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      box.innerHTML = qr.createSvgTag({ scalable: true });
    } catch (e) { /* dégradation silencieuse : les boutons de partage restent utilisables sans QR code */ }
  }

  function renderShareSettings() {
    var box = $('shareQrCode');
    if (!box) return;
    var url = currentShareUrl();
    renderShareQrCode(url);
    $('shareMsg').textContent = isLocalShareUrl(url)
      ? t('Adresse locale : ce lien et ce QR code ne fonctionneront que depuis votre réseau.')
      : '';
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function copyShareText(text) {
    var done = function () { $('shareMsg').textContent = t('Copié — vous pouvez le coller où vous voulez.'); };
    var failed = function () { $('shareMsg').textContent = t('Impossible de copier automatiquement — sélectionne le texte à la main.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(done)
        .catch(function () { if (legacyCopy(text)) done(); else failed(); });
      return;
    }
    if (legacyCopy(text)) done(); else failed();
  }

  // Menu de partage natif du téléphone quand il existe (WhatsApp, SMS,
  // mail...), sinon copie dans le presse-papiers avec confirmation. Appelé
  // directement depuis le clic, comme l'exige navigator.share.
  function shareOrCopy(text) {
    $('shareMsg').textContent = '';
    if (navigator.share) {
      try {
        navigator.share({ title: 'Noèsis', text: text })
          .then(function () { $('shareMsg').textContent = t('Partagé.'); })
          .catch(function (err) {
            if (err && err.name === 'AbortError') return; // partage annulé par l'utilisateur
            copyShareText(text);
          });
        return;
      } catch (e) { /* navigateur qui expose navigator.share sans le supporter */ }
    }
    copyShareText(text);
  }

  $('shareAppBtn').addEventListener('click', function () {
    shareOrCopy(t('Noèsis, l’application partagée. Rejoignez-nous ici : {url}', { url: currentShareUrl() }));
  });

  $('shareProfileBtn').addEventListener('click', function () {
    shareOrCopy(t("Rejoignez-moi sur Noèsis : {url}\nMon pseudo est « {pseudo} » — retrouvez-moi dans Communauté > Rechercher des membres pour vous abonner.", { url: currentShareUrl(), pseudo: profile.name }));
  });

  // ----- Supprimer mon compte (zone "danger" tout en bas de Réglages) -----
  // Confirmation par le code PIN du profil (champ dédié), plus deux
  // confirmations enchaînées — même style que la suppression définitive
  // d'une activité, mais avec un cran de plus vu que c'est irréversible et
  // que ça emporte tout l'historique.
  function closeDeleteAccountModal() {
    $('deleteAccountModal').classList.add('hidden');
    $('deleteAccountPin').value = '';
    $('deleteAccountMsg').textContent = '';
  }
  var deleteByCode = false;
  $('deleteAccountOpenBtn').addEventListener('click', function () {
    $('deleteAccountModal').classList.remove('hidden');
    api('GET', '/api/profile/' + profile.id).then(function (p) {
      deleteByCode = !p.hasPassword;
      $('deleteAccountPin').type = deleteByCode ? 'text' : 'password';
      $('deleteAccountPin').maxLength = deleteByCode ? 6 : 128;
      $('deleteAccountPin').placeholder = deleteByCode ? t('Code reçu par courriel') : t('Saisissez votre mot de passe pour confirmer');
      if (deleteByCode) api('POST', '/api/email-code', { purpose: 'reauth' }).catch(function () {});
    }).catch(function () {});
  });
  $('deleteAccountClose').addEventListener('click', closeDeleteAccountModal);
  $('deleteAccountCancel').addEventListener('click', closeDeleteAccountModal);
  $('settingsBackBtn').addEventListener('click', closeAllSettingsSections);
  $('deleteAccountBtn').addEventListener('click', function () {
    var pin = $('deleteAccountPin').value.trim();
    $('deleteAccountMsg').textContent = '';
    if (!pin) { $('deleteAccountMsg').textContent = deleteByCode ? t('Saisissez le code reçu par courriel.') : t('Saisissez votre mot de passe pour confirmer la suppression.'); return; }
    TMT.ui.confirm(t('Supprimer définitivement votre compte ? Cette action est irréversible.'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
    TMT.ui.confirm(t('Dernière confirmation : tout votre historique et vos notes seront perdus. Continuer ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
    $('deleteAccountBtn').disabled = true;
    (deleteByCode ? api('POST', '/api/session/reauth', { code: pin }) : Promise.resolve()).then(function () { return api('DELETE', '/api/profile/' + profile.id, { pin: pin }); })
      .then(function () {
        clearProfile();
        location.reload();
      })
      .catch(function (err) {
        $('deleteAccountMsg').textContent = err.message;
        $('deleteAccountBtn').disabled = false;
      });
  });
  });
  });

  // Mode édition par appui long (5 septembre 2026, demande d'Emilien :
  // « exactement comme cela fonctionne pour les sous-projets »). Mêmes
  // principes que subProjectsEditMode/lastSubProjectsData (voir plus haut) :
  // lastActivitiesData permet de rebasculer entre les deux rendus SANS
  // aller-retour réseau, ce sont les mêmes données affichées autrement.
  var activitiesEditMode = false;
  // 6 oct. 2026 (Emilien) : id de l'activité dont on ouvre la bulle « modifier » (crayon) ; null = aucune.
  var activityEditId = null;
  var lastActivitiesData = null;

  // Les deux appels de l'onglet Activité, faits ensemble puis fusionnés dans
  // un seul rendu : la liste de TOUTES mes activités (/api/activities, qui
  // donne nom/couleur/propriétaire/nombre de membres) et celles qui sont
  // effectivement PARTAGÉES (/api/community, qui donne en plus les membres et
  // les messages non lus). Si le second échoue, la liste s'affiche quand
  // même : on perd le détail des membres, pas la gestion des activités.
  function loadSettingsActivities() {
    if (!profile) return;
    // Affichage immédiat : dernière liste connue (puis rafraîchie).
    var listBox = $('activitiesList');
    if (listBox && !listBox.children.length) {
      if (activitiesCache && activitiesCache.length) {
        renderActivitiesSettings(activitiesCache, (lastActivitiesData && lastActivitiesData.sharedList) || []);
      } else {
      }
    }
    Promise.all([
      api('GET', '/api/activities?all=1&userId=' + profile.id),
      // Communauté désactivée : /api/community répond 403 ; les activités partagées se déduisent alors de membersCount (noyau).
      modOn('community') ? api('GET', '/api/community?userId=' + profile.id).catch(function () { return { activities: [] }; }) : Promise.resolve({ activities: [] })
    ]).then(function (res) {
      var sharedFromCore = modOn('community') ? null : (res[0] || []).filter(function (a) { return a.membersCount > 1; }).map(function (a) { return { activityId: a.id }; });
      renderActivitiesSettings(res[0], sharedFromCore || (res[1] && res[1].activities) || []);
    });
  }

  // Rendu unique de la liste d'activités. Deux gestes par ligne, distincts :
  //  - un appui long ouvre le mode ÉDITION (réordonner par glisser, modifier
  //    le nom, la couleur, supprimer avec la croix) — voir bindActivityLongPress/
  //    enterActivitiesEditMode plus bas, exactement le mécanisme des
  //    sous-projets (bindSubProjectLongPress/enterSubProjectsEditMode) ;
  //  - un clic sur la ligne elle-même ouvre, juste en dessous, le suivi de
  //    ses AUTRES MEMBRES (discussion, statistiques, enregistrements, notes).
  //    Une activité solo n'a rien à montrer là : le clic y ouvre sa page
  //    quand même, pour qu'un clic ne reste jamais sans effet.
  // Tant qu'aucune activité n'est sélectionnée, l'onglet ne montre que cette
  // liste — pas de texte d'aide, pas de section en attente (demande
  // d'Emilien, 30 août 2026).
  // ⚠️ 5 septembre 2026 (demande d'Emilien) : le "⋮" et son panneau complet
  // (nom, couleur, Enregistrer, Partager, Séparer, Supprimer, Voir les
  // membres) sont RETIRÉS, remplacés par le mode édition ci-dessus. Nom et
  // couleur se modifient désormais directement dans la ligne (comme le nom
  // d'un sous-projet), la suppression a sa propre croix « ✕ » (qui rouvre la
  // même modale garder/purger l'historique qu'avant, inchangée).
  //
  // 6 septembre 2026 (Emilien), suite : Partager/Séparer/Voir les membres —
  // un temps regroupés derrière un « 👤+ » à la place du "⋮" — sont
  // finalement retirés PLUTÔT QUE déplacés. En construisant leur nouvel
  // emplacement (l'en-tête de la page d'activité), j'y ai trouvé un bouton
  // « Membres » tout neuf, posé entre-temps par « Activité solo » (icône
  // personne+ en SVG, #activityPageMembersBtn dans index.html) : voir la
  // liste des membres, en ajouter un, quitter la communauté. Emilien,
  // consulté : « partager = ajouter membre et séparer = quitter la
  // communauté » — la fonction que je m'apprêtais à dupliquer existe déjà
  // là-bas. D'où la disparition pure et simple du « 👤+ » du volet, sans
  // remplaçant ; buildActivityCommunityActions() et le panneau qui allait
  // avec ont été retirés avec lui. Fusionner, qui n'a pas d'équivalent
  // ailleurs, garde sa propre icône dans la ligne (mode édition) et ouvre le
  // choix de fusion directement.
  function renderActivitiesSettings(acts, sharedList) {
    var box = $('activitiesList');
    lastActivitiesData = { acts: acts, sharedList: sharedList };
    if (activityEditId != null && !(acts || []).some(function (x) { return String(x.id) === String(activityEditId); })) activityEditId = null;
    var shared = {};
    (sharedList || []).forEach(function (x) { shared[String(x.activityId)] = x; });

    // L'activité sélectionnée a pu être quittée/supprimée entre-temps (par
    // soi-même ou par le dernier autre membre) : on referme alors le détail
    // plutôt que de garder une sélection qui ne correspond plus à rien.
    //
    // ⚠️ 3 septembre 2026 (discussion "Sous-projets", débordement signalé) :
    // cette garde testait la présence de l'activité dans la liste des
    // activités PARTAGÉES — ce qui refermait aussitôt le détail de toute
    // activité solo, puisqu'elle n'y figure jamais. C'était sans conséquence
    // tant que le détail ne s'ouvrait que sur une activité partagée ; ça ne
    // l'est plus depuis que les sous-projets s'y affichent, y compris en solo.
    // Le test porte donc désormais sur l'EXISTENCE de l'activité (acts), et
    // non sur son partage. Le partage est mémorisé à part, pour que
    // loadActivityDetail sache s'il doit afficher la partie "membres".
    var stillExists = (acts || []).some(function (x) { return String(x.id) === String(currentCommunityActivityId); });
    if (currentCommunityActivityId && !stillExists) {
      currentCommunityActivityId = '';
      activityDetailEl().classList.add('hidden');
      // L'activité affichée n'existe plus : sa page n'a plus rien à montrer.
      $('activityPage').classList.add('hidden');
    } else if (currentCommunityActivityId) {
      // 22 septembre 2026 (Objectifs — Tâches, signalement direct d'Emilien :
      // « les sections discussion et statistiques qui disparaissent [...]
      // parce que l'activité est partagée ») — bug réel trouvé : `shared`
      // vient de GET /api/community, dont l'échec retombe sur une liste VIDE
      // dans loadSettingsActivities (`.catch(() => ({ activities: [] })`) —
      // un simple aléa réseau/serveur suffisait donc à effacer À TORT le
      // partage d'une activité pourtant bien partagée, et avec lui ses
      // sections Discussion/Statistiques (setActivityPageSection : « le
      // partage a toujours le dernier mot »). `acts` (GET /api/activities)
      // n'est lui jamais réduit à une liste vide de cette façon (si cet appel
      // échoue, Promise.all rejette et renderActivitiesSettings n'est même
      // pas appelée) et porte déjà `membersCount` par activité — déjà la
      // source de vérité utilisée par openActivityPage. On l'utilise ici en
      // repli, en OU logique : ne sert jamais à DÉGRADER un partage confirmé
      // par `shared`, seulement à ne pas perdre un partage réel que `shared`
      // aurait manqué au prochain rafraîchissement.
      var actForCurrent = (acts || []).filter(function (x) { return String(x.id) === String(currentCommunityActivityId); })[0];
      currentActivityIsShared = !!shared[String(currentCommunityActivityId)]
        || !!(actForCurrent && actForCurrent.membersCount > 1);
      syncActivityTabs();
    }

    // Mémorisé pour la boîte de fusion (qui doit proposer les AUTRES activités
    // et savoir lesquelles sont partagées) et pour le menu "☰" de la page
    // d'activité, qui construit ses réglages à partir de ces deux valeurs.
    lastRenderedActivities = acts;
    lastRenderedShared = shared;

    // ⚠️ 3 septembre 2026 (Activité — général) : le détail ne vit plus dans
    // la liste, il vit dans la page — vider celle-ci ne peut donc plus
    // l'emporter avec elle. ⚠️ 5 septembre 2026 : c'est de nouveau vrai
    // SANS exception, le mode « déplié dans la ligne » du 4 septembre ayant
    // été retiré. Si un jour un bloc redescend dans la liste, il faudra
    // remettre le detachActivityDetail() ici : sans lui, box.innerHTML = ''
    // emporte le nœud, son fil monté sur des ids fixes et tous ses écouteurs.
    box.innerHTML = '';
    box.classList.toggle('isEditing', !!(activitiesEditMode && acts.length)); // style du mode édition (reglages.css)
    // Barre du mode édition : elle dit ce qu'on peut y faire et comment en
    // sortir. Sans elle, un appui long accidentel laisserait la liste dans un
    // état qu'on ne sait pas quitter. Même rôle que .subProjectEditBar.
    if (activitiesEditMode && acts.length) {
      var editBar = document.createElement('div');
      editBar.className = 'activityEditBar';
      var editHint = document.createElement('span');
      editHint.className = 'meta';
      editHint.textContent = t('Glissez pour réordonner, touchez le nom ou la couleur pour les modifier.');
      var editDone = document.createElement('button');
      editDone.type = 'button';
      editDone.className = 'iconBtn';
      editDone.textContent = t('Terminer');
      editDone.addEventListener('click', exitActivitiesEditMode);
      editBar.appendChild(editHint);
      editBar.appendChild(editDone);
      box.appendChild(editBar);
    }
    // AC·N2 : état vide — invite à ajouter une première activité.
    if (!acts.length) {
      var emptyMsg = document.createElement('p');
      emptyMsg.className = 'hint';
      emptyMsg.id = 'activitiesEmptyState';
      emptyMsg.textContent = t("Aucune activité pour l'instant. Touchez « + » pour ajouter votre première activité.");
      box.appendChild(emptyMsg);
    }
    acts.forEach(function (a) {
      var sharedInfo = shared[String(a.id)];
      var isSelected = String(a.id) === String(currentCommunityActivityId);
      var row = document.createElement('div');
      row.className = 'activityRow' + (a.active ? '' : ' inactive') + (isSelected ? ' selected' : '');
      // Repère stable pour retrouver CETTE ligne depuis l'extérieur — utilisé
      // par le renvoi depuis une notification, qui doit ouvrir la page d'une
      // activité précise (voir openTabFromNotification). Ajouté par Communauté
      // le 3 septembre 2026, une ligne, sans effet sur le rendu.
      row.dataset.activityId = a.id;

      var header = document.createElement('div');
      header.className = 'activityRowHeader';

      // ⚠️ 5 septembre 2026 (demande d'Emilien, « exactement comme cela
      // fonctionne pour les sous-projets ») : le mode édition par appui long
      // REMPLACE le "⋮" et son panneau de réglages complet (menuBtn,
      // retiré). En édition : poignée de glissement, nom éditable, pastille
      // de couleur cliquable, icône de fusion (voir commentaire du
      // 6 septembre au-dessus de renderActivitiesSettings — Partager/Séparer/
      // Voir les membres n'ont finalement pas leur place ici, déjà couverts
      // par le bouton « Membres » d'Activité solo), et une croix « ✕ » qui
      // ouvre la même modale de suppression qu'avant (#deleteActivityModal,
      // garder/purger l'historique — inchangée). Glisser-déposer : voir
      // bindActivityDrag.
      if (!activitiesEditMode && activityEditId != null) {
        if (String(a.id) === String(activityEditId)) {
          buildActivityEditBubble(row, a, acts);
          box.appendChild(row);
          return;
        }
        row.classList.add('activityRowDim');
      }

      if (activitiesEditMode) {
        var handle = document.createElement('span');
        handle.className = 'activityDragHandle';
        handle.setAttribute('aria-label', t('Déplacer cette activité'));
        handle.textContent = '≡';
        bindActivityDrag(handle, row);
        header.appendChild(handle);

        var colorBtn = document.createElement('button');
        colorBtn.type = 'button';
        colorBtn.className = 'activityColorDot';
        colorBtn.style.background = a.color;
        colorBtn.setAttribute('aria-label', t('Changer la couleur'));
        colorBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          // Plus de panneau d'actions par ligne depuis le 6 septembre 2026
          // (voir le commentaire au-dessus de renderActivitiesSettings) : il
          // ne reste que les autres pastilles de couleur à refermer.
          box.querySelectorAll('.colorSwatches').forEach(function (el) { if (el !== swatches) el.classList.add('hidden'); });
          swatches.classList.toggle('hidden');
        });
        header.appendChild(colorBtn);

        var nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'activityNameInput';
        nameInput.maxLength = 120;
        nameInput.value = a.name;
        // Réservé au créateur, même règle que PUT /api/activities/:id : les
        // autres membres suivent l'activité telle quelle, seule leur couleur
        // leur appartient.
        nameInput.disabled = !a.isOwner;
        nameInput.addEventListener('click', function (e) { e.stopPropagation(); });
        function commitActivityName() {
          var value = nameInput.value.trim();
          if (!value || value === a.name) { nameInput.value = a.name; return; }
          api('PUT', '/api/activities/' + a.id, { userId: profile.id, name: value })
            .then(function () { a.name = value; refreshActivities().then(renderActivityGrid); })
            .catch(function (err) { nameInput.value = a.name; TMT.ui.confirm(err.message, { ok: "OK" }); });
        }
        nameInput.addEventListener('blur', commitActivityName);
        nameInput.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); nameInput.blur(); }
        });
        header.appendChild(nameInput);

        // 6 oct. 2026 (Emilien) : Fusionner / Supprimer / Visibilité ne sont plus ici : ils s'ouvrent
        // uniquement avec le crayon « modifier » de la ligne (bulle d'édition).
        row.appendChild(header);

        var swatches = document.createElement('div');
        // ⚠️ renderColorSwatches() ÉCRASE containerEl.className (voir sa
        // définition : `containerEl.className = 'colorSwatches' + ...`) — la
        // classe "hidden" doit donc être ajoutée APRÈS l'appel, jamais avant,
        // sous peine d'être aussitôt effacée (le panneau resterait visible
        // dès le rendu, et le premier appui sur la pastille l'aurait alors
        // masqué au lieu de l'ouvrir).
        renderColorSwatches(swatches, a.color, function (c) {
          api('PUT', '/api/activities/' + a.id, { userId: profile.id, color: c })
            .then(function () {
              a.color = c;
              colorBtn.style.background = c;
              refreshActivities().then(renderActivityGrid);
            })
            .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
        }, true);
        swatches.classList.add('hidden');
        row.appendChild(swatches);

        box.appendChild(row);
        return;   // en édition : ni badge de membres, ni clic pour ouvrir la page
      }

      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = a.color;
      header.appendChild(dot);

      var nameSpan = document.createElement('span');
      nameSpan.className = 'activityRowName';
      nameSpan.textContent = a.name;
      header.appendChild(nameSpan);

      // Pastille de messages non lus du fil de discussion de cette activité
      // (voir unreadMessages dans GET /api/community). L'attribut
      // data-activity-id permet à refreshUnreadBadges() de la remettre à jour
      // sans reconstruire la liste (ce qui refermerait un panneau ouvert).
      if (sharedInfo) {
        var unread = sharedInfo.unreadMessages || 0;
        var unreadBadge = document.createElement('span');
        unreadBadge.className = 'unreadBadge' + (unread > 0 ? '' : ' hidden');
        unreadBadge.dataset.activityId = a.id;
        unreadBadge.title = t('Messages non lus');
        unreadBadge.textContent = unread;
        header.appendChild(unreadBadge);
      }

      // 6 oct. 2026 (Emilien) : crayon « modifier » visible directement sur la ligne.
      var penBtn = document.createElement('button');
      penBtn.type = 'button';
      penBtn.className = 'historyRowIconBtn activityEditPen';
      penBtn.innerHTML = TMT.ui.editIcon();
      penBtn.setAttribute('aria-label', t('Modifier cette activité'));
      function openEdit() {
        activityEditId = a.id;
        renderActivitiesSettings(acts, sharedList);
        // La bulle doit apparaître en entier au-dessus de la barre des volets : l'écran remonte au besoin.
        window.requestAnimationFrame(function () {
          var bubble = document.querySelector('#activitiesList .activityEditBubble');
          if (bubble && bubble.scrollIntoView) bubble.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      penBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        openEdit();
      });
      header.appendChild(penBtn);

      row.appendChild(header);

      // 6 septembre 2026 (Emilien) : « supprime les textes en dessous des
      // activités, garde uniquement la première partie » — les deux phrases
      // explicatives qui suivaient (« tu peux choisir ta couleur... »,
      // « clique sur la ligne pour les voir ») sont retirées ; ne reste que
      // l'essentiel (qui la partage / combien de membres).
      // 14 déc. 2026 (Émilien) : une activité repliée n'affiche que sa couleur et son nom (ni public, ni membres).

      // Clic sur la ligne : ouvre la PAGE de l'activité — voir le commentaire
      // au long de openActivityPage() pour l'historique de ce geste et les
      // règles d'ouverture. Le "⋮" qui ouvrait les réglages sur place a été
      // retiré le 5 septembre 2026 : c'est désormais l'appui long
      // (bindActivityLongPress) qui ouvre le mode édition, exactement comme
      // pour les sous-projets.
      // 25 oct. 2026 (demande d'Émilien) : la page des activités n'est plus une destination ; un clic sur l'activité ouvre ses réglages de modification.
      header.addEventListener('click', openEdit);
      header.classList.add('clickable');
      bindActivityLongPress(row);

      box.appendChild(row);
    });

    // ⚠️ 3 septembre 2026 (Activité — général) : le détail ne vient plus se
    // placer DANS la ligne sélectionnée — il vit dans #activityPageBody, la
    // page d'activité. Vider #activitiesList ne peut donc plus le détruire, et
    // il n'y a plus rien à détacher puis rattacher à chaque rendu de liste (ce
    // qui, au passage, ne casse plus le défilement de la page quand la liste
    // se rafraîchit derrière elle). Filet conservé : si le nœud s'est retrouvé
    // ailleurs, on le remet dans la page.
    var detail = activityDetailEl();
    if (detail && detail.parentNode !== $('activityPageBody')) attachActivityDetail(null);

    // La page ouverte suit le rafraîchissement : si l'activité affichée vient
    // d'être renommée ou recolorée depuis un autre appareil, son en-tête doit
    // le refléter sans qu'on ait à la refermer.
    if (currentCommunityActivityId && !$('activityPage').classList.contains('hidden')) {
      (acts || []).forEach(function (x) {
        if (String(x.id) !== String(currentCommunityActivityId)) return;
        $('activityPageName').textContent = x.name;
        $('activityPageDot').style.background = x.color;
        // Une activité recolorée depuis un autre appareil recolore aussi les
        // nuances de ses membres au prochain rendu des statistiques.
        currentActivityColor = x.color || '';
      });
    }
  }



  // Pop-up de modification ouvert depuis la modification d'une activité (Stratégie, Catégories) : demande d'Émilien, 25 oct. 2026.
  var SHOW_TRADE_CONNECT = false; // Trade Tracker mis de côté (25 oct. 2026) : le bouton de connexion n'apparaît pas dans la modification d'une activité
  function openEditPopup(title, buildBody, onClose) {
    var pop = document.createElement('div');
    pop.className = 'editPop';
    var card = document.createElement('div');
    card.className = 'editPopCard cmpGlass';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', title);
    var head = document.createElement('div');
    head.className = 'editPopHead';
    var ttl = document.createElement('span');
    ttl.className = 'sectionTitle';
    ttl.textContent = title;
    var body = document.createElement('div');
    body.className = 'editPopBody';
    function close() { if (onClose) onClose(); pop.remove(); }
    head.appendChild(ttl);
    head.appendChild(TMT.ui.closeBtn(close, t('Fermer')));
    card.appendChild(head);
    card.appendChild(body);
    pop.appendChild(card);
    pop.addEventListener('click', function (e) { if (e.target === pop) close(); });
    document.body.appendChild(pop);
    buildBody(body);
    return { body: body, close: close };
  }

  // Catégories : la même liste de pôles et de secteurs que dans la fenêtre des activités (modifier, ajouter, retirer), déplacée le temps du pop-up.
  function openCategoriesPopup(a) {
    var block = $('activityGoalsCategoriesBlock');
    var composer = $('catComposer');
    if (!block || !composer) return;
    var saved = {
      block: block, blockParent: block.parentNode, blockNext: block.nextSibling, blockHidden: block.classList.contains('hidden'),
      composer: composer, composerParent: composer.parentNode, composerNext: composer.nextSibling,
      activityId: currentCommunityActivityId, section: activityPageSection
    };
    openEditPopup(t('Catégories'), function (body) {
      body.appendChild(block);
      body.appendChild(composer);
      block.classList.remove('hidden');
      currentCommunityActivityId = a.id;
      catPopupShared = a.membersCount > 1;
      activityPageSection = 'sub';
      loadActivityGoalsCategories(a.id);
    }, function () {
      saved.blockParent.insertBefore(saved.block, saved.blockNext);
      saved.composerParent.insertBefore(saved.composer, saved.composerNext);
      saved.block.classList.toggle('hidden', saved.blockHidden);
      saved.composer.classList.add('hidden');
      currentCommunityActivityId = saved.activityId;
      activityPageSection = saved.section;
    });
  }

  // 6 oct. 2026 (Emilien, variante 1 « édition en place ») : bulle d'édition d'une activité — nom,
  // visibilité (Publique/Confidentielle, propre à chaque membre), Fusionner avec… (ouvre la feuille du
  // bas existante), corbeille à gauche, Annuler / Enregistrer.
  function buildActivityEditBubble(row, a, acts, opts) {
    opts = opts || {}; // opts.onDone : à l'arrivée (14 déc. 2026), même fiche qu'en Réglages ; opts.onSaved(act) après Enregistrer, opts.onCancel() pour replier
    var profile = TMT.getProfile();
    // Mêmes classes que le formulaire de modification des pôles/secteurs (catBuildEditForm).
    row.classList.add('catEditForm', 'catNewPole', 'activityEditBubble');
    var conf = !!a.confidential;
    var fields = document.createElement('div');
    fields.className = 'catNewPoleFields';

    var nameIn = document.createElement('input');
    nameIn.type = 'text';
    nameIn.maxLength = 120;
    nameIn.autocomplete = 'off';
    nameIn.value = a.name;
    nameIn.disabled = !a.isOwner;
    // Pastille de couleur + pastilles de choix : même fonctionnement et même format qu'à l'appui long.
    var nameLine = document.createElement('div');
    nameLine.className = 'activityRowHeader activityEditNameLine';
    var colorBtn = document.createElement('button');
    colorBtn.type = 'button';
    colorBtn.className = 'activityColorDot';
    colorBtn.style.background = a.color;
    colorBtn.setAttribute('aria-label', t('Changer la couleur'));
    var swatches = document.createElement('div');
    var pendingColor = null; // 16 déc. 2026 (Émilien) : le choix d'une couleur n'enregistre plus tout seul, il allume « Enregistrer »
    renderColorSwatches(swatches, a.color, function (c) {
      pendingColor = c === a.color ? null : c;
      colorBtn.style.background = c;
      swatches.classList.add('hidden');
      nameIn.classList.remove('hidden');
      nameLine.classList.remove('colorOpen');
      markDirty();
    }, true);
    swatches.classList.add('hidden');
    colorBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = swatches.classList.toggle('hidden') === false;
      nameIn.classList.toggle('hidden', open);
      nameLine.classList.toggle('colorOpen', open);
    });
    nameLine.appendChild(colorBtn);
    nameLine.appendChild(nameIn);
    nameLine.appendChild(swatches);
    if (!opts.noName) fields.appendChild(nameLine);

    // Maquette d'Émilien (25 oct. 2026) : lignes sans cadre séparées par des traits (Stratégie, Catégories), puis « Avancé » replié.
    function plainRow(label, onClick, mod) {
      var r = document.createElement('button');
      r.type = 'button';
      r.className = 'activityEditRow';
      if (mod) r.setAttribute('data-module', mod);
      var l = document.createElement('span');
      l.textContent = label;
      var c = document.createElement('span');
      c.className = 'cmpChev';
      c.setAttribute('aria-hidden', 'true');
      r.appendChild(l);
      r.appendChild(c);
      r.addEventListener('click', onClick);
      return r;
    }
    var rows = document.createElement('div');
    rows.className = 'activityEditRows';
    // 8 nov. 2026 (demande d'Émilien) : « Membres » prend la place de « Stratégie » (retirée de l'interface ; les données de stratégie restent, jamais supprimées) et n'est plus sous « Avancé ».
    // 14 déc. 2026 (Émilien) : Catégories puis Membres en haut ; tout le reste sous « Avancé » (replié) ; Fusionner seulement en Réglages.
    rows.appendChild(plainRow(t('Catégories'), function () { openCategoriesPopup(a); }));
    rows.appendChild(plainRow(t('Membres'), function () { openCommunityMembersModal(a.id, a.name, { activity: a, solo: !(a.membersCount > 1) }); }));
    var advRow = document.createElement('button'); advRow.type = 'button'; advRow.className = 'activityEditAdvToggle cmpToggle'; // même composant qu'avant (violet, à droite)
    var advTxt = document.createElement('span'); advTxt.textContent = t('Avancé'); var advChev = document.createElement('span'); advChev.className = 'cmpChev'; advChev.setAttribute('aria-hidden', 'true'); advRow.appendChild(advTxt); advRow.appendChild(advChev);
    advRow.addEventListener('click', function () { var o = adv.classList.toggle('hidden'); advChev.classList.toggle('open', !o); });
    rows.appendChild(advRow);
    // 14 déc. 2026 (Émilien) : tout à plat, sans « Avancé » ; le tri final viendra plus tard (même fiche à l'arrivée et en Réglages).
    var adv = document.createElement('div');
    adv.className = 'activityEditAdv hidden';
    var visRow = document.createElement('label');
    visRow.className = 'activityEditRow activityEditVis';
    var visWord = document.createElement('span');
    visWord.textContent = conf ? t('Confidentiel') : t('Public'); // même mots que le Chrono
    var sw = document.createElement('span');
    sw.className = 'toggleSwitch';
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !conf; // interrupteur allumé = visible ; éteint = confidentielle
    cb.setAttribute('role', 'switch');
    var track = document.createElement('span');
    track.className = 'toggleSwitchTrack';
    sw.appendChild(cb);
    sw.appendChild(track);
    visRow.appendChild(visWord);
    visRow.appendChild(sw);
    adv.appendChild(visRow);
    // Réglages personnels de l'activité, enregistrés avec le bouton Enregistrer.
    var cmpPending = {};
    // « Arbre des objectifs » : allumé = l'activité est dans l'arbre de Feuille de route (défaut) ; éteint = masquée (objectifs gardés, rétablissable). Enregistré avec le bouton Enregistrer.
    (function () {
      var tRow = document.createElement('label'); tRow.className = 'activityEditRow activityEditVis';
      var tWord = document.createElement('span'); tWord.textContent = t('Arbre des objectifs');
      var tSw = document.createElement('span'); tSw.className = 'toggleSwitch';
      var tIn = document.createElement('input'); tIn.type = 'checkbox'; tIn.checked = !a.treeHidden; tIn.setAttribute('role', 'switch');
      var tTrack = document.createElement('span'); tTrack.className = 'toggleSwitchTrack';
      tSw.appendChild(tIn); tSw.appendChild(tTrack); tRow.appendChild(tWord); tRow.appendChild(tSw); adv.appendChild(tRow);
      tIn.addEventListener('change', function () { if (!tIn.checked !== !!a.treeHidden) cmpPending.treeHidden = !tIn.checked; else delete cmpPending.treeHidden; markDirty(); });
    })();
    // « Comptabilité » (15 déc. 2026, Gaspard) : même composant et même chemin que « Arbre des objectifs » ; éteint par défaut, une comptabilité PAR activité (js/compta.js) ; éteindre la masque sans effacer d'écriture.
    (function () {
      var cRow = document.createElement('label'); cRow.className = 'activityEditRow activityEditVis';
      var cWord = document.createElement('span'); cWord.textContent = t('Comptabilité');
      var cSw = document.createElement('span'); cSw.className = 'toggleSwitch';
      var cIn = document.createElement('input'); cIn.type = 'checkbox'; cIn.checked = !!a.comptaOn; cIn.setAttribute('role', 'switch');
      var cTrack = document.createElement('span'); cTrack.className = 'toggleSwitchTrack';
      cSw.appendChild(cIn); cSw.appendChild(cTrack); cRow.appendChild(cWord); cRow.appendChild(cSw); adv.appendChild(cRow);
      cIn.addEventListener('change', function () { if (cIn.checked !== !!a.comptaOn) cmpPending.comptaOn = cIn.checked; else delete cmpPending.comptaOn; markDirty(); });
    })();
    // « Management » (16 déc. 2026, Gaspard) : même composant et même chemin que « Comptabilité » ; éteint par défaut, un Management PAR activité (js/management.js) ; compte entreprise seulement ; éteindre le masque sans effacer de donnée.
    if (TMT.modules && TMT.modules.managementAllowed && TMT.modules.managementAllowed()) (function () {
      var mRow = document.createElement('label'); mRow.className = 'activityEditRow activityEditVis';
      var mWord = document.createElement('span'); mWord.textContent = t('Management');
      var mSw = document.createElement('span'); mSw.className = 'toggleSwitch';
      var mIn = document.createElement('input'); mIn.type = 'checkbox'; mIn.checked = !!a.managementOn; mIn.setAttribute('role', 'switch');
      var mTrack = document.createElement('span'); mTrack.className = 'toggleSwitchTrack';
      mSw.appendChild(mIn); mSw.appendChild(mTrack); mRow.appendChild(mWord); mRow.appendChild(mSw); adv.appendChild(mRow);
      mIn.addEventListener('change', function () { if (mIn.checked !== !!a.managementOn) cmpPending.managementOn = mIn.checked; else delete cmpPending.managementOn; markDirty(); });
    })();
    var rdvRow = TMT.rendezVous ? plainRow(t('Rendez-vous'), function () { TMT.rendezVous.open(a.id); }) : null; // prise de rendez-vous (5 déc. 2026), repliée ; réglages de l'activité, repris par ses pôles et secteurs ; enregistrés par le bouton Enregistrer de la fiche
    if (rdvRow) adv.appendChild(rdvRow);
    if ((acts || []).length > 1 && !opts.noCancel && !opts.arrival) adv.appendChild(plainRow(t('Fusionner avec…'), function () { openMergeActivityModal(a); }));
    if (!opts.noCancel && a.isOwner) { var delBtn = document.createElement('button'); delBtn.type = 'button'; delBtn.className = 'cmpBtn cmpBtnDanger'; delBtn.textContent = t('Supprimer'); delBtn.addEventListener('click', function () { openDeleteActivityModal(a); }); adv.appendChild(delBtn); }
    fields.appendChild(rows);
    fields.appendChild(adv);
    // Trade Tracker : son bouton de connexion est mis de côté pour le moment (demande d'Émilien, 25 oct. 2026) : SHOW_TRADE_CONNECT passe à true le jour où on le reconnecte.
    // Extension Trade Tracker : « + » connecte (l'onglet Trade apparaît dans la barre du bas) ; connectée, l'interrupteur la retire. Comptes autorisés seulement.
    if (SHOW_TRADE_CONNECT && TMT.modules && TMT.modules.tradeAllowed()) {
      var tradeRow = document.createElement('div');
      tradeRow.className = 'notifRow';
      var tradeMsg = function (r) { if (msg) msg.textContent = r && r.ok === false ? r.message : ''; };
      var paintTrade = function () {
        tradeRow.innerHTML = '';
        var lbl = document.createElement('span');
        lbl.className = 'notifRowLabel';
        lbl.textContent = 'Trade Tracker';
        if (TMT.modules.tradeOn()) {
          tradeRow.appendChild(lbl);
          var tsw = document.createElement('label');
          tsw.className = 'toggleSwitch';
          var tin = document.createElement('input');
          tin.type = 'checkbox'; tin.checked = true; tin.setAttribute('role', 'switch'); tin.setAttribute('aria-label', 'Trade Tracker');
          var ttr = document.createElement('span');
          ttr.className = 'toggleSwitchTrack';
          tin.addEventListener('change', function () { tin.disabled = true; TMT.modules.setTrade(false).then(function (r) { paintTrade(); tradeMsg(r); }); });
          tsw.appendChild(tin); tsw.appendChild(ttr);
          tradeRow.appendChild(tsw);
        } else {
          var plus = TMT.ui.addBtn(t('Connecter Trade Tracker'), function () { plus.disabled = true; TMT.modules.setTrade(true).then(function (r) { paintTrade(); tradeMsg(r); }); });
          tradeRow.appendChild(plus);
        }
      };
      paintTrade();
      fields.appendChild(tradeRow);
    }


    var msg = document.createElement('p');
    msg.className = 'msg';
    fields.appendChild(msg);
    var actions = document.createElement('div');
    actions.className = 'catNewPoleActions activityEditActions';
    var trash = document.createElement('button');
    trash.type = 'button';
    trash.className = 'cmpRemove';
    trash.setAttribute('aria-label', t('Supprimer cette activité'));
    trash.addEventListener('click', function () { openDeleteActivityModal(a); });
    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'activityEditCancel';
    cancel.textContent = t('Annuler');
    cancel.addEventListener('click', function () { if (opts.onCancel) { opts.onCancel(); return; } activityEditId = null; loadSettingsActivities(); });
    var save = document.createElement('button');
    save.type = 'button';
    save.className = 'cmpBtn cmpBtnInactif';
    save.disabled = true;
    save.textContent = t('Enregistrer');
    // Gris et inactif tant que rien n'a changé, violet dès qu'il y a un changement.
    function markDirty() {
      var dirty = (a.isOwner && nameIn.value.trim() !== a.name) || conf !== !!a.confidential || pendingColor !== null || Object.keys(cmpPending).length > 0;
      save.disabled = !dirty;
      save.classList.toggle('cmpBtnInactif', !dirty);
    }
    nameIn.addEventListener('input', markDirty);
    cb.addEventListener('change', function () { conf = !cb.checked; visWord.textContent = conf ? t('Confidentiel') : t('Public'); markDirty(); });
    function saveChain() {
      var newName = nameIn.value.trim();
      var chain = Promise.resolve();
      if (a.isOwner && newName && newName !== a.name) {
        chain = chain.then(function () { return api('PUT', '/api/activities/' + a.id, { userId: profile.id, name: newName }); });
      }
      if (conf !== !!a.confidential) {
        chain = chain.then(function () { return api('PUT', '/api/activities/' + a.id, { userId: profile.id, confidential: conf }); });
      }
      if (pendingColor !== null) {
        var pc = pendingColor; chain = chain.then(function () { return api('PUT', '/api/activities/' + a.id, { userId: profile.id, color: pc }); }).then(function () { a.color = pc; pendingColor = null; });
      }
      if (Object.keys(cmpPending).length) {
        chain = chain.then(function () { return api('PUT', '/api/activities/' + a.id, Object.assign({ userId: profile.id }, cmpPending)); });
      }
      return chain;
    }
    // Arrivée : « Ajouter une activité » / « Continuer » enregistrent la fiche ouverte comme le bouton Enregistrer.
    row._flush = function () { if (save.disabled) return Promise.resolve(); save.disabled = true; return saveChain(); };
    save.addEventListener('click', function () {
      save.disabled = true;
      saveChain().then(function () {
        if (opts.onSaved) return refreshActivities().then(function (l) { opts.onSaved((l || []).filter(function (x) { return x.id === a.id; })[0]); });
        activityEditId = null;
        return refreshActivities().then(function () { renderActivityGrid(); loadSettingsActivities(); });
      }).catch(function (err) { msg.textContent = err.message; save.disabled = false; });
    });
    // (croix rouge retirée le 15 déc. 2026 : la suppression est le bouton « Supprimer » sous « Avancé »)
    if (false) row.appendChild(trash); // croix rouge en haut à droite de la carte, hors du champ du nom et des couleurs ; absente quand il ne reste qu'une activité (la dernière ne se supprime pas)
    // Plus de bouton « Annuler » (16 déc. 2026, Émilien) : un toucher à côté annule, comme à la création.
    if (!opts.noCancel && !opts.arrival) {
      var outsideCancel = function (ev) {
        if (!row.isConnected) { document.removeEventListener('pointerdown', outsideCancel, true); return; }
        if (row.contains(ev.target)) return;
        var m = ev.target.closest && ev.target.closest('.communityMembersModal, .cmpSheetHost, [role=dialog], [aria-modal=true], .cmpDialog, .cmpConfirm');
        if (m && !m.contains(row)) return; // une fenêtre ouverte depuis la fiche (membres, catégories, confirmation) ne l'annule pas
        document.removeEventListener('pointerdown', outsideCancel, true); cancel.click();
      };
      setTimeout(function () { document.addEventListener('pointerdown', outsideCancel, true); }, 0);
    }
    actions.appendChild(save);
    fields.appendChild(actions);
    // Première activité de l'arrivée (14 déc. 2026, Émilien) : un bouton information « i » cerclé à droite de chaque paramètre, juste avant sa flèche ou son interrupteur ; il décrit le paramètre.
    if (opts.titles) {
      var INFO = {
        'Membres': "Les personnes qui partagent cette activité avec vous. Vous pouvez les inviter et voir leur temps.",
        'Catégories': "Les pôles et secteurs qui organisent l'activité. Un pôle regroupe des secteurs : le temps des secteurs remonte au pôle.",
        'Public': "Choisit si votre temps sur cette activité est visible des autres membres (Public) ou reste le vôtre (Confidentiel).",
        'Confidentiel': "Choisit si votre temps sur cette activité est visible des autres membres (Public) ou reste le vôtre (Confidentiel).",
        'Arbre des objectifs': "Allumé, l'activité apparaît dans l'arbre des objectifs de la Feuille de route. Éteint, elle est masquée, et ses objectifs sont gardés.",
        'Comptabilité': "Allumé, l'activité a sa propre comptabilité (journal, saisies, résultats) dans le volet Comptabilité. Éteint, elle est masquée, et ses écritures sont gardées.",
        'Management': "Allumé, l'activité a son propre Management (équipe, tâches, validations, planning) : un bouton « Management » apparaît dans l'onglet Communauté. Éteint, il est masqué, et ses données sont gardées.",
        'Rendez-vous': "Les réglages de prise de rendez-vous de l'activité, repris par ses pôles et secteurs."
      };
      Array.prototype.slice.call(fields.querySelectorAll('.activityEditRow')).forEach(function (r) {
        var k = ((r.querySelector('span') || {}).textContent || '').trim(); var w = INFO[k]; if (!w) return;
        var wrap = document.createElement('div'); wrap.className = 'onbParamWrap';
        r.parentNode.insertBefore(wrap, r); wrap.appendChild(r);
        var ib = document.createElement('button'); ib.type = 'button'; ib.className = 'cmpInfo'; ib.textContent = 'i'; ib.setAttribute('aria-label', t('Information')); ib.setAttribute('aria-expanded', 'false');
        var tx = document.createElement('p'); tx.className = 'cmpInfoText hidden'; tx.textContent = t(w);
        ib.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); var open = tx.classList.toggle('hidden') === false; ib.setAttribute('aria-expanded', open ? 'true' : 'false'); });
        wrap.appendChild(ib); wrap.appendChild(tx);
      });
    }
    row.appendChild(fields);
  }

  // Appui long qui ouvre le mode édition — copié tel quel de
  // bindSubProjectLongPress (mêmes délais, mêmes gardes), appliqué à
  // #activitiesList plutôt qu'à #subProjectsList.
  var activityLongPressTimer = null;

  function bindActivityLongPress(el) {
    function cancel() {
      if (activityLongPressTimer) { clearTimeout(activityLongPressTimer); activityLongPressTimer = null; }
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', cancel);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('pointerleave', cancel);
    }
    var startX = 0, startY = 0;
    function onMove(e) {
      if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) cancel();
    }
    el.addEventListener('pointerdown', function (e) {
      if (activitiesEditMode) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select, button, a')) return;
      startX = e.clientX; startY = e.clientY;
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', cancel);
      el.addEventListener('pointercancel', cancel);
      el.addEventListener('pointerleave', cancel);
      activityLongPressTimer = setTimeout(function () {
        cancel();
        enterActivitiesEditMode();
      }, 500);
    });
  }

  function enterActivitiesEditMode() {
    if (activitiesEditMode || !lastActivitiesData) return;
    activityEditId = null;
    activitiesEditMode = true;
    renderActivitiesSettings(lastActivitiesData.acts, lastActivitiesData.sharedList);
  }

  function exitActivitiesEditMode() {
    activitiesEditMode = false;
    loadSettingsActivities();
  }

  // Glisser-déposer d'une ligne d'activité, à la poignée. Persistance sur PUT /api/activities/reorder
  // (ordre PERSONNEL, sans activityId à transmettre), et rafraîchissement du
  // Chrono ensuite, puisque sa grille suit désormais le même ordre que ce
  // volet.
  //
  // ⚠️ La ligne n'est PAS déplacée dans le DOM pendant le geste, et ce n'est
  // pas un détail de style : réinsérer un nœud (insertBefore) RELÂCHE la
  // capture du pointeur posée dessus, et le glissement s'arrête net au premier
  // déplacement. C'est exactement ce qui s'est produit à la première version
  // (sous-projets), trouvé par la suite Playwright (assertion 12.8). On se
  // contente donc de translater visuellement la ligne tirée — et d'écarter les
  // voisines, toujours par `transform` — et on ne réordonne le DOM, puis le
  // serveur, qu'UNE fois, au relâchement.
  function bindActivityDrag(handle, row) {
    // ⚠️ `pointerdown` et `click` sont deux événements DISTINCTS : arrêter le
    // premier (juste en dessous) n'empêche pas le second de remonter jusqu'à
    // l'en-tête. Défaut trouvé par le test sur bindProjectDrag le 26 septembre
    // 2026 — un tapotement sur la poignée, sans glisser, ouvrait le projet.
    //
    // Ici, AUJOURD'HUI, il ne se manifeste pas : la poignée n'existe qu'en
    // mode édition (`activitiesEditMode`, voir renderActivitiesSettings), et
    // c'est précisément le seul cas où l'en-tête ne reçoit ni le `click` qui
    // ouvre openActivityPage() ni la classe `clickable` — les deux sont posés
    // dans la branche `else`. La ligne ci-dessous est donc une PRÉCAUTION, pas
    // un correctif de bug visible : elle empêche le défaut de se réveiller le
    // jour où cet en-tête redeviendra cliquable en édition, ou si la poignée
    // devient permanente comme celle des projets. Routée par Aiguillage le
    // 28 septembre 2026, faute de segment propriétaire du volet Activité.
    handle.addEventListener('click', function (e) { e.stopPropagation(); });
    handle.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var box = $('activitiesList');
      var rows = Array.prototype.slice.call(box.querySelectorAll('.activityRow'));
      var mids = rows.map(function (el) {
        var r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
      var fromIndex = rows.indexOf(row);
      var startY = e.clientY;
      var targetIndex = fromIndex;
      var step = row.getBoundingClientRect().height +
        parseFloat(getComputedStyle(box).rowGap || getComputedStyle(box).gap || 0) || 0;

      handle.setPointerCapture(e.pointerId);
      row.classList.add('dragging');
      box.classList.add('dragging');

      function layoutGap() {
        for (var i = 0; i < rows.length; i++) {
          if (i === fromIndex) continue;
          var shift = 0;
          if (targetIndex > fromIndex && i > fromIndex && i <= targetIndex) shift = -step;
          else if (targetIndex < fromIndex && i >= targetIndex && i < fromIndex) shift = step;
          rows[i].style.transform = shift ? 'translateY(' + shift + 'px)' : '';
        }
      }

      function onMove(ev) {
        row.style.transform = 'translateY(' + (ev.clientY - startY) + 'px)';
        var idx = 0;
        for (var i = 0; i < mids.length; i++) {
          if (ev.clientY > mids[i]) idx = i;
        }
        if (idx !== targetIndex) { targetIndex = idx; layoutGap(); }
      }

      function onUp() {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        row.classList.remove('dragging');
        box.classList.remove('dragging');
        row.style.transform = '';
        rows.forEach(function (el) { el.style.transform = ''; });

        if (targetIndex !== fromIndex) {
          var ordered = rows.slice();
          ordered.splice(fromIndex, 1);
          ordered.splice(targetIndex, 0, row);
          ordered.forEach(function (el) { box.appendChild(el); });
          api('PUT', '/api/activities/reorder', {
            userId: profile.id,
            ids: ordered.map(function (el) { return Number(el.dataset.activityId); }),
          }).then(function () {
            refreshActivities().then(renderActivityGrid);
          }).catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); loadSettingsActivities(); });
        }
      }

      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  }

  // ===================== FUSION DE DEUX ACTIVITÉS =====================
  // Verser une de mes activités dans une autre : les enregistrements des deux
  // s'additionnent. Possible seulement si au moins une des deux n'est
  // partagée avec personne (règle posée par Emilien) — et si l'une des deux
  // est partagée, c'est toujours ELLE qui reste, quel que soit le bouton par
  // lequel on est parti. Le serveur applique cette règle de son côté
  // (POST /api/activities/:id/merge) ; ici on l'explique avant d'agir, pour
  // que le sens de la fusion ne soit jamais une surprise.
  var lastRenderedActivities = [];
  var lastRenderedShared = {};
  var mergeFromActivity = null;   // celle dont on a ouvert le "⋮"
  var mergeOtherActivity = null;  // celle choisie dans la liste

  function isSharedActivity(activity) {
    return !!lastRenderedShared[String(activity.id)] || activity.membersCount > 1;
  }

  function openMergeActivityModal(activity) {
    mergeFromActivity = activity;
    mergeOtherActivity = null;
    $('mergeActivityModalTitle').textContent =
      t('Fusionner « {activity} » avec…', { activity: activity.name });
    $('mergeActivityMsg').textContent = '';
    showMergeStep('pick');
    renderMergeCandidates();
    $('mergeActivityModal').classList.remove('hidden');
  }

  function closeMergeActivityModal() {
    mergeFromActivity = null;
    mergeOtherActivity = null;
    $('mergeActivityModal').classList.add('hidden');
  }

  function showMergeStep(step) {
    $('mergeActivityStepPick').classList.toggle('hidden', step !== 'pick');
    $('mergeActivityStepConfirm').classList.toggle('hidden', step !== 'confirm');
  }

  function renderMergeCandidates() {
    var box = $('mergeActivityList');
    box.innerHTML = '';
    var fromShared = isSharedActivity(mergeFromActivity);

    lastRenderedActivities.forEach(function (other) {
      if (String(other.id) === String(mergeFromActivity.id)) return;

      var otherShared = isSharedActivity(other);
      var blocked = fromShared && otherShared; // les deux partagées : refusé

      var row = document.createElement('div');
      row.className = 'activityRow' + (blocked ? ' inactive' : '');

      var header = document.createElement('div');
      header.className = 'activityRowHeader' + (blocked ? '' : ' clickable');

      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = other.color;
      header.appendChild(dot);

      var name = document.createElement('span');
      name.className = 'activityRowName';
      name.textContent = other.name;
      header.appendChild(name);

      row.appendChild(header);

      if (blocked) {
        var why = document.createElement('p');
        why.className = 'meta';
        why.textContent = t('Partagée elle aussi — impossible de fusionner deux activités partagées.');
        row.appendChild(why);
      } else {
        header.addEventListener('click', function () { pickMergeCandidate(other); });
      }

      box.appendChild(row);
    });

    if (!box.children.length) {
      var empty = document.createElement('p');
      empty.className = 'meta';
      empty.textContent = t('Aucune autre activité à fusionner avec celle-ci.');
      box.appendChild(empty);
    }
  }

  // Récapitulatif : le sens réel de la fusion est calculé ici avec la même
  // règle que le serveur, pour qu'il soit annoncé AVANT de cliquer.
  function pickMergeCandidate(other) {
    mergeOtherActivity = other;
    var from = mergeFromActivity;
    var kept = isSharedActivity(from) ? from : isSharedActivity(other) ? other : other;
    var removed = kept === from ? other : from;

    $('mergeActivitySummary').textContent = t(
      '« {removed} » disparaîtra avec ses pôles, secteurs, tâches et objectifs : seuls ses enregistrements de temps seront ajoutés à « {kept} », sans pôle. « {kept} » garde tout le reste, son nom et sa couleur.',
      { removed: removed.name, kept: kept.name });
    $('mergeActivityMsg').textContent = '';
    showMergeStep('confirm');
  }

  function confirmMergeActivities() {
    if (!mergeFromActivity || !mergeOtherActivity) return;
    var from = mergeFromActivity;
    var other = mergeOtherActivity;
    // On envoie toujours l'autre comme destination souhaitée ; si l'une des
    // deux est partagée, le serveur redresse le sens de lui-même.
    var into = isSharedActivity(from) ? from.id : other.id;
    var startId = String(into) === String(from.id) ? other.id : from.id;

    $('mergeActivityConfirmBtn').disabled = true;
    $('mergeActivityMsg').textContent = '';
    api('POST', '/api/activities/' + startId + '/merge', { userId: profile.id, intoActivityId: into })
      .then(function (res) {
        // La boîte reste ouverte sur le résultat plutôt que de disparaître :
        // c'est la seule trace de ce qui vient d'être déplacé, et l'app n'a
        // pas de message flottant global. On la referme par "✕" ou par le
        // fond, comme les autres.
        mergeFromActivity = null;
        mergeOtherActivity = null;
        showMergeStep('done');
        $('mergeActivityMsg').textContent = t(res.message);
        refreshActivities().then(renderActivityGrid);
        loadSettingsActivities();
      })
      .catch(function (err) {
        $('mergeActivityMsg').textContent = err.message;
      })
      .finally(function () { $('mergeActivityConfirmBtn').disabled = false; });
  }

  $('mergeActivityConfirmBtn').addEventListener('click', confirmMergeActivities);
  $('mergeActivityBackBtn').addEventListener('click', function () {
    mergeOtherActivity = null;
    $('mergeActivityMsg').textContent = '';
    showMergeStep('pick');
  });
  $('mergeActivityModalClose').addEventListener('click', closeMergeActivityModal);
  $('mergeActivityModal').addEventListener('click', function (e) {
    if (e.target === this) closeMergeActivityModal();
  });

  // ===================== COMMUNAUTÉS GRATUITES (1er nov. 2026) =====================
  // Liste dans l'onglet Communauté, fenêtre de création, fenêtre d'une communauté (fiche + fil réservé aux membres).
  // Le tarif est choisi par le créateur et seulement affiché : aucun encaissement (server/lib/communities.js).
  var openCommunityGroupId = null;

  function groupPriceLabel(g) {
    return g.priceCents > 0 ? (g.priceCents / 100).toLocaleString(dateLocale(), { maximumFractionDigits: 2 }) + ' $' : t('Gratuit');
  }
  function groupMetaLabel(g) {
    return g.owner.name + ' · ' + g.members + ' ' + t(g.members > 1 ? 'membres' : 'membre') + ' · ' + groupPriceLabel(g);
  }

  // Page 2 de l'onglet Communauté : « Mes communautés » (celles qu'on a rejointes) puis « Communautés » à découvrir.
  // Pendant une recherche, une seule liste de résultats.
  var communityPage = 0; // 0 = membres (page 1), 1 = communautés (page 2)

  function groupRow(g, extra) {
    var row = document.createElement('div');
    row.className = 'activityRow';
    row.style.cursor = 'pointer';
    row.innerHTML = '<div><strong>' + escapeHtml(g.name) + '</strong></div>' +
      (g.topic ? '<div>' + escapeHtml(g.topic) + '</div>' : '') +
      '<div class="meta">' + escapeHtml(groupMetaLabel(g)) + '</div>' + (extra ? '<div class="meta">' + escapeHtml(extra) + '</div>' : '');
    row.addEventListener('click', function () { openCommunityGroup(g.id); });
    return row;
  }
  function fillGroupRows(box, groups) {
    box.innerHTML = '';
    groups.forEach(function (g) { box.appendChild(groupRow(g)); });
  }

  // Réseau des communautés (page 2). Chaque communauté = un cercle (taille = membres, plein = rejointe) ; un trait relie
  // deux communautés qui ont des membres en commun (le nombre s'affiche sur le trait de la communauté touchée).
  // Tri : Secteur, Nom ou Propriétaire. Violet seulement ; aucune couleur de secteur.
  var NET_W = 320, NET_SP = 126; // largeur de repère, écart entre deux cercles voisins
  var netData = null, netSort = 'sector', netSel = null;
  var SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs, parent) {
    var e = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }
  // Cercle de communauté ou de membre : un fond opaque cache les traits qui passent dessous.
  function netDot(parent, x, y, r) {
    svgEl('circle', { cx: x, cy: y, r: r, style: 'fill: var(--bg)' }, parent);
    return svgEl('circle', { class: 'netDot', cx: x, cy: y, r: r }, parent);
  }
  function netRadius(g, many) { return many ? 16 + Math.min(10, Math.sqrt(g.members) * 1.2) : 20 + Math.min(12, Math.sqrt(g.members) * 1.4); }
  function netShort(s) { return s.length > 12 ? s.slice(0, 11) + '…' : s; }

  function netZones() {
    var gs = netData.groups.slice();
    if (netSort === 'name') {
      gs.sort(function (a, b) { return a.name.localeCompare(b.name, dateLocale()); });
      return [{ label: '', items: gs }];
    }
    var map = {}, order = [];
    gs.forEach(function (g) {
      var key = netSort === 'owner' ? 'o' + g.owner.id : 's' + g.sector.toLowerCase();
      if (!map[key]) { map[key] = { label: netSort === 'owner' ? g.owner.name : (g.sector || t('Sans secteur')), items: [], empty: netSort === 'sector' && !g.sector }; order.push(key); }
      map[key].items.push(g);
    });
    var zones = order.map(function (k) { return map[k]; });
    zones.forEach(function (z) { z.items.sort(function (a, b) { return b.members - a.members; }); });
    zones.sort(function (a, b) { return (a.empty ? 1 : 0) - (b.empty ? 1 : 0) || a.label.localeCompare(b.label, dateLocale()); });
    return zones;
  }

  // Disposition « sphère » : chaque groupe (secteur ou propriétaire) est une bulle ronde ; ses communautés s'y rangent en
  // anneau (6 au plus) ou en spirale ; les bulles se placent en couronne autour de la plus grande. Remplit pos et zones[].
  function netLayout(zones, pos, sp) {
    var ringMax = zones.length === 1 ? 10 : 6;
    zones.forEach(function (z) {
      var k = z.items.length, pts = [], R = 0, i;
      if (k > 1 && k <= ringMax) {
        R = Math.max(sp / (2 * Math.sin(Math.PI / k)), zones.length === 1 ? 62 : 0);
        for (i = 0; i < k; i++) pts.push([R * Math.cos(-Math.PI / 2 + i * 2 * Math.PI / k), R * Math.sin(-Math.PI / 2 + i * 2 * Math.PI / k)]);
      } else if (k > ringMax) {
        for (i = 0; i < k; i++) {
          var rr = sp * 0.62 * Math.sqrt(i + 3), an = i * 2.39996;
          pts.push([rr * Math.cos(an), rr * Math.sin(an)]); R = Math.max(R, rr);
        }
      } else { pts.push([0, zones.length === 1 ? -62 : 0]); R = zones.length === 1 ? 62 : 0; }
      z.pts = pts; z.rad = R + 54;
    });
    var order = zones.slice().sort(function (a, b) { return b.items.length - a.items.length; });
    // « Toi » est au centre (rayon 28) : un seul groupe l'entoure, plusieurs groupes forment une couronne autour de lui.
    var single = zones.length === 1;
    if (single) { order[0].cx = 0; order[0].cy = 0; }
    var rest = single ? [] : order, d = 48;
    function fits() {
      return rest.every(function (z, i) {
        var a = -Math.PI / 2 + i * 2 * Math.PI / rest.length, b = -Math.PI / 2 + ((i + 1) % rest.length) * 2 * Math.PI / rest.length;
        var nz = rest[(i + 1) % rest.length];
        if (d < 28 + z.rad + 20) return false;
        if (rest.length < 2) return true;
        return Math.hypot(d * Math.cos(a) - d * Math.cos(b), d * Math.sin(a) - d * Math.sin(b)) >= z.rad + nz.rad + 36;
      });
    }
    while (rest.length && !fits()) d += 4;
    rest.forEach(function (z, i) {
      var a = -Math.PI / 2 + i * 2 * Math.PI / rest.length; z.cx = d * Math.cos(a); z.cy = d * Math.sin(a);
    });
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    zones.forEach(function (z) {
      z.items.forEach(function (g, i) { pos[g.id] = { x: z.cx + z.pts[i][0], y: z.cy + z.pts[i][1] }; });
      x0 = Math.min(x0, z.cx - z.rad); x1 = Math.max(x1, z.cx + z.rad);
      y0 = Math.min(y0, z.cy - z.rad - (z.label ? 24 : 0)); y1 = Math.max(y1, z.cy + z.rad);
    });
    var w = Math.max(NET_W, x1 - x0 + 8);
    return { x: (x0 + x1) / 2 - w / 2, y: y0 - 4, w: w, h: y1 - y0 + 8 };
  }

  function renderCommunityNet() {
    var svg = $('communityNet');
    svg.innerHTML = '';
    if (!netData) return;
    var q = $('communitySearchInput').value.trim().toLowerCase();
    var zones = netZones(), pos = {};
    var gZones = svgEl('g', {}, svg), gLinks = svgEl('g', {}, svg), gNodes = svgEl('g', {}, svg);
    // Plus de 8 communautés : cercles serrés, noms cachés (le nom de la communauté touchée s'affiche dans la fiche dessous).
    var many = netData.groups.length > 8;
    var box = netLayout(zones, pos, many ? 74 : NET_SP);
    svg.setAttribute('viewBox', box.x + ' ' + box.y + ' ' + box.w + ' ' + box.h);
    svg.style.setProperty('--netfs', (13 * box.w / Math.max(1, svg.getBoundingClientRect().width || box.w)) + 'px');
    zones.forEach(function (z) {
      svgEl('circle', { class: 'netZone', cx: z.cx, cy: z.cy, r: z.rad }, gZones);
      if (z.label) svgEl('text', { class: 'netZoneLabel', x: z.cx, y: z.cy - z.rad - 6 }, gZones).textContent = z.label;
    });
    var links = netData.links.filter(function (l) { return pos[l.a] && pos[l.b]; });
    // Au repos, seuls les liens forts se dessinent (sinon un enchevêtrement) ; toucher une communauté montre tous les siens.
    var maxShared = links.reduce(function (m, l) { return Math.max(m, l.shared); }, 0), thr = Math.max(2, Math.ceil(maxShared * 0.4));
    var lineEls = links.map(function (l) {
      var line = svgEl('line', { class: 'netLink' + (l.shared < thr ? ' weak' : ''), x1: pos[l.a].x, y1: pos[l.a].y, x2: pos[l.b].x, y2: pos[l.b].y }, gLinks);
      var lbl = svgEl('text', { class: 'netShared', x: (pos[l.a].x + pos[l.b].x) / 2, y: (pos[l.a].y + pos[l.b].y) / 2 + 4, visibility: 'hidden' }, gLinks);
      lbl.textContent = l.shared;
      return { l: l, line: line, lbl: lbl };
    });
    function near(id) { return links.some(function (l) { return (l.a === netSel && l.b === id) || (l.b === netSel && l.a === id); }); }
    var nodeEls = netData.groups.map(function (g) {
      var p = pos[g.id], r = netRadius(g, many);
      var match = !q || (g.name + ' ' + g.topic + ' ' + g.owner.name + ' ' + g.sector).toLowerCase().indexOf(q) > -1;
      var n = svgEl('g', { class: 'netNode' + (g.joined ? ' joined' : '') }, gNodes);
      netDot(n, p.x, p.y, r);
      svgEl('circle', { cx: p.x, cy: p.y, r: Math.max(r, 22), fill: 'transparent' }, n);
      svgEl('text', { class: 'netCount', x: p.x, y: p.y }, n).textContent = g.members;
      if (!many) svgEl('text', { class: 'netName', x: p.x, y: p.y + r + 16 }, n).textContent = netShort(g.name);
      n.addEventListener('click', function () { netSel = netSel === g.id ? null : g.id; renderCommunityNet(); });
      return { g: g, n: n, match: match };
    });
    nodeEls.forEach(function (o) {
      var on = netSel === null || o.g.id === netSel || near(o.g.id);
      o.n.classList.toggle('dim', !o.match || !on);
      o.n.classList.toggle('sel', o.g.id === netSel);
    });
    lineEls.forEach(function (o) {
      var hit = netSel !== null && (o.l.a === netSel || o.l.b === netSel);
      o.line.classList.toggle('on', hit);
      o.lbl.setAttribute('visibility', hit && o.l.shared >= thr ? 'visible' : 'hidden');
    });
    // Toi au centre, relié aux communautés rejointes.
    netData.groups.forEach(function (g) {
      if (g.joined) svgEl('line', { class: 'netLink netSpoke', x1: 0, y1: 0, x2: pos[g.id].x, y2: pos[g.id].y }, gLinks);
    });
    var me = svgEl('g', { class: 'netCenter' }, gNodes);
    netDot(me, 0, 0, 22);
    svgEl('text', { class: 'netCount', x: 0, y: 0 }, me).textContent = t('Vous');
    var pick = $('communityNetPick');
    pick.innerHTML = '';
    var sel = netData.groups.filter(function (g) { return g.id === netSel; })[0];
    if (sel) {
      var rel = links.filter(function (l) { return l.a === sel.id || l.b === sel.id; }).map(function (l) {
        var other = netData.groups.filter(function (g) { return g.id === (l.a === sel.id ? l.b : l.a); })[0];
        return other.name + ' (' + l.shared + ')';
      });
      pick.appendChild(groupRow(sel, rel.length ? t('Liée à') + ' : ' + rel.join(', ') : ''));
    }
  }
  Array.prototype.forEach.call($('communityNetSort').querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () {
      netSort = b.getAttribute('data-sort');
      Array.prototype.forEach.call($('communityNetSort').querySelectorAll('button'), function (x) { x.classList.toggle('active', x === b); });
      renderCommunityNet();
    });
  });

  function loadCommunityGroups() {
    if (!profile) return;
    var q = $('communitySearchInput').value.trim();
    api('GET', '/api/community/network').then(function (data) {
      netData = data;
      var mine = q ? [] : data.groups.filter(function (g) { return g.joined; });
      $('communityMyGroupsBlock').classList.toggle('hidden', mine.length === 0);
      fillGroupRows($('communityMyGroupsList'), mine);
      $('communityGroupsEmptyHint').classList.toggle('hidden', data.groups.length > 0);
      $('communityNet').classList.toggle('hidden', data.groups.length === 0);
      $('communityNetSort').classList.toggle('hidden', data.groups.length === 0);
      renderCommunityNet();
    }).catch(function () { /* le réseau reste tel quel */ });
  }

  // Bascule page 1 <-> page 2. noLoad : remise à zéro seulement (ouverture de l'onglet, déjà chargée par loadCommunity).
  function setCommunityPage(i, noLoad) {
    communityPage = i;
    $('communityPage1').classList.toggle('hidden', i !== 0);
    $('communityPage2').classList.toggle('hidden', i !== 1);
    $('communityPage3').classList.toggle('hidden', i !== 2);
    $('tab-community').classList.toggle('communityOnPage2', i >= 1);
    var input = $('communitySearchInput');
    input.value = '';
    input.placeholder = t(i === 2 ? 'Contacts, entreprises, intérêts' : (i === 1 ? 'Sujet précis, créateur' : 'Pseudo, projet, secteur…'));
    Array.prototype.forEach.call($('communityPageDots').querySelectorAll('.goalsDotBtn'), function (b, k) { b.classList.toggle('on', k === i); });
    if (noLoad) return;
    if (i === 1) loadCommunityGroups(); else if (i === 2) loadNetCrm(); else loadCommunityDiscovery();
  }
  Array.prototype.forEach.call($('communityPageDots').querySelectorAll('.goalsDotBtn'), function (b, k) {
    b.addEventListener('click', function () { if (k !== communityPage) setCommunityPage(k); });
  });
  // Balayage entre les trois pages : technique commune (TMT.slidePager, stats-avance.js, chargé après app.js : liaison au premier besoin).
  var communityPagerBound = false;
  function bindCommunityPager() {
    if (communityPagerBound || !(window.TMT && TMT.slidePager)) return;
    communityPagerBound = true;
    var host = $('communityPagesHost'), pages = [$('communityPage1'), $('communityPage2'), $('communityPage3')];
    TMT.slidePager({
      zone: host,
      neighbor: function (dir) {
        var k = communityPage + (dir > 0 ? 1 : -1);
        if (k < 0 || k > 2) return null;
        var to = pages[k];
        return { cur: pages[communityPage], nb: to, host: host, start: function () { to.classList.remove('hidden'); }, commit: function () { setCommunityPage(k); } };
      },
    });
  }
  document.addEventListener('touchstart', bindCommunityPager, { passive: true, once: true });
  setTimeout(bindCommunityPager, 1500);

  function renderCommunityGroup(g) {
    $('communityGroupTitle').textContent = g.name;
    $('communityGroupTopicText').textContent = g.topic || '';
    var meta = groupMetaLabel(g);
    if (typeof g.ownerScore === 'number') meta += ' · ' + t("Score d'exécution du créateur") + ' ' + g.ownerScore;
    $('communityGroupMeta').textContent = meta;
    var join = $('communityGroupJoinBtn');
    join.classList.toggle('hidden', g.isOwner);
    join.textContent = g.joined ? t('Quitter') : t('Rejoindre');
    $('communityGroupThreadPart').classList.toggle('hidden', !g.joined);
    communityGroupName = g.name;
    setGroupPart('thread');
    $('communityGroupDeleteBtn').classList.toggle('hidden', !g.isOwner);
    var box = $('communityGroupPosts');
    box.innerHTML = '';
    var posts = g.posts || [];
    $('communityGroupPostsEmpty').classList.toggle('hidden', posts.length > 0 || !g.joined);
    posts.forEach(function (m) {
      var mine = profile && m.userId === profile.id;
      var when = new Date(m.createdAt);
      var dateLabel = when.toLocaleDateString(dateLocale(), { weekday: 'short', day: '2-digit', month: '2-digit' });
      var timeLabel = pad(when.getHours()) + ':' + pad(when.getMinutes());
      var msg = document.createElement('div');
      msg.className = 'discussionMsg' + (mine ? ' mine' : '');
      msg.innerHTML =
        '<div class="discussionMsgTop"><span class="discussionMsgAuthor"><span class="dot" style="background:' + escapeHtml(m.userColor) + '"></span>' +
        escapeHtml(m.userLastName ? m.userName + ' ' + m.userLastName : m.userName) + (mine ? t(' (vous)') : '') + '</span>' +
        '<span class="meta">' + dateLabel + ' · ' + timeLabel + '</span></div>' +
        '<div class="discussionMsgBody">' + escapeHtml(m.body) + '</div>';
      box.appendChild(msg);
    });
    box.scrollTop = box.scrollHeight;
  }

  // Fiche d'une communauté rejointe : Discussion | Membres. Membres = schéma des membres et de leurs autres communautés
  // (un membre qui les cache apparaît en pointillé, sans lien). Violet seulement.
  var communityGroupName = '';
  var memSel = null; // { kind: 'm' | 'c', id }
  function setGroupPart(part) {
    Array.prototype.forEach.call($('communityGroupSeg').querySelectorAll('button'), function (b) { b.classList.toggle('active', b.getAttribute('data-part') === part); });
    $('communityGroupThreadBody').classList.toggle('hidden', part !== 'thread');
    $('communityGroupMembersBody').classList.toggle('hidden', part !== 'members');
    if (part === 'members' && openCommunityGroupId) {
      memSel = null;
      api('GET', '/api/community/groups/' + openCommunityGroupId + '/members').then(renderMemberNet)
        .catch(function (e) { $('communityGroupMsg').textContent = e.message; });
    }
  }
  Array.prototype.forEach.call($('communityGroupSeg').querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () { setGroupPart(b.getAttribute('data-part')); });
  });
  function initials(name) { return name.split(' ').map(function (p) { return p.charAt(0); }).join('').slice(0, 2).toUpperCase(); }

  function renderMemberNet(data) {
    var svg = $('communityMemberNet');
    svg.innerHTML = '';
    var W = 320, H = 380, cx = 160, cy = 190;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.style.setProperty('--netfs', (13 * W / Math.max(1, svg.getBoundingClientRect().width || W)) + 'px');
    var gl = svgEl('g', {}, svg), gn = svgEl('g', {}, svg);
    var mp = {}, cp = {};
    data.members.forEach(function (m, i) {
      var a = -Math.PI / 2 + i * 2 * Math.PI / data.members.length;
      mp[m.id] = { x: cx + 74 * Math.cos(a), y: cy + 74 * Math.sin(a) };
    });
    data.communities.forEach(function (c, i) {
      var a = -Math.PI / 2 + i * 2 * Math.PI / data.communities.length;
      cp[c.id] = { x: cx + 118 * Math.cos(a), y: cy + 150 * Math.sin(a) };
    });
    var spokes = data.members.map(function (m) {
      return svgEl('line', { class: 'netLink', x1: cx, y1: cy, x2: mp[m.id].x, y2: mp[m.id].y, style: 'opacity: 0.2' }, gl);
    });
    var links = [];
    data.members.forEach(function (m) {
      (m.others || []).forEach(function (c) {
        links.push({ m: m.id, c: c, el: svgEl('line', { class: 'netLink', x1: mp[m.id].x, y1: mp[m.id].y, x2: cp[c].x, y2: cp[c].y }, gl) });
      });
    });
    netDot(svgEl('g', { class: 'netCenter' }, gn), cx, cy, 30);
    svgEl('text', { class: 'netName', x: cx, y: cy + 48 }, gn).textContent = netShort(communityGroupName);
    var memEls = data.members.map(function (m) {
      var n = svgEl('g', { class: 'netNode' + (m.others ? '' : ' netHidden') + (m.me ? ' netHere' : '') }, gn);
      netDot(n, mp[m.id].x, mp[m.id].y, 17);
      svgEl('circle', { cx: mp[m.id].x, cy: mp[m.id].y, r: 22, fill: 'transparent' }, n);
      svgEl('text', { class: 'netCount', x: mp[m.id].x, y: mp[m.id].y }, n).textContent = m.others ? initials(m.name) : '?';
      n.addEventListener('click', function () { pickMem('m', m.id); });
      return { m: m, n: n };
    });
    var comEls = data.communities.map(function (c) {
      var n = svgEl('g', { class: 'netNode' }, gn);
      netDot(n, cp[c.id].x, cp[c.id].y, 17);
      svgEl('circle', { cx: cp[c.id].x, cy: cp[c.id].y, r: 22, fill: 'transparent' }, n);
      svgEl('text', { class: 'netName', x: cp[c.id].x, y: cp[c.id].y + 34 }, n).textContent = netShort(c.name);
      n.addEventListener('click', function () { pickMem('c', c.id); });
      return { c: c, n: n };
    });
    function inC(m, c) { return !!m.others && m.others.indexOf(c) > -1; }
    function pickMem(kind, id) {
      memSel = memSel && memSel.kind === kind && memSel.id === id ? null : { kind: kind, id: id };
      paint();
    }
    function paint() {
      var s = memSel, pick = $('communityMemberPick');
      links.forEach(function (l) {
        var on = !s || (s.kind === 'm' ? l.m === s.id : l.c === s.id);
        l.el.style.opacity = on ? (s ? 1 : 0.45) : 0.08;
        l.el.setAttribute('stroke-width', s && on ? 2.5 : 1.5);
      });
      var selM = s && s.kind === 'm' ? data.members.filter(function (m) { return m.id === s.id; })[0] : null;
      memEls.forEach(function (o) {
        var on = !s || (s.kind === 'm' ? o.m.id === s.id : inC(o.m, s.id));
        o.n.classList.toggle('dim', !on);
        o.n.classList.toggle('sel', !!s && s.kind === 'm' && o.m.id === s.id);
      });
      comEls.forEach(function (o) {
        var on = !s || (s.kind === 'c' ? o.c.id === s.id : inC(selM, o.c.id));
        o.n.classList.toggle('dim', !on);
        o.n.classList.toggle('sel', !!s && s.kind === 'c' && o.c.id === s.id);
      });
      if (!s) {
        pick.textContent = t('Touchez un membre ou une communauté.') + (data.total > data.members.length ? ' +' + (data.total - data.members.length) + ' ' + t('autres membres') : '');
      } else if (selM) {
        var names = selM.others ? selM.others.map(function (c) { return data.communities.filter(function (x) { return x.id === c; })[0].name; }) : [];
        pick.textContent = selM.name + ' — ' + (selM.others ? (names.length ? t('Aussi dans') + ' : ' + names.join(', ') : '') : t('Ce membre ne montre pas ses autres communautés.'));
      } else {
        var who = data.members.filter(function (m) { return inC(m, s.id); }).map(function (m) { return m.name; });
        var cn = data.communities.filter(function (x) { return x.id === s.id; })[0].name;
        pick.textContent = cn + ' — ' + (who.length ? t("Membres d'ici présents") + ' : ' + who.join(', ') : t("Aucun membre d'ici")) + '. ' + t('Les membres qui cachent leurs communautés ne sont pas comptés.');
      }
    }
    paint();
  }

  function openCommunityGroup(id) {
    openCommunityGroupId = id;
    $('communityGroupMsg').textContent = '';
    api('GET', '/api/community/groups/' + id).then(function (g) {
      renderCommunityGroup(g);
      $('communityGroupModal').classList.remove('hidden');
    }).catch(function (e) { $('communityGroupMsg').textContent = e.message; });
  }

  function closeCommunityGroup() {
    openCommunityGroupId = null;
    $('communityGroupModal').classList.add('hidden');
    loadCommunityGroups();
  }

  $('communityGroupClose').addEventListener('click', closeCommunityGroup);
  $('communityGroupModal').addEventListener('click', function (e) { if (e.target === this) closeCommunityGroup(); });

  $('communityGroupJoinBtn').addEventListener('click', function () {
    var id = openCommunityGroupId; if (!id) return;
    var joined = $('communityGroupJoinBtn').textContent === t('Quitter');
    api(joined ? 'DELETE' : 'POST', '/api/community/groups/' + id + '/join').then(function () { openCommunityGroup(id); })
      .catch(function (e) { $('communityGroupMsg').textContent = e.message; });
  });

  function sendCommunityGroupPost() {
    var id = openCommunityGroupId; var input = $('communityGroupInput');
    var body = input.value.trim(); if (!id || !body) return;
    api('POST', '/api/community/groups/' + id + '/posts', { body: body }).then(function () {
      input.value = '';
      openCommunityGroup(id);
    }).catch(function (e) { $('communityGroupMsg').textContent = e.message; });
  }
  $('communityGroupSendBtn').addEventListener('click', sendCommunityGroupPost);

  $('communityGroupDeleteBtn').addEventListener('click', function () {
    var id = openCommunityGroupId; if (!id) return;
    TMT.ui.confirm(t('Supprimer cette communauté et ses messages ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) { if (!ok) return;
    api('DELETE', '/api/community/groups/' + id).then(closeCommunityGroup)
      .catch(function (e) { $('communityGroupMsg').textContent = e.message; }); });
  });

  function closeCommunityGroupCreate() { $('communityGroupCreateModal').classList.add('hidden'); }
  $('communityGroupCreateBtn').addEventListener('click', function () {
    ['communityGroupName', 'communityGroupTopic', 'communityGroupSector', 'communityGroupPrice'].forEach(function (i) { $(i).value = ''; });
    $('communityGroupCreateMsg').textContent = '';
    $('communityGroupCreateModal').classList.remove('hidden');
  });
  $('communityGroupCreateClose').addEventListener('click', closeCommunityGroupCreate);
  $('communityGroupCreateModal').addEventListener('click', function (e) { if (e.target === this) closeCommunityGroupCreate(); });
  $('communityGroupCreateSubmit').addEventListener('click', function () {
    var price = $('communityGroupPrice').value.trim();
    api('POST', '/api/community/groups', {
      name: $('communityGroupName').value, topic: $('communityGroupTopic').value, sector: $('communityGroupSector').value,
      priceCents: price === '' ? 0 : Math.round(Number(price) * 100),
    }).then(function (g) { closeCommunityGroupCreate(); loadCommunityGroups(); openCommunityGroup(g.id); })
      .catch(function (e) { $('communityGroupCreateMsg').textContent = e.message; });
  });

  // ===================== RÉSEAU PERSONNEL PRIVÉ (page 3 de Communauté, 2 nov. 2026) =====================
  // D'après le document « Personal Network Intelligence Platform » : carnet de contacts riche, toile d'araignée (toi au centre,
  // traits entre contacts), présentations possibles, relances. Tout est visible de toi seul (server/lib/networkcrm.js).
  var net = { part: 'home', by: 'interest', graph: null, layout: null, tags: null, sel: null, selB: null, contactId: null };

  function netTagList(v) { return String(v || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 10); }
  function netAgo(iso) {
    if (!iso) return '';
    var d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    return d <= 0 ? t("Aujourd'hui") : d + ' ' + t(d > 1 ? 'jours' : 'jour');
  }
  function netColorOf(key) {
    var p = NOESIS_THEME_PALETTES.DARK_PALETTE, h = 0, s = String(key || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return p[h % p.length];
  }
  function netRow(c, extra) {
    var row = document.createElement('div');
    row.className = 'activityRow';
    row.style.cursor = 'pointer';
    var top = document.createElement('div');
    var nm = document.createElement('strong'); nm.textContent = c.name; top.appendChild(nm);
    var when = document.createElement('span'); when.className = 'meta netWhen'; when.textContent = ' ' + netAgo(c.lastTouchAt || c.createdAt); top.appendChild(when);
    row.appendChild(top);
    var sub = [c.role, c.company].filter(Boolean).join(' · ');
    if (sub) { var m = document.createElement('div'); m.className = 'meta'; m.textContent = sub; row.appendChild(m); }
    if (extra) { var x = document.createElement('div'); x.className = 'meta'; x.textContent = extra; row.appendChild(x); }
    var tags = (c.interests || []).slice(0, 3);
    if (tags.length) {
      var tg = document.createElement('div');
      tags.forEach(function (x2) { var s = document.createElement('span'); s.className = 'netTag'; s.textContent = x2; tg.appendChild(s); });
      row.appendChild(tg);
    }
    row.addEventListener('click', function () { openNetContact(c.id); });
    return row;
  }
  function netFill(box, list, extraOf) {
    box.innerHTML = '';
    list.forEach(function (c) { box.appendChild(netRow(c, extraOf ? extraOf(c) : '')); });
  }

  // Disposition « toile » : toi fixe au centre, les contacts s'écartent entre eux (répulsion), les liens les rapprochent,
  // et plus le lien est fort, plus le contact est près de toi.
  function netForce(nodes, edges) {
    var n = nodes.length, idx = {}, i, j;
    nodes.forEach(function (nd, k) { idx[nd.id] = k; var a = k * 2.39996, r = 30 + 8 * Math.sqrt(k); nd.x = r * Math.cos(a); nd.y = r * Math.sin(a); nd.vx = 0; nd.vy = 0; });
    var iters = n > 200 ? 60 : 220;
    for (var it = 0; it < iters; it++) {
      for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
        var dx = nodes[i].x - nodes[j].x, dy = nodes[i].y - nodes[j].y, d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = 1; dy = 0; d2 = 1; }
        if (d2 > 60000) continue;
        var f = 3200 / d2, d = Math.sqrt(d2);
        nodes[i].vx += dx / d * f; nodes[i].vy += dy / d * f; nodes[j].vx -= dx / d * f; nodes[j].vy -= dy / d * f;
      }
      edges.forEach(function (e) {
        var a = nodes[idx[e.a]], b = nodes[idx[e.b]]; if (!a || !b) return;
        var dx2 = b.x - a.x, dy2 = b.y - a.y, d3 = Math.sqrt(dx2 * dx2 + dy2 * dy2) || 1, k = (d3 - 70) * 0.03;
        a.vx += dx2 / d3 * k; a.vy += dy2 / d3 * k; b.vx -= dx2 / d3 * k; b.vy -= dy2 / d3 * k;
      });
      nodes.forEach(function (nd) {
        var dr = Math.sqrt(nd.x * nd.x + nd.y * nd.y) || 1, target = 200 - (nd.strength || 3) * 24, k2 = (dr - target) * 0.03;
        nd.vx -= nd.x / dr * k2; nd.vy -= nd.y / dr * k2;
        nd.x += Math.max(-8, Math.min(8, nd.vx)); nd.y += Math.max(-8, Math.min(8, nd.vy)); nd.vx *= 0.55; nd.vy *= 0.55;
      });
    }
  }

  function netKey(nd) {
    if (net.by === 'strength') return 's' + nd.strength;
    if (net.by === 'company') return nd.company || '';
    return (nd.interests && nd.interests[0]) || '';
  }
  function netNodeFill(nd) {
    if (net.by === 'strength') return null;
    var k = netKey(nd);
    return k ? netColorOf(k.toLowerCase()) : null;
  }
  function netMatches(nd) {
    var f = net.filters || {}, low = function (a) { return (a || []).map(function (x) { return x.toLowerCase(); }); };
    if (f.interest && low(nd.interests).indexOf(f.interest.toLowerCase()) < 0) return false;
    if (f.skill && low(nd.skills).indexOf(f.skill.toLowerCase()) < 0) return false;
    if (f.city && (nd.city || nd.workCity || '').toLowerCase() !== f.city.toLowerCase()) return false;
    if (f.strength && nd.strength < Number(f.strength)) return false;
    if (f.idle && (Date.now() - new Date(nd.lastTouchAt || nd.createdAt || Date.now()).getTime()) / 86400000 < Number(f.idle)) return false;
    return true;
  }
  function netPath(a, b) {
    var adj = {}; net.graph.edges.forEach(function (e) { (adj[e.a] = adj[e.a] || []).push(e.b); (adj[e.b] = adj[e.b] || []).push(e.a); });
    var prev = {}, q = [a]; prev[a] = null;
    while (q.length) {
      var cur = q.shift(); if (cur === b) break;
      (adj[cur] || []).forEach(function (nx) { if (!(nx in prev)) { prev[nx] = cur; q.push(nx); } });
    }
    if (!(b in prev)) return null;
    var path = []; for (var c = b; c !== null; c = prev[c]) path.unshift(c);
    return path;
  }

  // Dessine une toile dans un svg ; mini = aperçu sans noms ni interaction.
  function drawNetGraph(svg, mini) {
    svg.innerHTML = '';
    var g = net.graph;
    if (!g || !g.nodes.length) return;
    var byId = {}; g.nodes.forEach(function (nd) { byId[nd.id] = nd; });
    var x0 = -30, x1 = 30, y0 = -30, y1 = 30;
    g.nodes.forEach(function (nd) { x0 = Math.min(x0, nd.x); x1 = Math.max(x1, nd.x); y0 = Math.min(y0, nd.y); y1 = Math.max(y1, nd.y); });
    var pad = mini ? 10 : 34, w = x1 - x0 + 2 * pad, h = y1 - y0 + 2 * pad;
    svg.setAttribute('viewBox', (x0 - pad) + ' ' + (y0 - pad) + ' ' + w + ' ' + h);
    if (!mini) svg.style.setProperty('--netfs', (13 * w / Math.max(1, svg.getBoundingClientRect().width || w)) + 'px');
    var gl = svgEl('g', {}, svg), gn = svgEl('g', {}, svg);
    var path = net.sel && net.selB ? netPath(net.sel, net.selB) : null;
    var onPath = {}; (path || []).forEach(function (id, i) { if (i) onPath[path[i - 1] + '_' + id] = onPath[id + '_' + path[i - 1]] = true; });
    var near = {}; if (net.sel) g.edges.forEach(function (e) { if (e.a === net.sel) near[e.b] = true; if (e.b === net.sel) near[e.a] = true; });
    g.nodes.forEach(function (nd) {
      svgEl('line', { class: 'netLink netSpoke', x1: 0, y1: 0, x2: nd.x, y2: nd.y, style: 'opacity:' + (mini ? 0.25 : (net.sel ? 0.1 : 0.2)) }, gl);
    });
    g.edges.forEach(function (e) {
      var a = byId[e.a], b = byId[e.b]; if (!a || !b) return;
      var hit = net.sel && !net.selB ? (e.a === net.sel || e.b === net.sel) : !!onPath[e.a + '_' + e.b];
      var ln = svgEl('line', { class: 'netLink' + (hit ? ' on' : ''), x1: a.x, y1: a.y, x2: b.x, y2: b.y }, gl);
      if (!hit) ln.style.opacity = net.sel ? 0.12 : (mini ? 0.5 : 0.4);
    });
    var r0 = mini ? 4 : 9;
    g.nodes.forEach(function (nd) {
      var fill = netNodeFill(nd), n = svgEl('g', { class: 'netNode' + (nd.id === net.sel || nd.id === net.selB ? ' sel' : '') }, gn);
      var dim = !mini && (!netMatches(nd) || (net.sel && nd.id !== net.sel && nd.id !== net.selB && !near[nd.id] && !(path && path.indexOf(nd.id) > -1)));
      if (dim) n.classList.add('dim');
      var r = mini ? 3 + (nd.degree > 3 ? 1.5 : 0) : r0 + Math.min(4, (nd.degree || 0) * 0.6);
      if (!mini) svgEl('circle', { cx: nd.x, cy: nd.y, r: r, style: 'fill: var(--bg)' }, n);
      var dot = svgEl('circle', { class: 'netDot', cx: nd.x, cy: nd.y, r: r }, n);
      if (fill) { dot.style.fill = fill; dot.style.fillOpacity = 0.85; dot.style.stroke = fill; }
      else { dot.style.fillOpacity = 1; dot.style.fill = 'rgba(156,140,200,' + (0.18 + 0.16 * (nd.strength || 3)) + ')'; }
      if (!mini) {
        svgEl('circle', { cx: nd.x, cy: nd.y, r: Math.max(r, 22), fill: 'transparent' }, n);
        if (g.nodes.length <= 14 || nd.id === net.sel || nd.id === net.selB || (net.sel && near[nd.id])) svgEl('text', { class: 'netName', x: nd.x, y: nd.y + r + 15 }, n).textContent = nd.name.split(' ')[0];
        n.addEventListener('click', function () { netPick(nd.id); });
      }
    });
    var me = svgEl('g', { class: 'netCenter' }, gn);
    netDot(me, 0, 0, mini ? 8 : 20);
    if (!mini) svgEl('text', { class: 'netCount', x: 0, y: 0 }, me).textContent = t('Vous');
  }

  function netPick(id) {
    if (net.sel === null || id === net.sel) net.sel = net.sel === id ? null : id;
    else if (net.selB === id) net.selB = null;
    else if (net.selB === null) net.selB = id;
    else { net.sel = id; net.selB = null; }
    if (net.sel === null) net.selB = null;
    drawNetGraph($('netCrmGraph'), false);
    var pick = $('netCrmPick'), byId = {};
    net.graph.nodes.forEach(function (nd) { byId[nd.id] = nd; });
    pick.innerHTML = '';
    if (net.sel === null) { pick.textContent = t('Touchez un contact : ses liens s\'allument. Touchez-en un second pour voir le chemin entre eux.'); return; }
    var a = byId[net.sel];
    var friends = net.graph.edges.filter(function (e) { return e.a === a.id || e.b === a.id; }).map(function (e) { return byId[e.a === a.id ? e.b : e.a].name; });
    if (net.selB !== null) {
      var path = netPath(net.sel, net.selB);
      var line = document.createElement('div');
      line.textContent = path ? t('Chemin') + ' : ' + path.map(function (p) { return byId[p].name; }).join(' → ') : t('Aucun chemin entre eux dans votre réseau.');
      pick.appendChild(line);
    } else {
      var l2 = document.createElement('div');
      l2.textContent = friends.length ? t('Connaît') + ' : ' + friends.join(', ') : t('Aucun lien avec un autre contact.');
      pick.appendChild(l2);
    }
    pick.appendChild(netRow(a));
  }

  function loadNetGraph() {
    return api('GET', '/api/network/graph').then(function (g) {
      net.graph = g;
      netForce(g.nodes, g.edges);
      return g;
    });
  }

  function loadNetCrm() {
    if (!profile) return;
    var q = $('communitySearchInput').value.trim();
    var calls = [api('GET', '/api/network/overview'), loadNetGraph()];
    if (q) calls.push(api('GET', '/api/network/contacts?q=' + encodeURIComponent(q)));
    Promise.all(calls).then(function (r) {
      var ov = r[0], list = q ? r[2].contacts : ov.recent;
      $('netCrmListTitle').textContent = t(q ? 'Résultats' : 'Contacts récents');
      netFill($('netCrmRecent'), list);
      var empty = $('netCrmEmpty');
      empty.textContent = t(q ? 'Aucun résultat.' : "Aucun contact pour l'instant.");
      empty.classList.toggle('hidden', list.length > 0);
      $('netCrmOverviewBlock').classList.toggle('hidden', !!q || ov.contacts === 0);
      $('netStatTotal').textContent = ov.contacts;
      $('netStatStrong').textContent = ov.strong;
      $('netStatMonth').textContent = ov.addedThisMonth ? '+' + ov.addedThisMonth + ' ' + t('ce mois') : '';
      drawNetGraph($('netCrmMini'), true);
      if (net.part === 'web') showNetWeb();
      if (net.part === 'ideas') loadNetIdeas();
      if (net.part === 'globe') showNetGlobe();
    }).catch(function () { /* l'écran reste tel quel */ });
  }

  function fillNetSelect(sel, items, label) {
    var cur = sel.value;
    sel.innerHTML = '';
    var o0 = document.createElement('option'); o0.value = ''; o0.textContent = label; sel.appendChild(o0);
    items.forEach(function (x) { var o = document.createElement('option'); o.value = x.tag || x; o.textContent = (x.tag || x) + (x.count ? ' (' + x.count + ')' : ''); sel.appendChild(o); });
    sel.value = cur;
  }
  function showNetWeb() {
    if (!net.filters) net.filters = {};
    api('GET', '/api/network/tags').then(function (tg) {
      fillNetSelect($('netFInterest'), tg.interests, t('Intérêt'));
      fillNetSelect($('netFSkill'), tg.skills, t('Compétence'));
      fillNetSelect($('netFCity'), tg.cities, t('Ville'));
    }).catch(function () { /* filtres non remplis */ });
    drawNetGraph($('netCrmGraph'), false);
    if (!net.graph || !net.graph.nodes.length) $('netCrmPick').textContent = t("Aucun contact pour l'instant.");
    else if (net.sel === null) $('netCrmPick').textContent = t("Touchez un contact : ses liens s'allument. Touchez-en un second pour voir le chemin entre eux.");
  }
  [['netFInterest', 'interest'], ['netFSkill', 'skill'], ['netFCity', 'city'], ['netFStrength', 'strength'], ['netFIdle', 'idle']].forEach(function (p) {
    $(p[0]).addEventListener('change', function () { net.filters = net.filters || {}; net.filters[p[1]] = $(p[0]).value; drawNetGraph($('netCrmGraph'), false); });
  });
  Array.prototype.forEach.call($('netCrmBy').querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () {
      net.by = b.getAttribute('data-by');
      Array.prototype.forEach.call($('netCrmBy').querySelectorAll('button'), function (x) { x.classList.toggle('active', x === b); });
      drawNetGraph($('netCrmGraph'), false);
    });
  });

  // ----- Globe : un seul point par contact (ville d'habitation, sinon ville de travail). Fond de page ; on tourne et on pince.
  // De loin : des villes (regroupées si proches). De près (zoom >= GLOBE_PEOPLE) : les personnes, avec leur nom. Les liens entre villes restent tracés. -----
  var GLOBE_PEOPLE = 8, GLOBE_MAXZ = 60;
  var globe = { lon: -40, lat: 25, zoom: 1, selCl: null, selP: null, pins: [], clusters: [], unplaced: 0, moved: false, centered: false, W: 360, H: 440, GR: 150, tween: null };
  var RAD = Math.PI / 180;
  function globeSize() {
    var svg = $('netGlobe'), w = svg.clientWidth || 360, h = svg.clientHeight || 440;
    globe.W = w; globe.H = h; globe.GR = Math.min(w, h) * 0.42;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  }
  function globeProject(lon, lat) {
    var l = (lon - globe.lon) * RAD, p = lat * RAD, p0 = globe.lat * RAD, R = globe.GR * globe.zoom;
    var x = Math.cos(p) * Math.sin(l), y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l);
    var z = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l);
    return { x: globe.W / 2 + x * R, y: globe.H / 2 - y * R, vis: z > 0, ux: x, uy: y };
  }
  function globeLine(pts, cls, svg) {
    var d = '', pen = false;
    pts.forEach(function (q) {
      var p = globeProject(q[0], q[1]);
      if (!p.vis) { pen = false; return; }
      d += (pen ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); pen = true;
    });
    if (d) svgEl('path', { class: cls, d: d }, svg);
  }
  // Continents pleins : chaque contour est découpé à l'horizon (points visibles seulement), et le bord est refermé le long du cercle du globe.
  function globeView(lon, lat) {
    var l = (lon - globe.lon) * RAD, p = lat * RAD, p0 = globe.lat * RAD;
    return { x: Math.cos(p) * Math.sin(l), y: Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l), z: Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l) };
  }
  // Découpe un contour (points {x, y, z} en repère de la vue) à l'horizon z = 0. Chaque morceau visible va d'une entrée à une sortie ;
  // on referme le long du cercle du globe vers la PROCHAINE entrée dans le sens du contour (ccw : sens trigonométrique).
  function globeClip(ring, ccw) {
    var N = ring.length, TAU = 2 * Math.PI, vis = ring.map(function (r) { return r.z > 0; }), start = -1, i, k;
    for (i = 0; i < N; i++) if (vis[i] && !vis[(i + N - 1) % N]) { start = i; break; }
    if (start < 0) return vis[0] ? [ring.map(function (r) { return [r.x, r.y]; })] : [];
    var cross = function (A, B) {
      var t = A.z / (A.z - B.z), ix = A.x + (B.x - A.x) * t, iy = A.y + (B.y - A.y) * t, m = Math.sqrt(ix * ix + iy * iy) || 1;
      return { x: ix / m, y: iy / m, ang: Math.atan2(iy, ix) };
    };
    var mod = function (v) { return ((v % TAU) + TAU) % TAU; };
    var e0 = cross(ring[(start + N - 1) % N], ring[start]), runs = [], cur = { enter: e0.ang, pts: [[e0.x, e0.y]] };
    for (k = 0; k < N; k++) {
      i = (start + k) % N;
      var j = (i + 1) % N;
      if (vis[i]) cur.pts.push([ring[i].x, ring[i].y]);
      if (vis[i] && !vis[j]) { var ex = cross(ring[i], ring[j]); cur.pts.push([ex.x, ex.y]); cur.exit = ex.ang; runs.push(cur); cur = null; }
      else if (!vis[i] && vis[j] && k < N - 1) { var en = cross(ring[i], ring[j]); cur = { enter: en.ang, pts: [[en.x, en.y]] }; }
    }
    var dir = ccw ? 1 : -1;
    runs.forEach(function (r) {
      var best = 0, bd = 1e9;
      runs.forEach(function (q, qi) { var dd = dir > 0 ? mod(q.enter - r.exit) : mod(r.exit - q.enter); if (dd < bd) { bd = dd; best = qi; } });
      r.next = best; r.gap = bd;
    });
    var seen = {}, loops = [];
    runs.forEach(function (r0, ri) {
      if (seen[ri]) return;
      var loop = [], idx = ri;
      while (!seen[idx]) {
        seen[idx] = true;
        var r = runs[idx];
        r.pts.forEach(function (q) { loop.push(q); });
        var steps = Math.max(1, Math.ceil(r.gap / 0.1));
        for (k = 1; k < steps; k++) { var an = r.exit + dir * r.gap * k / steps; loop.push([Math.cos(an), Math.sin(an)]); }
        idx = r.next;
      }
      loops.push(loop);
    });
    return loops;
  }
  function globeLand(svg) {
    var R = globe.GR * globe.zoom, cx = globe.W / 2, cy = globe.H / 2, step = globe.zoom > 6 ? 1 : (globe.zoom > 2 ? 2 : 3), d = '';
    var pt = function (x, y) { return (cx + x * R).toFixed(1) + ' ' + (cy - y * R).toFixed(1); };
    TMT.geo.land.forEach(function (poly) {
      var ring = [], i, k;
      for (i = 0; i < poly.length; i++) {
        var A = poly[i], B = poly[(i + 1) % poly.length], n = Math.max(1, Math.ceil(Math.max(Math.abs(B[0] - A[0]), Math.abs(B[1] - A[1])) / step));
        for (k = 0; k < n; k++) ring.push(globeView(A[0] + (B[0] - A[0]) * k / n, A[1] + (B[1] - A[1]) * k / n));
      }
      var area = 0; for (i = 0; i < poly.length; i++) { var P = poly[i], Q = poly[(i + 1) % poly.length]; area += P[0] * Q[1] - Q[0] * P[1]; }
      var ccw = area > 0, first = -1;
      for (i = 0; i < ring.length; i++) if (ring[i].z > 0) { first = i; break; }
      if (first < 0) {
        // Rien de visible : le globe est entièrement dans le contour seulement si le centre de la vue y est.
        var c = false, lo0 = globe.lon, la0 = globe.lat;
        for (i = 0, k = poly.length - 1; i < poly.length; k = i++) if ((poly[i][1] > la0) !== (poly[k][1] > la0) && lo0 < (poly[k][0] - poly[i][0]) * (la0 - poly[i][1]) / (poly[k][1] - poly[i][1]) + poly[i][0]) c = !c;
        if (c) d += 'M' + pt(1, 0) + 'A' + R.toFixed(1) + ' ' + R.toFixed(1) + ' 0 1 0 ' + pt(-1, 0) + 'A' + R.toFixed(1) + ' ' + R.toFixed(1) + ' 0 1 0 ' + pt(1, 0) + 'Z';
        return;
      }
      globeClip(ring, ccw).forEach(function (loop) {
        d += loop.map(function (q, j) { return (j ? 'L' : 'M') + pt(q[0], q[1]); }).join('') + 'Z';
      });
    });
    svgEl('path', { class: 'gLand', d: d }, svg);
  }
  // Arc de grand cercle entre deux points géographiques ; o1 et o2 (décalages en pixels) glissent d'un bout à l'autre pour atteindre le point d'une personne.
  function globeArc(a, b, o1, o2, cls, op, sw, svg) {
    var A = [Math.cos(a.lat * RAD) * Math.cos(a.lon * RAD), Math.cos(a.lat * RAD) * Math.sin(a.lon * RAD), Math.sin(a.lat * RAD)];
    var B = [Math.cos(b.lat * RAD) * Math.cos(b.lon * RAD), Math.cos(b.lat * RAD) * Math.sin(b.lon * RAD), Math.sin(b.lat * RAD)];
    var dot = Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])), om = Math.acos(dot), d = '', pen = false, N = om < 1e-4 ? 1 : 16;
    for (var i = 0; i <= N; i++) {
      var f = i / N, s0 = om < 1e-4 ? 1 - f : Math.sin((1 - f) * om) / Math.sin(om), s1 = om < 1e-4 ? f : Math.sin(f * om) / Math.sin(om);
      var x = s0 * A[0] + s1 * B[0], y = s0 * A[1] + s1 * B[1], z = s0 * A[2] + s1 * B[2];
      var p = globeProject(Math.atan2(y, x) / RAD, Math.asin(z) / RAD);
      if (!p.vis) { pen = false; continue; }
      d += (pen ? 'L' : 'M') + (p.x + o1.x * (1 - f) + o2.x * f).toFixed(1) + ' ' + (p.y + o1.y * (1 - f) + o2.y * f).toFixed(1); pen = true;
    }
    if (d) { var ln = svgEl('path', { class: cls, d: d }, svg); ln.style.opacity = op; if (sw) ln.style.strokeWidth = sw; }
  }
  function globePins() {
    var g = net.graph, map = {};
    globe.pins = []; globe.unplaced = 0;
    if (!g) return;
    g.nodes.forEach(function (nd) {
      var loc = TMT.geo.find(nd.city) || TMT.geo.find(nd.workCity);
      if (!loc) { nd.geo = null; globe.unplaced++; return; }
      nd.geo = loc;
      var pin = map[loc.key];
      if (!pin) { pin = map[loc.key] = { key: loc.key, label: loc.label, lat: loc.lat, lon: loc.lon, nodes: [] }; globe.pins.push(pin); }
      pin.nodes.push(nd);
    });
    globe.pins.forEach(function (p) { p.label = (p.nodes[0].city && TMT.geo.find(p.nodes[0].city) ? p.nodes[0].city : p.nodes[0].workCity); });
    if (!globe.centered && globe.pins.length) {
      var sx = 0, sy = 0, sz = 0;
      globe.pins.forEach(function (p) { var w = p.nodes.length; sx += w * Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD); sy += w * Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD); sz += w * Math.sin(p.lat * RAD); });
      globe.lon = Math.atan2(sy, sx) / RAD; globe.lat = Math.max(-60, Math.min(60, Math.atan2(sz, Math.sqrt(sx * sx + sy * sy)) / RAD));
      globe.centered = true;
    }
  }
  // Regroupe les villes qui se touchent à l'écran (moins de 20 px) : de loin une bulle, de près elles se séparent.
  function globeCluster() {
    var list = globe.pins.map(function (p) { return { p: p, q: globeProject(p.lon, p.lat) }; }).filter(function (e) { return e.q.vis; });
    list.sort(function (a, b) { return b.p.nodes.length - a.p.nodes.length; });
    var cls = [];
    list.forEach(function (e) {
      var hit = null;
      cls.forEach(function (c) { if (!hit && Math.hypot(c.x - e.q.x, c.y - e.q.y) < 20) hit = c; });
      if (!hit) { hit = { id: e.p.key, label: e.p.label, lat: e.p.lat, lon: e.p.lon, x: e.q.x, y: e.q.y, nodes: [], places: 0 }; cls.push(hit); }
      hit.nodes = hit.nodes.concat(e.p.nodes); hit.places++;
    });
    cls.forEach(function (c) { c.nodes.forEach(function (nd) { nd.cl = c; }); });
    globe.clusters = cls;
  }
  // Places des personnes d'une ville : une personne au centre, puis des anneaux de 6, 12, 18... également espacés (on ne vise pas leur maison).
  function globeRings(n) {
    var out = [], i, rings = 1;
    while (n > 1 + 3 * rings * (rings + 1)) rings++;
    var S = Math.max(44, Math.min(62, (globe.W - 90) / (2 * rings)));
    if (n === 1) return [{ x: 0, y: 0 }];
    if (n <= 6) { var rr = S / (2 * Math.sin(Math.PI / n)); for (i = 0; i < n; i++) out.push({ x: rr * Math.cos(2 * Math.PI * i / n - Math.PI / 2), y: rr * Math.sin(2 * Math.PI * i / n - Math.PI / 2) }); return out; }
    out.push({ x: 0, y: 0 });
    var left = n - 1, k = 1;
    while (left > 0) {
      var cnt = Math.min(left, 6 * k), rad = cnt < 2 ? k * S : Math.max(k * S, S / (2 * Math.sin(Math.PI / cnt)));
      for (i = 0; i < cnt; i++) out.push({ x: rad * Math.cos(2 * Math.PI * i / cnt + k * 0.5 - Math.PI / 2), y: rad * Math.sin(2 * Math.PI * i / cnt + k * 0.5 - Math.PI / 2) });
      left -= cnt; k++;
    }
    return out;
  }
  function globeFirst(nd) { return (nd.name || '').split(' ')[0]; }
  function drawGlobe() {
    var svg = $('netGlobe'); svg.innerHTML = '';
    globeSize();
    var R = globe.GR * globe.zoom, cx = globe.W / 2, cy = globe.H / 2;
    svgEl('circle', { class: 'gOcean', cx: cx, cy: cy, r: R }, svg);
    var lat, lon, pts, step = globe.zoom > 6 ? 2 : 6;
    for (lat = -60; lat <= 60; lat += 30) { pts = []; for (lon = -180; lon <= 180; lon += 6) pts.push([lon, lat]); globeLine(pts, 'gGrat', svg); }
    for (lon = -180; lon < 180; lon += 30) { pts = []; for (lat = -90; lat <= 90; lat += step * 3) pts.push([lon, lat]); globeLine(pts, 'gGrat', svg); }
    globeLand(svg);
    globeCluster();
    var people = globe.zoom >= GLOBE_PEOPLE;
    // Personnes dépliées autour de leur ville (spirale), seulement pour les villes de 80 personnes ou moins.
    var shown = [];
    globe.nodes = {};
    globe.clusters.forEach(function (c) {
      c.open = people && c.nodes.length <= 80;
      var sorted = c.nodes.slice().sort(function (a, b) { return a.geo.key < b.geo.key ? -1 : (a.geo.key > b.geo.key ? 1 : a.id - b.id); }), slots = c.open ? globeRings(c.nodes.length) : null;
      sorted.forEach(function (nd, i) {
        nd.off = slots ? slots[i] : { x: 0, y: 0 }; nd.open = c.open;
        globe.nodes[nd.id] = nd;
        if (c.open) shown.push(nd);
      });
    });
    var selNode = globe.selP !== null ? globe.nodes[globe.selP] : null, near = {};
    if (selNode) net.graph.edges.forEach(function (e) { if (e.a === selNode.id) near[e.b] = true; if (e.b === selNode.id) near[e.a] = true; });
    var selCl = globe.selCl ? globe.clusters.filter(function (c) { return c.id === globe.selCl; })[0] : null;
    // Liens : entre personnes si dépliées, sinon entre villes (épaisseur = nombre de liens)
    var pairs = {};
    net.graph.edges.forEach(function (e) {
      var a = globe.nodes[e.a], b = globe.nodes[e.b];
      if (!a || !b) return;
      if (a.open || b.open) {
        var on = selNode && (e.a === selNode.id || e.b === selNode.id);
        globeArc(a.geo, b.geo, a.off, b.off, 'gLink' + (on ? ' on' : ''), selNode ? (on ? 0.95 : 0.1) : (a.cl === b.cl ? 0.45 : 0.16), on ? 2 : 1.2, svg);
      } else if (a.cl !== b.cl) {
        var k = a.cl.id < b.cl.id ? a.cl.id + '|' + b.cl.id : b.cl.id + '|' + a.cl.id;
        pairs[k] = pairs[k] || { a: a.cl, b: b.cl, n: 0 }; pairs[k].n++;
      }
    });
    Object.keys(pairs).forEach(function (k) {
      var p = pairs[k], on = selCl && (p.a === selCl || p.b === selCl), zero = { x: 0, y: 0 };
      globeArc(p.a, p.b, zero, zero, 'gLink' + (on ? ' on' : ''), selCl ? (on ? 0.9 : 0.1) : 0.3, Math.min(4, 1 + p.n * 0.4), svg);
    });
    globe.clusters.forEach(function (c) {
      var q = globeProject(c.lon, c.lat);
      if (c.open) {
        c.nodes.forEach(function (nd) {
          var x = q.x + nd.off.x, y = q.y + nd.off.y, grp = svgEl('g', { class: 'netNode' + (selNode && nd.id !== selNode.id && !near[nd.id] ? ' dim' : '') }, svg);
          var col = nd.interests && nd.interests[0] ? netColorOf(nd.interests[0].toLowerCase()) : null;
          var dot = svgEl('circle', { class: 'gPin' + (selNode && nd.id === selNode.id ? ' sel' : ''), cx: x, cy: y, r: 7 }, grp);
          if (col) dot.style.fill = col;
          svgEl('circle', { cx: x, cy: y, r: 20, fill: 'transparent' }, grp);
          svgEl('text', { class: 'gName', x: x, y: y + 20 }, grp).textContent = globeFirst(nd);
          grp.addEventListener('click', function () { if (globe.moved) return; globe.selP = globe.selP === nd.id ? null : nd.id; globe.selCl = null; drawGlobe(); fillGlobePick(); });
        });
      } else {
        var n = c.nodes.length, r = 4 + Math.min(10, Math.sqrt(n) * 1.5), grp2 = svgEl('g', {}, svg);
        svgEl('circle', { class: 'gPin' + (globe.selCl === c.id ? ' sel' : ''), cx: q.x, cy: q.y, r: r }, grp2);
        svgEl('circle', { cx: q.x, cy: q.y, r: Math.max(r, 14), fill: 'transparent' }, grp2);
        if (n > 1) svgEl('text', { class: 'gCount', x: q.x, y: q.y + 3 }, grp2).textContent = n;
        if (globe.zoom >= 1.6 || globe.selCl === c.id) svgEl('text', { class: 'gName', x: q.x, y: q.y - r - 5 }, grp2).textContent = c.label;
        grp2.addEventListener('click', function () { if (!globe.moved) globeEnter(c); });
      }
    });
  }
  // Toucher une ville : on s'y rapproche (et sa liste s'affiche en dessous).
  function globeEnter(c) {
    globe.selCl = c.id; globe.selP = null;
    globeTween(c.lon, c.lat, Math.min(GLOBE_MAXZ, Math.max(globe.zoom * 2.6, 2.5)));
    fillGlobePick();
  }
  // Un pincement pendant le déplacement l'arrête là où il doit finir (ville au centre).
  function globeStopTween() {
    if (!globe.tween) return;
    cancelAnimationFrame(globe.tween.id); globe.lon = globe.tween.lon; globe.lat = globe.tween.lat; globe.zoom = Math.max(globe.zoom, globe.tween.z * 0.9); globe.tween = null;
  }
  function globeTween(lon, lat, zoom) {
    var from = { lon: globe.lon, lat: globe.lat, z: globe.zoom }, n = 0, N = 12;
    globeStopTween();
    var dl = ((lon - from.lon + 540) % 360) - 180;
    (function step() {
      n++; var f = 1 - Math.pow(1 - n / N, 3);
      globe.lon = from.lon + dl * f; globe.lat = from.lat + (lat - from.lat) * f; globe.zoom = from.z * Math.pow(zoom / from.z, f);
      drawGlobe();
      if (n < N) globe.tween = { id: requestAnimationFrame(step), lon: lon, lat: lat, z: zoom }; else { globe.tween = null; }
    })();
  }
  function fillGlobePick() {
    var box = $('netGlobePick'); box.innerHTML = '';
    var cl = globe.selCl ? globe.clusters.filter(function (c) { return c.id === globe.selCl; })[0] : null;
    var person = globe.selP !== null ? globe.nodes[globe.selP] : null;
    if (person) {
      var friends = net.graph.edges.filter(function (e) { return e.a === person.id || e.b === person.id; }).map(function (e) { var o = globe.nodes[e.a === person.id ? e.b : e.a]; return o ? o.name : null; }).filter(Boolean);
      var l = document.createElement('div'); l.className = 'meta'; l.textContent = friends.length ? t('Connaît') + ' : ' + friends.join(', ') : t('Aucun lien avec un autre contact.'); box.appendChild(l);
      box.appendChild(netRow(person));
    } else if (cl) {
      var h = document.createElement('p'); h.className = 'cmpBlockTitle'; h.textContent = cl.label + ' · ' + cl.nodes.length; box.appendChild(h);
      cl.nodes.slice(0, 20).forEach(function (nd) { box.appendChild(netRow(nd)); });
    } else if (!globe.pins.length) box.textContent = t("Aucun contact pour l'instant.");
    else box.textContent = t('Pincez pour zoomer, glissez pour tourner. Touchez un point.');
    if (globe.unplaced) { var u = document.createElement('div'); u.className = 'meta'; u.textContent = globe.unplaced + ' ' + t('sans ville reconnue'); box.appendChild(u); }
  }
  function showNetGlobe() { globePins(); drawGlobe(); fillGlobePick(); }
  function globeZoom(f) { globeStopTween(); globe.zoom = Math.max(0.8, Math.min(GLOBE_MAXZ, globe.zoom * f)); drawGlobe(); }
  (function () {
    var svg = $('netGlobe'), ptrs = {}, pinch = 0, start = null;
    svg.addEventListener('pointerdown', function (e) {
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; start = { x: e.clientX, y: e.clientY }; globe.moved = false;
      if (Object.keys(ptrs).length === 2) { var k = Object.keys(ptrs); pinch = Math.hypot(ptrs[k[0]].x - ptrs[k[1]].x, ptrs[k[0]].y - ptrs[k[1]].y); }
    });
    svg.addEventListener('pointermove', function (e) {
      var p = ptrs[e.pointerId]; if (!p) return;
      var keys = Object.keys(ptrs);
      if (keys.length === 2) {
        ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
        var d = Math.hypot(ptrs[keys[0]].x - ptrs[keys[1]].x, ptrs[keys[0]].y - ptrs[keys[1]].y);
        if (pinch) globeZoom(d / pinch);
        pinch = d; globe.moved = true; return;
      }
      if (!globe.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      globe.moved = true;
      var k2 = 57.3 / (globe.GR * globe.zoom);
      globe.lon -= (e.clientX - p.x) * k2;
      globe.lat = Math.max(-85, Math.min(85, globe.lat + (e.clientY - p.y) * k2));
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; drawGlobe();
    });
    function up(e) {
      var wasTap = ptrs[e.pointerId] && !globe.moved && e.type === 'pointerup' && (e.target === svg || (e.target.classList && (e.target.classList.contains('gOcean') || e.target.classList.contains('gLand'))));
      delete ptrs[e.pointerId]; pinch = 0;
      if (wasTap && (globe.selCl || globe.selP !== null)) { globe.selCl = null; globe.selP = null; drawGlobe(); fillGlobePick(); }
      setTimeout(function () { globe.moved = false; }, 0);
    }
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up); svg.addEventListener('pointerleave', up);
    svg.addEventListener('wheel', function (e) { e.preventDefault(); globeZoom(e.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
  })();

  function loadNetIdeas() {
    api('GET', '/api/network/insights').then(function (d) {
      var intros = $('netIdeaIntros'); intros.innerHTML = '';
      d.intros.forEach(function (p) {
        var row = document.createElement('div'); row.className = 'activityRow'; row.style.cursor = 'pointer';
        var s = document.createElement('strong'); s.textContent = p.a.name + ' ↔ ' + p.b.name; row.appendChild(s);
        var why = [];
        if (p.via && p.via.length) why.push(t('Connaissent') + ' ' + p.via.map(function (v) { return v.name; }).join(', '));
        if (p.shared && p.shared.length) why.push(t('En commun') + ' : ' + p.shared.join(', '));
        var m = document.createElement('div'); m.className = 'meta'; m.textContent = why.join(' · '); row.appendChild(m);
        row.addEventListener('click', function () { openNetContact(p.a.id); });
        intros.appendChild(row);
      });
      netFill($('netIdeaFollow'), d.followUps.map(function (f) { return Object.assign({}, f.contact, { _why: f.reason === 'echeance' ? t('Relance prévue') : t('Sans contact depuis') + ' ' + f.sinceDays + ' ' + t('jours') }); }), function (c) { return c._why; });
      var br = $('netIdeaBridges'); br.innerHTML = '';
      d.bridges.forEach(function (b) {
        var row = document.createElement('div'); row.className = 'activityRow'; row.style.cursor = 'pointer';
        var s = document.createElement('strong'); s.textContent = b.name; row.appendChild(s);
        var m = document.createElement('div'); m.className = 'meta'; m.textContent = b.degree + ' ' + t('liens'); row.appendChild(m);
        row.addEventListener('click', function () { openNetContact(b.id); });
        br.appendChild(row);
      });
      netFill($('netIdeaUnder'), d.underConnected);
      [['netIdeaIntros', d.intros], ['netIdeaFollow', d.followUps], ['netIdeaBridges', d.bridges], ['netIdeaUnder', d.underConnected]].forEach(function (p) {
        $(p[0]).parentNode.classList.toggle('hidden', !p[1].length);
      });
      $('netIdeasEmpty').classList.toggle('hidden', !!(d.intros.length || d.followUps.length || d.bridges.length || d.underConnected.length));
    }).catch(function () { /* page inchangée */ });
  }

  function setNetPart(part) {
    net.part = part;
    Array.prototype.forEach.call($('netCrmSeg').querySelectorAll('button'), function (b) { b.classList.toggle('active', b.getAttribute('data-part') === part); });
    $('netCrmHome').classList.toggle('hidden', part !== 'home');
    $('netCrmWeb').classList.toggle('hidden', part !== 'web');
    $('netCrmIdeas').classList.toggle('hidden', part !== 'ideas');
    $('netCrmGlobe').classList.toggle('hidden', part !== 'globe');
    if (part === 'globe') { if (net.graph) showNetGlobe(); else loadNetGraph().then(showNetGlobe); }
    if (part === 'web') showNetWeb();
    if (part === 'ideas') loadNetIdeas();
  }
  Array.prototype.forEach.call($('netCrmSeg').querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () { setNetPart(b.getAttribute('data-part')); });
  });
  $('netCrmSeeWeb').addEventListener('click', function () { setNetPart('web'); });

  // Mode événement : le nom de l'événement est repris dans « Rencontré à » de chaque nouveau contact.
  $('netEventMode').addEventListener('change', function () {
    $('netEventName').classList.toggle('hidden', !$('netEventMode').checked);
    if (!$('netEventMode').checked) $('netEventName').value = '';
  });

  // ----- Fiche d'un contact (création et modification) -----
  function netcStrengthSet(s) {
    Array.prototype.forEach.call($('netcStrength').querySelectorAll('button'), function (b) { b.classList.toggle('active', Number(b.getAttribute('data-s')) === s); });
  }
  function netcStrengthGet() {
    var on = $('netcStrength').querySelector('button.active');
    return on ? Number(on.getAttribute('data-s')) : 3;
  }
  Array.prototype.forEach.call($('netcStrength').querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () { netcStrengthSet(Number(b.getAttribute('data-s'))); });
  });
  function netcFill(c) {
    $('netcName').value = c ? c.name : '';
    $('netcCompany').value = c ? c.company : '';
    $('netcRole').value = c ? c.role : '';
    $('netcMet').value = c ? c.whereMet : ($('netEventMode').checked ? $('netEventName').value.trim() : '');
    $('netcCity').value = c ? c.city : '';
    $('netcWork').value = c ? (c.workCity || '') : '';
    $('netcInterests').value = c ? c.interests.join(', ') : '';
    $('netcSkills').value = c ? c.skills.join(', ') : '';
    $('netcFollow').value = c && c.followUpAt ? c.followUpAt.slice(0, 10) : '';
    netcStrengthSet(c ? c.strength : 3);
    $('netcTitle').textContent = c ? c.name : t('Nouveau contact');
    $('netcExtra').classList.toggle('hidden', !c);
    $('netcMsg').textContent = '';
  }
  function netcRenderExtra(c) {
    var conn = $('netcConn'); conn.innerHTML = '';
    c.connections.forEach(function (o) {
      var row = document.createElement('div'); row.className = 'netConnRow';
      var nm = document.createElement('span'); nm.textContent = o.name; row.appendChild(nm);
      row.appendChild(TMT.ui.removeBtn(function () {
        TMT.ui.confirm(t('Retirer cette connexion ?'), { ok: t('Retirer'), danger: true }).then(function (ok) {
          if (!ok) return;
          api('PUT', '/api/network/edges', { a: c.id, b: o.id, linked: false }).then(function () { openNetContact(c.id); });
        });
      }, t('Retirer')));
      conn.appendChild(row);
    });
    var sel = $('netcConnAdd');
    sel.innerHTML = '';
    var o0 = document.createElement('option'); o0.value = ''; o0.textContent = t('Ajouter une connexion'); sel.appendChild(o0);
    var linked = {}; c.connections.forEach(function (o) { linked[o.id] = true; });
    (net.graph ? net.graph.nodes : []).forEach(function (nd) {
      if (nd.id === c.id || linked[nd.id]) return;
      var o = document.createElement('option'); o.value = nd.id; o.textContent = nd.name; sel.appendChild(o);
    });
    var notes = $('netcNotes'); notes.innerHTML = '';
    c.notes.forEach(function (nt) {
      var box = document.createElement('div'); box.className = 'discussionMsg mine';
      var top = document.createElement('div'); top.className = 'discussionMsgTop';
      var when = document.createElement('span'); when.className = 'meta';
      var d = new Date(nt.createdAt);
      when.textContent = d.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
      top.appendChild(when);
      top.appendChild(TMT.ui.removeBtn(function () {
        TMT.ui.confirm(t('Supprimer cette note ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) {
          if (!ok) return;
          api('DELETE', '/api/network/notes/' + nt.id).then(function () { openNetContact(c.id); });
        });
      }, t('Supprimer')));
      var body = document.createElement('div'); body.className = 'discussionMsgBody'; body.textContent = nt.body;
      box.appendChild(top); box.appendChild(body); notes.appendChild(box);
    });
  }
  function openNetContact(id) {
    $('netcMsg').textContent = '';
    if (!id) { net.contactId = null; netcFill(null); netcIdle(true); $('netContactModal').classList.remove('hidden'); return; }
    api('GET', '/api/network/contacts/' + id).then(function (c) {
      net.contactId = c.id;
      netcFill(c);
      netcRenderExtra(c);
      netcIdle(true); $('netContactModal').classList.remove('hidden');
    }).catch(function (e) { $('netcMsg').textContent = e.message; });
  }
  function closeNetContact() { $('netContactModal').classList.add('hidden'); loadNetCrm(); }
  function tryCloseNetContact() { TMT.ui.fermerAvecConfirmation(closeNetContact, function () { return !$('netcSave').disabled; }); } // « Quitter sans enregistrer ? » si un champ a changé
  $('netContactClose').addEventListener('click', tryCloseNetContact);
  $('netContactModal').addEventListener('click', function (e) { if (e.target === this) tryCloseNetContact(); });
  $('netCrmAddBtn').addEventListener('click', function () { openNetContact(0); });
  TMT.ui.dockEnregistrer($('netcSave'), $('netContactModal')); // R50 : Enregistrer décollé, à la place de la barre des volets
  function netcIdle(on) { $('netcSave').disabled = on; $('netcSave').classList.toggle('cmpBtnInactif', on); } // R35 : gris tant que rien n'a changé, violet dès qu'on modifie un champ
  ['input', 'change'].forEach(function (ev) { $('netContactModal').addEventListener(ev, function () { netcIdle(false); }); });
  $('netcStrength').addEventListener('click', function () { netcIdle(false); });
  $('netcSave').addEventListener('click', function () {
    var body = {
      name: $('netcName').value, company: $('netcCompany').value, role: $('netcRole').value, whereMet: $('netcMet').value, city: $('netcCity').value, workCity: $('netcWork').value,
      interests: netTagList($('netcInterests').value), skills: netTagList($('netcSkills').value), strength: netcStrengthGet(),
      followUpAt: $('netcFollow').value ? new Date($('netcFollow').value + 'T12:00:00').toISOString() : null,
    };
    var p = net.contactId ? api('PUT', '/api/network/contacts/' + net.contactId, body) : api('POST', '/api/network/contacts', body);
    p.then(function (c) { return loadNetGraph().then(function () { openNetContact(c.id); }); })
      .catch(function (e) { $('netcMsg').textContent = e.message; });
  });
  $('netcConnAdd').addEventListener('change', function () {
    var other = Number($('netcConnAdd').value); if (!other || !net.contactId) return;
    api('PUT', '/api/network/edges', { a: net.contactId, b: other, linked: true }).then(function () { openNetContact(net.contactId); })
      .catch(function (e) { $('netcMsg').textContent = e.message; });
  });
  $('netcNoteSend').addEventListener('click', function () {
    var input = $('netcNoteInput'), body = input.value.trim(); if (!body || !net.contactId) return;
    api('POST', '/api/network/contacts/' + net.contactId + '/notes', { body: body }).then(function () { input.value = ''; openNetContact(net.contactId); })
      .catch(function (e) { $('netcMsg').textContent = e.message; });
  });
  $('netcDelete').addEventListener('click', function () {
    if (!net.contactId) return;
    TMT.ui.confirm(t('Supprimer ce contact et ses notes ?'), { ok: t('Supprimer'), danger: true }).then(function (ok) {
      if (!ok) return;
      api('DELETE', '/api/network/contacts/' + net.contactId).then(function () { net.contactId = null; closeNetContact(); });
    });
  });

  // ===================== OFFRE 1 : SOUSCRIPTION =====================
  // Premier branchement du front sur server/routes/offercheckout.js (14
  // septembre 2026) — jusqu'ici, POST /offer/checkout et GET
  // /offer/subscriptions existaient côté serveur (9 septembre) sans aucun
  // appelant dans l'app. Volontairement limité à la souscription elle-même :
  // l'édition des 4 formulaires d'une activité déjà abonnée (server/routes/
  // offerforms.js) n'est pas construite ici.
  //
  // Le corps envoyé à POST /offer/checkout ne contient jamais d'identifiant
  // d'activité ou d'utilisateur autre que ceux choisis dans CETTE modale —
  // l'authentification elle-même reste entièrement portée par le témoin de
  // session (requireAuth / req.userId côté serveur), jamais par une valeur
  // du corps.
  var offer1LastSubmitBody = null; // rejoué tel quel par #offer1CheckoutRecheckBtn — jamais reconstruit depuis des champs entre-temps masqués/vidés

  function loadOffer1SubscribedSection() {
    if (!profile) return;
    api('GET', '/api/offer/subscriptions?userId=' + profile.id).then(function (rows) {
      var box = $('offer1SubscribedList');
      box.innerHTML = '';
      (rows || []).forEach(function (row) {
        var line = document.createElement('p');
        line.className = 'meta';
        // Seul « active » ouvre l'accès : les autres états s'affichent pour ce qu'ils sont.
        var stNote = row.status === 'past_due' ? t('paiement à régulariser') : (row.status && row.status !== 'active' ? t('en attente de paiement') : '');
        // Résiliation programmée : même ligne, même note (aucun élément nouveau) ; date dans le fuseau de l'utilisateur (celui de X-Client-Tz).
        if (!stNote && row.status === 'active' && row.cancelAtPeriodEnd && row.currentPeriodEnd) {
          var endAt = new Date(row.currentPeriodEnd);
          if (!isNaN(endAt.getTime())) {
            var endOpts = { day: 'numeric', month: 'long', year: 'numeric' };
            if (clientTimezone) endOpts.timeZone = clientTimezone;
            stNote = t('résiliation programmée le {date}', { date: endAt.toLocaleDateString(dateLocale(), endOpts) });
          }
        }
        line.textContent = row.activityName + (stNote ? ' — ' + stNote : '');
        box.appendChild(line);
      });
      $('offer1SubscribedEmptyHint').classList.toggle('hidden', !!(rows && rows.length));
      $('offer1CancelBtn').classList.toggle('hidden', !(rows && rows.length));
    }).catch(function () { /* hors-ligne : la section reste telle quelle */ });
  }

  function populateOffer1ActivitySelect(activities, subscribedActivityIds) {
    var sel = $('offer1ActivitySelect');
    sel.innerHTML = '';
    (activities || [])
      .filter(function (a) { return subscribedActivityIds.indexOf(a.id) === -1; })
      .forEach(function (a) {
        var opt = document.createElement('option');
        opt.value = String(a.id);
        opt.textContent = a.name;
        sel.appendChild(opt);
      });
    var newOpt = document.createElement('option');
    newOpt.value = '__new__';
    newOpt.textContent = t('— Nouvelle activité —');
    sel.appendChild(newOpt);
  }

  function resetOffer1CheckoutModal() {
    offer1LastSubmitBody = null;
    $('offer1CheckoutForm').classList.remove('hidden');
    $('offer1CheckoutPending').classList.add('hidden');
    $('offer1CheckoutMsg').textContent = '';
    $('offer1CheckoutPendingMsg').textContent = '';
    $('offer1NewActivityName').value = '';
    $('offer1NewActivityName').classList.add('hidden');
    $('offer1GuardianName').value = '';
    $('offer1GuardianEmail').value = '';
    $('offer1GuardianFields').classList.add('hidden');
    var adultRadio = document.querySelector('input[name="offer1Age"][value="adult"]');
    if (adultRadio) adultRadio.checked = true;
    $('offer1CheckoutSubmitBtn').disabled = false;
  }

  function openOffer1CheckoutModal() {
    if (!profile || window.TMT_NATIVE_SHELL) return; // coques iOS/Android : jamais d'achat dans l'app
    resetOffer1CheckoutModal();
    $('offer1CheckoutModal').classList.remove('hidden');
    $('offer1CheckoutMsg').textContent = '';
    Promise.all([
      api('GET', '/api/activities?all=1&userId=' + profile.id),
      api('GET', '/api/offer/subscriptions?userId=' + profile.id),
    ]).then(function (res) {
      var activities = res[0] || [];
      var subscribedIds = (res[1] || []).map(function (s) { return s.activityId; });
      populateOffer1ActivitySelect(activities, subscribedIds);
      $('offer1CheckoutMsg').textContent = '';
    }).catch(function (err) {
      $('offer1CheckoutMsg').textContent = err.message;
    });
  }

  function closeOffer1CheckoutModal() {
    $('offer1CheckoutModal').classList.add('hidden');
  }

  function showOffer1Pending(data) {
    $('offer1CheckoutForm').classList.add('hidden');
    $('offer1CheckoutPending').classList.remove('hidden');
    $('offer1PendingEmail').textContent = data.guardianEmail || '';
    $('offer1PendingExpiry').textContent = data.expiresAt
      ? new Date(data.expiresAt).toLocaleDateString(currentLang === 'en' ? 'en-CA' : 'fr-CA') : '';
    $('offer1CheckoutPendingMsg').textContent = '';
  }

  function submitOffer1Checkout() {
    var activityChoice;
    var selected = $('offer1ActivitySelect').value;
    if (selected === '__new__') {
      activityChoice = { newActivityName: $('offer1NewActivityName').value.trim() };
    } else {
      activityChoice = { activityId: Number(selected) };
    }
    var ageRadio = document.querySelector('input[name="offer1Age"]:checked');
    var ageDeclaration = ageRadio ? ageRadio.value : 'adult';
    var body = { activityChoice: activityChoice, ageDeclaration: ageDeclaration };
    if (ageDeclaration === 'minor') {
      body.guardianName = $('offer1GuardianName').value.trim();
      body.guardianEmail = $('offer1GuardianEmail').value.trim();
    }
    offer1LastSubmitBody = body;

    $('offer1CheckoutSubmitBtn').disabled = true;
    $('offer1CheckoutMsg').textContent = '';
    api('POST', '/api/offer/checkout', body)
      .then(function (data) {
        if (data && data.pendingParentalConsent) { showOffer1Pending(data); return; }
        if (data && data.url) { window.location.href = data.url; return; }
      })
      .catch(function (err) {
        $('offer1CheckoutMsg').textContent = err.message;
      })
      .finally(function () { $('offer1CheckoutSubmitBtn').disabled = false; });
  }

  // Rejoue exactement le même corps que la soumission initiale — createOrReuse
  // (server/lib/parentalconsent.js) ne renvoie pas un second courriel tant que
  // la demande précédente est encore valide, confirmée ou non.
  function recheckOffer1Checkout() {
    if (!offer1LastSubmitBody) return;
    $('offer1CheckoutRecheckBtn').disabled = true;
    $('offer1CheckoutPendingMsg').textContent = '';
    api('POST', '/api/offer/checkout', offer1LastSubmitBody)
      .then(function (data) {
        if (data && data.url) { window.location.href = data.url; return; }
        $('offer1CheckoutPendingMsg').textContent = t("Toujours en attente de confirmation du représentant légal.");
      })
      .catch(function (err) {
        $('offer1CheckoutPendingMsg').textContent = err.message;
      })
      .finally(function () { $('offer1CheckoutRecheckBtn').disabled = false; });
  }

  // #offer1CheckoutOpenBtn vit dans la Feuille de route (injecté par objectifs-page1.js, qui câble son clic).
  TMT.openOffer1CheckoutModal = openOffer1CheckoutModal;
  TMT.loadOffer1SubscribedSection = loadOffer1SubscribedSection;
  $('offer1CheckoutModalClose').addEventListener('click', closeOffer1CheckoutModal);
  $('offer1CheckoutModal').addEventListener('click', function (e) {
    if (e.target === this) closeOffer1CheckoutModal(); // clic sur le fond
  });
  $('offer1ActivitySelect').addEventListener('change', function () {
    $('offer1NewActivityName').classList.toggle('hidden', this.value !== '__new__');
  });
  Array.prototype.forEach.call(document.querySelectorAll('input[name="offer1Age"]'), function (radio) {
    radio.addEventListener('change', function () {
      $('offer1GuardianFields').classList.toggle('hidden', this.value !== 'minor');
    });
  });
  $('offer1CheckoutSubmitBtn').addEventListener('click', submitOffer1Checkout);
  $('offer1CheckoutRecheckBtn').addEventListener('click', recheckOffer1Checkout);

  // Retour de Stripe Checkout (?achat=succes|annule, voir successPath/
  // cancelPath dans server/routes/offercheckout.js) — vérifié une seule fois
  // au démarrage de l'app (refreshProfileAndEnter), puis l'URL est nettoyée
  // pour qu'un rechargement de page ne réaffiche pas le message.
  function handleOffer1ReturnParams() {
    var params = new URLSearchParams(location.search);
    var achat = params.get('achat');
    if (achat !== 'succes' && achat !== 'annule') return;
    TMT.ui.confirm(achat === 'succes'
      ? t("Abonnement à Expansion activé. Merci !")
      : t('Paiement annulé — aucun abonnement créé.'), { ok: 'OK' });
    params.delete('achat');
    var qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }

  // ===================== SUPPRESSION D'UNE ACTIVITÉ =====================
  // Deux confirm() natifs enchaînés posaient la question en "OK / Annuler" :
  // il fallait lire le texte pour savoir laquelle des deux touches supprimait
  // l'historique — et sur mobile, deux boîtes système de suite. Depuis le
  // 2 septembre 2026 (demande d'Emilien), une seule boîte, avec les deux
  // issues écrites sur les boutons. Rien n'est supprimé tant que l'une des
  // deux n'a pas été choisie ; "✕" et un clic sur le fond annulent.
  //
  // La suppression reste, comme avant, scopée à l'appelant : les autres
  // membres d'une activité partagée ne sont jamais concernés (voir
  // DELETE /api/activities/:id dans server/routes/activities.js).
  var pendingDeleteActivity = null;

  function openDeleteActivityModal(activity) {
    pendingDeleteActivity = activity;
    $('deleteActivityModalTitle').textContent =
      t('Supprimer « {activity} » ?', { activity: activity.name });
    $('deleteActivityModalMsg').textContent = '';
    setDeleteActivityBusy(false);
    $('deleteActivityModal').classList.remove('hidden');
  }

  function closeDeleteActivityModal() {
    pendingDeleteActivity = null;
    $('deleteActivityModal').classList.add('hidden');
  }

  function setDeleteActivityBusy(busy) {
    $('deleteActivityKeepBtn').disabled = busy;
    $('deleteActivityPurgeBtn').disabled = busy;
  }

  function confirmDeleteActivity(keepHistory) {
    if (!pendingDeleteActivity) return;
    var activity = pendingDeleteActivity;
    setDeleteActivityBusy(true);
    $('deleteActivityModalMsg').textContent = '';
    api('DELETE', '/api/activities/' + activity.id + '?userId=' + profile.id +
        '&keepHistory=' + (keepHistory ? '1' : '0'))
      .then(function () {
        closeDeleteActivityModal();
        refreshActivities().then(renderActivityGrid);
        loadSettingsActivities();
        if ($('onbActivities') && !$('onbActivities').classList.contains('hidden')) showOnboardingActivitiesStep(); // arrivée : la liste se remet à jour
      })
      .catch(function (err) {
        // Cas courant : un chrono tourne encore sur cette activité (409). On
        // garde la boîte ouverte avec le message, plutôt qu'une alerte
        // système par-dessus.
        setDeleteActivityBusy(false);
        $('deleteActivityModalMsg').textContent = err.message;
      });
  }

  $('deleteActivityKeepBtn').addEventListener('click', function () { confirmDeleteActivity(true); });
  $('deleteActivityPurgeBtn').addEventListener('click', function () { confirmDeleteActivity(false); });
  $('deleteActivityModalClose').addEventListener('click', closeDeleteActivityModal);
  $('deleteActivityModal').addEventListener('click', function (e) {
    if (e.target === this) closeDeleteActivityModal(); // clic sur le fond
  });

  // ===================== INVITATIONS REÇUES =====================
  // Remplace l'ancien lien de partage : quelqu'un t'invite par ton pseudo
  // sur une de ses activités, l'invitation reste en attente ici jusqu'à ce
  // que tu l'acceptes ou la refuses.
  function loadPendingInvites() {
    if (!modOn('sharing')) return;
    if (!profile) return;
    // Charge aussi MES activités actives : sert à proposer, à l'acceptation
    // d'une invitation, de la fusionner avec une activité qu'on suit déjà
    // (voir renderInvitesList/mergeActivityId).
    Promise.all([
      api('GET', '/api/invites?userId=' + profile.id),
      api('GET', '/api/activities?userId=' + profile.id),
    ]).then(function (results) { renderInvitesList(results[0], results[1]); });
  }

  function renderInvitesList(invites, myActivities) {
    notifPendingCounts.invites = invites.length;
    refreshNotifDot();
    var box = $('invitesList');
    box.innerHTML = '';
    // ⚠️ 10 septembre 2026 : voir la note équivalente dans
    // renderFollowRequests — une seule phrase pour tout le panneau.
    syncNotifPanelEmptyHint();
    if (invites.length === 0) return;
    invites.forEach(function (inv) {
      var row = document.createElement('div');
      row.className = 'activityRow';

      var label = document.createElement('p');
      label.className = 'meta';
      label.textContent = t('{from} t\'invite sur « {activity} ».', { from: inv.fromName, activity: inv.activityName });
      row.appendChild(label);

      // Fusion avec une activité déjà existante chez soi (optionnel, 29 août
      // 2026, demande d'Emilien) : évite un doublon quand l'activité
      // partagée correspond à une activité personnelle qu'on suivait déjà de
      // son côté — son historique est alors transféré sur l'activité
      // partagée au lieu de coexister en double (voir mergeActivityId dans
      // server/routes/invites.js).
      var mergeSelect = null;
      if (myActivities && myActivities.length > 0) {
        var mergeWrap = document.createElement('label');
        mergeWrap.className = 'checkLabel';
        mergeWrap.appendChild(document.createTextNode(t('Fusionner avec une de vos activités existantes ?')));
        mergeSelect = document.createElement('select');
        mergeSelect.setAttribute('aria-label', t('Fusionner avec une de vos activités existantes ?'));
        var optNew = document.createElement('option');
        optNew.value = '';
        optNew.textContent = t('Non, nouvelle activité');
        mergeSelect.appendChild(optNew);
        myActivities.forEach(function (my) {
          var opt = document.createElement('option');
          opt.value = my.id;
          opt.textContent = my.name;
          mergeSelect.appendChild(opt);
        });
        mergeWrap.appendChild(mergeSelect);
        row.appendChild(mergeWrap);
      }

      var actionsWrap = document.createElement('div');
      actionsWrap.className = 'rowActions';

      var acceptBtn = document.createElement('button');
      acceptBtn.className = 'iconBtn';
      acceptBtn.textContent = t('Accepter');
      acceptBtn.addEventListener('click', function () {
        var mergeActivityId = mergeSelect && mergeSelect.value ? mergeSelect.value : null;
        function doAccept() {
          var payload = { userId: profile.id };
          if (mergeActivityId) payload.mergeActivityId = mergeActivityId;
          api('POST', '/api/invites/' + inv.id + '/accept', payload)
            .then(function (res) {
              refreshActivities().then(renderActivityGrid);
              loadSettingsActivities();
              loadPendingInvites();
              if (mergeActivityId) TMT.ui.confirm(t(res.message), { ok: "OK" });
            })
            .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
        }
        if (!mergeActivityId) { doAccept(); return; }
        var mineName = mergeSelect.options[mergeSelect.selectedIndex].textContent;
          TMT.ui.confirm(t('Fusionner votre activité « {mine} » avec « {activity} » ? Votre historique déjà enregistré sur « {mine} » sera transféré dessus, et « {mine} » disparaîtra en tant qu\'activité séparée.', { mine: mineName, activity: inv.activityName }), { ok: t('Fusionner') }).then(function (ok) { if (ok) doAccept(); });
      });

      var declineBtn = document.createElement('button');
      declineBtn.className = 'iconBtn danger';
      declineBtn.textContent = t('Refuser');
      declineBtn.addEventListener('click', function () {
        api('POST', '/api/invites/' + inv.id + '/decline', { userId: profile.id })
          .then(loadPendingInvites)
          .catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); });
      });

      actionsWrap.appendChild(acceptBtn);
      actionsWrap.appendChild(declineBtn);
      row.appendChild(actionsWrap);
      box.appendChild(row);
    });
  }

  var newActivityColor = PALETTES[currentTheme][0];
  function renderNewActivitySwatches() {
    newActivityColor = PALETTES[currentTheme][0];
    // "compact" (dernier paramètre) : mêmes petites pastilles que dans le
    // panneau de réglages d'une activité existante, pour un format identique.
    renderColorSwatches($('newActivitySwatches'), newActivityColor, function (c) {
      newActivityColor = c;
      $('newActivityDot').style.background = c;
      newActivityColorsOpen(false); // comme à la création : le choix d'une couleur referme les pastilles et ramène le nom
    }, true);
    $('newActivitySwatches').classList.add('hidden'); // renderColorSwatches écrase className
    $('newActivityDot').style.background = newActivityColor;
  }
  
  // Le formulaire d'ajout est replié par défaut derrière le bouton "+" à
  // du bouton « Ajouter une activité » (Réglages > Activités).
  $('addActivityBtn').addEventListener('click', function () {
    $('newActivityCard').classList.toggle('hidden');
    $('addActivityBtn').classList.toggle('hidden', !$('newActivityCard').classList.contains('hidden')); // le bouton devient le cadre
  });
  // Même format qu'à la création : la pastille déroule les couleurs à la place du nom.
  function newActivityColorsOpen(open) {
    $('newActivitySwatches').classList.toggle('hidden', !open); $('newActivityName').classList.toggle('hidden', open);
  }
  $('newActivityDot').addEventListener('click', function (ev) { ev.stopPropagation(); newActivityColorsOpen($('newActivitySwatches').classList.contains('hidden')); });
  // Un toucher ailleurs annule la nouvelle activité (rien n'est enregistré) : le formulaire repart à zéro.
  document.addEventListener('pointerdown', function (ev) {
    var card = $('newActivityCard'); if (!card || card.classList.contains('hidden')) return;
    if (card.contains(ev.target) || ($('addActivityBtn') && $('addActivityBtn').contains(ev.target))) return;
    if (ev.target.closest && ev.target.closest('.cmpDialog, .cmpConfirm, .communityMembersModal:not(#profileSettingsPanel)')) return;
    $('newActivityName').value = ''; newActivityColorsOpen(false); renderNewActivitySwatches();
    card.classList.add('hidden'); $('addActivityBtn').classList.remove('hidden');
  }, true);

  $('newActivitySave').addEventListener('click', function () {
    var name = $('newActivityName').value.trim();
    if (!name) return;
    $('newActivitySave').disabled = true;
    api('POST', '/api/activities', {
      name: name, color: newActivityColor, userId: profile.id,
    }).then(function () {
      $('newActivityName').value = '';
      $('newActivityCard').classList.add('hidden'); $('addActivityBtn').classList.remove('hidden');
      refreshActivities().then(renderActivityGrid);
      loadSettingsActivities();
    }).catch(function (err) { TMT.ui.confirm(err.message, { ok: "OK" }); })
      .finally(function () { $('newActivitySave').disabled = false; });
  });

  // Resynchronise nom/couleur/thème/langue avec le serveur puis ouvre l'app
  // — code partagé entre le démarrage normal (session déjà valide) et la
  // redemande de code ci-dessous (une fois le témoin de session posé).
  function refreshProfileAndEnter() {
    var resumed = !!profile.onboardingStep, knewNeeds = profile.needsPassword === true;
    api('GET', '/api/profile/' + profile.id).then(function (fresh) {
      var langChanged = !!fresh.lang && fresh.lang !== currentLang;
      saveProfile(fresh);
      if (fresh.needsPassword === true && !knewNeeds) { location.reload(); return; } // compte Apple/Google sans mot de passe découvert à l'instant : au rechargement, la vue de création s'ouvre
      if (TMT.lock) TMT.lock.engage(fresh, true); // profil local ancien (hasPassword inconnu) : le verrou de démarrage joue quand même
      if (langChanged) location.reload();
      else if (fresh.onboardingStep && !resumed) onbResume(fresh.onboardingStep); // parcours commencé ailleurs
      else if (!fresh.onboardingStep && resumed) showApp(); // terminé entre-temps
    }).catch(function () { /* hors-ligne ou profil supprimé : on garde la version locale */ });
    if (resumed) { onbResume(profile.onboardingStep); return; }
    showApp();
    handleOffer1ReturnParams();
  }

  // ===================== DÉMARRAGE =====================
  try { if (sessionStorage.getItem('noesis_arrival_wiped') === '1') { sessionStorage.removeItem('noesis_arrival_wiped'); if (window.TMT && TMT.lock) TMT.lock.clear(); clearOfflineData(); } } catch (e) { /* rien */ } // arrivée inachevée effacée par index.html : plus de verrou ni de donnée locale
  profile = loadProfile();
  if (profile) {
    applyTheme('dark');
    migrateLightThemeProfile();
    // Un profil mémorisé AVANT l'ajout du réglage de langue n'a pas de
    // champ `lang` : c'est forcément un profil qui existait déjà, donc
    // français — cohérent avec la migration côté serveur (voir db.js).
    applyLang(profile.lang || 'fr');
    // Système de session (chantier 1, 6 septembre 2026 — voir
    // noesis-timetracker-securite.md) : avant ce chantier, un id mémorisé
    // en localStorage suffisait à entrer dans l'app pour toujours, sans
    // jamais revérifier le code — c'est exactement le trou que le témoin de
    // session signé côté serveur comble. GET /api/session/me dit si CET
    // APPAREIL a déjà un témoin valide pour CE profil. Si non — premier
    // chargement depuis ce chantier, ou un autre profil récupéré entre-temps
    // sur le même appareil —, le code est redemandé UNE SEULE FOIS ; une
    // fois le témoin posé (POST .../verify-pin), les prochains démarrages
    // repassent par la branche silencieuse ci-dessus, exactement comme
        // avant.
    // Réseau direct (jamais la copie hors ligne de api()) : une ancienne réponse « c'est bien toi » ferait entrer sans session.
    apiNetwork('GET', '/api/session/me').then(function (session) {
      if (session.userId && session.userId === profile.id) {
        // Compte Apple/Google existant sans mot de passe : la vue « Créez votre mot de passe » avant tout (reprise).
        if (profile.needsPassword === true && profile.hasPassword === false && window.bsPwdOpen && window.bsPwdOpen(profile.termsExplicit === true, profile.onboardingStep ? undefined : profile.name)) return;
        if (TMT.lock) TMT.lock.engage(profile, true); // écran de verrouillage : session valide + mot de passe
        refreshProfileAndEnter();
      } else {
        // ⚠️ 7 septembre 2026 (incident 2026-001) : cet appel demandait
        // l'annuaire complet pour y retrouver une seule ligne. Il interroge
        // désormais la route par pseudo EXACT — le profil local en mémoire
        // porte déjà son propre `name`, donc rien de plus n'est nécessaire.
        // L'identifiant reste vérifié ci-dessous : un homonyme ne doit pas
        // être pris pour soi.
        // ⚠️ 8 septembre 2026 (chantier "Connexion / Création de compte") :
        // `users.name` n'est plus unique à lui seul (prénoms en double
        // permis, voir server/db.js) — GET /users prend désormais aussi
        // `lastName` en paramètre. Un profil mémorisé localement AVANT ce
        // changement peut ne pas avoir de `lastName` du tout (comptes créés
        // avant le 29 août 2026, ex. Emilien/Gaspard) : dans ce cas
        // `profile.lastName` vaut '' ici, et GET /users (server/routes/
        // profile.js) matche volontairement les comptes dont le nom de
        // famille en base est lui-même NULL/vide dans ce cas précis — cette
        // branche continue donc de fonctionner sans régression pour ces
        // comptes-là, exactement comme avant ce chantier.
        api('GET', '/api/users?name=' + encodeURIComponent(profile.name || '') + '&lastName=' + encodeURIComponent(profile.lastName || '')).then(function (users) {
          var match = users.filter(function (u) { return u.id === profile.id; })[0];
          if (!match) {
            // Profil introuvable côté serveur (compte supprimé ailleurs) :
            // abandon silencieux du profil local, retour à l'onboarding normal.
            clearProfile();
            applyTheme('dark');
            applyLang('fr');
            try { if (!localStorage.getItem(STORAGE_KEY)) location.reload(); } catch (e) { /* jamais de boucle : sans profil local effacé, on ne recharge pas */ } // l'accueil (feuille « Continuer avec ») s'affiche
            return;
          }
          if (profile.email) { askEmailCode(profile.email); return; } // session absente : la feuille de l'accueil (code à 6 cases), jamais un ancien écran
          showOnboarding();
          showOnbPinStep(match);
        }).catch(function () {
          // Hors-ligne au tout premier chargement post-chantier : pas de
          // liste à vérifier, on continue comme avant plutôt que de bloquer
          // l'usage hors-ligne. Dégradation limitée à l'absence de réseau,
          // pas pire que ce que l'app faisait avant ce chantier.
          refreshProfileAndEnter();
        });
      }
    }).catch(function () { refreshProfileAndEnter(); });
  } else {
    applyTheme('dark');
    applyLang('fr'); // français par défaut depuis le 9 sept. 2026 (chantier « Français par défaut », Charte de la langue française) pour un tout nouveau compte
    showOnboarding(true);
  }

  // ===================== window.TMT — export des utilitaires généraux =====================
  // 28 septembre 2026 (chantier de restructuration Objectifs, demande
  // d'Emilien) : objectifs-page1.js/-page2.js/-page3.js tournent chacun dans
  // leur propre IIFE (aucune fermeture partagée avec app.js) et ont besoin
  // de certains utilitaires généraux d'app.js. Placé en toute fin de
  // fichier (après TOUTES les déclarations, y compris `var profile`/
  // `activitiesCache`/`currentTheme` réassignées ailleurs) : les fonctions
  // ci-dessous sont hissées (function declarations) donc leur export peut se
  // faire ici sans risque d'ordre ; les 3 accesseurs getProfile()/
  // getActivitiesCache()/getCurrentTheme() lisent la variable fermée par
  // cette IIFE à CHAQUE appel (pas une copie figée au chargement), donc
  // restent à jour même après connexion/déconnexion ou changement de thème.
  window.TMT.$ = $;
  window.TMT.api = api;
  window.TMT.portee = {
    // Créer / modifier / supprimer / déplacer une tâche dans cette catégorie : activité à un seul membre, propriétaire ou responsable de cette portée. Inconnu = permis (le serveur refuse sinon).
    canWrite: function (activityId, key) {
      var info = porteeCache[String(activityId)];
      if (!info) return window.TMT.portee.canManage(activityId);
      if (!info.shared || info.all) return true;
      return key != null && key !== '' && info.keys.indexOf(String(key)) >= 0;
    },
    // Responsable (propriétaire inclus) d'une activité partagée, ou activité à un seul membre : false = simple membre.
    canManage: function (activityId) {
      var a = (activitiesCache || []).filter(function (x) { return String(x.id) === String(activityId); })[0];
      return !a || a.canManage !== false;
    },
    // Au moins une activité où je peux créer (la mienne seule, ou partagée où je suis responsable) ; liste inconnue = oui.
    anyManage: function () { var l = activitiesCache || []; return !l.length || l.some(function (a) { return a.canManage !== false; }); },
    note: function (activityId, managed) { if (managed) porteeCache[String(activityId)] = managed; }
  };
  window.TMT.getCaState = function () { return { id: currentCommunityActivityId, category: '' }; }; // fenêtre Activité (activite-stats-taches.js)
  // Page « Tâches par membre » : le filtre de pôle n'y propose pas « Sans pôle » ; couleurs de membres = nuances de l'activité.
  window.TMT.caTasksPage = function () {}; // plus de filtre de pôle dans la fenêtre Activité (les filtres vivent dans la 3e page du Chrono)
  window.TMT.caMemberColors = function (members) {
    rememberActivityMembers(currentCommunityActivityId, [members]);
    return members.map(function (m) { return activityMemberColor(m.userId, m.color || '#674EA7', currentCommunityActivityId); });
  };
  window.TMT.pad = pad;
  window.TMT.dateLocale = dateLocale;
  window.TMT.refreshActivities = refreshActivities;
  window.TMT.textColorForTheme = textColorForTheme;
  window.TMT.eclairciPourLisibilite = eclairciPourLisibilite;
  window.TMT.readableTextOn = readableTextOn;
  window.TMT.creuxTextOn = creuxTextOn;
  window.TMT.appendLinkified = appendLinkified;
  window.TMT.switchTab = switchTab;
  window.TMT.enterStats = enterStats;
  window.TMT.openStats = openStats;
  // Bascule d'un module (Réglages > Modules) : l'interface se met à jour sans recharger l'app.
  function onModulesChange() {
    var active = document.querySelector('.tabBtn.active');
    if (active && !tabAllowed(active.dataset.tab)) { switchTab(firstTab()); return; }
    // Réglages ouvert : on ne le ferme jamais ici (seule la croix le ferme) ; la page Profil se referme à sa fermeture.
    if (!modOn('community')) { if ($('profileSettingsPanel').classList.contains('hidden')) closeProfilePage(); else $('profilePage').classList.add('hidden'); }
    if (profile) { loadPendingInvites(); loadFollowRequests(); refreshUnreadBadges(); }
  }
  document.addEventListener('tmt:modules', onModulesChange);
  // Premier passage DIFFÉRÉ (après tous les scripts) : en synchrone, un état en cache sans Chrono appelait switchTab('goals') avant que
  // objectifs-page1.js ne définisse TMT.loadGoalsTab -> TypeError qui interrompait app.js ici, AVANT l'export de TMT.getProfile
  // (aucun GET /modules, Feuille de route réduite à Offre 1/Historique). Un échec ne doit jamais couper la suite de ce fichier.
  setTimeout(function () { try { onModulesChange(); } catch (e) { if (window.console) console.error(e); } }, 0);
  window.TMT.whenElementReady = whenElementReady;
  window.TMT.focusWhenReady = focusWhenReady;
  window.TMT.setActivityPageSection = setActivityPageSection;
  window.TMT.getProfile = function () { return profile; };
  window.TMT.getActivitiesCache = function () { return activitiesCache; };
  window.TMT.getCurrentTheme = function () { return currentTheme; };

})();
