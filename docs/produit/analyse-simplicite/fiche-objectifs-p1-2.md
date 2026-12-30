# Fiche Objectifs — page 1 (arbre des objectifs, création d'un objectif) (2/2)

Captures : `captures/g3/<nom>-390.png` et `-360.png`. Axes : a compréhension · b vocabulaire · c hiérarchie · d chemin · e états.

| Écran | a | b | c | d | e | Glob. | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Fenêtre Nouvel objectif, étape 2 (Niveau) | 2 | 3 | 4 | 3 | 3 | 3.0 | à retoucher | objectif-nouveau-2 |
| Fenêtre Nouvel objectif, étape 3 (Temps) | 2 | 2 | 3 | 3 | 3 | 2.5 | à refaire | objectif-nouveau-3 |
| Arbre après création d'un objectif | 1 | 3 | 2 | 2 | 1 | 2.0 | à refaire | obj-apres-creation |
| Arbre des objectifs (compte avec données) | 2 | 2 | 3 | 3 | 3 | 2.5 | à refaire | obj-arbre |
| Réglages d'une activité (toucher la bulle) | 2 | 3 | 3 | 3 | 3 | 3.0 | à retoucher | obj-reglages-activite |

**Fenêtre Nouvel objectif, étape 2 (Niveau)** — Question « Ce que vous avez déjà accompli » sans raison donnée (à quoi sert-elle ?) ; « Suivant » grisé tant qu'aucun choix n'est fait.
→ Pré-sélectionner « Rien encore » (valeur par défaut raisonnable, R8) pour que Suivant soit actif d'emblée, ou retirer l'étape. (effort petit · public/js/objectifs-creer.js)
**Fenêtre Nouvel objectif, étape 3 (Temps)** — Tableau « Activité / Chrono / Objectif » avec « 30 h — Toutes vos activités » et des « — / — » à remplir : on ne sait pas quoi saisir.
→ Remplacer le tableau par une seule ligne « Heures par semaine pour cet objectif » (champ préremplie) ; renommer « Chrono » en « Temps enregistré ». (effort moyen · public/js/objectifs-creer.js)
**Arbre après création d'un objectif** — Après 11 touches l'écran n'affiche qu'un « 1 » gris à 1,44:1 : le titre saisi n'est visible ni à ce niveau ni après 2 zooms (années puis 2030). Aucun message de réussite.
→ Afficher la carte du nouvel objectif (titre) dans sa case dès la fermeture et un message « Objectif ajouté » ; sinon créer l'objectif dans la case de l'année en cours, pas à 5 ans. (effort moyen · public/js/objectifs-arbre.js)
**Arbre des objectifs (compte avec données)** — 6 activités = 6 colonnes : 3 visibles, la 4e coupée à droite sans indice ; toutes les cases visibles sont vides (les objectifs sont dans les colonnes hors écran) ; à 360 px « Développement Noèsis » est coupé.
→ Toujours placer la période courante et les cartes dans la première vue (ou ordre des colonnes par activité active) ; couper les libellés sur deux lignes. (effort moyen · public/js/objectifs-arbre.js)
**Réglages d'une activité (toucher la bulle)** — Toucher la bulle d'activité ouvre « Responsables / Stratégie / Répartition des tâches » avec un Enregistrer inactif, pas la page de l'activité.
→ Retirer le bouton Enregistrer tant qu'il n'y a rien à enregistrer ; nommer la fenêtre « Réglages de l'activité ». (effort petit · public/js/objectifs-arbre.js)
