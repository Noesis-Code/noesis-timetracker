const express = require('express');
const db = require('../db');
const textlimits = require('../lib/textlimits');
require('../lib/responsables'); // crée la table activity_managers (exclure un membre le retire des responsables)
const { paletteFor, isInPalette } = require('../lib/theme');
const { notifyActivityInvite } = require('../lib/push');
// ⚠️ 3 septembre 2026 — débordement signalé par la discussion "Activité —
// général", dans la zone de "Gestion des activités".
// C'est la MISE EN ŒUVRE du contrat d'avancement décrit dans
// noesis-timetracker-contrat-avancement.md, accepté tel quel : Général ne lit
// jamais sub_projects/sub_project_items lui-même, il appelle la fonction de
// Sous-projets. Un seul require, un seul appel pour toute la liste.
const { progressForActivities } = require('../lib/subprojects');
const { transferActivityContent, hasGoalContent, wipeGoalContent } = require('../lib/activitycontent');

const router = express.Router();

function membershipCount(activityId) {
  return db.prepare('SELECT COUNT(*) AS n FROM activity_members WHERE activityId = ?').get(activityId).n;
}

const ACTIVITY_TYPES = ['perso', 'salarie', 'projet'];
// Un type allume le module qui lui correspond et éteint la Comptabilité sinon ; éteindre ne supprime aucune donnée (les écritures, quarts et paies restent).
function applyActivityType(userId, activityId, type, tz) {
  db.prepare('UPDATE activity_members SET activityType = ?, comptaOn = ?, comptaSet = 1 WHERE activityId = ? AND userId = ?').run(type, type === 'projet' ? 1 : 0, activityId, userId);
  if (type === 'salarie') require('../lib/capitale').enablePaid(userId, activityId, tz);
}

function serializeActivity(a, userId) {
  var membership = db.prepare('SELECT color, notifyEnabled, confidential, treeHidden, comptaOn, managementOn, activityType FROM activity_members WHERE activityId = ? AND userId = ?').get(a.id, userId);
  var owner = a.ownerId ? db.prepare('SELECT name FROM users WHERE id = ?').get(a.ownerId) : null;
  return {
    id: a.id,
    name: a.name,
    color: membership ? membership.color : '#3498db',
    requiresNote: !!a.requiresNote,
    active: !!a.active,
    isOwner: a.ownerId === userId,
    isActivityManager: require('../lib/portee').isActivityManager(userId, a.id), // propriétaire ou responsable d'activité : peut inviter dans toute l'activité
    ownerName: owner ? owner.name : null,
    membersCount: membershipCount(a.id),
    canManage: (() => { const P = require('../lib/portee'); if (!P.estPartagee(a.id)) return true; const m = P.managed(userId, a.id); return m.all || m.roots.length > 0; })(), // responsable (propriétaire inclus) ou activité à un seul membre ; un simple membre : false
    // notifyEnabled (10 septembre 2026, refonte de la section Notifications
    // de Réglages) : PERSONNEL, comme color juste au-dessus — voir
    // server/db.js. Un membre sans ligne activity_members (ne devrait pas
    // arriver ici) est traité comme activé, par cohérence avec le DEFAULT 1
    // de la colonne.
    notifyEnabled: membership ? !!membership.notifyEnabled : true,
    // Publique (false, défaut) / Confidentielle (true) — personnel à chaque membre.
    confidential: membership ? !!membership.confidential : false,
    treeHidden: membership ? !!membership.treeHidden : false, // masquée de l'arbre des objectifs (personnel ; les objectifs restent)
    managementOn: membership ? !!membership.managementOn : false, // module Management activé pour cette activité (personnel, défaut allumé depuis le 19 déc. 2026 ; les données restent si éteint)
    ficheSeule: require('../lib/portee').sansAcces(userId, a.id), // employé relié (portée '-') : le client masque l'activité partout sauf dans Team (js/management.js)
    activityType: membership && membership.activityType ? membership.activityType : null, // 'perso' | 'salarie' | 'projet' ; null = pas encore choisi (personnel, un seul par activité)
    comptaOn: membership ? !!membership.comptaOn : false, // module Comptabilité activé pour cette activité (personnel, défaut allumé depuis le 19 déc. 2026 ; les écritures restent si éteint)
  };
}

