# Connexions — courtiers (Questrade), état du code au 23 déc. 2026

Sources : `server/lib/trade2/` (connectors, brokertoken, readonlyguard, sync), `server/routes/trade2.js`, `trade-tracker/`.

## Trade 2 (module « Trade », staging)
- **État** : branché derrière le module `trade2` et `TRADE2_ALLOWED_USER_IDS` ; démo interdit en production ; synchro seulement sur demande (`POST /api/trade2/sync`).
- **Authentification** : jeton de rafraîchissement collé par l'utilisateur (portail Questrade), pas de flux navigateur ; échange puis jeton d'accès gardé en mémoire (~30 min, renouvelé sous 60 s).
- **Lu** : comptes, positions, activités (achats seulement, fenêtres de 30 j, 365 j d'historique). **Écrit chez Questrade** : rien. Liste blanche : GET seulement, https, hôtes `*.questrade.com`, appliquée deux fois.
- **Secret** : AES-256-GCM, IV aléatoire, AAD liée à l'utilisateur, clé = SHA-256 de `TRADE2_TOKEN_KEY` ; une ligne par utilisateur ; sans clé : 503, rien stocké.
- **Rotation du jeton** : transaction, nouveau jeton enregistré avant tout autre appel ; échec d'enregistrement = reconnexion à faire.
- **Journal** : `trade2_sync_log` (date, statut, message ≤ 300 car., nombre) ; ni jeton ni numéro de compte.
- **Retrait** : supprime jeton, positions et prix de source Questrade, session en mémoire ; garde les saisies manuelles et le journal. **Pas de révocation côté Questrade.**
- **Débit** : synchro 6 par 10 min, jeton 10 par 10 min, une synchro à la fois (409) ; en mémoire, une seule instance. Reprise 429/5xx avec recul.
- **Limites** : positions en USD ignorées (pas de taux) ; pas de soldes ; une erreur sur un compte fait échouer toute la synchro.
- **Loi 25** : exporté (jeton jamais) ; supprimé avec le compte par cascade (test `privacy-tables-test.js`). Consentement : texte d'interface seulement, ni case ni date.
- **Tests** : `test/trade2-questrade-test.js` (chiffrement, rotation, GET seul, retrait, verrou). Non couverts : Retry-After côté Trade 2, échec d'enregistrement, multi-instance, **aucun test contre le vrai Questrade**.

## Questrade historique (`trade-tracker/`, ne pas modifier)
- Service autonome, actif seulement si `TRADE_CONNECTOR=questrade` (défaut `demo`) ; synchro automatique toutes les 15 min.
- Même flux et rotation atomique ; lit aussi soldes et activités complètes ; clé `TRADE_TOKEN_KEY` à anneau versionné (rotation prévue).
- Retrait : double authentification exigée, purge complète, alerte ; toujours sans révocation Questrade.
- Écart mineur : client sans `redirect:'error'`. Export/suppression : script d'exploitation seulement, base distincte de TMT.
- Tests : une dizaine (garde lecture seule, rotation de clé, journaux sans secret) ; aucun contre le vrai Questrade.
