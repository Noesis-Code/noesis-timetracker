// Module « Comptabilité » (entreprise), lot 1 : journal en partie double, saisies d'achats / charges / encaissements, paiement,
// annulation par écriture inverse, verrouillage de mois, résumé et état des résultats. Logique pure + SQL ; les routes
// (server/routes/compta.js) ne font que valider l'entrée et choisir le code HTTP.
// Règles : jamais de suppression ni de modification d'une écriture enregistrée ; montants en cents entiers ; somme des débits =
// somme des crédits imposée ici ; tout est filtré par userId (aucune donnée d'un autre compte). Rien n'est journalisé en clair (Loi 25).
// Chaque ACTIVITÉ activée (activity_members.comptaOn) a SA propre comptabilité : clé de données = (userId, activityId), journal, mois verrouillés
// et chiffres séparés ; éteindre l'interrupteur de l'activité masque le module sans rien effacer.
// Tables créées ici (additif, idempotent) : ON DELETE CASCADE vers users, donc effacées avec le compte. Fiche : docs/fonctionnalites/comptabilite.md
const db = require('../db');
const attachments = require('./attachments'); // validation partagée des pièces jointes (data URL, 5 Mo décodés)
const goals = require('./goals'); // grille unique des périodes (premier lundi de janvier, 13 périodes de 28 jours) : jamais réécrite ici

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
CREATE TABLE IF NOT EXISTS compta_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  entryId INTEGER NOT NULL REFERENCES compta_entries(id) ON DELETE CASCADE,
  fileName TEXT NOT NULL,
  mimeType TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  createdAt TEXT NOT NULL
);
`);
// T10 (28 déc. 2026) : PLUSIEURS justificatifs par saisie. L'ancienne table avait pour clé (userId, activityId, entryId) = un fichier par saisie ; sans colonne id, on la recrée (copie sans perte, une transaction,
// idempotente : une base déjà migrée ou neuve n'est pas touchée). Les justificatifs existants gardent leur contenu et deviennent le premier de leur saisie.
if (!db.prepare('PRAGMA table_info(compta_receipts)').all().some((x) => x.name === 'id')) {
  db.exec('BEGIN');
  try {
    db.exec('DROP TABLE IF EXISTS compta_receipts_new');
    db.exec(`CREATE TABLE compta_receipts_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
      entryId INTEGER NOT NULL REFERENCES compta_entries(id) ON DELETE CASCADE,
      fileName TEXT NOT NULL, mimeType TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, createdAt TEXT NOT NULL)`);
    db.exec('INSERT INTO compta_receipts_new (userId, activityId, entryId, fileName, mimeType, size, data, createdAt) SELECT userId, activityId, entryId, fileName, mimeType, size, data, createdAt FROM compta_receipts ORDER BY entryId');
    db.exec('DROP TABLE compta_receipts');
    db.exec('ALTER TABLE compta_receipts_new RENAME TO compta_receipts');
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}
db.exec('CREATE INDEX IF NOT EXISTS idx_compta_receipts_entry ON compta_receipts(userId, activityId, entryId)');
// 24 déc. 2026 (Factures à payer, vue « Achats » de Facturation) : échéance (dueDate, facultative : sans échéance, l'échéance est la date) et n° de facture du fournisseur (supplierRef, 40 caractères) d'un achat. Migration additive et idempotente.
const entryCols = db.prepare('PRAGMA table_info(compta_entries)').all().map((x) => x.name);
if (!entryCols.includes('dueDate')) db.exec('ALTER TABLE compta_entries ADD COLUMN dueDate TEXT');
if (!entryCols.includes('supplierRef')) db.exec('ALTER TABLE compta_entries ADD COLUMN supplierRef TEXT');
// T17 (28 déc. 2026, plusieurs devises) : devise d'origine (code), taux en micro-unités (entier) et montant étranger (cents) d'une écriture en devise étrangère ; NULL pour toute écriture en CAD. Migration additive et idempotente. Logique : compta-devises.js.
if (!entryCols.includes('currency')) db.exec('ALTER TABLE compta_entries ADD COLUMN currency TEXT');
if (!entryCols.includes('rateMicro')) db.exec('ALTER TABLE compta_entries ADD COLUMN rateMicro INTEGER');
if (!entryCols.includes('foreignCents')) db.exec('ALTER TABLE compta_entries ADD COLUMN foreignCents INTEGER');

// T02 (27 déc. 2026) : plan comptable modifiable PAR ACTIVITÉ. Une ligne = un compte personnalisé (numéro hors du plan par défaut) OU le nom / l'état masqué d'un compte par défaut non protégé
// (6100, 6200, 6300). Jamais de suppression : on masque. Le journal reste immuable (aucune écriture modifiée). Migration additive et idempotente, ON DELETE CASCADE (Loi 25).
db.exec(`
CREATE TABLE IF NOT EXISTS compta_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  number TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('actif', 'passif', 'capitaux', 'revenu', 'charge')),
  hidden INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  UNIQUE (activityId, number)
);
CREATE INDEX IF NOT EXISTS idx_compta_accounts_user ON compta_accounts(userId, activityId);
`);

// Plan comptable « Commerce » (comptes utilisés au lot 1).
const ACCOUNTS = {
  '1010': 'Banque', '1020': 'Caisse', '1030': 'Encaissements à rapprocher', '1100': 'Comptes clients', '1200': 'Stocks de matières',
  '1300': 'TPS à recouvrer', '1310': 'TVQ à recouvrer', '2100': 'Fournisseurs', '2200': 'TPS à remettre', '2210': 'TVQ à remettre',
  '3000': 'Capital', '3200': 'Bénéfices non répartis', '4000': 'Ventes', '5000': 'Coût des produits vendus', '5100': 'Pertes et invendus', '5200': 'Écarts de caisse',
  '6100': 'Loyer', '6200': 'Énergie', '6300': 'Assurance', '6400': 'Fournitures',
  '2300': 'Avances d’actionnaire', '3100': 'Prélèvements du propriétaire', '3500': 'Dividendes déclarés', '6500': 'Salaires', // lot 8 : versements à soi (compta-versements.js)
  '1500': 'Immobilisations', '1590': 'Amortissement cumulé', '6900': 'Dotation à l’amortissement', // T16 : registre des biens et amortissement linéaire (compta-immo.js) ; 1590 = compte de contrepartie, à solde créditeur
  '4900': 'Gain de change', '6950': 'Perte de change', // T17 : écart entre le taux d'un document en devise et celui de son paiement (compta-devises.js)
};
// Catégories permises par type de saisie (plan par défaut ; le plan d'une activité les étend : categoriesOf).
const CATEGORIES = { ach: ['1200', '6400', '1500'], chg: ['6100', '6200', '6300'] };
// Comptes protégés (T02) : référencés en dur par le moteur (saisies, paiements, taxes, factures, versements, soumissions, budget, saisie rapide) ; ni masqués, ni renommés, ni renumérotés.
// Le NOM est protégé aussi : les écrans, exports et libellés de journal les affichent tels quels. Seuls 6100, 6200 et 6300 (simples catégories de charge) restent renommables et masquables.
//   1010 1020 1030 (saisies, encaissements) · 1100 (factures) · 1200 (achats) · 1300 1310 2200 2210 (taxes) · 2100 (fournisseurs) · 2300 3100 3500 6500 (versements à soi) · 3000 (capital)
//   3200 (report du résultat à la clôture d'exercice, T13) · 1500 1590 6900 (immobilisations et amortissement, T16) · 4900 6950 (gain et perte de change, T17) · 4000 (ventes, seuil de rentabilité) · 5000 5100 5200 (coûts) · 6400 (saisie rapide, Discussion)
const PROTECTED = ['1010', '1020', '1030', '1100', '1200', '1300', '1310', '2100', '2200', '2210', '2300', '3000', '3100', '3200', '3500', '4000', '5000', '5100', '5200', '6400', '6500', '1500', '1590', '6900', '4900', '6950'];
const ACCOUNT_TYPES = ['actif', 'passif', 'capitaux', 'revenu', 'charge'];
const TYPE_OF_CLASS = { 1: 'actif', 2: 'passif', 3: 'capitaux', 4: 'revenu', 5: 'charge', 6: 'charge' };
const MAX_CUSTOM_ACCOUNTS = 200;
const NO_HIDDEN = new Set();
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

// Plan effectif d'une activité (relu à chaque appel : une requête indexée) : { names: { numéro: nom } (par défaut + personnalisés + noms renommés, masqués compris), hidden: Set, rows }.
// Sans compte personnalisé, names EST ACCOUNTS : mêmes sorties qu'avant T02, octet pour octet.
function planOf(userId, aid) {
  const rows = db.prepare('SELECT number, name, type, hidden FROM compta_accounts WHERE userId = ? AND activityId = ? ORDER BY number').all(userId, aid);
  if (!rows.length) return { names: ACCOUNTS, hidden: NO_HIDDEN, rows };
  const names = Object.assign({}, ACCOUNTS), hidden = new Set();
  rows.forEach((r) => { names[r.number] = r.name; if (r.hidden === 1) hidden.add(r.number); });
  return { names, hidden, rows };
}
// Catégories de saisie de l'activité : les comptes par défaut non masqués + les comptes personnalisés de produits (4xxx) et de charges (5xxx, 6xxx) non masqués, par numéro.
function categoriesOf(userId, aid) {
  const plan = planOf(userId, aid);
  if (!plan.rows.length) return CATEGORIES;
  const chg = Object.keys(plan.names).filter((a) => !plan.hidden.has(a) && (CATEGORIES.chg.includes(a) || (!ACCOUNTS[a] && /^[56]/.test(a))));
  return { ach: CATEGORIES.ach, chg };
}
function usedAccounts(userId, aid) {
  return new Set(db.prepare('SELECT DISTINCT l.account AS a FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId WHERE e.userId = ? AND e.activityId = ?').all(userId, aid).map((r) => r.a));
}
// Plan à afficher (GET /compta/accounts) : tous les comptes, avec drapeaux protected / hidden / used / custom.
function accountsList(userId, aid) {
  const plan = planOf(userId, aid), used = usedAccounts(userId, aid), cats = categoriesOf(userId, aid);
  const accounts = Object.keys(plan.names).map((n) => ({ number: n, name: plan.names[n], type: TYPE_OF_CLASS[n[0]], protected: PROTECTED.includes(n), hidden: plan.hidden.has(n), used: used.has(n), custom: !ACCOUNTS[n] }));
  const pick = (l) => l.map((n) => ({ number: n, name: plan.names[n] }));
  return { accounts, categories: { ach: pick(cats.ach), chg: pick(cats.chg) } };
}
const cleanName = (v) => (typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 60 && !/[\u0000-\u001f\u007f<>]/.test(v) ? v.trim() : null);
function addAccount(userId, aid, b) {
  const name = cleanName(b.name);
  if (!name) fail(400, 'Le nom du compte doit compter de 1 à 60 caractères, sans caractère de contrôle ni < >.');
  const number = b.number;
  if (typeof number !== 'string' || !/^\d{4}$/.test(number) || number < '1000' || number > '6999') fail(400, 'Le numéro doit avoir 4 chiffres, de 1000 à 6999.');
  const type = TYPE_OF_CLASS[number[0]];
  if (b.type !== undefined && b.type !== null && b.type !== type) fail(400, ACCOUNT_TYPES.includes(b.type) ? 'Le type ne correspond pas au premier chiffre du numéro (1 actif, 2 passif, 3 capitaux, 4 revenu, 5 et 6 charge).' : 'Type invalide.');
  if (ACCOUNTS[number] || db.prepare('SELECT 1 FROM compta_accounts WHERE activityId = ? AND number = ?').get(aid, number)) fail(409, 'Ce numéro de compte est déjà utilisé.', 'numero_pris');
  if (db.prepare('SELECT COUNT(*) AS n FROM compta_accounts WHERE userId = ? AND activityId = ?').get(userId, aid).n >= MAX_CUSTOM_ACCOUNTS) fail(409, 'Limite de ' + MAX_CUSTOM_ACCOUNTS + ' comptes personnalisés atteinte.', 'limite');
  db.prepare('INSERT INTO compta_accounts (userId, activityId, number, name, type, hidden, createdAt) VALUES (?, ?, ?, ?, ?, 0, ?)').run(userId, aid, number, name, type, new Date().toISOString());
  return accountsList(userId, aid);
}
// patch : { name?, hidden? }. Un compte protégé ne se change pas (403) ; le numéro ne change jamais. Aucune écriture du journal n'est touchée.
function updateAccount(userId, aid, number, patch) {
  if (typeof number !== 'string' || !/^\d{4}$/.test(number)) fail(400, 'Numéro de compte invalide.');
  if (PROTECTED.includes(number)) fail(403, 'Ce compte est utilisé par la comptabilité : il ne peut être ni renommé, ni masqué, ni renuméroté.', 'compte_protege');
  if (patch.number !== undefined && patch.number !== number) fail(409, 'Le numéro d’un compte ne change pas : ajoutez un nouveau compte au besoin.', 'numero_fixe');
  const plan = planOf(userId, aid);
  if (!plan.names[number]) fail(404, 'Compte introuvable.');
  const hasName = patch.name !== undefined, hasHidden = patch.hidden !== undefined;
  if (!hasName && !hasHidden) fail(400, 'Indiquez un nouveau nom ou masquer / afficher.');
  const name = hasName ? cleanName(patch.name) : null;
  if (hasName && !name) fail(400, 'Le nom du compte doit compter de 1 à 60 caractères, sans caractère de contrôle ni < >.');
  if (hasHidden && typeof patch.hidden !== 'boolean') fail(400, 'Indiquez masqué ou affiché.');
  const cur = db.prepare('SELECT id, name, hidden FROM compta_accounts WHERE userId = ? AND activityId = ? AND number = ?').get(userId, aid, number);
  if (!cur) { // compte par défaut (non protégé) : la ligne est créée au premier changement
    db.prepare('INSERT INTO compta_accounts (userId, activityId, number, name, type, hidden, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(userId, aid, number, name || ACCOUNTS[number], TYPE_OF_CLASS[number[0]], hasHidden && patch.hidden ? 1 : 0, new Date().toISOString());
  } else db.prepare('UPDATE compta_accounts SET name = ?, hidden = ? WHERE id = ? AND userId = ? AND activityId = ?').run(name || cur.name, hasHidden ? (patch.hidden ? 1 : 0) : cur.hidden, cur.id, userId, aid);
  return accountsList(userId, aid);
}

function isLocked(userId, aid, month) {
  const r = db.prepare('SELECT locked FROM compta_lock_log WHERE userId = ? AND activityId = ? AND month = ? ORDER BY id DESC LIMIT 1').get(userId, aid, month);
  return !!r && r.locked === 1;
}
function assertOpen(userId, aid, date) {
  if (isLocked(userId, aid, date.slice(0, 7))) fail(409, 'Ce mois est verrouillé : aucune écriture ne peut y être ajoutée.', 'mois_verrouille');
}

// Enregistre une écriture équilibrée ; refuse tout déséquilibre. `lines` = [{ account, debit, credit }] (cents entiers).
function insertEntry(userId, aid, e, lines) {
  const ls = lines.filter((l) => l.debit > 0 || l.credit > 0), names = planOf(userId, aid).names;
  let d = 0, c = 0;
  for (const l of ls) {
    if (!names[l.account] || !Number.isInteger(l.debit) || !Number.isInteger(l.credit) || l.debit < 0 || l.credit < 0 || (l.debit > 0 && l.credit > 0)) fail(400, 'Ligne comptable invalide.');
    d += l.debit; c += l.credit;
  }
  if (ls.length < 2 || d !== c || d <= 0) fail(400, 'Écriture déséquilibrée : débits et crédits doivent être égaux.', 'desequilibre');
  const r = db.prepare(`INSERT INTO compta_entries (userId, activityId, date, label, source, type, supplier, category, taxMode, tpsNo, tvqNo, taxNoMissing, receipt, linkId, dueDate, supplierRef, createdAt, author)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, aid, e.date, e.label, e.source, e.type, e.supplier || null, e.category || null, e.taxMode || null,
    e.tpsNo || null, e.tvqNo || null, e.taxNoMissing ? 1 : 0, e.receipt ? 1 : 0, e.linkId || null, e.dueDate || null, e.supplierRef || null, new Date().toISOString(), userId);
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
// T08 (paiements partiels) : TOUS les paiements actifs d'un document (achat, charge ou vente), du plus ancien au plus récent : { id, date, amount } ; le montant d'un paiement = son débit (D 1010 pour une vente, D 2100 pour un achat).
function activePayments(userId, aid, id) {
  return db.prepare('SELECT id, date, currency, rateMicro, foreignCents FROM compta_entries WHERE userId = ? AND activityId = ? AND linkId = ? AND type = ? AND source = ? AND revDate IS NULL ORDER BY date, id').all(userId, aid, id, 'pay', 'saisie')
    .map((p) => p.currency // T17 : un paiement en devise porte, en plus, un écart de change : le montant payé est ce qui SOLDE le document (crédit 1100 d'une vente, débit 2100 d'un achat), jamais le débit total
      ? { id: p.id, date: p.date, amount: db.prepare("SELECT COALESCE(SUM(CASE WHEN account = '1100' THEN credit WHEN account = '2100' THEN debit ELSE 0 END), 0) AS n FROM compta_lines WHERE entryId = ?").get(p.id).n, currency: p.currency, rateMicro: p.rateMicro, foreign: p.foreignCents }
      : { id: p.id, date: p.date, amount: db.prepare('SELECT COALESCE(SUM(debit), 0) AS n FROM compta_lines WHERE entryId = ?').get(p.id).n });
}
// État de paiement d'un document de total `total` (cents, taxes comprises) : paiements actifs, total payé, solde restant (jamais négatif), dernière date de paiement.
function payState(userId, aid, id, total) {
  const payments = activePayments(userId, aid, id), paid = payments.reduce((s, p) => s + p.amount, 0);
  return { payments, paid, balance: Math.max(0, total - paid), settled: payments.length > 0 && paid >= total, lastDate: payments.length ? payments[payments.length - 1].date : null };
}
// Champs ajoutés aux vues SEULEMENT quand le document a un paiement partiel ou plusieurs paiements (ou sur demande : détail), pour que les sorties d'un document payé d'un coup ou non payé restent identiques à avant T08.
const payExtras = (st) => ({ paidAmount: st.paid, balance: st.balance, payments: st.payments.map((p) => (p.currency ? { id: p.id, date: p.date, amount: p.amount, currency: p.currency, rateMicro: p.rateMicro, foreign: p.foreign } : { id: p.id, date: p.date, amount: p.amount })) });
const wantsExtras = (st, detail) => detail || st.payments.length > 1 || (st.payments.length === 1 && st.balance > 0);
const moneyFr = (cents) => (cents / 100).toFixed(2).replace('.', ',') + ' $';
// Montant d'un nouveau paiement : absent = le solde restant (paiement du total, comme avant T08) ; sinon un entier de cents > 0, jamais au-delà du solde (le total payé ne dépasse jamais le dû).
function payAmount(st, amount) {
  if (st.settled) fail(409, 'Cette saisie est déjà payée.');
  if (amount === undefined || amount === null) return st.balance;
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_CENTS) fail(400, 'Montant du paiement invalide : indiquez un montant supérieur à 0.');
  if (amount > st.balance) fail(400, 'Ce paiement dépasse le solde restant (' + moneyFr(st.balance) + ') : le total payé ne peut pas dépasser le montant dû.', 'depassement');
  return amount;
}

