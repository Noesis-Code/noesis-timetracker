// Test fonctionnel : Comptabilité, lot 8 « Versements à soi » (Projet -> Capitale) : 4 formes, journal équilibré, mois verrouillé (409), annulation (revenu provisoire retiré),
// revenu PROVISOIRE dans Revenu avec le libellé de la forme, répartition (tâche « Paie à répartir ») puis validation -> Patrimoine, isolation, validation stricte (400),
// données conservées si le type change, export Loi 25, aucune régression Salarié. Usage : node test/fonctionnel-compta-versements.js (serveur réel, données temporaires).
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'ver1'), o = await newUser(s.base, 'ver2');
    const c = u.c, A = u.activityId, B = o.activityId;
    const today = new Date().toISOString().slice(0, 10);
    const bd = (b) => Object.assign({ activityId: A, date: today }, b);
    const L = (e, a) => e.lines.find((l) => l.account === a) || { debit: 0, credit: 0 };
    const balanced = (e) => e.lines.reduce((x, l) => x + l.debit, 0) === e.lines.reduce((x, l) => x + l.credit, 0) && e.lines.length === 2;
    const rev = async (act) => (await c.get('/api/capitale/revenue?gran=month&ref=' + today + (act ? '&activityId=' + act : ''))).body;

    // Accès
    assert((await client(s.base).post('/api/compta/versements', bd({ form: 'salaire', amount: 1000 }))).status === 401, 'sans session : 401');
    assert((await c.post('/api/compta/versements', { date: today, form: 'salaire', amount: 1000 })).status === 400, 'activityId absent : 400');
    assert((await c.post('/api/compta/versements', { activityId: B, date: today, form: 'salaire', amount: 1000 })).status === 403, "activité d'un autre compte : 403");
    await c.put('/api/activities/' + A, { userId: u.id, activityType: 'perso' });
    assert((await c.post('/api/compta/versements', bd({ form: 'salaire', amount: 1000 }))).status === 403, 'Comptabilité éteinte : 403');
    await c.put('/api/activities/' + A, { userId: u.id, activityType: 'projet' });

    // Validation stricte
    const bad = async (patch, label) => assert((await c.post('/api/compta/versements', bd(Object.assign({ form: 'salaire', amount: 1000 }, patch)))).status === 400, 'refusé : ' + label);
    await bad({ amount: 0 }, 'montant 0'); await bad({ amount: -5 }, 'montant négatif'); await bad({ amount: 10.5 }, 'montant décimal'); await bad({ amount: '10' }, 'montant texte');
    await bad({ amount: null }, 'montant nul'); await bad({ amount: 100000001 }, 'montant au-dessus du plafond'); await bad({ amount: undefined }, 'montant absent');
    await bad({ form: 'cadeau' }, 'forme inconnue'); await bad({ form: undefined }, 'forme absente'); await bad({ form: '__proto__' }, 'forme « __proto__ »'); await bad({ date: '2026-02-30' }, 'date impossible');
    await bad({ date: undefined }, 'date absente'); await bad({ note: 'x'.repeat(81) }, 'note trop longue'); await bad({ note: 'a\u0000b' }, 'note avec caractère de contrôle'); await bad({ note: 5 }, 'note non texte');
    assert((await c.get('/api/compta/journal?activityId=' + A + '&month=' + today.slice(0, 7))).body.entries.length === 0, 'aucune écriture après les refus');

    // Quatre formes : journal équilibré, bons comptes
    const mk = async (form, amount, note) => (await c.post('/api/compta/versements', bd({ form, amount, note }))).body;
    const v1 = await mk('salaire', 200000, 'Décembre'), v2 = await mk('dividende', 50000), v3 = await mk('avance', 30000), v4 = await mk('retrait', 10000);
    assert(v1.type === 'ver' && balanced(v1) && L(v1, '6500').debit === 200000 && L(v1, '1010').credit === 200000 && /Salaire/.test(v1.label) && /Décembre/.test(v1.label), 'salaire : D 6500 Salaires / C 1010 Banque, équilibrée');
    assert(balanced(v2) && L(v2, '3500').debit === 50000 && L(v2, '1010').credit === 50000, 'dividende : D 3500 Dividendes déclarés / C 1010');
    assert(balanced(v3) && L(v3, '2300').debit === 30000 && L(v3, '1010').credit === 30000, "remboursement d'avance : D 2300 Avances d'actionnaire / C 1010");
    assert(balanced(v4) && L(v4, '3100').debit === 10000 && L(v4, '1010').credit === 10000, 'retrait : D 3100 Prélèvements du propriétaire / C 1010');
    assert(v1.versement && v1.versement.status === 'provisional', "l'écriture indique le revenu provisoire lié");
    const sm = (await c.get('/api/compta/summary?activityId=' + A + '&month=' + today.slice(0, 7))).body;
    assert(sm.expenses === 200000 && sm.sales === 0, 'seul le salaire est une charge (dividende, avance et retrait ne touchent pas les résultats)');
    assert((await c.get('/api/compta/export?activityId=' + A + '&format=csv&month=' + today.slice(0, 7))).text.includes('Versement à soi'), 'export CSV : type « Versement à soi »');

    // Revenu : provisoire, avec le libellé de la forme
    let r = await rev();
    let b0 = r.blocks[0];
    assert(r.activities.some((a) => a.id === A) && b0.totalCents === 290000 && b0.status === 'provisional' && b0.shifts === 0 && b0.versementsCents === 290000, 'Revenu : 2 900 $ provisoires rattachés à l’activité Projet');
    assert(b0.versementsByForm.map((f) => f.label).join('|') === 'Salaire|Dividende|Remboursement d’avance|Retrait' && b0.versementsByForm[0].cents === 200000 && b0.activities[0].name === 'Activité ver1', 'Revenu : détail par forme, avec son libellé');
    assert(b0.deductionsCents === 0 && b0.hasDeductions === false && b0.netCents === 290000, 'aucune retenue calculée sur un versement');
    assert((await rev(A)).blocks[0].totalCents === 290000 && (await o.c.get('/api/capitale/revenue?activityId=' + A)).status === 404, 'filtre par activité ; un autre compte ne voit rien (404)');

    // Répartition : tâche « Paie à répartir », puis validation -> Patrimoine
    let pl = (await c.get('/api/capitale/payouts')).body.payouts;
    assert(pl.length === 4 && pl.every((p) => /^v\d+$/.test(p.id) && p.status === 'pending' && p.formLabel), 'quatre versements à répartir (identifiants « v… »)');
    assert(pl.every((p) => p.taskItemId), 'une tâche « Paie à répartir » par versement');
    const ps = (f) => pl.find((p) => p.formLabel === f);
    const sal = ps('Salaire');
    assert(sal.totals.wage === 200000 && sal.totals.extra === 0 && sal.totals.total === 200000 && ps('Dividende').totals.extra === 50000 && ps('Dividende').totals.wage === 0, 'salaire = type « salaire », les autres = « montant exceptionnel »');
    assert((await c.get('/api/capitale/payouts/' + sal.id)).body.totals.total === 200000, 'lecture d’un versement par son identifiant');
    assert((await c.put('/api/capitale/payouts/' + sal.id + '/validate', { lines: [{ kind: 'wage', dest: 'bank', amountCents: 150000 }] })).status === 400, 'répartition qui ne balance pas : 400');
    assert((await c.put('/api/capitale/payouts/' + sal.id + '/validate', { lines: [{ kind: 'extra', dest: 'bank', amountCents: 200000 }] })).status === 400, 'mauvais type de répartition : 400');
    assert((await o.c.put('/api/capitale/payouts/' + sal.id + '/validate', { lines: [] })).status === 404 && (await o.c.get('/api/capitale/payouts/' + sal.id)).status === 404, "versement d'un autre compte : 404");
    assert((await c.get('/api/capitale/payouts/v99999')).status === 404 && (await c.get('/api/capitale/payouts/vx')).status === 400, 'versement inconnu : 404 ; identifiant invalide : 400');
    assert((await c.get('/api/patrimoine')).body.accounts.length === 0, 'rien dans le Patrimoine tant que la répartition n’est pas validée');
    const ok = await c.put('/api/capitale/payouts/' + sal.id + '/validate', { lines: [{ kind: 'wage', dest: 'bank', amountCents: 150000 }, { kind: 'wage', dest: 'cash', amountCents: 50000 }] });
    assert(ok.status === 200 && ok.body.status === 'confirmed' && ok.body.lines.length === 2, 'répartition validée : confirmé');
    assert((await c.put('/api/capitale/payouts/' + sal.id + '/validate', { lines: [{ kind: 'wage', dest: 'bank', amountCents: 200000 }] })).body.status === 'confirmed', 'rejouer la validation ne double rien');
    let acc = (await c.get('/api/patrimoine')).body.accounts;
    assert(acc.find((a) => a.name === 'Compte bancaire').valueCents === 150000 && acc.find((a) => a.name === 'Cash').valueCents === 50000, 'le Patrimoine reçoit la répartition (comme une paie)');
    assert((await c.get('/api/capitale/payouts')).body.payouts.length === 3 && (await c.get('/api/capitale/payouts?status=confirmed')).body.payouts.some((p) => p.id === sal.id), 'la liste des paies à répartir se met à jour');
    assert((await rev()).blocks[0].status === 'provisional', 'Revenu reste provisoire tant que tous les versements ne sont pas répartis');
    for (const f of ['Dividende', 'Remboursement d’avance', 'Retrait']) { const p = ps(f); assert((await c.put('/api/capitale/payouts/' + p.id + '/validate', { lines: [{ kind: 'extra', dest: 'stocks', amountCents: p.totals.total, units: 2 }] })).status === 200, 'validation : ' + f); }
    b0 = (await rev()).blocks[0];
    assert(b0.status === 'confirmed' && b0.totalCents === 290000, 'tous répartis : Revenu confirmé, total inchangé');
    acc = (await c.get('/api/patrimoine')).body.accounts;
    assert(acc.find((a) => a.name === 'Actions').valueCents === 90000, 'Patrimoine : dividende + avance + retrait versés en Actions');

    // Annulation : retire le revenu provisoire (inverse au journal) ; refusée si déjà réparti
    const v5 = await mk('retrait', 7000);
    assert((await rev()).blocks[0].totalCents === 297000, 'nouveau versement : provisoire');
    const cx = await c.post('/api/compta/entries/' + v5.id + '/cancel', { activityId: A });
    assert(cx.status === 200 && cx.body.cancelled === true, 'versement annulé');
    assert((await rev()).blocks[0].totalCents === 290000 && (await c.get('/api/capitale/payouts')).body.payouts.length === 0, 'annulation : le revenu provisoire lié disparaît de Revenu et des paies à répartir');
    const j = (await c.get('/api/compta/journal?activityId=' + A + '&month=' + today.slice(0, 7))).body.entries;
    const inv = j.find((e) => e.source === 'annulation' && e.linkId === v5.id);
    assert(inv && L(inv, '3100').credit === 7000 && L(inv, '1010').debit === 7000 && balanced(inv), 'écriture inverse équilibrée au journal');
    assert((await c.post('/api/compta/entries/' + v1.id + '/cancel', { activityId: A })).status === 409 && j.filter((e) => e.linkId === v1.id).length === 0, 'versement déjà réparti : annulation refusée (409), journal intact');
    assert((await c.post('/api/compta/entries/' + v5.id + '/cancel', { activityId: A })).status === 409, 'déjà annulé : 409');

    // Mois verrouillé
    const old = '2026-01-15';
    assert((await c.put('/api/compta/months/2026-01/lock', { activityId: A, locked: true })).status === 200, 'mois de janvier verrouillé');
    const lk = await c.post('/api/compta/versements', bd({ date: old, form: 'salaire', amount: 1000 }));
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille', 'mois verrouillé : 409');
    assert((await c.get('/api/capitale/revenue?gran=month&ref=' + old)).body.blocks[0].totalCents === 0, 'aucun revenu créé par un versement refusé');
    await c.put('/api/compta/months/2026-01/lock', { activityId: A, locked: false });

    // Isolation et changement de type
    assert((await o.c.get('/api/capitale/revenue')).status === 404 || (await o.c.get('/api/capitale/revenue')).body.blocks.every((x) => x.totalCents === 0), 'un autre compte ne voit aucun versement');
    await c.put('/api/activities/' + A, { userId: u.id, activityType: 'perso' });
    assert((await rev()).blocks[0].totalCents === 290000, 'le type repasse en Perso : les données sont conservées');
    await c.put('/api/activities/' + A, { userId: u.id, activityType: 'projet' });

    // Export Loi 25
    // Vraie route GET /api/profile/export (exige une revérification du mot de passe sur la session) : le bloc ne doit jamais être ignoré en silence.
    assert((await c.get('/api/profile/export')).status === 403, 'export refusé sans revérification du mot de passe');
    assert((await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' })).status === 200, 'revérification du mot de passe réussie');
    const ex = await c.get('/api/profile/export');
    assert(ex.status === 200 && ex.body && ex.body.capitale && Array.isArray(ex.body.capitale.versements), 'export du compte : la clé capitale est présente');
    assert(ex.body.capitale.versements.length === 5 && ex.body.capitale.versements.some((v) => v.form === 'salaire' && v.status === 'confirmed' && v.cents === 200000), 'export du compte : les versements sont exportés (clé capitale)');

    // Aucune régression Salarié : un revenu sans versement garde ses champs et ses totaux
    const sa = await newUser(s.base, 'ver3');
    await sa.c.put('/api/activities/' + sa.activityId, { userId: sa.id, activityType: 'salarie' });
    await sa.c.put('/api/capitale/activities/' + sa.activityId, { enabled: true, hourlyCents: 2000 });
    const rs = (await sa.c.get('/api/capitale/revenue')).body;
    assert(rs.blocks.length === 1 && rs.blocks[0].totalCents === 0 && rs.blocks[0].versementsCents === 0 && rs.blocks[0].versements.length === 0 && rs.blocks[0].status === 'provisional' && rs.activities.length === 1, 'Salarié : Revenu inchangé sans versement');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
