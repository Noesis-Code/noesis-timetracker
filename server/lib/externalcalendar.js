// Brief "Objectifs — Logique métier", cadré avec Emilien
// (AskUserQuestion : source = flux ICS externe, portée = heures occupées
// uniquement, jamais le contenu des événements). Lecture d'un calendrier
// externe via une URL ICS d'abonnement — symétrique de server/lib/ical.js
// (qui, lui, PRODUIT un ICS sortant) : fichier séparé pour ne pas mélanger
// sortant/entrant. Aucune dépendance ajoutée : Node 24 fournit `fetch`
// nativement.
const db = require('../db');
const dates = require('./dates');
const safefetch = require('./safefetch');
const secretbox = require('./secretbox');

function ensureTable() {
  // userId est un identifiant TEXTE (uuid) ; l'ancienne colonne INTEGER refusait toute écriture.
  // La table n'a jamais pu contenir de ligne (aucun écran), on la recrée.
  try {
    const col = db.prepare('PRAGMA table_info(external_calendar_subscriptions)').all().find((c) => c.name === 'userId');
    if (col && /INT/i.test(col.type)) db.exec('DROP TABLE external_calendar_subscriptions');
  } catch (e) { /* table absente */ }
  db.exec(`CREATE TABLE IF NOT EXISTS external_calendar_subscriptions (
    userId TEXT PRIMARY KEY,
    icsUrl TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  )`);
  // PLUSIEURS adresses par personne (une ligne par adresse). Depuis le 23 déc. 2026 l'adresse (souvent un lien privé) est CHIFFRÉE au repos
  // (server/lib/secretbox.js) : urlEnc = valeur chiffrée liée au compte, urlHash = index aveugle pour refuser les doublons.
  const cols = db.prepare('PRAGMA table_info(external_calendar_urls)').all().map((c) => c.name);
  if (!cols.length) createUrlsTable('external_calendar_urls');
  else if (!cols.includes('urlEnc')) migrateLegacyUrls();
  // Ancienne table (une adresse par personne) : reprise chiffrée, puis vidée. Sans clé de chiffrement, elle reste telle quelle.
  if (!legacyPlain && secretbox.available()) {
    for (const r of db.prepare('SELECT userId, icsUrl, updatedAt FROM external_calendar_subscriptions').all()) insertSealed(r.userId, r.icsUrl, r.updatedAt);
    db.exec('DELETE FROM external_calendar_subscriptions');
  }
}
let legacyPlain = false; // vrai seulement si l'ancienne colonne en clair n'a pas pu être migrée (aucune clé sur un serveur hébergé)
function createUrlsTable(name) {
  db.exec(`CREATE TABLE ${name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    urlEnc TEXT NOT NULL,
    urlHash TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    UNIQUE (userId, urlHash)
  )`);
}
const aadOf = (userId) => 'ics|' + userId;
function insertSealed(userId, url, createdAt, id) {
  const sql = id == null
    ? 'INSERT OR IGNORE INTO external_calendar_urls (userId, urlEnc, urlHash, createdAt) VALUES (?, ?, ?, ?)'
    : 'INSERT OR IGNORE INTO external_calendar_urls (id, userId, urlEnc, urlHash, createdAt) VALUES (?, ?, ?, ?, ?)';
  const vals = [userId, secretbox.seal(url, aadOf(userId)), secretbox.blindIndex(url, 'ics|' + userId), createdAt || new Date().toISOString()];
  db.prepare(sql).run(...(id == null ? vals : [id, ...vals]));
}
function migrateLegacyUrls() {
  if (!secretbox.available()) { legacyPlain = true; console.warn('[calendrier] adresses non chiffrées : aucune clé de chiffrement configurée (CONNEXIONS_SECRET).'); return; }
  db.exec('BEGIN');
  try {
    const old = db.prepare('SELECT id, userId, icsUrl, createdAt FROM external_calendar_urls ORDER BY id').all();
    createUrlsTable('external_calendar_urls_v2');
    db.exec('ALTER TABLE external_calendar_urls RENAME TO external_calendar_urls_old');
    db.exec('ALTER TABLE external_calendar_urls_v2 RENAME TO external_calendar_urls');
    for (const r of old) insertSealed(r.userId, r.icsUrl, r.createdAt, r.id);
    db.exec('DROP TABLE external_calendar_urls_old');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
ensureTable();

const MAX_URLS = 10;

// [{ id, icsUrl }] déchiffrées (usage serveur et propriétaire seulement). Une adresse illisible (clé changée) reste listée, vide, pour pouvoir être retirée.
function listUrls(userId) {
  if (legacyPlain) return db.prepare('SELECT id, icsUrl FROM external_calendar_urls WHERE userId = ? ORDER BY id').all(userId);
  return db.prepare('SELECT id, urlEnc FROM external_calendar_urls WHERE userId = ? ORDER BY id').all(userId).map((r) => {
    try { return { id: r.id, icsUrl: secretbox.open(r.urlEnc, aadOf(userId)) }; } catch (e) { return { id: r.id, icsUrl: '', unreadable: true }; }
  });
}

function addUrl(userId, icsUrl) {
  if (listUrls(userId).length >= MAX_URLS) {
    throw Object.assign(new Error('Vous pouvez enregistrer ' + MAX_URLS + ' adresses au maximum.'), { statusCode: 400 });
  }
  if (legacyPlain || !secretbox.available()) throw Object.assign(new Error("Le chiffrement n'est pas configuré sur ce serveur."), { statusCode: 503 });
  clearBusyCache(userId);
  insertSealed(userId, icsUrl);
}

function removeUrl(userId, id) {
  clearBusyCache(userId);
  db.prepare('DELETE FROM external_calendar_urls WHERE userId = ? AND id = ?').run(userId, id);
}

// Parseur minimal : seuls DTSTART/DTEND de chaque VEVENT nous intéressent
// (décision Emilien : compter les heures occupées, jamais lire le contenu
// des événements — SUMMARY/DESCRIPTION ne sont même pas extraits). Pas de
// gestion de RRULE (récurrence) à ce stade — limitation connue et assumée,
// un événement récurrent ne compte que sur son occurrence explicitement
// listée (le cas échéant) dans le flux.
function parseIcsBusyIntervals(icsText) {
  // Dépliage des lignes ICS repliées (RFC 5545 : une continuation commence
  // par un espace ou une tabulation) avant tout découpage.
  const lines = String(icsText).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r\n|\n/);
  const intervals = [];
  let cur = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') { if (cur && cur.start && cur.end) intervals.push(cur); cur = null; continue; }
    if (!cur) continue;
    const m = line.match(/^(DTSTART|DTEND)[^:]*:(.+)$/);
    if (!m) continue;
    const d = parseIcsDate(m[2].trim());
    if (d) { cur[m[1] === 'DTSTART' ? 'start' : 'end'] = d; if (m[1] === 'DTSTART') cur.allDay = /^\d{8}$/.test(m[2].trim()); }
  }
  return intervals;
}

