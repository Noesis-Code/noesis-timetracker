# Capital › Revenu (g4) — 30 déc. 2026, 390 et 360 px, données fictives GMO

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Revenu (année, avec données) | 3 | 2 | 2 | 3 | 3 | 2,5 | à refaire | revenu-390 / -360 |
| Revenu, 1er usage (vide) | 2 | 3 | 4 | 1 | 2 | 2,5 | à refaire | vide-revenu-390 |
| Revenu, activité sans paie (semaine) | 3 | 3 | 3 | 3 | 3 | 3,0 | à retoucher | vide-revenu-actif-390 |

Justifications ligne par ligne : `captures/g4/justifications-capital.tsv`. Suite (Réglages, paie) : `fiche-capital-revenu-2.md`.

## Revenu (avec données) — 2,5
- **Problème** : 12 lignes sous l’anneau (Heures payées, TIP, Heures supplémentaires, Congés payés, Salaire, Dividende, Remboursement d’avance, Retrait, Brut, Retenues, Net, Prochaine paie…) pour un « Revenu » qui doit se lire en 5 s ; le total 129 163,40 $ passe à la ligne dans l’anneau (« 129 163,4 / 0 $ », 390 et 360 px) ; le libellé « Année · provisoire » est plus large (134 px) que le vide de l’anneau (≈128 px) et mord sur le trait ; mots non expliqués : Brut, Retenues, Retrait, versements, TIP, « 1793h55m00s » ; le même mot « Revenu » donne 129 163 $ ici et 70 863 $ dans Historique › Total.
- **Correction la plus simple** : retirer d’abord (Brut/Retenues/Net, Dividende, Retrait, Remboursement d’avance, Congés, Heures supp. ne s’affichent qu’au toucher d’une seule ligne « Détail ›») ; garder anneau + total + 1 phrase ; total en `font-size` réduit ou sans décimales dans l’anneau ; « 1 793 h » au lieu de 1793h55m00s ; un seul total (le même dans Historique).
- **Effort** : moyen — `public/js/capitale-revenu.js` (l. 104-147), `public/css/capitale-revenu.css`.
- **Aussi** : période changée de 2 façons (flèches ‹ › du haut ET menu « ⋯ » Semaine/Mois/Année, cible 32×32 px) → garder les flèches, retirer « ⋯ » (la période par défaut vient déjà de Réglages) ; légende tronquée « Sommelier — Restaura… » (246 px > 148 px) ; `public/js/capitale-revenu.js` l. 62, 105.

## Revenu, 1er usage (vide) — 2,5
- **Problème** : seule une phrase grise (« Aucune activité rémunératrice. Choisissez le type Salarié dans la fiche d’une activité. ») ; aucun bouton ; l’indication est inexacte : le type « Salarié » ne suffit pas, il faut l’interrupteur « Activité rémunératrice ? » dans Avancé, puis un taux horaire (10 touches, voir scenarios.md). Impasse.
- **Correction la plus simple** : remplacer la phrase par un seul bouton violet « Ajouter mon salaire » qui ouvre le pop-up « Activité rémunératrice » (sélecteur d’activité s’il y en a plusieurs) ; retirer « fiche d’une activité ».
- **Effort** : moyen — `public/js/capitale-revenu.js` l. 228, `capitale-activite.js` (ouvre `openSettings`).

## Revenu, activité sans paie (semaine) — 3,0
- **Problème** : aucun chiffre de paie ni de date de paie ; « Semaine · provisoire » + « Montants provisoires jusqu’à la validation de la paie » répètent « provisoire » deux fois ; la période par défaut (Semaine) diffère de celle des données complètes (Année).
- **Correction** : retirer la phrase du bas (garder « provisoire » dans l’anneau) ; **effort petit** — `capitale-revenu.js` l. 119-120.
