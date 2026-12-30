// Comptabilité : envoi d'une facture ou d'une relance par courriel (24 déc. 2026, demande de Gaspard). Le FOURNISSEUR n'est pas choisi (coût + Loi 25) :
// tout est construit sauf la connexion réelle ; l'unique fournisseur livré est « simule », qui n'envoie RIEN sur le réseau et le dit honnêtement.
// Aucun import de mail.js / Resend, aucune dépendance. Envoi seulement sur geste explicite (jamais automatique) ; chaque tentative est journalisée SANS le corps ni la signature.
// Tables (ON DELETE CASCADE vers users et activities, Loi 25) : compta_courriel_reglages (par activité), compta_courriel_journal. Export : dataexport.js, clé compta.courrielReglages / courrielJournal.
const db = require('../db');
const c = require('./compta');
const f = require('./compta-factures');

db.exec(`
CREATE TABLE IF NOT EXISTS compta_courriel_reglages (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  fromEmail TEXT NOT NULL DEFAULT '',
  fromName TEXT NOT NULL DEFAULT '',
  replyTo TEXT NOT NULL DEFAULT '',
  signature TEXT NOT NULL DEFAULT '',
  bccSelf INTEGER NOT NULL DEFAULT 0,
  provider TEXT NOT NULL DEFAULT 'simule',
  PRIMARY KEY (userId, activityId)
);
CREATE TABLE IF NOT EXISTS compta_courriel_journal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  docId INTEGER NOT NULL,
  kind TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  messageId TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compta_courriel_journal ON compta_courriel_journal(userId, activityId, docId);
`);

// ----- Fournisseurs : { id, send({ from, replyTo, to, cc, bcc, subject, text, html?, attachment? }) -> { ok, providerId, messageId } } -----
let seq = 0;
const PROVIDERS = {
  simule: {
    id: 'simule',
    simulated: true,
    // Aucun appel réseau : un faux identifiant suffit. Ne JAMAIS y brancher un vrai envoi (le vrai fournisseur sera un autre objet, choisi par Émilien).
    send: async () => ({ ok: true, providerId: 'simule', messageId: 'simule-' + Date.now().toString(36) + '-' + (++seq) }),
  },
};
const isSimulated = (id) => !!(PROVIDERS[id] && PROVIDERS[id].simulated);

// ----- Validation (anti-injection d'en-têtes : aucun caractère de contrôle dans une valeur d'en-tête) -----
const CTL = /[\u0000-\u001f\u007f\u2028\u2029]/, CTL_NL = /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f\u2028\u2029]/; // le texte admet \n et \r
const ADDR = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/; // une seule adresse : ni espace, ni virgule, ni point-virgule, ni chevrons
const addr = (v) => (typeof v === 'string' && v.trim().length <= 120 && ADDR.test(v.trim()) ? v.trim() : null);
const optAddr = (v) => (v === undefined || v === null || v === '' ? '' : addr(v));
const optLine = (v, max) => (v === undefined || v === null || v === '' ? '' : (typeof v === 'string' && v.trim().length <= max && !CTL.test(v) ? v.trim() : null));
const optMulti = (v, max) => (v === undefined || v === null || v === '' ? '' : (typeof v === 'string' && v.trim().length <= max && !CTL_NL.test(v) ? v.trim() : null));

function validateSettings(b) {
  const fromEmail = optAddr(b.fromEmail), replyTo = optAddr(b.replyTo), fromName = optLine(b.fromName, 80), signature = optMulti(b.signature, 1000);
  if (fromEmail === null || replyTo === null) return { error: 'Adresse courriel invalide (une seule adresse, sans espace).' };
  if (fromName === null) return { error: 'Nom affiché invalide (80 caractères au plus, sur une seule ligne).' };
  if (signature === null) return { error: 'Signature invalide (1000 caractères au plus).' };
  if (b.bccSelf !== undefined && typeof b.bccSelf !== 'boolean') return { error: 'Copie cachée invalide.' };
  const provider = b.provider === undefined ? 'simule' : b.provider;
  if (typeof provider !== 'string' || !PROVIDERS[provider]) return { error: 'Fournisseur de courriel inconnu : l’envoi est refusé.' };
  return { value: { fromEmail, fromName, replyTo, signature, bccSelf: b.bccSelf === true, provider } };
}
function validateMessage(b) {
  const to = addr(b.to), subject = typeof b.subject === 'string' ? b.subject.trim() : '', text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!to) return { error: 'Destinataire invalide (une seule adresse courriel valide).' };
  if (!subject || subject.length > 200 || CTL.test(subject)) return { error: 'Objet invalide (1 à 200 caractères, sur une seule ligne).' };
  if (!text || text.length > 5000 || CTL_NL.test(text)) return { error: 'Texte invalide (1 à 5000 caractères).' };
  if (b.kind !== 'facture' && b.kind !== 'relance') return { error: 'Type d’envoi invalide.' };
  return { value: { to, subject, text, kind: b.kind } };
}

