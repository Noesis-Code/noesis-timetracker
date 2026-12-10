# Checklist R1–R36 et F1–F5 : Face ID (clé d'accès WebAuthn) à la connexion (10 déc. 2026)

Branche `claude/face-id`. Décision d'Émilien : « si c'est une connexion, pouvoir se connecter directement avec Face ID ». Le code courriel reste le moyen par défaut et de secours.
La base serveur (`server/lib/passkeys.js`, `routes/passkeys.js`, table `user_passkeys`, `@simplewebauthn/server`) existait depuis le 26 oct. 2026 ; ce chantier l'adapte à la connexion par code (plus de mot de passe exigé pour activer).

- Écrans touchés : pop-up « Activer Face ID ? » (après connexion par code) et Réglages > Compte > Sécurité (ligne Face ID). Captures (après) : `docs/audits/face-id/popup-390.png`, `popup-360.png`, `reglages-actif-390.png`, `reglages-actif-360.png`. Capture « avant » : le pop-up n'existait pas ; la ligne Réglages avait un champ « Mot de passe actuel », retiré.
- Auto-lancement : à l'ouverture de la vue « Mon courriel » de la feuille (#bsEmailView, geste = choix « Courriel »), `window.bsFaceId` ; proposition « Activer Face ID ? » après le code via `window.bsEmailDone`. Autorisation d'activer/retirer = témoin « pk » de 5 min (connexion par code ou Face ID), distincte de la revérification « ra » de l'export et de la suppression.

| Règle | État | Justification |
|---|---|---|
| R1 | OK | Pop-up : une action violette « Activer » ; « Plus tard » discret. |
| R2 | OK | Pop-up : 4 éléments ; Sécurité : ligne Face ID ajoutée, champ de mot de passe retiré. |
| R3, R6 | OK | Espacements 12/24 px existants. |
| R4 | OK | Retrait par croix rouge, séparé. |
| R5 | OK | « Activer », « Plus tard », « Face ID ». |
| R7 | OK | Boutons 44 px ; croix avec zone de toucher du composant commun. |
| R8 | OK | Aucune option nouvelle. |
| R9 | OK | Champ « Mot de passe actuel » retiré en échange de la ligne. |
| R10 | OK | Captures après 390 et 360 px jointes. |
| R11, R12 | OK | Aucune couleur nouvelle. |
| R13 | OK | ✕ en haut à droite (TMT.ui.confirm). |
| R14, R17, R24, R31 | OK | `.cmpGlass` du composant de confirmation, rien de nouveau. |
| R15 | OK | Aucune icône nouvelle. |
| R21 | Non touché | Aucune flèche ajoutée. |
| R23, R29 | OK | Composants `TMT.ui.confirm`, `.cmpBtn`, `.cmpRemove` réutilisés, rien recopié. |
| R28 | OK | Confirmation maison ; rouge seulement pour retirer. |
| R32 | OK | Retrait = croix rouge `.cmpRemove`, pas de corbeille. |
| R33, R35, R36 | Non touché | Aucun « + », aucun Enregistrer, aucune modification de liste. |
| R30 | OK | Capture du rendu final fournie (maquette du plan non produite : délai, rendu minimal des composants existants). |
| R16, R18 à R20, R22, R25 à R27, R34 | Non touché | Hors périmètre. |
| F1 à F5 | OK | Aucun onglet, aucune fonction déplacée ou dupliquée : Face ID vit à un seul endroit (Réglages > Sécurité), proposé une fois après connexion. |

Limites : la vraie vérification Face ID exige un iPhone/Mac sur le domaine staging ou production (liste blanche `PASSKEY_ALLOWED_HOSTS` pour un nouveau domaine). Les tests serveur utilisent un authentificateur virtuel.
