// Trade 2, lot 5 (28 déc. 2026) : ALERTES à seuils FIXÉS PAR L'UTILISATEUR, message neutre. FAITS SEULEMENT (limites AMF) : aucun seuil proposé ni prérempli, aucun conseil,
// aucun jugement ; la notification ne contient QUE le nom du seuil saisi (ou généré à partir des réglages de l'utilisateur), la valeur constatée, le seuil et la date.
// Deux sortes : `allocation` (part d'une catégorie d'un regroupement, en %) et `value` (valeur totale du portefeuille Trade, positions + autres investissements, en cents).
// Désactivées par défaut (interrupteur global `alertsEnabled` de trade2_prefs ET chaque alerte, créée DÉSACTIVÉE). Évaluation : fin d'une synchro réussie (manuelle ou automatique) et
// après une écriture manuelle de position, d'achat ou de prix (crochet de index.js) ; MÊMES fonctions que l'écran (getAllocation, getPortfolio). Une seule notification par franchissement
// (état interne `armed`). Aucune donnée financière dans les journaux. Table personnelle (cascade, export Loi 25, suppression globale). Fiche : docs/trade/trade2-socle.md
const db = require('../../db');
const modules = require('../modules');
const push = require('../push');
const T = require('./index');
require('./experts'); // trade2_prefs
const calc = T.calc;
const { Trade2Error } = T;

db.exec(`
CREATE TABLE IF NOT EXISTS trade2_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  view TEXT,
  category TEXT,
  op TEXT NOT NULL,
  thresholdPct REAL,
  thresholdCents INTEGER,
  label TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  armed INTEGER NOT NULL DEFAULT 1,
  lastTriggeredAt TEXT,
  lastValue REAL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trade2_alerts_user ON trade2_alerts(userId);
`);
const hasCol = (t, c) => db.prepare('PRAGMA table_info(' + t + ')').all().some((r) => r.name === c);
if (!hasCol('trade2_prefs', 'alertsEnabled')) db.exec('ALTER TABLE trade2_prefs ADD COLUMN alertsEnabled INTEGER NOT NULL DEFAULT 0'); // interrupteur global, éteint par défaut

const KINDS = ['allocation', 'value'];
const VIEWS = ['sector', 'account', 'currency', 'country'];
const OPS = ['above', 'below'];
const MAX_ALERTS = 20;
const nowIso = () => new Date().toISOString();
const normOf = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();

// ---- Interrupteur global (trade2_prefs.alertsEnabled) ----
const getEnabled = (userId) => { const r = db.prepare('SELECT alertsEnabled FROM trade2_prefs WHERE userId = ?').get(userId); return !!(r && r.alertsEnabled); };
function setEnabled(userId, on, now) {
  if (typeof on !== 'boolean') throw new Trade2Error(400, 'Valeur invalide.');
  const was = getEnabled(userId);
  db.prepare('INSERT INTO trade2_prefs (userId, compareEnabled, alertsEnabled, updatedAt) VALUES (?, 0, ?, ?) ON CONFLICT(userId) DO UPDATE SET alertsEnabled = excluded.alertsEnabled, updatedAt = excluded.updatedAt')
    .run(userId, on ? 1 : 0, nowIso());
  if (on && !was) snapshot(userId, now); // la situation du moment est retenue sans notification : seul un franchissement ultérieur notifie
  return on;
}