function parseIcsDate(value) {
  // Formats gérés : YYYYMMDDTHHMMSSZ, YYYYMMDDTHHMMSS (traité comme UTC,
  // limite acceptée — pas de fuseau par utilisateur stocké sur ce projet,
  // même limite déjà acceptée par subscriptioncron.js/goal_period_due_reminders),
  // YYYYMMDD (événement journée entière).
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(T(\d{2})(\d{2})(\d{2})Z?)?$/);
  if (!m) return null;
  if (!m[4]) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[5], +m[6], +m[7]));
}

// Plusieurs agendas : l'union des plages (deux rendez-vous qui se chevauchent ne comptent qu'une fois).
function busyMinutesForTexts(texts, isoDate) {
  const dayStart = new Date(isoDate + 'T00:00:00Z');
  const dayEnd = new Date(isoDate + 'T23:59:59Z');
  const spans = [];
  texts.forEach((txt) => {
    for (const ev of parseIcsBusyIntervals(txt)) {
      const start = ev.start < dayStart ? dayStart : ev.start;
      const end = ev.end > dayEnd ? dayEnd : ev.end;
      if (end > start) spans.push([start.getTime(), end.getTime()]);
    }
  });
  spans.sort((a, b) => a[0] - b[0]);
  let minutes = 0; let curEnd = -Infinity;
  spans.forEach(([a, b]) => {
    const from = Math.max(a, curEnd);
    if (b > from) { minutes += (b - from) / 60000; curEnd = b; }
  });
  return Math.round(minutes);
}

