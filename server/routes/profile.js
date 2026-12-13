const express = require('express');
const { randomUUID } = require('node:crypto');
const db = require('../db');
const { makePinRecord, verifyPinRecord, isValidPinFormat, checkPasswordStrength, checkPin, LOCK_MESSAGE } = require('../lib/auth');
const { isInPalette, pairedColor } = require('../lib/theme');
const { MAX_ATTACHMENTS_PER_NOTE, validateAttachmentPayload } = require('../lib/attachments');
const { notifyCommunityPost } = require('../lib/push');
const { bumpSessionEpoch, setSessionCookie, requireAuth, hasRecentReauth } = require('../lib/session');
const { deleteAccountData } = require('../lib/accountdeletion');
const { createUser } = require('../lib/usercreate');
const { PRIVACY_VERSION, TERMS_VERSION, MARKETING_CONSENT_VERSION, AI_NOTICE_VERSION } = require('../lib/legalversions');
// Export de mes données personnelles (7 septembre 2026) — voir GET
// /profile/export plus bas et l'en-tête de server/lib/dataexport.js pour le
// détail du périmètre.
const { buildUserExport } = require('../lib/dataexport');
// Statistiques d'un profil VISITÉ (2 septembre 2026) — voir GET
// /profile/:userId/stats plus bas. Les deux fonctions sont importées et
// appelées TELLES QUELLES, en lecture seule : aucune ligne de
// server/lib/stats.js ni de server/routes/stats.js n'est modifiée par ce
// chantier (ce fichier appartient aux trois discussions Statistiques —
// Feuille de temps / Répartition / Graphique — voir la carte des zones dans
// noesis-timetracker-chantiers-en-cours.md).
const { breakdownForRange, chartBreakdownForUser } = require('../lib/stats');
const { periodRange } = require('../lib/period');
const { computeTrustScore } = require('../lib/trustscore');

const router = express.Router();

// 30 sept. 2026 (demande d'Emilien) : couleurs par défaut des profils = MÊME nuance que les activités (palette B « Minéral »).
// Remap des profils existants : staging seulement (server/lib/profilecolors-staging.js).
const PALETTE = ['#A04B52', '#A0674B', '#A0864B', '#83A04B', '#4BA075', '#4B98A0', '#4B75A0', '#594BA0', '#914BA0'];

// Longueur maximale d'un message du fil "Communauté" de Profil — même limite
// que le fil de discussion d'une activité partagée (voir MAX_MESSAGE_LENGTH
// dans server/routes/community.js).
const MAX_POST_LENGTH = 2000;

// Validation volontairement légère (format uniquement) : pas de vérification
// réelle (aucun SMS/email de confirmation envoyé) — juste de quoi filtrer
// une saisie manifestement incomplète ou invalide.
const { isValidEmail, normalizeEmail, isValidPhone, normalizePhone, toE164 } = require('../../public/js/saisie'); // règles uniques de saisie
const emailCode = require('../lib/emailcode');
const loginProof = require('../lib/loginproof');

// Langues proposées par l'interface (voir public/i18n.js). Le français est
// la langue par défaut de tout nouveau compte depuis le 9 septembre 2026
// (chantier « Français par défaut » de l'échéance du 11 septembre — la
// Charte de la langue française donne au consommateur québécois le droit
// d'être servi en français, et Noèsis cible d'abord des résidents du
// Québec). Entre le 29 août et le 9 septembre 2026, ce défaut avait été
// l'anglais ; les profils créés avant le 29 août étaient déjà en français.
// La traduction est entièrement côté client : cette valeur n'est qu'une
// préférence stockée avec le profil, elle ne change rien aux réponses du
// serveur (toujours rédigées en français, traduites à l'affichage par
// i18n.js).
const LANGS = ['en', 'fr'];
const DEFAULT_LANG = 'fr';

function pickColor() {
  const n = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  return PALETTE[n % PALETTE.length];
}

// ---------- Section "Projets" (voir profile_projects dans server/db.js) ----------
// Tags "Recherche" fixes d'un projet — liste fermée, jamais de tag libre :
// toute valeur hors de cet ensemble est silencieusement écartée (voir
// sanitizeSeeking). Tenue en phase avec la copie cliente SEEKING_TAGS dans
// public/app.js (clés identiques, ordre identique) — voir ce fichier pour
// les libellés/symboles affichés, qui restent une préoccupation purement
// d'affichage et n'ont donc rien à faire ici.
const SEEKING_TAGS = ['partners', 'clients', 'funding'];

function sanitizeSeeking(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  input.forEach((tag) => {
    if (SEEKING_TAGS.indexOf(tag) !== -1 && out.indexOf(tag) === -1) out.push(tag);
  });
  return out;
}

// Catégories/secteurs fixes d'un projet — liste fermée depuis le chantier
// "Simplification du formulaire de saisie Projets" (2 septembre 2026, texte
// libre avant cette date). Confirmée par Emilien. "Autre" est OBLIGATOIRE
// dans la liste : sans lui, un projet hors des onze premières catégories
// verrait sa valeur silencieusement écartée par sanitizeCategory()
// ci-dessous (même comportement que sanitizeSeeking pour un tag inconnu).
// Tenue en phase avec la copie cliente PROJECT_CATEGORIES dans
// public/app.js (mêmes valeurs, même ordre — utilisées telles quelles comme
// value/texte des <option> du <select>, pas de clé technique séparée ici,
// contrairement à SEEKING_TAGS).
const PROJECT_CATEGORIES = [
  'Commerce & e-commerce',
  'Mode & habillement',
  'Finance & investissement',
  'Technologie & logiciel',
  'Services professionnels & conseil',
  'Alimentation & restauration',
  'Santé & bien-être',
  'Éducation & formation',
  'Immobilier',
  'Marketing & création de contenu',
  'Artisanat & fabrication',
  'Autre',
];

function sanitizeCategory(input) {
  const value = (input || '').trim();
  return PROJECT_CATEGORIES.indexOf(value) !== -1 ? value : '';
}

// ---------- Droits de lecture d'un profil TIERS ----------
// 2 septembre 2026, demande d'Emilien (« perfectionner la découverte et la
// lecture des profils des autres utilisateurs ») : l'accès est désormais à
// DEUX niveaux, là où tout était auparavant réservé aux abonnés acceptés.
//
//  - Aperçu PUBLIC (tout membre identifié, abonné ou non) : projets et
//    statistiques. C'est ce qui permet de découvrir quelqu'un AVANT de
//    décider de le suivre — l'ancien tout-ou-rien rendait la découverte
//    circulaire : il fallait déjà être abonné accepté pour savoir si le
//    profil valait la peine d'être suivi.
//  - Réservé aux ABONNÉS acceptés : les messages "Communauté"
//    (profile_posts), partie conversationnelle du profil — même règle
//    d'accès que le flux "Suivi" de Communauté (followingFeedForUser dans
//    lib/community.js).
//
// "Membre identifié" = un userId qui existe réellement dans `users`, pas
// seulement une chaîne non vide : sans ce contrôle, un appel portant un
// viewerId inventé lirait les projets de n'importe qui.
function isKnownMember(viewerId) {
  if (!viewerId) return false;
  return !!db.prepare('SELECT 1 FROM users WHERE id = ?').get(viewerId);
}

function isAcceptedFollower(viewerId, ownerId) {
  if (!viewerId) return false;
  const row = db.prepare("SELECT 1 FROM follows WHERE followerId = ? AND followeeId = ? AND status = 'accepted'").get(viewerId, ownerId);
  return !!row;
}

// Projets + statistiques : aperçu public (voir ci-dessus).
function canViewProjects(viewerId, ownerId) {
  if (viewerId === ownerId) return true;
  return isKnownMember(viewerId);
}

// Messages "Communauté" : soi-même, ou abonné accepté.
function canViewPosts(viewerId, ownerId) {
  if (viewerId === ownerId) return true;
  return isAcceptedFollower(viewerId, ownerId);
}

// CONTENU SUIVI (7 septembre 2026, chantier « minimisation + confidentialité
// par défaut », décision d'Emilien) : ce que la personne enregistre et
// fabrique — noms de ses activités, totaux de temps, détail de ses projets —
// n'est visible que par elle-même ou par un abonné accepté.
//
// ⚠️ Volontairement une fonction DISTINCTE de canViewPosts, malgré une règle
// aujourd'hui identique. Les deux répondent à des questions différentes
// (« peut-il lire mes messages ? » / « peut-il voir sur quoi je passe mon
// temps ? ») : les garder séparées évite qu'un futur assouplissement de
// l'une ouvre l'autre en silence.
//
// ⚠️ Et volontairement PAS canViewProjects, qui reste « tout membre
// identifié » : celle-là gouverne encore la carte publique (identité
// minimale) ET le scope 'profile' des sondages (server/routes/polls.js,
// choix explicite d'Emilien du 3 septembre — un sondage doit pouvoir
// récolter des votes au-delà des seuls abonnés). Changer canViewProjects
// aurait fermé les sondages sans que personne ne le demande.
function canViewTrackedContent(viewerId, ownerId) {
  if (viewerId === ownerId) return true;
  return isAcceptedFollower(viewerId, ownerId);
}

// Relation d'abonnement du visiteur envers le profil visité (7 septembre
// 2026, ajout du bouton Suivre/Se désabonner directement sur la page de
// visite — voir GET /profile/:userId/public plus bas). Duplique
// volontairement relationFor() de server/routes/follows.js plutôt que
// d'importer ce fichier — même convention que SEEKING_TAGS, déjà dupliquée
// entre ces deux fichiers pour éviter une dépendance croisée entre deux
// chantiers distincts (Profil / Communauté-Abonnements).
function followRelation(viewerId, ownerId) {
  if (!viewerId || viewerId === ownerId) return { followId: null, followStatus: 'none' };
  const row = db.prepare(`
    SELECT id, status FROM follows WHERE followerId = ? AND followeeId = ?
    ORDER BY id DESC LIMIT 1
  `).get(viewerId, ownerId);
  return row ? { followId: row.id, followStatus: row.status } : { followId: null, followStatus: 'none' };
}

function projectRowOut(p) {
  return {
    id: p.id,
    name: p.name,
    description: p.description || '',
    seeking: JSON.parse(p.seeking || '[]'),
    externalLink: p.externalLink || null,
    startDate: p.startDate || null,
    category: p.category || null,
    position: p.position,
  };
}

