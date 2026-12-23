// Capitale, lot 3 « Paie » (docs/produit/capitale-fonctionnement.html, section 6) : fréquence de paie par activité rémunératrice (intervalle, jour fixe, dates précises),
// tâche « Paie à répartir » à l'échéance, répartition par type (salaire, pourboires, exceptionnel) vers Patrimoine, confirmation des quarts de la période.
// Montants en CENTIMES entiers. Aucun mouvement d'argent : c'est un suivi (rien n'est payé ni transféré). Loi 25 : aucune journalisation des montants ;
// tables classées dans test/privacy-tables-test.js (cascade avec le compte), exportées sous la clé « capitale » (server/lib/dataexport.js).
// La période d'une paie = les quarts de l'activité datés APRÈS la paie précédente (doneThrough) jusqu'à la date de cette paie incluse.
const db = require('../db');
const cap = require('./capitale');
const { CapitaleError } = cap;
const sal = require('./capitale-salarie');
const parseDed = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch (e) { return []; } };

const MODES = ['interval', 'fixed', 'dates'];
const UNITS = ['day', 'week', 'month'];
const PERS = ['week', 'month', 'year'];
const DESTS = ['bank', 'cash', 'crypto', 'stocks', 'other'];
const KINDS = ['wage', 'tip', 'extra'];
const MAX_LINES_PER_KIND = 8;
const MAX_DATES = 60;
const MAX_CATCHUP = 12; // au plus 12 paies créées d'un coup (absence prolongée)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;
const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

// ---- Dates (pures, en UTC sur des chaînes AAAA-MM-JJ : aucun fuseau en jeu) ----
const toT = (iso) => Date.parse(iso + 'T00:00:00Z');
const fromT = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (iso, n) => fromT(toT(iso) + n * DAY);
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m = 1..12
function validIso(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s) || s < '2000-01-01' || s > '2099-12-31') return false;
  return fromT(toT(s)) === s;
}
const isoWeekday = (iso) => ((new Date(toT(iso)).getUTCDay() + 6) % 7) + 1; // 1 = lundi … 7 = dimanche

// Une date est-elle un jour de paie selon ce paramétrage ?
function matches(p, iso) {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7), d = +iso.slice(8, 10);
  if (p.mode === 'dates') return p.dates.includes(iso);
  if (p.mode === 'interval') {
    if (!p.firstDate || iso < p.firstDate) return false;
    if (p.unit === 'month') {
      const fy = +p.firstDate.slice(0, 4), fm = +p.firstDate.slice(5, 7), fd = +p.firstDate.slice(8, 10);
      const diff = (y - fy) * 12 + (m - fm);
      return diff % p.every === 0 && d === Math.min(fd, daysIn(y, m));
    }
    const step = p.every * (p.unit === 'week' ? 7 : 1);
    return Math.round((toT(iso) - toT(p.firstDate)) / DAY) % step === 0;
  }
  if (p.per === 'week') return p.days.includes(isoWeekday(iso));
  if (p.per === 'month') return p.days.some((x) => d === Math.min(x, daysIn(y, m)));
  return m === p.month && p.days.some((x) => d === Math.min(x, daysIn(y, m)));
}
// Dates de paie dans ]after, upTo] (au plus 3700 jours balayés).
function occurrences(p, after, upTo) {
  const out = [];
  for (let t = toT(after) + DAY, end = Math.min(toT(upTo), toT(after) + 3700 * DAY); t <= end; t += DAY) { const iso = fromT(t); if (matches(p, iso)) out.push(iso); }
  return out;
}
function nextAfter(p, after) {
  if (p.mode === 'dates') return p.dates.filter((x) => x > after).sort()[0] || null;
  for (let t = toT(after) + DAY, end = toT(after) + 3700 * DAY; t <= end; t += DAY) { const iso = fromT(t); if (matches(p, iso)) return iso; }
  return null;
}
function rangeLabel(from, to) {
  const a = { d: +from.slice(8), m: +from.slice(5, 7) - 1, y: from.slice(0, 4) }, b = { d: +to.slice(8), m: +to.slice(5, 7) - 1, y: to.slice(0, 4) };
  if (from === to) return b.d + ' ' + MONTHS_SHORT[b.m];
  if (a.m === b.m && a.y === b.y) return a.d + ' au ' + b.d + ' ' + MONTHS_SHORT[b.m];
  return a.d + ' ' + MONTHS_SHORT[a.m] + ' au ' + b.d + ' ' + MONTHS_SHORT[b.m];
}

