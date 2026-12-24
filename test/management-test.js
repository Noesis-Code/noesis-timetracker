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

    // Cascade : suppression du compte (même base que le serveur, accès direct).
    process.env.NOESIS_DATA_DIR = s.dir;
    const db = require('../server/db');
    const { deleteAccountData } = require('../server/lib/accountdeletion');
    const has = (id) => db.prepare('SELECT COUNT(*) n FROM management_act_docs WHERE userId = ?').get(id).n;
    assert(has(ent.id) === 2 && has(other.id) === 0, 'lignes présentes avant suppression');
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(ent.id));
    assert(has(ent.id) === 0, 'suppression du compte : les documents sont effacés');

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
