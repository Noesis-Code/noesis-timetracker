// Test fonctionnel HTTP : factures à payer (vue « Achats » de Facturation, 24 déc. 2026) : création à payer + écriture 2100 équilibrée, échéance et n° du fournisseur, statuts
// à payer / en retard / payée (calculés par le serveur), paiement D 2100 / C 1010, annulée exclue, validation (échéance invalide), mois verrouillé, isolation entre comptes,
// effet sur la trésorerie prévue (Budget), export Loi 25. Aucun compte ni mécanisme comptable nouveau : tout passe par la saisie d'achat et le paiement existants.
// Usage : node test/fonctionnel-compta-achats.js
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'ach1'), o = await newUser(s.base, 'ach2');
    const c = u.c, A = u.activityId, B = o.activityId, TD = today();
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const q = (p, aid) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + (aid || A);
    const mk = (extra) => c.post('/api/compta/entries', Object.assign({ activityId: A, type: 'ach', date: TD, supplier: 'Fournisseur Test', category: '6400', amount: 10000, taxMode: 'tpstvq', tpsNo: '123456789 RT0001', tvqNo: '1234567890 TQ0001', paid: false }, extra));
    const achats = async () => (await c.get(q('achats'))).body;
    const lineOf = (e, acc) => e.lines.filter((l) => l.account === acc).reduce((a, l) => a + l.debit + l.credit, 0);

    // Garde
    assert((await c.get('/api/compta/achats')).status === 400, 'activityId absent : 400');
    assert((await c.get(q('achats', B))).status === 403, "activité d'un autre compte : 403");
    assert((await c.get(q('achats'))).body.length === 0, 'liste vide au départ');

    // Création à payer : écriture 2100 équilibrée, taxes recalculées par le serveur, échéance et n° du fournisseur
    const due1 = plus(TD, 10);
    const e1 = await mk({ dueDate: due1, supplierRef: 'FAC-2026-77' });
    assert(e1.status === 200 && e1.body.paid === false && e1.body.status === 'apayer' && e1.body.dueDate === due1 && e1.body.supplierRef === 'FAC-2026-77', 'facture à payer créée : statut à payer, échéance et n° du fournisseur');
    assert(lineOf(e1.body, '6400') === 10000 && lineOf(e1.body, '1300') === 500 && lineOf(e1.body, '1310') === 998 && lineOf(e1.body, '2100') === 11498, 'écriture : charge 100 $, TPS 5 $, TVQ 9,98 $, Fournisseurs 114,98 $ (crédit)');
    const dsum = e1.body.lines.reduce((a, l) => a + l.debit, 0), csum = e1.body.lines.reduce((a, l) => a + l.credit, 0);
    assert(dsum === csum && dsum === 11498 && e1.body.lines.find((l) => l.account === '2100').credit === 11498, 'écriture équilibrée (débits = crédits)');

    // Sans échéance : l'échéance est la date (compatible avec les saisies existantes)
    const e2 = await mk({ date: plus(TD, -20), supplier: 'Sans échéance' });
    assert(e2.status === 200 && e2.body.dueDate === plus(TD, -20) && e2.body.status === 'retard' && e2.body.supplierRef === '', 'sans échéance : échéance = date, donc en retard ici');
    const e3 = await mk({ date: plus(TD, -40), dueDate: plus(TD, -5), supplier: 'En retard' });
    assert(e3.body.status === 'retard', 'échéance passée et non payée : en retard');
    const e4 = await mk({ dueDate: TD, supplier: 'Échéance aujourd’hui' });
    assert(e4.body.status === 'apayer', "échéance aujourd'hui : encore à payer (en retard seulement après)");
    const e5 = await mk({ supplier: 'Déjà payée', paid: true });
    assert(e5.body.paid === true && e5.body.status === 'payee', 'saisie déjà payée : statut payée');

    // Liste : statut, échéance, montants
    let L = await achats();
    const by = (n) => L.find((x) => x.supplier === n);
    assert(L.length === 5 && by('Fournisseur Test').status === 'apayer' && by('En retard').status === 'retard' && by('Déjà payée').status === 'payee' && by('Fournisseur Test').total === 11498 && by('Fournisseur Test').supplierRef === 'FAC-2026-77', 'liste : 5 achats avec statut, total taxes comprises et n° du fournisseur');

    // Détail (écriture, facture jointe)
    const det = await c.get(q('achats/' + e1.body.id));
    assert(det.status === 200 && det.body.lines.length === 4 && det.body.dueDate === due1, 'détail : lignes de l’écriture et échéance');
    assert((await c.get(q('achats/abc'))).status === 400 && (await c.get(q('achats/999999'))).status === 404, 'détail : identifiant invalide 400, inconnu 404');
    const enc = (await c.post('/api/compta/entries', { activityId: A, type: 'enc', date: TD, card: 500, cash: 0 })).body;
    assert((await c.get(q('achats/' + enc.id))).status === 404, 'une saisie qui n’est pas un achat : 404');

    // Paiement : écriture D 2100 / C 1010 par le paiement existant
    const pay = await c.post('/api/compta/entries/' + e1.body.id + '/pay', { activityId: A, date: TD });
    assert(pay.status === 200 && pay.body.paid === true && pay.body.status === 'payee' && pay.body.paidOn === TD, 'paiement : payée à la date indiquée');
    const jr = (await c.get(q('journal?from=' + TD + '&to=' + TD))).body.entries.find((x) => x.type === 'pay' && x.linkId === e1.body.id);
    assert(jr && jr.lines.length === 2 && jr.lines.find((l) => l.account === '2100').debit === 11498 && jr.lines.find((l) => l.account === '1010').credit === 11498, 'le paiement crée D 2100 Fournisseurs / C 1010 Banque (114,98 $)');
    assert((await c.post('/api/compta/entries/' + e1.body.id + '/pay', { activityId: A, date: TD })).status === 409, 'double paiement refusé');
    L = await achats(); assert(by('Fournisseur Test').status === 'payee', 'la liste montre la facture payée');

    // Annulée : exclue de la liste
    assert((await c.post('/api/compta/entries/' + e4.body.id + '/cancel', { activityId: A })).status === 200, 'annulation (écriture inverse)');
    L = await achats(); assert(L.length === 4 && !by('Échéance aujourd’hui'), 'achat annulé exclu de la liste');
    assert((await c.get(q('achats/' + e4.body.id))).body.status === 'annulee', 'détail d’un achat annulé : statut annulée');

    // Validation stricte
    const bad = async (extra, why) => assert((await mk(extra)).status === 400, 'refusé : ' + why);
    await bad({ dueDate: plus(TD, -1), date: TD }, 'échéance avant la date');
    await bad({ dueDate: '2026-02-30' }, 'échéance impossible');
    await bad({ dueDate: 'demain' }, 'échéance texte');
    await bad({ dueDate: 20261231 }, 'échéance nombre');
    await bad({ supplierRef: 'x'.repeat(41) }, 'n° du fournisseur de 41 caractères');
    await bad({ supplierRef: 'A\nB' }, 'n° du fournisseur avec saut de ligne');
    await bad({ supplierRef: 12 }, 'n° du fournisseur nombre');
    assert((await achats()).length === 4, 'les refus ne créent rien');
    assert((await mk({ supplier: 'Ref 40', supplierRef: 'y'.repeat(40) })).status === 200, 'n° du fournisseur de 40 caractères : accepté');

    // Mois verrouillé
    assert((await c.put('/api/compta/months/2026-01/lock', { activityId: A, locked: true })).status === 200, 'mois terminé verrouillé');
    const lk = await mk({ date: '2026-01-15', dueDate: '2026-02-15', supplier: 'Verrouillé' });
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille', 'création dans un mois verrouillé : refusée (409)');
    const old = await mk({ date: '2025-12-20', supplier: 'Ancienne' });
    assert(old.status === 200 && (await c.post('/api/compta/entries/' + old.body.id + '/pay', { activityId: A, date: '2026-01-20' })).status === 409, 'paiement daté dans un mois verrouillé : refusé');
    await c.put('/api/compta/months/2026-01/lock', { activityId: A, locked: false });

    // Isolation entre comptes
    assert((await o.c.get(q('achats', B))).body.length === 0, 'un autre compte ne voit aucun de mes achats');
    assert((await o.c.get(q('achats/' + e2.body.id, B))).status === 404, 'détail de mon achat depuis un autre compte : 404');
    assert((await o.c.post('/api/compta/entries/' + e2.body.id + '/pay', { activityId: B, date: TD })).status === 404, 'paiement de mon achat depuis un autre compte : 404');
    assert((await o.c.post('/api/compta/entries', { activityId: B, type: 'ach', date: TD, supplier: 'Autre', category: '6400', amount: 500, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false, dueDate: plus(TD, 5) })).status === 200 && (await achats()).every((x) => x.supplier !== 'Autre'), 'son achat n’apparaît pas chez moi');

    // Trésorerie prévue : les factures à payer sortent à leur échéance (en retard : première semaine) ; payées, annulées et hors horizon ignorées
    const o2 = await newUser(s.base, 'ach3'); await o2.c.put('/api/activities/' + o2.activityId, { userId: o2.id, comptaOn: true });
    const P = o2.c, PA = o2.activityId;
    const mk2 = (extra) => P.post('/api/compta/entries', Object.assign({ activityId: PA, type: 'ach', date: TD, supplier: 'T', category: '6400', amount: 10000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false }, extra));
    const tre = async () => (await P.get('/api/compta/treasury?activityId=' + PA)).body;
    await mk2({ supplier: 'Dans 10 jours', dueDate: plus(TD, 10), amount: 20000 });
    await mk2({ supplier: 'En retard', date: plus(TD, -30), dueDate: plus(TD, -3), amount: 5000 });
    await mk2({ supplier: 'Trop loin', dueDate: plus(TD, 90), amount: 70000 });
    await mk2({ supplier: 'Payée', dueDate: plus(TD, 12), amount: 30000, paid: true });
    const can = (await mk2({ supplier: 'Annulée', dueDate: plus(TD, 12), amount: 40000 })).body; await P.post('/api/compta/entries/' + can.id + '/cancel', { activityId: PA });
    let t = await tre();
    assert(t.estimate === true && t.weeks[1].outflow === 20000 && t.weeks[0].outflow === 5000, 'trésorerie : 200 $ à l’échéance (semaine 2), la facture en retard (50 $) dans la première semaine');
    assert(t.weeks.reduce((a, w) => a + w.outflow, 0) === 25000, 'hors horizon, payée et annulée : ignorées');
    assert(t.payablesOverdue.cents === 5000 && t.payablesOverdue.count === 1, 'factures à payer en retard : comptées une fois');
    assert((await tre()).bank === t.bank, 'le solde bancaire n’est pas touché par une facture à payer');
    const due = (await P.get('/api/compta/achats?activityId=' + PA)).body.find((x) => x.supplier === 'Dans 10 jours');
    await P.post('/api/compta/entries/' + due.id + '/pay', { activityId: PA, date: TD });
    t = await tre(); assert(t.weeks[1].outflow === 0 && t.bank === -50000, 'payée : sort de la prévision, le solde bancaire baisse du même montant (200 $ + les 300 $ déjà payés)');

    // Export Loi 25 : les nouvelles colonnes sont dans l'export des saisies
    assert((await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' })).status === 200, 'revérification du mot de passe');
    const ex = await c.get('/api/profile/export');
    const xe = ex.body.compta && ex.body.compta.entries.find((x) => x.id === e1.body.id);
    assert(ex.status === 200 && xe && xe.dueDate === due1 && xe.supplierRef === 'FAC-2026-77', 'export du compte : échéance et n° du fournisseur');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
