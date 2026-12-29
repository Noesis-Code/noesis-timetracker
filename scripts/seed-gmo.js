// Remplit de données FICTIVES un profil de test sur une base LOCALE TEMPORAIRE (même contenu que le profil « GMO Vins Spiritueux » de staging : server/lib/seed-gmo-staging.js).
// Usage : NOESIS_DATA_DIR=$(mktemp -d) node scripts/seed-gmo.js --user-id <id> [--force]
//   --user-id : id d'un profil existant de cette base temporaire (créez-le avec l'app ou scripts/dev-seed.js) ; aucun courriel n'est lu ni écrit.
//   --force   : ignore le drapeau « déjà fait » (base temporaire seulement). Un module où le profil a déjà ses données reste ignoré.
//   --complement : passage « un an de données » (drapeau gmo-demo-v2, server/lib/seed-gmo-an.js) : c'est celui qui tourne sur staging ; sans cette option, l'ancien passage de 3 mois (v1).
// Refuse de tourner hors d'un dossier temporaire (NOESIS_DATA_DIR doit être sous le dossier temporaire du système) : jamais sur la base de staging ou de production.
const os = require('os');
const path = require('path');
const dir = process.env.NOESIS_DATA_DIR ? path.resolve(process.env.NOESIS_DATA_DIR) : '';
const tmpRoots = [os.tmpdir(), '/tmp'].map((x) => path.resolve(x));
if (!dir || !tmpRoots.some((r) => dir.startsWith(r + path.sep))) { console.error('Refusé : NOESIS_DATA_DIR doit être un dossier temporaire (ex. $(mktemp -d)).'); process.exit(2); }
if (process.env.RAILWAY_ENVIRONMENT_NAME === 'production') { console.error('Refusé : environnement de production.'); process.exit(2); }
const i = process.argv.indexOf('--user-id');
const userId = i > 0 ? process.argv[i + 1] : '';
if (!userId) { console.error('Indiquez --user-id <id d\'un profil de cette base temporaire>.'); process.exit(2); }
const db = require('../server/db');
if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId)) { console.error('Profil introuvable dans cette base.'); process.exit(2); }
const force = process.argv.includes('--force');
const r = process.argv.includes('--complement') ? require('../server/lib/seed-gmo-an').seedGmoAn(db, userId, { force }) : require('../server/lib/seed-gmo-staging').seedGmoFor(db, userId, { force });
console.log(JSON.stringify(r, null, 1));
process.exit(r && r.errors && r.errors.length ? 1 : 0);
