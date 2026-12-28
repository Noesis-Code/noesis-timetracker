// Comptabilité T09 « Notes de crédit » (28 déc. 2026) : corriger tout ou partie d'une facture ÉMISE par une note numérotée NC-AAAA-NNN qui inverse la vente et les taxes de la partie corrigée.
// Les tables (compta_credit_notes, compta_credit_note_lines) sont créées dans compta-factures.js, qui calcule aussi le solde de la facture ; ici : émission, annulation, lecture, page imprimable.
// Règles : journal immuable (la note est une NOUVELLE écriture de type « nc » : D 4000 Ventes + D 2200 TPS + D 2210 TVQ / C 1100 Comptes clients ; la facture d'origine n'est jamais modifiée) ;
// numéro continu par activité et par année, attribué à l'ÉMISSION dans la même transaction que l'écriture, jamais réutilisé (une note annulée garde son numéro) ; mode de taxes = celui de la facture,
// taxes recalculées ici sur les lignes de la note ; le total d'une note ne dépasse jamais le total de la facture moins les notes actives (400 depassement_credit) ; solde = total − paiements − notes actives :
// une note qui dépasserait le solde restant est refusée (aucun remboursement ni crédit client reportable n'existe : annulez d'abord un paiement). Dernière note qui complète le sous-total de la facture :
// ses taxes sont le complément exact de celles de la facture (la somme des notes = la facture, au cent près). Aucune mention légale inventée : la page reprend celles saisies par l'utilisateur.
const db = require('../db');
const c = require('./compta');
const f = require('./compta-factures');

const fail = c.fail;
const MAX_LINES = f.MAX_LINES;
const ACTIVE = 'emise';

