// Notifications push sur le téléphone (Web Push standard) — 1er septembre 2026,
// demande d'Emilien : « je souhaite que l'app envoie une notification sur le
// téléphone à chaque fois qu'un message a été écrit dans la communauté ou dans
// les activités ».
//
// Comment ça marche, en une fois : le navigateur du téléphone s'abonne auprès
// du service de push de son constructeur (Google pour Android/Chrome, Apple
// pour iOS/Safari, Mozilla pour Firefox) et nous renvoie une "subscription"
// (une URL + deux clés de chiffrement) qu'on stocke dans push_subscriptions.
// Pour notifier quelqu'un, le serveur envoie le message chiffré à cette URL ;
// c'est le service de push qui le réveille sur l'appareil, même app fermée.
// Noèsis ne parle jamais directement au téléphone.
//
// Conditions pour que ça marche réellement (à savoir avant de chercher un bug
// dans ce fichier) :
//   - le site doit être en HTTPS (localhost fait exception pour les tests) ;
//   - les clés VAPID ci-dessous doivent être renseignées côté serveur ;
//   - sur iPhone, l'app DOIT avoir été ajoutée à l'écran d'accueil : Safari
//     refuse les notifications d'un simple onglet (règle d'Apple, rien à voir
//     avec Noèsis) ;
//   - la personne doit avoir accepté la demande d'autorisation du navigateur.
//
// VAPID : une paire de clés qui identifie CE serveur auprès des services de
// push. À générer une fois (`npm run vapid`) et à mettre dans les variables
// d'environnement de l'hébergeur. Si elles sont absentes, tout ce fichier se
// met en sommeil proprement : aucune erreur, aucune notification, et le reste
// de l'app fonctionne exactement comme avant (c'est le cas en local par
// défaut).
//
// Principe non négociable respecté partout ici : **une notification ne doit
// JAMAIS faire échouer l'action qui l'a déclenchée.** Envoyer un message doit
// réussir même si le service de push est en panne, si une clé est mal
// configurée ou si un abonnement est mort. Toutes les fonctions publiques
// avalent donc leurs erreurs et se contentent de les journaliser.

const db = require('../db');
const modules = require('./modules');

const PUBLIC_KEY = process.env.NOESIS_VAPID_PUBLIC_KEY || '';
const PRIVATE_KEY = process.env.NOESIS_VAPID_PRIVATE_KEY || '';
// Adresse de contact exigée par la spec VAPID (les services de push s'en
// servent pour signaler un problème). N'importe quel mailto: valide convient.
const SUBJECT = process.env.NOESIS_VAPID_SUBJECT || 'mailto:confidentialite.noesis@gmail.com';

let webpush = null;
let configured = false;

if (PUBLIC_KEY && PRIVATE_KEY) {
  try {
    webpush = require('web-push');
    webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
    configured = true;
  } catch (err) {
    // Module absent (npm install pas encore fait) ou clés invalides : on
    // reste en sommeil plutôt que d'empêcher le serveur de démarrer.
    console.warn('[push] désactivé :', err.message);
    webpush = null;
    configured = false;
  }
}

function pushEnabled() {
  return configured;
}

function publicKey() {
  return configured ? PUBLIC_KEY : '';
}

// ---------------------------------------------------------------------------
// Textes des notifications
//
// Ils sont construits ICI, côté serveur, et non dans le service worker : le
// service worker n'a pas accès à public/i18n.js ni à la langue du profil
// (pas de localStorage dans un service worker). On lit donc users.lang du
// DESTINATAIRE et on lui envoie le texte déjà dans sa langue — chaque personne
// reçoit la notification dans la sienne, même pour un même événement.
//
// Contenu voulu par Emilien (cadrage du 1er septembre 2026) : « info
// communauté ou activité + texte du message » — d'où un titre qui dit toujours
// d'où ça vient, et un corps qui contient le message lui-même.

const MESSAGE_MAX = 140; // au-delà, le système tronque de toute façon

function truncate(text, max) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

