// Flux calendrier des échéances de sous-projets — jetons et contenu.
//
// Propriété : discussion "Calendrier des clôtures" (4 septembre 2026).
// L'app expose, par utilisateur, une URL qui renvoie un calendrier iCalendar.
// Apple Calendar et Google Agenda savent tous deux s'y abonner en lecture
// seule et la relisent périodiquement (Google souvent toutes les 8 à 24 h,
// Apple selon le réglage de l'appareil). Une seule implémentation couvre donc
// les deux, sans OAuth, sans jeton d'un tiers à stocker, sans écran de
// consentement à faire valider, et sans dépendance npm — un .ics est du texte.
//
// ===================== CE QUI SORT DE L'APP, ET RIEN D'AUTRE =====================
// Ce flux communique des données à un tiers (les serveurs de Google et
// d'Apple vont chercher l'URL eux-mêmes). Minimisation stricte, décidée au
// cadrage du 4 septembre 2026 : NOM DU SOUS-PROJET, NOM DE L'ACTIVITÉ, DATE.
// Pas les tâches, pas les messages, pas les sondages, pas les noms des
// membres, pas les durées chronométrées. Toute ligne ajoutée ici est une
// donnée de plus chez un tiers : ne rien ajouter sans le décider explicitement
// et sans mettre à jour noesis-timetracker-loi25-politique-confidentialite.md.
//
// ===================== DÉSACTIVÉ PAR DÉFAUT =====================
// Deux gestes sont nécessaires pour qu'une seule donnée sorte :
//   1. Emilien active la fonction sur le serveur (NOESIS_CALENDAR_FEED=1) ;
//   2. chaque utilisateur crée SON flux depuis Profil > Réglages > Calendrier.
// Sans le premier, les routes répondent 404 comme si elles n'existaient pas.
// Sans le second, l'utilisateur n'a aucun jeton et rien ne peut être lu.

const crypto = require('crypto');
const db = require('../db');
const subprojects = require('./subprojects');
const { subProjectsForActivity } = subprojects;
const { buildCalendar } = require('./ical');
// Chantier Objectifs — D (tâche du jour, 15 septembre 2026) : requis
// uniquement pour valider une catégorie contre les catégories réelles de
// l'activité (isValidCategoryForActivity/categoriesForActivity) et déclencher
// le moteur d'auto-planification après création d'une tâche — même précédent
// que server/lib/subprojects.js (chantier C), qui importe déjà goals.js pour
// la même raison. Le contrat "jamais le texte d'un objectif" plus haut ne
// concerne que le flux .ics lu par un tiers ; ceci reste une écriture
// authentifiée par session, jamais exposée au flux .ics.
const goals = require('./goals');
const goalsauto = require('./goalsauto');

// ===================== L'INTERRUPTEUR SERVEUR =====================
// Lu à chaque appel plutôt que mis en cache au démarrage : c'est une garde de
// confidentialité, elle doit pouvoir se refermer sans redéploiement.
function isFeedEnabled() {
  return process.env.NOESIS_CALENDAR_FEED === '1';
}

// ===================== LE JETON =====================
// L'URL du flux EST le mot de passe : quiconque l'a lit les noms des
// sous-projets de son propriétaire, et une URL d'abonnement se retrouve en
// clair dans les réglages d'un téléphone. D'où :
//   · 32 octets tirés de crypto.randomBytes (module natif, aucune dépendance
//     ajoutée) — 256 bits, indevinable ;
//   · base64url, donc utilisable tel quel dans un chemin d'URL, sans
//     échappement et sans caractère qu'un lecteur de calendrier pourrait
//     recoder ;
//   · une table dédiée, RÉVOCABLE et régénérable depuis Profil.
//
// ⚠️ Le jeton est stocké EN CLAIR, contrairement au PIN (server/lib/auth.js,
// haché par scrypt). Ce n'est pas un oubli : l'utilisateur doit pouvoir
// RELIRE son URL pour la recoller sur un deuxième appareil, ce qu'un haché
// interdirait — il faudrait alors régénérer, donc casser l'abonnement déjà
// posé, à chaque fois qu'on veut revoir l'adresse. Le compromis est celui de
// tout jeton porteur (comme l'endpoint d'une souscription push, déjà stocké
// en clair ici) : sa valeur est sa capacité, et sa défense est sa longueur et
// sa révocabilité, pas son stockage.
//
// ⚠️ ET C'EST UN MÉCANISME D'AUTHENTIFICATION NOUVEAU pour ce projet. L'app
// faisait jusqu'ici confiance à l'id stocké dans le navigateur, et
// server/lib/auth.js ne couvre que la RÉCUPÉRATION d'un profil par code PIN.
// Ici l'appelant est un robot Google ou Apple, sans session ni navigateur :
// l'URL doit donc suffire à elle seule. Signalé explicitement à Emilien.
function generateToken() {
  return crypto.randomBytes(32).toString('base64url');
}