// MES activités uniquement (celles dont je suis membre) — jamais celles
// des autres. C'est cette liste qui alimente le chrono.
router.get('/activities', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const includeInactive = req.query.all === '1';
  const rows = db.prepare(`
    SELECT a.* FROM activities a
    JOIN activity_members m ON m.activityId = a.id
    WHERE m.userId = ? ${includeInactive ? '' : 'AND a.active = 1'}
    ORDER BY m.position, a.id
  `).all(userId);

  // Avancement des sous-projets, en UN SEUL appel pour toute la liste (pas de
  // N+1). Sert à deux choses côté client :
  //  · afficher l'avancement d'une activité ;
  //  · savoir si elle a au moins un sous-projet — ce qui décide si un clic
  //    ouvre sa page ou propose d'abord d'en créer un (règle d'Emilien du
  //    3 septembre 2026).
  // ⚠️ Règle R3 du contrat : une activité SANS aucun sous-projet est ABSENTE
  // de la Map. On expose donc `progress: null` dans ce cas — surtout pas un
  // objet à zéro, qui se lirait comme « 0 % fait » au lieu de « rien à
  // afficher ». Idem pour `percent`, qui vaut null et jamais 0 quand aucune
  // case n'existe (règle R1).
  const progress = progressForActivities(userId, rows.map((a) => a.id));
  res.json(rows.map((a) => {
    const out = serializeActivity(a, userId);
    out.progress = progress.get(a.id) || null;
    return out;
  }));
});

// Crée une nouvelle activité PERSONNELLE : son créateur en est le
// propriétaire et le premier (et pour l'instant seul) membre. La couleur
// doit venir de la palette du thème actuel de son créateur.
router.post('/activities', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  const user = db.prepare('SELECT id, theme FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  const nameChk = textlimits.clean(req.body.name, { max: textlimits.LIMITS.ACTIVITY_NAME, word: 'Nom' });
  if (nameChk.error) return res.status(400).json({ error: nameChk.error });
  const name = nameChk.text;
  if (!name) return res.status(400).json({ error: "Le nom de l'activité est requis." });

  const clash = db.prepare(`
    SELECT a.id FROM activities a JOIN activity_members m ON m.activityId = a.id
    WHERE m.userId = ? AND a.name = ? COLLATE NOCASE
  `).get(userId, name);
  if (clash) return res.status(409).json({ error: `Vous avez déjà une activité "${name}".` });

  const limite = require('../lib/activitylimit'); // 8 activités au plus par compte (public/js/limites.js)
  if (limite.atActivityLimit(userId)) return res.status(400).json({ error: limite.limitMessage() });

  const palette = paletteFor(user.theme);
  const color = (req.body.color && isInPalette(req.body.color, user.theme)) ? req.body.color : palette[0];
  const requiresNote = req.body.requiresNote ? 1 : 0;
  const now = new Date().toISOString();

  if (req.body.activityType != null && !ACTIVITY_TYPES.includes(req.body.activityType)) return res.status(400).json({ error: "Type d'activité invalide." });
  const wantedType = req.body.activityType || null;
  const info = db.prepare('INSERT INTO activities (name, requiresNote, active, ownerId, createdAt) VALUES (?, ?, 1, ?, ?)')
    .run(name, requiresNote, userId, now);

  db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)')
    .run(info.lastInsertRowid, userId, color, now);
  if (wantedType) applyActivityType(userId, info.lastInsertRowid, wantedType, req.timezone);

  const activity = db.prepare('SELECT * FROM activities WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(serializeActivity(activity, userId));
});

// Réordonne MES activités (5 septembre 2026, demande d'Emilien : appui long
// sur une ligne du volet, exactement comme /sub-projects/reorder). L'ordre est
// PERSONNEL — la colonne `position` vit sur activity_members, pas sur
// activities — donc sans effet sur les autres membres d'une activité
// partagée, et il pilote aussi l'ordre affiché dans la grille du Chrono
// (GET /activities trie désormais par cette même colonne).
// ⚠️ AVANT /activities/:id — même précaution que /sub-projects/reorder dans
// server/routes/subprojects.js : un id numérique après /activities/
// matcherait sinon la route paramétrée /activities/:id.
router.put('/activities/reorder', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
  if (!ids) return res.status(400).json({ error: 'ids requis.' });
  const stmt = db.prepare('UPDATE activity_members SET position = ? WHERE activityId = ? AND userId = ?');
  db.exec('BEGIN');
  try {
    ids.forEach((id, index) => stmt.run(index, id, userId));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ ok: true });
});

