# Comptabilité — finitions (24 déc. 2026)

Besoin de Gaspard 24 déc. (enchaînement autonome). Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : filtre « Versements » dans Saisies ; puce « Annulées » dans Ventes (pas de statut annulé pour les soumissions, achats annulés déjà exclus du serveur) ; « Modifier » une soumission tant qu'elle est « envoyée » (`PUT /api/compta/soumissions/:id`, 409 dans les autres états, taxes recalculées par le serveur) ; champ « Notes (facultatif) » (500 car.) dans les formulaires et le détail. Pas fait : pièce jointe de facture client (stockage de fichier par document à concevoir).

Captures 390 et 360 px (16) : Saisies avec Versements actif, Ventes avec Annulées, détail avec « Modifier », formulaire, Notes. Après les captures, la rangée de filtres de Saisies et les puces de Facturation se recentrent sur le filtre actif (il était coupé à 360 px) : les captures montrent l'ancien comportement. `#tab-compta` plus large que l'écran = rangée défilante voulue.

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement, aucune couleur, vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
