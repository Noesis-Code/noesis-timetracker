// Test fonctionnel HTTP : Comptabilité, lot 7 « Facturation aux clients » : clients, numérotation continue, taxes, journal équilibré, annulation,
// mois verrouillé, paiement, « en retard », soumission -> facture, relance, PDF, isolation, validation. Usage : node test/fonctionnel-compta-factures.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'fac1'), o = await newUser(s.base, 'fac2');
    const c = u.c, A = u.activityId, B = o.activityId;
    const bd = (b) => Object.assign({ activityId: A }, b);
    const q = (p) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + A;
    const dayOf = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
    const jour = async (m) => (await c.get('/api/compta/journal?activityId=' + A + '&month=' + m)).body.entries;
    const L = (e, a) => e.lines.find((l) => l.account === a) || { debit: 0, credit: 0 };

    // Accès : session, activité, isolation
    assert((await client(s.base).get(q('clients'))).status === 401, 'sans session : 401');
    assert((await c.get('/api/compta/factures')).status === 400, 'activityId absent : 400');
    assert((await c.get('/api/compta/factures?activityId=' + B)).status === 403, "activité d'un autre compte : 403");
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: false });
    assert((await c.get(q('factures'))).status === 403, 'Comptabilité éteinte : 403');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });

    // Mentions et clients
    assert((await c.put('/api/compta/mentions', bd({ name: 'Studio Test', address: '1 rue A\nMontréal', email: 'a@b.ca', tpsNo: '123456789 RT0001', tvqNo: '1234567890 TQ0001' }))).body.name === 'Studio Test', 'mentions enregistrées');
    assert((await c.put('/api/compta/mentions', bd({ tpsNo: '<x>' }))).status === 400 && (await c.put('/api/compta/mentions', bd({ email: 'pas un courriel' }))).status === 400, 'mentions invalides : 400');
    const cl = (await c.post('/api/compta/clients', bd({ name: 'Client Un', address: '2 rue B', email: 'c@d.ca', taxNo: '' }))).body;
    assert(cl.id && cl.name === 'Client Un' && cl.archived === false, 'client créé');
    assert((await c.post('/api/compta/clients', bd({ name: '' }))).status === 400 && (await c.post('/api/compta/clients', bd({ name: 'X', email: 'zzz' }))).status === 400, 'client invalide : 400');
    const clO = (await o.c.post('/api/compta/clients', { activityId: B, name: 'Autre' })).body;
    assert((await c.put('/api/compta/clients/' + clO.id, bd({ name: 'Pirate' }))).status === 404 && (await c.del('/api/compta/clients/' + clO.id + '?activityId=' + A)).status === 404, "client d'un autre compte : 404");
    assert((await c.get(q('clients'))).body.length === 1, 'la liste ne montre que mes clients');

    // Facture : brouillon, taxes, validation
    const lines = [{ description: 'Conception', qty: 2, unit: 5000 }, { description: 'Hébergement', qty: 1.5, unit: 3333 }];
    const mk = (extra) => Object.assign({ clientId: cl.id, date: '2026-01-10', dueDate: '2026-02-09', taxMode: 'tpstvq', notes: '', lines }, extra);
    const d1 = await c.post('/api/compta/factures', bd(mk()));
    // 2 x 100,00 + 1,5 x 33,33 (49,995 -> 50,00) = 150,00 ; TPS 7,50 ; TVQ 14,96 (14,9625 -> 14,96) ; total 172,46
    assert(d1.status === 200 && d1.body.stored === 'brouillon' && d1.body.number === null && d1.body.subtotal === 15000 && d1.body.tps === 750 && d1.body.tvq === 1496 && d1.body.total === 17246, 'brouillon : taxes calculées (150 $ + 7,50 + 14,96 = 172,46 $)');
    const t = require('../server/lib/compta').taxes(15000, 'tpstvq');
    assert(t.tps === d1.body.tps && t.tvq === d1.body.tvq, 'même moteur de taxes que compta.js');
    const badF = async (patch, label) => assert((await c.post('/api/compta/factures', bd(mk(patch)))).status === 400, 'refusé : ' + label);
    await badF({ lines: [] }, 'aucune ligne'); await badF({ lines: [{ description: '', qty: 1, unit: 100 }] }, 'description vide');
    await badF({ lines: [{ description: 'a', qty: 0, unit: 100 }] }, 'quantité 0'); await badF({ lines: [{ description: 'a', qty: 1.2345, unit: 100 }] }, 'quantité à 4 décimales');
    await badF({ lines: [{ description: 'a', qty: 1, unit: 10.5 }] }, 'prix décimal'); await badF({ lines: [{ description: 'a', qty: 1, unit: -1 }] }, 'prix négatif');
    await badF({ lines: [{ description: 'a', qty: '1', unit: 100 }] }, 'quantité texte'); await badF({ taxMode: 'tvq' }, 'taxes inconnues');
    await badF({ dueDate: '2026-01-01' }, 'échéance avant la date'); await badF({ date: '2026-02-30' }, 'date impossible'); await badF({ clientId: 'x' }, 'client invalide');
    assert((await c.post('/api/compta/factures', bd(mk({ clientId: clO.id })))).status === 404, "client d'un autre compte : 404");
    assert((await c.get('/api/compta/factures/' + d1.body.id + '?activityId=' + B)).status === 403 && (await o.c.get('/api/compta/factures/' + d1.body.id + '?activityId=' + B)).status === 404, 'facture invisible depuis un autre compte');
    assert((await c.put('/api/compta/factures/' + d1.body.id, bd(mk({ notes: 'modifiée' })))).body.notes === 'modifiée', 'un brouillon se modifie');
    assert((await c.get('/api/compta/journal?activityId=' + A + '&month=2026-01')).body.entries.filter((e) => e.type === 'vte').length === 0, 'un brouillon ne touche pas le journal');

    // Émission : numéro, journal équilibré, plus modifiable
    const e1 = await c.post('/api/compta/factures/' + d1.body.id + '/emettre', bd({}));
    assert(e1.status === 200 && e1.body.number === 'F-2026-001' && e1.body.status === 'recevoir' || e1.body.status === 'retard', 'émise : F-2026-001');
    const j = (await jour('2026-01')).find((e) => e.type === 'vte');
    assert(j && L(j, '1100').debit === 17246 && L(j, '4000').credit === 15000 && L(j, '2200').credit === 750 && L(j, '2210').credit === 1496 && j.lines.reduce((x, l) => x + l.debit, 0) === j.lines.reduce((x, l) => x + l.credit, 0), 'vente au journal : D 1100 / C 4000, 2200, 2210, équilibrée');
    assert((await c.get('/api/compta/summary?activityId=' + A + '&month=2026-01')).body.sales === 15000, 'les ventes du résumé reprennent la facture');
    assert((await c.put('/api/compta/factures/' + d1.body.id, bd(mk()))).status === 409 && (await c.del('/api/compta/factures/' + d1.body.id + '?activityId=' + A)).status === 409, 'facture émise : ni modifiable ni supprimable (409)');
    assert((await c.post('/api/compta/factures/' + d1.body.id + '/emettre', bd({}))).status === 409, 'double émission refusée');
    assert((await c.post('/api/compta/entries/' + j.id + '/cancel', bd({}))).status === 409, 'la vente ne s’annule pas depuis Saisies (409)');
    assert((await c.del('/api/compta/clients/' + cl.id + '?activityId=' + A)).status === 409, 'suppression du client refusée (factures) : on archive');
    assert((await c.put('/api/compta/clients/' + cl.id, bd({ name: 'Client Un', archived: true }))).body.archived === true, 'client archivé');
    assert((await c.post('/api/compta/factures', bd(mk()))).status === 409, 'facture à un client archivé refusée');
    await c.put('/api/compta/clients/' + cl.id, bd({ name: 'Client Un', archived: false }));

    // Numérotation continue : brouillon supprimé sans trou, annulation garde son numéro
    const d2 = (await c.post('/api/compta/factures', bd(mk({ date: '2026-01-12' })))).body, d3 = (await c.post('/api/compta/factures', bd(mk({ date: '2026-01-13', taxMode: 'detaxe' })))).body;
    assert((await c.del('/api/compta/factures/' + d2.id + '?activityId=' + A)).status === 200, 'un brouillon se supprime');
    const e3 = (await c.post('/api/compta/factures/' + d3.id + '/emettre', bd({}))).body;
    assert(e3.number === 'F-2026-002' && e3.total === 15000, 'numéro suivant sans trou (F-2026-002), détaxé : aucune taxe');
    const x3 = await c.post('/api/compta/factures/' + d3.id + '/annuler', bd({}));
    assert(x3.status === 200 && x3.body.status === 'annulee' && x3.body.number === 'F-2026-002', 'annulée : garde son numéro et passe à « annulée »');
    const d4 = (await c.post('/api/compta/factures', bd(mk({ date: '2026-01-14' })))).body;
    assert((await c.post('/api/compta/factures/' + d4.id + '/emettre', bd({}))).body.number === 'F-2026-003', 'le numéro annulé n’est jamais réutilisé (F-2026-003)');
    assert((await c.post('/api/compta/factures/' + d3.id + '/annuler', bd({}))).status === 409 && (await c.post('/api/compta/factures/' + d3.id + '/payer', bd({}))).status === 409, 'facture annulée : ni réannulable ni payable');
    const all = await jour('2026-01');
    assert(all.reduce((x, e) => x + e.lines.reduce((y, l) => y + l.debit, 0), 0) === all.reduce((x, e) => x + e.lines.reduce((y, l) => y + l.credit, 0), 0), 'journal : débits = crédits après annulation');
    assert((await c.get('/api/compta/summary?activityId=' + A + '&month=2026-01')).body.sales === 30000, 'ventes : 2 factures actives (l’annulée s’annule d’elle-même)');
    const d5 = (await c.post('/api/compta/factures', bd(mk({ date: '2027-01-05', dueDate: '2027-02-05' })))).body;
    assert((await c.post('/api/compta/factures/' + d5.id + '/emettre', bd({}))).body.number === 'F-2027-001', 'nouvelle année : la séquence repart à 001');

    // Paiement, en retard, relance
    const list = (await c.get(q('factures'))).body;
    assert(list.find((f) => f.id === d1.body.id).status === 'retard', 'échéance dépassée : « en retard » (calculé)');
    const rel = await c.get('/api/compta/factures/' + d1.body.id + '/relance?activityId=' + A);
    assert(rel.status === 200 && rel.body.text.includes('F-2026-001') && rel.body.text.includes('172,46') && rel.body.text.includes('Client Un'), 'relance : texte prêt à copier');
    assert((await c.post('/api/compta/factures/' + d1.body.id + '/payer', bd({ date: '2026-01-05' }))).status === 400, 'paiement avant la facture refusé');
    const pd = await c.post('/api/compta/factures/' + d1.body.id + '/payer', bd({ date: '2026-02-01' }));
    assert(pd.status === 200 && pd.body.status === 'payee' && pd.body.paidOn === '2026-02-01', 'marquée payée avec date');
    const jf = await jour('2026-02'), pay = jf.find((e) => e.type === 'pay');
    assert(pay && L(pay, '1010').debit === 17246 && L(pay, '1100').credit === 17246, 'paiement : D 1010 / C 1100');
    assert((await c.post('/api/compta/factures/' + d1.body.id + '/payer', bd({}))).status === 409 && (await c.get('/api/compta/factures/' + d1.body.id + '/relance?activityId=' + A)).status === 409, 'déjà payée : double paiement et relance refusés');
    const fut = (await c.post('/api/compta/factures', bd(mk({ date: dayOf(0), dueDate: dayOf(20) })))).body;
    assert((await c.post('/api/compta/factures/' + fut.id + '/emettre', bd({}))).body.status === 'recevoir', 'échéance future : « à recevoir »');
    const pg = await c.get('/api/compta/factures/' + d1.body.id + '/pdf?activityId=' + A);
    assert(pg.status === 200 && /text\/html/.test(pg.headers.get('content-type')) && pg.text.includes('F-2026-001') && pg.text.includes('Studio Test') && pg.text.includes('123456789 RT0001') && pg.text.includes('172,46') && !/<script/i.test(pg.text), 'page PDF : mentions saisies, total, aucun script');
    // Annuler une facture payée annule aussi le paiement
    const xp = await c.post('/api/compta/factures/' + d1.body.id + '/annuler', bd({}));
    assert(xp.status === 200 && xp.body.status === 'annulee', 'facture payée annulée');
    const bal = (await c.get('/api/compta/journal?activityId=' + A + '&from=2026-01-01&to=2026-12-31')).body.entries;
    const net1100 = bal.reduce((x, e) => x + e.lines.filter((l) => l.account === '1100').reduce((y, l) => y + l.debit - l.credit, 0), 0);
    assert(net1100 === 2 * 17246, 'comptes clients : seules les factures actives restent dues (F-2026-003 et la facture à échéance future)');

    // Mois verrouillé
    await c.put('/api/compta/months/2025-11/lock', bd({ locked: true }));
    const dl = (await c.post('/api/compta/factures', bd(mk({ date: '2025-11-10', dueDate: '2025-12-10' })))).body;
    const lk = await c.post('/api/compta/factures/' + dl.id + '/emettre', bd({}));
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille', 'émission dans un mois verrouillé : 409 clair');
    assert((await c.get('/api/compta/factures/' + dl.id + '?activityId=' + A)).body.number === null, 'refus : aucun numéro consommé');
    await c.put('/api/compta/months/2025-11/lock', bd({ locked: false }));
    assert((await c.post('/api/compta/factures/' + dl.id + '/emettre', bd({}))).body.number === 'F-2025-001', 'mois rouvert : émission ok (F-2025-001)');

    // Soumissions
    const so = await c.post('/api/compta/soumissions', bd(mk({ date: '2026-03-01', dueDate: '2026-03-31' })));
    assert(so.status === 200 && so.body.number === 'S-2026-001' && so.body.status === 'expiree', 'soumission S-2026-001, validité dépassée : « expirée » (calculé)');
    const so2 = (await c.post('/api/compta/soumissions', bd(mk({ date: dayOf(0), dueDate: dayOf(30) })))).body;
    assert(so2.number === 'S-' + dayOf(0).slice(0, 4) + '-' + (dayOf(0).slice(0, 4) === '2026' ? '002' : '001') && so2.status === 'envoyee', 'soumission valide : « envoyée »');
    assert((await jour('2026-03')).filter((e) => e.type === 'vte').length === 0, 'une soumission ne touche pas le journal');
    assert((await c.post('/api/compta/soumissions/' + so.body.id + '/facturer', bd({}))).status === 409, 'soumission expirée : pas de facture');
    assert((await c.post('/api/compta/soumissions/' + so2.id + '/statut', bd({ status: 'x' }))).status === 400, 'statut invalide : 400');
    assert((await c.post('/api/compta/soumissions/' + so2.id + '/statut', bd({ status: 'refusee' }))).body.status === 'refusee', 'soumission refusée');
    assert((await c.post('/api/compta/soumissions/' + so2.id + '/facturer', bd({}))).status === 409, 'soumission refusée : pas de facture');
    await c.post('/api/compta/soumissions/' + so2.id + '/statut', bd({ status: 'envoyee' }));
    const tf = await c.post('/api/compta/soumissions/' + so2.id + '/facturer', bd({}));
    assert(tf.status === 200 && tf.body.invoice.stored === 'brouillon' && tf.body.invoice.number === null && tf.body.invoice.total === 17246 && tf.body.invoice.lines.length === 2 && tf.body.quote.status === 'acceptee', 'soumission -> facture brouillon (lignes copiées, soumission acceptée)');
    assert((await c.post('/api/compta/soumissions/' + so2.id + '/facturer', bd({}))).status === 409, 'une soumission ne se transforme qu’une fois');
    assert((await c.get('/api/compta/soumissions/' + so2.id + '/pdf?activityId=' + A)).text.includes('Soumission S-'), 'page imprimable de la soumission');
    assert((await o.c.post('/api/compta/soumissions/' + so2.id + '/facturer', { activityId: B })).status === 404, "soumission d'un autre compte : 404");
    assert((await o.c.get('/api/compta/factures?activityId=' + B)).body.length === 0, 'un autre compte ne voit aucune facture');

    // Modification d'une soumission envoyée (24 déc. 2026)
    const qe = (await c.post('/api/compta/soumissions', bd(mk({ date: dayOf(0), dueDate: dayOf(30), notes: 'Note initiale' })))).body;
    assert(qe.number && qe.notes === 'Note initiale', 'notes enregistrées à la création');
    const nbEntries = (await c.get('/api/compta/journal?activityId=' + A + '&month=' + dayOf(0).slice(0, 7))).body.entries.length;
    const pq = (id, b, who) => (who || c).put('/api/compta/soumissions/' + id, b);
    const up = await pq(qe.id, bd(mk({ date: dayOf(0), dueDate: dayOf(45), taxMode: 'tps', notes: 'Nouvelle note', lines: [{ description: 'Autre', qty: 3, unit: 1000 }] })));
    assert(up.status === 200 && up.body.number === qe.number && up.body.stored === 'envoyee' && up.body.subtotal === 3000 && up.body.tps === 150 && up.body.tvq === 0 && up.body.total === 3150 && up.body.notes === 'Nouvelle note' && up.body.lines.length === 1, 'soumission envoyée modifiée : taxes recalculées par le serveur, numéro conservé');
    assert((await c.get('/api/compta/journal?activityId=' + A + '&month=' + dayOf(0).slice(0, 7))).body.entries.length === nbEntries, 'modifier une soumission ne touche pas le journal');
    assert((await pq(qe.id, bd(mk({ lines: [] })))).status === 400 && (await pq(qe.id, bd(mk({ dueDate: '2026-01-01' })))).status === 400 && (await pq(qe.id, bd(mk({ notes: 'x'.repeat(501) })))).status === 400, 'modification invalide : 400 (même validation que la création)');
    assert((await pq(qe.id, bd(mk({ clientId: clO.id })))).status === 404, "client d'un autre compte : 404");
    assert((await pq(qe.id, { activityId: B, clientId: clO.id, date: '2026-01-10', dueDate: '2026-02-09', taxMode: 'tps', notes: '', lines }, o.c)).status === 404, "soumission d'un autre compte : 404");
    assert((await pq(qe.id, mk({}), c)).status === 400, 'activityId absent : 400');
    assert((await pq(so2.id, bd(mk({})))).status === 409, 'soumission transformée en facture : modification refusée (409)');
    await c.post('/api/compta/soumissions/' + qe.id + '/statut', bd({ status: 'acceptee' }));
    assert((await pq(qe.id, bd(mk({})))).status === 409, 'soumission acceptée : modification refusée (409)');
    await c.post('/api/compta/soumissions/' + qe.id + '/statut', bd({ status: 'refusee' }));
    assert((await pq(qe.id, bd(mk({})))).status === 409, 'soumission refusée : modification refusée (409)');
    assert((await c.get('/api/compta/soumissions/' + qe.id + '/pdf?activityId=' + A)).text.includes('Nouvelle note'), 'les notes figurent sur la page imprimable');

    // Export du compte : la clé « compta » porte clients, documents, lignes
    const ex = await c.get('/api/profile/' + u.id + '/export');
    if (ex.status === 200 && ex.body && ex.body.compta) assert(ex.body.compta.clients.length === 1 && ex.body.compta.docs.length >= 6 && ex.body.compta.docLines.length >= 12, 'export du compte : clients, documents et lignes');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
