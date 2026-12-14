// Budget de coût IA par utilisateur (demande d'Emilien).
// Cible : ~10 CAD/mois en moyenne, JAMAIS plus de 15 CAD/mois pour un utilisateur.
// DEVISES (décision du 20 oct. 2026) : plafonds et seuils en DOLLARS CANADIENS ; coûts réels (API Anthropic, ai_usage_log.costUsd) en DOLLARS AMÉRICAINS.
// Chaque plafond est converti en USD par server/lib/fx.js (AI_USD_PER_CAD) avant toute comparaison ; capMonth()/capWeek() renvoient des USD, capMonthCad()/capWeekCad() des CAD.
// Deux plafonds par compte, seuls : HEBDOMADAIRE (3,5 CAD par semaine civile, lundi-dimanche, heure de Montréal) et MENSUEL (15 CAD par mois civil).
// EXCEPTION (décisions d'Émilien, 10 et 20 nov. 2026) : un compte GRATUIT (sans accès Expansion) a un plafond mensuel de 3 CAD (AI_BUDGET_FREE_MONTH_CAD) ET un plafond hebdomadaire décroissant = la moitié du crédit mensuel restant au début de la semaine (IA_GRATUITE_PART_HEBDO, freeStatus) ; jamais plus, quelle que soit la fonction IA ; un compte avec Expansion actif garde 15 CAD/mois et 3,5 CAD/semaine, même sans activité.
// Plus de plafond journalier ni par fonction (décision d'Émilien, 21 oct. 2026). Tous les comptes et les appels sans utilisateur ('system') y sont soumis.
// Le coût réel vient du champ `usage` de chaque réponse de l'API Anthropic (cache de prompt : lecture ×0,1,
// création ×1,25 du prix d'entrée ; lots Anthropic : facteur 0,5 passé à record).
//
// Lots Anthropic (drivesync.js) : le coût réel est enregistré à la RELÈVE du lot (facteur 0,5) ; avant la soumission, le coût MAXIMAL estimé
// (entrée + max_tokens de sortie, x 0,5) est comparé à ce qui reste du plafond (status) pour ne pas le dépasser.
//
// Tarifs en $/million de jetons ; surchargeables sans code : AI_PRICE_IN_PER_M,
// AI_PRICE_OUT_PER_M (valent pour tous les modèles), AI_BUDGET_MONTH_CAD, AI_BUDGET_WEEK_CAD. Anciennes variables AI_BUDGET_*_USD / AI_COST_ALERT_DAY_USD :
// toujours acceptées, interprétées en USD (sans conversion), et prioritaires sur la variable _CAD.
// TOUS les comptes sont plafonnés (codes d'accès, Emilien, Gaspard compris). AI_BUDGET_WEEK_CAD (défaut 3,5 CAD), AI_BUDGET_MONTH_CAD (défaut 15 CAD).
// Le coût compté = réel enregistré + coût maximal estimé des appels directs en vol (réservés avant l'envoi)
// + coût maximal des lots soumis non relevés (drive_batches.estCost) : un lot compte dès sa soumission.
const { AsyncLocalStorage } = require('async_hooks');
const db = require('../db');
const dayKeys = require('./aifeaturecaps');
const aiscrub = require('./aiscrub');
const fx = require('./fx');

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const SYSTEM_USER = 'system';

// Hypothèses de tarifs ($ / million de jetons) — à ajuster via l'environnement si Anthropic change.
const { PRICES } = require('./aimodels'); // tarifs : un seul endroit (aimodels.js)
const DEFAULT_PRICE = PRICES.sonnet;

db.exec(`
CREATE TABLE IF NOT EXISTS ai_usage_log (
  userId TEXT NOT NULL,
  day TEXT NOT NULL,
  model TEXT NOT NULL,
  feature TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  inputTokens INTEGER NOT NULL DEFAULT 0,
  outputTokens INTEGER NOT NULL DEFAULT 0,
  costUsd REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (userId, day, model, feature)
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_log_day ON ai_usage_log(day, userId);
-- Alertes de coût déjà émises (jour de Montréal + type + seuil) : un redémarrage du serveur ne les répète pas. Additif, idempotent, sans compte ni texte.
CREATE TABLE IF NOT EXISTS ai_alerts_sent (
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  key TEXT NOT NULL,
  PRIMARY KEY (kind, day, key)
);
`);

// Qualité des tâches générées (chantier Précision) : compteur agrégé par jour et par fonction, SANS titre ni compte.
db.exec(`
CREATE TABLE IF NOT EXISTS generation_quality_log (
  day TEXT NOT NULL,
  feature TEXT NOT NULL,
  generated INTEGER NOT NULL DEFAULT 0,
  rejected INTEGER NOT NULL DEFAULT 0,
  cleaned INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, feature)
);
`);
// recordQuality(feature, generated, rejected, cleaned, now) : ne lève jamais.
function recordQuality(feature, generated, rejected, cleaned, now) {
  try {
    const n = (v) => Math.max(0, Math.floor(Number(v)) || 0);
    if (!n(generated)) return;
    db.prepare(`INSERT INTO generation_quality_log (day, feature, generated, rejected, cleaned) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(day, feature) DO UPDATE SET generated = generated + excluded.generated, rejected = rejected + excluded.rejected, cleaned = cleaned + excluded.cleaned`)
      .run(todayLocal(now), String(feature || 'autre'), n(generated), n(rejected), n(cleaned));
  } catch (e) { console.warn('[aibudget] qualite non enregistree :', e && e.message); }
}

