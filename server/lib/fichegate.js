// « Fiche d'employé seulement » (portée '-', portee.sansAcces) : un seul garde-fou, avant tous les routeurs (même principe que modulegate.js).
// Toute route qui vise une activité (chemin /api/activities/:id/..., ou activityId en paramètre ou dans le corps) répond 403 ACCES_FICHE_SEULE
// pour ce compte. Exceptions : le module Management lui-même, la fiche de l'activité (/api/activities/:id exact), quitter / se séparer
// (/members, /separate) et les invitations. Les listes (userActivities…) excluent ces activités à leur propre endroit.
// Le chemin est normalisé comme Express le lit (décodé, sans casse, sans « // », « ./ », « ../ » ni « ;paramètre »), et l'identifiant est lu
// des deux façons possibles (Number et parseInt) : aucune forme forgée (%35, /API/, //api, 5.0, tableau) ne contourne le refus.
const portee = require('./portee');

const LIBRE = /^\/api\/(management|invites|activities$|activities\/reorder$|push|session|profile|oauth|passkeys)(\/|$)/;
const LIBRE_SOUS = /^\/(members|separate)(\/|$)/;

function normaliser(url) {
  let p = String(url || '').split('?')[0].split('#')[0];
  p = decodeURIComponent(p).toLowerCase(); // peut lever : traité par l'appelant
  const out = [];
  p.split('/').forEach((seg) => {
    seg = seg.split(';')[0];
    if (seg === '' || seg === '.') return;
    if (seg === '..') { out.pop(); return; }
    out.push(seg);
  });
  return '/' + out.join('/');
}
function candidats(v, acc) {
  if (v == null) return acc;
  if (Array.isArray(v)) { v.forEach((x) => candidats(x, acc)); return acc; }
  if (typeof v === 'object') { Object.keys(v).forEach((k) => candidats(v[k], acc)); return acc; }
  [Number(v), parseInt(v, 10)].forEach((n) => { if (Number.isInteger(n) && n > 0) acc.push(n); });
  return acc;
}
function activitesVisees(req, chemin) {
  const ids = [];
  const m = /^\/api\/activities\/([^/]+)(\/.*)?$/.exec(chemin);
  if (m && m[2] && !LIBRE_SOUS.test(m[2])) candidats(m[1], ids);
  candidats(req.query && req.query.activityid, ids); // clés en minuscules aussi
  candidats(req.query && req.query.activityId, ids);
  if (req.body && typeof req.body === 'object') { candidats(req.body.activityId, ids); }
  return ids;
}

function ficheGate(req, res, next) {
  if (!req.userId) return next();
  let chemin;
  try { chemin = normaliser(req.originalUrl || req.url); } catch (e) { return res.status(400).json({ error: 'Adresse invalide.' }); }
  if (!chemin.startsWith('/api/') || LIBRE.test(chemin)) return next();
  if (activitesVisees(req, chemin).some((id) => portee.sansAcces(req.userId, id))) {
    return res.status(403).json({ error: 'Votre accès à cette activité se limite à votre fiche d’employé (Management).', code: 'ACCES_FICHE_SEULE' });
  }
  next();
}

module.exports = { ficheGate, normaliser };
