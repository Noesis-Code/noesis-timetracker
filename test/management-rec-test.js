// Tâches récurrentes et listes de contrôle du module Management (28 déc. 2026, tâche 5 du chantier Team).
// Usage : node test/management-rec-test.js (serveur réel, données temporaires, aucun appel réseau).
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

// Instant à midi UTC (sans ambiguïté de fuseau) : 2026-12-28 est un lundi (1).
const at = (day, h) => new Date(day + 'T' + String(h === undefined ? 12 : h).padStart(2, '0') + ':00:00Z');
const dayStr = (d) => d.toISOString().slice(0, 10);
const addD = (day, n) => dayStr(new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5));

(async () => {
  const s = await startServer();
  try {
    process.env.NOESIS_DATA_DIR = s.dir;
    const R = require('../server/lib/managementrec');
    const lib = require('../server/lib/management');
    const db = require('../server/db');

    // ---- Fonctions pures : planOccurrences ----
    const rec = (over) => Object.assign({ id: 'r1', l: 'Ouverture', who: 'n2', site: 's1', days: [], chk: [{ id: 'c1', l: 'Allumer' }, { id: 'c2', l: 'Caisse' }], on: true }, over || {});
    const base = (over) => Object.assign({ SITES: { s1: { n: 'Centre', ent: 'e1' } }, ENT: [{ id: 'e1', n: 'E' }], P: [{ id: 'n2', n: 'Julie', site: 's1' }], T: [], REC: [rec()] }, over || {});
    let d = base();
    let plan = R.planOccurrences(d, at('2026-12-28'));
    assert(plan.length === 1 && plan[0].day === '2026-12-28' && plan[0].task.id === 'or1_2026-12-28' && plan[0].task.who === 'n2' && plan[0].task.chk.length === 2 && plan[0].task.chk.every((c) => c.d === false), 'tous les jours : une occurrence avec ses points à cocher');
    assert(!d.T.length, 'planOccurrences est pure (aucune mutation)');
    const mon = '2026-12-28'; // lundi
    d = base({ REC: [rec({ days: [1, 3] })] });
    assert(R.planOccurrences(d, at(mon)).length === 1 && R.planOccurrences(d, at('2026-12-29')).length === 0 && R.planOccurrences(d, at('2026-12-30')).length === 1, 'jours choisis : lundi et mercredi seulement');
    d = base({ REC: [rec({ days: [0] })] });
    assert(R.planOccurrences(d, at('2027-01-03')).length === 1 && R.planOccurrences(d, at(mon)).length === 0, 'dimanche = 0');
    d = base({ REC: [rec({ on: false })] });
    assert(R.planOccurrences(d, at(mon)).length === 0, 'modèle désactivé : rien');
    // Idempotence : double appel, redémarrage simulé (le document stocké est relu), même jour.
    d = base();
    assert(R.apply(d, at(mon)).created === 1 && d.T.length === 1 && d.RGEN.r1 === mon, 'apply crée et mémorise le jour (RGEN)');
    assert(R.apply(d, at(mon, 15)).created === 0 && d.T.length === 1, 'double appel : aucun doublon');
    const reloaded = JSON.parse(JSON.stringify(d));
    assert(R.apply(reloaded, at(mon, 20)).created === 0 && reloaded.T.length === 1, 'redémarrage simulé (document relu) : aucun doublon');
    d.T.length = 0; // la Direction supprime l'occurrence du jour : elle ne revient pas
    assert(R.apply(d, at(mon, 16)).created === 0 && d.T.length === 0, 'occurrence supprimée : jamais regénérée le même jour');
    // Même sans RGEN (document ancien ou perdu), la clé (rid, jour) évite le doublon.
    const noGen = JSON.parse(JSON.stringify(reloaded)); delete noGen.RGEN;
    assert(R.apply(noGen, at(mon)).created === 0 && noGen.T.length === 1, 'sans RGEN : la clé (modèle, jour) suffit');
    // Jours manqués : seul le jour courant.
    d = base(); R.apply(d, at(mon));
    assert(R.apply(d, at(addD(mon, 5))).created === 1 && d.T.length === 2, 'serveur arrêté 5 jours : une seule occurrence (jour courant), pas de rattrapage');
    // Changement de modèle : le titre change pour les jours suivants, pas pour l'occurrence déjà créée.
    d = base(); R.apply(d, at(mon));
    d.REC[0].l = 'Ouverture 2'; d.REC[0].chk.push({ id: 'c3', l: 'Alarme' });
    R.apply(d, at(addD(mon, 1)));
    const o1 = d.T.find((t) => t.day === mon), o2 = d.T.find((t) => t.day === addD(mon, 1));
    assert(o1.l === 'Ouverture' && o1.chk.length === 2 && o2.l === 'Ouverture 2' && o2.chk.length === 3, 'changement de modèle : seul le jour suivant en tient compte');
    // Employé parti : tâche non affiliée.
    d = base({ P: [{ id: 'n2', n: 'Julie', site: 's1', ancien: true }] });
    assert(R.planOccurrences(d, at(mon))[0].task.who === '', 'employé ancien : occurrence sans personne');
    // Modèle supprimé : sa mémoire RGEN disparaît ; ses occurrences restent jusqu'à l'archivage.
    d = base(); R.apply(d, at(mon)); d.REC = [];
    R.apply(d, at(addD(mon, 1)));
    assert(!d.RGEN && d.T.length === 1, 'modèle supprimé : RGEN nettoyé, occurrence gardée');
    // Archivage à 14 jours (compact) et purge des plus anciennes (500).
    d = base();
    R.apply(d, at(mon));
    d.T[0].st = 'done'; d.T[0].doneAt = '2026-12-28T15:00:00.000Z'; d.T[0].doneBy = 'Julie'; d.T[0].chk[0].d = true;
    R.apply(d, at(addD(mon, 13)));
    assert(d.T.some((t) => t.day === mon) && !d.ARCH, 'à 13 jours : encore dans T');
    R.apply(d, at(addD(mon, 15)));
    assert(!d.T.some((t) => t.day === mon) && d.ARCH.length === 1 && JSON.stringify(d.ARCH[0]) === JSON.stringify({ rid: 'r1', day: mon, done: true, chkDone: 1, chkTotal: 2, who: 'n2', by: 'Julie', at: '2026-12-28T15:00:00.000Z' }), 'à 15 jours : archivée en forme compacte (qui, quand, 1/2 points)');
    assert(R.validate(d, () => true, () => true) === null, 'document avec ARCH valide');

    // ---- Taille : 50 modèles x 20 points sur 90 jours, tout coché (pire cas) ----
    const big = { SITES: { s1: { n: 'C', ent: '' } }, P: [{ id: 'n2', n: 'Julie', site: 's1' }], T: [], LOG: Array.from({ length: 500 }, (_, i) => ({ d: '2026-12-01', t: '10:00', ts: '2026-12-01T10:00:00.000Z', who: 'Direction', w: 'Tâche « x » créée numéro ' + i + ' '.repeat(120), a: 'ajout', k: 'Tâches', b: '', f: '' })),
      REC: Array.from({ length: 50 }, (_, i) => rec({ id: 'm' + i, l: 'Modèle numéro ' + i + ' avec un titre assez long', chk: Array.from({ length: 20 }, (_, j) => ({ id: 'c' + j, l: 'Point de contrôle numéro ' + j + ' assez détaillé' })) })) };
    assert(R.validate(big, () => true, () => true) === null, '50 modèles de 20 points : valides');
    let maxBytes = 0, maxArch = 0;
    for (let k = 0; k < 90; k++) {
      const day = addD('2026-10-01', k);
      R.apply(big, at(day));
      big.T.filter((t) => t.day === day).forEach((t) => { t.st = 'done'; t.doneAt = day + 'T20:00:00.000Z'; t.doneBy = 'Julie Tremblay'; t.chk.forEach((c) => { c.d = true; c.by = 'Julie Tremblay'; c.at = day + 'T19:00:00.000Z'; }); });
      maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(big), 'utf8')); maxArch = Math.max(maxArch, (big.ARCH || []).length);
    }
    assert(maxBytes < lib.MAX_BYTES, 'taille maîtrisée : 90 jours, 50 modèles x 20 points, document toujours < 1 Mo (max ' + Math.round(maxBytes / 1024) + ' Ko)');
    assert(maxArch <= R.MAX_ARCH && big.ARCH.length === R.MAX_ARCH, 'archive plafonnée à ' + R.MAX_ARCH + ' entrées (les plus anciennes purgées)');
    assert(big.T.some((t) => t.day === addD('2026-10-01', 89)) && R.validate(big, () => true, () => true) === null, 'les occurrences du jour restent et le document reste valide');
    // Cas courant : 5 modèles de 5 points.
    const small = { P: [], T: [], REC: Array.from({ length: 5 }, (_, i) => rec({ id: 'm' + i, who: '', chk: Array.from({ length: 5 }, (_, j) => ({ id: 'c' + j, l: 'Point ' + j })) })) };
    for (let k = 0; k < 90; k++) R.apply(small, at(addD('2026-10-01', k)));
    assert(small.T.length === 5 * 15 && small.ARCH.length === 5 * 75 && Buffer.byteLength(JSON.stringify(small), 'utf8') < 200 * 1024, 'cas courant : 15 jours gardés dans T, le reste archivé, document < 200 Ko');

    // ---- Validation serveur ----
    const ok = () => ({ SITES: { s1: { n: 'C' } }, P: [{ id: 'n2', n: 'J', site: 's1' }], REC: [rec()], T: [] });
    const v = (x) => R.validate(x, (k) => k === 's1', (id) => id === 'n2');
    assert(v(ok()) === null, 'REC valide');
    let x = ok(); x.REC[0].l = ''; assert(v(x), 'titre vide refusé');
    x = ok(); x.REC[0].l = 'a'.repeat(81); assert(v(x), 'titre de plus de 80 caractères refusé');
    x = ok(); x.REC[0].days = [7]; assert(v(x), 'jour 7 refusé');
    x = ok(); x.REC[0].days = [1, 1]; assert(v(x), 'jour en double refusé');
    x = ok(); x.REC[0].chk = Array.from({ length: 21 }, (_, i) => ({ id: 'c' + i, l: 'x' })); assert(v(x), '21 points refusés');
    x = ok(); x.REC[0].chk = [{ id: 'c1', l: 'a' }, { id: 'c1', l: 'b' }]; assert(v(x), 'point en double refusé');
    x = ok(); x.REC = Array.from({ length: 51 }, (_, i) => rec({ id: 'm' + i })); assert(v(x), '51 modèles refusés');
    x = ok(); x.REC.push(rec()); assert(v(x), 'identifiant de modèle en double refusé');
    x = ok(); x.REC[0].who = 'zz'; assert(v(x), 'personne inexistante refusée');
    x = ok(); x.REC[0].site = 'zz'; assert(v(x), 'site inexistant refusé');
    x = ok(); x.REC[0].on = 'oui'; assert(v(x), 'on non booléen refusé');
    x = ok(); x.T = [{ id: 'a', rid: 'r1', day: mon }, { id: 'b', rid: 'r1', day: mon }]; assert(v(x), 'deux occurrences (modèle, jour) refusées');
    x = ok(); x.T = [{ id: 'a', rid: 'r1', day: 'lundi' }]; assert(v(x), 'jour invalide refusé');
    x = ok(); x.T = [{ id: 'a', chk: [{ id: 'c1', l: 'x', d: 'oui' }] }]; assert(v(x), 'état de point non booléen refusé');

    // ---- HTTP : droits, coche côté serveur, vue par rôle, génération dans put/op ----
    const ent = await newUser(s.base, 'rce', undefined, { accountType: 'entreprise' });
    const A = ent.activityId, q = '/api/management?activityId=' + A;
    const mk = async (tag) => { const u = await newUser(s.base, tag); db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(A, u.id, '#888', new Date().toISOString()); return u; };
    const uR = await mk('rcr'), uA = await mk('rca'), uB = await mk('rcb'), uV = await mk('rcv');
    const today = R.dayOf(new Date()), wd = R.weekdayOf(today);
    const doc0 = () => ({ ENT: [{ id: 'e1', n: 'Boulangerie' }], SITES: { s1: { n: 'Centre', ent: 'e1' } }, VOC: { postes: ['Responsable', 'Vendeur'] },
      P: [{ id: 'n1', n: 'Marc', role: 'Responsable', site: 's1', boss: '', uid: uR.id }, { id: 'n2', n: 'Julie', role: 'Vendeur', site: 's1', boss: 'n1', uid: uA.id }, { id: 'n3', n: 'Sam', role: 'Vendeur', site: 's1', boss: 'n1', uid: uB.id }, { id: 'n4', n: 'Vic', role: 'Vendeur', site: 's1', boss: 'n1', uid: uV.id, ro: 'vis' }],
      T: [], LOG: [], PERM: { resp: { create: 1, check: 1, reassign: 1, validate: 1, obj: 1 }, act: { create: 1, check: 1, reassign: 0, validate: 0, obj: 0 }, vis: { create: 0, check: 1, reassign: 0, validate: 0, obj: 0 } },
      REC: [rec({ id: 'ouv', l: 'Ouverture', who: 'n2', days: [wd] }), rec({ id: 'fer', l: 'Fermeture', who: 'n3', days: [] }), rec({ id: 'aut', l: 'Autre jour', who: 'n2', days: [(wd + 3) % 7] })] });
    const put = (doc, ver, u) => (u || ent).c.put('/api/management', { activityId: A, doc, baseVersion: ver });
    let r0 = await put(doc0(), 0);
    assert(r0.status === 200, 'PUT de la Direction avec modèles récurrents accepté');
    let g = await ent.c.get(q);
    const occ = g.body.doc.T.filter((t) => t.rid);
    assert(occ.length === 2 && occ.some((t) => t.rid === 'ouv' && t.day === today) && occ.some((t) => t.rid === 'fer') && !occ.some((t) => t.rid === 'aut'), 'le PUT génère les occurrences du jour (modèles du jour seulement)');
    assert(g.body.doc.RGEN && g.body.doc.RGEN.ouv === today, 'RGEN posé par le serveur');
    // Un second PUT (même document, version à jour) ne duplique rien.
    const ver1 = g.body.version;
    const same = JSON.parse(JSON.stringify(g.body.doc)); delete same.RGEN;
    assert((await put(same, ver1)).status === 200, 'PUT de relecture accepté');
    g = await ent.c.get(q);
    assert(g.body.doc.T.filter((t) => t.rid).length === 2, 'PUT répété : aucun doublon');
    // Client malveillant : RGEN / ARCH envoyés sont ignorés (le serveur reprend les siens).
    const forged = JSON.parse(JSON.stringify(g.body.doc)); forged.RGEN = { ouv: '2000-01-01' }; forged.ARCH = [{ rid: 'x', day: '2020-01-01', done: true, chkDone: 0, chkTotal: 0 }];
    assert((await put(forged, g.body.version)).status === 200, 'PUT avec RGEN/ARCH forgés accepté (ignorés)');
    g = await ent.c.get(q);
    assert(g.body.doc.RGEN.ouv === today && !g.body.doc.ARCH, 'RGEN et ARCH forgés ignorés');
    // Minuteur : runRecurring est idempotent (redémarrage).
    const vBefore = (await ent.c.get(q)).body.version;
    lib.runRecurring(new Date()); lib.runRecurring(new Date());
    assert((await ent.c.get(q)).body.version === vBefore, 'runRecurring répété : aucune écriture, aucun doublon');
    // Un nouveau modèle ajouté puis le minuteur : généré une fois.
    const d2 = JSON.parse(JSON.stringify(g.body.doc)); delete d2.RGEN; d2.REC.push(rec({ id: 'neuf', l: 'Neuf', who: 'n3', days: [] }));
    // (le PUT génère déjà « neuf » ; on vérifie qu'un appel du minuteur derrière ne le double pas)
    assert((await put(d2, g.body.version)).status === 200, 'ajout d’un modèle');
    lib.runRecurring(new Date());
    g = await ent.c.get(q);
    assert(g.body.doc.T.filter((t) => t.rid === 'neuf').length === 1, 'nouveau modèle : une seule occurrence après PUT + minuteur');

    // Points : coche par le serveur (auteur, instant), droits comme task.set.
    const opx = (u, body) => u.c.post('/api/management/op', { activityId: A, ...body });
    const oOuv = 'oouv_' + today, oFer = 'ofer_' + today;
    let c1 = await opx(uA, { op: 'task.chk', id: oOuv, pid: 'c1', d: true });
    assert(c1.status === 200, 'Acteur : coche un point de sa tâche');
    const pt = c1.body.doc.T.find((t) => t.id === oOuv).chk.find((c) => c.id === 'c1');
    assert(pt.d === true && pt.by === 'Julie' && /^\d{4}-/.test(pt.at) && Math.abs(Date.now() - Date.parse(pt.at)) < 60000, 'by (nom de la fiche) et at posés par le serveur');
    const forgedOp = await opx(uA, { op: 'task.chk', id: oOuv, pid: 'c2', d: true, by: 'Quelqu’un d’autre', at: '2001-01-01T00:00:00.000Z' });
    const pt2 = forgedOp.body.doc.T.find((t) => t.id === oOuv).chk.find((c) => c.id === 'c2');
    assert(pt2.by === 'Julie' && pt2.at !== '2001-01-01T00:00:00.000Z', 'auteur et instant du client ignorés');
    assert((await opx(uB, { op: 'task.chk', id: oOuv, pid: 'c1', d: false })).status === 403, 'Acteur : la tâche d’un collègue est refusée (403)');
    assert((await opx(uV, { op: 'task.chk', id: oFer, pid: 'c1', d: true })).status === 403, 'Visionneur : 403');
    assert((await opx(uA, { op: 'task.chk', id: oOuv, pid: 'zz', d: true })).status === 404, 'point inconnu : 404');
    assert((await opx(uA, { op: 'task.chk', id: oOuv, pid: 'c1', d: 'x' })).status === 400, 'état invalide : 400');
    assert((await opx(uR, { op: 'task.chk', id: oFer, pid: 'c1', d: true })).status === 200, 'Responsable : coche dans son équipe');
    const dirChk = await opx(ent, { op: 'task.chk', id: oOuv, pid: 'c1', d: false });
    assert(dirChk.status === 200 && !('by' in dirChk.body.doc.T.find((t) => t.id === oOuv).chk[0]), 'Direction : décoche, by/at effacés');
    const logN = (await ent.c.get(q)).body.doc.LOG.length;
    await opx(uA, { op: 'task.chk', id: oOuv, pid: 'c1', d: true });
    assert((await ent.c.get(q)).body.doc.LOG.length === logN, 'cocher un point n’alourdit pas le journal');
    // Tâche faite : qui et quand.
    const done = await opx(uA, { op: 'task.set', id: oOuv, st: 'done' });
    const tdone = done.body.doc.T.find((t) => t.id === oOuv);
    assert(tdone.st === 'done' && tdone.doneBy === 'Julie' && /^\d{4}-/.test(tdone.doneAt), 'occurrence faite : doneBy et doneAt posés par le serveur');
    assert((await opx(uA, { op: 'task.set', id: oOuv, st: 'todo' })).body.doc.T.find((t) => t.id === oOuv).doneBy === undefined, 'rouverte : doneBy effacé');
    // PUT de la Direction : un point coché à la main reçoit l'auteur et l'instant du serveur ; ceux d'un point déjà posé sont gardés.
    g = await ent.c.get(q);
    const d3 = JSON.parse(JSON.stringify(g.body.doc)), tf = d3.T.find((t) => t.id === 'oneuf_' + today);
    tf.chk[0].d = true; tf.chk[0].by = 'Faux'; tf.chk[0].at = '2001-01-01T00:00:00.000Z';
    const kept = d3.T.find((t) => t.id === oOuv).chk.find((c) => c.d); const keptBy = kept.by, keptAt = kept.at; kept.by = 'Faux2'; kept.at = '2002-02-02T00:00:00.000Z';
    assert((await put(d3, g.body.version)).status === 200, 'PUT avec points cochés');
    g = await ent.c.get(q);
    const tf2 = g.body.doc.T.find((t) => t.id === 'oneuf_' + today).chk[0], k2 = g.body.doc.T.find((t) => t.id === oOuv).chk.find((c) => c.d);
    assert(tf2.by === 'Direction' || tf2.by !== 'Faux', 'PUT : by du client remplacé par celui du serveur') ;
    assert(tf2.at !== '2001-01-01T00:00:00.000Z' && k2.by === keptBy && k2.at === keptAt, 'PUT : instant du serveur ; point déjà posé inchangé');
    // Vue par rôle : REC, RGEN, ARCH jamais pour un employé ; l'Acteur voit ses occurrences seulement.
    const av = (await uA.c.get(q)).body.doc, rv = (await uR.c.get(q)).body.doc, dv = (await ent.c.get(q)).body.doc;
    assert(!('REC' in av) && !('RGEN' in av) && !('ARCH' in av) && !('REC' in rv) && !('RGEN' in rv) && !('ARCH' in rv), 'Acteur et Responsable : ni REC, ni RGEN, ni ARCH');
    assert(av.T.every((t) => t.who === 'n2') && av.T.some((t) => t.rid === 'ouv') && !av.T.some((t) => t.rid === 'fer'), 'Acteur : ses occurrences seulement');
    assert(Array.isArray(dv.REC) && dv.REC.length === 4 && dv.RGEN, 'Direction : tout');
    // Notification : aucune pour une occurrence générée.
    const N = require('../server/lib/managementnotif');
    const nb = { P: dv.P, T: [] }, na = { P: dv.P, T: [{ id: 'oouv_x', rid: 'ouv', day: today, l: 'Ouverture', who: 'n2', st: 'todo' }] };
    assert(N.planImmediate(nb, na, { direction: [], roleFor: () => 'act' }).length === 0, 'occurrence générée : aucune notification d’assignation');
    // Fusion à trois voies (client).
    const M = require('../public/js/management-merge.js');
    const loc = { P: [], T: [{ id: 1, l: 'A', st: 'todo' }], REC: [rec()] }, srv = { P: [], T: [{ id: 1, l: 'A', st: 'todo' }, { id: 'or1_2026-12-28', l: 'Ouverture', rid: 'r1', day: '2026-12-28', st: 'todo', chk: [{ id: 'c1', l: 'Allumer', d: true, by: 'Julie', at: '2026-12-28T10:00:00.000Z' }] }], RGEN: { r1: '2026-12-28' }, ARCH: [{ rid: 'r1', day: '2026-12-01', done: false, chkDone: 0, chkTotal: 1 }], REC: [rec()] };
    let mg = M.mergeOwned(loc, srv, { P: [], T: [{ id: 1, l: 'A', st: 'todo' }] });
    assert(mg.T.length === 2 && mg.T[1].rid === 'r1' && mg.T[1].chk[0].d === true, 'fusion : l’occurrence générée par le serveur est reprise');
    assert(mg.RGEN.r1 === '2026-12-28' && mg.ARCH.length === 1 && mg.REC.length === 1, 'fusion : RGEN et ARCH viennent du serveur, REC du brouillon');
    const loc2 = { P: [], T: [{ id: 'or1_2026-12-28', l: 'Ouverture', rid: 'r1', day: '2026-12-28', st: 'todo', chk: [{ id: 'c1', l: 'Allumer', d: false }] }] };
    const bs2 = JSON.parse(JSON.stringify(loc2));
    mg = M.mergeOwned(loc2, srv, bs2);
    assert(mg.T.find((t) => t.rid === 'r1').chk[0].d === true && mg.T.find((t) => t.rid === 'r1').chk[0].by === 'Julie', 'fusion : l’état des points coché côté serveur est repris');
    const loc3 = { P: [], T: [{ id: 'o1', l: 'Vieille', rid: 'r1', day: '2026-12-01', st: 'todo' }] };
    mg = M.mergeOwned(loc3, { P: [], T: [] }, JSON.parse(JSON.stringify(loc3)));
    assert(!mg.T.length, 'fusion : une occurrence archivée par le serveur disparaît du brouillon');
  } catch (e) {
    T.failed++; console.log('  FAIL exception : ' + (e && e.stack || e));
  } finally {
    s.stop();
  }
  console.log(`${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})();
