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

// ---- Paie (lot 3) : échéances, calcul pur ----
const paie = require('../server/lib/capitale-paie');
const occ = (p, a, b) => paie.occurrences(p, a, b);
const addIso = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const everyTwoWeeks = { mode: 'interval', every: 2, unit: 'week', firstDate: '2026-12-20', per: null, days: [], month: null, dates: [] };
assert(JSON.stringify(occ(everyTwoWeeks, '2026-12-01', '2027-01-31')) === JSON.stringify(['2026-12-20', '2027-01-03', '2027-01-17', '2027-01-31']), 'paie intervalle : toutes les 2 semaines depuis le 20 déc.');
assert(JSON.stringify(occ({ mode: 'interval', every: 10, unit: 'day', firstDate: '2026-12-01', days: [], dates: [] }, '2026-12-05', '2026-12-31')) === JSON.stringify(['2026-12-11', '2026-12-21', '2026-12-31']), 'paie intervalle : tous les 10 jours');
assert(JSON.stringify(occ({ mode: 'interval', every: 1, unit: 'month', firstDate: '2026-01-31', days: [], dates: [] }, '2026-01-31', '2026-04-30')) === JSON.stringify(['2026-02-28', '2026-03-31', '2026-04-30']), 'paie intervalle mensuel : jour 31 ramené à la fin des mois courts');
assert(JSON.stringify(occ({ mode: 'fixed', per: 'month', days: [15, 30], dates: [] }, '2027-01-31', '2027-03-31')) === JSON.stringify(['2027-02-15', '2027-02-28', '2027-03-15', '2027-03-30']), 'paie jour fixe : le 15 et le 30 de chaque mois (février : le 28)');
assert(JSON.stringify(occ({ mode: 'fixed', per: 'week', days: [5], dates: [] }, '2026-12-20', '2027-01-10')) === JSON.stringify(['2026-12-25', '2027-01-01', '2027-01-08']), 'paie jour fixe : chaque vendredi');
assert(JSON.stringify(occ({ mode: 'fixed', per: 'year', month: 3, days: [15], dates: [] }, '2026-01-01', '2028-12-31')) === JSON.stringify(['2026-03-15', '2027-03-15', '2028-03-15']), 'paie jour fixe : chaque année le 15 mars');
const precise = { mode: 'dates', dates: ['2026-12-20', '2027-01-17'], days: [] };
assert(paie.nextAfter(precise, '2026-12-20') === '2027-01-17' && paie.nextAfter(precise, '2027-01-17') === null, 'paie dates précises : prochaine échéance, puis aucune');
assert(paie.nextAfter(everyTwoWeeks, '2026-12-22') === '2027-01-03', 'prochaine échéance d’un intervalle');
assert(paie.rangeLabel('2026-12-14', '2026-12-20') === '14 au 20 déc.' && paie.rangeLabel('2026-11-28', '2026-12-04') === '28 nov. au 4 déc.' && paie.rangeLabel('2026-12-20', '2026-12-20') === '20 déc.', 'libellé de période');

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
    // ---- Paie (lot 3) ----
    const P = (await c.post('/api/activities', { name: 'Paie test' })).body.id;
    await c.put('/api/capitale/activities/' + P, { enabled: true, hourlyCents: 2000, tipsOn: true, tipMode: 'total', extraOn: true, currency: 'CAD' });
    const PP = '/api/capitale/activities/' + P + '/paie';
    assert((await client(s.base).get('/api/capitale/payouts')).status === 401, 'paie : session obligatoire');
    assert((await c.get(PP)).body.configured === false, 'paie : aucune fréquence au départ');
    assert((await c.put(PP, { mode: 'x' })).status === 400 && (await c.put(PP, { mode: 'interval', every: 0, unit: 'week', firstDate: '2026-12-20' })).status === 400
      && (await c.put(PP, { mode: 'interval', every: 2, unit: 'an', firstDate: '2026-12-20' })).status === 400 && (await c.put(PP, { mode: 'interval', every: 2, unit: 'week', firstDate: '2026-02-30' })).status === 400, 'paie : mode, intervalle, unité ou date invalides refusés');
    assert((await c.put(PP, { mode: 'fixed', per: 'month', days: [32] })).status === 400 && (await c.put(PP, { mode: 'fixed', per: 'week', days: [8] })).status === 400
      && (await c.put(PP, { mode: 'fixed', per: 'year', month: 2, days: [30] })).status === 400 && (await c.put(PP, { mode: 'dates', dates: [] })).status === 400
      && (await c.put(PP, { mode: 'dates', dates: ['hier'] })).status === 400, 'paie : jours et dates invalides refusés');
    assert((await o.c.get(PP)).status === 404 && (await o.c.put(PP, { mode: 'dates', dates: ['2026-12-20'] })).status === 404, 'paie : activité d’un autre compte, 404');
    r = await c.put(PP, { mode: 'interval', every: 2, unit: 'week', firstDate: '2026-12-20' });
    assert(r.status === 200 && r.body.mode === 'interval' && r.body.every === 2 && r.body.firstDate === '2026-12-20', 'paie : intervalle enregistré');
    r = await c.put(PP + '?today=2026-12-22', { mode: 'fixed', per: 'month', days: [30, 15] });
    assert(r.body.mode === 'fixed' && JSON.stringify(r.body.days) === '[15,30]' && r.body.nextDate === '2026-12-30', 'paie : jour fixe (le 15 et le 30), prochaine échéance calculée');
    // Deux quarts ; le jour de paie sera la date du dernier ; paie à dates précises
    const pe1 = (await c.post('/api/history', { activityId: P, startTime: iso(now - 40 * H * 1000), endTime: iso(now - 36 * H * 1000) })).body.id;
    const pe2 = (await c.post('/api/history', { activityId: P, startTime: iso(now - 90 * 60000), endTime: iso(now - 30 * 60000) })).body.id;
    await c.put('/api/capitale/shifts/' + pe1 + '/amounts', { tipInputCents: 3000, extraCents: 1000 });
    await c.put('/api/capitale/shifts/' + pe2 + '/amounts', { tipInputCents: 1500 });
    const pd = (await c.get('/api/capitale/shifts/' + pe2)).body.date;
    r = await c.put(PP, { mode: 'dates', dates: [pd, pd] });
    assert(r.body.mode === 'dates' && r.body.dates.length === 1, 'paie : dates précises (doublons retirés)');
    assert((await c.get('/api/capitale/payouts?today=' + addIso(pd, -30))).body.payouts.filter((x) => x.activityId === P).length === 0, 'paie : rien avant l’échéance');
    r = await c.get('/api/capitale/payouts?today=' + pd);
    const po = r.body.payouts.find((x) => x.activityId === P);
    assert(r.status === 200 && po && po.status === 'pending' && po.payDate === pd && po.currency === 'CAD', 'paie : une paie à répartir à l’échéance');
    const wageT = 4 * 2000 + 1 * 2000, tipT = 3000 + 1500, extraT = 1000;
    assert(po.totals.wage === wageT && po.totals.tip === tipT && po.totals.extra === extraT && po.totals.total === wageT + tipT + extraT, 'paie : totaux par type (salaire, pourboires, exceptionnel) = quarts de la période');
    assert((await c.get('/api/capitale/payouts?today=' + pd)).body.payouts.filter((x) => x.activityId === P).length === 1, 'paie : rejouer la lecture ne crée pas de doublon');
    const task = ((await c.get('/api/goals/today?today=' + pd)).body.tasks || []).find((t) => /^Paie à répartir · /.test(t.label));
    assert(task && task.id === po.taskItemId && task.activityId === P && task.dueDate === pd, 'paie : la tâche « Paie à répartir » est dans la liste des tâches, à la date de paie');
    assert(po.needsNextDate === true, 'paie : aucune échéance suivante connue -> « Prochaine paie » requise');
    assert((await o.c.get('/api/capitale/payouts/' + po.id)).status === 404 && (await o.c.put('/api/capitale/payouts/' + po.id + '/validate', { lines: [] })).status === 404, 'paie : paie d’un autre compte, 404');
    assert((await o.c.get('/api/capitale/payouts?today=' + pd)).body.payouts.length === 0, 'paie : isolée par compte');
    const L = (kind, dest, amountCents, units) => ({ kind, dest, amountCents, units });
    const good = [L('wage', 'bank', wageT), L('tip', 'cash', 2000), L('tip', 'stocks', tipT - 2000, 3), L('extra', 'bank', extraT)];
    const V = (body) => c.put('/api/capitale/payouts/' + po.id + '/validate?today=' + pd, body);
    r = await V({ lines: [L('wage', 'bank', wageT), L('tip', 'cash', 2000), L('tip', 'stocks', tipT - 2000 - 450, 3), L('extra', 'bank', extraT)], nextPayDate: addIso(pd, 14) });
    assert(r.status === 400 && /erroné/.test(r.body.error), 'paie : répartition qui ne balance pas -> « Montant erroné »');
    assert((await V({ lines: [L('wage', 'virement', wageT), L('tip', 'cash', tipT), L('extra', 'bank', extraT)], nextPayDate: addIso(pd, 14) })).status === 400 && (await V({ lines: [L('wage', 'bank', -5), L('tip', 'cash', tipT), L('extra', 'bank', extraT)] })).status === 400
      && (await V({ lines: [L('wage', 'bank', wageT, 3), L('tip', 'cash', tipT), L('extra', 'bank', extraT)] })).status === 400 && (await V({ lines: 'x' })).status === 400, 'paie : destination, montant ou nombre d’actions invalides refusés');
    assert((await V({ lines: good })).status === 400 && (await V({ lines: good, nextPayDate: pd })).status === 400, 'paie : sans prochaine paie (ou avant la paie), validation refusée');
    assert((await c.get('/api/capitale/shifts/' + pe1)).body.status === 'provisoire' && (await c.get('/api/patrimoine')).body.accounts.length === 0, 'paie : rien n’est confirmé ni versé tant que la validation est refusée');
    r = await V({ lines: good, nextPayDate: addIso(pd, 14) });
    assert(r.status === 200 && r.body.status === 'confirmed' && r.body.lines.length === 4 && r.body.totals.total === wageT + tipT + extraT, 'paie : répartition validée');
    assert((await c.get('/api/capitale/shifts/' + pe1)).body.status === 'confirme' && (await c.get('/api/capitale/shifts/' + pe2)).body.status === 'confirme', 'paie : les quarts de la période passent de provisoire à confirmé');
    let acc = (await c.get('/api/patrimoine')).body.accounts;
    const accOf = (n) => acc.find((a) => a.name === n);
    assert(accOf('Compte bancaire').valueCents === wageT + extraT && accOf('Compte bancaire').kind === 'bank' && accOf('Cash').valueCents === 2000 && accOf('Actions').valueCents === tipT - 2000 && accOf('Actions').qty === 3 && accOf('Actions').kind === 'actions' && accOf('Cash').kind === 'cash', 'paie : le Patrimoine existant reçoit bancaire, cash et actions (3 actions)');
    r = await V({ lines: [L('wage', 'cash', wageT), L('tip', 'cash', tipT), L('extra', 'cash', extraT)] });
    acc = (await c.get('/api/patrimoine')).body.accounts;
    assert(r.status === 200 && r.body.lines.length === 4 && acc.length === 3 && accOf('Compte bancaire').valueCents === wageT + extraT && accOf('Cash').valueCents === 2000, 'paie : valider deux fois ne double rien (répartition et Patrimoine inchangés)');
    r = await c.get('/api/capitale/payouts?today=' + pd);
    assert(r.body.payouts.filter((x) => x.activityId === P).length === 0 && (await c.get('/api/capitale/payouts?status=confirmed&today=' + pd)).body.payouts.length === 1, 'paie : plus à répartir, listée parmi les validées');
    assert(((await c.get('/api/goals/today?today=' + pd)).body.tasks || []).filter((t) => !t.done && t.id === po.taskItemId).length === 0, 'paie : la tâche est cochée à la validation');
    assert((await c.get(PP)).body.dates.includes(addIso(pd, 14)), 'paie : la « Prochaine paie » saisie devient une échéance');
    r = await c.get('/api/capitale/revenue?gran=year&ref=' + pd);
    const pb = r.body.blocks.find((b) => b.currency === 'CAD');
    assert(pb && pb.status === 'confirmed' && pb.paidOn === pd, 'revenu : « confirmé » après la paie, avec la date de paie');
    // Modifier un quart confirmé : la répartition validée ne bouge pas, l'Historique l'indique
    assert((await c.get('/api/capitale/shifts/' + pe1)).body.afterPayout === false, 'paie : quart confirmé non modifié, rien à signaler');
    await c.put('/api/capitale/shifts/' + pe1 + '/amounts', { extraCents: 2500 });
    r = await c.get('/api/capitale/payouts/' + po.id);
    assert((await c.get('/api/capitale/shifts/' + pe1)).body.afterPayout === true && r.body.totals.extra === extraT && r.body.lines.length === 4 && (await c.get('/api/patrimoine')).body.accounts.find((a) => a.name === 'Compte bancaire').valueCents === wageT + extraT, 'paie : quart modifié après la paie signalé, répartition et Patrimoine inchangés');
    // Quart ajouté APRÈS la validation, daté dans la période déjà payée : repris par la paie suivante (jamais orphelin)
    const peLate = (await c.post('/api/history', { activityId: P, startTime: iso(now - 31 * H * 1000), endTime: iso(now - 30 * H * 1000) })).body.id;
    assert((await c.get('/api/capitale/shifts/' + peLate)).body.status === 'provisoire', 'paie : quart ajouté après la validation reste provisoire');
    const lateIn = ((await c.get('/api/capitale/payouts?today=' + addIso(pd, 15))).body.payouts || []).some((x) => x.activityId === P && x.status === 'pending');
    assert(lateIn, 'paie : le quart orphelin crée une paie à répartir (jamais oublié)');
    // Paie à intervalle : se crée sans intervention, une période sans quart ne crée rien
    const Q = (await c.post('/api/activities', { name: 'Paie vide' })).body.id;
    await c.put('/api/capitale/activities/' + Q, { enabled: true, hourlyCents: 1500 });
    await c.put('/api/capitale/activities/' + Q + '/paie', { mode: 'interval', every: 1, unit: 'week', firstDate: pd });
    assert((await c.get('/api/capitale/payouts?today=' + addIso(pd, 21))).body.payouts.filter((x) => x.activityId === Q).length === 0, 'paie : une période sans quart ne crée aucune paie');
    // Export Loi 25
    const ex = (await c.get('/api/profile/' + u.id + '/export')).body;
    if (ex && ex.capitale) assert(ex.capitale.activities.length >= 1 && ex.capitale.shifts.length >= 2 && ex.capitale.paie.length >= 1 && ex.capitale.payouts.length >= 1 && ex.capitale.payoutLines.length === 4, 'export : paramétrage, quarts, fréquence de paie, paies et répartition');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