// Plages occupées d'un jour, fusionnées, en « HH:MM » dans le fuseau de l'appareil (tzOffset = Date.getTimezoneOffset(), en minutes). Heures seulement : jamais le titre (règle d'Émilien, inchangée).
// Un événement « journée entière » ne donne pas d'heures : il est renvoyé à part ({ allDay: true }).
function busySlotsForTexts(texts, isoDate, tzOffset) {
  const off = Number.isFinite(tzOffset) && Math.abs(tzOffset) <= 840 ? Math.round(tzOffset) : 0;
  const dayStart = new Date(Date.parse(isoDate + 'T00:00:00Z') + off * 60000); // minuit local, exprimé en UTC
  const dayEnd = new Date(dayStart.getTime() + 86400000 - 1000);
  const spans = [];
  let allDay = false;
  texts.forEach((txt) => {
    for (const ev of parseIcsBusyIntervals(txt)) {
      if (ev.allDay) { if (ev.start < new Date(Date.parse(isoDate + 'T00:00:00Z') + 86400000) && ev.end > new Date(Date.parse(isoDate + 'T00:00:00Z'))) allDay = true; continue; }
      const start = ev.start < dayStart ? dayStart : ev.start;
      const end = ev.end > dayEnd ? dayEnd : ev.end;
      if (end > start) spans.push([start.getTime(), end.getTime()]);
    }
  });
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [];
  spans.forEach(([a, b]) => {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else merged.push([a, b]);
  });
  const hm = (ms) => new Date(ms - off * 60000).toISOString().slice(11, 16);
  const out = merged.map(([a, b]) => ({ from: hm(a), to: hm(b) }));
  if (allDay) out.unshift({ allDay: true });
  return out;
}