// Détail du cache de prompt par fonctionnalité (jetons lus / écrits dans le cache), pour mesurer l'efficacité.
for (const col of ['cacheReadTokens', 'cacheWriteTokens']) {
  try { db.exec('ALTER TABLE ai_usage_log ADD COLUMN ' + col + ' INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* colonne déjà présente */ }
}

function todayLocal(now) {
  return dayKeys.dayKey(now); // jour civil de Montréal, indépendant du fuseau du processus
}

// Plafond en CAD : variable _CAD (défaut) ; l'ancienne variable _USD, si présente, donne directement des USD.
function envNum(k) { const n = Number(process.env[k]); return Number.isFinite(n) && n > 0 ? n : null; }
function capCad(cadKey, usdKey, def) {
  const u = envNum(usdKey);
  if (u != null) return fx.toCad(u);
  return envNum(cadKey) != null ? envNum(cadKey) : def;
}
function capMonthCad() { return capCad('AI_BUDGET_MONTH_CAD', 'AI_BUDGET_MONTH_USD', 15); }
function capWeekCad() { return capCad('AI_BUDGET_WEEK_CAD', 'AI_BUDGET_WEEK_USD', 3.5); }
// Compte GRATUIT (sans Expansion) : UN seul plafond, mensuel, 3 CAD (décision d'Émilien, 10 nov. 2026) ; plus de plafond hebdomadaire. Variable AI_BUDGET_FREE_MONTH_CAD ; l'ancienne IA_GRATUITE_CREDIT_MENSUEL_USD (USD) reste acceptée et prioritaire.
function capFreeMonthCad() { return capCad('AI_BUDGET_FREE_MONTH_CAD', 'IA_GRATUITE_CREDIT_MENSUEL_USD', 3); }
// Versions en USD : unité de comparaison avec les coûts réels.
function capMonth() { return fx.toUsd(capMonthCad()); }
function capWeek() { return fx.toUsd(capWeekCad()); }
function capFreeMonth() { return fx.toUsd(capFreeMonthCad()); }

function priceFor(model) {
  const m = String(model || '').toLowerCase();
  const base = m.includes('haiku') ? PRICES.haiku : m.includes('opus') ? PRICES.opus : m.includes('sonnet') ? PRICES.sonnet : DEFAULT_PRICE;
  const pin = Number(process.env.AI_PRICE_IN_PER_M), pout = Number(process.env.AI_PRICE_OUT_PER_M);
  return {
    in: Number.isFinite(pin) && pin > 0 ? pin : base.in,
    out: Number.isFinite(pout) && pout > 0 ? pout : base.out,
  };
}

// Coût en dollars d'un `usage` Anthropic. Cache : écriture ×1,25 et lecture ×0,1 du tarif d'entrée.
function computeCost(model, usage) {
  const u = usage || {};
  const p = priceFor(model);
  const inTok = Number(u.input_tokens) || 0;
  const outTok = Number(u.output_tokens) || 0;
  const cw = Number(u.cache_creation_input_tokens) || 0;
  const cr = Number(u.cache_read_input_tokens) || 0;
  return (inTok * p.in + cw * p.in * 1.25 + cr * p.in * 0.1 + outTok * p.out) / 1e6;
}

const pad2 = (n) => String(n).padStart(2, '0');
// Lundi de la semaine civile ('AAAA-MM-JJ') de la date locale `now`, décalé de `plus` jours.
function weekStart(now, plus) {
  const d = todayLocal(now);
  const t = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + (plus || 0));
  return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
}
// Premier jour du mois suivant.
function nextMonthStart(now) {
  const d = todayLocal(now), y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
  return m === 12 ? (y + 1) + '-01-01' : y + '-' + pad2(m + 1) + '-01';
}

function spentMonth(userId, now) {
  const month = todayLocal(now).slice(0, 7);
  const r = db.prepare('SELECT COALESCE(SUM(costUsd), 0) AS s FROM ai_usage_log WHERE userId = ? AND day >= ? AND day <= ?')
    .get(String(userId), month + '-01', month + '-31');
  return r.s || 0;
}
function spentWeek(userId, now) {
  return db.prepare('SELECT COALESCE(SUM(costUsd), 0) AS s FROM ai_usage_log WHERE userId = ? AND day >= ? AND day <= ?')
    .get(String(userId), weekStart(now), todayLocal(now)).s || 0;
}

// Plafond PAR ACTIVITÉ (décision d'Émilien, 30 oct. 2026) : Expansion coûte 20 $ par activité, l'IA d'une activité est plafonnée à 15 $ par mois (marge de 5 $ minimum
// par abonnement). Une dépense liée à une activité est enregistrée sous la clé « utilisateur#aActivité » : tout le reste de ce fichier (statut, plafonds, reprise)
// travaille sur cette clé comme sur un compte. Sans activité (rangement d'une tâche, etc.), la clé reste l'utilisateur.
function keyFor(userId, activityId) { return activityId != null && activityId !== '' ? String(userId) + '#a' + Number(activityId) : String(userId); }
function splitKey(key) { const m = /^(.*)#a(\d+)$/.exec(String(key)); return m ? { userId: m[1], activityId: Number(m[2]) } : { userId: String(key), activityId: null }; }
// Mode IA « Absent » (users.aiMode = 'absence') : RIEN ne part vers Anthropic pour ce compte (décision d'Émilien, 23 nov. 2026).
function isAbsent(key) {
  try { const r = db.prepare('SELECT aiMode FROM users WHERE id = ?').get(splitKey(key).userId); return !!r && r.aiMode === 'absence'; } catch (e) { return false; }
}
function absentError() { return Object.assign(new Error("Mode IA « Absent » : aucun appel à l'IA."), { aiBlocked: true, aiAbsent: true }); }

// Appels directs en vol : coût maximal estimé, réservé avant l'envoi, libéré quand le coût réel est enregistré.
const reserved = new Map();
const reservedOf = (u) => reserved.get(String(u)) || 0;
function reserve(u, amount) { reserved.set(String(u), reservedOf(u) + amount); }
function release(u, amount) { const v = reservedOf(u) - amount; if (v > 1e-12) reserved.set(String(u), v); else reserved.delete(String(u)); }
// Lots Anthropic soumis non relevés (table de drivesync.js ; absente => 0).
function batchesInFlight(userId) {
  try {
    const k = splitKey(userId);
    return (k.activityId == null
      ? db.prepare("SELECT COALESCE(SUM(estCost), 0) AS c FROM drive_batches WHERE userId = ? AND status = 'submitted'").get(k.userId)
      : db.prepare("SELECT COALESCE(SUM(estCost), 0) AS c FROM drive_batches WHERE userId = ? AND activityId = ? AND status = 'submitted'").get(k.userId, k.activityId)).c || 0;
  }
  catch (e) { return 0; }
}
// Coût maximal d'un corps /v1/messages : entrée (caractères/4, x1,25 : écriture de cache au pire) + max_tokens de sortie ; factor 0,5 pour un lot.
function estimateMaxCost(body, factor) {
  let b = body;
  try { if (typeof body === 'string') b = JSON.parse(body); } catch (e) { b = null; }
  if (!b || typeof b !== 'object') return 0.05;
  const p = priceFor(b.model);
  const inTok = Math.ceil(JSON.stringify([b.system || '', b.messages || []]).length / 4) * 1.25;
  return (inTok * p.in + (Number(b.max_tokens) || 1024) * p.out) / 1e6 * (factor > 0 ? factor : 1);
}

// État du budget (montants en USD ; capMonthCad/capWeekCad = les plafonds d'origine en CAD) : { spentMonth, spentWeek, capMonth, capWeek, blocked, resumesOn, period, remaining }.
// Dépenses = réel + en vol (appels directs réservés + lots). period : 'semaine' ou 'mois' (le plus tardif des plafonds atteints).
function status(userId, now) {
  const uid = userId || SYSTEM_USER;
  if (isFreeUser(uid)) { // compte gratuit : plafonds mensuel ET hebdomadaire décroissant (freeStatus), tous les comptes d'activité confondus
    const f = freeStatus(uid, now);
    return { spentMonth: f.spentMonth, spentWeek: f.spentWeek, capMonth: f.credit, capWeek: f.weekCap, capMonthCad: capFreeMonthCad(), capWeekCad: fx.toCad(f.weekCap), free: true,
      remaining: Math.max(0, f.remaining), blocked: !f.ok, period: f.ok ? null : f.period, resumesOn: f.ok ? null : f.resumesOn };
  }
  const inflight = reservedOf(uid) + batchesInFlight(uid);
  const sM = spentMonth(uid, now) + inflight, sW = spentWeek(uid, now) + inflight;
  const free = false; // le compte gratuit est traité plus haut
  const cM = capMonth(), cW = capWeek();
  const bM = sM >= cM - 1e-9, bW = sW >= cW - 1e-9, blocked = bM || bW;
  return {
    spentMonth: sM, spentWeek: sW, capMonth: cM, capWeek: cW, capMonthCad: free ? capFreeMonthCad() : capMonthCad(), capWeekCad: free ? null : capWeekCad(), free,
    remaining: Math.max(0, Math.min(cM - sM, cW - sW)), blocked,
    period: !blocked ? null : bM ? 'mois' : 'semaine',
    resumesOn: !blocked ? null : bM ? nextMonthStart(now) : weekStart(now, 7),
  };
}

const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function dateLabelFr(iso) {
  const d = Number(iso.slice(8, 10));
  return (d === 1 ? '1er' : String(d)) + ' ' + MONTHS_FR[Number(iso.slice(5, 7)) - 1];
}
// Message en français ; i18n.js (PATTERNS) le traduit côté client en mode anglais.
function blockedMessage(resumesOn, period) {
  if (period === 'mois') return "Limite d'utilisation de l'IA atteinte pour ce mois. Elle reprend le " + dateLabelFr(resumesOn) + '.';
  return "Limite d'utilisation de l'IA atteinte pour cette semaine. Elle reprend le " + dateLabelFr(resumesOn) + '.';
}

// check(userId, now, estimate) : { ok, resumesOn, period, message } — à appeler AVANT chaque appel à l'API.
// `estimate` (optionnel) : coût maximal de l'appel envisagé ; refusé s'il dépasse ce qui reste (semaine ou mois).
function check(userId, now, estimate) {
  const s = status(userId, now);
  const est = Number(estimate) > 0 ? Number(estimate) : 0;
  if (!s.blocked && s.remaining + 1e-9 >= est) return { ok: true, resumesOn: null, period: null, message: null };
  let period = s.period, resumesOn = s.resumesOn;
  if (!s.blocked) { // reste insuffisant pour cet appel : la contrainte la plus serrée
    const monthTight = s.capMonth - s.spentMonth <= s.capWeek - s.spentWeek;
    period = monthTight ? 'mois' : 'semaine';
    resumesOn = monthTight ? nextMonthStart(now) : weekStart(now, 7);
  }
  const msg = blockedMessage(resumesOn, period);
  return { ok: false, resumesOn, period, message: splitKey(userId).activityId != null ? msg.replace(' atteinte pour ', ' atteinte pour cette activité, ') : msg };
}

// record(userId, model, usage, feature, now, factor) : enregistre le coût réel d'un appel (factor 0,5 pour un lot Anthropic). Ne lève jamais.
function record(userId, model, usage, feature, now, factor) {
  try {
    const u = usage || {};
    const inTok = (Number(u.input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0) + (Number(u.cache_read_input_tokens) || 0);
    const outTok = Number(u.output_tokens) || 0;
    db.prepare(`INSERT INTO ai_usage_log (userId, day, model, feature, calls, inputTokens, outputTokens, costUsd, cacheReadTokens, cacheWriteTokens)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
      ON CONFLICT(userId, day, model, feature) DO UPDATE SET calls = calls + 1,
        inputTokens = inputTokens + excluded.inputTokens, outputTokens = outputTokens + excluded.outputTokens,
        costUsd = costUsd + excluded.costUsd,
        cacheReadTokens = cacheReadTokens + excluded.cacheReadTokens, cacheWriteTokens = cacheWriteTokens + excluded.cacheWriteTokens`)
      .run(String(userId || SYSTEM_USER), todayLocal(now), String(model || 'inconnu'), String(feature || 'autre'), inTok, outTok, computeCost(model, u) * (Number.isFinite(factor) && factor > 0 ? factor : 1),
        Number(u.cache_read_input_tokens) || 0, Number(u.cache_creation_input_tokens) || 0);
    if (isFreeUser(userId)) freeAddCost(computeCost(model, u) * (Number.isFinite(factor) && factor > 0 ? factor : 1), now); // pool global gratuit : tout coût d'un compte gratuit y entre (appel direct comme lot)
    alertIfDayCostHigh(now);
  } catch (e) { console.warn('[aibudget] enregistrement impossible :', e && e.message); }
}

// Alerte douce (journal serveur seulement, ni notification ni interface) : coût estimé du jour, tous comptes, au-delà de AI_COST_ALERT_DAY_CAD (défaut 8 CAD, converti en USD).
// Une seule ligne par jour ; 0 ou valeur invalide = défaut.
let alertedDay = null;
// Vrai si l'alerte (kind, jour, clé) n'avait jamais été émise (et la mémorise durablement) ; faux si déjà émise, même avant un redémarrage.
function claimAlert(kind, day, key) {
  try {
    const r = db.prepare('INSERT OR IGNORE INTO ai_alerts_sent (kind, day, key) VALUES (?, ?, ?)').run(kind, day, String(key));
    if (r.changes) db.prepare('DELETE FROM ai_alerts_sent WHERE day < ?').run(day);
    return r.changes > 0;
  } catch (e) { return true; } // base indisponible : on alerte (mieux vaut un doublon qu'un silence)
}
// Seuil du jour : AI_COST_ALERT_DAY_CAD (défaut 8 CAD) ; l'ancienne AI_COST_ALERT_DAY_USD, si présente, est en USD.
function alertDayCad() { return capCad('AI_COST_ALERT_DAY_CAD', 'AI_COST_ALERT_DAY_USD', 8); }
function alertDayUsd() { return fx.toUsd(alertDayCad()); }
function alertIfDayCostHigh(now) {
  const d = todayLocal(now);
  if (alertedDay === d) return;
  const total = db.prepare('SELECT COALESCE(SUM(costUsd), 0) AS s FROM ai_usage_log WHERE day = ?').get(d).s || 0;
  const seuil = alertDayUsd();
  if (total < seuil - 1e-12) return;
  alertedDay = d;
  if (!claimAlert('jour', d, +seuil.toFixed(4))) return; // déjà émise pour ce jour et ce seuil (avant un redémarrage)
  console.warn('[aibudget] ALERTE coût IA du jour ' + d + ' : ' + total.toFixed(2) + ' USD estimé (= ' + fx.toCad(total).toFixed(2) + ' CAD ; seuil ' + alertDayCad().toFixed(2) + ' CAD = ' + seuil.toFixed(2) + ' USD, AI_COST_ALERT_DAY_CAD)');
}
// Remet à zéro la mémoire du processus (simule un redémarrage) ; `all` efface aussi la mémoire durable (tests).
function resetDayAlert(all) { alertedDay = null; if (all !== false) { try { db.exec('DELETE FROM ai_alerts_sent'); } catch (e) { /* ignoré */ } } }
// Rapport de coût par fonctionnalité et modèle sur les `days` derniers jours (tous comptes) : appels, jetons, cache, $.
function usageReport(days) {
  const n = Math.max(1, Math.floor(Number(days)) || 30);
  const d = new Date(); d.setDate(d.getDate() - n + 1);
  return db.prepare(`SELECT feature, model, SUM(calls) AS calls, SUM(inputTokens) AS inputTokens, SUM(outputTokens) AS outputTokens,
      SUM(cacheReadTokens) AS cacheReadTokens, SUM(cacheWriteTokens) AS cacheWriteTokens, ROUND(SUM(costUsd), 4) AS costUsd
    FROM ai_usage_log WHERE day >= ? GROUP BY feature, model ORDER BY costUsd DESC`).all(todayLocal(d));
}

// Taux de repli Haiku -> modèle fort (features « X » et « X:repli ») sur `days` jours : { feature, fastCalls, fallbackCalls, fallbackRate }.
// Le repli suit un essai Haiku : taux = repli / (appels Haiku). 
function fallbackReport(days) {
  const rows = usageReport(days), by = {};
  rows.forEach((r) => {
    const base = r.feature.replace(/:repli$/, '');
    const o = by[base] || (by[base] = { feature: base, fastCalls: 0, fallbackCalls: 0 });
    if (/:repli$/.test(r.feature)) o.fallbackCalls += r.calls; else if (/haiku/i.test(r.model)) o.fastCalls += r.calls;
  });
  return Object.values(by).filter((o) => o.fallbackCalls || o.fastCalls).map((o) => Object.assign(o, { fallbackRate: o.fastCalls ? Math.round(1000 * o.fallbackCalls / o.fastCalls) / 1000 : null }));
}

// Utilisateur courant du contexte asynchrone (posé par le middleware HTTP ou runAs).
const als = new AsyncLocalStorage();
function runAs(userId, fn) { return als.run({ userId: userId || null }, fn); }
function currentUser() { const s = als.getStore(); return s && s.userId ? s.userId : null; }

// Relances sur refus de débit 429 / surcharge 529 (jamais facturés : aucun jeton n'a été produit). Au plus AI_RETRY_MAX relances (défaut 2),
// attente = Retry-After si fourni (abandon sans relance s'il dépasse AI_RETRY_MAX_WAIT_MS, défaut 8 s), sinon reculade exponentielle
// AI_RETRY_BASE_MS x 2^n (défaut 1 s) bornée au même plafond. Les 400/401/403 et toute autre erreur ne sont jamais relancés (inutile de repayer).
// L'attente s'interrompt avec le signal de délai de l'appelant.
function retryDelayMs(res, attempt) {
  const num = (k, d) => { const n = Number(process.env[k]); return Number.isFinite(n) && n >= 0 ? n : d; };
  const cap = num('AI_RETRY_MAX_WAIT_MS', 8000);
  let ra = NaN;
  try { ra = res.headers && typeof res.headers.get === 'function' ? parseFloat(res.headers.get('retry-after')) : NaN; } catch (e) { /* en-tête absent */ }
  if (Number.isFinite(ra) && ra >= 0) return ra * 1000 > cap ? null : ra * 1000;
  return Math.min(cap, num('AI_RETRY_BASE_MS', 1000) * Math.pow(2, attempt));
}
function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(signal.reason || Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const t = setTimeout(() => { if (signal) signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(t); reject(signal.reason || Object.assign(new Error('aborted'), { name: 'AbortError' })); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}
async function fetchWithRetry(url, init) {
  const maxRetries = Number.isFinite(Number(process.env.AI_RETRY_MAX)) && process.env.AI_RETRY_MAX !== '' ? Math.max(0, Number(process.env.AI_RETRY_MAX)) : 2;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (!res || res.ok || (res.status !== 429 && res.status !== 529) || attempt >= maxRetries) return res;
    const wait = retryDelayMs(res, attempt);
    if (wait == null) return res;
    await sleepAbortable(wait, init && init.signal);
  }
}

// 401/403 de l'API = clé refusée (invalide, révoquée, sans crédit ou sans droit) : toutes les fonctions IA tombent en repli local sans que
// personne ne le voie. Une ligne ALERTE au journal serveur, au plus une par heure (compteur en mémoire), jamais le texte de la réponse ni la clé.
let lastKeyAlert = 0;
function alertKeyRefused(status, now) {
  const t = now == null ? Date.now() : now;
  if (t - lastKeyAlert < 3600000) return false;
  lastKeyAlert = t;
  console.error('[aibudget] ALERTE clé API Anthropic refusée (HTTP ' + status + ') : vérifier ANTHROPIC_API_KEY et le solde du compte ; toutes les fonctions IA sont en repli local (prochaine alerte dans 1 h au plus)');
  return true;
}

// Disjoncteur de panne fournisseur : AI_BREAKER_N échecs de SUITE (défaut 5 ; 529/5xx après relances, ou réseau coupé) => plus aucun appel pendant
// AI_BREAKER_OPEN_MS (défaut 60 s), puis UN seul appel sonde (les autres restent refusés) ; succès = refermé, échec = rouvert. Les 4xx et 429 ne comptent pas.
// Refus = Error « HTTP 529 » (status 529) : mêmes repli local et message « Génération indisponible » que toute panne IA ; rien n'est réservé ni compté.
const breaker = { fails: 0, openUntil: 0, probing: false };
function breakerNum(k, d) { const n = Number(process.env[k]); return Number.isFinite(n) && n > 0 ? n : d; }
function breakerGate(now) {
  if (!breaker.openUntil) return;
  if (now < breaker.openUntil || breaker.probing) throw Object.assign(new Error('HTTP 529 (appels IA suspendus après des échecs répétés)'), { status: 529, breakerOpen: true });
  breaker.probing = true; breaker.openUntil = now + breakerNum('AI_BREAKER_OPEN_MS', 60000); // sonde : si elle reste sans réponse, nouvelle sonde après le même délai
}
function breakerResult(failed, now) {
  breaker.probing = false;
  if (!failed) { breaker.fails = 0; breaker.openUntil = 0; return; }
  breaker.fails++;
  if (breaker.fails >= breakerNum('AI_BREAKER_N', 5)) {
    if (!breaker.openUntil) console.warn('[aibudget] ALERTE panne fournisseur IA : ' + breaker.fails + ' échecs de suite, appels suspendus (sonde dans ' + Math.round(breakerNum('AI_BREAKER_OPEN_MS', 60000) / 1000) + ' s)');
    breaker.openUntil = now + breakerNum('AI_BREAKER_OPEN_MS', 60000);
  }
}
function breakerReset() { breaker.fails = 0; breaker.openUntil = 0; breaker.probing = false; }

// ---- CRÉDIT DE L'IA GRATUITE, PAR UTILISATEUR (cahier des charges d'Émilien, 6 nov. 2026 ; montant fixé le 7 nov. 2026 : 3 $ USD) ----
// Tout compte SANS accès Expansion (jamais un compte Expansion, ni le connecteur IA libre qui n'appelle pas l'API de Noèsis) a un crédit mensuel de 3 $ USD par défaut
// (IA_GRATUITE_CREDIT_MENSUEL_USD, réglable sans coder). Devise : USD, comme ai_usage_log.costUsd et le forfait Team (l'ancien crédit de 1 CAD des premiers essais est abandonné).
// PLAFOND MENSUEL UNIQUE (décision d'Émilien, 10 nov. 2026 ; remplace l'étalement hebdomadaire de 35 % du 7 nov.) : 3 CAD par mois civil (AI_BUDGET_FREE_MONTH_CAD), aucun plafond hebdomadaire ;
// remise à zéro le 1er du mois. Les 3,5 CAD/semaine ne s'appliquent plus aux comptes gratuits.
// Modèle LÉGER seul (jamais le modèle fort). Épuisé : repli sans IA (même erreur aiBlocked que toute limite de budget, sans appeler l'API), message court avec le jour de recharge.
function freeCreditUsd() { return capFreeMonth(); }
function isFreeUser(key) {
  if (key == null || key === '') return false;
  const id = splitKey(key).userId;
  if (!id || id === SYSTEM_USER) return false;
  try { return !require('./offer1access').hasOffer1Access(id); } catch (e) { return true; } // doute = gratuit (plafond le plus strict) : jamais d'accès payant par erreur
}
function freeSpentBetween(key, from, to) {
  const id = splitKey(key).userId;
  return db.prepare('SELECT COALESCE(SUM(costUsd), 0) AS s FROM ai_usage_log WHERE (userId = ? OR userId LIKE ?) AND day >= ? AND day <= ?').get(String(id), String(id) + '#a%', from, to).s || 0;
}
// État du crédit gratuit : { credit, spentMonth, remaining, ok, resumesOn } (USD)
// PLAFOND HEBDOMADAIRE du gratuit (décision d'Émilien, 20 nov. 2026) : le plafond d'une semaine civile (lundi-dimanche, Montréal) = IA_GRATUITE_PART_HEBDO (défaut 0,5 = la MOITIÉ) du crédit mensuel
// RESTANT au début de cette semaine ; il décroît donc de lui-même (1,5 $ CA, puis la moitié du reste...) et n'excède jamais le crédit mensuel restant. Semaine à cheval sur deux mois : la semaine
// « commence » le 1er du nouveau mois (crédit entier). Le mensuel reste le plafond absolu. Dépenses comptées = réel (activités confondues) + appels directs en vol + lots soumis (tous les comptes d'activité).
function freeWeekShare() { const n = Number(process.env.IA_GRATUITE_PART_HEBDO); return Number.isFinite(n) && n > 0 && n <= 1 ? n : 0.5; }
function freeInflight(key) {
  const id = splitKey(key).userId;
  let s = 0;
  for (const [k, v] of reserved) if (splitKey(k).userId === id) s += v;
  try { s += db.prepare("SELECT COALESCE(SUM(estCost), 0) AS c FROM drive_batches WHERE userId = ? AND status = 'submitted'").get(String(id)).c || 0; } catch (e) { /* table absente */ }
  return s;
}
function freeStatus(key, now) {
  const day = todayLocal(now), monthStart = day.slice(0, 7) + '-01';
  const inflight = freeInflight(key);
  const credit = freeCreditUsd(), spentMonth = freeSpentBetween(key, monthStart, day.slice(0, 7) + '-31') + inflight;
  const ws = weekStart(now), base = ws > monthStart ? ws : monthStart; // début de la période hebdomadaire comptée dans ce mois
  const spentBefore = base === monthStart ? 0 : freeSpentBetween(key, monthStart, addDaysIso(base, -1));
  const weekCap = Math.max(0, freeWeekShare() * (credit - spentBefore)), spentWeek = spentMonth - spentBefore;
  const monthLeft = credit - spentMonth, weekLeft = weekCap - spentWeek;
  const remaining = Math.min(monthLeft, weekLeft), ok = remaining > 1e-12;
  const monthBlocked = monthLeft <= 1e-12, next = nextMonthStart(now), nextWeek = weekStart(now, 7);
  return { credit, spentMonth, spentWeek, weekCap, remaining, ok, period: monthBlocked ? 'mois' : 'semaine', resumesOn: !ok && !monthBlocked && nextWeek < next ? nextWeek : next };
}
function addDaysIso(d, n) { const t = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)) + n)); return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()); }
function freeBlockedMessage(st) { return 'Crédit IA épuisé, reprend le ' + dateLabelFr(st.resumesOn) + '.'; }
// ---- GARDE-FOU GLOBAL MENSUEL DE L'IA GRATUITE (décision d'Émilien, 7 nov. 2026 ; remplace le plafond annuel net de 100 $) ----
// Le forfait Team est lié à l'organisation Console : 120 $ USD/mois de crédits promotionnels (dépensés en premier, sans report, expirent en fin de cycle) + un solde payé en réserve.
// L'IA des comptes gratuits est COUPÉE quand son coût du mois atteint 80 % du pool (120 $ -> 96 $) : 20 % restent aux comptes Expansion et au connecteur, et le solde payé n'est pas
// entamé à cause de l'IA gratuite. Réglable : IA_GRATUITE_POOL_MENSUEL_USD (défaut 120) et IA_GRATUITE_RESERVE_PCT (défaut 20). Coût du mois = table ai_free_cost (un total par jour,
// en USD, sans compte ni texte ; comptes gratuits seulement). Reprise automatique au 1er du mois suivant. ALERTE à 50 % du pool mensuel : une seule fois par mois (ai_alerts_sent) ;
// RAPPEL le 1er de chaque mois (cron de l'abonnement) avec le coût du mois écoulé en USD. Destinataire : l'administrateur seulement (push.sendToUsers), jamais les utilisateurs ;
// pas d'alerte à 80 ni 100 %.
db.exec('CREATE TABLE IF NOT EXISTS ai_free_cost (day TEXT PRIMARY KEY, costUsd REAL NOT NULL DEFAULT 0)');
function freePool() { return envNum('IA_GRATUITE_POOL_MENSUEL_USD') || 120; }
function freeReservePct() { const n = Number(process.env.IA_GRATUITE_RESERVE_PCT); return process.env.IA_GRATUITE_RESERVE_PCT !== undefined && process.env.IA_GRATUITE_RESERVE_PCT !== '' && Number.isFinite(n) && n >= 0 && n < 100 ? n : 20; }
function freeMonthCost(now) {
  const month = todayLocal(now).slice(0, 7);
  const cost = db.prepare('SELECT COALESCE(SUM(costUsd), 0) AS s FROM ai_free_cost WHERE day >= ? AND day <= ?').get(month + '-01', month + '-31').s || 0;
  const pool = freePool();
  return { month, cost, pool, reservePct: freeReservePct(), cutoff: pool * (1 - freeReservePct() / 100) };
}
// Administrateur : comptes trouvés par id (IA_ALERTE_ADMIN_USER_IDS) OU par courriel (IA_ALERTE_ADMIN_EMAILS, insensible à la casse et aux espaces) ; union sans doublon
// (une seule notification par compte). Aucun compte trouvé : liste vide (journal seulement, sans erreur).
function adminIds() {
  const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  const out = new Set(list(process.env.IA_ALERTE_ADMIN_USER_IDS));
  const emails = list(process.env.IA_ALERTE_ADMIN_EMAILS).map((e) => e.toLowerCase());
  if (emails.length) {
    try { db.prepare('SELECT id, email FROM users WHERE email IS NOT NULL').all().forEach((u) => { if (emails.includes(String(u.email).trim().toLowerCase())) out.add(u.id); }); } catch (e) { /* aucun courriel lisible */ }
  }
  return [...out];
}
function notifyAdmin(title, body) {
  console.warn('[aibudget] ' + title + ' : ' + body);
  const ids = adminIds();
  if (!ids.length) return false; // aucun administrateur configuré : journal seulement
  try { require('./push').sendToUsers(ids, { title, body, tag: 'ia-gratuit', url: '/' }); return true; } catch (e) { return false; }
}
const usd = (n) => n.toFixed(2).replace('.', ',') + ' $';
// Perte annuelle nette (ALERTE SEULEMENT, plus de coupure : la coupure est le pool mensuel) : coût de l'IA gratuite depuis le 1er janvier moins la marge Expansion posée à la main
// (IA_EXPANSION_MARGE_ANNUELLE_USD ; la base ne garde aucun revenu, marge non lisible = 0), comparé à IA_GRATUITE_PERTE_ANNUELLE_MAX (défaut 100 $) ; une alerte à 50 %, une fois par année.
function freeNetYear(now) {
  const year = todayLocal(now).slice(0, 4);
  const cost = db.prepare('SELECT COALESCE(SUM(costUsd), 0) AS s FROM ai_free_cost WHERE day >= ? AND day <= ?').get(year + '-01-01', year + '-12-31').s || 0;
  const margin = envNum('IA_EXPANSION_MARGE_ANNUELLE_USD');
  return { year, cost, margin, readable: margin != null, net: cost - (margin || 0), cap: envNum('IA_GRATUITE_PERTE_ANNUELLE_MAX') || 100 };
}
function freeAddCost(cost, now) {
  if (!(cost > 0)) return;
  const before = freeMonthCost(now), yBefore = freeNetYear(now);
  db.prepare('INSERT INTO ai_free_cost (day, costUsd) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET costUsd = costUsd + excluded.costUsd').run(todayLocal(now), cost);
  const after = before.cost + cost, pct = Math.round(after / before.pool * 100);
  // Alertes mensuelles à l'administrateur : 50 % ET 90 % du pool mensuel, chacune UNE fois par mois (mémorisée dans ai_alerts_sent, remise à zéro le 1er).
  [[0.5, 'ia-gratuit-50', '50 %'], [0.9, 'ia-gratuit-90', '90 %']].forEach(([share, kind, label]) => {
    if (before.cost < before.pool * share && after >= before.pool * share && claimAlert(kind, before.month, +before.pool.toFixed(2))) {
      notifyAdmin('IA gratuite : ' + label + ' du pool', 'IA gratuite : ' + usd(after) + ' ce mois-ci, ' + pct + ' % du pool de ' + usd(before.pool) + ' (coupure à ' + usd(before.cutoff) + ').');
    }
  });
  const yAfter = yBefore.net + cost;
  if (yBefore.net < yBefore.cap * 0.5 && yAfter >= yBefore.cap * 0.5 && claimAlert('ia-gratuit-an-50', yBefore.year, +yBefore.cap.toFixed(2))) {
    notifyAdmin('IA gratuite : 50 % de la perte annuelle', 'Perte nette de l’IA gratuite : ' + usd(yAfter) + ' depuis le 1er janvier, 50 % de ' + usd(yBefore.cap) + ' par an.');
  }
}
// Rappel mensuel (le 1er) : une seule notification par mois ; coût du mois écoulé en USD, % du pool, tendance par rapport au mois précédent.
function monthlyFreeReminder(now) {
  const d = todayLocal(now), ym = d.slice(0, 7);
  if (!claimAlert('ia-gratuit-rappel', ym, 'm')) return null;
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)), pool = freePool();
  const monthSum = (yy, mm) => { const p = yy + '-' + pad2(mm); return db.prepare('SELECT COALESCE(SUM(costUsd), 0) AS s FROM ai_free_cost WHERE day >= ? AND day <= ?').get(p + '-01', p + '-31').s || 0; };
  const last = m === 1 ? [y - 1, 12] : [y, m - 1], prev = last[1] === 1 ? [last[0] - 1, 12] : [last[0], last[1] - 1];
  const a = monthSum(last[0], last[1]), c = monthSum(prev[0], prev[1]);
  const trend = c > 0 ? (a >= c ? 'hausse' : 'baisse') + ' de ' + Math.round(Math.abs(a - c) / c * 100) + ' %' : (a > 0 ? 'en hausse' : 'stable');
  const yr = freeNetYear(now);
  const body = 'IA gratuite : ' + usd(a) + ' le mois écoulé (' + Math.round(a / pool * 100) + ' % du pool de ' + usd(pool) + '), précédent ' + usd(c) + ', ' + trend + '.' + ' Depuis le 1er janvier : ' + usd(yr.net) + ' net (' + Math.round(yr.net / yr.cap * 100) + ' % de ' + usd(yr.cap) + (yr.readable ? ', marge Expansion déduite' : ', marge Expansion non lisible') + ').';
  notifyAdmin('IA gratuite : point du mois', body);
  return body;
}
function freeCheck(key, now, estimate) {
  const mc = freeMonthCost(now);
  if (mc.cost >= mc.cutoff - 1e-12) return { ok: false, resumesOn: nextMonthStart(now), message: 'Disponible avec Expansion : l’IA gratuite reprend le ' + dateLabelFr(nextMonthStart(now)) + '.' };
  const st = freeStatus(key, now), est = Number(estimate) > 0 ? Number(estimate) : 0;
  if (st.ok && st.remaining + 1e-9 >= est) return { ok: true };
  return { ok: false, resumesOn: st.resumesOn, period: st.period, message: freeBlockedMessage(st) };
}
// Corps d'appel d'un compte gratuit : modèle fort remplacé par le modèle léger.
// Mêmes règles sur un objet de paramètres (lots Anthropic).
function lightParams(p) {
  if (p && typeof p === 'object' && typeof p.model === 'string' && !/haiku/i.test(p.model)) return { ...p, model: require('./aimodels').FAST };
  return p;
}
// Réserve un coût maximal le temps d'un envoi asynchrone (lot) : deux soumissions simultanées ne passent pas toutes deux. Renvoie la fonction de libération.
function hold(uid, est) { const u = uid || SYSTEM_USER, v = Number(est) > 0 ? Number(est) : 0; reserve(u, v); let done = false; return () => { if (!done) { done = true; release(u, v); } }; }
function lightBody(init) {
  if (!init || typeof init.body !== 'string') return init;
  try {
    const b = JSON.parse(init.body);
    if (b && typeof b.model === 'string' && !/haiku/i.test(b.model)) { b.model = require('./aimodels').FAST; return { ...init, body: JSON.stringify(b) }; }
  } catch (e) { /* corps non JSON : inchangé */ }
  return init;
}

