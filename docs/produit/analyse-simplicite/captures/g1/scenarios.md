# Scénario joué — groupe g1 : « créer mon compte et lancer mon premier chrono »
Base vide (port 3992), 390 et 360 px, courriel + mot de passe, Face ID et IA passés. Code courriel lu dans le journal serveur (envoi réel indisponible hors production), code texto lu via la boîte de test.

**Résultat : 24 touches** (23 si la fenêtre de type est fermée par ✕), du lancement à « 00:00:01 » (capture `chrono-en-cours-390`).
1. Commencer (après ~13 s d’attente : le bouton est inactif jusqu’à la fin de la séquence animée, 12,7 à 14 s mesurées)
2-4. Continuer avec mon courriel · saisie du courriel · Continuer
5. Saisie du code (6 chiffres, validation automatique)
6-9. Mot de passe · Continuer · confirmation · Continuer
10. Passer (Face ID)
11-12. Accepter · Confirmer (conditions)
13. Domaine (« Études »)
14-17. Prénom · Nom · Téléphone · Continuer
18. Code texto (2e code)
19. Passer (Connecter votre IA)
20-21. Nom de l’activité · Continuer
22-23. Type de l’activité (Perso) · Enregistrer
24. Toucher la barre de l’activité = chrono lancé.

**Hésitations notées**
- Accueil : 13 s sans action possible ; le slogan ne dit pas ce que fait l’app.
- Code courriel et code texto : l’adresse / le numéro ne sont pas rappelés.
- « Connecter votre IA » : deux cartes « Mon IA utilise Noèsis » / « Noèsis utilise mon IA » ; impossible de choisir sans connaître le sujet → Passer.
- « Créez vos activités » : Catégories, Membres, Avancé ne sont pas expliqués.
- Chrono vide : rien n’indique de toucher la barre rouge. Fenêtre « Quel est le type… » apparaît par-dessus.
- Variante ✕ : la fenêtre revient après rechargement (constaté sous le verrou) ; « + Rentrée / + Sortie » apparaissent à côté d’« Arrêter ».
- Données de départ : 6 écrans avant le chrono sont des questions (domaine, identité, téléphone, IA, activité, type) ; 3 seulement sont nécessaires (courriel, mot de passe, nom d’activité).

**Cible réaliste (retirer avant d’ajouter)** : courriel (3) + code (1) + mot de passe (2) + Accepter/Confirmer (2) + nom d’activité (2) + toucher (1) = 11 touches.
Réserves : base de test locale, aucun vrai courriel/texto ; première session suivante : verrou = 2 touches (mot de passe, Continuer).
