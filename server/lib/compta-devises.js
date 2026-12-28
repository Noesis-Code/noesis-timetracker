// Comptabilité, T17 (28 déc. 2026) : PLUSIEURS DEVISES. La devise de base reste le dollar canadien (CAD) : le journal est TOUJOURS écrit en CAD, en cents entiers. Une facture, une soumission, un achat ou une charge peut être saisi en devise étrangère
// (liste fermée CURRENCIES) avec un taux entré À LA MAIN : aucun taux automatique, aucune connexion externe. La devise d'origine, le taux et le montant étranger sont conservés sur le document (colonnes currency, rateMicro, foreignCents) ; rien d'autre ne change.
// Taux : entier à 6 décimales (rateMicro = taux × 1 000 000, de 1 à 1 000 000 000 : 0,000001 à 1 000), jamais de nombre à virgule dans le journal. Conversion = montant étranger × taux, arrondi au cent (demi vers le haut), calculée en BigInt
// (10 M$ × 1 000 dépasserait 2^53). Restriction volontaire : un document en devise étrangère ne porte NI TPS NI TVQ (taxMode « Détaxé » ou « Exonéré ») : le total étranger est alors exactement la somme des lignes ; les taxes se calculeraient sur
// le montant converti, ce qui n'a pas de montant étranger défini. Les écritures manuelles (T03), soldes de départ, taxes et ventes du jour restent en CAD.
// Paiement en devise : le document est payé dans SA devise (montant étranger, facultatif : absent = le solde étranger) avec le taux DU JOUR du paiement (obligatoire). Le compte client / fournisseur est soldé au taux du DOCUMENT (le dernier paiement
// solde exactement le reste en CAD : aucune dérive d'arrondi), la banque reçoit ou verse le montant converti au taux du paiement, la différence va en 4900 Gain de change (produit) ou 6950 Perte de change (charge), dans la MÊME écriture : toujours
// équilibrée au cent près. Paiement en CAD d'un document étranger, ou taux fourni pour un document en CAD : refusé (400). Notes de crédit (T09) et facture récurrente (T14) d'une facture en devise : refusées (409), jamais d'écriture déséquilibrée.
const db = require('../db');
const c = require('./compta');

const CURRENCIES = ['USD', 'EUR', 'GBP'];
const MAX_RATE_MICRO = 1000000000;
const RATE_SCALE = 10 ** 6; // taux en millionièmes (6 décimales)
const fail = c.fail;

// Taux saisi (nombre ou texte, virgule ou point, 6 décimales au plus) -> entier (micro-unités), ou null. Aucun calcul à virgule flottante.
function parseRate(v) {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const m = /^(\d{1,4})(?:[.,](\d{1,6}))?$/.exec(String(v).trim());
  if (!m) return null;
  const micro = Number(m[1]) * RATE_SCALE + Number((m[2] || '').padEnd(6, '0'));
  return micro >= 1 && micro <= MAX_RATE_MICRO ? micro : null;
}
const BAD_RATE = 'Taux de change invalide : indiquez un nombre supérieur à 0, d’au plus 1 000, avec 6 décimales au plus (par exemple 1,3650).';

// Montant étranger (cents) × taux (micro) -> cents CAD, arrondi au cent (demi vers le haut).
function conv(cents, rateMicro) { return Number((BigInt(cents) * BigInt(rateMicro) * 2n + 1000000n) / 2000000n); }

// Corps d'une requête : { currency?, rate? } -> null (CAD) ou { currency, rateMicro } ; refus 400 sinon. « CAD », absent, null ou vide = dollars canadiens.
function parseFx(b) {
  const cur = b.currency === undefined || b.currency === null || b.currency === '' || b.currency === 'CAD' ? null : b.currency;
  const hasRate = b.rate !== undefined && b.rate !== null && b.rate !== '';
  if (cur === null) { if (hasRate) fail(400, 'Un taux de change n’a de sens qu’avec une devise étrangère.'); return null; }
  if (typeof cur !== 'string' || !CURRENCIES.includes(cur)) fail(400, 'Devise inconnue : ' + CURRENCIES.join(', ') + ' ou CAD.');
  if (!hasRate) fail(400, 'Indiquez le taux de change (dollars canadiens pour 1 ' + cur + ').');
  const rateMicro = parseRate(b.rate);
  if (rateMicro === null) fail(400, BAD_RATE);
  return { currency: cur, rateMicro };
}
// Un document en devise ne porte pas de taxes (voir plus haut).
function assertNoTax(taxMode) { if (taxMode !== 'detaxe' && taxMode !== 'exonere') fail(400, 'Un document en devise étrangère ne porte ni TPS ni TVQ : choisissez « Détaxé » ou « Exonéré ».', 'devise_taxes'); }
// Converti en CAD, borné comme une saisie (au moins 1 cent, au plus MAX_CENTS).
function toCad(foreignCents, rateMicro) {
  const v = conv(foreignCents, rateMicro);
  if (v < 1) fail(400, 'Ce montant est trop petit : converti en dollars canadiens, il est inférieur à 1 cent.');
  if (v > c.MAX_CENTS) fail(400, 'Ce montant est trop élevé.');
  return v;
}
const rateText = (micro) => { const s = String(micro).padStart(7, '0'); return s.slice(0, -6) + ',' + s.slice(-6).replace(/0{1,2}$/, '').padEnd(4, '0'); }; // 1365000 -> « 1,3650 »
const fmt = (cents, cur) => (cents / 100).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (cur || '$');

