// Test fonctionnel HTTP : Comptabilité, rapport du jour (Accueil) : ventes et factures d'une journée. Usage : node test/fonctionnel-compta-rapport.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'rap1'), o = await newUser(s.base, 'rap2');
    const c = u.c, A = u.activityId, B = o.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    const T0 = require('../server/lib/compta').today(), Y = (() => { const d = new Date(T0 + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
    const rep = (date, aid) => c.get('/api/compta/rapport-jour?activityId=' + (aid || A) + (date ? '&date=' + date : ''));

    // Garde
    assert((await client(s.base).get('/api/compta/rapport-jour?activityId=' + A)).status === 401, 'sans session : 401');
    assert((await c.get('/api/compta/rapport-jour')).status === 400, 'activityId absent : 400');
    assert((await rep(null, B)).status === 403, "activité d'un autre compte : refusée (403)");
    assert((await rep('2026-02-30')).status === 400 && (await rep('pas-une-date')).status === 400, 'date invalide : 400');
    const fut = new Date(T0 + 'T12:00:00Z'); fut.setUTCDate(fut.getUTCDate() + 1);
    assert((await rep(fut.toISOString().slice(0, 10))).status === 400, 'date future refusée : 400');

    // Jour sans rien
    let r = (await rep(T0)).body;
    assert(r.date === T0 && r.issued.count === 0 && r.payments.count === 0 && r.receivable === 0 && r.overdue === 0, 'jour sans rien : tout à zéro (défaut = aujourd’hui)');

    // Émission : une facture hier (échue avant aujourd'hui), une aujourd'hui, un brouillon
    const cl = (await c.post('/api/compta/clients', { activityId: A, name: 'Client R' })).body;
    const mk = (date, dueDate, unit) => ({ activityId: A, clientId: cl.id, date, dueDate, taxMode: 'detaxe', notes: '', lines: [{ description: 'Service', qty: 1, unit }] });
    const f1 = (await c.post('/api/compta/factures', mk(Y, Y, 10000))).body, f2 = (await c.post('/api/compta/factures', mk(T0, '2099-01-01', 25000))).body;
    await c.post('/api/compta/factures', mk(T0, '2099-01-01', 99900)); // brouillon : exclu
    await c.post('/api/compta/factures/' + f1.id + '/emettre', { activityId: A }); await c.post('/api/compta/factures/' + f2.id + '/emettre', { activityId: A });
    r = (await rep(T0)).body;
    assert(r.issued.count === 1 && r.issued.total === 25000 && r.issued.items[0].id === f2.id && r.issued.items[0].id === f2.id, 'émission : 1 facture, 250,00 $ (brouillon exclu)');
    assert(r.receivable === 35000 && r.overdue === 10000 && r.payments.count === 0, 'à recevoir 350,00 $ dont 100,00 $ en retard');
    assert((await rep(Y)).body.issued.count === 1 && (await rep(Y)).body.receivable === 10000 && (await rep(Y)).body.overdue === 0, 'hier : 1 émise, 100,00 $ à recevoir, pas encore en retard');

    // Paiement (une des deux factures)
    assert((await c.post('/api/compta/factures/' + f1.id + '/payer', { activityId: A, date: T0 })).status === 200, 'paiement enregistré');
    r = (await rep(T0)).body;
    assert(r.payments.count === 1 && r.payments.total === 10000 && r.payments.items[0].id === f1.id && r.receivable === 25000 && r.overdue === 0, 'paiement partiel : 1 reçu (100,00 $), reste 250,00 $ à recevoir, plus de retard');
    assert((await rep(Y)).body.receivable === 10000 && (await rep(Y)).body.payments.count === 0, 'hier : inchangé (le paiement date d’aujourd’hui)');

    // Annulation : la facture sort du rapport
    await c.post('/api/compta/factures/' + f2.id + '/annuler', { activityId: A });
    r = (await rep(T0)).body;
    assert(r.issued.count === 0 && r.receivable === 0, 'facture annulée exclue');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
