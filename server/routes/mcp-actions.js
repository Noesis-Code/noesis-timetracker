// Connecteur IA : outils qui font AGIR l'IA de l'utilisateur dans l'app (9 déc. 2026) — Chrono, Feuille de temps, Statistiques
// (lecture seule), Stratégie, Calendrier (lecture ; placer une tâche sur un jour = `planifier_jour`, déjà existant).
// Mêmes garde-fous que les autres outils d'écriture : compte du jeton seulement, jeton « écriture », limites de débit,
// journal ai_write_log avec l'état d'AVANT, rien de supprimé sans copie, annulable par `annuler_modification`.
// La logique métier n'est jamais recopiée : on rappelle les routes existantes (lib/mcp-interne.js).
// Exclus : Communauté, messages, autres membres, réglages de sécurité, flux .ics / agenda externe.
const db = require('../db');
const { appeler } = require('../lib/mcp-interne');
const { isValidTimezone, runWithTimezone, DEFAULT_TIMEZONE } = require('../lib/dates');

// h : outils partagés de mcp.js ; renvoie { tools, undo }.
module.exports = function (h) {
  const { toolError, memberActivity, resolveTarget, periodNumber, wlog, done, checkText } = h;
  const timer = require('./timer'), history = require('./history'), stats = require('./stats'), catstats = require('./categorystats');
  const strategieRoute = require('./strategy'), catStratRoute = require('./categoriestrategie'), calendar = require('./calendar');
  const strategy = require('../lib/strategy'), CS = require('../lib/categorie-strategie');

  // Appelle une route ; une réponse d'erreur devient une erreur d'outil (message de l'app, en français).
  let fuseauCourant; // fuseau IANA de l'appel en cours (paramètre `fuseau`, jamais stocké) ; les outils sont synchrones
  function rappel(router, method, path, userId, o) {
    const r = appeler(router, method, path, userId, Object.assign({ timezone: fuseauCourant }, o));
    if (r.status >= 400) throw toolError((r.body && r.body.error) || 'Refusé.');
    return r.body;
  }
  const lire = (router, path, userId, query, params) => rappel(router, 'get', path, userId, { query, params });
  const runningRow = (userId) => db.prepare('SELECT * FROM running_timers WHERE userId = ?').get(userId) || null;
  const entryRow = (userId, id) => db.prepare('SELECT * FROM time_entries WHERE id = ? AND userId = ?').get(Number(id), userId) || null;
  const catKey = (activityId, v) => (v === null || v === '' ? null : resolveTarget(activityId, v).key); // null = détacher
  const ISO_AVEC_DECALAGE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
  function iso(s, nom) {
    if (typeof s !== 'string' || s.length > 40 || !ISO_AVEC_DECALAGE.test(s) || isNaN(new Date(s).getTime())) throw toolError(nom + ' : date et heure ISO avec décalage attendues (ex. 2026-12-09T14:30:00-05:00 ou ...Z).');
    return new Date(s).toISOString();
  }
  function restoreRunning(userId, before) {
    db.prepare('DELETE FROM running_timers WHERE userId = ?').run(userId);
    if (before) { const c = Object.keys(before); db.prepare('INSERT INTO running_timers (' + c.join(',') + ') VALUES (' + c.map(() => '?').join(',') + ')').run(...c.map((k) => before[k])); }
  }

  const FUSEAU = { type: 'string', description: "Fuseau IANA (ex. America/Vancouver). Défaut America/Toronto ; rien n'est stocké." };
  const SANS = { type: 'object', properties: {}, additionalProperties: false };
  const WK = { write: true, journal: true };
  const tools = {
    // ------------------------------------------------------------ Chrono
    chrono_etat: {
      module: 'stats',
      description: "État du chrono : en marche ou non, depuis quand, activité et catégorie.",
      inputSchema: SANS,
      run(userId) { return lire(timer, '/timer/status', userId); },
    },
    chrono_demarrer: Object.assign({
      module: 'stats',
      description: "Démarre le chrono sur une activité de l'utilisateur (catégorie facultative : pôle ou secteur). Sans effet s'il tourne déjà. Réversible (annuler_modification).",
      inputSchema: { type: 'object', properties: { activityId: { type: 'integer' }, categorie: { type: 'string', description: 'Nom ou clé du pôle ou secteur.' } }, required: ['activityId'], additionalProperties: false },
      run(userId, args, ctx) {
        const a = memberActivity(userId, args.activityId);
        const body = { activityId: a.id };
        if (args.categorie != null) body.category = catKey(a.id, args.categorie);
        const r = rappel(timer, 'post', '/timer/start', userId, { body });
        if (r.alreadyRunning) return { deja_en_marche: true, activite: r.activity && r.activity.name, depuis: r.startTime };
        const logId = wlog.record(ctx, 'chrono_demarrer', a.id, null, { running: null }, { runningStart: r.startTime });
        return done({ demarre: true, activite: a.name, depuis: r.startTime }, logId);
      },
    }, WK),
    chrono_arreter: Object.assign({
      module: 'stats',
      description: "Arrête le chrono en cours et enregistre la session (note facultative). Réversible : annuler_modification retire la session et relance le chrono à son heure de début.",
      inputSchema: { type: 'object', properties: { note: { type: 'string' } }, additionalProperties: false },
      run(userId, args, ctx) {
        const before = runningRow(userId);
        if (!before) throw toolError('Aucun chrono en cours.');
        const body = {};
        if (args.note !== undefined) body.note = checkText(args.note, 500, 'Note');
        const r = rappel(timer, 'post', '/timer/stop', userId, { body });
        const entry = entryRow(userId, r.entryId);
        const logId = wlog.record(ctx, 'chrono_arreter', before.activityId, r.entryId, { running: before }, { runningStart: null, entry });
        return done({ arrete: true, entryId: r.entryId, duree: r.elapsed, message: r.message }, logId);
      },
    }, WK),
    chrono_changer: Object.assign({
      module: 'stats',
      description: "Change la catégorie (pôle ou secteur, null pour détacher) et/ou l'activité du chrono en cours. Changer d'activité enregistre la session en cours puis démarre la nouvelle. Réversible (annuler_modification).",
      inputSchema: { type: 'object', properties: { activityId: { type: 'integer' }, categorie: { type: ['string', 'null'], description: 'Nom ou clé du pôle ou secteur ; null détache.' } }, additionalProperties: false },
      run(userId, args, ctx) {
        const before = runningRow(userId);
        if (!before) throw toolError('Aucun chrono en cours.');
        if (args.activityId == null && args.categorie === undefined) throw toolError('activityId et/ou categorie requis.');
        const target = args.activityId == null ? before.activityId : memberActivity(userId, args.activityId).id;
        let entry = null, runningStart;
        if (target !== before.activityId) {
          const cat = args.categorie === undefined ? null : catKey(target, args.categorie);
          const s = rappel(timer, 'post', '/timer/stop', userId, { body: {} });
          entry = entryRow(userId, s.entryId);
          try {
            runningStart = rappel(timer, 'post', '/timer/start', userId, { body: { activityId: target, category: cat } }).startTime;
          } catch (e) { // échec partiel : la session est déjà enregistrée ; on le journalise pour que ce soit annulable
            const j = wlog.record(ctx, 'chrono_changer', before.activityId, entry && entry.id, { running: before }, { runningStart: null, entry });
            throw toolError(e.message + " La session en cours a été enregistrée et le nouveau chrono n'a pas démarré (annuler_modification journal=" + j + ' rétablit le chrono).');
          }
        } else {
          rappel(timer, 'post', '/timer/category', userId, { body: { category: catKey(target, args.categorie) } });
          runningStart = before.startTime;
        }
        const logId = wlog.record(ctx, 'chrono_changer', before.activityId, entry && entry.id, { running: before }, { runningStart, entry });
        return done({ change: true, chrono: lire(timer, '/timer/status', userId) }, logId);
      },
    }, WK),

    // ------------------------------------------------------------ Feuille de temps
    lire_feuille_de_temps: {
      module: 'stats',
      description: "Feuille de temps de l'utilisateur : grille et répartition. periode = semaine, mois, periode ou annee ; decalage = nombre de périodes en arrière (0 = en cours). Avec activityId : la feuille de cette activité (semaine, mois ou periode).",
      inputSchema: { type: 'object', properties: { periode: { type: 'string', enum: ['semaine', 'mois', 'periode', 'annee'] }, decalage: { type: 'integer', minimum: 0 }, activityId: { type: 'integer' } }, additionalProperties: false },
      run(userId, args) {
        const p = args.periode || 'semaine', off = args.decalage == null ? 0 : Number(args.decalage);
        if (!['semaine', 'mois', 'periode', 'annee'].includes(p)) throw toolError('periode invalide.');
        if (!Number.isInteger(off) || off < 0 || off > 600) throw toolError('decalage : entier de 0 à 600.');
        const k = { semaine: ['week', 'weekOffset'], mois: ['month', 'monthOffset'], periode: ['period', 'periodOffset'], annee: ['year', 'yearOffset'] }[p];
        if (args.activityId != null) {
          if (p === 'annee') throw toolError("Par activité : semaine, mois ou periode.");
          const a = memberActivity(userId, args.activityId);
          return lire(catstats, '/category-timesheet', userId, { activityId: String(a.id), period: k[0], [k[1]]: String(off) });
        }
        return lire(stats, '/stats/timesheet', userId, { period: k[0], [k[1]]: String(off) });
      },
    },
    ajouter_entree_temps: Object.assign({
      module: 'stats',
      description: "Ajoute une entrée de temps (session passée) à une activité de l'utilisateur : debut et fin en ISO, catégorie (pôle ou secteur) obligatoire, note facultative. Mêmes règles que l'app (pas de chevauchement, 24 h au plus, 48 h en arrière). Réversible (annuler_modification).",
      inputSchema: { type: 'object', properties: { activityId: { type: 'integer' }, debut: { type: 'string' }, fin: { type: 'string' }, categorie: { type: 'string' }, note: { type: 'string' } }, required: ['activityId', 'debut', 'fin', 'categorie'], additionalProperties: false },
      run(userId, args, ctx) {
        const a = memberActivity(userId, args.activityId);
        const body = { activityId: a.id, startTime: iso(args.debut, 'debut'), endTime: iso(args.fin, 'fin'), category: catKey(a.id, args.categorie) };
        if (args.note !== undefined) body.note = checkText(args.note, 500, 'Note');
        const r = rappel(history, 'post', '/history', userId, { body });
        const logId = wlog.record(ctx, 'ajouter_entree_temps', a.id, r.id, null, { entry: entryRow(userId, r.id) });
        return done({ entryId: r.id, activite: a.name }, logId);
      },
    }, WK),
    corriger_entree_temps: Object.assign({
      module: 'stats',
      description: "Corrige une entrée de temps de l'utilisateur (debut, fin, activité, catégorie, note ; seuls les champs donnés changent). Mêmes règles que l'app. L'état d'avant reste au journal (annuler_modification).",
      inputSchema: { type: 'object', properties: { entryId: { type: 'integer' }, debut: { type: 'string' }, fin: { type: 'string' }, activityId: { type: 'integer' }, categorie: { type: ['string', 'null'] }, note: { type: 'string' } }, required: ['entryId'], additionalProperties: false },
      run(userId, args, ctx) {
        const before = entryRow(userId, args.entryId);
        if (!before) throw toolError('Entrée introuvable.');
        const body = {};
        const actId = args.activityId == null ? before.activityId : memberActivity(userId, args.activityId).id;
        if (args.activityId != null) body.activityId = actId;
        if (args.debut !== undefined) body.startTime = iso(args.debut, 'debut');
        if (args.fin !== undefined) body.endTime = iso(args.fin, 'fin');
        if (args.categorie !== undefined) body.category = catKey(actId, args.categorie);
        if (args.note !== undefined) body.note = checkText(args.note, 500, 'Note');
        if (!Object.keys(body).length) throw toolError('Rien à corriger.');
        rappel(history, 'put', '/history/:id', userId, { params: { id: String(before.id) }, body });
        const logId = wlog.record(ctx, 'corriger_entree_temps', before.activityId, before.id, before, { entry: entryRow(userId, before.id) });
        return done({ entryId: before.id, corrigee: true }, logId);
      },
    }, WK),

    // ------------------------------------------------------------ Statistiques (lecture seule : calculées)
    lire_statistiques: {
      module: 'stats',
      description: "Statistiques de temps de l'utilisateur (calculées, non modifiables) : portee = aujourdhui, semaine (depuis lundi) ou total (tout l'historique).",
      inputSchema: { type: 'object', properties: { portee: { type: 'string', enum: ['aujourdhui', 'semaine', 'total'] } }, required: ['portee'], additionalProperties: false },
      run(userId, args) {
        const path = { aujourdhui: '/stats/today', semaine: '/stats/week-so-far', total: '/stats' }[args.portee];
        if (!path) throw toolError('portee invalide.');
        return lire(stats, path, userId, {});
      },
    },
    lire_statistiques_activite: {
      module: 'stats',
      description: "Statistiques par pôle et secteur d'une activité de l'utilisateur (calculées, lecture seule). periode = jour, semaine, mois, periode ou annee (défaut semaine).",
      inputSchema: { type: 'object', properties: { activityId: { type: 'integer' }, periode: { type: 'string', enum: ['jour', 'semaine', 'mois', 'periode', 'annee'] } }, required: ['activityId'], additionalProperties: false },
      run(userId, args) {
        const a = memberActivity(userId, args.activityId);
        const p = { jour: 'day', semaine: 'week', mois: 'month', periode: 'period', annee: 'year' }[args.periode || 'semaine'];
        if (!p) throw toolError('periode invalide.');
        return lire(catstats, '/category-stats', userId, { activityId: String(a.id), period: p });
      },
    },

    // ------------------------------------------------------------ Stratégie
    lire_strategie: {
      module: 'roadmap',
      description: "Stratégie d'une activité (but, échéance, priorités, à ignorer). Avec categorie (« _ » = l'activité, ou pôle / secteur) : le document de stratégie de cette catégorie (propre et effectif, avec héritage).",
      inputSchema: { type: 'object', properties: { activityId: { type: 'integer' }, categorie: { type: 'string' } }, required: ['activityId'], additionalProperties: false },
      run(userId, args) {
        const a = memberActivity(userId, args.activityId);
        if (args.categorie == null) return lire(strategieRoute, '/activities/:id/strategy', userId, {}, { id: String(a.id) });
        const key = args.categorie === '_' ? '_' : resolveTarget(a.id, args.categorie).key;
        const v = lire(catStratRoute, '/activities/:id/strategie-categorie/:key', userId, {}, { id: String(a.id), key });
        return { categorie: key, propre: v.own, effectif: v.effective, document: v.doc, peut_modifier: v.canEdit };
      },
    },
    ecrire_strategie: Object.assign({
      module: 'roadmap',
      description: "Écrit la stratégie de l'activité (propriétaire seulement ; seuls les champs donnés changent) : but (300 car.), echeance (60), priorites (3 au plus, 200 car. chacune), a_ignorer (500). L'avant reste au journal (annuler_modification).",
      inputSchema: { type: 'object', properties: { activityId: { type: 'integer' }, but: { type: 'string' }, echeance: { type: 'string' }, priorites: { type: 'array', items: { type: 'string' }, maxItems: 3 }, a_ignorer: { type: 'string' } }, required: ['activityId'], additionalProperties: false },
      run(userId, args, ctx) {
        const a = memberActivity(userId, args.activityId);
        const body = {};
        if (args.but !== undefined) body.goal = checkText(args.but, 300, 'But');
        if (args.echeance !== undefined) body.deadline = checkText(args.echeance, 60, 'Échéance');
        if (args.a_ignorer !== undefined) body.ignore = checkText(args.a_ignorer, 500, 'À ignorer');
        if (args.priorites !== undefined) {
          if (!Array.isArray(args.priorites) || args.priorites.length > 3) throw toolError('priorites : 3 au plus.');
          body.priorities = args.priorites.map((p) => checkText(p, 200, 'Priorité'));
        }
        if (!Object.keys(body).length) throw toolError('Rien à écrire.');
        const avant = strategy.get(a.id);
        // Pas de scheduleReview (appel IA de Noèsis différé) : le connecteur n'en déclenche aucun. Droits comme la route (propriétaire).
        if (!lire(strategieRoute, '/activities/:id/strategy', userId, {}, { id: String(a.id) }).canEdit) throw toolError("Seul le propriétaire de l'activité peut modifier la stratégie.");
        strategy.set(a.id, userId, body);
        const logId = wlog.record(ctx, 'ecrire_strategie', a.id, null, avant, strategy.get(a.id));
        return done({ activityId: a.id, strategie: strategy.get(a.id) }, logId);
      },
    }, WK),
    ecrire_strategie_categorie: Object.assign({
      module: 'roadmap',
      description: "Modifie le document de stratégie d'une catégorie (« _ » = l'activité, ou pôle / secteur ; réservé aux responsables de cette catégorie). modifications = patch du document, comme lire_strategie le montre (familles nature, temps, taches, objectifs, personne, ajustement) ; null efface une valeur. L'avant reste au journal (annuler_modification).",
      inputSchema: { type: 'object', properties: { activityId: { type: 'integer' }, categorie: { type: 'string' }, modifications: { type: 'object', description: 'Patch du document (voir lire_strategie).' } }, required: ['activityId', 'categorie', 'modifications'], additionalProperties: false },
      run(userId, args, ctx) {
        const a = memberActivity(userId, args.activityId);
        if (!args.modifications || typeof args.modifications !== 'object' || Array.isArray(args.modifications) || !Object.keys(args.modifications).length) throw toolError('modifications : objet non vide requis.');
        if (JSON.stringify(args.modifications).length > 8000) throw toolError('modifications : trop volumineux.');
        const key = args.categorie === '_' ? '_' : resolveTarget(a.id, args.categorie).key;
        const sk = key === '_' ? '' : key;
        const avant = db.prepare('SELECT * FROM category_strategies WHERE activityId = ? AND key = ?').get(a.id, sk) || null;
        rappel(catStratRoute, 'put', '/activities/:id/strategie-categorie/:key', userId, { params: { id: String(a.id), key }, body: { doc: args.modifications } });
        const logId = wlog.record(ctx, 'ecrire_strategie_categorie', a.id, null, { cle: sk, ligne: avant }, { cle: sk });
        return done({ activityId: a.id, categorie: key, effectif: CS.effective(a.id, key) }, logId);
      },
    }, WK),

    // ------------------------------------------------------------ Calendrier (lecture)
    lire_calendrier: {
      module: 'calendar',
      description: "Jours d'une période d'un pôle (agenda de l'utilisateur : tâches placées par jour). Pour PLACER une tâche sur un jour, utilise planifier_jour.",
      inputSchema: { type: 'object', properties: { activityId: { type: 'integer' }, pole: { type: 'string' }, periode: { type: 'integer' } }, required: ['activityId', 'pole', 'periode'], additionalProperties: false },
      run(userId, args) {
        const a = memberActivity(userId, args.activityId);
        const key = resolveTarget(a.id, args.pole).key; // pôle ou secteur (porteur de périodes)
        const n = periodNumber(args.periode);
        try { return runWithTimezone(fuseauCourant || DEFAULT_TIMEZONE, () => require('../lib/calendarfeed').periodDaysForUser(userId, a.id, key, n, { sansRebalance: true })); } // lecture pure : aucun rééquilibrage
        catch (e) { throw toolError(e.statusCode ? e.message : 'Lecture impossible.'); }
      },
    },
  };

  // Fuseau facultatif sur les outils de temps, statistiques et calendrier ; validé, jamais stocké.
  Object.keys(tools).forEach((n) => {
    if (/strategie/.test(n)) return;
    const t = tools[n], run = t.run;
    t.inputSchema = Object.assign({}, t.inputSchema, { properties: Object.assign({}, t.inputSchema.properties, { fuseau: FUSEAU }) });
    t.run = function (userId, args, ctx) {
      if (args.fuseau != null && (typeof args.fuseau !== 'string' || !isValidTimezone(args.fuseau))) throw toolError('fuseau : identifiant IANA valide attendu (ex. America/Toronto).');
      fuseauCourant = args.fuseau || undefined;
      try { return run.call(this, userId, args, ctx); } finally { fuseauCourant = undefined; }
    };
  });

  // Annulations : chaque fonction rétablit l'état d'avant (journal) ; rien d'autre n'est touché.
  // Refuse d'écraser ou de supprimer une entrée modifiée (ou déjà disparue) depuis l'écriture de l'IA.
  function entreeInchangee(userId, snap) {
    const now = entryRow(userId, snap.id);
    if (!now) throw toolError('Cette entrée a disparu : annulation impossible.');
    if (JSON.stringify(now) !== JSON.stringify(snap)) throw toolError("Cette entrée a été modifiée depuis : annulation impossible (rien n'a été changé).");
  }
  function undoChrono(ctx, userId, row, before, after) {
    const cur = runningRow(userId);
    const attendu = after && after.runningStart;
    if ((cur ? cur.startTime : null) !== (attendu || null)) throw toolError('Le chrono a changé depuis : annulation impossible.');
    if (after && after.entry) { entreeInchangee(userId, after.entry); db.prepare('DELETE FROM time_entries WHERE id = ? AND userId = ?').run(after.entry.id, userId); } // la copie reste au journal
    restoreRunning(userId, before && before.running);
  }
  const undo = {
    chrono_demarrer: undoChrono, chrono_arreter: undoChrono, chrono_changer: undoChrono,
    ajouter_entree_temps(ctx, userId, row, before, after) {
      if (!after || !after.entry) throw toolError('Cette entrée a déjà disparu.');
      entreeInchangee(userId, after.entry);
      db.prepare('DELETE FROM time_entries WHERE id = ? AND userId = ?').run(after.entry.id, userId); // copie conservée au journal
    },
    corriger_entree_temps(ctx, userId, row, before, after) {
      if (!after || !after.entry) throw toolError('Annulation impossible.');
      entreeInchangee(userId, after.entry);
      const c = Object.keys(before).filter((k) => k !== 'id');
      db.prepare('UPDATE time_entries SET ' + c.map((k) => k + ' = ?').join(', ') + ' WHERE id = ? AND userId = ?').run(...c.map((k) => before[k]), before.id, userId);
    },
    ecrire_strategie(ctx, userId, row, before) {
      memberActivity(userId, row.activityId);
      const v = lire(strategieRoute, '/activities/:id/strategy', userId, {}, { id: String(row.activityId) });
      if (!v.canEdit) throw toolError("Seul le propriétaire de l'activité peut modifier la stratégie.");
      strategy.set(row.activityId, userId, { goal: before.goal, deadline: before.deadline, priorities: before.priorities, ignore: before.ignore });
    },
    ecrire_strategie_categorie(ctx, userId, row, before) {
      const key = before.cle === '' ? '_' : before.cle;
      const v = lire(catStratRoute, '/activities/:id/strategie-categorie/:key', userId, {}, { id: String(row.activityId), key });
      if (!v.canEdit) throw toolError('Seul un responsable de cette catégorie peut annuler.');
      db.prepare('DELETE FROM category_strategies WHERE activityId = ? AND key = ?').run(row.activityId, before.cle);
      if (before.ligne) { const c = Object.keys(before.ligne); db.prepare('INSERT INTO category_strategies (' + c.join(',') + ') VALUES (' + c.map(() => '?').join(',') + ')').run(...c.map((k) => before.ligne[k])); }
    },
  };
  return { tools, undo };
};
