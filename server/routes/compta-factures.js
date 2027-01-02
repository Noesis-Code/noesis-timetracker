// Routes « Facturation aux clients » (/api/compta/clients | factures | soumissions | mentions) : validation stricte (400) et codes HTTP seulement ; la logique vit dans
// server/lib/compta-factures.js. Mêmes contrôles que /api/compta (session, activityId, membre de l'activité, Comptabilité allumée sinon 403) : middleware de routes/compta.js.
// Rien n'est journalisé sauf l'envoi par courriel (journal sans corps) ; aucun envoi à un tiers hors geste explicite « Envoyer par courriel » (Resend en production, adresse de test ailleurs, simulé sans clé : voir compta-courriel.js).
const express = require('express');
const { requireAuth } = require('../lib/session');
const base = require('./compta');
const c = require('../lib/compta');
const f = require('../lib/compta-factures');
const cn = require('../lib/compta-credit');
const rec = require('../lib/compta-recurrentes');
const tps = require('../lib/compta-temps');
const mailer = require('../lib/compta-courriel');
const docfiles = require('../lib/compta-docfiles');
const fxm = require('../lib/compta-devises');
const router = express.Router();

router.use('/compta', requireAuth);
router.use(['/compta/clients', '/compta/factures', '/compta/soumissions', '/compta/mentions', '/compta/rapport-jour', '/compta/recurrentes', '/compta/courriel', '/compta/notes-credit', '/compta/temps-facturable'], base.guard);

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
  let fx; try { fx = fxm.parseFx(b); if (fx) fxm.assertNoTax(b.taxMode); } catch (e) { if (e instanceof c.ComptaError) return err(e.message); throw e; } // T17 : currency + rate facultatifs (les lignes sont alors dans cette devise)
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
  return { clientId: b.clientId, date: b.date, dueDate: b.dueDate, taxMode: b.taxMode, notes, lines, fx };
}
const page = (res, html) => { res.set('Cache-Control', 'no-store'); res.type('html').send(html); };

// Lecture de la liste : génère d'abord les brouillons récurrents du mois (idempotent). Le paramètre testToday ne sert qu'aux tests (NODE_ENV=test).
const todayOf = (req) => { const h = req.query.testToday; return process.env.NODE_ENV === 'test' && c.isDate(h) ? h : undefined; };
router.get('/compta/factures', (req, res) => handle(res, () => { if (!req.readOnly) rec.generate(req.userId, req.aid, todayOf(req)); /* T07 : un invité en lecture seule ne déclenche aucune écriture */ return f.listDocs(req.userId, req.aid, 'inv'); }));
router.post('/compta/factures', (req, res) => { const b = docBody(req.body || {}, res); if (b) handle(res, () => f.createDoc(req.userId, req.aid, 'inv', b)); });
// ----- T12 : facture à partir du temps (le temps du chrono est lu, jamais écrit ; un invité en lecture seule ne voit pas le temps du propriétaire : 403) -----
const strictDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && c.isDate(v);
router.get('/compta/temps-facturable', (req, res) => {
  if (req.readOnly) return res.status(403).json({ error: 'Accès en lecture seule : cette action est réservée au propriétaire de la comptabilité.', code: 'compta_lecture_seule' });
  if (!strictDate(req.query.from) || !strictDate(req.query.to)) return bad(res, 'Période invalide.');
  handle(res, () => tps.list(req.userId, req.aid, req.query.from, req.query.to));
});
router.post('/compta/factures/depuis-temps', (req, res) => {
  const b = req.body || {}, err = (m) => bad(res, m);
  if (!Number.isInteger(b.clientId) || b.clientId <= 0) return err('Choisissez un client.');
  if (!strictDate(b.from) || !strictDate(b.to)) return err('Période invalide.');
  if (!Number.isInteger(b.rate) || b.rate <= 0 || b.rate > c.MAX_CENTS) return err('Taux horaire invalide (supérieur à 0).');
  if (!c.TAX_MODES.includes(b.taxMode)) return err('Taxes invalides.');
  if (b.groupBy !== 'jour' && b.groupBy !== 'tout') return err('Regroupement invalide.');
  const date = b.date === undefined ? c.today() : b.date, dueDate = b.dueDate === undefined ? null : b.dueDate;
  if (!strictDate(date) || (dueDate !== null && !strictDate(dueDate))) return err('Date invalide.');
  const due = dueDate === null ? (() => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 30); return d.toISOString().slice(0, 10); })() : dueDate;
  if (due < date) return err('L’échéance ne peut pas précéder la date.');
  const ids = b.timeEntryIds;
  if (!Array.isArray(ids) || !ids.length) return err('Cochez au moins une heure à facturer.');
  if (ids.length > tps.MAX_IDS || ids.some((i) => !Number.isInteger(i) || i <= 0) || new Set(ids).size !== ids.length) return err('Heures invalides.');
  handle(res, () => tps.createDraft(req.userId, req.aid, { clientId: b.clientId, from: b.from, to: b.to, rate: b.rate, taxMode: b.taxMode, groupBy: b.groupBy, date, dueDate: due, timeEntryIds: ids }));
});
router.get('/compta/factures/:id', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.docView(f.loadDoc(req.userId, req.aid, id, 'inv'), true)); });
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
  handle(res, () => f.markPaid(req.userId, req.aid, id, date, (req.body || {}).amount, (req.body || {}).rate)); // T17 : rate = taux du jour du paiement (obligatoire pour une facture en devise) ; T08 : amount facultatif (cents) ; absent = le solde restant
});
router.post('/compta/factures/:id/annuler', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.cancelInvoice(req.userId, req.aid, id)); });
router.get('/compta/factures/:id/relance', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => f.reminder(req.userId, req.aid, id)); });
router.get('/compta/factures/:id/pdf', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  try { page(res, f.printPage(req.userId, req.aid, id, 'inv')); } catch (e) { if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code }); res.status(500).json({ error: 'Erreur du serveur.' }); }
});

