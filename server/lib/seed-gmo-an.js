// Profil de test « GMO Vins Spiritueux » (staging), passe de COMPLÉMENT « un an de données » (drapeau `gmo-demo-v2`, indépendant de `gmo-demo-v1` qui reste posé sans effet).
// Mêmes gardes que seed-gmo-staging.js : staging seulement, profil repéré par l'empreinte SHA-256 de son courriel (jamais écrit en clair), un seul passage à la fois, drapeau posé
// à la fin sans erreur. Toutes les données datées couvrent les 364 derniers jours jusqu'à aujourd'hui (America/Toronto, dates relatives, jamais dans le futur sauf prévisions et
// échéances). Tout passe par les fonctions existantes (compta.js, compta-factures.js, compta-budget.js, capitale*.js...) : aucun SQL qui contourne l'équilibre comptable.
// ADAPTATION AU PROFIL : une activité SANS donnée est réutilisée (renommée, typée) ; une activité qui contient des données n'est JAMAIS touchée (les activités fictives se créent à côté,
// sous un nom distinct) ; un module déjà rempli par le propriétaire est ignoré (une ligne de journal, sans identifiant). Jamais d'écrasement, jamais de suppression de ses données.
// Aucun envoi, aucun appel externe. NE TOUCHE JAMAIS à Trade. Fiche : docs/produit/seed-gmo-demo.md.
const crypto = require('crypto');
const { randomUUID } = crypto;

const FLAG2 = 'gmo-demo-v2';
const TZ = 'America/Toronto';
const TAX_TPS = '000000000RT0001', TAX_TVQ = '0000000000TQ0001';
const FAKE_LIKE = 'gmo-demo-%@exemple.test';
const NAMES = { gmo: 'GMO Vins Spiritueux', somm: 'Sommelier — Restaurant Le Cellier', perso: 'Perso' };
const SPAN = 364; // jours d'historique