// Modifie une activité. Nom / note requise : réservés au créateur (c'est
// SON activité, les autres membres la suivent telle quelle). La couleur
// reste propre à chaque membre, et doit venir de la palette de SON thème à
// lui.
router.put('/activities/:id', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const activity = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!activity) return res.status(404).json({ error: 'Activité introuvable.' });

  const membership = db.prepare('SELECT * FROM activity_members WHERE activityId = ? AND userId = ?').get(activity.id, userId);
  if (!membership) return res.status(403).json({ error: "Vous ne faites pas partie de cette activité." });
  if (req.body.activityType !== undefined && !ACTIVITY_TYPES.includes(req.body.activityType)) return res.status(400).json({ error: "Type d'activité invalide." }); // avant toute mise à jour

  // `active` n'est plus accepté ici depuis le 1er septembre 2026 (audit
  // doublons/code mort) : l'UI n'envoie plus cette valeur depuis le retrait
  // du bouton "Désactiver" (huitième passage), le champ reste piloté
  // uniquement par la suppression définitive (deletedAt, voir plus bas dans
  // ce fichier — `active = 0` y est mis à jour avec `deletedAt`).
  const wantsSharedChange = req.body.name !== undefined || req.body.requiresNote !== undefined;
  if (wantsSharedChange && activity.ownerId !== userId) {
    return res.status(403).json({ error: 'Seul le créateur de cette activité peut modifier son nom ou sa note.' });
  }

  if (wantsSharedChange) {
    let name = activity.name;
    if (req.body.name) {
      const nameChk = textlimits.clean(req.body.name, { max: textlimits.LIMITS.ACTIVITY_NAME, word: 'Nom' });
      if (nameChk.error) return res.status(400).json({ error: nameChk.error });
      name = nameChk.text || activity.name;
    }
    const requiresNote = req.body.requiresNote !== undefined ? (req.body.requiresNote ? 1 : 0) : activity.requiresNote;

    if (name.toLowerCase() !== activity.name.toLowerCase()) {
      const clash = db.prepare(`
        SELECT a.id FROM activities a JOIN activity_members m ON m.activityId = a.id
        WHERE m.userId = ? AND a.name = ? COLLATE NOCASE AND a.id != ?
      `).get(userId, name, activity.id);
      if (clash) return res.status(409).json({ error: `Vous avez déjà une activité "${name}".` });
    }

    db.prepare('UPDATE activities SET name = ?, requiresNote = ? WHERE id = ?')
      .run(name, requiresNote, activity.id);
  }

  if (req.body.color) {
    const user = db.prepare('SELECT theme FROM users WHERE id = ?').get(userId);
    if (!isInPalette(req.body.color, user.theme)) {
      return res.status(400).json({ error: 'Cette couleur ne fait pas partie de la palette de votre thème actuel.' });
    }
    db.prepare('UPDATE activity_members SET color = ? WHERE activityId = ? AND userId = ?')
      .run(req.body.color, activity.id, userId);
  }

  // notifyEnabled (10 septembre 2026, section Notifications de Réglages,
  // demande d'Emilien) : PERSONNEL comme color juste au-dessus, donc réglé
  // ici de la même façon — aucune restriction au créateur, chaque membre
  // choisit pour lui-même.
  if (req.body.notifyEnabled !== undefined) {
    db.prepare('UPDATE activity_members SET notifyEnabled = ? WHERE activityId = ? AND userId = ?')
      .run(req.body.notifyEnabled ? 1 : 0, activity.id, userId);
  }

  // Arbre des objectifs : personnel, uniquement pour MOI et pour CETTE activité (la ligne est celle de l'appelant, vérifiée par appartenance ci-dessus).
  if (req.body.treeHidden !== undefined) db.prepare('UPDATE activity_members SET treeHidden = ? WHERE activityId = ? AND userId = ?').run(req.body.treeHidden ? 1 : 0, activity.id, userId);

  // Comptabilité : même chemin que l'arbre (personnel, pour MOI et CETTE activité) ; éteindre ne supprime rien.
  if (req.body.comptaOn !== undefined) db.prepare('UPDATE activity_members SET comptaOn = ?, comptaSet = 1 WHERE activityId = ? AND userId = ?').run(req.body.comptaOn ? 1 : 0, activity.id, userId);

  // Type d'activité : un seul (perso | salarie | projet), personnel ; il règle les modules (projet = Comptabilité, salarie = activité rémunératrice de Capitale).
  if (req.body.activityType !== undefined) {
    applyActivityType(userId, activity.id, req.body.activityType, req.timezone);
  }

  // Management : même chemin que Comptabilité (personnel, pour MOI et CETTE activité) ; éteindre ne supprime rien.
  if (req.body.managementOn !== undefined) db.prepare('UPDATE activity_members SET managementOn = ?, managementSet = 1 WHERE activityId = ? AND userId = ?').run(req.body.managementOn ? 1 : 0, activity.id, userId);

  // Confidentialité — chaque membre règle sa propre part.
  if (req.body.confidential !== undefined) {
    db.prepare('UPDATE activity_members SET confidential = ? WHERE activityId = ? AND userId = ?')
      .run(req.body.confidential ? 1 : 0, activity.id, userId);
  }

  const updated = db.prepare('SELECT * FROM activities WHERE id = ?').get(activity.id);
  res.json(serializeActivity(updated, userId));
});

