// Discussion avec Noèsis : GET /api/discussion-noesis?volet=… · POST /api/discussion-noesis. Voir server/lib/discussion-noesis.js.
const express = require('express');
const disc = require('../lib/discussion-noesis');
const { requireAuth } = require('../lib/session');
const router = express.Router();

const hits = new Map(); // 30 envois par heure et par compte (garde-fou en plus des plafonds de coût de l'IA)
function limited(userId) {
  const now = Date.now(), a = (hits.get(userId) || []).filter((t) => now - t < 3600000);
  if (a.length >= 30) { hits.set(userId, a); return true; }
  a.push(now); hits.set(userId, a); return false;
}
const fail = (res, e) => { if (e && e.status) return res.status(e.status).json({ error: e.message }); console.error('[discussion-noesis]', e && e.message); res.status(500).json({ error: 'Erreur serveur.' }); };

router.get('/api/discussion-noesis', requireAuth, (req, res) => {
  try { res.set('Cache-Control', 'no-store'); res.json({ messages: disc.list(req.userId, String(req.query.volet || '')) }); } catch (e) { fail(res, e); }
});
router.get('/api/discussion-noesis/resume', requireAuth, (req, res) => { try { res.set('Cache-Control', 'no-store'); res.json({ discussions: disc.resume(req.userId) }); } catch (e) { fail(res, e); } });
router.post('/api/discussion-noesis', requireAuth, async (req, res) => {
  if (limited(req.userId)) return res.status(429).json({ error: 'Trop de messages pour l’instant. Réessayez plus tard.' });
  try { const b = req.body || {}; res.set('Cache-Control', 'no-store'); res.json(await disc.send(req.userId, String(b.volet || ''), b.text, b.files, b.tz, b.modele)); } catch (e) { fail(res, e); }
});
// Validation ou refus d'une proposition : c'est la seule écriture, et elle vient de l'utilisateur.
router.post('/api/discussion-noesis/:id/propositions/:i/:action', requireAuth, (req, res) => {
  if (req.params.action !== 'valider' && req.params.action !== 'refuser') return res.status(404).json({ error: 'Introuvable.' });
  try { res.set('Cache-Control', 'no-store'); res.json(disc.decide(req.userId, req.params.id, req.params.i, req.params.action === 'valider')); } catch (e) { fail(res, e); }
});
router.get('/api/discussion-noesis/cadre', requireAuth, (req, res) => { try { res.set('Cache-Control', 'no-store'); res.json({ activites: disc.cadre(req.userId) }); } catch (e) { fail(res, e); } });
router.post('/api/discussion-noesis/modele-export', requireAuth, (req, res) => { try { const b = req.body || {}; res.set('Cache-Control', 'no-store'); res.json(disc.exportModele(req.userId, b, b.apply === true)); } catch (e) { fail(res, e); } });
module.exports = router;
