// Usage : node test/trade2-expert-v2-test.js — Trade 2, lot 7a : mode expert CONTRÔLÉ (visibilité, montants ou pourcentages, délai d'affichage,
// reconnaissance d'exposition, séparation avec Patrimoine, Loi 25). Aucun appel réseau.
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2v2-');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const X = require('../server/lib/trade2/experts');
const P = require('../server/lib/patrimoine');
const { moduleGate } = require('../server/lib/modulegate');
const calc = T.calc;

const mk = (id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, 'Nom-' + id, new Date().toISOString());
const USERS = ['e1', 'e2', 'e3', 'e4', 'f1', 'f2', 'p1', 'p2', 'x9'];
USERS.forEach(mk);
process.env.TRADE2_ALLOWED_USER_IDS = USERS.join(',');
USERS.forEach((u) => M.setModules(u, { trade2: true }));

// Dates : aujourd'hui (Montréal), hier, il y a 2, 10 et 40 jours.
const D0 = calc.todayMontreal(new Date());
const D = (n) => calc.addDays(D0, -n);
const buy = (u, symbol, sector, date, qty, priceCents) => {
  let p = db.prepare('SELECT id FROM trade2_positions WHERE userId = ? AND symbol = ?').get(u, symbol);
  if (!p) p = T.addPosition(u, { symbol, name: symbol + ' inc.', sector, accountType: 'CELI' }, 'manuel');
  T.addPurchase(u, p.id, { date, quantity: qty, priceCents }, 'manuel');
};
// e1 : AAA Technologie (D40, 10 x 100 $), BBB Santé (D1, 10 x 200 $), CCC Crypto (D0, 10 x 300 $), DDD Énergie (D10, 5 x 100 $) ; prix de AAA à D1 : 200 $.
buy('e1', 'AAA', 'Technologie', D(40), 10, 10000); buy('e1', 'BBB', 'Santé', D(1), 10, 20000); buy('e1', 'CCC', 'Crypto', D(0), 10, 30000); buy('e1', 'DDD', 'Énergie', D(10), 5, 10000);
T.setPrice('e1', { symbol: 'AAA', date: D(1), priceCents: 20000 });
// e2 : seulement des achats récents (aujourd'hui). e3 : aucune position. f1 : détient AAA, CCC, DDD, ZZZ.
buy('e2', 'NEW', 'Technologie', D(0), 1, 10000);
buy('f1', 'AAA', 'Technologie', D(40), 10, 10000); buy('f1', 'CCC', 'Crypto', D(5), 10, 10000); buy('f1', 'DDD', 'Énergie', D(5), 10, 10000); buy('f1', 'ZZZ', 'Autre', D(5), 10, 10000);

