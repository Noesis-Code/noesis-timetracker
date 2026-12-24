const express = require('express');
const db = require('../db');
const {
  sharedActivitiesForUser, sharedFeedForUser, followingFeedForUser, activityMembersForUser,
  activityMessagesForUser, postActivityMessage, markActivityMessagesRead, unreadMessageCountsForUser,
  activityBreakdownForUser, activityChartBreakdownForUser, activityTotalRange, activityTimesheetForUser,
} = require('../lib/community');
const { notifyActivityMessage } = require('../lib/push');
const discussionFiles = require('../lib/discussionfiles');
const messageReports = require('../lib/messagereports');
const textlimits = require('../lib/textlimits');
const { containsBlockedWord, BLOCKED_MESSAGE } = require('../lib/blockedwords');
const { sendMail } = require('../lib/mail');
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'confidentialite.noesis@gmail.com';
// ⚠️ 3 septembre 2026 (Activité — général) : import ajouté pour renvoyer le
// LIBELLÉ de la période du graphique ("Cette semaine", "Ce mois-ci"...).
// periodRange est déjà la source de ces libellés partout ailleurs — aucune
// ligne de server/lib/period.js n'est modifiée, elle est seulement appelée.
const { periodRange } = require('../lib/period');
// 17 septembre 2026 (suppression totale des sous-projets) : ?subProject= du
// filtre de comparaison entre membres devient ?category=, validée contre les
// catégories RÉELLES de l'activité — voir GET /community/activity-stats.
const goals = require('../lib/goals');
const { computeTrustScore } = require('../lib/trustscore');
const communities = require('../lib/communities');

// Longueur maximale d'un message du fil de discussion : généreuse pour une
// conversation, mais bornée — le corps de requête d'Express est certes déjà
// limité globalement à 5 Mo (voir server/index.js, pour l'import CSV et les
// photos de profil), ce n'est pas une raison pour laisser stocker un roman
// par message.
const MAX_MESSAGE_LENGTH = 2000;

const router = express.Router();

// Contrôle d'accès commun à toutes les routes /community/activity-* : profil
// existant, activité existante, appelant membre de cette activité, activité
// bien partagée (>= 2 membres). Factorisé pour éviter la 4e copie du même
// enchaînement de vérifs (activity-feed, activity-members, activity-stats,
// activity-timesheet). Renvoie soit { error: { status, body } } soit
// { activity }.
function checkSharedActivityAccess(userId, activityId) {
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return { error: { status: 404, body: { error: 'Profil introuvable.' } } };

  const activity = db.prepare('SELECT id, name FROM activities WHERE id = ?').get(activityId);
  if (!activity) return { error: { status: 404, body: { error: 'Activité introuvable.' } } };

  const membership = db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(activityId, userId);
  if (!membership) return { error: { status: 403, body: { error: "Vous n'êtes pas membre de cette activité." } } };
  if (require('../lib/portee').sansAcces(userId, activityId)) return { error: { status: 403, body: { error: 'Votre accès à cette activité se limite à votre fiche d’employé (Management).', code: 'ACCES_FICHE_SEULE' } } };

  const membersCount = db.prepare('SELECT COUNT(*) AS n FROM activity_members WHERE activityId = ?').get(activityId).n;
  if (membersCount < 2) return { error: { status: 400, body: { error: "Cette activité n'est pas partagée." } } };

  return { activity };
}

// Communauté = MES activités partagées (celles où je suis membre ET qui ont
// >= 2 membres), avec un classement par activité. Jamais les activités
// (encore) solo, ni celles des autres auxquelles je n'appartiens pas.
router.get('/community', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  const period = ['day', 'week', 'month', 'year'].includes(req.query.period) ? req.query.period : 'week';
  res.json(sharedActivitiesForUser(userId, period, req.query.date || null, req.timezone));
});

// Mon score d'exécution (calcul serveur, voir lib/trustscore.js). Le score des AUTRES membres n'est pas exposé tant
// que le partage choisi par le membre n'existe pas.
router.get('/community/my-score', (req, res) => {
  res.json(computeTrustScore(req.userId, undefined, req.timezone));
});

