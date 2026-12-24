// Capitale, lot 1 « Activité rémunératrice » : paramétrage de paie par activité et montants d'un quart (docs/produit/capitale-fonctionnement.html).
// Montants en CENTIMES entiers. Les heures restent dans le chrono (time_entries, source unique) : un quart = une entrée de temps.
// Le salaire (et le pourboire « par heure ») sont RECALCULÉS à chaque lecture depuis la durée de l'entrée (syncShifts) : peu importe la porte
// par laquelle les heures ont changé (chrono, /history, /import, MCP, file hors ligne, déplacement d'activité).
// Loi 25 : aucune journalisation des montants ; tables classées dans test/privacy-tables-test.js, exportées sous la clé « capitale ».
const db = require('../db');
const { isoDateOf, dayNameOf } = require('./dates');
const { checkEntryTimes } = require('./entryguard');

class CapitaleError extends Error { constructor(status, message) { super(message); this.status = status; } }

const CURRENCIES = ['CAD', 'USD', 'EUR', 'GBP', 'CHF'];
const TIP_MODES = ['hour', 'total'];
const MAX_HOURLY = 1000000; // 10 000 $/h
const MAX_AMOUNT = 100000000; // 1 000 000 $

// ---- Calcul (pur) ----
const wageOf = (hourlyCents, seconds) => Math.round((hourlyCents * seconds) / 3600);
const tipOf = (mode, inputCents, seconds) => (mode === 'hour' ? Math.round((inputCents * seconds) / 3600) : inputCents);
function computeShift(p) {
  const wage = p.wageManualCents == null ? wageOf(p.hourlyCents, p.durationSeconds) : p.wageManualCents;
  const tip = tipOf(p.tipMode, p.tipInputCents || 0, p.durationSeconds);
  const extra = p.extraCents || 0;
  return { wageCents: wage, tipCents: tip, extraCents: extra, totalCents: wage + tip + extra };
}

// ---- Validation ----
function cents(v, field, max, nullable) {
  if (v === null && nullable) return null;
  if (!Number.isInteger(v) || v < 0 || v > max) throw new CapitaleError(400, 'Montant invalide (' + field + ').');
  return v;
}
function activityIdOf(v) {
  const id = Number(v);
  if (!Number.isInteger(id) || id < 1) throw new CapitaleError(400, 'Activité invalide.');
  return id;
}
function assertMember(userId, activityId) {
  const ok = db.prepare('SELECT 1 FROM activity_members m JOIN activities a ON a.id = m.activityId WHERE m.userId = ? AND m.activityId = ? AND a.active = 1').get(userId, activityId);
  if (!ok) throw new CapitaleError(404, 'Activité introuvable.');
}

