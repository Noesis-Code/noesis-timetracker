/* Noèsis TimeTracker — service worker (volet Déploiement / Mobile, 30 août 2026)
 *
 * Rôle exact, volontairement limité :
 *   1. rendre l'app installable sur l'écran d'accueil (un service worker
 *      enregistré est une condition d'installabilité sur Android/Chrome) ;
 *   2. afficher quelque chose de propre quand le téléphone n'a pas de réseau,
 *      au lieu du dinosaure du navigateur.
 *
 * Ce qu'il ne fait PAS, exprès : mettre l'API en cache. Toutes les données
 * (chrono en cours, historique, communauté) restent strictement en ligne —
 * l'app est multi-utilisateurs et un cache d'API afficherait des chiffres
 * périmés ou, pire, ceux d'un autre profil. Hors ligne, on assume : l'app
 * dit qu'il n'y a pas de réseau, elle n'invente rien.
 *
 * Stratégie de cache pour le code de l'app : RÉSEAU D'ABORD, cache en secours.
 * Choix délibéré vu que le projet est en développement actif : dès qu'Emilien
 * redéploie, le téléphone récupère la nouvelle version au premier chargement
 * en ligne, sans avoir à vider quoi que ce soit. Le cache ne sert que de filet
 * hors ligne.
 *
 * Pour forcer un renouvellement complet du cache après un changement lourd :
 * incrémenter CACHE_VERSION ci-dessous.
 *
 * Mise à jour automatique (30 août 2026) : ce service worker prend la main
 * immédiatement (skipWaiting + clients.claim), sans attendre que toutes les
 * fenêtres de l'app soient fermées — ce qui, sur un téléphone où l'app n'est
 * jamais vraiment fermée, revenait à ne jamais se mettre à jour. Le
 * rechargement de la page qui va avec est déclenché côté client (voir le bloc
 * <script> en tête de public/index.html) ; ici on se contente de rendre la
 * nouvelle version active le plus tôt possible.
 *
 * Notifications push (1er septembre 2026, demande d'Emilien) : ce service
 * worker reçoit désormais aussi les messages push envoyés par le serveur
 * (voir server/lib/push.js) et affiche la notification correspondante — c'est
 * la seule façon pour une app web d'apparaître sur un téléphone dont l'écran
 * est verrouillé. Le texte arrive DÉJÀ traduit et complet depuis le serveur :
 * un service worker n'a accès ni à public/i18n.js ni à la langue du profil.
 */

// 28 septembre 2026 (chantier de restructuration du volet Objectifs,
// demande d'Emilien) : v5 → v6 pour ajouter les 6 nouveaux fichiers
// objectifs-page1/2/3.js et .css (seul ajout permis par ce chantier — voir
// noesis-timetracker-chantiers-en-cours.md). Rien d'autre ne change dans ce
// fichier.
// 29 septembre 2026 (scission de la Page 2 Objectifs en 2 fichiers exclusifs,
// demande d'Emilien) : v6 → v7 ; objectifs-page2.js/.css remplacés par
// fenetre-activite.js/.css et objectifs-page2-objectif.js/.css.
// 2 oct. 2026 : v9 → v10, ajout de stats-avance.js/.css (Statistiques, page 2).
<<<<<<< HEAD
const CACHE_VERSION = 'noesis-v2188';
=======
const CACHE_VERSION = 'noesis-v2188';
>>>>>>> be6fa0ee (Paramètres du modèle : catégorie en rond plein (activité), vide (pôle), pointillé (secteur) en violet ; icônes et texte de la ligne réduits à 12 px)

// File d'attente des tâches capturées hors ligne (voir l'en-tête de
// public/offline-queue.js). Chargée ici pour que Background Sync puisse la
// vider même quand l'app n'est plus au premier plan.
try { importScripts('/offline-queue.js'); } catch (e) { /* file absente : la page videra la file elle-même */ }

