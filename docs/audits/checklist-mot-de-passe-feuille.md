# Checklist R1–R57 et F1–F5 : « Créez votre mot de passe » dans la feuille de connexion (10 déc. 2026)

Branche `claude/mot-de-passe-feuille`. Demande d'Émilien (10 déc. 2026) : pour un nouveau compte, après le code, le mot de passe se crée dans la MÊME feuille qui monte du bas (`#bsSheet`), obligatoire (aucun « Passer »). L'écran `#onbPwdStep` de l'onboarding est supprimé.

- Captures, 390 px et 360 px : `docs/audits/captures-mot-de-passe-feuille/` (`avant-390`, `avant-360` = ancien écran `#onbPwdStep` ; `apres-390`, `apres-360` = nouvelle vue de la feuille ; `suite-profil-390` = l'étape « profil » juste après). Parcours vérifié dans Chrome : courriel, code, vue mot de passe (message « trop court » puis mot de passe accepté), profil.
- Écrans touchés : feuille de l'accueil (vue ajoutée) ; étape de l'onboarding supprimée.

| Règle | État | Justification |
|---|---|---|
| R1 | OK | Un seul bouton, Continuer, violet. |
| R2 | OK | Titre, ✕, champ, indication, bouton, phrase légale : 6 éléments. |
| R3 | OK | Un seul champ. |
| R4 | OK | Aucune action destructrice. |
| R5 | OK | « Créez votre mot de passe », « Continuer » : mots déjà employés. |
| R6 | OK | Espacements 12 px de la feuille, inchangés. |
| R7 | OK | Champ et bouton de 52 px, texte 14 px et plus, ✕ de 44 px. |
| R8 | OK | Rien de nouveau à régler. |
| R9 | OK | Retrait de l'écran `#onbPwdStep` (champ, bouton, « Passer ») en échange de la vue de la feuille. |
| R10 | OK | Captures avant/après 390 et 360 px. |
| R11, R12 | OK | Aucune couleur nouvelle (violet de la feuille). |
| R13 | OK | Même ✕ `.cmpClose` en haut à droite. |
| R14, R17, R24, R31 | OK | Même verre calme que le reste de la feuille ; aucun fond nouveau. |
| R15 | OK | Icônes inchangées. |
| R16, R18 à R22, R25 à R27, R32, R33, R34, R36, R42 à R47, R53 à R56 | Non touché | Hors périmètre. |
| R23, R29 | OK | Aucun composant recopié : `.spIn`, `.spO.spMain`, `.spHint`, `.cmpClose` existants. |
| R28 | OK | Aucun rouge. |
| R30 | OK | Capture conforme à la demande (même format que le début). |
| R35, R52 | OK | Continuer reste violet pâle tant que le mot de passe ne respecte pas la règle (désactivé). |
| R37 | OK | Aucune icône ajoutée. |
| R38, R39, R41, R43, R44 | Non touché | Hors périmètre. |
| R40 | OK | Champ identique aux autres champs de la feuille (aucun contour, même opacité). |
| R48, R49, R50, R51 | Non touché | Hors périmètre. |
| R57 | OK | Vouvoiement ; FR et EN existants dans `public/i18n.js` (« Créez votre mot de passe », « 10 caractères ou plus. »). |
| F1 à F5 | OK | Aucun onglet ni fonction déplacée ; une fonction (le mot de passe à la création) vit à un seul endroit. |

Écarts : l'œil d'affichage du mot de passe est celui du navigateur (non ajouté par nous). Apple et Google : inchangés (aucun mot de passe exigé, le profil local n'a pas `hasPassword === false`).
