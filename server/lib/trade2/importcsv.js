// Trade 2, lot 2 de la mission du 28 déc. 2026 : import d'un fichier CSV de positions et d'achats (une ligne = un achat), avec aperçu avant l'enregistrement.
// TOUT OU RIEN : une seule erreur et rien n'est écrit (une transaction). Le texte reçu n'est JAMAIS conservé ni journalisé : il n'existe que le temps de l'analyse
// (aucune table, aucune colonne, aucun log ne le contient ; les messages d'erreur ne citent que des numéros de ligne). Les positions créées sont `manuel` (modifiables).
// Création par les fonctions existantes (addPosition / addPurchase) : mêmes validations, mêmes plafonds. Fiche : docs/trade/trade2-socle.md
const db = require('../../db');
const t2 = require('./index');
const calc = require('./calc');
const fx = require('./fx');

const { Trade2Error } = t2;
const MAX_BYTES = 1000000;
const MAX_LINES = 2000;
const PREVIEW_ROWS = 50, PREVIEW_ERRORS = 100;
const MAX_POSITIONS = 500, MAX_PURCHASES = 1000; // mêmes plafonds que index.js
const HEADER = 'symbole;quantité;prix;devise;date d’achat;type de compte;secteur;pays';
const RATE = { preview: { max: 60, windowMs: 3600e3 }, commit: { max: 20, windowMs: 3600e3 } };
const hits = new Map();
function limited(userId, kind, now = Date.now()) {
  const r = RATE[kind], k = kind + ':' + userId;
  const list = (hits.get(k) || []).filter((x) => now - x < r.windowMs);
  if (list.length >= r.max) { hits.set(k, list); return true; }
  list.push(now); hits.set(k, list);
  return false;
}
const resetLimits = () => hits.clear();

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const COLS = {
  symbol: ['symbole', 'symbol', 'ticker'],
  quantity: ['quantite', 'quantity', 'qte', 'qty'],
  price: ['prix', 'price', 'prix par titre', 'prix d achat'],
  currency: ['devise', 'currency'],
  date: ['date d achat', 'date achat', 'date', 'purchase date'],
  account: ['type de compte', 'compte', 'account', 'account type', 'type compte'],
  sector: ['secteur', 'sector'],
  country: ['pays', 'country']
};
const REQUIRED = ['symbol', 'quantity', 'price', 'currency', 'date', 'account'];
const LABEL = { symbol: 'symbole', quantity: 'quantité', price: 'prix', currency: 'devise', date: 'date d’achat', account: 'type de compte' };

