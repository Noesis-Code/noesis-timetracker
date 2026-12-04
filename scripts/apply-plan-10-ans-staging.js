// Applique le plan sur 10 ans au profil « Emilien Staging » (staging uniquement, idempotent) : node scripts/apply-plan-10-ans-staging.js
require('../server/lib/seed-plan-10-ans').appliquer();
