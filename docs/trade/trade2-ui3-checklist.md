# Trade 2, lot 6a (Interface Experts) : checklist R1 à R57 et captures

Branche `claude/trade2-ui3b`. Fichiers : `public/js/trade2.js` (Partage, onglet Expert, Suivre, Devenir expert, abonnés, popups d'écarts), `public/css/trade2.css`, `public/sw.js` (CACHE_VERSION seule, v1980), ce document et `docs/trade/captures/ui3-*`. Aucun code ajouté à `app.js`, `styles.css`, `i18n.js`, aux fichiers `capitale-*` ni au serveur (routes `/api/trade2/prefs`, `/expert/*`, `/experts/*` du lot 3, inchangées). Maquette : `module-complet-maquette.html` C1 à C7.

Captures (avant : l'onglet et la ligne Partage n'existaient pas ; après, 390 et 360 px) : `docs/trade/captures/ui3-NN-<nom>-390.png` et `-360.png`, NN de 01 à 31 et de 40 à 50 : 01 portefeuille sans onglet Expert, 02 Paramètres (ligne Partage), 03 Partage option désactivée, 04 option activée, 05 Expert sans expert (état vide), 06 à 07 Suivre un expert (consentement, code inconnu), 08 à 09 Expert (un seul), 10 à 11 popup des écarts, 12 à 13 répartition de l'expert, 14 dates d'achat, 15 à 17 experts suivis et demande en attente, 18 à 21 menu déroulant (plusieurs experts, fermé et ouvert), 22 confirmation de retrait, 23 à 25 Devenir expert (activation, code affiché une fois), 26 réglages d'expert, 27 à 28 abonnés (demande, acceptés), 29 à 31 confirmations (retirer un abonné, régénérer, désactiver), 40 à 41 menu avec un nom long, 42 moi sans position, 43 expert sans position, 44 aucune position, 45 erreur réseau, 46 erreur dans une fenêtre, 47 à 48 expert qui m'a retiré (404), 49 à 50 option désactivée avec un expert suivi (retrait possible).

Écrans : Paramètres > Partage (interrupteur « Me comparer à des experts », experts suivis avec « Se retirer », « Devenir expert ») ; onglet Expert (menu déroulant « Marc ▾ » quand on suit plusieurs experts, simple onglet avec un seul, état vide sans expert) ; cartes « Écart par secteur » et « Écart global » ; popup « Écart avec <expert> » ; popup « Répartition de <expert> » ; popup « <valeur> · <expert> » (dates et prix d'achat) ; « Suivre un expert » (code ou identifiant + case de consentement) ; « Devenir expert » (nom d'affichage, mode, consentement, code et identifiant affichés une fois, régénérer, désactiver) ; « Mes abonnés » (accepter, refuser, retirer).

## Checklist (cochée ou justifiée)
- R1 [x] une action principale par écran : Suivre un expert, Activer le partage, Enregistrer ; le reste est une ligne ou un lien discret.
- R2 [x] onglet Expert : deux cartes et une phrase ; fenêtres : titre, liste, une note.
- R3 [x] menus et interrupteur en haut, listes puis note, séparés par de l'espace.
- R4 [x] actions destructrices (se retirer, retirer un abonné, régénérer, désactiver) : rouge discret et confirmation TMT.ui.confirm.
- R5 [x] mots courts et déjà utilisés (Partage, Expert, Suivre, Retirer, Accepter, Refuser).
- R6 [x] espacements 8/12/16/24 ; aucune carte dans une carte (dans les fenêtres les lignes reposent sur le verre de la fenêtre, `.t2CardBody .cmpGlass`).
- R7 [x] cibles 44 px (lignes 56 px, boutons « Se retirer / Accepter / Refuser » 44 px, case de consentement 44 px, interrupteur dans une ligne entière cliquable) ; texte 13 px au minimum. Seul le ✕ commun mesure 32 px visuels (composant R13, inchangé).
- R8 [x] rien d'affiché par défaut : option désactivée = aucun onglet, aucune donnée d'expert, aucun texte de plus.
- R9 [x] ajout demandé par Gaspard (lot 6a) ; rien d'autre.
- R10 [x] captures 390 et 360 px jointes.
- R11 [x] jetons existants (--purple, --text, --text-light, --sep, --pop-bg, --glass-bg, --danger, --grey-violet).
- R12 [x] rouge seulement pour retirer, désactiver et les erreurs ; vert/rouge de performance comme au lot 4 ; aucune couleur nouvelle.
- R13 [x] ✕ en haut à droite de chaque fenêtre (TMT.ui.closeBtn via popup()).
- R14 [x] verre commun des fenêtres (.cmpGlass) et des cartes.
- R15 [x] aucune icône nouvelle (›, ▾, ▴ et ＋ sont des caractères de texte).
- R16 [x] les secteurs n'ont pas de couleur propre : nuances du violet par shade() (TMT.poleColor), « Reste » en --grey-violet.
- R17, R17 bis, R18 [x] barre des volets inchangée ; menu déroulant en fond uni --pop-bg ; fenêtres centrées à ✕.
- R19, R20 [x] sans objet.
- R21 [x] chevrons › à droite des lignes qui ouvrent un écran (TMT.ui.chev) ; flèche ▾ du menu à droite du nom.
- R22 [x] traits pleine largeur (.cmpSepRow), dernière ligne sans trait (R51).
- R23 [x] « Suivre un expert » dans Partage = TMT.ui.addBtn ; aucune croix recopiée.
- R24 [x] aucun verre fort ajouté.
- R25, R26 [x] sans objet.
- R27 [x] mécanique existante réutilisée : popup(), formWindow(), row(), pie(), seg(), `.t2PickList/.t2PickOpt` (menu déroulant du lot 5) ; seul ajout : onglet-menu, car l'onglet devait lui-même s'ouvrir par-dessus le contenu.
- R28 [x] bouton rouge seulement dans les confirmations de retrait (TMT.ui.confirm).
- R29 [x] aucun composant de composants.css recopié : interrupteur `.toggleSwitch` existant, `.cmpSubTabs`, `.cmpSeg`, `.cmpBtn`, `.cmpBlockTitle`, `.cmpSepRow`, `TMT.ui.confirm/dockEnregistrer/removeBtn/addBtn` ; camembert redessiné par pie() du lot 4 ; composants-garde-test : seuls les 2 écarts préexistants (objectifs-page3.css:437, reglages.css:129).
- R30 [x] maquette C1 à C7 validée par Gaspard, décisions 1 à 5 de la demande ; captures finales jointes.
- R31 [x] fenêtres sur .cmpGlass ; menus unis (--pop-bg).
- R37 [x] aucun cadre autour d'une icône ; « Se retirer » est un texte.
- R38 [x] aucun titre de module en haut de page.
- R39 [x] sans objet.
- R40 [x] champs au verre commun (champ, menu).
- R41 [x] titres de blocs en .cmpBlockTitle.
- R42 [x] choix à 2 options (mode de partage) en .cmpSeg.
- R43 [x] suppressions (se retirer, retirer un abonné, désactiver) : croix rouge commune (TMT.ui.removeBtn) ou lien texte rouge, toujours après confirmation.
- R44 [x] Portefeuille / Répartition / Historique / Expert en .cmpSubTabs ; avec plusieurs experts, l'onglet devient « Nom ▾ » (menu), comme demandé (décision 2).
- R45, R46 [x] sans objet.
- R47 [x] teintes par TMT.poleColor seulement.
- R48, R49 [x] sans objet.
- R50 [x] Enregistrer, Suivre et Activer le partage sont décollés (TMT.ui.dockEnregistrer), violet pâle tant que la saisie est incomplète ou inchangée (R35/R52).
- R51 [x] dernière ligne sans trait.
- R52 [x] état inactif commun (.cmpBtnInactif).
- R53, R54, R55 [x] sans objet.
- R56 [x] aucune feuille du bas : pop-up centrés.
- R57 [x] vouvoiement partout (écrans, messages, aria-label, confirmations) ; seule exception : le texte de la case de consentement parle à la première personne (« J'ai compris et j'accepte… »), formule de consentement.
- R58 [x] champs : verre commun, 44 px, étiquette au-dessus, texte saisi toujours par .value (aucune donnée en innerHTML).
- R59 [x] boutons de menu sans contour ni ombre ; liseré seulement au focus clavier.
- R60 [x] aucun montant coupé (retours à la ligne, ellipse seulement sur les noms).
- F1 [x] aucun onglet de la barre ajouté (sous-onglet de la page Trade) ; F2 [x] la comparaison n'est qu'ici ; F3 [x] ; F4 [x] ; F5 [x] rien retiré.

## Règles de partage respectées à l'écran
- Option désactivée par défaut ; désactivée : aucun onglet Expert, aucune requête `/experts/:id/*`, la liste des suivis n'affiche ni nom ni donnée (« Expert », date), « Se retirer » reste possible (Loi 25). Vérifié : routes d'expert 403 quand l'option est coupée.
- Consentement : case obligatoire (bouton inactif sans elle, `consent:true` envoyé), texte clair : l'expert verra votre prénom, vous verrez ses positions, retrait à tout moment. Côté expert : consentement explicite à l'activation, désactiver prévient que les abonnés seront retirés.
- Le code ne s'affiche qu'une fois (fenêtre dédiée, jamais rechargée) ; l'identifiant public est copiable ; régénérer demande confirmation (l'ancien code et l'identifiant changent). Abonnés : prénom seulement.
- Textes venant d'autrui (nom d'expert, prénom d'abonné, symboles) toujours par textContent ; Échap ferme la fenêtre du dessus seulement (menu ouvert et confirmations d'abord).
- Cas limites vus en capture : expert sans position, moi sans position (écart plafonné à 50 % expliqué sans alarme), aucune position des deux côtés, erreur réseau avec « Réessayer » (onglet et fenêtres), expert qui a coupé son partage (404 : message clair, retrait de la liste, bascule sur l'expert restant), nom d'expert de 30 caractères.

## Limites et points d'attention
- Un nom d'expert long est tronqué dans l'onglet-menu (« M… ▾ » à 360 px) : le nom complet reste dans la liste ouverte et dans la carte. Les trois onglets fixes ne peuvent pas rétrécir.
- Écart global : peut dépasser 50 % quand les deux portefeuilles ont des secteurs différents (68,1 % sur la capture 20) ; la phrase d'explication du plafond à 50 % ne s'affiche que si l'un des deux n'a aucune position.
- Un utilisateur sans aucune position voit l'écran de mise en route (lot 4) et non l'onglet ; les captures 42 à 44 simulent la réponse de `/compare` pour montrer ces états.
- Le compteur d'abonnés d'« Devenir expert » se recharge quand on accepte ou retire quelqu'un ; une saisie non enregistrée du nom est alors perdue.
- `CACHE_VERSION` passe à v1981 (staging était à v1980). La branche part d'avant v1979 : un rebase sur `origin/staging` est à faire par le coordinateur avant fusion.
