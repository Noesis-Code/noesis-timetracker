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

// Organisation : sites (SITES[clé] = { n, ent }), entreprises (ENT), employés (P : poste, site, responsable direct `boss`). On ne contrôle que les rubriques présentes (un ancien
// document partiel reste accepté) ; les références doivent exister et la hiérarchie ne doit pas boucler. Renvoie un message d'erreur ou null.
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x, min, max) => typeof x === 'string' && x.trim().length >= min && x.length <= max;
function validateOrg(doc) {
  const ents = new Set(), sites = new Set(), people = new Map();
  if ('ENT' in doc) {
    if (!Array.isArray(doc.ENT) || doc.ENT.length > 100) return 'Entreprises invalides.';
    for (const e of doc.ENT) {
      if (!isObj(e) || !str(e.id, 1, 40) || !str(e.n, 1, 80)) return 'Entreprise invalide (nom de 1 à 80 caractères).';
      if (ents.has(e.id)) return 'Entreprise en double.';
      ents.add(e.id);
    }
  }
  if ('SITES' in doc) {
    if (!isObj(doc.SITES) || Object.keys(doc.SITES).length > 500) return 'Sites invalides.';
    for (const k of Object.keys(doc.SITES)) {
      const x = doc.SITES[k];
      if (!/^[\w-]{1,40}$/.test(k) || !isObj(x) || !str(x.n, 1, 80)) return 'Site invalide (nom de 1 à 80 caractères).';
      if (x.ent !== undefined && x.ent !== '' && ('ENT' in doc) && !ents.has(x.ent)) return 'Site rattaché à une entreprise inexistante.';
      sites.add(k);
    }
  }
  if ('P' in doc) {
    if (!Array.isArray(doc.P) || doc.P.length > 1000) return 'Employés invalides.';
    const postes = isObj(doc.VOC) && Array.isArray(doc.VOC.postes) ? doc.VOC.postes : null;
    if (postes && (postes.length > 200 || postes.some((x) => !str(x, 1, 40)))) return 'Postes invalides.';
    for (const p of doc.P) {
      if (!isObj(p) || !str(p.id, 1, 40) || !str(p.n, 1, 80)) return 'Employé invalide (nom de 1 à 80 caractères).';
      if (people.has(p.id)) return 'Employé en double.';
      if (p.role !== undefined && (typeof p.role !== 'string' || p.role.length > 40)) return 'Poste invalide.';
      if (postes && p.role && !postes.includes(p.role)) return 'Poste inexistant : ' + p.role.slice(0, 40) + '.';
      if (p.site !== undefined && ('SITES' in doc) && !sites.has(p.site)) return 'Employé rattaché à un site inexistant.';
      if (p.boss !== undefined && typeof p.boss !== 'string') return 'Responsable invalide.';
      people.set(p.id, p);
    }
    for (const p of doc.P) {
      if (!p.boss) continue;
      if (!people.has(p.boss)) return 'Responsable inexistant pour ' + p.n.slice(0, 40) + '.';
      const seen = new Set([p.id]);
      for (let c = people.get(p.boss); c; c = c.boss ? people.get(c.boss) : null) {
        if (seen.has(c.id)) return 'La hiérarchie des responsables ne peut pas boucler.';
        seen.add(c.id);
      }
    }
  }
  if ('T' in doc && Array.isArray(doc.T)) {
    for (const t of doc.T) {
      if (!isObj(t)) return 'Tâche invalide.';
      if (t.site !== undefined && ('SITES' in doc) && !sites.has(t.site)) return 'Tâche rattachée à un site inexistant.';
      if (t.who && ('P' in doc) && !people.has(t.who)) return 'Tâche assignée à un employé inexistant.';
    }
  }
  if ('CERT' in doc && Array.isArray(doc.CERT) && ('P' in doc) && doc.CERT.some((c) => !isObj(c) || !people.has(c.p))) return 'Formation rattachée à un employé inexistant.';
  return null;
}

// Renvoie { ok:true, version } | { ok:false, status, error, version? }.
function put(userId, activityId, doc, baseVersion) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, status: 400, error: 'Document invalide.' };
  if (!Number.isInteger(baseVersion) || baseVersion < 0) return { ok: false, status: 400, error: 'Version invalide.' };
  if (Array.isArray(doc.LOG) && doc.LOG.length > MAX_LOG) doc.LOG = doc.LOG.slice(0, MAX_LOG);
  if ('MOD' in doc) delete doc.MOD; // « Modèle de journée type » supprimé (déc. 2026)
  const bad = validateOrg(doc);
  if (bad) return { ok: false, status: 400, error: bad };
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
