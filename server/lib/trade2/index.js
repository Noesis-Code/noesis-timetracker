// Trade 2 (nom provisoire ; module « Trade » du serveur TMT, lot 1 = socle serveur, 22 déc. 2026). Fiche : docs/trade/trade2-socle.md
// Données PERSONNELLES du compte (userId) : positions, achats et prix saisis ou synchronisés. Tout en cents entiers, CAD seulement.
// Les « autres investissements » (cash, or, argent, achats physiques) ne sont PAS dupliqués : ils viennent de patrimoine_accounts (kinds invest/or/pieces/autre).
// Aucun journal de contenu (Loi 25) ; seul le journal de synchronisation du courtier (trade2_sync_log, sans secret) existe. Calculs purs : ./calc.js.
const db = require('../../db');
const patrimoine = require('../patrimoine'); // crée patrimoine_accounts
const calc = require('./calc');

db.exec(`
CREATE TABLE IF NOT EXISTS trade2_positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  sector TEXT NOT NULL DEFAULT 'Autre',
  accountType TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CAD',
  source TEXT NOT NULL DEFAULT 'manuel',
  createdAt TEXT NOT NULL,
  UNIQUE (userId, symbol, accountType)
);
CREATE INDEX IF NOT EXISTS idx_trade2_positions_user ON trade2_positions(userId);
CREATE TABLE IF NOT EXISTS trade2_purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  positionId INTEGER NOT NULL REFERENCES trade2_positions(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  quantity REAL NOT NULL,
  priceCents INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'manuel'
);
CREATE INDEX IF NOT EXISTS idx_trade2_purchases_position ON trade2_purchases(positionId);
CREATE TABLE IF NOT EXISTS trade2_prices (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  date TEXT NOT NULL,
  priceCents INTEGER NOT NULL,
  PRIMARY KEY (userId, symbol, date)
);
CREATE TABLE IF NOT EXISTS trade2_broker_tokens (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  tokenEnc TEXT NOT NULL,
  needsRenew INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trade2_sync_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'sync',
  status TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  itemsCount INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_trade2_sync_log_user ON trade2_sync_log(userId, id);
-- Lot 8a : taux USD/CAD de la Banque du Canada (table PARTAGÉE, non personnelle : aucun compte) et instantanés quotidiens des « autres investissements » (personnels).
CREATE TABLE IF NOT EXISTS trade2_fx (
  date TEXT PRIMARY KEY,
  rate REAL NOT NULL,
  fetchedAt TEXT NOT NULL
);
-- Lot 9 : départs de connexion Questrade par bouton (OAuth, code d'autorisation). Le « state » n'est JAMAIS stocké en clair (SHA-256), usage unique, expire en 10 min.
CREATE TABLE IF NOT EXISTS trade2_oauth_states (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stateHash TEXT NOT NULL UNIQUE,
  createdAt INTEGER NOT NULL,
  expiresAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trade2_oauth_states_user ON trade2_oauth_states(userId);
CREATE TABLE IF NOT EXISTS trade2_snapshots (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  othersCents INTEGER NOT NULL,
  PRIMARY KEY (userId, date)
);
-- Lot « dividendes et rendement » (28 déc. 2026) : versements reçus ou annoncés PAR L'UTILISATEUR (aucune source externe) et frais payés. Personnels (cascade), exportés sous trade2.
-- source : 'manual' (saisie, modifiable) ou 'questrade' (lecture seule, dédoublonnée par externalId). cadCents = montant converti au taux de la date (fxRate mémorisé).
CREATE TABLE IF NOT EXISTS trade2_dividends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payDate TEXT NOT NULL,
  symbol TEXT NOT NULL,
  amountCents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CAD',
  cadCents INTEGER,
  fxRate REAL,
  status TEXT NOT NULL DEFAULT 'paid',
  source TEXT NOT NULL DEFAULT 'manual',
  accountType TEXT,
  externalId TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trade2_dividends_user ON trade2_dividends(userId, payDate);
CREATE UNIQUE INDEX IF NOT EXISTS idx_trade2_dividends_ext ON trade2_dividends(userId, externalId) WHERE externalId IS NOT NULL;
CREATE TABLE IF NOT EXISTS trade2_fees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feeDate TEXT NOT NULL,
  amountCents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CAD',
  cadCents INTEGER NOT NULL,
  fxRate REAL NOT NULL DEFAULT 1,
  category TEXT NOT NULL DEFAULT 'autre',
  source TEXT NOT NULL DEFAULT 'manual',
  accountType TEXT,
  externalId TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trade2_fees_user ON trade2_fees(userId, feeDate);
CREATE UNIQUE INDEX IF NOT EXISTS idx_trade2_fees_ext ON trade2_fees(userId, externalId) WHERE externalId IS NOT NULL;
`);
// Lot 2 (Questrade) : identifiant externe d'un achat synchronisé (idempotence) et origine d'un prix (un prix synchronisé n'écrase jamais un prix saisi).
const hasCol = (t, c) => db.prepare('PRAGMA table_info(' + t + ')').all().some((r) => r.name === c);
if (!hasCol('trade2_purchases', 'externalId')) db.exec('ALTER TABLE trade2_purchases ADD COLUMN externalId TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_trade2_purchases_ext ON trade2_purchases(positionId, externalId) WHERE externalId IS NOT NULL');
if (!hasCol('trade2_positions', 'originCurrency')) db.exec('ALTER TABLE trade2_positions ADD COLUMN originCurrency TEXT'); // lot 8a : 'USD' pour une position convertie en CAD (montants toujours en CAD)
if (!hasCol('trade2_positions', 'country')) db.exec('ALTER TABLE trade2_positions ADD COLUMN country TEXT'); // lot concentration (28 déc. 2026) : pays SAISI par l'utilisateur (jamais déduit), facultatif
if (!hasCol('trade2_prices', 'source')) db.exec("ALTER TABLE trade2_prices ADD COLUMN source TEXT NOT NULL DEFAULT 'manuel'");

