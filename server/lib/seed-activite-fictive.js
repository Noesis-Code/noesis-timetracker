// Activité FICTIVE « Noèsis (données fictives) » du profil « Emilien Staging » (20 déc. 2026) : un historique mensuel (janv.–déc. 2026) pour tester l'ANALYSE du Graphique et bâtir ensuite une PRÉVISION.
// STAGING UNIQUEMENT (shouldSeed : RAILWAY_ENVIRONMENT_NAME défini et différent de « production »), jamais de suppression, idempotent : l'activité, ses séances et chaque variable ne sont créées que si elles n'existent pas encore
// (les valeurs sont ensuite éditables par les moyens normaux de l'app : un redémarrage ne réécrit rien). Appelé au démarrage (server/index.js) et par scripts/apply-activite-fictive-staging.js.
// Variables libres (mes_variables / mes_releves, server/lib/mesures.js) : séries et hypothèses de l'onglet « Simulation boucle » du Sheet « Offre long terme 10 ans » ; « Dans l'app » : temps = séances de Chrono de l'activité ;
// tâches faites et argent de la Comptabilité ne sont pas inventés ici. Formules du modèle : partenaires(m) = partenaires(m-1)×(1-départ) + nouveaux ; clients(m) = min(partenaires×max, clients(m-1)×(1-départ) + partenaires×clients/partenaire).
const db = require('../db');

const ACTIVITE = 'Noèsis (données fictives)';
const PALETTE = ['#A04B52', '#A0674B', '#A0864B', '#83A04B', '#4BA075', '#4B98A0', '#4B75A0', '#594BA0', '#914BA0']; // theme-palette.js (source unique des teintes de pôle)
const DOW = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const HYP = { // hypothèses du modèle (paramètres à calibrer en Prévision)
  nouveauxPartenaires: 4.5, clientsParPartenaire: 4.5, maxClients: 100, prixExpansion: 20, partExpansion: 0.05, partAchat: 0.4, depenseMoyenne: 50, commission: 0.02, departPartenaires: 0.03, departClients: 0.05, marge: 0.7,
};
const bruit = (m, k, a) => 1 + a * Math.sin(m * 2.1 + k * 1.7) * Math.cos(m * 0.9 + k); // bruit déterministe : jamais une courbe parfaite
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;

function series() {
  const out = { partenaires: [], clients: [], abonnes: [], acheteurs: [], revAbo: [], commissions: [], revTotal: [], benefice: [], taux: [] };
  let p = 5, c = 12;
  for (let m = 0; m < 12; m++) {
    const nouveaux = Math.max(3, Math.min(6, Math.round(HYP.nouveauxPartenaires * bruit(m, 1, 0.3))));
    p = p * (1 - HYP.departPartenaires) + nouveaux;
    const cpp = HYP.clientsParPartenaire * bruit(m, 2, 0.12);
    c = Math.min(p * HYP.maxClients, c * (1 - HYP.departClients) + p * cpp);
    const part = HYP.partAchat * bruit(m, 3, 0.08), ab = c * HYP.partExpansion * bruit(m, 4, 0.1), ach = c * part;
    const rAbo = ab * HYP.prixExpansion, co = ach * HYP.depenseMoyenne * bruit(m, 5, 0.1) * HYP.commission, tot = rAbo + co;
    out.partenaires.push(Math.round(p)); out.clients.push(Math.round(c)); out.abonnes.push(Math.round(ab)); out.acheteurs.push(Math.round(ach));
    out.revAbo.push(r2(rAbo)); out.commissions.push(r2(co)); out.revTotal.push(r2(tot)); out.benefice.push(r2(tot * HYP.marge * 12 / 52)); out.taux.push(r1(100 * part));
  }
  return out;
}

