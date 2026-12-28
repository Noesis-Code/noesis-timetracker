// Test fonctionnel HTTP : Comptabilité T13, clôture d'exercice et dossier de fin d'année. Année civile 2024 (exercice) et 2025 (suivant) sur un jeu complet (soldes de départ, ventes, achat taxé payé, charge, bilan de journée,
// écriture manuelle, factures et note de crédit, versements, justificatifs) : écriture « clo » équilibrée, produits et charges de l'année à zéro, 3200 = résultat net (bénéfice ET perte), résultats / résumé / taxes / budget
// IDENTIQUES avant et après (les écritures « clo » sont exclues des chiffres périodiques), bilan au 31 déc. équilibré et soldes d'ouverture de l'année suivante justes, mois verrouillés, ordre des clôtures et des
// réouvertures, réouverture par écriture inverse, double clôture, rien à clôturer, validation, isolation, invité en lecture seule, dossier HTML / CSV (échappement, mention comptable, justificatifs sans contenu), export du profil.
// Usage : node test/fonctionnel-compta-cloture.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
const pdf = (txt) => Buffer.from('%PDF-1.4\n% ' + txt + '\ntrailer<<>>\n%%EOF\n');
const durl = (buf) => 'data:application/pdf;base64,' + buf.toString('base64');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'clo1'), o = await newUser(s.base, 'clo2'), n = await newUser(s.base, 'clo3'), vw = await newUser(s.base, 'clo4'), cc = await newUser(s.base, 'clo5');
    const c = u.c, A = u.activityId, B = o.activityId;
    for (const x of [u, o, vw, cc]) await x.c.put('/api/activities/' + x.activityId, { userId: x.id, comptaOn: true });
    await n.c.put('/api/activities/' + n.activityId, { userId: n.id, comptaOn: false });
    const bd = (b) => Object.assign({ activityId: A }, b);
    const q = (p, aid) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + (aid || A);
    const get = async (p, who, aid) => (await (who || c).get(q(p, aid))).body;
    const manual = (cl, aid, date, label, lines) => cl.post('/api/compta/manual-entries', { activityId: aid, date, label, lines });
    const close = (y, cl, aid) => (cl || c).post('/api/compta/closing', { activityId: aid || A, year: y });
    const reopen = (id, cl, aid) => (cl || c).post('/api/compta/closing/' + id + '/reopen', { activityId: aid || A });
    const state = async (cl, aid) => (await get('closing', cl, aid)).years;
    const yrng = (y) => 'from=' + y + '-01-01&to=' + y + '-12-31';
    const bs = (d, cl, aid) => get('balance-sheet?date=' + d, cl, aid);
    const line = (sec, acc) => (sec.lines.find((l) => l.account === acc) || { amount: 0 }).amount;
    const resCum = (b) => line(b.capitaux, '');
    const allEntries = async (aid, cl) => (await get('journal?from=2023-01-01&to=2027-12-31', cl, aid)).entries;
    const snap = async (y, cl, aid) => ({ res: await get('results?' + yrng(y), cl, aid), sum: await get('summary?' + yrng(y) + '&compare=1', cl, aid), tax: await get('tax-report?' + yrng(y), cl, aid),
      bud: await get('budget?month=' + y + '-03', cl, aid), bva: await get('budget-vs-actual?' + yrng(y), cl, aid), tre: await get('treasury', cl, aid), be: await get('breakeven', cl, aid),
      ex: (await (cl || c).get(q('export/page?pages=resultats,home,taxes,budget&format=csv&' + yrng(y), aid))).text, sai: (await (cl || c).get(q('export?format=csv&' + yrng(y), aid))).text });

    // ----- Gardes -----
    assert((await client(s.base).get('/api/compta/closing?activityId=' + A)).status === 401, 'sans session : 401');
    assert((await n.c.get('/api/compta/closing?activityId=' + n.activityId)).status === 403 && (await n.c.post('/api/compta/closing', { activityId: n.activityId, year: 2024 })).status === 403 && (await n.c.get('/api/compta/year-end?year=2024&activityId=' + n.activityId)).status === 403, 'Comptabilité éteinte : 403 partout');
    assert((await o.c.get('/api/compta/closing?activityId=' + A)).status === 403 && (await o.c.post('/api/compta/closing', { activityId: A, year: 2024 })).status === 403, "activité d'un autre compte : 403");
    assert((await c.get('/api/compta/closing')).status === 400, 'activityId absent : 400');
    assert((await state()).length === 0, 'aucune année au départ');

    // ----- Jeu de données : 2024 (bénéfice) et 2025 (perte) -----
    assert((await c.post('/api/compta/opening-balances', bd({ date: '2024-01-01', lines: [{ account: '1010', amount: 100000 }, { account: '2100', amount: 30000 }] }))).status < 300, 'soldes de départ 2024');
    assert((await manual(c, A, '2024-02-10', 'Vente comptoir', [{ account: '1010', debit: 50000 }, { account: '4000', credit: 50000 }])).status < 300, 'vente manuelle');
    const ach = await c.post('/api/compta/entries', bd({ type: 'ach', date: '2024-03-05', supplier: 'Fournisseur Un', category: '6400', amount: 10000, taxMode: 'tpstvq', tpsNo: '123', tvqNo: '456', paid: false }));
    assert(ach.status < 300 && (await c.post('/api/compta/entries/' + ach.body.id + '/pay', { activityId: A, date: '2024-04-01' })).status < 300, 'achat taxé payé');
    assert((await c.post('/api/compta/entries', bd({ type: 'chg', date: '2024-05-01', supplier: 'Proprio', category: '6100', amount: 20000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: true }))).status < 300, 'charge payée');
    assert((await c.post('/api/compta/entries', bd({ type: 'bdj', date: '2024-06-10', sales: 30000, taxMode: 'tpstvq', cash: 20000, card: 14000 }))).status < 300, 'bilan de journée');
    const cl = (await c.post('/api/compta/clients', bd({ name: '<script>alert(1)</script> Client', address: '', email: '', taxNo: '' }))).body;
    const inv = async (date) => { const d = (await c.post('/api/compta/factures', bd({ clientId: cl.id, date, dueDate: '2024-12-30', taxMode: 'tpstvq', notes: '', lines: [{ description: 'Conception', qty: 2, unit: 50000 }] }))).body; return (await c.post('/api/compta/factures/' + d.id + '/emettre', bd({}))).body; };
    const i1 = await inv('2024-07-01'), i2 = await inv('2024-09-01');
    assert((await c.post('/api/compta/factures/' + i1.id + '/payer', bd({ date: '2024-07-20' }))).status < 300, 'facture 1 payée');
    assert((await c.post('/api/compta/factures/' + i2.id + '/notes-credit', bd({ date: '2024-09-15', all: true }))).status < 300, 'note de crédit sur la facture 2');
    for (const [form, amount] of [['salaire', 20000], ['dividende', 5000]]) assert((await c.post('/api/compta/versements', bd({ date: '2024-10-01', form, amount }))).status < 300, 'versement ' + form);
    assert((await manual(c, A, '2024-11-01', '=SUM(A1)', [{ account: '6200', debit: 3000 }, { account: '1020', credit: 3000 }])).status < 300, 'écriture manuelle au libellé piégé');
    const SECRET = 'CONTENU-SECRET-DU-PDF';
    const rc = await c.post('/api/compta/entries/' + ach.body.id + '/receipts', bd({ dataUrl: durl(pdf(SECRET)), fileName: '=evil.pdf', mimeType: 'application/pdf' }));
    assert(rc.status === 200 && rc.body.receipts.length === 1, 'justificatif joint à l’achat');
    const rid = rc.body.receipts[0].id;
    // 2025 : une vente de 10 $ et une charge de 80 $ avant toute clôture (perte nette -7000) ; elles ne doivent pas bouger à la clôture de 2024.
    assert((await manual(c, A, '2025-03-01', 'Vente 2025', [{ account: '1010', debit: 1000 }, { account: '4000', credit: 1000 }])).status < 300 && (await c.post('/api/compta/entries', bd({ type: 'chg', date: '2025-02-01', supplier: 'Proprio', category: '6100', amount: 8000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: true }))).status < 300, 'écritures 2025 (perte)');
    // Activité B (autre compte) : soldes de départ seulement en 2024 (aucun produit ni charge), puis un bénéfice en 2025.
    assert((await o.c.post('/api/compta/opening-balances', { activityId: B, date: '2024-01-01', lines: [{ account: '1010', amount: 5000 }] })).status < 300 && (await manual(o.c, B, '2025-04-01', 'Vente B', [{ account: '1010', debit: 7000 }, { account: '4000', credit: 7000 }])).status < 300, 'activité B');

    // ----- Plan comptable : 3200 -----
    const plan = (await get('accounts')).accounts.find((a) => a.number === '3200');
    assert(plan && plan.name === 'Bénéfices non répartis' && plan.protected === true && plan.custom === false, '3200 « Bénéfices non répartis » est au plan par défaut, protégé');
    assert((await c.patch('/api/compta/accounts/3200', bd({ hidden: true }))).status === 403, '3200 : masquer refusé (403)');

    // ----- État avant clôture + validations -----
    const st0 = await state();
    assert(st0.length === 2 && st0[0].year === 2024 && st0[0].status === 'ouverte' && st0[0].closable === true && st0[1].year === 2025 && st0[1].closable === false && st0[0].entries > 0, 'état : 2024 clôturable, 2025 pas encore (ordre)');
    const R24 = (await get('results?' + yrng(2024))).result, R25 = (await get('results?' + yrng(2025))).result;
    assert(R24 > 0 && R25 === -7000 && st0[0].result === R24 && st0[1].result === R25, 'bénéfice 2024 et perte 2025 (-70,00 $)');
    for (const y of [undefined, null, 'abc', 1999, 2101, 2024.5, '2024', [2024], { $ne: 1 }, '']) assert((await close(y)).status === 400, 'année invalide refusée : ' + JSON.stringify(y));
    assert((await close(2099)).status === 409 && (await close(2099)).body.code === 'annee_en_cours', 'année future : refusée (409 annee_en_cours)');
    assert((await close(Number(require('../server/lib/compta').today().slice(0, 4)))).body.code === 'annee_en_cours', 'année en cours : refusée (un mois ne se verrouille qu’une fois terminé)');
    assert((await close(2023)).status === 409 && (await close(2023)).body.code === 'rien_a_cloturer', 'année sans produits ni charges : rien_a_cloturer');
    const c2 = await close(2025);
    assert(c2.status === 409 && c2.body.code === 'annee_precedente_ouverte', 'clôturer 2025 avant 2024 : refusé (annee_precedente_ouverte)');
    assert((await c.post('/api/compta/closing', { year: 2024 })).status === 400, 'activityId absent : 400');

    // ----- Instantanés avant clôture -----
    const before = await snap(2024), before25 = await snap(2025), bs24 = await bs('2024-12-31'), bsB = await snap(2025, o.c, B);
    assert(bs24.equilibre === 0 && resCum(bs24) === R24 && line(bs24.capitaux, '3200') === 0, 'bilan 2024 avant clôture : équilibré, résultat cumulé = bénéfice, 3200 vide');
    const jBefore = (await allEntries(A)).length;

    // ----- Clôture de 2024 -----
    const k1 = await close(2024);
    assert(k1.status === 200 && k1.body.year === 2024 && k1.body.status === 'cloturee' && k1.body.result === R24 && k1.body.id > 0, 'clôture 2024 : OK, résultat reporté');
    const ents = await allEntries(A), clo = ents.filter((e) => e.type === 'clo');
    assert(ents.length === jBefore + 1 && clo.length === 1 && clo[0].date === '2024-12-31' && clo[0].source === 'cloture' && clo[0].id === k1.body.entryId, 'une seule écriture de clôture, datée du 31 décembre');
    const cd = clo[0].lines.reduce((a, l) => a + l.debit, 0), cr = clo[0].lines.reduce((a, l) => a + l.credit, 0);
    assert(cd === cr && cd > 0 && clo[0].lines.every((l) => Number.isInteger(l.debit) && Number.isInteger(l.credit) && (l.debit > 0) !== (l.credit > 0)), 'écriture de clôture équilibrée en cents entiers, une ligne par compte non nul');
    const l3200 = clo[0].lines.find((l) => l.account === '3200');
    assert(l3200 && l3200.credit === R24 && l3200.debit === 0 && !clo[0].lines.some((l) => !['3200'].includes(l.account) && !/^[456]/.test(l.account)), '3200 crédité du bénéfice exact, aucune autre ligne que des 4/5/6');
    const net456 = {}; ents.filter((e) => e.date >= '2024-01-01' && e.date <= '2024-12-31').forEach((e) => e.lines.forEach((l) => { if (/^[456]/.test(l.account)) net456[l.account] = (net456[l.account] || 0) + l.debit - l.credit; }));
    assert(Object.keys(net456).length > 0 && Object.values(net456).every((v) => v === 0), 'grand livre : produits et charges de 2024 à zéro après la clôture (' + Object.keys(net456).join(',') + ')');
    const after = await snap(2024);
    for (const k of Object.keys(before)) assert(same(before[k], after[k]), 'chiffre périodique 2024 inchangé par la clôture : ' + k);
    assert(!after.sai.includes('Clôture'), 'l’export « Saisies » ne liste pas l’écriture de clôture');
    assert((await c.get(q('export?format=csv&' + yrng(2024)))).text.length > 0 && (await c.get(q('export?format=journal&' + yrng(2024)))).text.includes('Clôture de l’exercice 2024'), 'l’export Journal contient l’écriture de clôture');
    const after25 = await snap(2025);
    for (const k of Object.keys(before25)) if (k !== 'tre' && k !== 'be') assert(same(before25[k], after25[k]), 'chiffre 2025 non affecté par la clôture de 2024 : ' + k);
    assert(same(before.tre, after.tre) && same(before.be, after.be), 'trésorerie et seuil de rentabilité inchangés');
    const bs24b = await bs('2024-12-31'), bs25a = await bs('2025-01-01');
    assert(bs24b.equilibre === 0 && bs25a.equilibre === 0, 'bilans au 31 déc. 2024 et au 1er janv. 2025 : équilibre = 0');
    assert(resCum(bs24b) === 0 && line(bs24b.capitaux, '3200') === R24 && bs24b.capitaux.total === bs24.capitaux.total && bs24b.actif.total === bs24.actif.total && same(bs24b.passif, bs24.passif) && same(bs24b.actif, bs24.actif), 'bilan 31 déc. : 3200 porte le résultat, résultat cumulé = 0, capitaux et actif identiques à avant');
    const mk = (b) => b.actif.lines.concat(b.passif.lines, b.capitaux.lines).map((l) => l.account + ':' + l.amount).join('|');
    assert(mk(bs24b) === mk(bs25a) && same(bs24b.actif, bs25a.actif) && same(bs24b.passif, bs25a.passif), 'soldes d’ouverture 2025 = bilan au 31 déc. 2024 (tous les comptes de bilan)');
    assert(!bs25a.capitaux.lines.some((l) => /^[456]/.test(l.account)) && (await get('results?from=2025-01-01&to=2025-01-31')).result === 0, '4xxx / 5xxx / 6xxx repartent à zéro en 2025');
    assert(bs24b.capitaux.lines.some((l) => l.account === '3000') && bs24b.passif.lines.some((l) => l.account === '2200') && line(bs24b.passif, '2200') === line(bs24.passif, '2200') && line(bs24b.actif, '1300') === line(bs24.actif, '1300'), 'comptes de taxes et capital non touchés par la clôture');
    const mid = await bs('2024-06-30'); assert(resCum(mid) !== 0 && line(mid.capitaux, '3200') === 0, 'bilan en cours d’année (30 juin) : la clôture du 31 déc. n’y paraît pas');
    for (let m = 1; m <= 12; m++) assert((await get('journal?month=2024-' + String(m).padStart(2, '0'))).lock.locked === true, 'mois 2024-' + m + ' verrouillé');
    assert((await get('journal?month=2025-01')).lock.locked === false, 'janvier 2025 non verrouillé');
    const late = await c.post('/api/compta/entries', bd({ type: 'enc', date: '2024-05-05', card: 100, cash: 0 }));
    assert(late.status === 409 && late.body.code === 'mois_verrouille', 'écriture dans l’année close refusée');
    assert((await c.post('/api/compta/entries', bd({ type: 'enc', date: '2025-05-05', card: 100, cash: 0 }))).status < 300, 'une écriture en 2025 reste possible');
    const cx = await c.post('/api/compta/entries/' + clo[0].id + '/cancel', bd({}));
    assert(cx.status === 409 && cx.body.code === 'ecriture_cloture', 'l’écriture de clôture ne s’annule pas à la main');
    const dbl = await close(2024);
    assert(dbl.status === 409 && dbl.body.code === 'deja_cloturee', 'double clôture refusée');
    const stA = await state();
    assert(stA[0].status === 'cloturee' && stA[0].closingId === k1.body.id && stA[0].reopenable === true && stA[1].closable === true && stA[1].status === 'ouverte', 'état après clôture : 2024 close (réouvrable), 2025 clôturable');

    // ----- Clôture de 2025 (perte) : pas de double report -----
    await c.post('/api/compta/entries', bd({ type: 'enc', date: '2025-05-06', card: 1, cash: 0 })); // sans effet sur le résultat
    const b25 = await snap(2025);
    const R25b = (await get('results?' + yrng(2025))).result, k2 = await close(2025);
    assert(k2.status === 200 && k2.body.result === R25b && R25b === -7000, 'clôture 2025 : perte de 70,00 $');
    const clo2 = (await allEntries(A)).filter((e) => e.type === 'clo' && e.source === 'cloture' && e.date === '2025-12-31')[0], l2 = clo2.lines.find((l) => l.account === '3200');
    assert(l2.debit === 7000 && l2.credit === 0 && clo2.lines.reduce((a, l) => a + l.debit, 0) === clo2.lines.reduce((a, l) => a + l.credit, 0), '3200 débité de la perte exacte (2025 seulement : le résultat de 2024 n’est pas repris)');
    const bs25 = await bs('2025-12-31');
    assert(bs25.equilibre === 0 && line(bs25.capitaux, '3200') === R24 - 7000 && resCum(bs25) === 0, 'bilan 31 déc. 2025 : 3200 = bénéfice 2024 − perte 2025, équilibré');
    const after25b = await snap(2025);
    for (const k of ['res', 'sum', 'tax', 'bud', 'bva', 'ex']) assert(same(b25[k], after25b[k]), 'chiffre 2025 inchangé par sa propre clôture : ' + k);
    // Réouverture : ordre inverse
    const ro1 = await reopen(k1.body.id);
    assert(ro1.status === 409 && ro1.body.code === 'annee_posterieure_close', 'rouvrir 2024 avec 2025 close : refusé');
    assert((await reopen(999999)).status === 404 && (await o.c.post('/api/compta/closing/' + k2.body.id + '/reopen', { activityId: B })).status === 404 && (await c.post('/api/compta/closing/abc/reopen', bd({}))).status === 400, 'réouverture : id inconnu 404, autre compte 404, id invalide 400');
    const r2 = await reopen(k2.body.id);
    assert(r2.status === 200 && r2.body.status === 'rouverte' && r2.body.reopenedAt, 'rouvrir 2025 : accepté');
    const e2 = (await allEntries(A)).filter((e) => e.type === 'clo' && e.date === '2025-12-31');
    assert(e2.length === 2 && e2.some((e) => e.source === 'annulation' && e.linkId === clo2.id) && e2.find((e) => e.id === clo2.id).cancelled === true, 'réouverture : écriture inverse (journal immuable), l’originale est marquée annulée');
    const inv2 = e2.find((e) => e.source === 'annulation');
    assert(inv2.lines.every((l) => { const o2 = clo2.lines.find((x) => x.account === l.account); return o2 && o2.debit === l.credit && o2.credit === l.debit; }), 'l’inverse échange exactement débits et crédits');
    for (let m = 1; m <= 12; m++) assert((await get('journal?month=2025-' + String(m).padStart(2, '0'))).lock.locked === false, 'mois 2025-' + m + ' déverrouillé');
    const bs25r = await bs('2025-12-31');
    assert(bs25r.equilibre === 0 && line(bs25r.capitaux, '3200') === R24 && resCum(bs25r) === -7000, '3200 revient au report de 2024, résultat cumulé = perte 2025');
    const after25c = await snap(2025);
    for (const k of ['res', 'sum', 'tax', 'bud', 'bva', 'ex']) assert(same(b25[k], after25c[k]), 'chiffre 2025 inchangé après réouverture : ' + k);
    assert((await reopen(k2.body.id)).status === 409 && (await reopen(k2.body.id)).body.code === 'deja_rouverte', 'double réouverture refusée');
    assert((await c.post('/api/compta/entries', bd({ type: 'enc', date: '2025-05-07', card: 100, cash: 0 }))).status < 300, '2025 rouverte : écriture permise');
    const ro2 = await reopen(k1.body.id);
    assert(ro2.status === 200 && same(await bs('2024-12-31'), bs24), 'rouvrir 2024 : le bilan au 31 déc. redevient exactement celui d’avant la clôture');
    const re24 = await snap(2024);
    for (const k of ['res', 'sum', 'tax', 'bud', 'bva', 'ex', 'sai']) assert(same(re24[k], before[k]), 'chiffre 2024 identique à celui d’avant la première clôture : ' + k);
    const k3 = await close(2024);
    assert(k3.status === 200 && k3.body.id !== k1.body.id && line((await bs('2024-12-31')).capitaux, '3200') === R24, 'nouvelle clôture après réouverture : possible');
    const stB = await state();
    assert(stB[0].status === 'cloturee' && stB[0].closingId === k3.body.id && stB[1].status === 'ouverte', 'état final : 2024 close, 2025 ouverte');

    // ----- Dossier de fin d'année -----
    const ye = await c.get(q('year-end?year=2024'));
    const h = ye.text, csp = ye.headers.get('content-security-policy') || '';
    assert(ye.status === 200 && /text\/html/.test(ye.headers.get('content-type')) && /default-src 'none'/.test(csp) && /no-store/.test(ye.headers.get('cache-control')), 'dossier : page HTML, CSP default-src none, no-store');
    for (const t of ['Dossier de fin d’année 2024', 'Journal de l’année 2024', 'Résultats de l’année 2024', 'Bilan au 2024-12-31', 'Rapport TPS/TVQ de l’année 2024', 'Soldes d’ouverture de l’année 2025', 'Index des justificatifs de l’année 2024', 'Traitement à valider par un comptable.', 'Exercice clôturé le', 'Clôture de l’exercice 2024', '3200', 'Bénéfices non répartis']) assert(h.includes(t), 'dossier : contient « ' + t + ' »');
    assert(!h.includes('<script') && h.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'dossier : nom de client échappé, aucun script');
    assert(h.includes('href="/api/compta/receipts/' + rid + '?activityId=' + A + '"') && h.includes('=evil.pdf') && !h.includes(SECRET) && !h.includes('data:application/pdf'), 'index des justificatifs : lien de lecture individuel, aucun contenu de fichier');
    const dl = await c.get('/api/compta/receipts/' + rid + '?activityId=' + A);
    assert(dl.status === 200 && dl.text.includes(SECRET), 'le lien de l’index lit bien le justificatif');
    const open25 = (await c.get(q('year-end?year=2025'))).text;
    assert(open25.includes('Exercice non clôturé') && open25.includes('Traitement à valider par un comptable.') && open25.includes('Index des justificatifs de l’année 2025') && /Aucune ligne/.test(open25), 'année non clôturée : dossier produit, marqué « Exercice non clôturé »');
    const yc = await c.get(q('year-end?year=2024&format=csv'));
    assert(yc.status === 200 && /text\/csv/.test(yc.headers.get('content-type')) && /attachment/.test(yc.headers.get('content-disposition')) && yc.text.charCodeAt(0) === 0xFEFF, 'CSV : fichier CSV avec BOM');
    for (const t of ['Journal de l’année 2024', 'Résultats de l’année 2024', 'Bilan au 2024-12-31', 'Rapport TPS/TVQ de l’année 2024', 'Soldes d’ouverture de l’année 2025', 'Index des justificatifs de l’année 2024', 'Traitement à valider par un comptable.']) assert(yc.text.includes(t), 'CSV : section « ' + t + ' »');
    assert(yc.text.includes("'=SUM(A1)") && yc.text.includes("'=evil.pdf") && !yc.text.includes(';=SUM') && !yc.text.includes(SECRET), 'CSV : formules neutralisées, aucun contenu de fichier');
    for (const b of ['year=abc', 'year=1999', 'year=2101', 'year=', 'year=20245', 'year=2024&format=xml', 'year=2024&format=pdf']) assert((await c.get(q('year-end?' + b))).status === 400, 'dossier : paramètre invalide refusé (' + b + ')');
    assert((await c.get('/api/compta/year-end?year=2024')).status === 400, 'dossier : activityId absent 400');
    assert((await o.c.get(q('year-end?year=2024'))).status === 403, 'dossier : autre compte 403');
    const hb = (await o.c.get('/api/compta/year-end?year=2025&activityId=' + B)).text;
    assert(!hb.includes('Vente comptoir') && !hb.includes('Fournisseur Un') && hb.includes('Vente B'), 'dossier d’une autre activité : aucune donnée croisée');

    // ----- Isolation, activité sans clôture identique, invité -----
    assert(same(await snap(2025, o.c, B), bsB), 'activité B (sans clôture) : sorties identiques avant et après les clôtures de A');
    assert((await state(o.c, B)).length === 2 && (await state(o.c, B))[0].status === 'ouverte', 'B : aucune clôture visible de A');
    const cb = await close(2024, o.c, B);
    assert(cb.status === 409 && cb.body.code === 'rien_a_cloturer', 'B : 2024 sans produit ni charge = rien à clôturer');
    const stBB = await state(o.c, B);
    assert(stBB[0].year === 2024 && stBB[0].closable === false && stBB[1].closable === true, 'B : une année sans produit ni charge ne bloque pas la suivante');
    const kb = await close(2025, o.c, B);
    assert(kb.status === 200 && kb.body.result === 7000, 'B : 2025 clôturée sans que 2024 (bilan seul) soit clôturée');
    assert((await bs('2025-12-31', o.c, B)).equilibre === 0 && line((await bs('2025-12-31', o.c, B)).capitaux, '3200') === 7000, 'B : bilan équilibré, 3200 = 70,00 $');
    // Invité T07
    assert((await c.post('/api/compta/access', bd({ viewer: 'Testclo4' }))).status === 201, 'invité ajouté');
    const V = vw.c;
    assert((await V.get(q('closing'))).status === 200 && (await V.get(q('year-end?year=2024'))).status === 200 && (await V.get(q('year-end?year=2024&format=csv'))).status === 200, 'invité : état et dossier (HTML, CSV) autorisés');
    assert((await V.post('/api/compta/closing', bd({ year: 2025 }))).status === 403 && (await V.post('/api/compta/closing/' + k3.body.id + '/reopen', bd({}))).status === 403, 'invité : clôturer et rouvrir = 403');
    assert((await state()).find((y) => y.year === 2025).status === 'ouverte', 'l’essai de l’invité n’a rien clôturé');
    // Concurrence : deux clôtures simultanées de la même année
    assert((await manual(cc.c, cc.activityId, '2024-02-02', 'Vente', [{ account: '1010', debit: 900 }, { account: '4000', credit: 900 }])).status < 300, 'activité de concurrence');
    const race = await Promise.all([close(2024, cc.c, cc.activityId), close(2024, cc.c, cc.activityId), close(2024, cc.c, cc.activityId)]);
    assert(race.filter((r) => r.status === 200).length === 1 && race.filter((r) => r.status === 409).length === 2, 'trois clôtures simultanées : une seule passe');
    assert((await allEntries(cc.activityId, cc.c)).filter((e) => e.type === 'clo').length === 1 && (await bs('2024-12-31', cc.c, cc.activityId)).equilibre === 0, 'une seule écriture de clôture, bilan équilibré');
    // Export du profil (Loi 25)
    await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' }); await o.c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const ex = (await c.get('/api/profile/export')).body.compta, exo = (await o.c.get('/api/profile/export')).body.compta;
    assert(Array.isArray(ex.closings) && ex.closings.length === 3 && ex.closings.every((x) => x.activityId === A && x.year > 2000 && x.status) && exo.closings.length === 1 && exo.closings[0].activityId === B, 'export du profil : clôtures de ce compte seulement');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
