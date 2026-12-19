// Discussion avec Noèsis (19 déc. 2026, Émilien) : UNE discussion par volet et par compte, la MÊME Noèsis partout.
// Temps et Capital partagent la leur. Réponse par l'IA existante (aibudget.fetchAnthropic : clé personnelle, crédit gratuit ou IA intégrée payée,
// plafonds inchangés). Noèsis informe et propose ; ce fichier n'écrit rien dans les autres modules (les actions viennent au lot 2, en proposition validée).
const db = require('../db');
const aibudget = require('./aibudget');
const aimodels = require('./aimodels');

db.exec(`CREATE TABLE IF NOT EXISTS noesis_discussion (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  volet TEXT NOT NULL,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  files TEXT,
  proposals TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_noesis_discussion ON noesis_discussion(userId, volet, id);`);

const VOLETS = { 'temps-capital': 'Temps et Capital', graphique: 'Graphique', objectifs: 'Objectifs', taches: 'Tâches', client: 'Client', team: 'Team' };
const MAX_TEXT = 2000, MAX_FILES = 3, MAX_FILE_B64 = 5 * 1024 * 1024, HISTORY = 20;
const MIMES = /^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/;
const bad = (m, s) => Object.assign(new Error(m), { status: s || 400 });

function checkVolet(v) { if (!Object.prototype.hasOwnProperty.call(VOLETS, v)) throw bad('Volet inconnu.'); return v; }

function list(userId, volet) {
  checkVolet(volet);
  return db.prepare('SELECT id, role, text, files, proposals, createdAt FROM noesis_discussion WHERE userId = ? AND volet = ? ORDER BY id DESC LIMIT 100').all(userId, volet).reverse()
    .map((r) => ({ id: r.id, role: r.role, text: r.text, files: r.files ? JSON.parse(r.files) : [], proposals: r.proposals ? JSON.parse(r.proposals) : null, createdAt: r.createdAt }));
}

function cleanFiles(raw) {
  const a = Array.isArray(raw) ? raw : [];
  if (a.length > MAX_FILES) throw bad('Trois pièces jointes au plus.');
  return a.map((f) => {
    const name = String((f && f.name) || 'pièce').slice(0, 120), mime = String((f && f.mime) || ''), data = String((f && f.data) || '');
    if (!MIMES.test(mime)) throw bad('Pièce jointe : image ou PDF seulement.');
    if (!data || data.length > MAX_FILE_B64 || !/^[A-Za-z0-9+/=]+$/.test(data)) throw bad('Pièce jointe illisible ou trop lourde.');
    return { name, mime, data };
  });
}

function activitiesOf(userId) {
  return db.prepare('SELECT a.id, a.name FROM activities a JOIN activity_members m ON m.activityId = a.id WHERE m.userId = ? ORDER BY a.name LIMIT 40').all(userId);
}

function systemPrompt(userId, volet) {
  const acts = activitiesOf(userId).map((a) => a.name).join(', ') || 'aucune';
  return [
    'Vous êtes Noèsis, l\'assistante intégrée de l\'application de suivi du temps et des objectifs Noèsis. Une seule Noèsis : vous connaissez tous les volets (Temps, Capital, Graphique, Objectifs, Tâches, Client, Team), quel que soit celui où se trouve l\'utilisateur.',
    'Volet actuel de la discussion : ' + VOLETS[volet] + '. Date du jour : ' + new Date().toISOString().slice(0, 10) + '. Activités de l\'utilisateur : ' + acts + '.',
    'Règles : vouvoyez toujours ; répondez en français, en 1 à 4 phrases courtes ; ne dites jamais « IA » ni « écrivez », parlez de « Noèsis ». Vous INFORMEZ et PROPOSEZ, vous n\'avez rien modifié et ne dites jamais que c\'est fait : toute écriture (temps, dépense, tâche, modèle) sera proposée à l\'utilisateur puis validée par lui. N\'inventez ni chiffre ni donnée.',
    'Si une pièce jointe est un reçu ou une facture, résumez ce que vous y lisez (commerçant, date, montant) et dites que vous pouvez le proposer en dépense.',
  ].join('\n');
}

function blocks(text, files) {
  const c = [];
  files.forEach((f) => c.push(f.mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: f.mime, data: f.data } }
    : { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.data } }));
  c.push({ type: 'text', text: text || '(pièce jointe)' });
  return c;
}

async function callModel(userId, system, messages) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), aimodels.timeoutMs('discussion'));
  try {
    const res = await aibudget.fetchAnthropic('discussion', 'https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: controller.signal,
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: aimodels.strongModel(), max_tokens: 700, temperature: 0.3, system, messages }),
    }, userId);
    if (!res.ok) throw new Error('Anthropic HTTP ' + res.status);
    const body = await res.json();
    const b = Array.isArray(body.content) ? body.content.find((x) => x.type === 'text') : null;
    return b ? String(b.text || '').trim() : '';
  } finally { clearTimeout(timer); }
}

// Envoie un message ; renvoie { messages: [message de l'utilisateur, réponse de Noèsis] } ou { messages: [..], notice } si l'IA est indisponible.
async function send(userId, volet, rawText, rawFiles) {
  checkVolet(volet);
  const text = String(rawText || '').trim().slice(0, MAX_TEXT), files = cleanFiles(rawFiles);
  if (!text && !files.length) throw bad('Message vide.');
  const now = new Date().toISOString();
  const prior = db.prepare('SELECT role, text FROM noesis_discussion WHERE userId = ? AND volet = ? ORDER BY id DESC LIMIT ?').all(userId, volet, HISTORY).reverse();
  const meta = files.map((f) => ({ name: f.name, mime: f.mime }));
  const uid = db.prepare('INSERT INTO noesis_discussion (userId, volet, role, text, files, createdAt) VALUES (?,?,?,?,?,?)').run(userId, volet, 'user', text, meta.length ? JSON.stringify(meta) : null, now).lastInsertRowid;
  const mine = { id: Number(uid), role: 'user', text, files: meta, proposals: null, createdAt: now };
  const msgs = prior.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text }));
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  const merged = []; msgs.forEach((m) => { const l = merged[merged.length - 1]; if (l && l.role === m.role) l.content += '\n' + m.content; else merged.push(m); });
  if (merged.length && merged[merged.length - 1].role === 'user') merged.pop(); // alternance stricte : on repart d'un dernier message de Noèsis
  merged.push({ role: 'user', content: blocks(text, files) });
  try {
    const reply = await callModel(userId, systemPrompt(userId, volet), merged);
    if (!reply) return { messages: [mine], notice: 'Noèsis n’a pas pu répondre. Réessayez dans un instant.' };
    const rt = new Date().toISOString();
    const rid = db.prepare('INSERT INTO noesis_discussion (userId, volet, role, text, createdAt) VALUES (?,?,?,?,?)').run(userId, volet, 'assistant', reply, rt).lastInsertRowid;
    return { messages: [mine, { id: Number(rid), role: 'assistant', text: reply, files: [], proposals: null, createdAt: rt }] };
  } catch (err) {
    if (err && err.aiBlocked) return { messages: [mine], notice: err.message, blocked: true };
    if (err && err.aiUnsupported) return { messages: [mine], notice: 'Cette pièce jointe n’est pas prise en charge avec votre fournisseur.' };
    console.error('[discussion-noesis]', err && err.message);
    return { messages: [mine], notice: 'Noèsis n’est pas joignable pour l’instant. Réessayez dans un instant.' };
  }
}

module.exports = { list, send, VOLETS, checkVolet, activitiesOf };
