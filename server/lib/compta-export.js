// Comptabilité : export d'UNE ou de PLUSIEURS pages (Accueil, Saisies, Journal, Résultats, Rapport TPS/TVQ, Ventes, Achats, Soumissions, Clients, Budget), 27 déc. 2026 (Gaspard).
// Lecture seule des données du compte connecté (userId + activityId), rien de journalisé, aucun envoi à un tiers, aucune dépendance. Chaque page est un tableau (première ligne = en-têtes) ;
// CSV : mêmes conventions que les exports existants (BOM, point-virgule, virgule décimale, cellules « = + - @ » protégées) ; « PDF » : une page HTML imprimable (« Enregistrer en PDF » du navigateur).
const c = require('./compta');
const f = require('./compta-factures');
const b = require('./compta-budget');

const PAGE_IDS = ['home', 'saisies', 'journal', 'resultats', 'bilan', 'taxes', 'ventes', 'achats', 'soumissions', 'clients', 'budget'];
const TITLES = { home: 'Accueil', saisies: 'Saisies', journal: 'Journal', resultats: 'Résultats', bilan: 'Bilan comptable', taxes: 'Rapport TPS/TVQ', ventes: 'Facturation : ventes', achats: 'Facturation : achats', soumissions: 'Facturation : soumissions', clients: 'Facturation : clients', budget: 'Budget' };
const DOC_STATUS = { brouillon: 'Brouillon', recevoir: 'À recevoir', retard: 'En retard', partielle: 'Partiellement payée', payee: 'Payée', creditee: 'Créditée', annulee: 'Annulée', envoyee: 'Envoyée', acceptee: 'Acceptée', refusee: 'Refusée', expiree: 'Expirée' };
const ACH_STATUS = { apayer: 'À payer', retard: 'En retard', partielle: 'Partiellement payée', payee: 'Payée' };
const inRange = (d, r) => d >= r.from && d <= r.to;

// Liste demandée (« home,saisies ») : identifiants connus seulement, sans doublon ; null si invalide. L'ordre de sortie est toujours celui de PAGE_IDS.
function parsePages(v) {
  if (typeof v !== 'string' || !v || v.length > 200) return null;
  const ids = v.split(',');
  if (ids.some((x) => !PAGE_IDS.includes(x)) || new Set(ids).size !== ids.length) return null;
  return PAGE_IDS.filter((x) => ids.includes(x));
}

function rowsOf(id, userId, aid, r) {
  if (id === 'saisies') return c.saisiesRows(userId, aid, r);
  if (id === 'journal') return c.journalRows(userId, aid, r);
  if (id === 'home') {
    const s = c.figures(userId, aid, r);
    return [['Indicateur', 'Valeur'], ['Ventes', c.dec(s.sales)], ['Charges', c.dec(s.expenses)], [s.sales ? 'Résultat' : 'Résultat (ventes à venir)', s.sales ? c.dec(s.result) : c.dec(0)],
      [s.taxesDue < 0 ? 'Taxes à recouvrer' : 'Taxes à remettre', c.dec(Math.abs(s.taxesDue))], ['Saisies', String(s.entries)]];
  }
  if (id === 'resultats') {
    const x = c.results(userId, aid, r), rows = [['Compte', 'Nom du compte', 'Montant']];
    const sec = (ls) => ls.forEach((l) => rows.push([l.account, l.name, c.dec(l.amount)]));
    sec(x.revenue); rows.push(['', 'Ventes', c.dec(x.sales)]); sec(x.cogs); rows.push(['', 'Marge brute', c.dec(x.grossMargin)]); sec(x.opex); rows.push(['', 'Charges', c.dec(x.charges)]); rows.push(['', 'Résultat', c.dec(x.result)]);
    return rows;
  }
  if (id === 'bilan') { // T05 : bilan à la fin de la plage (r.to), même fonction que l'écran
    const x = c.balanceSheet(userId, aid, r.to), rows = [['Section', 'Compte', 'Nom du compte', 'Montant']];
    [['Actif', x.actif, 'Total de l’actif'], ['Passif', x.passif, 'Total du passif'], ['Capitaux propres', x.capitaux, 'Total des capitaux propres']].forEach((s) => {
      s[1].lines.forEach((l, i) => { rows.push([s[0], l.account, l.name, c.dec(l.amount)]); if (x.immobilisations && s[0] === 'Actif' && ['1500', '1590'].includes(l.account) && !['1500', '1590'].includes((s[1].lines[i + 1] || {}).account)) rows.push([s[0], '', 'Immobilisations nettes (valeur nette)', c.dec(x.immobilisations.net)]); }); rows.push([s[0], '', s[2], c.dec(s[1].total)]); // T16 : valeur nette (1500 − 1590) à la suite des deux comptes, sans double compte dans le total
    });
    rows.push(['Contrôle', '', 'Actif − (Passif + Capitaux propres)', c.dec(x.equilibre)]);
    return rows;
  }
  if (id === 'taxes') {
    const t = c.taxReport(userId, aid, r), rows = [['Taxe', 'Perçue (à remettre)', 'Récupérable (à recouvrer)', 'Net', 'Sens']];
    const sens = (n) => (n > 0 ? 'À remettre' : n < 0 ? 'À recouvrer' : 'Aucun solde');
    [['TPS', t.tps], ['TVQ', t.tvq], ['Total', t.total]].forEach((k) => rows.push([k[0], c.dec(k[1].collected), c.dec(k[1].recoverable), c.dec(k[1].net), sens(k[1].net)]));
    return rows;
  }
  if (id === 'ventes' || id === 'soumissions') {
    const rows = [['Numéro', 'Date', 'Échéance', 'Client', 'Statut', 'Sous-total', 'TPS', 'TVQ', 'Total']];
    f.listDocs(userId, aid, id === 'ventes' ? 'inv' : 'quo').filter((d) => inRange(d.date, r)).forEach((d) => rows.push([d.number || '', d.date, d.dueDate, d.clientName, (DOC_STATUS[d.status] || d.status) + (d.balance === undefined ? '' : ' (solde ' + c.dec(d.balance) + ')'), c.dec(d.subtotal), c.dec(d.tps), c.dec(d.tvq), c.dec(d.total)]));
    return rows;
  }
  if (id === 'achats') {
    const rows = [['Date', 'Échéance', 'Fournisseur', 'N° du fournisseur', 'Catégorie', 'Total', 'Statut', 'Payée le']];
    const names = c.planOf(userId, aid).names;
    c.listAchats(userId, aid).filter((a) => inRange(a.date, r)).forEach((a) => rows.push([a.date, a.dueDate, a.supplier || '', a.supplierRef || '', a.category ? a.category + ' ' + (names[a.category] || '') : '', c.dec(a.total), (ACH_STATUS[a.status] || a.status) + (a.balance === undefined ? '' : ' (solde ' + c.dec(a.balance) + ')'), a.paidOn || '']));
    return rows;
  }
  if (id === 'clients') {
    const rows = [['Nom', 'Adresse', 'Courriel', 'N° de taxes', 'Archivé', 'Documents']];
    f.listClients(userId, aid).forEach((k) => rows.push([k.name, k.address, k.email, k.taxNo, k.archived ? 'Oui' : 'Non', String(k.docs)]));
    return rows;
  }
  // budget : celui du mois où commence la plage
  const bu = b.budget(userId, aid, r.from.slice(0, 7)), rows = [['Compte', 'Nom du compte', 'Budget', 'Mois précédent', 'Moyenne des 3 mois', 'Réel', 'Écart']];
  bu.categories.forEach((k) => rows.push([k.account, k.name, c.dec(k.budget), c.dec(k.prevBudget), c.dec(k.avg3), c.dec(k.actual), c.dec(k.gap)]));
  return rows;
}

