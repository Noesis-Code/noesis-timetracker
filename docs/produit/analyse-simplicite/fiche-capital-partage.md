# Capital › Partage du patrimoine (g4) — 390 et 360 px

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Partage (vide) | 2 | 2 | 4 | 3 | 3 | 3,0 | à retoucher | vide-partage-390 / -360 |
| Partager avec une personne (formulaire) | 3 | 2 | 1 | 3 | 3 | 2,5 | à refaire | partage-form-390 / -360 |
| Partage enregistré / modification | 3 | 3 | 3 | 3 | 4 | 3,0 | à retoucher | partage-recap-390 / -360 |
| Reçus (avec un partage reçu) | — | — | — | — | — | non évalué | non atteint | seed sans partage reçu |

## Partage (vide) — 3,0
- **Problème** : « Partager mon patrimoine » ne dit pas ce que l’autre verra ; « Aucun abonné, aucun code » est du jargon sans question posée ; « Personne n’a encore partagé avec vous. » se lit comme un prénom (« Personne ») ; la rubrique « Reçus » est vide pour tous les nouveaux utilisateurs.
- **Correction** : « Choisissez une personne liée : elle verra ce que vous cochez. » ; masquer « Reçus » tant qu’il n’y a rien ; **petit** — `public/js/capital-patrimoine.js` l. 182-197.

## Partager avec une personne (formulaire) — 2,5
- **Problème** : près de 20 éléments : Personne (liste), Niveau par défaut (Montant | Pourcentage), Comptes partagés (Placements | Banques | Sélection), 11 interrupteurs, un sélecteur « Montant | % » par compte coché, un interrupteur « Inclure automatiquement les nouveaux comptes de ces types », 2 paragraphes de texte (dont « verra le cash et des pourcentages par compte, jamais un montant ») ; « Enregistrer » est à 1 515 px, soit presque 2 écrans sous le bouton (2 balayages) ; aucun ✕ ni retour ; libellés « Cash · Cash », « Compte bancaire · Banque » ; la barre « + / N » flottante recouvre les dernières lignes ; deux niveaux pour la même décision (niveau par défaut + niveau par compte).
- **Correction la plus simple** : une question à la fois : (1) Qui ? (2) Quoi ? (« Tout », « Seulement les placements », « Choisir ») ; un seul niveau « Montants » ou « Pourcentages » pour tout le partage ; retirer « Inclure automatiquement… » (activé par « Tout ») et le sélecteur « % » par compte ; bouton Enregistrer collé en bas (R50).
- **Effort** : grand — `public/js/capital-patrimoine.js` l. 230-285, `public/css/capitale-patrimoine.css`.

## Partage enregistré / modification — 3,0
- **Problème** : la ligne « Alex Tremblay · Pourcentages · 2 comptes · 30 déc. 2026 » est claire mais ouvre le même long formulaire ; retirer le partage = petite croix rouge 13 px (zone de toucher 44 px, R25 respecté) tout en haut, loin de « Enregistrer » ; aucun message de succès autre que l’apparition de la ligne.
- **Correction** : un toucher sur la ligne ouvre un résumé (« Voit : REER, Actions — en pourcentages ») avec « Modifier » et « Retirer » ; **moyen** — `capital-patrimoine.js` l. 216-285.
- **À ne pas toucher** : le consentement daté en une phrase sous le bouton.
