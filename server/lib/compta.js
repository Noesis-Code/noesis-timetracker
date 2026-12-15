// Module « Comptabilité » (entreprise), lot 1 : journal en partie double, saisies d'achats / charges / encaissements, paiement,
// annulation par écriture inverse, verrouillage de mois, résumé et état des résultats. Logique pure + SQL ; les routes
// (server/routes/compta.js) ne font que valider l'entrée et choisir le code HTTP.
// Règles : jamais de suppression ni de modification d'une écriture enregistrée ; montants en cents entiers ; somme des débits =
// somme des crédits imposée ici ; tout est filtré par userId (aucune donnée d'un autre compte). Rien n'est journalisé en clair (Loi 25).
// Chaque ACTIVITÉ activée (activity_members.comptaOn) a SA propre comptabilité : clé de données = (userId, activityId), journal, mois verrouillés
// et chiffres séparés ; éteindre l'interrupteur de l'activité masque le module sans rien effacer.
// Tables créées ici (additif, idempotent) : ON DELETE CASCADE vers users, donc effacées avec le compte. Fiche : docs/fonctionnalites/comptabilite.md
const db = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  label TEXT NOT NULL,
  source TEXT NOT NULL,
  type TEXT NOT NULL,
  supplier TEXT,
  category TEXT,
  taxMode TEXT,
  tpsNo TEXT,
  tvqNo TEXT,
  taxNoMissing INTEGER NOT NULL DEFAULT 0,
  receipt INTEGER NOT NULL DEFAULT 0,
  linkId INTEGER,
  revDate TEXT,
  revBy TEXT,
  revEntryId INTEGER,
  createdAt TEXT NOT NULL,
  author TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_entries_user_date ON compta_entries(userId, activityId, date);
CREATE TABLE IF NOT EXISTS compta_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entryId INTEGER NOT NULL REFERENCES compta_entries(id) ON DELETE CASCADE,
  account TEXT NOT NULL,
  debit INTEGER NOT NULL DEFAULT 0,
  credit INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_compta_lines_entry ON compta_lines(entryId);
CREATE TABLE IF NOT EXISTS compta_lock_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  locked INTEGER NOT NULL,
  at TEXT NOT NULL,
  by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_lock_log_user ON compta_lock_log(userId, activityId, month);
