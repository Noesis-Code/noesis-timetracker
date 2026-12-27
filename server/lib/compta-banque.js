// Comptabilité, T06 « Rapprochement bancaire par CSV » (27 déc. 2026) : on importe un relevé (texte CSV lu dans le navigateur puis envoyé à NOTRE serveur : aucune connexion bancaire,
// aucun envoi à un tiers), on PROPOSE des correspondances avec les mouvements du compte 1010 du journal (même montant, date à ± 3 jours), et l'utilisateur valide CHAQUE ligne :
// rapprocher, créer la saisie manquante (mécanismes existants : charge ou achat payé, écriture manuelle), ignorer. Aucune écriture automatique ; le journal reste immuable
// (une ligne rapprochée est seulement LIÉE à une écriture 1010 existante, qui n'est jamais modifiée) ; mois verrouillés respectés (assertOpen, via les mécanismes existants).
// Le texte brut du CSV n'est JAMAIS conservé : seules les lignes normalisées (date, montant en cents signé, libellé) le sont, avec une empreinte qui rend l'import idempotent.
// Table (additif, idempotent, ON DELETE CASCADE vers users et activities : effacée avec le compte ou l'activité, incluse dans l'export du profil). Fiche : docs/fonctionnalites/comptabilite.md
const crypto = require('crypto');
const db = require('../db');
const c = require('./compta');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_bank_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  amount INTEGER NOT NULL,
  label TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'nouvelle',
  entryId INTEGER,
  importedAt TEXT NOT NULL,
  UNIQUE (activityId, fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_compta_bank_lines_user ON compta_bank_lines(userId, activityId, status, date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_compta_bank_lines_entry ON compta_bank_lines(entryId) WHERE entryId IS NOT NULL;
`);

const STATUSES = ['nouvelle', 'rapprochee', 'ignoree'];
const MAX_BYTES = 1048576, MAX_ROWS = 5000, MAX_PER_ACTIVITY = 20000, MAX_INVALID = 200, WINDOW_DAYS = 3, LABEL_MAX = 120;

// ----- Analyse du CSV (pure, testée à part) -----
const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Lignes de champs avec leur numéro de ligne physique (guillemets, « "" », retours à la ligne entre guillemets).
function splitRows(text, delim) {
  const rows = [];
  let row = [], f = '', q = false, line = 1, start = 1, hadAny = false;
  const endField = () => { row.push(f); f = ''; };
  const endRow = () => { endField(); rows.push({ line: start, cells: row }); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else { if (ch === '\n') line++; f += ch; }
      continue;
    }
    if (ch === '"' && f === '') { q = true; hadAny = true; }
    else if (ch === delim) { endField(); hadAny = true; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (hadAny || f !== '' || row.length) endRow();
      line++; start = line; hadAny = false;
    } else { f += ch; hadAny = true; }
  }
  if (hadAny || f !== '' || row.length) endRow();
  return rows;
}
function detectDelim(text) {
  const first = text.split(/\r\n|\r|\n/).find((l) => l.trim()) || '';
  const n = { ';': 0, ',': 0, '\t': 0 };
  let q = false;
  for (const ch of first) { if (ch === '"') q = !q; else if (!q && n[ch] !== undefined) n[ch]++; }
  const best = [';', '\t', ','].sort((a, b) => n[b] - n[a])[0];
  return n[best] > 0 ? best : null;
}

const H_DATE = (h) => /^date( |$)/.test(h) || h === 'transaction date' || h === 'posting date';
const H_LABEL = (h) => ['libelle', 'description', 'details', 'detail', 'memo', 'nom', 'payee', 'label', 'narration', 'transaction'].includes(h) || /^(libelle|description)\b/.test(h);
const H_AMOUNT = (h) => /^(montant|amount)\b/.test(h);
const H_DEBIT = (h) => /^(debit|retrait|retraits|withdrawal|withdrawals|sortie|sorties)\b/.test(h);
const H_CREDIT = (h) => /^(credit|depot|depots|deposit|deposits|entree|entrees)\b/.test(h);

function parseDate(v) {
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  let iso = null;
  if (m) iso = s;
  else if ((m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s))) iso = m[3] + '-' + m[2] + '-' + m[1]; // JJ/MM/AAAA seulement
  return iso && c.isDate(iso) ? iso : null;
}
// Montant en cents (valeur absolue, entier) + drapeau négatif ; { error } si ambigu ou invalide. Virgule ou point décimal, espaces, « $ », signes −, parenthèses.
function parseAmount(v) {
  let s = String(v).replace(/[\s\u00a0\u202f$]/g, '').replace(/[\u2212\u2012\u2013]/g, '-');
  if (!s) return { error: 'montant vide' };
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s[0] === '-') { neg = !neg; s = s.slice(1); } else if (s[0] === '+') s = s.slice(1);
  else if (s.slice(-1) === '-') { neg = !neg; s = s.slice(0, -1); }
  if (!/^[0-9.,]+$/.test(s) || !/^\d/.test(s)) return { error: 'montant illisible' };
  const hasC = s.includes(','), hasD = s.includes('.');
  let dec = '', int = s;
  if (hasC && hasD) {
    const k = Math.max(s.lastIndexOf(','), s.lastIndexOf('.')), sepDec = s[k], sepTh = sepDec === ',' ? '.' : ',';
    int = s.slice(0, k); dec = s.slice(k + 1);
    if (int.includes(sepDec) || !new RegExp('^\\d{1,3}(\\' + sepTh + '\\d{3})*$').test(int)) return { error: 'montant illisible' };
    int = int.split(sepTh).join('');
  } else if (hasC || hasD) {
    const sep = hasC ? ',' : '.', parts = s.split(sep);
    if (parts.length > 2) { // plusieurs séparateurs identiques : milliers (1.234.567 / 1,234,567)
      if (!parts.slice(1).every((p) => /^\d{3}$/.test(p)) || !/^\d{1,3}$/.test(parts[0])) return { error: 'montant illisible' };
      int = parts.join('');
    } else if (/^\d{3}$/.test(parts[1]) && /^\d{1,3}$/.test(parts[0])) return { error: 'montant ambigu (milliers ou décimales ?)' };
    else { int = parts[0]; dec = parts[1]; }
  }
  if (!/^\d+$/.test(int) || !/^\d{0,2}$/.test(dec)) return { error: 'montant illisible' };
  const cents = Number(int) * 100 + Number((dec + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents)) return { error: 'montant trop grand' };
  return { cents, neg };
}

const cleanLabel = (v) => String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX);

// → { rows: [{ line, date, amount, label }], invalid: [{ line, reason }] } ou ComptaError (fichier refusé en entier).
function parseCsv(text) {
  if (typeof text !== 'string' || !text.trim()) c.fail(400, 'Le fichier est vide.');
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) c.fail(413, 'Ce fichier est trop gros (1 Mo au plus).');
  const t = text.replace(/^\uFEFF/, '');
  const delim = detectDelim(t);
  if (!delim) c.fail(400, 'Séparateur non reconnu : le relevé doit être un CSV séparé par des virgules, des points-virgules ou des tabulations.');
  const all = splitRows(t, delim);
  const head = all[0].cells.map(norm);
  const iDate = head.findIndex(H_DATE), iLabel = head.findIndex(H_LABEL), iAmt = head.findIndex(H_AMOUNT), iDeb = head.findIndex(H_DEBIT), iCre = head.findIndex(H_CREDIT);
  if (iDate < 0 || iLabel < 0 || (iAmt < 0 && (iDeb < 0 || iCre < 0))) c.fail(400, 'En-tête non reconnu : la première ligne doit nommer les colonnes Date, Libellé (ou Description) et Montant (ou Débit et Crédit).');
  const data = all.slice(1);
  if (!data.length) c.fail(400, 'Le fichier ne contient aucune ligne de relevé.');
  if (data.length > MAX_ROWS) c.fail(413, 'Ce fichier compte trop de lignes (' + MAX_ROWS + ' au plus).');
  const rows = [], invalid = [];
  for (const r of data) {
    const cells = r.cells;
    if (cells.length === 1 && !cells[0].trim()) continue;
    const bad = (reason) => invalid.push({ line: r.line, reason });
    const need = Math.max(iDate, iLabel, iAmt, iDeb, iCre);
    if (cells.length <= need) { bad('colonnes manquantes'); continue; }
    const date = parseDate(cells[iDate]);
    if (!date) { bad('date invalide (AAAA-MM-JJ ou JJ/MM/AAAA)'); continue; }
    const label = cleanLabel(cells[iLabel]);
    if (!label) { bad('libellé vide'); continue; }
    let amount;
    if (iAmt >= 0) {
      const a = parseAmount(cells[iAmt]);
      if (a.error) { bad(a.error); continue; }
      amount = a.neg ? -a.cents : a.cents;
    } else {
      const d = String(cells[iDeb]).trim() ? parseAmount(cells[iDeb]) : null, k = String(cells[iCre]).trim() ? parseAmount(cells[iCre]) : null;
      if (d && k) { bad('débit et crédit remplis ensemble'); continue; }
      if (!d && !k) { bad('montant vide'); continue; }
      const a = d || k;
      if (a.error) { bad(a.error); continue; }
      amount = d ? -a.cents : a.cents;
    }
    if (amount === 0) { bad('montant nul'); continue; }
    if (Math.abs(amount) > c.MAX_CENTS) { bad('montant trop grand'); continue; }
    rows.push({ line: r.line, date, amount, label });
  }
  return { rows, invalid };
}

// Empreinte : date | montant | libellé normalisé | n° d'occurrence identique DANS LE FICHIER (deux lignes identiques légitimes restent distinctes, un 2e import du même fichier ne recrée rien).
function fingerprints(rows) {
  const seen = new Map();
  return rows.map((r) => {
    const base = r.date + '|' + r.amount + '|' + norm(r.label), n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return crypto.createHash('sha256').update(base + '|' + n).digest('hex');
  });
}

function importCsv(userId, aid, text) {
  const { rows, invalid } = parseCsv(text);
  const fps = fingerprints(rows);
  const have = db.prepare('SELECT COUNT(*) AS n FROM compta_bank_lines WHERE userId = ? AND activityId = ?').get(userId, aid).n;
  if (have + rows.length > MAX_PER_ACTIVITY) c.fail(413, 'Trop de lignes de relevé pour cette activité (' + MAX_PER_ACTIVITY + ' au plus).');
  let added = 0, duplicates = 0;
  c.tx(() => {
    const ins = db.prepare('INSERT OR IGNORE INTO compta_bank_lines (userId, activityId, date, amount, label, fingerprint, status, importedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const now = new Date().toISOString();
    rows.forEach((r, i) => { if (Number(ins.run(userId, aid, r.date, r.amount, r.label, fps[i], 'nouvelle', now).changes) > 0) added++; else duplicates++; });
  });
  return { added, duplicates, invalid: invalid.slice(0, MAX_INVALID), invalidCount: invalid.length };
}

// ----- Propositions -----
// Mouvements du compte 1010 du journal non annulés (ni inverses d'annulation), non nuls, non déjà liés à une ligne : { id, date, label, amount (signé : + entrée, − sortie) }.
function movements(userId, aid) {
  return db.prepare(`SELECT e.id AS id, e.date AS date, e.label AS label, SUM(l.debit) - SUM(l.credit) AS amount
    FROM compta_entries e JOIN compta_lines l ON l.entryId = e.id AND l.account = '1010'
    WHERE e.userId = ? AND e.activityId = ? AND e.revDate IS NULL AND e.source <> 'annulation'
      AND e.id NOT IN (SELECT entryId FROM compta_bank_lines WHERE entryId IS NOT NULL)
    GROUP BY e.id HAVING amount <> 0 ORDER BY e.date, e.id`).all(userId, aid).map((m) => ({ id: m.id, date: m.date, label: m.label, amount: m.amount }));
}
const dayDiff = (a, b) => Math.round(Math.abs(Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);

function listLines(userId, aid, status) {
  const lines = db.prepare('SELECT id, date, amount, label, status, entryId FROM compta_bank_lines WHERE userId = ? AND activityId = ? AND status = ? ORDER BY date, id').all(userId, aid, status);
  const mv = status === 'nouvelle' ? movements(userId, aid) : [];
  return lines.map((l) => {
    const out = { id: l.id, date: l.date, label: l.label, amount: l.amount, status: l.status, entryId: l.entryId, entry: null, candidates: [] };
    if (l.entryId) { const e = db.prepare('SELECT id, date, label FROM compta_entries WHERE id = ? AND userId = ? AND activityId = ?').get(l.entryId, userId, aid); out.entry = e ? { id: e.id, date: e.date, label: e.label } : null; }
    if (status === 'nouvelle') out.candidates = mv.filter((m) => m.amount === l.amount && dayDiff(m.date, l.date) <= WINDOW_DAYS).map((m) => ({ id: m.id, date: m.date, label: m.label, amount: m.amount, gap: dayDiff(m.date, l.date) })).sort((a, b) => a.gap - b.gap || a.id - b.id);
    return out;
  });
}

// ----- Actions par ligne (jamais automatiques) -----
function loadLine(userId, aid, id) {
  const l = db.prepare('SELECT * FROM compta_bank_lines WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
  if (!l) c.fail(404, 'Ligne de relevé introuvable.');
  return l;
}
const setLine = (id, status, entryId) => db.prepare('UPDATE compta_bank_lines SET status = ?, entryId = ? WHERE id = ?').run(status, entryId, id);
const net1010 = (entryId) => { const r = db.prepare("SELECT SUM(debit) - SUM(credit) AS n FROM compta_lines WHERE entryId = ? AND account = '1010'").get(entryId); return r && r.n != null ? r.n : 0; };
const outLine = (userId, aid, id) => { const l = loadLine(userId, aid, id); return { id: l.id, date: l.date, label: l.label, amount: l.amount, status: l.status, entryId: l.entryId }; };

function match(userId, aid, id, entryId) {
  const l = loadLine(userId, aid, id);
  if (l.status !== 'nouvelle') c.fail(409, 'Cette ligne est déjà traitée.');
  const e = c.loadEntry(userId, aid, entryId); // 404 si l'écriture est d'un autre compte ou d'une autre activité
  if (e.revDate || e.source === 'annulation') c.fail(409, 'Cette écriture est annulée.');
  if (db.prepare('SELECT 1 FROM compta_bank_lines WHERE entryId = ?').get(e.id)) c.fail(409, 'Cette écriture est déjà rapprochée d’une autre ligne.');
  if (net1010(e.id) !== l.amount) c.fail(400, 'Le montant de l’écriture au compte Banque ne correspond pas à celui de la ligne.');
  setLine(l.id, 'rapprochee', e.id);
  return outLine(userId, aid, id);
}
function ignore(userId, aid, id) {
  const l = loadLine(userId, aid, id);
  if (l.status !== 'nouvelle') c.fail(409, l.status === 'rapprochee' ? 'Dé-rapprochez d’abord cette ligne.' : 'Cette ligne est déjà ignorée.');
  setLine(l.id, 'ignoree', null);
  return outLine(userId, aid, id);
}
function restore(userId, aid, id) {
  const l = loadLine(userId, aid, id);
  if (l.status !== 'ignoree') c.fail(409, 'Cette ligne n’est pas ignorée.');
  setLine(l.id, 'nouvelle', null);
  return outLine(userId, aid, id);
}
function unmatch(userId, aid, id) {
  const l = loadLine(userId, aid, id);
  if (l.status !== 'rapprochee') c.fail(409, 'Cette ligne n’est pas rapprochée.');
  setLine(l.id, 'nouvelle', null); // l'écriture du journal n'est pas touchée
  return outLine(userId, aid, id);
}

// Montant avant taxes dont le total (taxes comprises, mêmes arrondis que les saisies) égale exactement le montant de la ligne ; null si aucun.
function solveHt(total, mode) {
  if (mode === 'detaxe' || mode === 'exonere') return total;
  const approx = Math.round(total / (mode === 'tps' ? 1.05 : 1.14975));
  for (let k = -3; k <= 3; k++) { const ht = approx + k; if (ht > 0 && c.taxes(ht, mode).total === total) return ht; }
  return null;
}
const cleanText = (v, max) => String(v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// b : { type: 'chg' | 'ach' (sortie seulement) | 'man', supplier?, category?, taxMode? (chg/ach) ; account?, label? (man) }. Date = date du relevé ; la saisie est payée le même jour (écriture D charge/taxes C 1010).
function createFromLine(userId, aid, id, b) {
  const l = loadLine(userId, aid, id);
  if (l.status !== 'nouvelle') c.fail(409, 'Cette ligne est déjà traitée.');
  const total = Math.abs(l.amount);
  let view;
  if (b.type === 'chg' || b.type === 'ach') {
    if (l.amount > 0) c.fail(400, 'Une entrée d’argent se saisit par une écriture manuelle.');
    if (!c.categoriesOf(userId, aid)[b.type].includes(b.category)) c.fail(400, 'Catégorie invalide.');
    if (!c.TAX_MODES.includes(b.taxMode)) c.fail(400, 'Taxes invalides.');
    const supplier = cleanText(b.supplier === undefined ? l.label : b.supplier, 80);
    if (!supplier) c.fail(400, 'Le fournisseur est obligatoire.');
    const ht = solveHt(total, b.taxMode);
    if (ht == null) c.fail(400, 'Ce montant ne correspond à aucun montant avant taxes avec ces taxes : choisissez un autre régime de taxes.');
    c.assertOpen(userId, aid, l.date);
    view = c.createEntry(userId, aid, { type: b.type, date: l.date, supplier, category: b.category, amount: ht, taxMode: b.taxMode, tpsNo: '', tvqNo: '', paid: true, receipt: false, dueDate: null, supplierRef: '' });
    const p = c.activePayment(userId, aid, view.id);
    if (!p || net1010(p.id) !== l.amount) c.fail(500, 'Erreur du serveur.');
    setLine(l.id, 'rapprochee', p.id);
  } else {
    if (typeof b.account !== 'string' || b.account === '1010') c.fail(400, 'Choisissez un compte autre que la Banque.');
    const label = cleanText(b.label === undefined ? l.label : b.label, 80) || 'Relevé bancaire';
    const lines = l.amount > 0 ? [{ account: '1010', debit: total, credit: 0 }, { account: b.account, debit: 0, credit: total }] : [{ account: b.account, debit: total, credit: 0 }, { account: '1010', debit: 0, credit: total }];
    view = c.createManual(userId, aid, { date: l.date, label, lines });
    if (net1010(view.id) !== l.amount) c.fail(500, 'Erreur du serveur.');
    setLine(l.id, 'rapprochee', view.id);
  }
  return { line: outLine(userId, aid, id), entry: view };
}

// ----- Écart -----
// écart = solde du compte 1010 au journal à la date de la dernière ligne importée − somme des lignes importées. Compare les mouvements importés au journal : ne remplace pas un relevé de solde officiel.
function summary(userId, aid) {
  const rows = db.prepare('SELECT status, COUNT(*) AS n, SUM(amount) AS s FROM compta_bank_lines WHERE userId = ? AND activityId = ? GROUP BY status').all(userId, aid);
  const by = {}; STATUSES.forEach((s) => { by[s] = { count: 0, total: 0 }; });
  rows.forEach((r) => { by[r.status] = { count: r.n, total: r.s || 0 }; });
  const ext = db.prepare('SELECT MIN(date) AS first, MAX(date) AS last, COALESCE(SUM(amount), 0) AS s FROM compta_bank_lines WHERE userId = ? AND activityId = ?').get(userId, aid);
  const ledgerAt = (d) => db.prepare(`SELECT COALESCE(SUM(l.debit) - SUM(l.credit), 0) AS n FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId
    WHERE e.userId = ? AND e.activityId = ? AND l.account = '1010' AND (? IS NULL OR e.date <= ?)`).get(userId, aid, d, d).n;
  const has = by.nouvelle.count + by.rapprochee.count + by.ignoree.count > 0;
  const ledger = ledgerAt(ext.last || null);
  return {
    nouvelle: by.nouvelle.count, rapprochee: by.rapprochee.count, ignoree: by.ignoree.count,
    unmatchedTotal: by.nouvelle.total, firstDate: ext.first || null, lastDate: ext.last || null,
    ledger, statement: ext.s, gap: has ? ledger - ext.s : null, balance1010: ledgerAt(null),
  };
}

module.exports = { parseCsv, parseAmount, parseDate, fingerprints, importCsv, listLines, match, ignore, restore, unmatch, createFromLine, summary, STATUSES, MAX_BYTES, MAX_ROWS };
