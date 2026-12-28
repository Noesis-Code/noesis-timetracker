// Copie À SENS UNIQUE production → staging, pour UN SEUL compte (celui d'Émilien), depuis une sauvegarde de la
// production (base SQLite déjà déchiffrée, ouverte en lecture seule). STAGING SEULEMENT (garde `assertStaging`).
// Doc : docs/produit/copie-prod-vers-staging.md.
//
// Règles (décidées par Émilien, 23 déc. 2026) :
//  1. toutes les données du compte prod → staging, puis chaque nuit les ajouts/modifications de la prod ;
//  2. rien ne remonte vers la prod (la base source est ouverte en lecture seule, jamais écrite) ;
//  3. conflit (même enregistrement des deux côtés) : LA PRODUCTION GAGNE ; une suppression en prod supprime la copie
//     dans staging (suivi dans la table `prod_copy_ledger` : seuls les enregistrements DÉJÀ copiés peuvent être
//     supprimés) ; les enregistrements créés seulement sur staging sont GARDÉS (constante KEEP_STAGING_ONLY) ;
//  4. sécurité : aucun jeton/identifiant externe, aucun autre compte, aucun envoi sortant (listes EXCLUDED_*,
//     colonnes secrètes remises à NULL, voir docs) ;
//  5. identifiants entiers (activités, tâches, séquences…) : ceux de la prod sont décalés de ID_OFFSET pour ne
//     JAMAIS entrer en collision avec les lignes propres à staging (autres comptes fictifs compris) ; le compteur
//     d'auto-incrément de staging saute au-delà de la plage réservée à la prod.

// ---- Constantes modifiables --------------------------------------------------------------------------------------
// true  = les enregistrements créés seulement sur staging (jamais copiés depuis la prod) sont gardés ;
// false = tout enregistrement staging du compte absent de la prod est supprimé (miroir strict).
const KEEP_STAGING_ONLY = true;
const ID_OFFSET = 1000000000; // plage réservée aux identifiants copiés de la prod : [1e9, 2e9)
const ID_BUMP = 2000000000; // les nouveaux identifiants créés sur staging démarrent au-delà