// Invite quelqu'un (par son pseudo) à rejoindre cette activité. Crée une
// invitation EN ATTENTE : la personne visée doit l'accepter avant de
// devenir membre (voir server/routes/invites.js pour accepter/refuser).
// Disponible à TOUT membre actuel de l'activité, pas seulement au
// propriétaire — comme l'était le lien de partage que ce système remplace.
router.post('/activities/:id/invite', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const activity = db.prepare('SELECT * FROM activities WHERE id = ? AND active = 1').get(req.params.id);
  if (!activity) return res.status(404).json({ error: 'Activité introuvable.' });

  const membership = db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(activity.id, userId);
  if (!membership) return res.status(403).json({ error: "Vous ne faites pas partie de cette activité." });

  // Portée (19 nov. 2026) : `scopeKey` (pôle ou secteur) invite SEULEMENT dans cette catégorie ; absent = activité entière. Un responsable invite dans sa catégorie ou en dessous ; sans scopeKey, seul un membre de portée activité invite.
  const scopeKey = req.body.scopeKey == null || req.body.scopeKey === '' ? null : String(req.body.scopeKey);
  try { if (scopeKey && scopeKey !== '_') require('../lib/portee').membresDe(userId, activity.id, scopeKey); } catch (e) { return res.status(e.statusCode || 400).json({ error: e.message }); }
  if (!require('../lib/portee').peutInviter(userId, activity.id, scopeKey)) return res.status(403).json({ error: 'Vous ne pouvez pas inviter ici : seuls les responsables invitent dans leur pôle ou secteur.', code: 'INVITATION_RESERVEE_RESPONSABLES' });

  const pseudo = (req.body.pseudo || '').trim();
  if (!pseudo) return res.status(400).json({ error: 'Le pseudo de la personne à inviter est requis.' });

  const target = db.prepare('SELECT id, name FROM users WHERE name = ? COLLATE NOCASE').get(pseudo);
  if (!target) return res.status(404).json({ error: `Aucun profil avec le pseudo "${pseudo}".` });

  if (target.id === userId) return res.status(400).json({ error: "Vous ne pouvez pas vous inviter vous-même." });

  const alreadyMember = db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(activity.id, target.id);
  if (alreadyMember) return res.status(409).json({ error: `${target.name} fait déjà partie de cette activité.` });

  const pending = db.prepare("SELECT 1 FROM activity_invites WHERE activityId = ? AND toUserId = ? AND status = 'pending'").get(activity.id, target.id);
  if (pending) return res.status(409).json({ error: `${target.name} a déjà une invitation en attente pour cette activité.` });

  db.prepare("INSERT INTO activity_invites (activityId, fromUserId, toUserId, status, createdAt, scopeKey) VALUES (?, ?, ?, 'pending', ?, ?)")
    .run(activity.id, userId, target.id, new Date().toISOString(), scopeKey && scopeKey !== '_' ? scopeKey : null);

  // Notification push à la personne invitée (1er septembre 2026) — jusqu'ici,
  // seule la pastille rouge de l'icône "avion en papier" le signalait, et
  // encore fallait-il ouvrir l'app pour la voir. Ne peut jamais faire échouer
  // l'invitation : voir le principe en tête de server/lib/push.js.
  notifyActivityInvite(target.id, userId, activity.name);

  res.status(201).json({ message: `Invitation envoyée à ${target.name}.` });
});

