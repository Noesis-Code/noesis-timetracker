# Checklist R1–R36 et F1–F5 : feuille « Continuer avec » avec courriel, code et mot de passe (10 déc. 2026)

Branche `claude/feuille-courriel`. Décision d'Émilien : « Commencer » ouvre la feuille Apple / Google / Mon courriel ; le courriel, le code (et le mot de passe si double vérification) se saisissent dans cette même feuille, avec ✕ (R13).

Captures (390 px et 360 px, WebP) : `docs/audits/captures-feuille-courriel/` : après `1-feuille`, `2-courriel`, `3-code`, `4-code-saisi`, `5-mot-de-passe` (« Crée ton mot de passe » avec « Passer »), `6-double-verification` (code + mot de passe + « Mot de passe oublié ? »). Avant : le bouton courriel ouvrait la carte `#onboarding` (sans ✕, avec « J'ai déjà un profil » et « Nom d'utilisateur oublié ? ») ; captures avant (origin/staging) : `avant-1-feuille-390.webp`, `avant-1-feuille-360.webp`, `avant-2-courriel-390.webp`, `avant-2-courriel-360.webp`.

Identifiants de la feuille (pour le Face ID) : `#bootSplash` > `#bsSheet`, `#bsClose` (.cmpClose), `#bsTitle`, trois vues `.bsView` : `#bsChoices` (boutons `[data-bs=apple|google|email]`), `#bsEmailView` (`#bsEmail`, `#bsEmailGo`), `#bsCodeView` (`#bsCodeHint`, `#bsCode`, `#bsPwdBox` > `#bsPwd`, `#bsCodeGo`, `#bsForgot`, `#bsBack`) ; `#bsMsg` (messages), `#onbLegalTermsText` (phrase de consentement). Changer de vue : `view('bsChoices'|'bsEmailView'|'bsCodeView')` dans le script de l'accueil (`public/index.html`). Suite après le code : `window.bsEmailDone(p, pin)` (app.js).

| Règle | État | Justification |
|---|---|---|
| R1 | OK | Un écran = une action violette (Continuer) ; liens discrets. |
| R2 | OK | 5 éléments au plus par vue. |
| R3 | OK | Un champ par vue (code + mot de passe ensemble seulement en double vérification). |
| R4 | OK | Aucune action destructrice. |
| R5 | OK | « Mon courriel », « Entre le code reçu », « Continuer ». |
| R6 | OK | Espacements 12 et 16 px. |
| R7 | OK | Champs et boutons de 52 px, liens de 44 px, texte 13 px et plus. |
| R8 | OK | Le mot de passe n'apparaît que si le compte l'exige. |
| R9 | OK | Retirés : « J'ai déjà un profil », « Nom d'utilisateur oublié ? », « Créer un nouveau profil » (liens et écouteurs). |
| R10 | OK | Captures avant (`avant-*.webp`, staging) et après (`[1-6]-*.webp`) à 390 et 360 px. |
| R11, R12 | OK | Aucune couleur nouvelle ; valeurs de la palette déjà utilisées dans le bloc inline de l'accueil (qui n'a pas accès aux jetons au premier rendu). |
| R13 | OK | ✕ en haut à droite de la feuille, `.cmpClose`. |
| R14, R17, R24, R31 | OK | Verre calme de la feuille inchangé ; champs en verre calme. |
| R15 | OK | Icônes inchangées. |
| R16, R18 à R20, R22, R25 à R27, R32 à R34, R36 | Non touché | Hors périmètre. |
| R21 | Non touché | Aucune flèche. |
| R23, R29 | OK | ✕ = `.cmpClose` ; bouton = même `.spO.spMain` que les trois choix. |
| R28 | OK | Aucun rouge. |
| R30 | OK | Décision d'Émilien du 9 déc. 2026 : plus d'attente de son Oui avant de coder ; il valide APRÈS sur staging avant toute fusion vers main. Le plan = la demande écrite d'Émilien du 10 déc. (courriel dans la même feuille avec ✕, courriel seul, code, mot de passe facultatif) ; captures finales conformes. |
| R35 | OK | Continuer grisé (opacité réduite) tant que le champ est vide ou incomplet, violet dès qu'il est rempli. |
| F1 à F5 | OK | Aucun onglet ; aucune fonction retirée côté serveur. |

## Loi 25
Phrase « En continuant, tu acceptes les conditions et la politique de confidentialité, et tu as 16 ans ou plus. » : même paragraphe (`#onbLegalTermsText`) et mêmes liens, déplacé dans la feuille, visible sous les trois choix, sous le courriel et sous le code. Apple et Google enregistrent maintenant `termsAcceptMethod = 'implicite'` comme le courriel.

## Limites
- Anciens comptes sans courriel : plus de lien « J'ai déjà un profil » ni « Nom d'utilisateur oublié ? » ; ils ne peuvent se connecter que s'ils ont encore un profil local avec session (écran du mot de passe). Les routes serveur sont conservées.
- Envoi du code : réponse 429 « Trop de codes demandés » au-delà de 5 par heure et par courriel ; 502 « Courriel non envoyé, réessaie. » si Resend échoue (même réponse pour courriel connu ou inconnu).
