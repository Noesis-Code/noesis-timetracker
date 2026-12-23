// Routes de Capitale, lot 6 « Salarié » (/api/capitale/activities/:id/salarie et /banque) : validation de l'entrée et codes HTTP seulement, la logique vit dans server/lib/capitale-salarie.js.
// Montées par server/routes/capitale.js (session déjà exigée). Données du seul compte connecté (req.userId). Rien n'est journalisé (Loi 25).
const express = require('express');
const s = require('../lib/capitale-salarie');
const { CapitaleError } = require('../lib/capitale');
const router = express.Router();

const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof CapitaleError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const idOf = (v) => (/^\d{1,12}$/.test(String(v)) ? Number(v) : NaN);
const bad = (res, msg) => res.status(400).json({ error: msg });

router.get('/capitale/activities/:id/salarie', (req, res) => { const id = idOf(req.params.id); if (!Number.isInteger(id)) return bad(res, 'Activité invalide.'); handle(res, () => s.getSalarie(req.userId, id)); });
router.put('/capitale/activities/:id/salarie', (req, res) => { const id = idOf(req.params.id); if (!Number.isInteger(id)) return bad(res, 'Activité invalide.'); handle(res, () => s.saveSalarie(req.userId, id, req.body)); });
router.post('/capitale/activities/:id/banque', (req, res) => { const id = idOf(req.params.id); if (!Number.isInteger(id)) return bad(res, 'Activité invalide.'); handle(res, () => s.addBank(req.userId, id, req.body)); });
router.delete('/capitale/activities/:id/banque/:entryId', (req, res) => {
  const id = idOf(req.params.id), eid = idOf(req.params.entryId);
  if (!Number.isInteger(id) || !Number.isInteger(eid)) return bad(res, 'Demande invalide.');
  handle(res, () => s.removeBank(req.userId, id, eid));
});

module.exports = router;
