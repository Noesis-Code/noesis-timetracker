# Fiche Tâches (onglet « Tâches », aujourdhui.js, taches-ligne.js) — groupe g2
Captures `captures/g2/` (390 et 360 px). Justifications : `captures/g2/justifications-taches.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Tâches (calendrier + liste) | 2,5 | 2,5 | 2,5 | 3,5 | 3,5 | 3,0 | à retoucher | taches-390/360 |
| Avis IA à la 1re ouverture | 3 | 3 | 2,5 | 3,5 | 3 | 3,0 | à retoucher | taches-avis-390 |
| Tâches sans activité | 3 | 4 | 4 | 1,5 | 2 | 3,0 | à retoucher | taches-vide-390 |

**Tâches (liste)** — à l'ouverture, le haut de l'écran n'est PAS la liste : promo « Prise de rendez-vous » (2 boutons), puis un calendrier de 28 jours (31 cases 36 × 36 px, étiquettes « S49 / P13 » en 10 px, chiffres de tâches par jour), puis « 44 / 51 » (non expliqué : faites / à faire ?) ; la 1re tâche commence à y = 702 sur 844 px et la barre d'ajout la recouvre à moitié. Cases ○ 28 px et crayon 26 px (< 44). « Paie à répartir · Salaire Administration » : jargon financier pour un nouvel usager.
- Correction (retirer d'abord) : 1) liste en premier, calendrier replié (une ligne de 7 jours) ; 2) retirer la promo rendez-vous de cet écran (la mettre dans Réglages) ; 3) retirer « S49/P13 » des lignes ; 4) « 44 / 51 » → « 44 faites sur 51 ». Effort : moyen. `public/js/aujourdhui.js` (l. 274 promo, l. 1041 compteur), `public/css/aujourdhui.css`.

**Avis IA** — fenêtre « Comment Noèsis utilise vos renseignements » : ~200 mots, texte juridique (« sous-traitant », « Anthropic », « transmis ») avant la 1re tâche, mais fermable par ✕ (bien). Correction : 2 phrases + lien « En savoir plus ». Effort : petit. `public/js/aujourdhui.js` (`#aiNoticeClose`).

**Sans activité** — une phrase (« Ajoutez une activité pour commencer à vous fixer des objectifs. ») sur écran noir : pas de zone de saisie, pas de bouton, « objectifs » alors qu'on est dans Tâches. Correction : « Ajoutez une activité pour créer vos tâches » + bouton direct ; garder la barre d'ajout visible. Effort : petit. `public/js/objectifs-page1.js` l. 44.

Barre d'ajout (« Nouvelle tâche… », envoi dans la zone, trombone) : 1 saisie + 1 touche, claire (bien). Locale : cartes de dates en français (testé fr-CA).
Ne pas toucher : barre d'ajout, pastille d'activité colorée sous le titre, ✕ de l'avis IA. Règle verrouillée respectée : liste, jamais horaire.
