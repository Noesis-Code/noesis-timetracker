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
Experts suivis, interface `public/`, devises autres que CAD.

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
