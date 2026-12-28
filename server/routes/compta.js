// Routes du module « Comptabilité » (/api/compta/...) : validation stricte de l'entrée et codes HTTP seulement, la logique vit dans
// server/lib/compta.js. Session obligatoire, données du seul compte connecté (req.userId), jamais d'identifiant de compte dans l'URL.
// Chaque requête porte activityId (query ou corps) : l'utilisateur doit être membre de cette activité ET l'avoir allumée (comptaOn,
// panneau d'édition de l'activité) ; sinon 403 code « compta_off ». Chaque activité a sa propre comptabilité. Rien n'est journalisé (Loi 25).
const express = require('express');
const { requireAuth } = require('../lib/session');
const c = require('../lib/compta');
const x = require('../lib/compta-export');
const acces = require('../lib/compta-acces');
const clo = require('../lib/compta-cloture');
const finAnnee = require('../lib/compta-fin-annee');
const immo = require('../lib/compta-immo');
const stocks = require('../lib/compta-stocks');
const fxm = require('../lib/compta-devises');
const router = express.Router();

router.use('/compta', requireAuth);
// T07 : l'invité comptable (compta-acces.js) lit les livres du PROPRIÉTAIRE de l'activité en LECTURE SEULE : la garde remplace alors req.userId par celui du propriétaire (toutes les routes lisent
// « les données du compte connecté ») et pose req.readOnly ; l'identité réelle reste dans req.viewerId. Toute méthode autre que GET/HEAD répond 403 « compta_lecture_seule », sauf la liste blanche
// VIEWER_WRITE (se retirer soi-même). Aucune mémoire : l'accès est relu à chaque requête (révocation immédiate) ; propriétaire éteint ou accès retiré = 403 « compta_off », sans distinction.
const VIEWER_WRITE = ['/access/leave'];
function guard(req, res, next) {
  if (req.aid) return next(); // déjà passée (compta-factures.js remonte la même garde sur ses sous-chemins)
  const raw = req.method === 'GET' ? req.query.activityId : (req.body || {}).activityId !== undefined ? req.body.activityId : req.query.activityId;
  const aid = typeof raw === 'number' ? raw : (/^\d{1,12}$/.test(String(raw)) ? Number(raw) : NaN);
  if (!Number.isInteger(aid) || aid <= 0) return res.status(400).json({ error: 'Activité invalide.' });
  if (!c.activityAllowed(req.userId, aid)) {
    const v = acces.activeFor(req.userId, aid);
    if (!v || !c.activityAllowed(v.ownerId, aid)) return res.status(403).json({ error: 'La comptabilité n\'est pas activée pour cette activité.', code: 'compta_off' });
    if (!['GET', 'HEAD'].includes(req.method) && !(req.method === 'POST' && VIEWER_WRITE.includes(req.path))) return res.status(403).json({ error: 'Accès en lecture seule : cette action est réservée au propriétaire de la comptabilité.', code: 'compta_lecture_seule' });
    req.viewerId = req.userId; req.userId = v.ownerId; req.readOnly = true;
  }
  req.aid = aid;
  next();
}
router.use('/compta', guard);
router.VIEWER_WRITE = VIEWER_WRITE; // liste blanche des écritures permises à un invité (test : test/fonctionnel-compta-acces.js)
router.guard = guard; // réutilisé par compta-factures.js (mêmes contrôles : activité membre et Comptabilité allumée)

const bad = (res, msg) => res.status(400).json({ error: msg });
const handle = (res, fn) => {
  try { res.json(fn()); } catch (e) {
    if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code });
    return res.status(500).json({ error: 'Erreur du serveur.' });
  }
};
const cents = (v) => Number.isInteger(v) && v >= 0 && v <= c.MAX_CENTS;
const text = (v, max) => (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v.trim() : null);
// N° de taxe : facultatif, 30 caractères au plus, lettres, chiffres, espaces et tirets.
const taxNo = (v) => (v === undefined || v === null || v === '' ? '' : (typeof v === 'string' && v.trim().length <= 30 && /^[A-Za-z0-9 -]+$/.test(v.trim()) ? v.trim() : null));