// ---- Paramétrage d'une activité ----
const settingsView = (r, activityId) => ({
  activityId,
  enabled: !!(r && r.enabled),
  hourlyCents: r ? r.hourlyCents : 0,
  tipsOn: !!(r && r.tipsOn),
  tipMode: r ? r.tipMode : 'hour',
  extraOn: !!(r && r.extraOn),
  currency: r ? r.currency : 'CAD',
  configured: !!r,
});
// Lot 5 : l'interrupteur général « Pourboires » (Paramétrage avancé) éteint, aucune activité ne demande de pourboire ; les réglages de chaque activité sont conservés.
const withGlobalTips = (userId, v) => (require('./capitale-reglages').tipsEnabled(userId) ? v : Object.assign(v, { tipsOn: false }));
function getSettings(userId, activityId) {
  assertMember(userId, activityId);
  return withGlobalTips(userId, settingsView(db.prepare('SELECT * FROM capitale_activities WHERE userId = ? AND activityId = ?').get(userId, activityId), activityId));
}
function listSettings(userId) {
  return db.prepare('SELECT c.* FROM capitale_activities c JOIN activity_members m ON m.userId = c.userId AND m.activityId = c.activityId JOIN activities a ON a.id = c.activityId AND a.active = 1 WHERE c.userId = ? ORDER BY c.activityId').all(userId)
    .map((r) => withGlobalTips(userId, settingsView(r, r.activityId)));
}
function saveSettings(userId, activityId, body, tz) {
  assertMember(userId, activityId);
  body = body || {};
  const prev = db.prepare('SELECT * FROM capitale_activities WHERE userId = ? AND activityId = ?').get(userId, activityId);
  const next = {
    enabled: prev ? prev.enabled : 0, hourlyCents: prev ? prev.hourlyCents : 0, tipsOn: prev ? prev.tipsOn : 0,
    tipMode: prev ? prev.tipMode : 'hour', extraOn: prev ? prev.extraOn : 0, currency: prev ? prev.currency : 'CAD', sinceDate: prev ? prev.sinceDate : null,
  };
  if (body.enabled !== undefined) next.enabled = body.enabled ? 1 : 0;
  if (body.hourlyCents !== undefined) next.hourlyCents = cents(body.hourlyCents, 'taux horaire', MAX_HOURLY);
  const tipsGlobal = require('./capitale-reglages').tipsEnabled(userId); // pourboires éteints en général : leurs réglages par activité ne bougent pas
  if (body.tipsOn !== undefined && tipsGlobal) next.tipsOn = body.tipsOn ? 1 : 0;
  if (body.tipMode !== undefined && tipsGlobal) { if (!TIP_MODES.includes(body.tipMode)) throw new CapitaleError(400, 'Mode de pourboire invalide.'); next.tipMode = body.tipMode; }
  if (body.extraOn !== undefined) next.extraOn = body.extraOn ? 1 : 0;
  if (body.currency !== undefined) { if (!CURRENCIES.includes(body.currency)) throw new CapitaleError(400, 'Devise invalide.'); next.currency = body.currency; }
  if (next.enabled && !(next.hourlyCents > 0)) throw new CapitaleError(400, 'Indiquez le salaire horaire.');
  // Les quarts déjà enregistrés gardent leur taux : on les fige AVANT de changer le paramétrage.
  if (prev && prev.enabled) syncShifts(userId, { activityId });
  if (next.enabled && !(prev && prev.enabled)) next.sinceDate = isoDateOf(new Date(Date.now() - 48 * 3600 * 1000), tz); // à l'activation : pas de paie rétroactive sur tout l'historique ; 48 h de grâce = limite d'une saisie manuelle (entryguard)
  db.prepare(`INSERT INTO capitale_activities (userId, activityId, enabled, hourlyCents, tipsOn, tipMode, extraOn, currency, sinceDate, updatedAt)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(userId, activityId) DO UPDATE SET enabled = excluded.enabled, hourlyCents = excluded.hourlyCents, tipsOn = excluded.tipsOn,
                tipMode = excluded.tipMode, extraOn = excluded.extraOn, currency = excluded.currency, sinceDate = excluded.sinceDate, updatedAt = excluded.updatedAt`)
    .run(userId, activityId, next.enabled, next.hourlyCents, next.tipsOn, next.tipMode, next.extraOn, next.currency, next.sinceDate, new Date().toISOString());
  if (prev && prev.currency !== next.currency) require('./capitale-reglages').propagateCurrency(userId, activityId, next.currency); // lot 5 : le symbole change partout
  return getSettings(userId, activityId);
}

// Type d'activité « Salarié » : allume l'activité rémunératrice sans toucher au taux déjà saisi (taux à indiquer ensuite dans Revenu).
function enablePaid(userId, activityId, tz) {
  const prev = db.prepare('SELECT * FROM capitale_activities WHERE userId = ? AND activityId = ?').get(userId, activityId);
  if (prev && prev.enabled) return;
  const since = prev && prev.sinceDate ? prev.sinceDate : isoDateOf(new Date(Date.now() - 48 * 3600 * 1000), tz);
  db.prepare(`INSERT INTO capitale_activities (userId, activityId, enabled, sinceDate, updatedAt) VALUES (?, ?, 1, ?, ?)
              ON CONFLICT(userId, activityId) DO UPDATE SET enabled = 1, sinceDate = excluded.sinceDate, updatedAt = excluded.updatedAt`).run(userId, activityId, since, new Date().toISOString());
}