// Un seul flux par personne (choix d'Emilien au cadrage du 4 septembre 2026) :
// une URL unique couvrant toutes ses activités, donc un seul abonnement à
// poser sur le téléphone et un seul geste pour tout révoquer.
function getTokenRow(userId) {
  if (!userId) return null;
  return db.prepare('SELECT * FROM calendar_feed_tokens WHERE userId = ?').get(userId) || null;
}

function findUserIdByToken(token) {
  if (typeof token !== 'string' || !token) return null;
  // Forme contrôlée avant d'interroger la base : un jeton qui n'a pas la tête
  // d'un jeton n'a aucune raison de coûter une requête.
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) return null;
  const row = db.prepare('SELECT userId FROM calendar_feed_tokens WHERE token = ?').get(token);
  return row ? row.userId : null;
}

// Crée le flux s'il n'existe pas encore, ou remplace le jeton existant
// (régénération). Dans les deux cas l'ancien jeton cesse immédiatement de
// fonctionner : c'est le geste à faire si une URL a fuité.
function issueToken(userId) {
  const token = generateToken();
  const now = new Date().toISOString();
  const existing = getTokenRow(userId);
  if (existing) {
    db.prepare('UPDATE calendar_feed_tokens SET token = ?, createdAt = ?, lastAccessAt = NULL WHERE userId = ?')
      .run(token, now, userId);
  } else {
    db.prepare('INSERT INTO calendar_feed_tokens (userId, token, createdAt) VALUES (?, ?, ?)')
      .run(userId, token, now);
  }
  return getTokenRow(userId);
}

// Révocation : la ligne disparaît. L'abonnement déjà posé sur le téléphone ne
// reçoit plus rien (404) — c'est voulu et visible, plutôt qu'un flux qui se
// viderait en silence et laisserait croire qu'il n'y a plus d'échéance.
function revokeToken(userId) {
  const info = db.prepare('DELETE FROM calendar_feed_tokens WHERE userId = ?').run(userId);
  return info.changes > 0;
}

// Trace de dernière lecture, pour qu'Emilien puisse constater qu'un
// abonnement est bien actif (« Google est-il vraiment passé ? »). Une date,
// rien d'autre : ni adresse IP, ni agent utilisateur, ni journal d'accès.
function touchToken(userId) {
  db.prepare('UPDATE calendar_feed_tokens SET lastAccessAt = ? WHERE userId = ?')
    .run(new Date().toISOString(), userId);
}

// ===================== LE CONTENU =====================

// DTEND EST EXCLUSIF sur un événement daté (RFC 5545 §3.8.2.2) : pour une
// clôture au 12 mars, c'est DTSTART 20260312 et DTEND 20260313. Se tromper
// décale tout l'affichage d'un jour, ou fait disparaître l'événement.
//
// Arithmétique en UTC (Date.UTC + setUTCDate) et non en heure locale : un
// changement d'heure survenant cette nuit-là ferait autrement retomber
// « +1 jour » sur le même jour ou deux jours plus loin.
function addDay(isoDay) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDay || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// Les activités dont l'utilisateur est membre. Même requête que
// GET /api/activities (server/routes/activities.js, zone "Gestion des
// activités") : on ne lit que `activities` et `activity_members`, jamais
// sub_projects — les clôtures passent obligatoirement par la fonction de
// Sous-projets, voir juste en dessous.
function activitiesForUser(userId) {
  return db.prepare(`
    SELECT a.id, a.name FROM activities a
    JOIN activity_members m ON m.activityId = a.id
    WHERE m.userId = ? AND a.active = 1
    ORDER BY a.id
  `).all(userId);
}

