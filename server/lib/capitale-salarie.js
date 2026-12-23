// Capitale, lot 6 « Salarié » : retenues et net, heures supplémentaires, congés payés, banque d'heures, prévision de paie (docs/produit/comptabilite-besoins.md).
// Montants en CENTIMES entiers ; pourcentages en CENTIÈMES de pour cent (7,25 % = 725), multiplicateur en centièmes (1,5 = 150). AUCUN taux fiscal n'est fourni ni prérempli :
// tout vient de l'utilisateur (la règle fiscale dépend du pays et de l'année). Aucun mouvement d'argent : ce sont des calculs d'estimation et de suivi.
// Arrondi : chaque montant est arrondi au centime le plus proche (0,5 vers le haut), retenue par retenue sur le brut, sans jamais dépasser ce qui reste du brut.
// Loi 25 : aucune journalisation des montants ; tables classées dans test/privacy-tables-test.js (cascade avec le compte), exportées sous la clé « capitale ».
const db = require('../db');
const cap = require('./capitale');
const { CapitaleError } = cap;

const MAX_RETENUES = 10;
const MAX_NAME = 40;
const MAX_BANK_ENTRIES = 500;
const MAX_BANK_MINUTES = 100000;
const DEFAULT_MULT = 150;
const DAY = 86400000;

// ---- Calcul (pur) ----
const toT = (iso) => Date.parse(iso + 'T00:00:00Z');
const fromT = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (iso, n) => fromT(toT(iso) + n * DAY);
const mondayOf = (iso) => addDays(iso, -((new Date(toT(iso)).getUTCDay() + 6) % 7));
const pctOf = (cents, bp) => Math.round((cents * bp) / 10000);

// Retenues sur un brut : [{ name, pct (centièmes), cents }] ; jamais plus que ce qui reste du brut.
function deductionsOf(grossCents, retenues) {
  let left = Math.max(0, grossCents);
  return (retenues || []).map((r) => { const c = Math.min(left, pctOf(Math.max(0, grossCents), r.bp)); left -= c; return { name: r.name, cents: c }; });
}
const sumOf = (list) => list.reduce((t, x) => t + x.cents, 0);
// Net par type (salaire, pourboires, exceptionnel) : la retenue totale est répartie au prorata de chaque type, le reliquat d'arrondi sur le plus gros type ; la somme des nets = brut − retenues.
function amountsOf(gross, retenues) {
  const kinds = ['wage', 'tip', 'extra'], g = (k) => gross[k] || 0;
  const total = kinds.reduce((t, k) => t + g(k), 0);
  const deductions = deductionsOf(total, retenues), ded = sumOf(deductions);
  const net = { wage: g('wage'), tip: g('tip'), extra: g('extra') };
  if (ded > 0 && total > 0) {
    let used = 0;
    const share = {}; kinds.forEach((k) => { share[k] = Math.floor((ded * g(k)) / total); used += share[k]; });
    const big = kinds.slice().sort((a, b) => g(b) - g(a))[0];
    share[big] += ded - used;
    kinds.forEach((k) => { net[k] = g(k) - share[k]; });
  }
  return { gross: { wage: g('wage'), tip: g('tip'), extra: g('extra'), total }, deductions, deductionsCents: ded, net: Object.assign(net, { total: total - ded }) };
}
// Heures supplémentaires d'un quart : secondes au-delà du seuil de la semaine (cumul dans l'ordre des quarts) puis prime = taux × (multiplicateur − 1).
const overSeconds = (before, dur, thresholdSec) => Math.max(0, before + dur - thresholdSec) - Math.max(0, before - thresholdSec);
const premiumOf = (hourlyCents, multCenti, overSec) => Math.round((hourlyCents * (multCenti - 100) * overSec) / 360000);

// ---- Validation ----
const bad = (what) => new CapitaleError(400, what + ' invalide.');
const num = (v, what) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(what); return v; };
const hundredths = (v, lo, hi, what) => { // nombre à 2 décimales au plus, converti en centièmes entiers
  num(v, what);
  const c = Math.round(v * 100);
  if (Math.abs(v * 100 - c) > 1e-6 || c < lo || c > hi) throw bad(what);
  return c;
};
function cleanRetenues(list) {
  if (!Array.isArray(list) || list.length > MAX_RETENUES) throw bad('Retenues');
  const out = list.map((r) => {
    if (!r || typeof r !== 'object' || typeof r.name !== 'string') throw bad('Retenue');
    const name = r.name.trim();
    if (!name || name.length > MAX_NAME) throw bad('Nom de la retenue');
    return { name, bp: hundredths(r.pct, 0, 10000, 'Pourcentage de la retenue') };
  });
  if (out.reduce((t, r) => t + r.bp, 0) > 10000) throw new CapitaleError(400, 'Le total des retenues ne peut pas dépasser 100 %.');
  return out;
}
const parseRetenues = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter((r) => r && typeof r.name === 'string' && Number.isInteger(r.bp)) : []; } catch (e) { return []; } };

