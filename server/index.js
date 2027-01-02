// Fuseau horaire du serveur (30 août 2026, bug signalé par Emilien) — DOIT
// être la toute première ligne exécutée, avant tout require, y compris
// celui de ./db juste en dessous : tout le reste du code (dates.js, stats.js,
// community.js, period.js, import.js...) calcule les heures/jours avec les
// méthodes "locales" de Date (getHours, getDate, getDay, le constructeur
// new Date(année, mois, jour, heure...)), qui dépendent du fuseau du
// PROCESSUS Node, pas de celui d'Emilien. Sans réglage explicite, un
// conteneur Railway démarre en UTC : une session commencée à 17h30-20h45
// heure de Montréal (UTC-4 en été) se retrouvait ainsi affichée 15h30-18h45
// dans la Feuille de temps — les heures de fin de journée basculaient même
// carrément sur le mauvais jour calendaire. Fixé une bonne fois pour toutes
// ici plutôt que de faire de la conversion de fuseau au cas par cas dans
// chaque fichier qui manipule des dates.
//
// "America/Toronto" plutôt que "America/Montreal" : les deux partagent le
// même fuseau (heure de l'Est, EDT/EST), mais "America/Montreal" est un
// simple alias historique vers "America/Toronto" dans la base de données
// IANA — on utilise directement le nom canonique.
process.env.TZ = 'America/Toronto';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { versionHtml } = require('./lib/assetversion');
const express = require('express');

// Pas d'activités par défaut : chaque déploiement démarre vide, à chacun
// de créer ses activités (à l'initialisation puis dans Paramètres).
require('./db');
try { require('./lib/profilecolors-staging').applyProfileColorsOnStaging(); } catch (e) { console.error('[profilecolors-staging]', e.message); }
// Staging seulement ET SEED_SCENARIOS=1 : (re)crée l'activité de test « Scénarios Feuille de route (test) ».
try { require('./lib/scenarios-staging').seedScenariosOnStaging(); } catch (e) { console.error('[scenarios-staging]', e.message); }
// Staging seulement (sauf SEED_STATS_DEMO=0) : (re)crée l'activité « Exemple statistiques (test) » (+ une confidentielle).
try { require('./lib/stats-demo-staging').seedStatsDemoOnStaging(); } catch (e) { console.error('[stats-demo-staging]', e.message); }
// Staging seulement (sauf SEED_OBJECTIFS_DEMO=0) : objectifs de démonstration (arbre des objectifs de la page 1), idempotent.
try { require('./lib/seed-staging').seedDemoObjectivesOnStaging(); } catch (e) { console.error('[objectifs-demo]', e.message); }
try { require('./lib/seed-plan-10-ans').appliquer(); } catch (e) { console.error('[plan-10-ans]', e.message); }
try { require('./lib/seed-activite-fictive').appliquer(); } catch (e) { console.error('[activite-fictive]', e.message); }
try { require('./lib/seed-staging').seedCompteAOnStaging(); } catch (e) { console.error('[compte-a]', e.message); }
try { require('./lib/seed-staging').seedCompteBOnStaging(); } catch (e) { console.error('[compte-b]', e.message); }
try { require('./lib/seed-staging').unlockEmilienOnStaging(); } catch (e) { console.error('[emilien-staging]', e.message); }
try { require('./lib/seed-staging').deleteStagingTestAccounts(); } catch (e) { console.error('[staging-nettoyage]', e.message); }
try { require('./lib/seed-staging').retirerModelesExemplesMultiNiveaux(); } catch (e) { console.error('[modeles-revenu]', e.message); }
try { require('./lib/seed-staging').seedModelesRevenuOnStaging(); } catch (e) { console.error('[modeles-revenu]', e.message); }
try { require('./lib/seed-staging').attachEmilienEmailOnStaging(); } catch (e) { console.error('[emilien-staging]', e.message); }
// Staging seulement (sauf SEED_COMMUNITIES_DEMO=0) : (re)crée des communautés et membres fictifs pour voir le réseau.
try { require('./lib/communities-demo-staging').seedCommunitiesDemoOnStaging(); } catch (e) { console.error('[communities-demo-staging]', e.message); }
// Staging seulement (sauf SEED_NETWORK_DEMO=0) : réseau personnel fictif d'Emilien Staging.
try { require('./lib/network-demo-staging').seedNetworkDemoOnStaging(); } catch (e) { console.error('[network-demo-staging]', e.message); }
// Staging seulement, une fois (drapeau gmo-demo-v1) : remplit de données fictives le profil de test « GMO Vins Spiritueux » (repéré par l'empreinte SHA-256 de son courriel). Jamais Trade. Fiche : docs/produit/seed-gmo-demo.md.
try { require('./lib/seed-gmo-staging').seedGmoOnStaging(); require('./lib/seed-gmo-staging').startGmoRetry(); } catch (e) { console.error('[gmo-demo]', e.message); }
// Couleurs d'activité hors palette (posées par un jeu de données ou une ancienne version) : ramenées à la palette actuelle. Idempotent.
try { require('./lib/activitycolors').normalizeOrphanActivityColors(); } catch (e) { console.error('[activitycolors]', e.message); }
// Cale les plans sur la grille de l'année (période 1 = semaine du 1er janvier). Idempotent.
try { const r = require('./lib/goals').migratePlansToYearGrid(); if (r.length) console.log('[year-grid] ' + r.length + ' plan(s) recalé(s)'); } catch (e) { console.error('[year-grid]', e.message); }
try { const r = require('./lib/subprojectmigration').migrateSubProjectsToPoles(); if (r.length) console.log('[subproject-migration] ' + r.length + ' activité(s) migrée(s)'); } catch (e) { console.error('[subproject-migration]', e.message); }
// Une seule fois (drapeau structure-noesis-v1) : aligne pôles/secteurs + descriptions sur data/structure-noesis.json s'il existe.
try { require('./lib/structuremigration').migrateStructure(); } catch (e) { console.error('[structure-migration]', e.message); }

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const app = express();