// ⚠️ CONTRAT AVEC LA DISCUSSION "SOUS-PROJETS" : les clôtures sont lues par
// subProjectsForActivity(activityId, includeClosed), jamais en interrogeant
// sub_projects directement. La règle de visibilité (OPEN_ONLY, le `>=` qui
// garde le sous-projet visible LE JOUR de sa clôture) est écrite une seule
// fois, chez eux, et elle a déjà bougé une fois.
//
// includeClosed = true : choix d'Emilien au cadrage du 4 septembre 2026 — un
// sous-projet déjà clôturé RESTE dans le calendrier, comme mémoire de ce qui
// a été fait. C'est cohérent avec la conception du volet Sous-projets, où la
// clôture masque sans supprimer.
//
// Un sous-projet supprimé, lui, disparaît du flux au rafraîchissement suivant
// sans rien à faire : le calendrier est reconstruit à chaque lecture, il n'y a
// aucun état à nettoyer.
// ⚠️ CONTRAT AVEC « PLANNING D'OBJECTIFS » (server/lib/goals.js, 12 septembre
// 2026) : réutilise ce même flux plutôt que d'en dupliquer un (décision
// prise au cadrage avec Emilien) — même minimisation stricte que pour les
// sous-projets ci-dessus (nom de l'activité, libellé de la période, date ;
// JAMAIS le texte de l'objectif lui-même, qui peut être personnel). Lu
// directement dans goal_periods plutôt qu'en import circulaire vers
// goals.js (qui, lui, dépend de server/db.js et de lib/community.js — pas de
// ce fichier).
// Exclusions d'export (réglage Calendrier) : Set de "activityId|poleKey".
function exclusionsForUser(userId) {
  const set = new Set();
  db.prepare('SELECT activityId, poleKey FROM calendar_export_excluded WHERE userId = ?').all(userId)
    .forEach((r) => set.add(r.activityId + '|' + r.poleKey));
  return set;
}
function isExcluded(set, activityId, key) {
  if (set.has(activityId + '|')) return true;
  if (!key) return false;
  return set.has(activityId + '|' + goals.resolveToPole(activityId, key));
}

function exportSelectionForUser(userId) {
  const set = exclusionsForUser(userId);
  return activitiesForUser(userId).map((a) => ({
    id: a.id,
    name: a.name,
    included: !set.has(a.id + '|'),
    poles: (goals.categoriesForActivity(a.id) || []).map((p) => ({
      key: p.key, label: p.label, included: !set.has(a.id + '|' + p.key),
    })),
  }));
}

function setExportIncluded(userId, activityId, poleKey, included) {
  assertActivityMember(userId, activityId);
  const key = poleKey || '';
  // Réactiver une activité réactive aussi tous ses pôles.
  if (included && key === '') db.prepare('DELETE FROM calendar_export_excluded WHERE userId = ? AND activityId = ?').run(userId, activityId);
  else if (included) db.prepare('DELETE FROM calendar_export_excluded WHERE userId = ? AND activityId = ? AND poleKey = ?').run(userId, activityId, key);
  else db.prepare('INSERT OR IGNORE INTO calendar_export_excluded (userId, activityId, poleKey) VALUES (?, ?, ?)').run(userId, activityId, key);
}