// ---- Validation ----
const reject = (m) => { throw new Trade2Error(400, m); };
const DEF_KEYS = ['kind', 'by', 'category', 'op', 'thresholdPct', 'thresholdCents', 'label'];
function cleanLabel(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (typeof v !== 'string' || s.length < 2 || s.length > 40 || !T.noCtl(v)) reject('Nom invalide (2 à 40 caractères).');
  return s;
}
function cleanDef(d) {
  if (!KINDS.includes(d.kind)) reject('Type d’alerte invalide.');
  if (!OPS.includes(d.op)) reject('Sens invalide : « plus de » ou « moins de ».');
  const out = { kind: d.kind, op: d.op, view: null, category: null, thresholdPct: null, thresholdCents: null, label: cleanLabel(d.label) };
  if (d.kind === 'allocation') {
    if (!VIEWS.includes(d.by)) reject('Regroupement invalide.');
    const raw = typeof d.category === 'string' ? d.category : '', cat = raw.replace(/\s+/g, ' ').trim();
    if (!cat || cat.length > 40 || !T.noCtl(raw)) reject('Catégorie invalide (1 à 40 caractères).');
    const p = d.thresholdPct;
    if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 100 || Math.abs(p * 10 - Math.round(p * 10)) > 1e-9) reject('Seuil invalide : un pourcentage de 0 à 100, avec une décimale au plus.');
    if (d.thresholdCents !== undefined && d.thresholdCents !== null) reject('Seuil en dollars non applicable à une répartition.');
    out.view = d.by; out.category = cat; out.thresholdPct = Math.round(p * 10) / 10;
  } else {
    const c = d.thresholdCents;
    if (!Number.isInteger(c) || c < 0 || c > T.MAX_CENTS) reject('Seuil invalide : un montant entier de cents, de 0 $ à 1 000 000 000 $.');
    if (d.by !== undefined && d.by !== null) reject('Regroupement non applicable à une valeur totale.');
    if (d.category !== undefined && d.category !== null) reject('Catégorie non applicable à une valeur totale.');
    if (d.thresholdPct !== undefined && d.thresholdPct !== null) reject('Seuil en pourcentage non applicable à une valeur totale.');
    out.thresholdCents = c;
  }
  return out;
}
const isObj = (b) => b && typeof b === 'object' && !Array.isArray(b);

// ---- Noms et formats (gabarit FIXE) ----
const NB = '\u00a0';
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const fmtPct = (n, fixed) => (fixed ? n.toFixed(1) : String(n)).replace('.', ',') + NB + '%';
function fmtMoney(cents) {
  const neg = cents < 0, a = Math.abs(cents), d = Math.floor(a / 100), c = a % 100;
  const s = String(d).replace(/\B(?=(\d{3})+(?!\d))/g, NB);
  return (neg ? '-' : '') + s + (c ? ',' + String(c).padStart(2, '0') : '') + NB + '$';
}
function fmtDate(iso) { const [y, m, d] = String(iso).split('-').map(Number); return d + ' ' + MONTHS[m - 1] + ' ' + y; }
function nameOf(a) {
  if (a.label) return a.label;
  const sense = a.op === 'above' ? 'plus de' : 'moins de';
  return a.kind === 'allocation' ? a.category + ' ' + sense + ' ' + fmtPct(a.thresholdPct, false) : 'Valeur totale ' + sense + ' ' + fmtMoney(a.thresholdCents);
}
function valueText(a, v) { return a.kind === 'allocation' ? fmtPct(v, true) : fmtMoney(v); }
// Gabarit unique de la notification : le nom du seuil, la valeur constatée, la date. Rien d'autre.
const bodyOf = (a, v, today) => 'Votre seuil «' + NB + nameOf(a) + NB + '» est atteint : ' + valueText(a, v) + ' (au ' + fmtDate(today) + ').';

const rowOut = (r) => {
  const a = { id: r.id, kind: r.kind, by: r.view || null, category: r.category || null, op: r.op, thresholdPct: r.thresholdPct, thresholdCents: r.thresholdCents, label: r.label || null, enabled: !!r.enabled };
  return Object.assign(a, { name: nameOf(a), lastTriggeredAt: r.lastTriggeredAt || null, lastValue: r.lastTriggeredAt ? r.lastValue : null });
};