// ---- Paramétrage de la paie ----
const parseJson = (s, dflt) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : dflt; } catch (e) { return dflt; } };
const rowToP = (r) => ({ mode: r.mode, every: r.every, unit: r.unit, firstDate: r.firstDate, per: r.per, days: parseJson(r.days, []), month: r.month, dates: parseJson(r.dates, []) });
const view = (r, today) => {
  if (!r) return { configured: false, mode: null, nextDate: null };
  const p = rowToP(r);
  return Object.assign({ configured: true, nextDate: nextAfter(p, today || new Date().toISOString().slice(0, 10)) }, p);
};
const intIn = (v, lo, hi, what) => { if (!Number.isInteger(v) || v < lo || v > hi) throw new CapitaleError(400, what + ' invalide.'); return v; };

function clean(body) {
  body = body || {};
  if (!MODES.includes(body.mode)) throw new CapitaleError(400, 'Mode de paie invalide.');
  const p = { mode: body.mode, every: null, unit: null, firstDate: null, per: null, days: [], month: null, dates: [] };
  if (p.mode === 'interval') {
    p.every = intIn(body.every, 1, 99, 'Intervalle');
    if (!UNITS.includes(body.unit)) throw new CapitaleError(400, 'Unité invalide.');
    p.unit = body.unit;
    if (!validIso(body.firstDate)) throw new CapitaleError(400, 'Date de première paie invalide.');
    p.firstDate = body.firstDate;
  } else if (p.mode === 'fixed') {
    if (!PERS.includes(body.per)) throw new CapitaleError(400, 'Période invalide.');
    p.per = body.per;
    if (!Array.isArray(body.days) || !body.days.length || body.days.length > 4) throw new CapitaleError(400, 'Jour de paie invalide.');
    if (p.per === 'year') p.month = intIn(body.month, 1, 12, 'Mois');
    const max = p.per === 'week' ? 7 : p.per === 'month' ? 31 : daysIn(2024, p.month);
    p.days = [...new Set(body.days.map((x) => intIn(x, 1, max, 'Jour de paie')))].sort((a, b) => a - b);
  } else {
    if (!Array.isArray(body.dates) || !body.dates.length || body.dates.length > MAX_DATES || !body.dates.every(validIso)) throw new CapitaleError(400, 'Dates de paie invalides.');
    p.dates = [...new Set(body.dates)].sort();
  }
  return p;
}
const todayOf = (today) => (validIso(today) ? today : new Date().toISOString().slice(0, 10));

function getPaie(userId, activityId, today) {
  cap.getSettings(userId, activityId); // 404 si l'activité n'est pas à ce compte
  return view(db.prepare('SELECT * FROM capitale_paie WHERE userId = ? AND activityId = ?').get(userId, activityId), todayOf(today));
}
function savePaie(userId, activityId, body, today) {
  cap.getSettings(userId, activityId);
  const p = clean(body), t = todayOf(today);
  const prev = db.prepare('SELECT doneThrough FROM capitale_paie WHERE userId = ? AND activityId = ?').get(userId, activityId);
  const doneThrough = prev ? prev.doneThrough : null; // première fois : la première paie couvre tous les quarts depuis l'activation
  db.prepare(`INSERT INTO capitale_paie (userId, activityId, mode, every, unit, firstDate, per, days, month, dates, doneThrough, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(userId, activityId) DO UPDATE SET mode = excluded.mode, every = excluded.every, unit = excluded.unit, firstDate = excluded.firstDate, per = excluded.per,
      days = excluded.days, month = excluded.month, dates = excluded.dates, updatedAt = excluded.updatedAt`)
    .run(userId, activityId, p.mode, p.every, p.unit, p.firstDate, p.per, JSON.stringify(p.days), p.month, JSON.stringify(p.dates), doneThrough, new Date().toISOString());
  return getPaie(userId, activityId, t);
}

