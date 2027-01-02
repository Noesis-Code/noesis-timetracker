// Noèsis TimeTracker — couche base de données (SQLite intégré à Node.js)
//
// Un seul fichier .db, zéro service externe et zéro module natif à
// compiler (node:sqlite est fourni par Node lui-même depuis la 22.5) :
// l'app s'installe avec un simple "npm install" sur n'importe quelle
// machine, Windows compris, et se partage avec un simple lien.
//
// Modèle : les activités sont PERSONNELLES (créées par un propriétaire,
// "ownerId"). Chacun ne voit et ne peut démarrer que SES activités
// (celles dont il est membre, via activity_members). Une activité devient
// "partagée" dès qu'elle a plusieurs membres — c'est uniquement à ce
// moment qu'elle apparaît avec un classement dans l'onglet Communauté.
// On rejoint l'activité d'un autre via son lien de partage (shareToken).

const path = require('path');
const fs = require('fs');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { isInPalette, nearestPaletteColor } = require('./lib/theme');
const { isoDateOf, dayNameOf } = require('./lib/dates');

// Emplacement du fichier de base. En local : le dossier "data/" du projet,
// exactement comme avant. En déploiement (Railway ou équivalent), le système
// de fichiers du conteneur est effacé à chaque redéploiement : on pointe donc
// NOESIS_DATA_DIR vers un volume persistant (ex. /data) pour que l'historique
// survive aux mises à jour. Aucun changement de schéma ici, uniquement le
// chemin — voir noesis-timetracker-journal-deploiement.md.
const DATA_DIR = process.env.NOESIS_DATA_DIR
  ? path.resolve(process.env.NOESIS_DATA_DIR)
  : path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'noesis.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

