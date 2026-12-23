# Lot 1 : type d'activité et volet Comptabilité séparé (22 déc. 2026)

Branche `claude/compta-type-volet`. Captures à 390 px et 360 px (suffixe `-390` / `-360`), fond sombre. Préfixe `avant-` = `origin/staging` ; sans préfixe = branche.

| Fichier | Contenu |
|---|---|
| `1-fiche-activite` | Fiche d'une activité : le choix Perso / Salarié / Projet remplace l'interrupteur « Comptabilité » (avant : `avant-1-fiche-activite`) |
| `2-question-types`, `2b-question-choisie` | Fenêtre unique pour les activités sans type : une ligne par activité, ✕ en haut à droite, Enregistrer inactif tant que rien n'est choisi |
| `3-capital-p1` à `p3` | Volet Capital, 3 pages et 3 points : Revenu, Comptes et actifs, Partage (avant : 4 pages avec la Comptabilité) |
| `4-comptabilite` | Volet Comptabilité seul, une page, sans points, pilule Outils |
| `5-tiroir`, `5b-tiroir` | Tiroir : ligne « Comptabilité » ajoutée sous « Capital » (visible si une activité est Projet, ou sans type avec Comptabilité allumée) |

Les deux taches rouges floues du tiroir et des fenêtres viennent du décor de la capture (présentes aussi sur staging, `avant-5b-tiroir`), pas de ce lot.

## Checklist R1 à R29 (R30, R42 à R46, R50 à R52, R57 incluses quand elles s'appliquent)
- R1 [x] une action principale par écran (Enregistrer violet). R2 [x] fiche : une ligne remplacée par une ligne (Type), fenêtre de types : 2 lignes + 1 bouton ; au-delà de 7 activités la liste défile (max 50 vh).
- R3 [x] groupes séparés par l'espace. R4 [x] rien de destructeur ajouté. R5 [x] mots courts : Perso, Salarié, Projet, Type. R6 [x] espacements 8/12/16/24.
- R7 [x] boutons de 44 px, texte 13 px minimum. R8 [x] le type n'a pas de valeur par défaut affichée (aucun choix tant que non répondu). R9 [x] une option retirée (interrupteur Comptabilité) pour une ajoutée (Type).
- R11 [x] jetons violet cendré seulement, aucune couleur nouvelle. R12 [x] aucun rouge ajouté. R13 [x] ✕ de la fenêtre = `TMT.ui.closeBtn` en haut à droite.
- R14 [x] verre existant (`.cmpConfirmCard.cmpGlass`). R15 [x] icônes existantes ; Capital garde la sienne ; Comptabilité reçoit un registre au même gabarit trait (aucune icône déjà dessinée du registre ne convenait : seule icône nouvelle, à confirmer par le relecteur). R16 [x] point de couleur d'activité dans la fenêtre. R17/R24 [x] aucun verre fort ajouté.
- R18 [x] tiroir : une ligne ajoutée au groupe Allocation. R19 [x] fiche d'activité inchangée dans sa structure. R20 [x] n/a. R21 [x] n/a (aucune flèche ajoutée). R22 [x] traits pleine largeur (`--sep`).
- R23/R29 [x] composants uniques : `TMT.ui.typeSeg` (`.cmpSeg`), `TMT.ui.confirm` étendu (`segRows`), `.cmpBlockTitle`, `.cmpBtn` ; copie Trade resynchronisée (`scripts/sync-composants.js`). R25 [x] n/a. R26 [x] interrupteur et sa classe `capRevOff` retirés avec la fonction.
- R27 [x] mécanique de confirmation existante réutilisée. R28 [x] bouton principal violet, aucun rouge. R30 [x] plan visuel = les réponses de Gaspard du 22 déc. 2026 (choix Perso/Salarié/Projet, volet Comptabilité à part, 4e page renommée « Partage »). Validation d'Émilien : feu vert général sur Capitale relayé par Gaspard (« Il valide tout, j'ai son feu vert ») ; le Oui visuel d'Émilien pour la disposition reste à confirmer, et le retour en arrière est simple.
- R42 [x] choix à 3 options = `.cmpSeg`. R43/R44/R45/R46 [x] n/a. R47 [x] activité = point de couleur à gauche du nom. R50 [x] n/a (pas de dock). R51 [x] dernière ligne sans trait. R52 [x] Enregistrer inactif = violet pâle. R57 [x] vouvoiement (« Quel est le type de chaque activité ? »).
- R38 [x] aucun titre de volet affiché. R40/R41 [x] titres de bloc en `.cmpBlockTitle`.

## Justifications et écarts
- Volet Capital sans pilule de retour « Objectifs » : la pilule appartient à la Comptabilité ; le tiroir suffit (comme Horaire).
- Ligne « Capital » masquée du tiroir si le module Capitale est éteint (le volet serait vide).
- Salarié : active l'activité rémunératrice avec un taux à 0 (la validation « Indiquez le salaire horaire » ne s'applique pas à ce chemin) ; le taux se règle ensuite dans Revenu.
