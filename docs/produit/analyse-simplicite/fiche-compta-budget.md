# Comptabilité — Budget (groupe g5)

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Budget (4 sous-onglets) | 3 | 2 | 3 | 4 | 3 | 3,0 | à retoucher | budget-390, budget-seuil-390 |

## Budget — à retoucher
- **Problème 1 (b)** : onglets « Budget », « Prévu / réel », « Trésorerie », « Seuil » ; textes « taux de marge », « charges fixes divisées par le taux de marge », « Coût des produits vendus », « Seuil mensuel 6 373,46 $ · 446 % du seuil ». Aucun mot expliqué. « Budget » est à la fois la page et son premier onglet.
  Correction la plus simple : retirer l’onglet « Seuil » (calcul d’expert) et renommer « Trésorerie » en « Argent à venir » ; effort petit ; `public/js/compta-budget.js` l. 9 (VIEWS).
- **Problème 2 (c)** : les montants s’affichent sans « $ » et sans espace (« 23800,00 », « 1850,00 ») alors que tout le reste est en « 23 800,00 $ » : deux formats dans la même page. Même format partout ; effort petit ; `compta-budget.js`.
- **Problème 3 (c)** : 8 lignes de budget à saisir à la main, deux boutons « Moyenne 3 mois » / « Mois précédent » cachés sous la barre flottante (+ et N masquent la fin de la liste à 844 px de haut). Remplir par défaut avec la moyenne et ne laisser que « Enregistrer » ; effort moyen.
- **Problème 4 (e)** : à vide, la liste de lignes à 0 sans phrase d’aide sur ce qui se passe ensuite (le budget sert à comparer au réel). Ajouter une ligne d’intro ; effort petit.
- Trésorerie : « Solde le plus bas −92 336,33 $ semaine du 3 févr. » : estimation longue (4 lignes de condition) ; ne garder que le solde et la date ; effort petit.

## Bien fait
- Phrase d’aide en tête (« Montant prévu par catégorie pour le mois affiché. ») ; écarts « au-dessus / sous le budget » en mots, pas seulement en signes.
- Interrupteur « charge fixe » à 44 px ; aucun texte < 13 px.
