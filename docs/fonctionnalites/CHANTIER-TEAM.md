# Chantier Team (module Management) — à exécuter à la suite

Demandé par Émilien le 27 déc. 2026. État du code vérifié sur `staging` (commit 089cfe0).

## Consigne à coller dans Claude Code

> Lis `docs/fonctionnalites/CHANTIER-TEAM.md` et exécute les tâches dans l'ordre, une par une, sans attendre mon accord entre deux. Après chaque tâche, coche-la, note le résultat en une ligne et passe à la suivante. Arrête-toi seulement dans les cas de la section « Quand t'arrêter ».

## Règles pour chaque tâche

1. Lire `CLAUDE.md`, `docs/produit/etat.md` et `docs/fonctionnalites/management.md`. Si la tâche est déjà faite, la cocher et passer à la suivante.
2. **Gaspard travaille sur ce module** : ajouter une ligne dans « Qui travaille sur quoi » de `etat.md` avant de commencer ; si la zone est prise, s'arrêter.
3. Une tâche = une branche `claude/team-<sujet>` depuis `origin/staging` à jour. Rebase avant chaque push. Jamais `--force`, jamais `main`.
4. Développeur, testeur, relecteur. `node --check`, `node test/run-tests.js`, plus un test pour la nouvelle règle serveur (`test/management-test.js`).
5. Interface (`public/`) : lire `DESIGN.md` et `docs/regles/regles-rangement.md`, réutiliser les composants existants, vouvoiement, captures 390 px et 360 px, demande de fusion avec le modèle du dépôt, contrôle « Garde-fous staging » vert.
6. Données : droits vérifiés côté serveur pour chaque rôle (Direction, Responsable, Acteur, Visionneur), Loi 25 respectée (export, suppression, sauvegardes).
7. N'ajouter que ce que la tâche demande.
8. Après fusion : cocher ici, mettre à jour `etat.md` et la fiche `management.md`, noter « Fait le … — à valider sur staging : … ».

## Quand t'arrêter

- Dépense, abonnement, nouveau service payant ou nouveau stockage.
- Action destructrice sur des données, ou fusion vers `main`.
- Choix produit non tranché par ce document.
- Tests ou contrôle rouges que tu ne peux pas corriger.
- Zone occupée par Gaspard ou conflit impossible à résoudre sans perdre son travail.

Si une tâche est bloquée, écrire pourquoi sous la tâche, puis passer à la suivante si elle n'en dépend pas.

## Priorité 1 : corriger

- [x] **1. Ouvrir Team depuis une notification.**
  Constat : le serveur envoie `/?notif=management&activityId=…` (`server/lib/push.js`), mais `openTabFromNotification` (`public/app.js`) ne traite pas `management`.
  Fini quand : toucher la notification ouvre Team sur la bonne activité, application fermée ou ouverte ; une activité inaccessible ou éteinte ne provoque pas d'erreur.
  Fait le 27 déc. 2026 (PR n°108) — à valider sur staging : toucher une notification, application fermée puis ouverte.
- [x] **2. Bilan de fin de journée avec de vrais produits.**
  Constat : les produits sont codés en dur (`var PR` dans `public/js/management.js`).
  Fini quand : la Direction ajoute, modifie et supprime produits et prix dans les réglages du module, enregistrés dans le document de l'activité et validés par le serveur ; aucun produit d'exemple ; état vide clair ; un bilan déjà envoyé garde son total même si un prix change.
  Fait le 28 déc. 2026 (PR à venir) — à valider sur staging : ajouter des produits, envoyer un bilan, changer un prix.
- [x] **3. Vérifier qui a accès à Team (vérification seulement, ne rien changer).**
  Constat : la fiche dit « comptes entreprise », mais les routes Management ne semblent pas vérifier le type de compte, contrairement à Horaire.
  Fini quand : la réponse, avec les fichiers et les lignes, est ajoutée dans `docs/questions/questions-emilien.md`.
  Fait le 28 déc. 2026 — réponse dans `docs/questions/questions-emilien.md` ; décision d'Émilien demandée (appliquer la règle « entreprise seulement » ou ouvrir à tous).

## Priorité 2 : compléter

- [ ] **4. Signaler un incident depuis l'accueil de l'employé** (aujourd'hui « Bientôt »).
  Fini quand : un Acteur ou un Responsable saisit un message, lié ou non à une de ses tâches ; l'incident apparaît dans le Rapport du jour, suit l'escalade et les notifications existantes, peut être marqué réglé et entre au journal. Visionneur : refusé.
  Fait le 28 déc. 2026 (PR à venir) — à valider sur staging : signaler un incident en tant qu'employé, le voir au Rapport du jour en Direction, le marquer réglé.
- [x] **5. Tâches récurrentes et listes de contrôle.**
  Fini quand : une tâche peut revenir chaque jour ou à des jours choisis de la semaine, et contenir des points à cocher (ouverture, fermeture) ; chaque occurrence garde qui l'a faite et quand ; pas de doublon si le serveur redémarre ; la taille du document (1 Mo au plus) reste maîtrisée.
  Fait le 28 déc. 2026 (PR à venir) — à valider sur staging : créer un modèle récurrent, cocher les points en tant qu'employé, voir l'occurrence au Rapport du jour.
- [x] **6. Rapport du jour : envoi automatique et historique.**
  Fini quand : la Direction reçoit le résumé à l'heure déjà réglable et peut consulter les 30 derniers jours, sans nouveau canal (notifications existantes, aucun courriel).
  Fait le 29 déc. 2026 (PR à venir) — à valider sur staging : activer le résumé de fin de journée, consulter l'historique des 30 derniers jours.
- [x] **7. Demande de congé avec approbation.**
  Constat : seule une absence peut être marquée (`abs.set`).
  Fini quand : un employé demande des dates avec un motif, son responsable ou la Direction accepte ou refuse, les deux sont notifiés, une demande acceptée marque l'absence aux bonnes dates.
  Fait le 29 déc. 2026 (PR à venir) — à valider sur staging : demander un congé en tant qu'employé, l'accepter en tant que responsable, voir l'absence sur la fiche de l'employé et sur son accueil.

## Priorité 3 : relier

- [ ] **8. Relier Team au module Horaire** au lieu d'entretenir deux plannings.
  Première étape obligatoire : écrire une proposition courte (ce qui est lu d'Horaire, ce qui est retiré de Team, effet sur les comptes non entreprise). **S'arrêter pour validation avant de coder.**
- [x] **9. Note sur une tâche ou un blocage.** Fait le 30 déc. 2026 (PR à venir, texte seulement) — à valider sur staging : ajouter une note sur une tâche en tant qu'employé, la lire en tant que responsable. Photo non faite : demanderait un nouveau stockage (décision d'Émilien).
  Fini quand : l'employé ajoute une note visible par son responsable et la Direction.
  Photo : réutiliser le stockage de pièces jointes existant seulement si aucun coût ni nouveau stockage n'est requis ; sinon s'arrêter.

## Hors exécution : décision d'Émilien et Gaspard requise

- [ ] Messagerie d'équipe limitée aux tâches et aux incidents.
- [ ] Pointage et présences (consentement et vie privée à cadrer).
- [ ] Assistant IA qui propose sans rien modifier seul.
- Écarté pour l'instant : paie et intégrations paie ou caisse.
