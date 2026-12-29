// Profil de test « GMO Vins Spiritueux » (staging) : remplit TOUS les modules (hors Trade) de données FICTIVES pour que l'on puisse tester les fonctionnalités.
// Scénario : une petite société de négoce de vins et spiritueux + la vie de son propriétaire (sommelier le soir, sport). Tout est visiblement inventé : noms
// de personnes et d'entreprises fictifs, courriels en @exemple.test, numéros de taxe bidon (000000000RT0001). Aucun envoi (courriel, SMS, notification), aucun
// appel externe, aucune dépense. NE TOUCHE JAMAIS à Trade (server/lib/trade2/*).
//
// IDENTIFICATION : le profil visé est celui dont le courriel (users.email, stocké EN CLAIR), en minuscules et sans espaces, a pour SHA-256 EMAIL_SHA. Le courriel
// n'est écrit nulle part dans le dépôt, seulement son empreinte. Aucun profil correspondant : rien n'est fait (une ligne de journal, sans identifiant).
// GARDES : staging seulement (RAILWAY_ENVIRONMENT_NAME === 'staging') ; jamais en production, jamais en local. L'empreinte peut être remplacée par NOESIS_TEST_GMO_SHA
// UNIQUEMENT quand NODE_ENV === 'test' (tests) : lue nulle part ailleurs.
// 29 déc. 2026 : au démarrage et par le minuteur, c'est désormais seed-gmo-an.js (un an de données, drapeau `gmo-demo-v2`) qui tourne ; ce fichier garde le passage v1 (3 mois) pour le script manuel.
// IDEMPOTENT : un drapeau `gmo-demo-v1` (table existante migration_flags) empêche tout second remplissage. Un module où le profil a déjà ses propres données n'est pas
// rempli (jamais écrasé ni dupliqué) : activités, communauté et patrimoine sont testés séparément ; tout le reste dépend des activités créées ici.
// Dates RELATIVES à aujourd'hui (fuseau America/Toronto) : 3 derniers mois, mois précédents verrouillés (compta), mois courant ouvert.
// Fiche : docs/produit/seed-gmo-demo.md. Script manuel (base temporaire) : scripts/seed-gmo.js.
const crypto = require('crypto');
const { randomUUID } = crypto;

const EMAIL_SHA = 'a81549475bac67b14463bf521cc01d8bc6f727909aa237802dec59ad752ca4e6';
const FLAG = 'gmo-demo-v1';
const TZ = 'America/Toronto';
const TAX_TPS = '000000000RT0001', TAX_TVQ = '0000000000TQ0001'; // numéros de taxe bidon

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
function targetSha() {
  const o = process.env.NOESIS_TEST_GMO_SHA;
  return process.env.NODE_ENV === 'test' && /^[0-9a-f]{64}$/.test(o || '') ? o : EMAIL_SHA;
}
const isStaging = () => process.env.RAILWAY_ENVIRONMENT_NAME === 'staging';