// Se SÉPARE d'une activité partagée : l'appelant en garde une copie
// PERSONNELLE indépendante (même nom, même réglage de note, sa propre
// couleur), avec son historique déjà enregistré transféré dessus — sans
// rien changer pour les autres membres de l'activité d'origine, qui la
// gardent exactement comme avant (elle redevient "solo" pour eux si plus
// personne d'autre n'y est resté). Contrairement à la suppression, on ne
// perd jamais l'activité : on obtient sa propre copie à la place.
// Disponible à TOUT membre actuel, comme "Partager" — cohérent, symétrique.
router.post('/activities/:id/separate', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });
 
  const activity = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!activity) return res.status(404).json({ error: 'Activité introuvable.' });
 
  const membership = db.prepare('SELECT * FROM activity_members WHERE activityId = ? AND userId = ?').get(activity.id, userId);
  if (!membership) return res.status(403).json({ error: "Vous ne faites pas partie de cette activité." });
 
  if (membershipCount(activity.id) < 2) {
    return res.status(400).json({ error: "Cette activité n'est pas partagée, il n'y a rien à séparer." });
  }
 
  const runningForUser = db.prepare('SELECT 1 FROM running_timers WHERE userId = ? AND activityId = ?').get(userId, activity.id);
  if (runningForUser) {
    return res.status(409).json({ error: 'Arrêtez le chrono en cours sur cette activité avant de la séparer.' });
  }
 
  let nouveauProprietaire = null;
  try { nouveauProprietaire = require('../lib/portee').exigerSuccesseur(activity.id, userId); } catch (e) { return res.status(e.statusCode || 500).json({ error: e.message, code: e.errCode }); } // propriétaire sans responsable : il ne part pas

  const clash = db.prepare(`
    SELECT a.id FROM activities a JOIN activity_members m ON m.activityId = a.id
    WHERE m.userId = ? AND a.name = ? COLLATE NOCASE AND a.id != ?
  `).get(userId, activity.name, activity.id);
  if (clash) {
    return res.status(409).json({ error: `Vous avez déjà une autre activité "${activity.name}" — renommez-la d'abord si vous voulez séparer celle-ci sous le même nom.` });
  }
 
  const now = new Date().toISOString();
  let newActivityId;
 
  db.exec('BEGIN');
  try {
    // Nouvelle activité personnelle, copie de celle-ci pour cet utilisateur.
    const info = db.prepare('INSERT INTO activities (name, requiresNote, active, ownerId, createdAt) VALUES (?, ?, 1, ?, ?)')
      .run(activity.name, activity.requiresNote, userId, now);
    newActivityId = info.lastInsertRowid;
 
    db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)')
      .run(newActivityId, userId, membership.color, now);
 
    // Son historique déjà enregistré sur l'ancienne le suit vers la nouvelle.
    //
    // ⚠️ `subProjectId = NULL` (4 septembre 2026, chantier « Chrono —
    // sous-projets », arbitrage d'Emilien). Les sous-projets appartiennent à
    // l'ACTIVITÉ : ceux de l'activité d'origine n'existent pas dans la copie
    // personnelle qu'on vient de créer. Sans cette mise à NULL, les
    // enregistrements déplacés pointeraient un sous-projet d'une AUTRE
    // activité — la clé étrangère resterait valide et rien ne le signalerait.
    // Le TEMPS est intégralement conservé ; seul le rattachement fin est perdu.
    // ⚠️ ON DELETE SET NULL ne couvre PAS ce cas : l'activité d'origine n'est
    // jamais supprimée par « Séparer » (elle était partagée), donc ses
    // sous-projets survivent.
    // AC·22 : il emporte la structure (pôles/secteurs) et ses propres tâches.
    transferActivityContent(activity.id, newActivityId, { mode: 'copy', userId });
    db.prepare('UPDATE time_entries SET activityId = ?, subProjectId = CASE WHEN subProjectId IN (SELECT id FROM sub_projects WHERE activityId = ?) THEN subProjectId ELSE NULL END WHERE activityId = ? AND userId = ?')
      .run(newActivityId, newActivityId, activity.id, userId);
 
    // Il n'est plus membre de l'activité d'origine.
    db.prepare('DELETE FROM activity_members WHERE activityId = ? AND userId = ?').run(activity.id, userId);
 
    // S'il en était le propriétaire, transfert automatique (comme pour une
    // suppression) — il restait forcément au moins un autre membre puisque
    // l'activité était partagée (>= 2 membres) avant cette opération.
    if (activity.ownerId === userId) { db.prepare('UPDATE activities SET ownerId = ? WHERE id = ?').run(nouveauProprietaire, activity.id); require('../lib/management').transferDoc(activity.id, userId, nouveauProprietaire); } // le plus ancien responsable d'activité (portee.js)
    require('../lib/portee').oublier(activity.id, userId);
    require('../lib/management').detachAccount(activity.id, userId); // salarié relié à une fiche Management : fiche conservée, « ancien employé »
 
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
 
  const created = db.prepare('SELECT * FROM activities WHERE id = ?').get(newActivityId);
  res.status(201).json({
    message: `"${activity.name}" a été séparée : vous avez maintenant votre propre activité personnelle, avec votre historique.`,
    activity: serializeActivity(created, userId),
  });
});
 