const D = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = (day) => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 = lundi
const monthStart = (day, back) => { const d = new Date(day.slice(0, 7) + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 10); };
const monthEnd = (ms) => { const d = new Date(ms + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
const diff = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
function tzOffsetMs(t) {
  const p = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(t)).forEach((x) => { p[x.type] = Number(x.value); });
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}
function wall(day, h, mi) { // heure murale (Toronto) -> instant
  const [y, m, d] = day.split('-').map(Number), want = Date.UTC(y, m - 1, d, h, mi || 0);
  let t = want; for (let i = 0; i < 3; i++) t = want - tzOffsetMs(t);
  return new Date(t);
}
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
// Saisonnalité d'un négoce de vins : creux d'été, salons en février et en octobre, rush de fin d'année (indice par mois civil).
const SEASON = [0.8, 1.0, 0.9, 0.9, 1.0, 1.0, 0.6, 0.55, 1.0, 1.2, 1.45, 1.7];
const season = (day) => SEASON[Number(day.slice(5, 7)) - 1];

function run(db, userId) {
  const c = require('./compta'), f = require('./compta-factures'), bud = require('./compta-budget'), ver = require('./compta-versements');
  const cap = require('./capitale'), sal = require('./capitale-salarie'), paie = require('./capitale-paie'), pat = require('./patrimoine');
  const goals = require('./goals'), goalstasks = require('./goalstasks'), subprojects = require('./subprojects'), management = require('./management');
  const { isoDateOf, dayNameOf } = require('./dates');
  const { validActivityColor } = require('./activitycolors');
  const { DARK_PALETTE } = require('../../public/theme-palette.js');
  const { makePinRecord } = require('./auth');
  require('./objectifs'); // charge (et crée) les tables avant le repère d'avant passage

  const today = c.today(), now = new Date(), nowIso = now.toISOString(), rnd = mulberry(20261229);
  const S = D(today, -SPAN); // premier jour couvert
  const out = { done: [], skipped: [], errors: [], warnings: [] };
  const createdUsers = [], createdActs = [], reusedActs = [];
  const failHere = (n) => { if (process.env.NODE_ENV === 'test' && process.env.NOESIS_TEST_GMO_FAIL === n) throw new Error('échec simulé (test)'); };
  const step = (name, fn) => { try { const r = fn(); out.done.push(name); return r; } catch (e) { out.errors.push(name + ' : ' + (e && e.message)); console.error('[gmo-demo] ' + name + ' :', e && e.message); return null; } };
  const skip = (name, reason) => { out.skipped.push(name + ' : ' + reason); console.log('[gmo-demo] module ignoré — ' + name + ' : ' + reason); };
  const has = (sql, ...a) => !!db.prepare(sql).get(...a);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const clampDay = (d) => (d > today ? today : d < S ? S : d);
  const M0 = monthStart(today, 0);
  const months = []; for (let ms = monthStart(S, 0); ms <= M0; ms = monthStart(D(ms, 32), 0)) months.push(ms);
  const inMonth = (ms, d) => { const end = monthEnd(ms), x = D(ms, d - 1); return clampDay(x > end ? end : x); };

  // ---- État AVANT toute écriture (sert à adapter le passage au profil, et à défaire en cas d'erreur) ----
  const snap = {
    modules: (db.prepare('SELECT modules FROM users WHERE id = ?').get(userId) || {}).modules,
    prefs: has('SELECT 1 FROM capitale_prefs WHERE userId = ?', userId),
    patAcc: db.prepare('SELECT id, valueCents, qty FROM patrimoine_accounts WHERE userId = ?').all(userId),
    patPts: new Set(db.prepare('SELECT date FROM patrimoine_networth_points WHERE userId = ?').all(userId).map((r) => r.date)),
    maxFollow: db.prepare('SELECT COALESCE(MAX(id), 0) n FROM follows').get().n, maxPost: db.prepare('SELECT COALESCE(MAX(id), 0) n FROM profile_posts').get().n,
    maxGroup: db.prepare('SELECT COALESCE(MAX(id), 0) n FROM communities').get().n, maxGPost: db.prepare('SELECT COALESCE(MAX(id), 0) n FROM community_posts').get().n,
  };
  // Toute table qui porte une colonne activityId (Discussion, commentaires, etc.), hors la ligne de l'activité et ses membres : une activité n'est « vide » que si AUCUNE n'a de ligne.
  const actTables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name).filter((n) => {
    if (['activities', 'activity_members'].includes(n)) return false;
    try { return db.prepare('PRAGMA table_info(' + n + ')').all().some((x) => x.name === 'activityId'); } catch (e) { return false; }
  });
  const SCAFFOLD = ['member_scopes']; // créée avec l'appartenance (portée « toute l'activité »), pas une donnée du propriétaire
  const actHasData = (aid) => actTables.filter((t) => !SCAFFOLD.includes(t)).some((t) => { try { return has('SELECT 1 FROM ' + t + ' WHERE activityId = ?', aid); } catch (e) { return true; /* table illisible : par prudence, non vide */ } });
  const maxRow = {}; actTables.forEach((t) => { try { maxRow[t] = db.prepare('SELECT COALESCE(MAX(rowid), 0) n FROM ' + t).get().n; } catch (e) { maxRow[t] = null; } }); // repère d'avant passage : le rollback ne retire que les lignes créées ensuite
  const mine = db.prepare('SELECT a.id, a.name, a.shareToken FROM activities a JOIN activity_members m ON m.activityId = a.id AND m.userId = ? WHERE a.active = 1 AND a.ownerId = ? ORDER BY a.id').all(userId, userId)
    .filter((a) => db.prepare('SELECT COUNT(*) n FROM activity_members WHERE activityId = ?').get(a.id).n === 1);
  const allNames = new Set(db.prepare('SELECT a.name FROM activities a JOIN activity_members m ON m.activityId = a.id AND m.userId = ?').all(userId).map((r) => r.name));
  const empties = mine.filter((a) => !actHasData(a.id));
  const patState = db.prepare('SELECT 1 FROM patrimoine_accounts WHERE userId = ? LIMIT 1').get(userId) || has('SELECT 1 FROM patrimoine_debts WHERE userId = ?', userId)
    ? (has("SELECT 1 FROM patrimoine_accounts WHERE userId = ? AND name = 'Compte chèques — Banque Fictive'", userId) ? 'seed' : 'owner') : 'none';
  const fakeFollowed = has("SELECT 1 FROM follows f JOIN users u ON u.id = f.followeeId WHERE f.followerId = ? AND u.email LIKE ?", userId, FAKE_LIKE);
  const comState = (has('SELECT 1 FROM follows WHERE followerId = ? OR followeeId = ?', userId, userId) || has('SELECT 1 FROM profile_posts WHERE userId = ?', userId) || has('SELECT 1 FROM communities WHERE ownerId = ?', userId))
    ? (fakeFollowed ? 'seed' : 'owner') : 'none';

  // ================= 1) ACTIVITÉS : réutiliser une activité vide, ne jamais toucher à une activité avec données =================
  const R = {}; // rôle -> { aid, fill }
  step('activités', () => {
    const plan = [['gmo', 'projet', 1], ['somm', 'salarie', 4], ['perso', 'perso', 7]];
    plan.forEach(([role, type, colorIdx]) => {
      const POLE = { gmo: 'Achats et fournisseurs', somm: 'Service', perso: 'Santé' }; // signature d'un remplissage du seed : le nom ET le premier pôle (un nom identique avec les données du propriétaire n'est jamais pris pour le seed)
      const seeded = mine.find((a) => a.name === NAMES[role] && has('SELECT 1 FROM activity_goal_categories WHERE activityId = ? AND label = ?', a.id, POLE[role]) && actHasData(a.id));
      if (seeded) { R[role] = { aid: seeded.id, fill: false }; return; } // déjà rempli par un passage précédent
      let a = empties.shift(), reused = !!a, name = NAMES[role];
      if (allNames.has(name) && !(a && a.name === name)) name = name + ' (démo)'; // un nom déjà pris (avec ou sans données du propriétaire) : le fictif se crée à côté
      let aid;
      if (a) {
        aid = a.id;
        const am = db.prepare('SELECT activityType, comptaOn, comptaSet, managementOn FROM activity_members WHERE activityId = ? AND userId = ?').get(aid, userId);
        reusedActs.push({ aid, name: a.name, am });
        db.prepare('UPDATE activities SET name = ? WHERE id = ?').run(name, aid);
      } else {
        aid = Number(db.prepare('INSERT INTO activities (name, requiresNote, active, ownerId, shareToken, createdAt) VALUES (?, 0, 1, ?, ?, ?)').run(name, userId, randomUUID(), nowIso).lastInsertRowid);
        db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(aid, userId, validActivityColor(DARK_PALETTE[colorIdx % DARK_PALETTE.length]), nowIso);
        createdActs.push(aid);
      }
      allNames.add(name);
      db.prepare('UPDATE activity_members SET activityType = ?, comptaOn = ?, comptaSet = 1, managementOn = ? WHERE activityId = ? AND userId = ?').run(type, type === 'projet' ? 1 : 0, role === 'gmo' ? 1 : 0, aid, userId);
      if (type === 'salarie') cap.enablePaid(userId, aid, TZ);
      R[role] = { aid, fill: true, reused };
    });
    const tree = {
      gmo: [['Achats et fournisseurs', ['Vins', 'Spiritueux']], ['Ventes et clients', ['Restaurants', 'Boutiques']], ['Administration', []]],
      somm: [['Service', ['Service du soir', 'Dégustations']], ['Formation', []]],
      perso: [['Santé', ['Sport']], ['Maison', []]],
    };
    const K = {};
    Object.keys(tree).filter((r) => R[r].fill).forEach((role) => {
      const aid = R[role].aid;
      tree[role].forEach(([pole]) => goals.addCategory(aid, pole));
      const poles = goals.categoriesForActivity(aid);
      tree[role].forEach(([pole, secs]) => {
        const p = poles.find((x) => x.label === pole);
        K[role + '|' + pole] = p.key;
        secs.forEach((s) => goals.addCategory(aid, s, p.key));
        goals.secteursForPole(aid, p.key).forEach((s) => { K[role + '|' + s.label] = s.key; });
      });
    });
    R.K = K; R.tree = tree;
    ['gmo', 'somm', 'perso'].forEach((r) => { if (!R[r].fill) skip('activité « ' + NAMES[r].slice(0, 12) + '… » et ses modules', 'déjà remplie'); });
    if (reusedActs.length) console.log('[gmo-demo] ' + reusedActs.length + ' activité(s) vide(s) réutilisée(s).');
  });
  const filled = (role) => !!(R[role] && R[role].fill);
  const leaves = [];
  if (R.tree) Object.keys(R.tree).filter(filled).forEach((role) => R.tree[role].forEach(([pole, secs]) => (secs.length ? secs : [pole]).forEach((l) => leaves.push({ role, aid: R[role].aid, label: l, key: R.K[role + '|' + l] }))));

  // ================= 2) CHRONO : 52 semaines, saisonnalité réaliste =================
  step('temps (52 semaines)', () => {
    if (!leaves.length) return;
    const ins = db.prepare('INSERT INTO time_entries (userId, activityId, note, startTime, endTime, durationSeconds, isoDate, dayOfWeek, goalCategory) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const add = (role, leaf, day, h, mi, minutes, note) => {
      const s = wall(day, h, mi), e = new Date(s.getTime() + minutes * 60000);
      if (e.getTime() > now.getTime()) return; // jamais dans le futur
      ins.run(userId, R[role].aid, note, s.toISOString(), e.toISOString(), minutes * 60, isoDateOf(s, TZ), dayNameOf(s, TZ), R.K[role + '|' + leaf]);
    };
    const N = {
      service: ['Service du soir — salle principale', 'Service du soir — terrasse', 'Service du soir — menu dégustation', 'Service du soir — soirée privée', 'Service du soir — accords mets-vins', 'Service du soir — complet'],
      inv: ['Inventaire de l’entrepôt', 'Comptage des caisses de rouge', 'Mise à jour des quantités en stock', 'Réception des palettes'],
      visite: ['Visite chez un fournisseur (fictif)', 'Dégustation d’échantillons chez le fournisseur', 'Visite de la cave du fournisseur'],
      vente: ['Visite de clients restaurants', 'Dégustation chez un client', 'Présentation de la carte', 'Tournée des restaurants'],
      admin: ['Rapprochement bancaire et factures', 'Facturation des clients', 'Commandes fournisseurs', 'Comptabilité et taxes'],
      liv: ['Livraisons de la semaine', 'Livraison aux boutiques', 'Tournée de livraison'],
    };
    const nth = (a, i) => a[i % a.length];
    const sc = (m, f) => Math.max(30, Math.round(m * f / 5) * 5);
    const vacStart = D(today, -(110 + Math.floor(rnd() * 20))); // deux semaines de vacances du sommelier, en été
    db.exec('BEGIN');
    try {
      for (let k = SPAN; k >= 0; k--) {
        const day = D(today, -k), w = dow(day), wk = Math.floor(k / 7), f = season(day), mo = Number(day.slice(5, 7));
        const holiday = day >= vacStart && day < D(vacStart, 14);
        if (filled('somm') && !holiday) { // Sommelier (salarié) : mardi à samedi, le soir ; plus long et plus fréquent en fin d'année, creux l'été
          if (w >= 1 && w <= 5 && !((mo === 7 || mo === 8) && w === 1) && rnd() > 0.04) add('somm', 'Service du soir', day, 17, 0, sc([330, 360, 390, 450, 480][w - 1], mo >= 11 ? 1.15 : 1) + (rnd() < 0.3 ? 30 : 0), nth(N.service, k + w));
          if (w === 6 && mo === 12) add('somm', 'Service du soir', day, 17, 0, 420, 'Service du soir — réveillons et soirées d’entreprise');
          if (w === 6 && wk % 2 === 0) add('somm', 'Dégustations', day, 14, 0, 210, 'Dégustation privée — vins d’Alsace');
          if (w === 0 && wk % 3 === 1 && mo !== 7 && mo !== 8) add('somm', 'Formation', day, 19, 0, 90, 'Cours de sommellerie (exemple)');
        }
        if (filled('gmo')) {
          const salon = (mo === 2 || mo === 10) && Number(day.slice(8)) >= 11 && Number(day.slice(8)) <= 13;
          if (salon && w >= 4) add('gmo', 'Boutiques', day, 9, 0, 420, 'Salon des vins — kiosque (exemple)');
          if (!salon || w < 4) {
            if (w === 0) add('gmo', 'Vins', day, 9, 0, sc(200, f), nth(N.inv, wk));
            if (w === 1 && wk % 2 === 0) add('gmo', 'Spiritueux', day, 10, 0, sc(240, f), nth(N.visite, wk));
            if (w === 2) add('gmo', 'Restaurants', day, 13, 0, sc(180, f), nth(N.vente, wk));
            if (w === 3) add('gmo', 'Administration', day, 9, 30, sc(150, 0.7 + f * 0.3), nth(N.admin, wk));
            if (w === 4) add('gmo', 'Boutiques', day, 10, 0, sc(180, f), nth(N.liv, wk));
            if (w === 5 && (mo === 11 || mo === 12)) add('gmo', 'Boutiques', day, 10, 0, 240, 'Livraisons des fêtes');
            if (w === 1 && wk % 2 === 1 && (mo === 11 || mo === 12)) add('gmo', 'Restaurants', day, 14, 0, 150, 'Commandes de fin d’année');
          }
        }
        if (filled('perso') && rnd() > 0.1) {
          if (w === 0 || w === 2 || w === 4) add('perso', 'Sport', day, 6, 30, 55 + Math.floor(rnd() * 20), w === 2 ? 'Musculation' : 'Course');
          if (w === 6) add('perso', 'Sport', day, 10, 0, mo >= 6 && mo <= 9 ? 150 : 90, mo >= 6 && mo <= 9 ? 'Longue sortie à vélo' : 'Sortie à vélo');
          if (w === 6 && wk % 2 === 1) add('perso', 'Maison', day, 15, 30, 80, 'Rangement et courses');
        }
      }
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
  });

  // ================= 3) OBJECTIFS ET TÂCHES sur l'année =================
  step('objectifs et tâches', () => {
    if (!leaves.length) return;
    const LEAF_TASKS = {
      'Vins': ['Commander les rouges du Rhône (Domaine du Vallon)', 'Valider le prix des blancs d’Alsace', 'Goûter les échantillons de Bourgogne', 'Planifier l’arrivage', 'Mettre à jour la fiche des cépages', 'Relancer le fournisseur pour le bon de commande', 'Choisir les vins du salon', 'Vérifier la température de la cave'],
      'Spiritueux': ['Commander le gin artisanal', 'Négocier le prix du whisky single malt', 'Vérifier le permis d’importation (exemple)', 'Comparer deux fournisseurs de rhum', 'Photographier les nouvelles bouteilles', 'Planifier la dégustation de spiritueux', 'Mettre à jour la liste de prix des spiritueux'],
      'Restaurants': ['Appeler le Bistro Les Tonneaux pour la carte', 'Envoyer la soumission au Traiteur Soirée Démo', 'Rappel de paiement — Hôtel Fictif Mont-Royal', 'Préparer la dégustation chez La Table Exemple', 'Livrer la commande de la semaine', 'Mettre à jour la liste de prix', 'Relancer un nouveau restaurant'],
      'Boutiques': ['Visiter la Boutique Cave Sainte-Démo', 'Rappel de paiement — Épicerie fine Bonne-Bouteille', 'Préparer l’étalage de saison', 'Proposer un coffret cadeau', 'Compter les caisses en consigne', 'Envoyer le catalogue du mois', 'Réassort en boutique'],
      'Administration': ['Rapprocher le compte bancaire', 'Remettre la TPS/TVQ du trimestre', 'Classer les factures fournisseurs', 'Préparer le budget du mois', 'Renouveler l’assurance de l’entrepôt', 'Inscrire le kiosque au salon des vins', 'Envoyer les relevés au comptable (exemple)'],
      'Service du soir': ['Préparer la carte des vins du week-end', 'Faire l’inventaire de la cave du restaurant', 'Former le nouveau serveur aux accords mets-vins', 'Commander les verres à dégustation', 'Mettre à jour les fiches de service'],
      'Dégustations': ['Organiser la dégustation du mois', 'Écrire les notes de dégustation', 'Confirmer les invités', 'Choisir six vins pour le menu accords'],
      'Formation': ['Réviser le chapitre sur la Bourgogne', 'Faire les cartes mémoire sur les cépages', 'Passer l’examen blanc', 'Lire un livre sur les spiritueux'],
      'Sport': ['Sortie longue de 10 km', 'Séance de musculation', 'Étirements de 20 minutes', 'Intervalles sur piste'],
      'Maison': ['Payer la facture d’électricité', 'Ranger le garage', 'Planifier les repas de la semaine', 'Appeler le plombier'],
    };
    const PERIOD_GOALS = {
      'Vins': ['Renouveler la sélection', 'Négocier les prix', 'Commander les vins de saison', 'Inventaire de la période'],
      'Spiritueux': ['Ajouter un spiritueux québécois', 'Valider les permis', 'Offre de coffrets cadeaux', 'Choisir la gamme'],
      'Restaurants': ['Signer un nouveau restaurant', 'Cartes de saison chez les clients', 'Tournée des clients', 'Bilan des ventes restaurants'],
      'Boutiques': ['Placer la gamme en boutique', 'Étalages de saison', 'Coffrets cadeaux en boutique', 'Réassort'],
      'Administration': ['Mettre la comptabilité à jour', 'Déclaration de taxes', 'Budget de la période', 'Clôture mensuelle'],
      'Service du soir': ['Mémoriser la nouvelle carte', 'Soirées complètes sans erreur', 'Accords de saison', 'Bilan de la période'],
      'Dégustations': ['Une dégustation privée par mois', 'Dégustation de saison', 'Notes de dégustation à jour', 'Programme de la période'],
      'Formation': ['Terminer un module', 'Examen blanc', 'Révision des cépages', 'Inscription à l’examen'],
      'Sport': ['Courir 3 fois par semaine', 'Tenir 12 séances de musculation', 'Préparer un 10 km', 'Reprise régulière'],
      'Maison': ['Rangement du garage', 'Budget familial à jour', 'Préparer la saison', 'Planifier les vacances'],
    };
    const todayMonday = goals.mostRecentMonday(today);
    const insWeekly = db.prepare('INSERT INTO goal_weekly (periodId, weekIndex, text, estimateMinutes, estimateSource, estimateConfidence, status, assignedUserId, createdAt) VALUES (?, ?, ?, ?, \'manual\', 1, NULL, ?, ?)');
    const doneUpd = db.prepare('UPDATE sub_project_items SET done = 1, doneBy = ?, doneAt = ?, goalWeeklyId = ? WHERE id = ?');
    const linkUpd = db.prepare('UPDATE sub_project_items SET goalWeeklyId = ? WHERE id = ?');
    const weeklies = [], periodsTouched = new Set();
    leaves.forEach((lf) => {
      goals.setMainGoal(lf.aid, lf.key, 1, '', '', 0);
      const plan = db.prepare('SELECT startDate FROM activity_goal_plans WHERE activityId = ? AND category = ?').get(lf.aid, lf.key);
      const y0 = Number(plan.startDate.slice(0, 4));
      const pStart = (n) => D(goals.yearAnchor(y0 + Math.floor((n - 1) / 13)), ((n - 1) % 13) * 28);
      let curP = 1; while (pStart(curP + 1) <= today) curP += 1;
      for (let n = Math.max(1, curP - 14); n <= curP + 1; n++) {
        const ps = pStart(n);
        goals.setMainGoal(lf.aid, lf.key, n, PERIOD_GOALS[lf.label][(n + 1) % 4] + ' — ' + MOIS[Number(ps.slice(5, 7)) - 1], '', 600);
      }
      const periods = db.prepare('SELECT id, periodNumber, startDate, endDate FROM goal_periods WHERE activityId = ? AND category = ? ORDER BY periodNumber').all(lf.aid, lf.key);
      const { section } = goalstasks.ensureCategoryTaskSection(lf.aid, userId, lf.key);
      const labels = LEAF_TASKS[lf.label];
      let li = Math.floor(rnd() * labels.length);
      for (let kw = -53; kw <= 1; kw++) {
        const ws = D(todayMonday, kw * 7);
        if (ws < D(S, -6)) continue;
        const f = season(ws);
        const nT = rnd() < 0.25 * f ? 0 : (rnd() < 0.55 * f ? 2 : 1); // plus de tâches en haute saison
        if (!nT) continue;
        const per = periods.find((p) => p.startDate <= ws && ws <= p.endDate);
        let wid = null;
        if (per) {
          const wi = Math.floor(goals.daysBetween(per.startDate, ws) / 7) + 1;
          if (wi >= 1 && wi <= 4) { wid = Number(insWeekly.run(per.id, wi, labels[(li + 1) % labels.length], 120 + 30 * nT, userId, nowIso).lastInsertRowid); periodsTouched.add(per.id); if (ws <= today) weeklies.push(wid); }
        }
        for (let t = 0; t < nT; t++) {
          const label = labels[li++ % labels.length];
          const due = D(ws, Math.floor(rnd() * 6));
          if (due < S) continue;
          const item = subprojects.createItem(section, label, { dueDate: due, plannedUserId: userId, noSpellfix: true });
          const past = due < today;
          const isDone = kw < -5 ? rnd() < 0.985 : kw < 0 ? rnd() < 0.9 : kw === 0 ? (past ? rnd() < 0.9 : due === today && rnd() < 0.3) : false;
          if (isDone) doneUpd.run(userId, wall(D(due, rnd() < 0.2 ? -1 : 0), 9 + Math.floor(rnd() * 8), 15).toISOString(), wid, item.id);
          else if (wid) linkUpd.run(wid, item.id);
        }
      }
    });
    weeklies.forEach((wid) => { try { goals.recomputeWeeklyStatus(wid); } catch (e) { /* jamais bloquant */ } });
    periodsTouched.forEach((pid) => { try { goals.recomputePeriodStatus(pid); } catch (e) { /* jamais bloquant */ } });
    if (filled('gmo')) {
      const loose = [['Vins', 'Appeler le Domaine du Vallon au sujet de l’arrivage retardé', -12], ['Restaurants', 'Rappel de paiement — Hôtel Fictif Mont-Royal (2e avis)', -5], ['Administration', 'Envoyer les relevés au comptable (exemple)', 6], ['Boutiques', 'Préparer le salon des vins', 21]];
      loose.forEach(([leaf, label, off]) => {
        const lf = leaves.find((x) => x.label === leaf && x.role === 'gmo');
        const { section } = goalstasks.ensureCategoryTaskSection(lf.aid, userId, lf.key);
        subprojects.createItem(section, label, { dueDate: D(today, off), plannedUserId: userId, noSpellfix: true });
      });
    }
    // Objectifs de l'arbre sur l'année (passés terminés, en cours, à venir), par activité.
    const objectifs = require('./objectifs');
    const mk = (role, title, s, e, parentId) => {
      const days = e - s, weeks = Math.max(1, Math.round(days / 7));
      return objectifs.creer(userId, { title, activityId: R[role].aid, startDate: D(today, s), endDate: D(today, e), unit: 'semaines', amount: weeks, periodWeeks: days > 120 ? 4 : 1, weekly: false, parentId, parentRel: parentId ? 'apres' : undefined, description: 'Exemple fictif (GMO)', noBridge: true }).id;
    };
    const objs = [
      ['gmo', 'Signer cinq restaurants clients', -360, -260, [['Liste de prospects', -360, -320], ['Cinq dégustations chez des clients', -320, -260]]],
      ['gmo', 'Préparer le salon des vins de février', -330, -250, [['Inscrire le kiosque', -330, -300], ['Commander les échantillons', -300, -250]]],
      ['gmo', 'Réussir la saison des fêtes', -190, -20, [['Commander les vins de fin d’année', -190, -120], ['Étalages et coffrets cadeaux', -120, -20]]],
      ['gmo', 'Lancer la gamme de spiritueux québécois', -150, 130, [['Choisir trois distilleries', -150, -90], ['Première commande de test', -90, 30], ['Mise en marché chez les restaurants', 30, 130]]],
      ['gmo', 'Atteindre quinze clients restaurants', -200, 90, [['Dix clients actifs', -200, -60], ['Cinq nouveaux clients', -60, 90]]],
      ['somm', 'Obtenir ma certification de sommelier (exemple)', -300, 200, [['Réussir l’examen théorique', -300, 100], ['Examen pratique', 100, 200]]],
      ['perso', 'Courir un 10 km', -270, -90, [['Courir 5 km sans arrêt', -270, -180], ['Courir 8 km', -180, -90]]],
      ['perso', 'Courir un demi-marathon', -80, 150, [['Courir 12 km', -80, 20], ['Courir 18 km', 20, 90]]],
    ].filter((o) => filled(o[0]));
    objs.forEach(([role, title, s, e, kids]) => {
      try { const id = mk(role, title, s, e, null); kids.forEach(([t, ks, ke]) => { try { mk(role, t, ks, ke, id); } catch (er) { out.warnings.push('étape refusée'); } }); } catch (er) { out.warnings.push('objectif « ' + title.slice(0, 20) + ' » : ' + er.message); }
    });
  });

  // ================= 4) CAPITALE : quarts, pourboires, heures supplémentaires, ~26 paies =================
  const patOwner = patState === 'owner';
  step('capitale (salarié, paies)', () => {
    if (!filled('somm')) return;
    const somm = R.somm.aid;
    db.prepare("UPDATE capitale_activities SET hourlyCents = 2850, tipsOn = 1, tipMode = 'hour', currency = 'CAD', sinceDate = ?, updatedAt = ? WHERE userId = ? AND activityId = ?").run(D(S, -1), nowIso, userId, somm);
    sal.saveSalarie(userId, somm, { overtimeThresholdHours: 32, overtimeMultiplier: 1.5, vacationPct: 4, retenues: [{ name: 'Impôts (estimation, exemple)', pct: 17 }, { name: 'Cotisations (exemple)', pct: 8.5 }] });
    cap.syncShifts(userId, { activityId: somm });
    // Pourboires par heure sur chaque quart (400 à 1 150 ¢/h) : même calcul que saveAmounts, en une seule passe.
    const rows = db.prepare('SELECT s.id, s.hourlyCents, s.wageManualCents, s.tipMode, s.extraCents, e.durationSeconds d, e.isoDate FROM capitale_shifts s JOIN time_entries e ON e.id = s.timeEntryId WHERE s.userId = ? AND s.activityId = ? ORDER BY e.startTime').all(userId, somm);
    const upd = db.prepare('UPDATE capitale_shifts SET tipInputCents = ?, wageCents = ?, tipCents = ?, updatedAt = ? WHERE id = ?');
    rows.forEach((s, i) => {
      const tip = 400 + ((i * 137) % 750) + (Number(s.isoDate.slice(5, 7)) >= 11 ? 150 : 0), calc = cap.computeShift({ hourlyCents: s.hourlyCents, wageManualCents: s.wageManualCents, tipMode: s.tipMode, tipInputCents: tip, extraCents: s.extraCents, durationSeconds: s.d });
      upd.run(tip, calc.wageCents, calc.tipCents, nowIso, s.id);
    });
    [[-300, 240, 'Heures accumulées (exemple)'], [-250, -180, 'Congé pris (exemple)'], [-170, 360, 'Heures accumulées — été (exemple)'], [-110, -480, 'Vacances d’été (exemple)'], [-60, 300, 'Heures accumulées — fêtes (exemple)'], [-9, 90, 'Reprise de quart']]
      .forEach(([off, minutes, note]) => sal.addBank(userId, somm, { date: D(today, off), minutes, note }));
    if (!has('SELECT 1 FROM capitale_prefs WHERE userId = ?', userId)) require('./capitale-reglages').savePrefs(userId, { period: 'year' });
    if (patOwner) { skip('paies validées de Capitale', 'le profil a déjà son patrimoine (la validation d’une paie y ajoute des montants) ; quarts, pourboires et heures supplémentaires sont remplis'); return; }
    // Paie aux 2 semaines : 26 échéances sur l'année, les 25 premières validées, la dernière à répartir (en cours).
    paie.savePaie(userId, somm, { mode: 'interval', every: 2, unit: 'week', firstDate: D(today, -(14 * 25 + 3)) }, today);
    for (let i = 0; i < 4; i++) paie.listPayouts(userId, { status: 'pending' }, today); // 12 paies créées par appel au plus
    const pend = paie.listPayouts(userId, { status: 'pending' }, today).payouts.filter((p) => typeof p.id === 'number' && p.activityId === somm).sort((a, b) => (a.payDate < b.payDate ? -1 : 1));
    pend.slice(0, Math.max(0, pend.length - 1)).forEach((p0) => {
      const p = paie.getPayout(userId, p0.id);
      const w = p.totals.wage, t = p.totals.tip, bank = Math.floor(w * 0.85), cash = Math.floor(w * 0.1), lines = [{ kind: 'wage', dest: 'bank', amountCents: bank }, { kind: 'wage', dest: 'cash', amountCents: cash }, { kind: 'wage', dest: 'crypto', amountCents: w - bank - cash }];
      if (t > 0) lines.push({ kind: 'tip', dest: 'cash', amountCents: t });
      if (p.totals.extra > 0) lines.push({ kind: 'extra', dest: 'bank', amountCents: p.totals.extra });
      paie.validate(userId, p.id, { lines }, today);
    });
  });

  // ================= 5) COMPTABILITÉ GMO : ~12 mois d'écritures =================
  step('comptabilité (12 mois)', () => {
    if (!filled('gmo')) return;
    const aid = R.gmo.aid;
    f.setBiz(userId, aid, { name: 'GMO Vins Spiritueux (entreprise fictive)', address: '000, rue Exemple, Ville-Fictive (Québec)  H0H 0H0', email: 'facturation-gmo@exemple.test', tpsNo: TAX_TPS, tvqNo: TAX_TVQ });
    if (!c.accountsList(userId, aid).accounts.some((a) => a.number === '6600')) c.addAccount(userId, aid, { number: '6600', name: 'Transport et livraison' });
    c.createOpening(userId, aid, { date: S, lines: [{ account: '1010', amount: 6500000 }, { account: '1200', amount: 4200000 }] });
    const ach = (date, supplier, amount, ref, dueOff) => c.createEntry(userId, aid, { type: 'ach', date, supplier, category: '1200', amount, taxMode: 'tpstvq', tpsNo: TAX_TPS, tvqNo: TAX_TVQ, paid: false, receipt: false, dueDate: D(date, dueOff), supplierRef: ref });
    const chg = (date, supplier, category, amount, taxMode, paid, dueOff) => c.createEntry(userId, aid, { type: 'chg', date, supplier, category, amount, taxMode, tpsNo: taxMode === 'exonere' ? '' : TAX_TPS, tvqNo: taxMode === 'exonere' ? '' : TAX_TVQ, paid: !!paid, receipt: false, dueDate: D(date, dueOff === undefined ? 15 : dueOff), supplierRef: '' });
    // Clients (9) et produits.
    const cl = {}, CK = [];
    [['bistro', 'Bistro Les Tonneaux (fictif)'], ['table', 'Restaurant La Table Exemple'], ['boutique', 'Boutique Cave Sainte-Démo'], ['hotel', 'Hôtel Fictif Mont-Royal'], ['epicerie', 'Épicerie fine Bonne-Bouteille (exemple)'],
      ['traiteur', 'Traiteur Soirée Démo inc.'], ['brasserie', 'Brasserie Le Fût Démo'], ['restobar', 'Resto-Bar Chez Fictif'], ['vinsducoin', 'Boutique Vins du Coin (exemple)']]
      .forEach(([k, name], i) => { cl[k] = f.createClient(userId, aid, { name, address: '000, rue Fictive\nVille-Exemple (Québec)  H0H 0H0', email: 'achats-' + k + '@exemple.test', taxNo: TAX_TPS }).id; for (let j = 0; j < (i < 5 ? 3 : 1); j++) CK.push(k); });
    const PROD = [['Rouge Côtes du Rhône (fictif), caisse de 12', 21500], ['Blanc d’Alsace (fictif), caisse de 12', 19800], ['Rouge de Bordeaux (fictif), caisse de 12', 22000], ['Whisky single malt (fictif), 750 ml', 6800],
      ['Vin mousseux (fictif), caisse de 12', 24000], ['Champagne brut (fictif), 750 ml', 5400], ['Gin artisanal (fictif), 750 ml', 5900], ['Rhum ambré (fictif), 750 ml', 6200], ['Assortiment de vins (fictif), caisse de 12', 18500]];
    const L = (description, qty, unit) => ({ description, qtyMilli: Math.round(qty * 1000), unitCents: unit });
    const doc = (kind, client, date, dueOff, lines, notes) => f.createDoc(userId, aid, kind, { clientId: cl[client], date, dueDate: D(date, dueOff), taxMode: 'tpstvq', notes: notes || '', lines });

    // -- Factures : plan par mois (saisonnier), émises dans l'ordre des dates (numérotation continue) --
    const plan = [];
    months.forEach((ms) => {
      const n = Math.round(5.0 * season(ms));
      for (let i = 0; i < n; i++) {
        const d = inMonth(ms, 1 + Math.floor(rnd() * 28));
        const lines = []; for (let j = 0, nl = 1 + Math.floor(rnd() * 3); j < nl; j++) { const p = pick(PROD); lines.push(L(p[0], p[1] > 10000 ? 3 + Math.floor(rnd() * 14) : 6 + Math.floor(rnd() * 18), p[1])); }
        plan.push({ date: d, client: pick(CK), lines, due: pick([30, 30, 30, 15, 45]) });
      }
    });
    plan.push({ date: D(today, -18), client: 'table', lines: [L(PROD[2][0], 8, PROD[2][1])], due: 30, special: 'partial' }, { date: D(today, -11), client: 'bistro', lines: [L(PROD[6][0], 6, PROD[6][1])], due: 30, special: 'cancel' }); // un paiement partiel et une annulation toujours présents
    plan.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const cancelIdx = plan.findIndex((p) => p.special === 'cancel');
    const partialIdx = plan.findIndex((p) => p.special === 'partial');
    let nLate = 0;
    const issued = plan.map((p, i) => {
      const inv = f.issue(userId, aid, doc('inv', p.client, p.date, p.due, p.lines, i === cancelIdx ? 'Erreur de quantité : annulée et remplacée (exemple)' : '').id);
      const age = diff(p.date, today);
      if (i === cancelIdx) return { inv, p, act: 'cancel' };
      if (i === partialIdx) return { inv, p, act: 'partial' };
      let paidOn = null;
      if (age > 55 && nLate < 3 && rnd() < 0.08) { nLate += 1; } // quelques factures en retard
      else if (age > 50) paidOn = clampDay(D(p.date, 16 + Math.floor(rnd() * 28)));
      else if (age > 30 && rnd() < 0.55) paidOn = clampDay(D(p.date, 14 + Math.floor(rnd() * 16)));
      else if (age <= 30 && age > 3 && rnd() < 0.3) paidOn = clampDay(D(p.date, 3 + Math.floor(rnd() * 10)));
      return { inv, p, act: paidOn ? 'paid' : 'open', paidOn };
    });
    if (nLate === 0) { const x = issued.find((r) => r.act === 'paid' && diff(r.p.date, today) > 60); if (x) { x.act = 'open'; x.paidOn = null; } } // au moins une facture en retard
    issued.forEach((r) => {
      if (r.act === 'paid') f.markPaid(userId, aid, r.inv.id, r.paidOn < r.p.date ? r.p.date : r.paidOn);
      else if (r.act === 'partial') f.markPaid(userId, aid, r.inv.id, clampDay(D(r.p.date, 7)), Math.round(r.inv.total / 2));
      else if (r.act === 'cancel') f.cancelInvoice(userId, aid, r.inv.id);
    });
    doc('inv', 'hotel', today, 30, [L('Vin mousseux (fictif), caisse de 12', 10, 24000)], 'Brouillon (exemple)'); // brouillon
    // -- Soumissions : acceptée (-> brouillon), envoyées, expirées, refusée --
    doc('quo', 'traiteur', D(today, -6), 30, [L('Forfait vins pour réception (fictif)', 1, 380000)]);
    doc('quo', 'restobar', D(today, -12), 30, [L('Carte de vins de saison (fictif)', 1, 240000)]);
    const q2 = doc('quo', 'boutique', D(today, -20), 30, [L('Coffrets cadeaux de fin d’année (fictif)', 40, 6500)]);
    f.quoteToInvoice(userId, aid, q2.id);
    doc('quo', 'table', D(today, -95), 30, [L('Carte de vins d’automne (fictif)', 1, 520000)]);
    doc('quo', 'hotel', D(today, -200), 30, [L('Forfait vins pour mariage (fictif)', 1, 860000)]);
    const q6 = doc('quo', 'epicerie', D(today, -150), 30, [L('Assortiment de printemps (fictif)', 25, 7200)]);
    f.setQuoteStatus(userId, aid, q6.id, 'refusee');

    // -- Achats (5 fournisseurs) --
    const SUP = [['Domaine du Vallon (fictif)', 'DV'], ['Cave Distribution Exemple inc.', 'CD'], ['Spiritueux Nordiques Démo ltée', 'SN'], ['Importations Bellevue (fictif)', 'IB'], ['Brasserie Artisanale Test', 'BA']];
    let ref = 400, nOverdue = 0;
    const achats = [];
    months.forEach((ms) => {
      const nA = Math.round(2.4 * season(D(ms, -35))); // les achats précèdent les ventes de la haute saison
      for (let i = 0; i < nA; i++) {
        const d = inMonth(ms, 1 + Math.floor(rnd() * 27)), s = pick(SUP);
        achats.push({ date: d, s, amount: Math.round((300000 + rnd() * 900000) * (0.8 + 0.3 * season(d)) / 100) * 100, ref: s[1] + '-' + (ref += 7) });
      }
    });
    achats.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).forEach((a) => {
      const e = ach(a.date, a.s[0], a.amount, a.ref, 30), age = diff(a.date, today);
      if (age > 33 && age <= 80 && nOverdue < 2) nOverdue += 1; // deux achats en retard (échéance passée, non payés)
      else if (age > 45) c.pay(userId, aid, e.id, clampDay(D(a.date, 24 + Math.floor(rnd() * 8))));
      else if (age > 33) c.pay(userId, aid, e.id, clampDay(D(a.date, 26)));
    });
    // -- Charges mensuelles --
    months.forEach((ms) => {
      const m = Number(ms.slice(5, 7)), winter = [1, 2, 3, 11, 12].includes(m) ? 1.35 : 1, closed = ms < M0;
      chg(inMonth(ms, 1), 'Entrepôts Fictifs inc. (loyer)', '6100', 185000, 'tpstvq', true);
      chg(inMonth(ms, 5), 'Assurances Démo ltée', '6300', 21500, 'exonere', true);
      chg(inMonth(ms, 12), 'Énergie Exemple (électricité)', '6200', Math.round(34000 * winter + rnd() * 6000), 'tpstvq', true);
      chg(inMonth(ms, 9), 'Transport Express Démo', '6600', Math.round((62000 + rnd() * 16000) * season(ms)), 'tpstvq', true);
      chg(inMonth(ms, 24), 'Transport Express Démo', '6600', Math.round((80000 + rnd() * 30000) * season(ms)), 'tpstvq', closed || diff(inMonth(ms, 24), today) > 15, 15);
    });
    // -- Coût des produits vendus estimé (écritures manuelles équilibrées, fin de chaque mois terminé) --
    months.filter((ms) => ms < M0).forEach((ms) => {
      const amt = Math.round(620000 * season(ms) * (0.9 + rnd() * 0.2) / 100) * 100;
      c.createManual(userId, aid, { date: monthEnd(ms), label: 'Coût des produits vendus (estimé)', lines: [{ account: '5000', debit: amt }, { account: '1200', credit: amt }] });
    });
    // -- Versements à soi : salaires mensuels, dividendes trimestriels, remboursement d'avance, retraits --
    const vers = [];
    months.forEach((ms) => {
      const m = Number(ms.slice(5, 7));
      vers.push(['salaire', inMonth(ms, 28), 280000, 'Salaire du mois']);
      if ([3, 6, 9, 12].includes(m)) vers.push(['dividende', inMonth(ms, 29), 500000, 'Dividende trimestriel (exemple)']);
    });
    vers.push(['avance', D(today, -150), 150000, 'Remboursement d’avance'], ['retrait', D(today, -230), 100000, 'Retrait (exemple)'], ['retrait', D(today, -80), 120000, 'Retrait (exemple)'], ['retrait', D(today, -12), 100000, 'Retrait (exemple)']);
    vers.filter((v) => v[1] <= today && v[1] >= S).sort((a, b) => (a[1] < b[1] ? -1 : 1)).forEach(([form, date, amount, note]) => ver.create(userId, aid, { date, form, amount, note }));
    // Les versements de plus de 45 jours sont répartis (confirmés) quand le patrimoine est celui du seed ; les récents restent provisoires.
    if (!patOwner) {
      paie.listPayouts(userId, { status: 'pending' }, today).payouts.filter((p) => typeof p.id === 'string' && p.activityId === aid && diff(p.payDate || p.date || today, today) > 45).forEach((p0) => {
        const p = paie.getPayout(userId, p0.id), kind = p.totals.wage > 0 ? 'wage' : 'extra', amt = p.totals.total;
        paie.validate(userId, p.id, { lines: [{ kind, dest: 'bank', amountCents: amt }] }, today);
      });
    }
    // -- Budget sur 12 mois (+ mois courant) --
    months.forEach((ms) => {
      const k = season(ms), w = [1, 2, 3, 11, 12].includes(Number(ms.slice(5, 7))) ? 1.35 : 1;
      bud.saveBudget(userId, aid, ms.slice(0, 7), [{ account: '4000', cents: Math.round(1400000 * k / 100) * 100 }, { account: '6100', cents: 185000 }, { account: '6200', cents: Math.round(40000 * w) }, { account: '6300', cents: 21500 },
        { account: '6600', cents: Math.round(150000 * k) }, { account: '6500', cents: 280000 }, { account: '5000', cents: Math.round(620000 * k / 100) * 100 }]);
    });
    // -- Mois terminés verrouillés : les 9 plus anciens ; les derniers mois restent ouverts --
    months.filter((ms) => ms < M0).slice(0, 9).forEach((ms) => c.setLock(userId, aid, ms.slice(0, 7), true));
    return { invoices: plan.length };
  });

  // ================= 6) TEAM : documents d'équipe avec historique =================
  step('team', () => {
    if (!filled('gmo')) return;
    const aid = R.gmo.aid;
    if (has('SELECT 1 FROM management_act_docs WHERE activityId = ?', aid)) { skip('team', 'un document existe déjà'); return; }
    const at = (day, h) => wall(day, h, 0).toISOString();
    const SECS = ['Inventaire', 'Livraisons', 'Ventes', 'Administration'], WHO = [['n1', 's1'], ['n2', 's1'], ['n3', 's2'], ['n4', 's2']];
    const LABELS = { Inventaire: ['Compter les caisses à la réception', 'Étiqueter les coffrets', 'Inventaire du mois', 'Ranger la cave', 'Contrôler les dates'], Livraisons: ['Préparer la livraison du Bistro Les Tonneaux', 'Tournée de livraison', 'Charger le camion', 'Livraison aux boutiques'],
      Ventes: ['Visiter la Boutique Cave Sainte-Démo', 'Envoyer les soumissions', 'Relancer les clients restaurants', 'Préparer la dégustation'], Administration: ['Classer les factures fournisseurs', 'Rapprocher les relevés', 'Mettre à jour la liste de prix'] };
    const T = []; let id = 1;
    for (let i = 0; i < 52; i++) { // une tâche par semaine environ, plus en fin d'année
      const day = D(today, -SPAN + Math.round(i * (SPAN - 2) / 52)), sec = SECS[i % 4], [who, site] = WHO[(i + Math.floor(i / 4)) % 4];
      T.push({ id: id++, l: LABELS[sec][i % LABELS[sec].length] + (i % 3 === 0 ? '' : ' (' + MOIS[Number(day.slice(5, 7)) - 1] + ')'), site, who, st: 'done', sec, due: at(day, 10 + (i % 6)) });
    }
    [[-3, 'Compter les caisses de rouge à la réception', 's1', 'n1', 'done', 'Inventaire', 11], [1, 'Préparer la livraison du Bistro Les Tonneaux', 's1', 'n2', 'todo', 'Livraisons', 9], [2, 'Étiqueter les coffrets cadeaux', 's1', 'n2', 'pending', 'Inventaire', 15],
      [3, 'Visiter la Boutique Cave Sainte-Démo', 's2', 'n3', 'todo', 'Ventes', 14], [-1, 'Envoyer les soumissions', 's2', 'n4', 'todo', 'Ventes', 16], [-2, 'Classer les factures fournisseurs', 's2', 'n4', 'done', 'Administration', 16],
      [5, 'Inventaire de fin d’année', 's1', 'n1', 'todo', 'Inventaire', 9], [4, 'Réparer le chariot élévateur', 's1', '', 'todo', 'Livraisons', 10]]
      .forEach(([off, l, site, who, st, sec, h]) => T.push({ id: id++, l, site, who, st, sec, due: at(D(today, off), h) }));
    const LOG = [], WHOS = ['Direction', 'Hélène Exemple', 'Nina Démonstration'], LG = ['Tâche terminée', 'Tâche créée', 'Horaire modifié', 'Certification renouvelée', 'Bilan de fin de journée reçu'];
    for (let i = 0; i < 90; i++) { const day = D(today, -Math.round(i * SPAN / 90)), ts = wall(day, 8 + (i % 9), (i * 7) % 60); LOG.push({ d: day, t: ('0' + ts.getHours()).slice(-2) + ':00', ts: ts.toISOString(), who: WHOS[i % 3], w: LG[i % 5] + ' — ' + MOIS[Number(day.slice(5, 7)) - 1], a: 'modif', k: '', b: '', f: '' }); }
    const hist = (base) => [0, 1, 2, 3, 4, 5].map((i) => Math.max(30, Math.min(100, base + [-6, 3, 8, -2, 5, 1][i])));
    const doc = {
      v: 1,
      ENT: [{ id: 'e1', n: 'GMO Vins Spiritueux (fictif)', c: 'var(--purple)' }],
      SITES: { s1: { n: 'Entrepôt', ent: 'e1' }, s2: { n: 'Bureau et salle de dégustation', ent: 'e1' } },
      HIST: { n1: hist(82), n2: hist(74), n3: hist(88), n4: hist(70) },
      VOC: { lv: [{ n: 'Groupe', h: 'Regroupe plusieurs entreprises' }, { n: 'Entreprise', h: 'Une activité, une direction' }, { n: 'Site', h: 'Là où l’équipe travaille' }, { n: 'Équipe', h: 'Les personnes d’un site' }],
        postes: ['Responsable entrepôt', 'Livreur', 'Représentante', 'Représentant'], sec: SECS },
      P: [
        { id: 'n1', n: 'Hélène Exemple', role: 'Responsable entrepôt', site: 's1', boss: '', c: 'var(--purple)' },
        { id: 'n2', n: 'Marc Fictif', role: 'Livreur', site: 's1', boss: 'n1', c: 'var(--purple)' },
        { id: 'n3', n: 'Nina Démonstration', role: 'Représentante', site: 's2', boss: '', c: 'var(--purple)' },
        { id: 'n4', n: 'Olivier Test', role: 'Représentant', site: 's2', boss: 'n3', c: 'var(--purple)' },
      ],
      T, OB: [],
      PERM: { resp: { create: 1, check: 1, reassign: 1, validate: 1, obj: 1 }, act: { create: 1, check: 1, reassign: 0, validate: 0, obj: 0 }, vis: { create: 0, check: 1, reassign: 0, validate: 0, obj: 0 } },
      CERT: [{ p: 'n1', n: 'Permis de cariste (exemple)', exp: D(today, 40), freq: 12 }, { p: 'n2', n: 'Transport de marchandises (exemple)', exp: D(today, 200), freq: 24 }, { p: 'n3', n: 'Service responsable d’alcool (exemple)', exp: D(today, -10), freq: 12 }],
      ESC: { grp: 1, lv: {} },
      PLAN: { n1: ['M', 'M', 'M', 'M', 'M', 'R', 'R'], n2: ['M', 'M', 'S', 'M', 'M', 'R', 'R'], n3: ['M', 'M', 'M', 'M', 'R', 'R', 'R'], n4: ['S', 'S', 'M', 'M', 'M', 'R', 'R'] },
      NOTIF: { on: {}, hrs: {} }, BIL: {},
      PROD: [{ id: 'pr1', n: 'Rouge Côtes du Rhône (fictif)', p: 21.5 }, { id: 'pr2', n: 'Blanc d’Alsace (fictif)', p: 19.8 }, { id: 'pr3', n: 'Gin artisanal (fictif)', p: 59 }],
      REC: [], ABS: {}, THR: 0, THL: [{ n: 'Dès le retard', h: 0 }, { n: 'Après 1 h de retard', h: 1 }, { n: 'Après 2 h de retard', h: 2 }], LOG, heritier: '',
    };
    failHere('team');
    const r = management.put(userId, aid, doc, 0, userId);
    if (!r.ok) throw new Error(r.error);
  });

  // ================= 7) PATRIMOINE =================
  let patIds = null;
  if (patState === 'owner') skip('patrimoine', 'le profil a déjà ses propres comptes');
  else if (patState === 'seed') skip('patrimoine (comptes et dettes)', 'déjà rempli par un passage précédent (l’historique mensuel est complété)');
  else patIds = step('patrimoine', () => {
    const add = (a) => pat.addAccount(userId, a, 'manuel').id;
    const ids = {
      cheque: add({ name: 'Compte chèques — Banque Fictive', kind: 'bank', valueCents: 842000 }),
      epargne: add({ name: 'Épargne — Banque Fictive', kind: 'bank', valueCents: 2150000 }),
      reer: add({ name: 'REER — Placement équilibré (fictif)', kind: 'invest', valueCents: 3875000, place: 'reer', sector: 'finance' }),
      actions: add({ name: 'Actions — Société Exemple inc.', kind: 'actions', qty: 120, valueCents: 1260000, sector: 'technologie', place: 'celi' }),
      or: add({ name: 'Or — lingotins de 1 oz', kind: 'or', qty: 3, valueCents: 1020000 }),
      cash: add({ name: 'Cash — coffre (exemple)', kind: 'cash', valueCents: 150000 }),
      crypto: add({ name: 'Bitcoin (fictif)', kind: 'crypto', qty: 0.05, valueCents: 520000 }),
      condo: add({ name: 'Condo — 000, rue Fictive', kind: 'immobilier', valueCents: 41000000, purchaseCents: 33500000, purchasedAt: '2019-06-14', note: '000, rue Fictive, Ville-Exemple', sector: 'immobilier' }),
    };
    pat.addDebt(userId, { name: 'Hypothèque (exemple)', kind: 'hypotheque', balanceCents: 28900000 });
    pat.addDebt(userId, { name: 'Carte de crédit (exemple)', kind: 'carte', balanceCents: 126000 });
    return ids;
  });

  // ================= 8) COMMUNAUTÉ : publications étalées sur l'année =================
  let friends = null;
  if (comState === 'owner') skip('communauté', 'le profil a déjà ses propres abonnements ou publications');
  else step('communauté', () => {
    const pin = makePinRecord(randomUUID());
    const F = [['Élise', 'Exemple-GMO', 'gmo-demo-1@exemple.test', '+15555550101'], ['Marc', 'Fictif-GMO', 'gmo-demo-2@exemple.test', '+15555550102'], ['Nina', 'Démo-GMO', 'gmo-demo-3@exemple.test', '+15555550103']];
    const insU = db.prepare("INSERT INTO users (id, name, lastName, phone, email, color, createdAt, pin, theme, shareProfile, lang, passwordStrong) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'dark', 1, 'fr', 1)");
    const ids = F.map(([n, l, email, phone], i) => {
      const found = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
      if (found) return found.id;
      const id = randomUUID(); insU.run(id, n, l, phone, email, DARK_PALETTE[(i + 2) % DARK_PALETTE.length], nowIso, pin); createdUsers.push(id); return id;
    });
    friends = ids;
    // Seed déjà passé : on ne complète que ce qui est plus ancien que ses publications (aucun doublon).
    const oldest = comState === 'seed' ? (db.prepare('SELECT MIN(createdAt) m FROM profile_posts WHERE userId = ?').get(userId).m || '9999').slice(0, 10) : '9999';
    if (comState === 'none') {
      const fol = db.prepare("INSERT INTO follows (followerId, followeeId, status, createdAt, respondedAt) VALUES (?, ?, 'accepted', ?, ?)");
      ids.forEach((id, i) => { const t = D(today, -SPAN + 4 + i * 9) + 'T15:00:00.000Z'; fol.run(userId, id, t, t); fol.run(id, userId, t, t); });
    }
    const MINE = ['Arrivage de rouges du Rhône ce matin : l’entrepôt sent bon la cave. (exemple fictif)', 'Belle dégustation chez un client restaurateur hier soir.', 'Rappel à moi-même : l’inventaire du mois approche.', 'Premier salon des vins de l’année : beaucoup de curieux, de bonnes rencontres.',
      'Un nouveau gin artisanal québécois à la carte : les clients l’adorent.', 'Journée de livraisons sous la pluie, mais les caisses sont arrivées au sec.', 'Mon accord préféré de la semaine : un blanc d’Alsace avec un fromage de chèvre.', 'Creux d’été : on en profite pour mettre la cave en ordre.',
      'Rentrée chargée : les restaurants rouvrent leurs cartes d’automne.', 'Le kiosque du salon d’octobre était complet, merci à tous ceux qui sont passés.', 'Commandes des fêtes en cours : mon téléphone ne dérougit pas.', 'Dernière livraison de l’année prévue demain.'];
    const THEIRS = ['Je prépare une soirée accords mets-vins, des suggestions de blancs secs ?', 'Première semaine au marché des producteurs : de bonnes discussions.', 'Nouvelle carte terminée. Merci à ceux qui ont goûté mes brouillons !', 'Mon cours de sommellerie reprend bientôt.',
      'Quelqu’un a déjà essayé un orange wine avec du poulet rôti ?', 'Belle découverte ce week-end : un rouge léger du Beaujolais, à servir frais.', 'Vendanges terminées chez un producteur ami, millésime prometteur.', 'Je cherche un bon verre universel pour la dégustation, vos conseils ?'];
    const post = db.prepare('INSERT INTO profile_posts (userId, body, createdAt) VALUES (?, ?, ?)');
    const posts = [];
    for (let i = 0; i < 34; i++) posts.push([userId, MINE[i % MINE.length] + (i >= MINE.length ? ' (' + MOIS[Number(D(today, -Math.round(i * 10.5)).slice(5, 7)) - 1] + ')' : ''), D(today, -Math.round(i * 10.5 + rnd() * 5))]);
    for (let i = 0; i < 36; i++) posts.push([ids[i % 3], THEIRS[(i * 3 + Math.floor(i / 3)) % THEIRS.length] + (i >= THEIRS.length ? ' (' + MOIS[Number(D(today, -Math.round(i * 9.7)).slice(5, 7)) - 1] + ')' : ''), D(today, -Math.round(i * 9.7 + rnd() * 4))]);
    posts.filter((p) => p[2] >= S && p[2] < oldest).forEach(([u, body, day]) => post.run(u, body, wall(day, 18 + Math.floor(rnd() * 3), 20).toISOString()));
    let gid = (db.prepare("SELECT id FROM communities WHERE ownerId = ? AND name = 'Amateurs de vins et spiritueux (démo)'").get(userId) || {}).id;
    if (!gid) {
      gid = Number(db.prepare('INSERT INTO communities (ownerId, name, topic, sector, priceCents, createdAt) VALUES (?, ?, ?, ?, 0, ?)').run(userId, 'Amateurs de vins et spiritueux (démo)', 'Partager des découvertes, des accords et des adresses (groupe fictif)', 'Travail', wall(D(today, -SPAN + 12), 12, 0).toISOString()).lastInsertRowid);
      const mem = db.prepare('INSERT OR IGNORE INTO community_members (communityId, userId, joinedAt) VALUES (?, ?, ?)');
      mem.run(gid, userId, nowIso); ids.forEach((id) => mem.run(gid, id, nowIso));
    }
    const GP = ['Bienvenue dans le groupe ! Présentez-vous en une phrase et nommez votre dernière belle bouteille.', 'Un blanc du Jura découvert la semaine dernière : noix, pomme verte, très long en bouche.', 'Quelqu’un connaît un bon petit producteur de cidre de glace ?',
      'Idée pour l’été : une dégustation de rosés en terrasse.', 'Quel vin servir avec un homard ? Mes clients me le demandent souvent.', 'Rappel : le salon des vins approche, qui y sera ?', 'Mon coup de coeur du mois : un pinot noir d’Alsace.', 'Merci pour vos conseils, la soirée accords était un succès.'];
    const gp = db.prepare('INSERT INTO community_posts (communityId, userId, body, createdAt) VALUES (?, ?, ?, ?)');
    for (let i = 0; i < 18; i++) { const day = D(today, -Math.round(i * 19 + rnd() * 6)); if (day >= S && day < oldest) gp.run(gid, i % 4 === 0 ? userId : ids[i % 3], GP[i % GP.length] + (i >= GP.length ? ' (' + MOIS[Number(day.slice(5, 7)) - 1] + ')' : ''), wall(day, 20, 5).toISOString()); }
  });

  if (patIds && friends) step('partage de patrimoine', () => {
    pat.setShare(userId, { toUserId: friends[0], level: 'total', consent: true, accountIds: [patIds.cheque, patIds.reer, patIds.actions, patIds.or, patIds.crypto],
      levels: { [patIds.reer]: 'pct', [patIds.actions]: 'pct', [patIds.crypto]: 'pct' }, autoKinds: [] });
  });

  // ---- Valeur nette : UN point par mois sur 12 mois (la courbe monte, la dette baisse) ----
  if (patState !== 'owner') step('valeur nette dans le temps (12 mois)', () => {
    pat.recordPoint(userId);
    const base = patState === 'seed'
      ? db.prepare('SELECT date, assetsCents a, debtsCents d FROM patrimoine_networth_points WHERE userId = ? ORDER BY date ASC LIMIT 1').get(userId)
      : db.prepare('SELECT date, assetsCents a, debtsCents d FROM patrimoine_networth_points WHERE userId = ? ORDER BY date DESC LIMIT 1').get(userId);
    if (!base) return;
    const ins = db.prepare('INSERT OR IGNORE INTO patrimoine_networth_points (userId, date, assetsCents, debtsCents, netCents) VALUES (?, ?, ?, ?, ?)');
    for (let k = 1; k <= 12; k++) {
      const date = k === 12 ? S : monthEnd(monthStart(today, k));
      if (date >= base.date || (patState === 'seed' && date >= D(base.date, -1))) continue;
      const mAgo = patState === 'seed' ? k + diff(base.date, today) / 30 : k, wob = ((k * 7) % 5) * 0.002;
      const a = Math.round(base.a * (1 - 0.018 * mAgo + wob)), d = Math.round(base.d * (1 + 0.0035 * mAgo)); // l'actif monte d'environ 2 % par mois, la dette recule
      ins.run(userId, date, a, d, a - d);
    }
  });

  step('modules du profil', () => {
    const mods = require('./modules'), cur = mods.getModules(userId);
    if (cur && !(cur.capitale && cur.community && cur.profile)) db.prepare('UPDATE users SET modules = ? WHERE id = ?').run(JSON.stringify(Object.assign({}, cur, { capitale: true, community: true, profile: true })), userId);
  });

  // ---- Erreur à mi-parcours : tout ou rien. On défait CE passage (rien d'autre n'est touché) ----
  if (out.errors.length) {
    const del = (sql, ...a) => { try { db.prepare(sql).run(...a); } catch (e) { /* meilleur effort */ } };
    const scoped = (aid) => { // lignes CRÉÉES par ce passage dans une activité réutilisée (rowid postérieur au repère d'avant passage) : jamais un effacement global
      actTables.forEach((t) => { if (maxRow[t] !== null) del('DELETE FROM ' + t + ' WHERE activityId = ? AND rowid > ?', aid, maxRow[t]); });
    };
    createdActs.forEach((id) => { try { require('./scenarios-staging').removeActivity(id); } catch (e) { /* meilleur effort */ } });
    reusedActs.forEach((r) => { scoped(r.aid); del('UPDATE activities SET name = ? WHERE id = ?', r.name, r.aid); if (r.am) del('UPDATE activity_members SET activityType = ?, comptaOn = ?, comptaSet = ?, managementOn = ? WHERE activityId = ? AND userId = ?', r.am.activityType, r.am.comptaOn, r.am.comptaSet, r.am.managementOn, r.aid, userId); });
    if (patState !== 'owner') {
      const keep = new Set(snap.patAcc.map((a) => a.id));
      db.prepare('SELECT id FROM patrimoine_accounts WHERE userId = ?').all(userId).forEach((a) => { if (!keep.has(a.id)) del('DELETE FROM patrimoine_accounts WHERE id = ?', a.id); });
      snap.patAcc.forEach((a) => del('UPDATE patrimoine_accounts SET valueCents = ?, qty = ? WHERE id = ?', a.valueCents, a.qty, a.id));
      if (patState === 'none') { del('DELETE FROM patrimoine_debts WHERE userId = ?', userId); del('DELETE FROM patrimoine_shares WHERE ownerId = ?', userId); }
      db.prepare('SELECT date FROM patrimoine_networth_points WHERE userId = ?').all(userId).forEach((p) => { if (!snap.patPts.has(p.date)) del('DELETE FROM patrimoine_networth_points WHERE userId = ? AND date = ?', userId, p.date); });
    }
    if (comState !== 'owner') {
      del('DELETE FROM follows WHERE id > ? AND (followerId = ? OR followeeId = ?)', snap.maxFollow, userId, userId); del('DELETE FROM profile_posts WHERE id > ? AND userId = ?', snap.maxPost, userId);
      del('DELETE FROM communities WHERE id > ? AND ownerId = ?', snap.maxGroup, userId); del('DELETE FROM community_posts WHERE id > ? AND userId = ?', snap.maxGPost, userId);
      createdUsers.forEach((id) => del('DELETE FROM users WHERE id = ?', id));
    }
    if (!snap.prefs) del('DELETE FROM capitale_prefs WHERE userId = ?', userId);
    del('UPDATE users SET modules = ? WHERE id = ?', snap.modules === undefined ? null : snap.modules, userId);
    out.rolledBack = true;
  }
  return out;
}

