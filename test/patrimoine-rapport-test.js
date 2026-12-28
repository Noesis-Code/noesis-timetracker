// Usage : node test/patrimoine-rapport-test.js : Patrimoine lot 4 « Rapports » (28 déc. 2026) : export CSV pour le comptable, montants identiques à l'écran au centime,
// isolation entre comptes, protection des cellules, BOM et séparateurs, section Trade absente si le module est éteint, versements annoncés exclus, en-têtes, compte vide, tailles.
// Partie 1 : bibliothèques en processus (Trade allumé pour des ids autorisés) ; partie 2 : serveur HTTP réel.
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-rapport-');
process.env.TRADE2_ALLOWED_USER_IDS = 'r1,r2';

const splitLine = (l) => { const out = []; let cur = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ';') { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
const parse = (csv) => csv.replace(/^\uFEFF/, '').split('\r\n').filter((l, i, a) => i < a.length - 1).map((l) => (l === '' ? [] : splitLine(l)));
const dec = (c) => { const a = Math.abs(c); return (c < 0 ? '-' : '') + Math.floor(a / 100) + ',' + String(a % 100).padStart(2, '0'); };

(async () => {
  const db = require('../server/db');
  const P = require('../server/lib/patrimoine');
  const R = require('../server/lib/patrimoine-rapport');
  const T2 = require('../server/lib/trade2');
  const DV = require('../server/lib/trade2/dividends');
  const M = require('../server/lib/modules');
  const mk = (id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, id, new Date().toISOString());
  ['r1', 'r2', 'r3', 'r4'].forEach(mk);
  M.setModules('r1', { trade2: true }); M.setModules('r2', { trade2: true });
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal', year: 'numeric' }).format(new Date());

  // Données : r1 (avec Trade), r2 (autre compte, Trade), r3 (Trade éteint), r4 (vide).
  P.addAccount('r1', { name: '=1+1', kind: 'bank', valueCents: 123456 }, 'manuel');
  P.addAccount('r1', { name: 'Or; "lingot"', kind: 'or', valueCents: 7 }, 'manuel');
  P.addDebt('r1', { name: 'Hypothèque', kind: 'hypotheque', balanceCents: 30000033 });
  P.addDebt('r1', { name: '@carte', kind: 'carte', balanceCents: 1999 });
  const pos = T2.addPosition('r1', { symbol: 'AAPL', name: 'Apple', sector: 'Technologie', accountType: 'CELI' }, 'manuel');
  T2.addPurchase('r1', pos.id, { date: '2025-01-02', quantity: 10.5, priceCents: 10001 }, 'manuel');
  T2.setPrice('r1', { symbol: 'AAPL', date: '2025-06-01', priceCents: 12345 });
  await DV.addDividend('r1', { payDate: year + '-01-02', symbol: 'AAPL', amountCents: 1234, currency: 'CAD', status: 'paid' });
  await DV.addDividend('r1', { payDate: year + '-01-03', symbol: 'AAPL', amountCents: 555, currency: 'CAD', status: 'paid' });
  await DV.addDividend('r1', { payDate: (Number(year) + 1) + '-12-31', symbol: 'ANNONCE', amountCents: 99999, currency: 'CAD', status: 'announced' });
  await DV.addFee('r1', { date: year + '-01-04', amountCents: 999, currency: 'CAD', category: 'Commission' });
  await DV.addFee('r1', { date: year + '-01-05', amountCents: 250, currency: 'CAD', category: 'Change' });
  P.addAccount('r2', { name: 'SECRET-AUTRE', kind: 'bank', valueCents: 424242 }, 'manuel');
  P.addDebt('r2', { name: 'SECRET-DETTE', kind: 'pret', balanceCents: 777 });
  P.addAccount('r3', { name: 'Banque 3', kind: 'bank', valueCents: 5000 }, 'manuel');
  P.addDebt('r3', { name: 'Marge 3', kind: 'marge', balanceCents: 1500 });

  const out = R.report('r1', year);
  const csv = out.csv, rows = parse(csv);
  assert(csv.charCodeAt(0) === 0xFEFF && csv.endsWith('\r\n') && !csv.slice(1).includes('\uFEFF'), 'BOM au début, fin de ligne CRLF');
  assert(rows.some((r) => r.length === 0), 'sections séparées par une ligne vide');
  const titles = rows.filter((r, i) => r.length === 1 && (i === 0 || rows[i - 1].length === 0)).map((r) => r[0]);
  assert(titles[0].startsWith('Comptes Patrimoine') && titles[1] === 'Dettes' && titles[2] === 'Valeur nette' && titles[3].startsWith('Trade : positions') && titles[4] === 'Trade : dividendes ' + year && titles[5] === 'Trade : frais payés ' + year && titles.length === 6, 'six sections dans l’ordre : ' + titles.join(' | '));
  const body = (title) => { const i = rows.findIndex((r) => r.length === 1 && r[0].startsWith(title)); const j = rows.findIndex((r, k) => k > i && r.length === 0); return rows.slice(i + 2, j < 0 ? undefined : j); };

  // Concordance au centime avec les fonctions que les routes de l'écran utilisent.
  const S = P.summary('r1', {}), D = P.listDebts('r1');
  const acc = body('Comptes Patrimoine');
  const accountRows = acc.slice(0, -1);
  assert(accountRows.length === S.accounts.length && S.accounts.every((a, i) => acc[i][2] === dec(a.valueCents)), 'comptes : chaque valeur = celle du résumé (ligne Trade comprise) : ' + S.accounts.map((a) => a.name).join(','));
  assert(S.accounts.some((a) => a.name === 'Trade (courtier)') && acc.some((r) => r[0] === 'Trade (courtier)'), 'la ligne Trade (courtier) est reprise telle quelle');
  assert(acc[acc.length - 1][2] === dec(S.totalCents), 'total des comptes = total du résumé');
  const debts = body('Dettes');
  assert(debts.length === D.debts.length + 1 && D.debts.every((x, i) => debts[i][2] === dec(x.balanceCents)) && debts[debts.length - 1][2] === dec(D.totalCents), 'dettes : soldes et total = ceux de la route des dettes');
  const nw = body('Valeur nette');
  assert(nw[0][1] === dec(D.assetsCents) && nw[1][1] === dec(D.totalCents) && nw[2][1] === dec(D.netCents) && D.netCents === S.totalCents - D.totalCents, 'valeur nette : actifs, dettes, net identiques à l’écran');
  const port = T2.getPortfolio('r1'), positions = T2.listPositions('r1');
  const tp = body('Trade : positions');
  assert(tp.length === 2 && tp[0][0] === 'AAPL' && tp[0][1] === 'CELI' && tp[0][2] === '10,5' && tp[0][3] === dec(positions[0].valueCents) && tp[0][4] === 'CAD' && tp[1][3] === dec(port.broker.valueCents), 'positions : quantité, valeur et total = portefeuille de Trade');
  assert(tp[1][3] === acc.find((r) => r[0] === 'Trade (courtier)')[2], 'la valeur de Trade est la même dans les comptes et dans les positions');
  const dl = DV.listDividends('r1', { year }), td = body('Trade : dividendes');
  assert(td.length === dl.dividends.length + 1 && dl.dividends.every((x) => td.some((r) => r[0] === x.date && r[1] === x.symbol && r[2] === dec(x.amountCents) && r[4] === dec(x.cadCents))) && td[td.length - 1][4] === dec(dl.byYear.find((g) => String(g.year) === year).totalCents) && td[td.length - 1][4] === dec(1789), 'dividendes : montants, montants CAD et total = route des dividendes');
  assert(!csv.includes('ANNONCE') && !csv.includes('999,99'), 'versements annoncés exclus');
  const fl = DV.listFees('r1', { year }), tf = body('Trade : frais payés');
  assert(tf.length === fl.fees.length + 1 && fl.fees.every((x) => tf.some((r) => r[0] === x.date && r[1] === x.category && r[2] === dec(x.amountCents) && r[4] === dec(x.cadCents))) && tf[tf.length - 1][4] === dec(1249), 'frais : montants et total = route des frais');
  assert(!/%|\bTRI\b|rendement|\bgain/i.test(csv), 'aucune colonne de pourcentage, de TRI ni de gain');

  // Cellules protégées et échappement.
  assert(csv.includes("'=1+1;Compte bancaire;1234,56") && csv.includes("'@carte;Carte de crédit;19,99"), 'nom commençant par = ou @ : préfixé');
  assert(csv.includes('"Or; ""lingot"""'), 'point-virgule et guillemets dans un nom : cellule entre guillemets');
  assert(csv.includes(';300000,33') && /;-?\d+,\d{2}\r\n/.test(csv), 'virgule décimale, deux décimales');

  // Isolation.
  assert(!csv.includes('SECRET') && !csv.includes('4242,42') && !csv.includes('7,77') && !csv.includes('Banque 3'), 'aucune ligne d’un autre compte');
  const o2 = R.report('r2', year).csv;
  assert(o2.includes('SECRET-AUTRE') && !o2.includes('Hypothèque') && !o2.includes('=1+1'), 'le compte r2 ne voit que ses lignes');

  // Trade éteint : section absente, reste valide.
  M.setModules('r2', { trade2: false });
  const off = R.report('r2', year).csv;
  assert(!/Trade : /.test(off) && /Valeur nette/.test(off) && /SECRET-AUTRE/.test(off), 'Trade éteint : aucune section Trade');
  const o3 = parse(R.report('r3', year).csv);
  assert(!o3.some((r) => /Trade/.test(r[0])) && o3.some((r) => r[0] === 'Banque 3' && r[2] === '50,00'), 'compte sans Trade : sections Patrimoine seules');

  // Compte sans données.
  const e = parse(R.report('r4', year).csv);
  assert(e[0][0].startsWith('Comptes Patrimoine') && e.some((r) => r[0] === 'Valeur nette' && r[1] === '0,00') && e.filter((r) => r.length === 0).length === 2, 'compte vide : fichier valide, sections vides, valeur nette 0,00');

  // Année : validation.
  for (const bad of ['1999', '20x4', '202', '20250', String(Number(year) + 2), '', ' 2025', '2025-01', '-2025']) {
    let st = 0; try { if (bad === '') { R.cleanYear(''); st = 200; } else R.cleanYear(bad); st = 200; } catch (er) { st = er.status; }
    if (bad === '') assert(st === 200, 'année vide : année en cours'); else assert(st === 400, 'année refusée : ' + bad);
  }
  assert(R.cleanYear(undefined) === year && R.cleanYear('2000') === '2000' && R.cleanYear(String(Number(year) + 1)) === String(Number(year) + 1), 'bornes 2000 à année + 1, défaut = année en cours');

  // Tailles : 100 comptes, 100 dettes.
  for (let i = 0; i < 99; i++) P.addAccount('r4', { name: 'Compte ' + i, kind: 'bank', valueCents: 1000 + i }, 'manuel');
  for (let i = 0; i < 100; i++) P.addDebt('r4', { name: 'Dette ' + i, kind: 'autre', balanceCents: 500 + i });
  const t0 = Date.now(), big = R.report('r4', year).csv;
  assert(Date.now() - t0 < 2000 && big.length < 100000 && big.split('\r\n').length > 200, 'gros fichier (100 comptes, 100 dettes) : rapide et de taille raisonnable (' + big.length + ' o)');
  const Sb = P.summary('r4', {}), Db = P.listDebts('r4');
  assert(big.includes(';' + dec(Sb.totalCents) + '\r\n') && big.includes(';' + dec(Db.netCents) + '\r\n'), 'gros fichier : totaux = écran');

  // ================= Partie 2 : HTTP =================
  const s = await startServer();
  try {
    const anon = require('./fonctionnel-lib').client(s.base);
    assert((await anon.get('/api/patrimoine/report')).status === 401 && (await anon.get('/api/patrimoine/report?year=2025')).status === 401, '401 sans session');
    const a = await newUser(s.base, 'rp1'), b = await newUser(s.base, 'rp2');
    await a.c.post('/api/patrimoine/accounts', { name: '=cmd|x', kind: 'bank', valueCents: 100001 });
    await a.c.post('/api/patrimoine/debts', { name: 'Marge A', kind: 'marge', balanceCents: 2500 });
    await b.c.post('/api/patrimoine/accounts', { name: 'SECRET-B', kind: 'bank', valueCents: 999 });
    for (const bad of ['1999', 'abc', '20250', '2099', '2025-01-01', '']) {
      const r = await a.c.get('/api/patrimoine/report?year=' + encodeURIComponent(bad));
      if (bad === '') assert(r.status === 200, 'year vide : année en cours'); else assert(r.status === 400, 'année invalide refusée : ' + bad);
    }
    assert((await a.c.get('/api/patrimoine/report?year=2025&year=2026')).status === 400, 'année répétée refusée');
    const r = await a.c.get('/api/patrimoine/report?year=2025');
    assert(r.status === 200, 'téléchargement 200');
    const g = (k) => r.headers.get(k);
    assert(/^text\/csv; charset=utf-8/i.test(g('content-type')) && g('content-disposition') === 'attachment; filename="patrimoine-2025.csv"' && /no-store/.test(g('cache-control')), 'en-têtes : text/csv utf-8, pièce jointe patrimoine-2025.csv, no-store');
    assert(/no-store/.test((await a.c.get('/api/patrimoine/report?year=1999')).headers.get('cache-control')), 'erreur aussi en no-store');
    const txt = r.text;
    const hr = parse(txt);
    const sum = (await a.c.get('/api/patrimoine/summary')).body, debts = (await a.c.get('/api/patrimoine/debts')).body;
    assert(txt.charCodeAt(0) === 0xFEFF && txt.includes("'=cmd|x;Compte bancaire;1000,01"), 'HTTP : BOM et cellule protégée');
    assert(hr.some((x) => x[0] === 'Total' && x[2] === dec(sum.totalCents)) && hr.some((x) => x[0] === 'Valeur nette' && x[1] === dec(debts.netCents)) && hr.some((x) => x[0] === 'Actifs' && x[1] === dec(debts.assetsCents)), 'HTTP : montants identiques à ceux des routes summary et debts');
    assert(!txt.includes('SECRET-B') && !/Trade : /.test(txt), 'HTTP : aucune donnée d’un autre compte ; module Trade éteint : aucune section Trade');
    const tb = (await b.c.get('/api/patrimoine/report?year=2026')).text;
    assert(tb.includes('SECRET-B') && !tb.includes('Marge A') && !tb.includes('cmd'), 'HTTP : le compte B ne voit que ses lignes');
  } finally { s.stop(); }

  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
