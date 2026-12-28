// Comptabilité, T13 (28 déc. 2026) : clôture d'exercice et dossier de fin d'année. Exercice = ANNÉE CIVILE. Traitement à valider par un comptable.
// Clôture de l'année Y : UNE écriture équilibrée de type « clo » (source « cloture »), datée du 31 déc. Y, solde chaque compte de produits (4xxx) et de charges (5xxx, 6xxx) CUMULÉ SUR Y SEULEMENT et reporte
// le résultat net à 3200 « Bénéfices non répartis » (crédit = bénéfice, débit = perte) ; puis verrouille les 12 mois de Y (setLock : historique compta_lock_log). Journal immuable : rien n'est modifié ni supprimé.
// RÉOUVERTURE : écriture inverse (type « clo », source « annulation », datée aussi du 31 déc. Y : l'inverse porte la date de l'original, comme toute annulation d'un mois déverrouillé), mois de Y déverrouillés, statut « rouverte ».
// Les écritures « clo » sont exclues de tous les chiffres PÉRIODIQUES (compta.balances, budget, mesures) et incluses dans le bilan cumulé (balanceSheet) : résultats de Y inchangés, soldes d'ouverture de Y+1 = bilan au 31 déc. Y.
// Ordre obligatoire : on clôture les années dans l'ordre (409 annee_precedente_ouverte) et on les rouvre dans l'ordre inverse (409 annee_posterieure_close). Une année dont les produits et charges sont nuls n'a rien à clôturer.
// L'année en cours (ou future) ne se clôture pas : un mois ne se verrouille qu'une fois terminé. Lever à la main le verrou d'un mois clos ne rouvre PAS l'exercice (route des verrous inchangée).
const db = require('../db');
const c = require('./compta');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_closings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  entryId INTEGER NOT NULL,
  result INTEGER NOT NULL,
  closedAt TEXT NOT NULL,
  reopenedAt TEXT,
  reopenEntryId INTEGER,
  status TEXT NOT NULL CHECK (status IN ('cloturee', 'rouverte'))
);
CREATE INDEX IF NOT EXISTS idx_compta_closings_user ON compta_closings(userId, activityId, year);
CREATE UNIQUE INDEX IF NOT EXISTS idx_compta_closings_actif ON compta_closings(activityId, year) WHERE status = 'cloturee';
`);

const fail = c.fail;
const yearOk = (y) => Number.isInteger(y) && y >= 2000 && y <= 2100;
const yearRange = (y) => ({ gran: 'year', from: y + '-01-01', to: y + '-12-31', n: null });
const MONTHS = (y) => Array.from({ length: 12 }, (_, i) => y + '-' + String(i + 1).padStart(2, '0'));
const checkYear = (y) => { if (!yearOk(y)) fail(400, 'Année invalide (de 2000 à 2100).'); };

const activeOf = (userId, aid, year) => db.prepare("SELECT * FROM compta_closings WHERE userId = ? AND activityId = ? AND year = ? AND status = 'cloturee'").get(userId, aid, year);

// Lignes de l'écriture de clôture de l'année (produits et charges de l'année, hors écritures « clo ») et résultat net en cents.
function closingLines(userId, aid, year) {
  const m = c.balances(userId, aid, yearRange(year)), lines = [];
  let result = 0;
  Object.keys(m).sort().forEach((a) => {
    if (a[0] === '4') { const n = c.net(m, a, 'c'); result += n; if (n > 0) lines.push({ account: a, debit: n, credit: 0 }); else if (n < 0) lines.push({ account: a, debit: 0, credit: -n }); }
    else if (a[0] === '5' || a[0] === '6') { const n = c.net(m, a, 'd'); result -= n; if (n > 0) lines.push({ account: a, debit: 0, credit: n }); else if (n < 0) lines.push({ account: a, debit: -n, credit: 0 }); }
  });
  return { lines, result };
}

// Années ayant des écritures (hors écritures de clôture) : { year, entries }.
function yearsWithEntries(userId, aid) {
  return db.prepare("SELECT CAST(substr(date, 1, 4) AS INTEGER) AS y, COUNT(*) AS n FROM compta_entries WHERE userId = ? AND activityId = ? AND type <> 'clo' GROUP BY y ORDER BY y").all(userId, aid).map((r) => ({ year: r.y, entries: r.n }));
}
const currentYear = () => Number(c.today().slice(0, 4));

function view(r) { return { id: r.id, year: r.year, result: r.result, status: r.status, closedAt: r.closedAt, reopenedAt: r.reopenedAt || null, entryId: r.entryId }; }

// État des clôtures par année : les années avec écritures (et celles déjà closes), dans l'ordre. closable / reopenable indiquent ce que l'ordre des clôtures permet aujourd'hui.
function state(userId, aid) {
  const set = new Map();
  yearsWithEntries(userId, aid).forEach((y) => set.set(y.year, y.entries));
  const closed = db.prepare("SELECT * FROM compta_closings WHERE userId = ? AND activityId = ? AND status = 'cloturee'").all(userId, aid), byYear = new Map(closed.map((r) => [r.year, r]));
  closed.forEach((r) => { if (!set.has(r.year)) set.set(r.year, 0); });
  const years = [...set.keys()].sort((a, b) => a - b), cy = currentYear(), maxClosed = closed.reduce((m, r) => Math.max(m, r.year), 0);
  return {
    currentYear: cy,
    years: years.map((y) => {
      const cl = byYear.get(y), cur = closingLines(userId, aid, y);
      const prevOpen = years.some((p) => p < y && !byYear.has(p) && closingLines(userId, aid, p).lines.length > 0);
      return { year: y, entries: set.get(y), result: cl ? cl.result : cur.result, status: cl ? 'cloturee' : 'ouverte', closedAt: cl ? cl.closedAt : null, closingId: cl ? cl.id : null,
        pnl: cur.lines.length > 0, closable: !cl && y < cy && cur.lines.length > 0 && !prevOpen, reopenable: !!cl && maxClosed === y };
    }),
  };
}

function close(userId, aid, year) {
  checkYear(year);
  if (year >= currentYear()) fail(409, 'Une année se clôture une fois terminée : les mois en cours ne se verrouillent pas.', 'annee_en_cours');
  return c.tx(() => {
    if (activeOf(userId, aid, year)) fail(409, 'Cette année est déjà clôturée.', 'deja_cloturee');
    for (const y of yearsWithEntries(userId, aid)) {
      if (y.year < year && !activeOf(userId, aid, y.year) && closingLines(userId, aid, y.year).lines.length > 0) fail(409, 'Clôturez d’abord l’année ' + y.year + ' : les exercices se clôturent dans l’ordre.', 'annee_precedente_ouverte');
    }
    const { lines, result } = closingLines(userId, aid, year);
    if (!lines.length) fail(409, 'Rien à clôturer : aucun produit ni charge en ' + year + '.', 'rien_a_cloturer');
    lines.push({ account: '3200', debit: result < 0 ? -result : 0, credit: result > 0 ? result : 0 });
    // Insérée AVANT le verrouillage (et sans assertOpen : décembre peut déjà être verrouillé à la main) ; équilibrée en cents entiers par insertEntry.
    const entryId = c.insertEntry(userId, aid, { date: year + '-12-31', label: 'Clôture de l’exercice ' + year, source: 'cloture', type: 'clo' }, lines);
    MONTHS(year).forEach((mo) => c.setLock(userId, aid, mo, true));
    const r = db.prepare("INSERT INTO compta_closings (userId, activityId, year, entryId, result, closedAt, status) VALUES (?, ?, ?, ?, ?, ?, 'cloturee')").run(userId, aid, year, entryId, result, new Date().toISOString());
    return view(db.prepare('SELECT * FROM compta_closings WHERE id = ?').get(Number(r.lastInsertRowid)));
  });
}

function reopen(userId, aid, id) {
  return c.tx(() => {
    const cl = db.prepare('SELECT * FROM compta_closings WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
    if (!cl) fail(404, 'Clôture introuvable.');
    if (cl.status !== 'cloturee') fail(409, 'Cette année est déjà rouverte.', 'deja_rouverte');
    if (db.prepare("SELECT 1 FROM compta_closings WHERE userId = ? AND activityId = ? AND status = 'cloturee' AND year > ?").get(userId, aid, cl.year)) fail(409, 'Rouvrez d’abord l’année postérieure : les exercices se rouvrent dans l’ordre inverse.', 'annee_posterieure_close');
    const e = c.loadEntry(userId, aid, cl.entryId);
    MONTHS(cl.year).forEach((mo) => c.setLock(userId, aid, mo, false));
    const inv = db.prepare('SELECT account, debit, credit FROM compta_lines WHERE entryId = ? ORDER BY id').all(e.id).map((l) => ({ account: l.account, debit: l.credit, credit: l.debit }));
    const rid = c.insertEntry(userId, aid, { date: e.date, label: 'Annulation — ' + e.label, source: 'annulation', type: 'clo', linkId: e.id }, inv);
    db.prepare('UPDATE compta_entries SET revDate = ?, revBy = ?, revEntryId = ? WHERE id = ? AND userId = ? AND activityId = ?').run(c.today(), userId, rid, e.id, userId, aid);
    db.prepare("UPDATE compta_closings SET status = 'rouverte', reopenedAt = ?, reopenEntryId = ? WHERE id = ?").run(new Date().toISOString(), rid, id);
    return view(db.prepare('SELECT * FROM compta_closings WHERE id = ?').get(id));
  });
}

module.exports = { yearOk, yearRange, closingLines, state, close, reopen, activeOf };