function appliquer() {
  const { shouldSeed } = require('./seed-staging');
  if (!shouldSeed()) { console.log('Hors staging : rien à faire.'); return null; }
  const u = db.prepare('SELECT id FROM users WHERE name = ? AND lastName = ?').get('Emilien', 'Staging');
  if (!u) { console.log('Profil Emilien Staging introuvable : rien à faire.'); return null; }
  const now = new Date().toISOString();
  let nouvelle = false;
  let act = db.prepare('SELECT a.id FROM activities a JOIN activity_members m ON m.activityId = a.id WHERE m.userId = ? AND a.name = ? AND a.deletedAt IS NULL').get(u.id, ACTIVITE);
  if (!act) {
    const limite = require('./activitylimit');
    if (limite.atActivityLimit(u.id)) { console.log('Compte déjà à la limite d\'activités : activité fictive non créée.'); return { limite: true }; }
    const used = new Set(db.prepare('SELECT color FROM activity_members WHERE userId = ?').all(u.id).map((r) => String(r.color || '').toUpperCase()));
    const color = PALETTE.find((c) => !used.has(c)) || PALETTE[0];
    const aid = Number(db.prepare('INSERT INTO activities (name, requiresNote, active, ownerId, createdAt) VALUES (?, 0, 1, ?, ?)').run(ACTIVITE, u.id, now).lastInsertRowid);
    db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(aid, u.id, color, now);
    act = { id: aid }; nouvelle = true;
  }
  // Séances de Chrono : « Mon temps » de l'activité, croissant (60 h en janvier, environ 160 h en décembre), séances de 2 h sur des jours ouvrables.
  let seances = 0;
  if (nouvelle) {
    const ins = db.prepare('INSERT INTO time_entries (userId, activityId, note, startTime, endTime, durationSeconds, isoDate, dayOfWeek) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (let m = 0; m < 12; m++) {
      const heures = Math.round(60 + m * 9 * bruit(m, 6, 0.12)), n = Math.round(heures / 2);
      const jours = []; for (let d = 1; d <= 28; d++) { const w = new Date(Date.UTC(2026, m, d)).getUTCDay(); if (w !== 0 && w !== 6) jours.push(d); }
      for (let i = 0; i < n; i++) {
        const d = jours[Math.floor(i * jours.length / n)], iso = '2026-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        const start = new Date(iso + 'T14:' + String((i * 7) % 50).padStart(2, '0') + ':00.000Z'), end = new Date(start.getTime() + 7200000);
        ins.run(u.id, act.id, '', start.toISOString(), end.toISOString(), 7200, iso, DOW[new Date(iso + 'T12:00:00Z').getUTCDay()]); seances += 1;
      }
    }
  }
  // Variables libres et leurs relevés datés (1er de chaque mois) : créées une seule fois chacune.
  const S = series(), cst = (v) => new Array(12).fill(v);
  const VARS = [
    ['Partenaires actifs', 'partenaires', 'Stock', 'Observée', S.partenaires], ['Clients actifs', 'clients', 'Stock', 'Observée', S.clients],
    ['Abonnés Expansion', 'abonnés', 'Stock', 'Observée', S.abonnes], ['Acheteurs de services', 'acheteurs', 'Flux', 'Observée', S.acheteurs],
    ['Revenu des abonnements', '$', 'Flux', 'Calculée', S.revAbo], ['Commissions', '$', 'Flux', 'Calculée', S.commissions],
    ['Revenu total', '$', 'Flux', 'Calculée', S.revTotal], ['Bénéfice par semaine (cible 800 $ en sept. 2027)', '$', 'Flux', 'Calculée', S.benefice],
    ['Part des clients qui achètent un service', '%', 'Taux', 'Observée', S.taux],
    ['Nouveaux partenaires par mois', 'partenaires', 'Flux', 'Hypothèse', cst(HYP.nouveauxPartenaires)],
    ['Nouveaux clients par partenaire et par mois', 'clients', 'Flux', 'Hypothèse', cst(HYP.clientsParPartenaire)],
    ['Maximum de clients par partenaire', 'clients', 'Stock', 'Hypothèse', cst(HYP.maxClients)],
    ['Prix d’Expansion par mois', '$', 'Flux', 'Hypothèse', cst(HYP.prixExpansion)],
    ['Part des clients qui prennent Expansion', '%', 'Taux', 'Hypothèse', cst(HYP.partExpansion * 100)],
    ['Part des clients qui achètent un service (hypothèse)', '%', 'Taux', 'Hypothèse', cst(HYP.partAchat * 100)],
    ['Dépense moyenne par acheteur et par mois', '$', 'Flux', 'Hypothèse', cst(HYP.depenseMoyenne)],
    ['Commission sur les achats', '%', 'Taux', 'Hypothèse', cst(HYP.commission * 100)],
    ['Départ mensuel des partenaires', '%', 'Taux', 'Hypothèse', cst(HYP.departPartenaires * 100)],
    ['Départ mensuel des clients', '%', 'Taux', 'Hypothèse', cst(HYP.departClients * 100)],
    ['Marge sur le revenu', '%', 'Taux', 'Hypothèse', cst(HYP.marge * 100)],
  ];
  const mesures = require('./mesures');
  const have = new Set(db.prepare('SELECT nom FROM mes_variables WHERE userId = ?').all(u.id).map((r) => r.nom));
  let nv = 0;
  VARS.forEach(([nom, unite, nature, origine, vals]) => {
    if (have.has(nom)) return;
    const { id } = mesures.creer(u.id, { nom, unite, nature, origine });
    vals.forEach((v, m) => mesures.releve(u.id, id, { date: '2026-' + String(m + 1).padStart(2, '0') + '-01', valeur: v }));
    nv += 1;
  });
  const msg = 'Activité fictive « ' + ACTIVITE + ' » : ' + (nouvelle ? 'créée, ' + seances + ' séances de Chrono' : 'déjà présente') + ', ' + nv + ' variables libres créées.';
  console.log(msg);
  return { nouvelle, seances, variables: nv };
}
module.exports = { appliquer, series, ACTIVITE };
