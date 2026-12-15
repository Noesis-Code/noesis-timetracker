// Ouverture de l'app : le témoin de session est persistant (Max-Age), renouvelé par GET /session/me, jamais posé sans session.
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-ouverture-');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const db = require('../server/db');
const session = require('../server/lib/session');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
db.prepare("INSERT INTO users (id, name, lastName, email, createdAt, passwordStrong) VALUES ('u-1', 'Zoe', 'Test', 'zoe@exemple.com', datetime('now'), 1)").run();
const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use(session.middleware);
app.get('/api/login', (req, res) => { session.setSessionCookie(req, res, 'u-1', { passkeyGrant: true }); res.json({ ok: true }); });
app.use('/api', require('../server/routes/session'));
(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const get = async (p, cookie) => { const r = await fetch(base + p, { headers: { 'X-Forwarded-Proto': 'https', ...(cookie ? { Cookie: cookie } : {}) } }); return { json: await r.json(), set: r.headers.getSetCookie() }; };
  let r = await get('/login');
  const raw = r.set[0] || '';
  assert(/Max-Age=15552000/.test(raw) && /HttpOnly/.test(raw) && /Secure/.test(raw) && /SameSite=Lax/.test(raw), 'témoin de connexion : persistant (180 jours), HttpOnly, Secure, SameSite');
  const cookie = raw.split(';')[0];
  r = await get('/session/me', cookie);
  assert(r.json.userId === 'u-1' && /Max-Age=15552000/.test(r.set[0] || ''), 'ouverture avec session : témoin renouvelé (Max-Age 180 jours)');
  const again = (r.set[0] || '').split(';')[0];
  const payload = (c) => JSON.parse(Buffer.from(decodeURIComponent(c.split('=')[1]).split('.')[0], 'base64url').toString());
  assert(payload(again).pk === payload(cookie).pk && payload(again).userId === 'u-1', 'le renouvellement garde l\'autorisation Face ID d\'origine, sans l\'allonger');
  r = await get('/session/me');
  assert(r.json.userId === null && r.set.length === 0, 'ouverture sans session : aucun témoin posé');
  r = await get('/session/me', 'noesis_session=falsifie.abc');
  assert(r.json.userId === null && r.set.length === 0, 'témoin falsifié : aucun renouvellement');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const lost = appJs.slice(appJs.indexOf('function handleSessionLost()'), appJs.indexOf('Fuseau horaire IANA'));
  const iOpen = lost.indexOf('window.bsCodeOpen(profile.email)');
  assert(iOpen > 0 && iOpen < lost.lastIndexOf('location.reload()'), 'session perdue au démarrage : la feuille souvre sans rechargement (un seul code)');
  srv.close();
  if (failed) { console.log(failed + ' échec(s)'); process.exit(1); }
  console.log('Session à l\'ouverture : OK');
})();
