// Trade 2, lot 8a : suppression GLOBALE (irréversible) des données Trade du compte connecté, demandée par l'utilisateur lui-même.
// Efface en UNE transaction : jeton chiffré, journal de synchro, positions (achats en cascade), prix, instantanés, dividendes, frais, hypothèses de projection, cibles de répartition, alertes, préférences (dont autoSync), réglages d'expert
// (ses abonnés sont retirés), abonnements de ce compte aux experts, et la ligne « Trade (courtier) » de Patrimoine (source trade2).
// NE touche PAS aux autres lignes de Patrimoine (les « autres investissements » saisis restent) ni au compte. Idempotent : un second appel renvoie des compteurs à 0.
// Rien de personnel n'est journalisé. Taux de change (trade2_fx) : table partagée, jamais touchée.
const db = require('../../db');
const T = require('./index');
require('./experts');
require('./plan');
require('./alerts');
const sync = require('./sync');

const CONFIRM_WORD = 'SUPPRIMER';
const count = (sql, ...a) => Number(db.prepare(sql).get(...a).n);

function counts(userId) {
  const c = {
    positions: count('SELECT COUNT(*) n FROM trade2_positions WHERE userId = ?', userId),
    purchases: count('SELECT COUNT(*) n FROM trade2_purchases u JOIN trade2_positions p ON p.id = u.positionId WHERE p.userId = ?', userId),
    prices: count('SELECT COUNT(*) n FROM trade2_prices WHERE userId = ?', userId),
    snapshots: count('SELECT COUNT(*) n FROM trade2_snapshots WHERE userId = ?', userId),
    dividends: count('SELECT COUNT(*) n FROM trade2_dividends WHERE userId = ?', userId),
    fees: count('SELECT COUNT(*) n FROM trade2_fees WHERE userId = ?', userId),
    syncLog: count('SELECT COUNT(*) n FROM trade2_sync_log WHERE userId = ?', userId),
    brokerToken: count('SELECT COUNT(*) n FROM trade2_broker_tokens WHERE userId = ?', userId),
    projection: count('SELECT COUNT(*) n FROM trade2_projection WHERE userId = ?', userId),
    targets: count('SELECT COUNT(*) n FROM trade2_targets WHERE userId = ?', userId),
    alerts: count('SELECT COUNT(*) n FROM trade2_alerts WHERE userId = ?', userId),
    preferences: count('SELECT COUNT(*) n FROM trade2_prefs WHERE userId = ?', userId),
    expertSettings: count('SELECT COUNT(*) n FROM trade2_experts WHERE userId = ?', userId),
    expertFollowers: count('SELECT COUNT(*) n FROM trade2_follows WHERE expertId = ?', userId),
    followedExperts: count('SELECT COUNT(*) n FROM trade2_follows WHERE followerId = ?', userId),
    patrimoineLine: count('SELECT COUNT(*) n FROM patrimoine_accounts WHERE userId = ? AND source = ?', userId, T.LINE_SOURCE),
  };
  c.total = Object.values(c).reduce((t, v) => t + v, 0);
  return c;
}
const KEPT = 'Votre compte et vos autres lignes de Patrimoine (dont vos autres investissements saisis) sont conservés.';

function summary(userId) { return Object.assign(counts(userId), { kept: KEPT }); }

function deleteAll(userId) {
  if (sync.isRunning(userId)) throw new T.Trade2Error(409, 'Une synchronisation est en cours : réessayez dans un instant.');
  let deleted;
  db.exec('BEGIN');
  try {
    deleted = counts(userId);
    db.prepare('DELETE FROM trade2_broker_tokens WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_oauth_states WHERE userId = ?').run(userId); // départs de connexion Questrade par bouton en attente
    db.prepare('DELETE FROM trade2_sync_log WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_prices WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_snapshots WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_dividends WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_fees WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_purchases WHERE positionId IN (SELECT id FROM trade2_positions WHERE userId = ?)').run(userId);
    db.prepare('DELETE FROM trade2_positions WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_follows WHERE expertId = ? OR followerId = ?').run(userId, userId);
    db.prepare('DELETE FROM trade2_experts WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_projection WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_targets WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_alerts WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM trade2_prefs WHERE userId = ?').run(userId);
    db.prepare('DELETE FROM patrimoine_accounts WHERE userId = ? AND source = ?').run(userId, T.LINE_SOURCE);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
  sync.forget(userId); // session d'accès du courtier (mémoire) vidée
  return { ok: true, deleted, kept: KEPT };
}

module.exports = { CONFIRM_WORD, summary, deleteAll };
