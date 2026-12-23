// PRISE DE RENDEZ-VOUS, phase 1 (5 déc. 2026, décision d'Émilien). Note : docs/fonctionnalites/rendez-vous.md.
// - Les réglages vivent dans les réglages d'une activité, d'un pôle ou d'un secteur (option « Avancé »), jamais dans les objectifs. Héritage comme « responsable » : un secteur reprend ceux de son pôle,
//   un pôle ceux de l'activité, sauf s'il a les siens. Une ligne propre « désactivée » arrête l'héritage.
// - Les disponibilités sont OFFERTES aux clients : ce n'est pas un horaire de tâches (règle verrouillée : une liste de tâches, jamais un horaire à créneaux fixes).
// - Une personne sans compte réserve par un lien non devinable (jeton). Le rendez-vous est un ÉVÉNEMENT du calendrier du propriétaire des réglages (9 déc. 2026, Gaspard) ; jamais un objectif.
//   Tâches facultatives (réglage autoTasks) : de 1 à 5 tâches de préparation, NON liées à la réservation. Les anciennes réservations (itemId non nul) gardent leur tâche liée.
// - Hors périmètre (attend un juriste ou la phase 2) : prix, paiement, commission, création de compte client, bouton sur le profil d'un expert, courriel de confirmation (aucune infrastructure
//   d'envoi vers un tiers n'est branchée ici : la confirmation s'affiche sur la page).
// Fuseau : celui de la personne qui règle (en-tête du client), America/Toronto par défaut. Semaine : lundi = 1 … dimanche = 7.
const crypto = require('crypto');
const db = require('../db');

db.exec(`CREATE TABLE IF NOT EXISTS rdv_settings (
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  categoryKey TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  durations TEXT NOT NULL,
  buffer INTEGER NOT NULL DEFAULT 0,
  avail TEXT NOT NULL,
  tz TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (activityId, categoryKey)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS rdv_links (
  token TEXT PRIMARY KEY,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  categoryKey TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  UNIQUE (activityId, categoryKey)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS rdv_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ownerUserId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  categoryKey TEXT NOT NULL,
  itemId INTEGER,
  startMs INTEGER NOT NULL,
  endMs INTEGER NOT NULL,
  bufferMin INTEGER NOT NULL DEFAULT 0,
  durationMin INTEGER NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  consentAt TEXT NOT NULL,
  consentVersion TEXT NOT NULL,
  createdAt TEXT NOT NULL
)`);
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_rdv_bookings_slot ON rdv_bookings(ownerUserId, startMs)');
// Lot 3 (7 déc. 2026) : message type du courriel (réglages) et état du courriel envoyé au client (ok | failed | NULL = pas encore tenté).
(function () {
  const has = (t, c) => db.prepare('PRAGMA table_info(' + t + ')').all().some((x) => x.name === c);
  if (!has('rdv_settings', 'message')) db.exec("ALTER TABLE rdv_settings ADD COLUMN message TEXT NOT NULL DEFAULT ''");
  if (!has('rdv_bookings', 'mailStatus')) db.exec('ALTER TABLE rdv_bookings ADD COLUMN mailStatus TEXT');
  if (!has('rdv_settings', 'slots')) db.exec("ALTER TABLE rdv_settings ADD COLUMN slots TEXT NOT NULL DEFAULT '{}'"); // créneaux ajoutés (true) ou retirés (false) pour un jour précis : { 'AAAA-MM-JJ': { 'HH:MM': bool } }
  if (!has('rdv_settings', 'platforms')) db.exec("ALTER TABLE rdv_settings ADD COLUMN platforms TEXT NOT NULL DEFAULT '[]'"); // plateformes de rendez-vous : [{ id, name, url }], un lien de réservation par plateforme
  if (!has('rdv_bookings', 'platformName')) { db.exec("ALTER TABLE rdv_bookings ADD COLUMN platformName TEXT NOT NULL DEFAULT ''"); db.exec("ALTER TABLE rdv_bookings ADD COLUMN platformUrl TEXT NOT NULL DEFAULT ''"); }
  if (!has('rdv_settings', 'autoTasks')) { db.exec('ALTER TABLE rdv_settings ADD COLUMN autoTasks INTEGER NOT NULL DEFAULT 0'); db.exec("ALTER TABLE rdv_settings ADD COLUMN tasks TEXT NOT NULL DEFAULT '[]'"); } // tâches créées à la réservation (facultatif) : [{ title, minutes, when }]
  if (!has('rdv_bookings', 'affSet')) { // rattachement modifié par le propriétaire (affSet = 1 ; affAct NULL = « aucun » explicite) ; taskIds = tâches de préparation non liées (purge du nom seulement)
    db.exec('ALTER TABLE rdv_bookings ADD COLUMN affSet INTEGER NOT NULL DEFAULT 0'); db.exec('ALTER TABLE rdv_bookings ADD COLUMN affAct INTEGER'); db.exec('ALTER TABLE rdv_bookings ADD COLUMN affPole TEXT');
    db.exec('ALTER TABLE rdv_bookings ADD COLUMN affSector TEXT'); db.exec('ALTER TABLE rdv_bookings ADD COLUMN affSectorLabel TEXT');
  }
  if (!has('rdv_bookings', 'taskIds')) db.exec('ALTER TABLE rdv_bookings ADD COLUMN taskIds TEXT');
  if (!has('rdv_links', 'visits')) db.exec('ALTER TABLE rdv_links ADD COLUMN visits INTEGER NOT NULL DEFAULT 0'); // 7 déc. 2026 : une visite = une ouverture de la page publique (supposition de la maquette V4, à confirmer)
})();

// Protection contre le planificateur (7 déc. 2026, Émilien : « fais tout ») : un rendez-vous est une heure donnée à un client ; aucune planification automatique (report, retard, rangement) ne change son jour.
// Un déclencheur SQL refuse tout changement de jour d'une tâche de rendez-vous, sauf celui de move() (table rdv_move_ok, remplie et vidée dans la même suite d'instructions synchrones).
db.exec('CREATE TABLE IF NOT EXISTS rdv_move_ok (x INTEGER)');
(function () {
  try { require('./subprojects'); } catch (e) { /* la table est créée plus bas par le module */ }
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sub_project_items'").get()) return;
  db.exec(`CREATE TRIGGER IF NOT EXISTS rdv_garde_jour BEFORE UPDATE OF dueDate ON sub_project_items
    WHEN NEW.dueDate IS NOT OLD.dueDate AND EXISTS (SELECT 1 FROM rdv_bookings WHERE itemId = OLD.id) AND NOT EXISTS (SELECT 1 FROM rdv_move_ok)
    BEGIN SELECT RAISE(IGNORE); END`);
})();
db.exec('CREATE TABLE IF NOT EXISTS rdv_plat_links (token TEXT PRIMARY KEY, activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE, categoryKey TEXT NOT NULL, platformId TEXT NOT NULL, visits INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, UNIQUE (activityId, categoryKey, platformId))');
const MAX_MESSAGE = 500, MAX_PLATFORMS = 5, MAX_SLOT_DAYS = 60, MAX_TASKS = 5, WHEN = ['veille', 'jour', 'lendemain'];
const DEFAULT_TASK = { title: 'Préparer le rendez-vous', minutes: 15, when: 'veille' }; // message type du courriel : 500 caractères au plus
const MIN_DURATION = 5, MAX_DURATION = 240, MAX_BUFFER = 60; // minutes entières : durée et battement réglés librement au curseur (lot 2, 6 déc. 2026)
const HORIZON_DAYS = 28; // quatre semaines offertes (au moins deux exigées)
const MIN_NOTICE_MIN = 60; // pas de rendez-vous qui commence dans moins d'une heure
const DEFAULT_TZ = 'America/Toronto';
const CONSENT_VERSION = 'rdv-1';
const KEEP_CONTACT_DAYS = 90; // courriel et note effacés de la table 90 jours après le rendez-vous (minimisation)
const ACTIVITY_KEY = '_';

