# Audit de qualité de staging — détail (23 déc. 2026)

Demande de Gaspard : vue d'ensemble de chaque module de staging. Branche `claude/qualite-staging`, base `origin/staging@957757c`, **lecture seule** : aucun code modifié.
Résumé et inventaire : `docs/produit/qualite-staging.md`. Ce fichier garde le détail par module.

**Méthode et limites.** 8 agents en lecture seule (un par segment de fichiers), puis consolidation par le coordinateur. Les constats viennent des rapports des agents ; le coordinateur ne les a pas tous rejoués. Statut : **V** = lu dans le code ou exécuté par l'agent, **S** = supposé. Le dépôt cloné est peu profond (1 commit) : impossible de dater un chantier par fichier ; les dates viennent des commentaires et d'`etat.md`. Aucun test n'a été rejoué sur un vrai téléphone ni contre le vrai Questrade.

## 1. Arrêts obligatoires (décision requise, rien n'est corrigé)

| # | Module | Constat | Preuve | Décision |
|---|---|---|---|---|
| A1 | Compte / paiement | Supprimer un compte efface l'abonnement en base mais ne résilie pas l'abonnement Stripe : facturation sans compte (V, critique) | `accountdeletion.js`, `db.js:1027`, `profile.js:1203`, `inactiveaccounts.js:173` | Émilien : résiliation + remboursement |
| A2 | Communauté / Loi 25 | `GET /api/community/groups` répond sans session : prénom, nom, id des créateurs, tarifs ; `POST` anonyme → 500 (V) | `communities.js:34-50`, `routes/community.js:93-106` | Loi 25 : `requireAuth` sur `/community/*` |
| A3 | Légal | La politique v3.7 nie le paiement, ne cite ni Stripe ni Twilio, alors que le code les utilise si `OFFER_CHECKOUT_OPEN=1` (V) | `public/index.html` (politique) | Émilien + juriste |
| A4 | Capitale / Loi 25 | Un partage de patrimoine reste lisible après blocage ou désabonnement : reproduit (le destinataire lit 123 456 $) (V) | `patrimoine.js:187,220-235`, `routes/follows.js:278-330` | Émilien + coordinateur de Capitale |
| A5 | Capitale / paie | « Arrondi des heures » et « Définition du quart » enregistrés mais jamais lus par les calculs (V) | `capitale-reglages.js:10,53`, `capitale.js:18` | Émilien + coordinateur de Capitale : appliquer ou masquer |
| A6 | Loi 25 | `privacy-tables-test` : 11 tables non classées (`ai_call_log`, `email_codes`, `mes_releves`, `mes_variables`, `noesis_discussion(_lu)`, `rdv_move_ok`, `rdv_plat_links`, `sms_codes`, `user_events`, `user_oauth`) + 3 `PERSONAL_NO_FK` ; non exportés : fichiers de discussion, journal d'écritures IA, signalements, réservations (V) | `test/privacy-tables-test.js` | Émilien : effacement et export de chacune |
| A7 | Trade / Loi 25 | `trade_events_seen` (userId + titre, 30 j) ni effacée ni exportée ; `trade2_sync_log` sans durée de conservation (V) | `tradeevents.js:37-41,85`, `sync.js:28-31` | Émilien |
| A8 | Légal | Consentement parental = simple attestation (âge déclaré, courriel contrôlé par `includes('@')`) (V) | `offercheckout.js:153-162`, `parentalconsent.js` | Émilien + juriste |
| A9 | Loi 25 | L'id d'un compte supprimé reste dans l'historique d'autres membres (`changedBy`, `addedBy`, `setBy`) (S) | `tempsmembres.js:23-37`, `responsables.js` | Émilien |
| A10 | Paiement | Webhook : `checkout.session.completed` pour un compte supprimé → erreur de clé étrangère → 500 répétés côté Stripe (S) ; un seul `v1` lu (rotation de secret) | `stripewebhook.js:97-129`, `stripe.js:201-231` | Émilien |

Aussi à trancher : « semaine en cours » de la Feuille de temps = 7 jours glissants, alors que la Répartition du Chrono compte lundi→aujourd'hui (`stats.js:573-580`, `routes/stats.js:123`) ; le test `fonctionnel-vues-periodes.js:28` fige le glissant. Réglage « sans aperçu » des notifications (le texte des messages apparaît sur l'écran verrouillé, voulu par Émilien).

