# Scénario 2 — créer un objectif et une tâche (groupe g3)
Joué sur 2 bases : « Nina/Camille » vides (premier usage), puis « Emilien » avec données. Navigateur 390 × 844 (puis 360), langue de l'appareil en-US lors des captures `tache-*` et `*-vide` (d'où « Dec 28 »).

## Parcours 1 — première activité (vide) : 5 touches
volets (1) → Réglages (2) → « Ajouter une activité » (3) → nom « Mon travail » (4) → Enregistrer (5). Hésitation : l'écran Objectifs dit « Ajoutez une activité » sans bouton ; il faut deviner Réglages (le Chrono vide l'indique, en tutoyant). Couleur d'activité rouge par défaut.

## Parcours 2 — premier objectif : 11 touches, échec de retrouvaille
volets (1) → Objectifs (2) → ✕ avis IA de 274 mots (3) → « Modifier » (4) → case « + » du bas (5) → titre (6) → Suivant (7) → « Rien encore » (8) → Suivant (9) → Terminer (10) → Terminé (11).
Hésitations : (a) toucher une case vide AVANT « Modifier » ne crée rien, elle change l'échelle (26/30 → 26…30) ; (b) 5 cases identiques, aucun libellé : laquelle choisir ? j'ai pris la plus proche (échéance 2030, 209 semaines) ; (c) la fenêtre propose 16 contrôles ; (d) étape « Niveau » obligatoire sans explication ; (e) étape « Temps » : « — / — » sans consigne.
Résultat : l'objectif est enregistré (API : « Finir mon rapport annuel », 2026-12-30 → 2030-12-31) mais l'écran ne montre qu'un « 1 » à 1,44:1 ; 2 zooms n'ont pas affiché la carte. Aucun message de réussite.

## Parcours 3 — première tâche : 7 touches, 3 confirmations
volets (1) → Tâches (2) → saisir « Écrire la conclusion du rapport » (3) → ↑ (4) [fenêtre « Noèsis propose »] → ↑ encore (5) [« Comment Noèsis gère vos tâches ? Partiel/Absent »] → Partiel (6) [« Rangement proposé » semaine du Dec 28] → Oui (7). La tâche apparaît : 0 / 1.
Hésitations : le 2e appui sur ↑ pour valider ; « Pôle : Mon travail » = activité ; le calendrier et la carte « Prise de rendez-vous » occupent l'écran avant la barre d'écriture.

## Parcours 4 — compte avec données
Objectifs : 3 colonnes d'activités visibles sur 6, toutes les cases visibles vides ; la 4e colonne est coupée. Page 2 (atteinte par `TMT.showGoalsPolesPage`) : lisible mais sans nom d'activité.

## Total première utilisation
23 touches pour une activité + un objectif + une tâche (dont 2 allers-retours entre volets non comptés) ; 2 pop-up d'information avant le but (avis IA, choix Partiel/Absent).
## Non atteint
Retard « Ajustez votre temps » (GET /api/objectifs/ajuste = null avec les données fictives) ; fenêtre d'activité Tâches/Discussion (retirée) ; page 3 (retirée le 7 nov. 2026) ; voie normale vers la page 2.
Captures : tous les écrans ont été pris à 390 et 360 px ; seuls les 360 px qui montrent un fait propre (titres coupés) sont conservés (limite de 25 fichiers) ; mesures 360 dans notes.tsv/fiches.
