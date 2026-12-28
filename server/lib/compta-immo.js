// Comptabilité, T16 (28 déc. 2026) : registre des immobilisations et amortissement LINÉAIRE MENSUEL passé en écritures. Aucun taux ni barème fiscal (DPA, CCA) : la durée de vie (en mois) et la valeur résiduelle sont
// saisies par l'utilisateur ; le traitement est à valider par un comptable.
// Acquisition : le bien s'achète par une saisie d'ACHAT de catégorie « 1500 Immobilisations » (D 1500 + taxes récupérables / C 2100, mécanisme existant). Le registre peut LIER un bien à cette saisie (entryId, facultatif) ou enregistrer
// un bien sans lien (soldes de départ, bien acquis avant l'utilisation de l'application). Un bien sorti ou vendu se règle par une écriture manuelle (T03) : AUCUNE écriture de cession ou de radiation n'est faite ici.
// Calcul (cents entiers, aucune dérive) : dotation mensuelle = floor((coût − résiduel) / durée) ; le DERNIER mois prend le solde restant, donc le total amorti = coût − résiduel exactement. Le premier mois d'amortissement est le MOIS
// COMPLET de la date d'acquisition (règle simple) ; le dernier = ce mois + durée − 1. Coût − résiduel ≥ durée (au moins 1 cent par mois).
// Passation EXPLICITE, un mois par appel : une écriture « amo » (source « saisie », donc annulable par écriture inverse) PAR BIEN, D 6900 Dotation / C 1590 Amortissement cumulé, datée du dernier jour du mois. Tout ou rien (un mois
// verrouillé refuse tout) ; idempotent (UNIQUE (bien, mois)) ; jamais au-delà du mois courant. Annuler une dotation libère son mois (compta.cancel appelle onCancel). Journal immuable : rien n'est modifié ni supprimé.
const db = require('../db');
const c = require('./compta');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  acquiredOn TEXT NOT NULL,
  cost INTEGER NOT NULL,
  residual INTEGER NOT NULL,
  lifeMonths INTEGER NOT NULL,
  entryId INTEGER,
  status TEXT NOT NULL CHECK (status IN ('actif', 'sorti')),
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_assets_user ON compta_assets(userId, activityId);
CREATE TABLE IF NOT EXISTS compta_depreciation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assetId INTEGER NOT NULL REFERENCES compta_assets(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  amount INTEGER NOT NULL,
  entryId INTEGER NOT NULL,
  UNIQUE (assetId, month)
);
CREATE INDEX IF NOT EXISTS idx_compta_depreciation_entry ON compta_depreciation(entryId);
`);

const fail = c.fail;
const MAX_ASSETS = 200;
const idx = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monthOf = (i) => Math.floor(i / 12) + '-' + String((i % 12) + 1).padStart(2, '0');
const lastDay = (m) => m + '-' + String(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0');
const label = (v) => (typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 80 && !/[\u0000-\u001f\u007f<>]/.test(v) ? v.trim() : null);
const isInt = (v, lo, hi) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

// Dotation d'un mois (cents) : 0 hors de la période d'amortissement.
function amountFor(a, month) {
  const i = idx(month) - idx(a.acquiredOn.slice(0, 7));
  if (i < 0 || i >= a.lifeMonths) return 0;
  const base = a.cost - a.residual, monthly = Math.floor(base / a.lifeMonths);
  return i === a.lifeMonths - 1 ? base - monthly * (a.lifeMonths - 1) : monthly;
}
const doneMonths = (assetId) => new Set(db.prepare('SELECT month FROM compta_depreciation WHERE assetId = ?').all(assetId).map((r) => r.month));
// Mois passables d'un bien (période d'amortissement, jusqu'au mois courant, sans dotation), dans l'ordre ; vide si le bien est sorti.
function dueMonths(a, upTo) {
  if (a.status !== 'actif') return [];
  const done = doneMonths(a.id), first = idx(a.acquiredOn.slice(0, 7)), last = Math.min(first + a.lifeMonths - 1, idx(upTo)), out = [];
  for (let i = first; i <= last; i++) { const m = monthOf(i); if (!done.has(m)) out.push(m); }
  return out;
}

function view(a, upTo) {
  const amortized = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s, COUNT(*) AS n FROM compta_depreciation WHERE assetId = ?').get(a.id);
  const due = dueMonths(a, upTo);
  return { id: a.id, name: a.name, acquiredOn: a.acquiredOn, cost: a.cost, residual: a.residual, lifeMonths: a.lifeMonths, entryId: a.entryId || null, status: a.status,
    amortized: amortized.s, net: a.cost - amortized.s, monthsDone: amortized.n, monthsLeft: a.lifeMonths - amortized.n, nextMonth: due[0] || null, started: amortized.n > 0 };
}
const load = (userId, aid, id) => {
  const a = db.prepare('SELECT * FROM compta_assets WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
  if (!a) fail(404, 'Bien introuvable.');
  return a;
};

// Garde-fou : coût des biens du registre (TOUS, sortis compris : sortir ne passe aucune écriture, le coût reste en 1500 tant qu'une cession n'est pas passée par écriture manuelle) contre le solde du compte 1500 au journal (annulations et clôtures comprises).
// gap = registerCost − ledgerCost ; ≠ 0 = un bien sans coût au journal (ou achat lié annulé) : la valeur nette du bilan est fausse. Information seulement : la passation n'est jamais bloquée.
function gapOf(userId, aid) {
  const ledgerCost = c.net(c.balances(userId, aid, { from: '0000-01-01', to: '9999-12-31' }, true), '1500', 'd');
  const registerCost = db.prepare('SELECT COALESCE(SUM(cost), 0) AS s FROM compta_assets WHERE userId = ? AND activityId = ?').get(userId, aid).s;
  return { ledgerCost, registerCost, gap: registerCost - ledgerCost };
}

// Registre : biens (actifs d'abord), totaux, prochain mois à passer (le plus ancien mois non passé de l'ensemble des biens actifs, jusqu'au mois courant), mois courant.
function list(userId, aid) {
  const upTo = c.today().slice(0, 7);
  const assets = db.prepare('SELECT * FROM compta_assets WHERE userId = ? AND activityId = ? ORDER BY (status = ?) DESC, acquiredOn, id').all(userId, aid, 'actif').map((a) => view(a, upTo));
  const next = assets.map((a) => a.nextMonth).filter(Boolean).sort()[0] || null;
  return Object.assign(gapOf(userId, aid), { assets, currentMonth: upTo, nextMonth: next, totals: { cost: assets.reduce((s, a) => s + a.cost, 0), amortized: assets.reduce((s, a) => s + a.amortized, 0), net: assets.reduce((s, a) => s + a.net, 0) } });
}

// body : { name, acquiredOn, cost (cents > 0), residual (cents ≥ 0, < cost), lifeMonths (entier 1 à 600), entryId? (achat de catégorie 1500 de cette activité) }.
function add(userId, aid, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some((k) => !['activityId', 'name', 'acquiredOn', 'cost', 'residual', 'lifeMonths', 'entryId'].includes(k))) fail(400, 'Champ inconnu.');
  const name = label(b.name);
  if (!name) fail(400, 'Le nom doit compter de 1 à 80 caractères, sans caractère de contrôle ni < >.');
  if (!c.isDate(b.acquiredOn)) fail(400, 'Date d’acquisition invalide.');
  if (!isInt(b.cost, 1, c.MAX_CENTS)) fail(400, 'Le coût doit être supérieur à 0.');
  const residual = b.residual === undefined ? 0 : b.residual;
  if (!isInt(residual, 0, c.MAX_CENTS) || residual >= b.cost) fail(400, 'La valeur résiduelle doit être inférieure au coût.');
  if (!isInt(b.lifeMonths, 1, 600)) fail(400, 'La durée de vie doit être un nombre entier de mois, de 1 à 600.');
  if (b.cost - residual < b.lifeMonths) fail(400, 'La durée est trop longue pour ce montant : la dotation mensuelle serait inférieure à 1 cent.');
  return c.tx(() => {
    if (db.prepare('SELECT COUNT(*) AS n FROM compta_assets WHERE userId = ? AND activityId = ?').get(userId, aid).n >= MAX_ASSETS) fail(409, 'Limite de ' + MAX_ASSETS + ' biens atteinte.', 'limite');
    let entryId = null;
    if (b.entryId !== undefined && b.entryId !== null) {
      if (!isInt(b.entryId, 1, Number.MAX_SAFE_INTEGER)) fail(400, 'Achat lié invalide.');
      const e = db.prepare('SELECT * FROM compta_entries WHERE id = ? AND userId = ? AND activityId = ?').get(b.entryId, userId, aid);
      if (!e || e.source !== 'saisie' || e.type !== 'ach' || e.category !== '1500' || e.revDate) fail(400, 'L’achat lié doit être une saisie d’achat de catégorie 1500 Immobilisations, non annulée.');
      if (db.prepare('SELECT 1 FROM compta_assets WHERE entryId = ?').get(e.id)) fail(409, 'Cet achat est déjà lié à un bien.', 'achat_deja_lie');
      entryId = e.id;
    }
    const r = db.prepare("INSERT INTO compta_assets (userId, activityId, name, acquiredOn, cost, residual, lifeMonths, entryId, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'actif', ?)")
      .run(userId, aid, name, b.acquiredOn, b.cost, residual, b.lifeMonths, entryId, new Date().toISOString());
    return view(load(userId, aid, Number(r.lastInsertRowid)), c.today().slice(0, 7));
  });
}

// Renommer : toujours. Coût, résiduel, durée, date : refusés dès qu'une dotation existe (409 amortissement_commence).
function update(userId, aid, id, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some((k) => !['activityId', 'name', 'acquiredOn', 'cost', 'residual', 'lifeMonths'].includes(k))) fail(400, 'Champ inconnu.');
  const keys = ['name', 'acquiredOn', 'cost', 'residual', 'lifeMonths'].filter((k) => b[k] !== undefined);
  if (!keys.length) fail(400, 'Rien à modifier.');
  return c.tx(() => {
    const a = load(userId, aid, id), n = Object.assign({}, a);
    if (b.name !== undefined) { n.name = label(b.name); if (!n.name) fail(400, 'Le nom doit compter de 1 à 80 caractères, sans caractère de contrôle ni < >.'); }
    if (keys.some((k) => k !== 'name')) {
      if (db.prepare('SELECT 1 FROM compta_depreciation WHERE assetId = ?').get(a.id)) fail(409, 'L’amortissement est commencé : seul le nom peut changer.', 'amortissement_commence');
      if (b.acquiredOn !== undefined) { if (!c.isDate(b.acquiredOn)) fail(400, 'Date d’acquisition invalide.'); n.acquiredOn = b.acquiredOn; }
      if (b.cost !== undefined) { if (!isInt(b.cost, 1, c.MAX_CENTS)) fail(400, 'Le coût doit être supérieur à 0.'); n.cost = b.cost; }
      if (b.residual !== undefined) { if (!isInt(b.residual, 0, c.MAX_CENTS)) fail(400, 'La valeur résiduelle doit être inférieure au coût.'); n.residual = b.residual; }
      if (b.lifeMonths !== undefined) { if (!isInt(b.lifeMonths, 1, 600)) fail(400, 'La durée de vie doit être un nombre entier de mois, de 1 à 600.'); n.lifeMonths = b.lifeMonths; }
      if (n.residual >= n.cost) fail(400, 'La valeur résiduelle doit être inférieure au coût.');
      if (n.cost - n.residual < n.lifeMonths) fail(400, 'La durée est trop longue pour ce montant : la dotation mensuelle serait inférieure à 1 cent.');
    }
    db.prepare('UPDATE compta_assets SET name = ?, acquiredOn = ?, cost = ?, residual = ?, lifeMonths = ? WHERE id = ? AND userId = ? AND activityId = ?').run(n.name, n.acquiredOn, n.cost, n.residual, n.lifeMonths, a.id, userId, aid);
    return view(load(userId, aid, id), c.today().slice(0, 7));
  });
}

// Sortir un bien : plus aucune dotation future. Aucune écriture (cession, vente, radiation : écriture manuelle T03).
function dispose(userId, aid, id) {
  return c.tx(() => {
    const a = load(userId, aid, id);
    if (a.status === 'sorti') fail(409, 'Ce bien est déjà sorti.', 'deja_sorti');
    db.prepare("UPDATE compta_assets SET status = 'sorti' WHERE id = ? AND userId = ? AND activityId = ?").run(a.id, userId, aid);
    return view(load(userId, aid, id), c.today().slice(0, 7));
  });
}

// Passation d'un mois : une écriture par bien actif dont ce mois est dans la période et sans dotation. Tout ou rien. Rejouer le même mois ne crée rien.
function post(userId, aid, month) {
  if (!c.isMonth(month)) fail(400, 'Mois invalide (AAAA-MM).');
  if (month > c.today().slice(0, 7)) fail(400, 'On ne passe pas l’amortissement d’un mois à venir.', 'mois_futur');
  return c.tx(() => {
    const date = lastDay(month), made = [];
    const todo = db.prepare("SELECT * FROM compta_assets WHERE userId = ? AND activityId = ? AND status = 'actif' ORDER BY id").all(userId, aid)
      .filter((a) => amountFor(a, month) > 0 && !db.prepare('SELECT 1 FROM compta_depreciation WHERE assetId = ? AND month = ?').get(a.id, month));
    if (todo.length) c.assertOpen(userId, aid, date); // mois verrouillé : rien n'est écrit
    for (const a of todo) {
      const amount = amountFor(a, month);
      const entryId = c.insertEntry(userId, aid, { date, label: 'Amortissement : ' + a.name + ' (' + month + ')', source: 'saisie', type: 'amo' },
        [{ account: '6900', debit: amount, credit: 0 }, { account: '1590', debit: 0, credit: amount }]);
      db.prepare('INSERT INTO compta_depreciation (assetId, month, amount, entryId) VALUES (?, ?, ?, ?)').run(a.id, month, amount, entryId);
      made.push({ assetId: a.id, entryId, amount });
    }
    return { month, gap: gapOf(userId, aid).gap, created: made.length, total: made.reduce((s, x) => s + x.amount, 0), entries: made };
  });
}

// Appelée par compta.cancel (dans sa transaction) : l'écriture d'une dotation est annulée, son mois redevient passable.
function onCancel(entryId) { db.prepare('DELETE FROM compta_depreciation WHERE entryId = ?').run(entryId); }

module.exports = { list, add, update, dispose, post, onCancel, amountFor };
