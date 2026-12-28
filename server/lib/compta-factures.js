// Comptabilité, lot 7 « Facturation aux clients » (23 déc. 2026) : fiches clients, factures (PDF imprimable), suivi des paiements, soumissions.
// Logique pure + SQL ; les routes (server/routes/compta-factures.js) valident l'entrée. Tout est filtré par (userId, activityId), montants en cents entiers.
// Règles : numéro continu par activité et par année (F-AAAA-001 / S-AAAA-001), attribué à l'ÉMISSION, jamais réutilisé (une facture annulée garde son numéro) ;
// une facture émise ne se modifie plus (correction = annulation + nouvelle facture) ; l'émission inscrit la vente au journal (D 1100 / C 4000, 2200, 2210) avec le
// même moteur de taxes et les mêmes verrous de mois que compta.js ; une soumission ne touche jamais le journal. Aucun numéro ni texte légal inventé : le PDF ne
// porte que les mentions saisies par l'utilisateur. Aucun envoi à un tiers (la relance est un texte à copier). Tables : ON DELETE CASCADE vers users (Loi 25).
const db = require('../db');
const c = require('./compta');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_biz (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  tpsNo TEXT NOT NULL DEFAULT '',
  tvqNo TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (userId, activityId)
);
CREATE TABLE IF NOT EXISTS compta_clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  taxNo TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_clients_user ON compta_clients(userId, activityId);
CREATE TABLE IF NOT EXISTS compta_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  clientId INTEGER NOT NULL,
  number TEXT,
  year INTEGER,
  seq INTEGER,
  status TEXT NOT NULL,
  date TEXT NOT NULL,
  dueDate TEXT NOT NULL,
  taxMode TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  entryId INTEGER,
  sourceId INTEGER,
  invoiceId INTEGER,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_docs_user ON compta_docs(userId, activityId, kind);
