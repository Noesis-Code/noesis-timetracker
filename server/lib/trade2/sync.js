// Trade 2, lot 2 : synchronisation Questrade (lecture seule), SEULEMENT sur demande de l'utilisateur (aucune tâche planifiée).
// Met à jour positions (source 'questrade'), achats (idempotent par externalId) et derniers prix. Jamais d'écrasement ni de suppression d'une saisie
// manuelle : une position manuelle de même (symbole, compte) est laissée telle quelle ; un prix saisi à la main n'est pas remplacé.
// Cents entiers, CAD seulement : une position en USD est convertie au taux fourni par le connecteur, sinon au taux USD/CAD de la Banque du Canada (./fx.js ;
// achats au taux de leur date si connu, positions et prix au taux du jour) ; seul un taux introuvable (et sans repli) fait ignorer la ligne (statut PARTIEL).
// Lot 8a : la synchro peut aussi être lancée par la tâche quotidienne opt-in (./autosync.js, kind 'auto' au journal).
// Aucun secret dans le journal ni les réponses. Fiche : docs/trade/trade2-socle.md
const db = require('../../db');
const t2 = require('./index');
const tokens = require('./brokertoken');
const connectors = require('./connectors');
const calc = require('./calc');
const oauth = require('./oauth');
const fx = require('./fx');
const div = require('./dividends');
const alerts = require('./alerts');

const { Trade2Error } = t2;
const running = new Set(); // une synchro à la fois par utilisateur
const hits = new Map(); // limite de débit : userId -> horodatages
// `auto` : seau SÉPARÉ pour la tâche quotidienne (elle ne consomme jamais le quota manuel) ; `erase` : suppression globale des données ; `oauth` / `oauthcb` : départ et retour de la connexion par bouton (lot 9).
const RATE = { sync: { max: 6, windowMs: 10 * 60e3 }, token: { max: 10, windowMs: 10 * 60e3 }, auto: { max: 2, windowMs: 6 * 3600e3 }, erase: { max: 5, windowMs: 10 * 60e3 }, oauth: { max: 10, windowMs: 10 * 60e3 }, oauthcb: { max: 20, windowMs: 10 * 60e3 } };
let connectorOverride = null; // tests : fabrique de connecteur
const setConnector = (fn) => { connectorOverride = fn; };

function limited(userId, kind, now = Date.now()) {
  const r = RATE[kind], k = kind + ':' + userId;
  const list = (hits.get(k) || []).filter((x) => now - x < r.windowMs);
  if (list.length >= r.max) { hits.set(k, list); return true; }
  list.push(now); hits.set(k, list);
  return false;
}
const resetLimits = () => hits.clear();
const activeConnector = () => (connectorOverride ? connectorOverride() : connectors.getConnector()); // connecteur actif (lot 9 : échange du code d'autorisation)
const isRunning = (userId) => running.has(userId);

