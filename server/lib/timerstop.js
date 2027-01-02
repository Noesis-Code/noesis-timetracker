// Enregistrement de la session d'un chrono à l'arrêt : partagé par POST /api/timer/stop et POST /api/management/chrono/stop (chrono sur une tâche Team).
// Un seul endroit pour les garde-fous (entryguard), la durée, le fuseau et l'écriture de la ligne time_entries.
const db = require('../db');
const { checkEntryTimes } = require('./entryguard');
const { isoDateOf, dayNameOf } = require('./dates');

// Message d'erreur (français) ou null. `manual` : le début a été corrigé à la main (mêmes règles que l'historique).
// Anti-triche : un arrêt simple (aucune heure saisie) garde sa durée réelle, même d'un chrono oublié. Le chrono reste en cours si l'arrêt est refusé.
function checkStop(userId, startTime, stopTime, manual) {
  if (stopTime <= startTime) return "L'heure de fin doit être après l'heure de début.";
  return checkEntryTimes(userId, startTime, stopTime, 0, undefined, { manual: !!manual, overlapToleranceMs: 60 * 1000, noMaxDuration: !manual, noOverlapCheck: !manual });
}

// Écrit UNE ligne time_entries (mgTaskId repris du chrono en cours) puis supprime le chrono. Renvoie { entryId, durationSeconds }.
// isoDate/dayOfWeek sont calculés dans le fuseau du téléphone de la personne (`timezone`), pas dans celui du serveur.
function saveEntry(userId, running, startTime, stopTime, note, categoryKey, timezone) {
  const durationSeconds = Math.max(0, Math.round((stopTime - startTime) / 1000));
  const info = db.prepare(`INSERT INTO time_entries (userId, activityId, note, startTime, endTime, durationSeconds, isoDate, dayOfWeek, goalCategory, mgTaskId)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(userId, running.activityId, note, startTime.toISOString(), stopTime.toISOString(), durationSeconds,
      isoDateOf(startTime, timezone), dayNameOf(startTime, timezone), categoryKey, running.mgTaskId || null);
  db.prepare('DELETE FROM running_timers WHERE userId = ?').run(userId);
  return { entryId: info.lastInsertRowid, durationSeconds };
}

module.exports = { checkStop, saveEntry };
