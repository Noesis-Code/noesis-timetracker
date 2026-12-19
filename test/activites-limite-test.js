// Limite de 8 activités par compte (19 déc. 2026) : une seule constante partagée, appliquée à la création, à l'import et à l'achat ; une seule colonne pour les activités du Chrono. Usage : node test/activites-limite-test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
assert.strictEqual(require('../public/js/limites.js').MAX_ACTIVITES, 8, 'limite = 8');
assert(rd('server/routes/activities.js').includes('atActivityLimit'), 'création : limite appliquée');
assert(rd('server/routes/import.js').includes('atActivityLimit'), 'import : limite appliquée');
assert(rd('server/routes/offercheckout.js').includes('atActivityLimit'), 'achat : limite appliquée');
assert(!/MAX_ACTIVITES\s*=\s*\d/.test(rd('server/routes/activities.js')), 'aucune seconde constante');
assert(!/activityGrid--2|activityChoiceBtn--full/.test(rd('public/app.js') + rd('public/styles.css')), 'plus de deux colonnes');
assert(rd('public/app.js').includes('Limites.MAX_ACTIVITES'), 'interface : « Ajouter une activité » masqué à la limite');
console.log('activités : limite de 8 OK');
