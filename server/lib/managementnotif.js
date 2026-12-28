// Module Management, lot D « rappels et notifications » (25 déc. 2026, demande de Gaspard : « invitations et rappels »).
// Décision : seuls les rappels de l'application (aucun courriel ni SMS), réglages déjà présents dans le document : NOTIF (qui reçoit quoi, heure par type), ESC (délai par niveau).
//
// Deux familles :
//  - événements (onChange, appelé par management.put/op) : tâche assignée à un employé relié ; tâche terminée à valider -> valideur. Immédiats, sans mémoire (le changement est l'événement) ;
//  - échéances (runManagementNotif, minuteur) : escalade d'une tâche bloquée par niveau, formation qui expire, résumé du jour. Dédoublonnées par la table management_notif_log.
// Les fonctions planImmediate / planDue sont PURES (document, instant et contexte injectés, aucun accès base) : elles décident qui reçoit quoi ; l'envoi est fait ailleurs (push.notifyManagement).
//
// Règles de destinataire : jamais quelqu'un qui ne peut pas voir l'élément (rôle réel via roleOf/viewFor) ; compte supprimé, ancien employé, module éteint pour la personne ou
// notifications d'activité refusées par la personne (activity_members.notifyEnabled) = rien ; le Visionneur ne reçoit que le résumé ; l'auteur du changement n'est jamais notifié.
// Réglage NOTIF.on['<type>|<rôle>'] (types : 1 validation, 2 résumé, 3 certificat, 4 incident escaladé ; rôles : 0 Direction, 1 Responsable, 2 Acteur) : « Non » (ou absent) = rien.
// L'assignation (aucune ligne dans NOTIF) n'est soumise qu'aux réglages généraux de notification de la personne. NOTIF.hrs[type] : heure (HH:MM) avant laquelle une échéance ne part pas ;
// vide = au prochain balayage ; pour le résumé, 18:00 à défaut. L'heure est unique par type (le document n'en garde pas par rôle) et ne retient pas les événements immédiats.
const crypto = require('crypto');
const db = require('../db');
const mg = require('./management');
const responsables = require('./responsables');
const push = require('./push');

const SWEEP_MS = 10 * 60 * 1000;
const FIRST_SWEEP_MS = 45 * 1000;
const KEEP_DAYS = 30;
const CERT_DAYS = 30; // « Expire bientôt » : même seuil que l'écran Formation
const ROLE_COL = { dir: 0, resp: 1, act: 2, vis: 2 };
const T_VALID = 1, T_SUMMARY = 2, T_CERT = 3, T_ESC = 4;

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x) => (Array.isArray(x) ? x : []);
const people = (doc) => list(doc && doc.P).filter(isObj);
const tasks = (doc) => list(doc && doc.T).filter(isObj);
const personOf = (doc, id) => people(doc).find((p) => p.id === id);
const day = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const minutes = (d) => d.getHours() * 60 + d.getMinutes();
function afterHour(now, hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  return !m || minutes(now) >= Number(m[1]) * 60 + Number(m[2]);
}
function daysBetween(fromDay, toDay) {
  const f = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
  const a = f(fromDay), b = f(toDay);
  return a === null || b === null ? null : Math.round((b - a) / 864e5);
}
const short = (s) => crypto.createHash('sha1').update(String(s || '')).digest('hex').slice(0, 8);
const wants = (doc, type, role) => !!(doc.NOTIF && isObj(doc.NOTIF.on) && doc.NOTIF.on[type + '|' + ROLE_COL[role]]);

// ctx = { actor?, direction: [uid], roleFor(uid) => 'dir'|'resp'|'act'|'vis'|null (null = ne peut rien recevoir), sent?: Set }
// Un destinataire est retenu si roleFor lui donne un rôle (et pas le Visionneur hors résumé), s'il n'est pas l'auteur et si le réglage l'autorise (typeNotif = null : pas de réglage).
function pick(doc, ctx, uids, typeNotif) {
  const out = [];
  Array.from(new Set(uids.filter(Boolean))).forEach((u) => {
    if (u === ctx.actor) return;
    const role = ctx.roleFor(u);
    if (!role) return;
    if (role === 'vis' && typeNotif !== T_SUMMARY) return;
    if (typeNotif !== null && !wants(doc, typeNotif, role)) return;
    out.push(u);
  });
  return out;
}
const uidOf = (p) => (p && p.uid && !p.ancien ? p.uid : null);

