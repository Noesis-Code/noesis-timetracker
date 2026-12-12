// Connexion / création de compte par Apple ou Google (8 déc. 2026). Voir docs/produit/connexion-apple-google.md.
const express = require('express');
const db = require('../db');
const oauth = require('../lib/oauth');
const { createUser } = require('../lib/usercreate');
const { setSessionCookie, requireAuth, markReauth, bumpSessionEpoch } =require('../lib/session');
const profile = require('./profile');
const proof = require('../lib/loginproof');
const { isValidEmail } = require('../../public/js/saisie');

const router = express.Router();
const PALETTE = ['#A04B52', '#A0674B', '#A0864B', '#83A04B', '#4BA075', '#4B98A0', '#4B75A0', '#594BA0', '#914BA0']; // même palette que POST /api/profile
const MESSAGES = {
  client_ancien: [409, 'Mise à jour requise : fermez puis rouvrez l’application.'],
  jeton_invalide: [401, 'Connexion refusée. Réessayez.'],
  jeton_expire: [401, 'Connexion expirée. Réessayez.'],
  courriel_non_verifie: [403, 'Ton courriel n’est pas vérifié chez ce fournisseur.'],
};
function fail(res, e) {
  if (e && e.code === 'non_configure') return res.status(503).json({ error: 'non_configure' });
  const m = MESSAGES[e && e.code] || MESSAGES.jeton_invalide;
  return res.status(m[0]).json({ error: m[1] });
}

// Identifiants PUBLICS seulement ; false si la variable est absente.
router.get('/auth/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const a = oauth.clientIds('apple'), g = oauth.clientIds('google');
  res.json({ apple: a.length > 0, google: g.length > 0, appleClientId: a[0] || '', googleClientId: g[0] || '' });
});

function profileOf(u) {
  return { id: u.id, name: u.name, lastName: u.lastName || null, phone: u.phone || null, phoneVerified: !!u.phoneVerifiedAt, email: u.email || null, color: u.color, createdAt: u.createdAt, theme: u.theme, lang: u.lang || 'fr', shareProfile: !!u.shareProfile, avatar: u.avatar || null, contactShareEmail: !!u.contactShareEmail, contactSharePhone: !!u.contactSharePhone, communityNotifyEnabled: !!u.communityNotifyEnabled, mustChangePassword: false, hasPassword: !!u.pin, needsPassword: !u.pin, termsExplicit: u.termsAcceptMethod === 'explicite', onboardingStep: u.onboardingStep || null, accountType: u.accountType };
}

function splitName(raw, info) {
  let first = info.givenName, last = info.familyName;
  if (!first) {
    const w = String(info.name || raw || '').trim().split(/\s+/).filter(Boolean);
    first = w[0] || ''; last = w.slice(1).join(' ');
  }
  if (!first) first = (info.email.split('@')[0] || 'Moi').slice(0, 40);
  return [first.slice(0, 60), last.slice(0, 60)];
}

function createFromIdentity(info, bodyName, lang) {
  const [name, l0] = splitName(bodyName, info);
  let lastName = l0;
  const taken = (l) => db.prepare('SELECT 1 FROM users WHERE name = ? COLLATE NOCASE AND lastName = ? COLLATE NOCASE').get(name, l);
  for (let n = 2; taken(lastName) && n < 100; n++) lastName = (l0 + ' ' + n).trim(); // paire prénom + nom déjà prise : suffixe, jamais de refus
  const color = PALETTE[db.prepare('SELECT COUNT(*) AS n FROM users').get().n % PALETTE.length];
  return createUser({ name, lastName, phone: '', email: info.email, color, pin: null, lang: lang === 'en' ? 'en' : 'fr', marketingConsent: false, directoryConsent: false, onboarding: true, termsMethod: 'implicite' }).id; // « en continuant » : la phrase est dans la feuille de l'accueil
}