// Plage demandée : `from` + `to` (AAAA-MM-JJ, 3660 jours au plus), ou `gran` (day | week | period | month | year) + `ref` (un jour de la plage),
// ou `month` (AAAA-MM, appels existants). Retourne null si invalide.
function rangeOfReq(req) {
  const q = req.query;
  if (q.from !== undefined || q.to !== undefined) {
    if (!c.isDate(q.from) || !c.isDate(q.to) || q.from > q.to || (Date.parse(q.to) - Date.parse(q.from)) / 86400000 > 3660) return null;
    return { gran: 'custom', from: q.from, to: q.to, n: null };
  }
  if (q.gran !== undefined) return c.GRANS.includes(q.gran) && c.isDate(q.ref) ? c.rangeOf(q.gran, q.ref) : null;
  return c.isMonth(q.month) ? c.rangeOf('month', q.month + '-01') : null;
}
router.rangeOfReq = rangeOfReq; // réutilisé par compta-budget.js (prévu contre réel de la page Résultats)
const BAD_RANGE = 'Période invalide (mois AAAA-MM, ou from et to AAAA-MM-JJ, ou gran et ref).';
router.get('/compta/journal', (req, res) => {
  const r = rangeOfReq(req); if (!r) return bad(res, BAD_RANGE);
  handle(res, () => c.journal(req.userId, req.aid, r));
});
router.get('/compta/summary', (req, res) => {
  const r = rangeOfReq(req); if (!r) return bad(res, BAD_RANGE);
  handle(res, () => c.summary(req.userId, req.aid, r, req.query.compare === '1'));
});
router.get('/compta/tax-report', (req, res) => {
  const r = rangeOfReq(req); if (!r) return bad(res, BAD_RANGE);
  handle(res, () => c.taxReport(req.userId, req.aid, r));
});
router.get('/compta/results', (req, res) => {
  const r = rangeOfReq(req); if (!r) return bad(res, BAD_RANGE);
  handle(res, () => c.results(req.userId, req.aid, r));
});
// Bilan comptable (T05) : ?date=AAAA-MM-JJ (défaut : aujourd'hui) ; soldes cumulés depuis le début, résultat cumulé inclus.
router.get('/compta/balance-sheet', (req, res) => {
  const date = req.query.date === undefined ? c.today() : req.query.date;
  if (!c.isDate(date)) return bad(res, 'Date invalide (AAAA-MM-JJ).');
  handle(res, () => c.balanceSheet(req.userId, req.aid, date));
});

// Saisie rapide : « 42,50 Tim Hortons » ou « Tim Hortons 42,50 » (voir compta.parseQuick pour les valeurs par défaut).
router.post('/compta/quick', (req, res) => {
  const t = (req.body || {}).text;
  if (typeof t !== 'string' || !t.trim()) return bad(res, 'Indiquez le montant et le fournisseur, par exemple « 42,50 Tim Hortons ».');
  if (t.length > 200) return bad(res, 'Texte trop long.');
  handle(res, () => c.quickEntry(req.userId, req.aid, t));
});

// Exports (lecture seule, aucun envoi à un tiers, rien de journalisé) : format = csv (saisies) | journal (écritures en partie double) | pdf (page imprimable).
router.get('/compta/export', (req, res) => {
  const r = rangeOfReq(req); if (!r) return bad(res, BAD_RANGE);
  const fmt = req.query.format;
  if (!['csv', 'journal', 'pdf'].includes(fmt)) return bad(res, 'Format invalide (csv, journal ou pdf).');
  try {
    res.set('Cache-Control', 'no-store');
    if (fmt === 'pdf') return res.type('html').send(c.exportPage(req.userId, req.aid, r, 'Comptabilité'));
    const body = fmt === 'csv' ? c.exportSaisies(req.userId, req.aid, r) : c.exportJournal(req.userId, req.aid, r);
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="compta-' + (fmt === 'csv' ? 'saisies' : 'journal') + '-' + r.from + '_' + r.to + '.csv"').send(body);
  } catch (e) { res.status(500).json({ error: 'Erreur du serveur.' }); }
});

