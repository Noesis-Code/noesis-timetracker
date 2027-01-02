// Test fonctionnel HTTP : Team x Chrono (2 janv. 2027) — options, lien tâche -> objectif, chrono sur une tâche, totaux par rôle, Loi 25.
// Usage : node test/management-chrono-test.js (serveur réel, données temporaires, aucun appel réseau).
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    process.env.NOESIS_DATA_DIR = s.dir;
    const db = require('../server/db');
    const { deleteAccountData } = require('../server/lib/accountdeletion');
    const merge = require('../public/js/management-merge.js');
    const ent = await newUser(s.base, 'cd', undefined, { accountType: 'entreprise' }), A = ent.activityId;
    const other = await newUser(s.base, 'co', undefined, { accountType: 'entreprise' }), O = other.activityId;
    const now = () => new Date().toISOString();
    // Membres ajoutés en base ; « fiche seule » = portée '-' (aucune catégorie, aucun chrono normal).
    const mk = async (tag, fiche) => {
      const u = await newUser(s.base, tag);
      db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt, managementOn) VALUES (?, ?, ?, ?, 1)').run(A, u.id, '#888', now());
      if (fiche) db.prepare("INSERT OR REPLACE INTO member_scopes (activityId, userId, categoryKey, addedBy, addedAt) VALUES (?, ?, '-', NULL, ?)").run(A, u.id, now());
      return u;
    };
    const uR = await mk('cr', true), uA = await mk('ca', true), uB = await mk('cb', false), uV = await mk('cv', true), uR2 = await mk('cs', true);
    const uX = await newUser(s.base, 'cx'); // pas membre
    const q = (id) => '/api/management?activityId=' + id;
    const baseDoc = (extra) => Object.assign({
      ENT: [{ id: 'e1', n: 'Boulangerie' }], SITES: { s1: { n: 'Centre', ent: 'e1' }, s2: { n: 'Banlieue', ent: 'e1' } }, VOC: { postes: ['Responsable', 'Vendeur'] },
      P: [{ id: 'n1', n: 'Marc', role: 'Responsable', site: 's1', boss: '', uid: uR.id }, { id: 'n2', n: 'Julie', role: 'Vendeur', site: 's1', boss: 'n1', uid: uA.id },
        { id: 'n3', n: 'Sam', role: 'Vendeur', site: 's1', boss: 'n1', uid: uB.id }, { id: 'n4', n: 'Vic', role: 'Vendeur', site: 's1', boss: 'n1', uid: uV.id, ro: 'vis' },
        { id: 'n6', n: 'Rita', role: 'Responsable', site: 's2', boss: '', uid: uR2.id }, { id: 'n5', n: 'Zoe', role: 'Vendeur', site: 's2', boss: 'n6' }],
      T: [{ id: 1, l: 'Ouvrir', site: 's1', who: 'n2', st: 'todo' }, { id: 2, l: 'Caisse', site: 's1', who: 'n3', st: 'todo' }, { id: 3, l: 'Livraison', site: 's2', who: 'n5', st: 'todo' },
        { id: 4, l: 'Inventaire', site: 's1', who: 'n3', co: ['n2'], st: 'todo' }, { id: 5, l: 'Fermer', site: 's1', who: 'n2', st: 'done' }],
      PERM: { resp: { create: 1, check: 1, reassign: 1, validate: 1, obj: 1 }, act: { create: 1, check: 1, reassign: 0, validate: 0, obj: 0 }, vis: { create: 0, check: 1, reassign: 0, validate: 0, obj: 0 } },
      ESC: { grp: 1, lv: {} }, NOTIF: { on: {}, hrs: {} },
    }, extra || {});
    const ver = async () => (await ent.c.get(q(A))).body.version;
    const putDoc = async (doc) => ent.c.put('/api/management', { activityId: A, doc, baseVersion: await ver() });
    assert((await putDoc(baseDoc())).status === 200, 'document de départ enregistré (option éteinte par défaut)');
    const op = (u, body) => u.c.post('/api/management/op', Object.assign({ activityId: A }, body));
    const start = (u, taskId) => u.c.post('/api/management/chrono/start', { activityId: A, taskId });
    const stop = (u) => u.c.post('/api/management/chrono/stop', { activityId: A });
    const view = async (u) => (await u.c.get(q(A))).body.doc;
    const running = (u) => db.prepare('SELECT * FROM running_timers WHERE userId = ?').get(u.id);
    const entries = (u) => db.prepare('SELECT * FROM time_entries WHERE userId = ? AND activityId = ? AND mgTaskId IS NOT NULL ORDER BY id').all(u.id, A);

    // ---- A. Option éteinte : tout est invisible et refusé ----
    let r = await start(uA, 1);
    assert(r.status === 403 && r.body.code === 'option_off', 'option éteinte : démarrage 403 option_off');
    r = await op(uA, { op: 'chrono.info' });
    assert(r.status === 403 && r.body.code === 'option_off', 'option éteinte : chrono.info 403 option_off');
    r = await op(ent, { op: 'task.obj', id: 1, obj: 1 });
    assert(r.status === 403 && r.body.code === 'option_off', 'option éteinte : task.obj 403 option_off');
    assert((await ent.c.get('/api/management/objectifs?activityId=' + A)).body.code === 'option_off', 'option éteinte : liste des objectifs 403 option_off');
    let dA = await view(uA);
    assert(!('TM' in dA) && !('CH' in dA) && !('OBJ' in dA), 'option éteinte : aucun total ni chrono dans la vue');

    // ---- B. Options : validation, Direction seulement ----
    for (const bad of [{ chrono: 2 }, { chrono: true }, { x: 1 }, [1], 'a']) assert((await putDoc(baseDoc({ OPT: bad }))).status === 400, 'OPT invalide refusée : ' + JSON.stringify(bad));
    assert((await putDoc(baseDoc({ OPT: { chrono: 1 } }))).status === 200, 'OPT { chrono: 1 } acceptée (Direction)');
    assert((await uR.c.put('/api/management', { activityId: A, doc: baseDoc({ OPT: { chrono: 0 } }), baseVersion: await ver() })).status === 403, 'un Responsable ne modifie pas les options (PUT 403)');
    assert((await view(ent)).OPT.chrono === 1, 'OPT relue par la Direction');

    // ---- C. Information (Loi 25) : serveur seulement ----
    r = await start(uA, 1);
    assert(r.status === 403 && r.body.code === 'chrono_info', 'sans information lue : démarrage refusé (chrono_info)');
    assert((await op(ent, { op: 'chrono.info' })).status === 403, 'Direction sans fiche : chrono.info 403');
    assert((await op(uV, { op: 'chrono.info' })).status === 403, 'Visionneur : chrono.info 403');
    const forged = baseDoc({ OPT: { chrono: 1 } }); forged.P[1].ci = '2026-01-01T00:00:00.000Z';
    assert((await putDoc(forged)).status === 200 && !(await view(ent)).P[1].ci, 'PUT de la Direction ne peut pas injecter ci');
    const ci = await op(uA, { op: 'chrono.info', ci: '2020-01-01T00:00:00.000Z' });
    const ciAt = ci.body && ci.body.doc && ci.body.doc.P.find((x) => x.id === 'n2').ci;
    assert(ci.status === 200 && ciAt && Math.abs(Date.parse(ciAt) - Date.now()) < 60000, 'chrono.info : instant posé par le serveur (valeur du client ignorée)');
    assert(!((await view(uA)).P.filter((x) => x.id !== 'n2').some((x) => 'ci' in x)), 'l’acceptation d’une personne n’est visible que d’elle-même');
    assert((await view(uR)).P.find((x) => x.id === 'n2').ci === undefined, 'le Responsable ne voit pas ci des autres');
    assert((await view(ent)).P.find((x) => x.id === 'n2').ci === ciAt, 'la Direction voit ci (document complet)');
    assert((await putDoc(baseDoc({ OPT: { chrono: 1 } }))).status === 200 && (await view(ent)).P[1].ci === ciAt, 'un PUT de la Direction conserve ci du serveur');
    await op(uB, { op: 'chrono.info' }); await op(uR, { op: 'chrono.info' });

    // ---- D. Lien tâche -> objectif ----
    const per = (act, cat) => db.prepare("INSERT INTO goal_periods (activityId, category, periodNumber, cycleIndex, periodIndexInCycle, startDate, endDate, createdAt) VALUES (?, ?, 1, 1, 1, '2000-01-01', '2099-12-31', ?)").run(act, cat, now()).lastInsertRowid;
    const wk = (pid, txt) => db.prepare('INSERT INTO goal_weekly (periodId, weekIndex, text, createdAt) VALUES (?, 1, ?, ?)').run(pid, txt, now()).lastInsertRowid;
    const cats = require('../server/lib/categories'); cats.addCategory(A, 'Pôle test');
    const POLE = db.prepare('SELECT key FROM activity_goal_categories WHERE activityId = ? AND parentKey IS NULL').get(A).key; cats.addCategory(A, 'Secteur test', POLE); const SECT = db.prepare('SELECT key FROM activity_goal_categories WHERE activityId = ? AND parentKey = ?').get(A, POLE).key; // l'objectif est rattaché à un SECTEUR : le temps doit remonter au pôle
    const pid = per(A, SECT), W = Number(wk(pid, 'Vendre 200 baguettes ' + 'x'.repeat(200)));
    const oid = Number(wk(per(O, 'entreprise'), 'Objectif d’une autre activité'));
    // La période couvre 2000-2099 : weekBoundsIn donne la semaine 1 = 2000 ; on force la semaine courante pour la liste.
    const goals = require('../server/lib/goals');
    const st0 = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10); // marge sur le fuseau du serveur (America/Toronto)
    db.prepare('UPDATE goal_periods SET startDate = ?, endDate = ? WHERE id = ?').run(st0, goals.weekBounds(st0, 1).end, pid);
    r = await ent.c.get('/api/management/objectifs?activityId=' + A);
    assert(r.status === 200 && r.body.objectifs.length === 1 && r.body.objectifs[0].id === W && Object.keys(r.body.objectifs[0]).sort().join() === 'id,l,p,pi,pn' && r.body.objectifs[0].p === POLE && r.body.objectifs[0].l.length <= 120, 'objectifs de la semaine : { id, l, p } seulement, intitulé tronqué');
    assert((await uR.c.get('/api/management/objectifs?activityId=' + A)).status === 200, 'Responsable avec le droit : liste des objectifs ouverte (employé de portée « - » compris)');
    assert((await uA.c.get('/api/management/objectifs?activityId=' + A)).status === 403 && (await uV.c.get('/api/management/objectifs?activityId=' + A)).status === 403 && (await uX.c.get('/api/management/objectifs?activityId=' + A)).status === 403, 'Acteur, Visionneur, non-membre : liste refusée');
    assert((await uA.c.get('/api/activities/' + A + '/goals/categories')).status === 403, 'l’employé « fiche seule » reste refusé sur les routes objectifs');
    assert((await op(uA, { op: 'task.obj', id: 1, obj: W })).status === 403, 'Acteur : task.obj refusé');
    assert((await op(ent, { op: 'task.obj', id: 1, obj: oid })).status === 404, 'objectif d’une autre activité : 404');
    assert((await op(ent, { op: 'task.obj', id: 1, obj: 99999 })).status === 404 && (await op(ent, { op: 'task.obj', id: 1, obj: 'abc' })).status === 400, 'objectif inexistant 404, invalide 400');
    assert((await op(ent, { op: 'task.obj', id: 999, obj: W })).status === 404, 'tâche inexistante : 404');
    assert((await op(uR2, { op: 'task.obj', id: 1, obj: W })).status === 403, 'Responsable hors équipe : task.obj hors périmètre 403');
    r = await op(ent, { op: 'task.obj', id: 1, obj: W });
    const ob = r.body.doc && r.body.doc.T.find((t) => t.id === 1).ob;
    assert(r.status === 200 && ob && ob.id === W && ob.p === POLE && ob.l.length <= 120 && ob.l.startsWith('Vendre 200'), 'Direction : task.obj copie { id, l (≤ 120), p } (pôle)');
    assert((await op(uR, { op: 'task.obj', id: 2, obj: W })).status === 200, 'Responsable (droit réassigner) : relie une tâche de son équipe');
    const f2 = baseDoc({ OPT: { chrono: 1 } }); f2.T[2].ob = { id: W, l: 'Faux', p: 'entreprise' }; f2.T[0].ob = { id: 1, l: 'Faux', p: 'x' };
    assert((await putDoc(f2)).status === 200, 'PUT avec ob forgé accepté mais ignoré');
    const dv = await view(ent);
    assert(!dv.T.find((t) => t.id === 3).ob && dv.T.find((t) => t.id === 1).ob.l.startsWith('Vendre') && dv.T.find((t) => t.id === 2).ob.id === W, 'PUT de la Direction ne peut ni injecter ni effacer ob');
    assert(!(await view(uA)).T.some((t) => t.id === 2), 'l’Acteur ne voit pas les tâches d’autrui');
    assert((await view(uA)).T.find((t) => t.id === 1).ob.l.startsWith('Vendre'), 'l’Acteur voit l’intitulé copié de sa tâche');
    r = await op(ent, { op: 'task.obj', id: 2, obj: null });
    assert(r.status === 200 && !r.body.doc.T.find((t) => t.id === 2).ob, 'task.obj null : lien retiré');
    const lg = (await view(ent)).LOG.filter((l) => /objectif/.test(l.w));
    assert(lg.length >= 1 && lg.every((l) => l.who && l.ts && !/Vendre/.test(l.w)), 'journal signé (auteur, instant serveur), sans l’intitulé de l’objectif');

    // ---- E. Démarrage : droits et règles ----
    assert((await start(uV, 1)).status === 403, 'Visionneur : démarrage 403');
    assert((await start(ent, 1)).status === 403, 'Direction sans fiche : démarrage 403');
    assert((await start(uX, 1)).status === 403, 'non-membre : démarrage 403');
    assert((await start(uA, 2)).status === 403, 'tâche d’autrui : 403');
    assert((await start(uA, 999)).status === 404, 'tâche inexistante : 404');
    assert((await start(uA, 5)).status === 400, 'tâche faite : refus');
    assert((await uA.c.post('/api/management/chrono/start', { activityId: O, taskId: 1 })).status === 403, 'autre activité (non membre) : 403');
    assert((await uA.c.post('/api/management/chrono/start', { taskId: 1 })).status === 400 && (await uA.c.post('/api/management/chrono/start', { activityId: A })).status === 400, 'paramètres manquants : 400');
    assert((await client(s.base).post('/api/management/chrono/start', { activityId: A, taskId: 1 })).status === 401, 'sans session : 401');
    assert((await uA.c.post('/api/timer/start', { activityId: A })).status === 403, 'employé « fiche seule » : /api/timer/start reste refusé');
    r = await start(uA, 1);
    assert(r.status === 200 && r.body.taskId === '1' && !running(uB), 'démarrage : 200');
    const run1 = running(uA);
    assert(run1.mgTaskId === '1' && run1.activityId === A && run1.goalCategory === POLE, 'running_timers : mgTaskId et pôle de l’objectif lié');
    r = await start(uA, 4);
    assert(r.status === 409 && r.body.code === 'chrono_running' && /déjà en cours/.test(r.body.error), 'un chrono déjà en cours : 409 avec message clair');
    assert(running(uA).startTime === run1.startTime && running(uA).mgTaskId === '1', '409 : le chrono existant n’est pas touché');
    assert((await stop(uB)).status === 400 && running(uA), 'seul le propriétaire arrête son chrono');
    assert((await ent.c.post('/api/management/chrono/stop', { activityId: A })).status === 403, 'Direction : arrêt 403');
    let cv = await view(uA);
    assert(cv.CH && cv.CH.t === '1' && cv.TM && Object.keys(cv.TM).length === 0, 'vue de l’employé : chrono en cours (CH), aucun total encore');
    // 90 minutes de travail : on recule le début du chrono.
    db.prepare('UPDATE running_timers SET startTime = ? WHERE userId = ?').run(new Date(Date.now() - 90 * 60000).toISOString(), uA.id);
    r = await stop(uA);
    assert(r.status === 200 && r.body.seconds >= 5400 && r.body.seconds < 5460 && !running(uA), 'arrêt : 200, chrono supprimé');
    let ea = entries(uA);
    assert(ea.length === 1 && ea[0].mgTaskId === '1' && ea[0].goalCategory === POLE && ea[0].activityId === A && ea[0].durationSeconds >= 5400, 'UNE ligne time_entries avec mgTaskId et pôle');
    assert((await stop(uA)).status === 400, 'arrêt sans chrono : 400');

    // ---- F. Chrono personnel déjà en cours, arrêt depuis le Chrono normal ----
    assert((await uB.c.post('/api/timer/start', { activityId: A })).status === 200, 'chrono personnel démarré (compte non « - »)');
    const pers = running(uB);
    r = await start(uB, 2);
    assert(r.status === 409 && running(uB).startTime === pers.startTime && running(uB).mgTaskId === null, 'chrono personnel en cours : 409, inchangé');
    assert((await uB.c.post('/api/timer/stop', {})).status === 200, 'chrono personnel arrêté');
    assert(db.prepare('SELECT COUNT(*) n FROM time_entries WHERE userId = ? AND mgTaskId IS NOT NULL').get(uB.id).n === 0, 'entrée personnelle : sans mgTaskId');
    assert((await start(uB, 2)).status === 200, 'démarrage sur la tâche 2 (compte non « - »)');
    db.prepare('UPDATE running_timers SET startTime = ? WHERE userId = ?').run(new Date(Date.now() - 30 * 60000).toISOString(), uB.id);
    r = await uB.c.post('/api/timer/stop', {});
    assert(r.status === 200, 'arrêt depuis le Chrono normal : 200 (' + r.status + ' ' + JSON.stringify(r.body).slice(0, 80) + ')');
    const eb = entries(uB);
    assert(eb.length === 1 && eb[0].mgTaskId === '2', 'arrêt depuis le Chrono normal : mgTaskId enregistré');

    // ---- G. Totaux par rôle ----
    // Tâche partagée 4 (Sam responsable, Julie en plus) : 40 min de Sam, 20 min de Julie.
    for (const [u, min] of [[uB, 40], [uA, 20]]) {
      assert((await start(u, 4)).status === 200, 'démarrage sur la tâche partagée');
      db.prepare('UPDATE running_timers SET startTime = ? WHERE userId = ?').run(new Date(Date.now() - min * 60000).toISOString(), u.id);
      assert((await stop(u)).status === 200, 'arrêt sur la tâche partagée');
    }
    // Bruit qui ne doit jamais compter : entrée ordinaire, autre activité avec mgTaskId identique.
    db.prepare("INSERT INTO time_entries (userId, activityId, note, startTime, endTime, durationSeconds, isoDate, dayOfWeek) VALUES (?, ?, '', ?, ?, 7200, '2026-12-01', 'mardi')").run(uA.id, A, now(), now());
    db.prepare("INSERT INTO time_entries (userId, activityId, note, startTime, endTime, durationSeconds, isoDate, dayOfWeek, mgTaskId) VALUES (?, ?, '', ?, ?, 7200, '2026-12-01', 'mardi', '1')").run(uA.id, O, now(), now());
    cv = await view(uA);
    assert(cv.TM['1'] === 90 && cv.TM['4'] === 20 && !cv.OBJ, 'Acteur : SES minutes seulement (tâche partagée : 20, pas 60), aucun agrégat d’objectif');
    const cb = await view(uB);
    assert(cb.TM['2'] === 30 && cb.TM['4'] === 40 && !cb.OBJ && !cb.TM['1'], 'autre Acteur : ses propres minutes');
    const cr = await view(uR);
    assert(cr.TM['1'] === 90 && cr.TM['4'] === 60 && cr.TM['2'] === 30, 'Responsable : total de l’équipe par tâche (60 = 40 + 20)');
    assert(cr.OBJ && cr.OBJ[W] && cr.OBJ[W].min === 90 && cr.OBJ[W].n === 1 && cr.OBJ[W].done === 0, 'Responsable : agrégat de l’objectif lié { min, n, done }');
    const cd = await view(ent);
    assert(cd.TM['1'] === 90 && cd.TM['4'] === 60 && cd.OBJ[W].min === 90, 'Direction : totaux de toutes les tâches');
    const out = await view(uR2);
    assert(Object.keys(out.TM || {}).length === 0 && !out.T.some((t) => [1, 2, 4].includes(t.id)) && (!out.OBJ || Object.keys(out.OBJ).length === 0), 'Responsable hors équipe : aucune tâche, aucun total, aucun objectif');
    assert(!JSON.stringify(cr).includes('startTime') && !JSON.stringify(cd).match(/"endTime"|"isoDate"/), 'aucune session individuelle ni heure de début/fin dans les vues');
    assert(!(await view(uV)).TM, 'Visionneur : aucun total');
    await op(ent, { op: 'task.set', id: 1, st: 'done' });
    assert((await view(ent)).OBJ[W].done === 1, 'agrégat : tâches faites comptées');
    await op(ent, { op: 'task.set', id: 1, st: 'todo' });
    // Le document ne reçoit jamais de minutes.
    const stored = JSON.parse(db.prepare('SELECT doc FROM management_act_docs WHERE activityId = ?').get(A).doc);
    assert(!('TM' in stored) && !('OBJ' in stored) && !('CH' in stored) && !JSON.stringify(stored.T).includes('"tm"'), 'document stocké : aucun total');
    const f3 = baseDoc({ OPT: { chrono: 1 } }); f3.TM = { 1: 9999 }; f3.OBJ = { 1: { min: 1 } }; f3.CH = { t: '1' };
    assert((await putDoc(f3)).status === 200 && !('TM' in JSON.parse(db.prepare('SELECT doc FROM management_act_docs WHERE activityId = ?').get(A).doc)), 'PUT : TM / OBJ / CH ne sont jamais enregistrés');
    await op(ent, { op: 'task.obj', id: 1, obj: W }); await op(uR, { op: 'task.obj', id: 1, obj: W }); // PUT f3 a gardé le lien (serveur) ; idempotent

    // ---- H. Objectif supprimé, tâche supprimée pendant un chrono, modules ----
    db.prepare('DELETE FROM goal_weekly WHERE id = ?').run(W);
    const cd2 = await view(ent);
    assert(cd2.OBJ && cd2.OBJ[W] && cd2.OBJ[W].gone === 1 && cd2.T.find((t) => t.id === 1).ob.l.startsWith('Vendre'), 'objectif supprimé : intitulé conservé, signalé gone (sans blocage)');
    assert((await putDoc(baseDoc({ OPT: { chrono: 1 } }))).status === 200, 'un objectif supprimé ne bloque pas les PUT');
    assert((await start(uA, 1)).status === 200, 'démarrage sur une tâche dont l’objectif a disparu');
    const fNo = baseDoc({ OPT: { chrono: 1 } }); fNo.T = fNo.T.filter((t) => t.id !== 1);
    assert((await putDoc(fNo)).status === 200, 'tâche supprimée pendant le chrono');
    assert((await start(uA, 1)).status === 404, 'démarrer sur la tâche supprimée : refusé');
    r = await stop(uA);
    assert(r.status === 200 && entries(uA).length === 3, 'chrono d’une tâche supprimée : arrêt propre, temps conservé');
    assert((await start(uA, 1)).status === 404, 'tâche supprimée : démarrage refusé');
    await putDoc(baseDoc({ OPT: { chrono: 1 } }));
    db.prepare('UPDATE activity_members SET managementOn = 0 WHERE activityId = ? AND userId = ?').run(A, uA.id);
    r = await start(uA, 1);
    assert(r.status === 403 && r.body.code === 'management_off', 'Team éteint : démarrage 403 management_off');
    db.prepare('UPDATE activity_members SET managementOn = 1 WHERE activityId = ? AND userId = ?').run(A, uA.id);
    assert(entries(uA).length === 3, 'temps déjà enregistrés conservés');
    const M = require('../server/lib/modules');
    const W2 = Number(wk(pid, 'Second objectif')); assert((await op(ent, { op: 'task.obj', id: 3, obj: W2 })).status === 200, 'lien posé avant l’extinction du module');
    const mods = M.getModules(ent.id), setMods = (m) => db.prepare('UPDATE users SET modules = ? WHERE id = ?').run(JSON.stringify(m), ent.id);
    setMods(Object.assign({}, mods, { roadmap: false }));
    assert(!M.isEnabled(ent.id, 'roadmap'), 'préparation : module Objectifs (roadmap) éteint');
    assert((await ent.c.get('/api/management/objectifs?activityId=' + A)).body.objectifs.length === 0, 'Objectifs éteint : aucun objectif listé');
    r = await op(ent, { op: 'task.obj', id: 2, obj: W2 });
    assert(r.status === 403 && r.body.code === 'module_off', 'Objectifs éteint : aucun nouveau lien (module_off)');
    assert((await view(ent)).T.find((t) => t.id === 3).ob.id === W2, 'Objectifs éteint : le lien déjà posé est conservé');
    setMods(mods);

    // ---- I. Loi 25 : export, suppression ----
    const exA = require('../server/lib/dataexport').buildUserExport(uA.id);
    assert(exA.timeEntries.filter((x) => x.mgTaskId && x.activityId === A).length === 3, 'export de l’employé : ses lignes de chrono Team (mgTaskId) y figurent');
    await putDoc(baseDoc({ OPT: { chrono: 1 } }));
    assert((await view(ent)).TM['4'] === 60, 'avant suppression : total de la tâche partagée 60');
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(uB.id));
    const after = await view(ent);
    assert(after.TM['4'] === 20 && !after.TM['2'], 'suppression du compte de l’employé : ses minutes disparaissent des totaux');
    assert(db.prepare('SELECT COUNT(*) n FROM time_entries WHERE userId = ?').get(uB.id).n === 0, 'ses lignes sont supprimées');

    // ---- J. Fusion 409 (management-merge.js) ----
    const srv = { P: [{ id: 'n2', n: 'Julie', uid: 'u2', ci: '2027-01-02T10:00:00.000Z' }], T: [{ id: 1, l: 'Ouvrir', ob: { id: 7, l: 'Vendre', p: 'entreprise' }, st: 'todo' }], OPT: { chrono: 1 }, TM: { 1: 30 }, OBJ: { 7: { min: 30, n: 1, done: 0 } }, CH: { t: '1', s: 'x' } };
    const loc = { P: [{ id: 'n2', n: 'Julie renommée' }], T: [{ id: 1, l: 'Ouvrir', st: 'todo' }], OPT: { chrono: 0 } };
    const mg = merge.mergeOwned(loc, srv, null);
    assert(mg.P[0].ci === srv.P[0].ci && mg.P[0].n === 'Julie renommée', 'fusion : ci repris du serveur, nom local gardé');
    assert(mg.T[0].ob && mg.T[0].ob.id === 7, 'fusion : ob repris du serveur (sans base)');
    assert(mg.OPT.chrono === 0, 'fusion : options de la Direction gardées (locales)');
    assert(mg.TM[1] === 30 && mg.OBJ[7].min === 30 && mg.CH.t === '1', 'fusion : totaux calculés repris du serveur');
    const bs = { P: [{ id: 'n2', n: 'Julie' }], T: [{ id: 1, l: 'Ouvrir', st: 'todo' }] };
    assert(merge.mergeOwned(loc, srv, bs).T[0].ob.id === 7, 'fusion à trois voies : ob du serveur quand la Direction ne l’a pas modifié');
    assert(!('ci' in merge.mergeOwned({ P: [{ id: 'n2', n: 'x', ci: '2020-01-01T00:00:00.000Z' }], T: [] }, { P: [{ id: 'n2' }], T: [] }, null).P[0]), 'fusion : un ci local sans équivalent serveur est retiré');
  } catch (e) {
    T.failed++; console.log('  FAIL exception : ' + (e && e.stack || e));
  } finally {
    s.stop();
  }
  console.log(`${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})();