// 14 septembre 2026 — doit tourner AVANT le gros bloc CREATE TABLE/INDEX
// ci-dessous, pas dans la section "MIGRATIONS LÉGÈRES" plus bas (trop tard) :
// sur une base créée par une version antérieure du schéma (activity_goal_plans
// sans colonne category), les `CREATE TABLE IF NOT EXISTS` de ces 3 tables ne
// font rien (les tables existent déjà) mais les `CREATE INDEX IF NOT EXISTS`
// qui les suivent, eux, essaient bel et bien de créer un index sur la
// colonne `category` — qui n'existe pas encore sur l'ancienne table — et font
// planter le démarrage du serveur avant même d'atteindre la section de
// migrations. On détecte donc et on nettoie ICI, avant le gros bloc, pour que
// ce même bloc puisse ensuite recréer les 3 tables au nouveau schéma en un
// seul passage. Reset volontaire (décision d'Emilien, confirmée par
// AskUserQuestion) : aucune donnée réelle d'utilisateur sur ce volet à ce
// jour (jamais poussé au-delà de `staging`).
(function migrateGoalsCategorySchema() {
  const exists = (table) => !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(table);
  const hasColumn = (table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (exists('activity_goal_plans') && !hasColumn('activity_goal_plans', 'category')) {
    db.exec('DROP TABLE IF EXISTS goal_weekly; DROP TABLE IF EXISTS goal_periods; DROP TABLE IF EXISTS activity_goal_plans;');
  }
})();

db.exec(`
-- pin : hash salé ("salt:hash") du code à 4-6 chiffres du profil, NULL tant
-- qu'il n'en a pas encore défini un (comptes créés avant cette protection).
-- theme : 'dark' (défaut) ou 'light' — contrôle l'apparence de toute
-- l'application pour ce profil, ET restreint la palette de couleurs
-- disponible pour ses activités (voir lib/theme.js).
-- shareProfile : si activé, MES sessions/notes deviennent visibles dans le
-- flux "Suivi" de mes abonnés (follows acceptés) — même celles sur des
-- activités que je ne partage avec personne. Obligatoire depuis le passage
-- de la section Identité dans Réglages (voir server/routes/profile.js) :
-- activé automatiquement à la création, plus aucune interface ne permet de
-- le désactiver ; le DEFAULT 0 ci-dessous ne sert plus qu'à documenter la
-- colonne (l'INSERT dans POST /profile force explicitement 1). Sans rapport
-- avec le partage d'activité (activity_members) : les deux sont
-- indépendants (voir table follows plus bas).
-- avatar : photo de profil, stockée directement en base sous forme de data
-- URL (base64) déjà redimensionnée/compressée côté client (voir
-- resizeImageFile dans public/app.js) — pas de fichier séparé ni de service
-- externe, cohérent avec le reste de l'app (un seul fichier SQLite). NULL
-- tant qu'aucune photo n'a été choisie.
-- lastName / phone / email : identité complète, demandée obligatoirement à
-- la création du profil depuis le 29 août 2026 (voir POST /profile) — mais
-- restent nullable en base pour les profils créés avant ce changement
-- (Emilien/Gaspard notamment), qui devront les renseigner eux-mêmes depuis
-- Réglages > Identité (aucune valeur à migrer automatiquement, on ne les
-- connaît pas). Validation légère (format, pas de vérification réelle —
-- aucun envoi de SMS/email de confirmation) côté serveur, voir
-- EMAIL_RE/PHONE_RE dans server/routes/profile.js.
-- lang : langue de l'interface pour ce profil, 'en' (défaut, demande
-- d'Emilien du 29 août 2026) ou 'fr'. Réglage strictement par profil, comme
-- theme : jamais global, jamais déduit de la langue du navigateur. Les
-- profils qui existaient AVANT l'ajout de cette colonne sont basculés en
-- 'fr' une seule fois par la migration plus bas, pour qu'ils ne se
-- retrouvent pas en anglais du jour au lendemain. La traduction elle-même
-- est entièrement côté client (public/i18n.js) : le serveur continue de
-- répondre en français et ses messages sont traduits à l'affichage.
-- contactShareEmail / contactSharePhone (7 septembre 2026, demande
-- d'Emilien : « ajouter une option contact [...] réglée dans le profil de
-- l'utilisateur et lui donne une option pour que les autres puissent le
-- contacter. Mail ou téléphone ») : deux interrupteurs INDÉPENDANTS,
-- réglés depuis Réglages > Identité, qui décident si phone/email
-- deviennent visibles sur la page de visite du profil (voir GET
-- /profile/:userId/public dans server/routes/profile.js). 0 par défaut
-- (contact masqué tant que la personne ne l'a pas explicitement activé) —
-- même logique de "rien d'exposé sans opt-in explicite" que shareProfile
-- ci-dessus. Volontairement DEUX colonnes plutôt qu'un seul champ à trois
-- valeurs (aucun/email/téléphone) : les deux canaux peuvent être partagés
-- en même temps, confirmé par Emilien. Le NIVEAU d'accès (qui peut voir le
-- contact une fois activé) n'est pas stocké ici : c'est
-- canViewPosts()/l'appartenance à follows (statut 'accepted') qui
-- tranche, exactement comme pour les messages "Communauté" du profil —
-- un contact partagé n'est visible qu'à un abonné accepté, jamais à
-- n'importe quel membre identifié.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  lastName TEXT,
  phone TEXT,
  email TEXT,
  color TEXT NOT NULL DEFAULT '#674EA7',
  createdAt TEXT NOT NULL,
  pin TEXT,
  theme TEXT NOT NULL DEFAULT 'dark',
  shareProfile INTEGER NOT NULL DEFAULT 0,
  avatar TEXT,
  lang TEXT NOT NULL DEFAULT 'en',
  contactShareEmail INTEGER NOT NULL DEFAULT 0,
  contactSharePhone INTEGER NOT NULL DEFAULT 0,
  -- Abonnement Offre 1 (9 septembre 2026) : id du CLIENT Stripe de cette
  -- personne, posé au premier abonnement d'une de ses activités et réutilisé
  -- pour les suivantes — évite de créer un client Stripe en double si la
  -- même personne abonne plusieurs activités. NULL tant qu'aucun abonnement
  -- n'a jamais été pris.
  stripeCustomerId TEXT
);

-- Une activité appartient à son créateur (ownerId). Le nom n'est PAS unique
-- globalement : deux personnes peuvent chacune avoir leur propre "Sport".
-- shareToken est le lien à partager pour inviter quelqu'un à la rejoindre.
CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  requiresNote INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  ownerId TEXT REFERENCES users(id),
  shareToken TEXT UNIQUE,
  createdAt TEXT NOT NULL DEFAULT ''
);

-- Appartenance : qui suit quelle activité, avec sa propre couleur.
-- Le créateur est automatiquement membre de sa propre activité.
-- Une activité avec >= 2 membres est "partagée" (classement Communauté).
CREATE TABLE IF NOT EXISTS activity_members (
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  color TEXT NOT NULL,
  joinedAt TEXT NOT NULL,
  PRIMARY KEY (activityId, userId)
);

-- ⚠️ La colonne subProjectId (rattachement optionnel du temps à un
-- sous-projet, 4 septembre 2026) N'EST PAS déclarée ici : elle est ajoutée
-- plus bas, dans le bloc de migrations, parce qu'elle référence la table
-- sub_projects, créée APRÈS celle-ci dans ce même fichier. La déclarer ici
-- ferait pointer une clé étrangère vers une table qui n'existe pas encore au
-- moment du CREATE. Même motif que la colonne sectionId de
-- sub_project_items.
CREATE TABLE IF NOT EXISTS time_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id),
  note TEXT DEFAULT '',
  startTime TEXT NOT NULL,   -- ISO 8601
  endTime TEXT NOT NULL,     -- ISO 8601
  durationSeconds INTEGER NOT NULL,
  isoDate TEXT NOT NULL,     -- date locale (YYYY-MM-DD) du début
  dayOfWeek TEXT NOT NULL
);

-- Chrono en cours : l'activité est connue dès le démarrage (on démarre en
-- cliquant sur son bouton) : pas de phase intermédiaire de choix.
-- ⚠️ subProjectId ajoutée par migration plus bas — voir le commentaire
-- au-dessus de time_entries.
CREATE TABLE IF NOT EXISTS running_timers (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id),
  startTime TEXT NOT NULL,
  note TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_entries_user_date ON time_entries(userId, isoDate);
CREATE INDEX IF NOT EXISTS idx_members_user ON activity_members(userId);

-- Invitation à rejoindre une activité, envoyée à un pseudo précis (remplace
-- l'ancien lien de partage /join/<token>). En attente tant que la personne
-- visée n'a pas répondu ; l'index unique empêche d'avoir deux invitations
-- en attente pour la même personne sur la même activité en même temps.
CREATE TABLE IF NOT EXISTS activity_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  fromUserId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  toUserId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  createdAt TEXT NOT NULL,
  respondedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_invites_to_status ON activity_invites(toUserId, status);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_invite_pending ON activity_invites(activityId, toUserId) WHERE status = 'pending';

-- Suivi (« follow ») entre deux profils, INDÉPENDANT du partage d'activité :
-- partager une activité avec quelqu'un ne le fait pas suivre, et suivre
-- quelqu'un ne donne accès à aucune de ses activités partagées (voir
-- lib/community.js : sharedFeedForUser vs followingFeedForUser). Demande à
-- accepter, même principe que activity_invites. L'index unique empêche
-- d'avoir deux demandes de suivi EN ATTENTE entre les deux mêmes personnes,
-- dans le même sens, en même temps — un nouvel envoi reste possible après un
-- refus (la contrainte ne porte que sur les lignes encore 'pending').
CREATE TABLE IF NOT EXISTS follows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  followerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followeeId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  createdAt TEXT NOT NULL,
  respondedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_follows_followee_status ON follows(followeeId, status);
CREATE INDEX IF NOT EXISTS idx_follows_follower_status ON follows(followerId, status);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_follow_pending ON follows(followerId, followeeId) WHERE status = 'pending';

-- Blocage d'un abonné (8 septembre 2026, demande d'Emilien : « je souhaite
-- que l'on puisse bloquer les utilisateurs qui nous suivent »). Portée
-- volontairement limitée, choisie par Emilien : bloquer quelqu'un l'empêche
-- seulement de te suivre à nouveau (et le retire aussitôt de tes abonnés,
-- voir POST /api/blocks dans server/routes/follows.js) -- ça ne le retire
-- PAS de la recherche/découverte de membres et ne cache pas ton profil
-- public, ce n'est pas un blocage social complet. Table séparée plutôt
-- qu'un troisième statut sur follows : un blocage n'est pas une relation de
-- suivi (il peut exister sans qu'aucune ligne follows n'ait jamais existé
-- entre les deux comptes), et il doit survivre à la suppression de la
-- relation de suivi qu'il vient justement de couper.
CREATE TABLE IF NOT EXISTS blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  blockerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blockedId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_block ON blocks(blockerId, blockedId);
CREATE INDEX IF NOT EXISTS idx_blocks_blocked ON blocks(blockedId);

-- activity_broadcasts (note "en direct" envoyée depuis l'ancienne zone
-- "Note" du Chrono, retirée le 31 août 2026 — voir profile_posts plus bas
-- pour son remplacement côté "Communauté" et activity_messages pour
-- "Membres") a été retirée pour de bon le 1er septembre 2026 : orpheline des
-- deux côtés depuis fin août (plus aucun lecteur depuis le 30 août, plus
-- aucun écrivain depuis le 31), confirmé par audit puis validé par Emilien —
-- voir noesis-timetracker-journal-communaute.md et
-- noesis-timetracker-audit-doublons-code-mort.md (point A1). DROP TABLE
-- IF EXISTS ci-dessous, idempotent comme le reste de ce fichier : ne fait
-- rien une fois la table déjà absente.
DROP TABLE IF EXISTS activity_broadcasts;

-- Pièce jointe (photo prise à l'appareil, document) rattachée à la note
-- d'une session déjà validée, ajoutée depuis le panneau "Historique" du
-- Chrono ou depuis "Mes notes" dans Profil (POST /history/:id/attachments
-- dans server/routes/history.js). timeEntryId reste nullable pour raison
-- historique — elle servait aussi, jusqu'au 31 août 2026, à un état "en
-- attente" (NULL) pendant qu'un chrono tournait, avant que la zone "Note" du
-- Chrono qui produisait ce cas ne soit retirée (voir POST /timer/attachments
-- et la ré-attache au STOP, retirés de server/routes/timer.js) : plus aucune
-- route n'insère de ligne avec timeEntryId NULL désormais.
-- Stockées directement en base sous forme de data URL (base64), même
-- convention que l'avatar de profil (colonne users.avatar plus haut) — pas
-- de fichier séparé ni de service externe, cohérent avec le reste de l'app.
-- Taille et nombre plafonnés côté serveur (voir server/lib/attachments.js).
CREATE TABLE IF NOT EXISTS note_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  timeEntryId INTEGER REFERENCES time_entries(id) ON DELETE CASCADE,
  fileName TEXT NOT NULL,
  mimeType TEXT NOT NULL,
  sizeBytes INTEGER NOT NULL,
  dataUrl TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_user_pending ON note_attachments(userId, timeEntryId);
CREATE INDEX IF NOT EXISTS idx_attachments_entry ON note_attachments(timeEntryId);

-- Fil de discussion d'une activité PARTAGÉE : messages écrits par ses membres
-- pour ses membres, conservés durablement — à ne pas confondre avec la note
-- de session (time_entries.note), attachée à une session précise. Ici rien
-- n'est lié à un chrono : on écrit à tout moment, chrono en cours ou non.
-- (Une note "en direct", activity_broadcasts, existait aussi jusqu'au 1er
-- septembre 2026, visible seulement tant que le chrono de son auteur
-- tournait encore — retirée, voir plus haut.) Aucune audience à
-- choisir non plus : le destinataire est toujours l'ensemble des membres
-- ACTUELS de l'activité. Cette appartenance n'est jamais figée dans cette
-- table — elle est revérifiée à chaque lecture/écriture (voir
-- checkSharedActivityAccess dans server/routes/community.js) : quelqu'un qui
-- quitte l'activité perd l'accès au fil, quelqu'un qui la rejoint voit tout
-- l'historique du fil, exactement comme il voit déjà l'historique des sessions
-- des autres membres.
CREATE TABLE IF NOT EXISTS activity_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_messages_activity ON activity_messages(activityId, createdAt);

-- Marque-page de lecture du fil ci-dessus, une ligne par (activité, membre) :
-- lastReadAt = date de la dernière ouverture du fil par cette personne. Le
-- nombre de messages non lus est DÉDUIT à la lecture (COUNT des messages des
-- AUTRES postés après lastReadAt — voir unreadMessageCountsForUser dans
-- server/lib/community.js) plutôt que stocké : rien à maintenir en cohérence
-- à chaque écriture, donc aucun compteur qui puisse dériver. Pas de ligne du
-- tout tant qu'un membre n'a jamais ouvert le fil : tous les messages des
-- autres lui comptent alors comme non lus.
CREATE TABLE IF NOT EXISTS activity_message_reads (
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lastReadAt TEXT NOT NULL,
  PRIMARY KEY (activityId, userId)
);

-- Fil "Communauté" de la zone Discussion de l'onglet Profil (31 août 2026,
-- demande d'Emilien) : remplace le bouton "Envoyer à la communauté" de
-- l'ancienne zone "Note" du Chrono, retirée le même jour avec tout le reste
-- de cette zone (voir #noteWrapper et POST /timer/note, /timer/broadcast,
-- /timer/attachments dans server/routes/timer.js — tous retirés).
-- Volontairement indépendant d'un chrono en cours : userId suffit, pas
-- d'activityId, on écrit à tout moment. Comme l'ancien activity_broadcasts
-- (retiré le 1er septembre 2026) en audience 'community', personne d'autre
-- que l'auteur
-- ne lit ces messages ailleurs dans l'app pour l'instant (il n'existe pas de
-- flux "communauté" côté abonnés) : c'est donc, comme l'était déjà en
-- pratique "Envoyer à la communauté" depuis le retrait de "En ce moment" de
-- Communauté le 30 août 2026, un journal personnel consultable depuis
-- Profil plutôt qu'une vraie diffusion.
CREATE TABLE IF NOT EXISTS profile_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profile_posts_user ON profile_posts(userId, createdAt);

-- Pièce jointe (photo, document) d'un message de profile_posts — même
-- principe que note_attachments (voir POST /history/:id/attachments dans
-- server/routes/history.js), mais table dédiée : note_attachments est
-- structurellement liée à une session (timeEntryId), pas à un message de
-- Profil. Toujours ajoutée sur un message déjà envoyé (pas de statut "en
-- attente" ici, contrairement à l'ancien note_attachments.timeEntryId NULL
-- pendant le chrono) : un message de profile_posts existe dès l'envoi, rien
-- n'empêche d'y attacher une pièce jointe juste après.
CREATE TABLE IF NOT EXISTS profile_post_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  postId INTEGER NOT NULL REFERENCES profile_posts(id) ON DELETE CASCADE,
  fileName TEXT NOT NULL,
  mimeType TEXT NOT NULL,
  sizeBytes INTEGER NOT NULL,
  dataUrl TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profile_post_attachments_post ON profile_post_attachments(postId);

-- Section "Projets" de la vue principale de Profil (1er septembre 2026,
-- demande d'Emilien : « une section sous le nom de l'utilisateur où il
-- parle de ses projets »). Modèle négocié avec Emilien avant codage (voir
-- noesis-timetracker-contexte-technique.md) : liste ILLIMITÉE de projets
-- personnels, INDÉPENDANTE du Chrono/activities (aucune référence à
-- activities ici, à part le même userId), gérée en entier par le
-- propriétaire (server/routes/profile.js), visible en LECTURE SEULE par ses
-- ABONNÉS (follows acceptés) depuis la nouvelle page de visite de profil
-- (#viewProfileModal, public/index.html) — jamais publique, jamais visible
-- par un simple membre d'une activité partagée.
-- description : champ UNIQUE (2 septembre 2026, chantier "Simplification du
-- formulaire de saisie Projets" — avant cette date, deux champs séparés
-- shortDescription/fullDescription ; voir la migration de fusion plus bas
-- dans ce fichier pour les bases créées avant ce chantier). Tronquée à
-- l'affichage en vue liste (150-200 caractères + "… voir plus" côté
-- client, public/app.js) ; affichée en entier en vue détail.
-- seeking : sous-ensemble JSON (ex. '["partners","clients"]') des tags
-- fixes définis par SEEKING_TAGS dans server/routes/profile.js — ce que le
-- projet recherche actuellement. Optionnel (peut être '[]', auquel cas
-- aucun badge n'est affiché) ; plusieurs tags à la fois possibles.
-- category : liste fermée depuis le même chantier (PROJECT_CATEGORIES dans
-- server/routes/profile.js, valeur hors liste silencieusement ignorée par
-- sanitizeCategory()) — texte libre avant cette date.
-- position : ordre d'affichage choisi manuellement par le propriétaire
-- (réorganisation, voir PUT /profile/projects/reorder) — aucun tri
-- automatique. Explicitement exclus par Emilien : pas de statut "en
-- pause"/"terminé", pas d'image par projet, pas d'épinglage.
CREATE TABLE IF NOT EXISTS profile_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  seeking TEXT NOT NULL DEFAULT '[]',
  externalLink TEXT,
  startDate TEXT,
  category TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profile_projects_user ON profile_projects(userId, position);

-- Abonnement d'un APPAREIL aux notifications push (Web Push standard, voir
-- server/lib/push.js). Une ligne par (profil, appareil) : le téléphone et
-- l'ordinateur d'une même personne sont deux abonnements distincts, et
-- désactiver les notifications sur l'un ne les coupe pas sur l'autre — c'est
-- le comportement attendu, et c'est aussi pour ça qu'il n'y a PAS de colonne
-- "notifications on/off" sur users : la présence d'une ligne ici EST le
-- réglage, appareil par appareil.
--
-- endpoint est l'URL fournie par le service de push du navigateur (Google,
-- Mozilla, Apple selon l'appareil) ; elle identifie l'abonnement de façon
-- unique, d'où la contrainte UNIQUE : un même appareil qui se réabonne écrase
-- sa propre ligne au lieu d'en accumuler. p256dh/auth sont les clés de
-- chiffrement fournies par le navigateur — sans elles le service de push ne
-- peut pas déchiffrer le message. Rien de sensible pour Noèsis là-dedans :
-- ces valeurs ne servent qu'à parler à CE navigateur, elles ne donnent accès
-- à aucune donnée de l'app.
--
-- Les abonnements périmés (téléphone réinitialisé, app désinstallée) ne sont
-- pas nettoyés par une tâche de fond : le service de push répond 404/410 au
-- premier envoi raté, et la ligne est supprimée à ce moment-là (voir
-- sendToUsers dans server/lib/push.js). Aucun ménage à programmer.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(userId);

-- ===================== SOUS-PROJETS D'UNE ACTIVITÉ =====================
-- Ajoutées le 3 septembre 2026 par la discussion "Sous-projets", avec
-- l'autorisation explicite d'Emilien (server/db.js reste la zone la plus
-- sensible du projet). Trois tables NEUVES, purement additives : aucune table
-- existante n'est modifiée, aucune migration n'est nécessaire — un
-- CREATE TABLE IF NOT EXISTS suffit. ⚠️ Comme toujours ici : elles n'existent
-- qu'après un REDÉMARRAGE du serveur.
--
-- Un sous-projet découpe une activité en objectifs. Il appartient à
-- l'ACTIVITÉ, pas à la personne qui l'a créé (cadrage d'Emilien : « communs à
-- l'activité ») : tous les membres les voient, les modifient et cochent leurs
-- tâches. createdBy ne sert qu'à afficher l'origine et à autoriser la
-- suppression (créateur ou propriétaire de l'activité — voir
-- server/routes/subprojects.js, c'est la seule action non ouverte à tout
-- membre, parce qu'elle emporte en cascade le travail des autres).
--
-- ⚠️ Les sous-projets existent AUSSI sur une activité solo : découper sa
-- propre activité est le cas d'usage principal. Ne pas réutiliser
-- checkSharedActivityAccess (server/routes/community.js), qui exige
-- membersCount >= 2.
--
-- Volontairement ABSENTS de ce modèle en V1 : statut (en pause/terminé),
-- échéance, priorité, assignation d'une tâche à un membre — même discipline
-- que la section Projets du Profil, où Emilien avait explicitement écarté les
-- statuts. L'avancement se lit sur les cases cochées, rien d'autre.
--
-- ⚠️ PAS de lien avec profile_projects : la section "Projets" du Profil est
-- une vitrine publique (ce que je fais, ce que je cherche), les sous-projets
-- sont le découpage interne d'une activité chronométrée. Deux concepts
-- distincts, décision d'Emilien du 3 septembre 2026.
--
-- ⚠️ PHASE 2 non faite : le lien avec le Chrono (attribuer le temps d'une
-- session à un sous-projet) demanderait une colonne subProjectId sur
-- time_entries ET running_timers. Voulu par Emilien, mais renvoyé à un
-- chantier conjoint avec Chrono et les trois discussions Statistiques — voir
-- noesis-timetracker-sous-projets-cadrage.md §7.
CREATE TABLE IF NOT EXISTS sub_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  createdBy TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  -- CLÔTURE (demande d'Emilien, 3 septembre 2026) : date 'YYYY-MM-DD' après
  -- laquelle le sous-projet disparaît de la liste. NULL = pas d'échéance, cas
  -- par défaut.
  --
  -- ⚠️ La clôture MASQUE, elle ne supprime pas. Rien n'est effacé, aucune
  -- tâche ni aucun message : la ligne reste en base et redevient visible si on
  -- retire la date. C'est délibéré — une date saisie de travers ne doit pas
  -- coûter le contenu d'un sous-projet, et une échéance dépassée n'est pas la
  -- même chose qu'une décision de supprimer. La liste expose closedCount et
  -- accepte ?includeClosed=1 pour les rouvrir.
  closesAt TEXT,
  -- ÉPINGLAGE (parcours d'achat, 8 septembre 2026) : les sous-projets générés
  -- automatiquement après un paiement Stripe restent figés en haut de la
  -- liste, avant tous les sous-projets créés à la main. Jamais posé par
  -- l'utilisateur — aucune route publique ne l'expose, seul le code qui
  -- traite un paiement le met à 1.
  pinned INTEGER NOT NULL DEFAULT 0,
  -- SLOT (abonnement Offre 1, 9 septembre 2026) : 0/1/2 pour les 3
  -- sous-projets générés par un abonnement, NULL pour tout sous-projet créé
  -- à la main. Identifiant STABLE et volontairement DISTINCT de 'position' :
  -- position peut être changée par un membre (glisser-déposer), alors que la
  -- régénération mensuelle (server/lib/offerdelivery.js) doit toujours
  -- retrouver "le sous-projet #2" de l'abonnement sans dépendre d'un ordre
  -- que le client a pu modifier depuis.
  slot INTEGER,
  -- QUOTA DE RENOUVELLEMENT (modèle pool partagé, 9 septembre 2026) : nombre
  -- de remplacements déjà consommés sur la période en cours pour CE pôle
  -- (slot). N'a de sens que si slot IS NOT NULL. Initialisé à
  -- REVEAL_BATCH_SIZE à l'activation (les tâches initiales comptent dans le
  -- palier de base), remis à 0 à chaque rollover mensuel de
  -- activity_billing_cycles — voir server/lib/offerquota.js, seul module qui
  -- lit/écrit cette colonne.
  renewalsUsedThisPeriod INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sub_projects_activity ON sub_projects(activityId, pinned, position);
-- ⚠️ L'index unique sur (activityId, slot) N'EST PAS déclaré ici : sur une
-- base déjà créée par une version antérieure, 'slot' n'existe pas encore à
-- ce stade (ajoutée par ALTER dans les migrations plus bas, même motif que
-- sectionId/closesAt ci-dessus) — le déclarer ici ferait échouer TOUT
-- démarrage sur une base existante. Voir les migrations légères, plus bas.

-- La todolist d'un sous-projet. C'est la SEULE source de l'avancement : le
-- pourcentage n'est jamais stocké, il est dérivé à la lecture
-- (progressForActivities dans server/lib/subprojects.js) — donc jamais
-- désynchronisé d'avec les cases réellement cochées.
--
-- doneBy/doneAt : sur une activité partagée, savoir QUI a coché quoi évite le
-- « c'est moi qui l'ai fait ». ON DELETE SET NULL pour qu'un membre qui quitte
-- l'activité (ou supprime son compte) ne décoche jamais rien au passage — la
-- tâche reste faite, elle perd juste son auteur. Les deux repassent à NULL au
-- décochage : un item décoché ne doit pas garder le nom de la dernière
-- personne qui l'avait coché.
CREATE TABLE IF NOT EXISTS sub_project_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subProjectId INTEGER NOT NULL REFERENCES sub_projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  doneBy TEXT REFERENCES users(id) ON DELETE SET NULL,
  doneAt TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  -- REMPLACEMENT DIFFÉRÉ (abonnement Offre 1, 9 septembre 2026) : posé quand
  -- le remplaçant d'une tâche COCHÉE a été révélé depuis le backlog
  -- (sub_project_item_queue), pour ne jamais la remplacer deux fois. Reste
  -- NULL tant que doneAt a moins de 24h, ou que le backlog était vide au
  -- moment du dernier passage du cron (server/lib/subscriptioncron.js) — dans
  -- ce dernier cas, le prochain passage retente automatiquement dès que le
  -- backlog est réalimenté, sans logique de rattrapage séparée. N'a aucun
  -- sens sur une tâche non cochée.
  replacementRevealedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_sub_project_items_sp ON sub_project_items(subProjectId, position);

-- Fil de discussion PROPRE À CHAQUE SOUS-PROJET. Système nouveau et
-- volontairement DISTINCT du fil de l'activité (activity_messages, propriété
-- de la discussion "Général") — demande explicite d'Emilien le 3 septembre
-- 2026. L'alternative envisagée (une colonne subProjectId nullable sur
-- activity_messages : NULL = fil de l'activité) aurait écrit moins de code
-- mais touché la table d'une autre discussion ; écartée pour cette raison,
-- pas par méconnaissance de son existence.
--
-- Pas de pièces jointes ni de suivi des non-lus en V1, contrairement à
-- activity_messages : à ajouter si Emilien le demande, plutôt que d'avoir
-- deux mécanismes à moitié faits.
CREATE TABLE IF NOT EXISTS sub_project_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subProjectId INTEGER NOT NULL REFERENCES sub_projects(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_project_messages_sp ON sub_project_messages(subProjectId, createdAt);

-- ===================== SECTIONS D'UN SOUS-PROJET =====================
-- Ajoutées le 3 septembre 2026 (deuxième passage), demande d'Emilien : « je
-- souhaite qu'il n'y ait pas de section vide par défaut. les sections se
-- créent à partir d'un bouton ajouter qui me propose les options de créer :
-- des tâches (les cases à cocher), les sondages ou les discussions. »
--
-- Un sous-projet ne contient donc plus une todolist + un fil imposés : il
-- contient une LISTE DE SECTIONS, chacune d'un des trois types ci-dessous.
-- Un sous-projet neuf n'a aucune section — rien de vide n'est affiché.
--
-- kind : 'tasks' (cases à cocher) | 'poll' (sondages) | 'discussion'
--
-- ⚠️ UNE SEULE DISCUSSION PAR SOUS-PROJET (demande d'Emilien), et une seule
-- section 'poll' — cette dernière parce que les sondages sont scopés au
-- SOUS-PROJET par le socle commun (scope 'subproject', voir server/lib/
-- polls.js) : deux sections de sondages afficheraient exactement la même
-- liste. Les deux règles sont posées par les index uniques PARTIELS
-- ci-dessous, donc tenues par la base elle-même et pas seulement par un
-- contrôle applicatif — même technique que l'index partiel d'activity_invites
-- sur les invitations 'pending'. Les sections 'tasks', elles, peuvent être en
-- nombre quelconque.
--
-- ⚠️ ORDRE D'AFFICHAGE : la discussion est TOUJOURS en bas du sous-projet,
-- tâches et sondages au-dessus (demande d'Emilien). Ce n'est pas géré par la
-- colonne position — qui ordonne seulement les sections entre elles — mais par
-- le tri sur (kind = 'discussion') d'abord, dans server/lib/subprojects.js, et
-- côté client par l'ordre des blocs dans index.html. La règle reste donc vraie
-- même si une discussion est créée avant des tâches.
--
-- ⚠️ Une section 'poll' ne STOCKE aucun sondage : elle dit seulement « ce
-- sous-projet affiche ses sondages ». Les sondages eux-mêmes appartiennent au
-- socle commun de la discussion "Sondages" (tables polls/poll_options/
-- poll_votes plus bas), accrochés au sous-projet par (scope='subproject',
-- scopeId=sub_projects.id). Aucune deuxième implémentation de sondage n'a été
-- écrite ici.
CREATE TABLE IF NOT EXISTS sub_project_sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subProjectId INTEGER NOT NULL REFERENCES sub_projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  createdBy TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_project_sections_sp ON sub_project_sections(subProjectId, position);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_project_one_discussion
  ON sub_project_sections(subProjectId) WHERE kind = 'discussion';
CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_project_one_poll
  ON sub_project_sections(subProjectId) WHERE kind = 'poll';

-- Backlog de tâches PAS ENCORE révélées d'une section 'tasks' (abonnement
-- Offre 1, 9 septembre 2026). La régénération mensuelle REMPLACE le contenu
-- de cette table pour une section donnée (tout supprimer, tout réinsérer) —
-- jamais les sub_project_items déjà visibles, cochés ou non. Le cron horaire
-- de révélation (server/lib/subscriptioncron.js) consomme cette file dans
-- l'ordre de 'position' à chaque remplacement de tâche cochée.
CREATE TABLE IF NOT EXISTS sub_project_item_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sectionId INTEGER NOT NULL REFERENCES sub_project_sections(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_project_item_queue_section ON sub_project_item_queue(sectionId, position);

-- ===================== SONDAGES (3 septembre 2026) =====================
-- Discussion "Sondages" (11ᵉ discussion). Trois tables NEUVES, purement
-- additives : aucun ALTER TABLE, aucune migration de données, aucune ligne
-- existante touchée. Lire l'en-tête de server/lib/polls.js pour le pourquoi
-- de l'architecture.
--
-- scope / scopeId : le couple qui rend ce mécanisme réutilisable partout sans
-- le recopier. scope dit QUEL type d'endroit héberge le sondage, scopeId
-- lequel précisément :
--   'profile'    -> scopeId = users.id (UUID texte) de l'auteur. Le sondage
--                   défile alors comme un "post" : chez son auteur (zone
--                   Discussion du Profil + « écrire à sa communauté »), dans
--                   le flux Suivi de ses abonnés, et sur sa page de visite de
--                   profil.
--   'subproject' -> scopeId = sub_projects.id (discussion "Sous-projets").
-- scopeId est en TEXT parce que les deux familles d'identifiants du projet
-- cohabitent ici : un UUID texte pour un profil, un entier pour un
-- sous-projet. Toujours écrit via String(scopeId) côté application, pour que
-- la comparaison reste homogène.
--
-- ⚠️ AUCUNE clé étrangère sur scopeId, et c'est VOLONTAIRE : une même colonne
-- ne peut pas référencer deux tables différentes selon la valeur d'une autre
-- colonne. C'est le prix d'un socle générique. La contrepartie est assumée et
-- compensée à deux endroits : (1) le socle refuse tout scope dont la
-- discussion hôte n'a pas enregistré sa garde d'accès (fermé par défaut, voir
-- checkScopeAccess) ; (2) un sondage dont l'hôte a disparu devient
-- inaccessible plutôt que dangereux — sa garde répond « introuvable ». Le seul
-- effet résiduel est une ligne orpheline en base, sans lecteur.
--
-- closesAt : date de clôture optionnelle (fin de la journée choisie, fuseau du
-- processus — voir parseClosesAt). closedAt : clôture anticipée par l'auteur.
-- Un sondage est clos si l'une OU l'autre est atteinte ; rien n'est recalculé
-- ni maintenu en tâche de fond, la clôture est DÉDUITE à la lecture — même
-- principe que le compteur de non-lus d'activity_message_reads, aucun
-- compteur qui puisse dériver.
-- anonymous (3 septembre 2026, demande d'Emilien) : quand il vaut 1, le nom
-- des votants n'est JAMAIS renvoyé par l'API, pour personne — pas même pour
-- l'auteur du sondage. Les comptes et le total, eux, restent soumis à la règle
-- habituelle (visibles une fois qu'on a voté). Le lien vote-personne reste en
-- base dans poll_votes, sans quoi il serait impossible d'empêcher un second
-- vote : anonyme vis-à-vis des autres utilisateurs, pas vis-à-vis de la base.
-- ⚠️ Ce bloc est un littéral de gabarit JavaScript : aucun accent grave ne
-- doit apparaître dans ces commentaires SQL, il refermerait la chaîne et le
-- fichier entier cesserait d'être valide (erreur commise et rattrapée ici).
CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  scopeId TEXT NOT NULL,
  authorId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  multiChoice INTEGER NOT NULL DEFAULT 0,
  anonymous INTEGER NOT NULL DEFAULT 0,
  allowSuggestions INTEGER NOT NULL DEFAULT 0,
  closesAt TEXT,
  closedAt TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_polls_scope ON polls(scope, scopeId, createdAt);
CREATE INDEX IF NOT EXISTS idx_polls_author ON polls(authorId, createdAt);

CREATE TABLE IF NOT EXISTS poll_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pollId INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_poll_options_poll ON poll_options(pollId, position);

-- Une LIGNE PAR (sondage, option, votant) : un vote à choix multiple en pose
-- plusieurs, un vote simple une seule. L'index unique empêche le doublon exact
-- (double clic, requête rejouée) ; la règle « un seul vote par personne, et il
-- est définitif » (choix d'Emilien du 3 septembre 2026) est vérifiée en amont
-- dans votePoll — elle ne peut pas s'exprimer en contrainte SQL sans interdire
-- du même coup le choix multiple.
CREATE TABLE IF NOT EXISTS poll_votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pollId INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  optionId INTEGER NOT NULL REFERENCES poll_options(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  votedAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_poll_vote ON poll_votes(pollId, optionId, userId);
CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_user ON poll_votes(pollId, userId);

-- ===================== FLUX CALENDRIER (4 septembre 2026) =====================
-- Discussion "Calendrier des clotures". Table ADDITIVE : aucune table ni
-- colonne existante n'est touchee, donc CREATE TABLE IF NOT EXISTS suffit et
-- il n'y a aucune migration a jouer. Comme toujours ici, elle n'existe
-- qu'APRES un redemarrage du serveur.
--
-- Un seul flux par personne (choix d'Emilien, cadrage du 4 septembre 2026) :
-- userId est la cle primaire. ON DELETE CASCADE, donc supprimer son compte
-- revoque le flux du meme geste, sans code a ecrire.
--
-- token : 32 octets tires de crypto.randomBytes, en base64url. C'est un jeton
-- PORTEUR : l'URL du flux vaut mot de passe, puisqu'elle est appelee par les
-- serveurs de Google et d'Apple, qui n'ont ni session ni navigateur. Stocke en
-- clair, contrairement au PIN de users.pin : l'utilisateur doit pouvoir
-- RELIRE son URL pour la poser sur un second appareil, ce qu'un hache
-- interdirait. Voir server/lib/calendarfeed.js pour le raisonnement complet.
-- Sa defense est sa longueur et sa revocabilite, pas son stockage.
--
-- lastAccessAt : une date, et rien d'autre — ni adresse IP, ni agent
-- utilisateur, ni journal d'acces. Elle sert uniquement a montrer dans
-- Reglages que l'abonnement est bien relu par le calendrier.
-- ⚠️ Ce bloc est un litteral de gabarit JavaScript : aucun accent grave ne
-- doit apparaitre dans ces commentaires SQL, il refermerait la chaine.
CREATE TABLE IF NOT EXISTS calendar_feed_tokens (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  lastAccessAt TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_calendar_feed_token ON calendar_feed_tokens(token);

-- Activites / poles exclus de l'export calendrier (8 oct. 2026). Par defaut
-- tout est exporte : une ligne = quelque chose de DESACTIVE. poleKey vide =
-- l'activite entiere.
CREATE TABLE IF NOT EXISTS calendar_export_excluded (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL,
  poleKey TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (userId, activityId, poleKey)
);

-- ===================== RAPPELS D'ECHEANCE (4 septembre 2026) =====================
-- Discussion "Calendrier des clotures". Table ADDITIVE : aucune table ni
-- colonne existante n'est touchee. Comme toujours ici, elle n'existe qu'APRES
-- un redemarrage du serveur.
--
-- Memoire des rappels deja envoyes avant la cloture d'un sous-projet
-- (server/lib/duereminders.js). Sans elle, chaque balayage renverrait le meme
-- rappel toutes les 30 minutes.
--
-- La cle porte la DATE DE CLOTURE, volontairement : deplacer l'echeance rearme
-- les rappels, ce qui est le comportement attendu — une nouvelle date est une
-- nouvelle echeance. Et elle porte la PERSONNE : quelqu'un qui rejoint
-- l'activite apres coup recoit quand meme le sien.
--
-- daysBefore : 3 ou 1, les deux seuils choisis par Emilien.
-- ON DELETE CASCADE des deux cotes : supprimer un sous-projet ou un compte
-- nettoie ses rappels sans une ligne de code.
CREATE TABLE IF NOT EXISTS sub_project_due_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subProjectId INTEGER NOT NULL REFERENCES sub_projects(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  closesAt TEXT NOT NULL,
  daysBefore INTEGER NOT NULL,
  sentAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_sub_project_due_reminder
  ON sub_project_due_reminders(subProjectId, userId, closesAt, daysBefore);

-- ===================== PLANNING D'OBJECTIFS ANNUEL (12 septembre 2026) =====================
-- Chantier 1 de la feuille de route produit — voir server/lib/goals.js pour
-- toute la logique et les règles cadrées avec Emilien (propre à chaque
-- activité, jamais à la personne ; objectifs hebdomadaires toujours fixés
-- par l'utilisateur, jamais décomposés automatiquement).
--
-- 14 septembre 2026 (deuxième passage, demande d'Emilien, cadré par
-- AskUserQuestion) : le planning n'est plus UN par activité mais TROIS, un
-- par catégorie fixe (entreprise / communaute / produit — les 3
-- sous-catégories identifiées pour structurer une entreprise, reprises du
-- concept CRM historique Entreprise/Produit/Communauté, voir
-- noesis-timetracker-contexte-technique.md « Origine »). Chaque catégorie a
-- son propre cycle de 13 périodes, sa propre bande de tendance, son propre
-- arbre — trois plannings indépendants plutôt qu'un seul avec une étiquette.
--
-- Une seule ligne par (activité, catégorie), jamais recréée : le jour où
-- l'utilisateur crée son premier objectif sur cette activité pour cette
-- catégorie devient le jour 1 du cycle de 13 périodes de cette catégorie.
CREATE TABLE IF NOT EXISTS activity_goal_plans (
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK(category IN ('entreprise','communaute','produit')),
  startDate TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  PRIMARY KEY (activityId, category)
);

-- Une période de 4 semaines, propre à une (activité, catégorie).
-- periodNumber est la séquence continue de cette catégorie (1, 2, 3...) ;
-- periodIndexInCycle (1 à 13) et cycleIndex (1, 2...) sont dérivés une fois
-- à l'écriture, pour l'affichage. Le grand objectif de la période vit
-- directement sur cette ligne : un seul par période, par construction.
CREATE TABLE IF NOT EXISTS goal_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK(category IN ('entreprise','communaute','produit')),
  periodNumber INTEGER NOT NULL,
  cycleIndex INTEGER NOT NULL,
  periodIndexInCycle INTEGER NOT NULL,
  startDate TEXT NOT NULL,
  endDate TEXT NOT NULL,
  mainGoalText TEXT NOT NULL DEFAULT '',
  mainGoalEstimateMinutes INTEGER,
  mainGoalEstimateSource TEXT,
  mainGoalEstimateConfidence REAL,
  mainGoalStatus TEXT,
  -- Rempli une seule fois, quand le bilan automatique de cette période a été
  -- publié dans le fil de discussion de l'activité (envoi AUTOMATIQUE,
  -- décision d'Emilien du 12 septembre 2026, pas un bouton "Partager") —
  -- empêche un balayage ultérieur de le republier.
  bilanPostedAt TEXT,
  createdAt TEXT NOT NULL,
  UNIQUE(activityId, category, periodNumber)
);
CREATE INDEX IF NOT EXISTS idx_goal_periods_activity ON goal_periods(activityId, category, periodNumber);

-- 3 objectifs hebdomadaires par période, chacun rattaché à une semaine
-- précise (1 à 4) de sa période. Fixés INDÉPENDAMMENT par l'utilisateur — ce
-- projet ne génère jamais leur texte à partir du grand objectif.
--
-- assignedUserId (14 septembre 2026, demande d'Emilien) : un objectif
-- hebdomadaire peut être confié à UN membre de l'activité, pour répartir le
-- travail par personne à travers les 3 catégories. Le grand objectif de
-- période, lui, reste collectif (pas de colonne d'assignation sur
-- goal_periods) — même principe que Sous-projets : le plan appartient à
-- l'activité, seules ses tâches se répartissent.
--
-- Report automatique (12 septembre 2026) : un objectif non atteint à la fin
-- de sa semaine se déplace vers la semaine suivante plutôt que de simplement
-- disparaître. carriedOverFromId/carriedToId tracent ce déplacement dans les
-- deux sens plutôt qu'une mutation en place, pour que l'historique du bilan
-- reste lisible (l'ancien objectif reste visible, marqué non atteint, avec
-- un lien vers celui qui le poursuit). Un objectif reporté garde son
-- assignedUserId d'origine (copié à la création de la copie reportée).
CREATE TABLE IF NOT EXISTS goal_weekly (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  periodId INTEGER NOT NULL REFERENCES goal_periods(id) ON DELETE CASCADE,
  weekIndex INTEGER NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  estimateMinutes INTEGER,
  estimateSource TEXT,
  estimateConfidence REAL,
  status TEXT,
  assignedUserId TEXT REFERENCES users(id) ON DELETE SET NULL,
  carriedOverFromId INTEGER REFERENCES goal_weekly(id),
  carriedToId INTEGER REFERENCES goal_weekly(id),
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_goal_weekly_period ON goal_weekly(periodId, weekIndex);
CREATE INDEX IF NOT EXISTS idx_goal_weekly_assignee ON goal_weekly(assignedUserId);

-- 14 septembre 2026 (troisième passage, demande d'Emilien) : plusieurs
-- membres de l'activité peuvent travailler sur un même objectif périodique
-- (ex-« grand objectif ») — contrairement à l'objectif hebdomadaire, qui
-- reste à UN SEUL assigné (assignedUserId ci-dessus). D'où une table de
-- jointure plutôt qu'une colonne : table neuve, jamais présente dans un
-- schéma antérieur, donc CREATE TABLE IF NOT EXISTS suffit ici (pas besoin
-- de passer par migrateGoalsCategorySchema()).
CREATE TABLE IF NOT EXISTS goal_period_assignees (
  periodId INTEGER NOT NULL REFERENCES goal_periods(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (periodId, userId)
);
CREATE INDEX IF NOT EXISTS idx_goal_period_assignees_period ON goal_period_assignees(periodId);

-- 15 septembre 2026 (discussion "Objectifs — D : Calendrier & intégrations") :
-- rappels push avant la fin d'une période d'objectif — 3 jours avant, puis
-- la veille (demande d'Emilien : « mêmes seuils que sous-projets »). Mémoire
-- des rappels déjà envoyés, même structure/même raisonnement EXACTEMENT que
-- sub_project_due_reminders ci-dessus (voir server/lib/duereminders.js) :
-- la clé porte la DATE DE FIN (une période recalculée réarme les rappels) et
-- la PERSONNE (qui rejoint l'activité après coup reçoit quand même le sien).
-- Table neuve, jamais présente dans un schéma antérieur : CREATE TABLE IF
-- NOT EXISTS suffit, comme goal_period_assignees ci-dessus (pas besoin de
-- migrateGoalsCategorySchema()). Table conservée (données intactes) : les rappels de fin de période ont été supprimés le 7 nov. 2026, plus rien ne l'alimente.
CREATE TABLE IF NOT EXISTS goal_period_due_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  periodId INTEGER NOT NULL REFERENCES goal_periods(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endDate TEXT NOT NULL,
  daysBefore INTEGER NOT NULL,
  sentAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_goal_period_due_reminder
  ON goal_period_due_reminders(periodId, userId, endDate, daysBefore);

-- 15 septembre 2026 (discussion Objectifs — B, cadré avec Emilien via
-- AskUserQuestion — voir noesis-timetracker-objectifs.md) : catégories
-- personnalisables PAR ACTIVITÉ. Gratuit pour tous (Offre1 reste
-- l'accompagnement humain, pas un verrou technique) — plafond à 3
-- catégories maximum par activité.
--
-- Une activité SANS AUCUNE ligne ici continue d'utiliser les 3 catégories
-- fixes historiques (CATEGORIES/CATEGORY_LABELS dans server/lib/goals.js)
-- sans aucun changement de comportement — c'est le cas de toute activité
-- tant que personne n'a explicitement activé la personnalisation dessus.
--
-- Activer la personnalisation (POST .../goals/categories/activate) est
-- TABLE RASE : ça ne reprend RIEN des 3 catégories fixes, l'activité repart
-- sur 1 seule catégorie personnalisée. Les périodes déjà créées sous les
-- anciennes catégories fixes restent en base et consultables, mais gelées
-- (plus jamais actives pour cette activité) — voir frozenCategoriesForActivity
-- dans server/lib/goals.js.
--
-- key : identifiant court et stable, unique PAR ACTIVITÉ seulement (pas
-- globalement) — jamais réutilisé pour cette activité même après un retrait
-- (retrait = removedAt posé, jamais de suppression physique de la ligne :
-- même principe de gel que le reste du projet pour ne jamais faire hériter
-- une nouvelle catégorie de l'historique figé d'une catégorie retirée qui
-- porterait la même clé). C'est ce "key" qui est stocké tel quel dans
-- activity_goal_plans.category / goal_periods.category une fois la
-- personnalisation activée — voir la migration goalsCategoryCheckStillHardcoded()
-- plus bas qui retire la contrainte CHECK figée à exactement 3 valeurs sur
-- ces deux tables, remplacée par une validation applicative par activité.
-- color : couleur choisie dans l'une des deux palettes de thème existantes
-- (server/lib/theme.js), comme pour les couleurs d'activité — pas de
-- ré-appariement par thème pour chaque visiteur (nuance connue, signalée
-- dans noesis-timetracker-objectifs.md, non demandée par Emilien).
--
-- description : colonne ajoutée le 25 septembre 2026 par ALTER TABLE plus
-- bas dans ce fichier (voir son commentaire) — absente de ce CREATE TABLE
-- d'origine pour ne pas retoucher une définition déjà en production, même
-- convention que parentKey ci-dessous.
CREATE TABLE IF NOT EXISTS activity_goal_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  color TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  removedAt TEXT,
  UNIQUE(activityId, key)
);
CREATE INDEX IF NOT EXISTS idx_activity_goal_categories_activity ON activity_goal_categories(activityId, removedAt, position);

-- ===================== ABONNEMENT — OFFRE 1 (9 septembre 2026) =====
-- Pivot du 9 septembre : achat ponctuel -> abonnement Stripe récurrent PAR
-- ACTIVITÉ (20$/mois, prix unique). L'ancienne table offer_checkouts (voir
-- git log si besoin) existait pour contourner la limite de metadata Stripe
-- (50 clés / 500 caractères) quand les réponses de formulaire devaient
-- transiter par la Checkout Session. Elle disparaît (DROP dans les
-- migrations plus bas) : les formulaires sont maintenant des ressources
-- PERSISTANTES (activity_forms / client_profile_forms ci-dessous), jamais
-- transportées par le paiement — seul un activityId (un entier) tient en
-- metadata, sans indirection nécessaire.
--
-- Les 3 formulaires PAR ACTIVITÉ : Découverte du projet, Moyens de
-- réalisation, Stratégie de développement. Jamais recréés — un client les
-- modifie, il ne les "resoumet" jamais de zéro. 'kind' générique plutôt que
-- 3 tables séparées, même logique que sub_project_sections.kind plus haut.
-- Contenu de 'answers' volontairement non structuré (questions encore
-- provisoires côté client au 9 septembre 2026).
CREATE TABLE IF NOT EXISTS activity_forms (
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  answers TEXT NOT NULL DEFAULT '{}',
  updatedBy TEXT REFERENCES users(id) ON DELETE SET NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (activityId, kind)
);

-- Le 4e formulaire, Profil client : UN SEUL par personne, partagé entre
-- TOUTES ses activités abonnées (pas un par activité, contrairement aux
-- trois ci-dessus).
CREATE TABLE IF NOT EXISTS client_profile_forms (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  answers TEXT NOT NULL DEFAULT '{}',
  updatedAt TEXT NOT NULL
);

-- Un abonnement Stripe par (activité, personne) depuis le pivot "pool
-- partagé" ci-dessous. 'status' reflète tel quel le statut Stripe
-- (active/past_due/canceled/incomplete/trialing...) — jamais réinterprété
-- ici, pour rester synchronisable d'un simple copier des événements webhook
-- sans traduction.
--
-- ⚠️ Ne porte PLUS lastRoadmapGeneratedAt (retiré du schéma de base ici, mais
-- pas migré hors des bases existantes — voir columnExists plus bas) : cette
-- notion n'a de sens qu'à l'échelle de l'ACTIVITÉ depuis que plusieurs
-- personnes peuvent y être abonnées en parallèle, elle vit désormais dans
-- activity_billing_cycles, juste en dessous.
--
-- Index unique PARTIEL plutôt que UNIQUE brut sur (activityId, userId) :
-- permet de garder l'historique si quelqu'un se désabonne puis se réabonne,
-- tout en garantissant qu'une MÊME PERSONNE n'a jamais deux abonnements
-- "vivants" en même temps sur la MÊME activité — même technique que
-- uniq_invite_pending plus haut.
--
-- ⚠️ Pivot "pool partagé" (9 septembre 2026) : cet index portait auparavant
-- sur (activityId) seul, une activité ne pouvant avoir qu'UN SEUL abonnement
-- vivant. Désormais plusieurs membres d'une même activité peuvent s'abonner
-- en parallèle (chacun ajoute son propre incrément au budget de
-- renouvellement, voir server/lib/offerquota.js) — seule la RÉPÉTITION par la
-- même personne sur la même activité reste interdite. Voir la migration
-- plus bas pour une base déjà créée avec l'ancien index.
CREATE TABLE IF NOT EXISTS activity_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stripeCustomerId TEXT NOT NULL,
  stripeSubscriptionId TEXT NOT NULL UNIQUE,
  stripePriceId TEXT NOT NULL,
  status TEXT NOT NULL,
  currentPeriodStart TEXT,
  currentPeriodEnd TEXT,
  createdAt TEXT NOT NULL,
  canceledAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_activity_subscriptions_activity ON activity_subscriptions(activityId);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_activity_subscription_live ON activity_subscriptions(activityId, userId)
  WHERE status IN ('active', 'past_due', 'trialing', 'incomplete');

-- Requêtes de consentement parental en attente, pour un souscripteur de
-- 16-17 ans à l'Offre 1 (point 5 du volet Légal du chantier paiement/
-- abonnements, cadré le 13 septembre 2026, codé le 14 — voir
-- server/lib/parentalconsent.js). Une ligne par tentative de souscription
-- déclarée comme mineure : le token n'est JAMAIS renvoyé à l'acheteur,
-- seulement au représentant légal, par courriel. Distincte de
-- activity_subscriptions : cette table existe même si l'abonnement Stripe
-- n'a jamais lieu (représentant légal qui ne confirme jamais).
--
-- Volontairement PAS de colonne téléphone/adresse/pièce d'identité pour le
-- représentant légal — minimisation Loi 25 (point 2 du volet Légal) : seuls
-- le nom et le courriel sont nécessaires au mécanisme retenu (Option A du
-- cadrage : lien de confirmation par courriel, pas de vérification
-- d'identité — cohérent avec l'absence de vérification d'identité déjà
-- pratiquée ailleurs dans l'application).
CREATE TABLE IF NOT EXISTS parental_consent_requests (
  token TEXT PRIMARY KEY,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guardianName TEXT NOT NULL,
  guardianEmail TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  confirmedAt TEXT,
  consumedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_parental_consent_requests_activity_user ON parental_consent_requests(activityId, userId);

-- Cycle mensuel PAR ACTIVITÉ (pool partagé, 9 septembre 2026) : remplace
-- l'ancien activity_subscriptions.lastRoadmapGeneratedAt, qui n'avait de sens
-- que tant qu'une activité portait AU PLUS UN abonnement. Le rythme de
-- régénération/reset de quota est désormais une propriété de l'ACTIVITÉ, pas
-- d'un abonnement individuel — chaque abonné a sa propre date de facturation
-- Stripe, mais un seul cycle de feuille de route/quota pour tout le monde.
--
-- cycleStart/cycleEnd ne sont JAMAIS lus depuis Stripe : posés à l'activation
-- (cycleEnd = +1 mois), puis ré-ancrés sur le moment RÉEL de chaque
-- régénération réussie (cycleStart = now, cycleEnd = now + 1 mois) plutôt que
-- calculés en cascade depuis l'ancien cycleEnd — voir
-- server/lib/offerquota.js::advanceCycle. Ça évite un rattrapage en rafale
-- (plusieurs régénérations la même nuit) si une activité reste gelée
-- (liveSubscriberCount = 0, voir dueActivities) plusieurs mois avant qu'un
-- nouvel abonné ne la réactive.
CREATE TABLE IF NOT EXISTS activity_billing_cycles (
  activityId INTEGER PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
  cycleStart TEXT NOT NULL,
  cycleEnd TEXT NOT NULL,
  lastRoadmapGeneratedAt TEXT
);

-- Idempotence des webhooks Stripe, À LA MANIÈRE RECOMMANDÉE PAR STRIPE
-- LUI-MÊME : dédoublonner sur l'id de l'ÉVÉNEMENT (garanti unique par
-- Stripe), pas sur un objet métier "en cours de traitement" comme le faisait
-- l'ancien offer_checkouts.claimForProcessing. Couvre tous les types
-- d'événements qu'on écoute désormais (checkout.session.completed,
-- invoice.paid, customer.subscription.updated/deleted), pas seulement le
-- paiement initial.
CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  receivedAt TEXT NOT NULL,
  processedAt TEXT,
  error TEXT
);
`);

// ===================== MIGRATIONS LÉGÈRES =====================
// Ajoute les colonnes/tables manquantes sur une base déjà créée par une
// version précédente, sans perdre les données déjà présentes.

function columnExists(table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
}
function tableExists(table) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(table);
}
function genToken() {
  return crypto.randomBytes(9).toString('base64url');
}

