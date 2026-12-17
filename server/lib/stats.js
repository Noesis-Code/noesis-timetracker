// Logique des STATISTIQUES personnelles (onglet Statistiques). C'est le
// fichier "de Gaspard" : la Communauté vit désormais dans lib/community.js,
// séparé exprès pour que les deux chantiers ne touchent jamais le même
// fichier en même temps.

const db = require('../db');
const { mondayOf, isoDateOf, dayNameOf, pad2, MONTH_NAMES_FR, zonedMidnight, calendarNow } = require('./dates');
// 17 septembre 2026 (suppression totale des sous-projets, chantier Chrono) :
// nécessaire pour catégoryLabelFor(), qui résout le libellé affichable d'une
// catégorie (active, gelée, ou clé brute en dernier recours) — la même
// fonction que celle utilisée pour le Chrono et l'historique
// (server/lib/entrycategory.js), pour qu'un même rattachement s'affiche
// toujours avec le même libellé partout dans l'app.
const goals = require('./goals');

// Grille des périodes (13 x 4 semaines, semaine 1 = premier lundi de janvier ;
// même grille que les objectifs, goals.yearAnchor). Numéro de semaine (1 à 52)
// et de période (1 à 13) d'un jour ; les jours après la semaine 52 comptent
// pour la semaine 52.
function gridInfo(iso) {
  const gs = goals.yearGridStart(iso);
  const t = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  let week = Math.floor(Math.round((t(iso) - t(gs)) / 86400000) / 7) + 1;
  if (week > 52) week = 52;
  if (week < 1) week = 1;
  const period = Math.ceil(week / 4);
  return { year: Number(gs.slice(0, 4)), week, period, periodStart: goals.addDays(gs, (period - 1) * 28) };
}

// Note (1er septembre 2026) : `breakdownForUser` vivait ici — la répartition
// par activité sur une PÉRIODE nommée ('week'/'month'/'year' via periodRange).
// Retirée sur confirmation d'Emilien après que la Répartition est passée sur
// breakdownForRange ci-dessous (aligné sur la fenêtre réellement affichée par
// la Feuille de temps) : elle n'avait plus aucun appelant, pas plus que les
// champs `week`/`month`/`year` de GET /stats qu'elle alimentait. Voir
// noesis-timetracker-journal-repartition.md.

// ===================== RÉPARTITION (camembert) — ALIGNÉE SUR LA FEUILLE DE TEMPS =====
// 1er septembre 2026, demande d'Emilien : « je souhaite que la répartition
// dépende de la feuille de temps. La répartition indique les données
// affichées en temps réel dans la feuille de temps et se modifie
// automatiquement avec elle. » Le camembert n'a donc plus de période à lui
// (son menu "⋮" Semaine/Mois/Année a été retiré de public/index.html) : il
// résume exactement la fenêtre de jours que la grille est en train
// d'afficher, quelle qu'elle soit.
//
// Pourquoi une nouvelle fonction plutôt que l'ancienne breakdownForUser
// (retirée le même jour, voir la note en tête de fichier) : celle-là partait
// d'une PÉRIODE nommée ('week'/'month'/'year' → periodRange),
// c'est-à-dire d'un découpage calendaire qui n'a aucune raison de coïncider
// avec la fenêtre réellement affichée par la Feuille de temps — en
// particulier parce que sa vue Semaine affiche une semaine calendaire entière
// (lundi→dimanche, voir timesheetForUser plus bas), et que sa vue
// Mois déborde sur les semaines voisines pour compléter le calendrier. C'est
// précisément cet écart qui faisait diverger les deux sections. Ici on part
// donc des bornes réelles de la grille, passées par l'appelant.
//
// Deux points de fidélité, choisis pour que le camembert soit toujours
// réconciliable à l'œil avec la grille juste au-dessus :
//  - même jeu d'entrées que la grille : filtre `isoDate BETWEEN ? AND ?`,
//    identique à celui de computeSlotsForDays (une session est rattachée au
//    jour où elle a DÉMARRÉ) ;
//  - même découpe aux bords : une session qui déborde de la fenêtre n'est
//    comptée que pour la portion visible, exactement comme la grille ne
//    colorie que les créneaux compris dans les jours affichés.
// À la différence de la grille, en revanche, on somme ici les vraies durées
// et non des créneaux : la grille quantifie (15 min en vue Semaine, 2 h en
// vue Mois) et ne garde qu'une activité dominante par créneau — inutilisable
// pour des totaux justes. C'est la raison pour laquelle ce calcul reste
// serveur au lieu d'être refait côté client à partir de la grille.
// Activités CONFIDENTIELLES de `ownerId` que `viewerId` ne doit pas voir dans
// ses statistiques — celles marquées confidentielles par lui, sauf si le visiteur est membre de la
// même activité (activité partagée). Le propriétaire se voit toujours en entier.
function hiddenActivityIdsFor(ownerId, viewerId) {
  if (!ownerId || ownerId === viewerId) return [];
  return db.prepare(`
    SELECT am.activityId AS id FROM activity_members am
    WHERE am.userId = ? AND am.confidential = 1
      AND NOT EXISTS (SELECT 1 FROM activity_members v WHERE v.activityId = am.activityId AND v.userId = ?)
  `).all(ownerId, viewerId || '').map((r) => r.id);
}

// Filtre de l'onglet Statistiques — ses PROPRES activités publiques ou
// confidentielles. 'public' exclut les confidentielles, 'confidential' exclut les publiques, sinon rien.
function ownVisibilityExcludedIds(userId, visibility) {
  if (visibility !== 'public' && visibility !== 'confidential') return [];
  const wantConf = visibility === 'confidential' ? 1 : 0;
  return db.prepare('SELECT activityId AS id FROM activity_members WHERE userId = ? AND COALESCE(confidential, 0) != ?')
    .all(userId, wantConf).map((r) => r.id);
}