// ----- Notes de crédit (T09, 28 déc. 2026) : création + émission en un geste, liste (?invoiceId=), détail, annulation, page imprimable -----
// Corps : { date?, all: true } ou { date?, lines: [{ line, qty } (partie d'une ligne de la facture : description et prix repris d'elle) | { description, qty, unit }] } ; qty : nombre > 0, trois décimales au plus ; unit : cents entiers.
function creditBody(b, res) {
  const err = (m) => { bad(res, m); return null; };
  if (Object.keys(b).some((k) => !['activityId', 'date', 'all', 'lines'].includes(k))) return err('Champ inconnu.');
  const date = b.date === undefined ? c.today() : b.date;
  if (!c.isDate(date)) return err('Date invalide.');
  if ((b.all === undefined) === (b.lines === undefined)) return err('Indiquez « tout » ou les lignes à créditer.');
  if (b.all !== undefined) return b.all === true ? { date, all: true } : err('Indiquez « tout » ou les lignes à créditer.');
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > f.MAX_LINES) return err('Indiquez de 1 à ' + f.MAX_LINES + ' lignes à créditer.');
  const lines = [];
  for (const l of b.lines) {
    if (!l || typeof l !== 'object' || Array.isArray(l) || Object.keys(l).some((k) => !['line', 'qty', 'description', 'unit'].includes(k))) return err('Ligne invalide.');
    const milli = typeof l.qty === 'number' ? Math.round(l.qty * 1000) : NaN;
    if (!Number.isFinite(milli) || Math.abs(l.qty * 1000 - milli) > 1e-6 || milli <= 0 || milli > 1000000000) return err('Quantité invalide (supérieure à 0, trois décimales au plus).');
    if (l.line !== undefined) {
      if (!Number.isInteger(l.line) || l.line < 0 || l.line >= f.MAX_LINES || l.description !== undefined || l.unit !== undefined) return err('Ligne invalide.');
      lines.push({ line: l.line, qtyMilli: milli });
    } else {
      const description = text(l.description, 200);
      if (!description) return err('Chaque ligne a besoin d’une description.');
      if (!Number.isInteger(l.unit) || l.unit <= 0 || l.unit > c.MAX_CENTS) return err('Prix unitaire invalide (supérieur à 0).');
      lines.push({ description, qtyMilli: milli, unitCents: l.unit });
    }
  }
  return { date, lines };
}
router.post('/compta/factures/:id/notes-credit', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const b = creditBody(req.body || {}, res); if (b) handle(res, () => cn.create(req.userId, req.aid, id, b));
});
router.get('/compta/notes-credit', (req, res) => {
  const q = req.query.invoiceId, inv = q === undefined ? null : (/^\d{1,12}$/.test(String(q)) ? Number(q) : false);
  if (inv === false) return bad(res, 'Identifiant invalide.');
  handle(res, () => cn.list(req.userId, req.aid, inv));
});
router.get('/compta/notes-credit/:id', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => cn.get(req.userId, req.aid, id)); });
router.post('/compta/notes-credit/:id/annuler', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => cn.cancel(req.userId, req.aid, id)); });
router.get('/compta/notes-credit/:id/pdf', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  try { page(res, cn.printPage(req.userId, req.aid, id)); } catch (e) { if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code }); res.status(500).json({ error: 'Erreur du serveur.' }); }
});

