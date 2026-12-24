// Test fonctionnel : Capitale, Historique de Capitale (lecture seule) : GET /api/capitale/history. Les seuls quarts rémunérés d'une période, du plus récent au plus ancien, avec leur détail
// (heures supplémentaires, congés payés, retenues, net, statut) ; mêmes période, filtre et calculs que Revenu ; limites de période en heure de Toronto ; isolation entre comptes.
// Usage : node test/fonctionnel-capitale-historique.js (serveur réel, données temporaires).
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'his1'); const o = await newUser(s.base, 'his2');
    const { c, activityId: A1 } = u;
    const A2 = (await c.post('/api/activities', { name: 'Bar' })).body.id;
    const A3 = (await c.post('/api/activities', { name: 'Bénévolat' })).body.id; // jamais rémunérée
    assert((await o.c.get('/api/capitale/history')).status === 200 && (await require('./fonctionnel-lib').client(s.base).get('/api/capitale/history')).status === 401, 'historique : session obligatoire (401 sans session)');
    await c.put('/api/capitale/activities/' + A1, { enabled: true, hourlyCents: 1800, tipsOn: true, tipMode: 'total', extraOn: true });
    await c.put('/api/capitale/activities/' + A2, { enabled: true, hourlyCents: 2200 });
    assert((await c.put('/api/capitale/activities/' + A1 + '/salarie', { retenues: [{ name: 'Impôt', pct: 20 }], overtimeThresholdHours: 2, overtimeMultiplier: 1.5, vacationPct: 4 })).status === 200, 'réglages Salarié : retenue 20 %, seuil 2 h x 1,5, congés 4 %');
    const db = new DatabaseSync(path.join(s.dir, 'noesis.db')); db.prepare("UPDATE capitale_activities SET sinceDate = '2000-01-01'").run();
    const at = (d, hm) => new Date(d + 'T' + hm + ':00-05:00').toISOString(); // hiver : Toronto = UTC-5
    const add = async (act, d, h1, h2) => (await c.post('/api/history', { activityId: act, startTime: at(d, h1), endTime: at(d, h2) })).body.id;
    // Semaine du lundi 14 au dimanche 20 déc. 2026
    const eSun = await add(A2, '2026-12-13', '22:30', '23:30'); // dimanche d'avant, 22 h 30 (UTC : le 14 à 3 h 30)
    const eMon = await add(A2, '2026-12-14', '00:30', '01:30'); // lundi 0 h 30 : dans la semaine
    const e1 = await add(A1, '2026-12-15', '09:00', '12:00'); // 3 h : 1 h au-delà du seuil
    const e2 = await add(A2, '2026-12-16', '10:00', '12:00');
    const eFree = await add(A3, '2026-12-16', '14:00', '15:00'); // non rémunérée
    assert(eSun && eMon && e1 && e2 && eFree, 'entrées de temps créées');
    await c.put('/api/capitale/shifts/' + e1 + '/amounts', { tipInputCents: 1500, extraCents: 500 });
    const H = (q) => c.get('/api/capitale/history' + (q || ''));
    let r = await H('?gran=week&ref=2026-12-16');
    assert(r.status === 200 && r.body.range.from === '2026-12-14' && r.body.range.to === '2026-12-20', 'semaine : lundi 14 au dimanche 20');
    const ids = r.body.shifts.map((x) => x.timeEntryId);
    assert(JSON.stringify(ids) === JSON.stringify([e2, e1, eMon]), 'seuls les quarts rémunérés de la semaine, du plus récent au plus ancien (dimanche 22 h 30 de Toronto = semaine précédente, entrée non rémunérée absente)');
    const sh = r.body.shifts.find((x) => x.timeEntryId === e1);
    assert(sh.activityName && sh.date === '2026-12-15' && sh.durationSeconds === 10800 && sh.hourlyCents === 1800 && sh.wageCents === 5400 && sh.tipCents === 1500 && sh.extraCents === 500, 'détail : date, durée, taux, salaire, pourboire, exceptionnel en centimes');
    assert(sh.overtimeCents === 900 && sh.vacationCents === Math.round((5400 + 900) * 4 / 100), 'détail : heures supplémentaires (1 h x 18 $ x 0,5) et congés payés (4 % du salaire + majoration)');
    const gross = 5400 + 1500 + 500 + 900 + sh.vacationCents;
    assert(sh.grossCents === gross && sh.hasDeductions && sh.deductions.length === 1 && sh.deductions[0].name === 'Impôt' && sh.deductionsCents === Math.round(gross * 0.2) && sh.netCents === gross - sh.deductionsCents, 'détail : brut, retenue de 20 % et net cohérents');
    assert(sh.status === 'provisional' && sh.paidOn === null && Object.values(sh).every((v) => typeof v !== 'number' || Number.isInteger(v)), 'détail : statut provisoire, tous les montants en centimes entiers');
    const rv = (await c.get('/api/capitale/revenue?gran=week&ref=2026-12-16')).body, b = rv.blocks.find((x) => x.currency === 'CAD'), t = r.body.totals.find((x) => x.currency === 'CAD');
    assert(t && t.totalCents === b.totalCents && t.durationSeconds === b.durationSeconds && t.tipCents === b.tipCents && t.shifts === b.shifts && r.body.totals.length === 1, 'total de la période = total de Revenu (montant, heures payées, pourboires)');
    assert(r.body.shifts.reduce((n, x) => n + x.overtimeCents, 0) === b.overtimeCents && r.body.shifts.reduce((n, x) => n + x.vacationCents, 0) === b.vacationCents, 'heures supplémentaires et congés payés : mêmes sommes que Revenu');
    // Filtre d'activité
    r = await H('?gran=week&ref=2026-12-16&activityId=' + A2);
    const rb = (await c.get('/api/capitale/revenue?gran=week&ref=2026-12-16&activityId=' + A2)).body.blocks[0];
    assert(JSON.stringify(r.body.shifts.map((x) => x.timeEntryId)) === JSON.stringify([e2, eMon]) && r.body.totals[0].totalCents === rb.totalCents && !r.body.shifts[0].hasDeductions, 'filtre par activité : ses quarts seulement, total = Revenu filtré, pas de retenue sur une activité sans retenue');
    assert((await H('?activityId=' + A3)).status === 404 && (await H('?activityId=' + A1 + '9999')).status === 404, 'activité non rémunératrice ou inconnue : 404 (jamais comptée)');
    // Limites de période en heure de Toronto
    r = await H('?gran=week&ref=2026-12-13');
    assert(JSON.stringify(r.body.shifts.map((x) => x.timeEntryId)) === JSON.stringify([eSun]) && r.body.shifts[0].date === '2026-12-13', 'limite de semaine : dimanche 22 h 30 à Toronto (lundi en UTC) reste dans la semaine du dimanche');
    const eNov = await add(A2, '2026-11-30', '22:30', '23:30'), eDec = await add(A2, '2026-12-01', '00:30', '01:30');
    assert(JSON.stringify((await H('?gran=month&ref=2026-11-30')).body.shifts.map((x) => x.timeEntryId)) === JSON.stringify([eNov]), 'limite de mois : le 30 nov. à 22 h 30 (1er déc. en UTC) reste en novembre');
    r = await H('?gran=month&ref=2026-12-10');
    assert(r.body.range.from === '2026-12-01' && r.body.range.to === '2026-12-31' && r.body.shifts.some((x) => x.timeEntryId === eDec) && !r.body.shifts.some((x) => x.timeEntryId === eNov) && r.body.shifts.length === 5, 'mois de décembre : le 1er déc. à 0 h 30 dedans, le 30 nov. dehors');
    assert((await H('?gran=year&ref=2026-06-01')).body.shifts.length === 6 && (await H('?gran=year&ref=2025-06-01')).body.shifts.length === 0, 'année : 6 quarts en 2026, aucun en 2025 (période vide valide)');
    // Statut confirmé (paie validée)
    db.prepare("UPDATE capitale_shifts SET status = 'confirme', paidCents = 4400 WHERE timeEntryId = ?").run(e2);
    r = await H('?gran=week&ref=2026-12-16');
    assert(r.body.shifts.find((x) => x.timeEntryId === e2).status === 'confirmed' && r.body.shifts.find((x) => x.timeEntryId === e1).status === 'provisional', 'statut : confirmé après la paie, provisoire sinon');
    // Validation
    const bad = async (q) => (await H(q)).status === 400;
    assert(await bad('?gran=day') && await bad('?ref=abc') && await bad('?ref=2026-02-30') && await bad('?ref=1999-12-31') && await bad('?ref=2100-01-01') && await bad('?activityId=x') && await bad("?ref=2026-12-01'%20OR%201=1"), 'validation : période, date (2000 à 2099, calendrier réel) et activité invalides : 400');
    // Isolation entre comptes
    r = await o.c.get('/api/capitale/history?gran=year&ref=2026-06-01');
    assert(r.status === 200 && r.body.shifts.length === 0 && r.body.totals.length === 0 && (await o.c.get('/api/capitale/history?activityId=' + A1)).status === 404, 'isolation : un autre compte ne voit aucun quart et ne peut pas filtrer sur mon activité');
    // L'Historique du chrono garde tout : entrées non rémunérées et montants des quarts
    const hc = (await c.get('/api/history?period=month')).body;
    assert(JSON.stringify(hc).includes('Bénévolat') || JSON.stringify(hc).includes('"activityId":' + A3), 'Historique du chrono : l\'entrée non rémunérée y est toujours');
    r = await c.get('/api/capitale/shifts?from=2026-12-14&to=2026-12-20');
    assert(r.status === 200 && r.body.shifts.length === 3 && r.body.shifts.some((x) => x.timeEntryId === e1 && x.totalCents === 5400 + 1500 + 500), 'Historique du chrono : montants des quarts rémunérés inchangés (/capitale/shifts)');
    db.close();
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
