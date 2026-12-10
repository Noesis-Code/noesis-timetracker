# Checklist R1–R30 et F1–F5 : connexion « courriel + code par courriel » (10 déc. 2026)

Branche `claude/connexion-rattachement`. Décision d'Émilien du 10 déc. 2026 : courriel seul, code à 6 chiffres reçu par courriel, mot de passe facultatif (double vérification).

- Maquette de référence : http://localhost:4412/v2 (feuille, un seul champ) et http://localhost:4411/ (premier écran). Ces adresses sont locales (poste d'Émilien) ; je n'ai pas pu les ouvrir depuis le worktree.
- Captures après, 390 px et 360 px : `docs/audits/captures-connexion-code/apres-390-*.png` et `apres-360-*.png` (1-courriel, 2-code, 5-mot-de-passe, 4-securite). Capture « avant » : l'écran du commit d57f1141 (courriel + mot de passe + interrupteur) n'a pas pu être recapturé de façon fiable ; à comparer avec staging.
- Écrans touchés : feuille « Mon courriel » (un champ), saisie du code, « Crée ton mot de passe » (Continuer, Passer, ✕), Réglages > Compte > Sécurité (interrupteur), champ du courriel de « Nom d'utilisateur oublié ? ».

| Règle | État | Justification |
|---|---|---|
| R1 | OK | Un écran = une action violette (Continuer) ; « Passer » discret. |
| R2 | OK | 7 éléments au plus par écran. |
| R3 | OK | Un seul champ par écran. |
| R4 | OK | Aucune action destructrice ajoutée. |
| R5 | OK | Libellés courts : « Mon courriel », « Entre le code reçu », « Crée ton mot de passe ». |
| R6 | OK | Espacements 8 et 16 px. |
| R7 | OK | Texte 13 px et plus, boutons de 44 px. |
| R8 | OK | Le mot de passe devient une option de Réglages > Sécurité. |
| R9 | OK | L'interrupteur des conditions et le champ du mot de passe sont retirés de l'accueil en échange de l'interrupteur de Sécurité. |
| R10 | Partiel | Captures après 390 et 360 px fournies ; capture avant non refaite (voir plus haut). |
| R11, R12 | OK | Aucune couleur nouvelle. |
| R13 | OK | ✕ en haut à droite sur « Crée ton mot de passe » ; l'écran courriel n'avait pas de ✕, inchangé. |
| R14, R17, R24, R31 | OK | Verre existant, rien de nouveau. |
| R15 | OK | Icônes inchangées. |
| R16, R18 à R20, R22, R25 à R27, R34 | Non touché | Hors périmètre. |
| R21 | OK | Chevrons inchangés. |
| R23, R29 | OK | Composants existants : `toggleSwitch`, `cmpBtn`, `cmpClose`, `TMT.ui.confirm`. Rien recopié. |
| R28 | OK | Aucun rouge ajouté. |
| R30 | OK | Consigne du coordinateur = plan ; captures finales conformes. |
| R32, R33, R35, R36 | Non touché | Hors périmètre. |
| F1 à F5 | OK | Aucun onglet, aucune fonction déplacée ou retirée. |

## Sécurité et Loi 25
- Code : 6 chiffres, 10 min, usage unique, haché salé, comparaison en temps constant. Usages cloisonnés (`login`, `reauth`). 5 faux codes par source sans détruire le code ; plafond global de 25.
- Mot de passe seul refusé (`/login-email`, `/profile/:id/verify-pin`) pour un compte avec courriel ; gardé pour un ancien compte sans courriel.
- Acceptation des conditions : colonne `termsAcceptMethod` (`implicite` pour « en continuant », `explicite` pour les autres créations).