// ---- Réglages d'une activité ----
const rowOf = (userId, activityId) => db.prepare('SELECT * FROM capitale_salarie WHERE userId = ? AND activityId = ?').get(userId, activityId);
const retenuesOf = (userId, activityId) => { const r = rowOf(userId, activityId); return r ? parseRetenues(r.retenues) : []; };
const bankBalance = (userId, activityId) => (db.prepare('SELECT COALESCE(SUM(minutes), 0) AS m FROM capitale_banque_heures WHERE userId = ? AND activityId = ?').get(userId, activityId) || { m: 0 }).m;
function view(userId, activityId) {
  const r = rowOf(userId, activityId);
  const entries = db.prepare('SELECT id, date, minutes, note FROM capitale_banque_heures WHERE userId = ? AND activityId = ? ORDER BY date DESC, id DESC LIMIT 50').all(userId, activityId);
  return {
    activityId,
    retenues: r ? parseRetenues(r.retenues).map((x) => ({ name: x.name, pct: x.bp / 100 })) : [],
    overtime: { thresholdHours: r && r.overtimeMin ? r.overtimeMin / 60 : null, multiplier: (r && r.overtimeMult ? r.overtimeMult : DEFAULT_MULT) / 100 },
    vacationPct: r && r.vacationBp ? r.vacationBp / 100 : null,
    bank: { balanceMinutes: bankBalance(userId, activityId), entries },
  };
}
function getSalarie(userId, activityId) { cap.getSettings(userId, activityId); return view(userId, activityId); } // 404 si l'activité n'est pas à ce compte
function saveSalarie(userId, activityId, body) {
  cap.getSettings(userId, activityId);
  body = body || {};
  const prev = rowOf(userId, activityId);
  const next = { retenues: prev ? prev.retenues : '[]', overtimeMin: prev ? prev.overtimeMin : null, overtimeMult: prev ? prev.overtimeMult : DEFAULT_MULT, vacationBp: prev ? prev.vacationBp : 0 };
  if (body.retenues !== undefined) next.retenues = JSON.stringify(cleanRetenues(body.retenues));
  if (body.overtimeThresholdHours !== undefined) {
    if (body.overtimeThresholdHours === null) next.overtimeMin = null;
    else { num(body.overtimeThresholdHours, 'Seuil'); const m = Math.round(body.overtimeThresholdHours * 60); if (m < 60 || m > 168 * 60) throw bad('Seuil'); next.overtimeMin = m; }
  }
  if (body.overtimeMultiplier !== undefined) next.overtimeMult = hundredths(body.overtimeMultiplier, 100, 500, 'Taux majoré');
  if (body.vacationPct !== undefined) next.vacationBp = body.vacationPct === null ? 0 : hundredths(body.vacationPct, 0, 10000, 'Pourcentage de congés');
  db.prepare(`INSERT INTO capitale_salarie (userId, activityId, retenues, overtimeMin, overtimeMult, vacationBp, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(userId, activityId) DO UPDATE SET retenues = excluded.retenues, overtimeMin = excluded.overtimeMin, overtimeMult = excluded.overtimeMult, vacationBp = excluded.vacationBp, updatedAt = excluded.updatedAt`)
    .run(userId, activityId, next.retenues, next.overtimeMin, next.overtimeMult, next.vacationBp, new Date().toISOString());
  return view(userId, activityId);
}

// ---- Banque d'heures (entrées et sorties manuelles datées, en minutes) ----
function addBank(userId, activityId, body) {
  cap.getSettings(userId, activityId);
  body = body || {};
  const paie = require('./capitale-paie');
  if (!paie.validIso(body.date)) throw bad('Date');
  num(body.minutes, 'Durée');
  if (!Number.isInteger(body.minutes) || body.minutes === 0 || Math.abs(body.minutes) > MAX_BANK_MINUTES) throw bad('Durée');
  let note = '';
  if (body.note !== undefined && body.note !== null && body.note !== '') { if (typeof body.note !== 'string' || body.note.trim().length > 60) throw bad('Note'); note = body.note.trim(); }
  if (db.prepare('SELECT COUNT(*) AS n FROM capitale_banque_heures WHERE userId = ? AND activityId = ?').get(userId, activityId).n >= MAX_BANK_ENTRIES) throw new CapitaleError(400, "Trop d'entrées dans la banque d'heures.");
  db.prepare('INSERT INTO capitale_banque_heures (userId, activityId, date, minutes, note, createdAt) VALUES (?, ?, ?, ?, ?, ?)').run(userId, activityId, body.date, body.minutes, note, new Date().toISOString());
  return view(userId, activityId);
}
function removeBank(userId, activityId, entryId) {
  cap.getSettings(userId, activityId);
  const r = db.prepare('DELETE FROM capitale_banque_heures WHERE id = ? AND userId = ? AND activityId = ?').run(entryId, userId, activityId);
  if (!r.changes) throw new CapitaleError(404, 'Entrée introuvable.');
  return view(userId, activityId);
}