// Détail d'UNE activité partagée précise (section Membres > sélecteur
// d'activité) : sessions + notes des AUTRES membres de cette activité
// uniquement, jamais de toutes les activités partagées mélangées — voir
// sharedFeedForUser(userId, activityId) dans lib/community.js.
// ----- Communautés gratuites (1er nov. 2026) : voir lib/communities.js. Le tarif est affiché, jamais encaissé. -----
router.get('/community/groups', (req, res) => {
  res.json({ groups: communities.listFor(req.userId, req.query.q) });
});

router.get('/community/network', (req, res) => {
  res.json(communities.network(req.userId));
});

router.post('/community/groups', (req, res) => {
  const nameChk = textlimits.clean(req.body.name, { max: 60, word: 'Nom', kind: 'text' });
  if (nameChk.error) return res.status(400).json({ error: nameChk.error });
  if (!nameChk.text) return res.status(400).json({ error: 'Donnez un nom à votre communauté.' });
  const topicChk = textlimits.clean(req.body.topic, { max: 300, word: 'Sujet', kind: 'text' });
  if (topicChk.error) return res.status(400).json({ error: topicChk.error });
  const sectorChk = textlimits.clean(req.body.sector, { max: 30, word: 'Secteur', kind: 'title' });
  if (sectorChk.error) return res.status(400).json({ error: sectorChk.error });
  const price = req.body.priceCents === undefined ? 0 : Number(req.body.priceCents);
  if (!Number.isInteger(price) || price < 0 || price > communities.MAX_PRICE_CENTS) return res.status(400).json({ error: 'Tarif invalide.' });
  if (containsBlockedWord(nameChk.text + ' ' + topicChk.text + ' ' + sectorChk.text)) return res.status(422).json({ error: BLOCKED_MESSAGE, blocked: true });
  const r = communities.create(req.userId, nameChk.text, topicChk.text, price, sectorChk.text);
  if (r.error) return res.status(400).json({ error: r.error });
  res.status(201).json(communities.get(req.userId, r.id));
});

router.get('/community/groups/:id', (req, res) => {
  const g = communities.get(req.userId, Number(req.params.id));
  if (!g) return res.status(404).json({ error: 'Communauté introuvable.' });
  // Le fil n'est lisible que par les membres : jamais d'aperçu pour un visiteur.
  res.json(Object.assign({}, g, { posts: g.joined ? communities.posts(g.id) : [] }));
});

router.get('/community/groups/:id/members', (req, res) => {
  const out = communities.membersGraph(req.userId, Number(req.params.id));
  if (!out) return res.status(404).json({ error: 'Communauté introuvable.' });
  res.json(out);
});

router.post('/community/groups/:id/join', (req, res) => {
  if (!communities.join(req.userId, Number(req.params.id))) return res.status(404).json({ error: 'Communauté introuvable.' });
  res.json(communities.get(req.userId, Number(req.params.id)));
});

router.delete('/community/groups/:id/join', (req, res) => {
  const g = communities.get(req.userId, Number(req.params.id));
  if (!g) return res.status(404).json({ error: 'Communauté introuvable.' });
  if (g.isOwner) return res.status(400).json({ error: 'Le créateur ne peut pas quitter sa communauté.' });
  communities.leave(req.userId, g.id);
  res.json({ ok: true });
});

router.delete('/community/groups/:id', (req, res) => {
  if (!communities.remove(req.userId, Number(req.params.id))) return res.status(404).json({ error: 'Communauté introuvable.' });
  res.json({ ok: true });
});

router.post('/community/groups/:id/posts', (req, res) => {
  const id = Number(req.params.id);
  if (!communities.get(req.userId, id)) return res.status(404).json({ error: 'Communauté introuvable.' });
  if (!communities.isMember(req.userId, id)) return res.status(403).json({ error: 'Rejoignez la communauté pour écrire.' });
  const bodyChk = textlimits.clean(req.body.body, { max: communities.MAX_POST_LENGTH, word: 'Message', kind: 'text' });
  if (bodyChk.error) return res.status(400).json({ error: bodyChk.error });
  if (!bodyChk.text) return res.status(400).json({ error: 'Message vide.' });
  if (containsBlockedWord(bodyChk.text)) return res.status(422).json({ error: BLOCKED_MESSAGE, blocked: true });
  res.status(201).json(communities.addPost(id, req.userId, bodyChk.text));
});

