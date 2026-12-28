// Test fonctionnel HTTP : T15, pièce jointe d'une facture ou d'une soumission (UN fichier par document, mêmes contrôles que les justificatifs). Joindre / lire / remplacer / retirer, types, taille,
// en-tête magique, noms assainis, en-têtes sûrs, états (brouillon, émise, mois verrouillé, annulée, soumission acceptée / refusée / expirée), isolation, 403, invité T07, export du profil,
// dossier de fin d'année (index sans contenu), cascade, migration idempotente, concurrence, sorties sans pièce jointe inchangées.
// Usage : node test/fonctionnel-compta-docfiles.js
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
    const u = await newUser(s.base, 'df1'), o = await newUser(s.base, 'df2'), vw = await newUser(s.base, 'df3'), ti = await newUser(s.base, 'df4');
    const c = u.c, A = u.activityId, A2 = (await c.post('/api/activities', { name: 'Seconde' })).body.id, B = o.activityId;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true }); await c.put('/api/activities/' + A2, { userId: u.id, comptaOn: true }); await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const body = (a, b) => Object.assign({ activityId: a }, b);
    const put = (cl, a, id, mime, buf, name) => cl.put(`/api/compta/documents/${id}/fichier`, body(a, { dataUrl: durl(mime, buf), fileName: name || 'p.pdf', mimeType: mime }));
    const getF = (cl, a, id) => cl.get(`/api/compta/documents/${id}/fichier?activityId=${a}`);
    const inf = (cl, a, id) => cl.get(`/api/compta/documents/${id}/fichier/info?activityId=${a}`);
    const rm = (cl, a, id) => cl.del(`/api/compta/documents/${id}/fichier?activityId=${a}`);
    const cli = (await c.post('/api/compta/clients', body(A, { name: 'Client PJ' }))).body;
    const lines = [{ description: 'Service', qty: 2, unit: 5000 }];
    const mkInv = (date, act, cid) => c.post('/api/compta/factures', body(act || A, { clientId: cid || cli.id, date: date || '2026-03-10', dueDate: '2026-04-10', taxMode: 'detaxe', notes: '', lines })).then((r) => r.body);
    const mkQuo = (due) => c.post('/api/compta/soumissions', body(A, { clientId: cli.id, date: '2025-02-01', dueDate: due || '2099-01-01', taxMode: 'detaxe', notes: '', lines })).then((r) => r.body);
    const issue = (id) => c.post(`/api/compta/factures/${id}/emettre`, body(A, {}));

    // Sorties sans pièce jointe : aucun champ de plus
    const d1 = await mkInv();
    assert(!('attachment' in d1) && !('hasAttachment' in d1), 'facture sans pièce jointe : aucun champ ajouté (création)');
    assert(!('attachment' in (await c.get(`/api/compta/factures?activityId=${A}`)).body[0]) && !('attachment' in (await c.get(`/api/compta/factures/${d1.id}?activityId=${A}`)).body), 'listes et détail sans pièce jointe : identiques à avant');
    const i0 = (await inf(c, A, d1.id)).body;
    assert(i0.attachment === null && i0.canAdd === true && i0.canChange === true && i0.reason === null, 'info : aucun fichier, droits complets sur un brouillon');
    assert((await getF(c, A, d1.id)).status === 404, 'lecture sans fichier : 404');

    // Brouillon : ajout, lecture exacte, remplacement (le 2e envoi remplace), retrait
    const P1 = pdf('un'), P2 = pdf('deux');
    const p1 = await put(c, A, d1.id, 'application/pdf', P1, 'devis.pdf');
    assert(p1.status === 200 && p1.body.attachment.fileName === 'devis.pdf' && p1.body.attachment.mimeType === 'application/pdf' && p1.body.attachment.size === P1.length && !JSON.stringify(p1.body).includes('JVBER'), 'brouillon : fichier joint, métadonnées sans contenu');
    const g = await getF(c, A, d1.id);
    assert(g.status === 200 && g.text === P1.toString('utf8') && g.headers.get('content-type') === 'application/pdf' && /^inline;/.test(g.headers.get('content-disposition')) && g.headers.get('x-content-type-options') === 'nosniff' && /no-store/.test(g.headers.get('cache-control')), 'lecture : contenu exact, en-têtes sûrs (type liste blanche, nosniff, no-store, inline)');
    const det = (await c.get(`/api/compta/factures/${d1.id}?activityId=${A}`)).body;
    assert(det.attachment && det.attachment.fileName === 'devis.pdf' && det.attachment.size === P1.length && !('data' in det.attachment) && (await c.get(`/api/compta/factures?activityId=${A}`)).body[0].attachment.fileName === 'devis.pdf', 'détail et liste : champ attachment {fileName, mimeType, size}');
    const p2 = await put(c, A, d1.id, 'image/png', PNG, 'photo.png');
    assert(p2.status === 200 && p2.body.attachment.fileName === 'photo.png', '2e envoi : remplace');
    const gp = await getF(c, A, d1.id);
    assert(gp.headers.get('content-type') === 'image/png' && /sandbox/.test(gp.headers.get('content-security-policy') || '') && Buffer.from(await (await fetch(s.base + `/api/compta/documents/${d1.id}/fichier?activityId=${A}`, { headers: { Cookie: '' } })).arrayBuffer()).length < 400, 'image : CSP sandbox ; sans session, pas de contenu');
    const dbc = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    assert(dbc.prepare('SELECT COUNT(*) AS n FROM compta_doc_files WHERE docId = ?').get(d1.id).n === 1, 'un seul fichier par document en base');
    const conc = await Promise.all([1, 2, 3, 4].map((i) => put(c, A, d1.id, 'application/pdf', pdf('c' + i), 'c' + i + '.pdf')));
    assert(conc.every((r) => r.status === 200) && dbc.prepare('SELECT COUNT(*) AS n FROM compta_doc_files WHERE docId = ?').get(d1.id).n === 1, 'concurrence : 4 envois simultanés, un seul fichier final');
    assert((await put(c, A, d1.id, 'application/pdf', P2, 'deux.pdf')).status === 200 && (await getF(c, A, d1.id)).text === P2.toString('utf8'), 'dernier envoi = contenu exact');

    // Refus : types, signature, taille, noms
    const refus = async (mime, buf, name, code, lab) => { const r = await put(c, A, d1.id, mime, buf, name); assert(r.status === 400 && (!code || r.body.code === code), 'refusé : ' + lab + ' (' + r.status + ')'); };
    await refus('application/x-msdownload', Buffer.from('MZ\x90\x00....'), 'x.exe', 'justificatif_type', 'exe');
    await refus('image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'x.svg', 'justificatif_type', 'SVG');
    await refus('text/html', Buffer.from('<script>alert(1)</script>'), 'x.html', 'justificatif_type', 'HTML');
    await refus('application/x-php', Buffer.from('<?php echo 1;'), 'x.php', 'justificatif_type', 'PHP');
    await refus('application/pdf', Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(40)]), 'zip.pdf', 'justificatif_signature', 'ZIP renommé .pdf');
    await refus('application/pdf', PNG, 'png.pdf', 'justificatif_signature', 'PNG renommé .pdf');
    await refus('image/png', JPG, 'x.png', 'justificatif_signature', 'en-tête magique incohérent');
    const big = await put(c, A, d1.id, 'application/pdf', Buffer.concat([P1, Buffer.alloc(5 * 1024 * 1024 + 10, 32)]), 'gros.pdf');
    assert(big.status === 400 && /lourd/.test(big.body.error), 'plus de 5 Mo : refusé');
    assert((await c.put(`/api/compta/documents/${d1.id}/fichier`, body(A, { dataUrl: 'nope', fileName: 'x', mimeType: 'application/pdf' }))).status === 400 && (await c.put(`/api/compta/documents/${d1.id}/fichier`, body(A, {}))).status === 400, 'corps invalide ou vide : 400');
    assert((await getF(c, A, d1.id)).text === P2.toString('utf8'), 'les refus laissent le fichier conservé intact');
    const hn = '../../etc/passwd\r\nX-Evil: 1<script>alert(1)</script>é' + 'x'.repeat(300) + '.pdf';
    const hr = await put(c, A, d1.id, 'application/pdf', P1, hn), hg = await getF(c, A, d1.id), cd = hg.headers.get('content-disposition') || '';
    assert(hr.status === 200 && hr.body.attachment.fileName.length <= 120 && !/[\r\n\/\\]/.test(hr.body.attachment.fileName) && !/[\r\n]/.test(cd) && !hg.headers.get('x-evil') && /filename="[A-Za-z0-9._-]*"/.test(cd), 'nom hostile : assaini (stocké et en-tête)');
    assert((await put(c, A, d1.id, 'application/pdf', P1, 'Facture été – 日本語.pdf')).status === 200 && /filename\*=UTF-8''/.test((await getF(c, A, d1.id)).headers.get('content-disposition')), 'nom unicode accepté, en-tête encodé');

    // Retrait, puis suppression d'un brouillon (cascade)
    const r1 = await rm(c, A, d1.id);
    assert(r1.status === 200 && r1.body.attachment === null && (await getF(c, A, d1.id)).status === 404 && (await rm(c, A, d1.id)).status === 404, 'retrait : fichier supprimé, 2e retrait 404');
    await put(c, A, d1.id, 'application/pdf', P1, 'a.pdf');
    assert((await c.del(`/api/compta/factures/${d1.id}?activityId=${A}`)).status === 200 && dbc.prepare('SELECT COUNT(*) AS n FROM compta_doc_files WHERE docId = ?').get(d1.id).n === 0, 'brouillon supprimé : fichier supprimé');

    // Facture émise : ajout, remplacement et retrait tant que le mois n'est pas verrouillé ; mois verrouillé : ajout seul
    const d2 = await mkInv('2026-03-12'); assert((await issue(d2.id)).status === 200, 'facture émise');
    assert((await put(c, A, d2.id, 'application/pdf', P1, 'e1.pdf')).status === 200 && (await put(c, A, d2.id, 'application/pdf', P2, 'e2.pdf')).status === 200 && (await getF(c, A, d2.id)).text === P2.toString('utf8'), 'émise, mois ouvert : ajout et remplacement');
    assert((await c.get(`/api/compta/factures/${d2.id}?activityId=${A}`)).body.attachment.fileName === 'e2.pdf', 'détail d’une facture émise : attachment');
    const d3 = await mkInv('2026-03-14'); await issue(d3.id);
    await c.put('/api/compta/months/2026-03/lock', body(A, { locked: true }));
    const il = (await inf(c, A, d2.id)).body;
    assert(il.canAdd === true && il.canChange === false && il.reason === 'mois_verrouille', 'info : mois verrouillé = ajout seul');
    const lr = await put(c, A, d2.id, 'application/pdf', P1, 'e3.pdf'), ld = await rm(c, A, d2.id);
    assert(lr.status === 409 && lr.body.code === 'mois_verrouille' && /Mois verrouillé|mois est verrouillé/.test(lr.body.error) && ld.status === 409 && ld.body.code === 'mois_verrouille' && (await getF(c, A, d2.id)).text === P2.toString('utf8'), 'mois verrouillé : remplacer et retirer = 409, fichier intact');
    assert((await put(c, A, d3.id, 'application/pdf', P1, 'tard.pdf')).status === 200 && (await getF(c, A, d3.id)).text === P1.toString('utf8'), 'mois verrouillé : ajout accepté sur une facture sans fichier');
    assert((await put(c, A, d3.id, 'application/pdf', P2, 'tard2.pdf')).status === 409, 'mois verrouillé : un 2e envoi (remplacement) est refusé');
    await c.put('/api/compta/months/2026-03/lock', body(A, { locked: false }));
    assert((await put(c, A, d2.id, 'application/pdf', P1, 'e3.pdf')).status === 200 && (await rm(c, A, d3.id)).status === 200, 'mois déverrouillé : remplacer et retirer de nouveau permis');

    // Facture annulée : lecture seule, fichier lisible
    await put(c, A, d3.id, 'application/pdf', P2, 'avant.pdf');
    assert((await c.post(`/api/compta/factures/${d3.id}/annuler`, body(A, {}))).status === 200, 'facture annulée');
    const ca = await put(c, A, d3.id, 'application/pdf', P1, 'x.pdf'), cr = await rm(c, A, d3.id), ci = (await inf(c, A, d3.id)).body;
    assert(ca.status === 409 && ca.body.code === 'document_lecture_seule' && cr.status === 409 && (await getF(c, A, d3.id)).text === P2.toString('utf8') && ci.reason === 'lecture_seule' && ci.canAdd === false && ci.canChange === false, 'annulée : écritures 409, lecture OK, info lecture seule');
    const d4 = await mkInv('2026-03-20'); await issue(d4.id); await c.post(`/api/compta/factures/${d4.id}/annuler`, body(A, {}));
    assert((await put(c, A, d4.id, 'application/pdf', P1, 'x.pdf')).status === 409, 'annulée sans fichier : ajout refusé');

    // Soumissions
    const q1 = await mkQuo();
    assert(!('attachment' in q1) && (await put(c, A, q1.id, 'application/pdf', P1, 'soum.pdf')).status === 200 && (await put(c, A, q1.id, 'image/jpeg', JPG, 'soum.jpg')).status === 200 && (await getF(c, A, q1.id)).headers.get('content-type') === 'image/jpeg', 'soumission envoyée : joindre, remplacer, lire');
    assert((await c.get(`/api/compta/soumissions?activityId=${A}`)).body.find((x) => x.id === q1.id).attachment.fileName === 'soum.jpg', 'liste des soumissions : attachment');
    assert((await rm(c, A, q1.id)).status === 200, 'soumission : retrait libre');
    await put(c, A, q1.id, 'application/pdf', P1, 'soum.pdf');
    const q2 = await mkQuo(); await put(c, A, q2.id, 'application/pdf', P2, 'acc.pdf');
    await c.post(`/api/compta/soumissions/${q2.id}/statut`, body(A, { status: 'acceptee' }));
    assert((await put(c, A, q2.id, 'application/pdf', P1, 'x.pdf')).status === 409 && (await rm(c, A, q2.id)).status === 409 && (await getF(c, A, q2.id)).text === P2.toString('utf8'), 'soumission acceptée : lecture seule');
    const q3 = await mkQuo(); await put(c, A, q3.id, 'application/pdf', P2, 'ref.pdf');
    await c.post(`/api/compta/soumissions/${q3.id}/statut`, body(A, { status: 'refusee' }));
    assert((await put(c, A, q3.id, 'application/pdf', P1, 'x.pdf')).status === 409 && (await rm(c, A, q3.id)).status === 409 && (await getF(c, A, q3.id)).status === 200, 'soumission refusée : lecture seule, lisible');
    const q4 = await mkQuo('2025-03-01'); const q4s = (await c.get(`/api/compta/soumissions?activityId=${A}`)).body.find((x) => x.id === q4.id);
    assert(q4s.status === 'expiree' && (await put(c, A, q4.id, 'application/pdf', P1, 'x.pdf')).status === 409, 'soumission expirée : lecture seule');
    // Transformation en facture : le fichier n'est PAS copié
    const tf = await c.post(`/api/compta/soumissions/${q1.id}/facturer`, body(A, {}));
    assert(tf.status === 200 && !('attachment' in tf.body.invoice) && (await getF(c, A, tf.body.invoice.id)).status === 404 && (await getF(c, A, q1.id)).status === 200, 'soumission transformée : le fichier reste sur la soumission, non copié sur la facture');

    // Pas dans la page imprimable, ni dans le courriel (simulé)
    const pg = await c.get(`/api/compta/factures/${d2.id}/pdf?activityId=${A}`);
    assert(pg.status === 200 && !pg.text.includes('e3.pdf') && !pg.text.includes('%PDF-1.4'), 'page imprimable : sans la pièce jointe');

    // Isolation, 403, identifiants
    assert((await getF(o.c, B, d2.id)).status === 404 && (await put(o.c, B, d2.id, 'application/pdf', P1)).status === 404 && (await rm(o.c, B, d2.id)).status === 404 && (await inf(o.c, B, d2.id)).status === 404, 'autre compte : document introuvable (404)');
    assert((await getF(c, A2, d2.id)).status === 404 && (await put(c, A2, d2.id, 'application/pdf', P1)).status === 404 && (await rm(c, A2, d2.id)).status === 404, 'autre activité du même compte : 404');
    assert((await getF(c, A, 'abc')).status === 400 && (await getF(c, A, 999999)).status === 404 && (await put(c, A, 'x', 'application/pdf', P1)).status === 400, 'identifiant invalide 400, inconnu 404');
    assert((await getF(ti.c, A, d2.id)).status === 403 && (await put(ti.c, A, d2.id, 'application/pdf', P1)).status === 403, 'activité non accessible à ce compte (ou sans Comptabilité) : 403');
    await c.put('/api/activities/' + A2, { userId: u.id, comptaOn: false });
    assert((await getF(c, A2, d2.id)).status === 403 && (await put(c, A2, d2.id, 'application/pdf', P1)).status === 403, 'Comptabilité éteinte sur l’activité : 403 code compta_off');
    assert((await client(s.base).get(`/api/compta/documents/${d2.id}/fichier?activityId=${A}`)).status === 401, 'sans session : 401');
    const ids = []; for (let i = 1; i < 40; i++) { const r = await getF(o.c, B, i); ids.push(r.status); } assert(ids.every((x) => x === 404), 'énumération des identifiants depuis un autre compte : toujours 404');

    // Invité comptable (T07)
    assert((await c.post('/api/compta/access', { activityId: A, viewer: 'Testdf3' })).status === 201, 'invité comptable ajouté');
    const V = vw.c, vi = await inf(V, A, d2.id);
    assert((await getF(V, A, d2.id)).status === 200 && vi.status === 200 && vi.body.attachment.fileName === 'e3.pdf' && (await V.get(`/api/compta/factures/${d2.id}?activityId=${A}`)).body.attachment, 'invité : lecture (fichier, info, détail) OK');
    const vp = await put(V, A, d2.id, 'application/pdf', P1), vd = await rm(V, A, d2.id);
    assert(vp.status === 403 && vp.body.code === 'compta_lecture_seule' && vd.status === 403 && vd.body.code === 'compta_lecture_seule', 'invité : joindre et retirer = 403 compta_lecture_seule');

    // Dossier de fin d'année : index des pièces jointes, sans contenu
    const ye = await c.get(`/api/compta/year-end?activityId=${A}&year=2026&format=csv`);
    assert(ye.status === 200 && ye.text.includes('e3.pdf') && ye.text.includes('Facture F-2026-001') && ye.text.includes(`/api/compta/documents/${d2.id}/fichier?activityId=${A}`) && !ye.text.includes('%PDF-1.4'), 'dossier de fin d’année (CSV) : pièce jointe listée (nom, document, lien), sans contenu');
    const yh = await c.get(`/api/compta/year-end?activityId=${A}&year=2026`);
    assert(yh.status === 200 && yh.text.includes('e3.pdf') && !yh.text.includes('%PDF-1.4'), 'dossier de fin d’année (HTML) : pièce jointe listée');

    // Export du profil, suppression de compte / d'activité
    const z = await newUser(s.base, 'df5'), ZA = z.activityId;
    await z.c.put('/api/activities/' + ZA, { userId: z.id, comptaOn: true });
    const zc = (await z.c.post('/api/compta/clients', body(ZA, { name: 'Z' }))).body;
    const zd = (await z.c.post('/api/compta/factures', body(ZA, { clientId: zc.id, date: '2026-03-10', dueDate: '2026-04-10', taxMode: 'detaxe', notes: '', lines }))).body;
    await put(z.c, ZA, zd.id, 'application/pdf', P1, 'exp.pdf');
    await z.c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' });
    const xr = (await z.c.get('/api/profile/export')).body.compta.docFiles;
    assert(xr.length === 1 && xr[0].docId === zd.id && xr[0].activityId === ZA && xr[0].fileName === 'exp.pdf' && xr[0].mimeType === 'application/pdf' && xr[0].size === P1.length && xr[0].createdAt && Buffer.from(xr[0].dataBase64, 'base64').equals(P1), 'export du compte : pièce jointe en base64 (contenu exact) et métadonnées');
    assert((await z.c.del('/api/profile/' + z.id, { pin: 'Xk9#Longue-2026!' })).status === 200 && dbc.prepare('SELECT COUNT(*) AS n FROM compta_doc_files WHERE userId = ?').get(z.id).n === 0, 'suppression du compte : pièces jointes effacées');
    const A3 = (await c.post('/api/activities', { name: 'Éphémère' })).body.id; await c.put('/api/activities/' + A3, { userId: u.id, comptaOn: true });
    const c3 = (await c.post('/api/compta/clients', body(A3, { name: 'E' }))).body, e3 = (await c.post('/api/compta/factures', body(A3, { clientId: c3.id, date: '2026-03-10', dueDate: '2026-04-10', taxMode: 'detaxe', notes: '', lines }))).body;
    await put(c, A3, e3.id, 'application/pdf', P1);
    assert(dbc.prepare('SELECT COUNT(*) AS n FROM compta_doc_files WHERE activityId = ?').get(A3).n === 1 && (await c.del('/api/activities/' + A3)).status < 300 && dbc.prepare('SELECT COUNT(*) AS n FROM compta_doc_files WHERE activityId = ?').get(A3).n === 0, 'suppression de l’activité : ses pièces jointes effacées');
    assert(dbc.prepare('SELECT COUNT(*) AS n FROM compta_doc_files WHERE userId = ?').get(o.id).n === 0 && dbc.prepare('SELECT COUNT(*) AS n FROM compta_doc_files WHERE userId = ?').get(u.id).n >= 3, 'les pièces jointes des autres comptes ne sont pas touchées');
    dbc.close();

    // Migration idempotente : deux démarrages de plus, table et données intactes
    const boot = () => spawnSync('node', ['-e', "require('./server/lib/compta-docfiles'); process.exit(0)"], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { NOESIS_DATA_DIR: s.dir }), encoding: 'utf8' });
    const b1 = boot(), b2 = boot(), db2 = new DatabaseSync(path.join(s.dir, 'noesis.db'));
    assert(b1.status === 0 && b2.status === 0 && db2.prepare('SELECT COUNT(*) AS n FROM compta_doc_files WHERE docId = ?').get(d2.id).n === 1, 'migration : deux démarrages sans erreur, données conservées ' + (b1.stderr || '') + (b2.stderr || ''));
    db2.close();
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
