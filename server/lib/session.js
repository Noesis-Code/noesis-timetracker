// Système de session — chantier 1 de l'échéance du 11 septembre 2026
// (noesis-timetracker-echeance-11-septembre.md), demandé en urgence par la
// discussion Sécurité (noesis-timetracker-securite.md, audit du 6 septembre) :
// jusqu'ici, `server/lib/auth.js` le documentait lui-même, CHAQUE route
// acceptait un `userId` fourni par le client (query/body/params) et le
// croyait sur parole — connaître ou deviner l'UUID d'un autre profil
// suffisait à agir à sa place. Ce module remplace ça par un vrai témoin de
// session signé côté serveur.
//
// Choix volontairement simple, sans nouvelle dépendance npm (aucun
// `npm install` à faire faire à Emilien pour que ce chantier atterrisse
// avant le 9 septembre, et la règle du projet est "aucune dépendance
// nécessitant une compilation native" — autant ne pas en ajouter du tout
// ici) : un jeton "payload.signature", HMAC-SHA256, posé dans un cookie
// httpOnly + Secure + SameSite=Lax. Pas de table `sessions` en base : le
// jeton se suffit à lui-même (signature + expiration), donc pas de
// migration server/db.js pour ce chantier, et une révocation immédiate
// n'est pas nécessaire ici (cas d'usage : suppression de compte, qui efface
// déjà l'utilisateur — voir server/routes/profile.js).
//
// ⚠️ Mise à jour du 7 septembre 2026 (discussion "Sécurité — Réglages
// utilisateur", panneau Réglages côté utilisateur) : le paragraphe
// ci-dessus n'est plus tout à fait exact. Le jeton reste auto-suffisant
// (toujours pas de registre listant les sessions individuelles — donc pas
// de "voir/révoquer CETTE session précise"), mais une révocation GLOBALE
// est maintenant possible via `users.sessionEpoch` (migration additive,
// server/db.js) : chaque jeton embarque l'epoch en vigueur au moment où il
// a été signé (voir sign/verify), et bumpSessionEpoch(userId) les invalide
// tous d'un coup en incrémentant cette colonne. Utilisé par
// POST /api/session/logout-all (bouton "Se déconnecter de tous les
// appareils") et automatiquement après un changement de PIN réussi (voir
// server/routes/profile.js, POST /profile/:id/set-pin) — un PIN qui a pu
// être vu par quelqu'un d'autre ne sert plus à rien une fois changé, sur
// AUCUN appareil sauf celui qui vient de faire le changement (qui reçoit
// aussitôt un témoin frais).
//
// Secret de signature : généré une fois puis persisté dans un fichier HORS
// du dépôt plutôt que de dépendre d'une variable d'environnement à
// configurer chez l'hébergeur — ça permet au chantier de fonctionner
// immédiatement après un simple git push, sans étape manuelle
// supplémentaire avant le 9 septembre. Un opérateur qui préfère maîtriser
// lui-même le secret peut toujours poser NOESIS_SESSION_SECRET ; s'il est
// présent, il prime sur le fichier.
//
// ⚠️ Écrit dans NOESIS_DATA_DIR (le volume persistant `/data` sur Railway,
// voir server/db.js), PAS à côté du code : `main` part en production à
// chaque `git push` (aucun environnement de préproduction, voir
// noesis-timetracker-echeance-11-septembre.md), ce qui reconstruit
// entièrement le conteneur — un secret écrit dans le dépôt/l'image serait
// perdu à CHAQUE déploiement, déconnectant tout le monde à chaque mise à
// jour de l'app. Le volume, lui, survit aux redéploiements comme la base.
// Conséquence assumée si ce fichier est un jour régénéré ou perdu (ou si
// NOESIS_SESSION_SECRET change) : tout le monde est déconnecté d'un coup —
// pas de perte de données, juste une redemande de code PIN au prochain
// appel protégé (voir la logique côté client dans public/app.js, section
// "DÉMARRAGE").
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { isValidTimezone, DEFAULT_TIMEZONE, runWithTimezone } = require('./dates');

