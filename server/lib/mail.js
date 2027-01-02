// Envoi de courriel via Resend (API HTTP, https://resend.com) — utilisé par
// server/routes/feedback.js pour la section "Aide et suggestions" du panneau
// Réglages (8 septembre 2026, nouvelle discussion dédiée). Aucune dépendance
// npm ajoutée : un simple appel fetch() (natif depuis Node 18, voir
// package.json "engines" >= 22.13.0) suffit à parler à l'API HTTP de Resend —
// même philosophie que server/lib/r2client.js (https natif plutôt qu'un SDK).
//
// ⚠️ Contrairement à server/lib/push.js (notifications), une panne ici n'est
// PAS avalée silencieusement : l'envoi du courriel EST l'action demandée par
// la personne (un formulaire de contact), donc son échec doit remonter
// jusqu'à l'appelant plutôt que de disparaître — c'est server/routes/feedback.js
// qui décide quoi répondre à l'utilisateur.
//
// Configuration : RESEND_API_KEY (obligatoire, posée sur Railway le
// 8 septembre 2026). RESEND_FROM (optionnel) permet de personnaliser
// l'expéditeur une fois un domaine vérifié sur resend.com/domains ; par
// défaut, le domaine de test onboarding@resend.dev est utilisé — celui-ci ne
// peut envoyer QUE vers l'adresse courriel du compte Resend lui-même tant
// qu'aucun domaine n'est vérifié. Si l'envoi échoue vers
// confidentialite.noesis@gmail.com, c'est la cause la plus probable à
// vérifier en premier (voir le message d'erreur renvoyé par Resend, journalisé
// tel quel par l'appelant).
const RESEND_API_URL = 'https://api.resend.com/emails';
const SEND_TIMEOUT_MS = 15000; // délai maximal d'un envoi ; dépassé = erreur (le statut « échec » s'affiche, réessai possible)

function configured() {
  return !!process.env.RESEND_API_KEY;
}

function fromAddress() {
  return process.env.RESEND_FROM || 'Noèsis <onboarding@resend.dev>';
}

// attachments : [{ fileName, mimeType, dataUrl }] — dataUrl est une data URL
// base64 complète (voir server/lib/attachments.js) ; Resend attend le contenu
// base64 SANS le préfixe "data:...;base64,".
// html et replyTo sont optionnels (renvoi des courriels reçus, voir
// server/routes/resendinbound.js).
// Ajouts de la Comptabilité (2 janv. 2027, tous optionnels) : `from` (expéditeur complet « Nom <adresse> », à défaut RESEND_FROM), `bcc` (une adresse) et, dans
// `attachments`, la forme { fileName, content } où content est déjà du base64 (un PDF généré ; la forme dataUrl reste valide). Une erreur de Resend porte `status` (code HTTP).
async function sendMail({ to, subject, text, html, replyTo, attachments, from, bcc }) {
  // Banc d'essai seulement (NODE_ENV=test) : le courriel est écrit dans un dossier au lieu d'être envoyé.
  if (process.env.NODE_ENV === 'test' && process.env.NOESIS_MAIL_DIR) {
    const fs = require('fs'); const path = require('path');
    // Banc d'essai : un fichier FAIL (code HTTP dedans) dans ce dossier simule un refus de Resend.
    const failFile = path.join(process.env.NOESIS_MAIL_DIR, 'FAIL');
    if (fs.existsSync(failFile)) { const e = new Error('Resend a refusé l\'envoi (HTTP ' + (parseInt(fs.readFileSync(failFile, 'utf8'), 10) || 422) + ') : essai refusé.'); e.status = parseInt(fs.readFileSync(failFile, 'utf8'), 10) || 422; throw e; }
    const rec = { to, subject, text, html };
    if (from) rec.from = from;
    if (bcc) rec.bcc = bcc;
    if (replyTo) rec.replyTo = replyTo;
    if (attachments && attachments.some((a) => a.content)) rec.attachments = attachments.map((a) => ({ fileName: a.fileName, content: a.content }));
    fs.writeFileSync(path.join(process.env.NOESIS_MAIL_DIR, Date.now() + '-' + Math.random().toString(36).slice(2) + '.json'), JSON.stringify(rec));
    return { id: 'test' };
  }
  if (!configured()) {
    throw new Error("Envoi de courriel indisponible : RESEND_API_KEY n'est pas configurée côté serveur.");
  }

  const payload = { from: from || fromAddress(), to: [to], subject, text };
  if (html) payload.html = html;
  if (bcc) payload.bcc = [bcc];
  if (replyTo) payload.reply_to = replyTo;
  if (attachments && attachments.length) {
    payload.attachments = attachments.map((a) => ({
      filename: a.fileName,
      content: a.content || a.dataUrl.slice(a.dataUrl.indexOf(',') + 1),
    }));
  }

  const res = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS), // sans délai, une panne de Resend bloquerait l'appelant (et le garde anti double-clic de la Comptabilité)
  });

  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = body && body.message ? body.message : '';
    } catch (err) {
      // Réponse non-JSON — pas d'information supplémentaire, on continue
      // avec seulement le code HTTP.
    }
    const err = new Error(`Resend a refusé l'envoi (HTTP ${res.status})${detail ? ' : ' + detail : ''}.`);
    err.status = res.status;
    err.detail = detail;
    throw err;
  }

  const out = await res.json();
  // Diagnostic de livraison : jamais l'adresse du destinataire ni le contenu, seulement le domaine d'expéditeur et l'identifiant Resend (retrouvable dans resend.com/emails).
  console.log('[mail] accepté par Resend : expéditeur @' + String(payload.from).split('@').pop().replace(/[>s].*$/, '') + ', id ' + (out && out.id));
  return out;
}

module.exports = { configured, sendMail, fromAddress };
