# TestFlight lié à STAGING (10 déc. 2026)

Objectif : valider le visuel dans l'app native sans toucher à la production ni à la fiche App Store.

## Séparation retenue
| | Production | Staging |
|---|---|---|
| Identifiant | `com.compagnienoesis.app` | `com.compagnienoesis.app.staging` |
| Nom / icône | Noèsis / icône normale | Noèsis STAGING / bandeau orange en bas (`scripts/icone-staging.js`) |
| Fiche App Store Connect | la fiche existante | une fiche À PART, jamais soumise à la revue |
| Contenu | paquet embarqué, serveur de production | site de staging chargé à distance |

Pourquoi une fiche à part : liste de builds distincte, aucune chance de soumettre ou d'envoyer à des testeurs externes un build « staging » (Apple refuse un site distant, guideline 4.2), et les deux apps coexistent sur l'iPhone (le cookie et les données restent séparés).

## Ce qui est fait côté dépôt (rien n'a été envoyé à Apple)
- `ios.yml` : `cible=staging` passe l'identifiant `.staging` à `xcodebuild` (`PRODUCT_BUNDLE_IDENTIFIER`), pose le nom et l'icône marqués, et un garde-fou échoue si l'identifiant ne correspond pas à la cible. Build numéro : `run_number + 100`, la série de la fiche staging est indépendante.
- `capacitor.config.js` : staging = `appId` `.staging`, nom « Noèsis STAGING ».
- Secrets : mêmes `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (déjà en place, par nom seulement).

## À faire par Émilien (Apple, rien ne peut l'être par Claude)
Déjà en place, ne pas refaire : compte Apple Developer (équipe 8GJ2X78MBT), clé API et secrets `ASC_*`, app TestFlight sur l'iPhone, fiche de production `com.compagnienoesis.app`. Seul le nouveau est ci-dessous (3 actions, points 1 à 3).
1. developer.apple.com > Certificates, IDs & Profiles > Identifiers > « + » > App IDs > App : description « Noesis Staging », Bundle ID explicite `com.compagnienoesis.app.staging`, aucune capacité (pas de notifications, pas d'associated domains).
2. App Store Connect > Apps > « + » > Nouvelle app : iOS, nom « Noèsis STAGING » (ou « Noesis Staging » si pris), langue principale français, identifiant `com.compagnienoesis.app.staging`, SKU `noesis-staging`. Ne remplir AUCUNE fiche boutique (ni captures, ni textes) et ne jamais cliquer « Soumettre pour examen ».
3. TestFlight de cette fiche > Test interne > créer un groupe « Staging interne » avec seulement Émilien (et Gaspard) ; laisser « Activer la distribution automatique des builds » DÉCOCHÉ ; aucun groupe externe.
4. Seulement si le premier build échoue sur un profil manquant : créer le profil « App Store » pour `.staging` dans le portail, ou vérifier le rôle de la clé API (App Manager ou Admin).

## Limites du build staging
- Clavier natif : `Keyboard.resize = none` (le clavier recouvre, la page ne se redimensionne pas) ; vérifier la barre d'écriture et les champs bas de page.
- Cookies : la session est celle du WebView, propre à l'app staging (connexion à refaire, séparée de la production et de Safari).
- Face ID par clé d'accès : désactivé en natif (clés WebAuthn liées au domaine) ; connexion par mot de passe seulement.
- Notifications : ni Web Push ni APNs ; aucune notification dans ce build.
- Pas de service worker : le hors ligne ne se teste pas ici ; le contenu est celui du dernier déploiement Railway staging (pas de nouveau build pour un changement de `public/` ou du serveur).
- Un nouveau build n'est nécessaire que si `mobile/`, `native-shell.js`, `prepare-ios.js` ou l'icône changent.

## Mode d'emploi (Émilien)
1. Une seule fois : faire les points 1 à 4 ci-dessus.
2. GitHub > Actions > « iOS » > Run workflow > cible = `staging`.
3. Attendre environ 15 minutes ; le build arrive dans la fiche « Noèsis STAGING » de TestFlight.
4. Installer ou mettre à jour par l'app TestFlight (groupe interne).
5. Ensuite, le contenu suit tout seul chaque déploiement de staging.
6. Jamais « Soumettre » sur cette fiche ; la production se lance avec cible = `production`.
