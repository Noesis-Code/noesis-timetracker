# Trade 2, lot 7b (Interface du mode expert contrôlé) : checklist R1 à R57 et captures

Branche `claude/trade2-expert-ctl` (au-dessus du lot 7a serveur). Fichiers : `public/js/trade2.js`, `public/css/trade2.css` (bloc « Mode expert contrôlé » en fin de fichier), `public/sw.js` (CACHE_VERSION seule, v1991), `docs/trade/mode-expert-avertissement.md` (texte validé par Émilien le 23 déc. 2026 à 11 h 15 (cité par Gaspard), copié tel quel), ce document et `docs/trade/captures/ui5-*`. Aucun changement à `app.js`, `styles.css`, `i18n.js`, aux fichiers `capitale-*` ni au serveur.

Captures (avant : `ui5-00` et `ui5-01`, Paramètres et Partage sans mode expert ; après, 390 et 360 px) : `ui5-NN-<nom>-390.png` et `-360.png`. 02 à 05 réglages (haut, visibilité, éléments masqués, menu du délai), 06 à 08 avertissement (haut, bas case décochée, case cochée), 09 code, 10 bandeau « Mode expert actif », 11 repère sur la ligne Partage, 12 à 13 Gérer, 14 avertissement de nouveau demandé, 15 erreur `exposure_ack`, 16 bandeau « Reconnaissance requise », 17 à 18 « Lire l'avertissement », 19 confirmation de désactivation, 20 vue de l'abonné en pourcentages (onglet, écarts, répartition, détail sans montants), 21 en montants, 22 tout masqué, 23 erreur réseau.

