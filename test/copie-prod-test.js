// Usage : node test/copie-prod-test.js — copie prod → staging (server/lib/copie-prod.js) sur de vraies bases SQLite temporaires :
// simulation sans écriture, prod gagne le conflit, suppression propagée, enregistrements staging gardés (et supprimés en mode strict),
// exclusions de sécurité (jetons, push, autres comptes), collision d'identifiants évitée, garde « staging seulement ».
const fs = require('fs'), path = require('path');
const { mkTmp } = require('./lib/tmpdir');
const dir = mkTmp('tmt-copie-prod-');
process.env.NOESIS_DATA_DIR = path.join(dir, 'staging'); fs.mkdirSync(process.env.NOESIS_DATA_DIR);
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
const { DatabaseSync } = require('node:sqlite');
const dst = require('../server/db'); // schéma complet de staging
const copie = require('../server/lib/copie-prod');
const run = require('../server/lib/copie-prod-run');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

// Base « prod » = copie du schéma vide de staging, puis remplie.
const prodFile = path.join(dir, 'prod.db');
dst.exec("VACUUM INTO '" + prodFile.replace(/\\/g, '/') + "'");
const ins = (db, table, o) => {
  const cols = db.prepare('PRAGMA table_info("' + table + '")').all();
  const row = { ...o };
  for (const c of cols) if (!(c.name in row) && c.notnull && c.dflt_value === null && !c.pk) row[c.name] = /INT/i.test(c.type) ? 0 : 'x';
  const k = Object.keys(row);
  return db.prepare('INSERT INTO ' + table + ' (' + k.join(',') + ') VALUES (' + k.map(() => '?').join(',') + ')').run(...Object.values(row));
};
const P = new DatabaseSync(prodFile);
const now = '2026-12-01T10:00:00.000Z';
ins(P, 'users', { id: 'pE', name: 'Emilien', lastName: 'Morel-Obaton', color: '#111111', theme: 'dark', lang: 'fr', createdAt: now, pin: 'PROD-PIN', email: 'prod@example.test' });
ins(P, 'users', { id: 'pO', name: 'Autre', createdAt: now });
ins(P, 'activities', { id: 1, name: 'Prod A', ownerId: 'pE', shareToken: 'SECRET-SHARE', createdAt: now });
ins(P, 'activities', { id: 2, name: 'Prod B', ownerId: 'pE', createdAt: now });
ins(P, 'activities', { id: 3, name: 'Autre act', ownerId: 'pO', createdAt: now });
ins(P, 'activity_members', { activityId: 1, userId: 'pE', color: '#fff', joinedAt: now });
ins(P, 'activity_members', { activityId: 1, userId: 'pO', color: '#fff', joinedAt: now });
const entry = (id, u, a, n) => ins(P, 'time_entries', { id, userId: u, activityId: a, note: n, startTime: now, endTime: now, durationSeconds: 60, isoDate: '2026-12-01', dayOfWeek: 'Tue' });
entry(1, 'pE', 1, 'e1'); entry(2, 'pE', 2, 'e2'); entry(3, 'pO', 3, 'autre');
ins(P, 'push_subscriptions', { userId: 'pE', endpoint: 'https://push.example/x' });
ins(P, 'ai_tokens', { id: 1, userId: 'pE', tokenHash: 'h' });
P.close();

// Staging : compte cible, un autre compte (collision d'id 1 !), une activité propre à staging.
ins(dst, 'users', { id: 'sE', name: 'EmilienStaging', createdAt: now, pin: 'STAGING-PIN', email: 'staging@example.test' });
ins(dst, 'users', { id: 'sO', name: 'Fictif', createdAt: now });
ins(dst, 'activities', { id: 1, name: 'Activité du fictif', ownerId: 'sO', createdAt: now });
ins(dst, 'activities', { id: 2, name: 'Staging seulement', ownerId: 'sE', createdAt: now });
const count = (t, w) => dst.prepare('SELECT COUNT(*) n FROM ' + t + (w ? ' WHERE ' + w : '')).get().n;
const O = copie.ID_OFFSET;

