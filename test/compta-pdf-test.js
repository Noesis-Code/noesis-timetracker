// Test unitaire : générateur de PDF de facture en JavaScript pur (server/lib/compta-pdf.js). Structure (en-tête, xref aux bons décalages, %%EOF), accents WinAnsi,
// plusieurs pages, relecture par unpdf (numéro, total, accents), aucun écrasement d'un caractère spécial. Usage : node test/compta-pdf-test.js
const { makeCounter } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
const { invoicePdf, encode, textWidth } = require('../server/lib/compta-pdf');

const base = (lines) => ({ title: 'Facture F-2027-001', stamp: '', date: '2 janvier 2027', dueDate: '1er février 2027', labels: { date: 'Date', due: 'Échéance', billedTo: 'Facturé à' },
  biz: { name: 'Atelier (Gaspard) \\ Inc.', address: '1 rue Exemple\nMontréal QC', email: 'biz@exemple.ca', tpsNo: '123456789 RT0001', tvqNo: '1234567890 TQ0001' },
  client: { name: 'Société Éloïse & Fils', address: '2 avenue Test', email: 'c@exemple.ca', taxNo: '' },
  lines, totals: [{ label: 'Sous-total', amount: '200,00 $' }, { label: 'TPS (n° 123456789 RT0001)', amount: '10,00 $' }, { label: 'TVQ', amount: '19,95 $' }, { label: 'Total', amount: '229,95 $', bold: true }], notes: 'Merci — à bientôt' });

async function read(buf) {
  const unpdf = require('unpdf'); const pdf = await unpdf.getDocumentProxy(new Uint8Array(buf)); let text = '';
  for (let i = 1; i <= pdf.numPages; i++) text += (await (await pdf.getPage(i)).getTextContent()).items.map((it) => it.str).join(' ') + '\n';
  return { pages: pdf.numPages, text };
}
(async () => {
  const one = invoicePdf(base([{ description: 'Service de conception à l’œuvre', qty: '1', unit: '200,00 $', total: '200,00 $' }]));
  const str = one.toString('latin1');
  assert(str.startsWith('%PDF-1.4') && str.trimEnd().endsWith('%%EOF'), 'le fichier commence par %PDF- et finit par %%EOF');
  const xr = Number(/startxref\n(\d+)\n/.exec(str)[1]); assert(str.slice(xr, xr + 4) === 'xref', 'startxref pointe sur la table xref');
  const n = Number(/xref\n0 (\d+)\n/.exec(str)[1]); const ent = str.slice(xr).split('\n').slice(2, 2 + n);
  assert(ent.length === n && ent.slice(1).every((e, i) => str.slice(Number(e.slice(0, 10)), Number(e.slice(0, 10)) + String(i + 1).length + 6) === (i + 1) + ' 0 obj'), 'chaque entrée xref pointe sur son objet');
  const r1 = await read(one);
  assert(r1.pages === 1 && r1.text.includes('F-2027-001') && r1.text.includes('229,95') && r1.text.includes('Éloïse') && r1.text.includes('Échéance') && r1.text.includes('Atelier (Gaspard) \\ Inc.'), 'unpdf relit numéro, total, accents et signes échappés');
  assert(r1.text.includes('123456789 RT0001') && r1.text.includes('Facturé'), 'numéros de taxes et libellés accentués');
  const many = invoicePdf(base(Array.from({ length: 80 }, (_, i) => ({ description: 'Ligne ' + (i + 1) + ' ' + 'très longue description '.repeat(6), qty: '1', unit: '1,00 $', total: '1,00 $' }))));
  const r2 = await read(many);
  assert(r2.pages >= 3 && r2.text.includes('Ligne 80') && r2.text.includes('Page 3 /') && r2.text.includes('229,95'), 'plusieurs pages : toutes les lignes, pied de page numéroté, totaux à la fin (' + r2.pages + ' pages)');
  assert(encode('é’—€ Ω') === '\xe9\x92\x97\x80 ?' && textWidth('0', 10) === 5.56, 'encodage WinAnsi (é ’ — €), caractère inconnu = « ? », largeur Helvetica');
  assert(many.length < 300000, 'taille raisonnable (' + many.length + ' o pour 80 lignes)');
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`); process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
