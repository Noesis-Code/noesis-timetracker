// Comptabilité : envoi d'une facture ou d'une relance par courriel (24 déc. 2026, demande de Gaspard). Fournisseur : Resend (décision du 2 janv. 2027), via server/lib/mail.js ;
// le fournisseur « simule » reste le repli (aucun appel réseau, dit honnêtement) et sert aux tests. La facture part TOUJOURS en PDF joint (server/lib/compta-pdf.js).
// Envoi seulement sur geste explicite (jamais automatique) ; chaque tentative est journalisée SANS le corps, la signature ni le PDF.
// RÈGLE DE SÉCURITÉ : le vrai envoi exige RESEND_API_KEY ET RAILWAY_ENVIRONMENT_NAME === 'production'. Ailleurs (staging, local) le destinataire est REMPLACÉ par COMPTA_COURRIEL_TEST_TO
// (objet préfixé « [TEST] ») ; sans cette adresse, rien ne part (simulé : adresse de test absente). Le fournisseur n'envoie que depuis son domaine vérifié : « De » = nom de l'activité +
// adresse de RESEND_FROM (ou l'adresse réglée si elle est du même domaine) ; l'adresse réglée d'un autre domaine devient le « Répondre à ».
// Tables (ON DELETE CASCADE vers users et activities, Loi 25) : compta_courriel_reglages (par activité), compta_courriel_journal. Export : dataexport.js, clé compta.courrielReglages / courrielJournal.
const db = require('../db');
const c = require('./compta');
const f = require('./compta-factures');
const fx = require('./compta-devises');
const mail = require('./mail');
const pdfLib = require('./compta-pdf');

// Limites d'envoi réel par compte (envois acceptés ou échoués), et garde contre le double-clic (même facture, même type, déjà envoyé depuis moins de 30 s).
const LIMITE_PAR_HEURE = 20, LIMITE_PAR_JOUR = 100, DELAI_DOUBLE_CLIC_MS = 30000;
const enCours = new Set(); // envois en vol (userId:docId:type) : deux clics simultanés n'en font qu'un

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
{ // colonnes ajoutées le 2 janv. 2027 : message court du fournisseur en cas d'échec (jamais le contenu) ; destinataire remplacé par l'adresse de test (jamais écrite ici)
  const cols = db.prepare("PRAGMA table_info('compta_courriel_journal')").all().map((x) => x.name);
  if (!cols.includes('detail')) db.exec("ALTER TABLE compta_courriel_journal ADD COLUMN detail TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('replaced')) db.exec('ALTER TABLE compta_courriel_journal ADD COLUMN replaced INTEGER NOT NULL DEFAULT 0');
}

// ----- Fournisseurs : { id, send({ from, replyTo, to, cc, bcc, subject, text, html?, attachment? }) -> { ok, providerId, messageId } } -----
let seq = 0;
const PROVIDERS = {
  simule: {
    id: 'simule',
    simulated: true,
    // Aucun appel réseau : un faux identifiant suffit. Ne JAMAIS y brancher un vrai envoi (le vrai fournisseur sera un autre objet, choisi par Émilien).
    send: async () => ({ ok: true, providerId: 'simule', messageId: 'simule-' + Date.now().toString(36) + '-' + (++seq) }),
  },
  // Resend via mail.js (appelé par l'objet `mail`, jamais détaché : un test peut le remplacer). Clé lue dans RESEND_API_KEY, jamais copiée ici.
  resend: {
    id: 'resend',
    simulated: false,
    send: async ({ from, replyTo, to, bcc, subject, text, attachment }) => {
      const r = await mail.sendMail({ from, to, subject, text, replyTo, bcc, attachments: attachment ? [{ fileName: attachment.fileName, content: attachment.content }] : undefined });
      return { ok: !!(r && r.id), providerId: 'resend', messageId: r && r.id };
    },
  },
};
const SIMULE_NOTE = 'Envoi simulé : aucun courriel n’est parti. Un fournisseur doit être connecté.';
// Mode d'envoi selon l'environnement : 'reel' (production avec clé), 'test' (clé posée mais ailleurs qu'en production : destinataire remplacé), 'simule' (pas de clé, ou pas d'adresse de test).
function envMode() {
  if (!mail.configured()) return { mode: 'simule', note: SIMULE_NOTE };
  if (process.env.RAILWAY_ENVIRONMENT_NAME === 'production') return { mode: 'reel', note: '' };
  const testTo = addr(process.env.COMPTA_COURRIEL_TEST_TO);
  if (!testTo) return { mode: 'simule', note: 'Envoi simulé : adresse de test absente. Aucun courriel n’est parti.' };
  return { mode: 'test', testTo, note: 'Environnement de test : le courriel est envoyé à l’adresse de test, pas au client.' };
}
const effectiveProvider = () => (envMode().mode === 'simule' ? 'simule' : 'resend');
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
// Le fournisseur affiché est celui qui servira réellement (selon l'environnement) ; le champ enregistré n'est qu'indicatif.
const view = (r) => { const e = envMode(), provider = e.mode === 'simule' ? 'simule' : 'resend'; return { fromEmail: r.fromEmail, fromName: r.fromName, replyTo: r.replyTo, signature: r.signature, bccSelf: r.bccSelf === 1, provider, simulated: isSimulated(provider), providers: Object.keys(PROVIDERS), mode: e.mode, note: e.note }; };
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
      + 'La facture est jointe à ce message en format PDF. N’hésitez pas à nous écrire si vous avez la moindre question.\n\nCordialement,' + (sign ? '\n' + sign : '');
  } else {
    text = f.reminder(userId, aid, id, sign).text; // refuse (409) si la facture n'est ni à recevoir ni en retard
    subject = (v.status === 'retard' ? 'Rappel : facture ' : 'Rappel de paiement : facture ') + v.number + (biz.name ? ' — ' + biz.name : '');
  }
  return { to: cl ? cl.email : '', subject, text, provider: st.provider, simulated: st.simulated, mode: st.mode, note: st.note, attachment: pdfName(v) };
}

