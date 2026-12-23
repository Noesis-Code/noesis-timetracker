# Connexions — comptes, paiement, messages, IA (état du code au 23 déc. 2026)

## Patrimoine et Capitale (`lib/patrimoine.js`, `capitale*`) — fichiers Capitale non touchés
- Comptes saisis à la main (`source 'manuel'`) ou par import CSV déjà lu côté client (`'import'`, 200 comptes au plus, tout ou rien).
- **Aucun agrégateur** (déclaré dans l'en-tête de `patrimoine.js`) ; aucun appel sortant ; pas de champ d'identifiant externe, de jeton ni de date de synchro ; `source` limitée à deux valeurs.
- Soldes en centimes dans SQLite ; pas de journal (Loi 25, voulu). Export et suppression : oui, testés.

## Stripe (`lib/stripe.js`, `routes/stripewebhook.js`)
- REST direct ; sur staging une clé « live » est traitée comme absente. Webhook : signature HMAC, tolérance 5 min, idempotence en base ; clé d'idempotence aux appels sortants.
- Secret en variable d'environnement ; export des abonnements oui ; `users.stripeCustomerId` à confirmer ; limiteur dédié non vu. Jamais testé en live.

## Notifications push (`lib/push.js`)
- Web Push VAPID (variables, génération par `npm run vapid`) ; abonnements en clair en base ; retrait automatique sur 404/410 ; non exporté (voulu) ; aucun test dédié trouvé.

## Courriel (`lib/mail.js`, Resend)
- Envoi par clé API ; entrant par webhook signé (Svix, 5 min) retransmis à une adresse fixe ; transactionnel seulement, pas de désabonnement ; journal sans destinataire ni contenu ; mode test écrit un fichier. Mails d'abonnement derrière `EXPANSION_MAILS=1`.

## Autres fournisseurs repérés
- **Anthropic** (`ANTHROPIC_API_KEY`) : budget et journal d'usage (`aibudget.js`, `ai_usage_log`).
- **Fournisseurs IA au choix de l'utilisateur** : sa clé chiffrée AES-256-GCM (`aikey.js`), 4 derniers caractères visibles.
- **Twilio Verify** (SMS) ; **sauvegardes R2/S3** (signature maison, `NOESIS_BACKUP_KEY`).
- Variables attendues : `DEPLOIEMENT.md` ; validation au démarrage : `server/lib/envcheck.js`.

## À retenir pour la couche commune
- Trois schémas de secret coexistent : AES-256-GCM à clé dérivée (Trade 2, Drive, IA), anneau versionné (Trade historique), simple empreinte (MCP). À unifier.
- Journal, retrait réel, limites et export Loi 25 existent partout de façon inégale : aucune table ni route commune.
