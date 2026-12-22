// Usage : node test/trade2-test.js — module « Trade » (Trade 2, lot 1 serveur) : calculs en cents, pourcentages à 100, fréquences et bornes de dates,
// rendement hors apports, validation, module inactif refusé, isolement entre comptes, serveur réel (401 sans session, 403 module éteint).
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2-');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const near = (a, b, e) => Math.abs(a - b) <= (e === undefined ? 0.011 : e);

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const C = T.calc;

// ---------- Calculs purs ----------
const TODAY = '2026-12-21';
assert(C.todayMontreal(new Date('2026-12-22T03:30:00Z')) === '2026-12-21' && C.todayMontreal(new Date('2026-07-01T03:59:00Z')) === '2026-06-30' && C.todayMontreal(new Date('2026-07-01T04:00:00Z')) === '2026-07-01', 'date du jour au fuseau America/Montreal (hiver et été)');
assert(C.addDays('2026-03-01', -1) === '2026-02-28' && C.addDays('2024-03-01', -1) === '2024-02-29' && C.daysBetween('2026-03-07', '2026-03-09') === 2 && C.daysBetween('2026-11-01', '2026-11-02') === 1, 'arithmétique de dates (bissextile, changement d’heure)');
assert(C.isValidDate('2026-02-28') && !C.isValidDate('2026-02-30') && !C.isValidDate('2026-2-3') && !C.isValidDate(20260101) && !C.isValidDate('2026-13-01'), 'validation de date');
for (const vals of [[1, 1, 1], [3333, 3333, 3334], [1, 2, 3, 4, 5, 6, 7], [1000000, 1], [155950, 12, 7, 99999]]) {
  const p = C.percentages(vals);
  assert(near(p.reduce((a, b) => a + b, 0), 100, 1e-9), 'pourcentages = 100,00 : ' + JSON.stringify(vals));
}
assert(C.percentages([0, 0]).every((x) => x === 0) && C.percentages([]).length === 0, 'pourcentages : total nul = zéros');

const P = (id, symbol, sector, accountType, purchases) => ({ id, symbol, name: symbol, sector, accountType, currency: 'CAD', source: 'manuel', purchases: purchases.map((u, i) => Object.assign({ id: id * 100 + i, source: 'manuel' }, u)) });
const pos = [
  P(1, 'XEQT', 'Marché large', 'REER', [{ date: '2025-03-12', quantity: 300, priceCents: 2940 }, { date: '2025-10-09', quantity: 320, priceCents: 3310 }, { date: '2026-06-04', quantity: 200, priceCents: 3680 }]),
  P(2, 'VFV', 'Marché large', 'CELI', [{ date: '2026-12-01', quantity: 10, priceCents: 10000 }]),
  P(3, 'BTC', 'Crypto', 'AUTRE', [{ date: '2026-01-15', quantity: 0.25, priceCents: 9000000 }]),
];
const prices = [{ symbol: 'XEQT', date: '2026-12-21', priceCents: 3805 }, { symbol: 'VFV', date: '2026-12-10', priceCents: 11000 }, { symbol: 'BTC', date: '2026-12-20', priceCents: 10000000 }];
const others = [{ id: 1, name: 'Cash', kind: 'invest', qty: null, valueCents: 950000 }, { id: 2, name: 'Or', kind: 'or', qty: 5, valueCents: 1600000 }];
const st = C.allStats(pos, prices, TODAY);
const x = st.find((s) => s.symbol === 'XEQT');
const cost = 300 * 2940 + 320 * 3310 + 200 * 3680; // 882000 + 1059200 + 736000
assert(x.quantity === 820 && x.costCents === cost && x.valueCents === 820 * 3805 && x.gainCents === 820 * 3805 - cost, 'position : quantité, coût et valeur en cents entiers');
assert(x.avgPriceCents === Math.round(cost / 820) && x.priceCents === 3805 && near(x.performancePct, Math.round((820 * 3805 - cost) / cost * 10000) / 100), 'position : prix moyen et performance');
const det = C.positionDetail(pos[0], C.timelines([pos[0]], prices).get('XEQT'), TODAY);
assert(det.purchases.length === 3 && det.purchases[0].date === '2025-03-12' && det.purchases[0].costCents === 882000 && det.purchases[0].valueCents === 300 * 3805 && near(det.purchases[0].performancePct, Math.round((300 * 3805 - 882000) / 882000 * 10000) / 100), 'détail des achats : date, quantité, prix, performance');
const pf = C.portfolio(pos, prices, others, TODAY);
const bv = 820 * 3805 + 10 * 11000 + Math.round(0.25 * 10000000);
assert(pf.broker.valueCents === bv && pf.others.valueCents === 2550000 && pf.totalCents === bv + 2550000, 'portefeuille : courtier + autres investissements');
const bc = cost + 100000 + 2250000;
assert(pf.broker.costCents === bc && pf.returnPct === Math.round((bv - bc) / bc * 10000) / 100 && pf.returnScope === 'courtier', 'rendement hors apports : plus-value rapportée à ce qui a été investi, autres exclus');
assert(pf.broker.accounts.length === 3 && near(pf.broker.accounts.reduce((t, a) => t + a.sharePct, 0), 100, 1e-9), 'portefeuille par compte : parts = 100');
for (const by of ['sector', 'account']) {
  const al = C.allocation(pos, prices, others, by, TODAY);
  assert(near(al.groups.reduce((t, g) => t + g.pct, 0), 100) && al.totalCents === pf.totalCents && al.groups.some((g) => g.key === 'autres-investissements'), 'répartition par ' + by + ' : somme des % = 100 (±0,01), autres investissements inclus');
}
assert(C.allocation([], [], [], 'sector', TODAY).groups.length === 0, 'répartition vide');
// Prix manquant : valorisé au dernier prix connu (celui d'un achat)
assert(C.allStats(pos, [], TODAY).find((s) => s.symbol === 'VFV').valueCents === 100000, 'sans prix saisi : dernier prix connu = prix du dernier achat');

