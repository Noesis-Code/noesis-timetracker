// Trade 2, lot 3 : experts (22 déc. 2026). Fiche : docs/trade/trade2-socle.md (section Experts).
// Comparaison = OPTION personnelle (désactivée par défaut). Un « expert » est un utilisateur qui a activé le partage ; il choisit comment on le suit :
// `invitation` (il accepte chaque personne) ou `code` (quiconque a son code). Un abonné voit les POSITIONS de l'expert (jamais Patrimoine, jeton, synchro, identité).
// Le code (>= 80 bits) n'est jamais stocké en clair ni exporté : seule son empreinte SHA-256 l'est, comparée à temps constant.
const crypto = require('crypto');
const db = require('../../db');
const modules = require('../modules');
const T = require('./index');
const calc = T.calc;
const { Trade2Error } = T;

db.exec(`
CREATE TABLE IF NOT EXISTS trade2_prefs (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  compareEnabled INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trade2_experts (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  displayName TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'invitation',
  codeHash TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trade2_follows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expertId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  consentAt TEXT,
  createdAt TEXT NOT NULL,
  UNIQUE (expertId, followerId)
);
CREATE INDEX IF NOT EXISTS idx_trade2_follows_follower ON trade2_follows(followerId);
`);

const MODES = ['invitation', 'code'];
const MAX_FOLLOWS = 50; // experts suivis par personne
const MAX_FOLLOWERS = 500; // abonnés + demandes par expert
const RATE = { follow: { max: 10, windowMs: 10 * 60e3 } };
const hits = new Map();
function limited(userId, kind, now = Date.now()) {
  const r = RATE[kind], k = kind + ':' + userId;
  const list = (hits.get(k) || []).filter((x) => now - x < r.windowMs);
  if (list.length >= r.max) { hits.set(k, list); return true; }
  list.push(now); hits.set(k, list);
  return false;
}
const resetLimits = () => hits.clear();

const nowIso = () => new Date().toISOString();
const notFound = () => new Trade2Error(404, 'Expert introuvable.');
const unknownCode = () => new Trade2Error(404, 'Code inconnu ou invalide.');

