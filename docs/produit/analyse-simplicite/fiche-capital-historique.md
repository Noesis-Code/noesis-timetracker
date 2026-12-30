# Capital › Historique du revenu (g4) — 390 et 360 px

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Historique (liste des quarts) | 3 | 3 | 3 | 4 | 4 | 3,5 | à retoucher | historique-390 / -360 |
| Fiche d’un quart | 4 | 3 | 4 | 4 | 4 | 4,0 | clair | quart-390 |

## Historique (liste des quarts) — 3,5
- **Problème** : (1) le bloc « Total » répète le bloc « Revenu » de la page, avec son propre menu « ⋯ » (période) et un total **différent** (Montant 70 863,40 $ contre 129 163,40 $ dans Revenu : seuls les quarts horaires sont comptés) ; (2) trois mots pour une même chose : « Heures payées », « Montant », « Total » ; (3) « quart » (journée de travail) est le mot du titre de la fiche (« Quart du… ») : proche de « quart » = trimestre ; (4) durées « 06h20m00s » avec les secondes ; (5) l’entrée est un bouton gris « Historique › » sous 12 lignes de détail : peu visible.
- **Correction la plus simple** : retirer le bloc « Total » et son « ⋯ » (la période se règle avec les flèches ‹ ›) ; remplacer « quart » par « journée de travail » ou « service » ; afficher « 6 h 20 ».
- **Effort** : petit — `public/js/capitale-revenu.js` l. 154-195 (en-tête), l. 205-219 (fiche).

## Fiche d’un quart — 4,0 (à ne pas toucher)
- Titre « mar. 29 déc. · Sommelier — Restau… », montant net en grand (193,46 $), ✕ en haut à droite, 9 lignes lisibles (Horaire, Heures payées, Taux, Salaire, Pourboires, Congés payés, Brut, Impôts (estimation, exemple), Net). Seul bémol : « Brut/Net » sans explication (axe b = 3) ; la fiche est en lecture seule, aucun moyen de corriger un quart oublié (le formulaire « Corriger le salaire à la main » existe dans le code, `capitale-revenu.js` l. 266-312, mais n’a pas été atteint depuis l’écran : à vérifier).
