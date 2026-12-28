// Test fonctionnel HTTP : T10, plusieurs justificatifs par saisie (ajout, liste, lecture, remplacement, retrait), plafond de nombre, types / taille / en-tête magique, mois verrouillé (ajout seul),
// saisie annulée, invité en lecture seule (T07), isolation, ancienne route à un fichier, noms de fichier assainis, export du compte (Loi 25), cascade, migration idempotente d'une base à un fichier par saisie.
// Usage : node test/fonctionnel-compta-justificatifs.js
const { startServer, makeCounter, newUser, client } = require('./fonctionnel-lib');
const path = require('path');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const T = makeCounter(); const assert = T.assert;

const durl = (mime, buf) => `data:${mime};base64,${Buffer.from(buf).toString('base64')}`;
const pdf = (txt) => Buffer.from('%PDF-1.4\n% ' + txt + '\ntrailer<<>>\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]);

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'jus1'), o = await newUser(s.base, 'jus2'), vw = await newUser(s.base, 'jus3');
    const c = u.c, A = u.activityId, A2 = (await c.post('/api/activities', { name: 'Seconde' })).body.id, B = o.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true }); await c.put('/api/activities/' + A2, { userId: u.id, comptaOn: true }); await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const body = (a, b) => Object.assign({ activityId: a }, b);
    const lst = (cl, a, id) => cl.get(`/api/compta/entries/${id}/receipts?activityId=${a}`);
    const add = (cl, a, id, mime, buf, name) => cl.post(`/api/compta/entries/${id}/receipts`, body(a, { dataUrl: durl(mime, buf), fileName: name || 'f.pdf', mimeType: mime }));
    const one = (cl, a, rid) => cl.get(`/api/compta/receipts/${rid}?activityId=${a}`);
    const rep = (cl, a, rid, mime, buf, name) => cl.put(`/api/compta/receipts/${rid}`, body(a, { dataUrl: durl(mime, buf), fileName: name || 'f.pdf', mimeType: mime }));
    const del = (cl, a, rid) => cl.del(`/api/compta/receipts/${rid}?activityId=${a}`);
    const mk = (extra) => c.post('/api/compta/entries', body(A, Object.assign({ type: 'ach', date: '2026-03-10', supplier: 'Papeterie', category: '6400', amount: 2000, taxMode: 'detaxe', paid: false }, extra))).then((r) => r.body);
    const e1 = await mk();
    assert(e1.receipt === false && e1.receiptFile === null && Array.isArray(e1.receipts) && e1.receipts.length === 0, 'saisie sans fichier : sans facture, liste vide');
    assert((await lst(c, A, e1.id)).body.receipts.length === 0, 'liste vide au départ');

    // Ajout de 3 fichiers, liste, contenu exact
    const P1 = pdf('un'), P2 = pdf('deux'), P3 = pdf('trois');
    const a1 = await add(c, A, e1.id, 'application/pdf', P1, 'un.pdf'), a2 = await add(c, A, e1.id, 'application/pdf', P2, 'deux.pdf'), a3 = await add(c, A, e1.id, 'application/pdf', P3, 'trois.pdf');
    assert(a1.status === 200 && a3.status === 200 && a3.body.receipts.length === 3 && a3.body.receipt === true, 'trois fichiers ajoutés à la même saisie');
    const L = (await lst(c, A, e1.id)).body;
    assert(L.receipts.map((r) => r.fileName).join() === 'un.pdf,deux.pdf,trois.pdf' && L.max === 10 && L.receipts.every((r) => r.id > 0 && r.mimeType === 'application/pdf' && r.size > 0 && r.createdAt && !('data' in r) && !('dataUrl' in r)), 'liste : id, nom, type, taille, date, sans contenu, par ordre d’ajout');
    const ids = L.receipts.map((r) => r.id);
    const g2 = await one(c, A, ids[1]);
    assert(g2.status === 200 && g2.text === P2.toString('utf8') && g2.headers.get('content-type') === 'application/pdf' && /^inline;/.test(g2.headers.get('content-disposition')) && g2.headers.get('x-content-type-options') === 'nosniff' && /no-store/.test(g2.headers.get('cache-control')), 'lecture par id : contenu exact, en-têtes sûrs');
    const jl = (await c.get(`/api/compta/journal?activityId=${A}&month=2026-03`)).body.entries.find((e) => e.id === e1.id);
    assert(jl.receipt === true && jl.receiptFile.fileName === 'un.pdf' && jl.receipts.length === 3, 'journal : receipt booléen et receiptFile = premier fichier (sémantique d’avant), liste en plus');
    assert((await c.get(`/api/compta/export?activityId=${A}&format=csv&from=2026-03-01&to=2026-03-31`)).text.includes(';Jointe;'), 'export CSV : colonne Facture inchangée (Jointe), peu importe le nombre');

    // Ancienne route à un fichier : le premier
    const og = await c.get(`/api/compta/entries/${e1.id}/receipt?activityId=${A}`);
    assert(og.status === 200 && og.text === P1.toString('utf8'), 'ancienne route GET : premier justificatif');
    const op = await c.put(`/api/compta/entries/${e1.id}/receipt`, body(A, { dataUrl: durl('image/png', PNG), fileName: 'ancien.png', mimeType: 'image/png' }));
    assert(op.status === 200 && op.body.receipts.length === 3 && op.body.receiptFile.fileName === 'ancien.png' && (await lst(c, A, e1.id)).body.receipts[1].fileName === 'deux.pdf', 'ancienne route PUT : remplace le premier, les autres intacts');
    const od = await c.del(`/api/compta/entries/${e1.id}/receipt?activityId=${A}`);
    assert(od.status === 200 && od.body.receipts.length === 2 && od.body.receiptFile.fileName === 'deux.pdf', 'ancienne route DELETE : retire le premier');
    const eSolo = await mk({ supplier: 'Solo' });
    assert((await c.put(`/api/compta/entries/${eSolo.id}/receipt`, body(A, { dataUrl: durl('application/pdf', P1), fileName: 'solo.pdf', mimeType: 'application/pdf' }))).body.receipts.length === 1 && (await c.put(`/api/compta/entries/${eSolo.id}/receipt`, body(A, { dataUrl: durl('application/pdf', P2), fileName: 'solo2.pdf', mimeType: 'application/pdf' }))).body.receipts.length === 1, 'ancienne route PUT sur une saisie à un fichier : remplace (toujours un seul)');

    // Plafond de nombre
    const e2 = await mk({ supplier: 'Plafond' });
    for (let i = 0; i < 10; i++) assert((await add(c, A, e2.id, 'application/pdf', pdf('p' + i), 'p' + i + '.pdf')).status === 200 || i > 9, 'ajout ' + (i + 1) + ' sur 10');
    const pl = await add(c, A, e2.id, 'application/pdf', pdf('onze'), 'onze.pdf');
    assert(pl.status === 409 && pl.body.code === 'justificatifs_plafond' && /10/.test(pl.body.error) && (await lst(c, A, e2.id)).body.receipts.length === 10, 'onzième fichier : 409 plafond, rien d’ajouté');
    const conc = await Promise.all([1, 2, 3].map((i) => add(c, A, e1.id, 'application/pdf', pdf('c' + i), 'c' + i + '.pdf')));
    assert(conc.every((r) => r.status === 200) && (await lst(c, A, e1.id)).body.receipts.length === 5, 'concurrence : trois ajouts simultanés, tous enregistrés');

    // Types, signature, taille, forme : refus par fichier, les autres restent
    const nb = (await lst(c, A, e1.id)).body.receipts.length;
    for (const [m, b, n, lab] of [['image/svg+xml', Buffer.from('<svg/>'), 'x.svg', 'SVG'], ['text/html', Buffer.from('<script>alert(1)</script>'), 'x.html', 'HTML'], ['application/x-msdownload', Buffer.from('MZ\x90\x00'), 'x.exe', 'exe'], ['image/gif', Buffer.from('GIF89a......'), 'x.gif', 'GIF']]) {
      const r = await add(c, A, e1.id, m, b, n); assert(r.status === 400 && r.body.code === 'justificatif_type' && /accepté/.test(r.body.error), 'type refusé : ' + lab);
    }
    const sg = await add(c, A, e1.id, 'application/pdf', Buffer.from('<html>pas un pdf</html>'), 'faux.pdf');
    assert(sg.status === 400 && sg.body.code === 'justificatif_signature' && (await add(c, A, e1.id, 'image/png', JPG, 'x.png')).status === 400, 'en-tête magique incohérent refusé');
    const big = await add(c, A, e1.id, 'application/pdf', Buffer.concat([P1, Buffer.alloc(5 * 1024 * 1024 + 10, 32)]), 'gros.pdf');
    assert(big.status === 400 && /lourd/.test(big.body.error), 'plus de 5 Mo : 400');
    assert((await c.post(`/api/compta/entries/${e1.id}/receipts`, body(A, { dataUrl: 'nope', fileName: 'x', mimeType: 'application/pdf' }))).status === 400 && (await c.post(`/api/compta/entries/${e1.id}/receipts`, body(A, {}))).status === 400, 'corps invalide ou vide : 400');
    assert((await rep(c, A, ids[1], 'image/gif', Buffer.from('GIF89a......'))).status === 400 && (await one(c, A, ids[1])).text === P2.toString('utf8'), 'remplacement refusé (type) : le fichier conservé est intact');
    assert((await lst(c, A, e1.id)).body.receipts.length === nb, 'les refus n’ajoutent rien (un échec n’annule pas les réussites : chaque fichier est une requête distincte)');
    assert((await add(c, A, e1.id, 'image/jpeg', JPG, 'ok.jpg')).status === 200, 'un fichier valide passe après les refus');

    // Noms assainis
    const bad = await add(c, A, e1.id, 'application/pdf', pdf('inj'), '../../etc/passwd\r\n<script>alert(1)</script>.pdf');
    const inj = bad.status === 200 ? bad.body.receipts[bad.body.receipts.length - 1] : null;
    assert(inj && !/[\r\n\\/]/.test(inj.fileName), 'nom de fichier : retours à la ligne et barres retirés');
    const gi = await one(c, A, inj.id);
    assert(!/[\r\n]/.test(gi.headers.get('content-disposition')) && !/\.\.\//.test(gi.headers.get('content-disposition')) && !/<|>/.test(gi.headers.get('content-disposition').split('filename*=')[0]), 'en-tête Content-Disposition sûr');

    // Remplacer / retirer (mois ouvert)
    const rr = await rep(c, A, ids[2], 'image/png', PNG, 'remplace.png');
    assert(rr.status === 200 && (await one(c, A, ids[2])).headers.get('content-type') === 'image/png' && (await lst(c, A, e1.id)).body.receipts.find((r) => r.id === ids[2]).fileName === 'remplace.png', 'remplacer : même id, nouveau contenu');
    const rd = await del(c, A, ids[2]);
    assert(rd.status === 200 && (await one(c, A, ids[2])).status === 404 && (await del(c, A, ids[2])).status === 404, 'retirer : fichier effacé, second retrait 404');

    // Mois verrouillé : ajout seul
    const e3 = await mk({ date: '2026-04-05', supplier: 'Avril' });
    await add(c, A, e3.id, 'application/pdf', P1, 'avant.pdf');
    const l3 = (await lst(c, A, e3.id)).body.receipts;
    assert((await c.put('/api/compta/months/2026-04/lock', body(A, { locked: true }))).status === 200, 'avril verrouillé');
    const la = await add(c, A, e3.id, 'application/pdf', P2, 'retard.pdf');
    assert(la.status === 200 && la.body.receipts.length === 2, 'mois verrouillé : ajout permis');
    const lr = await rep(c, A, l3[0].id, 'application/pdf', P3, 'x.pdf'), ld = await del(c, A, l3[0].id);
    assert(lr.status === 409 && ld.status === 409 && lr.body.code === 'mois_verrouille' && /seulement ajouter/.test(lr.body.error) && (await one(c, A, l3[0].id)).text === P1.toString('utf8'), 'mois verrouillé : remplacer / retirer = 409 avec message clair, fichier intact');
    assert((await c.put(`/api/compta/entries/${e3.id}/receipt`, body(A, { dataUrl: durl('application/pdf', P3), fileName: 'x.pdf', mimeType: 'application/pdf' }))).status === 409 && (await c.del(`/api/compta/entries/${e3.id}/receipt?activityId=${A}`)).status === 409, 'ancienne route : même refus dans un mois verrouillé');
    // Saisie annulée : consultable, plus modifiable
    const ca = await c.post(`/api/compta/entries/${e3.id}/cancel`, body(A, {}));
    assert(ca.status === 200 && ca.body.receipts.length === 2 && (await one(c, A, l3[0].id)).status === 200, 'saisie annulée : garde ses justificatifs');
    assert((await add(c, A, e3.id, 'application/pdf', P3)).status === 409 && (await rep(c, A, l3[0].id, 'application/pdf', P3)).status === 409 && (await del(c, A, l3[0].id)).status === 409, 'saisie annulée : ni ajout, ni remplacement, ni retrait');
    await c.put('/api/compta/months/2026-04/lock', body(A, { locked: false }));
    // Autres types
    const enc = (await c.post('/api/compta/entries', body(A, { type: 'enc', date: '2026-03-10', card: 100, cash: 0 }))).body;
    assert((await add(c, A, enc.id, 'application/pdf', P1)).status === 400, 'un encaissement ne porte pas de justificatif');

    // Isolation
    assert((await add(c, A2, e1.id, 'application/pdf', P1)).status === 404 && (await lst(c, A2, e1.id)).status === 404 && (await one(c, A2, ids[1])).status === 404 && (await rep(c, A2, ids[1], 'application/pdf', P1)).status === 404 && (await del(c, A2, ids[1])).status === 404, 'autre activité du même compte : 404 partout');
    assert((await one(o.c, A, ids[1])).status === 403 && (await add(o.c, A, e1.id, 'application/pdf', P1)).status === 403 && (await del(o.c, A, ids[1])).status === 403, 'autre compte, activité d’autrui : 403');
    assert((await one(o.c, B, ids[1])).status === 404 && (await lst(o.c, B, e1.id)).status === 404 && (await rep(o.c, B, ids[1], 'application/pdf', P1)).status === 404 && (await del(o.c, B, ids[1])).status === 404, 'autre compte, sa propre activité : justificatif d’autrui introuvable (404)');
    assert((await client(s.base).get(`/api/compta/receipts/${ids[1]}?activityId=${A}`)).status === 401 && (await client(s.base).post(`/api/compta/entries/${e1.id}/receipts`, body(A, {}))).status === 401, 'sans session : 401');
    assert((await one(c, A, 'abc')).status === 400 && (await one(c, A, 999999)).status === 404 && (await lst(c, A, 'abc')).status === 400, 'identifiant invalide 400, inconnu 404');

    // Invité comptable (T07) : lecture seule
    assert((await c.post('/api/compta/access', { activityId: A, viewer: 'Testjus3' })).status === 201, 'invité comptable ajouté');
    const V = vw.c;
    assert((await lst(V, A, e1.id)).status === 200 && (await one(V, A, ids[1])).status === 200 && (await one(V, A, ids[1])).text === P2.toString('utf8'), 'invité : liste et lecture OK');
    assert((await add(V, A, e1.id, 'application/pdf', P1)).status === 403 && (await rep(V, A, ids[1], 'application/pdf', P1)).status === 403 && (await del(V, A, ids[1])).status === 403, 'invité : ajout, remplacement, retrait = 403');

    // Export du compte (Loi 25) et cascade
    const z = await newUser(s.base, 'jus4'), ZA = z.activityId;
    await z.c.put('/api/activities/' + ZA, { userId: z.id, comptaOn: true });
    const ze = (await z.c.post('/api/compta/entries', body(ZA, { type: 'ach', date: '2026-03-10', supplier: 'Export', category: '6400', amount: 100, taxMode: 'detaxe', paid: false }))).body;
    await add(z.c, ZA, ze.id, 'application/pdf', P1, 'a.pdf'); await add(z.c, ZA, ze.id, 'image/png', PNG, 'b.png');
    await z.c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const xr = (await z.c.get('/api/profile/export')).body.compta.receipts;
    assert(xr.length === 2 && xr.every((r) => r.entryId === ze.id && r.activityId === ZA && r.fileName && r.mimeType && r.size && r.createdAt) && Buffer.from(xr[0].dataBase64, 'base64').equals(P1) && Buffer.from(xr[1].dataBase64, 'base64').equals(PNG), 'export du compte : tous les fichiers en base64, anciens champs conservés');
    const dbc = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    assert(dbc.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE userId = ?').get(z.id).n === 2, 'deux fichiers en base');
    assert((await z.c.del('/api/profile/' + z.id, { pin: 'Xk9#Longue-2026!' })).status === 200 && dbc.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE userId = ?').get(z.id).n === 0, 'suppression du compte : justificatifs effacés');
    const A3 = (await c.post('/api/activities', { name: 'Éphémère' })).body.id; await c.put('/api/activities/' + A3, { userId: u.id, comptaOn: true });
    const n3 = (await c.post('/api/compta/entries', body(A3, { type: 'ach', date: '2026-03-10', supplier: 'Cascade', category: '6400', amount: 100, taxMode: 'detaxe', paid: false }))).body.id; await add(c, A3, n3, 'application/pdf', P1);
    const before = dbc.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE activityId = ?').get(A3).n;
    assert(before === 1 && (await c.del('/api/activities/' + A3)).status < 300 && dbc.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE activityId = ?').get(A3).n === 0, 'suppression de l’activité : ses justificatifs effacés');
    assert(dbc.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE userId = ?').get(o.id).n === 0, 'aucun justificatif d’un autre compte touché');
    dbc.close();

    // Migration : base d'avant (un fichier par saisie, clé unique) rouverte 2 fois
    s.child.kill(); await new Promise((r) => setTimeout(r, 300));
    const db2 = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    const u2 = db2.prepare('SELECT id FROM users WHERE id = ?').get(u.id), act = db2.prepare('SELECT id FROM activities WHERE ownerId = ? LIMIT 1').get(u.id);
    db2.exec('DROP TABLE compta_receipts');
    db2.exec(`CREATE TABLE compta_receipts (userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE, entryId INTEGER NOT NULL REFERENCES compta_entries(id) ON DELETE CASCADE, fileName TEXT NOT NULL, mimeType TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, createdAt TEXT NOT NULL, PRIMARY KEY (userId, activityId, entryId))`);
    const ent = db2.prepare('SELECT id, activityId FROM compta_entries WHERE userId = ? ORDER BY id LIMIT 2').all(u.id);
    assert(u2 && act && ent.length === 2, 'base d’origine : saisies présentes');
    const OLD = pdf('ancien');
    db2.prepare('INSERT INTO compta_receipts VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(u.id, ent[0].activityId, ent[0].id, 'ancien.pdf', 'application/pdf', OLD.length, OLD, '2026-01-01T00:00:00.000Z');
    db2.prepare('INSERT INTO compta_receipts VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(u.id, ent[1].activityId, ent[1].id, 'ancien2.pdf', 'application/pdf', OLD.length, OLD, '2026-01-02T00:00:00.000Z');
    db2.close();
    const boot = () => spawnSync('node', ['-e', "require('./server/lib/compta'); process.exit(0)"], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { NOESIS_DATA_DIR: s.dir }), encoding: 'utf8' });
    const b1 = boot(), b2 = boot();
    assert(b1.status === 0 && b2.status === 0, 'migration : deux démarrages sans erreur (idempotente) ' + (b1.stderr || '') + (b2.stderr || ''));
    const db3 = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    const rows = db3.prepare('SELECT id, entryId, fileName, size, data, createdAt FROM compta_receipts ORDER BY id').all();
    assert(db3.prepare('PRAGMA table_info(compta_receipts)').all().some((x) => x.name === 'id') && rows.length === 2 && rows[0].entryId === ent[0].id && rows[0].fileName === 'ancien.pdf' && Buffer.from(rows[0].data).equals(OLD) && rows[1].createdAt === '2026-01-02T00:00:00.000Z', 'migration : justificatifs existants conservés (contenu, nom, date)');
    db3.prepare('INSERT INTO compta_receipts (userId, activityId, entryId, fileName, mimeType, size, data, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(u.id, ent[0].activityId, ent[0].id, 'second.pdf', 'application/pdf', 1, Buffer.from('%PDF-'), 'x');
    assert(db3.prepare('SELECT COUNT(*) AS n FROM compta_receipts WHERE entryId = ?').get(ent[0].id).n === 2 && !db3.prepare("SELECT name FROM sqlite_master WHERE name = 'compta_receipts_new'").get(), 'après migration : plusieurs fichiers par saisie possibles, aucune table temporaire');
    db3.close();
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
