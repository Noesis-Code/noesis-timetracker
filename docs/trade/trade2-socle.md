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
Synchronisation Questrade, experts suivis, interface `public/`, devises autres que CAD.

Test : `node test/trade2-test.js` (dans `test/run-tests.js`).

## Limites connues du lot 1
- Le rendement (`returnPct`, Dietz modifié) vaut `null` quand les achats sont trop récents pour qu'il ait un sens (poids moyen sous 10 % des apports).
- La valeur d'une position est la quantité × le dernier prix connu (prix saisi ou prix du dernier achat) : un achat du jour à bas prix remplace le prix saisi de la veille.
- `PUT` d'une position remplace tout (pas de fusion) ; changer le symbole ne déplace pas les prix saisis.
- L'historique ne couvre que le courtier : les autres investissements (Patrimoine) n'ont pas de prix datés.
- Le message « module inactif » de `modulegate.js` est au tutoiement (ancien, hors lot) : à corriger en R57.
