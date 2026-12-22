# Trade 2, lot 6b (Autres investissements et Mes données) : checklist R1 à R57 et captures

Branche `claude/trade2-ui4`. Fichiers : `public/js/trade2.js` (écrans Autres investissements et Mes données), `public/sw.js` (CACHE_VERSION seule, v1983), `server/routes/trade2.js` (une route `GET /api/trade2/export`), `server/lib/trade2/exportdata.js`, `test/trade2-export-test.js` (ajouté à `test/run-tests.js`), ce document et `docs/trade/captures/ui4-*`. Aucun CSS ajouté (`trade2.css` inchangé), ni `app.js`, `styles.css`, `i18n.js`, ni fichier de Capitale. Maquette : `module-complet-maquette.html` E1 à E3, D2.

Captures (avant : « Autres investissements » en lecture seule et « Mes données » = un paragraphe ; après, 390 et 360 px) : `docs/trade/captures/ui4-NN-<nom>-390.png` et `-360.png` : 00 portefeuille, 01 Paramètres, 02 liste vide, 03 formulaire vide, 04 menu du type, 05 formulaire rempli (nom long), 06 une ligne, 07 liste remplie, 08 modification, 09 erreur serveur 4xx, 10 erreur réseau, 11 confirmation de suppression, 12 après suppression, 13 retour aux Paramètres, 14 portefeuille rechargé (total 18 946 $ = positions + autres), 15 à 16 Mes données (haut et bas), 17 téléchargement déclenché (« Le fichier a été téléchargé. »), 18 erreur d'export, 19 lien de retrait (Retirer Questrade), 20 liste en erreur réseau (« Réessayer »).

