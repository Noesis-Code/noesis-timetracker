# Comptabilité : besoins par type d'activité (22 déc. 2026)

Suite de `docs/produit/comptabilite-extraction.md`. Conception seulement, aucun code.
## Besoins par type (réponses de Gaspard, 22 déc.)
Principe général : la plupart des données doivent être calculées automatiquement (rien à ressaisir quand l'app peut le déduire).

**Perso** : rien de financier. Temps, tâches et objectifs seulement ; aucun module lié.

**Salarié** (en plus de taux, pourboires, paie, répartition déjà faits) :
- Retenues et net : passer du brut au net (impôt, cotisations, assurance).
- Prévision de paie : estimer la prochaine paie d'après les heures faites et le taux.
- Banque d'heures, congés, heures supplémentaires (taux majoré, congés payés, heures à récupérer).
- Pas retenu : plusieurs employeurs.

**Projet** (en plus de la Comptabilité actuelle ; priorité de définition : Projet d'abord) :
- Facturation aux clients : facture simple en PDF (lignes, TPS/TVQ, numéro automatique, inscrite au journal), suivi des paiements (à recevoir, payée, en retard, relance), fiches clients, soumissions (transformées en facture après acceptation).
- Versements à soi, quatre formes : salaire, dividende, remboursement d'avance, retrait ou prélèvement ; ils arrivent en « provisoire » dans Revenu de Capitale.
- Budget et prévisions : budget par catégorie, trésorerie prévue, seuil de rentabilité, prévu contre réel ; calcul automatique à partir du journal.
- Partage avec un comptable : exports seulement (CSV, PDF, journal), aucun accès tiers, donc pas de nouveau texte Loi 25 pour cette partie.

Points d'attention : le calcul brut/net et les taux de retenue dépendent d'un pays et d'une année (règle fiscale à sourcer, jamais devinée) ; la facture PDF engage l'utilisateur (mentions légales, numérotation continue) ; les soumissions et le suivi de paiement créent des tables nouvelles (à classer dans `privacy-tables-test.js`).
