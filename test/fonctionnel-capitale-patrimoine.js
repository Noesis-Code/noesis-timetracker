// Test fonctionnel : Capitale lot 4 « Patrimoine » : filtres par secteur et par lieu (ordre alphabétique, « Sans secteur » en dernier, seulement ce qui existe), placements physiques
// (achat, date d'achat, valeur du jour, mise à jour), types propres (cash, crypto, actions), migration additive idempotente des comptes du lot 3, isolation, valeurs invalides, export.
// Usage : node test/fonctionnel-capitale-patrimoine.js (serveur réel et base temporaire).
const { spawnSync } = require('child_process');
const path = require('path');
const { startServer, client, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
const mkTmp = require('./lib/tmpdir').mkTmp;
// Trade 2 reprend toujours Cash, Crypto et Actions parmi les « autres investissements » (types retypés par ce lot)
assert(['actions', 'cash', 'crypto'].every((k) => require('../server/lib/trade2').OTHER_KINDS.includes(k)), 'Trade 2 : les types cash, crypto et actions restent des autres investissements');

// ---- Migration : base « lot 3 » (ancien schéma, sans nouvelles colonnes), ouverte deux fois ----
const dir = mkTmp('tmt-capat-');
const script = (n) => `
const db = require(${JSON.stringify(path.join(__dirname, '..', 'server', 'db'))});
if (${n} === 1) {
  db.exec("CREATE TABLE patrimoine_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT NOT NULL, qty REAL, valueCents INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'manuel', createdAt TEXT NOT NULL)");
  db.prepare("INSERT INTO users (id, name, createdAt) VALUES ('u1', 'Test', '2026-01-01')").run();
  const ins = db.prepare("INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES ('u1', ?, ?, ?, ?, 'manuel', '2026-12-01T10:00:00.000Z')");
  ins.run('Compte bancaire', 'bank', null, 120000); ins.run('Cash', 'autre', null, 2000); ins.run('Crypto', 'autre', 0.5, 5000); ins.run('Actions', 'invest', 3, 30000); ins.run('Guitare', 'autre', null, 240000); ins.run('Lingot', 'or', 2, 620000);
}
const pat = require(${JSON.stringify(path.join(__dirname, '..', 'server', 'lib', 'patrimoine'))});
if (${n} === 2) db.prepare("UPDATE patrimoine_accounts SET kind = 'autre' WHERE name = 'Crypto'").run(); // rétabli à la main : la migration ne doit pas le rechanger
console.log(JSON.stringify(pat.listAccounts('u1')));`;
const run = (n) => {
  const r = spawnSync('node', ['-e', script(n)], { env: Object.assign({}, process.env, { NOESIS_DATA_DIR: dir, RAILWAY_ENVIRONMENT_NAME: '', NODE_ENV: 'test' }), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
};
const m1 = run(1); const by = (l, n) => l.find((a) => a.name === n);
assert(by(m1, 'Cash').kind === 'cash' && by(m1, 'Crypto').kind === 'crypto' && by(m1, 'Actions').kind === 'actions' && by(m1, 'Actions').qty === 3 && by(m1, 'Compte bancaire').kind === 'bank', 'migration : Cash, Crypto et Actions du lot 3 deviennent des types propres');
assert(by(m1, 'Cash').valueCents === 2000 && by(m1, 'Crypto').valueCents === 5000 && by(m1, 'Crypto').qty === 0.5 && by(m1, 'Guitare').valueCents === 240000 && by(m1, 'Guitare').kind === 'autre' && m1.length === 6, 'migration : noms, montants et quantités intacts, aucun compte perdu ni ajouté');
assert(by(m1, 'Cash').place === 'physique' && by(m1, 'Guitare').place === 'physique' && by(m1, 'Lingot').place === 'physique' && by(m1, 'Compte bancaire').place === null && by(m1, 'Cash').sector === null, 'migration : les actifs physiques reçoivent le lieu « Physique », le reste reste sans lieu ni secteur');
const m2 = run(2);
assert(JSON.stringify(m2.filter((a) => a.name !== 'Crypto')) === JSON.stringify(m1.filter((a) => a.name !== 'Crypto')) && by(m2, 'Crypto').kind === 'autre', 'migration idempotente : une seconde ouverture ne change rien');

// Export Loi 25 : les nouvelles colonnes personnelles sont exportées
const ex = spawnSync('node', ['-e', `const e = require(${JSON.stringify(path.join(__dirname, '..', 'server', 'lib', 'dataexport'))}).buildUserExport('u1'); console.log(JSON.stringify(e.patrimoine.accounts));`],
  { env: Object.assign({}, process.env, { NOESIS_DATA_DIR: dir, RAILWAY_ENVIRONMENT_NAME: '', NODE_ENV: 'test' }), encoding: 'utf8' });
const exA = JSON.parse(ex.stdout.trim().split('\n').pop());
assert(exA.length === 6 && ['sector', 'place', 'purchaseCents', 'purchasedAt', 'valueUpdatedAt'].every((k) => k in exA[0]) && exA.find((a) => a.name === 'Cash').place === 'physique', 'export : secteur, lieu, achat, date d’achat et mise à jour inclus');

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'pat1'); const o = await newUser(s.base, 'pat2'); const c = u.c;
    assert((await client(s.base).get('/api/patrimoine/summary')).status === 401, 'sans session : 401');
    const add = (b) => c.post('/api/patrimoine/accounts', b);
    const sm = async (q) => (await c.get('/api/patrimoine/summary' + (q || ''))).body;
    let r = await sm();
    assert(r.totalCents === 0 && r.sectors.length === 0 && r.places.length === 0 && r.categories.length === 0, 'vue vide : aucun menu, total 0');
    // Comptes variés
    const A = await add({ name: 'Lingot or 1 oz', kind: 'or', qty: 2, valueCents: 620000, purchaseCents: 580000, purchasedAt: '2026-11-02', sector: 'matieres' });
    assert(A.status === 200 && A.body.purchaseCents === 580000 && A.body.purchasedAt === '2026-11-02' && A.body.place === 'physique' && A.body.sector === 'matieres' && /^\d{4}-/.test(A.body.valueUpdatedAt), 'physique : achat, date d’achat, lieu Physique par défaut, secteur, mise à jour');
    await add({ name: 'AAA.TO', kind: 'actions', qty: 40, valueCents: 608000, sector: 'minier', place: 'celi' });
    await add({ name: 'CUU.TO', kind: 'actions', qty: 10, valueCents: 185000, sector: 'technologie', place: 'celi' });
    await add({ name: 'Banque X', kind: 'invest', valueCents: 100000, sector: 'finance', place: 'reer' });
    await add({ name: 'Chèques', kind: 'bank', valueCents: 1732000 });
    await add({ name: 'Guitare', kind: 'autre', valueCents: 240000 });
    await add({ name: 'Coffre', kind: 'cash', valueCents: 80000, sector: 'consommation' });
    await add({ name: 'Santé Co', kind: 'actions', qty: 1, valueCents: 10000, sector: 'sante', place: 'reer' });
    r = await sm();
    assert(JSON.stringify(r.sectors.map((x) => x.label)) === JSON.stringify(['Consommation', 'Finance', 'Matières premières', 'Minier', 'Santé', 'Technologie', 'Sans secteur']), 'filtre secteur : ordre alphabétique, accents ignorés, « Sans secteur » en dernier, seulement les secteurs utilisés');
    assert(JSON.stringify(r.places.map((x) => x.label)) === JSON.stringify(['Physique', 'CELI', 'REER']), 'filtre lieu : Physique, CELI, REER (libellé « CELI »)');
    assert(r.totalCents === 620000 + 608000 + 185000 + 100000 + 1732000 + 240000 + 80000 + 10000 && r.categories[0].kind === 'bank' && r.categories.map((x) => x.kind).join() === 'bank,invest,actions,or,cash,autre', 'sans filtre : total et une ligne par type dans l’ordre fixe');
    r = await sm('?place=celi');
    assert(r.totalCents === 793000 && r.accounts.length === 2 && r.place === 'celi', 'filtre lieu CELI : 7 930,00 $, deux comptes');
    r = await sm('?sector=none');
    assert(r.accounts.map((a) => a.name).sort().join() === 'Chèques,Guitare' && r.totalCents === 1972000, 'filtre « Sans secteur » : comptes sans secteur seulement');
    r = await sm('?sector=minier&place=celi');
    assert(r.accounts.length === 1 && r.accounts[0].name === 'AAA.TO', 'deux filtres combinés (secteur et lieu)');
    r = await sm('?sector=minier&place=physique');
    assert(r.accounts.length === 0 && r.totalCents === 0, 'filtres sans résultat : liste vide');
    r = await sm('?sector=energie&place=nimporte');
    assert(r.sector === '' && r.place === '' && r.accounts.length === 8, 'filtre inconnu ou sans compte : ignoré (Tous)');
    r = await sm('?sector[]=x');
    assert(r.accounts.length === 8, 'paramètre mal formé : ignoré');
    // Valeur du jour : saisie à la main, date de mise à jour
    const id = A.body.id; const t0 = A.body.valueUpdatedAt;
    await new Promise((x) => setTimeout(x, 15));
    r = await c.put('/api/patrimoine/accounts/' + id, { name: 'Lingot or 1 oz', kind: 'or', qty: 2, valueCents: 650000, purchaseCents: 580000, purchasedAt: '2026-11-02', sector: 'matieres', place: 'physique' });
    assert(r.status === 200 && r.body.valueCents === 650000 && r.body.valueUpdatedAt > t0, 'valeur du jour modifiée : « Mis à jour » avance');
    const t1 = r.body.valueUpdatedAt; await new Promise((x) => setTimeout(x, 15));
    r = await c.put('/api/patrimoine/accounts/' + id, { name: 'Lingot or 1 oz', kind: 'or', qty: 2, valueCents: 650000, purchaseCents: 590000, sector: 'matieres' });
    assert(r.status === 200 && r.body.valueUpdatedAt === t1 && r.body.purchaseCents === 590000 && r.body.purchasedAt === '2026-11-02' && r.body.place === 'physique', 'valeur inchangée : date de mise à jour conservée ; champs absents conservés');
    r = await c.put('/api/patrimoine/accounts/' + id, { name: 'Lingot or 1 oz', kind: 'or', valueCents: 650000, sector: '', place: '', purchaseCents: null, purchasedAt: '' });
    assert(r.status === 200 && r.body.sector === null && r.body.place === null && r.body.purchaseCents === null && r.body.purchasedAt === null, 'champs vidés explicitement : secteur, lieu, achat et date effacés');
    // Valeurs invalides
    const bad = async (b) => (await add(Object.assign({ name: 'X', kind: 'or', valueCents: 100 }, b))).status;
    assert(await bad({ sector: 'zzz' }) === 400 && await bad({ place: 'banque' }) === 400 && await bad({ purchaseCents: -1 }) === 400 && await bad({ purchaseCents: 1.5 }) === 400 && await bad({ purchaseCents: '12' }) === 400, 'secteur, lieu ou achat invalides : 400');
    assert(await bad({ purchasedAt: '2026-13-40' }) === 400 && await bad({ purchasedAt: '2999-01-01' }) === 400 && await bad({ purchasedAt: 'hier' }) === 400 && await bad({ kind: 'bitcoin' }) === 400 && await bad({ valueCents: -5 }) === 400, 'date d’achat (impossible, future, texte), type ou valeur invalides : 400');
    // Isolation
    r = await o.c.get('/api/patrimoine/summary');
    assert(r.body.accounts.length === 0 && r.body.totalCents === 0 && r.body.sectors.length === 0, 'isolation : l’autre compte ne voit rien');
    assert((await o.c.put('/api/patrimoine/accounts/' + id, { name: 'Pris', kind: 'or', valueCents: 1 })).status === 404, 'isolation : modifier le compte d’un autre : 404');
    // Retrait d'un compte : le filtre qui n'a plus de compte disparaît du menu
    const cuu = (await sm('?sector=technologie')).accounts[0].id;
    await c.del('/api/patrimoine/accounts/' + cuu);
    r = await sm('?sector=technologie');
    assert(r.sector === '' && !r.sectors.some((x) => x.id === 'technologie'), 'filtre : un secteur sans compte quitte le menu');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