// ---- Quarts d'une période ----
// Quarts de l'activité dans ]prev, payDate] (+ les quarts encore provisoires datés avant, ajoutés après une paie validée : jamais orphelins), dans la devise la plus récente de la période (jamais d'addition de devises).
function periodShifts(userId, activityId, prev, payDate) {
  cap.syncShifts(userId, { activityId, to: payDate });
  const rows = db.prepare(`SELECT s.timeEntryId, s.hourlyCents, s.wageManualCents, s.tipMode, s.tipInputCents, s.extraCents, s.currency, s.status, e.durationSeconds, e.isoDate, e.startTime
    FROM capitale_shifts s JOIN time_entries e ON e.id = s.timeEntryId JOIN capitale_activities c ON c.userId = s.userId AND c.activityId = e.activityId AND c.enabled = 1
    WHERE s.userId = ? AND e.activityId = ? AND e.isoDate <= ?${prev ? " AND (e.isoDate > ? OR s.status <> 'confirme')" : ''} ORDER BY e.startTime`).all(...[userId, activityId, payDate].concat(prev ? [prev] : []));
  if (!rows.length) return { shifts: [], currency: null };
  const currency = rows[rows.length - 1].currency;
  const dates = rows.map((r) => r.isoDate).sort(); // lot 6 : heures supplémentaires et congés payés (réglages Salarié) s'ajoutent au salaire ; `total` reste le total du quart seul (paidCents)
  const adj = require('./capitale-salarie').adjustments(userId, activityId, dates[0], dates[dates.length - 1]);
  const shifts = rows.filter((r) => r.currency === currency).map((r) => {
    const c = cap.computeShift({ hourlyCents: r.hourlyCents, wageManualCents: r.wageManualCents, tipMode: r.tipMode, tipInputCents: r.tipInputCents, extraCents: r.extraCents, durationSeconds: r.durationSeconds });
    const a = adj.get(r.timeEntryId) || { overtimeCents: 0, vacationCents: 0 };
    return { entryId: r.timeEntryId, date: r.isoDate, wage: c.wageCents + a.overtimeCents + a.vacationCents, tip: c.tipCents, extra: c.extraCents, total: c.totalCents };
  });
  return { shifts, currency };
}
const sums = (shifts) => ({ wage: shifts.reduce((t, s) => t + s.wage, 0), tip: shifts.reduce((t, s) => t + s.tip, 0), extra: shifts.reduce((t, s) => t + s.extra, 0) });

