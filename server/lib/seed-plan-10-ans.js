// Plan sur 10 ans (2027-2036) du pôle TiMeTracker, entré dans le profil « Emilien Staging » pour juger la vue « Arbre dans le temps » avec des données réalistes.
// STAGING UNIQUEMENT (shouldSeed : RAILWAY_ENVIRONMENT_NAME défini et différent de « production »), idempotent (clé plan10 dans metaJson). Appelé au démarrage (server/index.js) et par scripts/apply-plan-10-ans-staging.js.
// Données : server/lib/plan-10-ans.json (titres courts du plan). Bénéfice en $ par semaine (objectif_valeurs) : 800 / 2 400 / 4 800 sur les objectifs de pôle 2027 / 2028 / 2029 ; rien de plus (aucune charge fixe inventée).
const path = require('path');
const db = require('../db');
function appliquer() {
const { shouldSeed } = require('./seed-staging');
if (!shouldSeed()) { console.log('Hors staging : rien à faire.'); return null; }

const goals = require('./goals');
const objectifs = require('./objectifs');
const valeurs = require('./objectifs-valeurs');
const plan = require(path.join(__dirname, 'plan-10-ans.json'));
const BENEFICE = { 2027: 800, 2028: 2400, 2029: 4800 };
const ACTIVITE = 'Noèsis (plan 10 ans)', POLE = 'TiMeTracker';

const u = db.prepare('SELECT id FROM users WHERE name = ? AND lastName = ?').get('Emilien', 'Staging');
if (!u) { console.log('Profil Emilien Staging introuvable : rien à faire.'); return null; }
const now = new Date().toISOString();
let act = db.prepare('SELECT a.id FROM activities a JOIN activity_members m ON m.activityId = a.id WHERE m.userId = ? AND a.name = ? AND a.active = 1').get(u.id, ACTIVITE);
if (!act) {
  const color = db.prepare('SELECT color FROM activity_members WHERE userId = ? LIMIT 1').get(u.id);
  const aid = Number(db.prepare('INSERT INTO activities (name, requiresNote, active, ownerId, createdAt) VALUES (?, 0, 1, ?, ?)').run(ACTIVITE, u.id, now).lastInsertRowid);
  db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(aid, u.id, color ? color.color : '#9C8CC8', now);
  act = { id: aid };
}
if (!goals.categoriesForActivity(act.id).some((c) => c.label === POLE)) goals.addCategory(act.id, POLE);
const pole = goals.categoriesForActivity(act.id).find((c) => c.label === POLE);
[...new Set(plan.filter((o) => o.niveau === 'secteur').map((o) => o.secteur))].forEach((s) => {
  if (!goals.secteursForPole(act.id, pole.key).some((c) => c.label === s)) goals.addCategory(act.id, s, pole.key);
});
const sect = (l) => goals.secteursForPole(act.id, pole.key).find((c) => c.label === l).key;

const have = new Set(db.prepare("SELECT title FROM user_objectives WHERE userId = ? AND activityId = ? AND metaJson LIKE '%\"plan10\":true%'").all(u.id, act.id).map((r) => r.title));
const today = new Date().toISOString().slice(0, 10);
const existing = {};
db.prepare("SELECT id, metaJson FROM user_objectives WHERE userId = ? AND activityId = ? AND metaJson LIKE '%\"plan10\"%'").all(u.id, act.id).forEach((r) => { try { const k = JSON.parse(r.metaJson).plan10; if (typeof k === 'string') existing[k] = r.id; } catch (e) { /* ignoré */ } });
let n = 0, v = 0;
plan.forEach((o) => {
  const key = o.niveau + '|' + (o.secteur || '') + '|' + o.annee + '|' + o.titre;
  let id;
  if (existing[key]) id = existing[key];
  else {
    const start = o.fin < today ? o.fin : (o.annee === 2027 ? today : o.annee + '-01-01');
    const months = Math.max(1, Math.round((Date.parse(o.fin) - Date.parse(start)) / 2629800000));
    const body = { title: o.titre, activityId: act.id, level: o.niveau === 'pole' ? 'pole' : 'secteur', poleKey: pole.key, startDate: start, endDate: o.fin, unit: 'mois', amount: months, periodWeeks: 'mois', weekly: false, description: 'Plan sur 10 ans', noBridge: true };
    if (o.niveau === 'secteur') body.categoryKey = sect(o.secteur);
    const r = objectifs.creer(u.id, body);
    id = r.id;
    const m = JSON.parse(db.prepare('SELECT metaJson FROM user_objectives WHERE id = ?').get(id).metaJson || '{}');
    m.plan10 = key; m.dateFixe = true;
    db.prepare('UPDATE user_objectives SET metaJson = ? WHERE id = ?').run(JSON.stringify(m), id);
    n += 1;
  }
  if (o.niveau === 'pole' && BENEFICE[o.annee] != null) { valeurs.definir(u.id, id, 'benefice', BENEFICE[o.annee]); v += 1; }
});
const msg = 'Plan sur 10 ans : ' + n + ' objectifs créés (activité « ' + ACTIVITE + ' », pôle ' + POLE + '), ' + v + ' valeurs Bénéfice.';
console.log(msg);
return { created: n, valeurs: v };
}
module.exports = { appliquer };