// Filet de sécurité résiduel pour le passage aux 3 catégories du volet
// Objectifs (voir migrateGoalsCategorySchema() tout en haut du fichier, qui
// fait le vrai travail de reset AVANT le gros bloc CREATE TABLE/INDEX) : si
// jamais goal_weekly existe déjà au nouveau schéma (colonne category
// présente) mais sans assignedUserId — ne devrait pas arriver en pratique,
// les deux colonnes étant pousées ensemble — on l'ajoute proprement plutôt
// que de planter.
if (tableExists('goal_weekly') && !columnExists('goal_weekly', 'assignedUserId')) {
  db.exec('ALTER TABLE goal_weekly ADD COLUMN assignedUserId TEXT REFERENCES users(id) ON DELETE SET NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_goal_weekly_assignee ON goal_weekly(assignedUserId)');
}

// 7 oct. 2026 : report du grand objectif périodique non atteint vers la période suivante
// (jumeau de goal_weekly.carriedOverFromId/carriedToId). Voir server/lib/goalscarryover.js.
if (tableExists('goal_periods') && !columnExists('goal_periods', 'carriedOverFromId')) {
  db.exec('ALTER TABLE goal_periods ADD COLUMN carriedOverFromId INTEGER');
  db.exec('ALTER TABLE goal_periods ADD COLUMN carriedToId INTEGER');
}

if (!columnExists('users', 'pin')) {
  db.exec('ALTER TABLE users ADD COLUMN pin TEXT');
}

if (!columnExists('users', 'theme')) {
  db.exec("ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'dark'");
}

if (!columnExists('users', 'shareProfile')) {
  db.exec('ALTER TABLE users ADD COLUMN shareProfile INTEGER NOT NULL DEFAULT 0');
}

if (!columnExists('users', 'avatar')) {
  db.exec('ALTER TABLE users ADD COLUMN avatar TEXT');
}

if (!columnExists('users', 'lastName')) {
  db.exec('ALTER TABLE users ADD COLUMN lastName TEXT');
}
if (!columnExists('users', 'phone')) {
  db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
}
if (!columnExists('users', 'email')) {
  db.exec('ALTER TABLE users ADD COLUMN email TEXT');
}

// Unicité de l'email (parcours d'achat, 8 septembre 2026) : un paiement
// Stripe doit se relier à UN SEUL compte, or rien n'empêchait jusqu'ici deux
// profils de partager la même adresse. Index PARTIEL (WHERE email IS NOT
// NULL AND email != '') pour ne jamais bloquer les comptes sans email
// (obligatoire seulement depuis le 29 août 2026, voir plus haut) ; COLLATE
// NOCASE pour que A@b.com et a@b.com comptent comme le même compte.
//
// Enveloppé dans un try/catch, volontairement : si des doublons existent
// déjà en base (aucune contrainte ne les a empêchés jusqu'ici), on ne veut
// pas empêcher le serveur de démarrer pour autant — l'index n'est alors
// simplement pas posé, avec un avertissement en log, en attendant un
// nettoyage manuel des doublons.
try {
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_user_email
    ON users(email COLLATE NOCASE) WHERE email IS NOT NULL AND email != ''
  `);
} catch (e) {
  console.warn('[migration] index unique users.email non posé (doublons existants ?) :', e && e.message);
}

// Langue de l'interface (voir le commentaire sur la colonne plus haut).
// Le backfill vers 'fr' est DANS le bloc de création de la colonne, et
// nulle part ailleurs : il ne doit s'exécuter qu'une seule fois, au tout
// premier démarrage suivant cette mise à jour, pour les profils qui
// existaient déjà (Emilien, Gaspard). Un profil créé APRÈS démarre en 'en'
// (défaut de la colonne + INSERT explicite dans POST /profile) et ne doit
// évidemment jamais être rebasculé en français à chaque redémarrage.
if (!columnExists('users', 'lang')) {
  db.exec("ALTER TABLE users ADD COLUMN lang TEXT NOT NULL DEFAULT 'en'");
  db.exec("UPDATE users SET lang = 'fr'");
}

// contactShareEmail / contactSharePhone (voir le commentaire sur ces
// colonnes plus haut, sur CREATE TABLE users) : purement additif, DEFAULT 0
// pour les deux — un profil existant avant ce changement garde son contact
// masqué tant qu'il ne l'active pas explicitement depuis Réglages > Identité.
if (!columnExists('users', 'contactShareEmail')) {
  db.exec('ALTER TABLE users ADD COLUMN contactShareEmail INTEGER NOT NULL DEFAULT 0');
}
if (!columnExists('users', 'contactSharePhone')) {
  db.exec('ALTER TABLE users ADD COLUMN contactSharePhone INTEGER NOT NULL DEFAULT 0');
}
if (!columnExists('users', 'stripeCustomerId')) {
  db.exec('ALTER TABLE users ADD COLUMN stripeCustomerId TEXT');
}

// Déconnexion de tous les appareils (7 septembre 2026, discussion "Sécurité
// — Réglages utilisateur", server/lib/session.js). Le témoin de session
// (chantier 1, 6 septembre) est auto-suffisant, sans registre en base — donc
// aucun moyen de révoquer UNE session précise. Cette colonne permet de
// révoquer TOUTES les sessions d'un utilisateur d'un coup : chaque témoin
// signé embarque la valeur de sessionEpoch au moment où il a été posé ;
// l'incrémenter (bumpSessionEpoch) invalide instantanément tous les témoins
// déjà émis. DEFAULT 0, purement additive comme les migrations ci-dessus :
// un témoin déjà en circulation avant ce déploiement (qui n'a pas de champ
// epoch du tout) est traité comme epoch 0 par server/lib/session.js, donc ce
// déploiement lui-même ne déconnecte personne.
if (!columnExists('users', 'sessionEpoch')) {
  db.exec('ALTER TABLE users ADD COLUMN sessionEpoch INTEGER NOT NULL DEFAULT 0');
}

// Prénom/pseudo en double, distingués par nom de famille (8 septembre 2026,
// discussion "Connexion / Création de compte", décision explicite d'Emilien
// — cadrage AskUserQuestion avant ce changement). Avant ce jour, "name" avait
// "UNIQUE" en base ET côté serveur (POST /profile refusait tout prénom déjà
// pris, quel que soit le nom de famille) : deux personnes ne pouvaient donc
// jamais partager le même prénom, ce qui rendait la confusion à la
// reconnexion (l'objet de ce chantier) impossible dans les faits, mais
// obligeait aussi tout le monde à choisir un pseudo unique dans toute
// l'application — contraignant à mesure que la base d'utilisateurs grandit.
// Nouvelle règle : c'est la PAIRE (prénom, nom de famille) qui doit être
// unique, plus le prénom seul — voir la nouvelle vérification dans
// POST /profile (server/routes/profile.js) et le nouvel index unique juste
// en dessous. SQLite ne retire jamais une contrainte UNIQUE existante avec
// un simple ALTER TABLE ADD COLUMN : comme pour "activities" plus bas dans
// ce fichier (même motif, méthode identique), on détecte l'ancienne
// contrainte et on reconstruit la table sans elle, en conservant les id (les
// autres tables référencent "users" par son id, jamais par son nom, donc
// rien d'autre à toucher) et toutes les colonnes existantes, y compris
// celles ajoutées par les migrations ci-dessus (lastName, phone, email,
// lang, contactShareEmail, contactSharePhone, sessionEpoch).
function usersNameStillGloballyUnique() {
  var row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  return !!(row && row.sql && /\bname\s+TEXT\s+NOT\s+NULL\s+UNIQUE\b/i.test(row.sql));
}

if (usersNameStillGloballyUnique()) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE users_rebuild (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        lastName TEXT,
        phone TEXT,
        email TEXT,
        color TEXT NOT NULL DEFAULT '#674EA7',
        createdAt TEXT NOT NULL,
        pin TEXT,
        theme TEXT NOT NULL DEFAULT 'dark',
        shareProfile INTEGER NOT NULL DEFAULT 0,
        avatar TEXT,
        lang TEXT NOT NULL DEFAULT 'en',
        contactShareEmail INTEGER NOT NULL DEFAULT 0,
        contactSharePhone INTEGER NOT NULL DEFAULT 0,
        sessionEpoch INTEGER NOT NULL DEFAULT 0
      )
    `);
    db.exec(`
      INSERT INTO users_rebuild (id, name, lastName, phone, email, color, createdAt, pin, theme, shareProfile, avatar, lang, contactShareEmail, contactSharePhone, sessionEpoch)
      SELECT id, name, lastName, phone, email, color, createdAt, pin, theme, shareProfile, avatar, lang, contactShareEmail, contactSharePhone, sessionEpoch FROM users
    `);
    db.exec('DROP TABLE users');
    db.exec('ALTER TABLE users_rebuild RENAME TO users');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// Unicité prénom + nom de famille, à la place de l'ancienne unicité du seul
// prénom (voir ci-dessus). COLLATE NOCASE pour rester cohérent avec les
// comparaisons déjà faites ailleurs (POST /profile, GET /users).
// ⚠️ Limite connue et acceptée : SQLite ne considère jamais deux NULL comme
// égaux dans un index UNIQUE, donc deux profils qui auraient CHACUN un nom
// de famille NULL ne seraient pas bloqués par cet index. Seuls les profils
// créés avant le 29 août 2026 (Emilien, Gaspard) peuvent être dans ce cas :
// tout profil créé depuis exige un nom de famille non vide (POST /profile).
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uniq_user_name_lastname ON users(name COLLATE NOCASE, lastName COLLATE NOCASE)');

