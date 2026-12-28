// Patrimoine (volet Capital, pages « Comptes et actifs » et « Collecter / Partager / Reçus », 20 déc. 2026, décision d'Émilien).
// Données PERSONNELLES du compte (userId, jamais d'activité) : comptes bancaires, placements et actifs libres (or, pièces, autres),
// saisis à la main ou importés d'un fichier CSV. Aucune connexion à un agrégateur (aucune dépense décidée).
// Partage : une personne + un niveau par défaut + les comptes cochés, chacun à SON niveau (« total » = Montant, « pct » = Pourcentage, AUCUN montant) ; types inclus automatiquement (lot 10).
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

// Capitale lot 4 (22 déc. 2026) : colonnes ADDITIVES (secteur, lieu, achat, date d'achat, mise à jour de la valeur) et types propres (cash, crypto, actions).
// Migration idempotente : les colonnes ne sont ajoutées qu'une fois ; les comptes « Cash », « Crypto » et « Actions » créés par la répartition de paie (lot 3)
// ne changent de type qu'à ce moment-là, sans toucher ni à leur nom, ni à leur montant, ni à leur quantité.
{
  const cols = db.prepare('PRAGMA table_info(patrimoine_accounts)').all().map((c) => c.name);
  if (!cols.includes('sector')) {
    db.exec('BEGIN');
    try {
      db.exec('ALTER TABLE patrimoine_accounts ADD COLUMN sector TEXT');
      db.exec('ALTER TABLE patrimoine_accounts ADD COLUMN place TEXT');
      db.exec('ALTER TABLE patrimoine_accounts ADD COLUMN purchaseCents INTEGER');
      db.exec('ALTER TABLE patrimoine_accounts ADD COLUMN purchasedAt TEXT');
      db.exec('ALTER TABLE patrimoine_accounts ADD COLUMN valueUpdatedAt TEXT');
      db.exec("UPDATE patrimoine_accounts SET kind = 'cash' WHERE kind = 'autre' AND name = 'Cash'");
      db.exec("UPDATE patrimoine_accounts SET kind = 'crypto' WHERE kind = 'autre' AND name = 'Crypto'");
      db.exec("UPDATE patrimoine_accounts SET kind = 'actions' WHERE kind = 'invest' AND name = 'Actions'");
      db.exec("UPDATE patrimoine_accounts SET place = 'physique' WHERE kind IN ('or', 'pieces', 'cash', 'autre')");
      db.exec('UPDATE patrimoine_accounts SET valueUpdatedAt = createdAt');
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
  }
}

// Capitale lot 10 (23 déc. 2026) : « Immobilier » (note facultative), un niveau PAR COMPTE partagé (NULL = niveau du partage) et les types de comptes inclus
// automatiquement dans un partage (liste de types séparés par des virgules ; vide = aucun). Colonnes ADDITIVES, migration idempotente, aucune donnée existante modifiée.
{
  const has = (t, c) => db.prepare('PRAGMA table_info(' + t + ')').all().some((x) => x.name === c);
  if (!has('patrimoine_accounts', 'note')) db.exec('ALTER TABLE patrimoine_accounts ADD COLUMN note TEXT');
  if (!has('patrimoine_share_accounts', 'level')) db.exec('ALTER TABLE patrimoine_share_accounts ADD COLUMN level TEXT');
  if (!has('patrimoine_shares', 'autoKinds')) db.exec("ALTER TABLE patrimoine_shares ADD COLUMN autoKinds TEXT NOT NULL DEFAULT ''");
}

// Capitale lot 4 « Dettes » (28 déc. 2026) : dettes personnelles (solde restant dû, jamais un taux ni un conseil) et points quotidiens de la valeur nette (actifs moins dettes).
// Données PERSONNELLES, jamais partagées : ni received(), ni vues d'expert Trade, ni export vers un tiers. Tables additives (CREATE TABLE IF NOT EXISTS).
db.exec(`
CREATE TABLE IF NOT EXISTS patrimoine_debts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  balanceCents INTEGER NOT NULL DEFAULT 0,
  valueUpdatedAt TEXT,
  note TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_patrimoine_debts_user ON patrimoine_debts(userId);
CREATE TABLE IF NOT EXISTS patrimoine_networth_points (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  assetsCents INTEGER NOT NULL,
  debtsCents INTEGER NOT NULL,
  netCents INTEGER NOT NULL,
  PRIMARY KEY (userId, date)
);
`);

function tx(fn) {
  db.exec('BEGIN');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}
class PatrimoineError extends Error { constructor(status, message) { super(message); this.status = status; } }
const KINDS = ['bank', 'invest', 'actions', 'or', 'pieces', 'cash', 'crypto', 'immobilier', 'autre'];
const CASH_KINDS = ['bank', 'cash']; // « cash » d'un partage en pourcentages : comptes bancaires ET cash
const NOTE_MAX = 120;
const PHYSICAL = ['or', 'pieces', 'cash', 'autre']; // lieu « Physique » par défaut
// Secteurs généraux (11) et lieux de stockage : listes fermées, libellés affichés tels quels (« CELI »).
const SECTORS = { consommation: 'Consommation', energie: 'Énergie', finance: 'Finance', immobilier: 'Immobilier', industrie: 'Industrie', matieres: 'Matières premières', minier: 'Minier',
  sante: 'Santé', services: 'Services publics', technologie: 'Technologie', telecom: 'Télécommunications' };
const PLACES = { physique: 'Physique', celi: 'CELI', reer: 'REER', cri: 'CRI', reee: 'REEE' };
const KIND_ORDER = ['bank', 'invest', 'actions', 'or', 'pieces', 'cash', 'crypto', 'immobilier', 'autre'];
const KIND_LABELS = { bank: 'Compte bancaire', invest: 'Investissement', actions: 'Actions', or: 'Or', pieces: 'Pièces', cash: 'Cash', crypto: 'Crypto', immobilier: 'Immobilier', autre: 'Autres' };
const coll = new Intl.Collator('fr', { sensitivity: 'base' }); // ordre alphabétique, accents ignorés
const MAX_CENTS = 100000000000; // 1 G$
const MAX_ACCOUNTS = 200;

const view = (r) => ({ id: r.id, name: r.name, kind: r.kind, qty: r.qty, valueCents: r.valueCents, source: r.source,
  sector: r.sector || null, place: r.place || null, purchaseCents: r.purchaseCents == null ? null : r.purchaseCents, purchasedAt: r.purchasedAt || null, valueUpdatedAt: r.valueUpdatedAt || null, note: r.note || null });
function listAccounts(userId) { return db.prepare('SELECT * FROM patrimoine_accounts WHERE userId = ? ORDER BY id').all(userId).map(view); }

// `cur` = le compte actuel (modification) : un champ ABSENT de la demande garde sa valeur (la répartition de paie ne touche que le montant et la quantité).
function clean(a, cur) {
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
  const given = (k) => a[k] !== undefined;
  const pick = (k) => (given(k) ? a[k] : (cur ? cur[k] : undefined));
  let sector = pick('sector'); if (sector === '' || sector === undefined) sector = null;
  if (sector !== null && !Object.prototype.hasOwnProperty.call(SECTORS, sector)) throw new PatrimoineError(400, 'Secteur invalide.');
  let place = pick('place'); if (place === '') place = null;
  if (place === undefined) place = PHYSICAL.includes(a.kind) ? 'physique' : null;
  if (place !== null && !Object.prototype.hasOwnProperty.call(PLACES, place)) throw new PatrimoineError(400, 'Lieu invalide.');
  let purchaseCents = pick('purchaseCents'); if (purchaseCents === undefined || purchaseCents === '') purchaseCents = null;
  if (purchaseCents !== null && (!Number.isInteger(purchaseCents) || purchaseCents < 0 || purchaseCents > MAX_CENTS)) throw new PatrimoineError(400, 'Valeur à l’achat invalide.');
  let purchasedAt = pick('purchasedAt'); if (purchasedAt === undefined || purchasedAt === '') purchasedAt = null;
  if (purchasedAt !== null) {
    const dt = typeof purchasedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(purchasedAt) ? new Date(purchasedAt + 'T00:00:00Z') : null;
    const ok = !!dt && !isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === purchasedAt && purchasedAt >= '1900-01-01' && purchasedAt <= new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    if (!ok) throw new PatrimoineError(400, 'Date d’achat invalide.');
  }
  let note = pick('note'); if (note === undefined || note === null) note = ''; if (typeof note !== 'string') throw new PatrimoineError(400, 'Note invalide.');
  note = a.kind === 'immobilier' ? note.trim() : ''; // l'adresse ou la note n'existe que pour un bien immobilier
  if (note.length > NOTE_MAX || /[\u0000-\u001f\u007f]/.test(note)) throw new PatrimoineError(400, 'Note invalide.');
  return { name, kind: a.kind, qty, valueCents: v, sector, place, purchaseCents, purchasedAt, note: note || null };
}
// Inclusion automatique : un compte NOUVEAU (ou dont le type change) rejoint, au niveau du partage (level NULL), les seuls partages dont ce type est coché. Rien d'autre n'est jamais ajouté seul.
function autoJoin(userId, accountId, kind) {
  db.prepare('SELECT id, autoKinds FROM patrimoine_shares WHERE ownerId = ?').all(userId).forEach((s) => {
    if (kinds(s.autoKinds).includes(kind)) db.prepare('INSERT OR IGNORE INTO patrimoine_share_accounts (shareId, accountId, level) VALUES (?, ?, NULL)').run(s.id, accountId);
  });
}
const kinds = (csv) => String(csv || '').split(',').filter((k) => KINDS.includes(k));
function addAccount(userId, a, source) {
  if (db.prepare('SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = ?').get(userId).n >= MAX_ACCOUNTS) throw new PatrimoineError(409, 'Limite de ' + MAX_ACCOUNTS + ' comptes atteinte.');
  const c = clean(a);
  const now = new Date().toISOString();
  const info = db.prepare('INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt, sector, place, purchaseCents, purchasedAt, valueUpdatedAt, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, c.name, c.kind, c.qty, c.valueCents, source === 'import' ? 'import' : 'manuel', now, c.sector, c.place, c.purchaseCents, c.purchasedAt, now, c.note);
  autoJoin(userId, Number(info.lastInsertRowid), c.kind);
  recordPoint(userId);
  return view(db.prepare('SELECT * FROM patrimoine_accounts WHERE id = ?').get(Number(info.lastInsertRowid)));
}
function importRows(userId, rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ACCOUNTS) throw new PatrimoineError(400, 'Fichier invalide.');
  const cleaned = rows.map(clean); // tout ou rien : une ligne invalide refuse l'ensemble
  const n = db.prepare('SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = ?').get(userId).n;
  if (n + cleaned.length > MAX_ACCOUNTS) throw new PatrimoineError(409, 'Limite de ' + MAX_ACCOUNTS + ' comptes atteinte.');
  const ins = db.prepare('INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt, sector, place, purchaseCents, purchasedAt, valueUpdatedAt, note) VALUES (?, ?, ?, ?, ?, \'import\', ?, ?, ?, ?, ?, ?, ?)');
  const now = new Date().toISOString();
  tx(() => cleaned.forEach((c) => autoJoin(userId, Number(ins.run(userId, c.name, c.kind, c.qty, c.valueCents, now, c.sector, c.place, c.purchaseCents, c.purchasedAt, now, c.note).lastInsertRowid), c.kind)));
  recordPoint(userId);
  return listAccounts(userId);
}
function updateAccount(userId, id, a) {
  const cur = db.prepare('SELECT * FROM patrimoine_accounts WHERE id = ? AND userId = ?').get(id, userId);
  if (!cur) throw new PatrimoineError(404, 'Compte introuvable.');
  const c = clean(a, cur);
  const stamp = c.valueCents !== cur.valueCents || !cur.valueUpdatedAt ? new Date().toISOString() : cur.valueUpdatedAt; // « Mis à jour » : la date de la dernière saisie de la valeur
  db.prepare('UPDATE patrimoine_accounts SET name = ?, kind = ?, qty = ?, valueCents = ?, sector = ?, place = ?, purchaseCents = ?, purchasedAt = ?, valueUpdatedAt = ?, note = ? WHERE id = ? AND userId = ?')
    .run(c.name, c.kind, c.qty, c.valueCents, c.sector, c.place, c.purchaseCents, c.purchasedAt, stamp, c.note, id, userId);
  if (c.kind !== cur.kind) autoJoin(userId, id, c.kind); // changement de type : rejoint les partages dont ce nouveau type est coché (jamais retiré des autres)
  recordPoint(userId);
  return view(db.prepare('SELECT * FROM patrimoine_accounts WHERE id = ?').get(id));
}
function removeAccount(userId, id) {
  const r = db.prepare('DELETE FROM patrimoine_accounts WHERE id = ? AND userId = ?').run(id, userId); // le retrait sort aussi le compte de tout partage (cascade)
  if (!r.changes) throw new PatrimoineError(404, 'Compte introuvable.');
  recordPoint(userId);
  return { ok: true };
}

// ---- Dettes (lot 4) : solde restant dû, saisi à la main. Faits seulement : aucun taux, aucune échéance, aucun conseil. ----
const DEBT_KINDS = ['hypotheque', 'pret', 'marge', 'carte', 'autre'];
const DEBT_LABELS = { hypotheque: 'Hypothèque', pret: 'Prêt', marge: 'Marge de crédit', carte: 'Carte de crédit', autre: 'Autre dette' };
const MAX_DEBTS = 100;
const MAX_POINTS = 3660; // dix ans de points quotidiens par compte
const debtView = (r) => ({ id: r.id, name: r.name, kind: r.kind, balanceCents: r.balanceCents, valueUpdatedAt: r.valueUpdatedAt || null, note: r.note || null });
function cleanDebt(a, cur) {
  const given = (k) => a[k] !== undefined;
  const pick = (k) => (given(k) ? a[k] : (cur ? cur[k] : undefined));
  const name = typeof a.name === 'string' ? a.name.trim() : '';
  if (name.length < 2 || name.length > 60 || /[\u0000-\u001f\u007f]/.test(name)) throw new PatrimoineError(400, 'Nom invalide (2 à 60 caractères).');
  if (!DEBT_KINDS.includes(a.kind)) throw new PatrimoineError(400, 'Type invalide.');
  const b = pick('balanceCents');
  if (!Number.isInteger(b) || b < 0 || b > MAX_CENTS) throw new PatrimoineError(400, 'Solde invalide.');
  let note = pick('note'); if (note === undefined || note === null) note = ''; if (typeof note !== 'string') throw new PatrimoineError(400, 'Note invalide.');
  note = note.trim();
  if (note.length > NOTE_MAX || /[\u0000-\u001f\u007f]/.test(note)) throw new PatrimoineError(400, 'Note invalide.');
  return { name, kind: a.kind, balanceCents: b, note: note || null };
}
const totals = (userId) => ({
  assetsCents: Number(db.prepare('SELECT COALESCE(SUM(valueCents), 0) n FROM patrimoine_accounts WHERE userId = ?').get(userId).n),
  debtsCents: Number(db.prepare('SELECT COALESCE(SUM(balanceCents), 0) n FROM patrimoine_debts WHERE userId = ?').get(userId).n),
});
// Les actifs gardent leur sens (somme de tous les comptes, ligne « Trade (courtier) » comprise) ; la valeur nette est une ligne SÉPARÉE : actifs moins dettes, rien d'autre.
function listDebts(userId) {
  const debts = db.prepare('SELECT * FROM patrimoine_debts WHERE userId = ? ORDER BY id').all(userId).map(debtView);
  const t = totals(userId);
  return { debts, totalCents: t.debtsCents, assetsCents: t.assetsCents, netCents: t.assetsCents - t.debtsCents };
}
function addDebt(userId, a) {
  if (db.prepare('SELECT COUNT(*) n FROM patrimoine_debts WHERE userId = ?').get(userId).n >= MAX_DEBTS) throw new PatrimoineError(409, 'Limite de ' + MAX_DEBTS + ' dettes atteinte.');
  const c = cleanDebt(a || {});
  if (!Number.isInteger((a || {}).balanceCents)) throw new PatrimoineError(400, 'Solde invalide.'); // aucun solde par défaut
  const now = new Date().toISOString();
  const info = db.prepare('INSERT INTO patrimoine_debts (userId, name, kind, balanceCents, valueUpdatedAt, note, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, c.name, c.kind, c.balanceCents, now, c.note, now);
  recordPoint(userId);
  return debtView(db.prepare('SELECT * FROM patrimoine_debts WHERE id = ?').get(Number(info.lastInsertRowid)));
}
function updateDebt(userId, id, a) {
  const cur = db.prepare('SELECT * FROM patrimoine_debts WHERE id = ? AND userId = ?').get(id, userId);
  if (!cur) throw new PatrimoineError(404, 'Dette introuvable.');
  const c = cleanDebt(a || {}, cur);
  const stamp = c.balanceCents !== cur.balanceCents || !cur.valueUpdatedAt ? new Date().toISOString() : cur.valueUpdatedAt;
  db.prepare('UPDATE patrimoine_debts SET name = ?, kind = ?, balanceCents = ?, valueUpdatedAt = ?, note = ? WHERE id = ? AND userId = ?').run(c.name, c.kind, c.balanceCents, stamp, c.note, id, userId);
  recordPoint(userId);
  return debtView(db.prepare('SELECT * FROM patrimoine_debts WHERE id = ?').get(id));
}
function removeDebt(userId, id) {
  const r = db.prepare('DELETE FROM patrimoine_debts WHERE id = ? AND userId = ?').run(id, userId);
  if (!r.changes) throw new PatrimoineError(404, 'Dette introuvable.');
  recordPoint(userId);
  return { ok: true };
}

// ---- Valeur nette dans le temps : UN point par jour (fuseau America/Montréal), écrasé à chaque lecture du résumé et à chaque écriture ; jamais reconstitué dans le passé. ----
const dayMontreal = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now ? new Date(now) : new Date());
function recordPoint(userId, now) {
  try {
    const date = dayMontreal(now), t = totals(userId);
    const cur = db.prepare('SELECT 1 FROM patrimoine_networth_points WHERE userId = ? AND date = ?').get(userId, date);
    if (!cur && t.assetsCents === 0 && t.debtsCents === 0) return; // rien à suivre : aucun point à zéro
    db.prepare('INSERT INTO patrimoine_networth_points (userId, date, assetsCents, debtsCents, netCents) VALUES (?, ?, ?, ?, ?) ON CONFLICT (userId, date) DO UPDATE SET assetsCents = excluded.assetsCents, debtsCents = excluded.debtsCents, netCents = excluded.netCents')
      .run(userId, date, t.assetsCents, t.debtsCents, t.assetsCents - t.debtsCents);
    db.prepare('DELETE FROM patrimoine_networth_points WHERE userId = ? AND date NOT IN (SELECT date FROM patrimoine_networth_points WHERE userId = ? ORDER BY date DESC LIMIT ?)').run(userId, userId, MAX_POINTS);
  } catch (e) { /* le point sera tenu à jour à la prochaine lecture ; ne bloque jamais une écriture de compte */ }
}
function networth(userId) {
  recordPoint(userId);
  return { points: db.prepare('SELECT date, assetsCents, debtsCents, netCents FROM patrimoine_networth_points WHERE userId = ? ORDER BY date').all(userId) };
}

// ---- Vue Patrimoine (anneau + filtres secteur et lieu) ----
// Les menus ne proposent que les secteurs et lieux qui ont au moins un compte ou actif ; « Sans secteur » toujours en dernier. Sans filtre : une ligne par type ; avec un filtre : les comptes eux-mêmes.
function summary(userId, q) {
  q = q || {};
  recordPoint(userId); // lecture du résumé : le point du jour de la valeur nette est tenu à jour (aucun effet sur le contenu du résumé)
  const all = listAccounts(userId);
  const sectorId = (a) => a.sector || 'none';
  const sectors = [...new Set(all.map(sectorId))].filter((k) => k !== 'none').sort((x, y) => coll.compare(SECTORS[x], SECTORS[y])).map((k) => ({ id: k, label: SECTORS[k] }));
  if (all.some((a) => !a.sector)) sectors.push({ id: 'none', label: 'Sans secteur' });
  const placeIds = [...new Set(all.map((a) => a.place).filter(Boolean))];
  const places = Object.keys(PLACES).filter((k) => placeIds.includes(k)).map((k) => ({ id: k, label: PLACES[k] }));
  const sector = typeof q.sector === 'string' && sectors.some((s) => s.id === q.sector) ? q.sector : '';
  const place = typeof q.place === 'string' && places.some((p) => p.id === q.place) ? q.place : '';
  const accounts = all.filter((a) => (!sector || sectorId(a) === sector) && (!place || a.place === place));
  const categories = KIND_ORDER.map((k) => {
    const mine = accounts.filter((a) => a.kind === k);
    return { kind: k, label: KIND_LABELS[k], count: mine.length, valueCents: mine.reduce((t, a) => t + a.valueCents, 0) };
  }).filter((c) => c.count > 0);
  return { sector, place, sectors, places, totalCents: accounts.reduce((t, a) => t + a.valueCents, 0), categories, accounts };
}

// ---- Aide « Noèsis » à la saisie d'un actif libre : proposition locale (aucun appel externe), jamais enregistrée sans validation. ----
// « 10 pièces d'or Maple Leaf 1 oz » -> type pièces, quantité 10, nom. La valeur n'est JAMAIS inventée : aucun cours n'est connu, elle reste à saisir.
function suggest(text) {
  const t = typeof text === 'string' ? text.trim().slice(0, 200) : '';
  if (!t) throw new PatrimoineError(400, 'Décrivez l’actif.');
  const low = t.toLowerCase();
  let kind = 'autre';
  if (/immobili|maison|condo|appartement|terrain|chalet|duplex|logement/.test(low)) kind = 'immobilier';
  else if (/pi[èe]ces?|maple|krugerrand|lingotin|monnaie/.test(low)) kind = 'pieces';
  else if (/\bor\b|lingot|gold/.test(low)) kind = 'or';
  const m = t.match(/^\s*(\d+(?:[.,]\d+)?)\s+(?!oz\b|g\b|kg\b)/i);
  const qty = m ? Number(m[1].replace(',', '.')) : null;
  let name = (m ? t.slice(m[0].length) : t).replace(/\s+/g, ' ').trim().slice(0, 80);
  name = name.charAt(0).toUpperCase() + name.slice(1);
  return { name, kind, qty: kind !== 'immobilier' && qty && qty > 0 ? qty : null, valueCents: null };
}

// ---- Partage ----
// Un partage = une personne + un niveau PAR DÉFAUT (« total » = Montant, « pct » = Pourcentage) + des comptes cochés, chacun avec SON niveau (level NULL = niveau du partage).
const LEVELS = ['total', 'pct'];
const effective = (x, shareLevel) => (LEVELS.includes(x.level) ? x.level : shareLevel);
function ownShares(userId) {
  return db.prepare(`SELECT s.id, s.toUserId, s.level, s.consentAt, s.autoKinds, u.name, u.lastName FROM patrimoine_shares s JOIN users u ON u.id = s.toUserId WHERE s.ownerId = ? ORDER BY s.id`).all(userId).map((s) => {
    const rows = db.prepare('SELECT accountId, level FROM patrimoine_share_accounts WHERE shareId = ? ORDER BY accountId').all(s.id);
    const levels = {}; rows.forEach((r) => { levels[r.accountId] = effective(r, s.level); });
    return { id: s.id, toUserId: s.toUserId, name: [s.name, s.lastName].filter(Boolean).join(' '), level: s.level, consentAt: s.consentAt, linked: isLinked(userId, s.toUserId),
      accountIds: rows.map((r) => r.accountId), levels, autoKinds: kinds(s.autoKinds) };
  });
}
// Lien vivant entre deux personnes : abonnement accepté dans un sens ou l'autre et aucun blocage dans aucun sens (revérifié à chaque lecture des Reçus).
function isLinked(a, b) {
  if (!a || !b || a === b) return false;
  const f = db.prepare("SELECT 1 FROM follows WHERE status = 'accepted' AND ((followerId = ? AND followeeId = ?) OR (followerId = ? AND followeeId = ?)) LIMIT 1").get(a, b, b, a);
  const k = db.prepare('SELECT 1 FROM blocks WHERE (blockerId = ? AND blockedId = ?) OR (blockerId = ? AND blockedId = ?) LIMIT 1').get(a, b, b, a);
  return !!f && !k;
}
// Personnes proposées : abonnements acceptés dans les deux sens (mécanisme de Communauté), jamais un bloqué.
function people(userId) {
  return db.prepare(`SELECT DISTINCT u.id AS userId, u.name AS name, u.lastName AS lastName FROM follows f JOIN users u ON u.id = CASE WHEN f.followerId = ? THEN f.followeeId ELSE f.followerId END
    WHERE f.status = 'accepted' AND (f.followerId = ? OR f.followeeId = ?) AND u.id <> ?
    AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blockerId = ? AND b.blockedId = u.id) OR (b.blockerId = u.id AND b.blockedId = ?)) ORDER BY u.name COLLATE NOCASE`)
    .all(userId, userId, userId, userId, userId, userId).map((r) => ({ userId: r.userId, name: [r.name, r.lastName].filter(Boolean).join(' ') }));
}
// Corps : { toUserId, level (défaut du partage), accountIds, levels: { [id]: 'total'|'pct' } (facultatif, sinon le défaut), autoKinds: [types], consent: true }.
function setShare(userId, body) {
  const { toUserId, level, accountIds, consent } = body || {};
  if (consent !== true) throw new PatrimoineError(400, 'Le consentement est requis.');
  if (!LEVELS.includes(level)) throw new PatrimoineError(400, 'Niveau invalide.');
  if (!Array.isArray(accountIds) || !accountIds.length || accountIds.length > MAX_ACCOUNTS || !accountIds.every((i) => Number.isInteger(i))) throw new PatrimoineError(400, 'Cochez au moins un compte.');
  if (typeof toUserId !== 'string' || !people(userId).some((p) => p.userId === toUserId)) throw new PatrimoineError(400, 'Personne invalide.');
  const mine = new Set(listAccounts(userId).map((a) => a.id));
  const ids = [...new Set(accountIds)];
  if (!ids.every((i) => mine.has(i))) throw new PatrimoineError(400, 'Compte invalide.');
  const lv = body.levels === undefined || body.levels === null ? {} : body.levels;
  if (typeof lv !== 'object' || Array.isArray(lv)) throw new PatrimoineError(400, 'Niveau invalide.');
  for (const k of Object.keys(lv)) if (!ids.includes(Number(k)) || !LEVELS.includes(lv[k])) throw new PatrimoineError(400, 'Niveau invalide.');
  const ak = body.autoKinds === undefined || body.autoKinds === null ? [] : body.autoKinds;
  if (!Array.isArray(ak) || ak.length > KINDS.length || !ak.every((k) => KINDS.includes(k))) throw new PatrimoineError(400, 'Type invalide.');
  const autoKinds = KINDS.filter((k) => ak.includes(k)).join(',');
  const now = new Date().toISOString();
  tx(() => {
    let s = db.prepare('SELECT id, level FROM patrimoine_shares WHERE ownerId = ? AND toUserId = ?').get(userId, toUserId);
    if (!s) s = { id: Number(db.prepare('INSERT INTO patrimoine_shares (ownerId, toUserId, level, consentAt, autoKinds) VALUES (?, ?, ?, ?, ?)').run(userId, toUserId, level, now, autoKinds).lastInsertRowid) };
    else db.prepare('UPDATE patrimoine_shares SET level = ?, consentAt = ?, autoKinds = ? WHERE id = ?').run(level, now, autoKinds, s.id); // le consentement est daté de la dernière décision
    db.prepare('DELETE FROM patrimoine_share_accounts WHERE shareId = ?').run(s.id);
    const ins = db.prepare('INSERT INTO patrimoine_share_accounts (shareId, accountId, level) VALUES (?, ?, ?)');
    ids.forEach((i) => ins.run(s.id, i, lv[i] || null));
  });
  return ownShares(userId);
}
// Retrait : le propriétaire OU le destinataire peut le faire, à tout moment, sans l'autre.
function removeShare(userId, id) {
  const r = db.prepare('DELETE FROM patrimoine_shares WHERE id = ? AND (ownerId = ? OR toUserId = ?)').run(id, userId, userId);
  if (!r.changes) throw new PatrimoineError(404, 'Partage introuvable.');
  return { ok: true };
}
// Reçus : le lien et le blocage sont revérifiés à CHAQUE lecture (partage d'une personne bloquée ou plus liée : rien). Chaque compte a son niveau :
// Montant = nom, type, quantité, valeur ; Pourcentage = nom, type, % SEULEMENT. Les % se calculent entre les comptes au niveau Pourcentage (jamais sur un ensemble qui contient des montants :
// avec les montants et les % d'un même total, la valeur d'un compte en % se déduirait). Le total n'existe que si TOUS les comptes sont au niveau Montant ; « cash » = banque + cash, en %.
function received(userId) {
  return db.prepare(`SELECT s.id, s.ownerId, s.level, s.consentAt, u.name, u.lastName FROM patrimoine_shares s JOIN users u ON u.id = s.ownerId WHERE s.toUserId = ? ORDER BY s.id`).all(userId)
    .filter((s) => isLinked(userId, s.ownerId)).map((s) => {
      const accs = db.prepare('SELECT a.*, x.level AS shareLevel FROM patrimoine_share_accounts x JOIN patrimoine_accounts a ON a.id = x.accountId WHERE x.shareId = ? ORDER BY a.id').all(s.id)
        .map((a) => ({ a, lv: effective({ level: a.shareLevel }, s.level) }));
      const amounts = accs.filter((x) => x.lv === 'total'), pcts = accs.filter((x) => x.lv === 'pct');
      const out = { id: s.id, name: [s.name, s.lastName].filter(Boolean).join(' '), level: !pcts.length ? 'total' : !amounts.length ? 'pct' : 'mixte', consentAt: s.consentAt };
      const base = pcts.reduce((t, x) => t + x.a.valueCents, 0);
      const pct = (v) => (base > 0 ? Math.round(v / base * 1000) / 10 : 0);
      if (!pcts.length) out.total = amounts.reduce((t, x) => t + x.a.valueCents, 0);
      if (pcts.length) out.cashPct = pct(pcts.filter((x) => CASH_KINDS.includes(x.a.kind)).reduce((t, x) => t + x.a.valueCents, 0));
      out.accounts = accs.map((x) => (x.lv === 'total' ? { name: x.a.name, kind: x.a.kind, level: 'total', qty: x.a.qty, valueCents: x.a.valueCents } : { name: x.a.name, kind: x.a.kind, level: 'pct', pct: pct(x.a.valueCents) }));
      return out;
    });
}

module.exports = { PatrimoineError, KINDS, isLinked, SECTORS, PLACES, summary, listAccounts, addAccount, importRows, updateAccount, removeAccount, suggest, ownShares, people, setShare, removeShare, received,
  KIND_LABELS, DEBT_KINDS, DEBT_LABELS, MAX_DEBTS, MAX_POINTS, listDebts, addDebt, updateDebt, removeDebt, recordPoint, networth };
