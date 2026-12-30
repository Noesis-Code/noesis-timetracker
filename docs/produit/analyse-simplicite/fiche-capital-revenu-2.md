# Capital › Revenu, suite : Réglages Capitale, activité rémunératrice, paie (g4)

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Réglages › Capitale | 2 | 2 | 2 | 3 | 3 | 2,5 | à refaire | reglages-capitale-390 / -360 |
| Pop-up Activité rémunératrice (+ Paie) | 3 | 3 | 3 | 2 | 3 | 3,0 | à retoucher | popup-activite-390 |
| Retenues et heures | 3 | 2 | 4 | 3 | 3 | 3,0 | à retoucher | retenues-390 |
| Tâche « Paie à répartir » | 3 | 2 | 4 | 4 | 3 | 3,0 | à retoucher | paie-repartir-390 / -360 |

## Réglages › Capitale — 2,5
- **Problème** : (1) deux noms pour le même module : « Capital » (tiroir, titre de l’onglet) et « Capitale » (Réglages, interrupteur) ; (2) la ligne d’activité n’affiche **pas son nom** (point + « 28,50 $/h TIP » seulement ; le nom est vide pour l’activité du seed, le titre du pop-up suivant finit par « Retenues et heures · ») ; (3) « Les activités se créent dans les Réglages de l’app » alors qu’on est déjà dans Réglages, et la fiche d’activité renvoie à son tour vers « Paramétrage avancé de Capitale » (boucle) ; (4) « Partage » en double de l’onglet Capital › Partage ; (5) Paramétrage avancé = 8 réglages (Activités rémunératrices, Devise par activité, Pourboires, Visibilité du revenu, Arrondi des heures, Période affichée, Définition du quart « Punch à punch / Journée », Lier Capitale et Trade à une activité + Couleur) alors que R8 range en « Avancé » les valeurs par défaut raisonnables.
- **Correction la plus simple** : un seul mot « Capital » ; retirer la carte « Partage » (déjà dans l’onglet) et la phrase « Les activités se créent… » ; garder dans Avancé seulement Devise, Pourboires, Arrondi ; retirer « Définition du quart » (mot « quart » ambigu, défaut Punch à punch) et « Lier Capitale et Trade » ; afficher le nom de l’activité.
- **Effort** : moyen — `public/js/capitale-reglages.js` (l. 81-88, 170, 196-215), `public/index.html` l. 3415.

## Pop-up Activité rémunératrice (+ Paie) — 3,0
- **Problème** : « Salaire horaire 0,00 » ressemble à du texte (pas de champ ni d’unité $/h visibles ; toucher le libellé ne donne pas le focus) ; le seul bouton d’enregistrement est le « Enregistrer » collé en bas d’écran, sous le pop-up ; la croix ✕ **défait** l’activation (interrupteur rebascule sur Non, taux perdu) sans le dire ; l’interrupteur reste inerte tant que le serveur n’a pas répondu (aucun indicateur).
- **Correction** : afficher « $/h » dans le champ ; ✕ = conserver le brouillon ; **petit** — `public/js/capitale-activite.js` l. 60-118, 120.

## Retenues et heures — 3,0
- **Problème** : titre « Retenues et heures · » sans nom ; « Retenues », « Heures supplémentaires Après 32 h · ×1,5 », « Banque d’heures +5 h 30 » : jargon de paie, 4 sous-écrans pour un salarié simple.
- **Correction** : tout cela est facultatif : ne montrer la ligne que si l’utilisateur la coche ; **moyen** — `public/js/capitale-salarie.js`.

## Tâche « Paie à répartir » — 3,0
- **Problème** : le titre en liste n’a ni date ni montant (« Paie à répartir · Salaire », 40+ lignes identiques dans Tâches) ; « Versement du 28 nov. », « Répartition », « Bancaire », « répartir » : mots techniques ; « Valider » seul bouton, clair.
- **Correction** : « Paie du 28 nov. · 2 800 $ » comme titre ; **petit** — `server/lib/capitale-paie.js` l. 180, `public/js/capitale-paie.js`.
