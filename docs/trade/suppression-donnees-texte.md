# Trade : texte de la suppression globale des données (lot 8b)

**Statut : publié sur `staging` le 24 déc. 2026 sur instruction de Gaspard, au titre de DECISIONS.md du 22 déc. (« Gaspard peut développer Trade […] sur staging, sans autre accord »). Émilien le valide sur `staging` AVANT toute fusion vers `main`** (texte de consentement, Loi 25). L'écran l'affiche tel quel (`public/js/trade2.js`, `openEraseAll`). Vouvoiement (R57). Rien n'est supprimé sans le mot exact.

## Point d'entrée
Paramètres de Trade > Mes données > bloc « Tout supprimer » : bouton rouge « Supprimer toutes mes données Trade » et la note « Suppression définitive de tout ce que Trade conserve. Exportez vos données d'abord. »

## Étape 1 : résumé (titre « Supprimer mes données Trade »)
> Cette action est définitive. Elle efface toutes les données que Trade conserve à votre sujet, sans aucun moyen de les récupérer.

**Ce qui sera effacé** (seulement les lignes dont le compteur est supérieur à zéro, chiffres de `GET /api/trade2/data/summary`) : Positions, Achats, Prix saisis, Historique quotidien (sous-titre « Des autres investissements »), Journal de synchronisation, Jeton Questrade, Préférences, Réglages du mode expert, Abonnés à votre mode expert, Experts que vous suivez, Ligne « Trade (courtier) » (sous-titre : « Dans Patrimoine »).

**Ce qui reste**
> Vos autres investissements saisis dans Patrimoine et votre compte ne sont pas supprimés.

> Exportez d'abord vos données : une fois supprimées, elles ne peuvent plus être exportées. (lien : « Exporter mes données Trade »)

Boutons : « Continuer » (rouge), « Annuler ». Si Trade ne conserve rien : « Trade ne conserve aucune donnée à votre sujet pour l'instant. »

## Étape 2 : confirmation (titre « Confirmer la suppression »)
> Pour confirmer, saisissez le mot SUPPRIMER en majuscules. Rien n'est effacé avant que vous ne touchiez « Supprimer définitivement ».

Champ « Mot de confirmation » ; bouton « Supprimer définitivement » inactif tant que le champ ne contient pas exactement `SUPPRIMER` (la touche Entrée dans le champ n'envoie rien). Annuler, la croix, le fond et la touche Échap ferment la fenêtre sans rien effacer.

## Après la suppression
La page Trade se ferme et un message s'affiche :
> Toutes vos données Trade ont été supprimées. Vos autres investissements saisis dans Patrimoine et votre compte sont conservés.

Au prochain affichage de Trade : « Bienvenue dans Trade » (si aucun autre investissement n'est saisi dans Patrimoine ; sinon le Portefeuille s'ouvre avec ces seuls autres investissements).