router.get('/community/activity-feed', (req, res) => {
  const userId = req.userId;
  const activityId = req.query.activityId;
  if (!userId || !activityId) return res.status(400).json({ error: 'userId et activityId requis.' });

  const check = checkSharedActivityAccess(userId, activityId);
  if (check.error) return res.status(check.error.status).json(check.error.body);

  res.json({ activityName: check.activity.name, entries: sharedFeedForUser(userId, activityId) });
});

// Liste des membres d'UNE activité partagée précise, avec indicateur "en
// direct" (chrono actuellement en cours sur CETTE activité, pas un chrono
// quelconque) — section Membres > menu "⋮" d'une ligne > "Voir les
// membres". Mêmes contrôles d'accès que /community/activity-feed.
router.get('/community/activity-members', (req, res) => {
  const userId = req.userId;
  const activityId = req.query.activityId;
  if (!userId || !activityId) return res.status(400).json({ error: 'userId et activityId requis.' });

  const check = checkSharedActivityAccess(userId, activityId);
  if (check.error) return res.status(check.error.status).json(check.error.body);

  res.json({ activityName: check.activity.name, members: activityMembersForUser(activityId) });
});

// ---------- Fil de discussion d'UNE activité partagée ----------
// Mêmes contrôles d'accès que les autres routes /community/activity-* :
// seuls les membres ACTUELS d'une activité effectivement partagée lisent et
// écrivent dans son fil. Ici le message reste, même une fois le chrono
// arrêté, et il n'y a pas d'audience à choisir.

router.get('/community/activity-messages', (req, res) => {
  const userId = req.userId;
  const activityId = req.query.activityId;
  if (!userId || !activityId) return res.status(400).json({ error: 'userId et activityId requis.' });

  const check = checkSharedActivityAccess(userId, activityId);
  // Activité non partagée (un seul membre) : pas une erreur, simplement aucun
  // message — évite un 400 en console à chaque ouverture/préchargement.
  if (check.error && check.error.status === 400) {
    const act = db.prepare('SELECT name FROM activities WHERE id = ?').get(activityId);
    return res.json({ activityName: act ? act.name : '', messages: [] });
  }
  if (check.error) return res.status(check.error.status).json(check.error.body);

  // Messages que CE membre a signalés : masqués pour lui seulement.
  const hidden = new Set(messageReports.hiddenRefsFor(userId, 'activity:'));
  const messages = discussionFiles.attachFiles(activityMessagesForUser(activityId).filter((m) => !hidden.has('activity:' + m.id)));

  // markRead=0 permet de rafraîchir le fil en arrière-plan (rechargement
  // périodique tant que l'écran est ouvert) sans effacer la pastille de
  // non-lus si la personne n'est pas réellement en train de le regarder.
  // Par défaut (paramètre absent), une lecture vaut lecture.
  if (req.query.markRead !== '0') markActivityMessagesRead(activityId, userId);

  res.json({ activityName: check.activity.name, messages: messages });
});