// Annuaire léger, utilisé UNIQUEMENT par l'onboarding "J'ai déjà un profil"
// (public/app.js, loadUserListForOnboarding/renderOnbUserList/
// showOnbPinStep) pour retrouver son propre profil sur un nouvel appareil
// AVANT d'avoir la moindre session — impossible à fermer derrière
// requireAuth sans casser ce flux, qui est justement le seul moyen de se
// (re)connecter. Sécurité (chantier 1, point « fermer ou authentifier
// GET /api/users », noesis-timetracker-securite.md) : puisqu'elle ne peut
// pas être fermée, elle est minimisée au strict nécessaire à ce flux — id,
// name, color (affichage de la liste) et hasPin (pour proposer "définir un
// code" plutôt que "vérifier le code" sur un compte créé avant l'ajout de
// cette protection). `theme` et `createdAt`, jamais lus par ce flux, ont été
// retirés de la réponse : ni l'un ni l'autre n'étaient des données
// personnelles sensibles, mais autant ne renvoyer que ce qui sert vraiment
// (principe de minimisation, Loi 25). Si Communauté/Design ont besoin d'un
// autre usage de cet annuaire, GET /users/search (server/routes/follows.js)
// est la route enrichie prévue pour ça — à leur discrétion, hors périmètre
// de ce chantier.
// ⚠️ 7 septembre 2026 — INCIDENT 2026-001 FERMÉ (chantier « minimisation +
// confidentialité par défaut », décision d'Emilien).
//
// Cette route renvoyait la liste ENTIÈRE des profils, sans aucune session :
// n'importe qui, en navigation privée, obtenait l'annuaire complet des
// membres (id, prénom, couleur, « a un code »). Constaté en production par
// Emilien lui-même le 7 septembre 2026 ; consigné comme incident 2026-001
// dans noesis-timetracker-registre-incidents.md.
//
// Elle ne peut PAS être fermée derrière requireAuth : c'est le seul moyen de
// retrouver son propre profil sur un nouvel appareil AVANT d'avoir la
// moindre session (onboarding « J'ai déjà un profil », voir
// loadUserListForOnboarding dans public/app.js). D'où la correction retenue :
// **on garde la route ouverte, mais on retire l'énumération.**
//
//   - Sans paramètre `name`, la réponse est un tableau VIDE. Plus aucune
//     liste ne sort d'ici, quoi qu'il arrive.
//   - Avec `name`, la correspondance est EXACTE (COLLATE NOCASE) : il faut
//     déjà connaître le pseudo complet de la personne pour obtenir sa ligne.
//     Un préfixe ne suffit pas — sinon 26 requêtes d'une lettre chacune
//     reconstitueraient l'annuaire.
//
// Ce qui sort reste minimisé au strict nécessaire à ce flux : id, name,
// color (affichage de la ligne) et hasPin (proposer « définir un code »
// plutôt que « vérifier le code » sur un compte créé avant cette
// protection).
//
// ⚠️ Limite assumée, à connaître : cette route confirme toujours l'EXISTENCE
// d'un pseudo (et, depuis le 8 septembre, d'une paire prénom+nom) à qui le
// devine exactement. C'est le prix d'une récupération de compte sans mot de
// passe ni courriel de vérification. Le chantier « mot de passe à la place
// du NIP » (reporté après le 11 septembre) est ce qui permettra de la fermer
// complètement.
//
// ⚠️ 8 septembre 2026 — chantier « Connexion / Création de compte », trois
// changements liés à la décision d'Emilien de permettre les prénoms en
// double (voir server/db.js, "usersNameStillGloballyUnique") :
//
//   1. `name` seul n'est plus unique dans la base : cette route accepte
//      DÉSORMAIS aussi `lastName` en paramètre et, s'il est fourni (non
//      vide), exige que les DEUX correspondent exactement (même logique
//      COLLATE NOCASE) — jamais de liste par prénom seul dès qu'un nom de
//      famille est en jeu, ce qui redeviendrait une petite énumération si
//      plusieurs personnes partagent un prénom.
//   2. `lastName` reste facultatif pour ne pas exclure les tout premiers
//      profils créés avant le 29 août 2026 (Emilien, Gaspard), dont le nom
//      de famille en base peut être NULL/vide tant qu'ils ne l'ont pas
//      renseigné depuis Réglages > Identité — sans cette tolérance, un tel
//      profil deviendrait irrécupérable sur un nouvel appareil. Laisser le
//      champ vide ne matche donc QUE les comptes dont le nom de famille est
//      lui-même NULL/vide (`COALESCE(lastName, '')`) : ça ne réintroduit
//      aucune énumération par prénom seul pour un compte qui, lui, a un nom
//      de famille renseigné.
//   3. Le nom de famille n'est JAMAIS renvoyé dans la réponse (toujours
//      minimisée à id/name/color/hasPin) : il ne sert qu'à filtrer côté
//      serveur, jamais à identifier quelqu'un d'autre dans la réponse.
//   LIMIT 2 (abaissé de 5) reste une ceinture, pas une béance : la paire est
//   désormais unique en base pour tout compte ayant un nom de famille
//   (index `uniq_user_name_lastname`) — il ne devrait jamais y avoir plus
//   d'une ligne, LIMIT 2 permet seulement de distinguer "0 ou 1" (normal) de
//   "2 et plus" (anomalie de données, ou plusieurs comptes grand-père sans
//   nom de famille partageant le même prénom) sans jamais se comporter
//   comme un listing.
// 8 septembre 2026 (discussion « Connexion / Création de compte », demande
// directe d'Emilien) : le nom de famille est désormais renvoyé dans la
// réponse, alors qu'il était volontairement omis jusqu'ici (minimisation
// liée à l'incident 2026-001, voir le commentaire plus haut). Décision
// assumée et cadrée avec Emilien (`AskUserQuestion`) : cette route reste
// pré-session, publique, sans authentification, donc l'élargissement
// n'est acceptable QUE parce que le nom de famille renvoyé est TOUJOURS
// exactement celui que l'appelant vient lui-même de saisir pour obtenir
// une correspondance exacte — un utilisateur qui ne connaît pas déjà le
// nom de famille exact n'obtient aucun résultat (voir la clause
// COALESCE ci-dessous), donc rien n'est exposé qui ne soit pas déjà
// connu de l'appelant. Cette route reste une recherche par correspondance
// exacte, jamais un listing : ne pas réintroduire ici un paramètre
// permettant de lister sans connaître le nom de famille au préalable.
// ⚠️ 10 septembre 2026 (discussion « Connexion / Création de compte »,
// demande directe d'Emilien) : un paramètre `q` est ajouté ci-dessous pour
// une recherche par SOUS-CHAÎNE (façon « ctrl+f ») sur l'écran « J'ai déjà
// un profil », en plus de la branche `name`/`lastName` EXACTE ci-dessous
// (laissée inchangée — toujours utilisée ailleurs pour la revérification
// d'un profil local mémorisé, voir public/app.js ~L11800). Cette branche `q`
// outrepasse SCIEMMENT l'avertissement du 7 septembre 2026 (incident
// 2026-001) contre un paramètre de listing sur cette route publique et non
// authentifiée : cadré avec Emilien via deux tours d'`AskUserQuestion` (sa
// première réponse demandait à la fois une recherche libre ET zéro risque
// d'énumération, ce qui est contradictoire sur une route publique — signalé
// explicitement, puis re-tranché : minimiser le risque plutôt que
// l'éliminer). Minimisation retenue : seuil minimal de caractères tapés
// avant que la recherche ne parte (USERS_SEARCH_MIN_LENGTH) et résultats
// plafonnés (USERS_SEARCH_MAX_RESULTS).
// 10 septembre 2026 (même jour, second retour d'Emilien) : le nom de famille
// COMPLET est désormais renvoyé (et non plus seulement son initiale, comme
// dans la toute première version de cette branche) — décision assumée par
// Emilien : une ligne dédiée a été ajoutée aux conditions d'utilisation
// (voir claude/noesis-timetracker-conditions-utilisation.md et le modal
// « Conditions d'utilisation » de l'app) informant qu'un nom complet peut
// apparaître à l'écran dès qu'un visiteur tape une suite de 3 caractères
// qu'il contient. Ceci n'est pas un avis juridique : à faire valider par un
// conseil légal si Emilien le souhaite.
const USERS_SEARCH_MIN_LENGTH = 3;
const USERS_SEARCH_MAX_RESULTS = 5;
function escapeSqliteLike(s) {
  return s.replace(/[\\%_]/g, (c) => '\\' + c);
}
// 10 oct. 2026 (trame 4) : 20 requêtes par minute et par IP (compteur en mémoire) sur cette route publique.
const USERS_RATE_LIMIT = 20;
const USERS_RATE_WINDOW_MS = 60 * 1000;
const usersRateHits = new Map();
function usersRateLimited(ip) {
  const now = Date.now();
  if (usersRateHits.size > 5000) {
    usersRateHits.forEach((v, k) => { if (now - v.start >= USERS_RATE_WINDOW_MS) usersRateHits.delete(k); });
  }
  let e = usersRateHits.get(ip);
  if (!e || now - e.start >= USERS_RATE_WINDOW_MS) { e = { start: now, n: 0 }; usersRateHits.set(ip, e); }
  e.n += 1;
  return e.n > USERS_RATE_LIMIT;
}
// Limite par IP sur la connexion (verify-pin) : empêche d'essayer des comptes
// différents en rafale. En mémoire, par minute.
const LOGIN_IP_LIMIT = 10;
const loginIpHits = new Map();
function loginIpLimited(ip) {
  const now = Date.now();
  if (loginIpHits.size > 5000) {
    loginIpHits.forEach((v, k) => { if (now - v.start >= USERS_RATE_WINDOW_MS) loginIpHits.delete(k); });
  }
  let e = loginIpHits.get(ip);
  if (!e || now - e.start >= USERS_RATE_WINDOW_MS) { e = { start: now, n: 0 }; loginIpHits.set(ip, e); }
  e.n += 1;
  return e.n > LOGIN_IP_LIMIT;
}
router.get('/users', (req, res) => {
  if (usersRateLimited(req.ip || 'inconnu')) return res.status(429).json({ error: 'Trop de recherches. Réessayez dans une minute.' });
  const q = (req.query.q || '').trim();
  if (q) {
    if (q.length < USERS_SEARCH_MIN_LENGTH) return res.json([]);
    const rows = db.prepare(
      "SELECT id, name, lastName, color, pin FROM users " +
      "WHERE directoryConsent = 1 AND (name || ' ' || COALESCE(lastName, '')) LIKE '%' || ? || '%' ESCAPE '\\' " +
      "LIMIT ?"
    ).all(escapeSqliteLike(q), USERS_SEARCH_MAX_RESULTS);
    // Un profil qui n'a PAS accepté d'être listé reste trouvable par son nom complet EXACT (prénom puis nom de famille, majuscules ignorées) :
    // sans cela il ne pourrait pas se connecter. Jamais par une saisie partielle, jamais dans une liste (29 oct. 2026, décision d'Émilien).
    const words = q.split(/\s+/).filter(Boolean);
    for (let i = 1; i <= words.length && rows.length < USERS_SEARCH_MAX_RESULTS; i++) {
      const first = words.slice(0, i).join(' '), last = words.slice(i).join(' ');
      db.prepare("SELECT id, name, lastName, color, pin FROM users WHERE COALESCE(directoryConsent, 0) <> 1 AND name = ? COLLATE NOCASE AND COALESCE(lastName, '') = ? COLLATE NOCASE LIMIT 2")
        .all(first, last).forEach((u) => { if (!rows.some((r) => r.id === u.id)) rows.push(u); });
    }
    // Compte entreprise : le nom de l'entreprise OU celui du responsable suffit (exact, majuscules ignorées), ou les deux (30 oct. 2026, Émilien).
    if (rows.length < USERS_SEARCH_MAX_RESULTS) {
      db.prepare("SELECT id, name, lastName, color, pin FROM users WHERE accountType = 'entreprise' AND COALESCE(directoryConsent, 0) <> 1 AND (name = ? COLLATE NOCASE OR COALESCE(lastName, '') = ? COLLATE NOCASE) LIMIT 2")
        .all(q, q).forEach((u) => {
          if (rows.some((r) => r.id === u.id)) return;
          // On n'affiche que ce que la personne a écrit : le nom de l'entreprise seul, ou celui du responsable seul (jamais l'autre moitié).
          const isName = String(u.name || '').toLowerCase() === q.toLowerCase();
          rows.push({ ...u, _only: isName ? 'name' : 'last' });
        });
    }
    rows.length = Math.min(rows.length, USERS_SEARCH_MAX_RESULTS);
    return res.json(rows.map((u) => ({
      id: u.id,
      name: u._only === 'last' ? u.lastName : u.name,
      lastName: u._only ? '' : (u.lastName || ''),
      color: u.color,
      hasPin: !!u.pin,
    })));
  }
  const name = (req.query.name || '').trim();
  const lastName = (req.query.lastName || '').trim();
  if (!name) return res.json([]);
  const rows = db.prepare(
    "SELECT id, name, lastName, color, pin FROM users WHERE name = ? COLLATE NOCASE AND COALESCE(lastName, '') = ? COLLATE NOCASE LIMIT 2"
  ).all(name, lastName);
  res.json(rows.map((u) => ({ id: u.id, name: u.name, lastName: u.lastName || '', color: u.color, hasPin: !!u.pin })));
});

// Création de profil (initialisation de l'app). Un code PIN (4 à 6
// chiffres) est obligatoire dès la création : c'est ce qui empêche
// quelqu'un d'autre de récupérer ce profil juste en connaissant le prénom.
// Depuis le 29 août 2026, l'identité complète (nom de famille, téléphone,
// email) est également demandée dès la création — voir public/js/saisie.js
// plus haut et le commentaire sur les colonnes correspondantes dans
// server/db.js pour les profils créés avant ce changement. Le thème démarre
// toujours en sombre (défaut de toute l'app) ; il se change ensuite depuis
// Paramètres.
router.post('/profile', (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Le prénom (ou pseudo) est requis.' });

  const lastName = (req.body.lastName || '').trim();
  if (!lastName) return res.status(400).json({ error: 'Le nom de famille est requis.' });

  const phone = normalizePhone(req.body.phone);
  if (!isValidPhone(phone)) return res.status(400).json({ error: 'Indiquez un numéro de téléphone avec au moins 7 chiffres.' });

  const email = normalizeEmail(req.body.email);
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Indiquez une adresse courriel valide (ex. nom@domaine.com).' });

  // Preuve de possession du courriel (10 déc. 2026) : sans le code à 6 chiffres reçu à cette adresse (/email-code), aucun compte n'est créé.
  // Vérifiée avant les contrôles d'unicité (aucune énumération des courriels existants) ; le code n'est consommé qu'à la création.
  const proof = String(req.body.emailCode || '').trim();
  if (!/^[0-9]{6}$/.test(proof) || !emailCode.check(email.toLowerCase(), proof, 'login', req.ip || 'inconnu')) return res.status(403).json({ error: 'Confirmez votre courriel avec le code reçu.', needsCode: true });

  const pin = (req.body.pin || '').trim();
  const strength = checkPasswordStrength(pin);
  if (!strength.ok) return res.status(400).json({ error: strength.error });

  // Unicité : la PAIRE prénom + nom de famille (8 septembre 2026, décision
  // d'Emilien — voir server/db.js, "usersNameStillGloballyUnique", pour le
  // raisonnement complet et la migration). Avant ce jour, le prénom seul
  // était unique dans toute l'app ; deux personnes peuvent désormais
  // partager le même prénom tant que leur nom de famille diffère — c'est ce
  // qui rend la recherche combinée de GET /users (plus bas) nécessaire.
  const existing = db.prepare(
    'SELECT id FROM users WHERE name = ? COLLATE NOCASE AND lastName = ? COLLATE NOCASE'
  ).get(name, lastName);
  if (existing) return res.status(409).json({ error: `"${name} ${lastName}" existe déjà. Choisissez un autre prénom ou nom, ou récupérez votre profil si c'est vous.` });

  // 10 oct. 2026 : adresse déjà utilisée = message clair (avant, erreur 500 HTML illisible côté appli).
  const emailTaken = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email);
  if (emailTaken) return res.status(409).json({ error: 'Cette adresse courriel est déjà associée à un profil. Récupérez votre profil (« J\'ai déjà un profil sur cette app ») ou utilisez une autre adresse.' });

  // Trame 5 : preuve d'acceptation — refus côté serveur si la case CGU/Politique n'est pas cochée.
  if (req.body.termsAccepted !== true) return res.status(400).json({ error: 'Vous devez accepter les conditions d\'utilisation et la politique de confidentialité.' });

  const lang = LANGS.indexOf(req.body.lang) !== -1 ? req.body.lang : DEFAULT_LANG;

  // Sécurité : la couleur doit faire partie de la palette du thème de
  // création ('dark') — une valeur libre serait stockée telle quelle puis
  // réinjectée sans échappement (style="background:<color>") dans de
  // nombreux endroits côté client (voir public/app.js), ce qui permettrait
  // une XSS stockée via un profil de couleur forgé.
  if (req.body.color !== undefined && !isInPalette(req.body.color, 'dark')) {
    return res.status(400).json({ error: 'Couleur invalide.' });
  }
  const color = (req.body.color || pickColor());
  if (!emailCode.consume(email.toLowerCase(), 'login')) return res.status(403).json({ error: 'Confirmez votre courriel avec le code reçu.', needsCode: true }); // usage unique
  // shareProfile démarre toujours à 1 : le partage de profil avec ses
  // abonnés n'est plus un choix (voir le commentaire sur PUT ci-dessous et
  // la migration correspondante dans server/db.js pour les profils déjà
  // existants créés avant ce changement).
  // Trames 2/4/5 : consentement commercial (absent = faux), annuaire de connexion (valeur de la case), preuve d'acceptation.
  const { id, createdAt, marketingConsent, directoryConsent } = createUser({ name, lastName, phone, email, color, pin, lang, marketingConsent: req.body.marketingConsent === true, directoryConsent: req.body.directoryConsent === true, accountType: req.body.accountType });
  // Système de session (chantier 1) : la création d'un profil vaut
  // connexion — le témoin posé ici est ce qui authentifiera ensuite chaque
  // appel de ce profil, plutôt que l'id renvoyé ci-dessous (gardé pour
  // l'affichage côté client, plus jamais comme preuve d'identité serveur).
  db.prepare('UPDATE users SET emailProvenAt = ? WHERE id = ?').run(new Date().toISOString(), id); // courriel prouvé par le code consommé plus haut
  setSessionCookie(req, res, id);
  res.status(201).json({ id, name, lastName, phone, email, color, createdAt, theme: 'dark', lang, shareProfile: true, avatar: null, contactShareEmail: false, contactSharePhone: false, communityNotifyEnabled: true, marketingConsent: !!marketingConsent, marketingConsentAt: createdAt, marketingConsentAsked: true, directoryConsent: !!directoryConsent });
});