const TEXTS = {
  fr: {
    inviteTitle: 'Invitation',
    inviteBody: (from, activity) => `${from} vous invite sur « ${activity} ».`,
    followTitle: 'Demande de suivi',
    followBody: (from) => `${from} souhaite vous suivre.`,
    postTitle: '📣 Communauté',
    tradeTitle: 'Trade Tracker',
    tradeBody: (symbol, qty, price) => `Nouvel achat : ${symbol}` + (qty != null ? ` — ${qty} × ${price} $` : ''),
    tradeSecurity: {
      login: 'Nouvelle connexion à votre compte.', new_device: 'Connexion depuis un nouvel appareil.', broker_token_set: 'Jeton courtier connecté.',
      broker_token_replaced: 'Jeton courtier remplacé.', broker_token_deleted: 'Jeton courtier supprimé.',
      auth_failures: 'Plusieurs échecs de vérification sur votre compte.', backup_code: 'Un code de secours a été utilisé.',
      passkey_added: 'Une passkey a été ajoutée à votre compte.', passkey_removed: 'Une passkey a été retirée de votre compte.', passkey_clone: 'Une passkey a été refusée : copie possible. Vérifiez votre compte.',
      prices_stale: 'Les prix de votre portefeuille ne se mettent plus à jour (synchro en retard).',
    },
    tradeSecurityHint: 'Pas vous ? Fermez toutes les sessions dans Trade Tracker.',
    announcementTitle: 'Noèsis',
  },
  en: {
    inviteTitle: 'Invitation',
    inviteBody: (from, activity) => `${from} invites you to "${activity}".`,
    followTitle: 'Follow request',
    followBody: (from) => `${from} wants to follow you.`,
    postTitle: '📣 Community',
    tradeTitle: 'Trade Tracker',
    tradeBody: (symbol, qty, price) => `New purchase: ${symbol}` + (qty != null ? ` — ${qty} × $${price}` : ''),
    tradeSecurity: {
      login: 'New sign-in to your account.', new_device: 'Sign-in from a new device.', broker_token_set: 'Broker token connected.',
      broker_token_replaced: 'Broker token replaced.', broker_token_deleted: 'Broker token deleted.',
      auth_failures: 'Several failed verifications on your account.', backup_code: 'A backup code was used.',
      passkey_added: 'A passkey was added to your account.', passkey_removed: 'A passkey was removed from your account.', passkey_clone: 'A passkey was rejected: possible copy. Check your account.',
      prices_stale: 'Your portfolio prices are no longer updating (sync is late).',
    },
    tradeSecurityHint: 'Not you? Close all sessions in Trade Tracker.',
    announcementTitle: 'Noèsis',
  },
};

function textsFor(userId) {
  const row = db.prepare('SELECT lang FROM users WHERE id = ?').get(userId);
  const lang = row && row.lang === 'fr' ? 'fr' : 'en';
  return TEXTS[lang];
}

// ---------------------------------------------------------------------------
// Envoi

// Envoie une notification à TOUS les appareils abonnés de ces personnes.
// - `userIds` : tableau d'identifiants de profil (les doublons sont ignorés).
// - `payload` : { title, body, tag, url }.
// Renvoie une promesse (ignorée par les routes ; attendue par scripts/send-announcement.js) et ne lève jamais : l'appelant n'a pas à s'en soucier.
function sendToUsers(userIds, payload) {
  if (!configured) return;

  let ids = Array.from(new Set((userIds || []).filter(Boolean)));
  // Modules : aucune notification si « Notifications » est désactivé pour la personne, ni pour un module (payload.module) qu'elle a désactivé.
  ids = ids.filter((id) => { try { return modules.isEnabled(id, 'notifications') && (!payload || !payload.module || modules.isEnabled(id, payload.module)); } catch (e) { return true; } });
  if (ids.length === 0) return;

  const placeholders = ids.map(() => '?').join(',');
  let subs = [];
  try {
    subs = db.prepare(`SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE userId IN (${placeholders})`).all(...ids);
  } catch (err) {
    console.warn('[push] lecture des abonnements impossible :', err.message);
    return;
  }
  if (subs.length === 0) return;

  const body = JSON.stringify({
    title: payload.title || 'Noèsis',
    body: payload.body || '',
    tag: payload.tag || 'noesis',
    url: payload.url || '/',
  });

  const deleteSub = db.prepare('DELETE FROM push_subscriptions WHERE id = ?');

  return Promise.all(subs.map((sub) => {
    const subscription = { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } };
    // Volontairement sans await : l'envoi part en arrière-plan et la requête
    // HTTP qui l'a déclenché (l'envoi d'un message, par exemple) répond tout
    // de suite, sans attendre les services de push.
    return webpush.sendNotification(subscription, body, { TTL: 3600 }).catch((err) => {
      const status = err && err.statusCode;
      // 404/410 = l'abonnement n'existe plus côté service de push (app
      // désinstallée, navigateur réinitialisé, autorisation retirée). C'est le
      // signal officiel pour l'oublier : c'est notre seul ménage, et il suffit.
      if (status === 404 || status === 410) {
        try { deleteSub.run(sub.id); } catch (e) { /* sans conséquence */ }
        return;
      }
      console.warn('[push] envoi échoué (' + status + ') :', err && err.body ? String(err.body).slice(0, 200) : err.message);
    });
  }));
}

