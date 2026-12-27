# Trade 2, lot 11 (guide de connexion Questrade dans l'application) : checklist R1 à R59, F1 à F5 et captures

Branche `claude/trade2-guide-app`. Fichiers : `public/js/trade2.js` (`openGuide`, bouton « Guide de connexion » dans la mise en route et dans la fenêtre « Courtier Questrade »), `public/css/trade2.css` (`.t2Steps`), `public/sw.js` (CACHE_VERSION seule). Demande de Gaspard, 27 déc. 2026 : un guide pour connecter chacun des connecteurs ; Trade n'en a qu'un (Questrade), le guide commun est dans `docs/connecteurs/` (une fiche par connecteur, ajoutée au branchement réel par la session « connexions extérieures »). Le texte de l'écran suit `docs/connecteurs/questrade.md`. Nouvel élément visuel : à valider par Émilien sur staging avant main.

Captures (390 et 360 px) : `captures/ui9-01-mise-en-route-*.png`, `ui9-02-guide-haut-*.png`, `ui9-03-guide-bas-*.png`, `ui9-04-courtier-*.png`.

## Checklist
- R1 [x] aucune action principale ajoutée : « Guide de connexion » est une action secondaire (`.cmpBtn.cmpBtnIdle`, composant commun). R2 et R3 [x] aucun écran ajouté : une fenêtre centrée au verre commun (`popup`, `.cmpConfirmCard`), comme les autres fenêtres de Trade. R4 [x] sans objet. R5 [x] mots déjà employés (Connecter Questrade, Coller un jeton, Retirer Questrade). R6 [x] aucune carte dans une carte. R7 [x] cibles 44 px (composant commun), texte 13 px au minimum.
- R8 à R12 [x] aucune couleur nouvelle (`--text-light` comme les notes existantes). R13 [x] fermeture = croix ✕ du composant commun (`closeBtn`) ; Échap et toucher hors de la fenêtre ferment aussi. R14 [x] sans objet. R15 [x] aucune icône ajoutée. R16 à R19 [x] bouton ajouté en fin de bloc d'actions, sans déplacer l'existant.
- R20 à R28 [x] sans objet (aucune saisie, liste éditable, confirmation ni état vide). R29 [x] composants communs réutilisés (`popup`, `cmpBtn`, `closeBtn`) ; seule `.t2Steps` est ajoutée (liste numérotée, marge et écart).
- R30 [x] demande de Gaspard ; plan = captures finales. R31 à R36 [x] verre commun, aucune animation ajoutée. R37 à R49 [x] sans objet. R50 à R56 [x] aucun bouton d'enregistrement, aucune feuille du bas ; la fenêtre défile, la croix reste visible.
- R57 [x] vouvoiement partout. R58 [x] `textContent` (aucune injection HTML). R59 [x] aucun contour ajouté : style commun.
- F1 [x] aucun onglet ajouté ; F2 à F4 [x] sans objet ; F5 [x] rien retiré.
- Contenu : aucune promesse que le connecteur ne tient pas (lecture seule, pas d'ordres) ; aucun secret ; les messages cités sont ceux de l'écran.
