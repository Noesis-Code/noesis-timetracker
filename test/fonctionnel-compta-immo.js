// Test fonctionnel HTTP : Comptabilité T16, immobilisations et amortissement linéaire. Achat d'un bien de 12 000 $ + taxes en catégorie 1500, registre, amortissement linéaire en entiers (coût 12 000 $, résiduel 1 000 $, 36 mois :
// 30 555 c par mois, dernier mois = solde restant, total amorti exact ; cas d'arrondi 10 000,01 $ sur 7 mois), écritures D 6900 / C 1590 datées du dernier jour du mois, idempotence, mois futur / verrouillé refusés, annulation d'une
// dotation (mois redevenu passable), sortie d'un bien, PATCH / DELETE, bilan T05 (1500, 1590 négatif, valeur nette, équilibre), résultats, clôture T13, budget, exports, invité, isolation, validation, export du profil, concurrence, migration.
// Usage : node test/fonctionnel-compta-immo.js
const { spawnSync } = require('child_process');
const path = require('path');
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'imm1'), o = await newUser(s.base, 'imm2'), n = await newUser(s.base, 'imm3'), vw = await newUser(s.base, 'imm4'), cc = await newUser(s.base, 'imm5'), rd = await newUser(s.base, 'imm6');
    const c = u.c, A = u.activityId, B = o.activityId, C = cc.activityId, R = rd.activityId;
    for (const x of [u, o, vw, cc, rd]) await x.c.put('/api/activities/' + x.activityId, { userId: x.id, comptaOn: true });
    await n.c.put('/api/activities/' + n.activityId, { userId: n.id, comptaOn: false });
    const bd = (b, aid) => Object.assign({ activityId: aid || A }, b);
    const q = (p, aid) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + (aid || A);
    const get = async (p, who, aid) => (await (who || c).get(q(p, aid))).body;
    const reg = (cl, aid) => get('immobilisations', cl, aid);
    const addAsset = (cl, aid, b) => (cl || c).post('/api/compta/immobilisations', bd(b, aid));
    const amort = (month, cl, aid) => (cl || c).post('/api/compta/immobilisations/amortissement', bd({ month }, aid));
    const bs = (d, cl, aid) => get('balance-sheet?date=' + d, cl, aid);
    const line = (sec, acc) => (sec.lines.find((l) => l.account === acc) || { amount: 0 }).amount;
    const allEntries = async (aid, cl) => (await get('journal?from=2022-01-01&to=2027-12-31', cl, aid)).entries;
    const manualC = (date, label, lines) => cc.c.post('/api/compta/manual-entries', { activityId: C, date, label, lines });
    const rng = (a, b) => 'from=' + a + '&to=' + b;

    // ----- Gardes -----
    assert((await client(s.base).get('/api/compta/immobilisations?activityId=' + A)).status === 401, 'sans session : 401');
    assert((await n.c.get('/api/compta/immobilisations?activityId=' + n.activityId)).status === 403 && (await n.c.post('/api/compta/immobilisations', { activityId: n.activityId, name: 'x', acquiredOn: '2024-01-01', cost: 100, lifeMonths: 1 })).status === 403, 'Comptabilité éteinte : 403');
    assert((await o.c.get('/api/compta/immobilisations?activityId=' + A)).status === 403 && (await c.get('/api/compta/immobilisations')).status === 400, 'activité d’un autre compte : 403 ; activityId absent : 400');
    assert((await reg()).assets.length === 0 && (await reg()).nextMonth === null, 'registre vide au départ');

    // ----- Plan : nouveaux comptes -----
    const plan = (await get('accounts')).accounts, pa = (n2) => plan.find((a) => a.number === n2);
    assert(pa('1500').name === 'Immobilisations' && pa('1500').type === 'actif' && pa('1500').protected && pa('1590').name === 'Amortissement cumulé' && pa('1590').type === 'actif' && pa('1590').protected
      && pa('6900').name === 'Dotation à l’amortissement' && pa('6900').type === 'charge' && pa('6900').protected, '1500, 1590 et 6900 au plan par défaut, types déduits, protégés');
    assert((await get('accounts')).categories.ach.some((a) => a.number === '1500'), '1500 est une catégorie d’achat');
    assert((await c.patch('/api/compta/accounts/1590', bd({ hidden: true }))).status === 403, '1590 : masquer refusé');
    assert((await c.post('/api/compta/opening-balances', bd({ date: '2023-01-01', lines: [{ account: '1590', amount: 100 }] }))).status === 400, '1590 : pas de solde de départ (écriture manuelle)');

    // ----- Achat du bien : 12 000 $ + TPS/TVQ en catégorie 1500 -----
    const ach = await c.post('/api/compta/entries', bd({ type: 'ach', date: '2023-06-10', supplier: 'Garage Pro', category: '1500', amount: 1200000, taxMode: 'tpstvq', tpsNo: '123', tvqNo: '456', paid: false }));
    assert(ach.status < 300, 'achat en catégorie 1500 accepté');
    const al = ach.body.lines, sum = (acc, side) => al.filter((l) => l.account === acc).reduce((x, l) => x + l[side], 0);
    assert(sum('1500', 'debit') === 1200000 && sum('1300', 'debit') === 60000 && sum('1310', 'debit') === 119700 && sum('2100', 'credit') === 1379700, 'achat : D 1500 / 1300 / 1310, C 2100 (écriture existante)');

    // ----- Validation -----
    const ok = { name: 'Camion', acquiredOn: '2023-06-10', cost: 1200000, residual: 100000, lifeMonths: 36 };
    const bads = [{ name: '' }, { name: '<b>x</b>' }, { name: 'x'.repeat(81) }, { name: 'a\u0001b' }, { name: 5 }, { acquiredOn: '2024-02-30' }, { acquiredOn: '24-01-01' }, { acquiredOn: undefined }, { cost: 0 }, { cost: -5 }, { cost: 10.5 }, { cost: '100' }, { cost: 1000000001 }, { cost: undefined },
      { residual: 1200000 }, { residual: 1300000 }, { residual: -1 }, { residual: 1.5 }, { lifeMonths: 0 }, { lifeMonths: 601 }, { lifeMonths: 12.5 }, { lifeMonths: '12' }, { lifeMonths: undefined }, { lifeMonths: 36, cost: 1000, residual: 990 }, { extra: 1 }, { entryId: 'x' }, { entryId: 999999 }];
    for (const b of bads) { const r = await addAsset(null, A, Object.assign({}, ok, b)); assert(r.status === 400, 'validation : ' + JSON.stringify(b) + ' refusé (' + r.status + ')'); }
    assert((await reg()).assets.length === 0, 'aucun bien créé par les refus');

    // ----- Ajout, lien à l'achat -----
    const chg = await c.post('/api/compta/entries', bd({ type: 'ach', date: '2023-06-11', supplier: 'Papeterie', category: '6400', amount: 1000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false }));
    assert((await addAsset(null, A, Object.assign({}, ok, { entryId: chg.body.id }))).status === 400, 'lien vers un achat hors catégorie 1500 : refusé');
    assert((await addAsset(o.c, B, Object.assign({}, ok, { entryId: ach.body.id }))).status === 400, 'lien vers l’achat d’un autre compte : refusé');
    const a1 = await addAsset(null, A, Object.assign({}, ok, { entryId: ach.body.id }));
    assert(a1.status === 200 && a1.body.id > 0 && a1.body.name === 'Camion' && a1.body.cost === 1200000 && a1.body.net === 1200000 && a1.body.amortized === 0 && a1.body.entryId === ach.body.id && a1.body.status === 'actif' && a1.body.nextMonth === '2023-06', 'bien ajouté et lié à l’achat');
    assert((await addAsset(null, A, Object.assign({}, ok, { name: 'Autre', entryId: ach.body.id }))).status === 409, 'achat déjà lié : 409');
    const id1 = a1.body.id;
    let r0 = await reg();
    assert(r0.assets.length === 1 && r0.nextMonth === '2023-06' && r0.totals.cost === 1200000 && r0.totals.net === 1200000 && r0.assets[0].monthsLeft === 36, 'registre : bien, prochain mois 2023-06, 36 mois restants');
    assert('immobilisations' in await bs('2023-06-30'), 'bilan : valeur nette présente (1500 a un solde)');

    // ----- Amortissement : premier mois = mois d'acquisition -----
    assert((await amort('2023-05')).body.created === 0, 'avant l’acquisition : rien');
    assert((await amort('2099-01')).status === 400 && (await amort('2023-13')).status === 400 && (await amort(undefined)).status === 400 && (await amort('2023-6')).status === 400 && (await amort(202306)).status === 400, 'mois futur / invalide : 400');
    // mois verrouillé : tout ou rien
    assert((await c.put(q('months/2023-06/lock'), bd({ locked: true }))).status === 200, 'verrouiller 2023-06');
    const lk = await amort('2023-06');
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille' && (await allEntries(A)).filter((e) => e.type === 'amo').length === 0 && (await reg()).assets[0].amortized === 0, 'mois verrouillé : refusé, rien écrit');
    await c.put(q('months/2023-06/lock'), bd({ locked: false }));
    const p1 = await amort('2023-06');
    assert(p1.status === 200 && p1.body.created === 1 && p1.body.total === 30555 && p1.body.entries[0].amount === 30555, 'mois 2023-06 : une écriture de 30 555 c');
    const e1 = (await allEntries(A)).find((e) => e.id === p1.body.entries[0].entryId);
    assert(e1 && e1.type === 'amo' && e1.date === '2023-06-30' && e1.label === 'Amortissement : Camion (2023-06)' && e1.lines.length === 2
      && e1.lines.find((l) => l.account === '6900').debit === 30555 && e1.lines.find((l) => l.account === '1590').credit === 30555, 'écriture D 6900 / C 1590 équilibrée, datée du dernier jour du mois');
    assert((await amort('2023-06')).body.created === 0 && (await allEntries(A)).filter((e) => e.type === 'amo').length === 1, 'rejouer le même mois : aucune nouvelle écriture');
    // annulation : écriture inverse et mois redevenu passable
    const cx = await c.post('/api/compta/entries/' + p1.body.entries[0].entryId + '/cancel', { activityId: A });
    assert(cx.status === 200 && cx.body.cancelled === true, 'annulation de la dotation : écriture inverse');
    assert((await reg()).nextMonth === '2023-06' && (await reg()).assets[0].amortized === 0 && (await bs('2023-06-30')).actif.lines.filter((l) => l.account === '1590').length === 0, 'mois redevenu passable, solde 1590 neutralisé');
    const p1b = await amort('2023-06');
    assert(p1b.body.created === 1 && p1b.body.entries[0].entryId !== p1.body.entries[0].entryId, 'dotation passée de nouveau après annulation');
    // bilan en cours de route
    const b1 = await bs('2023-06-30');
    assert(line(b1.actif, '1500') === 1200000 && line(b1.actif, '1590') === -30555 && b1.immobilisations.cost === 1200000 && b1.immobilisations.amortCumul === 30555 && b1.immobilisations.net === 1169445 && b1.equilibre === 0, 'bilan 2023-06 : 1500, 1590 négatif, valeur nette 11 694,45 $, équilibre 0');
    const rs = await get('results?month=2023-06');
    assert(rs.opex.find((l) => l.account === '6900').amount === 30555 && rs.result === -30555 - 1000, 'résultats : la dotation figure dans les charges (6900), le résultat baisse de son montant');
    // PATCH / DELETE
    assert((await c.patch('/api/compta/immobilisations/' + id1, bd({ lifeMonths: 24 }))).body.code === 'amortissement_commence' && (await c.patch('/api/compta/immobilisations/' + id1, bd({ cost: 1 }))).status === 409, 'coût / durée refusés après dotation (409)');
    const rn = await c.patch('/api/compta/immobilisations/' + id1, bd({ name: 'Camion de livraison' }));
    assert(rn.status === 200 && rn.body.name === 'Camion de livraison', 'renommer : OK');
    assert((await c.patch('/api/compta/immobilisations/' + id1, bd({}))).status === 400 && (await c.patch('/api/compta/immobilisations/' + id1, bd({ name: '<i>' }))).status === 400 && (await c.patch('/api/compta/immobilisations/' + id1, bd({ x: 1 }))).status === 400, 'PATCH invalide : 400');
    const dl = await c.del('/api/compta/immobilisations/' + id1 + '?activityId=' + A);
    assert(dl.status === 409 && dl.body.code === 'suppression_interdite' && (await reg()).assets.length === 1, 'DELETE refusé : on sort un bien');
    // Les 35 autres mois, un par appel
    let total = 30555, last = 0;
    for (let i = 1; i < 36; i++) {
      const mo = Math.floor((2023 * 12 + 5 + i) / 12) + '-' + String(((5 + i) % 12) + 1).padStart(2, '0');
      const r = await amort(mo);
      if (r.status !== 200 || r.body.created !== 1) { assert(false, 'mois ' + mo + ' : ' + r.status + ' ' + JSON.stringify(r.body)); break; }
      total += r.body.total; last = r.body.total; if (i < 35) { if (r.body.total !== 30555) assert(false, 'mois ' + mo + ' : dotation ' + r.body.total); }
    }
    assert(last === 1100000 - 30555 * 35 && last === 30575 && total === 1100000, 'dernier mois = solde restant (30 575 c), total amorti = 1 100 000 c exactement');
    assert((await amort('2026-06')).body.created === 0 && (await amort('2026-12')).body.created === 0, 'après la fin de vie : rien');
    const rg = await reg();
    assert(rg.assets[0].amortized === 1100000 && rg.assets[0].net === 100000 && rg.assets[0].monthsLeft === 0 && rg.nextMonth === null && rg.totals.net === 100000, 'registre : amorti 11 000 $, valeur nette = résiduel');
    const b2 = await bs('2026-05-31'), tot = b2.actif.lines.reduce((x, l) => x + l.amount, 0);
    assert(line(b2.actif, '1500') === 1200000 && line(b2.actif, '1590') === -1100000 && b2.immobilisations.net === 100000 && b2.actif.total === tot && b2.equilibre === 0, 'bilan final : valeur nette 1 000 $, total de l’actif = somme des comptes (aucun double compte), équilibre 0');
    assert(b2.immobilisations.net === line(b2.actif, '1500') + line(b2.actif, '1590'), 'valeur nette = 1500 − 1590');
    const ex = await c.get(q('export/page?pages=bilan&format=csv&' + rng('2026-01-01', '2026-05-31')));
    assert(ex.status === 200 && ex.text.includes('Immobilisations nettes (valeur nette);1000,00') && ex.text.includes('1590;Amortissement cumulé;-11000,00') && ex.text.includes('Actif;;Total de l’actif;'), 'export bilan CSV : valeur nette');
    const exp = await c.get(q('export/page?pages=bilan&format=pdf&' + rng('2026-01-01', '2026-05-31')));
    assert(exp.status === 200 && exp.text.includes('Immobilisations nettes (valeur nette)'), 'export bilan PDF (page imprimable) : valeur nette');
    const bu = await get('budget?month=2024-03');
    assert(bu.categories && bu.categories.some((k) => k.account === '6900' && k.actual === 30555), 'budget : 6900 budgétable, réel visible');
    assert((await c.put('/api/compta/budget', bd({ month: '2024-03', lines: [{ account: '6900', cents: 40000 }] }))).status < 500 && (await get('budget?month=2024-03')).categories.find((k) => k.account === '6900').budget === 40000, 'budget : 6900 accepte un budget');

    // ----- Clôture T13 d'une année amortie -----
    const res24 = await get('results?' + rng('2024-01-01', '2024-12-31')), ob5 = await bs('2025-12-31');
    for (const y of [2023, 2024, 2025]) { const r = await c.post('/api/compta/closing', bd({ year: y })); assert(r.status === 200, 'clôture ' + y + ' : ' + r.status); }
    const ob6 = await bs('2025-12-31');
    assert(line(ob6.actif, '1500') === 1200000 && line(ob6.actif, '1590') === line(ob5.actif, '1590') && ob6.immobilisations.net === ob5.immobilisations.net && ob6.equilibre === 0, 'clôture : 1500 et 1590 reportés, bilan équilibré');
    assert(line(ob6.capitaux, '3200') === -30555 * 31 - 1000 && line(ob6.capitaux, '') === 0, 'clôture : 6900 soldé, 3200 = résultat (−9 482,05 $), résultat cumulé 0');
    assert(res24.opex.find((l) => l.account === '6900').amount === 366660 && JSON.stringify(await get('results?' + rng('2024-01-01', '2024-12-31'))) === JSON.stringify(res24), 'résultats 2024 inchangés par la clôture (6900 = 12 × 30 555 c)');

    // ----- Arrondi : 10 000,01 $ sur 7 mois ; sortie d'un bien ; concurrence (activité C) -----
    const gone = await addAsset(cc.c, C, { name: 'Ancien four', acquiredOn: '2025-01-10', cost: 120000, residual: 0, lifeMonths: 12 });
    const pgone = await cc.c.patch('/api/compta/immobilisations/' + gone.body.id, bd({ cost: 130000 }, C));
    assert(pgone.status === 200 && pgone.body.cost === 130000, 'coût modifiable tant qu’aucune dotation n’existe');
    const so = await cc.c.post('/api/compta/immobilisations/' + gone.body.id + '/sortir', { activityId: C });
    assert(so.status === 200 && so.body.status === 'sorti' && so.body.nextMonth === null && (await cc.c.post('/api/compta/immobilisations/' + gone.body.id + '/sortir', { activityId: C })).status === 409, 'sortir un bien : statut sorti, deuxième sortie 409');
    assert((await allEntries(C, cc.c)).length === 0, 'sortir n’écrit aucune écriture (cession : écriture manuelle)');
    const rb = await addAsset(cc.c, C, { name: 'Machine', acquiredOn: '2025-03-01', cost: 1000001, residual: 0, lifeMonths: 7 });
    // Un bien sans achat lié : son coût doit être au journal (soldes de départ ou écriture manuelle) pour que la valeur nette du bilan soit juste.
    assert((await manualC('2025-03-01', 'Coût de la machine', [{ account: '1500', debit: 1000001 }, { account: '3000', credit: 1000001 }])).status < 300, 'coût du bien sans achat : écriture manuelle D 1500 / C 3000');
    let sumRb = 0, parts = [];
    for (const mo of ['2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09']) { const r = await amort(mo, cc.c, C); sumRb += r.body.total; parts.push(r.body.total); assert(r.body.created === 1, 'arrondi ' + mo + ' : un seul bien actif amorti (le bien sorti est ignoré)'); }
    assert(parts.slice(0, 6).every((x) => x === 142857) && parts[6] === 142859 && sumRb === 1000001, 'arrondi : 6 × 142 857 c + dernier mois 142 859 c = 1 000 001 c exactement');
    assert((await bs('2025-09-30', cc.c, C)).equilibre === 0 && (await bs('2025-09-30', cc.c, C)).immobilisations.net === 0, 'bilan équilibré, valeur nette 0 après amortissement complet');
    // concurrence : deux passations simultanées du même mois
    const rc = await addAsset(rd.c, R, { name: 'Imprimante', acquiredOn: '2024-02-01', cost: 60000, residual: 0, lifeMonths: 6 });
    const race = await Promise.all([amort('2024-02', rd.c, R), amort('2024-02', rd.c, R), amort('2024-02', rd.c, R)]);
    assert(race.every((r) => r.status === 200) && race.reduce((x, r) => x + r.body.created, 0) === 1 && (await allEntries(R, rd.c)).filter((e) => e.type === 'amo').length === 1, 'trois passations simultanées : une seule écriture par bien');
    assert(rc.status === 200 && (await bs('2024-02-29', rd.c, R)).equilibre === 0, 'concurrence : bilan équilibré');

    // ----- Isolation, invité -----
    assert((await reg(o.c, B)).assets.length === 0 && (await reg(cc.c, C)).assets.length === 2 && (await reg()).assets.length === 1, 'isolation : chaque activité voit ses biens');
    assert((await o.c.patch('/api/compta/immobilisations/' + id1, bd({ name: 'Pirate' }, B))).status === 404 && (await o.c.post('/api/compta/immobilisations/' + id1 + '/sortir', { activityId: B })).status === 404, 'bien d’un autre compte : 404');
    assert((await amort('2023-06', o.c, B)).body.created === 0 && (await reg()).assets[0].status === 'actif', 'passation dans une autre activité : sans effet');
    assert(!('immobilisations' in await bs('2026-12-31', o.c, B)) && !JSON.stringify(await get('results?month=2024-03', o.c, B)).includes('6900') && !JSON.stringify(await get('budget?month=2024-03', o.c, B)).includes('6900'), 'activité sans immobilisation : ni valeur nette, ni 6900 dans résultats et budget');
    assert((await c.post('/api/compta/access', bd({ viewer: 'Testimm4' }))).status === 201, 'invité ajouté');
    const V = vw.c;
    assert((await V.get(q('immobilisations'))).status === 200 && (await V.get(q('immobilisations'))).body.assets.length === 1, 'invité : lecture du registre autorisée');
    assert((await V.post('/api/compta/immobilisations', bd(ok))).status === 403 && (await V.post('/api/compta/immobilisations/amortissement', bd({ month: '2023-06' }))).status === 403
      && (await V.patch('/api/compta/immobilisations/' + id1, bd({ name: 'x' }))).status === 403 && (await V.post('/api/compta/immobilisations/' + id1 + '/sortir', bd({}))).status === 403 && (await V.del('/api/compta/immobilisations/' + id1 + '?activityId=' + A)).status === 403, 'invité : POST / PATCH / DELETE = 403');
    assert((await reg()).assets.length === 1 && (await reg()).assets[0].name === 'Camion de livraison', 'l’essai de l’invité n’a rien changé');

    // ----- Export du profil (Loi 25) -----
    await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' }); await o.c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const pe = (await c.get('/api/profile/export')).body.compta, peo = (await o.c.get('/api/profile/export')).body.compta;
    assert(Array.isArray(pe.assets) && pe.assets.length === 1 && pe.assets[0].name === 'Camion de livraison' && pe.depreciation.length === 36 && pe.depreciation.every((d) => d.assetId === pe.assets[0].id && /^\d{4}-\d{2}$/.test(d.month) && d.amount > 0)
      && peo.assets.length === 0 && peo.depreciation.length === 0, 'export du profil : biens et dotations du compte seulement');

    // ----- Garde-fou : coût du registre contre compte 1500 du journal (gap), sans jamais bloquer -----
    assert(rg.gap === 0 && rg.ledgerCost === 1200000 && rg.registerCost === 1200000, 'bien lié à son achat : gap 0');
    const rR = await reg(rd.c, R), pR = await amort('2024-03', rd.c, R);
    assert(rR.ledgerCost === 0 && rR.registerCost === 60000 && rR.gap === 60000, 'bien sans coût au journal : gap = coût du bien');
    assert(pR.status === 200 && pR.body.created === 1 && pR.body.gap === 60000, 'la passation n’est pas bloquée et renvoie le gap');
    assert((await rd.c.post('/api/compta/manual-entries', { activityId: R, date: '2024-02-01', label: 'Coût', lines: [{ account: '1500', debit: 60000 }, { account: '3000', credit: 60000 }] })).status < 300 && (await reg(rd.c, R)).gap === 0, 'écriture manuelle D 1500 : gap 0');
    assert((await reg(cc.c, C)).gap === 130000 && (await reg(cc.c, C)).registerCost === 1130001, 'bien sorti : son coût compte (reste en 1500 sans cession) : gap = coût du bien sorti');
    const w = await newUser(s.base, 'imm7'); await w.c.put('/api/activities/' + w.activityId, { userId: w.id, comptaOn: true });
    const wa = await w.c.post('/api/compta/entries', { activityId: w.activityId, type: 'ach', date: '2024-05-02', supplier: 'Four', category: '1500', amount: 50000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false });
    await addAsset(w.c, w.activityId, { name: 'Four', acquiredOn: '2024-05-02', cost: 50000, residual: 0, lifeMonths: 10, entryId: wa.body.id });
    assert((await reg(w.c, w.activityId)).gap === 0, 'achat lié : gap 0');
    await w.c.post('/api/compta/entries/' + wa.body.id + '/cancel', { activityId: w.activityId });
    assert((await reg(w.c, w.activityId)).gap === 50000, 'annulation de l’achat lié : le gap apparaît');

    // ----- Migration idempotente : le module se recharge sur une base déjà migrée -----
    const mig = spawnSync('node', ['-e', "const db=require('./server/db');require('./server/lib/compta-immo');require('./server/lib/compta-immo');console.log(db.prepare('SELECT COUNT(*) AS n FROM compta_assets').get().n, db.prepare(\"SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('compta_assets','compta_depreciation')\").get().n)"],
      { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { NOESIS_DATA_DIR: s.dir, RAILWAY_ENVIRONMENT_NAME: '' }), encoding: 'utf8' });
    assert(mig.status === 0 && mig.stdout.trim() === '5 2', 'migration idempotente : base existante rechargée sans erreur ni perte (' + (mig.stdout + mig.stderr).trim().slice(0, 80) + ')');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
