# Comptabilité, lot 9 « Budget et prévisions » (Projet) : captures du code (23 déc. 2026)

Captures réelles à 390 px et 360 px (`-390.png`, `-360.png`), données de démonstration (activité Projet « Studio Aurore »). Avant : `00` (origin/staging : 5 sous-pages) ; après : tout le reste.

- `01` sous-pages après (6, la rangée défile) ; `02` Budget (un montant par catégorie, « Moyenne 3 mois », « Mois précédent », Enregistrer) ; `03` / `03b` après « Mois précédent » / « Moyenne 3 mois »
- `04` Prévu / réel (écart en $ et en %, « au-dessus / sous le budget ») ; `05` / `05b` Trésorerie sur 8 semaines ; `06` / `06b` Seuil de rentabilité et marque fixe / variable
- `07` Seuil sans données (message, aucun chiffre) ; `08` Trésorerie sans écriture

## Règles de fonctionnement
Principe de Gaspard : tout est CALCULÉ du journal et des factures ; on ne saisit que le budget (centimes entiers par catégorie et par mois) et, au besoin, la marque fixe / variable. Catégories = comptes de produits (4xxx) et de charges (5xxx, 6xxx) du plan existant.
- Budget : moyenne des 3 mois complets précédents (depuis la première saisie), ou budget du mois précédent ; le remplissage n'enregistre rien avant « Enregistrer ». Un budget se modifie même dans un mois verrouillé (ce n'est pas une écriture).
- Prévu / réel : réel du journal (annulations comprises) ; écart = réel moins prévu ; libellés neutres, aucune couleur nouvelle.
- Trésorerie : solde 1010 du journal + factures à recevoir à leur échéance (en retard : aujourd'hui) − charges récurrentes (même description et montant sur ≥ 2 des 3 derniers mois, au jour du mois) − budget restant du mois en cours (réparti par jour, sans recompter les récurrentes). Semaines de 7 jours à partir d'aujourd'hui (Toronto).
- Seuil : charges fixes mensuelles moyennes / taux de marge, sur les 3 derniers mois complets ; sans ventes, sans charge fixe ou avec marge négative : message, jamais de chiffre inventé. Marque par catégorie ; défaut = détection (charge récurrente = fixe).
- Tables `compta_budgets`, `compta_cost_marks` (cascade, export clé `compta`). Routes `/api/compta/budget | treasury | breakeven` (400 strict, 403 module éteint, isolation par compte).

## Checklist R1–R29 (résumé)
R1–R10 ok : une page (« Budget ») au lieu de quatre, 4 vues par sélecteur, au plus 6 éléments visibles, une action principale violette (Enregistrer). R11–R13 ok : palette en place, aucune couleur nouvelle (rouge réservé à la suppression, vert aux objectifs). R14–R28 ok : composants existants (`.cmpSeg`, `.comptaFiltersScroll`, `.cmpGlass`, `.comptaFigure`, `.toggleSwitch`, `.cmpBtn`), cibles 44 px, texte 13 px au moins, vouvoiement. R29 ok : rien de recopié. R59 : champs sans contour.
Écarts justifiés : (1) six sous-pages ne tiennent pas à 360 px : la rangée `.cmpSubTabs` défile et garde l'onglet actif en vue (comme les filtres des Saisies) ; (2) Enregistrer reste dans la page (R50 vise les pop-up) ; (3) Prévu / réel vit dans la page Budget (une fonction, un endroit, F2), pas dans Résultats ; (4) libellés non traduits en anglais (i18n.js non touché).

## Prévisions = estimations
Aucun engagement : la trésorerie ne compte que les factures à recevoir, les charges récurrentes détectées et le budget du mois en cours (pas celui des mois suivants, ni les factures fournisseurs à payer, ni les ventes futures non facturées). À confirmer avec un comptable pour toute décision.

## R30
Plan visuel = besoins de Gaspard du 22 déc. 2026 (`../../comptabilite-besoins.md`) et feu vert général d'Émilien sur Capitale relayé par Gaspard. Oui visuel d'Émilien à confirmer avant main.
