// Mode diagnostic : mesures de mise en page (staging seulement, 404 ailleurs). Voir server/lib/diagmesures.js.
const express = require('express');
const diag = require('../lib/diagmesures');

const router = express.Router();
const guard = (req, res, next) => {
  if (!diag.isStaging()) return res.status(404).json({ error: 'Introuvable.' });
  if (!req.userId) return res.status(401).json({ error: 'Session requise.' });
  if (!diag.active(req.userId)) return res.status(404).json({ error: 'Introuvable.' }); // DIAG_USER_IDS non vide : seulement ces profils
  next();
};

// Corps limité à 8 Ko (le parseur global, plus large, a déjà lu le corps : on vérifie ici).
router.post('/diag/mesures', guard, (req, res) => {
  const size = Number(req.headers['content-length']) || Buffer.byteLength(JSON.stringify(req.body || {}));
  if (size > diag.MAX_BODY) return res.status(413).json({ error: 'Corps trop grand.' });
  const kind = req.body && typeof req.body.event === 'string' && req.body.event.indexOf('chrono') === 0 ? 'chrono' : undefined;
  if (!diag.allow(req.userId, Date.now(), kind)) return res.status(429).json({ error: 'Trop d\'envois.' });
  diag.store(req.userId, diag.sanitize(req.body));
  res.json({ ok: true });
});

// Relecture de ses propres mesures ; sert aussi au client à savoir qu'il est sur staging (404 sinon).
router.get('/diag/mesures', guard, (req, res) => res.json({ staging: true, mesures: diag.list(req.userId) }));

// Diagnostic « Coller » (iPhone, coque TestFlight) : staging seulement, SANS session, débit limité par IP, corps borné ; une ligne JSON dans les journaux.
const COLLER_MAX = 60000;
const collerHits = new Map(); // ip -> horodatages
const collerAllow = (ip) => {
  const now = Date.now(), list = (collerHits.get(ip) || []).filter((t) => now - t < 600000);
  if (list.length >= 120) { collerHits.set(ip, list); return false; }
  list.push(now); collerHits.set(ip, list);
  if (collerHits.size > 500) collerHits.clear();
  return true;
};
const collerGuard = (req, res, next) => (diag.isStaging() ? next() : res.status(404).json({ error: 'Introuvable.' }));
router.get('/diag/coller/ping', collerGuard, (req, res) => res.json({ staging: true }));
router.post('/diag/coller', collerGuard, (req, res) => {
  const size = Number(req.headers['content-length']) || Buffer.byteLength(JSON.stringify(req.body || {}));
  if (size > COLLER_MAX) return res.status(413).json({ error: 'Corps trop grand.' });
  if (!collerAllow(req.ip || 'x')) return res.status(429).json({ error: 'Trop d\'envois.' });
  const json = JSON.stringify(req.body || {});
  if (json.length > COLLER_MAX) return res.status(413).json({ error: 'Corps trop grand.' });
  console.log('[diag-coller]', json);
  res.json({ ok: true });
});
router._collerReset = () => collerHits.clear();

module.exports = router;
