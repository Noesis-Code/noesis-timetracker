// Rappels Management (lot D) : fonctions pures planImmediate / planDue (instant et contexte injectés) + balayage avec envoi simulé et table management_notif_log.
// Usage : node test/management-notif-test.js (aucun envoi réel, base temporaire).
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-mgn-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
const db = require('../server/db');
const N = require('../server/lib/managementnotif');
const mg = require('../server/lib/management');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };

const ROLES = { D1: 'dir', R1: 'resp', A1: 'act', V1: 'vis', A2: 'act' };
const baseCtx = (extra) => Object.assign({ direction: ['D1'], roleFor: (u) => ROLES[u] || null, sent: new Set() }, extra);
const on = {}; for (const t of [1, 2, 3, 4]) for (const r of [0, 1, 2]) on[t + '|' + r] = 1;
const mk = (over) => Object.assign({
  P: [{ id: 'r', n: 'Rita', role: 'Responsable', site: 's', uid: 'R1' }, { id: 'a', n: 'Alain', role: 'Employé', site: 's', boss: 'r', uid: 'A1' }, { id: 'b', n: 'Bob', role: 'Employé', site: 's', boss: 'r' }, { id: 'v', n: 'Vic', site: 's', boss: 'r', uid: 'V1', ro: 'vis' }],
  T: [], CERT: [], ESC: { grp: 1, lv: {} }, NOTIF: { on, hrs: {} },
}, over || {});
const at = (h, m) => new Date(Date.UTC(2026, 11, 25, h + 5, m || 0)); // heure de Toronto (EST, UTC-5) en instant UTC explicite : indépendant du fuseau de la machine

// (a) assignation et (b) validation
let before = mk(), after = mk({ T: [{ id: 1, l: 'Nettoyer', who: 'a', st: 'todo' }, { id: 2, l: 'Libre', who: 'b', st: 'todo' }] });
let o = N.planImmediate(before, after, baseCtx());
assert(o.length === 1 && o[0].type === 'assign' && o[0].uids[0] === 'A1', 'assignation : seul l’employé relié est notifié (Bob sans compte ignoré)');
assert(N.planImmediate(after, after, baseCtx()).length === 0, 'aucun changement : rien');
assert(N.planImmediate(before, after, baseCtx({ actor: 'A1' })).length === 0, 'l’auteur du changement n’est pas notifié');
assert(N.planImmediate(before, after, baseCtx({ roleFor: (u) => (u === 'A1' ? null : 'dir') })).length === 0, 'compte supprimé / module éteint / notifications refusées : rien');
const bef2 = mk({ T: [{ id: 1, l: 'X', who: 'a', st: 'todo', valBy: 'resp' }, { id: 3, l: 'Y', who: 'a', st: 'todo', valBy: 'dir' }] });
const aft2 = mk({ T: [{ id: 1, l: 'X', who: 'a', st: 'pending', valBy: 'resp' }, { id: 3, l: 'Y', who: 'a', st: 'pending', valBy: 'dir' }] });
o = N.planImmediate(bef2, aft2, baseCtx());
assert(o.length === 2 && o[0].type === 'validate' && o[0].uids[0] === 'R1' && o[1].uids[0] === 'D1', 'validation : responsable direct (valBy resp) ou Direction (valBy dir)');
aft2.NOTIF = { on: {}, hrs: {} };
assert(N.planImmediate(bef2, aft2, baseCtx()).length === 0, 'réglage « Non » : rien');

// (a2) tâche partagée : les co-assignés sont notifiés à l'assignation, une seule fois
const sh0 = mk({ T: [{ id: 7, l: 'Inventaire', who: 'b', st: 'todo' }] }), sh1 = mk({ T: [{ id: 7, l: 'Inventaire', who: 'b', st: 'todo', co: ['a', 'v'] }] });
o = N.planImmediate(sh0, sh1, baseCtx());
assert(o.length === 1 && o[0].type === 'assign' && o[0].uids.join() === 'A1', 'tâche partagée : le co-assigné relié est notifié (Visionneur et fiche sans compte exclus)');
assert(N.planImmediate(sh1, sh1, baseCtx()).length === 0, 'tâche partagée inchangée : rien');