async function signIn(provider, req, res) {
  if (profile.loginIpLimited(req.ip || 'inconnu')) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans une minute.' });
  let info;
  try { info = await oauth.verifyIdToken(provider, req.body && req.body.idToken); } catch (e) { return fail(res, e); }
  // Algorithme de connexion (11 déc. 2026) : Apple/Google prouvent la personne mais n'ouvrent JAMAIS la session. La réponse est une preuve d'identification (server/lib/loginproof.js, 10 min, un seul usage) ;
  // la session n'est posée qu'après le mot de passe (POST /api/session/login-password) ou le choix du premier mot de passe (POST /api/profile/:id/set-pin avec la preuve).
  // body.v === 2 : client qui connaît ce protocole ; un ancien client en cache reçoit un message clair (409), jamais une page cassée, et aucun compte n'est créé.
  if (!req.body || req.body.v !== 2) return fail(res, { code: 'client_ancien' });
  let isNew = false;
  { // arrivée jamais terminée (compte relié ou même courriel) : effacée, on repart d'un compte neuf (12 déc. 2026)
    const l0 = db.prepare('SELECT userId FROM user_oauth WHERE provider = ? AND sub = ?').get(provider, info.sub);
    const m0 = l0 ? null : (info.emailVerified && info.email ? db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(info.email) : null);
    const u0 = l0 || m0 ? db.prepare('SELECT * FROM users WHERE id = ?').get(l0 ? l0.userId : m0.id) : null;
    if (u0 && profile.abandonedArrival(u0)) { profile.dropAbandoned(u0); db.prepare('DELETE FROM user_oauth WHERE userId = ?').run(u0.id); }
  }
  const link = db.prepare('SELECT userId FROM user_oauth WHERE provider = ? AND sub = ?').get(provider, info.sub);
  let userId = link && link.userId;
  if (!userId) {
    if (!info.emailVerified || !isValidEmail(info.email)) return fail(res, { code: 'courriel_non_verifie' });
    const byMail = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(info.email);
    // Point d'entrée unique : courriel connu = connexion, inconnu = création.
    // Rattachement d'un compte courriel/mot de passe : son courriel n'a jamais été confirmé, quelqu'un a pu le créer à l'avance avec le courriel d'autrui. Pour qu'il ne garde pas la main, on rend l'ancien mot de passe inutilisable (pin = NULL ; « mot de passe oublié » le rétablit) et on révoque toutes les sessions existantes (sessionEpoch), puis on ouvre la session du fournisseur plus bas. Compte déjà lié à ce fournisseur : connexion simple plus haut, rien n'est effacé.
    if (byMail) {
      userId = byMail.id;
      const row = db.prepare('SELECT pin, emailProvenAt FROM users WHERE id = ?').get(userId);
      if (row && row.pin && !row.emailProvenAt) db.prepare('UPDATE users SET pin = NULL WHERE id = ?').run(userId); // courriel prouvé par un code (emailProvenAt) : le mot de passe reste ; sinon (jamais confirmé) il est retiré
      bumpSessionEpoch(userId);
    }
    else { userId = createFromIdentity(info, req.body && req.body.name, req.body && req.body.lang); isNew = true; }
    db.prepare('INSERT OR IGNORE INTO user_oauth (provider, sub, userId, createdAt) VALUES (?, ?, ?, ?)').run(provider, info.sub, userId, new Date().toISOString());
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) return fail(res, {});
  // Aucun cookie ici. state : 'create' (compte neuf), 'choose' (existant sans mot de passe), 'login' (avec mot de passe).
  const state = isNew ? 'create' : user.pin ? 'login' : 'choose';
  res.status(isNew ? 201 : 200).json({ state, isNew, proof: proof.issue(user.id), id: user.id, name: user.name, email: user.email || null, phoneVerified: !!user.phoneVerifiedAt, termsExplicit: user.termsAcceptMethod === 'explicite', onboardingStep: user.onboardingStep || null });
}
router.post('/auth/apple', (req, res) => signIn('apple', req, res).catch(() => res.status(500).json({ error: 'Erreur serveur' })));
router.post('/auth/google', (req, res) => signIn('google', req, res).catch(() => res.status(500).json({ error: 'Erreur serveur' })));

// Revérification d'un compte sans mot de passe : un jeton FRAIS du fournisseur déjà relié vaut le mot de passe (suppression du compte).
router.post('/auth/reauth', requireAuth, async (req, res) => {
  const provider = req.body && req.body.provider === 'apple' ? 'apple' : 'google';
  try {
    const info = await oauth.verifyIdToken(provider, req.body && req.body.idToken);
    const l = db.prepare('SELECT userId FROM user_oauth WHERE provider = ? AND sub = ?').get(provider, info.sub);
    if (!l || l.userId !== req.userId) return fail(res, {});
    markReauth(req, res);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

module.exports = router;
