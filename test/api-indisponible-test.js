// Usage : node test/api-indisponible-test.js — serveur en redéploiement (502/503/504) : message clair + un seul réessai ; les vraies erreurs 4xx restent intactes.
// Extrait le vrai apiNetwork (public/app.js) et l'exécute avec un apiNetworkOnce simulé (502 puis 200, etc.).
const fs = require('fs'), path = require('path'), vm = require('vm');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const wrap = src.match(/  var MSG_UNAVAILABLE = [\s\S]*?\n  function apiNetworkOnce\(/);
assert(!!wrap, 'enveloppe de réessai trouvée dans public/app.js');
assert(/gatewayDown \? MSG_UNAVAILABLE/.test(src), 'réponse JSON de la passerelle (sans champ error) : message « indisponible »');
const body = wrap[0].replace(/\n  function apiNetworkOnce\($/, '');
function mk(script) {
  const calls = [];
  const ctx = vm.createContext({ Promise, setTimeout: (f) => setTimeout(f, 5), navigator: { onLine: true }, Error, calls, script, t: (s) => s });
  vm.runInContext('function apiNetworkOnce(m, u) { calls.push(m + " " + u); const s = script.shift(); return s.ok ? Promise.resolve(s.ok) : Promise.reject(s.err); }\n' + body + '\nthis.apiNetwork = apiNetwork;', ctx);
  return { api: ctx.apiNetwork, calls };
}
const E = (status, extra) => Object.assign(new Error('x'), { status }, extra || {});
(async () => {
  let k = mk([{ err: E(502) }, { ok: { ok: 1 } }]);
  let r = await k.api('POST', '/api/email-verify', {});
  assert(r.ok === 1 && k.calls.length === 2, 'email-verify : 502 puis 200 = un réessai, succès');
  k = mk([{ err: E(502) }, { err: E(502) }, { ok: 1 }]);
  let e = null; await k.api('POST', '/api/email-verify', {}).catch((x) => { e = x; });
  assert(e && k.calls.length === 2, 'email-verify : deux 502 = un seul réessai puis l’erreur');
  k = mk([{ err: E(502) }, { ok: 1 }]); e = null;
  await k.api('POST', '/api/email-code', {}).catch((x) => { e = x; });
  assert(e && k.calls.length === 1, 'email-code : jamais réessayé (pas de double envoi de courriel)');
  k = mk([{ err: E(503) }, { ok: { a: 1 } }]);
  r = await k.api('GET', '/api/history');
  assert(r.a === 1 && k.calls.length === 2, 'GET : 503 puis 200 = réessai');
  k = mk([{ err: E(401, { message: 'Code incorrect ou expiré.' }) }, { ok: 1 }]); e = null;
  await k.api('POST', '/api/email-verify', {}).catch((x) => { e = x; });
  assert(e && e.status === 401 && e.message === 'Code incorrect ou expiré.' && k.calls.length === 1, '401 code incorrect : message intact, aucun réessai');
  k = mk([{ err: E(500) }, { ok: 1 }]); e = null;
  await k.api('GET', '/api/x').catch((x) => { e = x; });
  assert(e && k.calls.length === 1, '500 : pas de réessai (vraie erreur)');
  k = mk([{ err: E(undefined, { offline: true }) }, { ok: 1 }]);
  r = await k.api('POST', '/api/email-verify', {});
  assert(r === 1 && k.calls.length === 2, 'coupure réseau pendant email-verify : un réessai');
  k = mk([{ err: E(undefined, { offline: true }) }, { ok: 1 }]); e = null;
  await k.api('GET', '/api/x').catch((x) => { e = x; });
  assert(e && k.calls.length === 1, 'GET hors ligne : pas d’attente (copie locale)');
  process.exit(failed ? 1 : 0);
})();
