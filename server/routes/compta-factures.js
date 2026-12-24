// Routes « Facturation aux clients » (/api/compta/clients | factures | soumissions | mentions) : validation stricte (400) et codes HTTP seulement ; la logique vit dans
// server/lib/compta-factures.js. Mêmes contrôles que /api/compta (session, activityId, membre de l'activité, Comptabilité allumée sinon 403) : middleware de routes/compta.js.
// Rien n'est journalisé ; aucun envoi à un tiers.
const express = require('express');
const { requireAuth } = require('../lib/session');
const base = require('./compta');
const c = require('../lib/compta');
const f = require('../lib/compta-factures');
const router = express.Router();

router.use('/compta', requireAuth);
router.use(['/compta/clients', '/compta/factures', '/compta/soumissions', '/compta/mentions', '/compta/rapport-jour'], base.guard);

const bad = (res, msg) => res.status(400).json({ error: msg });
const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const noCtl = /[\u0000-\u001f\u007f]/, noCtlNl = /[\u0000-\u0009\u000b-\u001f\u007f]/; // l'adresse et la note admettent le saut de ligne
const text = (v, max) => (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max && !noCtl.test(v) ? v.trim() : null);
const opt = (v, max, multi) => (v === undefined || v === null || v === '' ? '' : (typeof v === 'string' && v.trim().length <= max && !(multi ? noCtlNl : noCtl).test(v) ? v.trim() : null));
const email = (v) => { const s = opt(v, 120); return s === null || (s !== '' && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s)) ? null : s; };
const taxNo = (v) => (v === undefined || v === null || v === '' ? '' : (typeof v === 'string' && v.trim().length <= 30 && /^[A-Za-z0-9 -]+$/.test(v.trim()) ? v.trim() : null));
const idOf = (req) => (/^\d{1,12}$/.test(req.params.id) ? Number(req.params.id) : null);

// ----- Mentions de l'activité -----
router.get('/compta/mentions', (req, res) => handle(res, () => f.getBiz(req.userId, req.aid)));
router.put('/compta/mentions', (req, res) => {
  const b = req.body || {}, name = opt(b.name, 80), address = opt(b.address, 200, true), em = email(b.email), tpsNo = taxNo(b.tpsNo), tvqNo = taxNo(b.tvqNo);
  if (name === null || address === null || em === null || tpsNo === null || tvqNo === null) return bad(res, 'Mentions invalides (nom 80 caractères, adresse 200, courriel valide, n° de taxe en lettres et chiffres).');
  handle(res, () => f.setBiz(req.userId, req.aid, { name, address, email: em, tpsNo, tvqNo }));
});

// ----- Rapport du jour (Accueil) : ?activityId=&date=AAAA-MM-JJ (défaut : aujourd'hui) -----
router.get('/compta/rapport-jour', (req, res) => {
  const date = req.query.date === undefined ? c.today() : req.query.date;
  if (!c.isDate(date)) return bad(res, 'Date invalide.');
  handle(res, () => f.dayReport(req.userId, req.aid, date));
});

// ----- Clients -----
function clientBody(b, res) {
  const name = text(b.name, 80), address = opt(b.address, 200, true), em = email(b.email), no = taxNo(b.taxNo);
  if (!name) { bad(res, 'Le nom du client est obligatoire.'); return null; }
  if (address === null || em === null || no === null) { bad(res, 'Client invalide (adresse 200 caractères, courriel valide, n° de taxe en lettres et chiffres).'); return null; }
  if (b.archived !== undefined && typeof b.archived !== 'boolean') { bad(res, 'Archivage invalide.'); return null; }
  return { name, address, email: em, taxNo: no, archived: b.archived === true };
}
router.get('/compta/clients', (req, res) => handle(res, () => f.listClients(req.userId, req.aid)));
router.post('/compta/clients', (req, res) => { const b = clientBody(req.body || {}, res); if (b) handle(res, () => f.createClient(req.userId, req.aid, b)); });
router.put('/compta/clients/:id', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const b = clientBody(req.body || {}, res); if (b) handle(res, () => f.updateClient(req.userId, req.aid, id, b));
});
router.delete('/compta/clients/:id', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.deleteClient(req.userId, req.aid, id)); });

