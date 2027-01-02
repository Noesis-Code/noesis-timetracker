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
const recur = require('./managementrec');
const dates = require('./dates');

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
// Jour et heure : toujours America/Toronto (même fuseau que managementrec et les occurrences récurrentes), jamais l'heure locale de la machine.
const day = (d) => recur.dayOf(d);
const minutes = (d) => dates.localMinutesOf(d, dates.DEFAULT_TIMEZONE);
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
  // Demande de congé (texte générique : ni nom, ni date, ni motif). Nouvelle demande -> son responsable direct (compte relié), sinon la Direction ; décision -> le demandeur. Aucun réglage de NOTIF : seuls les réglages généraux de la personne comptent (comme l'assignation).
  const oldC = new Map(list(before && before.CONG).filter(isObj).map((x) => [String(x.id), x]));
  list(after && after.CONG).filter(isObj).forEach((c) => {
    const b = oldC.get(String(c.id)), p = personOf(after, c.p);
    if (!b && c.st === 'ask') {
      const boss = uidOf(p && p.boss ? personOf(after, p.boss) : null);
      const uids = pick(after, ctx, boss ? [boss] : ctx.direction, null);
      if (uids.length) out.push({ type: 'congeAsk', uids, data: { key: 'g' + short(c.id) + 'a' } });
    } else if (b && b.st !== c.st && (c.st === 'ok' || c.st === 'no')) {
      const uids = pick(after, ctx, [uidOf(p)], null);
      if (uids.length) out.push({ type: c.st === 'ok' ? 'congeOk' : 'congeNo', uids, data: { key: 'g' + short(c.id) + c.st } });
    }
  });
  // Fil de messages (option « fils » allumée) : nouveau message -> les AUTRES personnes qui voient le fil, texte générique (ni nom, ni contenu). Fil de tâche : assignée, co-assignés, leur chaîne de responsables, Direction ;
  // fil d'incident : son auteur et la Direction. Chaque destinataire est revérifié avec les règles de lecture du serveur (mg.filSeesTask / filSeesInc). `dedup` : clé de management_notif_log (un envoi par message).
  if (isObj(after && after.OPT) && after.OPT.fils === 1 && isObj(after.NOTES)) {
    const oldN = isObj(before && before.NOTES) ? before.NOTES : {};
    Object.keys(after.NOTES).forEach((k) => {
      const had = new Set(list(oldN[k]).filter(isObj).map((n) => n.id)), fresh = list(after.NOTES[k]).filter(isObj).filter((n) => !had.has(n.id));
      if (!fresh.length) return;
      const inc = k.startsWith('inc-') ? list(after.INC).filter(isObj).find((x) => 'inc-' + x.id === k) : null, t = inc ? null : tasks(after).find((x) => String(x.id) === k);
      if (!inc && !t) return;
      let cand = ctx.direction.slice();
      if (inc) cand.push(uidOf(personOf(after, inc.who)));
      else {
        const crew = [t.who].concat(list(t.co)).filter(Boolean), seen = new Set();
        crew.forEach((id) => { for (let c = personOf(after, id); c && !seen.has(c.id); c = personOf(after, c.boss)) { seen.add(c.id); cand.push(uidOf(c)); } }); // la personne, puis sa chaîne de responsables
      }
      const uids = pick(after, ctx, cand, null).filter((u) => {
        const role = ctx.roleFor(u), me = people(after).find((p) => p.uid === u) || null;
        return role === 'dir' || (inc ? mg.filSeesInc(role, me, inc) : mg.filSeesTask(after, role, me, t));
      });
      if (uids.length) out.push({ type: 'thread', uids, dedup: 'fil:' + k + ':' + fresh[fresh.length - 1].id, data: inc ? { incId: inc.id, key: 'f' + short(fresh[fresh.length - 1].id) } : { taskId: t.id, key: 'f' + short(fresh[fresh.length - 1].id) } });
    });
  }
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