// (c) escalade une seule fois par niveau
let doc = mk({ T: [{ id: 5, l: 'Panne', who: 'a', st: 'blocked', blockedAt: at(8).toISOString() }], ESC: { grp: 1, lv: { 'resp:r': 0, dir: 2 } } });
const ctx = baseCtx();
let p1 = N.planDue(doc, at(9), ctx);
const esc1 = p1.filter((x) => x.type === 'escalade');
assert(esc1.length === 1 && esc1[0].uids[0] === 'R1', 'après 1 h : seul le responsable (délai 0) est prévenu, pas la Direction (délai 2 h)');
esc1.forEach((x) => ctx.sent.add(x.key));
assert(N.planDue(doc, at(9, 30), ctx).filter((x) => x.type === 'escalade').length === 0, 'même niveau : une seule fois');
const esc2 = N.planDue(doc, at(10, 30), ctx).filter((x) => x.type === 'escalade');
assert(esc2.length === 1 && esc2[0].uids[0] === 'D1', 'après 2 h : la Direction est prévenue (niveau suivant)');
esc2.forEach((x) => ctx.sent.add(x.key));
assert(N.planDue(doc, at(15), ctx).filter((x) => x.type === 'escalade').length === 0, 'chaque niveau une seule fois');
doc.T[0].blockedAt = at(14).toISOString();
assert(N.planDue(doc, at(14, 5), ctx).filter((x) => x.type === 'escalade').length === 1, 'nouveau blocage : escalade réarmée');
doc = mk({ T: [{ id: 6, l: 'Sans horodatage', who: 'a', st: 'blocked', blockedH: 3 }] });
assert(N.planDue(doc, at(9), baseCtx()).filter((x) => x.type === 'escalade').length === 2, 'ancien blocage (blockedH seul) : heures prises en compte');
doc.NOTIF.hrs[4] = '10:00';
assert(N.planDue(doc, at(9), baseCtx()).filter((x) => x.type === 'escalade').length === 0 && N.planDue(doc, at(10), baseCtx()).filter((x) => x.type === 'escalade').length === 2, 'heure réglée : rien avant, envoi après');

// (c2) incident signalé : la Direction est prévenue (texte générique), puis un seul rappel après le délai d'escalade de la Direction
const inc0 = mk(), inc1 = mk({ INC: [{ id: 'iab12', who: 'a', txt: 'SECRET-CONTENU', at: at(8).toISOString(), st: 'open' }] });
o = N.planImmediate(inc0, inc1, baseCtx({ actor: 'A1' }));
assert(o.length === 1 && o[0].type === 'incident' && o[0].uids.join() === 'D1' && !JSON.stringify(o).includes('SECRET') && !JSON.stringify(o).includes('Alain') && !('task' in o[0].data), 'incident ajouté : seule la Direction est prévenue, sans contenu ni nom');
assert(N.planImmediate(inc1, inc1, baseCtx()).length === 0, 'incident déjà connu : rien');
const incSettingOff = mk({ INC: inc1.INC, NOTIF: { on: {}, hrs: {} } });
assert(N.planImmediate(inc0, incSettingOff, baseCtx()).length === 0, 'incident : réglage « Incident escaladé » de la Direction à Non : rien');
assert(N.planImmediate(inc0, mk({ INC: [Object.assign({}, inc1.INC[0], { st: 'done' })] }), baseCtx()).length === 0, 'incident déjà réglé à l’arrivée : rien');
const ictx = baseCtx();
assert(N.planDue(inc1, at(9, 59), ictx).filter((x) => x.type === 'incidentRappel').length === 0, 'incident ouvert depuis moins du délai de la Direction (2 h) : pas de rappel');
const ir = N.planDue(inc1, at(10, 1), ictx).filter((x) => x.type === 'incidentRappel');
assert(ir.length === 1 && ir[0].uids.join() === 'D1' && ir[0].key === 'inc:iab12' && !JSON.stringify(ir).includes('SECRET'), 'incident ouvert au-delà du délai : un rappel à la Direction (clé sans compte)');
ictx.sent.add(ir[0].key);
assert(N.planDue(inc1, at(23), ictx).filter((x) => x.type === 'incidentRappel').length === 0, 'rappel d’incident : une seule fois');
assert(N.planDue(mk({ INC: [Object.assign({}, inc1.INC[0], { st: 'done' })] }), at(12), baseCtx()).filter((x) => x.type === 'incidentRappel').length === 0, 'incident réglé : jamais de rappel');
assert(N.planDue(mk({ INC: inc1.INC, ESC: { grp: 1, lv: { dir: 5 } } }), at(12), baseCtx()).filter((x) => x.type === 'incidentRappel').length === 0 && N.planDue(mk({ INC: inc1.INC, ESC: { grp: 1, lv: { dir: 5 } } }), at(13), baseCtx()).filter((x) => x.type === 'incidentRappel').length === 1, 'rappel d’incident : délai du niveau Direction réglé (5 h)');

