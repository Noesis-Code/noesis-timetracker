// Usage : node test/trade2-export-test.js — Trade 2, lot 6b : GET /api/trade2/export (téléchargement Loi 25). Contenu, isolement, aucun jeton / code / empreinte / nom de famille,
// 401 sans session, 403 module inactif, en-têtes de téléchargement. Aucun appel réseau externe.
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2x-');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const X = require('../server/lib/trade2/experts');
const { moduleGate } = require('../server/lib/modulegate');

const mk = (id, name) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, name || id, new Date().toISOString());
for (const u of ['a1', 'b1', 'f1', 'z9']) mk(u, 'Prenom-' + u);
db.prepare("UPDATE users SET lastName = 'FAMILLE-SECRETE' WHERE id IN ('a1','b1','f1')").run();
process.env.TRADE2_ALLOWED_USER_IDS = 'a1,b1,f1';
for (const u of ['a1', 'b1', 'f1']) M.setModules(u, { trade2: true });

const p = T.addPosition('a1', { symbol: 'XEQT', name: 'XEQT', sector: 'Marché large', accountType: 'CELI' }, 'manuel');
T.addPurchase('a1', p.id, { date: '2025-01-02', quantity: 10, priceCents: 3000 }, 'manuel');
T.setPrice('a1', { symbol: 'XEQT', date: '2025-02-03', priceCents: 3100 });
const pb = T.addPosition('b1', { symbol: 'AUTRUI', name: 'SECRET-DE-B', sector: 'Autre', accountType: 'REER' }, 'manuel');
const now = new Date().toISOString();
db.prepare("INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES ('a1', 'Or physique', 'or', 2, 500000, 'manuel', ?)").run(now);
db.prepare("INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES ('a1', 'COMPTE-BANCAIRE-HORS-TRADE', 'bank', NULL, 900000, 'manuel', ?)").run(now);
db.prepare("INSERT INTO patrimoine_accounts (userId, name, kind, qty, valueCents, source, createdAt) VALUES ('b1', 'SECRET-OR-DE-B', 'or', 1, 123456, 'manuel', ?)").run(now);
db.prepare("INSERT INTO trade2_broker_tokens (userId, tokenEnc, needsRenew, updatedAt) VALUES ('a1', 'SECRET-TOKEN-ENC', 0, ?)").run(now);
db.prepare("INSERT INTO trade2_sync_log (userId, at, status, message) VALUES ('a1', ?, 'OK', 'Synchro de test')").run(now);
const exp = X.putExpertSettings('a1', { enabled: true, exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION, consent: true, displayName: 'Léa Bourse', mode: 'code' });
db.prepare("INSERT OR IGNORE INTO trade2_prefs (userId, compareEnabled, updatedAt) VALUES ('f1', 1, ?)").run(now);
const codeHash = db.prepare('SELECT codeHash FROM trade2_experts WHERE userId = ?').get('a1').codeHash;
db.prepare("INSERT INTO trade2_follows (expertId, followerId, status, consentAt, followerConsentAt, createdAt) VALUES ('a1', 'f1', 'accepted', ?, ?, ?)").run(now, now, now);

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
const get = async (user) => {
  const r = await fetch('http://127.0.0.1:' + srv.address().port + '/api/trade2/export', { headers: user ? { 'x-user': user } : {} });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  return { status: r.status, headers: r.headers, body: j, text };
};

(async () => {
  await new Promise((r) => srv.once('listening', r));
  try {
    assert((await get(null)).status === 401, '401 sans session');
    const off = await get('z9');
    assert(off.status === 403 && off.body.code === 'module_off', '403 module inactif');
    assert(!off.headers.get('content-disposition'), 'aucun en-tête de téléchargement sur une erreur');

    const r = await get('a1'), d = r.body;
    assert(r.status === 200, '200 pour le compte connecté');
    assert(/no-store/.test(r.headers.get('cache-control') || ''), 'cache no-store');
    assert(/^attachment; filename="trade-donnees-\d{4}-\d{2}-\d{2}\.json"$/.test(r.headers.get('content-disposition') || ''), 'Content-Disposition : téléchargement du fichier JSON');
    assert(d.format === 'trade2' && d.devise === 'CAD' && typeof d.exportedAt === 'string', 'en-tête du fichier (format, devise, date)');
    assert(d.positions.length === 1 && d.positions[0].symbol === 'XEQT', 'positions');
    assert(d.purchases.length === 1 && d.purchases[0].priceCents === 3000, 'achats (cents)');
    assert(d.prices.length === 1 && d.prices[0].priceCents === 3100, 'prix saisis');
    assert(d.syncLog.length === 1 && d.syncLog[0].message === 'Synchro de test', 'journal de synchronisation');
    assert(d.brokerConnected === true, 'courtier : seulement « connecté »');
    assert(Array.isArray(d.prefs) && Array.isArray(d.expert) && d.expert.length === 1 && d.expert[0].displayName === 'Léa Bourse', 'préférences et partage expert');
    assert(d.expertFollowers.length === 1 && d.expertFollowers[0].person === 'Prenom-f1', 'abonnés : prénom seulement');
    assert(d.others.length === 1 && d.others[0].name === 'Or physique' && d.others[0].valueCents === 500000, 'autres investissements (sans le compte bancaire)');
    for (const secret of ['SECRET-TOKEN-ENC', 'tokenEnc', 'FAMILLE-SECRETE', 'codeHash', codeHash, 'publicId', 'SECRET-DE-B', 'SECRET-OR-DE-B', 'COMPTE-BANCAIRE-HORS-TRADE']) {
      assert(!r.text.includes(secret), 'absent du fichier : ' + (secret.length > 20 ? secret.slice(0, 12) + '…' : secret));
    }
    assert(!r.text.includes(exp.code || 'TR-'), 'le code d’expert n’apparaît pas');

    const b = (await get('b1')).body;
    assert(b.positions.length === 1 && b.positions[0].symbol === 'AUTRUI' && b.others.length === 1 && !JSON.stringify(b).includes('XEQT') && !JSON.stringify(b).includes('Or physique'), 'isolement : b1 ne voit que ses données');
    assert(b.brokerConnected === false, 'b1 : courtier non connecté');
    const f = (await get('f1')).body;
    assert(f.expertsFollowed.length === 1 && f.expertsFollowed[0].displayName === 'Léa Bourse' && !JSON.stringify(f).includes('XEQT'), 'f1 : expert suivi par nom d’affichage, aucune position de l’expert');
  } catch (e) { failed++; console.log('  FAIL exception : ' + e.stack); }
  srv.close();
  if (failed) { console.log('\n' + failed + ' échec(s)'); process.exit(1); }
  console.log('\nTous les tests passent.');
  process.exit(0);
})();
