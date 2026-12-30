# Fiche Objectifs — page 1 (arbre des objectifs, création d'un objectif) (1/2)

Captures : `captures/g3/<nom>-390.png` et `-360.png`. Axes : a compréhension · b vocabulaire · c hiérarchie · d chemin · e états.

| Écran | a | b | c | d | e | Glob. | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Objectifs sans activité (nouvel utilisateur) | 3 | 4 | 3 | 1 | 2 | 2.5 | à refaire | obj-sans-activite |
| Avis IA à la première ouverture | 3 | 3 | 2 | 4 | 3 | 3.0 | à retoucher | avis-ia |
| Arbre des objectifs : 1 activité, aucun objectif | 2 | 2 | 3 | 2 | 2 | 2.0 | à refaire | obj-1-activite-vide |
| Arbre en mode Modifier (« + » dans les cases) | 3 | 2 | 3 | 3 | 3 | 3.0 | à retoucher | obj-edition |
| Fenêtre Nouvel objectif, étape 1 (titre, Souple/Fixe, 3 groupes) | 3 | 3 | 1 | 3 | 3 | 2.5 | à refaire | objectif-nouveau-1 |

**Objectifs sans activité (nouvel utilisateur)** — Texte « Ajoutez une activité… » sans bouton : impasse. L'activité se crée ailleurs (Réglages, 5 touches : volets, Réglages, Ajouter, nom, Enregistrer, puis retour).
→ Remplacer la phrase par un bouton « Ajouter une activité » qui ouvre le même formulaire que Réglages (composant .cmpAdd existant). (effort petit · public/js/objectifs-arbre.js + objectifs-page1.js)
**Avis IA à la première ouverture** — Pop-up de 274 mots (sous-traitant, traitement des données, Anthropic) affiché avant le premier écran utile ; le bouton « J'ai compris » est sous le pli.
→ Réduire à 3 phrases (ce qui part, ce qui ne part jamais, où changer) et renvoyer le détail à la Politique de confidentialité via un lien. (effort petit · public/index.html (#aiNoticeModal))
**Arbre des objectifs : 1 activité, aucun objectif** — 5 cases pointillées vides, repères « 46/50 … 26/30 » (tranches de 5 ans) sans légende ; bouton principal « Modifier » alors que l'action utile est de créer ; toucher une case ne crée rien (il zoome).
→ Écrire un seul mot dans la case la plus proche (« Ajouter un objectif ») et créer au toucher, sans passer par « Modifier » ; remplacer « 26/30 » par « 2026-2030 ». (effort moyen · public/js/objectifs-arbre.js)
**Arbre en mode Modifier (« + » dans les cases)** — Le « + » des cases ne contraste qu'à 1,44:1 avec le fond (quasi invisible) ; le bouton devient « Terminé » sans dire ce qu'il termine.
→ Passer le « + » à la couleur de texte secondaire (≥3:1) ; supprimer le mode « Modifier » pour la création (voir fiche précédente). (effort petit · public/js/objectifs-arbre.js)
**Fenêtre Nouvel objectif, étape 1 (titre, Souple/Fixe, 3 groupes)** — 16 contrôles pour saisir un titre (3 groupes « Que faire ? / Avec qui ? / Avec quoi ? » + 3 champs « Quelques mots » + Souple/Fixe + Avancé) ; « Souple/Fixe » ne dit pas qu'il s'agit de la date.
→ Garder Titre + Suivant ; ranger les 3 groupes et Souple/Fixe derrière « Avancé » (R2, R8) ; renommer Souple/Fixe en « Date flexible / Date fixe ». (effort moyen · public/js/objectifs-creer.js)

Justifications : `captures/g3/justifications-objectifs-p1.tsv`. Suite : `fiche-objectifs-p1-2.md`.
