// Trade 2 : calculs PURS (aucun accès à la base, aucune horloge cachée : `today` est toujours passé). Tout en cents entiers, CAD seulement.
// Entrées : positions [{ id, symbol, name, sector, accountType, currency, source, purchases: [{ id, date, quantity, priceCents, source }] }]
//           prix saisis ou synchronisés [{ symbol, date, priceCents }] ; autres investissements [{ id, name, kind, qty, valueCents }].
// Un prix connu = un prix saisi/synchronisé OU le prix d'un achat (à sa date) ; à une date donnée, c'est le dernier prix connu à cette date ou avant.
const TZ = 'America/Montreal';
const FREQS = ['court', 'moyen', 'long'];
const SHORT_DAYS = 31; // court : 31 derniers jours, aujourd'hui compris
const MEDIUM_DAYS = 365; // moyen : 365 derniers jours, aujourd'hui compris
const MAX_POINTS = 120; // long : au plus ~120 points sur la courbe

// ---- Dates (YYYY-MM-DD, calendrier grégorien, calculs en UTC pour éviter tout décalage d'heure d'été) ----
function todayMontreal(now) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now || new Date());
  const g = (t) => parts.find((p) => p.type === t).value;
  return g('year') + '-' + g('month') + '-' + g('day');
}
function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const dayNum = (s) => Math.round(new Date(s + 'T00:00:00Z').getTime() / 86400000);
function addDays(s, n) { return new Date((dayNum(s) + n) * 86400000).toISOString().slice(0, 10); }
const daysBetween = (a, b) => dayNum(b) - dayNum(a);

// ---- Pourcentages : arrondis au centième, la somme vaut exactement 100,00 (plus grand reste) ----
function percentages(values) {
  const total = values.reduce((t, v) => t + v, 0);
  if (!(total > 0)) return values.map(() => 0);
  const raw = values.map((v) => v / total * 10000); // centièmes de pour cent
  const base = raw.map(Math.floor);
  let left = 10000 - base.reduce((t, v) => t + v, 0);
  raw.map((r, i) => ({ i, f: r - base[i] })).sort((a, b) => b.f - a.f || a.i - b.i).forEach((x) => { if (left > 0) { base[x.i] += 1; left -= 1; } });
  return base.map((b) => b / 100);
}
const pct2 = (num, den) => (den > 0 ? Math.round(num / den * 10000) / 100 : null);

// ---- Prix ----
function timelines(positions, prices) {
  const maps = new Map(); // symbol -> Map(date -> priceCents)
  const get = (sym) => { if (!maps.has(sym)) maps.set(sym, new Map()); return maps.get(sym); };
  positions.forEach((p) => p.purchases.forEach((u) => get(p.symbol).set(u.date, u.priceCents)));
  (prices || []).forEach((r) => { if (maps.has(r.symbol) || positions.some((p) => p.symbol === r.symbol)) get(r.symbol).set(r.date, r.priceCents); }); // un prix saisi l'emporte sur celui d'un achat le même jour
  const out = new Map();
  maps.forEach((m, sym) => out.set(sym, [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))));
  return out;
}
function priceAt(line, date) {
  let r = null;
  for (const [d, p] of line || []) { if (d <= date) r = p; else break; }
  return r;
}
const costOf = (u) => Math.round(u.quantity * u.priceCents);
const qtyAt = (pos, date) => pos.purchases.reduce((t, u) => (u.date <= date ? t + u.quantity : t), 0);
const valueAt = (pos, line, date) => {
  const q = qtyAt(pos, date);
  if (!(q > 0)) return 0;
  const p = priceAt(line, date);
  return p === null ? 0 : Math.round(q * p);
};

// ---- Positions ----
function positionStats(pos, line, today) {
  const purchases = pos.purchases.filter((u) => u.date <= today);
  const quantity = purchases.reduce((t, u) => t + u.quantity, 0);
  const costCents = purchases.reduce((t, u) => t + costOf(u), 0);
  const price = priceAt(line, today);
  const valueCents = quantity > 0 && price !== null ? Math.round(quantity * price) : 0;
  const gainCents = valueCents - costCents;
  return {
    id: pos.id, symbol: pos.symbol, name: pos.name, sector: pos.sector, accountType: pos.accountType, currency: pos.currency, originCurrency: pos.originCurrency || null, source: pos.source,
    quantity, avgPriceCents: quantity > 0 ? Math.round(costCents / quantity) : null, costCents, priceCents: price, valueCents, gainCents,
    performancePct: pct2(gainCents, costCents), purchasesCount: purchases.length,
  };
}
function positionDetail(pos, line, today) {
  const s = positionStats(pos, line, today);
  const price = s.priceCents;
  s.purchases = pos.purchases.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id)).map((u) => {
    const cost = costOf(u);
    const value = price === null ? 0 : Math.round(u.quantity * price);
    return { id: u.id, date: u.date, quantity: u.quantity, priceCents: u.priceCents, costCents: cost, valueCents: value, gainCents: value - cost, performancePct: pct2(value - cost, cost), source: u.source };
  });
  return s;
}
function allStats(positions, prices, today) {
  const lines = timelines(positions, prices);
  return positions.map((p) => positionStats(p, lines.get(p.symbol), today));
}