`);

// Plan comptable « Commerce » (comptes utilisés au lot 1).
const ACCOUNTS = {
  '1010': 'Banque', '1020': 'Caisse', '1030': 'Encaissements à rapprocher', '1200': 'Stocks de matières',
  '1300': 'TPS à recouvrer', '1310': 'TVQ à recouvrer', '2100': 'Fournisseurs', '2200': 'TPS à remettre', '2210': 'TVQ à remettre',
  '3000': 'Capital', '4000': 'Ventes', '5000': 'Coût des produits vendus', '5100': 'Pertes et invendus', '5200': 'Écarts de caisse',
  '6100': 'Loyer', '6200': 'Énergie', '6300': 'Assurance', '6400': 'Fournitures',
};
// Catégories permises par type de saisie.
const CATEGORIES = { ach: ['1200', '6400'], chg: ['6100', '6200', '6300'] };
const TAX_MODES = ['detaxe', 'tps', 'tpstvq', 'exonere'];
const MAX_CENTS = 1000000000; // 10 M$ par saisie

// Taxes : TPS 5 %, TVQ 9,975 % sur le montant avant taxes, arrondi au cent (demi vers le haut, en entiers : aucune dérive de virgule flottante).
function taxes(ht, mode) {
  const tps = mode === 'tps' || mode === 'tpstvq' ? Math.floor((ht * 5 * 2 + 100) / 200) : 0;
  const tvq = mode === 'tpstvq' ? Math.floor((ht * 9975 * 2 + 100000) / 200000) : 0;
  return { tps, tvq, total: ht + tps + tvq };
}

const isMonth = (m) => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
function isDate(d) {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(d + 'T00:00:00Z');
  return !isNaN(t) && t.toISOString().slice(0, 10) === d && d >= '2000-01-01' && d <= '2100-12-31';
}
function today() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }

class ComptaError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
const fail = (status, message, code) => { throw new ComptaError(status, message, code); };

function isLocked(userId, aid, month) {
  const r = db.prepare('SELECT locked FROM compta_lock_log WHERE userId = ? AND activityId = ? AND month = ? ORDER BY id DESC LIMIT 1').get(userId, aid, month);
  return !!r && r.locked === 1;
}
function assertOpen(userId, aid, date) {
  if (isLocked(userId, aid, date.slice(0, 7))) fail(409, 'Ce mois est verrouillé : aucune écriture ne peut y être ajoutée.', 'mois_verrouille');
}

// Enregistre une écriture équilibrée ; refuse tout déséquilibre. `lines` = [{ account, debit, credit }] (cents entiers).
function insertEntry(userId, aid, e, lines) {
  const ls = lines.filter((l) => l.debit > 0 || l.credit > 0);
  let d = 0, c = 0;
  for (const l of ls) {
    if (!ACCOUNTS[l.account] || !Number.isInteger(l.debit) || !Number.isInteger(l.credit) || l.debit < 0 || l.credit < 0 || (l.debit > 0 && l.credit > 0)) fail(400, 'Ligne comptable invalide.');
    d += l.debit; c += l.credit;
  }
  if (ls.length < 2 || d !== c || d <= 0) fail(400, 'Écriture déséquilibrée : débits et crédits doivent être égaux.', 'desequilibre');
  const r = db.prepare(`INSERT INTO compta_entries (userId, activityId, date, label, source, type, supplier, category, taxMode, tpsNo, tvqNo, taxNoMissing, receipt, linkId, createdAt, author)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, aid, e.date, e.label, e.source, e.type, e.supplier || null, e.category || null, e.taxMode || null,
    e.tpsNo || null, e.tvqNo || null, e.taxNoMissing ? 1 : 0, e.receipt ? 1 : 0, e.linkId || null, new Date().toISOString(), userId);
  const id = Number(r.lastInsertRowid);
  const ins = db.prepare('INSERT INTO compta_lines (entryId, account, debit, credit) VALUES (?, ?, ?, ?)');
  for (const l of ls) ins.run(id, l.account, l.debit, l.credit);
  return id;
}

function tx(fn) {
  db.exec('BEGIN');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}

