# Trade 2, lot 10 (en-tête « Réglage module » et poignée Modules) : checklist R1 à R57 et captures

Branche `claude/trade2-ui8`. Fichiers : `public/js/trade2.js` (`buildHeader`), `public/js/modules.js` et `public/css/trade2.css` (poignée de la ligne Trade, bouton de l'en-tête), `public/sw.js` (CACHE_VERSION seule). Demandes de Gaspard, 27 déc. 2026 : la ligne Trade de Réglages > Modules a la même poignée ≡ que les autres lignes ; l'engrenage de l'en-tête de Trade est remplacé par le bouton texte « Réglage module ». **Croix ✕ conservée** : la retirer contredit R13 (fermeture d'un plein écran = croix), règle verrouillée réservée à Émilien.

Captures (390 et 360 px) : `captures/ui8-01-modules-poignee-*.png` (Réglages > Modules), `ui8-02-entete-trade-*.png` (en-tête), `ui8-03-reglage-module-*.png` (fenêtre ouverte par le bouton).

## Checklist
- R1 [x] aucune action principale ajoutée ; « Réglage module » est une action secondaire (`.cmpBtn.cmpBtnIdle`, composant commun). R4 [x] sans objet. R5 [x] libellé demandé par Gaspard. R6 [x] aucune carte dans une carte. R7 [x] bouton de 36 px de haut minimum, texte 13 px ou plus.
- R13 [x] la croix ✕ (composant commun `TMT.ui.closeBtn`) reste en haut à droite. R15 [x] l'engrenage n'est plus utilisé dans cet en-tête. R29 [x] composants communs réutilisés (`cmpBtn`, `closeBtn`), rien recopié.
- Couleurs [x] aucune nouvelle ; violet cendré et jetons existants. Vouvoiement (R57) [x] sans objet (libellé nominal).
- Poignée de la ligne Trade : visible comme les autres lignes, sans effet (Trade n'est pas un volet de la barre) ; choix de Gaspard.
- R2 et R3 [x] aucun écran, bloc ni ligne ajouté. R8 à R12 [x] aucune couleur, aucun texte de couleur ni halo nouveau (le bouton garde le style commun `.cmpBtnIdle`, violet cendré). R14 [x] sans objet. R16 à R19 [x] aucun élément ajouté ni déplacé hors du bouton d'en-tête. R20 à R28 [x] sans objet (aucune fenêtre, liste, saisie, confirmation, ni état vide touchés).
- R30 [x] demande de Gaspard (27 déc. 2026, « remplace l'icône réglages par réglage module », « 2 » = poignée visible) ; capture du plan = capture finale `ui8-02-entete-trade-390.png` : l'en-tête montre le bouton « Réglage module » à gauche et la croix à droite, conforme à la demande. R31 à R36 [x] sans objet (verre, halos, animations non touchés). R37 à R49 [x] sans objet (aucun champ, bouton d'envoi, menu ni pastille touché). R50 à R56 [x] sans objet (aucune action d'enregistrement, ligne, ni feuille du bas ajoutées).
- R57 [x] libellé nominal, aucun tutoiement. R58 [x] `textContent` (aucune injection HTML). R59 [x] bouton sans contour ajouté : celui du style commun.
- F1 [x] aucun onglet ajouté ; F2 à F4 [x] sans objet ; F5 [x] rien retiré hors l'engrenage de l'en-tête de Trade (remplacé par le bouton texte demandé).