// Événements créés dans l'app (9 déc. 2026, Gaspard) : table propre, heures locales saisies ('HH:MM'), jamais envoyés vers un calendrier externe.
db.exec(`CREATE TABLE IF NOT EXISTS user_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL,
  title TEXT NOT NULL,
  day TEXT NOT NULL,
  fromTime TEXT NOT NULL,
  toTime TEXT NOT NULL,
  allDay INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
)`);
// Rattachement (9 déc. 2026) : activité, pôle ou secteur (facultatif) ; colonnes ajoutées sans toucher aux événements existants.
(function () {
  const cols = db.prepare('PRAGMA table_info(user_events)').all().map((c) => c.name);
  if (!cols.includes('activityId')) db.exec('ALTER TABLE user_events ADD COLUMN activityId INTEGER');
  if (!cols.includes('poleKey')) db.exec('ALTER TABLE user_events ADD COLUMN poleKey TEXT');
  if (!cols.includes('sectorKey')) db.exec('ALTER TABLE user_events ADD COLUMN sectorKey TEXT');
  if (!cols.includes('sectorLabel')) db.exec('ALTER TABLE user_events ADD COLUMN sectorLabel TEXT');
  if (!cols.includes('note')) db.exec('ALTER TABLE user_events ADD COLUMN note TEXT'); // note libre (500 caractères au plus)
})();
// Valide un événement saisi (création et modification) ; refuse plutôt que corriger.
function cleanUserEvent(userId, e) {
  const title = String(e.title || '').trim().slice(0, 100);
  if (!title) throw new Error('Titre requis.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.day || '')) || !(Date.parse(e.day + 'T00:00:00Z') >= 0) || new Date(e.day + 'T00:00:00Z').toISOString().slice(0, 10) !== e.day) throw new Error('Jour invalide.');
  const allDay = !!e.allDay, t = /^([01]\d|2[0-3]):[0-5]\d$/;
  const from = allDay ? '00:00' : String(e.from || ''), to = allDay ? '24:00' : String(e.to || '');
  if (!allDay && (!t.test(from) || !t.test(to) || to <= from)) throw new Error('Heures invalides.');
  let act = null, pole = null, sk = null, sl = null;
  if (e.activityId != null && e.activityId !== '') {
    act = Number(e.activityId);
    if (!Number.isInteger(act) || !db.prepare('SELECT 1 FROM activity_members WHERE activityId = ? AND userId = ?').get(act, userId)) throw new Error('Activité invalide.');
    if (e.poleKey) pole = String(e.poleKey).slice(0, 80);
    if (pole && e.sectorKey) sk = String(e.sectorKey).slice(0, 80);
    if (pole && e.sectorLabel) sl = String(e.sectorLabel).slice(0, 100);
  }
  if (e.note != null && typeof e.note !== 'string') throw new Error('Note invalide.');
  const note = String(e.note || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (note.length > 500) throw new Error('Note : 500 caractères au plus.');
  return { title, day: e.day, from, to, allDay, act, pole, sk, sl, note: note || null };
}
function addUserEvent(userId, e) {
  const v = cleanUserEvent(userId, e);
  const r = db.prepare('INSERT INTO user_events (userId, title, day, fromTime, toTime, allDay, createdAt, activityId, poleKey, sectorKey, sectorLabel, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(userId, v.title, v.day, v.from, v.to, v.allDay ? 1 : 0, new Date().toISOString(), v.act, v.pole, v.sk, v.sl, v.note);
  return { id: Number(r.lastInsertRowid) };
}
// Lecture / modification d'un événement du propriétaire (404 pour tout autre compte).
function getUserEvent(userId, id) {
  const r = db.prepare('SELECT id, title, day, fromTime, toTime, allDay, note, activityId, poleKey, sectorKey, sectorLabel FROM user_events WHERE id = ? AND userId = ?').get(Number(id), userId);
  if (!r) throw Object.assign(new Error('Événement introuvable.'), { statusCode: 404 });
  return { id: r.id, title: r.title, day: r.day, from: r.fromTime, to: r.toTime, allDay: !!r.allDay, note: r.note || '', activityId: r.activityId, poleKey: r.poleKey, sectorKey: r.sectorKey, sectorLabel: r.sectorLabel };
}
function updateUserEvent(userId, id, e) {
  getUserEvent(userId, id);
  const v = cleanUserEvent(userId, e);
  db.prepare('UPDATE user_events SET title = ?, day = ?, fromTime = ?, toTime = ?, allDay = ?, activityId = ?, poleKey = ?, sectorKey = ?, sectorLabel = ?, note = ? WHERE id = ? AND userId = ?').run(v.title, v.day, v.from, v.to, v.allDay ? 1 : 0, v.act, v.pole, v.sk, v.sl, v.note, Number(id), userId);
  return getUserEvent(userId, id);
}
function userEventsInRange(userId, from, to) {
  return db.prepare('SELECT id, note, title, day, fromTime, toTime, allDay, activityId, poleKey, sectorKey, sectorLabel FROM user_events WHERE userId = ? AND day >= ? AND day <= ? ORDER BY day, fromTime').all(userId, from, to);
}
// Rendez-vous pris par des clients (9 déc. 2026) : affichés comme événements (nom du client et heure seulement, jamais courriel ni note), rattachés au pôle/secteur du lien.
function rdvEventsInRange(userId, from, to, off) {
  const lo = Date.parse(from + 'T00:00:00Z') + off * 60000 - 86400000, hi = Date.parse(to + 'T00:00:00Z') + off * 60000 + 2 * 86400000;
  let rows = [];
  try { require('./rendezvous'); rows = db.prepare('SELECT id, activityId, categoryKey, startMs, endMs, name, platformName, affSet, affAct, affPole, affSector, affSectorLabel FROM rdv_bookings WHERE ownerUserId = ? AND startMs >= ? AND startMs < ? ORDER BY startMs').all(userId, lo, hi); } catch (e) { return []; }
  const hm = (ms) => new Date(ms - off * 60000).toISOString().slice(11, 16), attachOf = require('./rendezvous').attachOf;
  return rows.map((r) => {
    const day = new Date(r.startMs - off * 60000).toISOString().slice(0, 10), at = attachOf(r) || {};
    return { day, from: hm(r.startMs), to: hm(r.endMs), title: r.name ? 'Rendez-vous – ' + r.name : 'Rendez-vous', rdv: true, rdvId: r.id, name: r.name, via: r.platformName || '', act: at.act == null ? null : at.act, pole: at.pole || null, sectorKey: at.sectorKey || null, sector: at.sector || null };
  }).filter((r) => r.day >= from && r.day <= to);
}
// Événements par jour avec leur TITRE (9 déc. 2026, demande de Gaspard ; données de test) : { 'AAAA-MM-JJ': [{ title, from, to, allDay }] }, 42 jours au plus, un seul téléchargement des calendriers.
// Limite connue : pas de récurrence (RRULE). Le texte de consentement (Loi 25) doit couvrir l'affichage des titres avant la mise en production.
async function eventsForUser(userId, from, to, tzOffset) {
  const urls = listUrls(userId);
  const texts = [];
  for (const u of urls) {
    try {
      const res = await safefetch.safeGetText(u.icsUrl);
      if (res.ok) texts.push(res.text);
    } catch (e) { /* une adresse injoignable ou refusée n'empêche pas les autres */ }
  }
  const own = userEventsInRange(userId, from, to);
  const off = Number.isFinite(tzOffset) && Math.abs(tzOffset) <= 840 ? Math.round(tzOffset) : 0;
  const rdv = rdvEventsInRange(userId, from, to, off);
  if (!texts.length && !own.length && !rdv.length) return null;
  const hm = (ms) => new Date(ms - off * 60000).toISOString().slice(11, 16);
  const events = [];
  texts.forEach((txt) => parseIcsEvents(txt).forEach((e) => events.push(e)));
  const out = {};
  for (let d = Date.parse(from + 'T00:00:00Z'), end = Date.parse(to + 'T00:00:00Z'), i = 0; d <= end && i < 42; d += 86400000, i++) {
    const iso = new Date(d).toISOString().slice(0, 10);
    const dayStart = d + off * 60000, dayEnd = dayStart + 86400000;
    const list = [];
    events.forEach((e) => {
      if (e.allDay) { if (e.start.getTime() < d + 86400000 && e.end.getTime() > d) list.push({ title: e.summary, from: '00:00', to: '24:00', allDay: true }); return; }
      const a = Math.max(e.start.getTime(), dayStart), b = Math.min(e.end.getTime(), dayEnd);
      if (b > a) list.push({ title: e.summary, from: hm(a), to: b === dayEnd ? '24:00' : hm(b), allDay: false });
    });
    own.forEach((o) => { if (o.day === iso) list.push({ id: o.id, note: o.note || '', title: o.title, from: o.fromTime, to: o.toTime, allDay: !!o.allDay, own: true, act: o.activityId, pole: o.poleKey, sectorKey: o.sectorKey, sector: o.sectorLabel }); });
    rdv.forEach((r) => { if (r.day === iso) list.push({ title: r.title, from: r.from, to: r.to, allDay: false, rdv: true, rdvId: r.rdvId, name: r.name, via: r.via, act: r.act, pole: r.pole, sectorKey: r.sectorKey, sector: r.sector }); });
    list.sort((x, y) => (x.allDay === y.allDay ? 0 : x.allDay ? -1 : 1) || (x.from < y.from ? -1 : x.from > y.from ? 1 : 0));
    if (list.length) out[iso] = list;
  }
  return out;
}
async function busySlotsForUser(userId, isoDate, tzOffset) {
  const urls = listUrls(userId);
  if (!urls.length) return null;
  const texts = [];
  for (const u of urls) {
    try {
      const res = await safefetch.safeGetText(u.icsUrl);
      if (res.ok) texts.push(res.text);
    } catch (e) { /* une adresse injoignable ou refusée n'empêche pas les autres */ }
  }
  return texts.length ? busySlotsForTexts(texts, isoDate, tzOffset) : null;
}

// Va chercher le flux ICS de l'utilisateur et calcule ses minutes occupées
// pour isoDate. Retourne null si aucun abonnement n'est configuré (signal
// ABSENT, jamais zéro — pour que l'appelant sache distinguer
// « pas de calendrier externe » de « journée libre »). Lève une erreur si le
// flux est injoignable — laissée à l'appelant de
// décider comment se replier (jamais bloquant pour le reste du calcul).
async function busyMinutesTodayForUser(userId, isoDate) {
  const urls = listUrls(userId);
  if (!urls.length) return null;
  const texts = [];
  for (const u of urls) {
    try {
      const res = await safefetch.safeGetText(u.icsUrl);
      if (res.ok) texts.push(res.text);
    } catch (e) { /* une adresse injoignable ou refusée n'empêche pas les autres */ }
  }
  return texts.length ? busyMinutesForTexts(texts, isoDate) : null;
}

// Cache mémoire (15 min) des minutes occupées : le calcul de la liste du jour est synchrone, la lecture du flux ne l'est pas.
const busyCache = new Map();
const BUSY_TTL_MS = 15 * 60 * 1000;

function cachedBusyMinutes(userId, isoDate) {
  const hit = busyCache.get(userId + '|' + isoDate);
  return hit && Date.now() - hit.at < BUSY_TTL_MS ? hit.minutes : null;
}

// Jamais bloquant : flux injoignable -> on garde null (aucune réduction).
async function refreshBusy(userId, isoDate) {
  if (cachedBusyMinutes(userId, isoDate) != null || !listUrls(userId).length) return;
  try {
    const minutes = await busyMinutesTodayForUser(userId, isoDate);
    if (minutes != null) busyCache.set(userId + '|' + isoDate, { minutes, at: Date.now() });
  } catch (e) { /* ignoré */ }
}

function clearBusyCache(userId) {
  textCache.delete(userId);
  Array.from(busyCache.keys()).forEach((k) => { if (k.startsWith(userId + '|')) busyCache.delete(k); });
}

// ---------- Capacité par jour selon l'agenda (demande d'Émilien, offre gratuite incluse) ----------
// Les TITRES des événements sont lus UNIQUEMENT pour les comparer, en mémoire, aux mots des règles de l'utilisateur
// ; ils ne sont ni stockés ni journalisés ni envoyés à l'IA.
//  - règle « aucune tâche » -> capacité 0 ; « temps limité » -> son maximum ; plusieurs règles le même jour : la plus restrictive gagne ;
//  - aucune règle applicable -> heures par défaut (« tous les autres jours »), ou pas de limite si vides.
const DEFAULT_VACATION_WORDS = ['vacances', 'congé', 'férié'];
const MAX_DAY_MINUTES = 1440;

db.exec(`CREATE TABLE IF NOT EXISTS external_calendar_settings (
  userId TEXT PRIMARY KEY,
  workPatterns TEXT NOT NULL DEFAULT '[]',
  vacationWords TEXT,
  workDayMinutes INTEGER,
  freeDayMinutes INTEGER
)`);
// RÈGLES (« si le titre contient … -> aucune tâche / temps limité ») à la place des 4 champs.
// Colonne rules (JSON) ; freeDayMinutes devient les heures par défaut (« tous les autres jours »).
try { db.exec('ALTER TABLE external_calendar_settings ADD COLUMN rules TEXT'); } catch (e) { /* déjà ajoutée */ }

const MAX_RULES = 20;

function cleanWords(list) {
  const arr = Array.isArray(list) ? list : (typeof list === 'string' ? list.split(/[,;\n]/) : []);
  const seen = new Set();
  const out = [];
  arr.forEach((w) => {
    if (typeof w !== 'string') return;
    const v = w.trim().slice(0, 60);
    const k = v.toLowerCase();
    if (v && !seen.has(k)) { seen.add(k); out.push(v); }
  });
  return out.slice(0, 20);
}

function minutesOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_DAY_MINUTES) {
    throw Object.assign(new Error('Durée invalide : un nombre de minutes entre 0 et ' + MAX_DAY_MINUTES + '.'), { statusCode: 400 });
  }
  return n;
}

// Valide une liste de règles [{words, mode:'none'|'limit', maxMinutes}] ; lève 400 si hors limites.
function cleanRules(list) {
  if (!Array.isArray(list)) return [];
  if (list.length > MAX_RULES) throw Object.assign(new Error('Vous pouvez créer ' + MAX_RULES + ' règles au maximum.'), { statusCode: 400 });
  const out = [];
  list.forEach((r) => {
    if (!r || typeof r !== 'object') return;
    const words = cleanWords(r.words);
    if (!words.length) return; // règle sans mot : ignorée
    if (r.mode !== 'none' && r.mode !== 'limit') throw Object.assign(new Error('Mode de règle invalide.'), { statusCode: 400 });
    if (r.mode === 'none') { out.push({ words, mode: 'none', maxMinutes: null }); return; }
    const m = minutesOrNull(r.maxMinutes);
    if (m == null) throw Object.assign(new Error('Indiquez un maximum d\u2019heures pour une règle à temps limité.'), { statusCode: 400 });
    out.push({ words, mode: 'limit', maxMinutes: m });
  });
  return out;
}

function parseJsonArray(v, d) { try { const a = JSON.parse(v); return Array.isArray(a) ? a : d; } catch (e) { return d; } }

// Migration (idempotente) : anciens réglages -> règles. Vacances = « aucune tâche » ; mots travail ailleurs + X h = « temps limité ».
function rulesFromLegacy(r) {
  const out = [];
  const vac = r.vacationWords != null ? cleanWords(parseJsonArray(r.vacationWords, DEFAULT_VACATION_WORDS)) : DEFAULT_VACATION_WORDS.slice();
  if (vac.length) out.push({ words: vac, mode: 'none', maxMinutes: null });
  const work = cleanWords(parseJsonArray(r.workPatterns, []));
  if (work.length && r.workDayMinutes != null) out.push({ words: work, mode: 'limit', maxMinutes: r.workDayMinutes });
  return out;
}

function migrateLegacySettings() {
  db.prepare('SELECT * FROM external_calendar_settings WHERE rules IS NULL').all().forEach((r) => {
    db.prepare('UPDATE external_calendar_settings SET rules = ? WHERE userId = ? AND rules IS NULL')
      .run(JSON.stringify(rulesFromLegacy(r)), r.userId);
  });
}
migrateLegacySettings();

function getSettings(userId) {
  const r = db.prepare('SELECT * FROM external_calendar_settings WHERE userId = ?').get(userId);
  if (!r) return { rules: [{ words: DEFAULT_VACATION_WORDS.slice(), mode: 'none', maxMinutes: null }], defaultMinutes: null };
  let rules;
  try { rules = r.rules != null ? cleanRules(parseJsonArray(r.rules, [])) : rulesFromLegacy(r); } catch (e) { rules = []; }
  return { rules, defaultMinutes: null /* 18 oct. 2026 : plafond « tous les autres jours » supprimé ; toute valeur déjà enregistrée est ignorée */ };
}

function setSettings(userId, body) {
  const b = body || {};
  const cur = getSettings(userId);
  const next = {
    rules: b.rules !== undefined ? cleanRules(b.rules) : cur.rules,
    defaultMinutes: b.defaultMinutes !== undefined ? minutesOrNull(b.defaultMinutes) : cur.defaultMinutes,
  };
  db.prepare(`INSERT INTO external_calendar_settings (userId, rules, freeDayMinutes) VALUES (?, ?, ?)
    ON CONFLICT(userId) DO UPDATE SET rules = excluded.rules, freeDayMinutes = excluded.freeDayMinutes`)
    .run(userId, JSON.stringify(next.rules), next.defaultMinutes);
  return getSettings(userId);
}

function foldText(v) { return String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

// Événements avec titre : [{start, end, summary}] (dates en UTC, même limite de fuseau que plus haut).
function parseIcsEvents(icsText) {
  const lines = String(icsText).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r\n|\n/);
  const out = [];
  let cur = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.start) { if (!cur.end) cur.end = new Date(cur.start.getTime() + 86400000); out.push({ start: cur.start, end: cur.end, summary: cur.summary || '', allDay: !!cur.allDay }); }
      cur = null; continue;
    }
    if (!cur) continue;
    const m = line.match(/^(DTSTART|DTEND|SUMMARY)[^:]*:(.*)$/);
    if (!m) continue;
    if (m[1] === 'SUMMARY') { cur.summary = m[2].replace(/\\([,;nN\\])/g, (x, c) => (c === 'n' || c === 'N' ? ' ' : c)); continue; }
    const d = parseIcsDate(m[2].trim());
    if (d) { cur[m[1] === 'DTSTART' ? 'start' : 'end'] = d; if (m[1] === 'DTSTART') cur.allDay = /^\d{8}$/.test(m[2].trim()); }
  }
  return out;
}