// ---------------------------------------------------------------------------
// Événements de l'app
//
// Une fonction par événement plutôt que des appels sendToUsers dispersés dans
// les routes : le texte et l'audience de chaque notification se lisent au même
// endroit, et une route qui déclenche une notification n'a qu'une seule ligne
// à écrire.

// ---- Adresses de renvoi (2 septembre 2026, demande d'Emilien : « que cela
// renvoie exactement à l'endroit précis de la notification ») ----
//
// Chaque notification porte une adresse qui décrit sa CIBLE, pas seulement un
// onglet : le type d'événement plus les identifiants nécessaires pour
// retrouver l'élément exact. C'est public/app.js (openTabFromNotification) qui
// sait traduire ça en « ouvre tel onglet, sélectionne telle activité, défile
// jusqu'à tel message et le met en évidence ».
//
//   /?notif=activity&activityId=12&messageId=345  → le message 345 dans le fil
//                                                   de l'activité 12
//   /?notif=post&postId=77                        → la publication 77 dans le
//                                                   flux Suivi de Communauté
//   /?notif=invite                                → le panneau Invitations
//   /?notif=follow&followId=9                     → la demande de suivi 9 dans
//                                                   le panneau Demandes de suivi
//
// 28 septembre 2026 (discussion Notifications, décisions d'Emilien) : une
// publication porte aussi &authorId=.. et ouvre le PROFIL de l'auteur,
// onglet Publications (plus le flux Suivi). Le rappel de 6 h
// « dailypriority » a été supprimé le 2 nov. 2026 (décision d'Émilien).
// Voir noesis-timetracker-notifications-deep-link.md.
//
// Les anciennes adresses (`notif=community`/`notif=profile`) restent comprises
// par le client : un téléphone qui n'a pas encore rechargé la nouvelle version
// de l'app continue de recevoir des notifications parfaitement utilisables, il
// atterrit simplement sur l'onglet plutôt que sur l'élément précis.

// Message écrit dans le fil de discussion d'une activité partagée : tous les
// AUTRES membres actuels de l'activité (jamais l'auteur lui-même).
// Titre = le nom de l'activité, corps = « Auteur : message » — l'info
// "activité" et le texte du message, comme demandé.
function notifyActivityMessage(activityId, authorId, messageBody, messageId) {
  if (!configured) return;
  try {
    const activity = db.prepare('SELECT name FROM activities WHERE id = ?').get(activityId);
    const author = db.prepare('SELECT name FROM users WHERE id = ?').get(authorId);
    if (!activity || !author) return;

    // notifyEnabled (10 septembre 2026, refonte de la section Notifications
    // de Réglages, demande d'Emilien) : chaque membre choisit par activité
    // s'il veut ces notifications — voir server/db.js et
    // server/routes/activities.js.
    const recipients = db.prepare('SELECT userId FROM activity_members WHERE activityId = ? AND userId != ? AND notifyEnabled = 1')
      .all(activityId, authorId)
      .map((r) => r.userId);
    if (recipients.length === 0) return;

    // Le texte est le même pour tout le monde ici (c'est le message d'un
    // membre, pas une phrase de l'app) : un seul envoi groupé suffit.
    sendToUsers(recipients, {
      title: '💬 ' + activity.name,
      body: author.name + ' : ' + truncate(messageBody, MESSAGE_MAX),
      module: 'sharing',
      tag: 'activity-message-' + activityId,
      url: '/?notif=activity&activityId=' + activityId + (messageId ? '&messageId=' + messageId : ''),
    });
  } catch (err) {
    console.warn('[push] notifyActivityMessage :', err.message);
  }
}

