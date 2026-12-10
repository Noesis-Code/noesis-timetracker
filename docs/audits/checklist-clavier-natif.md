# Checklist R1–R57 et F1–F5 : clavier de l'app native (Capacitor iOS) (10 déc. 2026)

Branche `claude/clavier-natif`. Demande d'Émilien : dans l'app native (App Store / Play Store), le clavier ne doit jamais recouvrir une zone d'écriture. La PWA n'est pas visée : son code clavier (visualViewport) est inchangé.

## Mécanisme (un seul)
- Cause : `mobile/capacitor.config.js` impose `Keyboard.resize: 'none'` (iOS) ; le clavier se superpose et `window.visualViewport` ne change pas, donc `dockKeyboard()` et le code clavier d'`app.js` (fondés sur visualViewport) ne voyaient jamais le clavier.
- `public/js/native-shell.js` (iOS, après le retour anticipé hors iOS) écoute `keyboardWillShow/DidShow/WillHide/DidHide` du plugin Keyboard et expose : `window.TMT_KB_NATIVE` (px), `--kb-native` sur `:root`, la classe `kbOpen`, l'événement `tmt-kb`.
- Ensuite il met le champ focalisé dans la zone visible (limite = `innerHeight - clavier - 8 px`) : `scrollIntoView({block:'center'})` sur le conteneur défilant le plus proche ; si le champ reste recouvert dans un pop-up centré (ancêtre `position: fixed`), la carte du pop-up remonte (`translate` CSS, jamais au-delà du haut de l'écran) puis revient à la fermeture. Rejoué à chaque changement de champ.
- `composants.js` `dockKeyboard()` : si `TMT_KB_NATIVE` est un nombre (coque iOS), `bottom = clavier + 8 px` et `--dock-vh = innerHeight - clavier` ; sinon l'ancien code visualViewport, inchangé (PWA, Android, ordinateur).
- `app.js` : le pincement clavier (`#activityPage`, `#goalsDetailPage`, `#communityGroupCreateModal` à la hauteur visible, barre des volets masquée), `kbIsOpen()` et `--vvh` (onboarding) utilisent `TMT_KB_NATIVE` en natif ; `kbOpen` n'est plus retirée par le code web en natif.
- Feuille de connexion `#bsSheet` (`--bsKb`) : non modifiée, elle écoute les mêmes événements.
- Android : la coque charge le site (`server.url`) avec le redimensionnement natif de la WebView ; `native-shell.js` sort avant ce code, `TMT_KB_NATIVE` reste indéfini et le chemin visualViewport actuel s'applique. Non vérifié sur appareil.

## Zones d'écriture
Couvertes par le mécanisme (barres fixes via dockKeyboard : « Nouvelle tâche… » d'aujourdhui.js, « Nouvel objectif… » d'objectifs-creer.js, barre de jour de la page 3 ; pages pincées #activityPage / #goalsDetailPage / création de communauté ; reste = défilement ou remontée générique) : pop-ups de confirmation avec champ (`TMT.ui.confirm` input), éditeurs `.editPop` (Réglages), `.docTasksPop` (document de tâches), champs de Réglages, Profil/identité, onboarding, fenêtre Activité (Discussion), messages Communauté, Chrono (commentaire), objectifs (page 2, création), Rendez-vous, code d'offre 1.
Non couvertes / à surveiller : feuilles `.otSheet` (position fixe ancrée en bas : si le champ est en bas de la feuille, la remontée est limitée par le haut de l'écran), `contenteditable` hors pop-up fixe, champs de Trade Tracker (page séparée, non touchée), champs dans une zone fixe sans ancêtre `position: fixed` direct.

## Vérification
- `test/clavier-natif-test.js` : faux DOM (sans navigateur), `keyboardWillShow {keyboardHeight: 336}`; vérifie hauteur/variable/classe/événement, barre fixe au-dessus du clavier (bottom 344 px), retour à la normale à la fermeture, pop-up centré remonté (bas du champ 456 px = 800 - 336 - 8), zone qui défile (scrollIntoView center), PWA et Android sans effet. Les rectangles viennent d'un modèle simple, pas d'une vraie mise en page.
- Procédure sur appareil (obligatoire, jamais faite ici) : build iOS (`CAP_TARGET=ios`), ouvrir chaque zone de la liste ci-dessus, vérifier que le champ et le bouton d'envoi restent visibles clavier ouvert, passer d'un champ à l'autre, fermer le clavier (tout revient en place), faire pivoter l'écran.

## Checklist
Aucun changement visuel (comportement natif seulement) : captures avant/après 390/360 px non requises, aucun style, aucune couleur, aucun composant ajouté.

| Règle | État | Justification |
|---|---|---|
| R1–R10 | N/A | Aucune interface ajoutée ou modifiée. |
| R11–R12 | OK | Aucune couleur. |
| R13 | N/A | Aucune fermeture touchée. |
| R14–R17, R24, R31 | N/A | Aucun fond ni verre touché. |
| R18–R22 | N/A | Aucune barre, page ni flèche touchée. |
| R23, R29 | OK | Aucun contrôle créé ; `dockKeyboard()` (composant unique) réutilisé, une seule logique native. |
| R25–R28 | N/A | Aucune marque ni confirmation touchée. |
| R30 | OK | Pas de changement visuel : pas de plan à capturer. |
| R32–R36 | N/A | Aucun bouton ni croix touchés. |
| R37–R57 | N/A | Aucune règle visuelle concernée (aucun style, texte ni écran modifié). |
| F1–F5 | OK | Aucune fonction ajoutée, retirée ni déplacée ; la PWA est inchangée. |
