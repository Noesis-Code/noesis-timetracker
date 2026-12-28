// Test fonctionnel HTTP : Comptabilité T18, stocks (articles, entrées, sorties, pertes) liés aux comptes 1200, 5000 et 5100.
// Entrées à coûts différents (10 kg à 100 $, 5 kg à 90 $), coût moyen pondéré en entiers, sortie 4 kg = 5 067 c (arrondi), perte 1,5 kg, dernière sortie = solde exact (aucune dérive), stock insuffisant refusé,
// annulation (écriture inverse, quantité et valeur rétablies), mois verrouillé, garde-fou gap, journal équilibré par SQL indépendant, isolation, invité en lecture seule, concurrence, export du profil, migration.
// Usage : node test/fonctionnel-compta-stocks.js
const { spawnSync } = require('child_process');
const path = require('path');
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'sto1'), o = await newUser(s.base, 'sto2'), n = await newUser(s.base, 'sto3'), vw = await newUser(s.base, 'sto4'), cc = await newUser(s.base, 'sto5');
    const c = u.c, A = u.activityId, B = o.activityId, C = cc.activityId;
    for (const x of [u, o, vw, cc]) await x.c.put('/api/activities/' + x.activityId, { userId: x.id, comptaOn: true });
    await n.c.put('/api/activities/' + n.activityId, { userId: n.id, comptaOn: false });
    const bd = (b, aid) => Object.assign({ activityId: aid || A }, b);
    const q = (p, aid) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + (aid || A);
    const get = async (p, who, aid) => (await (who || c).get(q(p, aid))).body;
    const reg = (cl, aid) => get('stocks', cl, aid);
    const addItem = (b, cl, aid) => (cl || c).post('/api/compta/stocks', bd(b, aid));
    const mv = (id, b, cl, aid) => (cl || c).post('/api/compta/stocks/' + id + '/mouvements', bd(b, aid));
    const annul = (id, cl, aid) => (cl || c).post('/api/compta/stocks/mouvements/' + id + '/annuler', bd({}, aid));
    const buy = (date, amount, cat, cl, aid) => (cl || c).post('/api/compta/entries', bd({ type: 'ach', date, supplier: 'Grossiste', category: cat || '1200', amount, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false }, aid));
    const allEntries = async (aid, cl) => (await get('journal?from=2022-01-01&to=2027-12-31', cl, aid)).entries;
    const bs = (d, cl, aid) => get('balance-sheet?date=' + d, cl, aid);
    const item = (r, id) => r.items.find((i) => i.id === id);
    const sql = (code) => { const r = spawnSync('node', ['-e', "const db=require('./server/db');" + code], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { NOESIS_DATA_DIR: s.dir, RAILWAY_ENVIRONMENT_NAME: '' }), encoding: 'utf8' }); return (r.stdout || '').trim() + (r.status ? ' ERR ' + r.stderr.slice(0, 200) : ''); };

    // ----- Gardes -----
    assert((await client(s.base).get('/api/compta/stocks?activityId=' + A)).status === 401, 'sans session : 401');
    assert((await n.c.get('/api/compta/stocks?activityId=' + n.activityId)).status === 403 && (await n.c.post('/api/compta/stocks', { activityId: n.activityId, name: 'x' })).status === 403, 'Comptabilité éteinte : 403');
    assert((await o.c.get('/api/compta/stocks?activityId=' + A)).status === 403 && (await c.get('/api/compta/stocks')).status === 400, 'activité d’un autre compte : 403 ; activityId absent : 400');
    const PLAN0 = (await get('accounts')).accounts.length, r0 = await reg();
    assert(r0.items.length === 0 && r0.moves.length === 0 && r0.stockValue === 0 && r0.ledgerValue === 0 && r0.gap === 0, 'registre vide : tout à 0');
    assert(PLAN0 === 29 && !(await get('accounts')).accounts.some((a) => a.number === '5300'), 'plan comptable inchangé (aucun compte ajouté par T18)');

    // ----- Articles : validation -----
    for (const b of [{ name: '' }, { name: '<b>x</b>' }, { name: 'x'.repeat(81) }, { name: 5 }, { name: 'a\u0001b' }, { name: 'Ok', unit: 'x'.repeat(13) }, { name: 'Ok', unit: '<i>' }, { name: 'Ok', extra: 1 }]) {
      const r = await addItem(b); assert(r.status === 400, 'validation article : ' + JSON.stringify(b).slice(0, 40) + ' refusé (' + r.status + ')');
    }
    assert((await reg()).items.length === 0, 'aucun article créé par les refus');
    const f = await addItem({ name: 'Farine', unit: 'kg' });
    assert(f.status === 200 && f.body.id > 0 && f.body.qty === 0 && f.body.value === 0 && f.body.unit === 'kg', 'article ajouté');
    const fid = f.body.id;
    assert((await addItem({ name: 'Farine' })).status === 409 && (await addItem({ name: 'Farine' }, o.c, B)).status === 200, 'nom unique par activité');
    assert((await c.patch('/api/compta/stocks/' + fid, bd({ name: 'Farine T55' }))).body.name === 'Farine T55' && (await c.patch('/api/compta/stocks/' + fid, bd({}))).status === 400, 'renommer ; rien à modifier : 400');
    assert((await c.del('/api/compta/stocks/' + fid + '?activityId=' + A)).status === 409, 'DELETE refusé');

    // ----- Entrées : validation, lien à l'achat -----
    const P1 = await buy('2024-03-05', 10000), P2 = await buy('2024-03-12', 9000), PX = await buy('2024-03-06', 500, '6400');
    const IN = (qty, cost, extra) => Object.assign({ kind: 'in', date: '2024-03-05', qty, cost }, extra || {});
    for (const b of [IN(0, 100), IN(-1, 100), IN(1.5, 100), IN('5', 100), IN(1000000001, 100), IN(1000, 0), IN(1000, -5), IN(1000, 10.5), IN(1000, undefined), { kind: 'zzz', date: '2024-03-05', qty: 1, cost: 1 }, IN(1000, 100, { date: '2024-02-30' }), IN(1000, 100, { extra: 1 }), IN(1000, 100, { entryId: PX.body.id }), IN(1000, 100, { entryId: 999999 }), IN(1000, 100, { entryId: 'x' })]) {
      const r = await mv(fid, b); assert(r.status === 400, 'validation entrée : ' + JSON.stringify(b).slice(0, 60) + ' refusé (' + r.status + ')');
    }
    assert((await mv(fid, IN(1000, 100, { entryId: P1.body.id }), o.c, B)).status === 404 && (await mv(fid, { kind: 'out', date: '2024-03-05', qty: 1000, cost: 5 })).status === 400, 'article d’un autre compte : 404 ; coût fourni pour une sortie : 400');
    assert((await reg()).moves.length === 0, 'aucun mouvement créé par les refus');
    const e1 = await mv(fid, IN(10000, 10000, { entryId: P1.body.id }));
    assert(e1.status === 200 && e1.body.kind === 'in' && e1.body.qty === 10000 && e1.body.cost === 10000 && e1.body.purchaseId === P1.body.id && e1.body.entryId === null, 'entrée 1 : 10 kg à 100 $ liée à l’achat');
    assert((await mv(fid, IN(1000, 5000, { entryId: P1.body.id }))).status === 409, 'coût au-delà de l’achat lié : 409');
    const e2 = await mv(fid, IN(5000, 9000, { date: '2024-03-12', entryId: P2.body.id }));
    assert(e2.status === 200, 'entrée 2 : 5 kg à 90 $');
    let rg = await reg(), it = item(rg, fid);
    assert(it.qty === 15000 && it.value === 19000 && it.avgCost === 1266 && rg.stockValue === 19000 && rg.ledgerValue === 19000 && rg.gap === 0, 'stock 15 kg, 190 $ = solde du compte 1200, gap 0 (coût moyen 1 266 c/kg)');
    assert((await allEntries(A)).filter((e) => e.type === 'sto').length === 0, 'les entrées n’écrivent aucune écriture (achat déjà comptabilisé)');

    // ----- Sorties et pertes au coût moyen pondéré -----
    const SO = (kind, qty, extra) => Object.assign({ kind, date: '2024-03-20', qty }, extra || {});
    assert((await mv(fid, SO('out', 15001))).status === 409 && (await mv(fid, SO('loss', 20000))).body.code === 'stock_insuffisant', 'sortie ou perte supérieure au stock : refusée');
    const s1 = await mv(fid, SO('out', 4000));
    assert(s1.status === 200 && s1.body.cost === 5067 && s1.body.entryId > 0, 'sortie 4 kg : 4×19000/15 = 5066,67 → 5 067 c (arrondi demi vers le haut)');
    const j1 = (await allEntries(A)).find((e) => e.id === s1.body.entryId);
    assert(j1 && j1.type === 'sto' && j1.date === '2024-03-20' && j1.label === 'Sortie de stock : Farine T55 (4 kg)' && j1.lines.length === 2 && j1.lines.find((l) => l.account === '5000').debit === 5067 && j1.lines.find((l) => l.account === '1200').credit === 5067, 'écriture D 5000 / C 1200 équilibrée');
    const l1 = await mv(fid, SO('loss', 1500));
    assert(l1.status === 200 && l1.body.cost === 1900, 'perte 1,5 kg : 1500×13933/11000 = 1899,95 → 1 900 c');
    const j2 = (await allEntries(A)).find((e) => e.id === l1.body.entryId);
    assert(j2 && j2.label === 'Perte de stock : Farine T55 (1,5 kg)' && j2.lines.find((l) => l.account === '5100').debit === 1900 && j2.lines.find((l) => l.account === '1200').credit === 1900, 'écriture D 5100 / C 1200');
    rg = await reg(); it = item(rg, fid);
    assert(it.qty === 9500 && it.value === 12033 && rg.gap === 0 && rg.ledgerValue === 12033, 'après sortie et perte : 9,5 kg, 120,33 $, gap 0');
    // mois verrouillé
    assert((await c.put(q('months/2024-04/lock'), bd({ locked: true }))).status === 200, 'verrouiller 2024-04');
    const lk = await mv(fid, SO('out', 1000, { date: '2024-04-10' }));
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille' && (await mv(fid, IN(1000, 100, { date: '2024-04-10' }))).status === 409 && (await reg()).moves.length === 4, 'mois verrouillé : entrée et sortie refusées, rien écrit');
    await c.put(q('months/2024-04/lock'), bd({ locked: false }));

    // ----- Annulation d'une sortie : écriture inverse, quantité et valeur rétablies -----
    const can = await c.post('/api/compta/entries/' + l1.body.entryId + '/cancel', bd({}));
    assert(can.status < 300, 'annulation de la perte depuis le Journal');
    rg = await reg(); it = item(rg, fid);
    assert(it.qty === 11000 && it.value === 13933 && rg.gap === 0 && rg.moves.find((m) => m.id === l1.body.id).status === 'annule', 'quantité et valeur rétablies, gap 0, mouvement annulé');
    assert((await annul(l1.body.id)).status === 409, 'mouvement déjà annulé : 409');
    // refaire la perte puis annuler par la route des mouvements
    const l2 = await mv(fid, SO('loss', 1500));
    assert(l2.body.cost === 1900, 'perte refaite : même coût');
    const an2 = await annul(l2.body.id);
    assert(an2.status === 200 && an2.body.status === 'annule' && item(await reg(), fid).value === 13933, 'annulation par /mouvements/:id/annuler (écriture inverse)');
    // annuler une entrée dont dépendent des sorties : refusé ; sinon l'entrée est retirée du registre (l'achat, lui, reste au journal)
    const big = await mv(fid, SO('out', 9000));
    assert(big.status === 200 && big.body.cost === 11400 && item(await reg(), fid).qty === 2000 && item(await reg(), fid).value === 2533, 'sortie 9 kg : 9000×13933/11000 = 11399,73 → 11 400 c');
    const refus = await annul(e1.body.id);
    assert(refus.status === 409 && refus.body.code === 'stock_negatif' && item(await reg(), fid).qty === 2000, 'entrée 1 : annulation refusée (le stock deviendrait négatif)');
    assert((await annul(big.body.id)).status === 200 && item(await reg(), fid).qty === 11000 && item(await reg(), fid).value === 13933, 'sortie annulée : stock rétabli');
    assert((await annul(e2.body.id)).status === 200 && item(await reg(), fid).qty === 6000 && item(await reg(), fid).value === 4933, 'entrée 2 annulée (6 kg, 49,33 $ restent)');
    const gA = await reg();
    assert(gA.stockValue === 4933 && gA.ledgerValue === 13933 && gA.gap === -9000, 'entrée retirée du registre sans toucher l’achat : gap visible (−90 $), jamais bloqué');
    assert((await mv(fid, IN(5000, 9000, { date: '2024-03-12', entryId: P2.body.id }))).status === 200 && (await reg()).gap === 0, 'nouvelle entrée liée à P2 (l’annulation libère l’achat) : gap 0');
    rg = await reg(); it = item(rg, fid);
    assert(it.qty === 11000 && it.value === 13933, 'état : 11 kg, 139,33 $');
    const sAll = await mv(fid, SO('out', 11000));
    assert(sAll.status === 200 && sAll.body.cost === 13933, 'dernière sortie = solde exact (13 933 c, aucune dérive)');
    rg = await reg(); it = item(rg, fid);
    assert(it.qty === 0 && it.value === 0 && rg.stockValue === 0 && rg.ledgerValue === 0 && rg.gap === 0 && (await mv(fid, SO('out', 1))).status === 409, 'stock vide : valeur 0 = solde 1200 = 0 ; plus de sortie possible');

    // ----- Arrondi : 3 articles, 1 c pour 3 unités, sorties d'une unité -----
    const g = (await addItem({ name: 'Vis' })).body.id;
    const PG = await buy('2024-03-02', 100);
    assert((await mv(g, { kind: 'in', date: '2024-03-02', qty: 3000, cost: 100, entryId: PG.body.id })).status === 200, 'entrée 3 vis à 1,00 $');
    const g1 = await mv(g, SO('out', 1000)), g2 = await mv(g, SO('out', 1000)), g3 = await mv(g, SO('out', 1000));
    assert(g1.body.cost === 33 && g2.body.cost === 34 && g3.body.cost === 33 && g1.body.cost + g2.body.cost + g3.body.cost === 100 && item(await reg(), g).value === 0, '100 c sur 3 : 33 + 34 (67 ÷ 2 = 33,5 arrondi vers le haut) + 33 (le dernier prend le solde)');
    // quantité décimale à 3 chiffres, valeur nulle : sortie sans écriture
    const t = (await addItem({ name: 'Sel' })).body.id;
    await mv(t, { kind: 'in', date: '2024-03-02', qty: 1000000, cost: 1 });
    const tiny = await mv(t, SO('out', 1));
    assert(tiny.status === 200 && tiny.body.cost === 0 && tiny.body.entryId === null && item(await reg(), t).qty === 999999, 'valeur nulle (0,001 sur 1000 unités, 1 c) : mouvement sans écriture');
    assert((await annul(tiny.body.id)).status === 200 && item(await reg(), t).qty === 1000000, 'annulation d’un mouvement sans écriture');
    // l'entrée du « Sel » n'est liée à aucun achat : gap = 1 c
    assert((await reg()).gap === 1 && (await reg()).stockValue === 1 && (await reg()).ledgerValue === 0, 'entrée sans achat lié : gap affiché (1 c)');

    // ----- Journal équilibré, bilan, cohérence -----
    const bal = (await bs('2030-12-31'));
    assert(bal.equilibre === 0, 'bilan équilibré');
    const sums = sql("const a=db.prepare('SELECT e.id, SUM(l.debit) AS d, SUM(l.credit) AS c FROM compta_entries e JOIN compta_lines l ON l.entryId = e.id WHERE e.userId = ? AND e.activityId = ? GROUP BY e.id').all(" + JSON.stringify(u.id) + ", " + A + ");const b=db.prepare(\"SELECT COALESCE(SUM(l.debit - l.credit),0) AS s FROM compta_entries e JOIN compta_lines l ON l.entryId = e.id WHERE e.userId = ? AND e.activityId = ? AND l.account = '1200'\").get(" + JSON.stringify(u.id) + ", " + A + ");console.log(a.filter((r)=>r.d!==r.c).length, a.length, b.s)");
    const [bad, tot, b1200] = sums.split(' ').map(Number);
    assert(bad === 0 && tot > 8 && b1200 === (await reg()).ledgerValue && b1200 === (await reg()).stockValue - 1, 'SQL indépendant : toutes les écritures équilibrées ; solde 1200 = valeur du registre − 1 c non rattaché');
    // 5000 et 5100 dans les résultats
    const res = JSON.stringify(await get('results?month=2024-03'));
    assert(res.includes('5000') || res.includes('Coût des produits vendus'), 'résultats : coût des produits vendus présent');

    // ----- Concurrence : 5 sorties simultanées de 1 kg sur 3 kg en stock -----
    const k = (await addItem({ name: 'Sucre', unit: 'kg' }, cc.c, C)).body.id;
    await mv(k, { kind: 'in', date: '2024-03-02', qty: 3000, cost: 300 }, cc.c, C);
    const rr = await Promise.all([1, 2, 3, 4, 5].map(() => mv(k, SO('out', 1000), cc.c, C)));
    const okN = rr.filter((r) => r.status === 200).length, ko = rr.filter((r) => r.status === 409).length;
    const rk = await reg(cc.c, C);
    assert(okN === 3 && ko === 2 && item(rk, k).qty === 0 && item(rk, k).value === 0, 'concurrence : 3 sorties acceptées, 2 refusées, stock 0, valeur 0');

    // ----- Isolation, invité -----
    assert((await reg(o.c, B)).items.length === 1 && (await reg(cc.c, C)).items.length === 1 && (await reg()).items.length === 3, 'isolation : chaque activité voit ses articles');
    assert((await o.c.patch('/api/compta/stocks/' + fid, bd({ name: 'Pirate' }, B))).status === 404 && (await annul(sAll.body.id, o.c, B)).status === 404 && (await mv(fid, SO('out', 1), o.c, B)).status === 404, 'article ou mouvement d’un autre compte : 404');
    assert((await c.post('/api/compta/access', bd({ viewer: 'Teststo4' }))).status === 201, 'invité ajouté');
    const V = vw.c;
    assert((await V.get(q('stocks'))).status === 200 && (await V.get(q('stocks'))).body.items.length === 3, 'invité : lecture du registre autorisée');
    assert((await V.post('/api/compta/stocks', bd({ name: 'x' }))).status === 403 && (await V.post('/api/compta/stocks/' + fid + '/mouvements', bd(IN(1000, 100)))).status === 403 && (await V.patch('/api/compta/stocks/' + fid, bd({ name: 'x' }))).status === 403
      && (await V.post('/api/compta/stocks/mouvements/' + e1.body.id + '/annuler', bd({}))).status === 403 && (await V.del('/api/compta/stocks/' + fid + '?activityId=' + A)).status === 403, 'invité : POST / PATCH / DELETE = 403');
    assert((await reg()).items.length === 3, 'l’essai de l’invité n’a rien changé');

    // ----- Non-régression : sans article, rien ne change -----
    const clean = JSON.stringify([await bs('2030-12-31', o.c, B), await get('journal?from=2022-01-01&to=2027-12-31', o.c, B)]);
    assert(!clean.includes('"stock') && !('stocks' in (await bs('2030-12-31', o.c, B))), 'bilan et journal : aucun champ ajouté');

    // ----- Export du profil (Loi 25) -----
    await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' }); await o.c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const pe = (await c.get('/api/profile/export')).body.compta, peo = (await o.c.get('/api/profile/export')).body.compta;
    assert(Array.isArray(pe.stockItems) && pe.stockItems.length === 3 && pe.stockMoves.length >= 10 && pe.stockMoves.every((m) => pe.stockItems.some((i) => i.id === m.itemId)) && peo.stockItems.length === 1 && peo.stockMoves.length === 0, 'export du profil : articles et mouvements du compte seulement');

    // ----- Migration idempotente -----
    const mig = sql("require('./server/lib/compta-stocks');require('./server/lib/compta-stocks');console.log(db.prepare('SELECT COUNT(*) AS n FROM compta_stock_items').get().n, db.prepare(\"SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('compta_stock_items','compta_stock_moves')\").get().n)");
    assert(mig === '5 2', 'migration idempotente : base rechargée sans erreur ni perte (' + mig.slice(0, 80) + ')');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
