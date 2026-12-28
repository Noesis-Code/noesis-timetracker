// Comptabilité, lot 9 « Budget et prévisions » (23 déc. 2026) : budget par catégorie et par mois, prévu contre réel, trésorerie prévue sur 8 semaines, seuil de rentabilité.
// Principe (Gaspard, 22 déc.) : tout est CALCULÉ à partir du journal et des factures ; l'utilisateur ne saisit que ses budgets (montant par catégorie et par mois) et, au besoin,
// la marque « fixe » ou « variable » d'une charge. Catégories = comptes de produits (4xxx) et de charges (5xxx, 6xxx) du plan comptable de compta.js : rien d'inventé.
// Tout est une ESTIMATION (jamais un engagement) : la trésorerie ne compte que les factures à recevoir, les factures de fournisseurs à payer (à leur échéance), les charges récurrentes détectées et le budget restant des mois à venir (sans double compte, jamais de ventes inventées) ;
// le seuil de rentabilité repose sur les 3 derniers mois complets et ne donne aucun chiffre quand les données manquent. Montants en cents entiers, tout filtré par (userId, activityId).
// Jours et mois : dates AAAA-MM-JJ du journal ; « aujourd'hui » = fuseau America/Toronto (compta.today). Tables : ON DELETE CASCADE vers users (Loi 25), exportées sous la clé « compta ».
const db = require('../db');
const c = require('./compta');
const fact = require('./compta-factures');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_budgets (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  account TEXT NOT NULL,
  cents INTEGER NOT NULL,
  PRIMARY KEY (userId, activityId, month, account)
);
CREATE TABLE IF NOT EXISTS compta_cost_marks (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  account TEXT NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (userId, activityId, account)
);
`);

const fail = c.fail;
const HORIZON_WEEKS = 8;
const MAX_LINES = 40;
// Catégories budgétables : produits (4xxx), coûts (5xxx) et charges (6xxx) du plan comptable. Les charges 6xxx et les ventes sont toujours proposées ; les coûts 5xxx seulement s'ils ont un montant.
// T02 : le plan est celui de l'activité (comptes par défaut + personnalisés) ; un compte masqué sort des choix mais garde son budget et ses chiffres (rien n'est perdu).
const isBudgetAccount = (a, userId, aid) => typeof a === 'string' && Object.prototype.hasOwnProperty.call(c.planOf(userId, aid).names, a) && /^[456]/.test(a);
const isExpense = (a) => a[0] === '5' || a[0] === '6';

// ----- Dates (chaînes AAAA-MM-JJ, calcul en UTC : aucune dérive de fuseau) -----
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
function addMonths(m, n) { let y = Number(m.slice(0, 4)), k = Number(m.slice(5, 7)) - 1 + n; y += Math.floor(k / 12); k = ((k % 12) + 12) % 12; return y + '-' + String(k + 1).padStart(2, '0'); }
const daysInMonth = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
const monthEnd = (m) => m + '-' + String(daysInMonth(m)).padStart(2, '0');
const validMonth = (m) => c.isMonth(m) && c.isDate(m + '-01');
// Jour civil de Toronto pour un instant donné (testable : la limite de mois dépend du fuseau, pas de UTC).
const dayOf = (instant) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);

// ----- Lecture du journal -----
// Solde net par mois et par compte : { 'AAAA-MM': { compte: { debit, credit } } } (originaux et inverses, une annulation s'annule d'elle-même, comme compta.js).
function monthlyBalances(userId, aid, from, to) {
  const rows = db.prepare(`SELECT substr(e.date, 1, 7) AS m, l.account AS account, SUM(l.debit) AS d, SUM(l.credit) AS c FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId
    WHERE e.userId = ? AND e.activityId = ? AND e.date >= ? AND e.date <= ? AND e.type <> 'clo' GROUP BY m, l.account`).all(userId, aid, from, to); // T13 : jamais l'écriture de clôture d'exercice
  const out = {};
  rows.forEach((r) => { (out[r.m] = out[r.m] || {})[r.account] = { debit: r.d, credit: r.c }; });
  return out;
}
// Montant d'une catégorie : produits = crédit - débit ; charges = débit - crédit.
function amountOf(bal, month, account) {
  const x = ((bal[month] || {})[account]) || { debit: 0, credit: 0 };
  return account[0] === '4' ? x.credit - x.debit : x.debit - x.credit;
}
function firstMonth(userId, aid) {
  const r = db.prepare('SELECT MIN(date) AS d FROM compta_entries WHERE userId = ? AND activityId = ? AND type NOT IN (\'ouv\', \'clo\')').get(userId, aid);
  return r && r.d ? r.d.slice(0, 7) : null;
}
// Les trois mois complets qui précèdent `month`, sans remonter avant le premier mois de saisies : { months, n }.
function lookback(userId, aid, month) {
  const fm = firstMonth(userId, aid), months = [];
  for (let i = 3; i >= 1; i--) { const m = addMonths(month, -i); if (fm && m >= fm) months.push(m); }
  return { months, n: months.length };
}

// ----- Budgets -----
function budgetsOf(userId, aid, month) {
  const m = {};
  db.prepare('SELECT account, cents FROM compta_budgets WHERE userId = ? AND activityId = ? AND month = ?').all(userId, aid, month).forEach((r) => { m[r.account] = r.cents; });
  return m;
}
// lines : [{ account, cents }] déjà validées par la route ; 0 retire la ligne. Remplace seulement les catégories envoyées.
function saveBudget(userId, aid, month, lines) {
  c.tx(() => {
    const up = db.prepare(`INSERT INTO compta_budgets (userId, activityId, month, account, cents) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(userId, activityId, month, account) DO UPDATE SET cents = excluded.cents`);
    const del = db.prepare('DELETE FROM compta_budgets WHERE userId = ? AND activityId = ? AND month = ? AND account = ?');
    lines.forEach((l) => { if (l.cents > 0) up.run(userId, aid, month, l.account, l.cents); else del.run(userId, aid, month, l.account); });
  });
  return budget(userId, aid, month);
}
const pct = (gap, base) => (base > 0 ? Math.round((gap * 100) / base) : null);
// Budget d'un mois : par catégorie, le budget, celui du mois précédent, la moyenne des 3 mois précédents (calculée) et le réel (prévu contre réel : écart en $ et en %).
function budget(userId, aid, month) {
  const lb = lookback(userId, aid, month), prevM = addMonths(month, -1);
  const bal = monthlyBalances(userId, aid, addMonths(month, -3) + '-01', monthEnd(month));
  const cur = budgetsOf(userId, aid, month), prev = budgetsOf(userId, aid, prevM);
  const plan = c.planOf(userId, aid), names = plan.names, accounts = new Set(Object.keys(names).filter((a) => (a[0] === '4' || a[0] === '6') && a !== '6900' && a !== '4900' && a !== '6950' && !plan.hidden.has(a))); // T16 / T17 : dotation, gain et perte de change n'apparaissent que lorsqu'ils ont un montant
  Object.keys(names).filter((a) => a[0] === '5' || a === '6900' || a === '4900' || a === '6950' || (plan.hidden.has(a) && /^[46]/.test(a))).forEach((a) => { if (cur[a] || prev[a] || amountOf(bal, month, a) || lb.months.some((m) => amountOf(bal, m, a))) accounts.add(a); });
  const cats = [...accounts].sort().map((a) => {
    const actual = amountOf(bal, month, a), b = cur[a] || 0;
    const avg3 = lb.n ? Math.round(lb.months.reduce((s, m) => s + amountOf(bal, m, a), 0) / lb.n) : 0;
    const gap = actual - b;
    return { account: a, name: names[a], kind: a[0] === '4' ? 'revenu' : 'charge', budget: b, prevBudget: prev[a] || 0, avg3: Math.max(0, avg3), actual, gap, gapPct: pct(gap, b), position: gap > 0 ? 'above' : gap < 0 ? 'below' : 'on' };
  });
  const sum = (kind, k) => cats.filter((x) => x.kind === kind).reduce((s, x) => s + x[k], 0);
  const totals = { revenueBudget: sum('revenu', 'budget'), revenueActual: sum('revenu', 'actual'), chargeBudget: sum('charge', 'budget'), chargeActual: sum('charge', 'actual') };
  totals.resultBudget = totals.revenueBudget - totals.chargeBudget; totals.resultActual = totals.revenueActual - totals.chargeActual;
  return { month, avgMonths: lb.n, categories: cats, totals, hasBudget: cats.some((x) => x.budget > 0), hasPrevBudget: cats.some((x) => x.prevBudget > 0) };
}

// Prévu contre réel pour la page Résultats (24 déc. 2026) : charges budgétées des MOIS ENTIERS compris dans la plage affichée (un mois, une année, une période qui en couvre un ou plusieurs).
// Aucune seconde logique : on additionne, mois par mois, les catégories de budget() ci-dessus ; une plage sans mois entier ou sans charge budgétée donne `categories: []` (la page n'affiche rien).
function budgetVsActual(userId, aid, range) {
  const months = [];
  for (let m = range.from.slice(0, 7); m + '-01' <= range.to && months.length < 120; m = addMonths(m, 1)) if (m + '-01' >= range.from && monthEnd(m) <= range.to) months.push(m);
  const acc = {};
  months.forEach((m) => budget(userId, aid, m).categories.filter((x) => x.kind === 'charge' && x.budget > 0).forEach((x) => {
    const t = acc[x.account] = acc[x.account] || { account: x.account, name: x.name, budget: 0, actual: 0 };
    t.budget += x.budget; t.actual += x.actual;
  }));
  const categories = Object.keys(acc).sort().map((a) => {
    const x = acc[a], gap = x.actual - x.budget;
    return Object.assign(x, { gap, gapPct: pct(gap, x.budget), position: gap > 0 ? 'above' : gap < 0 ? 'below' : 'on' });
  });
  const tb = categories.reduce((s, x) => s + x.budget, 0), ta = categories.reduce((s, x) => s + x.actual, 0);
  return { from: range.from, to: range.to, months: months.length, estimate: true, categories, totals: { budget: tb, actual: ta, gap: ta - tb, gapPct: pct(ta - tb, tb) } };
}

// ----- Charges récurrentes : même description ET même montant sur au moins 2 des 3 derniers mois complets -----
function recurringCharges(userId, aid, month) {
  const from = addMonths(month, -3) + '-01', to = monthEnd(addMonths(month, -1));
  const rows = db.prepare(`SELECT e.date AS date, e.label AS label, e.category AS category, (SELECT COALESCE(SUM(l.credit), 0) FROM compta_lines l WHERE l.entryId = e.id) AS total
    FROM compta_entries e WHERE e.userId = ? AND e.activityId = ? AND e.source = 'saisie' AND e.type IN ('ach', 'chg') AND e.revDate IS NULL AND e.date >= ? AND e.date <= ? ORDER BY e.date, e.id`).all(userId, aid, from, to);
  const groups = new Map();
  rows.forEach((r) => {
    if (r.total <= 0) return;
    const key = recKey(r.label, r.total), g = groups.get(key) || { label: r.label, cents: r.total, months: new Set(), day: 1, account: r.category };
    g.months.add(r.date.slice(0, 7)); g.day = Number(r.date.slice(8)); g.account = r.category; groups.set(key, g); // le jour et la catégorie de la plus récente
  });
  return [...groups.values()].filter((g) => g.months.size >= 2).map((g) => ({ label: g.label, cents: g.cents, day: g.day, account: g.account, months: g.months.size }));
}
const recKey = (label, cents) => String(label).trim().toLowerCase() + '|' + cents;
// Saisies de ce mois (pour ne pas recompter une charge déjà passée au journal ce mois-ci) : clés « description|montant ».
function keysIn(userId, aid, month) {
  const rows = db.prepare(`SELECT e.label AS label, (SELECT COALESCE(SUM(l.credit), 0) FROM compta_lines l WHERE l.entryId = e.id) AS total FROM compta_entries e
    WHERE e.userId = ? AND e.activityId = ? AND e.source = 'saisie' AND e.type IN ('ach', 'chg') AND e.revDate IS NULL AND e.date >= ? AND e.date <= ?`).all(userId, aid, month + '-01', monthEnd(month));
  return new Set(rows.map((r) => recKey(r.label, r.total)));
}

// ----- Trésorerie prévue (8 semaines à partir d'aujourd'hui) -----
// `today` : jour civil de Toronto (injecté par les tests). Semaine i = [today + 7i, today + 7i + 6]. Estimation : voir l'en-tête.
function treasury(userId, aid, today) {
  today = today || c.today();
  const horizon = addDays(today, HORIZON_WEEKS * 7 - 1), month = today.slice(0, 7);
  const any = db.prepare('SELECT COUNT(*) AS n FROM compta_entries WHERE userId = ? AND activityId = ?').get(userId, aid).n > 0;
  const b = db.prepare(`SELECT COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0) AS bal FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId
    WHERE e.userId = ? AND e.activityId = ? AND l.account = '1010' AND e.date <= ?`).get(userId, aid, today).bal;
  const weeks = [];
  for (let i = 0; i < HORIZON_WEEKS; i++) weeks.push({ from: addDays(today, i * 7), to: addDays(today, i * 7 + 6), inflow: 0, outflow: 0, budget: 0, balance: 0 });
  const weekOf = (d) => Math.floor(daysBetween(today, d) / 7);
  // Entrées : factures à recevoir à leur échéance, ou aujourd'hui si elles sont en retard.
  let overdue = 0, overdueCount = 0;
  fact.listDocs(userId, aid, 'inv').filter((d) => d.status === 'recevoir' || d.status === 'retard' || d.status === 'partielle').forEach((d) => {
    const due = d.balance === undefined ? d.total : d.balance; // T08 : entrées prévues = soldes restants
    const when = d.dueDate < today ? today : d.dueDate;
    if (d.dueDate < today) { overdue += due; overdueCount += 1; }
    if (when > horizon) return;
    weeks[weekOf(when)].inflow += due;
  });
  // Sorties 0 (24 déc. 2026) : factures de fournisseurs à payer (achats non payés, non annulés), à leur échéance (sans échéance : la date de la saisie) ou dans la première semaine si elles sont en retard.
  let payOverdue = 0, payOverdueCount = 0;
  c.listAchats(userId, aid).filter((x) => x.status === 'apayer' || x.status === 'retard' || x.status === 'partielle').forEach((x) => {
    const due = x.balance === undefined ? x.total : x.balance; // T08 : sorties prévues = soldes restants
    const late = x.dueDate < today, when = late ? today : x.dueDate;
    if (late) { payOverdue += due; payOverdueCount += 1; }
    if (when > horizon) return;
    weeks[weekOf(when)].outflow += due;
  });
  // Sorties 1 : charges récurrentes détectées, à leur jour du mois, sauf si déjà passées ce mois-ci.
  const rec = recurringCharges(userId, aid, month), done = keysIn(userId, aid, month);
  const upcoming = {}; // charges récurrentes de chaque mois, par mois puis par catégorie (pour ne pas les compter deux fois avec le budget)
  rec.forEach((r) => {
    for (let k = 0; k <= 2; k++) {
      const m = addMonths(month, k);
      if (k === 0 && done.has(recKey(r.label, r.cents))) continue;
      const d = m + '-' + String(Math.min(r.day, daysInMonth(m))).padStart(2, '0');
      if (d < today) continue;
      if (r.account) { upcoming[m] = upcoming[m] || {}; upcoming[m][r.account] = (upcoming[m][r.account] || 0) + r.cents; }
      if (d > horizon) continue;
      weeks[weekOf(d)].outflow += r.cents;
    }
  });
  // Sorties 2 (24 déc. 2026, mois à venir inclus) : budget des charges de chaque mois touché par l'horizon, réparti également sur les jours restants du mois (jamais de ventes inventées : seules les charges).
  // Règle de non double compte : du budget d'une catégorie on retire (1) le déjà réalisé au journal ce mois-là, (2) les récurrentes ci-dessus, (3) les achats à payer qui tombent ce mois-là (déjà comptés à leur échéance)
  // et qui ne sont pas déjà dans le réalisé (saisis un autre mois). Le reste, jamais négatif, est l'estimation de budget.
  const payDue = {}; // achats à payer par mois d'échéance effective puis par catégorie, hors ceux saisis ce même mois (déjà dans le réalisé)
  c.listAchats(userId, aid).filter((x) => x.status === 'apayer' || x.status === 'retard' || x.status === 'partielle').forEach((x) => {
    const m = (x.dueDate < today ? today : x.dueDate).slice(0, 7);
    if (x.date.slice(0, 7) === m || !x.category) return;
    payDue[m] = payDue[m] || {}; payDue[m][x.category] = (payDue[m][x.category] || 0) + (x.balance === undefined ? x.total : x.balance);
  });
  let remaining = 0;
  const budgetMonths = [];
  for (let k = 0; k <= 2; k++) {
    const m = addMonths(month, k);
    if (m + '-01' > horizon) break;
    const bal = monthlyBalances(userId, aid, m + '-01', monthEnd(m)), bud = budgetsOf(userId, aid, m);
    let rest = 0;
    Object.keys(bud).filter(isExpense).forEach((a) => { rest += Math.max(0, bud[a] - amountOf(bal, m, a) - ((upcoming[m] || {})[a] || 0) - ((payDue[m] || {})[a] || 0)); });
    remaining += rest; budgetMonths.push({ month: m, cents: rest });
    const start = m === month ? today : m + '-01', left = daysBetween(start, monthEnd(m)) + 1;
    for (let i = 0; i < left; i++) {
      const share = Math.floor((rest * (i + 1)) / left) - Math.floor((rest * i) / left), d = addDays(start, i);
      if (d <= horizon) { const w = weeks[weekOf(d)]; w.outflow += share; w.budget += share; }
    }
  }
  let run = b, lowest = null;
  weeks.forEach((w, i) => { run += w.inflow - w.outflow; w.balance = run; if (!lowest || run < lowest.cents) lowest = { cents: run, week: i, from: w.from, to: w.to }; });
  return { today, horizon, empty: !any, estimate: true, bank: b, weeks, lowest, overdue: { cents: overdue, count: overdueCount }, payablesOverdue: { cents: payOverdue, count: payOverdueCount }, budgetRemaining: remaining, budgetMonths,
    recurring: rec.map((r) => ({ label: r.label, cents: r.cents, day: r.day, account: r.account })) };
}

// ----- Seuil de rentabilité -----
function marksOf(userId, aid) {
  const m = {};
  db.prepare('SELECT account, kind FROM compta_cost_marks WHERE userId = ? AND activityId = ?').all(userId, aid).forEach((r) => { m[r.account] = r.kind; });
  return m;
}
// kind : 'fixe' | 'variable' | 'auto' (retire la marque : retour à la détection automatique).
function setMark(userId, aid, account, kind) {
  if (kind === 'auto') db.prepare('DELETE FROM compta_cost_marks WHERE userId = ? AND activityId = ? AND account = ?').run(userId, aid, account);
  else db.prepare(`INSERT INTO compta_cost_marks (userId, activityId, account, kind) VALUES (?, ?, ?, ?) ON CONFLICT(userId, activityId, account) DO UPDATE SET kind = excluded.kind`).run(userId, aid, account, kind);
}
// Détection automatique : une catégorie est « fixe » si elle porte au moins une charge récurrente détectée, sinon « variable ».
// Seuil mensuel = charges fixes mensuelles moyennes / taux de marge (ventes - charges variables) / ventes, sur les 3 derniers mois complets ; sinon `reason` (aucun chiffre inventé).
function breakeven(userId, aid, today) {
  today = today || c.today();
  const month = today.slice(0, 7), lb = lookback(userId, aid, month), marks = marksOf(userId, aid);
  const bal = monthlyBalances(userId, aid, addMonths(month, -3) + '-01', monthEnd(month));
  const auto = new Set(recurringCharges(userId, aid, month).map((r) => r.account).filter(Boolean));
  const accounts = new Set(Object.keys(marks).filter(isExpense));
  const names = c.planOf(userId, aid).names;
  Object.keys(names).filter(isExpense).forEach((a) => { if (lb.months.some((m) => amountOf(bal, m, a) !== 0)) accounts.add(a); });
  const charges = [...accounts].sort().map((a) => {
    const total = lb.months.reduce((s, m) => s + amountOf(bal, m, a), 0), detected = auto.has(a), mark = marks[a] || null;
    return { account: a, name: names[a], avg: lb.n ? Math.round(total / lb.n) : 0, total, fixed: mark ? mark === 'fixe' : detected, detected, mark };
  });
  const out = { month, months: lb.n, charges, currentSales: amountOf(bal, month, '4000'), estimate: true, threshold: null, reason: null };
  if (!lb.n) { out.reason = 'no_data'; return out; }
  const sales = lb.months.reduce((s, m) => s + amountOf(bal, m, '4000'), 0);
  if (sales <= 0) { out.reason = 'no_data'; return out; }
  const variable = charges.filter((x) => !x.fixed).reduce((s, x) => s + x.total, 0), fixedTotal = charges.filter((x) => x.fixed).reduce((s, x) => s + x.total, 0);
  const fixedMonthly = Math.round(fixedTotal / lb.n), marginBp = Math.round(((sales - variable) * 10000) / sales);
  Object.assign(out, { salesAvg: Math.round(sales / lb.n), variableAvg: Math.round(variable / lb.n), fixedMonthly, marginBp });
  if (fixedMonthly <= 0) { out.reason = 'no_fixed'; return out; }
  if (marginBp <= 0) { out.reason = 'bad_margin'; return out; }
  out.threshold = Math.round((fixedMonthly * 10000) / marginBp);
  out.reached = out.currentSales >= out.threshold;
  return out;
}

module.exports = { budget, budgetVsActual, saveBudget, treasury, breakeven, setMark, recurringCharges, isBudgetAccount, isExpense, validMonth, dayOf, addMonths, addDays, lookback, MAX_LINES, HORIZON_WEEKS };
