# Scénarios joués — groupe g2 (Playwright, 390 et 360 px, fr-CA, compte fictif « Emilien », données d'un an)

## Scénario imposé (3) : « comprendre ma semaine dans Statistiques »
Ce que retient un nouvel usager en 10 s (lecture des captures `graphique-390.png`) : des courbes colorées, « Lignes/Barres », « P12 », « P13 », « 1S », « Bibliothèque ». Aucun titre, aucune légende, aucun nom d'activité, aucune phrase. Il ne retient ni ce qui est mesuré, ni quelle courbe est quelle activité, ni « sa semaine ».
Chemin A (Graphique) : 1 touche « + » (menu) → 2 « Graphique » → 3 appui long sur un point (un simple toucher ne fait rien) = « 6,3 h · Semaine du 30 déc. 2026 » (valeur sans nom d'activité). 3 touches, semaine toujours non comprise. Hésitations : quel bouton ? (« 1S » = ?, « Bibliothèque » = ?).
Chemin B (Chrono, Répartition) : 1 touche sur l'anneau (ou « Aujourd'hui ») → « S52 · 90 h 13 » + 6 lignes « 24 h 35 · 27 % ». C'est LA réponse, en 1 touche, mais rien n'invite à toucher (aria « Changer de période ») et « S52 » n'est pas expliqué ; encore 2 touches → « P13 » puis « 2026 » ; 4e touche = retour à « Aujourd'hui ».
Chemin C (Historique) : 1 touche → liste par jour « Cette semaine » (durée + heures) : détail oui, total de la semaine non.
Chemin D (Communauté > profil d'un membre) : 3 touches (menu, Client, pastille « A ») → « Cette semaine · 11 h 37 total » : la lecture la plus claire de l'app existe… pour les autres.
Compte neuf : Graphique à vide = « Aucun objectif. » ; Chrono à vide = phrase tutoyée sans bouton.

## Scénarios secondaires (rapides)
- Chrono : démarrer = 1 touche (bien) ; arrêter = 2 touches (« Arrêter » puis « Valider » du formulaire Début/Fin).
- Historique : 1 touche pour ouvrir ; modifier = 2 touches (✎ puis Enregistrer) ; aucun « ajouter un temps oublié ».
- Tâches : ouverture = avis IA (✕) + promo rendez-vous + calendrier avant la liste ; la barre d'ajout (saisie + envoi) est atteignable en 1 touche. Ajout d'une tâche et IA non joués jusqu'au bout.
- Communauté : 3 pages par glissement/points ; création de communauté, publication, classements non joués (vide/aucun écran de classement trouvé).

## Environnement et limites
- Le port 3992 était déjà occupé par une autre session : base pleine sur 3972, base vide sur 3973 (compte « Camille » créé par l'API).
- Pour entrer avec le NIP 1234, l'e-mail des comptes a été vidé dans la COPIE temporaire de la base (pas de code modifié) puis remis ; le verrou par mot de passe de l'app réapparaît à chaque rechargement.
- Au premier lancement du compte seed, une fenêtre « Quel est le type de chaque activité ? » (Perso/Salarié/Projet) masque l'écran ; fermée par ✕ pour toutes les captures.
- Communauté d'un compte neuf et fil vide : non atteints. Locale du navigateur fr-CA (sans cela dates en anglais).
