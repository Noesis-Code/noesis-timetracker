# Capital : pages Patrimoine (20 déc. 2026, décision d'Émilien)

Deux pages à DROITE de l'écran Comptabilité (volet Capital), qu'on atteint en glissant vers la gauche ; trois points de pagination (Comptabilité, Comptes et actifs, Partager et reçus). L'écran Comptabilité (Accueil, Saisies, Journal, Résultats, import de facture, Outils) est le panneau 1, inchangé.

## Page « Comptes et actifs » (Collecter)
- Comptes bancaires, placements et actifs libres (or, pièces, autres) : nom, type, quantité (or, pièces, autres), valeur. Un seul « + » (`.cmpAdd`) ; la fiche se déroule sur place pour modifier ; croix rouge `.cmpRemove` après confirmation.
- Aide de Noèsis : une phrase (« 10 pièces d'or Maple Leaf 1 oz ») devient une PROPOSITION de champs (type, quantité, nom), à vérifier puis enregistrer soi-même. Aucun appel externe (`POST /api/patrimoine/suggest`, règles locales) ; la valeur n'est jamais inventée (aucun cours connu).
- Import d'un fichier CSV (nom ; type ; valeur), lu dans l'appareil, envoyé tout ou rien. Aucune connexion à un agrégateur (aucune dépense décidée) : le bouton de connexion automatique n'existe pas.

## Page « Partager et Reçus »
- Partage = une personne (abonnement accepté dans Communauté, jamais un bloqué) + un niveau + les comptes cochés (raccourcis Placements / Banques / Sélection). Total = tous les chiffres ; Pourcentages = cash et % par compte, AUCUN montant (le serveur ne renvoie jamais un montant à ce niveau), calculés sur les seuls comptes partagés.
- Consentement explicite et daté (`consentAt`, refait à chaque enregistrement) ; phrase claire : « X verra vos montants » / « seulement des pourcentages ». Chacun garde le contrôle : le propriétaire change le niveau, les comptes ou retire ; le destinataire peut se retirer, sans l'autre. Supprimer un compte le sort des partages. Un seul partage par personne.
- Reçus : ce que les autres ont partagé avec moi, au niveau accordé.

## Technique
Tables `patrimoine_accounts`, `patrimoine_shares`, `patrimoine_share_accounts` (cascade avec le compte ; export clé `patrimoine`). Routes `/api/patrimoine/*` (`server/routes/patrimoine.js`, logique `server/lib/patrimoine.js`). Client `public/js/capital-patrimoine.js`, panneaux et points dans `compta.js`. Test : `test/fonctionnel-patrimoine.js`. Captures : `docs/img/capital-patrimoine-*.jpg`.
