// Test fonctionnel HTTP : Comptabilité, plan comptable modifiable par activité (T02) : ajout d'un compte (6150) utilisable en saisie, présent dans le budget, les résultats, le journal et les exports ;
// renommer, masquer / réafficher (le journal garde ses écritures), comptes protégés refusés, numéros et types invalides, isolation, sorties inchangées sans compte personnalisé, export du profil, suppression d'activité.
// Usage : node test/fonctionnel-compta-plan.js
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'pln1'), o = await newUser(s.base, 'pln2');
    const c = u.c, A = u.activityId, B = o.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const T0 = require('../server/lib/compta').today(), M = T0.slice(0, 7), FROM = M + '-01', TO = T0;
    const q = (aid) => '?activityId=' + (aid || A) + '&from=' + FROM + '&to=' + TO;
    const acc = async (who, aid) => (await (who || c).get('/api/compta/accounts?activityId=' + (aid || A))).body;
    const find = (plan, n) => plan.accounts.find((x) => x.number === n);
    const post = (b, who, aid) => (who || c).post('/api/compta/accounts', Object.assign({ activityId: aid || A }, b));
    const patch = (n, b, who, aid) => (who || c).patch('/api/compta/accounts/' + n, Object.assign({ activityId: aid || A }, b));
    const chg = (category, amount, who, aid) => (who || c).post('/api/compta/entries', { activityId: aid || A, type: 'chg', date: T0, supplier: 'Papeterie', category, amount, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false });
    const snap = async () => {
      const g = async (u2) => (await c.get(u2)).text;
      const pages = ['home', 'saisies', 'journal', 'resultats', 'taxes', 'achats', 'ventes'], out = {};
      for (const p of pages) { out[p + '.csv'] = await g('/api/compta/export/page' + q() + '&pages=' + p + '&format=csv'); out[p + '.pdf'] = await g('/api/compta/export/page' + q() + '&pages=' + p + '&format=pdf'); }
      out.journal = JSON.stringify((await c.get('/api/compta/journal' + q())).body); out.results = JSON.stringify((await c.get('/api/compta/results' + q())).body); out.summary = JSON.stringify((await c.get('/api/compta/summary' + q())).body);
      out.old = await g('/api/compta/export' + q() + '&format=pdf'); return out;
    };

    // Données de départ avec les seuls comptes par défaut, puis instantané des sorties
    assert((await c.post('/api/compta/entries', { activityId: A, type: 'ach', date: T0, supplier: 'Four', category: '6400', amount: 10000, taxMode: 'tpstvq', tpsNo: '1', tvqNo: '2', paid: false })).status < 300, 'achat de départ');
    assert((await chg('6100', 50000)).status < 300, 'charge Loyer de départ');
    const before = await snap();
    const budget0 = (await c.get('/api/compta/budget?activityId=' + A + '&month=' + M)).body;

    // Plan par défaut : drapeaux
    const p0 = await acc();
    assert(p0.accounts.length === 29 && !p0.accounts.some((x) => x.custom), 'plan par défaut : 29 comptes (3200 ajouté par T13, 1500 1590 6900 par T16, 4900 6950 par T17), aucun personnalisé');
    assert(find(p0, '1010').protected && find(p0, '6400').protected && find(p0, '4000').protected && find(p0, '6500').protected && !find(p0, '6100').protected, 'protégés : moteur, pas Loyer / Énergie / Assurance');
    assert(find(p0, '6400').used && find(p0, '6100').used && !find(p0, '6200').used && find(p0, '6100').type === 'charge' && find(p0, '1010').type === 'actif' && find(p0, '2100').type === 'passif' && find(p0, '3000').type === 'capitaux' && find(p0, '4000').type === 'revenu', 'drapeau « utilisé » et types');
    assert(JSON.stringify(p0.categories.chg.map((x) => x.number)) === '["6100","6200","6300"]' && JSON.stringify(p0.categories.ach.map((x) => x.number)) === '["1200","6400","1500"]', 'catégories de saisie par défaut');

    // Ajout d'un compte
    const add = await post({ number: '6150', name: '  Frais de bureau ' });
    assert(add.status < 300 && find(add.body, '6150') && find(add.body, '6150').name === 'Frais de bureau' && find(add.body, '6150').type === 'charge' && find(add.body, '6150').custom && !find(add.body, '6150').used && !find(add.body, '6150').protected, 'compte 6150 ajouté (nom nettoyé, type déduit)');
    assert(add.body.categories.chg.map((x) => x.number).join() === '6100,6150,6200,6300', 'le compte apparaît dans les catégories de charge');
    // Sans écriture sur le nouveau compte, les sorties sont les mêmes qu'avant (octet pour octet)
    const after0 = await snap();
    assert(Object.keys(before).every((k) => before[k] === after0[k]), 'sorties inchangées après l’ajout d’un compte sans écriture (journal, résultats, exports CSV et PDF)');

    // Utilisation dans une saisie
    const e1 = await chg('6150', 12345);
    assert(e1.status < 300 && e1.body.lines.some((l) => l.account === '6150' && l.debit === 12345 && l.name === 'Frais de bureau'), 'saisie de charge sur 6150 : écriture D 6150');
    const jr = (await c.get('/api/compta/journal' + q())).body;
    assert(jr.entries.some((e) => e.lines.some((l) => l.account === '6150' && l.name === 'Frais de bureau')), 'journal : ligne 6150 avec son nom');
    const rs = (await c.get('/api/compta/results' + q())).body;
    assert(rs.opex.some((l) => l.account === '6150' && l.amount === 12345 && l.name === 'Frais de bureau') && rs.charges === 50000 + 10000 + 12345 && rs.result === -(72345), 'résultats : charges d’exploitation incluent 6150, totaux cohérents');
    assert((await c.get('/api/compta/summary' + q())).body.expenses === 72345, 'résumé : charges totales');
    const bu = (await c.get('/api/compta/budget?activityId=' + A + '&month=' + M)).body;
    assert(bu.categories.some((x) => x.account === '6150' && x.kind === 'charge' && x.actual === 12345 && x.name === 'Frais de bureau') && bu.categories.length === budget0.categories.length + 1, 'budget : 6150 proposé avec son réel');
    assert((await c.put('/api/compta/budget', { activityId: A, month: M, lines: [{ account: '6150', cents: 20000 }] })).status < 300 && (await c.get('/api/compta/budget?activityId=' + A + '&month=' + M)).body.categories.find((x) => x.account === '6150').budget === 20000, 'budget : montant sur 6150 enregistré');
    assert((await c.put('/api/compta/budget', { activityId: B, month: M, lines: [{ account: '6150', cents: 1 }] })).status === 403, 'budget : autre activité refusée');
    assert((await o.c.put('/api/compta/budget', { activityId: B, month: M, lines: [{ account: '6150', cents: 1 }] })).status === 400, 'budget : 6150 inconnu dans une autre activité (400)');
    const ex = async (p, fmt) => (await c.get('/api/compta/export/page' + q() + '&pages=' + p + '&format=' + fmt)).text;
    assert((await ex('journal', 'csv')).includes('6150;Frais de bureau;') && (await ex('saisies', 'csv')).includes('6150 Frais de bureau') && (await ex('resultats', 'csv')).includes('6150;Frais de bureau;123,45') && (await ex('budget', 'csv')).includes('6150;Frais de bureau;'), 'exports CSV : journal, saisies, résultats, budget');
    assert((await ex('journal', 'pdf')).includes('Frais de bureau') && (await ex('resultats', 'pdf')).includes('Frais de bureau') && (await c.get('/api/compta/export' + q() + '&format=pdf')).text.includes('6150 Frais de bureau') && (await c.get('/api/compta/export' + q() + '&format=journal')).text.includes('6150;Frais de bureau;'), 'exports PDF et CSV du journal');

    // Renommer : les écritures ne changent pas
    const strip = (j) => JSON.stringify(j.entries.map((e) => Object.assign({}, e, { lines: e.lines.map((l) => ({ account: l.account, debit: l.debit, credit: l.credit })) })));
    const jBefore = (await c.get('/api/compta/journal' + q())).body;
    const rn = await patch('6150', { name: 'Bureau' });
    assert(rn.status < 300 && find(rn.body, '6150').name === 'Bureau', 'compte renommé');
    const jAfter = (await c.get('/api/compta/journal' + q())).body;
    assert(strip(jBefore) === strip(jAfter) && jAfter.entries.some((e) => e.lines.some((l) => l.account === '6150' && l.name === 'Bureau')), 'renommer : écritures inchangées, nouveau nom affiché');
    assert((await patch('6150', { name: '' })).status === 400 && (await patch('6150', { name: 'x'.repeat(61) })).status === 400 && (await patch('6150', { name: 'a\u0007b' })).status === 400 && (await patch('6150', {})).status === 400 && (await patch('6150', { hidden: 'oui' })).status === 400, 'renommer : nom vide, trop long, caractère de contrôle, corps vide, masqué invalide refusés');
    assert((await patch('6150', { name: 'x'.repeat(60) })).status < 300 && (await patch('6150', { name: 'Bureau' })).status < 300, 'nom de 60 caractères accepté');

    // Masquer / réafficher
    const hd = await patch('6150', { hidden: true });
    assert(hd.status < 300 && find(hd.body, '6150').hidden && find(hd.body, '6150').used && !hd.body.categories.chg.some((x) => x.number === '6150'), 'masqué : sorti des catégories de saisie');
    assert((await chg('6150', 100)).status === 400, 'masqué : plus utilisable dans une saisie');
    assert(strip((await c.get('/api/compta/journal' + q())).body) === strip(jAfter) && (await c.get('/api/compta/results' + q())).body.opex.some((l) => l.account === '6150' && l.amount === 12345), 'masqué : journal et résultats gardent le compte et les écritures');
    assert((await c.get('/api/compta/budget?activityId=' + A + '&month=' + M)).body.categories.some((x) => x.account === '6150' && x.actual === 12345 && x.budget === 20000) && (await ex('journal', 'csv')).includes('6150;Bureau;') && (await ex('resultats', 'csv')).includes('6150;Bureau;123,45'), 'masqué : budget et exports gardent le compte');
    const sh = await patch('6150', { hidden: false });
    assert(sh.status < 300 && !find(sh.body, '6150').hidden && sh.body.categories.chg.some((x) => x.number === '6150') && (await chg('6150', 100)).status < 300, 'réaffiché : de nouveau proposé et utilisable');
    // Masqué sans écriture ni budget : absent du budget, présent dans le plan
    assert((await post({ number: '6160', name: 'Inutile' })).status < 300 && (await patch('6160', { hidden: true })).status < 300, 'compte sans écriture masqué');
    assert(!(await c.get('/api/compta/budget?activityId=' + A + '&month=' + M)).body.categories.some((x) => x.account === '6160') && find(await acc(), '6160').hidden, 'masqué sans chiffres : absent du budget, toujours dans le plan');

    // Comptes par défaut non protégés : renommer / masquer par activité seulement
    const r1 = await patch('6100', { name: 'Loyer du local' });
    assert(r1.status < 300 && find(r1.body, '6100').name === 'Loyer du local' && !find(r1.body, '6100').custom, 'Loyer (6100) renommé');
    assert((await acc(o.c, B)).accounts.find((x) => x.number === '6100').name === 'Loyer', 'l’autre activité garde « Loyer »');
    assert((await patch('6200', { hidden: true })).status < 300 && !(await acc()).categories.chg.some((x) => x.number === '6200') && (await chg('6200', 100)).status === 400, 'Énergie masquée : plus proposée');
    assert((await patch('6200', { hidden: false })).status < 300 && (await acc()).categories.chg.some((x) => x.number === '6200'), 'Énergie réaffichée');

    // Comptes protégés
    for (const n of PROTECTED_SAMPLE()) {
      const r = await patch(n, { name: 'Autre' }), h = await patch(n, { hidden: true });
      assert(r.status === 403 && r.body.code === 'compte_protege' && h.status === 403 && /utilisé par la comptabilité/.test(r.body.error), 'protégé ' + n + ' : renommer et masquer refusés (403)');
    }
    assert(require('../server/lib/compta').PROTECTED.length === 26 && ['1010', '1020', '1030', '1100', '1200', '1300', '1310', '2100', '2200', '2210', '2300', '3000', '3100', '3200', '3500', '4000', '5000', '5100', '5200', '6400', '6500', '1500', '1590', '6900', '4900', '6950'].every((n) => require('../server/lib/compta').PROTECTED.includes(n)), 'liste PROTECTED complète');
    assert((await patch('6400', { number: '6401' })).status === 403 && (await patch('6150', { number: '6151' })).status === 409, 'numéro jamais modifiable (protégé 403, personnalisé 409)');
    assert((await acc()).accounts.find((x) => x.number === '6400').name === 'Fournitures', 'le moteur garde ses noms');
    assert((await c.del('/api/compta/accounts/6150', { activityId: A })).status === 404 && find(await acc(), '6150'), 'pas de DELETE : on masque');

    // Numéros et types invalides
    const bad = async (b) => (await post(b)).status;
    assert(await bad({ number: '6400', name: 'X' }) === 409 && await bad({ number: '6150', name: 'X' }) === 409 && await bad({ number: '1010', name: 'X' }) === 409, 'numéro déjà pris (défaut ou personnalisé) : 409');
    assert(await bad({ number: '615', name: 'X' }) === 400 && await bad({ number: '61500', name: 'X' }) === 400 && await bad({ number: 'abcd', name: 'X' }) === 400 && await bad({ number: '0999', name: 'X' }) === 400 && await bad({ number: '7000', name: 'X' }) === 400 && await bad({ number: 6155, name: 'X' }) === 400 && await bad({ name: 'X' }) === 400, 'numéro invalide : 400');
    assert(await bad({ number: '6155', name: '' }) === 400 && await bad({ number: '6155', name: 'x'.repeat(61) }) === 400 && await bad({ number: '6155', name: 'a\nb' }) === 400 && await bad({ number: '6155' }) === 400, 'nom invalide : 400');
    assert(await bad({ number: '6155', name: 'X', type: 'passif' }) === 400 && await bad({ number: '6155', name: 'X', type: 'inconnu' }) === 400 && await bad({ number: '2155', name: 'X', type: 'charge' }) === 400, 'type incohérent ou inconnu : 400');
    assert(await bad({ number: '6155', name: 'X', type: 'charge' }) < 300 && find(await acc(), '6155').type === 'charge', 'type cohérent accepté');
    const p4 = await post({ number: '4100', name: 'Revenus divers' }), p5 = await post({ number: '5300', name: 'Sous-traitance' }), p2 = await post({ number: '2400', name: 'Prêt' });
    assert(find(p4.body, '4100').type === 'revenu' && find(p5.body, '5300').type === 'charge' && find(p2.body, '2400').type === 'passif', 'types déduits du premier chiffre');
    assert((await chg('2400', 100)).status === 400, 'un compte de passif n’est pas une catégorie de charge');
    assert((await chg('4100', 5000)).status === 400 && !(await c.get('/api/compta/results' + q())).body.revenue.some((l) => l.account === '4100' && l.amount < 0), 'un compte de produits (4xxx) n’est PAS une catégorie de charge : aucune écriture ne débite un revenu');
    assert(await bad({ number: '6156', name: '<script>alert(1)</script>' }) === 400 && await bad({ number: '6156', name: 'a>b' }) === 400, 'nom avec < ou > refusé');
    assert((await c.get('/api/compta/budget?activityId=' + A + '&month=' + M)).body.categories.some((x) => x.account === '4100' && x.kind === 'revenu'), 'compte de produits : dans le budget');
    assert((await post({ number: '6170', name: 'X' }, c, 99999999)).status === 403, 'activité inconnue : 403');

    // Isolation entre comptes et activités
    assert((await c.get('/api/compta/accounts?activityId=' + B)).status === 403 && (await patch('6150', { hidden: true }, c, B)).status === 403 && (await post({ number: '6180', name: 'X' }, c, B)).status === 403, 'activité d’un autre compte : 403');
    assert((await client(s.base).get('/api/compta/accounts?activityId=' + A)).status === 401, 'sans session : 401');
    assert((await c.get('/api/compta/accounts')).status === 400, 'sans activité : 400');
    const po = await acc(o.c, B);
    assert(!po.accounts.some((x) => x.custom) && po.accounts.length === 29 && (await patch('6150', { name: 'X' }, o.c, B)).status === 404 && (await chg('6150', 100, o.c, B)).status === 400, 'l’autre compte ne voit ni n’utilise mes comptes');
    const second = await c.post('/api/activities', { name: 'Seconde' });
    await c.put('/api/activities/' + second.body.id, { userId: u.id, comptaOn: true });
    const p2a = await acc(c, second.body.id);
    assert(!p2a.accounts.some((x) => x.custom) && p2a.accounts.find((x) => x.number === '6100').name === 'Loyer' && (await chg('6150', 100, c, second.body.id)).status === 400, 'une autre activité du même compte a son propre plan');

    // Mois verrouillé : aucune écriture créée
    assert((await c.put('/api/compta/months/2020-01/lock', { activityId: A, locked: true })).status < 300, 'mois passé verrouillé');
    const nBefore = (await c.get('/api/compta/journal?activityId=' + A + '&month=2020-01')).body.entries.length, tot = (await c.get('/api/compta/journal' + q())).body.entries.length;
    assert((await post({ number: '6190', name: 'Pendant le verrou' })).status < 300 && (await patch('6190', { name: 'Renommé' })).status < 300 && (await patch('6190', { hidden: true })).status < 300, 'plan modifiable malgré un mois verrouillé');
    assert((await c.get('/api/compta/journal?activityId=' + A + '&month=2020-01')).body.entries.length === nBefore && (await c.get('/api/compta/journal' + q())).body.entries.length === tot, 'aucune écriture créée ni modifiée');

    // Export du profil
    await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const pe = (await c.get('/api/profile/export')).body;
    assert(pe && pe.compta && Array.isArray(pe.compta.accounts) && pe.compta.accounts.some((x) => x.number === '6150' && x.name === 'Bureau' && x.activityId === A && x.type === 'charge') && !pe.compta.accounts.some((x) => x.activityId === B), 'export du profil : plan personnalisé inclus (pas celui des autres)');

    // Suppression d'une activité : ses comptes disparaissent
    await patch('6150', { hidden: false }, c, second.body.id); // compte par défaut absent : 404 attendu, rien d'écrit
    assert((await post({ number: '6150', name: 'Pour suppression' }, c, second.body.id)).status < 300, 'compte ajouté à l’activité qui sera supprimée');
    const dbc = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    const count = (aid) => dbc.prepare('SELECT COUNT(*) AS n FROM compta_accounts WHERE activityId = ?').get(aid).n;
    assert(count(second.body.id) === 1 && count(A) > 0, 'comptes présents en base');
    assert((await c.del('/api/activities/' + second.body.id)).status === 200 && count(second.body.id) === 0 && count(A) > 0, 'suppression de l’activité : ses comptes sont effacés, ceux des autres activités restent');
    dbc.close();
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

function PROTECTED_SAMPLE() { return require('../server/lib/compta').PROTECTED; }
