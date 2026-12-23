// Usage : node test/trade2-experts-test.js — Trade 2, lot 3 : experts (option de comparaison, invitation ou code, consentement, écarts exacts,
// isolement, aucune fuite de code ni de Patrimoine, export Loi 25, cascade). Aucun appel réseau.
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2e-');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const X = require('../server/lib/trade2/experts');
const { moduleGate } = require('../server/lib/modulegate');

const mk = (id, name) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, name || id, new Date().toISOString());
for (const u of ['e1', 'e2', 'f1', 'f2', 'x3', 'z9']) mk(u, 'Nom-' + u);
db.prepare("UPDATE users SET lastName = 'FAMILLE-SECRETE' WHERE id IN ('f1','f2','x3')").run();
process.env.TRADE2_ALLOWED_USER_IDS = 'e1,e2,f1,f2,x3';
for (const u of ['e1', 'e2', 'f1', 'f2', 'x3']) M.setModules(u, { trade2: true });

const buy = (u, symbol, sector, valueCents) => {
  const p = T.addPosition(u, { symbol, name: symbol + ' inc.', sector, accountType: 'CELI' }, 'manuel');
  T.addPurchase(u, p.id, { date: '2025-01-02', quantity: 10, priceCents: valueCents / 10 }, 'manuel');
};
// Expert : 25 / 25 technologie, 50 crypto. Moi (f1) : AAPL 20, NVDA 15 (tech 35), BTC 65 (crypto 65).
buy('e1', 'AAPL', 'Technologie', 250000); buy('e1', 'MSFT', 'Technologie', 250000); buy('e1', 'BTC', 'Crypto', 500000);
buy('f1', 'AAPL', 'Technologie', 200000); buy('f1', 'NVDA', 'Technologie', 150000); buy('f1', 'BTC', 'Crypto', 650000);
buy('e2', 'XEQT', 'Marché large', 100000);
db.prepare("INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES ('e1', 'SECRET-PATRIMOINE-OR', 'or', 5, 777777, 'manuel', ?)").run(new Date().toISOString());
db.prepare("INSERT INTO trade2_broker_tokens (userId, tokenEnc, needsRenew, updatedAt) VALUES ('e1', 'SECRET-TOKEN-ENC', 0, ?)").run(new Date().toISOString());
db.prepare("INSERT INTO trade2_sync_log (userId, at, status, message) VALUES ('e1', ?, 'OK', 'SECRET-SYNC-MSG')").run(new Date().toISOString());

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base, keepLimits = false;
const call = async (user, method, url, body) => {
  if (!keepLimits) X.resetLimits();
  const r = await fetch(base + '/api/trade2' + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  return { status: r.status, body: j, text };
};
const pid = (u) => (db.prepare('SELECT publicId FROM trade2_experts WHERE userId = ?').get(u) || {}).publicId;
const near = (a, b) => Math.abs(a - b) < 0.011;

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    // ---- Accès ----
    assert((await call(null, 'GET', '/experts')).status === 401 && (await call(null, 'GET', '/expert/settings')).status === 401, '401 sans session');
    for (const [m, u] of [['GET', '/experts'], ['GET', '/expert/settings'], ['PUT', '/prefs'], ['POST', '/experts/follow'], ['GET', '/experts/' + pid('e1') + '/compare']]) {
      const r = await call('z9', m, u, m === 'GET' ? undefined : {});
      assert(r.status === 403 && r.body.code === 'module_off', 'module inactif 403 : ' + m + ' ' + u);
    }

    // ---- Devenir expert (mode code) ----
    assert((await call('e1', 'PUT', '/expert/settings', { enabled: true, exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION, showAmounts: true, delayHours: 0, displayName: 'Lea' })).status === 400, 'consentement requis pour devenir expert');
    assert((await call('e1', 'PUT', '/expert/settings', { enabled: true, exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION, showAmounts: true, delayHours: 0, consent: true, displayName: '  ' })).status === 400, 'nom d’affichage requis');
    let r = await call('e1', 'PUT', '/expert/settings', { enabled: true, exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION, showAmounts: true, delayHours: 0, consent: true, displayName: 'Léa Bourse', mode: 'code' });
    const code1 = r.body.code;
    assert(r.status === 200 && /^TR-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code1) && r.body.mode === 'code' && r.body.enabled, 'expert créé, code renvoyé une fois (80 bits)');
    assert(!('code' in (await call('e1', 'GET', '/expert/settings')).body), 'le code en clair n’est plus renvoyé ensuite');
    const stored = db.prepare('SELECT * FROM trade2_experts WHERE userId = ?').get('e1');
    assert(stored.codeHash === X.hashCode(code1) && !JSON.stringify(stored).includes(code1) && stored.codeHash.length === 64, 'code stocké haché seulement');
    assert((await call('e1', 'PUT', '/expert/settings', { mode: 'bidon' })).status === 400, 'mode invalide refusé');

    // ---- Option désactivée par défaut : aucune donnée d’expert ----
    assert((await call('f1', 'GET', '/prefs')).body.compareEnabled === false, 'comparaison désactivée par défaut');
    for (const u of ['/experts/' + pid('e1') + '/portfolio', '/experts/' + pid('e1') + '/compare', '/experts/' + pid('e1') + '/positions/AAPL']) {
      const x = await call('f1', 'GET', u);
      assert(x.status === 403 && x.body.code === 'compare_off', 'option désactivée : 403 compare_off ' + u);
    }
    assert((await call('f1', 'POST', '/experts/follow', { code: code1, consent: true })).body.code === 'compare_off', 'option désactivée : suivre refusé');
    assert((await call('f1', 'PUT', '/prefs', { compareEnabled: 'oui' })).status === 400, 'préférence invalide refusée');
    assert((await call('f1', 'PUT', '/prefs', { compareEnabled: true })).body.compareEnabled === true, 'option activée');
    await call('f2', 'PUT', '/prefs', { compareEnabled: true }); await call('x3', 'PUT', '/prefs', { compareEnabled: true });
    await call('e1', 'PUT', '/prefs', { compareEnabled: true });

    assert((await call('f1', 'POST', '/experts/follow', { code: code1 })).status === 400 && (await call('f1', 'POST', '/experts/follow', { expertId: pid('e1') })).status === 400, 'consentement de l’abonné requis (code ou invitation)');
    assert(pid('e1') && pid('e1').length === 12 && pid('e1') !== 'e1' && (await call('e1', 'GET', '/expert/settings')).body.publicId === pid('e1'), 'identifiant public de 12 caractères, distinct du compte');
    assert((await call('f1', 'GET', '/experts/e1/portfolio')).status === 404, 'l’identifiant de compte ne sert plus de clé');
    // ---- Code faux : réponse uniforme, 429 ----
    const bad1 = await call('f1', 'POST', '/experts/follow', { code: 'TR-AAAA-BBBB-CCCC-DDDD', consent: true });
    const bad2 = await call('f1', 'POST', '/experts/follow', { code: 'nimporte', consent: true });
    assert(bad1.status === 404 && bad2.status === 404 && bad1.text === bad2.text, 'code inconnu : réponse uniforme 404');
    assert((await call('f1', 'POST', '/experts/follow', {})).status === 400, 'ni code ni expert : 400');
    keepLimits = true; X.resetLimits();
    let got429 = false;
    for (let i = 0; i < 14; i++) { const x = await call('f2', 'POST', '/experts/follow', { code: 'TR-ZZZZ-ZZZZ-ZZZZ-' + String(1000 + i).slice(0, 4).replace(/[01]/g, 'A'), consent: true }); if (x.status === 429) got429 = true; }
    assert(got429, 'essais de code limités : 429');
    assert((await call('f2', 'POST', '/experts/follow', { code: code1, consent: true })).status === 429, 'limite : même le bon code est refusé pendant le blocage');
    keepLimits = false; X.resetLimits();

    // ---- Suivre par code ----
    assert((await call('e1', 'POST', '/experts/follow', { code: code1, consent: true })).status === 404, 'on ne peut pas se suivre soi-même (réponse uniforme)');
    r = await call('f1', 'POST', '/experts/follow', { code: code1.toLowerCase().replace(/-/g, ' '), consent: true });
    assert(r.status === 200 && r.body.status === 'accepted' && r.body.id === pid('e1') && r.body.displayName === 'Léa Bourse', 'code correct (casse et séparateurs tolérés) : abonné accepté');
    const fw = db.prepare("SELECT status, consentAt FROM trade2_follows WHERE expertId = 'e1' AND followerId = 'f1'").get();
    assert(fw.status === 'accepted' && /^\d{4}-\d\d-\d\dT/.test(fw.consentAt), 'consentement daté enregistré');
    assert((await call('f1', 'POST', '/experts/follow', { code: code1, consent: true })).body.status === 'accepted' && db.prepare("SELECT COUNT(*) n FROM trade2_follows WHERE followerId = 'f1'").get().n === 1, 'suivre deux fois : idempotent');
    assert((await call('f2', 'POST', '/experts/follow', { expertId: pid('e1'), consent: true })).status === 404, 'mode code : on ne suit pas par identifiant');

    assert(/^\d{4}-\d\d-\d\dT/.test(db.prepare("SELECT followerConsentAt x FROM trade2_follows WHERE followerId = 'f1' AND expertId = 'e1'").get().x), 'consentement de l’abonné daté');
    // ---- Ce que voit l’abonné ----
    r = await call('f1', 'GET', '/experts');
    assert(r.status === 200 && r.body.experts.length === 1 && r.body.experts[0].id === pid('e1') && r.body.pending.length === 0, 'liste des experts suivis');
    r = await call('f1', 'GET', '/experts/' + pid('e1') + '/portfolio');
    const pf = r.body;
    assert(r.status === 200 && pf.expert.displayName === 'Léa Bourse' && !('totalCents' in pf), 'portefeuille de l’expert : aucun total');
    assert(pf.positions.map((p) => p.symbol).join() === 'BTC,AAPL,MSFT' && pf.positions[0].weightPct === 50 && pf.positions[0].valueCents === 500000 && pf.positions[0].avgPriceCents === 50000 && pf.positions[0].performancePct === 0, 'positions triées par poids décroissant, montant, prix moyen, performance');
    assert(near(pf.positions.reduce((t, p) => t + p.weightPct, 0), 100) && near(pf.sectors.reduce((t, s) => t + s.pct, 0), 100) && pf.sectors[0].sector === 'Crypto' && pf.sectors[0].pct === 50, 'répartition par secteur : somme = 100');
    r = await call('f1', 'GET', '/experts/' + pid('e1') + '/positions/aapl');
    assert(r.status === 200 && r.body.symbol === 'AAPL' && r.body.purchases.length === 1 && r.body.purchases[0].date === '2025-01-02' && r.body.purchases[0].priceCents === 25000, 'détail : dates et prix d’achat');
    assert((await call('f1', 'GET', '/experts/' + pid('e1') + '/positions/NVDA')).status === 404, 'valeur que l’expert n’a pas : 404');

    // ---- Écarts exacts ----
    r = await call('f1', 'GET', '/experts/' + pid('e1') + '/compare');
    const c = r.body;
    assert(r.status === 200 && c.globalGapPct === 15, 'écart global = 15 (35/65 contre 50/50)');
    assert(c.bySector.length === 2 && c.bySector[0].sector === 'Crypto' && c.bySector[0].myPct === 65 && c.bySector[0].expertPct === 50 && c.bySector[0].diffPoints === 15 && c.bySector[1].sector === 'Technologie' && c.bySector[1].myPct === 35 && c.bySector[1].expertPct === 50 && c.bySector[1].diffPoints === -15, 'écarts par secteur : pourcentages et points');
    assert(c.byValue.map((v) => v.symbol).join() === 'AAPL,BTC,NVDA', 'valeurs : les plus proches d’abord, puis celles que l’expert n’a pas');
    assert(c.byValue[0].myPct === 20 && c.byValue[0].expertPct === 25 && c.byValue[0].diffPoints === -5 && c.byValue[1].diffPoints === 15 && c.byValue[2].expertHolds === false && c.byValue[2].expertPct === 0 && !c.byValue.some((v) => v.symbol === 'MSFT'), 'écarts par valeur : seulement mes valeurs');

    // ---- Régénération du code ----
    r = await call('e1', 'PUT', '/expert/settings', { regenerateCode: true });
    const code2 = r.body.code;
    assert(code2 && code2 !== code1 && /^TR-/.test(code2), 'code régénéré');
    assert((await call('f2', 'POST', '/experts/follow', { code: code1, consent: true })).status === 404, 'ancien code invalide');
    assert((await call('f1', 'GET', '/experts/' + pid('e1') + '/portfolio')).status === 200, 'abonné existant conservé après régénération');

    // ---- Mode invitation ----
    r = await call('e1', 'PUT', '/expert/settings', { mode: 'invitation' });
    assert(r.body.mode === 'invitation' && !('code' in r.body), 'passage en invitation');
    assert((await call('f2', 'POST', '/experts/follow', { code: code2, consent: true })).status === 404, 'invitation : le code ne donne aucun accès');
    r = await call('f2', 'POST', '/experts/follow', { expertId: pid('e1'), consent: true });
    assert(r.status === 200 && r.body.status === 'pending', 'invitation : demande en attente');
    assert((await call('f2', 'GET', '/experts/' + pid('e1') + '/portfolio')).status === 404 && (await call('f2', 'GET', '/experts/' + pid('e1') + '/compare')).status === 404, 'en attente : 404 uniforme');
    const nobody = await call('x3', 'GET', '/experts/' + pid('e1') + '/portfolio'), pend = await call('f2', 'GET', '/experts/' + pid('e1') + '/portfolio'), none = await call('x3', 'GET', '/experts/inconnu' + '/portfolio');
    assert(nobody.text === pend.text && pend.text === none.text, 'non-abonné, en attente et expert inexistant : même réponse');
    r = await call('f2', 'GET', '/experts');
    assert(r.body.experts.length === 0 && r.body.pending.length === 1, 'demande visible côté demandeur');
    r = await call('e1', 'GET', '/expert/followers');
    const reqF2 = r.body.followers.find((f) => f.status === 'pending');
    assert(r.body.followers.length === 2 && reqF2 && reqF2.name === 'Nom-f2' && !/followerId|userId/.test(JSON.stringify(r.body)), 'l’expert voit ses abonnés et demandes (nom seulement)');
    assert(!JSON.stringify(r.body).includes('FAMILLE-SECRETE') && !JSON.stringify(require('../server/lib/dataexport').buildUserExport('e1').trade2).includes('FAMILLE-SECRETE'), 'l’expert ne voit que le prénom (liste et export)');
    assert((await call('x3', 'POST', '/expert/followers/' + reqF2.id + '/accept')).status === 404, 'un tiers ne peut pas accepter');
    assert((await call('f2', 'GET', '/experts/' + pid('e1') + '/portfolio')).status === 404, 'toujours 404 avant acceptation');
    r = await call('e1', 'POST', '/expert/followers/' + reqF2.id + '/accept');
    assert(r.status === 200 && r.body.followers.find((f) => f.id === reqF2.id).status === 'accepted' && !!r.body.followers.find((f) => f.id === reqF2.id).consentAt, 'acceptation datée');
    assert((await call('f2', 'GET', '/experts/' + pid('e1') + '/portfolio')).status === 200, 'abonné accepté : accès');

    // ---- Refus ----
    await call('x3', 'POST', '/experts/follow', { expertId: pid('e1'), consent: true });
    const reqX = (await call('e1', 'GET', '/expert/followers')).body.followers.find((f) => f.name === 'Nom-x3');
    assert((await call('e1', 'POST', '/expert/followers/' + reqX.id + '/refuse')).status === 200 && (await call('x3', 'GET', '/experts/' + pid('e1') + '/portfolio')).status === 404 && db.prepare("SELECT COUNT(*) n FROM trade2_follows WHERE followerId = 'x3'").get().n === 0, 'demande refusée');

    // ---- Plusieurs experts, retrait ----
    await call('e2', 'PUT', '/expert/settings', { enabled: true, exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION, showAmounts: true, delayHours: 0, consent: true, displayName: 'Marc', mode: 'invitation' });
    await call('f1', 'POST', '/experts/follow', { expertId: pid('e2'), consent: true });
    await call('e2', 'POST', '/expert/followers/' + (await call('e2', 'GET', '/expert/followers')).body.followers[0].id + '/accept');
    assert((await call('f1', 'GET', '/experts')).body.experts.map((e) => e.id).sort().join() === [pid('e1'), pid('e2')].sort().join(), 'plusieurs experts suivis');
    assert((await call('f1', 'GET', '/experts/' + pid('e2') + '/compare')).body.byValue.every((v) => v.expertHolds === false), 'comparaison avec le second expert');
    const f2row = (await call('e1', 'GET', '/expert/followers')).body.followers.find((f) => f.name === 'Nom-f2');
    assert((await call('e1', 'DELETE', '/expert/followers/' + f2row.id)).status === 200 && (await call('f2', 'GET', '/experts/' + pid('e1') + '/portfolio')).status === 404, 'retrait par l’expert : accès coupé immédiatement');
    assert((await call('f1', 'DELETE', '/experts/' + pid('e1'))).status === 200 && (await call('f1', 'GET', '/experts/' + pid('e1') + '/compare')).status === 404 && (await call('f1', 'DELETE', '/experts/' + pid('e1'))).status === 404, 'retrait par l’abonné');
    assert((await call('f1', 'GET', '/experts/' + pid('e2') + '/portfolio')).status === 200, 'l’autre expert reste suivi');
    // Option désactivée : coupée même pour un abonné accepté
    await call('f1', 'PUT', '/prefs', { compareEnabled: false });
    r = await call('f1', 'GET', '/experts');
    assert(r.status === 200 && !/displayName/.test(r.text) && r.body.experts.length === 1, 'option désactivée : liste sans donnée d’expert');
    assert((await call('f2', 'DELETE', '/experts/' + pid('e1'))).status === 404, 'retrait par un non-abonné : 404');
    await call('f1', 'PUT', '/prefs', { compareEnabled: true });
    await call('f1', 'PUT', '/prefs', { compareEnabled: false });
    assert((await call('f1', 'GET', '/experts/' + pid('e2') + '/portfolio')).body.code === 'compare_off', 'option coupée : 403 compare_off');
    assert((await call('f1', 'DELETE', '/experts/' + pid('e2'))).status === 200 && db.prepare("SELECT COUNT(*) n FROM trade2_follows WHERE followerId = 'f1' AND expertId = 'e2'").get().n === 0, 'option désactivée : l’abonné peut toujours se retirer (200)');
    await call('f1', 'PUT', '/prefs', { compareEnabled: true });
    await call('f1', 'POST', '/experts/follow', { expertId: pid('e2'), consent: true });
    await call('e2', 'POST', '/expert/followers/' + (await call('e2', 'GET', '/expert/followers')).body.followers[0].id + '/accept');
    await call('f1', 'PUT', '/prefs', { compareEnabled: true });

    // ---- Aucune fuite ----
    await call('e1', 'PUT', '/expert/settings', { mode: 'code', exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION });
    const pubBefore = pid('e1');
    const code3 = (await call('e1', 'PUT', '/expert/settings', { regenerateCode: true })).body.code;
    assert(pid('e1') !== pubBefore, 'régénération : nouvel identifiant public avec le nouveau code');
    await call('f1', 'POST', '/experts/follow', { code: code3, consent: true });
    const all = [(await call('f1', 'GET', '/experts')).text, (await call('f1', 'GET', '/experts/' + pid('e1') + '/portfolio')).text, (await call('f1', 'GET', '/experts/' + pid('e1') + '/positions/AAPL')).text,
      (await call('f1', 'GET', '/experts/' + pid('e1') + '/compare')).text, (await call('e1', 'GET', '/expert/followers')).text, (await call('e1', 'GET', '/expert/settings')).text].join('');
    assert(!/SECRET|codeHash|tokenEnc|7777\.77|777777|Patrimoine|"e1".*userId/i.test(all.replace(/"id":"e1"/g, '')), 'aucune fuite : ni Patrimoine, ni jeton, ni synchro, ni empreinte du code');
    assert(!all.includes(X.hashCode(code3)), 'l’empreinte du code n’est jamais renvoyée');
    assert(!/accountType|createdAt|source/.test((await call('f1', 'GET', '/experts/' + pid('e1') + '/portfolio')).text), 'pas de détail interne des positions (compte, origine)');

    // ---- Export Loi 25 ----
    const ex = require('../server/lib/dataexport').buildUserExport('e1');
    const exs = JSON.stringify(ex.trade2);
    assert(ex.trade2.expert.length === 1 && ex.trade2.expert[0].displayName === 'Léa Bourse' && ex.trade2.expertFollowers.length >= 1 && ex.trade2.prefs.length === 1, 'export : partage expert, abonnés, préférence');
    assert(!exs.includes(code3) && !exs.includes(X.hashCode(code3)) && !/codeHash/.test(exs), 'export : jamais le code ni son empreinte');
    const exf = require('../server/lib/dataexport').buildUserExport('f1');
    assert(exf.trade2.expertsFollowed.some((x) => x.displayName === 'Léa Bourse' && x.consentAt), 'export de l’abonné : experts suivis avec consentement');

    // ---- Suppression de compte : cascade des deux côtés ----
    db.prepare("DELETE FROM users WHERE id = 'f1'").run();
    assert(db.prepare("SELECT COUNT(*) n FROM trade2_follows WHERE followerId = 'f1'").get().n === 0 && db.prepare("SELECT COUNT(*) n FROM trade2_prefs WHERE userId = 'f1'").get().n === 0 && db.prepare("SELECT COUNT(*) n FROM trade2_experts WHERE userId = 'e1'").get().n === 1, 'suppression d’un abonné : ses abonnements disparaissent');
    await call('f2', 'POST', '/experts/follow', { code: code3, consent: true });
    db.prepare("DELETE FROM users WHERE id = 'e1'").run();
    assert(['trade2_experts', 'trade2_prefs'].every((t) => db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE userId = 'e1'`).get().n === 0) && db.prepare("SELECT COUNT(*) n FROM trade2_follows WHERE expertId = 'e1'").get().n === 0, 'suppression d’un expert : partage et abonnés effacés');
    assert((await call('f2', 'GET', '/experts/' + pid('e1') + '/portfolio')).status === 404, 'après suppression : 404');
    assert(!(db.prepare('SELECT * FROM trade2_follows').all().some((f) => f.expertId === 'e1' || f.followerId === 'f1')), 'aucune ligne orpheline');
  } catch (e) { failed++; console.log('  FAIL exception : ' + (e && e.stack || e)); }
  srv.close();
  if (failed) { console.log('\n' + failed + ' échec(s)'); process.exit(1); }
  console.log('\nTous les tests Trade 2 experts passent.');
  process.exit(0);
})();
