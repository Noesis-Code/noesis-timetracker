// Routes du module « Management » (/api/management) : validation d'entrée et codes HTTP seulement, logique dans server/lib/management.js.
// Rôles réels : Direction (propriétaire/responsable d'activité), Responsable, Acteur, Visionneur (employé relié par `uid`) ; le document est UN par activité (clé = propriétaire). Une activité à la fois (?activityId=, corps { activityId }). activité sans l'interrupteur « Management » : 403 management_off ;
// module éteint (modulegate.js) : 403 module_off. Rien n'est journalisé (Loi 25).
const express = require('express');
const { requireAuth } = require('../lib/session');
const m = require('../lib/management');
const router = express.Router();

function actId(v) { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; }
const forbidden = (res) => res.status(403).json({ error: 'Accès refusé.', code: 'management_forbidden' });
// Résout activité, document (clé = propriétaire de l'activité) et rôle réel. Direction : « Management » doit être allumé pour elle (management_off sinon).
function resolve(req, res, v) {
  const id = actId(v);
  if (!id) { res.status(400).json({ error: 'Activité invalide.' }); return null; }
  const owner = m.docOwner(id), cur = owner ? m.get(owner, id) : null;
  const r = cur ? m.roleOf(req.userId, id, cur.doc) : null;
  if (!r) { forbidden(res); return null; }
  if (r.role === 'dir' && !m.isOn(req.userId, id)) { res.status(403).json({ error: 'Management est éteint pour cette activité.', code: 'management_off' }); return null; }
  return { id, owner, cur, r };
}

router.get('/management', requireAuth, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const x = resolve(req, res, req.query.activityId); if (!x) return;
  const out = { doc: m.viewFor(x.r.role, x.r.personId, x.cur.doc, x.id), version: x.cur.version, me: x.r };
  if (x.r.role === 'dir') out.invites = m.pendingInvites(x.id); // liens en attente (fiche + échéance, jamais le jeton) : Direction seulement
  res.json(out);
});

router.put('/management', requireAuth, (req, res) => {
  const b = req.body || {};
  const x = resolve(req, res, b.activityId); if (!x) return;
  if (x.r.role !== 'dir') return forbidden(res); // document complet : Direction seulement
  const out = m.put(x.owner, x.id, b.doc, b.baseVersion, req.userId);
  if (!out.ok) return res.status(out.status).json(out.version === undefined ? { error: out.error } : { error: out.error, version: out.version });
  res.json(out.gen && out.gen.length ? { version: out.version, gen: out.gen } : { version: out.version });
});

// Opération ciblée : droit et périmètre contrôlés par le serveur, journal signé par le serveur.
router.post('/management/op', requireAuth, (req, res) => {
  const b = req.body || {};
  const x = resolve(req, res, b.activityId); if (!x) return;
  if (typeof b.op !== 'string') return res.status(400).json({ error: 'Opération invalide.' });
  const out = m.op(req.userId, x.id, b.op, b);
  if (!out.ok) return res.status(out.status).json(out.code ? { error: out.error, code: out.code } : { error: out.error });
  if (out.PT !== undefined) return res.json({ version: out.version, PT: out.PT, me: out.me }); // pointage : table à part, seule la vue des pointages revient
  res.json({ version: out.version, doc: out.doc, me: out.me });
});

// Chrono sur les tâches (option « chrono » de la Direction) : sous /management, donc ouvert à l'employé de portée « aucune » (le Chrono normal lui reste fermé) ; droits, option et tâche vérifiés par le serveur.
const fail = (res, out) => res.status(out.status).json(out.code ? { error: out.error, code: out.code } : { error: out.error });
router.post('/management/chrono/start', requireAuth, (req, res) => {
  const b = req.body || {}, id = actId(b.activityId);
  if (!id) return res.status(400).json({ error: 'Activité invalide.' });
  if (b.taskId === undefined || b.taskId === null || String(b.taskId).length > 40) return res.status(400).json({ error: 'Tâche invalide.' });
  const out = m.chronoStart(req.userId, id, b.taskId);
  res.set('Cache-Control', 'no-store');
  if (!out.ok) return fail(res, out);
  res.json({ ok: true, startTime: out.startTime, taskId: out.taskId });
});
router.post('/management/chrono/stop', requireAuth, (req, res) => {
  const id = actId((req.body || {}).activityId);
  if (!id) return res.status(400).json({ error: 'Activité invalide.' });
  const out = m.chronoStop(req.userId, id, req.timezone);
  res.set('Cache-Control', 'no-store');
  if (!out.ok) return fail(res, out);
  res.json({ ok: true, taskId: out.taskId, seconds: out.seconds });
});
// Objectifs hebdomadaires de la semaine (intitulé et pôle seulement) pour relier une tâche : Direction, ou Responsable avec le droit de réassigner.
router.get('/management/objectifs', requireAuth, (req, res) => {
  const id = actId(req.query.activityId);
  if (!id) return res.status(400).json({ error: 'Activité invalide.' });
  const out = m.weeklyGoals(req.userId, id);
  res.set('Cache-Control', 'no-store');
  if (!out.ok) return fail(res, out);
  res.json({ objectifs: out.list });
});

// Invitation d'un employé par lien (Direction seulement) : jeton haché en base, 7 jours, à usage unique, révocable. Le jeton n'est jamais journalisé.
router.post('/management/invite', requireAuth, (req, res) => {
  const b = req.body || {};
  const x = resolve(req, res, b.activityId); if (!x) return;
  if (x.r.role !== 'dir') return forbidden(res);
  const out = m.inviteCreate(req.userId, x.id, b.personId);
  if (!out.ok) return res.status(out.status).json({ error: out.error });
  res.set('Cache-Control', 'no-store');
  const base = process.env.APP_BASE_URL ? String(process.env.APP_BASE_URL).replace(/\/+$/, '') : process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : req.protocol + '://' + req.get('host');
  res.status(201).json({ token: out.token, url: base + '/?mgmtInvite=' + out.token, expiresAt: out.expiresAt });
});

router.post('/management/invite/revoke', requireAuth, (req, res) => {
  const b = req.body || {};
  const x = resolve(req, res, b.activityId); if (!x) return;
  if (x.r.role !== 'dir') return forbidden(res);
  res.json(m.inviteRevoke(x.id, b.personId));
});

// Aperçu du lien pour l'écran d'acceptation (lecture seule, rien n'est consommé).
router.post('/management/invite/info', requireAuth, (req, res) => {
  const out = m.inviteInfo(req.userId, (req.body || {}).token);
  res.set('Cache-Control', 'no-store');
  if (!out.ok) return res.status(out.status).json({ error: out.error });
  res.json({ activityName: out.activityName, personName: out.personName, role: out.role });
});

// Le compte connecté (créé ou existant) utilise le lien reçu : pas de resolve() (il n'a encore aucun accès).
router.post('/management/invite/accept', requireAuth, (req, res) => {
  const out = m.inviteAccept(req.userId, (req.body || {}).token);
  if (!out.ok) return res.status(out.status).json({ error: out.error });
  res.json({ ok: true, activityId: out.activityId });
});

module.exports = router;
