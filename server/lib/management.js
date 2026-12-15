// Module « Management » (maquette v9) : un document JSON par compte entreprise, avec numéro de version (contrôle de concurrence).
// Les données du personnel qu'il contient (Loi 25) vivent dans management_docs : supprimées avec le compte, incluses dans l'export.
// Aucun contenu n'est journalisé.
const db = require('../db');

const MAX_BYTES = 1024 * 1024;

function get(userId) {
  const r = db.prepare('SELECT doc, version FROM management_docs WHERE userId = ?').get(userId);
  if (!r) return { doc: null, version: 0 };
  let doc = null;
  try { doc = JSON.parse(r.doc); } catch (e) { doc = null; }
  return { doc, version: r.version };
}

// Renvoie { ok:true, version } | { ok:false, status, error, version? }.
function put(userId, doc, baseVersion) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, status: 400, error: 'Document invalide.' };
  if (!Number.isInteger(baseVersion) || baseVersion < 0) return { ok: false, status: 400, error: 'Version invalide.' };
  let json;
  try { json = JSON.stringify(doc); } catch (e) { return { ok: false, status: 400, error: 'Document invalide.' }; }
  if (Buffer.byteLength(json, 'utf8') > MAX_BYTES) return { ok: false, status: 400, error: 'Document trop volumineux (1 Mo au plus).' };
  db.exec('BEGIN IMMEDIATE');
  try {
    const cur = db.prepare('SELECT version FROM management_docs WHERE userId = ?').get(userId);
    const curV = cur ? cur.version : 0;
    if (curV !== baseVersion) { db.exec('ROLLBACK'); return { ok: false, status: 409, error: 'Le document a changé ailleurs. Rechargez.', version: curV }; }
    const next = curV + 1, now = new Date().toISOString();
    if (cur) db.prepare('UPDATE management_docs SET doc = ?, version = ?, updatedAt = ? WHERE userId = ?').run(json, next, now, userId);
    else db.prepare('INSERT INTO management_docs (userId, doc, version, updatedAt) VALUES (?, ?, ?, ?)').run(userId, json, next, now);
    db.exec('COMMIT');
    return { ok: true, version: next };
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}

module.exports = { get, put, MAX_BYTES };
