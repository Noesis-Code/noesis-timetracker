# Capital : pages Patrimoine (20 déc. 2026, décision d'Émilien)

Deux pages à DROITE de l'écran Comptabilité (volet Capital), qu'on atteint en glissant vers la gauche ; trois points de pagination (Comptabilité, Comptes et actifs, Partager et reçus). L'écran Comptabilité (Accueil, Saisies, Journal, Résultats, import de facture, Outils) est le panneau 1, inchangé.

## Page « Comptes et actifs » (Collecter)
- Comptes bancaires, placements, immobilier et actifs libres (or, pièces, autres) : nom, type, quantité (or, pièces, autres), valeur. Un seul « + » (`.cmpAdd`) ; la fiche se déroule sur place pour modifier ; croix rouge `.cmpRemove` après confirmation.
- Aide de Noèsis : une phrase (« 10 pièces d'or Maple Leaf 1 oz ») devient une PROPOSITION de champs (type, quantité, nom), à vérifier puis enregistrer soi-même. Aucun appel externe (`POST /api/patrimoine/suggest`, règles locales) ; la valeur n'est jamais inventée (aucun cours connu).
- Import d'un fichier CSV (nom ; type ; valeur), lu dans l'appareil, envoyé tout ou rien. Aucune connexion à un agrégateur (aucune dépense décidée) : le bouton de connexion automatique n'existe pas.

## Page « Partager mon patrimoine » (lot 10, 23 déc. 2026)
- Privé, une personne à la fois (abonnement accepté dans Communauté, jamais un bloqué) : « Réservé à la personne que vous choisissez. Aucun abonné, aucun code. » Rien à voir avec le mode expert de Trade.
- Un niveau PAR COMPTE coché : Montant ou % (le niveau du partage est le défaut à l'ajout). Total renvoyé seulement si TOUS les comptes sont en Montant. Un compte en % ne sort jamais en montant : les % se calculent entre les seuls comptes en %, donc aucune déduction possible par recoupement. Cash en % = comptes bancaires + cash.
- « Inclure automatiquement les nouveaux comptes de ces types » : par partage ; un compte créé (ou dont le type change) rejoint les partages dont ce type est coché, au niveau du partage. Décocher ne retire rien. Le consentement le dit.
- Consentement explicite et daté, refait à chaque enregistrement ; phrase : « X verra les montants de A, B et seulement les pourcentages de C ». Propriétaire ou destinataire peut retirer. Supprimer un compte le sort des partages.
- Reçus : lien (abonnement accepté, aucun blocage) revérifié à chaque lecture ; blocage ou désabonnement = plus rien.
- Type « Immobilier » : nom, valeur saisie, adresse ou note facultative ; ni cours, ni dette ; hors Trade.

## Dettes et valeur nette (lot 4, 28 déc. 2026, mission d'Émilien)
- Groupe « Dettes » sous les actifs de la page « Comptes et actifs » : hypothèque, prêt, marge, carte, autre. Nom (2 à 60 caractères), type, solde restant dû (entier en cents, 0 ou plus, saisi à la main : aucun montant, taux ni échéance prérempli), note facultative. Fiche qui se déroule sur place, croix rouge après confirmation. 100 dettes au plus.
- Ligne « Valeur nette (actifs moins dettes) » SÉPARÉE : total des actifs que la page calcule déjà (ligne « Trade (courtier) » comprise) moins le total des dettes, en montant seulement (aucune couleur, aucun ratio, aucun jugement). L'anneau et le résumé ne soustraient JAMAIS les dettes : les actifs restent affichés comme avant.
- « Valeur nette dans le temps » (fenêtre ouverte depuis cette ligne) : un point par jour (fuseau America/Montreal), écrasé à chaque lecture du résumé et à chaque écriture d'un compte ou d'une dette ; jamais reconstitué dans le passé ; aucun point tant qu'il n'y a ni actif ni dette ; 3 660 points au plus par compte (les plus anciens sortent). La fenêtre montre le total, puis un point par mois (le dernier du mois). Moins de deux points : « La valeur nette se construit au fil des jours. » Aucune courbe (aucun composant de graphique commun réutilisable sans copie).
- Règles de partage : les dettes et la valeur nette ne sont JAMAIS partagées. Absentes de `received()` et de « Partager mon patrimoine », des vues d'expert Trade, de l'export Trade ; type de dette jamais pris pour un investissement Trade (`OTHER_KINDS` inchangé, total Trade inchangé). Elles ne figurent que dans l'export de données du compte (clé `patrimoine.debts` et `patrimoine.networthPoints`).
- Routes : `GET/POST /api/patrimoine/debts`, `PUT/DELETE /api/patrimoine/debts/:id`, `GET /api/patrimoine/networth`. Tables `patrimoine_debts`, `patrimoine_networth_points` (cascade avec le compte). Client `public/js/capital-dettes.js` (composants prêtés par `capital-patrimoine.js`). Test : `test/patrimoine-dettes-test.js`. Checklist : `docs/trade/trade2-ui15-checklist.md`.

## Technique
Tables `patrimoine_accounts`, `patrimoine_shares`, `patrimoine_share_accounts` (cascade avec le compte ; export clé `patrimoine`). Routes `/api/patrimoine/*` (`server/routes/patrimoine.js`, logique `server/lib/patrimoine.js`). Client `public/js/capital-patrimoine.js`, panneaux et points dans `compta.js`. Colonnes additives : `note`, `patrimoine_share_accounts.level`, `patrimoine_shares.autoKinds`. Tests : `test/fonctionnel-patrimoine.js`, `fonctionnel-patrimoine-partage.js`. Captures : `docs/img/capital-patrimoine-*.jpg`.