// Publication dans la zone « écrire à sa communauté » (profile_posts) : toutes
// les personnes qui SUIVENT l'auteur, et qui verront donc ce message dans leur
// flux Suivi. Audience calquée exactement sur followingFeedForUser
// (server/lib/community.js) : abonnement accepté + profil partagé côté auteur —
// notifier quelqu'un pour un message qu'il ne pourrait pas voir n'aurait aucun
// sens. L'auteur n'est jamais dans cette liste (on ne se suit pas soi-même).
//
// Envoi individuel plutôt que groupé, contrairement au message d'activité : le
// titre est une phrase de l'app (« Communauté »), donc traduite selon la langue
// de CHAQUE destinataire.
function notifyCommunityPost(authorId, postBody, postId) {
  if (!configured) return;
  try {
    const author = db.prepare('SELECT name, shareProfile FROM users WHERE id = ?').get(authorId);
    if (!author || !author.shareProfile) return;

    // communityNotifyEnabled (10 septembre 2026, refonte de la section
    // Notifications de Réglages, demande d'Emilien) : filtré sur le profil du
    // DESTINATAIRE (l'abonné), pas de l'auteur — chacun choisit pour
    // lui-même s'il reçoit ces notifications, indépendamment de qui il suit.
    const recipients = db.prepare(`
      SELECT f.followerId FROM follows f
      JOIN users u ON u.id = f.followerId
      WHERE f.followeeId = ? AND f.status = 'accepted' AND u.communityNotifyEnabled = 1
    `).all(authorId).map((r) => r.followerId);
    if (recipients.length === 0) return;

    const body = author.name + ' : ' + truncate(postBody, MESSAGE_MAX);
    recipients.forEach((userId) => {
      const t = textsFor(userId);
      sendToUsers([userId], {
        module: 'community',
        title: t.postTitle,
        body: body,
        // Un tag par auteur : deux publications d'affilée de la même personne
        // se remplacent au lieu d'empiler deux lignes, comme pour un fil.
        tag: 'community-post-' + authorId,
        // authorId (28 septembre 2026, décision d'Emilien — discussion
        // Notifications) : le clic ouvre désormais le profil de l'auteur,
        // onglet Publications, voir openTabFromNotification (app.js).
        url: '/?notif=post&postId=' + postId + '&authorId=' + authorId,
      });
    });
  } catch (err) {
    console.warn('[push] notifyCommunityPost :', err.message);
  }
}

// Invitation à rejoindre une activité : la personne invitée uniquement.
function notifyActivityInvite(toUserId, fromUserId, activityName) {
  if (!configured) return;
  try {
    const from = db.prepare('SELECT name FROM users WHERE id = ?').get(fromUserId);
    if (!from) return;
    const t = textsFor(toUserId);
    sendToUsers([toUserId], {
      title: t.inviteTitle,
      body: t.inviteBody(from.name, activityName),
      module: 'sharing',
      tag: 'invite',
      url: '/?notif=invite',
    });
  } catch (err) {
    console.warn('[push] notifyActivityInvite :', err.message);
  }
}