// Tâches datées et objectifs hebdomadaires (demande d'Emilien).
function goalContentEventsForUser(userId, excl) {
  const events = [];
  for (const activity of activitiesForUser(userId)) {
    if (excl.has(activity.id + '|')) continue;
    const goalstasks = require('./goalstasks');
    const pt = require('./portee');
    for (const t of goalstasks.allTasksWithGroup(activity.id, false, userId)) { // viewerId : activité partagée = ses tâches (ou celles de la portée gérée), jamais celles des autres
      if (!t.dueDate || t.done) continue;
      if (isExcluded(excl, activity.id, t.poleKey || t.key)) continue;
      const end = addDay(t.dueDate);
      if (!end) continue;
      events.push({ uid: 'task-' + t.id + '@noesis', startDate: t.dueDate, endDate: end, summary: t.label, description: 'Activité : ' + activity.name + ' · ' + t.groupLabel });
    }
    const rows = db.prepare(`
      SELECT w.id, w.weekIndex, w.text, gp.startDate, gp.category FROM goal_weekly w
      JOIN goal_periods gp ON gp.id = w.periodId
      WHERE gp.activityId = ? AND w.text != ''
    `).all(activity.id);
    for (const r of rows) {
      if (isExcluded(excl, activity.id, r.category)) continue;
      if (!pt.objectifVisible(userId, activity.id, null, r.category)) continue; // objectifs hebdomadaires d'une activité partagée : responsables de la portée seulement
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(r.startDate || '');
      if (!m) continue;
      const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 7 * (r.weekIndex - 1)));
      const start = d.toISOString().slice(0, 10);
      events.push({ uid: 'goalweekly-' + r.id + '@noesis', startDate: start, endDate: addDay(start), summary: r.text, description: 'Objectif hebdomadaire · ' + activity.name });
    }
  }
  return events;
}

function goalPeriodEventsForUser(userId) {
  const excl = exclusionsForUser(userId);
  const events = [];
  const rows = db.prepare(`
    SELECT gp.id, gp.activityId, gp.category, a.name AS activityName, gp.periodIndexInCycle, gp.endDate
    FROM goal_periods gp
    JOIN activities a ON a.id = gp.activityId
    JOIN activity_members m ON m.activityId = gp.activityId
    WHERE m.userId = ? AND a.active = 1
      AND (gp.mainGoalText != '' OR EXISTS (SELECT 1 FROM goal_weekly w WHERE w.periodId = gp.id AND w.text != ''))
  `).all(userId);

  const ptp = require('./portee');
  for (const r of rows) {
    if (isExcluded(excl, r.activityId, r.category)) continue;
    if (!ptp.objectifVisible(userId, r.activityId, null, r.category)) continue; // bilan de période = objectifs : responsables de la portée seulement en activité partagée
    const end = addDay(r.endDate);
    if (!end) continue;
    events.push({
      uid: 'goalperiod-' + r.id + '@noesis',
      startDate: r.endDate,
      endDate: end,
      summary: 'Bilan — Période ' + r.periodIndexInCycle + ' (' + r.activityName + ')',
      description: 'Activité : ' + r.activityName,
    });
  }
  return events;
}

function eventsForUser(userId) {
  const events = [];
  const excl = exclusionsForUser(userId);
  for (const activity of activitiesForUser(userId)) {
    if (excl.has(activity.id + '|')) continue;
    const subProjects = subProjectsForActivity(activity.id, true);
    for (const sp of subProjects) {
      if (!sp.closesAt) continue;
      const end = addDay(sp.closesAt);
      if (!end) continue;
      events.push({
        // UID STABLE : c'est lui qui fait qu'une date modifiée MET À JOUR
        // l'événement au lieu d'en créer un second. Il ne dépend que de
        // l'identifiant du sous-projet — ni de son nom, ni de sa date, ni de
        // l'utilisateur qui lit le flux (deux membres de la même activité
        // partagée voient donc le même événement, ce qui est correct : c'est
        // la même échéance).
        uid: 'subproject-' + sp.id + '@noesis',
        startDate: sp.closesAt,
        endDate: end,
        // L'événement tombe LE JOUR de la clôture, comme dans l'app : le
        // sous-projet est encore visible ce jour-là et disparaît le lendemain.
        summary: sp.name,
        description: 'Activité : ' + activity.name,
      });
    }
  }
  events.push(...goalPeriodEventsForUser(userId));
  events.push(...goalContentEventsForUser(userId, excl));
  // Tri par date puis par identifiant : le flux d'un même état est toujours
  // identique octet pour octet, ce qui évite de faire croire à un changement
  // à chaque relecture.
  events.sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : a.uid < b.uid ? -1 : 1));
  return events;
}

function buildFeedForUser(userId, now) {
  return buildCalendar({
    name: 'Noesis — echeances',
    events: eventsForUser(userId),
    now: now,
  });
}

