// Sauvegarde chiffrée hors site (Cloudflare R2) — Noèsis TimeTracker.
//
// Pourquoi ce module existe : au 6 septembre 2026, aucune copie de secours
// n'existe nulle part (ni Railway natif, ni ailleurs). Les données de tous
// les membres ne vivent que sur le volume Railway (Amsterdam). Ce module
// produit une copie quotidienne, chiffrée avant de quitter le processus, et
// l'envoie vers un espace de stockage distinct du compte Railway — pour
// survivre à autre chose qu'une corruption interne (perte du projet Railway,
// facturation coupée, suspension, panne de région).
//
// **Aller-retour du 7 septembre 2026** : Cloudflare R2 → OVHcloud → Cloudflare
// R2. Le compte Cloudflare d'Emilien n'a jamais pu être activé (paiement
// refusé de façon répétée, plusieurs cartes, deux circuits de paiement).
// Basculé sur OVHcloud le même jour, mais la création de compte OVHcloud a
// échoué à son tour, pour Emilien ET pour Gaspard (le cofondateur) sur des
// comptes séparés. **Gaspard a finalement réussi à activer Cloudflare** (son
// compte à lui, pas celui d'Emilien) — retour à Cloudflare R2, cette fois
// sous le compte de Gaspard. Voir noesis-timetracker-sauvegardes.md pour
// l'historique complet des trois tentatives. Le module lui-même n'a jamais
// changé de logique — seulement de destination (variables d'environnement
// ci-dessous, génériques depuis le premier aller-retour) et de client
// (`./r2client`, générique, voir son en-tête).
//
// Décisions structurantes :
//
// - **La sauvegarde tourne dans le process `web` lui-même.** Un volume
//   Railway ne se monte que sur un seul service : impossible de créer un
//   service de sauvegarde séparé. Contrainte de la plateforme, pas un choix.
//
// - **`node:sqlite`.`backup()` sur une connexion SÉPARÉE, ouverte en lecture
//   seule.** C'est l'API de sauvegarde native de SQLite (SQLite Online
//   Backup API), pas une copie de fichier : elle produit un instantané
//   cohérent même si l'app écrit pendant la copie (vérifié : WAL autorise
//   plusieurs lecteurs pendant qu'un écrivain travaille). Elle est de plus
//   ASYNCHRONE (contrairement au reste de node:sqlite, qui est
//   volontairement synchrone) : la copie se fait hors du thread principal,
//   donc elle ne gèle jamais les autres utilisateurs pendant qu'elle
//   tourne. Ne JAMAIS remplacer par `fs.copyFile` (base corrompue si une
//   écriture est en cours, journal WAL ignoré) ni par un `VACUUM INTO`
//   synchrone (bloquerait tout le monde pendant la durée de la copie).
//
// - **Chiffrement AES-256-GCM côté application, avant tout envoi.**
//   Cloudflare R2 ne reçoit jamais que des octets illisibles. Décision
//   d'Emilien : ce n'est pas optionnel. Si `NOESIS_BACKUP_KEY` est absente,
//   ce module REFUSE de sauvegarder plutôt que d'envoyer une base en clair —
//   voir `isConfigured()`.
//
// - **Le module ne peut jamais faire tomber l'app.** Toute erreur est
//   attrapée et journalée ; une sauvegarde ratée ne relance jamais
//   d'exception vers l'appelant. Une purge ratée n'invalide pas une
//   sauvegarde déjà réussie.
//
// - **Première copie 2 minutes après le démarrage**, jamais immédiatement :
//   laisse le service se stabiliser, évite qu'une rafale de redéploiements
//   déclenche autant de sauvegardes coup sur coup.
//
// Variables d'environnement :
//   S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID,
//   S3_SECRET_ACCESS_KEY
//     — obligatoires. Sans l'une d'elles, le module se désactive avec un
//       avertissement au démarrage (jamais silencieusement). Noms génériques
//       délibérément (aucun préfixe de fournisseur) : ce projet a déjà changé
//       de destination deux fois en une journée (R2 → OVHcloud → R2), inutile
//       de renommer les variables à chaque fois.
//       S3_ENDPOINT : pour Cloudflare R2, forme UE
//       "https://<compte>.eu.r2.cloudflarestorage.com" (juridiction UE
//       obligatoire — voir GUIDE-SAUVEGARDE-R2.md).
//       S3_REGION : "auto" pour Cloudflare R2 (valeur fixe attendue par R2,
//       peu importe la région réelle du bucket) ; requis quand même, sans
//       valeur par défaut dans le code — le client ne devine jamais.
//   NOESIS_BACKUP_KEY (obligatoire pour que le module tourne)
//     — 64 caractères hexadécimaux (32 octets), clé AES-256-GCM. DOIT vivre
//       ailleurs que dans Railway (gestionnaire de mots de passe) : perdre à
//       la fois le compte Railway et cette clé rend toutes les sauvegardes
//       illisibles.
//   NOESIS_BACKUP_INTERVAL_HOURS (défaut 24)
//   NOESIS_BACKUP_KEEP (défaut 30)
//     — nombre de sauvegardes conservées ; la plus ancienne est purgée à
//       chaque nouvelle sauvegarde réussie au-delà de ce nombre. C'est cette
//       valeur qui doit être reflétée dans la politique de confidentialité
//       (section 5, durée de rétention) une fois ce mécanisme actif.
//   NOESIS_BACKUP_PREFIX (défaut 'noesis-backups/')

