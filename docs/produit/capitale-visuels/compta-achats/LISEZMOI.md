# Comptabilité — Achats, factures à payer (24 déc. 2026)

Besoin de Gaspard 24 déc. : mettre aussi dans Facturation les factures à payer. Feu vert général d'Émilien sur Capitale relayé par Gaspard. Traitement comptable déjà en place (achat non payé : crédit 2100 Fournisseurs, taxes 1300/1310 ; paiement : D 2100 / C 1010) ; aucun compte nouveau ; principe à faire valider par un comptable.

Vue « Achats » (Ventes | Achats | Soumissions | Clients) : puces À payer / En retard / Payées avec compteurs et montants, recherche (fournisseur, n° du fournisseur), tri ; « Nouvelle facture à payer » (échéance, n° du fournisseur, pièce jointe) ; détail avec « Marquer payée » et date du paiement ; trésorerie 8 semaines : achats à payer à leur échéance, en retard dans la première semaine. Migration idempotente (dueDate, supplierRef), export Loi 25 complété. Seuls les achats sont listés (pas les charges) ; pas d'annulation d'un paiement seul.

Captures 390 et 360 px (13 vues chacune) : aucun débordement du document. Après les captures, la rangée des quatre vues a été placée dans la rangée défilante des puces (« Soumissions » était coupé) : les captures montrent l'ancienne rangée.

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement, aucune couleur, vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
