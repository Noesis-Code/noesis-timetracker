// Modules activables par utilisateur (socle, 19 oct. 2026). Désactiver un module ne supprime AUCUNE donnée.
// Ce lot ne masque encore rien : il ne fait que stocker et valider le choix (users.modules, JSON ; NULL = défaut).
const db = require('../db');

// Un seul endroit à changer pour décider quels modules un NOUVEAU compte reçoit (décision d'Émilien en attente : tout actif pour l'instant).
// Ensembles A et B actifs ; Communauté et Profil (optionnels) inactifs.
// Capitale (lot 5, 22 déc. 2026) : actif par défaut pour tous, comme avant l'interrupteur (aucun compte existant ne perd l'accès, données conservées même éteint) ; « Trade » (trade2) reste réservé à sa liste d'ids.
const NEW_ACCOUNT_DEFAULT_MODULES = ['stats', 'stats-tasks', 'roadmap', 'sharing', 'calendar', 'ai', 'notifications', 'capitale'];

// Ensembles (décision d'Émilien, étendue le 26 oct. 2026) : au moins UN des trois doit rester actif (Chrono, dans core, fait partie de A côté produit).
// A « Chrono » : statistiques du chrono / feuille de temps. B « Feuille de route » : statistiques des tâches + Feuille de route. C « Horaire » : horaires du personnel.
// `anchor` = module dont l'état dit si l'ensemble est actif.
const BUNDLES = {
  time: { label: 'Chrono', anchor: 'stats', modules: ['stats'], all: ['stats'] },
  tasks: { label: 'Feuille de route', anchor: 'roadmap', modules: ['roadmap', 'stats-tasks'], all: ['roadmap', 'stats-tasks', 'calendar', 'ai'] },
  horaire: { label: 'Horaire', anchor: 'horaire', modules: ['horaire'], all: ['horaire'] },
};
// Repli d'un état stocké sans aucun ensemble actif : on rallume les deux ensembles historiques (Horaire reste un choix explicite).
const FALLBACK_BUNDLES = ['time', 'tasks'];
// Optionnels, indépendants des ensembles.
const OPTIONAL = ['community', 'profile', 'trade', 'trade2', 'capitale'];
// Communauté et Profil vont ensemble (un seul module côté usage) : les deux clés sont toujours égales.
const LINKED = ['community', 'profile'];
function linkPair(m, preferred) {
  const v = preferred === undefined ? !!(m.community && m.profile) : !!preferred;
  LINKED.forEach((k) => { m[k] = v; });
  return m;
}

// id -> { label, requires }. core toujours actif ; offer1 listé mais jamais activable ici (droit géré par l'offre/paiement).
const MODULES = {
  core: { label: 'Noyau', requires: [] },
  stats: { label: 'Statistiques', requires: [] },
  'stats-tasks': { label: 'Statistiques des tâches', requires: ['roadmap'] },
  sharing: { label: 'Activités partagées', requires: [] },
  community: { label: 'Communauté', requires: [] },
  profile: { label: 'Profil', requires: [] },
  roadmap: { label: 'Feuille de route', requires: [] },
  calendar: { label: 'Calendrier', requires: ['roadmap'] },
  ai: { label: 'Assistant IA', requires: ['roadmap'] },
  notifications: { label: 'Notifications', requires: [] },
  trade: { label: 'Trade Tracker', requires: [] },
  trade2: { label: 'Trade', requires: [] }, // « Trade » de Capitale (lot 5) : indépendant de « Capitale », aucun des deux ne dépend de l'autre
  capitale: { label: 'Capitale', requires: [] },
  horaire: { label: 'Horaire', requires: [] },
  offer1: { label: 'Offre payante', requires: ['roadmap', 'ai'] },
};
const ALWAYS_ON = ['core'];
const NOT_TOGGLEABLE = ['core', 'offer1'];

// Trade Tracker (produit séparé relié à TMT) : module optionnel, DÉSACTIVÉ par défaut pour tous, réservé aux ids listés dans
// TRADE_ALLOWED_USER_IDS (séparés par des virgules ; vide ou absent = personne). Lu à chaque appel (pas de cache).
function tradeAllowedIds() {
  return String(process.env.TRADE_ALLOWED_USER_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);
}
function isTradeAllowed(userId) { return !!userId && tradeAllowedIds().includes(String(userId)); }