// ---- Quarts ----
// Rapproche les entrées de temps des activités rémunératrices actives avec leurs lignes de montants : crée les lignes manquantes,
// suit un changement d'activité, recalcule salaire et pourboire « par heure » depuis la durée actuelle de l'entrée.
function syncShifts(userId, opts) {
  opts = opts || {};
  const where = ['e.userId = ?', 'c.enabled = 1', '(c.sinceDate IS NULL OR e.isoDate >= c.sinceDate OR s.id IS NOT NULL)'];
  const args = [userId];
  if (opts.activityId) { where.push('e.activityId = ?'); args.push(opts.activityId); }
  if (opts.entryId) { where.push('e.id = ?'); args.push(opts.entryId); }
  if (opts.from) { where.push('e.isoDate >= ?'); args.push(opts.from); }
  if (opts.to) { where.push('e.isoDate <= ?'); args.push(opts.to); }
  const rows = db.prepare(`SELECT e.id AS eid, e.activityId AS eact, e.durationSeconds AS dur, c.hourlyCents AS chourly, c.tipMode AS ctip, c.currency AS ccur,
      s.id AS sid, s.currency AS scur, s.activityId AS sact, s.hourlyCents, s.wageManualCents, s.wageCents, s.tipMode, s.tipInputCents, s.tipCents, s.extraCents
    FROM time_entries e JOIN capitale_activities c ON c.userId = e.userId AND c.activityId = e.activityId
    LEFT JOIN capitale_shifts s ON s.timeEntryId = e.id WHERE ${where.join(' AND ')}`).all(...args);
  const now = new Date().toISOString();
  const ins = db.prepare('INSERT INTO capitale_shifts (timeEntryId, userId, activityId, hourlyCents, wageCents, tipMode, currency, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const upd = db.prepare('UPDATE capitale_shifts SET activityId = ?, hourlyCents = ?, wageManualCents = ?, tipMode = ?, currency = ?, wageCents = ?, tipCents = ?, updatedAt = ? WHERE id = ?');
  db.exec('BEGIN');
  try {
    for (const r of rows) {
      if (!r.sid) {
        ins.run(r.eid, userId, r.eact, r.chourly, wageOf(r.chourly, r.dur), r.ctip, r.ccur, now, now);
        continue;
      }
      let p = { hourlyCents: r.hourlyCents, wageManualCents: r.wageManualCents, tipMode: r.tipMode, currency: r.scur };
      if (r.sact !== r.eact) p = { hourlyCents: r.chourly, wageManualCents: null, tipMode: r.ctip, currency: r.ccur }; // quart déplacé vers une autre activité rémunérée : son taux
      const calc = computeShift({ hourlyCents: p.hourlyCents, wageManualCents: p.wageManualCents, tipMode: p.tipMode, tipInputCents: p.tipMode === r.tipMode ? r.tipInputCents : 0, extraCents: r.extraCents, durationSeconds: r.dur });
      if (r.sact !== r.eact || calc.wageCents !== r.wageCents || calc.tipCents !== r.tipCents) {
        upd.run(r.eact, p.hourlyCents, p.wageManualCents, p.tipMode, p.currency, calc.wageCents, calc.tipCents, now, r.sid);
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const shiftSql = `SELECT s.*, e.startTime, e.endTime, e.durationSeconds, e.isoDate, a.name AS activityName
  FROM capitale_shifts s JOIN time_entries e ON e.id = s.timeEntryId
  JOIN capitale_activities c ON c.userId = s.userId AND c.activityId = e.activityId AND c.enabled = 1
  JOIN activities a ON a.id = e.activityId`;
function shiftView(r) {
  const c = computeShift({ hourlyCents: r.hourlyCents, wageManualCents: r.wageManualCents, tipMode: r.tipMode, tipInputCents: r.tipInputCents, extraCents: r.extraCents, durationSeconds: r.durationSeconds });
  return {
    timeEntryId: r.timeEntryId, activityId: r.activityId, activityName: r.activityName, date: r.isoDate, startTime: r.startTime, endTime: r.endTime,
    durationSeconds: r.durationSeconds, hourlyCents: r.hourlyCents, wageManual: r.wageManualCents != null, tipMode: r.tipMode, tipInputCents: r.tipInputCents,
    wageCents: c.wageCents, tipCents: c.tipCents, extraCents: c.extraCents, totalCents: c.totalCents, currency: r.currency, status: r.status,
    afterPayout: r.status === 'confirme' && r.paidCents != null && r.paidCents !== c.totalCents, // modifié après la validation de la paie (la répartition validée ne change pas)
  };
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function listShifts(userId, q) {
  q = q || {};
  if (q.from && !DATE_RE.test(q.from)) throw new CapitaleError(400, 'Date de début invalide.');
  if (q.to && !DATE_RE.test(q.to)) throw new CapitaleError(400, 'Date de fin invalide.');
  const activityId = q.activityId ? activityIdOf(q.activityId) : null;
  syncShifts(userId, { from: q.from, to: q.to, activityId });
  const where = ['s.userId = ?']; const args = [userId];
  if (q.from) { where.push('e.isoDate >= ?'); args.push(q.from); }
  if (q.to) { where.push('e.isoDate <= ?'); args.push(q.to); }
  if (activityId) { where.push('e.activityId = ?'); args.push(activityId); }
  const shifts = db.prepare(`${shiftSql} WHERE ${where.join(' AND ')} ORDER BY e.startTime, s.id`).all(...args).map(shiftView);
  const totals = {};
  shifts.forEach((s) => { totals[s.currency] = (totals[s.currency] || 0) + s.totalCents; });
  return { shifts, totals };
}
// ---- Revenu (lecture agrégée) ----
// Une période (semaine, mois ou année) ; un bloc PAR DEVISE (jamais d'addition de devises différentes) ; filtre facultatif par activité.
// Statut : « confirmed » seulement si tous les quarts du bloc sont confirmés (la validation de la paie est le lot 3), sinon « provisional ».
const GRANS = ['week', 'month', 'year'];
function rangeOf(gran, ref) {
  const [y, m, d] = ref.split('-').map(Number);
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  if (gran === 'year') return { from: y + '-01-01', to: y + '-12-31' };
  if (gran === 'month') return { from: ref.slice(0, 7) + '-01', to: iso(Date.UTC(y, m, 0)) };
  const t = Date.UTC(y, m - 1, d), back = (new Date(t).getUTCDay() + 6) % 7; // lundi au dimanche
  return { from: iso(t - back * 86400000), to: iso(t + (6 - back) * 86400000) };
}
function revenue(userId, q, tz) {
  q = q || {};
  const gran = q.gran || require('./capitale-reglages').getPrefs(userId).period; // lot 5 : période affichée par défaut (Paramétrage avancé)
  if (!GRANS.includes(gran)) throw new CapitaleError(400, 'Période invalide.');
  const ref = q.ref || isoDateOf(new Date(), tz);
  if (!DATE_RE.test(ref) || isNaN(new Date(ref + 'T12:00:00Z')) || new Date(ref + 'T12:00:00Z').toISOString().slice(0, 10) !== ref || ref < '2000-01-01' || ref > '2099-12-31') throw new CapitaleError(400, 'Date invalide.');
  const activityId = q.activityId ? activityIdOf(q.activityId) : null;
  const range = rangeOf(gran, ref);
  const settings = listSettings(userId).filter((s) => s.enabled);
  const names = {};
  db.prepare('SELECT a.id, a.name FROM activities a JOIN activity_members m ON m.activityId = a.id AND m.userId = ? WHERE a.active = 1').all(userId).forEach((a) => { names[a.id] = a.name; });
  const activities = settings.map((s) => ({ id: s.activityId, name: names[s.activityId] || '', currency: s.currency, tipsOn: s.tipsOn, extraOn: s.extraOn }));
  const ver = require('./capitale-versements'); // lot 8 : versements à soi d'un Projet (revenus provisoires puis confirmés), ajoutés aux quarts des activités Salarié
  ver.activitiesOf(userId).forEach((a) => { if (!activities.some((x) => x.id === a.id)) activities.push({ id: a.id, name: a.name, currency: a.currency || 'CAD', tipsOn: false, extraOn: false }); });
  if (activityId && !activities.some((a) => a.id === activityId)) throw new CapitaleError(404, 'Activité rémunératrice introuvable.');
  syncShifts(userId, { from: range.from, to: range.to, activityId });
  const where = ['s.userId = ?', 'e.isoDate >= ?', 'e.isoDate <= ?']; const args = [userId, range.from, range.to];
  if (activityId) { where.push('e.activityId = ?'); args.push(activityId); }
  const shifts = db.prepare(`${shiftSql} WHERE ${where.join(' AND ')} ORDER BY e.startTime, s.id`).all(...args).map(shiftView);
  const byCur = {};
  const sal = require('./capitale-salarie'), adjOf = {}; // lot 6 : heures supplémentaires et congés payés (réglages Salarié) s'ajoutent au brut ; retenues -> net
  shifts.forEach((s) => { if (!adjOf[s.activityId]) adjOf[s.activityId] = sal.adjustments(userId, s.activityId, range.from, range.to); });
  const blockOf = (cur) => byCur[cur] || (byCur[cur] = { currency: cur, totalCents: 0, wageCents: 0, tipCents: 0, extraCents: 0, overtimeCents: 0, vacationCents: 0, durationSeconds: 0, tipSeconds: 0, shifts: 0, confirmed: 0, byActivity: {}, versements: [], verConfirmed: 0 });
  shifts.forEach((s) => {
    const x = adjOf[s.activityId].get(s.timeEntryId) || { overtimeCents: 0, vacationCents: 0 }, gross = s.totalCents + x.overtimeCents + x.vacationCents;
    const b = blockOf(s.currency);
    b.totalCents += gross; b.wageCents += s.wageCents; b.tipCents += s.tipCents; b.extraCents += s.extraCents; b.overtimeCents += x.overtimeCents; b.vacationCents += x.vacationCents; b.durationSeconds += s.durationSeconds;
    if (s.tipCents > 0) b.tipSeconds += s.durationSeconds;
    b.shifts += 1; if (s.status === 'confirme' || s.status === 'confirmed') b.confirmed += 1;
    const a = b.byActivity[s.activityId] || (b.byActivity[s.activityId] = { activityId: s.activityId, name: s.activityName, totalCents: 0, shiftCents: 0 });
    a.totalCents += gross; a.shiftCents += gross;
  });
  ver.inRange(userId, range, activityId).forEach((v) => { // un versement n'a ni retenue ni calcul : il s'ajoute tel quel au total de son activité
    const b = blockOf(v.currency);
    b.totalCents += v.cents; b.versements.push(v); if (v.confirmed) b.verConfirmed += 1;
    const a = b.byActivity[v.activityId] || (b.byActivity[v.activityId] = { activityId: v.activityId, name: v.activityName, totalCents: 0, shiftCents: 0 });
    a.totalCents += v.cents;
  });
  let blocks = Object.keys(byCur).sort().map((k) => {
    const b = byCur[k];
    let deductionsCents = 0, hasDeductions = false; // retenues de chaque activité sur SON brut de la période (arrondi retenue par retenue)
    Object.values(b.byActivity).forEach((a) => { const r = a.shiftCents > 0 ? sal.retenuesOf(userId, a.activityId) : []; if (r.length) hasDeductions = true; deductionsCents += sal.amountsOf({ wage: a.shiftCents }, r).deductionsCents; });
    return {
      currency: b.currency, totalCents: b.totalCents, wageCents: b.wageCents, tipCents: b.tipCents, extraCents: b.extraCents, overtimeCents: b.overtimeCents, vacationCents: b.vacationCents,
      grossCents: b.totalCents, deductionsCents, netCents: b.totalCents - deductionsCents, hasDeductions, durationSeconds: b.durationSeconds,
      tipPerHourCents: b.tipSeconds ? Math.round((b.tipCents * 3600) / b.tipSeconds) : 0, shifts: b.shifts,
      versementsCents: b.versements.reduce((t, v) => t + v.cents, 0), versements: b.versements,
      versementsByForm: Object.keys(ver.FORMS).map((k) => { const l = b.versements.filter((v) => v.form === k); return { form: k, label: ver.FORMS[k].label, cents: l.reduce((t, v) => t + v.cents, 0), count: l.length }; }).filter((f) => f.count > 0),
      status: b.shifts + b.versements.length > 0 && b.confirmed + b.verConfirmed === b.shifts + b.versements.length ? 'confirmed' : 'provisional',
      tipsOn: activities.some((a) => a.currency === b.currency && a.tipsOn && (!activityId || a.id === activityId)) || b.tipCents > 0,
      extraOn: activities.some((a) => a.currency === b.currency && a.extraOn && (!activityId || a.id === activityId)) || b.extraCents > 0,
      activities: Object.values(b.byActivity).sort((x, y) => y.totalCents - x.totalCents),
      paidOn: b.shifts > 0 && b.confirmed === b.shifts ? require('./capitale-paie').paidOn(userId, range, activityId, b.currency) : null, // lot 3 : « Paie du … validée »
    };
  });
  if (!blocks.length && activities.length) { // période vide : un bloc à zéro dans la devise de l'activité choisie (ou de la première)
    const a = activities.find((x) => x.id === activityId) || activities[0];
    blocks = [{ currency: a.currency, totalCents: 0, wageCents: 0, tipCents: 0, extraCents: 0, overtimeCents: 0, vacationCents: 0, grossCents: 0, deductionsCents: 0, netCents: 0, hasDeductions: false, versementsCents: 0, versements: [], versementsByForm: [], durationSeconds: 0, tipPerHourCents: 0, shifts: 0, status: 'provisional', tipsOn: a.tipsOn, extraOn: a.extraOn, activities: [] }];
  }
  return { gran, range, activityId, activities, blocks, forecast: sal.forecast(userId, isoDateOf(new Date(), tz), activityId), revenueVisible: require('./capitale-reglages').getPrefs(userId).revenueVisible !== false }; // lot 5 : « Visibilité du revenu » (montants masqués sur la page Revenu si éteint)
}

// ---- Historique de Capitale (lecture seule) ----
// Les seuls quarts rémunérés (capitale_shifts d'une activité rémunératrice active) d'une période, du plus récent au plus ancien, avec leur détail (heures supplémentaires, congés payés,
// retenues, net, statut). Mêmes période, filtre, calculs et arrondis que revenue() : le total d'une devise = le total de Revenu. Un bloc de totaux PAR devise ; plafond de lignes renvoyées.
const HISTORY_MAX = 500;
function history(userId, q, tz) {
  q = q || {};
  const gran = q.gran || require('./capitale-reglages').getPrefs(userId).period;
  if (!GRANS.includes(gran)) throw new CapitaleError(400, 'Période invalide.');
  const ref = q.ref || isoDateOf(new Date(), tz);
  if (!DATE_RE.test(ref) || isNaN(new Date(ref + 'T12:00:00Z')) || new Date(ref + 'T12:00:00Z').toISOString().slice(0, 10) !== ref || ref < '2000-01-01' || ref > '2099-12-31') throw new CapitaleError(400, 'Date invalide.');
  const activityId = q.activityId ? activityIdOf(q.activityId) : null;
  const range = rangeOf(gran, ref);
  const settings = listSettings(userId).filter((s) => s.enabled);
  const names = {};
  db.prepare('SELECT a.id, a.name FROM activities a JOIN activity_members m ON m.activityId = a.id AND m.userId = ? WHERE a.active = 1').all(userId).forEach((a) => { names[a.id] = a.name; });
  const activities = settings.map((s) => ({ id: s.activityId, name: names[s.activityId] || '', currency: s.currency }));
  if (activityId && !activities.some((a) => a.id === activityId)) throw new CapitaleError(404, 'Activité rémunératrice introuvable.');
  syncShifts(userId, { from: range.from, to: range.to, activityId });
  const where = ['s.userId = ?', 'e.isoDate >= ?', 'e.isoDate <= ?']; const args = [userId, range.from, range.to];
  if (activityId) { where.push('e.activityId = ?'); args.push(activityId); }
  const rows = db.prepare(`${shiftSql} WHERE ${where.join(' AND ')} ORDER BY e.startTime DESC, s.id DESC`).all(...args).map(shiftView);
  const sal = require('./capitale-salarie'), adjOf = {}, retOf = {};
  rows.forEach((s) => {
    if (!adjOf[s.activityId]) { adjOf[s.activityId] = sal.adjustments(userId, s.activityId, range.from, range.to); retOf[s.activityId] = sal.retenuesOf(userId, s.activityId); }
  });
  const payouts = db.prepare("SELECT activityId, currency, payDate, periodFrom, periodTo FROM capitale_payouts WHERE userId = ? AND status = 'confirmed' AND periodTo >= ? AND periodFrom <= ?").all(userId, range.from, range.to);
  const byCur = {};
  const items = rows.map((s) => {
    const x = adjOf[s.activityId].get(s.timeEntryId) || { overtimeCents: 0, vacationCents: 0 }, gross = s.totalCents + x.overtimeCents + x.vacationCents;
    const am = sal.amountsOf({ wage: gross }, retOf[s.activityId]); // mêmes retenues que Revenu (appliquées sur le brut)
    const confirmed = s.status === 'confirme' || s.status === 'confirmed';
    const p = confirmed ? payouts.filter((o) => o.activityId === s.activityId && o.currency === s.currency && o.periodFrom <= s.date && s.date <= o.periodTo).map((o) => o.payDate).sort().pop() : null;
    const t = byCur[s.currency] || (byCur[s.currency] = { currency: s.currency, totalCents: 0, durationSeconds: 0, tipCents: 0, shifts: 0 });
    t.totalCents += gross; t.durationSeconds += s.durationSeconds; t.tipCents += s.tipCents; t.shifts += 1;
    return {
      timeEntryId: s.timeEntryId, activityId: s.activityId, activityName: s.activityName, date: s.date, startTime: s.startTime, endTime: s.endTime, durationSeconds: s.durationSeconds,
      currency: s.currency, hourlyCents: s.hourlyCents, wageManual: s.wageManual, wageCents: s.wageCents, overtimeCents: x.overtimeCents, tipCents: s.tipCents, extraCents: s.extraCents, vacationCents: x.vacationCents,
      grossCents: gross, hasDeductions: am.deductions.length > 0, deductions: am.deductions, deductionsCents: am.deductionsCents, netCents: am.net.total,
      status: confirmed ? 'confirmed' : 'provisional', paidOn: p || null,
    };
  });
  return { gran, range, activityId, activities, totals: Object.keys(byCur).sort().map((k) => byCur[k]), shifts: items.slice(0, HISTORY_MAX), truncated: items.length > HISTORY_MAX, revenueVisible: require('./capitale-reglages').getPrefs(userId).revenueVisible !== false };
}

function ownedEntry(userId, entryId) {
  const e = db.prepare('SELECT * FROM time_entries WHERE id = ?').get(entryId);
  if (!e || e.userId !== userId) throw new CapitaleError(404, 'Quart introuvable.');
  return e;
}
function getShift(userId, entryId) {
  const e = ownedEntry(userId, entryId);
  syncShifts(userId, { entryId: e.id });
  const r = db.prepare(`${shiftSql} WHERE s.timeEntryId = ? AND s.userId = ?`).get(e.id, userId);
  if (!r) throw new CapitaleError(404, "Ce n'est pas un quart rémunéré.");
  return shiftView(r);
}

// Montants d'un quart (à l'arrêt du chrono, ou corrigés ensuite). wageCents = null rend le calcul automatique.
function saveAmounts(userId, entryId, body) {
  body = body || {};
  const e = ownedEntry(userId, entryId);
  syncShifts(userId, { entryId: e.id });
  const s = db.prepare('SELECT s.* FROM capitale_shifts s JOIN capitale_activities c ON c.userId = s.userId AND c.activityId = ? AND c.enabled = 1 WHERE s.timeEntryId = ? AND s.userId = ?').get(e.activityId, e.id, userId);
  if (!s) throw new CapitaleError(404, "Ce n'est pas un quart rémunéré.");
  const set = {};
  if (body.tipInputCents !== undefined) set.tipInputCents = cents(body.tipInputCents, 'pourboire', MAX_AMOUNT);
  if (body.extraCents !== undefined) set.extraCents = cents(body.extraCents, 'montant exceptionnel', MAX_AMOUNT);
  if (body.wageCents !== undefined) set.wageManualCents = cents(body.wageCents, 'salaire', MAX_AMOUNT, true);
  const m = Object.assign({}, s, set);
  const calc = computeShift({ hourlyCents: m.hourlyCents, wageManualCents: m.wageManualCents, tipMode: m.tipMode, tipInputCents: m.tipInputCents, extraCents: m.extraCents, durationSeconds: e.durationSeconds });
  db.prepare('UPDATE capitale_shifts SET wageManualCents = ?, tipInputCents = ?, extraCents = ?, wageCents = ?, tipCents = ?, updatedAt = ? WHERE id = ?')
    .run(m.wageManualCents, m.tipInputCents, m.extraCents, calc.wageCents, calc.tipCents, new Date().toISOString(), s.id);
  return getShift(userId, entryId);
}

// Modifier un quart : mêmes heures que le chrono (la ligne time_entries EST modifiée), puis montants ; le total est recalculé.
function editShift(userId, entryId, body, tz) {
  body = body || {};
  const e = ownedEntry(userId, entryId);
  if (body.startTime !== undefined || body.endTime !== undefined) {
    const start = new Date(body.startTime !== undefined ? body.startTime : e.startTime);
    const end = new Date(body.endTime !== undefined ? body.endTime : e.endTime);
    if (isNaN(start) || isNaN(end) || end <= start) throw new CapitaleError(400, 'Heures invalides (la fin doit suivre le début).');
    const changed = start.toISOString() !== e.startTime || end.toISOString() !== e.endTime;
    if (changed) {
      const msg = checkEntryTimes(userId, start, end, e.id, undefined, { manual: true });
      if (msg) throw new CapitaleError(400, msg);
      db.prepare('UPDATE time_entries SET startTime = ?, endTime = ?, durationSeconds = ?, isoDate = ?, dayOfWeek = ? WHERE id = ?')
        .run(start.toISOString(), end.toISOString(), Math.round((end - start) / 1000), isoDateOf(start, tz), dayNameOf(start, tz), e.id);
    }
  }
  return saveAmounts(userId, entryId, body);
}

// Export Loi 25 : lu directement par server/lib/dataexport.js (clé « capitale »).

module.exports = { CapitaleError, CURRENCIES, wageOf, tipOf, computeShift, getSettings, listSettings, saveSettings, enablePaid, syncShifts, listShifts, revenue, history, getShift, saveAmounts, editShift };