// Module Management (lot D, déc. 2026) : tâche assignée, tâche à valider, incident escaladé, formation, résumé du jour.
// Même canal et mêmes réglages que le reste (sendToUsers : module « notifications » de la personne). Le choix des destinataires (qui peut voir quoi, réglages du
// module, activité éteinte) est fait par server/lib/managementnotif.js ; ici : texte au vouvoiement dans la langue de la personne, une adresse, un envoi par personne.
// Adresse : /?notif=management&activityId=.. (le client doit reconnaître « management » pour ouvrir le module ; sans cela l'app s'ouvre simplement).
const MGMT_TEXTS = {
  fr: {
    assign: () => 'Une tâche vous est assignée.',
    validate: () => 'Une tâche attend votre validation.',
    escalade: () => 'Une tâche bloquée atteint votre niveau d’escalade.',
    incident: () => 'Un incident a été signalé.',
    incidentRappel: () => 'Un incident signalé n’est toujours pas réglé.',
    certSoon: (d) => d.self ? `Une de vos formations expire dans ${d.days} jour${d.days > 1 ? 's' : ''}.` : `Une formation de votre équipe expire dans ${d.days} jour${d.days > 1 ? 's' : ''}.`,
    certExp: (d) => d.self ? 'Une de vos formations est expirée.' : 'Une formation de votre équipe est expirée.',
    congeAsk: () => 'Une demande de congé attend votre décision.',
    congeOk: () => 'Votre demande de congé a été acceptée.',
    congeNo: () => 'Votre demande de congé a été refusée.',
    resume: (d) => `Résumé du jour : ${d.done} faite${d.done > 1 ? 's' : ''}, ${d.todo} à faire, ${d.pending} à valider, ${d.blocked} bloquée${d.blocked > 1 ? 's' : ''}.`,
  },
  en: {
    assign: () => 'A task is assigned to you.',
    validate: () => 'A task is waiting for your validation.',
    escalade: () => 'A blocked task has reached your escalation level.',
    incident: () => 'An incident has been reported.',
    incidentRappel: () => 'A reported incident is still not resolved.',
    certSoon: (d) => d.self ? `One of your trainings expires in ${d.days} day${d.days > 1 ? 's' : ''}.` : `A training in your team expires in ${d.days} day${d.days > 1 ? 's' : ''}.`,
    certExp: (d) => d.self ? 'One of your trainings has expired.' : 'A training in your team has expired.',
    congeAsk: () => 'A leave request is waiting for your decision.',
    congeOk: () => 'Your leave request has been approved.',
    congeNo: () => 'Your leave request has been declined.',
    resume: (d) => `Today's summary: ${d.done} done, ${d.todo} to do, ${d.pending} to validate, ${d.blocked} blocked.`,
  },
};
const MGMT_TYPES = ['assign', 'validate', 'escalade', 'incident', 'incidentRappel', 'certSoon', 'certExp', 'resume', 'congeAsk', 'congeOk', 'congeNo'];
function notifyManagement(userIds, type, data) {
  if (!configured) return;
  try {
    if (!MGMT_TYPES.includes(type) || !data || !data.activityId) return;
    const ids = Array.from(new Set((userIds || []).filter(Boolean)));
    ids.forEach((userId) => {
      const row = db.prepare('SELECT lang FROM users WHERE id = ?').get(userId);
      if (!row) return; // compte supprimé : rien
      const tx = MGMT_TEXTS[row.lang === 'fr' ? 'fr' : 'en'];
      const d = Object.assign({}, data, { task: truncate(data.task, 80), cert: truncate(data.cert, 80), person: truncate(data.person, 60) });
      sendToUsers([userId], {
        title: truncate(data.activityName || 'Management', 60),
        body: tx[type](d),
        tag: 'mgmt-' + type + '-' + data.activityId + (data.key ? '-' + data.key : ''),
        url: '/?notif=management&activityId=' + data.activityId,
      });
    });
  } catch (err) {
    console.warn('[push] notifyManagement :', err.message);
  }
}

// Demande de suivi reçue : la personne visée uniquement.
function notifyFollowRequest(toUserId, fromUserId) {
  if (!configured) return;
  try {
    const from = db.prepare('SELECT name FROM users WHERE id = ?').get(fromUserId);
    if (!from) return;
    const t = textsFor(toUserId);
    // 28 septembre 2026 (décisions d'Emilien — discussion Notifications) :
    // - followId dans l'adresse : le clic surligne LA demande concernée
    //   (data-follow-id, posé par Paramètres & Profil dans
    //   renderFollowRequests). Retrouvé ici plutôt que passé par
    //   routes/follows.js : l'appelant n'a rien à changer. Appelé juste après
    //   l'INSERT, la demande en attente la plus récente est donc celle-ci.
    // - tag propre au demandeur : deux demandes de personnes différentes
    //   s'affichent chacune, au lieu que la seconde remplace la première.
    const pending = db.prepare("SELECT id FROM follows WHERE followerId = ? AND followeeId = ? AND status = 'pending' ORDER BY id DESC LIMIT 1").get(fromUserId, toUserId);
    sendToUsers([toUserId], {
      title: t.followTitle,
      body: t.followBody(from.name),
      module: 'community',
      tag: 'follow-request-' + fromUserId,
      url: '/?notif=follow' + (pending ? '&followId=' + pending.id : ''),
    });
  } catch (err) {
    console.warn('[push] notifyFollowRequest :', err.message);
  }
}

// Annonce diffusee a TOUS les profils ayant un abonnement push (ignore follows
// et communityNotifyEnabled). Appelee uniquement a la main par
// scripts/send-announcement.js. Corps tronque a 140 car. ; le texte complet
// est lu dans l'app (table announcements).
function allSubscribedUserIds() {
  return db.prepare('SELECT DISTINCT userId FROM push_subscriptions').all().map((r) => r.userId);
}

