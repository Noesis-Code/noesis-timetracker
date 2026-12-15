// Test fonctionnel HTTP du module « Management » (document JSON versionné par compte entreprise).
// Usage : node test/management-test.js (serveur réel, données temporaires, aucun appel réseau).
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const ind = await newUser(s.base, 'mgi');
    const ent = await newUser(s.base, 'mge', undefined, { accountType: 'entreprise' });
    const other = await newUser(s.base, 'mgo', undefined, { accountType: 'entreprise' });

    // Compte individu : refusé (403), même avec le module activé ; sans session : 401.
    const g0 = await ind.c.get('/api/management');
    assert(g0.status === 403 && /entreprise/i.test(g0.body.error || ''), 'compte individu : GET refusé (403)');
    assert((await ind.c.put('/api/management', { doc: { a: 1 }, baseVersion: 0 })).status === 403, 'compte individu : PUT refusé (403)');
    assert((await ind.c.put(`/api/profile/${ind.id}/modules`, { modules: { management: true } })).status === 403, 'compte individu : activer le module refusé (403)');
    assert((await client(s.base).get('/api/management')).status === 401, 'sans session : 401');

    // Compte entreprise : module inactif par défaut -> 403 module_off ; actif -> accès.
    const me = await ent.c.get(`/api/profile/${ent.id}/modules`);
    if (me.body.managementAllowed !== true) assert(false, 'GET modules expose managementAllowed pour un compte entreprise (ou accountType non pris : ' + JSON.stringify(me.body.managementAllowed) + ')');
    else assert(true, 'GET modules expose managementAllowed pour un compte entreprise');
    assert(me.body.modules.management === false, 'module management inactif par défaut');
    const off = await ent.c.get('/api/management');
    assert(off.status === 403 && off.body.code === 'module_off' && off.body.module === 'management', 'module inactif : 403 module_off');
    const on = await ent.c.put(`/api/profile/${ent.id}/modules`, { modules: { management: true } });
    assert(on.status === 200 && on.body.modules.management === true, 'activation du module acceptée (compte entreprise)');
    assert(on.body.modules.stats === true && on.body.modules.roadmap === true, 'les ensembles Chrono / Feuille de route restent inchangés');
    assert((await ent.c.put(`/api/profile/${ent.id}/modules`, { modules: { stats: false, roadmap: false } })).status >= 400, "règle « au moins un ensemble » inchangée (management ne compte pas)");

    // Lecture vide, écriture, relecture.
    const g1 = await ent.c.get('/api/management');
    assert(g1.status === 200 && g1.body.doc === null && g1.body.version === 0, 'GET vide : doc null, version 0');
    const doc1 = { people: [{ id: 'p1', n: 'Marc' }], tasks: [] };
    const p1 = await ent.c.put('/api/management', { doc: doc1, baseVersion: 0 });
    assert(p1.status === 200 && p1.body.version === 1, 'PUT initial : version 1');
    const g2 = await ent.c.get('/api/management');
    assert(g2.status === 200 && g2.body.version === 1 && JSON.stringify(g2.body.doc) === JSON.stringify(doc1), 'GET relit le document et la version');

    // Conflit de version.
    const stale = await ent.c.put('/api/management', { doc: { people: [] }, baseVersion: 0 });
    assert(stale.status === 409 && stale.body.version === 1 && stale.body.error, 'version périmée : 409 avec la version courante');
    assert(JSON.stringify((await ent.c.get('/api/management')).body.doc) === JSON.stringify(doc1), 'le 409 ne modifie rien');
    const p2 = await ent.c.put('/api/management', { doc: { people: [], tasks: [1] }, baseVersion: 1 });
    assert(p2.status === 200 && p2.body.version === 2, 'PUT à jour : version 2');

    // Validation d'entrée.
    assert((await ent.c.put('/api/management', { doc: [1], baseVersion: 2 })).status === 400, 'doc tableau : 400');
    assert((await ent.c.put('/api/management', { doc: 'x', baseVersion: 2 })).status === 400, 'doc texte : 400');
    assert((await ent.c.put('/api/management', { baseVersion: 2 })).status === 400, 'doc absent : 400');
    assert((await ent.c.put('/api/management', { doc: {}, baseVersion: 'a' })).status === 400, 'baseVersion invalide : 400');
    const big = await ent.c.put('/api/management', { doc: { x: 'a'.repeat(1024 * 1024 + 10) }, baseVersion: 2 });
    assert(big.status === 400 || big.status === 413, 'document de plus de 1 Mo refusé');

    // Isolation entre comptes.
    await other.c.put(`/api/profile/${other.id}/modules`, { modules: { management: true } });
    const og = await other.c.get('/api/management');
    assert(og.status === 200 && og.body.doc === null && og.body.version === 0, "un autre compte ne voit pas le document d'autrui");

    // Export : le document est inclus.
    const ex = await ent.c.get('/api/profile/export');
    if (ex.status === 200 && ex.body) assert(ex.body.management && ex.body.management.version === 2, "l'export contient le document Management");
    else console.log('  (export non vérifié par HTTP : ' + ex.status + ')');

    // Cascade : suppression du compte (même base que le serveur, accès direct).
    process.env.NOESIS_DATA_DIR = s.dir;
    const db = require('../server/db');
    const { deleteAccountData } = require('../server/lib/accountdeletion');
    const has = (id) => db.prepare('SELECT COUNT(*) n FROM management_docs WHERE userId = ?').get(id).n;
    assert(has(ent.id) === 1 && has(other.id) === 0, 'ligne présente avant suppression');
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(ent.id));
    assert(has(ent.id) === 0, 'suppression du compte : le document est effacé');
  } catch (e) {
    T.failed++; console.log('  FAIL exception : ' + (e && e.stack || e));
  } finally {
    s.stop();
  }
  console.log(`${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})();
