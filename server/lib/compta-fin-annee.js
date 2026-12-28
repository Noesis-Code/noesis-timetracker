// Comptabilité, T13 : dossier de fin d'année (lecture seule, rien de journalisé, aucun envoi à un tiers, aucune dépendance, pas de ZIP).
// HTML imprimable (« Enregistrer en PDF » du navigateur) ou CSV multi-sections : page de garde, journal de l'année, résultats, bilan au 31 déc., rapport TPS/TVQ, soldes d'ouverture de l'année suivante, index des justificatifs et des pièces jointes des documents (T15)
// (nom, saisie liée, date, taille, lien de lecture individuel ; les fichiers eux-mêmes ne sont PAS incorporés). Traitement à valider par un comptable : aucun texte légal ni avis n'est produit ici.
const db = require('../db');
const c = require('./compta');
const x = require('./compta-export');
const cl = require('./compta-cloture');
const df = require('./compta-docfiles'); // T15 : pièces jointes des factures et soumissions (sans contenu)

const MENTION = 'Traitement à valider par un comptable.';
const kb = (n) => (n < 1024 ? n + ' o' : (n / 1024).toFixed(1).replace('.', ',') + ' Ko');

function receiptsOf(userId, aid, year) {
  return db.prepare(`SELECT r.id AS id, r.fileName AS fileName, r.size AS size, e.label AS label, e.date AS date FROM compta_receipts r JOIN compta_entries e ON e.id = r.entryId
    WHERE e.userId = ? AND e.activityId = ? AND r.userId = ? AND r.activityId = ? AND e.date >= ? AND e.date <= ? ORDER BY e.date, r.id`).all(userId, aid, userId, aid, year + '-01-01', year + '-12-31');
}
const linkOf = (aid, id) => '/api/compta/receipts/' + id + '?activityId=' + aid;

// Sections communes : { title, rows (première ligne = en-têtes), links? (receipts) }.
function build(userId, aid, year) {
  const r = cl.yearRange(year), end = { from: r.from, to: r.to }, bs = c.balanceSheet(userId, aid, r.to), act = cl.activeOf(userId, aid, year);
  const name = (db.prepare('SELECT name FROM activities WHERE id = ?').get(aid) || {}).name || '';
  const opening = [['Section', 'Compte', 'Nom du compte', 'Solde']];
  [['Actif', bs.actif], ['Passif', bs.passif], ['Capitaux propres', bs.capitaux]].forEach((s) => s[1].lines.forEach((l) => opening.push([s[0], l.account, l.name, c.dec(l.amount)])));
  const receipts = receiptsOf(userId, aid, year);
  const rrows = [['Nom du fichier', 'Saisie liée', 'Date de la saisie', 'Taille', 'Lien de lecture']];
  receipts.forEach((f) => rrows.push([f.fileName, f.label, f.date, kb(f.size), linkOf(aid, f.id)]));
  df.yearIndex(userId, aid, year).forEach((f) => rrows.push([f.fileName, (f.kind === 'inv' ? 'Facture ' : 'Soumission ') + (f.number || '(brouillon)'), f.date, kb(f.size), '/api/compta/documents/' + f.docId + '/fichier?activityId=' + aid])); // T15 : pièce jointe d'un document, index seulement
  const cover = [['Activité', name], ['Année (exercice)', String(year)], ['Statut', act ? 'Exercice clôturé le ' + act.closedAt.slice(0, 10) : 'Exercice non clôturé'], ['Mention', MENTION]];
  return {
    name, closed: !!act, cover,
    sections: [
      { title: 'Journal de l’année ' + year, rows: c.journalRows(userId, aid, r) },
      { title: 'Résultats de l’année ' + year, rows: x.rowsOf('resultats', userId, aid, end) },
      { title: 'Bilan au ' + r.to, rows: x.rowsOf('bilan', userId, aid, end) },
      { title: 'Rapport TPS/TVQ de l’année ' + year, rows: x.rowsOf('taxes', userId, aid, end) },
      { title: 'Soldes d’ouverture de l’année ' + (year + 1) + (act ? '' : ' (exercice non clôturé : le résultat n’est pas encore reporté à 3200)'), rows: opening },
      { title: 'Index des justificatifs de l’année ' + year, rows: rrows, receipts: true },
    ],
  };
}

function csvOf(userId, aid, year) {
  const d = build(userId, aid, year), rows = [['Dossier de fin d’année ' + year + ' : ' + d.name]];
  d.cover.forEach((k) => rows.push(k));
  d.sections.forEach((s) => { rows.push([]); rows.push([s.title]); s.rows.forEach((row) => rows.push(row)); });
  return c.csv(rows);
}

function htmlOf(userId, aid, year) {
  const d = build(userId, aid, year), num = /^-?\d+,\d{2}$/, e = c.esc;
  const table = (s) => {
    const rows = s.rows, head = rows[0];
    return '<section><h2>' + e(s.title) + '</h2><table><tr>' + head.map((h, i) => '<th' + (rows.length > 1 && rows[1][i] !== undefined && num.test(rows[1][i]) ? ' class="n"' : '') + '>' + e(h) + '</th>').join('') + '</tr>'
      + rows.slice(1).map((row) => '<tr>' + row.map((v, i) => (s.receipts && i === 4 ? '<td><a href="' + e(v) + '">Ouvrir</a></td>' : '<td' + (num.test(v) ? ' class="n"' : '') + '>' + e(v) + '</td>')).join('') + '</tr>').join('') + '</table>'
      + (rows.length === 1 ? '<p>Aucune ligne.</p>' : '') + '</section>';
  };
  const title = 'Dossier de fin d’année ' + year;
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + e(title) + '</title>'
    + '<style>body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:24px auto;max-width:760px;padding:0 16px}h1{font-size:20px;margin:0}h2{font-size:15px;margin:24px 0 8px}p{margin:4px 0;color:#444}'
    + 'table{width:100%;border-collapse:collapse}td,th{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{font-size:12px;color:#444}.n{text-align:right;white-space:nowrap}'
    + 'section+section{break-before:page;page-break-before:always}@media print{body{margin:0}.noprint{display:none}}</style></head><body>'
    + '<section><h1>' + e(title) + '</h1>' + d.cover.map((k) => '<p><strong>' + e(k[0]) + ' :</strong> ' + e(k[1]) + '</p>').join('')
    + '<p class="noprint">Pour enregistrer en PDF : Imprimer, puis « Enregistrer en PDF ».</p></section>' + d.sections.map(table).join('') + '</body></html>';
}

module.exports = { csvOf, htmlOf, MENTION };