// Exclut un membre d'une activité partagée (10 septembre 2026, demande
// d'Emilien). Réservée au PROPRIÉTAIRE de l'activité — un membre ordinaire
// ne peut retirer que lui-même (voir "Séparer" ci-dessus). Le membre exclu
// garde son historique déjà enregistré : il obtient sa propre copie
// personnelle de l'activité, exactement comme s'il s'était séparé lui-même
// (même logique, même transfert de time_entries) — seule la personne qui
// déclenche l'action diffère.
router.delete('/activities/:id/members/:memberId', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const activity = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!activity) return res.status(404).json({ error: 'Activité introuvable.' });

  if (activity.ownerId !== userId) {
    return res.status(403).json({ error: "Seul le ou la propriétaire de l'activité peut exclure un membre." });
  }

  // Les id d'utilisateur sont des TEXT (UUID), jamais des nombres : Number()
  // donnait NaN et l'appartenance était introuvable (AC·20).
  const targetId = String(req.params.memberId);
  if (targetId === userId) {
    return res.status(400).json({ error: "Utilisez « Quitter la communauté » pour vous retirer vous-même de cette activité." });
  }

  const membership = db.prepare('SELECT * FROM activity_members WHERE activityId = ? AND userId = ?').get(activity.id, targetId);
  if (!membership) return res.status(404).json({ error: "Cette personne ne fait pas partie de cette activité." });

  const target = db.prepare('SELECT id, name FROM users WHERE id = ?').get(targetId);

  const runningForTarget = db.prepare('SELECT 1 FROM running_timers WHERE userId = ? AND activityId = ?').get(targetId, activity.id);
  if (runningForTarget) {
    return res.status(409).json({ error: `${target ? target.name : 'Cette personne'} a un chrono en cours sur cette activité : impossible de l'exclure maintenant.` });
  }

  const clash = db.prepare(`
    SELECT a.id FROM activities a JOIN activity_members m ON m.activityId = a.id
    WHERE m.userId = ? AND a.name = ? COLLATE NOCASE AND a.id != ?
  `).get(targetId, activity.name, activity.id);
  if (clash) {
    return res.status(409).json({ error: `${target ? target.name : 'Cette personne'} a déjà une autre activité "${activity.name}" — impossible de créer sa copie personnelle sous le même nom.` });
  }

  const now = new Date().toISOString();
  let newActivityId;

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM activity_managers WHERE activityId = ? AND userId = ?').run(activity.id, targetId); // exclure un membre le retire des responsables
    db.prepare('DELETE FROM category_managers WHERE activityId = ? AND userId = ?').run(activity.id, targetId); // ... et des responsables de catégorie (retour à l'héritage)
    db.prepare('DELETE FROM member_scopes WHERE activityId = ? AND userId = ?').run(activity.id, targetId); // ... et de ses appartenances par catégorie
    // Nouvelle activité personnelle pour la personne exclue, même logique que
    // "Séparer" (voir plus haut) : elle garde son historique déjà enregistré.
    const info = db.prepare('INSERT INTO activities (name, requiresNote, active, ownerId, createdAt) VALUES (?, ?, 1, ?, ?)')
      .run(activity.name, activity.requiresNote, targetId, now);
    newActivityId = info.lastInsertRowid;

    db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)')
      .run(newActivityId, targetId, membership.color, now);

    // AC·22 : la personne exclue emporte la structure et ses propres tâches.
    transferActivityContent(activity.id, newActivityId, { mode: 'copy', userId: targetId });
    db.prepare('UPDATE time_entries SET activityId = ?, subProjectId = CASE WHEN subProjectId IN (SELECT id FROM sub_projects WHERE activityId = ?) THEN subProjectId ELSE NULL END WHERE activityId = ? AND userId = ?')
      .run(newActivityId, newActivityId, activity.id, targetId);

    // Elle n'est plus membre de l'activité d'origine. Le propriétaire (qui
    // déclenche l'exclusion) reste forcément membre : aucun transfert de
    // propriété n'est nécessaire ici, contrairement à "Séparer".
    db.prepare('DELETE FROM activity_members WHERE activityId = ? AND userId = ?').run(activity.id, targetId);
    require('../lib/management').detachAccount(activity.id, targetId); // salarié relié à une fiche Management : fiche conservée, « ancien employé »

    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  res.status(200).json({
    message: `${target ? target.name : 'Ce membre'} a été exclu(e) de "${activity.name}" — son historique a été conservé dans une activité personnelle.`,
  });
});

