// Connexion Apple / Google : jetons signés par une paire RSA générée ici, JWKS simulé injecté (jamais de réseau). Usage : node test/oauth-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-oauth-');
const crypto = require('node:crypto');
const express = require('express');
const db = require('../server/db');
const oauth = require('../server/lib/oauth');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
oauth.setJwksFetcherForTests(async () => ({ keys: [jwk] }));
const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(provider, claims, key = privateKey, kid = 'k1') {
  const iss = provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com';
  const aud = provider === 'apple' ? 'app.test.apple' : 'client-test.google';
  const now = Math.floor(Date.now() / 1000);
  const body = b({ iss, aud, iat: now, exp: now + 600, sub: 'sub-1', email: 'zoe@exemple.com', email_verified: true, ...claims });
  const head = b({ alg: 'RS256', kid });
  const sig = crypto.sign('RSA-SHA256', Buffer.from(head + '.' + body), key).toString('base64url');
  return head + '.' + body + '.' + sig;
}

const app = express();
app.set('trust proxy', 1);
let ipN = 0; // chaque appel vient d'une IP différente : la limite de débit (10/min) est testée à part
app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
app.use('/api', require('../server/routes/oauth'));
(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, path, body, cookie) => {
    if (/^\/auth\/(google|apple)$/.test(path) && body) body = { v: 2, ...body }; // protocole du 11 déc. 2026 : preuve d'identification, jamais de session
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.' + Math.floor(++ipN / 200) + '.' + (ipN % 200), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const U = (j) => db.prepare('SELECT * FROM users WHERE id = ?').get(j.id);
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

  delete process.env.APPLE_CLIENT_IDS; delete process.env.GOOGLE_CLIENT_IDS;
  let r = await call('GET', '/auth/config');
  assert(r.json.apple === false && r.json.google === false && r.json.googleClientId === '', 'config : tout false sans variable');
  r = await call('POST', '/auth/google', { idToken: token('google', {}) });
  assert(r.status === 503 && r.json.error === 'non_configure', 'variable absente : 503 non_configure');

  process.env.APPLE_CLIENT_IDS = 'autre.id, app.test.apple';
  process.env.GOOGLE_CLIENT_IDS = 'client-test.google';
  r = await call('GET', '/auth/config');
  assert(r.json.apple && r.json.google && r.json.appleClientId === 'autre.id' && r.json.googleClientId === 'client-test.google', 'config : ids publics');

  r = await call('POST', '/auth/google', { idToken: token('google', { given_name: 'Zoé', family_name: 'Martin' }) });
  assert(r.status === 201 && r.json.isNew === true && U(r.json).name === 'Zoé' && U(r.json).lastName === 'Martin' && r.json.email === 'zoe@exemple.com', 'jeton valide : compte créé avec nom et courriel');
  assert(typeof r.json.proof === 'string' && r.json.proof.length > 10 && r.json.state === 'create' && !r.cookie, 'preuve d\'identification émise, aucun cookie de session (la session suit le mot de passe)');
  const id1 = r.json.id;
  const row = db.prepare('SELECT pin, passwordStrong, termsAcceptedAt FROM users WHERE id = ?').get(id1);
  assert(row.pin === null && row.passwordStrong === 1, 'compte sans mot de passe, utilisable (passwordStrong)');
  db.prepare('INSERT INTO users (id, name, email, pin, color, createdAt) VALUES (?, ?, ?, ?, ?, ?)').run('pw-user', 'Piège', 'victime@exemple.com', 'x', '#9C8CC8', new Date().toISOString());
  db.prepare('UPDATE users SET passwordStrong = 1 WHERE id = ?').run('pw-user');
  let oldCookie = ''; require('../server/lib/session').setSessionCookie({ secure: false }, { append: (k, v) => { oldCookie = v.split(';')[0]; } }, 'pw-user');
  assert(!!(await call('GET', '/profile/pw-user', null, oldCookie)).json.email, 'ancienne session du compte courriel valide avant rattachement');
  const n0 = count();
  r = await call('POST', '/auth/google', { idToken: token('google', { sub: 'sub-v', email: 'victime@exemple.com' }) });
  assert(r.status === 200 && r.json.isNew === false && r.json.id === 'pw-user' && count() === n0 && !!db.prepare('SELECT 1 FROM user_oauth WHERE userId = ? AND provider = ? AND sub = ?').get('pw-user', 'google', 'sub-v'), 'courriel connu + jeton vérifié : connexion, sub mémorisé, aucune création');
  assert(db.prepare('SELECT pin FROM users WHERE id = ?').get('pw-user').pin === null, 'rattachement : ancien mot de passe invalidé');
  assert(!(await call('GET', '/profile/pw-user', null, oldCookie)).json.email, 'rattachement : anciennes sessions révoquées');
  assert(r.json.state === 'choose' && !r.cookie, 'rattachement : aucune session ouverte, le client doit choisir un mot de passe');
  r = await call('POST', '/login-email', { email: 'victime@exemple.com', password: 'x' });
  assert(r.status === 409 && r.json.needsCode === true, 'compte sans mot de passe : /login-email répond comme pour tout courriel (code par courriel exigé)');
  const ep = db.prepare('SELECT sessionEpoch FROM users WHERE id = ?').get('pw-user').sessionEpoch;
  r = await call('POST', '/auth/google', { idToken: token('google', { sub: 'sub-v', email: 'victime@exemple.com' }) });
  assert(r.status === 200 && db.prepare('SELECT sessionEpoch FROM users WHERE id = ?').get('pw-user').sessionEpoch === ep, 'déjà lié : connexion simple, rien révoqué');
  db.prepare('INSERT INTO users (id, name, email, pin, color, createdAt) VALUES (?, ?, ?, ?, ?, ?)').run('pw-user2', 'Piège2', 'victime2@exemple.com', 'x', '#9C8CC8', new Date().toISOString());
  r = await call('POST', '/auth/google', { idToken: token('google', { sub: 'sub-v2', email: 'victime2@exemple.com', email_verified: false }) });
  assert(r.status === 403 && !db.prepare('SELECT 1 FROM user_oauth WHERE userId = ?').get('pw-user2') && db.prepare('SELECT pin FROM users WHERE id = ?').get('pw-user2').pin === 'x', 'jeton non vérifié : 403, rien lié, mot de passe intact');
  r = await call('POST', '/auth/google', { idToken: token('google', { sub: 'sub-inconnu', email: 'inconnu@exemple.com' }) });
  assert(r.status === 201 && r.json.isNew === true && count() === n0 + 2, 'courriel inconnu : création');
  const n = count();
  r = await call('POST', '/auth/google', { idToken: token('google', {}) });
  assert(r.status === 200 && r.json.isNew === false && r.json.id === id1 && count() === n, 'connexion suivante : même compte, aucun doublon');

  r = await call('POST', '/auth/apple', { idToken: token('apple', { sub: 'ap-1', email: 'zoe@exemple.com', email_verified: 'true' }), name: 'Zoé Martin' });
  assert(r.status === 200 && r.json.id === id1 && count() === n, 'Apple, même courriel vérifié : lié au compte existant');
  assert(db.prepare('SELECT COUNT(*) AS n FROM user_oauth WHERE userId = ?').get(id1).n === 2, 'deux liaisons (google, apple)');

  r = await call('POST', '/auth/apple', { idToken: token('apple', { sub: 'ap-2', email: 'lea@privaterelay.appleid.com' }), name: 'Léa Roy' });
  assert(r.status === 201 && U(r.json).name === 'Léa' && U(r.json).lastName === 'Roy', 'Apple : nom passé par le client à la 1re connexion');
  r = await call('POST', '/auth/apple', { idToken: token('apple', { sub: 'ap-3', email: 'lea2@privaterelay.appleid.com' }), name: 'Léa Roy' });
  assert(r.status === 201 && U(r.json).lastName !== 'Roy', 'nom déjà pris : suffixe, pas de refus');

  const bad = async (label, t, status) => { const x = await call('POST', '/auth/google', { idToken: t }); assert(x.status === status, label + ' (' + x.status + ')'); };
  const nb = count();
  await bad('mauvais aud refusé', token('google', { aud: 'quelquun.d.autre', sub: 'x1', email: 'a@b.co' }), 401);
  await bad('jeton expiré refusé', token('google', { exp: Math.floor(Date.now() / 1000) - 3600, sub: 'x2', email: 'a2@b.co' }), 401);
  await bad('mauvais iss refusé', token('google', { iss: 'https://evil.example', sub: 'x3', email: 'a3@b.co' }), 401);
  await bad('courriel non vérifié refusé', token('google', { email_verified: false, sub: 'x4', email: 'a4@b.co' }), 403);
  await bad('mauvaise signature refusée', token('google', { sub: 'x5', email: 'a5@b.co' }, other.privateKey), 401);
  await bad('kid inconnu refusé', token('google', { sub: 'x6', email: 'a6@b.co' }, privateKey, 'zzz'), 401);
  await bad('jeton absurde refusé', 'abc.def', 401);
  await bad('alg none refusé', b({ alg: 'none', kid: 'k1' }) + '.' + b({ iss: 'accounts.google.com', aud: 'client-test.google', sub: 'x7', exp: 9999999999, email: 'a7@b.co', email_verified: true }) + '.', 401);
  assert(count() === nb, 'aucun compte créé par un jeton refusé');
  r = await call('POST', '/auth/google', { idToken: token('google', { iss: 'accounts.google.com', sub: 'g-iss', email: 'iss@b.co' }) });
  assert(r.status === 201, 'iss sans https accepté pour Google');

  // Suppression d'un compte sans mot de passe : revérification par jeton frais, puis suppression.
  const s = await call('POST', '/auth/google', { idToken: token('google', { sub: 'del-1', email: 'del@b.co' }) });
  const idDel = s.json.id;
  let sCookie = ''; require('../server/lib/session').setSessionCookie({ secure: false }, { append: (k, v) => { sCookie = v.split(';')[0]; } }, idDel); // la session s'ouvre après le mot de passe : posée ici directement
  let d = await call('DELETE', '/profile/' + idDel, {}, sCookie);
  assert(d.status === 409 && d.json.needsOAuth === true, 'suppression sans revérification : refusée');
  const ra = await call('POST', '/session/reauth', { password: 'x' }, sCookie);
  assert(ra.status === 409 && ra.json.needsOAuth, '/session/reauth indique de passer par Apple/Google');
  const rb = await call('POST', '/auth/reauth', { provider: 'google', idToken: token('google', { sub: 'g-iss', email: 'iss@b.co' }) }, sCookie);
  assert(rb.status === 401, 'reauth avec le jeton d’un AUTRE compte refusée');
  const rc = await call('POST', '/auth/reauth', { provider: 'google', idToken: token('google', { sub: 'del-1', email: 'del@b.co' }) }, sCookie);
  assert(rc.status === 200, 'reauth avec son propre jeton frais acceptée');
  d = await call('DELETE', '/profile/' + idDel, {}, rc.cookie);
  assert(d.status === 200 && !db.prepare('SELECT 1 FROM users WHERE id = ?').get(idDel) && !db.prepare('SELECT 1 FROM user_oauth WHERE userId = ?').get(idDel), 'compte supprimé, liaison supprimée');

  let last = 0; for (let i = 0; i < 12; i++) last = (await fetch(base + '/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.9.9' }, body: '{"idToken":"x"}' })).status;
  assert(last === 429, 'limite de débit de la connexion appliquée');

  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nOK');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
