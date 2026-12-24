// Couche commune des connexions (lot 1, fournisseur fictif) : parcours OAuth/PKCE, état à usage unique, jetons chiffrés, renouvellement,
// erreurs lisibles, retrait réel, journal sans secret, export, effacement du compte. Aucun appel réseau.
// Usage : node test/connexions-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-connexions-');
process.env.NODE_ENV = 'test';
process.env.CONNEXIONS_SECRET = 'cle-de-test-seulement-0123456789-abcdefghij'; // jamais une vraie clé
process.env.CONNEXIONS_ALLOWED_USER_IDS = 'u1,u2';
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const db = require('../server/db');
const svc = require('../server/lib/connexions');
const pv = require('../server/lib/connexions/providers');
const K = pv._knobs;
const BASE = 'https://staging.exemple.test';
const consent = { consent: true, consentVersion: 'v1-test' };
for (const id of ['u1', 'u2', 'u3']) db.prepare("INSERT INTO users (id, name, createdAt) VALUES (?, ?, datetime('now'))").run(id, id);
const stateOf = (url) => new URL(url).searchParams.get('state');
const rej = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

(async () => {
  assert(svc.list('u1').length === 1 && svc.list('u1')[0].id === 'fake' && svc.list('u1')[0].connection === null, 'liste : un fournisseur, pas encore connecté');
  assert(svc.allowed('u1') && !svc.allowed('u3'), 'liste d\'accès : u1 oui, u3 non');
  let e = null; try { svc.start('u3', 'fake', consent, BASE); } catch (x) { e = x; }
  assert(e && e.status === 403 && e.code === 'not_allowed', 'compte hors liste : refusé');
  e = null; try { svc.start('u1', 'fake', { consent: false, consentVersion: 'v1' }, BASE); } catch (x) { e = x; }
  assert(e && e.status === 400 && e.code === 'consent_required', 'sans consentement : refusé');
  e = null; try { svc.start('u1', 'fake', { consent: true }, BASE); } catch (x) { e = x; }
  assert(e && e.code === 'consent_required', 'sans version du texte : refusé');
  e = null; try { svc.start('u1', 'inconnu', consent, BASE); } catch (x) { e = x; }
  assert(e && e.status === 404, 'fournisseur inconnu : 404');
  e = null; try { svc.start('u1', 'fake', consent, ''); } catch (x) { e = x; }
  assert(e && e.code === 'no_base_url', 'sans adresse publique : refusé');

  // --- Parcours nominal ---
  const s1 = svc.start('u1', 'fake', consent, BASE);
  const u = new URL(s1.authorizeUrl);
  assert(u.searchParams.get('code_challenge_method') === 'S256' && u.searchParams.get('code_challenge').length >= 43, 'PKCE S256 demandé');
  assert(u.searchParams.get('state').length >= 43 && u.searchParams.get('redirect_uri') === BASE + '/api/connexions/fake/callback', 'state aléatoire et adresse de retour exacte');
  const st = db.prepare('SELECT * FROM connexions_states').all();
  assert(st.length === 1 && !JSON.stringify(st).includes(u.searchParams.get('state')), 'en base : le state n\'est pas lisible (empreinte)');
  assert(!JSON.stringify(st).includes(K.lastChallenge), 'en base : le vérificateur PKCE est chiffré');
  let r = await svc.callback('u1', 'fake', { code: 'ok-code', state: 'faux-state' }, BASE);
  assert(!r.ok && r.code === 'invalid_state', 'state inconnu : refusé');
  const s2 = svc.start('u1', 'fake', consent, BASE);
  r = await svc.callback('u2', 'fake', { code: 'ok-code', state: stateOf(s2.authorizeUrl) }, BASE);
  assert(!r.ok && r.code === 'invalid_state', 'state d\'un autre compte : refusé');
  r = await svc.callback('u1', 'fake', { code: 'ok-code', state: stateOf(s2.authorizeUrl) }, BASE);
  assert(!r.ok && r.code === 'invalid_state', 'ce state a été brûlé par la tentative précédente (usage unique)');
  const s3 = svc.start('u1', 'fake', consent, BASE);
  r = await svc.callback('u1', 'fake', { error: 'access_denied', state: stateOf(s3.authorizeUrl) }, BASE);
  assert(!r.ok && r.code === 'denied' && svc.list('u1')[0].connection === null, 'autorisation refusée par l\'utilisateur : rien d\'enregistré');
  const s4 = svc.start('u1', 'fake', consent, BASE);
  r = await svc.callback('u1', 'fake', { code: 'mauvais', state: stateOf(s4.authorizeUrl) }, BASE);
  assert(!r.ok && r.code === 'needs_reconnect' && svc.list('u1')[0].connection === null, 'code refusé par le fournisseur : rien d\'enregistré');
  const s5 = svc.start('u1', 'fake', consent, BASE);
  db.prepare('UPDATE connexions_states SET expiresAt = ?').run(Date.now() - 1000);
  r = await svc.callback('u1', 'fake', { code: 'ok-code', state: stateOf(s5.authorizeUrl) }, BASE);
  assert(!r.ok && r.code === 'invalid_state', 'state expiré (10 min) : refusé');

  const s6 = svc.start('u1', 'fake', consent, BASE);
  r = await svc.callback('u1', 'fake', { code: 'ok-code', state: stateOf(s6.authorizeUrl) }, BASE);
  assert(r.ok, 'connexion établie');
  const c = svc.list('u1')[0].connection;
  assert(c.status === 'CONNECTED' && c.accountLabel === 'Compte fictif' && c.scopes[0] === 'lecture' && !!c.consentAt, 'état : connecté, nom affiché, portée lecture, consentement daté');
  const rawTok = JSON.stringify(db.prepare('SELECT * FROM connexions_tokens').all()) + JSON.stringify(db.prepare('SELECT * FROM connexions').all());
  assert(!rawTok.includes('AT-1') && !rawTok.includes('RT-1'), 'en base : jetons chiffrés, rien de lisible');
  assert(db.prepare('SELECT consentVersion FROM connexions').get().consentVersion === 'v1-test', 'version du texte de consentement conservée');
  assert(db.prepare('SELECT COUNT(*) AS n FROM connexions_states').get().n === 0, 'aucun state restant');

  // --- Synchro, renouvellement, rotation à usage unique ---
  let sy = await svc.sync('u1', 'fake');
  assert(sy.ok && sy.items === 3, 'synchro : 3 éléments');
  assert(svc.list('u1')[0].connection.lastSyncAt, 'date de dernière synchro');
  db.prepare('UPDATE connexions_tokens SET expiresAt = ?').run(Date.now() + 10 * 1000);
  sy = await svc.sync('u1', 'fake');
  assert(sy.ok && K.used.has('RT-1'), 'jeton presque expiré : renouvelé avant la synchro');
  assert(!JSON.stringify(db.prepare('SELECT * FROM connexions_tokens').all()).includes('RT-2'), 'nouveau jeton de rafraîchissement chiffré en base');
  db.prepare('UPDATE connexions_tokens SET expiresAt = ?').run(Date.now() + 10 * 1000);
  const [a, b] = await Promise.all([svc.sync('u1', 'fake').catch((x) => x), svc.sync('u1', 'fake').catch((x) => x)]);
  assert([a, b].filter((x) => x && x.ok).length === 1 && [a, b].some((x) => x && x.code === 'busy'), 'deux synchros en même temps : une seule passe, l\'autre reçoit « occupé »');
  assert(svc.list('u1')[0].connection.status === 'CONNECTED', 'toujours connecté après le renouvellement unique');

  // --- Erreurs lisibles ---
  K.syncError = 'RATE_LIMITED';
  e = await rej(() => svc.sync('u1', 'fake'));
  assert(e && e.status === 429 && e.code === 'rate_limited' && /Réessayez/.test(e.message) && svc.list('u1')[0].connection.status === 'RATE_LIMITED', 'quota du fournisseur : 429 lisible, état RATE_LIMITED');
  K.syncError = 'PROVIDER_DOWN';
  e = await rej(() => svc.sync('u1', 'fake'));
  assert(e && e.status === 502 && e.code === 'provider_down' && svc.list('u1')[0].connection.status === 'PROVIDER_DOWN', 'panne du fournisseur : 502 lisible, état PROVIDER_DOWN');
  K.syncError = 'TOKEN_REFUSED';
  e = await rej(() => svc.sync('u1', 'fake'));
  assert(e && e.status === 409 && e.code === 'needs_reconnect' && svc.list('u1')[0].connection.status === 'NEEDS_RECONNECT', 'jeton refusé : 409, état NEEDS_RECONNECT');
  K.syncError = null;
  svc._resetLimits();
  db.prepare('UPDATE connexions SET status = ? WHERE userId = ?').run('CONNECTED', 'u1');
  sy = await svc.sync('u1', 'fake');
  assert(sy.ok && svc.list('u1')[0].connection.status === 'CONNECTED' && svc.list('u1')[0].connection.lastError === null, 'retour à la normale : erreur effacée');
  for (let i = 0; i < 5; i++) await svc.sync('u1', 'fake');
  e = await rej(() => svc.sync('u1', 'fake'));
  assert(e && e.status === 429 && e.code === 'rate_limited', 'limite de débit par compte : au plus 6 synchros par 10 minutes');
  svc._resetLimits();

  // Jeton de rafraîchissement déjà consommé : reconnexion demandée, sans aucun détail technique.
  const cur = db.prepare('SELECT id FROM connexions WHERE userId = ?').get('u1').id;
  const sbx = require('../server/lib/secretbox');
  db.prepare('UPDATE connexions_tokens SET expiresAt = ?, refreshEnc = ? WHERE connectionId = ?').run(Date.now() + 5 * 1000, sbx.seal('RT-1', 'conn|u1|fake'), cur); // RT-1 est déjà utilisé
  e = await rej(() => svc.sync('u1', 'fake'));
  assert(e && e.status === 409 && e.code === 'needs_reconnect' && !/RT-|AT-/.test(e.message) && svc.list('u1')[0].connection.status === 'NEEDS_RECONNECT', 'jeton de rafraîchissement refusé : reconnexion demandée');
  db.prepare('UPDATE connexions_tokens SET expiresAt = ?, refreshEnc = NULL WHERE connectionId = ?').run(Date.now() + 5 * 1000, cur);
  e = await rej(() => svc.sync('u1', 'fake'));
  assert(e && e.code === 'needs_reconnect', 'jeton expiré sans jeton de rafraîchissement : reconnexion demandée');
  e = await rej(() => svc.sync('u2', 'fake'));
  assert(e && e.status === 404, 'synchro sans connexion : 404');
  db.prepare('UPDATE connexions_tokens SET expiresAt = ?, refreshEnc = ? WHERE connectionId = ?').run(Date.now() + 300 * 1000, sbx.seal('RT-9', 'conn|u1|fake'), cur);
  db.prepare('UPDATE connexions SET status = ? WHERE id = ?').run('CONNECTED', cur);

  // --- Journal sans secret ---
  const logs = JSON.stringify(db.prepare('SELECT * FROM connexions_log').all());
  assert(logs.length > 100 && !/AT-|RT-|ok-code|fake\.invalid|SECRET|state=/.test(logs), 'journal : aucun jeton, code, adresse ni state');
  assert(svc.recentLog('u1', 'fake', 50).length >= 5 && svc.recentLog('u3', 'fake', 50).length === 0 && svc.recentLog('u2', 'fake', 50).every((l) => l.status === 'ECHEC' && /invalide/.test(l.message)), 'journal par compte : u2 ne voit que sa tentative refusée');

  // --- Isolation et connexion unique ---
  const s7 = svc.start('u2', 'fake', consent, BASE);
  await svc.callback('u2', 'fake', { code: 'ok-code', state: stateOf(s7.authorizeUrl) }, BASE);
  assert(svc.list('u2')[0].connection.status === 'CONNECTED' && svc.list('u1')[0].connection, 'deux comptes connectés indépendamment');
  const s8 = svc.start('u2', 'fake', consent, BASE);
  await svc.callback('u2', 'fake', { code: 'ok-code', state: stateOf(s8.authorizeUrl) }, BASE);
  assert(db.prepare("SELECT COUNT(*) AS n FROM connexions WHERE userId = 'u2' AND provider = 'fake'").get().n === 1, 'une seule connexion active par compte et fournisseur');

  // --- Export (sans jeton) ---
  const { buildUserExport } = require('../server/lib/dataexport');
  const ex = buildUserExport('u1'), exText = JSON.stringify(ex.connexions);
  assert(ex.connexions.connections.length === 1 && ex.connexions.connections[0].consentVersion === 'v1-test' && ex.connexions.log.length >= 5, 'export : connexion, consentement et journal');
  assert(!/AT-|RT-|accessEnc|refreshEnc|stateHash|verifier/.test(exText), 'export : jamais de jeton ni de secret');
  assert(buildUserExport('u3').connexions.connections.length === 0, 'export d\'un compte sans connexion : vide');

  // --- Retrait réel ---
  K.data.set('u1', 3);
  const calls = K.revokeCalls.length;
  const d = await svc.disconnect('u1', 'fake');
  assert(d.ok && d.revoked && d.purged === 3, 'retrait : révoqué chez le fournisseur, 3 éléments de données supprimés');
  assert(K.revokeCalls.length === calls + 1, 'le fournisseur a reçu la révocation');
  assert(svc.list('u1')[0].connection === null && db.prepare("SELECT COUNT(*) AS n FROM connexions_tokens WHERE connectionId = ?").get(cur).n === 0, 'retrait : connexion et jetons supprimés');
  assert(!K.data.has('u1'), 'retrait : données synchronisées supprimées');
  assert(svc.recentLog('u1', 'fake', 5)[0].kind === 'retrait' && svc.recentLog('u1', 'fake', 5)[0].status === 'OK', 'retrait journalisé');
  e = await rej(() => svc.disconnect('u1', 'fake'));
  assert(e && e.status === 404, 'second retrait : 404');
  K.revokeFails = true;
  const d2 = await svc.disconnect('u2', 'fake');
  assert(d2.ok && d2.revoked === false, 'révocation impossible chez le fournisseur : retrait local quand même, signalé');
  assert(/non confirmée/.test(svc.recentLog('u2', 'fake', 1)[0].message) && svc.recentLog('u2', 'fake', 1)[0].status === 'PARTIEL', 'journal : retrait partiel clairement dit');

  // --- Effacement du compte ---
  const s9 = svc.start('u1', 'fake', consent, BASE);
  await svc.callback('u1', 'fake', { code: 'ok-code', state: stateOf(s9.authorizeUrl) }, BASE);
  const s10 = svc.start('u1', 'fake', consent, BASE); // un state en attente
  assert(db.prepare("SELECT COUNT(*) AS n FROM connexions WHERE userId = 'u1'").get().n === 1 && db.prepare("SELECT COUNT(*) AS n FROM connexions_states WHERE userId = 'u1'").get().n === 1, 'avant effacement : connexion et état en attente');
  db.prepare("DELETE FROM users WHERE id = 'u1'").run();
  const left = ['connexions', 'connexions_tokens', 'connexions_states', 'connexions_log'].map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n);
  assert(db.prepare("SELECT COUNT(*) AS n FROM connexions WHERE userId = 'u1'").get().n === 0 && db.prepare("SELECT COUNT(*) AS n FROM connexions_log WHERE userId = 'u1'").get().n === 0 && db.prepare("SELECT COUNT(*) AS n FROM connexions_states WHERE userId = 'u1'").get().n === 0, 'effacement du compte : connexion, état et journal supprimés');
  assert(db.prepare('SELECT COUNT(*) AS n FROM connexions_tokens WHERE connectionId = ?').get(cur).n === 0, 'effacement du compte : jetons supprimés');
  void s10; void left;
  console.log(failed ? '\n' + failed + ' échec(s).' : '\nTout est vert.');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

