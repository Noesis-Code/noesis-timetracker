# Trade 2, lot 4 (interface 1) : checklist R1 à R57 et captures

Branche `claude/trade2-ui1`. Fichiers : `public/js/trade2.js`, `public/css/trade2.css` (nouveaux) ; branchements d'une ligne dans `public/index.html` (link, script, `#trade2Page`), `public/sw.js` (cache + `CACHE_VERSION`), `public/js/modules.js` (état `trade2`, interrupteur Réglages > Modules), `public/js/barre-volets.js` (ligne « Trade » du tiroir, visible seulement si le module est actif). Aucun code ajouté à `app.js`, `styles.css`, `i18n.js` ni au serveur.

Captures (avant : écrans inexistants, seule la ligne « Trade » de Réglages > Modules est nouvelle dans un écran existant ; après, 390 et 360 px) : `docs/trade/captures/ui1-*-390.png` et `ui1-*-360.png` : mise en route, saisie-position, portefeuille, repartition, repartition-par-compte, mes-investissements, detail-achats, achat-form, parametres, courtier, synchronisation, comptes, bouton-synchro (fin de synchro), reglages-modules.

Écrans : mise en route (jeton Questrade ou saisie à la main), Portefeuille, Répartition + Positions (aperçu des 3 plus grosses, « Voir tout », camembert, bascule secteur/compte), « Mes investissements » (popup), détail des achats avec saisie manuelle, Paramètres de Trade (Courtier, Comptes, Autres investissements, Synchronisation, Mes données), Courtier Questrade, Synchronisation (journal), bouton flottant de synchronisation.

