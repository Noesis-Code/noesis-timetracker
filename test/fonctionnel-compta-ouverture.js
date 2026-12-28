// Test fonctionnel HTTP : Comptabilité, soldes de départ (T04) : écriture d'ouverture équilibrée avec 3000 Capital calculé (crédit, recalculé avec des passifs, débit si négatif),
// marque « Soldes de départ » au journal, Résultats / résumé / taxes / budget IDENTIQUES avant et après, refus (résultat, 3000, taxes, compte inconnu / masqué, doublon, montants, lignes, champ inconnu,
// date, mois verrouillé), second envoi 409, annulation par écriture inverse puis nouvelle ouverture, isolation, 403, exports, export du profil.
// Usage : node test/fonctionnel-compta-ouverture.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'ouv1'), o = await newUser(s.base, 'ouv2'), n = await newUser(s.base, 'ouv3');
    const c = u.c, A = u.activityId, B = o.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const T0 = require('../server/lib/compta').today(), M = T0.slice(0, 7), FROM = M + '-01', TO = T0;
    const q = (aid) => '?activityId=' + (aid || A) + '&from=' + FROM + '&to=' + TO;
    const op = (b, who, aid) => (who || c).post('/api/compta/opening-balances', Object.assign({ activityId: aid || A }, b));
    const get = async (p) => (await c.get(p)).body;
    const D0 = '2024-01-10'; // bien avant la période affichée : ne doit pas non plus changer l'historique du budget
    const L = (...ls) => ({ date: D0, lines: ls.map(([account, amount]) => ({ account, amount })) });
    const snap = async () => JSON.stringify([await get('/api/compta/results' + q()), await get('/api/compta/summary' + q() + '&compare=1'), await get('/api/compta/tax-report' + q()), await get('/api/compta/budget?activityId=' + A + '&month=' + M),
      await get('/api/compta/summary?activityId=' + A + '&gran=year&ref=' + T0)]);

    // Données de départ : vente, charge taxée, budget
    assert((await c.post('/api/compta/entries', { activityId: A, type: 'chg', date: T0, supplier: 'Papeterie', category: '6100', amount: 10000, taxMode: 'tpstvq', tpsNo: '123', tvqNo: '456', paid: false })).status < 300, 'charge de départ');
    assert((await c.post('/api/compta/manual-entries', { activityId: A, date: T0, label: 'Vente', lines: [{ account: '1010', debit: 50000, credit: 0 }, { account: '4000', debit: 0, credit: 50000 }] })).status < 300, 'vente de départ');
    await c.put('/api/compta/budget', { activityId: A, month: M, lines: [{ account: '6100', cents: 7000 }] });
    let before = await snap();
    assert((await get('/api/compta/opening-balances?activityId=' + A)) === null, 'aucune ouverture : GET renvoie null');

    // Refus (rien n'est écrit)
    const nJ = async () => (await get('/api/compta/journal' + q())).entries.length, n0 = await nJ();
    const cases = [
      ['compte de produit 4000', L(['4000', 100])], ['compte de charge 6100', L(['6100', 100])], ['compte de coût 5000', L(['5000', 100])],
      ['Capital 3000', L(['3000', 100])], ['TPS à recouvrer 1300', L(['1300', 100])], ['TVQ à recouvrer 1310', L(['1310', 100])], ['TPS à remettre 2200', L(['2200', 100])], ['TVQ à remettre 2210', L(['2210', 100])],
      ['compte inconnu', L(['1999', 100])], ['compte non texte', L([1010, 100])], ['doublon de compte', L(['1010', 100], ['1010', 200])],
      ['montant nul', L(['1010', 0])], ['montant négatif (solde anormal)', L(['1010', -100])], ['montant décimal', L(['1010', 10.5])], ['montant texte', L(['1010', '100'])], ['montant trop grand', L(['1010', 1000000001])],
      ['aucune ligne', { date: D0, lines: [] }], ['lignes absentes', { date: D0 }], ['champ inconnu', Object.assign(L(['1010', 100]), { capital: 100 })],
      ['champ inconnu sur une ligne', { date: D0, lines: [{ account: '1010', amount: 100, debit: 100 }] }], ['date invalide', Object.assign(L(['1010', 100]), { date: '2026-02-30' })], ['date absente', { lines: [{ account: '1010', amount: 100 }] }],
    ];
    for (const [name, b] of cases) assert((await op(b)).status === 400, 'refusé (400) : ' + name);
    assert((await op(L(['4000', 1]))).body.code === 'compte_resultat' && (await op(L(['1300', 1]))).body.error === 'Les soldes de taxes se saisissent par écriture manuelle datée dans la période.', 'messages clairs (résultat, taxes)');
    const many = Array.from({ length: 51 }, (_, i) => ['1010', i + 1]);
    assert((await op(L(...many))).status === 400, 'refusé : 51 lignes');
    assert(await nJ() === n0, 'aucun refus n’a écrit au journal');

    // Compte masqué refusé ; compte personnalisé accepté
    assert((await c.post('/api/compta/accounts', { activityId: A, number: '1600', name: 'Équipement' })).status < 300 && (await c.post('/api/compta/accounts', { activityId: A, number: '6150', name: 'Bureau' })).status < 300, 'comptes 1500 et 6150 ajoutés');
    assert((await c.post('/api/compta/accounts', { activityId: A, number: '2400', name: 'Prêt' })).status < 300 && (await c.patch('/api/compta/accounts/2400', { activityId: A, hidden: true })).status < 300, 'compte 2400 masqué');
    assert((await op(L(['2400', 100]))).status === 400, 'compte masqué refusé');

    before = await snap(); // le plan (comptes ajoutés) fait partie du budget affiché : nouvelle référence

    // Mois verrouillé
    assert((await c.put('/api/compta/months/2020-01/lock', { activityId: A, locked: true })).status < 300, 'mois verrouillé');
    const lk = await op({ date: '2020-01-15', lines: [{ account: '1010', amount: 100 }] });
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille', 'mois verrouillé : refusé (409)');
    assert((await get('/api/compta/opening-balances?activityId=' + A)) === null && await snap() === before, 'aucun refus n’a rien écrit ni changé les sorties');

    // Ouverture 1 : actif seul -> Capital au crédit
    const o1 = await op(L(['1010', 100000], ['1020', 5000], ['1600', 250000]));
    assert(o1.status < 300 && o1.body.type === 'ouv' && o1.body.source === 'saisie' && o1.body.label === 'Soldes de départ' && o1.body.date === D0 && !o1.body.cancelled, 'ouverture acceptée');
    const sum = (e, k) => e.lines.reduce((a, l) => a + l[k], 0), capL = (e) => e.lines.filter((l) => l.account === '3000');
    assert(o1.body.lines.length === 4 && sum(o1.body, 'debit') === 355000 && sum(o1.body, 'credit') === 355000 && capL(o1.body).length === 1 && capL(o1.body)[0].credit === 355000 && capL(o1.body)[0].name === 'Capital', 'équilibrée : actifs au débit, Capital au crédit (3 550 $)');
    assert(o1.body.lines.find((l) => l.account === '1600').name === 'Équipement', 'compte personnalisé accepté');
    const g1 = await get('/api/compta/opening-balances?activityId=' + A);
    assert(g1 && g1.id === o1.body.id && g1.date === D0 && g1.lines.length === 4, 'GET renvoie l’ouverture active');
    const jr = await get('/api/compta/journal?activityId=' + A + '&from=' + D0 + '&to=' + D0);
    assert(jr.entries.some((e) => e.id === o1.body.id && e.type === 'ouv' && e.label === 'Soldes de départ'), 'apparaît au journal avec la marque');
    // Résultats, budget, taxes, résumé : identiques
    assert(await snap() === before, 'Résultats, résumé (avec comparaison, année), taxes et budget identiques avant et après l’ouverture');
    assert((await get('/api/compta/summary' + q())).entries === JSON.parse(before)[1].entries, 'le nombre de saisies ne compte pas l’ouverture');

    // Second envoi refusé
    const dup = await op(L(['1010', 1]));
    assert(dup.status === 409 && dup.body.code === 'ouverture_existe', 'second envoi : 409');
    assert((await get('/api/compta/opening-balances?activityId=' + A)).id === o1.body.id, 'l’ouverture active est inchangée');

    // Annulation par écriture inverse, journal immuable
    const cx = await c.post('/api/compta/entries/' + o1.body.id + '/cancel', { activityId: A });
    assert(cx.status < 300 && cx.body.cancelled && cx.body.rev && cx.body.rev.entryId, 'annulation acceptée');
    const j2 = (await get('/api/compta/journal?activityId=' + A + '&from=' + D0 + '&to=' + D0)).entries, orig = j2.find((e) => e.id === o1.body.id), inv = j2.find((e) => e.id === cx.body.rev.entryId);
    assert(JSON.stringify(orig.lines) === JSON.stringify(o1.body.lines) && inv && inv.source === 'annulation' && inv.lines.length === 4 && inv.lines.find((l) => l.account === '3000').debit === 355000, 'journal immuable : original inchangé, inverse avec débits et crédits échangés');
    assert((await get('/api/compta/opening-balances?activityId=' + A)) === null && await snap() === before, 'plus d’ouverture active ; sorties toujours identiques');

    // Nouvelle ouverture acceptée : passifs -> Capital recalculé ; 1100 / 2100 permis ; 3100 au débit
    const o2 = await op({ date: D0, lines: [['1010', 100000], ['1100', 30000], ['2100', 20000], ['2300', 10000], ['3100', 5000], ['3500', 1000]].map(([account, amount]) => ({ account, amount })) });
    assert(o2.status < 300, 'nouvelle ouverture après annulation');
    // actif 130 000 + prélèvements 6 000 (débit) = 136 000 ; passif 30 000 -> Capital crédit 106 000
    assert(sum(o2.body, 'debit') === sum(o2.body, 'credit') && capL(o2.body)[0].credit === 106000 && o2.body.lines.find((l) => l.account === '3100').debit === 5000 && o2.body.lines.find((l) => l.account === '2100').credit === 20000, 'Capital recalculé avec passifs ; 3100 et 3500 au débit (solde normal)');
    assert((await get('/api/compta/achats?activityId=' + A)).length === 0 && o2.body.linkId == null && await snap() === before, '1100 / 2100 sans lien avec factures ni achats ; sorties identiques');
    await c.post('/api/compta/entries/' + o2.body.id + '/cancel', { activityId: A });

    // Capital négatif -> débit ; passif seul
    const o3 = await op({ date: D0, lines: [{ account: '2100', amount: 40000 }, { account: '1020', amount: 10000 }] });
    assert(o3.status < 300 && capL(o3.body)[0].debit === 30000 && capL(o3.body)[0].credit === 0 && sum(o3.body, 'debit') === sum(o3.body, 'credit'), 'Capital négatif : ligne 3000 au débit');
    await c.post('/api/compta/entries/' + o3.body.id + '/cancel', { activityId: A });
    // Équilibre naturel : aucune ligne 3000
    const o4 = await op({ date: D0, lines: [{ account: '1010', amount: 7000 }, { account: '2100', amount: 7000 }] });
    assert(o4.status < 300 && capL(o4.body).length === 0 && o4.body.lines.length === 2, 'actifs = passifs : pas de ligne 3000');
    // Ouverture dont la date est dans la période affichée : les chiffres de la période restent les mêmes
    await c.post('/api/compta/entries/' + o4.body.id + '/cancel', { activityId: A });
    const o5 = await op({ date: T0, lines: [{ account: '1010', amount: 123456 }, { account: '2100', amount: 1000 }] });
    assert(o5.status < 300 && await snap() === before, 'ouverture datée dans la période : résultats, résumé, taxes et budget identiques');
    const exm = (await c.get('/api/compta/export/page' + q() + '&pages=journal&format=csv')).text;
    assert(exm.includes('Soldes de départ') && exm.includes('Capital'), 'export CSV du journal contient l’ouverture');
    const ex2 = (await c.get('/api/compta/export/page' + q() + '&pages=saisies,journal&format=csv')).text, ex3 = (await c.get('/api/compta/export/page' + q() + '&pages=journal,resultats&format=pdf')).text;
    assert(ex2.includes('Soldes de départ;Soldes de départ') && ex3.includes('Soldes de départ'), 'exports multi-pages (CSV saisies + journal, PDF) contiennent l’ouverture');
    assert((await c.get('/api/compta/export' + q() + '&format=journal')).text.includes('Soldes de départ'), 'export du journal existant');

    // Isolation, 403, sessions
    assert((await op({ date: D0, lines: [{ account: '1010', amount: 5 }] }, o.c, B)).status < 300, 'l’autre compte a sa propre ouverture (activité distincte)');
    assert((await get('/api/compta/opening-balances?activityId=' + A)).id === o5.body.id && (await o.c.get('/api/compta/opening-balances?activityId=' + B)).body.id !== o5.body.id, 'chaque activité voit la sienne');
    assert((await op({ date: D0, lines: [{ account: '1010', amount: 5 }] }, c, B)).status === 403 && (await c.get('/api/compta/opening-balances?activityId=' + B)).status === 403, 'activité d’un autre compte : 403');
    await n.c.put('/api/activities/' + n.activityId, { userId: n.id, comptaOn: false });
    const off = await op({ date: D0, lines: [{ account: '1010', amount: 5 }] }, n.c, n.activityId);
    assert(off.status === 403 && off.body.code === 'compta_off' && (await n.c.get('/api/compta/opening-balances?activityId=' + n.activityId)).status === 403, 'comptabilité éteinte : 403 compta_off');
    assert((await client(s.base).post('/api/compta/opening-balances', { activityId: A, date: D0, lines: [{ account: '1010', amount: 5 }] })).status === 401, 'sans session : 401');
    assert((await c.post('/api/compta/opening-balances', { date: D0, lines: [] })).status === 400, 'sans activité : 400');

    // Export du profil
    await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const pe = (await c.get('/api/profile/export')).body;
    assert(pe && pe.compta && pe.compta.entries.some((e) => e.type === 'ouv' && e.label === 'Soldes de départ') && pe.compta.entries.filter((e) => e.type === 'ouv' && e.source === 'saisie').length === 5 && pe.compta.lines.length > 0, 'export du profil : ouverture incluse (5 ouvertures du compte, aucune de l’autre compte)');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