// Les 3 profils fictifs `gmo-demo-N@exemple.test` (et leurs publications, par cascade) ne servent qu'au profil GMO : quand celui-ci n'existe plus, on les retire avec la suppression de compte
// existante (deleteAccountData, appelée telle quelle : accountdeletion.js n'est pas modifié). Staging seulement ; jamais un autre courriel.
function cleanupFakes(db) {
  const rows = db.prepare('SELECT * FROM users WHERE email LIKE ?').all(FAKE_LIKE);
  if (!rows.length) return 0;
  const { deleteAccountData } = require('./accountdeletion');
  let n = 0; rows.forEach((u) => { try { deleteAccountData(u); n += 1; } catch (e) { console.error('[gmo-demo] nettoyage d’un profil fictif :', e.message); } });
  return n;
}

// Passage complet d'un profil connu (démarrage, minuteur, script, tests). `force` ignore le drapeau (base temporaire seulement, vérifié par l'appelant).
function seedGmoAn(db, userId, opts) {
  opts = opts || {};
  db.exec('CREATE TABLE IF NOT EXISTS migration_flags (name TEXT PRIMARY KEY, doneAt TEXT NOT NULL)');
  if (!opts.force && db.prepare('SELECT 1 FROM migration_flags WHERE name = ?').get(FLAG2)) return { skipped: 'déjà fait' };
  const sync = db.prepare('PRAGMA synchronous').get(), prev = sync ? Object.values(sync)[0] : 2; // écritures groupées : pas de synchronisation disque à chaque ligne pendant le passage
  const t0 = Date.now();
  let out;
  try { db.exec('PRAGMA synchronous = OFF'); out = run(db, userId); } finally { try { db.exec('PRAGMA synchronous = ' + Number(prev)); } catch (e) { /* ignoré */ } }
  out.ms = Date.now() - t0;
  if (out.rolledBack) { console.log('[gmo-demo] échec du remplissage : défait, nouvelle tentative possible.'); return out; }
  db.prepare('INSERT OR REPLACE INTO migration_flags (name, doneAt) VALUES (?, ?)').run(FLAG2, new Date().toISOString());
  console.log('[gmo-demo] remplissage terminé : ' + out.done.length + ' bloc(s) faits, ' + out.skipped.length + ' ignoré(s), ' + out.errors.length + ' erreur(s) (' + out.ms + ' ms).');
  return out;
}

module.exports = { seedGmoAn, cleanupFakes, FLAG2, run };