// ---------- Fil "Communauté" de la zone Discussion de Profil ----------
// Voir le commentaire sur la table profile_posts dans server/db.js : scopé
// au seul profil courant, remplace le bouton "Envoyer à la communauté" de
// l'ancienne zone "Note" du Chrono (retirée le 31 août 2026, avec tout le
// reste de cette zone — voir server/routes/timer.js).
//
// IMPORTANT : cette route DOIT rester déclarée avant GET /profile/:id
// ci-dessous — sinon Express matcherait "/profile/posts" contre ":id" (avec
// id = "posts") et cette route ne serait jamais atteinte. Les autres routes
// /profile/posts... (POST, DELETE, pièces jointes) n'ont pas ce problème :
// leur nombre de segments d'URL diffère de celui des routes /profile/:id
// existantes, donc l'ordre ne compte pas pour elles — laissées à la fin du
// fichier avec le reste de ce chantier, par lisibilité.
function postAttachmentsFor(postId) {
  return db.prepare(`SELECT id, fileName, mimeType, sizeBytes, dataUrl, createdAt
                      FROM profile_post_attachments WHERE postId = ? ORDER BY createdAt ASC`).all(postId);
}

router.get('/profile/posts', (req, res) => {
  // Sécurité (chantier 1) : c'est le fil du profil COURANT (celui de
  // l'appelant), plus jamais un userId annoncé par le client.
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  const userId = req.userId;
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  // Les 200 messages les plus récents (DESC + LIMIT), remis ensuite en ordre
  // chronologique croissant — même principe que activityMessagesForUser dans
  // lib/community.js.
  const rows = db.prepare(`SELECT id, body, createdAt FROM profile_posts WHERE userId = ? ORDER BY createdAt DESC, id DESC LIMIT 200`).all(userId);
  rows.reverse();
  rows.forEach((row) => { row.attachments = postAttachmentsFor(row.id); });
  res.json(rows);
});