// ----- Courriel (24 déc. 2026) : réglages par activité, aperçu, envoi (geste explicite), journal. Resend seulement en production avec clé ; sinon adresse de test ou simulé. -----
router.get('/compta/courriel/reglages', (req, res) => handle(res, () => mailer.getSettings(req.userId, req.aid)));
router.put('/compta/courriel/reglages', (req, res) => {
  const v = mailer.validateSettings(req.body || {}); if (v.error) return bad(res, v.error);
  handle(res, () => mailer.setSettings(req.userId, req.aid, v.value));
});
router.get('/compta/courriel/journal', (req, res) => {
  const docId = req.query.docId === undefined ? null : (/^\d{1,12}$/.test(String(req.query.docId)) ? Number(req.query.docId) : false);
  if (docId === false) return bad(res, 'Identifiant invalide.');
  handle(res, () => mailer.journal(req.userId, req.aid, docId));
});
router.post('/compta/factures/:id/courriel/apercu', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const kind = (req.body || {}).kind; if (kind !== 'facture' && kind !== 'relance') return bad(res, 'Type d’envoi invalide.');
  handle(res, () => mailer.template(req.userId, req.aid, id, kind));
});
router.post('/compta/factures/:id/courriel/envoyer', async (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const v = mailer.validateMessage(req.body || {}); if (v.error) return bad(res, v.error);
  try { res.json(await mailer.sendInvoice(req.userId, req.aid, id, v.value)); } catch (e) {
    if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code });
    res.status(500).json({ error: 'Erreur du serveur.' });
  }
});