// Fusionne DEUX de mes activités en une seule (2 septembre 2026, demande
// d'Emilien). Les enregistrements de celle qui disparaît sont ajoutés à celle
// qui reste : les temps s'additionnent, rien n'est perdu.
//
// Règle posée par Emilien : la fusion n'est possible que si AU MOINS UNE des
// deux n'est partagée avec personne. Deux activités partagées ne peuvent pas
// fusionner — chacune a ses propres membres, son historique collectif et sa
// discussion, et les fusionner déciderait à la place des autres.
//
// Sens de la fusion, dans cet ordre :
//   1. si exactement une des deux est partagée, c'est ELLE qui reste, quel
//      que soit le bouton par lequel on est parti — elle garde son nom, sa
//      couleur, ses membres, sa discussion, et ne fait que recueillir les
//      enregistrements de l'autre (demande explicite d'Emilien) ;
//   2. sinon (les deux sont personnelles), celle qui reste est celle que
//      l'appelant a désignée dans `intoActivityId`.
//
// Conséquence utile : l'activité qui DISPARAÎT est toujours une activité dont
// l'appelant est le seul membre. Il n'y a donc jamais de transfert de
// propriété ni d'autre membre à prévenir, contrairement à "Séparer" ou
// "Supprimer définitivement".
router.post('/activities/:id/merge', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const intoId = req.body.intoActivityId;
  if (!intoId) return res.status(400).json({ error: 'intoActivityId requis.' });
  if (String(intoId) === String(req.params.id)) {
    return res.status(400).json({ error: 'Choisissez deux activités différentes.' });
  }

  const a = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  const b = db.prepare('SELECT * FROM activities WHERE id = ?').get(intoId);
  if (!a || !b) return res.status(404).json({ error: 'Activité introuvable.' });

  // Appartenance exigée sur les DEUX : on ne fusionne que ses propres
  // activités, jamais celles de quelqu'un d'autre.
  const memberA = db.prepare('SELECT * FROM activity_members WHERE activityId = ? AND userId = ?').get(a.id, userId);
  const memberB = db.prepare('SELECT * FROM activity_members WHERE activityId = ? AND userId = ?').get(b.id, userId);
  if (!memberA || !memberB) {
    return res.status(403).json({ error: "Vous ne faites pas partie de ces deux activités." });
  }

  const sharedA = membershipCount(a.id) > 1;
  const sharedB = membershipCount(b.id) > 1;
  if (sharedA && sharedB) {
    return res.status(409).json({
      error: "Ces deux activités sont partagées avec d'autres personnes. Il faut qu'au moins une des deux soit personnelle pour pouvoir les fusionner.",
    });
  }

  // Une activité partagée ne disparaît jamais : c'est elle qui recueille.
  const target = sharedA ? a : sharedB ? b : (String(b.id) === String(intoId) ? b : a);
  const source = target.id === a.id ? b : a;

  // Un chrono en cours sur l'une ou l'autre bloque : la session en cours
  // pointe une activité qui peut disparaître au milieu de l'opération.
  const running = db.prepare(
    'SELECT activityId FROM running_timers WHERE userId = ? AND activityId IN (?, ?)'
  ).get(userId, a.id, b.id);
  if (running) {
    return res.status(409).json({ error: 'Arrêtez le chrono en cours avant de fusionner ces activités.' });
  }

  const movedRow = db.prepare(
    'SELECT COUNT(*) AS n, COALESCE(SUM(durationSeconds), 0) AS seconds FROM time_entries WHERE activityId = ? AND userId = ?'
  ).get(source.id, userId);

  db.exec('BEGIN');
  try {
    // Les enregistrements de la source rejoignent la cible : c'est ça, la
    // fusion — les temps des deux activités s'additionnent ensuite
    // naturellement partout (Chrono, Statistiques, Communauté).
    //
    // ⚠️ `subProjectId = NULL` (4 septembre 2026, chantier « Chrono —
    // sous-projets », arbitrage d'Emilien). Un sous-projet appartient à son
    // activité : celui de la source n'a aucun sens dans la cible.
    // ⚠️ Vérifié sur pièce plutôt que supposé : ON DELETE SET NULL ne suffit
    // PAS ici. Il ne se déclenche que dans la branche « source réellement
    // effacée » quelques lignes plus bas ; dans l'autre branche la source est
    // seulement MASQUÉE (active = 0 + deletedAt) et ses sous-projets restent
    // en base. Sans cette mise à NULL explicite, les enregistrements déplacés
    // resteraient rattachés à un sous-projet d'une autre activité, et rien ne
    // le signalerait. Le temps, lui, est intégralement conservé.
    // AC·04 : pôles, secteurs, tâches et plans suivent (avant le temps).
    // La fusion n'importe NI pôles, NI secteurs, NI tâches, NI objectifs.
    // Seul le temps est conservé, sans pôle (goalCategory NULL) ni sous-projet.
    db.prepare('UPDATE time_entries SET activityId = ?, subProjectId = NULL, goalCategory = NULL WHERE activityId = ? AND userId = ?')
      .run(target.id, source.id, userId);
    wipeGoalContent(source.id);

    db.prepare('DELETE FROM activity_members WHERE activityId = ? AND userId = ?').run(source.id, userId);
    require('../lib/management').detachAccount(source.id, userId); // salarié relié à une fiche Management : fiche conservée, « ancien employé »

    // La source n'avait que moi comme membre (voir l'en-tête) : elle n'a donc
    // plus aucun membre. Même précaution que DELETE /activities/:id — si de
    // l'historique la référence encore (celui d'un ancien membre qui avait
    // gardé le sien), on la masque au lieu de l'effacer, la clé étrangère
    // time_entries.activityId étant NOT NULL et sans cascade.
    const stillReferenced = db.prepare('SELECT 1 FROM time_entries WHERE activityId = ? LIMIT 1').get(source.id);
    if (stillReferenced || hasGoalContent(source.id)) {
      db.prepare('UPDATE activities SET active = 0, deletedAt = ? WHERE id = ?')
        .run(new Date().toISOString(), source.id);
    } else {
      db.prepare('DELETE FROM activities WHERE id = ?').run(source.id);
    }

    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  const kept = db.prepare('SELECT * FROM activities WHERE id = ?').get(target.id);
  res.json({
    message: `« ${source.name} » a été fusionnée dans « ${target.name} » : ${movedRow.n} enregistrement(s) y ont été ajoutés.`,
    movedEntries: movedRow.n,
    movedSeconds: movedRow.seconds,
    keptName: target.name,
    removedName: source.name,
    activity: serializeActivity(kept, userId),
  });
});