// PURE. Capacité (minutes) d'un jour : chaque règle dont un mot figure dans le titre d'un événement du jour s'applique
// (« aucune tâche » = 0, « temps limité » = son maximum) ; la plus restrictive gagne ; aucune règle -> heures par défaut (ou null = pas de limite).
function dayCapacityFromTexts(texts, isoDate, settings, tz) {
  const dayStart = new Date(isoDate + 'T00:00:00Z').getTime();
  const dayEnd = dayStart + 86400000;
  const rules = (settings.rules || []).map((r) => ({
    words: (r.words || []).map(foldText).filter(Boolean),
    cap: r.mode === 'none' ? 0 : (Number.isFinite(r.maxMinutes) ? r.maxMinutes : null),
  })).filter((r) => r.words.length && r.cap != null);
  let best = null;
  texts.forEach((txt) => {
    parseIcsEvents(txt).forEach((ev) => {
      if (ev.allDay) { if (!(ev.start.getTime() < dayEnd && ev.end.getTime() > dayStart)) return; } // journée entière : date du calendrier, sans fuseau
      else {
        // Événement horodaté (UTC) : jours LOCAUX couverts, dans le fuseau de l'utilisateur.
        const zone = tz || dates.DEFAULT_TIMEZONE;
        const first = dates.isoDateOf(ev.start, zone);
        const lastD = dates.isoDateOf(new Date(Math.max(ev.start.getTime(), ev.end.getTime() - 1)), zone);
        if (isoDate < first || isoDate > lastD) return;
      }
      const title = foldText(ev.summary);
      rules.forEach((r) => { if (r.words.some((w) => title.includes(w)) && (best == null || r.cap < best)) best = r.cap; });
    });
  });
  if (best != null) return best;
  return settings.defaultMinutes != null ? settings.defaultMinutes : null;
}