// Sonnet 5.x : temperature/top_p/top_k refusés (400) et réflexion active par défaut (elle consommerait max_tokens) => retirés / réflexion limitée.
function compatSonnet5(init) {
  if (!init || typeof init.body !== 'string') return init;
  try {
    const b = JSON.parse(init.body);
    if (!b || typeof b.model !== 'string' || !/sonnet-5/i.test(b.model)) return init;
    delete b.temperature; delete b.top_p; delete b.top_k;
    if (!b.thinking) { b.thinking = { type: 'between_tools' }; if (!b.output_config) b.output_config = { effort: 'low' }; }
    return { ...init, body: JSON.stringify(b) };
  } catch (e) { return init; }
}
// Remplace fetch(ANTHROPIC_URL, init) : vérifie le budget, appelle l'API, enregistre le coût.
// Bloqué : lève une Error { aiBlocked: true, resumesOn } SANS appeler l'API (les appelants
// l'attrapent déjà comme n'importe quelle panne IA). Renvoie la Response d'origine, intacte.
async function fetchAnthropic(feature, url, init, userId, opts) {
  const uid = userId || currentUser() || SYSTEM_USER;
  const forced = !!(opts && opts.apiKey); // validation d'une clé proposée
  if (!forced && isAbsent(uid)) throw absentError(); // aucun appel réseau en mode Absent
  // Clé API personnelle (« Noèsis utilise mon IA ») : l'appel part avec la clé de l'utilisateur, à ses frais ; aucun budget ni plafond Noèsis, rien au journal de coût.
  const own = forced ? { key: opts.apiKey } : (uid !== SYSTEM_USER ? require('./aikey').getKey(uid) : null);
  if (own) {
    if (own.provider && own.provider !== 'anthropic') { // OpenAI / Google : requête traduite, réponse au format Anthropic (aiproviders.js)
      return require('./aiproviders').call(own.provider, own.key, init && typeof init.body === 'string' ? { ...init, body: aiscrub.scrubBody(init.body) } : init, fetchWithRetry);
    }
    init = compatSonnet5(init);
    const headers = { ...((init && init.headers) || {}), 'x-api-key': own.key };
    return fetchWithRetry(url || ANTHROPIC_URL, { ...init, headers, body: init && typeof init.body === 'string' ? aiscrub.scrubBody(init.body) : (init && init.body) });
  }
  const free = isFreeUser(uid);
  if (free) { init = lightBody(init); const fc = freeCheck(uid, undefined, estimateMaxCost(init && init.body)); if (!fc.ok) throw Object.assign(new Error(fc.message), { aiBlocked: true, freeCap: true, resumesOn: fc.resumesOn, period: fc.period || 'mois' }); }
  init = compatSonnet5(init);
  const est = estimateMaxCost(init && init.body);
  const c = check(uid, undefined, est);
  if (!c.ok) throw Object.assign(new Error(c.message), { aiBlocked: true, resumesOn: c.resumesOn, period: c.period });
  breakerGate(Date.now());
  reserve(uid, est);
  try {
    let res;
    try { res = await fetchWithRetry(url || ANTHROPIC_URL, init && typeof init.body === 'string' ? { ...init, body: aiscrub.scrubBody(init.body) } : init); } // Loi 25 : coordonnées masquées avant envoi
    catch (e) {
      if (free && e && (e.name === 'AbortError' || e.name === 'TimeoutError')) { try { record(uid, JSON.parse(init.body).model, { input_tokens: Math.ceil(String(init.body).length / 4) }, feature + ':abandon'); } catch (e2) { /* ignoré */ } } // requête peut-être traitée : pour un compte gratuit, l'entrée est comptée (limite documentée dans docs/ia/ia-appels.md pour les autres)
      breakerResult(!!e && (e.name === 'TypeError' || /\bECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/.test(String(e.message || '') + String(e.code || ''))), Date.now()); throw e; }
    breakerResult(!!res && (res.status === 529 || (res.status >= 502 && res.status <= 504)), Date.now());
    if (res && (res.status === 401 || res.status === 403)) alertKeyRefused(res.status);
    if (res && res.ok && typeof res.clone === 'function') {
      let counted = false;
      try {
        const body = await res.clone().json();
        if (body && body.usage) { const mdl = body.model || (init && init.body && JSON.parse(init.body).model); record(uid, mdl, body.usage, feature); counted = true; } // record alimente aussi le pool gratuit
      } catch (e) { /* réponse non lisible */ }
      if (!counted) { // réponse 200 sans usage lisible : coût maximal estimé, jamais zéro
        let mdl = null; try { mdl = JSON.parse(init.body).model; } catch (e) { /* corps non JSON */ }
        record(uid, mdl, { input_tokens: Math.round(est / priceFor(mdl).in * 1e6) }, feature + ':estime');
      }
    }
    return res;
  } finally { release(uid, est); }
}

module.exports = { capFreeMonth, capFreeMonthCad, freeMonthCost, freeNetYear, monthlyFreeReminder, freeStatus, freeCheck, isFreeUser, keyFor, splitKey, recordQuality, usageReport, fallbackReport, check, record, status, computeCost, priceFor, weekStart, nextMonthStart, blockedMessage, spentMonth, spentWeek, capMonth, capWeek, capMonthCad, capWeekCad, alertDayCad, estimateMaxCost, lightParams, hold, freeInflight, runAs, currentUser, isAbsent, fetchAnthropic, breakerReset, alertKeyRefused, todayLocal, SYSTEM_USER, alertDayUsd, resetDayAlert };
