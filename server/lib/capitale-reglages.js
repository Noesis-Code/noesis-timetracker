// Capitale, lot 5 « Réglages » : réglages PERSONNELS globaux de Capitale (images 25 à 31 de docs/produit/capitale-visuels/).
// La devise reste PAR ACTIVITÉ (capitale_activities.currency, lot 1) ; ce fichier la propage aux quarts et aux paies déjà créés pour que le symbole change partout.
// Rien n'est converti : seul le symbole change (un montant en centimes reste le même nombre). Loi 25 : aucune journalisation, table classée dans test/privacy-tables-test.js, export « capitale ».
const db = require('../db');

const PERIODS = ['week', 'month', 'year'];
const ROUNDINGS = [0, 5, 15]; // minutes ; 0 = aucun
const SHIFT_DEFS = ['punch', 'day'];
const DEFAULTS = { revenueVisible: true, hoursRounding: 0, period: 'week', shiftDef: 'punch', tipsEnabled: true, capitaleActivityId: null, tradeActivityId: null, color: '' };

function err(status, message) { const { CapitaleError } = require('./capitale'); return new CapitaleError(status, message); }

// Couleurs permises pour les anneaux : la palette EXISTANTE des activités (public/theme-palette.js, source unique) ; '' = violet par défaut.
function allowedColors() {
  const p = require('../../public/theme-palette.js');
  return [].concat(p.DARK_PALETTE || [], p.LIGHT_PALETTE || []).map((c) => String(c).toLowerCase());
}

const view = (r) => (r ? {
  revenueVisible: !!r.revenueVisible, hoursRounding: r.hoursRounding, period: r.period, shiftDef: r.shiftDef, tipsEnabled: !!r.tipsEnabled,
  capitaleActivityId: r.capitaleActivityId, tradeActivityId: r.tradeActivityId, color: r.color || '',
} : Object.assign({}, DEFAULTS));

function getPrefs(userId) { return view(db.prepare('SELECT * FROM capitale_prefs WHERE userId = ?').get(userId)); }
// Interrupteur général « Pourboires » : éteint, aucune activité ne demande de pourboire (les réglages par activité sont conservés).
function tipsEnabled(userId) {
  const r = db.prepare('SELECT tipsEnabled FROM capitale_prefs WHERE userId = ?').get(userId);
  return r ? !!r.tipsEnabled : true;
}

function bool(v, name) { if (typeof v !== 'boolean') throw err(400, 'Réglage invalide (' + name + ').'); return v ? 1 : 0; }
function linkOf(userId, v) {
  if (v === null) return null;
  const id = Number(v);
  if (!Number.isInteger(id) || id < 1 || typeof v === 'string') throw err(400, 'Activité invalide.');
  const ok = db.prepare('SELECT 1 FROM activity_members m JOIN activities a ON a.id = m.activityId WHERE m.userId = ? AND m.activityId = ? AND a.active = 1').get(userId, id);
  if (!ok) throw err(404, 'Activité introuvable.');
  return id;
}

function savePrefs(userId, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw err(400, 'Réglages invalides.');
  const prev = db.prepare('SELECT * FROM capitale_prefs WHERE userId = ?').get(userId);
  const n = prev ? Object.assign({}, prev) : { userId, revenueVisible: 1, hoursRounding: 0, period: 'week', shiftDef: 'punch', tipsEnabled: 1, capitaleActivityId: null, tradeActivityId: null, color: '' };
  if (body.revenueVisible !== undefined) n.revenueVisible = bool(body.revenueVisible, 'visibilité du revenu');
  if (body.tipsEnabled !== undefined) n.tipsEnabled = bool(body.tipsEnabled, 'pourboires');
  if (body.hoursRounding !== undefined) { if (!ROUNDINGS.includes(body.hoursRounding)) throw err(400, 'Arrondi des heures invalide.'); n.hoursRounding = body.hoursRounding; }
  if (body.period !== undefined) { if (!PERIODS.includes(body.period)) throw err(400, 'Période invalide.'); n.period = body.period; }
  if (body.shiftDef !== undefined) { if (!SHIFT_DEFS.includes(body.shiftDef)) throw err(400, 'Définition du quart invalide.'); n.shiftDef = body.shiftDef; }
  if (body.capitaleActivityId !== undefined) n.capitaleActivityId = linkOf(userId, body.capitaleActivityId);
  if (body.tradeActivityId !== undefined) n.tradeActivityId = linkOf(userId, body.tradeActivityId);
  if (body.color !== undefined) {
    if (typeof body.color !== 'string' || (body.color !== '' && !allowedColors().includes(body.color.toLowerCase()))) throw err(400, 'Couleur invalide.');
    n.color = body.color.toLowerCase();
  }
  db.prepare(`INSERT INTO capitale_prefs (userId, revenueVisible, hoursRounding, period, shiftDef, tipsEnabled, capitaleActivityId, tradeActivityId, color, updatedAt)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(userId) DO UPDATE SET revenueVisible = excluded.revenueVisible, hoursRounding = excluded.hoursRounding, period = excluded.period, shiftDef = excluded.shiftDef,
                tipsEnabled = excluded.tipsEnabled, capitaleActivityId = excluded.capitaleActivityId, tradeActivityId = excluded.tradeActivityId, color = excluded.color, updatedAt = excluded.updatedAt`)
    .run(userId, n.revenueVisible, n.hoursRounding, n.period, n.shiftDef, n.tipsEnabled, n.capitaleActivityId, n.tradeActivityId, n.color, new Date().toISOString());
  return getPrefs(userId);
}

// Changement de devise d'une activité : le symbole suit PARTOUT (quarts, paies déjà créées), les montants restent tels quels (aucune conversion).
function propagateCurrency(userId, activityId, currency) {
  db.prepare('UPDATE capitale_shifts SET currency = ? WHERE userId = ? AND activityId = ?').run(currency, userId, activityId);
  db.prepare('UPDATE capitale_payouts SET currency = ? WHERE userId = ? AND activityId = ?').run(currency, userId, activityId);
}

module.exports = { PERIODS, ROUNDINGS, SHIFT_DEFS, DEFAULTS, getPrefs, savePrefs, tipsEnabled, propagateCurrency };
