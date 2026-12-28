// Comptabilité, T07 « Accès comptable en lecture seule » (28 déc. 2026) : le PROPRIÉTAIRE de la comptabilité d'une activité (le membre qui l'a allumée : ses livres sont personnels, clé de données
// (userId, activityId)) invite un compte Noèsis EXISTANT, désigné par son pseudo (le moyen déjà utilisé pour inviter dans l'app, POST /activities/:id/invite). Geste explicite : aucune invitation
// automatique, aucun courriel, aucun compte créé. L'invité consulte et exporte, sans rien écrire (la garde de routes/compta.js répond 403 « compta_lecture_seule » à toute écriture) ; le propriétaire
// retire l'accès à tout moment, l'invité peut aussi se retirer lui-même ; effet immédiat (aucune mémoire : chaque requête relit la table).
// Les lignes ne sont jamais effacées par une révocation (revokedAt : historique conservé) ; elles disparaissent avec les comptes ou l'activité (ON DELETE CASCADE, Loi 25) et sont exportées dans le
// profil du propriétaire (accès donnés) comme de l'invité (accès reçus). À valider (Loi 25) : partage de données financières avec un autre compte.
const db = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_viewers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewerUserId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL,
  revokedAt TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_compta_viewers_active ON compta_viewers(activityId, viewerUserId) WHERE revokedAt IS NULL;
CREATE INDEX IF NOT EXISTS idx_compta_viewers_owner ON compta_viewers(ownerId, activityId);
`);

class AccesError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
const fail = (status, msg, code) => { throw new AccesError(status, msg, code); };
const REFUS = 'Invitation impossible : vérifiez le pseudo.'; // même message si le compte n'existe pas, est ambigu, est déjà dans l'activité ou refuse (aucune fuite)

// Accès actif d'un invité sur une activité (une seule ligne active par (activité, invité)) ; null si aucun.
function activeFor(viewerUserId, aid) {
  return db.prepare('SELECT id, ownerId FROM compta_viewers WHERE activityId = ? AND viewerUserId = ? AND revokedAt IS NULL').get(aid, viewerUserId) || null;
}
// Activités où ce compte est invité comptable (accès actif) : { activityId, name, ownerName } pour le volet Comptabilité. Seules celles dont le propriétaire a encore la Comptabilité allumée.
function invitedActivities(viewerUserId) {
  return db.prepare(`SELECT v.activityId, a.name, u.name AS ownerName FROM compta_viewers v
    JOIN activities a ON a.id = v.activityId AND a.active = 1
    JOIN users u ON u.id = v.ownerId
    JOIN activity_members m ON m.activityId = v.activityId AND m.userId = v.ownerId AND m.comptaOn = 1
    WHERE v.viewerUserId = ? AND v.revokedAt IS NULL ORDER BY a.name COLLATE NOCASE, v.activityId`).all(viewerUserId);
}
// Propriétaire : liste des invités (actifs d'abord, puis révoqués). Seul le pseudo de l'invité est exposé.
function listOwner(ownerId, aid) {
  return db.prepare(`SELECT v.id, u.name AS viewer, v.createdAt, v.revokedAt FROM compta_viewers v JOIN users u ON u.id = v.viewerUserId
    WHERE v.ownerId = ? AND v.activityId = ? ORDER BY (v.revokedAt IS NOT NULL), v.id DESC`).all(ownerId, aid);
}
// Invité : son accès actif sur l'activité (jamais celui d'un autre invité).
function listViewer(viewerUserId, aid) {
  return db.prepare(`SELECT v.id, u.name AS owner, v.createdAt, v.revokedAt FROM compta_viewers v JOIN users u ON u.id = v.ownerId
    WHERE v.viewerUserId = ? AND v.activityId = ? AND v.revokedAt IS NULL`).all(viewerUserId, aid);
}
function invite(ownerId, aid, pseudo) {
  if (typeof pseudo !== 'string' || !pseudo.trim() || pseudo.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(pseudo)) fail(400, 'Indiquez le pseudo de la personne à inviter.', 'pseudo_invalide');
  const found = db.prepare('SELECT id, name FROM users WHERE name = ? COLLATE NOCASE LIMIT 2').all(pseudo.trim());
  if (found.length > 0 && found.every((u) => u.id === ownerId)) fail(400, 'Vous ne pouvez pas vous inviter vous-même.', 'soi_meme');
  const target = found.length === 1 ? found[0] : null; // pseudo ambigu : refusé (jamais d'accès donné à la mauvaise personne)
  if (!target) fail(400, REFUS, 'invitation_impossible');
  if (db.prepare('SELECT 1 FROM compta_viewers WHERE activityId = ? AND viewerUserId = ? AND revokedAt IS NULL').get(aid, target.id)) fail(409, 'Cette personne a déjà accès.', 'deja_invite');
  // Déjà dans l'activité (ses propres livres prennent le pas sur la garde) ou blocage entre les deux comptes : même refus générique.
  if (db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(aid, target.id)
    || db.prepare('SELECT 1 FROM blocks WHERE (blockerId = ? AND blockedId = ?) OR (blockerId = ? AND blockedId = ?)').get(ownerId, target.id, target.id, ownerId)) fail(400, REFUS, 'invitation_impossible');
  const r = db.prepare('INSERT INTO compta_viewers (activityId, ownerId, viewerUserId, createdAt) VALUES (?, ?, ?, ?)').run(aid, ownerId, target.id, new Date().toISOString());
  return { id: Number(r.lastInsertRowid), viewer: target.name };
}
// Retrait par le propriétaire (la ligne doit être la sienne et active) ; 404 sinon.
function revoke(ownerId, aid, id) {
  const r = db.prepare('UPDATE compta_viewers SET revokedAt = ? WHERE id = ? AND ownerId = ? AND activityId = ? AND revokedAt IS NULL').run(new Date().toISOString(), id, ownerId, aid);
  if (!r.changes) fail(404, 'Accès introuvable.', 'introuvable');
  return { ok: true };
}
// Retrait par l'invité lui-même.
function leave(viewerUserId, aid) {
  const r = db.prepare('UPDATE compta_viewers SET revokedAt = ? WHERE viewerUserId = ? AND activityId = ? AND revokedAt IS NULL').run(new Date().toISOString(), viewerUserId, aid);
  if (!r.changes) fail(404, 'Accès introuvable.', 'introuvable');
  return { ok: true };
}
// Export du profil (Loi 25) : accès donnés par ce compte et accès reçus par ce compte.
function exportFor(userId) {
  return {
    donnes: db.prepare('SELECT v.id, v.activityId, u.name AS viewer, v.createdAt, v.revokedAt FROM compta_viewers v JOIN users u ON u.id = v.viewerUserId WHERE v.ownerId = ? ORDER BY v.id').all(userId),
    recus: db.prepare('SELECT v.id, v.activityId, u.name AS owner, v.createdAt, v.revokedAt FROM compta_viewers v JOIN users u ON u.id = v.ownerId WHERE v.viewerUserId = ? ORDER BY v.id').all(userId),
  };
}
module.exports = { AccesError, activeFor, invitedActivities, listOwner, listViewer, invite, revoke, leave, exportFor };