router.post('/community/activity-messages', (req, res) => {
  const userId = req.userId;
  const activityId = req.body.activityId;
  if (!userId || !activityId) return res.status(400).json({ error: 'userId et activityId requis.' });

  const check = checkSharedActivityAccess(userId, activityId);
  if (check.error) return res.status(check.error.status).json(check.error.body);

  const bodyChk = textlimits.clean(req.body.body, { max: MAX_MESSAGE_LENGTH, word: 'Message', kind: 'text' });
  if (bodyChk.error) return res.status(400).json({ error: bodyChk.error });
  const body = bodyChk.text;
  // Pièce jointe optionnelle (image ou PDF, 5 Mo) : un message peut n'avoir que le fichier.
  let upload = null;
  if (req.body.attachment) {
    upload = discussionFiles.validateUpload(req.body.attachment);
    if (upload.error) return res.status(400).json({ error: upload.error });
  }
  if (!body && !upload) return res.status(400).json({ error: 'Message vide.' });

  if (containsBlockedWord(body)) return res.status(422).json({ error: BLOCKED_MESSAGE, blocked: true });

  const message = postActivityMessage(activityId, userId, body);
  if (upload) discussionFiles.saveFile(message.id, upload);
  discussionFiles.attachFiles(message);

  // Notification push aux autres membres (après l'enregistrement, sans await :
  // elle ne peut jamais faire échouer l'écriture — voir server/lib/push.js).
  notifyActivityMessage(activityId, userId, body || ('📎 ' + upload.fileName), message && message.id);

  res.status(201).json(message);
});

// Suppression d'un message : uniquement le sien. Le propriétaire de
// l'activité n'a AUCUN droit particulier ici — cohérent avec le reste de
// l'app, où chacun ne supprime que ses propres traces (une session, une
// note, son appartenance à une activité) et jamais celles des autres.
router.delete('/community/activity-messages/:id', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const message = db.prepare('SELECT id, activityId, userId FROM activity_messages WHERE id = ?').get(req.params.id);
  if (!message) return res.status(404).json({ error: 'Message introuvable.' });
  if (message.userId !== userId) return res.status(403).json({ error: 'Vous ne pouvez supprimer que vos propres messages.' });

  discussionFiles.deleteFilesOfMessage(message.id);
  db.prepare('DELETE FROM activity_messages WHERE id = ?').run(message.id);
  res.json({ ok: true });
});

// Signalement d'un message du fil (une seule fois par message et par membre).
// Le message est masqué pour le signaleur seulement ; l'administrateur reçoit
// un courriel (ref + motif, sans copier le texte) et la ligne reste en base.
router.post('/community/activity-messages/:id/report', async (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  const message = db.prepare('SELECT id, activityId, userId FROM activity_messages WHERE id = ?').get(req.params.id);
  if (!message) return res.status(404).json({ error: 'Message introuvable.' });
  const check = checkSharedActivityAccess(userId, message.activityId);
  if (check.error) return res.status(check.error.status).json(check.error.body);
  if (message.userId === userId) return res.status(400).json({ error: 'Vous ne pouvez pas signaler votre propre message.' });

  const r = messageReports.createReport(userId, 'activity:' + message.id, req.body.reason, req.body.detail);
  if (r.error) return res.status(r.status).json({ error: r.error });
  res.status(201).json({ ok: true });

  const text = 'Signalement #' + r.report.id + ' : ' + r.report.messageRef + ' (activité ' + message.activityId + ')\n' +
    'Motif : ' + messageReports.REASON_LABELS[r.report.reason] + (r.report.detail ? '\nPrécision : ' + r.report.detail : '') +
    '\nSignaleur : ' + userId + ' · auteur : ' + message.userId;
  sendMail({ to: CONTACT_EMAIL, subject: '[Noèsis — Signalement de message] #' + r.report.id, text })
    .catch((err) => console.error('[signalement] courriel non envoyé : ' + err.message));
});

// Signalement d'une publication du fil (une seule fois par publication et par membre, idempotent).
// Masquée pour le signaleur seulement ; l'équipe reçoit un courriel (ids + contenu signalé).
router.post('/community/posts/:id/report', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(401).json({ error: 'Non connecté.' });
  const r = messageReports.reportPost(userId, Number(req.params.id));
  if (r.error) return res.status(r.status).json({ error: r.error });
  res.status(r.already ? 200 : 201).json({ ok: true });
  if (r.already) return;
  const text = ['Signalement #' + r.report.id + ' : ' + r.report.messageRef,
    'Publication : ' + r.post.id + ' · auteur : ' + r.post.userId + ' · signalant : ' + userId,
    'Contenu signalé :', String(r.post.body).slice(0, 2000)].join('\n');
  sendMail({ to: CONTACT_EMAIL, subject: '[Noèsis — Signalement de publication] #' + r.report.id, text })
    .catch((err) => console.error('[signalement] courriel non envoyé : ' + err.message));
});

