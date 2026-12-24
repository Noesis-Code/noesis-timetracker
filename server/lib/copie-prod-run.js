// Orchestrateur de la copie prod → staging : télécharge (lecture seule) la dernière sauvegarde R2 de la PRODUCTION,
// la déchiffre dans un fichier temporaire, puis appelle `syncAccount`. STAGING SEULEMENT.
// Variables Railway (staging uniquement) — NOMS seulement, jamais de valeurs dans le dépôt :
//   PROD_BACKUP_R2_ENDPOINT, PROD_BACKUP_R2_REGION, PROD_BACKUP_R2_BUCKET,
//   PROD_BACKUP_R2_ACCESS_KEY_ID, PROD_BACKUP_R2_SECRET_ACCESS_KEY  (jeton R2 en LECTURE SEULE),
//   PROD_BACKUP_R2_PREFIX (facultatif, défaut « noesis-backups/ »),
//   PROD_BACKUP_KEY (clé AES de déchiffrement des sauvegardes de la prod, 64 hex = NOESIS_BACKUP_KEY de la prod),
//   PROD_COPY_TARGET_USER_ID (compte staging qui reçoit la copie — obligatoire),
//   PROD_COPY_SOURCE_USER_ID ou PROD_COPY_SOURCE_NAME (défaut « Emilien Morel »),
//   PROD_COPY_SCHEDULE=1 (active la copie nocturne), PROD_COPY_APPLY=1 (la nocturne écrit ; sinon simulation seulement).
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');
const { makeClient } = require('./r2client');
const { decryptBuffer } = require('./backup');
const copie = require('./copie-prod');

function readProdConfig(env = process.env) {
  const need = ['PROD_BACKUP_R2_ENDPOINT', 'PROD_BACKUP_R2_REGION', 'PROD_BACKUP_R2_BUCKET', 'PROD_BACKUP_R2_ACCESS_KEY_ID', 'PROD_BACKUP_R2_SECRET_ACCESS_KEY', 'PROD_BACKUP_KEY'];
  const missing = need.filter((n) => !env[n]);
  if (missing.length) return { ok: false, missing };
  if (!/^[0-9a-fA-F]{64}$/.test(env.PROD_BACKUP_KEY)) return { ok: false, missing: [], badKey: true };
  return { ok: true, key: Buffer.from(env.PROD_BACKUP_KEY, 'hex'), prefix: env.PROD_BACKUP_R2_PREFIX || 'noesis-backups/',
    client: makeClient({ bucket: env.PROD_BACKUP_R2_BUCKET, accessKeyId: env.PROD_BACKUP_R2_ACCESS_KEY_ID, secretAccessKey: env.PROD_BACKUP_R2_SECRET_ACCESS_KEY, endpoint: env.PROD_BACKUP_R2_ENDPOINT, region: env.PROD_BACKUP_R2_REGION }) };
}

// Télécharge + déchiffre la sauvegarde (la plus récente, ou `key`) vers un fichier temporaire. Lecture seule : seuls list/get sont appelés.
const MIN_BACKUP_BYTES = 200 * 1024; // en dessous : sauvegarde suspecte (base presque vide), refusée

// `opts.name` : fichier précis (nom ou clé complète) ; `opts.after` : date ISO, ignore les sauvegardes antérieures.
async function fetchLatestBackup(cfg, opts = {}) {
  if (typeof opts === 'string') opts = { name: opts };
  const objs = await cfg.client.listObjects(cfg.prefix);
  let meta;
  if (opts.name) {
    const k = opts.name.includes('/') ? opts.name : cfg.prefix + opts.name;
    meta = objs.find((o) => o.key === k) || { key: k, size: 0, lastModified: '' };
  } else {
    let list = objs.slice();
    if (opts.after) {
      const t = Date.parse(opts.after);
      if (Number.isNaN(t)) throw new Error('--apres : date ISO invalide.');
      list = list.filter((o) => Date.parse(o.lastModified) > t);
    }
    list.sort((a, b) => (a.key < b.key ? 1 : -1));
    if (!list.length) throw new Error('Aucune sauvegarde de la production trouvée' + (opts.after ? ' après ' + opts.after : '') + '.');
    meta = list[0];
  }
  const raw = zlib.gunzipSync(decryptBuffer(await cfg.client.getObject(meta.key), cfg.key));
  if (raw.length < MIN_BACKUP_BYTES) throw new Error('Sauvegarde refusée : base de ' + Math.round(raw.length / 1024) + ' ko (< 200 ko), anormalement petite — probablement pas celle de la production (' + meta.key + ').');
  const file = path.join(os.tmpdir(), 'prod-copy-' + Date.now() + '.db');
  fs.writeFileSync(file, raw);
  // Les 3 sauvegardes voisines (les plus proches dans le temps), pour pouvoir en forcer une par --sauvegarde.
  const t0 = Date.parse(meta.lastModified) || 0;
  const neighbors = objs.filter((o) => o.key !== meta.key).sort((a, b) => Math.abs(Date.parse(a.lastModified) - t0) - Math.abs(Date.parse(b.lastModified) - t0)).slice(0, 3).sort((a, b) => (a.key < b.key ? -1 : 1)).map((o) => ({ key: o.key, size: o.size, lastModified: o.lastModified }));
  return { file, key: meta.key, size: meta.size, lastModified: meta.lastModified, rawBytes: raw.length, neighbors };
}

