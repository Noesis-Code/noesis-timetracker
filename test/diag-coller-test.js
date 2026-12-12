// Diagnostic « Coller » : staging seulement (404 ailleurs), borné, limité, point d'entrée déclaré. Usage : node test/diag-coller-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-diag-coller-'); // base propre : le dossier par défaut est partagé avec les tests lancés en parallèle
const fs = require('fs'), path = require('path');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };
const router = require('../server/routes/diag');
function call(method, p, body, headers) {
  const route = router.stack.find((l) => l.route && l.route.path === p && l.route.methods[method]).route;
  return new Promise((resolve) => {
    const req = { body, headers: headers || {}, ip: '1.1.1.1' };
    const res = { code: 200, status(c) { this.code = c; return this; }, json(o) { resolve({ code: this.code, body: o }); } };
    let i = 0;
    const next = () => route.stack[++i].handle(req, res, next);
    route.stack[0].handle(req, res, next);
  });
}
(async () => {
  delete process.env.RAILWAY_ENVIRONMENT_NAME;
  assert((await call('post', '/diag/coller', { a: 1 })).code === 404, 'POST 404 hors staging');
  assert((await call('get', '/diag/coller/ping')).code === 404, 'ping 404 hors staging (le point d\'entrée ne fait rien en production)');
  process.env.RAILWAY_ENVIRONMENT_NAME = 'production';
  assert((await call('post', '/diag/coller', { a: 1 })).code === 404, 'POST 404 en production');
  process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
  assert((await call('get', '/diag/coller/ping')).body.staging === true, 'ping 200 en staging');
  const logs = []; const orig = console.log; console.log = (...a) => logs.push(a.join(' '));
  const r = await call('post', '/diag/coller', { kind: 'champ' });
  console.log = orig;
  assert(r.code === 200 && logs[0].startsWith('[diag-coller] {'), 'accepté sans session, une ligne [diag-coller]');
  assert((await call('post', '/diag/coller', { x: 'y'.repeat(70000) }, { 'content-length': '70100' })).code === 413, 'corps trop grand refusé (413)');
  router._collerReset();
  console.log = () => {};
  let last; for (let i = 0; i < 125; i++) last = await call('post', '/diag/coller', { i });
  console.log = orig;
  assert(last.code === 429, 'débit limité (429)');
  const idx = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert(idx.includes('/js/diag-coller-entree.js'), 'point d\'entrée chargé par index.html');
  assert(fs.existsSync(path.join(__dirname, '..', 'public', 'diag-coller.html')), 'page autonome présente');
  process.exit(failed ? 1 : 0);
})();
