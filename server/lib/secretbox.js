// Coffre à secrets de la couche « connexions » (23 déc. 2026) : chiffrement au repos des adresses et jetons de tiers.
// AES-256-GCM, vecteur aléatoire par valeur, données associées (AAD) liant la valeur à son propriétaire : une valeur copiée vers
// un autre compte ne se déchiffre pas. Clé maîtresse : CONNEXIONS_SECRET, sinon AI_KEY_SECRET ou DRIVE_TOKEN_KEY (déjà présentes),
// 64 hex ou 32 caractères et plus. Sans clé : repli de développement hors serveur hébergé ou en test ; sur un serveur hébergé, rien n'est
// enregistré (503). Deux sous-clés dérivées : une pour chiffrer, une pour l'index aveugle (retrouver une valeur sans la stocker en clair).
const crypto = require('crypto');

function master() {
  const k = String(process.env.CONNEXIONS_SECRET || process.env.AI_KEY_SECRET || process.env.DRIVE_TOKEN_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(k)) return Buffer.from(k, 'hex');
  if (k.length >= 32) return crypto.createHash('sha256').update(k, 'utf8').digest();
  if (!process.env.RAILWAY_ENVIRONMENT_NAME || process.env.NODE_ENV === 'test') return crypto.createHash('sha256').update('noesis-dev-connexions-only', 'utf8').digest();
  return null;
}
const sub = (label) => { const m = master(); return m ? crypto.createHmac('sha256', m).update('noesis-connexions|' + label).digest() : null; };
const unavailable = () => Object.assign(new Error("Le chiffrement n'est pas configuré sur ce serveur."), { statusCode: 503 });

function available() { return !!master(); }
function seal(plain, aad) {
  const key = sub('enc');
  if (!key) throw unavailable();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(String(aad || ''), 'utf8'));
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return 'v1.' + [iv, c.getAuthTag(), ct].map((b) => b.toString('base64url')).join('.');
}
function open(blob, aad) {
  const key = sub('enc');
  if (!key) throw unavailable();
  const p = String(blob).split('.');
  if (p[0] !== 'v1' || p.length !== 4) throw new Error('valeur illisible');
  const [iv, tag, ct] = p.slice(1).map((s) => Buffer.from(s, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAAD(Buffer.from(String(aad || ''), 'utf8'));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
}
// Empreinte stable (même valeur, même portée = même résultat) qui ne permet pas de retrouver la valeur.
function blindIndex(value, scope) {
  const key = sub('idx');
  if (!key) throw unavailable();
  return crypto.createHmac('sha256', key).update(String(scope || '') + '\n' + String(value)).digest('hex');
}
module.exports = { available, seal, open, blindIndex };
