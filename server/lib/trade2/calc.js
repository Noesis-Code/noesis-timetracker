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
    id: pos.id, symbol: pos.symbol, name: pos.name, sector: pos.sector, country: pos.country || null, accountType: pos.accountType, currency: pos.currency, originCurrency: pos.originCurrency || null, source: pos.source,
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
function portfolio(positions, prices, others, today, extras) {
  const stats = allStats(positions, prices, today);
  const dividends = (extras && extras.dividends) || [];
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
    // Lot dividendes et rendement : champs AJOUTÉS à côté du gain sur coût (rien d'existant ne change). Faits seulement : aucun jugement.
    dividendsCents: dividends.reduce((t, d) => (isPaidDividend(d, today) ? t + d.cadCents : t), 0),
    irr: irr(positions, prices, dividends, today), twr: twr(positions, prices, dividends, today),
  };
}

// ---- Rendement : TRI (XIRR) et rendement pondéré dans le temps (TWR). Faits seulement : un taux calculé, jamais un jugement. ----
// Versement : { date, cadCents, status }. Compte seulement un versement REÇU (status 'paid', date <= aujourd'hui, montant converti connu) ; un versement annoncé n'entre jamais dans un calcul.
const isPaidDividend = (d, today) => !!d && d.status === 'paid' && d.date <= today && Number.isInteger(d.cadCents) && d.cadCents > 0;
const MIN_IRR_DAYS = 365; // TRI renvoyé seulement si le premier flux date d'au moins 365 jours
const MAX_PRICE_AGE_DAYS = 35; // TWR : chaque valeur détenue doit avoir un prix connu datant d'au plus 35 jours à chaque point de mesure
const REASONS = {
  insufficient_history: 'Moins d’un an d’historique : le taux annualisé n’est pas calculé.',
  insufficient_prices: 'Prix connus trop anciens ou absents pour mesurer ce rendement.',
  no_data: 'Aucune donnée à calculer.',
  not_computable: 'Le taux n’a pas pu être calculé avec ces données.',
};
const unavailable = (reason, since) => ({ pct: null, annualizedPct: null, reason, message: REASONS[reason], since: since || null });