// ---- Historique du Rapport du jour (28 déc. 2026, tâche 6) ----
// Instantané compact du jour (vue Direction, donc toutes les tâches du jour) : compteurs et au plus 10 titres de tâches « non réalisées » tronqués à 60 caractères, aucun nom de personne.
// Même définition que la page Rapport du jour : une occurrence récurrente compte seulement le jour même ; retard = heure prévue dépassée ou drapeau `late`, au moins le seuil réglé ; incidents = signalés ouverts + tâches bloquées au-delà du délai du groupe.
const MAX_RJ = 30, RJ_TITLES = 10, RJ_TITLE_LEN = 60, RJ_MAX_BYTES = 1500;
function snapshot(doc, now) {
  const today = recur.dayOf(now), T = tasks(doc).filter((t) => !t.rid || t.day === today), nowMs = now.getTime();
  const thr = (list(doc.THL)[Number(doc.THR) || 0] || {}).h || 0, grp = isObj(doc.ESC) ? doc.ESC.grp : 1;
  const done = T.filter((t) => t.st === 'done'), undone = T.filter((t) => t.st !== 'done');
  const dueLate = (t) => t.due && Date.parse(t.due) < nowMs;
  const lateH = (t) => (dueLate(t) ? (nowMs - Date.parse(t.due)) / 36e5 : Number(t.lateH) || 0);
  const esc = (grp === undefined || grp) ? T.filter((t) => t.st === 'blocked' && blockedHours(t, now) >= escDelay(doc, 'grp')).length : 0;
  const cut = (s) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > RJ_TITLE_LEN ? s.slice(0, RJ_TITLE_LEN - 1) + '…' : s; };
  const out = {
    day: today, done: done.length, todo: T.filter((t) => t.st === 'todo').length, pend: T.filter((t) => t.st === 'pending').length, blk: T.filter((t) => t.st === 'blocked').length,
    late: undone.filter((t) => (dueLate(t) || t.late) && lateH(t) >= thr).length, inc: list(doc.INC).filter((x) => isObj(x) && x.st === 'open').length + esc,
    nonAff: undone.filter((t) => !t.who).length, adv: done.filter((t) => t.aheadH > 0).length, n: T.length
  };
  const und = undone.map((t) => cut(t.l)).filter(Boolean).slice(0, RJ_TITLES);
  const bytes = () => Buffer.byteLength(JSON.stringify(Object.assign({}, out, { und })), 'utf8');
  while (und.length && bytes() > RJ_MAX_BYTES) { // octets, pas caractères (CJK, émojis, guillemets échappés) : on raccourcit les titres puis on en retire
    const i = und.reduce((m, t, k) => (t.length > und[m].length ? k : m), 0);
    if (und[i].length > 10) und[i] = und[i].slice(0, Math.max(10, Math.floor(und[i].length * 0.7))) + '…'; else und.pop();
  }
  if (und.length) out.und = und;
  return out;
}
// PURE : ajoute l'instantané du jour au tableau (sans doublon de jour), purge au-delà de 30 jours. Renvoie le nouveau tableau, ou null s'il n'y a rien à faire.
function planHistory(doc, now) {
  const hrs = isObj(doc.NOTIF) && isObj(doc.NOTIF.hrs) ? doc.NOTIF.hrs : {};
  if (!afterHour(now, hrs[T_SUMMARY] || '18:00')) return null; // à l'heure du résumé, qu'il soit envoyé ou non
  const have = list(doc.RJ).filter(isObj);
  if (have.some((x) => x.day === recur.dayOf(now))) return null; // un seul instantané par jour, même après un redémarrage (la clé est dans le document)
  const s = snapshot(doc, now);
  if (!s.n) return null; // aucune tâche : rien à retenir
  return have.concat([s]).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).slice(-MAX_RJ);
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
  out.forEach((o) => {
    if (o.dedup && !db.prepare('INSERT OR IGNORE INTO management_notif_log (activityId, dedupKey, sentAt) VALUES (?, ?, ?)').run(activityId, o.dedup, new Date().toISOString()).changes) return; // un message de fil n'est annoncé qu'une fois
    (send || push.notifyManagement)(o.uids, o.type, Object.assign({ activityId, activityName: name }, o.data));
  });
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

// Enregistre l'instantané du jour dans doc.RJ pour chaque activité (indépendant du push : l'historique se consulte même si la notification est coupée). Ne lève jamais. Renvoie { saved }.
function runManagementHistory(now) {
  now = now instanceof Date ? now : new Date();
  let saved = 0;
  const rows = db.prepare('SELECT a.id AS id, a.ownerId AS owner FROM activities a WHERE a.active = 1 AND EXISTS (SELECT 1 FROM management_act_docs d WHERE d.activityId = a.id)').all();
  for (const a of rows) {
    try {
      db.exec('BEGIN IMMEDIATE');
      const row = db.prepare('SELECT doc, version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(a.owner, a.id);
      let doc = null; try { doc = row ? JSON.parse(row.doc) : null; } catch (e) { doc = null; }
      const next = isObj(doc) ? planHistory(doc, now) : null;
      if (next) {
        doc.RJ = next;
        const json = JSON.stringify(doc);
        if (Buffer.byteLength(json, 'utf8') > mg.MAX_BYTES) { db.exec('ROLLBACK'); console.warn('[management] historique du rapport : document trop volumineux, activité ' + a.id); continue; }
        db.prepare('UPDATE management_act_docs SET doc = ?, version = ?, updatedAt = ? WHERE userId = ? AND activityId = ?').run(json, row.version + 1, now.toISOString(), a.owner, a.id);
        saved += 1;
      }
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } console.warn('[management] historique de l\'activité ' + a.id + ' ignoré :', e.message); }
  }
  return { saved };
}

let timer = null;
function startManagementNotif() {
  try { mg.purgePointages(); } catch (e) { console.warn('[management] purge des pointages :', e.message); } // conservation de 12 mois : aussi au démarrage, même si les rappels sont désactivés
  try { mg.purgeFils(); } catch (e) { console.warn('[management] purge des fils :', e.message); } // fils clos depuis plus de 60 jours : aussi au démarrage, avant le test NOESIS_MANAGEMENT_NOTIF=0
  if (process.env.NOESIS_MANAGEMENT_NOTIF === '0' || process.env.NOESIS_DUE_REMINDERS === '0') { console.log('Rappels Management : désactivés'); return; }
  if (timer) return;
  const tick = () => { try { mg.purgePointages(); } catch (e) { console.warn('[management] purge des pointages :', e.message); } try { mg.purgeFils(); } catch (e) { console.warn('[management] purge des fils :', e.message); } try { mg.runRecurring(); } catch (e) { console.warn('[management] tâches récurrentes :', e.message); } try { runManagementHistory(); } catch (e) { console.warn('[management] historique du rapport :', e.message); } try { const r = runManagementNotif(); if (r.sent) console.log('Rappels Management : ' + r.sent + ' envoyé(s)'); } catch (e) { console.warn('[management] balayage échoué :', e.message); } };
  setTimeout(tick, FIRST_SWEEP_MS).unref();
  timer = setInterval(tick, SWEEP_MS);
  timer.unref();
}

module.exports = { planImmediate, planDue, onChange, runManagementNotif, runManagementHistory, planHistory, snapshot, startManagementNotif, escDelay, blockedHours };
