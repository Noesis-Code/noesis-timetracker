# Connexions — calendriers, connexion, IA (état du code au 23 déc. 2026)

## Calendrier externe entrant (`externalcalendar.js`, `routes/calendar.js`)
- Abonnement par URL ICS (https/webcal), 10 au plus ; ni OAuth ni API Google ; aucune écriture chez le tiers.
- Lu : heures occupées et, selon le code, les **titres** (le texte Loi 25 doit les couvrir avant `main`).
- Secret : l'URL, **en clair** dans `external_calendar_urls.icsUrl`.
- Rafraîchissement : à chaque lecture, délai 8 s, cache 15 min ; échecs avalés sans message lisible.
- Retrait : `DELETE /calendar/external/:id` ; rien d'importé à effacer. Suppression de compte : oui. **Export Loi 25 : absent.**
- **SSRF** : contrôle du nom d'hôte seulement à l'ajout (refuse http, localhost, préfixes privés) ; pas de résolution DNS ni de contrôle des redirections, de la taille, de `0.0.0.0`, `100.64/10`, `.internal` ; aucun test.

## Flux ICS sortant (`calendarfeed.js`)
- Désactivé par défaut (`NOESIS_CALENDAR_FEED=1`) ; jeton aléatoire 32 octets, en clair (réaffichable) ; ne sort que nom, activité, date.
- Rotation et révocation (ligne supprimée) ; export : état seulement ; cascade à la suppression. Pas de limite de débit.

## Connexion Apple / Google (`lib/oauth.js`, `routes/oauth.js`)
- Actif seulement si `APPLE_CLIENT_IDS` / `GOOGLE_CLIENT_IDS` existent. Jeton d'identité fourni par le client, vérifié (RS256, JWKS, iss, aud, exp).
- Ni PKCE, ni state, ni secret client, **ni nonce**. Rien de tiers gardé (fournisseur, identifiant, date). Session ouverte seulement après preuve à usage unique de 10 min.
- Aucune route pour délier ; `user_oauth` absent de l'export ; test `oauth-test.js` (JWKS injecté).

## Connecteur IA libre / serveur MCP (`routes/mcp.js`, `lib/aitokens.js`)
- Pas d'OAuth : jeton `tmt_` + 32 octets, affiché une fois, empreinte SHA-256 stockée ; 5 jetons actifs au plus ; sans expiration ; accepté dans l'URL `/mcp/t/:token`.
- Lecture seule par défaut ; écriture choisie à la création, journalisée (`ai_write_log`, 90 j, annulable 30 j) ; compte du jeton seulement.
- Limites : 60 appels/min/jeton, écritures 120/min et 3000/jour ; staging illimité. Retrait immédiat (le journal reste).
- Consentement obligatoire à la création. Export : `ai_tokens` non (secret) ; journal à décider. Tests : `mcp-*-test.js`.

## Google Drive (`lib/drive.js`) — à inventorier à part
- Lecture seule ; refresh token chiffré AES-256-GCM (`DRIVE_TOKEN_KEY`), révocation Google ; synchro périodique.