// `tz` (optionnel, fuseau IANA de la personne) : les bornes de la fenêtre sont les minuits de CE fuseau, comme `isoDate` des entrées.
function breakdownForRange(userId, startIso, endIso, excludeActivityIds, clipEndIso, tz) {
  const rangeStart = zonedMidnight(startIso, tz);
  // `clipEndIso` (optionnel, Année) : une entrée de la fenêtre est comptée jusqu'à cette borne plutôt que jusqu'à `endIso`,
  // pour qu'une entrée à cheval sur deux mois reste entière dans son mois de départ (somme des 12 mois = total de l'année).
  const lastIso = clipEndIso || endIso;
  const nextDay = new Date(lastIso + 'T12:00:00');
  nextDay.setDate(nextDay.getDate() + 1);
  const rangeEnd = zonedMidnight(isoDateOf(nextDay), tz); // borne haute exclusive = lendemain du dernier jour affiché

  const rows = db.prepare(`
    SELECT t.startTime, t.endTime, a.id AS activityId, a.name AS activity,
           COALESCE(am.color, '#3498db') AS color
    FROM time_entries t
    JOIN activities a ON a.id = t.activityId
    LEFT JOIN activity_members am ON am.activityId = a.id AND am.userId = t.userId
    WHERE t.userId = ? AND t.isoDate BETWEEN ? AND ? AND t.durationSeconds >= 60
  `).all(userId, startIso, endIso);

  const excluded = new Set(excludeActivityIds || []);
  const byActivity = {};
  rows.forEach((r) => {
    if (excluded.has(r.activityId)) return;
    const entryStart = new Date(r.startTime);
    const entryEnd = new Date(r.endTime);
    // Une entrée encore en cours (endTime absent) ou une date illisible
    // donnerait un NaN qui contaminerait silencieusement tous les totaux :
    // on l'ignore plutôt que de la propager.
    if (isNaN(entryStart.getTime()) || isNaN(entryEnd.getTime())) return;

    const clipStart = entryStart > rangeStart ? entryStart : rangeStart;
    const clipEnd = entryEnd < rangeEnd ? entryEnd : rangeEnd;
    const seconds = (clipEnd - clipStart) / 1000;
    if (seconds <= 0) return;

    if (!byActivity[r.activityId]) {
      byActivity[r.activityId] = { activityId: r.activityId, name: r.activity, color: r.color, seconds: 0 };
    }
    byActivity[r.activityId].seconds += seconds;
  });

  const activities = Object.keys(byActivity)
    .map((k) => byActivity[k])
    .map((a) => ({ activityId: a.activityId, name: a.name, color: a.color, seconds: Math.round(a.seconds) }))
    .sort((a, b) => b.seconds - a.seconds);

  // Total recalculé APRÈS arrondi de chaque part, pour que la somme des
  // parts affichées soit toujours exactement le total affiché au centre du
  // camembert (sinon on peut lire 3 parts qui ne font pas le total).
  const totalSeconds = activities.reduce((sum, a) => sum + a.seconds, 0);

  return {
    start: startIso,
    end: endIso,
    totalSeconds,
    activities: activities.map((a) => Object.assign({}, a, {
      percent: totalSeconds > 0 ? Math.round((a.seconds / totalSeconds) * 100) : 0,
    })),
  };
}

// Plage du Graphique : du tout premier jour enregistré par l'utilisateur
// (MIN(isoDate) sur ses propres entrées) jusqu'à aujourd'hui. Introduite le
// 31 août 2026 comme une période "Total" parmi Mois/Année/Total ; devenue le
// 1er septembre 2026 (nouvelle demande d'Emilien) la SEULE plage du
// Graphique, qui affiche désormais toujours tout l'historique — seule la
// granularité des points se choisit encore (voir chartBreakdownForUser
// ci-dessous). Vit ici (pas dans lib/period.js, qui est un pur utilitaire de
// dates sans accès DB) car elle a besoin de lire time_entries.
//
// ⚠️ 5 septembre 2026 (chantier « Chrono — sous-projets », débordement
// signalé) : troisième paramètre OPTIONNEL `activityId`. Absent — c'est le cas
// de l'appelant du volet Statistiques — la plage est celle de TOUT
// l'historique de la personne, comportement strictement inchangé. Présent,
// elle démarre au premier jour enregistré SUR CETTE ACTIVITÉ : sans quoi le
// graphique d'une activité créée en septembre commencerait par des mois de
// points à zéro hérités d'une autre activité.
function totalRangeForUser(userId, refDate, activityId, tz) {
  const ref = refDate ? new Date(refDate) : new Date();
  const todayIso = isoDateOf(ref, refDate ? null : tz);
  const earliest = activityId
    ? db.prepare('SELECT MIN(isoDate) AS d FROM time_entries WHERE userId = ? AND activityId = ?')
      .get(userId, Number(activityId))
    : db.prepare('SELECT MIN(isoDate) AS d FROM time_entries WHERE userId = ?').get(userId);
  return { start: (earliest && earliest.d) || todayIso, end: todayIso, label: 'Depuis le début' };
}