// Export de mes données personnelles (7 septembre 2026, candidate n°1 de
// l'audit des sections manquantes du panneau Réglages — voir
// noesis-timetracker-parametres.md). Route STATIQUE, déclarée AVANT
// GET /profile/:id (même piège d'ordre Express que /profile/posts
// ci-dessus, déjà rencontré trois fois sur ce fichier — voir la carte
// Profil dans noesis-timetracker-chantiers-en-cours.md) : sans ça,
// "export" serait avalé comme une valeur de :id.
//
// Toujours l'utilisateur COURANT (req.userId, jamais un id fourni par le
// client) — même principe que /profile/posts au-dessus. Le détail du
// périmètre exact (ce qui est inclus, ce qui est strictement exclu parce
// qu'appartenant à un tiers) est documenté dans server/lib/dataexport.js.
router.get('/profile/export', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  // Confidentialité (30 oct. 2026) : l'export contient des noms de tiers (employés du module Horaire) ; servi seulement
  // après une revérification du mot de passe sur cette session (POST /api/session/reauth, moins de 5 min).
  if (!require('../lib/session').hasRecentReauth(req)) return res.status(403).json({ error: 'Confirmez votre mot de passe pour exporter vos données.', needsReauth: true });
  const data = buildUserExport(req.userId);
  if (!data) return res.status(404).json({ error: 'Profil introuvable.' });
  const fileDate = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="noesis-export-${fileDate}.json"`);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.json(data);
});

// Correction Sécurité (chantier 1, une fois la session posée — voir
// noesis-timetracker-securite.md) : cette route renvoyait lastName/phone/
// email pour N'IMPORTE QUEL id, à n'importe quel appelant. Avec req.userId
// désormais disponible (résolu depuis le témoin de session, jamais depuis
// :id), lastName/phone/email ne sortent que pour le titulaire du profil —
// même principe que GET /profile/:userId/public plus bas pour les champs
// publics. La route reste volontairement accessible sans authentification
// (comme /public) : elle sert aussi à afficher l'identité publique d'un
// tiers, seuls les trois champs sensibles sont gated.
router.get('/profile/:id', (req, res) => {
  const user = db.prepare('SELECT onboardingStartedAt, id, name, lastName, phone, email, color, createdAt, theme, lang, shareProfile, avatar, contactShareEmail, contactSharePhone, communityNotifyEnabled, marketingConsent, marketingConsentAt, directoryConsent, aiNoticeVersion, accountType, hideCompany, companyName, managerName, scoreShared, communitiesShown, profileType, profileDetail, onboardingStep, phoneVerifiedAt FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });
  const isOwner = req.userId === user.id;
  if (isOwner && user.hideCompany) { user.name = user.companyName || user.name; user.lastName = user.managerName || user.lastName; } // le titulaire voit le vrai nom de son entreprise ; les autres, seulement le responsable
  res.json({ id: user.id, name: user.name, lastName: isOwner ? (user.lastName || null) : null, phone: isOwner ? (user.phone || null) : null, email: isOwner ? (user.email || null) : null, color: user.color, createdAt: user.createdAt, theme: user.theme, lang: user.lang || DEFAULT_LANG, shareProfile: !!user.shareProfile, avatar: user.avatar || null, contactShareEmail: !!user.contactShareEmail, contactSharePhone: !!user.contactSharePhone, communityNotifyEnabled: !!user.communityNotifyEnabled, ...(isOwner ? { phoneVerified: !!user.phoneVerifiedAt, hasPassword: !!db.prepare('SELECT pin FROM users WHERE id = ?').get(user.id).pin, needsPassword: !db.prepare('SELECT pin FROM users WHERE id = ?').get(user.id).pin && (!user.onboardingStep || !!db.prepare('SELECT 1 FROM user_oauth WHERE userId = ?').get(user.id)), scoreShared: !!user.scoreShared, communitiesShown: !!user.communitiesShown, accountType: user.accountType, profileType: profileTypeOut(user.profileType), profileDetail: profileDetailOut(user), onboardingStep: user.onboardingStep || null, arrivalFresh: isOwner && isFreshArrival(user), hideCompany: !!user.hideCompany, marketingConsent: !!user.marketingConsent, marketingConsentAt: user.marketingConsentAt || null, marketingConsentAsked: !!user.marketingConsentAt, directoryConsent: !!user.directoryConsent, aiNoticeVersion: user.aiNoticeVersion || null, aiNoticeCurrentVersion: AI_NOTICE_VERSION } : {}) });
});

// Parcours d'arrivée d'un nouveau compte : profil -> détails -> IA -> activités. Le serveur garde l'étape en cours (reprise après une sortie) ; NULL = terminé.
const ONB_STEPS = ['profil', 'details', 'faceid', 'ia', 'activites']; // 'faceid' ajoutée le 13 déc. 2026 (Face ID, sans validation serveur) ; les comptes restés à 'ia' ou plus loin ne sont pas touchés
const PROFILE_TYPES = ['affaires', 'art', 'carriere', 'etudes', 'famille', 'sante', 'autre', 'entreprise', 'etudiant', 'independant', 'parent']; // 12 déc. 2026 : domaines ; les 4 dernières = anciennes valeurs, toujours acceptées
const LEGACY_PROFILE = { entreprise: 'affaires', independant: 'affaires', etudiant: 'etudes', parent: 'famille' }; // converties à la lecture (rien n'est réécrit en base)
// Domaine d'une entreprise (Détails) : liste fermée, clés sans accent ; les libellés sont traduits côté client.
const COMPANY_DOMAINS = ['agriculture', 'commerce', 'construction', 'culture', 'education', 'finance', 'immobilier', 'industrie', 'minier', 'restauration', 'sante', 'services', 'technologie', 'transport', 'autre'];
const profileTypeOut =(v) => (v ? (LEGACY_PROFILE[v] || v) : null);
const profileDetailOut = (u) => u.profileDetail || (u.profileType === 'entreprise' || u.profileType === 'independant' ? u.profileType : null);
// La paire prénom + nom de famille est unique (base). Nom de famille laissé vide si le prénom est libre ; sinon un repère court « #a3f9 », jamais un refus.
function freeLastName(name, selfId) {
  const taken = (l) => db.prepare('SELECT 1 FROM users WHERE name = ? COLLATE NOCASE AND lastName = ? COLLATE NOCASE AND id != ?').get(name, l, selfId || '');
  let out = '';
  for (let n = 0; taken(out) && n < 50; n++) out = '#' + randomUUID().slice(0, 4 + (n >> 3));
  return out;
}
router.put('/profile/onboarding', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  const user = db.prepare('SELECT id, name, lastName, accountType, profileType, profileDetail, onboardingStep, termsAcceptMethod, pin, phoneVerifiedAt FROM users WHERE id = ?').get(req.userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });
  const body = req.body || {};
  const step = ONB_STEPS.indexOf(body.step);
  if (step === -1) return res.status(400).json({ error: 'Étape invalide.' });
  const cur = ONB_STEPS.indexOf(user.onboardingStep);
  const out = (u) => res.json({ ok: true, onboardingStep: u.onboardingStep || null, name: u.name, lastName: u.lastName || null, accountType: u.accountType, profileType: profileTypeOut(u.profileType), profileDetail: profileDetailOut(u) });
  // ✕ de l'arrivée (11 déc. 2026) : recul d'UNE étape (jamais en avant, jamais sans parcours en cours). L'étape de reprise redescend ; aucune réponse n'est effacée ici.
  if (body.back === true) {
    if (!user.onboardingStep || step !== cur - 1) return res.status(400).json({ error: 'Étape invalide.', onboardingStep: user.onboardingStep || null });
    db.prepare('UPDATE users SET onboardingStep = ? WHERE id = ?').run(ONB_STEPS[step], user.id);
    return out(db.prepare('SELECT name, lastName, accountType, profileType, profileDetail, onboardingStep FROM users WHERE id = ?').get(user.id));
  }
  if (!user.onboardingStep || step < cur) return out(user); // déjà passée : rien à refaire
  if (step > cur) return res.status(400).json({ error: 'Étape invalide.', onboardingStep: user.onboardingStep });
  if (body.step === 'profil') {
    if (PROFILE_TYPES.indexOf(body.profileType) === -1) return res.status(400).json({ error: 'Choisissez un profil.' });
    if (!user.pin) return res.status(400).json({ error: 'Créez votre mot de passe pour continuer.', needsPassword: true }); // obligatoire pour tout nouveau compte, quel que soit le fournisseur
    const alreadyExplicit = user.termsAcceptMethod === 'explicite'; // donné à l'étape du mot de passe (set-pin), seul endroit où la case existe
    if (!alreadyExplicit && body.termsAccepted !== true) return res.status(400).json({ error: 'Acceptez les conditions et la politique de confidentialité pour continuer.', needsPassword: true }); // Loi 25 : consentement explicite (case cochée)
    // « Affaires » : statut (entreprise | independant | autre) ; « Autre » : domaine en quelques mots. Le compte reste individuel (le nom d'entreprise est seulement le nom saisi à Détails).
    let detail = String(body.profileDetail || '').replace(/[ -]/g, '').trim().slice(0, 80) || null;
    if (body.profileType === 'affaires' && ['entreprise', 'independant', 'autre'].indexOf(detail) === -1) detail = null;
    if (['affaires', 'autre'].indexOf(body.profileType) === -1) detail = null;
    db.prepare('UPDATE users SET profileDetail = ? WHERE id = ?').run(detail, user.id);
    db.prepare('UPDATE users SET profileType = ?, accountType = ?, termsAcceptedAt = ?, termsAcceptMethod = ?, termsVersion = ?, privacyVersion = ? WHERE id = ?').run(body.profileType, body.profileType === 'entreprise' ? 'entreprise' : 'individu', new Date().toISOString(), 'explicite', TERMS_VERSION, PRIVACY_VERSION, user.id);
  } else if (body.step === 'details') {
    if (!user.phoneVerifiedAt) return res.status(400).json({ error: 'Vérifiez votre numéro de téléphone pour continuer.', needsPhone: true }); // numéro obligatoire et confirmé par texto (11 déc. 2026)
    const clean = (v) => String(v || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60);
    const name = clean(body.name);
    if (!name) return res.status(400).json({ error: 'Indiquez votre prénom.' });
    // Entreprise (Affaires > Entreprise ; le compte reste individuel, 12 déc. 2026) : nom de l'entreprise + domaine en plus (liste fermée).
    const isCompany = (profileTypeOut(user.profileType) === 'affaires' && user.profileDetail === 'entreprise');
    let companyName = null, companyDomain = null;
    if (isCompany) {
      companyName = clean(body.companyName);
      if (!companyName) return res.status(400).json({ error: "Indiquez le nom de l'entreprise." });
      companyDomain = String(body.companyDomain || '');
      if (COMPANY_DOMAINS.indexOf(companyDomain) === -1) return res.status(400).json({ error: 'Choisissez un domaine.' });
    }
    // Nom de famille facultatif côté serveur (anciens comptes) ; la paire prénom + nom est unique : en cas de doublon, repère court « #a3f9 ».
    let lastName = clean(body.lastName);
    const pairTaken = (l) => db.prepare('SELECT 1 FROM users WHERE name = ? COLLATE NOCASE AND lastName = ? COLLATE NOCASE AND id != ?').get(name, l, user.id);
    if (!lastName) lastName = freeLastName(name, user.id);
    else { const base = lastName.slice(0, 50); for (let n = 0; pairTaken(lastName) && n < 50; n++) lastName = base + ' #' + randomUUID().slice(0, 4 + (n >> 3)); }
    db.prepare('UPDATE users SET name = ?, lastName = ?, companyName = ?, companyDomain = ?, address = ?, shareProfile = 1 WHERE id = ?').run(name, lastName, companyName, companyDomain, String(body.address || '').replace(/[ -]/g, '').trim().slice(0, 200) || null, user.id); // shareProfile : valeur par défaut des comptes, rétablie ici (0 pendant le début du parcours)
  }
  const next = ONB_STEPS[step + 1] || null;
  db.prepare('UPDATE users SET onboardingStep = ? WHERE id = ?').run(next, user.id);
  out(db.prepare('SELECT name, lastName, accountType, profileType, profileDetail, onboardingStep FROM users WHERE id = ?').get(user.id));
});

// ✕ depuis Profil (12 déc. 2026) : retour à « Commencer ». Efface UNIQUEMENT ce que l'arrivée du compte courant a créé (type de profil, nom/prénom, passkeys, jetons IA, activités créés depuis onboardingStartedAt) et remet l'arrivée à Profil. Jamais : courriel, mot de passe, consentements, téléphone vérifié, user_oauth, sessions. Idempotent ; sans effet si l'arrivée est terminée.
router.post('/profile/onboarding/restart', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  const user = db.prepare('SELECT id, email, onboardingStep, onboardingStartedAt FROM users WHERE id = ?').get(req.userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });
  if (!user.onboardingStep) return res.json({ ok: true, onboardingStep: null }); // arrivée terminée : rien n'est touché
  const since = user.onboardingStartedAt || '';
  const origName = ((user.email || '').split('@')[0] || 'Moi').slice(0, 40); // nom d'origine du compte : le préfixe du courriel
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE users SET profileType = NULL, profileDetail = NULL, accountType = 'individu', onboardingStep = 'profil', name = ?, lastName = ?, shareProfile = 0, onboardingStartedAt = ? WHERE id = ?").run(origName, freeLastName(origName, user.id), since || new Date().toISOString(), user.id);
    if (since) {
      db.prepare('DELETE FROM user_passkeys WHERE userId = ? AND createdAt >= ?').run(user.id, since);
      db.prepare('DELETE FROM ai_tokens WHERE userId = ? AND createdAt >= ?').run(user.id, since);
      for (const a of db.prepare('SELECT id FROM activities WHERE ownerId = ? AND createdAt >= ?').all(user.id, since)) {
        try { db.prepare('DELETE FROM activities WHERE id = ?').run(a.id); } catch (e) { /* activité déjà utilisée (entrées de temps) : conservée */ }
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: 'Réessayez.' }); }
  res.json({ ok: true, onboardingStep: 'profil' });
});

// 10 oct. 2026 (trames 2 et 4) : consentement commercial et annuaire de connexion, utilisateur connecté seulement.
// Déclarées AVANT PUT /profile/:id (sinon « marketing-consent » serait pris pour un :id).
router.put('/profile/marketing-consent', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (typeof req.body.consent !== 'boolean') return res.status(400).json({ error: 'Valeur invalide.' });
  const at = new Date().toISOString();
  const r = db.prepare('UPDATE users SET marketingConsent = ?, marketingConsentAt = ?, marketingConsentVersion = ? WHERE id = ?')
    .run(req.body.consent ? 1 : 0, at, MARKETING_CONSENT_VERSION, req.userId);
  if (!r.changes) return res.status(404).json({ error: 'Profil introuvable.' });
  res.json({ ok: true, marketingConsent: req.body.consent, marketingConsentAt: at, marketingConsentVersion: MARKETING_CONSENT_VERSION });
});
// Trame 13 : confirmation de l'info IA (date serveur + version). N'autorise ni ne refuse rien : l'IA fonctionne dans tous les cas.
router.put('/profile/ai-notice-ack', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  const at = new Date().toISOString();
  const r = db.prepare('UPDATE users SET aiNoticeAckAt = ?, aiNoticeVersion = ? WHERE id = ?').run(at, AI_NOTICE_VERSION, req.userId);
  if (!r.changes) return res.status(404).json({ error: 'Profil introuvable.' });
  res.json({ ok: true, aiNoticeAckAt: at, aiNoticeVersion: AI_NOTICE_VERSION });
});
// Compte entreprise : n'afficher que le nom du responsable (30 oct. 2026, Émilien). Principe de confidentialité : hors de son compte, personne ne voit le nom de l'entreprise.
// Afficher mon score d'exécution sur mon profil (1er nov. 2026) : privé tant que le membre ne l'active pas.
router.put('/profile/communities-sharing', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (typeof req.body.shared !== 'boolean') return res.status(400).json({ error: 'Valeur invalide.' });
  db.prepare('UPDATE users SET communitiesShown = ? WHERE id = ?').run(req.body.shared ? 1 : 0, req.userId);
  res.json({ ok: true, communitiesShown: req.body.shared });
});
router.put('/profile/score-sharing', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (typeof req.body.shared !== 'boolean') return res.status(400).json({ error: 'Valeur invalide.' });
  db.prepare('UPDATE users SET scoreShared = ? WHERE id = ?').run(req.body.shared ? 1 : 0, req.userId);
  res.json({ ok: true, scoreShared: req.body.shared });
});

router.put('/profile/hide-company', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (typeof req.body.hidden !== 'boolean') return res.status(400).json({ error: 'Valeur invalide.' });
  const u = db.prepare('SELECT id, name, lastName, accountType, hideCompany, companyName, managerName FROM users WHERE id = ?').get(req.userId);
  if (!u) return res.status(404).json({ error: 'Profil introuvable.' });
  if (u.accountType !== 'entreprise') return res.status(400).json({ error: 'Réservé aux comptes entreprise.' });
  if (!!u.hideCompany === req.body.hidden) return res.json({ ok: true, hideCompany: req.body.hidden });
  try {
    if (req.body.hidden) db.prepare('UPDATE users SET companyName = ?, managerName = ?, name = ?, lastName = NULL, hideCompany = 1 WHERE id = ?').run(u.name, u.lastName || '', u.lastName || u.name, u.id);
    else db.prepare('UPDATE users SET name = ?, lastName = ?, hideCompany = 0, companyName = NULL, managerName = NULL WHERE id = ?').run(u.companyName || u.name, u.managerName || null, u.id);
  } catch (e) { return res.status(409).json({ error: 'Ce nom est déjà pris par un autre profil.' }); }
  res.json({ ok: true, hideCompany: req.body.hidden });
});
router.put('/profile/directory-consent', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (typeof req.body.consent !== 'boolean') return res.status(400).json({ error: 'Valeur invalide.' });
  const r = db.prepare('UPDATE users SET directoryConsent = ? WHERE id = ?').run(req.body.consent ? 1 : 0, req.userId);
  if (!r.changes) return res.status(404).json({ error: 'Profil introuvable.' });
  res.json({ ok: true, directoryConsent: req.body.consent });
});

// Taille max d'une photo de profil UNE FOIS encodée en data URL (~1.5 Mo
// d'image réelle) — le client redimensionne/compresse déjà systématiquement
// avant l'envoi (voir app.js), cette limite est un garde-fou serveur contre
// un client qui contournerait cette étape, pas le chemin normal.
const MAX_AVATAR_LENGTH = 2_000_000;
const AVATAR_DATA_URL_RE = /^data:image\/(png|jpe?g|webp);base64,/;

// Modifie nom / couleur perso / thème / photo de profil. Changer de thème
// reclasse automatiquement les couleurs d'activités de ce profil qui ne
// feraient plus partie de la palette du nouveau thème — en gardant la même
// teinte (même "couleur"), seule la luminosité change (voir pairedColor
// dans lib/theme). shareProfile n'est plus modifiable via cette route (ni
// via aucune interface) : il est fixé à 1 dès la création (voir POST
// ci-dessus) et pour les profils créés avant ce changement (voir la
// migration dans server/db.js) — un éventuel `shareProfile` envoyé dans le
// corps de la requête est donc ignoré. avatar suit la même logique "envoyé
// = remplacé" que les autres champs, avec un cas particulier : `avatar:
// null` (ou une chaîne vide) retire la photo, alors que le champ absent du
// corps de la requête laisse la photo actuelle inchangée — nécessaire pour
// qu'Enregistrer (qui n'envoie pas toujours de nouvelle photo) ne l'efface
// jamais par erreur.
// Sécurité (chantier 1) : modifier un profil est une action protégée —
// avant, n'importe qui connaissant :id pouvait rebaptiser/reco­lorer/changer
// le thème ou même la photo de n'importe quel autre profil. req.userId
// (résolu depuis le témoin de session, jamais depuis :id) doit désormais
// correspondre au profil visé.
router.put('/profile/:id', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (req.userId !== req.params.id) return res.status(403).json({ error: 'Vous ne pouvez modifier que votre propre profil.' });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  const name = (req.body.name || user.name).trim();
  const theme = 'dark'; // thème clair supprimé (30 sept. 2026) : tout profil repasse en sombre (couleurs adaptées ci-dessous)
  // Sécurité : même contrainte qu'à la création (POST /profile) — la
  // couleur doit appartenir à la palette du thème resolu, sinon une valeur
  // forgée serait stockée puis réinjectée sans échappement côté client
  // (XSS stockée, voir public/app.js).
  if (req.body.color !== undefined && !isInPalette(req.body.color, theme)) {
    return res.status(400).json({ error: 'Couleur invalide.' });
  }
  const color = req.body.color || user.color;
  const shareProfile = user.shareProfile;
  // lang : même principe que theme — champ absent = valeur actuelle
  // inchangée ; valeur inconnue refusée plutôt que silencieusement ignorée
  // (une langue non prévue laisserait l'interface à moitié traduite).
  if (req.body.lang !== undefined && LANGS.indexOf(req.body.lang) === -1) {
    return res.status(400).json({ error: 'Langue invalide.' });
  }
  const lang = req.body.lang !== undefined ? req.body.lang : (user.lang || DEFAULT_LANG);

  // lastName/phone/email suivent le même principe que `name` : champ absent
  // du corps de la requête = valeur actuelle inchangée (permet d'enregistrer
  // le reste sans forcer un profil déjà existant, créé avant ce champ, à le
  // remplir tout de suite) ; champ envoyé explicitement vide = refusé (400),
  // ces champs ne peuvent pas être vidés une fois remplis. Un champ envoyé
  // non vide est revalidé au même format qu'à la création.
  const lastName = (req.body.lastName !== undefined ? req.body.lastName : (user.lastName || '')).trim();
  if (req.body.lastName !== undefined && !lastName) return res.status(400).json({ error: 'Le nom de famille ne peut pas être vide.' });

  const phone = normalizePhone(req.body.phone !== undefined ? req.body.phone : (user.phone || ''));
  // Revalidé seulement s'il a changé par rapport au profil enregistré (un ancien format ne bloque jamais l'enregistrement du reste).
  if (req.body.phone !== undefined && phone !== normalizePhone(user.phone) && !isValidPhone(phone)) return res.status(400).json({ error: 'Indiquez un numéro de téléphone avec au moins 7 chiffres.' });

  const email = normalizeEmail(req.body.email !== undefined ? req.body.email : (user.email || ''));
  if (req.body.email !== undefined && email !== normalizeEmail(user.email) && !isValidEmail(email)) return res.status(400).json({ error: 'Indiquez une adresse courriel valide (ex. nom@domaine.com).' });

  // contactShareEmail / contactSharePhone (7 septembre 2026) : deux cases à
  // cocher indépendantes dans Réglages > Identité, toujours envoyées par le
  // client (contrairement à lastName/phone/email, une case à cocher a
  // toujours un état défini) — mais champ absent = valeur actuelle inchangée
  // tout de même, par cohérence avec le reste de cette route et pour ne pas
  // écraser le réglage si un appelant plus ancien n'envoie pas ces champs.
  const contactShareEmail = req.body.contactShareEmail !== undefined ? !!req.body.contactShareEmail : !!user.contactShareEmail;
  const contactSharePhone = req.body.contactSharePhone !== undefined ? !!req.body.contactSharePhone : !!user.contactSharePhone;
  // communityNotifyEnabled : même principe champ-absent-= inchangé — la
  // section Notifications de Réglages ne passe en réalité pas par cette
  // route (elle bascule instantanément via PUT /profile/:id/notify-community
  // plus bas, sans attendre un clic sur "Enregistrer") mais un futur appelant
  // qui l'enverrait ici avec le reste du formulaire n'écrase rien d'autre.
  const communityNotifyEnabled = req.body.communityNotifyEnabled !== undefined ? !!req.body.communityNotifyEnabled : !!user.communityNotifyEnabled;

  let avatar = user.avatar;
  if (req.body.avatar !== undefined) {
    if (!req.body.avatar) {
      avatar = null;
    } else if (typeof req.body.avatar !== 'string' || !AVATAR_DATA_URL_RE.test(req.body.avatar)) {
      return res.status(400).json({ error: 'Format de photo invalide.' });
    } else if (req.body.avatar.length > MAX_AVATAR_LENGTH) {
      return res.status(400).json({ error: 'Photo trop lourde — réessaie avec une image plus petite.' });
    } else {
      avatar = req.body.avatar;
    }
  }

  // Adresse déjà associée à un autre profil : message clair (sans cela, l'index unique faisait une erreur serveur 500).
  if (email && db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE AND id != ?').get(email, user.id)) return res.status(409).json({ error: 'Cette adresse courriel est déjà associée à un autre profil.' });
  const shownName = user.hideCompany ? lastName : name; // option active : les autres ne voient que le responsable
  const clash = db.prepare('SELECT id FROM users WHERE name = ? COLLATE NOCASE AND id != ?').get(shownName, user.id);
  if (clash) return res.status(409).json({ error: `"${shownName}" est déjà pris par un autre profil.` });
  if (user.hideCompany) db.prepare('UPDATE users SET companyName = ?, managerName = ? WHERE id = ?').run(name, lastName, user.id);

  if (email !== normalizeEmail(user.email)) db.prepare('UPDATE users SET emailProvenAt = NULL WHERE id = ?').run(user.id); // courriel changé : plus prouvé
  if (toE164(phone) !== toE164(user.phone)) db.prepare('UPDATE users SET phoneVerifiedAt = NULL WHERE id = ?').run(user.id); // un autre numéro doit être revérifié par texto
  db.prepare('UPDATE users SET name = ?, lastName = ?, phone = ?, email = ?, color = ?, theme = ?, lang = ?, shareProfile = ?, avatar = ?, contactShareEmail = ?, contactSharePhone = ?, communityNotifyEnabled = ? WHERE id = ?')
    .run(shownName, user.hideCompany ? null : (lastName || null), phone || null, email || null, color, theme, lang, shareProfile, avatar, contactShareEmail ? 1 : 0, contactSharePhone ? 1 : 0, communityNotifyEnabled ? 1 : 0, user.id);

  if (theme !== user.theme) {
    const memberships = db.prepare('SELECT activityId, color FROM activity_members WHERE userId = ?').all(user.id);
    const updateColor = db.prepare('UPDATE activity_members SET color = ? WHERE activityId = ? AND userId = ?');
    memberships.forEach((m) => {
      if (!isInPalette(m.color, theme)) {
        updateColor.run(pairedColor(m.color, user.theme, theme), m.activityId, user.id);
      }
    });
  }

  res.json({ id: user.id, name, lastName: lastName || null, phone: phone || null, email: email || null, color, theme, lang, shareProfile: !!shareProfile, avatar: avatar || null, createdAt: user.createdAt, contactShareEmail, contactSharePhone, communityNotifyEnabled });
});

// Bascule la notification "Communauté" (10 septembre 2026, section
// Notifications de Réglages, demande d'Emilien) : la seule chose que
// contrôle ce bouton on/off, PAR PROFIL et non par appareil — voir
// server/db.js et server/lib/push.js (notifyCommunityPost). Route dédiée,
// séparée du gros PUT /profile/:id ci-dessus : un interrupteur doit prendre
// effet au clic, pas attendre le bouton "Enregistrer" du reste du formulaire
// d'Identité.
router.put('/profile/:id/notify-community', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (req.userId !== req.params.id) return res.status(403).json({ error: 'Vous ne pouvez modifier que votre propre profil.' });

  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  const enabled = req.body.enabled ? 1 : 0;
  db.prepare('UPDATE users SET communityNotifyEnabled = ? WHERE id = ?').run(enabled, user.id);
  res.json({ ok: true, communityNotifyEnabled: !!enabled });
});

