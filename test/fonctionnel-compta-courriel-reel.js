// Test fonctionnel HTTP : envoi RÉEL (Resend) des factures et relances de la Comptabilité (2 janv. 2027), SANS aucun appel réseau : le serveur de test est en NODE_ENV=test avec NOESIS_MAIL_DIR,
// donc mail.js écrit chaque courriel dans un dossier au lieu de l'envoyer (un fichier FAIL simule un refus de Resend). Les trois environnements sont trois serveurs :
// production (clé + RAILWAY_ENVIRONMENT_NAME=production) ; staging avec adresse de test (destinataire remplacé, « [TEST] ») ; staging sans adresse de test (simulé).
// Couvre : PDF joint (relu par unpdf), relance, expéditeur / répondre-à, remplacement hors production, simulé sans adresse de test, échec Resend, limite de débit, double-clic,
// injection d'en-têtes, invité 403, journal sans corps, clé jamais exposée. Le PDF lui-même : test/compta-pdf-test.js.
// Usage : node test/fonctionnel-compta-courriel-reel.js
const fs = require('fs'), path = require('path');
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
const KEY = 're_cle_secrete_ABC123xyz';

const mailsOf = (s) => { const d = path.join(s.dir, 'mail'); return fs.existsSync(d) ? fs.readdirSync(d).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(d, n), 'utf8'))).filter((m) => m.attachments || /[Ff]acture|Rappel/.test(m.subject || '')) : []; };
async function pdfText(b64) {
  const unpdf = require('unpdf'); const buf = Buffer.from(b64, 'base64');
  const pdf = await unpdf.getDocumentProxy(new Uint8Array(buf)); let out = '';
  for (let i = 1; i <= pdf.numPages; i++) { const tc = await (await pdf.getPage(i)).getTextContent(); out += tc.items.map((it) => it.str).join(' ') + '\n'; }
  return { text: out, head: buf.subarray(0, 5).toString('latin1'), size: buf.length };
}
async function setup(s, tag) {
  const u = await newUser(s.base, tag), c = u.c, A = u.activityId;
  const bd = (b) => Object.assign({ activityId: A }, b);
  await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
  await c.put('/api/compta/mentions', bd({ name: 'Atelier Gaspard', address: '1 rue Exemple\nMontréal QC', email: 'biz@exemple.ca', tpsNo: '123456789 RT0001', tvqNo: '1234567890 TQ0001' }));
  const cl = (await c.post('/api/compta/clients', bd({ name: 'Société Éloïse & Fils', email: 'client@exemple.ca', address: '2 avenue Test' }))).body;
  const mk = async (due) => { const d = (await c.post('/api/compta/factures', bd({ clientId: cl.id, date: '2026-12-01', dueDate: due || '2099-01-31', taxMode: 'tpstvq', notes: '', lines: [{ description: 'Service de conception', qty: 1, unit: 20000 }] }))).body; await c.post('/api/compta/factures/' + d.id + '/emettre', bd({})); return d; };
  const send = (id, b) => c.post('/api/compta/factures/' + id + '/courriel/envoyer', bd(Object.assign({ kind: 'facture', to: 'client@exemple.ca', subject: 'Facture', text: 'Bonjour,\nVoici. CORPS-SECRET-777' }, b)));
  const set = (b) => c.put('/api/compta/courriel/reglages', bd(Object.assign({ fromEmail: 'gaspard@exemple.ca', fromName: 'Atelier Gaspard', replyTo: '', signature: 'SIGNATURE-SECRETE', bccSelf: false }, b)));
  return { u, c, A, bd, mk, send, set, q: (p) => '/api/compta/' + p + '?activityId=' + A };
}

