// Appel INTERNE d'une route Express déjà existante, au nom d'un utilisateur, sans réseau ni duplication de logique.
// Sert au connecteur IA (server/routes/mcp-actions.js) : chrono, feuille de temps, statistiques, stratégie, calendrier
// réutilisent exactement les mêmes validations et règles que l'application. On saute les intergiciels de la route
// (requireAuth : l'authentification est déjà faite par le jeton) et on exécute seulement son gestionnaire final.
const { DEFAULT_TIMEZONE, runWithTimezone } = require('./dates');

// router : le routeur Express ; method : 'get'|'post'|'put' ; path : chemin déclaré (ex. '/activities/:id/strategy').
// o : { params, query, body, timezone } (fuseau IANA, défaut America/Toronto ; rien n'est stocké). Renvoie { status, body } ; ne lève que si la route n'existe pas.
function appeler(router, method, path, userId, o) {
  const opts = o || {};
  const tz = opts.timezone || DEFAULT_TIMEZONE;
  const layer = router.stack.find((l) => l.route && l.route.path === path && l.route.methods[method]);
  if (!layer) throw new Error('Route interne introuvable : ' + method + ' ' + path);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const req = {
    userId, params: opts.params || {}, query: opts.query || {}, body: opts.body || {}, timezone: tz,
    protocol: 'https', headers: {}, get() { return undefined; },
  };
  const res = {
    statusCode: 200, body: undefined,
    status(n) { this.statusCode = n; return this; },
    json(b) { this.body = b; return this; },
    set() { return this; }, append() { return this; }, end() { return this; },
  };
  runWithTimezone(tz, () => handler(req, res, () => {}));
  return { status: res.statusCode, body: res.body };
}

module.exports = { appeler };
