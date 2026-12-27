# Trade 2, lot 10 (en-tête « Réglage module » et poignée Modules) : checklist R1 à R57 et captures

Branche `claude/trade2-ui8`. Fichiers : `public/js/trade2.js` (`buildHeader`), `public/js/modules.js` et `public/css/trade2.css` (poignée de la ligne Trade, bouton de l'en-tête), `public/sw.js` (CACHE_VERSION seule). Demandes de Gaspard, 27 déc. 2026 : la ligne Trade de Réglages > Modules a la même poignée ≡ que les autres lignes ; l'engrenage de l'en-tête de Trade est remplacé par le bouton texte « Réglage module ». **Croix ✕ conservée** : la retirer contredit R13 (fermeture d'un plein écran = croix), règle verrouillée réservée à Émilien.

Captures (390 et 360 px) : `captures/ui8-01-modules-poignee-*.png` (Réglages > Modules), `ui8-02-entete-trade-*.png` (en-tête), `ui8-03-reglage-module-*.png` (fenêtre ouverte par le bouton).

## Checklist
- R1 [x] aucune action principale ajoutée ; « Réglage module » est une action secondaire (`.cmpBtn.cmpBtnIdle`, composant commun). R4 [x] sans objet. R5 [x] libellé demandé par Gaspard. R6 [x] aucune carte dans une carte. R7 [x] bouton de 36 px de haut minimum, texte 13 px ou plus.
- R13 [x] la croix ✕ (composant commun `TMT.ui.closeBtn`) reste en haut à droite. R15 [x] l'engrenage n'est plus utilisé dans cet en-tête. R29 [x] composants communs réutilisés (`cmpBtn`, `closeBtn`), rien recopié.
- Couleurs [x] aucune nouvelle ; violet cendré et jetons existants. Vouvoiement (R57) [x] sans objet (libellé nominal).
- Poignée de la ligne Trade : visible comme les autres lignes, sans effet (Trade n'est pas un volet de la barre) ; choix de Gaspard.
- Autres règles : sans objet (aucun autre élément modifié).