// Pièce jointe d'un message : réservée aux membres ACTUELS de l'activité
// (même contrôle que le fil), jamais servie publiquement.
router.get('/community/activity-message-files/:id', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(401).json({ error: 'Non connecté.' });
  const file = discussionFiles.getFile(req.params.id);
  if (!file) return res.status(404).json({ error: 'Fichier introuvable.' });
  const check = checkSharedActivityAccess(userId, file.activityId);
  if (check.error) return res.status(check.error.status).json(check.error.body);
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Disposition', 'inline; filename="' + file.fileName.replace(/[^\x20-\x7e]/g, '_') + '"');
  res.sendFile(file.path, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});

// Total des messages non lus, toutes activités partagées confondues — sert
// la pastille de l'onglet Communauté, consultable depuis n'importe quel
// onglet sans charger tout le reste du volet.
router.get('/community/unread-messages', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  const byActivity = unreadMessageCountsForUser(userId);
  const total = Object.keys(byActivity).reduce((sum, k) => sum + byActivity[k], 0);
  res.json({ total: total, byActivity: byActivity });
});

// Statistiques d'UNE activité partagée (section Membres) : mêmes trois
// périodes (semaine/mois/année) + répartition quotidienne que /stats, mais
// l'axe de comparaison est les MEMBRES de cette activité, pas mes activités
// entre elles — voir activityBreakdownForUser/activityDailyBreakdownForUser
// dans lib/community.js. Mêmes contrôles d'accès que activity-feed/-members.
router.get('/community/activity-stats', (req, res) => {
  const userId = req.userId;
  const activityId = req.query.activityId;
  if (!userId || !activityId) return res.status(400).json({ error: 'userId et activityId requis.' });

  const check = checkSharedActivityAccess(userId, activityId);
  if (check.error) return res.status(check.error.status).json(check.error.body);

  const refDate = req.query.date || null;
  // 17 septembre 2026 (suppression totale des sous-projets, remplace le
  // filtre ?subProject= ci-dessous) : ?category= filtre la comparaison entre
  // membres sur UNE catégorie Objectifs.
  const rawCategory = req.query.category;
  let categoryFilter = (rawCategory === undefined || rawCategory === '' || rawCategory === 'all')
    ? null
    : String(rawCategory);
  // ⚠️ Trois familles de valeurs et TROIS SEULEMENT : null (tout le temps de
  // l'activité), 'none' (temps non rattaché) et une clé de catégorie
  // RÉELLE de cette activité (active ou déjà utilisée — categoryEverExisted,
  // même tolérance que le Chrono, voir server/lib/entrycategory.js). Une
  // valeur fantaisiste donnerait un filtre qui ne correspond à rien, donc un
  // camembert vide en silence au lieu de dire ce qui ne va pas — on refuse
  // explicitement, même principe que l'ancien contrôle d'id entier.
  if (categoryFilter !== null && categoryFilter !== 'none') {
    if (!goals.categoryEverExisted(activityId, categoryFilter)) {
      return res.status(400).json({ error: 'Catégorie invalide.' });
    }
  }

  // ⚠️ 3 septembre 2026 (Activité — général) — DEUX périodes indépendantes.
  // Demande d'Emilien : « je souhaite que les options semaines, mois, années
  // se trouvent directement dans les sections répartition et graphique ».
  // La Répartition et le Graphique ayant désormais chacun leur menu "⋮", une
  // seule période ne suffit plus :
  //   ?period=      -> le camembert (accepte 'day', c'est-à-dire "Aujourd'hui")
  //   ?chartPeriod= -> le graphique (jamais 'day' : une seule journée ne trace
  //                    qu'un point ; on retombe alors sur la semaine)
  //
  // ⚠️ CHANGEMENT DE CONTRAT ASSUMÉ : les champs `week`, `month` et `year`
  // ont disparu de la réponse au profit d'un seul `breakdown`, celui
  // réellement demandé. Ils étaient TOUS LES TROIS calculés à chaque appel
  // alors que le client n'en lisait qu'un — trois requêtes SQL dont deux
  // jetées. Un onglet resté ouvert avec l'ancien JS affichera un camembert
  // vide jusqu'au rechargement, sans erreur : même compromis que celui déjà
  // retenu pour GET /stats le 1er septembre 2026.
  const VALID_PERIODS = ['day', 'week', 'month', 'year'];
  // ⚠️ 3 septembre 2026, second passage (Activité — général) : le graphique ne
  // prend plus une PÉRIODE mais une GRANULARITÉ, et couvre toujours toute
  // l'histoire de l'activité. Demande d'Emilien : « il doit afficher toujours
  // le total des activités enregistrées, mais [...] par jour, par semaine ou
  // par mois ». Même sémantique que ?granularity= sur GET /stats (Graphique),
  // dont cette page est la copie parallèle — la règle d'alignement d'Emilien.
  // 'year' n'est donc plus une valeur acceptée pour le graphique : ce n'était
  // pas une granularité mais une fenêtre, et la fenêtre est désormais totale.
  const CHART_GRANULARITIES = ['day', 'week', 'month'];
  const period = VALID_PERIODS.includes(req.query.period) ? req.query.period : 'week';
  const chartGranularity = CHART_GRANULARITIES.includes(req.query.chartGranularity)
    ? req.query.chartGranularity
    : 'day';

  res.json({
    activityName: check.activity.name,
    // ⚠️ 17 septembre 2026 (remplace ?subProject=) : ?category= filtre la
    // comparaison entre membres sur UNE catégorie. Absent, rien ne change.
    // 'none' = le temps non rattaché. Le camembert et le graphique reçoivent
    // le MÊME filtre : les deux sections de cette page doivent comparer les
    // mêmes enregistrements.
    category: categoryFilter,
    breakdown: activityBreakdownForUser(activityId, period, refDate, categoryFilter, req.timezone),
    chartGranularity,
    chartLabel: activityTotalRange(activityId, refDate, req.timezone).label,
    dailyBreakdown: activityChartBreakdownForUser(activityId, chartGranularity, refDate, categoryFilter, req.timezone),
  });
});

