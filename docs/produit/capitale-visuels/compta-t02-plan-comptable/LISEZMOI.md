# Comptabilité — T02 Plan comptable modifiable (27 déc. 2026)

Tâche T02 de `docs/compta/feuille-de-route.md` (demande explicite d'Émilien). Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : table `compta_accounts` par activité (ajout de comptes personnalisés 1000–6999 à 4 chiffres, type déduit du premier chiffre, renommer, masquer/réafficher, pas de suppression) ; 20 comptes protégés (nom compris) ; seuls 6100, 6200 et 6300 se renomment et se masquent. Les comptes 5xxx et 6xxx personnalisés sont des catégories de charge (saisie, budget, résultats, exports) ; un compte 4xxx sert aux revenus et au budget mais n'est PAS une catégorie de charge (corrigé après le test). Noms contenant < ou > refusés. Accès : lien « Plan comptable » en bas du Journal (fenêtre à ✕). Export du profil et effacement avec l'activité inclus. Une activité sans compte personnalisé produit des sorties identiques octet pour octet à staging (32 sorties comparées).

Points connus : renommer un compte change son libellé affiché dans le journal des écritures passées (montants et numéros intacts) ; `mesures.js` et le seuil de rentabilité ne lisent que le compte 4000 comme revenu ; le ✕ de 32 px et le rendu un peu flou des champs viennent des composants communs des fenêtres de la Comptabilité. Captures 390 et 360 px (26) : Journal, fenêtre, ajout, erreur, Renommer, compte masqué, compte dans la saisie et Résultats ; aucun débordement. Traitement comptable « à valider par un comptable ».

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement, aucune couleur nouvelle (4 lignes de CSS avec jetons), vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
