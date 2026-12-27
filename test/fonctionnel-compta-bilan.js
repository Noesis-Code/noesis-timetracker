// Test fonctionnel HTTP : Comptabilité, bilan comptable (T05) : GET /api/compta/balance-sheet : actif = passif + capitaux propres (équilibre exactement 0) à plusieurs dates, sur un jeu complet
// (soldes de départ, ventes et achats taxés, achat à payer puis payé, facture émise / payée / annulée, écritures manuelles, versements 3100 / 3500 / 2300 / salaire), résultat cumulé = résumé depuis le début,
// compte masqué à solde visible, solde anormal conservé, date antérieure à tout = zéro, date future, 400, annulation neutralisée, isolation, 403, 401, export CSV / PDF de la page « bilan ».
// Usage : node test/fonctionnel-compta-bilan.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'bil1'), o = await newUser(s.base, 'bil2'), n = await newUser(s.base, 'bil3');
    const c = u.c, A = u.activityId, B = o.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const bs = async (date, who, aid) => (await (who || c).get('/api/compta/balance-sheet?activityId=' + (aid || A) + (date ? '&date=' + date : ''))).body;
    const bd = (b) => Object.assign({ activityId: A }, b);
    const manual = (date, label, lines) => c.post('/api/compta/manual-entries', bd({ date, label, lines }));
    const amountOf = (sec, acc) => { const l = sec.lines.find((x) => x.account === acc); return l ? l.amount : null; };
    const result = (d) => { const l = d.capitaux.lines.find((x) => x.name === 'Résultat cumulé'); return l ? l.amount : 0; };

    // Avant tout : gardes
    assert((await client(s.base).get('/api/compta/balance-sheet?activityId=' + A)).status === 401, 'sans session : 401');
    await n.c.put('/api/activities/' + n.activityId, { userId: n.id, comptaOn: false });
    assert((await n.c.get('/api/compta/balance-sheet?activityId=' + n.activityId)).status === 403, 'Comptabilité éteinte : 403');
    assert((await o.c.get('/api/compta/balance-sheet?activityId=' + A)).status === 403, "activité d'un autre compte : 403");
    assert((await c.get('/api/compta/balance-sheet')).status === 400, 'activityId absent : 400');
    for (const d of ['abc', '2026-02-30', '2026-13-01', '1999-12-31', '2101-01-01', '', '20260101']) assert((await c.get('/api/compta/balance-sheet?activityId=' + A + '&date=' + d)).status === 400, 'date invalide : 400 (' + d + ')');
    const empty = await bs('2026-03-31');
    assert(empty.actif.lines.length === 0 && empty.passif.lines.length === 0 && empty.capitaux.lines.length === 0 && empty.actif.total === 0 && empty.equilibre === 0, 'journal vide : tout à zéro, aucune ligne vide');
    assert((await bs()).date === require('../server/lib/compta').today(), 'sans date : aujourd’hui');

    // Jeu de données
    const ou = await c.post('/api/compta/opening-balances', bd({ date: '2025-12-31', lines: [{ account: '1010', amount: 100000 }, { account: '1200', amount: 20000 }, { account: '2100', amount: 30000 }] }));
    assert(ou.status < 300, 'soldes de départ');
    const chg = await c.post('/api/compta/entries', bd({ type: 'chg', date: '2026-01-10', supplier: 'Papeterie', category: '6100', amount: 10000, taxMode: 'tpstvq', tpsNo: '123', tvqNo: '456', paid: false }));
    assert(chg.status < 300 && chg.body.total === 11498, 'charge taxée (113,98 + ...) 114,98 $');
    assert((await manual('2026-01-15', 'Vente', [{ account: '1010', debit: 50000 }, { account: '4000', credit: 50000 }])).status < 300, 'vente manuelle');
    const ach = await c.post('/api/compta/entries', bd({ type: 'ach', date: '2026-01-20', supplier: 'Annulé inc', category: '6400', amount: 5000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false }));
    assert(ach.status < 300, 'achat à annuler');
    const mid = await bs('2026-01-31');
    assert(mid.equilibre === 0 && amountOf(mid.actif, '1300') === 500 && amountOf(mid.passif, '2100') === 30000 + 11498 + 5000, 'janvier : achat à payer au passif, équilibré');
    assert((await c.post('/api/compta/entries/' + ach.body.id + '/cancel', { activityId: A })).status < 300, 'achat annulé');
    assert((await c.post('/api/compta/entries/' + chg.body.id + '/pay', { activityId: A, date: '2026-02-05' })).status < 300, 'charge payée le 5 février');
    assert((await c.post('/api/compta/accounts', bd({ number: '2400', name: 'Prêt' }))).status < 300 && (await c.post('/api/compta/accounts', bd({ number: '1600', name: '=SUM(1)&"x"' }))).status < 300, 'comptes 2400 et 1600 ajoutés');
    assert((await manual('2026-02-10', 'Prêt reçu', [{ account: '1010', debit: 40000 }, { account: '2400', credit: 40000 }])).status < 300, 'prêt reçu');
    assert((await c.patch('/api/compta/accounts/2400', bd({ hidden: true }))).status < 300, 'compte 2400 masqué (solde non nul)');
    const cl = (await c.post('/api/compta/clients', bd({ name: 'Client Un', address: '', email: '', taxNo: '' }))).body;
    const inv = (date) => c.post('/api/compta/factures', bd({ clientId: cl.id, date, dueDate: '2026-04-30', taxMode: 'tpstvq', notes: '', lines: [{ description: 'Conception', qty: 2, unit: 5000 }, { description: 'Hébergement', qty: 1.5, unit: 3333 }] }));
    const i1 = (await inv('2026-02-01')).body, i2 = (await inv('2026-03-01')).body;
    assert((await c.post('/api/compta/factures/' + i1.id + '/emettre', bd({}))).status < 300 && (await c.post('/api/compta/factures/' + i2.id + '/emettre', bd({}))).status < 300, 'deux factures émises');
    const fe = await bs('2026-02-15');
    assert(fe.equilibre === 0 && amountOf(fe.actif, '1100') === 17246 && amountOf(fe.passif, '2200') === 750 && amountOf(fe.passif, '2210') === 1496, 'facture émise : clients 1100 et taxes au passif');
    assert((await c.post('/api/compta/factures/' + i1.id + '/payer', bd({ date: '2026-02-20' }))).status < 300, 'facture 1 payée le 20 février');
    const an = await bs('2026-03-15');
    assert((await c.post('/api/compta/factures/' + i2.id + '/annuler', bd({}))).status < 300, 'facture 2 annulée');
    assert((await manual('2026-03-05', 'Énergie en caisse', [{ account: '6200', debit: 3000 }, { account: '1020', credit: 3000 }])).status < 300, 'écriture manuelle (caisse créditrice : solde anormal)');
    for (const [form, amount] of [['salaire', 20000], ['dividende', 5000], ['avance', 3000], ['retrait', 1000]]) assert((await c.post('/api/compta/versements', bd({ date: '2026-03-10', form, amount }))).status < 300, 'versement ' + form);
    assert((await manual('2026-03-12', 'Placement', [{ account: '1600', debit: 100 }, { account: '1010', credit: 100 }])).status < 300, 'compte au nom piégé');

    // Valeurs exactes au 31 mars 2026
    const f = await bs('2026-03-31');
    assert(f.equilibre === 0 && f.actif.total === 185246 && f.passif.total === 69246 && f.capitaux.total === 116000, 'mars : actif 1 852,46 $ = passif 692,46 $ + capitaux 1 160,00 $, équilibre exactement 0');
    assert(amountOf(f.actif, '1010') === 166648 && amountOf(f.actif, '1600') === 100 && amountOf(f.actif, '1200') === 20000 && amountOf(f.actif, '1300') === 500 && amountOf(f.actif, '1310') === 998, 'actif : banque, placement, stocks, taxes à recouvrer');
    assert(amountOf(f.actif, '1020') === -3000, 'solde anormal (caisse créditrice) affiché avec son signe');
    assert(amountOf(f.actif, '1100') === null && amountOf(f.actif, '1030') === null && f.actif.lines.every((l) => l.amount !== 0), 'comptes à zéro (clients, facture 2 annulée) : aucune ligne vide');
    assert(amountOf(f.passif, '2100') === 30000 && amountOf(f.passif, '2200') === 750 && amountOf(f.passif, '2210') === 1496 && amountOf(f.passif, '2300') === -3000, 'passif : fournisseurs (achat annulé neutralisé), taxes à remettre, avance remboursée en négatif');
    assert(amountOf(f.passif, '2400') === 40000 && f.passif.lines.find((l) => l.account === '2400').name === 'Prêt', 'compte masqué à solde non nul : visible');
    assert(amountOf(f.capitaux, '3000') === 90000 && amountOf(f.capitaux, '3100') === -1000 && amountOf(f.capitaux, '3500') === -5000 && result(f) === 32000, 'capitaux : capital, prélèvements et dividendes en déduction, résultat cumulé 320,00 $');
    assert(f.capitaux.lines[f.capitaux.lines.length - 1].account === '' && f.capitaux.lines[f.capitaux.lines.length - 1].name === 'Résultat cumulé', 'le résultat cumulé est la dernière ligne des capitaux');
    assert(an.equilibre === 0 && amountOf(an.actif, '1100') === 17246, 'avant l’annulation de la facture 2 : 1100 = facture 2 seule (la 1 est payée)');

    // Plusieurs dates : équilibre, résultat cumulé = résumé depuis le début (2020), soldes d'ouverture inclus
    const sum = async (d) => (await c.get('/api/compta/summary?activityId=' + A + '&from=2020-01-01&to=' + d)).body;
    for (const d of ['2025-12-30', '2025-12-31', '2026-01-09', '2026-01-10', '2026-01-31', '2026-02-05', '2026-02-10', '2026-02-20', '2026-03-05', '2026-03-10', '2026-03-31', '2029-12-31']) {
      const x = await bs(d), sm = await sum(d);
      assert(x.equilibre === 0 && x.actif.total === x.passif.total + x.capitaux.total && x.date === d, 'équilibre exactement 0 au ' + d);
      assert(result(x) === sm.result, 'résultat cumulé = ventes − charges du résumé depuis le début au ' + d + ' (' + sm.result + ')');
    }
    const o1 = await bs('2025-12-31');
    assert(o1.actif.total === 120000 && amountOf(o1.capitaux, '3000') === 90000 && result(o1) === 0 && !o1.capitaux.lines.some((l) => l.name === 'Résultat cumulé'), 'soldes d’ouverture seuls : capital 900,00 $, aucun résultat, pas de ligne vide');
    const z = await bs('2025-12-30');
    assert(z.actif.lines.length === 0 && z.passif.lines.length === 0 && z.capitaux.lines.length === 0 && z.actif.total === 0 && z.equilibre === 0, 'date antérieure à toute écriture : tout à zéro');
    const fu = await bs('2099-06-01');
    assert(fu.date === '2099-06-01' && fu.actif.total === f.actif.total && fu.equilibre === 0, 'date future acceptée : mêmes soldes (journal daté jusque-là)');
    const jan = await bs('2026-01-15');
    assert(amountOf(jan.passif, '2100') === 41498 && result(jan) === 50000 - 10000 && jan.equilibre === 0, 'à une date de janvier : seuls les mouvements ≤ date (charge 100 $ et vente, pas l’achat du 20)');

    // Annulation neutralisée : l'achat annulé n'apparaît nulle part
    assert(!JSON.stringify(f).includes('6400') && amountOf(f.passif, '2100') === 30000, 'achat annulé : neutralisé par son écriture inverse, jamais compté deux fois');

    // Isolation : l'autre compte ne voit rien de A
    const ob = await bs('2026-03-31', o.c, B);
    assert(ob.actif.total === 0 && ob.actif.lines.length === 0 && ob.equilibre === 0, 'isolation : l’autre compte a un bilan vide');

    // Exports : même fonction, date = fin de la plage
    const ex = (pages, fmt, to, from) => c.get('/api/compta/export/page?activityId=' + A + '&pages=' + pages + '&format=' + fmt + '&from=' + (from || '2026-03-01') + '&to=' + (to || '2026-03-31'));
    const csv = await ex('bilan', 'csv');
    assert(csv.status === 200, 'export CSV : 200');
    assert(csv.text.includes('Section;Compte;Nom du compte;Montant') && csv.text.includes('Actif;;Total de l’actif;1852,46') && csv.text.includes('Passif;;Total du passif;692,46') && csv.text.includes('Capitaux propres;;Total des capitaux propres;1160,00'), 'CSV : mêmes totaux que l’écran');
    assert(csv.text.includes('Capitaux propres;;Résultat cumulé;320,00') && csv.text.includes('Actif;1020;Caisse;-30,00') && csv.text.includes('Contrôle;;Actif − (Passif + Capitaux propres);0,00') && csv.text.includes('Passif;2400;Prêt;400,00'), 'CSV : résultat cumulé, solde anormal négatif, contrôle à 0, compte masqué');
    assert(csv.text.includes("'=SUM(1)&") && !/;=SUM/.test(csv.text), 'CSV : formule neutralisée');
    const csv2 = await ex('bilan', 'csv', '2025-12-31', '2025-12-01');
    assert(csv2.text.includes('Total de l’actif;1200,00') && csv2.text.includes('Contrôle;;Actif − (Passif + Capitaux propres);0,00'), 'CSV : la date est la fin de la plage');
    const pdf = await ex('bilan', 'pdf');
    assert(pdf.status === 200 && pdf.text.includes('Bilan comptable (au 2026-03-31)') && pdf.text.includes('1852,46') && !pdf.text.includes('<script') && pdf.text.includes('=SUM(1)&amp;') && !pdf.text.includes('&"x"'), 'PDF : titre, total, HTML échappé');
    const multi = await ex('resultats,bilan', 'csv');
    assert(multi.text.includes('Résultats (du 2026-03-01 au 2026-03-31)') && multi.text.includes('Bilan comptable (au 2026-03-31)') && multi.text.indexOf('Résultats (') < multi.text.indexOf('Bilan comptable'), 'plusieurs pages : section « Bilan comptable » incluse');
    assert((await o.c.get('/api/compta/export/page?activityId=' + A + '&pages=bilan&format=csv&from=2026-03-01&to=2026-03-31')).status === 403, 'export du bilan d’un autre compte : 403');
    assert((await ex('bilan,bilan', 'csv')).status === 400 && (await ex('bilans', 'csv')).status === 400, 'pages invalides : 400');
    const ob2 = await (await o.c.get('/api/compta/export/page?activityId=' + B + '&pages=bilan&format=csv&from=2026-03-01&to=2026-03-31')).text;
    assert(!ob2.includes('Prêt') && ob2.includes('Total de l’actif;0,00'), 'export isolé : aucune donnée de l’autre compte');

    // Sorties existantes inchangées
    assert((await c.get('/api/compta/results?activityId=' + A + '&from=2026-03-01&to=2026-03-31')).body.result === -23000, 'Résultats : inchangés (ventes 0, charges 3 000 + 20 000)');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