// ---- Portefeuille ----
function portfolio(positions, prices, others, today) {
  const stats = allStats(positions, prices, today);
  const brokerValue = stats.reduce((t, s) => t + s.valueCents, 0);
  const brokerCost = stats.reduce((t, s) => t + s.costCents, 0);
  const othersValue = others.reduce((t, o) => t + o.valueCents, 0);
  const types = [...new Set(stats.map((s) => s.accountType))];
  const shares = percentages(types.map((t) => stats.filter((s) => s.accountType === t).reduce((a, s) => a + s.valueCents, 0)));
  const accounts = types.map((t, i) => {
    const rows = stats.filter((s) => s.accountType === t);
    const value = rows.reduce((a, s) => a + s.valueCents, 0), cost = rows.reduce((a, s) => a + s.costCents, 0);
    return { accountType: t, valueCents: value, costCents: cost, gainCents: value - cost, returnPct: pct2(value - cost, cost), sharePct: shares[i], positionsCount: rows.length };
  });
  return {
    currency: 'CAD', asOf: today, totalCents: brokerValue + othersValue,
    // Rendement hors apports : plus-value du courtier rapportée à ce qui y a été investi ; les autres investissements (saisis à la main, sans prix de revient) en sont exclus.
    broker: { valueCents: brokerValue, costCents: brokerCost, gainCents: brokerValue - brokerCost, returnPct: pct2(brokerValue - brokerCost, brokerCost), positionsCount: stats.length, accounts },
    others: { valueCents: othersValue, items: others.map((o) => ({ id: o.id, name: o.name, kind: o.kind, qty: o.qty, valueCents: o.valueCents })) },
    gainCents: brokerValue - brokerCost, returnPct: pct2(brokerValue - brokerCost, brokerCost), returnScope: 'courtier',
  };
}

// ---- Répartition ----
const ACCOUNT_LABELS = { CELI: 'CELI', REER: 'REER', CELIAPP: 'CELIAPP', AUTRE: 'Autre' };
const OTHERS_KEY = 'autres-investissements';
function allocation(positions, prices, others, by, today) {
  const stats = allStats(positions, prices, today);
  const groups = new Map();
  const add = (key, label, v) => { const g = groups.get(key) || { key, label, valueCents: 0 }; g.valueCents += v; groups.set(key, g); };
  stats.forEach((s) => (by === 'account' ? add(s.accountType, ACCOUNT_LABELS[s.accountType] || s.accountType, s.valueCents) : add('s:' + (s.sector || 'Autre'), s.sector || 'Autre', s.valueCents)));
  const othersValue = others.reduce((t, o) => t + o.valueCents, 0);
  if (others.length) add(OTHERS_KEY, 'Autres investissements', othersValue);
  const list = [...groups.values()].filter((g) => g.valueCents > 0).sort((a, b) => b.valueCents - a.valueCents || (a.label < b.label ? -1 : 1));
  const pcts = percentages(list.map((g) => g.valueCents));
  return { by, currency: 'CAD', asOf: today, totalCents: list.reduce((t, g) => t + g.valueCents, 0), groups: list.map((g, i) => Object.assign({}, g, { pct: pcts[i] })) };
}