const COOKIE_NAME = 'noesis_session';
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 180; // 180 jours — persistant comme l'était l'id en localStorage
const DATA_DIR = process.env.NOESIS_DATA_DIR
  ? path.resolve(process.env.NOESIS_DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');
const SECRET_PATH = path.join(DATA_DIR, 'session-secret');

let cachedSecret = null;

function getSecret() {
  if (cachedSecret) return cachedSecret;
  if (process.env.NOESIS_SESSION_SECRET) {
    cachedSecret = process.env.NOESIS_SESSION_SECRET;
    return cachedSecret;
  }
  try {
    const fromFile = fs.readFileSync(SECRET_PATH, 'utf8').trim();
    if (fromFile) {
      cachedSecret = fromFile;
      return cachedSecret;
    }
  } catch (err) {
    // Fichier absent : première exécution, on le crée ci-dessous.
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    // Défensif : server/db.js crée déjà DATA_DIR au chargement (et est
    // require() avant ce module dans server/index.js), mais ne pas en
    // dépendre silencieusement si l'ordre changeait un jour.
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SECRET_PATH, generated, { mode: 0o600 });
  } catch (err) {
    // Écriture impossible (permissions, disque en lecture seule) : on
    // continue quand même avec un secret en mémoire plutôt que de faire
    // planter le serveur — conséquence : il changera à chaque redémarrage,
    // déconnectant tout le monde, mais rien de pire qu'avant ce chantier.
    console.error('[session] Impossible d\'écrire .session-secret, secret non persisté :', err.message);
  }
  cachedSecret = generated;
  return cachedSecret;
}

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

// `epoch` = server/db.js:users.sessionEpoch au moment où CE témoin a été
// signé (voir "Déconnexion de tous les appareils" plus bas). Un appel à
// bumpSessionEpoch(userId) fait mécaniquement diverger tout témoin déjà
// émis de l'epoch courante en base — c'est ce qui les révoque tous d'un
// coup, sans registre de sessions individuelles.
// `act` = dernière activité (inactivité des comptes entreprise) ; `ra` = dernière revérification du mot de passe (export), 30 oct. 2026.
function sign(userId, epoch, extra) {
  const now = Date.now();
  const payload = JSON.stringify({ userId, epoch: epoch || 0, exp: now + MAX_AGE_MS, act: now, ...(extra && extra.ra ? { ra: extra.ra } : {}), ...(extra && extra.pk ? { pk: extra.pk } : {}) });
  const b64 = base64url(payload);
  const sig = crypto.createHmac('sha256', getSecret()).update(b64).digest('base64url');
  return b64 + '.' + sig;
}

// Renvoie {userId, epoch} (jamais juste une chaîne) — voir readSessionClaims
// pour la comparaison avec l'epoch courante en base.
function verify(token) {
  if (!token || typeof token !== 'string') return null;
  const idx = token.lastIndexOf('.');
  if (idx === -1) return null;
  const b64 = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto.createHmac('sha256', getSecret()).update(b64).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
  } catch (err) {
    return null;
  }
  if (!payload || typeof payload.userId !== 'string' || !payload.userId) return null;
  if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
  // epoch absente : témoin posé avant le chantier "déconnexion de tous les
  // appareils" (7 septembre 2026) — traité comme 0 pour ne déconnecter
  // personne au moment de ce déploiement (la colonne sessionEpoch démarre
  // elle aussi à 0 pour tout le monde, voir server/db.js).
  const epoch = typeof payload.epoch === 'number' ? payload.epoch : 0;
  return { userId: payload.userId, epoch, act: Number(payload.act) || 0, ra: Number(payload.ra) || 0, pk: Number(payload.pk) || 0 };
}

// Parseur minimal, suffisant pour un seul cookie de valeur : pas besoin
// d'une dépendance pour ça.
function parseCookieHeader(header) {
  const out = {};
  if (!header) return out;
  header.split(';').forEach((part) => {
    const eq = part.indexOf('=');
    if (eq === -1) return;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  });
  return out;
}

