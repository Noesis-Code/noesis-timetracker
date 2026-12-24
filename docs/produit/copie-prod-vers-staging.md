# Copie prod → staging du compte d'Émilien (23 déc. 2026)

**Sens unique, staging seulement.** Source : dernière sauvegarde R2 chiffrée de la production (lecture seule). Cible : le compte d'Émilien sur staging. Code : `server/lib/copie-prod.js` (moteur), `copie-prod-run.js` (R2 + nocturne), `scripts/copie-prod-vers-staging.js` (commande), test `test/copie-prod-test.js`.

## Règles
- Prod gagne les conflits (même enregistrement) ; une suppression en prod supprime la copie (suivi `prod_copy_ledger` : seul ce qui a déjà été copié peut être supprimé).
- Enregistrements créés seulement sur staging : **gardés** (constante `KEEP_STAGING_ONLY` dans `copie-prod.js` ; `false` = miroir strict).
- Identifiants entiers de la prod décalés de +1 000 000 000 (aucune collision avec les autres comptes de staging) ; les nouveaux ids staging démarrent après 2 000 000 000.
- Rien n'est écrit vers la prod ni vers le bucket (seuls `list` et `get` sont appelés).

## Jamais copié
Autres comptes et tout ce qui les touche (membres, invitations, messages, abonnements, partages, communauté, sondages, publications) ; identité du compte staging (NIP, courriel, Stripe — seules couleur/thème/langue sont reprises) ; jetons et identifiants externes (`user_oauth`, Drive, calendrier externe, jeton du calendrier exporté, connecteur IA `ai_tokens`, clés d'IA, passkeys, codes, réinitialisations) ; `push_subscriptions` et rappels d'échéance ; Stripe/abonnements/Offre 1 ; rendez-vous (`rdv_*`) ; Horaire (déjà vidé des sauvegardes) ; Trade Tracker ; comptes bancaires (`patrimoine_*`) ; compteurs de coût d'IA. Toute colonne dont le nom évoque un secret (`token`, `hash`, `secret`, `stripe`…) est mise à NULL ; si elle est obligatoire, la table est ignorée. Liste exacte : `EXCLUDED_TABLES` / `EXCLUDED_PREFIXES`.

## Variables Railway (staging seulement ; noms seulement)
`PROD_BACKUP_R2_ENDPOINT`, `PROD_BACKUP_R2_REGION`, `PROD_BACKUP_R2_BUCKET`, `PROD_BACKUP_R2_ACCESS_KEY_ID`, `PROD_BACKUP_R2_SECRET_ACCESS_KEY` (jeton R2 « lecture seule »), `PROD_BACKUP_R2_PREFIX` (facultatif), `PROD_BACKUP_KEY` (clé de déchiffrement = `NOESIS_BACKUP_KEY` de la prod), `PROD_COPY_TARGET_USER_ID` (compte staging cible), `PROD_COPY_SOURCE_USER_ID` ou `PROD_COPY_SOURCE_NAME` (défaut « Emilien Morel-Obaton », tirets = espaces, sans accents ni casse ; compte introuvable ou ambigu = liste masquée des comptes : id, initiales + longueur, comptages). Nocturne (≈ 3 h, Montréal) : `PROD_COPY_SCHEDULE=1` ; elle n'écrit que si `PROD_COPY_APPLY=1`, sinon simulation journalisée.

## Commandes (sur staging, ex. `railway run` / console du service web)
```
node scripts/copie-prod-vers-staging.js                      # simulation : liste ajouts / écrasements / suppressions
node scripts/copie-prod-vers-staging.js --appliquer          # écrit (prod gagne)
node scripts/copie-prod-vers-staging.js --appliquer --vider-d-abord --confirmer-vidage   # supprime d'abord les données actuelles du compte (IRRÉVERSIBLE)
```
Refus si `RAILWAY_ENVIRONMENT_NAME` ≠ `staging`.

## Limites connues
Les ids écrits dans du JSON (ex. modèles du graphique) ne sont pas réécrits ; les colonnes `*Id` sans table reconnue sont copiées telles quelles et listées en « Attention » dans la simulation ; les tables sans AUTOINCREMENT sont signalées. Les entrées de temps sur des activités d'un autre compte ne sont pas copiées.

## Choix de la sauvegarde (23 déc. 2026)
Prod et staging écrivaient dans le même préfixe : mettre `NOESIS_BACKUP_PREFIX=noesis-staging-backups/` sur staging. La simulation affiche le fichier choisi (nom, date, tailles) et les comptages du compte source (activités, tâches, entrées de temps, objectifs). `--sauvegarde <nom-de-fichier>` force un fichier ; `--apres <date ISO>` ignore les plus anciennes. Refus (dit clairement) si la base fait moins de 200 ko, ne contient pas « Emilien Morel » ou si ce compte n'a aucune activité.

## Diagnostic : inventaire des sauvegardes
`node scripts/copie-prod-vers-staging.js --inventaire` (lecture seule, aucun nom affiché) : liste toutes les sauvegardes (nom, date, taille, nombre par jour) et déchiffre un échantillon (les 15 plus grosses + la dernière de chaque jour des 10 derniers jours) : comptes, activités, tâches, entrées de temps, comptes « morel »/« obaton ». Sert à repérer la sauvegarde réellement écrite par la prod.
