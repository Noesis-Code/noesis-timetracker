# Management (module entreprise)

Décision de Gaspard, déc. 2026. Maquette interactive v9 portée dans `public/js/management.js` (`css/management.css`). Réservé aux comptes entreprise ; `DECISIONS.md` du 8 déc. met le Compte Entreprise de côté, Gaspard a autorisé ce module pour `staging` (Émilien valide avant `main`).

## Activation : par activité (16 déc. 2026, maquettes validées par Gaspard)
- Interrupteur « Management » dans la fiche de l'activité (Réglages > Vos activités > modifier > Avancé), juste après « Comptabilité », éteint par défaut, enregistré avec Enregistrer (`PUT /api/activities/:id { managementOn }`). Visible seulement pour un compte entreprise.
- Stockage : colonne `activity_members.managementOn` (personnelle à chaque membre, comme `comptaOn`), renvoyée par `GET /api/activities`. Éteindre masque le module pour l'activité sans effacer aucune donnée.
- Plus de volet dans la barre ni d'interrupteur de module (Réglages > Modules) : Management n'est plus dans `MODULES`.

## Accès
- Pilule « Management » en haut à gauche de l'onglet **Communauté** (composant `.tasksFilterRow`, comme « Comptabilité » dans Objectifs), visible seulement si au moins une activité l'a allumé ; dans le module elle affiche « Communauté » et ramène à l'onglet.
- Une seule activité allumée : ouverture directe, aucune puce. Plusieurs : le module s'ouvre sur « Tous » et une puce « Tous ▾ » (dans le module seulement, jamais dans Communauté) liste « Tous » puis chaque activité. « Tous » = résumé par activité (avancement, à traiter) ; toucher une activité l'ouvre.
- Captures : `docs/maquettes/management-activite/` (plan `1-` à `5-`, final `final-*` à 390 et 360 px, checklist R1–R30).

## Données (Loi 25)
- Un document JSON par (compte, activité) : table `management_act_docs` (userId, activityId, doc, version), 1 Mo au plus, version de base (409 si périmée). Routes : `GET /api/management?activityId=`, `PUT /api/management { activityId, doc, baseVersion }` ; 403 `management_off` si l'activité n'a pas l'interrupteur, 403 si compte non entreprise.
- Ancienne table `management_docs` (un document par compte, avant le 16 déc.) : reprise par la première activité qui enregistre, puis la ligne est effacée.
- Supprimé avec le compte ou l'activité, exporté par activité (clé `management` de l'export). Sauvegardes : ces deux tables sont vidées dans l'instantané envoyé à R2 (`scrubHoraireTables` de `server/lib/backup.js`, comme les tables Horaire) ; la base vivante est intacte, une base restaurée démarre avec un module Management vide.

## Limites
Aucune donnée d’exemple (retirée en déc. 2026) : une activité sans document affiche un état vide (« Aucune équipe pour l’instant ») avec un document vide valide ; un ancien document d’exemple (drapeau `seed`) est lu comme vide. Pas de création de groupe, d'entreprise ni de site ; les rôles Responsable / Acteur / Visionneur ne sont qu'un aperçu ; invitations et rappels = messages d'interface seulement. Tests : `test/management-test.js`.