function cleanup(file) { for (const s of ['', '-wal', '-shm']) { try { fs.unlinkSync(file + s); } catch (_) { /* absent */ } } }

// Cœur testable : sauvegarde déjà sur disque (srcFile) → staging (dst).
function copyFromFile(srcFile, dst, opts, env = process.env) {
  copie.assertStaging(env);
  const src = new DatabaseSync(srcFile, { readOnly: true });
  try {
    const srcUser = copie.findSourceUser(src, env);
    const dstUserId = opts.dstUserId || env.PROD_COPY_TARGET_USER_ID;
    if (!dstUserId) {
      const cands = dst.prepare('SELECT id, name, lastName FROM users ORDER BY name').all().map((u) => u.id + ' = ' + u.name + (u.lastName ? ' ' + u.lastName : ''));
      throw new Error('PROD_COPY_TARGET_USER_ID manquant. Comptes staging : ' + cands.join(' ; '));
    }
    // Garde : la sauvegarde doit contenir le compte source ET au moins une activité (sinon ce n'est pas la prod).
    if (!src.prepare('SELECT 1 FROM activities WHERE ownerId = ? LIMIT 1').get(srcUser.id)) throw new Error('Sauvegarde refusée : le compte « ' + srcUser.name + ' » n\'a aucune activité dans cette base (probablement une sauvegarde de staging ou vide).');
    const report = copie.syncAccount(src, dst, { srcUserId: srcUser.id, dstUserId, apply: !!opts.apply, reset: !!opts.reset, keepStagingOnly: opts.keepStagingOnly });
    report.source = srcUser.name + (srcUser.lastName ? ' ' + srcUser.lastName : '');
    return report;
  } finally { src.close(); }
}

// Diagnostic en lecture seule : liste toutes les sauvegardes du préfixe, puis déchiffre un échantillon
// (les `nbBig` plus grosses + la dernière de chaque jour des `days` derniers jours) et résume leur contenu (aucun nom).
async function inventaire(cfg, opts = {}) {
  const nbBig = opts.nbBig || 15, days = opts.days || 10;
  const objs = (await cfg.client.listObjects(cfg.prefix)).slice().sort((a, b) => (a.key < b.key ? -1 : 1));
  const day = (o) => String(o.lastModified || '').slice(0, 10);
  const perDay = {};
  for (const o of objs) perDay[day(o)] = (perDay[day(o)] || 0) + 1;
  const sample = new Map();
  objs.slice().sort((a, b) => b.size - a.size).slice(0, nbBig).forEach((o) => sample.set(o.key, o));
  const lastOfDay = {};
  for (const o of objs) lastOfDay[day(o)] = o; // trié par clé = chronologique
  Object.keys(lastOfDay).sort().slice(-days).forEach((d) => sample.set(lastOfDay[d].key, lastOfDay[d]));
  const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-_]+/g, ' ');
  const rows = [];
  for (const o of [...sample.values()].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const row = { key: o.key, lastModified: o.lastModified, size: o.size };
    const file = path.join(os.tmpdir(), 'prod-inv-' + Date.now() + '-' + rows.length + '.db');
    try {
      const raw = zlib.gunzipSync(decryptBuffer(await cfg.client.getObject(o.key), cfg.key));
      row.rawBytes = raw.length;
      fs.writeFileSync(file, raw);
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        const n = (t) => { try { return db.prepare('SELECT COUNT(*) n FROM ' + t).get().n; } catch (_) { return '?'; } };
        row.comptes = n('users'); row.activites = n('activities'); row.taches = n('sub_project_items'); row.entrees = n('time_entries');
        const us = db.prepare('SELECT name, lastName FROM users').all().map((u) => norm(u.name + ' ' + u.lastName));
        row.morel = us.filter((u) => /\bmorel\b/.test(u)).length; row.obaton = us.filter((u) => /\bobaton\b/.test(u)).length;
      } finally { db.close(); }
    } catch (e) { row.erreur = e.message; }
    cleanup(file);
    rows.push(row);
  }
  return { total: objs.length, prefix: cfg.prefix, all: objs.map((o) => ({ key: o.key, lastModified: o.lastModified, size: o.size })), perDay, rows };
}

