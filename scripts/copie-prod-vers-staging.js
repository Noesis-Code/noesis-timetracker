#!/usr/bin/env node
// Copie prod → staging du compte d'Émilien (sens unique). STAGING SEULEMENT. Voir docs/produit/copie-prod-vers-staging.md.
//   node scripts/copie-prod-vers-staging.js                 → SIMULATION (rien n'est écrit), liste ajouts/écrasements/suppressions
//   node scripts/copie-prod-vers-staging.js --appliquer     → écrit dans staging (la prod gagne les conflits)
//   --vider-d-abord --confirmer-vidage                      → supprime d'abord les données actuelles du compte staging (IRRÉVERSIBLE)
//   --sauvegarde <nom-de-fichier>                           → forcer ce fichier de sauvegarde (nom ou clé complète)
//   --apres <date ISO>                                      → ne considérer que les sauvegardes postérieures à cette date
const copie = require('../server/lib/copie-prod');
const run = require('../server/lib/copie-prod-run');
const a = process.argv.slice(2);
const has = (f) => a.includes(f);
(async () => {
  copie.assertStaging();
  if (has('--vider-d-abord') && !has('--confirmer-vidage')) throw new Error('--vider-d-abord exige --confirmer-vidage (suppression irréversible des données actuelles du compte staging).');
  const db = require('../server/db');
  const i = a.indexOf('--sauvegarde');
  const report = await run.runOnce(db, { apply: has('--appliquer'), reset: has('--vider-d-abord'), backupKey: i >= 0 ? a[i + 1] : undefined, after: a.includes('--apres') ? a[a.indexOf('--apres') + 1] : undefined });
  const b = report.backupInfo;
  console.log('Sauvegarde choisie : ' + b.key + ' | date ' + b.lastModified + ' | ' + Math.round(b.size / 1024) + ' ko chiffrée, ' + Math.round(b.rawBytes / 1024) + ' ko base | compte source : ' + report.source);
  console.log(copie.formatReport(report));
})().catch((e) => { console.error('Erreur : ' + e.message); process.exit(1); });