// Webhook Stripe (parcours d'achat, Offre 1) — DOIT être monté AVANT
// express.json() plus bas : sa vérification de signature a besoin des
// octets bruts du corps de la requête (express.raw(), posé dans le routeur
// lui-même), que express.json() aurait déjà consommés sinon. Voir
// server/routes/stripewebhook.js pour le détail.
app.use('/api', require('./routes/stripewebhook'));

// Compression HTTP gzip/brotli (20 oct. 2026) : après le webhook Stripe (réponse brute, jamais compressée),
// avant l'API et les fichiers statiques. Les flux événementiels (SSE) sont exclus.
app.use(require('compression')({ filter: (req, res) => !/text\/event-stream/.test(String(res.getHeader('Content-Type') || '')) && require('compression').filter(req, res) }));

// Derrière le proxy d'un hébergeur (Railway, Render...), req.protocol et
// req.ip reflètent le proxy et non le visiteur tant qu'on ne fait pas
// confiance aux en-têtes X-Forwarded-*. Sans effet en local.
app.set('trust proxy', 1);
// Site de la compagnie (31 oct. 2026) : compagnienoesis.com et www.compagnienoesis.com servent une page de présentation (site/index.html), jamais l'application.
const SITE_HOSTS = ['compagnienoesis.com', 'www.compagnienoesis.com'];
app.use((req, res, next) => {
  if (require('./lib/legalpages').serve(req, res)) return; // pages légales publiques (tous les hôtes, GET seulement)
  if (!SITE_HOSTS.includes(req.hostname)) return next();
  if ((req.path !== '/' && req.path !== '/index.html') || (req.method !== 'GET' && req.method !== 'HEAD')) return res.status(404).type('text/plain').send('Introuvable');
  res.set('Cache-Control', 'public, max-age=300');
  res.sendFile(require('path').join(__dirname, '..', 'site', 'index.html'));
});