// ===================== VUE CALENDRIER D'UNE PÉRIODE D'OBJECTIF (15 septembre
// 2026, discussion "Objectifs — D : Calendrier & intégrations") =====================
// Demande d'Emilien : « intégrer un calendrier au volet objectif (page 2 du
// volet Objectifs) [...] chaque ligne représente 1 jour ». Contrairement au
// flux .ics ci-dessus (lu par un serveur tiers, sans session), cette
// fonction sert une route authentifiée par SESSION (server/routes/calendar.js,
// GET /activities/:id/goals-days), appelée uniquement par l'app pour un
// membre de l'activité qui regarde déjà sa propre page 2 — la minimisation
// stricte du flux .ics ne s'applique donc pas ici de la même façon (rien ne
// sort vers un tiers). On reste malgré tout prudent par cohérence avec le
// reste de ce volet : cette fonction ne renvoie QUE des minutes agrégées par
// jour, jamais le texte d'un objectif.
//
// ⚠️ Le contrôle d'accès (assertActivityMember) reste une copie volontaire, à
// l'identique, de requireMembership() dans server/routes/goals.js plutôt
// qu'un import de ce fichier-là — seule la validation de catégorie importe
// désormais goals.js (voir le require en tête de fichier), pour rester
// correcte sur une activité aux catégories personnalisées (chantier Objectifs
// — B, 15 septembre 2026) : un Set figé aux 3 catégories historiques
// rejetterait à tort toute catégorie personnalisée valide.

function assertActivityMember(userId, activityId) {
  const activity = db.prepare('SELECT id FROM activities WHERE id = ?').get(activityId);
  if (!activity) throw Object.assign(new Error('Activité introuvable.'), { statusCode: 404 });
  const membership = db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(activityId, userId);
  if (!membership) throw Object.assign(new Error("Vous n'êtes pas membre de cette activité."), { statusCode: 403 });
}

// Jour local du serveur (America/Toronto, voir server/index.js) — même
// construction que todayLocal() dans server/lib/duereminders.js, dupliquée
// ici plutôt qu'importée pour la même raison qu'ailleurs dans ce fichier.
function todayLocalDay() {
  return require('./dates').userToday(); // jour de la requête en cours (fuseau du téléphone), sinon jour du processus
}

