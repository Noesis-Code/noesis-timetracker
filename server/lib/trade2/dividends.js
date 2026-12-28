// Trade 2, lot « dividendes et rendement » (28 déc. 2026) : versements (dividendes) et frais payés. FAITS SEULEMENT (limites AMF) : aucun jugement, aucune comparaison,
// aucun message sur un titre ou sur des frais. Tout en cents entiers ; montant converti en CAD au taux de la DATE (Banque du Canada, ./fx.js), taux mémorisé.
// Deux sources : 'manual' (saisie par l'utilisateur, modifiable) et 'questrade' (lue dans les activités, LECTURE SEULE, dédoublonnée par externalId).
// « Versements annoncés » : saisis par l'utilisateur lui-même (statut 'announced', date future). Le serveur n'annonce rien et n'appelle aucune source externe.
// Fiche : docs/trade/trade2-socle.md
const db = require('../../db');
const calc = require('./calc');
const fx = require('./fx');
const t2 = require('./index');

const { Trade2Error, cleanSymbol, MAX_CENTS, noCtl } = t2;
const CURRENCIES = ['CAD', 'USD'];
const MAX_MANUAL = 5000; // lignes saisies à la main, par table et par compte
const MAX_TOTAL = 20000; // plafond absolu par table et par compte (synchro comprise)
const MIN_RATE = 0.3, MAX_RATE = 5;
const readOnly = () => new Trade2Error(403, 'Donnée du courtier : lecture seule.');

// ---- Validation commune ----
function cleanDate(v, today, future) {
  if (!calc.isValidDate(v) || v < '1970-01-01' || v > '2100-12-31') throw new Trade2Error(400, 'Date invalide.');
  if (!future && v > today) throw new Trade2Error(400, 'La date ne peut pas être dans le futur.');
  return v;
}
function cleanAmount(v) {
  if (!Number.isInteger(v) || v <= 0 || v > MAX_CENTS) throw new Trade2Error(400, 'Montant invalide : un nombre entier de cents, supérieur à zéro.');
  return v;
}
function cleanCurrency(v) {
  if (v === undefined || v === null || v === '') return 'CAD';
  if (!CURRENCIES.includes(v)) throw new Trade2Error(400, 'Devise invalide : CAD ou USD.');
  return v;
}
function cleanAccountType(v) {
  if (v === undefined || v === null || v === '') return null;
  if (!t2.ACCOUNT_TYPES.includes(v)) throw new Trade2Error(400, 'Type de compte invalide.');
  return v;
}
function cleanRate(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < MIN_RATE || v > MAX_RATE) throw new Trade2Error(400, 'Taux de change invalide (entre ' + MIN_RATE + ' et ' + MAX_RATE + ').');
  return Math.round(v * 10000) / 10000;
}
// Taux USD/CAD d'une date : celui que l'utilisateur indique, sinon celui de la Banque du Canada (cache puis appel ; jour ouvrable précédent, 7 jours au plus). null si introuvable.
async function usdRate(date, given, nowMs) {
  if (given) return given;
  let r = fx.rateOn(date);
  if (r === null) { try { await fx.load(nowMs); } catch (e) { /* panne : repli sur ce qui est connu */ } r = fx.rateOn(date); }
  return r;
}
const rateMissing = () => new Trade2Error(422, 'Le taux de change USD/CAD de cette date est introuvable : indiquez-le vous-même (champ fxRate).', 'fx_unavailable');