## 2. Défauts majeurs hors arrêts (corrigeables après demande)

| # | Module | Constat | Preuve | Zone / correctif |
|---|---|---|---|---|
| M1 | Hors ligne | Session ou chrono rejoué hors ligne refusé par le serveur au-delà de 48 h / 7 j, puis effacé du téléphone : session perdue (V) | `app.js:2980-2985`, `history.js:128`, `timer.js:93` | mode « rejeu » serveur, ou garder l'échec visible |
| M2 | Chrono | `startTime` toujours envoyé à l'arrêt : chrono oublié > 24 h bloqué ; le commentaire promet le contraire (V) | `app.js:3757`, `timer.js:195-198` | n'envoyer que si modifié |
| M3 | Sécurité | SSRF : `endpoint` push enregistré sans contrôle puis POSTé ; import calendrier externe filtré sur le texte seulement, redirections suivies, pas de plafond de taille (V) | `routes/push.js:56-64`, `externalcalendar.js:220-273`, `routes/calendar.js:215-221` | https obligatoire, refus des IP privées, plafond 2 Mo |
| M4 | Rendez-vous | La page publique envoie un courriel à une adresse saisie par un anonyme ; un anonyme peut saturer les créneaux d'un lien (V) | `rendezvous.js:457-480` | confirmer le courriel avant de bloquer le créneau |
| M5 | Compte | `set-pin` sans session : 3 faux codes verrouillent le compte d'autrui 30 min, en boucle (V) | `profile.js:1121-1146`, `auth.js:75-82` | exiger la session + limite par IP |
| M6 | Tâches | Semaine bornée en UTC : une tâche créée dimanche soir tombe dans la semaine suivante ; « Faites aujourd'hui » suit le fuseau du processus (V) | `goalstasks.js:378-393`, `goalstoday.js:11-49` | bornes America/Montreal |
| M7 | Tâches | `GET /goals/today` écrit en base (rééquilibrage) pour chaque activité (V) | `goalstoday.js:31-32` | déplacer vers une écriture |
| M8 | Trade 2 | La synchro supprime les positions Questrade absentes du retour : 0 compte reçu ou positions USD ignorées → positions effacées sans avertissement (code relu V, scénario non rejoué S) | `sync.js:153-157`, `connectors.js:260,339` | refuser si 0 compte, prévenir pour les USD |
| M9 | Connecteur IA | « Déconnecter tous les appareils » et le changement de mot de passe ne révoquent ni les jetons IA (même en écriture) ni la clé IA perso (V) | `routes/session.js:40`, `profile.js:636` | révoquer ou réauthentifier |
| M10 | Serveur | Dates et offsets invalides → 500 (`2026-13-45`, `weekOffset=999999999999`, `date[]`) (V, reproduit) | `stats.js:566-690`, `categorystats.js:79,194`, `routes/stats.js:177` | `isRealDay` partout, borner, 400 |

## 3. Mineurs et gains rapides (liste condensée)