// ---- Heures supplémentaires et congés payés d'un quart ----
// Renvoie Map(timeEntryId -> { overtimeCents, vacationCents }) pour les quarts de l'activité datés de from à to. La semaine (lundi au dimanche) se cumule depuis son lundi,
// même quand la période affichée la coupe. Un salaire corrigé à la main ne reçoit pas de prime d'heures supplémentaires (ses heures comptent quand même).
function adjustments(userId, activityId, from, to) {
  const out = new Map();
  const r = rowOf(userId, activityId);
  if (!r || (!r.overtimeMin && !r.vacationBp)) return out;
  const start = mondayOf(from);
  cap.syncShifts(userId, { activityId, from: start, to });
  const rows = db.prepare(`SELECT s.timeEntryId AS id, s.hourlyCents, s.wageManualCents, e.durationSeconds AS dur, e.isoDate
    FROM capitale_shifts s JOIN time_entries e ON e.id = s.timeEntryId JOIN capitale_activities c ON c.userId = s.userId AND c.activityId = e.activityId AND c.enabled = 1
    WHERE s.userId = ? AND e.activityId = ? AND e.isoDate >= ? AND e.isoDate <= ? ORDER BY e.startTime, s.id`).all(userId, activityId, start, to);
  const cum = {}, thr = (r.overtimeMin || 0) * 60, mult = r.overtimeMult || DEFAULT_MULT;
  for (const x of rows) {
    const wk = mondayOf(x.isoDate), before = cum[wk] || 0;
    cum[wk] = before + x.dur;
    if (x.isoDate < from) continue;
    const manual = x.wageManualCents != null;
    const overtimeCents = thr && !manual ? premiumOf(x.hourlyCents, mult, overSeconds(before, x.dur, thr)) : 0;
    const wage = manual ? x.wageManualCents : cap.wageOf(x.hourlyCents, x.dur);
    out.set(x.id, { overtimeCents, vacationCents: r.vacationBp ? pctOf(wage + overtimeCents, r.vacationBp) : 0 });
  }
  return out;
}

// ---- Prévision de la prochaine paie (calcul automatique, jamais définitive) ----
// Heures déjà faites depuis la dernière échéance de paie, jusqu'à la prochaine échéance ; ne crée rien (aucune tâche, aucune paie).
function forecast(userId, today, onlyActivityId) {
  const paie = require('./capitale-paie');
  const acts = db.prepare(`SELECT c.activityId, a.name FROM capitale_activities c JOIN activity_members m ON m.userId = c.userId AND m.activityId = c.activityId
    JOIN activities a ON a.id = c.activityId AND a.active = 1 WHERE c.userId = ? AND c.enabled = 1 ORDER BY c.activityId`).all(userId).filter((x) => !onlyActivityId || x.activityId === onlyActivityId);
  const out = [];
  for (const a of acts) {
    const p = paie.getPaie(userId, a.activityId, today);
    if (!p.configured || !p.nextDate) continue;
    const done = (db.prepare('SELECT doneThrough FROM capitale_paie WHERE userId = ? AND activityId = ?').get(userId, a.activityId) || {}).doneThrough || null;
    const lastDue = paie.occurrences(p, addDays(today, -400), today).pop() || null; // une échéance déjà passée appartient à la paie en cours de traitement, pas à la prochaine
    const from = [done, lastDue].filter(Boolean).sort().pop() || null;
    const { shifts, currency } = paie.periodShifts(userId, a.activityId, from, p.nextDate);
    const mine = shifts.filter((s) => !from || s.date > from);
    if (!mine.length) continue;
    const g = { wage: 0, tip: 0, extra: 0 };
    mine.forEach((s) => { g.wage += s.wage; g.tip += s.tip; g.extra += s.extra; });
    const am = amountsOf(g, retenuesOf(userId, a.activityId));
    out.push({ activityId: a.activityId, name: a.name, currency, payDate: p.nextDate, grossCents: am.gross.total, deductionsCents: am.deductionsCents, netCents: am.net.total, hasDeductions: am.deductions.length > 0 });
  }
  return out;
}

module.exports = { pctOf, deductionsOf, amountsOf, overSeconds, premiumOf, mondayOf, getSalarie, saveSalarie, addBank, removeBank, retenuesOf, adjustments, forecast };