// En-têtes de sécurité HTTP (audit Sécurité, 7-8 septembre 2026 —
// noesis-timetracker-securite.md) : confirmés absents en production par un
// test en direct sans session sur https://web-production-15a4a.up.railway.app.
// Aucun n'était défendu par le code lui-même (la garantie HTTPS, par
// exemple, dépendait entièrement de Railway en amont). Posé tôt, avant
// toutes les routes, pour s'appliquer à toutes les réponses.
app.use((req, res, next) => {
  // HSTS seulement si la requête est déjà en HTTPS (req.secure reflète
  // X-Forwarded-Proto grâce à 'trust proxy' ci-dessus) : un navigateur
  // n'obéit de toute façon à cet en-tête que reçu sur une connexion https,
  // et l'envoyer sur http en local n'aurait aucun effet utile.
  if (req.secure) {
    res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  // Empêche l'app d'être chargée dans une iframe sur un autre site
  // (protection contre le clickjacking — piéger un clic sur une action
  // sensible comme la suppression de compte).
  res.set('X-Frame-Options', 'DENY');
  // Empêche un navigateur de deviner un type MIME différent de celui
  // annoncé par le serveur (protection contre certaines attaques XSS via
  // upload de fichier).
  res.set('X-Content-Type-Options', 'nosniff');
  // N'envoie l'URL complète comme référent qu'aux requêtes de même origine ;
  // seule l'origine (sans chemin) part vers un site tiers.
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Réception de courriels via Resend (8 octobre 2026) — webhook renvoyé vers
// compagnie.noesis@gmail.com, voir server/routes/resendinbound.js. Monté
// AVANT express.json() : la signature du webhook porte sur le corps brut.
app.use('/api', require('./routes/resendinbound'));

// Événements d'achat de Trade Tracker (POST /api/trade-events) : signature HMAC sur le corps brut, donc AVANT express.json().
app.use('/api', require('./routes/tradeevents'));

// 15 Mo au lieu des 100 Ko par défaut : l'import CSV de l'historique
// (POST /api/import/history) envoie tout le fichier dans le corps de la
// requête, une photo de profil transite en data URL, et une pièce jointe de
// note (photo/document, voir server/lib/attachments.js) peut peser jusqu'à
// 5 Mo décodés — environ 6.7 Mo une fois encodée en base64, plus marge pour
// le reste du JSON. La limite par défaut d'Express les refuserait avec une
// erreur peu explicite. Relevée de 5 à 15 Mo le 29 août 2026 pour les pièces
// jointes du Chrono (une seule à la fois par requête).
app.use(express.json({ limit: '15mb' }));

// Sonde de vie minimale : 200 sans accès base ni donnée utilisateur (avant la session).
app.get('/healthz', (req, res) => { res.set('Cache-Control', 'no-store'); res.status(200).type('text/plain').send('ok'); });

// Système de session (chantier 1, échéance du 11 septembre 2026 — voir
// noesis-timetracker-securite.md) : résout req.userId depuis un témoin
// signé côté serveur, posé dans une routes/session.js à ne jamais depuis
// le client. Doit être monté AVANT toutes les routes /api, qui s'appuient
// désormais sur req.userId plutôt que sur un userId envoyé par le client.
app.use(require('./lib/session').middleware);
app.use(require('./lib/ratelimit').middleware()); // limitation de débit des écritures /api (par IP et par utilisateur), voir server/lib/ratelimit.js
app.use((req, res, next) => require('./lib/aibudget').runAs(req.userId, next)); // utilisateur courant pour le budget IA
app.use(require('./lib/modulegate').moduleGate); // modules désactivés : 403 « module_off » (données conservées), voir server/lib/modulegate.js
app.use(require('./lib/fichegate').ficheGate); // employé relié par Management (portée '-') : 403 ACCES_FICHE_SEULE sur toute route d'activité, voir server/lib/fichegate.js
app.use(require('./routes/mcp')); // « Connecter mon IA » : POST /mcp (lecture seule) + /api/ai-tokens
app.use(require('./routes/aikey')); // « Noèsis utilise mon IA » : clé API personnelle chiffrée, /api/ai-key
app.use(require('./routes/discussion-noesis')); // discussion avec Noèsis (bouton N), une par volet

// Sauvegarde chiffrée hors site (Cloudflare R2, compte de Gaspard — après un
// aller-retour via OVHcloud le 7 septembre 2026, voir GUIDE-SAUVEGARDE-R2.md
// et noesis-timetracker-sauvegardes.md pour l'historique complet). Ne fait
// rien tant que les variables S3_*/NOESIS_BACKUP_KEY ne sont pas posées côté
// Railway (le module se désactive avec un avertissement, jamais une erreur).
const { startBackupSchedule } = require('./lib/backup');

// ---------------------------------------------------------------------------
// Empreinte de version de l'app (volet Déploiement / Mobile, 30 août 2026)
//
// Problème résolu : une app installée sur l'écran d'accueil (PWA) n'est pas
// "relancée" comme une page web. Sur iOS surtout, elle est mise en veille puis
// reprise telle quelle — le code JavaScript déjà chargé en mémoire continue de
// tourner indéfiniment, même après un redéploiement. Emilien devait
// désinstaller/réinstaller l'app pour voir ses propres mises à jour.
//
// Cette empreinte est calculée UNE SEULE FOIS au démarrage, à partir du
// contenu réel des fichiers servis au navigateur. Elle est donc strictement
// constante pendant toute la vie d'un déploiement, et change dès qu'un de ces
// fichiers change — c'est exactement ce qu'il faut pour que le client puisse
// comparer "la version que j'ai chargée" à "la version en ligne maintenant"
// sans jamais se recharger en boucle. Voir le bloc <script> en tête de
// public/index.html pour la partie client.
const VERSION_FILES = ['index.html', 'app.js', 'styles.css', 'i18n.js', 'sw.js', 'theme-palette.js'];

function computeAppVersion() {
  const hash = crypto.createHash('sha1');
  for (const name of VERSION_FILES) {
    hash.update(name);
    try {
      hash.update(fs.readFileSync(path.join(PUBLIC_DIR, name)));
    } catch (err) {
      // Un fichier absent ne doit jamais empêcher le serveur de démarrer :
      // il compte simplement comme "absent" dans l'empreinte.
      hash.update('absent');
    }
  }
  return hash.digest('hex').slice(0, 12);
}

const APP_VERSION = computeAppVersion();

// no-store et pas seulement no-cache : cette réponse ne doit jamais être
// resservie depuis un cache, sinon la détection de mise à jour est aveugle.
app.get('/api/version', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ version: APP_VERSION });
});

