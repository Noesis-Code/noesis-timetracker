// Flux calendrier des échéances de sous-projets — routes HTTP.
//
// Propriété : discussion "Calendrier des clôtures" (4 septembre 2026).
// Toute la logique vit dans server/lib/calendarfeed.js ; ce fichier ne fait
// que la validation d'entrée, le contrôle d'accès et les en-têtes HTTP —
// même découpage que subprojects.js / lib/subprojects.js.
//
// Deux familles de routes, avec DEUX authentifications différentes :
//   · /calendar/feed  — gestion de SON propre flux, appelée par l'app, donc
//     avec le userId du navigateur, comme partout ailleurs dans ce projet ;
//   · /calendar/<jeton>.ics — le flux lui-même, appelé par les serveurs de
//     Google et d'Apple, qui n'ont ni session ni navigateur. Le jeton est la
//     seule authentification possible ici, et il ne donne accès qu'à ça.
//
// ⚠️ Ces routes sont montées sous /api (server/index.js). C'est nécessaire :
// server/index.js renvoie index.html pour TOUTE route non-API (catch-all de
// la navigation par onglets). Une URL /calendar/... hors de /api renverrait
// donc la page de l'app, et le lecteur de calendrier recevrait du HTML.

const express = require('express');
const { userMessage } = require('../lib/usermessage');
const feed = require('../lib/calendarfeed');
const externalcalendar = require('../lib/externalcalendar');

const router = express.Router();

// La fonction désactivée se comporte comme si les routes n'existaient pas —
// pas comme un accès refusé. Un 404 ne dit rien de ce qui est éteint chez qui.
function guardEnabled(req, res, next) {
  if (!feed.isFeedEnabled()) return res.status(404).json({ error: 'Introuvable.' });
  next();
}

// URL absolue du flux, construite à partir de la requête reçue plutôt que
// d'une adresse écrite en dur ou de l'adresse de partage saisie à la main
// dans Réglages : c'est la seule qui soit forcément exacte, en local comme
// derrière le proxy de l'hébergeur (server/index.js pose déjà
// app.set('trust proxy', 1), donc req.protocol vaut bien https en ligne).
function feedUrl(req, token) {
  return req.protocol + '://' + req.get('host') + '/api/calendar/' + token + '.ics';
}

function stateFor(req, row) {
  return {
    enabled: true,
    hasFeed: !!row,
    url: row ? feedUrl(req, row.token) : null,
    createdAt: row ? row.createdAt : null,
    lastAccessAt: row ? row.lastAccessAt : null,
  };
}

// ----- Gestion de son propre flux -----

// L'état, y compris quand la fonction est éteinte : le client a besoin de
// savoir s'il doit afficher la section du tout. C'est la seule route du
// fichier qui répond quand la fonction est désactivée.
router.get('/calendar/feed', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  if (!feed.isFeedEnabled()) {
    return res.json({ enabled: false, hasFeed: false, url: null, createdAt: null, lastAccessAt: null });
  }
  res.json(stateFor(req, feed.getTokenRow(userId)));
});

// Créer son flux, ou en régénérer un nouveau. Le même geste dans les deux
// cas : régénérer invalide immédiatement l'ancienne URL, c'est ce qu'il faut
// faire si elle a fuité.
router.post('/calendar/feed', guardEnabled, (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  res.json(stateFor(req, feed.issueToken(userId)));
});

router.delete('/calendar/feed', guardEnabled, (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  feed.revokeToken(userId);
  res.json(stateFor(req, null));
});

