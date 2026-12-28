// Usage : node test/trade2-dividendes-test.js — Trade 2, lot « dividendes et rendement » : versements (saisie manuelle, lecture Questrade, dédoublonnage, USD au taux de la date),
// frais payés par année, TRI (cas calculés à la main) et TWR, export, retrait de Questrade, suppression globale. FAITS SEULEMENT (limites AMF).
// AUCUN appel réseau : faux client HTTP Questrade injecté dans le connecteur, client du taux de change injecté.
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2div-');
process.env.TRADE2_BROKER = 'demo';
process.env.TRADE2_TOKEN_KEY = 'a-test-key-of-enough-length';
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const C = T.calc;
const S = require('../server/lib/trade2/sync');
const K = require('../server/lib/trade2/connectors');
const FX = require('../server/lib/trade2/fx');
const { buildUserExport } = require('../server/lib/dataexport');
const { moduleGate } = require('../server/lib/modulegate');

const now0 = new Date().toISOString();
const USERS = ['d1', 'd2', 'd3', 'i1', 'i2', 'i3', 'i4', 'i5'];
USERS.forEach((id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, id, now0));
process.env.TRADE2_ALLOWED_USER_IDS = 'd1,d2,i1,i2,i3,i4,i5'; // d3 : module éteint
USERS.filter((u) => u !== 'd3').forEach((u) => M.setModules(u, { trade2: true }));
const TODAY = C.todayMontreal();
const day = (n) => C.addDays(TODAY, n);
const cnt = (sql, ...a) => Number(db.prepare(sql).get(...a).n);

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base;
const call = async (user, method, url, body) => {
  S.resetLimits();
  const r = await fetch(base + '/api/trade2' + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  return { status: r.status, body: j, text };
};
const obs = (pairs) => ({ status: 200, body: { observations: pairs.map(([d, v]) => ({ d, FXUSDCAD: { v: String(v) } })) } });

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    // ================= 1. TRI et TWR : fonctions pures, cas calculés à la main =================
    const P = (pur) => [{ id: 1, symbol: 'A', purchases: pur }];
    const px = (c) => [{ symbol: 'A', date: TODAY, priceCents: c }];
    // Cas 1 : achat unique de 1 000,00 $ il y a 730 jours (2 ans exacts), valeur 1 210,00 $ : (1,21)^(1/2) - 1 = 10 % exactement.
    let r = C.irr(P([{ id: 1, date: day(-730), quantity: 100, priceCents: 1000 }]), px(1210), [], TODAY);
    assert(r.pct === 10 && r.reason === null && r.since === day(-730), 'TRI cas 1 (achat unique, sans dividende) : 10,00 % (formule fermée)');
    // Cas 2 : achat 1 000 $ à t=0, dividende 50 $ à t=1 an, valeur V à t=2 ans. À r = 10 % : V = 1,21 x (1000 - 50/1,1) = 1 155 $.
    r = C.irr(P([{ id: 1, date: day(-730), quantity: 100, priceCents: 1000 }]), px(1155), [{ date: day(-365), cadCents: 5000, status: 'paid' }], TODAY);
    assert(r.pct === 10, 'TRI cas 2 (achat + dividende) : 10,00 %');
    const noDiv = C.irr(P([{ id: 1, date: day(-730), quantity: 100, priceCents: 1000 }]), px(1155), [], TODAY);
    assert(noDiv.pct !== null && noDiv.pct < 10, 'les dividendes entrent dans le TRI (sans eux, le taux est plus bas)');
    r = C.irr(P([{ id: 1, date: day(-730), quantity: 100, priceCents: 1000 }]), px(1155), [{ date: day(-365), cadCents: 5000, status: 'paid' }, { date: day(30), cadCents: 99999, status: 'announced' }, { date: day(-100), cadCents: 99999, status: 'announced' }], TODAY);
    assert(r.pct === 10, 'un versement annoncé n’entre jamais dans le TRI');
    // Cas 3 : deux achats à des dates différentes : -1 000 $ (t=0), -500 $ (t=1 an, 25 x 20 $), valeur V (t=2 ans). À 10 % : V = 1 210 + 550 = 1 760 $ ; 125 titres x 14,08 $.
    r = C.irr(P([{ id: 1, date: day(-730), quantity: 100, priceCents: 1000 }, { id: 2, date: day(-365), quantity: 25, priceCents: 2000 }]), px(1408), [], TODAY);
    assert(r.pct === 10, 'TRI cas 3 (deux achats à des dates différentes) : 10,00 %');
    // Moins d'un an : null avec une raison neutre ; exactement 365 jours : calculé.
    r = C.irr(P([{ id: 1, date: day(-364), quantity: 100, priceCents: 1000 }]), px(1100), [], TODAY);
    assert(r.pct === null && r.reason === 'insufficient_history' && !/bon|mauvais|conseil/i.test(r.message), 'TRI : 364 jours d’historique = null, raison insufficient_history (message neutre)');
    r = C.irr(P([{ id: 1, date: day(-365), quantity: 100, priceCents: 1000 }]), px(1100), [], TODAY);
    assert(r.pct === 10 && r.reason === null, 'TRI : 365 jours exactement = calculé (10,00 %)');
    assert(C.irr([], [], [], TODAY).reason === 'no_data', 'TRI sans aucun achat : no_data');
    // Convergence : cas où Newton ne suffit pas (taux énorme) : la bissection prend le relais. -100 à t=0, +1 000 à 73 jours : (10)^5 - 1 = 99 999.
    const huge = C.xirr([{ date: day(-73), cents: -100 }, { date: TODAY, cents: 1000 }]);
    assert(Math.abs(huge - 99999) / 99999 < 1e-5, 'XIRR : taux très élevé trouvé (repli par bissection)');
    const neg = C.xirr([{ date: day(-365), cents: -100000 }, { date: TODAY, cents: 50000 }]);
    assert(Math.abs(neg + 0.5) < 1e-8, 'XIRR : taux négatif (-50 %)');
    assert(C.xirr([{ date: TODAY, cents: -100 }]) === null && C.xirr([]) === null, 'XIRR : sans flux de signes opposés = null');
    // TWR : achat 100 x 10 $ il y a 400 jours ; prix 11 $ il y a 200 jours avec un dividende de 50 $ ; prix 12 $ aujourd'hui.
    // Période 1 : (1 100 + 50) / 1 000 = 1,15 ; période 2 : 1 200 / 1 100 ; produit = 1,254545... soit 25,45 %.
    const tw = C.twr(P([{ id: 1, date: day(-400), quantity: 100, priceCents: 1000 }]), [{ symbol: 'A', date: day(-200), priceCents: 1100 }, { symbol: 'A', date: TODAY, priceCents: 1200 }], [{ date: day(-200), cadCents: 5000, status: 'paid' }], TODAY);
    assert(tw.pct === 25.45 && tw.annualizedPct !== null && tw.reason === null, 'TWR calculé à la main : 25,45 % (1,15 x 1 200/1 100)');
    const tw2 = C.twr(P([{ id: 1, date: day(-400), quantity: 100, priceCents: 1000 }]), [], [], TODAY);
    assert(tw2.pct === null && tw2.reason === 'insufficient_prices', 'TWR : prix connus trop anciens = rien n’est renvoyé (insufficient_prices), aucune valeur inventée');

    // ================= 2. Saisie manuelle des dividendes =================
    let res = await call('d1', 'POST', '/dividends', { payDate: day(-5), symbol: 'xeqt.to', amountCents: 1234 });
    assert(res.status === 201 && res.body.symbol === 'XEQT.TO' && res.body.cadCents === 1234 && res.body.fxRate === 1 && res.body.source === 'manual' && res.body.status === 'paid', 'dividende manuel valide : 201, CAD, source manual, statut paid');
    const idCad = res.body.id;
    const bad = [
      [{ payDate: day(-5), symbol: 'bad symbol', amountCents: 100 }, 'symbole invalide'],
      [{ payDate: day(-5), symbol: 'A', amountCents: 12.5 }, 'montant décimal'],
      [{ payDate: day(-5), symbol: 'A', amountCents: 0 }, 'montant nul'],
      [{ payDate: day(-5), symbol: 'A', amountCents: -5 }, 'montant négatif'],
      [{ payDate: day(-5), symbol: 'A', amountCents: '100' }, 'montant texte'],
      [{ payDate: day(-5), symbol: 'A', amountCents: 100, currency: 'EUR' }, 'devise EUR'],
      [{ payDate: 'hier', symbol: 'A', amountCents: 100 }, 'date invalide'],
      [{ payDate: '2026-02-30', symbol: 'A', amountCents: 100 }, 'date inexistante'],
      [{ payDate: day(5), symbol: 'A', amountCents: 100, status: 'paid' }, 'versement reçu dans le futur'],
      [{ payDate: day(-5), symbol: 'A', amountCents: 100, status: 'announced' }, 'annoncé à une date passée'],
      [{ payDate: day(-5), symbol: 'A', amountCents: 100, status: 'bidon' }, 'statut inconnu'],
      [{ payDate: day(-5), symbol: 'A', amountCents: 100, accountType: 'CRI' }, 'compte inconnu'],
      [{ payDate: day(-5), symbol: 'A', amountCents: 100, currency: 'USD', fxRate: 99 }, 'taux hors plage'],
      [{ payDate: day(-5), symbol: 'A', amountCents: 1e15 }, 'montant trop grand'],
    ];
    for (const [b, label] of bad) { res = await call('d1', 'POST', '/dividends', b); assert(res.status === 400 && typeof res.body.error === 'string', 'saisie invalide refusée (400) : ' + label); }
    res = await call('d1', 'POST', '/dividends', {});
    assert(res.status === 400, 'corps vide : 400');
    res = await call('d1', 'POST', '/dividends', { payDate: day(-5), symbol: 'A', amountCents: 100, source: 'questrade' });
    assert(res.status === 201 && res.body.source === 'manual', 'la source est toujours manual côté client');
    await call('d1', 'DELETE', '/dividends/' + res.body.id);

    // ---- Versement annoncé : saisi par l'utilisateur, hors totaux ----
    res = await call('d1', 'POST', '/dividends', { payDate: day(20), symbol: 'VFV.TO', amountCents: 8000 });
    assert(res.status === 201 && res.body.status === 'announced' && res.body.cadCents === 8000, 'versement futur saisi : statut announced');
    let list = (await call('d1', 'GET', '/dividends')).body;
    assert(list.announced.length === 1 && list.announced[0].symbol === 'VFV.TO' && list.dividends.length === 1 && list.totalCents === 1234, 'annoncé listé à part et exclu du total');
    assert(list.byYear.reduce((t, y) => t + y.totalCents, 0) === 1234, 'total par année : versements reçus seulement');

    // ---- USD au taux de la date ----
    FX.setHttp(async () => { throw new Error('réseau coupé'); });
    db.exec('DELETE FROM trade2_fx');
    db.prepare('INSERT INTO trade2_fx (date, rate, fetchedAt) VALUES (?, ?, ?)').run(day(-10), 1.3, new Date().toISOString());
    res = await call('d1', 'POST', '/dividends', { payDate: day(-10), symbol: 'LIT', amountCents: 1000, currency: 'USD' });
    assert(res.status === 201 && res.body.fxRate === 1.3 && res.body.cadCents === 1300 && res.body.amountCents === 1000 && res.body.currency === 'USD', 'USD converti au taux de la date (1,30) : 10,00 $ US = 13,00 $, taux mémorisé');
    const idUsd = res.body.id;
    res = await call('d1', 'POST', '/dividends', { payDate: day(-400), symbol: 'LIT', amountCents: 1000, currency: 'USD' });
    assert(res.status === 422 && res.body.code === 'fx_unavailable' && /vous-même/.test(res.body.error), 'taux introuvable pour la date : 422, message en vouvoiement, rien d’inventé');
    res = await call('d1', 'POST', '/dividends', { payDate: day(-400), symbol: 'LIT', amountCents: 1000, currency: 'USD', fxRate: 1.25 });
    assert(res.status === 201 && res.body.cadCents === 1250 && res.body.fxRate === 1.25, 'taux indiqué par l’utilisateur : utilisé tel quel');
    res = await call('d1', 'POST', '/dividends', { payDate: day(15), symbol: 'LIT', amountCents: 1000, currency: 'USD' });
    assert(res.status === 201 && res.body.cadCents === null && res.body.fxRate === null, 'USD annoncé sans taux indiqué : aucune conversion estimée');

    // ---- Modification, suppression, isolation ----
    res = await call('d1', 'PUT', '/dividends/' + idCad, { payDate: day(-5), symbol: 'XEQT.TO', amountCents: 2000, accountType: 'CELI' });
    assert(res.status === 200 && res.body.amountCents === 2000 && res.body.cadCents === 2000 && res.body.accountType === 'CELI', 'PUT : montant et compte modifiés');
    res = await call('d1', 'PUT', '/dividends/' + idCad, { payDate: day(-5), symbol: 'XEQT.TO', amountCents: -1 });
    assert(res.status === 400, 'PUT invalide : 400');
    res = await call('d1', 'PUT', '/dividends/' + idUsd, { payDate: day(-10), symbol: 'LIT', amountCents: 2000, currency: 'USD' });
    assert(res.status === 200 && res.body.cadCents === 2600, 'PUT USD : reconverti au taux de la date');
    assert((await call('d2', 'GET', '/dividends')).body.dividends.length === 0 && (await call('d2', 'GET', '/dividends')).body.totalCents === 0, 'isolation : l’autre compte ne voit rien');
    assert((await call('d2', 'PUT', '/dividends/' + idCad, { payDate: day(-5), symbol: 'A', amountCents: 5 })).status === 404, 'isolation : modifier la ligne d’un autre compte = 404');
    assert((await call('d2', 'DELETE', '/dividends/' + idCad)).status === 404, 'isolation : supprimer la ligne d’un autre compte = 404');
    assert((await call('d1', 'DELETE', '/dividends/abc')).status === 400, 'identifiant invalide : 400');
    // ---- Module éteint, sans session ----
    for (const [m, u, b] of [['GET', '/dividends'], ['POST', '/dividends', { payDate: day(-1), symbol: 'A', amountCents: 5 }], ['GET', '/fees'], ['POST', '/fees', { date: day(-1), amountCents: 5 }]]) {
      res = await call('d3', m, u, b);
      assert(res.status === 403 && res.body.code === 'module_off', 'module éteint : 403 module_off ' + m + ' ' + u);
    }
    assert((await call(null, 'GET', '/dividends')).status === 401, 'sans session : 401');
    assert(cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd3'") === 0, 'module éteint : rien écrit');

    // ================= 3. Frais payés =================
    res = await call('d1', 'POST', '/fees', { date: day(-3), amountCents: 495, category: 'commission' });
    assert(res.status === 201 && res.body.cadCents === 495 && res.body.category === 'commission' && res.body.source === 'manual', 'frais manuel : 201, catégorie choisie par l’utilisateur');
    const feeId = res.body.id;
    await call('d1', 'POST', '/fees', { date: day(-2), amountCents: 505, category: 'Commission' });
    await call('d1', 'POST', '/fees', { date: '2025-06-15', amountCents: 1000, category: 'change' });
    res = await call('d1', 'POST', '/fees', { date: day(-10), amountCents: 1000, currency: 'USD', category: 'change' });
    assert(res.status === 201 && res.body.cadCents === 1300, 'frais en USD converti au taux de la date');
    res = await call('d1', 'POST', '/fees', { date: day(-1), amountCents: 100 });
    assert(res.status === 201 && res.body.category === 'autre', 'catégorie absente : autre');
    for (const b of [{ date: day(-1), amountCents: 0 }, { date: day(1), amountCents: 5 }, { date: 'x', amountCents: 5 }, { date: day(-1), amountCents: 5, category: 'x'.repeat(31) }, { date: day(-1), amountCents: 5, category: 12 }, { date: day(-1), amountCents: 5.5 }, { date: day(-1), amountCents: 5, currency: 'EUR' }]) {
      res = await call('d1', 'POST', '/fees', b); assert(res.status === 400, 'frais invalide refusé : ' + JSON.stringify(b).slice(0, 60));
    }
    const fl = (await call('d1', 'GET', '/fees')).body;
    const cy = Number(TODAY.slice(0, 4));
    const yThis = fl.byYear.find((y) => y.year === cy), y25 = fl.byYear.find((y) => y.year === 2025);
    const sumThis = fl.fees.filter((f) => f.date.slice(0, 4) === String(cy)).reduce((t, f) => t + f.cadCents, 0);
    assert(yThis && yThis.totalCents === sumThis && sumThis >= 495 + 505 + 1300 + 100, 'total par année civile = somme des lignes de l’année');
    assert(y25 && y25.totalCents === 1000 && y25.count === 1 && y25.byCategory[0].category === 'change', 'année précédente : total et catégorie');
    assert(yThis.byCategory.find((c) => c.category.toLowerCase() === 'commission').totalCents === 1000, 'catégories regroupées sans tenir compte de la casse');
    assert((await call('d1', 'GET', '/fees?year=2025')).body.fees.length === 1 && (await call('d1', 'GET', '/fees?year=20x5')).status === 400, 'filtre par année valide ; année invalide : 400');
    const jugement = /(trop|élev|moyenne|compar|conseil|recommand|bon |mauvais|économ|alternativ)/i;
    assert(!jugement.test(JSON.stringify(fl)) && !jugement.test(JSON.stringify(list)), 'aucune comparaison ni jugement dans les réponses frais et dividendes');
    res = await call('d1', 'PUT', '/fees/' + feeId, { date: day(-3), amountCents: 600, category: 'change' });
    assert(res.status === 200 && res.body.cadCents === 600 && res.body.category === 'change', 'PUT frais');
    assert((await call('d2', 'GET', '/fees')).body.fees.length === 0 && (await call('d2', 'DELETE', '/fees/' + feeId)).status === 404, 'frais : isolation entre comptes');

    // ================= 4. Lecture Questrade : dédoublonnage et lecture seule =================
    const calls = [];
    const NEWTOK = 'ROTATED-refresh-token-0123456789ab';
    const target = Date.parse(day(-20) + 'T12:00:00Z');
    const inWin = (u) => Date.parse(decodeURIComponent(u.match(/startTime=([^&]+)/)[1])) <= target && target <= Date.parse(decodeURIComponent(u.match(/endTime=([^&]+)/)[1]));
    const tdate = day(-20) + 'T00:00:00.000000-05:00';
    const acts = [
      { type: 'Dividends', action: 'DIV', symbol: 'XEQT.TO', currency: 'CAD', transactionDate: tdate, grossAmount: 12.34, netAmount: 12.34, quantity: 0, price: 0, commission: 0 },
      { type: 'Dividends', action: 'DIV', symbol: 'LIT', currency: 'USD', transactionDate: tdate, grossAmount: 5, netAmount: 5, quantity: 0, price: 0, commission: 0 },
      { type: 'Dividends', action: 'DIV', symbol: 'XEQT.TO', currency: 'CAD', transactionDate: tdate, netAmount: -3 }, // retenue ou annulation : ignorée
      { type: 'Dividends', action: 'DIV', transactionDate: tdate, netAmount: 9 }, // sans symbole : ignorée
      { type: 'Trades', action: 'Buy', symbol: 'XEQT.TO', quantity: 10, price: 30, currency: 'CAD', transactionDate: tdate, commission: -4.95, netAmount: -304.95 },
      { type: 'Fees and rebates', action: '', currency: 'CAD', transactionDate: tdate, netAmount: -10 },
      { type: 'Fees and rebates', action: '', currency: 'CAD', transactionDate: tdate, netAmount: 7 }, // remboursement : pas un frais
      { type: 'Deposits', action: 'DEP', currency: 'CAD', transactionDate: tdate, netAmount: 1000 },
    ];
    const fake = async (req) => {
      calls.push(req.method + ' ' + req.url.replace(/refresh_token=[^&]+/, 'refresh_token=***'));
      if (req.url.startsWith('https://login.questrade.com/')) return { status: 200, headers: {}, body: { access_token: 'AT', refresh_token: NEWTOK, api_server: 'https://api01.iq.questrade.com/', expires_in: 1800 } };
      if (/v1\/accounts$/.test(req.url)) return { status: 200, headers: {}, body: { accounts: [{ number: '111', type: 'TFSA', status: 'Active' }] } };
      if (/\/positions$/.test(req.url)) return { status: 200, headers: {}, body: { positions: [] } };
      if (/\/activities/.test(req.url) && inWin(req.url)) return { status: 200, headers: {}, body: { activities: acts } };
      if (/\/activities/.test(req.url)) return { status: 200, headers: {}, body: { activities: [] } };
      return { status: 404, headers: {}, body: null };
    };
    const qc = K.createQuestradeConnector({ http: fake, sleep: async () => {} });
    S.setConnector(() => qc);
    FX.setHttp(async () => obs([[day(-20), '1.4000']]));
    db.exec('DELETE FROM trade2_fx');
    // Saisie manuelle identique à une ligne du courtier : la synchro ne la touche jamais.
    const manual = (await call('d1', 'POST', '/dividends', { payDate: day(-20), symbol: 'XEQT.TO', amountCents: 1234 })).body;
    await call('d1', 'POST', '/broker/token', { token: 'SECRET-token-AbCdEf0123456789' });
    const manualBefore = JSON.stringify(db.prepare("SELECT * FROM trade2_dividends WHERE userId = 'd1' AND source = 'manual' ORDER BY id").all());
    const feesManualBefore = JSON.stringify(db.prepare("SELECT * FROM trade2_fees WHERE userId = 'd1' AND source = 'manual' ORDER BY id").all());
    res = await call('d1', 'POST', '/sync');
    assert(res.status === 200 && res.body.ok, 'synchro 1 : 200');
    const qDiv = () => db.prepare("SELECT * FROM trade2_dividends WHERE userId = 'd1' AND source = 'questrade' ORDER BY id").all();
    const qFee = () => db.prepare("SELECT * FROM trade2_fees WHERE userId = 'd1' AND source = 'questrade' ORDER BY id").all();
    assert(qDiv().length === 2 && qFee().length === 2, 'synchro 1 : 2 dividendes (net > 0, avec symbole) et 2 frais (commission + frais) lus');
    const dxe = qDiv().find((d) => d.symbol === 'XEQT.TO'), dlit = qDiv().find((d) => d.symbol === 'LIT');
    assert(dxe.amountCents === 1234 && dxe.payDate === day(-20) && dxe.status === 'paid' && dxe.accountType === 'CELI' && dxe.cadCents === 1234, 'dividende Questrade : montant net, date de transaction, compte');
    assert(dlit.currency === 'USD' && dlit.fxRate === 1.4 && dlit.cadCents === 700 && dlit.amountCents === 500, 'dividende Questrade en USD converti au taux de la date (1,40)');
    assert(qFee().some((f) => f.category === 'commission' && f.amountCents === 495) && qFee().some((f) => f.category === 'autre' && f.amountCents === 1000), 'frais Questrade : commission 4,95 $ et frais 10,00 $ ; remboursement ignoré');
    assert(cnt("SELECT COUNT(*) n FROM trade2_purchases") === 0, 'aucun achat créé : la valeur n’est pas détenue (comportement existant)');
    res = await call('d1', 'POST', '/sync');
    assert(res.status === 200 && qDiv().length === 2 && qFee().length === 2, 'synchro 2 : aucun doublon (dividendes et frais)');
    assert(JSON.stringify(db.prepare("SELECT * FROM trade2_dividends WHERE userId = 'd1' AND source = 'manual' ORDER BY id").all()) === manualBefore && JSON.stringify(db.prepare("SELECT * FROM trade2_fees WHERE userId = 'd1' AND source = 'manual' ORDER BY id").all()) === feesManualBefore, 'la synchro ne touche jamais aux lignes manuelles (identiques octet pour octet)');
    assert(cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd1' AND payDate = ? AND symbol = 'XEQT.TO' AND amountCents = 1234", day(-20)) === 2, 'la saisie manuelle identique coexiste avec la ligne du courtier');
    assert(calls.every((c) => c.startsWith('GET ')) && calls.every((c) => /login\.questrade\.com\/oauth2\/token|\/v1\/accounts(\/111\/(positions|activities))?(\?|$)/.test(c)), 'aucun appel hors liste blanche : comptes, positions, activités seulement');
    res = await call('d1', 'GET', '/dividends');
    assert(res.body.dividends.filter((d) => d.source === 'questrade').length === 2, 'GET : les lignes du courtier figurent dans l’historique');
    const qid = qDiv()[0].id, qfid = qFee()[0].id;
    assert((await call('d1', 'PUT', '/dividends/' + qid, { payDate: day(-20), symbol: 'XEQT.TO', amountCents: 1 })).status === 403 && (await call('d1', 'DELETE', '/dividends/' + qid)).status === 403, 'ligne Questrade (dividende) : lecture seule, 403');
    assert((await call('d1', 'PUT', '/fees/' + qfid, { date: day(-20), amountCents: 1 })).status === 403 && (await call('d1', 'DELETE', '/fees/' + qfid)).status === 403, 'ligne Questrade (frais) : lecture seule, 403');
    // Dédoublonnage entre comptes : le même flux chez un autre compte donne ses propres lignes.
    assert(cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd2'") === 0, 'dédoublonnage par compte : aucune fuite vers un autre compte');
    // Deux lignes identiques le même jour dans le même compte : deux lignes (rang), stables d'une synchro à l'autre.
    const twin = { type: 'Dividends', action: 'DIV', symbol: 'ZZZ', currency: 'CAD', transactionDate: tdate, netAmount: 1 };
    acts.push(twin, Object.assign({}, twin));
    await call('d1', 'POST', '/sync'); await call('d1', 'POST', '/sync');
    assert(cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd1' AND symbol = 'ZZZ'") === 2, 'deux versements identiques le même jour : deux lignes, aucun doublon en plus après deux synchros');
    // Taux de change introuvable : ligne USD ignorée, jamais inventée.
    db.exec('DELETE FROM trade2_fx'); FX.setHttp(async () => { throw new Error('réseau coupé'); });
    acts.push({ type: 'Dividends', action: 'DIV', symbol: 'NEW', currency: 'USD', transactionDate: tdate, netAmount: 2 });
    res = await call('d1', 'POST', '/sync');
    assert(res.body.status === 'PARTIEL' && cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd1' AND symbol = 'NEW'") === 0, 'USD sans taux : ligne ignorée (statut PARTIEL), rien d’inventé');
    S.setConnector(null);

    // ================= 5. TRI dans la réponse du portefeuille (via les routes) =================
    const setup = async (u, purchases, price) => {
      const p = (await call(u, 'POST', '/positions', { symbol: 'TST', accountType: 'CELI' })).body;
      for (const x of purchases) await call(u, 'POST', '/positions/' + p.id + '/purchases', x);
      await call(u, 'PUT', '/prices', { symbol: 'TST', date: TODAY, priceCents: price });
    };
    await setup('i1', [{ date: day(-730), quantity: 100, priceCents: 1000 }], 1210);
    let pf = (await call('i1', 'GET', '/portfolio')).body;
    assert(pf.irr.pct === 10 && pf.returnPct === 21 && pf.gainCents === 21000 && pf.broker.gainCents === 21000 && pf.returnScope === 'courtier', 'portefeuille : TRI 10 % à côté du gain sur coût (champs existants inchangés)');
    await setup('i2', [{ date: day(-730), quantity: 100, priceCents: 1000 }], 1155);
    await call('i2', 'POST', '/dividends', { payDate: day(-365), symbol: 'TST', amountCents: 5000 });
    await call('i2', 'POST', '/dividends', { payDate: day(40), symbol: 'TST', amountCents: 777700 });
    pf = (await call('i2', 'GET', '/portfolio')).body;
    assert(pf.irr.pct === 10 && pf.dividendsCents === 5000, 'portefeuille : achat + dividende = 10 %, total reçu 50 $ (l’annoncé n’y est pas)');
    await setup('i3', [{ date: day(-730), quantity: 100, priceCents: 1000 }, { date: day(-365), quantity: 25, priceCents: 2000 }], 1408);
    pf = (await call('i3', 'GET', '/portfolio')).body;
    assert(pf.irr.pct === 10, 'portefeuille : deux achats à des dates différentes = 10 %');
    await setup('i4', [{ date: day(-200), quantity: 100, priceCents: 1000 }], 1100);
    pf = (await call('i4', 'GET', '/portfolio')).body;
    assert(pf.irr.pct === null && pf.irr.reason === 'insufficient_history' && typeof pf.irr.message === 'string' && pf.returnPct === 10, 'moins d’un an : irr.pct null avec raison neutre, gain sur coût inchangé');
    assert((await call('i5', 'GET', '/portfolio')).body.irr.reason === 'no_data', 'compte vide : no_data');

    // ================= 6. Export (Loi 25) =================
    res = await call('d1', 'GET', '/export');
    assert(res.status === 200 && Array.isArray(res.body.dividends) && res.body.dividends.length >= 5 && Array.isArray(res.body.fees) && res.body.fees.length >= 6, 'export : dividendes et frais présents');
    assert(res.body.dividends.some((d) => d.source === 'questrade' && d.currency === 'USD' && d.fxRate === 1.4 && d.cadCents === 700) && !/externalId/.test(res.text), 'export : montant d’origine, devise, converti, taux ; jamais l’identifiant externe');
    assert(buildUserExport('d1').trade2.dividends.length === res.body.dividends.length && buildUserExport('d2').trade2.dividends.length === 0, 'export de compte (dataexport) : mêmes données, isolement');
    assert(!/SECRET-token|tokenEnc/.test(res.text), 'export : aucun jeton');

    // ================= 7. Retirer Questrade : lignes du courtier supprimées, saisies conservées =================
    const manualDiv = cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd1' AND source = 'manual'"), manualFee = cnt("SELECT COUNT(*) n FROM trade2_fees WHERE userId = 'd1' AND source = 'manual'");
    assert(qDiv().length > 0 && qFee().length > 0, 'avant retrait : des lignes du courtier existent');
    res = await call('d1', 'DELETE', '/broker/token');
    assert(res.status === 200 && qDiv().length === 0 && qFee().length === 0, 'retrait de Questrade : lignes du courtier supprimées');
    assert(cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd1' AND source = 'manual'") === manualDiv && cnt("SELECT COUNT(*) n FROM trade2_fees WHERE userId = 'd1' AND source = 'manual'") === manualFee, 'retrait de Questrade : saisies manuelles conservées');

    // ================= 8. Suppression globale =================
    const sum = (await call('d1', 'GET', '/data/summary')).body;
    assert(sum.dividends === manualDiv && sum.fees === manualFee, 'résumé de suppression : compte dividendes et frais');
    await call('d2', 'POST', '/dividends', { payDate: day(-1), symbol: 'KEEP', amountCents: 100 });
    res = await call('d1', 'DELETE', '/data', { confirm: 'SUPPRIMER' });
    assert(res.status === 200 && res.body.deleted.dividends === manualDiv && res.body.deleted.fees === manualFee, 'suppression globale : compteurs');
    assert(cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd1'") === 0 && cnt("SELECT COUNT(*) n FROM trade2_fees WHERE userId = 'd1'") === 0, 'suppression globale : dividendes et frais effacés');
    assert(cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd2'") === 1, 'suppression globale : les données d’un autre compte restent');
    // Suppression du compte : cascade.
    db.prepare('DELETE FROM users WHERE id = ?').run('d2');
    assert(cnt("SELECT COUNT(*) n FROM trade2_dividends WHERE userId = 'd2'") === 0, 'suppression du compte : cascade');
  } catch (e) { failed++; console.log('  FAIL exception : ' + (e && e.stack || e)); }
  srv.close();
  if (failed) { console.log('\n' + failed + ' échec(s)'); process.exit(1); }
  console.log('\nTous les tests dividendes et rendement passent.');
  process.exit(0);
})();
