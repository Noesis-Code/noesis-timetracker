// Patrimoine, lot 4 « Rapports » (28 déc. 2026, mission d'Émilien) : export CSV pour le comptable, UN fichier, comptes du SEUL utilisateur connecté.
// Chaque montant vient des MÊMES fonctions que l'écran (summary, listDebts, getPortfolio, listPositions, listDividends, listFees) : identiques au centime.
// Mêmes conventions que les exports de comptabilité (BOM, point-virgule, virgule décimale, cellules « = + - @ » protégées : compta.csv et compta.dec, jamais recopiés).
// Faits seulement : aucun pourcentage de gain, aucun TRI, aucune comparaison, aucun conseil. Rien n'est journalisé ni envoyé à un tiers. Fiche : docs/fonctionnalites/patrimoine.md
const p = require('./patrimoine');
const { csv, dec } = require('./compta');
const modules = require('./modules');

class RapportError extends Error { constructor(status, message) { super(message); this.status = status; } }
const montreal = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now ? new Date(now) : new Date());
const qty = (n) => String(n).replace('.', ',');
const money = (c) => (Number.isInteger(c) ? dec(c) : '');

// Année civile : « AAAA », de 2000 à l'année en cours + 1 ; absente = année en cours à Montréal.
function cleanYear(v, now) {
  const cur = Number(montreal(now).slice(0, 4));
  if (v === undefined || v === '') return String(cur);
  if (typeof v !== 'string' || !/^\d{4}$/.test(v) || Number(v) < 2000 || Number(v) > cur + 1) throw new RapportError(400, 'Année invalide.');
  return v;
}

function buildRows(userId, year, now) {
  const today = montreal(now);
  const rows = [];
  const section = (title, head, body, foot) => { if (rows.length) rows.push([]); rows.push([title]); rows.push(head); body.forEach((r) => rows.push(r)); if (foot) rows.push(foot); };

  const s = p.summary(userId, {});
  section('Comptes Patrimoine (au ' + today + ')', ['Nom', 'Type', 'Valeur ($)'], s.accounts.map((a) => [a.name, p.KIND_LABELS[a.kind] || a.kind, dec(a.valueCents)]), ['Total', '', dec(s.totalCents)]);

  const d = p.listDebts(userId);
  section('Dettes', ['Nom', 'Type', 'Solde ($)'], d.debts.map((x) => [x.name, p.DEBT_LABELS[x.kind] || x.kind, dec(x.balanceCents)]), ['Total', '', dec(d.totalCents)]);

  section('Valeur nette', ['Élément', 'Montant ($)'], [['Actifs', dec(d.assetsCents)], ['Dettes', dec(d.totalCents)], ['Valeur nette', dec(d.netCents)]]);

  if (modules.isEnabled(userId, 'trade2')) {
    const T = require('./trade2'), dv = require('./trade2/dividends');
    const port = T.getPortfolio(userId, now);
    const pos = T.listPositions(userId, now).filter((x) => x.quantity > 0);
    section('Trade : positions (au ' + today + ')', ['Symbole', 'Compte', 'Quantité', 'Valeur (CAD)', 'Devise d’origine'],
      pos.map((x) => [x.symbol, T.calc.ACCOUNT_LABELS[x.accountType] || x.accountType, qty(x.quantity), dec(x.valueCents), x.originCurrency || 'CAD']), ['Total', '', '', dec(port.broker.valueCents), '']);
    const dl = dv.listDividends(userId, { year }, now); // versements reçus seulement : les versements annoncés ne figurent jamais
    const dy = dl.byYear.find((g) => String(g.year) === year);
    section('Trade : dividendes ' + year, ['Date', 'Symbole', 'Montant', 'Devise', 'Montant (CAD)'],
      dl.dividends.map((x) => [x.date, x.symbol, dec(x.amountCents), x.currency, money(x.cadCents)]), ['Total', '', '', '', dec(dy ? dy.totalCents : 0)]);
    const fl = dv.listFees(userId, { year }, now);
    const fy = fl.byYear.find((g) => String(g.year) === year);
    section('Trade : frais payés ' + year, ['Date', 'Catégorie', 'Montant', 'Devise', 'Montant (CAD)'],
      fl.fees.map((x) => [x.date, x.category, dec(x.amountCents), x.currency, money(x.cadCents)]), ['Total', '', '', '', dec(fy ? fy.totalCents : 0)]);
  }
  return rows;
}

function report(userId, yearIn, now) { const year = cleanYear(yearIn, now); return { year, csv: csv(buildRows(userId, year, now)) }; }

module.exports = { RapportError, cleanYear, buildRows, report };
