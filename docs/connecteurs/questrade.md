# Connecter Questrade

Fiche du modèle `guide-connexion.md`. Écran : Trade > « Courtier Questrade ».

## À quoi ça sert
Vos comptes Questrade (CELI, REER, CELIAPP et autres comptes actifs) et leurs positions apparaissent dans Trade : portefeuille, répartition, historique. La valeur du portefeuille alimente aussi la ligne « Trade (courtier) » de Patrimoine (le montant seulement).

## Ce que Noèsis lit / ne fait jamais
- **Lit** : la liste de vos comptes, vos positions et vos activités (achats et ventes passés), en **lecture seule**.
- **Ne fait jamais** : acheter, vendre, transférer ou modifier quoi que ce soit chez Questrade. Noèsis ne voit jamais votre mot de passe Questrade.

## Avant de commencer
- Un compte Questrade actif.
- Le module Trade allumé : Réglages > Modules > Trade.
- Pour la méthode du jeton : l'accès au portail Questrade (section « API centre »).

## Étapes : méthode du bouton
1. Dans Trade, ouvrez « Courtier Questrade » (ou la mise en route, au premier passage).
2. Lisez la phrase de consentement, puis touchez **Connecter Questrade**.
3. Vous êtes redirigé vers Questrade : connectez-vous et autorisez l'accès en lecture.
4. Vous revenez dans Trade : « Questrade est connecté. » La première synchronisation démarre, puis « Synchronisation terminée. »

Le bouton n'apparaît que si la connexion par bouton est disponible sur votre environnement. Sinon, utilisez la méthode du jeton.

## Étapes : méthode du jeton (repli)
1. Connectez-vous au portail Questrade, ouvrez l'**API centre** et créez ou ouvrez votre application personnelle.
2. Générez un **jeton d'actualisation** (refresh token). Ne cochez que les droits de lecture.
3. Dans Trade > « Courtier Questrade », touchez **Coller un jeton à la place**, collez le jeton et touchez **Connecter**.
4. Un jeton Questrade ne sert qu'une fois : Noèsis garde le nouveau jeton, chiffré, après chaque synchronisation. Ne réutilisez pas l'ancien.

## Synchronisation
- Bouton rond de synchronisation (en bas à gauche de l'écran Trade) : synchronisation à la demande.
- Option « Synchroniser chaque jour » (Paramètres de Trade) : une synchronisation automatique par jour, désactivée par défaut.

## Retirer l'accès
- Dans l'application : « Courtier Questrade » > **Retirer Questrade**. Le jeton enregistré est effacé.
- Chez Questrade : portail > API centre > révoquez l'application ou le jeton.
- Effacer toutes vos données Trade : Paramètres de Trade > suppression globale (texte de confirmation à l'écran).

## Si ça ne marche pas
| Message | Cause probable | Que faire |
|---|---|---|
| La connexion à Questrade a été refusée. | Vous avez refusé l'autorisation chez Questrade. | Réessayez et acceptez, ou collez un jeton. |
| La connexion à Questrade a expiré. | La page Questrade est restée ouverte trop longtemps (plus de 10 minutes), ou le lien a déjà servi. | Touchez de nouveau **Connecter Questrade**. |
| La connexion à Questrade a échoué. | Questrade a refusé l'échange ou est indisponible. | Réessayez plus tard, ou collez un jeton. |
| La connexion par bouton n'est pas disponible pour l'instant. | Bouton non configuré sur cet environnement. | Collez un jeton à la place. |
| Trop de demandes pour l'instant. | Trop d'essais en peu de temps. | Attendez quelques minutes. |
| Jeton à renouveler | Questrade a refusé le jeton (révoqué ou déjà utilisé). | Générez un nouveau jeton et remplacez-le (**Remplacer le jeton**). |
| Hors ligne : connectez-vous à internet pour continuer. | Pas de réseau. | Réessayez une fois en ligne. |
