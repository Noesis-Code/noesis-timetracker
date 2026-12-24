# Trade : texte de la connexion à Questrade par bouton (lot 9)

**Statut : texte PROPOSÉ, publié sur `staging` sur instruction de Gaspard, au titre de DECISIONS.md du 22 déc. (« Gaspard peut développer Trade […] sur staging, sans autre accord »). Il reste à valider par Émilien sur `staging` AVANT toute fusion vers `main`** (texte de consentement : l'utilisateur autorise une lecture de ses comptes). Vouvoiement (R57). L'écran l'affiche tel quel (`public/js/trade2.js`, constante `CONSENT`).

## Phrase de consentement (au-dessus du bouton « Connecter Questrade », mise en route et écran « Courtier Questrade »)
> Vous allez être redirigé vers Questrade pour vous y connecter et autoriser Trade à lire vos comptes. Trade ne peut ni acheter ni vendre, et ne voit jamais votre mot de passe Questrade. Vous pourrez retirer l’accès à tout moment.

## Libellés
- Bouton principal : « Connecter Questrade » (« Reconnecter Questrade » si le compte est déjà connecté) ; pendant la requête : « Ouverture de Questrade… ».
- Action secondaire (le collage du jeton reste) : « Coller un jeton à la place ».
- Phrase d'introduction (mise en route) : « Connectez Questrade pour voir tous vos placements au même endroit. »

## Messages
- Connecté : « Questrade est connecté. » (puis la première synchronisation, « Synchronisation terminée. »).
- Refusé : « La connexion à Questrade a été refusée. Réessayez, ou collez un jeton. »
- Expiré : « La connexion à Questrade a expiré. Réessayez, ou collez un jeton. »
- Échec (échange refusé, service indisponible) : « La connexion à Questrade a échoué. Réessayez, ou collez un jeton. »
- Départ impossible : « La connexion par bouton n’est pas disponible pour l’instant. Collez un jeton à la place. » (503) ; « Trop de demandes pour l’instant. Réessayez dans quelques minutes. » (429) ; « Connexion impossible. Réessayez. » (réseau).