// ---- Dividendes ----
function cleanDividend(a, today) {
  const symbol = cleanSymbol(a.symbol);
  const amountCents = cleanAmount(a.amountCents);
  const currency = cleanCurrency(a.currency);
  const accountType = cleanAccountType(a.accountType);
  let status = a.status;
  if (status === undefined || status === null || status === '') status = typeof a.payDate === 'string' && a.payDate > today ? 'announced' : 'paid';
  if (status !== 'paid' && status !== 'announced') throw new Trade2Error(400, 'Statut invalide : paid ou announced.');
  const payDate = cleanDate(a.payDate, today, status === 'announced');
  if (status === 'announced' && payDate <= today) throw new Trade2Error(400, 'Un versement annoncé doit avoir une date future.');
  return { symbol, amountCents, currency, accountType, status, payDate, fxRate: cleanRate(a.fxRate) };
}
const divView = (r) => ({ id: r.id, date: r.payDate, symbol: r.symbol, amountCents: r.amountCents, currency: r.currency, cadCents: r.cadCents, fxRate: r.fxRate, status: r.status, source: r.source, accountType: r.accountType });
function ownDividend(userId, id) {
  const r = db.prepare('SELECT * FROM trade2_dividends WHERE id = ? AND userId = ?').get(id, userId);
  if (!r) throw new Trade2Error(404, 'Versement introuvable.');
  return r;
}
async function resolveConversion(c, dateForRate, nowMs, needed) {
  if (c.currency === 'CAD') return { fxRate: 1, cadCents: c.amountCents };
  if (!needed) return c.fxRate ? { fxRate: c.fxRate, cadCents: Math.round(c.amountCents * c.fxRate) } : { fxRate: null, cadCents: null }; // versement annoncé : taux de l'utilisateur seulement, jamais d'estimation
  const rate = await usdRate(dateForRate, c.fxRate, nowMs);
  if (rate === null) throw rateMissing();
  return { fxRate: rate, cadCents: Math.round(c.amountCents * rate) };
}
async function addDividend(userId, a, now) {
  const c = cleanDividend(a || {}, calc.todayMontreal(now));
  if (db.prepare("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = ? AND source = 'manual'").get(userId).n >= MAX_MANUAL) throw new Trade2Error(409, 'Limite de ' + MAX_MANUAL + ' versements atteinte.');
  const conv = await resolveConversion(c, c.payDate, now ? now.getTime() : undefined, c.status === 'paid');
  const info = db.prepare("INSERT INTO trade2_dividends (userId, payDate, symbol, amountCents, currency, cadCents, fxRate, status, source, accountType, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)")
    .run(userId, c.payDate, c.symbol, c.amountCents, c.currency, conv.cadCents, conv.fxRate, c.status, c.accountType, new Date().toISOString());
  return divView(ownDividend(userId, Number(info.lastInsertRowid)));
}
async function updateDividend(userId, id, a, now) {
  const cur = ownDividend(userId, id);
  if (cur.source !== 'manual') throw readOnly();
  const c = cleanDividend(a || {}, calc.todayMontreal(now));
  const conv = await resolveConversion(c, c.payDate, now ? now.getTime() : undefined, c.status === 'paid');
  db.prepare('UPDATE trade2_dividends SET payDate = ?, symbol = ?, amountCents = ?, currency = ?, cadCents = ?, fxRate = ?, status = ?, accountType = ? WHERE id = ? AND userId = ?')
    .run(c.payDate, c.symbol, c.amountCents, c.currency, conv.cadCents, conv.fxRate, c.status, c.accountType, id, userId);
  return divView(ownDividend(userId, id));
}
function removeDividend(userId, id) {
  const cur = ownDividend(userId, id);
  if (cur.source !== 'manual') throw readOnly();
  db.prepare('DELETE FROM trade2_dividends WHERE id = ? AND userId = ?').run(id, userId);
  return { ok: true };
}
function cleanYear(q) {
  if (q === undefined || q === null || q === '') return null;
  if (!/^\d{4}$/.test(String(q)) || Number(q) < 1970 || Number(q) > 2100) throw new Trade2Error(400, 'Année invalide.');
  return String(q);
}
// Lecture : versements reçus (récents d'abord), versements annoncés (le plus proche d'abord, jamais dans les totaux), total par année civile. Faits seulement.
function listDividends(userId, q, now) {
  const year = cleanYear(q && q.year);
  const today = calc.todayMontreal(now);
  const all = db.prepare('SELECT * FROM trade2_dividends WHERE userId = ? ORDER BY payDate DESC, id DESC').all(userId);
  const paidAll = all.filter((r) => r.status === 'paid' && r.payDate <= today);
  const byYear = new Map();
  paidAll.forEach((r) => { const y = r.payDate.slice(0, 4), g = byYear.get(y) || { year: Number(y), totalCents: 0, count: 0 }; g.totalCents += r.cadCents || 0; g.count++; byYear.set(y, g); });
  const inYear = (r) => !year || r.payDate.slice(0, 4) === year;
  return {
    currency: 'CAD', asOf: today,
    dividends: paidAll.filter(inYear).map(divView),
    announced: all.filter((r) => r.status === 'announced').filter(inYear).reverse().map(divView),
    byYear: [...byYear.values()].sort((a, b) => b.year - a.year),
    totalCents: paidAll.reduce((t, r) => t + (r.cadCents || 0), 0),
  };
}