// Export d'une ou de plusieurs pages (27 déc. 2026) : pages = liste d'identifiants (home, saisies, journal, resultats, ventes, achats, soumissions, clients, budget), format = csv | pdf ;
// plusieurs pages = UN seul document (sections). Les documents séparés = un appel par page (client). Même plage que l'écran, mêmes gardes que /compta/export.
router.get('/compta/export/page', (req, res) => {
  const r = rangeOfReq(req); if (!r) return bad(res, BAD_RANGE);
  const ids = x.parsePages(req.query.pages); if (!ids) return bad(res, 'Pages invalides.');
  const fmt = req.query.format;
  if (!['csv', 'pdf'].includes(fmt)) return bad(res, 'Format invalide (csv ou pdf).');
  try {
    res.set('Cache-Control', 'no-store');
    if (fmt === 'pdf') return res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'").type('html').send(x.htmlOf(ids, req.userId, req.aid, r));
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="compta-' + (ids.length === 1 ? ids[0] : 'pages') + '-' + r.from + '_' + r.to + '.csv"').send(x.csvOf(ids, req.userId, req.aid, r));
  } catch (e) { if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code }); res.status(500).json({ error: 'Erreur du serveur.' }); }
});

// Plan comptable (T02) : GET = plan effectif de l'activité (drapeaux protected / hidden / used / custom + catégories de saisie) ; POST = ajouter un compte { number, name, type? } ;
// PATCH /:number = renommer et / ou masquer { name?, hidden? }. Pas de DELETE : on masque. Les comptes du moteur sont protégés (403), le journal n'est jamais touché.
router.get('/compta/accounts', (req, res) => handle(res, () => c.accountsList(req.userId, req.aid)));
router.post('/compta/accounts', (req, res) => {
  const b = req.body || {};
  handle(res, () => c.addAccount(req.userId, req.aid, { number: b.number, name: b.name, type: b.type }));
});
router.patch('/compta/accounts/:number', (req, res) => {
  const b = req.body || {};
  handle(res, () => c.updateAccount(req.userId, req.aid, req.params.number, { name: b.name, hidden: b.hidden, number: b.number }));
});