// ----- Justificatifs (factures) : jusqu'à 10 fichiers par saisie, conservés tels quels (table compta_receipts), jamais journalisé, jamais envoyé à un tiers -----
// Types acceptés, chacun vérifié contre les premiers octets du fichier (un nom ou un type annoncé ne suffit pas).
const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'];
function signatureOk(mime, b) {
  if (mime === 'image/jpeg') return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === 'image/png') return b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/webp') return b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';
  if (mime === 'application/pdf') return b.length > 5 && b.toString('latin1', 0, 5) === '%PDF-';
  return b.length > 12 && b.toString('latin1', 4, 8) === 'ftyp' && HEIF_BRANDS.includes(b.toString('latin1', 8, 12)); // heic / heif
}
// Valide le corps { dataUrl, fileName, mimeType } : data URL base64, 5 Mo décodés au plus (attachments.js), type permis, signature cohérente.
function parseReceipt(body) {
  const v = attachments.validateAttachmentPayload(body || {});
  if (v.error) fail(400, v.error === 'Fichier vide.' ? 'Le fichier est vide.' : v.error === 'Fichier invalide.' ? 'Fichier invalide.' : 'Ce fichier est trop lourd (5 Mo au plus).', 'justificatif_invalide');
  const m = /^data:([^;,]*)(;[^,]*)?;base64,([A-Za-z0-9+/]+={0,2})$/.exec(v.dataUrl);
  if (!m) fail(400, 'Fichier invalide.', 'justificatif_invalide');
  const mime = String(v.mimeType).toLowerCase().trim(), declared = m[1].toLowerCase();
  if (!RECEIPT_TYPES.includes(mime) || (declared && declared !== mime)) fail(400, 'Ce type de fichier n’est pas accepté : choisissez une photo (JPEG, PNG, WebP, HEIC) ou un PDF.', 'justificatif_type');
  const buf = Buffer.from(m[3], 'base64');
  if (!buf.length) fail(400, 'Le fichier est vide.', 'justificatif_invalide');
  if (!signatureOk(mime, buf)) fail(400, 'Le contenu du fichier ne correspond pas à son type : il n’a pas été enregistré.', 'justificatif_signature');
  const name = String(v.fileName).replace(/[\u0000-\u001f\u007f\\/]/g, ' ').trim().slice(0, 120) || 'facture';
  return { fileName: name, mimeType: mime, data: buf };
}
// T10 : jusqu'à MAX_RECEIPTS justificatifs par saisie (la limite de 5 Mo par fichier et les types ne changent pas). Contenu jamais journalisé.
const MAX_RECEIPTS = 10;
const RECEIPT_COLS = 'id, fileName, mimeType, size, createdAt';
function receiptList(userId, aid, id) {
  return db.prepare('SELECT ' + RECEIPT_COLS + ' FROM compta_receipts WHERE userId = ? AND activityId = ? AND entryId = ? ORDER BY id').all(userId, aid, id);
}
// Seules les saisies d'achat / de charge (source « saisie ») portent des justificatifs. Le verrou d'un mois (celui de la date de la saisie) protège les ÉCRITURES, pas les pièces :
// une facture arrivée en retard peut être AJOUTÉE à une saisie d'un mois verrouillé, mais un justificatif déjà là ne s'y remplace ni ne s'y retire.
// Une saisie annulée garde ses justificatifs (consultables) mais n'en reçoit plus et n'en perd plus.
function receiptTarget(userId, aid, id, replacing) {
  const e = loadEntry(userId, aid, id);
  if (e.source !== 'saisie' || (e.type !== 'ach' && e.type !== 'chg')) fail(400, 'Seul un achat ou une charge porte une facture.');
  if (e.revDate) fail(409, 'Cette saisie est annulée : sa facture reste consultable, mais ne change plus.', 'saisie_annulee');
  if (replacing && isLocked(userId, aid, e.date.slice(0, 7))) fail(409, 'Ce mois est verrouillé : vous pouvez seulement ajouter un justificatif.', 'mois_verrouille');
  return e;
}
function insertReceipt(userId, aid, id, f) {
  if (db.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE userId = ? AND activityId = ? AND entryId = ?').get(userId, aid, id).n >= MAX_RECEIPTS) fail(409, 'Cette saisie porte déjà ' + MAX_RECEIPTS + ' justificatifs : retirez-en un avant d’en ajouter.', 'justificatifs_plafond');
  db.prepare('INSERT INTO compta_receipts (userId, activityId, entryId, fileName, mimeType, size, data, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, aid, id, f.fileName, f.mimeType, f.data.length, f.data, new Date().toISOString());
}
function receiptRow(userId, aid, rid) { // un justificatif par son id, uniquement dans la comptabilité (compte, activité) demandée
  return db.prepare('SELECT id, entryId FROM compta_receipts WHERE id = ? AND userId = ? AND activityId = ?').get(rid, userId, aid) || fail(404, 'Justificatif introuvable.');
}
function updateReceipt(rid, f) {
  db.prepare('UPDATE compta_receipts SET fileName = ?, mimeType = ?, size = ?, data = ?, createdAt = ? WHERE id = ?').run(f.fileName, f.mimeType, f.data.length, f.data, new Date().toISOString(), rid);
}
// Ajout d'UN fichier (autorisé même dans un mois verrouillé).
function addReceipt(userId, aid, id, body) {
  const f = parseReceipt(body);
  return tx(() => { const e = receiptTarget(userId, aid, id, false); insertReceipt(userId, aid, id, f); return view(e); });
}
function listReceipts(userId, aid, id) { loadEntry(userId, aid, id); return receiptList(userId, aid, id); }
function getReceiptById(userId, aid, rid) {
  const r = db.prepare('SELECT fileName, mimeType, size, data FROM compta_receipts WHERE id = ? AND userId = ? AND activityId = ?').get(rid, userId, aid);
  if (!r) fail(404, 'Justificatif introuvable.');
  return r;
}
function replaceReceiptById(userId, aid, rid, body) {
  const f = parseReceipt(body);
  return tx(() => { const r = receiptRow(userId, aid, rid), e = receiptTarget(userId, aid, r.entryId, true); updateReceipt(rid, f); return view(e); });
}
function deleteReceiptById(userId, aid, rid) {
  return tx(() => { const r = receiptRow(userId, aid, rid), e = receiptTarget(userId, aid, r.entryId, true); db.prepare('DELETE FROM compta_receipts WHERE id = ?').run(rid); return view(e); });
}
// Anciennes routes « un fichier par saisie » (même URL, même comportement pour une saisie à un justificatif) : envoi = remplace le premier justificatif (ou l'ajoute s'il n'y en a pas), lecture et retrait = le premier.
function putReceipt(userId, aid, id, body) {
  const f = parseReceipt(body);
  return tx(() => {
    const e = receiptTarget(userId, aid, id, false), first = receiptList(userId, aid, id)[0];
    if (first) { receiptTarget(userId, aid, id, true); updateReceipt(first.id, f); } else insertReceipt(userId, aid, id, f);
    return view(e);
  });
}
function getReceipt(userId, aid, id) {
  loadEntry(userId, aid, id);
  const first = receiptList(userId, aid, id)[0];
  if (!first) fail(404, 'Aucune facture pour cette saisie.');
  return getReceiptById(userId, aid, first.id);
}
function deleteReceipt(userId, aid, id) {
  return tx(() => {
    const e = receiptTarget(userId, aid, id, true), first = receiptList(userId, aid, id)[0];
    if (!first) fail(404, 'Aucune facture pour cette saisie.');
    db.prepare('DELETE FROM compta_receipts WHERE id = ?').run(first.id);
    return view(e);
  });
}

// Statut d'un achat / d'une charge, calculé ici : annulée, payée, en retard (échéance passée, non payée) ou à payer. Sans échéance, l'échéance est la date de la saisie.
function payableStatus(e, st) {
  if (e.revDate) return 'annulee';
  if (st.settled) return 'payee';
  if ((e.dueDate || e.date) < today()) return 'retard'; // le retard porte sur le solde : un achat partiellement payé dont l'échéance est passée est en retard
  return st.paid > 0 ? 'partielle' : 'apayer';
}

// T09 (notes de crédit) : montant des notes de crédit actives liées à une vente (écriture `id`), fourni par compta-factures.js (la table y vit). Sans note : 0, donc aucune sortie ne change.
let creditHook = () => 0;
const setCreditHook = (fn) => { creditHook = fn; };
function view(e, plan, detail) {
  const rcs = receiptList(e.userId, e.activityId, e.id), rc = rcs[0] || null, names = (plan || planOf(e.userId, e.activityId)).names;
  const lines = linesOf(e.id).map((l) => ({ account: l.account, name: names[l.account], debit: l.debit, credit: l.credit }));
  const total = lines.reduce((s, l) => s + l.credit, 0);
  const out = {
    id: e.id, date: e.date, label: e.label, source: e.source, type: e.type, supplier: e.supplier, category: e.category,
    taxMode: e.taxMode, taxNoMissing: e.taxNoMissing === 1, receipt: !!rc, receiptFile: rc ? { fileName: rc.fileName, mimeType: rc.mimeType, size: rc.size } : null, receipts: rcs, linkId: e.linkId,
    cancelled: !!e.revDate, rev: e.revDate ? { date: e.revDate, by: e.revBy, entryId: e.revEntryId } : null, total, lines,
  };
  if (e.type === 'ach' || e.type === 'chg') { const st = payState(e.userId, e.activityId, e.id, total); out.paid = st.settled; out.paidOn = st.settled ? st.lastDate : null; out.tpsNo = e.tpsNo; out.tvqNo = e.tvqNo; out.dueDate = e.dueDate || e.date; out.supplierRef = e.supplierRef || ''; if (detail) out.receiptsLocked = isLocked(e.userId, e.activityId, e.date.slice(0, 7)); out.status = payableStatus(e, st); if (wantsExtras(st, detail)) Object.assign(out, payExtras(st)); }
  if (e.type === 'bdj') { // T11 : montant = total TTC des ventes (ligne 1030), écart de caisse (positif = manque, négatif = excédent)
    out.total = lines.filter((l) => l.account === '1030').reduce((s, l) => s + l.debit, 0);
    const g = lines.filter((l) => l.account === '5200').reduce((s, l) => s + l.debit - l.credit, 0); out.cashGap = e.source === 'annulation' ? -g : g;
  }
  if (e.type === 'vte') { const st = payState(e.userId, e.activityId, e.id, total - creditHook(e.userId, e.activityId, e.id)); out.paid = st.settled; out.paidOn = st.settled ? st.lastDate : null; if (wantsExtras(st, detail)) Object.assign(out, payExtras(st)); } // vente d'une facture client (compta-factures.js)
  if (e.currency) Object.assign(out, require('./compta-devises').viewFields(e)); // T17 : devise d'origine, taux, montant étranger (seulement pour une écriture en devise)
  if (e.type === 'ver' && e.source === 'saisie') out.versement = require('./capitale-versements').statusOf(e.userId, e.id); // versement à soi : état du revenu lié dans Capitale (provisoire / réparti)
  return out;
}

// Factures à payer (vue « Achats » de Facturation) : les achats saisis (type « ach »), hors annulés, avec échéance, n° du fournisseur, statut et montant total (taxes comprises).
function listAchats(userId, aid) {
  return db.prepare('SELECT * FROM compta_entries WHERE userId = ? AND activityId = ? AND source = ? AND type = ? AND revDate IS NULL ORDER BY date DESC, id DESC').all(userId, aid, 'saisie', 'ach').map((e) => {
    const v = view(e);
    const o = { id: v.id, date: v.date, dueDate: v.dueDate, supplier: v.supplier, supplierRef: v.supplierRef, category: v.category, total: v.total, status: v.status, paid: v.paid, paidOn: v.paidOn, receipt: v.receipt, taxNoMissing: v.taxNoMissing };
    if (v.balance !== undefined) { o.paidAmount = v.paidAmount; o.balance = v.balance; } // T08 : seulement s'il y a un paiement partiel
    return o;
  });
}

// Détail d'un achat (écriture, facture jointe, paiement) : même vue qu'une saisie du journal ; un autre type de saisie, ou un achat annulé, n'est pas une « facture à payer ».
function achat(userId, aid, id) {
  const e = loadEntry(userId, aid, id);
  if (e.source !== 'saisie' || e.type !== 'ach') fail(404, 'Facture à payer introuvable.');
  return view(e, undefined, true);
}

// T08 : détail d'une saisie payable (achat, charge ou vente) avec ses paiements (payments, paidAmount, balance) : lecture seule.
function entryDetail(userId, aid, id) {
  const e = loadEntry(userId, aid, id);
  if (e.source !== 'saisie' || !['ach', 'chg', 'vte'].includes(e.type)) fail(404, 'Saisie introuvable.');
  return view(e, undefined, true);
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
    if (b.type === 'bdj') return createBilanJour(userId, aid, b);
    let amount = b.amount;
    if (b.currency) { const fx = require('./compta-devises'); fx.assertNoTax(b.taxMode); amount = fx.toCad(b.amount, b.rateMicro); } // T17 : b.amount est alors en devise étrangère ; le journal reçoit le montant converti (CAD)
    const t = taxes(amount, b.taxMode);
    const missing = (b.taxMode === 'tps' && !b.tpsNo) || (b.taxMode === 'tpstvq' && (!b.tpsNo || !b.tvqNo));
    const id = insertEntry(userId, aid, {
      date: b.date, label: b.supplier, source: 'saisie', type: b.type, supplier: b.supplier, category: b.category, taxMode: b.taxMode,
      tpsNo: b.tpsNo, tvqNo: b.tvqNo, taxNoMissing: missing, receipt: b.receipt, dueDate: b.dueDate, supplierRef: b.supplierRef,
    }, [{ account: b.category, debit: amount, credit: 0 }, { account: '1300', debit: t.tps, credit: 0 }, { account: '1310', debit: t.tvq, credit: 0 }, { account: '2100', debit: 0, credit: t.total }]);
    if (b.currency) require('./compta-devises').tag(id, b.currency, b.rateMicro, b.amount);
    if (b.paid) payEntry(userId, aid, id, b.date, undefined, b.rateMicro); // T17 : « déjà payée » en devise = payée le jour même au taux du document (aucun écart de change)
    return view(loadEntry(userId, aid, id));
  });
}