- **Vouvoiement (R57), transversal, aucun test ne l'applique :** `routes/goals.js:704`, `aujourdhui.js:882`, `rendezvous.js:539`, `routes/rendezvous.js:48,58,69`, `push.js:103`, `manifest.webmanifest:4`, `offline.html:39`, `app.js:1002-1003,9604`, `modulegate.js:47`, `tempsmembres.js:121`, `routes/responsables.js:11`, `aikey.js` et autres (`routes/aikey.js:9`, `lib/aikey.js:61-76`, `aitokens.js:24`, `oauth.js:17`, `feedback.js:56,94`, `blockedwords.js:33`, `network.js:57`, `legalpages.js:29-41`, `connexion-ia.js:105-125` = texte de consentement), ancien Trade (`trade-tracker/public/js/app.js:41`, `screen-security.js`, `i18n.js`). `legalpages.js` promet aussi un lien de réinitialisation par courriel que le code n'envoie plus.
- **Serveur :** `X-Powered-By: Express`, pas de CSP, 404 d'API en HTML 200 (`index.js:91-111`) ; `currentPin` sans plafond de longueur avec `scryptSync` (`profile.js:1138`) ; erreurs 500 sans journal (`routes/compta.js:23-28`) ; `res.status(400).json({error: err.message})` (`routes/calendar.js:188`) ; `console.error` d'objets d'erreur entiers (`routes/goals.js:57`) ; `NOESIS_SESSION_SECRET` et `AI_KEY_SECRET` non surveillés (`envcheck.js:3`).
- **Dates :** créneau « 2:30 » inexistant offert le jour du changement d'heure (`rendezvous.js:103-113`) ; heure flottante/`TZID` d'un calendrier externe lue en UTC (`externalcalendar.js:94`) ; `tempsmembres.js:172` en UTC ; `compta.js:81` fixe America/Toronto ; doublon possible au rejeu dimanche soir (`app.js:2910,2952`) ; semaines maison (semaine 1 = premier lundi de janvier), pas ISO.
- **Fiabilité :** `INSERT` puis `DELETE` hors transaction à l'arrêt du chrono (`timer.js:226-231`) ; file hors ligne : toute réponse 2xx retire l'élément (portail captif) et pas d'id de profil (`offline-queue.js:201`, `app.js:184-198`) ; abonnements push morts jamais purgés hors 404/410 (`push.js:174-185`) ; synchro Questrade sans plafond de durée ; N+1 (`goalstoday.js:31`) ; lecture non bornée (`statsinsights.js:749`) ; plafond de 5 tâches générées seulement côté client (`documenttasks.js:27`, MAX_TASKS = 80).
- **Accessibilité statique :** `.saGh` `role="button"` sans `tabindex` (`stats-avance.js:496`) ; modale Compta sans focus, Échap ni `aria-labelledby` (`compta.js:276-284`), réutilisée par Factures, Budget, Capitale ; page publique de rendez-vous sans focus sur le titre à chaque étape ; peu d'`aria-` dans `aujourdhui.js` (16) et `taches-ligne.js` (2).
- **Comptabilité :** paiement d'achat antérieur à l'achat accepté (`compta.js:241-251`) ; `afterMin` vide → 0 (`tempsmembres.js:103`) ; pas de quota de justificatifs, export en base64 en mémoire (`dataexport.js:369`) ; net du Revenu ≠ net de paie de quelques cents ; Capitale : quarts d'une autre devise hors paie, `cashPct` ignore le type `cash`.
- **Trade 2 :** prix en cents entiers (écart max 0,5 ¢/action sous le cent) ; clé jeton non versionnée ; historique recalculé sans cache ; aucun test d'interface Trade 2.
- **Divers :** doublon `/css/taches-ligne.css` dans `sw.js:106-107` ; commentaires périmés « 5 min » (`routes/trade.js:2`, `trade.js:35`) ; code mort `calendrier-numeros.js:14` ; `GET /users/search` liste tous les comptes sans opt-out (à confirmer dans la politique) ; `attachments.js:25-38` accepte tout `data:` rendu en `href` (S).
- **Documentation en retard :** `etat.md` et `file-attente.md` disent « serveur rendez-vous sur claude/rdv-serveur, interface à brancher », or `rendezvous.js` (702 lignes), `routes/rendezvous.js` et `rdv-agenda.js` sont déjà sur staging (S, à confirmer par Gaspard). Aucune fiche dédiée Chrono, Statistiques ou hors ligne.

## 4. Santé des tests (V, exécuté)

Aucun échec n'est dû au réseau, à sqlite, à un port ou à `.env` ; le clone peu profond ne casse rien (seuls `gaspard-garde` et `guard-integrity` lisent git, verts).

