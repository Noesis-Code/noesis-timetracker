# Trade 2, lot 5 (Historique) : checklist R1 à R57 et captures

Branche `claude/trade2-ui2b`. Fichiers : `public/js/trade2.js` (onglet Historique, courbes SVG, plein écran, menus, choix d'une valeur, détail d'un achat), `public/css/trade2.css`, `public/sw.js` (CACHE_VERSION seule), ce document et `docs/trade/captures/ui2-*`. Aucun code ajouté à `app.js`, `styles.css`, `i18n.js` ni au serveur (route `GET /api/trade2/history` du lot 1, inchangée).

Captures (avant : l'onglet n'existait pas ; après, 390 et 360 px) : `docs/trade/captures/ui2-*-390.png` et `ui2-*-360.png` : normal, normal-bas-fab (fin de page avec le bouton de synchronisation), appui-long, plein-long-secteur, plein-appui-long-souris, menu-trie-ouvert, menu-frequence-ouvert, plein-par-compte, popup-choix-valeur, valeur-points-achat, detail-achat, vide, clavier.

Écrans : Historique (31 jours, période exacte, échelle des dates et des montants, « Au <date> », rendement masqué si null, « ⤢ Plein écran »), appui long (repère + bulle), plein écran (menus Fréquence/Trié par, légende, total), popup « Choisir une valeur », courbe d'une valeur avec points d'achat et détail d'un achat, état vide.