// XIRR : flux [{ date: 'YYYY-MM-DD', cents }] (négatif = argent versé, positif = argent reçu ou valeur actuelle). Taux annuel r (0,10 = 10 %) tel que
// somme(cents / (1 + r)^(jours depuis le premier flux / 365)) = 0. Newton depuis 10 % (100 itérations au plus, arrêt quand |f| <= 1e-9 x somme des |flux|),
// puis REPLI par bissection sur ]-1 ; borne haute doublée jusqu'à 1e9[ si Newton diverge, sort de ]-1 ; +inf[ ou ne vérifie pas |f| <= 1e-7 x somme des |flux|.
// Racine unique quand les flux changent une seule fois de signe (achats puis versements puis valeur) ; sinon la bissection renvoie une racine du signe trouvé. null si impossible.
function xirr(flows) {
  const fl = (flows || []).filter((f) => f && Number.isInteger(f.cents) && f.cents !== 0 && isValidDate(f.date));
  if (!fl.some((f) => f.cents < 0) || !fl.some((f) => f.cents > 0)) return null;
  const d0 = fl.map((f) => f.date).reduce((a, b) => (a < b ? a : b));
  const pts = fl.map((f) => ({ t: daysBetween(d0, f.date) / 365, c: f.cents }));
  const scale = pts.reduce((t, p) => t + Math.abs(p.c), 0);
  const f = (r) => pts.reduce((t, p) => t + p.c * Math.pow(1 + r, -p.t), 0);
  const df = (r) => pts.reduce((t, p) => t - p.t * p.c * Math.pow(1 + r, -p.t - 1), 0);
  const ok = (r) => Number.isFinite(r) && r > -1 && Math.abs(f(r)) <= 1e-7 * scale;
  let r = 0.1;
  for (let i = 0; i < 100; i++) {
    const v = f(r);
    if (!Number.isFinite(v)) break;
    if (Math.abs(v) <= 1e-9 * scale) return ok(r) ? r : null;
    const d = df(r);
    if (!Number.isFinite(d) || d === 0) break;
    let nr = r - v / d;
    if (!Number.isFinite(nr)) break;
    if (nr <= -1) nr = (r - 1) / 2;
    if (Math.abs(nr - r) < 1e-13) { r = nr; break; }
    r = nr;
  }
  if (ok(r)) return r;
  let lo = -0.999999, hi = 1;
  const flo = f(lo);
  while (Math.sign(f(hi)) === Math.sign(flo) && hi < 1e9) hi *= 2;
  if (Math.sign(f(hi)) === Math.sign(flo) || flo === 0) return null;
  for (let i = 0; i < 300 && hi - lo > 1e-13 * (1 + Math.abs(lo)); i++) {
    const mid = (lo + hi) / 2;
    if (Math.sign(f(mid)) === Math.sign(flo)) lo = mid; else hi = mid;
  }
  const mid = (lo + hi) / 2;
  return ok(mid) ? mid : null;
}
// TRI du courtier : achats (négatifs, coût = quantité x prix, une reprise négative = vente = flux positif), versements reçus (positifs), valeur actuelle (positive, aujourd'hui).
// Seulement après un an (premier flux il y a >= 365 jours), sinon pct null + raison neutre.
function irr(positions, prices, dividends, today) {
  const flows = [];
  (positions || []).forEach((p) => p.purchases.forEach((u) => { if (u.date <= today) { const c = costOf(u); if (c !== 0) flows.push({ date: u.date, cents: -c }); } }));
  (dividends || []).forEach((d) => { if (isPaidDividend(d, today)) flows.push({ date: d.date, cents: d.cadCents }); });
  if (!flows.some((f) => f.cents < 0)) return unavailable('no_data');
  const since = flows.map((f) => f.date).reduce((a, b) => (a < b ? a : b));
  if (daysBetween(since, today) < MIN_IRR_DAYS) return unavailable('insufficient_history', since);
  const value = allStats(positions, prices, today).reduce((t, s) => t + s.valueCents, 0);
  if (value > 0) flows.push({ date: today, cents: value });
  const r = xirr(flows);
  if (r === null) return unavailable('not_computable', since);
  return { pct: Math.round(r * 10000) / 100, annualizedPct: Math.round(r * 10000) / 100, reason: null, message: null, since };
}
// TWR (rendement pondéré dans le temps), reconstitué avec les valeurs connues : prix saisis ou synchronisés et prix d'achat (il n'existe pas d'historique de cours).
// Points de mesure = jours d'achat et de versement, puis aujourd'hui. Pour chaque période : (valeur juste AVANT le flux du jour + versement du jour) / (valeur juste APRÈS le flux précédent),
// chaînées par produit. « Avant » = parts détenues avant ce jour au prix du jour ; « après » = parts détenues ce jour compris. Un versement est un revenu qui sort du portefeuille (pas réinvesti).
// Données jugées SUFFISANTES seulement si, à chaque point de mesure, chaque valeur détenue a un prix connu daté d'au plus 35 jours ; sinon pct null (`insufficient_prices`) : on n'invente rien.
// `pct` = rendement cumulé de la première mesure à aujourd'hui ; `annualizedPct` seulement après 365 jours.
function twr(positions, prices, dividends, today) {
  const lines = timelines(positions, prices);
  const buyDates = [];
  (positions || []).forEach((p) => p.purchases.forEach((u) => { if (u.date <= today) buyDates.push(u.date); }));
  if (!buyDates.length) return unavailable('no_data');
  const divs = (dividends || []).filter((d) => isPaidDividend(d, today));
  const since = buyDates.reduce((a, b) => (a < b ? a : b));
  const lastPointDate = (line, date) => { let r = null; for (const [d] of line || []) { if (d <= date) r = d; else break; } return r; };
  // Valeur à une date ; `strict` = seulement les parts détenues AVANT ce jour. null si un prix manque ou est trop ancien.
  const valueOn = (date, strict) => {
    let total = 0;
    for (const p of positions) {
      const q = p.purchases.reduce((t, u) => (strict ? u.date < date : u.date <= date) ? t + u.quantity : t, 0);
      if (!(q > 0)) continue;
      const line = lines.get(p.symbol), pd = lastPointDate(line, date);
      if (pd === null || daysBetween(pd, date) > MAX_PRICE_AGE_DAYS) return null;
      total += Math.round(q * priceAt(line, date));
    }
    return total;
  };
  const dates = [...new Set(buyDates.concat(divs.map((d) => d.date), [today]))].filter((d) => d >= since).sort();
  let growth = 1, prevAfter = null, periods = 0;
  for (const d of dates) {
    const before = valueOn(d, true), after = valueOn(d, false);
    if (before === null || after === null) return unavailable('insufficient_prices', since);
    if (prevAfter !== null && prevAfter > 0) {
      const income = divs.filter((x) => x.date === d).reduce((t, x) => t + x.cadCents, 0);
      growth *= (before + income) / prevAfter; periods++;
    }
    prevAfter = after;
  }
  if (!periods || !Number.isFinite(growth)) return unavailable('not_computable', since);
  const days = daysBetween(since, today);
  const annualized = days >= MIN_IRR_DAYS ? Math.round((Math.pow(growth, 365 / days) - 1) * 10000) / 100 : null;
  return { pct: Math.round((growth - 1) * 10000) / 100, annualizedPct: annualized, reason: null, message: null, since };
}

