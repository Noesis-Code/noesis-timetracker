// Client Stripe minimal — appels REST bruts (fetch natif) plutôt que le SDK
// `stripe` npm, même philosophie que server/lib/mail.js (Resend) et
// server/lib/s3sig.js (signature AWS à la main) : pas de dépendance
// supplémentaire pour un besoin de quelques appels HTTP bien documentés.
//
// Deux responsabilités :
// - créer une Checkout Session (parcours d'achat, formulaire -> paiement) ;
// - vérifier la signature d'un événement webhook Stripe (server/routes/
//   stripewebhook.js), pour être certain qu'un événement "paiement confirmé"
//   vient bien de Stripe et pas d'un tiers qui poste sur l'URL du webhook.
//
// Configuration : STRIPE_SECRET_KEY (création de session) et
// STRIPE_WEBHOOK_SECRET (vérification de signature), toutes deux dans .env.
const crypto = require('crypto');

const offerprice = require('./offerprice');

const API_BASE = 'https://api.stripe.com/v1';

// Staging = clés de test uniquement : une clé live (sk_live / rk_live) y est traitée comme absente.
function liveKeyOnStaging() {
  return process.env.RAILWAY_ENVIRONMENT_NAME === 'staging' && /^(sk|rk)_live/.test(String(process.env.STRIPE_SECRET_KEY || ''));
}

function secretKeyConfigured() {
  return !!process.env.STRIPE_SECRET_KEY && !liveKeyOnStaging();
}

// Achat ouvert ? Clé utilisable ET (staging OU OFFER_CHECKOUT_OPEN=1). Source unique pour le serveur et /offer/available.
function checkoutOpen() {
  return secretKeyConfigured() && !!process.env.STRIPE_OFFER1_PRICE_ID
    && (process.env.RAILWAY_ENVIRONMENT_NAME === 'staging' || process.env.OFFER_CHECKOUT_OPEN === '1');
}

function webhookSecretConfigured() {
  return !!process.env.STRIPE_WEBHOOK_SECRET;
}

// L'API Stripe attend un corps `application/x-www-form-urlencoded`, avec des
// clés imbriquées à la Rails (line_items[0][price], metadata[foo]) — jamais
// du JSON en entrée, même si elle en renvoie en sortie. `flatten` construit
// ces clés à partir d'un objet JS ordinaire, récursivement, pour ne pas avoir
// à les écrire à la main à chaque appel.
function flatten(params, prefix, out) {
  Object.keys(params).forEach((key) => {
    const value = params[key];
    if (value === undefined || value === null) return;
    const paramKey = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (item && typeof item === 'object') {
          flatten(item, `${paramKey}[${index}]`, out);
        } else {
          out.append(`${paramKey}[${index}]`, String(item));
        }
      });
    } else if (typeof value === 'object') {
      flatten(value, paramKey, out);
    } else {
      out.append(paramKey, String(value));
    }
  });
  return out;
}

async function stripeRequest(method, path, params, { idempotencyKey } = {}) {
  if (!secretKeyConfigured()) {
    throw new Error("Stripe indisponible : STRIPE_SECRET_KEY n'est pas configurée côté serveur.");
  }

  const body = params ? flatten(params, '', new URLSearchParams()) : undefined;
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      // Basic Auth avec la clé secrète en identifiant et un mot de passe vide
      // — c'est le schéma d'authentification documenté par Stripe pour son
      // API REST directe (pas de "Bearer" pour les clés secrètes classiques).
      Authorization: 'Basic ' + Buffer.from(`${process.env.STRIPE_SECRET_KEY}:`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
      // Même clé = même résultat côté Stripe (24 h) : une requête rejouée ne crée jamais une seconde ressource.
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body,
  });

  const json = await res.json();
  if (!res.ok) {
    const detail = json && json.error && json.error.message ? json.error.message : '';
    throw new Error(`Stripe a refusé la requête (HTTP ${res.status})${detail ? ' : ' + detail : ''}.`);
  }
  return json;
}