// ===================== GRAPHIQUE (regroupement jour / semaine / mois) =====
// 1er septembre 2026, demande d'Emilien : « le graphique affiche toujours le
// total des enregistrements depuis le début, mais qui peut être détaillé au
// jour, à la semaine ou au mois ». Remplace l'ancien dailyBreakdownForUser
// (qui gardait un point par jour quelle que soit la "période" — Semaine /
// Mois / Année / Total — qui ne servait qu'à choisir la PLAGE affichée) :
// la plage est maintenant toujours totalRangeForUser ci-dessus, et c'est la
// GRANULARITÉ (`granularity`, 'day' | 'week' | 'month') qui choisit comment
// regrouper les points sur cette plage fixe.
//
// "Semaine"/"Mois" regroupent par tranche CALENDAIRE fixe (mondayOf / premier
// du mois), pas par fenêtre glissante par rapport à aujourd'hui — même
// convention que la vue Semaine de la Feuille de temps depuis le 2 septembre
// 2026 (mondayOf, voir timesheetForUser plus bas) : un
// regroupement historique doit rester des tranches stables — la même semaine
// de juillet doit toujours apparaître comme le même point du graphique,
// qu'on le regarde aujourd'hui ou dans un mois.
//
// Pour 'day', chaque jour de la plage [start, end] apparaît désormais dans
// le résultat, y compris les jours sans aucune entrée (point à zéro) — voir
// le commentaire dans la branche ci-dessous pour le détail (2 septembre
// 2026, demande d'Emilien). Pour 'week'/'month', chaque point porte en
// plus `granularity`, `shortLabel` (axe) et `fullLabel` (infobulle) déjà
// formatés en français (même convention que timesheetForUser/
// timesheetMonthForUser ci-dessous, dont les labels ne sont pas traduits non
// plus) — public/app.js (dayChartLabel) les utilise directement pour ces
// deux granularités, sans rien connaître du découpage calendaire.
//
// ⚠️ 5 septembre 2026 (chantier « Chrono — sous-projets », débordement
// signalé), converti le 17 septembre 2026 (suppression totale des
// sous-projets) : quatrième paramètre OPTIONNEL `opts`, INERTE PAR DÉFAUT.
//   - absent : comportement strictement inchangé (un point par jour/semaine/
//     mois, une série par ACTIVITÉ sous la clé `activities`) ;
//   - `{ activityId, groupByCategory: true }` : le même découpage
//     calendaire, les mêmes libellés, la même complétion des jours vides —
//     mais restreint à UNE activité et ventilé par CATÉGORIE Objectifs, sous
//     la clé `categories`. La clé change de nom parce que les entrées
//     changent de nature (`category`/`name` au lieu de `activityId`/`color`) :
//     réutiliser `activities` ferait passer une catégorie pour une activité
//     au premier appelant distrait.
// C'est la même discipline que computeSlotsForDays/timesheetForUser plus bas :
// une seule implémentation du découpage, pour que la fenêtre de détail par
// catégorie ne puisse jamais dériver du Graphique dont Emilien demande
// « les mêmes fonctions ».
function chartBreakdownForUser(userId, granularity, refDate, opts) {
  const o = opts || {};
  const byCategory = !!o.groupByCategory;
  const activityId = o.activityId ? Number(o.activityId) : null;
  const groupKey = byCategory ? 'categories' : 'activities';
  const { start, end } = totalRangeForUser(userId, refDate, activityId, o.tz);

  let rows = byCategory
    ? db.prepare(`
      SELECT t.isoDate AS isoDate, t.dayOfWeek AS dayOfWeek,
             t.goalCategory AS category,
             SUM(t.durationSeconds) AS seconds
      FROM time_entries t
      WHERE t.userId = ? AND t.activityId = ? AND t.isoDate BETWEEN ? AND ? AND t.durationSeconds >= 60
      GROUP BY t.isoDate, t.goalCategory
      ORDER BY t.isoDate ASC, seconds DESC
    `).all(userId, activityId, start, end).filter((r) => !(o.viewScope && !o.viewScope.all && !o.viewScope.has(r.category))) // regard d'un responsable sur un autre membre : sa portée seulement
    : db.prepare(`
      SELECT t.isoDate AS isoDate, t.dayOfWeek AS dayOfWeek, a.id AS activityId,
             a.name AS activity, COALESCE(am.color, '#3498db') AS color, SUM(t.durationSeconds) AS seconds,
             CASE WHEN am.userId IS NULL THEN 1 ELSE 0 END AS deleted
      FROM time_entries t
      JOIN activities a ON a.id = t.activityId
      LEFT JOIN activity_members am ON am.activityId = a.id AND am.userId = t.userId
      WHERE t.userId = ? AND t.isoDate BETWEEN ? AND ? AND t.durationSeconds >= 60
      GROUP BY t.isoDate, a.id
      ORDER BY t.isoDate ASC, seconds DESC
    `).all(userId, start, end);

  if (!byCategory && o.excludeActivityIds && o.excludeActivityIds.length) {
    const hidden = new Set(o.excludeActivityIds);
    rows = rows.filter((r) => !hidden.has(r.activityId));
  }

  // 18 septembre 2026 (« Pôles & secteurs ») : le Graphique reste strictement
  // au niveau pôle (jamais de détail secteur affiché ici, contrairement à la
  // Répartition — voir server/lib/categorystats.js). Le SQL ci-dessus groupe
  // par la clé BRUTE de time_entries.goalCategory, qui peut désormais être
  // celle d'un secteur ; on replie donc chaque ligne sur son pôle
  // (goals.resolveToPole, no-op tant qu'aucun secteur n'existe) puis on
  // RE-fusionne les lignes du même jour qui tombent alors sur le même pôle
  // (deux secteurs d'un même pôle, ou un secteur et son pôle utilisés le même
  // jour) avant tout regroupement en points plus bas.
  if (byCategory && !o.keepSectors) { // keepSectors (Graphique, Chrono) : chaque secteur garde sa ligne et sa clé de pôle (parentKey) ; sans lui, tout est replié sur le pôle
    const merged = new Map();
    rows.forEach((r) => {
      const resolved = r.category === null ? null : goals.resolveToPole(activityId, r.category);
      const mapKey = r.isoDate + '|' + (resolved === null ? 'none' : resolved);
      if (!merged.has(mapKey)) {
        merged.set(mapKey, { isoDate: r.isoDate, dayOfWeek: r.dayOfWeek, category: resolved, seconds: 0 });
      }
      merged.get(mapKey).seconds += r.seconds;
    });
    // Même ordre que le SQL d'origine (isoDate ASC, seconds DESC) — dont
    // dépendent les deux branches plus bas (elles ne re-trient jamais elles-
    // mêmes les entrées d'un jour/panier, voir leurs commentaires).
    rows = Array.from(merged.values())
      .sort((a, b) => (a.isoDate === b.isoDate ? b.seconds - a.seconds : (a.isoDate < b.isoDate ? -1 : 1)));
  }

  // Identité et forme d'une entrée de point, selon le mode. Le reste de la
  // fonction ne connaît plus la différence. Le libellé d'une catégorie passe
  // par goals.categoryLabelFor() (active → gelée → repli sur la clé brute) —
  // pas de JOIN SQL pour ça, la même fonction que le Chrono et l'historique.
  const keyOf = (r) => (byCategory ? (r.category === null ? 'none' : r.category) : r.activityId);
  const entryOf = (r) => (byCategory
    ? Object.assign({ category: r.category === null ? null : r.category, name: r.category === null ? null : goals.categoryLabelFor(activityId, r.category), seconds: r.seconds }, o.keepSectors && r.category !== null ? { parentKey: goals.parentKeyFor(activityId, r.category) } : {})
    : { activityId: r.activityId, name: r.activity, color: r.color, deleted: r.deleted === 1, seconds: r.seconds });

  if (granularity !== 'week' && granularity !== 'month' && granularity !== 'period') {
    // Historique totalement vide (aucune entrée jamais enregistrée) : tableau
    // vide, pour que #statsChartEmptyHint s'affiche comme avant — ne pas
    // dessiner une ligne à plat de start (= todayIso, voir totalRangeForUser)
    // à end quand il n'y a en réalité jamais rien eu.
    if (rows.length === 0) return [];
    const byDay = {};
    rows.forEach((r) => {
      if (!byDay[r.isoDate]) {
        byDay[r.isoDate] = { isoDate: r.isoDate, dayOfWeek: r.dayOfWeek, totalSeconds: 0, [groupKey]: [] };
      }
      byDay[r.isoDate].totalSeconds += r.seconds;
      byDay[r.isoDate][groupKey].push(entryOf(r));
    });
    // 2 septembre 2026, demande d'Emilien : « ajouter dans ce graphique tous
    // les jours, même ceux où il n'y a aucune activité » — la ligne du
    // Graphique ne doit plus sauter les jours sans entrée. On parcourt donc
    // chaque jour civil de [start, end] et on complète par un point à zéro
    // (totalSeconds: 0, activities: []) quand `byDay` n'a rien pour ce
    // jour-là, plutôt que de simplement omettre le jour comme avant
    // (Object.values(byDay) seul).
    const out = [];
    const cursor = new Date(start + 'T00:00:00');
    const endDate = new Date(end + 'T00:00:00');
    while (cursor <= endDate) {
      const iso = isoDateOf(cursor);
      out.push(byDay[iso] || { isoDate: iso, dayOfWeek: dayNameOf(cursor), totalSeconds: 0, [groupKey]: [] });
      cursor.setDate(cursor.getDate() + 1);
    }
    return out.sort((a, b) => (a.isoDate < b.isoDate ? 1 : -1));
  }

  const byBucket = {};
  const order = [];
  rows.forEach((r) => {
    const dayDate = new Date(r.isoDate + 'T00:00:00');
    const bucketStart = granularity === 'week' ? mondayOf(dayDate)
      : granularity === 'period' ? new Date(gridInfo(r.isoDate).periodStart + 'T00:00:00')
      : new Date(dayDate.getFullYear(), dayDate.getMonth(), 1);
    const key = isoDateOf(bucketStart);
    if (!byBucket[key]) { byBucket[key] = { isoDate: key, totalSeconds: 0, entriesById: {} }; order.push(key); }
    const bucket = byBucket[key];
    bucket.totalSeconds += r.seconds;
    const k = keyOf(r);
    if (!bucket.entriesById[k]) bucket.entriesById[k] = Object.assign(entryOf(r), { seconds: 0 });
    bucket.entriesById[k].seconds += r.seconds;
  });

  return order.map((key) => {
    const b = byBucket[key];
    const bucketStart = new Date(key + 'T00:00:00');
    let shortLabel, fullLabel;
    if (granularity === 'period') {
      const gi = gridInfo(key);
      shortLabel = 'P' + gi.period;
      fullLabel = 'P' + gi.period + ' ' + gi.year;
    } else if (granularity === 'week' && o.gridLabels) {
      const gi = gridInfo(key);
      shortLabel = 'S' + gi.week;
      fullLabel = 'S' + gi.week + ' ' + gi.year;
    } else if (granularity === 'week') {
      const bucketEnd = new Date(bucketStart);
      bucketEnd.setDate(bucketEnd.getDate() + 6);
      shortLabel = `${pad2(bucketStart.getDate())}/${pad2(bucketStart.getMonth() + 1)}`;
      fullLabel = `Semaine du ${pad2(bucketStart.getDate())}/${pad2(bucketStart.getMonth() + 1)} au ${pad2(bucketEnd.getDate())}/${pad2(bucketEnd.getMonth() + 1)}`;
    } else {
      shortLabel = `${MONTH_NAMES_FR[bucketStart.getMonth()].slice(0, 3)} ${bucketStart.getFullYear()}`;
      fullLabel = `${MONTH_NAMES_FR[bucketStart.getMonth()]} ${bucketStart.getFullYear()}`;
    }
    return {
      isoDate: key, granularity, shortLabel, fullLabel,
      totalSeconds: b.totalSeconds,
      [groupKey]: Object.values(b.entriesById),
    };
  }).sort((a, b) => (a.isoDate < b.isoDate ? 1 : -1));
}

