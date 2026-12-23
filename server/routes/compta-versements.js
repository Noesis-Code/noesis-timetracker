// Route « Versement à soi » (POST /api/compta/versements) : validation stricte (400) et codes HTTP seulement ; la logique vit dans server/lib/compta-versements.js.
// Mêmes contrôles que /api/compta (session, activityId, membre de l'activité, Comptabilité allumée sinon 403) : middleware de routes/compta.js. L'annulation passe par
// POST /api/compta/entries/:id/cancel (routes/compta.js). Rien n'est journalisé ; aucun impôt ni retenue calculé.
const express = require('express');
const { requireAuth } = require('../lib/session');
const base = require('./compta');
const c = require('../lib/compta');
const v = require('../lib/compta-versements');
const router = express.Router();

router.use('/compta', requireAuth);
router.use('/compta/versements', base.guard);

const bad = (res, msg) => res.status(400).json({ error: msg });
const MAX = require('../lib/capitale-versements').MAX_CENTS;
router.post('/compta/versements', (req, res) => {
  const b = req.body || {};
  if (typeof b.form !== 'string' || !Object.prototype.hasOwnProperty.call(v.FORMS, b.form)) return bad(res, 'Forme de versement invalide.');
  if (!c.isDate(b.date)) return bad(res, 'Date invalide.');
  if (!Number.isInteger(b.amount) || b.amount <= 0) return bad(res, 'Le montant doit être supérieur à 0.');
  if (b.amount > MAX) return bad(res, 'Ce montant est trop élevé (1 000 000 $ au plus).');
  const note = b.note === undefined || b.note === null || b.note === '' ? '' : b.note;
  if (typeof note !== 'string' || note.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(note)) return bad(res, 'Note invalide (80 caractères au plus).');
  try { res.json(v.create(req.userId, req.aid, { date: b.date, form: b.form, amount: b.amount, note: note.trim() })); } catch (e) {
    if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code });
    res.status(500).json({ error: 'Erreur du serveur.' });
  }
});

module.exports = router;
