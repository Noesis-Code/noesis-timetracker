// Export des données Trade du compte connecté (lot 6b, Loi 25) : la section `trade2` de l'export de compte (server/lib/dataexport.js) + les autres investissements.
// Lecture seule. Jamais le jeton du courtier (seulement « connecté oui/non »), jamais le code d'expert ni son empreinte, jamais un nom de famille.
const db = require('../../db');
const { buildUserExport } = require('../dataexport');
const t = require('./index');

function exportTrade(userId) {
  const full = buildUserExport(userId);
  const section = full && full.trade2;
  if (!section) throw new t.Trade2Error(404, 'Aucune donnée Trade.');
  const others = db.prepare('SELECT id, name, kind, qty, valueCents, source, valueUpdatedAt FROM patrimoine_accounts WHERE userId = ? ORDER BY id').all(userId)
    .filter((a) => t.OTHER_KINDS.includes(a.kind) && a.source !== t.LINE_SOURCE); // la ligne « Trade (courtier) » est déjà dans positions et dans « patrimoine »
  return Object.assign({ format: 'trade2', exportedAt: new Date().toISOString(), devise: 'CAD', montants: 'cents' }, section, { others });
}

module.exports = { exportTrade };
