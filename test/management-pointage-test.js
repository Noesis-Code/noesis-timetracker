// Test fonctionnel HTTP : Team x Pointage Arrivée/Départ (2 janv. 2027) — option, rôles, un seul pointage ouvert, corrections avec motif, fuseau de Toronto, purge, suppression du compte, export.
// Usage : node test/management-pointage-test.js (serveur réel, données temporaires, aucun appel réseau).
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    process.env.NOESIS_DATA_DIR = s.dir;
    const db = require('../server/db');
    const mg = require('../server/lib/management');
    const { deleteAccountData } = require('../server/lib/accountdeletion');
    const { buildUserExport } = require('../server/lib/dataexport');
    const merge = require('../public/js/management-merge.js');
    const ent = await newUser(s.base, 'pd', undefined, { accountType: 'entreprise' }), A = ent.activityId;
    const now = () => new Date().toISOString();
    const mk = async (tag, fiche) => {
      const u = await newUser(s.base, tag);
      db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt, managementOn) VALUES (?, ?, ?, ?, 1)').run(A, u.id, '#888', now());
      if (fiche) db.prepare("INSERT OR REPLACE INTO member_scopes (activityId, userId, categoryKey, addedBy, addedAt) VALUES (?, ?, '-', NULL, ?)").run(A, u.id, now());
      return u;
    };
    const uR = await mk('pr', true), uA = await mk('pa', true), uB = await mk('pb', true), uV = await mk('pv', true), uR2 = await mk('ps', true), uZ = await mk('pz', true);
    const q = (id) => '/api/management?activityId=' + id;
    const baseDoc = (extra) => Object.assign({
      ENT: [{ id: 'e1', n: 'Boulangerie' }], SITES: { s1: { n: 'Centre', ent: 'e1' }, s2: { n: 'Banlieue', ent: 'e1' } }, VOC: { postes: ['Responsable', 'Vendeur'] },
      P: [{ id: 'n1', n: 'Marc', role: 'Responsable', site: 's1', boss: '', uid: uR.id }, { id: 'n2', n: 'Julie', role: 'Vendeur', site: 's1', boss: 'n1', uid: uA.id },
        { id: 'n3', n: 'Sam', role: 'Vendeur', site: 's1', boss: 'n1', uid: uB.id }, { id: 'n4', n: 'Vic', role: 'Vendeur', site: 's1', boss: 'n1', uid: uV.id, ro: 'vis' },
        { id: 'n6', n: 'Rita', role: 'Responsable', site: 's2', boss: '', uid: uR2.id }, { id: 'n5', n: 'Zoe', role: 'Vendeur', site: 's2', boss: 'n6', uid: uZ.id }],
      T: [{ id: 1, l: 'Ouvrir', site: 's1', who: 'n2', st: 'todo' }],
      PERM: { resp: { create: 1, check: 1, reassign: 1, validate: 1, obj: 1 }, act: { create: 1, check: 1, reassign: 0, validate: 0, obj: 0 }, vis: { create: 0, check: 1, reassign: 0, validate: 0, obj: 0 } },
      ESC: { grp: 1, lv: {} }, NOTIF: { on: {}, hrs: {} },
    }, extra || {});
    const ver = async () => (await ent.c.get(q(A))).body.version;
    const putDoc = async (doc) => ent.c.put('/api/management', { activityId: A, doc, baseVersion: await ver() });
    assert((await putDoc(baseDoc())).status === 200, 'document de départ enregistré (option éteinte par défaut)');
    const op = (u, body) => u.c.post('/api/management/op', Object.assign({ activityId: A }, body));
    const view = async (u) => (await u.c.get(q(A))).body.doc;
    const rowsOf = (d) => (d && d.PT ? d.PT.rows : []);
    const timers = () => db.prepare('SELECT COUNT(*) n FROM running_timers').get().n + db.prepare('SELECT COUNT(*) n FROM time_entries WHERE activityId = ?').get(A).n;
    const t0 = timers();

    // ---- A. Option éteinte : tout est invisible et refusé ----
    let r = await op(uA, { op: 'pointage.in' });
    assert(r.status === 403 && r.body.code === 'option_off', 'option éteinte : pointage.in 403 option_off');
    r = await op(uA, { op: 'pointage.info' });
    assert(r.status === 403 && r.body.code === 'option_off', 'option éteinte : pointage.info 403 option_off');
    r = await op(ent, { op: 'pointage.fix', id: 1, why: 'x' });
    assert(r.status === 403 && r.body.code === 'option_off', 'option éteinte : pointage.fix 403 option_off');
    assert(!('PT' in (await view(uA))) && !('PT' in (await view(ent))), 'option éteinte : aucun PT dans la vue');
    assert((await op(uA, { op: 'pointage.out' })).status === 409, 'option éteinte : départ sans pointage ouvert 409 (le départ n’est pas refusé par l’option)');

    // ---- B. Options : validation, Direction seulement ----
    for (const bad of [{ pointage: 2 }, { pointage: true }, { pointage: '1' }]) assert((await putDoc(baseDoc({ OPT: bad }))).status === 400, 'OPT invalide refusée : ' + JSON.stringify(bad));
    assert((await putDoc(baseDoc({ OPT: { pointage: 1 } }))).status === 200 && (await view(ent)).OPT.pointage === 1, 'OPT { pointage: 1 } acceptée (Direction)');
    assert((await uR.c.put('/api/management', { activityId: A, doc: baseDoc({ OPT: { pointage: 0 } }), baseVersion: await ver() })).status === 403, 'un Responsable ne modifie pas les options (PUT 403)');
    assert(Array.isArray((await view(ent)).PT.rows) && (await view(ent)).PT.rows.length === 0, 'option allumée : PT vide pour la Direction');

    // ---- C. Information (provisoire) : serveur seulement ----
    r = await op(uA, { op: 'pointage.in' });
    assert(r.status === 403 && r.body.code === 'pointage_info', 'sans information lue : pointage.in refusé (pointage_info)');
    assert((await op(ent, { op: 'pointage.info' })).status === 403, 'Direction sans fiche : pointage.info 403');
    assert((await op(uV, { op: 'pointage.info' })).status === 403, 'Visionneur : pointage.info 403');
    const forged = baseDoc({ OPT: { pointage: 1 } }); forged.P[1].pi = '2026-01-01T00:00:00.000Z'; forged.PT = { rows: [{ id: 9 }] };
    assert((await putDoc(forged)).status === 200 && !(await view(ent)).P[1].pi && !(await view(ent)).PT.rows.length, 'PUT de la Direction ne peut pas injecter pi ni PT');
    const pi = await op(uA, { op: 'pointage.info', pi: '2020-01-01T00:00:00.000Z' });
    const piAt = pi.body && pi.body.doc && pi.body.doc.P.find((x) => x.id === 'n2').pi;
    assert(pi.status === 200 && piAt && Math.abs(Date.parse(piAt) - Date.now()) < 60000, 'pointage.info : instant posé par le serveur (valeur du client ignorée)');
    assert(!((await view(uA)).P.filter((x) => x.id !== 'n2').some((x) => 'pi' in x)) && (await view(uR)).P.find((x) => x.id === 'n2').pi === undefined, 'l’acceptation d’une personne n’est visible que d’elle-même');
    assert((await view(ent)).P.find((x) => x.id === 'n2').pi === piAt, 'la Direction voit pi (document complet)');
    assert((await putDoc(baseDoc({ OPT: { pointage: 1 } }))).status === 200 && (await view(ent)).P[1].pi === piAt, 'un PUT de la Direction conserve pi du serveur');
    for (const u of [uB, uR, uR2, uZ]) await op(u, { op: 'pointage.info' });

    // ---- D. Arrivée, départ, un seul pointage ouvert ----
    const v0 = await ver();
    assert((await op(ent, { op: 'pointage.in' })).status === 403, 'Direction sans fiche : pointage.in 403');
    assert((await op(uV, { op: 'pointage.in' })).status === 403, 'Visionneur : pointage.in 403 (aucun pointage)');
    r = await op(uA, { op: 'pointage.in' });
    assert(r.status === 200 && r.body.PT.rows.length === 1 && r.body.PT.rows[0].p === 'n2' && !r.body.PT.rows[0].out && /^\d{4}-\d{2}-\d{2}$/.test(r.body.PT.rows[0].day), 'arrivée enregistrée (ligne ouverte, jour ISO)');
    assert(!('doc' in r.body), 'la réponse ne renvoie que la vue des pointages');
    r = await op(uA, { op: 'pointage.in' });
    assert(r.status === 409 && r.body.code === 'pointage_open', 'un seul pointage ouvert à la fois (409 pointage_open)');
    assert(db.prepare('SELECT COUNT(*) n FROM management_pointages WHERE userId = ?').get(uA.id).n === 1, 'le refus n’a rien ajouté');
    r = await op(uA, { op: 'pointage.out' });
    assert(r.status === 200 && r.body.PT.rows[0].out, 'départ enregistré');
    r = await op(uA, { op: 'pointage.out' });
    assert(r.status === 409 && r.body.code === 'pointage_none', 'départ sans pointage ouvert : 409 pointage_none');
    assert((await op(uA, { op: 'pointage.in' })).status === 200 && (await op(uA, { op: 'pointage.out' })).status === 200, 'nouvelle arrivée et nouveau départ le même jour');
    assert((await ver()) === v0, 'le document n’est ni réécrit ni versionné par un pointage');
    assert(timers() === t0, 'séparé du Chrono : aucune ligne running_timers ni time_entries');
    await op(uB, { op: 'pointage.in' }); await op(uB, { op: 'pointage.out' }); await op(uB, { op: 'pointage.in' }); // Sam : un pointage encore ouvert
    await op(uZ, { op: 'pointage.in' }); await op(uR, { op: 'pointage.in' });

    // ---- E. Lecture par rôle ----
    const who = (d) => Array.from(new Set(rowsOf(d).map((x) => x.p))).sort().join();
    assert(who(await view(uA)) === 'n2' && rowsOf(await view(uA)).length === 2, 'Acteur : seulement ses pointages');
    assert(who(await view(uR)) === 'n1,n2,n3', 'Responsable : son équipe et lui-même (pas l’autre site)');
    assert(who(await view(uR2)) === 'n5', 'Responsable d’un autre site : son équipe seulement');
    assert(who(await view(ent)) === 'n1,n2,n3,n5', 'Direction : tous');
    assert(!('PT' in (await view(uV))), 'Visionneur : aucun pointage');
    assert((await view(uA)).PT.rows.every((x) => Object.keys(x).sort().join() === 'day,fx,id,in,out,p'), 'la ligne ne contient ni identifiant de compte ni géolocalisation');
    assert(!JSON.stringify((await view(uR)).PT).includes(uA.id) && !JSON.stringify((await view(uA)).PT).includes(uB.id) && !JSON.stringify((await view(ent)).PT).includes(uR.id), 'aucun identifiant de compte dans les pointages');

    // ---- F. Corrections : Direction ou responsable direct, motif obligatoire ----
    const julie = rowsOf(await view(uA)).find((x) => x.out), samOpen = rowsOf(await view(uB)).find((x) => !x.out), zoe = rowsOf(await view(uZ))[0];
    const earlier = new Date(Date.parse(julie.in) - 3600e3).toISOString();
    assert((await op(uA, { op: 'pointage.fix', id: julie.id, in: earlier, why: 'oubli' })).status === 403, 'l’employé ne corrige pas son propre pointage (403)');
    assert((await op(uV, { op: 'pointage.fix', id: julie.id, in: earlier, why: 'x' })).status === 403, 'Visionneur : correction 403');
    assert((await op(uR2, { op: 'pointage.fix', id: julie.id, in: earlier, why: 'x' })).status === 403, 'Responsable d’un autre site : correction 403');
    assert((await op(uR, { op: 'pointage.fix', id: zoe.id, in: earlier, why: 'x' })).status === 403, 'Responsable : pas de correction hors de son équipe (403)');
    assert((await op(uR, { op: 'pointage.fix', id: julie.id, in: earlier })).status === 400 && (await op(uR, { op: 'pointage.fix', id: julie.id, in: earlier, why: '   ' })).status === 400, 'motif obligatoire (400)');
    assert((await op(uR, { op: 'pointage.fix', id: julie.id, in: 'pas une date', why: 'x' })).status === 400, 'heure invalide (400)');
    assert((await op(uR, { op: 'pointage.fix', id: julie.id, out: new Date(Date.parse(julie.in) - 1000).toISOString(), why: 'x' })).status === 400, 'départ avant l’arrivée (400)');
    assert((await op(uR, { op: 'pointage.fix', id: julie.id, in: new Date(Date.now() + 3600e3).toISOString(), why: 'x' })).status === 400, 'heure dans le futur (400)');
    assert((await op(uR, { op: 'pointage.fix', id: julie.id, why: 'x' })).status === 400, 'aucun changement (400)');
    assert((await op(uR, { op: 'pointage.fix', id: 99999, in: earlier, why: 'x' })).status === 404, 'pointage inexistant (404)');
    r = await op(uR, { op: 'pointage.fix', id: julie.id, in: earlier, why: 'Oubli de pointer à l’arrivée' });
    const fixed = r.body && r.body.PT && r.body.PT.rows.find((x) => x.id === julie.id);
    assert(r.status === 200 && fixed && fixed.in === earlier && fixed.fx.length === 1 && fixed.fx[0].by === 'Marc' && fixed.fx[0].why.startsWith('Oubli') && !isNaN(Date.parse(fixed.fx[0].at)), 'responsable direct : correction conservée (auteur, motif, date)');
    const stored = JSON.parse(db.prepare('SELECT fixes FROM management_pointages WHERE id = ?').get(julie.id).fixes)[0];
    assert(stored.bi === julie.in && stored.ai === earlier && stored.bo === julie.out && stored.ao === julie.out, 'l’avant et l’après sont conservés dans l’historique');
    assert(rowsOf(await view(uA)).find((x) => x.id === julie.id).fx.length === 1, 'l’employé voit la correction faite sur son pointage');
    const sIn = new Date(Date.now() - 7200e3).toISOString(), sOut = new Date(Date.now() - 3600e3).toISOString();
    r = await op(ent, { op: 'pointage.fix', id: samOpen.id, in: sIn, out: sOut, why: 'Départ non pointé' });
    assert(r.status === 200 && r.body.PT.rows.find((x) => x.id === samOpen.id).out, 'Direction : ferme un pointage ouvert avec motif');
    assert((await op(ent, { op: 'pointage.fix', id: samOpen.id, out: null, why: 'x' })).status === 400, 'un départ saisi ne s’efface pas');
    assert((await op(uB, { op: 'pointage.in' })).status === 200, 'après correction, un nouveau pointage peut s’ouvrir');
    const mrow = rowsOf(await view(uR)).find((x) => x.p === 'n1');
    assert((await op(uR, { op: 'pointage.fix', id: mrow.id, in: earlier, why: 'x' })).status === 403 && (await op(ent, { op: 'pointage.fix', id: mrow.id, in: earlier, why: 'Direction corrige le responsable' })).status === 200, 'un responsable sans responsable direct n’est corrigé que par la Direction');
    for (let i = 0; i < 25; i++) { const cur = rowsOf(await view(ent)).find((x) => x.id === julie.id); const e2 = new Date(Date.parse(cur.in) - 60e3).toISOString(); r = await op(ent, { op: 'pointage.fix', id: julie.id, in: e2, why: 'n' + i }); if (r.status !== 200) break; }
    assert(r.status === 400 && JSON.parse(db.prepare('SELECT fixes FROM management_pointages WHERE id = ?').get(julie.id).fixes).length === 20, 'au plus 20 corrections par pointage');

    // ---- G. Option éteinte après coup ----
    assert((await putDoc(baseDoc({ OPT: { pointage: 0 } }))).status === 200, 'option éteinte par la Direction');
    assert((await op(uA, { op: 'pointage.in' })).status === 403 && (await op(ent, { op: 'pointage.fix', id: julie.id, in: earlier, why: 'x' })).status === 403, 'option éteinte : arrivée et correction refusées');
    assert(!('PT' in (await view(ent))) && !('PT' in (await view(uA))), 'option éteinte : plus de PT');
    r = await op(uB, { op: 'pointage.out' });
    assert(r.status === 200, 'option éteinte : un départ reste permis (un pointage ouvert n’est jamais coincé)');
    assert((await putDoc(baseDoc({ OPT: { pointage: 1 } }))).status === 200 && rowsOf(await view(ent)).length > 0, 'rallumée : les pointages reviennent');
    db.prepare('UPDATE activity_members SET managementOn = 0 WHERE activityId = ? AND userId = ?').run(A, uA.id);
    r = await op(uA, { op: 'pointage.in' });
    assert(r.status === 403 && r.body.code === 'management_off', 'Team éteint : arrivée 403 management_off');
    db.prepare('UPDATE activity_members SET managementOn = 1 WHERE activityId = ? AND userId = ?').run(A, uA.id);
    assert((await ent.c.get('/api/activities/' + A + '/goals/categories')).status === 200 && (await uA.c.get('/api/activities/' + A + '/goals/categories')).status === 403, 'employé « fiche seule » : le pointage passe par /management, le reste lui reste fermé');

    // ---- H. Fuseau de Toronto autour de minuit (horloge injectée, appels directs) ----
    const clock = (iso) => mg.setPointageClock(() => new Date(iso));
    const dayRows = () => db.prepare('SELECT day, inAt, outAt FROM management_pointages WHERE userId = ? ORDER BY id').all(uZ.id);
    db.prepare('DELETE FROM management_pointages WHERE userId = ?').run(uZ.id);
    clock('2027-01-03T04:50:00Z'); // 23 h 50 le 2 janvier à Toronto (UTC-5), déjà le 3 en UTC
    assert(mg.op(uZ.id, A, 'pointage.in', {}).ok, 'arrivée à 23 h 50 (Toronto)');
    clock('2027-01-03T05:10:00Z'); // 00 h 10 le 3 janvier à Toronto
    assert(mg.op(uZ.id, A, 'pointage.out', {}).ok && dayRows()[0].day === '2027-01-02', 'départ après minuit : le pointage reste au jour d’arrivée (2 janvier, Toronto), pas le 3 UTC');
    assert(mg.op(uZ.id, A, 'pointage.in', {}).ok && dayRows()[1].day === '2027-01-03', 'arrivée à 00 h 10 : jour suivant à Toronto');
    mg.op(uZ.id, A, 'pointage.out', {});
    clock('2027-01-03T05:30:00Z'); // lundi 3 janvier 2027 = dimanche ; semaine du lundi 28 décembre 2026
    const pv = mg.viewFor('dir', '', mg.get(ent.id, A).doc, A).PT;
    assert(pv.day === '2027-01-03' && pv.wk === '2026-12-28', 'la semaine commence le lundi (jour et lundi à l’heure de Toronto)');
    assert(pv.rows.some((x) => x.day === '2027-01-02') && pv.rows.some((x) => x.day === '2027-01-03') && !pv.rows.some((x) => x.day === '2027-06-30' && x.out), 'vue : semaine en cours seulement (les jours hors semaine et fermés sont exclus)');
    clock('2027-07-01T03:30:00Z'); // 23 h 30 le 30 juin à Toronto (UTC-4, heure d'été)
    mg.op(uZ.id, A, 'pointage.in', {}); mg.op(uZ.id, A, 'pointage.out', {});
    assert(dayRows()[2].day === '2027-06-30', 'heure d’été : 03 h 30 UTC le 1er juillet = 30 juin à Toronto');
    mg.setPointageClock(null);

    // ---- I. Purge à 12 mois (temps injecté) ----
    db.prepare('DELETE FROM management_pointages').run();
    const ins = (day, out) => db.prepare('INSERT INTO management_pointages (activityId, ownerId, personId, userId, day, inAt, outAt, fixes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(A, ent.id, 'n2', uA.id, day, day + 'T15:00:00.000Z', out ? day + 'T23:00:00.000Z' : null, '[]');
    ins('2025-12-31', true); ins('2026-01-02', true); ins('2026-01-03', true); ins('2026-06-01', false); ins('2027-01-02', true);
    const nowP = new Date('2027-01-03T05:00:00Z'); // 3 janvier 2027, 00 h à Toronto : limite = 3 janvier 2026
    assert(mg.purgePointages(nowP) === 2, 'purge : deux lignes de plus de 12 mois supprimées');
    assert(db.prepare('SELECT day FROM management_pointages ORDER BY day').all().map((x) => x.day).join() === '2026-01-03,2026-06-01,2027-01-02', 'purge : la limite (12 mois pile) et les lignes plus récentes restent, y compris une ouverte');
    ins('2025-05-05', false);
    const src = require('fs').readFileSync(require('path').join(__dirname, '../server/lib/managementnotif.js'), 'utf8');
    assert(!/runManagementNotif[\s\S]*?purgePointages[\s\S]*?function startManagementNotif/.test(src.split('function startManagementNotif')[0].replace(/[\s\S]*function runManagementNotif/, 'runManagementNotif')), 'la purge n’est pas placée dans runManagementNotif (derrière le garde-fou push)');
    assert((src.match(/mg\.purgePointages\(\)/g) || []).length === 2 && /function startManagementNotif\(\) \{\n  try \{ mg\.purgePointages/.test(src), 'la purge tourne au démarrage et à chaque balayage, même sans push ni rappels');
    mg.purgePointages(nowP);
    assert(!db.prepare("SELECT 1 FROM management_pointages WHERE day = '2025-05-05'").get(), 'la purge supprime aussi une ligne ouverte de plus de 12 mois');
    assert(mg.purgePointages(nowP) === 0, 'purge idempotente');

    // ---- J. Fusion 409 (management-merge.js) ----
    const mgd = merge.mergeOwned({ P: [{ id: 'n2', n: 'Julie renommée' }], T: [], OPT: { pointage: 0 } }, { P: [{ id: 'n2', pi: '2027-01-02T10:00:00.000Z' }], T: [], OPT: { pointage: 1 }, PT: { day: 'x', rows: [] } }, null);
    assert(mgd.P[0].pi === '2027-01-02T10:00:00.000Z' && mgd.P[0].n === 'Julie renommée' && mgd.OPT.pointage === 0, 'fusion : pi repris du serveur, nom et option locaux gardés');
    assert(!('pi' in merge.mergeOwned({ P: [{ id: 'n2', pi: '2020-01-01T00:00:00.000Z' }], T: [] }, { P: [{ id: 'n2' }], T: [] }, null).P[0]), 'fusion : un pi local sans équivalent serveur est retiré');

    // ---- K. Export et suppression de compte ----
    ins('2027-01-01', true);
    const exA = buildUserExport(uA.id);
    assert(Array.isArray(exA.managementPointages) && exA.managementPointages.length >= 1 && exA.managementPointages.every((x) => x.userId === uA.id && Array.isArray(x.fixes)), 'export de l’employé : ses pointages avec l’historique des corrections');
    db.prepare("INSERT INTO management_pointages (activityId, ownerId, personId, userId, day, inAt, outAt, fixes) VALUES (?, ?, 'n3', ?, '2027-01-01', '2027-01-01T15:00:00.000Z', '2027-01-01T20:00:00.000Z', '[]')").run(A, ent.id, uB.id);
    assert(buildUserExport(uB.id).managementPointages.every((x) => x.userId === uB.id) && buildUserExport(ent.id).managementPointages.length >= 2, 'export : la Direction reçoit les pointages de son activité, l’employé seulement les siens');
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(uA.id));
    assert(db.prepare('SELECT COUNT(*) n FROM management_pointages WHERE userId = ?').get(uA.id).n === 0, 'suppression du compte de l’employé : ses pointages disparaissent');
    assert(db.prepare('SELECT COUNT(*) n FROM management_pointages WHERE userId = ?').get(uB.id).n === 1, 'les pointages des autres employés restent');
    assert(mg.get(ent.id, A).doc.P.some((x) => x.id === 'n2' && x.ancien), 'la fiche est conservée « ancien employé »');
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(ent.id));
    const heir = db.prepare('SELECT ownerId FROM activities WHERE id = ?').get(A).ownerId;
    assert(heir && db.prepare('SELECT COUNT(*) n FROM management_pointages WHERE activityId = ? AND ownerId = ?').get(A, heir).n >= 1, 'suppression du compte de la Direction : l’activité passe à l’héritier, les pointages le suivent');
    db.prepare('DELETE FROM activities WHERE id = ?').run(A);
    assert(db.prepare('SELECT COUNT(*) n FROM management_pointages WHERE activityId = ?').get(A).n === 0, 'suppression de l’activité : tous les pointages disparaissent (cascade)');
  } catch (e) {
    T.failed++; console.log('  FAIL exception : ' + (e && e.stack || e));
  } finally {
    s.stop();
  }
  console.log(`${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})();