// ----- PDF de la facture (joint à la facture ET à la relance) -----
const pdfName = (v) => 'Facture-' + String(v.number || 'brouillon').replace(/[^A-Za-z0-9._-]/g, '-') + '.pdf';
function buildPdf(userId, aid, d, v) {
  const biz = f.getBiz(userId, aid), cl = f.loadClient(userId, aid, d.clientId);
  const mny = v.currency ? (x) => fx.fmt(x, v.currency) : f.money, cad = f.money;
  const totals = [{ label: 'Sous-total', amount: mny(v.currency ? v.foreign.subtotal : v.subtotal) }];
  if (v.taxMode === 'tps' || v.taxMode === 'tpstvq') totals.push({ label: 'TPS' + (biz.tpsNo ? ' (n° ' + biz.tpsNo + ')' : ''), amount: mny(v.tps) });
  if (v.taxMode === 'tpstvq') totals.push({ label: 'TVQ' + (biz.tvqNo ? ' (n° ' + biz.tvqNo + ')' : ''), amount: mny(v.tvq) });
  const solde = v.balance !== undefined && !v.currency;
  totals.push({ label: 'Total', amount: mny(v.currency ? v.foreign.total : v.total), bold: !solde && !v.credited });
  if (v.currency) totals.push({ label: 'Équivalent CAD (taux ' + fx.rateText(v.rateMicro) + ')', amount: cad(v.total) });
  if (v.credited) totals.push({ label: 'Notes de crédit', amount: cad(-v.credited), bold: false });
  if (solde) totals.push({ label: 'Solde dû', amount: cad(v.balance), bold: true });
  else if (v.credited && !v.currency) totals.push({ label: 'Montant dû', amount: cad(v.total - v.credited), bold: true });
  return pdfLib.invoicePdf({
    title: 'Facture ' + v.number, stamp: v.status === 'payee' ? 'Payée le ' + (v.paidOn ? f.dateFr(v.paidOn) : '') : '',
    date: f.dateFr(v.date), dueDate: f.dateFr(v.dueDate), labels: { date: 'Date', due: 'Échéance', billedTo: 'Facturé à' },
    biz, client: { name: cl.name, address: cl.address, email: cl.email, taxNo: cl.taxNo },
    lines: v.lines.map((l) => ({ description: l.description, qty: String(l.qty).replace('.', ','), unit: mny(l.unit), total: mny(l.total) })),
    totals, notes: v.notes || '',
  });
}