// ===================== FEUILLE DE TEMPS (heatmap hebdomadaire) =====================
// Grille jour × quart d'heure (96 colonnes de 00:00 à 23:45), dans l'esprit
// de l'onglet "Feuille de temps" du Google Sheet d'origine (voir capture
// fournie par Emilien le 29 août 2026). Strictement personnelle comme le
// reste des Statistiques : jamais mélangée avec les entrées de quelqu'un
// d'autre, même sur une activité partagée.
//
// weekOffset (entier >= 0) décale la fenêtre de 7 jours affichée en arrière
// par rapport à la fenêtre en cours — 0 = fenêtre en cours, 1 = fenêtre
// précédente, etc. Jamais vers le futur. "Réinitialisable à chaque
// semaine" : c'est le client (public/app.js) qui repart systématiquement sur
// weekOffset=0 à chaque ouverture de l'onglet Statistiques. Les fenêtres
// précédentes ne sont ni supprimées ni recalculées différemment : juste
// masquées par défaut, et consultables en naviguant en arrière (voir
// hasMoreBefore ci-dessous).
//
// La fenêtre de 7 jours n'est PAS calée sur le calendrier (lundi-dimanche) :
// elle se termine toujours sur AUJOURD'HUI, jamais sur un jour à venir (1er
// septembre 2026, demande d'Emilien : la semaine "en cours" ne doit plus
// jamais s'ouvrir sur 5-6 jours vides simplement parce qu'on est en tout
// début de semaine calendaire — "toujours les 7 derniers jours écoulés + le
// jour actuel"). weekOffset=0 se recale donc automatiquement chaque jour :
// aucun traitement spécial de minuit à faire, `today` est simplement
// recalculé à chaque appel. Cette fenêtre glissante est propre à la vue
// Semaine ; la vue Mois (calendrier, plus bas) reste, elle, calée sur de
// vraies semaines lundi-dimanche — c'est ce que sa forme calendaire exige.
const SLOT_MINUTES = 15;

