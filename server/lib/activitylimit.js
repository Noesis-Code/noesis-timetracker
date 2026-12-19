// Limite d'activités par compte (19 déc. 2026, Émilien) : la constante vient de public/js/limites.js (partagée avec l'interface).
// Jamais de suppression : un compte au-dessus de la limite garde tout, il ne peut seulement plus en créer.
const db = require('../db');
const { MAX_ACTIVITES } = require('../../public/js/limites.js');

function countActivities(userId) {
  return db.prepare('SELECT COUNT(*) AS n FROM activities a JOIN activity_members m ON m.activityId = a.id WHERE m.userId = ? AND a.deletedAt IS NULL').get(userId).n;
}
function atActivityLimit(userId) { return countActivities(userId) >= MAX_ACTIVITES; }
function limitMessage() { return 'Maximum ' + MAX_ACTIVITES + ' activités : retire-en une d\'abord.'; }

module.exports = { MAX_ACTIVITES, countActivities, atActivityLimit, limitMessage };