function bad(msg, code, status) { const e = new Error(msg); e.statusCode = status || 400; if (code) e.code = code; return e; }
const storeKey = (k) => (k == null || k === '' || k === ACTIVITY_KEY ? '' : String(k));

// ---------- dates et fuseau (sans dépendance) ----------
const fmtCache = new Map();
function fmt(tz) {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); fmtCache.set(tz, f); }
  return f;
}
function validTz(tz) { try { if (typeof tz !== 'string' || !tz) return false; fmt(tz); return true; } catch (e) { return false; } }
function parts(ms, tz) { const p = fmt(tz).formatToParts(new Date(ms)).reduce((o, x) => { o[x.type] = Number(x.value); return o; }, {}); return p; }
function pad(n) { return n < 10 ? '0' + n : String(n); }
function isoOf(ms, tz) { const p = parts(ms, tz); return p.year + '-' + pad(p.month) + '-' + pad(p.day); }
// Instant réel de « AAAA-MM-JJ à `minutes` minutes après minuit » vu dans `tz`.
function zonedEpoch(iso, minutes, tz) {
  const [y, m, d] = iso.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, minutes, 0);
  let t = wall;
  for (let i = 0; i < 3; i++) {
    const p = parts(t, tz);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    if (shown === wall) break;
    t -= shown - wall;
  }
  return t;
}
function addDays(iso, n) { const [y, m, d] = iso.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d + n)); return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate()); }
function daysBetween(a, b) { const f = (x) => { const [y, m, d] = x.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((f(b) - f(a)) / 86400000); }
function isoWeekday(iso) { const [y, m, d] = iso.split('-').map(Number); return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1; } // lundi = 1 … dimanche = 7
function isRealIso(s) { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const [y, m, d] = s.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; }
function toMin(hhmm) { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
function toHHMM(min) { return pad(Math.floor(min / 60)) + ':' + pad(min % 60); }

// ---------- réglages : validation ----------
function emptySettings(tz) { return { enabled: false, duration: 30, buffer: 0, message: '', avail: {}, slots: {}, platforms: [], autoTasks: false, tasks: [], tz: validTz(tz) ? tz : DEFAULT_TZ }; }
// Valide un corps de requête ; refuse (400) plutôt que de corriger en silence.
function cleanSettings(body, tz) {
  const b = body && typeof body === 'object' ? body : {};
  if (typeof b.enabled !== 'boolean') throw bad('Actif : oui ou non.', 'rdv_invalide');
  if (!Number.isInteger(b.duration) || b.duration < MIN_DURATION || b.duration > MAX_DURATION) throw bad('Durée : de ' + MIN_DURATION + ' à ' + MAX_DURATION + ' minutes entières.', 'rdv_invalide');
  if (!Number.isInteger(b.buffer) || b.buffer < 0 || b.buffer > MAX_BUFFER) throw bad('Battement : de 0 à ' + MAX_BUFFER + ' minutes entières.', 'rdv_invalide');
  const avail = {};
  const src = b.avail && typeof b.avail === 'object' && !Array.isArray(b.avail) ? b.avail : {};
  Object.keys(src).forEach((k) => {
    if (!/^[1-7]$/.test(k)) throw bad('Jour invalide.', 'rdv_invalide');
    const r = src[k];
    if (r == null) return;
    const from = toMin(r && r.from), to = toMin(r && r.to);
    if (from == null || to == null || from % 15 || to % 15 || to <= from) throw bad('Heures invalides : par tranches de 15 minutes, la fin après le début.', 'rdv_invalide');
    avail[k] = { from: toHHMM(from), to: toHHMM(to) };
  });
  // Créneaux d'un jour précis : seulement des jours réels, des heures HH:MM par tranche de 5 minutes, des booléens.
  const slots = {}, ss = b.slots && typeof b.slots === 'object' && !Array.isArray(b.slots) ? b.slots : {};
  const dayKeys = Object.keys(ss);
  if (dayKeys.length > MAX_SLOT_DAYS) throw bad('Trop de jours ajustés.', 'rdv_invalide');
  dayKeys.forEach((d) => {
    if (!isRealIso(d)) throw bad('Jour invalide.', 'rdv_invalide');
    const day = ss[d] && typeof ss[d] === 'object' && !Array.isArray(ss[d]) ? ss[d] : {}, out = {};
    Object.keys(day).forEach((t) => {
      const m = toMin(t);
      if (m == null || m % 5 || typeof day[t] !== 'boolean') throw bad('Créneau invalide.', 'rdv_invalide');
      out[toHHMM(m)] = day[t];
    });
    if (Object.keys(out).length) slots[d] = out;
  });
  // Plateformes : un nom, une adresse web facultative (https), 5 au plus ; l'identifiant est gardé, ou créé.
  const platforms = [], ps = Array.isArray(b.platforms) ? b.platforms : [];
  if (ps.length > MAX_PLATFORMS) throw bad('Au plus ' + MAX_PLATFORMS + ' plateformes.', 'rdv_invalide');
  const seen = new Set();
  ps.forEach((x) => {
    const name = cleanText(x && x.name, 40, 'Nom de la plateforme', true), url = cleanText(x && x.url, 300, 'Adresse', false);
    if (url && !/^https:\/\/[^\s]+$/i.test(url)) throw bad('Adresse de la plateforme : https:// seulement.', 'rdv_invalide');
    let id = x && typeof x.id === 'string' && /^[A-Za-z0-9_-]{6,24}$/.test(x.id) ? x.id : crypto.randomBytes(6).toString('base64url');
    if (seen.has(id)) id = crypto.randomBytes(6).toString('base64url');
    seen.add(id); platforms.push({ id, name, url });
  });
  // Tâches de préparation (facultatif) : 5 au plus ; refus plutôt que correction.
  if (b.autoTasks != null && typeof b.autoTasks !== 'boolean') throw bad('Tâches automatiques : oui ou non.', 'rdv_invalide');
  const autoTasks = b.autoTasks === true, tasks = [];
  if (b.tasks != null && !Array.isArray(b.tasks)) throw bad('Tâches : une liste est attendue.', 'rdv_invalide');
  if ((b.tasks || []).length > MAX_TASKS) throw bad('Au plus ' + MAX_TASKS + ' tâches.', 'rdv_invalide');
  (b.tasks || []).forEach((x) => {
    const title = cleanText(x && x.title, 100, 'Titre de la tâche', true);
    if (!x || !Number.isInteger(x.minutes) || x.minutes < 1 || x.minutes > 240) throw bad('Durée de la tâche : de 1 à 240 minutes entières.', 'rdv_invalide');
    if (!WHEN.includes(x.when)) throw bad('Moment de la tâche : veille, jour ou lendemain.', 'rdv_invalide');
    tasks.push({ title, minutes: x.minutes, when: x.when });
  });
  const message = b.message == null ? '' : b.message;
  if (typeof message !== 'string' || message.length > MAX_MESSAGE) throw bad('Message : ' + MAX_MESSAGE + ' caractères au plus.', 'rdv_invalide');
  const clean = message.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/\r\n?/g, '\n').trim();
  return { enabled: b.enabled, duration: b.duration, buffer: b.buffer, message: clean, avail, slots, platforms, autoTasks, tasks, tz: validTz(tz) ? tz : DEFAULT_TZ };
}
function rowToSettings(r) {
  let duration = 30, avail = {}, slots = {}, platforms = [], tasks = [];
  // Colonne `durations` (JSON) : une seule durée par lien ; une ancienne liste (15/30/45) reste valide, sa première valeur est reprise.
  try { const l = JSON.parse(r.durations); const d = Array.isArray(l) ? Number(l[0]) : Number(l); if (Number.isInteger(d) && d >= MIN_DURATION && d <= MAX_DURATION) duration = d; } catch (e) { /* valeur par défaut */ }
  try { avail = JSON.parse(r.avail); } catch (e) { /* aucune disponibilité */ }
  try { slots = JSON.parse(r.slots || '{}'); } catch (e) { /* aucun ajustement */ }
  try { platforms = JSON.parse(r.platforms || '[]'); } catch (e) { /* aucune plateforme */ }
  try { tasks = JSON.parse(r.tasks || '[]'); if (!Array.isArray(tasks)) tasks = []; } catch (e) { /* aucune tâche */ }
  if (r.autoTasks && !tasks.length) tasks = [Object.assign({}, DEFAULT_TASK)]; // activé sans définition : tâche par défaut
  return { enabled: !!r.enabled, duration, buffer: r.buffer, message: r.message || '', avail, slots, platforms, autoTasks: !!r.autoTasks, tasks, tz: validTz(r.tz) ? r.tz : DEFAULT_TZ, userId: r.userId };
}

// ---------- activité, catégories, droits ----------
function activityRow(activityId) {
  const a = db.prepare('SELECT id, ownerId FROM activities WHERE id = ? AND active = 1').get(Number(activityId));
  if (!a) throw bad('Activité introuvable.', null, 404);
  return a;
}
function isMember(userId, activityId) { return !!db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(Number(activityId), userId); }
function goals() { return require('./goals'); }
// Clé de catégorie validée : '' = l'activité ; sinon un pôle ou un secteur actif de cette activité.
function checkKey(activityId, key) {
  const k = storeKey(key);
  if (k && !goals().isValidCategoryOrSecteurForActivity(activityId, k)) throw bad('Catégorie ou secteur invalide pour cette activité.', null, 400);
  return k;
}
// Écrire les réglages : être membre ET pouvoir écrire une tâche à ce niveau (propriétaire, responsable d'activité, ou responsable de la catégorie).
function exigerDroit(userId, activityId, key) {
  if (!userId) throw bad('userId requis.', null, 400);
  const a = activityRow(activityId);
  if (!isMember(userId, a.id) && a.ownerId !== userId) throw bad('Vous ne faites pas partie de cette activité.', null, 403);
  checkKey(a.id, key); // pôle ou secteur actif de cette activité (ou l'activité elle-même)
  if (!require('./portee').peutEcrireTache(userId, a.id, storeKey(key))) throw bad('Seuls les responsables peuvent régler les rendez-vous ici.', null, 403);
  return a;
}
// Chaîne d'héritage : la catégorie, son pôle (si secteur), puis l'activité.
function chain(activityId, key) {
  const out = [];
  if (key) { out.push(key); const pole = goals().parentKeyFor(activityId, key); if (pole) out.push(pole); }
  out.push('');
  return out;
}
// Réglages effectifs : la première ligne propre trouvée en remontant. { source: 'self'|'pole'|'activite'|null, key, settings }
function resolve(activityId, key) {
  const k = storeKey(key), ks = chain(Number(activityId), k);
  for (let i = 0; i < ks.length; i++) {
    const r = db.prepare('SELECT * FROM rdv_settings WHERE activityId = ? AND categoryKey = ?').get(Number(activityId), ks[i]);
    if (r) return { source: ks[i] === k ? 'self' : ks[i] === '' ? 'activite' : 'pole', key: ks[i], settings: rowToSettings(r) };
  }
  return { source: null, key: null, settings: null };
}
function platLinkFor(activityId, key, platformId, create) {
  const k = storeKey(key), r = db.prepare('SELECT token FROM rdv_plat_links WHERE activityId = ? AND categoryKey = ? AND platformId = ?').get(Number(activityId), k, platformId);
  if (r) return r.token;
  if (!create) return null;
  const token = crypto.randomBytes(18).toString('base64url');
  db.prepare('INSERT INTO rdv_plat_links (token, activityId, categoryKey, platformId, createdAt) VALUES (?, ?, ?, ?, ?)').run(token, Number(activityId), k, platformId, new Date().toISOString());
  return token;
}
function linkFor(activityId, key, create) {
  const k = storeKey(key);
  const r = db.prepare('SELECT token FROM rdv_links WHERE activityId = ? AND categoryKey = ?').get(Number(activityId), k);
  if (r) return r.token;
  if (!create) return null;
  const token = crypto.randomBytes(18).toString('base64url'); // 144 bits : non devinable
  db.prepare('INSERT INTO rdv_links (token, activityId, categoryKey, createdAt) VALUES (?, ?, ?, ?)').run(token, Number(activityId), k, new Date().toISOString());
  return token;
}

// Visite : comptée à l'ouverture de la page publique (jamais le contenu du visiteur, seulement un nombre).
function countVisit(token) { if (typeof token === 'string' && token.length <= 64) { db.prepare('UPDATE rdv_links SET visits = visits + 1 WHERE token = ?').run(token); db.prepare('UPDATE rdv_plat_links SET visits = visits + 1 WHERE token = ?').run(token); } }
// Trois chiffres du lien de ce niveau : rendez-vous pris, visites, taux (rendez-vous / visites).
function statsFor(activityId, k) {
  const l = db.prepare('SELECT visits FROM rdv_links WHERE activityId = ? AND categoryKey = ?').get(Number(activityId), k);
  if (!l) return null;
  l.visits += db.prepare('SELECT COALESCE(SUM(visits), 0) AS v FROM rdv_plat_links WHERE activityId = ? AND categoryKey = ?').get(Number(activityId), k).v;
  const n = db.prepare('SELECT COUNT(*) AS n FROM rdv_bookings WHERE activityId = ? AND categoryKey = ?').get(Number(activityId), k).n;
  return { bookings: n, visits: l.visits, rate: l.visits ? Math.min(100, Math.round(100 * n / l.visits)) : 0 };
}

// Créneaux déjà pris (jour -> heures de début) pour l'écran des réglages : un jour ajusté montre ce qui est pris.
// Par PERSONNE (11 déc. 2026) : les rendez-vous de tous ses endroits comptent, car elle n'a jamais deux rendez-vous en même temps.
// `spans` : mêmes rendez-vous avec leur durée, pour griser aussi une heure qui les chevauche.
function takenFor(userId, tz) {
  const out = {}, spans = {}, now = Date.now();
  db.prepare('SELECT startMs, endMs FROM rdv_bookings WHERE ownerUserId = ? AND startMs >= ?').all(userId, now - 86400000).forEach((r) => {
    const p = parts(r.startMs, tz), d = isoOf(r.startMs, tz), t = toHHMM(p.hour * 60 + p.minute);
    (out[d] = out[d] || []).push(t);
    (spans[d] = spans[d] || []).push({ time: t, duration: Math.max(1, Math.round((r.endMs - r.startMs) / 60000)) });
  });
  return { taken: out, spans };
}
// Heures déjà OFFERTES ailleurs par la même personne (autres endroits actifs : activité, pôle ou secteur), pour la confirmation « bloquer deux créneaux ».
// { 'AAAA-MM-JJ': [{ time, where, duration, buffer }] } pour les 28 prochains jours (fuseau des réglages en cours) et { 'sem-N': [...] } pour la semaine type (N = 1 lundi … 7 dimanche).
// Seulement les réglages de CETTE personne ; libellé « Activité › Pôle › Secteur » (noms d'affichage, jamais d'identifiant). L'endroit en cours (et celui dont il hérite) est exclu.
function elsewhereFor(userId, activityId, key, inheritedKey, tz) {
  const g = goals(), out = {}, now = Date.now(), today = isoOf(now, tz);
  const first = addDays(today, 0), last = addDays(today, 27);
  const rows = db.prepare("SELECT s.* FROM rdv_settings s JOIN activity_members m ON m.activityId = s.activityId AND m.userId = ? WHERE s.userId = ? AND s.enabled = 1 ORDER BY s.activityId, s.categoryKey").all(userId, userId);
  rows.forEach((r) => {
    if (r.activityId === Number(activityId) && (r.categoryKey === key || r.categoryKey === inheritedKey)) return;
    const a = db.prepare('SELECT name FROM activities WHERE id = ? AND active = 1').get(r.activityId);
    if (!a) return;
    const k = r.categoryKey;
    if (k && !g.isValidCategoryOrSecteurForActivity(r.activityId, k)) return;
    const labels = [a.name];
    if (k) { const par = g.parentKeyFor(r.activityId, k); if (par) labels.push(g.categoryLabelFor(r.activityId, par)); labels.push(g.categoryLabelFor(r.activityId, k)); }
    const where = labels.join(' › '), os = rowToSettings(r), ot = os.tz;
    const put = (id, m, tzSrc, iso) => { (out[id] = out[id] || []).push({ time: toHHMM(m), where, duration: os.duration, buffer: os.buffer }); };
    for (let i = 1; i <= 7; i++) { // semaine type : la plage seule (sans ajustement d'un jour précis)
      const w = os.avail[String(i)]; if (!w) continue;
      const from = toMin(w.from), to = toMin(w.to), step = os.duration + os.buffer;
      if (from != null && to != null) for (let m = from; m + os.duration <= to; m += step) put('sem-' + i, m);
    }
    for (let i = -1; i <= 28; i++) { // jours précis : grille complète (semaine type + ajustements), ramenée au fuseau des réglages en cours
      const iso = addDays(isoOf(now, ot), i);
      gridFor(os, iso, os.duration).forEach((m) => {
        const ms = zonedEpoch(iso, m, ot), d = isoOf(ms, tz);
        if (d < first || d > last) return;
        const p = parts(ms, tz); put(d, p.hour * 60 + p.minute);
      });
    }
  });
  Object.keys(out).forEach((d) => out[d].sort((x, y) => (x.time < y.time ? -1 : x.time > y.time ? 1 : 0)));
  return out;
}

// Vue pour l'écran des réglages.
function view(userId, activityId, key, tz) {
  const k = storeKey(key);
  const a = exigerDroit(userId, activityId, k);
  const eff = resolve(a.id, k);
  const s = eff.settings || emptySettings(tz);
  const link = eff.settings && eff.settings.enabled ? linkFor(a.id, k, true) : linkFor(a.id, k, false);
  const tk = takenFor(userId, s.tz);
  return { activityId: a.id, key: k || ACTIVITY_KEY, source: eff.source, inherited: !!eff.source && eff.source !== 'self',
    settings: { enabled: s.enabled, duration: s.duration, buffer: s.buffer, message: s.message || '', avail: s.avail, slots: s.slots || {}, platforms: s.platforms || [], autoTasks: !!s.autoTasks, tasks: s.tasks || [] }, token: link,
    platformLinks: link ? (s.platforms || []).reduce((o, x) => { o[x.id] = platLinkFor(a.id, k, x.id, true); return o; }, {}) : {}, taken: tk.taken, takenSpans: tk.spans, elsewhere: elsewhereFor(userId, a.id, k, eff.key == null ? k : eff.key, s.tz), canRevert: eff.source === 'self' && k !== '', stats: link ? statsFor(a.id, k) : null };
}

// Statistiques d'un endroit (16 déc. 2026, Émilien) : nombre de rendez-vous pris par semaine, par période (13 de 4 semaines par année) et par année, sur plusieurs années, pour voir la progression.
// Même grille que le reste de l'app (semaine 1 = premier lundi de janvier). Le taux (visites) n'est pas daté : il reste dans les trois chiffres de l'étape 3, jamais ici.
function history(userId, activityId, key, tz) {
  const k = storeKey(key);
  const a = exigerDroit(userId, activityId, k);
  const g = goals();
  const day = (iso) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000;
  const anchor = (y) => day(g.yearAnchor ? g.yearAnchor(y) : y + '-01-01');
  const gridOf = (iso) => { let y = Number(iso.slice(0, 4)); const d = day(iso); if (d >= anchor(y + 1)) y += 1; while (d < anchor(y)) y -= 1; const n = Math.floor((d - anchor(y)) / 7); return { y, w: Math.min(52, n + 1), p: Math.min(13, Math.floor(n / 4) + 1) }; };
  const rows = db.prepare('SELECT startMs, categoryKey FROM rdv_bookings WHERE activityId = ?').all(a.id)
    .filter((r) => !k || r.categoryKey === k || g.parentKeyFor(a.id, r.categoryKey) === k);
  const W = {}, P = {}, Y = {};
  rows.forEach((r) => { const q = gridOf(isoOf(r.startMs, tz)); const kw = q.y + '-' + q.w, kp = q.y + '-' + q.p; W[kw] = (W[kw] || 0) + 1; P[kp] = (P[kp] || 0) + 1; Y[q.y] = (Y[q.y] || 0) + 1; });
  const now = gridOf(isoOf(Date.now(), tz)), weeks = [], periods = [], years = [];
  let y = now.y, w = now.w;
  for (let i = 0; i < 8; i++) { weeks.push({ year: y, n: w, count: W[y + '-' + w] || 0 }); w -= 1; if (w < 1) { y -= 1; w = 52; } }
  for (let p = now.p; p >= 1; p--) periods.push({ year: now.y, n: p, count: P[now.y + '-' + p] || 0 });
  const ys = Object.keys(Y).map(Number); const first = ys.length ? Math.min.apply(null, ys.concat([now.y])) : now.y;
  for (let yy = now.y; yy >= first; yy--) years.push({ year: yy, count: Y[yy] || 0 });
  return { total: rows.length, weeks, periods, years };
}
function save(userId, activityId, key, body, tz) {
  const k = storeKey(key);
  const a = exigerDroit(userId, activityId, k);
  const s = cleanSettings(body, tz);
  db.prepare(`INSERT INTO rdv_settings (activityId, categoryKey, userId, enabled, durations, buffer, message, avail, slots, platforms, autoTasks, tasks, tz, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(activityId, categoryKey) DO UPDATE SET userId = excluded.userId, enabled = excluded.enabled, durations = excluded.durations, buffer = excluded.buffer, message = excluded.message, avail = excluded.avail, slots = excluded.slots, platforms = excluded.platforms, autoTasks = excluded.autoTasks, tasks = excluded.tasks, tz = excluded.tz, updatedAt = excluded.updatedAt`)
    .run(a.id, k, userId, s.enabled ? 1 : 0, JSON.stringify([s.duration]), s.buffer, s.message, JSON.stringify(s.avail), JSON.stringify(s.slots), JSON.stringify(s.platforms), s.autoTasks ? 1 : 0, JSON.stringify(s.tasks), s.tz, new Date().toISOString());
  // Une plateforme retirée coupe son lien.
  const keep = s.platforms.map((x) => x.id), olds = db.prepare('SELECT platformId FROM rdv_plat_links WHERE activityId = ? AND categoryKey = ?').all(a.id, k);
  olds.forEach((o) => { if (!keep.includes(o.platformId)) db.prepare('DELETE FROM rdv_plat_links WHERE activityId = ? AND categoryKey = ? AND platformId = ?').run(a.id, k, o.platformId); });
  return view(userId, a.id, k, tz);
}
// Retour à l'héritage (une catégorie reprend les réglages de son niveau supérieur). Jamais pour l'activité elle-même.
function revert(userId, activityId, key, tz) {
  const k = storeKey(key);
  const a = exigerDroit(userId, activityId, k);
  if (!k) throw bad('L’activité n’hérite de rien.', null, 400);
  db.prepare('DELETE FROM rdv_settings WHERE activityId = ? AND categoryKey = ?').run(a.id, k);
  return view(userId, a.id, k, tz);
}

// ---------- créneaux ----------
// Heures de début (en minutes après minuit) offertes un jour de la semaine : de `from` à `to`, un créneau toutes les (durée + battement).
function gridFor(settings, iso, duration) {
  const r = settings.avail[String(isoWeekday(iso))], out = [];
  if (r) {
    const from = toMin(r.from), to = toMin(r.to), step = duration + settings.buffer;
    if (from != null && to != null) for (let m = from; m + duration <= to; m += step) out.push(m);
  }
  const ov = (settings.slots || {})[iso]; // un jour précis : créneau ajouté (true) ou retiré (false)
  if (ov) Object.keys(ov).forEach((t) => { const m = toMin(t), i = out.indexOf(m); if (m == null) return; if (ov[t] && i < 0) out.push(m); else if (!ov[t] && i >= 0) out.splice(i, 1); });
  return out.sort((x, y) => x - y);
}
function overlaps(ownerUserId, startMs, endMs, bufferMs) {
  // Un rendez-vous déjà pris bloque sa durée plus le battement de chaque côté.
  return !!db.prepare('SELECT 1 FROM rdv_bookings WHERE ownerUserId = ? AND startMs < ? AND endMs > ? LIMIT 1').get(ownerUserId, endMs + bufferMs, startMs - bufferMs);
}
function stillOwner(activityId, userId) { return isMember(userId, activityId) || (db.prepare('SELECT 1 FROM activities WHERE id = ? AND ownerId = ?').get(Number(activityId), userId) != null); }

// Contexte public d'un jeton : null si le lien n'existe pas ou n'est plus actif (même réponse dans les deux cas).
function publicContext(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  let l = db.prepare('SELECT activityId, categoryKey FROM rdv_links WHERE token = ?').get(token), platform = null;
  if (!l) { const pl = db.prepare('SELECT activityId, categoryKey, platformId FROM rdv_plat_links WHERE token = ?').get(token); if (!pl) return null; l = pl; platform = pl.platformId; }
  const eff = resolve(l.activityId, l.categoryKey);
  if (!eff.settings || !eff.settings.enabled) return null;
  if (platform) { platform = (eff.settings.platforms || []).filter((x) => x.id === platform)[0] || null; if (!platform) return null; }
  const act = db.prepare('SELECT id FROM activities WHERE id = ? AND active = 1').get(l.activityId);
  if (!act || !stillOwner(l.activityId, eff.settings.userId)) return null;
  const u = db.prepare('SELECT name FROM users WHERE id = ?').get(eff.settings.userId);
  if (!u) return null;
  return { activityId: l.activityId, categoryKey: l.categoryKey, settings: eff.settings, ownerName: u.name, platform };
}

// Jours et heures libres pour une durée. `nowMs` injectable (tests).
function publicView(token, nowMs) {
  const c = publicContext(token);
  if (!c) return null;
  const s = c.settings, now = nowMs == null ? Date.now() : nowMs;
  const duration = s.duration;
  const today = isoOf(now, s.tz), bufMs = s.buffer * 60000, days = [];
  for (let i = 0; i < HORIZON_DAYS; i++) {
    const iso = addDays(today, i), times = [];
    gridFor(s, iso, duration).forEach((m) => {
      const start = zonedEpoch(iso, m, s.tz);
      if (start < now + MIN_NOTICE_MIN * 60000) return;
      if (overlaps(s.userId, start, start + duration * 60000, bufMs)) return;
      times.push(toHHMM(m));
    });
    if (times.length) days.push({ date: iso, weekday: isoWeekday(iso), times });
  }
  return { name: c.ownerName, platform: c.platform ? c.platform.name : null, duration, tz: s.tz, buffer: s.buffer, horizonDays: HORIZON_DAYS, days, consentVersion: CONSENT_VERSION };
}

// ---------- réservation ----------
const EMAIL_RE = /^[^\s@<>"',;:()\[\]\\]{1,64}@[^\s@<>"',;:()\[\]\\]{1,190}\.[A-Za-z]{2,24}$/;
function cleanText(v, max, label, required) {
  if (v == null) v = '';
  if (typeof v !== 'string') throw bad(label + ' : texte attendu.', 'rdv_invalide');
  const s = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029]/g, '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
  if (required && !s) throw bad(label + ' requis.', 'rdv_invalide');
  if (s.length > max) throw bad(label + ' : ' + max + ' caractères au plus.', 'rdv_invalide');
  return s;
}
// Pôle avec secteurs : la tâche va dans le premier secteur ; l'activité : dans son premier pôle (ou son premier secteur).
function leafCategory(activityId, key) {
  const g = goals();
  let k = key;
  if (!k) { const p = g.categoriesForActivity(activityId)[0]; k = p ? p.key : ''; } // activité sans pôle : tâche au niveau de l'activité (clé vide)
  if (k && !g.parentKeyFor(activityId, k)) { const sec = g.secteursForPole(activityId, k)[0]; if (sec) k = sec.key; }
  return k;
}
// Titre de la tâche : heure, durée et nom SEULEMENT. Courriel et note restent uniquement dans rdv_bookings (le titre est lu par le flux calendrier, l'IA connectée, les membres, l'export).
function taskLabel(startHHMM, duration, name) {
  const [h, m] = startHHMM.split(':');
  return 'Rendez-vous à ' + Number(h) + ' h ' + m + ' (' + duration + ' min) – ' + name;
}
// Minimisation : 90 jours après la fin du rendez-vous, nom, courriel et note sont effacés de la table (la ligne reste pour garder le créneau occupé dans l'historique)
// ET le nom est retiré du titre de la tâche (« Rendez-vous à 14 h 30 (30 min) »), pour qu'il ne reste ni dans le flux calendrier, ni dans l'IA connectée, ni dans les exports et partages.
function purgeOldContacts(nowMs) {
  try {
    const cutoff = (nowMs == null ? Date.now() : nowMs) - KEEP_CONTACT_DAYS * 86400000;
    const old = db.prepare("SELECT itemId FROM rdv_bookings WHERE endMs < ? AND itemId IS NOT NULL").all(cutoff);
    const strip = db.prepare("UPDATE sub_project_items SET label = substr(label, 1, instr(label, ' – ') - 1) WHERE id = ? AND label LIKE 'Rendez-vous à%' AND instr(label, ' – ') > 0");
    old.forEach((r) => strip.run(r.itemId));
    // Tâches de préparation (non liées) : le nom du client est retiré de leur titre (suffixe « – Prénom Nom »).
    db.prepare("SELECT taskIds, name FROM rdv_bookings WHERE endMs < ? AND taskIds IS NOT NULL AND name != ''").all(cutoff).forEach((r) => {
      let ids = []; try { ids = JSON.parse(r.taskIds); } catch (e) { /* illisible */ }
      const suf = ' – ' + r.name;
      (Array.isArray(ids) ? ids : []).forEach((id) => { const it = db.prepare('SELECT label FROM sub_project_items WHERE id = ?').get(Number(id)); if (it && it.label.endsWith(suf)) db.prepare('UPDATE sub_project_items SET label = ? WHERE id = ?').run(it.label.slice(0, -suf.length), Number(id)); });
    });
    db.prepare("UPDATE rdv_bookings SET name = '', email = '', note = '' WHERE endMs < ? AND (name != '' OR email != '' OR note != '')").run(cutoff);
  } catch (e) { /* jamais bloquant */ }
}
// Réserve un créneau. Résout { date, time, duration, name } ou lance : 400 (entrée invalide), 404 (lien), 409 code 'pris' (créneau déjà pris ou plus offert), 422 code 'consentement'.
function book(token, body, nowMs) {
  const b = body && typeof body === 'object' ? body : {};
  const c = publicContext(token);
  if (!c) throw bad('Ce lien n’est plus actif.', 'rdv_lien', 404);
  if (b.consentement !== true) throw bad('Le consentement est nécessaire pour envoyer la demande.', 'consentement', 422);
  const prenom = cleanText(b.prenom, 60, 'Prénom', true), nom = cleanText(b.nom, 60, 'Nom', true);
  const email = cleanText(b.courriel, 254, 'Courriel', true);
  if (!EMAIL_RE.test(email)) throw bad('Courriel invalide.', 'rdv_invalide');
  const note = cleanText(b.note, 500, 'Note', false);
  if (!isRealIso(b.date) || toMin(b.time) == null) throw bad('Date ou heure invalide.', 'rdv_invalide');
  const s = c.settings, now = nowMs == null ? Date.now() : nowMs;
  const duration = s.duration; // une seule durée par lien : celle des réglages (le client n'en choisit pas)
  const minute = toMin(b.time), today = isoOf(now, s.tz);
  const offset = daysBetween(today, b.date);
  const start = zonedEpoch(b.date, minute, s.tz), end = start + duration * 60000;
  // Le créneau doit faire partie de ce qui est offert (jour, grille, délai, horizon).
  if (offset < 0 || offset >= HORIZON_DAYS || !gridFor(s, b.date, duration).includes(minute) || start < now + MIN_NOTICE_MIN * 60000) throw bad('Ce créneau n’est plus offert.', 'pris', 409);
  const bufMs = s.buffer * 60000, consentAt = new Date(now).toISOString(), createdAt = consentAt;
  db.exec('BEGIN IMMEDIATE');
  let id;
  try {
    if (overlaps(s.userId, start, end, bufMs)) throw bad('Ce créneau vient d’être pris.', 'pris', 409);
    id = Number(db.prepare(`INSERT INTO rdv_bookings (ownerUserId, activityId, categoryKey, startMs, endMs, bufferMin, durationMin, name, email, note, consentAt, consentVersion, createdAt, platformName, platformUrl)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(s.userId, c.activityId, c.categoryKey, start, end, s.buffer, duration, prenom + ' ' + nom, email, note, consentAt, CONSENT_VERSION, createdAt, c.platform ? c.platform.name : '', c.platform ? c.platform.url : '').lastInsertRowid);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulé */ }
    if (e && e.code === 'pris') throw e;
    if (/UNIQUE/i.test(String(e && e.message))) throw bad('Ce créneau vient d’être pris.', 'pris', 409);
    throw e;
  }
  // Le rendez-vous est un événement du calendrier (aucune tâche liée). Tâches de préparation facultatives, jamais liées à la réservation ; un échec n'annule pas le rendez-vous.
  if (s.autoTasks && s.tasks && s.tasks.length) {
    const ids = [];
    try {
      const cat = leafCategory(c.activityId, c.categoryKey), gt = require('./goalstasks');
      s.tasks.slice(0, MAX_TASKS).forEach((t) => {
        try {
          let day = t.when === 'veille' ? addDays(b.date, -1) : t.when === 'lendemain' ? addDays(b.date, 1) : b.date;
          if (day < today) day = today; // jamais une tâche déjà en retard à sa création
          const item = gt.addCategoryTask(c.activityId, s.userId, cat, t.title + ' – ' + prenom + ' ' + nom, { dueDate: day, plannedUserId: s.userId, noSpellfix: true, estimate: { min: t.minutes, median: t.minutes, max: t.minutes, confidence: 1, source: 'saisie' }, durSource: 'saisie' });
          ids.push(item.id);
        } catch (e) { console.error('[rendez-vous] tâche non créée', e && e.message); }
      });
    } catch (e) { console.error('[rendez-vous] tâches non créées', e && e.message); }
    if (ids.length) db.prepare('UPDATE rdv_bookings SET taskIds = ? WHERE id = ?').run(JSON.stringify(ids), id);
  }
  purgeOldContacts(now);
  return { id, date: b.date, time: b.time, duration, name: c.ownerName, platform: c.platform ? c.platform.name : null, tz: s.tz };
}
purgeOldContacts();
setInterval(() => purgeOldContacts(), 24 * 3600 * 1000).unref(); // purge quotidienne (même mécanisme que server/lib/horaire.js : minuterie du module)
// Supprimer la tâche du rendez-vous efface aussitôt la ligne (nom, courriel, note) et libère le créneau.
db.exec('CREATE TRIGGER IF NOT EXISTS rdv_task_deleted AFTER DELETE ON sub_project_items BEGIN DELETE FROM rdv_bookings WHERE itemId = OLD.id; END');
// Détails d'un rendez-vous (courriel, note) : lisibles seulement par le propriétaire, jamais dans la tâche.
function details(userId, itemId) {
  const r = db.prepare('SELECT name, email, note, startMs, durationMin, mailStatus, activityId, categoryKey FROM rdv_bookings WHERE itemId = ? AND ownerUserId = ?').get(Number(itemId), userId);
  if (!r) throw bad('Rendez-vous introuvable.', null, 404);
  return { name: r.name, email: r.email, note: r.note, start: new Date(r.startMs).toISOString(), duration: r.durationMin, mail: r.mailStatus || null, tz: tzFor(r.activityId, r.categoryKey) };
}

// ---------- courriels au client (lot 3, 7 déc. 2026) ----------
// Confirmation, déplacement et annulation préviennent le client AUTOMATIQUEMENT par courriel (Resend, server/lib/mail.js), avec le message type des réglages.
// Aucune adresse du propriétaire n'est donnée au client (pas de reply-to). Un échec n'est jamais muet : état 'failed' lu par la tâche, qui affiche le repli (écrire soi-même au client).
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DEFAULT_MESSAGE = 'Bonjour, voici les détails de votre rendez-vous.';
function tzFor(activityId, key) { const e = resolve(activityId, key); return e.settings ? e.settings.tz : DEFAULT_TZ; }
function whenText(startMs, durationMin, tz) {
  const p = parts(startMs, tz), iso = isoOf(startMs, tz), wd = JOURS[isoWeekday(iso) % 7];
  return wd + ' ' + p.day + ' ' + MOIS[p.month - 1] + ' à ' + p.hour + ' h ' + pad(p.minute) + ' (' + durationMin + ' min), heure de ' + (tz === DEFAULT_TZ ? 'Montréal' : tz.replace(/_/g, ' ')) + '.';
}
function ownerName(userId) { const u = db.prepare('SELECT name FROM users WHERE id = ?').get(userId); return u ? u.name : ''; }
function mailText(kind, b, tz, prev) {
  const e = resolve(b.activityId, b.categoryKey), msg = (e.settings && e.settings.message) || DEFAULT_MESSAGE, who = ownerName(b.ownerUserId);
  const now = whenText(b.startMs, b.durationMin, tz);
  const first = String(b.name || '').trim().split(/[ 	]+/)[0], lines = [first ? 'Bonjour ' + first + ',' : 'Bonjour,', '', msg, ''];
  if (kind === 'annule') lines.push('Ce rendez-vous avec ' + who + ' est annulé. Il était prévu : ' + now);
  else if (kind === 'deplace') lines.push('Votre rendez-vous avec ' + who + ' est déplacé.', 'Nouveau moment : ' + now, 'Ancien moment : ' + prev);
  else lines.push('Votre rendez-vous avec ' + who + ' est confirmé : ' + now);
  const pp = parts(b.startMs, tz), when = ' le ' + pp.day + ' ' + MOIS_LONG[pp.month - 1] + ' à ' + pp.hour + ':' + pad(pp.minute);
  if (kind === 'confirme') { const base = process.env.APP_BASE_URL ? String(process.env.APP_BASE_URL).replace(/[/]+$/, '') : process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : ''; if (base) lines.push('', 'Créer votre compte (facultatif) : ' + base + '/', 'Sans compte, vous n’avez rien à faire. Aucun compte n’est créé sans votre accord.'); }
  if (b.platformName) lines.push('Plateforme : ' + b.platformName + (b.platformUrl ? ' – ' + b.platformUrl : ''));
  const subj = { confirme: 'Rendez-vous confirmé' + when, deplace: 'Rendez-vous déplacé', annule: 'Rendez-vous annulé' }[kind] + ' – ' + who.replace(/[\r\n]+/g, ' ');
  return { subject: subj, text: lines.join('\n') };
}
// Envoie et retourne 'ok' | 'failed' ; ne lance jamais. Pas de courriel (purgé) = 'failed'.
async function mailClient(b, kind, prev) {
  try {
    if (!b || !b.email) return 'failed';
    const m = mailText(kind, b, tzFor(b.activityId, b.categoryKey), prev);
    await require('./mail').sendMail({ to: b.email, subject: m.subject, text: m.text });
    return 'ok';
  } catch (e) { console.error('[rendez-vous] courriel non envoyé', e && e.message); return 'failed'; }
}
function bookingRow(id) { return db.prepare('SELECT * FROM rdv_bookings WHERE id = ?').get(Number(id)); }
function setMail(id, status) { try { db.prepare('UPDATE rdv_bookings SET mailStatus = ? WHERE id = ?').run(status, Number(id)); } catch (e) { /* ligne supprimée entre-temps */ } }
async function sendConfirmation(bookingId) { const st = await mailClient(bookingRow(bookingId), 'confirme'); setMail(bookingId, st); return st; }

// Une réservation du propriétaire : par identifiant de réservation (nouveau) ou par identifiant de tâche (anciennes réservations liées).
function ownBookingById(userId, id) {
  const b = db.prepare('SELECT * FROM rdv_bookings WHERE id = ? AND ownerUserId = ?').get(Number(id), userId);
  if (!b) throw bad('Rendez-vous introuvable.', null, 404);
  return b;
}
function ownBooking(userId, itemId) {
  const b = db.prepare('SELECT * FROM rdv_bookings WHERE itemId = ? AND ownerUserId = ?').get(Number(itemId), userId);
  if (!b) throw bad('Rendez-vous introuvable.', null, 404);
  return b;
}
// Déplacer : nouveau jour et nouvelle heure (par pas de 5 min), dans le futur, sans chevaucher un autre rendez-vous de la même personne (durée + battement).
// Une ancienne réservation liée à une tâche déplace aussi la tâche.
async function moveBooking(userId, b, body, nowMs) {
  const x = body && typeof body === 'object' ? body : {}, now = nowMs == null ? Date.now() : nowMs;
  if (!isRealIso(x.date) || toMin(x.time) == null || toMin(x.time) % 5) throw bad('Date ou heure invalide.', 'rdv_invalide');
  if (!b.name) throw bad('Rendez-vous trop ancien : les coordonnées ont été effacées.', 'rdv_invalide');
  const tz = tzFor(b.activityId, b.categoryKey), start = zonedEpoch(x.date, toMin(x.time), tz), end = start + b.durationMin * 60000, bufMs = b.bufferMin * 60000;
  if (start < now) throw bad('Pas de date dans le passé.', 'rdv_invalide');
  if (db.prepare('SELECT 1 FROM rdv_bookings WHERE ownerUserId = ? AND id != ? AND startMs < ? AND endMs > ? LIMIT 1').get(userId, b.id, end + bufMs, start - bufMs)) throw bad('Ce moment chevauche un autre rendez-vous.', 'pris', 409);
  const prev = whenText(b.startMs, b.durationMin, tz);
  try {
    db.exec('BEGIN IMMEDIATE');
    db.prepare('UPDATE rdv_bookings SET startMs = ?, endMs = ? WHERE id = ?').run(start, end, b.id);
    if (b.itemId) {
      db.prepare('INSERT INTO rdv_move_ok VALUES (1)').run();
      try { db.prepare('UPDATE sub_project_items SET label = ?, dueDate = ?, dueDateAuto = 0 WHERE id = ?').run(taskLabel(x.time, b.durationMin, b.name), x.date, b.itemId); } finally { db.prepare('DELETE FROM rdv_move_ok').run(); }
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulé */ }
    if (/UNIQUE/i.test(String(e && e.message))) throw bad('Ce moment est déjà pris.', 'pris', 409);
    throw e;
  }
  const mail = await mailClient(bookingRow(b.id), 'deplace', prev);
  setMail(b.id, mail);
  return { ok: true, mail, email: mail === 'ok' ? undefined : b.email, name: b.name };
}
// Annuler : le client est prévenu, puis la ligne est supprimée (et la tâche d'une ancienne réservation liée). Le repli (courriel à écrire soi-même) est renvoyé ici, car la ligne disparaît.
async function cancelBooking(userId, b) {
  const mail = await mailClient(b, 'annule');
  if (b.itemId) db.prepare('DELETE FROM sub_project_items WHERE id = ?').run(b.itemId);
  db.prepare('DELETE FROM rdv_bookings WHERE id = ?').run(b.id);
  return { ok: true, mail, email: mail === 'ok' ? undefined : b.email, name: b.name };
}
const move = (userId, itemId, body, nowMs) => moveBooking(userId, ownBooking(userId, itemId), body, nowMs);
const cancel = (userId, itemId) => cancelBooking(userId, ownBooking(userId, itemId));
const moveById = (userId, id, body, nowMs) => moveBooking(userId, ownBookingById(userId, id), body, nowMs);
const cancelById = (userId, id) => cancelBooking(userId, ownBookingById(userId, id));

// ---------- rattachement, fiche, modification ----------
// Rattachement du lien (activité, pôle, secteur) d'une catégorie.
function linkAttach(activityId, key) {
  let pole = null, sk = null, sl = null;
  if (key) {
    const g = goals(), par = g.parentKeyFor(activityId, key);
    if (par) { pole = par; sk = key; try { const sec = g.secteursForPole(activityId, par).find((x) => x.key === key); sl = sec ? sec.label : null; } catch (e) { /* secteur retiré */ } } else pole = key;
  }
  return { act: activityId, pole, sectorKey: sk, sector: sl };
}
// Rattachement effectif d'une réservation : celui du lien, sauf s'il a été modifié par le propriétaire (null = « aucun »).
function attachOf(r) {
  if (r.affSet) return r.affAct == null ? null : { act: r.affAct, pole: r.affPole || null, sectorKey: r.affSector || null, sector: r.affSectorLabel || null };
  return linkAttach(r.activityId, r.categoryKey);
}
function baseUrl(host) {
  const env = process.env.APP_BASE_URL ? String(process.env.APP_BASE_URL).replace(/[/]+$/, '') : process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '';
  return env || (host ? 'https://' + host : '');
}
// Fiche d'un rendez-vous (propriétaire seulement). `host` : hôte de la requête, pour composer le lien.
function bookingView(userId, id, host) {
  const r = ownBookingById(userId, id), tz = tzFor(r.activityId, r.categoryKey);
  const eff = resolve(r.activityId, r.categoryKey), plat = r.platformName ? ((eff.settings && eff.settings.platforms) || []).find((x) => x.name === r.platformName) : null;
  const tok = (plat && platLinkFor(r.activityId, r.categoryKey, plat.id, false)) || linkFor(r.activityId, r.categoryKey, false);
  const act = db.prepare('SELECT name FROM activities WHERE id = ?').get(r.activityId);
  const sp = parts(r.startMs, tz), ep = parts(r.endMs, tz);
  return { id: r.id, date: isoOf(r.startMs, tz), time: toHHMM(sp.hour * 60 + sp.minute), endTime: toHHMM(ep.hour * 60 + ep.minute), duration: r.durationMin, name: r.name, email: r.email,
    via: r.platformName || '', linkUrl: tok && baseUrl(host) ? baseUrl(host) + '/rdv/' + tok : '', activityName: act ? act.name : '', calendarName: 'TimeTracker (rendez-vous)', note: r.note,
    mailStatus: r.mailStatus || null, aff: attachOf(r), affModified: !!r.affSet, client: null };
}
// Modifier : date/heure (même logique que déplacer, client prévenu), note, rattachement. Un champ absent n'est pas touché.
async function patchBooking(userId, id, body, nowMs) {
  const x = body && typeof body === 'object' ? body : {}, b = ownBookingById(userId, id);
  let note = null, aff = null;
  if (x.note !== undefined) note = cleanText(x.note, 500, 'Note', false);
  const touchAff = x.none === true || x.act != null || x.pole != null || x.sectorKey != null;
  if (touchAff) {
    if (x.none === true) aff = { act: null, pole: null, sk: null, sl: null };
    else {
      const act = Number(x.act);
      if (x.act == null || x.act === '' || !Number.isInteger(act) || !activityRowOk(act) || !isMember(userId, act)) throw bad('Activité invalide.', 'rdv_invalide');
      const g = goals();
      let pole = x.pole ? String(x.pole).slice(0, 80) : null, sk = pole && x.sectorKey ? String(x.sectorKey).slice(0, 80) : null;
      if (pole && !g.isValidCategoryOrSecteurForActivity(act, pole)) throw bad('Pôle invalide.', 'rdv_invalide');
      if (sk && !g.isValidCategoryOrSecteurForActivity(act, sk)) throw bad('Secteur invalide.', 'rdv_invalide');
      aff = { act, pole, sk, sl: pole && x.sectorLabel ? String(x.sectorLabel).slice(0, 100) : null };
    }
  }
  const tz = tzFor(b.activityId, b.categoryKey), sp = parts(b.startMs, tz);
  const moving = (x.date !== undefined || x.time !== undefined) && !((x.date === undefined || x.date === isoOf(b.startMs, tz)) && (x.time === undefined || x.time === toHHMM(sp.hour * 60 + sp.minute)));
  let mv = null;
  if (moving) mv = await moveBooking(userId, b, { date: x.date === undefined ? isoOf(b.startMs, tz) : x.date, time: x.time === undefined ? toHHMM(sp.hour * 60 + sp.minute) : x.time }, nowMs);
  if (note !== null) db.prepare('UPDATE rdv_bookings SET note = ? WHERE id = ?').run(note, b.id);
  if (aff) db.prepare('UPDATE rdv_bookings SET affSet = 1, affAct = ?, affPole = ?, affSector = ?, affSectorLabel = ? WHERE id = ?').run(aff.act, aff.pole, aff.sk, aff.sl, b.id);
  return Object.assign({ ok: true, id: b.id }, mv ? { mail: mv.mail, email: mv.email } : {});
}
function activityRowOk(id) { return !!db.prepare('SELECT 1 FROM activities WHERE id = ? AND active = 1').get(Number(id)); }
// Chiffres cumulés des liens actifs du propriétaire (jamais ceux d'un autre compte).
function summary(userId) {
  let links = 0, bookings = 0, visits = 0;
  db.prepare('SELECT l.activityId, l.categoryKey FROM rdv_links l JOIN activity_members m ON m.activityId = l.activityId AND m.userId = ?').all(userId).forEach((l) => {
    const e = resolve(l.activityId, l.categoryKey);
    if (!e.settings || !e.settings.enabled || e.settings.userId !== userId || !activityRowOk(l.activityId)) return;
    const st = statsFor(l.activityId, l.categoryKey);
    links++; if (st) { bookings += st.bookings; visits += st.visits; }
  });
  return { enabled: links > 0, links, bookings, visits, rate: visits ? Math.min(100, Math.round(100 * bookings / visits)) : 0 };
}
// Endroits (activité, pôle ou secteur) où CETTE personne a des réglages effectifs activés (ligne propre, enabled = 1) : sert à montrer ou cacher le bouton « Rendez-vous » de l'agenda.
// Une ligne désactivée, un endroit qui ne fait qu'hériter, un endroit retiré ou une activité dont on n'est plus membre ne sont pas listés. Jamais les réglages d'un autre compte.
function places(userId) {
  const g = goals(), out = [];
  db.prepare("SELECT s.activityId, s.categoryKey FROM rdv_settings s JOIN activity_members m ON m.activityId = s.activityId AND m.userId = ? WHERE s.userId = ? AND s.enabled = 1 ORDER BY s.activityId, s.categoryKey").all(userId, userId).forEach((r) => {
    const a = db.prepare('SELECT name FROM activities WHERE id = ? AND active = 1').get(r.activityId);
    if (!a) return;
    const k = r.categoryKey;
    if (k && !g.isValidCategoryOrSecteurForActivity(r.activityId, k)) return;
    let pole = null, sectorKey = null, poleLabel = null, sectorLabel = null;
    if (k) {
      const par = g.parentKeyFor(r.activityId, k);
      pole = par || k; sectorKey = par ? k : null;
      poleLabel = g.categoryLabelFor(r.activityId, pole); sectorLabel = par ? g.categoryLabelFor(r.activityId, k) : null;
    }
    const st = statsFor(r.activityId, k);
    out.push({ act: r.activityId, actName: a.name, pole, poleLabel, sectorKey, sectorLabel, links: linkFor(r.activityId, k, false) ? 1 : 0, bookings: st ? st.bookings : 0 });
  });
  return { places: out };
}
// Lien de réservation à montrer sur le profil d'un membre de Communauté (bouton « Réserver ») : celui de ses réglages actifs, l'activité d'abord. null s'il n'en a pas.
function profileLink(userId) {
  const rows = db.prepare("SELECT activityId, categoryKey FROM rdv_settings WHERE userId = ? AND enabled = 1 ORDER BY (categoryKey = '') DESC, updatedAt DESC").all(userId);
  for (let i = 0; i < rows.length; i++) { const tok = linkFor(rows[i].activityId, rows[i].categoryKey, false); if (tok && publicContext(tok)) return tok; }
  return null;
}

module.exports = { history, countVisit, sendConfirmation, move, cancel, moveById, cancelById, bookingView, patchBooking, summary, places, attachOf, profileLink, whenText, DEFAULT_MESSAGE, details, purgeOldContacts, MIN_DURATION, MAX_DURATION, MAX_BUFFER, HORIZON_DAYS, MIN_NOTICE_MIN, CONSENT_VERSION, cleanSettings, resolve, view, save, revert, publicView, publicContext, book, gridFor, isoWeekday, zonedEpoch, addDays, linkFor };
