#!/usr/bin/env node
// Copie prod → staging du compte d'Émilien (sens unique). STAGING SEULEMENT. Voir docs/produit/copie-prod-vers-staging.md.
//   node scripts/copie-prod-vers-staging.js                 → SIMULATION (rien n'est écrit), liste ajouts/écrasements/suppressions
//   node scripts/copie-prod-vers-staging.js --appliquer     → écrit dans staging (la prod gagne les conflits)
//   --vider-d-abord --confirmer-vidage                      → supprime d'abord les données actuelles du compte staging (IRRÉVERSIBLE)
//   --sauvegarde <nom-de-fichier>                           → forcer ce fichier de sauvegarde (nom ou clé complète)
//   --inventaire                                            → DIAGNOSTIC lecture seule : liste toutes les sauvegardes et résume un échantillon (aucun nom)
//   --apres <date ISO>                                      → ne considérer que les sauvegardes postérieures à cette date
const copie = require('../server/lib/copie-prod');
const run = require('../server/lib/copie-prod-run');
const a = process.argv.slice(2);
const has = (f) => a.includes(f);
const kb = (n) => Math.round(n / 1024) + ' ko';
function showBackup(b) {
  console.log('Sauvegarde choisie : ' + b.key + ' | date ' + b.lastModified + ' | ' + kb(b.size) + ' chiffrée, ' + kb(b.rawBytes) + ' base');
  if (b.summary) console.log('Base entière : ' + b.summary.comptes + ' comptes, ' + b.summary.activites + ' activités, ' + b.summary.taches + ' tâches, ' + b.summary.entreesDeTemps + ' entrées de temps');
  if (b.neighbors && b.neighbors.length) console.log('Sauvegardes voisines (forcer avec --sauvegarde <nom>) :\n' + b.neighbors.map((o) => '  ' + o.key + ' | ' + o.lastModified + ' | ' + kb(o.size)).join('\n'));
}
(async () => {
  copie.assertStaging();
  if (has('--vider-d-abord') && !has('--confirmer-vidage')) throw new Error('--vider-d-abord exige --confirmer-vidage (suppression irréversible des données actuelles du compte staging).');
  if (has('--inventaire')) {
    const cfg = run.readProdConfig();
    if (!cfg.ok) throw new Error(cfg.badKey ? 'PROD_BACKUP_KEY invalide.' : 'Variables manquantes : ' + cfg.missing.join(', '));
    console.log(run.formatInventaire(await run.inventaire(cfg)));
    return;
  }
  const db = require('../server/db');
  const i = a.indexOf('--sauvegarde');
  const report = await run.runOnce(db, { apply: has('--appliquer'), reset: has('--vider-d-abord'), backupKey: i >= 0 ? a[i + 1] : undefined, after: a.includes('--apres') ? a[a.indexOf('--apres') + 1] : undefined });
  const b = report.backupInfo;
  showBackup(b);
  console.log('Compte source : ' + report.source);
  console.log(copie.formatReport(report));
})().catch((e) => { if (e.backupInfo) showBackup(e.backupInfo); console.error('Erreur : ' + e.message); process.exit(1); });
