// Nettoyage des comptes dont l'arrivée n'a jamais été terminée (13 déc. 2026, décision d'Émilien) :
// un compte créé pendant l'arrivée (onboardingStep non nul, arrivée démarrée < 24 h après la création)
// et jamais terminé après 7 jours est supprimé. Un ancien compte n'est jamais touché.
const cron = require('node-cron');
const db = require('../db');
const { deleteAccountData } = require('./accountdeletion');

const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

function purgeUnfinished(now = Date.now()) {
  const rows = db.prepare('SELECT * FROM users WHERE onboardingStep IS NOT NULL AND onboardingStartedAt IS NOT NULL').all();
  let n = 0;
  for (const u of rows) {
    const created = Date.parse(u.createdAt), started = Date.parse(u.onboardingStartedAt);
    if (!Number.isFinite(created) || !Number.isFinite(started)) continue;
    if (started - created >= 24 * 3600 * 1000) continue; // pas un compte neuf en arrivée
    if (now - created < MAX_AGE_MS) continue;
    try { deleteAccountData(u); n++; } catch (e) { console.error('[unfinished-accounts] ' + u.id + ' : ' + e.message); }
  }
  if (n) console.log('[unfinished-accounts] comptes inachevés supprimés : ' + n);
  return n;
}

function startUnfinishedAccountsCron() {
  if (process.env.NODE_ENV === 'test') return;
  cron.schedule('15 4 * * *', () => { try { purgeUnfinished(); } catch (e) { console.error('[unfinished-accounts] ' + e.message); } });
}

module.exports = { purgeUnfinished, startUnfinishedAccountsCron };
