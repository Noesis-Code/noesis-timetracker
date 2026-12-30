# Comptabilité — Résultats et Bilan (groupe g5)

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Résultats (ventes, charges, taxes) | 3 | 3 | 4 | 4 | 3 | 3,5 | à retoucher | resultats-390 |
| Bilan (actif, passif, capitaux) | 2 | 1 | 3 | 4 | 3 | 2,5 | à refaire | bilan-390 |

## Résultats — à retoucher
- **Problème 1** : la ligne « Ventes 28 420,00 $ » apparaît **deux fois** (ligne normale puis ligne grasse), suivie de « Marge brute » au même montant : trois lignes pour un seul chiffre. Retirer la ligne grasse et « Marge brute » tant qu’il n’y a pas de coût des produits ; effort petit ; `public/js/compta.js` (pageResultats, l. 365).
- **Problème 2** : « Charges d’exploitation », « TPS · perçue / récupérable / à remettre » : 6 lignes de taxes + total. Ne montrer que « TPS à remettre » et « TVQ à remettre » avec une phrase (« ce que vous devez verser aux gouvernements ») ; effort petit ; `compta.js`.
- **Problème 3 (vide)** : 11 lignes à « 0,00 $ » et la phrase « Les ventes viennent des factures et du bilan de fin de journée » ; à vide, remplacer par « Vos résultats apparaîtront après votre première facture » + bouton vers Facturation ; effort petit.

## Bilan — à refaire
- **Problème** : « Actif », « Passif », « Capitaux propres », comptes numérotés (« 1300 TPS à recouvrer »), ligne « Actif = Passif + Capitaux propres ✓ ». Aucun mot expliqué ; « Bilan » désigne aussi la saisie « Bilan du jour » (autre sens). Sur GMO, « 1010 Banque −42 015,15 $ » sans explication (solde négatif) ; ✓ final inutile pour l’utilisateur.
  Correction la plus simple : sortir « Bilan » du menu principal (réservé à « Pour votre comptable » / export) ; si conservé : renommer « Ce que vous avez / Ce que vous devez », retirer les numéros de compte et la ligne d’équation ; effort moyen ; `compta.js` (pageBilan) et `PAGES` l. 23.
- Le champ date « Bilan au » a la bordure native inset (2 px gris, coins carrés) : `public/css/compta-commun.css` l. 28.

## Bien fait
- Résultat final en gras, montants alignés à droite, mois navigable ; aucun texte < 13 px ; pas de coupure à 360 px.