// ----- Réglages -----
const view = (r) => ({ fromEmail: r.fromEmail, fromName: r.fromName, replyTo: r.replyTo, signature: r.signature, bccSelf: r.bccSelf === 1, provider: r.provider, simulated: isSimulated(r.provider), providers: Object.keys(PROVIDERS) });
// Adresse d'expéditeur par défaut : le courriel du compte (l'utilisateur envoie sous son propre nom, modifiable dans « Courriel et signature »).
const accountEmail = (userId) => { const u = db.prepare('SELECT email FROM users WHERE id = ?').get(userId); return u && u.email ? String(u.email) : ''; };
function getSettings(userId, aid) {
  const r = db.prepare('SELECT fromEmail, fromName, replyTo, signature, bccSelf, provider FROM compta_courriel_reglages WHERE userId = ? AND activityId = ?').get(userId, aid);
  const v = view(r || { fromEmail: '', fromName: '', replyTo: '', signature: '', bccSelf: 0, provider: 'simule' });
  if (!v.fromEmail) v.fromEmail = accountEmail(userId);
  return v;
}
function setSettings(userId, aid, s) {
  db.prepare(`INSERT INTO compta_courriel_reglages (userId, activityId, fromEmail, fromName, replyTo, signature, bccSelf, provider) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(userId, activityId) DO UPDATE SET fromEmail = excluded.fromEmail, fromName = excluded.fromName, replyTo = excluded.replyTo, signature = excluded.signature, bccSelf = excluded.bccSelf, provider = excluded.provider`)
    .run(userId, aid, s.fromEmail, s.fromName, s.replyTo, s.signature, s.bccSelf ? 1 : 0, s.provider);
  return getSettings(userId, aid);
}

// ----- Modèles de message (vouvoiement, aucune mention légale inventée, signature de l'utilisateur en fin ; aucune pièce jointe dans ce lot) -----
function template(userId, aid, id, kind) {
  const d = f.loadDoc(userId, aid, id, 'inv'), v = f.docView(d), st = getSettings(userId, aid), biz = f.getBiz(userId, aid);
  const cl = db.prepare('SELECT email FROM compta_clients WHERE id = ? AND userId = ? AND activityId = ?').get(d.clientId, userId, aid);
  const sign = st.signature || biz.name || '';
  let subject, text;
  if (kind === 'facture') {
    if (v.status === 'brouillon' || v.status === 'annulee' || v.status === 'creditee') c.fail(409, 'Seule une facture émise et non créditée peut être envoyée.');
    subject = 'Facture ' + v.number + (biz.name ? ' — ' + biz.name : '');
    text = 'Bonjour ' + v.clientName + ',\n\nVoici la facture ' + v.number + ' du ' + f.dateFr(v.date) + ', au montant de ' + f.money(v.total - (v.credited || 0)) + ', payable au plus tard le ' + f.dateFr(v.dueDate) + '.\n\n'
      + 'N’hésitez pas à nous écrire si vous avez la moindre question.\n\nCordialement,' + (sign ? '\n' + sign : '');
  } else {
    text = f.reminder(userId, aid, id, sign).text; // refuse (409) si la facture n'est ni à recevoir ni en retard
    subject = (v.status === 'retard' ? 'Rappel : facture ' : 'Rappel de paiement : facture ') + v.number + (biz.name ? ' — ' + biz.name : '');
  }
  return { to: cl ? cl.email : '', subject, text, provider: st.provider, simulated: st.simulated };
}

// ----- Envoi (geste explicite seulement) + journal -----
async function sendInvoice(userId, aid, id, m) {
  const d = f.loadDoc(userId, aid, id, 'inv'), v = f.docView(d), st = getSettings(userId, aid);
  if (m.kind === 'facture' && (v.status === 'brouillon' || v.status === 'annulee' || v.status === 'creditee')) c.fail(409, 'Seule une facture émise et non créditée peut être envoyée.');
  if (m.kind === 'relance' && v.status !== 'recevoir' && v.status !== 'retard' && v.status !== 'partielle') c.fail(409, 'Cette facture n’est pas à recevoir.');
  if (!PROVIDERS[st.provider]) c.fail(409, 'Fournisseur de courriel inconnu : l’envoi est refusé.');
  if (!st.fromEmail) c.fail(409, 'Renseignez d’abord votre adresse d’expéditeur (Courriel et signature).');
  const p = PROVIDERS[st.provider];
  const from = st.fromName ? st.fromName + ' <' + st.fromEmail + '>' : st.fromEmail;
  let status, messageId = '', error = null;
  try {
    const r = await p.send({ from, replyTo: st.replyTo || undefined, to: m.to, cc: undefined, bcc: st.bccSelf ? st.fromEmail : undefined, subject: m.subject, text: m.text });
    if (r && r.ok) { status = p.simulated ? 'simule' : 'envoye'; messageId = String(r.messageId || '').slice(0, 200); } else { status = 'echec'; error = 'Le fournisseur a refusé l’envoi.'; }
  } catch (e) { status = 'echec'; error = 'Le fournisseur n’a pas répondu : rien n’a été envoyé.'; }
  const at = new Date().toISOString();
  db.prepare('INSERT INTO compta_courriel_journal (userId, activityId, docId, kind, recipient, subject, provider, status, messageId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, aid, id, m.kind, m.to, m.subject, st.provider, status, messageId, at);
  if (error) c.fail(502, error);
  return { ok: true, simulated: !!p.simulated, status, messageId, to: m.to, createdAt: at };
}

const entry = (r) => ({ id: r.id, docId: r.docId, kind: r.kind, to: r.recipient, subject: r.subject, provider: r.provider, status: r.status, messageId: r.messageId, createdAt: r.createdAt });
function journal(userId, aid, docId) {
  const rows = docId ? db.prepare('SELECT * FROM compta_courriel_journal WHERE userId = ? AND activityId = ? AND docId = ? ORDER BY id DESC LIMIT 200').all(userId, aid, docId)
    : db.prepare('SELECT * FROM compta_courriel_journal WHERE userId = ? AND activityId = ? ORDER BY id DESC LIMIT 200').all(userId, aid);
  return rows.map(entry);
}

module.exports = { PROVIDERS, validateSettings, validateMessage, getSettings, setSettings, template, sendInvoice, journal };