// ---- Création des paies échues + tâche « Paie à répartir » ----
function categoryForTask(userId, activityId) {
  const goals = require('./goals');
  let poles = goals.categoriesForActivity(activityId) || [];
  if (!poles.length) { // activité neuve sans pôle : même règle que la capture de tâche (goalstaskclassify) — un pôle du nom de l'activité est posé, seulement là où l'on peut écrire
    if (!require('./portee').peutEcrireTache(userId, activityId, null)) return null;
    goals.addCategory(activityId, (db.prepare('SELECT name FROM activities WHERE id = ?').get(activityId) || {}).name || 'Activité');
    poles = goals.categoriesForActivity(activityId) || [];
  }
  for (const p of poles) { if (!(goals.secteursForPole(activityId, p.key) || []).length) return p.key; }
  const s = poles.length ? goals.secteursForPole(activityId, poles[0].key)[0] : null;
  return s ? s.key : null;
}
function createTask(userId, activityId, payDate, label) {
  const goalstasks = require('./goalstasks'), subprojects = require('./subprojects');
  const key = categoryForTask(userId, activityId);
  if (!key) return null;
  const { section } = goalstasks.ensureCategoryTaskSection(activityId, userId, key);
  const item = subprojects.createItem(section, label, { dueDate: payDate, plannedUserId: userId, noSpellfix: true }); // tâche PERSONNELLE : confiée à ce compte (invisible aux autres membres d'une activité partagée)
  try { require('./goalsauto').onSubProjectItemChanged(activityId, null); } catch (e) { /* jamais bloquant */ }
  return item.id;
}
// Crée, pour chaque activité du compte, les paies échues depuis la dernière traitée. Une période sans quart ne crée rien. Idempotent (UNIQUE userId+activityId+payDate).
function syncDue(userId, today) {
  const t = todayOf(today);
  const rows = db.prepare(`SELECT p.* FROM capitale_paie p JOIN capitale_activities c ON c.userId = p.userId AND c.activityId = p.activityId AND c.enabled = 1
    JOIN activity_members m ON m.userId = p.userId AND m.activityId = p.activityId JOIN activities a ON a.id = p.activityId AND a.active = 1 WHERE p.userId = ?`).all(userId);
  let made = 0;
  for (const r of rows) {
    const p = rowToP(r), floor = addDays(t, -400);
    const after = r.doneThrough && r.doneThrough > floor ? r.doneThrough : floor;
    let done = r.doneThrough;
    const dates = occurrences(p, after, t).slice(0, MAX_CATCHUP);
    for (const D of dates) {
      const { shifts, currency } = periodShifts(userId, r.activityId, done, D);
      if (shifts.length && !db.prepare('SELECT 1 FROM capitale_payouts WHERE userId = ? AND activityId = ? AND payDate = ?').get(userId, r.activityId, D)) {
        const first = shifts.reduce((m, s) => (s.date < m ? s.date : m), shifts[0].date), last = shifts.reduce((m, s) => (s.date > m ? s.date : m), shifts[0].date);
        let itemId = null;
        try { itemId = createTask(userId, r.activityId, D, 'Paie à répartir · ' + rangeLabel(first, last)); } catch (e) { itemId = null; /* la paie existe quand même : visible par GET /capitale/payouts */ }
        db.prepare(`INSERT INTO capitale_payouts (userId, activityId, payDate, prevDate, periodFrom, periodTo, currency, status, taskItemId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`)
          .run(userId, r.activityId, D, done || null, first, last, currency, itemId, new Date().toISOString());
        made += 1;
      }
      done = D;
      db.prepare('UPDATE capitale_paie SET doneThrough = ? WHERE userId = ? AND activityId = ?').run(D, userId, r.activityId);
    }
  }
  return made;
}

// ---- Lecture d'une paie ----
const payoutRow = (userId, id) => {
  const r = db.prepare('SELECT p.*, a.name AS activityName FROM capitale_payouts p JOIN activities a ON a.id = p.activityId WHERE p.id = ? AND p.userId = ?').get(id, userId);
  if (!r) throw new CapitaleError(404, 'Paie introuvable.');
  return r;
};
function payoutView(userId, r, today) {
  const confirmed = r.status === 'confirmed';
  // Lot 6 : les montants par type d'une paie sont NETS (brut − retenues du Salarié) ; sans retenue, net = brut. Une paie validée garde son brut et ses retenues figés.
  let am;
  if (confirmed) {
    const net = { wage: r.wageCents, tip: r.tipCents, extra: r.extraCents, total: r.wageCents + r.tipCents + r.extraCents }, ded = parseDed(r.deductions);
    am = { gross: { total: r.grossCents != null ? r.grossCents : net.total }, deductions: ded, deductionsCents: ded.reduce((x, d) => x + d.cents, 0), net };
  } else am = sal.amountsOf(sums(periodShifts(userId, r.activityId, r.prevDate, r.payDate).shifts), sal.retenuesOf(userId, r.activityId));
  const t = am.net;
  const paie = db.prepare('SELECT * FROM capitale_paie WHERE userId = ? AND activityId = ?').get(userId, r.activityId);
  const out = {
    id: r.id, activityId: r.activityId, activityName: r.activityName, payDate: r.payDate, periodFrom: r.periodFrom, periodTo: r.periodTo, label: rangeLabel(r.periodFrom, r.periodTo),
    currency: r.currency, status: r.status, taskItemId: r.taskItemId, totals: { wage: t.wage, tip: t.tip, extra: t.extra, total: t.wage + t.tip + t.extra },
    grossCents: am.gross.total, deductions: am.deductions, deductionsCents: am.deductionsCents,
    needsNextDate: !confirmed && !(paie && nextAfter(rowToP(paie), r.payDate)), confirmedAt: r.confirmedAt || null,
  };
  if (confirmed) out.lines = db.prepare('SELECT kind, dest, amountCents, units FROM capitale_payout_lines WHERE payoutId = ? AND userId = ? ORDER BY id').all(r.id, userId);
  return out;
}
function listPayouts(userId, q, today) {
  syncDue(userId, today);
  const status = q && q.status === 'confirmed' ? 'confirmed' : 'pending';
  const rows = db.prepare(`SELECT p.*, a.name AS activityName FROM capitale_payouts p JOIN activities a ON a.id = p.activityId WHERE p.userId = ? AND p.status = ? ORDER BY p.payDate, p.id`).all(userId, status);
  return { payouts: rows.map((r) => payoutView(userId, r, today)).concat(require('./capitale-versements').list(userId, status)) }; // lot 8 : les versements à soi d'un Projet se répartissent comme une paie (id « v12 »)
}
function getPayout(userId, id) { return typeof id === 'string' ? require('./capitale-versements').get(userId, id) : payoutView(userId, payoutRow(userId, id)); }

