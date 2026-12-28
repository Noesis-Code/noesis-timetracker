// Usage : node test/trade2-import-test.js — Trade 2 : import CSV (positions et achats) avec aperçu. Tout ou rien, doublons ignorés, USD converti, isolement,
// module inactif, limites (taille, lignes, débit), et aucune trace du texte du fichier. Aucun appel réseau externe.
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2i-');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const FX = require('../server/lib/trade2/fx');
const I = require('../server/lib/trade2/importcsv');
const { moduleGate } = require('../server/lib/modulegate');

const now0 = new Date().toISOString();
['i1', 'i2', 'i3', 'z9'].forEach((id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, id, now0));
process.env.TRADE2_ALLOWED_USER_IDS = 'i1,i2,i3';
['i1', 'i2', 'i3'].forEach((u) => M.setModules(u, { trade2: true }));
const TODAY = T.calc.todayMontreal();
const day = (n) => T.calc.addDays(TODAY, n);
const cnt = (sql, ...a) => Number(db.prepare(sql).get(...a).n);
FX.setHttp(async () => ({ status: 200, body: { observations: [{ d: day(-1), FXUSDCAD: { v: '1.4000' } }] } }));

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base;
const post = async (user, what, text, keepLimits) => {
  if (!keepLimits) I.resetLimits();
  const r = await fetch(base + '/api/trade2/import/' + what, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: JSON.stringify({ text }) });
  const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch (e) { /* vide */ }
  return { status: r.status, body: j };
};
const H = 'symbole;quantité;prix;devise;date d’achat;type de compte;secteur';

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    const ok = [H, 'xeqt;10;30,50;CAD;2025-01-02;CELI;Marché large', 'XEQT;5;31;CAD;2025-02-03;CELI;', 'VFV;2,5;100.25;CAD;2025-03-04;REER;', ''].join('\r\n');
    assert((await post(null, 'preview', ok)).status === 401, '401 sans session');
    const off = await post('z9', 'preview', ok);
    assert(off.status === 403 && off.body.code === 'module_off', '403 module inactif');

    let r = await post('i1', 'preview', ok);
    assert(r.status === 200 && r.body.ok && r.body.positions === 2 && r.body.purchases === 3 && r.body.ignored === 0 && r.body.errorsCount === 0, 'aperçu : 2 positions, 3 achats, aucune erreur');
    assert(r.body.rows[0].symbol === 'XEQT' && r.body.rows[0].priceCents === 3050 && r.body.rows[2].quantity === 2.5 && r.body.rows[2].priceCents === 10025, 'lignes normalisées (symbole en majuscules, virgule décimale, cents)');
    assert(cnt('SELECT COUNT(*) n FROM trade2_positions WHERE userId = ?', 'i1') === 0, 'l’aperçu n’écrit rien');

    r = await post('i1', 'commit', ok);
    assert(r.status === 200 && r.body.positions === 2 && r.body.purchases === 3, 'import : 2 positions, 3 achats');
    const ps = db.prepare('SELECT * FROM trade2_positions WHERE userId = ? ORDER BY symbol').all('i1');
    assert(ps.length === 2 && ps.every((p) => p.source === 'manuel' && p.currency === 'CAD' && !p.originCurrency), 'positions source manuel, CAD');
    assert(ps[0].symbol === 'VFV' && ps[1].symbol === 'XEQT' && ps[1].sector === 'Marché large' && ps[0].sector === 'Autre', 'secteur repris (facultatif sinon « Autre »)');
    assert(cnt('SELECT COUNT(*) n FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE p.userId = ? AND u.source = ?', 'i1', 'manuel') === 3, 'achats manuels');
    const xeqt = ps[1];
    const upd = await fetch(base + '/api/trade2/positions/' + xeqt.id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'x-user': 'i1' }, body: JSON.stringify({ symbol: 'XEQT', accountType: 'CELI', sector: 'Test' }) });
    assert(upd.status === 200, 'une position importée se modifie comme une saisie manuelle');

    // Doublons : réimport identique, puis fichier mêlant ancien et nouveau
    r = await post('i1', 'preview', ok);
    assert(r.body.purchases === 0 && r.body.ignored === 3 && r.body.positions === 0 && !r.body.ok && r.body.rows.every((x) => x.status === 'duplicate'), 'aperçu du même fichier : 3 lignes déjà enregistrées, rien à importer (bouton inactif)');
    r = await post('i1', 'commit', ok);
    assert(r.status === 422 && r.body.code === 'import_nothing' && cnt('SELECT COUNT(*) n FROM trade2_purchases') === 3, 'second import identique : 422, aucun doublon');
    const mix = ok + '\nXEQT;7;32;CAD;2025-04-05;CELI;\nXEQT;10;30,50;CAD;2025-01-02;CELI;';
    r = await post('i1', 'commit', mix);
    assert(r.status === 200 && r.body.purchases === 2 && r.body.ignored === 3 && cnt('SELECT COUNT(*) n FROM trade2_purchases') === 5, 'achats déjà présents ignorés ; un achat déjà présent n’absorbe qu’UNE ligne (la ligne répétée du fichier reste un achat) ; le nouvel achat est ajouté');

    // Séparateur virgule, BOM, guillemets
    const comma = '\uFEFFSymbol,Quantity,Price,Currency,Date,Account,Sector\nSHOP,3,"1 234,5",CAD,2025-05-06,AUTRE,"Techno, logiciels"\n';
    r = await post('i1', 'commit', comma);
    assert(r.status === 200 && r.body.purchases === 1, 'séparateur virgule, BOM, valeur entre guillemets, en-tête anglais');
    const shop = db.prepare("SELECT p.sector s, u.priceCents c FROM trade2_positions p JOIN trade2_purchases u ON u.positionId = p.id WHERE p.userId = 'i1' AND p.symbol = 'SHOP'").get();
    assert(shop.s === 'Techno, logiciels' && shop.c === 123450, 'guillemets et nombre « 1 234,5 » lus');

    // En-tête manquant, vide
    r = await post('i1', 'preview', 'XEQT;10;30;CAD;2025-01-02;CELI\n');
    assert(r.status === 422 && /En-tête/.test(r.body.error) && /symbole;quantité/.test(r.body.error), 'en-tête manquant : 422 avec l’en-tête attendu');
    r = await post('i1', 'preview', '   \n');
    assert(r.status === 422, 'fichier vide : 422');
    r = await post('i1', 'preview', H + '\n');
    assert(r.status === 422 && /aucun achat/.test(r.body.error), 'en-tête seul : 422');
    r = await post('i1', 'preview', 5);
    assert(r.status === 400, 'texte absent : 400');

    // Erreurs par ligne ; tout ou rien
    const before = cnt('SELECT COUNT(*) n FROM trade2_positions WHERE userId = ?', 'i1'), beforeP = cnt('SELECT COUNT(*) n FROM trade2_purchases');
    const bad = [H, 'GOOD;1;10;CAD;2025-01-02;CELI;', ';1;10;CAD;2025-01-02;CELI;', 'QTE;0;10;CAD;2025-01-02;CELI;', 'QTE;abc;10;CAD;2025-01-02;CELI;', 'PRX;1;-3;CAD;2025-01-02;CELI;', 'PRX;1;;CAD;2025-01-02;CELI;',
      'DAT;1;10;CAD;2025-02-30;CELI;', 'DAT;1;10;CAD;' + day(1) + ';CELI;', 'DEV;1;10;EUR;2025-01-02;CELI;', 'CPT;1;10;CAD;2025-01-02;NON_ENREGISTRE;', 'S!;1;10;CAD;2025-01-02;CELI;'].join('\n');
    r = await post('i1', 'preview', bad);
    const lines = r.body.errors.map((e) => e.line);
    assert(r.status === 200 && !r.body.ok && r.body.errorsCount === 10 && lines.join() === '3,4,5,6,7,8,9,10,11,12', 'aperçu : une erreur par numéro de ligne (3 à 12)');
    assert(/Symbole manquant/.test(r.body.errors[0].message) && /date ne peut pas/i.test(r.body.errors[6].message) && /Devise inconnue/.test(r.body.errors[7].message) && /compte inconnu/i.test(r.body.errors[8].message), 'messages en français, au vouvoiement, sans valeur de la ligne');
    r = await post('i1', 'commit', bad);
    assert(r.status === 422 && r.body.code === 'import_errors' && r.body.errors.length === 10, 'commit : 422 avec les erreurs');
    assert(cnt('SELECT COUNT(*) n FROM trade2_positions WHERE userId = ?', 'i1') === before && cnt('SELECT COUNT(*) n FROM trade2_purchases') === beforeP && !db.prepare("SELECT 1 FROM trade2_positions WHERE symbol = 'GOOD'").get(), 'tout ou rien : la ligne valide n’est pas écrite');
    // un échec en cours de transaction annule tout (position existante devenue lecture seule entre deux)
    const qt = db.prepare("INSERT INTO trade2_positions (userId, symbol, name, sector, accountType, currency, source, createdAt) VALUES ('i1', 'QTRD', 'QTRD', 'Autre', 'CELI', 'CAD', 'questrade', ?)").run(now0);
    r = await post('i1', 'preview', H + '\nQTRD;1;10;CAD;2025-01-02;CELI;\n');
    assert(r.body.errorsCount === 1 && /courtier/.test(r.body.errors[0].message), 'valeur synchronisée du courtier : refusée (lecture seule)');
    db.prepare('DELETE FROM trade2_positions WHERE id = ?').run(Number(qt.lastInsertRowid));

    // USD
    db.exec('DELETE FROM trade2_fx'); db.prepare('INSERT INTO trade2_fx (date, rate, fetchedAt) VALUES (?, ?, ?)').run('2025-06-30', 1.3, '2000-01-01T00:00:00.000Z');
    const usd = H + '\nLIT;10;30;USD;2025-07-01;CELI;Lithium\nLIT;5;31;USD;2025-07-02;CELI;\n';
    r = await post('i2', 'commit', usd);
    assert(r.status === 200 && r.body.purchases === 2, 'USD : importé');
    const lit = db.prepare("SELECT * FROM trade2_positions WHERE userId = 'i2' AND symbol = 'LIT'").get();
    assert(lit.originCurrency === 'USD' && lit.currency === 'CAD', 'position USD : devise d’origine USD, montants en CAD');
    assert(db.prepare('SELECT priceCents p FROM trade2_purchases WHERE positionId = ? AND date = ?').get(lit.id, '2025-07-01').p === 3900, 'achat USD converti au taux de sa date (1,30)');
    r = await post('i2', 'preview', H + '\nLIT;1;10;CAD;2025-08-01;CELI;\n');
    assert(r.body.errorsCount === 1 && /Devise différente/.test(r.body.errors[0].message), 'devise différente de la position existante : refusée');
    r = await post('i2', 'preview', H + '\nMIX;1;10;CAD;2025-08-01;CELI;\nMIX;1;10;USD;2025-08-02;CELI;\n');
    assert(r.body.errorsCount === 1 && r.body.errors[0].line === 3, 'devises mélangées dans le fichier pour un même symbole et compte : erreur sur la ligne en cause');
    db.exec('DELETE FROM trade2_fx');
    FX.setHttp(async () => { throw new Error('réseau coupé'); });
    r = await post('i2', 'preview', H + '\nNEW;1;10;USD;2025-08-01;CELI;\n');
    assert(r.body.errorsCount >= 1 && r.body.errors[0].line === null && /taux de change/i.test(r.body.errors[0].message) && !r.body.ok, 'taux USD/CAD introuvable : erreur claire, rien d’importable');
    FX.setHttp(async () => ({ status: 200, body: { observations: [{ d: day(-1), FXUSDCAD: { v: '1.4000' } }] } }));

    // Isolement entre comptes
    r = await post('i3', 'preview', ok);
    assert(r.body.positions === 2 && r.body.purchases === 3 && r.body.ignored === 0, 'isolement : les achats d’un autre compte ne comptent pas comme doublons');
    await post('i3', 'commit', ok);
    assert(cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'i3'") === 2 && cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'i1' AND symbol = 'VFV'") === 1, 'isolement : chaque compte a ses positions');

    // Limites
    r = await post('i3', 'preview', 'x'.repeat(1000001));
    assert(r.status === 413, 'plus de 1 Mo : 413');
    const many = [H].concat(Array.from({ length: 2001 }, () => 'AAA;1;1;CAD;2025-01-02;CELI;')).join('\n');
    r = await post('i3', 'preview', many);
    assert(r.status === 422 && /2000/.test(r.body.error), 'plus de 2 000 lignes : 422');
    const max = [H].concat(Array.from({ length: 2000 }, (_, i) => 'BIG' + (i % 40) + ';1;' + (1 + i) + ';CAD;2025-01-02;AUTRE;')).join('\n');
    const t0 = Date.now(); r = await post('i3', 'commit', max);
    assert(r.status === 200 && r.body.purchases === 2000 && r.body.positions === 40, '2 000 lignes : importées (' + (Date.now() - t0) + ' ms)');
    const pos500 = [H].concat(Array.from({ length: 600 }, (_, i) => 'P' + i + ';1;1;CAD;2025-01-02;REER;')).join('\n');
    r = await post('i3', 'preview', pos500);
    assert(r.body.errorsCount >= 1 && /500 positions/.test(r.body.errors[0].message), 'plafond de 500 positions respecté');

    // Débit : 20 imports par heure et par compte
    I.resetLimits(); let last = null;
    for (let i = 0; i < 21; i++) last = await post('i2', 'commit', H + '\nX;1;1;CAD;2025-01-02;CELI;\n', true);
    assert(last.status === 429 && /Réessayez/.test(last.body.error), 'limite de débit : 429 au 21e import');
    r = await post('i1', 'preview', ok, true);
    assert(r.status === 200, 'la limite est par compte');

    // Rien du texte n'est conservé
    const SECRET = 'ZZSECRETIMPORTZZ';
    I.resetLimits();
    const logs = []; const lg = console.log, le = console.error, lw = console.warn;
    console.log = (...a) => logs.push(a.join(' ')); console.error = (...a) => logs.push(a.join(' ')); console.warn = (...a) => logs.push(a.join(' '));
    await post('i1', 'commit', H + '\n' + SECRET + ';1;10;CAD;2025-01-02;CELI;' + SECRET + '\n');
    await post('i1', 'preview', H + '\nQQ;1;10;CAD;2025-01-02;CELI;\n' + SECRET + ';x;10;CAD;2025-01-02;CELI;\n');
    console.log = lg; console.error = le; console.warn = lw;
    assert(!logs.some((l) => l.includes(SECRET)), 'aucun journal ne contient le texte du fichier');
    let found = false;
    for (const t of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
      for (const row of db.prepare('SELECT * FROM "' + t.name + '"').all()) if (JSON.stringify(row).includes('QQ;1;10') || JSON.stringify(row).includes('symbole;')) found = true;
    }
    assert(!found, 'aucune table ne contient le texte du fichier (ni ligne brute ni en-tête)');
    assert(!JSON.stringify(db.prepare("SELECT name, sql FROM sqlite_master WHERE name LIKE '%import%'").all()).includes('import'), 'aucune table ni colonne d’import conservant un fichier');
    assert(db.prepare("SELECT 1 FROM trade2_positions WHERE userId = 'i1' AND symbol = ?").get(SECRET) !== undefined, 'le symbole valide (cas du commit) est bien une position ordinaire');

    // Loi 25 : export et suppression
    const ex = require('../server/lib/trade2/exportdata').exportTrade('i1');
    assert(ex.positions.some((p) => p.symbol === 'XEQT') && ex.purchases.length >= 4, 'export Loi 25 : positions et achats importés inclus');
    const E = require('../server/lib/trade2/erase');
    E.deleteAll('i1', E.CONFIRM_WORD);
    assert(cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'i1'") === 0 && cnt("SELECT COUNT(*) n FROM trade2_purchases u LEFT JOIN trade2_positions p ON p.id = u.positionId WHERE p.id IS NULL") === 0, 'suppression globale : positions et achats importés effacés');
  } catch (e) { failed++; console.log('  FAIL exception : ' + e.stack); }
  srv.close();
  if (failed) { console.log('\n' + failed + ' échec(s)'); process.exit(1); }
  console.log('\nTous les tests passent.'); process.exit(0);
})();