// metadata : objet de chaînes courtes UNIQUEMENT (Stripe plafonne à 50 clés
// et 500 caractères par valeur) — depuis le passage à l'abonnement (9
// septembre 2026), il ne porte plus qu'un activityId, un entier qui tient
// largement dans cette limite, donc plus besoin d'indirection par table.
//
// `mode: 'subscription'` (abonnement récurrent, Offre 1) : `customer`, s'il
// est fourni (voir users.stripeCustomerId), réutilise le client Stripe déjà
// créé pour cette personne plutôt que d'en recréer un à chaque activité
// abonnée — sinon Stripe en crée un nouveau à partir de `customerEmail`.
// Clé d'idempotence : déterminée par le contenu EXACT de la requête (même achat = même clé, donc même session
// rendue par Stripe pendant 24 h ; achat différent = clé différente, donc jamais d'erreur « clé réutilisée
// avec d'autres paramètres »). `scope` ajoute l'identité de l'acheteur (compte + activité).
function checkoutIdempotencyKey(scope, params, nonce) {
  const canonical = flatten(params, '', new URLSearchParams());
  canonical.sort();
  return 'cs_' + crypto.createHash('sha256').update(`${scope}|${canonical.toString()}|${nonce || ''}`).digest('hex').slice(0, 48);
}

async function createCheckoutSession({ mode, priceId, successUrl, cancelUrl, customerId, customerEmail, metadata, idempotencyScope }) {
  if (mode !== 'subscription' && mode !== 'payment') throw new Error("mode invalide : 'subscription' ou 'payment' attendu.");
  if (!priceId) throw new Error('priceId requis.');
  if (!successUrl || !cancelUrl) throw new Error('successUrl et cancelUrl requis.');

  const params = buildCheckoutParams({ mode, priceId, successUrl, cancelUrl, customerId, customerEmail, metadata });
  let session;
  try {
    const create = (nonce) => stripeRequest('POST', '/checkout/sessions', params,
      idempotencyScope ? { idempotencyKey: checkoutIdempotencyKey(idempotencyScope, params, nonce) } : {});
    session = await create('');
    // Session déjà terminée ou expirée (même achat refait dans les 24 h, ex. réabonnement) : Stripe la rend
    // sans `url` ; on repart d'une clé neuve plutôt que d'envoyer le client vers une page morte.
    if (!session.url && idempotencyScope) session = await create(crypto.randomBytes(8).toString('hex'));
  } catch (e) {
    // Stripe Tax non configuré dans le compte : message clair, sans détail Stripe.
    if (params.automatic_tax) {
      console.error('[stripe] Checkout refusé avec Stripe Tax activé :', String(e.message).slice(0, 200));
      throw new Error('Calcul des taxes indisponible pour le moment. Réessayez plus tard.');
    }
    throw e;
  }
  // Garde-fou de devise : un Price qui ne serait pas en CAD ne doit jamais atteindre le client.
  if (session.currency && String(session.currency).toLowerCase() !== offerprice.CURRENCY) {
    console.error('[stripe] devise inattendue sur la session Checkout (prix non CAD ?) :', String(session.currency).slice(0, 8));
    throw new Error('Devise de la session Checkout inattendue.');
  }
  return session;
}

// Corps de la requête Checkout (pur, testable sans réseau). Taxes TPS/TVQ
// automatiques UNIQUEMENT si STRIPE_TAX_ENABLED=1 ; sinon comportement inchangé.
function buildCheckoutParams({ mode, priceId, successUrl, cancelUrl, customerId, customerEmail, metadata }) {
  const params = {
    mode,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    customer: customerId || undefined,
    // Stripe refuse customer_email si customer est déjà fourni (l'email du
    // client existant fait foi) — jamais les deux en même temps.
    customer_email: customerId ? undefined : (customerEmail || undefined),
    metadata: metadata || {},
  };
  if (process.env.STRIPE_TAX_ENABLED === '1') {
    params.automatic_tax = { enabled: true };
    if (customerId) params.customer_update = { address: 'auto' };
    else params.billing_address_collection = 'auto';
  }
  return params;
}

