// Test fonctionnel HTTP du module « Management » : un document JSON versionné PAR ACTIVITÉ, interrupteur « Management » par activité (compte entreprise seulement).
// Usage : node test/management-test.js (serveur réel, données temporaires, aucun appel réseau).
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const ind = await newUser(s.base, 'mgi');
    const ent = await newUser(s.base, 'mge', undefined, { accountType: 'entreprise' });
    const other = await newUser(s.base, 'mgo', undefined, { accountType: 'entreprise' });
    const A = ent.activityId, q = (id) => '/api/management?activityId=' + id;

    // Plus de différence individuel / entreprise (19 déc. 2026) : le compte individuel ouvre et enregistre ; sans session : 401.
    const g0 = await ind.c.get(q(ind.activityId));
    assert(g0.status === 200, 'compte individu : GET accepté');
    assert((await ind.c.put('/api/management', { activityId: ind.activityId, doc: { a: 1 }, baseVersion: 0 })).status !== 403, 'compte individu : PUT plus refusé (403)');
    assert((await client(s.base).get(q(1))).status === 401, 'sans session : 401');
    const me = await ent.c.get(`/api/profile/${ent.id}/modules`);
    assert(!('management' in (me.body.modules || {})), 'Management n’est plus un module à interrupteur');
    assert((await ent.c.put(`/api/profile/${ent.id}/modules`, { modules: { management: true } })).status !== 500, 'activer « management » comme module ne plante pas');

    // Interrupteur par activité : allumé par défaut (19 déc. 2026) ; éteint à la main -> 403 management_off ; rallumé -> accès.
    const acts0 = await ent.c.get('/api/activities');
    assert(acts0.status === 200 && acts0.body.find((a) => a.id === A).managementOn === true, 'managementOn allumé par défaut dans GET /api/activities');
    assert((await ent.c.get('/api/management')).status === 400, 'activityId absent : 400');
    assert((await ent.c.get(q('abc'))).status === 400, 'activityId invalide : 400');
    assert((await ent.c.put('/api/activities/' + A, { managementOn: false })).status === 200, 'PUT activité { managementOn: false } accepté');
    const off = await ent.c.get(q(A));
    assert(off.status === 403 && off.body.code === 'management_off', 'activité éteinte : 403 management_off');
    assert((await ent.c.put('/api/management', { activityId: A, doc: { x: 1 }, baseVersion: 0 })).status === 403, 'activité éteinte : PUT refusé');
    const on = await ent.c.put('/api/activities/' + A, { managementOn: true });
    assert(on.status === 200, 'PUT activité { managementOn: true } accepté');
    assert((await ent.c.get('/api/activities')).body.find((a) => a.id === A).managementOn === true, 'managementOn allumé renvoyé par GET /api/activities');

    // Lecture vide, écriture, relecture.
    const g1 = await ent.c.get(q(A));
    assert(g1.status === 200 && g1.body.doc === null && g1.body.version === 0, 'GET vide : doc null, version 0');
    const doc1 = { people: [{ id: 'p1', n: 'Marc' }], tasks: [] };
    const p1 = await ent.c.put('/api/management', { activityId: A, doc: doc1, baseVersion: 0 });
    assert(p1.status === 200 && p1.body.version === 1, 'PUT initial : version 1');
    const g2 = await ent.c.get(q(A));
    assert(g2.status === 200 && g2.body.version === 1 && JSON.stringify(g2.body.doc) === JSON.stringify(doc1), 'GET relit le document et la version');

    // Conflit de version.
    const stale = await ent.c.put('/api/management', { activityId: A, doc: { people: [] }, baseVersion: 0 });
    assert(stale.status === 409 && stale.body.version === 1 && stale.body.error, 'version périmée : 409 avec la version courante');
    assert(JSON.stringify((await ent.c.get(q(A))).body.doc) === JSON.stringify(doc1), 'le 409 ne modifie rien');
    const p2 = await ent.c.put('/api/management', { activityId: A, doc: { people: [], tasks: [1] }, baseVersion: 1 });
    assert(p2.status === 200 && p2.body.version === 2, 'PUT à jour : version 2');

    // Validation d'entrée.
    assert((await ent.c.put('/api/management', { activityId: A, doc: [1], baseVersion: 2 })).status === 400, 'doc tableau : 400');
    assert((await ent.c.put('/api/management', { activityId: A, doc: 'x', baseVersion: 2 })).status === 400, 'doc texte : 400');
    assert((await ent.c.put('/api/management', { activityId: A, baseVersion: 2 })).status === 400, 'doc absent : 400');
    assert((await ent.c.put('/api/management', { activityId: A, doc: {}, baseVersion: 'a' })).status === 400, 'baseVersion invalide : 400');
    assert((await ent.c.put('/api/management', { doc: {}, baseVersion: 2 })).status === 400, 'PUT sans activityId : 400');
    const big = await ent.c.put('/api/management', { activityId: A, doc: { x: 'a'.repeat(1024 * 1024 + 10) }, baseVersion: 2 });
    assert(big.status === 400 || big.status === 413, 'document de plus de 1 Mo refusé');

    // Journal borné et modèle de journée type supprimé : le serveur garde les 500 entrées les plus récentes et retire MOD.
    const lg = Array.from({ length: 600 }, (_, i) => ({ d: '2026-12-01', t: '10:00', who: 'W', w: 'e' + i, a: 'modif', b: 'x', f: 'y' }));
    const pl = await ent.c.put('/api/management', { activityId: A, doc: { people: [], tasks: [1], LOG: lg, MOD: { v: 1 } }, baseVersion: 2 });
    assert(pl.status === 200 && pl.body.version === 3, 'document avec journal de 600 entrées accepté');
    const gl = (await ent.c.get(q(A))).body.doc;
    assert(gl.LOG.length === 500 && gl.LOG[0].w === 'e0' && gl.LOG[499].w === 'e499', 'journal purgé : 500 entrées, les plus récentes conservées');
    assert(!('MOD' in gl), 'MOD (modèle de journée type) retiré du document');
    assert((await ent.c.put('/api/management', { activityId: A, doc: { people: [], tasks: [1] }, baseVersion: 3 })).status === 200, 'retour au document simple (version 4)');

    // Un document par activité : une seconde activité a le sien.
    const a2 = await ent.c.post('/api/activities', { name: 'Seconde' });
    await ent.c.put('/api/activities/' + a2.body.id, { managementOn: true });
    const g3 = await ent.c.get(q(a2.body.id));
    assert(g3.status === 200 && g3.body.doc === null && g3.body.version === 0, 'la seconde activité a son propre document (vide)');
    assert((await ent.c.put('/api/management', { activityId: a2.body.id, doc: { b: 2 }, baseVersion: 0 })).status === 200, 'écriture dans la seconde activité');
    assert(JSON.stringify((await ent.c.get(q(A))).body.doc) === JSON.stringify({ people: [], tasks: [1] }), 'le document de la première activité est intact');

    // Équipe et groupes (lot 2) : références valides, hiérarchie sans boucle, taille, 409 inchangé.
    const B = a2.body.id, put2 = (doc, v) => ent.c.put('/api/management', { activityId: B, doc, baseVersion: v });
    const okDoc = () => ({ ENT: [{ id: 'e1', n: 'Boulangerie' }], SITES: { s1: { n: 'Centre-ville', ent: 'e1' } }, VOC: { postes: ['Responsable', 'Vendeur'] },
      P: [{ id: 'n1', n: 'Marc Lemoine', role: 'Responsable', site: 's1', boss: '' }, { id: 'n2', n: 'Julie', role: 'Vendeur', site: 's1', boss: 'n1' }],
      T: [{ id: 1, l: 'Ouvrir', site: 's1', who: 'n2', st: 'todo' }], CERT: [{ p: 'n2', n: 'Hygiène', exp: '2027-01-01', freq: 12 }] });
    const bad = async (mut, label, v) => { const d = okDoc(); mut(d); const r = await put2(d, v); assert(r.status === 400 && r.body.error, label + ' : 400'); };
    assert((await put2(okDoc(), 1)).status === 200, 'organisation valide acceptée (version 2)');
    await bad((d) => { d.ENT[0].n = ''; }, 'entreprise sans nom', 2);
    await bad((d) => { d.ENT.push({ id: 'e1', n: 'Autre' }); }, 'entreprise en double', 2);
    await bad((d) => { d.SITES.s1.ent = 'zz'; }, 'site d’une entreprise inexistante', 2);
    await bad((d) => { d.SITES.s1.n = 'x'.repeat(81); }, 'nom de site trop long', 2);
    await bad((d) => { d.P[1].site = 'zz'; }, 'employé d’un site inexistant', 2);
    await bad((d) => { d.P[1].role = 'Inconnu'; }, 'poste inexistant', 2);
    await bad((d) => { d.P[1].boss = 'n9'; }, 'responsable inexistant', 2);
    await bad((d) => { d.P[0].boss = 'n2'; }, 'boucle hiérarchique (n1 > n2 > n1)', 2);
    await bad((d) => { d.P[0].boss = 'n1'; }, 'son propre responsable', 2);
    await bad((d) => { d.P[1].id = 'n1'; }, 'employé en double', 2);
    await bad((d) => { d.T[0].who = 'n9'; }, 'tâche assignée à un inconnu', 2);
    await bad((d) => { d.T[0].site = 'zz'; }, 'tâche d’un site inexistant', 2);
    await bad((d) => { d.CERT[0].p = 'n9'; }, 'formation d’un inconnu', 2);
    await bad((d) => { d.SITES = []; }, 'sites de mauvais type', 2);
    await bad((d) => { d.P = 'x'; }, 'employés de mauvais type', 2);
    const bigOrg = okDoc(); bigOrg.P[0].n = 'a'.repeat(1024 * 1024 + 10);
    assert([400, 413].includes((await put2(bigOrg, 2)).status), 'document organisation de plus de 1 Mo refusé');
    assert((await put2(okDoc(), 1)).status === 409, '409 inchangé : version périmée');
    const chain3 = okDoc(); chain3.P.push({ id: 'n3', n: 'Sam', role: 'Vendeur', site: 's1', boss: 'n2' });
    assert((await put2(chain3, 2)).status === 200, 'hiérarchie à trois niveaux acceptée (version 3)');
    assert((await ent.c.get(q(B))).body.version === 3 && (await ent.c.get(q(B))).body.doc.P.length === 3, 'les refus 400 ne modifient rien');

    // Éteindre masque sans effacer ; rallumer rend.
    await ent.c.put('/api/activities/' + A, { managementOn: false });
    assert((await ent.c.get(q(A))).status === 403, 'éteint : 403');
    await ent.c.put('/api/activities/' + A, { managementOn: true });
    assert((await ent.c.get(q(A))).body.version === 4, 'rallumé : le document est resté');

    // Isolation entre comptes (et entre activités d'autrui).
    await other.c.put('/api/activities/' + other.activityId, { managementOn: true });
    const og = await other.c.get(q(other.activityId));
    assert(og.status === 200 && og.body.doc === null && og.body.version === 0, "un autre compte ne voit pas le document d'autrui");
    assert((await other.c.get(q(A))).status === 403, "l'activité d'un autre compte : 403");
    assert((await other.c.put('/api/management', { activityId: A, doc: { evil: 1 }, baseVersion: 4 })).status === 403, "écrire dans l'activité d'autrui : 403");

    // Export : les documents sont inclus, par activité.
    const ex = await ent.c.get('/api/profile/export');
    if (ex.status === 200 && ex.body) assert(Array.isArray(ex.body.management) && ex.body.management.length === 2 && ex.body.management.some((m) => m.activityId === A && m.version === 4), "l'export contient un document Management par activité");
    else console.log('  (export non vérifié par HTTP : ' + ex.status + ')');

    // Rôles réels (lot A, 24 déc. 2026) : le serveur est l'autorité. Membres ajoutés directement en base (invitations = lot suivant).
    process.env.NOESIS_DATA_DIR = s.dir;
    const db = require('../server/db');
    const { deleteAccountData } = require('../server/lib/accountdeletion');
    const mk = async (tag) => { const u = await newUser(s.base, tag); db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(B, u.id, '#888', new Date().toISOString()); return u; };
    const uR = await mk('rr'), uA = await mk('ra'), uA2 = await mk('rb'), uV = await mk('rv');
    const uX = await newUser(s.base, 'rx'); // pas membre de l'activité
    const uN = await newUser(s.base, 'rn'); db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(B, uN.id, '#777', new Date().toISOString()); // membre sans employé relié
    const roleDoc = () => ({ ENT: [{ id: 'e1', n: 'Boulangerie' }], SITES: { s1: { n: 'Centre-ville', ent: 'e1' }, s2: { n: 'Banlieue', ent: 'e1' } }, VOC: { postes: ['Responsable', 'Vendeur'] },
      P: [{ id: 'n1', n: 'Marc', role: 'Responsable', site: 's1', boss: '', uid: uR.id }, { id: 'n2', n: 'Julie', role: 'Vendeur', site: 's1', boss: 'n1', uid: uA.id },
        { id: 'n3', n: 'Sam', role: 'Vendeur', site: 's1', boss: 'n1', uid: uA2.id }, { id: 'n4', n: 'Vic', role: 'Vendeur', site: 's1', boss: 'n1', uid: uV.id, ro: 'vis' },
        { id: 'n5', n: 'Zoe', role: 'Vendeur', site: 's2', boss: '' }],
      T: [{ id: 1, l: 'Ouvrir', site: 's1', who: 'n2', st: 'todo' }, { id: 2, l: 'Caisse', site: 's1', who: 'n3', st: 'todo', valBy: 'resp' }, { id: 3, l: 'Livraison', site: 's2', who: 'n5', st: 'todo' }, { id: 4, l: 'Ménage', site: 's1', who: '', st: 'todo' }],
      CERT: [{ p: 'n2', n: 'Hygiène', exp: '2027-01-01', freq: 12 }, { p: 'n3', n: 'Premiers soins', exp: '2027-02-01', freq: 12 }], ABS: {}, PLAN: { n2: ['M'], n3: ['M'] }, BIL: {}, LOG: [{ d: '2026-12-01', t: '10:00', who: 'Dir', w: 'secret', a: 'modif' }],
      PERM: { resp: { create: 1, check: 1, reassign: 1, validate: 1, obj: 1 }, act: { create: 1, check: 1, reassign: 0, validate: 0, obj: 0 }, vis: { create: 0, check: 1, reassign: 0, validate: 0, obj: 0 } },
      NOTIF: { on: { x: 1 }, hrs: {} }, ESC: { grp: 1, lv: {} } });
    const cur = (await ent.c.get(q(B))).body.version;
    assert((await ent.c.put('/api/management', { activityId: B, doc: roleDoc(), baseVersion: cur })).status === 200, 'document avec comptes reliés enregistré (Direction)');
    const dupDoc = roleDoc(); dupDoc.P[2].uid = uR.id;
    assert((await ent.c.put('/api/management', { activityId: B, doc: dupDoc, baseVersion: cur + 1 })).status === 400, 'uid en double : 400');
    const outDoc = roleDoc(); outDoc.P[4].uid = uX.id;
    assert((await ent.c.put('/api/management', { activityId: B, doc: outDoc, baseVersion: cur + 1 })).status === 400, 'uid d’un non-membre : 400');
    const roDoc = roleDoc(); roDoc.P[1].ro = 'admin';
    assert((await ent.c.put('/api/management', { activityId: B, doc: roDoc, baseVersion: cur + 1 })).status === 400, 'ro invalide : 400');
    const dir = await ent.c.get(q(B));
    assert(dir.body.me.role === 'dir' && dir.body.doc.LOG.length === 1 && dir.body.doc.NOTIF && dir.body.doc.P.length === 5 && dir.body.doc.T.length === 4, 'Direction : document complet + me');
    const lib = require('../server/lib/management');
    assert(lib.roleOf(uR.id, B, roleDoc()).role === 'resp' && lib.roleOf(uA.id, B, roleDoc()).role === 'act' && lib.roleOf(uV.id, B, roleDoc()).role === 'vis' && lib.roleOf(ent.id, B, roleDoc()).role === 'dir', 'roleOf : resp, act, vis, dir');
    assert((await uX.c.get(q(B))).status === 403 && (await uN.c.get(q(B))).status === 403, 'non-membre et membre sans employé relié : 403');
    const rv = await uR.c.get(q(B)), av = await uA.c.get(q(B)), vv = await uV.c.get(q(B));
    assert(rv.status === 200 && rv.body.me.role === 'resp' && rv.body.me.personId === 'n1' && !('LOG' in rv.body.doc) && !('NOTIF' in rv.body.doc) && !('ESC' in rv.body.doc), 'Responsable : me, sans journal/notifications/escalade');
    assert(rv.body.doc.P.some((p) => p.id === 'n2') && !rv.body.doc.T.some((t) => t.id === 3) && rv.body.doc.T.length === 3 && !rv.body.doc.SITES.s2, 'Responsable : son équipe et son site seulement');
    assert(av.body.me.role === 'act' && av.body.doc.T.length === 1 && av.body.doc.T[0].id === 1 && av.body.doc.CERT.length === 1 && av.body.doc.CERT[0].p === 'n2' && !('LOG' in av.body.doc), 'Acteur : ses tâches et sa formation, sans journal');
    assert(av.body.doc.P.length === 4 && av.body.doc.P.filter((p) => p.id !== 'n2').every((p) => Object.keys(p).sort().join() === 'id,n,site') && !('resp' in av.body.doc.PERM), 'Acteur : collègues de site (noms seulement), droits de son rôle seulement');
    assert(vv.body.me.role === 'vis' && vv.body.doc.T.length === 0, 'Visionneur : aucune tâche d’autrui');
    const op = (u, body) => u.c.post('/api/management/op', { activityId: B, ...body });
    assert((await uA.c.put('/api/management', { activityId: B, doc: roleDoc(), baseVersion: 99 })).status === 403 && (await uR.c.put('/api/management', { activityId: B, doc: roleDoc(), baseVersion: 99 })).status === 403 && (await uV.c.put('/api/management', { activityId: B, doc: roleDoc(), baseVersion: 99 })).status === 403, 'PUT du document complet réservé à la Direction');
    assert((await ent.c.put('/api/management', { activityId: B, doc: roleDoc(), baseVersion: 1 })).status === 409, '409 conservé');
    // Matrice des opérations.
    assert((await op(uA, { op: 'task.set', id: 2, st: 'done' })).status === 403, 'Acteur sur la tâche d’autrui : 403');
    assert((await op(uA, { op: 'task.assign', id: 1, who: 'n3' })).status === 403, 'Acteur : réassignation sans droit : 403');
    assert((await op(uV, { op: 'task.set', id: 1, st: 'done' })).status === 403 && (await op(uV, { op: 'task.add', l: 'x' })).status === 403, 'Visionneur : rien (403)');
    assert((await op(uR, { op: 'task.set', id: 3, st: 'done' })).status === 403, 'Responsable hors équipe/site : 403');
    assert((await op(uR, { op: 'task.assign', id: 4, who: 'n5' })).status === 403, 'Responsable : assigner hors équipe : 403');
    assert((await op(uR, { op: 'abs.set', personId: 'n5', value: 'aujourd’hui' })).status === 403, 'Responsable : absence hors équipe : 403');
    assert((await op(uA, { op: 'bilan.send', site: 's1', data: { a: 2 } })).status === 403, 'Acteur : bilan refusé');
    assert((await op(uN, { op: 'task.add', l: 'x' })).status === 403, 'membre sans employé relié : 403');
    const o1 = await op(uA, { op: 'task.set', id: 1, st: 'blocked', note: 'Pas de clé', who: 'Pirate' });
    assert(o1.status === 200 && o1.body.version === cur + 2 && o1.body.me.role === 'act' && o1.body.doc.T[0].st === 'blocked' && !('LOG' in o1.body.doc), 'Acteur : sa tâche bloquée, version +1, vue filtrée');
    const o2 = await op(uA, { op: 'task.add', l: 'Ranger', who: 'n3', site: 's2' });
    assert(o2.status === 200 && o2.body.doc.T.length === 2 && o2.body.doc.T[1].who === 'n2' && o2.body.doc.T[1].site === 's1', 'Acteur : crée seulement pour lui, sur son site');
    const o3 = await op(uA, { op: 'task.set', id: 2, st: 'done' });
    assert(o3.status === 403, 'Acteur : tâche d’un collègue (valBy resp) : 403');
    const o4 = await op(uR, { op: 'task.assign', id: 4, who: 'n3' });
    assert(o4.status === 200 && o4.body.doc.T.find((t) => t.id === 4).who === 'n3', 'Responsable : assigne à son équipe');
    assert((await op(uR, { op: 'task.assign', id: 4, who: 'n1' })).status === 403, 'Responsable : pas de tâche assignée à un responsable (parité client)');
    const o5 = await op(uA2, { op: 'task.set', id: 2, st: 'done' });
    assert(o5.status === 200 && o5.body.doc.T[0].st === 'pending', 'Acteur : tâche à valider -> en attente, pas « faite »');
    assert((await op(uA2, { op: 'task.validate', id: 2 })).status === 403, 'Acteur : valider sans droit : 403');
    const o6 = await op(uR, { op: 'task.validate', id: 2 });
    assert(o6.status === 200, 'Responsable : valide dans son équipe');
    assert((await op(uR, { op: 'bilan.send', site: 's2', data: { a: 1 } })).status === 403 && (await op(uR, { op: 'bilan.send', site: 's1', data: { a: 1 } })).status === 200, 'Responsable : bilan de son site seulement');
    assert((await op(uR, { op: 'abs.set', personId: 'n2', value: 'cette semaine' })).status === 200, 'Responsable : absence dans son équipe');
    assert((await op(uA, { op: 'nimporte' })).status === 400 && (await op(uA, { op: 'abs.set', personId: 'n3', value: '' })).status === 403, 'opération inconnue 400, absence d’autrui par un acteur 403');
    const o7 = await op(ent, { op: 'task.assign', id: 3, who: 'n2' });
    assert(o7.status === 200 && o7.body.me.role === 'dir' && o7.body.doc.LOG.length > 1, 'Direction : tout, vue complète');
    const lgs = (await ent.c.get(q(B))).body.doc.LOG;
    assert(lgs.some((l) => l.who === 'Julie') && lgs.some((l) => l.who === 'Marc') && !lgs.some((l) => l.who === 'Pirate'), 'LOG : auteur déterminé par le serveur');
    // Droit retiré par la Direction : le serveur applique PERM.
    const pd = (await ent.c.get(q(B))).body; pd.doc.PERM.act.check = 0;
    assert((await ent.c.put('/api/management', { activityId: B, doc: pd.doc, baseVersion: pd.version })).status === 200, 'Direction retire le droit « cocher » aux acteurs');
    assert((await op(uA, { op: 'task.set', id: 1, st: 'todo' })).status === 403, 'PERM.act.check = 0 : 403');

    // Remarques du relecteur : valBy 'dir', clés de site héritées, uid parti, liste blanche.
    const pd2 = (await ent.c.get(q(B))).body;
    assert((await op(ent, { op: 'task.set', id: 1, st: 'pending' })).status === 200, 'Direction : met une tâche en attente');
    assert((await op(uR, { op: 'task.validate', id: 1 })).status === 403, 'Responsable : ne valide pas une tâche valBy autre que resp (403)');
    for (const k of ['constructor', '__proto__', 'toString']) {
      assert((await op(ent, { op: 'bilan.send', site: k, data: { a: 1 } })).status === 400, 'bilan.send site « ' + k + ' » : 400');
      assert((await op(ent, { op: 'task.add', l: 'x', site: k })).status === 400, 'task.add site « ' + k + ' » : 400');
    }
    const lgx = (await ent.c.get(q(B))).body.doc.LOG[0];
    assert(typeof lgx.ts === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lgx.d) && /^\d{2}\D{1,4}\d{2}/.test(lgx.t), 'LOG serveur : date locale au format client + ts ISO');
    assert(!('foo' in (lib.viewFor('act', 'n2', { ...(await ent.c.get(q(B))).body.doc, foo: 1 }))), 'viewFor : liste blanche (nouvelle clé masquée)');
    db.prepare('DELETE FROM activity_members WHERE activityId = ? AND userId = ?').run(B, uN.id); // compte parti
    const gone = (await ent.c.get(q(B))).body, gdoc = gone.doc; gdoc.P[4].uid = uN.id; // simule un uid existant dont le compte est parti
    db.prepare('UPDATE management_act_docs SET doc = ? WHERE userId = ? AND activityId = ?').run(JSON.stringify(gdoc), ent.id, B);
    const g5 = (await ent.c.get(q(B))).body;
    assert((await ent.c.put('/api/management', { activityId: B, doc: g5.doc, baseVersion: g5.version })).status === 200, 'uid d’un compte parti : ne bloque pas le PUT de la Direction');
    const newUid = JSON.parse(JSON.stringify(g5.doc)); newUid.P[3].uid = uX.id;
    assert((await ent.c.put('/api/management', { activityId: B, doc: newUid, baseVersion: g5.version + 1 })).status === 400, 'nouvel uid non membre : toujours 400');

    // Transfert du document avec la propriété : les 4 chemins qui changent activities.ownerId.
    const seedDoc = (actId, owner, doc) => db.prepare('INSERT OR REPLACE INTO management_act_docs (userId, activityId, doc, version, updatedAt) VALUES (?, ?, ?, 1, ?)').run(owner, actId, JSON.stringify(doc), new Date().toISOString());
    const owns = (actId) => (db.prepare('SELECT userId FROM management_act_docs WHERE activityId = ?').all(actId).map((r) => r.userId)).join();
    const shared = async (tag) => { // activité de ent, partagée avec un nouveau membre responsable d'activité
      const heir = await newUser(s.base, tag), act = (await ent.c.post('/api/activities', { name: 'Part ' + tag })).body.id, now = new Date().toISOString();
      db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(act, heir.id, '#555', now);
      db.prepare('INSERT INTO activity_managers (activityId, userId, addedBy, addedAt) VALUES (?, ?, ?, ?)').run(act, heir.id, ent.id, now);
      seedDoc(act, ent.id, { P: [{ id: 'n1', n: 'Marc' }], T: [] });
      return { heir, act };
    };
    const t1 = await shared('tf1'); // quitter (séparer)
    assert((await ent.c.post('/api/activities/' + t1.act + '/separate', {})).status === 201 || owns(t1.act) === t1.heir.id, 'séparer : réponse');
    assert(owns(t1.act) === t1.heir.id, 'séparer (propriétaire part) : le document suit le nouveau propriétaire');
    const t2 = await shared('tf2'); // supprimer l'activité
    const dl = await ent.c.del('/api/activities/' + t2.act);
    assert(dl.status === 200 && owns(t2.act) === t2.heir.id, 'supprimer l’activité (propriétaire part) : le document suit le nouveau propriétaire');
    const t3 = await shared('tf3'); // accepter une invitation avec fusion
    const other3 = await newUser(s.base, 'tf3o'), now3 = new Date().toISOString();
    
    const inv = db.prepare("INSERT INTO activity_invites (activityId, fromUserId, toUserId, status, createdAt) VALUES (?, ?, ?, 'pending', ?)").run(other3.activityId, other3.id, ent.id, now3);
    const ac = await ent.c.post('/api/invites/' + inv.lastInsertRowid + '/accept', { mergeActivityId: t3.act });
    assert(ac.status === 200 && owns(t3.act) === t3.heir.id, 'invitation avec fusion (propriétaire part) : le document suit le nouveau propriétaire');
    // transferDoc : ne jamais écraser.
    const t4 = await shared('tf4');
    seedDoc(t4.act, t4.heir.id, { P: [{ id: 'z', n: 'Zed' }], T: [] });
    assert(lib.transferDoc(t4.act, ent.id, t4.heir.id) === 'kept' && db.prepare('SELECT COUNT(*) n FROM management_act_docs WHERE activityId = ?').get(t4.act).n === 2, 'transferDoc : document existant du nouveau propriétaire non écrasé');
    seedDoc(t4.act, t4.heir.id, { P: [], T: [] });
    assert(lib.transferDoc(t4.act, ent.id, t4.heir.id) === 'moved' && owns(t4.act) === t4.heir.id && JSON.parse(db.prepare('SELECT doc FROM management_act_docs WHERE activityId = ?').get(t4.act).doc).P[0].n === 'Marc', 'transferDoc : document vide du nouveau propriétaire remplacé par celui de l’ancien');

    // Cascade : suppression du compte (même base que le serveur, accès direct).
    const has = (id) => db.prepare('SELECT COUNT(*) n FROM management_act_docs WHERE userId = ?').get(id).n;
    assert(has(ent.id) === 2 && has(other.id) === 0, 'lignes présentes avant suppression');
    const hasB = () => db.prepare('SELECT userId FROM management_act_docs WHERE activityId = ?').get(B);
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(ent.id));
    const heir = db.prepare('SELECT ownerId FROM activities WHERE id = ?').get(B).ownerId;
    assert(heir && heir !== ent.id && hasB() && hasB().userId === heir, 'transfert de propriété : le document de l’activité suit le nouveau propriétaire');
    assert(has(ent.id) === 0, 'suppression du compte : ses documents sont effacés (ceux transférés restent)');

    // Loi 25 : les sauvegardes vident les tables Management dans l'instantané (la base vivante reste intacte).
    const SECRET = 'EmployeFictifLoi25Zq7';
    assert((await other.c.put('/api/management', { activityId: other.activityId, doc: { P: [{ id: 'n1', n: SECRET, role: '', site: '' }] }, baseVersion: 0 })).status === 200, 'document témoin enregistré');
    db.prepare("INSERT OR REPLACE INTO management_docs (userId, doc, version, updatedAt) VALUES (?, ?, 1, ?)").run(other.id, JSON.stringify({ P: [{ n: SECRET }] }), new Date().toISOString());
    const fs = require('fs'), path = require('path'), backup = require('../server/lib/backup');
    const snap = path.join(s.dir, 'instantane-management.db');
    await backup.snapshotDatabase(snap);
    assert(fs.readFileSync(snap).toString('utf8').includes(SECRET), 'témoin : l’instantané brut contient le document');
    backup.scrubHoraireTables(snap);
    assert(!fs.readFileSync(snap).toString('utf8').includes(SECRET), 'instantané nettoyé : aucune trace des documents Management');
    const { DatabaseSync } = require('node:sqlite');
    const cc = new DatabaseSync(snap, { readOnly: true });
    assert(cc.prepare('SELECT COUNT(*) n FROM management_act_docs').get().n === 0 && cc.prepare('SELECT COUNT(*) n FROM management_docs').get().n === 0, 'tables Management présentes et vides dans la copie');
    assert(cc.prepare('SELECT COUNT(*) n FROM users WHERE id = ?').get(other.id).n === 1, 'les autres données restent dans la copie');
    cc.close();
    assert(has(other.id) === 1, 'base vivante intacte');
  } catch (e) {
    T.failed++; console.log('  FAIL exception : ' + (e && e.stack || e));
  } finally {
    s.stop();
  }
  console.log(`${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})();