// ---- Code d'accès ----
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symboles sans ambiguïté : 16 caractères = 80 bits
function newCode() {
  const bytes = crypto.randomBytes(16);
  let s = '';
  for (let i = 0; i < 16; i++) s += ALPHA[bytes[i] & 31];
  return 'TR-' + s.match(/.{4}/g).join('-');
}
const normCode = (v) => (typeof v === 'string' ? v.toUpperCase().replace(/[\s-]/g, '') : '');
const hashCode = (v) => crypto.createHash('sha256').update('trade2-expert-code:' + normCode(v)).digest('hex');
function codeMatches(hashHex, code) {
  const a = Buffer.from(hashHex, 'hex'), b = Buffer.from(hashCode(code), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- Préférence ----
function getPrefs(userId) {
  const r = db.prepare('SELECT compareEnabled FROM trade2_prefs WHERE userId = ?').get(userId);
  return { compareEnabled: !!(r && r.compareEnabled) };
}
function setPrefs(userId, body) {
  if (!body || typeof body.compareEnabled !== 'boolean') throw new Trade2Error(400, 'Valeur invalide.');
  db.prepare('INSERT INTO trade2_prefs (userId, compareEnabled, updatedAt) VALUES (?, ?, ?) ON CONFLICT(userId) DO UPDATE SET compareEnabled = excluded.compareEnabled, updatedAt = excluded.updatedAt')
    .run(userId, body.compareEnabled ? 1 : 0, nowIso());
  return getPrefs(userId);
}
function requireCompare(userId) {
  if (!getPrefs(userId).compareEnabled) throw new Trade2Error(403, 'La comparaison avec des experts est désactivée.', 'compare_off');
}

// ---- Côté expert ----
function cleanName(v) {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!s || s.length > 40 || /[\u0000-\u001f\u007f]/.test(s)) throw new Trade2Error(400, 'Nom d’affichage invalide (1 à 40 caractères).');
  return s;
}
function settingsView(userId, code) {
  const e = db.prepare('SELECT displayName, mode, createdAt FROM trade2_experts WHERE userId = ?').get(userId);
  if (!e) return { enabled: false };
  const c = (st) => db.prepare('SELECT COUNT(*) AS n FROM trade2_follows WHERE expertId = ? AND status = ?').get(userId, st).n;
  const out = { enabled: true, displayName: e.displayName, mode: e.mode, followersCount: c('accepted'), pendingCount: c('pending') };
  if (code) out.code = code; // en clair une seule fois (création ou régénération)
  return out;
}
function getExpertSettings(userId) { return settingsView(userId); }
function putExpertSettings(userId, b) {
  b = b || {};
  const cur = db.prepare('SELECT mode FROM trade2_experts WHERE userId = ?').get(userId);
  if (b.enabled === false) {
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM trade2_follows WHERE expertId = ?').run(userId);
      db.prepare('DELETE FROM trade2_experts WHERE userId = ?').run(userId);
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
    return { enabled: false };
  }
  if (b.mode !== undefined && !MODES.includes(b.mode)) throw new Trade2Error(400, 'Mode invalide.');
  if (!cur) {
    if (b.enabled !== true) throw new Trade2Error(400, 'Activez d’abord le partage expert.');
    if (b.consent !== true) throw new Trade2Error(400, 'Le consentement est requis pour partager vos positions.');
    const name = cleanName(b.displayName), code = newCode();
    db.prepare('INSERT INTO trade2_experts (userId, displayName, mode, codeHash, createdAt) VALUES (?, ?, ?, ?, ?)').run(userId, name, b.mode || 'invitation', hashCode(code), nowIso());
    return settingsView(userId, code);
  }
  let code = null;
  if (b.displayName !== undefined) db.prepare('UPDATE trade2_experts SET displayName = ? WHERE userId = ?').run(cleanName(b.displayName), userId);
  if (b.mode !== undefined) db.prepare('UPDATE trade2_experts SET mode = ? WHERE userId = ?').run(b.mode, userId);
  if (b.regenerateCode === true) { code = newCode(); db.prepare('UPDATE trade2_experts SET codeHash = ? WHERE userId = ?').run(hashCode(code), userId); }
  return settingsView(userId, code);
}
function listFollowers(userId) {
  return { followers: db.prepare(`SELECT f.id, f.status, f.consentAt, f.createdAt, u.name, u.lastName FROM trade2_follows f JOIN users u ON u.id = f.followerId WHERE f.expertId = ? ORDER BY f.id`).all(userId)
    .map((r) => ({ id: r.id, status: r.status, name: [r.name, r.lastName].filter(Boolean).join(' '), consentAt: r.consentAt, requestedAt: r.createdAt })) };
}
function ownFollow(expertId, id) {
  const r = db.prepare('SELECT id, status FROM trade2_follows WHERE id = ? AND expertId = ?').get(id, expertId);
  if (!r) throw new Trade2Error(404, 'Abonné introuvable.');
  return r;
}
function acceptFollower(expertId, id) {
  const r = ownFollow(expertId, id);
  if (r.status !== 'accepted') db.prepare("UPDATE trade2_follows SET status = 'accepted', consentAt = ? WHERE id = ?").run(nowIso(), id);
  return listFollowers(expertId);
}
function refuseFollower(expertId, id) {
  const r = ownFollow(expertId, id);
  if (r.status !== 'pending') throw new Trade2Error(409, 'Cette personne vous suit déjà ; utilisez le retrait.');
  db.prepare('DELETE FROM trade2_follows WHERE id = ?').run(id);
  return listFollowers(expertId);
}
function removeFollower(expertId, id) { ownFollow(expertId, id); db.prepare('DELETE FROM trade2_follows WHERE id = ?').run(id); return listFollowers(expertId); }

// ---- Côté abonné ----
const expertActive = (expertId) => { try { return modules.isEnabled(expertId, 'trade2'); } catch (e) { return false; } };
function listExperts(userId) {
  requireCompare(userId);
  const rows = db.prepare(`SELECT f.status, f.consentAt, f.createdAt, e.userId AS expertId, e.displayName FROM trade2_follows f JOIN trade2_experts e ON e.userId = f.expertId WHERE f.followerId = ? ORDER BY f.id`).all(userId);
  const map = (r) => ({ id: r.expertId, displayName: r.displayName, consentAt: r.consentAt, requestedAt: r.createdAt });
  return { experts: rows.filter((r) => r.status === 'accepted' && expertActive(r.expertId)).map(map), pending: rows.filter((r) => r.status === 'pending').map(map) };
}
function follow(userId, b) {
  requireCompare(userId);
  b = b || {};
  const count = db.prepare('SELECT COUNT(*) AS n FROM trade2_follows WHERE followerId = ?').get(userId).n;
  let expert = null;
  if (typeof b.code === 'string') {
    // Parcours complet de toutes les empreintes (temps constant), réponse uniforme si aucune ne correspond.
    for (const e of db.prepare('SELECT userId, mode, codeHash FROM trade2_experts').all()) if (codeMatches(e.codeHash, b.code) && !expert) expert = e;
    if (!expert || expert.mode !== 'code' || expert.userId === userId || !expertActive(expert.userId)) throw unknownCode();
  } else if (typeof b.expertId === 'string' && /^[\w.-]{1,64}$/.test(b.expertId)) {
    expert = db.prepare('SELECT userId, mode FROM trade2_experts WHERE userId = ?').get(b.expertId);
    if (!expert || expert.mode !== 'invitation' || expert.userId === userId || !expertActive(expert.userId)) throw notFound();
  } else throw new Trade2Error(400, 'Indiquez un code ou un expert.');
  const cur = db.prepare('SELECT status FROM trade2_follows WHERE expertId = ? AND followerId = ?').get(expert.userId, userId);
  const accepted = expert.mode === 'code'; // le code remis par l'expert vaut son consentement ; en invitation, il accepte lui-même
  if (!cur) {
    if (count >= MAX_FOLLOWS) throw new Trade2Error(400, 'Nombre maximal d’experts suivis atteint.');
    if (db.prepare('SELECT COUNT(*) AS n FROM trade2_follows WHERE expertId = ?').get(expert.userId).n >= MAX_FOLLOWERS) throw unknownCode();
    const t = nowIso();
    db.prepare('INSERT INTO trade2_follows (expertId, followerId, status, consentAt, createdAt) VALUES (?, ?, ?, ?, ?)').run(expert.userId, userId, accepted ? 'accepted' : 'pending', accepted ? t : null, t);
  } else if (cur.status === 'pending' && accepted) {
    db.prepare("UPDATE trade2_follows SET status = 'accepted', consentAt = ? WHERE expertId = ? AND followerId = ?").run(nowIso(), expert.userId, userId);
  }
  const st = db.prepare('SELECT status FROM trade2_follows WHERE expertId = ? AND followerId = ?').get(expert.userId, userId).status;
  const e = db.prepare('SELECT displayName FROM trade2_experts WHERE userId = ?').get(expert.userId);
  return { id: expert.userId, displayName: e.displayName, status: st };
}
function unfollow(userId, expertId) {
  requireCompare(userId);
  const r = db.prepare('DELETE FROM trade2_follows WHERE expertId = ? AND followerId = ?').run(expertId, userId);
  if (!r.changes) throw notFound();
  return listExperts(userId);
}
// Accès : option activée, abonnement ACCEPTÉ, expert toujours actif. Tout le reste = 404 uniforme (aucun indice sur l'existence).
function access(userId, expertId) {
  requireCompare(userId);
  const f = db.prepare("SELECT 1 FROM trade2_follows WHERE expertId = ? AND followerId = ? AND status = 'accepted'").get(expertId, userId);
  const e = f && db.prepare('SELECT displayName FROM trade2_experts WHERE userId = ?').get(expertId);
  if (!e || !expertActive(expertId)) throw notFound();
  return e;
}

// ---- Données d'un portefeuille (positions seulement, une ligne par symbole tous comptes confondus) ----
function holdings(userId, now) {
  const today = calc.todayMontreal(now);
  const poss = db.prepare('SELECT id, symbol, name, sector FROM trade2_positions WHERE userId = ? ORDER BY id').all(userId);
  const buys = db.prepare('SELECT u.positionId, u.date, u.quantity, u.priceCents FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE p.userId = ? ORDER BY u.date, u.id').all(userId);
  const prices = db.prepare('SELECT symbol, date, priceCents FROM trade2_prices WHERE userId = ? ORDER BY symbol, date').all(userId);
  const merged = new Map();
  for (const p of poss) {
    if (!merged.has(p.symbol)) merged.set(p.symbol, { id: p.id, symbol: p.symbol, name: p.name, sector: p.sector || 'Autre', accountType: '', currency: 'CAD', source: '', purchases: [] });
    buys.filter((u) => u.positionId === p.id).forEach((u) => merged.get(p.symbol).purchases.push({ id: 0, date: u.date, quantity: u.quantity, priceCents: u.priceCents, source: '' }));
  }
  const list = [...merged.values()];
  list.forEach((m) => m.purchases.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));
  const lines = calc.timelines(list, prices);
  const stats = list.filter((m) => m.purchases.some((u) => u.date <= today)).map((m) => ({ pos: m, s: calc.positionStats(m, lines.get(m.symbol), today) })).filter((x) => x.s.valueCents > 0);
  const pcts = calc.percentages(stats.map((x) => x.s.valueCents));
  const rows = stats.map((x, i) => ({ symbol: x.s.symbol, name: x.s.name, sector: x.s.sector, weightPct: pcts[i], valueCents: x.s.valueCents, quantity: x.s.quantity, priceCents: x.s.priceCents,
    avgPriceCents: x.s.avgPriceCents, costCents: x.s.costCents, gainCents: x.s.gainCents, performancePct: x.s.performancePct, _pos: x.pos }));
  rows.sort((a, b) => b.weightPct - a.weightPct || b.valueCents - a.valueCents || (a.symbol < b.symbol ? -1 : 1));
  const totalCents = rows.reduce((t, r) => t + r.valueCents, 0);
  const sec = new Map();
  rows.forEach((r) => sec.set(r.sector, (sec.get(r.sector) || 0) + r.valueCents));
  const secList = [...sec.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const sp = calc.percentages(secList.map((x) => x[1]));
  const sectors = secList.map((x, i) => ({ sector: x[0], valueCents: x[1], pct: sp[i] }));
  return { asOf: today, totalCents, rows, sectors };
}
const pub = (r) => ({ symbol: r.symbol, name: r.name, sector: r.sector, weightPct: r.weightPct, valueCents: r.valueCents, quantity: r.quantity, priceCents: r.priceCents,
  avgPriceCents: r.avgPriceCents, costCents: r.costCents, gainCents: r.gainCents, performancePct: r.performancePct });

function expertPortfolio(userId, expertId, now) {
  const e = access(userId, expertId);
  const h = holdings(expertId, now);
  return { expert: { id: expertId, displayName: e.displayName }, currency: 'CAD', asOf: h.asOf, totalCents: h.totalCents, sectors: h.sectors, positions: h.rows.map(pub) };
}
function expertPosition(userId, expertId, symbol, now) {
  const e = access(userId, expertId);
  const sym = typeof symbol === 'string' ? symbol.trim().toUpperCase() : '';
  const h = holdings(expertId, now);
  const r = /^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(sym) && h.rows.find((x) => x.symbol === sym);
  if (!r) throw new Trade2Error(404, 'Position introuvable.');
  const today = h.asOf;
  return Object.assign({ expert: { id: expertId, displayName: e.displayName } }, pub(r), {
    purchases: r._pos.purchases.filter((u) => u.date <= today).map((u) => ({ date: u.date, quantity: u.quantity, priceCents: u.priceCents })),
  });
}

// ---- Comparaison : moi (userId) contre l'expert ----
const r2 = (x) => Math.round(x * 100) / 100;
function compare(userId, expertId, now) {
  const e = access(userId, expertId);
  const me = holdings(userId, now), ex = holdings(expertId, now);
  const secs = [...new Set([...me.sectors.map((s) => s.sector), ...ex.sectors.map((s) => s.sector)])];
  const pctOf = (h, k) => (h.sectors.find((s) => s.sector === k) || { pct: 0 }).pct;
  const bySector = secs.map((k) => ({ sector: k, myPct: pctOf(me, k), expertPct: pctOf(ex, k), diffPoints: r2(pctOf(me, k) - pctOf(ex, k)) }))
    .sort((a, b) => Math.abs(b.diffPoints) - Math.abs(a.diffPoints) || (a.sector < b.sector ? -1 : 1));
  const gap = r2(bySector.reduce((t, s) => t + Math.abs(s.diffPoints), 0) / 2);
  const exMap = new Map(ex.rows.map((r) => [r.symbol, r]));
  const mine = me.rows.map((r) => {
    const x = exMap.get(r.symbol);
    return { symbol: r.symbol, name: r.name, sector: r.sector, myPct: r.weightPct, expertPct: x ? x.weightPct : 0, diffPoints: r2(r.weightPct - (x ? x.weightPct : 0)), expertHolds: !!x };
  });
  const both = mine.filter((r) => r.expertHolds).sort((a, b) => Math.abs(a.diffPoints) - Math.abs(b.diffPoints) || (a.symbol < b.symbol ? -1 : 1));
  const only = mine.filter((r) => !r.expertHolds).sort((a, b) => b.myPct - a.myPct || (a.symbol < b.symbol ? -1 : 1));
  return { expert: { id: expertId, displayName: e.displayName }, asOf: me.asOf, globalGapPct: gap, bySector, byValue: both.concat(only) };
}

module.exports = { MODES, newCode, hashCode, limited, resetLimits, getPrefs, setPrefs, getExpertSettings, putExpertSettings, listFollowers, acceptFollower, refuseFollower, removeFollower,
  listExperts, follow, unfollow, expertPortfolio, expertPosition, compare };