// Blocage persistant du code PIN (3 échecs => 30 min), voir server/lib/auth.js.
// Placé APRÈS la reconstruction de `users` ci-dessus (qui recopie des colonnes fixes).
if (!columnExists('users', 'pinFailCount')) {
  db.exec('ALTER TABLE users ADD COLUMN pinFailCount INTEGER NOT NULL DEFAULT 0');
}
// Mot de passe fort (26 oct. 2026) : 0 = ancien code à 4-6 chiffres (changement exigé à la prochaine connexion), 1 = mot de passe fort.
// Type de compte choisi à la création (26 oct. 2026) : 'individu' (défaut) ou 'entreprise'.
if (!columnExists('users', 'accountType')) {
  db.exec("ALTER TABLE users ADD COLUMN accountType TEXT NOT NULL DEFAULT 'individu'");
}
// Compte entreprise : « n'afficher que le nom du responsable » (30 oct. 2026). Tant que l'option est active, `name` porte le nom du responsable
// (ce que voient tous les autres) ; le vrai nom de l'entreprise (companyName) et celui du responsable (managerName) ne sont lus que par le titulaire.
if (!columnExists('users', 'hideCompany')) {
  db.exec('ALTER TABLE users ADD COLUMN hideCompany INTEGER NOT NULL DEFAULT 0');
  db.exec('ALTER TABLE users ADD COLUMN companyName TEXT');
  db.exec('ALTER TABLE users ADD COLUMN managerName TEXT');
}
// Parcours d'arrivée (9 déc. 2026) : type de profil choisi, et étape en cours ('profil' | 'details' | 'faceid' | 'ia' | 'activites') ; NULL = terminé (tous les comptes existants).
// 12 déc. 2026 : début de l'arrivée (✕ depuis Profil = retour à zéro de ce que l'arrivée a créé). Additif, idempotent.
if (!columnExists('users', 'onboardingStartedAt')) db.exec('ALTER TABLE users ADD COLUMN onboardingStartedAt TEXT');
// 12 déc. 2026 : précision du profil (statut d'« Affaires » : entreprise | independant | autre ; texte libre de « Autre »). Additif.
if (!columnExists('users', 'profileDetail')) db.exec('ALTER TABLE users ADD COLUMN profileDetail TEXT');
// 12 déc. 2026 : domaine de l'entreprise saisi à Détails (liste fermée validée par le serveur). Additif.
// 12 déc. 2026 : adresse facultative saisie à Détails (texte libre, jamais bloquante ; préparation des communautés). Additif.
if (!columnExists('users', 'address')) db.exec('ALTER TABLE users ADD COLUMN address TEXT');
if (!columnExists('users', 'companyDomain')) db.exec('ALTER TABLE users ADD COLUMN companyDomain TEXT');
if (!columnExists('users', 'profileType')) {
  db.exec('ALTER TABLE users ADD COLUMN profileType TEXT');
  db.exec('ALTER TABLE users ADD COLUMN onboardingStep TEXT');
}
if (!columnExists('users', 'passwordStrong')) {
  db.exec('ALTER TABLE users ADD COLUMN passwordStrong INTEGER NOT NULL DEFAULT 0');
}
// Clés d'accès (Face ID, 26 oct. 2026) : identifiant public et clé publique seulement, aucun secret. Défis à usage unique (hachés, 2 min).
// Mot de passe oublié (26 oct. 2026) : empreintes de jetons à usage unique (1 h), jamais le jeton lui-même.
db.exec(`
CREATE TABLE IF NOT EXISTS password_resets (
  tokenHash TEXT PRIMARY KEY,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(userId);
`);
// Connexion par code (10 déc. 2026) : un code à 6 chiffres envoyé au courriel, jamais gardé en clair (empreinte salée), 10 min, 5 essais.
db.exec(`
CREATE TABLE IF NOT EXISTS email_codes (
  email TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'login',
  salt TEXT NOT NULL,
  codeHash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  PRIMARY KEY (email, purpose)
);
`);
// Téléphone vérifié (11 déc. 2026) : numéro au format international confirmé par un code reçu par texto ; il sert à refaire le mot de passe. Colonne additive, migration idempotente.
if (!columnExists('users', 'phoneVerifiedAt')) {
  db.exec('ALTER TABLE users ADD COLUMN phoneVerifiedAt TEXT');
}
// Codes reçus par texto (clé = usage:numéro) : empreinte salée (vide quand le fournisseur Twilio Verify garde le code), 5 essais, 10 min, usage unique.
db.exec(`
CREATE TABLE IF NOT EXISTS sms_codes (
  key TEXT PRIMARY KEY,
  salt TEXT NOT NULL DEFAULT '',
  codeHash TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL
);
`);
db.exec(`
CREATE TABLE IF NOT EXISTS user_passkeys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credentialId TEXT NOT NULL UNIQUE,
  publicKey TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT NOT NULL DEFAULT '',
  deviceType TEXT NOT NULL DEFAULT '',
  backedUp INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT '',
  rpId TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  lastUsedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_passkeys_user ON user_passkeys(userId);
CREATE TABLE IF NOT EXISTS passkey_challenges (
  challengeHash TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('register','login')),
  bindHash TEXT NOT NULL DEFAULT '',
  expiresAt TEXT NOT NULL
);
`);
if (!columnExists('users', 'pinLockedUntil')) {
  db.exec('ALTER TABLE users ADD COLUMN pinLockedUntil TEXT');
}

// Vote anonyme (3 septembre 2026, demande d'Emilien). Migration purement
// additive, comme toutes celles de ce bloc : DEFAULT 0, donc tout sondage créé
// avant ce jour reste nominatif — le comportement d'un sondage déjà publié ne
// change pas sous les pieds de ceux qui y ont voté.
// La table `polls` n'existe que depuis la veille de cette ligne ; l'ALTER ne
// sert donc qu'aux bases démarrées dans l'intervalle, mais il est nécessaire :
// sans lui, une base créée hier planterait à l'INSERT.
if (tableExists('polls') && !columnExists('polls', 'anonymous')) {
  db.exec('ALTER TABLE polls ADD COLUMN anonymous INTEGER NOT NULL DEFAULT 0');
}

// Reponses libres proposees par les votants (3 septembre 2026, demande
// d'Emilien). Migration additive, DEFAULT 0 : un sondage deja publie garde
// exactement les reponses avec lesquelles il a ete cree.
// Consequence a connaitre : quand elle vaut 1, une ligne de poll_options peut
// apparaitre APRES la creation du sondage, ajoutee par un votant au moment de
// son vote (voir votePoll dans server/lib/polls.js). La table ne garde pas qui
// l'a proposee : le vote qui l'accompagne le dit deja, et sur un sondage
// anonyme il ne faut surtout pas d'autre trace.
if (tableExists('polls') && !columnExists('polls', 'allowSuggestions')) {
  db.exec('ALTER TABLE polls ADD COLUMN allowSuggestions INTEGER NOT NULL DEFAULT 0');
}

// Le partage de profil (shareProfile) est devenu obligatoire pour tout le
// monde : plus aucune interface ne permet de le désactiver (voir le
// commentaire sur la colonne plus haut), donc on aligne aussi les profils
// déjà existants qui l'avaient encore à 0 avant ce changement. Pas une
// migration de schéma (la colonne existe déjà depuis plus haut) : une simple
// mise à jour de données, réexécutée sans effet à chaque démarrage une fois
// tous les profils alignés (même pattern que le nettoyage de
// running_timers un peu plus bas).
db.exec('UPDATE users SET shareProfile = 1 WHERE shareProfile = 0');

// Passage aux palettes de couleurs par thème : toute couleur d'activité déjà
// enregistrée qui ne fait partie d'AUCUNE des deux palettes (dark/light) est
// reclassée une bonne fois vers la couleur la plus proche de la palette
// sombre — le thème par défaut de tous les profils, existants compris, juste
// après la migration ci-dessus. Idempotent : ne touche plus rien une fois
// que toutes les couleurs sont dans une des deux palettes.
var legacyColors = db.prepare('SELECT activityId, userId, color FROM activity_members').all()
  .filter(function (m) { return !isInPalette(m.color, 'dark') && !isInPalette(m.color, 'light'); });
if (legacyColors.length > 0) {
  var updateMemberColor = db.prepare('UPDATE activity_members SET color = ? WHERE activityId = ? AND userId = ?');
  legacyColors.forEach(function (m) {
    updateMemberColor.run(nearestPaletteColor(m.color, 'dark'), m.activityId, m.userId);
  });
}

// Ordre personnel des activités dans le volet (5 septembre 2026, demande
// d'Emilien : appui long → glisser pour réordonner, exactement comme pour
// les sous-projets). PERSONNEL, comme la couleur juste au-dessus : chacun
// range ses activités dans l'ordre qui l'arrange, sans effet sur les autres
// membres d'une activité partagée. Migration additive : DEFAULT 0, puis
// backfill au même ordre que l'ancien tri fixe (ORDER BY a.id) pour ne rien
// bouger à l'affichage tant que personne n'a réordonné manuellement.
if (!columnExists('activity_members', 'position')) {
  db.exec('ALTER TABLE activity_members ADD COLUMN position INTEGER NOT NULL DEFAULT 0');
  var membersToOrder = db.prepare('SELECT activityId, userId FROM activity_members ORDER BY userId, activityId').all();
  var setMemberPosition = db.prepare('UPDATE activity_members SET position = ? WHERE activityId = ? AND userId = ?');
  var posUserId = null, posIndex = 0;
  membersToOrder.forEach(function (m) {
    if (m.userId !== posUserId) { posUserId = m.userId; posIndex = 0; }
    setMemberPosition.run(posIndex, m.activityId, m.userId);
    posIndex++;
  });
}
if (!columnExists('running_timers', 'activityId')) {
  db.exec('ALTER TABLE running_timers ADD COLUMN activityId INTEGER REFERENCES activities(id)');
}
if (!columnExists('running_timers', 'note')) {
  db.exec("ALTER TABLE running_timers ADD COLUMN note TEXT DEFAULT ''");
}
db.exec('DELETE FROM running_timers WHERE activityId IS NULL');

// Passage au modèle "activités personnelles" : ajoute ownerId/shareToken/
// createdAt aux activités existantes, crée activity_members, et déduit une
// appartenance raisonnable pour les activités déjà créées (propriétaire =
// celui qui a le plus de sessions dessus, ou le premier à avoir choisi une
// couleur personnelle ; membres = union des deux).
if (!columnExists('activities', 'ownerId')) {
  db.exec('ALTER TABLE activities ADD COLUMN ownerId TEXT REFERENCES users(id)');
}
if (!columnExists('activities', 'shareToken')) {
  db.exec('ALTER TABLE activities ADD COLUMN shareToken TEXT');
}
if (!columnExists('activities', 'createdAt')) {
  db.exec("ALTER TABLE activities ADD COLUMN createdAt TEXT NOT NULL DEFAULT ''");
}

// deletedAt : posée quand la dernière personne qui suivait cette activité la
// supprime pour elle-même en choisissant de GARDER son historique — la ligne
// ne peut pas être effacée (time_entries y fait toujours référence), donc on
// la masque partout à la place (voir server/routes/activities.js, DELETE
// /activities/:id). NULL dans tous les autres cas.
if (!columnExists('activities', 'deletedAt')) {
  db.exec('ALTER TABLE activities ADD COLUMN deletedAt TEXT');
}

var hadOldColors = tableExists('user_activity_colors');

