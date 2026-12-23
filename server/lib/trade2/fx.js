// Trade 2, lot 8a : taux de change USD/CAD de la Banque du Canada (API Valet publique, sans clé). Questrade ne fournit aucun taux.
// Le client HTTP est INJECTABLE (setHttp) : aucun appel réseau en test. Délai d'attente court. Cache en base (trade2_fx, partagée, non personnelle) de 12 h ;
// si la Banque du Canada ne répond pas, repli sur le dernier taux connu (signalé `stale`) ; sans aucun taux : erreur claire (502, `fx_unavailable`).
// Les taux de plusieurs jours s'accumulent au fil des appels (5 dernières observations à chaque fois) : un achat ancien est converti au taux de sa date
// seulement si ce taux est connu (à 7 jours près : jours ouvrables), sinon au taux du jour.
const db = require('../../db');
const calc = require('./calc');
const { Trade2Error } = require('./index'); // crée trade2_fx

const URL_RECENT = 'https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=5';
const CACHE_MS = 12 * 3600e3;
const TIMEOUT_MS = 5000;
const LOOKBACK_DAYS = 7;
const MIN_RATE = 0.3, MAX_RATE = 5; // garde-fou : un taux hors de cette plage est ignoré

let httpOverride = null;
const setHttp = (fn) => { httpOverride = fn; };

// Client de production : adresse limitée à l'API Valet, aucune redirection, délai court.
async function defaultHttp(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.hostname !== 'www.bankofcanada.ca' || !u.pathname.startsWith('/valet/')) throw new Error('adresse non autorisée');
  const res = await globalThis.fetch(url, { method: 'GET', redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  let body = null;
  try { body = await res.json(); } catch (e) { /* corps vide ou non JSON */ }
  return { status: res.status, body };
}
// Délai d'attente aussi pour un client injecté.
function withTimeout(p, ms) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('délai dépassé')), ms); if (t.unref) t.unref(); })]).finally(() => clearTimeout(t));
}

// Valet : { observations: [{ d: '2026-12-22', FXUSDCAD: { v: '1.3712' } }, ...] } -> [{ date, rate }]
function parseObservations(body) {
  const out = [];
  for (const o of (body && Array.isArray(body.observations) ? body.observations : [])) {
    const rate = Number(o && o.FXUSDCAD && o.FXUSDCAD.v);
    if (o && calc.isValidDate(o.d) && Number.isFinite(rate) && rate >= MIN_RATE && rate <= MAX_RATE) out.push({ date: o.d, rate: Math.round(rate * 10000) / 10000 });
  }
  return out;
}
async function fetchRecent() {
  const res = await withTimeout(Promise.resolve((httpOverride || defaultHttp)(URL_RECENT)), TIMEOUT_MS + 500);
  if (!res || res.status !== 200) throw new Error('réponse invalide');
  const obs = parseObservations(res.body);
  if (!obs.length) throw new Error('aucun taux dans la réponse');
  return obs;
}
function store(obs, nowMs) {
  const at = new Date(nowMs).toISOString();
  const up = db.prepare('INSERT INTO trade2_fx (date, rate, fetchedAt) VALUES (?, ?, ?) ON CONFLICT(date) DO UPDATE SET rate = excluded.rate, fetchedAt = excluded.fetchedAt');
  obs.forEach((o) => up.run(o.date, o.rate, at));
}
const latest = () => db.prepare('SELECT date, rate FROM trade2_fx ORDER BY date DESC LIMIT 1').get();
// Taux connu à une date (ou le jour ouvrable précédent, 7 jours au plus) ; null sinon.
function rateOn(date) {
  if (!calc.isValidDate(date)) return null;
  const r = db.prepare('SELECT rate FROM trade2_fx WHERE date <= ? AND date >= ? ORDER BY date DESC LIMIT 1').get(date, calc.addDays(date, -LOOKBACK_DAYS));
  return r ? r.rate : null;
}

// Taux du jour : { rate, date, stale, at(date) }. Cache de 12 h ; sinon appel à la Banque du Canada ; en cas d'échec, dernier taux connu (stale: true).
async function load(nowMs) {
  const t = nowMs === undefined ? Date.now() : nowMs;
  const fresh = db.prepare('SELECT MAX(fetchedAt) f FROM trade2_fx').get().f;
  let failed = false;
  if (!fresh || t - Date.parse(fresh) >= CACHE_MS) {
    try { store(await fetchRecent(), t); } catch (e) { failed = true; }
  }
  const last = latest();
  if (!last) throw new Trade2Error(502, 'Le taux de change USD/CAD est introuvable pour l’instant (Banque du Canada injoignable) : réessayez plus tard.', 'fx_unavailable');
  return { rate: last.rate, date: last.date, stale: failed, at: rateOn };
}

module.exports = { URL_RECENT, CACHE_MS, setHttp, parseObservations, load, rateOn };