// Trade 2 (nom provisoire, module « Trade » dans le serveur TMT) : même principe, ids listés dans TRADE2_ALLOWED_USER_IDS (vide = personne).
function trade2AllowedIds() {
  return String(process.env.TRADE2_ALLOWED_USER_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);
}
// Sur staging (RAILWAY_ENVIRONMENT_NAME = 'staging', environnement de test), tous les comptes y ont accès (27 déc. 2026, demande de Gaspard) ;
// en production et hors serveur hébergé, seule la liste TRADE2_ALLOWED_USER_IDS compte. Le module reste éteint tant que le compte ne l'allume pas.
function isTrade2Allowed(userId) {
  if (!userId) return false;
  if (process.env.RAILWAY_ENVIRONMENT_NAME === 'staging') return true;
  return trade2AllowedIds().includes(String(userId));
}

// Horaire (28 oct. 2026, décision d'Émilien) : réservé aux comptes ENTREPRISE (users.accountType = 'entreprise'). Exception hors
// production seulement : HORAIRE_ALLOW_USER_IDS (ids séparés par des virgules), lue à chaque appel, ignorée quand
// RAILWAY_ENVIRONMENT_NAME vaut 'production'. Le type du compte ne change pas.
function horaireAllowIds() {
  if (process.env.RAILWAY_ENVIRONMENT_NAME === 'production') return [];
  return String(process.env.HORAIRE_ALLOW_USER_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);
}
function isHoraireAllowed(userId) {
  if (!userId) return false;
  if (horaireAllowIds().includes(String(userId))) return true;
  const r = db.prepare('SELECT accountType FROM users WHERE id = ?').get(userId);
  return !!r && r.accountType === 'entreprise';
}

function defaults() {
  const out = {};
  for (const id of Object.keys(MODULES)) out[id] = ALWAYS_ON.includes(id) || NEW_ACCOUNT_DEFAULT_MODULES.includes(id);
  out.offer1 = false;
  return linkPair(out);
}

// Comptes existants (colonne NULL) : tout actif, comme avant ce socle (sauf Horaire, ajouté le 26 oct. 2026 : il se choisit).
function legacyDefaults() {
  const out = {};
  for (const id of Object.keys(MODULES)) out[id] = id !== 'offer1' && id !== 'trade' && id !== 'trade2' && id !== 'horaire';
  return out;
}

function normalize(raw, userId) {
  const base = legacyDefaults();
  if (raw && typeof raw === 'object') {
    for (const id of Object.keys(raw)) {
      if (MODULES[id] && !NOT_TOGGLEABLE.includes(id)) base[id] = !!raw[id];
    }
  }
  // Repli : une valeur stockée où AUCUN ensemble n'est actif (état hérité d'une ancienne version) rendait Feuille de route et
  // Statistiques vides (403 module_off). Jamais d'état « tout coupé » : on rallume Chrono et Feuille de route (aucune donnée n'était perdue).
  // Compte individu (hors exception) : jamais Horaire ; s'il était son seul ensemble, Chrono le remplace (rien n'est supprimé, S6).
  if (userId && base.horaire && !isHoraireAllowed(userId)) {
    base.horaire = false;
    if (!Object.keys(BUNDLES).some((b) => base[BUNDLES[b].anchor])) BUNDLES.time.all.forEach((id) => { base[id] = true; });
  }
  if (!Object.keys(BUNDLES).some((b) => base[BUNDLES[b].anchor])) FALLBACK_BUNDLES.forEach((b) => BUNDLES[b].all.forEach((id) => { base[id] = true; }));
  if (!isTradeAllowed(userId)) base.trade = false; // jamais actif pour un id non autorisé (même si la colonne dit vrai)
  if (!isTrade2Allowed(userId)) base.trade2 = false;
  return linkPair(base);
}

function getModules(userId) {
  const row = db.prepare('SELECT modules FROM users WHERE id = ?').get(userId);
  if (!row) return null;
  let raw = null;
  if (row.modules) { try { raw = JSON.parse(row.modules); } catch (e) { raw = null; } }
  return normalize(raw, userId);
}

function isEnabled(userId, name) {
  if (!MODULES[name]) return false;
  if (ALWAYS_ON.includes(name)) return true;
  const m = getModules(userId);
  return !!(m && m[name]);
}

