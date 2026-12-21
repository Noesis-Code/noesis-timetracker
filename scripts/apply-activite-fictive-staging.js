// Crée l'activité fictive « Noèsis (données fictives) » et ses variables libres dans le profil « Emilien Staging » (staging uniquement, idempotent) : node scripts/apply-activite-fictive-staging.js
require('../server/lib/seed-activite-fictive').appliquer();
