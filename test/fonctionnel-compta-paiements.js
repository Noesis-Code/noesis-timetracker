// Test fonctionnel HTTP : Comptabilité T08, paiements partiels et acomptes (factures de ventes et achats). Plusieurs paiements par document, solde restant, dépassement refusé (même d'un cent),
// paiement sans montant = le solde, annulation d'UN paiement (écriture inverse) puis du document (tous les paiements), retard calculé sur le solde, écritures équilibrées, mois verrouillé,
// brouillon / annulé refusés, isolation, 403 (module éteint, invité en lecture seule), rapport du jour, relance, trésorerie, rapprochement bancaire, exports, document payé d'un coup inchangé.
// Usage : node test/fonctionnel-compta-paiements.js
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'pp1'), o = await newUser(s.base, 'pp2'), vw = await newUser(s.base, 'vw');
    const c = u.c, A = u.activityId, B = o.activityId, TD = today();
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const q = (p) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + A;
    const cl = (await c.post('/api/compta/clients', { activityId: A, name: 'Client Paiements' })).body;
    const L = (e, a) => e.lines.find((l) => l.account === a) || { debit: 0, credit: 0 };
    const journal = async () => (await c.get(q('journal?from=' + plus(TD, -400) + '&to=' + plus(TD, 5)))).body.entries;

    // ----- Facture émise : 1 000,00 $ + TPS 50,00 + TVQ 99,75 = 1 149,75 $ -----
    const mkInv = async (date, due) => {
      const d = (await c.post('/api/compta/factures', { activityId: A, clientId: cl.id, date, dueDate: due, taxMode: 'tpstvq', notes: '', lines: [{ description: 'Mandat', qty: 1, unit: 100000 }] })).body;
      return { draft: d, issued: (await c.post('/api/compta/factures/' + d.id + '/emettre', { activityId: A })).body };
    };
    const pay = (id, b) => c.post('/api/compta/factures/' + id + '/payer', Object.assign({ activityId: A }, b));
    const getInv = async (id) => (await c.get(q('factures/' + id))).body;
    const inv = (await mkInv(plus(TD, -40), plus(TD, 20))).issued, I = inv.id;
    assert(inv.status === 'recevoir' && inv.total === 114975, 'facture émise : 1 149,75 $ à recevoir');
    let d = await getInv(I);
    assert(d.paidAmount === 0 && d.balance === 114975 && Array.isArray(d.payments) && d.payments.length === 0, 'détail : aucun paiement, solde = total');

    // Brouillon : refusé
    const draft = (await c.post('/api/compta/factures', { activityId: A, clientId: cl.id, date: TD, dueDate: plus(TD, 30), taxMode: 'detaxe', notes: '', lines: [{ description: 'X', qty: 1, unit: 1000 }] })).body;
    assert((await pay(draft.id, { date: TD, amount: 100 })).status === 409, 'paiement d’un brouillon refusé');

    // Trois paiements partiels
    const D1 = plus(TD, -30), D2 = plus(TD, -20), D3 = plus(TD, -10);
    const p1 = await pay(I, { date: D1, amount: 40000 });
    assert(p1.status === 200 && p1.body.status === 'partielle' && p1.body.paidAmount === 40000 && p1.body.balance === 74975 && p1.body.payments.length === 1 && p1.body.paidOn === null, 'paiement 1 (acompte 400 $) : partiellement payée, solde 749,75 $');
    // Dépassement et montants invalides
    const over = await pay(I, { date: D2, amount: 74976 });
    assert(over.status === 400 && over.body.code === 'depassement' && /dépasse/.test(over.body.error), 'dépassement d’un cent : 400 depassement');
    assert((await pay(I, { date: D2, amount: 999999999 })).body.code === 'depassement', 'dépassement très grand : refusé');
    let allBad = true;
    for (const a of [0, -5, 1.5, '100', 1e30]) { const r = await pay(I, { date: D2, amount: a }); if (r.status !== 400) allBad = false; }
    assert(allBad, 'montants 0, négatif, décimal, texte, énorme : 400');
    assert((await pay(I, { date: 'pas une date', amount: 100 })).status === 400, 'date invalide : 400');
    assert((await pay(I, { date: plus(TD, -41), amount: 100 })).status === 400, 'paiement avant la facture refusé');
    assert((await getInv(I)).payments.length === 1, 'les refus n’ont rien écrit');
    const p2 = await pay(I, { date: D2, amount: 30000 });
    assert(p2.status === 200 && p2.body.status === 'partielle' && p2.body.balance === 44975 && p2.body.payments.length === 2, 'paiement 2 : solde 449,75 $');
    assert((await pay(I, { date: D3, amount: 44976 })).body.code === 'depassement', 'solde 449,75 $ : 449,76 $ refusé (1 cent de trop)');
    const p3 = await pay(I, { date: D3, amount: 44975 });
    assert(p3.status === 200 && p3.body.status === 'payee' && p3.body.balance === 0 && p3.body.paidAmount === 114975 && p3.body.paidOn === D3 && p3.body.payments.length === 3, 'paiement 3 : payée, paidOn = date du dernier paiement');
    assert((await pay(I, { date: TD })).status === 409 && (await pay(I, { date: TD, amount: 1 })).status === 409, 'facture soldée : tout nouveau paiement refusé (409)');

    // Écritures D 1010 / C 1100 exactes et équilibrées
    let J = await journal();
    const pays = J.filter((e) => e.type === 'pay' && e.linkId === inv.entryId).sort((x, y) => x.id - y.id);
    assert(pays.length === 3 && pays.map((e) => L(e, '1010').debit).join() === '40000,30000,44975' && pays.every((e) => L(e, '1100').credit === L(e, '1010').debit && e.lines.length === 2), 'trois écritures D 1010 / C 1100 aux montants partiels');
    assert(J.every((e) => e.lines.reduce((a, l) => a + l.debit, 0) === e.lines.reduce((a, l) => a + l.credit, 0)), 'toutes les écritures du journal sont équilibrées');
    const net1100 = J.reduce((a, e) => a + L(e, '1100').debit - L(e, '1100').credit, 0);
    assert(net1100 === 0, 'compte Clients (1100) soldé après les trois paiements');
    let list = (await c.get(q('factures'))).body.find((x) => x.id === I);
    assert(list.status === 'payee' && list.paidOn === D3 && list.balance !== undefined, 'liste : payée (champs de solde présents car plusieurs paiements)');

    // Annulation d'UN paiement (celui du milieu)
    const cancel = (id) => c.post('/api/compta/payments/' + id + '/cancel', { activityId: A });
    const midId = p2.body.payments[1].id;
    const cx = await cancel(midId);
    assert(cx.status === 200 && cx.body.paid === false && cx.body.balance === 30000 && cx.body.paidAmount === 84975 && cx.body.payments.length === 2, 'annulation du paiement 2 : solde recalculé 300 $');
    d = await getInv(I);
    assert(d.status === 'partielle' && d.balance === 30000 && d.paidOn === null && d.payments.map((x) => x.amount).join() === '40000,44975', 'facture : redevient partiellement payée, paiements restants 400 $ et 449,75 $');
    assert((await cancel(midId)).status === 409, 'déjà annulé : 409');
    J = await journal();
    const midEntry = J.find((e) => e.id === midId), inverse = J.find((e) => e.source === 'annulation' && e.linkId === midId);
    assert(midEntry && midEntry.cancelled === true && inverse && L(inverse, '1010').credit === 30000 && L(inverse, '1100').debit === 30000, 'écriture inverse du paiement (le journal n’est jamais modifié ni supprimé)');
    assert((await cancel(inverse.id)).status === 404 && (await cancel(inv.entryId)).status === 404 && (await cancel(999999)).status === 404, 'seul un paiement actif s’annule par cette route (404 sinon)');
    // Un paiement peut être refait après l'annulation
    const redo = await pay(I, { date: D3, amount: 30000 });
    assert(redo.status === 200 && redo.body.status === 'payee' && redo.body.balance === 0, 'solde repayé après annulation : payée');
    // Annulation du DOCUMENT : annule tous les paiements actifs
    const cInv = await c.post('/api/compta/factures/' + I + '/annuler', { activityId: A });
    assert(cInv.status === 200 && cInv.body.status === 'annulee', 'facture annulée');
    J = await journal();
    assert(J.filter((e) => e.type === 'pay' && e.linkId === inv.entryId && e.source === 'saisie').every((e) => e.cancelled === true) && J.filter((e) => e.type === 'pay' && e.source === 'annulation').length >= 4, 'tous les paiements de la facture sont annulés');
    assert(J.reduce((a, e) => a + L(e, '1100').debit - L(e, '1100').credit, 0) === 0 && J.reduce((a, e) => a + L(e, '1010').debit - L(e, '1010').credit, 0) === 0, 'après annulation : Clients (1100) et Banque (1010) à zéro');
    assert((await pay(I, { date: TD, amount: 100 })).status === 409, 'facture annulée : paiement refusé');

    // Paiement sans montant = le solde (comportement d'avant)
    const inv2 = (await mkInv(plus(TD, -5), plus(TD, 25))).issued;
    assert((await pay(inv2.id, { date: TD, amount: 10000 })).body.balance === 104975, 'acompte de 100 $ : solde 1 049,75 $');
    const rest = await pay(inv2.id, { date: TD });
    assert(rest.status === 200 && rest.body.status === 'payee' && rest.body.payments.length === 2 && rest.body.payments[1].amount === 104975, 'sans montant : le solde restant');
    // Payé d'un coup (flux d'avant) : inchangé
    const inv3 = (await mkInv(plus(TD, -5), plus(TD, 25))).issued;
    const full = await pay(inv3.id, { date: TD });
    assert(full.status === 200 && full.body.status === 'payee' && full.body.paidOn === TD && full.body.payments.length === 1 && full.body.payments[0].amount === 114975, 'payée d’un coup : statut payée, un paiement du total');
    list = (await c.get(q('factures'))).body.find((x) => x.id === inv3.id);
    assert(list.status === 'payee' && list.paidOn === TD && list.balance === undefined && list.payments === undefined, 'liste : une facture payée d’un coup garde exactement les champs d’avant');
    J = await journal();
    const fullEntry = J.find((e) => e.type === 'vte' && e.id === inv3.entryId);
    assert(fullEntry.paid === true && fullEntry.paidOn === TD && fullEntry.balance === undefined && fullEntry.payments === undefined, 'journal : une vente payée d’un coup garde ses champs d’avant');

    // ----- Retard calculé sur le solde -----
    const late = (await mkInv(plus(TD, -60), plus(TD, -5))).issued;
    assert(late.status === 'retard', 'facture échue non payée : en retard');
    const lp = await pay(late.id, { date: plus(TD, -3), amount: 20000 });
    assert(lp.body.status === 'retard' && lp.body.balance === 94975 && lp.body.paidAmount === 20000, 'échue et partiellement payée : en retard, solde 949,75 $');
    const rj = (await c.get(q('rapport-jour?date=' + TD))).body;
    // à recevoir : late (949,75) + inv non annulée ? (annulée exclue) ; inv2 et inv3 soldées
    assert(rj.receivable === 94975 && rj.overdue === 94975, 'rapport du jour : à recevoir et en retard = solde (949,75 $)');
    const rjp = (await c.get(q('rapport-jour?date=' + plus(TD, -3)))).body;
    assert(rjp.payments.count === 1 && rjp.payments.total === 20000 && rjp.payments.items[0].total === 20000, 'rapport du jour : le paiement partiel à sa date');
    assert(rj.payments.count === 3 && rj.payments.total === 229950 && rj.payments.items.map((x) => x.total).sort((x, y) => x - y).join() === '10000,104975,114975', 'rapport du jour : chaque paiement du jour (acompte 100 $, solde 1 049,75 $, 1 149,75 $)');
    const rjBefore = (await c.get(q('rapport-jour?date=' + plus(TD, -4)))).body;
    assert(rjBefore.receivable === 344925 && rjBefore.overdue === 114975, 'rapport d’un jour antérieur au paiement : soldes de ce jour-là (la facture échue, avant l’acompte, compte en entier)');
    // Relance : montant dû = solde
    const rel = await c.get(q('factures/' + late.id + '/relance'));
    assert(rel.status === 200 && /949,75/.test(rel.body.text) && /solde restant/.test(rel.body.text) && !/1[  ]149,75/.test(rel.body.text), 'relance : montant dû = solde restant');
    const partOk = (await mkInv(plus(TD, -2), plus(TD, 30))).issued;
    await pay(partOk.id, { date: TD, amount: 50000 });
    const rel2 = await c.get(q('factures/' + partOk.id + '/relance'));
    assert(rel2.status === 200 && /649,75/.test(rel2.body.text), 'relance d’une facture partiellement payée non échue : solde 649,75 $');
    // Trésorerie : entrées prévues = soldes ; en retard = solde
    const tre = (await c.get(q('treasury'))).body;
    assert(tre.overdue.cents === 94975 && tre.overdue.count === 1, 'trésorerie : créances en retard = solde (949,75 $)');
    const inflow = tre.weeks.reduce((a, w) => a + w.inflow, 0);
    assert(inflow === 94975 + 64975, 'trésorerie : entrées prévues = soldes (949,75 $ + 649,75 $)');

    // ----- Achats -----
    const mkA = (extra) => c.post('/api/compta/entries', Object.assign({ activityId: A, type: 'ach', date: TD, supplier: 'Fournisseur P', category: '6400', amount: 10000, taxMode: 'tpstvq', tpsNo: '', tvqNo: '', paid: false, dueDate: plus(TD, 15) }, extra));
    const payA = (id, b) => c.post('/api/compta/entries/' + id + '/pay', Object.assign({ activityId: A }, b));
    const ach = (await mkA({})).body; // total 114,98 $
    assert(ach.status === 'apayer' && ach.lines.find((l) => l.account === '2100').credit === 11498, 'achat : 114,98 $ à payer');
    let a1 = await payA(ach.id, { date: TD, amount: 5000 });
    assert(a1.status === 200 && a1.body.status === 'partielle' && a1.body.paid === false && a1.body.paidAmount === 5000 && a1.body.balance === 6498 && a1.body.paidOn === null && a1.body.payments.length === 1, 'achat : acompte de 50 $ : partiellement payé, solde 64,98 $');
    assert((await payA(ach.id, { date: TD, amount: 6499 })).body.code === 'depassement', 'achat : dépassement d’un cent refusé');
    const aList = (await c.get(q('achats'))).body.find((x) => x.id === ach.id);
    assert(aList.status === 'partielle' && aList.balance === 6498 && aList.paidAmount === 5000, 'liste des achats : partielle avec solde');
    const a2 = await payA(ach.id, { date: TD, amount: 3000 });
    assert(a2.body.balance === 3498 && a2.body.status === 'partielle', 'achat : second paiement, solde 34,98 $');
    // annulation d'un paiement d'achat
    const ac = await cancel(a2.body.payments[1].id);
    assert(ac.status === 200 && ac.body.balance === 6498 && ac.body.status === 'partielle' && ac.body.payments.length === 1, 'achat : annulation d’un paiement, solde recalculé');
    const aRest = await payA(ach.id, { date: plus(TD, 1) });
    assert(aRest.status === 200 && aRest.body.paid === true && aRest.body.status === 'payee' && aRest.body.paidOn === plus(TD, 1) && aRest.body.payments.map((x) => x.amount).join() === '5000,6498', 'achat : sans montant = solde, payé en totalité');
    assert((await payA(ach.id, { date: TD })).status === 409, 'achat soldé : 409');
    J = await journal();
    const aPays = J.filter((e) => e.type === 'pay' && e.linkId === ach.id && e.source === 'saisie' && !e.cancelled);
    assert(aPays.length === 2 && aPays.every((e) => L(e, '2100').debit === L(e, '1010').credit && e.lines.length === 2) && aPays.reduce((a, e) => a + L(e, '2100').debit, 0) === 11498, 'achat : écritures D 2100 / C 1010 aux montants partiels, total 114,98 $');
    // Annulation du document : tous les paiements actifs
    const ac2 = await c.post('/api/compta/entries/' + ach.id + '/cancel', { activityId: A });
    J = await journal();
    assert(ac2.status === 200 && J.filter((e) => e.type === 'pay' && e.linkId === ach.id && e.source === 'saisie').every((e) => e.cancelled), 'annulation de l’achat : ses paiements actifs sont annulés');
    assert((await payA(ach.id, { date: TD, amount: 100 })).status === 409, 'achat annulé : paiement refusé');
    // Retard sur le solde (achat)
    const aLate = (await mkA({ date: plus(TD, -40), dueDate: plus(TD, -5), supplier: 'Fournisseur Retard' })).body;
    assert(aLate.status === 'retard', 'achat échu : en retard');
    const al = await payA(aLate.id, { date: plus(TD, -2), amount: 4000 });
    assert(al.body.status === 'retard' && al.body.balance === 7498, 'achat échu et partiellement payé : en retard, solde 74,98 $');
    const tre2 = (await c.get(q('treasury'))).body;
    assert(tre2.payablesOverdue.cents === 7498 && tre2.payablesOverdue.count === 1, 'trésorerie : dettes en retard = solde (74,98 $)');
    assert(tre2.weeks[0].outflow >= 7498, 'trésorerie : sortie prévue = solde (première semaine)');
    // Exports : statut et solde
    const rgx = '&from=' + plus(TD, -400) + '&to=' + plus(TD, 5);
    const exv = await c.get(q('export/page?pages=ventes&format=csv' + rgx));
    assert(exv.status === 200 && /Partiellement payée \(solde 649,75\)/.test(exv.text) && /En retard \(solde 949,75\)/.test(exv.text), 'export Ventes : statuts partiel et retard avec solde');
    const exa = await c.get(q('export/page?pages=achats&format=csv' + rgx));
    assert(exa.status === 200 && /En retard \(solde 74,98\)/.test(exa.text), 'export Achats : statut avec solde');
    const exs = await c.get(q('export?format=csv' + rgx));
    assert(exs.status === 200 && /Partiellement payée \(solde 74,98\)/.test(exs.text), 'export des saisies : « Partiellement payée (solde … ) »');
    // Rapprochement bancaire : un paiement partiel est un candidat comme les autres
    const imp = await c.post('/api/compta/bank/import', { activityId: A, csv: ['Date,Description,Montant', plus(TD, -2) + ',VIREMENT FOURNISSEUR,"-40,00"'].join('\n') });
    assert(imp.status === 200 && imp.body.added === 1, 'relevé importé');
    const bl = (await c.get(q('bank/lines?status=nouvelle'))).body;
    assert(bl.length === 1 && bl[0].candidates.some((m) => m.id === al.body.payments[0].id && m.amount === -4000), 'rapprochement : le paiement partiel est proposé');
    const mt = await c.post('/api/compta/bank/lines/' + bl[0].id + '/match', { activityId: A, entryId: al.body.payments[0].id });
    assert(mt.status === 200, 'rapprochement : le paiement partiel se rapproche');
    // Achat payé d'un coup : vues d'avant
    const aFull = (await mkA({ supplier: 'Fournisseur Plein', paid: true })).body;
    assert(aFull.paid === true && aFull.status === 'payee' && aFull.balance === undefined && aFull.payments === undefined, 'achat saisi « déjà payé » : mêmes champs qu’avant');
    const aFullList = (await c.get(q('achats'))).body.find((x) => x.id === aFull.id);
    assert(aFullList.balance === undefined && aFullList.paidAmount === undefined && aFullList.paid === true, 'liste des achats : payé d’un coup, mêmes champs qu’avant');

    // Détail d'une saisie avec ses paiements (GET /compta/entries/:id)
    const ed = await c.get(q('entries/' + aLate.id)), enc = (await c.post('/api/compta/entries', { activityId: A, type: 'enc', date: TD, card: 500, cash: 0 })).body;
    assert(ed.status === 200 && ed.body.payments.length === 1 && ed.body.balance === 7498 && (await c.get(q('entries/' + enc.id))).status === 404 && (await o.c.get('/api/compta/entries/' + aLate.id + '?activityId=' + B)).status === 404, 'détail d’une saisie : paiements et solde ; saisie non payable ou d’un autre compte : 404');

    // ----- Mois verrouillé -----
    const old = plus(TD, -100), oldMonth = old.slice(0, 7);
    const lk = (await mkInv(old, plus(TD, 30))).issued;
    assert((await c.put('/api/compta/months/' + oldMonth + '/lock', { activityId: A, locked: true })).status === 200, 'mois ancien verrouillé');
    const lr = await pay(lk.id, { date: old, amount: 100 });
    assert(lr.status === 409 && lr.body.code === 'mois_verrouille', 'paiement daté d’un mois verrouillé : refusé');
    const lrA = await payA((await mkA({ date: TD })).body.id, { date: old, amount: 100 });
    assert(lrA.status === 409 && lrA.body.code === 'mois_verrouille', 'achat : paiement daté d’un mois verrouillé refusé');
    const okLock = await pay(lk.id, { date: TD, amount: 100 });
    assert(okLock.status === 200 && okLock.body.balance === 114875, 'paiement daté d’un mois ouvert : accepté');
    // Annuler un paiement dont le mois est verrouillé est possible (inverse datée d'aujourd'hui) seulement si le paiement est dans un mois verrouillé : ici le paiement est ouvert
    assert((await cancel(okLock.body.payments[0].id)).status === 200, 'annulation d’un paiement d’un mois ouvert : acceptée');

    // ----- Isolation, module éteint, invité en lecture seule -----
    const foreign = await o.c.post('/api/compta/factures/' + inv2.id + '/payer', { activityId: B, amount: 100, date: TD });
    assert(foreign.status === 404, 'facture d’un autre compte : 404');
    assert((await o.c.post('/api/compta/payments/' + p1.body.payments[0].id + '/cancel', { activityId: B })).status === 404, 'paiement d’un autre compte : 404');
    assert((await o.c.post('/api/compta/entries/' + ach.id + '/pay', { activityId: B, date: TD, amount: 100 })).status === 404, 'achat d’un autre compte : 404');
    assert((await o.c.post('/api/compta/factures/' + inv2.id + '/payer', { activityId: A, amount: 100, date: TD })).status === 403, 'activité d’un autre compte : 403');
    const own = await c.post('/api/compta/access', { activityId: A, viewer: 'Testvw' });
    assert(own.status === 201, 'invité comptable créé');
    const V = vw.c;
    assert((await V.get(q('factures/' + partOk.id))).body.balance === 64975, 'invité : lit le solde');
    const v1 = await V.post('/api/compta/factures/' + partOk.id + '/payer', { activityId: A, amount: 100, date: TD });
    const v2 = await V.post('/api/compta/payments/' + p1.body.payments[0].id + '/cancel', { activityId: A });
    const v3 = await V.post('/api/compta/entries/' + aLate.id + '/pay', { activityId: A, amount: 100, date: TD });
    assert(v1.status === 403 && v1.body.code === 'compta_lecture_seule' && v2.status === 403 && v2.body.code === 'compta_lecture_seule' && v3.status === 403 && v3.body.code === 'compta_lecture_seule', 'invité : paiement et annulation refusés (compta_lecture_seule)');
    assert((await getInv(partOk.id)).balance === 64975, 'rien n’a bougé après les refus');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: false });
    const off1 = await pay(partOk.id, { date: TD, amount: 100 }), off2 = await cancel(p1.body.payments[0].id);
    assert(off1.status === 403 && off2.status === 403 && off1.body.code === 'compta_off', 'module éteint : 403');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
