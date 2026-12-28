# Trade 2 : socle serveur (lot 1, 22 déc. 2026)

Module « Trade » (nom provisoire) dans le serveur TMT, distinct de `trade-tracker/` (non modifié). Maquette validée : `docs/trade/module-complet-maquette.html`. Aucun fichier `public/` à ce lot.

## Ce qui existe
- Module activable `trade2` (libellé « Trade ») : désactivé par défaut, activable seulement pour les ids de `TRADE2_ALLOWED_USER_IDS` (séparés par des virgules, lue à chaque appel ; vide = personne). **Exception staging (27 déc. 2026)** : quand `RAILWAY_ENVIRONMENT_NAME` vaut `staging`, tous les comptes y ont accès (le module reste éteint tant que le compte ne l'allume pas) ; en production la liste seule compte. Routes refusées sinon : 403 `module_off` (`server/lib/modulegate.js`).
- `server/lib/trade2/index.js` (tables, validation, accès base) et `server/lib/trade2/calc.js` (calculs purs, testables). Tout en cents entiers, CAD seulement.
- Tables : `trade2_positions` (symbole, nom, secteur, compte CELI|REER|CELIAPP|AUTRE, devise CAD, source manuel|questrade), `trade2_purchases` (date, quantité réelle, prix en cents, source), `trade2_prices` (symbole, date, prix ; **avec `userId`** : un prix saisi est personnel, il ne doit jamais valoriser le portefeuille d'un autre compte).
- Autres investissements (cash, or, argent, achats physiques) : lus dans `patrimoine_accounts` (kinds `invest`, `or`, `pieces`, `autre` ; `bank` = épargne, exclu). Aucune seconde table. Le partage Total/Pourcentages de Patrimoine est inchangé.
- Loi 25 : les trois tables sont classées dans `test/privacy-tables-test.js`, suppression en cascade, export sous la clé `trade2` (`server/lib/dataexport.js`).

## Routes (session obligatoire, données du compte connecté)
- `GET /api/trade2/portfolio` : total, courtier (valeur, coût, plus-value, rendement hors apports, par compte), autres investissements.
- `GET /api/trade2/positions` ; `GET /api/trade2/positions/:id` (avec achats : date, quantité, prix, coût, valeur, performance, prix moyen).
- `GET /api/trade2/allocation?by=sector|account` : groupes triés, `pct` à 2 décimales, somme exactement 100,00.
- `GET /api/trade2/history?freq=court|moyen|long&by=sector|account|value&symbol=` : court = 31 derniers jours (pas 1 j), moyen = 365 derniers jours (pas 7 j), long = du premier achat à aujourd'hui (≤ ~120 points) ; jour courant en `America/Montreal`. `by=value` ajoute les points d'achat. `returnPct` = rendement hors apports de la fenêtre (Dietz modifié). L'historique ne couvre que le courtier (les autres investissements n'ont pas de prix datés).
- `POST /api/trade2/positions`, `PUT|DELETE /api/trade2/positions/:id`, `POST /api/trade2/positions/:id/purchases`, `PUT|DELETE /api/trade2/purchases/:id` : saisie manuelle. La source est toujours `manuel` côté client ; une ligne `questrade` est en lecture seule (403).
- `PUT /api/trade2/prices` `{symbol, date, priceCents}` : prix saisi pour une valeur détenue (ajout au lot, nécessaire pour valoriser une position manuelle).

## Règles de calcul
Valeur = quantité × dernier prix connu (prix saisi/synchronisé, sinon prix du dernier achat). Coût d'un achat = round(quantité × prix). Un prix saisi l'emporte sur le prix d'un achat le même jour.

## Reste à faire (lots suivants)
Interface `public/` (lots 4 à 6), devises autres que CAD. (Experts : fait au lot 3, ci-dessous.)

Test : `node test/trade2-test.js` (dans `test/run-tests.js`).

## Limites connues du lot 1
- Le rendement (`returnPct`, Dietz modifié) vaut `null` quand les achats sont trop récents pour qu'il ait un sens (poids moyen sous 10 % des apports).
- La valeur d'une position est la quantité × le dernier prix connu (prix saisi ou prix du dernier achat) : un achat du jour à bas prix remplace le prix saisi de la veille.
- `PUT` d'une position remplace tout (pas de fusion) ; changer le symbole ne déplace pas les prix saisis.
- L'historique ne couvre que le courtier : les autres investissements (Patrimoine) n'ont pas de prix datés.
- Le message « module inactif » de `modulegate.js` est au tutoiement (ancien, hors lot) : à corriger en R57.

## Courtier Questrade, lecture seule (lot 2, 22 déc. 2026)
Serveur seulement (`server/lib/trade2/brokertoken.js`, `connectors.js`, `readonlyguard.js`, `sync.js`). Adapté de `trade-tracker/` (non modifié). Synchro sur demande de l'utilisateur (la synchro automatique quotidienne, opt-in, date du lot 8a ci-dessous).

### Routes (session, module `trade2` actif)
- `POST /api/trade2/broker/token {token}` : 16 à 512 caractères `[A-Za-z0-9._~+/=-]` (sinon 422). Chiffré AES-256-GCM (IV aléatoire, contexte lié au compte), un seul jeton par compte, le nouveau remplace l'ancien. Jamais renvoyé, journalisé ni repris dans une erreur. Sans `TRADE2_TOKEN_KEY` : 503 `broker_unavailable`, rien n'est stocké. Limite de débit : 10 par 10 min et par compte.
- `GET /api/trade2/broker/status` : `{connected, lastSyncAt, error?, renewToken?}` (`renewToken` : Questrade a refusé le jeton ; levé quand un nouveau jeton est enregistré).
- `DELETE /api/trade2/broker/token` : supprime pour de bon le jeton ET les positions, achats et prix de source `questrade` du compte. Jamais les saisies manuelles. Idempotent. Le journal est conservé (sans secret).
- `POST /api/trade2/sync` : une synchro à la fois par compte (409 sinon), 6 par 10 min (429). 409 sans jeton. Échec du courtier : 502 (`renewToken: true` si jeton refusé).
- `GET /api/trade2/sync-log?limit=50` (max 200, récent d'abord) : `{entries: [{at, kind, status OK|PARTIEL|ECHEC, message, itemsCount}]}`.

### Règles de synchro
- Comptes Questrade : TFSA = CELI, RRSP = REER, FHSA = CELIAPP, tout autre compte actif = AUTRE. Positions `source = 'questrade'` (lecture seule côté client, 403).
- Achats : seulement les transactions d'achat (ni ventes ni dividendes), idempotentes par `externalId` (empreinte de la ligne) : une re-synchro ne double rien. La quantité finale est toujours celle du courtier : la somme des achats est lue en base (jamais seulement la fenêtre de 365 jours), et l'écart est porté par une ligne `reprise` recalculée à chaque synchro (positive au prix moyen du courtier pour des titres détenus avant l'historique ; négative au prix moyen des achats pour des ventes : 100 achetés puis 40 vendus = 60). Les ventes ne sont pas reprises une à une.
- Prix : dernier prix du courtier dans `trade2_prices` (colonne `source`) ; un prix saisi à la main n'est jamais remplacé (une saisie manuelle repasse la ligne en `manuel`).
- Saisies manuelles : jamais écrasées ni supprimées. Une position manuelle de même (symbole, compte) l'emporte, la ligne du courtier est ignorée (statut PARTIEL). Une position synchronisée qui disparaît du courtier (vendue) est retirée, y compris une position USD déjà importée dont le taux n'est plus fourni (retirée à la synchro suivante).
- Cents entiers, CAD seulement : USD converti au taux du connecteur, sinon au taux de la Banque du Canada (lot 8a, ci-dessous) ; seule l'absence totale de taux fait ignorer la ligne avec un message au journal (statut PARTIEL).
- Journal sans secret : seuls les messages construits par le code sont repris, toute autre erreur devient « Erreur inattendue ».
- Loi 25 : `trade2_broker_tokens` (cascade, jamais exporté) et `trade2_sync_log` (cascade, exporté sous `trade2.syncLog`) classées dans `test/privacy-tables-test.js`.

### Variables d'environnement
- `TRADE2_TOKEN_KEY` : clé de chiffrement des jetons (>= 16 caractères), à définir sur Railway ; la changer rend les jetons existants illisibles (l'utilisateur recolle le sien).
- `TRADE2_BROKER` : valeur explicite recommandée en production : `questrade`. Le mode `demo` est refusé quand `NODE_ENV=production` (erreur claire). Valeurs : `demo` (données fictives, aucun réseau) ou `questrade`. Par défaut : Questrade si `NODE_ENV=production` ou sur Railway, démonstration ailleurs (tests, poste de dev). Test : `node test/trade2-questrade-test.js`.

### Exploitation et limites
- Le journal de synchro est conservé après la suppression du jeton (sans secret, exporté sous `trade2.syncLog`, supprimé avec le compte).
- Limites de débit et verrou « une synchro à la fois » : en mémoire du processus, donc valables pour UNE seule instance du serveur.
- Les requêtes vers Questrade n'acceptent aucune redirection (`redirect: 'error'`, l'URL de renouvellement contient le jeton). La session d'accès en mémoire est vidée à chaque enregistrement ou suppression de jeton.

## Experts (lot 3, 22 déc. 2026)
Code : `server/lib/trade2/experts.js` ; routes sous `/api/trade2` (session, module actif) ; test : `node test/trade2-experts-test.js`.

**Règles de partage**
- La comparaison est une OPTION personnelle, désactivée par défaut (`PUT /prefs {compareEnabled}`, `GET /prefs`). Désactivée : toute route côté abonné (`/experts*`) répond 403 `compare_off`, même pour un abonnement déjà accepté. Les routes côté expert (`/expert/*`) ne dépendent pas de l'option.
- Un « expert » est un utilisateur qui active le partage (`PUT /expert/settings {enabled:true, consent:true, displayName, mode}`) ; désactiver (`enabled:false`) efface aussi ses abonnés. On peut suivre plusieurs experts (50 au plus ; 500 abonnés et demandes par expert).
- L'expert choisit le mode : `invitation` (il accepte chaque demande, `consentAt` = date d'acceptation) ou `code` (quiconque a le code est accepté d'emblée, `consentAt` = date de l'adhésion ; le code remis vaut consentement). Il peut changer de mode, régénérer le code (`regenerateCode:true` ; l'ancien devient invalide, les abonnés actuels restent), voir ses abonnés (PRÉNOM seulement, jamais le nom de famille, y compris dans l'export ; statut, dates), accepter, refuser (la demande est supprimée) ou retirer un abonné : l'accès est coupé immédiatement. Un abonné se retire par `DELETE /experts/:id`, TOUJOURS permis, même option désactivée (Loi 25) ; option désactivée, `GET /experts` ne renvoie que l'identifiant et les dates (aucune donnée d'expert).
- Identifiant public : chaque expert a un `publicId` (12 caractères aléatoires, créé à l'activation, renouvelé avec le code) ; toutes les routes `:id`, les réponses et la demande en mode invitation l'utilisent, l'identifiant de compte (`users.id`) ne sort jamais du module. Migration additive : un expert existant reçoit son `publicId` au démarrage.
- Consentement de l'abonné : `consent: true` obligatoire dans `POST /experts/follow` (code ou invitation), daté dans `followerConsentAt` ; `consentAt` reste la date d'acceptation par l'expert (ou d'adhésion en mode code).
- Code : `TR-XXXX-XXXX-XXXX-XXXX` (16 caractères sur 32 symboles = 80 bits, aléatoire fort). Stocké sous forme d'empreinte SHA-256 seulement, comparé à temps constant sur toutes les empreintes, jamais exporté ; renvoyé en clair UNE SEULE fois (création ou régénération). Casse, espaces et tirets tolérés à la saisie. Essais limités à 10 par 10 minutes et par personne (429, y compris pour le bon code pendant le blocage ; en mémoire du processus : une seule instance). Code inconnu, mode `invitation`, ou code de soi-même : même réponse 404 « Code inconnu ou invalide. ».
- Ce que voit un abonné accepté : les POSITIONS de l'expert, une ligne par symbole tous comptes confondus (symbole, nom, secteur, poids en % des positions, montant, quantité, prix, prix moyen, coût, gain, performance), la répartition par secteur, et pour chaque valeur ses dates et prix d'achat. Jamais : identité autre que le nom d'affichage, type de compte, origine des données, autres investissements Patrimoine, jeton, synchronisation, journal. Les pourcentages viennent de `calc.percentages` (somme = 100).
- Aucune fuite : non-abonné, demande en attente, expert inexistant, expert dont le module est désactivé, ou abonnement retiré = même 404 « Expert introuvable. ». On ne peut pas se suivre soi-même.

**Routes**
`GET|PUT /prefs` ; `GET|PUT /expert/settings` ; `GET /expert/followers` ; `POST /expert/followers/:id/(accept|refuse)` ; `DELETE /expert/followers/:id` (`:id` = numéro de l'abonnement) ; `GET /experts` (suivis + demandes en attente) ; `POST /experts/follow {code}` ou `{expertId}` (invitation ; réponse `status` `accepted` ou `pending`) ; `DELETE /experts/:id` ; `GET /experts/:id/portfolio` ; `GET /experts/:id/positions/:symbol` ; `GET /experts/:id/compare`.

**Écarts** (`compare`) : `globalGapPct` = demi-somme des écarts absolus par secteur (50/50 contre 35/65 = 15) ; `bySector` : % de moi et de l'expert, différence en points, triés par écart décroissant ; `byValue` : seulement les valeurs que JE détiens, % des deux côtés, triées par écart absolu croissant (les plus proches d'abord), puis celles que l'expert n'a pas (`expertHolds:false`). Seules les positions comptent (pas les autres investissements).

**Données** (cents entiers, cascade, Loi 25) : `trade2_prefs`, `trade2_experts` (userId, displayName, mode, codeHash, createdAt), `trade2_follows` (expertId, followerId, status, consentAt, UNIQUE). Exportées sous `trade2` (`prefs`, `expert`, `expertFollowers`, `expertsFollowed`), jamais le code ni son empreinte. La suppression d'un compte efface ses abonnements des deux côtés.

**Limites** : le `publicId` de l'expert est à communiquer hors application en mode invitation ; `globalGapPct` plafonne à 50 quand je n'ai aucune position (tout l'écart vient de l'expert) ; la limite d'essais est en mémoire ; les prix sont ceux saisis ou synchronisés par l'expert (sa dernière synchro), non temps réel.

### Mode expert contrôlé (lot 7a, 23 déc. 2026, demande de Gaspard)
Serveur (lot 7a) puis interface (lot 7b, `public/js/trade2.js`, texte d'avertissement dans `docs/trade/mode-expert-avertissement.md`, checklist `trade2-ui5-checklist.md`). Test serveur : `node test/trade2-expert-v2-test.js`.
- **Visibilité** : `hiddenSymbols` (symboles, mêmes règles que `cleanSymbol`) et `hiddenSectors` (1 à 40 caractères, comparés sans tenir compte de la casse), 200 entrées au plus chacune, en JSON validé et dédoublonné. Tout le reste est masqué ENTIÈREMENT (portefeuille, répartition, positions, achats, comparaison, détail : une position masquée répond le même 404 qu'une position inexistante). Les positions masquées sont retirées AVANT tout calcul : les pourcentages portent sur la seule partie visible (somme = 100), aucun total ni « reste » n'est renvoyé. `compare` restreint aussi MA vue au même périmètre (`scope: 'visible'`), sinon « l'expert n'en détient pas » trahirait ce qu'il cache.
- **Montants ou pourcentages** : `showAmounts` (défaut `false`). En pourcentages, les réponses n'ont AUCUNE clé de montant, quantité, prix ni coût (poids, performance en % et dates d'achat seulement ; le détail d'une position ne donne que les dates d'achat). Avec `showAmounts: true` : valeur, quantité, prix, prix moyen, coût, gain, et pour chaque achat quantité et prix. Dans tous les cas, jamais de total du portefeuille.
- **Délai** : `delayHours`, entier de 0 à 720 (défaut 24). Les abonnés voient le portefeuille tel qu'il était à la date limite. Règle PRUDENTE (23 déc. 2026) : un achat n'a qu'une date, sans heure ; la date limite est donc le jour (America/Montreal) PRÉCÉDANT le jour de « maintenant moins `delayHours` heures », de sorte que le délai réel est TOUJOURS d'au moins `delayHours` (délai 24 h : un achat du jour D devient visible le jour D+2 à 00 h, soit entre 24 h et 48 h ; délai 0 : vue actuelle). Quantités, valeurs et dernier prix connu sont calculés à cette date. `compare` utilise la même vue pour l'expert (`expertAsOf`, `delayHours`) ; la mienne reste actuelle. Un délai plus long que l'historique donne un portefeuille vide (200, sans erreur).
- **Reconnaissance** : `EXPOSURE_ACK_VERSION` (1), exposée par `GET /expert/settings` (`exposureAckVersion`, aussi quand le partage est inactif) pour que le client affiche le texte. `PUT /expert/settings` exige `exposureAck: true` ET `exposureAckVersion` = version courante pour : activer le partage, passer au mode `code`, passer de pourcentages à montants, réduire le délai ; sinon 400 `exposure_ack` (message en vouvoiement). Enregistrés : `exposureAckAt` et `exposureAckVersion` (preuve, Loi 25). Revenir aux pourcentages, allonger le délai, masquer davantage ou quitter le mode code ne demande rien. Un ancien expert (sans reconnaissance) reste actif : `ackRequired: true`, et ses abonnés ne voient que des pourcentages avec un délai d'au moins 24 h (réglages effectifs `effectiveShowAmounts`, `effectiveDelayHours`) jusqu'à reconnaissance, y compris si le texte est révisé (version supérieure). Jamais d'activation implicite.
- **Séparation** : le mode expert n'expose jamais Patrimoine, jeton, synchro ni journal ; un partage Patrimoine (Capitale) n'active jamais le mode expert ni un abonnement, et inversement (testé : les routes `/patrimoine` renvoient la même chose avant et après).
- **Loi 25** : colonnes additives idempotentes de `trade2_experts` (`hiddenSymbols`, `hiddenSectors`, `showAmounts`, `delayHours`, `exposureAckAt`, `exposureAckVersion`), exportées sous `trade2.expert` (jamais le code ni son empreinte), supprimées en cascade avec le compte.
- **Limites** : démasquer des positions élargit l'exposition mais ne demande pas de reconnaissance (seules les quatre actions ci-dessus l'exigent) ; avec `showAmounts: true`, les montants des positions visibles se recoupent avec les cours publics ; le délai est au jour, pas à l'heure ; une position masquée par secteur ou symbole l'est aussi dans ma comparaison.

- Secteurs masqués : comparaison insensible à la casse ET aux accents (« Energie » masque « Énergie »).

## Lot 8a (serveur, 24 déc. 2026, demandes de Gaspard)
Tests : `node test/trade2-v8-test.js` (dans `test/run-tests.js`). Aucun appel réseau en test (client HTTP du taux injecté, connecteur factice). Rien dans `public/` (lot client à part).

### 1. Positions en dollars US (`server/lib/trade2/fx.js`)
- Questrade ne fournit pas de taux : la synchro lit le taux USD/CAD de la Banque du Canada (API Valet publique, `https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=5`, sans clé). Client injectable (`fx.setHttp`), délai d'attente de 5 s, aucune redirection, adresse limitée à `www.bankofcanada.ca/valet/`.
- Cache en base 12 h dans `trade2_fx(date, rate, fetchedAt)` (table PARTAGÉE, non personnelle). Panne : repli sur le dernier taux connu (signalé au journal) ; aucun taux du tout : la ligne USD est ignorée, statut PARTIEL, message « taux de change USD/CAD introuvable, réessayez plus tard ». Les positions USD déjà importées ne sont alors PAS retirées (panne passagère).
- Un taux fourni par le connecteur (démonstration) reste prioritaire et supprime tout appel. Plus de PARTIEL pour la seule raison « USD sans taux ».
- Conversion : achats USD au taux de LEUR date s'il est connu (jour ouvrable précédent, 7 jours au plus ; les taux s'accumulent par les appels, 5 observations à chaque fois), sinon au taux du jour ; positions (prix, prix moyen) au taux du jour. Un achat déjà synchronisé n'est jamais reconverti (idempotence par `externalId`). Le taux utilisé est écrit au journal (`sync_log`, sans secret) : « USD converti(s) au taux USD/CAD 1,3712 (Banque du Canada, 2026-12-22) ».
- Devise d'origine : nouvelle colonne additive `trade2_positions.originCurrency` (`'USD'` ou `null`), exposée comme `originCurrency` dans les positions ; `currency` reste `CAD` (les montants sont toujours en CAD). **Limite** : le coût d'une position sans achats détaillés (ligne de reprise) est converti au taux du jour ; l'historique des taux antérieurs à la première synchro n'est pas reconstitué.

### 2. Historique des autres investissements
- Table personnelle `trade2_snapshots(userId, date, othersCents, PK(userId, date))`, cascade, exportée sous `trade2.snapshots`. Écrite paresseusement : à la lecture du portefeuille (`/portfolio`) et de l'historique (`/history`), et par la synchro (manuelle ou automatique) ; une seule ligne par jour et par compte (upsert du jour : le dernier montant du jour l'emporte). Rien n'est écrit tant que le compte n'a aucun autre investissement et aucun instantané antérieur.
- `/history` (par secteur ou compte) ajoute `others: { key: 'autres-investissements', label, startsAt, points }` et `points` (le total) inclut les autres investissements, pour court, moyen et long. **L'historique démarre au premier instantané** : avant, la série est vide (`startsAt: null` ou points absents) et le total est celui du courtier seul ; aucune reconstitution inventée. `series` (courtier) et `returnPct` (courtier seulement) sont inchangés ; `by=value` n'a pas de série « autres ». La fenêtre « long » démarre au plus ancien entre le premier achat et le premier instantané.
- Après suppression globale, une nouvelle lecture du portefeuille peut recréer un instantané (nouvelle activité).

### 3. Synchronisation automatique quotidienne (opt-in)
- Préférence `autoSync` (défaut `false`) dans `trade2_prefs` : `GET|PUT /api/trade2/prefs` `{ compareEnabled?: bool, autoSync?: bool }` (au moins une clé, chacune booléenne, sinon 400 ; une clé absente garde sa valeur).
- `server/lib/trade2/autosync.js` (modèle `subscriptioncron.js`, `node-cron`) : une fois par jour à 6 h 30 America/Montreal, pour les comptes avec jeton non refusé ET `autoSync` ET module Trade actif. Démarrée par `server/index.js` après l'écoute ; rien ne démarre au chargement du module (`runDaily({ now, syncFn })` est testable, horloge injectable). Interrupteur global : variable `TRADE2_AUTOSYNC=0` (ni minuterie ni exécution).
- Même fonction `sync.sync` (verrou « une synchro à la fois » par compte, journal sans secret). Journal `kind = 'auto'` ; `status` compte aussi les synchros auto (`lastSyncAt`, `error`) ; jeton refusé : `renewToken: true` dans `GET /broker/status` et le compte n'est plus éligible jusqu'à un nouveau jeton. Limite de débit : seau SÉPARÉ `auto` (2 par 6 h par compte) : le quota des synchros manuelles n'est jamais consommé. Au plus une exécution par compte et par jour : la date est retenue dans `trade2_prefs.autoSyncDate` AVANT l'appel (un échec n'est pas relancé le jour même).
- **Limites** : pas de rattrapage si le serveur est arrêté à 6 h 30 (la synchro suivante a lieu le lendemain) ; les comptes sont traités un par un ; une synchro manuelle en cours pour le compte fait sauter l'exécution du jour.

### 4. Ligne « Investissement » de Patrimoine (« juste garder le montant »)
- Après chaque synchro, saisie, modification ou suppression de position, d'achat ou de prix, après suppression du jeton, et à la lecture du portefeuille, Trade met à jour UNE ligne de `patrimoine_accounts` du compte : nom « Trade (courtier) », kind `invest`, `valueCents` = valeur actuelle du portefeuille courtier, source `trade2`, aucune quantité ni détail. SQL direct dans Trade (`patrimoine.js` inchangé) ; aucune contrainte ni vue de Patrimoine ne dépend de `source` (champ libre, simplement renvoyé). Portefeuille courtier vide (ou valeur nulle) : la ligne est supprimée.
- Pas de double comptage : `loadOthers` (et l'export Trade, `others`) EXCLUT la source `trade2` ; les totaux, la répartition et les instantanés de Trade ne comptent jamais cette ligne. Patrimoine la compte une fois, comme tout placement ; l'export Loi 25 Patrimoine l'inclut. Elle ne rejoint AUCUN partage automatiquement (l'inclusion automatique est interne à `patrimoine.js`) : l'utilisateur la coche s'il le souhaite.
- Si l'utilisateur modifie ou supprime la ligne dans Patrimoine, Trade la remet au bon montant au prochain passage (ligne gérée par Trade). Les comptes à 200 lignes (plafond de Patrimoine) n'en reçoivent pas.

### 5. Suppression globale des données Trade (irréversible)
- `GET /api/trade2/data/summary` : compteurs de ce qui serait effacé (`positions`, `purchases`, `prices`, `snapshots`, `syncLog`, `brokerToken`, `preferences`, `expertSettings`, `expertFollowers`, `followedExperts`, `patrimoineLine`, `total`) et `kept`.
- `DELETE /api/trade2/data` avec corps `{ "confirm": "SUPPRIMER" }` EXACT (sinon 400 `confirm_required`, message en vouvoiement ; rien n'est effacé). Session obligatoire, module actif, données du seul compte connecté. Limite : 5 par 10 minutes (429). Une synchro en cours pour le compte : 409.
- Une seule transaction : jeton chiffré, journal de synchro, positions et achats, prix, instantanés, préférences (dont `autoSync`), réglages d'expert (ses abonnés sont retirés), abonnements du compte aux experts, ligne « Trade (courtier) » de Patrimoine (source `trade2`). Réponse : `{ ok, deleted: {compteurs}, kept }`. Idempotent : le second appel renvoie 200 avec tous les compteurs à 0.
- **Conservés** : le compte, toutes les autres lignes de Patrimoine (les « autres investissements » saisis restent, à supprimer dans Patrimoine) et leurs partages, la table partagée des taux (`trade2_fx`). Rien de personnel n'est journalisé.

### Loi 25 (lot 8a)
`trade2_snapshots` classée PERSONAL (cascade, export `trade2`) et `trade2_fx` NON_PERSONAL dans `test/privacy-tables-test.js` ; `autoSync` et `autoSyncDate` exportés avec les préférences ; `originCurrency` exporté avec les positions. Migrations additives idempotentes (`CREATE TABLE IF NOT EXISTS`, `hasCol`).

### Lot 8a, correctifs de relecture
- Les GET `/portfolio` et `/history` ÉCRIVENT (ligne Patrimoine « Trade (courtier) », instantané du jour), mais le PREMIER instantané n'est créé que si le compte a des positions ou un jeton Trade : après une suppression globale, une simple lecture ne recrée rien. La ligne Trade est supprimée quand le portefeuille courtier est vide, et RECRÉÉE au passage suivant si elle est supprimée côté Patrimoine alors que des positions existent.
- Synchro automatique : la réservation du jour est atomique (`UPDATE ... WHERE autoSyncDate IS NULL OR <> jour`, synchro lancée seulement si une ligne change : plusieurs instances Railway, une seule synchro). Jeton et `autoSync` sont revérifiés juste avant de réserver et avant tout journal : si le compte a été supprimé entre-temps, aucune ligne de journal n'est écrite. Pas de rattrapage si le serveur est arrêté à 6 h 30 (prochaine synchro le lendemain).

## Connexion Questrade par bouton (lot 9, OAuth 2.0, code d'autorisation)
Le bouton « Connecter Questrade » s'ajoute au collage du jeton, qui RESTE (repli : si le flux ne marche pas, on revient au jeton à aller chercher dans le portail API Questrade). Code : `server/lib/trade2/oauth.js`, routes dans `server/routes/trade2.js`, échange par le connecteur Questrade (`exchangeCode`, `connectors.js`). Test : `node test/trade2-oauth-test.js`. Textes de l'écran : `questrade-connexion-texte.md` (proposés, à valider par Émilien).

### Variables d'environnement (Railway)
- `TRADE2_QT_CLIENT_ID` : clé publique (client_id) de l'application enregistrée chez Questrade.
- `TRADE2_QT_REDIRECT_URI` : adresse de retour EXACTE enregistrée chez Questrade, `https://<hôte>/api/trade2/broker/oauth/callback` (jamais déduite de l'en-tête Host ; https obligatoire, http seulement vers localhost pour les essais).
- Sans l'une des deux, ou sans `TRADE2_TOKEN_KEY` : flux indisponible, `status` renvoie `oauthAvailable: false`, le bouton n'apparaît pas, le collage du jeton reste. Le secret client n'est pas utilisé (facultatif chez Questrade).

### Enregistrer l'application chez Questrade (une fois par environnement)
1. Se connecter au portail Questrade, ouvrir l'API Centre (« API centre »), créer une application personnelle.
2. Activer le flux « code d'autorisation » (OAuth), cocher les droits de LECTURE seulement (comptes, positions, activités) : jamais d'ordres.
3. Dans « Redirect URI », saisir l'adresse EXACTE : staging `https://web-staging-6d1b.up.railway.app/api/trade2/broker/oauth/callback`, production l'adresse de `main` (une application ou une adresse par environnement ; Questrade compare caractère par caractère).
4. Copier la clé de l'application (client_id) dans `TRADE2_QT_CLIENT_ID` ; mettre l'adresse de retour dans `TRADE2_QT_REDIRECT_URI` ; redéployer.
5. Vérifier : `GET /api/trade2/broker/status` renvoie `oauthAvailable: true` ; le bouton apparaît dans « Courtier Questrade ».

### Routes
- `GET /api/trade2/broker/oauth/start` (session, module actif ; 503 `broker_unavailable` sans `TRADE2_TOKEN_KEY`, 503 `oauth_unavailable` sans configuration ; 10 par 10 min et par compte, 429) : crée un `state` (32 octets aléatoires, base64url), le stocke HACHÉ (SHA-256) dans `trade2_oauth_states` avec le compte et une expiration de 10 min, et renvoie `{ url }` : `https://login.questrade.com/oauth2/authorize?client_id=…&response_type=code&redirect_uri=…&state=…`. Aucun jeton n'est demandé. Au plus 5 départs en attente par compte (les plus anciens sont retirés) ; les états expirés sont nettoyés à chaque départ et à chaque retour.
- `GET /api/trade2/broker/oauth/callback?code=…&state=…` : l'utilisateur revient de Questrade DANS SON NAVIGATEUR (cookie de session `SameSite=Lax` : envoyé à une navigation de premier niveau). Déclarée avant `requireAuth` : sans session, redirection vers l'accueil avec `reason=expired` (jamais une page JSON) ; module inactif : 403 (`modulegate.js`). Vérifie le `state` (haché, non expiré, DE CET UTILISATEUR, usage unique), échange le code côté serveur, enregistre le jeton de renouvellement chiffré (remplace l'ancien, `needsRenew` levé), garde l'accès en mémoire, puis répond 302 vers `/?trade2=connected` ou `/?trade2=error&reason=denied|expired|exchange|unavailable`. `Cache-Control: no-store` et `Referrer-Policy: no-referrer` sur les deux routes. 20 retours par 10 min et par compte.
- `GET /api/trade2/broker/status` : ajoute `oauthAvailable` (booléen ; rien de la configuration n'est révélé).
- Raisons : `denied` (paramètre `error` : refus de l'utilisateur), `expired` (aucun départ correspondant, expiré, déjà utilisé, autre compte, ou pas de session), `exchange` (code absent ou mal formé, Questrade refuse ou répond de façon invalide, `api_server` hors `https://*.questrade.com`), `unavailable` (configuration ou clé absente, trop de retours).

### Sécurité
- Le code n'est échangé que contre un départ de ce compte (« refuse tout code sans départ ») ; il est à usage unique : ni journalisé, ni repris dans une erreur, ni dans la redirection (jamais de jeton, code ou state dans l'adresse). Un échange échoué n'est jamais retenté (le code est consommé).
- `readonlyguard.js` : le grant `authorization_code` est accepté seulement sur `login.questrade.com/oauth2/token`, en GET, avec EXACTEMENT `grant_type`, `code`, `client_id`, `redirect_uri` (chacun une fois, formats validés, pas de fragment) ; rien d'autre n'est ajouté à la liste blanche.
- `trade2_oauth_states` : table personnelle (cascade), jamais exportée (le state ne sort pas, même haché), effacée avec le compte, par « Retirer Questrade » et par la suppression globale (non comptée dans le résumé : état transitoire de 10 min).
- Le `state` est TOUJOURS exigé (aucun repli sans lui : un retour sans `state` permettrait de poser le code d'un tiers sur la session d'une victime). Sans `state`, ou avec un `state` inconnu, expiré ou d'un autre compte : `expired`, rien n'est consommé ni supprimé. Un refus (`error`) sans `state` ne supprime aucun départ. Si Questrade ne renvoie pas le `state`, le flux par bouton ne fonctionne pas et on revient au collage du jeton (repli prévu).

### Variable de TEST (jamais active en production)
`TRADE2_TEST_QT_ORIGIN` (ex. `http://127.0.0.1:4010`) : les requêtes vers Questrade, une fois validées par le garde-fou, sont envoyées à un FAUX Questrade local. Ignorée si `NODE_ENV=production`, sur Railway, si `TRADE2_BROKER=questrade` est explicite ou si le serveur écoute sur une interface publique (`NOESIS_HOST` non local, ou `PORT` défini sans `NOESIS_HOST`), et limitée à `localhost` / `127.0.0.1` en http. Servie aux essais bout en bout (faux serveur local) et à `test/trade2-oauth-test.js`.

### Client (`public/js/trade2.js`)
- Mise en route (étape Questrade) et écran « Courtier Questrade » : si `oauthAvailable`, phrase de consentement, bouton principal « Connecter Questrade » (« Reconnecter » si connecté) et action secondaire « Coller un jeton à la place » (révèle le champ du jeton ; le bouton de connexion devient alors secondaire). Au toucher : `GET /broker/oauth/start` puis `window.location.assign(url)` (adresse vérifiée : `https://login.questrade.com/`) ; bouton inactif et « Ouverture de Questrade… » pendant la requête ; erreurs 503, 429 et réseau lisibles.
- Retour (`handleReturn`) : au chargement, `?trade2=connected` ou `?trade2=error&reason=…` ; l'adresse est nettoyée aussitôt (`history.replaceState`, les autres paramètres comme `?notif=` sont conservés). Quand les modules sont connus (session) et le module actif (attente d'environ 20 s), la page Trade s'ouvre : « Questrade est connecté. » puis la première synchronisation (même fonction que le bouton) ; en erreur, le message reste affiché (il n'expire pas : l'écran de verrouillage peut retarder l'affichage). Sans session ni module actif : seulement le nettoyage.

### Limites
- Limites de débit en mémoire du processus (une seule instance).
- Questrade n'a pas de secret client côté application mobile/navigateur : seul le code d'autorisation à usage unique protège l'échange.
- Le jeton de renouvellement obtenu a la même durée de vie que celui collé à la main (renouvelé à chaque usage) ; si Questrade le refuse plus tard, l'écran propose de se reconnecter ou de coller un jeton (`renewToken`).
- Non testé contre le vrai Questrade : tout le parcours est vérifié avec un faux Questrade local ; le premier essai réel est à faire sur staging après l'enregistrement de l'application.

## Dividendes, rendement et frais payés (lot 1 de la mission du 28 déc. 2026, serveur seulement)
Code : `server/lib/trade2/dividends.js` (saisie, lecture, import Questrade), `calc.js` (`xirr`, `irr`, `twr`), tables dans `index.js`. Test : `node test/trade2-dividendes-test.js` (dans `test/run-tests.js`). Aucun fichier `public/` à ce lot (l'interface est un lot séparé).

### Règle AMF : faits seulement
Trade montre ce qui a été versé, payé ou calculé ; il ne juge jamais. Aucun texte, score, couleur ou classement qui qualifie un titre, une répartition ou des frais ; aucune comparaison ni solution de remplacement pour les frais ; aucun lien d'achat ou de vente ; aucune valeur proposée à la place de l'utilisateur (taux, versement annoncé, catégorie). Les raisons de non-calcul (`insufficient_history`, `insufficient_prices`, `no_data`, `not_computable`) sont des constats neutres.

### Données (personnelles, cascade à la suppression du compte, exportées sous `trade2.dividends` et `trade2.fees`)
- `trade2_dividends` : `payDate`, `symbol`, `amountCents` (devise d'origine), `currency` (CAD|USD), `cadCents` (converti au taux de la date), `fxRate` (taux mémorisé), `status` (`paid`|`announced`), `source` (`manual`|`questrade`), `accountType` (facultatif), `externalId` (dédoublonnage Questrade, jamais exporté, index unique `(userId, externalId)`).
- `trade2_fees` : `feeDate`, `amountCents`, `currency`, `cadCents`, `fxRate`, `category` (texte libre de 1 à 30 caractères choisi par l'utilisateur ; « autre » si absent ; `commission` / `autre` pour les lignes Questrade), `source`, `accountType`, `externalId`.
- Conversion USD : taux de la date (`fx.rateOn` : cache de la Banque du Canada, jour ouvrable précédent, 7 jours au plus ; un appel au service si la date est inconnue). Introuvable : 422 `fx_unavailable` et l'utilisateur peut indiquer lui-même `fxRate` (0,3 à 5), utilisé tel quel. Un versement ANNONCÉ en USD n'est converti que si l'utilisateur donne `fxRate` (sinon `cadCents: null`, aucune estimation).

### Routes (session, module `trade2` actif, sinon 403 `module_off`)
- `GET /api/trade2/dividends?year=AAAA` : `{ currency, asOf, dividends (reçus, récents d'abord), announced (le plus proche d'abord), byYear [{year, totalCents, count}], totalCents }`. Les versements annoncés ne sont JAMAIS dans les totaux ni dans le TRI.
- `POST /api/trade2/dividends {payDate, symbol, amountCents, currency?, status?, accountType?, fxRate?}` (201), `PUT /dividends/:id`, `DELETE /dividends/:id`. `status` absent : `announced` si la date est future, sinon `paid`. `paid` exige une date passée ou du jour ; `announced`, une date future (le serveur n'annonce rien et n'interroge aucune source externe : c'est l'utilisateur qui saisit). Source toujours `manual` côté client ; une ligne `questrade` répond 403 (lecture seule) en PUT/DELETE.
- `GET /api/trade2/fees?year=AAAA` : `{ fees, byYear [{year, totalCents, count, byCategory [{category, totalCents}]}] }` (total par année civile ; catégories regroupées sans tenir compte de la casse). `POST /fees {date, amountCents, currency?, category?, accountType?, fxRate?}` (201), `PUT|DELETE /fees/:id`, mêmes règles de source.
- `GET /api/trade2/portfolio` : champs AJOUTÉS (rien d'existant ne change) `dividendsCents` (total reçu, en CAD), `irr` et `twr` = `{ pct, annualizedPct, reason, message, since }`.

### Lecture Questrade (aucun appel de plus : mêmes `v1/accounts/<n>/activities` que les achats, liste blanche de `readonlyguard.js` inchangée)
- Hypothèses faute de données réelles (forme documentée par l'API Questrade, NON vérifiée sur un compte réel ; à confirmer au premier essai sur staging) : un dividende est une activité `type: "Dividends"` (action `DIV`), `netAmount` NET positif, `currency`, `symbol`, date = `transactionDate` (supposée être la date de versement). Montant net négatif (retenue, annulation), nul ou sans symbole : ignoré. Frais : `commission` des lignes `type: "Trades"` (valeur absolue, catégorie `commission`) et lignes `type: "Fees and rebates"` à `netAmount` négatif (catégorie `autre`) ; un montant positif est un remboursement, pas un frais. Si Questrade renvoie un autre signe ou un autre type, la ligne est ignorée, jamais devinée.
- Questrade ne fournit pas d'identifiant d'activité : empreinte (SHA-1 tronquée) de date, type, action, symbole, montant, devise (+ `id`/`activityId` s'il existe) + rang parmi les lignes identiques ; préfixée du numéro de compte. Deux synchros ne créent aucun doublon (`INSERT OR IGNORE` sur `(userId, externalId)`). Une synchro n'écrit que des lignes `questrade` : elle ne modifie, ne supprime ni ne remplace jamais une ligne existante (saisie manuelle comprise, qui coexiste avec une ligne identique du courtier : à l'utilisateur de la supprimer). L'historique s'accumule (la fenêtre de lecture est de 365 jours, rien n'est retiré quand une ligne en sort).
- Ligne USD sans taux : ignorée (statut PARTIEL, comme pour les achats). Les lignes lues comptent dans `itemsCount` du journal.
- Le connecteur de démonstration ne fournit ni dividende ni frais.

### TRI (XIRR) et TWR (`calc.js`, fonctions pures)
- TRI : flux = achats négatifs (coût = quantité x prix ; une reprise négative = vente = flux positif), versements REÇUS positifs (convertis CAD), valeur actuelle positive aujourd'hui. Taux annuel `r` tel que `somme(flux / (1+r)^(jours / 365)) = 0`. Newton depuis 10 % (100 itérations, arrêt à `|f| <= 1e-9 x somme des |flux|`), repli par bissection sur ]-1 ; 1e9[ (borne haute doublée jusqu'au changement de signe), résultat vérifié à `1e-7`. Racine unique quand les flux changent une fois de signe ; sinon une racine est renvoyée.
- Règle : renvoyé seulement si le premier flux date d'au moins 365 jours ; sinon `pct: null`, `reason: 'insufficient_history'` (message : « Moins d’un an d’historique : le taux annualisé n’est pas calculé. »). `no_data` sans achat ; `not_computable` si aucune racine.
- Limite : une position Questrade peut contenir une ligne `reprise` (titres détenus avant la fenêtre de 365 jours) datée un jour avant le plus ancien achat lu, au prix moyen du courtier : la date de départ du TRI de ces positions est donc approximative. Les ventes ne sont pas reprises une à une.
- TWR : points de mesure = jours d'achat et de versement puis aujourd'hui ; période = (valeur juste AVANT le flux + versement du jour) / (valeur juste APRÈS le flux précédent), chaînées par produit. Il n'existe pas d'historique de cours : les valeurs viennent des prix saisis ou synchronisés et des prix d'achat. Données jugées SUFFISANTES seulement si chaque valeur détenue a, à chaque point de mesure, un prix connu daté d'au plus 35 jours ; sinon `pct: null`, `reason: 'insufficient_prices'` (rien n'est inventé). `pct` = rendement cumulé ; `annualizedPct` seulement après 365 jours. Un versement est traité comme un revenu sorti du portefeuille (non réinvesti).
- Tests : trois cas calculés à la main (achat unique, achat + dividende, deux achats à des dates différentes ; tous 10,00 % par formule fermée), moins d'un an = null, 365 jours exactement = calculé, TWR 25,45 %.

### Loi 25
`trade2_dividends` et `trade2_fees` classées PERSONAL dans `test/privacy-tables-test.js` (cascade, export `trade2`). Suppression globale (`DELETE /data` : compteurs `dividends` et `fees` au résumé) et « Retirer Questrade » (lignes `questrade` supprimées, saisies manuelles conservées) mis à jour.
