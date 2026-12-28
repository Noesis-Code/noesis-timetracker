// MODÈLES du graphique (22 déc. 2026, « Simulation boucle ») : un modèle = un nom + des variables sur mesure { nom, formule } calculées mois par mois (public/js/boucle.js, même fichier que le navigateur).
// Aucune date, aucune valeur par défaut : un modèle n'existe que si la personne l'a créé. Données privées (effacées avec le compte, exportées avec ses données).
// Forme : { variables: [{ nom, formule }], scenarios?: [{ nom, valeurs: { variable: nombre } }] (3 au plus), trace?: 'nom de la variable tracée', mois?: 18 (jusqu'à 360), seuil?: nombre (« vous atteignez … en … ») }.
// Anciens modèles (18 déc.) { lignes: [{ nom, points: [{ d, v }] }] } : jamais perdus — la ligne `lignes` reste telle quelle en base et la lecture en tire des variables (valeur du dernier point).
const crypto = require('crypto');
const db = require('../db');
const boucle = require('../../public/js/boucle');
const Relation = require('../../public/js/relation'); // le MÊME analyseur que l'écran

db.exec(`CREATE TABLE IF NOT EXISTS graph_modeles (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  nom TEXT NOT NULL,
  donnees TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_graph_modeles_user ON graph_modeles (userId)');

const MAX_MODELES = 50, MAX_LIGNES = 30, MAX_POINTS = 400;
const bad = (msg) => Object.assign(new Error(msg), { statusCode: 400 });

function variablesDe(donnees) {
  if (Array.isArray(donnees.variables)) return donnees.variables;
  return (Array.isArray(donnees.lignes) ? donnees.lignes : []).map((l) => { // ancien modèle : une ligne = une variable à valeur fixe (son dernier point)
    const pts = (l.points || []).slice().sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0));
    return { nom: l.nom, formule: pts.length ? String(pts[pts.length - 1].v) : '0' };
  });
}
function nettoyerLignes(src) { // format d'avant (encore accepté d'un ancien écran en cache)
  if (src.length > MAX_LIGNES) throw bad('Trop de lignes.');
  return src.map((l) => {
    const n = String((l && l.nom) || '').trim().slice(0, 60);
    if (!n) throw bad('Chaque ligne a un nom.');
    const pts = Array.isArray(l.points) ? l.points : [];
    if (pts.length > MAX_POINTS) throw bad('Trop de points.');
    const points = pts.map((p) => {
      const v = Number(p && p.v);
      if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(String(p.d)) || !Number.isFinite(v)) throw bad('Point invalide.');
      return { d: String(p.d), v };
    }).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    return { nom: n, points };
  });
}
// Unité du modèle : liste fermée (Temps : heures, minutes, jours ; Argent : $ ; Nombre : %, tâches, clients, personnes). Les anciennes unités abrégées (h, min, j) sont lues comme les nouvelles ; l'ancienne unité X est abandonnée.
const TY = { heure: ['heures', 'minutes', 'jours'], devise: ['$'], nombre: ['%', 'tâches', 'pers.'] }, ANC = { h: 'heures', min: 'minutes', j: 'jours', clients: 'pers.', personnes: 'pers.', 'pers': 'pers.' }; // « pers. » = des individus (le sens vient du domaine) : anciens « clients » et « personnes » relus comme « pers. », valeurs inchangées
function uniteOk(z) { if (!z || typeof z !== 'object' || !TY[z.t]) return null; const n = ANC[z.u] || z.u; return TY[z.t].includes(n) ? { t: z.t, u: n } : null; }
// Réglages du graphique enregistrés avec le modèle (un modèle = des paramétrages retrouvés facilement) : FRÉQUENCE (J, S, P, A), INTERVALLE (pas de la fréquence, mêmes lettres que le volet de fréquence) et AFFICHAGE (B barres, L lignes).
const FREQ = { J: ['H', 'M', 'Q'], S: ['D', 'M', 'H'], P: ['S', 'D', 'M'], A: ['P', 'S', 'D'] };
function nettoyer(body, ancien) {
  const nom = String((body && body.nom) || '').trim().slice(0, 60);
  if (!nom) throw bad('Donnez un nom au modèle.');
  const d = (body && body.donnees) || {};
  if (!Array.isArray(d.variables)) { const o = { lignes: nettoyerLignes(Array.isArray(d.lignes) ? d.lignes : []) }; return { nom, donnees: o }; }
  if (d.variables.length > boucle.MAX_VARIABLES) throw bad('Trop de variables.');
  const variables = [];
  d.variables.forEach((v) => {
    const n = String((v && v.nom) || '').trim().slice(0, 60), f = String((v && v.formule) == null ? '' : v.formule).trim().slice(0, 300);
    if (!n && !f) return; // ligne laissée vide
    if (!n) throw bad('Chaque variable a un nom.');
    const flux = v && typeof v.flux === 'boolean' ? v.flux : null;
    const o = v && v.enr === true ? { nom: n, formule: f, enr: true } : { nom: n, formule: f }; // enr : ancienne variable « point de départ »
    const un0 = String((v && v.unite) || '').trim().slice(0, 12), un = ANC[un0] || un0; if (un) o.unite = un; // unité de mesure choisie (h, $, tâches…), simple libellé
    const sr = v && v.src; // variable venue d'un volet (Temps, Capital) : on ne garde que le domaine, la variable, l'activité, le pôle et le secteur choisis
    if (v && typeof v.cat === 'string' && /^(cat|app):[a-z0-9:]{1,30}$/.test(v.cat)) o.cat = v.cat; // la variable vient du catalogue
    if (sr && typeof sr === 'object' && ['temps', 'capital'].includes(sr.d) && /^[a-z]{2,20}$/.test(String(sr.k || ''))) {
      o.src = { d: sr.d, k: String(sr.k) }; if (Number.isInteger(sr.act)) o.src.act = sr.act; if (sr.pole) o.src.pole = String(sr.pole).slice(0, 60); if (sr.sec) o.src.sec = String(sr.sec).slice(0, 60);
    }
    if (flux !== null) o.flux = flux; // flux (par pas de la fréquence de base) ou stock (ne se convertit pas)
    variables.push(o);
  });
  const err = boucle.verifier(variables.map((v) => (v.formule ? v : Object.assign({}, v, { formule: '0' }))), { mois: Math.round(Number(d.mois)) || undefined }); if (err) throw bad(err);
  const donnees = { variables };
  const tr = String(d.trace || '').trim(); if (tr && variables.some((v) => boucle.norm(v.nom) === boucle.norm(tr))) donnees.trace = tr;
  const mois = Math.round(Number(d.mois)); if (mois >= 1 && mois <= 360 && mois !== boucle.MOIS) donnees.mois = mois;
  if (d.seuil !== '' && d.seuil != null && Number.isFinite(Number(d.seuil))) donnees.seuil = Number(d.seuil);
  if (Array.isArray(d.scenarios)) { // jusqu'à 3 scénarios (Prudent / Réaliste / Ambitieux…) : chacun impose ses nombres aux variables numériques
    const sc = []; d.scenarios.slice(0, 3).forEach((s) => { const n = String((s && s.nom) || '').trim().slice(0, 30); if (!n) return; const val = {}; Object.keys((s && s.valeurs) || {}).forEach((k) => { const x = Number(s.valeurs[k]); if (s.valeurs[k] !== '' && s.valeurs[k] != null && Number.isFinite(x) && variables.some((v) => boucle.norm(v.nom) === boucle.norm(k.replace(/#\d+$/, '')))) val[k] = x; }); const dts = {}; Object.keys((s && s.dates) || {}).forEach((k) => { if (/^\d{4}-\d{2}-\d{2}$/.test(String(s.dates[k])) && variables.some((v) => boucle.norm(v.nom) === boucle.norm(k.replace(/#\d+$/, '')))) dts[k] = s.dates[k]; }); const o = { nom: n, valeurs: val }; if (Object.keys(dts).length) o.dates = dts; sc.push(o); });
    if (sc.length) donnees.scenarios = sc;
  }
  const nv = (x) => boucle.norm(String(x || '').replace(/#\d+$/, '')), pris = (nom) => variables.find((v) => nv(v.nom) === nv(nom));
  const b = d.but !== undefined ? d.but : ancien && ancien.but; // le but n'est plus proposé ni affiché : un but déjà enregistré est conservé tel quel (jamais effacé) ; UN seul but par modèle : une cible, SA PROPRE unité (liste d'unités ou « Date »), une date ; l'unité de l'ordonnée n'est pas imposée (anciens buts : celle de l'ordonnée) ; ancien format : volet et variable gardés
  if (b && typeof b === 'object') {
    const toutes = [].concat(...Object.values(TY)), un = b.unite === 'Date' ? 'Date' : (toutes.includes(ANC[b.unite] || b.unite) ? (ANC[b.unite] || b.unite) : null), estDate = un === 'Date', iso = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
    if (estDate ? iso(b.cible) : (Number.isFinite(Number(b.cible)) && b.cible !== '' && b.cible !== null)) {
      donnees.but = { cible: estDate ? String(b.cible) : Number(b.cible) }; if (un) donnees.but.unite = un; if (!estDate && iso(b.date)) donnees.but.date = String(b.date);
      if (['temps', 'capital', 'client', 'team', 'autre'].includes(b.volet) && pris(b.variable)) { donnees.but.volet = b.volet; donnees.but.variable = pris(b.variable).nom; }
    }
  }
  if (Array.isArray(d.priorite)) { const pr = []; d.priorite.slice(0, boucle.MAX_VARIABLES).forEach((x) => { const v = pris(x); if (v && !pr.includes(v.nom)) pr.push(v.nom); }); if (pr.length) donnees.priorite = pr; } // ordre de priorité des variables
  const u = uniteOk(d.unites && d.unites.y); if (u) donnees.unites = { y: u }; // UNE unité exacte (liste fermée) ; l'abscisse est toujours le temps, réglée par la fréquence du graphique : plus d'unité X
  if (['J', 'S', 'P', 'M', 'A'].includes(d.base)) donnees.base = d.base; // fréquence de base : les montants sont « par jour / semaine / période / mois / année »
  if (FREQ[d.freq]) { donnees.freq = d.freq; if (d.style === 'B' || d.style === 'L') donnees.style = d.style; } // anciens modèles : rien (le graphique courant fait foi) ; l'ancien intervalle n'est plus lu ni proposé, mais une valeur déjà enregistrée est gardée telle quelle
  if (ancien && ancien.pas) donnees.pas = ancien.pas;
  if (ancien && ancien.unites && uniteOk(ancien.unites.y)) donnees.unites = { y: uniteOk(ancien.unites.y) }; // l'unité de l'ordonnée est DÉFINITIVE après la création : pour en changer, créer un autre modèle
  if (d.relation != null && String(d.relation).trim() !== '') { // la relation : validée par l'analyseur commun (variables V1…Vn du tableau, syntaxe) ; un modèle sans relation (anciens) garde son calcul d'origine
    const rv = Relation.valider(String(d.relation), variables.length); if (!rv.ok) throw bad('Relation : ' + rv.erreur + '.');
    donnees.relation = String(d.relation).trim();
  }
  if (d.revenu && typeof d.revenu === 'object') donnees.revenu = require('../../public/js/revenu').nettoyer(d.revenu); // scénarios de revenu (sources, cibles, variables des activités) : même validation que l'écran
  if (d.rat && typeof d.rat === 'object') { const tx = (s) => String(s == null ? '' : s).trim().slice(0, 40); donnees.rat = { act: d.rat.act == null || d.rat.act === '' ? null : tx(d.rat.act) }; if (donnees.rat.act != null && d.rat.cat) donnees.rat.cat = tx(d.rat.cat); } // « Rattaché à » : activité (ou Externe = null), pôle ou secteur ; la courbe prend la couleur du pôle
  if (ancien && Array.isArray(ancien.lignes)) donnees.lignes = ancien.lignes; // anciennes données gardées intactes (S6)
  return { nom, donnees };
}
const sortie = (r) => { const d = JSON.parse(r.donnees), v = variablesDe(d).map((x) => (x && ANC[x.unite] ? Object.assign({}, x, { unite: ANC[x.unite] }) : x)), o = Object.assign({}, d, { variables: v }), u = uniteOk(d.unites && d.unites.y); if (u) o.unites = { y: u }; else delete o.unites; if (o.but && ANC[o.but.unite]) o.but = Object.assign({}, o.but, { unite: ANC[o.but.unite] }); return { id: r.id, nom: r.nom, donnees: o, updatedAt: r.updatedAt }; }; // anciens modèles : unité Y relue au nouveau format (h → heures…), unité X ignorée ; rien n'est supprimé en base avant la prochaine sauvegarde

// Modèle de base « Feuille de temps » (23 déc. 2026) : présent une fois pour chaque compte (puis la personne le garde, le modifie ou le supprime sans qu'il revienne). Temps de toutes les activités, en heures, par jour, intervalle de 15 minutes, en barres.
const DEFAUT = { nom: 'Feuille de temps', donnees: { variables: [{ nom: 'Temps', formule: '', src: { d: 'temps', k: 'heures' } }], unites: { y: { t: 'heure', u: 'heures' } }, freq: 'J', style: 'B' } };
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'modelesDefautAt')) db.exec('ALTER TABLE users ADD COLUMN modelesDefautAt TEXT');
function semer(userId) {
  const u = db.prepare('SELECT modelesDefautAt FROM users WHERE id = ?').get(userId); if (!u || u.modelesDefautAt) return;
  db.prepare('UPDATE users SET modelesDefautAt = ? WHERE id = ?').run(new Date().toISOString(), userId);
  try { creer(userId, DEFAUT); } catch (e) { /* trop de modèles : rien */ }
}
function lister(userId) { semer(userId); return db.prepare('SELECT * FROM graph_modeles WHERE userId = ? ORDER BY updatedAt DESC').all(userId).map(sortie); }
function creer(userId, body) {
  if (db.prepare('SELECT COUNT(*) n FROM graph_modeles WHERE userId = ?').get(userId).n >= MAX_MODELES) throw bad('Trop de modèles.');
  const m = nettoyer(body), id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO graph_modeles (id, userId, nom, donnees, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)').run(id, userId, m.nom, JSON.stringify(m.donnees), now, now);
  return sortie(db.prepare('SELECT * FROM graph_modeles WHERE id = ?').get(id));
}
function modifier(userId, id, body) {
  if (!db.prepare('SELECT 1 FROM graph_modeles WHERE id = ? AND userId = ?').get(id, userId)) throw Object.assign(new Error('Modèle introuvable.'), { statusCode: 404 });
  const m = nettoyer(body, JSON.parse(db.prepare('SELECT donnees FROM graph_modeles WHERE id = ?').get(id).donnees));
  db.prepare('UPDATE graph_modeles SET nom = ?, donnees = ?, updatedAt = ? WHERE id = ? AND userId = ?').run(m.nom, JSON.stringify(m.donnees), new Date().toISOString(), id, userId);
  return sortie(db.prepare('SELECT * FROM graph_modeles WHERE id = ?').get(id));
}
function supprimer(userId, id) {
  if (!db.prepare('DELETE FROM graph_modeles WHERE id = ? AND userId = ?').run(id, userId).changes) throw Object.assign(new Error('Modèle introuvable.'), { statusCode: 404 });
  return { ok: true };
}

module.exports = { lister, creer, modifier, supprimer };
