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
const ext = [];
const OAIKEY = 'sk-proj-OPENAI-UTILISATEUR-wxyz9876', GKEY = 'AIzaSyGOOGLE-UTILISATEUR-0000000001234';
const realFetch = global.fetch;
const apiHost = 'https://api.anthropic.com';
global.fetch = async (url, init) => {
  if (String(url).startsWith(apiHost)) {
    const k = init && init.headers && init.headers['x-api-key'];
    seen.push(k);
    if (k !== USERKEY && k !== process.env.ANTHROPIC_API_KEY) return new Response('{"error":"bad"}', { status: 401 });
    return new Response(JSON.stringify({ id: 'x', model: 'claude-haiku-4-5', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1000000, output_tokens: 1000000 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const u = String(url);
  if (u.startsWith('https://api.openai.com/') || u.startsWith('https://generativelanguage.googleapis.com/')) {
    const h = init.headers || {}; const k = h.authorization ? String(h.authorization).replace('Bearer ', '') : h['x-goog-api-key'];
    const isOai = u.includes('openai');
    ext.push({ url: u, key: k, body: init.body ? JSON.parse(init.body) : null });
    if (k !== (isOai ? OAIKEY : GKEY)) return new Response('{"error":"bad"}', { status: isOai ? 401 : 400 });
    if (u.endsWith('/v1/models') || u.includes('/models?pageSize')) return new Response('{"data":[]}', { status: 200 });
    if (isOai) return new Response(JSON.stringify({ id: 'cmpl-1', model: 'gpt-6-luna', choices: [{ message: { content: 'bonjour OAI' }, finish_reason: 'length' }], usage: { prompt_tokens: 11, completion_tokens: 7 } }), { status: 200 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'pense', thought: true }, { text: 'bonjour G' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3 } }), { status: 200 });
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
  assert((await call('PUT', 'U1', { provider: 'mistral', key: USERKEY })).status === 400, 'fournisseur inconnu refusé');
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


  // --- Fournisseurs OpenAI et Google : validation, stockage, remplacement, traduction, repli ---
  const spentBefore = ab.spentMonth('U2');
  const badO = await call('PUT', 'U2', { provider: 'openai', key: 'sk-proj-MAUVAISE-0000000000000000' });
  assert(badO.status === 400 && /pas valide/.test(badO.json.error), 'OpenAI : clé refusée (401) = message clair');
  const badG = await call('PUT', 'U2', { provider: 'google', key: 'AIzaSyMAUVAISE-0000000000000000' });
  assert(badG.status === 400 && /pas valide/.test(badG.json.error), 'Google : clé refusée (400) = message clair');
  assert((await call('GET', 'U2')).json.configured === false, 'clés invalides non enregistrées');
  ext.length = 0;
  const okO = await call('PUT', 'U2', { provider: 'openai', key: OAIKEY });
  assert(okO.status === 200 && okO.json.provider === 'openai' && okO.json.last4 === '9876' && !okO.raw.includes(OAIKEY), 'OpenAI : clé enregistrée (fournisseur + 4 derniers)');
  assert(ext.length === 1 && ext[0].url.endsWith('/v1/models') && ext[0].body === null, 'OpenAI : validation par la liste des modèles (aucun modèle, aucune génération)');
  assert(!db.prepare('SELECT blob FROM ai_user_keys WHERE userId = ?').get('U2').blob.includes('OPENAI-UTILISATEUR'), 'OpenAI : stockée chiffrée');
  ext.length = 0;
  const okG = await call('PUT', 'U2', { provider: 'google', key: GKEY });
  assert(okG.status === 200 && okG.json.provider === 'google' && okG.json.last4 === '1234' && ext[0].url.includes('/models?pageSize'), 'Google : clé enregistrée, validation par la liste des modèles');
  assert(db.prepare('SELECT COUNT(*) n FROM ai_user_keys WHERE userId = ?').get('U2').n === 1 && (await call('GET', 'U2')).json.provider === 'google', 'un seul fournisseur actif : enregistrer remplace');
  assert(aikey.getKey('U2').provider === 'google' && aikey.getKey('U2').key === GKEY, 'clé Google relue par le serveur');

  const spent0 = db.prepare('SELECT COUNT(*) n FROM ai_usage_log').get().n;
  const ant = (model, extra) => ({ method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY }, body: JSON.stringify(Object.assign({ model, max_tokens: 300, temperature: 0, system: [{ type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'stable', cache_control: { type: 'ephemeral' } }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }, { type: 'text', text: 'variable' }] }] }, extra || {})) });
  ext.length = 0;
  const g1 = await ab.fetchAnthropic('test', undefined, ant('claude-sonnet-5-5'), 'U2');
  const gj = await g1.json();
  assert(g1.ok && gj.content[0].text === 'bonjour G' && gj.stop_reason === 'end_turn' && gj.usage.input_tokens === 5 && gj.usage.output_tokens === 3, 'Google : réponse au format Anthropic (texte sans réflexion, usage, stop_reason)');
  const gb = ext[0].body;
  assert(ext[0].key === GKEY && ext[0].url.includes('gemini-3.8-flash:generateContent') && gb.system_instruction.parts[0].text === 'SYS' && gb.contents[0].parts.length === 3 && gb.contents[0].parts[1].inline_data.data === 'AAAA' && gb.generationConfig.maxOutputTokens >= 300, 'Google : requête traduite (système, texte, image, max_tokens, modèle fort)');
  assert(!JSON.stringify(gb).includes('cache_control'), 'Google : cache_control retiré');
  ext.length = 0;
  await ab.fetchAnthropic('test', undefined, ant('claude-haiku-4-5'), 'U2');
  assert(ext[0].url.includes('gemini-3.5-flash-lite:'), 'Google : modèle rapide -> petit modèle');
  await call('PUT', 'U2', { provider: 'openai', key: OAIKEY });
  ext.length = 0;
  const o1 = await ab.fetchAnthropic('test', undefined, ant('claude-haiku-4-5'), 'U2');
  const oj = await o1.json(); const ob = ext[0].body;
  assert(o1.ok && oj.content[0].text === 'bonjour OAI' && oj.stop_reason === 'max_tokens' && oj.usage.input_tokens === 11 && oj.usage.output_tokens === 7, 'OpenAI : réponse au format Anthropic (length -> max_tokens, usage)');
  assert(ext[0].key === OAIKEY && ob.model === 'gpt-6-luna' && ob.messages[0].role === 'system' && ob.messages[0].content === 'SYS' && ob.messages[1].content[1].image_url.url === 'data:image/png;base64,AAAA' && ob.max_completion_tokens >= 300 && !('temperature' in ob), 'OpenAI : requête traduite (système, texte, image, max_completion_tokens, modèle rapide)');
  ext.length = 0;
  await ab.fetchAnthropic('test', undefined, ant('claude-sonnet-5-5'), 'U2');
  assert(ext[0].body.model === 'gpt-6.2-sol', 'OpenAI : modèle fort -> grand modèle');
  ext.length = 0;
  let e1 = null, e2 = null;
  try { await ab.fetchAnthropic('test', undefined, ant('claude-haiku-4-5', { tools: [{ name: 't', input_schema: {} }] }), 'U2'); } catch (e) { e1 = e; }
  try { await ab.fetchAnthropic('test', undefined, { method: 'POST', body: JSON.stringify({ model: 'x', max_tokens: 5, messages: [{ role: 'user', content: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBER' } }] }] }) }, 'U2'); } catch (e) { e2 = e; }
  assert(e1 && e1.aiUnsupported && e2 && e2.aiUnsupported && ext.length === 0, "outils et PDF : erreur propre (repli de l'appelant), rien envoyé");
  assert(db.prepare('SELECT COUNT(*) n FROM ai_usage_log').get().n === spent0 && ab.spentMonth('U2') === spentBefore, 'clé OpenAI/Google : aucun journal ni dépense Noèsis');
  assert((await call('DELETE', 'U2')).json.ok === true, 'retrait de la clé tierce');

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