var activitiesNeedingOwner = db.prepare('SELECT * FROM activities WHERE ownerId IS NULL').all();
if (activitiesNeedingOwner.length > 0) {
  var countEntriesByUser = db.prepare('SELECT userId, COUNT(*) AS n FROM time_entries WHERE activityId = ? GROUP BY userId ORDER BY n DESC LIMIT 1');
  var entryUsersFor = db.prepare('SELECT DISTINCT userId FROM time_entries WHERE activityId = ?');
  var colorUsersFor = hadOldColors ? db.prepare('SELECT DISTINCT userId FROM user_activity_colors WHERE activityId = ?') : null;
  var oldColorFor = hadOldColors ? db.prepare('SELECT color FROM user_activity_colors WHERE activityId = ? AND userId = ?') : null;
  var insertMember = db.prepare('INSERT OR IGNORE INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)');
  var now = new Date().toISOString();

  function pickOwnerFor(activityId) {
    var byEntries = countEntriesByUser.get(activityId);
    if (byEntries) return byEntries.userId;
    if (colorUsersFor) {
      var byColor = colorUsersFor.all(activityId)[0];
      if (byColor) return byColor.userId;
    }
    return null;
  }
  function candidateMembersFor(activityId) {
    var ids = entryUsersFor.all(activityId).map(function (r) { return r.userId; });
    if (colorUsersFor) ids = ids.concat(colorUsersFor.all(activityId).map(function (r) { return r.userId; }));
    return Array.from(new Set(ids));
  }

  db.exec('BEGIN');
  try {
    activitiesNeedingOwner.forEach(function (a) {
      var ownerId = pickOwnerFor(a.id);
      var token = a.shareToken || genToken();
      db.prepare("UPDATE activities SET ownerId = ?, shareToken = ?, createdAt = COALESCE(NULLIF(createdAt, ''), ?) WHERE id = ?")
        .run(ownerId, token, now, a.id);

      var memberIds = candidateMembersFor(a.id);
      if (ownerId && memberIds.indexOf(ownerId) === -1) memberIds.push(ownerId);

      memberIds.forEach(function (uid) {
        var colorRow = oldColorFor ? oldColorFor.get(a.id, uid) : null;
        var color = (colorRow && colorRow.color) || a.color || '#3498db';
        insertMember.run(a.id, uid, color, now);
      });
    });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Sécurité : toute activité sans shareToken (ne devrait plus arriver) en reçoit un.
db.prepare('SELECT id FROM activities WHERE shareToken IS NULL').all().forEach(function (a) {
  db.prepare('UPDATE activities SET shareToken = ? WHERE id = ?').run(genToken(), a.id);
});

// Bases créées AVANT le modèle "activités personnelles" : la table activities
// avait alors "name TEXT NOT NULL UNIQUE" (une seule liste partagée par tout
// le monde). Ce n'est plus le cas depuis longtemps (chacun peut avoir sa
// propre activité du même nom qu'un autre — voir le commentaire au début de
// ce fichier), mais SQLite ne retire jamais une contrainte UNIQUE existante
// avec un simple ALTER TABLE ADD COLUMN : elle reste active sur les bases pas
// encore reconstruites, et bloque par exemple "Séparer" dès que la copie
// personnelle porte le même nom que l'activité d'origine. On détecte cette
// vieille contrainte et on reconstruit la table sans elle, sans perdre de
// données (les autres tables ne font que référencer "activities" par son nom,
// jamais par son identité interne, donc rien d'autre à toucher).
function activitiesNameStillGloballyUnique() {
  var row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='activities'").get();
  return !!(row && row.sql && /\bname\b[^,]*\bUNIQUE\b/i.test(row.sql));
}

if (activitiesNameStillGloballyUnique()) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE activities_rebuild (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        requiresNote INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        ownerId TEXT REFERENCES users(id),
        shareToken TEXT UNIQUE,
        createdAt TEXT NOT NULL DEFAULT '',
        deletedAt TEXT
      )
    `);
    db.exec(`
      INSERT INTO activities_rebuild (id, name, requiresNote, active, ownerId, shareToken, createdAt, deletedAt)
      SELECT id, name, requiresNote, active, ownerId, shareToken, createdAt, deletedAt FROM activities
    `);
    db.exec('DROP TABLE activities');
    db.exec('ALTER TABLE activities_rebuild RENAME TO activities');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// Correctif fuseau horaire (30 août 2026) — voir server/index.js pour le
// contexte complet : avant ce jour-là, aucun fuseau n'était fixé pour le
// processus Node, donc le conteneur tournait en UTC plutôt qu'à l'heure
// d'Emilien (Montréal, heure de l'Est). startTime/endTime (les timestamps
// UTC bruts de time_entries) ont toujours été enregistrés correctement et
// n'ont jamais eu besoin d'être touchés. En revanche, isoDate/dayOfWeek —
// calculées UNE SEULE FOIS à l'insertion, à partir de startTime (voir
// isoDateOf/dayNameOf dans server/routes/timer.js) — ont pu être calculées
// dans le mauvais fuseau pour toute session à cheval sur minuit heure de
// l'Est, et rester ainsi datées un jour trop tard. C'est ce qu'Emilien a
// remarqué sur ses activités "Noèsis" et "Jacopo" (la Feuille de temps,
// elle, n'était pas concernée : elle replace les créneaux à la volée à
// chaque affichage directement depuis startTime, jamais depuis ces colonnes).
//
// Recalcul systématique au démarrage, désormais dans le bon fuseau (TZ posé
// en tête de server/index.js, avant même le require de ce fichier) :
// idempotent, ne réécrit que les lignes dont la valeur recalculée diffère
// de la valeur stockée, sans aucun effet une fois toutes les lignes
// alignées — même principe que les autres migrations de données de ce
// fichier (shareProfile, couleurs héritées, plus haut).
(function fixTimezoneDerivedDates() {
  var rows = db.prepare('SELECT id, startTime, isoDate, dayOfWeek FROM time_entries').all();
  var updateEntryDate = db.prepare('UPDATE time_entries SET isoDate = ?, dayOfWeek = ? WHERE id = ?');
  var fixedCount = 0;
  rows.forEach(function (r) {
    var correctIsoDate = isoDateOf(new Date(r.startTime));
    var correctDayOfWeek = dayNameOf(new Date(r.startTime));
    if (correctIsoDate !== r.isoDate || correctDayOfWeek !== r.dayOfWeek) {
      updateEntryDate.run(correctIsoDate, correctDayOfWeek, r.id);
      fixedCount++;
    }
  });
  if (fixedCount > 0) {
    console.log('[migration fuseau horaire] ' + fixedCount + ' entrée(s) de time_entries recalculée(s) (isoDate/dayOfWeek), suite au correctif TZ America/Toronto.');
  }
})();

// Fusion description (chantier "Simplification du formulaire de saisie
// Projets", 2 septembre 2026, suite au vingt-septième passage) :
// shortDescription/fullDescription fusionnent en une seule colonne
// description. Détection par présence de l'ancienne colonne
// shortDescription — idempotent, comme activitiesNameStillGloballyUnique
// plus haut, dont cette migration reprend le même principe de
// reconstruction de table (plutôt qu'un ALTER TABLE DROP COLUMN : SQLite
// ne le supporte que sur des versions récentes, aucune raison de dépendre
// de la version exacte embarquée par node:sqlite). Règle de migration
// confirmée par Emilien (option a) : description = fullDescription si non
// vide, sinon shortDescription — objectif : ne perdre aucun contenu déjà
// saisi. Rappel du projet : cette migration ne prend effet qu'au
// redémarrage du serveur.
function profileProjectsStillHasSplitDescription() {
  var row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='profile_projects'").get();
  return !!(row && row.sql && /\bshortDescription\b/i.test(row.sql));
}

if (profileProjectsStillHasSplitDescription()) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE profile_projects_rebuild (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        seeking TEXT NOT NULL DEFAULT '[]',
        externalLink TEXT,
        startDate TEXT,
        category TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        createdAt TEXT NOT NULL
      )
    `);
    db.exec(`
      INSERT INTO profile_projects_rebuild
        (id, userId, name, description, seeking, externalLink, startDate, category, position, createdAt)
      SELECT id, userId, name,
        CASE WHEN TRIM(COALESCE(fullDescription, '')) <> '' THEN fullDescription ELSE shortDescription END,
        seeking, externalLink, startDate, category, position, createdAt
      FROM profile_projects
    `);
    db.exec('DROP TABLE profile_projects');
    db.exec('ALTER TABLE profile_projects_rebuild RENAME TO profile_projects');
    db.exec('CREATE INDEX IF NOT EXISTS idx_profile_projects_user ON profile_projects(userId, position)');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// 15 septembre 2026 (discussion Objectifs — B) — la contrainte CHECK figée à
// exactement 3 valeurs ('entreprise','communaute','produit') sur
// activity_goal_plans.category et goal_periods.category empêcherait toute
// activité personnalisée (voir activity_goal_categories ci-dessus) d'utiliser
// une clé de catégorie différente. Même principe de reconstruction de table
// que activitiesNameStillGloballyUnique/profileProjectsStillHasSplitDescription
// ci-dessus (SQLite ne permet pas de retirer une CHECK par ALTER TABLE) —
// goal_periods.id est préservé explicitement à la reconstruction : goal_weekly
// et goal_period_assignees le référencent par clé étrangère (ON DELETE
// CASCADE), même précaution que pour activities.id plus haut. Validation
// désormais entièrement côté application (server/lib/goals.js, par activité) :
// les 3 catégories fixes restent le préréglage pour toute activité n'ayant
// aucune ligne dans activity_goal_categories, sinon ses propres catégories
// actives (+ tout ce qui a déjà un plan démarré, pour l'historique gelé).
function goalsCategoryCheckStillHardcoded() {
  var row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='activity_goal_plans'").get();
  return !!(row && row.sql && /CHECK\s*\(\s*category/i.test(row.sql));
}

if (goalsCategoryCheckStillHardcoded()) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE activity_goal_plans_rebuild (
        activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        startDate TEXT NOT NULL,
        createdAt TEXT NOT NULL,
        PRIMARY KEY (activityId, category)
      )
    `);
    db.exec(`
      INSERT INTO activity_goal_plans_rebuild (activityId, category, startDate, createdAt)
      SELECT activityId, category, startDate, createdAt FROM activity_goal_plans
    `);
    db.exec('DROP TABLE activity_goal_plans');
    db.exec('ALTER TABLE activity_goal_plans_rebuild RENAME TO activity_goal_plans');

    db.exec(`
      CREATE TABLE goal_periods_rebuild (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        periodNumber INTEGER NOT NULL,
        cycleIndex INTEGER NOT NULL,
        periodIndexInCycle INTEGER NOT NULL,
        startDate TEXT NOT NULL,
        endDate TEXT NOT NULL,
        mainGoalText TEXT NOT NULL DEFAULT '',
        mainGoalEstimateMinutes INTEGER,
        mainGoalEstimateSource TEXT,
        mainGoalEstimateConfidence REAL,
        mainGoalStatus TEXT,
        bilanPostedAt TEXT,
        createdAt TEXT NOT NULL,
        UNIQUE(activityId, category, periodNumber)
      )
    `);
    db.exec(`
      INSERT INTO goal_periods_rebuild
        (id, activityId, category, periodNumber, cycleIndex, periodIndexInCycle, startDate, endDate,
         mainGoalText, mainGoalEstimateMinutes, mainGoalEstimateSource, mainGoalEstimateConfidence,
         mainGoalStatus, bilanPostedAt, createdAt)
      SELECT id, activityId, category, periodNumber, cycleIndex, periodIndexInCycle, startDate, endDate,
         mainGoalText, mainGoalEstimateMinutes, mainGoalEstimateSource, mainGoalEstimateConfidence,
         mainGoalStatus, bilanPostedAt, createdAt
      FROM goal_periods
    `);
    db.exec('DROP TABLE goal_periods');
    db.exec('ALTER TABLE goal_periods_rebuild RENAME TO goal_periods');
    db.exec('CREATE INDEX IF NOT EXISTS idx_goal_periods_activity ON goal_periods(activityId, category, periodNumber)');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// La reconstruction ci-dessus (première ouverture d'une base neuve) recrée goal_periods sans les colonnes de report ajoutées plus haut :
// sans ce rappel, la liste « Non réalisées » échouait (« no such column: carriedToId ») jusqu'au redémarrage suivant.
if (tableExists('goal_periods') && !columnExists('goal_periods', 'carriedOverFromId')) {
  db.exec('ALTER TABLE goal_periods ADD COLUMN carriedOverFromId INTEGER');
  db.exec('ALTER TABLE goal_periods ADD COLUMN carriedToId INTEGER');
}

// ----- Objectifs : description détaillée (2 octobre 2026) -----
// Le texte existant devient le TITRE (quelques mots) ; la description aide
// l'IA et l'utilisateur. Additive, NOT NULL DEFAULT '' : sans effet sur l'existant.
if (tableExists('goal_periods') && !columnExists('goal_periods', 'mainGoalDescription')) {
  db.exec("ALTER TABLE goal_periods ADD COLUMN mainGoalDescription TEXT NOT NULL DEFAULT ''");
}
// ----- Périodes libres (3 nov. 2026) : 'grille' (défaut recommandé) ou 'libre' (dates choisies). Additive. -----
if (tableExists('goal_periods') && !columnExists('goal_periods', 'kind')) {
  db.exec("ALTER TABLE goal_periods ADD COLUMN kind TEXT NOT NULL DEFAULT 'grille'");
}
if (tableExists('goal_weekly') && !columnExists('goal_weekly', 'description')) {
  db.exec("ALTER TABLE goal_weekly ADD COLUMN description TEXT NOT NULL DEFAULT ''");
}

// ----- Sous-projets : les tâches vivent désormais dans une SECTION -----
// (3 septembre 2026, deuxième passage — voir sub_project_sections ci-dessus.)
// Migration additive et idempotente : une colonne, puis rattachement des
// tâches déjà saisies à une section 'tasks' créée pour l'occasion, de façon à
// ne perdre aucune todolist existante. Sans ce rattachement, des tâches
// orphelines resteraient invisibles (elles ne sont plus lues que par section).
if (tableExists('sub_project_items') && !columnExists('sub_project_items', 'sectionId')) {
  db.exec('ALTER TABLE sub_project_items ADD COLUMN sectionId INTEGER REFERENCES sub_project_sections(id) ON DELETE CASCADE');
}
if (tableExists('sub_project_items') && tableExists('sub_project_sections')) {
  const orphanSubProjects = db
    .prepare('SELECT DISTINCT subProjectId FROM sub_project_items WHERE sectionId IS NULL')
    .all();
  for (const row of orphanSubProjects) {
    const sub = db.prepare('SELECT id, createdBy FROM sub_projects WHERE id = ?').get(row.subProjectId);
    if (!sub) continue;
    const info = db
      .prepare("INSERT INTO sub_project_sections (subProjectId, kind, title, createdBy, position, createdAt) VALUES (?, 'tasks', '', ?, 0, ?)")
      .run(sub.id, sub.createdBy, new Date().toISOString());
    db.prepare('UPDATE sub_project_items SET sectionId = ? WHERE subProjectId = ? AND sectionId IS NULL')
      .run(info.lastInsertRowid, sub.id);
  }
}
// ----- Sous-projets : date de clôture -----
// (3 septembre 2026, cinquième passage.) Colonne ajoutée à part pour les bases
// créées avant : `CREATE TABLE IF NOT EXISTS` ne rattrape jamais une table qui
// existe déjà. Additive et nullable, donc sans effet sur l'existant — tous les
// sous-projets déjà créés restent sans échéance.
if (tableExists('sub_projects') && !columnExists('sub_projects', 'closesAt')) {
  db.exec('ALTER TABLE sub_projects ADD COLUMN closesAt TEXT');
}

// ----- Sous-projets : épinglage (parcours d'achat, 8 septembre 2026) -----
// Les 3 sous-projets générés automatiquement à l'issue d'un achat doivent
// rester figés en haut de la liste, avant tous les sous-projets créés à la
// main. 0/1 comme les autres booléens de ce fichier ; jamais posé par
// l'utilisateur lui-même (aucune route publique ne l'expose) — seul le code
// serveur qui traite un paiement Stripe le met à 1.
//
// L'index existant (activityId, position) ne suffit plus à trier "épinglés
// d'abord" efficacement : on le refait avec `pinned` en tête. DROP puis
// CREATE plutôt que IF NOT EXISTS seul, qui n'aurait rien changé à un index
// du même nom déjà en place — les deux dans le même bloc, déclenchés une
// seule fois, en même temps que l'ajout de la colonne.
if (tableExists('sub_projects') && !columnExists('sub_projects', 'pinned')) {
  db.exec('ALTER TABLE sub_projects ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0');
  db.exec('DROP INDEX IF EXISTS idx_sub_projects_activity');
  db.exec('CREATE INDEX IF NOT EXISTS idx_sub_projects_activity ON sub_projects(activityId, pinned, position)');
}

// ----- Sous-projets : slot (abonnement Offre 1, 9 septembre 2026) -----
// Identifiant stable des 3 sous-projets d'un abonnement, distinct de
// `position` (modifiable par glisser-déposer) — voir le commentaire de la
// colonne dans le schéma de base plus haut. L'index unique référence `slot`,
// donc doit être créé APRÈS l'ALTER, jamais avant, sur une base existante.
if (tableExists('sub_projects') && !columnExists('sub_projects', 'slot')) {
  db.exec('ALTER TABLE sub_projects ADD COLUMN slot INTEGER');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uniq_sub_projects_activity_slot ON sub_projects(activityId, slot) WHERE slot IS NOT NULL');
}

// ----- Sous-projets : quota de renouvellement par pôle (pool partagé, 9
// septembre 2026) — voir le commentaire de la colonne dans le schéma de base.
if (tableExists('sub_projects') && !columnExists('sub_projects', 'renewalsUsedThisPeriod')) {
  db.exec('ALTER TABLE sub_projects ADD COLUMN renewalsUsedThisPeriod INTEGER NOT NULL DEFAULT 0');
}

// ----- Abonnements : plusieurs abonnés par activité (pool partagé, 9
// septembre 2026) -----
// Sur une base créée avant ce pivot, uniq_activity_subscription_live porte
// encore sur (activityId) seul — `CREATE UNIQUE INDEX IF NOT EXISTS` du bloc
// de base ne le corrige JAMAIS tout seul puisque l'index existe déjà sous ce
// nom. On compare son SQL stocké plutôt qu'un simple columnExists (qui ne
// dit rien d'un index) : s'il ne mentionne pas encore `userId`, c'est
// l'ancienne définition — on le recrée sur la nouvelle colonne.
{
  const existingIndexSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'uniq_activity_subscription_live'").get();
  if (existingIndexSql && existingIndexSql.sql && existingIndexSql.sql.indexOf('userId') === -1) {
    db.exec('DROP INDEX uniq_activity_subscription_live');
    db.exec(`CREATE UNIQUE INDEX uniq_activity_subscription_live ON activity_subscriptions(activityId, userId)
      WHERE status IN ('active', 'past_due', 'trialing', 'incomplete')`);
  }
}

// ----- Abonnements : consentement parental pour un souscripteur mineur de
// 16-17 ans (point 5 du volet Légal du chantier paiement/abonnements, cadré
// le 13 septembre 2026, codé le 14) -----
// NULL pour un abonné majeur (immense majorité des lignes) — posé uniquement
// quand metadata.parentalConsentAt est présent sur la session Stripe à
// l'origine de l'abonnement (voir server/routes/stripewebhook.js), lui-même
// copié depuis parental_consent_requests.confirmedAt au moment où
// POST /api/offer/checkout crée la session une fois le consentement confirmé
// (voir server/routes/offercheckout.js et server/lib/parentalconsent.js).
if (tableExists('activity_subscriptions') && !columnExists('activity_subscriptions', 'parentalConsentAt')) {
  db.exec('ALTER TABLE activity_subscriptions ADD COLUMN parentalConsentAt TEXT');
  db.exec('ALTER TABLE activity_subscriptions ADD COLUMN parentalConsentMethod TEXT');
}

// Horodatage (event.created Stripe, secondes) du dernier customer.subscription.updated appliqué : un événement
// plus ancien reçu après un plus récent est ignoré (server/routes/stripewebhook.js). NULL = aucun encore appliqué.
if (tableExists('activity_subscriptions') && !columnExists('activity_subscriptions', 'lastEventAt')) {
  db.exec('ALTER TABLE activity_subscriptions ADD COLUMN lastEventAt INTEGER');
}

// Résiliation programmée en fin de période (Stripe cancel_at_period_end) : 1 = l'abonnement actif s'arrêtera à currentPeriodEnd.
if (tableExists('activity_subscriptions') && !columnExists('activity_subscriptions', 'cancelAtPeriodEnd')) {
  db.exec('ALTER TABLE activity_subscriptions ADD COLUMN cancelAtPeriodEnd INTEGER NOT NULL DEFAULT 0');
}

// Un seul plan par activité, garanti par la base (pas seulement par un drapeau en mémoire) : index unique (activityId, slot).
// Il n'était créé que lors de l'ALTER d'une base ancienne, donc ABSENT d'une base neuve. Posé ici, une fois, si aucun doublon
// n'existe déjà (sinon : journal, démarrage inchangé, la vérification sous transaction de offerdelivery.js reste en place).
if (tableExists('sub_projects') && columnExists('sub_projects', 'slot')
    && !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'uniq_sub_projects_activity_slot'").get()) {
  const dups = db.prepare('SELECT activityId, slot, COUNT(*) AS n FROM sub_projects WHERE slot IS NOT NULL GROUP BY activityId, slot HAVING COUNT(*) > 1 ORDER BY activityId, slot LIMIT 20').all();
  if (dups.length) {
    // Ids seulement (aucune donnée perso) ; rien n'est supprimé, le démarrage continue sans l'index.
    console.error('[db] DOUBLONS (activityId, slot) dans sub_projects : index unique NON posé, aucune donnée supprimée, démarrage poursuivi. À nettoyer à la main (activité:slot xN lignes, 20 max) : '
      + dups.map((d) => d.activityId + ':' + d.slot + ' x' + d.n).join(', '));
  } else {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uniq_sub_projects_activity_slot ON sub_projects(activityId, slot) WHERE slot IS NOT NULL');
  }
}

// Tentatives de génération du plan Expansion par activité et par jour (plafond de reprise : jamais de boucle payante).
db.exec(`CREATE TABLE IF NOT EXISTS plan_activation_attempts (
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  lastError TEXT,
  lastAt TEXT,
  PRIMARY KEY (activityId, day)
)`);

// Rétro-remplissage de activity_billing_cycles (table neuve) pour toute
// activité DÉJÀ activée avant ce pivot (au moins un sous-projet à slot posé)
// — sans cette ligne, dueActivities() (server/lib/offerquota.js) ne la
// verrait jamais et sa feuille de route ne serait plus jamais régénérée.
// Reprend l'ancien activity_subscriptions.lastRoadmapGeneratedAt comme
// cycleStart quand il existe (une régénération avait déjà eu lieu sous
// l'ancien modèle par-abonnement), sinon `now` — jamais une date Stripe,
// cohérent avec le choix de ne plus dépendre des périodes Stripe pour ce
// cycle. Best-effort : une activité qui atterrit un jour ou deux plus tôt/tard
// sur son prochain cycle après cette migration ponctuelle n'a aucune
// conséquence pratique.
if (tableExists('sub_projects') && tableExists('activity_billing_cycles')) {
  const hasLegacyColumn = tableExists('activity_subscriptions') && columnExists('activity_subscriptions', 'lastRoadmapGeneratedAt');
  const activatedActivities = db.prepare(`
    SELECT DISTINCT activityId FROM sub_projects
    WHERE slot IS NOT NULL
      AND activityId NOT IN (SELECT activityId FROM activity_billing_cycles)
  `).all();
  const legacyStart = hasLegacyColumn
    ? db.prepare('SELECT MAX(lastRoadmapGeneratedAt) AS at FROM activity_subscriptions WHERE activityId = ?')
    : null;
  const insertCycle = db.prepare(`
    INSERT INTO activity_billing_cycles (activityId, cycleStart, cycleEnd, lastRoadmapGeneratedAt)
    VALUES (?, ?, datetime(?, '+1 month'), ?)
  `);
  for (const row of activatedActivities) {
    const legacy = legacyStart ? legacyStart.get(row.activityId) : null;
    const cycleStart = (legacy && legacy.at) || new Date().toISOString();
    insertCycle.run(row.activityId, cycleStart, cycleStart, legacy && legacy.at ? legacy.at : null);
  }
}

// ----- Tâches : remplacement différé (abonnement Offre 1, 9 septembre 2026) -----
// Voir le commentaire de la colonne dans le schéma de base : marque qu'une
// tâche cochée a déjà reçu son remplaçant depuis le backlog, pour que le
// cron horaire (server/lib/subscriptioncron.js) ne la remplace jamais deux
// fois.
if (tableExists('sub_project_items') && !columnExists('sub_project_items', 'replacementRevealedAt')) {
  db.exec('ALTER TABLE sub_project_items ADD COLUMN replacementRevealedAt TEXT');
}

// Un sous-projet qui a déjà des messages avait forcément sa discussion avant
// la restructuration : on lui crée la section correspondante, sinon son fil
// disparaîtrait de l'affichage alors que les messages sont toujours là.
if (tableExists('sub_project_messages') && tableExists('sub_project_sections')) {
  const withMessages = db.prepare(`
    SELECT DISTINCT m.subProjectId AS id FROM sub_project_messages m
    WHERE NOT EXISTS (
      SELECT 1 FROM sub_project_sections s
      WHERE s.subProjectId = m.subProjectId AND s.kind = 'discussion'
    )
  `).all();
  for (const row of withMessages) {
    const sub = db.prepare('SELECT id, createdBy FROM sub_projects WHERE id = ?').get(row.id);
    if (!sub) continue;
    db.prepare("INSERT INTO sub_project_sections (subProjectId, kind, title, createdBy, position, createdAt) VALUES (?, 'discussion', '', ?, 99, ?)")
      .run(sub.id, sub.createdBy, new Date().toISOString());
  }
}

// ----- Chrono → sous-projet : rattacher du temps enregistré -----
// (4 septembre 2026, chantier « Chrono — sous-projets », phase 2 annoncée par
// le cadrage des sous-projets. Décision d'Emilien du 3 septembre 2026 :
// « Oui, choix optionnel au démarrage du chrono ».)
//
// Deux tables EXISTANTES gagnent une colonne nullable. `CREATE TABLE IF NOT
// EXISTS` ne rattrape JAMAIS une table déjà créée : il faut donc l'ALTER
// idempotent ci-dessous pour toutes les bases existantes (celle d'Emilien
// comprise). Même motif que `sub_project_items.sectionId` et
// `sub_projects.closesAt` juste au-dessus.
//
// ⚠️ ON DELETE **SET NULL**, surtout PAS CASCADE. Supprimer un sous-projet ne
// doit jamais effacer du temps déjà enregistré : le temps est la donnée la
// plus coûteuse à reconstituer de toute l'application, et un sous-projet est
// un simple classement par-dessus. L'enregistrement survit à son sous-projet,
// il perd seulement son rattachement.
//
// NULL est le cas NORMAL, pas une anomalie : le choix est optionnel, ne rien
// choisir ne doit rien bloquer nulle part.
//
// ⚠️ Ces colonnes ne servent QU'À rattacher. L'avancement d'un sous-projet
// reste calculé UNIQUEMENT sur les cases cochées de sa todolist
// (noesis-timetracker-contrat-avancement.md, R1 à R6) : le temps passé
// n'entre sous aucun prétexte dans ce pourcentage, sans quoi la même donnée
// aurait deux sources de vérité qui divergeraient dès la première semaine.
if (tableExists('time_entries') && !columnExists('time_entries', 'subProjectId')) {
  db.exec('ALTER TABLE time_entries ADD COLUMN subProjectId INTEGER REFERENCES sub_projects(id) ON DELETE SET NULL');
}
if (tableExists('running_timers') && !columnExists('running_timers', 'subProjectId')) {
  db.exec('ALTER TABLE running_timers ADD COLUMN subProjectId INTEGER REFERENCES sub_projects(id) ON DELETE SET NULL');
}
if (columnExists('time_entries', 'subProjectId')) {
  db.exec('CREATE INDEX IF NOT EXISTS idx_entries_subproject ON time_entries(subProjectId)');
}

// ⚠️ 17 septembre 2026 (suppression totale des sous-projets, demande
// d'Emilien, citation directe : « je souhaite supprimer complètement les
// sous-projets de l'application [...] c'est les catégories qui remplacent
// et qui prennent les fonctions des sous-projets [...] ils sont visibles
// dans le chrono. ») — goalCategory REMPLACE subProjectId ci-dessus comme
// rattachement du Chrono : les colonnes subProjectId restent en base
// (« masque, ne supprime pas », rien ne les lit plus côté Chrono/Stats
// depuis ce chantier) mais goalCategory est désormais la SEULE écrite/lue
// par server/lib/entrycategory.js (server/routes/timer.js et history.js).
// Même convention que sub_projects.goalCategory ci-dessus : clé TEXT libre,
// validée en application (isValidCategoryForActivity/isReadableCategory,
// server/lib/goals.js), jamais par une CHECK figée. NULL = temps non
// rattaché à une catégorie, cas normal, le choix reste optionnel.
if (tableExists('time_entries') && !columnExists('time_entries', 'goalCategory')) {
  db.exec('ALTER TABLE time_entries ADD COLUMN goalCategory TEXT');
}
if (tableExists('running_timers') && !columnExists('running_timers', 'goalCategory')) {
  db.exec('ALTER TABLE running_timers ADD COLUMN goalCategory TEXT');
}
if (columnExists('time_entries', 'goalCategory')) {
  db.exec('CREATE INDEX IF NOT EXISTS idx_entries_goalcategory ON time_entries(activityId, goalCategory)');
}
// Team x Chrono (2 janv. 2027) : tâche Team chronométrée (identifiant de tâche du document Management, TEXT libre, aucune clé étrangère : la tâche vit dans un document JSON).
// NULL = chrono ou entrée ordinaire. Le temps par tâche est recalculé à la lecture à partir de ces lignes (jamais copié dans le document).
if (tableExists('time_entries') && !columnExists('time_entries', 'mgTaskId')) {
  db.exec('ALTER TABLE time_entries ADD COLUMN mgTaskId TEXT');
}
if (tableExists('running_timers') && !columnExists('running_timers', 'mgTaskId')) {
  db.exec('ALTER TABLE running_timers ADD COLUMN mgTaskId TEXT');
}
// Statistiques (10 oct. 2026) : les sommes de temps par activité et plage de dates (estimations, cartes) balayaient toute l'activité.
if (tableExists('time_entries')) db.exec('CREATE INDEX IF NOT EXISTS idx_entries_activity_date ON time_entries(activityId, isoDate)');

// ----- Correction du sur-effacement à la suppression d'un compte -----
// (9 septembre 2026 — voir noesis-timetracker-conformite-loi25.md, section
// 6bis, et les commentaires sur les colonnes polls.authorId et
// sub_project_messages.userId plus haut dans ce fichier.) Les deux colonnes
// passent de NOT NULL + ON DELETE CASCADE à nullable + ON DELETE SET NULL.
// SQLite ne modifie jamais une contrainte NOT NULL ni une action ON DELETE
// avec un simple ALTER TABLE : même motif et même méthode que
// usersNameStillGloballyUnique/activitiesNameStillGloballyUnique/
// profileProjectsStillHasSplitDescription plus haut — on détecte l'ancien
// schéma et on reconstruit la table sans perdre de données. Les deux
// CREATE TABLE IF NOT EXISTS plus haut portent déjà le nouveau schéma : ces
// blocs ne s'exécutent donc que sur une base créée avant ce jour.
function pollsAuthorIdStillNotNull() {
  var row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='polls'").get();
  return !!(row && row.sql && /\bauthorId\s+TEXT\s+NOT\s+NULL\b/i.test(row.sql));
}

if (pollsAuthorIdStillNotNull()) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE polls_rebuild (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scope TEXT NOT NULL,
        scopeId TEXT NOT NULL,
        authorId TEXT REFERENCES users(id) ON DELETE SET NULL,
        question TEXT NOT NULL,
        multiChoice INTEGER NOT NULL DEFAULT 0,
        anonymous INTEGER NOT NULL DEFAULT 0,
        allowSuggestions INTEGER NOT NULL DEFAULT 0,
        closesAt TEXT,
        closedAt TEXT,
        createdAt TEXT NOT NULL
      )
    `);
    db.exec(`
      INSERT INTO polls_rebuild (id, scope, scopeId, authorId, question, multiChoice, anonymous, allowSuggestions, closesAt, closedAt, createdAt)
      SELECT id, scope, scopeId, authorId, question, multiChoice, anonymous, allowSuggestions, closesAt, closedAt, createdAt FROM polls
    `);
    db.exec('DROP TABLE polls');
    db.exec('ALTER TABLE polls_rebuild RENAME TO polls');
    db.exec('CREATE INDEX IF NOT EXISTS idx_polls_scope ON polls(scope, scopeId, createdAt)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_polls_author ON polls(authorId, createdAt)');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

function subProjectMessagesUserIdStillNotNull() {
  var row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='sub_project_messages'").get();
  return !!(row && row.sql && /\buserId\s+TEXT\s+NOT\s+NULL\b/i.test(row.sql));
}

if (subProjectMessagesUserIdStillNotNull()) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE sub_project_messages_rebuild (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subProjectId INTEGER NOT NULL REFERENCES sub_projects(id) ON DELETE CASCADE,
        userId TEXT REFERENCES users(id) ON DELETE SET NULL,
        body TEXT NOT NULL,
        createdAt TEXT NOT NULL
      )
    `);
    db.exec(`
      INSERT INTO sub_project_messages_rebuild (id, subProjectId, userId, body, createdAt)
      SELECT id, subProjectId, userId, body, createdAt FROM sub_project_messages
    `);
    db.exec('DROP TABLE sub_project_messages');
    db.exec('ALTER TABLE sub_project_messages_rebuild RENAME TO sub_project_messages');
    db.exec('CREATE INDEX IF NOT EXISTS idx_sub_project_messages_sp ON sub_project_messages(subProjectId, createdAt)');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// ----- Chantier Objectifs — C : moteur d'auto-planification Offre1 -----
// (15 septembre 2026, cadré avec Emilien — voir noesis-timetracker-objectifs.md
// et noesis-timetracker-chantiers-en-cours.md). Colonnes/table ADDITIVES,
// toutes nullables ou à défaut sûr : aucun effet pour une activité qui n'a
// pas Offre1 actif dessus.
//
// activity_offre1 : activation manuelle pour l'instant (le chantier Paiement
// et abonnements n'est pas encore livré) — présence d'une ligne = Offre1
// actif sur cette activité. Voir scripts/activate-offre1.js.
db.exec(`
CREATE TABLE IF NOT EXISTS activity_offre1 (
  activityId INTEGER PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
  activatedAt TEXT NOT NULL
);
`);

// goalCategory : catégorie Objectifs à laquelle ce sous-projet est rattaché
// pour l'auto-planification — clé libre, validée en application par
// isValidCategoryForActivity (server/lib/goals.js), jamais par une CHECK
// figée (même raisonnement que goalsCategoryCheckStillHardcoded() plus haut :
// une activité peut personnaliser ses catégories). NULL = sous-projet non
// rattaché, jamais traité par le moteur.
if (tableExists('sub_projects') && !columnExists('sub_projects', 'goalCategory')) {
  db.exec('ALTER TABLE sub_projects ADD COLUMN goalCategory TEXT');
}

// plannedUserId : membre PRÉVU pour faire la tâche (assignation de
// planification), distinct de doneBy qui note qui l'a réellement cochée.
// goalWeeklyId : objectif hebdomadaire (goal_weekly) dans lequel cette tâche
// a déjà été regroupée par le moteur — NULL tant qu'elle n'est pas encore
// placée, ou après un changement de libellé (voir updateItem dans
// server/lib/subprojects.js) ou la suppression de l'objectif qui la portait
// (ON DELETE SET NULL) : dans les deux cas, elle redevient disponible pour
// un prochain passage plutôt que de pointer dans le vide.
if (tableExists('sub_project_items') && !columnExists('sub_project_items', 'plannedUserId')) {
  db.exec("ALTER TABLE sub_project_items ADD COLUMN plannedUserId TEXT REFERENCES users(id) ON DELETE SET NULL");
}
if (tableExists('sub_project_items') && !columnExists('sub_project_items', 'goalWeeklyId')) {
  db.exec('ALTER TABLE sub_project_items ADD COLUMN goalWeeklyId INTEGER REFERENCES goal_weekly(id) ON DELETE SET NULL');
}

// autoGenerated : distingue un objectif hebdomadaire écrit par l'utilisateur
// (0, comportement historique, jamais changé) d'un objectif composé par le
// moteur Offre1 à partir de tâches Sous-projets regroupées (1).
if (tableExists('goal_weekly') && !columnExists('goal_weekly', 'autoGenerated')) {
  db.exec('ALTER TABLE goal_weekly ADD COLUMN autoGenerated INTEGER NOT NULL DEFAULT 0');
}

// aiGenerated (26 septembre 2026, discussion C — remplissage IA hebdomadaire
// à partir de l'objectif périodique, server/lib/goalsweeklyauto.js) :
// DISTINCT d'autoGenerated ci-dessus, volontairement — vérifié avant de
// réutiliser cette dernière (demande explicite d'Emilien) : autoGenerated
// signifie « composé par regroupement déterministe de tâches Sous-projets
// déjà écrites » (goalsauto.js, jamais d'IA), alors qu'aiGenerated signifie
// « texte interprété par un modèle IA à partir du grand objectif de la
// période » — deux origines différentes, jamais mélangées sous un seul
// indicateur.
if (tableExists('goal_weekly') && !columnExists('goal_weekly', 'aiGenerated')) {
  db.exec('ALTER TABLE goal_weekly ADD COLUMN aiGenerated INTEGER NOT NULL DEFAULT 0');
}

// goal_cross_sector_suggestions (26 septembre 2026, discussion C — moteur
// d'inférence cross-secteur, server/lib/crosssectorinference.js, Brief 1 de
// « Coordination inter-secteurs de l'IA ») : une suggestion IA « en attente »
// disant qu'un objectif posé dans sourceCategory implique probablement un
// objectif dans targetCategory (même activité). UNIQUE(activityId,
// sourceCategory, targetCategory) : jamais plusieurs lignes pour la même
// paire source/cible — chaque ré-évaluation automatique REMPLACE la
// précédente (UPSERT), conformément à la décision d'Emilien « toujours
// automatique, jamais de lien mémorisé/confirmé une fois pour toutes ».
// status reste à 'pending' tant qu'aucun écran ne l'a traitée (affichage/
// accepter/rejeter volontairement hors scope de ce chantier, voir l'en-tête
// de crosssectorinference.js) — colonne posée dès maintenant pour ne pas
// nécessiter une nouvelle migration quand ce futur écran sera codé.
if (!tableExists('goal_cross_sector_suggestions')) {
  db.exec(`
    CREATE TABLE goal_cross_sector_suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
      sourceCategory TEXT NOT NULL,
      targetCategory TEXT NOT NULL,
      sourceType TEXT NOT NULL CHECK(sourceType IN ('main_goal','task')),
      sourceText TEXT NOT NULL DEFAULT '',
      suggestedText TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      sourcePeriodNumber INTEGER,
      sourceItemId INTEGER,
      status TEXT NOT NULL DEFAULT 'pending',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      UNIQUE(activityId, sourceCategory, targetCategory)
    )
  `);
  db.exec('CREATE INDEX idx_goal_cross_sector_suggestions_target ON goal_cross_sector_suggestions(activityId, targetCategory, status)');
}

// dueDate (chantier Objectifs — D, calendrier de période, 15 septembre 2026) :
// jour ('YYYY-MM-DD') auquel une tâche Sous-projets est rattachée dans la vue
// calendrier d'une période d'objectif (une tâche ajoutée en cliquant sur un
// jour du calendrier, voir server/lib/calendarfeed.js#createDayTask). NULL
// pour toute tâche créée hors de ce flux (formulaire Sous-projets classique).
// Additif, réutilise sub_project_items.goalCategory/plannedUserId déjà posés
// par le chantier Objectifs — C (auto-planification Offre1) plutôt que de
// dupliquer une colonne équivalente — voir noesis-timetracker-chantiers-en-cours.md.
if (tableExists('sub_project_items') && !columnExists('sub_project_items', 'dueDate')) {
  db.exec('ALTER TABLE sub_project_items ADD COLUMN dueDate TEXT');
}

// goal_capacity_overrides (17 septembre 2026, discussion A — Offre1, cadré
// avec Emilien) : capacité hebdomadaire manuelle, par (activité, catégorie,
// membre), qui REMPLACE le calcul automatique de goalsauto.js
// (capacityMinutesForMember, moyenne glissante sur RECENT_WEEKS_WINDOW
// semaines terminées) tant qu'elle est active. Répond au cas d'une activité
// volontairement mise de côté (ex. concentration temporaire sur une autre
// activité) : la moyenne récente tomberait près de zéro alors que la
// capacité réelle au retour reste normale — l'utilisateur pose alors une
// valeur explicite plutôt que de subir le calcul historique. Absence de
// ligne pour ce (activité, catégorie, membre) = comportement historique
// inchangé (calcul automatique). `category` en TEXT libre, pas de CHECK
// figée : même raisonnement que sub_projects.goalCategory, une activité peut
// avoir des catégories personnalisées (voir activity_goal_categories).
// Table neuve, jamais présente dans un schéma antérieur : CREATE TABLE IF
// NOT EXISTS suffit ici.
db.exec(`
CREATE TABLE IF NOT EXISTS goal_capacity_overrides (
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weeklyMinutes INTEGER NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (activityId, category, userId)
);
`);

// parentKey (18 septembre 2026, « Évolution et modification fondamentale des
// sous-projets. Changement de nom pour Pôle au lieu de catégorie. Et
// insertion des secteurs à l'intérieur des pôles. », cadré avec Emilien —
// voir noesis-timetracker-objectifs.md, encart « Pôles & secteurs ») :
// second niveau OPTIONNEL sous une ligne de activity_goal_categories.
//   - NULL (comportement de toute ligne existant avant ce chantier, jamais
//     retouché) = la ligne est un PÔLE — l'ancienne « catégorie », inchangée
//     dans son rôle (Chrono, Tâches, Statistiques).
//   - la clé d'un pôle de la MÊME activité = la ligne est un SECTEUR de ce
//     pôle, sélectionnable au Chrono en plus de son pôle (le temps se
//     rattache alors au secteur), visible en Répartition comme une part de
//     camembert séparée mais dans la MÊME nuance que son pôle — jamais dans
//     les Tâches, la Feuille de temps, le Graphique ni la légende de
//     Répartition, qui restent strictement au niveau pôle (voir
//     server/lib/goals.js, server/lib/stats.js, server/lib/categorystats.js).
// Profondeur strictement limitée à 1 niveau, validée EN APPLICATION
// (server/lib/goals.js) au moment de la création d'un secteur : un secteur
// ne peut jamais lui-même être visé comme parent — jamais une CHECK figée,
// même raisonnement que le reste de cette table (clé libre validée par
// activité, pas par contrainte SQL). Additif et rétrocompatible à 100 % :
// une ligne déjà existante reste un pôle (NULL) sans aucune migration de
// données ; toute lecture qui ignore cette colonne (code non encore mis à
// jour) continue de voir des lignes de niveau plat, comme avant.
// Retrait d'un pôle : cascade automatique — voir removeCategory,
// server/lib/goals.js — qui gèle (removedAt) tous les secteurs actifs de ce
// pôle en même temps que lui (« masque, ne supprime pas », comme partout
// ailleurs). Retrait d'un secteur : aucun minimum requis, contrairement au
// pôle (minimum 1 pôle actif par activité, règle historique inchangée).
if (tableExists('activity_goal_categories') && !columnExists('activity_goal_categories', 'parentKey')) {
  db.exec('ALTER TABLE activity_goal_categories ADD COLUMN parentKey TEXT');
}

// description (25 septembre 2026, Aiguillage — « Coordination inter-secteurs
// de l'IA », Brief 2 pour Objectifs — Tâches / Tâche - Pôles & secteurs,
// cadré avec Emilien via AskUserQuestion) : champ texte libre OPTIONNEL, 200
// caractères maximum (validé en application dans server/lib/goals.js,
// assertCategoryDescription), disponible aussi bien sur un PÔLE que sur un
// SECTEUR. Sert de grounding au moteur d'inférence cross-secteur développé
// par Objectifs — Logique métier (server/lib/<lib à venir>) pour mieux juger
// un lien plausible entre deux secteurs d'une même activité — ce moteur doit
// fonctionner même si la colonne est vide (repli sur le seul label). Décision
// d'Emilien, 25 septembre 2026 : visible aussi côté utilisateur dans le
// panneau « gérer mes catégories » — pas seulement un signal invisible pour
// l'IA. Additif et rétrocompatible à 100 % : NULL pour toute ligne existante,
// aucune migration de données. Voir
// noesis-timetracker-coordination-inter-secteurs.md.
if (tableExists('activity_goal_categories') && !columnExists('activity_goal_categories', 'description')) {
  db.exec('ALTER TABLE activity_goal_categories ADD COLUMN description TEXT');
}

// ===================== SUGGESTION QUOTIDIENNE =====================
// Segment neuf et indépendant (21 septembre 2026, cadré avec Emilien — voir
// server/lib/dailysuggestion.js pour toute la logique). Deux tables neuves,
// jamais présentes dans un schéma antérieur : CREATE TABLE IF NOT EXISTS
// suffit pour les deux.

// Réglage déclaré par l'utilisateur : capacité de travail visée par jour, en
// minutes. Une seule ligne par utilisateur (PRIMARY KEY = userId) ; absence
// de ligne = valeur par défaut DEFAULT_DECLARED_MINUTES (voir
// server/lib/dailysuggestion.js), pas de valeur figée ici pour ne garder
// qu'un seul endroit où la changer.
//
// Suggestion déjà calculée pour un utilisateur, un jour donné (fuseau serveur
// — voir DEFAULT_TIMEZONE dans server/lib/dailysuggestion.js). Un index
// unique (userId, isoDate) rend le calcul idempotent : le cron du matin et un
// premier appel de route le même jour tombent sur la même ligne plutôt que de
// recalculer (et donc potentiellement changer) la liste en cours de journée.
// itemsJson : tableau sérialisé des tâches retenues (voir le format documenté
// en tête de server/lib/dailysuggestion.js) — pas de table normalisée, cette
// liste n'est jamais interrogée autrement que dans son ensemble, pour un
// (userId, isoDate) déjà connu.
db.exec(`
CREATE TABLE IF NOT EXISTS daily_suggestion_settings (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  declaredMinutes INTEGER NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  isoDate TEXT NOT NULL,
  capacityMinutes INTEGER NOT NULL,
  itemsJson TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_suggestions_user_date ON daily_suggestions(userId, isoDate);
`);

// ---------------------------------------------------------------------------
// notifyEnabled / communityNotifyEnabled (chantier Notifications, 10 septembre
// 2026) — migration ajoutée le 22 septembre 2026, segment « Paramètres &
// Profil ». Les deux colonnes étaient lues et écrites par
// server/routes/activities.js (serializeActivity, PUT /activities/:id) et
// server/routes/profile.js (POST /profile, GET/PUT /profile/:id, PUT
// /profile/:id/notify-community) depuis le 10 septembre, mais aucune
// migration ne les avait jamais créées : « no such column » dès qu'une base
// neuve sert ces routes — création et chargement de la liste d'activités,
// consultation du profil public d'un membre.
//
// Purement additives : aucune migration de données, aucune ligne retouchée.
//
// DEFAULT 1 pour les deux, et non 0 : le code qui les lit considère déjà
// l'absence de réglage comme « notifications activées » — serializeActivity
// dit explicitement « traité comme activé, par cohérence avec le DEFAULT 1 de
// la colonne », et POST /profile renvoie communityNotifyEnabled: true à la
// création sans jamais insérer la colonne (elle ne peut donc valoir true que
// par son DEFAULT). Mettre 0 ici couperait silencieusement les notifications
// de tout le monde, y compris des comptes qui en reçoivent aujourd'hui.
//
// ⚠️ Placées ICI, en toute fin de fichier, et non à côté des autres
// migrations « users » plus haut : la reconstruction de la table users
// (usersNameStillGloballyUnique) recopie une liste de colonnes ÉCRITE EN DUR
// et s'exécute après elles — une colonne ajoutée avant ce bloc serait reperdue
// au passage. C'est exactement ce qui arrive aujourd'hui à stripeCustomerId
// (voir le signalement au segment Offre 1 / Abonnement & Paiement).
// Correctif Expansion : la reconstruction de users (plus haut) perd stripeCustomerId ; sans lui,
// le webhook Stripe et POST /offer/checkout échouent (« no such column »). Réajouté ici, idempotent.
if (!columnExists('users', 'stripeCustomerId')) {
  db.exec('ALTER TABLE users ADD COLUMN stripeCustomerId TEXT');
}
if (!columnExists('activity_members', 'notifyEnabled')) {
  db.exec('ALTER TABLE activity_members ADD COLUMN notifyEnabled INTEGER NOT NULL DEFAULT 1');
}
// Statistiques d'activité partagée : « Comparer le chrono » / « Comparer les tâches » (choix PERSONNEL à chaque membre et à chaque activité, défaut 0 = statistiques des membres invisibles).
// Migration additive. Un membre qui active l'un des deux voit les statistiques de TOUS les membres (comportement existant, aucun consentement par membre).
if (!columnExists('activity_members', 'compareChrono')) db.exec('ALTER TABLE activity_members ADD COLUMN compareChrono INTEGER NOT NULL DEFAULT 0');
if (!columnExists('activity_members', 'compareTasks')) db.exec('ALTER TABLE activity_members ADD COLUMN compareTasks INTEGER NOT NULL DEFAULT 0');
// 18 nov. 2026 (Émilien) : « Arbre des objectifs » — chaque activité est dans l'arbre par défaut (0) ; 1 = MASQUÉE de l'arbre (PERSONNEL à chaque membre ; les objectifs restent en base, rétablissable).
if (!columnExists('activity_members', 'treeHidden')) db.exec('ALTER TABLE activity_members ADD COLUMN treeHidden INTEGER NOT NULL DEFAULT 0');
// 15 déc. 2026 (Gaspard) : module « Comptabilité » activable PAR ACTIVITÉ, comme l'arbre des objectifs ; défaut 0 (éteint). PERSONNEL à chaque membre (sa propre comptabilité par activité) ; éteindre ne supprime aucune écriture (server/lib/compta.js).
if (!columnExists('activity_members', 'comptaOn')) db.exec('ALTER TABLE activity_members ADD COLUMN comptaOn INTEGER NOT NULL DEFAULT 0');
// 5 oct. 2026 (Emilien) : mode « gestion de l'IA » par utilisateur — NULL tant que non choisi (pop-up obligatoire
// à la première capture), puis 'autonome' | 'partiel' | 'absence'.
// 6 oct. 2026 (Emilien) : activité Publique (défaut) ou Confidentielle — PERSONNEL à chaque membre.
// Confidentielle = présente dans ses propres statistiques, absente de celles que voient les autres,
// sauf pour les membres de l'activité partagée.
if (!columnExists('activity_members', 'confidential')) {
  db.exec('ALTER TABLE activity_members ADD COLUMN confidential INTEGER NOT NULL DEFAULT 0');
}
if (!columnExists('users', 'aiMode')) {
  db.exec('ALTER TABLE users ADD COLUMN aiMode TEXT');
}
// Mode « autonome » supprimé (30 oct. 2026, Émilien) : seuls « partiel » et « absence » restent ; un compte « autonome » passe à « partiel » (il valide désormais chaque rangement). Idempotent.
db.exec("UPDATE users SET aiMode = 'partiel' WHERE aiMode = 'autonome'");
// Colonne conservée (réglage retiré le 19 oct. 2026 : la confirmation IA est toujours active) ; ne pas supprimer de données.
if (!columnExists('users', 'aiConfirmEach')) {
  db.exec('ALTER TABLE users ADD COLUMN aiConfirmEach INTEGER NOT NULL DEFAULT 1');
}
// 19 oct. 2026 (tâche 1344) : option « Horloge défilante » du Chrono (0 par défaut).
if (!columnExists('users', 'chronoScrollClock')) {
  db.exec('ALTER TABLE users ADD COLUMN chronoScrollClock INTEGER NOT NULL DEFAULT 0');
}
if (!columnExists('users', 'communityNotifyEnabled')) {
  db.exec('ALTER TABLE users ADD COLUMN communityNotifyEnabled INTEGER NOT NULL DEFAULT 1');
}
// Modules activables (JSON ; NULL = tous actifs, comptes existants inchangés) — voir server/lib/modules.js.
if (!columnExists('users', 'modules')) {
  db.exec('ALTER TABLE users ADD COLUMN modules TEXT');
}
// Choix des modules au premier lancement : 1 = fait (comptes existants, jamais l'écran), 0 = à faire (nouveaux comptes, posé à la création).
if (!columnExists('users', 'modulesChosen')) {
  db.exec('ALTER TABLE users ADD COLUMN modulesChosen INTEGER NOT NULL DEFAULT 1');
}

// 10 oct. 2026 (conformité Loi 25, trames 2/4/5) : consentement commercial, annuaire de connexion,
// preuve d'acceptation des CGU/Politique. ALTER TABLE idempotents ; `users` n'est jamais reconstruite.
// Comptes existants : marketingConsent = 0 (marketingConsentAt NULL => invite affichée), directoryConsent = 1,
// preuve d'acceptation NULL.
if (!columnExists('users', 'marketingConsent')) {
  db.exec('ALTER TABLE users ADD COLUMN marketingConsent INTEGER NOT NULL DEFAULT 0');
}
if (!columnExists('users', 'marketingConsentAt')) {
  db.exec('ALTER TABLE users ADD COLUMN marketingConsentAt TEXT');
}
if (!columnExists('users', 'marketingConsentVersion')) {
  db.exec('ALTER TABLE users ADD COLUMN marketingConsentVersion TEXT');
}
if (!columnExists('users', 'directoryConsent')) {
  db.exec('ALTER TABLE users ADD COLUMN directoryConsent INTEGER NOT NULL DEFAULT 1');
}
// Méthode d'acceptation des conditions (Loi 25, 10 déc. 2026) : 'explicite' (case ou interrupteur) ou 'implicite' (« en continuant »). NULL = comptes antérieurs.
if (!columnExists('users', 'termsAcceptMethod')) db.exec('ALTER TABLE users ADD COLUMN termsAcceptMethod TEXT');
if (!columnExists('users', 'termsAcceptedAt')) {
  db.exec('ALTER TABLE users ADD COLUMN termsAcceptedAt TEXT');
}
if (!columnExists('users', 'termsVersion')) {
  db.exec('ALTER TABLE users ADD COLUMN termsVersion TEXT');
}
if (!columnExists('users', 'privacyVersion')) {
  db.exec('ALTER TABLE users ADD COLUMN privacyVersion TEXT');
}

// ---------------------------------------------------------------------------
// autoCaptured / seenAt (25 septembre 2026, discussion Objectifs — Logique
// métier — restructuration du volet Objectifs en 3 pages, demande directe
// d'Emilien) : `autoCaptured` marque une tâche née de la nouvelle bulle de
// saisie libre par IA de la page 1 du volet Objectifs (même mécanisme que
// l'ancienne bulle de la section Tâches, voir
// claude/noesis-timetracker-taches-categories-reference-discussion-c.md —
// jamais posé à 1 pour une tâche créée par un autre chemin : formulaire
// Sous-projets classique, calendrier de période avec date choisie à la main
// — server/lib/calendarfeed.js#createDayTask). `seenAt` (NULL = non vue) sert
// au badge violet « tâches non vues » demandé par Emilien : posé au moment où
// l'utilisateur ouvre effectivement la liste où cette tâche apparaît (une
// activité sur la page 1, un pôle/secteur sur la page 2, une tâche précise du
// calendrier sur la page 3) — jamais un compteur cumulatif, un compteur
// « non vu / vu » qui se vide en consultant. N'a de sens que pour une tâche
// autoCaptured=1 ; reste NULL (donc ignorée par les compteurs, voir
// server/lib/goalstasks.js#unseenCountsForActivity) sur toute autre tâche.
if (!columnExists('sub_project_items', 'autoCaptured')) {
  db.exec('ALTER TABLE sub_project_items ADD COLUMN autoCaptured INTEGER NOT NULL DEFAULT 0');
}
// dueDateAuto (1er oct. 2026, Gaspard) : 1 = la date a été posée par le moteur
// (auto-placement / plan quotidien), 0 = saisie par l'utilisateur. Seules les
// tâches à 1 peuvent être redispatchées (goalscaptureplace.js#redispatchOverdue).
if (!columnExists('sub_project_items', 'dueDateAuto')) {
  db.exec('ALTER TABLE sub_project_items ADD COLUMN dueDateAuto INTEGER NOT NULL DEFAULT 0');
}
// Durée d'une tâche (10 nov. 2026, docs/ia/durees-taches.md, phase 1) : fourchette estimée par l'IA, colonnes additives nullables.
// medianMinutes sert au planning, maxMinutes aux alertes de surcharge ; durSource : 'ia-micro' | 'ia' | 'defaut'.
['minMinutes INTEGER', 'medianMinutes INTEGER', 'maxMinutes INTEGER', 'durSource TEXT', 'durConfidence INTEGER', 'rawMedianMinutes INTEGER'].forEach((def) => {
  const col = def.split(' ')[0];
  if (tableExists('sub_project_items') && !columnExists('sub_project_items', col)) db.exec('ALTER TABLE sub_project_items ADD COLUMN ' + def);
});
if (!columnExists('sub_project_items', 'seenAt')) {
  db.exec('ALTER TABLE sub_project_items ADD COLUMN seenAt TEXT');
}
// 31 oct. 2026 (score de confiance, Communauté) : origine d'une entrée de temps — 'manuel' (ajout à la main),
// 'import' (CSV, jamais compté dans le score), NULL = chrono (toutes les entrées existantes).
// 1er nov. 2026 : le membre choisit d'afficher son score d'exécution sur son profil (0 = privé, par défaut).
if (!columnExists('users', 'scoreShared')) {
  db.exec('ALTER TABLE users ADD COLUMN scoreShared INTEGER NOT NULL DEFAULT 0');
}
// 1er nov. 2026 : communautés gratuites (Communauté). Un créateur ouvre une communauté autour d'un sujet précis, des
// membres la rejoignent et y échangent. priceCents = tarif CHOISI par le créateur, affiché seulement : aucun
// encaissement tant que l'avis juridique (coaching, partage de revenu) n'est pas rendu.
db.exec(`
CREATE TABLE IF NOT EXISTS communities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  priceCents INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS community_members (
  communityId INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joinedAt TEXT NOT NULL,
  PRIMARY KEY (communityId, userId)
);
CREATE TABLE IF NOT EXISTS community_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  communityId INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_community_posts ON community_posts(communityId, id);
-- Réseau personnel privé (2 nov. 2026) : contacts, liens entre contacts et notes, visibles du seul propriétaire (voir lib/networkcrm.js).
CREATE TABLE IF NOT EXISTS network_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  whereMet TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  interests TEXT NOT NULL DEFAULT '[]',
  skills TEXT NOT NULL DEFAULT '[]',
  strength INTEGER NOT NULL DEFAULT 3,
  lastTouchAt TEXT,
  followUpAt TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_network_contacts_owner ON network_contacts(ownerId);
CREATE TABLE IF NOT EXISTS network_edges (
  ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  a INTEGER NOT NULL REFERENCES network_contacts(id) ON DELETE CASCADE,
  b INTEGER NOT NULL REFERENCES network_contacts(id) ON DELETE CASCADE,
  PRIMARY KEY (ownerId, a, b),
  CHECK (a < b)
);
CREATE TABLE IF NOT EXISTS network_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contactId INTEGER NOT NULL REFERENCES network_contacts(id) ON DELETE CASCADE,
  ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_network_notes_contact ON network_notes(contactId);
`);
// Montrer mes autres communautés aux membres de mes communautés (1er nov. 2026) : visible par défaut, le membre peut le cacher.
if (!columnExists('users', 'communitiesShown')) {
  db.exec('ALTER TABLE users ADD COLUMN communitiesShown INTEGER NOT NULL DEFAULT 1');
}
if (!columnExists('communities', 'sector')) {
  db.exec("ALTER TABLE communities ADD COLUMN sector TEXT NOT NULL DEFAULT ''");
}
// Réseau personnel : ville de travail (3 nov. 2026) ; le globe place un contact à sa ville d'habitation, sinon à celle de travail.
if (!columnExists('network_contacts', 'workCity')) {
  db.exec("ALTER TABLE network_contacts ADD COLUMN workCity TEXT NOT NULL DEFAULT ''");
}
if (!columnExists('time_entries', 'source')) {
  db.exec('ALTER TABLE time_entries ADD COLUMN source TEXT');
}

// ===================== ANNONCES DIFFUSEES A TOUS =====================
// 30 septembre 2026 : annonce envoyee a la main par scripts/send-announcement.js.
// Le texte COMPLET vit ici (la notification push est tronquee a 140 car.) ;
// announcement_seen garde qui l'a deja lue pour ne l'afficher qu'une fois.
db.exec(`
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS announcement_seen (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  announcementId INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  seenAt TEXT NOT NULL,
  PRIMARY KEY (userId, announcementId)
);
`);

// ===================== EXEMPLES DE CORRECTION DU CLASSEMENT IA =====================
// 3 octobre 2026 : quand un membre deplace une tache vers un autre secteur/pole,
// on garde l'exemple (propre a l'activite) pour le reinjecter dans le prompt de
// classement de CETTE activite uniquement (server/lib/goalsclassifyexamples.js).
db.exec(`
CREATE TABLE IF NOT EXISTS goal_classify_examples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  userId TEXT REFERENCES users(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  categoryKey TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_goal_classify_examples_activity ON goal_classify_examples(activityId, id);
`);

// ===================== AUCUNE TÂCHE SANS DATE =====================
// 5 octobre 2026 : toute tâche a une date. Rattrapage idempotent des tâches existantes
// sans date : à faire => aujourd'hui (dueDateAuto = 2 : date « par défaut », voir
// subprojects.js#createItem) ; déjà terminées => jour de leur coche (ou de leur création).
db.exec(`
UPDATE sub_project_items SET dueDate = COALESCE(substr(doneAt, 1, 10), substr(createdAt, 1, 10))
  WHERE done = 1 AND (dueDate IS NULL OR dueDate = '');
`);
{
  const d = new Date();
  const pad = (n) => (n < 10 ? '0' + n : String(n));
  const today = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  db.prepare("UPDATE sub_project_items SET dueDate = ?, dueDateAuto = 2 WHERE done = 0 AND (dueDate IS NULL OR dueDate = '')").run(today);
}

// 10 oct. 2026 : les tâches terminées ne sont plus purgées (historique complet pour les statistiques) ;
// index pour garder les requêtes rapides avec des dizaines de milliers de lignes. Idempotent.
db.exec(`
CREATE INDEX IF NOT EXISTS idx_sub_project_items_section ON sub_project_items(sectionId, position);
CREATE INDEX IF NOT EXISTS idx_sub_project_items_goalweekly ON sub_project_items(goalWeeklyId);
CREATE INDEX IF NOT EXISTS idx_sub_project_items_due ON sub_project_items(dueDate);
CREATE INDEX IF NOT EXISTS idx_sub_project_items_done ON sub_project_items(done, doneAt);
`);

// ===================== FERMETURE DES COMPTES INACTIFS =====================
// 10 oct. 2026 (conformité Loi 25, trame 6) : users.lastSeenAt = dernière activité authentifiée
// (posée par server/lib/session.js, au plus une écriture toutes les 6 h par compte). À la création
// de la colonne, tous les comptes existants sont réputés vus « maintenant » (aucune fermeture
// rétroactive). Suivi des avis SANS adresse courriel ; les lignes partent avec le compte (CASCADE).
if (!db.prepare("PRAGMA table_info(users)").all().some((c) => c.name === 'lastSeenAt')) {
  db.exec('ALTER TABLE users ADD COLUMN lastSeenAt TEXT');
  db.prepare('UPDATE users SET lastSeenAt = ? WHERE lastSeenAt IS NULL').run(new Date().toISOString());
}
// Trame 6 (version définitive) : users.inactiveNoticeAt (NULL = aucun avis en cours), journal
// inactive_account_log (id de compte seulement, jamais d'adresse ; pas de CASCADE : la ligne
// 'suppression' survit au compte) et inactive_account_runs (une ligne par exécution quotidienne).
if (!db.prepare("PRAGMA table_info(users)").all().some((c) => c.name === 'inactiveNoticeAt')) {
  db.exec('ALTER TABLE users ADD COLUMN inactiveNoticeAt TEXT');
}
// 11 déc. 2026 : courriel PROUVÉ par un code reçu (NULL = non prouvé, ancien comportement). Sert au rattachement Apple/Google : un courriel prouvé garde son mot de passe.
if (!db.prepare("PRAGMA table_info(users)").all().some((c) => c.name === 'emailProvenAt')) db.exec('ALTER TABLE users ADD COLUMN emailProvenAt TEXT');
// Trame 13 (info IA, 10 oct. 2026) : date et version de l'info IA confirmee. Aucun blocage cote serveur.
for (const col of ['aiNoticeAckAt', 'aiNoticeVersion']) {
  if (!db.prepare("PRAGMA table_info(users)").all().some((c) => c.name === col)) db.exec('ALTER TABLE users ADD COLUMN ' + col + ' TEXT');
}
db.exec(`
CREATE TABLE IF NOT EXISTS inactive_account_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('avis','rappel','suppression')),
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inactive_account_log_user ON inactive_account_log(userId, createdAt);
`);
// Migration des premières versions (tables inactive_account_notices / runs[ranAt,...]) : idempotent.
if (db.prepare("PRAGMA table_info(inactive_account_runs)").all().some((c) => c.name === 'ranAt')) {
  db.exec('ALTER TABLE inactive_account_runs RENAME TO inactive_account_runs_old');
}
db.exec(`
CREATE TABLE IF NOT EXISTS inactive_account_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  runAt TEXT NOT NULL,
  avis INTEGER NOT NULL DEFAULT 0,
  rappels INTEGER NOT NULL DEFAULT 0,
  suppressions INTEGER NOT NULL DEFAULT 0,
  erreursEnvoi INTEGER NOT NULL DEFAULT 0,
  comptesSansCourriel INTEGER NOT NULL DEFAULT 0
);
`);
if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'inactive_account_runs_old'").get()) {
  db.exec(`INSERT INTO inactive_account_runs (runAt, avis, rappels, suppressions, erreursEnvoi, comptesSansCourriel)
    SELECT ranAt, notices, reminders, deleted, failures, manual FROM inactive_account_runs_old;
    DROP TABLE inactive_account_runs_old;`);
}
if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'inactive_account_notices'").get()) {
  db.exec(`UPDATE users SET inactiveNoticeAt = (SELECT noticeSentAt FROM inactive_account_notices n WHERE n.userId = users.id AND n.status = 'notified')
      WHERE id IN (SELECT userId FROM inactive_account_notices WHERE status = 'notified');
    INSERT INTO inactive_account_log (userId, action, createdAt) SELECT userId, 'avis', noticeSentAt FROM inactive_account_notices WHERE status = 'notified';
    INSERT INTO inactive_account_log (userId, action, createdAt) SELECT userId, 'rappel', reminderSentAt FROM inactive_account_notices WHERE status = 'notified' AND reminderSentAt IS NOT NULL;
    DROP TABLE inactive_account_notices;`);
}

