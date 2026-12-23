# Capitale, lot 10 : partage du patrimoine (23 déc. 2026)

Captures réelles 390 et 360 px, `avant-*` (staging) et `apres-*`. R30 : plan visuel = demandes de Gaspard du 23 déc. 2026, feu vert général d'Émilien sur Capitale relayé par Gaspard ; Oui visuel d'Émilien à confirmer avant main.
`a` Comptes et actifs avec un bien immobilier ; `b` page Partager mon patrimoine ; `c` partageur (niveau par compte, types inclus : un interrupteur `toggleRow` par type) ; `d` partagé (Montant et % mélangés).

Checklist (coché = respecté ; N/A = justifié)
- R1 [x] action principale Enregistrer en violet. R2 [x] types repliés par défaut (affichés seulement si « Inclure automatiquement… » est activé) ; la liste des comptes dépend de l'utilisateur. R3 [x] groupes séparés par l'espace. R4 [x] retrait du partage en croix rouge, en coin.
- R5 [x] mots courts (Montant, %, Immobilier). R6 [x] espacements 8/12/16/24. R7 [x] cibles 44 px, texte ≥ 13 px. R8 [x] niveau par défaut = celui du partage. R9 [x] rien d'ajouté hors demande.
- R10 [x] captures 390 et 360 px jointes. R11 [x] palette violette. R12 [x] seul le rouge de retrait. R13 [x] croix en haut à droite, plus de chevauchement du montant.
- R14 [x] verre `.cmpGlass` existant. R15 [x] icônes inchangées. R16 [N/A] aucune couleur d'activité. R17 [N/A] aucun verre fort ajouté. R18 [N/A] barre des volets inchangée. R19 [N/A] pas de Réglages.
- R20 [N/A] pas de Statistiques. R21 [x] flèches inchangées. R22 [x] séparateurs `.cmpSepRow`. R23 [x] mêmes contrôles (+, croix, interrupteurs). R24 [x] aucun verre fort. R25 [x] croix `.cmpRemove--corner` existante.
- R26 [x] rien retiré. R27 [x] mécaniques existantes. R28 [x] confirmation `TMT.ui.confirm`. R29 [x] aucun composant nouveau : `.cmpSeg`, `toggleRow`, `removeBtn` réutilisés (pastilles retirées).
- R30 [x] voir ci-dessus. R46 [N/A] pas de flèches ‹ ›. R47 [N/A] pas de couleur de pôle. R48-R49 [N/A] voile retiré. R50 [x] Enregistrer reste dans la fiche, comme avant (pas un pop-up).
- R51 [x] dernière ligne sans trait. R52 [x] Enregistrer inactif = violet pâle (`cmpBtnInactif`). F1-F5 [x] formulaires : champs groupés, valeurs par défaut, validation inline, un bouton Enregistrer, messages en français « vous ».