class Trade2Error extends Error { constructor(status, message, code) { super(message); this.status = status; if (code) this.code = code; } }
const ACCOUNT_TYPES = ['CELI', 'REER', 'CELIAPP', 'AUTRE'];
const SOURCES = ['manuel', 'questrade'];
const OTHER_KINDS = ['invest', 'or', 'pieces', 'autre', 'actions', 'cash', 'crypto']; // patrimoine_accounts retenus comme « autres investissements » (bank = épargne, hors Trade)
const MAX_CENTS = 100000000000; // 1 G$
const MAX_POSITIONS = 500;
const MAX_PURCHASES = 1000;
const MAX_PRICES = 20000;
const LINE_NAME = 'Trade (courtier)'; // ligne unique de Patrimoine tenue par Trade (source 'trade2'), montant seulement
const LINE_SOURCE = 'trade2';
const MAX_ACCOUNTS = 200; // même plafond que patrimoine.js

function tx(fn) {
  db.exec('BEGIN');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}
const noCtl = (s) => !/[\u0000-\u001f\u007f]/.test(s);

// ---- Validation ----
function cleanSymbol(v) {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (!/^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(s)) throw new Trade2Error(400, 'Symbole invalide.');
  return s;
}
function cleanCountry(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw new Trade2Error(400, 'Pays invalide.');
  const country = v.trim();
  if (country.length < 2 || country.length > 40 || !noCtl(country)) throw new Trade2Error(400, 'Pays invalide (2 à 40 caractères).');
  return country;
}
function cleanPosition(a, isUpdate) {
  const symbol = cleanSymbol(a.symbol);
  let name = a.name === undefined || a.name === null || a.name === '' ? symbol : a.name;
  if (typeof name !== 'string') throw new Trade2Error(400, 'Nom invalide.');
  name = name.trim();
  if (!name || name.length > 80 || !noCtl(name)) throw new Trade2Error(400, 'Nom invalide.');
  let sector = a.sector === undefined || a.sector === null || a.sector === '' ? 'Autre' : a.sector;
  if (typeof sector !== 'string') throw new Trade2Error(400, 'Secteur invalide.');
  sector = sector.trim();
  if (!sector || sector.length > 40 || !noCtl(sector)) throw new Trade2Error(400, 'Secteur invalide.');
  // Pays : facultatif, saisi par l'utilisateur (jamais déduit du symbole ni de la place de cotation) ; 2 à 40 caractères, sans caractère de contrôle.
  const country = cleanCountry(a.country);
  if (!ACCOUNT_TYPES.includes(a.accountType)) throw new Trade2Error(400, 'Type de compte invalide.');
  if (a.currency !== undefined && a.currency !== null && a.currency !== 'CAD') throw new Trade2Error(400, 'Devise invalide : CAD seulement pour l’instant.');
  return { symbol, name, sector, country, accountType: a.accountType, currency: 'CAD' };
}
function cleanPurchase(a, today) {
  if (!calc.isValidDate(a.date) || a.date < '1970-01-01') throw new Trade2Error(400, 'Date invalide.');
  if (a.date > today) throw new Trade2Error(400, 'La date ne peut pas être dans le futur.');
  const quantity = typeof a.quantity === 'number' ? a.quantity : NaN;
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1e9) throw new Trade2Error(400, 'Quantité invalide.');
  if (!Number.isInteger(a.priceCents) || a.priceCents <= 0 || a.priceCents > MAX_CENTS) throw new Trade2Error(400, 'Prix invalide.');
  return { date: a.date, quantity, priceCents: a.priceCents };
}
const srcOf = (s) => (s === 'questrade' ? 'questrade' : 'manuel');

