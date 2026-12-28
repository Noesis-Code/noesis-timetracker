// Test fonctionnel HTTP : Comptabilité T17, plusieurs devises. Facture et achat en USD avec taux entré à la main (6 décimales, entiers), journal TOUJOURS en CAD et équilibré (vérifié par un SQL indépendant sur toute la base),
// paiement au même taux (aucun écart), à un taux plus haut (gain 4900) et plus bas (perte 6950), arrondis demi vers le haut, paiements partiels (dernier paiement = reste exact en CAD, aucune dérive), dépassement refusé, annulation d'un
// paiement et de la facture, mois verrouillé (rien d'écrit), validation des taux et devises, taxes refusées en devise, notes de crédit et facture récurrente refusées, soumission -> facture, plan (4900 / 6950 protégés), résultats et bilan,
// page imprimable, isolation, invité en lecture seule, concurrence, export du profil (Loi 25), migration idempotente, et un document en CAD inchangé (aucun champ de devise).
// Usage : node test/fonctionnel-compta-devises.js
const path = require('path');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'dev1'), o = await newUser(s.base, 'dev2'), vw = await newUser(s.base, 'dev3');
    const c = u.c, A = u.activityId, B = o.activityId;
    for (const x of [u, o]) await x.c.put('/api/activities/' + x.activityId, { userId: x.id, comptaOn: true });
    const q = (p, aid) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + (aid || A);
    const db = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    const lines = (id) => db.prepare('SELECT account, debit, credit FROM compta_lines WHERE entryId = ? ORDER BY id').all(id);
    const amt = (ls, acc, side) => ls.filter((l) => l.account === acc).reduce((x, l) => x + l[side], 0);
    const unbalanced = () => db.prepare('SELECT COUNT(*) AS n FROM (SELECT entryId, SUM(debit) - SUM(credit) AS d FROM compta_lines GROUP BY entryId HAVING d != 0)').get().n;
    const count = () => db.prepare('SELECT COUNT(*) AS n FROM compta_entries WHERE userId = ? AND activityId = ?').get(u.id, A).n;
    const net = (acc) => db.prepare('SELECT COALESCE(SUM(l.debit - l.credit), 0) AS n FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId WHERE e.activityId = ? AND l.account = ?').get(A, acc).n;
    const cl = (await c.post('/api/compta/clients', { activityId: A, name: 'Client Étranger' })).body;
    const mkDraft = (b, cli) => (cli || c).post('/api/compta/factures', Object.assign({ activityId: A, clientId: cl.id, date: '2024-03-05', dueDate: '2024-04-04', taxMode: 'detaxe', notes: '' }, b));
    const mkInv = async (unit, currency, rate, extra) => {
      const d = await mkDraft(Object.assign({ lines: [{ description: 'Service', qty: 1, unit }], currency, rate }, extra));
      if (d.status >= 300) return d;
      const e = await c.post('/api/compta/factures/' + d.body.id + '/emettre', { activityId: A });
      return e;
    };
    const pay = (id, b, cli) => (cli || c).post('/api/compta/factures/' + id + '/payer', Object.assign({ activityId: A, date: '2024-03-20' }, b));
    const inv = async (id) => (await c.get(q('factures/' + id))).body;
    const entries = async () => (await c.get(q('journal?from=2024-01-01&to=2025-12-31'))).body.entries;

    // ----- Plan : gain et perte de change -----
    const plan = (await c.get(q('accounts'))).body.accounts, pa = (n) => plan.find((a) => a.number === n);
    assert(pa('4900').name === 'Gain de change' && pa('4900').type === 'revenu' && pa('4900').protected && pa('6950').name === 'Perte de change' && pa('6950').type === 'charge' && pa('6950').protected, '4900 et 6950 au plan par défaut, protégés');
    assert((await c.patch('/api/compta/accounts/6950', { activityId: A, hidden: true })).status === 403 && (await c.post('/api/compta/accounts', { activityId: A, number: '4900', name: 'Autre' })).status >= 400, '4900 et 6950 : masquer et recréer refusés');

    // ----- Validation (facture) -----
    const okInv = { lines: [{ description: 'x', qty: 1, unit: 10000 }] };
    const bads = [{ currency: 'JPY', rate: 1 }, { currency: 'usd', rate: 1.3 }, { currency: 'USD' }, { currency: 'USD', rate: 0 }, { currency: 'USD', rate: -1.3 }, { currency: 'USD', rate: 1000.000001 }, { currency: 'USD', rate: 5000 }, { currency: 'USD', rate: '1,3650001' },
      { currency: 'USD', rate: 'abc' }, { currency: 'USD', rate: '1e2' }, { currency: 'USD', rate: 0.0000001 }, { currency: 'USD', rate: null }, { currency: 'USD', rate: true }, { currency: 5, rate: 1.3 }, { currency: 'CAD', rate: 1.3 }, { rate: 1.3 },
      { currency: 'USD', rate: 1.3, taxMode: 'tps' }, { currency: 'EUR', rate: 1.45, taxMode: 'tpstvq' }];
    for (const b of bads) { const r = await mkDraft(Object.assign({}, okInv, b)); assert(r.status === 400, 'validation facture : ' + JSON.stringify(b) + ' refusé (' + r.status + ')'); }
    assert((await c.get(q('factures'))).body.length === 0, 'aucun brouillon créé par les refus');
    assert((await mkDraft({ lines: [{ description: 'x', qty: 1, unit: 100000000 }], currency: 'USD', rate: 1000 })).status === 400, 'montant converti au-delà du plafond de 10 M$ : refusé');
    assert((await mkDraft({ lines: [{ description: 'x', qty: 1, unit: 1 }], currency: 'USD', rate: '0,001' })).status === 400, 'montant converti sous 1 cent : refusé');

    // ----- Facture USD payée au MÊME taux : aucun écart -----
    const i1 = await mkInv(10000, 'USD', '1,3650');
    assert(i1.status === 200 && i1.body.currency === 'USD' && i1.body.rateMicro === 1365000 && i1.body.foreign.total === 10000 && i1.body.total === 13650 && i1.body.subtotal === 13650 && i1.body.tps === 0 && i1.body.tvq === 0 && i1.body.lines[0].unit === 10000
      && i1.body.status === 'retard' && i1.body.foreignBalance === 10000, 'facture USD : 100,00 USD x 1,3650 = 136,50 $ (total CAD), lignes et montant étranger conservés');
    const sale1 = lines(i1.body.entryId);
    assert(amt(sale1, '1100', 'debit') === 13650 && amt(sale1, '4000', 'credit') === 13650 && sale1.length === 2, 'vente au journal en CAD : D 1100 / C 4000 = 136,50 $');
    const e1 = (await entries()).find((e) => e.id === i1.body.entryId);
    assert(e1.currency === 'USD' && e1.rateMicro === 1365000 && e1.foreign === 10000, 'l’écriture de vente conserve la devise, le taux et le montant étranger');
    assert((await pay(i1.body.id, { amount: 10000 })).status === 400 && (await pay(i1.body.id, {})).status === 400 && (await pay(i1.body.id, { rate: 0 })).status === 400 && (await pay(i1.body.id, { rate: '1,3650001' })).status === 400, 'paiement en devise : taux du jour obligatoire et validé');
    const p1 = await pay(i1.body.id, { rate: '1,3650' });
    const pe1 = p1.body.payments[0];
    assert(p1.status === 200 && p1.body.status === 'payee' && p1.body.balance === 0 && p1.body.foreignBalance === 0 && pe1.amount === 13650 && pe1.currency === 'USD' && pe1.foreign === 10000 && pe1.rateMicro === 1365000, 'paiement au même taux : payée, solde 0');
    const l1 = lines(pe1.id);
    assert(l1.length === 2 && amt(l1, '1010', 'debit') === 13650 && amt(l1, '1100', 'credit') === 13650 && amt(l1, '4900', 'credit') === 0 && amt(l1, '6950', 'debit') === 0, 'même taux : D 1010 / C 1100 = 136,50 $, aucun gain ni perte');
    assert((await pay(i1.body.id, { rate: 1.3 })).status === 409, 'déjà payée : 409');

    // ----- Taux plus HAUT : gain ; plus BAS : perte -----
    const i2 = await mkInv(10000, 'USD', 1.365), p2 = await pay(i2.body.id, { rate: '1,40' });
    const l2 = lines(p2.body.payments[0].id);
    assert(p2.status === 200 && p2.body.status === 'payee' && amt(l2, '1010', 'debit') === 14000 && amt(l2, '1100', 'credit') === 13650 && amt(l2, '4900', 'credit') === 350 && amt(l2, '6950', 'debit') === 0 && p2.body.payments[0].amount === 13650, 'taux plus haut : D 1010 140,00 / C 1100 136,50 / C 4900 3,50 (gain)');
    const i3 = await mkInv(10000, 'USD', 1.365), p3 = await pay(i3.body.id, { rate: '1.30' });
    const l3 = lines(p3.body.payments[0].id);
    assert(p3.status === 200 && amt(l3, '1010', 'debit') === 13000 && amt(l3, '1100', 'credit') === 13650 && amt(l3, '6950', 'debit') === 650 && amt(l3, '4900', 'credit') === 0, 'taux plus bas : D 1010 130,00 / D 6950 6,50 (perte) / C 1100 136,50');

    // ----- Arrondis : demi vers le haut, au cent -----
    const r1 = await mkInv(3333, 'USD', '1,3651');
    assert(r1.body.total === 4550 && r1.body.rateMicro === 1365100, '33,33 USD x 1,3651 = 45,4988 -> 45,50 $');
    const r2 = await mkInv(1, 'EUR', '0,5'), r3 = await mkInv(3, 'GBP', '0,500000');
    assert(r2.status === 200 && r2.body.total === 1 && r3.body.total === 2 && r2.body.currency === 'EUR' && r3.body.currency === 'GBP', 'demi vers le haut : 0,01 x 0,5 = 0,005 -> 0,01 ; 0,03 x 0,5 = 0,015 -> 0,02');
    const r4 = await mkInv(2, 'USD', '0,25');
    assert(r4.status === 200 && r4.body.total === 1, '0,02 USD x 0,25 = 0,005 -> 0,01 $ (jamais 0)');
    // un gros montant : 9 999 999,99 USD ne dépasse pas 2^53 grâce au calcul en entiers longs
    const big = await mkDraft({ lines: [{ description: 'x', qty: 1, unit: 999999999 }], currency: 'USD', rate: '1,000001' });
    assert(big.status === 400, 'montant converti 10 000 009,99 $ au-dessus du plafond : refusé (calcul exact en BigInt)');
    const big2 = await mkInv(999999999, 'USD', '1');
    assert(big2.status === 200 && big2.body.total === 999999999, 'plafond atteint exactement : accepté');

    // ----- Paiements partiels : 300,00 USD à 1,3650 (409,50 $) -----
    const i4 = await mkInv(30000, 'USD', 1.365);
    const q1 = await pay(i4.body.id, { amount: 10000, rate: 1.4 });
    const l4 = lines(q1.body.payments[0].id);
    assert(q1.status === 200 && q1.body.status === 'retard' && q1.body.paidAmount === 13650 && q1.body.balance === 27300 && q1.body.foreignBalance === 20000 && amt(l4, '1010', 'debit') === 14000 && amt(l4, '1100', 'credit') === 13650 && amt(l4, '4900', 'credit') === 350, 'acompte de 100,00 USD à 1,40 : solde 273,00 $ (200,00 USD), gain 3,50 $');
    assert((await pay(i4.body.id, { amount: 20001, rate: 1.4 })).status === 400 && (await pay(i4.body.id, { amount: 0, rate: 1.4 })).status === 400 && (await pay(i4.body.id, { amount: 10.5, rate: 1.4 })).status === 400 && (await pay(i4.body.id, { amount: '100', rate: 1.4 })).status === 400, 'dépassement du solde étranger, montant nul / décimal / texte : 400');
    const q2 = await pay(i4.body.id, { rate: '1,30', date: '2024-03-25' });
    const l5 = lines(q2.body.payments[1].id);
    assert(q2.status === 200 && q2.body.status === 'payee' && q2.body.balance === 0 && q2.body.foreignBalance === 0 && amt(l5, '1100', 'credit') === 27300 && amt(l5, '1010', 'debit') === 26000 && amt(l5, '6950', 'debit') === 1300, 'dernier paiement : solde exact 273,00 $ en CAD, perte 13,00 $ (200,00 USD à 1,30)');
    // aucune dérive d'arrondi : 100,00 USD à 1,333333 (133,3333 $), trois paiements de 33,33 USD puis le reste (0,01 USD)
    const i5 = await mkInv(10000, 'USD', '1,333333');
    assert(i5.body.total === 13333, '100,00 USD x 1,333333 = 133,33 $');
    for (let k = 0; k < 3; k++) assert((await pay(i5.body.id, { amount: 3333, rate: '1,333333' })).status === 200, 'acompte ' + (k + 1) + ' de 33,33 USD');
    const q3 = await pay(i5.body.id, { rate: '1,333333' });
    assert(q3.status === 200 && q3.body.status === 'payee' && q3.body.payments.reduce((x, p) => x + p.amount, 0) === 13333 && q3.body.balance === 0, 'paiements partiels : le total soldé est exactement 133,33 $ (aucune dérive)');
    assert(q3.body.payments.map((p) => p.foreign).join() === '3333,3333,3333,1', 'montants étrangers payés : 3 x 33,33 USD + 0,01 USD');
    // petit solde : un paiement partiel qui laisserait 0 cent en CAD est ajusté (le dernier paiement solde le reste)
    const i6 = await mkInv(100, 'USD', '0,5'); // 1,00 USD = 0,50 $ -> 1 $? 100 x 0,5 = 50 c
    assert(i6.body.total === 50, '1,00 USD x 0,5 = 0,50 $');
    assert((await pay(i6.body.id, { amount: 99, rate: '0,5' })).status === 200 && (await pay(i6.body.id, { rate: '0,5' })).body.status === 'payee', 'un paiement partiel qui laisse 1 cent en CAD, puis le reste : soldé');

    // ----- Annulation d'un paiement, puis de la facture -----
    const cp = await c.post('/api/compta/payments/' + q1.body.payments[0].id + '/cancel', { activityId: A });
    assert(cp.status === 200, 'annulation du premier paiement : accepté');
    const afterCancel = await inv(i4.body.id);
    assert(afterCancel.paidAmount === 27300 && afterCancel.balance === 13650 && afterCancel.foreignBalance === 10000 && afterCancel.status === 'retard', 'après l’annulation : solde 136,50 $ (100,00 USD)');
    const ca = await c.post('/api/compta/factures/' + i4.body.id + '/annuler', { activityId: A });
    assert(ca.status === 200 && ca.body.status === 'annulee', 'annulation de la facture : paiements et vente inversés');
    const inv4lines = db.prepare("SELECT COALESCE(SUM(l.debit - l.credit),0) AS n FROM compta_lines l JOIN compta_entries e ON e.id = l.entryId WHERE e.id IN (SELECT id FROM compta_entries WHERE linkId = ? OR id = ?) OR e.linkId IN (SELECT id FROM compta_entries WHERE linkId = ?)").get(i4.body.entryId, i4.body.entryId, i4.body.entryId).n;
    assert(inv4lines === 0, 'vente + paiements + inverses de la facture annulée : net 0 au journal');

    // ----- Mois verrouillé -----
    const i7 = await mkInv(10000, 'USD', 1.365);
    assert((await c.put(q('months/2024-04/lock'), { activityId: A, locked: true })).status === 200, 'verrouiller 2024-04');
    const before = count();
    const pl = await pay(i7.body.id, { rate: 1.4, date: '2024-04-10' });
    assert(pl.status === 409 && pl.body.code === 'mois_verrouille' && count() === before, 'paiement en devise dans un mois verrouillé : 409, rien d’écrit');
    assert((await mkDraft({ lines: [{ description: 'x', qty: 1, unit: 100 }], currency: 'USD', rate: 1.3, date: '2024-04-02', dueDate: '2024-04-30' })).status === 200, 'un brouillon en devise se crée même dans un mois verrouillé (rien n’est écrit)');
    const dLock = (await mkDraft({ lines: [{ description: 'x', qty: 1, unit: 100 }], currency: 'USD', rate: 1.3, date: '2024-04-03', dueDate: '2024-04-30' })).body;
    const iLock = await c.post('/api/compta/factures/' + dLock.id + '/emettre', { activityId: A });
    assert(iLock.status === 409 && iLock.body.code === 'mois_verrouille', 'émission d’une facture en devise dans un mois verrouillé : 409');
    await c.put(q('months/2024-04/lock'), { activityId: A, locked: false });
    assert((await pay(i7.body.id, { rate: 1.4, date: '2024-04-10' })).status === 200, 'mois déverrouillé : le paiement passe');
    assert((await pay((await mkInv(10000, 'USD', 1.365)).body.id, { rate: 1.4, date: '2024-03-01' })).status === 400, 'paiement avant la date de la facture : 400');

    // ----- CAD : inchangé, aucun champ de devise -----
    const k1 = await mkInv(10000, undefined, undefined, { lines: [{ description: 'Local', qty: 1, unit: 10000 }], taxMode: 'tpstvq' });
    assert(k1.status === 200 && !('currency' in k1.body) && !('rateMicro' in k1.body) && !('foreign' in k1.body) && !('foreignBalance' in k1.body) && k1.body.total === 11498, 'facture en CAD : aucun champ de devise, taxes calculées comme avant');
    assert((await pay(k1.body.id, { rate: 1.3 })).status === 400, 'taux fourni pour une facture en CAD : 400');
    const kp = await pay(k1.body.id, {});
    assert(kp.status === 200 && kp.body.payments[0].currency === undefined && lines(kp.body.payments[0].id).length === 2, 'paiement en CAD inchangé (D 1010 / C 1100)');
    const k2 = await mkInv(10000, 'CAD', undefined);
    assert(k2.status === 200 && !('currency' in k2.body), 'devise « CAD » explicite = dollars canadiens');

    // ----- Notes de crédit, facture récurrente, soumission -----
    const nc = await c.post('/api/compta/factures/' + i7.body.id + '/notes-credit', { activityId: A, all: true });
    assert(nc.status === 409 && nc.body.code === 'facture_devise' && /devise/.test(nc.body.error), 'note de crédit sur une facture en devise : refusée proprement (409)');
    const rec = await c.post('/api/compta/recurrentes', { activityId: A, invoiceId: i7.body.id, day: 5 });
    assert(rec.status === 409 && rec.body.code === 'facture_devise', 'facture récurrente depuis une facture en devise : refusée (409)');
    const qt = await c.post('/api/compta/soumissions', { activityId: A, clientId: cl.id, date: '2024-03-05', dueDate: '2099-04-04', taxMode: 'exonere', notes: '', lines: [{ description: 'Devis', qty: 2, unit: 5000 }], currency: 'EUR', rate: '1,4512' });
    assert(qt.status === 200 && qt.body.currency === 'EUR' && qt.body.foreign.total === 10000 && qt.body.total === 14512 && !qt.body.entryId, 'soumission en EUR : total 145,12 $, aucune écriture');
    const q2i = await c.post('/api/compta/soumissions/' + qt.body.id + '/facturer', { activityId: A });
    assert(q2i.status === 200 && q2i.body.invoice.currency === 'EUR' && q2i.body.invoice.rateMicro === 1451200 && q2i.body.invoice.total === 14512 && q2i.body.invoice.status === 'brouillon', 'soumission -> facture : devise et taux repris dans le brouillon');
    // Brouillon : changer le taux, puis repasser en CAD
    const dr = q2i.body.invoice;
    const upd = await c.put('/api/compta/factures/' + dr.id, { activityId: A, clientId: cl.id, date: '2024-03-05', dueDate: '2024-04-04', taxMode: 'exonere', notes: '', currency: 'EUR', rate: '1,50', lines: [{ description: 'Devis', qty: 2, unit: 5000 }] });
    assert(upd.status === 200 && upd.body.rateMicro === 1500000 && upd.body.total === 15000, 'brouillon : le taux se corrige (150,00 $)');
    const upd2 = await c.put('/api/compta/factures/' + dr.id, { activityId: A, clientId: cl.id, date: '2024-03-05', dueDate: '2024-04-04', taxMode: 'tpstvq', notes: '', lines: [{ description: 'Devis', qty: 2, unit: 5000 }] });
    assert(upd2.status === 200 && !('currency' in upd2.body) && upd2.body.subtotal === 10000, 'brouillon repassé en CAD : plus de devise');
    const upd3 = await c.put('/api/compta/factures/' + dr.id, { activityId: A, clientId: cl.id, date: '2024-03-05', dueDate: '2024-04-04', taxMode: 'tps', notes: '', currency: 'EUR', rate: 1.5, lines: [{ description: 'Devis', qty: 2, unit: 5000 }] });
    assert(upd3.status === 400, 'brouillon : devise avec TPS refusée à la modification');
    const iss = await c.post('/api/compta/factures/' + dr.id + '/emettre', { activityId: A });
    assert(iss.status === 200, 'facture issue de la soumission émise');
    const fixed = await c.put('/api/compta/factures/' + dr.id, { activityId: A, clientId: cl.id, date: '2024-03-05', dueDate: '2024-04-04', taxMode: 'tpstvq', notes: '', lines: [{ description: 'x', qty: 1, unit: 100 }] });
    assert(fixed.status === 409, 'facture émise : le taux ne se modifie plus');

    // ----- Achats et charges en devise -----
    const ach = (b) => c.post('/api/compta/entries', Object.assign({ activityId: A, type: 'ach', date: '2024-03-10', supplier: 'Fournisseur US', category: '6400', amount: 20000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false, currency: 'USD', rate: '1,3650' }, b));
    for (const b of [{ currency: 'JPY' }, { rate: 0 }, { rate: undefined }, { rate: 1001 }, { currency: undefined }, { taxMode: 'tps' }, { taxMode: 'tpstvq', tpsNo: '1', tvqNo: '2' }, { amount: 0 }, { currency: 'CAD', rate: 1.3 }, { amount: 1, rate: '0,0001' }]) {
      const r = await ach(b); assert(r.status === 400, 'validation achat : ' + JSON.stringify(b) + ' refusé (' + r.status + ')');
    }
    const a1 = await ach({});
    const al = a1.body.lines;
    assert(a1.status < 300 && a1.body.currency === 'USD' && a1.body.rateMicro === 1365000 && a1.body.foreign === 20000 && a1.body.foreignBalance === 20000 && a1.body.total === 27300 && amt(al, '6400', 'debit') === 27300 && amt(al, '2100', 'credit') === 27300 && a1.body.status === 'retard', 'achat 200,00 USD x 1,3650 : D 6400 / C 2100 = 273,00 $, devise conservée');
    assert((await c.post('/api/compta/entries/' + a1.body.id + '/pay', { activityId: A, date: '2024-03-20' })).status === 400 && (await c.post('/api/compta/entries/' + a1.body.id + '/pay', { activityId: A, date: '2024-03-20', rate: 'x' })).status === 400, 'paiement d’un achat en devise sans taux ou taux invalide : 400');
    const ap = await c.post('/api/compta/entries/' + a1.body.id + '/pay', { activityId: A, date: '2024-03-20', rate: '1,40' });
    const apl = lines(ap.body.payments[0].id);
    assert(ap.status === 200 && ap.body.paid === true && ap.body.status === 'payee' && amt(apl, '2100', 'debit') === 27300 && amt(apl, '1010', 'credit') === 28000 && amt(apl, '6950', 'debit') === 700 && amt(apl, '4900', 'credit') === 0, 'achat payé à 1,40 : D 2100 273,00 / D 6950 7,00 (perte) / C 1010 280,00');
    const a2 = await ach({}), ap2 = await c.post('/api/compta/entries/' + a2.body.id + '/pay', { activityId: A, date: '2024-03-20', rate: '1,30', amount: 5000 });
    const ap3 = await c.post('/api/compta/entries/' + a2.body.id + '/pay', { activityId: A, date: '2024-03-21', rate: '1,30' });
    const a2l1 = lines(ap2.body.payments[0].id), a2l2 = lines(ap3.body.payments[1].id);
    assert(ap2.status === 200 && ap2.body.status === 'retard' && ap2.body.foreignBalance === 15000 && amt(a2l1, '2100', 'debit') === 6825 && amt(a2l1, '1010', 'credit') === 6500 && amt(a2l1, '4900', 'credit') === 325, 'achat : acompte 50,00 USD à 1,30 : D 2100 68,25 / C 1010 65,00 / C 4900 3,25 (gain)');
    assert(ap3.status === 200 && ap3.body.status === 'payee' && amt(a2l2, '2100', 'debit') === 20475 && amt(a2l2, '1010', 'credit') === 19500 && amt(a2l2, '4900', 'credit') === 975, 'achat : solde exact 204,75 $ soldé, gain 9,75 $');
    assert((await c.post('/api/compta/entries/' + a2.body.id + '/pay', { activityId: A, date: '2024-03-22', rate: 1.3 })).status === 409, 'achat déjà payé : 409');
    const a3x = await ach({ paid: true, supplier: 'Payé comptant' }), a3 = { status: a3x.status, body: (await c.get(q('entries/' + a3x.body.id))).body };
    assert(a3.status < 300 && a3.body.paid === true && a3.body.status === 'payee' && a3.body.payments.length === 1 && a3.body.payments[0].amount === 27300 && a3.body.payments[0].foreign === 20000 && amt(lines(a3.body.payments[0].id), '1010', 'credit') === 27300 && amt(lines(a3.body.payments[0].id), '6950', 'debit') === 0, 'achat « déjà payé » en devise : payé le jour même au taux du document, aucun écart');
    const a4 = await ach({ type: 'chg', category: '6100', supplier: 'Loyer US' });
    assert(a4.status < 300 && a4.body.currency === 'USD' && (await c.post('/api/compta/entries/' + a4.body.id + '/pay', { activityId: A, date: '2024-03-20', rate: '1,36' })).status === 200, 'charge en devise payable comme un achat');
    const cna = await c.post('/api/compta/entries', { activityId: A, type: 'ach', date: '2024-03-10', supplier: 'Local', category: '6400', amount: 1000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false });
    assert(cna.status < 300 && !('currency' in cna.body) && (await c.post('/api/compta/entries/' + cna.body.id + '/pay', { activityId: A, date: '2024-03-20', rate: 1.3 })).status === 400, 'achat en CAD : aucun champ de devise ; taux fourni au paiement : 400');
    const lockB = count();
    await c.put(q('months/2024-05/lock'), { activityId: A, locked: true });
    const a5 = await ach({ date: '2024-03-12' }), plk = await c.post('/api/compta/entries/' + a5.body.id + '/pay', { activityId: A, date: '2024-05-02', rate: 1.4 });
    assert(plk.status === 409 && plk.body.code === 'mois_verrouille' && count() === lockB + 1, 'achat en devise : paiement dans un mois verrouillé refusé, rien d’écrit');
    assert((await c.post('/api/compta/entries', { activityId: A, type: 'ach', date: '2024-05-12', supplier: 'X', category: '6400', amount: 100, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false, currency: 'USD', rate: 1.3 })).status === 409, 'achat en devise dans un mois verrouillé : 409');
    await c.put(q('months/2024-05/lock'), { activityId: A, locked: false });
    const ca2 = await c.post('/api/compta/entries/' + a1.body.id + '/cancel', { activityId: A });
    assert(ca2.status === 200 && ca2.body.cancelled === true, 'annulation d’un achat en devise payé : paiement et achat inversés');

    // ----- Journal équilibré en CAD, résultats, bilan, taxes -----
    assert(unbalanced() === 0, 'SQL indépendant : chaque écriture de la base est équilibrée au cent près (débits = crédits)');
    const fxOnly = db.prepare("SELECT COUNT(*) AS n FROM compta_entries WHERE currency IS NOT NULL AND (rateMicro IS NULL OR foreignCents IS NULL OR rateMicro < 1)").get().n;
    assert(fxOnly === 0, 'toute écriture en devise porte son taux et son montant étranger');
    const bsh = (await c.get(q('balance-sheet?date=2030-12-31'))).body;
    assert(bsh.equilibre === 0, 'bilan équilibré (actif = passif + capitaux propres)');
    const res = (await c.get(q('results?from=2024-01-01&to=2024-12-31'))).body;
    const gainNet = net('4900'), lossNet = net('6950');
    assert(res.revenue.find((l) => l.account === '4900').amount === -gainNet && res.opex.find((l) => l.account === '6950').amount === lossNet && gainNet < 0 && lossNet > 0, 'résultats : 4900 Gain de change (produit) et 6950 Perte de change (charge) visibles, d’après le journal');
    const tr0 = (await c.get(q('tax-report?from=2024-01-01&to=2024-12-31'))).body;
    assert(JSON.stringify(tr0).indexOf('4900') === -1, 'rapport TPS/TVQ : aucun effet des devises');

    // ----- Page imprimable, relance, liste -----
    const pdf = await c.get(q('factures/' + i7.body.id + '/pdf'));
    const html = pdf.text;
    assert(pdf.status === 200 && /100,00\s*USD/.test(html) && /Équivalent en dollars canadiens \(taux 1,3650\)/.test(html) && /136,50\s*\$/.test(html), 'PDF : lignes et total en USD, équivalent en CAD au taux du document');
    const i8 = await mkInv(10000, 'USD', 1.365), rem = await c.get(q('factures/' + i8.body.id + '/relance'));
    assert(rem.status === 200 && /100,00\s*USD/.test(rem.body.text), 'relance : montant dû dans la devise de la facture');
    const list = (await c.get(q('factures'))).body;
    assert(list.find((d) => d.id === i8.body.id).currency === 'USD' && !('currency' in list.find((d) => d.id === k1.body.id)), 'liste : la devise n’apparaît que sur les factures en devise');
    const day = (await c.get(q('rapport-jour?date=2024-03-05'))).body;
    assert(typeof day.issued.total === 'number' && day.issued.items.every((i2) => Number.isInteger(i2.total)), 'rapport du jour : montants en CAD (entiers)');

    // ----- Isolation, invité, concurrence -----
    assert((await o.c.post('/api/compta/factures/' + i8.body.id + '/payer', { activityId: B, date: '2024-03-20', rate: 1.3 })).status === 404 && (await o.c.post('/api/compta/factures/' + i8.body.id + '/payer', { activityId: A, date: '2024-03-20', rate: 1.3 })).status === 403, 'isolation : l’autre compte ne paie pas ma facture en devise');
    assert((await o.c.get(q('factures', B))).body.length === 0 && (await o.c.get(q('journal?from=2024-01-01&to=2025-12-31', B))).body.entries.length === 0, 'isolation : l’autre activité ne voit rien');
    assert((await c.post('/api/compta/access', { activityId: A, viewer: 'Testdev3' })).status === 201, 'invité ajouté');
    const V = vw.c;
    assert((await V.get(q('factures/' + i8.body.id))).body.currency === 'USD', 'invité : lecture du document en devise');
    assert((await V.post('/api/compta/factures/' + i8.body.id + '/payer', { activityId: A, date: '2024-03-20', rate: 1.4 })).status === 403 && (await V.post('/api/compta/entries', { activityId: A, type: 'ach', date: '2024-03-10', supplier: 'X', category: '6400', amount: 100, taxMode: 'detaxe', paid: false, currency: 'USD', rate: 1.3 })).status === 403, 'invité : paiement et saisie en devise = 403');
    const race = await Promise.all([pay(i8.body.id, { rate: 1.4 }), pay(i8.body.id, { rate: 1.4 }), pay(i8.body.id, { rate: 1.4 }), pay(i8.body.id, { rate: 1.4 })]);
    const paidN = db.prepare("SELECT COUNT(*) AS n FROM compta_entries WHERE linkId = ? AND type = 'pay' AND revDate IS NULL").get(i8.body.entryId).n;
    assert(race.filter((r) => r.status === 200).length === 1 && race.filter((r) => r.status === 409).length === 3 && paidN === 1, 'quatre paiements simultanés : un seul passe, les autres 409');
    assert(unbalanced() === 0, 'après la concurrence : toutes les écritures restent équilibrées');

    // ----- Export du profil (Loi 25) -----
    await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const pe = (await c.get('/api/profile/export')).body.compta;
    const exSale = pe.entries.find((e) => e.id === i1.body.entryId), exDoc = pe.docs.find((d) => d.id === i1.body.id);
    assert(exSale.currency === 'USD' && exSale.rateMicro === 1365000 && exSale.foreignCents === 10000 && exDoc.currency === 'USD' && exDoc.rateMicro === 1365000, 'export du profil : devise, taux et montant étranger des écritures et des documents');

    // ----- Migration idempotente -----
    const mig = spawnSync('node', ['-e', "const db=require('./server/db');require('./server/lib/compta-factures');require('./server/lib/compta-factures');require('./server/lib/compta-devises');const n=(t)=>db.prepare('PRAGMA table_info('+t+')').all().filter((x)=>['currency','rateMicro','foreignCents'].includes(x.name)).length;console.log(n('compta_entries'),n('compta_docs'))"],
      { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { NOESIS_DATA_DIR: s.dir, RAILWAY_ENVIRONMENT_NAME: '' }), encoding: 'utf8' });
    assert(mig.status === 0 && mig.stdout.trim() === '3 2', 'migration idempotente : colonnes ajoutées une seule fois, base existante rechargée (' + (mig.stdout + mig.stderr).trim().slice(0, 80) + ')');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