// 5 oct. 2026 (Emilien) : « Gestion de l'IA » — mode choisi par l'utilisateur (null tant que non choisi).
const AI_MODES = ['partiel', 'absence']; // le mode « autonome » est supprimé (30 oct. 2026, Émilien) ; les comptes qui l'avaient sont passés à « partiel » (db.js)
router.get('/profile/:id/ai-mode', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (req.userId !== req.params.id) return res.status(403).json({ error: 'Vous ne pouvez lire que votre propre profil.' });
  const user = db.prepare('SELECT aiMode FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });
  res.json({ mode: user.aiMode || null });
});
router.put('/profile/:id/ai-mode', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (req.userId !== req.params.id) return res.status(403).json({ error: 'Vous ne pouvez modifier que votre propre profil.' });
  const mode = String(req.body.mode || '');
  if (AI_MODES.indexOf(mode) === -1) return res.status(400).json({ error: 'Mode invalide.' });
  const r = db.prepare('UPDATE users SET aiMode = ? WHERE id = ?').run(mode, req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'Profil introuvable.' });
  res.json({ ok: true, mode });
});

// Modules activables (socle, 19 oct. 2026) : lecture/écriture de l'état ; ne masque rien encore, ne supprime aucune donnée.
router.get('/profile/:id/modules', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  // Les modules sont toujours ceux du compte connecté (session) : un id de profil périmé côté client ne bloque plus.
  const modules = require('../lib/modules');
  const state = modules.getModules(req.userId);
  if (!state) return res.status(404).json({ error: 'Profil introuvable.' });
  const mc = db.prepare('SELECT modulesChosen FROM users WHERE id = ?').get(req.userId);
  res.json({ modules: state, list: modules.list(req.userId), tradeAllowed: modules.isTradeAllowed(req.userId), horaireAllowed: modules.isHoraireAllowed(req.userId), modulesChosen: !mc || mc.modulesChosen !== 0 });
});
router.put('/profile/:id/modules', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  const r = require('../lib/modules').setModules(req.userId, req.body && req.body.modules);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  db.prepare('UPDATE users SET modulesChosen = 1 WHERE id = ?').run(req.userId);
  res.json({ ok: true, modules: r.modules, modulesChosen: true });
});

// Vérifie le code d'un profil avant de le "récupérer" depuis "J'ai déjà un
// profil" (typiquement depuis un autre appareil/navigateur). Ne renvoie le
// profil qu'en cas de succès, et protège contre le bourrinage.
function verifyPin(req, res) {
  if (loginIpLimited(req.ip || 'inconnu')) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans une minute.' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  if (!user.pin) return res.status(409).json({ error: 'Ce profil n\'a pas encore de code.', needsPin: true });
  // Double vérification : un compte avec courriel passe par le code reçu par courriel (puis le mot de passe). Le mot de passe seul reste pour un ancien compte SANS courriel (sinon verrouillé dehors).
  if (String(user.email || '').trim()) return res.status(409).json({ error: 'Connectez-vous avec votre courriel : un code vous sera envoyé.', needsCode: true });

  const pin = (req.body.pin || '').trim();
  if (pin.length > 128) return res.status(401).json({ error: 'Mot de passe incorrect.' });
  const pinState = checkPin(user, pin);
  if (pinState === 'locked') return res.status(429).json({ error: LOCK_MESSAGE });
  if (pinState === 'bad') return res.status(401).json({ error: 'Mot de passe incorrect.' });

  // Système de session (chantier 1) : une récupération de profil réussie
  // (bon PIN) vaut connexion sur CET appareil, exactement comme la création
  // ci-dessus — c'est le seul autre point d'entrée qui doit poser le témoin.
  setSessionCookie(req, res, user.id);
  res.json(loginBody(user));
}
// Arrivée jamais faite : aucune étape en cours, aucun type de profil répondu, aucune activité créée (un compte réellement utilisé n'est pas renvoyé dans le parcours).
function arrivalNeverDone(user) {
  if (user.onboardingStep) return true;
  if (user.profileType) return false;
  return !db.prepare('SELECT 1 FROM activities WHERE ownerId = ? LIMIT 1').get(user.id);
}
function loginBody(user) {
  return { mustChangePassword: !user.passwordStrong, hasPassword: !!user.pin, noPassword: !user.pin, // noPassword : compte reconnu sans aucun mot de passe ni code (reprise : « Choisissez un mot de passe », jamais « Créez »)
 termsExplicit: user.termsAcceptMethod === 'explicite', onboardingStep: user.onboardingStep || null, arrivalFresh: isFreshArrival(user), accountType: user.accountType, id: user.id, name: user.name, lastName: user.lastName || null, phone: user.phone || null, phoneVerified: !!user.phoneVerifiedAt, email: user.email || null, color: user.color, createdAt: user.createdAt, theme: user.theme, lang: user.lang || DEFAULT_LANG, shareProfile: !!user.shareProfile, avatar: user.avatar || null, contactShareEmail: !!user.contactShareEmail, contactSharePhone: !!user.contactSharePhone, communityNotifyEnabled: !!user.communityNotifyEnabled };
}
router.post('/profile/:id/verify-pin', verifyPin);

// Connexion par courriel + mot de passe (26 oct. 2026, demande d'Émilien) : « nom d'utilisateur oublié », pour les comptes individu comme entreprise.
// Même vérification, mêmes limites et même verrou que verify-pin ; la réponse ne dit jamais si le courriel existe.
router.post('/login-email', (req, res) => {
  if (loginIpLimited(req.ip || 'inconnu')) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans une minute.' });
  // Le mot de passe seul ne suffit plus (double vérification, 10 déc. 2026) : même réponse pour tout courriel, connu ou non.
  return res.status(409).json({ error: 'Connectez-vous avec votre courriel : un code vous sera envoyé.', needsCode: true });
});

// Connexion par courriel + code (10 déc. 2026, Émilien) : le courriel seul ; un code à 6 chiffres envoyé par courriel prouve l'adresse.
// Courriel inconnu = création du compte (le nom vient du courriel, le profil se précise ensuite) ; courriel connu = connexion ;
// si le compte a un mot de passe (double vérification, Réglages > Sécurité), il est demandé en plus du code.
// L'envoi du code répond pareil pour un courriel connu ou inconnu (aucune énumération de comptes) ; l'envoi lui-même se fait après la réponse.
const { sendMail, configured: mailConfigured } = require('../lib/mail');
const CODE_SENT = { ok: true, message: 'Si l’adresse est valide, un code vient d’être envoyé.' };
const CODE_BAD = 'Code incorrect ou expiré.';
router.post('/email-code', async (req, res) => {
  if (emailCode.ipLimited(req.ip || 'inconnu')) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
  // Usage « revérification » (export, suppression) : session obligatoire, le code part toujours au courriel du compte connecté.
  const reauth = !!(req.body && req.body.purpose === 'reauth');
  let email = normalizeEmail(req.body && req.body.email).toLowerCase();
  if (reauth) {
    const me = req.userId && db.prepare('SELECT email FROM users WHERE id = ?').get(req.userId);
    if (!me || !me.email) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
    email = String(me.email).trim().toLowerCase();
  }
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Indiquez une adresse courriel valide (ex. nom@domaine.com).' });
  const purpose = reauth ? 'reauth' : 'login';
  if (emailCode.mailLimited(email, purpose)) return res.status(429).json({ error: 'Trop de codes demandés, réessayez plus tard.' }); // au plus 5 codes par heure pour une même adresse (même réponse que l'adresse soit connue ou non)
  const code = emailCode.issue(email, purpose);
  if (!mailConfigured() && process.env.NODE_ENV !== 'production' && !process.env.RAILWAY_ENVIRONMENT_NAME && process.env.NODE_ENV !== 'test') console.log('[email-code] (local) code pour ' + email + ' : ' + code); // jamais en production ni sur Railway
  try {
    await sendMail({
    to: email,
    subject: 'Noèsis : votre code ' + code,
    html: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;color:#222;max-width:480px">'
      + '<p>Votre code Noèsis :</p>'
      + '<p style="font-size:32px;font-weight:bold;letter-spacing:6px;margin:16px 0">' + code + '</p>'
      + '<p style="font-size:14px;color:#555">Il est valable 10 minutes. Si vous n’avez pas fait cette demande, ignorez ce courriel.</p>'
      + '<p style="font-size:14px;color:#555">L’équipe Noèsis</p></div>',
    text: 'Votre code Noèsis : ' + code + '\n\nIl est valable 10 minutes. Si vous n’avez pas fait cette demande, ignorez ce courriel.\n\nL’équipe Noèsis',
    });
  } catch (e) {
    console.error('[email-code] échec de l’envoi : ' + (e && e.message ? e.message : e)); // jamais le code dans les journaux
    // Hors production sans service de courriel (poste local) : le code est dans la console, on continue ; sinon message clair, identique pour une adresse connue ou inconnue.
    if (mailConfigured() || process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT_NAME) return res.status(502).json({ error: 'Courriel non envoyé, réessayez.' });
  }
  res.json(CODE_SENT);
});
// Remise à zéro d'un compte dont l'arrivée n'est pas terminée (onboardingStep non nul) : retour au point « Créez un mot de passe ». Garde le courriel (preuve faite), l'id, la couleur, la langue.
// Efface mot de passe, conditions (redevenues implicites), profil, détails, nom, entreprise, domaine, adresse, téléphone (numéro libéré), passkeys, jetons IA et activités créées pendant l'arrivée.
// Critère « compte NEUF en arrivée » : onboardingStartedAt non nul ET créé pendant cette arrivée (onboardingStartedAt - createdAt < 24 h). Un ancien compte (createdAt très antérieur, ou arrivée démarrée par set-pin bien après la création) n'est jamais remis à zéro.
function isFreshArrival(u) {
  if (!u || !u.onboardingStep || !u.onboardingStartedAt) return false;
  const a = Date.parse(u.onboardingStartedAt), c = Date.parse(u.createdAt);
  return Number.isFinite(a) && Number.isFinite(c) && a - c < 24 * 3600 * 1000;
}
function resetUnfinishedAccount(u) {
  const name = ((u.email || '').split('@')[0] || 'Moi').slice(0, 40);
  const since = u.onboardingStartedAt || '';
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE users SET pin = NULL, passwordStrong = 1, pinFailCount = 0, pinLockedUntil = NULL, termsAcceptMethod = 'implicite', termsAcceptedAt = ?, profileType = NULL, profileDetail = NULL, accountType = 'individu', name = ?, lastName = ?, companyName = NULL, companyDomain = NULL, address = NULL, phone = '', phoneVerifiedAt = NULL, avatar = NULL, shareProfile = 0, onboardingStep = 'profil', onboardingStartedAt = ? WHERE id = ?")
      .run(now, name, freeLastName(name, u.id), now, u.id);
    if (since) db.prepare('DELETE FROM user_passkeys WHERE userId = ? AND createdAt >= ?').run(u.id, since); // borné par le début de l'arrivée : rien d'antérieur n'est détruit
    if (since) db.prepare('DELETE FROM ai_tokens WHERE userId = ? AND createdAt >= ?').run(u.id, since);
    if (since) for (const a of db.prepare('SELECT id FROM activities WHERE ownerId = ? AND createdAt >= ?').all(u.id, since)) {
      try { db.prepare('DELETE FROM activities WHERE id = ?').run(a.id); } catch (e) { /* déjà utilisée : conservée */ }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  bumpSessionEpoch(u.id); // anciennes sessions (autre appareil) invalidées
  return db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
}
router.post('/email-verify', (req, res) => {
  if (loginIpLimited(req.ip || 'inconnu')) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans une minute.' });
  const email = normalizeEmail(req.body && req.body.email).toLowerCase();
  const code = String((req.body && req.body.code) || '').trim();
  if (!isValidEmail(email) || !/^[0-9]{6}$/.test(code) || !emailCode.check(email, code, 'login', req.ip || 'inconnu')) return res.status(401).json({ error: CODE_BAD });
  let known = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email);
  // Algorithme de connexion (11 déc. 2026) : le code prouve l'adresse mais n'ouvre JAMAIS la session. Client v2 : on consomme le code et on remet une preuve d'identification
  // (server/lib/loginproof.js) ; la session n'est posée qu'après le mot de passe (POST /api/session/login-password) ou le choix du premier mot de passe (set-pin + preuve).
  const v2 = !!(req.body && req.body.v === 2);
  if (v2) {
    if (!emailCode.consume(email, 'login')) return res.status(401).json({ error: CODE_BAD }); // usage unique
    // 13 déc. 2026 (décision d'Émilien) : une arrivée jamais terminée ne laisse rien derrière elle. Critère « arrivée inachevée » = users.onboardingStep non nul
    // (profil, details, ia, activites ; remis à NULL seulement à la fin du dernier écran « Terminé »). Un compte complet (étape NULL, y compris les anciens) n'est JAMAIS touché.
    // Ici le NOUVEAU code courriel vient d'être consommé : c'est la preuve qui autorise la remise à zéro, jamais avant.
    if (isFreshArrival(known)) known = resetUnfinishedAccount(known);
    if (known) {
      db.prepare('UPDATE users SET emailProvenAt = ? WHERE id = ?').run(new Date().toISOString(), known.id); // code valide pour ce courriel : prouvé
      return res.json({ state: known.pin ? 'login' : 'choose', proof: loginProof.issue(known.id), id: known.id, name: known.onboardingStep ? "" : known.name, legacyCode: !!known.pin && !known.passwordStrong, termsExplicit: known.termsAcceptMethod === 'explicite', onboardingStep: known.onboardingStep || null });
    }
    const name = (email.split('@')[0] || 'Moi').slice(0, 40);
    const lang = LANGS.indexOf(req.body.lang) !== -1 ? req.body.lang : DEFAULT_LANG;
    const lastName = freeLastName(name); // vide si le prénom est libre, sinon un repère court (« #a3f9 »)
    const color = PALETTE[db.prepare('SELECT COUNT(*) AS n FROM users').get().n % PALETTE.length];
    const { id } = createUser({ name, lastName, phone: '', email, color, pin: null, lang, marketingConsent: false, directoryConsent: false, onboarding: true, termsMethod: 'implicite' }); // « en continuant » : acceptation implicite
    db.prepare('UPDATE users SET emailProvenAt = ? WHERE id = ?').run(new Date().toISOString(), id);
    return res.status(201).json({ state: 'create', isNew: true, proof: loginProof.issue(id), id, name, lastName, termsExplicit: false, onboardingStep: 'profil' });
  }
  // Ancien client (page en cache) : seul le chemin « compte avec mot de passe, code + mot de passe dans la même demande » reste ; tout le reste (compte neuf, compte sans mot de passe) exigerait une session sans mot de passe : message clair.
  if (!known || !known.pin) return res.status(409).json({ error: 'Mise à jour requise : fermez puis rouvrez l’application.', needsUpdate: true });
  const pin = String((req.body && req.body.password) || '').trim();
  if (!pin) return res.json({ needsPassword: true, legacyCode: !known.passwordStrong, name: known.onboardingStep ? "" : known.name }); // legacyCode : ancien code à chiffres // seul le prénom, et seulement après un code valide : aucune session avant le mot de passe
  const pinState = pin.length > 128 ? 'bad' : checkPin(known, pin);
  if (pinState === 'locked') return res.status(429).json({ error: LOCK_MESSAGE });
  if (pinState === 'bad') { emailCode.fail(email, 'login'); return res.status(401).json({ error: 'Mot de passe incorrect.' }); }
  if (!emailCode.consume(email, 'login')) return res.status(401).json({ error: CODE_BAD });
  db.prepare('UPDATE users SET emailProvenAt = ? WHERE id = ?').run(new Date().toISOString(), known.id);
  setSessionCookie(req, res, known.id, { passkeyGrant: true }); // code ET mot de passe viennent d'être prouvés
  return res.json(Object.assign(loginBody(known), { passkeyCount: require('../lib/passkeys').count(known.id) }));
});

