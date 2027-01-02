// Suppression complète d'un compte, extraite de DELETE /profile/:id
// (server/routes/profile.js) pour être réutilisée sans changement de
// comportement par la fermeture des comptes inactifs
// (server/lib/inactiveaccounts.js). Les règles de fond (activités partagées,
// transfert de paternité, cascades) sont commentées dans la route.
// Aucune vérification d'identité ici : c'est à l'APPELANT de l'avoir faite
// (PIN pour la route, délai d'inactivité + avis préalable pour la tâche).
const db = require('../db');
require('./externalcalendar'); // crée user_events (événements créés dans l'app, effacés avec le compte)
require('./taches-apprentissage'); // crée les tables d'apprentissage du rangement (effacées avec le compte) avant toute suppression

// [table, colonne du compte] : tables à userId sans ON DELETE CASCADE vers users.
const PERSONAL_NO_FK = [
  ['ai_usage_log', 'userId'], ['change_proposals', 'userId'], ['message_reports', 'reporterId'],
  ['member_time_overrides', 'memberId'], ['goal_overload_dismissals', 'userId'], ['goal_recalc_proposals', 'userId'],
  ['goal_time_caps', 'userId'], ['external_calendar_settings', 'userId'], ['external_calendar_subscriptions', 'userId'],
  ['external_calendar_urls', 'userId'], ['user_events', 'userId'], ['drive_ai_usage', 'userId'], ['drive_attempts', 'userId'], ['drive_batches', 'userId'],
  ['drive_connections', 'userId'], ['drive_folders', 'userId'], ['drive_infra_fails', 'userId'], ['drive_progress', 'userId'],
  ['drive_seen_chunks', 'userId'], ['drive_seen_files', 'userId'], ['drive_seen_tasks', 'userId'], ['drive_seg_done', 'userId'],
  ['drive_skipped', 'userId'], ['drive_sync', 'userId'],
  ['category_managers', 'userId'], ['hour_allocations', 'userId'], ['objectif_ajuste_refus', 'userId'], ['objectif_ajuste_info', 'userId'], ['objectif_ecart_refus', 'userId'], ['objectif_famille_inconnue', 'userId'], ['objectif_temps_reel', 'userId'], ['retard_rangees', 'userId'], ['task_day_plan', 'userId'], // responsables de catégorie, heures allouées, ajustements/écarts d'objectifs, jour planifié (Loi 25, 20 nov. 2026)
  ['variables_catalogue', 'userId'], ['source_variables', 'userId'], ['source_relations', 'userId'], ['mes_releves', 'userId'], ['mes_variables', 'userId'], ['objectifs_refus', 'userId'],['objectifs_supprimes', 'userId'], ['fusion_absorption', 'userId'], ['user_objectives', 'userId'], ['objectifs_resume_annuel', 'userId'], ['objectifs_ordre', 'userId'], ['objectif_retards', 'userId'], ['objectif_valeurs', 'userId'], ['graph_modeles', 'userId'], // objectifs de l'arbre (liens parent/enfant, descriptions, refus de fusion)
];
const tableExists = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);

