// Test fonctionnel HTTP : Comptabilité T11, Bilan de fin de journée (ventes hors facture) : POST /api/compta/entries { type: 'bdj', date, sales, taxMode, cash, card }.
// Écriture équilibrée D 1030 TTC / C 4000 / C 2200 / C 2210 puis D 1010 carte, D 1020 comptant, D 5200 (manque) ou C 5200 (excédent) / C 1030 TTC ; 1030 = 0 ; Résultats, taxes, bilan comptable, budget,
// facture + bilan le même jour sans double compte, un bilan actif par journée (409), annulation par écriture inverse, mois verrouillé, montants invalides, ancien type « enc » inchangé,
// isolation, 403 sans Comptabilité, 403 invité en lecture seule, exports, rapprochement bancaire. Usage : node test/fonctionnel-compta-bilan-jour.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'bdj1'), o = await newUser(s.base, 'bdj2'), n = await newUser(s.base, 'bdj3'), vw = await newUser(s.base, 'bdj4');
    const c = u.c, A = u.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + o.activityId, { userId: o.id, comptaOn: true });
    await n.c.put('/api/activities/' + n.activityId, { userId: n.id, comptaOn: false });
    const bd = (b) => Object.assign({ activityId: A, type: 'bdj', date: '2026-03-10', sales: 100000, taxMode: 'tpstvq', cash: 40000, card: 74975 }, b);
    const post = (b, who) => (who || c).post('/api/compta/entries', b);
    const q = (p) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + A;
    const rg = '&from=2026-03-01&to=2026-03-31';
    const sumAcc = (e, a, side) => e.lines.filter((l) => l.account === a).reduce((x, l) => x + l[side], 0);
    const bal = async (date, acc) => { const j = (await c.get(q('journal?x=1&from=2025-01-01&to=' + date))).body.entries; return j.reduce((x, e) => x + sumAcc(e, acc, 'debit') - sumAcc(e, acc, 'credit'), 0); };

    // Avant toute écriture : sorties témoins (sans bilan, rien ne change)
    const base = {
      summary: JSON.stringify((await c.get(q('summary?x=1' + rg))).body), results: JSON.stringify((await c.get(q('results?x=1' + rg))).body), tax: JSON.stringify((await c.get(q('tax-report?x=1' + rg))).body),
    };
    assert(base.summary.includes('"sales":0'), 'départ : aucune vente');

    // 1. Bilan sans écart : 1000 $ + TPS 50 + TVQ 99,75 = 1149,75 ; comptant 400 + carte 749,75
    const r1 = await post(bd({}));
    assert(r1.status === 200 && r1.body.type === 'bdj' && r1.body.label === 'Bilan de fin de journée' && r1.body.total === 114975 && r1.body.cashGap === 0, 'bilan sans écart : 200, total TTC 1149,75 $, écart 0');
    const L = r1.body.lines, d = L.reduce((x, l) => x + l.debit, 0), k = L.reduce((x, l) => x + l.credit, 0);
    assert(d === k && d === 229950 && sumAcc(r1.body, '4000', 'credit') === 100000 && sumAcc(r1.body, '2200', 'credit') === 5000 && sumAcc(r1.body, '2210', 'credit') === 9975 && sumAcc(r1.body, '1010', 'debit') === 74975 && sumAcc(r1.body, '1020', 'debit') === 40000 && sumAcc(r1.body, '1030', 'debit') === 114975 && sumAcc(r1.body, '1030', 'credit') === 114975 && !L.some((l) => l.account === '5200'), 'écriture équilibrée au cent, sans ligne 5200');
    assert((await bal('2026-03-31', '1030')) === 0, 'le compte 1030 est soldé (0)');
    const rs = (await c.get(q('results?x=1' + rg))).body;
    assert(rs.sales === 100000 && rs.revenue.find((x) => x.account === '4000').amount === 100000, 'Résultats : ventes 1000 $');
    const tx = (await c.get(q('tax-report?x=1' + rg))).body;
    assert(tx.tps.collected === 5000 && tx.tvq.collected === 9975, 'taxes perçues : TPS 50 $, TVQ 99,75 $');
    const bs = (await c.get(q('balance-sheet?date=2026-03-31'))).body, ac = (a) => (bs.actif.lines.find((x) => x.account === a) || {}).amount;
    assert(bs.equilibre === 0 && ac('1010') === 74975 && ac('1020') === 40000 && !bs.actif.lines.some((x) => x.account === '1030'), 'bilan comptable : 1010 et 1020 augmentent, équilibre 0, 1030 absent');
    const bu = (await c.get(q('budget?month=2026-03'))).body;
    assert(bu.categories.find((x) => x.account === '4000').actual === 100000, 'budget : revenus 4000 à jour');
    assert((await c.get(q('summary?x=1' + rg))).body.sales === 100000, 'résumé : ventes à jour');

    // 2. Un bilan actif par journée
    const dup = await post(bd({ sales: 5000, cash: 5000, card: 0 }));
    assert(dup.status === 409 && dup.body.code === 'bilan_existe', 'second bilan la même date : 409 bilan_existe');
    assert((await post(bd({ date: '2026-03-11', sales: 5000, taxMode: 'detaxe', cash: 5000, card: 0 }))).status === 200, 'une autre date est acceptée');

    // 3. Manque et excédent
    const man = await post(bd({ date: '2026-03-12', cash: 40000, card: 74000 }));
    assert(man.status === 200 && man.body.cashGap === 975 && sumAcc(man.body, '5200', 'debit') === 975 && sumAcc(man.body, '5200', 'credit') === 0 && man.body.lines.reduce((x, l) => x + l.debit, 0) === man.body.lines.reduce((x, l) => x + l.credit, 0), 'manque 9,75 $ : D 5200, équilibrée');
    const exc = await post(bd({ date: '2026-03-13', cash: 41000, card: 74975 }));
    assert(exc.status === 200 && exc.body.cashGap === -1000 && sumAcc(exc.body, '5200', 'credit') === 1000 && exc.body.lines.reduce((x, l) => x + l.debit, 0) === exc.body.lines.reduce((x, l) => x + l.credit, 0), 'excédent 10 $ : C 5200, équilibrée');
    assert((await bal('2026-03-31', '1030')) === 0, '1030 toujours à 0 avec manque et excédent');
    const rs2 = (await c.get(q('results?x=1' + rg))).body;
    assert(rs2.sales === 100000 * 3 + 5000 && rs2.costs === -25, 'écarts de caisse en charge 5xxx (net) : ' + rs2.costs);
    assert((await c.get(q('balance-sheet?date=2026-03-31'))).body.equilibre === 0, 'bilan comptable équilibré avec les écarts');

    // 4. Facture + bilan le même jour : aucun double compte
    const cl = (await c.post('/api/compta/clients', { activityId: A, name: 'Client' })).body;
    const inv = (await c.post('/api/compta/factures', { activityId: A, clientId: cl.id, date: '2026-04-05', dueDate: '2026-05-05', taxMode: 'tpstvq', notes: '', lines: [{ description: 'Service', qty: 1, unit: 20000 }] })).body;
    assert((await c.post('/api/compta/factures/' + inv.id + '/emettre', { activityId: A })).status < 300, 'facture émise le 5 avril');
    const b4 = await post(bd({ date: '2026-04-05', sales: 30000, cash: 34493, card: 0 }));
    assert(b4.status === 200 && b4.body.cashGap === 0 && b4.body.total === 34493, 'bilan du même jour (300 $, TTC 344,93 $)');
    const apr = (await c.get(q('results?x=1&from=2026-04-01&to=2026-04-30'))).body;
    assert(apr.sales === 20000 + 30000, 'ventes avril = facture 200 $ + bilan 300 $ (pas de double compte)');
    assert((await bal('2026-04-30', '1100')) === 22995 && (await bal('2026-04-30', '1030')) === 0, '1100 = facture seule ; 1030 = 0');

    // 5. Annulation par écriture inverse, puis nouveau bilan accepté
    const cx = await c.post('/api/compta/entries/' + r1.body.id + '/cancel', { activityId: A });
    assert(cx.status === 200 && cx.body.cancelled === true, 'annulation du bilan : 200');
    const j = (await c.get(q('journal?x=1' + rg))).body.entries, inv1 = j.find((e) => e.source === 'annulation' && e.linkId === r1.body.id);
    assert(inv1 && inv1.type === 'bdj' && inv1.lines.every((l) => r1.body.lines.some((x) => x.account === l.account && x.debit === l.credit && x.credit === l.debit)), 'écriture inverse : débits et crédits échangés');
    assert((await c.get(q('results?x=1&from=2026-03-10&to=2026-03-10'))).body.sales === 0 && (await bal('2026-03-10', '1010')) === 0, 'tout revient (ventes et banque du 10 mars à 0)');
    assert((await c.post('/api/compta/entries/' + r1.body.id + '/cancel', { activityId: A })).status === 409, 'double annulation refusée');
    assert((await post(bd({ sales: 20000, cash: 22995, card: 0 }))).status === 200, 'après annulation, un nouveau bilan à la même date est accepté');

    // 6. Mois verrouillé
    assert((await c.put('/api/compta/months/2026-01/lock', { activityId: A, locked: true })).status === 200, 'janvier verrouillé');
    const lk = await post(bd({ date: '2026-01-15' }));
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille', 'mois verrouillé : refusé');

    // 7. Validations
    const bad = [[{ sales: 0 }, 'ventes 0'], [{ sales: -5 }, 'ventes négatives'], [{ sales: 10.5 }, 'ventes décimales'], [{ sales: '100' }, 'ventes texte'], [{ sales: 1000000001 }, 'ventes > plafond'],
      [{ cash: -1 }, 'comptant négatif'], [{ card: 1.5 }, 'carte décimale'], [{ cash: 'x' }, 'comptant texte'], [{ cash: 0, card: 0 }, 'rien encaissé'], [{ cash: 1000000001 }, 'encaissé > plafond'],
      [{ date: '2026-02-30' }, 'date invalide'], [{ date: 'hier' }, 'date texte'], [{ taxMode: 'x' }, 'mode invalide'], [{ taxMode: undefined }, 'mode absent'], [{ date: '2026-05-01', sales: 1000, taxMode: 'detaxe', cash: 5000, card: 0 }, 'écart (excédent) > TTC']];
    for (const [b, w] of bad) { const r = await post(Object.assign(bd({ date: '2026-06-01' }), b)); assert(r.status === 400 && r.body.error, 'refusé : ' + w + ' (' + r.status + ')'); }
    assert((await post({ activityId: A, type: 'bdj', date: '2026-06-01', sales: 1000, taxMode: 'detaxe', cash: 1000, card: 0 })).status === 200, 'bilan minimal valide, détaxé');
    const exo = await post(bd({ date: '2026-06-02', sales: 1000, taxMode: 'exonere', cash: 0, card: 1000 }));
    assert(exo.status === 200 && exo.body.total === 1000 && !exo.body.lines.some((l) => l.account === '2200'), 'exonéré : aucune taxe');
    assert((await post(bd({ date: '2026-06-03', sales: 1000, taxMode: 'tps', cash: 1050, card: 0 }))).body.total === 1050, 'TPS seulement : 5 %');

    // 8. Ancien type « enc » inchangé
    const enc = await post({ activityId: A, type: 'enc', date: '2026-03-20', card: 3000, cash: 2000 });
    assert(enc.status === 200 && enc.body.type === 'enc' && enc.body.label === 'Encaissements du jour' && enc.body.total === 5000 && enc.body.lines.length === 3 && sumAcc(enc.body, '1030', 'credit') === 5000, "type 'enc' : même écriture qu'avant");

    // 9. Isolation et accès
    assert((await post(bd({ activityId: o.activityId }), o.c)).status === 200, 'autre compte : son propre bilan à la même date');
    assert((await post(bd({ activityId: A, date: '2026-07-01' }), o.c)).status === 403, "activité d'un autre compte : 403");
    assert((await post(bd({ activityId: n.activityId }), n.c)).status === 403, 'Comptabilité éteinte : 403');
    assert((await client(s.base).post('/api/compta/entries', bd({}))).status === 401, 'sans session : 401');
    assert((await o.c.get('/api/compta/results?activityId=' + o.activityId + '&from=2026-03-01&to=2026-03-31')).body.sales === 100000, "les ventes d'un compte ne se mélangent pas à celles d'un autre");
    await c.post('/api/compta/access', { activityId: A, viewer: 'testbdj4' });
    const vr = await post(bd({ date: '2026-08-01' }), vw.c);
    assert(vr.status === 403 && vr.body.code === 'compta_lecture_seule', 'invité en lecture seule : 403 compta_lecture_seule');

    // 10. Exports
    const ex = (await c.get('/api/compta/export?activityId=' + A + '&format=csv' + rg)).text, jx = (await c.get('/api/compta/export?activityId=' + A + '&format=journal' + rg)).text;
    assert(ex.includes('Bilan de fin de journée') && ex.includes('1149,75'), 'export Saisies : libellé et montant TTC');
    assert(jx.includes('Bilan de fin de journée') && jx.includes('1030'), 'export Journal : le bilan figure');
    assert((await c.get('/api/compta/export?activityId=' + A + '&format=pdf' + rg)).text.includes('Bilan de fin de journée'), 'export PDF (page imprimable) : le bilan figure');

    // 11. Rapprochement bancaire : le mouvement carte est un candidat
    const imp = await c.post('/api/compta/bank/import', { activityId: A, csv: 'Date,Description,Montant\n2026-03-12,DEPOT CARTE,740.00\n' });
    assert(imp.status < 300, 'relevé importé');
    const ln = (await c.get('/api/compta/bank/lines?activityId=' + A + '&status=nouvelle')).body;
    assert(ln.length === 1 && ln[0].candidates.length === 1 && ln[0].candidates[0].id === man.body.id && ln[0].candidates[0].amount === 74000, 'rapprochement : le mouvement carte du bilan est candidat');

    // 12. Sorties sans bilan identiques
    const o2 = await newUser(s.base, 'bdj5'); await o2.c.put('/api/activities/' + o2.activityId, { userId: o2.id, comptaOn: true });
    const sm = (await o2.c.get('/api/compta/summary?activityId=' + o2.activityId + '&x=1' + rg)).body;
    assert(sm.sales === 0 && sm.expenses === 0 && sm.entries === 0 && sm.taxesDue === 0, 'activité sans bilan : chiffres à zéro, inchangés');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
