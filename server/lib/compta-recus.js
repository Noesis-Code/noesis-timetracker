// Comptabilité : lecture automatique d'un reçu (photo) pour PRÉREMPLIR le formulaire « Saisir une dépense » (Achat / Charge). L'IA propose, ne décide jamais : rien n'est enregistré ici,
// la réponse ne contient que des champs à afficher, modifiables, que l'utilisateur valide par l'Enregistrer existant. Un champ illisible, invalide ou incohérent est ABSENT (vide).
// BLOQUÉE PAR DÉFAUT : sans la variable d'environnement RECUS_AUTO=1, aucun appel à l'IA (0 $) et la réponse est « indisponible » (l'interface ne montre rien de nouveau).
// Fonction de l'abonnement Expansion (hasOffer1Access) ; coût imputé au budget IA du compte (aibudget.fetchAnthropic : plafonds, journal de coût, masquage).
// Loi 25 : l'image part chez un tiers (Anthropic) ; accord mémorisé par compte AVANT le premier envoi (table compta_recus_accord), révocable. Jamais journalisé : ni l'image, ni le texte lu, ni les valeurs.
// Fiche : docs/fonctionnalites/comptabilite.md (« Lecture automatique des reçus »).
const db = require('../db');
const c = require('./compta');
const P = require('./compta-recus-prompt');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_recus_accord (
  userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  acceptedAt TEXT NOT NULL,
  version TEXT NOT NULL
);
`);

const ACCORD_VERSION = '1'; // à incrémenter si le libellé de l'accord (client, TEXTE À FAIRE VALIDER PAR ÉMILIEN / JURISTE) change
const READ_MIMES = ['image/jpeg', 'image/png', 'image/webp']; // PDF et HEIC : non lus dans cette version (saisie manuelle)
const MAX_READ_BYTES = 4 * 1024 * 1024;
const PER_MINUTE = 10, PER_DAY = 100;

const enabled = () => String(process.env.RECUS_AUTO || '').trim() === '1';
function hasAccess(userId) { try { return require('./offer1access').hasOffer1Access(userId); } catch (e) { return false; } }
// Disponible = interrupteur serveur + abonnement Expansion + clé IA posée. Sinon le client ne montre rien de nouveau.
function availableFor(userId) { return enabled() && hasAccess(userId) && !!process.env.ANTHROPIC_API_KEY; }

// ----- Accord Loi 25 (par compte) -----
const accepted = (userId) => !!db.prepare('SELECT 1 FROM compta_recus_accord WHERE userId = ?').get(String(userId));
function accept(userId) { db.prepare('INSERT INTO compta_recus_accord (userId, acceptedAt, version) VALUES (?, ?, ?) ON CONFLICT(userId) DO UPDATE SET acceptedAt = excluded.acceptedAt, version = excluded.version').run(String(userId), new Date().toISOString(), ACCORD_VERSION); }
const revoke = (userId) => db.prepare('DELETE FROM compta_recus_accord WHERE userId = ?').run(String(userId)).changes;

// ----- Limite de débit par utilisateur (mémoire : 10 lectures / minute, 100 / 24 h) -----
const hits = new Map();
function rateOk(userId, now) {
  const k = String(userId), t = now || Date.now(), arr = (hits.get(k) || []).filter((x) => t - x < 86400000);
  if (arr.length >= PER_DAY || arr.filter((x) => t - x < 60000).length >= PER_MINUTE) { hits.set(k, arr); return false; }
  arr.push(t); hits.set(k, arr); return true;
}
const resetLimits = () => hits.clear();

// ----- Validation stricte de la sortie du modèle (pure, testée) -----
const int = (v) => (typeof v === 'number' && Number.isInteger(v) ? v : null);
function cleanName(v) { if (typeof v !== 'string') return null; const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); return s && s.length <= 80 ? s : null; }
function cleanDate(v, todayIso) {
  if (!c.isDate(v)) return null;
  const t = todayIso || c.today(), min = (Number(t.slice(0, 4)) - 10) + t.slice(4), max = new Date(Date.parse(t + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  return v >= min && v <= max ? v : null; // ni plus de 10 ans dans le passé, ni dans le futur
}
function cleanTps(v) { const m = typeof v === 'string' ? /^(\d{9})\s*RT\s*(\d{4})$/i.exec(v.trim()) : null; return m ? m[1] + ' RT' + m[2] : null; }
function cleanTvq(v) { const m = typeof v === 'string' ? /^(\d{10})\s*TQ\s*(\d{4})$/i.exec(v.trim()) : null; return m ? m[1] + ' TQ' + m[2] : null; }
const near = (got, expected) => Math.abs(got - expected) <= Math.max(3, Math.round(expected * 0.1));
// Sortie brute (texte) -> { vendor, date, amountCents, tps, tvq, tpsNo, tvqNo } sans les champs vides.
function sanitize(text, todayIso) {
  let raw = null;
  try { const s = String(text == null ? '' : text); raw = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); } catch (e) { return {}; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const f = { vendor: cleanName(raw.vendor), date: cleanDate(raw.date, todayIso), amountCents: int(raw.amountCents), tps: int(raw.tps), tvq: int(raw.tvq), tpsNo: cleanTps(raw.tpsNo), tvqNo: cleanTvq(raw.tvqNo) };
  if (f.amountCents !== null && (f.amountCents <= 0 || f.amountCents > c.MAX_CENTS)) f.amountCents = null;
  for (const k of ['tps', 'tvq']) if (f[k] !== null && (f[k] < 0 || f[k] > c.MAX_CENTS)) f[k] = null;
  // Cohérence des taxes avec le montant avant taxes (5 % et 9,975 %) : le montant lu pourrait être le total payé.
  if (f.amountCents !== null && f.tps !== null && f.tps > 0) {
    const a = f.amountCents, t = c.taxes(a, 'tpstvq');
    if (!near(f.tps, t.tps) || (f.tvq !== null && f.tvq > 0 && !near(f.tvq, t.tvq))) {
      const sub = a - f.tps - (f.tvq || 0), ts = sub > 0 ? c.taxes(sub, 'tpstvq') : null;
      if (ts && near(f.tps, ts.tps)) f.amountCents = null; // le « montant » est en fait le total : incertain, laissé vide
      f.tps = null; f.tvq = null;
    }
  }
  const out = {};
  for (const k of Object.keys(f)) if (f[k] !== null) out[k] = f[k];
  return out;
}

// ----- Lecture -----
// deps.fetchAnthropic : injectable (tests, faux fournisseur ; aucun appel réseau réel). Réponses :
//  { available:false } · { available:true, consent:false } · { available:true, limited:true, message } · { available:true, blocked:true, message } · { available:true, fields }
async function lire(userId, body, deps) {
  if (!availableFor(userId)) return { available: false };
  if (!accepted(userId)) return { available: true, consent: false };
  const f = c.parseReceipt(body); // 400 si le fichier n'est pas une image valide (mêmes contrôles que les justificatifs)
  if (!READ_MIMES.includes(f.mimeType) || f.data.length > MAX_READ_BYTES) return { available: true, fields: {} };
  const ab = require('./aibudget');
  const call = (deps && deps.fetchAnthropic) || ((...a) => ab.fetchAnthropic(...a));
  const models = require('./aimodels');
  if (!rateOk(userId)) return { available: true, limited: true, message: 'Trop de lectures de reçus pour le moment : saisissez à la main ou réessayez dans une minute.' };
  const run = async () => {
    try {
      const res = await call('lecture-recu', 'https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: AbortSignal.timeout(models.timeoutMs('lecture-recu')),
        headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: models.FAST, max_tokens: P.MAX_TOKENS, temperature: 0, system: P.SYSTEM, messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: f.mimeType, data: f.data.toString('base64') } },
          { type: 'text', text: P.USER },
        ] }] }),
      }, userId);
      if (!res || !res.ok) return { available: true, fields: {} };
      const j = await res.json();
      return { available: true, fields: sanitize((j.content || []).map((b) => (b && b.text) || '').join('')) };
    } catch (e) {
      if (e && e.aiAbsent) return { available: false };
      if (e && e.aiBlocked) return { available: true, blocked: true, message: String(e.message || '').slice(0, 200) };
      return { available: true, fields: {} }; // panne, délai, réponse illisible : saisie manuelle, rien à signaler
    }
  };
  return ab.runAs(userId, run);
}

module.exports = { enabled, availableFor, accepted, accept, revoke, lire, sanitize, rateOk, resetLimits, ACCORD_VERSION, PER_MINUTE, PER_DAY };