// ---- Tables jamais copiées (raison à droite) ----------------------------------------------------------------------
const EXCLUDED_TABLES = {
  users: 'le compte staging garde son identité, son NIP, son courriel et son abonnement (seuls couleur/thème/langue sont repris)',
  password_resets: 'secret d\'authentification',
  email_codes: 'secret d\'authentification',
  sms_codes: 'secret d\'authentification',
  user_passkeys: 'identifiant d\'authentification',
  passkey_challenges: 'secret d\'authentification',
  user_oauth: 'jeton de connexion externe (Google, etc.)',
  ai_tokens: 'jeton du connecteur IA',
  ai_token_notifs: 'jeton du connecteur IA',
  ai_user_keys: 'clé d\'IA personnelle',
  calendar_feed_tokens: 'jeton du calendrier exporté',
  idempotency_keys: 'technique (clés de requêtes)',
  push_subscriptions: 'envoi de notifications push à de vrais appareils',
  activity_invites: 'invitations envoyées à d\'autres comptes',
  follows: 'liens avec d\'autres comptes',
  blocks: 'liens avec d\'autres comptes',
  parental_consent_requests: 'courriel à un tuteur',
  stripe_webhook_events: 'Stripe',
  activity_subscriptions: 'abonnements/Stripe',
  activity_billing_cycles: 'abonnements/Stripe',
  activity_offre1: 'abonnement/Stripe',
  offer1_grants: 'abonnement/Stripe',
  plan_activation_attempts: 'abonnement',
  inactive_account_log: 'courriels de comptes inactifs',
  inactive_account_runs: 'courriels de comptes inactifs',
  communities: 'communauté / partage sortant',
  community_members: 'communauté / partage sortant',
  community_posts: 'communauté / partage sortant',
  announcements: 'annonces globales',
  announcement_seen: 'annonces globales',
  polls: 'sondages partagés',
  poll_options: 'sondages partagés',
  poll_votes: 'sondages partagés',
  profile_posts: 'publications visibles par d\'autres comptes',
  profile_post_attachments: 'publications visibles par d\'autres comptes',
  profile_projects: 'profil public',
  activity_messages: 'messages d\'autres comptes',
  activity_message_reads: 'messages d\'autres comptes',
  activity_message_files: 'messages d\'autres comptes',
  message_reports: 'signalements',
  category_shares: 'partages avec d\'autres comptes',
  category_share_refusals: 'partages avec d\'autres comptes',
  patrimoine_accounts: 'connexion bancaire',
  patrimoine_share_accounts: 'connexion bancaire / partage',
  patrimoine_shares: 'partage avec d\'autres comptes',
  patrimoine_debts: 'données financières personnelles (dettes), jamais copiées de la prod',
  patrimoine_networth_points: 'données financières personnelles (valeur nette), jamais copiées de la prod',
  sub_project_due_reminders: 'rappels (aucun rappel sur staging)',
  goal_period_due_reminders: 'rappels (aucun rappel sur staging)',
  ai_alerts_sent: 'courriels d\'alerte',
  ai_call_log: 'compteurs de coût d\'IA de la prod',
  ai_usage_log: 'compteurs de coût d\'IA de la prod',
  ai_free_cost: 'compteurs de coût d\'IA de la prod',
  ai_write_log: 'journal du connecteur IA',
  ai_budget: 'compteurs de coût d\'IA de la prod',
  sqlite_sequence: 'technique',
  migration_flags: 'technique (marqueurs de migration de CHAQUE base)',
  horaire_migrations: 'technique',
};
// Préfixes de familles entières exclues.
const EXCLUDED_PREFIXES = {
  horaire_: 'module Horaire (noms d\'employés, courriels reçus) : déjà vidé des sauvegardes (Loi 25)',
  drive_: 'surveillance Google Drive',
  external_calendar_: 'calendrier externe',
  rdv_: 'rendez-vous (courriels automatiques à des tiers)',
  trade2_: 'Trade Tracker (mis de côté ; jetons de courtiers)',
  trade_: 'Trade Tracker (mis de côté)',
  stripe_: 'Stripe',
};
function exclusionReason(table) {
  if (EXCLUDED_TABLES[table]) return EXCLUDED_TABLES[table];
  for (const p of Object.keys(EXCLUDED_PREFIXES)) if (table.startsWith(p)) return EXCLUDED_PREFIXES[p];
  return null;
}

// Colonnes dont le nom indique un secret / lien externe : remises à NULL dans les tables copiées (si la colonne est
// NOT NULL, la table entière est ignorée plutôt que de copier le secret).
const SECRET_COL = /token|secret|password|passwd|hash|stripe|webhook|oauth|refresh|apikey|api_key|credential|iban|sharetoken|inboundtoken|guardianemail/i;
// Colonnes qui désignent un compte.
const USER_COL = /^(userid|ownerid|authorid|createdby|updatedby|doneby|planneduserid|assigneduserid|fromuserid|touserid|followerid|followeeid|blockerid|blockedid|memberid|responsableid|managerid|invitedby|plannedby)$/i;
// Colonnes *Id vers une table à identifiant entier (si aucune clé étrangère n'est déclarée).
const REF_HINTS = {
  activityId: 'activities', subProjectId: 'sub_projects', periodId: 'goal_periods', timeEntryId: 'time_entries',
  sectionId: 'sub_project_sections', goalWeeklyId: 'goal_weekly', taskItemId: 'sub_project_items', itemId: 'sub_project_items',
  payoutId: 'capitale_payouts', contactId: 'network_contacts', taskId: 'sub_project_items', clientId: 'compta_clients',
};
const SELF_REFS = { carriedOverFromId: 1, carriedToId: 1 };

function assertStaging(env = process.env) {
  if (env.RAILWAY_ENVIRONMENT_NAME !== 'staging') {
    throw new Error('REFUS : la copie prod → staging ne tourne que sur staging (RAILWAY_ENVIRONMENT_NAME doit valoir « staging »).');
  }
}

