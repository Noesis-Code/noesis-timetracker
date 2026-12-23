// Calendrier externe : adresses chiffrées au repos, migration des anciennes adresses en clair (23 déc. 2026).
// Usage : node test/cal-externe-chiffrement-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-calenc-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
process.env.CONNEXIONS_SECRET = 'cle-de-test-seulement-0123456789-abcdefghij'; // jamais une vraie clé
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const sb = require('../server/lib/secretbox');

// --- Coffre ---
const a = sb.seal('https://calendar.google.com/calendar/ical/secret123/basic.ics', 'ics|u1');
const b = sb.seal('https://calendar.google.com/calendar/ical/secret123/basic.ics', 'ics|u1');
assert(sb.available(), 'coffre disponible avec la clé de test');
{ const k = process.env.CONNEXIONS_SECRET; delete process.env.CONNEXIONS_SECRET; delete process.env.AI_KEY_SECRET; delete process.env.DRIVE_TOKEN_KEY;
  let e0 = null; try { sb.seal('x', 'y'); } catch (e) { e0 = e; }
  assert(!sb.available() && e0 && e0.statusCode === 503, 'serveur hébergé sans clé : rien n\'est enregistré (503)');
  process.env.CONNEXIONS_SECRET = k; }
assert(a !== b, 'deux chiffrements de la même valeur diffèrent (vecteur aléatoire)');
assert(!a.includes('secret123') && !a.includes('google'), 'la valeur chiffrée ne contient pas le texte');
assert(sb.open(a, 'ics|u1') === 'https://calendar.google.com/calendar/ical/secret123/basic.ics', 'aller-retour exact');
let err = null; try { sb.open(a, 'ics|u2'); } catch (e) { err = e; }
assert(err, 'une valeur copiée vers un autre compte ne se déchiffre pas');
const parts = a.split('.'); parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith('AA') ? 'BB' : 'AA');
err = null; try { sb.open(parts.join('.'), 'ics|u1'); } catch (e) { err = e; }
assert(err, 'une valeur altérée est refusée');
assert(sb.blindIndex('x', 'ics|u1') === sb.blindIndex('x', 'ics|u1'), 'index aveugle stable');
assert(sb.blindIndex('x', 'ics|u1') !== sb.blindIndex('x', 'ics|u2'), 'index aveugle lié au compte');
assert(!/^[0-9a-f]{64}$/.test('x') && sb.blindIndex('x', 's').length === 64, 'index aveugle de 64 caractères hexadécimaux');

// --- Migration d'une ancienne base : table en clair avec des lignes, créée AVANT le chargement du module ---
const db = require('../server/db');
db.exec(`CREATE TABLE external_calendar_urls (id INTEGER PRIMARY KEY AUTOINCREMENT, userId TEXT NOT NULL, icsUrl TEXT NOT NULL, createdAt TEXT NOT NULL, UNIQUE (userId, icsUrl))`);
db.prepare("INSERT INTO external_calendar_urls (id, userId, icsUrl, createdAt) VALUES (7, 'u1', 'https://old.example.com/a-secret-1.ics', '2026-01-01'), (9, 'u2', 'https://old.example.com/b-secret-2.ics', '2026-01-02')").run();
const ext = require('../server/lib/externalcalendar');
const cols = db.prepare('PRAGMA table_info(external_calendar_urls)').all().map((c) => c.name);
assert(!cols.includes('icsUrl') && cols.includes('urlEnc') && cols.includes('urlHash'), 'migration : la colonne en clair a disparu');
assert(!db.prepare('SELECT * FROM external_calendar_urls').all().some((r) => JSON.stringify(r).includes('secret')), 'migration : plus aucune adresse lisible en base');
assert(!db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'external_calendar_urls_%'").all().length, 'migration : aucune table temporaire restante');
assert(JSON.stringify(ext.listUrls('u1')) === JSON.stringify([{ id: 7, icsUrl: 'https://old.example.com/a-secret-1.ics' }]), 'migration : adresse et identifiant conservés (u1)');
assert(ext.listUrls('u2')[0].id === 9 && ext.listUrls('u2')[0].icsUrl.endsWith('b-secret-2.ics'), 'migration : adresse conservée (u2)');

// --- Usage courant ---
db.prepare("INSERT OR IGNORE INTO users (id, name, createdAt) VALUES ('u3','u3',datetime('now'))").run();
ext.addUrl('u3', 'https://cal.example.org/private-token-xyz/basic.ics');
ext.addUrl('u3', 'https://cal.example.org/private-token-xyz/basic.ics');
assert(ext.listUrls('u3').length === 1, 'doublon refusé sans erreur');
const raw = db.prepare('SELECT * FROM external_calendar_urls WHERE userId = ?').all('u3');
assert(raw.length === 1 && !JSON.stringify(raw).includes('private-token-xyz') && !JSON.stringify(raw).includes('example.org'), 'en base : ni jeton ni nom de domaine lisibles');
assert(ext.listUrls('u3')[0].icsUrl === 'https://cal.example.org/private-token-xyz/basic.ics', 'lecture : adresse exacte');
ext.removeUrl('u1', ext.listUrls('u3')[0].id);
assert(ext.listUrls('u3').length === 1, 'un autre compte ne peut pas retirer l\'adresse');
for (let i = 0; i < 12; i++) { try { ext.addUrl('u3', 'https://cal.example.org/n' + i + '.ics'); } catch (e) { err = e; } }
assert(ext.listUrls('u3').length === 10 && err && err.statusCode === 400, 'plafond de 10 adresses');
ext.removeUrl('u3', ext.listUrls('u3')[0].id);
assert(ext.listUrls('u3').length === 9, 'retrait réel');
// Une valeur d'un autre compte collée en base ne se lit pas.
const other = db.prepare('SELECT urlEnc FROM external_calendar_urls WHERE userId = ?').get('u1').urlEnc;
db.prepare("UPDATE external_calendar_urls SET urlEnc = ? WHERE userId = 'u2'").run(other);
assert(ext.listUrls('u2')[0].icsUrl === '' && ext.listUrls('u2')[0].unreadable === true, 'valeur copiée d\'un autre compte : illisible, mais retirable');
console.log(failed ? '\n' + failed + ' échec(s).' : '\nTout est vert.');
process.exit(failed ? 1 : 0);
