// Test fonctionnel HTTP : envoi d'une facture / d'une relance par courriel (24 déc. 2026). Fournisseur « simulé » seulement : aucun appel réseau.
// Réglages (valides, invalides, injection d'en-têtes), aperçu, envoi simulé journalisé, refus (brouillon, destinataire, fournisseur inconnu), journal sans corps, export Loi 25, isolation, garde comptaOn.
// Usage : node test/fonctionnel-compta-courriel.js
const os = require('os'), fs = require('fs'), path = require('path');
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  // Fournisseur simulé en processus : aucun appel réseau, même si fetch / http / https étaient appelés (ils lèvent).
  process.env.NOESIS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tmt-courriel-'));
  const net = []; const boom = (n) => () => { net.push(n); throw new Error('réseau interdit'); };
  const realFetch = globalThis.fetch, realHttp = require('http').request, realHttps = require('https').request, realConnect = require('net').connect;
  globalThis.fetch = boom('fetch'); require('http').request = boom('http'); require('https').request = boom('https'); require('net').connect = boom('net');
  const mailer = require('../server/lib/compta-courriel');
  const r0 = await mailer.PROVIDERS.simule.send({ from: 'a@b.ca', to: 'c@d.ca', subject: 's', text: 't' });
  assert(r0.ok === true && /^simule-/.test(r0.messageId) && net.length === 0, 'fournisseur simulé : ok, messageId simule-…, aucun appel réseau');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'lib', 'compta-courriel.js'), 'utf8');
  assert(!/require\(['"][^'"]*(resend|safefetch)['"]\)/i.test(src) && /PROVIDERS = \{\s*simule: \{[^}]*send: async \(\) =>/.test(src), 'le fournisseur simulé n’appelle rien (le réel passe par mail.js, testé dans fonctionnel-compta-courriel-reel.js)');
  globalThis.fetch = realFetch; require('http').request = realHttp; require('https').request = realHttps; require('net').connect = realConnect; // le client HTTP du test en a besoin

  const s = await startServer();
  try {
    const u = await newUser(s.base, 'cour1'), o = await newUser(s.base, 'cour2'), z = await newUser(s.base, 'cour3');
    const c = u.c, A = u.activityId, B = o.activityId;
    const bd = (b) => Object.assign({ activityId: A }, b);
    const q = (p) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + A;
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });

    // Garde : sans comptaOn ou pour l'activité d'un autre compte
    await z.c.put('/api/activities/' + z.activityId, { userId: z.id, comptaOn: false });
    { const r = await z.c.get('/api/compta/courriel/reglages?activityId=' + z.activityId); assert(r.status === 403, 'Comptabilité éteinte : 403 (reçu ' + r.status + ')'); }
    assert((await c.get('/api/compta/courriel/reglages?activityId=' + B)).status === 403, "activité d'un autre compte : 403");
    assert((await c.get('/api/compta/courriel/reglages')).status === 400, 'activityId absent : 400');

    // Réglages
    let g = await c.get(q('courriel/reglages'));
    assert(g.status === 200 && g.body.provider === 'simule' && g.body.simulated === true && g.body.signature === '' && /@/.test(g.body.fromEmail) && g.body.fromEmail !== 'gaspard@exemple.ca' && g.body.bccSelf === false, 'réglages par défaut : simulé, expéditeur = courriel du compte');
    const okSet = { fromEmail: 'gaspard@exemple.ca', fromName: 'Gaspard Test', replyTo: 'reponse@exemple.ca', signature: 'Gaspard\nExemple inc.', bccSelf: true };
    const p1 = await c.put('/api/compta/courriel/reglages', bd(okSet));
    assert(p1.status === 200 && p1.body.fromEmail === 'gaspard@exemple.ca' && p1.body.signature === 'Gaspard\nExemple inc.' && p1.body.bccSelf === true && p1.body.provider === 'simule', 'réglages valides enregistrés');
    const bads = [{ fromEmail: 'pas-une-adresse' }, { fromEmail: 'a@b.ca, c@d.ca' }, { fromEmail: 'a@b.ca\r\nBcc: x@y.ca' }, { fromName: 'Nom\r\nBcc: x@y.ca' }, { fromName: 'x'.repeat(81) }, { replyTo: 'x@y.ca\nBcc: z@z.ca' },
      { signature: 'x'.repeat(1001) }, { signature: 'ok\u0000' }, { bccSelf: 'oui' }, { provider: 'inconnu' }, { provider: 5 }];
    for (const b of bads) assert((await c.put('/api/compta/courriel/reglages', bd(Object.assign({}, okSet, b)))).status === 400, 'réglage invalide refusé : ' + JSON.stringify(b).slice(0, 50));
    assert((await c.get(q('courriel/reglages'))).body.fromEmail === 'gaspard@exemple.ca', 'un refus ne modifie rien');
    assert((await o.c.get('/api/compta/courriel/reglages?activityId=' + B)).body.fromEmail !== 'gaspard@exemple.ca', 'isolation : autre compte sans réglages');

    // Factures : un brouillon, une émise (à recevoir), une en retard
    const cl = (await c.post('/api/compta/clients', bd({ name: 'Client Courriel', email: 'client@exemple.ca' }))).body;
    const clNo = (await c.post('/api/compta/clients', bd({ name: 'Sans courriel' }))).body;
    const lines = [{ description: 'Service', qty: 1, unit: 20000 }];
    const mk = async (date, due, cid) => (await c.post('/api/compta/factures', bd({ clientId: cid || cl.id, date, dueDate: due, taxMode: 'tpstvq', notes: '', lines }))).body;
    const brouillon = await mk('2026-12-01', '2027-12-31');
    const futur = await mk('2026-12-01', '2099-01-31'), vieux = await mk('2025-01-01', '2025-01-31', clNo.id);
    await c.post('/api/compta/factures/' + futur.id + '/emettre', bd({})); await c.post('/api/compta/factures/' + vieux.id + '/emettre', bd({}));
    const ap = (id, kind) => c.post('/api/compta/factures/' + id + '/courriel/apercu', bd({ kind }));
    const send = (id, b) => c.post('/api/compta/factures/' + id + '/courriel/envoyer', bd(b));

    // Aperçu
    let a1 = await ap(futur.id, 'facture');
    assert(a1.status === 200 && a1.body.to === 'client@exemple.ca' && /F-\d{4}-\d{3}/.test(a1.body.subject) && a1.body.text.includes('Bonjour Client Courriel') && a1.body.text.includes('229,95') && a1.body.text.endsWith('Gaspard\nExemple inc.') && a1.body.simulated === true, 'aperçu facture : destinataire du client, numéro, total, signature en fin');
    assert(!/tu |ton |ta /i.test(a1.body.text) && /N’hésitez/.test(a1.body.text), 'vouvoiement');
    assert((await ap(brouillon.id, 'facture')).status === 409, 'aperçu : brouillon refusé (409)');
    assert((await ap(futur.id, 'relance')).status === 200, 'relance : facture à recevoir acceptée');
    const a2 = await ap(vieux.id, 'relance');
    assert(a2.status === 200 && a2.body.to === '' && /échue/.test(a2.body.text) && a2.body.text.endsWith('Gaspard\nExemple inc.'), 'aperçu relance en retard : sans courriel client, texte « échue », signature');
    assert((await ap(futur.id, 'autre')).status === 400 && (await o.c.post('/api/compta/factures/' + futur.id + '/courriel/apercu', { activityId: B, kind: 'facture' })).status === 404, 'type invalide : 400 ; facture d’un autre compte : 404');

    // Envoi : refus
    const ok = { kind: 'facture', to: 'client@exemple.ca', subject: 'Facture', text: 'Bonjour,\nVoici.' };
    assert((await send(brouillon.id, ok)).status === 409, 'envoi d’un brouillon refusé');
    for (const b of [{ to: 'x' }, { to: 'a@b.ca\r\nBcc: z@z.ca' }, { to: 'a@b.ca,c@d.ca' }, { to: '' }, { subject: 'A\r\nBcc: z@z.ca' }, { subject: '' }, { subject: 'x'.repeat(201) }, { text: '' }, { text: 'x'.repeat(5001) }, { kind: 'auto' }])
      assert((await send(futur.id, Object.assign({}, ok, b))).status === 400, 'envoi invalide refusé : ' + JSON.stringify(b).slice(0, 40));
    const pay = await mk('2026-12-02', '2099-02-01'); await c.post('/api/compta/factures/' + pay.id + '/emettre', bd({})); await c.post('/api/compta/factures/' + pay.id + '/payer', bd({}));
    assert((await send(pay.id, Object.assign({}, ok, { kind: 'relance' }))).status === 409, 'relance d’une facture payée refusée');
    assert((await o.c.post('/api/compta/factures/' + futur.id + '/courriel/envoyer', Object.assign({ activityId: B }, ok))).status === 404, 'envoi d’une facture d’un autre compte : 404');
    assert((await c.get(q('courriel/journal'))).body.length === 0, 'aucun refus n’a laissé de trace d’envoi');
    await c.put('/api/compta/courriel/reglages', bd(Object.assign({}, okSet, { fromEmail: '' })));
    { const d0 = await c.get(q('courriel/reglages')); assert(d0.body.fromEmail === g.body.fromEmail, 'sans adresse enregistrée : l’expéditeur reste le courriel du compte (aucun refus)'); }
    await c.put('/api/compta/courriel/reglages', bd(okSet));

    // Envoi simulé journalisé
    const body = 'Bonjour,\nCorps SECRET-12345 du message.\nGaspard\nExemple inc.';
    const e1 = await send(futur.id, Object.assign({}, ok, { text: body, subject: 'Objet modifié' }));
    assert(e1.status === 200 && e1.body.ok === true && e1.body.simulated === true && e1.body.status === 'simule' && /^simule-/.test(e1.body.messageId), 'envoi simulé : simulated:true, statut « simule », messageId simule-…');
    const e2 = await send(vieux.id, { kind: 'relance', to: 'autre@exemple.ca', subject: 'Rappel', text: 'Rappel du paiement.' });
    assert(e2.status === 200 && e2.body.simulated === true, 'relance simulée');
    const j = await c.get(q('courriel/journal')), jd = await c.get(q('courriel/journal?docId=' + futur.id));
    assert(j.body.length === 2 && jd.body.length === 1 && jd.body[0].to === 'client@exemple.ca' && jd.body[0].subject === 'Objet modifié' && jd.body[0].kind === 'facture' && jd.body[0].status === 'simule' && jd.body[0].provider === 'simule', 'journal : 2 entrées, filtre par facture, destinataire/objet/fournisseur/statut');
    assert(!JSON.stringify(j.body).includes('SECRET-12345') && !JSON.stringify(j.body).includes('Exemple inc.') && !('text' in j.body[0]), 'journal : jamais le corps ni la signature');
    assert((await c.get(q('courriel/journal?docId=x'))).status === 400, 'journal : docId invalide 400');
    assert((await o.c.get('/api/compta/courriel/journal?activityId=' + B)).body.length === 0, 'isolation : journal vide chez un autre compte');

    // Export Loi 25
    assert((await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' })).status === 200, 'revérification du mot de passe');
    const ex = await c.get('/api/profile/export');
    assert(ex.status === 200 && ex.body.compta.courrielReglages.length === 1 && ex.body.compta.courrielReglages[0].signature === 'Gaspard\nExemple inc.' && ex.body.compta.courrielJournal.length === 2 && !JSON.stringify(ex.body.compta.courrielJournal).includes('SECRET-12345'), 'export du compte : réglages et journal (sans corps)');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
