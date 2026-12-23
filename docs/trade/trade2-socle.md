# Trade 2 : socle serveur (lot 1, 22 déc. 2026)

Module « Trade » (nom provisoire) dans le serveur TMT, distinct de `trade-tracker/` (non modifié). Maquette validée : `docs/trade/module-complet-maquette.html`. Aucun fichier `public/` à ce lot.

## Ce qui existe
- Module activable `trade2` (libellé « Trade ») : désactivé par défaut, activable seulement pour les ids de `TRADE2_ALLOWED_USER_IDS` (séparés par des virgules, lue à chaque appel ; vide = personne). Routes refusées sinon : 403 `module_off` (`server/lib/modulegate.js`).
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
Serveur seulement (`server/lib/trade2/brokertoken.js`, `connectors.js`, `readonlyguard.js`, `sync.js`). Adapté de `trade-tracker/` (non modifié). Aucune synchro automatique : seulement sur demande de l'utilisateur.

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
- Cents entiers, CAD seulement : USD converti au taux du connecteur ; sans taux (cas de Questrade réel), la ligne est ignorée avec un message au journal (statut PARTIEL).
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