// ---- Confirmation ----
// lines : [{ kind, dest, amountCents, units? }] ; chaque type (salaire, pourboires, exceptionnel) doit balancer EXACTEMENT avec son total ; les parts à 0 sont ignorées.
function cleanLines(lines, totals) {
  if (!Array.isArray(lines) || lines.length > KINDS.length * MAX_LINES_PER_KIND) throw new CapitaleError(400, 'Répartition invalide.');
  const by = { wage: [], tip: [], extra: [] };
  for (const l of lines) {
    if (!l || !KINDS.includes(l.kind) || !DESTS.includes(l.dest)) throw new CapitaleError(400, 'Répartition invalide.');
    if (!Number.isInteger(l.amountCents) || l.amountCents < 0 || l.amountCents > 100000000) throw new CapitaleError(400, 'Montant invalide.');
    let units = null;
    if (l.units !== undefined && l.units !== null && l.units !== '') {
      if (l.dest !== 'stocks' || !Number.isInteger(l.units) || l.units < 1 || l.units > 1000000000) throw new CapitaleError(400, "Nombre d'actions invalide.");
      units = l.units;
    }
    if (l.amountCents > 0) by[l.kind].push({ kind: l.kind, dest: l.dest, amountCents: l.amountCents, units });
  }
  for (const k of KINDS) {
    const sum = by[k].reduce((t, x) => t + x.amountCents, 0);
    if (by[k].length > MAX_LINES_PER_KIND) throw new CapitaleError(400, 'Trop de parts.');
    if (sum !== totals[k]) throw new CapitaleError(400, 'Montant erroné : la répartition ne balance pas avec le total.');
  }
  return [].concat(by.wage, by.tip, by.extra);
}
const PATRIMOINE = { bank: ['Compte bancaire', 'bank'], cash: ['Cash', 'cash'], crypto: ['Crypto', 'crypto'], stocks: ['Actions', 'actions'], other: ['Autre', 'autre'] };
// Alimente le Patrimoine EXISTANT (server/lib/patrimoine.js, mêmes comptes et mêmes règles) : un compte par destination, le montant s'y AJOUTE.
function feedPatrimoine(userId, lines) {
  const pat = require('./patrimoine');
  const add = {};
  lines.forEach((l) => { const a = add[l.dest] || (add[l.dest] = { cents: 0, units: 0 }); a.cents += l.amountCents; a.units += l.units || 0; });
  for (const dest of Object.keys(add)) {
    const [name, kind] = PATRIMOINE[dest];
    const cur = db.prepare('SELECT * FROM patrimoine_accounts WHERE userId = ? AND name = ? AND kind = ? ORDER BY id LIMIT 1').get(userId, name, kind);
    const qty = add[dest].units ? (cur && cur.qty ? cur.qty : 0) + add[dest].units : (cur ? cur.qty : null);
    try {
      if (cur) pat.updateAccount(userId, cur.id, { name, kind, qty, valueCents: cur.valueCents + add[dest].cents });
      else pat.addAccount(userId, { name, kind, qty: add[dest].units || null, valueCents: add[dest].cents }, 'manuel');
    } catch (e) { throw new CapitaleError(e.status || 400, e.message); }
  }
}
function validate(userId, id, body, today) {
  if (typeof id === 'string') return require('./capitale-versements').validate(userId, id, body);
  body = body || {};
  const r0 = payoutRow(userId, id);
  if (r0.status === 'confirmed') return payoutView(userId, r0); // idempotent : déjà validée, rien n'est doublé
  const live = periodShifts(userId, r0.activityId, r0.prevDate, r0.payDate);
  if (!live.shifts.length) throw new CapitaleError(409, 'Aucun quart rémunéré à confirmer pour cette paie.'); // activité devenue non rémunératrice, quarts supprimés
  const am = sal.amountsOf(sums(live.shifts), sal.retenuesOf(userId, r0.activityId)), t = am.net;
  const lines = cleanLines(body.lines, t);
  const paie = db.prepare('SELECT * FROM capitale_paie WHERE userId = ? AND activityId = ?').get(userId, r0.activityId);
  let nextDate = null;
  if (!(paie && nextAfter(rowToP(paie), r0.payDate))) { // aucune échéance suivante connue : « Prochaine paie » obligatoire
    if (!validIso(body.nextPayDate) || body.nextPayDate <= r0.payDate) throw new CapitaleError(400, 'Indiquez la prochaine paie.');
    nextDate = body.nextPayDate;
  }
  db.exec('BEGIN');
  try {
    const upd = db.prepare("UPDATE capitale_payouts SET status = 'confirmed', wageCents = ?, tipCents = ?, extraCents = ?, grossCents = ?, deductions = ?, confirmedAt = ? WHERE id = ? AND userId = ? AND status = 'pending'")
      .run(t.wage, t.tip, t.extra, am.gross.total, JSON.stringify(am.deductions), new Date().toISOString(), id, userId);
    if (!upd.changes) { db.exec('ROLLBACK'); return payoutView(userId, payoutRow(userId, id)); }
    const ins = db.prepare('INSERT INTO capitale_payout_lines (payoutId, userId, kind, dest, amountCents, units) VALUES (?, ?, ?, ?, ?, ?)');
    lines.forEach((l) => ins.run(id, userId, l.kind, l.dest, l.amountCents, l.units));
    const mark = db.prepare("UPDATE capitale_shifts SET status = 'confirme', paidCents = ?, updatedAt = ? WHERE timeEntryId = ? AND userId = ?");
    const now = new Date().toISOString();
    live.shifts.forEach((s) => mark.run(s.total, now, s.entryId, userId));
    if (nextDate) {
      const p = paie ? rowToP(paie) : { dates: [] };
      const dates = [...new Set((p.mode === 'dates' ? p.dates : []).concat(nextDate))].sort();
      db.prepare(`INSERT INTO capitale_paie (userId, activityId, mode, dates, doneThrough, updatedAt) VALUES (?, ?, 'dates', ?, ?, ?)
        ON CONFLICT(userId, activityId) DO UPDATE SET mode = 'dates', dates = excluded.dates, updatedAt = excluded.updatedAt`).run(userId, r0.activityId, JSON.stringify(dates), r0.payDate, now);
    }
    if (r0.taskItemId) db.prepare("UPDATE sub_project_items SET done = 1, doneBy = ?, doneAt = ? WHERE id = ? AND done = 0").run(userId, now, r0.taskItemId);
    feedPatrimoine(userId, lines);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
  return payoutView(userId, payoutRow(userId, id));
}

// Revenu : date de la dernière paie validée qui couvre la période (Revenu confirmé : « Paie du 25 déc. validée »).
function paidOn(userId, range, activityId, currency) {
  const r = db.prepare(`SELECT MAX(payDate) AS d FROM capitale_payouts WHERE userId = ? AND status = 'confirmed' AND currency = ? AND periodTo >= ? AND periodFrom <= ?${activityId ? ' AND activityId = ?' : ''}`)
    .get(...[userId, currency, range.from, range.to].concat(activityId ? [activityId] : []));
  return r && r.d ? r.d : null;
}

module.exports = { MODES, DESTS, validIso, matches, occurrences, nextAfter, rangeLabel, periodShifts, getPaie, savePaie, syncDue, listPayouts, getPayout, validate, paidOn, createTask, cleanLines, feedPatrimoine };
