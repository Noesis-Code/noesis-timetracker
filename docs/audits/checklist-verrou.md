# Checklist R1–R57 et F1–F5 : mot de passe pour tous et écran de verrouillage (11 déc. 2026)

Branche `claude/verrou-mot-de-passe`. Captures : `docs/audits/captures-verrou/` (`verrou-390`, `verrou-360`, `verrou-erreur-390`, `verrou-erreur-360` = écran de verrouillage ; `mdp-apple-google-390`, `mdp-apple-google-360` = vue « Créez votre mot de passe » ouverte pour un compte neuf Apple/Google, même vue que le courriel). Avant : `docs/audits/captures-mdp-consentement/` (vue du mot de passe, inchangée visuellement).

## Connexion complète, compte existant avec mot de passe (ajout)
Après courriel + code, une seule feuille (mêmes `.spIn`, `.spO.spMain`, fond d'accueil assombri, ✕ en haut) : compte neuf = « Créez votre mot de passe » ; compte existant avec mot de passe = nouvelle vue `#bsPassView` « Bienvenue {prénom} » (remplace `#bsPwdBox`), champ `current-password`, Continuer, « Face ID » si une clé d'accès existe sur l'appareil (PWA ; en natif aucun bouton : une biométrie locale ne peut pas ouvrir une session serveur), « Mot de passe oublié ? ». Serveur : `email-verify` sans mot de passe ne renvoie que `{needsPassword, name}` (prénom, après un code valide), aucune session ; le mot de passe est vérifié par `checkPin` (3 échecs = 30 min) avant tout cookie. Captures : `bienvenue-390.png`, `bienvenue-360.png` (vue forcée pour la capture, bouton Face ID montré à titre d'exemple), `mdp-apple-google-*` (création).

## Modèle
- Identifiant = courriel (code), Apple ou Google (première connexion sur un appareil). Accès ensuite = mot de passe OU Face ID / empreinte.
- Verrou : session locale valide + mot de passe sur le compte + **lancement à froid uniquement** (app fermée puis rouverte, ou page rechargée : `engage(profil, true)`). **Aucun verrou au retour d'arrière-plan**, même après des jours : plus de délai, plus d'horodatage d'activité (11 déc. 2026, Émilien). Il s'affiche dans la feuille de l'accueil (`#bsSheet`, vue `#bsLockView`, posée sur le N, fond uni #15111C, sans image), après le N de chargement : mot de passe (œil), Face ID si activé, « Mot de passe oublié ? ». Pas de lien « Déconnexion » : la ✕ déconnecte et ramène à « Commencer ». Dans une coque Capacitor/PWA, un rechargement de la page par le système vaut un lancement à froid (verrou). Seule exception : le rechargement voulu par l'app juste après un choix de mot de passe (flag `noesis_no_lock_once`). Jamais pendant la connexion ni le parcours d'arrivée. Aucun courriel, aucun code. Classe de mode `bsLockMode` sur `<html>` dès le démarrage (verrou ou reconnexion attendus).
- Mot de passe : `POST /api/session/unlock` (compte de la session courante, `checkPin` : 3 échecs = 30 min, aucune revérification accordée). Face ID : PWA = clé d'accès existante ; coque native = plugin `@aparajita/capacitor-biometric-auth` (voir rapport).
- Déconnexion explicite (Réglages) : `clearProfile` efface le verrou et la biométrie locale, retour à la connexion complète. Session expirée : `needsLogin` recharge vers la connexion complète.
- Serveur maître : `PUT /profile/onboarding` (étape profil) exige un mot de passe ET un consentement explicite ; `set-pin` exige `termsAccepted === true` pour tout compte en étape profil sans consentement explicite (courriel, Apple, Google). Comptes courriel déjà explicites : inchangés.

| Règle | État | Justification |
|---|---|---|
| R1 | OK | Un seul bouton violet par écran (Continuer) ; « Face ID » est un bouton secondaire. |
| R2 | OK | Verrouillage : titre, indication, champ, message, 2 boutons (5 éléments). |
| R3 | OK | Champ puis message puis boutons, 12 px entre chaque. |
| R4 | OK | Aucune action destructrice. |
| R5 | OK | Mots courts déjà employés (Mot de passe, Continuer, Face ID). |
| R6 | OK | Espacements 12 et 24 px. |
| R7 | OK | Champ et boutons de 52 px, texte 14 à 22 px. |
| R8, R9 | OK | La case de consentement quitte l'étape Profil (un élément retiré) ; rien n'est ajouté à l'écran Réglages sauf, en natif, le bloc Face ID existant réutilisé. |
| R10 | OK | Captures 390 et 360 px jointes. |
| R11, R12, R28 | OK | Aucune couleur nouvelle ; aucune couleur en dur dans le CSS ajouté (test). |
| R13 | OK | Écran de verrouillage sans fermeture (on ne le quitte qu'en déverrouillant) ; la vue du mot de passe garde sa ✕. Exception R13 des étapes d'arrivée inchangée. |
| R14, R17, R24, R31 | OK | Fond `--bg` plein, comme les étapes d'arrivée ; champ et boutons en verre calme. |
| R15 | OK | Aucune icône nouvelle. |
| R23, R29 | OK | Vue `#bsLockView` bâtie sur les mêmes classes `.spIn`, `.spO`, `.spMain`, `.spLk` que le reste de la feuille ; l'ancien écran plein `#lockScreen` et son CSS sont supprimés (F2 : une fonction à un seul endroit). |
| R30 | OK | Capture finale conforme à la demande. |
| R35, R52 | OK | Continuer grisé tant que le champ est vide (verrouillage) ou invalide (création). |
| R57 | OK | Vouvoiement, FR et EN dans `public/i18n.js`. |
| R16, R18 à R22, R25 à R27, R32 à R34, R36 à R51, R53 à R56 | Non touché | Hors périmètre. |
| F1 à F5 | OK | Une fonction = un endroit : la case de consentement n'existe plus qu'à la création du mot de passe. |

## Hors des écrans prévus
- `public/app.js` : `onbNeedsPwd`, `bsPwdSave`, `bsOAuthDone`, démarrage (`engage`), `clearProfile`, Réglages > Face ID (branche native).
- `public/index.html` : vue `#bsLockView` de `#bsSheet`, `window.bsLockOpen/bsLockClose`, `showLock` (le script de l'accueil enchaîne la feuille après le N ; N, séquence, phrases, images intouchés), suite Apple/Google (`bsHold`, `bsPwdOpen(noTerms)`).
- `public/sw.js` (précache `verrou.js`), `public/i18n.js`, `public/css/reglages.css`, `server/routes/{session,profile,oauth}.js`.
- Coque : `mobile/package.json` + lock, `Info.plist` (`NSFaceIDUsageDescription`), `AndroidManifest.xml` (`USE_BIOMETRIC`).

Écarts : aucun. Risque connu : chaque ouverture/rechargement d'une session avec mot de passe verrouille (un navigateur de test automatisé voit l'écran de verrouillage à chaque chargement).
