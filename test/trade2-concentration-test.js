// Usage : node test/trade2-concentration-test.js — Trade 2, lot « Concentration » (28 déc. 2026) : répartition par devise et par pays (faits seulement : le pays est SAISI,
// jamais déduit), champ « Pays » facultatif, import CSV avec ou sans colonne pays, export, suppression, isolement, module inactif, aucune fuite vers les vues d'expert.
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2c-');
process.env.TRADE2_TOKEN_KEY = 'a'.repeat(64);
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const X = require('../server/lib/trade2/experts');
const I = require('../server/lib/trade2/importcsv');
const FX = require('../server/lib/trade2/fx');
const { moduleGate } = require('../server/lib/modulegate');
const calc = T.calc;

const now0 = new Date().toISOString();
const USERS = ['c1', 'c2', 'c3', 'f1', 'z9'];
USERS.forEach((id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, 'Nom-' + id, now0));
process.env.TRADE2_ALLOWED_USER_IDS = 'c1,c2,c3,f1';
['c1', 'c2', 'c3', 'f1'].forEach((u) => M.setModules(u, { trade2: true }));
const TODAY = calc.todayMontreal();
const day = (n) => calc.addDays(TODAY, n);
const cnt = (sql, ...a) => Number(db.prepare(sql).get(...a).n);
FX.setHttp(async () => ({ status: 200, body: { observations: [{ d: day(-1), FXUSDCAD: { v: '1.4000' } }] } }));

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base;
const call = async (user, method, url, body) => {
  X.resetLimits(); I.resetLimits();
  const r = await fetch(base + '/api/trade2' + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  return { status: r.status, body: j, text };
};
const mkPos = async (u, symbol, extra) => {
  const p = await call(u, 'POST', '/positions', Object.assign({ symbol, accountType: 'CELI' }, extra));
  if (p.status !== 201) return p;
  await call(u, 'POST', '/positions/' + p.body.id + '/purchases', { date: day(-5), quantity: 10, priceCents: 10000 });
  return p;
};
const grp = (b, label) => (b.groups || []).find((g) => g.label === label);
const H = 'symbole;quantité;prix;devise;date d’achat;type de compte;secteur';

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    // ---- Validation du champ pays ----
    let r = await call('c1', 'POST', '/positions', { symbol: 'AAA', accountType: 'CELI', country: 'Canada' });
    assert(r.status === 201 && r.body.country === 'Canada', 'création avec pays : enregistré et renvoyé');
    r = await call('c1', 'POST', '/positions', { symbol: 'BBB', accountType: 'CELI' });
    assert(r.status === 201 && r.body.country === null, 'pays facultatif : absent = null');
    for (const bad of ['A', 'x'.repeat(41), 'Ca\nnada', 'Ca\u0000', 12, {}, ['Canada']]) {
      const x = await call('c1', 'POST', '/positions', { symbol: 'BAD', accountType: 'CELI', country: bad });
      assert(x.status === 400, 'pays refusé : ' + JSON.stringify(bad).slice(0, 30));
    }
    assert((await call('c1', 'POST', '/positions', { symbol: 'OK1', accountType: 'CELI', country: '  Ét  ' })).body.country === 'Ét', 'pays rogné, 2 caractères acceptés');
    assert((await call('c1', 'POST', '/positions', { symbol: 'OK2', accountType: 'CELI', country: 'x'.repeat(40) })).status === 201, '40 caractères acceptés');
    assert(cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'c1' AND symbol = 'BAD'") === 0, 'une valeur refusée n’écrit rien');
    for (const s of ['OK1', 'OK2']) { const id = db.prepare('SELECT id FROM trade2_positions WHERE userId = ? AND symbol = ?').get('c1', s).id; await call('c1', 'DELETE', '/positions/' + id); }
    for (const s of ['AAA', 'BBB']) { const id = db.prepare('SELECT id FROM trade2_positions WHERE userId = ? AND symbol = ?').get('c1', s).id; await call('c1', 'DELETE', '/positions/' + id); }

    // ---- Vue Pays ----
    assert((await call('c1', 'GET', '/allocation?by=region')).status === 400 && (await call('c1', 'GET', '/allocation?by=sector')).status === 200 && (await call('c1', 'GET', '/allocation?by=account')).status === 200, 'regroupement inconnu : 400 ; secteur et compte inchangés');
    let a = (await call('c1', 'GET', '/allocation?by=country')).body;
    assert(a.by === 'country' && a.groups.length === 0 && a.totalCents === 0, 'aucune position : répartition vide');
    const p1 = await mkPos('c1', 'AAA', { country: 'Canada' });
    await mkPos('c1', 'BBB', { country: 'canada' });
    await mkPos('c1', 'CCC', { country: 'États-Unis' });
    await mkPos('c1', 'DDD');
    db.prepare("INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES ('c1', 'Or', 'or', 1, 50000, 'manuel', ?)").run(now0);
    a = (await call('c1', 'GET', '/allocation?by=country')).body;
    assert(a.groups.length === 3 && grp(a, 'Canada').valueCents === 200000 && grp(a, 'États-Unis').valueCents === 100000, 'pays regroupés sans tenir compte de la casse ; montants en cents');
    assert(grp(a, 'Non précisé').valueCents === 150000, '« Non précisé » : position sans pays + autre investissement (aucun pays deviné)');
    assert(a.totalCents === 450000 && a.groups.reduce((t, g) => t + g.pct, 0) > 99.9 && a.groups.reduce((t, g) => t + g.pct, 0) < 100.1, 'total et pourcentages cohérents');
    const sa = (await call('c1', 'GET', '/allocation?by=sector')).body;
    assert(sa.totalCents === a.totalCents, 'même total que la vue par secteur');
    assert(!/trop|risque|concentr|alerte|bon|mauvais/i.test(JSON.stringify(a)), 'aucun mot de jugement dans la réponse');
    assert(Object.keys(a.groups[0]).sort().join() === 'key,label,pct,valueCents', 'groupes : mêmes champs que les autres vues (aucun score, aucune couleur)');

    // ---- Modification ----
    r = await call('c1', 'PUT', '/positions/' + p1.body.id, { symbol: 'AAA', accountType: 'CELI', country: 'France' });
    assert(r.status === 200 && r.body.country === 'France', 'modification du pays');
    r = await call('c1', 'PUT', '/positions/' + p1.body.id, { symbol: 'AAA', accountType: 'CELI' });
    assert(r.status === 200 && r.body.country === null, 'modification sans pays : effacé');
    r = await call('c1', 'PUT', '/positions/' + p1.body.id, { symbol: 'AAA', accountType: 'CELI', country: 'Ca\tnada' });
    assert(r.status === 400 && db.prepare('SELECT country FROM trade2_positions WHERE id = ?').get(p1.body.id).country === null, 'modification invalide : refusée, rien changé');
    await call('c1', 'PUT', '/positions/' + p1.body.id, { symbol: 'AAA', accountType: 'CELI', country: 'Canada' });
    assert((await call('c1', 'GET', '/positions')).body.positions.find((p) => p.symbol === 'AAA').country === 'Canada', 'la liste des positions porte le pays');

    // ---- Vue Devise ----
    db.prepare("UPDATE trade2_positions SET originCurrency = 'USD' WHERE userId = 'c1' AND symbol = 'CCC'").run();
    let c = (await call('c1', 'GET', '/allocation?by=currency')).body;
    assert(c.by === 'currency' && grp(c, 'CAD').valueCents === 200000 + 100000 && grp(c, 'USD').valueCents === 100000, 'devise d’origine : CAD (par défaut) et USD');
    assert(grp(c, 'Non précisée').valueCents === 50000 && c.groups.length === 3, 'autre investissement sans devise : « Non précisée » (jamais devinée)');
    assert(c.totalCents === 450000, 'total identique');

    // ---- Positions Questrade : lecture seule, pays non modifiable (comme le secteur) ----
    db.prepare("INSERT INTO trade2_positions (userId, symbol, name, sector, accountType, currency, source, createdAt, originCurrency) VALUES ('c1', 'QQQ', 'QQQ', 'Autre', 'REER', 'CAD', 'questrade', ?, 'USD')").run(now0);
    const qid = db.prepare("SELECT id FROM trade2_positions WHERE symbol = 'QQQ'").get().id;
    db.prepare("INSERT INTO trade2_purchases (positionId, date, quantity, priceCents, source) VALUES (?, ?, 1, 20000, 'questrade')").run(qid, day(-3));
    r = await call('c1', 'PUT', '/positions/' + qid, { symbol: 'QQQ', accountType: 'REER', country: 'Canada' });
    assert(r.status === 403 && db.prepare('SELECT country FROM trade2_positions WHERE id = ?').get(qid).country === null, 'position du courtier : pays + autre champ dans le même corps = 403, rien changé');
    for (const body of [{ sector: 'Tech' }, { quantity: 5 }, { priceCents: 100 }, { country: 'Canada', sector: 'Tech' }, {}]) {
      assert((await call('c1', 'PUT', '/positions/' + qid, body)).status === 403, 'position du courtier : corps ' + JSON.stringify(body) + ' refusé (403)');
    }
    a = (await call('c1', 'GET', '/allocation?by=country')).body;
    assert(grp(a, 'Non précisé').valueCents === 150000 + 20000, 'position du courtier sans pays : « Non précisé »');
    r = await call('c1', 'PUT', '/positions/' + qid, { country: 'Canada' });
    assert(r.status === 200 && r.body.country === 'Canada' && r.body.sector === 'Autre' && r.body.source === 'questrade', 'position du courtier : le pays seul est modifiable');
    assert((await call('c1', 'PUT', '/positions/' + qid, { country: 'x' })).status === 400 && (await call('c1', 'PUT', '/positions/' + qid, { country: 'Ca\nnada' })).status === 400, 'pays du courtier : même validation');
    assert(db.prepare('SELECT sector, name, accountType FROM trade2_positions WHERE id = ?').get(qid).sector === 'Autre', 'seul le pays a changé');
    assert(grp((await call('c1', 'GET', '/allocation?by=country')).body, 'Canada').valueCents === 200000 + 20000, 'vue Pays : la position du courtier est comptée dans son pays');
    // Isolation : un autre compte ne peut pas modifier ce pays
    assert((await call('c2', 'PUT', '/positions/' + qid, { country: 'Piraté' })).status === 404 && db.prepare('SELECT country FROM trade2_positions WHERE id = ?').get(qid).country === 'Canada', 'autre compte : 404, pays intact');
    // La synchro conserve le pays
    const SY = require('../server/lib/trade2/sync');
    const feed = (qty, withPos) => () => ({ fetchPortfolio: async () => ({ accounts: [{ externalId: 'A', type: 'REER', positions: withPos ? [{ symbol: 'QQQ', name: 'QQQ', sector: 'Techno', currency: 'USD', quantity: qty, avgCost: 100, lastPrice: 110 }] : [], transactions: [] }] }) });
    SY.resetLimits(); r = await call('c1', 'POST', '/broker/token', { token: 'abcdEFGH1234abcdEFGH1234abcdEFGH1234abcd' });
    SY.setConnector(feed(3, true)); SY.resetLimits(); r = await call('c1', 'POST', '/sync');
    const q2 = db.prepare("SELECT country, sector, source FROM trade2_positions WHERE id = ?").get(qid);
    assert(r.status === 200 && q2 && q2.source === 'questrade' && q2.country === 'Canada', 'la synchro conserve le pays saisi (et met à jour le reste)');
    SY.setConnector(feed(4, true)); SY.resetLimits(); await call('c1', 'POST', '/sync');
    assert(db.prepare('SELECT country FROM trade2_positions WHERE id = ?').get(qid).country === 'Canada', 'une seconde synchro conserve aussi le pays');
    SY.setConnector(feed(0, false)); SY.resetLimits(); await call('c1', 'POST', '/sync');
    assert(!db.prepare('SELECT 1 FROM trade2_positions WHERE id = ?').get(qid), 'position disparue du courtier : retirée avec son pays');
    SY.setConnector(null);
    db.prepare("INSERT INTO trade2_positions (userId, symbol, name, sector, accountType, currency, source, createdAt, originCurrency, country) VALUES ('c1', 'QQQ', 'QQQ', 'Autre', 'REER', 'CAD', 'questrade', ?, 'USD', 'Canada')").run(now0);
    const qid2 = db.prepare("SELECT id FROM trade2_positions WHERE userId = 'c1' AND symbol = 'QQQ'").get().id;
    db.prepare("INSERT INTO trade2_purchases (positionId, date, quantity, priceCents, source) VALUES (?, ?, 1, 20000, 'questrade')").run(qid2, day(-3));
    c = (await call('c1', 'GET', '/allocation?by=currency')).body;
    assert(grp(c, 'USD').valueCents === 120000, 'position du courtier USD : comptée en USD');

    // ---- Isolement et module inactif ----
    await mkPos('c2', 'ZZZ', { country: 'Japon' });
    a = (await call('c1', 'GET', '/allocation?by=country')).body;
    assert(!grp(a, 'Japon') && grp((await call('c2', 'GET', '/allocation?by=country')).body, 'Japon').valueCents === 100000 && !grp((await call('c2', 'GET', '/allocation?by=country')).body, 'Canada'), 'isolement entre comptes');
    assert((await call('c3', 'GET', '/allocation?by=country')).body.groups.length === 0, 'compte sans position : vide');
    for (const by of ['country', 'currency']) {
      const off = await call('z9', 'GET', '/allocation?by=' + by);
      assert(off.status === 403 && off.body.code === 'module_off', 'module inactif : 403 (' + by + ')');
    }
    assert((await call(null, 'GET', '/allocation?by=country')).status === 401, '401 sans session');

    // ---- Import CSV ----
    const withCountry = [H + ';pays', 'xeqt;10;30,50;CAD;2025-01-02;REER;Marché large;Monde', 'XEQT;5;31;CAD;2025-02-03;REER;;', 'VFV;2;100;CAD;2025-03-04;REER;;Canada', ''].join('\r\n');
    let pv = await call('c2', 'POST', '/import/preview', { text: withCountry });
    assert(pv.status === 200 && pv.body.ok && pv.body.positions === 2, 'aperçu avec colonne pays');
    assert((await call('c2', 'POST', '/import/commit', { text: withCountry })).status === 200, 'import avec colonne pays');
    const row = (s) => db.prepare('SELECT country FROM trade2_positions WHERE userId = ? AND symbol = ? AND accountType = ?').get('c2', s, 'REER');
    assert(row('XEQT').country === 'Monde' && row('VFV').country === 'Canada', 'pays importé (première valeur du symbole)');
    const noCol = [H, 'ABC;1;10;CAD;2025-01-02;CELI;Test', ''].join('\n');
    assert((await call('c2', 'POST', '/import/commit', { text: noCol })).status === 200 && db.prepare("SELECT country FROM trade2_positions WHERE userId = 'c2' AND symbol = 'ABC'").get().country === null, 'import sans colonne pays : valide, pays vide');
    const badLen = [H + ';pays', 'DEF;1;10;CAD;2025-01-02;CELI;;X', 'GHI;1;10;CAD;2025-01-02;CELI;;' + 'y'.repeat(41), ''].join('\n');
    pv = await call('c2', 'POST', '/import/commit', { text: badLen });
    assert(pv.status === 422 && pv.body.errorsCount === 2 && /Pays invalide/.test(pv.body.errors[0].message) && cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'c2' AND symbol IN ('DEF','GHI')") === 0, 'pays invalide dans le fichier : erreur par ligne, rien écrit');
    assert(/;secteur;pays/.test(I.HEADER), 'en-tête documenté avec la colonne pays');
    const en = ['symbol;quantity;price;currency;date;account;sector;country', 'JKL;1;10;CAD;2025-01-02;CELI;;Allemagne', ''].join('\n');
    assert((await call('c2', 'POST', '/import/commit', { text: en })).status === 200 && db.prepare("SELECT country FROM trade2_positions WHERE userId = 'c2' AND symbol = 'JKL'").get().country === 'Allemagne', 'en-têtes anglais acceptés');

    // ---- Export Loi 25 ----
    const ex = await call('c1', 'GET', '/export');
    assert(ex.status === 200 && ex.body.positions.find((p) => p.symbol === 'AAA').country === 'Canada' && ex.body.positions.find((p) => p.symbol === 'DDD').country === null, 'export : le pays de chaque position y figure');
    assert(!ex.text.includes('Japon'), 'export : aucun pays d’un autre compte');

    // ---- Mode expert : le pays ne fuit jamais ----
    await call('c1', 'PUT', '/prefs', { compareEnabled: true }); await call('f1', 'PUT', '/prefs', { compareEnabled: true });
    await mkPos('c1', 'SEC', { country: 'PAYS-SECRET-XYZ' });
    const ACK = { exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION };
    let st = await call('c1', 'PUT', '/expert/settings', Object.assign({ enabled: true, consent: true, displayName: 'Lea', mode: 'code' }, ACK));
    await call('c1', 'PUT', '/expert/settings', Object.assign({ delayHours: 0, showAmounts: true }, ACK));
    await call('f1', 'POST', '/experts/follow', { code: st.body.code, consent: true });
    await mkPos('f1', 'SEC');
    const E = db.prepare('SELECT publicId FROM trade2_experts WHERE userId = ?').get('c1').publicId;
    let leaks = 0, seen = 0;
    for (const u of ['/experts/' + E + '/portfolio', '/experts/' + E + '/positions/SEC', '/experts/' + E + '/positions/AAA', '/experts/' + E + '/compare', '/experts']) {
      const x = await call('f1', 'GET', u); seen += x.status === 200 ? 1 : 0;
      if (/PAYS-SECRET-XYZ|"country"|Canada|États-Unis/.test(x.text)) leaks++;
    }
    assert(seen === 5 && leaks === 0, 'vues d’expert (montants affichés) : ni pays ni champ « country »');
    await call('c1', 'PUT', '/expert/settings', { showAmounts: false });
    let leaks2 = 0;
    for (const u of ['/experts/' + E + '/portfolio', '/experts/' + E + '/positions/SEC', '/experts/' + E + '/compare']) { if (/PAYS-SECRET-XYZ|"country"/.test((await call('f1', 'GET', u)).text)) leaks2++; }
    assert(leaks2 === 0, 'vues d’expert (pourcentages) : ni pays ni champ « country »');
    assert(!/"country"/.test((await call('f1', 'GET', '/experts/' + E + '/portfolio')).text) && (await call('f1', 'GET', '/allocation?by=country')).body.groups.length === 1, 'l’abonné ne voit que son propre pays (« Non précisé »)');

    // ---- Suppression ----
    assert(cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'c1' AND country IS NOT NULL") >= 3, 'avant suppression : des pays existent');
    r = await call('c1', 'DELETE', '/data', { confirm: 'SUPPRIMER' });
    assert(r.status === 200 && cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'c1'") === 0, 'suppression globale : positions (et leur pays) effacées');
    const gone = (await call('c1', 'GET', '/allocation?by=country')).body;
    assert(gone.groups.length === 1 && gone.groups[0].label === 'Non précisé' && cnt("SELECT COUNT(*) n FROM trade2_positions WHERE userId = 'c2' AND country IS NOT NULL") >= 3, 'il ne reste que l’autre investissement de Patrimoine (conservé) ; l’autre compte est intact');
    const id2 = db.prepare("SELECT id FROM trade2_positions WHERE userId = 'c2' AND symbol = 'JKL'").get().id;
    assert((await call('c2', 'DELETE', '/positions/' + id2)).status === 200, 'suppression d’une position : son pays disparaît avec elle');

    // ---- Migration : base existante sans la colonne ----
    assert(db.prepare('PRAGMA table_info(trade2_positions)').all().some((x) => x.name === 'country'), 'colonne country présente (ajoutée sans casser les bases existantes)');
  } catch (e) { failed++; console.log('  FAIL exception', e); }
  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTous les tests passent');
  process.exit(failed ? 1 : 0);
})();