// weeklyCapacityMinutes (15 oct. 2026, planificateur de semaines, lot A) :
// capacite hebdomadaire manuelle de l'utilisateur, toutes activites
// confondues. NULL = pas de cible manuelle (la valeur par defaut est alors la
// moyenne chronometree, voir server/lib/weekplanner.js). Additif.
if (!columnExists('users', 'weeklyCapacityMinutes')) {
  db.exec('ALTER TABLE users ADD COLUMN weeklyCapacityMinutes INTEGER');
}

// Jetons d'acces personnels « Connecter mon IA » (serveur MCP lecture seule, 19 oct. 2026).
// Seule l'empreinte SHA-256 du jeton est stockee. Additif, idempotent.
db.exec(`
CREATE TABLE IF NOT EXISTS ai_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  tokenHash TEXT NOT NULL UNIQUE,
  createdAt TEXT NOT NULL,
  lastUsedAt TEXT,
  revokedAt TEXT,
  canWrite INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ai_token_notifs (
  tokenId INTEGER NOT NULL REFERENCES ai_tokens(id) ON DELETE CASCADE,
  sentAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_tokens_user ON ai_tokens(userId);
`);
// 19 oct. 2026 : la table pouvait exister sans la colonne canWrite (1re version, lecture seule) : CREATE TABLE IF NOT EXISTS ne l'ajoute pas.
if (!db.prepare('PRAGMA table_info(ai_tokens)').all().some((c) => c.name === 'canWrite')) {
  db.exec('ALTER TABLE ai_tokens ADD COLUMN canWrite INTEGER NOT NULL DEFAULT 0');
}

