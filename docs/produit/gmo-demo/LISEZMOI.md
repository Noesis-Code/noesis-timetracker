# Captures du profil de test « GMO Vins Spiritueux »

Aucune interface n'est modifiée (seed de données seulement) : pas d'avant/après ni de checklist R1 à R29 applicable. Ce sont des vues du profil rempli, à 390 px et 360 px (base temporaire, fictives).

## Un an de données (29 déc. 2026)
Captures à 390 px dans `an/` (Revenu et Historique annuels, patrimoine, Compta Accueil, Résultats annuels, Facturation, Budget, Team, Chrono Historique). La courbe de la valeur nette n'est visible qu'en ouvrant « Valeur nette » : elle est vérifiée par l'API (un point par mois). Les captures de 3 mois ci-dessous sont l'ancien passage.

## Écrans
- `01-capital-revenu`, `02-capital-historique` : Revenu et Historique du mois (quarts du sommelier, pourboires, heures sup., retenues).
- `03-capital-comptes-actifs`, `04-capital-partage` : comptes et actifs, dettes, partage.
- `05-compta-accueil`, `06-compta-facturation`, `07-compta-budget` : Comptabilité du projet GMO.
- `08-team` : Team (Management). `09-chrono-historique` : Chrono, Historique.

## Ce qui est rempli
Activités et types, Chrono (8 semaines), objectifs et tâches, Capitale (paies, versements, patrimoine, partage), Communauté, Team, Comptabilité. Détail et règles : `../seed-gmo-demo.md`. Trade n'est jamais rempli.

## Comment relancer
- Staging : le passage `gmo-demo-v2` tourne au démarrage puis toutes les 5 minutes (profil créé plus tard : au plus 5 minutes), une seule fois ; v1 reste posé sans effet.
- Local : `NOESIS_DATA_DIR=$(mktemp -d) node scripts/seed-gmo.js --user-id <id> --complement` (base temporaire exigée ; sans `--complement` : ancien passage de 3 mois).
- Remplissage COMPLET sur staging (à ne PAS faire sans décision du propriétaire, rien n'est exécuté ici) : supprimer le compte de test (suppression de compte), redémarrer (les 3 profils fictifs orphelins sont retirés au démarrage), retirer `gmo-demo-v2` de `migration_flags`, recréer le profil : remplissage automatique au plus 5 minutes après.

## Comment retirer
- Supprimer le compte de test : au démarrage suivant, les 3 profils fictifs `gmo-demo-N@exemple.test` et leurs publications sont retirés (le code appelle `deleteAccountData`, `accountdeletion.js` n'est pas modifié).

## Vérifier après le déploiement
Se connecter avec le profil, ouvrir Capital (Revenu, Comptes et actifs), Comptabilité (Accueil, Facturation, Budget), Team et Chrono Historique.
