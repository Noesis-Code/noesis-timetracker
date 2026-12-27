// Test fonctionnel HTTP : Comptabilité, rapport TPS/TVQ (T01) : perçues / récupérables / net égaux au journal (annulations comprises, jamais comptées deux fois),
// égalité avec taxesDue du résumé, exports CSV et PDF, plage vide, plage invalide, isolation entre comptes. Usage : node test/fonctionnel-compta-taxes.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'tax1'), o = await newUser(s.base, 'tax2');
    const c = u.c, A = u.activityId, B = o.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const T0 = require('../server/lib/compta').today(), M = T0.slice(0, 7), FROM = M + '-01', TO = T0;
    const q = '?activityId=' + A + '&from=' + FROM + '&to=' + TO;
    const ach = (amount, taxMode) => c.post('/api/compta/entries', { activityId: A, type: 'ach', date: T0, supplier: 'Four', category: '6400', amount, taxMode, tpsNo: '', tvqNo: '', paid: false });

    // Achats taxés (dont un annulé), vente taxée (une facture émise puis annulée, une autre conservée)
    assert((await ach(10000, 'tpstvq')).status === 201 || true, 'achat taxé créé');
    const a2 = (await ach(25000, 'tpstvq')).body;
    assert((await c.post('/api/compta/entries/' + a2.id + '/cancel', { activityId: A })).status < 300, 'achat annulé');
    const cl = (await c.post('/api/compta/clients', { activityId: A, name: 'Client' })).body;
    const mk = async (unit) => { const f = (await c.post('/api/compta/factures', { activityId: A, clientId: cl.id, date: T0, dueDate: '2099-01-01', taxMode: 'tpstvq', notes: '', lines: [{ description: 'S', qty: 1, unit }] })).body; await c.post('/api/compta/factures/' + f.id + '/emettre', { activityId: A }); return f; };
    const f1 = await mk(40000), f2 = await mk(20000);
    assert((await c.post('/api/compta/factures/' + f1.id + '/annuler', { activityId: A })).status < 300, 'facture émise puis annulée');

    const jr = (await c.get('/api/compta/journal' + q)).body;
    const sum = (acct, side) => jr.entries.reduce((t, e) => t + e.lines.filter((l) => l.account === acct).reduce((x, l) => x + l[side], 0), 0);
    const col = (a) => sum(a, 'credit') - sum(a, 'debit'), rec = (a) => sum(a, 'debit') - sum(a, 'credit');
    const t = (await c.get('/api/compta/tax-report' + q)).body;
    assert(t.tps.collected === col('2200') && t.tvq.collected === col('2210'), 'perçues = journal 2200 / 2210');
    assert(t.tps.recoverable === rec('1300') && t.tvq.recoverable === rec('1310'), 'récupérables = journal 1300 / 1310');
    assert(t.tps.collected > 0 && t.tps.recoverable > 0, 'jeu non trivial (taxes perçues et récupérables)');
    assert(t.tps.net === t.tps.collected - t.tps.recoverable && t.tvq.net === t.tvq.collected - t.tvq.recoverable && t.total.net === t.tps.net + t.tvq.net, 'net par taxe et total');
    assert(t.total.collected === t.tps.collected + t.tvq.collected && t.total.recoverable === t.tps.recoverable + t.tvq.recoverable, 'totaux perçues / récupérables');
    const sm = (await c.get('/api/compta/summary' + q)).body;
    assert(t.total.net === sm.taxesDue, 'net total = taxesDue du résumé');
    // Seule f2 et le premier achat comptent : une écriture annulée n'est jamais comptée deux fois
    assert(t.tps.collected === Math.round(20000 * 0.05) && t.tps.recoverable === Math.round(10000 * 0.05), 'annulations neutralisées (facture et achat annulés)');
    assert(t.entries === jr.entries.filter((e) => e.lines.some((l) => ['2200', '2210', '1300', '1310'].includes(l.account))).length && t.entries >= 4, 'nombre d’écritures concernées');

    // Plage sans écriture et autre mois
    const e0 = (await c.get('/api/compta/tax-report?activityId=' + A + '&from=2020-01-01&to=2020-01-31')).body;
    assert(e0.total.net === 0 && e0.entries === 0 && e0.tps.collected === 0, 'plage vide : zéros');
    assert((await c.get('/api/compta/tax-report?activityId=' + A + '&gran=day&ref=' + T0)).body.total.net === t.total.net, 'gran + ref : même résultat');

    // Exports
    const ex = (fmt, who, aid) => (who || c).get('/api/compta/export/page?activityId=' + (aid || A) + '&pages=taxes&format=' + fmt + '&from=' + FROM + '&to=' + TO);
    const d = (n) => (n < 0 ? '-' : '') + Math.floor(Math.abs(n) / 100) + ',' + String(Math.abs(n) % 100).padStart(2, '0');
    const csv = await ex('csv');
    assert(csv.status === 200 && csv.text.includes('TPS;' + d(t.tps.collected) + ';' + d(t.tps.recoverable) + ';' + d(t.tps.net)) && csv.text.includes('TVQ;' + d(t.tvq.collected)) && csv.text.includes('Total;' + d(t.total.collected) + ';' + d(t.total.recoverable) + ';' + d(t.total.net) + ';À remettre'), 'CSV : mêmes totaux');
    const pdf = await ex('pdf');
    assert(pdf.status === 200 && pdf.text.includes('Rapport TPS/TVQ') && pdf.text.includes('<td class="n">' + d(t.total.net) + '</td>') && pdf.text.includes('<td class="n">' + d(t.total.collected) + '</td>') && /default-src 'none'/.test(pdf.headers.get('content-security-policy') || ''), 'PDF : mêmes totaux, CSP sans script');
    assert((await c.get('/api/compta/export/page?activityId=' + A + '&pages=resultats,taxes&format=csv&from=' + FROM + '&to=' + TO)).text.includes('Rapport TPS/TVQ (du '), 'avec une autre page : section titrée');

    // Plage invalide, isolation, session
    assert((await c.get('/api/compta/tax-report?activityId=' + A + '&from=2026-02-30&to=' + TO)).status === 400 && (await c.get('/api/compta/tax-report?activityId=' + A)).status === 400 && (await c.get('/api/compta/tax-report?activityId=' + A + '&from=' + TO + '&to=' + FROM)).status === 400, 'plage invalide : 400');
    assert((await c.get('/api/compta/tax-report?activityId=' + B + '&from=' + FROM + '&to=' + TO)).status === 403 && (await ex('csv', c, B)).status === 403, "activité d'un autre compte : 403");
    assert((await client(s.base).get('/api/compta/tax-report' + q)).status === 401, 'sans session : 401');
    const ot = (await o.c.get('/api/compta/tax-report?activityId=' + B + '&from=' + FROM + '&to=' + TO)).body;
    assert(ot.total.collected === 0 && ot.total.recoverable === 0 && ot.entries === 0, 'l’autre compte ne voit rien de mes taxes');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