// ---- Lecture ----
function loadPositions(userId) {
  const ps = db.prepare('SELECT * FROM trade2_positions WHERE userId = ? ORDER BY id').all(userId);
  const byPos = new Map(ps.map((p) => [p.id, []]));
  db.prepare('SELECT u.* FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE p.userId = ? ORDER BY u.date, u.id').all(userId)
    .forEach((u) => byPos.get(u.positionId).push({ id: u.id, date: u.date, quantity: u.quantity, priceCents: u.priceCents, source: u.source }));
  return ps.map((p) => ({ id: p.id, symbol: p.symbol, name: p.name, sector: p.sector, country: p.country || null, accountType: p.accountType, currency: p.currency, source: p.source, originCurrency: p.originCurrency || null, purchases: byPos.get(p.id) }));
}
const loadPrices = (userId) => db.prepare('SELECT symbol, date, priceCents FROM trade2_prices WHERE userId = ? ORDER BY symbol, date').all(userId);
// La ligne « Trade (courtier) » (source trade2) est exclue : elle reflète le portefeuille courtier de Trade lui-même (jamais de double comptage).
const loadOthers = (userId) => patrimoine.listAccounts(userId).filter((a) => OTHER_KINDS.includes(a.kind) && a.source !== LINE_SOURCE).map((a) => ({ id: a.id, name: a.name, kind: a.kind, qty: a.qty, valueCents: a.valueCents }));

