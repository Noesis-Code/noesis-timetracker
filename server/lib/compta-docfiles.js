// Comptabilité, T15 « Pièce jointe aux factures et soumissions » : UN fichier par document (table compta_doc_files, docId UNIQUE), mêmes contrôles que les justificatifs
// (parseReceipt de compta.js : types, 5 Mo, en-tête magique ; mêmes en-têtes de lecture sûrs : sendReceipt de routes/compta.js). Contenu jamais journalisé ni envoyé à un tiers ;
// jamais joint au courriel (fournisseur simulé) ni à la page imprimable (PDF) du document. ON DELETE CASCADE vers users, activities et compta_docs (brouillon supprimé = fichier supprimé).
// Règles par état : soumission « envoyée » ou facture en brouillon : ajout, remplacement et retrait libres ; facture émise (payée, en retard…) : ajout toujours, remplacement et retrait
// tant que le mois de la DATE du document n'est pas verrouillé ; facture annulée, soumission acceptée / refusée / expirée : lecture seule (409). La transformation d'une soumission
// en facture NE copie PAS le fichier. Sans pièce jointe, aucune sortie ne change (le champ `attachment` des vues de documents n'existe que s'il y a un fichier).
const db = require('../db');
const c = require('./compta');
const f = require('./compta-factures');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_doc_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  docId INTEGER NOT NULL UNIQUE REFERENCES compta_docs(id) ON DELETE CASCADE,
  fileName TEXT NOT NULL,
  mimeType TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  createdAt TEXT NOT NULL
);
`);

const fail = c.fail;
const meta = (userId, aid, docId) => db.prepare('SELECT fileName, mimeType, size FROM compta_doc_files WHERE docId = ? AND userId = ? AND activityId = ?').get(docId, userId, aid) || null;
f.setAttachHook((d) => meta(d.userId, d.activityId, d.id)); // docView ajoute `attachment` seulement s'il y a un fichier

function loadAny(userId, aid, id) { // un document (facture ou soumission) par son id, uniquement dans la comptabilité (compte, activité) demandée
  return db.prepare('SELECT * FROM compta_docs WHERE id = ? AND userId = ? AND activityId = ?').get(id, userId, aid) || fail(404, 'Document introuvable.');
}
// État des droits : { add, change, reason } ; reason : null | 'lecture_seule' | 'mois_verrouille'.
function rights(d) {
  const v = f.docView(d);
  if (d.kind === 'quo') return v.status === 'envoyee' ? { add: true, change: true, reason: null } : { add: false, change: false, reason: 'lecture_seule' };
  if (d.status === 'annulee') return { add: false, change: false, reason: 'lecture_seule' };
  if (d.status === 'brouillon') return { add: true, change: true, reason: null };
  return c.isLocked(d.userId, d.activityId, d.date.slice(0, 7)) ? { add: true, change: false, reason: 'mois_verrouille' } : { add: true, change: true, reason: null };
}
const READONLY = 'Ce document est en lecture seule : sa pièce jointe ne change plus.', LOCKED = 'Ce mois est verrouillé : vous pouvez seulement ajouter un fichier.';
function need(r, replacing) {
  if (!r.add) fail(409, READONLY, 'document_lecture_seule');
  if (replacing && !r.change) fail(409, LOCKED, 'mois_verrouille');
}

function info(userId, aid, id) {
  const d = loadAny(userId, aid, id), r = rights(d);
  return { attachment: meta(userId, aid, id), canAdd: r.add, canChange: r.change, reason: r.reason };
}
function get(userId, aid, id) {
  loadAny(userId, aid, id);
  const r = db.prepare('SELECT fileName, mimeType, size, data FROM compta_doc_files WHERE docId = ? AND userId = ? AND activityId = ?').get(id, userId, aid);
  if (!r) fail(404, 'Aucune pièce jointe pour ce document.');
  return r;
}
// Ajout OU remplacement (le 2e envoi remplace : un seul fichier par document). Validation (parseReceipt) avant toute écriture.
function put(userId, aid, id, body) {
  const file = c.parseReceipt(body);
  return c.tx(() => {
    const d = loadAny(userId, aid, id), had = meta(userId, aid, id), r = rights(d);
    need(r, !!had);
    const now = new Date().toISOString();
    if (had) db.prepare('UPDATE compta_doc_files SET fileName = ?, mimeType = ?, size = ?, data = ?, createdAt = ? WHERE docId = ?').run(file.fileName, file.mimeType, file.data.length, file.data, now, id);
    else db.prepare('INSERT INTO compta_doc_files (userId, activityId, docId, fileName, mimeType, size, data, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(userId, aid, id, file.fileName, file.mimeType, file.data.length, file.data, now);
    return info(userId, aid, id);
  });
}
function remove(userId, aid, id) {
  return c.tx(() => {
    const d = loadAny(userId, aid, id);
    if (!meta(userId, aid, id)) fail(404, 'Aucune pièce jointe pour ce document.');
    need(rights(d), true);
    db.prepare('DELETE FROM compta_doc_files WHERE docId = ?').run(id);
    return info(userId, aid, id);
  });
}
// Dossier de fin d'année (T13) : pièces jointes des documents datés de l'année (nom, document lié, taille), sans contenu.
function yearIndex(userId, aid, year) {
  return db.prepare(`SELECT p.docId AS docId, p.fileName AS fileName, p.size AS size, d.number AS number, d.kind AS kind, d.date AS date FROM compta_doc_files p JOIN compta_docs d ON d.id = p.docId
    WHERE p.userId = ? AND p.activityId = ? AND d.userId = ? AND d.activityId = ? AND d.date >= ? AND d.date <= ? ORDER BY d.date, p.id`).all(userId, aid, userId, aid, year + '-01-01', year + '-12-31');
}

module.exports = { info, get, put, remove, yearIndex };
