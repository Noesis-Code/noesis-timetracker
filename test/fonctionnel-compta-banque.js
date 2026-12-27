// Test fonctionnel HTTP : Comptabilité, rapprochement bancaire par CSV (T06) : import idempotent (empreintes), formats variés, lignes invalides listées, limites, candidats (±3 jours, même montant,
// jamais une écriture déjà rapprochée), match / ignore / restore / unmatch, création de la saisie manquante (charge payée, écriture manuelle), mois verrouillé, écart avec le compte 1010,
// isolation, 403, export du profil, suppression d'activité, CSV brut jamais conservé, journal existant inchangé.
// Usage : node test/fonctionnel-compta-banque.js
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'bk1'), o = await newUser(s.base, 'bk2'), n = await newUser(s.base, 'bk3');
    const c = u.c, A = u.activityId, B = o.activityId;
    const A2 = (await c.post('/api/activities', { name: 'Seconde' })).body.id;
    await n.c.put('/api/activities/' + n.activityId, { userId: n.id, comptaOn: false });
    const T0 = require('../server/lib/compta').today(), D = (k) => { const d = new Date(T0 + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10); };
    const fr = (iso) => iso.slice(8) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
    const imp = (csv, who, aid) => (who || c).post('/api/compta/bank/import', { activityId: aid || A, csv });
    const lines = async (status, who, aid) => (await (who || c).get('/api/compta/bank/lines?activityId=' + (aid || A) + '&status=' + (status || 'nouvelle'))).body;
    const summ = async (aid) => (await c.get('/api/compta/bank/summary?activityId=' + (aid || A))).body;
    const act = (id, name, b, who, aid) => (who || c).post('/api/compta/bank/lines/' + id + '/' + name, Object.assign({ activityId: aid || A }, b || {}));
    const jr = async () => (await c.get('/api/compta/journal?activityId=' + A + '&from=2020-01-01&to=' + T0)).body.entries;

    // Journal de départ : une charge payée (D 6100 / C 2100, puis D 2100 / C 1010), une manuelle entrée en banque
    const chg = await c.post('/api/compta/entries', { activityId: A, type: 'chg', date: D(10), supplier: 'Hydro', category: '6200', amount: 10000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: true });
    assert(chg.status < 300 && chg.body.paid, 'charge payée au journal (D 2100 / C 1010 = −100,00 $)');
    const man = await c.post('/api/compta/manual-entries', { activityId: A, date: D(9), label: 'Dépôt client', lines: [{ account: '1010', debit: 25000, credit: 0 }, { account: '4000', debit: 0, credit: 25000 }] });
    assert(man.status < 300, 'entrée manuelle au journal (+250,00 $)');
    const journalBefore = JSON.stringify(await jr());

    // Import simple (virgule, AAAA-MM-JJ, montants à la virgule décimale entre guillemets)
    const csv1 = ['Date,Description,Montant,Référence', D(10) + ',HYDRO QUEBEC,"-100,00",SECRETREF123', D(9) + ',DEPOT,250.00,SECRETREF456', D(5) + ',CAFE CENTRAL,-12.34,X', D(5) + ',CAFE CENTRAL,-12.34,X'].join('\n');
    const r1 = await imp(csv1);
    assert(r1.status === 200 && r1.body.added === 4 && r1.body.duplicates === 0 && r1.body.invalid.length === 0, 'import simple : 4 lignes ajoutées (deux lignes identiques le même jour = 2 lignes)');
    const r2 = await imp(csv1);
    assert(r2.body.added === 0 && r2.body.duplicates === 4, 'second import du même fichier : 0 ajouté, 4 déjà présentes');
    assert((await lines()).length === 4, 'toujours 4 lignes distinctes');
    const r3 = await imp(csv1 + '\n' + D(5) + ',CAFE CENTRAL,-12.34,X');
    assert(r3.body.added === 1 && r3.body.duplicates === 4, 'un fichier qui chevauche : seule la 3e occurrence identique est nouvelle');
    // ... on l'ignore pour garder un jeu cohérent plus bas
    const all0 = await lines();
    const third = all0.filter((l) => l.label === 'CAFE CENTRAL')[2];
    assert((await act(third.id, 'ignore')).status === 200, 'ligne en trop ignorée');

    // Formats variés
    const fmt = await imp('\uFEFFDate;Libellé;Débit;Crédit\r\n' + fr(D(20)) + ';"Épicerie ""Chez Paul""";1 234,56;\r\n' + fr(D(19)) + ';Remboursement;;(50,00)\r\n' + fr(D(18)) + ';Frais;12,5;\r\n');
    assert(fmt.status === 200 && fmt.body.added === 3, 'point-virgule, BOM, JJ/MM/AAAA, débit/crédit, « 1 234,56 », guillemets, CRLF');
    const ln = await lines();
    const ep = ln.find((l) => l.label === 'Épicerie "Chez Paul"'), rb = ln.find((l) => l.label === 'Remboursement'), fr1 = ln.find((l) => l.label === 'Frais');
    assert(ep && ep.amount === -123456 && ep.date === D(20), 'débit 1 234,56 → −123 456 cents, date JJ/MM/AAAA lue');
    assert(rb && rb.amount === 5000, 'crédit entre parenthèses → +50,00 $ (colonne Crédit)');
    assert(fr1 && fr1.amount === -1250, 'débit 12,5 → −12,50 $');
    const tab = await imp('Date\tDescription\tAmount\n' + D(30) + '\tTab ligne\t(1,234.56)\n' + D(31) + '\tSigne final\t7.00-\n' + D(32) + '\tMoins unicode\t\u22122,10\n');
    assert(tab.body.added === 3, 'tabulation, parenthèses, signe final, signe − Unicode');
    const ln2 = await lines();
    assert(ln2.find((l) => l.label === 'Tab ligne').amount === -123456 && ln2.find((l) => l.label === 'Signe final').amount === -700 && ln2.find((l) => l.label === 'Moins unicode').amount === -210, 'montants (1,234.56) = −1 234,56 ; 7.00- = −7 ; −2,10');

    // Lignes invalides listées avec numéro et raison
    const inv = await imp('Date,Libellé,Montant\n2026-02-30,Mauvaise date,10,00\n' + D(2) + ',Bon,5.00\n03/04/26,Date courte,1.00\n' + D(2) + ',,3.00\n' + D(2) + ',Abc,abc\n\n' + D(2) + ',Ambigu,"1,234"\n' + D(2) + ',Nul,0.00\n' + D(2) + ',Court\n');
    const rs = inv.body.invalid.reduce((m, x) => { m[x.line] = x.reason; return m; }, {});
    assert(inv.status === 200 && inv.body.added === 1 && inv.body.invalid.length === 7 && inv.body.invalidCount === 7, 'import partiel : 1 ajoutée, 7 invalides listées');
    assert(rs[2] && rs[4] && rs[5] && rs[6] && /ambigu/.test(rs[8]) && /nul/.test(rs[9]) && /manquantes/.test(rs[10]) && !rs[3] && !rs[7], 'numéros de ligne exacts (ligne vide ignorée) avec la raison');
    assert((await imp('Date,Libellé,Montant\n' + D(2) + ',MM/JJ,"1,5"\n' + '12/31/2026,Américain,1.00\n')).body.invalid.some((x) => x.line === 3), 'JJ/MM impossible (mois 31) refusé : formats ambigus non pris en charge');

    // Fichier refusé en entier
    assert((await imp('Bonjour')).status === 400, 'séparateur non reconnu : 400');
    assert((await imp('Foo,Bar,Baz\n1,2,3')).status === 400, 'en-tête non reconnu : 400');
    assert((await imp('Date,Libellé,Montant\n')).status === 400, 'aucune ligne : 400');
    assert((await imp('')).status === 400 && (await c.post('/api/compta/bank/import', { activityId: A })).status === 400 && (await c.post('/api/compta/bank/import', { activityId: A, csv: 5 })).status === 400, 'fichier vide ou absent : 400');
    assert((await c.post('/api/compta/bank/import', { activityId: A, csv: 'x', autre: 1 })).status === 400, 'champ inconnu : 400');
    const big = 'Date,Libellé,Montant\n' + Array.from({ length: 5001 }, (_, i) => D(1) + ',L' + i + ',1.00').join('\n');
    assert((await imp(big)).status === 413, 'plus de 5000 lignes : refusé (413)');
    assert((await imp('Date,Libellé,Montant\n' + D(1) + ',' + 'x'.repeat(1048576) + ',1.00')).status === 413, 'plus de 1 Mo : refusé (413)');
    const exactly = 'Date,Libellé,Montant\n' + Array.from({ length: 5000 }, (_, i) => D(1) + ',E' + i + ',1.00').join('\n');
    assert((await imp(exactly, undefined, A2)).body.added === 5000, '5000 lignes exactement : accepté (autre activité)');

    // Propositions : ±3 jours, même montant, jamais une écriture déjà rapprochée
    let L = await lines();
    const hy = L.find((l) => l.label === 'HYDRO QUEBEC'), dep = L.find((l) => l.label === 'DEPOT'), cafe = L.filter((l) => l.label === 'CAFE CENTRAL' && l.status === 'nouvelle');
    const hyEntry = hy.candidates[0];
    assert(hy.candidates.length === 1 && hyEntry.amount === -10000 && hyEntry.gap === 0 && hyEntry.label.startsWith('Paiement'), 'Hydro : un candidat, le paiement de la charge (−100,00 $, écart 0 jour)');
    assert(dep.candidates.length === 1 && dep.candidates[0].id === man.body.id, 'Dépôt : candidat = l’écriture manuelle (+250,00 $)');
    assert(cafe.length === 2 && cafe.every((l) => l.candidates.length === 0) && L.every((l) => !l.candidates.some((k) => k.amount !== l.amount)), 'aucun candidat sans mouvement du même montant ; jamais un montant différent');
    // ±3 jours : une saisie à D(5)+3 propose, à +4 non
    const pM = await c.post('/api/compta/manual-entries', { activityId: A, date: D(2), label: 'Café payé en liquide', lines: [{ account: '6400', debit: 1234, credit: 0 }, { account: '1010', debit: 0, credit: 1234 }] });
    const pM4 = await c.post('/api/compta/manual-entries', { activityId: A, date: D(1), label: 'Trop loin', lines: [{ account: '6400', debit: 1234, credit: 0 }, { account: '1010', debit: 0, credit: 1234 }] });
    L = await lines(); const cafe2 = L.filter((l) => l.label === 'CAFE CENTRAL');
    assert(cafe2.length === 2 && cafe2.every((l) => l.candidates.length === 1 && l.candidates[0].id === pM.body.id && l.candidates[0].gap === 3), 'écart de 3 jours : proposé ; 4 jours : jamais (' + (pM4.body.id) + ')');
    assert(cafe2.every((l) => !l.candidates.some((k) => k.id === pM4.body.id)), 'écriture à 4 jours non proposée');

    // match : refus puis succès
    const m0 = await act(hy.id, 'match', { entryId: man.body.id });
    assert(m0.status === 400, 'match refusé : montant différent');
    assert((await act(hy.id, 'match', { entryId: 999999 })).status === 404 && (await act(hy.id, 'match', { entryId: '5' })).status === 400 && (await act(hy.id, 'match', { entryId: hyEntry.id, x: 1 })).status === 400, 'match : écriture inconnue 404, id invalide / champ inconnu 400');
    const other = await o.c.post('/api/compta/manual-entries', { activityId: B, date: D(10), label: 'Autre compte', lines: [{ account: '6100', debit: 10000, credit: 0 }, { account: '1010', debit: 0, credit: 10000 }] });
    assert((await act(hy.id, 'match', { entryId: other.body.id })).status === 404, 'match refusé : écriture d’un autre compte (404)');
    const sameUserOtherAct = await c.post('/api/compta/manual-entries', { activityId: A2, date: D(10), label: 'Autre activité', lines: [{ account: '6100', debit: 10000, credit: 0 }, { account: '1010', debit: 0, credit: 10000 }] });
    assert((await act(hy.id, 'match', { entryId: sameUserOtherAct.body.id })).status === 404, 'match refusé : écriture d’une autre activité (404)');
    const mOk = await act(hy.id, 'match', { entryId: hyEntry.id });
    assert(mOk.status === 200 && mOk.body.status === 'rapprochee' && mOk.body.entryId === hyEntry.id, 'match accepté : ligne rapprochée');
    assert(JSON.stringify((await jr()).filter((e) => e.id <= man.body.id)) === journalBefore, 'journal existant inchangé par le rapprochement');
    assert((await act(hy.id, 'match', { entryId: hyEntry.id })).status === 409, 'ligne déjà traitée : 409');
    // écriture déjà liée : une 2e ligne identique ne peut pas la reprendre
    const dup = await imp('Date,Libellé,Montant\n' + D(10) + ',AUTRE HYDRO,-100.00\n');
    const hy2 = (await lines()).find((l) => l.label === 'AUTRE HYDRO');
    assert(dup.body.added === 1 && hy2.candidates.length === 0, 'écriture déjà rapprochée jamais reproposée');
    assert((await act(hy2.id, 'match', { entryId: hyEntry.id })).status === 409, 'match refusé : écriture déjà liée (409)');
    // unmatch : l'écriture n'est pas touchée, redevient proposée
    assert((await act(hy.id, 'unmatch')).body.status === 'nouvelle' && (await act(hy.id, 'unmatch')).status === 409, 'unmatch : ligne de nouveau à traiter (2e fois : 409)');
    assert((await lines()).find((l) => l.id === hy.id).candidates.length === 1, 'après unmatch, l’écriture est de nouveau proposée');
    assert((await act(hy.id, 'match', { entryId: hyEntry.id })).status === 200, 're-match');
    assert((await lines('rapprochee')).length === 1 && (await lines('rapprochee'))[0].entry.label.startsWith('Paiement'), 'liste des rapprochées : écriture liée affichée');
    // ignore / restore
    assert((await act(hy.id, 'ignore')).status === 409, 'ignorer une ligne rapprochée : 409');
    assert((await act(hy2.id, 'ignore')).body.status === 'ignoree' && (await act(hy2.id, 'ignore')).status === 409 && (await lines('ignoree')).some((l) => l.id === hy2.id), 'ignore : ligne ignorée, listée');
    assert((await act(hy2.id, 'restore')).body.status === 'nouvelle' && (await act(hy2.id, 'restore')).status === 409, 'restore : ligne de nouveau à traiter');
    assert((await c.get('/api/compta/bank/lines?activityId=' + A + '&status=x')).status === 400, 'statut inconnu : 400');

    // create-entry : sortie → charge payée (taxes), exact au cent
    const cafeLine = cafe2[0];
    const bad1 = [
      [{ type: 'chg', category: '6200', taxMode: 'detaxe', supplier: 'x'.repeat(81) }, 'fournisseur trop long'],
      [{ type: 'chg', category: '9999', taxMode: 'detaxe' }, 'catégorie invalide'],
      [{ type: 'chg', category: '6200', taxMode: 'zzz' }, 'taxes invalides'],
      [{ type: 'ach', category: '6200', taxMode: 'detaxe' }, 'catégorie d’une autre sorte'],
      [{ type: 'xxx' }, 'type invalide'],
      [{ type: 'chg', category: '6200', taxMode: 'detaxe', amount: 1 }, 'champ inconnu (montant imposé par la ligne)'],
      [{ type: 'man', account: '1010' }, 'compte Banque refusé'],
      [{ type: 'man', account: '9999' }, 'compte inconnu'],
      [{ type: 'man' }, 'compte absent'],
    ];
    for (const [b, why] of bad1) assert((await act(cafeLine.id, 'create-entry', b)).status === 400, 'create-entry refusé : ' + why);
    const dep2 = (await lines()).find((l) => l.label === 'DEPOT');
    assert((await act(dep2.id, 'create-entry', { type: 'chg', category: '6200', taxMode: 'detaxe' })).status === 400, 'une entrée ne se saisit pas comme une charge');
    // Montant avec taxes : 1 149,75 $ = 1000,00 + TPS 50,00 + TVQ 99,75
    const tx1 = await imp('Date,Libellé,Montant\n' + D(4) + ',Papeterie ABC,-1149.75\n' + D(4) + ',Écart impossible,-0.10\n');
    const lt = (await lines()).find((l) => l.label === 'Papeterie ABC'), li = (await lines()).find((l) => l.label === 'Écart impossible');
    const ce = await act(lt.id, 'create-entry', { type: 'chg', category: '6100', taxMode: 'tpstvq', supplier: 'Papeterie ABC inc.' });
    assert(ce.status === 200 && ce.body.line.status === 'rapprochee' && ce.body.entry.paid === true && ce.body.entry.date === D(4) && ce.body.entry.supplier === 'Papeterie ABC inc.', 'charge créée, payée le jour du relevé, ligne rapprochée');
    const e1 = ce.body.entry, ln1 = (a) => e1.lines.find((l) => l.account === a) || { debit: 0, credit: 0 };
    assert(e1.total === 114975 && ln1('6100').debit === 100000 && ln1('1300').debit === 5000 && ln1('1310').debit === 9975, 'charge équilibrée : 1 000,00 + TPS + TVQ = montant exact de la ligne');
    const pj = (await jr()).find((e) => e.type === 'pay' && e.linkId === e1.id);
    assert(pj && pj.lines.find((l) => l.account === '1010').credit === 114975 && pj.lines.find((l) => l.account === '2100').debit === 114975, 'paiement D 2100 / C 1010 du même montant, lié à la ligne');
    assert((await lines('rapprochee')).some((l) => l.id === lt.id && l.entryId === pj.id), 'la ligne pointe l’écriture de paiement (1010)');
    assert((await act(li.id, 'create-entry', { type: 'chg', category: '6100', taxMode: 'tps' })).status === 400, 'montant sans solution avant taxes : refusé, rien créé');
    assert((await act(cafeLine.id, 'create-entry', { type: 'chg', category: '6200', taxMode: 'detaxe' })).status === 200, 'sortie détaxée : fournisseur par défaut = libellé du relevé');
    assert((await act(cafeLine.id, 'create-entry', { type: 'chg', category: '6200', taxMode: 'detaxe' })).status === 409, 'ligne déjà traitée : 409, rien créé de plus');
    // entrée → écriture manuelle D 1010 / C compte choisi
    const cm = await act(dep2.id, 'create-entry', { type: 'man', account: '4000', label: 'Vente comptoir' });
    assert(cm.status === 200 && cm.body.entry.type === 'man' && cm.body.entry.total === 25000 && cm.body.entry.label === 'Vente comptoir' && cm.body.entry.lines.find((l) => l.account === '1010').debit === 25000 && cm.body.entry.lines.find((l) => l.account === '4000').credit === 25000, 'entrée : écriture manuelle D 1010 / C 4000, montant exact');
    // sortie en écriture manuelle
    const so = await imp('Date,Libellé,Montant\n' + D(3) + ',Remboursement prêt,-80.00\n');
    const sl = (await lines()).find((l) => l.label === 'Remboursement prêt');
    const sm = await act(sl.id, 'create-entry', { type: 'man', account: '2100' });
    assert(so.body.added === 1 && sm.status === 200 && sm.body.entry.lines.find((l) => l.account === '2100').debit === 8000 && sm.body.entry.lines.find((l) => l.account === '1010').credit === 8000 && sm.body.entry.label === 'Remboursement prêt', 'sortie manuelle : D compte / C 1010, libellé par défaut = relevé');

    // Mois verrouillé : la création est refusée, rien n'est écrit, la ligne reste à traiter
    const lockM = '2020-03';
    await imp('Date,Libellé,Montant\n2020-03-15,Vieille dépense,-10.00\n2020-03-16,Vieux dépôt,10.00\n');
    const vl = (await lines()).find((l) => l.label === 'Vieille dépense'), vd = (await lines()).find((l) => l.label === 'Vieux dépôt');
    assert((await c.put('/api/compta/months/' + lockM + '/lock', { activityId: A, locked: true })).status < 300, 'mois verrouillé');
    const nbJ = (await jr()).length;
    const lk1 = await act(vl.id, 'create-entry', { type: 'chg', category: '6100', taxMode: 'detaxe' }), lk2 = await act(vd.id, 'create-entry', { type: 'man', account: '4000' });
    assert(lk1.status === 409 && lk1.body.code === 'mois_verrouille' && lk2.status === 409 && lk2.body.code === 'mois_verrouille', 'création dans un mois verrouillé : refusée (409)');
    assert((await lines()).some((l) => l.id === vl.id) && (await c.get('/api/compta/journal?activityId=' + A + '&from=2020-01-01&to=' + T0)).body.entries.length >= nbJ, 'ligne encore à traiter, aucune écriture ajoutée');

    // Écart : calcul indépendant sur un jeu cohérent (activité C)
    const C3 = (await c.post('/api/activities', { name: 'Cohérente' })).body.id;
    await c.post('/api/compta/manual-entries', { activityId: C3, date: D(8), label: 'Dépôt initial', lines: [{ account: '1010', debit: 50000, credit: 0 }, { account: '3000', debit: 0, credit: 50000 }] });
    await c.post('/api/compta/entries', { activityId: C3, type: 'chg', date: D(6), supplier: 'Loyer', category: '6100', amount: 20000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: true });
    const e0 = await summ(C3);
    assert(e0.gap === null && e0.ledger === 30000 && e0.statement === 0 && e0.nouvelle === 0, 'sans relevé : pas d’écart (null), solde 1010 = 300,00 $');
    await imp('Date,Libellé,Montant\n' + D(8) + ',DEPOT,500.00\n' + D(6) + ',LOYER,-200.00\n', undefined, C3);
    const e1s = await summ(C3);
    assert(e1s.gap === 0 && e1s.ledger === 30000 && e1s.statement === 30000 && e1s.nouvelle === 2 && e1s.unmatchedTotal === 30000 && e1s.lastDate === D(6) && e1s.firstDate === D(8) && e1s.balance1010 === 30000, 'jeu cohérent : écart 0 (même avant rapprochement : l’écart compare les montants)');
    const LC = await lines('nouvelle', undefined, C3);
    for (const l of LC) { assert((await act(l.id, 'match', { entryId: l.candidates[0].id }, undefined, C3)).status === 200, 'rapprochement de ' + l.label); }
    const e2s = await summ(C3);
    assert(e2s.gap === 0 && e2s.nouvelle === 0 && e2s.rapprochee === 2 && e2s.unmatchedTotal === 0, 'rapprochement complet : écart 0, plus de ligne à traiter');
    await imp('Date,Libellé,Montant\n' + D(5) + ',FRAIS BANCAIRES,-4.50\n', undefined, C3);
    const e3s = await summ(C3);
    assert(e3s.gap === 450 && e3s.ledger === 30000 && e3s.statement === 29550 && e3s.unmatchedTotal === -450, 'ligne du relevé absente du journal : écart = 4,50 $ (30 000 − 29 550), non rapprochée = −4,50 $');
    const fb = (await lines('nouvelle', undefined, C3))[0];
    await act(fb.id, 'create-entry', { type: 'chg', category: '6300', taxMode: 'detaxe' }, undefined, C3);
    const e4s = await summ(C3);
    assert(e4s.gap === 0 && e4s.ledger === 29550 && e4s.statement === 29550, 'saisie manquante créée : écart revient à 0 (journal 295,50 $)');
    const ign = await imp('Date,Libellé,Montant\n' + D(5) + ',A IGNORER,-1.00\n', undefined, C3);
    const ig = (await lines('nouvelle', undefined, C3))[0];
    await act(ig.id, 'ignore', {}, undefined, C3);
    const e5s = await summ(C3);
    assert(ign.body.added === 1 && e5s.ignoree === 1 && e5s.gap === 100 && e5s.statement === 29450, 'une ligne ignorée compte dans le relevé : l’écart reste visible (1,00 $)');

    // Isolation et 403
    assert((await lines('nouvelle', o.c, B)).length === 0 && (await o.c.get('/api/compta/bank/summary?activityId=' + B)).body.gap === null, 'autre compte : aucune ligne');
    assert((await act(hy2.id, 'ignore', {}, o.c, B)).status === 404 && (await act(hy2.id, 'match', { entryId: other.body.id }, o.c, B)).status === 404 && (await act(hy2.id, 'create-entry', { type: 'man', account: '4000' }, o.c, B)).status === 404, 'ligne d’un autre compte : 404 (ignore, match, create-entry)');
    assert((await act(hy2.id, 'ignore', {}, c, A2)).status === 404, 'ligne d’une autre activité du même compte : 404');
    assert((await lines('nouvelle', c, A2)).every((l) => /^E\d+$/.test(l.label)), 'les lignes d’une activité ne se voient pas dans l’autre');
    assert((await c.get('/api/compta/bank/lines?activityId=' + B)).status === 403, 'activité d’un autre compte : 403');
    assert((await imp('Date,Libellé,Montant\n' + D(1) + ',X,1.00\n', n.c, n.activityId)).status === 403 && (await n.c.get('/api/compta/bank/summary?activityId=' + n.activityId)).status === 403, 'Comptabilité éteinte : 403 (import, écart)');
    assert((await client(s.base).get('/api/compta/bank/lines?activityId=' + A)).status === 401, 'sans session : 401');
    assert((await c.get('/api/compta/bank/lines')).status === 400 && (await c.post('/api/compta/bank/lines/abc/ignore', { activityId: A })).status === 400, 'sans activité / identifiant invalide : 400');

    // Sorties existantes : journal d'origine inchangé, aucune écriture modifiée (revDate, lignes)
    const jNow = await jr();
    assert(JSON.stringify(jNow.filter((e) => e.id <= man.body.id)) === journalBefore, 'écritures du journal antérieures inchangées octet pour octet');
    assert(jNow.every((e) => !e.cancelled), 'aucune annulation produite par le rapprochement');

    // Export du profil, CSV brut jamais conservé
    await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const pe = (await c.get('/api/profile/export')).body;
    assert(pe && pe.compta && Array.isArray(pe.compta.bankLines) && pe.compta.bankLines.some((l) => l.label === 'HYDRO QUEBEC' && l.status === 'rapprochee' && l.amount === -10000) && !pe.compta.bankLines.some((l) => l.activityId === B), 'export du profil : lignes de relevé incluses (pas celles des autres)');
    assert(!JSON.stringify(pe).includes('SECRETREF123'), 'export du profil : aucun contenu brut du CSV');
    const dbf = path.join(s.dir, 'noesis.db'), raw = [dbf, dbf + '-wal'].filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f).toString('latin1')).join('');
    assert(!raw.includes('SECRETREF123') && !raw.includes('SECRETREF456') && raw.includes('HYDRO QUEBEC'), 'base de données : seules les lignes normalisées sont conservées (colonne « Référence » du CSV absente)');

    // Suppression d'une activité : les lignes disparaissent (cascade)
    const count = (aid) => { const d = new DatabaseSync(dbf, { readOnly: true }); try { return d.prepare('SELECT COUNT(*) AS n FROM compta_bank_lines WHERE activityId = ?').get(aid).n; } finally { d.close(); } };
    assert(count(A2) === 5000, 'lignes de l’activité en base avant suppression');
    const del = await c.del('/api/activities/' + A2, {});
    assert(del.status < 300 && count(A2) === 0 && count(A) > 0, 'suppression de l’activité : ses lignes de relevé sont effacées, celles des autres restent');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