// Échange d'une preuve d'identification (Apple, Google ou code courriel) + mot de passe contre la session. Seule porte de connexion d'un compte qui a un mot de passe (avec set-pin pour le premier).
// Même verrou que partout (checkPin : 3 échecs = 30 min), même limite par IP. La preuve reste valable après un mot de passe faux (10 min), jamais après un succès.
router.post('/session/login-password', (req, res) => {
  if (loginIpLimited('mdp:' + (req.ip || 'inconnu'))) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans une minute.' });
  const pr = loginProof.read(req.body && req.body.proof);
  if (!pr) return res.status(401).json({ error: 'Connexion expirée. Reprenez depuis le début.', needsLogin: true });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(pr.userId);
  if (!user) return res.status(401).json({ error: 'Connexion expirée. Reprenez depuis le début.', needsLogin: true });
  if (!user.pin) return res.status(409).json({ error: 'Choisissez un mot de passe.', needsPassword: true });
  const pin = String((req.body && req.body.password) || '').trim();
  const state = pin.length > 128 ? 'bad' : checkPin(user, pin);
  if (state === 'locked') return res.status(429).json({ error: LOCK_MESSAGE });
  if (state === 'bad') return res.status(401).json({ error: 'Mot de passe incorrect.' });
  if (!loginProof.consume(req.body.proof)) return res.status(401).json({ error: 'Connexion expirée. Reprenez depuis le début.', needsLogin: true });
  setSessionCookie(req, res, user.id, { passkeyGrant: true });
  res.json(Object.assign(loginBody(user), { passkeyCount: require('../lib/passkeys').count(user.id) }));
});

// Téléphone vérifié (11 déc. 2026, Émilien) : à l'étape Détails de l'arrivée (et à la prochaine connexion d'un compte ancien sans numéro vérifié), le numéro est confirmé par un code reçu par texto.
// Le numéro vérifié (format international) sert, seul, à refaire un mot de passe oublié : pour pirater un compte il faut ET le courriel (ou Apple/Google) ET le téléphone.
const sms = require('../lib/sms');
const smsFail = (res, e) => (e && e.status ? res.status(e.status).json({ error: e.message }) : res.status(503).json({ error: sms.UNAVAILABLE }));
const PHONE_BAD = 'Indiquez un numéro de téléphone valide.';
const SMS_BAD = 'Code incorrect, veuillez réessayer.';
router.post('/profile/phone-code', async (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  const phone = toE164(req.body && req.body.phone);
  if (!phone) return res.status(400).json({ error: PHONE_BAD });
  try { await sms.send(phone, 'verify', req.ip || 'inconnu', Date.now(), req.userId); } catch (e) { return smsFail(res, e); }
  res.json({ ok: true });
});
router.post('/profile/phone-verify', async (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (loginIpLimited('tel:' + (req.ip || 'inconnu'))) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans une minute.' });
  const phone = toE164(req.body && req.body.phone);
  if (!phone) return res.status(400).json({ error: PHONE_BAD });
  if (!(await sms.verify(phone, 'verify', String((req.body && req.body.code) || '').trim()))) return res.status(401).json({ error: SMS_BAD });
  // Un numéro déjà vérifié sur un AUTRE compte n'est pas repris (dit seulement à qui vient de prouver qu'il le possède).
  if (db.prepare('SELECT 1 FROM users WHERE phone = ? AND phoneVerifiedAt IS NOT NULL AND id != ?').get(phone, req.userId)) return res.status(409).json({ error: 'Ce numéro est déjà associé à un compte.' });
  db.prepare('UPDATE users SET phone = ?, phoneVerifiedAt = ? WHERE id = ?').run(phone, new Date().toISOString(), req.userId);
  res.json({ ok: true, phone, phoneVerified: true });
});

// Mot de passe oublié (11 déc. 2026) : le compte est déjà identifié (preuve d'identification, ou session du verrou) ; le code part UNIQUEMENT par texto vers son numéro vérifié.
// Étapes : forgot-sms (envoi), reset-sms-verify (code juste -> jeton d'un seul nouveau mot de passe), reset-sms (nouveau mot de passe -> session). Plus aucun code par courriel pour cette fonction.
function resetTarget(req) {
  const pr = loginProof.read(req.body && req.body.proof);
  const id = pr ? pr.userId : req.userId;
  const u = id ? db.prepare('SELECT id, phone, phoneVerifiedAt FROM users WHERE id = ?').get(id) : null;
  return u && u.phone && u.phoneVerifiedAt && toE164(u.phone) ? { user: u, phone: toE164(u.phone) } : { user: u || null, phone: null };
}
router.post('/password/forgot-sms', async (req, res) => {
  const t = resetTarget(req);
  if (!t.user) return res.status(401).json({ error: 'Connexion expirée. Reprenez depuis le début.', needsLogin: true });
  if (!t.phone) return res.status(409).json({ error: 'Contactez l’assistance.', noPhone: true }); // compte sans numéro vérifié : pas de contournement par courriel
  // Le numéro saisi doit être celui du compte (comparaison en E.164). Réponse, limites et délai identiques qu'il corresponde ou non : aucun texto n'est envoyé s'il ne correspond pas, rien n'est divulgué.
  const typed = toE164(req.body && req.body.phone);
  if (!typed) return res.status(400).json({ error: PHONE_BAD });
  try {
    if (typed === t.phone) await sms.send(t.phone, 'reset', req.ip || 'inconnu', Date.now(), t.user.id);
    else await sms.sendBlank(typed, req.ip || 'inconnu', t.user.id);
  } catch (e) { return smsFail(res, e); }
  res.json({ ok: true });
});
router.post('/password/reset-sms-verify', async (req, res) => {
  if (loginIpLimited('rs:' + (req.ip || 'inconnu'))) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans une minute.' });
  const t = resetTarget(req);
  const code = String((req.body && req.body.code) || '').trim();
  if (!t.user || !t.phone || !(await sms.verify(t.phone, 'reset', code))) return res.status(401).json({ error: SMS_BAD });
  res.json({ ok: true, resetToken: loginProof.issue(t.user.id, Date.now(), 'smsreset') });
});
router.post('/password/reset-sms', (req, res) => {
  if (loginIpLimited('rp:' + (req.ip || 'inconnu'))) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans une minute.' });
  const token = String((req.body && req.body.resetToken) || '');
  const password = String((req.body && req.body.password) || '').trim();
  const g = loginProof.read(token, Date.now(), 'smsreset');
  if (!g) return res.status(401).json({ error: 'Connexion expirée. Reprenez depuis le début.', needsLogin: true });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(g.userId);
  if (!user) return res.status(401).json({ error: 'Connexion expirée. Reprenez depuis le début.', needsLogin: true });
  const strength = checkPasswordStrength(password);
  if (!strength.ok) return res.status(400).json({ error: strength.error }); // le jeton reste valable : on peut réessayer
  if (!loginProof.consume(token, Date.now(), 'smsreset')) return res.status(401).json({ error: 'Connexion expirée. Reprenez depuis le début.', needsLogin: true });
  db.prepare('UPDATE users SET pin = ?, passwordStrong = 1, pinFailCount = 0, pinLockedUntil = NULL WHERE id = ?').run(makePinRecord(password), user.id);
  bumpSessionEpoch(user.id); // tous les autres appareils sont déconnectés
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  setSessionCookie(req, res, user.id, { passkeyGrant: true });
  res.json(Object.assign(loginBody(fresh), { passkeyCount: require('../lib/passkeys').count(user.id) }));
});

// Double vérification désactivée (Réglages > Sécurité) : le mot de passe est effacé ; le code par courriel reste la connexion. Exige le mot de passe actuel.
router.post('/profile/:id/remove-pin', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (req.userId !== req.params.id) return res.status(403).json({ error: 'Vous ne pouvez modifier que votre propre profil.' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });
  if (!user.pin) return res.json({ ok: true });
  const pin = String((req.body && req.body.pin) || '').trim();
  const state = pin.length > 128 ? 'bad' : checkPin(user, pin);
  if (state === 'locked') return res.status(429).json({ error: LOCK_MESSAGE });
  if (state === 'bad') return res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
  db.prepare('UPDATE users SET pin = NULL, pinFailCount = 0, pinLockedUntil = NULL WHERE id = ?').run(user.id);
  bumpSessionEpoch(user.id);
  setSessionCookie(req, res, user.id);
  res.json({ ok: true });
});

