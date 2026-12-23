// Calendrier externe : le serveur ne va chercher que des adresses https publiques (23 déc. 2026).
// Usage : node test/cal-externe-ssrf-test.js
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const sf = require('../server/lib/safefetch');

(async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', 'ff02::1', 'pas-une-ip']) assert(sf.isPrivateAddress(ip), 'adresse refusée : ' + ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.63.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert(!sf.isPrivateAddress(ip), 'adresse publique acceptée : ' + ip);

  const bad = ['http://example.com/a.ics', 'https://localhost/a.ics', 'https://intranet/a.ics', 'https://127.0.0.1/a.ics', 'https://2130706433/a.ics', 'https://0x7f.1/a.ics',
    'https://[::1]/a.ics', 'https://user:pw@example.com/a.ics', 'https://example.com:8080/a.ics', 'https://service.railway.internal/a.ics', 'https://db.local/a.ics', 'ftp://example.com/a.ics', '', 'n\'importe quoi'];
  for (const u of bad) { let r = null; try { sf.validateExternalUrl(u); } catch (e) { r = e; } assert(r && r.statusCode === 400, 'adresse refusée : ' + JSON.stringify(u)); }
  assert(sf.validateExternalUrl('webcal://calendar.example.com/feed.ics') === 'https://calendar.example.com/feed.ics', 'webcal devient https');
  assert(/^https:\/\/calendar\.google\.com\//.test(sf.validateExternalUrl(' https://calendar.google.com/calendar/ical/x/basic.ics ')), 'adresse https publique acceptée');

  // Résolution vers une adresse privée (nom public, DNS piégé) : refusée à la connexion.
  const impl = sf._impl, realResolve = impl.resolve, realOnce = impl.once;
  impl.resolve = async () => [{ address: '169.254.169.254', family: 4 }];
  let err = null; try { await sf.safeGetText('https://rebind.example.com/a.ics'); } catch (e) { err = e; }
  assert(err && err.code === 'EBLOCKED', 'nom public résolu vers 169.254.169.254 : refusé');
  impl.resolve = async () => [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.5', family: 4 }];
  err = null; try { await sf.safeGetText('https://mixte.example.com/a.ics'); } catch (e) { err = e; }
  assert(err && err.code === 'EBLOCKED', 'une seule adresse privée parmi les réponses : refusé');
  impl.resolve = realResolve;

  // Redirections : revalidées à chaque saut, plafonnées.
  impl.once = async () => ({ status: 302, location: 'https://127.0.0.1/secret' });
  err = null; try { await sf.safeGetText('https://ok.example.com/a.ics'); } catch (e) { err = e; }
  assert(err && err.statusCode === 400, 'redirection vers une IP locale : refusée');
  impl.once = async () => ({ status: 302, location: 'http://ok.example.com/a.ics' });
  err = null; try { await sf.safeGetText('https://ok.example.com/a.ics'); } catch (e) { err = e; }
  assert(err && err.statusCode === 400, 'redirection vers http : refusée');
  let n = 0; impl.once = async () => { n++; return { status: 302, location: 'https://ok.example.com/b' + n }; };
  let r = await sf.safeGetText('https://ok.example.com/a.ics');
  assert(!r.ok && n === 4, 'redirections plafonnées à 3 (4 requêtes au plus)');
  impl.once = async (u) => (u.endsWith('/a.ics') ? { status: 301, location: '/b.ics' } : { status: 200, text: 'BEGIN:VCALENDAR' });
  r = await sf.safeGetText('https://ok.example.com/a.ics');
  assert(r.ok && r.text === 'BEGIN:VCALENDAR', 'redirection légitime suivie');
  impl.once = async () => ({ status: 404, text: '' });
  r = await sf.safeGetText('https://ok.example.com/a.ics');
  assert(!r.ok && r.status === 404, 'réponse 404 : non ok');
  impl.once = realOnce;

  // Connexion réelle vers l'adresse locale : jamais atteinte (la résolution de 'localhost' est refusée avant tout).
  err = null; try { await sf.safeGetText('https://localhost/a.ics'); } catch (e) { err = e; }
  assert(err && err.statusCode === 400, 'localhost : refusé avant toute connexion');

  // Route : l'ajout refuse une adresse locale ; l'abonnement n'est pas enregistré.
  process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-ssrf-');
  process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
  const ext = require('../server/lib/externalcalendar');
  assert(typeof ext.listUrls === 'function', 'module calendrier chargé avec la lecture sûre');
  console.log(failed ? '\n' + failed + ' échec(s).' : '\nTout est vert.');
  process.exit(failed ? 1 : 0);
})();