const old31 = mk({ INC: [{ id: 'iold1', who: 'a', txt: 'x', at: new Date(at(9).getTime() - 31 * 864e5).toISOString(), st: 'open' }] });
assert(N.planDue(old31, at(9), baseCtx()).filter((x) => x.type === 'incidentRappel').length === 0, 'incident ouvert depuis 31 jours (clé purgée) : aucun rappel');
const young = mk({ INC: [{ id: 'iyng1', who: 'a', txt: 'x', at: new Date(at(9).getTime() - 3 * 36e5).toISOString(), st: 'open' }] }), yctx = baseCtx();
const yr = N.planDue(young, at(9), yctx).filter((x) => x.type === 'incidentRappel');
yr.forEach((x) => yctx.sent.add(x.key));
assert(yr.length === 1 && N.planDue(young, at(9, 30), yctx).filter((x) => x.type === 'incidentRappel').length === 0, 'incident de 3 h : un seul rappel puis rien');
assert(N.planDue(mk({ T: [{ id: 9, l: 'Vieille', who: 'a', st: 'blocked', blockedAt: new Date(at(9).getTime() - 31 * 864e5).toISOString() }] }), at(9), baseCtx()).filter((x) => x.type === 'escalade').length === 0, 'tâche bloquée depuis 31 jours : pas de nouvelle escalade après la purge');

// (d) formation
doc = mk({ CERT: [{ p: 'a', n: 'SIMDUT', exp: '2026-12-30' }, { p: 'b', n: 'Premiers soins', exp: '2026-12-01' }, { p: 'a', n: 'Loin', exp: '2027-06-01' }] });
let d = N.planDue(doc, at(9), baseCtx());
const cs = d.filter((x) => /^cert/.test(x.type));
assert(cs.some((x) => x.type === 'certSoon' && x.uids[0] === 'A1' && x.data.self) && cs.some((x) => x.type === 'certSoon' && x.uids[0] === 'R1' && !x.data.self), 'formation bientôt : la personne et son responsable');
assert(cs.some((x) => x.type === 'certExp' && x.uids[0] === 'R1') && !cs.some((x) => x.type === 'certExp' && x.uids.includes('B1')), 'formation expirée : le responsable ; Bob sans compte ignoré');
assert(cs.length === 3 && !cs.some((x) => x.data.cert === 'Loin'), 'formation lointaine : rien');
assert(N.planDue(doc, at(9), baseCtx({ sent: new Set(cs.map((x) => x.key)) })).filter((x) => /^cert/.test(x.type)).length === 0, 'formation : dédoublonnée');
doc.CERT[0].exp = '2027-12-30';
assert(!N.planDue(doc, at(9), baseCtx()).some((x) => x.data.cert === 'SIMDUT'), 'renouvelée : plus d’alerte');

