// Se connecter sur un 2e appareil (code + mot de passe) ne doit JAMAIS déconnecter le 1er (demande d'Émilien, 17 déc. 2026).
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-2app-');
process.env.NODE_ENV = 'test';
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-2app-mail-');
const fs = require('fs'), path = require('path');
const express = require('express');
const app = express(); app.set('trust proxy', 1); let ipN = 0; app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
let failed = 0; function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
const NEW = 'Xk9-fenetre-clair-42';
(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (m, p, body, cookie) => {
    const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.8.0.' + (++ipN), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const lastCode = (to) => { const f = fs.readdirSync(process.env.NOESIS_MAIL_DIR).sort().map((n) => JSON.parse(fs.readFileSync(path.join(process.env.NOESIS_MAIL_DIR, n), 'utf8'))).filter((m) => m.to === to || (m.to && m.to.includes && m.to.includes(to))); const t = JSON.stringify(f[f.length - 1] || {}); const m = t.match(/\b(\d{6})\b/); return m && m[1]; };
  const email = 'a@test.local';
  async function proof() { await call('POST', '/email-code', { email }); return call('POST', '/email-verify', { email, code: lastCode(email), lang: 'fr', v: 2 }); }
  let r = await proof(); console.log('verify1', r.json.state);
  const id = r.json.id;
  r = await call('POST', '/profile/' + id + '/set-pin', { pin: NEW, termsAccepted: true, proof: r.json.proof });
  const A = r.cookie; console.log('A posé', !!A, r.status);
  require('../server/db').prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(id); console.log('A me', (await call('GET', '/session/me', null, A)).json.userId === id);
  // 2e appareil : code + mot de passe
  r = await proof(); console.log('verify2', r.json.state);
  r = await call('POST', '/session/login-password', { proof: r.json.proof, password: NEW });
  const B = r.cookie; console.log('B posé', !!B, r.status);
  console.log('B me', (await call('GET', '/session/me', null, B)).json.userId === id);
  assert((await call('GET', '/session/me', null, A)).json.userId === id, 'le 1er appareil reste connecté après la connexion du 2e');
  assert(!!B && (await call('GET', '/session/me', null, B)).json.userId === id, 'le 2e appareil est connecté');
  srv.close(); console.log(failed ? 'Des tests ont échoué.' : 'Tout passe.'); process.exit(failed ? 1 : 0);
})();