CREATE UNIQUE INDEX IF NOT EXISTS idx_compta_docs_seq ON compta_docs(userId, activityId, kind, year, seq) WHERE seq IS NOT NULL;
CREATE TABLE IF NOT EXISTS compta_doc_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  docId INTEGER NOT NULL REFERENCES compta_docs(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  description TEXT NOT NULL,
  qtyMilli INTEGER NOT NULL,
  unitCents INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_doc_lines_doc ON compta_doc_lines(docId);
CREATE TABLE IF NOT EXISTS compta_credit_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  invoiceId INTEGER NOT NULL REFERENCES compta_docs(id) ON DELETE CASCADE,
  number TEXT NOT NULL,
  year INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  date TEXT NOT NULL,
  taxMode TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  tps INTEGER NOT NULL,
  tvq INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL,
  entryId INTEGER,
  createdAt TEXT NOT NULL,
  UNIQUE (activityId, number)
);
CREATE INDEX IF NOT EXISTS idx_compta_credit_notes_inv ON compta_credit_notes(userId, activityId, invoiceId);
CREATE TABLE IF NOT EXISTS compta_credit_note_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creditId INTEGER NOT NULL REFERENCES compta_credit_notes(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  invLine INTEGER,
  description TEXT NOT NULL,
  qtyMilli INTEGER NOT NULL,
  unitCents INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_credit_note_lines_cn ON compta_credit_note_lines(creditId);
`);

// T17 (28 déc. 2026, plusieurs devises) : devise d'origine et taux (micro-unités) d'un document ; NULL = dollars canadiens. Migration additive et idempotente (logique : compta-devises.js).
const docCols = db.prepare('PRAGMA table_info(compta_docs)').all().map((x) => x.name);
if (!docCols.includes('currency')) db.exec('ALTER TABLE compta_docs ADD COLUMN currency TEXT');
if (!docCols.includes('rateMicro')) db.exec('ALTER TABLE compta_docs ADD COLUMN rateMicro INTEGER');
const fx = require('./compta-devises');

const fail = c.fail;
const MAX_LINES = 50;
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// ----- Mentions de l'activité (nom, adresse, n° TPS / TVQ saisis par l'utilisateur ; rien n'est prérempli) -----
function getBiz(userId, aid) {
  const r = db.prepare('SELECT name, address, email, tpsNo, tvqNo FROM compta_biz WHERE userId = ? AND activityId = ?').get(userId, aid);
  return r ? { name: r.name, address: r.address, email: r.email, tpsNo: r.tpsNo, tvqNo: r.tvqNo } : { name: '', address: '', email: '', tpsNo: '', tvqNo: '' };
}
function setBiz(userId, aid, b) {
  db.prepare(`INSERT INTO compta_biz (userId, activityId, name, address, email, tpsNo, tvqNo) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(userId, activityId) DO UPDATE SET name = excluded.name, address = excluded.address, email = excluded.email, tpsNo = excluded.tpsNo, tvqNo = excluded.tvqNo`)
    .run(userId, aid, b.name, b.address, b.email, b.tpsNo, b.tvqNo);
  return getBiz(userId, aid);
}

// ----- Clients -----
const clientView = (r) => ({ id: r.id, name: r.name, address: r.address, email: r.email, taxNo: r.taxNo, archived: r.archived === 1, docs: db.prepare('SELECT COUNT(*) AS n FROM compta_docs WHERE userId = ? AND activityId = ? AND clientId = ?').get(r.userId, r.activityId, r.id).n });
function loadClient(userId, aid, id) {
  const r = db.prepare('SELECT * FROM compta_clients WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
  if (!r) fail(404, 'Client introuvable.');
  return r;
}
function listClients(userId, aid) { return db.prepare('SELECT * FROM compta_clients WHERE userId = ? AND activityId = ? ORDER BY archived, name COLLATE NOCASE, id').all(userId, aid).map(clientView); }
function createClient(userId, aid, b) {
  const r = db.prepare('INSERT INTO compta_clients (userId, activityId, name, address, email, taxNo, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, aid, b.name, b.address, b.email, b.taxNo, new Date().toISOString());
  return clientView(loadClient(userId, aid, Number(r.lastInsertRowid)));
}
function updateClient(userId, aid, id, b) {
  loadClient(userId, aid, id);
  db.prepare('UPDATE compta_clients SET name = ?, address = ?, email = ?, taxNo = ?, archived = ? WHERE id = ? AND userId = ? AND activityId = ?').run(b.name, b.address, b.email, b.taxNo, b.archived ? 1 : 0, id, userId, aid);
  return clientView(loadClient(userId, aid, id));
}
function deleteClient(userId, aid, id) {
  const r = loadClient(userId, aid, id);
  if (clientView(r).docs > 0) fail(409, 'Ce client a des factures ou des soumissions : archivez-le plutôt que de le supprimer.', 'client_utilise');
  db.prepare('DELETE FROM compta_clients WHERE id = ? AND userId = ? AND activityId = ?').run(id, userId, aid);
  return { ok: true };
}

// ----- Documents (facture « inv » et soumission « quo ») -----
const lineTotal = (qtyMilli, unit) => Math.floor((qtyMilli * unit * 2 + 1000) / 2000); // demi vers le haut, en entiers
// T09 : notes de crédit ACTIVES (non annulées) d'une facture : total TTC cumulé et nombre. Sans note : { total: 0, count: 0 } (aucune sortie ne change).
const creditSum = (userId, aid, invoiceId) => db.prepare('SELECT COALESCE(SUM(total), 0) AS total, COUNT(*) AS count FROM compta_credit_notes WHERE userId = ? AND activityId = ? AND invoiceId = ? AND status = ?').get(userId, aid, invoiceId, 'emise');
c.setCreditHook((userId, aid, entryId) => db.prepare('SELECT COALESCE(SUM(n.total), 0) AS t FROM compta_credit_notes n JOIN compta_docs d ON d.id = n.invoiceId WHERE d.entryId = ? AND n.userId = ? AND n.activityId = ? AND n.status = ?').get(entryId, userId, aid, 'emise').t);
// T15 : pièce jointe du document (compta-docfiles.js) : le champ `attachment` ({ fileName, mimeType, size }) n'existe que s'il y a un fichier, donc aucune sortie ne change sans pièce jointe.
let attachHook = () => null;
const setAttachHook = (fn) => { attachHook = fn; };
function docView(d, detail) {
  const cl = db.prepare('SELECT name FROM compta_clients WHERE id = ? AND userId = ? AND activityId = ?').get(d.clientId, d.userId, d.activityId);
  const lines = db.prepare('SELECT description, qtyMilli, unitCents FROM compta_doc_lines WHERE docId = ? ORDER BY pos').all(d.id)
    .map((l) => ({ description: l.description, qty: l.qtyMilli / 1000, unit: l.unitCents, total: lineTotal(l.qtyMilli, l.unitCents) }));
  const subF = lines.reduce((s, l) => s + l.total, 0), subtotal = d.currency ? fx.toCad(subF, d.rateMicro) : subF, t = c.taxes(subtotal, d.taxMode); // T17 : en devise, les lignes sont en devise étrangère ; sous-total et total sont convertis en CAD
  let status = d.status, paidOn = null, extras = null;
  if (d.kind === 'inv' && d.status === 'emise') {
    const cr = creditSum(d.userId, d.activityId, d.id); // T09 : le dû = total moins les notes de crédit actives
    const st = c.payState(d.userId, d.activityId, d.entryId, t.total - cr.total);
    if (cr.total > 0 && cr.total >= t.total && !st.payments.length) status = 'creditee'; // entièrement créditée : plus rien n'est dû
    else if (st.settled) { status = 'payee'; paidOn = st.lastDate; }
    else status = d.dueDate < c.today() ? 'retard' : st.paid > 0 ? 'partielle' : 'recevoir'; // T08 : le retard porte sur le solde (échéance passée et solde > 0, même partiellement payée)
    if (c.wantsExtras(st, detail) || cr.total > 0) { extras = c.payExtras(st); if (cr.total > 0) { extras.credited = cr.total; extras.creditNotes = cr.count; } }
  } else if (d.kind === 'quo' && d.status === 'envoyee' && d.dueDate < c.today()) status = 'expiree';
  const out = { id: d.id, kind: d.kind, number: d.number, status, stored: d.status, clientId: d.clientId, clientName: cl ? cl.name : '', date: d.date, dueDate: d.dueDate, taxMode: d.taxMode, notes: d.notes,
    lines, subtotal, tps: t.tps, tvq: t.tvq, total: t.total, paidOn, entryId: d.entryId, sourceId: d.sourceId, invoiceId: d.invoiceId, recurrente: d.recurrenteId != null };
  if (d.currency) { // T17 : devise d'origine, taux, montants étrangers (lignes, sous-total et total) et, pour une facture émise, solde étranger
    out.currency = d.currency; out.rateMicro = d.rateMicro; out.foreign = { subtotal: subF, total: subF };
    if (d.kind === 'inv' && d.status === 'emise' && d.entryId) out.foreignBalance = Math.max(0, subF - fx.foreignPaid(d.userId, d.activityId, d.entryId));
  }
  const att = attachHook(d);
  if (att) out.attachment = att;
  return extras ? Object.assign(out, extras) : out; // paidAmount, balance, payments : seulement avec un paiement partiel ou plusieurs paiements (ou en détail)
}
function loadDoc(userId, aid, id, kind) {
  const d = db.prepare('SELECT * FROM compta_docs WHERE id = ? AND userId = ? AND activityId = ? AND kind = ?').get(id, userId, aid, kind);
  if (!d) fail(404, kind === 'inv' ? 'Facture introuvable.' : 'Soumission introuvable.');
  return d;
}
function listDocs(userId, aid, kind) {
  return db.prepare('SELECT * FROM compta_docs WHERE userId = ? AND activityId = ? AND kind = ? ORDER BY date DESC, id DESC').all(userId, aid, kind).map((d) => docView(d));
}
function writeLines(docId, lines) {
  db.prepare('DELETE FROM compta_doc_lines WHERE docId = ?').run(docId);
  const ins = db.prepare('INSERT INTO compta_doc_lines (docId, pos, description, qtyMilli, unitCents) VALUES (?, ?, ?, ?, ?)');
  lines.forEach((l, i) => ins.run(docId, i, l.description, l.qtyMilli, l.unitCents));
}
// Le total d'un document doit rester > 0 et sous le plafond d'une saisie (mêmes limites que le journal).
function checkTotal(lines, taxMode, rate) { // rate : { currency, rateMicro } d'un document en devise, ou null (CAD)
  let sub = lines.reduce((s, l) => s + lineTotal(l.qtyMilli, l.unitCents), 0);
  if (sub <= 0) fail(400, 'Le total doit être supérieur à 0.');
  if (rate) { if (sub > c.MAX_CENTS) fail(400, 'Ce montant est trop élevé.'); fx.assertNoTax(taxMode); sub = fx.toCad(sub, rate.rateMicro); }
  if (c.taxes(sub, taxMode).total > c.MAX_CENTS) fail(400, 'Ce montant est trop élevé.');
}
// b : { clientId, date, dueDate, taxMode, notes, lines:[{ description, qtyMilli, unitCents }] } déjà validé par la route.
function createDoc(userId, aid, kind, b, extra) { return c.tx(() => insertDoc(userId, aid, kind, b, extra)); }
function insertDoc(userId, aid, kind, b, extra) {
  const cl = loadClient(userId, aid, b.clientId);
  if (cl.archived === 1) fail(409, 'Ce client est archivé.', 'client_archive');
  checkTotal(b.lines, b.taxMode, b.fx);
  {
    const r = db.prepare('INSERT INTO compta_docs (userId, activityId, kind, clientId, status, date, dueDate, taxMode, notes, sourceId, createdAt, currency, rateMicro) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(userId, aid, kind, b.clientId, kind === 'inv' ? 'brouillon' : 'envoyee', b.date, b.dueDate, b.taxMode, b.notes, (extra && extra.sourceId) || null, new Date().toISOString(), b.fx ? b.fx.currency : null, b.fx ? b.fx.rateMicro : null);
    const id = Number(r.lastInsertRowid);
    writeLines(id, b.lines);
    if (kind === 'quo') assignNumber(userId, aid, id, 'quo', 'S');
    return docView(loadDoc(userId, aid, id, kind));
  }
}
function assignNumber(userId, aid, id, kind, prefix) {
  const d = db.prepare('SELECT date FROM compta_docs WHERE id = ?').get(id), year = Number(d.date.slice(0, 4));
  const m = db.prepare('SELECT MAX(seq) AS m FROM compta_docs WHERE userId = ? AND activityId = ? AND kind = ? AND year = ?').get(userId, aid, kind, year).m || 0;
  const seq = m + 1, number = prefix + '-' + year + '-' + String(seq).padStart(3, '0');
  db.prepare('UPDATE compta_docs SET year = ?, seq = ?, number = ? WHERE id = ?').run(year, seq, number, id);
  return number;
}
function updateInvoice(userId, aid, id, b) {
  const d = loadDoc(userId, aid, id, 'inv');
  if (d.status !== 'brouillon') fail(409, 'Une facture émise ne se modifie plus : annulez-la et créez-en une nouvelle.', 'facture_emise');
  const cl = loadClient(userId, aid, b.clientId);
  if (cl.archived === 1) fail(409, 'Ce client est archivé.', 'client_archive');
  checkTotal(b.lines, b.taxMode, b.fx);
  return c.tx(() => {
    db.prepare('UPDATE compta_docs SET clientId = ?, date = ?, dueDate = ?, taxMode = ?, notes = ?, currency = ?, rateMicro = ? WHERE id = ?').run(b.clientId, b.date, b.dueDate, b.taxMode, b.notes, b.fx ? b.fx.currency : null, b.fx ? b.fx.rateMicro : null, id);
    writeLines(id, b.lines);
    return docView(loadDoc(userId, aid, id, 'inv'));
  });
}
// Modification d'une soumission (24 déc. 2026) : seulement tant qu'elle est « envoyée » (ni acceptée, ni refusée, ni transformée en facture). Même validation que la création ; le numéro
// est conservé ; les taxes sont recalculées par docView ; aucune écriture au journal (une soumission n'en a pas).
function updateQuote(userId, aid, id, b) {
  const d = loadDoc(userId, aid, id, 'quo');
  if (d.invoiceId) fail(409, 'Cette soumission est déjà transformée en facture : elle ne se modifie plus.', 'soumission_facturee');
  if (d.status !== 'envoyee') fail(409, 'Seule une soumission envoyée se modifie (elle est ' + (d.status === 'acceptee' ? 'acceptée' : 'refusée') + ').', 'soumission_figee');
  const cl = loadClient(userId, aid, b.clientId);
  if (cl.archived === 1 && cl.id !== d.clientId) fail(409, 'Ce client est archivé.', 'client_archive');
  checkTotal(b.lines, b.taxMode, b.fx);
  return c.tx(() => {
    db.prepare('UPDATE compta_docs SET clientId = ?, date = ?, dueDate = ?, taxMode = ?, notes = ?, currency = ?, rateMicro = ? WHERE id = ?').run(b.clientId, b.date, b.dueDate, b.taxMode, b.notes, b.fx ? b.fx.currency : null, b.fx ? b.fx.rateMicro : null, id);
    writeLines(id, b.lines);
    return docView(loadDoc(userId, aid, id, 'quo'));
  });
}
function deleteDraft(userId, aid, id) {
  const d = loadDoc(userId, aid, id, 'inv');
  if (d.status !== 'brouillon') fail(409, 'Seul un brouillon se supprime : une facture émise garde son numéro (annulez-la).', 'facture_emise');
  c.tx(() => {
    db.prepare('UPDATE compta_docs SET invoiceId = NULL WHERE invoiceId = ? AND userId = ? AND activityId = ?').run(id, userId, aid); // la soumission d'origine peut être transformée de nouveau
    db.prepare('DELETE FROM compta_docs WHERE id = ?').run(id);
  });
  return { ok: true };
}

// Émission : numéro + vente au journal, dans une seule transaction (un refus, comme un mois verrouillé, ne laisse ni numéro ni écriture).
function issue(userId, aid, id) {
  const d = loadDoc(userId, aid, id, 'inv');
  if (d.status !== 'brouillon') fail(409, 'Cette facture est déjà émise.', 'facture_emise');
  c.assertOpen(userId, aid, d.date);
  return c.tx(() => {
    const v = docView(d), cl = loadClient(userId, aid, d.clientId);
    if (v.total <= 0) fail(400, 'Le total doit être supérieur à 0.');
    const number = assignNumber(userId, aid, id, 'inv', 'F');
    const entryId = c.insertEntry(userId, aid, { date: d.date, label: 'Facture ' + number + ' — ' + cl.name, source: 'saisie', type: 'vte', supplier: cl.name, taxMode: d.taxMode },
      [{ account: '1100', debit: v.total, credit: 0 }, { account: '4000', debit: 0, credit: v.subtotal }, { account: '2200', debit: 0, credit: v.tps }, { account: '2210', debit: 0, credit: v.tvq }]);
    if (d.currency) fx.tag(entryId, d.currency, d.rateMicro, v.foreign.total); // T17 : la vente reste écrite en CAD ; devise, taux et montant étranger sont conservés sur l'écriture
    db.prepare('UPDATE compta_docs SET status = ?, entryId = ? WHERE id = ?').run('emise', entryId, id);
    return docView(loadDoc(userId, aid, id, 'inv'));
  });
}
// Paiement : écriture liée D 1010 / C 1100 (même mécanisme que le paiement d'un achat : type « pay », linkId = la vente).
// T08 : `amount` facultatif (cents) = paiement partiel ; absent = le solde restant. Plusieurs paiements, jamais au-delà du total (taxes comprises) : sinon 400 « depassement ».
function markPaid(userId, aid, id, date, amount, rate) {
  const d = loadDoc(userId, aid, id, 'inv');
  if (d.status !== 'emise') fail(409, d.status === 'annulee' ? 'Cette facture est annulée.' : 'Émettez la facture avant de l’encaisser.');
  const v0 = docView(d), st = c.payState(userId, aid, d.entryId, v0.total - (v0.credited || 0)); // T09 : le dû tient compte des notes de crédit
  if (v0.status === 'creditee') fail(409, 'Cette facture est entièrement créditée : il n’y a rien à encaisser.');
  if (st.settled) fail(409, 'Cette facture est déjà payée.');
  if (date < d.date) fail(400, 'La date de paiement ne peut pas précéder la facture.');
  c.assertOpen(userId, aid, date);
  const rateMicro = rate === undefined || rate === null || rate === '' ? undefined : fx.parseRate(rate); // T17 : taux du jour du paiement d'une facture en devise
  if (rateMicro === null) fail(400, fx.BAD_RATE);
  if (!d.currency && rateMicro !== undefined) fail(400, 'Cette facture est en dollars canadiens : aucun taux de change à indiquer.');
  if (d.currency) {
    if (rateMicro === undefined) fail(400, 'Indiquez le taux de change du jour du paiement (dollars canadiens pour 1 ' + d.currency + ').');
    return c.tx(() => { fx.pay(userId, aid, c.loadEntry(userId, aid, d.entryId), v0.total, date, amount, rateMicro, 'Paiement — Facture ' + d.number); return docView(loadDoc(userId, aid, id, 'inv'), true); });
  }
  return c.tx(() => {
    const amt = c.payAmount(st, amount);
    c.insertEntry(userId, aid, { date, label: 'Paiement — Facture ' + d.number, source: 'saisie', type: 'pay', supplier: v0.clientName, linkId: d.entryId },
      [{ account: '1010', debit: amt, credit: 0 }, { account: '1100', debit: 0, credit: amt }]);
    return docView(loadDoc(userId, aid, id, 'inv'), true);
  });
}
// Annulation : écriture inverse de la vente (et du paiement s'il existe) ; la facture garde son numéro et passe à « annulée ».
function cancelInvoice(userId, aid, id) {
  const d = loadDoc(userId, aid, id, 'inv');
  if (d.status === 'annulee') fail(409, 'Cette facture est déjà annulée.');
  if (d.status === 'brouillon') fail(409, 'Un brouillon se supprime ; l’annulation concerne une facture émise.');
  if (creditSum(userId, aid, id).count > 0) fail(409, 'Cette facture a des notes de crédit actives : annulez d’abord ces notes.', 'notes_actives'); // T09
  return c.tx(() => {
    c.activePayments(userId, aid, d.entryId).forEach((p) => c.cancelOne(userId, aid, c.loadEntry(userId, aid, p.id))); // tous les paiements actifs (T08)
    c.cancelOne(userId, aid, c.loadEntry(userId, aid, d.entryId));
    db.prepare('UPDATE compta_docs SET status = ? WHERE id = ?').run('annulee', id);
    require('./compta-temps').release(id); // T12 : les heures du chrono facturées par cette facture redeviennent proposables (une note de crédit n'en libère aucune)
    return docView(loadDoc(userId, aid, id, 'inv'));
  });
}

// Rapport du jour (24 déc. 2026) : ventes et factures d'UNE journée, tout calculé ici (cents). Émises = factures émises datées ce jour (brouillons et annulées exclus) ; paiements = écritures
// de paiement actives datées ce jour ; à recevoir = factures émises au plus tard ce jour, non payées à la fin du jour ; en retard = parmi elles, échéance avant ce jour. Jamais une date future.
function dayReport(userId, aid, date) {
  if (date > c.today()) fail(400, 'Le rapport ne peut pas porter sur un jour à venir.');
  // T08 : paiements = CHAQUE paiement actif daté ce jour (montant du paiement) ; à recevoir = SOLDE de chaque facture à la fin du jour (total moins les paiements datés au plus tard ce jour) ; en retard = soldes des factures échues avant ce jour.
  const docs = db.prepare('SELECT * FROM compta_docs WHERE userId = ? AND activityId = ? AND kind = ? AND status = ? AND date <= ? ORDER BY date, id').all(userId, aid, 'inv', 'emise', date).map((d) => {
    const v = docView(d), pays = c.activePayments(userId, aid, d.entryId);
    const settledBy = pays.filter((p) => p.date <= date).reduce((s, p) => s + p.amount, 0)
      + db.prepare('SELECT COALESCE(SUM(total), 0) AS t FROM compta_credit_notes WHERE userId = ? AND activityId = ? AND invoiceId = ? AND status = ? AND date <= ?').get(userId, aid, d.id, 'emise', date).t; // T09 : notes de crédit datées au plus tard ce jour
    return { id: d.id, number: d.number, clientName: v.clientName, total: v.total, date: d.date, dueDate: d.dueDate, pays, balance: Math.max(0, v.total - settledBy) };
  });
  const row = (d, extra) => Object.assign({ id: d.id, number: d.number, clientName: d.clientName, total: d.total }, extra);
  const issued = docs.filter((d) => d.date === date).map((d) => row(d));
  const paid = []; docs.forEach((d) => d.pays.filter((p) => p.date === date).forEach((p) => paid.push(row(d, { total: p.amount }))));
  const open = docs.filter((d) => d.balance > 0), sumB = (l) => l.reduce((s, d) => s + d.balance, 0), sum = (l) => l.reduce((s, d) => s + d.total, 0);
  return { date, today: c.today(), issued: { count: issued.length, total: sum(issued), items: issued }, payments: { count: paid.length, total: sum(paid), items: paid },
    receivable: sumB(open), overdue: sumB(open.filter((d) => d.dueDate < date)) };
}

// ----- Soumissions -----
function setQuoteStatus(userId, aid, id, status) {
  const d = loadDoc(userId, aid, id, 'quo');
  if (d.invoiceId) fail(409, 'Cette soumission est déjà transformée en facture.', 'soumission_facturee');
  db.prepare('UPDATE compta_docs SET status = ? WHERE id = ?').run(status, id);
  return docView(loadDoc(userId, aid, id, 'quo'));
}
// « Transformer en facture » : copie client, taxes et lignes dans un brouillon (aucun numéro, aucune écriture) ; la soumission passe à « Acceptée ».
function quoteToInvoice(userId, aid, id) {
  const d = loadDoc(userId, aid, id, 'quo'), v = docView(d);
  if (d.invoiceId) fail(409, 'Cette soumission est déjà transformée en facture.', 'soumission_facturee');
  if (v.status === 'refusee' || v.status === 'expiree') fail(409, v.status === 'refusee' ? 'Cette soumission est refusée.' : 'Cette soumission est expirée : créez-en une nouvelle.', 'soumission_inactive');
  return c.tx(() => {
    const date = c.today();
    const inv = insertDoc(userId, aid, 'inv', { clientId: d.clientId, date, dueDate: addDays(date, 30), taxMode: d.taxMode, notes: d.notes,
      fx: d.currency ? { currency: d.currency, rateMicro: d.rateMicro } : null, // T17 : la devise et le taux de la soumission passent au brouillon (le taux se corrige tant que la facture est un brouillon)
      lines: v.lines.map((l) => ({ description: l.description, qtyMilli: Math.round(l.qty * 1000), unitCents: l.unit })) }, { sourceId: id });
    db.prepare('UPDATE compta_docs SET status = ?, invoiceId = ? WHERE id = ?').run('acceptee', inv.id, id);
    return { invoice: inv, quote: docView(loadDoc(userId, aid, id, 'quo')) };
  });
}

// ----- Relance : texte prêt à copier (aucun envoi) -----
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const dateFr = (iso) => Number(iso.slice(8)) + (iso.slice(8) === '01' ? 'er' : '') + ' ' + MOIS[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(0, 4);
const money = (cents) => (cents < 0 ? '−' : '') + (Math.abs(cents) / 100).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $';
function reminder(userId, aid, id, signoff) { // signoff : signature à mettre en fin (courriel) ; sans lui, le nom des mentions (texte à copier)
  const d = loadDoc(userId, aid, id, 'inv'), v = docView(d), biz = getBiz(userId, aid);
  if (v.status !== 'recevoir' && v.status !== 'retard' && v.status !== 'partielle') fail(409, 'Cette facture n’est pas à recevoir.');
  const late = v.status === 'retard' || (v.status === 'partielle' && v.dueDate < c.today()), due = v.balance === undefined ? v.total : v.balance; // T08 : le montant dû est le solde restant
  const dueTxt = v.currency ? fx.fmt(v.foreignBalance, v.currency) : money(due); // T17 : une facture en devise est relancée dans sa devise
  const text = 'Bonjour ' + v.clientName + ',\n\n'
    + (late ? 'Sauf erreur de notre part, la facture ' : 'Un petit rappel : la facture ') + v.number + ' du ' + dateFr(v.date) + ', au montant de ' + dueTxt + (v.balance === undefined ? '' : ' (solde restant)') + ', '
    + (late ? 'est échue depuis le ' + dateFr(v.dueDate) + ' et n’a pas encore été réglée.' : 'arrive à échéance le ' + dateFr(v.dueDate) + '.') + '\n\n'
    + 'Pourriez-vous nous confirmer la date de paiement ? Si le paiement est déjà parti, merci de ne pas tenir compte de ce message.\n\n'
    + 'Cordialement,' + (signoff === undefined ? (biz.name ? '\n' + biz.name : '') : (signoff ? '\n' + signoff : ''));
  return { text };
}

// ----- Page imprimable (facture ou soumission) : HTML sobre, sans script ni ressource externe, comme l'export de compta.js (« Imprimer > Enregistrer en PDF ») -----
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const nl = (s) => esc(s).replace(/\n/g, '<br>');
function printPage(userId, aid, id, kind) {
  const d = loadDoc(userId, aid, id, kind), v = docView(d), biz = getBiz(userId, aid), cl = loadClient(userId, aid, d.clientId);
  const isInv = kind === 'inv', title = (isInv ? 'Facture' : 'Soumission') + (v.number ? ' ' + v.number : ' (brouillon)');
  const stamp = isInv ? { brouillon: 'Brouillon', recevoir: '', retard: '', partielle: '', payee: 'Payée le ' + (v.paidOn ? dateFr(v.paidOn) : ''), creditee: 'Créditée', annulee: 'Annulée' }[v.status]
    : { envoyee: '', acceptee: 'Acceptée', refusee: 'Refusée', expiree: 'Expirée' }[v.status];
  const mny = v.currency ? (x) => fx.fmt(x, v.currency) : money; // T17 : lignes, sous-total et total d'un document en devise sont affichés dans cette devise, suivis de l'équivalent en CAD au taux du document
  const row = (l, a, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td colspan="3">' + esc(l) + '</td><td class="n">' + mny(a) + '</td></tr>';
  const tpsL = 'TPS' + (biz.tpsNo ? ' (n° ' + biz.tpsNo + ')' : ''), tvqL = 'TVQ' + (biz.tvqNo ? ' (n° ' + biz.tvqNo + ')' : '');
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title>'
    + '<style>body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:24px auto;max-width:760px;padding:0 16px}h1{font-size:22px;margin:0}p{margin:2px 0}.mut{color:#444}.top{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;margin-bottom:24px}'
    + 'table{width:100%;border-collapse:collapse;margin-top:16px}td,th{padding:6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{font-size:12px;color:#444}.n{text-align:right;white-space:nowrap}.t td{font-weight:700;border-bottom:2px solid #111}'
    + '.s{display:inline-block;border:2px solid #111;padding:2px 10px;margin-top:8px;font-weight:700}@media print{body{margin:0}.noprint{display:none}}</style></head><body>'
    + '<p class="noprint mut">Pour enregistrer en PDF : Imprimer, puis « Enregistrer en PDF ».</p>'
    + '<div class="top"><div><h1>' + esc(title) + '</h1>' + (stamp ? '<p class="s">' + esc(stamp) + '</p>' : '')
    + '<p class="mut">Date : ' + esc(dateFr(v.date)) + '</p><p class="mut">' + (isInv ? 'Échéance : ' : 'Valide jusqu’au : ') + esc(dateFr(v.dueDate)) + '</p></div>'
    + '<div>' + (biz.name ? '<p><b>' + esc(biz.name) + '</b></p>' : '') + (biz.address ? '<p>' + nl(biz.address) + '</p>' : '') + (biz.email ? '<p>' + esc(biz.email) + '</p>' : '') + '</div></div>'
    + '<p class="mut">' + (isInv ? 'Facturé à' : 'Préparée pour') + '</p><p><b>' + esc(cl.name) + '</b></p>' + (cl.address ? '<p>' + nl(cl.address) + '</p>' : '') + (cl.email ? '<p>' + esc(cl.email) + '</p>' : '') + (cl.taxNo ? '<p>N° de taxes : ' + esc(cl.taxNo) + '</p>' : '')
    + '<table><tr><th>Description</th><th class="n">Qté</th><th class="n">Prix unitaire</th><th class="n">Montant</th></tr>'
    + v.lines.map((l) => '<tr><td>' + esc(l.description) + '</td><td class="n">' + esc(String(l.qty).replace('.', ',')) + '</td><td class="n">' + mny(l.unit) + '</td><td class="n">' + mny(l.total) + '</td></tr>').join('')
    + row('Sous-total', v.currency ? v.foreign.subtotal : v.subtotal) + (v.taxMode === 'tps' || v.taxMode === 'tpstvq' ? row(tpsL, v.tps) : '') + (v.taxMode === 'tpstvq' ? row(tvqL, v.tvq) : '') + row('Total', v.currency ? v.foreign.total : v.total, 't')
    + (v.currency ? '<tr><td colspan="3">' + esc('Équivalent en dollars canadiens (taux ' + fx.rateText(v.rateMicro) + ')') + '</td><td class="n">' + money(v.total) + '</td></tr>' : '') + '</table>'
    + (v.notes ? '<p style="margin-top:16px">' + nl(v.notes) + '</p>' : '') + '</body></html>';
}

module.exports = { getBiz, setBiz, listClients, createClient, updateClient, deleteClient, listDocs, createDoc, updateInvoice, updateQuote, deleteDraft, issue, markPaid, cancelInvoice, dayReport,
  setQuoteStatus, quoteToInvoice, reminder, printPage, loadDoc, docView, insertDoc, lineTotal, dateFr, money, MAX_LINES, creditSum, loadClient, esc, nl, setAttachHook };