// Segmentation utilisée par la vue "Mois" (calendrier) de la Feuille de
// temps — demande d'Emilien du 30 août 2026 : chaque case-jour du calendrier
// est découpée en 12 sections de 2h (au lieu des 96 quarts d'heure de la
// vue "Semaine", bien trop fins pour tenir dans une case de calendrier).
const MONTH_SLOT_MINUTES = 120;

// Cœur commun aux deux vues de la Feuille de temps (heatmap hebdomadaire à
// 15 min, calendrier mensuel à 2h) : reçoit une liste de jours (Date[]) et
// une durée de créneau en minutes, renvoie pour chacun de ces jours le
// détail { isoDate, dayOfWeek, slots } avec, pour chaque créneau, l'activité
// dominante (celle qui couvre le plus de secondes de ce créneau — cas rare
// mais réel d'un chevauchement entre deux entrées). Extrait de l'ancien
// timesheetForUser (comportement inchangé pour la vue Semaine) pour être
// réutilisé tel quel par timesheetMonthForUser ci-dessous, avec un
// slotMinutes différent.
// ⚠️ 4 septembre 2026 (chantier « Chrono — sous-projets », débordement
// signalé), converti le 17 septembre 2026 (suppression totale des
// sous-projets) : paramètre `opts` OPTIONNEL, par défaut inerte.
//   opts absent                                → comportement d'avant, à la ligne près ;
//   opts = { activityId, groupByCategory: true } → même grille, mais restreinte
//     à UNE activité et découpée par CATÉGORIE Objectifs au lieu de par activité.
//
// Pourquoi un paramètre plutôt qu'une copie de cette fonction : la fenêtre de
// détail par catégorie doit se comporter EXACTEMENT comme la Feuille de
// temps du volet Statistiques (demande d'Emilien : « le même visuel et les
// mêmes fonctionnalités »). Une copie divergerait au premier ajustement — le
// projet en a déjà l'exemple avec la copie parallèle de l'onglet Activité.
// Ici, les deux partagent littéralement le même code de découpe en créneaux.
function computeSlotsForDays(userId, days, slotMinutes, opts) {
  const byCategory = !!(opts && opts.groupByCategory);
  const onlyActivityId = opts && opts.activityId ? Number(opts.activityId) : null;
  const slotsPerDay = Math.round((24 * 60) / slotMinutes);
  const start = isoDateOf(days[0]);
  const end = isoDateOf(days[days.length - 1]);

  const rows = byCategory
    ? db.prepare(`
        SELECT t.startTime, t.endTime, t.goalCategory AS category
        FROM time_entries t
        WHERE t.userId = ? AND t.activityId = ? AND t.isoDate BETWEEN ? AND ? AND t.durationSeconds >= 60
      `).all(userId, onlyActivityId, start, end).filter((r) => !(opts.viewScope && !opts.viewScope.all && !opts.viewScope.has(r.category)))
    : db.prepare(`
    SELECT t.startTime, t.endTime, a.id AS activityId, a.name AS activity,
           COALESCE(am.color, '#3498db') AS color
    FROM time_entries t
    JOIN activities a ON a.id = t.activityId
    LEFT JOIN activity_members am ON am.activityId = a.id AND am.userId = t.userId
    WHERE t.userId = ? AND t.isoDate BETWEEN ? AND ? AND t.durationSeconds >= 60
  `).all(userId, start, end);

  if (!byCategory && opts && opts.excludeActivityIds && opts.excludeActivityIds.length) {
    const hiddenIds = new Set(opts.excludeActivityIds);
    for (let i = rows.length - 1; i >= 0; i--) if (hiddenIds.has(rows[i].activityId)) rows.splice(i, 1);
  }

  // 18 septembre 2026 (« Pôles & secteurs ») : la Feuille de temps par
  // catégorie reste strictement au niveau pôle (jamais de détail secteur,
  // contrairement à la Répartition — voir server/lib/categorystats.js). Un
  // rattachement fait à un secteur (t.goalCategory = clé du secteur) est
  // donc replié sur son pôle ICI, avant tout découpage en créneaux — no-op
  // tant qu'aucun secteur n'existe pour l'activité (goals.resolveToPole
  // renvoie alors la clé telle quelle).
  if (byCategory) {
    rows.forEach((r) => {
      if (r.category !== null && r.category !== undefined) {
        r.category = goals.resolveToPole(onlyActivityId, r.category);
      }
    });
  }

  // overlap[dayIndex][slotIndex] = { activityId: { seconds, name, color } } —
  // accumule le nombre de secondes couvertes par chaque activité dans ce
  // créneau précis, pour départager le cas (rare) où deux entrées se
  // partagent un même créneau (fin de l'une / début de l'autre).
  const overlap = days.map(() => {
    const slots = [];
    for (let s = 0; s < slotsPerDay; s++) slots.push({});
    return slots;
  });

  // Bornes de chaque jour calculées UNE fois (et non par entrée × jour : 10 s sur un mois à 5000 entrées).
  const dayBounds = days.map((d) => ({
    dayStart: zonedMidnight(isoDateOf(d), opts && opts.tz),
    dayEnd: zonedMidnight(isoDateOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)), opts && opts.tz),
  }));

  rows.forEach((r) => {
    const entryStart = new Date(r.startTime);
    const entryEnd = new Date(r.endTime);

    days.forEach((d, dayIndex) => {
      // Minuits du jour dans le fuseau de la personne (opts.tz) ; sans fuseau, fuseau du processus comme avant.
      const dayStart = dayBounds[dayIndex].dayStart;
      const dayEnd = dayBounds[dayIndex].dayEnd;
      const clipStart = entryStart > dayStart ? entryStart : dayStart;
      const clipEnd = entryEnd < dayEnd ? entryEnd : dayEnd;
      if (clipEnd <= clipStart) return; // cette entrée ne touche pas ce jour-là

      const firstSlot = Math.floor((clipStart - dayStart) / 60000 / slotMinutes);
      const lastSlot = Math.min(slotsPerDay - 1, Math.ceil((clipEnd - dayStart) / 60000 / slotMinutes) - 1);

      for (let s = firstSlot; s <= lastSlot; s++) {
        const slotStart = new Date(dayStart.getTime() + s * slotMinutes * 60000);
        const slotEnd = new Date(slotStart.getTime() + slotMinutes * 60000);
        const ovStart = clipStart > slotStart ? clipStart : slotStart;
        const ovEnd = clipEnd < slotEnd ? clipEnd : slotEnd;
        const seconds = (ovEnd - ovStart) / 1000;
        if (seconds <= 0) continue;

        const bucket = overlap[dayIndex][s];
        // Même mécanisme de départage (le plus de secondes gagne le créneau),
        // seule la CLÉ change : l'activité, ou la catégorie à l'intérieur
        // d'une activité. `none` est le temps non rattaché — une valeur à part
        // entière, jamais un trou.
        const key = byCategory
          ? (r.category === null || r.category === undefined ? 'none' : r.category)
          : r.activityId;
        if (!bucket[key]) {
          bucket[key] = byCategory
            ? { seconds: 0, category: r.category === undefined ? null : r.category, name: r.category ? goals.categoryLabelFor(onlyActivityId, r.category) : null }
            : { seconds: 0, name: r.activity, color: r.color, activityId: r.activityId };
        }
        bucket[key].seconds += seconds;
      }
    });
  });

  return days.map((d, dayIndex) => {
    const slots = overlap[dayIndex].map((bucket) => {
      const candidates = Object.keys(bucket).map((k) => bucket[k]);
      if (candidates.length === 0) return null;
      candidates.sort((a, b) => b.seconds - a.seconds);
      const best = candidates[0];
      return byCategory
        ? { category: best.category, name: best.name }
        : { activityId: best.activityId, name: best.name, color: best.color };
    });
    return { isoDate: isoDateOf(d), dayOfWeek: dayNameOf(d), slots };
  });
}