// ---- Mesure et condition (mêmes fonctions que l'écran) ----
// Renvoie la valeur constatée (pour `allocation` : le pourcentage tel que renvoyé par getAllocation ; une catégorie absente vaut 0 ; pour `value` : totalCents de getPortfolio),
// ou null si le portefeuille est vide (aucune évaluation). `ctx` met en cache les lectures d'une même passe.
function measure(userId, a, now, ctx) {
  if (a.kind === 'value') {
    const p = ctx.portfolio || (ctx.portfolio = T.getPortfolio(userId, now));
    return p.totalCents > 0 ? p.totalCents : null;
  }
  const al = ctx['a:' + a.view] || (ctx['a:' + a.view] = T.getAllocation(userId, a.view, now));
  if (!al.groups.length || !(al.totalCents > 0)) return null;
  const g = al.groups.find((x) => normOf(x.label) === normOf(a.category));
  return g ? g.pct : 0;
}
const holds = (a, v) => (a.op === 'above' ? v > (a.kind === 'value' ? a.thresholdCents : a.thresholdPct) : v < (a.kind === 'value' ? a.thresholdCents : a.thresholdPct));
const enabledRows = (userId) => db.prepare('SELECT * FROM trade2_alerts WHERE userId = ? AND enabled = 1 ORDER BY id').all(userId);

// Retient l'état courant sans notifier : armée si la condition est fausse, désarmée si elle est déjà vraie (seul un franchissement ultérieur notifie).
function snapshot(userId, now, ids) {
  try {
    const ctx = {};
    for (const a of enabledRows(userId)) {
      if (ids && !ids.includes(a.id)) continue;
      const v = measure(userId, a, now, ctx);
      db.prepare('UPDATE trade2_alerts SET armed = ? WHERE id = ? AND userId = ?').run(v !== null && holds(a, v) ? 0 : 1, a.id, userId);
    }
  } catch (e) { /* sans effet : l'état sera retenu au prochain passage */ }
}

// Évalue les alertes ACTIVÉES du compte (si l'interrupteur global est allumé) ; renvoie le nombre de notifications envoyées.
function evaluate(userId, now) {
  try {
    if (!getEnabled(userId)) return 0;
    let on = false; try { on = modules.isEnabled(userId, 'trade2'); } catch (e) { on = false; }
    if (!on) return 0;
    const rows = enabledRows(userId);
    if (!rows.length) return 0;
    const ctx = {}, today = calc.todayMontreal(now);
    let sent = 0;
    for (const a of rows) {
      const v = measure(userId, a, now, ctx);
      if (v === null) continue; // répartition vide : aucune évaluation, l'état ne change pas
      if (holds(a, v)) {
        if (!a.armed) continue;
        // Réservation atomique du franchissement (plusieurs instances ou synchros simultanées) : une seule notification.
        if (Number(db.prepare('UPDATE trade2_alerts SET armed = 0, lastTriggeredAt = ?, lastValue = ? WHERE id = ? AND userId = ? AND armed = 1 AND enabled = 1').run(nowIso(), v, a.id, userId).changes) !== 1) continue;
        sent++;
        push.notifyTrade2Alert(userId, { title: 'Trade', body: bodyOf(a, v, today), tag: 'trade2-alert-' + a.id });
      } else if (!a.armed) {
        db.prepare('UPDATE trade2_alerts SET armed = 1 WHERE id = ? AND userId = ?').run(a.id, userId);
      }
    }
    return sent;
  } catch (e) { return 0; } // une alerte ne fait jamais échouer l'action qui l'a déclenchée ; rien n'est journalisé
}
T.onChange((userId, now) => { if (getEnabled(userId)) evaluate(userId, now); }); // écriture manuelle de position, d'achat ou de prix

// ---- Liste et écriture ----
const ownRow = (userId, id) => { const r = db.prepare('SELECT * FROM trade2_alerts WHERE id = ? AND userId = ?').get(id, userId); if (!r) throw new Trade2Error(404, 'Alerte introuvable.'); return r; };
const listAlerts = (userId) => ({ alerts: db.prepare('SELECT * FROM trade2_alerts WHERE userId = ? ORDER BY id').all(userId).map(rowOut), max: MAX_ALERTS });

