# Comptabilité — Saisies et fenêtre « Nouvelle saisie » (groupe g5)

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Saisies (liste du mois) | 4 | 3 | 3 | 4 | 3 | 3,5 | à retoucher | saisies-390, saisies-360 |
| Nouvelle saisie (+ Saisir) | 3 | 2 | 3 | 3 | 4 | 3,0 | à retoucher | saisir-390 |

## Saisies — à retoucher
- **Problème 1** : à 360 px les titres sont coupés (« Facture F-2026-064 — Boutique… » : 350 px de texte dans 203 px) ; on ne voit plus le client. Passer le titre sur 2 lignes (ou mettre le client seul) ; effort petit ; `public/css/compta.css`.
- **Problème 2** : 6 pastilles de filtre (Tout, Achats, Charges, Encaissements, Versements, Sans justificatif), la rangée défile et « Versem… » est coupé dès 390 px. Garder Tout / Achats / Encaissements, ranger le reste dans la recherche ; effort moyen ; `compta.js` (FILTERS l. 24).
- **Problème 3** : à vide, « Aucune saisie ce mois-ci. » ne dit pas quoi faire. Ajouter « Touchez + Saisir pour noter un achat ou une vente » ; effort petit ; `compta.js`.

## Nouvelle saisie — à retoucher
- **Problème 1 (chemin)** : « + Saisir » est le premier bouton de l’écran et ouvre un formulaire « Achat » (champ Fournisseur). Un nouvel utilisateur qui veut facturer arrive à la mauvaise porte ; aucun type « Facture/Vente » (les ventes facturées passent par Facturation). Correction : renommer le bouton « Saisir une dépense » ou ajouter une ligne « Facturer un client → » en tête du formulaire ; effort petit ; `compta.js` (openForm, l. 620).
- **Problème 2 (mots)** : cinq onglets Achat · Charge · Encaissement · Bilan du jour · Versement (« Versement à soi », « revenu provisoire », « Détaxé », « Exonéré »). Fusionner Achat et Charge (« Dépense »), expliquer « Encaissement » en une ligne ; effort moyen ; `compta.js`.
- **Problème 3** : les champs `input` du formulaire sont rendus avec la bordure native (2 px inset gris, coins carrés) alors que la zone de texte est arrondie : aspect inachevé. Ajouter bordure 1 px + rayon 10 px à `.comptaField input/select` ; effort petit ; `public/css/compta-commun.css` l. 28.
- ✕ mesuré à 32×32 px (< 44).

## Bien fait
- Bouton d’enregistrement qui dit ce qui manque (« Il manque : fournisseur, montant ») ; cases ≥ 44 px ; taxes calculées en direct.