// ⚠️ 2 septembre 2026 — RÈGLE MIXTE : la semaine en cours glisse, les
// précédentes sont calendaires.
//
// Les deux règles pures ont chacune été essayées ce jour-là, et chacune a été
// rejetée par Emilien pour une raison précise :
//   - fenêtre glissante partout (état d'origine) → les flèches donnaient des
//     semaines décalées, jamais lundi→dimanche : « je souhaite que lorsque je
//     clique sur une flèche, cela me montre toujours des semaines de lundi à
//     dimanche » ;
//   - semaines calendaires partout (livré le matin) → la semaine en cours
//     affichait des jours à venir, donc vides : « je souhaite que par défaut
//     la feuille de temps n'affiche jamais des journées qui ne soient pas
//     encore passées ».
// D'où la règle qu'il a formulée lui-même : « c'est seulement la dernière
// semaine qui est décalée, les autres sont de lundi au dimanche. »
//
//   offset 0  → les 7 derniers jours, se terminant AUJOURD'HUI ;
//   offset n  → la semaine calendaire lundi→dimanche, n semaines avant celle
//               en cours (offset 1 = la dernière semaine complète révolue).
//
// Aller-retour vérifié : partir d'offset 0, reculer, puis revenir ramène bien
// la fenêtre glissante — c'est exactement ce qu'il décrit (« quand on va
// revenir sur la droite, ça va remettre en décalé »), et c'est voulu.
//
// mondayOf vient de ./dates (utilitaire partagé, déjà utilisé par la vue
// "Mois" juste en dessous et par les regroupements hebdomadaires du
// Graphique) : un seul endroit décide de ce qu'est un lundi.
// ⚠️ `opts` OPTIONNEL, par défaut inerte — voir computeSlotsForDays.
function timesheetForUser(userId, weekOffset, opts) {
  const offset = Math.max(0, Math.floor(Number(weekOffset)) || 0);

  const today = calendarNow(opts && opts.tz); // jour calendaire de la personne (fuseau du téléphone)
  today.setHours(0, 0, 0, 0);

  const days = [];
  if (offset === 0) {
    // Semaine EN COURS : fenêtre glissante des 7 derniers jours, se terminant
    // aujourd'hui. Jamais un jour à venir.
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      days.push(d);
    }
  } else {
    // Semaines PASSÉES : vraies semaines calendaires, lundi → dimanche.
    // Ancrage sur le lundi de la semaine en cours, reculé de `offset`
    // semaines : offset=1 est donc la dernière semaine complète révolue.
    // Aucun jour n'est inatteignable — les jours de la semaine en cours qui
    // ne sont pas dans cette semaine-là sont, eux, dans la fenêtre glissante
    // d'offset 0 (les deux se chevauchent, mais ne laissent pas de trou).
    const monday = mondayOf(today);
    monday.setDate(monday.getDate() - offset * 7);
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      days.push(d);
    }
  }
  const start = isoDateOf(days[0]);
  const end = isoDateOf(days[6]);

  const grid = computeSlotsForDays(userId, days, SLOT_MINUTES, opts);

  // La flèche « semaine précédente » doit s'éteindre quand il n'y a plus rien
  // AVANT — donc sur le même périmètre que la grille, sinon elle resterait
  // active à l'infini sur une activité qui n'a que deux semaines d'histoire.
  const earliest = opts && opts.activityId
    ? db.prepare('SELECT MIN(isoDate) AS d FROM time_entries WHERE userId = ? AND activityId = ?')
        .get(userId, Number(opts.activityId))
    : db.prepare('SELECT MIN(isoDate) AS d FROM time_entries WHERE userId = ?').get(userId);
  const hasMoreBefore = !!(earliest && earliest.d && earliest.d < start);

  const label = `Semaine du ${pad2(days[0].getDate())}/${pad2(days[0].getMonth() + 1)} au ${pad2(days[6].getDate())}/${pad2(days[6].getMonth() + 1)}`;

  const gi = gridInfo(end);
  return { weekOffset: offset, isCurrentWeek: offset === 0, start, end, label, weekNumber: gi.week, weekYear: gi.year, hasMoreBefore, days: grid };
}

