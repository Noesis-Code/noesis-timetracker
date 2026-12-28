// Usage : node test/patrimoine-dettes-test.js : Capitale lot 4 « Dettes » (28 déc. 2026) : table patrimoine_debts, valeur nette (actifs moins dettes) au centime près,
// un seul point par jour (America/Montreal), plafond de 3 660 points, validation, isolation, 401, export, cascade, et RIEN de ces données chez un tiers
// (received(), vues d'expert Trade) ni dans les totaux de Trade. Partie 1 : bibliothèques en processus (base temporaire) ; partie 2 : serveur HTTP réel.
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-dettes-');
process.env.TRADE2_ALLOWED_USER_IDS = 'e1,f1';

(async () => {
  // ================= Partie 1 : bibliothèques =================
  const db = require('../server/db');
  const P = require('../server/lib/patrimoine');
  const T2 = require('../server/lib/trade2');
  const X = require('../server/lib/trade2/experts');
  const { buildUserExport } = require('../server/lib/dataexport');
  const { deleteAccountData } = require('../server/lib/accountdeletion');
  const mk = (id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, id, new Date().toISOString());
  ['e1', 'f1', 'u1', 'u2'].forEach(mk);
  require('../server/lib/modules').setModules('e1', { trade2: true }); require('../server/lib/modules').setModules('f1', { trade2: true });

  assert(!T2.OTHER_KINDS.includes('dette') && ['hypotheque', 'pret', 'marge', 'carte'].every((k) => P.DEBT_KINDS.includes(k) && !T2.OTHER_KINDS.includes(k) && !P.KINDS.includes(k)), 'aucun type de dette n’est un type de compte ni un « autre investissement » de Trade');

  // Valeur nette = actifs - dettes, y compris la ligne « Trade (courtier) » (source trade2).
  P.addAccount('u1', { name: 'Banque', kind: 'bank', valueCents: 123456 }, 'manuel');
  const pos = T2.addPosition('u1', { symbol: 'AAPL', name: 'Apple', sector: 'Technologie', accountType: 'CELI' }, 'manuel');
  T2.addPurchase('u1', pos.id, { date: '2025-01-02', quantity: 10, priceCents: 10001 }, 'manuel');
  const line = P.listAccounts('u1').find((a) => a.source === T2.LINE_SOURCE);
  assert(line && line.valueCents > 0, 'la ligne Trade (courtier) existe dans Patrimoine');
  const tradeBefore = JSON.stringify(T2.getPortfolio('u1'));
  P.addDebt('u1', { name: 'Hypothèque maison', kind: 'hypotheque', balanceCents: 30000033 });
  P.addDebt('u1', { name: 'Prêt auto', kind: 'pret', balanceCents: 1999 });
  const L = P.listDebts('u1');
  const sum = P.summary('u1');
  assert(sum.totalCents === 123456 + line.valueCents, 'le total des actifs du résumé garde son sens (dettes non soustraites, anneau inchangé)');
  assert(L.totalCents === 30000033 + 1999 && L.assetsCents === sum.totalCents && L.netCents === sum.totalCents - L.totalCents, 'valeur nette = actifs (Trade compris) - dettes, au centime près');
  assert(JSON.stringify(T2.getPortfolio('u1')) === tradeBefore, 'le total et le portefeuille Trade sont inchangés par une dette');
  assert(!P.summary('u1').categories.some((c) => /dette|hypoth/i.test(c.label)), 'le résumé (anneau) ne contient aucune dette');
  const nw = P.networth('u1').points;
  assert(nw.length === 1 && nw[0].netCents === L.netCents && nw[0].assetsCents === L.assetsCents && nw[0].debtsCents === L.totalCents, 'un point du jour, égal aux actifs moins les dettes');

  // Un seul point par jour ; écrasé ; plafond.
  P.recordPoint('u1'); P.recordPoint('u1'); P.summary('u1');
  assert(db.prepare('SELECT COUNT(*) n FROM patrimoine_networth_points WHERE userId = ?').get('u1').n === 1, 'jamais plus d’un point par jour (lectures et écritures répétées)');
  const d0 = Date.UTC(2020, 0, 1, 15);
  for (let i = 0; i < 3700; i++) P.recordPoint('u1', d0 + i * 86400000);
  const cnt = db.prepare('SELECT COUNT(*) n, MIN(date) lo FROM patrimoine_networth_points WHERE userId = ?').get('u1');
  assert(cnt.n === 3660, 'plafond de 3 660 points par compte');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal' }).format(new Date());
  assert(db.prepare('SELECT 1 FROM patrimoine_networth_points WHERE userId = ? AND date = ?').get('u1', today) || cnt.lo > '2020-01-01', 'les plus anciens points sont supprimés en premier');
  assert(db.prepare("SELECT COUNT(*) n FROM patrimoine_networth_points WHERE userId = 'u1' AND date = '2020-01-01'").get().n === 0, 'le plus ancien point a disparu');
  const nwu2 = P.networth('u2');
  assert(nwu2.points.length === 0, 'aucun point pour un compte vide (pas de point à zéro)');

  // Rien chez un tiers : received() et vues d'expert Trade.
  P.addAccount('e1', { name: 'Compte expert', kind: 'bank', valueCents: 500000 }, 'manuel');
  P.addDebt('e1', { name: 'SECRET-DETTE-NOM', kind: 'carte', balanceCents: 9876543, note: 'SECRET-DETTE-NOTE' });
  const ex = db.prepare("INSERT INTO patrimoine_shares (ownerId, toUserId, level, consentAt) VALUES ('e1', 'f1', 'total', ?)").run(new Date().toISOString());
  db.prepare('INSERT INTO patrimoine_share_accounts (shareId, accountId) VALUES (?, ?)').run(Number(ex.lastInsertRowid), P.listAccounts('e1')[0].id);
  db.prepare("INSERT INTO follows (followerId, followeeId, status, createdAt) VALUES ('f1', 'e1', 'accepted', ?)").run(new Date().toISOString());
  const rec = JSON.stringify(P.received('f1'));
  assert(rec.includes('Compte expert') && !rec.includes('SECRET-DETTE') && !rec.includes('9876543') && !rec.includes('4876543'), 'received() : aucune dette, aucune valeur nette (ni total partiel)');
  const buy = (u, s) => { const p = T2.addPosition(u, { symbol: s, name: s + ' inc.', sector: 'Technologie', accountType: 'CELI' }, 'manuel'); T2.addPurchase(u, p.id, { date: '2025-01-02', quantity: 10, priceCents: 10000 }, 'manuel'); };
  buy('e1', 'MSFT'); buy('f1', 'MSFT');
  const code = X.putExpertSettings('e1', { enabled: true, exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION, showAmounts: true, delayHours: 0, consent: true, displayName: 'Expert', mode: 'code' }).code;
  X.setPrefs('f1', { compareEnabled: true }); X.setPrefs('e1', { compareEnabled: true });
  const fl = X.follow('f1', { code, consent: true });
  const views = JSON.stringify([X.expertPortfolio('f1', fl.id), X.compare('f1', fl.id), X.listExperts('f1'), T2.getPortfolio('e1')]);
  assert(views.includes('MSFT') && !views.includes('SECRET-DETTE') && !views.includes('9876543') && !views.includes('netCents') && !views.includes('debtsCents'), 'vues d’expert Trade : aucune dette ni valeur nette');
  assert(JSON.stringify(T2.getPortfolio('e1')).includes('Compte expert') === false && !JSON.stringify(T2.getPortfolio('e1')).includes('SECRET'), 'le portefeuille Trade ne voit pas les dettes');

  const tradeExp = JSON.stringify(require('../server/lib/trade2/exportdata').exportTrade('e1'));
  assert(!tradeExp.includes('SECRET-DETTE') && !tradeExp.includes('9876543') && !tradeExp.includes('networthPoints'), 'l’export Trade (destiné à un tiers) ne contient aucune dette');
  // Export et cascade.
  const exp = buildUserExport('e1');
  assert(exp.patrimoine.debts.length === 1 && exp.patrimoine.debts[0].balanceCents === 9876543 && exp.patrimoine.networthPoints.length >= 1, 'l’export contient les dettes et les points sous patrimoine');
  deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get('e1'));
  assert(db.prepare("SELECT COUNT(*) n FROM patrimoine_debts WHERE userId = 'e1'").get().n === 0 && db.prepare("SELECT COUNT(*) n FROM patrimoine_networth_points WHERE userId = 'e1'").get().n === 0, 'suppression du compte : dettes et points effacés');
  assert(db.prepare("SELECT COUNT(*) n FROM patrimoine_debts WHERE userId = 'u1'").get().n === 2, 'les dettes des autres comptes sont intactes');

  // ================= Partie 2 : HTTP =================
  const s = await startServer();
  try {
    const anon = require('./fonctionnel-lib').client(s.base);
    for (const [m, u] of [['get', '/api/patrimoine/debts'], ['get', '/api/patrimoine/networth'], ['post', '/api/patrimoine/debts'], ['put', '/api/patrimoine/debts/1'], ['delete', '/api/patrimoine/debts/1']]) {
      const r = await (m === 'get' ? anon.get(u) : m === 'post' ? anon.post(u, {}) : m === 'put' ? anon.put(u, {}) : anon.del(u));
      assert(r.status === 401, '401 sans session : ' + m + ' ' + u);
    }
    const a = await newUser(s.base, 'dt1'), b = await newUser(s.base, 'dt2');
    const post = (body) => a.c.post('/api/patrimoine/debts', body);
    const ok = { name: 'Hypothèque', kind: 'hypotheque', balanceCents: 25000000 };
    for (const [bad, why] of [[{ ...ok, name: 'A' }, 'nom trop court'], [{ ...ok, name: 'x'.repeat(61) }, 'nom trop long'], [{ ...ok, name: '  ' }, 'nom vide'], [{ ...ok, name: 'ab\u0007c' }, 'caractère de contrôle'],
      [{ ...ok, kind: 'dette' }, 'type inconnu'], [{ ...ok, kind: undefined }, 'type absent'], [{ ...ok, balanceCents: -1 }, 'solde négatif'], [{ ...ok, balanceCents: 10.5 }, 'solde décimal'],
      [{ ...ok, balanceCents: '1000' }, 'solde texte'], [{ ...ok, balanceCents: 100000000001 }, 'solde énorme'], [{ name: 'Sans solde', kind: 'pret' }, 'solde absent (aucun montant prérempli)'], [{ ...ok, note: 'n'.repeat(121) }, 'note trop longue']]) {
      assert((await post(bad)).status === 400, 'refusé : ' + why);
    }
    const c1 = await post(ok);
    assert(c1.status === 200 && c1.body.id && c1.body.name === 'Hypothèque' && c1.body.kind === 'hypotheque' && c1.body.balanceCents === 25000000 && c1.body.valueUpdatedAt, 'création');
    assert((await post({ name: 'Solde zéro', kind: 'carte', balanceCents: 0 })).status === 200, 'solde à zéro accepté');
    const asset = await a.c.post('/api/patrimoine/accounts', { name: 'Banque', kind: 'bank', valueCents: 100001 });
    let L = (await a.c.get('/api/patrimoine/debts')).body;
    assert(L.debts.length === 2 && L.totalCents === 25000000 && L.assetsCents === 100001 && L.netCents === 100001 - 25000000, 'liste, total des dettes et valeur nette (négative permise, au centime près)');
    const u = await a.c.put('/api/patrimoine/debts/' + c1.body.id, { name: 'Hypothèque 2', kind: 'hypotheque', balanceCents: 24000000 });
    assert(u.status === 200 && u.body.balanceCents === 24000000 && u.body.name === 'Hypothèque 2', 'modification');
    assert((await a.c.put('/api/patrimoine/debts/' + c1.body.id, { name: 'Hypothèque 2', kind: 'pret' })).body.balanceCents === 24000000, 'un solde absent garde sa valeur à la modification');
    assert((await a.c.put('/api/patrimoine/debts/' + c1.body.id, { name: 'Hypothèque 2', kind: 'pret', balanceCents: -5 })).status === 400, 'modification : solde négatif refusé');
    assert((await a.c.put('/api/patrimoine/debts/abc', {})).status === 400 && (await a.c.del('/api/patrimoine/debts/9999999')).status === 404, 'identifiant invalide 400, inconnu 404');
    // Isolation
    assert((await b.c.get('/api/patrimoine/debts')).body.debts.length === 0 && (await b.c.get('/api/patrimoine/networth')).body.points.length === 0, 'un autre compte ne voit ni dettes ni points');
    assert((await b.c.put('/api/patrimoine/debts/' + c1.body.id, { name: 'Pirate', kind: 'pret', balanceCents: 1 })).status === 404 && (await b.c.del('/api/patrimoine/debts/' + c1.body.id)).status === 404, 'modifier ou supprimer la dette d’un autre : 404');
    assert((await a.c.get('/api/patrimoine/debts')).body.debts.find((d) => d.id === c1.body.id).name === 'Hypothèque 2', 'la dette de A est intacte');
    // Injection SQL : traitée comme du texte
    const inj = await post({ name: "x'); DROP TABLE patrimoine_debts;--", kind: 'autre', balanceCents: 1 });
    assert(inj.status === 200 && (await a.c.get('/api/patrimoine/debts')).body.debts.length === 3, 'SQL paramétré : le texte piégé reste du texte');
    // Valeur nette et points via HTTP
    await a.c.get('/api/patrimoine/summary'); await a.c.get('/api/patrimoine/summary');
    const N = (await a.c.get('/api/patrimoine/networth')).body.points;
    L = (await a.c.get('/api/patrimoine/debts')).body;
    assert(N.length === 1 && N[0].netCents === L.netCents && N[0].netCents === N[0].assetsCents - N[0].debtsCents && /^\d{4}-\d{2}-\d{2}$/.test(N[0].date), 'networth : un seul point du jour, net = actifs - dettes');
    await a.c.put('/api/patrimoine/accounts/' + asset.body.id, { name: 'Banque', kind: 'bank', valueCents: 5000000 });
    const N2 = (await a.c.get('/api/patrimoine/networth')).body.points;
    assert(N2.length === 1 && N2[0].assetsCents === 5000000 && N2[0].netCents === 5000000 - (await a.c.get('/api/patrimoine/debts')).body.totalCents, 'écrire un compte écrase le point du jour');
    assert((await a.c.del('/api/patrimoine/debts/' + c1.body.id)).status === 200 && (await a.c.get('/api/patrimoine/debts')).body.debts.length === 2, 'suppression');
    // Partage : aucune dette chez le destinataire
    for (const uu of [a, b]) await uu.c.put('/api/profile/' + uu.id + '/modules', { modules: { community: true } });
    const f = await b.c.post('/api/follows', { followeeId: a.id });
    await a.c.post('/api/follows/' + f.body.id + '/accept', {});
    const sh = await a.c.put('/api/patrimoine/shares', { toUserId: b.id, level: 'total', accountIds: [asset.body.id], consent: true });
    assert(sh.status === 200, 'partage créé');
    const rb = await b.c.get('/api/patrimoine');
    assert(rb.body.received.length === 1 && rb.body.received[0].total === 5000000, 'Reçus : seul le compte partagé, son montant exact');
    assert(!/balanceCents|debtsCents|netCents|Hypoth|dette/i.test(JSON.stringify(rb.body)), 'Reçus : aucune dette ni valeur nette chez le destinataire');
    // Plafond de dettes
    let last = null; for (let i = 0; i < 100; i++) { last = await post({ name: 'Dette ' + i, kind: 'autre', balanceCents: i }); if (last.status !== 200) break; }
    assert(last.status === 409, 'plafond de 100 dettes (409)');
  } finally { s.stop(); }

  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