// Événements : ce qui a changé entre l'ancien et le nouveau document. Renvoie [{ type, uids, data }].
function planImmediate(before, after, ctx) {
  const out = [];
  const old = new Map(tasks(before).map((t) => [String(t.id), t]));
  tasks(after).forEach((t) => {
    const b = old.get(String(t.id));
    if (t.rid && !b) return; // occurrence d'une tâche récurrente générée par le serveur : aucune notification (28 déc. 2026)
    const crew = (x) => (x ? [x.who].concat(list(x.co)).filter(Boolean) : []); // responsable + personnes qui partagent la tâche
    const fresh = crew(t).filter((id) => !crew(b).includes(id));
    if (fresh.length && t.st !== 'done') {
      const uids = pick(after, ctx, fresh.map((id) => uidOf(personOf(after, id))), null);
      if (uids.length) out.push({ type: 'assign', uids, data: { task: t.l, key: 't' + t.id } });
    }
    if (t.st === 'pending' && (t.valBy === 'resp' || t.valBy === 'dir') && (!b || b.st !== 'pending')) {
      const boss = t.valBy === 'resp' && t.who ? uidOf(personOf(after, (personOf(after, t.who) || {}).boss)) : null;
      const cand = boss ? [boss] : ctx.direction; // sans responsable relié, la Direction peut valider aussi
      const uids = pick(after, ctx, cand, T_VALID);
      if (uids.length) out.push({ type: 'validate', uids, data: { task: t.l, key: 't' + t.id } });
    }
  });
  // Incident signalé par un employé : la Direction est prévenue (texte générique, ni contenu ni nom). Réglage « Incident escaladé » (type 4) de la Direction.
  const oldInc = new Set(list(before && before.INC).filter(isObj).map((x) => String(x.id)));
  list(after && after.INC).filter(isObj).filter((x) => x.st === 'open' && !oldInc.has(String(x.id))).forEach((x) => {
    const uids = pick(after, ctx, ctx.direction, T_ESC);
    if (uids.length) out.push({ type: 'incident', uids, data: { key: 'n' + short(x.id) } });
  });
  return out;
}

// Délai d'un niveau d'escalade en heures (mêmes défauts que l'écran Réglages : responsable 0, direction = ESC.delay ou 2, groupe = le double).
function escDelay(doc, k) {
  const E = isObj(doc.ESC) ? doc.ESC : {}, v = isObj(E.lv) ? E.lv[k] : undefined, b = Number(E.delay) || 2;
  if (v !== undefined && v !== null && v !== '' && !isNaN(Number(v))) return Number(v);
  return k === 'grp' ? b * 2 : k === 'dir' ? b : 0;
}
function blockedHours(t, now) {
  const at = Date.parse(t.blockedAt);
  return isNaN(at) ? Math.max(0, Number(t.blockedH) || 0) : Math.max(0, (now.getTime() - at) / 36e5);
}

