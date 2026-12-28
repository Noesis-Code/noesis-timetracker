// Trade 2, lot 14 (28 déc. 2026) : PROJECTION (hypothèses saisies par l'utilisateur) et CIBLES de répartition (saisies par l'utilisateur). FAITS ET CALCULS SEULEMENT (limites AMF) :
// aucune valeur par défaut ni suggérée (ni rendement, ni cible, ni horizon), aucun jugement sur un écart ou un résultat, jamais de titre, de quantité ni de montant à transiger.
// Tables personnelles (cascade à la suppression du compte, export Loi 25, suppression globale). Fiche : docs/trade/trade2-socle.md
const db = require('../../db');
const T = require('./index');
const calc = T.calc;
const { Trade2Error } = T;

db.exec(`
CREATE TABLE IF NOT EXISTS trade2_projection (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  returnPct REAL NOT NULL,
  monthlyCents INTEGER NOT NULL,
  years INTEGER NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trade2_targets (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  view TEXT NOT NULL,
  norm TEXT NOT NULL,
  label TEXT NOT NULL,
  pctHundredths INTEGER NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, view, norm)
);
`);
const nowIso = () => new Date().toISOString();

// ---- Projection ----
const MIN_RETURN = -50, MAX_RETURN = 100, MAX_MONTHLY = 100000000 /* 1 000 000 $ en cents */, MIN_YEARS = 1, MAX_YEARS = 80;
function cleanAssumptions(b) {
  b = b && typeof b === 'object' && !Array.isArray(b) ? b : {};
  const r = b.returnPct, m = b.monthlyCents, y = b.years;
  if (typeof r !== 'number' || !Number.isFinite(r) || r < MIN_RETURN || r > MAX_RETURN) throw new Trade2Error(400, 'Rendement annuel invalide : un nombre entre ' + MIN_RETURN + ' et ' + MAX_RETURN + ' %.');
  if (!Number.isInteger(m) || m < 0 || m > MAX_MONTHLY) throw new Trade2Error(400, 'Cotisation mensuelle invalide : un montant entier de cents, de 0 $ à 1 000 000 $.');
  if (!Number.isInteger(y) || y < MIN_YEARS || y > MAX_YEARS) throw new Trade2Error(400, 'Horizon invalide : un nombre entier d’années, de ' + MIN_YEARS + ' à ' + MAX_YEARS + '.');
  return { returnPct: Math.round(r * 100) / 100, monthlyCents: m, years: y };
}
function getProjection(userId) {
  const r = db.prepare('SELECT returnPct, monthlyCents, years FROM trade2_projection WHERE userId = ?').get(userId);
  if (!r) return { assumptions: null, result: null };
  const assumptions = { returnPct: r.returnPct, monthlyCents: r.monthlyCents, years: r.years };
  return { assumptions, result: calc.projection(T.getPortfolio(userId).totalCents, assumptions), note: 'Calcul fondé uniquement sur vos hypothèses ; ce n’est pas une prévision.' };
}
function putProjection(userId, body) {
  const a = cleanAssumptions(body);
  db.prepare('INSERT INTO trade2_projection (userId, returnPct, monthlyCents, years, updatedAt) VALUES (?, ?, ?, ?, ?) ON CONFLICT(userId) DO UPDATE SET returnPct = excluded.returnPct, monthlyCents = excluded.monthlyCents, years = excluded.years, updatedAt = excluded.updatedAt')
    .run(userId, a.returnPct, a.monthlyCents, a.years, nowIso());
  return getProjection(userId);
}
function deleteProjection(userId) { db.prepare('DELETE FROM trade2_projection WHERE userId = ?').run(userId); return getProjection(userId); }

// ---- Cibles ----
const VIEWS = ['sector', 'account', 'currency', 'country'];
const MAX_TARGETS = 50;
const normOf = (s) => s.toLowerCase();
const fmt = (n) => String(n).replace('.', ',');
function cleanView(v) {
  if (!VIEWS.includes(v)) throw new Trade2Error(400, 'Regroupement invalide.');
  return v;
}
function cleanTargets(b) {
  const list = b && typeof b === 'object' && !Array.isArray(b) ? b.targets : null;
  if (!Array.isArray(list) || !list.length || list.length > MAX_TARGETS) throw new Trade2Error(400, 'Indiquez entre 1 et ' + MAX_TARGETS + ' cibles.');
  const seen = new Set();
  return list.map((t) => {
    const raw = t && typeof t.label === 'string' ? t.label : '', label = raw.replace(/\s+/g, ' ').trim();
    if (!label || label.length > 40 || !T.noCtl(raw)) throw new Trade2Error(400, 'Nom de catégorie invalide (1 à 40 caractères).');
    if (!t || typeof t.pct !== 'number' || !Number.isFinite(t.pct) || t.pct < 0 || t.pct > 100) throw new Trade2Error(400, 'Pourcentage invalide : un nombre entre 0 et 100.');
    const norm = normOf(label);
    if (seen.has(norm)) throw new Trade2Error(400, 'Une catégorie ne peut figurer qu’une fois.');
    seen.add(norm);
    return { label, norm, pctHundredths: Math.round(t.pct * 100) };
  });
}
// Écart = répartition réelle - cible, en points de pourcentage, 1 décimale. Une catégorie ciblée mais absente du portefeuille a un réel de 0,0 %. Jamais de titre, de quantité ni de montant.
function getTargets(userId, by, now) {
  cleanView(by);
  const rows = db.prepare('SELECT label, norm, pctHundredths FROM trade2_targets WHERE userId = ? AND view = ? ORDER BY pctHundredths DESC, norm').all(userId, by);
  if (!rows.length) return { by, targets: [], rows: [], totalPct: null, message: null };
  const alloc = T.getAllocation(userId, by, now);
  const actual = new Map(alloc.groups.map((g) => [normOf(g.label.replace(/\s+/g, ' ').trim()), g.pct]));
  const totalHundredths = rows.reduce((t, r) => t + r.pctHundredths, 0);
  const out = rows.map((r) => {
    const real = actual.has(r.norm) ? actual.get(r.norm) : 0, target = r.pctHundredths / 100;
    const gap = Math.round((real - target) * 10) / 10;
    return { label: r.label, norm: r.norm, targetPct: target, actualPct: real, gapPoints: gap === 0 ? 0 : gap };
  });
  return {
    by, asOf: alloc.asOf, targets: rows.map((r) => ({ label: r.label, pct: r.pctHundredths / 100 })), rows: out, totalPct: totalHundredths / 100,
    message: totalHundredths === 10000 ? null : 'Le total de vos cibles est de ' + fmt(totalHundredths / 100) + ' %.', // un total différent de 100 est enregistré tel quel
  };
}
function putTargets(userId, by, body, now) {
  cleanView(by);
  const list = cleanTargets(body), at = nowIso();
  T.tx(() => {
    db.prepare('DELETE FROM trade2_targets WHERE userId = ? AND view = ?').run(userId, by);
    const ins = db.prepare('INSERT INTO trade2_targets (userId, view, norm, label, pctHundredths, updatedAt) VALUES (?, ?, ?, ?, ?, ?)');
    list.forEach((t) => ins.run(userId, by, t.norm, t.label, t.pctHundredths, at));
  });
  return getTargets(userId, by, now);
}
function deleteTargets(userId, by, now) { cleanView(by); db.prepare('DELETE FROM trade2_targets WHERE userId = ? AND view = ?').run(userId, by); return getTargets(userId, by, now); }

module.exports = { VIEWS, getProjection, putProjection, deleteProjection, getTargets, putTargets, deleteTargets };