function log(userId, status, message, itemsCount, kind, now) {
  db.prepare('INSERT INTO trade2_sync_log (userId, at, kind, status, message, itemsCount) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, new Date(now || Date.now()).toISOString(), kind || 'sync', status, String(message).slice(0, 300), itemsCount || 0);
}
function syncLog(userId, limit) {
  const n = limit === undefined ? 50 : limit;
  if (!Number.isInteger(n) || n < 1 || n > 200) throw new Trade2Error(400, 'Limite invalide (1 à 200).');
  return { entries: db.prepare('SELECT at, kind, status, message, itemsCount FROM trade2_sync_log WHERE userId = ? ORDER BY id DESC LIMIT ?').all(userId, n) };
}

// ---- Jeton ----
function brokerUnavailable() { return new Trade2Error(503, 'Connexion au courtier indisponible : clé de chiffrement non configurée.', 'broker_unavailable'); }
// Vide la session d'accès (mémoire) du courtier pour ce compte : jamais réutilisée après un changement ou une suppression de jeton.
function forget(userId) {
  try { const c = connectorOverride ? connectorOverride() : connectors.getConnector(); if (c && typeof c.forget === 'function') c.forget(userId); } catch (e) { /* mode indisponible : aucune session à vider */ }
  try { connectors.forget(userId); } catch (e) { /* idem */ }
}
function saveToken(userId, token) {
  if (!tokens.hasEncryptionKey()) throw brokerUnavailable();
  if (!tokens.isValidTokenFormat(token)) throw new Trade2Error(422, 'Jeton invalide : 16 à 512 caractères (lettres, chiffres et . _ ~ + / = -).');
  tokens.save(userId, token);
  forget(userId);
  return { connected: true };
}
function status(userId) {
  const last = db.prepare("SELECT at, status, message FROM trade2_sync_log WHERE userId = ? AND kind IN ('sync', 'auto') ORDER BY id DESC LIMIT 1").get(userId);
  const ok = db.prepare("SELECT at FROM trade2_sync_log WHERE userId = ? AND kind IN ('sync', 'auto') AND status IN ('OK', 'PARTIEL') ORDER BY id DESC LIMIT 1").get(userId);
  const out = { connected: tokens.has(userId), lastSyncAt: tokens.has(userId) && ok ? ok.at : null, oauthAvailable: oauth.available() };
  if (out.connected && last && last.status === 'ECHEC') out.error = last.message;
  if (out.connected && tokens.needsRenew(userId)) out.renewToken = true;
  return out;
}
// Suppression réelle : jeton + données synchronisées (positions et achats en cascade, prix de source questrade). Les saisies manuelles restent. Idempotent.
function deleteToken(userId) {
  db.exec('BEGIN');
  try {
    tokens.remove(userId);
    oauth.clear(userId); // départs de connexion par bouton en attente
    db.prepare("DELETE FROM trade2_positions WHERE userId = ? AND source = 'questrade'").run(userId);
    db.prepare("DELETE FROM trade2_prices WHERE userId = ? AND source = 'questrade'").run(userId);
    div.removeBrokerRows(userId); // dividendes et frais lus chez le courtier ; les saisies manuelles restent
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
  forget(userId);
  t2.housekeeping(userId); // la ligne « Trade (courtier) » de Patrimoine suit (supprimée s'il ne reste aucune position)
  return { connected: false };
}

// ---- Synchronisation ----
const cents = (dollars, rate) => Math.round(Number(dollars) * rate * 100);
const okCents = (c) => Number.isInteger(c) && c > 0 && c <= 100000000000;

// Données du connecteur -> lignes internes (cents CAD) ; compte les éléments ignorés.
// `rates` : { today, at(date) } ; today = 0 si aucun taux (les lignes USD sont alors ignorées et leurs clés notées pour ne pas retirer des positions déjà importées).
function normalize(data, rates) {
  const skipped = { usd: 0, invalid: 0, usdKeys: new Set(), usdConverted: 0 };
  const groups = new Map(); // `${accountType}|${symbol}` -> position agrégée
  const fx = (cur, date) => (cur === 'USD' ? ((date && rates.at && rates.at(date)) || rates.today || 0) : cur === 'CAD' || cur === undefined ? 1 : 0);
  for (const a of data.accounts || []) {
    const accountType = t2.ACCOUNT_TYPES.includes(a.type) ? a.type : 'AUTRE';
    for (const p of a.positions || []) {
      const symbol = typeof p.symbol === 'string' ? p.symbol.trim().toUpperCase() : '';
      const f = fx(p.currency);
      if (!/^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(symbol) || !(p.quantity > 0) || p.quantity > 1e9) { skipped.invalid++; continue; }
      if (!f) { skipped.usd++; skipped.usdKeys.add(accountType + '|' + symbol); continue; }
      if (p.currency === 'USD') skipped.usdConverted++;
      const g = groups.get(accountType + '|' + symbol) || { symbol, accountType, name: '', sector: '', quantity: 0, costCents: 0, priceCents: null, purchases: [], origin: null };
      if (p.currency === 'USD') g.origin = 'USD';
      g.quantity += p.quantity;
      g.costCents += Math.round(p.quantity * cents(p.avgCost, f));
      g.name = g.name || String(p.name || symbol).slice(0, 80);
      g.sector = g.sector || String(p.sector || '').slice(0, 40);
      const pc = p.lastPrice == null ? null : cents(p.lastPrice, f);
      if (okCents(pc)) g.priceCents = pc;
      groups.set(accountType + '|' + symbol, g);
    }
    for (const t of a.transactions || []) {
      const g = groups.get(accountType + '|' + String(t.symbol || '').toUpperCase());
      if (!g) continue; // achat d'une valeur qu'on ne détient plus
      const f = fx(t.currency, t.date), priceCents = f ? cents(t.price, f) : 0; // achat en USD : taux de sa date si connu, sinon du jour
      if (!f) { skipped.usd++; continue; }
      if (!calc.isValidDate(t.date) || t.date < '1970-01-01' || !(t.quantity > 0) || !okCents(priceCents) || !t.externalId) { skipped.invalid++; continue; }
      g.purchases.push({ externalId: a.externalId + ':' + t.externalId, date: t.date, quantity: t.quantity, priceCents });
    }
  }
  return { groups: [...groups.values()], skipped };
}

function apply(userId, data, now, rates) {
  const { groups, skipped } = normalize(data, rates);
  const today = calc.todayMontreal(new Date(now));
  let items = 0, conflicts = 0;
  const seen = new Set();
  db.exec('BEGIN');
  try {
    for (const g of groups) {
      const ex = db.prepare('SELECT id, source FROM trade2_positions WHERE userId = ? AND symbol = ? AND accountType = ?').get(userId, g.symbol, g.accountType);
      if (ex && ex.source !== 'questrade') { conflicts++; continue; } // la saisie manuelle l'emporte
      let id;
      if (ex) {
        id = ex.id;
        if (g.sector) db.prepare('UPDATE trade2_positions SET sector = ? WHERE id = ?').run(g.sector, id);
        db.prepare('UPDATE trade2_positions SET originCurrency = ? WHERE id = ?').run(g.origin, id);
      }
      else {
        if (db.prepare('SELECT COUNT(*) n FROM trade2_positions WHERE userId = ?').get(userId).n >= 500) { skipped.invalid++; continue; }
        id = Number(db.prepare("INSERT INTO trade2_positions (userId, symbol, name, sector, accountType, currency, source, createdAt, originCurrency) VALUES (?, ?, ?, ?, ?, 'CAD', 'questrade', ?, ?)")
          .run(userId, g.symbol, g.name || g.symbol, g.sector || 'Autre', g.accountType, new Date(now).toISOString(), g.origin).lastInsertRowid);
      }
      seen.add(id);
      items++;
      for (const u of g.purchases) {
        if (u.date > today) { skipped.invalid++; continue; }
        const r = db.prepare("INSERT OR IGNORE INTO trade2_purchases (positionId, date, quantity, priceCents, source, externalId) VALUES (?, ?, ?, ?, 'questrade', ?)").run(id, u.date, u.quantity, u.priceCents, u.externalId);
        if (Number(r.changes) > 0) items++;
      }
      // Quantité détenue = celle du courtier. Les achats déjà en base (y compris sortis de la fenêtre de 365 jours) sont comptés depuis la base ;
      // l'écart est porté par une ligne « reprise », recalculée à chaque synchro : positive (titres détenus avant l'historique, au prix moyen du courtier)
      // ou négative (ventes, non reprises une à une : elle réduit la quantité et le coût au prix moyen des achats).
      db.prepare("DELETE FROM trade2_purchases WHERE positionId = ? AND externalId = 'reprise'").run(id);
      const agg = db.prepare('SELECT COALESCE(SUM(quantity), 0) q, COALESCE(SUM(quantity * priceCents), 0) c, MIN(date) mn FROM trade2_purchases WHERE positionId = ?').get(id);
      const gap = Number((g.quantity - agg.q).toFixed(6));
      if (gap > 0) {
        const avg = Math.round(g.costCents / g.quantity);
        if (okCents(avg)) db.prepare("INSERT INTO trade2_purchases (positionId, date, quantity, priceCents, source, externalId) VALUES (?, ?, ?, ?, 'questrade', 'reprise')").run(id, agg.mn ? calc.addDays(agg.mn, -1) : today, gap, avg);
      } else if (gap < 0 && agg.q > 0 && okCents(Math.round(agg.c / agg.q))) {
        db.prepare("INSERT INTO trade2_purchases (positionId, date, quantity, priceCents, source, externalId) VALUES (?, ?, ?, ?, 'questrade', 'reprise')").run(id, today, gap, Math.round(agg.c / agg.q));
      }
      if (okCents(g.priceCents)) {
        db.prepare("INSERT INTO trade2_prices (userId, symbol, date, priceCents, source) VALUES (?, ?, ?, ?, 'questrade') ON CONFLICT(userId, symbol, date) DO UPDATE SET priceCents = excluded.priceCents WHERE trade2_prices.source = 'questrade'")
          .run(userId, g.symbol, today, g.priceCents);
      }
    }
    // Reflet du courtier : une position synchronisée qui n'y figure plus (vendue) est retirée, avec ses achats synchronisés.
    for (const p of db.prepare("SELECT id, symbol, accountType FROM trade2_positions WHERE userId = ? AND source = 'questrade'").all(userId)) {
      if (seen.has(p.id)) continue;
      if (skipped.usdKeys.has(p.accountType + '|' + p.symbol)) continue; // ligne USD ignorée faute de taux (panne passagère) : la position déjà importée est conservée
      db.prepare('DELETE FROM trade2_positions WHERE id = ?').run(p.id);
      db.prepare('DELETE FROM trade2_prices WHERE userId = ? AND symbol = ? AND source = \'questrade\' AND NOT EXISTS (SELECT 1 FROM trade2_positions WHERE userId = ? AND symbol = ?)').run(userId, p.symbol, userId, p.symbol);
    }
    // Dividendes et frais lus dans les activités (jamais d'appel de plus) : idempotent, ne touche jamais aux lignes manuelles.
    const imp = div.importFromBroker(userId, data, rates, today);
    items += imp.dividends + imp.fees;
    skipped.usd += imp.skippedUsd; skipped.invalid += imp.invalid;
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
  const notes = [];
  if (skipped.usd) notes.push(skipped.usd + ' ligne(s) en USD ignorée(s) : taux de change USD/CAD introuvable, réessayez plus tard');
  if (conflicts) notes.push(conflicts + ' position(s) déjà saisie(s) à la main laissée(s) telle(s) quelle(s)');
  if (skipped.invalid) notes.push(skipped.invalid + ' ligne(s) invalide(s) ignorée(s)');
  return { items, notes, usdConverted: skipped.usdConverted };
}

// Taux de change utile à CETTE synchro : celui du connecteur s'il en fournit un (démonstration), sinon la Banque du Canada, et seulement si des lignes USD existent.
const hasUsd = (data) => (data.accounts || []).some((a) => (a.positions || []).some((p) => p.currency === 'USD') || (a.transactions || []).some((t) => t.currency === 'USD') || (a.dividends || []).some((t) => t.currency === 'USD') || (a.fees || []).some((t) => t.currency === 'USD'));
async function ratesFor(data, t0) {
  if (data.usdCad > 0) return { today: Number(data.usdCad), at: null, label: 'taux du connecteur ' + Number(data.usdCad).toFixed(4).replace('.', ',') };
  if (!hasUsd(data)) return { today: 0, at: null, label: '' };
  try {
    const r = await fx.load(t0);
    return { today: r.rate, at: r.at, label: 'taux USD/CAD ' + r.rate.toFixed(4).replace('.', ',') + ' (Banque du Canada, ' + r.date + (r.stale ? ' ; dernier taux connu, service injoignable' : '') + ')' };
  } catch (e) { return { today: 0, at: null, label: '' }; }
}

async function sync(userId, now, opts) {
  const kind = opts && opts.kind === 'auto' ? 'auto' : 'sync';
  if (!tokens.hasEncryptionKey()) throw brokerUnavailable();
  if (!tokens.has(userId)) throw new Trade2Error(409, 'Aucun jeton enregistré : connectez d’abord votre compte Questrade.');
  if (running.has(userId)) throw new Trade2Error(409, 'Une synchronisation est déjà en cours.');
  running.add(userId);
  const t0 = now || Date.now();
  try {
    let data;
    try {
      data = await (connectorOverride ? connectorOverride() : connectors.getConnector()).fetchPortfolio(userId);
    } catch (e) {
      const renew = !!e && e.code === 'TOKEN_RENEW';
      if (renew) tokens.markRenew(userId);
      // Seuls les messages construits par notre code (BrokerError) sont repris ; toute autre erreur reste générique (aucun secret possible).
      const msg = e && e.name === 'BrokerError' ? e.message : 'Erreur inattendue pendant la synchronisation.';
      log(userId, 'ECHEC', 'Échec de synchro : ' + msg, 0, kind, t0);
      throw Object.assign(new Trade2Error(502, msg, renew ? 'renew_token' : 'sync_failed'), { renewToken: renew });
    }
    const rates = await ratesFor(data || {}, t0);
    let r;
    try { r = apply(userId, data || {}, t0, rates); } catch (e) {
      log(userId, 'ECHEC', 'Échec de synchro : données du courtier non enregistrées.', 0, kind, t0);
      throw new Trade2Error(500, 'Données du courtier non enregistrées.', 'sync_failed');
    }
    t2.housekeeping(userId, new Date(t0)); // ligne « Trade (courtier) » de Patrimoine et instantané des autres investissements
    const st = r.notes.length ? 'PARTIEL' : 'OK';
    const message = 'Synchro : ' + r.items + ' élément(s)' + (r.usdConverted && rates.label ? ' ; USD converti(s) au ' + rates.label : '') + (r.notes.length ? ' ; ' + r.notes.join(' ; ') : '') + '.';
    log(userId, st, message, r.items, kind, t0);
    alerts.evaluate(userId, new Date(t0)); // lot 5 : alertes (si l'interrupteur global est allumé) ; ne lève jamais
    return { ok: true, status: st, itemsCount: r.items, message };
  } finally { running.delete(userId); }
}

module.exports = { saveToken, status, deleteToken, sync, syncLog, limited, resetLimits, setConnector, activeConnector, brokerUnavailable, isRunning, log, forget };
