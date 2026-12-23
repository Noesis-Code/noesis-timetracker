// Lecture sûre d'une adresse https fournie par un utilisateur (calendrier ICS, 23 déc. 2026).
// Le serveur ne va chercher QUE : https, port 443, nom de domaine public. Le nom est résolu au moment de la
// connexion (la même résolution sert à se connecter : pas de « DNS rebinding »), toute adresse privée,
// locale ou réservée est refusée, chaque redirection est revalidée, la réponse est plafonnée.
// Aucune dépendance : modules Node (dns, https, net).
const dns = require('dns');
const https = require('https');
const net = require('net');

const invalid = (m) => Object.assign(new Error(m || 'URL invalide.'), { statusCode: 400 });

function isPrivateV4(ip) {
  const [a, b, c] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
}

// Vrai si l'adresse est locale, privée, réservée, ou n'est pas une adresse IP (refus par défaut).
function isPrivateAddress(addr) {
  const s = String(addr || '').toLowerCase();
  if (net.isIPv4(s)) return isPrivateV4(s);
  if (!net.isIPv6(s)) return true;
  const dotted = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return isPrivateV4(dotted[1]);
  const hex = s.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) { const x = parseInt(hex[1], 16), y = parseInt(hex[2], 16); return isPrivateV4([x >> 8, x & 255, y >> 8, y & 255].join('.')); }
  if (s.startsWith('::')) return true; // :: , ::1 et formes compatibles IPv4
  const first = parseInt(s.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00
    || s.startsWith('64:ff9b:') || s.startsWith('2001:db8');
}

// Normalise et valide l'adresse (webcal accepté, remplacé par https). Lève une erreur 400 lisible.
function validateExternalUrl(raw) {
  const s = String(raw || '').trim().replace(/^webcal:/i, 'https:');
  if (/^http:\/\//i.test(s)) throw invalid('Seules les adresses https sont acceptées.');
  let u;
  try { u = new URL(s); } catch (e) { throw invalid(); }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) throw invalid();
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || net.isIP(host) || !host.includes('.') || host === 'localhost'
    || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host)) throw invalid();
  return u.toString();
}

// Remplaçable par les tests.
const impl = { resolve: (host) => dns.promises.lookup(host, { all: true, verbatim: true }) };

function guardedLookup(hostname, opts, cb) {
  impl.resolve(hostname).then((list) => {
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) return cb(Object.assign(new Error('Adresse refusée.'), { code: 'EBLOCKED' }));
    if (opts && opts.all) return cb(null, list.map((a) => ({ address: a.address, family: a.family })));
    return cb(null, list[0].address, list[0].family);
  }, cb);
}

function fetchOnce(url, o) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'GET', lookup: guardedLookup, timeout: o.timeoutMs, agent: false,
      headers: { 'User-Agent': 'Noesis-Calendrier/1', Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5' },
    }, (res) => {
      const status = res.statusCode;
      if (status >= 300 && status < 400) { res.resume(); return resolve({ status, location: res.headers.location }); }
      let size = 0; const chunks = [];
      res.on('data', (c) => {
        size += c.length;
        if (size > o.maxBytes) return req.destroy(Object.assign(new Error('Réponse trop grande.'), { code: 'ETOOBIG' }));
        chunks.push(c);
      });
      res.on('end', () => resolve({ status, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('Délai dépassé.'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end();
  });
}
impl.once = fetchOnce;

// { ok, status, text } ; lève une erreur si l'adresse est refusée, injoignable ou trop volumineuse.
async function safeGetText(raw, options) {
  const o = Object.assign({ timeoutMs: 8000, maxBytes: 2 * 1024 * 1024, maxRedirects: 3 }, options);
  let url = validateExternalUrl(raw);
  for (let hop = 0; hop <= o.maxRedirects; hop++) {
    const r = await impl.once(url, o);
    if (r.status >= 300 && r.status < 400) {
      if (!r.location) return { ok: false, status: r.status, text: '' };
      url = validateExternalUrl(new URL(r.location, url).toString());
      continue;
    }
    return { ok: r.status >= 200 && r.status < 300, status: r.status, text: r.text || '' };
  }
  return { ok: false, status: 310, text: '' };
}

module.exports = { isPrivateAddress, validateExternalUrl, safeGetText, _impl: impl };