// ----- Bilan de fin de journée (T11, 28 déc. 2026) : ventes d'une journée NON facturées, type « bdj » (source « saisie » : annulable par écriture inverse comme toute saisie) -----
// body : { date, sales (cents AVANT taxes, > 0), taxMode, cash, card (cents encaissés, ≥ 0) }. Taxes par taxes() (aucun taux ici). Écart de caisse = TTC − (comptant + carte) : positif = manque (D 5200), négatif = excédent (C 5200).
// UNE écriture : D 1030 TTC / C 4000 ventes / C 2200 TPS / C 2210 TVQ, puis D 1010 carte, D 1020 comptant, D 5200 manque (ou C 5200 excédent) / C 1030 TTC : 1030 se solde à zéro. Une facture passe par 1100 / 4000, un bilan par 1030 / 4000 : aucun double compte.
// Une journée = un bilan actif (409 « bilan_existe ») jusqu'à son annulation. Le coût des produits vendus et les pertes dépendent du stock (T18) : hors périmètre.
function bilanActif(userId, aid, date) {
  return db.prepare('SELECT id FROM compta_entries WHERE userId = ? AND activityId = ? AND type = ? AND source = ? AND date = ? AND revDate IS NULL LIMIT 1').get(userId, aid, 'bdj', 'saisie', date);
}
function createBilanJour(userId, aid, b) {
  const ok = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_CENTS;
  if (!ok(b.sales) || b.sales <= 0) fail(400, 'Les ventes doivent être supérieures à 0.');
  if (!ok(b.cash) || !ok(b.card)) fail(400, 'Montants invalides.');
  if (!TAX_MODES.includes(b.taxMode)) fail(400, 'Taxes invalides.');
  if (b.cash + b.card <= 0) fail(400, 'Indiquez au moins un montant encaissé.');
  const t = taxes(b.sales, b.taxMode), gap = t.total - (b.cash + b.card);
  if (t.total > MAX_CENTS) fail(400, 'Ce montant est trop élevé.');
  if (Math.abs(gap) > t.total) fail(400, 'L’écart de caisse ne peut pas dépasser le total des ventes taxes comprises : vérifiez les montants encaissés.', 'ecart_trop_grand');
  if (bilanActif(userId, aid, b.date)) fail(409, 'Un bilan existe déjà pour cette journée : annulez-le avant d’en saisir un autre.', 'bilan_existe');
  const id = insertEntry(userId, aid, { date: b.date, label: 'Bilan de fin de journée', source: 'saisie', type: 'bdj', taxMode: b.taxMode, receipt: 0 },
    [{ account: '1030', debit: t.total, credit: 0 }, { account: '4000', debit: 0, credit: b.sales }, { account: '2200', debit: 0, credit: t.tps }, { account: '2210', debit: 0, credit: t.tvq },
      { account: '1010', debit: b.card, credit: 0 }, { account: '1020', debit: b.cash, credit: 0 }, { account: '5200', debit: gap > 0 ? gap : 0, credit: gap < 0 ? -gap : 0 }, { account: '1030', debit: 0, credit: t.total }]);
  return view(loadEntry(userId, aid, id));
}