// Valide un état complet ; renvoie { ok, error? }.
function validate(next, userId) {
  for (const id of Object.keys(MODULES)) {
    if (!next[id]) continue;
    for (const dep of MODULES[id].requires) {
      if (!next[dep]) {
        return { ok: false, error: `Impossible : « ${MODULES[id].label} » a besoin de « ${MODULES[dep].label} ». Désactivez d'abord « ${MODULES[id].label} ».` };
      }
    }
  }
  if (!Object.keys(BUNDLES).some((b) => next[BUNDLES[b].anchor])) {
    return { ok: false, error: userId && !isHoraireAllowed(userId) ? 'Gardez au moins un ensemble : « Chrono » ou « Feuille de route ».' : 'Gardez au moins un ensemble : « Chrono », « Feuille de route » ou « Horaire ».' };
  }
  return { ok: true };
}

// patch = { id: bool, ... } ; refuse un id inconnu, core/offer1, ou une dépendance rompue.
function setModules(userId, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, status: 400, error: 'Modules invalides.' };
  const current = getModules(userId);
  if (!current) return { ok: false, status: 404, error: 'Profil introuvable.' };
  const next = Object.assign({}, current);
  for (const id of Object.keys(patch)) {
    if (!MODULES[id]) return { ok: false, status: 400, error: `Module inconnu : ${id}.` };
    if (typeof patch[id] !== 'boolean') return { ok: false, status: 400, error: 'Modules invalides.' };
    if (id === 'trade' && patch[id] && !isTradeAllowed(userId)) return { ok: false, status: 403, error: "Trade Tracker n'est pas disponible pour ce compte." };
    if (id === 'trade2' && patch[id] && !isTrade2Allowed(userId)) return { ok: false, status: 403, error: "Trade n'est pas disponible pour ce compte." };
    if (id === 'horaire' && patch[id] && !isHoraireAllowed(userId)) return { ok: false, status: 403, error: 'Réservé aux comptes entreprise.' };
    if (NOT_TOGGLEABLE.includes(id)) {
      if (patch[id] !== current[id] && !(id === 'core' && patch[id] === true)) {
        return { ok: false, status: 400, error: id === 'core' ? 'Le noyau ne peut pas être désactivé.' : "L'offre payante ne s'active pas ici." };
      }
      continue;
    }
    next[id] = patch[id];
  }
  // Dépendances automatiques : activer un module active ce dont il a besoin ; un module resté actif sans son prérequis
  // (état hérité ou partiel) est coupé, au lieu de refuser l'enregistrement.
  const need = (id) => { for (const d of MODULES[id].requires) { if (!next[d]) { next[d] = true; need(d); } } };
  Object.keys(patch).forEach((id) => { if (patch[id] === true && MODULES[id] && !NOT_TOGGLEABLE.includes(id)) need(id); });
  for (let changed = true; changed;) {
    changed = false;
    for (const id of Object.keys(MODULES)) {
      if (next[id] && !NOT_TOGGLEABLE.includes(id) && MODULES[id].requires.some((d) => !next[d])) { next[id] = false; changed = true; }
    }
  }
  // Au moins un des trois ensembles (Chrono, Feuille de route, Horaire) reste actif : un état sans aucun est refusé par validate() (26 oct. 2026).
  const linked = LINKED.find((k) => k in patch);
  if (linked) linkPair(next, patch[linked]);
  const v = validate(next, userId);
  if (!v.ok) return { ok: false, status: 409, error: v.error };
  db.prepare('UPDATE users SET modules = ? WHERE id = ?').run(JSON.stringify(next), userId);
  return { ok: true, modules: next };
}

// `trade` n'est listé que pour les ids autorisés (userId requis).
function list(userId) {
  return Object.keys(MODULES).filter((id) => (id !== 'trade' || isTradeAllowed(userId)) && (id !== 'trade2' || isTrade2Allowed(userId)) && (id !== 'horaire' || isHoraireAllowed(userId))).map((id) => ({ id, bundle: Object.keys(BUNDLES).find((b) => BUNDLES[b].modules.includes(id)) || (OPTIONAL.includes(id) ? 'optional' : null), label: MODULES[id].label, requires: MODULES[id].requires, toggleable: !NOT_TOGGLEABLE.includes(id) }));
}

module.exports = { BUNDLES, OPTIONAL, MODULES, NEW_ACCOUNT_DEFAULT_MODULES, defaults, isTradeAllowed, isTrade2Allowed, isHoraireAllowed, getModules, isEnabled, setModules, validate, list };