// Cles d'idempotence de la capture hors ligne (20 oct. 2026) : un renvoi de la meme cle
// renvoie la reponse deja enregistree au lieu de creer un doublon. Additif, idempotent.
db.exec(`
CREATE TABLE IF NOT EXISTS idempotency_keys (
  userId TEXT NOT NULL,
  key TEXT NOT NULL,
  response TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  PRIMARY KEY (userId, key)
);
`);
require('./lib/idempotencypurge').startIdempotencyPurge(db);

// Module « Horaire » (26 oct. 2026) : horaires du personnel d'un restaurant, gestionnaire seul. Toutes les tables portent le
// userId du propriétaire (ON DELETE CASCADE : effacées avec le compte, Loi 25). Logique : server/lib/horaire.js. Additif, idempotent.
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  maxWeekMinutes INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS horaire_positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  fillOrder INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS horaire_qualifications (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employeeId INTEGER NOT NULL,
  positionId INTEGER NOT NULL,
  rank INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (employeeId, positionId)
);
CREATE TABLE IF NOT EXISTS horaire_availabilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employeeId INTEGER NOT NULL,
  weekStart TEXT NOT NULL,
  day TEXT NOT NULL,
  start TEXT NOT NULL,
  end TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_horaire_avail_week ON horaire_availabilities(userId, weekStart);
CREATE TABLE IF NOT EXISTS horaire_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS horaire_needs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  positionId INTEGER NOT NULL,
  weekday INTEGER,
  eventId INTEGER,
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_horaire_needs_user ON horaire_needs(userId);
CREATE TABLE IF NOT EXISTS horaire_rotation (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  positionId INTEGER NOT NULL,
  rank INTEGER NOT NULL,
  lastEmployeeId INTEGER,
  PRIMARY KEY (userId, positionId, rank)
);
CREATE TABLE IF NOT EXISTS horaire_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weekStart TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  alerts TEXT NOT NULL DEFAULT '[]',
  generatedAt TEXT NOT NULL,
  UNIQUE (userId, weekStart)
);
CREATE TABLE IF NOT EXISTS horaire_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scheduleId INTEGER NOT NULL,
  employeeId INTEGER NOT NULL,
  positionId INTEGER NOT NULL,
  day TEXT NOT NULL,
  start TEXT NOT NULL,
  end TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_horaire_assign_schedule ON horaire_assignments(scheduleId);
`);
// Export Dayforce (26 oct. 2026) : codes de correspondance, migration douce (NULL = non renseigné). Voir server/lib/horaire-dayforce.js.
for (const [t, col] of [['horaire_employees', 'dayforceId'], ['horaire_positions', 'dayforceCode'], ['users', 'horaireDayforceLocation']]) {
  if (!db.prepare('PRAGMA table_info(' + t + ')').all().some((c) => c.name === col)) db.exec('ALTER TABLE ' + t + ' ADD COLUMN ' + col + ' TEXT');
}
// Configuration guidée (26 oct. 2026) : réglages propres au restaurant recueillis à la première ouverture du volet
// (server/lib/horaire.js getSettings/setSettings). Migration douce : NULL = non renseigné. Sans effet sur la génération pour l'instant.
// Réservations OpenTable (import CSV, 26 oct. 2026) : seulement des TOTAUX de couverts par jour et par service ('jour' = avant 16 h, 'soir' = 16 h ou plus) ;
// ni nom de client, ni téléphone, ni note : ces colonnes du fichier ne sont jamais lues.
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_covers (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  service TEXT NOT NULL,
  covers INTEGER NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, day, service)
);
`);
if (!db.prepare('PRAGMA table_info(horaire_positions)').all().some((c) => c.name === 'openTableCovers')) {
  db.exec('ALTER TABLE horaire_positions ADD COLUMN openTableCovers INTEGER'); // couverts par service qui justifient une personne de plus
}
// Prompt pour l'IA (27 oct. 2026) : quarts souhaités par semaine (min, max) et contrainte particulière de chaque employé
// (server/lib/horaire-prompt.js). Migration douce : NULL = non renseigné. Sans effet sur la génération.
// Cible (28 oct. 2026) : quarts visés par semaine, entre le min et le max (remplissage en 3 passes, server/lib/horaire-generation.js).
// Ordre d'un employé dans sa catégorie (28 oct. 2026, glisser-déposer de la grille Horaire) : NULL = après les autres, par nom.
for (const [col, type] of [['wantShiftsMin', 'INTEGER'], ['wantShiftsMax', 'INTEGER'], ['wantShiftsTarget', 'INTEGER'], ['constraintNote', 'TEXT'], ['sortOrder', 'INTEGER']]) {
  if (!db.prepare('PRAGMA table_info(horaire_employees)').all().some((c) => c.name === col)) db.exec('ALTER TABLE horaire_employees ADD COLUMN ' + col + ' ' + type);
}
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'horaire_settings'").get()) {
  db.exec(`
CREATE TABLE horaire_settings (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  configured INTEGER NOT NULL DEFAULT 0,
  setupStep INTEGER NOT NULL DEFAULT 0,
  eventsSource TEXT,
  eventsNoticeDays INTEGER,
  eventsStaffRule TEXT,
  dataInCanada TEXT,
  dayforceTemplateName TEXT,
  dayforceTemplate TEXT,
  updatedAt TEXT
);
-- Comptes qui utilisaient déjà le module (postes saisis) : réputés configurés, la configuration guidée ne s'impose pas à eux.
INSERT OR IGNORE INTO horaire_settings (userId, configured) SELECT DISTINCT userId, 1 FROM horaire_positions;
`);
}
// Génération sans IA (27 oct. 2026) : contraintes strictes par employé (noDouble = jamais matin et soir le même jour ;
// restAfterShift = un jour de repos après chaque quart), 0/NULL = non. Congés de la semaine (vacances, maladie, absence :
// jour entier, l'employé est indisponible ce jour-là), importés avec les disponibilités. Migration douce, idempotente.
for (const col of ['noDouble', 'restAfterShift']) {
  if (!db.prepare('PRAGMA table_info(horaire_employees)').all().some((c) => c.name === col)) db.exec('ALTER TABLE horaire_employees ADD COLUMN ' + col + ' INTEGER');
}
// Prompts modifiables par le gérant (27 oct. 2026) : lecture (importPrompt) et consignes d'inscription (entryPrompt) ;
// NULL = version de base (server/lib/horaire-prompt.js).
// eventsPrompt (28 oct. 2026) : prompt des événements (réservations de groupe de la semaine). Réception automatique du rapport de
// réservations (28 oct. 2026) : inboundToken (jeton secret de l'adresse, révocable), inboundLastAt (dernier rapport reçu).
for (const col of ['importPrompt', 'entryPrompt', 'eventsPrompt', 'inboundToken', 'inboundLastAt']) {
  if (!db.prepare('PRAGMA table_info(horaire_settings)').all().some((c) => c.name === col)) db.exec('ALTER TABLE horaire_settings ADD COLUMN ' + col + ' TEXT');
}
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_timeoff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employeeId INTEGER NOT NULL,
  weekStart TEXT NOT NULL,
  day TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_horaire_timeoff_week ON horaire_timeoff(userId, weekStart);
