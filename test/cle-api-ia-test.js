// Tests : clé API personnelle « Noèsis utilise mon IA » (chiffrement, routes, appel IA sans budget Noèsis). Usage : node test/cle-api-ia-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-cle-api-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
process.env.AI_KEY_SECRET = 'test-secret-test-secret-test-secret-0123456789';
process.env.ANTHROPIC_API_KEY = 'sk-ant-noesis-serveur';
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const http = require('http'), express = require('express');
const db = require('../server/db');
const aikey = require('../server/lib/aikey');
const ab = require('../server/lib/aibudget');

['U1', 'U2'].forEach((u) => db.prepare("INSERT INTO users (id, name, createdAt) VALUES (?,?,datetime('now'))").run(u, u));
const USERKEY = 'sk-ant-api03-CLE-DE-UTILISATEUR-abcd1234';

// Faux fournisseur : valide seulement USERKEY ; garde chaque appel reçu.
const seen = [];
const realFetch = global.fetch;
const apiHost = 'https://api.anthropic.com';
global.fetch = async (url, init) => {
  if (String(url).startsWith(apiHost)) {
    const k = init && init.headers && init.headers['x-api-key'];
    seen.push(k);
    if (k !== USERKEY && k !== process.env.ANTHROPIC_API_KEY) return new Response('{"error":"bad"}', { status: 401 });
    return new Response(JSON.stringify({ id: 'x', model: 'claude-haiku-4-5', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1000000, output_tokens: 1000000 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  return realFetch(url, init);
};

(async () => {
  // Chiffrement aller-retour
  const mk = aikey.masterKey();
  const blob = aikey.encrypt(USERKEY, mk);
  assert(!blob.includes(USERKEY) && aikey.decrypt(blob, mk) === USERKEY, 'chiffrement AES-256-GCM aller-retour, rien en clair');

  // Routes : montées sur une appli de test (identité = en-tête x-u)
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.userId = req.headers['x-u'] || undefined; next(); });
  app.use(require('../server/routes/aikey'));
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = srv.address().port;
  const call = (method, user, body) => new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const q = http.request({ port, host: '127.0.0.1', path: '/api/ai-key', method, headers: Object.assign({ 'content-type': 'application/json' }, user ? { 'x-u': user } : {}) }, (res) => {
      let t = ''; res.on('data', (c) => (t += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(t); } catch (e) { /* vide */ } resolve({ status: res.statusCode, json: j, raw: t }); });
    });
    q.on('error', reject); if (data) q.write(data); q.end();
  });

  assert((await call('GET', null)).status === 401 && (await call('PUT', null, { key: USERKEY })).status === 401 && (await call('DELETE', null)).status === 401, 'refus sans authentification (GET, PUT, DELETE)');
  assert((await call('GET', 'U1')).json.configured === false, 'aucune clé au départ');

  const bad = await call('PUT', 'U1', { provider: 'anthropic', key: 'sk-ant-api03-MAUVAISE-CLE-0000000000' });
  assert(bad.status === 400 && /pas valide/.test(bad.json.error) && !bad.raw.includes('MAUVAISE'), 'clé refusée par le fournisseur : message clair, rien enregistré');
  assert((await call('GET', 'U1')).json.configured === false, 'clé invalide non enregistrée');
  assert((await call('PUT', 'U1', { provider: 'openai', key: USERKEY })).status === 400, 'fournisseur inconnu refusé');
  assert((await call('PUT', 'U1', { key: 'court' })).status === 400, 'format invalide refusé');

  const ok = await call('PUT', 'U1', { provider: 'anthropic', key: USERKEY });
  assert(ok.status === 200 && ok.json.configured === true && ok.json.last4 === '1234' && ok.json.provider === 'anthropic', 'clé valide enregistrée (fournisseur + 4 derniers caractères)');
  assert(!ok.raw.includes(USERKEY), 'la réponse du PUT ne contient jamais la clé');
  const got = await call('GET', 'U1');
  assert(got.json.last4 === '1234' && !got.raw.includes(USERKEY) && !got.raw.includes('CLE-DE'), 'GET : jamais la clé');
  const row = db.prepare('SELECT blob FROM ai_user_keys WHERE userId = ?').get('U1');
  assert(row && !row.blob.includes('CLE-DE-UTILISATEUR'), 'stockée chiffrée en base');
  assert((await call('GET', 'U2')).json.configured === false, 'isolée par compte');

  // Appel IA : clé utilisateur, aucun budget Noèsis
  seen.length = 0;
  const before = db.prepare('SELECT COUNT(*) n FROM ai_usage_log').get().n;
  const body = JSON.stringify({ model: 'claude-sonnet-4-5', max_tokens: 100, messages: [{ role: 'user', content: 'x' }] });
  const mkInit = () => ({ method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body });
  const r1 = await ab.fetchAnthropic('test', undefined, mkInit(), 'U1');
  assert(r1.ok && seen[0] === USERKEY, 'avec clé : l\'appel part avec la clé de l\'utilisateur');
  assert(db.prepare('SELECT COUNT(*) n FROM ai_usage_log').get().n === before && ab.spentMonth('U1') === 0, 'avec clé : aucune dépense ni journal chez Noèsis');
  // Même énorme usage : jamais bloqué par le plafond (2 appels à 18 $ chacun)
  for (let i = 0; i < 3; i++) await ab.fetchAnthropic('test', undefined, mkInit(), 'U1');
  assert((await ab.fetchAnthropic('test', undefined, mkInit(), 'U1')).ok, 'avec clé : jamais bloqué par un plafond Noèsis');
  seen.length = 0;
  const r2 = await ab.fetchAnthropic('test', undefined, mkInit(), 'U2');
  assert(r2.ok && seen[0] === process.env.ANTHROPIC_API_KEY && ab.spentMonth('U2') > 0, 'sans clé : clé Noèsis et budget comptabilisé (inchangé)');

  // Suppression = effacement réel
  assert((await call('DELETE', 'U1')).json.ok === true, 'suppression acceptée');
  assert(db.prepare('SELECT COUNT(*) n FROM ai_user_keys WHERE userId = ?').get('U1').n === 0 && (await call('GET', 'U1')).json.configured === false, 'suppression : ligne effacée en base');
  seen.length = 0;
  await ab.fetchAnthropic('test', undefined, mkInit(), 'U1');
  assert(seen[0] === process.env.ANTHROPIC_API_KEY, 'après retrait : retour à la clé Noèsis');

  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTous les tests de la clé API personnelle passent.');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
