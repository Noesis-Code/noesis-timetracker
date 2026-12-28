// Test fonctionnel HTTP : Comptabilité T09, notes de crédit. Note partielle puis complémentaire sur une facture TPS + TVQ (NC-AAAA-001, 002, 003 sans trou), écritures équilibrées D 4000 / 2200 / 2210 C 1100 exactes au cent,
// Résultats, rapport TPS/TVQ et bilan à jour, solde client = total − paiements − notes (T08), dépassement refusé d'un cent, remboursement non pris en charge (crédit > solde restant), annulation d'une note
// (écriture inverse, numéro conservé, solde rétabli), annulation de la facture refusée tant qu'une note est active, mois verrouillé, brouillon / annulée, validations, taxMode hérité, numérotation par année et par activité,
// PDF échappé, isolation, 403 (module éteint, invité en lecture seule), export du profil (Loi 25), suppression d'activité, rapport du jour, relance, trésorerie, courriel.
// Usage : node test/fonctionnel-compta-credit.js
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const taxes = (ht, mode) => { const tps = mode === 'tps' || mode === 'tpstvq' ? Math.floor((ht * 10 + 100) / 200) : 0, tvq = mode === 'tpstvq' ? Math.floor((ht * 19950 + 100000) / 200000) : 0; return { tps, tvq, total: ht + tps + tvq }; };

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'nc1'), o = await newUser(s.base, 'nc2'), vw = await newUser(s.base, 'ncv');
    const c = u.c, A = u.activityId, B = o.activityId, TD = today(), Y = Number(TD.slice(0, 4));
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const q = (p) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + A;
    const rg = '&from=' + plus(TD, -800) + '&to=' + plus(TD, 5);
    const cl = (await c.post('/api/compta/clients', { activityId: A, name: 'Client Crédit' })).body;
    const L = (e, a) => e.lines.find((l) => l.account === a) || { debit: 0, credit: 0 };
    const journal = async () => (await c.get(q('journal?x=1' + rg))).body.entries;
    const mkInv = async (date, lines, taxMode, clientId) => {
      const d = (await c.post('/api/compta/factures', { activityId: A, clientId: clientId || cl.id, date, dueDate: plus(date, 30), taxMode: taxMode || 'tpstvq', notes: '', lines })).body;
      return (await c.post('/api/compta/factures/' + d.id + '/emettre', { activityId: A })).body;
    };
    const nc = (id, b) => c.post('/api/compta/factures/' + id + '/notes-credit', Object.assign({ activityId: A }, b));
    const pay = (id, b) => c.post('/api/compta/factures/' + id + '/payer', Object.assign({ activityId: A }, b));
    const getInv = async (id) => (await c.get(q('factures/' + id))).body;
    const cancelNote = (id) => c.post('/api/compta/notes-credit/' + id + '/annuler', { activityId: A });

    // ----- Facture : 2 lignes, 2 500,00 $ + TPS 125,00 + TVQ 249,38 = 2 874,38 $ -----
    const inv = await mkInv(plus(TD, -20), [{ description: 'Conception', qty: 2, unit: 100000 }, { description: 'Hébergement', qty: 1, unit: 50000 }]);
    const I = inv.id, T0 = inv.total, tx = taxes(250000, 'tpstvq');
    assert(inv.status === 'recevoir' && T0 === tx.total && T0 === 287438, 'facture émise : 2 874,38 $');
    const entryBefore = (await journal()).find((e) => e.id === inv.entryId);
    const sum0 = (await c.get(q('summary?x=1' + rg))).body, res0 = (await c.get(q('results?x=1' + rg))).body, tr0 = (await c.get(q('tax-report?x=1' + rg))).body;
    assert(sum0.sales === 250000 && tr0.tps.collected === 12500 && tr0.tvq.collected === 24938, 'avant la note : ventes 2 500 $, TPS 125 $, TVQ 249,38 $');

    // ----- Refus : brouillon, annulée, validations, date -----
    const draft = (await c.post('/api/compta/factures', { activityId: A, clientId: cl.id, date: TD, dueDate: plus(TD, 30), taxMode: 'tpstvq', notes: '', lines: [{ description: 'X', qty: 1, unit: 1000 }] })).body;
    assert((await nc(draft.id, { all: true })).status === 409, 'brouillon : note refusée (409)');
    const dead = await mkInv(TD, [{ description: 'Annulée', qty: 1, unit: 1000 }]);
    await c.post('/api/compta/factures/' + dead.id + '/annuler', { activityId: A });
    assert((await nc(dead.id, { all: true })).status === 409, 'facture annulée : note refusée (409)');
    const bad = async (b) => (await nc(I, b)).status;
    assert(await bad({ all: true, date: 'pas une date' }) === 400 && await bad({ all: true, date: '2026-02-30' }) === 400, 'date invalide : 400');
    assert(await bad({ all: true, date: plus(TD, -21) }) === 400, 'date avant la facture : 400');
    assert(await bad({}) === 400 && await bad({ all: true, lines: [{ line: 0, qty: 1 }] }) === 400 && await bad({ all: false }) === 400 && await bad({ lines: [] }) === 400 && await bad({ all: true, extra: 1 }) === 400, 'corps invalide (ni tout ni lignes, les deux, vide, champ inconnu) : 400');
    let allBad = true;
    for (const ql of [0, -1, 1.2345, '1', null, 1e30, NaN]) { const r = await nc(I, { lines: [{ line: 0, qty: ql }] }); if (r.status !== 400) allBad = false; }
    assert(allBad, 'quantités 0, négative, 4 décimales, texte, nulle, énorme : 400');
    assert(await bad({ lines: [{ line: 5, qty: 1 }] }) === 400 && await bad({ lines: [{ line: -1, qty: 1 }] }) === 400 && await bad({ lines: [{ line: 0, qty: 1, unit: 5 }] }) === 400 && await bad({ lines: [{ line: 0.5, qty: 1 }] }) === 400, 'ligne inconnue ou champs en trop : 400');
    assert(await bad({ lines: [{ description: '', qty: 1, unit: 100 }] }) === 400 && await bad({ lines: [{ description: 'x', qty: 1, unit: 0 }] }) === 400 && await bad({ lines: [{ description: 'x', qty: 1, unit: 1.5 }] }) === 400, 'ligne libre invalide : 400');
    const tooMuch = await nc(I, { lines: [{ line: 0, qty: 2.001 }] });
    assert(tooMuch.status === 400 && tooMuch.body.code === 'depassement_credit', 'quantité > quantité restante : 400 depassement_credit');
    assert((await c.get(q('notes-credit'))).body.length === 0, 'les refus n’ont rien écrit : aucune note');

    // ----- Note 1 : 1 × Conception = 1 000,00 $ + TPS 50 + TVQ 99,75 = 1 149,75 $ -----
    const n1r = await nc(I, { date: TD, lines: [{ line: 0, qty: 1 }] }), n1 = n1r.body;
    assert(n1r.status === 200 && n1.number === 'NC-' + Y + '-001' && n1.subtotal === 100000 && n1.tps === 5000 && n1.tvq === 9975 && n1.total === 114975 && n1.status === 'emise' && n1.taxMode === 'tpstvq' && n1.invoiceNumber === inv.number, 'note 1 : NC-AAAA-001, 1 149,75 $ (taxes recalculées, mode hérité)');
    assert(n1.lines.length === 1 && n1.lines[0].description === 'Conception' && n1.lines[0].qty === 1 && n1.lines[0].unit === 100000 && n1.lines[0].total === 100000, 'note 1 : ligne reprise de la facture (description et prix)');
    let J = await journal();
    const e1 = J.find((e) => e.id === n1.entryId);
    assert(e1 && e1.type === 'nc' && e1.source === 'saisie' && e1.date === TD && L(e1, '4000').debit === 100000 && L(e1, '2200').debit === 5000 && L(e1, '2210').debit === 9975 && L(e1, '1100').credit === 114975 && e1.lines.length === 4
      && e1.lines.reduce((a, l) => a + l.debit, 0) === e1.lines.reduce((a, l) => a + l.credit, 0), 'écriture : D 4000 / 2200 / 2210, C 1100, équilibrée au cent');
    assert(!e1.lines.some((l) => l.account === '1010'), 'une note ne touche pas la banque (aucun mouvement 1010)');
    const entryAfter = J.find((e) => e.id === inv.entryId);
    assert(JSON.stringify(entryAfter) === JSON.stringify(entryBefore) && !entryAfter.cancelled, 'journal immuable : la vente d’origine est inchangée');
    let d = await getInv(I);
    assert(d.total === T0 && d.credited === 114975 && d.creditNotes === 1 && d.balance === T0 - 114975 && d.status === 'recevoir' && d.paidAmount === 0, 'facture : total inchangé, créditée 1 149,75 $, solde = total − notes');
    const lst = (await c.get(q('factures'))).body.find((x) => x.id === I);
    assert(lst.credited === 114975 && lst.creditNotes === 1 && lst.balance === T0 - 114975, 'liste Ventes : montant crédité et nombre de notes');
    const sum1 = (await c.get(q('summary?x=1' + rg))).body, res1 = (await c.get(q('results?x=1' + rg))).body, tr1 = (await c.get(q('tax-report?x=1' + rg))).body;
    assert(sum1.sales === 150000 && res1.sales === 150000 && res1.revenue.find((r) => r.account === '4000').amount === 150000, 'Résultats et résumé : ventes nettes 1 500 $');
    assert(tr1.tps.collected === 7500 && tr1.tvq.collected === 14963 && tr1.total.collected === 22463 && sum1.taxesDue === 22463, 'rapport TPS/TVQ : perçues réduites (75 $ / 149,63 $)');
    const bs = (await c.get(q('balance-sheet?date=' + TD))).body;
    assert(bs.equilibre === 0 && bs.actif.lines.find((l) => l.account === '1100').amount === T0 - 114975, 'bilan : équilibré, comptes clients = solde');

    // ----- T08 : paiement partiel puis dépassements -----
    const p1 = await pay(I, { date: plus(TD, -5), amount: 50000 });
    assert(p1.status === 200 && p1.body.balance === T0 - 114975 - 50000 && p1.body.paidAmount === 50000 && p1.body.credited === 114975 && p1.body.status === 'partielle', 'avec un acompte : solde = total − paiements − notes (1 224,63 $)');
    const bal = T0 - 114975 - 50000;
    const over = await nc(I, { lines: [{ description: 'Dépassement', qty: 1, unit: 150001 }] });
    assert(taxes(150001, 'tpstvq').total === T0 - 114975 + 1 && over.status === 400 && over.body.code === 'depassement_credit', 'total de la note > total de la facture moins les notes (d’un cent) : 400 depassement_credit');
    const refund = await nc(I, { all: true });
    assert(refund.status === 409 && refund.body.code === 'remboursement_non_pris_en_charge' && /remboursement n’est pas pris en charge/.test(refund.body.error) && /paiement/.test(refund.body.error), 'crédit > solde restant : remboursement non pris en charge (409, message clair)');
    // ----- Note 2 : Hébergement 500,00 $ + 25 + 49,88 = 574,88 $, dans le solde -----
    const n2r = await nc(I, { lines: [{ line: 1, qty: 1 }] }), n2 = n2r.body;
    assert(n2r.status === 200 && n2.number === 'NC-' + Y + '-002' && n2.total === 57488 && n2.tps === 2500 && n2.tvq === 4988, 'note 2 : NC-AAAA-002 (574,88 $), numéro continu');
    d = await getInv(I);
    assert(d.balance === bal - 57488 && d.credited === 114975 + 57488 && d.creditNotes === 2 && d.status === 'partielle', 'solde après la note 2 : 649,75 $');
    const rest = await nc(I, { all: true });
    assert(rest.status === 409 && rest.body.code === 'remboursement_non_pris_en_charge', 'le reste de la facture (1 149,75 $) dépasse le solde (649,75 $) : refusé');
    // ----- Retirer l'acompte puis créditer le reste : la somme des notes = la facture au cent près -----
    assert((await c.post('/api/compta/payments/' + p1.body.payments[0].id + '/cancel', { activityId: A })).status === 200, 'acompte annulé');
    const n3r = await nc(I, { all: true }), n3 = n3r.body;
    assert(n3r.status === 200 && n3.number === 'NC-' + Y + '-003' && n3.subtotal === 100000 && n3.tps === 5000 && n3.tvq === 9975 && n3.total === 114975, 'note 3 « tout » : reste de la facture (1 149,75 $), NC-AAAA-003');
    assert(n1.total + n2.total + n3.total === T0 && n1.tps + n2.tps + n3.tps === 12500 && n1.tvq + n2.tvq + n3.tvq === 24938, 'somme des trois notes = facture (total, TPS, TVQ) au cent près');
    d = await getInv(I);
    assert(d.status === 'creditee' && d.balance === 0 && d.credited === T0 && d.paidOn === null, 'facture entièrement créditée : statut « creditee », rien n’est dû');
    const sum2 = (await c.get(q('summary?x=1' + rg))).body, tr2 = (await c.get(q('tax-report?x=1' + rg))).body;
    assert(sum2.sales === 0 && tr2.total.collected === 0 && sum2.taxesDue === 0, 'ventes et taxes perçues de la facture entièrement inversées');
    assert((await nc(I, { all: true })).status === 409 && (await nc(I, { lines: [{ line: 0, qty: 1 }] })).status === 400, 'plus rien à créditer : refusé');
    assert((await pay(I, { date: TD })).status === 409 && (await pay(I, { date: TD, amount: 100 })).status === 409, 'facture créditée : aucun paiement');
    assert((await c.get(q('factures/' + I + '/relance'))).status === 409 && (await c.post('/api/compta/factures/' + I + '/courriel/apercu', { activityId: A, kind: 'facture' })).status === 409, 'facture créditée : ni relance ni courriel de facture');
    const cx = await c.post('/api/compta/factures/' + I + '/annuler', { activityId: A });
    assert(cx.status === 409 && cx.body.code === 'notes_actives' && /notes de crédit/.test(cx.body.error), 'annulation de la facture refusée tant qu’une note est active');
    const bs2 = (await c.get(q('balance-sheet?date=' + TD))).body;
    assert(bs2.equilibre === 0 && !bs2.actif.lines.some((l) => l.account === '1100'), 'bilan : comptes clients à zéro');

    // ----- Annulation d'une note -----
    const c3 = await cancelNote(n3.id);
    assert(c3.status === 200 && c3.body.status === 'annulee' && c3.body.number === n3.number, 'note 3 annulée : garde son numéro');
    J = await journal();
    const inv3 = J.find((e) => e.source === 'annulation' && e.linkId === n3.entryId);
    assert(inv3 && L(inv3, '4000').credit === 100000 && L(inv3, '2200').credit === 5000 && L(inv3, '2210').credit === 9975 && L(inv3, '1100').debit === 114975 && J.find((e) => e.id === n3.entryId).cancelled, 'écriture inverse exacte ; l’original reste, marqué annulé');
    d = await getInv(I);
    assert(d.status === 'recevoir' && d.balance === T0 - n1.total - n2.total && d.credited === n1.total + n2.total && d.creditNotes === 2, 'solde rétabli après l’annulation');
    assert((await cancelNote(n3.id)).status === 409 && (await c.post('/api/compta/entries/' + n3.entryId + '/cancel', { activityId: A })).status === 409, 'double annulation refusée ; l’écriture d’une note ne s’annule pas par le journal');
    const n4 = (await nc(I, { all: true })).body;
    assert(n4.number === 'NC-' + Y + '-004' && n4.total === 114975, 'le numéro annulé n’est jamais réutilisé (NC-AAAA-004)');
    assert((await cancelNote(n4.id)).status === 200 && (await cancelNote(n2.id)).status === 200 && (await cancelNote(n1.id)).status === 200, 'toutes les notes annulées');
    assert((await getInv(I)).credited === undefined && (await getInv(I)).balance === T0, 'facture sans note active : solde = total');
    const sum3 = (await c.get(q('summary?x=1' + rg))).body, res3 = (await c.get(q('results?x=1' + rg))).body, tr3 = (await c.get(q('tax-report?x=1' + rg))).body;
    assert(sum3.sales === sum0.sales && sum3.result === sum0.result && res3.sales === res0.sales && tr3.total.net === tr0.total.net && tr3.tps.collected === 12500, 'notes toutes annulées : ventes et taxes comme avant');
    const lst2 = await c.get(q('notes-credit'));
    assert(lst2.status === 200 && lst2.body.length === 4 && lst2.body.every((n) => n.status === 'annulee') && (await c.get(q('notes-credit?invoiceId=' + I))).body.length === 4 && (await c.get(q('notes-credit?invoiceId=' + dead.id))).body.length === 0 && (await c.get(q('notes-credit?invoiceId=abc'))).status === 400, 'liste des notes (filtre par facture)');
    assert((await c.get(q('notes-credit/' + n1.id))).body.lines.length === 1 && (await c.get(q('notes-credit/99999'))).status === 404 && (await c.get(q('notes-credit/abc'))).status === 400, 'détail d’une note : lignes ; inconnue 404 ; identifiant invalide 400');
    // La facture peut maintenant s'annuler (plus de note active)
    assert((await c.post('/api/compta/factures/' + I + '/annuler', { activityId: A })).status === 200, 'facture annulable une fois les notes annulées');

    // ----- Rapport du jour, relance, trésorerie, courriel (facture partiellement créditée, non échue) -----
    const inv2 = await mkInv(TD, [{ description: 'Mandat', qty: 1, unit: 100000 }]);
    const m1 = (await nc(inv2.id, { date: TD, lines: [{ description: 'Rabais', qty: 1, unit: 20000 }] })).body;
    assert(m1.total === 22995 && m1.lines[0].line === null, 'ligne libre (description, quantité, prix) : note de 229,95 $');
    const rj = (await c.get(q('rapport-jour?date=' + TD))).body;
    assert(rj.receivable === 114975 - 22995 && rj.issued.total === 114975, 'rapport du jour : à recevoir = solde, ventes émises inchangées');
    const rel = await c.get(q('factures/' + inv2.id + '/relance'));
    assert(rel.status === 200 && /919,80/.test(rel.body.text) && /solde restant/.test(rel.body.text), 'relance : montant dû = solde (919,80 $)');
    const tre = (await c.get(q('treasury'))).body;
    assert(tre.weeks.reduce((a, w) => a + w.inflow, 0) === 114975 - 22995, 'trésorerie : entrée prévue = solde');
    const ap = await c.post('/api/compta/factures/' + inv2.id + '/courriel/apercu', { activityId: A, kind: 'facture' });
    assert(ap.status === 200 && /919,80/.test(ap.body.text), 'aperçu du courriel : montant net des notes');
    assert((await c.get(q('export/page?pages=ventes&format=csv' + rg))).text.includes('(solde 919,80)'), 'export Ventes : solde net');
    const r2 = await c.post('/api/compta/factures/' + inv2.id + '/payer', { activityId: A, date: TD });
    assert(r2.status === 200 && r2.body.status === 'payee' && r2.body.paidAmount === 91980 && r2.body.balance === 0, 'sans montant, le paiement = le solde après notes : payée');
    assert((await nc(inv2.id, { lines: [{ description: 'Encore', qty: 1, unit: 100 }] })).body.code === 'remboursement_non_pris_en_charge', 'facture payée : note refusée (aucun remboursement)');

    // ----- Retard sur le solde -----
    const invR = await mkInv(plus(TD, -60), [{ description: 'Échue', qty: 2, unit: 10000 }], 'detaxe');
    const nR = await nc(invR.id, { date: TD, lines: [{ line: 0, qty: 1 }] });
    const dR = await getInv(invR.id);
    assert(nR.status === 200 && dR.status === 'retard' && dR.balance === 10000, 'échue et partiellement créditée : en retard sur le solde (100 $)');
    assert((await nc(invR.id, { date: TD, all: true })).status === 200 && (await getInv(invR.id)).status === 'creditee', 'échue et entièrement créditée : « créditée », plus en retard');

    // ----- Taxes héritées : TPS seule, détaxé -----
    const invT = await mkInv(TD, [{ description: 'Service', qty: 3, unit: 10000 }], 'tps'), invD = await mkInv(TD, [{ description: 'Export', qty: 1, unit: 33333 }], 'detaxe');
    const nT = (await nc(invT.id, { lines: [{ line: 0, qty: 1 }] })).body, nD = (await nc(invD.id, { all: true })).body;
    assert(nT.taxMode === 'tps' && nT.subtotal === 10000 && nT.tps === 500 && nT.tvq === 0 && nT.total === 10500, 'TPS seule : note à 105,00 $, pas de TVQ');
    assert(nD.taxMode === 'detaxe' && nD.tps === 0 && nD.tvq === 0 && nD.total === 33333 && (await getInv(invD.id)).status === 'creditee', 'détaxé : aucune taxe, créditée');
    const eT = (await journal()).find((e) => e.id === nT.entryId);
    assert(eT.lines.length === 3 && L(eT, '2210').debit === 0 && L(eT, '2200').debit === 500, 'écriture sans ligne de TVQ pour une facture TPS seule');

    // ----- Mois verrouillé -----
    const old = plus(TD, -100), oldMonth = old.slice(0, 7), invL = await mkInv(old, [{ description: 'Ancienne', qty: 1, unit: 10000 }]);
    assert((await c.put('/api/compta/months/' + oldMonth + '/lock', { activityId: A, locked: true })).status === 200, 'mois ancien verrouillé');
    const lk = await nc(invL.id, { date: old, all: true });
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille', 'note datée d’un mois verrouillé : refusée');
    assert((await c.get(q('notes-credit?invoiceId=' + invL.id))).body.length === 0, 'aucun numéro consommé par le refus');
    const okL = await nc(invL.id, { date: TD, all: true });
    assert(okL.status === 200, 'note datée d’un mois ouvert : acceptée');
    const cL = await cancelNote(okL.body.id);
    assert(cL.status === 200, 'annulation d’une note d’un mois ouvert : acceptée');

    // ----- Numérotation par année et par activité -----
    const invP = await mkInv((Y - 1) + '-06-15', [{ description: 'Année passée', qty: 1, unit: 10000 }]);
    const nP = (await nc(invP.id, { date: (Y - 1) + '-06-20', all: true })).body;
    assert(nP.number === 'NC-' + (Y - 1) + '-001', 'année précédente : séquence propre (NC-' + (Y - 1) + '-001)');
    const A2 = (await c.post('/api/activities', { name: 'Seconde' })).body.id;
    await c.put('/api/activities/' + A2, { userId: u.id, comptaOn: true });
    const cl2 = (await c.post('/api/compta/clients', { activityId: A2, name: 'Client 2' })).body;
    const i2 = (await c.post('/api/compta/factures', { activityId: A2, clientId: cl2.id, date: TD, dueDate: plus(TD, 30), taxMode: 'tpstvq', notes: '', lines: [{ description: 'Z', qty: 1, unit: 10000 }] })).body;
    await c.post('/api/compta/factures/' + i2.id + '/emettre', { activityId: A2 });
    const nA2 = (await c.post('/api/compta/factures/' + i2.id + '/notes-credit', { activityId: A2, all: true })).body;
    assert(nA2.number === 'NC-' + Y + '-001', 'autre activité : séquence propre (NC-AAAA-001)');
    assert((await c.post('/api/compta/factures/' + i2.id + '/notes-credit', { activityId: A, all: true })).status === 404, 'facture d’une autre activité : 404');

    // ----- PDF -----
    const clX = (await c.post('/api/compta/clients', { activityId: A, name: '<script>alert(1)</script> & Cie' })).body;
    const invX = await mkInv(TD, [{ description: '<b>Ligne</b> "x"', qty: 1, unit: 10000 }], 'tpstvq', clX.id);
    const nX = (await nc(invX.id, { all: true })).body;
    const pdf = await c.get(q('notes-credit/' + nX.id + '/pdf'));
    assert(pdf.status === 200 && /<title>Note de crédit NC-/.test(pdf.text) && !/<script>alert/.test(pdf.text) && /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; Cie/.test(pdf.text) && /&lt;b&gt;Ligne&lt;\/b&gt;/.test(pdf.text), 'PDF : titre « Note de crédit », client et lignes échappés');
    assert(/Facture d’origine : F-/.test(pdf.text) && /Total crédité/.test(pdf.text) && !/<script/i.test(pdf.text.replace(/<style>[\s\S]*?<\/style>/, '')), 'PDF : facture d’origine, total crédité, aucun script');
    await cancelNote(nX.id);
    assert(/Annulée/.test((await c.get(q('notes-credit/' + nX.id + '/pdf'))).text), 'PDF d’une note annulée : mention « Annulée »');
    assert((await c.get(q('notes-credit/abc/pdf'))).status === 400 && (await c.get(q('notes-credit/99999/pdf'))).status === 404, 'PDF : identifiant invalide 400, inconnu 404');

    // ----- Isolation, module éteint, invité en lecture seule -----
    assert((await o.c.get('/api/compta/notes-credit/' + n1.id + '?activityId=' + B)).status === 404 && (await o.c.get('/api/compta/notes-credit/' + n1.id + '/pdf?activityId=' + B)).status === 404, 'note d’un autre compte : 404 (détail et PDF)');
    assert((await o.c.post('/api/compta/notes-credit/' + n1.id + '/annuler', { activityId: B })).status === 404 && (await o.c.post('/api/compta/factures/' + inv2.id + '/notes-credit', { activityId: B, all: true })).status === 404, 'annuler ou créer sur le compte d’un autre : 404');
    assert((await o.c.get('/api/compta/notes-credit?activityId=' + A)).status === 403 && (await o.c.get('/api/compta/notes-credit?activityId=' + B)).body.length === 0, 'activité d’un autre compte : 403 ; sa liste est vide');
    const own = await c.post('/api/compta/access', { activityId: A, viewer: 'Testncv' });
    assert(own.status === 201, 'invité comptable créé');
    const V = vw.c, keep = (await c.get(q('notes-credit'))).body.length;
    assert((await V.get(q('notes-credit'))).status === 200 && (await V.get(q('notes-credit/' + n1.id))).body.number === n1.number && (await V.get(q('notes-credit/' + n1.id + '/pdf'))).status === 200, 'invité : lecture permise (liste, détail, PDF)');
    const v1 = await V.post('/api/compta/factures/' + inv2.id + '/notes-credit', { activityId: A, all: true }), v2 = await V.post('/api/compta/notes-credit/' + m1.id + '/annuler', { activityId: A });
    assert(v1.status === 403 && v1.body.code === 'compta_lecture_seule' && v2.status === 403 && v2.body.code === 'compta_lecture_seule', 'invité : création et annulation refusées (compta_lecture_seule)');
    assert((await c.get(q('notes-credit'))).body.length === keep && (await c.get(q('notes-credit/' + m1.id))).body.status === 'emise', 'rien n’a bougé après les refus');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: false });
    const off = await nc(inv2.id, { all: true }), off2 = await c.get(q('notes-credit')), off3 = await cancelNote(m1.id);
    assert(off.status === 403 && off.body.code === 'compta_off' && off2.status === 403 && off3.status === 403, 'module éteint : 403');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });

    // ----- Export Loi 25 et suppression d'activité -----
    assert((await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' })).status === 200, 'revérification du mot de passe');
    const ex = (await c.get('/api/profile/export')).body.compta;
    assert(ex && ex.creditNotes.some((n) => n.number === n1.number && n.total === 114975 && n.status === 'annulee') && ex.creditNotes.length >= 8 && ex.creditNoteLines.some((l) => l.description === 'Conception' && l.qtyMilli === 1000 && l.unitCents === 100000), 'export du profil : notes de crédit et leurs lignes');
    const db = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    const cnt = (aid) => db.prepare('SELECT COUNT(*) AS n FROM compta_credit_notes WHERE activityId = ?').get(aid).n, cntL = () => db.prepare('SELECT COUNT(*) AS n FROM compta_credit_note_lines').get().n;
    const l0 = cntL(), nA2lines = db.prepare('SELECT COUNT(*) AS n FROM compta_credit_note_lines WHERE creditId = ?').get(nA2.id).n;
    assert(cnt(A2) === 1 && nA2lines === 1, 'base : la note de la seconde activité existe');
    assert((await c.del('/api/activities/' + A2)).status === 200 && cnt(A2) === 0 && cntL() === l0 - nA2lines && cnt(A) > 0, 'suppression de l’activité : ses notes et leurs lignes sont effacées (cascade), pas celles des autres');
    db.close();
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