// ---- Ligne « Investissement » de Patrimoine (lot 8a) : le montant du portefeuille courtier, rien d'autre (ni quantité, ni détail) ----
// Mise à jour directe en SQL (patrimoine.js n'est pas modifié) : une seule ligne source 'trade2' par compte, supprimée si le portefeuille courtier est vide.
// Elle n'entre jamais dans les totaux de Trade (loadOthers l'exclut) ; Patrimoine la compte une seule fois, comme n'importe quel placement.
// Elle ne rejoint AUCUN partage automatiquement (l'inclusion automatique est interne à patrimoine.js) : l'utilisateur la coche s'il le souhaite.
function syncPatrimoineLine(userId, now) {
  const today = calc.todayMontreal(now);
  const value = calc.allStats(loadPositions(userId), loadPrices(userId), today).reduce((t, s) => t + s.valueCents, 0);
  const rows = db.prepare('SELECT id, valueCents, valueUpdatedAt FROM patrimoine_accounts WHERE userId = ? AND source = ? ORDER BY id').all(userId, LINE_SOURCE);
  const stamp = new Date(now || Date.now()).toISOString();
  tx(() => {
    if (!(value > 0)) { rows.forEach((r) => db.prepare('DELETE FROM patrimoine_accounts WHERE id = ? AND userId = ?').run(r.id, userId)); return; }
    rows.slice(1).forEach((r) => db.prepare('DELETE FROM patrimoine_accounts WHERE id = ? AND userId = ?').run(r.id, userId)); // une seule ligne, jamais deux
    if (rows.length) {
      db.prepare('UPDATE patrimoine_accounts SET name = ?, kind = ?, qty = NULL, valueCents = ?, valueUpdatedAt = ? WHERE id = ? AND userId = ?')
        .run(LINE_NAME, 'invest', value, rows[0].valueCents !== value || !rows[0].valueUpdatedAt ? stamp : rows[0].valueUpdatedAt, rows[0].id, userId);
    } else if (db.prepare('SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = ?').get(userId).n < MAX_ACCOUNTS) {
      db.prepare('INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt, valueUpdatedAt) VALUES (?, ?, ?, NULL, ?, ?, ?, ?)').run(userId, LINE_NAME, 'invest', value, LINE_SOURCE, stamp, stamp);
    }
  });
}
// Instantané du jour des « autres investissements » : une ligne par jour et par compte (le dernier montant du jour l'emporte). Rien n'est écrit tant que le compte n'a
// aucun autre investissement et aucun instantané antérieur ; jamais de reconstitution du passé.
function recordSnapshot(userId, now) {
  const today = calc.todayMontreal(now);
  const cents = loadOthers(userId).reduce((t, o) => t + o.valueCents, 0);
  const cur = db.prepare('SELECT othersCents FROM trade2_snapshots WHERE userId = ? AND date = ?').get(userId, today);
  if (cur) { if (cur.othersCents !== cents) db.prepare('UPDATE trade2_snapshots SET othersCents = ? WHERE userId = ? AND date = ?').run(cents, userId, today); return; }
  if (!(cents > 0) && !db.prepare('SELECT 1 FROM trade2_snapshots WHERE userId = ? LIMIT 1').get(userId)) return;
  // Premier instantané : seulement si le compte utilise Trade (positions ou jeton) ; après une suppression globale, une simple lecture ne recrée rien.
  if (!db.prepare('SELECT 1 FROM trade2_snapshots WHERE userId = ? LIMIT 1').get(userId)
    && !db.prepare('SELECT 1 FROM trade2_positions WHERE userId = ? LIMIT 1').get(userId) && !db.prepare('SELECT 1 FROM trade2_broker_tokens WHERE userId = ? LIMIT 1').get(userId)) return;
  db.prepare('INSERT INTO trade2_snapshots (userId, date, othersCents) VALUES (?, ?, ?)').run(userId, today, cents);
}
const loadSnapshots = (userId) => db.prepare('SELECT date, othersCents FROM trade2_snapshots WHERE userId = ? ORDER BY date').all(userId);
// Entretien après toute lecture ou écriture : ne casse jamais la réponse principale.
function housekeeping(userId, now) {
  try { syncPatrimoineLine(userId, now); } catch (e) { /* la ligne sera remise à jour au prochain passage */ }
  try { recordSnapshot(userId, now); } catch (e) { /* idem */ }
}
// Crochet (lot 5, alertes) : appelé après toute écriture manuelle de position, d'achat ou de prix ; jamais bloquant, n'échoue jamais l'écriture.
let changeHook = null;
const onChange = (fn) => { changeHook = fn; };
function touchLine(userId, now) {
  try { syncPatrimoineLine(userId, now); } catch (e) { /* idem */ }
  if (changeHook) { try { changeHook(userId, now); } catch (e) { /* une alerte ne bloque jamais l'écriture */ } }
}

// Versements (dividendes) du compte, forme attendue par calc : { id, date, symbol, cadCents, status, source }.
const loadDividends = (userId) => db.prepare('SELECT id, payDate AS date, symbol, amountCents, currency, cadCents, status, source FROM trade2_dividends WHERE userId = ? ORDER BY payDate, id').all(userId);
function getPortfolio(userId, now) { housekeeping(userId, now); return calc.portfolio(loadPositions(userId), loadPrices(userId), loadOthers(userId), calc.todayMontreal(now), { dividends: loadDividends(userId) }); }
function listPositions(userId, now) { return calc.allStats(loadPositions(userId), loadPrices(userId), calc.todayMontreal(now)); }
function getPosition(userId, id, now) {
  const pos = loadPositions(userId).find((p) => p.id === id);
  if (!pos) throw new Trade2Error(404, 'Position introuvable.');
  const line = calc.timelines([pos], loadPrices(userId)).get(pos.symbol);
  return calc.positionDetail(pos, line, calc.todayMontreal(now));
}
function getAllocation(userId, by, now) {
  if (!['sector', 'account', 'currency', 'country'].includes(by)) throw new Trade2Error(400, 'Regroupement invalide.');
  return calc.allocation(loadPositions(userId), loadPrices(userId), loadOthers(userId), by, calc.todayMontreal(now));
}
function getHistory(userId, q, now) {
  const freq = q.freq === undefined ? 'court' : q.freq, by = q.by === undefined ? 'sector' : q.by;
  if (!calc.FREQS.includes(freq)) throw new Trade2Error(400, 'Fréquence invalide.');
  if (!['sector', 'account', 'value'].includes(by)) throw new Trade2Error(400, 'Regroupement invalide.');
  let symbol = null;
  if (by === 'value') symbol = cleanSymbol(q.symbol);
  const positions = loadPositions(userId);
  if (by === 'value' && !positions.some((p) => p.symbol === symbol)) throw new Trade2Error(404, 'Valeur introuvable.');
  try { recordSnapshot(userId, now); } catch (e) { /* lecture seule en cas d'échec */ }
  return calc.history(positions, loadPrices(userId), { freq, by, symbol, today: calc.todayMontreal(now), snapshots: loadSnapshots(userId) });
}