router.post('/compta/entries', (req, res) => {
  const b = req.body || {};
  if (!['ach', 'chg', 'enc', 'bdj'].includes(b.type)) return bad(res, 'Type de saisie invalide.');
  if (!c.isDate(b.date)) return bad(res, 'Date invalide.');
  if (b.type === 'enc') {
    if (!cents(b.card) || !cents(b.cash)) return bad(res, 'Montants invalides.');
    if (b.card + b.cash <= 0) return bad(res, 'Indiquez un montant encaissé.');
    return handle(res, () => c.createEntry(req.userId, req.aid, { type: 'enc', date: b.date, card: b.card, cash: b.cash }));
  }
  if (b.type === 'bdj') {
    if (!cents(b.sales) || b.sales <= 0) return bad(res, 'Les ventes doivent être supérieures à 0.');
    if (!cents(b.cash) || !cents(b.card)) return bad(res, 'Montants invalides.');
    if (!c.TAX_MODES.includes(b.taxMode)) return bad(res, 'Taxes invalides.');
    return handle(res, () => c.createEntry(req.userId, req.aid, { type: 'bdj', date: b.date, sales: b.sales, taxMode: b.taxMode, cash: b.cash, card: b.card }));
  }
  const supplier = text(b.supplier, 80);
  if (!supplier) return bad(res, 'Le fournisseur est obligatoire.');
  if (!c.categoriesOf(req.userId, req.aid)[b.type].includes(b.category)) return bad(res, 'Catégorie invalide.');
  if (!cents(b.amount) || b.amount <= 0) return bad(res, 'Le montant doit être supérieur à 0.');
  if (!c.TAX_MODES.includes(b.taxMode)) return bad(res, 'Taxes invalides.');
  const tpsNo = taxNo(b.tpsNo), tvqNo = taxNo(b.tvqNo);
  if (tpsNo === null || tvqNo === null) return bad(res, 'N° de taxe invalide.');
  if (typeof b.paid !== 'boolean' || (b.receipt !== undefined && typeof b.receipt !== 'boolean')) return bad(res, 'Saisie invalide.');
  // Facture à payer (24 déc. 2026) : échéance facultative (jamais avant la date) et n° de facture du fournisseur (40 caractères au plus, facultatif).
  const hasDue = b.dueDate !== undefined && b.dueDate !== null && b.dueDate !== '';
  if (hasDue && (!c.isDate(b.dueDate) || b.dueDate < b.date)) return bad(res, 'Échéance invalide : une date valide, pas avant la date de la facture.');
  const supplierRef = b.supplierRef === undefined || b.supplierRef === null || b.supplierRef === '' ? '' : text(b.supplierRef, 40);
  if (supplierRef === null) return bad(res, 'N° de facture du fournisseur invalide (40 caractères au plus).');
  // T17 : devise étrangère facultative (currency + rate, taux entré à la main) ; alors `amount` est en cents de cette devise et le journal reçoit le montant converti en CAD.
  handle(res, () => { const fx = fxm.parseFx(b); return c.createEntry(req.userId, req.aid, { type: b.type, date: b.date, supplier, category: b.category, amount: b.amount, taxMode: b.taxMode, tpsNo, tvqNo, paid: b.paid, receipt: !!b.receipt, dueDate: hasDue ? b.dueDate : null, supplierRef, currency: fx ? fx.currency : undefined, rateMicro: fx ? fx.rateMicro : undefined }); });
});
// Écriture manuelle (T03) : { activityId, date, label, lines: [{ account, debit, credit }] } ; validation stricte dans c.createManual (champs inconnus refusés, totaux jamais fournis par le client).
router.post('/compta/manual-entries', (req, res) => handle(res, () => c.createManual(req.userId, req.aid, req.body)));
// Soldes de départ (T04) : GET = l'écriture d'ouverture active ou null ; POST { activityId, date, lines: [{ account, amount }] } (bilan seulement, Capital calculé par le serveur ; 409 si déjà active : l'annuler d'abord par POST /compta/entries/:id/cancel).
router.get('/compta/opening-balances', (req, res) => handle(res, () => c.getOpening(req.userId, req.aid)));
router.post('/compta/opening-balances', (req, res) => handle(res, () => c.createOpening(req.userId, req.aid, req.body)));
// Liste des achats (factures à payer) de l'activité, avec statut calculé par le serveur : apayer | retard | payee (les annulés sont exclus).
router.get('/compta/achats', (req, res) => handle(res, () => c.listAchats(req.userId, req.aid)));
router.get('/compta/achats/:id', (req, res) => { const id = /^\d{1,12}$/.test(req.params.id) ? Number(req.params.id) : null; if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => c.achat(req.userId, req.aid, id)); });

