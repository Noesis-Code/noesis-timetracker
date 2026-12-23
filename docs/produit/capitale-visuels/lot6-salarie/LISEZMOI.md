# Capitale, lot 6 « Salarié » : captures du code (23 déc. 2026)

Captures réelles à 390 px et 360 px (`-390.png`, `-360.png`), données de démonstration (taux, retenues saisis pour l'exemple : l'app n'en propose aucun).
Avant/après : les écrans 01 à 06 et 09 (partie « Net ») sont NOUVEAUX ; Revenu (07, 08) garde sa mise en page, il gagne des lignes seulement si des réglages existent.

- `01` pop-up de paramétrage : nouvelle ligne « Retenues et heures » sous « Paie » ; `02` fenêtre à 4 lignes (retenues, heures supplémentaires, congés payés, banque d'heures)
- `03` retenues (liste libre, ajout, retrait) ; `04` heures supplémentaires (seuil par semaine, taux majoré) ; `05` congés payés (%) ; `06` banque d'heures (solde, entrées/sorties datées)
- `07` Revenu, semaine en cours (congés, brut, retenues) ; `08`, `08b` semaine précédente (45 h : heures supplémentaires, congés, brut, retenues, net, « Prochaine paie estimée »)
- `09` « Paie à répartir » : la répartition porte sur le NET (brut moins retenues indiqué sous la date)
- Non capturée : ligne grise « Banque d'heures : +1 h 30 » dans Avancé de la fiche d'activité (même composant `.capNote` que la ligne existante).

## Règles de calcul
Montants en centimes ; pourcentages à 2 décimales ; chaque retenue arrondie au centime le plus proche sur le brut, jamais au-delà du brut. Brut = salaire + pourboires + exceptionnel + majoration (heures au-delà du seuil de la semaine, du lundi au dimanche, à taux x (majoration - 1)) + congés (% du salaire, majoration comprise). Un salaire corrigé à la main ne reçoit pas de majoration. Aucun taux fiscal prérempli.

## Checklist R1–R29 (résumé)
R1–R10 ok : aucune option ajoutée hors demande, réglages repliés (une ligne dans le pop-up, 4 lignes dans la fenêtre, 3 à 4 éléments par écran), listes à ligne séparée, textes en « vous ». R11–R13 ok : palette en place, violet principal, ✕ en haut à droite de chaque fenêtre. R14–R28 ok : composants existants (`TMT.capitale.modal`, `TMT.ui.addBtn/removeBtn/chev`, `.cmpSeg`, `.capPaieRow`), cibles 44 px, texte 15 px, aucun bouton d'envoi hors zone. R29 ok : `TMT.ui.dockEnregistrer` réutilisé (jamais recopié). R50/R51 : Enregistrer décollé, dernière ligne sans trait.
Écart justifié : le libellé « Heures supplémentaires » passe sur deux lignes à 390 px dans la fenêtre (02), sans abréviation inventée.

## R30
Plan visuel = réponses de Gaspard du 22 déc. 2026 (`../../comptabilite-besoins.md`) et feu vert général d'Émilien sur Capitale relayé par Gaspard. Oui visuel d'Émilien à confirmer avant main. Anglais : aucune chaîne Capitale n'existe en anglais dans `i18n.js` (aucun test ne l'exige).
