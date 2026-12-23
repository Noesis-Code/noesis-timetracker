// Test fonctionnel HTTP : type d'activité (perso | salarie | projet), un seul par activité, personnel ; il règle les modules.
// Usage : node test/fonctionnel-type-activite.js (serveur réel, données temporaires).
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'typ1');
    const o = await newUser(s.base, 'typ2');
    const c = u.c, A = u.activityId;
    const get = async (id) => (await c.get('/api/activities')).body.find((a) => a.id === id);

    assert((await get(A)).activityType === null, "activité sans type : activityType null (aucun reclassement automatique)");
    assert((await get(A)).comptaOn === true, 'sans type, la Comptabilité déjà allumée reste allumée');

    let r = await c.put('/api/activities/' + A, { userId: u.id, activityType: 'perso' });
    assert(r.body.activityType === 'perso' && r.body.comptaOn === false, 'perso : aucun module financier (Comptabilité éteinte)');
    r = await c.put('/api/activities/' + A, { userId: u.id, activityType: 'projet' });
    assert(r.body.activityType === 'projet' && r.body.comptaOn === true, 'projet : Comptabilité allumée');
    r = await c.put('/api/activities/' + A, { userId: u.id, activityType: 'salarie' });
    assert(r.body.activityType === 'salarie' && r.body.comptaOn === false, 'salarié : Comptabilité éteinte');
    const cap = await c.get('/api/capitale/activities/' + A);
    assert(cap.body.enabled === true, "salarié : activité rémunératrice de Capitale allumée");
    r = await c.put('/api/activities/' + A, { userId: u.id, activityType: 'projet' });
    assert((await c.get('/api/capitale/activities/' + A)).body.enabled === true, 'passer à Projet ne supprime ni ne coupe la paie (données conservées)');

    assert((await c.put('/api/activities/' + A, { userId: u.id, activityType: 'autre' })).status === 400, 'type invalide refusé');
    r = await c.put('/api/activities/' + A, { userId: u.id, name: 'Renommée', activityType: 'x' });
    assert(r.status === 400 && (await get(A)).name !== 'Renommée', 'type invalide : 400 avant toute mise à jour (nom intact)');
    assert((await c.post('/api/activities', { name: 'Mauvais', activityType: 'x' })).status === 400, 'création avec type invalide : 400');
    r = await c.post('/api/activities', { name: 'Atelier', activityType: 'projet' });
    assert(r.body.activityType === 'projet' && r.body.comptaOn === true, 'création avec type projet');
    r = await c.post('/api/activities', { name: 'Sport', activityType: 'perso' });
    assert(r.body.activityType === 'perso' && r.body.comptaOn === false, 'création avec type perso');
    r = await c.post('/api/activities', { name: 'Sans type' });
    assert(r.body.activityType === null, 'création sans type : null');

    assert((await o.c.put('/api/activities/' + A, { userId: o.id, activityType: 'projet' })).status >= 400, "changer le type de l'activité d'un autre compte refusé");
    assert((await o.c.get('/api/activities')).body.every((a) => a.id !== A), "le type d'un compte n'apparaît pas chez un autre");
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