const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { DatabaseSync, backup: sqliteBackup } = require('node:sqlite');
const { makeClient } = require('./r2client');

const ENC_MAGIC = Buffer.from('NOBK1'); // "Noèsis Backup v1"

function dataDir() {
  return process.env.NOESIS_DATA_DIR
    ? path.resolve(process.env.NOESIS_DATA_DIR)
    : path.join(__dirname, '..', '..', 'data');
}

function dbPath() {
  return path.join(dataDir(), 'noesis.db');
}

function readConfig() {
  const {
    S3_ENDPOINT,
    S3_REGION,
    S3_BUCKET,
    S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY,
    NOESIS_BACKUP_KEY,
    NOESIS_BACKUP_INTERVAL_HOURS,
    NOESIS_BACKUP_KEEP,
    NOESIS_BACKUP_PREFIX,
  } = process.env;

  const missing = [];
  if (!S3_ENDPOINT) missing.push('S3_ENDPOINT');
  if (!S3_REGION) missing.push('S3_REGION');
  if (!S3_BUCKET) missing.push('S3_BUCKET');
  if (!S3_ACCESS_KEY_ID) missing.push('S3_ACCESS_KEY_ID');
  if (!S3_SECRET_ACCESS_KEY) missing.push('S3_SECRET_ACCESS_KEY');
  if (!NOESIS_BACKUP_KEY) missing.push('NOESIS_BACKUP_KEY');

  if (missing.length) {
    return { ok: false, missing };
  }

  if (!/^[0-9a-fA-F]{64}$/.test(NOESIS_BACKUP_KEY)) {
    return { ok: false, missing: [], badKey: true };
  }

  return {
    ok: true,
    endpoint: S3_ENDPOINT,
    region: S3_REGION,
    bucket: S3_BUCKET,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
    key: Buffer.from(NOESIS_BACKUP_KEY, 'hex'),
    intervalHours: Number(NOESIS_BACKUP_INTERVAL_HOURS) > 0 ? Number(NOESIS_BACKUP_INTERVAL_HOURS) : 24,
    keep: Number(NOESIS_BACKUP_KEEP) > 0 ? Number(NOESIS_BACKUP_KEEP) : 30,
    prefix: NOESIS_BACKUP_PREFIX || 'noesis-backups/',
  };
}

function isConfigured() {
  return readConfig().ok;
}

// --- Chiffrement --------------------------------------------------------
// Format du fichier envoyé à R2 : MAGIC(5) | IV(12) | AUTHTAG(16) | CIPHERTEXT
function encryptBuffer(plain, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([ENC_MAGIC, iv, authTag, ciphertext]);
}