// Supprime DÉFINITIVEMENT cette activité, mais UNIQUEMENT pour la personne
// qui appelle : jamais pour les autres membres d'une activité partagée. Au
// choix (keepHistory), son propre historique déjà enregistré est conservé
// ou supprimé avec elle. Un chrono en cours pour cette personne sur cette
// activité bloque la suppression (il faut d'abord l'arrêter).
router.delete('/activities/:id', (req, res) => {
  const userId = req.userId;
  if (!userId) return res.status(400).json({ error: 'userId requis.' });

  const activity = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!activity) return res.status(404).json({ error: 'Activité introuvable.' });

  const membership = db.prepare('SELECT * FROM activity_members WHERE activityId = ? AND userId = ?').get(activity.id, userId);
  if (!membership) return res.status(403).json({ error: "Vous ne faites pas partie de cette activité." });

  // Règle produit (9 nov. 2026, Émilien) : la dernière activité d'un compte ne se supprime jamais (un compte en a toujours une). Aucune donnée n'est touchée ; seule la suppression du compte retire tout.
  const activeCount = db.prepare('SELECT COUNT(*) AS n FROM activity_members m JOIN activities a ON a.id = m.activityId WHERE m.userId = ? AND a.active = 1').get(userId).n;
  if (activeCount <= 1) return res.status(400).json({ error: 'Il vous faut au moins une activité : celle-ci ne peut pas être supprimée.' });

  const runningForUser = db.prepare('SELECT 1 FROM running_timers WHERE userId = ? AND activityId = ?').get(userId, activity.id);
  if (runningForUser) {
    return res.status(409).json({ error: 'Arrêtez le chrono en cours sur cette activité avant de la supprimer.' });
  }

  let nouveauProprietaire = null;
  try { nouveauProprietaire = require('../lib/portee').exigerSuccesseur(activity.id, userId); } catch (e) { return res.status(e.statusCode || 500).json({ error: e.message, code: e.errCode }); } // propriétaire sans responsable : il ne part pas

  const keepHistory = req.query.keepHistory === '1' || req.query.keepHistory === 'true';

  db.exec('BEGIN');
  try {
    // Retire l'appartenance de CET utilisateur uniquement.
    db.prepare('DELETE FROM activity_members WHERE activityId = ? AND userId = ?').run(activity.id, userId);
    require('../lib/management').detachAccount(activity.id, userId); // salarié relié à une fiche Management : fiche conservée, « ancien employé »

    if (!keepHistory) {
      db.prepare('DELETE FROM time_entries WHERE activityId = ? AND userId = ?').run(activity.id, userId);
    }

    const remaining = db.prepare('SELECT userId, joinedAt FROM activity_members WHERE activityId = ? ORDER BY joinedAt ASC').all(activity.id);

    if (remaining.length === 0) {
      // Plus personne ne suit cette activité. Si elle est encore référencée
      // par de l'historique (le sien qu'on vient de garder, ou celui d'un
      // ancien membre parti avant lui en gardant le sien), on ne peut pas
      // effacer la ligne (FK time_entries.activityId) : on la masque
      // définitivement à la place. Sinon, plus rien n'y fait référence :
      // suppression complète.
      // AC·21 : jamais d'effacement (cascade) tant qu'elle porte des pôles,
      // secteurs, tâches ou plans : on la masque, tout est conservé.
      const stillReferenced = db.prepare('SELECT 1 FROM time_entries WHERE activityId = ? LIMIT 1').get(activity.id);
      if (stillReferenced || hasGoalContent(activity.id)) {
        db.prepare('UPDATE activities SET active = 0, deletedAt = ? WHERE id = ?').run(new Date().toISOString(), activity.id);
      } else {
        db.prepare('DELETE FROM activities WHERE id = ?').run(activity.id);
      }
    } else if (activity.ownerId === userId) {
      // Transfert automatique de la propriété vers le plus ancien responsable d'activité (portee.js ; sans responsable, le départ a été refusé plus haut).
      db.prepare('UPDATE activities SET ownerId = ? WHERE id = ?').run(nouveauProprietaire, activity.id);
      require('../lib/management').transferDoc(activity.id, userId, nouveauProprietaire);
    }
    require('../lib/portee').oublier(activity.id, userId);

    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  res.json({ message: keepHistory ? 'Activité supprimée, votre historique a été conservé.' : 'Activité et historique supprimés.' });
});

module.exports = router;