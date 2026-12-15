// Petites routes de support pour le système de session (chantier 1,
// échéance du 11 septembre 2026 — voir noesis-timetracker-securite.md et
// server/lib/session.js pour le mécanisme). Ne contiennent aucune logique
// métier : juste de quoi laisser le client savoir s'il a une session valide
// (utile au démarrage, pour un appareil qui avait un id en localStorage
// avant ce chantier mais aucun témoin de session — voir public/app.js) et
// de quoi se déconnecter explicitement.
const express = require('express');
const emailCode = require('../lib/emailcode');
const router = express.Router();
const { setSessionCookie, clearSessionCookie, renewSessionCookie, requireAuth, bumpSessionEpoch, markReauth } = require('../lib/session');
const db = require('../db');
const { checkPin, LOCK_MESSAGE } = require('../lib/auth');

// Volontairement PUBLIC (pas de requireAuth) : c'est justement ce qui
// permet au client de savoir qu'il N'A PAS de session.
router.get('/session/me', (req, res) => {
  const out = { userId: req.userId || null };
  renewSessionCookie(req, res); // ouverture de l'app : témoin renouvelé (180 jours depuis aujourd'hui)
  if (require('../lib/diagmesures').active(req.userId)) out.diag = true; // staging seulement : le client envoie ses mesures
  res.json(out);
});

router.post('/session/logout', (req, res) => {
  // Horaire : la déconnexion efface les données de la semaine gardées en mémoire (jamais stockées).
  if (req.userId) require('../lib/horaire-ephemere').clear(req.userId);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// Section Sécurité du panneau Réglages, côté UTILISATEUR (7 septembre 2026)
// — "se déconnecter de tous les appareils à la fois". Contrairement à
// /session/logout ci-dessus (qui ne touche que le cookie de CET appareil),
// bumpSessionEpoch révoque aussi tous les témoins déjà posés sur les AUTRES
// appareils de ce compte (voir server/lib/session.js) — utile si le PIN a pu
// être vu par quelqu'un d'autre. requireAuth : il faut déjà être connecté
// quelque part pour révoquer ses propres sessions, pas besoin du PIN en plus
// ici (contrairement à un changement de PIN, cette action n'a aucun effet
// sur le PIN lui-même).
router.post('/session/logout-all', requireAuth, (req, res) => {
  bumpSessionEpoch(req.userId);
  require('../lib/horaire-ephemere').clear(req.userId);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// Revérification du mot de passe (30 oct. 2026, confidentialité) : même contrôle et même verrou que la connexion (checkPin).
// Réussie, elle est notée dans le témoin de CETTE session ; l'export du compte l'exige depuis moins de 5 min.
router.post('/session/reauth', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  // Compte sans mot de passe (connexion par code, 10 déc. 2026) : la revérification se fait par un code envoyé à son courriel (même mécanisme que /email-code : 10 min, usage unique, 5 essais).
  const linkedOAuth = !!(user && !user.pin && db.prepare('SELECT 1 FROM user_oauth WHERE userId = ?').get(user.id));
  const code = String((req.body && req.body.code) || '').trim();
  if (user && !user.pin && user.email && (code || !linkedOAuth)) {
    const mail = String(user.email).trim().toLowerCase();
    if (!/^[0-9]{6}$/.test(code) || !emailCode.check(mail, code, 'reauth', req.ip || 'inconnu') || !emailCode.consume(mail, 'reauth')) return res.status(401).json({ error: 'Code incorrect ou expiré.', needsCode: true });
    markReauth(req, res);
    return res.json({ ok: true });
  }
  if (user && !user.pin && db.prepare('SELECT 1 FROM user_oauth WHERE userId = ?').get(user.id)) return res.status(409).json({ error: 'Reconnectez-vous avec Apple ou Google.', needsOAuth: true });
  if (!user || !user.pin) return res.status(401).json({ error: 'Mot de passe incorrect.' });
  const pin = String((req.body && req.body.password) || '').trim();
  const state = pin.length > 128 ? 'bad' : checkPin(user, pin);
  if (state === 'locked') return res.status(429).json({ error: LOCK_MESSAGE });
  if (state === 'bad') return res.status(401).json({ error: 'Mot de passe incorrect.' });
  markReauth(req, res);
  res.json({ ok: true });
});

// Déverrouillage de l'écran de verrouillage (11 déc. 2026) : ne vérifie QUE le mot de passe du compte de la SESSION COURANTE, sans code courriel.
// Même contrôle et même verrou que la connexion (checkPin : 3 échecs = 30 min). Ne marque pas de revérification (pas d'élévation de droits) et ne touche aucun autre compte.
router.post('/session/unlock', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  if (!user) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (!user.pin) return res.status(409).json({ error: 'Aucun mot de passe sur ce compte.', needsPassword: true });
  const pin = String((req.body && req.body.password) || '').trim();
  const state = pin.length > 128 ? 'bad' : checkPin(user, pin);
  if (state === 'locked') return res.status(429).json({ error: LOCK_MESSAGE });
  if (state === 'bad') return res.status(401).json({ error: 'Mot de passe incorrect.' });
  res.json({ ok: true });
});

module.exports = router;