const tag = (entryId, cur, rateMicro, foreignCents) => db.prepare('UPDATE compta_entries SET currency = ?, rateMicro = ?, foreignCents = ? WHERE id = ?').run(cur, rateMicro, foreignCents, entryId);
// Total déjà payé en devise étrangère (paiements actifs d'un document).
const foreignPaid = (userId, aid, docEntryId) => db.prepare('SELECT COALESCE(SUM(foreignCents), 0) AS s FROM compta_entries WHERE userId = ? AND activityId = ? AND linkId = ? AND type = ? AND source = ? AND revDate IS NULL AND currency IS NOT NULL')
  .get(userId, aid, docEntryId, 'pay', 'saisie').s;

// Champs ajoutés à la vue d'une écriture en devise (aucun pour une écriture en CAD : sorties inchangées).
function viewFields(e) {
  const o = { currency: e.currency, rateMicro: e.rateMicro, foreign: e.foreignCents };
  if (e.type === 'ach' || e.type === 'chg' || e.type === 'vte') o.foreignBalance = Math.max(0, e.foreignCents - foreignPaid(e.userId, e.activityId, e.id));
  return o;
}

// Paiement d'un document en devise (voir l'en-tête). e = écriture du document (ach, chg ou vte, étiquetée en devise) ; dueCad = total dû en CAD (la vente : total moins les notes de crédit, toujours nul ici) ;
// amount = cents étrangers (facultatif) ; rateMicro = taux du jour du paiement, déjà validé ; label = libellé du journal (comme un paiement en CAD). Renvoie l'id de l'écriture de paiement. À appeler dans la transaction de l'appelant, après assertOpen.
function pay(userId, aid, e, dueCad, date, amount, rateMicro, label) {
  const sale = e.type === 'vte', st = c.payState(userId, aid, e.id, dueCad), remF = e.foreignCents - foreignPaid(userId, aid, e.id);
  if (st.settled || remF <= 0) fail(409, sale ? 'Cette facture est déjà payée.' : 'Cette saisie est déjà payée.');
  let F = remF;
  if (amount !== undefined && amount !== null) {
    if (!Number.isInteger(amount) || amount <= 0 || amount > c.MAX_CENTS) fail(400, 'Montant du paiement invalide : indiquez un montant supérieur à 0.');
    if (amount > remF) fail(400, 'Ce paiement dépasse le solde restant (' + fmt(remF, e.currency) + ') : le total payé ne peut pas dépasser le montant dû.', 'depassement');
    F = amount;
  }
  // Solde du compte client / fournisseur : au taux du document ; le dernier paiement prend exactement le reste (en CAD), un paiement partiel laisse au moins 1 cent.
  let cleared;
  if (F === remF) cleared = st.balance;
  else {
    cleared = Math.min(conv(F, e.rateMicro), st.balance - 1);
    if (cleared < 1) fail(400, 'Ce montant est trop petit pour être payé en partie : payez le solde en une fois.', 'montant_trop_petit');
  }
  const cash = conv(F, rateMicro);
  if (cash < 1) fail(400, 'Ce montant est trop petit : converti en dollars canadiens, il est inférieur à 1 cent.');
  if (cash > c.MAX_CENTS) fail(400, 'Ce montant est trop élevé.');
  const diff = cash - cleared; // > 0 : la banque reçoit plus (vente) ou verse plus (achat) que le solde du document
  const lines = sale
    ? [{ account: '1010', debit: cash, credit: 0 }, { account: '6950', debit: diff < 0 ? -diff : 0, credit: 0 }, { account: '1100', debit: 0, credit: cleared }, { account: '4900', debit: 0, credit: diff > 0 ? diff : 0 }]
    : [{ account: '2100', debit: cleared, credit: 0 }, { account: '6950', debit: diff > 0 ? diff : 0, credit: 0 }, { account: '1010', debit: 0, credit: cash }, { account: '4900', debit: 0, credit: diff < 0 ? -diff : 0 }];
  const id = c.insertEntry(userId, aid, { date, label, source: 'saisie', type: 'pay', supplier: e.supplier, linkId: e.id }, lines);
  tag(id, e.currency, rateMicro, F);
  return id;
}

module.exports = { CURRENCIES, parseRate, parseFx, conv, toCad, assertNoTax, fmt, rateText, tag, foreignPaid, viewFields, pay, BAD_RATE };
