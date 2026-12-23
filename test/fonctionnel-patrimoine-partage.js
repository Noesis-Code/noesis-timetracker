// Test fonctionnel HTTP : Capitale lot 10 « Partage du patrimoine » : Immobilier, un niveau PAR COMPTE (aucun montant d'un compte en %, même par déduction), total conditionnel,
// inclusion automatique des nouveaux comptes, cash en % (banque + cash), blocage et désabonnement, retrait, isolation, validation 400, migration d'une base existante.
// Usage : node test/fonctionnel-patrimoine-partage.js (serveur réel, données temporaires).
const { spawnSync } = require('child_process');
const path = require('path');
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  // ---- Migration : une base du lot 4 (sans les colonnes du lot 10) s'ouvre sans rien perdre ----
  const mig = `
    process.env.NOESIS_DATA_DIR = ${JSON.stringify(require('./lib/tmpdir').mkTmp('tmt-patpart-mig-'))};
    const db = require(${JSON.stringify(path.join(__dirname, '..', 'server', 'db'))});
    db.exec("CREATE TABLE patrimoine_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT NOT NULL, qty REAL, valueCents INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'manuel', createdAt TEXT NOT NULL, sector TEXT, place TEXT, purchaseCents INTEGER, purchasedAt TEXT, valueUpdatedAt TEXT);" +
      "CREATE TABLE patrimoine_shares (id INTEGER PRIMARY KEY AUTOINCREMENT, ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, toUserId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, level TEXT NOT NULL, consentAt TEXT NOT NULL, UNIQUE (ownerId, toUserId));" +
      "CREATE TABLE patrimoine_share_accounts (shareId INTEGER NOT NULL REFERENCES patrimoine_shares(id) ON DELETE CASCADE, accountId INTEGER NOT NULL REFERENCES patrimoine_accounts(id) ON DELETE CASCADE, PRIMARY KEY (shareId, accountId));");
    ['o', 'd'].forEach((u) => db.prepare("INSERT INTO users (id, name, createdAt) VALUES (?, ?, datetime('now'))").run(u, u));
    db.prepare("INSERT INTO patrimoine_accounts (userId, name, kind, valueCents, createdAt, sector) VALUES ('o', 'Banque', 'bank', 1000, datetime('now'), 'finance')").run();
    db.prepare("INSERT INTO patrimoine_shares (ownerId, toUserId, level, consentAt) VALUES ('o', 'd', 'pct', datetime('now'))").run();
    db.prepare('INSERT INTO patrimoine_share_accounts (shareId, accountId) VALUES (1, 1)').run();
    const p = require(${JSON.stringify(path.join(__dirname, '..', 'server', 'lib', 'patrimoine'))});
    const again = require(${JSON.stringify(path.join(__dirname, '..', 'server', 'db'))});
    const sh = p.ownShares('o')[0], a = p.listAccounts('o')[0];
    const im = p.addAccount('o', { name: 'Chalet', kind: 'immobilier', valueCents: 50000000, note: '12 chemin du Lac' }, 'manuel');
    console.log(JSON.stringify({ level: sh.level, levels: sh.levels, ids: sh.accountIds, auto: sh.autoKinds, sector: a.sector, value: a.valueCents, im: im.note }));`;
  const m = spawnSync('node', ['-e', mig], { encoding: 'utf8' });
  let mo = {}; try { mo = JSON.parse(m.stdout.trim().split('\n').pop()); } catch (e) { console.log(m.stdout, m.stderr); }
  assert(mo.level === 'pct' && mo.levels && mo.levels[1] === 'pct' && mo.ids && mo.ids[0] === 1 && mo.auto && mo.auto.length === 0 && mo.sector === 'finance' && mo.value === 1000 && mo.im === '12 chemin du Lac',
    'base existante : colonnes ajoutées, partage et compte intacts (niveau du partage), immobilier enregistrable');

  const s = await startServer();
  try {
    const o = await newUser(s.base, 'pp1'), d = await newUser(s.base, 'pp2'), x = await newUser(s.base, 'pp3');
    const mk = async (b) => (await o.c.post('/api/patrimoine/accounts', b)).body;
    const bank = await mk({ name: 'Banque', kind: 'bank', valueCents: 100000 });
    const cash = await mk({ name: 'Argent liquide', kind: 'cash', valueCents: 50000 });
    const inv = await mk({ name: 'Placement', kind: 'invest', valueCents: 250000 });
    // Immobilier
    const im = await o.c.post('/api/patrimoine/accounts', { name: 'Condo', kind: 'immobilier', valueCents: 30000000, note: '123 rue Principale' });
    assert(im.status === 200 && im.body.kind === 'immobilier' && im.body.note === '123 rue Principale' && im.body.qty === null, 'Immobilier : nom, valeur à la main, adresse facultative');
    assert((await o.c.post('/api/patrimoine/accounts', { name: 'x', kind: 'immobilier', note: 'a'.repeat(121) })).status === 400, 'note trop longue refusée');
    assert((await o.c.post('/api/patrimoine/accounts', { name: 'Maison', kind: 'immobilier' })).body.note === null, 'note facultative');
    assert((await o.c.post('/api/patrimoine/accounts', { name: 'Banque2', kind: 'bank', note: 'ignorée' })).body.note === null, 'la note n’existe que pour un bien immobilier');
    const sm = (await o.c.get('/api/patrimoine/summary')).body;
    const cat = sm.categories.find((c) => c.kind === 'immobilier');
    assert(cat && cat.label === 'Immobilier' && cat.valueCents === 30000000 && sm.totalCents === 100000 + 50000 + 250000 + 30000000, 'le résumé et l’anneau incluent l’immobilier');
    assert((await o.c.post('/api/patrimoine/suggest', { text: 'Condo à Québec' })).body.kind === 'immobilier', 'l’aide Noèsis reconnaît l’immobilier');
    assert((await o.c.post('/api/patrimoine/import', { rows: [{ name: 'Terrain', kind: 'immobilier', valueCents: 100 }] })).status === 200, 'l’import accepte le type immobilier');
    const T2 = require('../server/lib/trade2');
    assert(!T2.OTHER_KINDS.includes('immobilier'), 'l’immobilier n’est jamais pris pour un investissement Trade');
    assert((await o.c.get('/api/trade2/portfolio')).status !== 200 || !JSON.stringify((await o.c.get('/api/trade2/portfolio')).body).includes('Condo'), 'Trade ne voit pas le bien immobilier');

    // Liens
    for (const u of [o, d]) await u.c.put('/api/profile/' + u.id + '/modules', { modules: { community: true } });
    const f = await d.c.post('/api/follows', { followeeId: o.id });
    await o.c.post('/api/follows/' + f.body.id + '/accept', {});

    // Niveau par compte
    const put = (b) => o.c.put('/api/patrimoine/shares', Object.assign({ toUserId: d.id, level: 'total', consent: true }, b));
    assert((await put({ accountIds: [bank.id], levels: { [inv.id]: 'pct' } })).status === 400, 'niveau d’un compte non coché refusé');
    assert((await put({ accountIds: [bank.id], levels: { [bank.id]: 'secret' } })).status === 400, 'niveau inconnu refusé');
    assert((await put({ accountIds: [bank.id], levels: [] , autoKinds: ['bitcoin'] })).status === 400, 'type inconnu refusé');
    let r = await put({ accountIds: [bank.id, inv.id, im.body.id], levels: { [bank.id]: 'total', [inv.id]: 'pct', [im.body.id]: 'total' } });
    assert(r.status === 200 && r.body[0].levels[inv.id] === 'pct' && r.body[0].levels[bank.id] === 'total', 'partage avec un niveau par compte');
    let rc = (await d.c.get('/api/patrimoine')).body.received[0];
    const raw = JSON.stringify(rc);
    const ip = rc.accounts.find((a) => a.name === 'Placement'), ib = rc.accounts.find((a) => a.name === 'Banque');
    assert(rc.level === 'mixte' && ib.valueCents === 100000 && ip.level === 'pct' && ip.valueCents === undefined && ip.qty === undefined, 'Montant pour Banque, aucun montant pour Placement');
    assert(rc.total === undefined && !raw.includes('"total":') && !raw.includes('250000') && !raw.includes('2500'), 'mixte : aucun total, ni montant du compte en %');
    assert(ib.pct === undefined && rc.accounts.find((a) => a.name === 'Condo').pct === undefined, 'un compte en Montant ne sort pas aussi en % (pas de déduction par recoupement)');
    assert(ip.pct === 100 && rc.cashPct === 0, 'les % se calculent entre les comptes en pourcentage');
    // Déduction : deux comptes en %, un en Montant : la somme des % ne dit rien du montant
    r = await put({ accountIds: [bank.id, cash.id, inv.id], levels: { [bank.id]: 'total', [cash.id]: 'pct', [inv.id]: 'pct' } });
    rc = (await d.c.get('/api/patrimoine')).body.received[0];
    const pc = rc.accounts.filter((a) => a.level === 'pct').map((a) => a.pct).reduce((t, v) => t + v, 0);
    assert(Math.round(pc) === 100 && rc.total === undefined && rc.accounts.every((a) => a.level === 'total' ? a.valueCents === 100000 : a.valueCents === undefined), 'les % de la partie Pourcentage font 100 : le montant du compte en Montant n’aide pas à les chiffrer');
    assert(rc.cashPct === Math.round(50000 / 300000 * 1000) / 10, 'cash en % = banque ET cash (comptes en Pourcentage)');
    // Tout en Montant : total
    r = await put({ accountIds: [bank.id, cash.id], levels: { [bank.id]: 'total', [cash.id]: 'total' } });
    rc = (await d.c.get('/api/patrimoine')).body.received[0];
    assert(rc.level === 'total' && rc.total === 150000 && rc.cashPct === undefined, 'tous en Montant : total présent');
    // Tout en %: cash banque + cash
    r = await put({ level: 'pct', accountIds: [bank.id, cash.id, inv.id] });
    rc = (await d.c.get('/api/patrimoine')).body.received[0];
    assert(rc.level === 'pct' && rc.total === undefined && rc.cashPct === 37.5 && !JSON.stringify(rc).includes('valueCents'), 'tout en %, cash (banque + cash) = 37,5 %, aucun montant');
    assert(r.body[0].levels[bank.id] === 'pct', 'sans niveaux fournis : niveau du partage');

    // Inclusion automatique
    r = await put({ level: 'pct', accountIds: [bank.id], autoKinds: ['crypto', 'immobilier'] });
    assert(r.body[0].autoKinds.join() === 'crypto,immobilier', 'types inclus enregistrés');
    const cr = await mk({ name: 'Crypto', kind: 'crypto', valueCents: 4000 });
    const mais = await mk({ name: 'Maison', kind: 'immobilier', valueCents: 9000 });
    const or = await mk({ name: 'Or', kind: 'or', valueCents: 7000 });
    let sh = (await o.c.get('/api/patrimoine')).body.shares[0];
    assert(sh.accountIds.includes(cr.id) && sh.accountIds.includes(mais.id) && !sh.accountIds.includes(or.id) && sh.levels[cr.id] === 'pct', 'nouveaux comptes des types cochés inclus au niveau du partage, les autres jamais');
    await o.c.put('/api/patrimoine/accounts/' + or.id, { name: 'Or', kind: 'crypto' });
    sh = (await o.c.get('/api/patrimoine')).body.shares[0];
    assert(sh.accountIds.includes(or.id), 'changement de type : le compte rejoint le partage');
    await put({ level: 'pct', accountIds: sh.accountIds, autoKinds: [] });
    const cr2 = await mk({ name: 'Crypto 2', kind: 'crypto', valueCents: 1 });
    sh = (await o.c.get('/api/patrimoine')).body.shares[0];
    assert(!sh.accountIds.includes(cr2.id) && sh.accountIds.includes(cr.id), 'case décochée : plus d’inclusion, comptes déjà partagés conservés');

    // Blocage et désabonnement
    await put({ level: 'total', accountIds: [bank.id] });
    assert((await d.c.get('/api/patrimoine')).body.received.length === 1, 'partage visible avant blocage');
    await o.c.post('/api/blocks', { blockedId: d.id });
    assert((await d.c.get('/api/patrimoine')).body.received.length === 0, 'blocage par le partageur : rien n’est renvoyé');
    assert((await o.c.get('/api/patrimoine')).body.people.every((p) => p.userId !== d.id) && (await o.c.get('/api/patrimoine')).body.shares[0].linked === false, 'personne bloquée absente des personnes proposées, partage marqué interrompu');
    assert((await put({ accountIds: [bank.id] })).status === 400, 'on ne modifie pas un partage avec une personne bloquée');
    await o.c.del('/api/blocks/1'); // première et seule ligne de blocage de ce serveur de test
    assert((await d.c.get('/api/patrimoine')).body.received.length === 0, 'débloquer ne rouvre pas le lien : abonnement à reprendre');
    const f2 = await d.c.post('/api/follows', { followeeId: o.id });
    if (f2.body && f2.body.id) await o.c.post('/api/follows/' + f2.body.id + '/accept', {});
    const back = (await d.c.get('/api/patrimoine')).body.received.length;
    assert(back === 1, 'lien rétabli : le partage existant redevient visible');
    // désabonnement
    await d.c.del('/api/follows/' + f2.body.id);
    assert((await d.c.get('/api/patrimoine')).body.received.length === 0, 'abonnement retiré : rien n’est renvoyé');
    // Retrait, isolation
    assert((await x.c.get('/api/patrimoine')).body.received.length === 0, 'un tiers ne voit rien');
    assert((await x.c.put('/api/patrimoine/shares', { toUserId: d.id, level: 'pct', accountIds: [bank.id], consent: true })).status === 400, 'un tiers ne partage pas les comptes d’un autre');
    assert((await x.c.del('/api/patrimoine/shares/' + sh.id)).status === 404, 'un tiers ne retire pas un partage');
    assert((await o.c.del('/api/patrimoine/shares/' + sh.id)).status === 200 && (await o.c.get('/api/patrimoine')).body.shares.length === 0, 'le partageur retire son partage');
    assert((await o.c.put('/api/patrimoine/shares', { toUserId: d.id, level: 'pct', accountIds: [bank.id] })).status === 400, 'consentement requis');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
