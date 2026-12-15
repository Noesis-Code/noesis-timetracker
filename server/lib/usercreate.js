// Création d'un profil : une seule logique pour POST /api/profile (courriel + mot de passe) et la connexion Apple/Google (server/routes/oauth.js).
// Les validations (champs, mot de passe, doublons) restent à l'appelant ; ici seulement l'écriture et les valeurs par défaut du nouveau compte.
const { randomUUID } = require('node:crypto');
const db = require('../db');
const { makePinRecord } = require('./auth');
const { PRIVACY_VERSION, TERMS_VERSION, MARKETING_CONSENT_VERSION } = require('./legalversions');

// pin = mot de passe en clair, ou null (compte Apple/Google sans mot de passe).
function createUser({ name, lastName, phone, email, color, pin, lang, marketingConsent, directoryConsent, accountType, onboarding, termsMethod }) {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const mk = marketingConsent ? 1 : 0;
  const dir = directoryConsent ? 1 : 0;
  db.prepare('INSERT INTO users (id, name, lastName, phone, email, color, createdAt, pin, theme, shareProfile, lang, marketingConsent, marketingConsentAt, marketingConsentVersion, directoryConsent, termsAcceptedAt, termsVersion, privacyVersion) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, name, lastName, phone, email, color, createdAt, pin ? makePinRecord(pin) : null, 'dark', lang, mk, createdAt, MARKETING_CONSENT_VERSION, dir, createdAt, TERMS_VERSION, PRIVACY_VERSION);
  db.prepare('UPDATE users SET termsAcceptMethod = ? WHERE id = ?').run(termsMethod === 'implicite' ? 'implicite' : 'explicite', id); // Loi 25 : comment les conditions ont été acceptées
  db.prepare('UPDATE users SET passwordStrong = 1 WHERE id = ?').run(id); // mot de passe fort dès la création (Apple/Google : aucun mot de passe à renforcer)
  if (accountType === 'entreprise') db.prepare("UPDATE users SET accountType = 'entreprise' WHERE id = ?").run(id);
  if (onboarding) db.prepare("UPDATE users SET onboardingStep = 'profil', shareProfile = 0, onboardingStartedAt = ? WHERE id = ?").run(createdAt, id); // profil non partagé tant que le parcours n'a pas passé l'étape « détails » // nouveau compte : parcours profil -> détails -> IA -> activités
  db.prepare('UPDATE users SET modules = ?, modulesChosen = 0 WHERE id = ?').run(JSON.stringify(require('./modules').defaults()), id);
  return { id, createdAt, marketingConsent: mk, directoryConsent: dir };
}

module.exports = { createUser };