## Checklist (cochée ou justifiée)
- R1 [x] une action principale par écran, en violet (Connecter, Synchroniser maintenant, Enregistrer) ; le reste est discret (liens, « + » pointillé).
- R2 [x] au plus 7 éléments : le formulaire de position en a 7 (symbole, nom, secteur, compte, date, quantité, prix), les autres écrans moins ; les listes sont des lignes d'une même carte.
- R3 [x] champs liés groupés, séparés par de l'espace ; le plus fréquent en haut.
- R4 [x] « Retirer Questrade » et « Supprimer cette position » tout en bas, séparés, en rouge, jamais à côté de l'action principale.
- R5 [x] mots courts et les mêmes qu'ailleurs (Comptes, Synchronisation, Enregistrer, Retirer).
- R6 [x] espacements 8/12/16/24 ; dans les fenêtres, lignes et chiffres reposent sur le verre de la fenêtre (aucune carte dans une carte).
- R7 [x] cibles de 44 px (lignes de 56 px, boutons 48 px, croix et engrenage avec zone de toucher 44 px), texte de 13 px au minimum (étiquettes du camembert remontées à 13 px).
- R8 [x] valeurs par défaut non affichées : nom et secteur facultatifs, date du jour, aucun réglage inutile.
- R9 [x] rien n'est ajouté hors demande : pas de Historique ni d'Experts (lots 5 et 6), pas de ligne Partage.
- R10 [x] captures 390 px et 360 px jointes.
- R11 [x] jetons existants seulement (--purple, --text, --text-light, --bg, --sep, --on-action) ; sombre seul.
- R12 [x] vert/rouge (--good-text, --danger) seulement pour gain/perte des positions et rouge pour retirer/supprimer ; le statut de synchro est en texte neutre (pas de jaune).
- R13 [x] croix ✕ en haut à droite de la page et de chaque fenêtre (TMT.ui.closeBtn).
- R14 [x] verre commun .cmpGlass pour cartes et fenêtres ; aucun fond plein nouveau (le fond de page est --bg comme #tradePage).
- R15 [x] l'engrenage est le clone de celui du tiroir (jamais redessiné) ; l'icône de synchro et la ligne « Trade » du tiroir sont des icônes nouvelles pour une fonction nouvelle, au gabarit des autres.
- R16 [x] aucune couleur d'activité ; le camembert prend les nuances du violet par TMT.poleColor (règle R47) et un gris sable (--grey-violet) pour le reste.
- R17 [x] aucun verre fort ajouté ; le bouton flottant est un bouton d'action violet plein (jamais de verre sur un bouton violet).
- R17 bis, R18 [x] la barre des volets est inchangée ; une ligne « Trade » s'ajoute au tiroir (sous Capital) seulement si le module est actif ; l'activation est dans Réglages > Modules.
- R19 [x] sans objet (activités non touchées).
- R20 [x] sans objet (statistiques non touchées).
- R21 [x] flèches › toujours à droite de la ligne (.cmpChev).
- R22 [x] séparateurs pleine largeur de la cellule (.cmpSepRow).
- R23 [x] boutons « + » = TMT.ui.addBtn (.cmpAdd) ; croix rouge = .cmpRemove ; même style que partout.
- R24 [x] un seul verre fort : aucun ajouté.
- R25 [x] croix de retrait .cmpRemove (13 px, zone de toucher 44 px).
- R26 [x] le bouton flottant n'existe que si Questrade est connecté ; la ligne du tiroir disparaît avec le module.
- R27 [x] mécaniques existantes réutilisées (dock Enregistrer, confirm, groupes de lignes) ; aucune nouvelle.
- R28 [x] rouge seulement pour retirer/supprimer, toujours après TMT.ui.confirm (jamais confirm() natif).
- R29 [x] aucun composant recopié (test/composants-garde-test.js : seuls 2 écarts préexistants, objectifs-page3.css et reglages.css) ; le camembert est réécrit dans trade2.js comme demandé, avec les classes .pie* existantes.
- R30 [x] captures du résultat fournies ; pas de plan séparé (demande déjà validée sur maquette, docs/trade/module-complet-maquette.html).
- R31 [x] fenêtres sur le verre commun .cmpGlass, même opacité.
- R37 [x] icônes sans cadre (engrenage, ✕, crayon, flèches).
- R38 [x] aucun titre de module en haut de la page ; les titres des fenêtres restent.
- R39 [x] sans objet (aucune pièce jointe).
- R40 [x] champs transparents sur le verre de la fenêtre, jamais deux verres.
- R41 [x] titres de blocs en .cmpBlockTitle.
- R42 [x] choix entre options (secteur/compte, type de compte) en .cmpSeg.
- R43 [x] achats et positions supprimés par .cmpRemove après confirmation « Supprimer ».
- R44 [x] Portefeuille / Répartition en .cmpSubTabs.
- R45, R46 [x] sans objet (aucune navigation par flèches).
- R47 [x] teintes du camembert par TMT.poleColor ; aucun autre calcul de teinte.
- R48-R49 [x] sans objet (voile retiré).
- R50 [x] Enregistrer décollé qui remplace la barre (TMT.ui.dockEnregistrer) dans les fenêtres de saisie.
- R51 [x] dernière ligne sans trait (.cmpSepRow:last-child).
- R52 [x] bouton incomplet = violet pâle (.cmpBtnInactif / :disabled), avec ce qui manque dans son texte.
- R53 [x] sans objet (aucun tableau de catégories d'activités).
- R54 [x] sans objet (aucune heure ni pourcentage modifiable).
- R55 [x] sans objet (aucun responsable ni exécutant).
- R56 [x] aucune feuille du bas : pop-up centrés.
- R57 [x] vouvoiement partout (messages, libellés, aria-label) ; le message serveur « module inactif » (modulegate.js) reste à corriger, hors lot.
- F1 [x] aucun onglet ajouté ; F2 [x] chaque fonction à un seul endroit (le retrait de Questrade est seulement dans Courtier) ; F3 [x] Trade est un module avec une ligne de tiroir, pas un onglet ; F4 [x] « Mes données » reste léger ; F5 [x] rien retiré.

## Limites et points d'attention
- « Mes données » est une fenêtre d'information : l'export et la suppression propres à Trade viennent au lot 6.
- Les statuts de synchro (OK, Partiel, Échec) sont en texte neutre pour respecter R12 (le jaune est réservé).
- La page est sous la barre des volets (z-index 40 contre 50) : la barre reste visible, le bouton flottant est posé 12 px au-dessus d'elle à gauche (le bouton de l'assistant est à droite de la barre) ; la page se ferme quand on choisit un volet.
- Aucune donnée financière n'est gardée hors ligne ni après la fermeture de la page.
- Tests : `composants-garde` échoue sur 2 lignes préexistantes (objectifs-page3.css, reglages.css) ; 21 autres tests `*-test.js` touchant `public/` échouent à l'identique sur `origin/staging` (mêmes nombres d'échecs).