function decryptBuffer(encrypted, key) {
  const magic = encrypted.subarray(0, 5);
  if (!magic.equals(ENC_MAGIC)) {
    throw new Error('Format de sauvegarde inconnu (en-tête invalide) — mauvaise clé ou fichier corrompu ?');
  }
  const iv = encrypted.subarray(5, 17);
  const authTag = encrypted.subarray(17, 33);
  const ciphertext = encrypted.subarray(33);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  // Lève une erreur si la clé est fausse ou si le fichier a été altéré
  // (GCM est un mode authentifié — un seul octet changé fait échouer ceci).
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

// --- Instantané SQLite ----------------------------------------------------
// Ouvre une connexion séparée en lecture seule sur le même fichier .db que
// l'app (WAL autorise plusieurs lecteurs concurrents à l'écrivain) et
// utilise l'API de sauvegarde native de SQLite (asynchrone, ne bloque pas
// le thread principal) pour produire une copie cohérente.
async function snapshotDatabase(destPath) {
  const source = dbPath();
  if (!fs.existsSync(source)) {
    throw new Error(`Base absente (${source}) — rien à sauvegarder pour l'instant`);
  }
  const readOnlyDb = new DatabaseSync(source, { readOnly: true });
  try {
    await sqliteBackup(readOnlyDb, destPath);
  } finally {
    readOnlyDb.close();
  }
}

// --- Tables Horaire exclues des sauvegardes (Loi 25, 30 oct. 2026) ----------
// Les tables horaire_* (noms d'employés, notes, événements, courriels reçus) ne doivent pas survivre des mois dans les
// copies R2 après leur suppression dans l'app. Elles sont VIDÉES dans l'instantané temporaire (jamais dans la base
// vivante), schéma conservé : une base restaurée démarre normalement avec un module Horaire vide (réglages à ressaisir).
// horaire_migrations (marqueurs techniques, aucune donnée personnelle) est gardée pour ne pas rejouer de migration.
// secure_delete + VACUUM : aucune page libérée ne garde l'ancien contenu dans le fichier envoyé. En cas d'échec, la
// sauvegarde est abandonnée (jamais d'envoi d'une copie non nettoyée).
const BACKUP_KEEP_HORAIRE = new Set(['horaire_migrations']);
// Module « Management » (déc. 2026) : mêmes données du personnel, donc même traitement (documents par compte et par activité, y compris l'ancienne table).
const BACKUP_EMPTIED_OTHER = ['management_docs', 'management_act_docs', 'management_invites', 'management_notif_log', 'management_pointages'];
function scrubHoraireTables(snapshotPath) {
  const db = new DatabaseSync(snapshotPath);
  try {
    db.exec('PRAGMA foreign_keys = OFF; PRAGMA secure_delete = ON;');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND (name GLOB 'horaire_*' OR name IN (" + BACKUP_EMPTIED_OTHER.map(() => '?').join(',') + '))').all(...BACKUP_EMPTIED_OTHER)
      .map((r) => r.name).filter((n) => !BACKUP_KEEP_HORAIRE.has(n));
    db.exec('BEGIN');
    try {
      for (const t of tables) db.exec('DELETE FROM "' + t.replace(/"/g, '""') + '"');
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    db.exec('VACUUM');
    return tables.length;
  } finally {
    db.close();
  }
}

// --- Un cycle complet de sauvegarde ---------------------------------------
async function runBackupOnce(logger = console) {
  const cfg = readConfig();
  if (!cfg.ok) {
    if (cfg.badKey) {
      logger.error('[backup] NOESIS_BACKUP_KEY invalide (attendu : 64 caractères hexadécimaux). Sauvegarde ignorée.');
    } else {
      logger.warn(`[backup] Sauvegardes désactivées — variables manquantes : ${cfg.missing.join(', ')}`);
    }
    return { skipped: true };
  }

  const tmpSnapshot = path.join(os.tmpdir(), `noesis-backup-${Date.now()}.db`);
  try {
    await snapshotDatabase(tmpSnapshot);
    scrubHoraireTables(tmpSnapshot);

    const rawSnapshot = fs.readFileSync(tmpSnapshot);
    const compressed = zlib.gzipSync(rawSnapshot);
    const encrypted = encryptBuffer(compressed, cfg.key);

    const stamp = new Date().toISOString().replace(/[:]/g, '-').replace(/\.\d+Z$/, 'Z');
    const key = `${cfg.prefix}${stamp}.db.gz.enc`;

    const client = makeClient({
      bucket: cfg.bucket,
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
      endpoint: cfg.endpoint,
      region: cfg.region,
    });

    await client.putObject(key, encrypted);
    logger.log(`[backup] Sauvegarde envoyée : ${key} (${rawSnapshot.length} → ${encrypted.length} octets)`);

    await purgeOldBackups(client, cfg, logger);

    return { skipped: false, key, rawBytes: rawSnapshot.length, sentBytes: encrypted.length };
  } catch (err) {
    // Une sauvegarde ratée ne doit jamais faire tomber l'app.
    logger.error('[backup] Échec de la sauvegarde :', err.message);
    return { skipped: false, error: err.message };
  } finally {
    try { fs.unlinkSync(tmpSnapshot); } catch (_) { /* déjà absent, sans conséquence */ }
  }
}

async function purgeOldBackups(client, cfg, logger = console) {
  try {
    // Rétention 14 j / 8 sem. / 12 mois ; simulation sauf BACKUP_RETENTION_APPLY=1
    // (voir backupretention.js). NOESIS_BACKUP_KEEP n'est plus utilisé.
    await require('./backupretention').applyRetention(client, cfg.prefix, logger);
  } catch (err) {
    // Une purge ratée n'invalide jamais la sauvegarde qui vient de réussir.
    logger.error('[backup] Échec de la purge (sans conséquence sur la sauvegarde) :', err.message);
  }
}

// --- Planification ---------------------------------------------------------
let scheduleHandle = null;

function startBackupSchedule(logger = console) {
  const cfg = readConfig();
  if (!cfg.ok) {
    if (cfg.badKey) {
      logger.error('[backup] NOESIS_BACKUP_KEY invalide — sauvegardes désactivées.');
    } else {
      logger.warn(`[backup] Sauvegardes désactivées — variables manquantes : ${cfg.missing.join(', ')}. Voir GUIDE-SAUVEGARDE-R2.md.`);
    }
    return;
  }

  logger.log(`[backup] Activées — première copie dans 2 minutes, puis toutes les ${cfg.intervalHours} h. Rétention : 14 j / 8 sem. / 12 mois (simulation tant que BACKUP_RETENTION_APPLY≠1).`);

  const twoMinutes = 2 * 60 * 1000;
  const intervalMs = cfg.intervalHours * 60 * 60 * 1000;

  setTimeout(() => {
    runBackupOnce(logger);
    scheduleHandle = setInterval(() => runBackupOnce(logger), intervalMs);
    if (scheduleHandle.unref) scheduleHandle.unref(); // ne retarde jamais l'arrêt propre du process
  }, twoMinutes).unref();
}

module.exports = {
  isConfigured,
  readConfig,
  runBackupOnce,
  startBackupSchedule,
  decryptBuffer,
  snapshotDatabase,
  scrubHoraireTables,
  dbPath,
};
