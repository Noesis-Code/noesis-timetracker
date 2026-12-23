// Test fonctionnel : Capitale lot 6 « Salarié » : retenues et net (arrondis), heures supplémentaires au-delà du seuil (semaine coupée par la période), congés payés,
// banque d'heures, prévision de la prochaine paie, net à la validation d'une paie, validation stricte (400), isolation entre comptes, export Loi 25.
// Aucun taux fiscal n'est prérempli : tout vient de l'utilisateur. Usage : node test/fonctionnel-capitale-salarie.js (serveur réel, données temporaires).
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, client, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
process.env.NOESIS_DATA_DIR = process.env.NOESIS_DATA_DIR || require('./lib/tmpdir').mkTmp('tmt-sal-');
const sal = require('../server/lib/capitale-salarie');

// ---- Calcul pur ----
const H = 3600;
assert(sal.pctOf(10000, 2000) === 2000 && sal.pctOf(333, 1000) === 33 && sal.pctOf(1, 5000) === 1 && sal.pctOf(1, 4999) === 0, 'retenue : pourcentage arrondi au centime le plus proche (0,5 vers le haut)');
let d = sal.deductionsOf(89440, [{ name: 'Impôt', bp: 2000 }, { name: 'Cotisations', bp: 725 }]);
assert(d[0].cents === 17888 && d[1].cents === 6484 && sal.deductionsOf(89440, []).length === 0, 'retenues : 20 % et 7,25 % de 894,40 $ (6 484,4 -> 6 484)');
d = sal.deductionsOf(1, [{ name: 'A', bp: 5000 }, { name: 'B', bp: 5000 }]);
assert(d[0].cents === 1 && d[1].cents === 0, 'retenues : jamais plus que le brut (1 c, deux fois 50 %)');
let am = sal.amountsOf({ wage: 10000, tip: 1000, extra: 0 }, [{ name: 'Impôt', bp: 1000 }]);
assert(am.net.wage === 9000 && am.net.tip === 900 && am.net.extra === 0 && am.net.total === 9900 && am.gross.total === 11000 && am.deductionsCents === 1100, 'net par type : retenue répartie au prorata, somme = brut - retenues');
am = sal.amountsOf({ wage: 3333, tip: 3333, extra: 3334 }, [{ name: 'X', bp: 3333 }]);
assert(am.net.wage + am.net.tip + am.net.extra === am.net.total && am.net.total === 10000 - am.deductionsCents && am.net.wage >= 0 && am.net.tip >= 0 && am.net.extra >= 0, 'net par type : le reliquat d’arrondi ne fait pas dériver la somme');
assert(sal.amountsOf({ wage: 5000, tip: 0, extra: 0 }, []).net.total === 5000, 'aucune retenue par défaut : net = brut');
assert(sal.overSeconds(36 * H, 8 * H, 40 * H) === 4 * H && sal.overSeconds(44 * H, 8 * H, 40 * H) === 8 * H && sal.overSeconds(0, 8 * H, 40 * H) === 0, 'heures supplémentaires : seulement les secondes au-delà du seuil de la semaine');
assert(sal.premiumOf(2000, 150, 2 * H) === 2000 && sal.premiumOf(1999, 133, 5400) === 990 && sal.premiumOf(2000, 100, 8 * H) === 0, 'prime d’heures supplémentaires : taux x (majoration - 1), arrondie au centime (989,505 -> 990)');
assert(sal.mondayOf('2026-11-01') === '2026-10-26' && sal.mondayOf('2026-11-02') === '2026-11-02' && sal.mondayOf('2026-11-08') === '2026-11-02', 'semaine du lundi au dimanche');

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'sal1'); const o = await newUser(s.base, 'sal2');
    const { c, activityId: A } = u;
    const SA = '/api/capitale/activities/' + A + '/salarie', BQ = '/api/capitale/activities/' + A + '/banque';
    assert((await client(s.base).get(SA)).status === 401 && (await client(s.base).post(BQ, {})).status === 401, 'salarié : session obligatoire');
    let r = await c.get(SA);
    assert(r.status === 200 && r.body.retenues.length === 0 && r.body.overtime.thresholdHours === null && r.body.overtime.multiplier === 1.5 && r.body.vacationPct === null && r.body.bank.balanceMinutes === 0, 'par défaut : aucune retenue, aucun seuil, taux majoré 1,5, aucun congé, banque vide');
    assert((await o.c.get(SA)).status === 404 && (await o.c.put(SA, { vacationPct: 4 })).status === 404 && (await o.c.post(BQ, { date: '2026-11-02', minutes: 60 })).status === 404, 'activité d’un autre compte : 404');
    // Validation stricte
    const bad = async (body) => (await c.put(SA, body)).status === 400;
    assert(await bad({ retenues: 'x' }) && await bad({ retenues: [{ name: '', pct: 5 }] }) && await bad({ retenues: [{ name: 'A', pct: -1 }] }) && await bad({ retenues: [{ name: 'A', pct: 101 }] })
      && await bad({ retenues: [{ name: 'A', pct: '5' }] }) && await bad({ retenues: [{ name: 'A', pct: null }] }) && await bad({ retenues: [{ name: 'A', pct: 5.123 }] }) && await bad({ retenues: [{ name: 'x'.repeat(41), pct: 5 }] }), 'retenues invalides refusées (nom, pourcentage hors 0 à 100, texte, trop de décimales)');
    assert(await bad({ retenues: [{ name: 'A', pct: 60 }, { name: 'B', pct: 41 }] }) && await bad({ retenues: Array.from({ length: 11 }, (_, i) => ({ name: 'R' + i, pct: 1 })) }), 'total des retenues > 100 % ou plus de 10 retenues refusés');
    assert(await bad({ overtimeThresholdHours: 0 }) && await bad({ overtimeThresholdHours: 200 }) && await bad({ overtimeThresholdHours: 'abc' }) && await bad({ overtimeMultiplier: 0.9 })
      && await bad({ overtimeMultiplier: 6 }) && await bad({ overtimeMultiplier: 1.234 }) && await bad({ overtimeMultiplier: '1.5' }) && await bad({ vacationPct: 101 }) && await bad({ vacationPct: -2 }) && await bad({ vacationPct: 'x' }), 'seuil, taux majoré et congés invalides refusés');
    assert((await c.get(SA)).body.retenues.length === 0, 'une demande refusée ne change rien');
    r = await c.put(SA, { retenues: [{ name: ' Impôt ', pct: 20 }, { name: 'Cotisations', pct: 7.25 }], overtimeThresholdHours: 40, overtimeMultiplier: 1.5, vacationPct: 4 });
    assert(r.status === 200 && r.body.retenues.length === 2 && r.body.retenues[0].name === 'Impôt' && r.body.retenues[1].pct === 7.25 && r.body.overtime.thresholdHours === 40 && r.body.vacationPct === 4, 'réglages enregistrés (pourcentages à 2 décimales)');
    r = await c.put(SA, { vacationPct: null, overtimeThresholdHours: null });
    assert(r.body.vacationPct === null && r.body.overtime.thresholdHours === null && r.body.retenues.length === 2, 'seuil et congés retirables, retenues conservées');
    await c.put(SA, { overtimeThresholdHours: 40, vacationPct: 4 });
    // Quarts : semaine du 26 oct. au 1er nov. (45 h) et semaine du 2 au 8 nov. (42 h) ; 20,00 $/h
    await c.put('/api/capitale/activities/' + A, { enabled: true, hourlyCents: 2000 });
    const db2 = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    db2.prepare("UPDATE capitale_activities SET sinceDate = '2000-01-01'").run(); db2.close(); // les tests créent des quarts passés (limite de saisie levée côté serveur)
    const at = (day, hours) => ({ activityId: A, startTime: day + 'T13:00:00.000Z', endTime: new Date(Date.parse(day + 'T13:00:00.000Z') + hours * H * 1000).toISOString() });
    for (const [day, h] of [['2026-10-26', 10], ['2026-10-27', 10], ['2026-10-28', 10], ['2026-10-29', 10], ['2026-11-01', 5], ['2026-11-02', 8], ['2026-11-03', 8], ['2026-11-04', 8], ['2026-11-05', 8], ['2026-11-06', 10]]) {
      const x = await c.post('/api/history', at(day, h)); if (x.status >= 300) throw new Error('quart refusé ' + day + ' ' + JSON.stringify(x.body));
    }
    r = await c.get('/api/capitale/revenue?gran=week&ref=2026-11-04');
    let b = r.body.blocks[0];
    assert(r.status === 200 && b.wageCents === 84000 && b.overtimeCents === 2000 && b.vacationCents === 3440 && b.totalCents === 89440 && b.grossCents === 89440, 'revenu semaine : 42 h = 840,00 $ + 20,00 $ de majoration + 4 % de congés = brut 894,40 $');
    assert(b.hasDeductions && b.deductionsCents === 17888 + 6484 && b.netCents === 89440 - 17888 - 6484 && b.netCents === 65068, 'revenu semaine : retenues 20 % et 7,25 % -> net 650,68 $');
    r = await c.get('/api/capitale/revenue?gran=week&ref=2026-10-30');
    b = r.body.blocks[0];
    assert(b.wageCents === 90000 && b.overtimeCents === 5000 && b.vacationCents === 3800 && b.totalCents === 98800, 'revenu semaine : 45 h = 5 h à 1,5 (majoration 50,00 $), congés 4 % de 950,00 $');
    r = await c.get('/api/capitale/revenue?gran=month&ref=2026-11-15');
    b = r.body.blocks[0];
    assert(b.wageCents === 5 * 2000 + 84000 && b.overtimeCents === 5000 + 2000 && b.vacationCents === 600 + 3440 && b.totalCents === 94000 + 7000 + 4040, 'revenu mois : la semaine coupée par le 1er novembre garde son cumul (le 1er nov. = 5 h au-delà du seuil)');
    assert(b.netCents === b.totalCents - sal.deductionsOf(b.totalCents, [{ name: 'a', bp: 2000 }, { name: 'b', bp: 725 }]).reduce((t, x) => t + x.cents, 0) && b.deductionsCents > 0, 'revenu mois : net = brut - retenues du brut de la période');
    // Salaire corrigé à la main : pas de majoration, les heures comptent quand même
    const list = (await c.get('/api/capitale/shifts?from=2026-11-06&to=2026-11-06')).body.shifts;
    await c.put('/api/capitale/shifts/' + list[0].timeEntryId, { wageCents: 20000 });
    b = (await c.get('/api/capitale/revenue?gran=week&ref=2026-11-04')).body.blocks[0];
    assert(b.overtimeCents === 0 && b.wageCents === 84000 && b.vacationCents === Math.round(0.04 * 84000), 'salaire corrigé à la main : aucune majoration, congés sur le salaire saisi');
    await c.put('/api/capitale/shifts/' + list[0].timeEntryId, { wageCents: null });
    // Sans réglage : rien ne change (autre activité)
    const N = (await c.post('/api/activities', { name: 'Neutre' })).body.id;
    await c.put('/api/capitale/activities/' + N, { enabled: true, hourlyCents: 1000 });
    const d3 = new DatabaseSync(path.join(s.dir, 'noesis.db')); d3.prepare("UPDATE capitale_activities SET sinceDate = '2000-01-01'").run(); d3.close();
    await c.post('/api/history', { activityId: N, startTime: '2026-11-07T13:00:00.000Z', endTime: '2026-11-07T21:00:00.000Z' });
    b = (await c.get('/api/capitale/revenue?gran=week&ref=2026-11-04&activityId=' + N)).body.blocks[0];
    assert(b.totalCents === 8000 && b.overtimeCents === 0 && b.vacationCents === 0 && b.netCents === 8000 && b.deductionsCents === 0 && !b.hasDeductions, 'sans réglage Salarié : brut = net, aucune majoration ni congé');
    // Banque d'heures
    assert((await c.post(BQ, { date: '2026-11-02', minutes: 90, note: 'Heures de la semaine' })).status === 200, 'banque : entrée enregistrée');
    r = await c.post(BQ, { date: '2026-11-09', minutes: -30 });
    assert(r.body.bank.balanceMinutes === 60 && r.body.bank.entries.length === 2, 'banque : solde = entrées - sorties (+1 h 30 puis -30 min = +1 h)');
    const badB = async (body) => (await c.post(BQ, body)).status === 400;
    assert(await badB({ date: '2026-02-30', minutes: 60 }) && await badB({ date: 'hier', minutes: 60 }) && await badB({ date: '2026-11-02', minutes: 0 }) && await badB({ date: '2026-11-02', minutes: 1.5 })
      && await badB({ date: '2026-11-02', minutes: '60' }) && await badB({ date: '2026-11-02', minutes: 1e9 }) && await badB({ date: '2026-11-02', minutes: 60, note: 'x'.repeat(61) }), 'banque : date, durée ou note invalides refusées');
    const eid = r.body.bank.entries[0].id;
    assert((await o.c.del('/api/capitale/activities/' + A + '/banque/' + eid)).status === 404 && (await c.del('/api/capitale/activities/' + A + '/banque/999999')).status === 404, 'banque : suppression d’un autre compte ou d’une entrée inconnue, 404');
    r = await c.del('/api/capitale/activities/' + A + '/banque/' + eid);
    assert(r.status === 200 && r.body.bank.balanceMinutes === 90 && r.body.bank.entries.length === 1, 'banque : entrée supprimée, solde recalculé');
    // Prévision de la prochaine paie : heures déjà faites x taux (+ pourboires) + congés, puis retenues
    const F = (await c.post('/api/activities', { name: 'Prévision' })).body.id;
    await c.put('/api/capitale/activities/' + F, { enabled: true, hourlyCents: 3000, tipsOn: true, tipMode: 'total' });
    await c.put('/api/capitale/activities/' + F + '/salarie', { retenues: [{ name: 'Impôt', pct: 10 }], vacationPct: 5 });
    const tomorrow = new Date(Date.now() + 36 * H * 1000).toISOString().slice(0, 10);
    const now = Date.now(), iso = (t) => new Date(t).toISOString();
    const pf = (await c.post('/api/history', { activityId: F, startTime: iso(now - 4 * H * 1000), endTime: iso(now - 2 * H * 1000) })).body.id;
    await c.put('/api/capitale/shifts/' + pf + '/amounts', { tipInputCents: 1000 });
    r = await c.get('/api/capitale/revenue?gran=year&activityId=' + F);
    assert(Array.isArray(r.body.forecast) && r.body.forecast.length === 0, 'prévision : sans fréquence de paie configurée, aucune estimation');
    await c.put('/api/capitale/activities/' + F + '/paie', { mode: 'dates', dates: [tomorrow] });
    r = await c.get('/api/capitale/revenue?gran=year&activityId=' + F);
    const fc = r.body.forecast[0];
    assert(r.body.forecast.length === 1 && fc.activityId === F && fc.payDate === tomorrow && fc.grossCents === 6000 + 300 + 1000 && fc.deductionsCents === 730 && fc.netCents === 6570 && fc.hasDeductions, 'prévision : 2 h x 30,00 $ + congés 5 % + pourboire 10,00 $ = brut 73,00 $, retenue 10 % -> net 65,70 $');
    r = await c.get('/api/capitale/revenue?gran=year');
    assert(r.body.forecast.every((x) => x.activityId !== A), 'prévision : une activité sans paie configurée n’apparaît pas');
    assert((await o.c.get('/api/capitale/revenue?gran=year')).status === 200 && (await o.c.get('/api/capitale/revenue?gran=year')).body.forecast.length === 0, 'prévision : isolée par compte');
    // Net à la validation d'une paie : le brut se répartit en NET, brut et retenues restent figés
    const P = (await c.post('/api/activities', { name: 'Paie nette' })).body.id;
    await c.put('/api/capitale/activities/' + P, { enabled: true, hourlyCents: 2000, tipsOn: true, tipMode: 'total' });
    await c.put('/api/capitale/activities/' + P + '/salarie', { retenues: [{ name: 'Impôt', pct: 10 }] });
    const pe = (await c.post('/api/history', { activityId: P, startTime: iso(now - 30 * H * 1000), endTime: iso(now - 25 * H * 1000) })).body.id;
    await c.put('/api/capitale/shifts/' + pe + '/amounts', { tipInputCents: 1000 });
    const pd = (await c.get('/api/capitale/shifts/' + pe)).body.date;
    await c.put('/api/capitale/activities/' + P + '/paie', { mode: 'dates', dates: [pd] });
    const pr = await c.get('/api/capitale/payouts?today=' + pd);
    const po = pr.body.payouts.find((x) => x.activityId === P);
    assert(po && po.grossCents === 11000 && po.deductionsCents === 1100 && po.deductions[0].name === 'Impôt' && po.totals.wage === 9000 && po.totals.tip === 900 && po.totals.total === 9900, 'paie : brut 110,00 $, retenue 11,00 $, montants à répartir NETS (90,00 $ + 9,00 $)');
    const L = (kind, dest, amountCents) => ({ kind, dest, amountCents, units: null });
    const V = (lines) => c.put('/api/capitale/payouts/' + po.id + '/validate?today=' + pd, { lines, nextPayDate: new Date(Date.parse(pd) + 14 * 86400000).toISOString().slice(0, 10) });
    assert((await V([L('wage', 'bank', 10000), L('tip', 'cash', 1000)])).status === 400, 'paie : répartir le brut au lieu du net -> « Montant erroné »');
    r = await V([L('wage', 'bank', 9000), L('tip', 'cash', 900)]);
    assert(r.status === 200 && r.body.status === 'confirmed' && r.body.grossCents === 11000 && r.body.deductionsCents === 1100 && r.body.totals.total === 9900, 'paie : validée sur le net, brut et retenues figés');
    await c.put('/api/capitale/activities/' + P + '/salarie', { retenues: [{ name: 'Impôt', pct: 50 }] });
    r = await c.get('/api/capitale/payouts/' + po.id);
    assert(r.body.grossCents === 11000 && r.body.deductionsCents === 1100 && r.body.totals.total === 9900, 'paie validée : un changement de retenue ne réécrit pas le passé');
    const acc = (await c.get('/api/patrimoine')).body.accounts;
    assert(acc.find((a) => a.name === 'Compte bancaire').valueCents === 9000 && acc.find((a) => a.name === 'Cash').valueCents === 900, 'paie : le Patrimoine reçoit le NET');
    // Export Loi 25
    const ex = (await c.get('/api/profile/' + u.id + '/export')).body;
    if (ex && ex.capitale) assert(ex.capitale.salarie.length >= 2 && ex.capitale.banqueHeures.length === 1 && ex.capitale.payouts.some((p) => p.grossCents === 11000 && /Impôt/.test(p.deductions || '')), 'export : réglages Salarié, banque d’heures, brut et retenues des paies');
    const exo = (await o.c.get('/api/profile/' + o.id + '/export')).body;
    if (exo && exo.capitale) assert(exo.capitale.salarie.length === 0 && exo.capitale.banqueHeures.length === 0, 'export : l’autre compte ne voit rien de ces données');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