// ----- Écriture manuelle (T03, 27 déc. 2026) : type « man », source « saisie » (donc annulable par écriture inverse comme toute saisie, jamais modifiée ni supprimée) -----
// body : { date, label, lines: [{ account, debit, credit }] } (cents entiers, UN seul côté > 0 par ligne, 2 à 20 lignes). Comptes du plan EFFECTIF de l'activité, non masqués (un compte masqué reste lisible dans les anciennes écritures).
// Tous les comptes sont permis, y compris 1010, 1100, 2100 : une écriture manuelle sur 1100 (clients) ou 2100 (fournisseurs) n'est liée à AUCUNE facture ni achat (elle ne change ni leur statut ni leurs soldes de facture).
const MAN_MAX_LINES = 20;
const manLabel = (v) => (typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 80 && !/[\u0000-\u001f\u007f<>]/.test(v) ? v.trim() : null);
function createManual(userId, aid, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some((k) => !['activityId', 'date', 'label', 'lines'].includes(k))) fail(400, 'Champ inconnu.');
  if (!isDate(b.date)) fail(400, 'Date invalide.');
  const label = manLabel(b.label);
  if (!label) fail(400, 'Le libellé doit compter de 1 à 80 caractères, sans caractère de contrôle ni < >.');
  if (!Array.isArray(b.lines) || b.lines.length < 2 || b.lines.length > MAN_MAX_LINES) fail(400, 'Une écriture compte de 2 à ' + MAN_MAX_LINES + ' lignes.');
  const plan = planOf(userId, aid), lines = [];
  let d = 0, c = 0;
  for (const l of b.lines) {
    if (!l || typeof l !== 'object' || Array.isArray(l) || Object.keys(l).some((k) => !['account', 'debit', 'credit'].includes(k))) fail(400, 'Ligne comptable invalide.');
    const debit = l.debit === undefined ? 0 : l.debit, credit = l.credit === undefined ? 0 : l.credit;
    if (typeof l.account !== 'string' || !plan.names[l.account] || plan.hidden.has(l.account)) fail(400, 'Compte inconnu ou masqué.');
    if (!Number.isInteger(debit) || !Number.isInteger(credit) || debit < 0 || credit < 0 || debit > MAX_CENTS || credit > MAX_CENTS) fail(400, 'Montant invalide.');
    if ((debit > 0) === (credit > 0)) fail(400, 'Chaque ligne porte un montant au débit OU au crédit, supérieur à 0.');
    d += debit; c += credit; lines.push({ account: l.account, debit, credit });
  }
  if (d !== c) fail(400, 'Écriture déséquilibrée : débits et crédits doivent être égaux.', 'desequilibre');
  assertOpen(userId, aid, b.date);
  return tx(() => view(loadEntry(userId, aid, insertEntry(userId, aid, { date: b.date, label, source: 'saisie', type: 'man' }, lines))));
}