// ===================== FEUILLE DE TEMPS — VUE "MOIS" (calendrier) =====================
// Ajoutée le 30 août 2026 à la demande d'Emilien : un calendrier avec les
// semaines en lignes et les jours de la semaine en colonnes (Lun...Dim),
// chaque case-jour décomposée en 12 sections de 2h (voir MONTH_SLOT_MINUTES
// ci-dessus). Pas d'option "Année" pour la Feuille de temps (demande
// explicite d'Emilien, contrairement à la Répartition et au Graphique qui
// gardent les trois) — seulement Semaine (timesheetForUser ci-dessus) et
// Mois (ici).
//
// monthOffset (entier >= 0) décale le mois affiché en arrière par rapport au
// mois en cours — 0 = mois en cours, 1 = mois précédent, etc. Jamais vers le
// futur, même logique que weekOffset. La grille couvre TOUJOURS des
// semaines complètes (lundi à dimanche) : elle déborde donc légèrement sur
// le mois précédent/suivant pour compléter la première/dernière semaine —
// ces jours "hors mois" sont marqués `inMonth: false` pour être atténués
// côté affichage plutôt que masqués, comme un calendrier classique.
// ⚠️ `opts` OPTIONNEL, par défaut inerte — voir computeSlotsForDays.
function timesheetMonthForUser(userId, monthOffset, opts) {
  const offset = Math.max(0, Math.floor(Number(monthOffset)) || 0);

  const now = calendarNow(opts && opts.tz);
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const lastOfMonth = new Date(now.getFullYear(), now.getMonth() - offset + 1, 0);
  const targetMonth = firstOfMonth.getMonth();

  const calStart = mondayOf(firstOfMonth);
  const calEnd = mondayOf(lastOfMonth);
  calEnd.setDate(calEnd.getDate() + 6); // dimanche de la semaine du dernier jour du mois

  const days = [];
  const cursor = new Date(calStart);
  while (cursor <= calEnd) {
    days.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }

  const grid = computeSlotsForDays(userId, days, MONTH_SLOT_MINUTES, opts);
  grid.forEach((day, i) => { day.inMonth = days[i].getMonth() === targetMonth; });

  // Regroupe la liste à plat en semaines de 7 jours (calStart tombe toujours
  // un lundi, donc chaque tranche de 7 est une semaine complète).
  const weeks = [];
  for (let i = 0; i < grid.length; i += 7) weeks.push(grid.slice(i, i + 7));

  const start = isoDateOf(firstOfMonth);
  const end = isoDateOf(lastOfMonth);
  const earliest = opts && opts.activityId
    ? db.prepare('SELECT MIN(isoDate) AS d FROM time_entries WHERE userId = ? AND activityId = ?')
        .get(userId, Number(opts.activityId))
    : db.prepare('SELECT MIN(isoDate) AS d FROM time_entries WHERE userId = ?').get(userId);
  const hasMoreBefore = !!(earliest && earliest.d && earliest.d < start);

  const label = `${MONTH_NAMES_FR[targetMonth]} ${firstOfMonth.getFullYear()}`;

  return { monthOffset: offset, isCurrentMonth: offset === 0, start, end, label, hasMoreBefore, weeks };
}

// Feuille de temps, vue PÉRIODE : un bloc de 4 semaines de la grille (P1 à P13),
// même forme de réponse que la vue Mois (4 lignes de semaines, numéros S1...).
// periodOffset : 0 = période en cours, 1 = précédente, etc.
function timesheetPeriodForUser(userId, periodOffset, opts) {
  const offset = Math.max(0, Math.floor(Number(periodOffset)) || 0);
  const todayIso = isoDateOf(calendarNow(opts && opts.tz));
  const gi = gridInfo(todayIso);
  let p = gi.period - offset;
  let year = gi.year;
  while (p < 1) { p += 13; year -= 1; }
  const start = goals.addDays(goals.yearAnchor(year), (p - 1) * 28);
  const end = goals.addDays(start, 27);
  const days = [];
  for (let i = 0; i < 28; i++) days.push(new Date(goals.addDays(start, i) + 'T00:00:00'));
  const grid = computeSlotsForDays(userId, days, MONTH_SLOT_MINUTES, opts);
  grid.forEach((day) => { day.inMonth = true; });
  const weeks = [];
  for (let i = 0; i < grid.length; i += 7) weeks.push(grid.slice(i, i + 7));
  const weekNumbers = [0, 1, 2, 3].map((k) => (p - 1) * 4 + k + 1);
  const earliest = opts && opts.activityId
    ? db.prepare('SELECT MIN(isoDate) AS d FROM time_entries WHERE userId = ? AND activityId = ?')
        .get(userId, Number(opts.activityId))
    : db.prepare('SELECT MIN(isoDate) AS d FROM time_entries WHERE userId = ?').get(userId);
  const hasMoreBefore = !!(earliest && earliest.d && earliest.d < start);
  return { periodOffset: offset, isCurrentPeriod: offset === 0, start, end, label: 'P' + p + ' ' + year, hasMoreBefore, weeks, weekNumbers };
}

