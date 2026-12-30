# Fiche Chrono (onglet « Temps ») — groupe g2
Captures `captures/g2/` (390 et 360 px). Détail des justifications : `captures/g2/justifications-chrono.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Chrono (accueil, données) | 3,5 | 4 | 3 | 3,5 | 4 | 3,5 | à retoucher | chrono-390/360 |
| Chrono en cours / arrêt | 4 | 3 | 3,5 | 3 | 3,5 | 3,5 | à retoucher | chrono-en-cours-390 |
| Période (S52, P13) | 2 | 2 | 4 | 2,5 | 3 | 2,5 | à refaire | chrono-semaine-390/360 |
| Historique + modifier | 3,5 | 3 | 3 | 3 | 4 | 3,5 | à retoucher | chrono-historique-390/360 |
| Chrono sans activité | 2,5 | 2 | 4 | 1,5 | 2 | 2,5 | à refaire | chrono-vide-390 |

**Chrono (accueil)** — la « + » en bas à gauche est le bouton du menu des volets (aria « Volets ») : on y lit « ajouter ». Le texte des lignes (16 px, sombre #15111C) sur fond d'activité rouge #A03933 a un contraste de 2,77:1 (mesuré), « 26 min · 16 % » à 13 px encore moins lisible. Correction : texte clair sur les bandes sombres, ou bande plus claire ; icône de menu (≡) au lieu de « + ». Effort : petit. `public/styles.css` (`.activityChoiceBtn`), `public/js/barre-volets.js`.

**En cours / arrêt** — démarrer = 1 touche (bien). Arrêter = 2 touches : « Arrêter » ouvre un formulaire Début/Fin (date + heure à la seconde) puis « Valider ». Les boutons « + Rentrée » / « + Sortie » (vocabulaire de paie, non expliqué) occupent la place d'action pendant le chrono. Correction : « Arrêter » arrête (annuler = ✕ du toast) ; « Rentrée/Sortie » seulement si le module Comptabilité est actif et libellé « Ajouter une entrée d'argent ». Effort : moyen. `public/app.js` l. 3731, `public/index.html` l. 1354.

**Période** — voir fiche-statistiques.md (point 5) : le toucher invisible de l'anneau est le seul moyen de voir sa semaine ; « S52/P13 » incompréhensibles. Effort : petit. `public/app.js` l. 4253.

**Historique** — formats de durée mélangés (« 57 min », « 6 h 50 », « 06h20m00s · 252,45 $ » et « 22.00.00 → 04.20.00 ») ; pastille « TIP » sans explication ; titre coupé « Sommelier — Restaur… » (234 > 166 px à 390, 150 à 360) ; crayon « Modifier » 26 × 26 px (< 44) ; formulaire d'édition : Annuler/Enregistrer 29 px de haut, 12 px ; croix de suppression 13 px ; aucun bouton « Ajouter un temps oublié » (la saisie manuelle n'existe que via ✎ d'une ligne existante). Correction : un seul format (« 6 h 20 »), « TIP » → « Pourboire », titre sur 2 lignes, zone de toucher 44 px, boutons du formulaire à 44 px/13 px. Effort : moyen. `public/app.js` l. 3842-3901, `public/styles.css`.

**Sans activité** — « Aucune activité pour l'instant — ajoutes-en une dans Réglages. » : TUTOIEMENT (R57), aucun bouton, et Réglages est caché dans le menu des volets : impasse. Correction : « Ajoutez votre première activité » + bouton direct qui ouvre la création. Effort : petit. `public/index.html` l. 1298 (+ `public/i18n.js` l. 311).

Ne pas toucher : démarrage en 1 touche, anneau + total, croix ✕ en haut à droite des fenêtres, flèches ‹ › de la semaine d'historique (44 px).