// Fréquences et bornes
const wc = C.windowFor('court', pos, TODAY), wm = C.windowFor('moyen', pos, TODAY), wl = C.windowFor('long', pos, TODAY);
assert(wc.from === '2026-11-21' && wc.to === TODAY && C.daysBetween(wc.from, wc.to) + 1 === 31, 'court : 31 derniers jours (du 21 nov. au 21 déc.)');
assert(wm.from === '2025-12-22' && wm.to === TODAY && C.daysBetween(wm.from, wm.to) + 1 === 365, 'moyen : 365 derniers jours');
assert(wl.from === '2025-03-12' && wl.to === TODAY, 'long : du premier investissement à aujourd’hui');
assert(C.windowFor('long', [], TODAY).from === TODAY, 'long sans achat : aujourd’hui');
const hc = C.history(pos, prices, { freq: 'court', by: 'sector', today: TODAY });
assert(hc.points.length === 31 && hc.points[0].date === '2026-11-21' && hc.points[30].date === TODAY && hc.points[30].valueCents === bv, 'historique court : 31 points, dernier = valeur du jour');
assert(hc.points[0].valueCents === 820 * 3680 + 2250000, 'historique court : valeur au 21 nov. = dernier prix connu à cette date (VFV pas encore acheté)');
const hm = C.history(pos, prices, { freq: 'moyen', by: 'account', today: TODAY });
assert(hm.points[0].date === '2025-12-22' && hm.points[hm.points.length - 1].date === TODAY && hm.series.length === 3, 'historique moyen : bornes et séries par compte');
const hl = C.history(pos, prices, { freq: 'long', by: 'sector', today: TODAY });
assert(hl.points[0].date === '2025-03-12' && hl.points[hl.points.length - 1].date === TODAY && hl.points.length <= 122 && hl.points[0].valueCents === 300 * 2940, 'historique long : premier point = premier achat, au plus ~120 points');
assert(hl.points.every((p, i) => i === 0 || p.date > hl.points[i - 1].date), 'historique long : dates strictement croissantes');
assert(hl.series.every((s) => s.points.length === hl.points.length) && hl.points.every((p, i) => p.valueCents === hl.series.reduce((t, s) => t + s.points[i].valueCents, 0)), 'séries par secteur : leur somme = la courbe du portefeuille');
const hv = C.history(pos, prices, { freq: 'long', by: 'value', symbol: 'XEQT', today: TODAY });
assert(hv.purchases.length === 3 && hv.quantity === 820 && hv.avgPriceCents === x.avgPriceCents && hv.points[hv.points.length - 1].valueCents === 820 * 3805, 'historique d’une valeur : courbe + points d’achat');
assert(C.history(pos, prices, { freq: 'court', by: 'value', symbol: 'XEQT', today: TODAY }).purchases.length === 0, 'historique d’une valeur, court : seuls les achats de la fenêtre');
// Rendement hors apports (Dietz) : un apport massif ne gonfle pas le rendement
const flat = [P(1, 'AAA', 'X', 'CELI', [{ date: '2026-01-01', quantity: 100, priceCents: 1000 }, { date: '2026-12-15', quantity: 900, priceCents: 1000 }])];
const flatH = C.history(flat, [], { freq: 'court', by: 'sector', today: TODAY });
assert(flatH.returnPct === 0, 'rendement hors apports : prix inchangé + gros apport = 0 %');
const up = C.history(flat, [{ symbol: 'AAA', date: TODAY, priceCents: 1100 }], { freq: 'long', by: 'sector', today: TODAY });
assert(up.returnPct !== null && up.returnPct > 80 && up.returnPct < 90, 'rendement long : +1 000 $ rapportés aux apports pondérés par le temps (~ +87 %), pas à 10 000 $');

