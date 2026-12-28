# Profil de test « GMO Vins Spiritueux » (données fictives, staging)

Fiche du 28 déc. 2026. Code : `server/lib/seed-gmo-staging.js` (appel dans `server/index.js`), script manuel `scripts/seed-gmo.js`, test `test/fonctionnel-gmo-demo.js`. Captures : `gmo-demo/`.

## Règles
- **Staging seulement** (`RAILWAY_ENVIRONMENT_NAME === 'staging'`) : jamais en production, jamais en local.
- **Identification** : le profil dont le courriel (minuscules, sans espaces) a pour SHA-256 `a81549475bac67b14463bf521cc01d8bc6f727909aa237802dec59ad752ca4e6`. Le courriel n'est écrit nulle part. Profil absent : une ligne de journal, rien d'écrit. Déclenchement : au démarrage, puis toutes les 5 minutes (minuteur `unref`, staging seulement, silencieux sans profil, arrêté dès que c'est rempli) : créez le profil, attendez au plus 5 minutes.
- **Tout ou rien** : une erreur à mi-parcours défait ce que le passage a créé et ne pose pas le drapeau (nouvel essai au passage suivant, 3 échecs au plus). Un seul passage à la fois (verrou en mémoire).
- **Idempotent** : drapeau `gmo-demo-v1` (table `migration_flags`). Un module où le profil a déjà ses données n'est pas rempli (activités, communauté, patrimoine) ; tout le reste dépend des activités créées par le seed.
- **Tout est fictif** : noms inventés, courriels `@exemple.test`, numéros de taxe `000000000RT0001`. Aucun envoi, aucune API externe. **Trade n'est jamais touché** (`server/lib/trade2/*`).
- Dates relatives à aujourd'hui (America/Toronto) : 3 derniers mois, 8 semaines de temps ; les 2 mois précédents sont verrouillés, le mois courant est ouvert.

## Contenu
- 3 activités : GMO (Projet, Comptabilité et Team allumées), Sommelier au Restaurant Le Cellier (Salarié), Perso. Pôles et secteurs.
- Chrono : ~120 entrées sur 8 semaines. Objectifs : périodiques, hebdomadaires, arbre. Tâches par pôle/secteur (faites, en retard, planifiées).
- Capitale : taux 28,50 $/h, pourboires, heures sup. au-delà de 32 h (x1,5), congés 4 %, 2 retenues en %, banque d'heures, paie aux 2 semaines (2 validées, 1 à répartir), 6 versements à soi provisoires.
- Patrimoine : banque, REER, actions, or, cash, crypto, condo, 2 dettes, valeur nette dans le temps ; partage mixte Montant / % avec une personne fictive liée.
- Communauté : 3 profils fictifs liés (deux sens), publications, un groupe. Team : équipe de 4, tâches, formations.
- Comptabilité : achats, charges, 6 clients, 10 factures (payées, partielle, en retard, à recevoir, annulée, 2 brouillons), 3 soumissions, versements, budget 3 mois.
- Revenu du mois affiché par défaut (réglage de Capitale posé si absent) ; Capitale, Communauté et Profil allumés dans les modules du profil.

## Relancer, retirer
- Relancer sur staging : supprimer le drapeau `gmo-demo-v1` de `migration_flags` ET les données du profil, puis redémarrer (aucune écriture automatique ne se fait sur un profil qui a déjà ses données).
- Test local : `NOESIS_DATA_DIR=$(mktemp -d) node scripts/seed-gmo.js --user-id <id>` (dossier temporaire exigé, `--force` ignore le drapeau).
- Retirer : supprimer le profil de test par la suppression de compte (Loi 25, cascade) ; les 3 profils fictifs `gmo-demo-N@exemple.test` se suppriment de la même façon.
