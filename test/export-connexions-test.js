// Export Loi 25 : calendrier externe et connexion Apple/Google (23 déc. 2026). Jamais l'adresse secrète ni l'identifiant du fournisseur.
// Usage : node test/export-connexions-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-expconn-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
process.env.CONNEXIONS_SECRET = 'cle-de-test-seulement-0123456789-abcdefghij'; // jamais une vraie clé
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const db = require('../server/db');
const ext = require('../server/lib/externalcalendar');
const { buildUserExport } = require('../server/lib/dataexport');
for (const id of ['ua', 'ub']) db.prepare("INSERT INTO users (id, name, createdAt) VALUES (?, ?, datetime('now'))").run(id, id);

ext.addUrl('ua', 'https://calendar.example.com/ical/TOKEN-SECRET-A/basic.ics');
ext.addUrl('ub', 'https://autre.example.net/ical/TOKEN-SECRET-B/basic.ics');
ext.addUserEvent('ua', { title: 'Rendez-vous dentiste', day: '2026-12-28', from: '09:00', to: '10:00' });
ext.addUserEvent('ub', { title: 'Événement privé de B', day: '2026-12-28', from: '11:00', to: '12:00' });
db.prepare("INSERT INTO user_oauth (provider, sub, userId, createdAt) VALUES ('google', 'SUB-GOOGLE-12345', 'ua', '2026-12-01T10:00:00.000Z')").run();
db.prepare("INSERT INTO user_oauth (provider, sub, userId, createdAt) VALUES ('apple', 'SUB-APPLE-B', 'ub', '2026-12-02T10:00:00.000Z')").run();
db.prepare("INSERT INTO external_calendar_settings (userId, workDayMinutes) VALUES ('ua', 360)").run();

const out = buildUserExport('ua');
const text = JSON.stringify(out);
const ec = out.externalCalendar || {};
assert(Array.isArray(ec.subscriptions) && ec.subscriptions.length === 1 && ec.subscriptions[0].host === 'calendar.example.com', 'abonnement exporté : nom de domaine seulement');
assert(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(ec.subscriptions[0].createdAt), 'abonnement : date ISO');
assert(!text.includes('TOKEN-SECRET-A') && !text.includes('/ical/'), "l'adresse secrète n'apparaît nulle part dans l'export");
assert(ec.events.length === 1 && ec.events[0].title === 'Rendez-vous dentiste' && ec.events[0].from === '09:00', 'événement créé dans l\'app exporté');
assert(!text.includes('Événement privé de B') && !text.includes('autre.example.net') && !text.includes('TOKEN-SECRET-B'), 'rien du compte B dans l\'export de A');
assert(ec.settings && ec.settings.workDayMinutes === 360 && !('userId' in ec.settings), 'réglages exportés sans identifiant');
assert(JSON.stringify(out.oauthLinks) === JSON.stringify([{ provider: 'google', createdAt: '2026-12-01T10:00:00.000Z' }]), 'connexion Apple/Google : fournisseur et date');
assert(!text.includes('SUB-GOOGLE-12345') && !text.includes('SUB-APPLE-B'), "l'identifiant du fournisseur n'est jamais exporté");
const outB = buildUserExport('ub');
assert(outB.externalCalendar.subscriptions[0].host === 'autre.example.net' && !JSON.stringify(outB).includes('calendar.example.com'), 'export de B : ses propres données seulement');
const empty = (db.prepare("INSERT INTO users (id, name, createdAt) VALUES ('uc','uc',datetime('now'))").run(), buildUserExport('uc'));
assert(empty.externalCalendar.subscriptions.length === 0 && empty.externalCalendar.events.length === 0 && empty.externalCalendar.settings === null && empty.oauthLinks.length === 0, 'compte sans calendrier ni connexion : listes vides');
console.log(failed ? '\n' + failed + ' échec(s).' : '\nTout est vert.');
process.exit(failed ? 1 : 0);