// Définit le code d'un profil qui n'en a pas encore (comptes créés avant
// l'ajout de cette protection), ou le change depuis Paramètres — dans ce
// cas l'ancien code doit être fourni et correct.
router.post('/profile/:id/set-pin', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  const newPin = (req.body.pin || '').trim();
  const strength = checkPasswordStrength(newPin);
  if (!strength.ok) return res.status(400).json({ error: strength.error });
  // Compte créé par courriel : le mot de passe est l'étape où le consentement explicite (Loi 25) est donné ; sans lui, refus côté serveur (10 déc. 2026).
  const consentHere = !user.pin && user.termsAcceptMethod !== 'explicite' && (user.onboardingStep === 'profil' || req.body.termsAccepted === true); // compte reconnu sans mot de passe : la case, si elle a été cochée, enregistre le consentement explicite // courriel, Apple ou Google : même vue, même garde (11 déc. 2026)
  if (consentHere && user.onboardingStep === 'profil' && req.body.termsAccepted !== true) return res.status(400).json({ error: 'Vous devez accepter les conditions d\'utilisation et la politique de confidentialité.' });

  // Sécurité (chantier 1) : quand ce profil n'a PAS ENCORE de code (comptes
  // créés avant l'ajout de cette protection), rien d'autre que :id ne
  // protégeait jusqu'ici cette route — n'importe qui connaissant l'UUID
  // pouvait poser un PIN sur le compte de quelqu'un d'autre et se
  // l'approprier. Le cas "code déjà existant" reste protégé comme avant par
  // currentPin (un vrai second facteur), sans exiger de session en plus.
  const viaProof = !user.pin && req.userId !== user.id && loginProof.valid(req.body.proof, user.id); // premier mot de passe choisi avec la preuve d'identification (Apple, Google, code) : la session naît ici
  if (!user.pin && req.userId !== user.id && !viaProof) {
    return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  }

  if (user.pin) {
    const currentPin = (req.body.currentPin || '').trim();
    const pinState = checkPin(user, currentPin);
    if (pinState === 'locked') return res.status(429).json({ error: LOCK_MESSAGE });
    if (pinState === 'bad') return res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
  }

  const firstPassword = !user.pin;
  db.prepare('UPDATE users SET pin = ?, passwordStrong = 1 WHERE id = ?').run(makePinRecord(newPin), user.id);
  // Créer son premier mot de passe mène TOUJOURS à l'arrivée (Profil, Détails + Face ID, Mon IA, Activités) tant qu'elle n'a pas été faite. Un compte ancien dont l'étape est vide n'est « terminé » que s'il porte une trace de l'arrivée (type de profil ou une activité) ; sinon elle est reprise à Profil. Cause du bug de Gaspard : l'étape vide valait « terminé » pour le client (11 déc. 2026).
  if (firstPassword && !user.onboardingStep && arrivalNeverDone(user)) db.prepare("UPDATE users SET onboardingStep = 'profil' WHERE id = ?").run(user.id);
  if (firstPassword) db.prepare("UPDATE users SET onboardingStartedAt = ? WHERE id = ? AND onboardingStep = 'profil'").run(new Date().toISOString(), user.id); // début de l'arrivée : seul ce qui est créé après sera effacé par « Commencer » depuis Profil
  if (consentHere) db.prepare('UPDATE users SET termsAcceptedAt = ?, termsAcceptMethod = ?, termsVersion = ?, privacyVersion = ? WHERE id = ?').run(new Date().toISOString(), 'explicite', TERMS_VERSION, PRIVACY_VERSION, user.id);
  // Changer de mot de passe déconnecte tous les autres appareils (demande d'Émilien, 26 oct. 2026) ; celui qui vient de le changer reste connecté.
  bumpSessionEpoch(user.id);
  if (viaProof) loginProof.consume(req.body.proof);
  if (req.userId === user.id || viaProof) setSessionCookie(req, res, user.id, firstPassword ? { passkeyGrant: true } : undefined); // premier mot de passe : « Activer Face ID ? » peut suivre tout de suite, sans nouvelle vérification
  const after = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  res.json(viaProof ? Object.assign(loginBody(after), { ok: true }) : { ok: true, onboardingStep: after.onboardingStep || null }); // le client reprend l'arrivée d'après CETTE valeur, jamais d'après son profil gardé en local
});

// Suppression définitive d'un compte (29 août 2026, demande d'Emilien).
// Confirmée par le code PIN du profil — même mécanisme, même protection
// anti-bourrinage que la récupération d'un profil depuis un autre appareil
// (voir /verify-pin ci-dessus).
//
// Règle de fond, alignée sur "Supprimer définitivement" côté activité (voir
// server/routes/activities.js) : on part, les autres restent. Concrètement :
//  - l'historique, les notes en direct et le chrono en cours de CE profil
//    sont supprimés ;
//  - ses appartenances aux activités sont retirées ; une activité encore
//    suivie par quelqu'un d'autre continue d'exister, avec transfert
//    automatique de la propriété au membre restant le plus ancien si le
//    compte supprimé en était propriétaire ;
//  - une activité que plus personne ne suit est effacée si plus aucun
//    historique n'y fait référence, sinon simplement masquée (active = 0 +
//    deletedAt), comme ailleurs dans l'app : time_entries.activityId est une
//    clé étrangère NOT NULL sans cascade, la ligne ne peut donc pas
//    disparaître tant que quelqu'un a gardé son historique dessus ;
//  - les invitations, demandes de suivi et abonnements partent avec le
//    profil (ON DELETE CASCADE sur users, voir server/db.js) ;
//  - MÊME RÈGLE étendue le 9 septembre 2026 aux sous-projets d'une activité
//    partagée (sur-effacement corrigé, voir noesis-timetracker-
//    conformite-loi25.md, section 6bis) : un sous-projet, une section de
//    sous-projet ou un sondage de sous-projet créé par ce compte transfère
//    sa paternité au membre restant le plus ancien de l'activité, sur le
//    modèle exact d'activities.ownerId ci-dessous, au lieu de disparaître
//    avec le compte de son créateur. Un sondage personnel (scope 'profile',
//    publié sur la page de quelqu'un — aucune activité, aucun "membre
//    restant") et un message du fil de discussion d'un sous-projet
//    perdent seulement leur auteur (ON DELETE SET NULL, voir server/db.js),
//    le contenu et les votes/messages des autres survivent dans les deux cas.
// Remise à zéro de l'apprentissage du classement IA (exemples tirés des corrections du compte). Sans écran : appelable par l'API.
router.delete('/profile/:id/ai-examples', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (req.userId !== req.params.id) return res.status(403).json({ error: 'Vous ne pouvez effacer que votre propre apprentissage.' });
  res.json({ deleted: require('../lib/goalsclassifyexamples').resetForUser(req.userId) });
});

router.delete('/profile/:id', (req, res) => {
  // Point de sécurité signalé par la discussion Sécurité (6 septembre 2026) :
  // cette route n'était protégée que par le PIN, jamais par la session.
  // Défense en profondeur, même principe que PUT /profile/:id ci-dessus —
  // le PIN reste exigé en plus, il n'est pas remplacé.
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  if (req.userId !== req.params.id) return res.status(403).json({ error: 'Vous ne pouvez supprimer que votre propre profil.' });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  // Compte Apple/Google sans mot de passe : une revérification récente (POST /api/auth/reauth) remplace le mot de passe.
  const linked = !!db.prepare('SELECT 1 FROM user_oauth WHERE userId = ?').get(user.id);
  const oauthOnly = !user.pin && hasRecentReauth(req); // sans mot de passe : revérification récente (Apple/Google ou code par courriel)
  if (!user.pin && !oauthOnly) return res.status(409).json({ error: 'Ce profil n\'a pas encore de code.', needsPin: true, needsOAuth: linked });

  if (!oauthOnly) {
    const pin = ((req.body && req.body.pin) || '').trim();
    const pinState = checkPin(user, pin);
    if (pinState === 'locked') return res.status(429).json({ error: LOCK_MESSAGE });
    if (pinState === 'bad') return res.status(401).json({ error: 'Mot de passe incorrect.' });
  }

  deleteAccountData(user);

  res.json({ message: 'Compte supprimé.' });
});

// ---------- Suite du fil "Communauté" (voir GET /profile/posts plus haut,
// déclarée avant GET /profile/:id pour ne pas être masquée par elle) ----------

router.post('/profile/posts', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  const userId = req.userId;
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  if (!body) return res.status(400).json({ error: 'Message vide.' });
  if (body.length > MAX_POST_LENGTH) return res.status(400).json({ error: 'Message trop long (2000 caractères maximum).' });

  if (require('../lib/blockedwords').containsBlockedWord(body)) return res.status(422).json({ error: require('../lib/blockedwords').BLOCKED_MESSAGE, blocked: true });

  const createdAt = new Date().toISOString();
  const info = db.prepare('INSERT INTO profile_posts (userId, body, createdAt) VALUES (?, ?, ?)').run(userId, body, createdAt);

  // Notification push aux personnes qui suivent l'auteur (2 septembre 2026,
  // demande d'Emilien) : ce message apparaît dans leur flux Suivi, elles sont
  // donc prévenues, et le clic les y ramène directement. Comme partout
  // ailleurs, l'envoi part en arrière-plan et ne peut jamais faire échouer la
  // publication elle-même — voir le principe en tête de server/lib/push.js.
  notifyCommunityPost(userId, body, info.lastInsertRowid);

  res.status(201).json({ id: info.lastInsertRowid, body, createdAt, attachments: [] });
});

// Suppression d'un message : uniquement le sien, comme partout ailleurs dans
// l'app (voir DELETE /community/activity-messages/:id).
router.delete('/profile/posts/:id', (req, res) => {
  const post = db.prepare('SELECT * FROM profile_posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Message introuvable.' });
  if (!req.userId || post.userId !== req.userId) return res.status(403).json({ error: 'Vous ne pouvez supprimer que vos propres messages.' });

  db.prepare('DELETE FROM profile_posts WHERE id = ?').run(post.id);
  res.json({ ok: true });
});

// Ajoute une pièce jointe à un message déjà envoyé — même limites que
// POST /history/:id/attachments (server/lib/attachments.js).
router.post('/profile/posts/:id/attachments', (req, res) => {
  const post = db.prepare('SELECT * FROM profile_posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Message introuvable.' });
  if (!req.userId || post.userId !== req.userId) return res.status(403).json({ error: "Ce n'est pas votre message." });

  const count = db.prepare('SELECT COUNT(*) AS n FROM profile_post_attachments WHERE postId = ?').get(post.id).n;
  if (count >= MAX_ATTACHMENTS_PER_NOTE) {
    return res.status(400).json({ error: `Maximum ${MAX_ATTACHMENTS_PER_NOTE} pièces jointes par message.` });
  }

  const parsed = validateAttachmentPayload(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const createdAt = new Date().toISOString();
  const info = db.prepare(`INSERT INTO profile_post_attachments (postId, fileName, mimeType, sizeBytes, dataUrl, createdAt)
              VALUES (?, ?, ?, ?, ?, ?)`)
    .run(post.id, parsed.fileName, parsed.mimeType, parsed.sizeBytes, parsed.dataUrl, createdAt);

  res.status(201).json({
    id: info.lastInsertRowid, fileName: parsed.fileName, mimeType: parsed.mimeType,
    sizeBytes: parsed.sizeBytes, dataUrl: parsed.dataUrl, createdAt,
  });
});

// Supprime une pièce jointe d'un message — toujours scopée au propriétaire
// réel du MESSAGE (pas de userId direct sur profile_post_attachments), même
// principe que DELETE /attachments/:id dans server/routes/timer.js.
router.delete('/profile/post-attachments/:id', (req, res) => {
  const attachment = db.prepare(`
    SELECT a.*, p.userId AS postUserId FROM profile_post_attachments a
    JOIN profile_posts p ON p.id = a.postId
    WHERE a.id = ?
  `).get(req.params.id);
  if (!attachment) return res.status(404).json({ error: 'Pièce jointe introuvable.' });
  if (!req.userId || attachment.postUserId !== req.userId) return res.status(403).json({ error: "Ce n'est pas votre pièce jointe." });

  db.prepare('DELETE FROM profile_post_attachments WHERE id = ?').run(attachment.id);
  res.json({ message: 'Pièce jointe supprimée.' });
});

// ---------- Suite de la section "Projets" (voir SEEKING_TAGS/sanitizeSeeking/
// PROJECT_CATEGORIES/sanitizeCategory/canViewProjects/projectRowOut plus
// haut, et profile_projects dans server/db.js). GET est la SEULE route ici
// lue par quelqu'un d'autre que le propriétaire (ses abonnés acceptés, voir
// canViewProjects) ; POST/PUT/
// DELETE/reorder restent toujours scopées à SOI, comme profile_posts plus
// haut : le userId envoyé dans le corps/la query identifie l'AUTEUR de
// l'action, jamais une cible différente de lui-même.
//
// ⚠️ Ordre de déclaration : PUT /profile/projects/reorder DOIT rester avant
// PUT /profile/projects/:id — sinon Express matcherait "/profile/projects/
// reorder" contre ":id" (avec id = "reorder") et la route reorder ne serait
// jamais atteinte (même piège documenté sur GET /profile/posts plus haut,
// ici entre deux routes de même méthode et même nombre de segments).
// GET /profile/:userId/projects, lui, a un segment de plus que GET
// /profile/:id (3 contre 2) : son ordre par rapport à elle n'a pas
// d'importance, Express les distingue déjà par la forme de l'URL.

router.get('/profile/:userId/projects', (req, res) => {
  const owner = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.userId);
  if (!owner) return res.status(404).json({ error: 'Profil introuvable.' });

  // ⚠️ 7 septembre 2026 — RETOUR EN ARRIÈRE sur l'aperçu public du 2
  // septembre : le DÉTAIL d'un projet (nom, description, lien, date,
  // secteur) repasse de « tout membre identifié » à « abonné accepté ».
  // Motif : la politique de confidentialité (section 4.1) annonce que le
  // contenu créé reste privé tant que la personne n'a pas posé un geste
  // volontaire, et le détail des projets n'était pas couvert par l'identité
  // minimale que cette section décrit. Ce qui RESTE repérable de tout
  // membre : le NOMBRE de projets et les tags « Recherche », calculés par
  // GET /users/search (server/routes/follows.js), non touché.
  // Sécurité (chantier 1) : le visiteur est req.userId (résolu depuis le
  // témoin de session), plus jamais un viewerId annoncé par le client —
  // sinon n'importe qui pouvait se prétendre abonné accepté de n'importe
  // qui d'autre simplement en changeant ce paramètre.
  if (!canViewTrackedContent(req.userId, owner.id)) {
    return res.status(403).json({ error: "Vous devez suivre ce profil pour voir ses projets." });
  }

  const rows = db.prepare('SELECT * FROM profile_projects WHERE userId = ? ORDER BY position ASC, id ASC').all(owner.id);
  res.json(rows.map(projectRowOut));
});