// Enveloppe de l'app : ce qu'il faut pour qu'elle s'affiche sans réseau.
// ⚠️ '/qrcode.js' ajouté le 11 septembre 2026 (QR code de la section
// Partage, généré localement — voir son en-tête) : CACHE_VERSION bumpé pour
// forcer son ajout au cache existant plutôt que d'attendre une prochaine
// modification lourde.
const SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/img/accueil/blue-cliff.webp',
  '/img/accueil/navire-qui-passe.webp',
  '/img/accueil/sierra-nevada.webp',
  '/img/accueil/hodler.webp',
  '/img/accueil/church-twilight.webp',
  '/app.js',
  '/js/objectifs-page1.js',
  '/js/objectifs-liaison.js',
  '/js/objectifs-creer.js',
  '/js/responsables-ui.js',
  '/js/membres-ui.js',
  '/js/rendez-vous.js',
  '/js/rdv-agenda.js',
  '/js/objectifs-arbre.js',
  '/js/revenu.js', '/js/revenu-panneau.js',
  '/js/objectifs-temps.js',
  '/js/objectifs-retard.js',
  '/js/fenetre-activite.js',
  '/js/taches-ligne.js',
  '/js/objectifs-page2-objectif.js',
  '/js/objectifs-offre1-code.js',
  '/js/geo-villes.js',
  '/js/objectifs-document-taches.js',
  '/js/calendrier-numeros.js',
  '/js/objectifs-page3.js',
  '/js/axis-lock.js',
  '/js/a11y-popups.js',
  '/js/diag-mesures.js',
  '/js/diag-coller-entree.js',
  '/js/stats-avance.js',
  '/js/bureau.js',
  '/js/filtre-niveau.js',
  '/js/aujourdhui.js',
  '/js/activite-stats-taches.js',
  '/js/connexion-ia.js',
  '/js/modules.js',
  '/css/objectifs-page1.css',
  '/css/objectifs-creer.css',
  '/css/objectifs-arbre.css',
  '/css/objectifs-temps.css',
  '/css/graphique-revenu.css',
  '/css/objectifs-retard.css',
  '/css/fenetre-activite.css',
  '/css/taches-ligne.css',
  '/css/taches-ligne.css',
  '/css/objectifs-page2-objectif.css',
  '/css/objectifs-offre1-code.css',
  '/css/objectifs-document-taches.css',
  '/css/objectifs-page3.css',
  '/css/stats-avance.css',
  '/css/activite-stats-taches.css',
  '/css/connexion-ia.css',
  '/css/trade.css',
  '/js/trade.js',
  '/css/trade2.css',
  '/js/trade2.js',
  '/css/horaire.css',
  '/css/management.css',
  '/css/bureau.css',
  '/css/aujourdhui.css',
  '/css/rdv-agenda.css',
  '/js/horaire.js',
  '/js/capital-patrimoine.js',
  '/js/capital-dettes.js',
  '/js/capital-rapport.js',
  '/js/capitale-activite.js',
  '/css/capitale-activite.css',
  '/js/capitale-revenu.js',
  '/js/capitale-paie.js',
  '/js/capitale-salarie.js',
  '/css/capitale-salarie.css',
  '/css/capitale-paie.css',
  '/js/capitale-patrimoine.js',
  '/css/capitale-patrimoine.css',
  '/css/capitale-revenu.css',
  '/js/capitale-reglages.js',
  '/js/connexions.js',
  '/css/capitale-reglages.css',
  '/css/connexions.css',
  '/js/capital.js',
  '/js/compta.js',
  '/css/compta-commun.css',
  '/css/compta.css',
  '/js/compta-factures.js',
  '/css/compta-factures.css',
  '/js/compta-budget.js',
  '/css/compta-budget.css',
  '/js/management-merge.js',
  '/js/management-export.js',
  '/js/management.js',
  '/css/composants.css',
  '/js/limites.js',
  '/js/saisie.js',
  '/js/composants.js',
  '/js/passkey.js',
  '/js/verrou.js',
  '/css/verre-calme.css',
  '/css/barre-volets.css',
  '/css/discussion-noesis.css',
  '/css/reglages.css',
  '/js/barre-volets.js',
  '/js/boucle.js', '/js/relation.js', '/js/scenarios.js',
  '/js/discussion-noesis.js',
  '/i18n.js',
  '/legal-en.js',
  '/qrcode.js',
  '/offline-queue.js',
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-32.png',
];

// Ressources qu'on peut servir depuis le cache sans hésiter (elles ne
// changent quasiment jamais, et une icône périmée n'a aucune conséquence).
const CACHE_FIRST = /^\/(icons\/|manifest\.webmanifest$|favicon)/;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      // addAll échoue en bloc si UNE seule ressource manque : on les ajoute
      // une par une pour qu'un fichier absent n'empêche pas l'installation.
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

