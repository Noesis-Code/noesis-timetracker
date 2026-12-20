// Patrimoine (volet Capital, pages « Comptes et actifs » et « Collecter / Partager / Reçus », 20 déc. 2026, décision d'Émilien).
// Données PERSONNELLES du compte (userId, jamais d'activité) : comptes bancaires, placements et actifs libres (or, pièces, autres),
// saisis à la main ou importés d'un fichier CSV. Aucune connexion à un agrégateur (aucune dépense décidée).
// Partage : une personne + un NIVEAU (« total » = tous les chiffres, « pct » = cash et % par compte, AUCUN montant) + les comptes cochés.
// Consentement explicite et daté (consentAt) ; chacun garde le contrôle : le propriétaire change ou retire, le destinataire peut aussi se retirer.
// Les pourcentages se calculent sur les seuls comptes partagés. Le serveur ne renvoie JAMAIS un montant au niveau « pct ». Rien n'est journalisé (Loi 25).
const db = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS patrimoine_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  qty REAL,
  valueCents INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manuel',
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_patrimoine_accounts_user ON patrimoine_accounts(userId);
CREATE TABLE IF NOT EXISTS patrimoine_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  toUserId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level TEXT NOT NULL,
  consentAt TEXT NOT NULL,
  UNIQUE (ownerId, toUserId)
);
CREATE INDEX IF NOT EXISTS idx_patrimoine_shares_to ON patrimoine_shares(toUserId);
CREATE TABLE IF NOT EXISTS patrimoine_share_accounts (
  shareId INTEGER NOT NULL REFERENCES patrimoine_shares(id) ON DELETE CASCADE,
  accountId INTEGER NOT NULL REFERENCES patrimoine_accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (shareId, accountId)
);
`);

function tx(fn) {
  db.exec('BEGIN');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}
class PatrimoineError extends Error { constructor(status, message) { super(message); this.status = status; } }
const KINDS = ['bank', 'invest', 'or', 'pieces', 'autre'];
const MAX_CENTS = 100000000000; // 1 G$
const MAX_ACCOUNTS = 200;

const view = (r) => ({ id: r.id, name: r.name, kind: r.kind, qty: r.qty, valueCents: r.valueCents, source: r.source });
function listAccounts(userId) { return db.prepare('SELECT * FROM patrimoine_accounts WHERE userId = ? ORDER BY id').all(userId).map(view); }

function clean(a) {
  const name = typeof a.name === 'string' ? a.name.trim() : '';
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) throw new PatrimoineError(400, 'Nom invalide.');
  if (!KINDS.includes(a.kind)) throw new PatrimoineError(400, 'Type invalide.');
  const v = a.valueCents === undefined || a.valueCents === null ? 0 : a.valueCents;
  if (!Number.isInteger(v) || v < 0 || v > MAX_CENTS) throw new PatrimoineError(400, 'Valeur invalide.');
  let qty = null;
  if (a.qty !== undefined && a.qty !== null && a.qty !== '') {
    qty = Number(a.qty);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1e9) throw new PatrimoineError(400, 'Quantité invalide.');
  }
  return { name, kind: a.kind, qty, valueCents: v };
}
function addAccount(userId, a, source) {
  if (db.prepare('SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = ?').get(userId).n >= MAX_ACCOUNTS) throw new PatrimoineError(409, 'Limite de ' + MAX_ACCOUNTS + ' comptes atteinte.');
  const c = clean(a);
  const info = db.prepare('INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(userId, c.name, c.kind, c.qty, c.valueCents, source === 'import' ? 'import' : 'manuel', new Date().toISOString());
  return view(db.prepare('SELECT * FROM patrimoine_accounts WHERE id = ?').get(Number(info.lastInsertRowid)));
}
function importRows(userId, rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ACCOUNTS) throw new PatrimoineError(400, 'Fichier invalide.');
  const cleaned = rows.map(clean); // tout ou rien : une ligne invalide refuse l'ensemble
  const n = db.prepare('SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = ?').get(userId).n;
  if (n + cleaned.length > MAX_ACCOUNTS) throw new PatrimoineError(409, 'Limite de ' + MAX_ACCOUNTS + ' comptes atteinte.');
  const ins = db.prepare('INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES (?, ?, ?, ?, ?, \'import\', ?)');
  const now = new Date().toISOString();
  tx(() => cleaned.forEach((c) => ins.run(userId, c.name, c.kind, c.qty, c.valueCents, now)));
  return listAccounts(userId);
}
function updateAccount(userId, id, a) {
  const c = clean(a);
  const r = db.prepare('UPDATE patrimoine_accounts SET name = ?, kind = ?, qty = ?, valueCents = ? WHERE id = ? AND userId = ?').run(c.name, c.kind, c.qty, c.valueCents, id, userId);
  if (!r.changes) throw new PatrimoineError(404, 'Compte introuvable.');
  return view(db.prepare('SELECT * FROM patrimoine_accounts WHERE id = ?').get(id));
}
function removeAccount(userId, id) {
  const r = db.prepare('DELETE FROM patrimoine_accounts WHERE id = ? AND userId = ?').run(id, userId); // le retrait sort aussi le compte de tout partage (cascade)
  if (!r.changes) throw new PatrimoineError(404, 'Compte introuvable.');
  return { ok: true };
}

// ---- Aide « Noèsis » à la saisie d'un actif libre : proposition locale (aucun appel externe), jamais enregistrée sans validation. ----
// « 10 pièces d'or Maple Leaf 1 oz » -> type pièces, quantité 10, nom. La valeur n'est JAMAIS inventée : aucun cours n'est connu, elle reste à saisir.
function suggest(text) {
  const t = typeof text === 'string' ? text.trim().slice(0, 200) : '';
  if (!t) throw new PatrimoineError(400, 'Décrivez l’actif.');
  const low = t.toLowerCase();
  let kind = 'autre';
  if (/pi[èe]ces?|maple|krugerrand|lingotin|monnaie/.test(low)) kind = 'pieces';
  else if (/\bor\b|lingot|gold/.test(low)) kind = 'or';
  const m = t.match(/^\s*(\d+(?:[.,]\d+)?)\s+(?!oz\b|g\b|kg\b)/i);
  const qty = m ? Number(m[1].replace(',', '.')) : null;
  let name = (m ? t.slice(m[0].length) : t).replace(/\s+/g, ' ').trim().slice(0, 80);
  name = name.charAt(0).toUpperCase() + name.slice(1);
  return { name, kind, qty: qty && qty > 0 ? qty : null, valueCents: null };
}

// ---- Partage ----
function ownShares(userId) {
  return db.prepare(`SELECT s.id, s.toUserId, s.level, s.consentAt, u.name, u.lastName FROM patrimoine_shares s JOIN users u ON u.id = s.toUserId WHERE s.ownerId = ? ORDER BY s.id`).all(userId).map((s) => ({
    id: s.id, toUserId: s.toUserId, name: [s.name, s.lastName].filter(Boolean).join(' '), level: s.level, consentAt: s.consentAt,
    accountIds: db.prepare('SELECT accountId FROM patrimoine_share_accounts WHERE shareId = ? ORDER BY accountId').all(s.id).map((r) => r.accountId),
  }));
}
// Personnes proposées : abonnements acceptés dans les deux sens (mécanisme de Communauté), jamais un bloqué.
function people(userId) {
  return db.prepare(`SELECT DISTINCT u.id AS userId, u.name AS name, u.lastName AS lastName FROM follows f JOIN users u ON u.id = CASE WHEN f.followerId = ? THEN f.followeeId ELSE f.followerId END
    WHERE f.status = 'accepted' AND (f.followerId = ? OR f.followeeId = ?) AND u.id <> ?
    AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blockerId = ? AND b.blockedId = u.id) OR (b.blockerId = u.id AND b.blockedId = ?)) ORDER BY u.name COLLATE NOCASE`)
    .all(userId, userId, userId, userId, userId, userId).map((r) => ({ userId: r.userId, name: [r.name, r.lastName].filter(Boolean).join(' ') }));
}
function setShare(userId, body) {
  const { toUserId, level, accountIds, consent } = body || {};
  if (consent !== true) throw new PatrimoineError(400, 'Le consentement est requis.');
  if (level !== 'total' && level !== 'pct') throw new PatrimoineError(400, 'Niveau invalide.');
  if (!Array.isArray(accountIds) || !accountIds.length || accountIds.length > MAX_ACCOUNTS || !accountIds.every((i) => Number.isInteger(i))) throw new PatrimoineError(400, 'Cochez au moins un compte.');
  if (typeof toUserId !== 'string' || !people(userId).some((p) => p.userId === toUserId)) throw new PatrimoineError(400, 'Personne invalide.');
  const mine = new Set(listAccounts(userId).map((a) => a.id));
  const ids = [...new Set(accountIds)];
  if (!ids.every((i) => mine.has(i))) throw new PatrimoineError(400, 'Compte invalide.');
  const now = new Date().toISOString();
  tx(() => {
    let s = db.prepare('SELECT id, level FROM patrimoine_shares WHERE ownerId = ? AND toUserId = ?').get(userId, toUserId);
    if (!s) s = { id: Number(db.prepare('INSERT INTO patrimoine_shares (ownerId, toUserId, level, consentAt) VALUES (?, ?, ?, ?)').run(userId, toUserId, level, now).lastInsertRowid) };
    else db.prepare('UPDATE patrimoine_shares SET level = ?, consentAt = ? WHERE id = ?').run(level, now, s.id); // le consentement est daté de la dernière décision
    db.prepare('DELETE FROM patrimoine_share_accounts WHERE shareId = ?').run(s.id);
    const ins = db.prepare('INSERT INTO patrimoine_share_accounts (shareId, accountId) VALUES (?, ?)');
    ids.forEach((i) => ins.run(s.id, i));
  });
  return ownShares(userId);
}
// Retrait : le propriétaire OU le destinataire peut le faire, à tout moment, sans l'autre.
function removeShare(userId, id) {
  const r = db.prepare('DELETE FROM patrimoine_shares WHERE id = ? AND (ownerId = ? OR toUserId = ?)').run(id, userId, userId);
  if (!r.changes) throw new PatrimoineError(404, 'Partage introuvable.');
  return { ok: true };
}
// Reçus : « total » = comptes et montants ; « pct » = cash et % de chaque compte sur les seuls comptes partagés, AUCUN montant.
function received(userId) {
  return db.prepare(`SELECT s.id, s.ownerId, s.level, s.consentAt, u.name, u.lastName FROM patrimoine_shares s JOIN users u ON u.id = s.ownerId WHERE s.toUserId = ? ORDER BY s.id`).all(userId).map((s) => {
    const accs = db.prepare('SELECT a.* FROM patrimoine_share_accounts x JOIN patrimoine_accounts a ON a.id = x.accountId WHERE x.shareId = ? ORDER BY a.id').all(s.id);
    const sum = accs.reduce((t, a) => t + a.valueCents, 0);
    const out = { id: s.id, name: [s.name, s.lastName].filter(Boolean).join(' '), level: s.level, consentAt: s.consentAt };
    const pct = (v) => (sum > 0 ? Math.round(v / sum * 1000) / 10 : 0);
    if (s.level === 'total') { out.total = sum; out.accounts = accs.map((a) => ({ name: a.name, kind: a.kind, qty: a.qty, valueCents: a.valueCents })); }
    else {
      out.cashPct = pct(accs.filter((a) => a.kind === 'bank').reduce((t, a) => t + a.valueCents, 0));
      out.accounts = accs.map((a) => ({ name: a.name, kind: a.kind, pct: pct(a.valueCents) }));
    }
    return out;
  });
}

module.exports = { PatrimoineError, KINDS, listAccounts, addAccount, importRows, updateAccount, removeAccount, suggest, ownShares, people, setShare, removeShare, received };
