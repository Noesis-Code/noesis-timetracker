// Test fonctionnel : Capitale lot 1 « Activité rémunératrice » : calcul (salaire, pourboire par heure / total du quart, exceptionnel, arrondi au centime, devise),
// paramétrage conservé à la désactivation, montants d'un quart, suivi de toute modification d'heures (historique, chrono), isolation entre comptes.
// Usage : node test/fonctionnel-capitale.js (serveur réel, données temporaires).
const { startServer, client, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
process.env.NOESIS_DATA_DIR = process.env.NOESIS_DATA_DIR || require('./lib/tmpdir').mkTmp('tmt-cap-');
const cap = require('../server/lib/capitale');

// ---- Calcul pur ----
const H = 3600;
assert(cap.wageOf(1800, 5 * H) === 9000, 'salaire 18,00 $/h x 5 h = 90,00 $');
assert(cap.wageOf(1800, 1) === 1 && cap.wageOf(1799, 2) === 1 && cap.wageOf(2200, 1) === 1, 'salaire arrondi au centime (1 s a 18 $/h = 0,005 $ -> 1 c)');
assert(cap.wageOf(1000, 1790) === 497 && cap.wageOf(1000, 1799) === 500, 'arrondi au plus proche (497,2 -> 497 ; 499,7 -> 500)');
assert(cap.tipOf('hour', 680, 5 * H) === 3400, 'pourboire par heure 6,80 $/h x 5 h = 34,00 $');
assert(cap.tipOf('total', 4400, 6 * H) === 4400 && cap.tipOf('total', 4400, 1) === 4400, 'pourboire total du quart : montant tel quel');
const c1 = cap.computeShift({ hourlyCents: 1800, wageManualCents: null, tipMode: 'hour', tipInputCents: 680, extraCents: 900, durationSeconds: 5 * H });
assert(c1.wageCents === 9000 && c1.tipCents === 3400 && c1.extraCents === 900 && c1.totalCents === 13300, 'quart Service : 133,00 $');
const c2 = cap.computeShift({ hourlyCents: 2200, wageManualCents: null, tipMode: 'total', tipInputCents: 4400, extraCents: 1500, durationSeconds: 6 * H });
assert(c2.wageCents === 13200 && c2.totalCents === 13200 + 4400 + 1500, 'quart Bar : salaire 132,00 $ + 44,00 $ + 15,00 $');
const c3 = cap.computeShift({ hourlyCents: 2200, wageManualCents: 10000, tipMode: 'hour', tipInputCents: 0, extraCents: 0, durationSeconds: 6 * H });
assert(c3.wageCents === 10000 && c3.totalCents === 10000, 'salaire corrigé à la main : prioritaire sur le calcul');

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'cap1'); const o = await newUser(s.base, 'cap2');
    const { c, activityId: A } = u;
    assert((await client(s.base).get('/api/capitale/activities')).status === 401, 'sans session : 401');
    // Paramétrage
    let r = await c.get('/api/capitale/activities/' + A);
    assert(r.status === 200 && r.body.enabled === false && r.body.currency === 'CAD' && r.body.configured === false, 'par défaut : non rémunératrice, CAD');
    assert((await c.put('/api/capitale/activities/' + A, { enabled: true })).status === 400, 'activer sans salaire horaire refusé');
    assert((await c.put('/api/capitale/activities/' + A, { enabled: true, hourlyCents: 1800.5 })).status === 400 && (await c.put('/api/capitale/activities/' + A, { enabled: true, hourlyCents: -1 })).status === 400, 'montant non entier ou négatif refusé');
    assert((await c.put('/api/capitale/activities/' + A, { enabled: true, hourlyCents: 1800, currency: 'JPY' })).status === 400 && (await c.put('/api/capitale/activities/' + A, { hourlyCents: 1800, tipMode: 'zzz' })).status === 400, 'devise ou mode inconnus refusés');
    r = await c.put('/api/capitale/activities/' + A, { enabled: true, hourlyCents: 1800, tipsOn: true, tipMode: 'hour', extraOn: true, currency: 'EUR' });
    assert(r.status === 200 && r.body.enabled && r.body.hourlyCents === 1800 && r.body.tipsOn && r.body.extraOn && r.body.currency === 'EUR', 'paramétrage enregistré');
    assert((await o.c.get('/api/capitale/activities/' + A)).status === 404 && (await o.c.put('/api/capitale/activities/' + A, { enabled: true, hourlyCents: 100 })).status === 404, 'activité d’un autre compte : 404');
    // Quarts : 5 h puis 2 h, dans les dernières 24 h
    const now = Date.now();
    const iso = (t) => new Date(t).toISOString();
    const e1 = (await c.post('/api/history', { activityId: A, startTime: iso(now - 20 * H * 1000), endTime: iso(now - 15 * H * 1000) })).body.id;
    const e2 = (await c.post('/api/history', { activityId: A, startTime: iso(now - 10 * H * 1000), endTime: iso(now - 8 * H * 1000) })).body.id;
    r = await c.get('/api/capitale/shifts/' + e1);
    assert(r.status === 200 && r.body.wageCents === 9000 && r.body.status === 'provisoire' && r.body.currency === 'EUR' && r.body.totalCents === 9000, 'quart créé automatiquement : salaire calculé, provisoire, devise de l’activité');
    r = await c.put('/api/capitale/shifts/' + e1 + '/amounts', { tipInputCents: 680, extraCents: 900 });
    assert(r.status === 200 && r.body.tipCents === 3400 && r.body.totalCents === 13300, 'montants du quart : 133,00 $');
    assert(JSON.stringify((await c.put('/api/capitale/shifts/' + e1 + '/amounts', { tipInputCents: 680, extraCents: 900 })).body) === JSON.stringify(r.body), 'rejouer la même requête : même état (pas de doublon)');
    assert((await c.put('/api/capitale/shifts/' + e1 + '/amounts', { tipInputCents: 'x' })).status === 400 && (await c.put('/api/capitale/shifts/' + e1 + '/amounts', { extraCents: -5 })).status === 400, 'montants invalides refusés');
    assert((await o.c.get('/api/capitale/shifts/' + e1)).status === 404 && (await o.c.put('/api/capitale/shifts/' + e1 + '/amounts', { extraCents: 1 })).status === 404, 'quart d’un autre compte : 404');
    // Toute modification d'heures suit : via /history
    await c.put('/api/history/' + e1, { startTime: iso(now - 21 * H * 1000), endTime: iso(now - 15 * H * 1000) });
    r = await c.get('/api/capitale/shifts/' + e1);
    assert(r.body.wageCents === 10800 && r.body.tipCents === 4080 && r.body.totalCents === 10800 + 4080 + 900, 'heures modifiées dans l’historique (6 h) : salaire et pourboire par heure recalculés');
    // Modifier un quart : heures (le chrono est modifié), salaire à la main, pourboire, exceptionnel
    r = await c.put('/api/capitale/shifts/' + e1, { startTime: iso(now - 20 * H * 1000), endTime: iso(now - 15 * H * 1000), wageCents: 9500, tipInputCents: 700, extraCents: 0 });
    assert(r.status === 200 && r.body.durationSeconds === 5 * H && r.body.wageManual && r.body.wageCents === 9500 && r.body.tipCents === 3500 && r.body.totalCents === 13000, 'modifier un quart : heures, salaire manuel, pourboire, total recalculé');
    const hist = (await c.get('/api/history?period=week')).body;
    assert(JSON.stringify(hist).includes('"durationSeconds":18000'), 'le chrono (history) reflète la modification d’heures');
    r = await c.put('/api/capitale/shifts/' + e1, { wageCents: null });
    assert(r.body.wageCents === 9000 && !r.body.wageManual, 'salaire remis en calcul automatique');
    assert((await c.put('/api/capitale/shifts/' + e1, { startTime: iso(now - 20 * H * 1000), endTime: iso(now - 21 * H * 1000) })).status === 400, 'heures incohérentes refusées');
    assert((await c.put('/api/capitale/shifts/' + e1, { startTime: iso(now - 11 * H * 1000), endTime: iso(now - 9 * H * 1000) })).status === 400, 'chevauchement refusé comme dans l’historique');
    // Changer le taux ne touche pas les quarts déjà enregistrés
    await c.put('/api/capitale/activities/' + A, { hourlyCents: 2000 });
    assert((await c.get('/api/capitale/shifts/' + e1)).body.wageCents === 9000, 'nouveau taux : quarts passés inchangés');
    r = await c.get('/api/capitale/shifts?from=2000-01-01&to=2100-01-01');
    assert(r.body.shifts.length === 2 && r.body.shifts[1].wageCents === 3600 && r.body.totals.EUR > 0, 'lecture d’une période : 2 quarts, total par devise');
    assert((await c.get('/api/capitale/shifts?from=hier')).status === 400, 'date invalide refusée');
    // Désactiver : données conservées, quarts masqués ; réactiver : tout revient
    r = await c.put('/api/capitale/activities/' + A, { enabled: false });
    assert(r.body.enabled === false && r.body.hourlyCents === 2000 && r.body.tipsOn && r.body.currency === 'EUR', 'désactivée : paramétrage conservé');
    assert((await c.get('/api/capitale/shifts?from=2000-01-01&to=2100-01-01')).body.shifts.length === 0, 'désactivée : aucun quart rémunéré');
    r = await c.put('/api/capitale/activities/' + A, { enabled: true });
    assert(r.body.enabled && r.body.hourlyCents === 2000 && r.body.extraOn, 'réactivée : données conservées, sans nouvelle saisie');
    assert((await c.get('/api/capitale/shifts/' + e1)).body.wageCents === 9000, 'réactivée : montants du quart conservés');
    // Chrono : l'arrêt crée l'entrée, le quart suit
    await c.post('/api/timer/start', { activityId: A });
    const st = await c.post('/api/timer/stop', {});
    assert(st.status === 200 && (await c.get('/api/capitale/shifts/' + st.body.entryId)).status === 200, 'arrêt du chrono : quart rémunéré disponible');
    // Activité non rémunérée : pas de quart
    const B = (await c.post('/api/activities', { name: 'Libre' })).body.id;
    const e3 = (await c.post('/api/history', { activityId: B, startTime: iso(now - 5 * H * 1000), endTime: iso(now - 4 * H * 1000) })).body.id;
    assert((await c.get('/api/capitale/shifts/' + e3)).status === 404, 'activité non rémunératrice : pas de quart');
    // Revenu (lot 2) : agrégat par période, un bloc par devise, filtre par activité, statut provisoire
    const today = new Date().toISOString().slice(0, 10);
    r = await c.get('/api/capitale/revenue?gran=year&ref=' + today);
    const blk = r.body.blocks && r.body.blocks[0];
    assert(r.status === 200 && r.body.blocks.length === 1 && blk.currency === 'EUR' && blk.shifts >= 2, 'revenu : un bloc dans la devise de l’activité');
    assert(blk.totalCents === blk.wageCents + blk.tipCents + blk.extraCents && blk.wageCents >= 9000 + 3600 && blk.tipCents >= 3500, 'revenu : total = heures payées + pourboires + exceptionnel');
    assert(blk.status === 'provisional' && blk.activities.length === 1 && blk.activities[0].activityId === A && blk.activities[0].totalCents === blk.totalCents, 'revenu : provisoire, une ligne par activité');
    assert(blk.tipPerHourCents > 0 && blk.durationSeconds >= 7 * H, 'revenu : pourboire moyen par heure et durée payée');
    assert(JSON.stringify((await c.get('/api/capitale/revenue?gran=month&ref=' + today + '&activityId=' + A)).body.blocks) !== '[]', 'revenu : filtre par activité rémunératrice');
    assert((await c.get('/api/capitale/revenue?gran=month&activityId=' + B)).status === 404, 'revenu : activité non rémunératrice refusée');
    assert((await c.get('/api/capitale/revenue?gran=jour')).status === 400 && (await c.get('/api/capitale/revenue?ref=hier')).status === 400, 'revenu : période ou date invalide refusée');
    assert((await o.c.get('/api/capitale/revenue?gran=year')).body.blocks.length === 0 && (await client(s.base).get('/api/capitale/revenue')).status === 401, 'revenu : isolé par compte, session obligatoire');
    assert((await c.get('/api/capitale/revenue?ref=2020-02-30')).status === 400 && (await c.get('/api/capitale/revenue?ref=0000-01-01')).status === 400 && (await c.get('/api/capitale/revenue?gran=week&ref=9999-12-31')).status === 400, 'revenu : date débordante ou hors bornes refusée');
    r = await c.get('/api/capitale/revenue?gran=week&ref=2020-01-01');
    assert(r.body.range.from === '2019-12-30' && r.body.range.to === '2020-01-05' && r.body.blocks[0].totalCents === 0, 'revenu : semaine du lundi au dimanche, période vide = bloc à zéro');
    assert((await c.get('/api/capitale/revenue?gran=month&ref=2024-02-10')).body.range.to === '2024-02-29', 'revenu : fin de mois (année bissextile)');
    const B2 = (await c.post('/api/activities', { name: 'Autre devise' })).body.id;
    await c.put('/api/capitale/activities/' + B2, { enabled: true, hourlyCents: 1000, currency: 'USD' });
    await c.post('/api/history', { activityId: B2, startTime: iso(now - 3 * H * 1000), endTime: iso(now - 2 * H * 1000) });
    r = await c.get('/api/capitale/revenue?gran=year&ref=' + today);
    assert(r.body.blocks.length === 2 && r.body.blocks.find((b) => b.currency === 'USD').totalCents === 1000 && r.body.blocks.find((b) => b.currency === 'EUR').totalCents === blk.totalCents + 0, 'revenu : deux devises = deux totaux, jamais additionnés');
    // Export Loi 25
    const ex = (await c.get('/api/profile/' + u.id + '/export')).body;
    if (ex && ex.capitale) assert(ex.capitale.activities.length >= 1 && ex.capitale.shifts.length >= 2, 'export : paramétrage et quarts');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