// (e) résumé
doc = mk({ T: [{ id: 1, l: 'A', who: 'a', st: 'done' }, { id: 2, l: 'B', who: 'a', st: 'todo' }, { id: 3, l: 'C', who: 'b', st: 'blocked' }, { id: 4, l: 'D', who: 'v', st: 'todo' }] });
assert(N.planDue(doc, at(17, 59), baseCtx()).filter((x) => x.type === 'resume').length === 0, 'résumé : pas avant 18 h (défaut)');
d = N.planDue(doc, at(18), baseCtx()).filter((x) => x.type === 'resume');
const sum = (u) => d.find((x) => x.uids.includes(u));
assert(sum('D1') && sum('D1').data.done === 1 && sum('D1').data.blocked === 1, 'résumé Direction : tout');
assert(sum('A1') && sum('A1').data.done === 1 && sum('A1').data.todo === 1 && sum('A1').data.blocked === 0, 'résumé Acteur : seulement ses tâches');
assert(sum('V1'), 'Visionneur : reçoit le résumé');
assert(N.planDue(doc, at(18), baseCtx()).filter((x) => x.type !== 'resume' && x.uids.includes('V1')).length === 0, 'Visionneur : rien d’autre');
doc.NOTIF.hrs[2] = '20:30';
assert(N.planDue(doc, at(20, 29), baseCtx()).every((x) => x.type !== 'resume') && N.planDue(doc, at(20, 30), baseCtx()).some((x) => x.type === 'resume'), 'résumé : heure du réglage');
assert(N.planDue(doc, at(21), baseCtx({ sent: new Set(['sum:2026-12-25:dir', 'sum:2026-12-25:a', 'sum:2026-12-25:b', 'sum:2026-12-25:r', 'sum:2026-12-25:v']) })).every((x) => x.type !== 'resume'), 'résumé : une fois par jour');