app.use('/api', require('./routes/session'));
app.use('/api', require('./routes/profile'));
app.use('/api', require('./routes/oauth')); // connexion Apple / Google (8 déc. 2026)
app.use('/api', require('./routes/passkeys')); // Face ID / clés d'accès (26 oct. 2026)
app.use('/api', require('./routes/activities'));
app.use('/api', require('./routes/invites'));
app.use('/api', require('./routes/follows'));
app.use('/api', require('./routes/timer'));
app.use('/api', require('./routes/stats'));
app.use('/api', require('./routes/community'));
app.use('/api', require('./routes/network')); // réseau personnel privé (module community)
// Sous-projets d'une activité (découpage, todolist, fil par sous-projet,
// avancement) — discussion "Sous-projets", 3 septembre 2026.
app.use('/api', require('./routes/subprojects'));
// Détail par catégorie Objectifs du temps d'une activité (chantier « Chrono —
// sous-projets », 4 septembre 2026 ; converti le 17 septembre 2026,
// suppression totale des sous-projets — voir server/routes/categorystats.js,
// qui remplace server/routes/subprojectstats.js). Volontairement hors du
// préfixe /stats/*, qui appartient à server/routes/stats.js.
app.use('/api', require('./routes/categorystats'));
// Statistiques — page 2 « tâches réalisées » (2 oct. 2026), lecture seule.
app.use('/api', require('./routes/statsactivityprogress'));
// Planning d'objectifs annuel (Chantier 1 de la feuille de route produit,
// 12 septembre 2026) — 13 périodes de 4 semaines par activité, voir
// server/lib/goals.js.
app.use('/api', require('./routes/goals'));
// Objectifs de la Feuille de route (contexte, proposition d'étapes, création après validation, liste, détail).
app.use('/api', require('./routes/bilan')); // Bilan : moyenne des tâches réalisées, tâches urgentes par période, proportion réelle contre demandée
app.use('/api', require('./routes/tachesrangement')); // Rangement des tâches : proposition unique (catégorie, objectif) et correction apprise
app.use('/api', require('./routes/objectifsretard')); // avant routes/objectifs : « /objectifs/retard » ne doit pas être lu comme un :id
app.use('/api', require('./routes/objectifs'));
app.use('/api', require('./routes/mesures'));
app.use('/api', require('./routes/responsables')); // responsables d'une activité (8 nov. 2026)
app.use('/api', require('./routes/membres')); // appartenance d'un membre à une catégorie (19 nov. 2026)
// Pôles/secteurs (gestion des catégories), extraits de routes/goals.js.
app.use('/api', require('./routes/categories'));
// Parcours d'achat de l'Offre 1 (8 septembre 2026) : démarrage du paiement
// (crée la Stripe Checkout Session) — la confirmation, elle, arrive par
// webhook et est montée à part, tout en haut de ce fichier (voir plus haut).
app.use('/api', require('./routes/offercheckout'));
app.use('/api', require('./routes/offer1access'));
app.use('/api', require('./routes/strategy'));
app.use('/api', require('./routes/repartitionmembres')); // Parts de tâches par membre d'une catégorie (après la Stratégie) : héritage, équilibrage proposé ligne par ligne
app.use('/api', require('./routes/categoriestrategie')); // Panneau « Stratégie » par catégorie (activité, pôle, secteur) : questions facultatives, héritage, priment sur la lecture silencieuse
// Confirmation du consentement parental (14 septembre 2026, point 5 du volet
// Légal du chantier paiement/abonnements) — route PUBLIQUE, sans req.userId :
// le représentant légal n'a pas de compte TimeTracker, voir l'en-tête de
// server/routes/parentalconsent.js.
app.use('/api', require('./routes/parentalconsent'));
// Prise de rendez-vous (5 déc. 2026, phase 1) : page publique /rdv/<jeton> + API publique /api/rdv/<jeton> (sans compte, limitées en débit) et réglages d'une activité/pôle/secteur. Voir server/lib/rendezvous.js.
app.use(require('./routes/rendezvous'));
// Formulaires persistants de l'Offre 1 (9 septembre 2026) — indépendants du
// paiement, lus/écrits aussi bien pendant le parcours d'achat qu'après,
// depuis Réglages ou depuis le raccourci au-dessus des sous-projets épinglés.
app.use('/api', require('./routes/offerforms'));
app.use('/api', require('./routes/history'));
app.use('/api', require('./routes/import'));
app.use('/api', require('./routes/push'));
app.use('/api', require('./routes/announcements'));
app.use('/api', require('./routes/diag')); // mode diagnostic : mesures de mise en page, staging seulement
// Sondages (3 septembre 2026, 11ᵉ discussion) — socle générique réutilisable
// depuis plusieurs zones de l'app, voir server/lib/polls.js.
app.use('/api', require('./routes/polls'));
// Aide et suggestions (8 septembre 2026) — formulaire de contact envoyé par
// courriel via Resend, voir server/lib/mail.js et server/routes/feedback.js.
app.use('/api', require('./routes/feedback'));
// Flux calendrier des échéances de sous-projets (4 septembre 2026) — un
// calendrier iCalendar par utilisateur, auquel Apple Calendar et Google
// Agenda s'abonnent en lecture seule. DÉSACTIVÉ PAR DÉFAUT : les routes
// répondent 404 tant que NOESIS_CALENDAR_FEED=1 n'est pas posée côté
// hébergeur. Voir server/lib/calendarfeed.js.
//
// ⚠️ Doit rester monté sous /api : le catch-all plus bas renvoie index.html
// pour toute route non-API, et un lecteur de calendrier recevrait alors du
// HTML au lieu du flux.
app.use('/api', require('./routes/trade')); // Trade Tracker : lien d'entrée signé (module optionnel « trade »)
app.use('/api', require('./routes/calendar'));
app.use('/api', require('./routes/documenttasks'));
app.use('/api', require('./routes/changeproposals'));
app.use('/api', require('./routes/drive'));
app.use('/api', require('./routes/management')); // module « Management » (compte entreprise, un document JSON versionné ; refusé si inactif : modulegate.js)
app.use('/api', require('./routes/horaire')); // module « Horaire » (gestionnaire seul, refusé si le module est inactif : modulegate.js)
app.use('/api', require('./routes/compta')); // module « Comptabilité » (entreprise, lot 1 : journal, saisies, résultats ; refusé si le module est inactif : modulegate.js)
app.use('/api', require('./routes/compta-factures')); // Comptabilité, lot 7 : clients, factures, soumissions (server/lib/compta-factures.js)
app.use('/api', require('./routes/compta-versements')); // Comptabilité, lot 8 : versements à soi d'un Projet (journal + revenu provisoire de Capitale)
app.use('/api', require('./routes/compta-budget')); // Comptabilité, lot 9 : budget par catégorie, prévu contre réel, trésorerie prévue, seuil de rentabilité (estimations calculées du journal)
app.use('/api', require('./routes/compta-banque')); // Comptabilité, T06 : rapprochement bancaire par CSV (lignes de relevé locales, correspondances proposées, chaque ligne validée par l'utilisateur)
app.use('/api', require('./routes/compta-acces')); // Comptabilité, T07 : accès comptable en lecture seule (inviter un compte existant, retirer ; la garde de routes/compta.js fait respecter la lecture seule)
app.use('/api', require('./routes/compta-recus')); // Comptabilité : lecture automatique des reçus (préremplit le formulaire ; bloquée par défaut, variable RECUS_AUTO=1 ; fiche docs/fonctionnalites/comptabilite.md)
app.use('/api', require('./routes/patrimoine')); // volet Capital : comptes et actifs personnels, partage Total / Pourcentages (consentement daté)
app.use('/api', require('./routes/trade2')); // module « Trade » (Trade 2, lot 1 : portefeuille, positions, achats, historique ; refusé si inactif : modulegate.js)
app.use('/api', require('./routes/connexions')); // couche commune des connexions (OAuth/PKCE, jetons chiffrés, retrait réel) ; fournisseur fictif seulement : server/lib/connexions/
app.use('/api', require('./routes/capitale')); // Capitale lot 1 : activité rémunératrice, montants d'un quart (server/lib/capitale.js)

