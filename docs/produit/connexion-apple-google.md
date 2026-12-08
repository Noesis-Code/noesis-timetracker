# Connexion Apple / Google

Décision d'Émilien, 8 déc. 2026. Code : `server/lib/oauth.js`, `server/routes/oauth.js`, accueil dans `public/index.html`.

## Ce que ça fait
- Feuille « Se connecter » (J'ai déjà un compte) : boutons Apple, Google, courriel. « Commencer » reste inchangé (son parcours viendra). La feuille accepte un titre (`sheet(open, title, kind)`) pour la rouvrir plus tard.
- Apple/Google : jeton d'identité vérifié sur le serveur (signature RS256, iss, aud, exp). Compte lié trouvé : connecté. Sinon courriel vérifié déjà connu : compte lié, connecté. Sinon compte créé (nom + courriel du fournisseur), connecté.
- Compte sans mot de passe (`users.pin` vide) : suppression et revérification par un jeton frais (`POST /api/auth/reauth`).
- Variable absente : le bouton garde « Bientôt disponible » (`GET /api/auth/config`).

## Variables Railway (noms seulement, identifiants séparés par des virgules)
- `APPLE_CLIENT_IDS` : le Services ID EN PREMIER (web), puis l'identifiant de l'app iOS.
- `GOOGLE_CLIENT_IDS` : client Web EN PREMIER, puis iOS, puis Android.

## À faire par Émilien (hors code)
- Apple : Services ID (Sign in with Apple, domaine + URL de retour = le site) ; capability « Sign in with Apple » sur l'app iOS ; plugin Capacitor `@capacitor-community/apple-sign-in`.
- Google : clients OAuth Web, iOS et Android (empreinte SHA-1 Android) ; URL scheme iOS inversé dans Info.plist ; plugin `@codetrix-studio/capacitor-google-auth`.
- Les plugins ne sont PAS dans `mobile/package.json` (rien ajouté, aucun `cap sync`) : à installer puis `cap sync`.
- Créer les deux variables sur staging, tester, puis production.

## Limites connues
- Jeton rejouable jusqu'à son expiration (pas de nonce). Liaison par courriel : un compte créé avec le courriel d'un tiers non vérifié serait lié.
- Face ID (passkey) exige un mot de passe : un compte Apple/Google doit d'abord en choisir un.
- Consentement : conditions acceptées implicitement à la création (aucun texte sur la feuille) ; à décider avec Émilien (Loi 25).
- Google web : fenêtre « One Tap » ; peut être bloquée par le navigateur (message « Connexion annulée »).
- Écrans suivants (planification des activités, onboarding) : plus tard.
- Sécurité : un compte créé par courriel + mot de passe n'est JAMAIS lié automatiquement (409 « Connecte-toi avec ton courriel ») ; liaison par courriel seulement si le compte est déjà relié à Apple/Google.
