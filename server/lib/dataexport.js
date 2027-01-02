// ===================== EXPORT DE MES DONNÉES PERSONNELLES =====================
// Ajouté le 7 septembre 2026 par la discussion "Paramètres — Export de mes
// données personnelles" (candidate n°1 de l'audit des sections manquantes du
// panneau Réglages, voir noesis-timetracker-parametres.md). La politique de
// confidentialité (noesis-timetracker-conformite-loi25.md, section 6, droit
// « Les emporter ») promet ce bouton depuis le 1er septembre 2026 ; vérifié
// sur pièce le 7 septembre qu'aucune route d'export n'existait nulle part
// dans le code avant ce chantier (ni server/, ni public/).
//
// Cadrage validé avec Emilien (AskUserQuestion, 7 septembre 2026) :
//  - Le bouton vit dans le panneau Réglages (#profileSettingsPanel), pas
//    dans l'onglet Profil comme le dit littéralement le texte légal actuel —
//    la politique de confidentialité doit être corrigée en conséquence par
//    la discussion Légal (signalé, pas fait ici : ce fichier n'a pas
//    autorité sur ce texte).
//  - Portée : identité, activités (dont on est membre), sessions
//    chronométrées, pièces jointes, messages/publications ÉCRITS PAR
//    L'UTILISATEUR, projets, sous-projets qu'il a créés (métadonnées, pas le
//    contenu produit par d'autres membres), tâches qu'il a lui-même cochées,
//    sondages qu'il a créés (comptes agrégés, jamais l'identité des
//    votants), votes qu'il a exprimés, liens (abonnements/invitations).
//  - EXCLU STRICTEMENT (règle d'Emilien, verbatim au cadrage précédent) :
//    tout ce qui appartient à un tiers — messages REÇUS d'un tiers dans une
//    activité ou un sous-projet partagé, tâches cochées par d'autres
//    membres, identité des autres votants d'un sondage, contenu d'un
//    sous-projet créé par quelqu'un d'autre.
//  - Pièces jointes : incluses telles quelles (base64, déjà le format de
//    stockage en base — voir note_attachments.dataUrl/
//    profile_post_attachments.dataUrl) DANS le JSON, décision explicite
//    d'Emilien plutôt qu'un mécanisme de téléchargement séparé.
//
// Décision prise ICI, à confirmer avec Emilien (non posée au cadrage) :
// l'adresse de flux calendrier (calendar_feed_tokens.token) est explicitement
// documentée comme devant être « traitée comme un mot de passe » (politique
// de confidentialité, section 4.3 et server/lib/calendarfeed.js) : un jeton
// PORTEUR, sans autre protection que sa longueur. L'inclure en clair dans un
// fichier JSON téléchargé — donc potentiellement stocké, envoyé par courriel,
// synchronisé dans un cloud personnel — recréerait exactement le risque que
// son stockage en clair en base (déjà un compromis assumé, voir
// calendarfeed.js) cherche à limiter. Ce fichier expose donc seulement l'ÉTAT
// de cet abonnement (activé ou non, dates), jamais le jeton lui-même — à
// confirmer avec Emilien, cette exception n'ayant pas été posée explicitement
// au cadrage.
//
// Décision prise ICI, même raisonnement : les abonnements aux notifications
// push (push_subscriptions.endpoint/p256dh/auth) ne sont pas exportés — ce
// sont des secrets techniques d'appareil, jamais du contenu personnel, et ils
// ne figurent pas dans l'énumération de la politique de confidentialité
// (section 2.2).
const db = require('../db');
// Ces modules créent/migrent au chargement des colonnes/tables lues ci-dessous.
require('./goals');
require('./taskrecurrence');
require('./connexions'); // crée les tables des connexions avant la lecture ci-dessous

function rows(sql, ...params) {
  return db.prepare(sql).all(...params);
}
function row(sql, ...params) {
  return db.prepare(sql).get(...params);
}

