// Comptabilité, T12 « Facture à partir du temps » (28 déc. 2026) : préremplit UN BROUILLON de facture avec les heures du chrono d'une période et un taux horaire saisi par l'utilisateur.
// Rien d'automatique : l'utilisateur choisit la période, le taux, VOIT les heures proposées et en coche une partie ; le brouillon n'a ni numéro (pris à l'émission) ni écriture au journal.
// Ce module LIT time_entries (jamais d'écriture dans le Chrono). Heures proposées = entrées DE L'UTILISATEUR propriétaire des livres sur l'activité courante, durée >= 60 s (même seuil que
// l'allocation et le bilan). Regroupement pôle/secteur : time_entries.goalCategory (pôle ou secteur) reste DANS la même activité, et la feuille de temps de l'activité compte toutes ses
// entrées, tous pôles et secteurs confondus ; on prend donc toutes les entrées dont activityId = l'activité courante (aucun regroupement entre activités).
// Table compta_billed_time : un lien (activité, entrée de temps) -> brouillon/facture ; UNIQUE (activityId, timeEntryId) = une heure ne se facture qu'une fois (course : 409). Les liens sont par
// ENTRÉE, pas par ligne : modifier les lignes d'un brouillon laisse les liens. ON DELETE CASCADE vers users, activities et compta_docs : supprimer le brouillon libère ses heures. Pas de clé
// étrangère vers time_entries (supprimer une entrée de temps n'est jamais bloqué ; un lien orphelin est ignoré en lecture). Une facture ANNULÉE libère ses heures (release, appelée par
// cancelInvoice dans la même transaction) ; une note de crédit (T09) ne libère rien. Arrondi : durée en secondes -> centièmes d'heure = round(secondes / 36), appliqué sur le TOTAL de chaque ligne.
const db = require('../db');
const c = require('./compta');
const f = require('./compta-factures');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_billed_time (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  timeEntryId INTEGER NOT NULL,
  docId INTEGER NOT NULL REFERENCES compta_docs(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL,
  UNIQUE (activityId, timeEntryId)
);
CREATE INDEX IF NOT EXISTS idx_compta_billed_time_doc ON compta_billed_time(docId);
`);

const fail = c.fail;
const MAX_DAYS = 366, MAX_IDS = 2000;
const dayMs = (iso) => Date.parse(iso + 'T12:00:00Z');
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const dateShort = (iso) => Number(iso.slice(8)) + ' ' + MOIS[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(0, 4);
const cents = (sec) => Math.round(sec / 36); // centièmes d'heure

function checkRange(from, to) {
  if (!c.isDate(from) || !c.isDate(to)) fail(400, 'Période invalide.');
  if (to < from) fail(400, 'La fin de la période ne peut pas précéder le début.');
  if ((dayMs(to) - dayMs(from)) / 86400000 + 1 > MAX_DAYS) fail(400, 'La période ne peut pas dépasser 366 jours.');
}
const free = 'NOT EXISTS (SELECT 1 FROM compta_billed_time b WHERE b.timeEntryId = e.id)';

// Heures proposables : entrées de l'utilisateur sur l'activité, dans [from, to], pas déjà liées à un brouillon ou une facture non annulée.
function list(userId, aid, from, to) {
  checkRange(from, to);
  const items = db.prepare(`SELECT e.id, e.isoDate AS date, e.durationSeconds AS seconds, COALESCE(e.note, '') AS note FROM time_entries e
    WHERE e.userId = ? AND e.activityId = ? AND e.isoDate BETWEEN ? AND ? AND e.durationSeconds >= 60 AND ${free} ORDER BY e.isoDate, e.startTime, e.id`).all(userId, aid, from, to);
  return { from, to, items, totalSeconds: items.reduce((s, i) => s + i.seconds, 0) };
}

// b : { clientId, from, to, rate, timeEntryIds, taxMode, groupBy, date, dueDate } déjà validé par la route. Retourne le brouillon (docView).
function createDraft(userId, aid, b) {
  checkRange(b.from, b.to);
  return c.tx(() => {
    const act = db.prepare('SELECT name FROM activities WHERE id = ?').get(aid), name = String((act && act.name) || 'Activité').slice(0, 100);
    const sel = db.prepare('SELECT id, isoDate, durationSeconds FROM time_entries WHERE id = ? AND userId = ? AND activityId = ? AND durationSeconds >= 60');
    const rows = b.timeEntryIds.map((id) => sel.get(id, userId, aid));
    if (rows.some((r) => !r)) fail(404, 'Heures introuvables.');
    if (rows.some((r) => r.isoDate < b.from || r.isoDate > b.to)) fail(400, 'Ces heures sont hors de la période.');
    const taken = db.prepare('SELECT 1 FROM compta_billed_time WHERE timeEntryId = ?');
    if (rows.some((r) => taken.get(r.id))) fail(409, 'Ces heures sont déjà facturées.', 'heures_deja_facturees');
    rows.sort((x, y) => (x.isoDate < y.isoDate ? -1 : x.isoDate > y.isoDate ? 1 : x.id - y.id));
    const line = (label, sec) => ({ description: name + ' — heures ' + label, qtyMilli: cents(sec) * 10, unitCents: b.rate });
    let lines;
    if (b.groupBy === 'tout') lines = [line('du ' + dateShort(b.from) + ' au ' + dateShort(b.to), rows.reduce((s, r) => s + r.durationSeconds, 0))];
    else {
      const byDay = new Map(); rows.forEach((r) => byDay.set(r.isoDate, (byDay.get(r.isoDate) || 0) + r.durationSeconds));
      if (byDay.size > f.MAX_LINES) fail(400, 'Trop de jours pour une ligne par jour : regroupez en un total ou réduisez la période.');
      lines = [...byDay].map(([d, sec]) => line('du ' + dateShort(d), sec));
    }
    if (lines.some((l) => l.qtyMilli <= 0)) fail(400, 'Les heures choisies sont trop courtes pour être facturées.');
    const doc = f.insertDoc(userId, aid, 'inv', { clientId: b.clientId, date: b.date, dueDate: b.dueDate, taxMode: b.taxMode, notes: '', lines });
    const ins = db.prepare('INSERT INTO compta_billed_time (userId, activityId, timeEntryId, docId, createdAt) VALUES (?, ?, ?, ?, ?)'), now = new Date().toISOString();
    try { rows.forEach((r) => ins.run(userId, aid, r.id, doc.id, now)); } catch (e) { if (/UNIQUE/i.test(String(e.message))) fail(409, 'Ces heures sont déjà facturées.', 'heures_deja_facturees'); throw e; }
    return doc;
  });
}

// Annulation d'une facture émise : ses heures redeviennent proposables (appelée dans la transaction de cancelInvoice).
function release(docId) { db.prepare('DELETE FROM compta_billed_time WHERE docId = ?').run(docId); }

module.exports = { list, createDraft, release, MAX_IDS };