// Découpe CSV : guillemets (séparateur ou saut de ligne entre guillemets, "" = un guillemet). Retourne [{ line, cells }] sans les lignes vides.
function splitRecords(text, sep) {
  const out = [];
  let cells = [], cur = '', q = false, line = 1, start = 1, any = false;
  const endRecord = () => { cells.push(cur); if (any || cells.length > 1 || cells[0].trim()) out.push({ line: start, cells }); cells = []; cur = ''; any = false; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else { if (ch === '\n') line++; cur += ch; }
      continue;
    }
    if (ch === '"') { q = true; any = true; }
    else if (ch === sep) { cells.push(cur); cur = ''; any = true; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; endRecord(); line++; start = line; }
    else { cur += ch; if (ch.trim()) any = true; }
  }
  endRecord();
  return out;
}
function detectSep(text) {
  const first = text.split(/\r\n|\n|\r/).find((l) => l.trim()) || '';
  return (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length && first.indexOf(';') >= 0 ? ';' : ',';
}
function num(s, maxDec) {
  let v = String(s).replace(/[\s\u00a0]/g, '');
  if (v.indexOf(',') >= 0 && v.indexOf('.') >= 0) return null;
  v = v.replace(',', '.');
  if (!new RegExp('^\\d{1,12}(\\.\\d{1,' + maxDec + '})?$').test(v)) return null;
  return Number(v);
}
const accountOf = (s) => { const v = String(s).toUpperCase().replace(/[\s_-]+/g, ''); return t2.ACCOUNT_TYPES.includes(v) ? v : null; };

// Analyse pure (aucune écriture). Retourne { rows, errors, ... } ; une erreur sans ligne (line = null) concerne le fichier entier.
async function analyze(userId, text, now) {
  if (typeof text !== 'string') throw new Trade2Error(400, 'Fichier manquant.');
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new Trade2Error(413, 'Fichier trop volumineux : 1 Mo au plus.');
  text = text.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new Trade2Error(422, 'Le fichier est vide.');
  const recs = splitRecords(text, detectSep(text));
  if (recs.length - 1 > MAX_LINES) throw new Trade2Error(422, 'Trop de lignes : ' + MAX_LINES + ' au plus par fichier.');
  const head = recs[0].cells.map(norm), idx = {};
  for (const k of Object.keys(COLS)) idx[k] = head.findIndex((h) => COLS[k].includes(h));
  const missing = REQUIRED.filter((k) => idx[k] < 0);
  if (missing.length) throw new Trade2Error(422, 'En-tête manquant ou illisible. Colonnes attendues : ' + HEADER + ' (colonnes absentes : ' + missing.map((k) => LABEL[k]).join(', ') + ').');
  if (recs.length < 2) throw new Trade2Error(422, 'Le fichier ne contient aucun achat sous l’en-tête.');

  const today = calc.todayMontreal(now);
  const errors = [], rows = [];
  const err = (line, message) => errors.push({ line, message });
  let rate = null, rateFail = false;
  const needUsd = recs.slice(1).some((r) => String(r.cells[idx.currency] || '').trim().toUpperCase() === 'USD');
  if (needUsd) {
    try { rate = await fx.load(now ? now.getTime() : undefined); } catch (e) { rateFail = true; err(null, 'Le taux de change USD/CAD est introuvable pour l’instant : réessayez plus tard.'); }
  }
  for (const r of recs.slice(1)) {
    const c = (k) => (idx[k] >= 0 && r.cells[idx[k]] !== undefined ? String(r.cells[idx[k]]).trim() : '');
    const before = errors.length, L = r.line;
    if (r.cells.length > head.length) err(L, 'Trop de colonnes (un séparateur dans une valeur ? entourez-la de guillemets).');
    let symbol = c('symbol').toUpperCase();
    if (!symbol) err(L, 'Symbole manquant.'); else if (!/^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(symbol)) err(L, 'Symbole invalide.');
    const qty = num(c('quantity'), 6);
    if (!c('quantity')) err(L, 'Quantité manquante.'); else if (qty === null || !(qty > 0) || qty > 1e9) err(L, 'Quantité invalide (nombre supérieur à 0).');
    const price = num(c('price'), 4);
    if (!c('price')) err(L, 'Prix manquant.'); else if (price === null || !(price > 0)) err(L, 'Prix invalide (nombre supérieur à 0).');
    const cur = c('currency').toUpperCase();
    if (cur !== 'CAD' && cur !== 'USD') err(L, 'Devise inconnue (CAD ou USD).');
    const date = c('date');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !calc.isValidDate(date) || date < '1970-01-01') err(L, 'Date invalide (format AAAA-MM-JJ).');
    else if (date > today) err(L, 'La date ne peut pas être dans le futur.');
    const account = accountOf(c('account'));
    if (!account) err(L, 'Type de compte inconnu (' + t2.ACCOUNT_TYPES.join(', ') + ').');
    const sector = c('sector');
    if (sector && (sector.length > 40 || !t2.noCtl(sector))) err(L, 'Secteur invalide (40 caractères au plus).');
    const country = c('country');
    if (country && (country.length < 2 || country.length > 40 || !t2.noCtl(country))) err(L, 'Pays invalide (2 à 40 caractères).');
    if (errors.length > before) continue;
    let rt = 1;
    if (cur === 'USD') { if (rateFail) continue; rt = rate.at(date) || rate.rate; }
    const priceCents = Math.round(price * rt * 100);
    if (!Number.isInteger(priceCents) || priceCents <= 0 || priceCents > t2.MAX_CENTS) { err(L, 'Prix invalide.'); continue; }
    rows.push({ line: L, symbol, accountType: account, currency: cur, quantity: qty, priceCents, date, sector: sector || null, country: country || null });
  }

  // Positions existantes du compte, groupes du fichier, doublons (même compte, symbole, date, quantité, prix) : chaque achat déjà présent n'absorbe qu'UNE ligne.
  const pos = new Map();
  for (const p of db.prepare('SELECT id, symbol, accountType, source, originCurrency FROM trade2_positions WHERE userId = ?').all(userId)) pos.set(p.accountType + '|' + p.symbol, p);
  const have = new Map(), counts = new Map();
  for (const u of db.prepare('SELECT u.positionId, u.date, u.quantity, u.priceCents FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE p.userId = ?').all(userId)) {
    const k = u.positionId + '|' + u.date + '|' + u.quantity + '|' + u.priceCents;
    have.set(k, (have.get(k) || 0) + 1); counts.set(u.positionId, (counts.get(u.positionId) || 0) + 1);
  }
  const groups = new Map(); // compte|symbole -> { origin, news }
  let created = 0, ignored = 0;
  for (const r of rows) {
    const key = r.accountType + '|' + r.symbol, ex = pos.get(key);
    let g = groups.get(key);
    if (!g) { g = { origin: r.currency, adds: 0 }; groups.set(key, g); }
    if (g.origin !== r.currency) { err(r.line, 'Devise différente d’une autre ligne du même symbole et du même compte.'); continue; }
    if (ex) {
      if (ex.source !== 'manuel') { err(r.line, 'Valeur synchronisée depuis le courtier : lecture seule.'); continue; }
      if ((ex.originCurrency || 'CAD') !== r.currency) { err(r.line, 'Devise différente de la position déjà enregistrée.'); continue; }
      const dk = ex.id + '|' + r.date + '|' + r.quantity + '|' + r.priceCents, n = have.get(dk) || 0;
      if (n > 0) { have.set(dk, n - 1); r.status = 'duplicate'; ignored++; continue; }
    }
    r.status = 'new'; r.newPosition = !ex; g.adds++; created++;
  }
  const newPositions = [...groups.entries()].filter(([k, g]) => !pos.has(k) && g.adds > 0);
  if (pos.size + newPositions.length > MAX_POSITIONS) err(null, 'Limite de ' + MAX_POSITIONS + ' positions dépassée.');
  for (const [k, g] of groups) { const ex = pos.get(k); if (ex && g.adds && (counts.get(ex.id) || 0) + g.adds > MAX_PURCHASES) err(null, 'Limite de ' + MAX_PURCHASES + ' achats par position dépassée.'); }
  errors.sort((a, b) => (a.line === null ? -1 : b.line === null ? 1 : a.line - b.line));
  return { rows, errors, positions: newPositions.length, purchases: created, ignored, lines: recs.length - 1 };
}

