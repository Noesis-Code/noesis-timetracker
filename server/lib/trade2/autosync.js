// Trade 2, lot 8a : synchronisation automatique QUOTIDIENNE du courtier, OPT-IN (préférence `autoSync` de trade2_prefs, défaut faux).
// Une fois par jour vers 6 h 30 (America/Montreal), pour les comptes qui ont un jeton ET `autoSync` ET le module Trade actif. Même fonction de synchro
// (./sync.js : verrou par compte, journal sans secret, `renewToken` si le jeton est refusé), journal kind 'auto'. Au plus UNE exécution par compte et par jour
// (la date est retenue dans trade2_prefs.autoSyncDate AVANT l'appel : un échec n'est pas relancé le même jour). Limite de débit : seau `auto` séparé,
// le quota des synchros manuelles n'est jamais consommé. Interrupteur global : TRADE2_AUTOSYNC=0. Modèle : server/lib/subscriptioncron.js (node-cron).
// Rien ne démarre au chargement du module : seule startTrade2AutoSync() (appelée par server/index.js) crée la minuterie ; runDaily() est testable (horloge injectable).
const cron = require('node-cron');
const db = require('../../db');
const modules = require('../modules');
const T = require('./index');
require('./experts'); // colonnes autoSync / autoSyncDate
const sync = require('./sync');

const CRON_EXPR = '30 6 * * *';
const disabled = (env = process.env) => env.TRADE2_AUTOSYNC === '0';
const generic = 'Erreur inattendue pendant la synchronisation automatique.';

function eligible() {
  return db.prepare('SELECT p.userId, p.autoSyncDate FROM trade2_prefs p JOIN trade2_broker_tokens k ON k.userId = p.userId WHERE p.autoSync = 1 AND k.needsRenew = 0 ORDER BY p.userId').all();
}

// Jeton ET autoSync toujours présents (revérifié juste avant de réserver et avant tout journal).
const stillEligible = (userId) => !!db.prepare('SELECT 1 FROM trade2_prefs p JOIN trade2_broker_tokens k ON k.userId = p.userId WHERE p.userId = ? AND p.autoSync = 1').get(userId);

// opts : { now (ms ou fonction), syncFn (défaut sync.sync), isEnabled (défaut modules.isEnabled), env }
async function runDaily(opts) {
  const o = opts || {};
  if (disabled(o.env)) return { disabled: true, ran: 0, failed: 0, skipped: 0 };
  const nowMs = typeof o.now === 'function' ? o.now() : (o.now === undefined ? Date.now() : o.now);
  const syncFn = o.syncFn || sync.sync;
  const isEnabled = o.isEnabled || ((id) => { try { return modules.isEnabled(id, 'trade2'); } catch (e) { return false; } });
  const today = T.calc.todayMontreal(new Date(nowMs));
  const out = { disabled: false, ran: 0, failed: 0, skipped: 0 };
  for (const r of eligible()) {
    if (r.autoSyncDate === today || !isEnabled(r.userId) || sync.isRunning(r.userId) || !stillEligible(r.userId) || sync.limited(r.userId, 'auto', nowMs)) { out.skipped++; continue; }
    // Réservation ATOMIQUE du jour (plusieurs instances) : seule l'instance qui change la ligne lance la synchro ; retenu avant l'appel (au plus une exécution par jour).
    if (Number(db.prepare('UPDATE trade2_prefs SET autoSyncDate = ? WHERE userId = ? AND autoSync = 1 AND (autoSyncDate IS NULL OR autoSyncDate <> ?)').run(today, r.userId, today).changes) !== 1) { out.skipped++; continue; }
    try { await syncFn(r.userId, nowMs, { kind: 'auto' }); out.ran++; } catch (e) {
      out.failed++;
      // sync() a déjà journalisé ses échecs de courtier ; les refus en amont (clé absente) sont journalisés ici, sans détail ni secret.
      // Jeton ou préférence disparus entre-temps (suppression globale) : AUCUNE ligne de journal pour ce compte.
      if (stillEligible(r.userId) && !(e && (e.code === 'sync_failed' || e.code === 'renew_token'))) {
        try { sync.log(r.userId, 'ECHEC', 'Échec de synchro automatique : ' + (e instanceof T.Trade2Error ? e.message : generic), 0, 'auto', nowMs); } catch (e2) { /* journal indisponible */ }
      }
    }
  }
  return out;
}

let started = false, task = null;
function startTrade2AutoSync(env = process.env) {
  if (started || disabled(env)) return false;
  started = true;
  task = cron.schedule(CRON_EXPR, () => { runDaily().catch((e) => console.error('[trade2-autosync] balayage échoué :', e.message)); }, { timezone: T.calc.TZ });
  return true;
}
function stopTrade2AutoSync() { if (task) { task.stop(); task = null; } started = false; }

module.exports = { CRON_EXPR, runDaily, startTrade2AutoSync, stopTrade2AutoSync, eligible };
