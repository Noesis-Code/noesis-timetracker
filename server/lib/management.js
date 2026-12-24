// Module « Management » (maquette v9) : un document JSON par ACTIVITÉ et par compte entreprise (activity_members.managementOn allumé), avec numéro de version (contrôle de concurrence).
// Les données du personnel qu'il contient (Loi 25) vivent dans management_act_docs : supprimées avec le compte ou l'activité, incluses dans l'export.
// Ancienne table management_docs (un document par compte, avant le 16 déc. 2026) : reprise une seule fois par la première activité qui enregistre, puis la ligne est effacée.
// Aucun contenu n'est journalisé.
const db = require('../db');

const MAX_BYTES = 1024 * 1024;
const MAX_LOG = 500; // entrées du journal conservées : les plus récentes d'abord, les plus anciennes sont purgées

// L'activité existe, la personne en est membre et y a allumé « Management ».
function isOn(userId, activityId) {
  const r = db.prepare('SELECT managementOn FROM activity_members WHERE userId = ? AND activityId = ?').get(userId, activityId);
  return !!r && r.managementOn === 1;
}

function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }

function get(userId, activityId) {
  const r = db.prepare('SELECT doc, version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(userId, activityId);
  if (r) return { doc: parse(r.doc), version: r.version };
  const old = db.prepare('SELECT doc FROM management_docs WHERE userId = ?').get(userId); // reprise de l'ancien document du compte
  return { doc: old ? parse(old.doc) : null, version: 0 };
}

// Renvoie { ok:true, version } | { ok:false, status, error, version? }.
function put(userId, activityId, doc, baseVersion) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, status: 400, error: 'Document invalide.' };
  if (!Number.isInteger(baseVersion) || baseVersion < 0) return { ok: false, status: 400, error: 'Version invalide.' };
  if (Array.isArray(doc.LOG) && doc.LOG.length > MAX_LOG) doc.LOG = doc.LOG.slice(0, MAX_LOG);
  if ('MOD' in doc) delete doc.MOD; // « Modèle de journée type » supprimé (déc. 2026)
  let json;
  try { json = JSON.stringify(doc); } catch (e) { return { ok: false, status: 400, error: 'Document invalide.' }; }
  if (Buffer.byteLength(json, 'utf8') > MAX_BYTES) return { ok: false, status: 400, error: 'Document trop volumineux (1 Mo au plus).' };
  db.exec('BEGIN IMMEDIATE');
  try {
    const cur = db.prepare('SELECT version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(userId, activityId);
    const curV = cur ? cur.version : 0;
    if (curV !== baseVersion) { db.exec('ROLLBACK'); return { ok: false, status: 409, error: 'Le document a changé ailleurs. Rechargez.', version: curV }; }
    const next = curV + 1, now = new Date().toISOString();
    if (cur) db.prepare('UPDATE management_act_docs SET doc = ?, version = ?, updatedAt = ? WHERE userId = ? AND activityId = ?').run(json, next, now, userId, activityId);
    else {
      db.prepare('INSERT INTO management_act_docs (userId, activityId, doc, version, updatedAt) VALUES (?, ?, ?, ?, ?)').run(userId, activityId, json, next, now);
      db.prepare('DELETE FROM management_docs WHERE userId = ?').run(userId); // l'ancien document du compte est désormais dans cette activité
    }
    db.exec('COMMIT');
    return { ok: true, version: next };
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}

module.exports = { get, put, isOn, MAX_BYTES, MAX_LOG };