// Demande de congé (28 déc. 2026) : la décideuse (responsable direct relié, sinon Direction) est prévenue à la demande, le demandeur à la décision ; texte générique, jamais l'auteur du changement.
const cgAsk = { id: 'gz9', p: 'a', from: '2027-02-01', to: '2027-02-03', why: 'SECRET-MOTIF', st: 'ask', at: at(8).toISOString() };
const cg0 = mk(), cg1 = mk({ CONG: [cgAsk] }), cg2 = mk({ CONG: [Object.assign({}, cgAsk, { st: 'ok' })] }), cg3 = mk({ CONG: [Object.assign({}, cgAsk, { st: 'no', dwhy: 'SECRET-REFUS' })] });
o = N.planImmediate(cg0, cg1, baseCtx({ actor: 'A1' }));
assert(o.length === 1 && o[0].type === 'congeAsk' && o[0].uids.join() === 'R1' && !JSON.stringify(o).match(/SECRET|Alain|2027/), 'congé demandé : le responsable direct relié est prévenu, sans nom, date ni motif');
const bossFree = mk({ P: [{ id: 'a', n: 'Alain', role: 'Employé', site: 's', uid: 'A1' }], CONG: [cgAsk] }), bossFree0 = mk({ P: [{ id: 'a', n: 'Alain', role: 'Employé', site: 's', uid: 'A1' }] });
o = N.planImmediate(bossFree0, bossFree, baseCtx({ actor: 'A1' }));
assert(o.length === 1 && o[0].type === 'congeAsk' && o[0].uids.join() === 'D1', 'congé demandé sans responsable : la Direction est prévenue');
const bossGone = mk({ P: [{ id: 'r', n: 'Rita', role: 'Responsable', site: 's', ancien: true }, { id: 'a', n: 'Alain', role: 'Employé', site: 's', boss: 'r', uid: 'A1' }], CONG: [cgAsk] });
o = N.planImmediate(mk({ P: bossGone.P }), bossGone, baseCtx({ actor: 'A1' }));
assert(o.length === 1 && o[0].uids.join() === 'D1', 'congé demandé, responsable ancien employé : la Direction est prévenue');
o = N.planImmediate(cg1, cg2, baseCtx({ actor: 'R1' }));
assert(o.length === 1 && o[0].type === 'congeOk' && o[0].uids.join() === 'A1' && !JSON.stringify(o).match(/SECRET|Alain|2027/), 'congé accepté : le demandeur est prévenu, sans détail');
o = N.planImmediate(cg1, cg3, baseCtx({ actor: 'D1' }));
assert(o.length === 1 && o[0].type === 'congeNo' && o[0].uids.join() === 'A1' && !JSON.stringify(o).match(/SECRET/), 'congé refusé : le demandeur est prévenu, sans le motif');
o = N.planImmediate(cg2, cg3, baseCtx({ actor: 'R1' }));
assert(o.length === 1 && o[0].type === 'congeNo', 'congé accepté puis refusé : le demandeur est prévenu du refus');
assert(N.planImmediate(cg1, cg1, baseCtx()).length === 0 && N.planImmediate(cg2, cg2, baseCtx()).length === 0 && N.planImmediate(cg1, cg2, baseCtx({ actor: 'A1' })).length === 0, 'congé : sans changement, ou auteur = destinataire : rien (jamais deux fois)');
assert(N.planImmediate(cg0, cg1, baseCtx({ actor: 'A1', roleFor: () => null })).length === 0 && N.planImmediate(cg0, mk({ CONG: [Object.assign({}, cgAsk, { st: 'ok' })] }), baseCtx()).length === 0, 'congé : compte sans accès ou demande déjà décidée à l’arrivée : rien');
{
  const ps = require('fs').readFileSync(require('path').join(__dirname, '../server/lib/push.js'), 'utf8');
  assert(/MGMT_TYPES = \[[^\]]*'congeAsk', 'congeOk', 'congeNo'/.test(ps) && ps.includes('Une demande de congé attend votre décision.') && ps.includes('Votre demande de congé a été acceptée.') && ps.includes('Votre demande de congé a été refusée.') && ps.includes('Your leave request has been approved.'), 'push : types et textes génériques fr et en des congés');
}
// Balayage réel (base temporaire, envoi simulé) : table de mémoire, purge, non-reliés.
const now = new Date().toISOString();
const ins = (sql, ...a) => db.prepare(sql).run(...a);
const cols = db.prepare('PRAGMA table_info(users)').all().filter((c) => c.notnull && c.dflt_value === null && !c.pk).map((c) => c.name);
const mkUser = (id, lang) => { const v = { id, name: id, lang, createdAt: now }; const names = Object.keys(v).concat(cols.filter((c) => !(c in v))); ins('INSERT INTO users (' + names.join(',') + ') VALUES (' + names.map(() => '?').join(',') + ')', ...names.map((c) => (c in v ? v[c] : (typeof 0 === 'number' && /At$/.test(c) ? now : '')))); };
try {
  ['O1', 'E1'].forEach((u) => mkUser(u, 'fr'));
  ins('INSERT INTO activities (name, ownerId, active, createdAt) VALUES (?, ?, 1, ?)', 'Atelier', 'O1', now);
  const A = db.prepare('SELECT id FROM activities WHERE name = ?').get('Atelier').id;
  ['O1', 'E1'].forEach((u) => ins('INSERT INTO activity_members (activityId, userId, color, joinedAt, managementOn) VALUES (?, ?, ?, ?, 1)', A, u, '#fff', now));
  const D = mk({ P: [{ id: 'e', n: 'Eve', role: 'Employé', site: 's', uid: 'E1' }, { id: 'z', n: 'Zoe', role: 'Employé', site: 's' }], CERT: [{ p: 'e', n: 'SIMDUT', exp: '2026-12-26' }, { p: 'z', n: 'RCR', exp: '2026-12-26' }] });
  ins('INSERT INTO management_act_docs (userId, activityId, doc, version, updatedAt) VALUES (?, ?, ?, 1, ?)', 'O1', A, JSON.stringify(D), now);
  const calls = [], send = (u, t, dt) => calls.push({ u, t, dt });
  const r1 = N.runManagementNotif(at(9), { send });
  assert(r1.sent >= 1 && calls.some((c) => c.t === 'certSoon' && c.u.includes('E1') && c.dt.activityId === A), 'balayage : la personne reliée est notifiée');
  assert(!calls.some((c) => c.u.some((x) => !['O1', 'E1'].includes(x))), 'balayage : personne d’autre (fiche non reliée ignorée)');
  const n1 = calls.length;
  N.runManagementNotif(at(9, 10), { send });
  assert(calls.length === n1, 'balayage répété : dédoublonné par management_notif_log');
  assert(db.prepare('SELECT COUNT(*) n FROM management_notif_log WHERE activityId = ?').get(A).n === n1, 'management_notif_log : une ligne par envoi');
  assert(!db.prepare('SELECT dedupKey FROM management_notif_log').all().some((r) => /E1|O1/.test(r.dedupKey)), 'clés sans identifiant de compte');
  ins('UPDATE management_notif_log SET sentAt = ?', new Date(+at(9, 20) - 31 * 864e5).toISOString());
  N.runManagementNotif(at(9, 20), { send: () => {} });
  assert(db.prepare('SELECT COUNT(*) n FROM management_notif_log WHERE sentAt < ?').get(new Date(+at(9, 20) - 30 * 864e5).toISOString()).n === 0, 'entrées de plus de 30 jours purgées');
  ins('DELETE FROM activity_members WHERE userId = ?', 'E1');
  const c2 = []; ins('DELETE FROM management_notif_log');
  N.runManagementNotif(at(9), { send: (u, t) => c2.push(u) });
  assert(!c2.some((u) => u.includes('E1')), 'ancien membre : plus rien');
  ins('DELETE FROM activities WHERE id = ?', A);
  assert(db.prepare('SELECT COUNT(*) n FROM management_notif_log WHERE activityId = ?').get(A).n === 0, 'cascade avec l’activité');
  assert(typeof mg.put === 'function', 'management.js chargé');
} catch (e) { failed += 1; console.log('  FAIL balayage : ' + e.stack); }
// Historique du Rapport du jour (tâche 6) : instantané unique par jour, purge à 30 jours, taille, droits, PUT qui ne l'écrase pas.
const long = (c) => c.repeat(80), dayStr = '2026-12-25';
const hd = mk({ T: [{ id: 1, l: 'Faite', who: 'a', st: 'done', aheadH: 2 }, { id: 2, l: 'À faire', who: 'a', st: 'todo' }, { id: 3, l: 'Sans personne', who: '', st: 'todo' }, { id: 4, l: 'Bloquée', who: 'b', st: 'blocked', blockedAt: new Date(at(12) - 5 * 36e5).toISOString() }, { id: 5, l: 'À valider', who: 'a', st: 'pending' },
  { id: 6, l: 'Occurrence d’hier', who: 'a', st: 'todo', rid: 'x1', day: '2026-12-24' }, { id: 7, l: 'Occurrence du jour', who: 'a', st: 'todo', rid: 'x1', day: dayStr }, { id: 8, l: long('é') + ' Rita', who: 'r', st: 'todo', due: at(9).toISOString() }], INC: [{ id: 'i1', who: 'a', txt: 'SECRET', at: at(8).toISOString(), st: 'open' }, { id: 'i2', who: 'a', txt: 'x', at: at(8).toISOString(), st: 'done' }] });