// Le service worker ne doit JAMAIS être servi depuis le cache du navigateur :
// c'est lui qui pilote la mise à jour de l'app sur les téléphones installés.
// S'il était mis en cache, un déploiement pourrait rester invisible pendant
// des jours. Même chose pour index.html et le manifeste.
//
// Ajout du 30 août 2026 (constaté par Emilien : aucun changement visible sur
// son téléphone après un simple rechargement) : app.js/styles.css/i18n.js
// n'avaient AUCUN en-tête Cache-Control explicite (comportement par défaut
// d'express.static plus bas) — sans max-age ni no-cache, un navigateur peut
// les garder en cache et les servir tels quels sans même revalider auprès du
// serveur (mise en cache heuristique), ce qui contournait complètement la
// stratégie "réseau d'abord" du service worker (public/sw.js), qui appelle
// bien fetch() à chaque fois mais reçoit alors une réponse déjà périmée
// renvoyée par le cache du navigateur avant même d'atteindre le serveur.
// "no-cache" (et non "no-store") est volontairement choisi ici : le fichier
// reste mis en cache, mais une revalidation (ETag/Last-Modified, déjà gérée
// par express.static) est obligatoire à chaque chargement — pas de course
// perpétuelle au réseau, juste plus de version périmée servie sans vérifier.
app.use((req, res, next) => {
  if (
    req.path === '/' ||
    req.path === '/index.html' ||
    req.path === '/sw.js' ||
    req.path === '/manifest.webmanifest' ||
    req.path === '/app.js' ||
    req.path === '/styles.css' ||
    req.path === '/i18n.js' ||
    req.path === '/theme-palette.js' ||
    req.path === '/qrcode.js' ||
    req.path === '/legal-en.js' ||
    req.path === '/offline-queue.js' ||
    // 18 oct. 2026 : /js/*.js et /css/*.css (objectifs-document-taches.js, etc.) n'avaient aucun en-tête : l'iPhone les gardait périmés (glissement/Modifications proposées jamais mis à jour).
    /^\/(js|css)\/[^/]+\.(js|css)$/.test(req.path)
  ) {
    // 20 oct. 2026 : /js/*.js et /css/*.css demandés avec ?v=<build> (posé par sendIndex) : l'URL change à chaque déploiement, donc cache long sûr (visites suivantes sans requête).
    res.set('Cache-Control', /^\/((js|css)\/|(app|styles|i18n|theme-palette|qrcode|legal-en|offline-queue)\.(js|css)$)/.test(req.path) && /^[0-9a-zA-Z_-]{1,40}$/.test(String(req.query.v || '')) ? 'public, max-age=31536000, immutable' : 'no-cache');
  }
  next();
});