| Commande | Résultat |
|---|---|
| `node test/run-tests.js` | 79 réussites, 53 lignes ✗ (la première lecture n'en voyait que 6 groupes) |
| `scripts/suite-verrouillee.sh` | 51 échecs / 287 réussites (52 à une autre exécution : `expansion-plan-course` instable) ; `BACKLOG.md:13` note 45 |
| `privacy-tables-test` | 14 FAIL (A6) : vrais défauts |
| `composants-garde-test` | 1 FAIL, 2 emplacements : `objectifs-page3.css:437`, `reglages.css:131` (`var(--glass-border)` au lieu de `var(--sep)`, R22/R29) ; passe par `public/` donc demande de fusion |
| `tests-orphelins` | script rc=0 ; le test `tests-orphelins-test` échoue : 6 tests verts absents de `SUITE_FILES` (activites-limite, date-reelle, deux-appareils, ia-absent-aucun-appel, mesures, telephone-verifie) |

Classement des 51 échecs :
- **A, horloge en dur (9, vérifié avec date simulée)** : `capture-objectifs-horizon` (8), `cal-externe-capacite` (1), dates `2026-12-14` codées en dur.
- **B, isolation (4)** : `diag-coller`, `echeance-demain`, `objectifs-trou`, `expansion-plan-course` : verts seuls, rouges en suite (« no such column: isoDate », dossier de données partagé) → `NOESIS_DATA_DIR = mkTmp()`.
- **B, tests périmés (5)** : `oauth-test` (flux v2), `trade-e2e` (mot de passe à changer), `trade-connexion-ui` (`setInterval` absent du contexte vm), `chrono-horloge` (3 ; fenêtre now-2h chevauche now-95 min), `verrou-test` (couleur en dur).
- **B, à trier un par un (17)** : `a11y-chrono-stats` (`#stopConfirmPanel` a `aria-label`, pas `aria-labelledby` ; `#stopCategoryPicker` absent), `innerhtml-statique` (`app.js:2184`, `barre-volets.js:77`), `langue-bascule` (9 textes FR sans EN ; le parcours Chromium est ignoré faute de Playwright Python), `ia-appels-doc`, `iacout` (colonne `estCost` absente de `db.js`), `etiquette`, `notif-liens`, `membres-client`, `expansion-*`, `barre-*`, `plus-paysage`, `popup-paysage`, `coller-champs`, `fonctionnel-basic-legal`.
- **B, obsolètes à confirmer (21)** : tests de création d'objectifs (`objectifs-creation`, `objectif-hebdo` 8 échecs, `objectif-niveau-parent`, `arbre-*`…) : assertions `js.includes("code exact")` sur `objectifs-creer.js` après refonte du flux (S) : ne pas corriger en bloc, Émilien dit quel flux fait foi.

Tests à créer (aucun n'existe) : garde R57 (tutoiement), flux `.ics`, SSRF, push, `duereminders`, rendez-vous au changement d'heure, `tasksHistoryForWeek` dimanche soir, plafond de 5 tâches côté serveur, accès anonyme à `/community/*`, suppression de compte avec abonnement actif, `trade_events_seen`, synchro à 0 compte, partage de patrimoine après blocage, unitaires de `period.js`, `weeklyavg.js`, `dates.js`.

## 5. Parcours à 390 et 360 px, accessibilité, règles R1 à R57

Mesuré par Chromium (Playwright Node), 390×844 et 360×740, jeu `dev-seed.js`, sur 12 écrans (Chrono, Graphique, Objectifs, Tâches, Communauté, Horaire, Capital, Comptabilité, Team, Trade, Réglages, Profil). Non couverts : sous-pages de Réglages, fenêtre d'activité, onglet Activité, Statistiques détaillées. Pas de thème clair (inexistant). Captures de l'agent : scratchpad de la session, non versionnées.

**Outil cassé :** `scripts/visual-check.py` est inutilisable tel quel : Playwright Python absent du bac à sable, et défaut réel du script (il appelle `verify-pin` avec le NIP 1234, mais le seed crée Émilien avec un courriel → 409 `needsCode` ; l'app affiche ensuite un verrou, un consentement et la fenêtre « type de chaque activité » avant le Chrono). La section « Vérification visuelle » de `CLAUDE.md` ne marche plus telle quelle.

| Grav. | Écran | Constat (V) | Correctif | Règle |
|---|---|---|---|---|
| majeur | Tâches (calendrier), Objectifs | `TMT.dateLocale` (`app.js:17016`) est une **fonction** passée comme locale (`aujourdhui.js:111,459`, `objectifs-creer.js:683,687`) : libellés « Dec 7 – Jan 3 » et « M T W T F S S » en anglais dans une app française | appeler `TMT.dateLocale()` aux 4 sites | français |
| majeur | tous | focus clavier supprimé (`outline:none; box-shadow:none`) sur `.cmpClose,.cmpRemove,.cmpEdit,.cmpSend,.menuBtn,.cmpNavArrow` (`composants.css:92-93`), `textarea.tasksText`, `#communitySearchInput` : aucun indicateur (WCAG 2.4.7) ; décision d'Émilien du 30 oct. (R37) sans substitut | `:focus-visible` discret sur le glyphe, sans cadre permanent (visuel : validation d'Émilien) | R37 / a11y |
| majeur | global | `maximum-scale=1` interdit le zoom pincé (`index.html:35`, WCAG 1.4.4) | le retirer | a11y |
| majeur | Objectifs, Chrono | à 360 px « Développement Noèsis » coupé dans la tuile ; texte rouge d'activité sur fond sombre à 2,8:1 (bande Chrono idem) | `overflow-wrap:anywhere`, texte de bande plus clair | R7, R16 |
| majeur | Tâches | 33 cibles de 36×36 (`.goalsCalDay`), `.cmpSend` 36, `.tasksText` 36 de haut, `.cmpNavArrow` 14×44 | zone de toucher 44 px (modèle `.cmpClose::after`) | R7, R25, R37 |
| majeur | Horaire, IA, Trade | tutoiement dans le texte visible : `horaire.js` (11 occurrences), `connexion-ia.js:105-125`, `aikey.js:61-76`, `objectifs-page1.js:749`, `objectifs-document-taches.js:498`, `trade2.js:1049`, `i18n.js` (« ton écran d'accueil », « Clique… ») ; les prompts IA sont hors règle ; `mcp.js:38` à trancher | vouvoiement | R57 |
| mineur | Communauté, Capital, Profil, Réglages, Trade, Horaire, Compta, Team | `.goalsDotBtn` 17×44, `#communitySearchInput` 42, `.profileSquareBtn`/`.menuBtn`/`#addProjectBtn` 32×32, `.activityEditPen` 26×26, `.caSubProjectBtn` 35, `.otSegBtn` 40 | zone de toucher partagée | R7 |
| mineur | Tâches, Communauté | `.calWeekNum` 10 px, `.meta` 12 px (< 13 px) ; `.tasksText` et `#profileDiscussionCommunityInput` sans `aria-label` | 13 px ; `aria-label` | R7 |
| mineur | Tâches, Communauté, Hors ligne | état vide « Écrivez votre tâche en bas » recouvert par la barre d'écriture ; « + » flottant masque la dernière publication ; toast « Hors ligne » recouvre le vide et n'est pas annoncé (`role=status` à vérifier) | marges basses ≥ 96 px ; `role=status` | R6 |
| mineur | Compta, Team, Horaire | onglets tronqués (« Bud… ») sans indice de défilement ; tableaux Horaire en défilement interne | fondu ou indice | R2 |
| gain rapide | Tiroir, Team | anglicismes « Management », « Team », « Trade » (R5 : un mot court, le même partout) | libellés (validation d'Émilien) | R5 |

Conforme (V) : aucun débordement horizontal de page (12 écrans, 2 largeurs) ; 0 erreur console, 0 requête 4xx/5xx ; 0 bouton-icône sans nom accessible ; `html lang="fr"` ; 13 règles `prefers-reduced-motion` ; les 31 ✕ HTML et ceux rendus sont `.cmpClose` (R13) ; hors ligne : le service worker recharge l'app (logo 3 s puis app) et le message est correct.
Performance : 107 requêtes à froid, ~4 Mo décodés (~1,1 Mo en Brotli), `app.js` 951 Ko, `styles.css` 205 Ko, 60 scripts non regroupés ; premier rendu 160 ms en local, 0,5 à 1 s au chargement ; cache `immutable` bon. Sur réseau mobile réel : supposé lent (S). 2 avertissements d'iframe `sandbox allow-scripts allow-same-origin` à justifier.
Limites : contraste calculé grossièrement, tabulation des 8 premiers éléments par écran, R1 à R9 et R40/R51 par échantillon visuel seulement, R2 (7 éléments) non mesuré.
