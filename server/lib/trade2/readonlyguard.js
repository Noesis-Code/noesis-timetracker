// Garde-fou LECTURE SEULE du courtier (Trade 2) : toute requête sortante vers Questrade n'autorise que des GET sur une liste blanche de chemins.
// Lève AVANT tout appel réseau, sans jamais citer l'URL complète (le jeton y figure). Copie adaptée de trade-tracker/server/lib/readonlyguard.js.
const OAUTH_HOST = 'login.questrade.com';
const OAUTH_PATH = '/oauth2/token';
const API_ALLOW = [/^v1\/accounts$/, /^v1\/accounts\/[A-Za-z0-9_-]{1,40}\/(positions|activities)$/];

function assertReadOnlyRequest({ url, method = 'GET' } = {}) {
  if (String(method).toUpperCase() !== 'GET') throw new Error('Requête courtier refusée : lecture seule (GET uniquement).');
  let u;
  try { u = new URL(String(url)); } catch (e) { throw new Error('Requête courtier refusée : URL invalide.'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) throw new Error('Requête courtier refusée : https requis.');
  const host = u.hostname.toLowerCase();
  if (host === OAUTH_HOST) {
    if (u.pathname !== OAUTH_PATH || u.searchParams.get('grant_type') !== 'refresh_token') throw new Error('Requête courtier refusée : chemin OAuth non autorisé.');
    return true;
  }
  if (!/^([a-z0-9-]+\.)+questrade\.com$/.test(host)) throw new Error('Requête courtier refusée : hôte non autorisé.');
  const path = u.pathname.replace(/^\//, '');
  if (path.includes('..') || !API_ALLOW.some((re) => re.test(path))) throw new Error('Requête courtier refusée : chemin hors liste blanche.');
  return true;
}
module.exports = { assertReadOnlyRequest };
