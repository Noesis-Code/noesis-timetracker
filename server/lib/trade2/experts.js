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
  publicId TEXT,
  createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trade2_follows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expertId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  consentAt TEXT,
  followerConsentAt TEXT,
  createdAt TEXT NOT NULL,
  UNIQUE (expertId, followerId)
);
CREATE INDEX IF NOT EXISTS idx_trade2_follows_follower ON trade2_follows(followerId);
`);

// Migrations additives (tables créées avant publicId / followerConsentAt).
const hasCol = (t, c) => db.prepare('PRAGMA table_info(' + t + ')').all().some((r) => r.name === c);
if (!hasCol('trade2_experts', 'publicId')) db.exec('ALTER TABLE trade2_experts ADD COLUMN publicId TEXT');
if (!hasCol('trade2_follows', 'followerConsentAt')) db.exec('ALTER TABLE trade2_follows ADD COLUMN followerConsentAt TEXT');
const PUB_ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
function newPublicId() {
  for (;;) {
    const b = crypto.randomBytes(12);
    let id = '';
    for (let i = 0; i < 12; i++) id += PUB_ALPHA[b[i] % PUB_ALPHA.length];
    if (!db.prepare('SELECT 1 FROM trade2_experts WHERE publicId = ?').get(id)) return id;
  }
}
db.prepare('SELECT userId FROM trade2_experts WHERE publicId IS NULL').all().forEach((r) => db.prepare('UPDATE trade2_experts SET publicId = ? WHERE userId = ?').run(newPublicId(), r.userId));
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_trade2_experts_public ON trade2_experts(publicId)');
// Lot 7a (23 déc. 2026) : mode expert contrôlé. Colonnes additives et idempotentes ; les valeurs par défaut sont les plus sûres (rien de masqué par liste, pourcentages seulement, 24 h de délai).
for (const [c, def] of [['hiddenSymbols', "TEXT NOT NULL DEFAULT '[]'"], ['hiddenSectors', "TEXT NOT NULL DEFAULT '[]'"], ['showAmounts', 'INTEGER NOT NULL DEFAULT 0'],
  ['delayHours', 'INTEGER NOT NULL DEFAULT 24'], ['exposureAckAt', 'TEXT'], ['exposureAckVersion', 'INTEGER']]) {
  if (!hasCol('trade2_experts', c)) db.exec('ALTER TABLE trade2_experts ADD COLUMN ' + c + ' ' + def);
}
// Lot 8a (24 déc. 2026) : synchronisation automatique quotidienne, OPT-IN (défaut faux) ; `autoSyncDate` = dernier jour (America/Montreal) où la tâche l'a lancée pour ce compte.
if (!hasCol('trade2_prefs', 'autoSync')) db.exec('ALTER TABLE trade2_prefs ADD COLUMN autoSync INTEGER NOT NULL DEFAULT 0');
if (!hasCol('trade2_prefs', 'autoSyncDate')) db.exec('ALTER TABLE trade2_prefs ADD COLUMN autoSyncDate TEXT');
const expertByPublic = (pid) => db.prepare('SELECT userId, displayName, mode FROM trade2_experts WHERE publicId = ?').get(typeof pid === 'string' ? pid : '');

const MODES = ['invitation', 'code'];
// Version du texte d'avertissement affiché avant tout partage plus exposé ; la changer exige une nouvelle reconnaissance de chaque expert.
const EXPOSURE_ACK_VERSION = 1;
const MAX_HIDDEN = 200; // symboles ou secteurs masqués, par liste
const MAX_DELAY_HOURS = 720;
const DEFAULT_DELAY_HOURS = 24;
const MAX_FOLLOWS = 50; // experts suivis par personne
const MAX_FOLLOWERS = 500; // abonnés + demandes par expert
const RATE = { follow: { max: 10, windowMs: 10 * 60e3 } };
const hits = new Map();
function limited(userId, kind, now = Date.now()) {
  const r = RATE[kind], k = kind + ':' + userId;
  for (const [key, l] of hits) if (!l.some((x) => now - x < r.windowMs)) hits.delete(key); // purge des clés expirées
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
  const r = db.prepare('SELECT compareEnabled, autoSync FROM trade2_prefs WHERE userId = ?').get(userId);
  return { compareEnabled: !!(r && r.compareEnabled), autoSync: !!(r && r.autoSync) };
}
// Corps : { compareEnabled?: booléen, autoSync?: booléen } ; au moins une clé, chacune booléenne ; une clé absente garde sa valeur.
function setPrefs(userId, body) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const hasC = b.compareEnabled !== undefined, hasA = b.autoSync !== undefined;
  if ((!hasC && !hasA) || (hasC && typeof b.compareEnabled !== 'boolean') || (hasA && typeof b.autoSync !== 'boolean')) throw new Trade2Error(400, 'Valeur invalide.');
  const cur = getPrefs(userId);
  db.prepare('INSERT INTO trade2_prefs (userId, compareEnabled, autoSync, updatedAt) VALUES (?, ?, ?, ?) ON CONFLICT(userId) DO UPDATE SET compareEnabled = excluded.compareEnabled, autoSync = excluded.autoSync, updatedAt = excluded.updatedAt')
    .run(userId, (hasC ? b.compareEnabled : cur.compareEnabled) ? 1 : 0, (hasA ? b.autoSync : cur.autoSync) ? 1 : 0, nowIso());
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
const parseList = (v) => { try { const a = JSON.parse(v); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []; } catch (e) { return []; } };
const key = (v) => String(v).trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); // insensible à la casse ET aux accents (« Energie » masque « Énergie »)
function cleanHidden(v, kind) {
  if (!Array.isArray(v) || v.length > MAX_HIDDEN) throw new Trade2Error(400, kind === 'symbol' ? 'Liste de positions masquées invalide (200 au plus).' : 'Liste de secteurs masqués invalide (200 au plus).');
  const seen = new Set(), out = [];
  for (const x of v) {
    let s;
    if (kind === 'symbol') s = T.cleanSymbol(x);
    else {
      s = typeof x === 'string' ? x.trim() : '';
      if (!s || s.length > 40 || /[\u0000-\u001f\u007f]/.test(s)) throw new Trade2Error(400, 'Secteur masqué invalide.');
    }
    if (!seen.has(key(s))) { seen.add(key(s)); out.push(s); }
  }
  return out;
}
const cleanDelay = (v) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_DELAY_HOURS) throw new Trade2Error(400, 'Le délai doit être un nombre entier d’heures, de 0 à 720.');
  return v;
};
// Réglages d'exposition EFFECTIFS : sans reconnaissance de la version courante, valeurs sûres (pourcentages seulement, délai d'au moins 24 h) ; les masquages restent appliqués.
const ackValid = (e) => !!e.exposureAckAt && e.exposureAckVersion === EXPOSURE_ACK_VERSION;
function effective(e) {
  const ok = ackValid(e);
  return { hiddenSymbols: parseList(e.hiddenSymbols), hiddenSectors: parseList(e.hiddenSectors), showAmounts: ok && !!e.showAmounts, delayHours: ok ? e.delayHours : Math.max(e.delayHours, DEFAULT_DELAY_HOURS) };
}
function settingsView(userId, code) {
  const e = db.prepare('SELECT displayName, mode, publicId, createdAt, hiddenSymbols, hiddenSectors, showAmounts, delayHours, exposureAckAt, exposureAckVersion FROM trade2_experts WHERE userId = ?').get(userId);
  if (!e) return { enabled: false, exposureAckVersion: EXPOSURE_ACK_VERSION };
  const c = (st) => db.prepare('SELECT COUNT(*) AS n FROM trade2_follows WHERE expertId = ? AND status = ?').get(userId, st).n;
  const out = { enabled: true, publicId: e.publicId, displayName: e.displayName, mode: e.mode, followersCount: c('accepted'), pendingCount: c('pending'),
    hiddenSymbols: parseList(e.hiddenSymbols), hiddenSectors: parseList(e.hiddenSectors), showAmounts: !!e.showAmounts, delayHours: e.delayHours,
    exposureAckVersion: EXPOSURE_ACK_VERSION, acknowledgedVersion: e.exposureAckVersion, acknowledgedAt: e.exposureAckAt, ackRequired: !ackValid(e), effectiveShowAmounts: effective(e).showAmounts, effectiveDelayHours: effective(e).delayHours };
  if (code) out.code = code; // en clair une seule fois (création ou régénération)
  return out;
}
function getExpertSettings(userId) { return settingsView(userId); }
function putExpertSettings(userId, b) {
  b = b || {};
  const cur = db.prepare('SELECT mode, showAmounts, delayHours FROM trade2_experts WHERE userId = ?').get(userId);
  if (b.enabled === false) {
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM trade2_follows WHERE expertId = ?').run(userId);
      db.prepare('DELETE FROM trade2_experts WHERE userId = ?').run(userId);
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
    return { enabled: false, exposureAckVersion: EXPOSURE_ACK_VERSION };
  }
  if (b.mode !== undefined && !MODES.includes(b.mode)) throw new Trade2Error(400, 'Mode invalide.');
  if (b.showAmounts !== undefined && typeof b.showAmounts !== 'boolean') throw new Trade2Error(400, 'Valeur invalide pour l’affichage des montants.');
  const hs = b.hiddenSymbols !== undefined ? cleanHidden(b.hiddenSymbols, 'symbol') : undefined;
  const hc = b.hiddenSectors !== undefined ? cleanHidden(b.hiddenSectors, 'sector') : undefined;
  const delay = b.delayHours !== undefined ? cleanDelay(b.delayHours) : undefined;
  // Reconnaissance : validée dès qu'elle est fournie, exigée pour tout ce qui expose davantage.
  const ackGiven = b.exposureAck === true && b.exposureAckVersion === EXPOSURE_ACK_VERSION;
  if ((b.exposureAck !== undefined || b.exposureAckVersion !== undefined) && !ackGiven) throw new Trade2Error(400, 'Reconnaissance invalide : cochez l’avertissement affiché (version ' + EXPOSURE_ACK_VERSION + ').', 'exposure_ack');
  const needsAck = !cur || (b.mode === 'code' && cur.mode !== 'code') || (b.showAmounts === true && !cur.showAmounts) || (delay !== undefined && delay < cur.delayHours);
  if (needsAck && !ackGiven) throw new Trade2Error(400, 'Vous devez d’abord reconnaître l’avertissement sur ce que vos abonnés pourront voir (version ' + EXPOSURE_ACK_VERSION + ') pour activer ou élargir le partage.', 'exposure_ack');
  if (!cur) {
    if (b.enabled !== true) throw new Trade2Error(400, 'Activez d’abord le partage expert.');
    if (b.consent !== true) throw new Trade2Error(400, 'Le consentement est requis pour partager vos positions.');
    const name = cleanName(b.displayName), code = newCode();
    db.prepare('INSERT INTO trade2_experts (userId, displayName, mode, codeHash, publicId, createdAt, hiddenSymbols, hiddenSectors, showAmounts, delayHours, exposureAckAt, exposureAckVersion) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(userId, name, b.mode || 'invitation', hashCode(code), newPublicId(), nowIso(), JSON.stringify(hs || []), JSON.stringify(hc || []), b.showAmounts === true ? 1 : 0, delay === undefined ? DEFAULT_DELAY_HOURS : delay, nowIso(), EXPOSURE_ACK_VERSION);
    return settingsView(userId, code);
  }
  let code = null;
  const name = b.displayName !== undefined ? cleanName(b.displayName) : undefined;
  db.exec('BEGIN');
  try {
    const up = (col, val) => db.prepare('UPDATE trade2_experts SET ' + col + ' = ? WHERE userId = ?').run(val, userId);
    if (name !== undefined) up('displayName', name);
    if (b.mode !== undefined) up('mode', b.mode);
    if (hs !== undefined) up('hiddenSymbols', JSON.stringify(hs));
    if (hc !== undefined) up('hiddenSectors', JSON.stringify(hc));
    if (b.showAmounts !== undefined) up('showAmounts', b.showAmounts ? 1 : 0);
    if (delay !== undefined) up('delayHours', delay);
    if (ackGiven) db.prepare('UPDATE trade2_experts SET exposureAckAt = ?, exposureAckVersion = ? WHERE userId = ?').run(nowIso(), EXPOSURE_ACK_VERSION, userId);
    if (b.regenerateCode === true) { code = newCode(); db.prepare('UPDATE trade2_experts SET codeHash = ?, publicId = ? WHERE userId = ?').run(hashCode(code), newPublicId(), userId); }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
  return settingsView(userId, code);
}
function listFollowers(userId) {
  return { followers: db.prepare(`SELECT f.id, f.status, f.consentAt, f.followerConsentAt, f.createdAt, u.name FROM trade2_follows f JOIN users u ON u.id = f.followerId WHERE f.expertId = ? ORDER BY f.id`).all(userId)
    .map((r) => ({ id: r.id, status: r.status, name: r.name, consentAt: r.consentAt, followerConsentAt: r.followerConsentAt, requestedAt: r.createdAt })) };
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
  const on = getPrefs(userId).compareEnabled;
  const rows = db.prepare(`SELECT f.status, f.consentAt, f.createdAt, e.userId AS expertId, e.publicId, e.displayName FROM trade2_follows f JOIN trade2_experts e ON e.userId = f.expertId WHERE f.followerId = ? ORDER BY f.id`).all(userId);
  // Option désactivée : seulement l'identifiant et les dates (pour pouvoir se retirer), aucune donnée d'expert.
  const map = (r) => (on ? { id: r.publicId, displayName: r.displayName, consentAt: r.consentAt, requestedAt: r.createdAt } : { id: r.publicId, consentAt: r.consentAt, requestedAt: r.createdAt });
  return { experts: rows.filter((r) => r.status === 'accepted' && (!on || expertActive(r.expertId))).map(map), pending: rows.filter((r) => r.status === 'pending').map(map) };
}
function follow(userId, b) {
  requireCompare(userId);
  b = b || {};
  if (b.consent !== true) throw new Trade2Error(400, 'Votre consentement est requis pour suivre un expert.');
  const count = db.prepare('SELECT COUNT(*) AS n FROM trade2_follows WHERE followerId = ?').get(userId).n;
  let expert = null;
  if (typeof b.code === 'string') {
    // Parcours complet de toutes les empreintes (temps constant), réponse uniforme si aucune ne correspond.
    for (const e of db.prepare('SELECT userId, mode, codeHash FROM trade2_experts').all()) if (codeMatches(e.codeHash, b.code) && !expert) expert = e;
    if (!expert || expert.mode !== 'code' || expert.userId === userId || !expertActive(expert.userId)) throw unknownCode();
  } else if (typeof b.expertId === 'string' && /^[\w.-]{1,64}$/.test(b.expertId)) {
    expert = expertByPublic(b.expertId);
    if (!expert || expert.mode !== 'invitation' || expert.userId === userId || !expertActive(expert.userId)) throw notFound();
  } else throw new Trade2Error(400, 'Indiquez un code ou un expert.');
  const cur = db.prepare('SELECT status FROM trade2_follows WHERE expertId = ? AND followerId = ?').get(expert.userId, userId);
  const accepted = expert.mode === 'code'; // le code remis par l'expert vaut son consentement ; en invitation, il accepte lui-même
  if (!cur) {
    if (count >= MAX_FOLLOWS) throw new Trade2Error(400, 'Nombre maximal d’experts suivis atteint.');
    if (db.prepare('SELECT COUNT(*) AS n FROM trade2_follows WHERE expertId = ?').get(expert.userId).n >= MAX_FOLLOWERS) throw (expert.mode === 'code' ? unknownCode() : notFound());
    const t = nowIso();
    db.prepare('INSERT INTO trade2_follows (expertId, followerId, status, consentAt, followerConsentAt, createdAt) VALUES (?, ?, ?, ?, ?, ?)').run(expert.userId, userId, accepted ? 'accepted' : 'pending', accepted ? t : null, t, t);
  } else if (cur.status === 'pending' && accepted) {
    db.prepare("UPDATE trade2_follows SET status = 'accepted', consentAt = ? WHERE expertId = ? AND followerId = ?").run(nowIso(), expert.userId, userId);
  }
  const st = db.prepare('SELECT status FROM trade2_follows WHERE expertId = ? AND followerId = ?').get(expert.userId, userId).status;
  const e = db.prepare('SELECT displayName, publicId FROM trade2_experts WHERE userId = ?').get(expert.userId);
  return { id: e.publicId, displayName: e.displayName, status: st };
}
function unfollow(userId, publicId) { // toujours permis, même option désactivée (Loi 25)
  const e = expertByPublic(publicId);
  const r = e ? db.prepare('DELETE FROM trade2_follows WHERE expertId = ? AND followerId = ?').run(e.userId, userId) : { changes: 0 };
  if (!r.changes) throw notFound();
  return listExperts(userId);
}
// Accès : option activée, abonnement ACCEPTÉ, expert toujours actif. Tout le reste = 404 uniforme (aucun indice sur l'existence).
function access(userId, publicId) {
  requireCompare(userId);
  const e = expertByPublic(publicId);
  const f = e && db.prepare("SELECT 1 FROM trade2_follows WHERE expertId = ? AND followerId = ? AND status = 'accepted'").get(e.userId, userId);
  if (!f || !expertActive(e.userId)) throw notFound();
  const cfg = effective(db.prepare('SELECT hiddenSymbols, hiddenSectors, showAmounts, delayHours, exposureAckAt, exposureAckVersion FROM trade2_experts WHERE userId = ?').get(e.userId));
  return Object.assign({ userId: e.userId, publicId, displayName: e.displayName }, cfg);
}
// Date limite de la vue retardée (America/Montreal, granularité au JOUR). Règle PRUDENTE : le délai réel est TOUJOURS d'au moins delayHours (un achat n'a qu'une date, pas d'heure) ;
// on prend donc le jour qui précède le jour de « maintenant moins delayHours heures » (délai 24 h : un achat du jour D devient visible le jour D+2 à 00 h, soit entre 24 h et 48 h). Délai 0 : vue actuelle.
const limitDate = (delayHours, now) => { const d = calc.todayMontreal(new Date((now ? now.getTime() : Date.now()) - delayHours * 3600e3)); return delayHours > 0 ? calc.addDays(d, -1) : d; };
const scopeOf = (cfg, now) => ({ asOf: limitDate(cfg.delayHours, now), hiddenSymbols: new Set(cfg.hiddenSymbols.map(key)), hiddenSectors: new Set(cfg.hiddenSectors.map(key)) });

// ---- Données d'un portefeuille (positions seulement, une ligne par symbole tous comptes confondus) ----
// `scope` (optionnel) : { asOf, hiddenSymbols:Set, hiddenSectors:Set } ; positions masquées exclues AVANT tout calcul, pourcentages sur la seule partie visible.
function holdings(userId, now, scope) {
  const today = scope ? scope.asOf : calc.todayMontreal(now);
  const poss = db.prepare('SELECT id, symbol, name, sector FROM trade2_positions WHERE userId = ? ORDER BY id').all(userId);
  const buys = db.prepare('SELECT u.positionId, u.date, u.quantity, u.priceCents FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE p.userId = ? ORDER BY u.date, u.id').all(userId);
  const prices = db.prepare('SELECT symbol, date, priceCents FROM trade2_prices WHERE userId = ? ORDER BY symbol, date').all(userId);
  const merged = new Map();
  for (const p of poss) {
    if (!merged.has(p.symbol)) merged.set(p.symbol, { id: p.id, symbol: p.symbol, name: p.name, sector: p.sector || 'Autre', accountType: '', currency: 'CAD', source: '', purchases: [] });
    buys.filter((u) => u.positionId === p.id).forEach((u) => merged.get(p.symbol).purchases.push({ id: 0, date: u.date, quantity: u.quantity, priceCents: u.priceCents, source: '' }));
  }
  const list = [...merged.values()].filter((m) => !scope || !(scope.hiddenSymbols.has(key(m.symbol)) || scope.hiddenSectors.has(key(m.sector))));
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
// Vue publique d'une ligne : en mode pourcentages, AUCUN montant, quantité, prix ni coût (seulement le poids et la performance en %).
const pub = (r, amounts) => (amounts
  ? { symbol: r.symbol, name: r.name, sector: r.sector, weightPct: r.weightPct, valueCents: r.valueCents, quantity: r.quantity, priceCents: r.priceCents, avgPriceCents: r.avgPriceCents, costCents: r.costCents, gainCents: r.gainCents, performancePct: r.performancePct }
  : { symbol: r.symbol, name: r.name, sector: r.sector, weightPct: r.weightPct, performancePct: r.performancePct });

function expertPortfolio(userId, publicId, now) {
  const e = access(userId, publicId);
  const h = holdings(e.userId, now, scopeOf(e, now));
  // Aucun total du portefeuille réel : ni total, ni reste. Les % portent sur la seule partie visible.
  return { expert: { id: publicId, displayName: e.displayName }, currency: 'CAD', asOf: h.asOf, delayHours: e.delayHours, showAmounts: e.showAmounts,
    sectors: h.sectors.map((s) => (e.showAmounts ? s : { sector: s.sector, pct: s.pct })), positions: h.rows.map((r) => pub(r, e.showAmounts)) };
}
function expertPosition(userId, publicId, symbol, now) {
  const e = access(userId, publicId);
  const sym = typeof symbol === 'string' ? symbol.trim().toUpperCase() : '';
  const h = holdings(e.userId, now, scopeOf(e, now));
  const r = /^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(sym) && h.rows.find((x) => x.symbol === sym);
  if (!r) throw new Trade2Error(404, 'Position introuvable.');
  return Object.assign({ expert: { id: publicId, displayName: e.displayName }, asOf: h.asOf, delayHours: e.delayHours, showAmounts: e.showAmounts }, pub(r, e.showAmounts), {
    purchases: r._pos.purchases.filter((u) => u.date <= h.asOf).map((u) => (e.showAmounts ? { date: u.date, quantity: u.quantity, priceCents: u.priceCents } : { date: u.date })),
  });
}

// ---- Comparaison : moi (userId) contre l'expert ----
const r2 = (x) => Math.round(x * 100) / 100;
function compare(userId, publicId, now) {
  const e = access(userId, publicId);
  // Même périmètre des deux côtés : mes positions masquées par l'expert sont exclues, sinon « il n'en détient pas » laisserait deviner ce qu'il cache. Ma vue est actuelle, la sienne retardée.
  const sc = scopeOf(e, now);
  const me = holdings(userId, now, { asOf: calc.todayMontreal(now), hiddenSymbols: sc.hiddenSymbols, hiddenSectors: sc.hiddenSectors }), ex = holdings(e.userId, now, sc);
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
  return { expert: { id: publicId, displayName: e.displayName }, asOf: me.asOf, expertAsOf: ex.asOf, delayHours: e.delayHours, scope: 'visible', globalGapPct: gap, bySector, byValue: both.concat(only) };
}

module.exports = { MODES, EXPOSURE_ACK_VERSION, newCode, hashCode, limited, resetLimits, getPrefs, setPrefs, getExpertSettings, putExpertSettings, listFollowers, acceptFollower, refuseFollower, removeFollower,
  listExperts, follow, unfollow, expertPortfolio, expertPosition, compare };