assert(N.planHistory(hd, at(17, 59)) === null, 'historique : rien avant l’heure du résumé (18:00 par défaut)');
const h1 = N.planHistory(hd, at(18));
assert(h1 && h1.length === 1 && h1[0].day === dayStr, 'historique : instantané du jour à l’heure du résumé');
const s0 = h1[0];
assert(s0.n === 7 && s0.done === 1 && s0.todo === 4 && s0.pend === 1 && s0.blk === 1 && s0.nonAff === 1 && s0.adv === 1 && s0.late === 1 && s0.inc === 2, 'historique : compteurs (occurrence d’hier exclue, incident ouvert + blocage escaladé)');
assert(s0.und.length === 6 && s0.und.every((t) => t.length <= 60) && JSON.stringify(s0.und).indexOf('Alain') === -1, 'historique : titres tronqués à 60 caractères');
assert(Buffer.byteLength(JSON.stringify(s0), 'utf8') < 1500 && JSON.stringify(s0).indexOf('SECRET') === -1, 'historique : moins de 1,5 Ko, aucun contenu d’incident');
const bigT = []; for (let i = 0; i < 30; i++) bigT.push({ id: 100 + i, l: ('é' + i).padEnd(70, 'é'), who: 'a', st: 'todo' });
const bs = N.snapshot(mk({ T: bigT }), at(18));
assert(bs.und.length === 10 && Buffer.byteLength(JSON.stringify(bs), 'utf8') < 1500, 'historique : 10 titres au plus, taille bornée');
assert(N.planHistory(Object.assign({}, hd, { RJ: h1 }), at(19)) === null, 'historique : pas de second instantané le même jour (la clé est dans le document, donc aussi après un redémarrage)');
assert(N.planHistory(mk({ T: [] }), at(18)) === null, 'historique : aucune tâche, rien');
const old = []; for (let i = 0; i < 30; i++) old.push({ day: '2026-11-' + String(i + 1).padStart(2, '0'), done: 1, todo: 0, pend: 0, blk: 0, late: 0, inc: 0, nonAff: 0, adv: 0, n: 1 });
const h31 = N.planHistory(Object.assign({}, hd, { RJ: old }), at(18));
assert(h31.length === 30 && h31[29].day === dayStr && h31[0].day === '2026-11-02', 'historique : purge à 30 jours (la plus ancienne part)');
const noNotif = Object.assign({}, hd, { NOTIF: { on: {}, hrs: { 2: '20:00' } } });
assert(N.planHistory(noNotif, at(19, 59)) === null && N.planHistory(noNotif, at(20)) !== null && N.planDue(noNotif, at(20), baseCtx()).filter((x) => x.type === 'resume').length === 0, 'historique : suit l’heure du résumé, même si la notification est désactivée (réglage « Non »)');
const rs = N.planDue(hd, at(18), baseCtx()).filter((x) => x.type === 'resume' && x.uids.includes('D1'))[0];
assert(rs && Object.keys(rs.data).sort().join() === 'blocked,done,key,pending,todo', 'notification du résumé : compteurs seulement (aucun titre, aucun nom)');
try {
  mkUser('O3', 'fr'); mkUser('E3', 'fr');
  ins('INSERT INTO activities (name, ownerId, active, createdAt) VALUES (?, ?, 1, ?)', 'Atelier3', 'O3', now);
  const B = db.prepare('SELECT id FROM activities WHERE name = ?').get('Atelier3').id;
  ['O3', 'E3'].forEach((u) => ins('INSERT INTO activity_members (activityId, userId, color, joinedAt, managementOn) VALUES (?, ?, ?, ?, 1)', B, u, '#fff', now));
  const base = mk({ P: [{ id: 'e', n: 'Eve', role: 'Employé', site: 's', uid: 'E3' }, { id: 'a', n: 'Alain', role: 'Employé', site: 's' }, { id: 'b', n: 'Bob', role: 'Employé', site: 's' }], T: hd.T.slice(0, 5) });
  assert(mg.put('O3', B, JSON.parse(JSON.stringify(base)), 0, 'O3').ok, 'put initial');
  const r = N.runManagementHistory(at(18));
  assert(r.saved === 1, 'historique : enregistré dans le document par le minuteur');
  const v1 = mg.get('O3', B);
  assert(Array.isArray(v1.doc.RJ) && v1.doc.RJ.length === 1 && v1.version === 2, 'historique : doc.RJ posé, une version de plus');
  assert(N.runManagementHistory(at(18, 30)).saved === 0 && mg.get('O3', B).version === 2, 'redémarrage simulé : aucun second instantané le même jour');
  const withFake = JSON.parse(JSON.stringify(v1.doc)); withFake.RJ = [{ day: '2000-01-01', done: 9, todo: 9, pend: 0, blk: 0, late: 0, inc: 0, nonAff: 0, adv: 0, n: 9 }];
  const p = mg.put('O3', B, withFake, 2, 'O3');
  assert(p.ok && JSON.stringify(mg.get('O3', B).doc.RJ) === JSON.stringify(v1.doc.RJ), 'PUT de la Direction : doc.RJ du serveur conservé, jamais écrasé');
  const noRj = JSON.parse(JSON.stringify(v1.doc)); delete noRj.RJ;
  assert(mg.put('O3', B, noRj, p.version, 'O3').ok && mg.get('O3', B).doc.RJ.length === 1, 'PUT sans RJ (client qui ne l’envoie pas) : conservé');
  const full = mg.get('O3', B).doc;
  assert(mg.viewFor('dir', '', full).RJ.length === 1, 'viewFor : la Direction reçoit RJ');
  assert(!('RJ' in mg.viewFor('resp', 'e', full)) && !('RJ' in mg.viewFor('act', 'e', full)) && !('RJ' in mg.viewFor('vis', 'e', full)), 'viewFor : Responsable, Acteur et Visionneur ne reçoivent pas RJ');
  assert(30 * 1500 < mg.MAX_BYTES / 10, 'taille : 30 jours x 1,5 Ko = 45 Ko au plus (moins de 5 % de 1 Mo)');
  // Titres en octets : CJK, émojis, guillemets échappés ne dépassent jamais 1,5 Ko ; un RJ déjà stocké hors limite ne verrouille pas le PUT.
  for (const [nom, ch] of [['CJK', '漢'], ['émojis', '😀'], ['guillemets', '"'], ['barres', '\\']]) {
    const sn = N.snapshot(mk({ T: Array.from({ length: 12 }, (_, i) => ({ id: 300 + i, l: ch.repeat(80), who: 'a', st: 'todo' })) }), at(18));
    assert(Buffer.byteLength(JSON.stringify(sn), 'utf8') <= 1500 && (sn.und || []).every((t) => t.length > 0), 'instantané ' + nom + ' : 1,5 Ko au plus en octets');
    assert(!mg.put('O3', B, Object.assign(JSON.parse(JSON.stringify(mg.get('O3', B).doc)), {}), mg.get('O3', B).version, 'O3').error, 'put sain avant ' + nom);
  }
  const cur0 = mg.get('O3', B), badDoc = JSON.parse(JSON.stringify(cur0.doc));
  badDoc.RJ = [{ day: '2026-12-20', done: 1, todo: 0, pend: 0, blk: 0, late: 0, inc: 0, nonAff: 0, adv: 0, n: 1, und: ['x'.repeat(5000)] }, { day: 'n’importe quoi' }].concat(badDoc.RJ);
  ins('UPDATE management_act_docs SET doc = ? WHERE userId = ? AND activityId = ?', JSON.stringify(badDoc), 'O3', B);
  const pb = mg.put('O3', B, JSON.parse(JSON.stringify(cur0.doc)), cur0.version, 'O3');
  assert(pb.ok && mg.get('O3', B).doc.RJ.length === 1 && mg.get('O3', B).doc.RJ[0].day === dayStr, 'RJ hors limite déjà en base : le PUT de la Direction réussit, les jours invalides sont retirés');
  ins('DELETE FROM activities WHERE id = ?', B);
  assert(!db.prepare('SELECT 1 FROM management_act_docs WHERE activityId = ?').get(B), 'suppression de l’activité : le document (et son historique) est supprimé');
} catch (e) { failed += 1; console.log('  FAIL historique : ' + e.stack); }
// Fuseau : le même instant donne le même résultat que la machine soit en UTC ou à Toronto, heure d'été et d'hiver comprises (le résumé et l'instantané suivent America/Toronto).
{
  const { execFileSync } = require('child_process');
  const code = "const N=require('./server/lib/managementnotif');const doc={P:[],T:[{id:1,l:'a',who:'',st:'done'}],NOTIF:{on:{'2|0':1},hrs:{}}};const ctx={direction:['D1'],roleFor:()=>'dir',sent:new Set()};" +
    "const r=['2026-03-08T21:59:00Z','2026-03-08T22:00:00Z','2026-11-01T22:59:00Z','2026-11-01T23:00:00Z','2026-12-25T22:59:00Z','2026-12-25T23:00:00Z','2026-12-26T04:59:00Z'].map((i)=>{const d=new Date(i),h=N.planHistory(doc,d);return [i,N.planDue(doc,d,ctx).filter((x)=>x.type==='resume').length,h?h[0].day:null].join('|');});console.log(JSON.stringify(r));";
  const run = (tz) => execFileSync(process.execPath, ['-e', code], { cwd: require('path').join(__dirname, '..'), env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const a = run('UTC'), b = run('America/Toronto'), r = JSON.parse(a);
    assert(a === b, 'fuseau : même résultat avec TZ=UTC et TZ=America/Toronto');
    assert(r[0].split('|')[1] === '0' && r[1].split('|')[1] === '1' && r[2].split('|')[1] === '0' && r[3].split('|')[1] === '1', 'résumé 18:00 de Toronto : 22:00 UTC en heure d’été (8 mars), 23:00 UTC en heure d’hiver (1er nov.)');
    assert(r[4].split('|')[1] === '0' && r[5].split('|')[1] === '1' && r[5].split('|')[2] === '2026-12-25' && r[6].split('|')[2] === '2026-12-25', 'instantané : jour de Toronto (25 déc. jusqu’à minuit local), heure 18:00 locale');
  } catch (e) { failed += 1; console.log('  FAIL fuseau : ' + e.message); }
}
console.log(failed ? failed + ' échec(s)' : 'OK');
process.exit(failed ? 1 : 0);
