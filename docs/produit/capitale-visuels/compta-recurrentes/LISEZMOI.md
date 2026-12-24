# Comptabilité — factures récurrentes mensuelles (24 déc. 2026)

Besoin de Gaspard 24 déc. : générer des factures automatiquement chaque mois. Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Brouillons seulement : aucune émission ni envoi automatique (le numéro F-AAAA-001 vient à l'émission). Bouton « Répéter chaque mois » dans le détail d'une facture (jour 1 à 28) ; ligne « Récurrentes (n) » sous les puces de Ventes (Pause/Reprendre, Supprimer avec confirmation) ; mention « Récurrente » sur le brouillon généré. Un seul brouillon par modèle et par mois (contrainte UNIQUE), pas de rattrapage multiple ; un modèle créé après son jour du mois génère le brouillon du mois courant tout de suite. Export Loi 25 : `compta.recurrentes`. `?testToday=` honoré seulement avec NODE_ENV=test.

Captures 390 et 360 px : Ventes, fenêtre « Répéter chaque mois », fenêtre des modèles, brouillon « Récurrente ». Aucun débordement du document ; la bande d'onglets défile déjà avant ce lot.

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement, aucune couleur, vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