// ----- Expéditeur : « De » sur le domaine vérifié de Noèsis, « Répondre à » vers l'activité -----
const addrOf = (raw) => { const m = /<([^<>\s]+@[^<>\s]+)>/.exec(String(raw || '')) || /^\s*([^<>\s]+@[^<>\s]+)\s*$/.exec(String(raw || '')); return m ? m[1] : ''; };
const domainOf = (a) => String(a).split('@').pop().toLowerCase();
function senderFor(st, biz) {
  const sys = addrOf(mail.fromAddress());
  const sameDomain = st.fromEmail && domainOf(st.fromEmail) === domainOf(sys);
  const address = sameDomain ? st.fromEmail : sys;
  const name = String(st.fromName || biz.name || '').replace(/[<>"\\]/g, '').trim();
  return { from: name ? '"' + name + '" <' + address + '>' : address, replyTo: st.replyTo || (st.fromEmail && st.fromEmail !== address ? st.fromEmail : undefined) };
}
// Message court du fournisseur pour le journal : une ligne, sans adresse courriel, sans caractère de contrôle, 160 caractères au plus.
const shortDetail = (e) => {
  const raw = e && e.status ? 'HTTP ' + e.status + (e.detail ? ' : ' + e.detail : '') : '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[^\s@<>]+@[^\s@<>]+/g, '[adresse]').slice(0, 160);
};

// ----- Envoi (geste explicite seulement) + journal -----
async function sendInvoice(userId, aid, id, m) {
  const d = f.loadDoc(userId, aid, id, 'inv'), v = f.docView(d), st = getSettings(userId, aid), biz = f.getBiz(userId, aid);
  if (m.kind === 'facture' && (v.status === 'brouillon' || v.status === 'annulee' || v.status === 'creditee')) c.fail(409, 'Seule une facture émise et non créditée peut être envoyée.');
  if (m.kind === 'relance' && v.status !== 'recevoir' && v.status !== 'retard' && v.status !== 'partielle') c.fail(409, 'Cette facture n’est pas à recevoir.');
  if (!st.fromEmail) c.fail(409, 'Renseignez d’abord votre adresse d’expéditeur (Courriel et signature).');
  const env = envMode(), p = PROVIDERS[env.mode === 'simule' ? 'simule' : 'resend'], real = !p.simulated;
  const key = userId + ':' + id + ':' + m.kind;
  if (real) { // limites et double-clic : seulement pour un vrai envoi (le simulé ne coûte rien)
    const since = (ms) => new Date(Date.now() - ms).toISOString();
    const count = (ms) => db.prepare("SELECT COUNT(*) AS n FROM compta_courriel_journal WHERE userId = ? AND status IN ('envoye', 'echec') AND createdAt > ?").get(userId, since(ms)).n;
    if (enCours.has(key) || db.prepare("SELECT 1 FROM compta_courriel_journal WHERE userId = ? AND docId = ? AND kind = ? AND status = 'envoye' AND createdAt > ?").get(userId, id, m.kind, since(DELAI_DOUBLE_CLIC_MS)))
      c.fail(429, 'Ce message vient d’être envoyé : patientez quelques secondes avant de le renvoyer.', 'courriel_double');
    if (count(3600000) >= LIMITE_PAR_HEURE) c.fail(429, 'Limite atteinte : ' + LIMITE_PAR_HEURE + ' courriels par heure. Réessayez plus tard.', 'courriel_limite');
    if (count(86400000) >= LIMITE_PAR_JOUR) c.fail(429, 'Limite atteinte : ' + LIMITE_PAR_JOUR + ' courriels par jour. Réessayez demain.', 'courriel_limite');
    enCours.add(key);
  }
  let status, messageId = '', error = null, detail = '';
  const replaced = env.mode === 'test';
  try {
    const pdf = buildPdf(userId, aid, d, v), att = { fileName: pdfName(v), content: pdf.toString('base64') };
    const snd = senderFor(st, biz);
    const r = await p.send({ from: real ? snd.from : st.fromEmail, replyTo: real ? snd.replyTo : (st.replyTo || undefined), to: replaced ? env.testTo : m.to, cc: undefined, bcc: st.bccSelf && !replaced ? st.fromEmail : undefined,
      subject: (replaced ? '[TEST] ' : '') + m.subject, text: m.text, attachment: att });
    if (r && r.ok) { status = p.simulated ? 'simule' : 'envoye'; messageId = String(r.messageId || '').slice(0, 200); } else { status = 'echec'; error = 'Le fournisseur a refusé l’envoi.'; }
  } catch (e) {
    status = 'echec'; detail = shortDetail(e);
    error = e && e.status ? 'Le fournisseur a refusé l’envoi (' + detail + '). Rien n’est perdu : vous pouvez réessayer.' : 'Le fournisseur n’a pas répondu : rien n’a été envoyé. Vous pouvez réessayer.';
  } finally { enCours.delete(key); }
  if (env.mode === 'simule' && env.note.includes('adresse de test absente')) detail = 'simulé : adresse de test absente';
  const at = new Date().toISOString();
  db.prepare('INSERT INTO compta_courriel_journal (userId, activityId, docId, kind, recipient, subject, provider, status, messageId, createdAt, detail, replaced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, aid, id, m.kind, m.to, m.subject, p.id, status, messageId, at, detail, replaced && status === 'envoye' ? 1 : 0);
  if (error) c.fail(502, error);
  return { ok: true, simulated: !!p.simulated, status, messageId, to: m.to, createdAt: at, mode: env.mode, note: env.note, attachment: pdfName(v) };
}

const entry = (r) => ({ id: r.id, docId: r.docId, kind: r.kind, to: r.recipient, subject: r.subject, provider: r.provider, status: r.status, messageId: r.messageId, createdAt: r.createdAt, detail: r.detail || '', replaced: r.replaced === 1 });
function journal(userId, aid, docId) {
  const rows = docId ? db.prepare('SELECT * FROM compta_courriel_journal WHERE userId = ? AND activityId = ? AND docId = ? ORDER BY id DESC LIMIT 200').all(userId, aid, docId)
    : db.prepare('SELECT * FROM compta_courriel_journal WHERE userId = ? AND activityId = ? ORDER BY id DESC LIMIT 200').all(userId, aid);
  return rows.map(entry);
}

module.exports = { LIMITE_PAR_HEURE, LIMITE_PAR_JOUR, DELAI_DOUBLE_CLIC_MS, PROVIDERS, validateSettings, validateMessage, getSettings, setSettings, template, sendInvoice, journal };