// ---- Frais payés ----
function cleanCategory(v) {
  if (v === undefined || v === null || v === '') return 'autre';
  if (typeof v !== 'string') throw new Trade2Error(400, 'Catégorie invalide.');
  const s = v.trim();
  if (!s || s.length > 30 || !noCtl(s)) throw new Trade2Error(400, 'Catégorie invalide : 1 à 30 caractères.');
  return s;
}
function cleanFee(a, today) {
  return { feeDate: cleanDate(a.date, today, false), amountCents: cleanAmount(a.amountCents), currency: cleanCurrency(a.currency), category: cleanCategory(a.category), accountType: cleanAccountType(a.accountType), fxRate: cleanRate(a.fxRate) };
}
const feeView = (r) => ({ id: r.id, date: r.feeDate, amountCents: r.amountCents, currency: r.currency, cadCents: r.cadCents, fxRate: r.fxRate, category: r.category, source: r.source, accountType: r.accountType });
function ownFee(userId, id) {
  const r = db.prepare('SELECT * FROM trade2_fees WHERE id = ? AND userId = ?').get(id, userId);
  if (!r) throw new Trade2Error(404, 'Frais introuvable.');
  return r;
}
async function addFee(userId, a, now) {
  const c = cleanFee(a || {}, calc.todayMontreal(now));
  if (db.prepare("SELECT COUNT(*) n FROM trade2_fees WHERE userId = ? AND source = 'manual'").get(userId).n >= MAX_MANUAL) throw new Trade2Error(409, 'Limite de ' + MAX_MANUAL + ' lignes de frais atteinte.');
  const conv = await resolveConversion(c, c.feeDate, now ? now.getTime() : undefined, true);
  const info = db.prepare("INSERT INTO trade2_fees (userId, feeDate, amountCents, currency, cadCents, fxRate, category, source, accountType, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)")
    .run(userId, c.feeDate, c.amountCents, c.currency, conv.cadCents, conv.fxRate, c.category, c.accountType, new Date().toISOString());
  return feeView(ownFee(userId, Number(info.lastInsertRowid)));
}
async function updateFee(userId, id, a, now) {
  const cur = ownFee(userId, id);
  if (cur.source !== 'manual') throw readOnly();
  const c = cleanFee(a || {}, calc.todayMontreal(now));
  const conv = await resolveConversion(c, c.feeDate, now ? now.getTime() : undefined, true);
  db.prepare('UPDATE trade2_fees SET feeDate = ?, amountCents = ?, currency = ?, cadCents = ?, fxRate = ?, category = ?, accountType = ? WHERE id = ? AND userId = ?')
    .run(c.feeDate, c.amountCents, c.currency, conv.cadCents, conv.fxRate, c.category, c.accountType, id, userId);
  return feeView(ownFee(userId, id));
}
function removeFee(userId, id) {
  const cur = ownFee(userId, id);
  if (cur.source !== 'manual') throw readOnly();
  db.prepare('DELETE FROM trade2_fees WHERE id = ? AND userId = ?').run(id, userId);
  return { ok: true };
}
// Lecture : lignes (récentes d'abord) et total par année civile (avec le détail par catégorie choisie par l'utilisateur). AUCUNE comparaison, aucun repère, aucun jugement.
function listFees(userId, q, now) {
  const year = cleanYear(q && q.year);
  const all = db.prepare('SELECT * FROM trade2_fees WHERE userId = ? ORDER BY feeDate DESC, id DESC').all(userId);
  const years = new Map();
  all.forEach((r) => {
    const y = r.feeDate.slice(0, 4), g = years.get(y) || { year: Number(y), totalCents: 0, count: 0, cats: new Map() };
    g.totalCents += r.cadCents; g.count++;
    const k = r.category.toLowerCase(), c = g.cats.get(k) || { category: r.category, totalCents: 0 };
    c.totalCents += r.cadCents; g.cats.set(k, c); years.set(y, g);
  });
  return {
    currency: 'CAD', asOf: calc.todayMontreal(now),
    fees: all.filter((r) => !year || r.feeDate.slice(0, 4) === year).map(feeView),
    byYear: [...years.values()].sort((a, b) => b.year - a.year).map((g) => ({ year: g.year, totalCents: g.totalCents, count: g.count, byCategory: [...g.cats.values()].sort((a, b) => b.totalCents - a.totalCents || (a.category < b.category ? -1 : 1)) })),
  };
}