const label = (id, r) => TITLES[id] + (id === 'budget' ? ' (' + r.from.slice(0, 7) + ')' : id === 'bilan' ? ' (au ' + r.to + ')' :' (du ' + r.from + ' au ' + r.to + ')');

// CSV : une page = le tableau seul ; plusieurs = une ligne de titre avant chaque section, une ligne vide entre deux sections.
function csvOf(ids, userId, aid, r) {
  if (ids.length === 1) return c.csv(rowsOf(ids[0], userId, aid, r));
  const rows = [];
  ids.forEach((id, i) => { if (i) rows.push([]); rows.push([label(id, r)]); rowsOf(id, userId, aid, r).forEach((x) => rows.push(x)); });
  return c.csv(rows);
}

// Page imprimable : un saut de page entre sections, toutes les valeurs échappées, aucun script ni ressource externe.
function htmlOf(ids, userId, aid, r) {
  const num = /^-?\d+,\d{2}$/, title = ids.length === 1 ? 'Comptabilité : ' + TITLES[ids[0]] : 'Comptabilité';
  const sections = ids.map((id) => {
    const rows = rowsOf(id, userId, aid, r), head = rows[0];
    return '<section><h2>' + c.esc(label(id, r)) + '</h2><table><tr>' + head.map((h, i) => '<th' + (rows.length > 1 && rows[1][i] !== undefined && num.test(rows[1][i]) ? ' class="n"' : '') + '>' + c.esc(h) + '</th>').join('') + '</tr>'
      + rows.slice(1).map((x) => '<tr>' + x.map((v) => '<td' + (num.test(v) ? ' class="n"' : '') + '>' + c.esc(v) + '</td>').join('') + '</tr>').join('') + '</table>'
      + (rows.length === 1 ? '<p>Aucune ligne.</p>' : '') + '</section>';
  }).join('');
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + c.esc(title) + '</title>'
    + '<style>body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:24px auto;max-width:760px;padding:0 16px}h1{font-size:20px;margin:0}h2{font-size:15px;margin:24px 0 8px}p{margin:4px 0;color:#444}'
    + 'table{width:100%;border-collapse:collapse}td,th{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{font-size:12px;color:#444}.n{text-align:right;white-space:nowrap}'
    + 'section+section{break-before:page;page-break-before:always}@media print{body{margin:0}.noprint{display:none}}</style></head><body><h1>' + c.esc(title) + '</h1><p>Du ' + c.esc(r.from) + ' au ' + c.esc(r.to) + '</p>'
    + '<p class="noprint">Pour enregistrer en PDF : Imprimer, puis « Enregistrer en PDF ».</p>' + sections + '</body></html>';
}

module.exports = { PAGE_IDS, parsePages, csvOf, htmlOf, rowsOf }; // rowsOf : réutilisé par le dossier de fin d'année (compta-fin-annee.js, T13)