// ---------- Base : validation, calculs, export, isolement ----------
const mkUser = (id) => db.prepare("INSERT INTO users (id, name, createdAt) VALUES (?, ?, '2026-01-01')").run(id, id);
['t1', 't2', 'u3'].forEach(mkUser);
process.env.TRADE2_ALLOWED_USER_IDS = ' t1 , t2 ';
const NOW = new Date('2026-12-21T15:00:00Z');
const bad = (fn) => { try { fn(); return null; } catch (e) { return e instanceof T.Trade2Error ? e.status : 'autre:' + e.message; } };
const pv = T.addPosition('t1', { symbol: ' xeqt ', name: 'iShares', sector: 'Marché large', accountType: 'REER' }, 'manuel', NOW);
assert(pv.symbol === 'XEQT' && pv.currency === 'CAD' && pv.source === 'manuel' && pv.purchases.length === 0 && pv.valueCents === 0, 'position créée (symbole normalisé, CAD, manuel)');
assert(bad(() => T.addPosition('t1', { symbol: 'XEQT', accountType: 'REER' }, 'manuel', NOW)) === 409, 'doublon symbole + compte refusé');
T.addPosition('t1', { symbol: 'XEQT', accountType: 'CELI' }, 'manuel', NOW);
for (const [l, a] of [['symbole vide', { symbol: '', accountType: 'REER' }], ['symbole invalide', { symbol: 'A B', accountType: 'REER' }], ['compte inconnu', { symbol: 'ZZZ', accountType: 'CRI' }],
  ['devise USD', { symbol: 'ZZZ', accountType: 'REER', currency: 'USD' }], ['nom trop long', { symbol: 'ZZZ', accountType: 'REER', name: 'x'.repeat(81) }], ['nom non texte', { symbol: 'ZZZ', accountType: 'REER', name: 5 }], ['secteur à caractère de contrôle', { symbol: 'ZZZ', accountType: 'REER', sector: 'a\u0000b' }]]) {
  assert(bad(() => T.addPosition('t1', a, 'manuel', NOW)) === 400, 'position refusée : ' + l);
}
const okP = { date: '2025-03-12', quantity: 300, priceCents: 2940 };
const afterBuy = T.addPurchase('t1', pv.id, okP, 'manuel', NOW);
assert(afterBuy.purchases.length === 1 && afterBuy.costCents === 882000 && afterBuy.valueCents === 882000, 'achat ajouté : coût et valeur en cents');
for (const [l, a] of [['date future', { ...okP, date: '2026-12-22' }], ['date impossible', { ...okP, date: '2026-02-30' }], ['quantité nulle', { ...okP, quantity: 0 }], ['quantité en texte', { ...okP, quantity: '3' }],
  ['prix décimal', { ...okP, priceCents: 29.4 }], ['prix négatif', { ...okP, priceCents: -1 }], ['prix en texte', { ...okP, priceCents: '2940' }], ['prix démesuré', { ...okP, priceCents: 1e12 }]]) {
  assert(bad(() => T.addPurchase('t1', pv.id, a, 'manuel', NOW)) === 400, 'achat refusé : ' + l);
}
assert(T.addPurchase('t1', pv.id, { date: '2026-12-21', quantity: 0.5, priceCents: 3000 }, 'manuel', NOW).quantity === 300.5, 'achat du jour (fuseau Montréal) et quantité fractionnaire acceptés');
assert(T.setPrice('t1', { symbol: 'xeqt', date: '2026-12-21', priceCents: 3805 }, NOW).priceCents === 3805 && T.getPosition('t1', pv.id, NOW).priceCents === 3805, 'prix saisi pris en compte');
assert(T.setPrice('t1', { symbol: 'XEQT', date: '2026-12-21', priceCents: 3900 }, NOW).priceCents === 3900 && db.prepare("SELECT COUNT(*) n FROM trade2_prices WHERE userId = 't1'").get().n === 1, 'même jour : le prix est remplacé');
assert(bad(() => T.setPrice('t1', { symbol: 'NOPE', date: '2026-12-21', priceCents: 3900 }, NOW)) === 404 && bad(() => T.setPrice('t1', { symbol: 'XEQT', date: '2026-12-21', priceCents: 1.5 }, NOW)) === 400, 'prix : valeur inconnue 404, montant décimal 400');
// Autres investissements = patrimoine_accounts (aucune seconde table)
const pat = require('../server/lib/patrimoine');
pat.addAccount('t1', { name: 'Cash maison', kind: 'invest', valueCents: 950000 }, 'manuel');
pat.addAccount('t1', { name: 'Or physique', kind: 'or', qty: 5, valueCents: 1600000 }, 'manuel');
pat.addAccount('t1', { name: 'Compte chèques', kind: 'bank', valueCents: 123456 }, 'manuel');
const live = T.getPortfolio('t1', NOW);
assert(live.others.items.length === 2 && live.others.valueCents === 2550000 && live.totalCents === live.broker.valueCents + 2550000, 'autres investissements lus dans patrimoine_accounts (la banque n’en fait pas partie)');
assert(near(T.getAllocation('t1', 'sector', NOW).groups.reduce((t, g) => t + g.pct, 0), 100) && bad(() => T.getAllocation('t1', 'x', NOW)) === 400, 'allocation : somme 100, regroupement invalide refusé');
assert(bad(() => T.getHistory('t1', { freq: 'hebdo' }, NOW)) === 400 && bad(() => T.getHistory('t1', { by: 'value' }, NOW)) === 400 && bad(() => T.getHistory('t1', { by: 'value', symbol: 'ZZZ' }, NOW)) === 404 && bad(() => T.getHistory('t1', { by: 'x' }, NOW)) === 400, 'historique : paramètres invalides refusés');
assert(T.getHistory('t1', { freq: 'court', by: 'value', symbol: 'XEQT' }, NOW).points.length === 31, 'historique : valeur par défaut court / par symbole');
// Isolement
assert(bad(() => T.getPosition('t2', pv.id, NOW)) === 404 && bad(() => T.updatePosition('t2', pv.id, { symbol: 'XEQT', accountType: 'REER' }, NOW)) === 404 && bad(() => T.removePosition('t2', pv.id)) === 404, 'isolement : positions d’un autre compte introuvables');
const pid = afterBuy.purchases[0].id;
assert(bad(() => T.updatePurchase('t2', pid, okP, NOW)) === 404 && bad(() => T.removePurchase('t2', pid, NOW)) === 404 && bad(() => T.addPurchase('t2', pv.id, okP, 'manuel', NOW)) === 404, 'isolement : achats d’un autre compte introuvables');
assert(T.getPortfolio('t2', NOW).totalCents === 0 && T.listPositions('t2', NOW).length === 0 && bad(() => T.getHistory('t2', { by: 'value', symbol: 'XEQT' }, NOW)) === 404 && bad(() => T.setPrice('t2', { symbol: 'XEQT', date: '2026-12-21', priceCents: 1 }, NOW)) === 404, 'isolement : un autre compte ne voit ni positions, ni patrimoine, ni prix');
// Lecture seule du courtier
const qp = T.addPosition('t1', { symbol: 'ENB', accountType: 'REER' }, 'questrade', NOW);
const qb = T.addPurchase('t1', qp.id, { date: '2026-01-02', quantity: 10, priceCents: 5000 }, 'questrade', NOW);
assert(qp.source === 'questrade' && bad(() => T.updatePosition('t1', qp.id, { symbol: 'ENB', accountType: 'REER' }, NOW)) === 403 && bad(() => T.removePosition('t1', qp.id)) === 403 && bad(() => T.addPurchase('t1', qp.id, okP, 'manuel', NOW)) === 403 && bad(() => T.removePurchase('t1', qb.purchases[0].id, NOW)) === 403, 'données du courtier : lecture seule (403)');
// Modifier / supprimer
assert(T.updatePosition('t1', pv.id, { symbol: 'XEQT', name: 'Renommé', sector: 'Autre', accountType: 'REER' }, NOW).name === 'Renommé', 'position modifiée');
assert(T.updatePurchase('t1', pid, { date: '2025-03-13', quantity: 100, priceCents: 3000 }, NOW).purchases.some((u) => u.date === '2025-03-13' && u.costCents === 300000), 'achat modifié');
T.removePurchase('t1', pid, NOW);
assert(T.getPosition('t1', pv.id, NOW).purchases.length === 1, 'achat supprimé');
assert(T.removePosition('t1', pv.id).ok && db.prepare('SELECT COUNT(*) n FROM trade2_purchases WHERE positionId = ?').get(pv.id).n === 0, 'position supprimée avec ses achats');
assert(db.prepare("SELECT COUNT(*) n FROM trade2_prices WHERE userId = 't1' AND symbol = 'XEQT'").get().n === 0 || !!db.prepare("SELECT 1 FROM trade2_positions WHERE userId = 't1' AND symbol = 'XEQT'").get(), 'prix orphelins retirés quand plus aucune position ne porte le symbole');
// Export Loi 25 et suppression en cascade
const ex = require('../server/lib/dataexport').buildUserExport('t1');
assert(ex.trade2 && ex.trade2.positions.length >= 2 && Array.isArray(ex.trade2.purchases) && Array.isArray(ex.trade2.prices), 'export des données : clé « trade2 »');
db.prepare("DELETE FROM users WHERE id = 't1'").run();
assert(['trade2_positions', 'trade2_prices'].every((t) => db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE userId = 't1'`).get().n === 0) && db.prepare('SELECT COUNT(*) n FROM trade2_purchases').get().n === 0, 'suppression du compte : tout est effacé en cascade');
mkUser('t1');

// ---------- Module : activation, routes refusées si inactif (modulegate.js), HTTP en processus ----------
assert(M.getModules('u3').trade2 === false && M.defaults().trade2 === false && !M.isEnabled('t2', 'trade2'), 'trade2 : désactivé par défaut');
assert(M.MODULES.trade2.label === 'Trade' && M.setModules('u3', { trade2: true }).status === 403 && !M.isEnabled('u3', 'trade2'), 'trade2 : id non autorisé refusé (403)');
assert(!M.list('u3').some((m) => m.id === 'trade2') && M.list('t2').some((m) => m.id === 'trade2'), 'trade2 : listé seulement pour les ids autorisés');
const { moduleGate } = require('../server/lib/modulegate');
const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base = '';
const call = async (user, method, url, body) => {
  const r = await fetch(base + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch (e) { /* vide */ }
  return { status: r.status, body: j };
};
(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    assert((await call(null, 'GET', '/api/trade2/portfolio')).status === 401, 'HTTP sans session : 401');
    const off = await call('t2', 'GET', '/api/trade2/portfolio');
    assert(off.status === 403 && off.body.code === 'module_off' && off.body.module === 'trade2', 'HTTP module inactif : 403 module_off');
    for (const [m, u] of [['GET', '/api/trade2/positions'], ['GET', '/api/trade2/allocation?by=account'], ['GET', '/api/trade2/history'], ['POST', '/api/trade2/positions'], ['PUT', '/api/trade2/prices'], ['DELETE', '/api/trade2/purchases/1']]) {
      assert((await call('t2', m, u, m === 'GET' || m === 'DELETE' ? undefined : {})).status === 403, 'HTTP module inactif refusé : ' + m + ' ' + u);
    }
    assert(M.setModules('t2', { trade2: true }).ok && M.isEnabled('t2', 'trade2'), 'trade2 : id autorisé peut l’activer');
    assert((await call('u3', 'GET', '/api/trade2/portfolio')).status === 403, 'HTTP : un id non autorisé reste refusé');
    const c = await call('t2', 'POST', '/api/trade2/positions', { symbol: 'VFV', name: 'Vanguard S&P', sector: 'Marché large', accountType: 'CELI' });
    assert(c.status === 201 && c.body.id, 'HTTP : position créée (201)');
    assert((await call('t2', 'POST', '/api/trade2/positions', { symbol: 'VFV', accountType: 'CELI' })).status === 409 && (await call('t2', 'POST', '/api/trade2/positions', { symbol: '', accountType: 'CELI' })).status === 400, 'HTTP : doublon 409, invalide 400');
    assert((await call('t2', 'POST', '/api/trade2/positions', { symbol: 'FREE', accountType: 'CELI', source: 'questrade' })).body.source === 'manuel', 'HTTP : la source est toujours « manuel » (jamais choisie par le client)');
    const b = await call('t2', 'POST', '/api/trade2/positions/' + c.body.id + '/purchases', { date: '2026-12-01', quantity: 10, priceCents: 10000 });
    assert(b.status === 201 && b.body.purchases.length === 1 && b.body.valueCents === 100000, 'HTTP : achat ajouté');
    const pf2 = await call('t2', 'GET', '/api/trade2/portfolio');
    assert(pf2.status === 200 && pf2.body.broker.valueCents === 100000 && pf2.body.totalCents === 100000, 'HTTP : portefeuille');
    assert((await call('t2', 'GET', '/api/trade2/positions')).body.positions.length === 2, 'HTTP : liste des positions');
    const al = await call('t2', 'GET', '/api/trade2/allocation?by=account');
    assert(al.status === 200 && near(al.body.groups.reduce((t, g) => t + g.pct, 0), 100), 'HTTP : répartition par compte');
    assert((await call('t2', 'GET', '/api/trade2/allocation?by=zzz')).status === 400, 'HTTP : répartition invalide 400');
    const hi = await call('t2', 'GET', '/api/trade2/history?freq=long&by=value&symbol=VFV');
    assert(hi.status === 200 && hi.body.from === '2026-12-01' && hi.body.purchases.length === 1, 'HTTP : historique long d’une valeur');
    assert((await call('t2', 'GET', '/api/trade2/history?freq=court&by=sector')).body.points.length === 31, 'HTTP : historique court par secteur');
    assert((await call('t2', 'GET', '/api/trade2/positions/abc')).status === 400 && (await call('t2', 'GET', '/api/trade2/positions/999999')).status === 404, 'HTTP : identifiant invalide 400, inconnu 404');
    assert((await call('t2', 'PUT', '/api/trade2/prices', { symbol: 'VFV', date: '2026-12-10', priceCents: 11000 })).status === 200, 'HTTP : prix saisi');
    assert((await call('t2', 'GET', '/api/trade2/positions/' + c.body.id)).body.valueCents === 110000, 'HTTP : détail avec le prix saisi');
    assert((await call('t2', 'PUT', '/api/trade2/purchases/' + b.body.purchases[0].id, { date: '2026-12-02', quantity: 5, priceCents: 10000 })).body.quantity === 5, 'HTTP : achat modifié');
    assert((await call('t2', 'DELETE', '/api/trade2/purchases/' + b.body.purchases[0].id)).status === 200 && (await call('t2', 'DELETE', '/api/trade2/positions/' + c.body.id)).status === 200, 'HTTP : achat et position supprimés');
    M.setModules('t2', { trade2: false });
    assert((await call('t2', 'GET', '/api/trade2/portfolio')).status === 403, 'HTTP : module désactivé de nouveau : 403');
    assert(!JSON.stringify(await call('t2', 'GET', '/api/trade2/portfolio')).includes('stack'), 'aucune trace d’erreur interne dans les réponses');
  } catch (e) { failed++; console.log('  FAIL exception : ' + e.stack); }
  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTout est ok');
  process.exit(failed ? 1 : 0);
})();