const idOf = (req) => (/^\d{1,12}$/.test(req.params.id) ? Number(req.params.id) : null);
router.get('/compta/entries/:id', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => c.entryDetail(req.userId, req.aid, id)); }); // T08 : détail d'une saisie payable avec ses paiements
router.post('/compta/entries/:id/pay', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  const date = (req.body || {}).date === undefined ? c.today() : req.body.date;
  if (!c.isDate(date)) return bad(res, 'Date invalide.');
  const amount = (req.body || {}).amount; // T08 : montant facultatif (cents) = paiement partiel ; absent = le solde restant ; validé strictement par c.pay (entier > 0, jamais au-delà du solde)
  handle(res, () => c.pay(req.userId, req.aid, id, date, amount, (req.body || {}).rate)); // T17 : rate = taux du jour du paiement (obligatoire pour une saisie en devise)
});
// T08 : annulation d'UN paiement précis (id de l'écriture « pay »), par écriture inverse ; renvoie le document lié (achat, charge ou vente) avec ses paiements.
router.post('/compta/payments/:id/cancel', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => c.cancelPayment(req.userId, req.aid, id));
});
router.post('/compta/entries/:id/cancel', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => c.cancel(req.userId, req.aid, id));
});
// Justificatif (facture) d'une saisie, ancienne route à un fichier (conservée : remplace le premier justificatif ; voir plus bas les routes à plusieurs). Corps { activityId, dataUrl, fileName, mimeType }.
router.put('/compta/entries/:id/receipt', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => c.putReceipt(req.userId, req.aid, id, req.body));
});
// Lecture d'un justificatif : type tiré d'une liste fermée (vérifié sur les premiers octets à l'envoi), nom assaini, nosniff, jamais de cache partagé.
function sendReceipt(res, get, missing) { // missing : message 404 propre à l'appelant (pièce jointe d'un document, T15) ; absent = celui des justificatifs
  try {
    const r = get();
    if (!c.RECEIPT_TYPES.includes(r.mimeType)) return res.status(404).json({ error: missing || 'Aucune facture pour cette saisie.' });
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'application/pdf': 'pdf' }[r.mimeType];
    const safe = r.fileName.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 80) || 'facture.' + ext;
    res.set({ 'Content-Type': r.mimeType, 'Content-Length': r.data.length, 'Content-Disposition': 'inline; filename="' + safe + '"; filename*=UTF-8\'\'' + encodeURIComponent(r.fileName),
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
    if (r.mimeType !== 'application/pdf') res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"); // pas de sandbox sur un PDF : le visionneur de PDF de Chrome refuse en général d'afficher un document sandboxé (supposition à tester sur appareil) ; le type vient d'une liste fermée, vérifié sur les premiers octets, avec nosniff
    res.send(r.data);
  } catch (e) {
    if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code });
    res.status(500).json({ error: 'Erreur du serveur.' });
  }
}
router.get('/compta/entries/:id/receipt', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  sendReceipt(res, () => c.getReceipt(req.userId, req.aid, id));
});
// T10 : plusieurs justificatifs par saisie. Liste (sans contenu), ajout (permis même dans un mois verrouillé), lecture / remplacement / retrait par id (les deux derniers refusés dans un mois verrouillé). Corps { activityId, dataUrl, fileName, mimeType }.
router.get('/compta/entries/:id/receipts', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => ({ receipts: c.listReceipts(req.userId, req.aid, id), max: c.MAX_RECEIPTS }));
});
router.post('/compta/entries/:id/receipts', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => c.addReceipt(req.userId, req.aid, id, req.body));
});
router.get('/compta/receipts/:id', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  sendReceipt(res, () => c.getReceiptById(req.userId, req.aid, id));
});
router.put('/compta/receipts/:id', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => c.replaceReceiptById(req.userId, req.aid, id, req.body));
});
router.delete('/compta/receipts/:id', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => c.deleteReceiptById(req.userId, req.aid, id));
});
router.delete('/compta/entries/:id/receipt', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => c.deleteReceipt(req.userId, req.aid, id));
});
// Clôture d'exercice (T13) : GET = état par année ; POST { activityId, year } clôture l'année (écriture « clo », report à 3200, 12 mois verrouillés) ; POST /:id/reopen la rouvre (ordre inverse) ; invité : GET seulement (la garde répond 403 au POST).
// GET /compta/year-end?year=AAAA[&format=csv] : dossier de fin d'année (page HTML imprimable par défaut), lecture seule, valable pour une année clôturée ou non. Traitement à valider par un comptable.
const yearOf = (v) => (typeof v === 'number' ? v : NaN); // corps JSON : un nombre entier seulement
const yearQ = (v) => (typeof v === 'string' && /^\d{4}$/.test(v) ? Number(v) : NaN); // paramètre d'URL : 4 chiffres
router.get('/compta/closing', (req, res) => handle(res, () => clo.state(req.userId, req.aid)));
router.post('/compta/closing', (req, res) => {
  const year = yearOf((req.body || {}).year);
  if (!clo.yearOk(year)) return bad(res, 'Année invalide (de 2000 à 2100).');
  handle(res, () => clo.close(req.userId, req.aid, year));
});
router.post('/compta/closing/:id/reopen', (req, res) => {
  const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.');
  handle(res, () => clo.reopen(req.userId, req.aid, id));
});
router.get('/compta/year-end', (req, res) => {
  const year = yearQ(req.query.year);
  if (!clo.yearOk(year)) return bad(res, 'Année invalide (de 2000 à 2100).');
  const fmt = req.query.format === undefined ? 'html' : req.query.format;
  if (!['html', 'csv'].includes(fmt)) return bad(res, 'Format invalide (html ou csv).');
  try {
    res.set('Cache-Control', 'no-store');
    if (fmt === 'csv') return res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="compta-fin-annee-' + year + '.csv"').send(finAnnee.csvOf(req.userId, req.aid, year));
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'").type('html').send(finAnnee.htmlOf(req.userId, req.aid, year));
  } catch (e) { if (e instanceof c.ComptaError) return res.status(e.status).json({ error: e.message, code: e.code }); res.status(500).json({ error: 'Erreur du serveur.' }); }
});
// Immobilisations (T16) : GET = registre (biens, amorti, valeur nette, prochain mois à passer) ; POST = ajouter un bien { name, acquiredOn, cost, residual, lifeMonths, entryId? } ; PATCH /:id = renommer (coût, durée, résiduel : 409 dès qu'une dotation existe) ;
// POST /:id/sortir = arrêter les dotations (aucune écriture de cession : écriture manuelle) ; POST /immobilisations/amortissement { month } = passer UNE écriture par bien pour ce mois (tout ou rien, idempotent) ; DELETE refusé (on sort un bien).
router.get('/compta/immobilisations', (req, res) => handle(res, () => immo.list(req.userId, req.aid)));
router.post('/compta/immobilisations', (req, res) => handle(res, () => immo.add(req.userId, req.aid, req.body)));
router.post('/compta/immobilisations/amortissement', (req, res) => handle(res, () => immo.post(req.userId, req.aid, (req.body || {}).month)));
router.patch('/compta/immobilisations/:id', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => immo.update(req.userId, req.aid, id, req.body)); });
router.post('/compta/immobilisations/:id/sortir', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => immo.dispose(req.userId, req.aid, id)); });
router.delete('/compta/immobilisations/:id', (req, res) => res.status(409).json({ error: 'Un bien ne se supprime pas : sortez-le du registre.', code: 'suppression_interdite' }));
// Stocks (T18) : GET = articles (quantité en milli-unités, valeur en cents), mouvements récents, stockValue / ledgerValue (solde du compte 1200) / gap ; POST = ajouter un article { name, unit? } ; PATCH /:id = renommer ;
// POST /:id/mouvements { kind: in|out|loss, date, qty, cost? (entrée), entryId? (achat 1200) } ; sortie et perte = écriture « sto » au coût moyen pondéré ; POST /mouvements/:id/annuler ; DELETE refusé (journal immuable).
router.get('/compta/stocks', (req, res) => handle(res, () => stocks.list(req.userId, req.aid)));
router.post('/compta/stocks', (req, res) => handle(res, () => stocks.add(req.userId, req.aid, req.body)));
router.post('/compta/stocks/mouvements/:id/annuler', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => stocks.cancelMove(req.userId, req.aid, id)); });
router.patch('/compta/stocks/:id', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => stocks.update(req.userId, req.aid, id, req.body)); });
router.post('/compta/stocks/:id/mouvements', (req, res) => { const id = idOf(req); if (!id) return bad(res, 'Identifiant invalide.'); handle(res, () => stocks.move(req.userId, req.aid, id, req.body)); });
router.delete('/compta/stocks/:id', (req, res) => res.status(409).json({ error: 'Un article ne se supprime pas : le journal est immuable.', code: 'suppression_interdite' }));
router.put('/compta/months/:month/lock', (req, res) => {
  if (!c.isMonth(req.params.month)) return bad(res, 'Mois invalide (AAAA-MM).');
  if (!req.body || typeof req.body.locked !== 'boolean') return bad(res, 'Indiquez verrouillé ou non.');
  handle(res, () => c.setLock(req.userId, req.aid, req.params.month, req.body.locked));
});

router.sendReceipt = sendReceipt; // réutilisé par compta-factures.js (pièce jointe d'un document : mêmes en-têtes de lecture sûrs)
module.exports = router;
