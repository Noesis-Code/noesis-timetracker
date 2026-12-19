// Couleurs d'activité orphelines (hors de toute palette, ex. « #674EA7 » ancien violet de profil) : ramenées à la couleur la plus
// proche de la palette actuelle (sombre). Aucune donnée supprimée ; les palettes LEGACY_* restent valides et ne sont jamais réécrites.
// Appelée au démarrage APRÈS les jeux de données de staging (ils peuvent poser une couleur de profil ancienne). Idempotent.
const db = require('../db');
const { isInPalette, nearestPaletteColor } = require('./theme');

function validActivityColor(c) {
  return isInPalette(c, 'dark') || isInPalette(c, 'light') ? c : nearestPaletteColor(c || '#4B75A0', 'dark');
}

function normalizeOrphanActivityColors() {
  const upd = db.prepare('UPDATE activity_members SET color = ? WHERE activityId = ? AND userId = ?');
  let n = 0;
  db.prepare('SELECT activityId, userId, color FROM activity_members').all()
    .filter((m) => !isInPalette(m.color, 'dark') && !isInPalette(m.color, 'light'))
    .forEach((m) => { upd.run(nearestPaletteColor(m.color, 'dark'), m.activityId, m.userId); n += 1; });
  if (n) console.log('[activitycolors] ' + n + ' couleur(s) d\'activité hors palette ramenée(s) à la palette actuelle');
  return n;
}

module.exports = { validActivityColor, normalizeOrphanActivityColors };