(async () => {
  // ===== PRODUCTION : vrai envoi (écrit dans le dossier de test) =====
  let s = await startServer({ RESEND_API_KEY: KEY, RAILWAY_ENVIRONMENT_NAME: 'production', RESEND_FROM: 'Noèsis <facturation@noesis.test>', COMPTA_COURRIEL_TEST_TO: 'ne-doit-pas-servir@exemple.test' });
  try {
    const X = await setup(s, 'rp1'), { c } = X;
    const g = await c.get(X.q('courriel/reglages'));
    assert(g.status === 200 && g.body.provider === 'resend' && g.body.simulated === false && g.body.mode === 'reel', 'production avec clé : fournisseur resend, non simulé');
    await X.set({});
    const f1 = await X.mk();
    const ap = await c.post('/api/compta/factures/' + f1.id + '/courriel/apercu', X.bd({ kind: 'facture' }));
    assert(ap.status === 200 && ap.body.simulated === false && /^Facture-F-\d{4}-\d{3}\.pdf$/.test(ap.body.attachment) && /PDF/.test(ap.body.text), 'aperçu : pièce jointe annoncée, texte vouvoyé');
    const e1 = await X.send(f1.id, { subject: 'Facture F', text: 'Bonjour,\nVoici. CORPS-SECRET-777' });
    assert(e1.status === 200 && e1.body.ok && e1.body.status === 'envoye' && e1.body.simulated === false && e1.body.mode === 'reel' && e1.body.messageId === 'test', 'envoi réel : statut envoye, messageId du fournisseur');
    let ms = mailsOf(s);
    assert(ms.length === 1 && ms[0].to === 'client@exemple.ca' && ms[0].subject === 'Facture F' && !/TEST/.test(ms[0].subject), 'production : le vrai destinataire, objet sans « [TEST] »');
    assert(ms[0].from === '"Atelier Gaspard" <facturation@noesis.test>', 'De = nom de l’activité + adresse du domaine vérifié de Noèsis (' + ms[0].from + ')');
    assert(ms[0].replyTo === 'gaspard@exemple.ca', 'adresse réglée d’un autre domaine : ne sert pas de « De », devient le « Répondre à »');
    const at = ms[0].attachments && ms[0].attachments[0];
    assert(at && /^Facture-F-\d{4}-\d{3}\.pdf$/.test(at.fileName), 'pièce jointe PDF nommée Facture-F-AAAA-NNN.pdf');
    const P = await pdfText(at.content);
    assert(P.head === '%PDF-' && P.size > 500 && P.size < 200000, 'le fichier joint est un PDF de taille raisonnable (' + P.size + ' o)');
    assert(P.text.includes(ap.body.attachment.replace(/^Facture-|\.pdf$/g, '')) && P.text.includes('229,95') && P.text.includes('123456789 RT0001') && /Société/.test(P.text) && P.text.includes('Éloïse'), 'unpdf relit numéro de facture, total 229,95, n° de TPS et accents français');
    await X.set({ replyTo: 'contact@exemple.ca', fromEmail: 'ventes@noesis.test', bccSelf: true });
    const f2 = await X.mk('2026-12-05');
    const e2 = await X.send(f2.id, { kind: 'relance', subject: 'Rappel', text: 'Rappel du paiement.' });
    ms = mailsOf(s); const m2 = ms[ms.length - 1];
    assert(e2.status === 200 && m2.attachments && m2.attachments.length === 1 && (await pdfText(m2.attachments[0].content)).text.includes('229,95'), 'relance : la facture en PDF est jointe aussi');
    assert(m2.from === '"Atelier Gaspard" <ventes@noesis.test>' && m2.replyTo === 'contact@exemple.ca' && m2.bcc === 'ventes@noesis.test', 'adresse du même domaine : sert de « De » ; « Répondre à » et Cci réglés respectés');

    // Double-clic : même facture + même type dans les 30 s
    const dc = await X.send(f1.id, {});
    assert(dc.status === 429 && /patientez/.test(dc.body.error) && dc.body.code === 'courriel_double' && mailsOf(s).length === 2, 'double-clic : même facture et même type refusé (429), rien de plus envoyé');
    const dcR = await X.send(f1.id, { kind: 'relance', subject: 'Rappel', text: 'Rappel.' });
    assert(dcR.status === 200, 'un autre type pour la même facture reste permis');

    // Échec de Resend : statut echec visible, rien de perdu, réessai possible
    const f3 = await X.mk();
    fs.writeFileSync(path.join(s.dir, 'mail', 'FAIL'), '503');
    const bad = await X.send(f3.id, {});
    fs.rmSync(path.join(s.dir, 'mail', 'FAIL'));
    assert(bad.status === 502 && /HTTP 503/.test(bad.body.error) && /réessayer/.test(bad.body.error) && !bad.body.error.includes('CORPS-SECRET'), 'échec Resend : 502, code HTTP et message court, invitation à réessayer');
    const jf = (await c.get(X.q('courriel/journal') + '&docId=' + f3.id)).body;
    assert(jf.length === 1 && jf[0].status === 'echec' && jf[0].provider === 'resend' && /HTTP 503/.test(jf[0].detail), 'journal : statut echec et code HTTP du fournisseur');
    const retry = await X.send(f3.id, {});
    assert(retry.status === 200 && retry.body.status === 'envoye', 'réessai par le même bouton Envoyer : aucun blocage après un échec');

    // Journal et réglages : ni corps, ni signature, ni clé
    const jr = await c.get(X.q('courriel/journal')), st = await c.get(X.q('courriel/reglages'));
    const blob = JSON.stringify([jr.body, e1.body, bad.body]) + JSON.stringify(st.body).replace(/SIGNATURE-SECRETE/g, '');
    assert(!blob.includes('CORPS-SECRET-777') && !blob.includes('SIGNATURE-SECRETE') && !blob.includes(KEY) && !blob.includes('ne-doit-pas-servir') && jr.body.every((r) => !('text' in r) && !('attachment' in r)), 'journal et réponses : jamais le corps, la signature, le PDF ni la clé');
    assert(jr.body.some((r) => r.status === 'envoye' && r.messageId === 'test' && r.provider === 'resend' && r.replaced === false), 'journal : statut envoye, messageId, provider, destinataire non remplacé');

    // Injection d'en-têtes
    const nb = mailsOf(s).length;
    for (const b of [{ to: 'a@b.ca\r\nBcc: z@z.ca' }, { subject: 'A\r\nBcc: z@z.ca' }, { to: 'a@b.ca,c@d.ca' }]) assert((await X.send(f2.id, b)).status === 400, 'injection d’en-têtes refusée : ' + JSON.stringify(b).slice(0, 40));
    assert((await X.set({ fromName: 'Nom\r\nBcc: x@y.ca' })).status === 400 && (await X.set({ replyTo: 'a@b.ca\nBcc: z@z.ca' })).status === 400 && mailsOf(s).length === nb, 'injection dans les réglages refusée ; aucun courriel parti');

    // Invité comptable : lecture seule
    const V = await newUser(s.base, 'rv1');
    assert((await c.post('/api/compta/access', X.bd({ viewer: 'Testrv1' }))).status === 201, 'invité comptable ajouté');
    const iv = await V.c.post('/api/compta/factures/' + f2.id + '/courriel/envoyer', { activityId: X.A, kind: 'facture', to: 'client@exemple.ca', subject: 'x', text: 'y' });
    assert(iv.status === 403 && iv.body.code === 'compta_lecture_seule' && mailsOf(s).length === nb, 'invité en lecture seule : envoi refusé (403), rien de parti');
    assert((await V.c.post('/api/compta/factures/' + f2.id + '/courriel/envoyer', { activityId: V.activityId, kind: 'facture', to: 'client@exemple.ca', subject: 'x', text: 'y' })).status >= 400, 'activité sans accès : refusée');

    // Limite de débit : 20 envois par heure (acceptés ou échoués, tous types confondus)
    const done = (await c.get(X.q('courriel/journal'))).body.filter((r) => r.status === 'envoye' || r.status === 'echec').length;
    let sent = done, last = null;
    for (let i = 0; i < 25 && !last; i++) {
      const d = await X.mk(); const r = await X.send(d.id, {});
      if (r.status === 429) last = r; else { assert(r.status === 200, 'envoi ' + (sent + 1) + ' accepté'); sent++; }
    }
    assert(sent === 20 && last && last.body.code === 'courriel_limite' && /Limite atteinte/.test(last.body.error) && /20 courriels par heure/.test(last.body.error), 'limite de débit : 20 envois par heure puis 429 en vouvoiement (' + sent + ')');
    assert(!/\btu\b|\bton\b|\bta\b/i.test(last.body.error + dc.body.error), 'messages du 429 au vouvoiement');
  } finally { s.stop(); }

  // ===== STAGING avec adresse de test : le destinataire est remplacé =====
  s = await startServer({ RESEND_API_KEY: KEY, RAILWAY_ENVIRONMENT_NAME: 'staging', RESEND_FROM: 'Noèsis <facturation@noesis.test>', COMPTA_COURRIEL_TEST_TO: 'boite-test@exemple.test' });
  try {
    const X = await setup(s, 'rs1'), { c } = X; await X.set({ bccSelf: true });
    const g = await c.get(X.q('courriel/reglages'));
    assert(g.body.mode === 'test' && g.body.simulated === false && /adresse de test/.test(g.body.note), 'staging avec adresse de test : mode test annoncé à l’écran');
    const f = await X.mk(), e = await X.send(f.id, { subject: 'Facture F' });
    const ms = mailsOf(s);
    assert(e.status === 200 && e.body.status === 'envoye' && e.body.mode === 'test' && ms.length === 1 && ms[0].to === 'boite-test@exemple.test' && ms[0].subject === '[TEST] Facture F', 'hors production : destinataire remplacé par l’adresse de test, objet « [TEST] »');
    assert(!ms[0].bcc && ms[0].attachments && ms[0].attachments.length === 1, 'hors production : pas de Cci, PDF joint quand même');
    const j = (await c.get(X.q('courriel/journal'))).body[0], blob = JSON.stringify([j, e.body]);
    assert(j.replaced === true && j.status === 'envoye' && j.to === 'client@exemple.ca' && !blob.includes('boite-test') && !blob.includes('CORPS-SECRET'), 'journal : « destinataire remplacé » noté, sans l’adresse de remplacement ni le corps');
    const ex = await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' }); const exp = ex.status === 200 ? await c.get('/api/profile/export') : null;
    assert(exp && exp.status === 200 && !JSON.stringify(exp.body.compta.courrielJournal).includes('boite-test') && exp.body.compta.courrielJournal[0].replaced === 1, 'export du compte : journal avec indicateur, sans adresse de test');
  } finally { s.stop(); }

  // ===== STAGING sans adresse de test : rien ne part =====
  s = await startServer({ RESEND_API_KEY: KEY, RAILWAY_ENVIRONMENT_NAME: 'staging', COMPTA_COURRIEL_TEST_TO: '' });
  try {
    const X = await setup(s, 'rn1'), { c } = X; await X.set({});
    const g = await c.get(X.q('courriel/reglages'));
    assert(g.body.mode === 'simule' && g.body.simulated === true && g.body.provider === 'simule' && /adresse de test absente/.test(g.body.note), 'sans adresse de test : simulé, motif affiché');
    const f = await X.mk(), e = await X.send(f.id, {});
    const j = (await c.get(X.q('courriel/journal'))).body[0];
    assert(e.status === 200 && e.body.status === 'simule' && e.body.simulated === true && /^simule-/.test(e.body.messageId) && mailsOf(s).length === 0, 'aucun courriel réel : statut simule, rien écrit');
    assert(j.status === 'simule' && j.provider === 'simule' && /adresse de test absente/.test(j.detail), 'journal : « simulé : adresse de test absente »');
    assert((await X.send(f.id, {})).status === 200, 'simulé : pas de garde de double-clic (rien ne part)');
  } finally { s.stop(); }

  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