`);
// Date de lecture des disponibilités (28 oct. 2026) : ligne d'état « Disponibilités : N employés lus le … » de la page Horaire.
for (const t of ['horaire_availabilities', 'horaire_timeoff']) {
  if (!db.prepare('PRAGMA table_info(' + t + ')').all().some((c) => c.name === 'createdAt')) db.exec('ALTER TABLE ' + t + ' ADD COLUMN createdAt TEXT');
}
// Événement « Groupe » (28 oct. 2026) : service (matin | soir) et serveurs en plus ; NULL = ancien événement (ses besoins remplacent).
// Poste d'un groupe (28 oct. 2026, plusieurs postes) : NULL = ancien groupe (première arrivée du service, tous postes confondus).
// Couverts d'un événement importé (28 oct. 2026, réservation de groupe) : NULL = événement saisi à la main.
// Zone occupée par un événement (28 oct. 2026) : zoneId = zone du tableau Zones ; zoneRead = texte lu à l'import, non reconnu.
// time (29 oct. 2026) : heure du groupe (HH:MM, facultative) ; ses serveurs arrivent une heure avant (horaire-generation.js).
// sourceKey (28 oct. 2026) : clé d'une réservation reçue par courriel (date|heure|couverts|numéro) : jamais deux fois le même événement.
// typeIds (29 oct. 2026) : types de l'événement (JSON [id, …], plusieurs possibles) ; NULL = ancien événement, son typeId fait foi.
// floorIds (29 oct. 2026) : planchers occupés (JSON [id, …], plusieurs possibles) ; NULL = ancien événement, son zoneId fait foi.
for (const [col, type] of [['service', 'TEXT'], ['extra', 'INTEGER'], ['positionId', 'INTEGER'], ['covers', 'INTEGER'], ['zoneId', 'INTEGER'], ['zoneRead', 'TEXT'], ['sourceKey', 'TEXT'], ['status', 'TEXT'], ['manual', 'TEXT'], ['mailHint', 'TEXT'], ['typeId', 'INTEGER'], ['clients', 'INTEGER'], ['lineManual', 'TEXT'], ['time', 'TEXT'], ['typeIds', 'TEXT'], ['floorIds', 'TEXT']]) {
  if (!db.prepare('PRAGMA table_info(horaire_events)').all().some((c) => c.name === col)) db.exec('ALTER TABLE horaire_events ADD COLUMN ' + col + ' ' + type);
}
// Zones de la salle (28 oct. 2026, demande d'Émilien) : serveurs qui couvrent habituellement chaque zone, le matin et le soir.
// Un événement qui occupe une zone REMPLACE ces serveurs au lieu de s'y ajouter (server/lib/horaire-generation.js).
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_zones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  morning INTEGER NOT NULL DEFAULT 0,
  evening INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_horaire_zones_user ON horaire_zones(userId);
`);
// Types d'événements (29 oct. 2026, demande d'Émilien) : règles de personnel par type, « 1 [poste] pour N clients » ; vide = aucun.
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_event_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS horaire_event_type_ratios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  typeId INTEGER NOT NULL,
  positionId INTEGER NOT NULL,
  perClients INTEGER NOT NULL,
  UNIQUE (userId, typeId, positionId)
);
`);
if (!db.prepare('PRAGMA table_info(horaire_settings)').all().some((c) => c.name === 'eventTypesInit')) db.exec('ALTER TABLE horaire_settings ADD COLUMN eventTypesInit INTEGER');
// Famille d'un type d'événement (29 oct. 2026, règle d'Émilien) : 'service' (Serveur, Commis) ou 'bar' (Barman) ; NULL = déduite du nom.
if (!db.prepare('PRAGMA table_info(horaire_event_types)').all().some((c) => c.name === 'family')) db.exec('ALTER TABLE horaire_event_types ADD COLUMN family TEXT');
// Postes gérés par le gestionnaire (29 oct. 2026, demande d'Émilien) : les postes par défaut ne sont créés qu'au tout premier chargement
// d'un compte sans aucun poste (positionsInit = 1 ensuite) ; un poste retiré n'est jamais recréé. Compte ayant déjà des postes :
// marqué initialisé à sa prochaine lecture (server/lib/horaire.js, ensureDefaultPositions).
if (!db.prepare('PRAGMA table_info(horaire_settings)').all().some((c) => c.name === 'positionsInit')) db.exec('ALTER TABLE horaire_settings ADD COLUMN positionsInit INTEGER');
// Unité d'un ratio de type d'événement (29 oct. 2026, demande d'Émilien) : « 1 pour N clients » (NULL ou 'clients') ou « 1 pour N $ »
// ('dollars' : prix par personne × clients ÷ N). Le seuil de prix (priceMin) et le second ratio (perClientsHigh) restent en base sans servir.
if (!db.prepare('PRAGMA table_info(horaire_event_type_ratios)').all().some((c) => c.name === 'unit')) db.exec('ALTER TABLE horaire_event_type_ratios ADD COLUMN unit TEXT');
// Spécification finale d'Émilien (29 oct. 2026) : deux colonnes par poste, « Clients » (perClients ; 0 = case vide, la colonne
// est NOT NULL) et « Dollars » (perDollars, NULL = vide). Migration douce, une seule fois : un ratio en dollars passe dans Dollars.
if (!db.prepare('PRAGMA table_info(horaire_event_type_ratios)').all().some((c) => c.name === 'perDollars')) {
  db.exec('ALTER TABLE horaire_event_type_ratios ADD COLUMN perDollars INTEGER');
  db.exec("UPDATE horaire_event_type_ratios SET perDollars = perClients, perClients = 0 WHERE unit = 'dollars'");
}
// Notes du compte (29 oct. 2026, demande d'Émilien) : textes libres créés par « + Ajouter une note », réutilisables pour tous les
// employés ; jamais appliqués par la génération (seules les six formules exactes le sont), rappelés dans « À vérifier ».
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_horaire_notes_user ON horaire_notes(userId);
`);
// Prix par personne (29 oct. 2026, demande d'Émilien) : price sur l'événement ($, facultatif) ; par type, un seuil de prix (priceMin) et,
// par poste, un second ratio (perClientsHigh : « si prix ≥ seuil : 1 pour N clients »). NULL = comportement sans prix.
if (!db.prepare('PRAGMA table_info(horaire_events)').all().some((c) => c.name === 'price')) db.exec('ALTER TABLE horaire_events ADD COLUMN price REAL');
if (!db.prepare('PRAGMA table_info(horaire_event_types)').all().some((c) => c.name === 'priceMin')) db.exec('ALTER TABLE horaire_event_types ADD COLUMN priceMin REAL');
if (!db.prepare('PRAGMA table_info(horaire_event_type_ratios)').all().some((c) => c.name === 'perClientsHigh')) db.exec('ALTER TABLE horaire_event_type_ratios ADD COLUMN perClientsHigh INTEGER');
// Événements reçus par courriel (29 oct. 2026) : un fil = un événement proposé (status 'pending' sur horaire_events, « à valider »).
// Rien de personnel : identifiants de messages et sujet HACHÉS (msgIds, subjectKey), champs extraits seulement (fields), refus du fil.
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_inbound_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  msgIds TEXT NOT NULL DEFAULT '[]',
  subjectKey TEXT,
  eventId INTEGER,
  refused INTEGER NOT NULL DEFAULT 0,
  fields TEXT NOT NULL DEFAULT '{}',
  lastAt TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_horaire_threads_user ON horaire_inbound_threads(userId);
`);
// Planchers (28 oct. 2026, demande d'Émilien) : horaire_zones sert de liste des planchers (nom ; morning/evening inutilisés) ;
// nombre de personnes par plancher, poste (Serveur, Barman, Commis), jour (0..6) et service. Saisie seule : la génération ne le lit pas encore.
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_floor_counts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  floorId INTEGER NOT NULL,
  positionId INTEGER NOT NULL,
  weekday INTEGER NOT NULL,
  service TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (userId, floorId, positionId, weekday, service)
);
`);
// Règles du restaurant (28 oct. 2026) : JSON { off: ['r2'...], prefOrder: ['r5','r6','r7'], free: [{ id, text }] } ; NULL = toutes actives.
// Heures de fin des services (28 oct. 2026, demande d'Émilien) : JSON { '<posteId>|<jour 0..6>|<matin|soir>': 'HH:MM' } ; absent = défaut
// (matin 17:00 ; soir 23:00, vendredi 00:00 = minuit). NULL = tous les défauts (comptes existants compris, sans rien demander).
if (!db.prepare('PRAGMA table_info(horaire_settings)').all().some((c) => c.name === 'serviceEnds')) db.exec('ALTER TABLE horaire_settings ADD COLUMN serviceEnds TEXT');
// Seuil d'un groupe (couverts) pour la réception automatique ; NULL = 10.
if (!db.prepare('PRAGMA table_info(horaire_settings)').all().some((c) => c.name === 'groupMin')) db.exec('ALTER TABLE horaire_settings ADD COLUMN groupMin INTEGER');
if (!db.prepare('PRAGMA table_info(horaire_settings)').all().some((c) => c.name === 'restaurantRules')) db.exec('ALTER TABLE horaire_settings ADD COLUMN restaurantRules TEXT');
// Règles de catégorie (28 oct. 2026) : catégorie = rang de qualification (1 = priorité la plus haute) ; chaque règle s'applique
// à tous les employés de la catégorie, comme leurs propres cases (server/lib/horaire-generation.js).
// Heures visées par semaine (28 oct. 2026, décision d'Émilien) : min, cible, max en HEURES (remplacent les quarts dans la génération).
// Reprise une seule fois des anciennes valeurs : quarts × 6 h ; à défaut, le max d'heures hebdo (maxWeekMinutes / 60) pour le max.
{
  const cols = db.prepare('PRAGMA table_info(horaire_employees)').all().map((c) => c.name);
  if (!cols.includes('wantHoursMin')) {
    ['wantHoursMin', 'wantHoursTarget', 'wantHoursMax'].forEach((c) => db.exec('ALTER TABLE horaire_employees ADD COLUMN ' + c + ' REAL'));
    db.exec(`UPDATE horaire_employees SET
      wantHoursMin = CASE WHEN wantShiftsMin IS NOT NULL THEN wantShiftsMin * 6 END,
      wantHoursTarget = CASE WHEN wantShiftsTarget IS NOT NULL THEN wantShiftsTarget * 6 END,
      wantHoursMax = CASE WHEN wantShiftsMax IS NOT NULL THEN wantShiftsMax * 6 WHEN maxWeekMinutes IS NOT NULL THEN maxWeekMinutes / 60.0 END`);
  }
}
// Règles par employé (28 oct. 2026) : liste fermée (appliquée par la génération) ou texte libre (rule = 'free', lu par l'IA seulement).
// Reprise une seule fois : cases « jamais de double » / « repos après un quart » et note permanente deviennent des règles.
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'horaire_employee_rules'").get()) {
  db.exec(`
CREATE TABLE horaire_employee_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employeeId INTEGER NOT NULL,
  rule TEXT NOT NULL,
  text TEXT,
  createdAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_horaire_emp_rules ON horaire_employee_rules(userId, employeeId);
`);
  const now = new Date().toISOString();
  const ins = db.prepare('INSERT INTO horaire_employee_rules (userId, employeeId, rule, text, createdAt) VALUES (?, ?, ?, ?, ?)');
  db.prepare('SELECT id, userId, noDouble, restAfterShift, constraintNote FROM horaire_employees').all().forEach((e) => {
    if (e.noDouble) ins.run(e.userId, e.id, 'noDouble', null, now);
    if (e.restAfterShift) ins.run(e.userId, e.id, 'restAfterShift', null, now);
    if (e.constraintNote) ins.run(e.userId, e.id, 'free', e.constraintNote, now);
  });
  db.exec('UPDATE horaire_employees SET noDouble = 0, restAfterShift = 0, constraintNote = NULL');
}
// Note d'employé (28 oct. 2026, demande d'Émilien) : une seule case de texte libre (constraintNote) remplace les pastilles de règles.
// Migration unique (marquée dans horaire_migrations) : chaque employé reçoit dans sa note le texte de ses règles actuelles, fermées puis
// libres, séparées par « ; », ajouté APRÈS une note existante (rien n'est effacé ; les règles restent aussi en base, non lues).
db.exec('CREATE TABLE IF NOT EXISTS horaire_migrations (name TEXT PRIMARY KEY, doneAt TEXT)');
if (!db.prepare("SELECT 1 FROM horaire_migrations WHERE name = 'rules-to-note'").get()
  && db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'horaire_employee_rules'").get()) {
  const LABEL = { noDouble: 'Jamais de double', restAfterShift: 'Repos après un quart', noMorning: 'Pas de matin', noEvening: 'Pas de soir', eveningsFirst: 'Soirs d’abord', morningsFirst: 'Matins d’abord' };
  db.exec('BEGIN');
  try {
    const rules = db.prepare('SELECT userId, employeeId, rule, text FROM horaire_employee_rules ORDER BY employeeId, (rule = \'free\'), id').all();
    const byEmp = new Map();
    rules.forEach((r) => {
      const t = r.rule === 'free' ? r.text : LABEL[r.rule];
      if (!t) return;
      const k = r.userId + '|' + r.employeeId;
      if (!byEmp.has(k)) byEmp.set(k, []);
      if (!byEmp.get(k).includes(t)) byEmp.get(k).push(t);
    });
    const get = db.prepare('SELECT constraintNote FROM horaire_employees WHERE id = ? AND userId = ?');
    const set = db.prepare('UPDATE horaire_employees SET constraintNote = ? WHERE id = ? AND userId = ?');
    byEmp.forEach((parts, k) => {
      const [u, id] = [k.slice(0, k.lastIndexOf('|')), Number(k.slice(k.lastIndexOf('|') + 1))];
      const cur = get.get(id, u);
      if (!cur) return;
      const note = [cur.constraintNote].concat(parts).filter(Boolean).join(' ; ');
      set.run(note, id, u);
    });
    db.prepare("INSERT INTO horaire_migrations (name, doneAt) VALUES ('rules-to-note', ?)").run(new Date().toISOString());
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_category_rules (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL,
  rule TEXT NOT NULL,
  PRIMARY KEY (userId, rank, rule)
);
`);
// Horaire éphémère (30 oct. 2026, décision d'Émilien : « aucun horaire ne se stocke dans l'app ») : horaire généré, quarts, rotation,
// disponibilités, congés et couverts vivent seulement en mémoire (server/lib/horaire-ephemere.js). Les lignes déjà stockées sont
// SUPPRIMÉES ; les tables restent vides (plus jamais écrites). Vidées à chaque démarrage : idempotent.
db.exec(`
DELETE FROM horaire_assignments;
DELETE FROM horaire_schedules;
DELETE FROM horaire_rotation;
DELETE FROM horaire_availabilities;
DELETE FROM horaire_timeoff;
DELETE FROM horaire_covers;
`);
// Une seule fois (horaire_migrations) : VACUUM après cette suppression, pour que les données effacées ne restent pas dans les pages
// libres du fichier SQLite. Base de taille modeste : quelques centaines de ms au démarrage ; réessayé au démarrage suivant en cas d'échec.
if (!db.prepare("SELECT 1 FROM horaire_migrations WHERE name = 'ephemere-vacuum'").get()) {
  try {
    db.exec('VACUUM');
    db.prepare("INSERT INTO horaire_migrations (name, doneAt) VALUES ('ephemere-vacuum', ?)").run(new Date().toISOString());
  } catch (e) { /* réessayé au prochain démarrage */ }
}
// Refus d'un fil de courriel (30 oct. 2026) : quand le fil est purgé, seule une EMPREINTE reste (SHA-256 de userId + sujet déjà haché),
// avec sa date, 90 jours ; aucun autre contenu. Un nouveau courriel dont l'empreinte est refusée ne recrée pas d'événement.
db.exec(`
CREATE TABLE IF NOT EXISTS horaire_refused_threads (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  refusedAt TEXT NOT NULL,
  PRIMARY KEY (userId, fingerprint)
);
`);

// Connexion Apple / Google (8 déc. 2026) : un compte peut être relié à un fournisseur (sub = identifiant stable donné par le fournisseur).
db.exec(`
CREATE TABLE IF NOT EXISTS user_oauth (
  provider TEXT NOT NULL,
  sub TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL,
  PRIMARY KEY (provider, sub)
);
CREATE INDEX IF NOT EXISTS idx_user_oauth_user ON user_oauth(userId);
`);

// Module « Management » (maquette v9) : un document JSON versionné par compte entreprise (données du personnel : Loi 25,
// supprimé avec le compte et inclus dans l'export). Logique : server/lib/management.js. Additif, idempotent.
db.exec(`
CREATE TABLE IF NOT EXISTS management_docs (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  doc TEXT NOT NULL,
  version INTEGER NOT NULL,
  updatedAt TEXT NOT NULL
);
`);
// 16 déc. 2026 : « Management » s'allume PAR ACTIVITÉ (comme Comptabilité) ; un document par (compte, activité). L'ancienne table management_docs n'est plus lue que pour reprendre un document existant.
if (!columnExists('activity_members', 'managementOn')) db.exec('ALTER TABLE activity_members ADD COLUMN managementOn INTEGER NOT NULL DEFAULT 0');
// 19 déc. 2026 (Émilien) : Comptabilité et Management sont ALLUMÉS par défaut pour toutes les activités. Nouvelles : déclencheur à l'insertion d'un membre. Existantes : une seule fois (à la création des colonnes de marque), les lignes sans réglage explicite passent à 1 ; ensuite la route d'activité marque tout réglage fait à la main (comptaSet/managementSet = 1), qu'aucune migration ne touche. Aucune donnée saisie n'est modifiée.
if (!columnExists('activity_members', 'comptaSet')) {
  db.exec('ALTER TABLE activity_members ADD COLUMN comptaSet INTEGER NOT NULL DEFAULT 0');
  db.exec('ALTER TABLE activity_members ADD COLUMN managementSet INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE activity_members SET comptaOn = 1, managementOn = 1');
}
db.exec(`CREATE TRIGGER IF NOT EXISTS activity_members_modules_on AFTER INSERT ON activity_members BEGIN UPDATE activity_members SET comptaOn = 1, managementOn = 1 WHERE activityId = NEW.activityId AND userId = NEW.userId; END;`);
// 22 déc. 2026 : type d'activité, UN SEUL par activité et par membre (comme comptaOn) : 'perso' | 'salarie' | 'projet' ; NULL = pas encore choisi (aucun reclassement automatique, les modules déjà allumés restent allumés).
if (!columnExists('activity_members', 'activityType')) db.exec('ALTER TABLE activity_members ADD COLUMN activityType TEXT');
db.exec(`
CREATE TABLE IF NOT EXISTS management_act_docs (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  doc TEXT NOT NULL,
  version INTEGER NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, activityId)
);
`);

// 2 janv. 2027 : Team, pointage Arrivée/Départ (option « pointage » de la Direction, éteinte par défaut). Données du personnel (Loi 25) : conservées 12 mois puis purgées, supprimées avec le compte de l'employé ou l'activité, exportées, vidées des sauvegardes. Séparé du Chrono (aucun lien avec time_entries). Jour = date de Toronto de l'arrivée. Aucune géolocalisation.
db.exec(`
CREATE TABLE IF NOT EXISTS management_pointages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  personId TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  inAt TEXT NOT NULL,
  outAt TEXT,
  fixes TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_mgmt_pointages_act ON management_pointages(activityId, day);
CREATE INDEX IF NOT EXISTS idx_mgmt_pointages_user ON management_pointages(userId, activityId);
`);

// 22 déc. 2026 — Capitale, lot 1 « Activité rémunératrice » (docs/produit/capitale-fonctionnement.html). Logique : server/lib/capitale.js. Additif, idempotent.
// capitale_activities : paramétrage de paie PERSONNEL par (compte, activité), en centimes ; désactiver ne supprime rien (enabled = 0, le reste est conservé).
// capitale_shifts : montants d'un quart, liés 1-1 à time_entries (les heures restent dans le chrono, source unique) ; le salaire suit toute modification d'heures (recalcul à la lecture).
db.exec(`
CREATE TABLE IF NOT EXISTS capitale_activities (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  hourlyCents INTEGER NOT NULL DEFAULT 0,
  tipsOn INTEGER NOT NULL DEFAULT 0,
  tipMode TEXT NOT NULL DEFAULT 'hour',
  extraOn INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CAD',
  sinceDate TEXT,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, activityId)
);
CREATE TABLE IF NOT EXISTS capitale_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timeEntryId INTEGER NOT NULL UNIQUE REFERENCES time_entries(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL,
  hourlyCents INTEGER NOT NULL DEFAULT 0,
  wageManualCents INTEGER,
  wageCents INTEGER NOT NULL DEFAULT 0,
  tipMode TEXT NOT NULL DEFAULT 'hour',
  tipInputCents INTEGER NOT NULL DEFAULT 0,
  tipCents INTEGER NOT NULL DEFAULT 0,
  extraCents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CAD',
  status TEXT NOT NULL DEFAULT 'provisoire',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_capitale_shifts_user ON capitale_shifts(userId, activityId);
`);

// 22 déc. 2026 — Capitale, lot 3 « Paie » (docs/produit/capitale-fonctionnement.html, section 6). Logique : server/lib/capitale-paie.js. Additif, idempotent.
// capitale_paie : fréquence de paie par (compte, activité) — mode intervalle / jour fixe / dates précises ; doneThrough = dernière échéance déjà traitée.
// capitale_payouts : une paie échue (période de quarts, statut pending -> confirmed, tâche « Paie à répartir ») ; capitale_payout_lines : sa répartition validée (centimes entiers).
db.exec(`
CREATE TABLE IF NOT EXISTS capitale_paie (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'interval',
  every INTEGER,
  unit TEXT,
  firstDate TEXT,
  per TEXT,
  days TEXT,
  month INTEGER,
  dates TEXT,
  doneThrough TEXT,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, activityId)
);
CREATE TABLE IF NOT EXISTS capitale_payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  payDate TEXT NOT NULL,
  prevDate TEXT,
  periodFrom TEXT NOT NULL,
  periodTo TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CAD',
  status TEXT NOT NULL DEFAULT 'pending',
  wageCents INTEGER NOT NULL DEFAULT 0,
  tipCents INTEGER NOT NULL DEFAULT 0,
  extraCents INTEGER NOT NULL DEFAULT 0,
  taskItemId INTEGER REFERENCES sub_project_items(id) ON DELETE SET NULL,
  confirmedAt TEXT,
  createdAt TEXT NOT NULL,
  UNIQUE (userId, activityId, payDate)
);
CREATE TABLE IF NOT EXISTS capitale_payout_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payoutId INTEGER NOT NULL REFERENCES capitale_payouts(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  dest TEXT NOT NULL,
  amountCents INTEGER NOT NULL DEFAULT 0,
  units INTEGER
);
CREATE INDEX IF NOT EXISTS idx_capitale_payouts_user ON capitale_payouts(userId, status);
CREATE INDEX IF NOT EXISTS idx_capitale_payout_lines_payout ON capitale_payout_lines(payoutId);
`);
// Total du quart au moment de la validation de la paie : sert à signaler (discrètement, dans l'Historique) un quart modifié APRÈS la paie ; la répartition validée ne change pas.
if (tableExists('capitale_shifts') && !columnExists('capitale_shifts', 'paidCents')) db.exec('ALTER TABLE capitale_shifts ADD COLUMN paidCents INTEGER');

// 22 déc. 2026 — Capitale, lot 5 « Réglages » (docs/produit/capitale-visuels/, images 25 à 31). Logique : server/lib/capitale-reglages.js. Additif, idempotent.
// capitale_prefs : réglages PERSONNELS globaux de Capitale (visibilité du revenu, arrondi des heures, période affichée, définition du quart, pourboires, activités liées à Capitale et à Trade, couleur des anneaux).
// Une activité retirée libère le lien (ON DELETE SET NULL) ; rien d'autre n'est supprimé. La devise reste par activité (capitale_activities.currency).
db.exec(`
CREATE TABLE IF NOT EXISTS capitale_prefs (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revenueVisible INTEGER NOT NULL DEFAULT 1,
  hoursRounding INTEGER NOT NULL DEFAULT 0,
  period TEXT NOT NULL DEFAULT 'week',
  shiftDef TEXT NOT NULL DEFAULT 'punch',
  tipsEnabled INTEGER NOT NULL DEFAULT 1,
  capitaleActivityId INTEGER REFERENCES activities(id) ON DELETE SET NULL,
  tradeActivityId INTEGER REFERENCES activities(id) ON DELETE SET NULL,
  color TEXT NOT NULL DEFAULT '',
  updatedAt TEXT NOT NULL
);
`);

// 23 déc. 2026 — Capitale, lot 6 « Salarié » (docs/produit/comptabilite-besoins.md). Logique : server/lib/capitale-salarie.js. Additif, idempotent.
// capitale_salarie : réglages PERSONNELS par (compte, activité) saisis par l'utilisateur, jamais préremplis : retenues nommées en % du brut (JSON, centièmes de %), seuil d'heures supplémentaires
// par semaine (minutes) et taux majoré (centièmes), congés payés en % (centièmes de %). capitale_banque_heures : entrées et sorties manuelles datées (minutes, signées) de la banque d'heures.
db.exec(`
CREATE TABLE IF NOT EXISTS capitale_salarie (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  retenues TEXT NOT NULL DEFAULT '[]',
  overtimeMin INTEGER,
  overtimeMult INTEGER NOT NULL DEFAULT 150,
  vacationBp INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, activityId)
);
CREATE TABLE IF NOT EXISTS capitale_banque_heures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_capitale_banque_user ON capitale_banque_heures(userId, activityId);
`);
// Brut et retenues figés à la validation d'une paie (les montants par type de capitale_payouts sont alors NETS) ; vides pour une paie sans retenue ou validée avant ce lot.
if (tableExists('capitale_payouts') && !columnExists('capitale_payouts', 'grossCents')) db.exec('ALTER TABLE capitale_payouts ADD COLUMN grossCents INTEGER');
if (tableExists('capitale_payouts') && !columnExists('capitale_payouts', 'deductions')) db.exec('ALTER TABLE capitale_payouts ADD COLUMN deductions TEXT');

module.exports = db;