// Cache mémoire (15 min) des TEXTES des flux : permet de calculer la capacité de plusieurs jours de façon synchrone.
const textCache = new Map();
async function refreshTexts(userId) {
  const hit = textCache.get(userId);
  if (hit && Date.now() - hit.at < BUSY_TTL_MS) return hit.texts;
  const urls = listUrls(userId);
  if (!urls.length) { textCache.delete(userId); return null; }
  const texts = [];
  for (const u of urls) {
    try {
      const res = await safefetch.safeGetText(u.icsUrl);
      if (res.ok) texts.push(res.text);
    } catch (e) { /* une adresse injoignable ou refusée n'empêche pas les autres */ }
  }
  if (!texts.length) return null; // jamais bloquant : aucune capacité imposée
  textCache.set(userId, { texts, at: Date.now() });
  return texts;
}

// Capacités des jours demandés : { 'YYYY-MM-DD': minutes } (jours sans limite absents). Agenda absent/injoignable -> {}.
async function dayCapacities(userId, days, tz) {
  try {
    const texts = await refreshTexts(userId);
    if (!texts) return {};
    const settings = getSettings(userId);
    const out = {};
    days.forEach((d) => { const c = dayCapacityFromTexts(texts, d, settings, tz); if (c != null) out[d] = c; });
    return out;
  } catch (e) { return {}; }
}

// Même calcul, SYNCHRONE, à partir du cache (jamais de réseau) : { jour: minutes } ; {} si le cache est vide ou périmé.
function cachedDayCapacities(userId, days, tz) {
  try {
    const hit = textCache.get(userId);
    if (!hit || Date.now() - hit.at >= BUSY_TTL_MS) return {};
    const settings = getSettings(userId), out = {};
    days.forEach((d) => { const c = dayCapacityFromTexts(hit.texts, d, settings, tz); if (c != null) out[d] = c; });
    return out;
  } catch (e) { return {}; }
}

module.exports = {
  cachedDayCapacities,
  getSettings, setSettings, migrateLegacySettings, parseIcsEvents, dayCapacityFromTexts, dayCapacities, DEFAULT_VACATION_WORDS,
  cachedBusyMinutes,
  refreshBusy,
  listUrls,
  addUrl,
  removeUrl,
  busyMinutesTodayForUser,
  busySlotsForTexts,
  busySlotsForUser,
  eventsForUser,
  addUserEvent,
  getUserEvent,
  updateUserEvent,
};
