// Test fonctionnel HTTP : Comptabilité, écriture de journal manuelle (T03) : équilibrée acceptée (journal, résultats, taxes, budget, exports, export du profil), refus (déséquilibre, une ligne,
// débit ET crédit, montant nul / décimal / négatif, compte inconnu ou masqué, mois verrouillé, date, libellé, champ inconnu, trop de lignes), annulation par écriture inverse (journal immuable), isolation, 403.
// Usage : node test/fonctionnel-compta-manuelle.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'man1'), o = await newUser(s.base, 'man2'), n = await newUser(s.base, 'man3');
    const c = u.c, A = u.activityId, B = o.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const T0 = require('../server/lib/compta').today(), M = T0.slice(0, 7), FROM = M + '-01', TO = T0;
    const q = (aid) => '?activityId=' + (aid || A) + '&from=' + FROM + '&to=' + TO;
    const man = (b, who, aid) => (who || c).post('/api/compta/manual-entries', Object.assign({ activityId: aid || A }, b));
    const ok2 = (date) => ({ date: date || T0, label: 'Ajustement', lines: [{ account: '6100', debit: 5000, credit: 0 }, { account: '1010', debit: 0, credit: 5000 }] });
    const get = async (p) => (await c.get(p)).body;
    const snapOf = async () => JSON.stringify([await get('/api/compta/journal' + q()), await get('/api/compta/results' + q()), await get('/api/compta/summary' + q()), await get('/api/compta/tax-report' + q())]);

    // Sorties d'une activité SANS écriture manuelle : octet pour octet identiques avant / après un refus
    assert((await c.post('/api/compta/entries', { activityId: A, type: 'chg', date: T0, supplier: 'Papeterie', category: '6100', amount: 10000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false })).status < 300, 'charge de départ');
    const before = await snapOf();
    const rBad = await man({ date: T0, label: 'X', lines: [{ account: '6100', debit: 100, credit: 0 }, { account: '1010', debit: 0, credit: 99 }] });
    assert(rBad.status === 400 && rBad.body.code === 'desequilibre' && await snapOf() === before, 'écriture refusée : rien n’est écrit');

    // Écriture équilibrée
    const a1 = await man(ok2());
    assert(a1.status < 300 && a1.body.type === 'man' && a1.body.source === 'saisie' && a1.body.label === 'Ajustement' && a1.body.total === 5000 && a1.body.lines.length === 2 && !a1.body.cancelled, 'écriture manuelle acceptée');
    assert(a1.body.lines[0].name === 'Loyer' && a1.body.lines[1].name === 'Banque', 'lignes avec nom de compte');
    const jr = await get('/api/compta/journal' + q());
    assert(jr.entries.some((e) => e.id === a1.body.id && e.type === 'man'), 'apparaît au journal');
    const rs = await get('/api/compta/results' + q()), sm = await get('/api/compta/summary' + q());
    assert(rs.opex.some((l) => l.account === '6100' && l.amount === 15000) && rs.charges === 15000 && rs.result === -15000 && sm.expenses === 15000, 'Résultats et résumé : charges 6100 = 100 $ + 50 $');
    // Taxes : TPS récupérable (1300) et TVQ à remettre (2210) passées à la main, 4000 / 6400 comme tout mouvement
    const a2 = await man({ date: T0, label: 'Taxes et vente', lines: [{ account: '1300', debit: 700, credit: 0 }, { account: '1010', debit: 10000, credit: 0 }, { account: '4000', debit: 0, credit: 9500 }, { account: '2210', debit: 0, credit: 1200 }] });
    assert(a2.status < 300, 'écriture à 4 lignes (taxes, ventes)');
    const tx = await get('/api/compta/tax-report' + q()), sm2 = await get('/api/compta/summary' + q());
    assert(tx.tps.recoverable === 700 && tx.tvq.collected === 1200 && tx.total.net === 500 && sm2.sales === 9500 && sm2.taxesDue === 500, 'taxes (T01) et ventes comptent l’écriture manuelle une seule fois');
    const bu = await get('/api/compta/budget?activityId=' + A + '&month=' + M);
    assert(bu.categories.find((k) => k.account === '6100').actual === 15000, 'budget : réel 6100 inclut l’écriture manuelle');
    // 1100 / 2100 : permis, sans lien avec une facture ou un achat
    const a3 = await man({ date: T0, label: 'Reclassement', lines: [{ account: '1100', debit: 300, credit: 0 }, { account: '2100', debit: 0, credit: 300 }] });
    assert(a3.status < 300 && (await get('/api/compta/achats?activityId=' + A)).length === 0 && a3.body.linkId == null, '1100 / 2100 permis, aucun lien avec factures ni achats');

    // Refus : validation stricte
    const L = (lines) => ({ date: T0, label: 'Test', lines });
    const d = (account, debit) => ({ account, debit, credit: 0 }), cr = (account, credit) => ({ account, debit: 0, credit });
    const cases = [
      ['une seule ligne', L([d('6100', 100)])],
      ['aucune ligne', L([])],
      ['lignes absentes', { date: T0, label: 'Test' }],
      ['débit ET crédit sur une ligne', L([{ account: '6100', debit: 100, credit: 100 }, cr('1010', 0)])],
      ['montant nul', L([d('6100', 0), cr('1010', 0)])],
      ['montant négatif', L([d('6100', -100), cr('1010', -100)])],
      ['montant décimal', L([d('6100', 10.5), cr('1010', 10.5)])],
      ['montant texte', L([d('6100', '100'), cr('1010', '100')])],
      ['montant trop grand', L([d('6100', 1000000001), cr('1010', 1000000001)])],
      ['compte inconnu', L([d('9999', 100), cr('1010', 100)])],
      ['compte non texte', L([d(1010, 100), cr('1010', 100)])],
      ['déséquilibrée', L([d('6100', 100), cr('1010', 90)])],
      ['21 lignes', L(Array.from({ length: 10 }, () => d('6100', 1)).concat(Array.from({ length: 11 }, () => cr('1010', 1)).slice(0, 10)).concat([cr('1010', 0)]))],
      ['champ inconnu', Object.assign(ok2(), { total: 5000 })],
      ['champ inconnu sur une ligne', L([{ account: '6100', debit: 100, credit: 0, id: 3 }, cr('1010', 100)])],
      ['date invalide', Object.assign(ok2(), { date: '2026-02-30' })],
      ['date absente', Object.assign(ok2(), { date: undefined })],
      ['libellé vide', Object.assign(ok2(), { label: '   ' })],
      ['libellé trop long', Object.assign(ok2(), { label: 'x'.repeat(81) })],
      ['libellé avec <', Object.assign(ok2(), { label: 'a<b' })],
      ['libellé avec contrôle', Object.assign(ok2(), { label: 'a\u0007b' })],
      ['libellé non texte', Object.assign(ok2(), { label: 5 })],
    ];
    const nJ = (await get('/api/compta/journal' + q())).entries.length;
    for (const [name, b] of cases) assert((await man(b)).status === 400, 'refusé (400) : ' + name);
    assert((await get('/api/compta/journal' + q())).entries.length === nJ, 'aucun refus n’a écrit au journal');
    assert((await man(L(Array.from({ length: 20 }, (_, i) => (i % 2 ? cr('1010', 1) : d('6100', 1)))))).status < 300, '20 lignes : accepté');

    // Compte masqué : refusé pour une nouvelle écriture ; compte personnalisé accepté
    assert((await c.post('/api/compta/accounts', { activityId: A, number: '6150', name: 'Bureau' })).status < 300, 'compte 6150 ajouté');
    const a4 = await man(L([d('6150', 200), cr('1010', 200)]));
    assert(a4.status < 300 && a4.body.lines[0].name === 'Bureau', 'compte personnalisé accepté');
    assert((await c.patch('/api/compta/accounts/6150', { activityId: A, hidden: true })).status < 300 && (await man(L([d('6150', 200), cr('1010', 200)]))).status === 400, 'compte masqué refusé');
    assert((await man(L([d('6200', 1), cr('1010', 1)]))).status < 300, 'compte par défaut non masqué accepté');
    assert((await c.patch('/api/compta/accounts/6200', { activityId: A, hidden: true })).status < 300 && (await man(L([d('6200', 1), cr('1010', 1)]))).status === 400, 'compte par défaut masqué refusé');

    // Mois verrouillé : création refusée ; annulation = mécanisme existant (écriture inverse datée d’aujourd’hui)
    const old = await man(ok2('2020-01-15'));
    assert(old.status < 300, 'écriture dans un mois passé encore ouvert');
    assert((await c.put('/api/compta/months/2020-01/lock', { activityId: A, locked: true })).status < 300, 'mois verrouillé');
    const lk = await man(ok2('2020-01-20'));
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille', 'mois verrouillé : écriture refusée (409)');
    const oc = await c.post('/api/compta/entries/' + old.body.id + '/cancel', { activityId: A });
    assert(oc.status < 300 && oc.body.cancelled && oc.body.rev.date === T0, 'annulation d’une écriture d’un mois verrouillé : inverse datée d’aujourd’hui, comme les autres saisies');
    assert((await get('/api/compta/journal?activityId=' + A + '&month=2020-01')).entries.length === 1, 'le mois verrouillé n’a reçu aucune écriture');

    // Annulation par écriture inverse, journal immuable
    const orig = (await get('/api/compta/journal' + q())).entries.find((e) => e.id === a1.body.id);
    const cx = await c.post('/api/compta/entries/' + a1.body.id + '/cancel', { activityId: A });
    assert(cx.status < 300 && cx.body.cancelled && cx.body.rev && cx.body.rev.entryId, 'annulation acceptée');
    const j2 = await get('/api/compta/journal' + q()), o2 = j2.entries.find((e) => e.id === a1.body.id), inv = j2.entries.find((e) => e.id === cx.body.rev.entryId);
    assert(JSON.stringify(o2.lines) === JSON.stringify(orig.lines) && o2.label === orig.label && o2.date === orig.date && o2.total === orig.total, 'écriture d’origine inchangée (lignes, libellé, date, total)');
    assert(inv && inv.source === 'annulation' && inv.linkId === a1.body.id && inv.lines.length === 2 && inv.lines[0].credit === 5000 && inv.lines[1].debit === 5000 && inv.label === 'Annulation — Ajustement', 'écriture inverse liée, débits et crédits échangés');
    const rs2 = await get('/api/compta/results' + q());
    assert(rs2.opex.find((l) => l.account === '6100').amount === 5010, 'Résultats : les deux annulations (dont l’inverse du mois verrouillé, datée d’aujourd’hui) sont déduites');
    assert((await c.post('/api/compta/entries/' + a1.body.id + '/cancel', { activityId: A })).status === 409 && (await c.post('/api/compta/entries/' + inv.id + '/cancel', { activityId: A })).status === 409, 'double annulation et annulation de l’inverse refusées');

    // Exports : l'écriture y figure
    const jc = (await c.get('/api/compta/export/page' + q() + '&pages=journal&format=csv')).text;
    assert(jc.includes('Taxes et vente') && jc.includes('Reclassement') && jc.includes('Annulation — Ajustement'), 'export CSV du journal contient les écritures manuelles');
    const sc = (await c.get('/api/compta/export/page' + q() + '&pages=saisies,journal&format=csv')).text, sp = (await c.get('/api/compta/export/page' + q() + '&pages=journal,resultats&format=pdf')).text;
    assert(sc.includes('Écriture manuelle;Taxes et vente') && sp.includes('Taxes et vente'), 'exports multi-pages (CSV saisies + journal, PDF) contiennent l’écriture');
    assert((await c.get('/api/compta/export' + q() + '&format=journal')).text.includes('Reclassement'), 'export du journal existant');

    // Isolation, 403, sessions
    assert((await man(ok2(), o.c, B)).status < 300, 'l’autre compte a sa propre écriture');
    assert((await c.post('/api/compta/entries/' + (await get('/api/compta/journal' + q())).entries.find((e) => e.type === 'man' && !e.cancelled).id + '/cancel', { activityId: B })).status === 403, 'activité d’un autre compte : 403');
    const ob = (await o.c.get('/api/compta/journal' + q(B))).body;
    assert(ob.entries.length === 1 && (await o.c.post('/api/compta/entries/' + a2.body.id + '/cancel', { activityId: B })).status === 404, 'l’autre compte ne voit ni n’annule mes écritures');
    assert((await man(ok2(), c, B)).status === 403, 'activité d’un autre compte : 403 (création)');
    await n.c.put('/api/activities/' + n.activityId, { userId: n.id, comptaOn: false });
    const off = await man(ok2(), n.c, n.activityId);
    assert(off.status === 403 && off.body.code === 'compta_off', 'comptabilité éteinte : 403 compta_off');
    assert((await client(s.base).post('/api/compta/manual-entries', Object.assign({ activityId: A }, ok2()))).status === 401, 'sans session : 401');
    assert((await c.post('/api/compta/manual-entries', ok2())).status === 400, 'sans activité : 400');

    // Export du profil
    await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const pe = (await c.get('/api/profile/export')).body;
    assert(pe && pe.compta && pe.compta.entries.some((e) => e.type === 'man' && e.label === 'Taxes et vente') && pe.compta.lines.length > 0 && !pe.compta.entries.some((e) => e.activityId === B), 'export du profil : écritures manuelles incluses (pas celles des autres)');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