// Portail client Stripe (gérer le moyen de paiement, résilier) : session
// éphémère pour un client Stripe déjà créé par un achat. Aucune interface
// ajoutée ici ; le portail doit être configuré dans le tableau de bord Stripe.
async function createPortalSession({ customerId, returnUrl }) {
  if (!customerId) throw new Error('customerId requis.');
  if (!returnUrl) throw new Error('returnUrl requis.');
  return stripeRequest('POST', '/billing_portal/sessions', { customer: customerId, return_url: returnUrl });
}

// Nécessaire pour connaître le statut/les dates de période d'un abonnement
// tout juste créé : checkout.session.completed porte l'id de l'abonnement
// mais pas son statut ni ses dates de période — Stripe recommande de les
// relire via cet appel plutôt que de les déduire côté client. Voir
// server/routes/stripewebhook.js.
async function retrieveSubscription(subscriptionId) {
  if (!subscriptionId) throw new Error('subscriptionId requis.');
  return stripeRequest('GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`);
}

// Lecture seule d'une charge : un litige (charge.dispute.created) ne porte pas `customer`,
// la charge, elle, le porte. Voir server/routes/stripewebhook.js::handleChargeIssue.
async function retrieveCharge(chargeId) {
  if (!chargeId) throw new Error('chargeId requis.');
  return stripeRequest('GET', `/charges/${encodeURIComponent(chargeId)}`);
}

// ===================== VÉRIFICATION DE SIGNATURE WEBHOOK =====================
// Algorithme documenté par Stripe (https://stripe.com/docs/webhooks#verify-manually) :
// l'en-tête `Stripe-Signature` porte "t=<timestamp>,v1=<signature>[,v0=...]" ;
// la signature attendue est HMAC-SHA256(secret, "<t>.<rawBody>"), comparée en
// temps constant. `rawBody` DOIT être les octets bruts de la requête, jamais
// un JSON déjà re-sérialisé (JSON.stringify(JSON.parse(x)) ne redonne pas
// forcément la même chaîne octet pour octet) — voir server/routes/
// stripewebhook.js, qui monte express.raw() spécifiquement pour cette route,
// AVANT express.json() dans server/index.js.
const TOLERANCE_SECONDS = 5 * 60;

function verifySignature(rawBody, signatureHeader) {
  if (!webhookSecretConfigured()) {
    throw new Error("Webhook Stripe indisponible : STRIPE_WEBHOOK_SECRET n'est pas configurée côté serveur.");
  }
  if (!signatureHeader) throw new Error('En-tête Stripe-Signature absent.');

  const parts = {};
  signatureHeader.split(',').forEach((chunk) => {
    const [key, value] = chunk.split('=');
    if (key && value) parts[key.trim()] = value.trim();
  });
  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature) throw new Error('En-tête Stripe-Signature mal formé.');

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > TOLERANCE_SECONDS) {
    throw new Error('Horodatage de la signature hors tolérance (rejeu possible).');
  }

  const expected = crypto
    .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');

  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error('Signature Stripe invalide.');
  }
}

// rawBody : Buffer ou chaîne, les octets bruts reçus (voir express.raw() dans
// server/routes/stripewebhook.js). Lève si la signature ne correspond pas —
// c'est à l'appelant de répondre 400 dans ce cas, jamais de traiter l'événement.
function constructEvent(rawBody, signatureHeader) {
  verifySignature(rawBody, signatureHeader);
  return JSON.parse(rawBody.toString('utf8'));
}

module.exports = {
  secretKeyConfigured,
  checkoutOpen,
  createCheckoutSession,
  checkoutIdempotencyKey,
  createPortalSession,
  buildCheckoutParams,
  retrieveSubscription,
  retrieveCharge,
  constructEvent,
};
