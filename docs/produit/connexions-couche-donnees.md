# Couche commune des connexions — données, états, Loi 25 (24 déc. 2026)

## Tables (toutes liées au compte, effacées avec lui)
- `connexions` : id, userId, provider, status, scopes, accountLabel (nom affiché par le fournisseur), consentAt, consentVersion, createdAt, lastSyncAt, lastError. Une seule connexion active par compte et fournisseur.
- `connexions_tokens` : connectionId, accessEnc, refreshEnc, expiresAt (valeurs chiffrées par `secretbox.js`, liées au compte).
- `connexions_states` : empreinte du `state`, userId, provider, vérificateur PKCE chiffré, expiresAt ; supprimé à l'usage ou à l'échéance.
- `connexions_log` : date, provider, genre (connexion, synchro, renouvellement, retrait), statut, message ≤ 300 caractères, nombre d'éléments. **Jamais** de jeton, code, adresse complète, numéro de compte ni identifiant du fournisseur.

## États lisibles
`CONNECTED` · `NEEDS_RECONNECT` (jeton refusé ou expiré sans renouvellement) · `RATE_LIMITED` (quota, réessayer) · `PROVIDER_DOWN` (panne) · `REVOKED` (retiré). Chaque état a un message en vouvoiement et une action (reconnecter, réessayer, rien).

## Limites et sécurité
- Débit par compte et par fournisseur (connexion, synchro), 429 lisible ; un seul traitement à la fois par connexion.
- Appels sortants seulement vers les hôtes déclarés du fournisseur, https, sans redirection non revalidée (`safefetch.js`), délai et taille plafonnés.
- Réponses toujours `no-store` ; messages d'erreur sans secret ; aucune clé de fournisseur dans le dépôt (variables d'environnement, `request_credential`).

## Loi 25
- Export : fournisseur, état, portées, dates de consentement et de connexion, journal ; jamais de jeton. Les données synchronisées restent exportées par leur module (Trade, Patrimoine…).
- Fermeture du compte : cascade sur les quatre tables. Retrait : jetons et données de la source supprimés, sans délai de conservation.
- **À décider par Émilien** : texte de consentement par fournisseur, durée de conservation du journal, politique de confidentialité, évaluation des facteurs relatifs à la vie privée.

## Lots
1. Serveur : tables, coffre, parcours OAuth/PKCE, états, journal, retrait, export, limites ; fournisseur FICTIF de test seulement. Tests deux fois.
2. Fournisseurs réels sur clés de TEST (Questrade pratique, bac à sable Meta, banque) : après les décisions d'Émilien (licence, application, fournisseur).
3. Écran « Connexions » après maquette validée (pas de nouvel élément sans validation).
