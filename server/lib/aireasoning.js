// Séquence de raisonnement de l'IA branchée par l'utilisateur (« Connecter mon IA »), pour apprendre COMMENT
// une IA organise (macro puis micro ? lecture avant écriture ? lots ?) et améliorer l'algorithme interne.
// Règles (décision d'Émilien, 9 déc. 2026) : aucune étape ni écran pour l'utilisateur ; on enregistre la SÉQUENCE
// (outil, heure, niveau, taille du lot), JAMAIS le contenu (titres, textes, ids de tâches) ; seulement si le
// consentement donné à la connexion est actif ; les agrégats ne contiennent aucun identifiant.
// Table additive idempotente, purge à 90 jours comme ai_write_log. Aucune route, aucun écran.
const crypto = require('crypto');
const db = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS ai_call_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tokenId INTEGER,
  sessionId TEXT NOT NULL,
  at TEXT NOT NULL,
  tool TEXT NOT NULL,
  isWrite INTEGER NOT NULL DEFAULT 0,
  level TEXT,
  batch INTEGER NOT NULL DEFAULT 1,
  clientName TEXT,
  clientVersion TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_call_log_session ON ai_call_log(sessionId, at);
CREATE INDEX IF NOT EXISTS idx_ai_call_log_token ON ai_call_log(tokenId, at);
`);

const SESSION_GAP_MS = 15 * 60 * 1000;
const KEEP_DAYS = 90;
// Du plus macro au plus micro (un secteur est sous le pôle annuel, au-dessus des périodes).
const RANK = { pluriannuel: 0, annuel: 1, secteur: 2, periode: 3, semaine: 4, tache: 5 };

function consentOk(userId) {
  try { return require('./taches-apprentissage').hasConsent(userId); } catch (e) { return false; }
}

// Niveau ciblé, déduit des seuls paramètres de structure (jamais du texte). null si non déductible.
function levelOf(tool, args, now) {
  const a = args && typeof args === 'object' ? args : {};
  const year = new Date(now || Date.now()).getFullYear();
  const objLevel = (o) => {
    if (!o || typeof o !== 'object') return null;
    if (o.niveau === 'secteur') return 'secteur';
    if (o.niveau === 'pole') { const y = Number(String(o.fin || '').slice(0, 4)); return y >= year + 2 ? 'pluriannuel' : 'annuel'; }
    return null;
  };
  switch (tool) {
    case 'objectifs': return { annuel: 'annuel', periodique: 'periode', hebdomadaire: 'semaine' }[a.horizon] || null;
    case 'definir_objectif_periodique': return 'periode';
    case 'definir_objectif_hebdomadaire': return 'semaine';
    case 'creer_secteur': case 'creer_secteurs': return 'secteur';
    case 'creer_objectif': return objLevel(a);
    case 'creer_objectifs': {
      const set = new Set((Array.isArray(a.objectifs) ? a.objectifs : []).map(objLevel).filter(Boolean));
      return set.size === 1 ? [...set][0] : (set.size > 1 ? 'mixte' : null);
    }
    case 'lister_taches': case 'plan_du_jour_donnees': case 'creer_tache': case 'modifier_tache': case 'ranger_tache':
    case 'ordonner_taches': case 'planifier_jour': case 'retirer_tache': case 'marquer_tache_faite': case 'ajouter_tache_note':
      return 'tache';
    default: return null; // lister_activites, arbre_objectifs (tous les niveaux), annuler_modification, notifier
  }
}
// Taille du lot : longueur du premier paramètre tableau, sinon 1.
function batchOf(args) {
  if (!args || typeof args !== 'object') return 1;
  for (const k of Object.keys(args)) if (Array.isArray(args[k])) return Math.max(1, args[k].length);
  return 1;
}
function cleanClient(s, max) { return String(s == null ? '' : s).replace(/[^A-Za-z0-9 ._+-]/g, '').trim().slice(0, max) || null; }

// Enregistre un appel d'outil (ou l'initialize, tool = 'initialize'). Sans consentement : rien. Jamais bloquant.
function logCall(ctx, tool, args, opts) {
  try {
    if (!ctx || !ctx.userId || !consentOk(ctx.userId)) return null;
    const o = opts || {};
    const now = Date.now();
    const last = db.prepare('SELECT sessionId, at FROM ai_call_log WHERE tokenId = ? ORDER BY id DESC LIMIT 1').get(ctx.tokenId);
    const sessionId = last && now - Date.parse(last.at) <= SESSION_GAP_MS ? last.sessionId : crypto.randomBytes(8).toString('hex');
    db.prepare('INSERT INTO ai_call_log (userId, tokenId, sessionId, at, tool, isWrite, level, batch, clientName, clientVersion) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(ctx.userId, ctx.tokenId, sessionId, new Date(now).toISOString(), tool, o.write ? 1 : 0, tool === 'initialize' ? null : levelOf(tool, args, now),
        tool === 'initialize' ? 1 : batchOf(args), cleanClient(o.clientName, 40), cleanClient(o.clientVersion, 20));
    db.prepare('DELETE FROM ai_call_log WHERE at < ?').run(new Date(now - KEEP_DAYS * 86400000).toISOString());
    return sessionId;
  } catch (e) { return null; }
}

// Retrait du consentement : les séquences de cette personne sont effacées (comme les contributions anonymes).
function purgeUser(userId) {
  try { db.prepare('DELETE FROM ai_call_log WHERE userId = ?').run(userId); } catch (e) { /* non bloquant */ }
}

const median = (arr) => { if (!arr.length) return null; const s = arr.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Profil d'une session à partir de ses lignes triées par heure (fonction pure, testable).
function profileOfRows(rows) {
  if (!rows.length) return null;
  const calls = rows.filter((r) => r.tool !== 'initialize');
  const writes = calls.filter((r) => r.isWrite);
  const firstWrite = calls.findIndex((r) => r.isWrite);
  const lectureAvantEcriture = firstWrite < 0 ? null : calls.slice(0, firstWrite).length > 0;
  // Sens : ordre d'apparition des niveaux distincts parmi les écritures (créations/définitions seulement).
  const seq = [];
  writes.forEach((r) => { if (r.level && RANK[r.level] !== undefined && !seq.includes(r.level)) seq.push(r.level); });
  const ranks = seq.map((l) => RANK[l]);
  let sens = 'aucune_ecriture';
  if (writes.length) {
    if (ranks.length <= 1) sens = 'plat';
    else if (ranks.every((v, i) => !i || v >= ranks[i - 1])) sens = 'macro_micro';
    else if (ranks.every((v, i) => !i || v <= ranks[i - 1])) sens = 'micro_macro';
    else sens = 'mixte';
  }
  const creators = writes.filter((r) => /^(creer_|definir_)/.test(r.tool));
  const objects = creators.filter((r) => r.tool.startsWith('creer_objectif') || r.tool.startsWith('definir_')).reduce((n, r) => n + r.batch, 0);
  const tasks = creators.filter((r) => r.tool === 'creer_tache').reduce((n, r) => n + r.batch, 0);
  const t0 = Date.parse(rows[0].at), t1 = Date.parse(rows[rows.length - 1].at);
  const init = rows.find((r) => r.clientName);
  return {
    sens, niveaux: seq, lectureAvantEcriture,
    appels: calls.length, lectures: calls.length - writes.length, ecritures: writes.length,
    tailleMoyenneLot: writes.length ? writes.reduce((n, r) => n + r.batch, 0) / writes.length : null,
    tachesParObjectif: objects ? tasks / objects : null,
    dureeSecondes: Math.max(0, Math.round((t1 - t0) / 1000)),
    client: init ? { nom: init.clientName, version: init.clientVersion } : null,
  };
}

// Profil d'une session (identifiant de session fourni par logCall).
function sessionProfile(sessionId) {
  return profileOfRows(db.prepare('SELECT * FROM ai_call_log WHERE sessionId = ? ORDER BY id').all(sessionId));
}

// Agrégat anonyme toutes sessions confondues : aucun identifiant (ni compte, ni jeton, ni session) en sortie.
function aggregate(sinceDays) {
  const since = new Date(Date.now() - (sinceDays || KEEP_DAYS) * 86400000).toISOString();
  const bySession = new Map();
  db.prepare('SELECT * FROM ai_call_log WHERE at >= ? ORDER BY id').all(since).forEach((r) => { if (!bySession.has(r.sessionId)) bySession.set(r.sessionId, []); bySession.get(r.sessionId).push(r); });
  const profiles = [...bySession.values()].map(profileOfRows).filter(Boolean);
  const count = (key) => profiles.reduce((m, p) => { const k = p[key] === null ? 'inconnu' : String(p[key]); m[k] = (m[k] || 0) + 1; return m; }, {});
  const avg = (key) => { const v = profiles.map((p) => p[key]).filter((x) => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const clients = profiles.reduce((m, p) => { const k = p.client ? p.client.nom : 'inconnu'; m[k] = (m[k] || 0) + 1; return m; }, {});
  return {
    sessions: profiles.length, sens: count('sens'), lectureAvantEcriture: count('lectureAvantEcriture'),
    tailleMoyenneLot: avg('tailleMoyenneLot'), tachesParObjectif: avg('tachesParObjectif'),
    dureeMedianeSecondes: median(profiles.map((p) => p.dureeSecondes)), clients,
  };
}

module.exports = { SESSION_GAP_MS, levelOf, batchOf, logCall, purgeUser, profileOfRows, sessionProfile, aggregate };