// ---- Lecture depuis le courtier (appelée par la synchro, DANS sa transaction) ----
// Entrées de connecteur : account.dividends [{ externalId, date, symbol, amount, currency }], account.fees [{ externalId, date, amount, currency, category }] (montants en dollars décimaux, positifs).
// Idempotent : INSERT OR IGNORE sur (userId, externalId) ; une synchro ne modifie, ne supprime ni ne remplace JAMAIS une ligne existante (manuelle comprise).
// `rates` : { today, at(date) } comme la synchro ; une ligne USD sans taux est ignorée (comptée dans `skippedUsd`).
function importFromBroker(userId, data, rates, today) {
  const out = { dividends: 0, fees: 0, skippedUsd: 0, invalid: 0 };
  const rateOf = (cur, date) => (cur === 'USD' ? ((rates.at && rates.at(date)) || rates.today || 0) : 1);
  let nd = db.prepare('SELECT COUNT(*) n FROM trade2_dividends WHERE userId = ?').get(userId).n;
  let nf = db.prepare('SELECT COUNT(*) n FROM trade2_fees WHERE userId = ?').get(userId).n;
  const stamp = new Date().toISOString();
  for (const a of data.accounts || []) {
    const accountType = t2.ACCOUNT_TYPES.includes(a.type) ? a.type : 'AUTRE';
    for (const d of a.dividends || []) {
      const symbol = typeof d.symbol === 'string' ? d.symbol.trim().toUpperCase() : '';
      const cents = Math.round(Number(d.amount) * 100), cur = d.currency === 'USD' ? 'USD' : 'CAD';
      if (!/^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(symbol) || !calc.isValidDate(d.date) || d.date < '1970-01-01' || d.date > today || !(cents > 0) || cents > MAX_CENTS || !d.externalId) { out.invalid++; continue; }
      const f = rateOf(cur, d.date);
      if (!f) { out.skippedUsd++; continue; }
      if (nd >= MAX_TOTAL) { out.invalid++; continue; }
      const r = db.prepare("INSERT OR IGNORE INTO trade2_dividends (userId, payDate, symbol, amountCents, currency, cadCents, fxRate, status, source, accountType, externalId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, 'paid', 'questrade', ?, ?, ?)")
        .run(userId, d.date, symbol, cents, cur, Math.round(cents * f), f, accountType, String(a.externalId) + ':' + d.externalId, stamp);
      if (Number(r.changes) > 0) { out.dividends++; nd++; }
    }
    for (const x of a.fees || []) {
      const cents = Math.round(Number(x.amount) * 100), cur = x.currency === 'USD' ? 'USD' : 'CAD';
      if (!calc.isValidDate(x.date) || x.date < '1970-01-01' || x.date > today || !(cents > 0) || cents > MAX_CENTS || !x.externalId) { out.invalid++; continue; }
      const f = rateOf(cur, x.date);
      if (!f) { out.skippedUsd++; continue; }
      if (nf >= MAX_TOTAL) { out.invalid++; continue; }
      const r = db.prepare("INSERT OR IGNORE INTO trade2_fees (userId, feeDate, amountCents, currency, cadCents, fxRate, category, source, accountType, externalId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, 'questrade', ?, ?, ?)")
        .run(userId, x.date, cents, cur, Math.round(cents * f), f, x.category === 'commission' ? 'commission' : 'autre', accountType, String(a.externalId) + ':' + x.externalId, stamp);
      if (Number(r.changes) > 0) { out.fees++; nf++; }
    }
  }
  return out;
}
// « Retirer Questrade » : seules les lignes venues du courtier sont supprimées, les saisies manuelles restent (dans la transaction de l'appelant).
function removeBrokerRows(userId) {
  db.prepare("DELETE FROM trade2_dividends WHERE userId = ? AND source = 'questrade'").run(userId);
  db.prepare("DELETE FROM trade2_fees WHERE userId = ? AND source = 'questrade'").run(userId);
}

module.exports = { CURRENCIES, addDividend, updateDividend, removeDividend, listDividends, addFee, updateFee, removeFee, listFees, importFromBroker, removeBrokerRows };