function deleteAccountData(user) {
  const now = new Date().toISOString();
  const memberships = db.prepare('SELECT activityId FROM activity_members WHERE userId = ?').all(user.id);

  // Fichiers de discussion sur disque : les lignes partent par cascade, pas les fichiers.
  const storedFiles = tableExists('activity_message_files')
    ? db.prepare('SELECT f.storedName FROM activity_message_files f JOIN activity_messages m ON m.id = f.messageId WHERE m.userId = ?').all(user.id).map((r) => r.storedName)
    : [];

  const portee = require('./portee'); // chargé AVANT la transaction (crée ses tables)
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM running_timers WHERE userId = ?').run(user.id);
    db.prepare('DELETE FROM goal_classify_examples WHERE userId = ?').run(user.id); // exemples appris du classement IA (propres au compte)
    try { require('./taches-apprentissage').resetForUser(user.id); } catch (e) { /* retire les contributions anonymes : jamais bloquant */ }
    db.prepare('DELETE FROM task_rangement_corrections WHERE userId = ?').run(user.id); // journal d'apprentissage du rangement des tâches (propre au compte)
    try { db.prepare('UPDATE category_strategies SET updatedBy = NULL WHERE updatedBy = ?').run(user.id); } catch (e) { /* table créée à la première utilisation */ } // stratégie de catégorie : le lien auteur seul est retiré
    try { db.prepare('DELETE FROM task_proposal_refus WHERE userId = ?').run(user.id); } catch (e) { /* table créée à la première utilisation de strategy.js */ } // refus de propositions de tâches (alimentent « à ignorer »)
    db.prepare('DELETE FROM paliers_delais WHERE userId = ?').run(user.id); // délais réels entre paliers (propres au compte)
    db.prepare('DELETE FROM rangement_consentement WHERE userId = ?').run(user.id); // consentement à l'amélioration anonyme du modèle
    if (tableExists('activity_managers')) db.prepare('DELETE FROM activity_managers WHERE userId = ?').run(user.id); // responsables d'activité (le propriétaire reste responsable par sa propriété)
    if (tableExists('member_scopes')) db.prepare('DELETE FROM member_scopes WHERE userId = ?').run(user.id); // appartenances par catégorie (propres au compte)
    if (tableExists('goal_objective_examples')) db.prepare('DELETE FROM goal_objective_examples WHERE userId = ?').run(user.id); // choix entre deux objectifs (rattachement IA), propres au compte
    db.prepare('DELETE FROM time_entries WHERE userId = ?').run(user.id);
    db.prepare('DELETE FROM activity_members WHERE userId = ?').run(user.id);

    memberships.forEach((m) => {
      const activity = db.prepare('SELECT * FROM activities WHERE id = ?').get(m.activityId);
      if (!activity) return;
      if (tableExists('management_act_docs')) require('./management').detachAccount(m.activityId, user.id); // salarié relié à une fiche : fiche conservée, « ancien employé »

      const remaining = db.prepare('SELECT COUNT(*) AS n FROM activity_members WHERE activityId = ?').get(m.activityId).n;

      if (remaining > 0) {
        if (activity.ownerId === user.id) {
          // Plus ancien responsable d'activité (portee.js) ; supprimer son compte ne se refuse jamais : à défaut, le membre restant le plus ancien.
          const next = db.prepare('SELECT userId FROM activity_members WHERE activityId = ? ORDER BY joinedAt ASC LIMIT 1').get(m.activityId);
          const designe = tableExists('management_act_docs') ? require('./management').heritierOf(m.activityId, user.id) : null; // héritier désigné par la Direction dans le module Management (membre de l'activité)
          const heir = designe || portee.successeur(m.activityId, user.id) || (next ? next.userId : null);
          db.prepare('UPDATE activities SET ownerId = ? WHERE id = ?').run(heir, m.activityId);
          if (designe) db.prepare('INSERT OR IGNORE INTO activity_managers (activityId, userId, addedBy, addedAt) VALUES (?, ?, ?, ?)').run(m.activityId, designe, null, now); // l'héritier devient aussi responsable d'activité
          if (heir && tableExists('management_act_docs')) require('./management').transferDoc(m.activityId, user.id, heir); // le document Management suit le propriétaire
        }
        return;
      }

      const stillReferenced =
        db.prepare('SELECT COUNT(*) AS n FROM time_entries WHERE activityId = ?').get(m.activityId).n > 0 ||
        db.prepare('SELECT COUNT(*) AS n FROM running_timers WHERE activityId = ?').get(m.activityId).n > 0;

      if (stillReferenced) {
        db.prepare('UPDATE activities SET active = 0, deletedAt = ?, ownerId = NULL WHERE id = ?').run(now, m.activityId);
      } else {
        // Les lignes du fil partent avec l'activité (cascade), y compris celles d'anciens membres : leurs fichiers sur disque
        // ne seraient plus joignables par personne. Effacés après la validation, comme les autres.
        if (tableExists('activity_message_files')) {
          db.prepare('SELECT f.storedName FROM activity_message_files f JOIN activity_messages m ON m.id = f.messageId WHERE m.activityId = ?')
            .all(m.activityId).forEach((r) => storedFiles.push(r.storedName));
        }
        db.prepare('DELETE FROM activities WHERE id = ?').run(m.activityId);
      }
    });

    // Filet de sécurité : une activité dont ce profil serait encore
    // propriétaire sans en être membre (cas qui ne devrait pas exister)
    // empêcherait la suppression de la ligne users (clé étrangère
    // activities.ownerId, sans cascade).
    db.prepare('UPDATE activities SET ownerId = NULL WHERE ownerId = ?').run(user.id);

    // ---- Sur-effacement corrigé le 9 septembre 2026 (voir server/db.js,
    // commentaires sur polls.authorId / sub_project_messages.userId, et
    // noesis-timetracker-conformite-loi25.md, section 6bis) ----
    //
    // sub_projects.createdBy, sub_project_sections.createdBy et
    // polls.authorId (scope 'subproject') utilisaient ON DELETE CASCADE sur
    // une clé de PATERNITÉ plutôt que de PROPRIÉTÉ COLLECTIVE : supprimer ce
    // compte emportait tout le contenu avec lui, y compris le travail des
    // AUTRES membres encore actifs sur l'activité. Corrigé en reproduisant
    // EXACTEMENT le mécanisme d'activities.ownerId ci-dessus : transfert de
    // paternité au membre restant le plus ancien de l'ACTIVITÉ qui héberge
    // le sous-projet, à ce point précis de la transaction (activity_members
    // de ce compte déjà supprimé plus haut, donc aucune exclusion à faire —
    // même raisonnement que la boucle sur les activités ci-dessus). S'il ne
    // reste personne sur l'activité, on ne fait rien ici : la cascade
    // existante s'applique, sans effet sur qui que ce soit d'autre.
    const oldestRemainingMemberOf = (activityId) =>
      db.prepare('SELECT userId FROM activity_members WHERE activityId = ? ORDER BY joinedAt ASC LIMIT 1').get(activityId);

    db.prepare('SELECT id, activityId FROM sub_projects WHERE createdBy = ?').all(user.id).forEach((sp) => {
      const next = oldestRemainingMemberOf(sp.activityId);
      if (next) db.prepare('UPDATE sub_projects SET createdBy = ? WHERE id = ?').run(next.userId, sp.id);
    });

    db.prepare(`
      SELECT sec.id, sp.activityId AS activityId
      FROM sub_project_sections sec
      JOIN sub_projects sp ON sp.id = sec.subProjectId
      WHERE sec.createdBy = ?
    `).all(user.id).forEach((sec) => {
      const next = oldestRemainingMemberOf(sec.activityId);
      if (next) db.prepare('UPDATE sub_project_sections SET createdBy = ? WHERE id = ?').run(next.userId, sec.id);
    });

    // Sondages 'subproject' SEULEMENT : un sondage 'profile' (page
    // personnelle) n'a pas de "membre restant" à qui transférer — décision
    // d'Emilien du 9 septembre 2026, section 6bis : celui-là est
    // volontairement laissé à ON DELETE SET NULL (server/db.js), le sondage
    // et les votes des autres survivent, l'auteur affiché devient "Compte
    // supprimé" (public/app.js).
    db.prepare(`
      SELECT p.id, sp.activityId AS activityId
      FROM polls p
      JOIN sub_projects sp ON sp.id = CAST(p.scopeId AS INTEGER)
      WHERE p.authorId = ? AND p.scope = 'subproject'
    `).all(user.id).forEach((p) => {
      const next = oldestRemainingMemberOf(p.activityId);
      if (next) db.prepare('UPDATE polls SET authorId = ? WHERE id = ?').run(next.userId, p.id);
    });

    // Clés d'idempotence de la capture hors ligne : pas de clé étrangère, effacées ici (Loi 25).
    db.prepare('DELETE FROM idempotency_keys WHERE userId = ?').run(user.id);
    // Tables personnelles SANS clé étrangère vers users (donc sans cascade) : effacées ici (Loi 25).
    // Liste tenue par test/privacy-tables-test.js, qui échoue si une table au userId est oubliée.
    PERSONAL_NO_FK.forEach(([table, col]) => {
      if (tableExists(table)) db.prepare('DELETE FROM ' + table + ' WHERE ' + col + ' = ?').run(user.id);
    });
    if (tableExists('improvement_notes')) db.prepare('DELETE FROM improvement_notes WHERE userId = ?').run(user.id); // suggestions « Aide et suggestions » (table créée par routes/feedback.js)
    if (tableExists('ai_usage_log')) db.prepare('DELETE FROM ai_usage_log WHERE userId LIKE ?').run(user.id + '#a%'); // dépenses IA par activité (clé utilisateur#aActivité, aibudget.keyFor)
    if (tableExists('activity_strategies')) db.prepare('UPDATE activity_strategies SET updatedBy = NULL WHERE updatedBy = ?').run(user.id);
    // Module « Horaire » (données du personnel, Loi 25) : cascade vers users, effacement explicite en plus (enfants d'abord).
    ['horaire_notes', 'horaire_event_type_ratios', 'horaire_event_types', 'horaire_inbound_threads', 'horaire_floor_counts', 'horaire_zones', 'horaire_covers', 'horaire_settings', 'horaire_assignments', 'horaire_schedules', 'horaire_rotation', 'horaire_needs', 'horaire_events', 'horaire_availabilities', 'horaire_timeoff', 'horaire_category_rules', 'horaire_employee_rules',
      'horaire_qualifications', 'horaire_positions', 'horaire_employees'].forEach((t) => {
      if (tableExists(t)) db.prepare('DELETE FROM ' + t + ' WHERE userId = ?').run(user.id);
    });
    ['management_docs', 'management_act_docs', 'management_pointages'].forEach((t) => { if (tableExists(t)) db.prepare('DELETE FROM ' + t + ' WHERE userId = ?').run(user.id); }); // module « Management » (personnel, Loi 25) : cascade + effacement explicite (pointages : ceux de l'employé ; ceux d'une activité transférée à l'héritier lui restent)
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  if (storedFiles.length) require('./discussionfiles').removeStored(storedFiles);
}

module.exports = { deleteAccountData, PERSONAL_NO_FK };