## Écrans
- Partage > « Devenir expert » : (a) réglages (nom, qui peut me suivre, « Pourcentages | Montants », délai 0 h / 24 h (défaut) / 48 h / 7 jours / 30 jours, Visibilité : une case « Masquer » par secteur et par position, tirés de mes positions) puis « Continuer » ; (b) « Avant de devenir expert » : texte exact du fichier, réglages choisis et délai insérés, case NON précochée, « Activer le mode expert » inactif tant qu'elle n'est pas cochée, « Annuler » (retour aux réglages, rien d'envoyé).
- Le même écran revient avant : passage au mode code, pourcentages vers montants, réduction du délai, ancien expert sans reconnaissance (bouton « Confirmer et enregistrer »). 400 `exposure_ack` du serveur : la version est relue, l'avertissement est réaffiché avec un message clair.
- Bandeaux en tête de Partage : « Mode expert actif : N abonné(s) · mode · pourcentages|montants · délai n h » + « Gérer » (valeurs EFFECTIVES) ; si `ackRequired` : « Reconnaissance requise… » + « Lire l'avertissement » (reconnaissance seule). Repère « Mode expert actif » sur la ligne Partage des Paramètres.
- Vue de l'abonné : répartition (camembert en pourcentages, centre « 100 % Partie visible », jamais de total), lignes avec poids et performance, détail = dates d'achat seulement (quantités et prix si `showAmounts`), notes « Portefeuille de X tel qu'il était le <date> (délai de n h) » (ou « sans délai ») et « Vous comparez la partie visible du portefeuille de X » (scope visible). Les deux modes sont testés sans « undefined » ni NaN.
- Vocabulaire : phrase sous « Devenir expert » : « Le mode expert ne montre jamais votre patrimoine. »

## Vérifié sur serveur réel (base temporaire, 390 et 360 px, 57 contrôles par largeur, 0 échec)
Aucun envoi avant la confirmation (compteur de requêtes PUT) ; toucher le fond ferme sans activer ; case non précochée, bouton inactif ; délai et secteurs/positions masqués envoyés puis relus ; ré-affichage de l'avertissement et Annuler qui garde les choix ; `exposure_ack` simulé ; ancien expert (reconnaissance effacée en base) : bandeau puis « Lire l'avertissement » puis bandeau disparu ; abonné en pourcentages puis en montants (délai 0, secteur masqué insensible aux accents), tout masqué, erreur réseau ; aucun débordement horizontal, aucune erreur JS.

## Checklist (cochée ou justifiée)
- R1 [x] une action principale par écran (Continuer, Activer le mode expert, Enregistrer) ; le reste est ligne, case ou lien discret.
- R2 [x] réglages en sections courtes ; l'avertissement est un texte validé par Émilien le 23 déc. 2026 à 11 h 15 (cité par Gaspard), long par nature, avec les réglages en tête.
- R3 [x] ordre : nom, mode, affichage, délai, visibilité, puis lignes (abonnés, code), puis danger.
- R4 [x] désactiver, régénérer : rouge discret + TMT.ui.confirm.
- R5 [x] mots du texte validé par Émilien le 23 déc. 2026 à 11 h 15 (cité par Gaspard) et déjà employés (Partage, Expert, Masquer, Gérer).
- R6 [x] espacements 8/12/16/24 ; le bandeau est posé dans la fenêtre sans carte dans une carte supplémentaire.
- R7 [x] cibles 44 px (cases « Masquer » sur lignes de 56 px, bouton « Gérer » 44 px, case de confirmation 44 px) ; texte 13 px au minimum.
- R8 [x] rien d'affiché par défaut : bandeau et repère seulement si le mode expert est actif.
- R9 [x] demandé par Gaspard (lot 7b) ; rien d'autre.
- R10 [x] captures 390 et 360 px jointes.
- R11, R12 [x] jetons existants (--purple, --text, --text-light, --glass-bg, --danger) ; rouge seulement pour erreurs et désactivation ; aucune couleur nouvelle.
- R13 [x] ✕ de chaque fenêtre (TMT.ui.closeBtn via popup()).
- R14 [x] verre commun. R15 [x] aucune icône nouvelle. R16 [x] secteurs sans couleur propre (nuances du violet, « Reste » inchangé).
- R17, R17 bis, R18 [x] barre des volets inchangée ; pop-up centrés à ✕. R19, R20 [x] sans objet.
- R21 [x] chevrons TMT.ui.chev. R22 [x] traits pleins (.cmpSepRow), dernière ligne sans trait (R51).
- R23 [x] aucune croix recopiée. R24 [x] aucun verre fort. R25, R26 [x] sans objet.
- R27 [x] popup(), row(), pie(), seg(), pick(), consentRow(), dockEnregistrer réutilisés ; seul ajout CSS : .t2Banner, .t2Hide, .t2Bullets.
- R28 [x] bouton rouge seulement dans les confirmations.
- R29 [x] composants communs réutilisés, aucun recopié ; composants-garde-test : seuls les 2 écarts préexistants (objectifs-page3.css:437, reglages.css).
- R30 [x] demande de Gaspard ; plan = captures finales. R31 [x] verre commun. R37, R38, R39 [x] sans objet.
- R40 [x] champs au verre commun. R41 [x] titres de blocs en .cmpBlockTitle.
- R42 [x] choix à 2 options en .cmpSeg (mode, Pourcentages | Montants). Libellé court « Montants » car « Montants et quantités » était coupé à 360 px ; l'intitulé complet est dans la note, l'aria-label et l'avertissement.
- R43 [x] suppressions : croix rouge commune + confirmation. R44 [x] sous-onglets inchangés.
- R45, R46 [x] sans objet. R47 [x] teintes par TMT.poleColor seulement. R48, R49 [x] sans objet.
- R50 [x] Continuer / Enregistrer / Activer le mode expert décollés (TMT.ui.dockEnregistrer) ; « Annuler » est dans la fenêtre.
- R51 [x]. R52 [x] état inactif commun (.cmpBtnInactif). R53 à R55 [x] sans objet. R56 [x] aucune feuille du bas.
- R57 [x] vouvoiement partout ; la case de confirmation est le texte validé par Émilien le 23 déc. 2026 à 11 h 15 (cité par Gaspard) (« Vous avez lu ce qui précède… »).
- R58 [x] champs : verre commun, 44 px, texte saisi par .value, données par textContent. R59 [x] boutons sans contour. R60 [x] aucun montant coupé.
- F1 [x] aucun onglet ajouté ; F2 [x] ; F3 [x] ; F4 [x] ; F5 [x] rien retiré.

## Points d'attention
- Le texte d'avertissement est la proposition `mode-expert-avertissement.md` : validation d'Émilien obligatoire avant la mise sur staging (texte juridique). Le délai inséré est « n heures » (« 0 heure », « 168 heures » pour 7 jours).
- Bouton de l'avertissement : « Activer le mode expert » à l'activation ; « Confirmer et enregistrer » (réglages modifiés d'un expert actif) ; « Confirmer » (« Lire l'avertissement »). Annuler revient aux réglages ; pour « Lire l'avertissement » il ferme la fenêtre.
- Un ancien expert sans reconnaissance qui enregistre une modification (même un simple nom) repasse par l'avertissement, car le serveur n'applique ses vrais réglages qu'après reconnaissance.
- Un secteur ou une position masqué mais plus présent dans mes positions reste listé (pour pouvoir le démasquer). Démasquer ne demande pas de reconnaissance (règle du serveur).
- `GET /expert/settings` est maintenant relu à chaque rechargement de la page Trade (repère de la ligne Partage).
- Le camembert de l'abonné affiche la somme de la partie visible (jamais un total du portefeuille) quand les montants sont montrés.
