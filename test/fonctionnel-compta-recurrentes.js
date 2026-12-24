// Test fonctionnel HTTP : factures récurrentes mensuelles (lot 7, suite) : création depuis une facture, génération du mois en BROUILLON, idempotence (2e lecture et concurrence),
// pause, mois suivant, mois manqué, suppression, validation, isolation, brouillons conservés. La date est simulée par le paramètre testToday (honoré seulement avec NODE_ENV=test).
// Usage : node test/fonctionnel-compta-recurrentes.js
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'rec1'), o = await newUser(s.base, 'rec2');
    const c = u.c, A = u.activityId, B = o.activityId;
    const bd = (b) => Object.assign({ activityId: A }, b);
    const q = (p) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + A;
    const list = (day) => c.get(q('factures') + '&testToday=' + day);
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });

    const cl = (await c.post('/api/compta/clients', bd({ name: 'Client Récurrent' }))).body;
    const lines = [{ description: 'Abonnement', qty: 1, unit: 10000 }];
    const inv = (await c.post('/api/compta/factures', bd({ clientId: cl.id, date: '2026-01-05', dueDate: '2026-02-04', taxMode: 'tpstvq', notes: '', lines }))).body;

    // Garde et validation
    assert((await c.get('/api/compta/recurrentes')).status === 400, 'activityId absent : 400');
    assert((await c.get('/api/compta/recurrentes?activityId=' + B)).status === 403, "activité d'un autre compte : 403");
    for (const day of [0, 29, 1.5, '5', null]) assert((await c.post('/api/compta/recurrentes', bd({ invoiceId: inv.id, day }))).status === 400, 'jour invalide refusé : ' + JSON.stringify(day));
    assert((await c.post('/api/compta/recurrentes', bd({ invoiceId: 'x', day: 5 }))).status === 400, 'facture invalide : 400');
    assert((await o.c.post('/api/compta/recurrentes', { activityId: B, invoiceId: inv.id, day: 5 })).status === 404, "facture d'un autre compte : 404");

    // Création depuis une facture (brouillon)
    const r1 = await c.post('/api/compta/recurrentes', bd({ invoiceId: inv.id, day: 10 }));
    assert(r1.status === 200 && r1.body.day === 10 && r1.body.active === true && r1.body.clientName === 'Client Récurrent' && r1.body.total === 11498 && r1.body.lines.length === 1, 'modèle créé : jour 10, total 114,98 $ (taxes recalculées)');
    assert((await o.c.get('/api/compta/recurrentes?activityId=' + B)).body.length === 0 && (await o.c.patch('/api/compta/recurrentes/' + r1.body.id, { activityId: B, active: false })).status === 404 && (await o.c.del('/api/compta/recurrentes/' + r1.body.id + '?activityId=' + B)).status === 404, 'isolation : liste vide, PATCH et DELETE 404 depuis un autre compte');

    // Génération : jour pas encore atteint, puis atteint
    let l = await list('2026-03-09'); assert(l.body.filter((d) => d.recurrente).length === 0, 'le 9 : rien (jour 10 pas atteint)');
    l = await list('2026-03-10'); const gen = l.body.filter((d) => d.recurrente);
    assert(gen.length === 1 && gen[0].stored === 'brouillon' && gen[0].number === null && gen[0].date === '2026-03-10' && gen[0].dueDate === '2026-04-09' && gen[0].total === 11498 && gen[0].clientId === cl.id, 'le 10 mars : un brouillon sans numéro, daté du 10, taxes serveur');
    assert((await c.get(q('journal?month=2026-03'))).body.entries.filter((e) => e.type === 'vte').length === 0, 'aucune écriture au journal (brouillon)');
    l = await list('2026-03-20'); assert(l.body.filter((d) => d.recurrente).length === 1, '2e lecture : pas de doublon');
    const par = await Promise.all([1, 2, 3, 4, 5].map(() => list('2026-03-25')));
    assert(par.every((r) => r.status === 200) && (await list('2026-03-26')).body.filter((d) => d.recurrente).length === 1, 'lectures concurrentes : toujours un seul brouillon');
    // Suppression du brouillon : pas de régénération dans le même mois
    await c.del('/api/compta/factures/' + gen[0].id + '?activityId=' + A);
    assert((await list('2026-03-27')).body.filter((d) => d.recurrente).length === 0, 'brouillon supprimé : pas régénéré le même mois');

    // Pause, reprise, mois suivant, mois manqué
    assert((await c.patch('/api/compta/recurrentes/' + r1.body.id, bd({ active: false }))).body.active === false, 'pause');
    assert((await list('2026-04-15')).body.filter((d) => d.recurrente).length === 0, 'en pause : rien en avril');
    assert((await c.patch('/api/compta/recurrentes/' + r1.body.id, bd({ active: 'oui' }))).status === 400 && (await c.patch('/api/compta/recurrentes/' + r1.body.id, bd({ day: 40 }))).status === 400 && (await c.patch('/api/compta/recurrentes/' + r1.body.id, bd({}))).status === 400, 'PATCH invalide : 400');
    await c.patch('/api/compta/recurrentes/' + r1.body.id, bd({ active: true }));
    l = await list('2026-06-12'); const jun = l.body.filter((d) => d.recurrente);
    assert(jun.length === 1 && jun[0].date === '2026-06-10', 'reprise après plusieurs mois manqués : un seul brouillon, celui de juin (pas de rattrapage)');
    l = await list('2026-07-10'); assert(l.body.filter((d) => d.recurrente).length === 2 && l.body.some((d) => d.recurrente && d.date === '2026-07-10'), 'mois suivant : un nouveau brouillon');

    // Émission d'un brouillon récurrent : numéro seulement à l'émission, le modèle ne régénère pas
    const em = await c.post('/api/compta/factures/' + jun[0].id + '/emettre', bd({}));
    assert(em.status === 200 && em.body.number === 'F-2026-001' && em.body.recurrente === true, "l'émission (par l'utilisateur) donne F-2026-001 ; la mention récurrente reste");

    // Création depuis une facture émise ; suppression d'un modèle conserve les brouillons ; annulation du modèle
    const r2 = await c.post('/api/compta/recurrentes', bd({ invoiceId: jun[0].id, day: 28 }));
    assert(r2.status === 200 && r2.body.day === 28, 'modèle créé depuis une facture émise');
    assert((await c.get(q('recurrentes'))).body.length === 2, 'liste : 2 modèles');
    const before = (await list('2026-07-11')).body.filter((d) => d.stored === 'brouillon').length;
    assert((await c.del('/api/compta/recurrentes/' + r1.body.id + '?activityId=' + A)).status === 200 && (await c.get(q('recurrentes'))).body.length === 1, 'modèle supprimé');
    const after = (await list('2026-07-12')).body, kept = after.filter((d) => d.stored === 'brouillon');
    assert(kept.length === before && kept.every((d) => !d.recurrente), 'les brouillons déjà créés sont conservés (lien retiré)');
    assert((await c.del('/api/compta/recurrentes/' + r1.body.id + '?activityId=' + A)).status === 404, 'modèle déjà supprimé : 404');

    // Export Loi 25
    assert((await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' })).status === 200, 'revérification du mot de passe');
    const ex = await c.get('/api/profile/export');
    assert(ex.status === 200 && ex.body.compta && Array.isArray(ex.body.compta.recurrentes) && ex.body.compta.recurrentes.length === 1, 'export du compte : mes modèles récurrents');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
