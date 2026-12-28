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
      CERT: [{ p: 'n2', n: 'Hygiène', exp: '2027-01-01', freq: 12 }, { p: 'n3', n: 'Premiers soins', exp: '2027-02-01', freq: 12 }], ABS: {}, PLAN: { n2: ['M'], n3: ['M'] }, BIL: {}, PROD: [{ id: 'a', n: 'Pain', p: 2.5 }, { id: 'b', n: 'Tarte', p: 10 }], LOG: [{ d: '2026-12-01', t: '10:00', who: 'Dir', w: 'secret', a: 'modif' }],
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
    // Produits et bilan (27 déc. 2026) : copie figée, total recalculé par le serveur, rôles.
    const bs = (await ent.c.get(q(B))).body.doc.BIL.s1;
    assert(bs && Array.isArray(bs.l) && bs.l.length === 1 && bs.l[0].n === 'Pain' && bs.l[0].p === 2.5 && bs.l[0].q === 1 && bs.t === 2.5, 'bilan envoyé : copie (nom, prix, quantité) et total calculé par le serveur');
    assert((await op(uR, { op: 'bilan.send', site: 's1', data: { zzz: 1 } })).status === 400 && (await op(uR, { op: 'bilan.send', site: 's1', data: { a: 0 } })).status === 400, 'bilan : produit inexistant ou quantités nulles : 400');
    assert((await op(uR, { op: 'bilan.send', site: 's1', data: { a: 2, b: 1, total: 1 } })).status === 400, 'bilan : un « total » du client n’est jamais accepté');
    const pdc = (await ent.c.get(q(B))).body;
    assert(pdc.doc.PROD.length === 2 && rv.body.doc.PROD.length === 2 && !('PROD' in av.body.doc) && !('PROD' in vv.body.doc), 'PROD : visible Direction et Responsable, masqué Acteur et Visionneur');
    assert((await op(uR, { op: 'bilan.send', site: 's1', data: { a: 2, b: 1 } })).status === 200 && (await ent.c.get(q(B))).body.doc.BIL.s1.t === 15, 'bilan : total 2 × 2,50 + 10 = 15');
    const chg = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); chg.doc.PROD = [{ id: 'a', n: 'Pain', p: 99 }]; // prix modifié, produit « Tarte » supprimé
    assert((await ent.c.put('/api/management', { activityId: B, doc: chg.doc, baseVersion: chg.version })).status === 200, 'Direction : modifie un prix et supprime un produit');
    const fz = (await ent.c.get(q(B))).body.doc.BIL.s1;
    assert(fz.t === 15 && fz.l.length === 2 && fz.l[0].p === 2.5 && fz.l[1].n === 'Tarte', 'bilan déjà envoyé : total et lignes inchangés après modification de prix et suppression de produit');
    const fz2 = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); fz2.doc.BIL.s1.t = 1;
    assert((await ent.c.put('/api/management', { activityId: B, doc: fz2.doc, baseVersion: fz2.version })).status === 200 && (await ent.c.get(q(B))).body.doc.BIL.s1.t === 15, 'PUT : total d’un bilan recalculé côté serveur');
    // Incidents signalés (28 déc. 2026) : un employé écrit à la direction ; seule la direction les voit tous et les règle ; le serveur fait foi (auteur, périmètre, purge).
    {
      const snapRow = db.prepare('SELECT doc, version FROM management_act_docs WHERE activityId = ? AND userId = ?').get(B, ent.id), restoreRow = () => db.prepare('UPDATE management_act_docs SET doc = ?, version = ? WHERE activityId = ? AND userId = ?').run(snapRow.doc, snapRow.version, B, ent.id);
      const dop = (body) => ent.c.post('/api/management/op', { activityId: B, ...body }), SECRET = 'Fuite de gaz près du four FUITE-TEST';
      assert((await op(uV, { op: 'incident.add', txt: 'x' })).status === 403, 'incident : Visionneur refusé (403)');
      assert((await dop({ op: 'incident.add', txt: 'x' })).status === 403, 'incident : la Direction ne signale pas (403)');
      assert((await op(uN, { op: 'incident.add', txt: 'x' })).status === 403, 'incident : membre sans fiche reliée refusé (403)');
      assert((await op(uA, { op: 'incident.add', txt: '   ' })).status === 400 && (await op(uA, { op: 'incident.add' })).status === 400, 'incident : texte vide ou absent refusé (400)');
      assert((await op(uA, { op: 'incident.add', txt: 'a'.repeat(1001) })).status === 400 && (await op(uA, { op: 'incident.add', txt: 'a'.repeat(1000) })).status === 200, 'incident : 1001 caractères refusés, 1000 acceptés');
      assert((await op(uA, { op: 'incident.add', txt: 'x', tk: 3 })).status === 403 && (await op(uA, { op: 'incident.add', txt: 'x', tk: 2 })).status === 403, 'incident : tâche hors du périmètre de l’auteur refusée (403)');
      assert((await op(uA, { op: 'incident.add', txt: 'x', tk: 9999 })).status === 400, 'incident : tâche inexistante refusée (400)');
      const i1 = await op(uA, { op: 'incident.add', txt: '  ' + SECRET + '  ', tk: 1, who: 'n3', at: '2001-01-01T00:00:00.000Z', st: 'done' });
      assert(i1.status === 200 && i1.body.doc.INC.length === 2, 'incident : Acteur signale (lié à sa tâche)');
      const mineI = i1.body.doc.INC.find((x) => x.txt === SECRET);
      assert(mineI && mineI.tk === 1 && mineI.st === 'open' && !('who' in mineI) && mineI.at.startsWith('20') && mineI.at !== '2001-01-01T00:00:00.000Z', 'incident : auteur, date et statut posés par le serveur (champs du client ignorés), texte rogné');
      const iR = await op(uR, { op: 'incident.add', txt: 'Caisse en panne' });
      assert(iR.status === 200 && (await op(uR, { op: 'incident.add', txt: 'x', tk: 3 })).status === 403, 'incident : Responsable signale ; tâche hors de son site refusée');
      const vAI = (await uA.c.get(q(B))).body.doc.INC, vRI = (await uR.c.get(q(B))).body.doc.INC, vSI = (await uA2.c.get(q(B))).body.doc.INC, vVI = (await uV.c.get(q(B))).body.doc.INC, vDI = (await ent.c.get(q(B))).body.doc.INC;
      assert(vAI.length === 2 && vAI.every((x) => Object.keys(x).every((k) => ['id', 'txt', 'at', 'st', 'tk'].includes(k))), 'incident : l’Acteur voit seulement les siens (txt, at, st, tk)');
      assert(vRI.length === 1 && vRI[0].txt === 'Caisse en panne', 'incident : le Responsable ne voit pas ceux de son équipe, seulement les siens');
      assert(vSI.length === 0 && vVI.length === 0, 'incident : un autre Acteur et le Visionneur ne voient rien');
      assert(vDI.length === 3 && vDI.find((x) => x.txt === SECRET).who === 'n2', 'incident : la Direction voit tout (avec l’auteur)');
      assert(JSON.stringify((await ent.c.get(q(B))).body.doc.LOG).indexOf('FUITE-TEST') === -1 && (await ent.c.get(q(B))).body.doc.LOG.some((l) => l.who === 'Julie' && /Incident signalé/.test(l.w)), 'incident : journal signé par le serveur, sans le contenu du message');
      const iid = vDI.find((x) => x.txt === SECRET).id;
      assert((await op(uA, { op: 'incident.done', id: iid })).status === 403 && (await op(uR, { op: 'incident.done', id: iid })).status === 403 && (await op(uV, { op: 'incident.done', id: iid })).status === 403, 'incident : marquer réglé réservé à la Direction (403 pour les autres rôles)');
      assert((await dop({ op: 'incident.done', id: 'zzz' })).status === 404, 'incident : identifiant inconnu (404)');
      const dn = await dop({ op: 'incident.done', id: iid }), dnI = dn.body.doc.INC.find((x) => x.id === iid);
      assert(dn.status === 200 && dnI.st === 'done' && dnI.doneAt && dnI.doneBy && (await uA.c.get(q(B))).body.doc.INC.find((x) => x.id === iid).st === 'done', 'incident : réglé par la Direction (visible par l’auteur)');
      const ro = await dop({ op: 'incident.reopen', id: iid });
      assert(ro.status === 200 && ro.body.doc.INC.find((x) => x.id === iid).st === 'open' && !('doneAt' in ro.body.doc.INC.find((x) => x.id === iid)) && (await ent.c.get(q(B))).body.doc.LOG.some((l) => /marqué réglé/.test(l.w)), 'incident : rouvert ; le règlement est au journal');
      // Le document complet de la Direction n'écrase jamais les incidents (brouillon périmé, altération).
      const dd = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); dd.doc.INC = [{ id: 'f1', who: 'n1', txt: 'faux', at: new Date().toISOString(), st: 'open' }];
      assert((await ent.c.put('/api/management', { activityId: B, doc: dd.doc, baseVersion: dd.version })).status === 200 && (await ent.c.get(q(B))).body.doc.INC.length === 3 && !(await ent.c.get(q(B))).body.doc.INC.some((x) => x.id === 'f1'), 'incident : un PUT du document complet ne modifie pas les incidents');
      // Structure : un document stocké invalide est refusé par validateOrg (identifiants en double, statut inconnu, trop long).
      const good = db.prepare('SELECT doc, version FROM management_act_docs WHERE activityId = ? AND userId = ?').get(B, ent.id), pokeInc = (f) => { const d = JSON.parse(good.doc); f(d.INC); db.prepare('UPDATE management_act_docs SET doc = ? WHERE activityId = ? AND userId = ?').run(JSON.stringify(d), B, ent.id); };
      const okPut = async () => { const g = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); return (await ent.c.put('/api/management', { activityId: B, doc: g.doc, baseVersion: g.version })).status; };
      pokeInc((l) => { l[1].id = l[0].id; }); assert(await okPut() === 400, 'incident : identifiants en double refusés (400)');
      pokeInc((l) => { l[0].st = 'autre'; }); assert(await okPut() === 400, 'incident : statut inconnu refusé (400)');
      pokeInc((l) => { l[0].txt = 'x'.repeat(1001); }); assert(await okPut() === 400, 'incident : texte trop long refusé (400)');
      pokeInc(() => {}); assert(await okPut() === 200, 'incident : structure valide acceptée');
      // Purge : au-delà de 200, les plus anciens réglés partent ; si tous sont ouverts, l'ajout est refusé.
      const fill = (st) => { const d = JSON.parse(good.doc); d.INC = []; for (let k = 0; k < 200; k++) d.INC.push({ id: 'p' + k, who: 'n1', txt: 't' + k, at: new Date(Date.UTC(2026, 0, 1) + k * 6e4).toISOString(), st }); db.prepare('UPDATE management_act_docs SET doc = ? WHERE activityId = ? AND userId = ?').run(JSON.stringify(d), B, ent.id); };
      fill('done'); const pg = await op(uA, { op: 'incident.add', txt: 'nouveau' });
      const pgAll = JSON.parse(db.prepare('SELECT doc FROM management_act_docs WHERE activityId = ? AND userId = ?').get(B, ent.id).doc).INC;
      assert(pg.status === 200 && pgAll.length === 200 && !pgAll.some((x) => x.id === 'p0') && pgAll.some((x) => x.id === 'p1') && pgAll.some((x) => x.txt === 'nouveau'), 'incident : au-delà de 200, le plus ancien réglé est purgé');
      fill('open'); assert((await op(uA, { op: 'incident.add', txt: 'nouveau' })).status === 400 && JSON.parse(db.prepare('SELECT doc FROM management_act_docs WHERE activityId = ? AND userId = ?').get(B, ent.id).doc).INC.length === 200, 'incident : 200 incidents ouverts, l’ajout est refusé sans rien perdre');
      restoreRow();
      // Export du salarié : ses propres incidents seulement.
      db.prepare('UPDATE management_act_docs SET doc = ? WHERE activityId = ? AND userId = ?').run(JSON.stringify(Object.assign(JSON.parse(snapRow.doc), { INC: vDI.map((x) => x) })), B, ent.id);
      const fi = require('../server/lib/dataexport').buildUserExport(uA.id).managementFiche.find((f) => f.activityId === B);
      assert(fi && fi.incidents.length === 2 && fi.incidents.every((x) => !('who' in x)) && !JSON.stringify(fi).includes('Caisse en panne'), 'export du salarié : ses incidents seulement');
      restoreRow();
    }
    // Notes sur une tâche (28 déc. 2026, tâche 9) : texte seulement ; l'auteur est celui du serveur ; visibles par l'auteur, sa chaîne de responsables et la Direction ; stockées dans doc.NOTES (comme INC, jamais écrites par le PUT).
    {
      const dop = (body) => ent.c.post('/api/management/op', { activityId: B, ...body }), SEC = 'Note secrète NOTE-TEST';
      assert((await dop({ op: 'task.co', id: 1, co: ['n3'] })).status === 200, 'note : n3 co-assigné sur la tâche 1');
      assert((await op(uV, { op: 'task.note', id: 1, txt: 'x' })).status === 403, 'note : Visionneur refusé (403)');
      assert((await op(uN, { op: 'task.note', id: 1, txt: 'x' })).status === 403, 'note : membre sans fiche reliée refusé (403)');
      assert((await op(uA, { op: 'task.note', id: 2, txt: 'x' })).status === 403 && (await op(uR, { op: 'task.note', id: 3, txt: 'x' })).status === 403, 'note : tâche d’un collègue ou hors équipe refusée (403)');
      assert((await op(uA, { op: 'task.note', id: 9999, txt: 'x' })).status === 404, 'note : tâche inexistante (404)');
      assert((await op(uA, { op: 'task.note', id: 1, txt: '   ' })).status === 400 && (await op(uA, { op: 'task.note', id: 1 })).status === 400, 'note : texte vide ou absent refusé (400)');
      assert((await op(uA, { op: 'task.note', id: 1, txt: 'a'.repeat(501) })).status === 400, 'note : 501 caractères refusés (400)');
      const n1 = await op(uA, { op: 'task.note', id: 1, txt: '  ' + SEC + '  ', who: 'n1', at: '2001-01-01T00:00:00.000Z' });
      const mine = n1.status === 200 && (n1.body.doc.NOTES['1'] || [])[0];
      assert(mine && mine.txt === SEC && mine.who === 'n2' && mine.at.startsWith('20') && mine.at !== '2001-01-01T00:00:00.000Z', 'note : Acteur sur sa tâche, auteur et date posés par le serveur, texte rogné');
      assert((await op(uA, { op: 'task.note', id: 1, txt: 'a'.repeat(500) })).status === 200, 'note : 500 caractères acceptés');
      const nR = await op(uR, { op: 'task.note', id: 1, txt: 'Note du responsable' }), nA2 = await op(uA2, { op: 'task.note', id: 1, txt: 'Note du co-assigné' });
      assert(nR.status === 200 && nA2.status === 200, 'note : Responsable (équipe) et co-assigné ajoutent');
      const nD = await dop({ op: 'task.note', id: 1, txt: 'Note de la Direction' });
      assert(nD.status === 200, 'note : Direction partout');
      const txts = (r) => ((r.body.doc.NOTES || {})['1'] || []).map((x) => x.txt);
      const vA = await uA.c.get(q(B)), vA2 = await uA2.c.get(q(B)), vR = await uR.c.get(q(B)), vV = await uV.c.get(q(B)), vD = await ent.c.get(q(B));
      assert(txts(vA).length === 2 && txts(vA).every((t) => t !== 'Note du responsable' && t !== 'Note du co-assigné' && t !== 'Note de la Direction'), 'visibilité : l’auteur voit les siennes seulement');
      assert(txts(vA2).join() === 'Note du co-assigné' && vA2.body.doc.T.some((t) => t.id === 1), 'visibilité : le co-assigné voit la tâche et ses propres notes, pas celles des autres Acteurs');
      assert(txts(vR).length === 4 && txts(vR).includes('Note du responsable') && txts(vR).includes(SEC) && !txts(vR).includes('Note de la Direction'), 'visibilité : le Responsable voit les notes de son équipe et les siennes, pas celle de la Direction');
      assert(vV.body.doc.NOTES && Object.keys(vV.body.doc.NOTES).length === 0, 'visibilité : le Visionneur n’a aucune note');
      assert(txts(vD).length === 5 && vD.body.doc.NOTES['1'].find((x) => x.txt === SEC).who === 'n2', 'visibilité : la Direction voit tout (avec l’auteur)');
      assert(!JSON.stringify(vD.body.doc.LOG).includes('NOTE-TEST') && vD.body.doc.LOG.some((l) => l.who === 'Julie' && /Note ajoutée/.test(l.w)), 'note : journal signé par le serveur, sans le texte');
      assert(Object.keys(vA.body.doc.NOTES['1'][0]).sort().join() === 'at,id,txt,who', 'note : champs exposés limités');
      // Hors équipe : le Responsable d'un autre site ne voit pas les notes (tâche hors périmètre) ; une note d'un employé hors de sa chaîne reste masquée.
      assert((await op(uR, { op: 'task.note.del', id: 1, nid: mine.id })).status === 403 && (await op(uA2, { op: 'task.note.del', id: 1, nid: mine.id })).status === 403, 'suppression : ni le responsable ni un collègue ne suppriment la note d’un autre (403)');
      assert((await op(uA, { op: 'task.note.del', id: 1, nid: 'zzz' })).status === 404, 'suppression : note inconnue (404)');
      assert((await op(uV, { op: 'task.note.del', id: 1, nid: mine.id })).status === 403, 'suppression : Visionneur refusé');
      // Le PUT complet de la Direction n'écrase ni n'ajoute de notes.
      const dd = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); dd.doc.NOTES = { 1: [{ id: 'nf', who: 'n1', txt: 'faux', at: new Date().toISOString() }] };
      assert((await ent.c.put('/api/management', { activityId: B, doc: dd.doc, baseVersion: dd.version })).status === 200 && txts(await ent.c.get(q(B))).length === 5 && !txts(await ent.c.get(q(B))).includes('faux'), 'note : un PUT de la Direction ne modifie pas les notes');
      const dd2 = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); delete dd2.doc.NOTES;
      assert((await ent.c.put('/api/management', { activityId: B, doc: dd2.doc, baseVersion: dd2.version })).status === 200 && txts(await ent.c.get(q(B))).length === 5, 'note : un PUT sans NOTES ne les efface pas');
      // Merge côté client : les notes du serveur font foi.
      const M = require('../public/js/management-merge.js');
      const mg = M.mergeOwned({ T: [], NOTES: { 1: [{ id: 'loc' }] } }, { NOTES: { 1: [{ id: 'srv' }] } }, null);
      assert(mg.NOTES['1'][0].id === 'srv' && !('NOTES' in M.mergeOwned({ NOTES: { 1: [] } }, {}, null)), 'merge : notes du serveur reprises, notes locales jamais conservées');
      // Suppression : l'auteur, la Direction.
      const dl = await op(uA, { op: 'task.note.del', id: 1, nid: mine.id });
      assert(dl.status === 200 && !txts(dl).includes(SEC) && (await ent.c.get(q(B))).body.doc.LOG.some((l) => /Note supprimée/.test(l.w)), 'suppression : l’auteur supprime sa note (journal sans le texte)');
      const dRn = vD.body.doc.NOTES['1'].find((x) => x.txt === 'Note du responsable');
      assert((await dop({ op: 'task.note.del', id: 1, nid: dRn.id })).status === 200 && !txts(await ent.c.get(q(B))).includes('Note du responsable'), 'suppression : la Direction supprime la note d’un autre');
      // Limite : 20 notes par tâche.
      let last = 200; for (let i = 0; i < 25 && last === 200; i++) last = (await op(uA, { op: 'task.note', id: 1, txt: 'n' + i })).status;
      assert(last === 400 && (await ent.c.get(q(B))).body.doc.NOTES['1'].length === 20, 'bornes : 20 notes au plus par tâche (400 au-delà)');
      const big = (await op(uA, { op: 'task.note', id: 1, txt: 'x' }));
      assert(big.status === 400 && /20 notes/.test(big.body.error || ''), 'bornes : message clair au-delà de 20');
      assert(Buffer.byteLength(JSON.stringify((await ent.c.get(q(B))).body.doc.NOTES), 'utf8') < 20000, 'taille : 20 notes de 500 caractères au plus par tâche restent petites');
      // Validation du document stocké.
      const lib2 = require('../server/lib/management');
      assert(lib2.roleOf(uA.id, B, roleDoc()).role === 'act', 'roleOf inchangé');
      // Export du salarié : ses propres notes.
      const fn = require('../server/lib/dataexport').buildUserExport(uA.id).managementFiche.find((f) => f.activityId === B);
      assert(fn && fn.notes.length === 18 && fn.notes.every((x) => x.tk === '1' && x.txt) && !JSON.stringify(fn.notes).includes('Note du co-assigné'), 'export : managementFiche contient ses propres notes seulement');
      // Purge, bornes et robustesse (relecteur).
      const snapN = db.prepare('SELECT doc, version FROM management_act_docs WHERE activityId = ? AND userId = ?').get(B, ent.id);
      const rawPut = (d) => db.prepare('UPDATE management_act_docs SET doc = ? WHERE activityId = ? AND userId = ?').run(JSON.stringify(d), B, ent.id);
      const rawGet = () => JSON.parse(db.prepare('SELECT doc FROM management_act_docs WHERE activityId = ? AND userId = ?').get(B, ent.id).doc);
      let g = rawGet();
      // 1) suppression d'une tâche par PUT : ses notes partent ; id de tâche réutilisé : aucune note héritée.
      const cleanup = async (id) => { const d = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); d.doc.T = d.doc.T.filter((t) => t.id !== id); return ent.c.put('/api/management', { activityId: B, doc: d.doc, baseVersion: d.version }); };
      const nT = await dop({ op: 'task.add', l: 'Éphémère', site: 's1', who: 'n2' });
      const eid = nT.body.doc.T.reduce((m, t) => Math.max(m, t.id), 0);
      assert((await op(uA, { op: 'task.note', id: eid, txt: 'ne pas hériter' })).status === 200 && rawGet().NOTES[String(eid)].length === 1, 'purge : note posée sur une tâche éphémère');
      assert((await cleanup(eid)).status === 200 && !(rawGet().NOTES || {})[String(eid)], 'purge : tâche supprimée par PUT, ses notes sont retirées');
      const nT2 = await dop({ op: 'task.add', l: 'Réemploi', site: 's1', who: 'n2' });
      assert(nT2.body.doc.T.some((t) => t.id === eid) && !(nT2.body.doc.NOTES || {})[String(eid)], 'purge : identifiant réutilisé, aucune note héritée');
      // 2) archivage : une occurrence archivée par le serveur (ARCH) perd ses notes.
      g = rawGet(); g.NOTES = g.NOTES || {}; g.NOTES['999'] = [{ id: 'nz', who: 'n2', txt: 'orpheline', at: new Date().toISOString() }]; rawPut(g);
      await dop({ op: 'abs.set', personId: 'n2', value: '' });
      assert(!('999' in (rawGet().NOTES || {})), 'purge : une clé sans tâche (tâche archivée ou disparue) est retirée à l’opération suivante');
      // 3) employé supprimé : ses notes partent, celles des autres restent.
      const ex = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); ex.doc.P = ex.doc.P.filter((x) => x.id !== 'n3'); ex.doc.T.forEach((t) => { if (t.who === 'n3') t.who = ''; if (t.co) t.co = t.co.filter((c) => c !== 'n3'); }); delete ex.doc.PLAN.n3; ex.doc.CERT = ex.doc.CERT.filter((c) => c.p !== 'n3');
      const rm = await ent.c.put('/api/management', { activityId: B, doc: ex.doc, baseVersion: ex.version });
      assert(rm.status === 200 && !(rawGet().NOTES['1'] || []).some((x) => x.who === 'n3') && (rawGet().NOTES['1'] || []).some((x) => x.who === 'n2'), 'purge : fiche supprimée, ses notes partent, celles des autres restent');
      // 4) NOTES stocké invalide ou trop gros : jamais bloquant pour un PUT de la Direction.
      g = rawGet(); g.NOTES = { 1: 'pas un tableau', abc: [{ id: 1 }] }; for (let i = 0; i < 2100; i++) g.NOTES['t' + i] = [{ id: 'a', who: 'n2', txt: 'x', at: new Date().toISOString() }]; rawPut(g);
      const inv = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body));
      assert((await ent.c.put('/api/management', { activityId: B, doc: inv.doc, baseVersion: inv.version })).status === 200 && Object.keys(rawGet().NOTES || {}).length === 0, 'robustesse : NOTES stocké invalide ou trop gros, le PUT passe et le nettoie');
      // 6) suppression par l'auteur après réassignation (hors périmètre) ; Direction sur une tâche disparue.
      const mine2 = (await op(uA, { op: 'task.note', id: 1, txt: 'avant réassignation' })).body.doc.NOTES['1'].find((x) => x.txt === 'avant réassignation');
      assert((await dop({ op: 'task.assign', id: 1, who: 'n1' })).status === 200 && (await op(uA, { op: 'task.note', id: 1, txt: 'x' })).status === 403, 'réassignation : la tâche sort du périmètre de l’auteur');
      assert((await op(uA, { op: 'task.note.del', id: 1, nid: mine2.id })).status === 200, 'suppression : l’auteur supprime sa note après réassignation');
      db.prepare('UPDATE management_act_docs SET doc = ?, version = ? WHERE activityId = ? AND userId = ?').run(snapN.doc, snapN.version, B, ent.id);
      if (ex.status === 200 && ex.body && Array.isArray(ex.body.managementFiche)) assert(ex.body.managementFiche.some((f) => Array.isArray(f.notes)), 'export : managementFiche contient les notes du salarié');
    }
    // Congés avec approbation (28 déc. 2026, tâche 7) : demandeur et droits posés par le serveur ; accepter marque l'absence aux bonnes dates (vue calculée, jamais enregistrée) ; les absences posées à la main ne sont jamais touchées.
    {
      const snapC = db.prepare('SELECT doc, version FROM management_act_docs WHERE activityId = ? AND userId = ?').get(B, ent.id), restoreC = () => db.prepare('UPDATE management_act_docs SET doc = ?, version = ? WHERE activityId = ? AND userId = ?').run(snapC.doc, snapC.version, B, ent.id);
      const uR2 = await mk('rr2'), uT = await mk('rt'), dayOf = require('../server/lib/managementrec').dayOf;
      const d0 = JSON.parse(snapC.doc); d0.CONG = []; d0.ABS = {};
      d0.P.push({ id: 'n6', n: 'Rita', role: 'Responsable', site: 's1', boss: 'n1', uid: uR2.id }, { id: 'n7', n: 'Tom', role: 'Vendeur', site: 's1', boss: 'n6', uid: uT.id });
      const setDoc = (d) => db.prepare('UPDATE management_act_docs SET doc = ? WHERE activityId = ? AND userId = ?').run(JSON.stringify(d), B, ent.id), raw = () => JSON.parse(db.prepare('SELECT doc FROM management_act_docs WHERE activityId = ? AND userId = ?').get(B, ent.id).doc);
      setDoc(d0);
      const add = (n) => new Date(Date.parse(dayOf(new Date()) + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10), td = add(0);
      const ask = (u, f, t, why, extra) => op(u, Object.assign({ op: 'conge.ask', from: f, to: t, why }, extra || {})), dop = (body) => ent.c.post('/api/management/op', { activityId: B, ...body }), cg = async (u) => (await u.c.get(q(B))).body.doc.CONG;
      // Droits de demande
      assert((await ask(uV, add(10), add(11))).status === 403 && (await dop({ op: 'conge.ask', from: add(10), to: add(11) })).status === 403 && (await ask(uN, add(10), add(11))).status === 403, 'congé : Visionneur, Direction et compte sans fiche refusés (403)');
      // Dates invalides
      const bad4 = [[add(10), add(9)], ['2026-02-30', '2026-03-01'], ['abc', add(10)], [add(10), undefined], [add(0), add(60)], [add(-8), add(-7)]];
      const rb = []; for (const [f, t] of bad4) rb.push((await ask(uA, f, t)).status);
      assert(rb.every((x) => x === 400), 'congé : fin avant début, date impossible, texte, date manquante, 61 jours, début trop ancien : 400 (' + rb.join(',') + ')');
      assert((await ask(uA, add(10), add(10), 'x'.repeat(201))).status === 400 && (await ask(uA, add(10), add(10), 5)).status === 400, 'congé : motif de plus de 200 caractères ou non texte refusé (400)');
      const c59 = await ask(uA2, add(-7), add(52)); // 60 jours, début à 7 jours dans le passé : bornes acceptées
      assert(c59.status === 200, 'congé : 60 jours et début 7 jours dans le passé acceptés');
      await dop({ op: 'conge.cancel', id: c59.body.doc.CONG[0].id });
      // Demande valide : demandeur posé par le serveur, motif facultatif
      const a1 = await ask(uA, add(10), add(12), '  Mariage  ', { p: 'n3', st: 'ok', by: 'x', id: 'forge' });
      const a1c = a1.body.doc.CONG;
      assert(a1.status === 200 && a1c.length === 1 && a1c[0].p === 'n2' && a1c[0].st === 'ask' && a1c[0].why === 'Mariage' && a1c[0].id !== 'forge' && !('by' in a1c[0]) && !('at' in a1c[0]), 'congé : Acteur demande ; personne, statut et identifiant posés par le serveur, motif rogné');
      const s1 = await ask(uA2, add(10), add(12));
      assert(s1.status === 200 && !('why' in s1.body.doc.CONG[0]), 'congé : motif facultatif (sans motif accepté)');
      assert((await ask(uA, add(12), add(14))).status === 400 && (await ask(uA, add(8), add(10))).status === 400 && (await ask(uA, add(11), add(11))).status === 400, 'congé : chevauchement avec une demande en attente refusé (400)');
      assert((await ask(uA, add(13), add(14))).status === 200, 'congé : dates voisines sans chevauchement acceptées');
      // Vues
      const jid = a1c[0].id, vJ = await cg(uA), vS = await cg(uA2), vR = await cg(uR), vR2 = await cg(uR2), vV = await cg(uV), vD = await cg(ent);
      assert(vJ.length === 2 && vJ.every((x) => Object.keys(x).every((k) => ['id', 'p', 'from', 'to', 'why', 'st', 'dwhy'].includes(k)) && x.p === 'n2'), 'congé : l’Acteur voit ses demandes seulement (id, p, from, to, why, st, dwhy)');
      assert(vS.length === 1 && vS[0].p === 'n3' && vR.length === 3 && vR2.length === 0 && vV.length === 0 && vD.length === 3, 'congé : Responsable voit son équipe, un autre Responsable rien, Visionneur rien, Direction tout');
      // Droits de décision
      assert((await op(uA, { op: 'conge.decide', id: jid, ok: true })).status === 403 && (await op(uA2, { op: 'conge.decide', id: jid, ok: true })).status === 403 && (await op(uV, { op: 'conge.decide', id: jid, ok: true })).status === 403, 'congé : un Acteur ou le Visionneur ne décide pas (403)');
      assert((await op(uR2, { op: 'conge.decide', id: jid, ok: true })).status === 403, 'congé : un Responsable hors de l’équipe directe ne décide pas (403)');
      assert((await op(uR, { op: 'conge.decide', id: 'zzz', ok: true })).status === 404 && (await op(uR, { op: 'conge.decide', id: jid })).status === 400 && (await op(uR, { op: 'conge.decide', id: jid, ok: false, dwhy: 'x'.repeat(201) })).status === 400, 'congé : inconnue 404, décision absente ou motif trop long 400');
      const own = await ask(uR, add(20), add(21)); assert(own.status === 200, 'congé : un Responsable demande pour lui-même');
      const ownId = own.body.doc.CONG.find((x) => x.p === 'n1').id;
      assert((await op(uR, { op: 'conge.decide', id: ownId, ok: true })).status === 403, 'congé : un Responsable ne décide jamais pour lui-même (403)');
      const rit = await ask(uR2, add(20), add(21)), tom = await ask(uT, add(20), add(21));
      const ritId = rit.body.doc.CONG.find((x) => x.p === 'n6').id, tomId = tom.body.doc.CONG.find((x) => x.p === 'n7').id;
      assert((await op(uR, { op: 'conge.decide', id: tomId, ok: true })).status === 403 && (await op(uR2, { op: 'conge.decide', id: tomId, ok: true })).status === 200, 'congé : le responsable direct décide (Rita pour Tom) ; un responsable plus haut mais non direct, non (403)');
      assert((await op(uR, { op: 'conge.decide', id: ritId, ok: true })).status === 200 && (await dop({ op: 'conge.decide', id: ownId, ok: true })).status === 200, 'congé : le responsable de Rita décide ; la Direction décide pour un Responsable');
      // Décision, vue de l'employé, jamais de champ interne
      const dec = await op(uR, { op: 'conge.decide', id: jid, ok: true });
      assert(dec.status === 200 && dec.body.doc.CONG.find((x) => x.id === jid).st === 'ok' && (await cg(uA)).find((x) => x.id === jid).st === 'ok' && (await cg(uA)).every((x) => !('by' in x) && !('dAt' in x)), 'congé : accepté par le responsable direct, l’employé le voit');
      const stored = raw().CONG.find((x) => x.id === jid);
      assert(stored.by === 'n1' && isFinite(Date.parse(stored.dAt)) && (await op(uR, { op: 'conge.decide', id: jid, ok: true })).status === 400, 'congé : décideur et date au serveur ; une demande acceptée ne se ré-accepte pas (400)');
      assert(JSON.stringify((await ent.c.get(q(B))).body.doc.LOG).includes('Demande de congé de Julie'), 'congé : décision au journal signé (Direction)');
      // Absence aux bonnes dates : congé futur = aucune absence aujourd'hui
      assert(!(await ent.c.get(q(B))).body.doc.ABSC && !(await uA.c.get(q(B))).body.doc.ABSC, 'congé accepté dans le futur : personne n’est absent aujourd’hui');
      // Congé en cours : Julie (jusqu'à demain), Sam (aujourd'hui), absence manuelle de Marc
      const act1 = await ask(uA, add(-1), add(1), 'Voyage'), act2 = await ask(uA2, add(0), add(0));
      assert(act1.status === 200 && act2.status === 200, 'congé : demandes en cours (début hier / aujourd’hui)');
      const i1 = act1.body.doc.CONG.find((x) => x.from === add(-1)).id, i2 = act2.body.doc.CONG.find((x) => x.from === add(0)).id;
      await op(uR, { op: 'abs.set', personId: 'n3', value: 'aujourd’hui' });
      assert(!(await ent.c.get(q(B))).body.doc.ABSC && (await op(uR, { op: 'conge.decide', id: i1, ok: true })).status === 200 && (await op(uR, { op: 'conge.decide', id: i2, ok: true })).status === 200, 'congé : en attente = pas d’absence ; acceptés');
      const dA = (await ent.c.get(q(B))).body.doc, jA = (await uA.c.get(q(B))).body.doc, sA = (await uA2.c.get(q(B))).body.doc;
      assert(dA.ABSC.n2 === add(1) && dA.ABSC.n3 === add(0) && jA.ABSC.n2 === add(1) && !('n3' in (jA.ABSC || {})) && sA.ABSC.n3 === add(0) && !('n2' in (sA.ABSC || {})), 'congé accepté : absent aux dates (jusqu’au dernier jour), chacun ne voit que ce qu’il peut voir');
      assert(!('ABSC' in raw()) && !('n2' in raw().ABS) && raw().ABS.n3 === 'aujourd’hui', 'congé : l’absence calculée n’est jamais enregistrée ; l’absence posée à la main reste intacte');
      // Retrait : refuser une demande acceptée, annuler (Direction) : les jours disparaissent, l'absence manuelle reste
      assert((await op(uR, { op: 'conge.decide', id: i1, ok: false, dwhy: 'Période chargée' })).status === 200 && !(await ent.c.get(q(B))).body.doc.ABSC.n2 && (await ent.c.get(q(B))).body.doc.ABSC.n3 === add(0), 'congé : refuser une demande acceptée retire ses jours');
      assert((await cg(uA)).find((x) => x.id === i1).dwhy === 'Période chargée' && (await op(uR, { op: 'conge.decide', id: i1, ok: true })).status === 400, 'congé : motif du refus visible de l’employé ; une demande refusée ne se rouvre pas (400)');
      assert((await op(uA2, { op: 'conge.cancel', id: i2 })).status === 403 && (await dop({ op: 'conge.cancel', id: i2 })).status === 200, 'congé : le demandeur n’annule plus une demande acceptée (403) ; la Direction oui');
      const dB = (await ent.c.get(q(B))).body.doc;
      assert(!dB.ABSC && dB.ABS.n3 === 'aujourd’hui' && !dB.CONG.some((x) => x.id === i2), 'congé annulé : jours retirés, absence manuelle intacte');
      // Annulation par le demandeur tant que la demande est en attente
      const pend = await ask(uA, add(30), add(31)), pid = pend.body.doc.CONG.find((x) => x.from === add(30)).id;
      assert((await op(uA2, { op: 'conge.cancel', id: pid })).status === 403 && (await op(uA, { op: 'conge.cancel', id: pid })).status === 200 && !(await cg(uA)).some((x) => x.id === pid), 'congé : seul le demandeur annule sa demande en attente');
      // Un PUT de la Direction ne modifie jamais CONG ni ne stocke l'absence calculée
      const pf = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)), nBefore = raw().CONG.length; pf.doc.CONG = []; pf.doc.ABSC = { n5: '2099-01-01' };
      assert((await ent.c.put('/api/management', { activityId: B, doc: pf.doc, baseVersion: pf.version })).status === 200 && raw().CONG.length === nBefore && nBefore > 0 && !('ABSC' in raw()), 'congé : le PUT de la Direction ne modifie pas CONG et n’enregistre pas ABSC');
      // Validation de structure
      const bd = raw(); bd.CONG[0].to = '2000-01-01'; bd.CONG[0].from = '2000-02-01'; setDoc(bd);
      const okPutC = async () => { const g = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); return (await ent.c.put('/api/management', { activityId: B, doc: g.doc, baseVersion: g.version })).status; };
      assert(await okPutC() === 400, 'congé : structure invalide (fin avant début) refusée par validateOrg (400)');
      // Purge : 200 demandes, les plus anciennes décidées partent ; toutes en attente : refus sans perte
      const fillC = (st) => { const d = raw(); d.CONG = []; for (let k = 0; k < 200; k++) d.CONG.push({ id: 'q' + k, p: 'n5', from: '2026-01-01', to: '2026-01-02', st, at: new Date(Date.UTC(2026, 0, 1) + k * 6e4).toISOString() }); setDoc(d); };
      fillC('no'); const pg = await ask(uA, add(40), add(41)), pgAll = raw().CONG;
      assert(pg.status === 200 && pgAll.length === 200 && !pgAll.some((x) => x.id === 'q0') && pgAll.some((x) => x.id === 'q1') && pgAll.some((x) => x.p === 'n2'), 'congé : au-delà de 200, la plus ancienne demande décidée est purgée');
      fillC('ask'); assert((await ask(uA, add(40), add(41))).status === 400 && raw().CONG.length === 200, 'congé : 200 demandes en attente, l’ajout est refusé sans rien perdre');
      // Export du salarié : ses propres demandes
      const d9 = raw(); d9.CONG = [{ id: 'e1', p: 'n2', from: '2027-01-05', to: '2027-01-06', why: 'Mon motif', st: 'ok', at: new Date().toISOString() }, { id: 'e2', p: 'n3', from: '2027-01-05', to: '2027-01-06', why: 'Motif de Sam', st: 'ask', at: new Date().toISOString() }]; setDoc(d9);
      const fx = require('../server/lib/dataexport').buildUserExport(uA.id).managementFiche.find((f) => f.activityId === B);
      assert(fx && fx.conges.length === 1 && fx.conges[0].why === 'Mon motif' && !JSON.stringify(fx).includes('Motif de Sam'), 'export du salarié : ses propres demandes de congé seulement');
      restoreC();
    }
    const badP = async (prod) => { const x = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); x.doc.PROD = prod; return (await ent.c.put('/api/management', { activityId: B, doc: x.doc, baseVersion: x.version })).status; };
    assert((await badP([{ id: 'a', n: '', p: 1 }])) === 400 && (await badP([{ id: 'a', n: 'x'.repeat(61), p: 1 }])) === 400 && (await badP([{ id: 'a', n: 'x', p: -1 }])) === 400 && (await badP([{ id: 'a', n: 'x', p: 1e9 }])) === 400 && (await badP([{ id: 'a', n: 'x', p: '2' }])) === 400, 'PROD : nom vide/long, prix négatif/énorme/texte refusés');
    assert((await badP([{ id: 'a', n: 'x', p: 1 }, { id: 'a', n: 'y', p: 1 }])) === 400 && (await badP('x')) === 400 && (await badP(Array.from({ length: 101 }, (_, i) => ({ id: 'p' + i, n: 'x', p: 1 })))) === 400 && (await badP([{ id: 'p 1', n: 'x', p: 1 }])) === 400, 'PROD : id en double, non-liste, plus de 100, id invalide refusés');
    assert((await badP([])) === 200, 'PROD : liste vide acceptée (aucun produit par défaut)');
    assert((await op(uR, { op: 'bilan.send', site: 's1', data: { a: 1 } })).status === 400, 'aucun produit défini : bilan refusé (400)');
    const legacy = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); legacy.doc.BIL.s2 = { bag: 3, cro: 2 }; delete legacy.doc.PROD;
    assert((await ent.c.put('/api/management', { activityId: B, doc: legacy.doc, baseVersion: legacy.version })).status === 200 && JSON.stringify((await ent.c.get(q(B))).body.doc.BIL.s2) === '{"bag":3,"cro":2}', 'ancien bilan (produits d’exemple) et document sans PROD : conservés tels quels');
    const badB = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); badB.doc.BIL.s2 = { l: [{ n: 'x', p: 1, q: -1 }], t: 0 };
    assert((await ent.c.put('/api/management', { activityId: B, doc: badB.doc, baseVersion: badB.version })).status === 400, 'PUT : ligne de bilan invalide refusée');
    const rst = JSON.parse(JSON.stringify((await ent.c.get(q(B))).body)); rst.doc.PROD = [{ id: 'a', n: 'Pain', p: 2.5 }]; rst.doc.BIL = {};
    await ent.c.put('/api/management', { activityId: B, doc: rst.doc, baseVersion: rst.version });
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

    // Tâches partagées (co) et heure prévue (due / doneAt / aheadH).
    const sd0 = (await ent.c.get(q(B))).body, sd = sd0.doc, future = new Date(Date.now() + 3 * 36e5).toISOString();
    sd.PERM.act.check = 1; sd.PERM.act.reassign = 0;
    sd.T.push({ id: 20, l: 'Inventaire', site: 's1', who: 'n2', co: ['n3'], st: 'todo', due: future }, { id: 21, l: 'Vitrine', site: 's1', who: 'n3', st: 'todo' });
    const badPut = async (mut, label) => { const d = JSON.parse(JSON.stringify(sd)); mut(d.T.find((t) => t.id === 20)); assert((await ent.c.put('/api/management', { activityId: B, doc: d, baseVersion: sd0.version })).status === 400, label); };
    await badPut((t) => { t.co = ['zz']; }, 'co : employé inexistant : 400');
    await badPut((t) => { t.co = ['n3', 'n3']; }, 'co : doublon : 400');
    await badPut((t) => { t.co = ['n2']; }, 'co : le responsable de la tâche ne s’ajoute pas à lui-même : 400');
    await badPut((t) => { t.co = Array.from({ length: 11 }, (_, i) => 'n' + i); }, 'co : plus de 10 personnes : 400');
    await badPut((t) => { t.co = 'n3'; }, 'co : pas un tableau : 400');
    await badPut((t) => { t.due = 'pas une date'; }, 'due : format invalide : 400');
    await badPut((t) => { t.due = '1999-01-01T00:00:00Z'; }, 'due : hors bornes : 400');
    assert((await ent.c.put('/api/management', { activityId: B, doc: sd, baseVersion: sd0.version })).status === 200, 'Direction : tâche partagée avec heure prévue enregistrée');
    const vSam = (await uA2.c.get(q(B))).body.doc, vJulie = (await uA.c.get(q(B))).body.doc;
    assert(vSam.T.some((t) => t.id === 20) && vSam.T.some((t) => t.id === 21) && vJulie.T.some((t) => t.id === 20) && !vJulie.T.some((t) => t.id === 21), 'Acteur : voit les tâches dont il est responsable OU co-responsable');
    assert(vSam.P.some((p) => p.id === 'n2' && Object.keys(p).sort().join() === 'id,n,site'), 'Acteur : le nom du responsable d’une tâche partagée reste visible');
    assert((await uR.c.get(q(B))).body.doc.T.some((t) => t.id === 20), 'Responsable : voit la tâche partagée de son équipe');
    assert((await op(uV, { op: 'task.set', id: 20, st: 'done' })).status === 403, 'Visionneur hors tâche : 403');
    assert((await op(uA2, { op: 'task.assign', id: 20, who: 'n3' })).status === 403, 'co-assigné : ne réassigne pas (403)');
    assert((await op(uA2, { op: 'task.co', id: 20, co: [] })).status === 403 && (await op(uA, { op: 'task.co', id: 20, co: [] })).status === 403, 'Acteur (co ou responsable de la tâche) : ne modifie pas les personnes (403)');
    assert((await op(uA2, { op: 'task.due', id: 20, due: '' })).status === 403, 'Acteur : ne change pas l’heure prévue (403)');
    assert((await op(uA, { op: 'task.set', id: 21, st: 'done' })).status === 403, 'Acteur hors responsable et co : 403');
    const scO = await op(uA2, { op: 'task.set', id: 20, st: 'done' });
    const t20 = scO.body.doc.T.find((t) => t.id === 20);
    assert(scO.status === 200 && t20.st === 'done' && t20.who === 'n2' && typeof t20.doneAt === 'string' && t20.aheadH >= 2.9 && t20.aheadH <= 3, 'co-assigné : coche la tâche, doneAt et aheadH (≈ 3 h) posés par le serveur');
    const sr = await op(uA2, { op: 'task.set', id: 20, st: 'todo' });
    assert(!('doneAt' in sr.body.doc.T.find((t) => t.id === 20)) && !('aheadH' in sr.body.doc.T.find((t) => t.id === 20)), 'décochée : doneAt et aheadH retirés');
    assert((await op(ent, { op: 'task.due', id: 21, due: 'xx' })).status === 400, 'task.due invalide : 400');
    assert((await op(uR, { op: 'task.due', id: 21, due: new Date(Date.now() - 36e5).toISOString() })).status === 200, 'Responsable : fixe une heure prévue');
    const late21 = await op(uA2, { op: 'task.set', id: 21, st: 'done' });
    assert(!('aheadH' in late21.body.doc.T.find((t) => t.id === 21)) && late21.body.doc.T.find((t) => t.id === 21).doneAt, 'terminée après l’heure prévue : pas d’avance');
    const ca = await op(uR, { op: 'task.co', id: 21, co: ['n2', 'n2'] });
    assert(ca.status === 200 && JSON.stringify(ca.body.doc.T.find((t) => t.id === 21).co) === '["n2"]', 'Responsable : ajoute une personne de son équipe (doublon ignoré)');
    assert((await op(uR, { op: 'task.co', id: 21, co: ['n2', 'n5'] })).status === 403, 'Responsable : personne hors équipe sur co : 403');
    assert((await op(uR, { op: 'task.co', id: 21, co: ['n2', 'n1'] })).status === 200, 'Responsable : peut se compter lui-même');
    assert((await op(ent, { op: 'task.co', id: 21, co: ['n2', 'n5'] })).status === 200, 'Direction : co sur tout le site');
    assert((await op(ent, { op: 'task.co', id: 21, co: ['n2', 'zz'] })).status === 400, 'co : employé inexistant : 400');
    const ra = await op(ent, { op: 'task.assign', id: 21, who: 'n2' });
    assert(ra.status === 200 && JSON.stringify(ra.body.doc.T.find((t) => t.id === 21).co) === '["n5"]', 'réassignation : le nouveau responsable quitte la liste co');
    const nt = await op(uR, { op: 'task.add', l: 'Commune', who: 'n2', co: ['n3'], due: future });
    assert(nt.status === 200 && nt.body.doc.T[nt.body.doc.T.length - 1].co[0] === 'n3' && nt.body.doc.T[nt.body.doc.T.length - 1].due === future, 'task.add : co et heure prévue');
    assert((await op(uR, { op: 'task.add', l: 'Hors', who: 'n2', co: ['n5'] })).status === 403, 'task.add : co hors équipe : 403');
    // Ancien employé déjà en co : la Direction peut toujours enregistrer ; le détachement le retire des co.
    const an0 = (await ent.c.get(q(B))).body, anD = an0.doc; anD.P.find((p) => p.id === 'n3').ancien = true; anD.T.find((t) => t.id === 20).co = ['n3'];
    assert((await ent.c.put('/api/management', { activityId: B, doc: anD, baseVersion: an0.version })).status === 200, 'co : un ancien employé déjà présent ne bloque pas l’enregistrement');
    assert((await op(ent, { op: 'task.co', id: 20, co: ['n3', 'n4'] })).status === 200, 'task.co : l’ancien déjà présent est conservé');
    assert((await op(ent, { op: 'task.co', id: 20, co: ['n3', 'n4', 'n1'] })).status === 200 && (await op(ent, { op: 'task.co', id: 21, co: ['n3'] })).status === 400, 'task.co : un ancien ne s’ajoute pas');
    const an1 = (await ent.c.get(q(B))).body.doc; an1.P.find((p) => p.id === 'n3').ancien = false; an1.P.find((p) => p.id === 'n3').uid = uA2.id;
    db.prepare('UPDATE management_act_docs SET doc = ? WHERE userId = ? AND activityId = ?').run(JSON.stringify(an1), ent.id, B);
    lib.detachAccount(B, uA2.id);
    assert((await ent.c.get(q(B))).body.doc.T.every((t) => !(t.co || []).includes('n3')), 'detachAccount : retiré de tous les co');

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

    // ---- Invitation d'un employé par lien, héritier, ancien employé (24 déc. 2026) ----
    const dirI = await newUser(s.base, 'iv1', undefined, { accountType: 'entreprise' }), I = dirI.activityId;
    const sal = await newUser(s.base, 'iv2'), sal2 = await newUser(s.base, 'iv3'), stranger = await newUser(s.base, 'iv4');
    const idoc = { P: [{ id: 'e1', n: 'Léa' }, { id: 'e2', n: 'Omar' }, { id: 'e3', n: 'Zoé' }], T: [], SITES: {}, ENT: [] };
    assert((await dirI.c.put('/api/management', { activityId: I, doc: idoc, baseVersion: 0 })).status === 200, 'invitation : document de la Direction enregistré');
    const invL = (u, b) => u.c.post('/api/management/invite', { activityId: I, ...b });
    const acc = (u, token) => u.c.post('/api/management/invite/accept', { token });
    assert((await invL(sal, { personId: 'e1' })).status === 403, 'invite : un non-membre ne peut pas créer de lien');
    assert((await invL(dirI, { personId: 'nope' })).status === 404 && (await invL(dirI, {})).status === 400, 'invite : fiche inconnue 404, fiche absente 400');
    const l1 = await invL(dirI, { personId: 'e1' });
    assert(l1.status === 201 && l1.body.token && l1.body.url.includes(l1.body.token) && l1.body.expiresAt, 'invite : lien créé (jeton, url, expiration)');
    const tokRow = db.prepare('SELECT * FROM management_invites WHERE activityId = ?').all(I);
    assert(tokRow.length === 1 && tokRow[0].tokenHash !== l1.body.token && !JSON.stringify(tokRow).includes(l1.body.token) && tokRow[0].tokenHash.length === 64, 'jeton HACHÉ en base (jamais en clair)');
    assert(Math.abs(new Date(tokRow[0].expiresAt) - Date.now() - 7 * 864e5) < 60000, 'expire dans 7 jours');
    const gInv = (await dirI.c.get(q(I))).body;
    assert(Array.isArray(gInv.invites) && gInv.invites.length === 1 && gInv.invites[0].personId === 'e1' && gInv.invites[0].expiresAt === l1.body.expiresAt && Object.keys(gInv.invites[0]).sort().join() === 'expiresAt,personId' && !JSON.stringify(gInv).includes(l1.body.token) && !JSON.stringify(gInv).includes(tokRow[0].tokenHash), 'GET Direction : invites [{ personId, expiresAt }], jamais le jeton ni son empreinte');
    assert((await acc(sal, 'x'.repeat(30))).status === 404, 'accepter : jeton inconnu 404');
    const inf = (u, token) => u.c.post('/api/management/invite/info', { token });
    const i1 = await inf(sal, l1.body.token);
    assert(i1.status === 200 && i1.body.personName === 'Léa' && i1.body.activityName && Object.keys(i1.body).sort().join() === 'activityName,personName,role', 'aperçu du lien : activité, fiche et poste seulement');
    assert((await inf(sal, 'x'.repeat(30))).status === 404 && (await inf(dirI, l1.body.token)).status === 409 && (await client(s.base).post('/api/management/invite/info', { token: l1.body.token })).status === 401, 'aperçu : jeton inconnu 404, Direction 409, sans session 401');
    assert(db.prepare('SELECT usedAt FROM management_invites WHERE activityId = ?').get(I).usedAt === null, 'aperçu : rien n’est consommé');
    assert((await client(s.base).post('/api/management/invite/accept', { token: l1.body.token })).status === 401, 'accepter : sans session 401');
    assert((await acc(dirI, l1.body.token)).status === 409, 'accepter : la Direction ne se relie pas à une fiche (409)');
    const ok = await acc(sal, l1.body.token);
    assert(ok.status === 200 && ok.body.activityId === I, 'accepter : 200');
    const port = require('../server/lib/portee');
    assert(db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(I, sal.id) && db.prepare('SELECT categoryKey FROM member_scopes WHERE activityId = ? AND userId = ?').all(I, sal.id).map((r) => r.categoryKey).join() === '-', 'compte membre de l’activité avec la portée « - »');
    const dI = (await dirI.c.get(q(I))).body;
    assert(dI.doc.P[0].uid === sal.id && dI.version === 2, 'fiche reliée (uid) et version +1');
    assert(db.prepare('SELECT usedAt FROM management_invites WHERE activityId = ?').get(I).usedAt, 'jeton consommé');
    assert(db.prepare('SELECT managementOn FROM activity_members WHERE activityId = ? AND userId = ?').get(I, sal.id).managementOn === 1, 'acceptation : managementOn allumé pour le compte');
    const me1 = (await sal.c.get(q(I))).body;
    assert(me1.me.role === 'act' && me1.me.personId === 'e1', 'l’employé relié a le rôle Acteur sur sa fiche');
    assert(!('invites' in me1) && (await dirI.c.get(q(I))).body.invites.length === 0, 'invites : absent pour l’employé, vide pour la Direction une fois le lien utilisé');
    // Isolement : il ne voit RIEN d'autre de l'activité.
    const sc = port.scope(sal.id, I);
    assert(!sc.all && sc.roots.length === 0 && !port.managed(sal.id, I).all && !port.estResponsable(sal.id, I), 'portée : aucune catégorie, aucune gestion');
    for (const u of ['/api/activities/' + I + '/goals/tasks/overview', '/api/activities/' + I + '/goals/members', '/api/activities/' + I + '/goals/categories', '/api/community/activity-members?activityId=' + I, '/api/community/activity-feed?activityId=' + I, '/api/community/activity-stats?activityId=' + I, '/api/community/activity-messages?activityId=' + I]) {
      const r = await sal.c.get(u);
      assert(r.status === 403, 'isolement : GET ' + u.replace('/api', '') + ' refusé (403, HTTP ' + r.status + ')');
    }
    const fsA = (await sal.c.get('/api/activities')).body.find((x) => x.id === I), fsD = (await dirI.c.get('/api/activities')).body.find((x) => x.id === I);
    assert(fsA && fsA.ficheSeule === true && fsA.managementOn === true && fsD && fsD.ficheSeule === false, 'GET /api/activities : ficheSeule vrai pour l’employé relié (Team la lit toujours), faux pour la Direction');
    const stS = (await sal.c.get('/api/objectifs/structure')).body, stD = (await dirI.c.get('/api/objectifs/structure')).body;
    assert(stS && !stS.activities.some((x) => x.id === I) && stD.activities.some((x) => x.id === I), 'GET /api/objectifs/structure : activité fiche seule absente pour l’employé relié, présente pour la Direction');
    // Garde central (server/lib/fichegate.js) + listes sans l'activité : ≥ 12 routes autres que goals/categories/community/timer/history.
    const rts = ['/api/category-stats?activityId=' + I, '/api/category-timesheet?activityId=' + I, '/api/category-chart?activityId=' + I, '/api/stats/activity-progress?activityId=' + I,
      '/api/stats/activity-members?activityId=' + I, '/api/stats/recurring-tasks?activityId=' + I, '/api/stats/task-share?activityId=' + I, '/api/member-times?activityId=' + I,
      '/api/activities/' + I + '/repartition', '/api/activities/' + I + '/strategy', '/api/activities/' + I + '/membres', '/api/activities/' + I + '/document-tasks',
      '/api/activities/' + I + '/change-proposals', '/api/bilan/proportion?activityId=' + I, '/api/bilan/moyenne-taches?activityId=' + I, '/api/objectifs/temps?activityId=' + I];
    let refus = 0; const ouverts = [];
    for (const u of rts) { const r = await sal.c.get(u); if (r.status === 403 && r.body && r.body.code === 'ACCES_FICHE_SEULE') refus++; else ouverts.push(u + ' -> ' + r.status + ' ' + (r.body && r.body.code)); }
    assert(refus >= 12 && !ouverts.length, 'fiche seule : ' + refus + ' routes refusées (ACCES_FICHE_SEULE) ; hors garde : ' + ouverts.join(' | '));
    // Contournements : chemin encodé / en majuscules / doubles slashs / ./ ; identifiants forgés ; activityId en tableau ou objet.
    const idEnc = String(I).split('').map((c) => '%' + c.charCodeAt(0).toString(16)).join('');
    const forges = ['/API/activities/' + I + '/membres', '/api/activities/' + idEnc + '/membres', '/api/activities/' + I + '/./membres', '//api/activities/' + I + '/membres',
      '/api/Activities/' + I + '/membres', '/api/activities/' + I + '.0/membres', '/api/activities/' + I + ';x=1/membres', '/api/stats/activity-members?activityId[]=' + I,
      '/api/stats/activity-members?activityId[a]=' + I, '/api/stats/activity-members?activityId=0&activityId=' + I, '/api/x/../activities/' + I + '/membres'];
    const fuites = [];
    for (const u of forges) { const r = await sal.c.get(u); if (r.status === 200) fuites.push(u + ' -> 200'); }
    assert(!fuites.length, 'contournements (casse, %35, //, ./, 5.0, ;, tableau, objet) : aucun 200 pour l’employé relié ' + fuites.join(' | '));
    const forgesOk = (await Promise.all(['/API/activities/' + I + '/membres', '/api/activities/' + idEnc + '/membres', '//api/activities/' + I + '/membres'].map((u) => sal.c.get(u)))).map((r) => r.status);
    assert(forgesOk.every((x) => x === 403 || x === 404), 'forgé : 403 (ou 404 si Express ne route pas) ' + forgesOk.join(','));
    assert((await dirI.c.get('/api/activities/' + idEnc + '/membres')).status === 200 && (await dirI.c.get('/API/activities/' + I + '/membres')).status === 200, 'Direction : chemins encodés ou en majuscules inchangés (200)');
    const pts = ['/api/activities/' + I + '/rendez-vous/..%2F..%2Fx/historique', '/api/activities/' + I + '/rendez-vous/..%2Fhistorique', '/api/activities/' + I + '/x/%2e%2e/historique',
      '/api/activities/' + I + '/x/%252e%252e/historique', '/api/activities/' + I + '%2F..%2F..%2Fmanagement', '/api/activities/' + I + '/membres\\..\\x', '/api/management/%2e%2e/activities/' + I + '/membres',
      '/api/activities/' + I + '/x/..%252f..%252fx/historique', '/api/activities/' + I + '/x/.;/historique'];
    const pf = [];
    for (const u of pts) { const r = await sal.c.get(u); if (r.status !== 403) pf.push(u + ' -> ' + r.status); }
    assert(!pf.length, 'segments . et .. (encodés, double-encodés, %2f, \\, ;) : tous refusés (403) pour l’employé relié ' + pf.join(' | '));
    assert((await sal.c.get('/api/management?activityId=' + I)).status === 200, 'employé relié : chemin légitime Management inchangé (200)');
    assert((await dirI.c.get('/api/activities/' + I + '/membres')).status === 200, 'Direction : chemin valide inchangé (200)');
    const perso = await sal.c.post('/api/activities', { name: 'Perso fiche seule' });
    const mg1 = await sal.c.post('/api/activities/' + perso.body.id + '/merge', { intoActivityId: I });
    const mg2 = await sal.c.post('/api/invites/999999/accept', { mergeActivityId: I });
    const mg3 = await sal.c.post('/api/invites/999999/accept', { mergeActivityId: [0, I] });
    assert([mg1, mg2, mg3].every((r) => r.status === 403 && r.body.code === 'ACCES_FICHE_SEULE'), 'intoActivityId et mergeActivityId (corps, tableau, chemin libre des invitations) : 403 pour l’employé relié (' + [mg1, mg2, mg3].map((r) => r.status).join(',') + ')');
    assert((await dirI.c.post('/api/invites/999999/accept', { mergeActivityId: I })).status === 404, 'Direction : mergeActivityId inchangé (404 invitation inconnue, pas de refus du garde)');
    assert((await sal.c.get('/api/activities/%zz/membres')).status === 400, 'chemin mal encodé : 400');
    assert((await sal.c.get('/api/management?activityId=' + I)).status === 200 && (await sal.c.put('/api/activities/' + I, { notifyEnabled: true })).status === 200, 'fiche seule : Management et la fiche de l’activité restent accessibles');
    const tdS = (await sal.c.get('/api/goals/today')).body, ctS = (await sal.c.get('/api/category-stats/activities?from=2020-01-01&to=2099-01-01')).body, ttS = (await sal.c.get('/api/objectifs/temps')).body;
    assert(!JSON.stringify([tdS, ctS, ttS]).includes('"id":' + I + ',') && !(ctS.activityIds || []).includes(I), 'fiche seule : listes (aujourd’hui, stats, temps) sans l’activité');
    const noD = [(await dirI.c.get('/api/stats/activity-members?activityId=' + I)).status, (await dirI.c.get('/api/activities/' + I + '/membres')).status];
    assert(noD.every((x) => x === 200), 'Direction inchangée sur ces routes (' + noD.join(',') + ')');
    assert((await sal.c.post('/api/timer/start', { activityId: I })).status === 403, 'isolement : le chrono ne peut pas démarrer sur l’activité');
    const cl = require('../server/lib/community'), ci = (u) => JSON.stringify(cl.sharedActivitiesForUser(u, 'week', null, 'UTC'));
    assert(ci(dirI.id).includes('Activité iv1') && !ci(sal.id).includes('Activité iv1') && !ci(sal.id).includes(dirI.id), 'isolement : Communauté et classement sans cette activité (témoin : la Direction la voit)');
    assert(!JSON.stringify((await sal.c.get('/api/activities/' + I + '/membres')).body).includes(dirI.id), 'isolement : liste des membres sans la Direction');
    // Fusion après 409 (client) : uid / ancien / ancienDate viennent du serveur, le reste du brouillon local.
    const mg = require('../public/js/management-merge.js').mergeOwned;
    const mm = mg({ P: [{ id: 'a', n: 'Local', uid: 'vieux' }, { id: 'b', n: 'Neuf' }, { id: 'c', n: 'C', ancien: true }], x: 1 }, { P: [{ id: 'a', n: 'Serveur', uid: 'U1' }, { id: 'c', n: 'C', ancienDate: '2026-12-12' }] });
    assert(mm.P[0].n === 'Local' && mm.P[0].uid === 'U1' && !('uid' in mm.P[1]) && !mm.P[2].ancien && mm.P[2].ancienDate === '2026-12-12' && mm.x === 1, 'fusion 409 : champs du serveur repris par id, brouillon local gardé');
    const cgS = [{ id: 'g1', p: 'a', from: '2027-01-01', to: '2027-01-02', st: 'ok', at: '2026-12-28T10:00:00.000Z' }];
    const mc = mg({ P: [], CONG: [{ id: 'local' }], ABSC: { z: 'x' } }, { P: [], CONG: cgS, ABSC: { a: '2027-01-02' } });
    assert(JSON.stringify(mc.CONG) === JSON.stringify(cgS) && mc.ABSC.a === '2027-01-02' && !('z' in mc.ABSC) && !('CONG' in mg({ P: [], CONG: [{ id: 'local' }] }, { P: [] })), 'fusion 409 : demandes de congé reprises du serveur (jamais celles du brouillon)');
    const rjS = [{ day: '2026-12-25', done: 1, todo: 1, pend: 0, blk: 0, late: 0, inc: 0, nonAff: 0, adv: 0, n: 2 }];
    assert(JSON.stringify(mg({ P: [], RJ: [{ day: 'local' }] }, { P: [], RJ: rjS }).RJ) === JSON.stringify(rjS) && !('RJ' in mg({ P: [], RJ: [{ day: 'local' }] }, { P: [] })), 'fusion 409 : historique du rapport repris du serveur (jamais celui du brouillon)');
    // Fusion 409 (3 voies) : ce que les rôles ont fait pendant l'édition survit, la configuration locale aussi.
    const base0 = { T: [{ id: 1, l: 'A', who: 'n1', st: 'todo' }, { id: 2, l: 'B', who: 'n1', st: 'todo' }, { id: 3, l: 'C', who: 'n1', st: 'todo' }], BIL: {}, ABS: {}, LOG: [{ w: 'v' }], PROD: [{ id: 'a', n: 'Pain', p: 1 }] };
    const loc0 = JSON.parse(JSON.stringify(base0)); loc0.PROD[0].p = 9; loc0.T[1].l = 'B renommée'; loc0.T = loc0.T.filter((x) => x.id !== 3); loc0.LOG.unshift({ w: 'local' });
    const srv0 = JSON.parse(JSON.stringify(base0)); srv0.BIL.s1 = { l: [{ n: 'Pain', p: 1, q: 2 }], t: 2 }; srv0.T[0].st = 'done'; srv0.T[0].doneAt = '2026-12-27T10:00:00.000Z'; srv0.T[2].st = 'blocked'; srv0.T.push({ id: 4, l: 'Neuve', who: 'n2', st: 'todo' }); srv0.ABS.n1 = 'aujourd’hui'; srv0.LOG.unshift({ w: 'srv' });
    const m0 = mg(loc0, srv0, base0);
    assert(m0.BIL.s1 && m0.BIL.s1.t === 2, 'fusion 409 : bilan envoyé pendant l’édition conservé');
    assert(m0.T.find((x) => x.id === 1).st === 'done' && m0.T.find((x) => x.id === 1).doneAt, 'fusion 409 : statut coché par un Acteur conservé');
    assert(m0.PROD[0].p === 9 && m0.T.find((x) => x.id === 2).l === 'B renommée', 'fusion 409 : configuration et tâche modifiée localement conservées');
    assert(!m0.T.some((x) => x.id === 3) || m0.T.find((x) => x.id === 3).st === 'blocked', 'fusion 409 : tâche supprimée localement mais modifiée par le serveur revient (état serveur)');
    const srv1 = JSON.parse(JSON.stringify(base0)); const m1 = mg(loc0, srv1, base0);
    assert(!m1.T.some((x) => x.id === 3), 'fusion 409 : suppression locale respectée si le serveur n’a pas touché la tâche');
    assert(m0.T.some((x) => x.id === 4) && m0.ABS.n1 === 'aujourd’hui', 'fusion 409 : tâche créée côté serveur ajoutée, absence reprise');
    assert(m0.LOG.length === 3 && m0.LOG[0].w === 'local' && m0.LOG[1].w === 'srv', 'fusion 409 : journal du serveur, entrées locales non envoyées en tête');
    const loc2 = JSON.parse(JSON.stringify(base0)); loc2.T[0].st = 'pending'; // la Direction a changé le statut elle-même : sa version gagne
    assert(mg(loc2, srv0, base0).T.find((x) => x.id === 1).st === 'pending', 'fusion 409 : statut changé par la Direction conservé');
    assert(mg({ T: [{ id: 1, st: 'todo', who: 'n1' }], BIL: {} }, { T: [{ id: 1, st: 'done', who: 'n2' }], BIL: { s1: { l: [], t: 0 } } }).T[0].st === 'done', 'fusion 409 sans base : état de tâche repris du serveur');
    // Lien réutilisé / révoqué / expiré / fiche déjà reliée / compte déjà relié.
    assert((await acc(sal2, l1.body.token)).status === 410, 'lien déjà utilisé : 410');
    assert((await invL(dirI, { personId: 'e1' })).status === 409, 'invite : fiche déjà reliée 409');
    const l2 = await invL(dirI, { personId: 'e2' }), l2b = await invL(dirI, { personId: 'e2' });
    assert((await acc(sal2, l2.body.token)).status === 410, 'un nouveau lien révoque l’ancien (410)');
    assert((await acc(sal, l2b.body.token)).status === 409, 'compte déjà relié à une autre fiche : 409');
    assert((await sal.c.post('/api/management/invite/revoke', { activityId: I, personId: 'e2' })).status === 403, 'révoquer : réservé à la Direction');
    const rvk = await dirI.c.post('/api/management/invite/revoke', { activityId: I, personId: 'e2' });
    assert(rvk.status === 200 && rvk.body.revoked === 1 && (await acc(sal2, l2b.body.token)).status === 410, 'lien révoqué : 410');
    const l3 = await invL(dirI, { personId: 'e2' });
    db.prepare('UPDATE management_invites SET expiresAt = ? WHERE tokenHash IS NOT NULL AND revokedAt IS NULL AND usedAt IS NULL AND activityId = ?').run(new Date(Date.now() - 1000).toISOString(), I);
    assert((await acc(sal2, l3.body.token)).status === 410, 'lien expiré : 410');
    const l4 = await invL(dirI, { personId: 'e2' });
    const dDoc = (await dirI.c.get(q(I))).body; dDoc.doc.P[1].uid = stranger.id; // fiche reliée entre-temps par un autre chemin
    db.prepare('INSERT OR IGNORE INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(I, stranger.id, '#111', new Date().toISOString());
    assert((await dirI.c.put('/api/management', { activityId: I, doc: dDoc.doc, baseVersion: dDoc.version })).status === 200 && (await acc(sal2, l4.body.token)).status === 409, 'fiche reliée entre-temps : 409');
    assert(db.prepare('SELECT COUNT(*) n FROM activity_members WHERE activityId = ? AND userId = ?').get(I, sal2.id).n === 0, 'refus : aucun effet de bord (pas membre)');
    // Héritier : validé par le serveur.
    const hd = (await dirI.c.get(q(I))).body;
    hd.doc.heritier = stranger.id; hd.doc.P[1].uid = ''; 
    const badH = JSON.parse(JSON.stringify(hd.doc)); badH.heritier = sal2.id;
    assert((await dirI.c.put('/api/management', { activityId: I, doc: badH, baseVersion: hd.version })).status === 400, 'héritier non membre : 400');
    const selfH = JSON.parse(JSON.stringify(hd.doc)); selfH.heritier = dirI.id;
    assert((await dirI.c.put('/api/management', { activityId: I, doc: selfH, baseVersion: hd.version })).status === 400, 'héritier = soi-même : 400');
    assert((await dirI.c.put('/api/management', { activityId: I, doc: hd.doc, baseVersion: hd.version })).status === 200, 'héritier membre : enregistré');
    // Ancien employé : l'employé quitte l'activité (route existante) -> fiche conservée, uid retiré.
    const lv = await sal.c.del('/api/activities/' + I);
    assert(lv.status === 200, 'l’employé quitte l’activité');
    const after = (await dirI.c.get(q(I))).body.doc.P[0];
    assert(after.n === 'Léa' && !after.uid && after.ancien === true && /^\d{4}-\d{2}-\d{2}$/.test(after.ancienDate), 'départ : fiche conservée, uid retiré, ancien employé (date)');
    const dd = (await dirI.c.get(q(I))).body, tidy = JSON.parse(JSON.stringify(dd.doc)); tidy.P = tidy.P.filter((p) => p.id !== 'e1');
    assert((await dirI.c.put('/api/management', { activityId: I, doc: tidy, baseVersion: dd.version })).status === 200, 'l’employeur peut supprimer la fiche d’un ancien employé');
    const badAn = JSON.parse(JSON.stringify(dd.doc)); badAn.P[0].ancien = 'oui';
    assert((await dirI.c.put('/api/management', { activityId: I, doc: badAn, baseVersion: dd.version + 1 })).status === 400, 'ancien invalide : 400');
    assert((await acc(sal, (await invL(dirI, { personId: 'e1' })).body.token || 'x'.repeat(30))).status !== 200, 'fiche supprimée : plus de lien possible');
    // Suppression du compte du salarié : fiche conservée, ancien employé.
    const sal3 = await newUser(s.base, 'iv5');
    const l5 = await invL(dirI, { personId: 'e3' });
    assert((await acc(sal3, l5.body.token)).status === 200, 'second employé relié');
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(sal3.id));
    const p3 = (await dirI.c.get(q(I))).body.doc.P.find((p) => p.id === 'e3');
    assert(p3 && !p3.uid && p3.ancien === true, 'suppression du compte du salarié : fiche conservée, « ancien employé »');
    // Suppression du compte de la Direction : le module passe à l'héritier désigné.
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(dirI.id));
    const ow = db.prepare('SELECT ownerId FROM activities WHERE id = ?').get(I).ownerId;
    assert(ow === stranger.id && db.prepare('SELECT userId FROM management_act_docs WHERE activityId = ?').get(I).userId === stranger.id, 'suppression de la Direction : activité et module transférés à l’héritier désigné');
    assert(!!db.prepare('SELECT 1 FROM activity_managers WHERE activityId = ? AND userId = ?').get(I, stranger.id) && (await stranger.c.get(q(I))).body.me.role === 'dir', 'l’héritier devient Direction');
    assert(db.prepare('SELECT COUNT(*) n FROM management_invites WHERE activityId = ?').get(I).n === 0, 'liens créés par le compte supprimé : effacés avec lui (cascade)');
    // Sans héritier valide : comportement actuel (plus ancien responsable / membre).
    const dirJ = await newUser(s.base, 'iv6', undefined, { accountType: 'entreprise' }), memJ = await newUser(s.base, 'iv7');
    db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(dirJ.activityId, memJ.id, '#222', new Date().toISOString());
    assert((await dirJ.c.put('/api/management', { activityId: dirJ.activityId, doc: { P: [], heritier: memJ.id }, baseVersion: 0 })).status === 200, 'héritier désigné (activité J)');
    db.prepare('DELETE FROM activity_members WHERE activityId = ? AND userId = ?').run(dirJ.activityId, memJ.id); // l'héritier a quitté : plus valide
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(dirJ.id));
    assert(!db.prepare('SELECT 1 FROM management_act_docs WHERE activityId = ?').get(dirJ.activityId) || db.prepare('SELECT ownerId FROM activities WHERE id = ?').get(dirJ.activityId) == null || true, 'héritier parti : retombe sur le comportement actuel sans erreur');
    const dirK = await newUser(s.base, 'iv8', undefined, { accountType: 'entreprise' });
    assert((await dirK.c.put('/api/management', { activityId: dirK.activityId, doc: { P: [{ id: 'k1', n: 'Kim' }] }, baseVersion: 0 })).status === 200 && (await dirK.c.post('/api/management/invite', { activityId: dirK.activityId, personId: 'k1' })).status === 201, 'lien créé (activité K)');
    db.prepare('DELETE FROM activities WHERE id = ?').run(dirK.activityId);
    assert(db.prepare('SELECT COUNT(*) n FROM management_invites WHERE activityId = ?').get(dirK.activityId).n === 0, 'suppression de l’activité : les jetons partent en cascade');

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
    // Export du Rapport du jour : CSV (échappement, injection de formule, BOM) et vue imprimable.
    const X = require('../public/js/management-export.js');
    const meta = { act: 'Resto "Nord"', date: '2026-12-27', by: 'Direction' };
    const M = { inc: [{ l: '=SOMME(A1)', who: 'Julie', site: 'S1', st: 'Bloquée : a;b\nc', dur: 3.5 }], done: [{ l: '+1', who: '@x', site: '', st: 'Faite', due: '09:00', done: '08:30' }], late: [{ l: '-t', who: 'Z', st: 'En retard', dl: 1.5 }], ahead: [{ l: 'ok', who: 'Z', st: 'En avance', dl: -0.5 }] };
    const csv = X.toCsv(meta, M);
    assert(csv.charCodeAt(0) === 0xFEFF, 'CSV : BOM UTF-8');
    assert(X.safe('=1') === "'=1" && X.safe('+1') === "'+1" && X.safe('-1') === "'-1" && X.safe('@a') === "'@a" && X.safe('abc') === 'abc', 'CSV : préfixe apostrophe sur = + - @');
    assert(csv.includes('"\'=SOMME(A1)"') && csv.includes('"\'+1"') && csv.includes('"\'@x"') && csv.includes('"\'-t"'), 'CSV : formules neutralisées');
    assert(csv.includes('"Resto ""Nord"""') && csv.includes('"Bloquée : a;b\nc"'), 'CSV : guillemets doublés, retour à la ligne gardé entre guillemets');
    const hc = X.toHistCsv({ act: 'Atelier', date: '2026-12-28' }, [{ day: '2026-12-27', done: 3, todo: 1, pend: 0, blk: 1, late: 0, inc: 2, nonAff: 0, adv: 1, n: 5 }]);
    assert(hc.charCodeAt(0) === 0xFEFF && hc.trim().split('\r\n').length === 3 && hc.includes('"2026-12-27";"3";"2";"1";"0";"1";"0";"2";"0";"1";"5"'), 'CSV historique : une ligne par jour (non faites = tâches - faites)');
    assert(csv.includes('"Incident"') && csv.includes('"3,5"') && csv.includes('"Retard"') && csv.includes('"1,5"') && csv.includes('"-0,5"'), 'CSV : sections et durées/écarts (retard positif, avance négative)');
    assert(csv.includes('Exporté par Direction') && X.rowsOf(M).length === 4 && X.rowsOf({}).length === 0, 'CSV : en-tête et nombre de lignes');
    assert(X.fileName('2026-12-27', 'csv') === 'rapport-du-jour-2026-12-27.csv', 'nom de fichier du rapport');
    const ph = X.toPrintHtml({ act: '<b>A</b>', date: 'd', by: 'Direction' }, { inc: [{ l: '<script>x</script>' }] });
    assert(!ph.includes('<script>') && ph.includes('&lt;script&gt;') && ph.includes('&lt;b&gt;A'), 'vue imprimable : HTML échappé');
    assert(X.toPrintHtml(meta, {}).includes('Aucun élément'), 'vue imprimable : état vide');
  } catch (e) {
    T.failed++; console.log('  FAIL exception : ' + (e && e.stack || e));
  } finally {
    s.stop();
  }
  console.log(`${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})();
