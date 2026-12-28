// Comptabilité, T18 (28 déc. 2026) : registre des STOCKS (articles, quantités, entrées, sorties, pertes) lié aux comptes 1200 Stocks de matières, 5000 Coût des produits vendus et 5100 Pertes et invendus. Aucun nouveau compte au plan.
// ENTRÉE : le stock s'achète par une saisie d'ACHAT de catégorie « 1200 Stocks de matières » (D 1200 + taxes récupérables / C 2100, mécanisme existant). Le registre enregistre la quantité et le coût de l'entrée et peut la LIER à cet achat (entryId, facultatif ;
//   la somme des coûts liés à un achat ne dépasse pas son montant en 1200). L'entrée n'écrit AUCUNE écriture (la comptabilité ne serait pas doublée) ; une entrée sans achat lié (stock de départ, achat saisi ailleurs) se règle par un solde de départ ou une écriture manuelle.
// SORTIE (vente, consommation) : écriture « sto » D 5000 / C 1200 ; PERTE (casse, invendu) : écriture « sto » D 5100 / C 1200, toutes deux au COÛT MOYEN PONDÉRÉ de l'article = valeur du stock × quantité sortie ÷ quantité en stock.
// Calcul en entiers : quantités en MILLI-UNITÉS (1,5 unité = 1500), montants en cents, produit en BigInt, arrondi à l'entier le plus proche (demi vers le haut) ; la sortie qui VIDE le stock prend exactement la valeur restante (aucune dérive). Sortie ou perte
//   supérieure au stock : refusée. Le coût moyen se calcule sur l'état courant de l'article (mouvements non annulés), jamais rétroactivement.
// Journal immuable : une sortie ou perte s'annule par l'écriture inverse (compta.cancel appelle onCancel : quantité et valeur sont rétablies) ; une entrée s'annule par POST /mouvements/:id/annuler (refusée si le stock deviendrait négatif). Mois verrouillé : refusé (assertOpen).
const db = require('../db');
const c = require('./compta');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_stock_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  unit TEXT,
  createdAt TEXT NOT NULL,
  UNIQUE (activityId, name)
);
CREATE INDEX IF NOT EXISTS idx_compta_stock_items_user ON compta_stock_items(userId, activityId);
CREATE TABLE IF NOT EXISTS compta_stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  itemId INTEGER NOT NULL REFERENCES compta_stock_items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('in', 'out', 'loss')),
  date TEXT NOT NULL,
  qty INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  entryId INTEGER,
  purchaseId INTEGER,
  status TEXT NOT NULL CHECK (status IN ('actif', 'annule')),
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_stock_moves_item ON compta_stock_moves(itemId);
CREATE INDEX IF NOT EXISTS idx_compta_stock_moves_entry ON compta_stock_moves(entryId);
`);

const fail = c.fail;
const MAX_ITEMS = 300;
const MAX_QTY = 10 ** 9; // milli-unités par mouvement (1 000 000 unités)
const MILLI = 10 ** 3;
const KIND_FR = { in: 'Entrée', out: 'Sortie', loss: 'Perte' };
const label = (v, max) => (typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= max && !/[\u0000-\u001f\u007f<>]/.test(v) ? v.trim() : null);
const isInt = (v, lo, hi) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const qtyText = (q) => { const s = (q / MILLI).toFixed(3).replace(/\.?0+$/, '').replace('.', ','); return s; };

// Coût moyen pondéré d'une sortie : arrondi demi vers le haut en BigInt ; la sortie totale prend toute la valeur.
function outCost(qty, stockQty, stockValue) {
  if (qty === stockQty) return stockValue;
  const num = BigInt(qty) * BigInt(stockValue), den = BigInt(stockQty);
  return Number((2n * num + den) / (2n * den));
}
function stateOf(itemId) {
  const r = db.prepare("SELECT COALESCE(SUM(CASE WHEN kind = 'in' THEN qty ELSE -qty END), 0) AS qty, COALESCE(SUM(CASE WHEN kind = 'in' THEN cost ELSE -cost END), 0) AS value FROM compta_stock_moves WHERE itemId = ? AND status = 'actif'").get(itemId);
  return { qty: r.qty, value: r.value };
}
const loadItem = (userId, aid, id) => {
  const a = db.prepare('SELECT * FROM compta_stock_items WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
  if (!a) fail(404, 'Article introuvable.');
  return a;
};
function itemView(a) {
  const s = stateOf(a.id);
  return { id: a.id, name: a.name, unit: a.unit || null, qty: s.qty, value: s.value, avgCost: s.qty > 0 ? Math.floor(s.value / s.qty * MILLI) : 0 };
}
function moveView(m, item) {
  return { id: m.id, itemId: m.itemId, itemName: item, kind: m.kind, date: m.date, qty: m.qty, cost: m.cost, entryId: m.entryId || null, purchaseId: m.purchaseId || null, status: m.status };
}

// Garde-fou : valeur du stock du registre contre le solde du compte 1200 au journal (annulations et clôtures comprises). gap = stockValue − ledgerValue ; ≠ 0 = achat en 1200 non rattaché à un article (ou l'inverse). Information seulement.
function gapOf(userId, aid) {
  const ledgerValue = c.net(c.balances(userId, aid, { from: '0000-01-01', to: '9999-12-31' }, true), '1200', 'd');
  const stockValue = db.prepare("SELECT COALESCE(SUM(CASE WHEN m.kind = 'in' THEN m.cost ELSE -m.cost END), 0) AS s FROM compta_stock_moves m JOIN compta_stock_items i ON i.id = m.itemId WHERE i.userId = ? AND i.activityId = ? AND m.status = 'actif'").get(userId, aid).s;
  return { ledgerValue, stockValue, gap: stockValue - ledgerValue };
}

function list(userId, aid) {
  const items = db.prepare('SELECT * FROM compta_stock_items WHERE userId = ? AND activityId = ? ORDER BY name, id').all(userId, aid).map(itemView);
  const moves = db.prepare('SELECT m.*, i.name AS itemName FROM compta_stock_moves m JOIN compta_stock_items i ON i.id = m.itemId WHERE i.userId = ? AND i.activityId = ? ORDER BY m.date DESC, m.id DESC LIMIT 50').all(userId, aid).map((m) => moveView(m, m.itemName));
  return Object.assign(gapOf(userId, aid), { items, moves });
}

function add(userId, aid, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some((k) => !['activityId', 'name', 'unit'].includes(k))) fail(400, 'Champ inconnu.');
  const name = label(b.name, 80);
  if (!name) fail(400, 'Le nom doit compter de 1 à 80 caractères, sans caractère de contrôle ni < >.');
  let unit = null;
  if (b.unit !== undefined && b.unit !== null && b.unit !== '') { unit = label(b.unit, 12); if (!unit) fail(400, 'L’unité doit compter de 1 à 12 caractères.'); }
  return c.tx(() => {
    if (db.prepare('SELECT COUNT(*) AS n FROM compta_stock_items WHERE userId = ? AND activityId = ?').get(userId, aid).n >= MAX_ITEMS) fail(409, 'Limite de ' + MAX_ITEMS + ' articles atteinte.', 'limite');
    if (db.prepare('SELECT 1 FROM compta_stock_items WHERE activityId = ? AND name = ?').get(aid, name)) fail(409, 'Un article porte déjà ce nom.', 'nom_pris');
    const r = db.prepare('INSERT INTO compta_stock_items (userId, activityId, name, unit, createdAt) VALUES (?, ?, ?, ?, ?)').run(userId, aid, name, unit, new Date().toISOString());
    return itemView(loadItem(userId, aid, Number(r.lastInsertRowid)));
  });
}
function update(userId, aid, id, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some((k) => !['activityId', 'name', 'unit'].includes(k))) fail(400, 'Champ inconnu.');
  if (b.name === undefined && b.unit === undefined) fail(400, 'Rien à modifier.');
  return c.tx(() => {
    const a = loadItem(userId, aid, id);
    let name = a.name, unit = a.unit;
    if (b.name !== undefined) { name = label(b.name, 80); if (!name) fail(400, 'Le nom doit compter de 1 à 80 caractères, sans caractère de contrôle ni < >.'); }
    if (b.unit !== undefined) { unit = null; if (b.unit !== null && b.unit !== '') { unit = label(b.unit, 12); if (!unit) fail(400, 'L’unité doit compter de 1 à 12 caractères.'); } }
    if (name !== a.name && db.prepare('SELECT 1 FROM compta_stock_items WHERE activityId = ? AND name = ? AND id <> ?').get(aid, name, a.id)) fail(409, 'Un article porte déjà ce nom.', 'nom_pris');
    db.prepare('UPDATE compta_stock_items SET name = ?, unit = ? WHERE id = ? AND userId = ? AND activityId = ?').run(name, unit, a.id, userId, aid);
    return itemView(loadItem(userId, aid, id));
  });
}

// body : { kind: 'in'|'out'|'loss', date, qty (milli-unités, entier > 0), cost (cents > 0, entrée seulement), entryId? (entrée : achat de catégorie 1200 de cette activité) }.
function move(userId, aid, itemId, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some((k) => !['activityId', 'kind', 'date', 'qty', 'cost', 'entryId'].includes(k))) fail(400, 'Champ inconnu.');
  if (!['in', 'out', 'loss'].includes(b.kind)) fail(400, 'Type de mouvement invalide.');
  if (!c.isDate(b.date)) fail(400, 'Date invalide.');
  if (!isInt(b.qty, 1, MAX_QTY)) fail(400, 'La quantité doit être supérieure à 0 (3 décimales au plus).');
  if (b.kind !== 'in' && (b.cost !== undefined || b.entryId !== undefined)) fail(400, 'Le coût d’une sortie ou d’une perte est calculé (coût moyen pondéré).');
  if (b.kind === 'in' && !isInt(b.cost, 1, c.MAX_CENTS)) fail(400, 'Le coût de l’entrée doit être supérieur à 0.');
  return c.tx(() => {
    const it = loadItem(userId, aid, itemId), s = stateOf(it.id), now = new Date().toISOString();
    c.assertOpen(userId, aid, b.date);
    if (b.kind === 'in') {
      let purchaseId = null;
      if (b.entryId !== undefined && b.entryId !== null) {
        if (!isInt(b.entryId, 1, Number.MAX_SAFE_INTEGER)) fail(400, 'Achat lié invalide.');
        const e = db.prepare('SELECT * FROM compta_entries WHERE id = ? AND userId = ? AND activityId = ?').get(b.entryId, userId, aid);
        if (!e || e.source !== 'saisie' || e.type !== 'ach' || e.category !== '1200' || e.revDate) fail(400, 'L’achat lié doit être une saisie d’achat de catégorie 1200 Stocks de matières, non annulée.');
        const total = db.prepare("SELECT COALESCE(SUM(debit), 0) AS s FROM compta_lines WHERE entryId = ? AND account = '1200'").get(e.id).s;
        const used = db.prepare("SELECT COALESCE(SUM(cost), 0) AS s FROM compta_stock_moves WHERE purchaseId = ? AND status = 'actif'").get(e.id).s;
        if (used + b.cost > total) fail(409, 'Le coût dépasse ce qui reste de cet achat en 1200 (' + c.dec(total - used) + ' $).', 'achat_depasse');
        purchaseId = e.id;
      }
      const r = db.prepare("INSERT INTO compta_stock_moves (itemId, kind, date, qty, cost, entryId, purchaseId, status, createdAt) VALUES (?, 'in', ?, ?, ?, NULL, ?, 'actif', ?)").run(it.id, b.date, b.qty, b.cost, purchaseId, now);
      return list(userId, aid).moves.find((m) => m.id === Number(r.lastInsertRowid));
    }
    if (s.qty <= 0 || b.qty > s.qty) fail(409, 'Stock insuffisant : il reste ' + qtyText(Math.max(s.qty, 0)) + (it.unit ? ' ' + it.unit : '') + '.', 'stock_insuffisant');
    const cost = outCost(b.qty, s.qty, s.value);
    let entryId = null;
    if (cost > 0) {
      const debit = b.kind === 'out' ? '5000' : '5100';
      entryId = c.insertEntry(userId, aid, { date: b.date, label: (b.kind === 'out' ? 'Sortie de stock : ' : 'Perte de stock : ') + it.name + ' (' + qtyText(b.qty) + (it.unit ? ' ' + it.unit : '') + ')', source: 'saisie', type: 'sto' },
        [{ account: debit, debit: cost, credit: 0 }, { account: '1200', debit: 0, credit: cost }]);
    }
    const r = db.prepare("INSERT INTO compta_stock_moves (itemId, kind, date, qty, cost, entryId, purchaseId, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, NULL, 'actif', ?)").run(it.id, b.kind, b.date, b.qty, cost, entryId, now);
    return list(userId, aid).moves.find((m) => m.id === Number(r.lastInsertRowid));
  });
}

// Annulation d'un mouvement : sortie/perte = écriture inverse via compta.cancel (qui appelle onCancel) ; entrée = marquée annulée si le stock n'en devient ni négatif ni incohérent ; sortie/perte de valeur nulle (sans écriture) = marquée annulée.
function cancelMove(userId, aid, id) {
  const find = () => db.prepare('SELECT m.* FROM compta_stock_moves m JOIN compta_stock_items i ON i.id = m.itemId WHERE m.id = ? AND i.userId = ? AND i.activityId = ?').get(id, userId, aid);
  const m0 = find();
  if (!m0) fail(404, 'Mouvement introuvable.');
  if (m0.kind !== 'in' && m0.entryId) { // c.cancel ouvre sa propre transaction (non imbriquable) et appelle onCancel
    if (m0.status === 'annule') fail(409, 'Ce mouvement est déjà annulé.', 'deja_annule');
    c.cancel(userId, aid, m0.entryId);
    return list(userId, aid).moves.find((x) => x.id === id);
  }
  return c.tx(() => {
    const m = find();
    if (m.status === 'annule') fail(409, 'Ce mouvement est déjà annulé.', 'deja_annule');
    if (m.kind === 'in') {
      c.assertOpen(userId, aid, c.today());
      const s = stateOf(m.itemId), qty = s.qty - m.qty, value = s.value - m.cost;
      if (qty < 0 || value < 0 || (qty === 0 && value !== 0)) fail(409, 'Annulation impossible : des sorties ou des pertes dépendent de cette entrée. Annulez-les d’abord.', 'stock_negatif');
    }
    db.prepare("UPDATE compta_stock_moves SET status = 'annule' WHERE id = ?").run(m.id);
    return list(userId, aid).moves.find((x) => x.id === m.id);
  });
}

// Appelée par compta.cancel (dans sa transaction) : l'écriture d'une sortie ou perte est annulée, la quantité et la valeur sont rétablies.
function onCancel(entryId) { db.prepare("UPDATE compta_stock_moves SET status = 'annule' WHERE entryId = ?").run(entryId); }

module.exports = { list, add, update, move, cancelMove, onCancel, outCost, KIND_FR };