// Échéances : escalades, formations, résumé du jour. Renvoie [{ key, type, uids, data }] ; une clé déjà dans ctx.sent est ignorée. L'appelant marque la clé une fois envoyé.
function planDue(doc, now, ctx) {
  const out = [], sent = ctx.sent || new Set(), hrs = (doc.NOTIF && isObj(doc.NOTIF.hrs)) ? doc.NOTIF.hrs : {};
  const add = (key, type, uids, data) => { if (uids.length && !sent.has(key)) out.push({ key, type, uids, data }); };
  const today = day(now);

  // (c) Escalade : la chaîne des responsables au-dessus de la personne, puis la Direction (et celle du groupe si active) ; un envoi par niveau et par blocage.
  if (afterHour(now, hrs[T_ESC])) {
    tasks(doc).filter((t) => t.st === 'blocked').forEach((t) => {
      const h = blockedHours(t, now), stamp = t.blockedAt ? short(t.blockedAt) : 'x', levels = [];
      const seen = new Set();
      for (let c = personOf(doc, (personOf(doc, t.who) || {}).boss); c && !seen.has(c.id); c = personOf(doc, c.boss)) { seen.add(c.id); levels.push({ k: 'resp:' + c.id, uids: [uidOf(c)] }); }
      levels.push({ k: 'dir', uids: ctx.direction });
      // La Direction du groupe désigne les mêmes comptes que la Direction : aucun destinataire de plus, donc pas de second niveau (un seul envoi à la Direction).
      levels.forEach((lv) => {
        if (h < escDelay(doc, lv.k)) return;
        if (h >= KEEP_DAYS * 24) return; // bloquée depuis plus longtemps que la mémoire des envois : pas de nouvelle escalade après la purge
        add('esc:' + t.id + ':' + lv.k + ':' + stamp, 'escalade', pick(doc, ctx, lv.uids, T_ESC), { task: t.l, key: 't' + t.id + '-' + short(lv.k) });
      });
    });
  }

  // (c2) Incident signalé resté ouvert au-delà du délai d'escalade du niveau Direction : un seul rappel à la Direction (clé sans compte : identifiant d'incident) ; au-delà de KEEP_DAYS la clé est purgée, donc plus aucun rappel (jamais de rappel mensuel).
  if (afterHour(now, hrs[T_ESC])) {
    list(doc.INC).filter(isObj).filter((x) => x.st === 'open' && !isNaN(Date.parse(x.at)) && (now.getTime() - Date.parse(x.at)) / 36e5 >= escDelay(doc, 'dir') && (now.getTime() - Date.parse(x.at)) / 864e5 < KEEP_DAYS).forEach((x) => {
      add('inc:' + x.id, 'incidentRappel', pick(doc, ctx, ctx.direction, T_ESC), { key: 'r' + short(x.id) });
    });
  }

  // (d) Formation : « bientôt » (30 jours) puis « expirée » ; la personne et son responsable direct (la Direction s'il n'en a pas).
  if (afterHour(now, hrs[T_CERT])) {
    list(doc.CERT).filter(isObj).forEach((c) => {
      const p = personOf(doc, c.p), d = daysBetween(today, c.exp);
      if (!p || p.ancien || d === null || d > CERT_DAYS) return;
      const type = d < 0 ? 'certExp' : 'certSoon', base = 'cert:' + p.id + ':' + short(c.n) + ':' + c.exp + ':' + type;
      const data = { cert: c.n, person: p.n, days: d, key: 'c' + short(base) };
      add(base + ':self', type, pick(doc, ctx, [uidOf(p)], T_CERT), Object.assign({ self: true }, data));
      const boss = p.boss ? personOf(doc, p.boss) : null;
      if (boss && !boss.ancien) add(base + ':boss', type, pick(doc, ctx, [uidOf(boss)], T_CERT), data);
      else if (!boss) add(base + ':dir', type, pick(doc, ctx, ctx.direction, T_CERT), data);
    });
  }

  // (e) Résumé du jour : une fois par jour et par destinataire (fiche, ou Direction), à l'heure réglée (18:00 à défaut), avec ce que la personne a le droit de voir.
  if (afterHour(now, hrs[T_SUMMARY] || '18:00')) {
    const groups = [{ id: 'dir', uids: ctx.direction, role: 'dir', personId: '' }];
    people(doc).forEach((p) => { const u = uidOf(p); if (u) groups.push({ id: p.id, uids: [u], role: p.ro === 'vis' ? 'vis' : mg.isRespP(doc, p) ? 'resp' : 'act', personId: p.id }); });
    groups.forEach((g) => {
      const T = tasks(mg.viewFor(g.role, g.personId, doc)), n = (st) => T.filter((t) => t.st === st).length;
      if (!T.length) return;
      add('sum:' + today + ':' + g.id, 'resume', pick(doc, ctx, g.uids, T_SUMMARY), { done: n('done'), todo: n('todo'), pending: n('pending'), blocked: n('blocked'), key: today });
    });
  }
  return out;
}