## Checklist (cochée ou justifiée)
- R1 [x] l'action principale reste le « + » de l'écran vide ; la vue courbe n'a que le lien « Plein écran », discret.
- R2 [x] vue normale : titre, période, courbe, total, note (5 éléments) ; plein écran : 2 menus (3 en tri Valeur), courbe, légende, total.
- R3 [x] menus groupés en haut, courbe puis chiffres dessous, séparés par de l'espace.
- R4 [x] aucune action destructrice dans ce lot.
- R5 [x] mots courts et déjà utilisés (Historique, Valeur, Secteur, Compte, Prix, Quantité).
- R6 [x] espacements 8/12/16/24 ; aucune carte dans une carte (dans les fenêtres la courbe repose sur le verre de la fenêtre).
- R7 [x] cibles 44 px (menus, options, lien, points d'achat à zone de toucher de 44 px), tout texte à 13 px au minimum (axes, étiquettes, bulle).
- R8 [x] Long est la valeur par défaut du plein écran et n'est pas un réglage de plus ; rien d'autre n'est affiché par défaut.
- R9 [x] ajout demandé (lot 5) ; rien d'autre.
- R10 [x] captures 390 et 360 px jointes.
- R11 [x] jetons existants seulement (--purple, --text, --text-light, --bg, --sep, --pop-bg, --glass-bg).
- R12 [x] vert/rouge seulement pour le rendement (comme le lot 4) ; aucune couleur nouvelle.
- R13 [x] ✕ en haut à droite de chaque fenêtre (TMT.ui.closeBtn).
- R14 [x] verre commun des fenêtres (.cmpGlass) et des cartes ; le bouton des menus reprend --glass-bg/--glass-blur.
- R15 [x] aucune icône nouvelle (▾ ▴ et ⤢ sont des caractères de texte).
- R16 [x] secteurs sans couleur d'activité : les courbes prennent les nuances du violet (TMT.poleColor), une courbe seule est en --purple.
- R17 [x] aucun verre fort ajouté ; menus et bulle en fond uni --pop-bg (menus déroulants, R17/R31).
- R17 bis, R18 [x] barre des volets inchangée ; onglet Historique ajouté aux sous-onglets de la page Trade.
- R19, R20 [x] sans objet.
- R21 [x] chevrons › des listes à droite (.cmpChev) ; la flèche des menus est à droite du champ.
- R22 [x] traits pleine largeur (.cmpSepRow).
- R23 [x] boutons « + » = TMT.ui.addBtn ; aucune croix recopiée.
- R24 [x] aucun verre fort.
- R25 [x] sans objet (aucune marque de retrait).
- R26 [x] sans objet.
- R27 [x] mécanique existante : popup(), row(), légende .pieLegend* du camembert ; seul le menu déroulant est nouveau (aucun équivalent utilisable dans une fenêtre : .statsPeriodMenu passe sous le voile, z-index 300 contre 500).
- R28 [x] aucun rouge.
- R29 [x] aucun composant de composants.css recopié ; la palette du camembert est factorisée (shade()) et réutilisée par les courbes ; composants-garde-test : seuls les 2 écarts préexistants (objectifs-page3.css:437, reglages.css:129).
- R30 [x] demande validée sur maquette (B5 à B8, commentaires de Gaspard) ; captures finales jointes.
- R31 [x] fenêtres sur .cmpGlass ; menus déroulants et bulle unis (--pop-bg).
- R37 [x] aucun cadre autour des icônes ; le lien « Plein écran » est un texte.
- R38 [x] aucun titre de module en haut de page.
- R39 [x] sans objet.
- R40 [x] le bouton de menu a la même opacité de verre que les champs (--glass-bg, --glass-blur).
- R41 [x] titres de blocs en .cmpBlockTitle.
- R42 [x] choix entre quelques options : les menus à 3 options demandés par Gaspard remplacent .cmpSeg pour Fréquence/Trié par (demande explicite de la maquette).
- R43 [x] sans objet (aucune suppression).
- R44 [x] Portefeuille / Répartition / Historique en .cmpSubTabs.
- R45, R46 [x] sans objet.
- R47 [x] couleurs de séries par TMT.poleColor ; aucun autre calcul de teinte.
- R48-R49 [x] sans objet.
- R50 [x] sans objet (aucun bouton Enregistrer).
- R51 [x] dernière ligne sans trait (.cmpSepRow:last-child).
- R52 [x] sans objet.
- R53, R54, R55 [x] sans objet.
- R56 [x] aucune feuille du bas : pop-up centrés.
- R57 [x] vouvoiement partout (« Ajoutez », « connectez », aria-label, messages).
- R58 [x] sans objet (aucun champ de saisie).
- R59 [x] boutons de menu sans contour ni ombre ; seul le focus clavier trace un liseré (accessibilité).
- R60 [x] axe des montants : la marge s'élargit après mesure du texte, un montant n'est jamais coupé.
- F1 [x] aucun onglet de la barre ajouté (sous-onglet de la page Trade) ; F2 [x] l'historique n'est qu'ici ; F3 [x] ; F4 [x] ; F5 [x] rien retiré.

## Comportement
- Appui long 350 ms (ou souris maintenue) : repère vertical + bulle (date exacte, montant de chaque série avec sa pastille) ; elle suit le doigt, reste dans la fenêtre, se pose au-dessus du doigt ; relâcher efface. Un doigt qui bouge de plus de 8 px avant 350 ms = défilement normal (`touch-action: pan-y`) ; une fois l'appui long déclenché, le glissement ne fait plus défiler.
- Clavier : la courbe prend le focus, flèches gauche/droite (Maj = 7 jours), Début/Fin, Échap ; chaque courbe a un `aria-label` (début, fin, variation).
- Tri « Valeur » : popup de choix ; fermer sans choisir laisse le tri inchangé ; un troisième menu « Valeur » permet d'en changer.

## Limites et points d'attention
- Étiquette d'un achat sur deux lignes (date, puis « 60 parts à 31,00 $ ») au lieu d'une seule ligne : trop longue à 360 px. Si deux achats sont trop proches, l'étiquette du second est omise (le point reste touchable et ouvre son détail).
- La première teinte du violet (L* 90) est presque blanche : c'est la règle R47 appliquée telle quelle.
- La capture « vide » est prise sur le vrai écran avec la réponse de `/history` remplacée par une liste de points vide (le compte de test avait des achats).
- `CACHE_VERSION` passe à v1975 (staging était à v1974).
- La branche part d'avant v1974 de staging : un rebase sur `origin/staging` est à faire par le coordinateur avant fusion.
