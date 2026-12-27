// Test fonctionnel HTTP : Comptabilité, export par page (GET /api/compta/export/page) : chaque page en CSV et en PDF, plusieurs pages en un seul document,
// paramètres invalides, isolation entre comptes, injection de formule, HTML échappé, plage respectée. Usage : node test/fonctionnel-compta-export.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'exp1'), o = await newUser(s.base, 'exp2');
    const c = u.c, A = u.activityId, B = o.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const T0 = require('../server/lib/compta').today(), M = T0.slice(0, 7), FROM = M + '-01', TO = T0;
    const ex = (pages, fmt, extra, who, aid) => (who || c).get('/api/compta/export/page?activityId=' + (aid || A) + '&pages=' + pages + '&format=' + fmt + '&from=' + FROM + '&to=' + TO + (extra || ''));

    // Données : un achat, un client piégé, une facture émise, un budget
    assert((await c.post('/api/compta/entries', { activityId: A, type: 'ach', date: T0, supplier: '=HYPERLINK("http://x")', category: '6400', amount: 10000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: false })).status < 300, 'achat piégé créé');
    const cl = (await c.post('/api/compta/clients', { activityId: A, name: '<script>alert(1)</script>' })).body;
    const f1 = (await c.post('/api/compta/factures', { activityId: A, clientId: cl.id, date: T0, dueDate: '2099-01-01', taxMode: 'detaxe', notes: '', lines: [{ description: 'Service', qty: 1, unit: 25000 }] })).body;
    await c.post('/api/compta/factures/' + f1.id + '/emettre', { activityId: A });
    await c.put('/api/compta/budget', { activityId: A, month: M, lines: [{ account: '6400', cents: 5000 }] });

    // Chaque page, en CSV et en PDF
    const expect = { home: 'Ventes', saisies: 'Date;Type', journal: 'Débit', resultats: 'Résultat', ventes: 'F-', achats: 'Fournisseur', soumissions: 'Statut', clients: 'Nom', budget: 'Budget' };
    for (const p of Object.keys(expect)) {
      const r = await ex(p, 'csv'), h = await ex(p, 'pdf');
      assert(r.status === 200 && r.text.startsWith('\uFEFF') && r.text.includes(expect[p]) && /text\/csv/.test(r.headers.get('content-type')), p + ' : CSV 200, BOM, contenu attendu');
      assert(h.status === 200 && /text\/html/.test(h.headers.get('content-type')) && h.text.includes('<h2>') && h.text.includes('Enregistrer en PDF'), p + ' : PDF (page imprimable) 200');
    }

    // Un seul document : sections séparées, titres, sauts de page
    const m = await ex('home,saisies,ventes', 'csv');
    assert(m.status === 200 && (m.text.match(/\r\n\r\n/g) || []).length === 2 && m.text.includes('Accueil (du ') && m.text.includes('Saisies (du ') && m.text.includes('Facturation : ventes (du '), 'plusieurs pages : un seul CSV, titre par section, ligne vide entre sections');
    const mh = await ex('resultats,home,journal', 'pdf');
    assert(mh.status === 200 && (mh.text.match(/<section>/g) || []).length === 3 && mh.text.includes('break-before:page') && mh.text.indexOf('Accueil') < mh.text.indexOf('Journal') && mh.text.indexOf('Journal') < mh.text.indexOf('Résultats'), 'plusieurs pages : PDF unique, 3 sections, saut de page, ordre canonique');
    assert((await ex('home', 'csv')).text.startsWith('\uFEFFIndicateur'), 'une seule page : le tableau seul, sans ligne de titre');

    // Paramètres invalides
    assert((await ex('inconnue', 'csv')).status === 400 && (await ex('', 'csv')).status === 400 && (await ex('home,home', 'csv')).status === 400 && (await ex('home;saisies', 'csv')).status === 400, 'pages invalides : 400');
    assert((await ex('home', 'xls')).status === 400 && (await ex('home', 'journal')).status === 400, 'format invalide : 400');
    assert((await c.get('/api/compta/export/page?activityId=' + A + '&pages=home&format=csv&from=2026-02-30&to=' + TO)).status === 400, 'plage invalide : 400');
    assert((await c.get('/api/compta/export/page?activityId=' + A + '&pages=home&format=csv')).status === 400, 'plage absente : 400');
    assert((await c.get('/api/compta/export/page?pages=home&format=csv&from=' + FROM + '&to=' + TO)).status === 400, 'activityId absent : 400');

    // Isolation et session
    assert((await ex('home', 'csv', '', c, B)).status === 403, "activité d'un autre compte : 403");
    assert((await ex('home', 'pdf', '', o.c, A)).status === 403, 'autre compte sur mon activité : 403');
    assert((await ex('home', 'csv', '', client(s.base))).status === 401, 'sans session : 401');
    const rb = await ex('saisies,ventes,clients', 'csv', '', o.c, B);
    assert(rb.status === 200 && !rb.text.includes('HYPERLINK') && !rb.text.includes('script'), 'l’autre compte ne voit rien de mes données');

    // Injection de formule, HTML échappé
    const sa = await ex('saisies', 'csv');
    assert(sa.text.includes("'=HYPERLINK") && !/(^|;|\r\n)=HYPERLINK/.test(sa.text), 'injection de formule neutralisée (apostrophe devant =)');
    const cp = await ex('clients', 'pdf');
    assert(cp.text.includes('&lt;script&gt;') && !cp.text.includes('<script>'), 'HTML échappé (nom de client avec <script>)');
    assert(/default-src 'none'/.test(cp.headers.get('content-security-policy') || ''), 'PDF : CSP sans script');

    // Plage respectée
    const empty = await c.get('/api/compta/export/page?activityId=' + A + '&pages=saisies,ventes&format=csv&from=2020-01-01&to=2020-01-31');
    assert(empty.status === 200 && !empty.text.includes('HYPERLINK') && !empty.text.includes('F-'), 'plage passée : aucune saisie ni facture hors plage');
    const day = await c.get('/api/compta/export/page?activityId=' + A + '&pages=saisies&format=csv&gran=day&ref=' + T0);
    assert(day.status === 200 && day.text.includes('HYPERLINK'), 'gran + ref : la plage du jour contient la saisie');

    // Exports existants intacts
    assert((await c.get('/api/compta/export?activityId=' + A + '&format=csv&from=' + FROM + '&to=' + TO)).text.includes('HYPERLINK'), 'export CSV existant inchangé');
    assert((await c.get('/api/compta/export?activityId=' + A + '&format=journal&from=' + FROM + '&to=' + TO)).text.includes('Total;'), 'export Journal existant inchangé');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