// ---- Historique ----
function windowFor(freq, positions, today, extraDates) {
  if (!FREQS.includes(freq)) throw new RangeError('freq');
  if (freq === 'court') return { from: addDays(today, -(SHORT_DAYS - 1)), to: today, step: 1 };
  if (freq === 'moyen') return { from: addDays(today, -(MEDIUM_DAYS - 1)), to: today, step: 7 };
  const dates = [];
  positions.forEach((p) => p.purchases.forEach((u) => { if (u.date <= today) dates.push(u.date); }));
  (extraDates || []).forEach((d) => { if (d <= today) dates.push(d); });
  const from = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : today;
  return { from, to: today, step: Math.max(1, Math.ceil(daysBetween(from, today) / MAX_POINTS)) };
}
function sampleDates(w) {
  const out = [];
  for (let d = w.from; d < w.to; d = addDays(d, w.step)) out.push(d);
  out.push(w.to);
  return out;
}
// Rendement hors apports sur la fenêtre (méthode de Dietz modifiée) : les achats de la fenêtre sont des apports, pondérés par le temps restant.
function windowReturn(subset, lines, w, freq) {
  const D = daysBetween(w.from, w.to);
  const v1 = subset.reduce((t, p) => t + valueAt(p, lines.get(p.symbol), w.to), 0);
  const long = freq === 'long';
  const v0 = long ? 0 : subset.reduce((t, p) => t + valueAt(p, lines.get(p.symbol), w.from), 0);
  let flows = 0, weighted = 0;
  subset.forEach((p) => p.purchases.forEach((u) => {
    if (u.date > w.to || (long ? u.date < w.from : u.date <= w.from)) return;
    const c = costOf(u), t = daysBetween(w.from, u.date);
    flows += c; weighted += D > 0 ? c * (D - t) / D : c;
  }));
  const den = v0 + weighted;
  // Trop peu de temps investi (achats très récents) : le rendement n'aurait aucun sens, on ne l'affiche pas.
  return den > 0 && den >= 0.1 * (v0 + flows) ? Math.round((v1 - v0 - flows) / den * 10000) / 100 : null;
}
function seriesOf(subset, lines, dates) { return dates.map((d) => ({ date: d, valueCents: subset.reduce((t, p) => t + valueAt(p, lines.get(p.symbol), d), 0) })); }

// « Autres investissements » : instantanés quotidiens [{ date, othersCents }] triés. Valeur à une date = dernier instantané à cette date ou avant ; AVANT le premier : aucune valeur
// (l'historique démarre au premier instantané, rien n'est reconstitué).
function othersAt(snaps, date) {
  let r = null;
  for (const s of snaps) { if (s.date <= date) r = s.othersCents; else break; }
  return r;
}
function history(positions, prices, { freq, by, symbol, today, snapshots }) {
  const lines = timelines(positions, prices);
  const snaps = by === 'value' ? [] : (snapshots || []);
  const w = windowFor(freq, positions, today, snaps.map((s) => s.date));
  const dates = sampleDates(w);
  const head = { freq, by, currency: 'CAD', from: w.from, to: w.to, step: w.step };
  if (by === 'value') {
    const subset = positions.filter((p) => p.symbol === symbol);
    const purchases = [];
    subset.forEach((p) => p.purchases.forEach((u) => { if (u.date >= w.from && u.date <= w.to) purchases.push({ id: u.id, positionId: p.id, accountType: p.accountType, date: u.date, quantity: u.quantity, priceCents: u.priceCents }); }));
    purchases.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
    const st = allStats(subset, prices, today);
    const qty = st.reduce((t, s) => t + s.quantity, 0), cost = st.reduce((t, s) => t + s.costCents, 0);
    return Object.assign(head, { symbol, name: subset.length ? subset[0].name : null, quantity: qty, avgPriceCents: qty > 0 ? Math.round(cost / qty) : null,
      points: seriesOf(subset, lines, dates), purchases, returnPct: windowReturn(subset, lines, w, freq) });
  }
  const keyOf = (p) => (by === 'account' ? p.accountType : p.sector || 'Autre');
  const brokerTotal = seriesOf(positions, lines, dates);
  const othersPoints = dates.map((d) => ({ date: d, valueCents: othersAt(snaps, d) })).filter((p) => p.valueCents !== null);
  const total = brokerTotal.map((p) => { const o = othersAt(snaps, p.date); return o === null ? p : { date: p.date, valueCents: p.valueCents + o }; });
  const keys = [...new Set(positions.map(keyOf))].sort();
  const series = keys.map((k) => { const sub = positions.filter((p) => keyOf(p) === k); return { key: k, label: by === 'account' ? (ACCOUNT_LABELS[k] || k) : k, points: seriesOf(sub, lines, dates), returnPct: windowReturn(sub, lines, w, freq) }; });
  // `points` = courtier + autres investissements (ces derniers seulement à partir du premier instantané) ; `others` = la série seule ; `series` reste celle du courtier.
  const others = { key: OTHERS_KEY, label: 'Autres investissements', startsAt: snaps.length ? snaps[0].date : null, points: othersPoints };
  return Object.assign(head, { points: total, returnPct: windowReturn(positions, lines, w, freq), series, others });
}

module.exports = { TZ, FREQS, ACCOUNT_LABELS, todayMontreal, isValidDate, addDays, daysBetween, percentages, timelines, priceAt, costOf, positionStats, positionDetail, allStats, portfolio, allocation, windowFor, sampleDates, history };
