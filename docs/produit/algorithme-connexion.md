# Algorithme de connexion (source de vérité)

Dessiné par Émilien (tableau https://claude.ai/artifact/7sRXcSaPu3WjMF5whUd7ZA, 11 déc. 2026). Le tableau fait foi : toute différence est un bug. Couverture automatique : `test/connexion-couverture-test.js` (un test par chemin, échoue si l'app ou le serveur laisse entrer sans mot de passe).

## Règle de fond
**Aucune session sans mot de passe.** Apple, Google et le code courriel ne font qu'identifier : le serveur remet une *preuve d'identification* (`server/lib/loginproof.js` : jeton signé, 10 min, lié à un compte, un seul usage, ne donne accès à aucune donnée). La session (témoin) naît seulement de `POST /api/session/login-password` (preuve + mot de passe, verrou `checkPin` : 3 échecs = 30 min) ou, pour un premier mot de passe, de `POST /api/profile/:id/set-pin` avec la preuve.

## Séquences
1. **Départ** : trois choix : Apple, Google, adresse courriel.
   - Courriel : saisie du courriel, code reçu à 6 cases (lien « Renvoyer le code », attente 30 s), puis « Ce compte existe-t-il ? ».
   - Apple / Google : pas de code, directement « Ce compte existe-t-il ? ».
2. **Non (création)** : « Créez votre mot de passe » (un champ, l'indication des règles seulement en tapant), « Confirmez votre mot de passe » (un champ), écran légal (« Bienvenue {nom}. », Conditions d'utilisation / Politique de confidentialité / 16 ans ou plus, une case « Accepter », Confirmer) ; puis (11 déc. 2026 : chaque étape = UNE feuille vitrée pleine page `.cmpSheetFull` sur le fond coloré de l'accueil ; ✕ = étape précédente, l'étape de reprise serveur recule aussi (`PUT /profile/onboarding` avec `back: true`), réponses restaurées ; sur Profil, ✕ = retour à « Commencer » en place) Profil, Détails + configuration de Face ID (proposition « Activer Face ID ? » intégrée à Détails, une seule fois, appareil compatible), Mon IA, Activités, l'app.
3. **Oui (connexion)** : « Bienvenue {nom}. » : Face ID lancé seul s'il est configuré (une tentative par affichage, jamais un bouton), sinon ou en cas d'échec le champ mot de passe a le focus ; puis l'app. Lien « Mot de passe oublié » (sans point d'interrogation, seulement sur l'écran d'un compte déjà identifié) : écran « Entrez votre numéro de téléphone » (un champ, même format que Détails), puis code reçu par TEXTO au numéro vérifié du compte (« Entrez le code », 6 cases, un seul lien « Renvoyer le code » après 30 s), nouveau mot de passe, l'app. Plus aucun code ni lien par courriel pour cette fonction (anciennes routes `/api/password/forgot` et `/password/reset`, page `?reset=` et fichiers du lien supprimés, 404 vérifié par test) : pour pirater un compte il faut ET le courriel (ou Apple/Google) pour entrer ET le téléphone pour refaire le mot de passe. Compte ancien sans numéro vérifié : « Contactez l'assistance. », et il vérifie son numéro à sa prochaine connexion réussie (étape unique « Vérifiez votre numéro »).
4. **Compte existant sans mot de passe** : « Bienvenue {nom}. / Choisissez un mot de passe » (mêmes écrans qu'en 2, « Choisissez » à la place de « Créez ») avant d'entrer.
5. **Arrivée inachevée** : reprise après le mot de passe, à l'étape où l'on s'était arrêté. À l'étape Détails, un numéro de téléphone est OBLIGATOIRE et vérifié par un code texto (6 cases, comme le code courriel) avant de continuer (`users.phoneVerifiedAt`, numéro stocké au format international E.164). Créer un premier mot de passe mène TOUJOURS à l'arrivée tant qu'elle n'est pas faite : étape vide + aucun type de profil répondu + aucune activité = reprise à Profil (serveur : `set-pin`). Tant que l'étape est Profil ou Détails, la session n'ouvre que le profil, la connexion et les clés d'accès (403 `needsOnboarding` sur le reste).
6. **App relancée à froid** (toujours connecté) : N de chargement, feuille « Bienvenue {nom}. » (mot de passe ou Face ID), puis l'app ; ✕ = déconnexion locale et accueil « Commencer ». **Retour d'arrière-plan** : jamais de verrou.

## Routes
| Étape | Route | Effet |
|---|---|---|
| Code | `POST /api/email-code`, `POST /api/email-verify` (`v:2`) | `{state: create\|choose\|login, proof}`, aucun témoin |
| Apple / Google | `POST /api/auth/apple\|google` (`v:2`) | idem |
| Connexion | `POST /api/session/login-password` | preuve + mot de passe, pose le témoin |
| Premier mot de passe | `POST /api/profile/:id/set-pin` (`proof`) | pose le témoin, renvoie `onboardingStep` |
| Téléphone | `POST /api/profile/phone-code`, `POST /api/profile/phone-verify` | envoi puis vérification du code texto, numéro gardé vérifié (session requise) |
| Oublié | `POST /api/password/forgot-sms` (preuve ou session + numéro saisi, comparé en E.164 au numéro vérifié ; réponse, délai et limites IDENTIQUES si le numéro est faux : aucun texto, aucun indice, 5/h par numéro et par compte, 20/h par IP), `/password/reset-sms-verify`, `/password/reset-sms` | code texto au numéro vérifié (preuve ou session du verrou), jeton d'un seul mot de passe, puis nouveau mot de passe = témoin |
| Verrou à froid | `POST /api/session/unlock` | session existante, mot de passe seul |

## Anciens clients
Un client sans `v:2` (page en cache, build natif non rechargé) reçoit 409 « Mise à jour requise : fermez puis rouvrez l'application. » : aucun compte créé, aucune session. Le chemin « code + mot de passe dans la même demande » de `/email-verify` (compte avec mot de passe) reste valable.

## Textos (`server/lib/sms.js`)
Twilio Verify (variables `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`). Sans elles : test seulement (`NOESIS_SMS_TEST=1` ou `NODE_ENV=test`) = code gardé dans une boîte de test ; staging/production = « Service indisponible. », jamais de code montré. Limites : 5 envois/h par numéro, 20/h par IP, 5 essais par code, 10 min, usage unique. Test : `test/telephone-verifie-test.js`.

## Face ID
Navigateur / PWA : clé d'accès WebAuthn (connexion sans mot de passe, pose la session). Coque native : biométrie locale qui ne lève que le verrou à froid ; elle ne peut pas ouvrir une session (aucun secret stocké), donc la connexion native passe par le mot de passe.