async function preview(userId, text, now) {
  if (limited(userId, 'preview')) throw new Trade2Error(429, 'Trop d’analyses de fichiers pour l’instant. Réessayez dans quelques minutes.');
  const a = await analyze(userId, text, now);
  return {
    ok: a.errors.length === 0 && a.purchases > 0, lines: a.lines, positions: a.positions, purchases: a.purchases, ignored: a.ignored,
    rows: a.rows.slice(0, PREVIEW_ROWS).map((r) => ({ line: r.line, symbol: r.symbol, accountType: r.accountType, currency: r.currency, quantity: r.quantity, priceCents: r.priceCents, date: r.date, status: r.status || null })),
    rowsShown: Math.min(a.rows.length, PREVIEW_ROWS), errors: a.errors.slice(0, PREVIEW_ERRORS), errorsCount: a.errors.length
  };
}

async function commit(userId, text, now) {
  if (limited(userId, 'commit')) throw new Trade2Error(429, 'Trop d’imports pour l’instant (20 par heure). Réessayez plus tard.');
  const a = await analyze(userId, text, now); // jamais l'aperçu du client : le fichier est ré-analysé ici
  if (a.errors.length) { const e = new Trade2Error(422, 'Le fichier contient ' + a.errors.length + ' erreur' + (a.errors.length > 1 ? 's' : '') + ' : rien n’a été importé.', 'import_errors'); e.errors = a.errors.slice(0, PREVIEW_ERRORS); e.errorsCount = a.errors.length; throw e; }
  if (!a.purchases) throw new Trade2Error(422, 'Tout est déjà enregistré : rien à importer.', 'import_nothing');
  const sectors = new Map();
  for (const r of a.rows) if (r.sector && !sectors.has(r.accountType + '|' + r.symbol)) sectors.set(r.accountType + '|' + r.symbol, r.sector);
  const countries = new Map();
  for (const r of a.rows) if (r.country && !countries.has(r.accountType + '|' + r.symbol)) countries.set(r.accountType + '|' + r.symbol, r.country);
  t2.tx(() => t2.bulk(userId, () => {
    for (const r of a.rows) {
      if (r.status !== 'new') continue;
      let p = db.prepare('SELECT id FROM trade2_positions WHERE userId = ? AND symbol = ? AND accountType = ?').get(userId, r.symbol, r.accountType);
      if (!p) {
        const made = t2.addPosition(userId, { symbol: r.symbol, sector: sectors.get(r.accountType + '|' + r.symbol), country: countries.get(r.accountType + '|' + r.symbol), accountType: r.accountType }, 'manuel', now);
        if (r.currency === 'USD') db.prepare('UPDATE trade2_positions SET originCurrency = ? WHERE id = ? AND userId = ?').run('USD', made.id, userId);
        p = { id: made.id };
      }
      t2.addPurchase(userId, p.id, { date: r.date, quantity: r.quantity, priceCents: r.priceCents }, 'manuel', now);
    }
  }, now));
  return { positions: a.positions, purchases: a.purchases, ignored: a.ignored };
}

module.exports = { HEADER, MAX_BYTES, MAX_LINES, preview, commit, resetLimits };