// ----- Soldes de départ (T04, 27 déc. 2026) : UNE écriture d'ouverture « Soldes de départ » (type « ouv », source « saisie » : annulable par écriture inverse comme toute saisie, jamais modifiée ni supprimée) -----
// body : { activityId, date, lines: [{ account, amount }] } ; amount = cents entiers > 0 = solde NORMAL du compte (actif, 3100 et 3500 : débit ; passif et autres capitaux : crédit). Un solde anormal (négatif) est REFUSÉ : saisissez une écriture manuelle datée.
// Seuls les comptes de bilan (1xxx, 2xxx, 3xxx) du plan effectif non masqués, hors 3000 (Capital, calculé ici : jamais fourni par le client) et hors comptes de taxes 1300 / 1310 / 2200 / 2210 (un solde de taxes doit entrer dans le rapport TPS/TVQ de la période : écriture manuelle datée dans la période).
// 1100 (clients) et 2100 (fournisseurs) sont permis mais ne sont liés à AUCUNE facture ni achat. Jamais de ligne 4xxx / 5xxx / 6xxx : ventes, charges, résultat, budget, seuil et taxes de période restent identiques (figures(), results() et le budget ne lisent que 4xxx / 5xxx / 6xxx et les taxes).
const OPEN_MAX_LINES = 50, OPEN_TAX = ['1300', '1310', '2200', '2210'], OPEN_DEBIT_EQUITY = ['3100', '3500'];
function openingActive(userId, aid) {
  return db.prepare('SELECT * FROM compta_entries WHERE userId = ? AND activityId = ? AND type = ? AND source = ? AND revDate IS NULL ORDER BY id DESC LIMIT 1').get(userId, aid, 'ouv', 'saisie');
}
function createOpening(userId, aid, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some((k) => !['activityId', 'date', 'lines'].includes(k))) fail(400, 'Champ inconnu.');
  if (!isDate(b.date)) fail(400, 'Date invalide.');
  if (!Array.isArray(b.lines) || b.lines.length < 1 || b.lines.length > OPEN_MAX_LINES) fail(400, 'Indiquez de 1 à ' + OPEN_MAX_LINES + ' soldes.');
  const plan = planOf(userId, aid), seen = new Set(), lines = [];
  let d = 0, c = 0;
  for (const l of b.lines) {
    if (!l || typeof l !== 'object' || Array.isArray(l) || Object.keys(l).some((k) => !['account', 'amount'].includes(k))) fail(400, 'Ligne invalide.');
    if (typeof l.account !== 'string' || !/^\d{4}$/.test(l.account)) fail(400, 'Compte inconnu ou masqué.');
    if (l.account[0] >= '4') fail(400, 'Seuls les comptes de bilan (1xxx, 2xxx, 3xxx) reçoivent un solde de départ : les produits et les charges n’en ont pas.', 'compte_resultat');
    if (l.account === '3000') fail(400, 'Le Capital (3000) est calculé : ne le saisissez pas.', 'capital_calcule');
    if (l.account === '1590') fail(400, 'L’amortissement cumulé est un solde créditeur : saisissez-le par écriture manuelle datée.', 'compte_contrepartie');
    if (OPEN_TAX.includes(l.account)) fail(400, 'Les soldes de taxes se saisissent par écriture manuelle datée dans la période.', 'compte_taxe');
    if (!plan.names[l.account] || plan.hidden.has(l.account)) fail(400, 'Compte inconnu ou masqué.');
    if (seen.has(l.account)) fail(400, 'Un compte ne figure qu’une fois.');
    seen.add(l.account);
    if (!Number.isInteger(l.amount) || l.amount <= 0 || l.amount > MAX_CENTS) fail(400, 'Montant invalide : un nombre de cents entier supérieur à 0 (un solde anormal se saisit par écriture manuelle).');
    const debit = l.account[0] === '1' || OPEN_DEBIT_EQUITY.includes(l.account);
    if (debit) d += l.amount; else c += l.amount;
    lines.push({ account: l.account, debit: debit ? l.amount : 0, credit: debit ? 0 : l.amount });
  }
  assertOpen(userId, aid, b.date);
  if (d !== c) lines.push({ account: '3000', debit: c > d ? c - d : 0, credit: d > c ? d - c : 0 }); // Capital d'équilibre : crédit si les actifs dépassent, débit sinon
  return tx(() => {
    if (openingActive(userId, aid)) fail(409, 'Des soldes de départ existent déjà : annulez-les avant d’en saisir d’autres.', 'ouverture_existe');
    return view(loadEntry(userId, aid, insertEntry(userId, aid, { date: b.date, label: 'Soldes de départ', source: 'saisie', type: 'ouv' }, lines)));
  });
}
function getOpening(userId, aid) { const e = openingActive(userId, aid); return e ? view(e) : null; }