function loadEntry(userId, aid, id) {
  const e = db.prepare('SELECT * FROM compta_entries WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
  if (!e) fail(404, 'Écriture introuvable.');
  return e;
}
function linesOf(entryId) { return db.prepare('SELECT account, debit, credit FROM compta_lines WHERE entryId = ? ORDER BY id').all(entryId); }
function activePayment(userId, aid, id) {
  return db.prepare('SELECT * FROM compta_entries WHERE userId = ? AND activityId = ? AND linkId = ? AND type = ? AND source = ? AND revDate IS NULL ORDER BY id DESC LIMIT 1').get(userId, aid, id, 'pay', 'saisie');
}

function view(e) {
  const lines = linesOf(e.id).map((l) => ({ account: l.account, name: ACCOUNTS[l.account], debit: l.debit, credit: l.credit }));
  const total = lines.reduce((s, l) => s + l.credit, 0);
  const out = {
    id: e.id, date: e.date, label: e.label, source: e.source, type: e.type, supplier: e.supplier, category: e.category,
    taxMode: e.taxMode, taxNoMissing: e.taxNoMissing === 1, receipt: e.receipt === 1, linkId: e.linkId,
    cancelled: !!e.revDate, rev: e.revDate ? { date: e.revDate, by: e.revBy, entryId: e.revEntryId } : null, total, lines,
  };
  if (e.type === 'ach' || e.type === 'chg') { const p = activePayment(e.userId, e.activityId, e.id); out.paid = !!p; out.paidOn = p ? p.date : null; out.tpsNo = e.tpsNo; out.tvqNo = e.tvqNo; }
  return out;
}

// ----- Saisies -----
// body validé par la route : { type, date, supplier, category, amount(cents HT), taxMode, tpsNo, tvqNo, paid, receipt } ou { type:'enc', date, card, cash }.
function createEntry(userId, aid, b) {
  assertOpen(userId, aid, b.date);
  return tx(() => {
    if (b.type === 'enc') {
      if (b.card + b.cash <= 0) fail(400, 'Indiquez un montant encaissé.');
      const id = insertEntry(userId, aid, { date: b.date, label: 'Encaissements du jour', source: 'saisie', type: 'enc', receipt: 0 },
        [{ account: '1010', debit: b.card, credit: 0 }, { account: '1020', debit: b.cash, credit: 0 }, { account: '1030', debit: 0, credit: b.card + b.cash }]);
      return view(loadEntry(userId, aid, id));
    }
    const t = taxes(b.amount, b.taxMode);
    const missing = (b.taxMode === 'tps' && !b.tpsNo) || (b.taxMode === 'tpstvq' && (!b.tpsNo || !b.tvqNo));
    const id = insertEntry(userId, aid, {
      date: b.date, label: b.supplier, source: 'saisie', type: b.type, supplier: b.supplier, category: b.category, taxMode: b.taxMode,
      tpsNo: b.tpsNo, tvqNo: b.tvqNo, taxNoMissing: missing, receipt: b.receipt,
    }, [{ account: b.category, debit: b.amount, credit: 0 }, { account: '1300', debit: t.tps, credit: 0 }, { account: '1310', debit: t.tvq, credit: 0 }, { account: '2100', debit: 0, credit: t.total }]);
    if (b.paid) payEntry(userId, aid, id, b.date);
    return view(loadEntry(userId, aid, id));
  });
}

// Paiement d'un achat / d'une charge : écriture liée D 2100 / C 1010.
function payEntry(userId, aid, id, date) {
  const e = loadEntry(userId, aid, id);
  if (e.type !== 'ach' && e.type !== 'chg') fail(400, 'Seul un achat ou une charge se paie.');
  if (e.revDate) fail(409, 'Cette saisie est annulée.');
  if (activePayment(userId, aid, id)) fail(409, 'Cette saisie est déjà payée.');
  assertOpen(userId, aid, date);
  const total = linesOf(id).reduce((s, l) => s + l.credit, 0);
  insertEntry(userId, aid, { date, label: 'Paiement — ' + e.supplier, source: 'saisie', type: 'pay', supplier: e.supplier, linkId: id },
    [{ account: '2100', debit: total, credit: 0 }, { account: '1010', debit: 0, credit: total }]);
}
function pay(userId, aid, id, date) { return tx(() => { payEntry(userId, aid, id, date); return view(loadEntry(userId, aid, id)); }); }

// Annulation : jamais de suppression. Écriture inverse (débits et crédits échangés) datée de la saisie d'origine, ou d'aujourd'hui si
// son mois est verrouillé ; l'original reçoit rev (date, auteur). Un achat payé annule aussi son paiement.
function cancelOne(userId, aid, e) {
  if (e.source !== 'saisie') fail(409, 'Une écriture d\'annulation ne s\'annule pas.');
  if (e.revDate) fail(409, 'Cette saisie est déjà annulée.');
  const date = isLocked(userId, aid, e.date.slice(0, 7)) ? today() : e.date;
  assertOpen(userId, aid, date);
  const inv = linesOf(e.id).map((l) => ({ account: l.account, debit: l.credit, credit: l.debit }));
  const rid = insertEntry(userId, aid, { date, label: 'Annulation — ' + e.label, source: 'annulation', type: e.type, supplier: e.supplier, linkId: e.id }, inv);
  db.prepare('UPDATE compta_entries SET revDate = ?, revBy = ?, revEntryId = ? WHERE id = ? AND userId = ? AND activityId = ?').run(today(), userId, rid, e.id, userId, aid);
}
function cancel(userId, aid, id) {
  return tx(() => {
    const e = loadEntry(userId, aid, id);
    if (e.type === 'ach' || e.type === 'chg') { const p = activePayment(userId, aid, id); if (p) cancelOne(userId, aid, p); }
    cancelOne(userId, aid, e);
    return view(loadEntry(userId, aid, id));
  });
}

// ----- Mois -----
function lockState(userId, aid, month) {
  const history = db.prepare('SELECT locked, at, by FROM compta_lock_log WHERE userId = ? AND activityId = ? AND month = ? ORDER BY id').all(userId, aid, month)
    .map((h) => ({ locked: h.locked === 1, at: h.at, by: h.by }));
  return { month, locked: isLocked(userId, aid, month), history };
}
// Un mois ne se verrouille qu'une fois terminé ; verrouiller / déverrouiller est inscrit à l'historique.
function setLock(userId, aid, month, locked) {
  if (locked && month >= today().slice(0, 7)) fail(409, 'Un mois ne se verrouille qu\'une fois terminé.', 'mois_en_cours');
  if (isLocked(userId, aid, month) === locked) return lockState(userId, aid, month);
  db.prepare('INSERT INTO compta_lock_log (userId, activityId, month, locked, at, by) VALUES (?, ?, ?, ?, ?, ?)').run(userId, aid, month, locked ? 1 : 0, new Date().toISOString(), userId);
  return lockState(userId, aid, month);
}

function journal(userId, aid, month) {
  const rows = db.prepare('SELECT * FROM compta_entries WHERE userId = ? AND activityId = ? AND date >= ? AND date <= ? ORDER BY date, id').all(userId, aid, month + '-01', month + '-31');
  return { month, lock: lockState(userId, aid, month), entries: rows.map(view) };
}

// Solde par compte pour le mois (toutes les écritures, originaux et inverses : une annulation s'annule d'elle-même).
function balances(userId, aid, month) {
  const rows = db.prepare(`SELECT l.account AS account, SUM(l.debit) AS d, SUM(l.credit) AS c FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId
    WHERE e.userId = ? AND e.activityId = ? AND e.date >= ? AND e.date <= ? GROUP BY l.account`).all(userId, aid, month + '-01', month + '-31');
  const m = {};
  rows.forEach((r) => { m[r.account] = { debit: r.d, credit: r.c }; });
  return m;
}
const net = (m, a, side) => { const x = m[a] || { debit: 0, credit: 0 }; return side === 'c' ? x.credit - x.debit : x.debit - x.credit; };

function summary(userId, aid, month) {
  const m = balances(userId, aid, month);
  const sales = net(m, '4000', 'c');
  const expenses = Object.keys(m).filter((a) => a[0] === '5' || a[0] === '6').reduce((s, a) => s + net(m, a, 'd'), 0);
  const taxesDue = net(m, '2200', 'c') + net(m, '2210', 'c') - net(m, '1300', 'd') - net(m, '1310', 'd'); // négatif = à recouvrer
  const entries = db.prepare('SELECT COUNT(*) AS n FROM compta_entries WHERE userId = ? AND activityId = ? AND date >= ? AND date <= ? AND source = ? AND type != ?').get(userId, aid, month + '-01', month + '-31', 'saisie', 'pay').n;
  return { month, sales, expenses, result: sales - expenses, taxesDue, entries, lock: isLocked(userId, aid, month) };
}

function results(userId, aid, month) {
  const m = balances(userId, aid, month);
  const pick = (pre) => Object.keys(ACCOUNTS).filter((a) => a[0] === pre).map((a) => ({ account: a, name: ACCOUNTS[a], amount: pre === '4' ? net(m, a, 'c') : net(m, a, 'd') })).filter((l) => m[l.account]);
  const revenue = pick('4'), cogs = pick('5'), opex = pick('6');
  const sum = (ls) => ls.reduce((s, l) => s + l.amount, 0);
  const sales = sum(revenue), costs = sum(cogs), charges = sum(opex);
  return { month, revenue, cogs, opex, sales, costs, grossMargin: sales - costs, charges, result: sales - costs - charges };
}

// Accès : l'activité doit être celle de l'utilisateur (membre) ET avoir la Comptabilité allumée. Sinon 403 (module éteint pour cette activité).
function activityAllowed(userId, aid) {
  const r = db.prepare('SELECT comptaOn FROM activity_members WHERE userId = ? AND activityId = ?').get(userId, aid);
  return !!r && r.comptaOn === 1;
}

module.exports = { activityAllowed, ACCOUNTS, CATEGORIES, TAX_MODES, MAX_CENTS, ComptaError, taxes, isMonth, isDate, today, createEntry, pay, cancel, setLock, lockState, journal, summary, results };