// ---- Écriture (saisie manuelle ; une ligne venue du courtier est en lecture seule) ----
let bulkDepth = 0; // import CSV : pas de relecture de la position après chaque écriture ; la ligne Patrimoine est mise à jour une seule fois à la fin (bulk)
const posView = (userId, id, now) => { if (bulkDepth) return { id }; touchLine(userId, now); return getPosition(userId, id, now); };
function bulk(userId, fn, now) { bulkDepth++; let ok = false; try { const r = fn(); ok = true; return r; } finally { bulkDepth--; if (!bulkDepth && ok) touchLine(userId, now); } } // en cas d'échec (transaction annulée), rien n'a changé : ni ligne Patrimoine ni évaluation d'alertes
function ownPosition(userId, id) {
  const r = db.prepare('SELECT * FROM trade2_positions WHERE id = ? AND userId = ?').get(id, userId);
  if (!r) throw new Trade2Error(404, 'Position introuvable.');
  return r;
}
function ownPurchase(userId, id) {
  const r = db.prepare('SELECT u.*, p.userId AS userId, p.source AS posSource FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE u.id = ? AND p.userId = ?').get(id, userId);
  if (!r) throw new Trade2Error(404, 'Achat introuvable.');
  return r;
}
const readOnly = () => new Trade2Error(403, 'Donnée du courtier : lecture seule.');
function addPosition(userId, a, source, now) {
  const c = cleanPosition(a || {});
  if (db.prepare('SELECT COUNT(*) n FROM trade2_positions WHERE userId = ?').get(userId).n >= MAX_POSITIONS) throw new Trade2Error(409, 'Limite de ' + MAX_POSITIONS + ' positions atteinte.');
  if (db.prepare('SELECT 1 FROM trade2_positions WHERE userId = ? AND symbol = ? AND accountType = ?').get(userId, c.symbol, c.accountType)) throw new Trade2Error(409, 'Cette valeur existe déjà dans ce compte.');
  const info = db.prepare('INSERT INTO trade2_positions (userId, symbol, name, sector, country, accountType, currency, source, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, c.symbol, c.name, c.sector, c.country, c.accountType, c.currency, srcOf(source), new Date().toISOString());
  return posView(userId, Number(info.lastInsertRowid), now);
}
function updatePosition(userId, id, a, now) {
  const cur = ownPosition(userId, id);
  if (cur.source !== 'manuel') {
    // Ligne du courtier : lecture seule, SAUF le pays (donnée de l'utilisateur, jamais touchée par la synchro). Tout autre champ envoyé = 403.
    const keys = a && typeof a === 'object' ? Object.keys(a) : [];
    if (keys.length !== 1 || keys[0] !== 'country') throw readOnly();
    const country = cleanCountry(a.country);
    db.prepare('UPDATE trade2_positions SET country = ? WHERE id = ? AND userId = ?').run(country, id, userId);
    return posView(userId, id, now);
  }
  const c = cleanPosition(a || {});
  if (db.prepare('SELECT 1 FROM trade2_positions WHERE userId = ? AND symbol = ? AND accountType = ? AND id <> ?').get(userId, c.symbol, c.accountType, id)) throw new Trade2Error(409, 'Cette valeur existe déjà dans ce compte.');
  tx(() => {
    db.prepare('UPDATE trade2_positions SET symbol = ?, name = ?, sector = ?, country = ?, accountType = ?, currency = ? WHERE id = ? AND userId = ?').run(c.symbol, c.name, c.sector, c.country, c.accountType, c.currency, id, userId);
  });
  return posView(userId, id, now);
}
function removePosition(userId, id) {
  const cur = ownPosition(userId, id);
  if (cur.source !== 'manuel') throw readOnly();
  tx(() => {
    db.prepare('DELETE FROM trade2_positions WHERE id = ? AND userId = ?').run(id, userId); // achats en cascade
    // Prix saisis orphelins : plus aucune position ne porte ce symbole
    db.prepare('DELETE FROM trade2_prices WHERE userId = ? AND symbol = ? AND NOT EXISTS (SELECT 1 FROM trade2_positions WHERE userId = ? AND symbol = ?)').run(userId, cur.symbol, userId, cur.symbol);
  });
  touchLine(userId, undefined);
  return { ok: true };
}
function addPurchase(userId, positionId, a, source, now) {
  const pos = ownPosition(userId, positionId);
  if (pos.source !== 'manuel' && source !== 'questrade') throw readOnly();
  const c = cleanPurchase(a || {}, calc.todayMontreal(now));
  if (db.prepare('SELECT COUNT(*) n FROM trade2_purchases WHERE positionId = ?').get(positionId).n >= MAX_PURCHASES) throw new Trade2Error(409, 'Limite de ' + MAX_PURCHASES + ' achats atteinte.');
  db.prepare('INSERT INTO trade2_purchases (positionId, date, quantity, priceCents, source) VALUES (?, ?, ?, ?, ?)').run(positionId, c.date, c.quantity, c.priceCents, srcOf(source));
  return posView(userId, positionId, now);
}
function updatePurchase(userId, id, a, now) {
  const cur = ownPurchase(userId, id);
  if (cur.source !== 'manuel') throw readOnly();
  const c = cleanPurchase(a || {}, calc.todayMontreal(now));
  db.prepare('UPDATE trade2_purchases SET date = ?, quantity = ?, priceCents = ? WHERE id = ?').run(c.date, c.quantity, c.priceCents, id);
  return posView(userId, cur.positionId, now);
}
function removePurchase(userId, id, now) {
  const cur = ownPurchase(userId, id);
  if (cur.source !== 'manuel') throw readOnly();
  db.prepare('DELETE FROM trade2_purchases WHERE id = ?').run(id);
  return posView(userId, cur.positionId, now);
}
// Prix saisi à la main pour une valeur que le compte détient (un par symbole et par jour).
function setPrice(userId, a0, now) {
  const a = a0 || {};
  const symbol = cleanSymbol(a.symbol);
  if (!db.prepare('SELECT 1 FROM trade2_positions WHERE userId = ? AND symbol = ?').get(userId, symbol)) throw new Trade2Error(404, 'Valeur introuvable.');
  const today = calc.todayMontreal(now);
  if (!calc.isValidDate(a.date) || a.date < '1970-01-01') throw new Trade2Error(400, 'Date invalide.');
  if (a.date > today) throw new Trade2Error(400, 'La date ne peut pas être dans le futur.');
  if (!Number.isInteger(a.priceCents) || a.priceCents <= 0 || a.priceCents > MAX_CENTS) throw new Trade2Error(400, 'Prix invalide.');
  const exists = db.prepare('SELECT 1 FROM trade2_prices WHERE userId = ? AND symbol = ? AND date = ?').get(userId, symbol, a.date);
  if (!exists && db.prepare('SELECT COUNT(*) n FROM trade2_prices WHERE userId = ?').get(userId).n >= MAX_PRICES) throw new Trade2Error(409, 'Limite de prix atteinte.');
  db.prepare('INSERT INTO trade2_prices (userId, symbol, date, priceCents) VALUES (?, ?, ?, ?) ON CONFLICT(userId, symbol, date) DO UPDATE SET priceCents = excluded.priceCents, source = \'manuel\'').run(userId, symbol, a.date, a.priceCents);
  touchLine(userId, now);
  return { symbol, date: a.date, priceCents: a.priceCents };
}

module.exports = { onChange, bulk, Trade2Error, cleanSymbol, loadDividends, MAX_CENTS, noCtl, tx, ACCOUNT_TYPES, SOURCES, OTHER_KINDS, LINE_NAME, LINE_SOURCE, calc, syncPatrimoineLine, recordSnapshot, loadSnapshots, housekeeping, getPortfolio, listPositions, getPosition, getAllocation, getHistory, addPosition, updatePosition, removePosition, addPurchase, updatePurchase, removePurchase, setPrice };
