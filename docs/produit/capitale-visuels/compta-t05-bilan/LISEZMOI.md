# Comptabilité — T05 Bilan comptable (27 déc. 2026)

Tâche T05 de `docs/compta/feuille-de-route.md` (demande explicite d'Émilien). Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : sous-page « Bilan » entre Résultats et Facturation (menu, balayage, fenêtre Exporter) ; `GET /api/compta/balance-sheet?date=` : actif (1xxx), passif (2xxx), capitaux propres (3xxx, dont 3100 et 3500 en déduction) et « Résultat cumulé » (4xxx − 5xxx/6xxx depuis le début de l'activité : aucune clôture d'exercice avant T13), soldes non nuls seulement, comptes masqués avec solde visibles, ligne de contrôle « Actif = Passif + Capitaux propres ✓ » ou écart affiché ; date de 2000 à 2100, future comprise ; export CSV et PDF (date = fin de la plage). Même source de soldes que le reste (annulations neutralisées par leurs écritures inverses).

Vérifié par le testeur : 34 routes d'une activité inchangée identiques à staging ; sur un jeu riche (soldes de départ, ventes et achats taxés, à payer puis payé, factures annulées, écritures manuelles, versements, compte masqué, mois verrouillé), actif, passif, capitaux et résultat cumulé exacts à 13 dates (calcul SQL indépendant), équilibre = 0 partout, résultat cumulé = résultat du résumé. Captures 390 et 360 px (22) : menu avec Bilan, page, dates, balayage réel Résultats → Bilan → Facturation, Exporter, PDF ; le « $ » qui passait seul à la ligne à 360 px est corrigé (captures refaites). Écart connu : ✕ de 32 px (composant commun). Traitement « à valider par un comptable ».

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement, aucune couleur nouvelle (une règle CSS nowrap), vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
