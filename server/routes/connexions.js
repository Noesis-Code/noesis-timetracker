// Routes de la couche commune des connexions (/api/connexions/...) : validation d'entrée et codes HTTP seulement, la logique vit dans server/lib/connexions/.
// Session obligatoire, données du seul compte connecté. Réponses no-store ; aucun jeton, code ni adresse complète dans les réponses ni les messages.
const express = require('express');
const { requireAuth } = require('../lib/session');
const svc = require('../lib/connexions');
const router = express.Router();

router.use('/connexions', requireAuth);
const ID = /^[a-z0-9-]{1,30}$/;
// Adresse publique pour le retour du fournisseur : variable d'environnement ; hors serveur hébergé seulement, repli sur l'hôte de la requête.
const baseUrl = (req) => process.env.CONNEXIONS_PUBLIC_BASE_URL || (process.env.RAILWAY_ENVIRONMENT_NAME ? '' : req.protocol + '://' + req.get('host'));
const fail = (res, e) => {
  if (e instanceof svc.ConnexionError) return res.status(e.status).json({ error: e.message, code: e.code });
  return res.status(500).json({ error: 'Erreur du serveur.' });
};
router.use('/connexions/:id', (req, res, next) => (ID.test(req.params.id) ? next() : res.status(404).json({ error: 'Fournisseur inconnu.' })));
router.use('/connexions', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/connexions', (req, res) => res.json({ providers: svc.list(req.userId), allowed: svc.allowed(req.userId) }));
router.post('/connexions/:id/start', (req, res) => {
  try { res.json(svc.start(req.userId, req.params.id, req.body, baseUrl(req))); } catch (e) { fail(res, e); }
});
// Retour du fournisseur (navigation du navigateur) : redirige vers l'app avec un statut ; ?format=json renvoie le résultat en JSON.
router.get('/connexions/:id/callback', async (req, res) => {
  try {
    const r = await svc.callback(req.userId, req.params.id, req.query, baseUrl(req));
    if (req.query.format === 'json') return res.status(r.ok ? 200 : 400).json(r);
    return res.redirect('/?connexion=' + req.params.id + '&statut=' + (r.ok ? 'ok' : 'erreur') + (r.ok ? '' : '&code=' + encodeURIComponent(r.code)));
  } catch (e) { return fail(res, e); }
});
router.post('/connexions/:id/sync', async (req, res) => {
  try { res.json(await svc.sync(req.userId, req.params.id)); } catch (e) { fail(res, e); }
});
router.get('/connexions/:id/log', (req, res) => res.json({ log: svc.recentLog(req.userId, req.params.id, req.query.limit) }));
router.delete('/connexions/:id', async (req, res) => {
  try { res.json(await svc.disconnect(req.userId, req.params.id)); } catch (e) { fail(res, e); }
});
module.exports = router;