async function notifyAnnouncement(body) {
  if (!configured) return 0;
  const ids = allSubscribedUserIds();
  await Promise.all(ids.map((userId) => sendToUsers([userId], {
    title: textsFor(userId).announcementTitle,
    body: truncate(body, MESSAGE_MAX),
    tag: 'announcement',
    url: '/?notif=announcement',
  })));
  return ids.length;
}

// Nouvel achat de l'expert Trade Tracker (POST /api/trade-events) : la personne visée uniquement.
// Module « trade » (et « notifications ») requis : sendToUsers filtre. Adresse : /?notif=trade&symbol=..&eventId=..
function notifyTradePurchase(toUserId, ev) {
  if (!configured) return;
  try {
    const t = textsFor(toUserId);
    const row = db.prepare('SELECT lang FROM users WHERE id = ?').get(toUserId);
    const loc = row && row.lang === 'fr' ? 'fr-CA' : 'en-CA';
    const fmt = (n, d) => (Number.isFinite(n) ? n.toLocaleString(loc, { maximumFractionDigits: d }) : null);
    const qty = fmt(ev.quantity, 4), price = fmt(ev.price, 2);
    sendToUsers([toUserId], {
      title: t.tradeTitle,
      body: t.tradeBody(truncate(ev.symbol, 20), qty != null && price != null ? qty : null, price),
      module: 'trade',
      tag: 'trade-' + ev.eventId,
      url: '/?notif=trade&symbol=' + encodeURIComponent(ev.symbol) + '&eventId=' + encodeURIComponent(ev.eventId),
    });
  } catch (err) {
    console.warn('[push] notifyTradePurchase :', err.message);
  }
}

// Alerte de sécurité Trade Tracker (POST /api/trade-events, type « security ») : connexion, nouvel appareil, jeton courtier, échecs répétés.
// Aucune donnée financière dans le texte. Pas de filtre par module « trade » (une alerte de sécurité ne doit pas dépendre d'un réglage d'affichage).
const TRADE_SECURITY_KINDS = ['login', 'new_device', 'broker_token_set', 'broker_token_replaced', 'broker_token_deleted', 'auth_failures', 'backup_code', 'passkey_added', 'passkey_removed', 'passkey_clone', 'prices_stale'];
function notifyTradeSecurity(toUserId, ev) {
  if (!configured) return;
  try {
    if (!TRADE_SECURITY_KINDS.includes(ev.kind)) return;
    const t = textsFor(toUserId);
    sendToUsers([toUserId], {
      title: t.tradeTitle,
      body: ev.kind === 'prices_stale' ? t.tradeSecurity[ev.kind] : t.tradeSecurity[ev.kind] + ' ' + t.tradeSecurityHint,
      tag: 'trade-secu-' + ev.eventId,
      url: '/?notif=trade&secu=' + encodeURIComponent(ev.kind),
    });
  } catch (err) {
    console.warn('[push] notifyTradeSecurity :', err.message);
  }
}

// Alerte de seuil Trade (lot 5) : la personne qui a fixé le seuil, uniquement. Le texte est construit par server/lib/trade2/alerts.js (gabarit fixe, neutre : nom du seuil, valeur
// constatée, date) ; jamais un nom de titre ni une quantité. Module « trade2 » requis. Adresse : l'application s'ouvre simplement (aucun adressage particulier).
// sendToUsers est appelé via module.exports pour pouvoir être remplacé dans les tests.
function notifyTrade2Alert(userId, msg) {
  try {
    // Pas de truncate() ici : il remplacerait les espaces insécables du gabarit.
    if (!msg || typeof msg.body !== 'string' || !msg.body) return;
    return module.exports.sendToUsers([userId], { title: String(msg.title || 'Trade').slice(0, 60), body: msg.body.slice(0, 200), module: 'trade2', tag: msg.tag || 'trade2-alert', url: '/' });
  } catch (err) {
    console.warn('[push] notifyTrade2Alert :', err.message);
  }
}

module.exports = {
  TRADE_SECURITY_KINDS, notifyTrade2Alert, notifyTradeSecurity,
  pushEnabled, publicKey, sendToUsers, allSubscribedUserIds, notifyAnnouncement,
  notifyActivityMessage, notifyCommunityPost, notifyActivityInvite, notifyManagement, notifyFollowRequest, notifyTradePurchase,
};