function createAlert(userId, body) {
  if (!isObj(body)) reject('Alerte invalide.');
  const allowed = DEF_KEYS.concat('enabled');
  if (Object.keys(body).some((k) => !allowed.includes(k))) reject('Champ inconnu.');
  if (body.enabled !== undefined && body.enabled !== false) reject('Une alerte est créée désactivée : activez-la ensuite.');
  const c = cleanDef(body), at = nowIso();
  return T.tx(() => {
    if (db.prepare('SELECT COUNT(*) n FROM trade2_alerts WHERE userId = ?').get(userId).n >= MAX_ALERTS) throw new Trade2Error(409, 'Limite de ' + MAX_ALERTS + ' alertes atteinte.');
    const id = Number(db.prepare('INSERT INTO trade2_alerts (userId, kind, view, category, op, thresholdPct, thresholdCents, label, enabled, armed, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)')
      .run(userId, c.kind, c.view, c.category, c.op, c.thresholdPct, c.thresholdCents, c.label, at, at).lastInsertRowid);
    return rowOut(ownRow(userId, id));
  });
}
function updateAlert(userId, id, body, now) {
  const cur = ownRow(userId, id);
  if (!isObj(body)) reject('Alerte invalide.');
  const allowed = DEF_KEYS.concat('enabled');
  const keys = Object.keys(body);
  if (!keys.length || keys.some((k) => !allowed.includes(k))) reject('Champ inconnu ou aucune modification.');
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') reject('Valeur invalide.');
  const hasDef = keys.some((k) => DEF_KEYS.includes(k));
  let c = null;
  if (hasDef) {
    const kind = body.kind === undefined ? cur.kind : body.kind;
    // Même type : on part des valeurs actuelles ; type changé : on repart de zéro (aucune valeur d'un autre type n'est reprise).
    const base = kind === cur.kind ? { kind, by: cur.view, category: cur.category, op: cur.op, thresholdPct: cur.thresholdPct, thresholdCents: cur.thresholdCents, label: cur.label } : { kind, op: cur.op };
    const merged = Object.assign({}, base); DEF_KEYS.forEach((k) => { if (body[k] !== undefined) merged[k] = body[k]; });
    c = cleanDef(merged);
  }
  const enabled = body.enabled === undefined ? !!cur.enabled : body.enabled;
  const at = nowIso();
  if (c) {
    db.prepare('UPDATE trade2_alerts SET kind = ?, view = ?, category = ?, op = ?, thresholdPct = ?, thresholdCents = ?, label = ?, enabled = ?, armed = 1, lastTriggeredAt = NULL, lastValue = NULL, updatedAt = ? WHERE id = ? AND userId = ?')
      .run(c.kind, c.view, c.category, c.op, c.thresholdPct, c.thresholdCents, c.label, enabled ? 1 : 0, at, id, userId);
  } else {
    db.prepare('UPDATE trade2_alerts SET enabled = ?, armed = 1, updatedAt = ? WHERE id = ? AND userId = ?').run(enabled ? 1 : 0, at, id, userId);
  }
  if (enabled && (c || !cur.enabled)) snapshot(userId, now, [id]); // activée ou modifiée : la situation du moment est retenue sans notification
  return rowOut(ownRow(userId, id));
}
function removeAlert(userId, id) { ownRow(userId, id); db.prepare('DELETE FROM trade2_alerts WHERE id = ? AND userId = ?').run(id, userId); return { ok: true }; }

module.exports = { KINDS, VIEWS, OPS, MAX_ALERTS, getEnabled, setEnabled, listAlerts, createAlert, updateAlert, removeAlert, evaluate, bodyOf, nameOf, fmtMoney, fmtPct, fmtDate };