// ----- Documents -----
// Corps : { clientId, date, dueDate (échéance ou validité), taxMode, notes, lines:[{ description, qty, unit }] } ; qty : nombre > 0 à 3 décimales, unit : cents entiers.
function docBody(b, res) {
  const err = (m) => { bad(res, m); return null; };
  if (!Number.isInteger(b.clientId) || b.clientId <= 0) return err('Choisissez un client.');
  if (!c.isDate(b.date) || !c.isDate(b.dueDate)) return err('Date invalide.');
  if (b.dueDate < b.date) return err('L’échéance ne peut pas précéder la date.');
  if (!c.TAX_MODES.includes(b.taxMode)) return err('Taxes invalides.');
  const notes = opt(b.notes, 500, true); if (notes === null) return err('Note invalide (500 caractères au plus).');
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > f.MAX_LINES) return err('Ajoutez de 1 à ' + f.MAX_LINES + ' lignes.');
  const lines = [];
  for (const l of b.lines) {
    const description = l && text(l.description, 200);
    if (!description) return err('Chaque ligne a besoin d’une description.');
    const milli = typeof l.qty === 'number' ? Math.round(l.qty * 1000) : NaN;
    if (!Number.isFinite(milli) || Math.abs(l.qty * 1000 - milli) > 1e-6 || milli <= 0 || milli > 1000000000) return err('Quantité invalide (supérieure à 0, trois décimales au plus).');
    if (!Number.isInteger(l.unit) || l.unit <= 0 || l.unit > c.MAX_CENTS) return err('Prix unitaire invalide (supérieur à 0).');
    lines.push({ description, qtyMilli: milli, unitCents: l.unit });
  }
  return { clientId: b.clientId, date: b.date, dueDate: b.dueDate, taxMode: b.taxMode, notes, lines };
}
const page = (res, html) => { res.set('Cache-Control', 'no-store'); res.type('html').send(html); };

router.get('/compta/factures', (req, res) => handle(res, () => f.listDocs(req.userId, req.aid, 'inv')));
router.post('/compta/factures', (req, res) => { const b = docBody(req.body || {}, res); if (b) handle(res, () => f.createDoc(req.userId, req.aid, 'inv', b)); });
router.get('/compta/factures/:id', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.docView(f.loadDoc(req.userId, req.aid, id, 'inv'))); });
router.put('/compta/factures/:id', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const b = docBody(req.body || {}, res); if (b) handle(res, () => f.updateInvoice(req.userId, req.aid, id, b));
});
router.delete('/compta/factures/:id', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.deleteDraft(req.userId, req.aid, id)); });
router.post('/compta/factures/:id/emettre', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.issue(req.userId, req.aid, id)); });
router.post('/compta/factures/:id/payer', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const date = (req.body || {}).date === undefined ? c.today() : req.body.date;
  if (!c.isDate(date)) return bad(res, 'Date invalide.');
  handle(res, () => f.markPaid(req.userId, req.aid, id, date));
});
router.post('/compta/factures/:id/annuler', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.cancelInvoice(req.userId, req.aid, id)); });
router.get('/compta/factures/:id/relance', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.reminder(req.userId, req.aid, id)); });
router.get('/compta/factures/:id/pdf', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  try { page(res, f.printPage(req.userId, req.aid, id, 'inv')); } catch (e) { if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code }); res.status(500).json({ error: 'Erreur du serveur.' }); }
});

router.get('/compta/soumissions', (req, res) => handle(res, () => f.listDocs(req.userId, req.aid, 'quo')));
router.post('/compta/soumissions', (req, res) => { const b = docBody(req.body || {}, res); if (b) handle(res, () => f.createDoc(req.userId, req.aid, 'quo', b)); });
router.post('/compta/soumissions/:id/statut', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const st = (req.body || {}).status;
  if (!['envoyee', 'acceptee', 'refusee'].includes(st)) return bad(res, 'Statut invalide.');
  handle(res, () => f.setQuoteStatus(req.userId, req.aid, id, st));
});
router.post('/compta/soumissions/:id/facturer', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.quoteToInvoice(req.userId, req.aid, id)); });
router.get('/compta/soumissions/:id/pdf', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  try { page(res, f.printPage(req.userId, req.aid, id, 'quo')); } catch (e) { if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code }); res.status(500).json({ error: 'Erreur du serveur.' }); }
});

module.exports = router;