// 28 jours (4 semaines) par période, par construction du volet Objectifs —
// voir PERIOD_DAYS/WEEKS_PER_PERIOD dans server/lib/goals.js (non importés
// ici, voir plus haut). La borne `guard` est un filet de sécurité, pas une
// hypothèse remise en cause : elle évite une boucle infinie si jamais
// startDate/endDate étaient un jour incohérents, sans dépendre d'une
// constante partagée avec goals.js.
// Tâches du jour déjà créées (voir createDayTask ci-dessous), groupées par
// dueDate — utilisé UNIQUEMENT pour peupler la vue calendrier d'une période,
// jamais le flux .ics. Traverse sub_projects/sub_project_items directement
// (comme goalPeriodEventsForUser plus haut vis-à-vis de goal_periods) plutôt
// que d'ajouter une fonction dans subprojects.js qui n'a pas de raison de
// connaître dueDate.
//
// ⚠️ 26 septembre 2026, correctif d'un bug signalé par Emilien (« tâche
// capturée via la bulle IA, plus visible sur la page 3 ») : cette fonction
// filtrait auparavant sur `sp.goalCategory = category` (une seule
// catégorie, celle actuellement ouverte en page 2/3). Or la capture libre
// (page 1) classe chaque tâche par IA dans N'IMPORTE QUEL pôle/secteur de
// l'activité (server/lib/goalstaskclassify.js), indépendamment de celui
// affiché — une tâche classée ailleurs disparaissait donc silencieusement du
// calendrier, alors qu'elle avait bien une dueDate valide (confirmé :
// goalscaptureplace.js#autoPlaceTask en pose toujours une). Corrigé en
// retirant le filtre de catégorie : la fenêtre de dates (startDate/endDate)
// de la période actuellement ouverte reste le seul filtre, mais TOUTES les
// tâches de l'activité tombant dans cette fenêtre s'affichent désormais,
// quel que soit leur pôle/secteur — chaque tâche porte sa propre catégorie
// (`category`) pour que le client puisse signaler celles qui n'appartiennent
// pas au secteur actuellement affiché (voir renderGoalsCalendarDays, app.js).
//
// 1er octobre 2026 (demande de Gaspard) : le détail d'une période ne montre
// plus que les tâches du pôle/secteur affiché (`categoryKeys`, optionnel —
// absent = comportement d'origine). Un pôle inclut ses tâches directes + celles
// de ses secteurs ; un secteur ne montre que les siennes (voir periodDaysForUser).
function dayTasksByDate(activityId, startDate, endDate, categoryKeys, viewerId) {
  let rows = db.prepare(`
    SELECT i.id, i.label, i.done, i.dueDate, i.autoCaptured, i.seenAt, i.medianMinutes, i.maxMinutes, i.plannedUserId, i.doneBy, sp.goalCategory AS category
    FROM sub_project_items i
    JOIN sub_projects sp ON sp.id = i.subProjectId
    WHERE sp.activityId = ? AND i.dueDate BETWEEN ? AND ?
    ORDER BY i.position ASC, i.id ASC
  `).all(activityId, startDate, endDate);
  if (Array.isArray(categoryKeys)) rows = rows.filter((r) => categoryKeys.includes(r.category));
  if (viewerId) rows = require('./portee').filterTasks(rows, viewerId, activityId, (r) => r.category); // activité partagée : ses tâches (ou celles de la portée gérée)
  const byDate = {};
  rows.forEach((r) => {
    if (!byDate[r.dueDate]) byDate[r.dueDate] = [];
    // 25 septembre 2026 (badges « non vu », restructuration du volet
    // Objectifs en 3 pages) : `unseen` — point violet par tâche demandé par
    // Emilien pour la page 3 (calendrier), calculé ici plutôt que renvoyer
    // autoCaptured/seenAt bruts : seule une tâche autoCaptured ET pas encore
    // vue doit afficher le point, le client n'a pas besoin de recalculer
    // cette règle lui-même.
    byDate[r.dueDate].push({ id: r.id, label: r.label, done: !!r.done, unseen: !!r.autoCaptured && !r.seenAt, category: r.category, date: r.dueDate });
  });
  return byDate;
}