const q = (n) => '"' + String(n).replace(/"/g, '""') + '"';
const listTables = (db) => db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();

function tableMeta(db, name, sql) {
  const cols = db.prepare('PRAGMA table_info(' + q(name) + ')').all();
  const fks = {};
  for (const f of db.prepare('PRAGMA foreign_key_list(' + q(name) + ')').all()) fks[f.from] = f.table;
  const pk = cols.filter((c) => c.pk).sort((a, b) => a.pk - b.pk).map((c) => c.name);
  const idCol = pk.length === 1 && /^integer$/i.test((cols.find((c) => c.name === pk[0]) || {}).type || '') ? pk[0] : null;
  const userCols = [], refCols = {};
  for (const c of cols) {
    if (USER_COL.test(c.name) || fks[c.name] === 'users') { userCols.push(c.name); continue; }
    const parent = fks[c.name] || REF_HINTS[c.name] || (SELF_REFS[c.name] ? name : null);
    if (parent && parent !== 'users') refCols[c.name] = parent;
  }
  return { name, cols: cols.map((c) => c.name), notNull: Object.fromEntries(cols.map((c) => [c.name, !!c.notnull && c.dflt_value === null])), pk, idCol, userCols, refCols, autoinc: /AUTOINCREMENT/i.test(sql || '') };
}

const pkKey = (meta, row) => meta.pk.map((c) => String(row[c])).join('\u0001');

// Lignes (clé primaire) d'un compte, dans une base donnée. Retourne { scope: {table: Set(pkKey)}, metas, unresolved }.
function computeScope(db, uid, metas) {
  const scope = {}, rowsByTable = {};
  for (const m of Object.values(metas)) { scope[m.name] = new Set(); rowsByTable[m.name] = db.prepare('SELECT * FROM ' + q(m.name)).all(); }
  const refKeyOf = (m, r, col) => String(r[col]);
  // Index parent : valeur de la colonne "id" (ou clé simple) → présent dans la portée.
  const parentHas = (parentTable, val) => {
    const pm = metas[parentTable];
    if (!pm || pm.pk.length !== 1) return false;
    return scope[parentTable].has(String(val));
  };
  let changed = true, guard = 0;
  while (changed && guard++ < 12) {
    changed = false;
    for (const m of Object.values(metas)) {
      for (const r of rowsByTable[m.name]) {
        const k = pkKey(m, r);
        if (scope[m.name].has(k)) continue;
        let ok = true, anchored = false;
        for (const c of m.userCols) { const v = r[c]; if (v === null || v === undefined || v === '') continue; if (String(v) === uid) anchored = true; else { ok = false; break; } }
        if (!ok) continue;
        for (const [c, parent] of Object.entries(m.refCols)) {
          const v = r[c]; if (v === null || v === undefined) continue;
          if (parentHas(parent, v)) anchored = true; else { ok = false; break; }
        }
        if (ok && anchored) { scope[m.name].add(k); changed = true; }
      }
    }
  }
  return { scope, rowsByTable };
}

const canon = (v) => (v === null || v === undefined ? null : typeof v === 'bigint' ? Number(v) : v);
const sameRow = (a, b, cols) => cols.every((c) => JSON.stringify(canon(a[c])) === JSON.stringify(canon(b[c])));

// ---- Cœur : planifie (et applique si apply=true) --------------------------------------------------------------------
// src : base de la sauvegarde (lecture seule) ; dst : base de staging ; opts : { srcUserId, dstUserId, apply, reset, keepStagingOnly }
function syncAccount(src, dst, opts) {
  const keepStagingOnly = opts.keepStagingOnly !== undefined ? opts.keepStagingOnly : KEEP_STAGING_ONLY;
  const { srcUserId, dstUserId } = opts;
  const apply = !!opts.apply;
  if (!srcUserId || !dstUserId) throw new Error('srcUserId et dstUserId requis');
  if (!src.prepare('SELECT 1 FROM users WHERE id = ?').get(srcUserId)) throw new Error('Compte source introuvable dans la sauvegarde.');
  if (!dst.prepare('SELECT 1 FROM users WHERE id = ?').get(dstUserId)) throw new Error('Compte cible introuvable sur staging.');

  const report = { applied: apply, tables: {}, excluded: {}, skipped: {}, warnings: [], totals: { add: 0, overwrite: 0, unchanged: 0, delete: 0, kept: 0, ignoredOtherAccount: 0 } };

  // 1. Tables
  const srcTabs = listTables(src), dstTabs = Object.fromEntries(listTables(dst).map((t) => [t.name, t]));
  const metas = {};
  for (const t of srcTabs) {
    const why = exclusionReason(t.name);
    if (why) { report.excluded[t.name] = why; continue; }
    const m = tableMeta(src, t.name, t.sql);
    const secrets = m.cols.filter((c) => SECRET_COL.test(c));
    const blocking = secrets.filter((c) => m.notNull[c]);
    if (blocking.length) { report.skipped[t.name] = 'colonne secrète obligatoire (' + blocking.join(', ') + ')'; continue; }
    m.secretCols = secrets;
    if (!m.pk.length) { report.skipped[t.name] = 'aucune clé primaire (impossible de comparer)'; continue; }
    metas[t.name] = m;
  }
  // 2. Portée côté prod
  const { scope: srcScope, rowsByTable: srcRows } = computeScope(src, srcUserId, metas);
  for (const m of Object.values(metas)) {
    const total = srcRows[m.name].length;
    const inScope = srcScope[m.name].size;
    report.tables[m.name] = { prod: inScope, add: 0, overwrite: 0, unchanged: 0, delete: 0, kept: 0, ignoredOthers: m.userCols.length || Object.keys(m.refCols).length ? total - inScope : 0 };
  }
  const cnt = (t) => (srcScope[t] ? srcScope[t].size : 0);
  report.sourceCounts = { activites: cnt('activities'), taches: cnt('sub_project_items'), entreesDeTemps: cnt('time_entries'), objectifs: cnt('goal_periods') + cnt('goal_weekly') };
  // Colonnes *Id non résolues (à relire à la main) dans les tables qui ont des lignes en portée.
  const unresolved = [];
  for (const m of Object.values(metas)) {
    if (!srcScope[m.name].size) continue;
    for (const c of m.cols) if (/Id$/.test(c) && c !== m.idCol && !m.userCols.includes(c) && !m.refCols[c] && !m.pk.includes(c)) unresolved.push(m.name + '.' + c);
  }
  if (unresolved.length) report.warnings.push('Colonnes *Id copiées telles quelles (non reliées à une table) : ' + unresolved.join(', '));
  // Tables sans clé AUTOINCREMENT dont les identifiants sont décalés.
  const idTables = Object.values(metas).filter((m) => m.idCol);
  const noAuto = idTables.filter((m) => srcScope[m.name].size && !m.autoinc).map((m) => m.name);
  if (noAuto.length) report.warnings.push('Identifiants décalés sans AUTOINCREMENT (risque théorique de collision future) : ' + noAuto.join(', '));

  // 3. Portée côté staging (pour reset / miroir strict) : tables présentes des deux côtés
  const dstMetas = {};
  for (const name of Object.keys(metas)) if (dstTabs[name]) dstMetas[name] = tableMeta(dst, name, dstTabs[name].sql);
  const { scope: dstScope } = computeScope(dst, dstUserId, dstMetas);

  // 4. Transformation d'une ligne prod → ligne staging
  const mapId = (m, v) => (v === null || v === undefined ? v : Number(v) + ID_OFFSET);
  const transform = (m, r) => {
    const o = { ...r };
    for (const c of m.userCols) if (o[c] !== null && o[c] !== undefined && o[c] !== '') o[c] = dstUserId;
    if (m.idCol) o[m.idCol] = mapId(m, o[m.idCol]);
    for (const [c, parent] of Object.entries(m.refCols)) if (metas[parent] && metas[parent].idCol && o[c] !== null && o[c] !== undefined) o[c] = mapId(metas[parent], o[c]);
    for (const c of m.secretCols) o[c] = null;
    return o;
  };

  // 5. Plan par table
  const ledgerExists = !!dst.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='prod_copy_ledger'").get();
  const ledger = new Set();
  if (ledgerExists) for (const r of dst.prepare('SELECT tbl, pk FROM prod_copy_ledger').all()) ledger.add(r.tbl + '\u0002' + r.pk);
  const plan = []; // { table, op: 'add'|'update'|'delete', row, key }
  const createTables = [];
  const newLedger = [];
  for (const m of Object.values(metas)) {
    const rep = report.tables[m.name];
    if (!srcScope[m.name].size && !dstTabs[m.name]) continue;
    if (!dstTabs[m.name]) { createTables.push(srcTabs.find((t) => t.name === m.name).sql); }
    const dm = dstMetas[m.name] || m; // à défaut (table à créer), on suppose le même schéma
    const common = m.cols.filter((c) => dm.cols.includes(c));
    const ignoredCols = m.cols.filter((c) => !dm.cols.includes(c));
    if (ignoredCols.length) report.warnings.push(m.name + ' : colonnes absentes de staging, ignorées : ' + ignoredCols.join(', '));
    const prodKeys = new Set();
    const dstExisting = new Map();
    if (dstTabs[m.name]) for (const r of dst.prepare('SELECT * FROM ' + q(m.name)).all()) dstExisting.set(pkKey(dm, r), r);
    for (const r of srcRows[m.name]) {
      if (!srcScope[m.name].has(pkKey(m, r))) continue;
      const t = transform(m, r);
      const key = pkKey(dm, t);
      prodKeys.add(key);
      const ex = dstExisting.get(key);
      newLedger.push([m.name, key]);
      if (!ex) { rep.add++; plan.push({ table: m.name, op: 'add', row: t, cols: common }); }
      else if (!sameRow(t, ex, common)) { rep.overwrite++; plan.push({ table: m.name, op: 'update', row: t, cols: common, meta: dm }); }
      else rep.unchanged++;
    }
    // suppressions : copiées auparavant (ledger) et absentes de la prod ; en mode miroir strict ou reset : tout le périmètre du compte
    for (const [key, ex] of dstExisting) {
      if (prodKeys.has(key)) continue;
      const wasCopied = ledger.has(m.name + '\u0002' + key);
      const inDstScope = dstScope[m.name] && dstScope[m.name].has(key);
      if (wasCopied || (opts.reset && inDstScope) || (!keepStagingOnly && inDstScope)) { rep.delete++; plan.push({ table: m.name, op: 'delete', row: ex, meta: dm }); }
      else if (inDstScope) rep.kept++;
    }
  }
  for (const rep of Object.values(report.tables)) for (const k of ['add', 'overwrite', 'unchanged', 'delete', 'kept']) report.totals[k] += rep[k];
  for (const rep of Object.values(report.tables)) report.totals.ignoredOtherAccount += rep.ignoredOthers;
  for (const name of Object.keys(report.tables)) { const t = report.tables[name]; if (!t.prod && !t.delete && !t.kept) delete report.tables[name]; }

  // Réglages d'affichage du compte (couleur, thème, langue) — seul champ de `users` repris.
  const sUser = src.prepare('SELECT color, theme, lang FROM users WHERE id = ?').get(srcUserId);
  const dUser = dst.prepare('SELECT color, theme, lang FROM users WHERE id = ?').get(dstUserId);
  const userChanged = !sameRow(sUser, dUser, ['color', 'theme', 'lang']);
  report.userSettings = userChanged ? 'overwrite' : 'unchanged';

  if (!apply) return report;

  // 6. Application, en une transaction
  const fkBefore = dst.prepare('PRAGMA foreign_key_check').all().length;
  dst.exec('PRAGMA foreign_keys = OFF');
  dst.exec('BEGIN IMMEDIATE');
  try {
    for (const sql of createTables) dst.exec(sql);
    dst.exec('CREATE TABLE IF NOT EXISTS prod_copy_ledger (tbl TEXT NOT NULL, pk TEXT NOT NULL, PRIMARY KEY (tbl, pk))');
    // recréer les métas des tables venant d'être créées
    for (const op of plan) {
      const m = op.meta || metas[op.table];
      if (op.op === 'add') {
        const cols = op.cols.filter((c) => c in op.row);
        dst.prepare('INSERT INTO ' + q(op.table) + ' (' + cols.map(q).join(',') + ') VALUES (' + cols.map(() => '?').join(',') + ')').run(...cols.map((c) => canon2(op.row[c])));
      } else if (op.op === 'update') {
        const setCols = op.cols.filter((c) => !m.pk.includes(c));
        if (setCols.length) dst.prepare('UPDATE ' + q(op.table) + ' SET ' + setCols.map((c) => q(c) + ' = ?').join(',') + ' WHERE ' + m.pk.map((c) => q(c) + ' = ?').join(' AND ')).run(...setCols.map((c) => canon2(op.row[c])), ...m.pk.map((c) => canon2(op.row[c])));
      } else if (op.op === 'delete') {
        dst.prepare('DELETE FROM ' + q(op.table) + ' WHERE ' + m.pk.map((c) => q(c) + ' = ?').join(' AND ')).run(...m.pk.map((c) => canon2(op.row[c])));
      }
    }
    // ledger : remplacé par l'ensemble prod courant des tables traitées (+ conserve les tables non traitées)
    const treated = new Set(Object.keys(metas));
    for (const t of treated) dst.prepare('DELETE FROM prod_copy_ledger WHERE tbl = ?').run(t);
    const ins = dst.prepare('INSERT OR IGNORE INTO prod_copy_ledger (tbl, pk) VALUES (?, ?)');
    for (const [t, k] of newLedger) ins.run(t, k);
    if (userChanged) dst.prepare('UPDATE users SET color = ?, theme = ?, lang = ? WHERE id = ?').run(sUser.color, sUser.theme, sUser.lang, dstUserId);
    // Compteurs d'identifiants : les nouvelles lignes de staging démarrent au-delà de la plage réservée à la prod.
    const hasSeq = dst.prepare("SELECT 1 FROM sqlite_master WHERE name='sqlite_sequence'").get();
    if (hasSeq) for (const m of idTables) {
      if (!m.autoinc) continue;
      const cur = dst.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(m.name);
      if (!cur) dst.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(m.name, ID_BUMP);
      else if (cur.seq < ID_BUMP) dst.prepare('UPDATE sqlite_sequence SET seq = ? WHERE name = ?').run(ID_BUMP, m.name);
    }
    const fkAfter = dst.prepare('PRAGMA foreign_key_check').all().length;
    if (fkAfter > fkBefore) throw new Error('Copie annulée : ' + (fkAfter - fkBefore) + ' référence(s) cassée(s) créée(s) (aucune écriture conservée).');
    dst.exec('COMMIT');
  } catch (e) {
    try { dst.exec('ROLLBACK'); } catch (_) { /* rien */ }
    throw e;
  } finally {
    dst.exec('PRAGMA foreign_keys = ON');
  }
  return report;
}
const canon2 = (v) => (v === undefined ? null : v);

// Compte rendu lisible (en français).
function formatReport(r) {
  const L = [];
  L.push((r.applied ? 'COPIE APPLIQUÉE' : 'SIMULATION (rien n\'est écrit)') + ' — ajoutés ' + r.totals.add + ', écrasés (prod gagne) ' + r.totals.overwrite + ', supprimés ' + r.totals.delete + ', inchangés ' + r.totals.unchanged + ', gardés (staging seulement) ' + r.totals.kept + ', ignorés (autres comptes) ' + r.totals.ignoredOtherAccount);
  for (const [t, v] of Object.entries(r.tables)) L.push('  ' + t + ' : prod ' + v.prod + ' | +' + v.add + ' ~' + v.overwrite + ' -' + v.delete + ' =' + v.unchanged + (v.kept ? ' gardés ' + v.kept : ''));
  if (r.sourceCounts) L.push('Compte source : ' + r.sourceCounts.activites + ' activités, ' + r.sourceCounts.taches + ' tâches, ' + r.sourceCounts.entreesDeTemps + ' entrées de temps, ' + r.sourceCounts.objectifs + ' objectifs (périodes + hebdomadaires).');
  const ex = Object.keys(r.excluded);
  L.push('Tables jamais copiées (' + ex.length + ') : ' + ex.join(', '));
  for (const [t, why] of Object.entries(r.skipped)) L.push('Table ignorée ' + t + ' : ' + why);
  for (const w of r.warnings) L.push('Attention : ' + w);
  return L.join('\n');
}

// Minuscules sans accents.
const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim(); // tirets = espaces
// « Émilien Morel » → « E. M. (12) » : initiales + longueur, jamais le nom complet.
function maskName(u) {
  const parts = (String(u.name || '') + ' ' + String(u.lastName || '')).trim().split(/\s+/).filter(Boolean);
  const full = parts.join(' ');
  return (parts.map((p) => p[0].toUpperCase() + '.').join(' ') || '?') + ' (' + full.length + ')';
}
function countFor(src, sql, id) { try { return src.prepare(sql).get(id).n; } catch (_) { return '?'; } }
// Liste masquée des comptes d'une sauvegarde (id, nom masqué, activités, tâches, entrées de temps), les plus riches d'abord.
function listAccounts(src) {
  return src.prepare('SELECT id, name, lastName FROM users').all().map((u) => ({
    id: u.id, nom: maskName(u),
    activites: countFor(src, 'SELECT COUNT(*) n FROM activities WHERE ownerId = ?', u.id),
    taches: countFor(src, 'SELECT COUNT(*) n FROM sub_project_items i JOIN sub_projects p ON p.id = i.subProjectId JOIN activities a ON a.id = p.activityId WHERE a.ownerId = ?', u.id),
    entrees: countFor(src, 'SELECT COUNT(*) n FROM time_entries WHERE userId = ?', u.id),
  })).sort((x, y) => (Number(y.entrees) || 0) - (Number(x.entrees) || 0) || (Number(y.activites) || 0) - (Number(x.activites) || 0));
}
function accountsMessage(src, partialIds = []) {
  return 'Comptes de la sauvegarde (nom masqué ; le vôtre = celui qui a le plus de données) :\n' + listAccounts(src).map((a) => '  ' + a.id + ' | ' + a.nom + ' | ' + a.activites + ' activités, ' + a.taches + ' tâches, ' + a.entrees + ' entrées de temps' + (partialIds.includes(a.id) ? '  ← correspondance partielle' : '')).join('\n');
}

// Cherche le compte source : identifiant explicite, sinon nom (sans accents ni casse) :
// exact, puis tous les mots contenus dans prénom/nom. Un seul résultat exigé, sinon on liste les comptes (masqués).
function findSourceUser(src, env = process.env) {
  if (env.PROD_COPY_SOURCE_USER_ID) {
    const u = src.prepare('SELECT id, name, lastName FROM users WHERE id = ?').get(env.PROD_COPY_SOURCE_USER_ID);
    if (!u) throw new Error('PROD_COPY_SOURCE_USER_ID introuvable dans la sauvegarde.\n' + accountsMessage(src));
    return u;
  }
  const want = norm(env.PROD_COPY_SOURCE_NAME || 'Emilien Morel-Obaton');
  const tokens = want.split(/\s+/).filter(Boolean);
  const all = src.prepare('SELECT id, name, lastName FROM users').all();
  const hay = (u) => norm(String(u.name || '') + ' ' + String(u.lastName || ''));
  let rows = all.filter((u) => hay(u) === want);
  if (rows.length !== 1) rows = all.filter((u) => tokens.every((t) => hay(u).includes(t)));
  if (rows.length !== 1) {
    const any = all.filter((u) => tokens.some((t) => hay(u).includes(t)));
    throw new Error('Compte source « ' + want + ' » : ' + rows.length + ' correspondance(s) sûre(s) dans la sauvegarde (' + any.length + ' partielle(s)). Précisez PROD_COPY_SOURCE_USER_ID.\n' + accountsMessage(src, any.map((u) => u.id)));
  }
  return rows[0];
}

// Résumé de toute la base (pour confirmer que c'est bien la production).
function dbSummary(src) {
  const n = (t) => { try { return src.prepare('SELECT COUNT(*) n FROM ' + t).get().n; } catch (_) { return '?'; } };
  return { comptes: n('users'), activites: n('activities'), taches: n('sub_project_items'), entreesDeTemps: n('time_entries') };
}

module.exports = { dbSummary, assertStaging, syncAccount, formatReport, findSourceUser, listAccounts, maskName, computeScope, tableMeta, exclusionReason, KEEP_STAGING_ONLY, ID_OFFSET, ID_BUMP, EXCLUDED_TABLES, EXCLUDED_PREFIXES, SECRET_COL };
