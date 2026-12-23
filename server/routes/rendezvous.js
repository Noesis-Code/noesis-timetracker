// Prise de rendez-vous (phase 1) : voir server/lib/rendezvous.js.
// - Page publique /rdv/<jeton> et API publique /api/rdv/<jeton> (sans compte) : limitées en débit, entrées validées, rien du propriétaire sauf son nom d'affichage.
// - Réglages (avec session) : /api/activities/:id/rendez-vous/:key (key = '_' pour l'activité, sinon la clé d'un pôle ou d'un secteur).
const express = require('express');
const rdv = require('../lib/rendezvous');
const { createLimiter } = require('../lib/ratelimit');
const { PAGE } = require('../lib/rendezvouspage');

const router = express.Router();
// Banc d'essai : limites désactivées sauf NOESIS_RDV_LIMIT=1 (test des limites).
const off = () => (process.env.NOESIS_RATE_LIMIT_OFF === '1' || process.env.NODE_ENV === 'test') && process.env.NOESIS_RDV_LIMIT !== '1';
// Anti-pourriel : lecture 60/min par IP ; réservations 6/heure par IP et 60/jour par lien (un coup compté même si la réservation échoue).
const readLim = createLimiter({ ipMax: 60, windowMs: 60 * 1000 });
const bookLim = createLimiter({ ipMax: 6, windowMs: 60 * 60 * 1000 });
const tokenLim = createLimiter({ ipMax: 60, windowMs: 24 * 60 * 60 * 1000 });
function limited(res, lim, key) {
  if (off()) return false;
  const wait = lim.check(key, null);
  if (!wait) return false;
  res.set('Retry-After', String(wait));
  res.status(429).json({ error: 'Trop de demandes. Réessayez dans quelques minutes.', retryAfter: wait });
  return true;
}
function noStore(res) { res.set('Cache-Control', 'no-store'); res.set('X-Robots-Tag', 'noindex, nofollow'); res.set('Referrer-Policy', 'no-referrer'); }

router.get('/rdv/:token', (req, res) => { noStore(res); res.type('html').send(PAGE); });

router.get('/api/rdv/:token', (req, res) => {
  noStore(res);
  if (limited(res, readLim, req.ip)) return;
  const v = rdv.publicView(req.params.token);
  if (!v) return res.status(404).json({ error: 'Ce lien n’est plus actif.' });
  if (req.query.v === '1') rdv.countVisit(req.params.token); // seul le premier chargement de la page compte
  res.json(v);
});

router.post('/api/rdv/:token/reserver', (req, res) => {
  noStore(res);
  if (limited(res, bookLim, req.ip) || limited(res, tokenLim, 'tok:' + req.params.token)) return;
  if (req.body && typeof req.body.site === 'string' && req.body.site.trim()) return res.status(400).json({ error: 'Demande refusée.' }); // champ piège : seuls les robots le remplissent
  try {
    const r = rdv.book(req.params.token, req.body);
    rdv.sendConfirmation(r.id).catch(() => {}); // courriel de confirmation au client (état lu par la tâche ; un échec ne bloque pas la réservation)
    res.status(201).json({ ok: true, date: r.date, time: r.time, duration: r.duration, name: r.name, platform: r.platform, tz: r.tz });
  } catch (e) {
    if (e && e.statusCode) return res.status(e.statusCode).json({ error: e.message, code: e.code || null });
    console.error('[rendez-vous] réservation', e && e.message);
    res.status(500).json({ error: 'Impossible pour le moment : réessayez dans un instant.' });
  }
});

function run(fn) {
  return (req, res) => {
    if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
    try { res.json(fn(req)); } catch (e) {
      if (e && e.statusCode) return res.status(e.statusCode).json({ error: e.message, code: e.code || null });
      console.error('[rendez-vous] ' + req.method + ' ' + req.originalUrl.split('?')[0], e && e.message);
      res.status(500).json({ error: 'Impossible pour le moment : réessayez dans un instant.' });
    }
  };
}
// Déplacer / annuler depuis la tâche : le client est prévenu par courriel ; la réponse porte l'état (« mail » : ok | failed) et, si l'envoi échoue, l'adresse pour écrire soi-même.
function arun(fn) {
  return (req, res) => {
    if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
    Promise.resolve().then(() => fn(req)).then((r) => res.json(r)).catch((e) => {
      if (e && e.statusCode) return res.status(e.statusCode).json({ error: e.message, code: e.code || null });
      console.error('[rendez-vous] ' + req.method + ' ' + req.originalUrl.split('?')[0], e && e.message);
      res.status(500).json({ error: 'Impossible pour le moment : réessayez dans un instant.' });
    });
  };
}
// Réservations par identifiant de réservation (le rendez-vous est un événement du calendrier) : propriétaire seulement.
const ns = (fn) => (req, res) => { res.set('Cache-Control', 'no-store'); return fn(req, res); };
router.get('/api/rendez-vous/summary', ns(run((req) => rdv.summary(req.userId))));
router.get('/api/rendez-vous/places', ns(run((req) => rdv.places(req.userId))));
router.get('/api/rdv-bookings/:id', ns(run((req) => rdv.bookingView(req.userId, req.params.id, req.get('host')))));
router.post('/api/rdv-bookings/:id/deplacer', ns(arun((req) => rdv.moveById(req.userId, req.params.id, req.body))));
router.post('/api/rdv-bookings/:id/annuler', ns(arun((req) => rdv.cancelById(req.userId, req.params.id))));
router.patch('/api/rdv-bookings/:id', ns(arun((req) => rdv.patchBooking(req.userId, req.params.id, req.body))));
router.post('/api/rendez-vous/:itemId/deplacer', arun((req) => rdv.move(req.userId, req.params.itemId, req.body)));
router.post('/api/rendez-vous/:itemId/annuler', arun((req) => rdv.cancel(req.userId, req.params.itemId)));
router.get('/api/rendez-vous/:itemId', run((req) => rdv.details(req.userId, req.params.itemId)));
router.get('/api/activities/:id/rendez-vous/:key', run((req) => rdv.view(req.userId, req.params.id, req.params.key, req.timezone)));
router.get('/api/activities/:id/rendez-vous/:key/historique', ns(run((req) => rdv.history(req.userId, req.params.id, req.params.key, req.timezone))));
router.put('/api/activities/:id/rendez-vous/:key', run((req) => rdv.save(req.userId, req.params.id, req.params.key, req.body, req.timezone)));
router.delete('/api/activities/:id/rendez-vous/:key', run((req) => rdv.revert(req.userId, req.params.id, req.params.key, req.timezone)));
module.exports = router;
