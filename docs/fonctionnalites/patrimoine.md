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

## Technique
Tables `patrimoine_accounts`, `patrimoine_shares`, `patrimoine_share_accounts` (cascade avec le compte ; export clé `patrimoine`). Routes `/api/patrimoine/*` (`server/routes/patrimoine.js`, logique `server/lib/patrimoine.js`). Client `public/js/capital-patrimoine.js`, panneaux et points dans `compta.js`. Colonnes additives : `note`, `patrimoine_share_accounts.level`, `patrimoine_shares.autoKinds`. Tests : `test/fonctionnel-patrimoine.js`, `fonctionnel-patrimoine-partage.js`. Captures : `docs/img/capital-patrimoine-*.jpg`.
