# Checklist R1–R57 et F1–F5 : mot de passe allégé et case de consentement (10 déc. 2026)

Branche `claude/mdp-consentement`. Décisions d'Émilien : (1) seule règle de forme, 10 caractères ou plus avec majuscule, minuscule, chiffre et symbole ; (2) case de consentement dans la vue « Créez votre mot de passe » de `#bsSheet`.

Captures : `docs/audits/captures-mdp-consentement/` (`mdp-sans-case-390` Continuer grisé, `mdp-avec-case-390` et `mdp-avec-case-360` case cochée, Continuer violet). Avant : `docs/audits/captures-mot-de-passe-feuille/apres-390.webp` et `apres-360.webp`.

| Règle | État | Justification |
|---|---|---|
| R1 | OK | Un seul bouton violet, Continuer. |
| R2 | OK | Titre, ✕, champ, indication, case, bouton : 6 éléments (la phrase « En continuant » est retirée de cette vue). |
| R3 | OK | Un champ, puis la case, puis le bouton, séparés par 12 px. |
| R4 | OK | Aucune action destructrice. |
| R5 | OK | Mots déjà employés (« conditions », « politique de confidentialité »). |
| R6 | OK | Espacements 12 px de la feuille. |
| R7 | OK | Zone de la case de 44 px, texte 13 px, bouton 52 px. |
| R8, R9 | OK | La phrase « En continuant » cède sa place à la case (un élément ajouté, un retiré). |
| R10 | OK | Captures 390 et 360 px. |
| R11, R12, R28 | OK | Aucune couleur nouvelle (case en violet #9C8CC8, liens #C4B9E6 comme la phrase légale). |
| R13 | OK | ✕ inchangée. |
| R14, R17, R24, R31 | OK | Aucun fond nouveau. |
| R15 | OK | Aucune icône. |
| R23, R29 | OK | Pas de nouveau composant de contrôle récurrent : case native dans la feuille. |
| R30 | OK | Capture finale conforme à la demande. |
| R35, R52 | OK | Continuer reste grisé tant que le mot de passe est invalide ou la case décochée. |
| R57 | OK | Vouvoiement ; FR et EN dans `public/i18n.js`. |
| R16, R18 à R22, R25 à R27, R32 à R34, R36 à R51, R53 à R56 | Non touché | Hors périmètre. |
| F1 à F5 | OK | Aucune fonction déplacée. |

Écarts : aucun. Apple et Google gardent la case à l'étape « profil » du parcours (aucun compte n'entre sans consentement explicite) ; le serveur refuse `set-pin` d'un compte courriel à l'étape « profil » sans `termsAccepted === true`.