function formatInventaire(r) {
  const kb = (n) => Math.round(n / 1024) + ' ko';
  const L = ['Préfixe ' + r.prefix + ' : ' + r.total + ' sauvegardes.', 'Par jour (UTC) : ' + Object.keys(r.perDay).sort().map((d) => d + '=' + r.perDay[d]).join(', '), 'Toutes (nom | date | taille chiffrée) :'];
  for (const o of r.all) L.push('  ' + o.key.replace(r.prefix, '') + ' | ' + o.lastModified + ' | ' + kb(o.size));
  L.push('Échantillon déchiffré (' + r.rows.length + ') : nom | base | comptes | activités | tâches | entrées | comptes « morel » / « obaton »');
  for (const x of r.rows) L.push('  ' + x.key.replace(r.prefix, '') + ' | ' + (x.erreur ? 'ERREUR ' + x.erreur : kb(x.rawBytes) + ' | ' + x.comptes + ' | ' + x.activites + ' | ' + x.taches + ' | ' + x.entrees + ' | ' + x.morel + ' / ' + x.obaton));
  return L.join('\n');
}

async function runOnce(dst, opts = {}, env = process.env) {
  copie.assertStaging(env);
  const cfg = readProdConfig(env);
  if (!cfg.ok) throw new Error(cfg.badKey ? 'PROD_BACKUP_KEY invalide (64 caractères hexadécimaux).' : 'Variables manquantes : ' + cfg.missing.join(', '));
  const { file, key, size, lastModified, rawBytes, neighbors } = await fetchLatestBackup(cfg, { name: opts.backupKey, after: opts.after });
  try {
    const info = { key, size, lastModified, rawBytes, neighbors };
    try { const s = new DatabaseSync(file, { readOnly: true }); try { info.summary = copie.dbSummary(s); } finally { s.close(); } } catch (_) { /* résumé facultatif */ }
    try {
      const report = copyFromFile(file, dst, opts, env);
      report.backup = key; report.backupInfo = info;
      return report;
    } catch (e) { e.backupInfo = info; throw e; }
  } finally { cleanup(file); }
}

// Copie nocturne (staging seulement, désactivée tant que PROD_COPY_SCHEDULE≠1). Heure de Montréal, vers 3 h.
let started = false;
function startCopieSchedule(logger = console, env = process.env) {
  if (env.RAILWAY_ENVIRONMENT_NAME !== 'staging' || env.PROD_COPY_SCHEDULE !== '1' || started) return;
  started = true;
  const db = require('../db');
  let lastDay = '';
  const tick = async () => {
    try {
      const now = new Date();
      const hour = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: '2-digit', hour12: false }).format(now));
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(now);
      if (hour !== 3 || day === lastDay) return;
      lastDay = day;
      const apply = env.PROD_COPY_APPLY === '1';
      const r = await runOnce(db, { apply }, env);
      logger.log('[copie-prod] ' + copie.formatReport(r).split('\n')[0] + ' (' + r.backup + ')');
    } catch (e) { logger.error('[copie-prod] échec :', e.message); }
  };
  const h = setInterval(tick, 10 * 60 * 1000);
  if (h.unref) h.unref();
}

module.exports = { inventaire, formatInventaire, MIN_BACKUP_BYTES, readProdConfig, fetchLatestBackup, copyFromFile, runOnce, startCopieSchedule };