Écrans : Paramètres > Autres investissements = total, liste (nom, type, quantité, « mis à jour le »), « Ajouter un investissement », formulaire (Type en menu `pick()` : Cash liquide = `cash`, Or ou argent physique = `or`, Achat physique = `pieces`, Crypto = `crypto`, Actions = `actions`, Placement = `invest`, Autre = `autre` ; Nom ; Valeur actuelle en $ CAD ; Quantité facultative), modification et suppression avec confirmation, via `/api/patrimoine/accounts` (source manuelle, cents entiers côté serveur). Mes données = ce que Trade conserve (7 lignes d'une phrase), bouton « Exporter mes données Trade », retraits existants avec lien vers chaque écran. Après chaque ajout, modification ou suppression : `refresh2()` recharge le Portefeuille et la Répartition (vérifié : 3 800 $ + 15 146 $ = 18 946 $).

Export : `GET /api/trade2/export` (requireAuth, module actif, compte connecté seulement, `Cache-Control: no-store`, `Content-Disposition: attachment; filename="trade-donnees-AAAA-MM-JJ.json"`). Il réutilise `buildUserExport(userId).trade2` (la section Loi 25 existante, une seule source) et ajoute `others` (autres investissements, sans le compte bancaire). Jamais le jeton (seulement `brokerConnected`), jamais le code d'expert ni son empreinte, abonnés par prénom seulement. Test : 401, 403 module inactif, contenu, isolement entre deux comptes, absence de jeton, code, empreinte, nom de famille, compte bancaire et données d'autrui.

## Checklist (cochée ou justifiée)
- R1 [x] une action principale par écran : Ajouter un investissement, Enregistrer, Exporter mes données Trade ; le reste est une ligne.
- R2 [x] liste + un bouton + une note ; Mes données : trois blocs courts.
- R3 [x] total en haut, liste, bouton, note.
- R4 [x] suppression : rouge discret dans le formulaire (croix commune) et confirmation TMT.ui.confirm.
- R5 [x] mots courts, déjà utilisés (Ajouter, Modifier, Supprimer, Exporter, Retirer).
- R6 [x] espacements 8/12/16/24 ; aucune carte dans une carte (lignes sur le verre de la fenêtre).
- R7 [x] cibles 44 px (lignes 56 px, champs 44 px, menu 44 px, options du menu 44 px, boutons 44 px) ; texte 13 px au minimum. Seul le ✕ commun mesure 32 px visuels (composant R13, inchangé).
- R8 [x] rien d'affiché par défaut ; l'écran vide dit quoi faire en une phrase.
- R9 [x] demande d'Émilien (lot 6b) ; rien d'autre ajouté.
- R10 [x] captures 390 et 360 px jointes.
- R11 [x] jetons existants seulement (--purple, --text, --text-light, --sep, --danger, --glass-bg).
- R12 [x] rouge seulement pour supprimer et les erreurs ; aucune couleur nouvelle.
- R13 [x] ✕ en haut à droite de chaque fenêtre (TMT.ui.closeBtn via popup()) ; Échap ferme la fenêtre du dessus seulement (vérifié : la liste reste ouverte quand le formulaire se ferme).
- R14 [x] verre commun (.cmpGlass).
- R15 [x] aucune icône nouvelle.
- R16 [x] sans objet (aucune couleur de secteur ni de pôle).
- R17, R17 bis, R18 [x] barre des volets inchangée ; fenêtres centrées à ✕.
- R19, R20 [x] sans objet.
- R21 [x] chevrons › (TMT.ui.chev) à droite des lignes qui ouvrent un écran ; flèche ▾ du menu à droite du type.
- R22 [x] traits pleine largeur (.cmpSepRow), dernière ligne sans trait (R51).
- R23 [x] « Ajouter un investissement » = TMT.ui.addBtn ; aucune croix recopiée.
- R24 [x] aucun verre fort ajouté.
- R25, R26 [x] sans objet.
- R27 [x] mécanique existante réutilisée : popup(), formWindow(), field(), input(), pick() (menu du lot 5), row().
- R28 [x] bouton rouge seulement dans la confirmation de suppression.
- R29 [x] aucun composant recopié : TMT.ui.addBtn/removeBtn/confirm/dockEnregistrer/closeBtn, .cmpBtn, .cmpBlockTitle, .cmpSepRow, .cmpGlass ; composants-garde-test : seuls les 2 écarts préexistants (objectifs-page3.css:437, reglages.css:129).
- R30 [x] maquette E1 à E3, D2 ; captures finales jointes.
- R31 [x] fenêtres sur .cmpGlass ; menu uni (--pop-bg).
- R37 [x] aucun cadre autour d'une icône.
- R38 [x] aucun titre de module en haut de page.
- R39 [x] sans objet.
- R40 [x] champs au verre commun.
- R41 [x] titres de blocs en .cmpBlockTitle.
- R42 [x] choix à 2 options : sans objet (7 types = menu déroulant du lot 5, pas un nouveau contrôle).
- R43 [x] suppression : croix rouge commune (TMT.ui.removeBtn), toujours après confirmation.
- R44 [x] sous-onglets inchangés.
- R45, R46 [x] sans objet.
- R47 [x] aucune teinte ajoutée.
- R48, R49 [x] sans objet.
- R50 [x] Enregistrer décollé (TMT.ui.dockEnregistrer), violet pâle tant que la saisie est incomplète (texte : « Il manque le nom », « Il manque la valeur », « La quantité est invalide »).
- R51 [x] dernière ligne sans trait.
- R52 [x] état inactif commun (.cmpBtnInactif), aussi pendant l'export.
- R53, R54, R55 [x] sans objet.
- R56 [x] aucune feuille du bas : pop-up centrés.
- R57 [x] vouvoiement partout (écrans, messages, aria-label, confirmation). Les messages d'erreur du serveur Patrimoine (« Valeur invalide. ») sont neutres ; le message 403 de module désactivé du serveur (« Réactive-le dans Réglages ») est remplacé côté client par « Trade n'est pas activé pour ce compte. ».
- R58 [x] champs : verre commun, 44 px, étiquette au-dessus, textes saisis par .value, noms et montants par textContent.
- R59 [x] boutons de menu sans contour ; liseré au focus clavier seulement.
- R60 [x] aucun montant coupé (retour à la ligne sous les lignes, ellipse seulement sur un nom long ; titre « Retirer Questrade » raccourci pour tenir à 360 px).
- F1 [x] aucun onglet ajouté ; F2 à F4 [x] ; F5 [x] rien retiré (la ligne « Saisies à la main dans Patrimoine » devient un écran de saisie).

## Décision réservée à Émilien (non construite)
Aucun bouton « Supprimer toutes mes données Trade » : la suppression de données exige son accord. Mes données ne liste que les retraits qui existent déjà : retirer Questrade et ses données, supprimer une position, supprimer un achat, se retirer d'un expert.

## Limites et points d'attention
- Les autres investissements sont les mêmes lignes que Patrimoine (Capital), tous types sauf « Compte bancaire » : modifier ou supprimer ici change Capital (dit à l'écran et dans la confirmation). « Achat physique » correspond au type `pieces` (libellé « Pièces » dans Capital).
- La valeur de chaque ligne est mise à jour à la main (aucun cours) ; « mis à jour le » vient de `valueUpdatedAt`.
- Une valeur à 0 $ est refusée à la saisie (comme les prix) ; l'export ajoute `others` à la section `trade2` de l'export de compte, sans toucher à l'export Loi 25 existant.
- Le champ d'erreur de la fenêtre laisse un petit vide quand il est vide (comportement commun des formulaires du lot 4, inchangé).
- `CACHE_VERSION` passe à v1983 (valeur de la branche au départ : v1982) ; rebase sur `origin/staging` à vérifier par le coordinateur.