(async () => {
  // 0. Garde staging
  let refused = false; try { copie.assertStaging({ RAILWAY_ENVIRONMENT_NAME: 'production' }); } catch (e) { refused = true; }
  assert(refused, 'refus de tourner hors staging');
  try { run.copyFromFile(prodFile, dst, { dstUserId: 'sE' }, { RAILWAY_ENVIRONMENT_NAME: undefined }); assert(false, 'copyFromFile refuse hors staging'); } catch (e) { assert(/staging/.test(e.message), 'copyFromFile refuse hors staging'); }
  const cfgMissing = run.readProdConfig({}); assert(!cfgMissing.ok && cfgMissing.missing.includes('PROD_BACKUP_KEY'), 'variables PROD_BACKUP_* exigées');

  // 1. Simulation : rien n'est écrit
  const before = JSON.stringify([count('activities'), count('time_entries'), count('activity_members')]);
  const sim = run.copyFromFile(prodFile, dst, { dstUserId: 'sE', apply: false });
  if (process.env.SHOW_REPORT) console.log(copie.formatReport(sim));
  assert(JSON.stringify([count('activities'), count('time_entries'), count('activity_members')]) === before, 'simulation : aucune écriture');
  assert(sim.tables.activities.add === 2 && sim.tables.time_entries.add === 2, 'simulation : 2 activités et 2 entrées à ajouter');
  assert(!dst.prepare("SELECT 1 FROM sqlite_master WHERE name='prod_copy_ledger'").get(), 'simulation : pas de table de suivi créée');

  // 2. Première copie réelle
  const r1 = run.copyFromFile(prodFile, dst, { dstUserId: 'sE', apply: true });
  assert(count('activities', 'id = ' + (O + 1) + " AND ownerId = 'sE' AND name = 'Prod A'") === 1, 'activité prod copiée sous le compte staging, id décalé');
  assert(dst.prepare('SELECT name FROM activities WHERE id = 1').get().name === 'Activité du fictif', "collision d'id : l'activité d'un autre compte staging est intacte");
  assert(count('activities', "id = 2 AND name = 'Staging seulement'") === 1, 'enregistrement créé seulement sur staging gardé');
  assert(dst.prepare('SELECT shareToken FROM activities WHERE id = ' + (O + 1)).get().shareToken === null, 'lien de partage (jeton) non copié');
  assert(count('time_entries', "userId = 'sE' AND activityId = " + (O + 1)) === 1 && count('time_entries', "note = 'autre'") === 0, "entrées du compte copiées, celles d'un autre compte non");
  assert(count('activity_members', "userId = 'pO'") === 0 && count('users', "id IN ('pE','pO')") === 0, "autres comptes jamais copiés, aucun compte prod créé");
  assert(count('push_subscriptions') === 0 && count('ai_tokens') === 0, 'push et jetons connecteur IA non copiés');
  const u = dst.prepare("SELECT pin, email, color, lang FROM users WHERE id = 'sE'").get();
  assert(u.pin === 'STAGING-PIN' && u.email === 'staging@example.test', 'NIP et courriel du compte staging inchangés');
  assert(u.color === '#111111' && u.lang === 'fr', 'couleur/langue du compte reprises');
  assert(['push_subscriptions', 'ai_tokens', 'user_oauth', 'users'].every((t) => t in r1.excluded), 'rapport : tables exclues listées');
  const nid = Number(dst.prepare("INSERT INTO activities (name, ownerId, createdAt) VALUES ('Nouvelle staging', 'sE', ?)").run(now).lastInsertRowid);
  assert(nid > copie.ID_BUMP, 'nouvelles lignes staging hors de la plage réservée à la prod');

  // 3. Idempotence + conflit : la prod gagne
  const r2 = run.copyFromFile(prodFile, dst, { dstUserId: 'sE', apply: true });
  assert(r2.totals.add === 0 && r2.totals.overwrite === 0 && r2.totals.delete === 0, 'deuxième passage identique : rien à faire');
  dst.prepare('UPDATE activities SET name = ? WHERE id = ?').run('Modifié sur staging', O + 1);
  const sim3 = run.copyFromFile(prodFile, dst, { dstUserId: 'sE', apply: false });
  assert(sim3.tables.activities.overwrite === 1, 'simulation : annonce 1 écrasement');
  run.copyFromFile(prodFile, dst, { dstUserId: 'sE', apply: true });
  assert(dst.prepare('SELECT name FROM activities WHERE id = ' + (O + 1)).get().name === 'Prod A', 'conflit : la production gagne');
  const P2 = new DatabaseSync(prodFile);
  P2.prepare("UPDATE activities SET name = 'Prod A v2' WHERE id = 1").run();
  P2.prepare('DELETE FROM time_entries WHERE id = 2').run(); P2.prepare('DELETE FROM activities WHERE id = 2').run();
  ins(P2, 'time_entries', { id: 9, userId: 'pE', activityId: 1, note: 'nouvelle', startTime: now, endTime: now, durationSeconds: 5, isoDate: '2026-12-02', dayOfWeek: 'Wed' });
  P2.close();
  const r4 = run.copyFromFile(prodFile, dst, { dstUserId: 'sE', apply: true });
  assert(dst.prepare('SELECT name FROM activities WHERE id = ' + (O + 1)).get().name === 'Prod A v2', 'modification prod propagée');
  assert(count('activities', 'id = ' + (O + 2)) === 0 && count('time_entries', 'id = ' + (O + 2)) === 0, 'suppression prod propagée (activité et entrée)');
  assert(count('time_entries', "note = 'nouvelle'") === 1, 'ajout prod propagé');
  assert(count('activities', "name = 'Staging seulement'") === 1 && count('activities', "name = 'Nouvelle staging'") === 1, 'enregistrements staging seulement toujours gardés');
  assert(r4.totals.kept >= 2, 'rapport : enregistrements staging gardés comptés');

  // 4. Mode strict (constante KEEP_STAGING_ONLY=false) : le miroir supprime ce qui n'est que sur staging
  const rs = run.copyFromFile(prodFile, dst, { dstUserId: 'sE', apply: true, keepStagingOnly: false });
  assert(count('activities', "name IN ('Staging seulement','Nouvelle staging')") === 0 && rs.totals.delete >= 2, 'keepStagingOnly=false : miroir strict');
  assert(count('activities', "id = 1 AND ownerId = 'sO'") === 1, "miroir strict : autre compte staging intact");
  assert(copie.KEEP_STAGING_ONLY === true, 'par défaut : staging seulement GARDÉ');

  // 5. Vidage explicite
  ins(dst, 'activities', { id: 5, name: 'Ancienne donnée staging', ownerId: 'sE', createdAt: now });
  run.copyFromFile(prodFile, dst, { dstUserId: 'sE', apply: true, reset: true });
  assert(count('activities', 'id = 5') === 0 && count('activities', 'id = ' + (O + 1)) === 1, 'reset : anciennes données du compte supprimées, copie refaite');
  // 6. Gardes de la sauvegarde choisie
  assert(sim.sourceCounts && sim.sourceCounts.activites === 2 && sim.sourceCounts.entreesDeTemps === 2 && /Compte source : 2 activités/.test(copie.formatReport(sim)), 'simulation : comptages du compte source affichés');
  const emptyP = path.join(dir, 'vide.db'); dst.exec("VACUUM INTO '" + emptyP.replace(/\\/g, '/') + "'");
  const E = new DatabaseSync(emptyP); ins(E, 'users', { id: 'pE', name: 'Emilien', lastName: 'Morel-Obaton', createdAt: now }); E.close();
  try { run.copyFromFile(emptyP, dst, { dstUserId: 'sE' }); assert(false, 'refus sans activité'); } catch (e) { assert(/aucune activité/.test(e.message), 'sauvegarde sans activité du compte source refusée'); }
  const noUser = path.join(dir, 'sansuser.db'); dst.exec("VACUUM INTO '" + noUser.replace(/\\/g, '/') + "'");
  try { run.copyFromFile(noUser, dst, { dstUserId: 'sE' }); assert(false, 'refus sans compte'); } catch (e) { assert(/Emilien morel|Compte source/i.test(e.message), 'sauvegarde sans le compte « Emilien Morel » refusée'); }
  // 6b. Compte introuvable : liste masquée des comptes + correspondance sans accents / partielle
  const PQ = new DatabaseSync(prodFile, { readOnly: true });
  assert(copie.findSourceUser(PQ, { PROD_COPY_SOURCE_NAME: 'ÉMILIEN morel' }).id === 'pE', 'nom insensible aux accents et à la casse');
  assert(copie.findSourceUser(PQ, { PROD_COPY_SOURCE_NAME: 'emilien' }).id === 'pE', 'prénom seul : un seul compte correspond');
  try { copie.findSourceUser(PQ, { PROD_COPY_SOURCE_NAME: 'Inconnu Zzz' }); assert(false, 'refus inconnu'); } catch (e) { 
    assert(/pE \| E. M. \(20\) \| \d+ activités, \d+ tâches, 2 entrées/.test(e.message) && /pO \| A\. \(5\)/.test(e.message), 'liste masquée : id, initiales + longueur, comptages');
    assert(!/Emilien|Morel-Obaton|prod@example/i.test(e.message.split('\n').slice(1).join('\n')), 'la liste ne contient ni nom complet ni courriel');
  }
  PQ.close();
  // 7. Choix du fichier : --apres, nom forcé, taille minimale (faux client S3, lecture seule)
  const zlib = require('zlib'), crypto = require('crypto');
  const key = crypto.randomBytes(32), { decryptBuffer } = require('../server/lib/backup');
  const enc = (buf) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv), ct = Buffer.concat([c.update(zlib.gzipSync(buf)), c.final()]); return Buffer.concat([Buffer.from('NOBK1'), iv, c.getAuthTag(), ct]); };
  const big = crypto.randomBytes(300 * 1024), small = Buffer.from('petit');
  const files = { 'noesis-backups/2026-12-20T01-00-00Z.db.gz.enc': enc(big), 'noesis-backups/2026-12-23T16-52-27Z.db.gz.enc': enc(small) };
  const fake = { prefix: 'noesis-backups/', key, client: { listObjects: async () => Object.keys(files).map((k) => ({ key: k, size: files[k].length, lastModified: k.match(/\d{4}-\d\d-\d\d/)[0] + 'T12:00:00.000Z' })), getObject: async (k) => files[k], putObject: () => { throw new Error('écriture interdite'); } } };
  try { await run.fetchLatestBackup(fake, {}); assert(false, 'petite sauvegarde refusée'); } catch (e) { assert(/anormalement petite/.test(e.message), 'sauvegarde < 200 ko (la plus récente) refusée, dite clairement'); }
  const okB = await run.fetchLatestBackup(fake, { name: '2026-12-20T01-00-00Z.db.gz.enc' });
  assert(okB.key.endsWith('2026-12-20T01-00-00Z.db.gz.enc') && okB.rawBytes === big.length, 'fichier forcé par son nom');
  try { await run.fetchLatestBackup(fake, { after: '2026-12-24' }); assert(false, 'après sans résultat'); } catch (e) { assert(/Aucune sauvegarde/.test(e.message), '--apres : aucune sauvegarde postérieure signalée'); }
  const okA = await run.fetchLatestBackup(fake, { after: '2026-12-10', name: undefined }).catch((e) => e);
  assert(okA instanceof Error && /anormalement petite/.test(okA.message), '--apres garde la plus récente postérieure (ici la petite, refusée)');
  assert(okB.neighbors.length === 1 && /23T16-52-27Z/.test(okB.neighbors[0].key) && okB.neighbors[0].size > 0, 'sauvegardes voisines listées (nom, date, taille)');
  // 8. Nom avec tiret, résumé de la base entière, partielle signalée
  const tiret = path.join(dir, 'tiret.db'); dst.exec("VACUUM INTO '" + tiret.replace(/\\/g, '/') + "'");
  const T = new DatabaseSync(tiret); ins(T, 'users', { id: 'tE', name: 'Emilien', lastName: 'Morel-Obaton', createdAt: now }); ins(T, 'users', { id: 'tX', name: 'Morel', lastName: 'Zed', createdAt: now });
  assert(copie.findSourceUser(T, {}).id === 'tE', 'défaut « Emilien Morel-Obaton » : tiret = espace');
  assert(copie.findSourceUser(T, { PROD_COPY_SOURCE_NAME: 'Emilien Morel' }).id === 'tE', 'ancien nom « Emilien Morel » trouve encore le compte');
  try { copie.findSourceUser(T, { PROD_COPY_SOURCE_NAME: 'Morel' }); assert(false, 'ambigu'); } catch (e) { assert(/tX .*correspondance partielle/.test(e.message) && /tE .*correspondance partielle/.test(e.message), 'comptes partiels marqués dans la liste'); }
  const sm = copie.dbSummary(T); assert(sm.comptes >= 2 && typeof sm.taches === 'number', 'résumé de la base entière (comptes, tâches…)');
  T.close();
  // 9. Inventaire (diagnostic lecture seule) : échantillon déchiffré, aucun nom dans la sortie
  const prodBuf = fs.readFileSync(tiret); files['noesis-backups/2026-12-21T05-00-00Z.db.gz.enc'] = enc(prodBuf);
  const inv = await run.inventaire(fake, { nbBig: 1, days: 2 });
  const txt = run.formatInventaire(inv);
  const rr = inv.rows.find((x) => /12-21/.test(x.key));
  assert(inv.total === 3 && rr && rr.morel === 2 && rr.obaton === 1 && rr.comptes >= 2 && inv.rows.some((x) => x.erreur === undefined), 'inventaire : comptes, comptes « morel »/« obaton » comptés');
  assert(!/Emilien|Zed/i.test(txt) && /Par jour/.test(txt), 'inventaire : aucun nom dans la sortie');
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTous les tests passent');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
