# Management (module entreprise)

Décision de Gaspard, déc. 2026. Maquette interactive v9 portée dans `public/js/management.js` (`css/management.css`). Réservé aux comptes entreprise ; `DECISIONS.md` du 8 déc. met le Compte Entreprise de côté, Gaspard a autorisé ce module pour `staging` (Émilien valide avant `main`).

## Activation : par activité (16 déc. 2026, maquettes validées par Gaspard)
- Interrupteur « Management » dans la fiche de l'activité (Réglages > Vos activités > modifier > Avancé), juste après « Comptabilité », éteint par défaut, enregistré avec Enregistrer (`PUT /api/activities/:id { managementOn }`). Visible seulement pour un compte entreprise.
- Stockage : colonne `activity_members.managementOn` (personnelle à chaque membre, comme `comptaOn`), renvoyée par `GET /api/activities`. Éteindre masque le module pour l'activité sans effacer aucune donnée.
- Plus de volet dans la barre ni d'interrupteur de module (Réglages > Modules) : Management n'est plus dans `MODULES`.

## Accès
- Entrée : ligne « Team » du tiroir. La pilule « Communauté » du module est supprimée (Gaspard, déc. 2026) : on en sort par la ✕ de l'écran d'accueil (R13) ou par le tiroir. Aucune pilule d'accès « Management » n'existe plus dans l'onglet Communauté (retirée le 19 déc.) ; les règles `.mgmtPill` de `css/barre-volets.css` sont désormais sans effet (à nettoyer par le segment Design — coquille).
- Une seule activité allumée : ouverture directe, aucune puce. Plusieurs : le module s'ouvre sur « Tous » et une puce « Tous ▾ » (dans le module seulement, jamais dans Communauté) liste « Tous » puis chaque activité. « Tous » = résumé par activité (avancement, à traiter) ; toucher une activité l'ouvre.
- Captures : `docs/maquettes/management-activite/` (plan `1-` à `5-`, final `final-*` à 390 et 360 px, checklist R1–R30).

## Données (Loi 25)
- Un document JSON par (compte, activité) : table `management_act_docs` (userId, activityId, doc, version), 1 Mo au plus, version de base (409 si périmée). Routes : `GET /api/management?activityId=`, `PUT /api/management { activityId, doc, baseVersion }` ; 403 `management_off` si l'activité n'a pas l'interrupteur, 403 si compte non entreprise.
- Ancienne table `management_docs` (un document par compte, avant le 16 déc.) : reprise par la première activité qui enregistre, puis la ligne est effacée.
- Supprimé avec le compte ou l'activité, exporté par activité (clé `management` de l'export). Sauvegardes : ces deux tables sont vidées dans l'instantané envoyé à R2 (`scrubHoraireTables` de `server/lib/backup.js`, comme les tables Horaire) ; la base vivante est intacte, une base restaurée démarre avec un module Management vide.

## Réglages du module (demandes de Gaspard, déc. 2026)
Tout est dans le document JSON de l'activité (aucune table nouvelle) ; chaque ajout, modification ou suppression passe par le même éditeur en ligne (toucher une ligne : modifier ou supprimer avec confirmation).
- **Vocabulaire et postes** (ex-« organisation » : renommé « Postes » partout) : niveaux, postes et sections de tâches (`VOC`), ajout / modification / suppression. Renommer un poste ou une section met à jour les personnes et tâches concernées. Les postes alimentent l'arrivée d'un employé.
- **Modèle de journée type** : supprimé (écran, données `MOD`, texte). Le serveur retire `MOD` d'un ancien document.
- **Objectifs** : la ligne des réglages (et « Objectifs de l'activité » de l'onglet Résultats) ouvre le module Objectifs sur l'activité du document (`TMT.switchTab('objectives')` puis `TMT.openGoalsForActivity`). L'ancienne page d'arbre des objectifs du module est retirée.
- **Formation et conformité** : ajout, modification (personne, date d'expiration, fréquence de renouvellement en mois) et suppression ; « Marquer renouvelé » ajoute la fréquence (12 mois à défaut).
- **Journal des changements** : chaque entrée garde qui, quand (date et heure), l'action (ajout / modification / suppression), la rubrique, le texte et les valeurs avant et après (textes coupés à 160-300 caractères). 500 entrées au plus, les plus anciennes sont purgées (client et serveur, `MAX_LOG`) ; filtres par personne, période et action ; export CSV complet.
- **Notifications par rôle** : une heure libre (sélecteur d'heure natif) par type de notification ; vide = envoi immédiat. L'ancien « résumé à 18 h / 20 h / 22 h » est migré.
- **Délais d'escalade** : une ligne par niveau dérivée des postes (un responsable par personne au-dessus de l'équipe, puis la direction de l'entreprise, puis la direction du groupe si active), chacun avec un délai saisi librement en heures.
- **Seuil de retard** : niveaux nommés et chiffrés librement (ajout / modification / suppression), un seul actif.
- **État vide** : une activité sans données ne bloque plus rien ; l'accueil affiche une note discrète et toutes les pages des réglages restent accessibles, chacune avec son propre état vide et son bouton d'ajout. Seules les pages qui exigent des personnes (formation, aperçu par rôle) le disent.

## Règles
- **Un responsable n'assigne des tâches qu'à son équipe** (Gaspard, déc. 2026) : appliqué côté interface (choix limités aux membres non responsables de son site, refus sinon). À vérifier côté serveur avec les rôles réels et pour les tâches partagées (lots « Tâches partagées » / lot 3) : aujourd'hui le contrôle n'est que dans l'interface.
- **Accueil avec une activité sélectionnée** (Gaspard, déc. 2026) : la liste « Entreprises » est remplacée par les pôles de l'activité et leurs secteurs (`GET /api/activities/:id/goals/categories`, couleur du pôle, jamais de couleur de secteur) ; sans chiffres par pôle (les tâches du module ne sont pas rattachées aux pôles). Avec « Tous », la liste des activités reste.

## Limites
Aucune donnée d’exemple (retirée en déc. 2026) : une activité sans document affiche l'accueil vide (« Aucune équipe pour l’instant ») avec un document vide valide ; les réglages restent utilisables ; un ancien document d’exemple (drapeau `seed`) est lu comme vide. Pas de création de groupe, d'entreprise ni de site (donc, sur un compte vide, pas d'employé à ajouter : formation et aperçu par rôle restent vides) ; les rôles Responsable / Acteur / Visionneur ne sont qu'un aperçu ; invitations et rappels = messages d'interface seulement. Tests : `test/management-test.js`.

Tuiles de statistiques cliquables (24 déc. 2026) : Avancement mène au détail par entreprise (groupe) ou par site, À traiter à la liste par entreprise, Escaladés à « Escalade des incidents » (incidents en cours), En retard à la liste des tâches en retard, À valider à la page Valider. La tuile Messages est reportée.

Rapport du jour (24 déc. 2026) : une ligne sous les tuiles de l’accueil du groupe et de l’accueil d’activité/site ouvre la page « Rapport du jour » : tâches du jour seulement (jamais incidents, certificats, formations ni messages), groupées par statut (Faites, En cours, À valider, En retard, Bloquées) avec la personne et, pour la direction, le site. Un responsable voit son site, la direction tout ; état vide « Aucune tâche prévue aujourd’hui. ».
