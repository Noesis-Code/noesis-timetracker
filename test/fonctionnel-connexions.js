// Test fonctionnel HTTP : couche commune des connexions (fournisseur fictif, aucun appel extérieur).
// Usage : node test/fonctionnel-connexions.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-fonc-conn-');
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-fonc-conn-mail-');
process.env.CONNEXIONS_SECRET = 'cle-de-test-seulement-0123456789-abcdefghij'; // jamais une vraie clé
const { startServer, client, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
const consent = { consent: true, consentVersion: 'v1-test' };
const stateOf = (url) => new URL(url).searchParams.get('state');

(async () => {
  // 1) Serveur dont la liste d'accès est vide : rien ne démarre, mais le retrait et la lecture restent possibles (Loi 25).
  process.env.CONNEXIONS_ALLOWED_USER_IDS = '';
  let s = await startServer();
  try {
    const anon = client(s.base);
    assert((await anon.get('/api/connexions')).status === 401, 'sans session : 401');
    assert((await anon.post('/api/connexions/fake/start', consent)).status === 401, 'sans session : démarrage refusé (401)');
    const { c } = await newUser(s.base, 'cn0');
    const l = await c.get('/api/connexions');
    assert(l.status === 200 && l.body.allowed === false && l.body.providers.length === 1 && l.body.providers[0].connection === null, 'compte hors liste : liste visible, allowed = false');
    assert(/no-store/.test(l.headers.get('cache-control') || ''), 'réponse no-store');
    const st = await c.post('/api/connexions/fake/start', consent);
    assert(st.status === 403 && st.body.code === 'not_allowed' && /pas encore ouverte/.test(st.body.error), 'compte hors liste : démarrage refusé (403, message en vouvoiement)');
    assert((await c.del('/api/connexions/fake')).status === 404, 'retrait sans connexion : 404 lisible');
  } finally { s.stop(); }

  // 2) Serveur ouvert à tous les comptes (staging de test).
  process.env.CONNEXIONS_ALLOWED_USER_IDS = '*';
  s = await startServer();
  try {
    const { c } = await newUser(s.base, 'cn1');
    const { c: c2 } = await newUser(s.base, 'cn2');
    assert((await c.get('/api/connexions')).body.allowed === true, 'compte autorisé');
    let r = await c.post('/api/connexions/fake/start', { consent: false, consentVersion: 'v1' });
    assert(r.status === 400 && r.body.code === 'consent_required' && /consentement/.test(r.body.error), 'sans consentement : 400 lisible');
    r = await c.post('/api/connexions/inconnu/start', consent);
    assert(r.status === 404, 'fournisseur inconnu : 404');
    assert((await c.get('/api/connexions/AB!/log')).status === 404, 'identifiant de fournisseur mal formé : 404');
    r = await c.post('/api/connexions/fake/start', consent);
    assert(r.status === 200 && /^https:\/\/fake\.invalid\/authorize\?/.test(r.body.authorizeUrl) && r.body.expiresInSec === 600, 'démarrage : adresse du fournisseur et durée de 10 minutes');
    const u = new URL(r.body.authorizeUrl);
    assert(u.searchParams.get('code_challenge_method') === 'S256' && u.searchParams.get('redirect_uri') === s.base + '/api/connexions/fake/callback', 'PKCE S256 et adresse de retour du serveur');
    const state = stateOf(r.body.authorizeUrl);
    // Un autre compte ne peut pas terminer ma connexion avec mon state.
    r = await c2.get('/api/connexions/fake/callback?format=json&code=ok-code&state=' + encodeURIComponent(state));
    assert(r.status === 400 && r.body.code === 'invalid_state', 'state d\'un autre compte : refusé (400)');
    r = await c.get('/api/connexions/fake/callback?format=json&code=ok-code&state=' + encodeURIComponent(state));
    assert(r.status === 400 && r.body.code === 'invalid_state', 'state brûlé par la tentative de l\'autre compte : refusé aussi (usage unique)');
    const s2 = (await c.post('/api/connexions/fake/start', consent)).body.authorizeUrl;
    r = await c.get('/api/connexions/fake/callback?format=json&code=mauvais&state=' + encodeURIComponent(stateOf(s2)));
    assert(r.status === 400 && r.body.ok === false, 'code refusé : 400, rien d\'enregistré');
    const s3 = (await c.post('/api/connexions/fake/start', consent)).body.authorizeUrl;
    r = await c.get('/api/connexions/fake/callback?format=json&code=ok-code&state=' + encodeURIComponent(stateOf(s3)));
    assert(r.status === 200 && r.body.ok === true, 'retour du fournisseur : connexion établie');
    const lst = (await c.get('/api/connexions')).body.providers[0].connection;
    assert(lst.status === 'CONNECTED' && lst.accountLabel === 'Compte fictif' && lst.consentAt, 'liste : connecté, consentement daté');
    assert(!JSON.stringify(lst).includes('AT-') && !JSON.stringify(lst).includes('RT-'), 'liste : aucun jeton dans la réponse');
    assert((await c2.get('/api/connexions')).body.providers[0].connection === null, 'un autre compte ne voit pas ma connexion');
    r = await c.post('/api/connexions/fake/sync');
    assert(r.status === 200 && r.body.items === 3, 'synchro : 3 éléments');
    assert((await c2.post('/api/connexions/fake/sync')).status === 404, 'synchro d\'un compte non connecté : 404');
    const lg = await c.get('/api/connexions/fake/log');
    assert(lg.status === 200 && lg.body.log.length >= 3 && !/AT-|RT-|ok-code|fake\.invalid/.test(JSON.stringify(lg.body)), 'journal : événements sans aucun secret');
    assert((await c2.get('/api/connexions/fake/log')).body.log.every((x) => x.status === 'ECHEC'), 'journal de l\'autre compte : ses propres tentatives seulement');
    // Redirection normale (sans format=json) : retour vers l'app avec un statut.
    const s4 = (await c.post('/api/connexions/fake/start', consent)).body.authorizeUrl;
    r = await c.get('/api/connexions/fake/callback?code=ok-code&state=' + encodeURIComponent(stateOf(s4)));
    assert(r.status === 200 && r.body === null && /<html|<!doctype/i.test(r.text), 'retour sans format : redirection vers la page de l\'app (HTML), jamais une erreur');
    assert((await c.get('/api/connexions')).body.providers[0].connection.status === 'CONNECTED', 'après la redirection : connexion toujours établie');
    r = await c.del('/api/connexions/fake');
    assert(r.status === 200 && r.body.ok && r.body.revoked === true, 'retrait : révoqué chez le fournisseur');
    assert((await c.get('/api/connexions')).body.providers[0].connection === null, 'retrait : connexion disparue de la liste');
    assert((await c.post('/api/connexions/fake/sync')).status === 404, 'après retrait : synchro impossible');
    assert((await c.del('/api/connexions/fake')).status === 404, 'second retrait : 404');
    // Limite de débit : 10 démarrages par 10 minutes.
    let last = null;
    for (let i = 0; i < 12; i++) last = await c2.post('/api/connexions/fake/start', consent);
    assert(last.status === 429 && /Réessayez/.test(last.body.error), 'trop de démarrages : 429 lisible');
  } finally { s.stop(); }
  console.log('\n' + T.passed + ' ok, ' + T.failed + ' échec(s).');
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