// Feuille de temps d'UNE activité partagée (section Membres) : même grille
// jour × quart d'heure que /stats/timesheet, mais combinant les sessions de
// TOUS les membres actuels de cette activité — voir activityTimesheetForUser
// dans lib/community.js. Mêmes contrôles d'accès que les routes ci-dessus.
router.get('/community/activity-timesheet', (req, res) => {
  const userId = req.userId;
  const activityId = req.query.activityId;
  if (!userId || !activityId) return res.status(400).json({ error: 'userId et activityId requis.' });

  const check = checkSharedActivityAccess(userId, activityId);
  if (check.error) return res.status(check.error.status).json(check.error.body);

  const weekOffset = parseInt(req.query.weekOffset, 10);
  if (req.query.weekOffset !== undefined && (isNaN(weekOffset) || weekOffset < 0)) {
    return res.status(400).json({ error: 'weekOffset invalide.' });
  }

  const data = activityTimesheetForUser(activityId, isNaN(weekOffset) ? 0 : weekOffset, req.timezone);
  res.json(Object.assign({ activityName: check.activity.name }, data));
});

// Flux "Suivi" : sessions des personnes que je suis et qui ont activé
// "Partager mon profil" — voir followingFeedForUser dans lib/community.js.
router.get('/community/following-feed', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  res.json(followingFeedForUser(userId));
});

// La route "En ce moment" (GET /community/live-feed, notes envoyées en
// direct par des membres/abonnés dont le chrono tourne encore) a été
// retirée le 1er septembre 2026 : orpheline des deux côtés depuis fin août
// (plus aucun lecteur depuis le 30 août, plus aucun écrivain depuis le 31 —
// voir noesis-timetracker-journal-communaute.md et l'audit
// noesis-timetracker-audit-doublons-code-mort.md, point A1).

module.exports = router;