// ---- Répartition ----
const ACCOUNT_LABELS = { CELI: 'CELI', REER: 'REER', CELIAPP: 'CELIAPP', AUTRE: 'Autre' };
const OTHERS_KEY = 'autres-investissements';
const NONE_KEY = 'non-precise';
function allocation(positions, prices, others, by, today) {
  const stats = allStats(positions, prices, today);
  const groups = new Map();
  const add = (key, label, v) => { const g = groups.get(key) || { key, label, valueCents: 0 }; g.valueCents += v; groups.set(key, g); };
  const othersValue = others.reduce((t, o) => t + o.valueCents, 0);
  if (by === 'currency' || by === 'country') {
    // Faits seulement : devise d'origine connue (CAD par défaut pour une saisie en CAD) ; pays SAISI par l'utilisateur, jamais déduit. Le reste va dans « Non précisé(e) », sans être deviné.
    const none = by === 'currency' ? 'Non précisée' : 'Non précisé';
    stats.forEach((s) => {
      if (by === 'currency') { const c = s.originCurrency || 'CAD'; add('c:' + c, c, s.valueCents); } else if (s.country) add('p:' + s.country.toLowerCase(), s.country, s.valueCents); else add(NONE_KEY, none, s.valueCents);
    });
    if (others.length) add(NONE_KEY, none, othersValue); // un « autre investissement » n'a ni devise ni pays enregistrés
  } else {
    stats.forEach((s) => (by === 'account' ? add(s.accountType, ACCOUNT_LABELS[s.accountType] || s.accountType, s.valueCents) : add('s:' + (s.sector || 'Autre'), s.sector || 'Autre', s.valueCents)));
    if (others.length) add(OTHERS_KEY, 'Autres investissements', othersValue);
  }
  const list = [...groups.values()].filter((g) => g.valueCents > 0).sort((a, b) => b.valueCents - a.valueCents || (a.label < b.label ? -1 : 1));
  const pcts = percentages(list.map((g) => g.valueCents));
  return { by, currency: 'CAD', asOf: today, totalCents: list.reduce((t, g) => t + g.valueCents, 0), groups: list.map((g, i) => Object.assign({}, g, { pct: pcts[i] })) };
}

// ---- Projection (lot 14) : calcul déterministe fondé UNIQUEMENT sur les hypothèses saisies par l'utilisateur (aucune valeur par défaut, aucune prévision) ----
// Capitalisation mensuelle : taux mensuel i = rendement annuel / 100 / 12 ; n = années x 12 ; cotisation versée à la FIN de chaque mois.
// Valeur finale = départ x (1 + i)^n + cotisation x ((1 + i)^n - 1) / i  (si i = 0 : départ + cotisation x n). Arrondie au cent ; croissance = finale - départ - cotisations (la somme tombe juste).
// Précision : nombres à virgule flottante ; exact à +/- 1 cent tant que le résultat reste sous 1 000 000 000 000 cents (10 G$) ; au-delà, `tooLarge` (aucun montant affiché).
const PROJECTION_MAX_CENTS = 1e12;
function projection(startCents, a) {
  const i = a.returnPct / 100 / 12, n = a.years * 12, g = Math.pow(1 + i, n);
  const fv = startCents * g + a.monthlyCents * (i === 0 ? n : (g - 1) / i);
  const contributionsCents = a.monthlyCents * n;
  if (!Number.isFinite(fv) || fv > PROJECTION_MAX_CENTS) return { tooLarge: true, startCents, contributionsCents, months: n };
  const finalCents = Math.round(fv);
  return { tooLarge: false, startCents, contributionsCents, growthCents: finalCents - startCents - contributionsCents, finalCents, months: n };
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

module.exports = { TZ, FREQS, ACCOUNT_LABELS, todayMontreal, isValidDate, addDays, daysBetween, percentages, timelines, priceAt, costOf, positionStats, positionDetail, allStats, portfolio, allocation, projection, PROJECTION_MAX_CENTS, xirr, irr, twr, isPaidDividend, windowFor, sampleDates, history };