// ---- Dates (chaînes AAAA-MM-JJ, calculées en UTC : aucun fuseau en jeu) ----
const D = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = (day) => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 = lundi
const monthStart = (day, back) => { const d = new Date(day.slice(0, 7) + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 10); };
const monthEnd = (ms) => { const d = new Date(ms + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
function tzOffsetMs(t) {
  const p = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(t)).forEach((x) => { p[x.type] = Number(x.value); });
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}
// Heure murale (Toronto) -> instant.
function wall(day, h, mi) {
  const [y, m, d] = day.split('-').map(Number), want = Date.UTC(y, m - 1, d, h, mi || 0);
  let t = want; for (let i = 0; i < 3; i++) t = want - tzOffsetMs(t);
  return new Date(t);
}
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------------------------------------------------------------------------------------
function run(db, userId) {
  const c = require('./compta'), f = require('./compta-factures'), bud = require('./compta-budget'), ver = require('./compta-versements');
  const cap = require('./capitale'), sal = require('./capitale-salarie'), paie = require('./capitale-paie'), pat = require('./patrimoine');
  const goals = require('./goals'), goalstasks = require('./goalstasks'), subprojects = require('./subprojects'), management = require('./management');
  const { isoDateOf, dayNameOf } = require('./dates');
  const { validActivityColor } = require('./activitycolors');
  const { DARK_PALETTE } = require('../../public/theme-palette.js');
  const { makePinRecord } = require('./auth');

  const today = c.today(), now = new Date(), nowIso = now.toISOString(), rnd = mulberry(20261228);
  const out = { done: [], skipped: [], errors: [] };
  const createdUsers = [];
  const failHere = (n) => { if (process.env.NODE_ENV === 'test' && process.env.NOESIS_TEST_GMO_FAIL === n) throw new Error('échec simulé (test)'); };
  const step = (name, fn) => { try { const r = fn(); out.done.push(name); return r; } catch (e) { out.errors.push(name + ' : ' + (e && e.message)); console.error('[gmo-demo] ' + name + ' :', e && e.message); return null; } };
  const has = (sql, ...a) => !!db.prepare(sql).get(...a);
  const M0 = monthStart(today, 0), M1 = monthStart(today, 1), M2 = monthStart(today, 2);
  const inMonth = (ms, d) => { const day = D(ms, d - 1), end = monthEnd(ms); const x = day > end ? end : day; return x > today ? today : x; }; // jour d du mois, jamais dans le futur

  // ================= 1) ACTIVITÉS, TYPES, PÔLES ET SECTEURS =================
  // Ce que le profil possède DÉJÀ (relevé avant toute écriture : la validation des paies alimente le patrimoine).
  const hasAct = has('SELECT 1 FROM activity_members WHERE userId = ?', userId);
  const hasPat = has('SELECT 1 FROM patrimoine_accounts WHERE userId = ?', userId) || has('SELECT 1 FROM patrimoine_debts WHERE userId = ?', userId);
  const hasCom = has('SELECT 1 FROM follows WHERE followerId = ? OR followeeId = ?', userId, userId) || has('SELECT 1 FROM profile_posts WHERE userId = ?', userId) || has('SELECT 1 FROM communities WHERE ownerId = ?', userId);
  let A = null;
  if (hasAct) out.skipped.push('activités et tout ce qui en dépend (le profil a déjà des activités)');
  else A = step('activités', () => {
    const mk = (name, type, colorIdx) => {
      const aid = Number(db.prepare('INSERT INTO activities (name, requiresNote, active, ownerId, shareToken, createdAt) VALUES (?, 0, 1, ?, ?, ?)').run(name, userId, randomUUID(), nowIso).lastInsertRowid);
      db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(aid, userId, validActivityColor(DARK_PALETTE[colorIdx % DARK_PALETTE.length]), nowIso);
      db.prepare('UPDATE activity_members SET activityType = ?, comptaOn = ?, comptaSet = 1 WHERE activityId = ? AND userId = ?').run(type, type === 'projet' ? 1 : 0, aid, userId);
      if (type === 'salarie') cap.enablePaid(userId, aid, TZ);
      return aid;
    };
    const gmo = mk('GMO Vins Spiritueux', 'projet', 1), somm = mk('Sommelier — Restaurant Le Cellier', 'salarie', 4), perso = mk('Perso', 'perso', 7);
    db.prepare('UPDATE activity_members SET managementOn = CASE WHEN activityId = ? THEN 1 ELSE 0 END WHERE userId = ? AND activityId IN (?, ?, ?)').run(gmo, userId, gmo, somm, perso); // Team seulement pour GMO
    const tree = {
      [gmo]: [['Achats et fournisseurs', ['Vins', 'Spiritueux']], ['Ventes et clients', ['Restaurants', 'Boutiques']], ['Administration', []]],
      [somm]: [['Service', ['Service du soir', 'Dégustations']], ['Formation', []]],
      [perso]: [['Santé', ['Sport']], ['Maison', []]],
    };
    const K = {}; // « activité|libellé » -> clé de pôle ou de secteur
    Object.keys(tree).forEach((aid) => {
      tree[aid].forEach(([pole]) => goals.addCategory(Number(aid), pole));
      const poles = goals.categoriesForActivity(Number(aid));
      tree[aid].forEach(([pole, secs]) => {
        const p = poles.find((x) => x.label === pole);
        K[aid + '|' + pole] = p.key;
        secs.forEach((s) => goals.addCategory(Number(aid), s, p.key));
        goals.secteursForPole(Number(aid), p.key).forEach((s) => { K[aid + '|' + s.label] = s.key; });
      });
    });
    return { gmo, somm, perso, K, tree };
  });

  // ================= 2) CHRONO / TEMPS (8 semaines) =================
  if (A) step('temps', () => {
    const { gmo, somm, perso, K } = A;
    const ins = db.prepare('INSERT INTO time_entries (userId, activityId, note, startTime, endTime, durationSeconds, isoDate, dayOfWeek, goalCategory) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const add = (aid, leaf, day, h, mi, minutes, note) => {
      const s = wall(day, h, mi), e = new Date(s.getTime() + minutes * 60000);
      if (e.getTime() > now.getTime()) return; // jamais dans le futur
      ins.run(userId, aid, note, s.toISOString(), e.toISOString(), minutes * 60, isoDateOf(s, TZ), dayNameOf(s, TZ), K[aid + '|' + leaf]);
    };
    const NOTES = {
      service: ['Service du soir — salle principale', 'Service du soir — terrasse fermée, menu dégustation', 'Service du soir — soirée privée', 'Service du soir — accords mets-vins', 'Service du soir — complet'],
      inv: ['Inventaire de l’entrepôt', 'Comptage des caisses de rouge', 'Mise à jour des quantités en stock'],
      visite: ['Visite chez un fournisseur (fictif)', 'Dégustation d’échantillons chez le fournisseur', 'Visite de la cave du fournisseur'],
      vente: ['Visite de clients restaurants', 'Dégustation chez un client', 'Présentation de la carte des fêtes'],
      admin: ['Rapprochement bancaire et factures', 'Facturation des clients', 'Commandes fournisseurs'],
      liv: ['Livraisons de la semaine', 'Livraison aux boutiques'],
    };
    const nth = (a, i) => a[i % a.length];
    for (let k = 56; k >= 0; k--) {
      const day = D(today, -k), w = dow(day), wk = Math.floor(k / 7);
      // Sommelier (salarié) : mardi à samedi, le soir ; plus long le week-end.
      if (w >= 1 && w <= 5) add(somm, 'Service du soir', day, 17, 0, [330, 360, 390, 450, 480][w - 1] + (rnd() < 0.3 ? 30 : 0), nth(NOTES.service, k + w));
      if (w === 6 && wk % 2 === 0) add(somm, 'Dégustations', day, 14, 0, 210, 'Dégustation privée — vins d’Alsace');
      if (w === 0 && wk % 3 === 1) add(somm, 'Formation', day, 19, 0, 90, 'Cours de sommellerie (exemple)');
      // GMO : en journée.
      if (w === 0) add(gmo, 'Vins', day, 9, 0, 200, nth(NOTES.inv, wk));
      if (w === 1 && wk % 2 === 0) add(gmo, 'Spiritueux', day, 10, 0, 240, nth(NOTES.visite, wk));
      if (w === 2) add(gmo, 'Restaurants', day, 13, 0, 180, nth(NOTES.vente, wk));
      if (w === 3) add(gmo, 'Administration', day, 9, 30, 150, nth(NOTES.admin, wk));
      if (w === 4) add(gmo, 'Boutiques', day, 10, 0, 180, nth(NOTES.liv, wk));
      if (w === 5 && wk === 3) add(gmo, 'Boutiques', day, 10, 0, 360, 'Salon des vins — kiosque (exemple)');
      // Perso : sport et maison.
      if (w === 0 || w === 2 || w === 4) add(perso, 'Sport', day, 6, 30, 55 + Math.floor(rnd() * 20), w === 2 ? 'Musculation' : 'Course');
      if (w === 6) add(perso, 'Sport', day, 10, 0, 90, 'Sortie à vélo');
      if (w === 6 && wk % 2 === 1) add(perso, 'Maison', day, 15, 30, 80, 'Rangement et courses');
    }
  });

  // ================= 3) OBJECTIFS ET TÂCHES =================
  if (A) step('objectifs et tâches', () => {
    const { K, tree } = A;
    const LEAF_TASKS = {
      'Vins': ['Commander les rouges du Rhône (Domaine du Vallon)', 'Valider le prix des blancs d’Alsace', 'Goûter les échantillons de Bourgogne', 'Planifier l’arrivage de décembre', 'Mettre à jour la fiche des cépages', 'Relancer le fournisseur pour le bon de commande'],
      'Spiritueux': ['Commander le gin artisanal', 'Négocier le prix du whisky single malt', 'Vérifier le permis d’importation (exemple)', 'Comparer deux fournisseurs de rhum', 'Photographier les nouvelles bouteilles', 'Planifier la dégustation de spiritueux'],
      'Restaurants': ['Appeler le Bistro Les Tonneaux pour la carte d’hiver', 'Envoyer la soumission au Traiteur Soirée Démo', 'Rappel de paiement — Hôtel Fictif Mont-Royal', 'Préparer la dégustation chez La Table Exemple', 'Livrer la commande de la semaine', 'Mettre à jour la liste de prix'],
      'Boutiques': ['Visiter la Boutique Cave Sainte-Démo', 'Rappel de paiement — Épicerie fine Bonne-Bouteille', 'Préparer l’étalage des fêtes', 'Proposer un coffret cadeau', 'Compter les caisses en consigne', 'Envoyer le catalogue de janvier'],
      'Administration': ['Rapprocher le compte bancaire', 'Remettre la TPS/TVQ du trimestre', 'Classer les factures fournisseurs', 'Préparer le budget de janvier', 'Renouveler l’assurance de l’entrepôt', 'Inscrire le kiosque au salon des vins'],
      'Service du soir': ['Préparer la carte des vins du week-end', 'Faire l’inventaire de la cave du restaurant', 'Former le nouveau serveur aux accords mets-vins', 'Commander les verres à dégustation', 'Mettre à jour les fiches de service'],
      'Dégustations': ['Organiser la dégustation de décembre', 'Écrire les notes de dégustation', 'Confirmer les invités', 'Choisir six vins pour le menu accords'],
      'Formation': ['Réviser le chapitre sur la Bourgogne', 'Faire les cartes mémoire sur les cépages', 'Passer l’examen blanc', 'Lire un livre sur les spiritueux'],
      'Sport': ['Sortie longue de 10 km', 'Séance de musculation', 'Étirements de 20 minutes', 'Intervalles sur piste'],
      'Maison': ['Payer la facture d’électricité', 'Ranger le garage', 'Planifier les repas de la semaine', 'Appeler le plombier'],
    };
    const PERIOD_GOALS = {
      'Vins': ['Renouveler la sélection d’automne', 'Négocier les prix des fêtes', 'Commander les vins du temps des fêtes', 'Inventaire de fin d’année'],
      'Spiritueux': ['Ajouter trois spiritueux québécois', 'Valider les permis', 'Offre de coffrets cadeaux', 'Choisir la gamme de janvier'],
      'Restaurants': ['Signer deux nouveaux restaurants', 'Cartes d’hiver chez les clients', 'Tournée des fêtes', 'Bilan des ventes restaurants'],
      'Boutiques': ['Placer la gamme chez trois boutiques', 'Étalages des fêtes', 'Coffrets cadeaux en boutique', 'Réassort de janvier'],
      'Administration': ['Mettre la comptabilité à jour', 'Déclaration de taxes', 'Budget du trimestre', 'Clôture de l’année (exemple)'],
      'Service du soir': ['Mémoriser la nouvelle carte', 'Soirées complètes sans erreur', 'Accords des fêtes', 'Bilan de l’automne'],
      'Dégustations': ['Une dégustation privée par mois', 'Dégustation des fêtes', 'Notes de dégustation à jour', 'Programme de janvier'],
      'Formation': ['Terminer le module Bourgogne', 'Examen blanc', 'Révision des cépages', 'Inscription à l’examen'],
      'Sport': ['Courir 3 fois par semaine', 'Tenir 12 séances de musculation', 'Préparer un 10 km', 'Reprise de janvier'],
      'Maison': ['Rangement du garage', 'Budget familial à jour', 'Préparer les fêtes', 'Planifier les vacances'],
    };
    // Feuilles : secteurs, ou pôle sans secteur. Pour chaque activité, la clé de la feuille.
    const leaves = [];
    Object.keys(tree).forEach((aid) => tree[aid].forEach(([pole, secs]) => { (secs.length ? secs : [pole]).forEach((l) => leaves.push({ aid: Number(aid), label: l, key: K[aid + '|' + l] })); }));
    const todayMonday = goals.mostRecentMonday(today);
    const insWeekly = db.prepare('INSERT INTO goal_weekly (periodId, weekIndex, text, estimateMinutes, estimateSource, estimateConfidence, status, assignedUserId, createdAt) VALUES (?, ?, ?, ?, \'manual\', 1, NULL, ?, ?)');
    const doneUpd = db.prepare('UPDATE sub_project_items SET done = 1, doneBy = ?, doneAt = ?, goalWeeklyId = ? WHERE id = ?');
    const linkUpd = db.prepare('UPDATE sub_project_items SET goalWeeklyId = ? WHERE id = ?');
    const weekliesDone = [], periodsTouched = new Set();
    let nTasks = 0, nLate = 0;
    leaves.forEach((lf) => {
      // Périodes : la période courante et les trois précédentes + la suivante (texte de l'objectif principal).
      goals.setMainGoal(lf.aid, lf.key, 1, '', '', 0); // crée le plan et la première période (l'ancre du plan se lit ensuite)
      const plan = db.prepare('SELECT startDate FROM activity_goal_plans WHERE activityId = ? AND category = ?').get(lf.aid, lf.key);
      const y0 = Number(plan.startDate.slice(0, 4));
      const pStart = (n) => D(goals.yearAnchor(y0 + Math.floor((n - 1) / 13)), ((n - 1) % 13) * 28);
      let curP = 1; while (pStart(curP + 1) <= today) curP += 1;
      for (let n = Math.max(1, curP - 3); n <= curP + 1; n++) goals.setMainGoal(lf.aid, lf.key, n, PERIOD_GOALS[lf.label][(n + 1) % 4], '', 600);
      const periods = db.prepare('SELECT id, periodNumber, startDate, endDate FROM goal_periods WHERE activityId = ? AND category = ? ORDER BY periodNumber').all(lf.aid, lf.key);
      const { subProject, section } = goalstasks.ensureCategoryTaskSection(lf.aid, userId, lf.key);
      const labels = LEAF_TASKS[lf.label];
      let li = Math.floor(rnd() * labels.length);
      for (let kw = -7; kw <= 1; kw++) {
        const ws = D(todayMonday, kw * 7), per = periods.find((p) => p.startDate <= ws && ws <= p.endDate);
        if (!per) continue;
        const wi = Math.floor(goals.daysBetween ? goals.daysBetween(per.startDate, ws) / 7 : 0) + 1;
        if (wi < 1 || wi > 4) continue;
        const nT = 2 + (((kw + 10) + lf.key.length) % 2);
        const wid = Number(insWeekly.run(per.id, wi, labels[(li + 1) % labels.length], 120 + 30 * nT, userId, nowIso).lastInsertRowid);
        periodsTouched.add(per.id);
        for (let t = 0; t < nT; t++) {
          const label = labels[li++ % labels.length];
          const due = D(ws, [0, 1, 2, 3, 4, 5][Math.floor(rnd() * 6)]);
          const item = subprojects.createItem(section, label, { dueDate: due, plannedUserId: userId, noSpellfix: true });
          nTasks++;
          const past = due < today;
          const isDone = kw < 0 ? rnd() < 0.95 : kw === 0 ? (past ? rnd() < 0.9 : due === today && rnd() < 0.3) : false;
          if (isDone) doneUpd.run(userId, wall(D(due, rnd() < 0.2 ? -1 : 0), 9 + Math.floor(rnd() * 8), 15).toISOString(), wid, item.id);
          else { linkUpd.run(wid, item.id); if (past) nLate++; }
        }
        if (ws <= today) weekliesDone.push(wid);
      }
    });
    weekliesDone.forEach((wid) => { try { goals.recomputeWeeklyStatus(wid); } catch (e) { /* jamais bloquant */ } });
    periodsTouched.forEach((pid) => { try { goals.recomputePeriodStatus(pid); } catch (e) { /* jamais bloquant */ } });
    // Quelques tâches « hors objectif » nommées, une déjà en retard de plusieurs semaines.
    const loose = [['Vins', 'Appeler le Domaine du Vallon au sujet de l’arrivage retardé', -12, false], ['Restaurants', 'Rappel de paiement — Hôtel Fictif Mont-Royal (2e avis)', -5, false], ['Administration', 'Envoyer les relevés au comptable (exemple)', 6, false], ['Boutiques', 'Préparer le salon des vins de février', 21, false]];
    loose.forEach(([leaf, label, off]) => {
      const lf = leaves.find((x) => x.label === leaf && x.aid === A.gmo);
      const { section } = goalstasks.ensureCategoryTaskSection(lf.aid, userId, lf.key);
      subprojects.createItem(section, label, { dueDate: D(today, off), plannedUserId: userId, noSpellfix: true }); nTasks++;
    });
    // Objectifs de l’arbre (page 1 / 2) : quelques objectifs avec étapes, par activité.
    const objectifs = require('./objectifs');
    const mk = (activityId, title, s, e, parentId) => {
      const days = e - s, weeks = Math.max(1, Math.round(days / 7));
      const r = objectifs.creer(userId, { title, activityId, startDate: D(today, s), endDate: D(today, e), unit: 'semaines', amount: weeks, periodWeeks: days > 120 ? 4 : 1, weekly: false, parentId, parentRel: parentId ? 'apres' : undefined, description: 'Exemple fictif (GMO)', noBridge: true });
      return r.id;
    };
    const objs = [
      [A.gmo, 'Lancer la gamme de spiritueux québécois', -60, 130, [['Choisir trois distilleries', -60, -20], ['Première commande de test', -20, 30], ['Mise en marché chez les restaurants', 30, 130]]],
      [A.gmo, 'Atteindre dix clients restaurants', -70, 90, [['Liste de prospects', -70, -40], ['Cinq dégustations chez des clients', -40, 40]]],
      [A.somm, 'Obtenir ma certification de sommelier (exemple)', -30, 200, [['Réussir l’examen théorique', -30, 100], ['Examen pratique', 100, 200]]],
      [A.perso, 'Courir un 10 km', -40, 60, [['Courir 5 km sans arrêt', -40, 0], ['Courir 8 km', 0, 40]]],
    ];
    objs.forEach(([aid, title, s, e, kids]) => {
      try { const id = mk(aid, title, s, e, null); kids.forEach(([t, ks, ke]) => { try { mk(aid, t, ks, ke, id); } catch (er) { /* étape refusée : on continue */ } }); } catch (er) { out.errors.push('objectif « ' + title.slice(0, 20) + ' » : ' + er.message); }
    });
    return { nTasks, nLate };
  });

  // ================= 4) CAPITALE : activité Salarié, paies =================
  if (A) step('capitale (salarié, paies)', () => {
    const { somm } = A;
    // Taux et pourboires posés AVANT la première lecture des quarts (saveSettings figerait d'abord les quarts existants au taux 0) ; l'historique des 8 semaines compte (pas de paie rétroactive hors seed).
    db.prepare("UPDATE capitale_activities SET hourlyCents = 2850, tipsOn = 1, tipMode = 'hour', currency = 'CAD', sinceDate = ?, updatedAt = ? WHERE userId = ? AND activityId = ?").run(D(today, -60), nowIso, userId, somm);
    sal.saveSalarie(userId, somm, { overtimeThresholdHours: 32, overtimeMultiplier: 1.5, vacationPct: 4, retenues: [{ name: 'Impôts (estimation, exemple)', pct: 17 }, { name: 'Cotisations (exemple)', pct: 8.5 }] });
    // Pourboires par heure sur chaque quart (400 à 1 150 ¢/h) et un montant exceptionnel (prime) à Noël.
    const shifts = cap.listShifts(userId, { activityId: somm, from: D(today, -60), to: today }).shifts;
    shifts.forEach((s, i) => { cap.saveAmounts(userId, s.timeEntryId, { tipInputCents: 400 + ((i * 137) % 750) }); });
    // Banque d'heures : une entrée, un congé pris, une reprise.
    sal.addBank(userId, somm, { date: D(today, -40), minutes: 240, note: 'Heures accumulées (exemple)' });
    sal.addBank(userId, somm, { date: D(today, -22), minutes: -180, note: 'Congé pris (exemple)' });
    sal.addBank(userId, somm, { date: D(today, -9), minutes: 90, note: 'Reprise de quart' });
    if (!has('SELECT 1 FROM capitale_prefs WHERE userId = ?', userId)) require('./capitale-reglages').savePrefs(userId, { period: 'month' }); // Revenu s'ouvre sur le mois : toujours des données, même un lundi matin
    // Paie aux 2 semaines : échéances à -34, -20 et -6 jours ; les deux premières validées, la troisième à répartir ; le reste est provisoire.
    paie.savePaie(userId, somm, { mode: 'interval', every: 2, unit: 'week', firstDate: D(today, -34) }, today);
    const pend = paie.listPayouts(userId, { status: 'pending' }, today).payouts.filter((p) => typeof p.id === 'number' && p.activityId === somm).sort((a, b) => (a.payDate < b.payDate ? -1 : 1));
    pend.slice(0, 2).forEach((p0) => {
      const p = paie.getPayout(userId, p0.id); // montants relus juste avant : valider la première déplace les quarts de la suivante
      const w = p.totals.wage, t = p.totals.tip, bank = Math.floor(w * 0.85), cash = Math.floor(w * 0.1), lines = [{ kind: 'wage', dest: 'bank', amountCents: bank }, { kind: 'wage', dest: 'cash', amountCents: cash }, { kind: 'wage', dest: 'crypto', amountCents: w - bank - cash }];
      if (t > 0) lines.push({ kind: 'tip', dest: 'cash', amountCents: t });
      if (p.totals.extra > 0) lines.push({ kind: 'extra', dest: 'bank', amountCents: p.totals.extra });
      paie.validate(userId, p.id, { lines }, today);
    });
  });

  // ================= 7) COMPTABILITÉ du projet GMO =================
  let cm = null;
  if (A) cm = step('comptabilité', () => {
    const aid = A.gmo;
    f.setBiz(userId, aid, { name: 'GMO Vins Spiritueux (entreprise fictive)', address: '000, rue Exemple, Ville-Fictive (Québec)  H0H 0H0', email: 'facturation-gmo@exemple.test', tpsNo: TAX_TPS, tvqNo: TAX_TVQ });
    c.addAccount(userId, aid, { number: '6600', name: 'Transport et livraison' });
    c.createOpening(userId, aid, { date: D(M2, -1), lines: [{ account: '1010', amount: 4500000 }, { account: '1200', amount: 2800000 }] });
    const ach = (date, supplier, amount, ref, paidNow, dueOff) => c.createEntry(userId, aid, { type: 'ach', date, supplier, category: '1200', amount, taxMode: 'tpstvq', tpsNo: TAX_TPS, tvqNo: TAX_TVQ, paid: !!paidNow, receipt: false, dueDate: D(date, dueOff === undefined ? 30 : dueOff), supplierRef: ref });
    const chg = (date, supplier, category, amount, taxMode, paid, dueOff) => c.createEntry(userId, aid, { type: 'chg', date, supplier, category, amount, taxMode, tpsNo: taxMode === 'exonere' ? '' : TAX_TPS, tvqNo: taxMode === 'exonere' ? '' : TAX_TVQ, paid: !!paid, receipt: false, dueDate: D(date, dueOff === undefined ? 15 : dueOff), supplierRef: '' });
    // Achats de vins et spiritueux (fournisseurs fictifs).
    const a1 = ach(inMonth(M2, 6), 'Domaine du Vallon (fictif)', 1120000, 'DV-0412', true);
    const a2 = ach(inMonth(M2, 18), 'Cave Distribution Exemple inc.', 860000, 'CD-3321', false);
    const a3 = ach(inMonth(M1, 4), 'Spiritueux Nordiques Démo ltée', 1450000, 'SN-1180', false);
    ach(inMonth(M1, 19), 'Importations Bellevue (fictif)', 980000, 'IB-0775', true);
    ach(inMonth(M0, 3), 'Domaine du Vallon (fictif)', 1320000, 'DV-0498', false, 30); // à payer (échéance à venir)
    ach(inMonth(M0, 10), 'Brasserie Artisanale Test', 410000, 'BA-0090', false, 12); // en retard
    c.pay(userId, aid, a2.id, inMonth(M1, 10));
    c.pay(userId, aid, a3.id, inMonth(M1, 28));
    void a1;
    // Charges : loyer d'entrepôt, assurance, énergie, transport (le dernier transport reste à payer).
    [M2, M1, M0].forEach((m, i) => {
      chg(inMonth(m, 1), 'Entrepôts Fictifs inc. (loyer)', '6100', 185000, 'tpstvq', true);
      chg(inMonth(m, 5), 'Assurances Démo ltée', '6300', 21500, 'exonere', true);
      chg(inMonth(m, 12), 'Énergie Exemple (électricité)', '6200', [38200, 41500, 44900][i], 'tpstvq', true);
      chg(inMonth(m, 9), 'Transport Express Démo', '6600', [72000, 85500, 69000][i], 'tpstvq', true);
      chg(inMonth(m, 24), 'Transport Express Démo', '6600', [93500, 118000, 98000][i], 'tpstvq', i < 2, 15);
    });
    // Clients, factures, soumissions.
    const cl = {};
    [['bistro', 'Bistro Les Tonneaux (fictif)', 'achats-bistro@exemple.test'], ['table', 'Restaurant La Table Exemple', 'achats-table@exemple.test'], ['boutique', 'Boutique Cave Sainte-Démo', 'achats-cave@exemple.test'],
      ['hotel', 'Hôtel Fictif Mont-Royal', 'achats-hotel@exemple.test'], ['epicerie', 'Épicerie fine Bonne-Bouteille (exemple)', 'achats-epicerie@exemple.test'], ['traiteur', 'Traiteur Soirée Démo inc.', 'achats-traiteur@exemple.test']]
      .forEach(([k, name, email]) => { cl[k] = f.createClient(userId, aid, { name, address: '000, rue Fictive\nVille-Exemple (Québec)  H0H 0H0', email, taxNo: TAX_TPS }).id; });
    const L = (description, qty, unit) => ({ description, qtyMilli: Math.round(qty * 1000), unitCents: unit });
    const doc = (kind, client, date, dueOff, lines, notes) => f.createDoc(userId, aid, kind, { clientId: cl[client], date, dueDate: D(date, dueOff), taxMode: 'tpstvq', notes: notes || '', lines });
    const issue = (client, date, dueOff, lines, notes) => f.issue(userId, aid, doc('inv', client, date, dueOff, lines, notes).id);
    const i1 = issue('bistro', inMonth(M2, 12), 30, [L('Rouge Côtes du Rhône (fictif), caisse de 12', 6, 21500), L('Blanc d’Alsace (fictif), caisse de 12', 4, 19800)]);
    const i2 = issue('table', inMonth(M2, 22), 30, [L('Rouge de Bordeaux (fictif), caisse de 12', 10, 22000), L('Whisky single malt (fictif), 750 ml', 12, 6800)]);
    const i3 = issue('boutique', inMonth(M1, 5), 30, [L('Assortiment de vins (fictif), caisse de 12', 20, 18500)]);
    const i4 = issue('hotel', inMonth(M1, 24), 20, [L('Vin mousseux (fictif), caisse de 12', 15, 24000), L('Champagne brut (fictif), 750 ml', 24, 5400)]);
    const i5 = issue('epicerie', inMonth(M1, 28), 30, [L('Rouge du Languedoc (fictif), caisse de 12', 8, 17500), L('Rhum ambré (fictif), 750 ml', 12, 6200)]);
    issue('traiteur', D(today, -10), 30, [L('Vin blanc de service (fictif), caisse de 12', 12, 19000)]);
    issue('bistro', D(today, -5), 30, [L('Gin artisanal (fictif), 750 ml', 18, 5900)]);
    const iCancel = issue('table', D(today, -9), 30, [L('Rouge de Toscane (fictif), caisse de 12', 6, 21000)], 'Erreur de quantité : annulée et remplacée (exemple)');
    f.markPaid(userId, aid, i1.id, inMonth(M2, 28));
    f.markPaid(userId, aid, i2.id, inMonth(M1, 20));
    f.markPaid(userId, aid, i3.id, inMonth(M1, 15));
    f.markPaid(userId, aid, i5.id, inMonth(M0, 10), Math.round(i5.total / 2)); // paiement partiel
    void i4;
    f.cancelInvoice(userId, aid, iCancel.id);
    doc('inv', 'hotel', today, 30, [L('Vin mousseux (fictif), caisse de 12', 10, 24000)], 'Brouillon (exemple)'); // brouillon 1
    // Soumissions : envoyée, acceptée (-> brouillon de facture = brouillon 2), expirée.
    doc('quo', 'traiteur', D(today, -6), 30, [L('Forfait vins pour réception (fictif)', 1, 380000)]);
    const q2 = doc('quo', 'boutique', D(today, -20), 30, [L('Coffrets cadeaux de fin d’année (fictif)', 40, 6500)]);
    f.quoteToInvoice(userId, aid, q2.id);
    doc('quo', 'table', D(today, -70), 30, [L('Carte de vins d’automne (fictif)', 1, 520000)]);
    // Coût des produits vendus estimé (écritures manuelles équilibrées).
    [[M2, 700000], [M1, 900000]].forEach(([m, amt]) => c.createManual(userId, aid, { date: monthEnd(m), label: 'Coût des produits vendus (estimé)', lines: [{ account: '5000', debit: amt }, { account: '1200', credit: amt }] }));
    // Versements à soi (provisoires dans Capitale).
    ver.create(userId, aid, { date: inMonth(M2, 28), form: 'salaire', amount: 280000, note: 'Salaire du mois' });
    ver.create(userId, aid, { date: inMonth(M1, 15), form: 'avance', amount: 150000, note: 'Remboursement d’avance' });
    ver.create(userId, aid, { date: inMonth(M1, 28), form: 'salaire', amount: 280000, note: 'Salaire du mois' });
    ver.create(userId, aid, { date: inMonth(M1, 29), form: 'dividende', amount: 500000, note: 'Dividende (exemple)' });
    ver.create(userId, aid, { date: inMonth(M0, 15), form: 'salaire', amount: 280000, note: 'Salaire du mois' });
    ver.create(userId, aid, { date: inMonth(M0, 20), form: 'retrait', amount: 100000, note: 'Retrait (exemple)' });
    // Budget par catégorie : trois mois.
    [[M2, 1], [M1, 1.05], [M0, 1.1]].forEach(([m, k]) => bud.saveBudget(userId, aid, m.slice(0, 7), [
      { account: '4000', cents: Math.round(900000 * k) }, { account: '6100', cents: 185000 }, { account: '6200', cents: Math.round(40000 * k) }, { account: '6300', cents: 21500 },
      { account: '6600', cents: Math.round(150000 * k) }, { account: '6500', cents: 280000 }]));
    // Mois précédents verrouillés (le dernier mois reste ouvert).
    c.setLock(userId, aid, M2.slice(0, 7), true);
    c.setLock(userId, aid, M1.slice(0, 7), true);
    return { clients: Object.keys(cl).length };
  });
  void cm;

  // ================= 6) TEAM (Management) =================
  if (A) step('team', () => {
    const aid = A.gmo, at = (day, h) => wall(day, h, 0).toISOString();
    const doc = {
      v: 1,
      ENT: [{ id: 'e1', n: 'GMO Vins Spiritueux (fictif)', c: 'var(--purple)' }],
      SITES: { s1: { n: 'Entrepôt', ent: 'e1' }, s2: { n: 'Bureau et salle de dégustation', ent: 'e1' } },
      HIST: {},
      VOC: { lv: [{ n: 'Groupe', h: 'Regroupe plusieurs entreprises' }, { n: 'Entreprise', h: 'Une activité, une direction' }, { n: 'Site', h: 'Là où l’équipe travaille' }, { n: 'Équipe', h: 'Les personnes d’un site' }],
        postes: ['Responsable entrepôt', 'Livreur', 'Représentante', 'Représentant'], sec: ['Inventaire', 'Livraisons', 'Ventes', 'Administration'] },
      P: [
        { id: 'n1', n: 'Hélène Exemple', role: 'Responsable entrepôt', site: 's1', boss: '', c: 'var(--purple)' },
        { id: 'n2', n: 'Marc Fictif', role: 'Livreur', site: 's1', boss: 'n1', c: 'var(--purple)' },
        { id: 'n3', n: 'Nina Démonstration', role: 'Représentante', site: 's2', boss: '', c: 'var(--purple)' },
        { id: 'n4', n: 'Olivier Test', role: 'Représentant', site: 's2', boss: 'n3', c: 'var(--purple)' },
      ],
      T: [
        { id: 1, l: 'Compter les caisses de rouge à la réception', site: 's1', who: 'n1', st: 'done', sec: 'Inventaire', due: at(D(today, -3), 11) },
        { id: 2, l: 'Préparer la livraison du Bistro Les Tonneaux', site: 's1', who: 'n2', st: 'todo', sec: 'Livraisons', due: at(D(today, 1), 9) },
        { id: 3, l: 'Étiqueter les coffrets cadeaux', site: 's1', who: 'n2', st: 'pending', sec: 'Inventaire', due: at(D(today, 2), 15) },
        { id: 4, l: 'Visiter la Boutique Cave Sainte-Démo', site: 's2', who: 'n3', st: 'todo', sec: 'Ventes', due: at(D(today, 3), 14) },
        { id: 5, l: 'Envoyer les soumissions de janvier', site: 's2', who: 'n4', st: 'todo', sec: 'Ventes', due: at(D(today, -1), 16) },
        { id: 6, l: 'Classer les factures fournisseurs', site: 's2', who: 'n4', st: 'done', sec: 'Administration', due: at(D(today, -2), 16) },
        { id: 7, l: 'Inventaire de fin d’année', site: 's1', who: 'n1', st: 'todo', sec: 'Inventaire', due: at(D(today, 5), 9) },
        { id: 8, l: 'Réparer le chariot élévateur', site: 's1', who: '', st: 'todo', sec: 'Livraisons', due: at(D(today, 4), 10) },
      ],
      OB: [],
      PERM: { resp: { create: 1, check: 1, reassign: 1, validate: 1, obj: 1 }, act: { create: 1, check: 1, reassign: 0, validate: 0, obj: 0 }, vis: { create: 0, check: 1, reassign: 0, validate: 0, obj: 0 } },
      CERT: [{ p: 'n1', n: 'Permis de cariste (exemple)', exp: D(today, 40), freq: 12 }, { p: 'n2', n: 'Transport de marchandises (exemple)', exp: D(today, 200), freq: 24 }, { p: 'n3', n: 'Service responsable d’alcool (exemple)', exp: D(today, -10), freq: 12 }],
      ESC: { grp: 1, lv: {} },
      PLAN: { n1: ['M', 'M', 'M', 'M', 'M', 'R', 'R'], n2: ['M', 'M', 'S', 'M', 'M', 'R', 'R'], n3: ['M', 'M', 'M', 'M', 'R', 'R', 'R'], n4: ['S', 'S', 'M', 'M', 'M', 'R', 'R'] },
      NOTIF: { on: {}, hrs: {} },
      BIL: {},
      PROD: [{ id: 'pr1', n: 'Rouge Côtes du Rhône (fictif)', p: 21.5 }, { id: 'pr2', n: 'Blanc d’Alsace (fictif)', p: 19.8 }, { id: 'pr3', n: 'Gin artisanal (fictif)', p: 59 }],
      REC: [], ABS: {}, THR: 0, THL: [{ n: 'Dès le retard', h: 0 }, { n: 'Après 1 h de retard', h: 1 }, { n: 'Après 2 h de retard', h: 2 }], LOG: [], heritier: '',
    };
    failHere('team');
    const r = management.put(userId, aid, doc, 0, userId);
    if (!r.ok) throw new Error(r.error);
  });

  // ================= PATRIMOINE (comptes et actifs, dettes, partage) =================
  let patIds = null;
  if (hasPat) out.skipped.push('patrimoine (le profil a déjà des comptes)');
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

  // ================= 5) COMMUNAUTÉ =================
  let friends = null;
  if (hasCom) out.skipped.push('communauté (le profil a déjà des abonnements ou des publications)');
  else friends = step('communauté', () => {
    const pin = makePinRecord(randomUUID()); // personne ne peut se connecter à ces profils fictifs
    const F = [['Élise', 'Exemple-GMO', 'gmo-demo-1@exemple.test', '+15555550101'], ['Marc', 'Fictif-GMO', 'gmo-demo-2@exemple.test', '+15555550102'], ['Nina', 'Démo-GMO', 'gmo-demo-3@exemple.test', '+15555550103']];
    const insU = db.prepare("INSERT INTO users (id, name, lastName, phone, email, color, createdAt, pin, theme, shareProfile, lang, passwordStrong) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'dark', 1, 'fr', 1)");
    const ids = F.map(([n, l, email, phone], i) => {
      const found = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
      if (found) return found.id;
      const id = randomUUID(); insU.run(id, n, l, phone, email, DARK_PALETTE[(i + 2) % DARK_PALETTE.length], nowIso, pin); createdUsers.push(id); return id;
    });
    const fol = db.prepare("INSERT INTO follows (followerId, followeeId, status, createdAt, respondedAt) VALUES (?, ?, 'accepted', ?, ?)");
    ids.forEach((id, i) => { const t = D(today, -50 + i * 9) + 'T15:00:00.000Z'; fol.run(userId, id, t, t); fol.run(id, userId, t, t); });
    const post = db.prepare('INSERT INTO profile_posts (userId, body, createdAt) VALUES (?, ?, ?)');
    const P = [
      [userId, 'Arrivage de rouges du Rhône ce matin : l’entrepôt sent bon la cave. (exemple fictif)', -9], [userId, 'Belle dégustation chez un client restaurateur hier soir. Les accords avec le gin artisanal ont plu.', -4], [userId, 'Rappel à moi-même : l’inventaire de fin d’année approche.', -1],
      [ids[0], 'Je prépare une soirée accords mets-vins pour les fêtes, des suggestions de blancs secs ?', -7], [ids[1], 'Première semaine au marché des producteurs : beaucoup de curieux, peu d’acheteurs, mais de bonnes discussions.', -5],
      [ids[2], 'Nouvelle carte d’hiver terminée. Merci à ceux qui ont goûté mes brouillons !', -3], [ids[0], 'Mon cours de sommellerie reprend en janvier.', -2],
    ];
    P.forEach(([u, body, off]) => post.run(u, body, wall(D(today, off), 18, 20).toISOString()));
    const gid = Number(db.prepare('INSERT INTO communities (ownerId, name, topic, sector, priceCents, createdAt) VALUES (?, ?, ?, ?, 0, ?)').run(userId, 'Amateurs de vins et spiritueux (démo)', 'Partager des découvertes, des accords et des adresses (groupe fictif)', 'Travail', nowIso).lastInsertRowid);
    const mem = db.prepare('INSERT OR IGNORE INTO community_members (communityId, userId, joinedAt) VALUES (?, ?, ?)');
    mem.run(gid, userId, nowIso); ids.forEach((id) => mem.run(gid, id, nowIso));
    const gp = db.prepare('INSERT INTO community_posts (communityId, userId, body, createdAt) VALUES (?, ?, ?, ?)');
    [[userId, 'Bienvenue dans le groupe ! Présentez-vous en une phrase et nommez votre dernière belle bouteille.', -20], [ids[0], 'Un blanc du Jura découvert la semaine dernière : noix, pomme verte, très long en bouche.', -12], [ids[1], 'Quelqu’un connaît un bon petit producteur de cidre de glace ?', -6]]
      .forEach(([u, body, off]) => gp.run(gid, u, body, wall(D(today, off), 20, 5).toISOString()));
    return ids;
  });

  // Partage de patrimoine avec la première personne liée : niveau par compte, Montant ou Pourcentage.
  if (patIds && friends) step('partage de patrimoine', () => {
    pat.setShare(userId, { toUserId: friends[0], level: 'total', consent: true,
      accountIds: [patIds.cheque, patIds.reer, patIds.actions, patIds.or, patIds.crypto],
      levels: { [patIds.reer]: 'pct', [patIds.actions]: 'pct', [patIds.crypto]: 'pct' }, autoKinds: [] });
  });

  // Historique de la valeur nette (un point par semaine, jamais reconstitué par l'application) pour que le graphique ait de la matière.
  if (patIds) step('valeur nette dans le temps', () => {
    pat.recordPoint(userId);
    const t = db.prepare('SELECT assetsCents a, debtsCents d FROM patrimoine_networth_points WHERE userId = ? ORDER BY date DESC LIMIT 1').get(userId);
    if (!t) return;
    const ins = db.prepare('INSERT OR IGNORE INTO patrimoine_networth_points (userId, date, assetsCents, debtsCents, netCents) VALUES (?, ?, ?, ?, ?)');
    for (let k = 1; k <= 12; k++) { const f2 = 1 - k * 0.006 + ((k * 7) % 5) * 0.002, a = Math.round(t.a * f2), d = Math.round(t.d * (1 + k * 0.0015)); ins.run(userId, D(today, -7 * k), a, d, a - d); }
  });

  // Modules visibles pour ce profil : Capitale, Communauté et Profil allumés (réglage du profil de test, aucune donnée).
  step('modules du profil', () => {
    const mods = require('./modules'), cur = mods.getModules(userId);
    if (cur && !(cur.capitale && cur.community && cur.profile)) db.prepare('UPDATE users SET modules = ? WHERE id = ?').run(JSON.stringify(Object.assign({}, cur, { capitale: true, community: true, profile: true })), userId);
  });
  // Erreur à mi-parcours : tout ou rien. Les modules ont leurs propres transactions (pas d'imbrication possible) : on DÉFAIT ce que ce passage a créé (rien d'autre n'est touché).
  if (out.errors.length) {
    const del = (sql, ...a) => { try { db.prepare(sql).run(...a); } catch (e) { /* meilleur effort */ } };
    if (A) [A.gmo, A.somm, A.perso].forEach((id) => { del('DELETE FROM capitale_shifts WHERE activityId = ?', id); try { require('./scenarios-staging').removeActivity(id); } catch (e) { /* meilleur effort */ } });
    if (!hasPat) { ['patrimoine_accounts', 'patrimoine_debts', 'patrimoine_networth_points'].forEach((t) => del('DELETE FROM ' + t + ' WHERE userId = ?', userId)); del('DELETE FROM patrimoine_shares WHERE ownerId = ?', userId); }
    if (!hasCom) { del('DELETE FROM follows WHERE followerId = ? OR followeeId = ?', userId, userId); del('DELETE FROM profile_posts WHERE userId = ?', userId); del('DELETE FROM communities WHERE ownerId = ?', userId); createdUsers.forEach((id) => del('DELETE FROM users WHERE id = ?', id)); }
    out.rolledBack = true;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Profil visé : empreinte SHA-256 du courriel (minuscules, sans espaces). Renvoie l'id ou null.
function findTargetUserId(db) {
  const want = targetSha();
  const rows = db.prepare("SELECT id, email FROM users WHERE email IS NOT NULL AND email != ''").all();
  const hit = rows.find((r) => sha(String(r.email).toLowerCase().replace(/\s+/g, '')) === want);
  return hit ? hit.id : null;
}

// Appelé au démarrage puis par la nouvelle tentative (startGmoRetry). Staging seulement ; idempotent par drapeau ; rien si le profil n'existe pas ; verrou en mémoire (un seul passage à la fois).
let running = false;
function seedGmoOnStaging(opts) {
  if (!isStaging() || running) return null;
  running = true;
  try {
    const db = require('../db');
    db.exec('CREATE TABLE IF NOT EXISTS migration_flags (name TEXT PRIMARY KEY, doneAt TEXT NOT NULL)');
    // 29 déc. 2026 : le passage « un an de données » (drapeau gmo-demo-v2, seed-gmo-an.js) remplace le passage v1 ; le drapeau v1 reste posé (ou absent) sans effet.
    const an = require('./seed-gmo-an');
    const done = !!db.prepare('SELECT 1 FROM migration_flags WHERE name = ?').get(an.FLAG2);
    const id = findTargetUserId(db);
    if (!id) { // profil absent (jamais créé, ou supprimé) : on retire ses 3 profils fictifs orphelins, jamais autre chose
      const n = opts && opts.quiet ? 0 : an.cleanupFakes(db);
      if (n) console.log('[gmo-demo] profil de démonstration absent : ' + n + ' profil(s) fictif(s) orphelin(s) retiré(s).');
      if (done) return { skipped: 'déjà fait' };
      if (!(opts && opts.quiet)) console.log('[gmo-demo] profil de démonstration absent : rien à remplir (nouvelle tentative toutes les 5 minutes).');
      return { skipped: 'profil absent' };
    }
    if (done) return { skipped: 'déjà fait' };
    return an.seedGmoAn(db, id, {});
  } finally { running = false; }
}

// Nouvelle tentative automatique (staging seulement) : toutes les 5 minutes tant que le drapeau n'est pas posé ; arrêtée dès que le remplissage a eu lieu (ou après 3 échecs). Silencieuse sans profil.
function startGmoRetry() {
  if (!isStaging()) return null;
  const ms = process.env.NODE_ENV === 'test' && Number(process.env.NOESIS_GMO_RETRY_MS) > 0 ? Number(process.env.NOESIS_GMO_RETRY_MS) : 5 * 60 * 1000;
  let fails = 0;
  const timer = setInterval(() => {
    try {
      const r = seedGmoOnStaging({ quiet: true });
      if (r && r.skipped === 'déjà fait') clearInterval(timer);
      else if (r && r.done) { if (r.rolledBack && ++fails >= 3) clearInterval(timer); else if (!r.rolledBack) clearInterval(timer); }
    } catch (e) { if (++fails >= 3) clearInterval(timer); console.error('[gmo-demo]', e.message); }
  }, ms);
  timer.unref();
  return timer;
}

// Remplissage d'un profil connu (script manuel et tests) : même règles ; `force` ignore le drapeau (base temporaire seulement, vérifié par l'appelant).
function seedGmoFor(db, userId, opts) {
  opts = opts || {};
  db.exec('CREATE TABLE IF NOT EXISTS migration_flags (name TEXT PRIMARY KEY, doneAt TEXT NOT NULL)');
  if (!opts.force && db.prepare('SELECT 1 FROM migration_flags WHERE name = ?').get(FLAG)) return { skipped: 'déjà fait' };
  const out = run(db, userId);
  if (out.rolledBack) { console.log('[gmo-demo] échec du remplissage : défait, nouvelle tentative possible.'); return out; }
  db.prepare('INSERT OR REPLACE INTO migration_flags (name, doneAt) VALUES (?, ?)').run(FLAG, new Date().toISOString());
  console.log('[gmo-demo] remplissage terminé : ' + out.done.length + ' bloc(s), ' + out.skipped.length + ' ignoré(s), ' + out.errors.length + ' erreur(s).');
  return out;
}

module.exports = { seedGmoOnStaging, startGmoRetry, seedGmoFor, findTargetUserId, EMAIL_SHA, FLAG };