// 18 oct. 2026 : index.html est servi avec ?v=<build> sur chaque /js/*.js et /css/*.css. Un en-tête no-cache n'efface pas une copie
// déjà gardée « fraîche » par l'iPhone (cache heuristique) : l'URL change à chaque déploiement, donc le fichier est rechargé.
const ASSET_BUILD = String(process.env.RAILWAY_GIT_COMMIT_SHA || process.env.RAILWAY_DEPLOYMENT_ID || Date.now()).slice(0, 12);
function sendIndex(req, res) {
  res.set('Cache-Control', 'no-cache');
  fs.readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8', (err, html) => {
    if (err) return res.status(500).end();
    res.type('html').send(versionHtml(html, PUBLIC_DIR, ASSET_BUILD));
  });
}
app.get(['/', '/index.html'], sendIndex);
app.use(express.static(PUBLIC_DIR));

// Toute route non-API renvoie l'app (navigation par onglets gérée côté client)
// Migration Express 5 (8 septembre 2026, chantier PR Dependabot "Bump express
// 4.22.2 → 5.2.1") : path-to-regexp v8 n'accepte plus le simple '*' comme
// motif de route, il faut nommer le joker ('/*splat'). Sans risque pour la
// racine '/' : elle est déjà servie plus haut par express.static(PUBLIC_DIR)
// (index.html comme fichier d'index par défaut), avant d'atteindre cette
// route de repli — vérifié par des tests isolés sur Express 4 et 5 avant
// d'appliquer ce correctif.
app.get('/*splat', (req, res) => {
  sendIndex(req, res);
});

