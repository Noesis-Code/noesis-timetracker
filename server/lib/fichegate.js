// « Fiche d'employé seulement » (portée '-', portee.sansAcces) : un seul garde-fou, avant tous les routeurs (même principe que modulegate.js).
// Toute route qui vise une activité (chemin /api/activities/:id/..., ou activityId en paramètre ou dans le corps) répond 403 ACCES_FICHE_SEULE
// pour ce compte. Exceptions : le module Management lui-même, la fiche de l'activité (/api/activities/:id exact), quitter / se séparer
// (/members, /separate) et les invitations. Les listes (userActivities…) excluent ces activités à leur propre endroit.
// Express route sur le chemin BRUT et ne décode que les paramètres : on ne normalise donc JAMAIS (pas de réduction de « .. »). Pour un compte limité
// à sa fiche (seul concerné : une ligne de portée '-'), tout segment « . » ou « .. » (même encodé, double-encodé), ou contenant / \ ; une fois décodé,
// est refusé ; sinon l'identifiant est lu segment par segment sur le chemin décodé, des deux façons (Number et parseInt).
const portee = require('./portee');

const LIBRE = [['api', 'management'], ['api', 'invites'], ['api', 'push'], ['api', 'session'], ['api', 'profile'], ['api', 'oauth'], ['api', 'passkeys'], ['api', 'activities', 'reorder']];
const LIBRE_SOUS = ['members', 'separate'];

// Segments décodés (jusqu'à 3 fois), en minuscules ; null = forme suspecte ou indécodable (refus).
function segments(url) {
  const brut = String(url || '').split('?')[0].split('#')[0];
  const out = [];
  for (const raw of brut.split('/')) {
    if (raw === '') continue;
    let v = raw;
    for (let n = 0; n < 3; n++) { const d = decodeURIComponent(v); if (d === v) break; v = d; }
    v = v.toLowerCase();
    if (v === '.' || v === '..' || /[\\/;]/.test(v) || v.trim() === '' || /^[.\s]+$/.test(v)) return null;
    out.push(v);
  }
  return out;
}
function candidats(v, acc) {
  if (v == null) return acc;
  if (Array.isArray(v)) { v.forEach((x) => candidats(x, acc)); return acc; }
  if (typeof v === 'object') { Object.keys(v).forEach((k) => candidats(v[k], acc)); return acc; }
  [Number(v), parseInt(v, 10)].forEach((n) => { if (Number.isInteger(n) && n > 0) acc.push(n); });
  return acc;
}
function activitesVisees(req, segs) {
  const ids = [];
  if (segs[1] === 'activities' && segs.length > 3 && !LIBRE_SOUS.includes(segs[3])) candidats(segs[2], ids);
  candidats(req.query && req.query.activityid, ids); // clés en minuscules aussi
  candidats(req.query && req.query.activityId, ids);
  if (req.body && typeof req.body === 'object') { candidats(req.body.activityId, ids); }
  return ids;
}

function ficheGate(req, res, next) {
  if (!req.userId) return next();
  // Seul un compte avec une ligne de portée '-' peut être « fiche seule » (portee.sansAcces) : les autres ne paient rien.
  if (!require('../db').prepare("SELECT 1 FROM member_scopes WHERE userId = ? AND categoryKey = '-' LIMIT 1").get(req.userId)) return next();
  const refus = () => res.status(403).json({ error: 'Votre accès à cette activité se limite à votre fiche d’employé (Management).', code: 'ACCES_FICHE_SEULE' });
  let segs;
  try { segs = segments(req.originalUrl || req.url); } catch (e) { return res.status(400).json({ error: 'Adresse invalide.' }); }
  if (segs === null) return refus(); // « . », « .. », séparateur encodé : jamais normalisé, refusé
  if (segs[0] !== 'api') return next();
  if (LIBRE.some((pre) => pre.every((x, i) => segs[i] === x)) || (segs[1] === 'activities' && segs.length === 2)) return next();
  if (activitesVisees(req, segs).some((id) => portee.sansAcces(req.userId, id))) return refus();
  next();
}

module.exports = { ficheGate, segments };
