// Test fonctionnel HTTP : module Comptabilité (lot 1), activé PAR ACTIVITÉ : équilibre, taxes, paiement, annulation par écriture inverse,
// mois verrouillé, isolation entre activités et entre comptes, entrées invalides. Usage : node test/fonctionnel-compta.js (serveur réel, données temporaires).
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'cpt1');
    const o = await newUser(s.base, 'cpt2');
    const c = u.c, A = u.activityId, A2 = (await c.post('/api/activities', { name: 'Seconde' })).body.id, B = o.activityId;
    const q = (a, m) => `?activityId=${a}&month=${m}`;
    const body = (a, b) => Object.assign({ activityId: a }, b);
    const L = (e, a) => e.lines.find((l) => l.account === a) || { debit: 0, credit: 0 };

    // Interrupteur par activité : allumé par défaut (19 déc. 2026), éteint à la main ici, personnel, sans effet sur les autres activités
    assert((await c.get('/api/activities')).body.every((a) => a.comptaOn === true), 'Comptabilité allumée par défaut sur chaque activité');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: false }); await c.put('/api/activities/' + A2, { userId: u.id, comptaOn: false });
    const off = await c.get('/api/compta/summary' + q(A, '2026-01'));
    assert(off.status === 403 && off.body.code === 'compta_off', 'activité éteinte : 403 compta_off');
    assert((await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true })).body.comptaOn === true, 'PUT comptaOn : activité allumée');
    assert((await c.get('/api/activities')).body.find((a) => a.id === A2).comptaOn === false, 'une autre activité reste éteinte');
    assert((await c.get('/api/compta/summary' + q(A2, '2026-01'))).status === 403, 'autre activité éteinte : 403');
    assert((await c.get('/api/compta/summary' + q(B, '2026-01'))).status === 403, "activité d'un autre compte : 403");
    assert((await o.c.put('/api/activities/' + A, { userId: o.id, comptaOn: true })).status >= 400, "allumer l'activité d'un autre compte refusé");
    assert((await client(s.base).get('/api/compta/summary' + q(A, '2026-01'))).status === 401, 'sans session : 401');
    assert((await c.get('/api/compta/summary?month=2026-01')).status === 400 && (await c.get('/api/compta/summary' + q('x', '2026-01'))).status === 400, 'activityId absent ou invalide : 400');

    // Taxes (TPS 5 %, TVQ 9,975 %, arrondi au cent) et équilibre
    const a1 = await c.post('/api/compta/entries', body(A, { type: 'ach', date: '2026-01-10', supplier: 'Boulangerie Test', category: '1200', amount: 10000, taxMode: 'tpstvq', tpsNo: '123456789 RT0001', tvqNo: '1234567890 TQ0001', paid: false }));
    assert(a1.status === 200 && L(a1.body, '1200').debit === 10000 && L(a1.body, '1300').debit === 500 && L(a1.body, '1310').debit === 998 && L(a1.body, '2100').credit === 11498, 'achat TPS + TVQ : 100 $ -> 5,00 + 9,98 = 114,98 $');
    assert(a1.body.lines.reduce((x, l) => x + l.debit, 0) === a1.body.lines.reduce((x, l) => x + l.credit, 0), 'débits = crédits');
    assert(a1.body.paid === false && a1.body.taxNoMissing === false, 'achat à payer, n° de taxes présents');
    const a2 = await c.post('/api/compta/entries', body(A, { type: 'chg', date: '2026-01-11', supplier: 'Proprio', category: '6100', amount: 123456, taxMode: 'tps', tpsNo: '', paid: true }));
    assert(a2.status === 200 && L(a2.body, '1300').debit === 6173 && L(a2.body, '1310').debit === 0 && a2.body.paid === true && a2.body.taxNoMissing === true, 'charge TPS seule, déjà payée, n° de taxe absent signalé');
    const a3 = await c.post('/api/compta/entries', body(A, { type: 'ach', date: '2026-01-11', supplier: 'Primeur', category: '6400', amount: 5000, taxMode: 'detaxe', paid: false }));
    assert(a3.status === 200 && a3.body.total === 5000 && !L(a3.body, '1300').debit, 'détaxé : aucune taxe');
    assert((await c.post('/api/compta/entries', body(A, { type: 'ach', date: '2026-01-11', supplier: 'X', category: '1200', amount: 1, taxMode: 'exonere', paid: false }))).body.total === 1, 'exonéré : aucune taxe');
    const enc = await c.post('/api/compta/entries', body(A, { type: 'enc', date: '2026-01-12', card: 20000, cash: 5000 }));
    assert(enc.status === 200 && L(enc.body, '1010').debit === 20000 && L(enc.body, '1020').debit === 5000 && L(enc.body, '1030').credit === 25000, 'encaissement : D 1010 / D 1020 / C 1030');

    // Paiement
    const j0 = (await c.get('/api/compta/journal' + q(A, '2026-01'))).body;
    assert(j0.entries.some((e) => e.type === 'pay' && e.linkId === a2.body.id && L(e, '2100').debit === a2.body.total && L(e, '1010').credit === a2.body.total), 'déjà payée : écriture de paiement liée D 2100 / C 1010');
    const p = await c.post(`/api/compta/entries/${a1.body.id}/pay`, body(A, { date: '2026-01-15' }));
    assert(p.status === 200 && p.body.paid === true, 'paiement enregistré ensuite');
    assert((await c.post(`/api/compta/entries/${a1.body.id}/pay`, body(A, { date: '2026-01-15' }))).status === 409, 'double paiement refusé');
    assert((await c.post(`/api/compta/entries/${enc.body.id}/pay`, body(A, {}))).status === 400, 'un encaissement ne se paie pas');

    // Résumé et état des résultats
    const sm = (await c.get('/api/compta/summary' + q(A, '2026-01'))).body;
    assert(sm.sales === 0 && sm.expenses === 123456 + 5000 && sm.result === -sm.expenses, 'résumé : ventes 0 (lot 1), charges = loyer + fournitures (les stocks 1200 ne sont pas des charges)');
    assert(sm.taxesDue === -(500 + 998 + 6173), 'taxes nettes : à recouvrer (négatif) sans ventes');
    const rs = (await c.get('/api/compta/results' + q(A, '2026-01'))).body;
    assert(rs.opex.some((l) => l.account === '6100' && l.amount === 123456) && rs.result === sm.result, 'état des résultats : lignes par compte et résultat');

    // Annulation par écriture inverse
    const nBefore = (await c.get('/api/compta/journal' + q(A, '2026-01'))).body.entries.length;
    const cx = await c.post(`/api/compta/entries/${a1.body.id}/cancel`, body(A, {}));
    assert(cx.status === 200 && cx.body.cancelled === true && cx.body.rev && cx.body.rev.by === u.id && cx.body.rev.date, 'annulation : original marqué annulé (date, auteur)');
    const j1 = (await c.get('/api/compta/journal' + q(A, '2026-01'))).body;
    const rev = j1.entries.find((e) => e.id === cx.body.rev.entryId);
    assert(j1.entries.length === nBefore + 2 && rev && rev.source === 'annulation' && L(rev, '2100').debit === 11498 && L(rev, '1200').credit === 10000, "écriture inverse ajoutée (et celle du paiement lié) ; rien n'est supprimé");
    assert((await c.post(`/api/compta/entries/${a1.body.id}/cancel`, body(A, {}))).status === 409, 'double annulation refusée');
    assert((await c.post(`/api/compta/entries/${rev.id}/cancel`, body(A, {}))).status === 409, "une annulation ne s'annule pas");
    assert((await c.get('/api/compta/summary' + q(A, '2026-01'))).body.expenses === 123456 + 5000 && (await c.get('/api/compta/summary' + q(A, '2026-01'))).body.taxesDue === -(500 + 998 + 6173) + 1498, "résumé : l'annulation neutralise la saisie (taxes de l'achat annulé retirées)");
    assert((await c.post(`/api/compta/entries/${a1.body.id}/pay`, body(A, { date: '2026-01-16' }))).status === 409, 'saisie annulée : paiement refusé');

    // Mois verrouillé
    assert((await c.put('/api/compta/months/2026-01/lock', body(A, { locked: true }))).status === 200, "verrouillage d'un mois terminé");
    const lk = await c.post('/api/compta/entries', body(A, { type: 'enc', date: '2026-01-20', card: 100, cash: 0 }));
    assert(lk.status === 409 && lk.body.code === 'mois_verrouille', 'mois verrouillé : ajout refusé (409 clair)');
    assert((await c.post(`/api/compta/entries/${a3.body.id}/pay`, body(A, { date: '2026-01-20' }))).status === 409, 'mois verrouillé : paiement refusé');
    assert((await c.post(`/api/compta/entries/${a3.body.id}/cancel`, body(A, {}))).status === 200, "annulation d'une saisie d'un mois verrouillé : inverse datée d'aujourd'hui (mois ouvert)");
    const up = await c.put('/api/compta/months/2026-01/lock', body(A, { locked: false }));
    assert(up.status === 200 && up.body.locked === false && up.body.history.length === 2, "déverrouillage inscrit à l'historique");
    assert((await c.put('/api/compta/months/2099-12/lock', body(A, { locked: true }))).status === 409, 'un mois non terminé ne se verrouille pas');

    // Isolation entre activités du même compte, puis entre comptes
    await c.put('/api/activities/' + A2, { userId: u.id, comptaOn: true });
    assert((await c.get('/api/compta/journal' + q(A2, '2026-01'))).body.entries.length === 0 && (await c.get('/api/compta/summary' + q(A2, '2026-01'))).body.expenses === 0, 'seconde activité : journal et chiffres séparés');
    assert((await c.post(`/api/compta/entries/${a2.body.id}/cancel`, body(A2, {}))).status === 404, "écriture d'une autre activité : 404");
    assert((await c.put('/api/compta/months/2026-01/lock', body(A2, { locked: true }))).status === 200 && (await c.post('/api/compta/entries', body(A, { type: 'enc', date: '2026-01-21', card: 100, cash: 0 }))).status === 200, 'le verrou est propre à chaque activité');
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    assert((await o.c.get('/api/compta/journal' + q(B, '2026-01'))).body.entries.length === 0, 'autre compte : journal vide');
    assert((await o.c.post(`/api/compta/entries/${a2.body.id}/cancel`, body(B, {}))).status === 404, "autre compte : annuler l'écriture d'autrui = 404");
    assert((await o.c.get('/api/compta/journal' + q(A, '2026-01'))).status === 403, "autre compte : activité d'autrui = 403");

    // Outils : plages de dates, comparaison, saisie rapide, exports
    const rq = (a, extra) => `?activityId=${a}&${extra}`;
    const mS = (await c.get('/api/compta/summary' + q(A, '2026-01'))).body;
    const fS = (await c.get('/api/compta/summary' + rq(A, 'from=2026-01-01&to=2026-01-31'))).body;
    assert(fS.expenses === mS.expenses && fS.taxesDue === mS.taxesDue && fS.entries === mS.entries && fS.range.from === '2026-01-01', 'plage from/to = résumé du mois (appels existants inchangés)');
    const day = (await c.get('/api/compta/summary' + rq(A, 'from=2026-01-11&to=2026-01-11'))).body;
    assert(day.expenses === 123456 + 5000 && (await c.get('/api/compta/summary' + rq(A, 'from=2026-01-12&to=2026-01-12'))).body.expenses === 0, 'plage d’un jour : seules les écritures de ce jour');
    const gM = (await c.get('/api/compta/summary' + rq(A, 'gran=month&ref=2026-02-10&compare=1'))).body;
    assert(gM.range.from === '2026-02-01' && gM.range.to === '2026-02-28' && gM.prev.range.from === '2026-01-01' && gM.prev.range.to === '2026-01-31' && gM.prev.expenses === mS.expenses && gM.expenses === 0, 'comparaison : mois précédent de même nature');
    const gW = (await c.get('/api/compta/summary' + rq(A, 'gran=week&ref=2026-01-14&compare=1'))).body;
    assert(gW.range.from === '2026-01-12' && gW.range.to === '2026-01-18' && gW.prev.range.from === '2026-01-05' && gW.prev.range.to === '2026-01-11' && gW.prev.expenses === day.expenses, 'semaine du lundi au dimanche, précédente comprise');
    const gP = (await c.get('/api/compta/summary' + rq(A, 'gran=period&ref=2026-01-14&compare=1'))).body;
    assert(gP.range.from === '2026-01-05' && gP.range.to === '2026-02-01' && gP.range.n === 1 && gP.prev.range.to === '2026-01-04', 'période : 28 jours depuis le premier lundi de janvier (grille du serveur)');
    assert((await c.get('/api/compta/summary' + rq(A, 'gran=year&ref=2026-06-01'))).body.range.to === '2026-12-31' && (await c.get('/api/compta/summary' + rq(A, 'gran=day&ref=2026-03-01&compare=1'))).body.prev.range.from === '2026-02-28', 'année civile ; jour précédent');
    assert((await c.get('/api/compta/summary' + q(A, '2026-01'))).body.prev === undefined, 'sans compare : pas de plage précédente');
    for (const bq of ['from=2026-01-31&to=2026-01-01', 'from=2026-01-01', 'from=x&to=y', 'gran=decade&ref=2026-01-01', 'gran=week&ref=2026-13-01', 'from=2000-01-01&to=2020-01-01']) assert((await c.get('/api/compta/summary' + rq(A, bq))).status === 400, 'plage invalide refusée : ' + bq);
    assert((await c.get('/api/compta/results' + rq(A, 'gran=month&ref=2026-01-05'))).body.result === sm.result, 'résultats : accepte la plage (mois du 5 janvier = mois de janvier)');
    assert((await c.get('/api/compta/journal' + rq(A, 'from=2026-01-12&to=2026-01-12'))).body.entries.every((e) => e.date === '2026-01-12'), 'journal : seulement la plage demandée');

    const qk = async (text, a) => c.post('/api/compta/quick', body(a || A, { text }));
    const q1 = await qk('42,50 Tim Hortons');
    assert(q1.status === 200 && q1.body.supplier === 'Tim Hortons' && L(q1.body, '6400').debit === 4250 && L(q1.body, '1300').debit === 213 && q1.body.taxNoMissing === true && q1.body.paid === false && q1.body.date === (await c.get('/api/compta/journal' + rq(A, 'gran=day&ref=' + q1.body.date))).body.entries.slice(-1)[0].date, 'saisie rapide « 42,50 Tim Hortons » : achat Fournitures du jour, TPS + TVQ, à payer, n° de taxe absent marqué');
    assert(q1.body.lines.reduce((x, l) => x + l.debit, 0) === q1.body.lines.reduce((x, l) => x + l.credit, 0), 'saisie rapide : écriture équilibrée');
    const q2 = await qk('Tim Hortons 42,50');
    assert(q2.status === 200 && q2.body.supplier === 'Tim Hortons' && L(q2.body, '6400').debit === 4250, 'saisie rapide « Tim Hortons 42,50 » : même résultat');
    const q3 = await qk('Café 7-Eleven 12.5 $');
    assert(q3.status === 200 && q3.body.supplier === 'Café 7-Eleven' && L(q3.body, '6400').debit === 1250, 'saisie rapide : « 7-Eleven » reste dans le nom, le premier vrai nombre est le montant');
    for (const t of ['Tim Hortons', '42,50', '', '   ', '0 Tim', 'x'.repeat(300)]) { const r = await qk(t); assert(r.status === 400 && typeof r.body.error === 'string' && r.body.error.length > 5, 'saisie rapide refusée : « ' + t.slice(0, 12) + ' »'); }
    assert((await c.post('/api/compta/quick', body(A, {}))).status === 400 && (await c.post('/api/compta/quick', body(A, { text: 5 }))).status === 400, 'saisie rapide : texte absent ou non texte refusé');
    assert((await qk('10 Autre compte', B)).status === 403 && (await o.c.post('/api/compta/quick', body(A, { text: '10 Intrus' }))).status === 403 && (await client(s.base).post('/api/compta/quick', body(A, { text: '10 X' }))).status === 401, 'saisie rapide : cloisonnement (403) et session (401)');
    assert((await qk('10 Seconde', A2)).status === 200 && (await c.get('/api/compta/journal' + q(A, new Date().toISOString().slice(0, 7)))).body.entries.every((e) => e.label !== 'Seconde'), 'saisie rapide : écrite dans l’activité demandée seulement');

    const ex = (a, f, extra) => c.get(`/api/compta/export?activityId=${a}&format=${f}&${extra || 'from=2026-01-01&to=2026-01-31'}`);
    const eC = await ex(A, 'csv');
    const rowsC = eC.text.replace(/^\uFEFF/, '').trim().split('\r\n');
    assert(eC.status === 200 && /text\/csv; charset=utf-8/.test(eC.headers.get('content-type')) && /attachment; filename="compta-saisies-2026-01-01_2026-01-31\.csv"/.test(eC.headers.get('content-disposition')) && eC.text.charCodeAt(0) === 0xFEFF, 'export CSV : UTF-8 avec BOM, pièce jointe nommée selon la plage');
    assert(rowsC[0] === 'Date;Type;Libellé;Fournisseur;Compte;Montant avant taxes;TPS;TVQ;Total;Paiement;Facture;Statut' && rowsC.every((r) => r.split(';').length >= 12), 'export CSV : en-têtes, séparateur point-virgule');
    assert(rowsC.some((r) => r.includes('Proprio') && r.includes(';1234,56;61,73;0,00;1296,29;')) && rowsC.some((r) => r.includes('Annulation')) && rowsC.some((r) => r.includes('Annulée')), 'export CSV : montants lisibles (virgule décimale, sans symbole) et statuts');
    assert(rowsC.some((r) => r.includes('Annulation') && /;-\d+,\d{2};-\d+,\d{2};-\d+,\d{2};-\d+,\d{2};/.test(r) && !r.includes('null') && !r.includes('undefined')) && !rowsC.some((r) => r.includes("'-")), 'export CSV : montants négatifs des annulations restent des nombres (sans apostrophe), compte et montant avant taxes renseignés');
    const eJ = await ex(A, 'journal');
    const rowsJ = eJ.text.replace(/^\uFEFF/, '').trim().split('\r\n'), tot = rowsJ[rowsJ.length - 1].split(';');
    assert(eJ.status === 200 && rowsJ[0] === 'Date;Écriture;Compte;Nom du compte;Débit;Crédit' && tot[0] === 'Total' && tot[4] === tot[5] && tot[4] !== '0,00', 'export Journal : en-têtes et totaux débit = crédit');
    const sumCol = (i) => Math.round(rowsJ.slice(1, -1).reduce((x, r) => x + parseFloat((r.split(';')[i] || '0').replace(',', '.') || 0), 0) * 100);
    assert(sumCol(4) === sumCol(5) && sumCol(4) > 0, 'export Journal : les lignes exportées sont équilibrées');
    await c.post('/api/compta/entries', body(A, { type: 'ach', date: '2026-02-05', supplier: '=HYPERLINK("x")', category: '6400', amount: 100, taxMode: 'detaxe', paid: false }));
    const eF = await ex(A, 'csv', 'gran=month&ref=2026-02-10');
    assert(eF.text.includes("'=HYPERLINK") && !eF.text.includes(';=HYPERLINK') && !eF.text.includes('\n=HYPERLINK'), 'export CSV : une formule saisie n’est jamais interprétée par le tableur');
    const eP = await ex(A, 'pdf');
    assert(eP.status === 200 && /text\/html/.test(eP.headers.get('content-type')) && eP.text.includes('Enregistrer en PDF') && !/<script/i.test(eP.text) && eP.text.includes('Proprio'), 'export PDF : page imprimable sobre, sans script');
    assert((await ex(A, 'xls')).status === 400 && (await ex(A, 'csv', 'from=bad&to=bad')).status === 400, 'export : format ou plage invalide refusé');
    assert((await ex(A2, 'journal')).status === 200, 'export : seconde activité allumée accessible');
    assert((await ex(B, 'csv')).status === 403 && (await o.c.get(`/api/compta/export?activityId=${A}&format=csv&from=2026-01-01&to=2026-01-31`)).status === 403 && (await client(s.base).get(`/api/compta/export?activityId=${A}&format=csv&from=2026-01-01&to=2026-01-31`)).status === 401, 'export : cloisonnement (403) et session (401)');
    assert(!(await o.c.get(`/api/compta/export?activityId=${B}&format=csv&from=2026-01-01&to=2026-12-31`)).text.includes('Proprio'), 'export : aucune écriture d’un autre compte');

    // Justificatif (facture importée) : un fichier par saisie, conservé, lisible, cloisonné
    const durl = (mime, buf) => `data:${mime};base64,${Buffer.from(buf).toString('base64')}`;
    const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
    const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]);
    const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(20, 3)]);
    const rcpt = (a, id, extra) => `/api/compta/entries/${id}/receipt?activityId=${a}${extra || ''}`;
    const put = (cl, a, id, mime, buf, name) => cl.put(rcpt(a, id), body(a, { dataUrl: durl(mime, buf), fileName: name || 'facture.pdf', mimeType: mime }));
    const r1 = (await c.post('/api/compta/entries', body(A, { type: 'ach', date: '2026-03-10', supplier: 'Papeterie', category: '6400', amount: 2000, taxMode: 'detaxe', paid: false, receipt: true }))).body;
    assert(r1.receipt === false && r1.receiptFile === null, 'saisie sans fichier : « sans facture » (le booléen envoyé ne compte plus)');
    assert((await c.get(rcpt(A, r1.id))).status === 404, 'aucune facture : lecture 404');
    const pu = await put(c, A, r1.id, 'application/pdf', PDF, 'facture-papeterie.pdf');
    assert(pu.status === 200 && pu.body.receipt === true && pu.body.receiptFile.fileName === 'facture-papeterie.pdf' && pu.body.receiptFile.mimeType === 'application/pdf' && pu.body.receiptFile.size === PDF.length, 'envoi PDF : saisie « facture jointe » (nom, type, taille)');
    const gr = await c.get(rcpt(A, r1.id));
    assert(gr.status === 200 && gr.headers.get('content-type') === 'application/pdf' && /^inline;/.test(gr.headers.get('content-disposition')) && gr.headers.get('x-content-type-options') === 'nosniff' && /private/.test(gr.headers.get('cache-control')) && /no-store/.test(gr.headers.get('cache-control')) && gr.text === PDF.toString('utf8') && !gr.headers.get('content-security-policy'), 'lecture : binaire identique, type validé, inline, nosniff, private no-store, PDF sans CSP sandbox');
    const jl = (await c.get('/api/compta/journal' + q(A, '2026-03'))).body.entries.find((e) => e.id === r1.id);
    assert(jl.receipt === true && jl.receiptFile.fileName === 'facture-papeterie.pdf' && !('data' in jl.receiptFile), 'journal : présence réelle du fichier, sans le contenu');
    assert((await ex(A, 'csv', 'from=2026-03-01&to=2026-03-31')).text.includes(';Jointe;'), 'export CSV : colonne Facture « Jointe » depuis le fichier réel');
    const rp = await put(c, A, r1.id, 'image/png', PNG, 'photo.png');
    assert(rp.status === 200 && rp.body.receiptFile.mimeType === 'image/png' && (await c.get(rcpt(A, r1.id))).headers.get('content-type') === 'image/png', 'remplacement : le nouveau fichier remplace l’ancien (un seul par saisie)');
    assert((await put(c, A, r1.id, 'image/jpeg', JPG, 'x.jpg')).status === 200 && (await put(c, A, r1.id, 'image/heic', HEIC, 'x.heic')).status === 200 && (await put(c, A, r1.id, 'image/webp', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]), 'x.webp')).status === 200, 'JPEG, HEIC et WebP acceptés (signature cohérente)');
    // Refus : type, signature, taille, forme
    const t1 = await put(c, A, r1.id, 'image/gif', Buffer.from('GIF89a......'), 'x.gif');
    assert(t1.status === 400 && t1.body.code === 'justificatif_type' && /accepté/.test(t1.body.error), 'type refusé (GIF) : 400, message clair');
    assert((await put(c, A, r1.id, 'text/html', Buffer.from('<script>alert(1)</script>'), 'x.html')).status === 400 && (await put(c, A, r1.id, 'image/svg+xml', Buffer.from('<svg/>'), 'x.svg')).status === 400, 'HTML et SVG refusés');
    const sg = await put(c, A, r1.id, 'application/pdf', Buffer.from('<html>pas un pdf</html>'), 'faux.pdf');
    assert(sg.status === 400 && sg.body.code === 'justificatif_signature', 'signature incohérente (HTML déguisé en PDF) : 400');
    assert((await put(c, A, r1.id, 'image/png', JPG, 'x.png')).status === 400, 'signature incohérente (JPEG annoncé PNG) : 400');
    const big = await put(c, A, r1.id, 'application/pdf', Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024 + 10, 32)]), 'gros.pdf');
    assert(big.status === 400 && /lourd/.test(big.body.error), 'plus de 5 Mo : 400');
    assert((await c.put(rcpt(A, r1.id), body(A, { dataUrl: 'pas une data url', fileName: 'x', mimeType: 'application/pdf' }))).status === 400 && (await c.put(rcpt(A, r1.id), body(A, {}))).status === 400 && (await c.put(rcpt(A, r1.id), body(A, { dataUrl: 'data:application/pdf;base64,', fileName: 'x', mimeType: 'application/pdf' }))).status === 400, 'corps invalide ou vide : 400');
    assert((await c.put(rcpt(A, r1.id), body(A, { dataUrl: durl('image/png', PNG), fileName: 'x', mimeType: 'application/pdf' }))).status === 400, 'type annoncé différent de la data URL : 400');
    assert((await c.get(rcpt(A, r1.id))).headers.get('content-type') === 'image/webp', 'les refus ne touchent pas au justificatif conservé');
    assert((await c.get(`/api/compta/entries/abc/receipt?activityId=${A}`)).status === 400 && (await c.get(rcpt(A, 999999))).status === 404, 'identifiant invalide 400, inconnu 404');
    // Types de saisie
    assert((await put(c, A, enc.body.id, 'application/pdf', PDF)).status === 400, 'un encaissement ne porte pas de facture');
    // Cloisonnement, 401, 403
    assert((await put(c, A2, r1.id, 'application/pdf', PDF)).status === 404 && (await c.get(rcpt(A2, r1.id))).status === 404, 'autre activité du même compte : 404 (écriture et lecture)');
    assert((await o.c.get(rcpt(A, r1.id))).status === 403 && (await put(o.c, A, r1.id, 'application/pdf', PDF)).status === 403 && (await o.c.del(rcpt(A, r1.id))).status === 403, 'autre compte, activité d’autrui : 403');
    assert((await o.c.get(rcpt(B, r1.id))).status === 404 && (await put(o.c, B, r1.id, 'application/pdf', PDF)).status === 404 && (await o.c.del(rcpt(B, r1.id))).status === 404, 'autre compte, sa propre activité : la saisie d’autrui est introuvable (404)');
    assert((await client(s.base).get(rcpt(A, r1.id))).status === 401 && (await client(s.base).put(rcpt(A, r1.id), body(A, { dataUrl: durl('application/pdf', PDF), fileName: 'x', mimeType: 'application/pdf' }))).status === 401 && (await client(s.base).del(rcpt(A, r1.id))).status === 401, 'sans session : 401');
    // Mois verrouillé : ajout permis, remplacement et retrait refusés
    const r2 = (await c.post('/api/compta/entries', body(A, { type: 'chg', date: '2026-04-05', supplier: 'Proprio', category: '6100', amount: 90000, taxMode: 'detaxe', paid: false }))).body;
    const r3 = (await c.post('/api/compta/entries', body(A, { type: 'ach', date: '2026-04-06', supplier: 'Fournil', category: '1200', amount: 5000, taxMode: 'detaxe', paid: false }))).body;
    await put(c, A, r3.id, 'application/pdf', PDF);
    assert((await c.put('/api/compta/months/2026-04/lock', body(A, { locked: true }))).status === 200, 'avril verrouillé');
    assert((await put(c, A, r2.id, 'application/pdf', PDF, 'retard.pdf')).status === 200, 'mois verrouillé : une facture arrivée en retard peut être ajoutée');
    const lr = await put(c, A, r3.id, 'image/png', PNG);
    assert(lr.status === 409 && lr.body.code === 'mois_verrouille' && (await c.del(rcpt(A, r3.id))).status === 409 && (await c.get(rcpt(A, r3.id))).headers.get('content-type') === 'application/pdf', 'mois verrouillé : remplacer ou retirer un justificatif déjà là = 409, fichier intact');
    // Saisie annulée : facture consultable, plus modifiable
    const ca = await c.post(`/api/compta/entries/${r3.id}/cancel`, body(A, {}));
    assert(ca.status === 200 && ca.body.cancelled === true && ca.body.receipt === true, 'saisie annulée : garde sa facture');
    assert((await c.get(rcpt(A, r3.id))).status === 200 && (await put(c, A, r3.id, 'image/png', PNG)).status === 409 && (await c.del(rcpt(A, r3.id))).status === 409, 'saisie annulée : facture consultable, ni remplacée ni retirée');
    const r4 = (await c.post('/api/compta/entries', body(A, { type: 'ach', date: '2026-03-12', supplier: 'Annulée sans pièce', category: '6400', amount: 100, taxMode: 'detaxe', paid: false }))).body;
    await c.post(`/api/compta/entries/${r4.id}/cancel`, body(A, {}));
    assert((await put(c, A, r4.id, 'application/pdf', PDF)).status === 409, 'saisie annulée sans facture : on n’en ajoute plus');
    await c.put('/api/compta/months/2026-04/lock', body(A, { locked: false }));
    // Retrait
    const dl = await c.del(rcpt(A, r1.id));
    assert(dl.status === 200 && dl.body.receipt === false && dl.body.receiptFile === null && (await c.get(rcpt(A, r1.id))).status === 404 && (await c.del(rcpt(A, r1.id))).status === 404, 'retrait : fichier effacé, saisie « sans facture », second retrait 404');
    const nodoc = (await c.get('/api/compta/journal' + q(A, '2026-03'))).body.entries.find((e) => e.id === r1.id);
    assert(nodoc.receipt === false, 'liste : « sans justificatif » dérive de la présence réelle du fichier');
    // Aucun contenu de facture dans les exports de saisies ; export de compte : fichiers en base64
    assert(!(await ex(A, 'csv', 'from=2026-03-01&to=2026-04-30')).text.includes(PDF.toString('base64')), 'export CSV : aucun contenu de fichier');

    // Loi 25 : la facture est dans l'export du compte (base64) et disparaît avec la suppression du compte
    const z = await newUser(s.base, 'cpt3'), ZA = z.activityId;
    await z.c.put('/api/activities/' + ZA, { userId: z.id, comptaOn: true });
    const ze = (await z.c.post('/api/compta/entries', body(ZA, { type: 'ach', date: '2026-03-10', supplier: 'Export', category: '6400', amount: 100, taxMode: 'detaxe', paid: false }))).body;
    await put(z.c, ZA, ze.id, 'application/pdf', PDF, 'export.pdf');
    await z.c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const xp = await z.c.get('/api/profile/export');
    const xr = xp.body && xp.body.compta && xp.body.compta.receipts;
    assert(xp.status === 200 && Array.isArray(xr) && xr.length === 1 && xr[0].entryId === ze.id && xr[0].fileName === 'export.pdf' && Buffer.from(xr[0].dataBase64, 'base64').equals(PDF), 'export du compte : la facture figure sous compta.receipts (base64)');
    const dbc = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    assert(dbc.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE userId = ?').get(z.id).n === 1, 'facture en base avant suppression');
    assert((await z.c.del('/api/profile/' + z.id, { pin: 'Xk9#Longue-2026!' })).status === 200, 'suppression du compte');
    assert(dbc.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE userId = ?').get(z.id).n === 0 && dbc.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE entryId = ?').get(ze.id).n === 0, 'suppression du compte : facture effacée en cascade');
    dbc.close();

    // Éteindre n'efface rien
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: false });
    assert((await c.get('/api/compta/journal' + q(A, '2026-01'))).status === 403, 'activité éteinte : module masqué (403)');
    const offX = await c.get(`/api/compta/export?activityId=${A}&format=journal&from=2026-01-01&to=2026-01-31`);
    assert(offX.status === 403 && offX.body.code === 'compta_off' && (await c.post('/api/compta/quick', body(A, { text: '5 Test' }))).status === 403, 'activité éteinte : export et saisie rapide refusés (403 compta_off)');
    assert((await c.get(rcpt(A, r3.id))).status === 403 && (await put(c, A, r3.id, 'application/pdf', PDF)).status === 403, 'activité éteinte : facture illisible et non modifiable (403)');
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    assert((await c.get('/api/compta/journal' + q(A, '2026-01'))).body.entries.length >= nBefore, 'rallumée : toutes les écritures sont là');

    // Entrées invalides
    const base = { type: 'ach', date: '2026-02-03', supplier: 'F', category: '1200', amount: 1000, taxMode: 'tps', paid: false };
    const bad = async (patch, label) => { const r = await c.post('/api/compta/entries', body(A, Object.assign({}, base, patch))); assert(r.status === 400, 'refusé : ' + label); };
    await bad({ supplier: '' }, 'fournisseur vide'); await bad({ supplier: undefined }, 'fournisseur absent');
    await bad({ amount: 0 }, 'montant 0'); await bad({ amount: -5 }, 'montant négatif'); await bad({ amount: 10.5 }, 'montant décimal (cents entiers)'); await bad({ amount: '100' }, 'montant texte');
    await bad({ amount: 2e9 }, 'montant démesuré'); await bad({ category: '6100' }, 'catégorie charge pour un achat'); await bad({ category: '9999' }, 'catégorie inconnue');
    await bad({ taxMode: 'tvq' }, 'mode de taxes inconnu'); await bad({ date: '2026-02-30' }, 'date impossible'); await bad({ date: 'hier' }, 'date texte');
    await bad({ type: 'pay' }, 'type pay non saisissable'); await bad({ paid: 'oui' }, 'payée non booléen'); await bad({ tpsNo: '<script>' }, 'n° de taxe invalide');
    assert((await c.post('/api/compta/entries', body(A, { type: 'enc', date: '2026-02-03', card: 0, cash: 0 }))).status === 400, 'encaissement à zéro refusé');
    assert((await c.post('/api/compta/entries', body(A, { type: 'enc', date: '2026-02-03', card: -1, cash: 5 }))).status === 400, 'encaissement négatif refusé');
    assert((await c.get('/api/compta/journal' + q(A, '2026-13'))).status === 400, 'mois invalide refusé');
    assert((await c.post('/api/compta/entries/abc/cancel', body(A, {}))).status === 400, 'identifiant invalide refusé');
    assert((await c.put('/api/compta/months/2026-02/lock', body(A, { locked: 'oui' }))).status === 400, 'verrou non booléen refusé');
    const all = (await c.get('/api/compta/journal' + q(A, '2026-01'))).body.entries;
    const d = all.reduce((x, e) => x + e.lines.reduce((y, l) => y + l.debit, 0), 0), cr = all.reduce((x, e) => x + e.lines.reduce((y, l) => y + l.credit, 0), 0);
    assert(d === cr && d > 0, 'journal du mois : débits = crédits');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