// ---- Accès base ----
function contextFor(activityId, doc, actor) {
  const roleFor = (uid) => {
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid)) return null; // compte supprimé
    const m = db.prepare('SELECT managementOn, notifyEnabled FROM activity_members WHERE userId = ? AND activityId = ?').get(uid, activityId);
    if (!m || m.managementOn !== 1 || m.notifyEnabled === 0) return null; // pas membre, module éteint pour la personne, ou notifications de l'activité refusées
    const r = mg.roleOf(uid, activityId, doc);
    return r ? r.role : null;
  };
  return { actor, direction: responsables.ids(activityId), roleFor };
}
function activityName(activityId) { const a = db.prepare('SELECT name FROM activities WHERE id = ? AND active = 1').get(activityId); return a ? a.name : null; }

// Après un changement enregistré (management.put / op) : ne lève jamais.
function onChange(activityId, before, after, actorId, send) {
  if (!send && !push.pushEnabled()) return;
  if (!before || !after) return;
  const name = activityName(activityId);
  if (!name) return;
  const out = planImmediate(before, after, contextFor(activityId, after, actorId));
  out.forEach((o) => (send || push.notifyManagement)(o.uids, o.type, Object.assign({ activityId, activityName: name }, o.data)));
}

// Balayage des échéances. `opts.send` (tests) remplace l'envoi réel et lève la condition « push configuré ». Renvoie { sent }.
function runManagementNotif(now, opts) {
  opts = opts || {};
  now = now instanceof Date ? now : new Date();
  if (!opts.send && !push.pushEnabled()) return { sent: 0, disabled: true }; // rien n'est marqué envoyé tant que le push n'est pas configuré
  const send = opts.send || push.notifyManagement;
  db.prepare('DELETE FROM management_notif_log WHERE sentAt < ?').run(new Date(now.getTime() - KEEP_DAYS * 864e5).toISOString());
  let sent = 0;
  const rows = db.prepare('SELECT a.id AS id, a.name AS name, a.ownerId AS owner FROM activities a WHERE a.active = 1 AND EXISTS (SELECT 1 FROM management_act_docs d WHERE d.activityId = a.id)').all();
  for (const a of rows) {
    try {
      const doc = mg.get(a.owner, a.id).doc;
      if (!doc) continue;
      const ctx = contextFor(a.id, doc, null);
      ctx.sent = new Set(db.prepare('SELECT dedupKey FROM management_notif_log WHERE activityId = ?').all(a.id).map((r) => r.dedupKey));
      for (const o of planDue(doc, now, ctx)) {
        send(o.uids, o.type, Object.assign({ activityId: a.id, activityName: a.name }, o.data));
        db.prepare('INSERT OR IGNORE INTO management_notif_log (activityId, dedupKey, sentAt) VALUES (?, ?, ?)').run(a.id, o.key, now.toISOString());
        sent += 1;
      }
    } catch (err) { console.warn('[management] rappels de l\'activité ' + a.id + ' ignorés :', err.message); }
  }
  return { sent, disabled: false };
}

let timer = null;
function startManagementNotif() {
  if (process.env.NOESIS_MANAGEMENT_NOTIF === '0' || process.env.NOESIS_DUE_REMINDERS === '0') { console.log('Rappels Management : désactivés'); return; }
  if (timer) return;
  const tick = () => { try { mg.runRecurring(); } catch (e) { console.warn('[management] tâches récurrentes :', e.message); } try { const r = runManagementNotif(); if (r.sent) console.log('Rappels Management : ' + r.sent + ' envoyé(s)'); } catch (e) { console.warn('[management] balayage échoué :', e.message); } };
  setTimeout(tick, FIRST_SWEEP_MS).unref();
  timer = setInterval(tick, SWEEP_MS);
  timer.unref();
}

module.exports = { planImmediate, planDue, onChange, runManagementNotif, startManagementNotif, escDelay, blockedHours };