// La page peut demander au service worker en attente de prendre la main tout
// de suite (cas où skipWaiting() de l'install n'a pas suffi, certains
// navigateurs mettant le nouveau worker en file d'attente).
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallbackPath) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(CACHE_VERSION);
      // Une navigation vers /join/<token> ou /?join=... doit alimenter
      // l'entrée générique : le serveur renvoie index.html pour toute route
      // non-API, c'est donc bien la même enveloppe.
      const key = request.mode === 'navigate' ? '/index.html' : request;
      cache.put(key, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await caches.match(request.mode === 'navigate' ? '/index.html' : request, { ignoreSearch: request.mode !== 'navigate' });
    if (cached) return cached;
    if (fallbackPath) {
      const fallback = await caches.match(fallbackPath);
      if (fallback) return fallback;
    }
    throw err;
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) {
    const cache = await caches.open(CACHE_VERSION);
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Page publique de réservation /rdv/<jeton> : jamais interceptée ni rangée sous /index.html (elle écraserait l'enveloppe hors ligne de l'app).
  if (url.pathname.startsWith('/rdv/')) return;

  // L'API n'est JAMAIS mise en cache (voir le commentaire en tête de fichier).
  // Hors ligne, on renvoie une erreur JSON explicite plutôt qu'un échec brut,
  // pour que les messages d'erreur de l'app restent lisibles.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(
        () =>
          // offline: true — lu par api() dans app.js pour reconnaître une
          // coupure réseau (capture de tâche mise en file d'attente).
          new Response(JSON.stringify({ error: 'Hors ligne — connectez-vous à internet pour continuer.', offline: true }), {
            status: 503,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          })
      )
    );
    return;
  }

  if (CACHE_FIRST.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(networkFirst(request, '/offline.html'));
});

/* ===================== CAPTURE HORS LIGNE — BACKGROUND SYNC =====================
 * (22 septembre 2026 — voir l'en-tête de public/offline-queue.js)
 *
 * La page enregistre le tag SYNC_TAG quand une tâche est mise en file ; le
 * navigateur déclenche 'sync' dès que le réseau revient (même app en
 * arrière-plan). Si l'envoi s'arrête en cours (réseau/5xx), on rejette la
 * promesse : le navigateur reprogramme lui-même un nouvel essai.
 * Les fenêtres ouvertes sont prévenues du résultat pour mettre à jour la
 * zone « À classer ».
 */
self.addEventListener('sync', (event) => {
  if (!self.NoesisAutoTaskQueue || event.tag !== self.NoesisAutoTaskQueue.SYNC_TAG) return;
  event.waitUntil(
    self.NoesisAutoTaskQueue.flush().then((result) =>
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
        list.forEach((client) => client.postMessage({ type: 'AUTOTASK_SYNCED', result }));
        if (result.stopped) throw new Error('Envoi interrompu — nouvel essai plus tard');
      })
    )
  );
});

/* ===================== NOTIFICATIONS PUSH =====================
 * (1er septembre 2026 — voir server/lib/push.js pour le côté serveur)
 *
 * Le message arrive chiffré depuis le service de push du constructeur, déjà
 * déchiffré ici par le navigateur. Son contenu est le JSON envoyé par Noèsis :
 * { title, body, tag, url }. Rien n'est calculé ni traduit ici — le serveur
 * envoie le texte final, dans la langue du destinataire.
 */

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (err) {
    // Charge utile illisible (ne devrait pas arriver, mais un service de push
    // peut envoyer un "ping" vide) : on affiche quelque chose de neutre plutôt
    // que rien — sur certains navigateurs, ignorer un push peut faire révoquer
    // l'autorisation.
    payload = {};
  }

  const title = payload.title || 'Noèsis';
  const options = {
    body: payload.body || '',
    // Les icônes viennent du cache si elles y sont déjà (cacheFirst plus haut).
    icon: '/icons/icon-192.png',
    badge: '/icons/favicon-32.png',
    // tag : deux notifications du même fil se remplacent au lieu de s'empiler
    // (10 messages dans une activité = 1 notification à jour, pas 10 lignes).
    tag: payload.tag || 'noesis',
    renotify: true,
    data: { url: payload.url || '/' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// Clic sur la notification : ramener la fenêtre déjà ouverte au premier plan
// plutôt que d'en ouvrir une deuxième (sur un téléphone, l'app est presque
// toujours déjà lancée en arrière-plan). L'URL porte un paramètre ?notif=...
// que public/app.js lit au démarrage pour ouvrir le bon onglet.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.indexOf(self.location.origin) === 0 && 'focus' in client) {
          // La fenêtre existe déjà : on lui dit où aller, puis on la remet
          // devant. navigate() n'est pas disponible partout, d'où le message.
          client.postMessage({ type: 'NOTIFICATION_CLICK', url: target });
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
