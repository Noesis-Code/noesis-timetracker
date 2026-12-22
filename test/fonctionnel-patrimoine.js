// Test fonctionnel HTTP : volet Capital, pages Patrimoine : comptes et actifs (manuel, import), aide à la saisie, partage Total / Pourcentages,
// consentement daté, retrait par chacun, isolation entre comptes. Usage : node test/fonctionnel-patrimoine.js (serveur réel, données temporaires).
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const n = await newUser(s.base, 'pat1'), a = await newUser(s.base, 'pat2'), x = await newUser(s.base, 'pat3');
    assert((await client(s.base).get('/api/patrimoine')).status === 401, 'sans session : 401');
    const b1 = (await n.c.post('/api/patrimoine/accounts', { name: 'Banque', kind: 'bank', valueCents: 20000 })).body;
    const i1 = (await n.c.post('/api/patrimoine/accounts', { name: 'Compagnie A', kind: 'invest', valueCents: 60000 })).body;
    const i2 = (await n.c.post('/api/patrimoine/accounts', { name: 'Compagnie B', kind: 'invest', valueCents: 20000 })).body;
    const or = (await n.c.post('/api/patrimoine/accounts', { name: 'Maple Leaf 1 oz', kind: 'pieces', qty: 10, valueCents: 0 })).body;
    assert(b1.id && or.qty === 10 && or.kind === 'pieces', 'comptes et actif libre créés');
    assert((await n.c.post('/api/patrimoine/accounts', { name: '', kind: 'bank' })).status === 400 && (await n.c.post('/api/patrimoine/accounts', { name: 'x', kind: 'bitcoin' })).status === 400, 'nom vide ou type inconnu refusés');
    assert((await n.c.post('/api/patrimoine/accounts', { name: 'x', kind: 'bank', valueCents: -1 })).status === 400, 'valeur négative refusée');
    const sg = (await n.c.post('/api/patrimoine/suggest', { text: "10 pièces d'or Maple Leaf 1 oz" })).body;
    assert(sg.kind === 'pieces' && sg.qty === 10 && sg.valueCents === null && /Maple Leaf/.test(sg.name), 'aide à la saisie : type et quantité proposés, valeur jamais inventée');
    assert((await n.c.get('/api/patrimoine')).body.accounts.length === 4, 'la proposition n’a rien enregistré');
    const imp = await n.c.post('/api/patrimoine/import', { rows: [{ name: 'REER', kind: 'invest', valueCents: 5000 }, { name: 'Épargne', kind: 'bank', valueCents: 1000 }] });
    assert(imp.status === 200 && imp.body.length === 6, 'import de fichier');
    assert((await n.c.post('/api/patrimoine/import', { rows: [{ name: 'ok', kind: 'bank' }, { name: 'ko', kind: 'zzz' }] })).status === 400 && (await n.c.get('/api/patrimoine')).body.accounts.length === 6, 'import tout ou rien');
    // Personnes : abonnement accepté requis
    assert((await n.c.put('/api/patrimoine/shares', { toUserId: a.id, level: 'pct', accountIds: [i1.id], consent: true })).status === 400, 'personne sans lien refusée');
    for (const u of [n, a]) await u.c.put('/api/profile/' + u.id + '/modules', { modules: { community: true } });
    const f = await a.c.post('/api/follows', { followeeId: n.id });
    await n.c.post('/api/follows/' + f.body.id + '/accept', {});
    assert((await n.c.get('/api/patrimoine')).body.people.some((p) => p.userId === a.id), 'personne liée proposée');
    assert((await n.c.put('/api/patrimoine/shares', { toUserId: a.id, level: 'pct', accountIds: [i1.id, i2.id] })).status === 400, 'consentement requis');
    assert((await n.c.put('/api/patrimoine/shares', { toUserId: a.id, level: 'pct', accountIds: [999999], consent: true })).status === 400, 'compte étranger refusé');
    const sh = await n.c.put('/api/patrimoine/shares', { toUserId: a.id, level: 'pct', accountIds: [i1.id, i2.id], consent: true });
    assert(sh.status === 200 && sh.body.length === 1 && sh.body[0].consentAt && sh.body[0].level === 'pct', 'partage Pourcentages créé et daté');
    let r = (await a.c.get('/api/patrimoine')).body.received[0];
    assert(r.level === 'pct' && r.cashPct === 0 && r.accounts.length === 2 && r.accounts[0].pct === 75 && r.accounts[1].pct === 25, 'pourcentages sur les seuls comptes partagés');
    assert(!JSON.stringify(r).includes('valueCents') && r.total === undefined, 'aucun montant au niveau Pourcentages');
    const sh2 = await n.c.put('/api/patrimoine/shares', { toUserId: a.id, level: 'total', accountIds: [b1.id, i1.id], consent: true });
    assert(sh2.body.length === 1, 'modifier = même partage');
    r = (await a.c.get('/api/patrimoine')).body.received[0];
    assert(r.level === 'total' && r.total === 80000 && r.accounts.length === 2, 'niveau Total : montants des comptes cochés');
    assert((await x.c.get('/api/patrimoine')).body.received.length === 0, 'un tiers ne voit rien');
    assert((await x.c.del('/api/patrimoine/shares/' + sh2.body[0].id)).status === 404, 'un tiers ne peut pas retirer');
    // Retrait d'un compte : il sort du partage ; chacun peut retirer sans l'autre
    await n.c.del('/api/patrimoine/accounts/' + b1.id);
    assert((await a.c.get('/api/patrimoine')).body.received[0].accounts.length === 1, 'compte supprimé : sorti du partage');
    assert((await a.c.del('/api/patrimoine/shares/' + sh2.body[0].id)).status === 200 && (await n.c.get('/api/patrimoine')).body.shares.length === 0, 'le destinataire peut se retirer');
    assert((await x.c.put('/api/patrimoine/accounts/' + i1.id, { name: 'pirate', kind: 'bank' })).status === 404, 'modifier le compte d’un autre refusé');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