// Gestionnaire d'erreurs (Loi 25, 30 oct. 2026) : journalise route, code et emplacement seulement, jamais le message ni le
// corps (une erreur d'analyse JSON recopie un extrait du corps dans son message). Voir server/lib/errorlog.js.
app.use(require('./lib/errorlog').errorHandler);

// HOST : en local on reste sur localhost ; sur un hébergeur il faut écouter
// sur toutes les interfaces (0.0.0.0), sinon le routeur du service ne voit
// jamais l'application. Mettre NOESIS_HOST=0.0.0.0 permet aussi de tester
// depuis un téléphone sur le même WiFi.
// Un rejet de promesse ou une exception non attrapée ne doit jamais tuer le processus (Railway : « Application failed to respond » sur tous les points d'accès pendant le redémarrage) : on journalise et on continue.
process.on('unhandledRejection', (reason) => { console.error('[processus] rejet non attrapé', reason); });
process.on('uncaughtException', (err) => { console.error('[processus] exception non attrapée', err); });
const PORT = process.env.PORT || 3000;
const HOST = process.env.NOESIS_HOST || (process.env.PORT ? '0.0.0.0' : 'localhost');
app.listen(PORT, HOST, () => {
  console.log(`Noèsis en écoute sur http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Version de l'app servie : ${APP_VERSION}`);
  require('./lib/envcheck').logAtStartup();
  require('./lib/envcheck').logRecoveryAtStartup();

  // Rappels avant l'échéance d'un sous-projet (4 septembre 2026, discussion
  // "Calendrier des clôtures") : 3 jours avant, puis la veille.
  //
  // Démarré APRÈS l'écoute, jamais avant : un balayage ne doit pas retarder
  // l'ouverture du port. Il ne fait rien tant que le Web Push n'est pas
  // configuré (clés VAPID), et rien non plus si NOESIS_DUE_REMINDERS=0.
  // Voir server/lib/duereminders.js.
  require('./lib/duereminders').startDueReminders();
  require('./lib/managementnotif').startManagementNotif(); // rappels Management (escalade, formations, résumé) ; NOESIS_MANAGEMENT_NOTIF=0 pour les couper

  // Planning d'objectifs annuel : report automatique des objectifs
  // hebdomadaires non atteints + publication AUTOMATIQUE du bilan de fin de
  // période dans le fil de discussion (décision d'Emilien, 12 septembre
  // 2026 — pas de bouton "Partager"). Démarré après l'écoute, même principe
  // que les rappels d'échéance ci-dessus. Voir server/lib/goals.js.
  require('./lib/goals').startGoalsSweep();

  // Sauvegarde chiffrée hors site (Cloudflare R2). Démarrée APRÈS l'écoute,
  // comme les rappels d'échéance ci-dessus : la première copie a lieu 2
  // minutes après le démarrage, jamais immédiatement.
  startBackupSchedule();

  // Abonnement Offre 1 (9 septembre 2026) : régénération mensuelle des
  // feuilles de route + révélation différée des tâches de remplacement.
  // Voir server/lib/subscriptioncron.js.
  require('./lib/subscriptioncron').startSubscriptionCron();

  // Trade : synchronisation quotidienne du courtier (opt-in par compte, ~6 h 30 America/Montreal). TRADE2_AUTOSYNC=0 coupe tout. Voir server/lib/trade2/autosync.js.
  require('./lib/trade2/autosync').startTrade2AutoSync();

  // Surveillance du dossier Drive (16 oct. 2026) : DRIVE_SYNC_INTERVAL_MIN (défaut 30, 0 = désactivé).
  require('./lib/drivesync').startDriveSync();

  // Recalcul des objectifs d'après le temps réel (7 oct. 2026) : PROPOSITIONS seulement, une fois par nuit
  // (heure de Montréal). Désactivable : GOALS_RECALC_CRON=off. Voir server/lib/goalsrecalc.js.
  require('./lib/goalsrecalc').startGoalsRecalcCron();

  // Staging seulement : remise à zéro unique des invites de test d'Emilien Staging (voir server/lib/stagingprompts.js).
  require('./lib/stagingprompts').resetStagingPromptsOnce();
  // Fermeture des comptes inactifs (Loi 25, 10 oct. 2026) : 24 mois sans connexion, avis puis rappel puis suppression. Voir server/lib/inactiveaccounts.js.
  require('./lib/inactiveaccounts').startInactiveAccountsCron();
  // Comptes dont l'arrivée n'est jamais terminée : supprimés après 7 jours (13 déc. 2026). Voir server/lib/unfinishedaccounts.js.
  require('./lib/unfinishedaccounts').startUnfinishedAccountsCron();
  // Annonce programmée (variables NOESIS_ANNOUNCE_*), sans effet si absentes.
  require('./lib/announcementschedule').startAnnouncementSchedule();
  // Staging seulement : copie nocturne prod → staging du compte d'Émilien (inactive sans PROD_COPY_SCHEDULE=1 ; simulation sans PROD_COPY_APPLY=1). Voir docs/produit/copie-prod-vers-staging.md.
  require('./lib/copie-prod-run').startCopieSchedule();
});