// Paiement d'un achat / d'une charge : écriture liée D 2100 / C 1010.
// T08 : `amount` facultatif (cents) = paiement partiel (acompte) ; absent = le solde restant. Plusieurs paiements possibles, jamais au-delà du total (taxes comprises).
function payEntry(userId, aid, id, date, amount, rateMicro) {
  const e = loadEntry(userId, aid, id);
  if (e.type !== 'ach' && e.type !== 'chg') fail(400, 'Seul un achat ou une charge se paie.');
  if (e.revDate) fail(409, 'Cette saisie est annulée.');
  const total = linesOf(id).reduce((s, l) => s + l.credit, 0);
  if (e.currency || rateMicro !== undefined) { // T17 : achat ou charge en devise étrangère (taux du jour du paiement obligatoire) ; un taux pour une saisie en CAD est refusé
    if (!e.currency) fail(400, 'Cette saisie est en dollars canadiens : aucun taux de change à indiquer.');
    if (rateMicro === undefined) fail(400, 'Indiquez le taux de change du jour du paiement (dollars canadiens pour 1 ' + e.currency + ').');
    assertOpen(userId, aid, date);
    return require('./compta-devises').pay(userId, aid, e, total, date, amount, rateMicro, 'Paiement — ' + e.supplier);
  }
  const amt = payAmount(payState(userId, aid, id, total), amount);
  assertOpen(userId, aid, date);
  insertEntry(userId, aid, { date, label: 'Paiement — ' + e.supplier, source: 'saisie', type: 'pay', supplier: e.supplier, linkId: id },
    [{ account: '2100', debit: amt, credit: 0 }, { account: '1010', debit: 0, credit: amt }]);
}
function pay(userId, aid, id, date, amount, rate) {
  let rateMicro; // T17 : taux du jour du paiement (texte ou nombre) -> micro-unités
  if (rate !== undefined && rate !== null && rate !== '') { const fx = require('./compta-devises'); rateMicro = fx.parseRate(rate); if (rateMicro === null) fail(400, fx.BAD_RATE); }
  return tx(() => { payEntry(userId, aid, id, date, amount, rateMicro); return view(loadEntry(userId, aid, id), undefined, true); }); }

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
    if (e.type === 'clo') fail(409, 'Une écriture de clôture ne s’annule que par la réouverture de l’exercice.', 'ecriture_cloture');
    if (e.type === 'vte') fail(409, 'Cette vente vient d’une facture : annulez la facture dans Facturation.', 'vente_facture');
    if (e.type === 'nc') fail(409, 'Cette écriture vient d’une note de crédit : annulez la note dans Facturation.', 'note_credit');
    if (e.type === 'sto') require('./compta-stocks').onCancel(e.id); // T18 : quantité et valeur de l'article rétablies
    if (e.type === 'amo') require('./compta-immo').onCancel(e.id); // T16 : le mois de la dotation redevient passable
    if (e.type === 'ver') require('./capitale-versements').onCancel(userId, e.id); // annule aussi le revenu provisoire lié (refusé s'il est déjà réparti)
    if (e.type === 'ach' || e.type === 'chg') activePayments(userId, aid, id).forEach((p) => cancelOne(userId, aid, loadEntry(userId, aid, p.id))); // tous les paiements actifs (T08)
    cancelOne(userId, aid, e);
    return view(loadEntry(userId, aid, id));
  });
}
// T08 : annulation d'UN paiement précis (id de l'écriture « pay »), par écriture inverse (mêmes gardes que toute annulation : mois verrouillé = inverse datée d'aujourd'hui). Le document redevient « partiellement payé » ou « à payer » d'après ses paiements actifs restants.
// Renvoie la vue détaillée du document lié (achat, charge ou vente).
function cancelPayment(userId, aid, id) {
  return tx(() => {
    const p = loadEntry(userId, aid, id);
    if (p.type !== 'pay' || p.source !== 'saisie' || !p.linkId) fail(404, 'Paiement introuvable.');
    const doc = loadEntry(userId, aid, p.linkId);
    if (!['ach', 'chg', 'vte'].includes(doc.type)) fail(404, 'Paiement introuvable.');
    if (p.revDate) fail(409, 'Ce paiement est déjà annulé.');
    if (doc.revDate) fail(409, 'Ce document est annulé : ses paiements l’ont été aussi.');
    cancelOne(userId, aid, p);
    return view(loadEntry(userId, aid, doc.id), undefined, true);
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

// ----- Plages de dates (Outils, 17 déc. 2026) : jour, semaine, période (28 jours, grille de goals.js), mois, année civile -----
const PERIOD_DAYS = 28; // même valeur que goals.js
const GRANS = ['day', 'week', 'period', 'month', 'year'];
function rangeOf(gran, ref) {
  let from, to, n = null;
  if (gran === 'day') { from = ref; to = ref; }
  else if (gran === 'week') { from = goals.mostRecentMonday(ref); to = goals.addDays(from, 6); }
  else if (gran === 'period') {
    let y = Number(ref.slice(0, 4));
    if (ref >= goals.yearAnchor(y + 1)) y += 1; else if (ref < goals.yearAnchor(y)) y -= 1;
    const a = goals.yearAnchor(y), i = Math.min(12, Math.floor(goals.daysBetween(a, ref) / PERIOD_DAYS));
    from = goals.addDays(a, i * PERIOD_DAYS); n = i + 1;
    to = i === 12 ? goals.addDays(goals.yearAnchor(y + 1), -1) : goals.addDays(from, PERIOD_DAYS - 1); // la période 13 prend les jours restants avant la prochaine ancre : aucun jour sans période
  } else if (gran === 'month') {
    from = ref.slice(0, 7) + '-01';
    to = ref.slice(0, 7) + '-' + String(new Date(Date.UTC(Number(ref.slice(0, 4)), Number(ref.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0');
  } else { from = ref.slice(0, 4) + '-01-01'; to = ref.slice(0, 4) + '-12-31'; }
  return { gran, from, to, n };
}
// Plage précédente de même nature : celle qui précède immédiatement (même grille) ; une plage libre se compare à la précédente de même longueur.
function prevRange(r) {
  if (GRANS.includes(r.gran)) return rangeOf(r.gran, goals.addDays(r.from, -1));
  const len = goals.daysBetween(r.from, r.to) + 1, to = goals.addDays(r.from, -1);
  return { gran: 'custom', from: goals.addDays(to, -(len - 1)), to, n: null };
}
// Une chaîne AAAA-MM reste acceptée partout (appels existants) : c'est le mois entier.
const rng = (x) => (typeof x === 'string' ? rangeOf('month', x + '-01') : x);

function entriesIn(userId, aid, r) {
  const plan = planOf(userId, aid);
  return db.prepare('SELECT * FROM compta_entries WHERE userId = ? AND activityId = ? AND date >= ? AND date <= ? ORDER BY date, id').all(userId, aid, r.from, r.to).map((e) => view(e, plan));
}
function journal(userId, aid, x) {
  const r = rng(x), month = r.from.slice(0, 7);
  return { month, range: r, lock: lockState(userId, aid, month), entries: entriesIn(userId, aid, r) };
}

// Solde par compte pour la plage (toutes les écritures, originaux et inverses : une annulation s'annule d'elle-même).
// T13 : les écritures de clôture d'exercice (type « clo ») sont EXCLUES par défaut : tous les chiffres périodiques (ventes, charges, résultats, budget) restent ceux de l'exercice ; seul le bilan (withClo = true) les inclut, car il lit des soldes cumulés.
function balances(userId, aid, r, withClo) {
  const rows = db.prepare(`SELECT l.account AS account, SUM(l.debit) AS d, SUM(l.credit) AS c FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId
    WHERE e.userId = ? AND e.activityId = ? AND e.date >= ? AND e.date <= ?` + (withClo ? '' : " AND e.type <> 'clo'") + ' GROUP BY l.account').all(userId, aid, r.from, r.to);
  const m = {};
  rows.forEach((x) => { m[x.account] = { debit: x.d, credit: x.c }; });
  return m;
}
const net = (m, a, side) => { const x = m[a] || { debit: 0, credit: 0 }; return side === 'c' ? x.credit - x.debit : x.debit - x.credit; };

// Taxes d'une plage (T01) : perçues = 2200 / 2210 (crédit moins débit), récupérables = 1300 / 1310 (débit moins crédit), net = perçues − récupérables (positif = à remettre, négatif = à recouvrer).
// Source unique, aussi utilisée par figures() (taxesDue) : mêmes soldes que le journal, une annulation neutralisée par son écriture inverse.
function taxFigures(m) {
  const one = (p, rc) => { const collected = net(m, p, 'c'), recoverable = net(m, rc, 'd'); return { collected, recoverable, net: collected - recoverable }; };
  const tps = one('2200', '1300'), tvq = one('2210', '1310');
  return { tps, tvq, total: { collected: tps.collected + tvq.collected, recoverable: tps.recoverable + tvq.recoverable, net: tps.net + tvq.net } };
}
function taxReport(userId, aid, x) {
  const r = rng(x), t = taxFigures(balances(userId, aid, r));
  t.entries = db.prepare(`SELECT COUNT(DISTINCT e.id) AS n FROM compta_entries e JOIN compta_lines l ON l.entryId = e.id
    WHERE e.userId = ? AND e.activityId = ? AND e.date >= ? AND e.date <= ? AND l.account IN ('2200', '2210', '1300', '1310')`).get(userId, aid, r.from, r.to).n;
  t.range = r;
  return t;
}

function figures(userId, aid, r) {
  const m = balances(userId, aid, r);
  const sales = Object.keys(m).filter((a) => a[0] === '4').reduce((s, a) => s + net(m, a, 'c'), 0); // 4000 et, le cas échéant, les produits personnalisés (T02)
  const expenses = Object.keys(m).filter((a) => a[0] === '5' || a[0] === '6').reduce((s, a) => s + net(m, a, 'd'), 0);
  const taxesDue = taxFigures(m).total.net; // négatif = à recouvrer
  const entries = db.prepare('SELECT COUNT(*) AS n FROM compta_entries WHERE userId = ? AND activityId = ? AND date >= ? AND date <= ? AND source = ? AND type NOT IN (?, ?)').get(userId, aid, r.from, r.to, 'saisie', 'pay', 'ouv').n; // les soldes de départ (T04) ne comptent pas comme une saisie
  const month = r.from.slice(0, 7);
  return { month, range: r, sales, expenses, result: sales - expenses, taxesDue, entries, lock: month === r.to.slice(0, 7) && isLocked(userId, aid, month) };
}
// compare = true : ajoute `prev`, les mêmes chiffres pour la plage précédente de même nature.
function summary(userId, aid, x, compare) {
  const r = rng(x), out = figures(userId, aid, r);
  if (compare) out.prev = figures(userId, aid, prevRange(r));
  return out;
}

function results(userId, aid, x) {
  const r = rng(x), m = balances(userId, aid, r), names = planOf(userId, aid).names;
  const pick = (pre) => Object.keys(names).filter((a) => a[0] === pre).map((a) => ({ account: a, name: names[a], amount: pre === '4' ? net(m, a, 'c') : net(m, a, 'd') })).filter((l) => m[l.account]);
  const revenue = pick('4'), cogs = pick('5'), opex = pick('6');
  const sum = (ls) => ls.reduce((s, l) => s + l.amount, 0);
  const sales = sum(revenue), costs = sum(cogs), charges = sum(opex);
  return { month: r.from.slice(0, 7), range: r, revenue, cogs, opex, sales, costs, grossMargin: sales - costs, charges, result: sales - costs - charges };
}

// ----- Bilan comptable (T05, 27 déc. 2026) : actif, passif et capitaux propres AU `date` inclus, lus dans le journal (même source de soldes que figures() / taxFigures : balances(), une annulation est neutralisée par son écriture inverse) -----
// Actif = comptes 1xxx (débit − crédit) ; passif = 2xxx (crédit − débit) ; capitaux = 3xxx (crédit − débit : 3100 Prélèvements et 3500 Dividendes, à sens inverse, ressortent en NÉGATIF, donc en déduction)
// + une ligne « Résultat cumulé » = produits 4xxx − charges 5xxx / 6xxx de TOUTES les écritures dont la date ≤ date (depuis le début de l'activité, années confondues : après une clôture d'exercice (T13) l'écriture « clo » a soldé les produits et charges de l'année et reporté le résultat à 3200 : le résultat cumulé ne garde que les années non closes).
// Seuls les comptes au solde non nul figurent (masqués compris) ; un solde anormal garde son signe. Date : toute date valide (2000 à 2100), future comprise (elle montre alors le journal déjà daté jusque-là). equilibre = actif − (passif + capitaux) : 0 si le journal est équilibré.
function balanceSheet(userId, aid, date) {
  if (!isDate(date)) fail(400, 'Date invalide (AAAA-MM-JJ).');
  const m = balances(userId, aid, { from: '0000-01-01', to: date }, true), names = planOf(userId, aid).names;
  const section = (pre, side, extra) => {
    const lines = Object.keys(m).filter((a) => a[0] === pre && net(m, a, side) !== 0).sort().map((a) => ({ account: a, name: names[a] || a, amount: net(m, a, side) }));
    if (extra && extra.amount !== 0) lines.push(extra);
    return { lines, total: lines.reduce((s, l) => s + l.amount, 0) };
  };
  const result = Object.keys(m).filter((a) => a[0] === '4').reduce((s, a) => s + net(m, a, 'c'), 0) - Object.keys(m).filter((a) => a[0] === '5' || a[0] === '6').reduce((s, a) => s + net(m, a, 'd'), 0);
  const actif = section('1', 'd'), passif = section('2', 'c'), capitaux = section('3', 'c', { account: '', name: 'Résultat cumulé', amount: result });
  const out = { date, actif, passif, capitaux, equilibre: actif.total - (passif.total + capitaux.total) };
  // T16 : valeur nette des immobilisations = 1500 − 1590 (cents), SEULEMENT s'il y a un solde sur l'un des deux comptes (sinon le champ est absent : sorties inchangées). Information : le total de l'actif reste la somme des comptes.
  const cost = net(m, '1500', 'd'), amortCumul = net(m, '1590', 'c');
  if (cost !== 0 || amortCumul !== 0) out.immobilisations = { cost, amortCumul, net: cost - amortCumul };
  return out;
}

// ----- Saisie rapide : « 42,50 Tim Hortons » ou « Tim Hortons 42,50 » (le premier nombre est le montant) -----
// Le modèle n'accepte pas de brouillon : la saisie est créée complète avec les valeurs les plus sûres (date du jour, achat de « Fournitures » 6400,
// montant avant taxes, TPS + TVQ, À payer, sans facture, n° de taxe absents : la saisie est marquée « n° de taxe absent » et se corrige en l'annulant puis en la ressaisissant).
function parseQuick(textIn) {
  const t = String(textIn == null ? '' : textIn).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /(^|[^\p{L}\p{N}.,-])(\d+(?:[.,]\d{1,2})?)(?![\p{L}\p{N}]|[.,]\d|-\p{L})/u.exec(t);
  if (!m) fail(400, 'Indiquez le montant et le fournisseur, par exemple « 42,50 Tim Hortons ».', 'saisie_rapide');
  const amount = Math.round(parseFloat(m[2].replace(',', '.')) * 100);
  const start = m.index + m[1].length, rest = (t.slice(0, start) + ' ' + t.slice(start + m[2].length)).replace(/\$|\bCAD\b/gi, ' ');
  const supplier = rest.replace(/\s+/g, ' ').replace(/^[\s·\-–—:;,|]+|[\s·\-–—:;,|]+$/g, '').trim();
  if (!supplier) fail(400, 'Indiquez aussi le fournisseur, par exemple « 42,50 Tim Hortons ».', 'saisie_rapide');
  if (supplier.length > 80) fail(400, 'Le nom du fournisseur est trop long (80 caractères au plus).', 'saisie_rapide');
  if (!amount || amount <= 0) fail(400, 'Le montant doit être supérieur à 0.', 'saisie_rapide');
  if (amount > MAX_CENTS) fail(400, 'Ce montant est trop élevé.', 'saisie_rapide');
  return { amount, supplier };
}
function quickEntry(userId, aid, textIn) {
  const q = parseQuick(textIn);
  return createEntry(userId, aid, { type: 'ach', date: today(), supplier: q.supplier, category: '6400', amount: q.amount, taxMode: 'tpstvq', tpsNo: '', tvqNo: '', paid: false, receipt: false });
}

// ----- Exports (CSV, Journal, page imprimable) : générés ici, jamais envoyés à un tiers, rien n'est journalisé -----
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+,\d{2}$/.test(s)) s = "'" + s; // jamais interprété comme une formule par le tableur (sauf un montant négatif au format dec(), qui doit rester un nombre)
  return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const dec = (c) => { const a = Math.abs(c); return (c < 0 ? '-' : '') + Math.floor(a / 100) + ',' + String(a % 100).padStart(2, '0'); }; // 1234,56 : virgule décimale, sans espace ni symbole
const csv = (rows) => '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
const TYPE_FR = { ach: 'Achat', chg: 'Charge', enc: 'Encaissement', pay: 'Paiement', vte: 'Vente', ver: 'Versement à soi', man: 'Écriture manuelle', ouv: 'Soldes de départ', nc: 'Note de crédit', bdj: 'Bilan de fin de journée', clo: 'Clôture d’exercice', amo: 'Amortissement', sto: 'Stock' };
function sumOf(e, a, side) { return e.lines.filter((l) => l.account === a).reduce((s, l) => s + l[side], 0); }

function saisiesRows(userId, aid, r) {
  const names = planOf(userId, aid).names;
  const rows = [['Date', 'Type', 'Libellé', 'Fournisseur', 'Compte', 'Montant avant taxes', 'TPS', 'TVQ', 'Total', 'Paiement', 'Facture', 'Statut']];
  entriesIn(userId, aid, r).filter((e) => e.type !== 'pay' && e.type !== 'clo').forEach((e) => {
    const sgn = e.source === 'annulation' ? -1 : 1, inv = e.type === 'ach' || e.type === 'chg';
    const side = sgn > 0 ? 'debit' : 'credit', tot = e.type === 'bdj' ? sgn * e.total : sgn > 0 ? e.total : -e.lines.reduce((s, l) => s + l.debit, 0);
    const cat = e.category || ((e.lines.find((l) => !['1300', '1310', '2100', '1010', '1020', '1030'].includes(l.account)) || {}).account), ht = inv ? sgn * sumOf(e, cat, side) : null; // une annulation n'a pas de catégorie propre : on la lit sur la ligne de charge inversée
    rows.push([e.date, TYPE_FR[e.type] || e.type, e.label, e.supplier || '', inv && cat ? cat + ' ' + names[cat] : '', ht == null ? '' : dec(ht), inv ? dec(sgn * sumOf(e, '1300', side)) : '', inv ? dec(sgn * sumOf(e, '1310', side)) : '', dec(tot),
      inv && e.source === 'saisie' ? (e.paid ? 'Payée le ' + e.paidOn : e.paidAmount > 0 ? 'Partiellement payée (solde ' + dec(e.balance) + ')' : 'À payer') : '', inv && e.source === 'saisie' ? (e.receipt ? 'Jointe' : 'Absente') : '', e.source === 'annulation' ? 'Annulation' : e.cancelled ? 'Annulée' : 'Valide']);
  });
  return rows;
}
const exportSaisies = (userId, aid, r) => csv(saisiesRows(userId, aid, r));
function journalRows(userId, aid, r) {
  const rows = [['Date', 'Écriture', 'Compte', 'Nom du compte', 'Débit', 'Crédit']];
  let d = 0, c = 0;
  entriesIn(userId, aid, r).forEach((e) => e.lines.forEach((l) => { d += l.debit; c += l.credit; rows.push([e.date, e.label, l.account, l.name, l.debit ? dec(l.debit) : '', l.credit ? dec(l.credit) : '']); }));
  rows.push(['Total', '', '', '', dec(d), dec(c)]);
  return rows;
}
const exportJournal = (userId, aid, r) => csv(journalRows(userId, aid, r));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// Page HTML sobre pour « Enregistrer en PDF » du navigateur (aucune bibliothèque PDF installée, aucune dépendance ajoutée). Aucun script, aucune ressource externe.
function exportPage(userId, aid, r, title) {
  const s = figures(userId, aid, r), res = results(userId, aid, r), money = (c) => (c < 0 ? '−' : '') + (Math.abs(c) / 100).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $';
  const es = entriesIn(userId, aid, r).filter((e) => e.type !== 'pay' && e.type !== 'clo');
  const line = (l, a) => '<tr><td>' + esc(l) + '</td><td class="n">' + money(a) + '</td></tr>';
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title>'
    + '<style>body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:24px auto;max-width:760px;padding:0 16px}h1{font-size:20px;margin:0}h2{font-size:15px;margin:24px 0 8px}p{margin:4px 0;color:#444}'
    + 'table{width:100%;border-collapse:collapse}td,th{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{font-size:12px;color:#444}.n{text-align:right;white-space:nowrap}.x{text-decoration:line-through;color:#777}'
    + '@media print{body{margin:0}}</style></head><body><h1>' + esc(title) + '</h1><p>Du ' + esc(r.from) + ' au ' + esc(r.to) + '</p><p>Pour enregistrer en PDF : Imprimer, puis « Enregistrer en PDF ».</p>'
    + '<h2>Résumé</h2><table>' + line('Ventes', s.sales) + line('Charges', s.expenses) + line(s.sales ? 'Résultat' : 'Résultat (ventes à venir)', s.sales ? s.result : 0) + line(s.taxesDue < 0 ? 'Taxes à recouvrer' : 'Taxes à remettre', Math.abs(s.taxesDue)) + '</table>'
    + '<h2>État des résultats</h2><table>' + res.revenue.concat(res.cogs, res.opex).map((l) => line(l.account + ' ' + l.name, l.amount)).join('') + line('Résultat', res.result) + '</table>'
    + '<h2>Saisies (' + es.length + ')</h2><table><tr><th>Date</th><th>Libellé</th><th class="n">Total</th></tr>'
    + es.map((e) => '<tr' + (e.cancelled ? ' class="x"' : '') + '><td>' + esc(e.date) + '</td><td>' + esc(e.label) + '</td><td class="n">' + money(e.type === 'bdj' ? (e.source === 'annulation' ? -e.total : e.total) : e.source === 'annulation' ? -e.lines.reduce((a, l) => a + l.debit, 0) : e.total) + '</td></tr>').join('') + '</table></body></html>';
}

// Accès : l'activité doit être celle de l'utilisateur (membre) ET avoir la Comptabilité allumée. Sinon 403 (module éteint pour cette activité).
function activityAllowed(userId, aid) {
  const r = db.prepare('SELECT comptaOn FROM activity_members WHERE userId = ? AND activityId = ?').get(userId, aid);
  return !!r && r.comptaOn === 1;
}

module.exports = { activityAllowed, ACCOUNTS, CATEGORIES, PROTECTED, planOf, categoriesOf, accountsList, addAccount, updateAccount, TAX_MODES, MAX_CENTS, ComptaError, taxes, isMonth, isDate, today, createEntry, createManual, createOpening, getOpening, listAchats, achat, entryDetail, pay, cancel, cancelPayment, setLock, lockState, journal, summary, taxReport, results, balanceSheet, GRANS, rangeOf, prevRange, parseQuick, quickEntry, exportSaisies, exportJournal, exportPage, saisiesRows, journalRows, csv, dec, esc, figures, putReceipt, getReceipt, deleteReceipt, addReceipt, listReceipts, getReceiptById, replaceReceiptById, deleteReceiptById, MAX_RECEIPTS, RECEIPT_TYPES,
  setCreditHook, tx, balances, net, insertEntry, assertOpen, isLocked, cancelOne, activePayment, activePayments, payState, payExtras, wantsExtras, payAmount, loadEntry, view, fail, parseReceipt }; // partagés avec compta-factures.js (facturation aux clients)
