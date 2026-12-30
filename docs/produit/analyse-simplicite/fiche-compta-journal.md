# Comptabilité — Journal (groupe g5)

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Journal (écritures du mois) | 2 | 1 | 2 | 3 | 2 | 2,0 | à refaire | journal-390, journal-vide-390 |

## Journal — à refaire (pour un nouvel utilisateur)
- **Problème 1 (a, b)** : chaque écriture est un tableau « Compte · Débit · Crédit » avec numéros de compte (« 1010 Banque », « 1100 Comptes clients », « 2100 Fournisseurs »). Aucune phrase ne dit à quoi sert l’écran. Un non-comptable ne peut pas en tirer « mon paiement est entré ».
  Correction la plus simple : une ligne d’intro (« Le détail comptable de chaque saisie, pour votre comptable ») et, par défaut, un résumé lisible par carte (« Paiement reçu 3 541,23 $ — Banque ») avec le tableau débit/crédit replié ; effort moyen ; `public/js/compta.js` (pageJournal, l. 335).
- **Problème 2 (c, e)** : à vide, « Aucune écriture ce mois-ci. » est suivi de **8 boutons de même poids** : Écriture manuelle, Soldes de départ, Rapprochement bancaire, Plan comptable, Clôture d’exercice, Immobilisations, Stocks, Accès comptable (8 > 7 éléments ; tous du jargon). Aucun ne dit ce qui se passe ensuite.
  Correction : ne laisser visible qu’« Écriture manuelle » ; ranger les 7 autres dans un seul bouton « Pour votre comptable » ; effort petit ; `compta.js` (pied du Journal, `comptaJournalFoot`).
- **Problème 3 (c)** : sur GMO la page mesure 8 969 px de haut à 390 px (9 548 px à 360) sans filtre, recherche ni saut vers une date. Ajouter les mêmes pastilles que Saisies (Tout / Achats / Encaissements) ; effort moyen ; `compta.js`.
- **Problème 4 (d)** : « Journal » (écritures automatiques) et « Saisies » (ce que vous avez entré) affichent les mêmes opérations sous deux noms : doublon pour l’utilisateur. À expliquer en une ligne ou à masquer le Journal derrière « Pour votre comptable » ; effort petit.

## Bien fait
- Écritures jamais effacées (annulation par écriture inverse) ; mois verrouillable ; accès comptable en lecture seule (règle serveur, ne pas toucher).
- Aucun texte < 13 px ; pas de débordement à 360 px.