// Feuille de temps, vue Année : 12 colonnes (mois) x une ligne par activité
// (pôle ; les secteurs remontent au pôle, jamais affichés). yearOffset (>= 0) :
// 0 = année en cours, 1 = précédente. Les durées viennent de breakdownForRange
// (mêmes totaux que le camembert, donc réconciliables).
function timesheetYearForUser(userId, yearOffset, opts) {
  const offset = Math.max(0, Math.floor(Number(yearOffset)) || 0);
  const year = calendarNow(opts && opts.tz).getFullYear() - offset;
  const excl = (opts && opts.excludeActivityIds) || [];
  const rowsById = {};
  const monthTotals = [];
  for (let m = 0; m < 12; m++) {
    const first = new Date(year, m, 1);
    const last = new Date(year, m + 1, 0);
    const b = breakdownForRange(userId, isoDateOf(first), isoDateOf(last), excl, `${year}-12-31`, opts && opts.tz);
    monthTotals.push(b.totalSeconds);
    b.activities.forEach((a) => {
      if (!rowsById[a.activityId]) {
        rowsById[a.activityId] = { activityId: a.activityId, name: a.name, color: a.color, months: new Array(12).fill(0), days: Array.from({ length: 12 }, () => []), totalSeconds: 0 };
      }
      rowsById[a.activityId].months[m] = a.seconds;
      rowsById[a.activityId].totalSeconds += a.seconds;
    });
  }
  // Jours (1 à 31) de chaque mois où l'activité a au moins un enregistrement chrono : un point coloré par jour dans la vue Année.
  db.prepare('SELECT DISTINCT activityId, isoDate FROM time_entries WHERE userId = ? AND isoDate BETWEEN ? AND ? AND durationSeconds >= 60')
    .all(userId, `${year}-01-01`, `${year}-12-31`)
    .forEach((r) => {
      const row = rowsById[r.activityId];
      if (row) row.days[Number(r.isoDate.slice(5, 7)) - 1].push(Number(r.isoDate.slice(8, 10)));
    });
  // 13 périodes de 4 semaines de la même année (grille des objectifs) : durée et jours (1 à 28) avec enregistrement.
  const anchor = goals.yearAnchor(year);
  const utc = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  const ensurePeriods = (row) => { if (!row.periods) { row.periods = new Array(13).fill(0); row.periodDays = Array.from({ length: 13 }, () => []); } };
  const periodTotals = [];
  for (let p = 0; p < 13; p++) {
    const pStart = goals.addDays(anchor, p * 28);
    const b = breakdownForRange(userId, pStart, goals.addDays(pStart, 27), excl, goals.addDays(anchor, 363), opts && opts.tz);
    periodTotals.push(b.totalSeconds);
    b.activities.forEach((a) => {
      if (!rowsById[a.activityId]) {
        rowsById[a.activityId] = { activityId: a.activityId, name: a.name, color: a.color, months: new Array(12).fill(0), days: Array.from({ length: 12 }, () => []), totalSeconds: 0 };
      }
      ensurePeriods(rowsById[a.activityId]);
      rowsById[a.activityId].periods[p] = a.seconds;
    });
  }
  db.prepare('SELECT DISTINCT activityId, isoDate FROM time_entries WHERE userId = ? AND isoDate BETWEEN ? AND ? AND durationSeconds >= 60')
    .all(userId, anchor, goals.addDays(anchor, 363))
    .forEach((r) => {
      const row = rowsById[r.activityId];
      if (!row) return;
      ensurePeriods(row);
      const idx = Math.round((utc(r.isoDate) - utc(anchor)) / 86400000);
      row.periodDays[Math.floor(idx / 28)].push((idx % 28) + 1);
    });
  Object.keys(rowsById).forEach((k) => ensurePeriods(rowsById[k]));
  const rows = Object.keys(rowsById).map((k) => rowsById[k]).sort((a, b) => b.totalSeconds - a.totalSeconds);
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const earliest = db.prepare('SELECT MIN(isoDate) AS d FROM time_entries WHERE userId = ?').get(userId);
  const hasMoreBefore = !!(earliest && earliest.d && earliest.d < start);
  return { yearOffset: offset, isCurrentYear: offset === 0, start, end, label: String(year), hasMoreBefore, monthTotals, periodTotals, currentPeriod: offset === 0 ? gridInfo(isoDateOf(calendarNow(opts && opts.tz))).period : 0, rows };
}

// Bornes de la période en cours (4 semaines de la grille), pour la section Statistiques d'une activité solo.
function currentGridPeriodRange(tz) {
  const gi = gridInfo(isoDateOf(calendarNow(tz)));
  return { start: gi.periodStart, end: goals.addDays(gi.periodStart, 27), label: 'P' + gi.period + ' ' + gi.year };
}

module.exports = { currentGridPeriodRange, gridInfo, ownVisibilityExcludedIds, hiddenActivityIdsFor, breakdownForRange, chartBreakdownForUser, timesheetForUser, timesheetMonthForUser, timesheetPeriodForUser, timesheetYearForUser };