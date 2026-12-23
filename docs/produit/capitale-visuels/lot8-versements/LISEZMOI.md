# Comptabilité, lot 8 « Versements à soi » (Projet vers Capitale) : captures du code (23 déc. 2026)

Captures réelles à 390 px et 360 px (`-390.png`, `-360.png`), données de démonstration. Avant/après : `00-avant-saisie` (origin/staging : 3 types) et `01-apres-saisie-type` (4 types, « Versement »). Tout le reste est NOUVEAU.

- `02` Saisies : les versements (type « Versement à soi ») ; `03` formulaire (forme, montant, note facultative, phrase « aucun impôt ni retenue calculé ») ; `04` rempli, « Enregistrer » ; `05` détail (écritures D 6500 / C 1010, « Revenu dans Capital : Provisoire », annulation)
- `06` Capital, Revenu : total provisoire de l'activité Projet ; `07` détail par forme (Salaire, Dividende, Remboursement d'avance, Retrait) ; `08` « Paie à répartir » d'un versement (même fenêtre qu'une paie, nom de la forme, Valider)

## Règles de fonctionnement
Emplacement : l'option « Versement » du sélecteur Type de « Nouvelle saisie » (même fenêtre que Achat / Charge / Encaissement), aucun bouton ni page ajoutés. Journal : D compte de l'entreprise / C 1010 Banque, équilibré, mêmes verrous de mois (409) que compta.js. Salaire = 6500 Salaires (charge) ; dividende = 3500 Dividendes déclarés ; remboursement d'avance = 2300 Avances d'actionnaire (diminution) ; retrait = 3100 Prélèvements du propriétaire. Seul le salaire entre dans les charges des Résultats. Annulation : mécanisme existant (écriture inverse) ; le revenu provisoire lié disparaît ; refusée (409) une fois le versement réparti dans le Patrimoine. Capitale : table `capitale_versements` (cascade, export `capitale`), revenu PROVISOIRE de l'activité Projet dans Revenu (aucune retenue calculée), tâche « Paie à répartir » (identifiant `v12` dans `/api/capitale/payouts`), validation = confirmé et Patrimoine alimenté comme une paie. Salarié inchangé. Changer le type d'activité ne supprime rien.

## À valider : traitement comptable et fiscal
Le traitement de chaque forme (salaire, dividende, avance d'actionnaire, prélèvement) dépend de la structure juridique et du pays : à valider par un comptable. L'application n'enregistre que ce que l'utilisateur saisit et ne calcule aucun impôt, retenue ni déclaration.

## Checklist R1–R29 (résumé)
R1–R10 ok : une seule action principale par fenêtre (violet), 6 éléments dans le formulaire (type, date, forme, montant, note, phrase), rien d'ajouté hors demande. R11–R13 ok : palette en place, ✕ en haut à droite. R14–R28 ok : composants existants (`modal()` de compta.js, `.cmpSeg`, `.comptaField`, `.comptaFiltersScroll`, `detailRow` et la fenêtre de répartition de Capitale), cibles 44 px, texte 14 px au moins, vouvoiement. R29 ok : `TMT.ui.dockEnregistrer` réutilisé. R50 ok.
Écarts justifiés : (1) quatre types ne tiennent pas côte à côte : la rangée défile comme celle des filtres des Saisies (même composant, une règle CSS de 1 ligne retire son débord dans la fenêtre) ; à 360 px « Achat » est coupé tant qu'on n'a pas fait défiler ; (2) libellés non traduits en anglais (i18n.js, fichier partagé, non touché) ; (3) les raccourcis « + Rentrée / + Sortie » du Chrono (app.js) ne sont pas touchés.

## R30
Plan visuel = besoins de Gaspard du 22 déc. 2026 (`../../comptabilite-besoins.md`) et feu vert général d'Émilien sur Capitale relayé par Gaspard. Oui visuel d'Émilien à confirmer avant main.