const now = new Date().toISOString();
db.prepare("INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES ('e1', 'SECRET-PATRIMOINE-OR', 'or', 5, 777777, 'manuel', ?)").run(now);
db.prepare("INSERT INTO trade2_broker_tokens (userId, tokenEnc, needsRenew, updatedAt) VALUES ('e1', 'SECRET-TOKEN-ENC', 0, ?)").run(now);
db.prepare("INSERT INTO trade2_sync_log (userId, at, status, message) VALUES ('e1', ?, 'OK', 'SECRET-SYNC-MSG')").run(now);

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
app.use('/api', require('../server/routes/patrimoine'));
const srv = app.listen(0, '127.0.0.1');
let base;
const call = async (user, method, url, body, prefix) => {
  X.resetLimits();
  const r = await fetch(base + (prefix || '/api/trade2') + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  return { status: r.status, body: j, text };
};
const pid = (u) => (db.prepare('SELECT publicId FROM trade2_experts WHERE userId = ?').get(u) || {}).publicId;
const ACK = { exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION };
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const near = (a, b) => Math.abs(a - b) <= 0.011;
// Exploration récursive : toutes les clés de la réponse.
const keysOf = (v, out = new Set()) => { if (Array.isArray(v)) v.forEach((x) => keysOf(x, out)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysOf(x, out); } return out; };
const MONEY = /cents$|^quantity$|^qty$|^total|^value$|^price$|^cost$|^amount|^gain$|^balance/i;
const moneyKeys = (v) => [...keysOf(v)].filter((k) => MONEY.test(k));
const delayed = (h) => { const d = calc.todayMontreal(new Date(Date.now() - h * 3600e3)); return h > 0 ? calc.addDays(d, -1) : d; }; // règle prudente : au moins h heures de délai

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  const put = (u, b) => call(u, 'PUT', '/expert/settings', b);
  const port = (u, e) => call(u, 'GET', '/experts/' + pid(e) + '/portfolio');
  try {
    // ---- 4. Reconnaissance : jamais d'activation implicite ----
    let r = await call('e1', 'GET', '/expert/settings');
    assert(r.body.enabled === false && r.body.exposureAckVersion === X.EXPOSURE_ACK_VERSION, 'réglages inactifs : la version du texte d’avertissement est exposée');
    const base1 = { enabled: true, consent: true, displayName: 'Lea', mode: 'code' };
    r = await put('e1', base1);
    assert(r.status === 400 && r.body.code === 'exposure_ack' && /reconna/i.test(r.body.error) && !pid('e1'), 'activation sans reconnaissance : 400, rien créé');
    assert((await put('e1', Object.assign({}, base1, { exposureAck: true }))).status === 400 && (await put('e1', Object.assign({}, base1, { exposureAck: true, exposureAckVersion: 99 }))).status === 400 && (await put('e1', Object.assign({}, base1, { exposureAck: 'oui', exposureAckVersion: 1 }))).status === 400 && !pid('e1'), 'reconnaissance sans version, de mauvaise version ou non booléenne : 400');
    r = await put('e1', Object.assign({}, base1, ACK));
    const code1 = r.body.code;
    const row = db.prepare('SELECT * FROM trade2_experts WHERE userId = ?').get('e1');
    assert(r.status === 200 && code1 && r.body.showAmounts === false && r.body.delayHours === 24 && r.body.hiddenSymbols.length === 0 && r.body.ackRequired === false && row.exposureAckVersion === 1 && /^\d{4}-\d\d-\d\dT/.test(row.exposureAckAt), 'activation reconnue : défauts sûrs (pourcentages, 24 h), preuve datée et versionnée enregistrée');
    r = await call('e1', 'GET', '/expert/settings');
    assert(r.body.exposureAckVersion === 1 && r.body.acknowledgedVersion === 1 && !!r.body.acknowledgedAt && r.body.ackRequired === false, 'GET réglages : version courante, preuve, ackRequired faux');

    for (const u of ['f1', 'f2']) { await call(u, 'PUT', '/prefs', { compareEnabled: true }); }
    await call('f1', 'POST', '/experts/follow', { code: code1, consent: true });
    const E = pid('e1');

    // ---- 2. Pourcentages seulement (défaut) : aucun montant, nulle part ----
    // Le délai par défaut est de 24 h : on le ramène à 0 pour voir toutes les positions (réduction = reconnaissance requise).
    assert((await put('e1', { delayHours: 0 })).status === 400 && db.prepare('SELECT delayHours d FROM trade2_experts WHERE userId = ?').get('e1').d === 24, 'réduire le délai sans reconnaissance : 400, rien modifié');
    assert((await put('e1', Object.assign({ delayHours: 0 }, ACK))).body.delayHours === 0, 'réduire le délai avec reconnaissance : accepté');
    const urls = ['/experts/' + E + '/portfolio', '/experts/' + E + '/positions/AAA', '/experts/' + E + '/positions/ccc', '/experts/' + E + '/compare', '/experts'];
    for (const u of urls) {
      const x = await call('f1', 'GET', u);
      assert(x.status === 200 && moneyKeys(x.body).length === 0, 'pourcentages : aucune clé de montant (' + u + ')' + (moneyKeys(x.body).length ? ' : ' + moneyKeys(x.body) : ''));
    }
    let pf = (await port('f1', 'e1')).body;
    assert(pf.showAmounts === false && pf.positions.map((p) => p.symbol).join() === 'CCC,AAA,BBB,DDD' && pf.positions[0].weightPct === 40 && pf.positions[3].weightPct === 6.67, 'portefeuille en pourcentages (poids décroissants)');
    assert(pf.positions.length === 4 && near(sum(pf.positions, (p) => p.weightPct), 100) && near(sum(pf.sectors, (s) => s.pct), 100), 'poids et secteurs : somme = 100');
    assert(!('totalCents' in pf) && !('total' in pf) && !/Cents|quantity/.test((await call('f1', 'GET', '/experts/' + E + '/positions/AAA')).text), 'aucun total, aucun montant dans le détail');
    const det = (await call('f1', 'GET', '/experts/' + E + '/positions/AAA')).body;
    assert(det.purchases.length === 1 && det.purchases[0].date === D(40) && Object.keys(det.purchases[0]).join() === 'date', 'détail en pourcentages : la date d’achat seulement (ni quantité ni prix)');
    assert(pf.positions[0].performancePct !== undefined, 'performance en % autorisée');

    // ---- 2 bis. Montants : passage exige la reconnaissance ----
    assert((await put('e1', { showAmounts: true })).status === 400 && (await put('e1', { showAmounts: 'oui' })).status === 400 && db.prepare('SELECT showAmounts s FROM trade2_experts WHERE userId = ?').get('e1').s === 0, 'passer aux montants sans reconnaissance (ou valeur invalide) : 400');
    assert((await put('e1', Object.assign({ showAmounts: true }, ACK))).body.showAmounts === true, 'passer aux montants avec reconnaissance');
    pf = (await port('f1', 'e1')).body;
    const bySym = Object.fromEntries(pf.positions.map((p) => [p.symbol, p]));
    assert(pf.showAmounts === true && bySym.CCC.valueCents === 300000 && bySym.CCC.quantity === 10 && bySym.CCC.priceCents === 30000 && bySym.CCC.avgPriceCents === 30000 && bySym.CCC.costCents === 300000, 'montants : valeur, quantité, prix, coût');
    assert(bySym.AAA.priceCents === 20000 && bySym.AAA.valueCents === 200000 && bySym.AAA.costCents === 100000 && bySym.AAA.performancePct === 100, 'dernier prix connu utilisé (AAA à 200 $)');
    assert(!('totalCents' in pf) && !keysOf(pf).has('totalCents'), 'montants : jamais de total du portefeuille');
    const dm = (await call('f1', 'GET', '/experts/' + E + '/positions/AAA')).body;
    assert(dm.purchases[0].quantity === 10 && dm.purchases[0].priceCents === 10000, 'montants : le détail donne quantité et prix d’achat');
    // Revenir aux pourcentages n'exige rien.
    assert((await put('e1', { showAmounts: false })).body.showAmounts === false && moneyKeys((await port('f1', 'e1')).body).length === 0, 'retour aux pourcentages sans reconnaissance');
    await put('e1', Object.assign({ showAmounts: true }, ACK));

    // ---- 3. Délai d'affichage (granularité au jour, America/Montreal) ----
    const syms = async (h) => { await put('e1', { delayHours: h }); return (await port('f1', 'e1')).body; };
    await put('e1', Object.assign({ delayHours: 0 }, ACK));
    // Augmenter le délai ne demande pas de reconnaissance ; le réduire oui.
    let v = await syms(0);
    assert(v.asOf === delayed(0) && v.delayHours === 0 && v.positions.map((p) => p.symbol).sort().join() === 'AAA,BBB,CCC,DDD', 'délai 0 : tout, y compris l’achat d’aujourd’hui');
    v = await syms(24);
    // Règle prudente : delayed(24) = D(2) (jour précédant celui de maintenant moins 24 h) ; BBB (hier) et CCC (aujourd'hui) sont donc masqués.
    const exp24 = ['AAA', 'DDD'];
    assert(v.asOf === delayed(24) && v.positions.map((p) => p.symbol).sort().join() === exp24.join(), 'délai 24 h : les achats d’aujourd’hui et d’hier sont masqués (le délai réel est d’au moins 24 h)');
    assert(near(sum(v.positions, (p) => p.weightPct), 100) && v.positions.find((p) => p.symbol === 'AAA').valueCents === 100000, 'délai 24 h : % recalculés sur la vue retardée, prix connu à cette date (celui de D(1) n’est pas encore visible)');
    v = await syms(48);
    const has48 = v.positions.map((p) => p.symbol).sort().join();
    assert(v.asOf === delayed(48) && !v.positions.some((p) => p.symbol === 'CCC') && !v.positions.some((p) => p.symbol === 'BBB') && has48 === 'AAA,DDD', 'délai 48 h : achats d’hier et d’aujourd’hui masqués (' + has48 + ')');
    assert(v.positions.find((p) => p.symbol === 'AAA').priceCents === 10000 && v.positions.find((p) => p.symbol === 'AAA').valueCents === 100000 && v.positions.find((p) => p.symbol === 'DDD').valueCents === 50000, 'délai 48 h : valeurs calculées à cette date (prix de D1 non connu)');
    assert((await call('f1', 'GET', '/experts/' + E + '/positions/CCC')).status === 404 && (await call('f1', 'GET', '/experts/' + E + '/positions/AAA')).body.purchases.length === 1, 'délai 48 h : détail d’une position non encore visible = 404');
    v = await syms(720);
    assert(v.positions.map((p) => p.symbol).join() === 'AAA' && v.positions[0].weightPct === 100 && v.asOf === delayed(720), 'délai 720 h (30 jours) : seule la position de plus de 30 jours');
    const sixHundred = await syms(720);
    const cmp = (await call('f1', 'GET', '/experts/' + E + '/compare')).body;
    assert(cmp.delayHours === 720 && cmp.expertAsOf === delayed(720) && cmp.byValue.find((x) => x.symbol === 'DDD').expertHolds === false && cmp.byValue.find((x) => x.symbol === 'AAA').expertHolds === true && sixHundred.asOf === cmp.expertAsOf, 'compare : même vue retardée que le portefeuille (DDD non encore visible)');
    assert((await put('e1', { delayHours: 24 })).status === 400 && (await put('e1', Object.assign({ delayHours: 24 }, ACK))).status === 200 && (await put('e1', { delayHours: 48 })).body.delayHours === 48 && (await put('e1', { delayHours: 0 })).status === 400, 'augmenter le délai : libre ; le réduire : reconnaissance');
    // Délai plus long que l'historique : expert e2 (achat d'aujourd'hui seulement)
    await put('e2', Object.assign({ enabled: true, consent: true, displayName: 'Neuf', mode: 'invitation', delayHours: 720 }, ACK));
    await call('f1', 'POST', '/experts/follow', { expertId: pid('e2'), consent: true });
    await call('e2', 'POST', '/expert/followers/' + (await call('e2', 'GET', '/expert/followers')).body.followers[0].id + '/accept');
    r = await call('f1', 'GET', '/experts/' + pid('e2') + '/portfolio');
    assert(r.status === 200 && r.body.positions.length === 0 && r.body.sectors.length === 0 && moneyKeys(r.body).length === 0, 'délai plus long que l’historique : portefeuille vide, aucune erreur');
    assert((await call('f1', 'GET', '/experts/' + pid('e2') + '/compare')).status === 200, 'compare avec un expert au portefeuille vide : 200');
    // Plages
    for (const bad of [-1, 721, 1.5, '24', null, NaN, 1e9]) assert((await put('e1', { delayHours: bad })).status === 400, 'délai invalide refusé : ' + JSON.stringify(bad));
    assert((await put('e1', { delayHours: 720 })).body.delayHours === 720 && (await put('e1', Object.assign({ delayHours: 0 }, ACK))).body.delayHours === 0, 'bornes 0 à 720');

    // ---- 1. Visibilité ----
    await put('e1', Object.assign({ delayHours: 0 }, ACK));
    assert((await put('e1', { hiddenSymbols: 'DDD' })).status === 400 && (await put('e1', { hiddenSymbols: ['a b'] })).status === 400 && (await put('e1', { hiddenSymbols: [1] })).status === 400 && (await put('e1', { hiddenSectors: [''] })).status === 400
      && (await put('e1', { hiddenSectors: ['x'.repeat(41)] })).status === 400 && (await put('e1', { hiddenSectors: ['Cr\u0000ypto'] })).status === 400 && (await put('e1', { hiddenSymbols: Array.from({ length: 201 }, (_, i) => 'S' + i) })).status === 400, 'listes invalides refusées (type, symbole, secteur, 201 entrées)');
    assert((await put('e1', { hiddenSymbols: Array.from({ length: 200 }, (_, i) => 'S' + i) })).status === 200, '200 entrées acceptées');
    r = await put('e1', { hiddenSymbols: ['ddd', 'DDD', ' bbb '], hiddenSectors: ['crypto', 'CRYPTO'] });
    assert(r.body.hiddenSymbols.join() === 'DDD,BBB' && r.body.hiddenSectors.join() === 'crypto', 'masquages normalisés et dédoublonnés');
    pf = (await port('f1', 'e1')).body;
    assert(pf.positions.map((p) => p.symbol).join() === 'AAA' && pf.positions[0].weightPct === 100 && pf.sectors.length === 1 && pf.sectors[0].pct === 100, 'positions et secteurs masqués : le reste est calculé sur la seule partie visible (100 %)');
    const hiddenText = [(await port('f1', 'e1')).text, (await call('f1', 'GET', '/experts/' + E + '/compare')).text, (await call('f1', 'GET', '/experts/' + E + '/positions/AAA')).text].join('');
    assert(!/DDD|BBB|CCC|Crypto|Santé|Énergie|crypto/i.test(hiddenText) && !/300000|650000|550000|450000/.test(hiddenText), 'aucune trace des positions ni secteurs masqués ni de montants déduisibles');
    for (const s of ['DDD', 'BBB', 'CCC']) assert((await call('f1', 'GET', '/experts/' + E + '/positions/' + s)).text === (await call('f1', 'GET', '/experts/' + E + '/positions/QQQ')).text, 'position masquée ' + s + ' : même 404 qu’une position inexistante');
    const cm = (await call('f1', 'GET', '/experts/' + E + '/compare')).body;
    assert(cm.scope === 'visible' && cm.byValue.map((x) => x.symbol).join() === 'AAA,ZZZ' && !cm.bySector.some((s) => /crypto|énergie/i.test(s.sector)), 'compare : mon portefeuille est restreint au même périmètre visible');
    // Un seul secteur visible, tout masqué
    await put('e1', { hiddenSymbols: [], hiddenSectors: ['Technologie', 'Santé', 'Énergie'] });
    pf = (await port('f1', 'e1')).body;
    assert(pf.positions.map((p) => p.symbol).join() === 'CCC' && pf.sectors.length === 1 && pf.sectors[0].pct === 100 && pf.positions[0].weightPct === 100, 'un seul secteur visible : 100 %');
    await put('e1', { hiddenSectors: ['Technologie', 'Santé', 'Énergie', 'Crypto'] });
    r = await port('f1', 'e1');
    assert(r.status === 200 && r.body.positions.length === 0 && r.body.sectors.length === 0 && (await call('f1', 'GET', '/experts/' + E + '/compare')).body.byValue.map((x) => x.symbol).join() === 'ZZZ', 'tout masqué : portefeuille vide ; compare ne montre que mes valeurs hors périmètre masqué, sans erreur');
    // Retrait d'un secteur masqué après abonnement : effet immédiat
    await put('e1', { hiddenSectors: ['Crypto'] });
    assert((await port('f1', 'e1')).body.positions.map((p) => p.symbol).sort().join() === 'AAA,BBB,DDD', 'secteur masqué après abonnement : immédiat pour l’abonné');
    await put('e1', { hiddenSectors: [], hiddenSymbols: [] });
    // Poids masqué non déductible : somme des visibles toujours 100, quelle que soit la sélection
    for (const hs of [['AAA'], ['AAA', 'BBB'], ['DDD']]) { await put('e1', { hiddenSymbols: hs }); const w = (await port('f1', 'e1')).body; assert(near(sum(w.positions, (p) => p.weightPct), 100) && near(sum(w.sectors, (s) => s.pct), 100), 'somme visible = 100 en masquant ' + hs.join('+')); }
    await put('e1', { hiddenSymbols: [] });

    // ---- 4 bis. Ancien expert sans reconnaissance : actif, mais valeurs sûres ----
    db.prepare("INSERT INTO trade2_experts (userId, displayName, mode, codeHash, publicId, createdAt) VALUES ('e4', 'Ancien', 'invitation', ?, 'ancienpublic', ?)").run(X.hashCode('x'), now);
    buy('e4', 'OLD', 'Technologie', D(60), 2, 5000);
    db.prepare("INSERT INTO trade2_follows (expertId, followerId, status, consentAt, followerConsentAt, createdAt) VALUES ('e4', 'f1', 'accepted', ?, ?, ?)").run(now, now, now);
    r = await call('e4', 'GET', '/expert/settings');
    assert(r.body.enabled === true && r.body.ackRequired === true && r.body.showAmounts === false && r.body.delayHours === 24 && r.body.acknowledgedAt === null, 'ancien expert : toujours actif, ackRequired vrai, valeurs par défaut sûres');
    db.prepare("UPDATE trade2_experts SET showAmounts = 1, delayHours = 0 WHERE userId = 'e4'").run(); // même si la base disait le contraire
    r = await call('f1', 'GET', '/experts/ancienpublic/portfolio');
    assert(r.status === 200 && moneyKeys(r.body).length === 0 && r.body.positions.length === 1 && r.body.delayHours >= 24, 'ancien expert : ses abonnés ne voient que des pourcentages, délai d’au moins 24 h');
    assert((await call('e4', 'PUT', '/expert/settings', { displayName: 'Ancien 2' })).status === 200 && moneyKeys((await call('f1', 'GET', '/experts/ancienpublic/compare')).body).length === 0, 'modifier son nom ne vaut pas reconnaissance');
    r = await call('e4', 'PUT', '/expert/settings', ACK);
    assert(r.body.ackRequired === false && r.body.acknowledgedVersion === 1, 'reconnaissance seule : enregistrée, ackRequired faux');
    db.prepare('UPDATE trade2_experts SET exposureAckVersion = 0 WHERE userId = ?').run('e4');
    assert((await call('e4', 'GET', '/expert/settings')).body.ackRequired === true && moneyKeys((await call('f1', 'GET', '/experts/ancienpublic/portfolio')).body).length === 0, 'texte d’avertissement révisé (version supérieure) : nouvelle reconnaissance requise, valeurs sûres entre-temps');
    // Passage en mode code : reconnaissance requise
    await put('e3', Object.assign({ enabled: true, consent: true, displayName: 'Tri', mode: 'invitation' }, ACK));
    assert((await put('e3', { mode: 'code' })).status === 400 && (await put('e3', Object.assign({ mode: 'code' }, ACK))).body.mode === 'code' && (await put('e3', { mode: 'invitation' })).body.mode === 'invitation', 'passer en mode code : reconnaissance ; en sortir : libre');
    assert((await call('e3', 'PUT', '/expert/settings', { enabled: false })).body.enabled === false && (await call('e3', 'PUT', '/expert/settings', { displayName: 'x' })).status === 400, 'désactiver est libre ; sans partage actif, modifier est refusé');
    assert((await put('e3', { enabled: true, consent: true, displayName: 'Tri' })).status === 400, 'réactiver sans reconnaissance : 400 (jamais implicite)');

    // ---- Expert sans position ----
    await put('e3', Object.assign({ enabled: true, consent: true, displayName: 'Tri', mode: 'code' }, ACK));
    const code3 = (await call('e3', 'PUT', '/expert/settings', { regenerateCode: true })).body.code;
    await call('f2', 'POST', '/experts/follow', { code: code3, consent: true });
    r = await call('f2', 'GET', '/experts/' + pid('e3') + '/portfolio');
    assert(r.status === 200 && r.body.positions.length === 0 && r.body.sectors.length === 0 && moneyKeys(r.body).length === 0, 'expert sans position : portefeuille vide');

    // ---- Régénération du code, abonné retiré, isolement, 404 uniforme ----
    await put('e1', { showAmounts: false });
    const fid = (await call('e1', 'GET', '/expert/followers')).body.followers.find((f) => f.name === 'Nom-f1').id;
    const code2 = (await call('e1', 'PUT', '/expert/settings', { regenerateCode: true })).body.code;
    assert(code2 !== code1 && (await port('f1', 'e1')).status === 200 && moneyKeys((await port('f1', 'e1')).body).length === 0, 'régénération du code : l’abonné garde ses accès et les mêmes réglages');
    assert((await call('f2', 'POST', '/experts/follow', { code: code1, consent: true })).status === 404, 'ancien code refusé');
    await call('f2', 'POST', '/experts/follow', { code: code2, consent: true });
    const fpf = await port('f2', 'e1');
    assert(fpf.status === 200 && fpf.body.positions.map((p) => p.symbol).sort().join() === 'AAA,BBB,CCC,DDD', 'un nouvel abonné voit la même vue');
    const outsider = await port('x9', 'e1'), unknown = await call('x9', 'GET', '/experts/inconnu/portfolio');
    await call('x9', 'PUT', '/prefs', { compareEnabled: true });
    const outsider2 = await port('x9', 'e1');
    assert(outsider.body.code === 'compare_off' && outsider2.status === 404 && outsider2.text === (await call('x9', 'GET', '/experts/inconnu/portfolio')).text && unknown.status === 403, 'non-abonné : 404 uniforme');
    await call('e1', 'DELETE', '/expert/followers/' + fid);
    assert((await port('f1', 'e1')).status === 404 && (await call('f1', 'GET', '/experts/' + E + '/positions/AAA')).status === 404 && (await call('f1', 'GET', '/experts/' + E + '/compare')).status === 404, 'abonné retiré : accès coupé partout');
    assert((await call('f1', 'GET', '/expert/followers')).body.followers.length === 0 && (await call('f1', 'GET', '/expert/settings')).body.enabled === false, 'isolement : f1 ne voit rien des réglages ni des abonnés d’e1');

    // ---- 5. Séparation Patrimoine / expert ----
    const acc = (u, n, v) => Number(db.prepare("INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES (?, ?, 'bank', 1, ?, 'manuel', ?)").run(u, n, v, now).lastInsertRowid);
    const a1 = acc('p1', 'Épargne-P1', 123456);
    const sid = Number(db.prepare("INSERT INTO patrimoine_shares (ownerId, toUserId, level, consentAt) VALUES ('p1', 'p2', 'total', ?)").run(now).lastInsertRowid);
    db.prepare('INSERT INTO patrimoine_share_accounts (shareId, accountId) VALUES (?, ?)').run(sid, a1);
    await call('p2', 'PUT', '/prefs', { compareEnabled: true });
    assert((await call('p2', 'GET', '/experts')).body.experts.length === 0 && (await call('p2', 'GET', '/experts')).body.pending.length === 0 && (await call('p2', 'POST', '/experts/follow', { expertId: pid('e1'), consent: true })).status === 404, 'avant : p2 ne suit aucun expert');
    assert((await call('p2', 'GET', '/experts')).body.experts.length === 0 && (await call('p1', 'GET', '/expert/settings')).body.enabled === false, 'partager son patrimoine n’active jamais le mode expert (p1) ni ne crée d’abonnement (p2)');
    assert((await call('p2', 'GET', '/experts/' + pid('e1') + '/portfolio')).status === 404 && (await call('p2', 'GET', '/experts/p1/portfolio')).status === 404 && (await call('p2', 'GET', '/experts/' + sid + '/positions/AAA')).status === 404, 'un partage Patrimoine n’ouvre aucune route experts');
    assert(db.prepare("SELECT COUNT(*) n FROM trade2_experts WHERE userId IN ('p1','p2')").get().n === 0 && db.prepare("SELECT COUNT(*) n FROM trade2_follows WHERE followerId IN ('p1','p2') OR expertId IN ('p1','p2')").get().n === 0, 'aucune ligne expert ni abonnement pour les partageurs de patrimoine');
    // Activer l'expert (p1 devient expert, p2 s'abonne) : Patrimoine ne change pas d'un octet.
    const snap = async () => JSON.stringify([(await call('p2', 'GET', '', undefined, '/api/patrimoine')).body, (await call('p1', 'GET', '', undefined, '/api/patrimoine')).body, (await call('f1', 'GET', '', undefined, '/api/patrimoine')).body, P.received('p2'), P.ownShares('p1')]);
    const before = await snap();
    assert(before.includes('Épargne-P1') && !/trade2|expert|AAA/i.test(before.split('"source":"trade2"').join('')), 'Patrimoine : le partage fonctionne, sans rien de Trade (hors la ligne « Trade (courtier) » du lot 8a, source trade2)');
    await put('p1', Object.assign({ enabled: true, consent: true, displayName: 'PeePee', mode: 'code' }, ACK));
    const pc = (await call('p1', 'PUT', '/expert/settings', { regenerateCode: true })).body.code;
    await call('p2', 'POST', '/experts/follow', { code: pc, consent: true });
    await call('f1', 'POST', '/experts/follow', { code: pc, consent: true });
    assert((await snap()) === before, 'activer le mode expert et s’abonner ne change rien à ce que renvoient les routes /patrimoine');
    const mine = [(await call('p2', 'GET', '/experts/' + pid('p1') + '/portfolio')).text, (await call('p2', 'GET', '/experts/' + pid('p1') + '/compare')).text, (await call('p1', 'GET', '/expert/settings')).text, (await call('p1', 'GET', '/expert/followers')).text].join('');
    assert(!/Épargne|123456|SECRET|accountId|shareId/.test(mine), 'le mode expert n’expose jamais le patrimoine');
    const e1all = [(await port('f2', 'e1')).text, (await call('f2', 'GET', '/experts/' + E + '/compare')).text, (await call('e1', 'GET', '/expert/settings')).text, (await call('e1', 'GET', '/expert/followers')).text, (await call('f2', 'GET', '/experts')).text].join('');
    assert(!/SECRET|tokenEnc|7777|777777|Patrimoine|codeHash|needsRenew/i.test(e1all) && !e1all.includes(X.hashCode(code2)), 'aucun patrimoine, jeton, synchro ni empreinte de code dans les réponses de l’expert');

    // ---- 6. Loi 25 : colonnes, export, cascade, migration idempotente ----
    const cols = db.prepare('PRAGMA table_info(trade2_experts)').all().map((c) => c.name);
    assert(['hiddenSymbols', 'hiddenSectors', 'showAmounts', 'delayHours', 'exposureAckAt', 'exposureAckVersion'].every((c) => cols.includes(c)), 'nouvelles colonnes présentes');
    const child = require('child_process').spawnSync(process.execPath, ['-e', "process.env.NOESIS_DATA_DIR=" + JSON.stringify(process.env.NOESIS_DATA_DIR) + ";require('./server/lib/trade2');require('./server/lib/trade2/experts');require('./server/lib/trade2/experts');"], { cwd: require('path').join(__dirname, '..'), encoding: 'utf8' });
    assert(child.status === 0, 'migration additive idempotente (second chargement sur la base existante)' + (child.status ? ' : ' + child.stderr : ''));
    await put('e1', { hiddenSymbols: ['DDD'], hiddenSectors: ['Crypto'] });
    const ex = require('../server/lib/dataexport').buildUserExport('e1').trade2;
    const e0 = ex.expert[0];
    assert(e0.displayName === 'Lea' && JSON.parse(e0.hiddenSymbols).join() === 'DDD' && JSON.parse(e0.hiddenSectors).join() === 'Crypto' && e0.showAmounts === 0 && e0.delayHours === 0 && e0.exposureAckVersion === 1 && !!e0.exposureAckAt, 'export Loi 25 : réglages de l’expert avec la preuve de reconnaissance');
    assert(!/codeHash|publicId/.test(JSON.stringify(ex)) && !JSON.stringify(ex).includes(X.hashCode(code2)) && !JSON.stringify(ex).includes(code2), 'export : jamais le code ni son empreinte');
    db.prepare("DELETE FROM users WHERE id = 'e1'").run();
    assert(db.prepare("SELECT COUNT(*) n FROM trade2_experts WHERE userId = 'e1'").get().n === 0 && db.prepare("SELECT COUNT(*) n FROM trade2_follows WHERE expertId = 'e1'").get().n === 0, 'suppression du compte : réglages et abonnements effacés');
    assert((await call('f2', 'GET', '/experts/' + E + '/portfolio')).status === 404, 'après suppression : 404');
  } catch (e) { failed++; console.log('  FAIL exception : ' + (e && e.stack || e)); }
  srv.close();
  if (failed) { console.log('\n' + failed + ' échec(s)'); process.exit(1); }
  console.log('\nTous les tests Trade 2 expert contrôlé passent.');
  process.exit(0);
})();