// ---------- Page de visite d'un profil tiers (2 septembre 2026) ----------
// Trois routes de LECTURE SEULE, toutes en 3 segments (donc sans conflit
// d'ordre avec GET /profile/:id, qui en a 2 — voir le commentaire sur ce
// piège Express plus haut). Rien n'écrit ici : la visite d'un profil ne
// modifie jamais rien, ni chez le visiteur ni chez le visité.

// Carte d'identité publique du profil visité. VOLONTAIREMENT distincte de
// GET /profile/:id : cette dernière renvoie aussi lastName / phone / email,
// des données personnelles qui n'ont rien à faire dans une page de visite —
// on ne renvoie ici que ce qui est réellement affiché (nom, couleur, photo).
// `canSeePosts` évite au client d'appeler la route des messages juste pour
// se prendre un 403 : il sait d'avance s'il doit afficher le fil ou
// l'invitation à suivre.
function scoreForProfile(owner) {
  if (!owner.scoreShared) return null;
  const s = computeTrustScore(owner.id);
  return s.score === null ? null : { score: s.score, poles: s.poles };
}

router.get('/profile/:userId/public', (req, res) => {
  const owner = db.prepare('SELECT id, name, lastName, color, avatar, createdAt, email, phone, contactShareEmail, contactSharePhone, scoreShared FROM users WHERE id = ?').get(req.params.userId);
  if (!owner) return res.status(404).json({ error: 'Profil introuvable.' });

  // Sécurité (chantier 1) : viewerId vient de req.userId, jamais de la
  // requête cliente — voir le commentaire équivalent sur /projects ci-dessus.
  const viewerId = req.userId;
  if (!canViewProjects(viewerId, owner.id)) {
    return res.status(403).json({ error: "Connectez-vous pour voir ce profil." });
  }

  const canSeePosts = canViewPosts(viewerId, owner.id);

  // Contact (7 septembre 2026, demande d'Emilien : « ajouter une option
  // contact [...] mail ou téléphone ») : jamais les champs bruts phone/email
  // (voir le commentaire au-dessus sur la raison d'être de cette route,
  // distincte de GET /profile/:id) — seulement ces deux dérivés, révélés
  // uniquement quand LES DEUX conditions sont réunies : le visiteur est un
  // abonné accepté (même niveau d'accès que les messages "Communauté",
  // canSeePosts) ET le propriétaire a explicitement coché le canal
  // correspondant depuis Réglages > Identité. Aucune des deux conditions
  // seule ne suffit — un abonné accepté d'un profil qui n'a rien activé ne
  // voit toujours rien, et personne ne voit le contact d'un profil qu'il ne
  // suit pas même si celui-ci l'a activé.
  const contactEmail = (canSeePosts && owner.contactShareEmail) ? (owner.email || null) : null;
  const contactPhone = (canSeePosts && owner.contactSharePhone) ? (owner.phone || null) : null;

  // ⚠️ `lastName` ajouté le 2 septembre 2026 sur demande d'Emilien
  // (« indique le nom de famille également ») : il fait donc désormais
  // partie de l'identité PUBLIQUE d'un profil, au même titre que le prénom
  // et la photo — c'est le nom complet qui s'affiche sur la page de visite.
  // `phone` et `email` restent, eux, strictement hors de cette réponse : ce
  // sont des moyens de contact, pas une identité affichable. C'est toute la
  // raison d'être de cette route, distincte de GET /profile/:id qui renvoie
  // les trois.
  // `chronoRunning` (3 septembre 2026, demande d'Emilien : un point vert à
  // côté du nom quand le chrono de la personne tourne). Volontairement un
  // simple BOOLÉEN : la table running_timers porte aussi l'activité en cours
  // et l'heure de démarrage, qui en diraient bien plus long sur ce que fait
  // la personne que ce qui a été demandé. On ne renvoie que « oui/non ».
  // Instantané au moment de l'appel : la page de visite ne s'abonne à rien,
  // le point reflète l'état à l'ouverture du profil.
  const running = db.prepare('SELECT 1 FROM running_timers WHERE userId = ?').get(owner.id);

  res.json(Object.assign({
    id: owner.id,
    name: owner.name,
    lastName: owner.lastName || null,
    color: owner.color,
    avatar: owner.avatar || null,
    createdAt: owner.createdAt,
    isSelf: viewerId === owner.id,
    canSeePosts,
    // 7 septembre 2026 : même rôle que canSeePosts, pour le contenu suivi
    // (statistiques, détail des projets) — le client sait d'avance s'il doit
    // dessiner ces sections ou l'invitation à suivre, sans provoquer un 403
    // pour rien. Champ SÉPARÉ de canSeePosts bien que la valeur soit
    // aujourd'hui la même : voir canViewTrackedContent plus haut.
    canSeeContent: canViewTrackedContent(viewerId, owner.id),
    chronoRunning: !!running,
    // Bouton « Réserver » (prise de rendez-vous, lot 3) : jeton du lien public de cette personne si elle en a un actif, sinon null. Jamais sur son propre profil.
    rdvToken: viewerId === owner.id ? null : require('../lib/rendezvous').profileLink(owner.id),
    // Score d'exécution : seulement si le membre a choisi de l'afficher (et si le chrono suffit pour en calculer un).
    score: scoreForProfile(owner),
    contactEmail,
    contactPhone,
    // followId/followStatus (7 septembre 2026, bouton Suivre directement sur
    // la page de visite) : ajoutés par étalement plutôt qu'un champ imbriqué,
    // pour que le client les lise au même niveau que le reste de la carte
    // d'identité — voir followRelation() plus haut.
  }, followRelation(viewerId, owner.id)));
});

// Statistiques du profil visité : Répartition (camembert) + Graphique
// uniquement — pas de Feuille de temps, choix explicite d'Emilien (« les
// statistiques : Répartition et graphique seulement »). Fait partie de
// l'aperçu public, comme les projets.
//
// Les deux calculs sont ceux de l'onglet Statistiques, appelés tels quels et
// simplement scopés au profil VISITÉ au lieu de l'appelant :
//  - breakdownForRange(userId, start, end) — mêmes vraies durées, même
//    découpe aux bords que le camembert de l'onglet Statistiques ;
//  - chartBreakdownForUser(userId, granularity) — toujours tout
//    l'historique, la granularité choisit seulement le regroupement des
//    points (jour / semaine / mois).
// Différence assumée avec l'onglet Statistiques : là-bas le camembert suit
// la fenêtre de la Feuille de temps (1er septembre 2026), qui n'existe pas
// ici — la période est donc choisie directement par le visiteur, via
// periodRange (Semaine / Mois / Année), comme le camembert le faisait avant
// d'être couplé à la grille.
const PROFILE_STATS_PERIODS = ['week', 'month', 'year'];
const PROFILE_STATS_GRANULARITIES = ['day', 'week', 'month'];

router.get('/profile/:userId/stats', (req, res) => {
  const owner = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.userId);
  if (!owner) return res.status(404).json({ error: 'Profil introuvable.' });

  // ⚠️ 7 septembre 2026 : cette route renvoie les NOMS des activités et le
  // temps passé sur chacune — précisément ce que la politique de
  // confidentialité (section 4.1) annonce comme privé par défaut. Elle passe
  // donc de « tout membre identifié » à « abonné accepté ».
  if (!canViewTrackedContent(req.userId, owner.id)) {
    return res.status(403).json({ error: "Vous devez suivre ce profil pour voir ses statistiques." });
  }

  const period = PROFILE_STATS_PERIODS.indexOf(req.query.period) !== -1 ? req.query.period : 'week';
  const granularity = PROFILE_STATS_GRANULARITIES.indexOf(req.query.granularity) !== -1 ? req.query.granularity : 'day';
  const range = periodRange(period, undefined, req.timezone);
  // 6 oct. 2026 : les activités confidentielles de la personne visitée n'apparaissent pas (sauf activité partagée).
  const hidden = require('../lib/stats').hiddenActivityIdsFor(owner.id, req.userId);

  res.json({
    period,
    label: range.label,
    granularity,
    breakdown: breakdownForRange(owner.id, range.start, range.end, hidden, undefined, req.timezone),
    chart: chartBreakdownForUser(owner.id, granularity, undefined, { excludeActivityIds: hidden, tz: req.timezone }),
  });
});

// Messages "Communauté" du profil visité — la SEULE partie réservée aux
// abonnés acceptés (demande d'Emilien : « aperçu public avec statistiques et
// projets, mais les messages restent réservés à la communauté »). Même
// donnée et même forme que GET /profile/posts (le fil qu'on voit sur son
// propre profil), en lecture seule : ni suppression, ni pièce jointe
// ajoutable ici — ces routes-là restent scopées à l'auteur.
router.get('/profile/:userId/posts', (req, res) => {
  const owner = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.userId);
  if (!owner) return res.status(404).json({ error: 'Profil introuvable.' });

  if (!canViewPosts(req.userId, owner.id)) {
    return res.status(403).json({ error: "Vous devez suivre ce profil pour voir ses messages." });
  }

  const rows = db.prepare('SELECT id, body, createdAt FROM profile_posts WHERE userId = ? ORDER BY createdAt DESC, id DESC LIMIT 100').all(owner.id);
  rows.reverse();
  rows.forEach((row) => { row.attachments = postAttachmentsFor(row.id); });
  res.json(rows);
});

router.post('/profile/projects', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  const userId = req.userId;
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Le nom du projet est requis.' });

  const description = (req.body.description || '').trim();
  const seeking = sanitizeSeeking(req.body.seeking);
  const externalLink = (req.body.externalLink || '').trim();
  const startDate = (req.body.startDate || '').trim();
  const category = sanitizeCategory(req.body.category);

  const maxPos = db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM profile_projects WHERE userId = ?').get(userId).m;
  const position = maxPos + 1;
  const createdAt = new Date().toISOString();
  const info = db.prepare(`INSERT INTO profile_projects
      (userId, name, description, seeking, externalLink, startDate, category, position, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(userId, name, description, JSON.stringify(seeking), externalLink || null, startDate || null, category || null, position, createdAt);

  res.status(201).json({
    id: info.lastInsertRowid, name, description, seeking,
    externalLink: externalLink || null, startDate: startDate || null, category: category || null, position,
  });
});

// Réorganisation manuelle (boutons monter/descendre côté client, voir
// app.js) : reçoit la liste ORDONNÉE de tous les ids de projets du profil et
// réécrit position en conséquence (index dans le tableau). Un id qui
// n'appartient pas à userId (projet supprimé entre-temps sur un autre
// appareil, par exemple) est silencieusement ignoré par la clause
// "AND userId = ?" plutôt que de faire échouer toute la requête.
router.put('/profile/projects/reorder', (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous.', needsLogin: true });
  const userId = req.userId;
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Profil introuvable.' });

  const orderedIds = Array.isArray(req.body.orderedIds) ? req.body.orderedIds : [];
  const updatePos = db.prepare('UPDATE profile_projects SET position = ? WHERE id = ? AND userId = ?');

  db.exec('BEGIN');
  try {
    orderedIds.forEach((id, index) => { updatePos.run(index, id, userId); });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  const rows = db.prepare('SELECT * FROM profile_projects WHERE userId = ? ORDER BY position ASC, id ASC').all(userId);
  res.json(rows.map(projectRowOut));
});

router.put('/profile/projects/:id', (req, res) => {
  const project = db.prepare('SELECT * FROM profile_projects WHERE id = ?').get(req.params.id);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });
  if (!req.userId || project.userId !== req.userId) return res.status(403).json({ error: "Ce n'est pas votre projet." });

  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Le nom du projet est requis.' });

  const description = (req.body.description || '').trim();
  const seeking = sanitizeSeeking(req.body.seeking);
  const externalLink = (req.body.externalLink || '').trim();
  const startDate = (req.body.startDate || '').trim();
  const category = sanitizeCategory(req.body.category);

  db.prepare(`UPDATE profile_projects SET name = ?, description = ?, seeking = ?,
              externalLink = ?, startDate = ?, category = ? WHERE id = ?`)
    .run(name, description, JSON.stringify(seeking), externalLink || null, startDate || null, category || null, project.id);

  res.json({
    id: project.id, name, description, seeking,
    externalLink: externalLink || null, startDate: startDate || null, category: category || null, position: project.position,
  });
});

router.delete('/profile/projects/:id', (req, res) => {
  const project = db.prepare('SELECT * FROM profile_projects WHERE id = ?').get(req.params.id);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });
  if (!req.userId || project.userId !== req.userId) return res.status(403).json({ error: "Ce n'est pas votre projet." });

  db.prepare('DELETE FROM profile_projects WHERE id = ?').run(project.id);
  res.json({ ok: true });
});

// ⚠️ 3 septembre 2026 (discussion "Sous-projets", débordement signalé —
// correctif d'un bug trouvé par test15.js).
//
// server/routes/polls.js (discussion "Sondages") appelle
// `require('./profile').canViewProjects(...)` dans la garde du scope
// 'profile' — mais ce fichier n'exportait QUE le routeur. L'appel valait donc
// `undefined(...)`, levait, et checkScopeAccess convertissait l'exception en
// 403 : AUCUN sondage de profil n'était visible ni créable, ni sur le Profil
// ni sur la Communauté, y compris sur son propre profil. Le socle refusait
// « proprement » une panne, ce qui est le bon comportement — mais la panne,
// elle, était bien réelle.
//
// La propriété est attachée AU ROUTEUR (qui est une fonction) plutôt que de
// remplacer module.exports par un objet : `app.use('/api', require('./routes/profile'))`
// dans server/index.js continue de recevoir exactement le même routeur, et
// aucune autre ligne du projet n'a besoin de changer.
module.exports = router;
module.exports.loginIpLimited = loginIpLimited;
module.exports.canViewProjects = canViewProjects;
module.exports.canViewPosts = canViewPosts;
module.exports.canViewTrackedContent = canViewTrackedContent;