// ----- Vue calendrier d'une période d'objectif (page 2 du volet Objectifs,
// 15 septembre 2026, discussion "Objectifs — D : Calendrier & intégrations")
// -----
//
// Authentifiée par SESSION (userId), comme le reste de l'app — contrairement
// au flux .ics ci-dessous, qui n'a que le jeton. Toute la logique (contrôle
// d'accès inclus) vit dans feed.periodDaysForUser() ; ce handler ne fait que
// la forme HTTP, même découpage que /activities/:id/goals (routes/goals.js).
router.get('/activities/:id/goals-days', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  const activityId = Number(req.params.id);
  const category = typeof req.query.category === 'string' ? req.query.category : '';
  const periodNumber = Number(req.query.periodNumber);

  try {
    res.json(feed.periodDaysForUser(userId, activityId, category, periodNumber));
  } catch (err) {
    if (err && err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('[calendar]', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Tâche du jour (15 septembre 2026, discussion "Objectifs — D") : ajoute une
// tâche pour un jour précis d'une période, voir feed.createDayTask() pour la
// logique complète (sous-projet "catégorie" auto-créé, interaction avec le
// moteur d'auto-planification Offre1 de C).
router.post('/activities/:id/goals-days/task', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  const activityId = Number(req.params.id);
  const category = typeof req.body.category === 'string' ? req.body.category : '';
  const isoDate = typeof req.body.isoDate === 'string' ? req.body.isoDate : '';
  const label = typeof req.body.label === 'string' ? req.body.label : '';

  try {
    res.status(201).json(feed.createDayTask(userId, activityId, category, isoDate, label));
  } catch (err) {
    if (err && err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('[calendar]', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ----- Calendrier externe en LECTURE (22 septembre 2026, brief "Objectifs —
// Logique métier", cadré avec Emilien : source = flux ICS externe, portée =
// heures occupées uniquement, jamais le contenu des événements) -----
//
// Symétrique de la section "Gestion de son propre flux" ci-dessus, mais dans
// l'autre sens : ici Noèsis LIT un calendrier externe plutôt que d'en
// produire un. Toute la logique vit dans server/lib/externalcalendar.js ; ce
// handler ne fait que la forme HTTP, même découpage que le reste du fichier.
// Placées AVANT la route catch-all '/calendar/:file' ci-dessous (Express
// évalue les routes dans l'ordre déclaré) pour ne pas être happées par elle.
router.get('/calendar/export-selection', (req, res) => {
  if (!req.userId) return res.status(400).json({ error: 'userId requis.' });
  res.json({ activities: feed.exportSelectionForUser(req.userId) });
});

router.put('/calendar/export-selection', (req, res) => {
  if (!req.userId) return res.status(400).json({ error: 'userId requis.' });
  const activityId = Number(req.body.activityId);
  if (!activityId) return res.status(400).json({ error: 'Activité invalide.' });
  try {
    feed.setExportIncluded(req.userId, activityId, typeof req.body.poleKey === 'string' ? req.body.poleKey : '', !!req.body.included);
    res.json({ activities: feed.exportSelectionForUser(req.userId) });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: userMessage(err, 'Erreur serveur') });
  }
});

// Plages occupées d'un jour (heures seulement, jamais de titre) pour la liste « Occupé » du calendrier de Tâches.
router.get('/calendar/busy', async (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  const date = typeof req.query.date === 'string' ? req.query.date : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date invalide.' });
  try {
    res.json({ slots: await externalcalendar.busySlotsForUser(userId, date, Number(req.query.tz)) });
  } catch (err) {
    console.error('[calendar]', err);
    res.json({ slots: null });
  }
});

router.get('/calendar/events', async (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  const from = String(req.query.from || ''), to = String(req.query.to || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return res.status(400).json({ error: 'dates invalides.' });
  try {
    res.json({ days: await externalcalendar.eventsForUser(userId, from, to, Number(req.query.tz)) });
  } catch (err) {
    console.error('[calendar]', err);
    res.json({ days: null });
  }
});

router.post('/calendar/user-events', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  try {
    res.status(201).json(externalcalendar.addUserEvent(userId, req.body || {}));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/calendar/user-events/:id', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  res.set('Cache-Control', 'no-store');
  try { res.json(externalcalendar.getUserEvent(userId, req.params.id)); } catch (err) { res.status(err.statusCode || 400).json({ error: err.message }); }
});

router.patch('/calendar/user-events/:id', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  res.set('Cache-Control', 'no-store');
  try { res.json(externalcalendar.updateUserEvent(userId, req.params.id, req.body || {})); } catch (err) { res.status(err.statusCode || 400).json({ error: err.message }); }
});

router.get('/calendar/external', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  res.json({ urls: externalcalendar.listUrls(userId) });
});

// Ajoute une adresse (plusieurs possibles).
router.post('/calendar/external', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  const icsUrl = String(req.body.icsUrl || '').trim();
  let host = '';
  try { host = new URL(icsUrl.replace(/^webcal:/i, 'https:')).hostname; } catch (e) { /* URL invalide */ }
  // Le serveur ira chercher cette adresse : https seulement, jamais une adresse locale/privée.
  if (/^http:\/\//i.test(icsUrl)) return res.status(400).json({ error: 'Seules les adresses https sont acceptées.' });
  if (!/^(https|webcal):\/\//i.test(icsUrl) || !host || host === 'localhost' || !host.includes('.')
    || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[)/.test(host)) {
    return res.status(400).json({ error: 'URL invalide.' });
  }
  try {
    externalcalendar.addUrl(userId, icsUrl.replace(/^webcal:/i, 'https:'));
    res.status(201).json({ urls: externalcalendar.listUrls(userId) });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: userMessage(err, 'Erreur serveur') });
  }
});

// Réglages de capacité par jour selon l'agenda (accès gratuit) : motifs de travail, mots de vacances, heures les jours travaillés / libres.
router.get('/calendar/external-settings', (req, res) => {
  if (!req.userId) return res.status(400).json({ error: 'userId requis.' });
  res.json(externalcalendar.getSettings(req.userId));
});

router.put('/calendar/external-settings', (req, res) => {
  if (!req.userId) return res.status(400).json({ error: 'userId requis.' });
  try {
    res.json(externalcalendar.setSettings(req.userId, req.body));
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: userMessage(err, 'Erreur serveur') });
  }
});

router.delete('/calendar/external/:id', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  externalcalendar.removeUrl(userId, Number(req.params.id));
  res.json({ urls: externalcalendar.listUrls(userId) });
});

// ----- Le flux lui-même -----
//
// Le suffixe '.ics' n'est pas décoratif : plusieurs lecteurs (Apple en tête)
// décident du traitement d'une URL d'abonnement à partir de son extension
// autant que du type de contenu. Il est retiré ici plutôt que déclaré dans le
// motif de route (`/calendar/:token.ics`), dont l'interprétation dépend de la
// version de path-to-regexp embarquée par Express — un détail qui change
// silencieusement d'une version majeure à l'autre.
router.get('/calendar/:file', guardEnabled, (req, res) => {
  const token = String(req.params.file || '').replace(/\.ics$/i, '');
  const userId = feed.findUserIdByToken(token);
  // Jeton inconnu ou révoqué : 404, jamais 403. Un 403 confirmerait que
  // l'URL a existé.
  if (!userId) return res.status(404).type('text/plain').send('Not found');
  // Module Calendrier désactivé : le flux ne sort plus (même 404 neutre ; jeton et données conservés).
  if (!require('../lib/modules').isEnabled(userId, 'calendar')) return res.status(404).type('text/plain').send('Not found');

  const body = feed.buildFeedForUser(userId);
  feed.touchToken(userId);

  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.set('Content-Disposition', 'inline; filename="noesis.ics"');
  // Une URL porteuse de secret ne doit ni être mise en cache par un
  // intermédiaire, ni finir dans un index.
  res.set('Cache-Control', 'private, no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.send(body);
});

module.exports = router;