function loadNote(userId, aid, id) {
  const n = db.prepare('SELECT * FROM compta_credit_notes WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
  if (!n) fail(404, 'Note de crédit introuvable.');
  return n;
}
function view(n, detail) {
  const inv = db.prepare('SELECT number, clientId FROM compta_docs WHERE id = ?').get(n.invoiceId);
  const cl = inv ? db.prepare('SELECT name FROM compta_clients WHERE id = ? AND userId = ? AND activityId = ?').get(inv.clientId, n.userId, n.activityId) : null;
  const out = { id: n.id, number: n.number, invoiceId: n.invoiceId, invoiceNumber: inv ? inv.number : null, clientName: cl ? cl.name : '', date: n.date, taxMode: n.taxMode,
    subtotal: n.subtotal, tps: n.tps, tvq: n.tvq, total: n.total, status: n.status, entryId: n.entryId };
  if (detail) out.lines = db.prepare('SELECT invLine, description, qtyMilli, unitCents FROM compta_credit_note_lines WHERE creditId = ? ORDER BY pos').all(n.id)
    .map((l) => ({ line: l.invLine, description: l.description, qty: l.qtyMilli / 1000, unit: l.unitCents, total: f.lineTotal(l.qtyMilli, l.unitCents) }));
  return out;
}
function list(userId, aid, invoiceId) {
  const rows = invoiceId == null
    ? db.prepare('SELECT * FROM compta_credit_notes WHERE userId = ? AND activityId = ? ORDER BY date DESC, id DESC').all(userId, aid)
    : db.prepare('SELECT * FROM compta_credit_notes WHERE userId = ? AND activityId = ? AND invoiceId = ? ORDER BY date DESC, id DESC').all(userId, aid, invoiceId);
  return rows.map((n) => view(n, true));
}
const get = (userId, aid, id) => view(loadNote(userId, aid, id), true);

// b : { date, all: true } ou { date, lines: [{ line, qtyMilli } | { description, qtyMilli, unitCents }] }, déjà validé par la route.
function create(userId, aid, invoiceId, b) {
  const d = f.loadDoc(userId, aid, invoiceId, 'inv');
  if (d.status === 'brouillon') fail(409, 'Émettez la facture avant de la corriger par une note de crédit.', 'facture_brouillon');
  if (d.status === 'annulee') fail(409, 'Cette facture est annulée : une note de crédit ne s’y applique pas.', 'facture_annulee');
  if (d.currency) fail(409, 'Une facture en devise étrangère ne se corrige pas par une note de crédit : annulez la facture et créez-en une nouvelle.', 'facture_devise'); // T17
  if (b.date < d.date) fail(400, 'La date de la note ne peut pas précéder la facture.');
  c.assertOpen(userId, aid, b.date);
  return c.tx(() => {
    const v = f.docView(d), cl = f.loadClient(userId, aid, d.clientId);
    const invLines = db.prepare('SELECT description, qtyMilli, unitCents FROM compta_doc_lines WHERE docId = ? ORDER BY pos').all(d.id);
    const remaining = invLines.map((l) => l.qtyMilli);
    db.prepare('SELECT l.invLine AS i, SUM(l.qtyMilli) AS q FROM compta_credit_note_lines l JOIN compta_credit_notes n ON n.id = l.creditId WHERE n.invoiceId = ? AND n.status = ? AND l.invLine IS NOT NULL GROUP BY l.invLine')
      .all(d.id, ACTIVE).forEach((r) => { if (remaining[r.i] !== undefined) remaining[r.i] -= r.q; });
    let lines;
    if (b.all) {
      lines = invLines.map((l, i) => ({ invLine: i, description: l.description, qtyMilli: remaining[i], unitCents: l.unitCents })).filter((l) => l.qtyMilli > 0);
      if (!lines.length) fail(409, 'Il ne reste rien à créditer sur cette facture.', 'rien_a_crediter');
    } else {
      const asked = {};
      lines = b.lines.map((l) => {
        if (l.line === undefined) return { invLine: null, description: l.description, qtyMilli: l.qtyMilli, unitCents: l.unitCents };
        if (!invLines[l.line]) fail(400, 'Ligne de facture inconnue.');
        asked[l.line] = (asked[l.line] || 0) + l.qtyMilli;
        if (asked[l.line] > remaining[l.line]) fail(400, 'La quantité à créditer dépasse la quantité restante de « ' + invLines[l.line].description + ' ».', 'depassement_credit');
        return { invLine: l.line, description: invLines[l.line].description, qtyMilli: l.qtyMilli, unitCents: invLines[l.line].unitCents };
      });
    }
    const sub = lines.reduce((s, l) => s + f.lineTotal(l.qtyMilli, l.unitCents), 0);
    if (sub <= 0) fail(400, 'Le total doit être supérieur à 0.');
    const prior = db.prepare('SELECT COALESCE(SUM(subtotal), 0) AS s, COALESCE(SUM(tps), 0) AS p, COALESCE(SUM(tvq), 0) AS q, COALESCE(SUM(total), 0) AS t FROM compta_credit_notes WHERE userId = ? AND activityId = ? AND invoiceId = ? AND status = ?')
      .get(userId, aid, d.id, ACTIVE);
    let t = c.taxes(sub, d.taxMode);
    if (prior.s + sub === v.subtotal) t = { tps: v.tps - prior.p, tvq: v.tvq - prior.q, total: sub + (v.tps - prior.p) + (v.tvq - prior.q) }; // la note complète la facture : taxes = complément exact
    const creditable = v.total - prior.t;
    if (t.tps < 0 || t.tvq < 0 || t.total > creditable) fail(400, 'Le total de la note (' + f.money(Math.max(0, t.total)) + ') dépasse le montant encore créditable de la facture (' + f.money(creditable) + ').', 'depassement_credit');
    if (t.total > c.MAX_CENTS) fail(400, 'Ce montant est trop élevé.');
    const paid = c.activePayments(userId, aid, d.entryId).reduce((s, p) => s + p.amount, 0), balance = Math.max(0, creditable - paid);
    if (t.total > balance) fail(409, 'Le remboursement n’est pas pris en charge : cette note (' + f.money(t.total) + ') dépasse le solde restant de la facture (' + f.money(balance) + '). Annulez d’abord un paiement ou limitez la note au solde restant.', 'remboursement_non_pris_en_charge');
    const year = Number(b.date.slice(0, 4));
    const seq = (db.prepare('SELECT MAX(seq) AS m FROM compta_credit_notes WHERE activityId = ? AND year = ?').get(aid, year).m || 0) + 1, number = 'NC-' + year + '-' + String(seq).padStart(3, '0');
    const entryId = c.insertEntry(userId, aid, { date: b.date, label: 'Note de crédit ' + number + ' — ' + cl.name, source: 'saisie', type: 'nc', supplier: cl.name, taxMode: d.taxMode },
      [{ account: '4000', debit: sub, credit: 0 }, { account: '2200', debit: t.tps, credit: 0 }, { account: '2210', debit: t.tvq, credit: 0 }, { account: '1100', debit: 0, credit: t.total }]);
    const r = db.prepare('INSERT INTO compta_credit_notes (userId, activityId, invoiceId, number, year, seq, date, taxMode, subtotal, tps, tvq, total, status, entryId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(userId, aid, d.id, number, year, seq, b.date, d.taxMode, sub, t.tps, t.tvq, t.total, ACTIVE, entryId, new Date().toISOString());
    const id = Number(r.lastInsertRowid), ins = db.prepare('INSERT INTO compta_credit_note_lines (creditId, pos, invLine, description, qtyMilli, unitCents) VALUES (?, ?, ?, ?, ?, ?)');
    lines.forEach((l, i) => ins.run(id, i, l.invLine, l.description, l.qtyMilli, l.unitCents));
    return get(userId, aid, id);
  });
}

// Annulation : écriture inverse (même comportement que toute annulation : un mois verrouillé date l'inverse d'aujourd'hui) ; la note garde son numéro et passe à « annulée » ; le solde de la facture est restauré.
function cancel(userId, aid, id) {
  const n = loadNote(userId, aid, id);
  if (n.status !== ACTIVE) fail(409, 'Cette note de crédit est déjà annulée.');
  return c.tx(() => {
    c.cancelOne(userId, aid, c.loadEntry(userId, aid, n.entryId));
    db.prepare('UPDATE compta_credit_notes SET status = ? WHERE id = ?').run('annulee', n.id);
    return get(userId, aid, id);
  });
}

// Page imprimable : même gabarit que la facture, titre « Note de crédit » ; seulement les mentions saisies par l'utilisateur.
function printPage(userId, aid, id) {
  const n = view(loadNote(userId, aid, id), true), d = db.prepare('SELECT clientId FROM compta_docs WHERE id = ?').get(n.invoiceId), biz = f.getBiz(userId, aid), cl = f.loadClient(userId, aid, d.clientId);
  const esc = f.esc, nl = f.nl, money = f.money, title = 'Note de crédit ' + n.number;
  const row = (l, a, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td colspan="3">' + esc(l) + '</td><td class="n">' + money(a) + '</td></tr>';
  const tpsL = 'TPS' + (biz.tpsNo ? ' (n° ' + biz.tpsNo + ')' : ''), tvqL = 'TVQ' + (biz.tvqNo ? ' (n° ' + biz.tvqNo + ')' : '');
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title>'
    + '<style>body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:24px auto;max-width:760px;padding:0 16px}h1{font-size:22px;margin:0}p{margin:2px 0}.mut{color:#444}.top{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;margin-bottom:24px}'
    + 'table{width:100%;border-collapse:collapse;margin-top:16px}td,th{padding:6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{font-size:12px;color:#444}.n{text-align:right;white-space:nowrap}.t td{font-weight:700;border-bottom:2px solid #111}'
    + '.s{display:inline-block;border:2px solid #111;padding:2px 10px;margin-top:8px;font-weight:700}@media print{body{margin:0}.noprint{display:none}}</style></head><body>'
    + '<p class="noprint mut">Pour enregistrer en PDF : Imprimer, puis « Enregistrer en PDF ».</p>'
    + '<div class="top"><div><h1>' + esc(title) + '</h1>' + (n.status === 'annulee' ? '<p class="s">Annulée</p>' : '')
    + '<p class="mut">Date : ' + esc(f.dateFr(n.date)) + '</p><p class="mut">Facture d’origine : ' + esc(n.invoiceNumber || '') + '</p></div>'
    + '<div>' + (biz.name ? '<p><b>' + esc(biz.name) + '</b></p>' : '') + (biz.address ? '<p>' + nl(biz.address) + '</p>' : '') + (biz.email ? '<p>' + esc(biz.email) + '</p>' : '') + '</div></div>'
    + '<p class="mut">Crédité à</p><p><b>' + esc(cl.name) + '</b></p>' + (cl.address ? '<p>' + nl(cl.address) + '</p>' : '') + (cl.email ? '<p>' + esc(cl.email) + '</p>' : '') + (cl.taxNo ? '<p>N° de taxes : ' + esc(cl.taxNo) + '</p>' : '')
    + '<table><tr><th>Description</th><th class="n">Qté</th><th class="n">Prix unitaire</th><th class="n">Montant</th></tr>'
    + n.lines.map((l) => '<tr><td>' + esc(l.description) + '</td><td class="n">' + esc(String(l.qty).replace('.', ',')) + '</td><td class="n">' + money(l.unit) + '</td><td class="n">' + money(l.total) + '</td></tr>').join('')
    + row('Sous-total', n.subtotal) + (n.taxMode === 'tps' || n.taxMode === 'tpstvq' ? row(tpsL, n.tps) : '') + (n.taxMode === 'tpstvq' ? row(tvqL, n.tvq) : '') + row('Total crédité', n.total, 't') + '</table></body></html>';
}

module.exports = { create, cancel, list, get, printPage, MAX_LINES };
