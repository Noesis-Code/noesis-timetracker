// Test fonctionnel : Comptabilité, lot 9 « Budget et prévisions » (Projet) : budget par catégorie et par mois, moyenne des 3 mois, mois précédent, prévu contre réel (écart en $ et en %),
// trésorerie prévue sur 8 semaines (factures à recevoir et en retard, charges récurrentes détectées, budget restant du mois), seuil de rentabilité (avec et sans données, marque fixe / variable),
// isolation entre comptes, validation stricte (400), Comptabilité éteinte (403), mois sans données, limites de mois au fuseau America/Toronto, export Loi 25.
// Les chiffres du journal sont dans le passé (2026-09 à 2026-12) ; les prévisions sont calculées avec un « aujourd'hui » injecté (2026-12-15) pour un résultat qui ne dépend pas de l'horloge.
// Usage : node test/fonctionnel-compta-budget.js (serveur réel, données temporaires).
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    process.env.NOESIS_DATA_DIR = s.dir; // les calculs « aujourd'hui injecté » lisent la même base que le serveur (lecture seule ici)
    const B = require('../server/lib/compta-budget');
    const u = await newUser(s.base, 'bud1'), o = await newUser(s.base, 'bud2');
    const c = u.c, A = u.activityId, OA = o.activityId;
    const q = (p, aid) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + (aid || A);
    const put = (body, who) => (who || c).put('/api/compta/budget', Object.assign({ activityId: A, month: '2026-12' }, body));
    const entry = (cc, aid, b) => cc.post('/api/compta/entries', Object.assign({ activityId: aid, type: 'chg', category: '6100', taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: true, receipt: false }, b));
    const cat = (r, a) => r.categories.find((x) => x.account === a);

    // ----- Accès -----
    assert((await client(s.base).get(q('budget?month=2026-12'))).status === 401, 'sans session : 401');
    assert((await c.get('/api/compta/budget?month=2026-12')).status === 400, 'activityId absent : 400');
    assert((await c.get(q('budget?month=2026-12', OA))).status === 403 && (await c.get(q('treasury', OA))).status === 403 && (await c.get(q('breakeven', OA))).status === 403, "activité d'un autre compte : 403");
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: false });
    const off = [(await c.get(q('budget?month=2026-12'))).status, (await put({ lines: [{ account: '6100', cents: 1 }] })).status, (await c.get(q('treasury'))).status, (await c.get(q('breakeven'))).status,
      (await c.put('/api/compta/breakeven/mark', { activityId: A, account: '6100', kind: 'fixe' })).status];
    assert(off.every((x) => x === 403), 'Comptabilité éteinte : 403 partout (' + off.join(',') + ')');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + OA, { userId: o.id, comptaOn: true });

    // ----- Mois sans données -----
    const empty = (await c.get(q('budget?month=2030-05'))).body;
    assert(empty.month === '2030-05' && empty.avgMonths === 0 && empty.hasBudget === false && empty.hasPrevBudget === false && empty.categories.map((x) => x.account).join() === '4000,6100,6200,6300,6400,6500', 'mois sans données : 6 catégories (ventes + charges), aucun budget');
    assert(empty.categories.every((x) => x.budget === 0 && x.actual === 0 && x.avg3 === 0 && x.gap === 0 && x.gapPct === null && x.position === 'on'), 'mois sans données : tout à zéro, écart en % absent');
    const tre0 = (await c.get(q('treasury'))).body;
    assert(tre0.empty === true && tre0.estimate === true && tre0.bank === 0 && tre0.weeks.length === 8 && tre0.weeks.every((w) => w.inflow === 0 && w.outflow === 0 && w.balance === 0), 'trésorerie sans écriture : vide, 8 semaines à zéro, marquée estimation');
    const be0 = (await c.get(q('breakeven'))).body;
    assert(be0.threshold === null && be0.reason === 'no_data' && be0.months === 0 && be0.estimate === true, 'seuil sans données : aucun chiffre, raison « no_data »');

    // ----- Journal de démonstration (Projet) : loyer récurrent, assurance 2 mois sur 3, ventes par factures -----
    const mk = async (b) => { const r = await entry(c, A, b); if (r.status !== 200) throw new Error('saisie refusée : ' + JSON.stringify(r.body)); return r.body; };
    for (const m of ['2026-09', '2026-10', '2026-11', '2026-12']) await mk({ date: m + '-05', supplier: 'Propriétaire', category: '6100', amount: 100000 });
    await mk({ date: '2026-09-20', type: 'chg', supplier: 'Assurances ABC', category: '6300', amount: 20000, paid: false });
    await mk({ date: '2026-10-20', type: 'chg', supplier: 'Assurances ABC', category: '6300', amount: 25000, paid: false });
    await mk({ date: '2026-11-20', type: 'chg', supplier: 'Assurances ABC', category: '6300', amount: 20000, paid: false });
    await mk({ date: '2026-11-12', type: 'chg', supplier: 'Hydro', category: '6200', amount: 8000 });
    await mk({ date: '2026-09-10', type: 'ach', supplier: 'Papeterie', category: '6400', amount: 5000 });
    await mk({ date: '2026-10-10', type: 'ach', supplier: 'Papeterie', category: '6400', amount: 7000 });
    await mk({ date: '2026-11-10', type: 'ach', supplier: 'Papeterie', category: '6400', amount: 9000 });
    const cl = (await c.post('/api/compta/clients', { activityId: A, name: 'Client Un' })).body;
    const inv = async (date, due, amount, pay) => {
      const d = await c.post('/api/compta/factures', { activityId: A, clientId: cl.id, date, dueDate: due, taxMode: 'detaxe', notes: '', lines: [{ description: 'Service', qty: 1, unit: amount }] });
      const e = await c.post('/api/compta/factures/' + d.body.id + '/emettre', { activityId: A });
      if (e.status !== 200) throw new Error('émission refusée : ' + JSON.stringify(e.body));
      if (pay) await c.post('/api/compta/factures/' + d.body.id + '/payer', { activityId: A, date: pay });
      return e.body;
    };
    for (const m of ['2026-09', '2026-10', '2026-11']) await inv(m + '-10', m + '-25', 300000, m + '-10');
    await inv('2026-12-01', '2026-12-10', 50000);   // en retard au 15 déc. : comptée dans la semaine 1
    await inv('2026-12-10', '2026-12-24', 120000);  // à recevoir le 24 déc. : semaine 2
    await inv('2026-12-12', '2027-03-01', 70000);   // échéance hors des 8 semaines : ignorée
    const x = await inv('2026-12-03', '2026-12-20', 33000); await c.post('/api/compta/factures/' + x.id + '/annuler', { activityId: A }); // annulée : jamais comptée

    // ----- Budget : saisie, moyenne des 3 mois, mois précédent, prévu contre réel -----
    const v0 = (await c.get(q('budget?month=2026-12'))).body;
    assert(v0.avgMonths === 3 && cat(v0, '6100').avg3 === 100000 && cat(v0, '6300').avg3 === 21667 && cat(v0, '6200').avg3 === 2667 && cat(v0, '6400').avg3 === 7000 && cat(v0, '4000').avg3 === 300000, 'moyenne des 3 mois précédents calculée du journal (arrondie au cent)');
    assert(cat(v0, '6100').actual === 100000 && cat(v0, '4000').actual === 240000 && cat(v0, '6300').actual === 0, 'réel du mois calculé du journal (ventes nettes de la facture annulée)');
    assert((await put({ month: '2026-11', lines: [{ account: '6200', cents: 5000 }, { account: '6400', cents: 9000 }] })).status === 200, 'budget de novembre enregistré');
    const nov = (await c.get(q('budget?month=2026-11'))).body;
    assert(cat(nov, '6200').gap === 3000 && cat(nov, '6200').gapPct === 60 && cat(nov, '6200').position === 'above', 'prévu contre réel : 8 000 $ réel vs 5 000 $ prévu = +3 000 $ (+60 %), au-dessus du budget');
    assert(cat(nov, '6400').gap === 0 && cat(nov, '6400').position === 'on' && cat(nov, '6400').gapPct === 0, 'prévu contre réel : égal au budget');
    const w = await put({ lines: [{ account: '6100', cents: 100000 }, { account: '6300', cents: 20000 }, { account: '6400', cents: 30000 }, { account: '4000', cents: 400000 }] });
    assert(w.status === 200 && cat(w.body, '6400').budget === 30000 && w.body.hasBudget && w.body.hasPrevBudget && cat(w.body, '6200').prevBudget === 5000 && cat(w.body, '6400').prevBudget === 9000, 'budget de décembre enregistré ; le budget du mois précédent est proposé');
    assert(cat(w.body, '4000').gap === -160000 && cat(w.body, '4000').gapPct === -40 && cat(w.body, '4000').position === 'below' && cat(w.body, '6400').gapPct === -100 && cat(w.body, '6100').position === 'on', 'écart en $ et en % ; au-dessus / sous le budget');
    assert(w.body.totals.chargeBudget === 150000 && w.body.totals.revenueBudget === 400000 && w.body.totals.resultBudget === 250000 && w.body.totals.chargeActual === 100000 && w.body.totals.resultActual === 140000, 'totaux produits, charges et résultat (prévu et réel)');
    assert((await put({ lines: [{ account: '6400', cents: 0 }] })).body.categories.find((y) => y.account === '6400').budget === 0, '0 retire le budget de la catégorie');
    await put({ lines: [{ account: '6400', cents: 30000 }] });
    const lock = await c.put('/api/compta/months/2026-11/lock', { activityId: A, locked: true });
    assert(lock.status === 200 && (await put({ month: '2026-11', lines: [{ account: '6200', cents: 6000 }] })).status === 200, 'un budget se modifie même dans un mois verrouillé (ce n’est pas une écriture)');
    await c.put('/api/compta/months/2026-11/lock', { activityId: A, locked: false });
    // saisie annulée : le réel la retire
    const tmp = await mk({ date: '2026-06-10', supplier: 'Test annulation', category: '6200', amount: 4000 });
    assert(cat((await c.get(q('budget?month=2026-06'))).body, '6200').actual === 4000, 'réel du mois avant annulation');
    await c.post('/api/compta/entries/' + tmp.id + '/cancel', { activityId: A });
    assert(cat((await c.get(q('budget?month=2026-06'))).body, '6200').actual === 0, 'saisie annulée : le réel revient à 0 (l’écriture inverse s’annule d’elle-même)');
    // pas de mois de données avant le premier mois : la moyenne ne compte que les mois qui existent
    const v07 = (await c.get(q('budget?month=2026-07'))).body;
    assert(v07.avgMonths === 1 && cat(v07, '6200').avg3 === 0, 'moyenne : seuls les mois depuis la première saisie comptent (juin seulement : 1 mois)');

    // ----- Validation stricte (400) -----
    const badB = async (patch, label) => assert((await put(patch)).status === 400, 'refusé : ' + label);
    const L = (a, cents) => ({ lines: [{ account: a, cents }] });
    await badB({ month: '2026-13' }, 'mois 13'); await badB({ month: '2026-1' }, 'mois court'); await badB({ month: undefined }, 'mois absent'); await badB({ month: '1999-12' }, 'mois avant 2000'); await badB({ month: 202612 }, 'mois nombre');
    await badB({ lines: undefined }, 'lignes absentes'); await badB({ lines: [] }, 'aucune ligne'); await badB({ lines: 'x' }, 'lignes texte'); await badB({ lines: [null] }, 'ligne nulle');
    await badB(L('9999', 100), 'compte inconnu'); await badB(L('1010', 100), 'compte de bilan (Banque)'); await badB(L('__proto__', 100), 'compte « __proto__ »'); await badB(L('toString', 100), 'compte « toString »'); await badB(L(6100, 100), 'compte nombre');
    await badB(L('6100', -1), 'montant négatif'); await badB(L('6100', 10.5), 'montant décimal'); await badB(L('6100', '100'), 'montant texte'); await badB(L('6100', null), 'montant nul'); await badB(L('6100', 1000000001), 'montant au-dessus du plafond');
    await badB({ lines: [{ account: '6100', cents: 1 }, { account: '6100', cents: 2 }] }, 'catégorie en double');
    await badB({ lines: Array.from({ length: 41 }, () => ({ account: '6100', cents: 1 })) }, '41 lignes');
    assert((await c.get(q('budget'))).status === 400 && (await c.get(q('budget?month=2026-00'))).status === 400, 'lecture sans mois ou mois invalide : 400');
    assert(cat((await c.get(q('budget?month=2026-12'))).body, '6100').budget === 100000, 'les refus ne changent rien au budget');
    const mk0 = (kind, account) => c.put('/api/compta/breakeven/mark', { activityId: A, account: account || '6100', kind });
    assert((await mk0('autre')).status === 400 && (await mk0(undefined)).status === 400 && (await mk0('fixe', '4000')).status === 400 && (await mk0('fixe', '1010')).status === 400 && (await mk0('fixe', '__proto__')).status === 400, 'marque invalide : 400 (type inconnu, produit, bilan)');

    // ----- Isolation entre comptes -----
    const ob = (await o.c.get(q('budget?month=2026-12', OA))).body;
    assert(ob.hasBudget === false && cat(ob, '6100').actual === 0 && cat(ob, '4000').actual === 0, "un autre compte ne voit ni le budget ni le réel de mon activité");
    assert((await o.c.put('/api/compta/budget', { activityId: OA, month: '2026-12', lines: [{ account: '6100', cents: 7 }] })).status === 200 && cat((await c.get(q('budget?month=2026-12'))).body, '6100').budget === 100000, 'son budget ne touche pas le mien');
    assert((await o.c.get(q('budget?month=2026-12', A))).status === 403 && (await o.c.put('/api/compta/budget', { activityId: A, month: '2026-12', lines: [{ account: '6100', cents: 7 }] })).status === 403 && (await o.c.put('/api/compta/breakeven/mark', { activityId: A, account: '6100', kind: 'fixe' })).status === 403, 'mon activité lui est fermée en lecture et en écriture (403)');
    assert((await o.c.get(q('treasury', OA))).body.bank === 0 && (await o.c.get(q('breakeven', OA))).body.reason === 'no_data', 'trésorerie et seuil de l’autre compte : rien de ma comptabilité');

    // ----- Trésorerie prévue (aujourd'hui injecté : 2026-12-15) -----
    const TODAY = '2026-12-15';
    const tr = B.treasury(u.id, A, TODAY);
    assert(tr.bank === 471000 && tr.empty === false && tr.estimate === true, 'solde bancaire (1010) calculé du journal : 4 710 $');
    assert(tr.weeks.length === 8 && tr.weeks[0].from === '2026-12-15' && tr.weeks[0].to === '2026-12-21' && tr.weeks[7].from === '2027-02-02' && tr.weeks[7].to === '2027-02-08', '8 semaines à partir d’aujourd’hui');
    assert(tr.weeks[0].inflow === 50000 && tr.overdue.cents === 50000 && tr.overdue.count === 1, 'facture en retard : comptée aujourd’hui (semaine 1)');
    assert(tr.weeks[1].inflow === 120000 && tr.weeks.reduce((a, x2) => a + x2.inflow, 0) === 170000, 'facture à recevoir : à son échéance ; hors des 8 semaines et annulée : ignorées');
    assert(tr.recurring.length === 2 && tr.recurring.some((r) => r.label === 'Propriétaire' && r.cents === 100000 && r.day === 5) && tr.recurring.some((r) => r.label === 'Assurances ABC' && r.cents === 20000 && r.day === 20), 'charges récurrentes : même description et montant sur ≥ 2 des 3 derniers mois (Hydro, Papeterie : non)');
    assert(tr.budgetRemaining === 30000, 'budget restant du mois : fournitures 300 $ (loyer déjà passé, assurance couverte par la récurrente)');
    assert(tr.weeks.map((x2) => x2.outflow).join() === '32352,12353,5295,100000,0,20000,0,100000', 'sorties par semaine : récurrentes (loyer du 5, assurance du 20) + budget restant réparti par jour');
    assert(tr.weeks.map((x2) => x2.balance).join() === '488648,596295,591000,491000,491000,471000,471000,371000', 'solde projeté semaine après semaine');
    assert(tr.lowest.cents === 371000 && tr.lowest.week === 7 && tr.lowest.from === '2027-02-02', 'solde le plus bas : 3 710 $, semaine 8');
    // le loyer de décembre est déjà passé : pas recompté ce mois-ci (aucune sortie le 5 déc.) ; l'assurance du 20 déc. l'est
    assert(tr.weeks[0].outflow - 12352 === 20000, 'assurance du 20 déc. dans la semaine 1, loyer de décembre non recompté');
    const http = (await c.get(q('treasury'))).body;
    assert(http.weeks.length === 8 && http.estimate === true && typeof http.bank === 'number' && http.empty === false, 'la route renvoie la même structure (horloge réelle)');
    // limite de mois : dernier jour du mois (tout le budget restant tombe ce jour-là) et premier jour
    await put({ month: '2026-11', lines: [{ account: '6400', cents: 12000 }] });
    const last = B.treasury(u.id, A, '2026-11-30');
    assert(last.budgetMonths[0].month === '2026-11' && last.budgetMonths[0].cents === 3000 && last.weeks[0].outflow >= 3000 && last.today === '2026-11-30', 'dernier jour du mois : le budget restant de novembre (12 000 - 9 000 de réel = 3 000 cents) tombe ce jour-là');
    const first = B.treasury(u.id, A, '2026-12-01');
    assert(first.budgetRemaining === 30000 && first.weeks[0].from === '2026-12-01', 'premier jour du mois : le budget de décembre s’applique en entier');
    await put({ month: '2026-11', lines: [{ account: '6400', cents: 9000 }, { account: '6200', cents: 6000 }] });

    // ----- Prévu contre réel dans Résultats (24 déc. 2026) : /api/compta/budget-vs-actual, mêmes calculs que la page Budget -----
    const bva = async (qs, aid, who) => (await (who || c).get(q('budget-vs-actual?' + qs, aid))).body;
    const rn = await bva('gran=month&ref=2026-11-15');
    assert(rn.estimate === true && rn.months === 1 && rn.categories.map((x) => x.account).join() === '6200,6400' && rn.categories[0].budget === 6000 && rn.categories[0].actual === 8000 && rn.categories[0].gap === 2000 && rn.categories[0].gapPct === 33 && rn.categories[0].position === 'above' && rn.categories[1].gap === 0 && rn.categories[1].position === 'on', 'Résultats, novembre : seules les charges budgétées, prévu 60 $ / réel 80 $ = +20 $ (+33 %) ; fournitures à égalité');
    assert(rn.totals.budget === 15000 && rn.totals.actual === 17000 && rn.totals.gap === 2000 && rn.totals.gapPct === 13, 'Résultats, novembre : totaux des charges budgétées');
    const nv = (await c.get(q('budget?month=2026-11'))).body;
    assert(rn.categories.every((x) => cat(nv, x.account).budget === x.budget && cat(nv, x.account).actual === x.actual && cat(nv, x.account).gap === x.gap), 'mêmes chiffres que la page Budget (une seule logique)');
    const rd = await bva('month=2026-12');
    assert(rd.categories.map((x) => x.account).join() === '6100,6300,6400' && cat(rd, '6300').gap === -20000 && cat(rd, '6300').position === 'below' && cat(rd, '6400').gapPct === -100 && !cat(rd, '4000') && rd.totals.budget === 150000 && rd.totals.actual === 100000 && rd.totals.gap === -50000, 'Résultats, décembre : écarts exacts, ventes exclues');
    const ry = await bva('gran=year&ref=2026-06-01');
    assert(ry.months === 12 && cat(ry, '6200').budget === 6000 && cat(ry, '6100').budget === 100000 && ry.totals.budget === 165000, 'Résultats, année : somme des mois entiers budgétés');
    assert((await bva('gran=week&ref=2026-11-15')).categories.length === 0 && (await bva('gran=day&ref=2026-11-15')).categories.length === 0 && (await bva('gran=month&ref=2026-08-10')).categories.length === 0, 'sans mois entier ou sans budget : aucune catégorie (le bloc n’apparaît pas)');
    const ro = await bva('gran=month&ref=2026-12-10', OA, o.c);
    assert(ro.categories.length === 1 && ro.categories[0].account === '6100' && ro.categories[0].budget === 7 && ro.categories[0].actual === 0 && cat(rd, '6100').budget === 100000, 'autre compte : son seul budget (7 cents), ni le mien ni mon réel');
    assert((await c.get(q('budget-vs-actual?gran=month&ref=2026-12-10', OA))).status === 403 && (await c.get('/api/compta/budget-vs-actual?gran=month&ref=2026-12-10')).status === 400 && (await c.get(q('budget-vs-actual?gran=mois&ref=2026-12-10'))).status === 400 && (await client(s.base).get(q('budget-vs-actual?month=2026-12'))).status === 401, 'prévu contre réel : 403 autre activité, 400 sans activité ou période invalide, 401 sans session');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: false });
    assert((await c.get(q('budget-vs-actual?month=2026-12'))).status === 403, 'Comptabilité éteinte : 403');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });

    // ----- Trésorerie avec le budget des mois suivants : pas de double compte (aujourd'hui injecté : 2026-12-15) -----
    const e = await newUser(s.base, 'bud5'); await e.c.put('/api/activities/' + e.activityId, { userId: e.id, comptaOn: true });
    const E = e.activityId, pe = (m, lines) => e.c.put('/api/compta/budget', { activityId: E, month: m, lines });
    const ent = async (b) => { const r = await entry(e.c, E, Object.assign({ type: 'ach', paid: false }, b)); if (r.status !== 200) throw new Error('saisie refusée : ' + JSON.stringify(r.body)); };
    await pe('2026-12', [{ account: '6400', cents: 60000 }, { account: '6200', cents: 30000 }, { account: '4000', cents: 900000 }]);
    await pe('2027-01', [{ account: '6400', cents: 31000 }, { account: '6200', cents: 10000 }, { account: '4000', cents: 900000 }]);
    await pe('2027-03', [{ account: '6400', cents: 99000 }]); // hors des 8 semaines : ignoré
    await ent({ date: '2026-12-02', supplier: 'Papeterie A', category: '6400', amount: 10000, dueDate: '2027-01-10' }); // saisie en décembre (déjà dans le réel de décembre), à payer en janvier
    await ent({ date: '2026-11-20', supplier: 'Papeterie B', category: '6400', amount: 5000, dueDate: '2027-01-10' });       // saisie en novembre, à payer en janvier : déduite du budget de janvier
    const te = B.treasury(e.id, E, '2026-12-15');
    const mDec = te.budgetMonths.find((x) => x.month === '2026-12'), mJan = te.budgetMonths.find((x) => x.month === '2027-01');
    assert(mDec.cents === 80000 && mJan.cents === 26000 && te.budgetMonths.length === 3 && te.budgetMonths[2].cents === 0 && te.budgetRemaining === 106000, 'budget des mois à venir : décembre 600 - 100 déjà réalisés + 300 = 800 $ ; janvier 310 - 100 - 50 déjà dus (achats à payer) + 100 = 260 $');
    assert(te.weeks.reduce((a2, w2) => a2 + w2.budget, 0) === 106000 && te.weeks.every((w2) => w2.budget >= 0 && w2.budget <= w2.outflow) && te.weeks.reduce((a2, w2) => a2 + w2.inflow, 0) === 0, 'toutes les semaines : budget estimé réparti sur les jours restants, jamais de ventes prévues à partir du budget (entrées à 0)');
    const out = te.weeks.reduce((a2, w2) => a2 + w2.outflow, 0);
    assert(out === 106000 + 15000, 'sorties totales = budget estimé 1 060 $ + achats à payer comptés une fois à leur échéance (150 $), pas deux');
    assert(te.weeks[0].budget === Math.floor(80000 * 7 / 17) && te.weeks[0].outflow === te.weeks[0].budget, 'semaine 1 : 7 jours sur 17 restants de décembre (répartition uniforme, au cent près)');
    const tj2 = B.treasury(e.id, E, '2027-01-20');
    assert(tj2.budgetMonths[0].month === '2027-01' && tj2.budgetMonths[0].cents === 26000 && te.weeks.every((w2) => Number.isInteger(w2.budget)), 'montants en cents entiers ; le mois courant est traité comme les suivants');
    const he = (await e.c.get(q('treasury', E))).body;
    assert(Array.isArray(he.budgetMonths) && he.weeks.every((w2) => typeof w2.budget === 'number') && he.estimate === true, 'la route renvoie budgetMonths et le budget estimé de chaque semaine');
    assert(B.treasury(o.id, OA, '2026-12-15').budgetRemaining === 7 && B.treasury(e.id, E, '2026-12-15').budgetRemaining === 106000, 'isolation : chaque compte ne voit que son budget (7 cents pour l’autre, 1 060 $ pour moi)');

    // ----- Seuil de rentabilité -----
    let be = B.breakeven(u.id, A, TODAY);
    assert(be.months === 3 && be.reason === null && be.salesAvg === 300000 && be.fixedMonthly === 121667 && be.variableAvg === 9667 && be.marginBp === 9678 && be.threshold === 125715, 'seuil : charges fixes 1 216,67 $ / marge 96,78 % = 1 257,15 $ par mois (3 derniers mois)');
    assert(be.currentSales === 240000 && be.reached === true && be.estimate === true, 'ventes du mois comparées au seuil');
    const fx = (a) => be.charges.find((y) => y.account === a);
    assert(fx('6100').fixed && fx('6100').detected && fx('6300').fixed && !fx('6200').fixed && !fx('6200').detected && !fx('6400').fixed && fx('6100').mark === null, 'défaut : détection automatique (récurrente = fixe, le reste = variable)');
    assert((await c.put('/api/compta/breakeven/mark', { activityId: A, account: '6300', kind: 'variable' })).status === 200, 'assurance marquée « variable »');
    be = B.breakeven(u.id, A, TODAY);
    assert(!fx('6300').fixed && fx('6300').mark === 'variable' && be.fixedMonthly === 100000 && be.marginBp === 8956 && be.threshold === 111657, 'la marque l’emporte sur la détection : le seuil est recalculé');
    const ma = (await c.put('/api/compta/breakeven/mark', { activityId: A, account: '6400', kind: 'fixe' })).body;
    assert(ma.charges.find((y) => y.account === '6400').fixed === true && ma.charges.find((y) => y.account === '6400').mark === 'fixe', 'une charge détectée « variable » se marque « fixe » (réponse de la route)');
    await c.put('/api/compta/breakeven/mark', { activityId: A, account: '6300', kind: 'auto' }); await c.put('/api/compta/breakeven/mark', { activityId: A, account: '6400', kind: 'auto' });
    be = B.breakeven(u.id, A, TODAY);
    assert(be.threshold === 125715 && fx('6300').mark === null && fx('6300').fixed, '« auto » retire la marque : retour à la détection automatique');
    // sans données suffisantes
    const c2 = await newUser(s.base, 'bud3'); await c2.c.put('/api/activities/' + c2.activityId, { userId: c2.id, comptaOn: true });
    await entry(c2.c, c2.activityId, { date: '2026-11-05', supplier: 'Seul', category: '6100', amount: 50000 });
    assert(B.breakeven(c2.id, c2.activityId, TODAY).reason === 'no_data' && B.breakeven(c2.id, c2.activityId, TODAY).threshold === null, 'charges mais aucune vente : aucun seuil (pas de chiffre inventé)');
    const ci = await c2.c.post('/api/compta/clients', { activityId: c2.activityId, name: 'C' });
    const inv2 = await c2.c.post('/api/compta/factures', { activityId: c2.activityId, clientId: ci.body.id, date: '2026-11-10', dueDate: '2026-11-30', taxMode: 'detaxe', notes: '', lines: [{ description: 'S', qty: 1, unit: 100000 }] });
    await c2.c.post('/api/compta/factures/' + inv2.body.id + '/emettre', { activityId: c2.activityId });
    let b2 = B.breakeven(c2.id, c2.activityId, TODAY);
    assert(b2.months === 1 && b2.reason === 'no_fixed' && b2.threshold === null && b2.marginBp === 5000, 'des ventes mais aucune charge fixe détectée : raison « no_fixed », aucun chiffre');
    await c2.c.put('/api/compta/breakeven/mark', { activityId: c2.activityId, account: '6100', kind: 'fixe' });
    b2 = B.breakeven(c2.id, c2.activityId, TODAY);
    assert(b2.fixedMonthly === 50000 && b2.marginBp === 10000 && b2.threshold === 50000, 'un seul mois de données : moyenne sur ce mois, marque « fixe » : seuil 500 $');
    await entry(c2.c, c2.activityId, { date: '2026-11-06', type: 'ach', supplier: 'Grosse dépense', category: '6400', amount: 150000 });
    b2 = B.breakeven(c2.id, c2.activityId, TODAY);
    assert(b2.reason === 'bad_margin' && b2.threshold === null && b2.marginBp < 0, 'charges variables au-dessus des ventes : marge négative, aucun seuil');

    // ----- Limites de mois au fuseau America/Toronto -----
    assert(B.dayOf(new Date('2026-12-01T03:00:00Z')) === '2026-11-30' && B.dayOf(new Date('2026-12-01T05:00:00Z')) === '2026-12-01' && B.dayOf(new Date('2026-07-01T03:30:00Z')) === '2026-06-30' && B.dayOf(new Date('2027-01-01T04:59:00Z')) === '2026-12-31', 'jour civil de Toronto (hiver UTC-5, été UTC-4) : une heure UTC du 1er peut être encore le dernier jour du mois');
    assert(B.addMonths('2026-12', 1) === '2027-01' && B.addMonths('2027-01', -1) === '2026-12' && B.addMonths('2026-01', -3) === '2025-10', 'mois voisins au passage d’année');
    const d = await newUser(s.base, 'bud4'); await d.c.put('/api/activities/' + d.activityId, { userId: d.id, comptaOn: true });
    for (const [date, amount] of [['2026-10-31', 3000], ['2026-11-30', 1000], ['2026-12-01', 2000], ['2026-12-31', 500], ['2027-01-01', 4000]]) await entry(d.c, d.activityId, { date, type: 'chg', supplier: date === '2026-10-31' || date === '2026-12-31' ? 'Abonnement' : 'Autre ' + date, category: '6200', amount: date === '2026-12-31' ? 3000 : amount });
    const actual = async (m) => cat((await d.c.get(q('budget?month=' + m, d.activityId))).body, '6200').actual;
    assert((await actual('2026-11')) === 1000 && (await actual('2026-12')) === 5000 && (await actual('2027-01')) === 4000 && (await actual('2026-10')) === 3000, 'le 30 nov., le 1er déc., le 31 déc. et le 1er janv. tombent chacun dans le bon mois');
    const dv = (await d.c.get(q('budget?month=2027-01', d.activityId))).body;
    assert(dv.avgMonths === 3 && cat(dv, '6200').avg3 === 3000, 'moyenne de janvier : octobre, novembre et décembre (passage d’année)');
    const tj = B.treasury(d.id, d.activityId, '2027-01-15'); // « Abonnement » 30 $ les 31 oct. et 31 déc. : récurrent au jour 31
    assert(tj.recurring.length === 1 && tj.recurring[0].day === 31 && tj.weeks[2].outflow === 3000 && tj.weeks[6].outflow === 3000 && tj.weeks.reduce((a, x2) => a + x2.outflow, 0) === 6000, 'récurrente du 31 : le 31 janv., puis le 28 févr. (jour ramené à la fin du mois court)');

    // ----- Export Loi 25 (vraie route : revérification du mot de passe puis GET /api/profile/export) -----
    await c.put('/api/compta/breakeven/mark', { activityId: A, account: '6300', kind: 'variable' });
    assert((await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' })).status === 200, 'revérification du mot de passe réussie');
    const ex = await c.get('/api/profile/export');
    assert(ex.status === 200 && ex.body.compta && Array.isArray(ex.body.compta.budgets) && Array.isArray(ex.body.compta.costMarks), 'export du compte : budgets et marques (clé compta)');
    assert(ex.body.compta.budgets.some((b) => b.month === '2026-12' && b.account === '6100' && b.cents === 100000) && ex.body.compta.budgets.every((b) => b.activityId === A) && ex.body.compta.costMarks.some((m) => m.account === '6300' && m.kind === 'variable'), 'export du compte : mes budgets et mes marques seulement');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