// Construit l'export complet d'un utilisateur. Ne fait aucune vérification
// d'authentification elle-même : c'est la responsabilité de l'appelant (voir
// GET /profile/export dans server/routes/profile.js, qui n'appelle jamais
// cette fonction qu'avec req.userId, jamais un id fourni par le client).
function buildUserExport(userId) {
  const user = row(
    `SELECT id, name, lastName, phone, email, color, theme, lang, shareProfile, avatar, createdAt,
            termsAcceptedAt, termsAcceptMethod, termsVersion, privacyVersion,
            marketingConsent, marketingConsentAt, marketingConsentVersion, directoryConsent,
            accountType, hideCompany, companyName, managerName,
            aiMode, aiNoticeAckAt, aiNoticeVersion
     FROM users WHERE id = ?`,
    userId
  );
  if (!user) return null;

  const activities = rows(
    `SELECT a.id, a.name, a.requiresNote, a.createdAt AS activityCreatedAt,
            (a.ownerId = ?) AS isOwner, m.color AS memberColor, m.joinedAt
     FROM activities a
     JOIN activity_members m ON m.activityId = a.id AND m.userId = ?
     ORDER BY a.createdAt`,
    userId, userId
  ).map((r) => ({ ...r, isOwner: !!r.isOwner }));

  const timeEntries = rows(
    `SELECT te.id, te.activityId, a.name AS activityName, te.note, te.startTime,
            te.endTime, te.durationSeconds, te.isoDate, te.dayOfWeek, te.goalCategory, te.subProjectId, te.mgTaskId
     FROM time_entries te
     LEFT JOIN activities a ON a.id = te.activityId
     WHERE te.userId = ?
     ORDER BY te.startTime`,
    userId
  );

  const runningTimer = row(
    `SELECT rt.activityId, a.name AS activityName, rt.startTime, rt.note, rt.subProjectId
     FROM running_timers rt
     LEFT JOIN activities a ON a.id = rt.activityId
     WHERE rt.userId = ?`,
    userId
  ) || null;

  const noteAttachments = rows(
    `SELECT id, timeEntryId, fileName, mimeType, sizeBytes, dataUrl, createdAt
     FROM note_attachments WHERE userId = ? ORDER BY createdAt`,
    userId
  );

  const profilePosts = rows(
    `SELECT id, body, createdAt FROM profile_posts WHERE userId = ? ORDER BY createdAt`,
    userId
  ).map((post) => ({
    ...post,
    attachments: rows(
      `SELECT id, fileName, mimeType, sizeBytes, dataUrl, createdAt
       FROM profile_post_attachments WHERE postId = ? ORDER BY createdAt`,
      post.id
    ),
  }));

  const profileProjects = rows(
    `SELECT id, name, description, seeking, externalLink, startDate, category, position, createdAt
     FROM profile_projects WHERE userId = ? ORDER BY position`,
    userId
  );

  // Messages d'une activité partagée : UNIQUEMENT ceux écrits par
  // l'utilisateur — jamais ceux reçus d'un autre membre (règle d'Emilien).
  const activityMessages = rows(
    `SELECT m.id, m.activityId, a.name AS activityName, m.body, m.createdAt
     FROM activity_messages m
     LEFT JOIN activities a ON a.id = m.activityId
     WHERE m.userId = ?
     ORDER BY m.createdAt`,
    userId
  );

  // Sous-projets CRÉÉS par l'utilisateur : métadonnées seulement (nom,
  // description, dates) — jamais les tâches/messages ajoutés par d'autres
  // membres depuis, qui appartiennent à ces membres-là.
  const subProjectsCreated = rows(
    `SELECT sp.id, sp.activityId, a.name AS activityName, sp.name, sp.description,
            sp.createdAt, sp.closesAt
     FROM sub_projects sp
     LEFT JOIN activities a ON a.id = sp.activityId
     WHERE sp.createdBy = ?
     ORDER BY sp.createdAt`,
    userId
  );

  const subProjectSectionsCreated = rows(
    `SELECT s.id, s.subProjectId, sp.name AS subProjectName, s.kind, s.title, s.createdAt
     FROM sub_project_sections s
     LEFT JOIN sub_projects sp ON sp.id = s.subProjectId
     WHERE s.createdBy = ?
     ORDER BY s.createdAt`,
    userId
  );

  // Tâches d'un sous-projet : uniquement celles que l'utilisateur a
  // lui-même cochées (doneBy) — jamais les autres tâches de la liste, qui
  // peuvent avoir été cochées par d'autres membres de l'activité.
  const subProjectItemsChecked = rows(
    `SELECT i.id, i.subProjectId, sp.name AS subProjectName, i.label, i.doneAt
     FROM sub_project_items i
     LEFT JOIN sub_projects sp ON sp.id = i.subProjectId
     WHERE i.doneBy = ?
     ORDER BY i.doneAt`,
    userId
  );

  // Fil de discussion d'un sous-projet : UNIQUEMENT les messages de
  // l'utilisateur, même règle que activityMessages ci-dessus.
  const subProjectMessages = rows(
    `SELECT m.id, m.subProjectId, sp.name AS subProjectName, m.body, m.createdAt
     FROM sub_project_messages m
     LEFT JOIN sub_projects sp ON sp.id = m.subProjectId
     WHERE m.userId = ?
     ORDER BY m.createdAt`,
    userId
  );

  const following = rows(
    `SELECT f.id, f.followeeId AS userId, u.name, u.lastName, f.status, f.createdAt, f.respondedAt
     FROM follows f JOIN users u ON u.id = f.followeeId
     WHERE f.followerId = ? ORDER BY f.createdAt`,
    userId
  );
  const followers = rows(
    `SELECT f.id, f.followerId AS userId, u.name, u.lastName, f.status, f.createdAt, f.respondedAt
     FROM follows f JOIN users u ON u.id = f.followerId
     WHERE f.followeeId = ? ORDER BY f.createdAt`,
    userId
  );

  const invitesSent = rows(
    `SELECT i.id, i.activityId, a.name AS activityName, i.toUserId,
            u.name AS toUserName, u.lastName AS toUserLastName, i.status, i.createdAt, i.respondedAt
     FROM activity_invites i
     LEFT JOIN activities a ON a.id = i.activityId
     JOIN users u ON u.id = i.toUserId
     WHERE i.fromUserId = ? ORDER BY i.createdAt`,
    userId
  );
  const invitesReceived = rows(
    `SELECT i.id, i.activityId, a.name AS activityName, i.fromUserId,
            u.name AS fromUserName, u.lastName AS fromUserLastName, i.status, i.createdAt, i.respondedAt
     FROM activity_invites i
     LEFT JOIN activities a ON a.id = i.activityId
     JOIN users u ON u.id = i.fromUserId
     WHERE i.toUserId = ? ORDER BY i.createdAt`,
    userId
  );

  // Sondages CRÉÉS par l'utilisateur : question + options + COMPTES agrégés
  // par option — jamais l'identité des votants, même quand le sondage n'est
  // pas anonyme et que l'auteur la voit normalement dans l'app (elle
  // appartient au votant, pas à l'auteur du sondage).
  const pollsCreated = rows(
    `SELECT id, scope, scopeId, question, multiChoice, anonymous, allowSuggestions,
            closesAt, closedAt, createdAt
     FROM polls WHERE authorId = ? ORDER BY createdAt`,
    userId
  ).map((poll) => ({
    ...poll,
    multiChoice: !!poll.multiChoice,
    anonymous: !!poll.anonymous,
    allowSuggestions: !!poll.allowSuggestions,
    options: rows(
      `SELECT o.id, o.label, o.position,
              (SELECT COUNT(*) FROM poll_votes v WHERE v.optionId = o.id) AS voteCount
       FROM poll_options o WHERE o.pollId = ? ORDER BY o.position`,
      poll.id
    ),
  }));

  // Votes EXPRIMÉS par l'utilisateur, sur n'importe quel sondage (y compris
  // ceux dont il n'est pas l'auteur) — c'est bien SON vote, donc sa donnée.
  const pollVotesCast = rows(
    `SELECT v.id, v.pollId, p.question, v.optionId, o.label AS optionLabel, v.votedAt
     FROM poll_votes v
     JOIN polls p ON p.id = v.pollId
     JOIN poll_options o ON o.id = v.optionId
     WHERE v.userId = ?
     ORDER BY v.votedAt`,
    userId
  );

  // Flux calendrier : ÉTAT uniquement (voir l'en-tête de ce fichier pour le
  // raisonnement) — jamais le jeton, qui doit être traité comme un mot de
  // passe.
  const calendarFeedRow = row(
    `SELECT createdAt, lastAccessAt FROM calendar_feed_tokens WHERE userId = ?`,
    userId
  );
  const calendarFeed = calendarFeedRow
    ? { enabled: true, createdAt: calendarFeedRow.createdAt, lastAccessAt: calendarFeedRow.lastAccessAt }
    : { enabled: false };

  // Calendrier externe (23 déc. 2026, Loi 25) : abonnements (nom de domaine et date seulement, jamais l'adresse : c'est souvent un lien privé,
  // traité comme un mot de passe), réglages d'importation et événements créés dans l'app. Connexion Apple/Google : fournisseur et date, jamais l'identifiant.
  const tableExists = (t) => !!row("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", t);
  const isoz = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v) ? v.replace(' ', 'T') + 'Z' : v);
  const hostOf = (u) => { try { return new URL(u).hostname; } catch (e) { return ''; } };
  const externalCalendar = (() => {
    let urls = [];
    try {
      const ext = require('./externalcalendar'), clear = new Map(ext.listUrls(userId).map((r) => [r.id, r.icsUrl]));
      urls = rows('SELECT id, createdAt FROM external_calendar_urls WHERE userId = ? ORDER BY id', userId)
        .map((r) => ({ id: r.id, host: hostOf(clear.get(r.id)), createdAt: isoz(r.createdAt) }));
    } catch (e) { /* module absent : rien à exporter */ }
    const settings = tableExists('external_calendar_settings') ? row('SELECT * FROM external_calendar_settings WHERE userId = ?', userId) : null;
    if (settings) delete settings.userId;
    const events = tableExists('user_events')
      ? rows('SELECT id, title, note, day, fromTime, toTime, allDay, activityId, poleKey, sectorKey, sectorLabel, createdAt FROM user_events WHERE userId = ? ORDER BY day, fromTime, id', userId)
        .map((e) => ({ id: e.id, title: e.title, note: e.note, day: e.day, from: e.fromTime, to: e.toTime, allDay: !!e.allDay, activityId: e.activityId, poleKey: e.poleKey, sectorKey: e.sectorKey, sectorLabel: e.sectorLabel, createdAt: isoz(e.createdAt) }))
      : [];
    return { subscriptions: urls, settings: settings || null, events };
  })();
  // Connexions à des services tiers (couche commune, 24 déc. 2026) : fournisseur, état, portées, dates de consentement et de connexion, journal. Jamais de jeton.
  const connexions = tableExists('connexions') ? {
    connections: rows('SELECT provider, status, scopes, accountLabel, consentAt, consentVersion, createdAt, lastSyncAt FROM connexions WHERE userId = ? ORDER BY id', userId),
    log: tableExists('connexions_log') ? rows('SELECT provider, at, kind, status, message, items FROM connexions_log WHERE userId = ? ORDER BY id', userId) : [],
  } : { connections: [], log: [] };
  const oauthLinks = tableExists('user_oauth') ? rows('SELECT provider, createdAt FROM user_oauth WHERE userId = ? ORDER BY createdAt', userId).map((r) => ({ provider: r.provider, createdAt: isoz(r.createdAt) })) : [];

  // ---- Autres données personnelles (ajout 20 oct. 2026, garde test/privacy-tables-test.js) ----
  // Tables créées par d'autres modules : lues seulement si elles existent.
  const has = (t) => !!row("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", t);
  const blocked = has('blocks') ? rows(
    `SELECT b.id, b.blockedId AS userId, u.name, u.lastName, b.createdAt
     FROM blocks b JOIN users u ON u.id = b.blockedId WHERE b.blockerId = ? ORDER BY b.createdAt`,
    userId
  ) : [];
  // Communautés (1er nov. 2026) : celles que la personne a créées, celles qu'elle a rejointes, et ses messages.
  const communitiesOut = has('communities') ? {
    created: rows('SELECT id, name, topic, sector, priceCents, createdAt FROM communities WHERE ownerId = ? ORDER BY id', userId),
    joined: rows(`SELECT c.id, c.name, m.joinedAt FROM community_members m JOIN communities c ON c.id = m.communityId
      WHERE m.userId = ? ORDER BY m.joinedAt`, userId),
  } : { created: [], joined: [] };
  const communityPostsOut = has('community_posts') ? rows(
    'SELECT id, communityId, body, createdAt FROM community_posts WHERE userId = ? ORDER BY id', userId) : [];
  // Réseau personnel privé (2 nov. 2026) : contacts, notes et liens saisis par la personne.
  const networkContactsOut = has('network_contacts') ? rows(
    'SELECT id, name, company, role, whereMet, city, workCity, interests, skills, strength, lastTouchAt, followUpAt, createdAt FROM network_contacts WHERE ownerId = ? ORDER BY id', userId) : [];
  const networkNotesOut = has('network_notes') ? rows(
    'SELECT id, contactId, body, createdAt FROM network_notes WHERE ownerId = ? ORDER BY id', userId) : [];
  const networkEdgesOut = has('network_edges') ? rows('SELECT a, b FROM network_edges WHERE ownerId = ? ORDER BY a, b', userId) : [];
  const clientProfileForm = has('client_profile_forms')
    ? row('SELECT answers, updatedAt FROM client_profile_forms WHERE userId = ?', userId) || null : null;
  const goalTimeCaps = has('goal_time_caps') ? rows(
    `SELECT c.activityId, a.name AS activityName, c.category, c.maxDayMinutes, c.maxWeekMinutes
     FROM goal_time_caps c JOIN activities a ON a.id = c.activityId WHERE c.userId = ?`,
    userId
  ) : [];
  const goalCapacityOverrides = has('goal_capacity_overrides') ? rows(
    `SELECT o.activityId, a.name AS activityName, o.category, o.weeklyMinutes, o.updatedAt
     FROM goal_capacity_overrides o JOIN activities a ON a.id = o.activityId WHERE o.userId = ?`,
    userId
  ) : [];
  // Objectifs de l'arbre (Loi 25) : titre, durée, dates, étapes, description, lien parent/enfant, objectifs refusés pour une fusion.
  const objectives = has('user_objectives') ? rows(
    `SELECT o.id, o.activityId, a.name AS activityName, o.title, o.amount, o.unit, o.startDate, o.endDate, o.periodWeeks, o.weekly,
            o.level, o.poleKey, o.categoryKey, o.parentId, o.parentRel, o.position, o.isMacro, o.stepsJson, o.taskIdsJson, o.metaJson, o.createdAt
     FROM user_objectives o LEFT JOIN activities a ON a.id = o.activityId WHERE o.userId = ? ORDER BY o.id`,
    userId
  ).map((o) => {
    const parse = (s, d) => { try { return JSON.parse(s); } catch (e) { return d; } };
    const { stepsJson, taskIdsJson, metaJson, ...rest } = o;
    const meta = parse(metaJson, {});
    return { ...rest, description: meta.description || null, periodes: parse(stepsJson, []), taskIds: parse(taskIdsJson, []), meta };
  }) : [];
  // Le passé n'est visible QUE par cet export (aucune interface d'archives) : TOUS les objectifs (réalisés et anciens abandonnés compris), état explicite, noms lisibles,
  // enfants, macros (activités / colonnes reliées), périodes dépliées. Format décrit dans docs/objectifs/export-objectifs.md.
  if (objectives.length) {
    let byId = {};
    try { require('./objectifs').liste(userId, 'tous', { liens: true }).forEach((x) => { byId[x.id] = x; }); } catch (e) { byId = {}; }
    const poleLabel = {}, sectLabel = {};
    const goalsLib = require('./goals');
    const labelsOf = (aid) => {
      if (poleLabel[aid]) return;
      poleLabel[aid] = {}; sectLabel[aid] = {};
      try { goalsLib.categoriesForActivity(aid).forEach((p) => { poleLabel[aid][p.key] = p.label; goalsLib.secteursForPole(aid, p.key).forEach((s) => { sectLabel[aid][p.key + '/' + s.key] = s.label; }); }); } catch (e) { /* noms illisibles : clés seules */ }
    };
    const kids = {}; objectives.forEach((o) => { if (o.parentId != null) (kids[o.parentId] = kids[o.parentId] || []).push(o.id); });
    objectives.forEach((o) => {
      const d = byId[o.id] || {};
      labelsOf(o.activityId);
      o.niveau = o.level || 'activite';
      o.poleName = o.poleKey ? (poleLabel[o.activityId][o.poleKey] || null) : null;
      o.categoryName = o.categoryKey ? (sectLabel[o.activityId][o.poleKey + '/' + o.categoryKey] || null) : null;
      const weeks = (Array.isArray(o.periodes) ? o.periodes : []).reduce((a, p) => a.concat((p && p.weeks) || []), []);
      const reached = d.status ? d.status === 'atteint' : (weeks.length > 0 && weeks.every((w) => w.done)); // repli si la ligne n'a pas pu être lue par liste()
      o.atteintLe = (o.meta && (o.meta.atteintConfirme || o.meta.atteintLe)) || null; // date d'atteinte (confirmée par la personne, sinon première lecture « atteint »)
      o.etat = (o.meta && o.meta.abandoned) ? 'abandonne' : (reached ? 'realise' : 'en_cours');
      o.isMacro = !!o.isMacro;
      o.enfants = kids[o.id] || [];
      if (o.isMacro) { o.macroActivities = d.macroActivities || []; o.macroColumns = d.macroColumns || []; o.childMacroIds = d.childMacroIds || []; }
    });
  }
  const graphModels = has('graph_modeles') ? rows('SELECT id, nom, donnees, createdAt, updatedAt FROM graph_modeles WHERE userId = ? ORDER BY createdAt', userId) : []; // modèles du graphique Position
  const variablesCatalogue = has('variables_catalogue') ? rows('SELECT id, domaine, nom, unite, createdAt FROM variables_catalogue WHERE userId = ? ORDER BY id', userId) : []; // catalogue de variables des modèles du graphique
  const mesVariables = has('mes_variables') ? rows('SELECT id, nom, unite, nature, origine, createdAt FROM mes_variables WHERE userId = ? ORDER BY id', userId) : [];
  const mesReleves = has('mes_releves') ? rows('SELECT variableId, date, valeur FROM mes_releves WHERE userId = ? ORDER BY variableId, date', userId) : [];
  const objectiveValues = has('objectif_valeurs') ? rows('SELECT v.objectifId, v.parametre, v.valeur, v.updatedAt FROM objectif_valeurs v WHERE v.userId = ? ORDER BY v.objectifId, v.parametre', userId) : []; // valeurs par paramètre (ex. Bénéfice), vue « dans le temps »
  const objectiveColumnOrder = has('objectifs_ordre') ? rows('SELECT level, scopeKey, orderJson, updatedAt FROM objectifs_ordre WHERE userId = ? ORDER BY level, scopeKey', userId).map((r) => { let order = []; try { order = JSON.parse(r.orderJson); } catch (e) { order = []; } return { level: r.level, scope: r.scopeKey, order, updatedAt: r.updatedAt }; }) : [];
  // Objectifs SUPPRIMÉS qui avaient au moins une tâche terminée (le suivi existe : il figure dans l'export) ; un objectif supprimé sans tâche terminée n'a aucune trace.
  const objectivesDeleted = has('objectifs_supprimes') ? rows('SELECT objectifId, title, activityId, activityName, createdOn, deletedOn, tasksDone FROM objectifs_supprimes WHERE userId = ? ORDER BY deletedOn, id', userId).map((r) => ({ ...r, etat: 'supprime', resume: 'supprimé le ' + r.deletedOn + (r.createdOn ? ', suivi depuis le ' + r.createdOn : '') })) : [];
  const objectiveRefusals = has('objectifs_refus') ? rows(
    'SELECT objectifId, candidateId, createdAt FROM objectifs_refus WHERE userId = ? ORDER BY objectifId, candidateId', userId) : [];
  const fusionAbsorptions = has('fusion_absorption') ? rows('SELECT level, absorbingActivityId, absorbingPoleKey, absorbingKey, absorbedActivityId, absorbedPoleKey, absorbedKey, fromDate, macroId, createdAt FROM fusion_absorption WHERE userId = ? ORDER BY fromDate, id', userId) : [];
  const dailySuggestionSettings = has('daily_suggestion_settings')
    ? row('SELECT declaredMinutes, updatedAt FROM daily_suggestion_settings WHERE userId = ?', userId) || null : null;
  // Abonnement payant : état et dates seulement, jamais les identifiants Stripe.
  const subscriptions = has('activity_subscriptions') ? rows(
    `SELECT s.activityId, a.name AS activityName, s.status, s.currentPeriodStart, s.currentPeriodEnd,
            s.createdAt, s.canceledAt
     FROM activity_subscriptions s LEFT JOIN activities a ON a.id = s.activityId WHERE s.userId = ?`,
    userId
  ) : [];
  // Module « Comptabilité » (entreprise, lot 1) : journal en partie double, verrouillages de mois ; aucune donnée de tiers hors nom de fournisseur saisi.
  const compta = has('compta_entries') ? {
    entries: rows('SELECT id, date, label, source, type, supplier, category, taxMode, tpsNo, tvqNo, taxNoMissing, receipt, linkId, dueDate, supplierRef, currency, rateMicro, foreignCents, revDate, revBy, revEntryId, createdAt, author FROM compta_entries WHERE userId = ? ORDER BY date, id', userId),
    lines: rows('SELECT l.entryId, l.account, l.debit, l.credit FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId WHERE e.userId = ? ORDER BY l.entryId, l.id', userId),
    locks: rows('SELECT month, locked, at, by FROM compta_lock_log WHERE userId = ? ORDER BY id', userId),
    // Facturation aux clients (lot 7) : mentions, fiches clients, factures et soumissions avec leurs lignes (le PDF est généré à la volée, jamais stocké).
    biz: has('compta_biz') ? rows('SELECT activityId, name, address, email, tpsNo, tvqNo FROM compta_biz WHERE userId = ?', userId) : [],
    clients: has('compta_clients') ? rows('SELECT id, activityId, name, address, email, taxNo, archived, createdAt FROM compta_clients WHERE userId = ? ORDER BY id', userId) : [],
    docs: has('compta_docs') ? rows('SELECT id, activityId, kind, clientId, number, status, date, dueDate, taxMode, notes, entryId, sourceId, invoiceId, currency, rateMicro, createdAt FROM compta_docs WHERE userId = ? ORDER BY id', userId) : [],
    docLines: has('compta_doc_lines') ? rows('SELECT l.docId, l.pos, l.description, l.qtyMilli, l.unitCents FROM compta_doc_lines l JOIN compta_docs d ON d.id = l.docId WHERE d.userId = ? ORDER BY l.docId, l.pos', userId) : [],
    creditNotes: has('compta_credit_notes') ? rows('SELECT id, activityId, invoiceId, number, year, seq, date, taxMode, subtotal, tps, tvq, total, status, entryId, createdAt FROM compta_credit_notes WHERE userId = ? ORDER BY id', userId) : [], // T09 : notes de crédit
    creditNoteLines: has('compta_credit_note_lines') ? rows('SELECT l.creditId, l.pos, l.invLine, l.description, l.qtyMilli, l.unitCents FROM compta_credit_note_lines l JOIN compta_credit_notes n ON n.id = l.creditId WHERE n.userId = ? ORDER BY l.creditId, l.pos', userId) : [],
    // Envoi par courriel (24 déc. 2026) : réglages (dont la signature saisie) et journal d'envoi (jamais le corps des messages).
    courrielReglages: has('compta_courriel_reglages') ? rows('SELECT activityId, fromEmail, fromName, replyTo, signature, bccSelf, provider FROM compta_courriel_reglages WHERE userId = ?', userId) : [],
    courrielJournal: has('compta_courriel_journal') ? rows('SELECT id, activityId, docId, kind, recipient, subject, provider, status, messageId, createdAt, detail, replaced FROM compta_courriel_journal WHERE userId = ? ORDER BY id', userId) : [],
    // Budget et prévisions (lot 9) : budget par catégorie et par mois, marques fixe / variable des charges (les prévisions sont calculées à la volée, jamais stockées).
    billedTime: has('compta_billed_time') ? rows('SELECT id, activityId, timeEntryId, docId, createdAt FROM compta_billed_time WHERE userId = ? ORDER BY id', userId) : [], // T12 : heures du chrono déjà facturées (lien entrée de temps -> brouillon/facture)
    recurrentes: has('compta_recurrentes') ? rows('SELECT id, activityId, clientId, lines, taxMode, day, freq, dow, month, active, lastPeriod, createdAt FROM compta_recurrentes WHERE userId = ? ORDER BY id', userId) : [],
    budgets: has('compta_budgets') ? rows('SELECT activityId, month, account, cents FROM compta_budgets WHERE userId = ? ORDER BY activityId, month, account', userId) : [],
    accounts: has('compta_accounts') ? rows('SELECT activityId, number, name, type, hidden, createdAt FROM compta_accounts WHERE userId = ? ORDER BY activityId, number', userId) : [], // plan comptable personnalisé (T02)
    bankLines: has('compta_bank_lines') ? rows('SELECT id, activityId, date, amount, label, fingerprint, status, entryId, importedAt FROM compta_bank_lines WHERE userId = ? ORDER BY activityId, id', userId) : [], // rapprochement bancaire (T06) : lignes normalisées, jamais le CSV brut
    recusAccord: has('compta_recus_accord') ? rows('SELECT acceptedAt, version FROM compta_recus_accord WHERE userId = ?', userId) : [], // accord Loi 25 de la lecture automatique des reçus (l'image d'un reçu part chez un tiers d'IA)
    closings: has('compta_closings') ? rows('SELECT id, activityId, year, entryId, result, closedAt, reopenedAt, reopenEntryId, status FROM compta_closings WHERE userId = ? ORDER BY activityId, year, id', userId) : [], // T13 : clôtures d'exercice
    assets: has('compta_assets') ? rows('SELECT id, activityId, name, acquiredOn, cost, residual, lifeMonths, entryId, status, createdAt FROM compta_assets WHERE userId = ? ORDER BY activityId, id', userId) : [], // T16 : registre des immobilisations
    depreciation: has('compta_depreciation') ? rows('SELECT d.id, d.assetId, d.month, d.amount, d.entryId FROM compta_depreciation d JOIN compta_assets a ON a.id = d.assetId WHERE a.userId = ? ORDER BY d.assetId, d.month', userId) : [], // T16 : dotations passées (une par bien et par mois)
    stockItems: has('compta_stock_items') ? rows('SELECT id, activityId, name, unit, createdAt FROM compta_stock_items WHERE userId = ? ORDER BY activityId, id', userId) : [], // T18 : articles en stock
    stockMoves: has('compta_stock_moves') ? rows('SELECT m.id, m.itemId, m.kind, m.date, m.qty, m.cost, m.entryId, m.purchaseId, m.status, m.createdAt FROM compta_stock_moves m JOIN compta_stock_items i ON i.id = m.itemId WHERE i.userId = ? ORDER BY m.itemId, m.id', userId) : [], // T18 : entrées, sorties et pertes (quantités en milli-unités, montants en cents)
    costMarks: has('compta_cost_marks') ? rows('SELECT activityId, account, kind FROM compta_cost_marks WHERE userId = ? ORDER BY activityId, account', userId) : [],
    // Justificatifs (factures importées) : fichiers tels que conservés, en base64.
    receipts: has('compta_receipts') ? rows('SELECT id, activityId, entryId, fileName, mimeType, size, createdAt, data FROM compta_receipts WHERE userId = ? ORDER BY entryId, id', userId).map((r) => ({ id: r.id, activityId: r.activityId, entryId: r.entryId, fileName: r.fileName, mimeType: r.mimeType, size: r.size, createdAt: r.createdAt, dataBase64: Buffer.from(r.data).toString('base64') })) : [],
    docFiles: has('compta_doc_files') ? rows('SELECT id, activityId, docId, fileName, mimeType, size, createdAt, data FROM compta_doc_files WHERE userId = ? ORDER BY docId', userId).map((r) => ({ id: r.id, activityId: r.activityId, docId: r.docId, fileName: r.fileName, mimeType: r.mimeType, size: r.size, createdAt: r.createdAt, dataBase64: Buffer.from(r.data).toString('base64') })) : [], // T15 : pièces jointes des factures et soumissions (un fichier par document)
    acces: has('compta_viewers') ? { donnes: db.prepare('SELECT v.id, v.activityId, u.name AS viewer, v.createdAt, v.revokedAt FROM compta_viewers v JOIN users u ON u.id = v.viewerUserId WHERE v.ownerId = ? ORDER BY v.id').all(userId), recus: db.prepare('SELECT v.id, v.activityId, u.name AS owner, v.createdAt, v.revokedAt FROM compta_viewers v JOIN users u ON u.id = v.ownerId WHERE v.viewerUserId = ? ORDER BY v.id').all(userId) } : { donnes: [], recus: [] }, // T07 : accès comptable donnés (pseudo de l'invité) et reçus (pseudo du propriétaire), jamais les données comptables de l'autre compte
  } : null;
  // Volet Capital, pages Patrimoine : comptes et actifs saisis ou importés, partages donnés (personne, niveau, comptes, date du consentement).
  const patrimoine = has('patrimoine_accounts') ? {
    accounts: rows('SELECT id, name, kind, qty, valueCents, source, createdAt, sector, place, purchaseCents, purchasedAt, valueUpdatedAt, note FROM patrimoine_accounts WHERE userId = ? ORDER BY id', userId),
    shares: rows('SELECT s.id, u.name AS person, s.level, s.consentAt, s.autoKinds FROM patrimoine_shares s JOIN users u ON u.id = s.toUserId WHERE s.ownerId = ? ORDER BY s.id', userId),
    shareAccounts: rows('SELECT x.shareId, x.accountId, x.level FROM patrimoine_share_accounts x JOIN patrimoine_shares s ON s.id = x.shareId WHERE s.ownerId = ? ORDER BY x.shareId, x.accountId', userId),
    debts: has('patrimoine_debts') ? rows('SELECT id, name, kind, balanceCents, valueUpdatedAt, note, createdAt FROM patrimoine_debts WHERE userId = ? ORDER BY id', userId) : [], // lot 4 : dettes (personnelles, jamais partagées)
    networthPoints: has('patrimoine_networth_points') ? rows('SELECT date, assetsCents, debtsCents, netCents FROM patrimoine_networth_points WHERE userId = ? ORDER BY date', userId) : [], // lot 4 : valeur nette dans le temps
  } : null;
  // Module « Trade » (Trade 2) : positions, achats et prix du compte (cents, CAD). Les autres investissements sont déjà dans « patrimoine ».
  const trade2 = has('trade2_positions') ? {
    positions: rows('SELECT id, symbol, name, sector, country, accountType, currency, originCurrency, source, createdAt FROM trade2_positions WHERE userId = ? ORDER BY id', userId),
    purchases: rows('SELECT u.id, u.positionId, u.date, u.quantity, u.priceCents, u.source FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE p.userId = ? ORDER BY u.positionId, u.date, u.id', userId),
    prices: rows('SELECT symbol, date, priceCents, source FROM trade2_prices WHERE userId = ? ORDER BY symbol, date', userId),
    syncLog: has('trade2_sync_log') ? rows('SELECT at, kind, status, message, itemsCount FROM trade2_sync_log WHERE userId = ? ORDER BY id', userId) : [],
    // Experts (lot 3) : préférence, partage expert (jamais le code ni son empreinte), abonnés et experts suivis (nom d'affichage, consentement daté).
    prefs: has('trade2_prefs') ? rows('SELECT compareEnabled, autoSync, autoSyncDate, updatedAt FROM trade2_prefs WHERE userId = ?', userId) : [],
    snapshots: has('trade2_snapshots') ? rows('SELECT date, othersCents FROM trade2_snapshots WHERE userId = ? ORDER BY date', userId) : [], // lot 8a : historique des autres investissements (cents)
    // Dividendes et frais payés (cents ; montant d'origine, devise, montant converti en CAD et taux de la date). Jamais l'identifiant externe du courtier.
    dividends: has('trade2_dividends') ? rows('SELECT id, payDate, symbol, amountCents, currency, cadCents, fxRate, status, source, accountType, createdAt FROM trade2_dividends WHERE userId = ? ORDER BY payDate, id', userId) : [],
    projection: has('trade2_projection') ? rows('SELECT returnPct, monthlyCents, years, updatedAt FROM trade2_projection WHERE userId = ?', userId) : [], // lot 14 : hypothèses saisies par l'utilisateur
    targets: has('trade2_targets') ? rows('SELECT view, label, pctHundredths, updatedAt FROM trade2_targets WHERE userId = ? ORDER BY view, norm', userId) : [], // lot 14 : cibles saisies (centièmes de pour cent)
    fees: has('trade2_fees') ? rows('SELECT id, feeDate, amountCents, currency, cadCents, fxRate, category, source, accountType, createdAt FROM trade2_fees WHERE userId = ? ORDER BY feeDate, id', userId) : [],
    expert: has('trade2_experts') ? rows('SELECT displayName, mode, createdAt, hiddenSymbols, hiddenSectors, showAmounts, delayHours, exposureAckAt, exposureAckVersion FROM trade2_experts WHERE userId = ?', userId) : [],
    expertFollowers: has('trade2_follows') ? rows('SELECT f.status, f.consentAt, f.followerConsentAt, f.createdAt, u.name AS person FROM trade2_follows f JOIN users u ON u.id = f.followerId WHERE f.expertId = ? ORDER BY f.id', userId) : [],
    expertsFollowed: has('trade2_follows') ? rows('SELECT f.status, f.consentAt, f.followerConsentAt, f.createdAt, e.displayName FROM trade2_follows f JOIN trade2_experts e ON e.userId = f.expertId WHERE f.followerId = ? ORDER BY f.id', userId) : [],
    brokerConnected: has('trade2_broker_tokens') ? !!db.prepare('SELECT 1 FROM trade2_broker_tokens WHERE userId = ?').get(userId) : false, // le jeton chiffré n'est jamais exporté
  } : null;
  // Capitale, lot 1 : paramétrage de paie par activité et montants des quarts (en centimes).
  const capitale = has('capitale_activities') ? {
    activities: rows('SELECT activityId, enabled, hourlyCents, tipsOn, tipMode, extraOn, currency, sinceDate, updatedAt FROM capitale_activities WHERE userId = ? ORDER BY activityId', userId),
    shifts: rows('SELECT timeEntryId, activityId, hourlyCents, wageManualCents, wageCents, tipMode, tipInputCents, tipCents, extraCents, currency, status, paidCents, createdAt, updatedAt FROM capitale_shifts WHERE userId = ? ORDER BY timeEntryId', userId),
    paie: rows('SELECT activityId, mode, every, unit, firstDate, per, days, month, dates, doneThrough, updatedAt FROM capitale_paie WHERE userId = ? ORDER BY activityId', userId), // lot 3 : fréquence de paie
    payouts: rows('SELECT id, activityId, payDate, prevDate, periodFrom, periodTo, currency, status, wageCents, tipCents, extraCents, grossCents, deductions, confirmedAt, createdAt FROM capitale_payouts WHERE userId = ? ORDER BY id', userId),
    salarie: has('capitale_salarie') ? rows('SELECT activityId, retenues, overtimeMin, overtimeMult, vacationBp, updatedAt FROM capitale_salarie WHERE userId = ? ORDER BY activityId', userId) : [], // lot 6 : retenues, heures supplémentaires, congés payés
    banqueHeures: has('capitale_banque_heures') ? rows('SELECT activityId, date, minutes, note, createdAt FROM capitale_banque_heures WHERE userId = ? ORDER BY id', userId) : [], // lot 6 : banque d'heures
    payoutLines: rows('SELECT payoutId, kind, dest, amountCents, units FROM capitale_payout_lines WHERE userId = ? ORDER BY id', userId), // répartition validée de chaque paie
    versements: has('capitale_versements') ? rows('SELECT id, activityId, entryId, date, form, cents, currency, note, status, cancelled, lines, confirmedAt, createdAt FROM capitale_versements WHERE userId = ? ORDER BY id', userId) : [], // lot 8 : versements à soi d'un Projet (revenu provisoire puis réparti)
    prefs: has('capitale_prefs') ? rows('SELECT revenueVisible, hoursRounding, period, shiftDef, tipsEnabled, capitaleActivityId, tradeActivityId, color, updatedAt FROM capitale_prefs WHERE userId = ?', userId) : [], // lot 5 : réglages globaux
  } : null;
  // Module « Management » : un document JSON par activité (personnel, tâches, objectifs, journal), tel que stocké ; l'ancien document du compte (activityId null) tant qu'il n'a pas été repris.
  const mgmtParse = (r) => { let doc = null; try { doc = JSON.parse(r.doc); } catch (e) { doc = null; } return { activityId: r.activityId == null ? null : r.activityId, version: r.version, updatedAt: r.updatedAt, doc }; };
  const management = has('management_act_docs') || has('management_docs')
    ? [].concat(has('management_act_docs') ? rows('SELECT activityId, doc, version, updatedAt FROM management_act_docs WHERE userId = ? ORDER BY activityId', userId) : [], has('management_docs') ? rows('SELECT NULL AS activityId, doc, version, updatedAt FROM management_docs WHERE userId = ?', userId) : []).map(mgmtParse)
    : [];
  // Employé relié à une fiche Management par un lien d'invitation : SA fiche seulement (jamais le reste du document de l'employeur).
  const managementFiche = has('management_act_docs') ? rows('SELECT d.activityId, d.doc FROM management_act_docs d JOIN activity_members m ON m.activityId = d.activityId AND m.userId = ? WHERE d.userId != ?', userId, userId)
    .map((r) => { let doc = null; try { doc = JSON.parse(r.doc); } catch (e) { doc = null; } const f = doc && Array.isArray(doc.P) ? doc.P.find((x) => x && x.uid === userId) : null; return f ? { activityId: r.activityId, fiche: f, incidents: (Array.isArray(doc.INC) ? doc.INC : []).filter((x) => x && x.who === f.id).map((x) => ({ txt: x.txt, at: x.at, st: x.st, tk: x.tk })), conges: (Array.isArray(doc.CONG) ? doc.CONG : []).filter((x) => x && x.p === f.id).map((x) => ({ from: x.from, to: x.to, why: x.why, st: x.st, at: x.at, dAt: x.dAt, dwhy: x.dwhy })), notes: Object.keys(doc.NOTES || {}).reduce((o, k) => o.concat((Array.isArray(doc.NOTES[k]) ? doc.NOTES[k] : []).filter((x) => x && x.who === f.id).map((x) => ({ tk: k, txt: x.txt, at: x.at }))), []) } : null; }).filter(Boolean) : [];
  // Pointage Arrivée/Départ (Team) : les pointages de l'employé (userId) et ceux des activités dont le compte est propriétaire (Direction), avec l'historique des corrections.
  const managementPointages = has('management_pointages') ? rows('SELECT id, activityId, personId, userId, day, inAt, outAt, fixes FROM management_pointages WHERE userId = ? OR ownerId = ? ORDER BY inAt', userId, userId).map((r) => { let fixes = []; try { fixes = JSON.parse(r.fixes); } catch (e) { fixes = []; } return Object.assign({}, r, { fixes }); }) : [];
  // Module « Horaire » (données du personnel saisies par le gestionnaire, Loi 25) : réglages durables seulement. Horaire généré, quarts,
  // rotation, disponibilités, congés et couverts ne sont jamais stockés (mémoire seule, server/lib/horaire-ephemere.js) ni exportés.
  const horaire = has('horaire_employees') ? {
    employees: rows('SELECT id, name, maxWeekMinutes, active, dayforceId, wantShiftsMin, wantShiftsMax, wantShiftsTarget, wantHoursMin, wantHoursTarget, wantHoursMax, sortOrder, constraintNote, noDouble, restAfterShift, createdAt FROM horaire_employees WHERE userId = ? ORDER BY id', userId),
    positions: rows('SELECT id, name, fillOrder, dayforceCode, openTableCovers, createdAt FROM horaire_positions WHERE userId = ? ORDER BY fillOrder, id', userId),
    dayforceLocation: (rows('SELECT horaireDayforceLocation AS v FROM users WHERE id = ?', userId)[0] || {}).v || null,
    settings: has('horaire_settings') ? (rows('SELECT configured, setupStep, eventsSource, eventsNoticeDays, eventsStaffRule, dataInCanada, dayforceTemplateName, dayforceTemplate, importPrompt, entryPrompt, eventsPrompt, groupMin, inboundLastAt, updatedAt FROM horaire_settings WHERE userId = ?', userId)[0] || null) : null,
    qualifications: rows('SELECT employeeId, positionId, rank FROM horaire_qualifications WHERE userId = ?', userId),
    events: rows('SELECT id, day, label, service, extra, positionId, covers, zoneId, zoneRead, sourceKey, status, typeId, typeIds, clients, price, floorIds FROM horaire_events WHERE userId = ? ORDER BY day', userId),
    notes: has('horaire_notes') ? rows('SELECT id, text, createdAt FROM horaire_notes WHERE userId = ? ORDER BY id', userId) : [],
    zones: has('horaire_zones') ? rows('SELECT id, name, morning, evening, createdAt FROM horaire_zones WHERE userId = ? ORDER BY id', userId) : [],
    eventTypes: has('horaire_event_types') ? rows('SELECT id, name, family, priceMin, createdAt FROM horaire_event_types WHERE userId = ? ORDER BY id', userId) : [],
    eventTypeRatios: has('horaire_event_type_ratios') ? rows('SELECT typeId, positionId, perClients, perDollars, perClientsHigh, unit FROM horaire_event_type_ratios WHERE userId = ? ORDER BY typeId, positionId', userId) : [],
    inboundThreads: has('horaire_inbound_threads') ? rows('SELECT id, eventId, refused, fields, lastAt, createdAt FROM horaire_inbound_threads WHERE userId = ? ORDER BY id', userId) : [],
    floorCounts: has('horaire_floor_counts') ? rows('SELECT floorId, positionId, weekday, service, count FROM horaire_floor_counts WHERE userId = ? ORDER BY floorId, positionId, weekday, service', userId) : [],
    needs: rows('SELECT id, positionId, weekday, eventId, start, end, count FROM horaire_needs WHERE userId = ? ORDER BY id', userId),
    employeeRules: has('horaire_employee_rules') ? rows('SELECT employeeId, rule, text, createdAt FROM horaire_employee_rules WHERE userId = ? ORDER BY employeeId, id', userId) : [],
    categoryRules: has('horaire_category_rules') ? rows('SELECT rank, rule FROM horaire_category_rules WHERE userId = ? ORDER BY rank, rule', userId) : [],
  } : null;

  // ---- Objectifs et tâches (ajout 10 oct. 2026, décision d'Emilien) ----
  // Périmètre « à moi » : activités dont il est propriétaire ou seul membre
  // (le plan lui appartient) ; dans une activité partagée dont il n'est pas
  // propriétaire, seulement ce qui lui est assigné. Jamais le contenu assigné
  // à un autre membre. Les tâches (sub_project_items) n'ont pas de créateur
  // en base : « créée par moi » = assignée à moi, ou non assignée dans une
  // activité à moi.
  const ownScope = `(a.ownerId = ? OR (SELECT COUNT(*) FROM activity_members x WHERE x.activityId = a.id) = 1)`;
  const mineActivityIds = rows(
    `SELECT a.id FROM activities a
     JOIN activity_members m ON m.activityId = a.id AND m.userId = ?
     WHERE ${ownScope}`,
    userId, userId
  ).map((r) => r.id);
  const inMine = mineActivityIds.length ? mineActivityIds.join(',') : 'NULL';

  const goalWeekly = rows(
    `SELECT w.id, w.periodId, p.activityId, a.name AS activityName, p.category, p.periodNumber,
            w.weekIndex, w.text, w.estimateMinutes, w.status, w.assignedUserId,
            w.carriedOverFromId, w.carriedToId, w.createdAt
     FROM goal_weekly w
     JOIN goal_periods p ON p.id = w.periodId
     JOIN activities a ON a.id = p.activityId
     WHERE w.assignedUserId = ?
        OR (w.assignedUserId IS NULL AND p.activityId IN (${inMine}))
     ORDER BY p.activityId, p.category, p.periodNumber, w.weekIndex`,
    userId
  ).map((r) => ({ ...r, assignedUserId: r.assignedUserId ? userId : null }));

  const goalPeriods = rows(
    `SELECT p.id, p.activityId, a.name AS activityName, p.category, p.periodNumber, p.cycleIndex,
            p.periodIndexInCycle, p.startDate, p.endDate, p.mainGoalText,
            p.mainGoalEstimateMinutes, p.mainGoalStatus, p.createdAt
     FROM goal_periods p
     JOIN activities a ON a.id = p.activityId
     WHERE p.activityId IN (${inMine})
        OR p.id IN (SELECT periodId FROM goal_period_assignees WHERE userId = ?)
        OR p.id IN (SELECT w.periodId FROM goal_weekly w WHERE w.assignedUserId = ?)
     ORDER BY p.activityId, p.category, p.periodNumber`,
    userId, userId
  );

  const goalYearGoals = rows(
    `SELECT g.activityId, a.name AS activityName, g.category, g.year, g.text, g.updatedAt
     FROM goal_year_goals g JOIN activities a ON a.id = g.activityId
     WHERE g.activityId IN (${inMine})
     ORDER BY g.activityId, g.category, g.year`
  );

  // Pôles/secteurs (activity_goal_categories) des activités dont il est membre.
  const goalCategories = rows(
    `SELECT c.activityId, a.name AS activityName, c.key, c.label, c.color, c.position,
            c.fromYear, c.removedYear, c.createdAt, c.removedAt
     FROM activity_goal_categories c
     JOIN activities a ON a.id = c.activityId
     JOIN activity_members m ON m.activityId = a.id AND m.userId = ?
     ORDER BY c.activityId, c.position`,
    userId
  );

  const tasks = rows(
    `SELECT i.id, i.subProjectId, sp.activityId, a.name AS activityName,
            sp.goalCategory AS category,
            (SELECT c.label FROM activity_goal_categories c
              WHERE c.activityId = sp.activityId AND c.key = sp.goalCategory) AS categoryLabel,
            sec.title AS sectionTitle, i.label, i.done, i.doneAt, i.doneBy,
            i.dueDate, i.plannedUserId, i.goalWeeklyId, i.recurEvery, i.recurUnit, i.createdAt
     FROM sub_project_items i
     JOIN sub_projects sp ON sp.id = i.subProjectId
     JOIN activities a ON a.id = sp.activityId
     LEFT JOIN sub_project_sections sec ON sec.id = i.sectionId
     WHERE i.plannedUserId = ?
        OR (i.plannedUserId IS NULL AND sp.activityId IN (${inMine}))
     ORDER BY sp.activityId, i.createdAt`,
    userId
  ).map((r) => ({
    ...r,
    done: !!r.done,
    doneBy: r.doneBy ? (r.doneBy === userId ? userId : null) : null,
    plannedUserId: r.plannedUserId ? userId : null,
  }));

  return {
    exportVersion: 2,
    generatedAt: new Date().toISOString(),
    user,
    activities,
    timeEntries,
    runningTimer,
    noteAttachments,
    profilePosts,
    profileProjects,
    activityMessages,
    subProjectsCreated,
    subProjectSectionsCreated,
    subProjectItemsChecked,
    subProjectMessages,
    follows: { following, followers },
    activityInvites: { sent: invitesSent, received: invitesReceived },
    pollsCreated,
    pollVotesCast,
    calendarFeed,
    externalCalendar,
    oauthLinks,
    connexions,
    goalPeriods,
    goalWeekly,
    goalYearGoals,
    goalCategories,
    tasks,
    blockedUsers: blocked,
    communities: communitiesOut,
    communityPosts: communityPostsOut,
    networkContacts: networkContactsOut,
    networkNotes: networkNotesOut,
    networkEdges: networkEdgesOut,
    clientProfileForm,
    goalTimeCaps,
    goalCapacityOverrides,
    objectives,
    objectiveValues,
    graphModels,
    variablesCatalogue,
    mesVariables,
    mesReleves,
    objectiveRefusals,
    objectivesDeleted,
    fusionAbsorptions,
    objectiveColumnOrder,
    dailySuggestionSettings,
    subscriptions,
    horaire,
    compta,
    patrimoine,
    trade2,
    capitale,
    management,
    managementFiche,
    managementPointages,
  };
}

module.exports = { buildUserExport };