// ----- Factures récurrentes mensuelles (brouillons seulement, jamais d'envoi ni d'émission) : corps { invoiceId, day } ; day = entier 1 à 28 -----
const dayOk = (v) => Number.isInteger(v) && v >= 1 && v <= 28;
// T14 : fréquence { freq?, day?, dow?, month? } ; freq absent = mensuelle (jour du mois, comme avant). Validation stricte par fréquence, champs inconnus ou incohérents refusés.
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
function schedule(b) { // retourne { sch } ou { err }
  const freq = b.freq === undefined ? 'mensuelle' : b.freq;
  if (!rec.FREQS.includes(freq)) return { err: 'Fréquence invalide.' };
  const has = (k) => b[k] !== undefined;
  if (freq === 'hebdomadaire') {
    if (!intIn(b.dow, 1, 7)) return { err: 'Le jour de la semaine doit être entre 1 (lundi) et 7 (dimanche).' };
    if (has('day') || has('month')) return { err: 'Champs incohérents avec la fréquence.' };
    return { sch: { freq, day: 1, dow: b.dow, month: null } };
  }
  if (has('dow')) return { err: 'Champs incohérents avec la fréquence.' };
  if (!dayOk(b.day)) return { err: 'Le jour du mois doit être entre 1 et 28.' };
  if (freq === 'mensuelle') return has('month') ? { err: 'Champs incohérents avec la fréquence.' } : { sch: { freq, day: b.day, dow: null, month: null } };
  if (!intIn(b.month, 1, freq === 'trimestrielle' ? 3 : 12)) return { err: freq === 'trimestrielle' ? 'Le mois du trimestre doit être 1, 2 ou 3.' : 'Le mois doit être entre 1 et 12.' };
  return { sch: { freq, day: b.day, dow: null, month: b.month } };
}
const onlyKeys = (b, ok) => Object.keys(b).every((k) => ok.includes(k));
router.get('/compta/recurrentes', (req, res) => handle(res, () => rec.list(req.userId, req.aid)));
router.post('/compta/recurrentes', (req, res) => {
  const b = req.body || {};
  if (!Number.isInteger(b.invoiceId) || b.invoiceId <= 0) return bad(res, 'Facture invalide.');
  if (!onlyKeys(b, ['activityId', 'invoiceId', 'freq', 'day', 'dow', 'month'])) return bad(res, 'Champ inconnu.');
  const v = schedule(b); if (v.err) return bad(res, v.err);
  handle(res, () => rec.createFromInvoice(req.userId, req.aid, b.invoiceId, v.sch));
});
router.patch('/compta/recurrentes/:id', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const b = req.body || {}, hasA = b.active !== undefined, hasF = b.freq !== undefined, hasD = b.day !== undefined;
  if (!onlyKeys(b, ['activityId', 'active', 'freq', 'day', 'dow', 'month'])) return bad(res, 'Champ inconnu.');
  if (hasA) {
    if (hasF || hasD || b.dow !== undefined || b.month !== undefined) return bad(res, 'Indiquez soit active, soit la fréquence.');
    if (typeof b.active !== 'boolean') return bad(res, 'État invalide.');
    return handle(res, () => rec.setActive(req.userId, req.aid, id, b.active));
  }
  if (hasF) { const v = schedule(b); if (v.err) return bad(res, v.err); return handle(res, () => rec.setSchedule(req.userId, req.aid, id, v.sch, todayOf(req))); }
  if (!hasD || b.dow !== undefined || b.month !== undefined) return bad(res, 'Indiquez soit active, soit day.');
  if (!dayOk(b.day)) return bad(res, 'Le jour du mois doit être entre 1 et 28.');
  handle(res, () => rec.setDay(req.userId, req.aid, id, b.day)); // day seul : change le jour du modèle (mensuel comme avant)
});
router.delete('/compta/recurrentes/:id', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => rec.remove(req.userId, req.aid, id)); });

// ----- T15 : pièce jointe d'un document (facture ou soumission), UN fichier. Corps du PUT = celui des justificatifs { activityId, dataUrl, fileName, mimeType } ; la lecture renvoie le fichier avec les mêmes en-têtes sûrs. -----
router.get('/compta/documents/:id/fichier/info', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => docfiles.info(req.userId, req.aid, id)); });
router.get('/compta/documents/:id/fichier', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); base.sendReceipt(res, () => docfiles.get(req.userId, req.aid, id), 'Aucune pièce jointe pour ce document.'); });
router.put('/compta/documents/:id/fichier', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => docfiles.put(req.userId, req.aid, id, req.body)); });
router.delete('/compta/documents/:id/fichier', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => docfiles.remove(req.userId, req.aid, id)); });

router.get('/compta/soumissions', (req, res) => handle(res, () => f.listDocs(req.userId, req.aid, 'quo')));
router.post('/compta/soumissions', (req, res) => { const b = docBody(req.body || {}, res); if (b) handle(res, () => f.createDoc(req.userId, req.aid, 'quo', b)); });
router.put('/compta/soumissions/:id', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const b = docBody(req.body || {}, res); if (b) handle(res, () => f.updateQuote(req.userId, req.aid, id, b));
});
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
