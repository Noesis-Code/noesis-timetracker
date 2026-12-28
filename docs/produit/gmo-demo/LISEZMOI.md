# Captures du profil de test « GMO Vins Spiritueux »

Aucune interface n'est modifiée (seed de données seulement) : pas d'avant/après ni de checklist R1 à R29 applicable. Ce sont des vues du profil rempli, à 390 px et 360 px (base temporaire, fictives).

## Écrans
- `01-capital-revenu`, `02-capital-historique` : Revenu et Historique du mois (quarts du sommelier, pourboires, heures sup., retenues).
- `03-capital-comptes-actifs`, `04-capital-partage` : comptes et actifs, dettes, partage.
- `05-compta-accueil`, `06-compta-facturation`, `07-compta-budget` : Comptabilité du projet GMO.
- `08-team` : Team (Management). `09-chrono-historique` : Chrono, Historique.

## Ce qui est rempli
Activités et types, Chrono (8 semaines), objectifs et tâches, Capitale (paies, versements, patrimoine, partage), Communauté, Team, Comptabilité. Détail et règles : `../seed-gmo-demo.md`. Trade n'est jamais rempli.

## Comment relancer
- Staging : créez le profil, attendez au plus 5 minutes : le remplissage est automatique (au démarrage, puis toutes les 5 minutes tant que le drapeau `gmo-demo-v1` est absent) et n'a lieu qu'une fois.
- Local : `NOESIS_DATA_DIR=$(mktemp -d) node scripts/seed-gmo.js --user-id <id>` (base temporaire exigée).

## Comment retirer
- Supprimer le compte de test (suppression de compte, cascade complète) ; supprimer aussi les 3 profils fictifs `gmo-demo-N@exemple.test`.
- Pour recommencer sur staging : supprimer ces données, retirer `gmo-demo-v1` de `migration_flags`, redémarrer.

## Vérifier après le déploiement
Se connecter avec le profil, ouvrir Capital (Revenu, Comptes et actifs), Comptabilité (Accueil, Facturation, Budget), Team et Chrono Historique.
