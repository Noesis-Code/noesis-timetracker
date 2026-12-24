# Couche commune des connexions — conception (24 déc. 2026, staging seulement)

But : UN parcours « Connecter » pour tous les fournisseurs (banque, Questrade, Meta, suivants), au lieu d'une intégration par module. Aucun vrai compte, clés de TEST seulement, aucun fournisseur payant engagé. Constats de départ : `connexions-exterieures.md`.

## Principes
- Jamais de mot de passe d'un tiers chez nous : redirection chez le fournisseur (OAuth 2.0, code d'autorisation), avec **PKCE (S256) et `state`** à usage unique de 10 minutes liés à la session. Une banque qui n'offre que la saisie d'identifiants reste hors de la couche : décision d'Émilien.
- **Lecture seule par défaut** : chaque fournisseur déclare ses portées et une liste blanche d'hôtes et de routes en GET ; l'écriture est un arrêt séparé.
- **Consentement explicite et daté** avant chaque connexion (version du texte enregistrée). Texte légal : à écrire par Émilien.
- Jetons chiffrés (AES-256-GCM, `secretbox.js`), jamais renvoyés au client, jamais dans les journaux, les erreurs ni les captures.
- **Retrait réel** : révocation chez le fournisseur si elle existe, suppression des jetons ET des données synchronisées, journal conservé sans secret.
- Liste d'accès par compte au départ (`CONNEXIONS_ALLOWED_USER_IDS`) ; rien ne se connecte sans clés de test dans l'environnement.

## Fournisseur = une fiche de configuration
`id`, nom, type (banque, courtier, social), adresses d'autorisation et d'échange, portées, variables des clés (`CONNEXIONS_<ID>_CLIENT_ID` et `_SECRET`), hôtes autorisés, durée du jeton d'accès, `refresh()`, `revoke()`, `sync()`, `purge()`. Un nouveau fournisseur = un fichier, pas une nouvelle couche.

## Parcours
1. L'utilisateur lit le consentement et touche « Connecter » : `POST /api/connexions/:id/start` (consentement coché) renvoie l'adresse du fournisseur.
2. Retour `GET /api/connexions/:id/callback` : état vérifié, code échangé côté serveur, jetons chiffrés, retour vers l'app avec un message clair.
3. Jeton d'accès renouvelé à la demande (verrou par connexion ; le jeton de rafraîchissement à usage unique est enregistré AVANT tout autre appel, comme dans Trade 2).
4. Synchro sur demande (puis planifiée, plus tard), limitée par compte et par fournisseur ; erreurs lisibles : jeton refusé (reconnecter), quota (réessayer plus tard), fournisseur en panne.
5. Retrait : `DELETE /api/connexions/:id` ; ou au retrait du compte (cascade).

## Hors de cette étape
Écran « Connexions » (maquette d'abord, validée par Émilien), vrais fournisseurs, synchro planifiée, écriture, textes légaux, hébergement des clés de production.