// Comptes entreprise (30 oct. 2026, confidentialité) : session expirée après 1 heure sans appel ; comptes individuels inchangés.
const IDLE_ENTREPRISE_MS = 60 * 60 * 1000;
// Export du compte : servi seulement après une revérification du mot de passe de moins de 5 min (sur CETTE session).
const REAUTH_MS = 5 * 60 * 1000;

function readSessionClaims(req) {
  const cookies = parseCookieHeader(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  const claims = verify(token);
  if (!claims) return null;
  // Déconnexion de tous les appareils (7 septembre 2026, section Sécurité du
  // panneau Réglages) : un témoin dont l'epoch ne correspond plus à celle en
  // base a été révoqué par bumpSessionEpoch — traité exactement comme un
  // témoin expiré ou mal signé (silencieux, jamais une erreur qui ferait
  // planter la requête : c'est requireAuth, plus bas, qui décide si
  // l'absence de session doit refuser la requête).
  const row = db.prepare('SELECT sessionEpoch, accountType FROM users WHERE id = ?').get(claims.userId);
  if (!row) return null; // profil supprimé entre-temps
  if (claims.epoch !== (row.sessionEpoch || 0)) return null;
  claims.entreprise = row.accountType === 'entreprise';
  if (claims.entreprise && !(Date.now() - claims.act <= IDLE_ENTREPRISE_MS)) {
    require('./horaire-ephemere').clear(claims.userId); // session expirée : mémoire Horaire effacée
    return null;
  }
  return claims;
}

// Revérification du mot de passe (export) : re-signe le témoin de CETTE session avec l'heure de la vérification.
function markReauth(req, res) {
  const claims = req.sessionClaims;
  if (!claims) return;
  const token = sign(claims.userId, claims.epoch, { ra: Date.now() });
  res.append('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieAttributes(req, Math.floor(MAX_AGE_MS / 1000)).join('; ')}`);
}

// Activer/retirer Face ID : revérification récente (« ra ») OU connexion toute fraîche par code ou Face ID (« pk »).
function hasPasskeyGrant(req) {
  const pk = req.sessionClaims && req.sessionClaims.pk;
  return hasRecentReauth(req) || (!!pk && Date.now() - pk < REAUTH_MS);
}

function hasRecentReauth(req) {
  const ra = req.sessionClaims && req.sessionClaims.ra;
  return !!ra && Date.now() - ra < REAUTH_MS;
}

// `req.secure` reflète déjà X-Forwarded-Proto grâce à `app.set('trust
// proxy', 1)` posé dans server/index.js — donc correct aussi bien derrière
// Railway qu'en local. Secure seulement quand la requête est effectivement
// en HTTPS : sinon un test en local (http://localhost) ne recevrait jamais
// le cookie retour, puisqu'un navigateur n'envoie un cookie Secure que sur
// une origine https.
function cookieAttributes(req, maxAgeSeconds) {
  const parts = [
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + maxAgeSeconds,
  ];
  if (req.secure) parts.push('Secure');
  return parts;
}

// opts.passkeyGrant : la connexion vient de prouver la personne (code courriel ou Face ID) ; le témoin porte une autorisation de 5 min limitée à activer/retirer Face ID (jamais l'export ni la suppression du compte, qui gardent la revérification « ra »).
function setSessionCookie(req, res, userId, opts) {
  const row = db.prepare('SELECT sessionEpoch FROM users WHERE id = ?').get(userId);
  const token = sign(userId, row ? row.sessionEpoch || 0 : 0, opts && opts.passkeyGrant ? { pk: Date.now() } : undefined);
  const attrs = cookieAttributes(req, Math.floor(MAX_AGE_MS / 1000));
  res.append('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs.join('; ')}`);
}

// Renouvelle le témoin de CETTE session (même personne, mêmes droits « ra » et « pk », échéance repoussée de 180 jours). Appelé à chaque ouverture de l'app (GET /session/me) :
// la coque iOS (WKWebView) n'écrit pas toujours un témoin sur disque tout de suite ; l'ouvrir de nouveau le reposte et empêche qu'une session de plusieurs semaines expire (11 déc. 2026).
function renewSessionCookie(req, res) {
  const sc = req.sessionClaims;
  if (!sc) return;
  const token = sign(sc.userId, sc.epoch, { ra: sc.ra, pk: sc.pk });
  res.append('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieAttributes(req, Math.floor(MAX_AGE_MS / 1000)).join('; ')}`);
}

function clearSessionCookie(req, res) {
  const attrs = cookieAttributes(req, 0);
  res.append('Set-Cookie', `${COOKIE_NAME}=; ${attrs.join('; ')}`);
}

// Section Sécurité du panneau Réglages, côté UTILISATEUR (7 septembre 2026)
// — "se déconnecter de tous les appareils". Révoque INSTANTANÉMENT tous les
// témoins déjà émis pour cet utilisateur, quel que soit l'appareil qui les
// présente (voir verify/readSessionClaims ci-dessus) : aucun registre de
// sessions individuelles n'existe (le témoin est auto-suffisant, voir
// l'en-tête de ce fichier), donc pas de révocation ciblée par appareil
// possible sans un chantier plus lourd (table `sessions`) — hors périmètre
// retenu pour l'échéance du 11 septembre. N'affecte que cette seule colonne :
// profil, historique, activités... restent intacts.
function bumpSessionEpoch(userId) {
  db.prepare('UPDATE users SET sessionEpoch = sessionEpoch + 1 WHERE id = ?').run(userId);
}

// Posé sur TOUTE requête API (voir server/index.js) : ne bloque jamais rien
// lui-même, se contente de résoudre req.userId (ou null) depuis le témoin.
// C'est requireAuth ci-dessous, posé route par route, qui décide si
// l'absence de session doit refuser la requête.
//
// ⚠️ Résout aussi req.timezone (9 septembre 2026, demande d'Emilien :
// « assure-toi que le fuseau horaire de l'app s'ajuste automatiquement au
// fuseau horaire du téléphone de l'utilisateur »). Jusqu'ici le serveur
// entier tournait sur un seul fuseau fixe (America/Toronto, posé une fois
// pour toutes par server/index.js le 30 août 2026 pour corriger les
// sessions mal datées sur un conteneur Railway en UTC) — correct pour un
// public d'abord québécois/ontarien, mais pas pour un membre ailleurs au
// Canada (le lancement du 11 septembre vise tout le pays, voir
// noesis-timetracker-conformite-loi25.md). Le client envoie désormais son
// fuseau IANA dans l'en-tête X-Client-Tz à chaque appel (voir la fonction
// api() partagée dans public/app.js) ; posé ici, sur TOUTE requête, plutôt
// que route par route, pour qu'aucun appelant n'ait à s'en souvenir. Un
// en-tête absent, malformé, ou qui n'est pas un fuseau IANA reconnu retombe
// silencieusement sur DEFAULT_TIMEZONE — jamais une erreur, jamais un blocage
// de la requête : un client plus ancien (avant ce chantier) continue de
// fonctionner exactement comme avant.
// Dernière activité (fermeture des comptes inactifs, server/lib/inactiveaccounts.js) :
// au plus une écriture par jour et par compte, jamais bloquante. Une reconnexion
// remet aussi users.inactiveNoticeAt à NULL (annule l'avis de suppression).
const SEEN_THROTTLE_MS = 24 * 3600 * 1000;
const lastSeenWrite = new Map();
function touchLastSeen(userId) {
  const nowMs = Date.now();
  if (nowMs - (lastSeenWrite.get(userId) || 0) < SEEN_THROTTLE_MS) return;
  lastSeenWrite.set(userId, nowMs);
  try {
    db.prepare('UPDATE users SET lastSeenAt = ?, inactiveNoticeAt = NULL WHERE id = ?').run(new Date(nowMs).toISOString(), userId);
  } catch (err) {
    lastSeenWrite.delete(userId);
  }
}

// Mot de passe fort (26 oct. 2026) : un compte encore protégé par l'ancien code à 4-6 chiffres (users.passwordStrong = 0) n'a accès qu'à la connexion, à la session et au changement de mot de passe, tant qu'il n'en a pas choisi un fort.
const ONBOARDING_FREE = /^\/api\/(session\/|version$|password\/|passkey\/|auth\/|email-|profile(\/|$))/;
const PASSWORD_FREE = /^\/api\/(session\/|version$|password\/|profile\/[^/]+\/(set-pin|verify-pin)$)/;
// Courriel obligatoire pour tous (26 oct. 2026) : il sert à retrouver son compte (mot de passe oublié). Un compte plus ancien sans courriel valable n'a accès
// qu'à l'ajout de son courriel (PUT /api/profile/:id) tant qu'il n'est pas renseigné.
const EMAIL_VALID = { test: (v) => require('../../public/js/saisie').isValidEmail(v) }; // règle unique : public/js/saisie.js
const EMAIL_FREE = (req) => req.method === 'PUT' && /^\/api\/profile\/[^/]+$/.test(req.path);

function middleware(req, res, next) {
  req.sessionClaims = readSessionClaims(req);
  req.userId = req.sessionClaims ? req.sessionClaims.userId : null;
  if (req.userId) touchLastSeen(req.userId);
  // Entreprise : chaque appel repousse l'expiration (témoin re-signé au plus une fois par minute, revérification conservée).
  const sc = req.sessionClaims;
  // Mémoire Horaire éphémère : effacée quand cette session expire (1 heure sans appel, server/lib/horaire-ephemere.js).
  if (sc && sc.entreprise) require('./horaire-ephemere').sessionSeen(sc.userId);
  if (sc && sc.entreprise && Date.now() - sc.act > 60 * 1000) {
    res.append('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(sign(sc.userId, sc.epoch, { ra: sc.ra, pk: sc.pk }))}; ${cookieAttributes(req, Math.floor(MAX_AGE_MS / 1000)).join('; ')}`);
  }
  if (req.userId && req.path.indexOf('/api/') === 0 && !PASSWORD_FREE.test(req.path)) {
    const row = db.prepare('SELECT passwordStrong, email, onboardingStep FROM users WHERE id = ?').get(req.userId);
    // Arrivée à Profil ou Détails : tant qu'elle n'est pas passée, la session n'ouvre que le profil, la connexion et les clés d'accès (jamais les données de l'app). IA et Activités ont besoin des routes de l'app : elles restent ouvertes.
    if (row && (row.onboardingStep === 'profil' || row.onboardingStep === 'details') && !ONBOARDING_FREE.test(req.path)) return res.status(403).json({ error: 'Terminez votre arrivée pour continuer.', needsOnboarding: true, onboardingStep: row.onboardingStep });
    if (row && !row.passwordStrong) return res.status(403).json({ error: 'Choisissez un nouveau mot de passe pour continuer.', mustChangePassword: true });
    if (row && !EMAIL_VALID.test(String(row.email || '').trim()) && !EMAIL_FREE(req)) return res.status(403).json({ error: 'Ajoutez votre courriel pour continuer.', mustAddEmail: true });
  }
  // Sans session valide, une route qui répond « userId requis. » (400) doit dire « reconnecte-toi » (401 needsLogin) :
  // le client redemande alors le code au lieu d'afficher un écran vide (Feuille de route, Stats) sans explication.
  if (!req.userId) {
    const json = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode === 400 && body && body.error === 'userId requis.') {
        res.status(401);
        return json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
      }
      return json(body);
    };
  }
  const headerTz = req.get('X-Client-Tz');
  req.timezone = isValidTimezone(headerTz) ? headerTz : DEFAULT_TIMEZONE;
  runWithTimezone(req.timezone, next); // « aujourd'hui » des modules d'objectifs = jour du téléphone (dates.userToday)
}

function requireAuth(req, res, next) {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  next();
}

module.exports = {  middleware,
  requireAuth,
  setSessionCookie,
  clearSessionCookie,
  renewSessionCookie,
  bumpSessionEpoch,
  markReauth,
  hasRecentReauth,
  hasPasskeyGrant,
  getSecret,
  IDLE_ENTREPRISE_MS,
  REAUTH_MS,
};