function periodDaysForUser(userId, activityId, category, periodNumber, opts) {
  assertActivityMember(userId, activityId);
  // 27 septembre 2026 (discussion "B. Objectifs — Calendrier & intégrations"),
  // bug signalé par Emilien (« le calendrier n'est pas visible » après avoir
  // enregistré un objectif périodique) — reproduit sur staging, tracé jusqu'ici :
  // ce contrôle utilisait encore isValidCategoryForActivity SEULE (pôles
  // uniquement), jamais mis à jour depuis le 21 septembre 2026 (« Secteurs
  // dans l'arbre périodique »), qui a rendu les SECTEURS valides comme
  // catégorie porteuse d'objectifs — server/lib/goals.js prévoit déjà
  // isValidCategoryOrSecteurForActivity()/assertCategoryOrSecteurForActivity()
  // pour ça (utilisée depuis par setMainGoal() et consorts, et par le Chrono
  // via entrycategory.js) ; ce fichier ne l'avait jamais adoptée. Toute
  // période appartenant à un SECTEUR (le cas normal aujourd'hui, pas
  // l'exception) était donc rejetée ici avec « Catégorie invalide. » (400),
  // empêchant le calendrier de charger le moindre jour — masqué, jamais
  // visible côté page 3, quel que soit l'état de l'objectif périodique.
  goals.assertCategoryOrSecteurForActivity(activityId, category);
  const period = db.prepare(`
    SELECT id, startDate, endDate FROM goal_periods
    WHERE activityId = ? AND category = ? AND periodNumber = ?
  `).get(activityId, category, periodNumber);
  if (!period) throw Object.assign(new Error('Période introuvable.'), { statusCode: 404 });

  if (!(opts && opts.sansRebalance)) { try { require('./goalsoverload').rebalance(userId, activityId); } catch (e) { /* non bloquant */ } try { require('./goalsperiodlate').verifier(userId, activityId); } catch (e) { /* non bloquant */ } // rééquilibrage silencieux (retards urgents, surcharge) à l'ouverture du calendrier ; sansRebalance : lecture pure (connecteur IA)
  }
  const vus = require('./portee').membresVisibles(userId, activityId); // activité partagée : le temps réel de soi et des membres de la portée gérée seulement
  const rows = db.prepare(`
    SELECT isoDate, COALESCE(SUM(durationSeconds), 0) AS seconds
    FROM time_entries
    WHERE activityId = ? AND isoDate BETWEEN ? AND ? AND durationSeconds >= 60${vus ? ' AND userId IN (' + [...vus].map(() => '?').join(',') + ')' : ''}
    GROUP BY isoDate
  `).all(activityId, period.startDate, period.endDate, ...(vus ? [...vus] : []));
  const secondsByDay = {};
  rows.forEach((r) => { secondsByDay[r.isoDate] = r.seconds; });
  const categoryKeys = [category];
  if (goals.parentKeyFor(activityId, category) === null) {
    goals.secteursForPole(activityId, category).forEach((sec) => categoryKeys.push(sec.key));
  }
  const tasksByDay = dayTasksByDate(activityId, period.startDate, period.endDate, categoryKeys, userId);
  // Temps affiché par jour = temps ESTIMÉ des tâches de ce jour (rien d'autre ; aucun jour sans tâche n'a de temps).
  const goalscapacity = require('./goalscapacity');
  Object.keys(tasksByDay).forEach((d) => {
    tasksByDay[d].forEach((t) => { t.minutes = goalscapacity.taskMinutes(userId, activityId, t.category, t.label, t); });
  });

  const today = todayLocalDay();
  const days = [];
  let cursor = period.startDate;
  let dayInWeek = 0;
  let weekIndex = 1;
  let guard = 0;
  while (cursor && cursor <= period.endDate && guard < 60) {
    days.push({
      date: cursor,
      weekIndex: weekIndex,
      actualMinutes: Math.round((secondsByDay[cursor] || 0) / 60),
      estimatedMinutes: (tasksByDay[cursor] || []).reduce((s, t) => s + (t.minutes || 0), 0),
      isToday: cursor === today,
      tasks: tasksByDay[cursor] || [],
    });
    dayInWeek += 1;
    if (dayInWeek === 7) { dayInWeek = 0; weekIndex += 1; }
    cursor = addDay(cursor);
    guard += 1;
  }

  return { periodId: period.id, startDate: period.startDate, endDate: period.endDate, days };
}

// ===================== TÂCHE DU JOUR (15 septembre 2026, discussion
// "Objectifs — D") =====================
// Demande d'Emilien : « lorsqu'on clique sur une journée, [...] ajouter la
// tâche à réaliser sur celle-ci [...] transmise [...] dans la section
// sous-projet de la fenêtre activité, sous la catégorie appropriée ». Cadré
// avec Emilien : (1) réutilise sub_projects.goalCategory déjà posé par le
// chantier C plutôt qu'un champ dédié ; (2) la tâche doit pouvoir être reprise
// par le moteur d'auto-planification Offre1 de C si l'activité l'a activé —
// d'où plannedUserId = l'auteur de la tâche, et l'appel à
// goalsauto.onSubProjectItemChanged() en toute fin, exactement comme le fait
// déjà server/routes/subprojects.js pour une tâche créée via le formulaire
// classique.
//
// Le flux .ics (eventsForUser ci-dessus) N'EST PAS étendu à ces tâches : il
// reste sur sa minimisation d'origine (nom du sous-projet, pas des tâches).
// Un abonné Apple/Google voit donc déjà la catégorie ("Entreprise", etc.) au
// prochain rafraîchissement du flux existant dès que le sous-projet porte une
// échéance — la tâche elle-même n'a pas de date de clôture propre à exposer.

// Sous-projet "catégorie" : le premier sous-projet ouvert de l'activité déjà
// rattaché à cette catégorie (créé par ce flux ou posé manuellement via
// PUT /api/sub-projects/:id, chantier C), sinon un nouveau, nommé d'après le
// libellé de la catégorie. Requête directe plutôt qu'un ajout de fonction
// dans subprojects.js : lecture étroite, à usage unique, qui n'a pas sa place
// dans son contrat public.
function findCategorySubProjectId(activityId, category) {
  const row = db.prepare(`
    SELECT sp.id FROM sub_projects sp
    WHERE sp.activityId = ? AND sp.goalCategory = ?
      AND (sp.closesAt IS NULL OR sp.closesAt >= date('now','localtime'))
    ORDER BY sp.position ASC, sp.id ASC
    LIMIT 1
  `).get(activityId, category);
  return row ? row.id : null;
}

