// Nettoyage des comptes inachevés après 7 jours (13 déc. 2026).
process.env.NODE_ENV = 'test';
process.env.NOESIS_DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'inach-'));
const assert = require('assert');
const db = require('../server/db');
const { purgeUnfinished } = require('../server/lib/unfinishedaccounts');
const iso = (ms) => new Date(ms).toISOString();
const now = Date.now();
function add(id, email, createdMs, step, startedMs) {
  db.prepare("INSERT INTO users (id, name, email, createdAt, onboardingStep, onboardingStartedAt) VALUES (?,?,?,?,?,?)")
    .run(id, 'x', email, iso(createdMs), step, startedMs == null ? null : iso(startedMs));
}
add('vieux-inacheve', 'a@exemple.test', now - 8 * 864e5, 'details', now - 8 * 864e5);
add('recent-inacheve', 'b@exemple.test', now - 2 * 864e5, 'details', now - 2 * 864e5);
add('termine', 'c@exemple.test', now - 30 * 864e5, null, now - 30 * 864e5);
add('ancien-compte', 'd@exemple.test', now - 90 * 864e5, 'profil', now - 5 * 864e5);
const n = purgeUnfinished(now);
const has = (id) => !!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id);
assert.strictEqual(n, 1);
assert.ok(!has('vieux-inacheve'), 'inachevé > 7 j supprimé');
assert.ok(has('recent-inacheve'), 'inachevé récent gardé');
assert.ok(has('termine'), 'compte terminé gardé');
assert.ok(has('ancien-compte'), 'ancien compte jamais touché');
console.log('  ok  comptes inachevés : seul le neuf inachevé de plus de 7 jours est supprimé');
