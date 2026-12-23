# Connexions extérieures — inventaire du code (23 déc. 2026)

Lu dans le code de `staging` (89b7722) par trois relectures ; **aucun test exécuté, aucun appel réel, aucun secret lu**. Aucune connexion nouvelle n'est codée ici. Détail : `connexions-exterieures-courtiers.md`, `-acces.md`, `-services.md`. Cible commune : `connexions-couche-commune.md` (à venir).

## Vue d'ensemble
- Courtier Questrade (Trade 2) · lecture seule · jeton collé, chiffré AES-256-GCM · journal, retrait réel · jamais testé contre le vrai Questrade.
- Questrade historique (`trade-tracker/`) · service autonome, `demo` par défaut · même schéma, clé à anneau versionné · ne pas modifier.
- Calendrier ICS entrant · lecture à la volée · URL secrète EN CLAIR en base · pas d'export Loi 25 · risque SSRF.
- Flux ICS sortant · désactivé par défaut · jeton en clair (affichable) · révocable.
- Apple / Google (connexion) · jeton d'identité vérifié, aucun jeton tiers gardé · pas de nonce · pas de « délier ».
- Connecteur IA libre / MCP · jeton `tmt_` (empreinte SHA-256) · lecture par défaut · journal, limites, retrait.
- Google Drive (lecture seule) · refresh token chiffré AES-256-GCM, révocation Google · à inventorier à part.
- Patrimoine · saisie manuelle ou import CSV · aucun agrégateur bancaire, aucun champ d'identifiant externe.
- Stripe, push (VAPID), courriel (Resend), Twilio, IA (Anthropic, clés des utilisateurs), sauvegardes R2 · voir `-services.md`.

## Constats à traiter en priorité (par risque)
1. SSRF possible sur l'ajout d'un calendrier ICS : contrôle du nom d'hôte seulement, ni résolution DNS ni limite de redirections ni de taille ; aucun test.
2. URL ICS privées stockées en clair (`external_calendar_urls`) ; calendrier externe et jeton Apple/Google absents de l'export Loi 25 (`dataexport.js`).
3. Trade 2 : pas de consentement daté pour le courtier ; clé = SHA-256 sans versionnement (changer `TRADE2_TOKEN_KEY` rend tous les jetons illisibles) ; pas de double authentification ni d'alerte à l'ajout/retrait ; limites de débit en mémoire (une instance).
4. Retrait Questrade : efface les données chez nous mais ne révoque pas côté Questrade ; l'interface ne le dit pas (à confirmer).
5. Connexion Apple/Google : pas de nonce (jeton rejouable jusqu'à son expiration), aucune route pour délier un fournisseur.
6. MCP : jeton sans expiration ; jeton dans l'URL (`/mcp/t/`) ; documentation des limites périmée (20/min dans la doc, 120/min dans le code) ; staging sans limite.
7. Historique Trade : la suppression d'un compte TMT ne supprime pas ses données Trade historiques (non confirmé par test).

## Non vérifié
Variables réellement définies sur Railway ; l'ancien service Trade est-il actif en production ; textes de consentement dans `public/` ; `users.stripeCustomerId` dans l'export ; limiteurs propres à `/offer/checkout`, `/push/*` ; comportement réel des redirections et du DNS.