function categoryLabel(activityId, category) {
  const active = goals.categoriesForActivity(activityId) || [];
  const found = active.find((c) => c.key === category);
  return found ? found.label : category;
}

function findOrCreateCategorySubProject(activityId, userId, category) {
  const existingId = findCategorySubProjectId(activityId, category);
  if (existingId) return subprojects.getSubProject(existingId);

  const created = subprojects.createSubProject(activityId, userId, categoryLabel(activityId, category), '', null);
  return subprojects.updateSubProject(created.id, { goalCategory: category });
}

// Un sous-projet neuf n'a aucune section (choix d'Emilien, voir
// subprojects.js) : la première tâche du jour en ouvre une, les suivantes la
// réutilisent.
function ensureTasksSection(subProjectId, userId) {
  const existing = db.prepare(`
    SELECT id, subProjectId FROM sub_project_sections
    WHERE subProjectId = ? AND kind = 'tasks'
    ORDER BY position ASC, id ASC LIMIT 1
  `).get(subProjectId);
  if (existing) return existing;
  return subprojects.createSection(subProjectId, userId, 'tasks', '');
}

function createDayTask(userId, activityId, category, isoDate, label) {
  assertActivityMember(userId, activityId);
  // 27 septembre 2026 (discussion "B. Objectifs — Calendrier & intégrations"),
  // même correctif que periodDaysForUser ci-dessus, même cause : ce contrôle
  // utilisait isValidCategoryForActivity SEULE (pôles uniquement), jamais mis
  // à jour depuis le 21 septembre 2026 (« Secteurs dans l'arbre périodique »).
  // Conséquence concrète ici : le bouton « + » d'ajout de tâche quotidienne
  // (public/app.js, goalsCalendarAddTaskBtn) échouait avec « Catégorie
  // invalide. » (400) pour toute période appartenant à un SECTEUR — c'est-à-
  // dire le cas normal aujourd'hui. On adopte
  // goals.assertCategoryOrSecteurForActivity() (déjà exportée par
  // server/lib/goals.js, déjà utilisée par setMainGoal() et par le Chrono via
  // entrycategory.js) pour accepter pôles ET secteurs.
  goals.assertCategoryOrSecteurForActivity(activityId, category);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) {
    throw Object.assign(new Error('Date invalide.'), { statusCode: 400 });
  }
  const clean = typeof label === 'string' ? label.trim() : '';
  if (!clean) throw Object.assign(new Error('Intitulé de la tâche requis.'), { statusCode: 400 });
  if (clean.length > 300) throw Object.assign(new Error('Intitulé trop long (300 caractères maximum).'), { statusCode: 400 });

  const subProject = findOrCreateCategorySubProject(activityId, userId, category);
  const section = ensureTasksSection(subProject.id, userId);
  const item = subprojects.createItem(section, clean, { dueDate: isoDate, plannedUserId: userId });

  // Interaction demandée par Emilien avec le moteur Offre1 de C : si actif
  // sur cette activité/catégorie, cette tâche fraîchement créée (déjà
  // plannedUserId = userId ci-dessus) peut être reprise dans le prochain
  // objectif hebdomadaire composé automatiquement — jamais bloquant.
  const auto = goalsauto.onSubProjectItemChanged(activityId, category);

  return {
    id: item.id,
    label: item.label,
    done: item.done,
    dueDate: item.dueDate,
    subProjectId: subProject.id,
    subProjectName: subProject.name,
    autoPlanned: auto.processed > 0,
  };
}

module.exports = {
  isFeedEnabled,
  getTokenRow,
  findUserIdByToken,
  issueToken,
  revokeToken,
  touchToken,
  addDay,
  activitiesForUser,
  exportSelectionForUser,
  setExportIncluded,
  buildFeedForUser,
  periodDaysForUser,
  createDayTask,
};
