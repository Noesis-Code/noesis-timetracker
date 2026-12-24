// Discussion avec Noèsis (19 déc. 2026, Émilien) : UNE discussion par volet et par compte, la MÊME Noèsis partout.
// Temps et Capital partagent la leur. Réponse par l'IA existante (aibudget.fetchAnthropic : clé personnelle, crédit gratuit ou IA intégrée payée,
// plafonds inchangés). Noèsis informe et propose ; ce fichier n'écrit rien dans les autres modules (les actions viennent au lot 2, en proposition validée).
const db = require('../db');
const aibudget = require('./aibudget');
const aimodels = require('./aimodels');
const boucle = require('../../public/js/boucle');
const goals = require('./goals');
const compta = require('./compta');
const goalstasks = require('./goalstasks');
const objectifs = require('./objectifs');
const modeles = require('./modeles');
const catalogue = require('./catalogue'); // variables du catalogue de la personne
const Relation = require('../../public/js/relation'); // le MÊME analyseur que l'écran
const { appeler } = require('./mcp-interne');
const { isValidTimezone, DEFAULT_TIMEZONE } = require('./dates');

db.exec(`CREATE TABLE IF NOT EXISTS noesis_discussion (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  volet TEXT NOT NULL,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  files TEXT,
  proposals TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_noesis_discussion ON noesis_discussion(userId, volet, id);`);

db.exec(`CREATE TABLE IF NOT EXISTS noesis_discussion_lu (
  userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  volet TEXT NOT NULL,
  lastReadId INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (userId, volet)
);`);

const VOLETS = { 'temps-capital': 'Temps et Capital', graphique: 'Graphique', objectifs: 'Objectifs', taches: 'Tâches', client: 'Client', team: 'Team' };
const MAX_TEXT = 2000, MAX_FILES = 3, MAX_FILE_B64 = 5 * 1024 * 1024, HISTORY = 12;
const MIMES = /^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/;
const bad = (m, s) => Object.assign(new Error(m), { status: s || 400 });

function checkVolet(v) { if (!Object.prototype.hasOwnProperty.call(VOLETS, v)) throw bad('Volet inconnu.'); return v; }

function list(userId, volet) {
  checkVolet(volet);
  const top = db.prepare('SELECT MAX(id) AS m FROM noesis_discussion WHERE userId = ? AND volet = ?').get(userId, volet);
  if (top && top.m) db.prepare('INSERT INTO noesis_discussion_lu (userId, volet, lastReadId) VALUES (?,?,?) ON CONFLICT(userId, volet) DO UPDATE SET lastReadId = excluded.lastReadId').run(userId, volet, top.m); // ouvrir le fil = tout lu
  return db.prepare('SELECT id, role, text, files, proposals, createdAt FROM noesis_discussion WHERE userId = ? AND volet = ? ORDER BY id DESC LIMIT 100').all(userId, volet).reverse()
    .map((r) => ({ id: r.id, role: r.role, text: r.text, files: r.files ? JSON.parse(r.files) : [], proposals: r.proposals ? JSON.parse(r.proposals) : null, createdAt: r.createdAt }));
}

// Liste des discussions : dernier message (date) et point « non lu » (réponse de Noèsis jamais ouverte), un élément par volet.
function resume(userId) {
  return Object.keys(VOLETS).map((v) => {
    const last = db.prepare('SELECT id, role, createdAt FROM noesis_discussion WHERE userId = ? AND volet = ? ORDER BY id DESC LIMIT 1').get(userId, v);
    const lu = db.prepare('SELECT lastReadId FROM noesis_discussion_lu WHERE userId = ? AND volet = ?').get(userId, v);
    return { volet: v, titre: VOLETS[v], last: last ? last.createdAt : null, unread: !!(last && last.role === 'assistant' && last.id > (lu ? lu.lastReadId : 0)) };
  });
}

function cleanFiles(raw) {
  const a = Array.isArray(raw) ? raw : [];
  if (a.length > MAX_FILES) throw bad('Trois pièces jointes au plus.');
  return a.map((f) => {
    const name = String((f && f.name) || 'pièce').slice(0, 120), mime = String((f && f.mime) || ''), data = String((f && f.data) || '');
    if (!MIMES.test(mime)) throw bad('Pièce jointe : image ou PDF seulement.');
    if (!data || data.length > MAX_FILE_B64 || !/^[A-Za-z0-9+/=]+$/.test(data)) throw bad('Pièce jointe illisible ou trop lourde.');
    return { name, mime, data };
  });
}

function activitiesOf(userId) {
  return db.prepare('SELECT a.id, a.name FROM activities a JOIN activity_members m ON m.activityId = a.id WHERE m.userId = ? ORDER BY a.name LIMIT 40').all(userId);
}

function tzOf(v) { return typeof v === 'string' && isValidTimezone(v) ? v : DEFAULT_TIMEZONE; }
function localNow(tz) { // « 2026-12-19 16:05 », décalage « -05:00 » (jamais stockés)
  const d = new Date(), f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: 'longOffset' }).formatToParts(d);
  const g = (t) => (f.find((x) => x.type === t) || {}).value || '';
  const off = (g('timeZoneName').replace('GMT', '') || '+00:00'); return { text: g('year') + '-' + g('month') + '-' + g('day') + ' ' + g('hour') + ':' + g('minute'), offset: off.length === 3 ? off + ':00' : (off || '+00:00') };
}
function catsOf(aid) {
  const out = [];
  (goals.categoriesForActivity(aid) || []).forEach((p) => { out.push(p.label); (goals.secteursForPole(aid, p.key) || []).forEach((s) => out.push(s.label)); });
  return out.slice(0, 30);
}
const PROTOCOLE = [
  'PROPOSITIONS : quand l\'utilisateur veut qu\'une chose soit enregistrée ou qu\'on le conduise ailleurs, terminez votre réponse par UNE dernière ligne exactement de la forme  ACTIONS: [ ... ]  (tableau JSON, 3 éléments au plus, sur une seule ligne). Sans demande claire, pas de ligne ACTIONS. Éléments possibles :',
  '{"type":"temps","activityId":N,"debut":"ISO avec décalage","fin":"ISO avec décalage","categorie":"pôle ou secteur de cette activité","note":""} — entrée de temps passée ;',
  '{"type":"depense","activityId":N,"fournisseur":"…","montant":42.5,"date":"AAAA-MM-JJ"} — dépense de la comptabilité de l\'activité (montant total payé) ;',
  '{"type":"tache","activityId":N,"titre":"…","categorie":"pôle ou secteur","echeance":"AAAA-MM-JJ ou vide"} — tâche ;',
  '{"type":"objectif","activityId":N,"niveau":"pole|secteur","pole":"pôle","secteur":"secteur si niveau secteur","titre":"…","fin":"AAAA-MM-JJ","heures_par_semaine":null} — NOUVEL objectif de l\'arbre (case libre seulement ; échéance future, 15 ans au plus) ;',
  '{"type":"objectif_echeance","objectifId":N,"fin":"AAAA-MM-JJ"} — change l\'échéance d\'un objectif existant de la liste ci-dessus (objectifId) ;',
  '{"type":"aller","cible":"temps|graphique|modeles|nouveau_modele|objectifs|taches"} — conduire l\'utilisateur à l\'écran voulu (modeles = Bibliothèque des modèles du Graphique ; nouveau_modele = ouvre la fiche vide d\'un nouveau modèle). Disponible depuis n\'importe quel volet.',
  '{"type":"modele","nouveau":true,"nom":"…","unites":{"y":{"t":"devise","u":"$"}},"variables":[{"nom":"Prix d\'Expansion","formule":"25","unite":"$"}],"relation":"V1","but":{"cible":30,"date":"2027-06-01"},"priorite":["Prix d\'Expansion"],"trace":"nom de la variable à tracer (facultatif ; sinon la dernière)","mois":240,"seuil":1000000,"base":"mois"} — (volet Graphique, aussi sans fiche ouverte) CRÉE un modèle (nouveau:true) ou MODIFIE le modèle ouvert (nouveau:false, seulement s\'il y a une fiche ouverte) : il est enregistré dans la Bibliothèque tout de suite, SANS validation ; l\'utilisateur n\'a RIEN à faire et peut le modifier ou le supprimer ensuite. Le modèle est toujours CRÉÉ (nouveau:true). OBLIGATOIRE : "base" = la FRÉQUENCE DE BASE du modèle (jour, semaine, période, mois ou année) : toute valeur de flux (revenus, dépenses…) est exprimée « par <base> » (3000 $/mois → base "mois") ; déduisez-la du texte de la personne (« 3000 $/mois », « par semaine ») ou DEMANDEZ-LA avant de créer ; sans durée le modèle est refusé. Le graphique convertit ensuite tout seul (par semaine, par année…). t = nombre de pas de la base écoulés depuis aujourd\'hui. Chaque variable peut dire "nature":"flux" (par pas de la base : revenus, dépenses ; défaut pour $) ou "stock" (capital, nombre de clients : ne se convertit pas) ; un % est un taux PAR pas de la base. OBLIGATOIRE : "unites" = {"y":{"t":type,"u":unité}} : UNE seule unité exacte, ce que mesurent les variables, dans une liste FERMÉE : t "heure" avec u heures, minutes ou jours ; t "devise" avec u $ ; t "nombre" avec u %, tâches, clients ou personnes. L\'abscisse est toujours le temps (réglé par la fréquence du graphique) : pas d\'unité X. Chaque variable garde SA PROPRE unité ("unite" : heures, minutes, jours, $, %, tâches, pers. — « pers. » = des individus, le sens vient du domaine ; sinon celle du modèle). Les variables viennent du CATALOGUE de la personne : un nom déjà au catalogue est réutilisé tel quel (son unité et sa source viennent avec) ; sinon donnez "domaine" (temps, capital, client ou team) et "unite" parmi celles du domaine (temps : heures ; capital : $, %, pers. ; client : pers., $, % ; team : pers., $, %, tâches) : la variable est alors créée une seule fois au catalogue, pour tous ses modèles. OBLIGATOIRE : "relation" = la formule qui donne le RÉSULTAT (dans l\'unité du modèle) à partir des variables numérotées dans l\'ordre du tableau V1, V2, V3… (V1 = la première variable de "variables"), avec + − × ÷ ^ %, parenthèses, √(…), sin(…), cos(…), tan(…), ln(…), log(…), π, e, t (le TEMPS ÉCOULÉ en périodes depuis aujourd\'hui : en pas de la "base" du modèle) et des nombres, ex. "V1 × V2 × (1 − V3)" ; un % compte comme une fraction. Rien d\'autre n\'est permis (pas de noms de variables, pas de texte) : une relation invalide (variable V inexistante, parenthèse non fermée, opérateur double…) est REFUSÉE avec un message, corrigez-la alors. Si l\'unité du résultat de la relation diffère de celle du modèle, un avertissement s\'affiche, sans blocage. "scenarios" : valeurs Bas/Moyen/Haut = Prudent/Réaliste/Ambitieux en unité Y, et "dates":{"Variable":"AAAA-MM-JJ"} facultatif = la date de cette valeur. "but" (facultatif, UN seul) = {"cible":nombre,"unite":l\'unité DU BUT (même liste que ci-dessus, ou "Date" pour un but daté : alors "cible":"AAAA-MM-JJ"),"date":"AAAA-MM-JJ" (facultatif, sauf si l\'unité est Date)} ; l\'unité du but peut différer de celle du modèle (sans "unite" : celle du modèle) ; "priorite" (facultatif) = noms des variables classées, les plus importantes (à ne pas changer) en premier. Un modèle enregistre aussi des RÉGLAGES DU GRAPHIQUE retrouvés à l\'ouverture (facultatifs) : "freq" fréquence J (jour), S (semaine), P (période) ou A (année) ; "pas" intervalle, selon la fréquence : J → H (1H), M (30M), Q (15M) ; S → D (1J), M (1/2J), H (2H) ; P → S (1S), D (1J), M (1/2J) ; A → P (1P), S (1S), D (1J) ; "style" B (barres) ou L (lignes). Un modèle = des variables SUR MESURE, sans aucune date, et jusqu\'à 3 SCÉNARIOS ("scenarios":[{"nom":"Prudent","valeurs":{"Rendement":3}},{"nom":"Réaliste","valeurs":{"Rendement":6}},{"nom":"Ambitieux","valeurs":{"Rendement":10}}]) qui imposent chacun leurs nombres aux variables dont la formule est un nombre simple (une variable non nommée garde la valeur du modèle) : chaque variable a un nom et une formule = un nombre (25, 5%) ou une expression avec + − × ÷, parenthèses, %, ARRONDI(x;0), MIN(a;b), MAX(a;b) et les NOMS des autres variables (leur valeur du même mois). Le nom de la variable ELLE-MÊME dans sa formule = sa valeur du mois précédent (0 le premier mois) : c\'est la boucle, ex. « Clients actifs = ARRONDI(Clients actifs × (1 − Départ) + Nouveaux; 0) ». Calcul mois par mois à partir du mois prochain, sur 18 mois par défaut ("mois" : jusqu\'à 360) ; "seuil" (facultatif) = la valeur de la courbe tracée à atteindre : l\'écran dit « Vous atteignez … en [mois année] ». Fonctions en plus : SI(condition; alors; sinon) avec > < >= <= =, et le mot « mois » = le numéro du mois (1, 2, 3…), ex. « Capital = SI(mois = 1; Capital de départ; Capital × (1 + Rendement ÷ 12)) + Revenus − Dépenses ». Une transition = une variable qui change chaque mois, ex. « Heures shifts = MAX(0; Heures shifts − 0,5) ». ACTIVITÉ d\'une variable (facultatif) : "activite":"nom exact d\'une activité de l\'utilisateur" (ex. Jacopo, Noèsis) ; sans elle, « Toutes » ; une activité inconnue est refusée. Une variable peut ne servir qu\'à la comparaison (non utilisée dans la relation) : c\'est accepté. Scénarios : ne mettez que les valeurs données par l\'utilisateur (Bas = Prudent, Moyen = Réaliste, Haut = Ambitieux), jamais de valeur inventée ; une variable « scénarios vides » = formule "" et aucune valeur. « Fréquence mensuelle » = pas de "freq" (les mois sont le pas du modèle), avec "mois" = la durée. Donnez le modèle COMPLET (60 variables au plus, noms uniques, aucune référence à une variable inexistante). Modèles types, à donner tels quels si on les demande (chiffres inventés, à remplacer par ceux de l\'utilisateur ; ne mettez jamais ses vrais chiffres sans qu\'il les ait dits) : la boucle de Noèsis (partenaires, clients, bénéfice par semaine) = ' + JSON.stringify({ unites: { y: { t: 'nombre', u: 'tâches' } }, variables: boucle.EXEMPLE_NOESIS, relation: 'V' + boucle.EXEMPLE_NOESIS.length }) + ' ; ses finances (capital qui rend un %, shifts qui diminuent, Noèsis qui monte, millionnaire) = ' + JSON.stringify({ unites: { y: { t: 'devise', u: '$' } }, variables: boucle.EXEMPLE_FINANCES, relation: 'V' + (1 + boucle.EXEMPLE_FINANCES.findIndex((v) => v.nom === 'Capital')), trace: 'Capital', mois: 240, seuil: 1000000 }) + '. LES SCÉNARIOS RESTENT VIDES : ne remplissez JAMAIS "scenarios" à la place de la personne (vide = analyse ; rempli par elle = prévision), sauf si elle le demande explicitement. Pour comparer (prudent / réaliste / ambitieux) à sa demande, mettez les trois SCÉNARIOS dans le MÊME modèle, chacun avec ses nombres (« scenarios »), jamais trois modèles. Pour « crée un modèle avec Expansion à 25 $ » : une variable « Prix d\'Expansion » = 25, sans rien demander. Si une valeur est ambiguë, prenez l\'interprétation la plus probable et dites-la en une ligne (ex. « J\'ai pris 25 $ comme prix d\'Expansion »). Dites que le modèle est créé et enregistré, ne refusez jamais. N\'inventez aucun chiffre non demandé ;',
  '{"type":"variable","nom":"Rendement du capital","unite":"%","valeur":6} — (volet Graphique) CRÉE une variable de la Bibliothèque (un nombre que l\'utilisateur peut changer : rendement, taux horaire, montant à atteindre…), enregistrée tout de suite, SANS validation. Si le nombre est une hypothèse de plusieurs scénarios, mettez-la plutôt dans un modèle.',
  'Dans le volet Objectifs, discutez de la planification avec l\'utilisateur (but, échéances, charge) avant de proposer ; au plus 3 éléments ACTIONS par réponse. Pour « la dernière session de l\'activité X », utilisez la date et l\'heure du jour et demandez la précision si vous ne pouvez pas la déduire. Dans le texte, dites seulement que vous PROPOSEZ ; l\'utilisateur valide.',
].join('\n');
function objectifsCtx(userId) {
  try { return objectifs.liste(userId, 'en_cours').slice(0, 25).map((o) => 'objectifId ' + o.id + ' : « ' + o.title + ' » (' + (o.activity && o.activity.name) + ', ' + o.level + (o.poleKey ? ' ' + o.poleKey : '') + (o.categoryKey ? '/' + o.categoryKey : '') + ', échéance ' + o.endDate + ')').join(' | ') || 'aucun'; } catch (e) { return 'illisibles'; }
}
function modeleCtx(m) { return 'SORTIE MINIMALE : une phrase de confirmation de 15 mots au plus, puis la ligne ACTIONS en JSON compact (sans espaces ni retours à la ligne), rien d\'autre. ' + (m ? 'Fiche de modèle ouverte chez l\'utilisateur (non enregistrée) : ' + JSON.stringify(m) + '.' : 'Aucune fiche de modèle n\'est ouverte : pour une demande de modèle, créez-le (nouveau:true), ne dites jamais que vous ne pouvez pas.'); }
function systemPrompt(userId, volet, tz, modele) {
  const now = localNow(tz);
  const acts = activitiesOf(userId).map((a) => a.name + ' (activityId ' + a.id + ' ; pôles/secteurs : ' + (catsOf(a.id).join(', ') || 'aucun') + ')').join(' | ') || 'aucune';
  return [
    'Vous êtes Noèsis, l\'assistante intégrée de l\'application de suivi du temps et des objectifs Noèsis. Une seule Noèsis : vous connaissez tous les volets (Temps, Capital, Graphique, Objectifs, Tâches, Client, Team), quel que soit celui où se trouve l\'utilisateur.',
    'Volet actuel de la discussion : ' + VOLETS[volet] + '. Date et heure locales : ' + now.text + ' (décalage ' + now.offset + ', fuseau ' + tz + '). Activités de l\'utilisateur : ' + acts + '. Objectifs en cours : ' + objectifsCtx(userId) + '.',
    'Règles : vouvoyez toujours ; répondez en français, en 1 à 4 phrases courtes ; ne dites jamais « IA » ni « écrivez », parlez de « Noèsis ». Vous INFORMEZ et PROPOSEZ, vous n\'avez rien modifié et ne dites jamais que c\'est fait : toute écriture (temps, dépense, tâche) sera proposée à l\'utilisateur puis validée par lui. N\'inventez ni chiffre ni donnée.',
    PROTOCOLE,
    volet === 'graphique' ? modeleCtx(modele) : '',
    'Si une pièce jointe est un reçu ou une facture, résumez ce que vous y lisez (commerçant, date, montant) et dites que vous pouvez le proposer en dépense.',
  ].join('\n');
}

function blocks(text, files) {
  const c = [];
  files.forEach((f) => c.push(f.mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: f.mime, data: f.data } }
    : { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.data } }));
  c.push({ type: 'text', text: text || '(pièce jointe)' });
  return c;
}

async function callModel(userId, system, messages, model) {
  // max_tokens relevé : réponse + ligne ACTIONS
  let stopDur = null; const t0 = Date.now(), controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), aimodels.timeoutMs('discussion'));
  try {
    let dTimer; const dur = new Promise((_, rej) => { dTimer = setTimeout(() => { controller.abort(); rej(new Error('délai dépassé')); }, aimodels.timeoutMs('discussion') + 500); }); dur.catch(() => {}); stopDur = () => clearTimeout(dTimer); // abandon propre même si l'appel ignore le signal
    const res = await Promise.race([dur, aibudget.fetchAnthropic('discussion', 'https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: controller.signal,
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: model || aimodels.strongModel(), max_tokens: 1600, temperature: 0.3, system, messages }),
    }, userId)]);
    if (!res.ok) throw new Error('Anthropic HTTP ' + res.status);
    const body = await Promise.race([dur, res.json()]);
    const u = body.usage || {}; console.log('[discussion-noesis] appel ' + (model || 'fort') + ' : ' + (Date.now() - t0) + ' ms, contexte ' + (system.length + JSON.stringify(messages).length) + ' car., ' + (u.input_tokens || '?') + ' jetons entrée / ' + (u.output_tokens || '?') + ' sortie');
    const b = Array.isArray(body.content) ? body.content.find((x) => x.type === 'text') : null;
    return b ? String(b.text || '').trim() : '';
  } finally { clearTimeout(timer); if (stopDur) stopDur(); }
}

function cleanModele(a, userId) { // valide un modèle (fiche) : variables { nom, formule } en texte court ; null si rien ; { erreur } si une formule est fausse
  if (!a || typeof a !== 'object') return null;
  const nom = String(a.nom == null ? '' : a.nom).trim().slice(0, 80), variables = []; let erreurCat = '';
  (Array.isArray(a.variables) ? a.variables : []).slice(0, boucle.MAX_VARIABLES).forEach((v) => {
    if (!v || typeof v !== 'object') return;
    const n = String(v.nom == null ? '' : v.nom).trim().slice(0, 60), f = String(v.formule == null ? '' : v.formule).trim().slice(0, 300);
    if (n || f) {
      const o = { nom: n, formule: f }; if (v.nature === 'flux' || v.nature === 'stock') o.flux = v.nature === 'flux'; if (typeof v.unite === 'string' && v.unite.trim()) o.unite = v.unite.trim().slice(0, 12);
      let actId = null; if (userId && v.activite != null && String(v.activite).trim() !== '') { const ac = catalogue.activiteParNom(userId, v.activite); if (!ac) { erreurCat = '« ' + n + ' » : activité inconnue « ' + String(v.activite).slice(0, 40) + ' » (donnez le nom exact d’une de vos activités)'; return; } actId = ac.id; }
      if (userId && n) { // le CATALOGUE : un nom déjà connu est réutilisé tel quel (unité et source du catalogue) ; sinon, avec un domaine, la variable y est créée une seule fois (mêmes règles que l'écran)
        const dej = catalogue.trouver(userId, n);
        if (dej) { o.unite = dej.unite; o.cat = dej.id; if (dej.src) o.src = dej.src; }
        else if (v.domaine != null && v.domaine !== '') { try { const c = catalogue.creer(userId, { domaine: String(v.domaine), nom: n, unite: v.unite, activite: actId }); o.unite = c.unite; o.cat = c.id; } catch (e) { erreurCat = '« ' + n + ' » : ' + e.message; } }
      }
      variables.push(o);
    }
  });
  if (erreurCat) return { erreur: erreurCat };
  if (!variables.length) return null;
  const erreur = variables.some((v) => !v.nom) ? 'chaque variable a un nom' : boucle.verifier(variables, { mois: Math.round(Number(a.mois)) || undefined }); if (erreur) return { erreur };
  const un = a.unites && typeof a.unites === 'object' ? a.unites : null, ty = { heure: ['heures', 'minutes', 'jours'], devise: ['$'], nombre: ['%', 'tâches', 'pers.', 'clients', 'personnes'] }, z = un && un.y;
  if (!z || !ty[z.t] || !ty[z.t].includes(z.u)) return { erreur: 'indiquez l’unité du modèle, exacte et dans la liste : heures, minutes, jours (t "heure"), $ (t "devise"), %, tâches, clients, personnes (t "nombre"), par exemple "unites":{"y":{"t":"devise","u":"$"}}' };
  const rel = typeof a.relation === 'string' ? a.relation.trim() : '', rv = rel ? Relation.valider(rel, variables.length) : { ok: false, erreur: 'relation absente : donnez "relation", ex. "V1 × V2"' };
  if (!rv.ok) return { erreur: 'relation refusée (' + rv.erreur + ')' };
  const BASES = { j: 'J', jour: 'J', jours: 'J', s: 'S', semaine: 'S', semaines: 'S', p: 'P', periode: 'P', 'période': 'P', m: 'M', mois: 'M', a: 'A', an: 'A', annee: 'A', 'année': 'A', ans: 'A' }, base = BASES[String(a.base == null ? '' : a.base).trim().toLowerCase()];
  if (!base) return { erreur: 'indiquez la fréquence de base du modèle : "base" = jour, semaine, période, mois ou année. Une valeur sans durée ne veut rien dire (3000 $ par quoi ?) : chaque montant (revenu, dépense…) est « par <base> », ex. "base":"mois" pour 3000 $/mois' };
  const out = { nom, variables, relation: rel, base, unites: { y: { t: z.t, u: z.u } } }; if (['J', 'S', 'P', 'A'].includes(a.freq)) { out.freq = a.freq; if (typeof a.pas === 'string') out.pas = a.pas; if (a.style === 'B' || a.style === 'L') out.style = a.style; } if (a.but && typeof a.but === 'object') out.but = a.but; if (Array.isArray(a.priorite)) out.priorite = a.priorite; const tr = String(a.trace || '').trim().slice(0, 60); if (tr) out.trace = tr;
  const mois = Math.round(Number(a.mois)); if (mois >= 1 && mois <= 360) out.mois = mois;
  if (a.seuil !== '' && a.seuil != null && Number.isFinite(Number(a.seuil))) out.seuil = Number(a.seuil);
  if (Array.isArray(a.scenarios)) { const sc = []; a.scenarios.slice(0, 3).forEach((s) => { const n = String((s && s.nom) || '').trim().slice(0, 30); if (!n) return; const val = {}; Object.keys((s && s.valeurs) || {}).forEach((k) => { const x = Number(s.valeurs[k]); if (Number.isFinite(x) && s.valeurs[k] !== '' && s.valeurs[k] != null) val[k.slice(0, 60)] = x; }); const so = { nom: n, valeurs: val }; if (s && s.dates && typeof s.dates === 'object') so.dates = s.dates; sc.push(so); }); if (sc.length) out.scenarios = sc; }
  return out;
}
// Un modèle proposé par Noèsis est enregistré ICI (même validation que l'écran : unités Y/X, variables de la même unité que Y, but, priorité) ; l'utilisateur n'a rien à faire. Une erreur claire revient dans la réponse, pour que Noèsis corrige au tour suivant.
function creerModeles(userId, parsed) {
  const echecs = []; if (!parsed.proposals) return echecs;
  parsed.proposals = parsed.proposals.filter((p) => {
    if (p.type !== 'modele' || !p.data) return true;
    const { nouveau, nom, ...reste } = p.data;
    try { const r = modeles.creer(userId, { nom: nom || 'Sans nom', donnees: reste }); p.data.id = r.id; p.titre = 'Modèle créé'; return true; } catch (e) { echecs.push('Le modèle n’a pas été créé : ' + e.message); return false; }
  });
  if (!parsed.proposals.length) parsed.proposals = null; return echecs;
}
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const ALLER = ['temps', 'graphique', 'modeles', 'nouveau_modele', 'objectifs', 'taches'];
function member(userId, aid) { const id = Number(aid); return Number.isInteger(id) ? db.prepare('SELECT a.id, a.name FROM activities a JOIN activity_members m ON m.activityId = a.id WHERE a.id = ? AND m.userId = ?').get(id, userId) : null; }
function resolveCat(aid, wanted) {
  const w = String(wanted || '').trim().toLowerCase(); if (!w) return null;
  const poles = goals.categoriesForActivity(aid) || [];
  for (const p of poles) if (p.key.toLowerCase() === w || String(p.label).toLowerCase() === w) return { key: p.key, label: p.label };
  for (const p of poles) for (const s of (goals.secteursForPole(aid, p.key) || [])) if (s.key.toLowerCase() === w || String(s.label).toLowerCase() === w) return { key: s.key, label: s.label };
  return null;
}
const hm = (iso, tz) => new Intl.DateTimeFormat('fr-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
// Ligne ACTIONS du modèle -> propositions validées (jamais exécutées ici). Une proposition invalide est écartée en silence.
function parseActions(userId, raw, tz) {
  const m = /\n?\s*ACTIONS:\s*(\[.*\])\s*$/s.exec(raw);
  if (!m) return { text: raw, proposals: null };
  const text = raw.slice(0, m.index).trim(); let arr;
  try { arr = JSON.parse(m[1]); } catch (e) { return { text, proposals: null }; }
  const out = [], notes = [];
  (Array.isArray(arr) ? arr : []).slice(0, 3).forEach((a) => {
    try {
      if (!a || typeof a !== 'object') return;
      if (a.type === 'modele') { const mo = cleanModele(a, userId); if (mo && mo.erreur) notes.push('Le modèle n’a pas été créé : ' + mo.erreur.replace(/\.$/, '') + '.'); else if (mo) out.push({ type: 'modele', status: 'done', titre: a.nouveau === false ? 'Modèle modifié' : 'Modèle créé', apres: (mo.nom || 'Sans nom') + ' · ' + mo.variables.length + ' variable(s)', data: Object.assign({ nouveau: a.nouveau !== false }, mo) }); return; }
      if (a.type === 'variable') { const nom = String(a.nom || '').trim().slice(0, 80), val = Number(a.valeur); if (nom) out.push({ type: 'variable', status: 'done', titre: 'Variable créée', apres: nom + (Number.isFinite(val) ? ' · ' + val + (a.unite ? ' ' + String(a.unite).slice(0, 20) : '') : ''), data: { nom, unite: String(a.unite || '').trim().slice(0, 20), valeur: Number.isFinite(val) ? val : null } }); return; }
      if (a.type === 'aller') { if (ALLER.includes(a.cible)) out.push({ type: 'aller', cible: a.cible, status: 'pending', titre: 'Ouvrir l’écran', apres: { temps: 'Temps', graphique: 'Graphique', modeles: 'Bibliothèque des modèles', nouveau_modele: 'Nouveau modèle', objectifs: 'Objectifs', taches: 'Tâches' }[a.cible] }); return; }
      if (a.type === 'objectif_echeance') {
        const o = objectifs.liste(userId, 'en_cours').find((x) => x.id === Number(a.objectifId)); if (!o || !/^\d{4}-\d{2}-\d{2}$/.test(String(a.fin)) || a.fin === o.endDate) return;
        objectifs.checkEcheance({ endDate: a.fin, startDate: o.startDate }, o.startDate);
        out.push({ type: 'objectif_echeance', status: 'pending', titre: 'Échéance d’un objectif', avant: '« ' + o.title + ' » · ' + o.endDate, apres: '« ' + o.title + ' » · ' + a.fin, data: { id: o.id, endDate: a.fin } }); return;
      }
      const act = member(userId, a.activityId); if (!act) return;
      if (a.type === 'objectif') {
        const pole = resolveCat(act.id, a.pole); if (!pole) return;
        let sect = null; if (a.niveau === 'secteur') { sect = resolveCat(act.id, a.secteur); if (!sect || sect.key === pole.key) return; } else if (a.niveau !== 'pole') return;
        const titre = String(a.titre || '').trim().slice(0, 120), h = a.heures_par_semaine == null ? null : Number(a.heures_par_semaine);
        if (!titre || !/^\d{4}-\d{2}-\d{2}$/.test(String(a.fin)) || (h != null && (!Number.isFinite(h) || h <= 0 || h > 1000))) return;
        const body = { activityId: act.id, title: titre, level: a.niveau, poleKey: pole.key, categoryKey: sect ? sect.key : null, endDate: a.fin, dateFixe: true, hoursPerWeek: h, sansIA: true };
        objectifs.checkEcheance(body, null, true); // lève si l'échéance est invalide : proposition écartée
        const occ = objectifs.occupant(userId, body);
        out.push({ type: 'objectif', status: 'pending', titre: 'Objectif de l’arbre', avant: occ ? 'Case occupée par « ' + occ.title + ' » (' + occ.endDate + ')' : 'Case libre', apres: act.name + ' · ' + pole.label + (sect ? ' › ' + sect.label : '') + ' · « ' + titre + ' » · ' + a.fin + (h ? ' · ' + h + ' h/semaine' : ''), blocked: !!occ, data: { body } });
        if (occ) out.pop();
        return;
      }
      if (a.type === 'temps') {
        if (!ISO.test(String(a.debut)) || !ISO.test(String(a.fin)) || !(new Date(a.fin) > new Date(a.debut))) return;
        const cat = resolveCat(act.id, a.categorie); if (!cat) return;
        out.push({ type: 'temps', status: 'pending', titre: 'Entrée de temps', avant: 'Rien d’enregistré', apres: act.name + ' · ' + cat.label + ' · ' + hm(a.debut, tz) + ' → ' + hm(a.fin, tz).slice(11),
          data: { activityId: act.id, startTime: new Date(a.debut).toISOString(), endTime: new Date(a.fin).toISOString(), category: cat.key, note: String(a.note || '').slice(0, 500) } });
      } else if (a.type === 'depense') {
        const cents = Math.round(Number(a.montant) * 100), sup = String(a.fournisseur || '').trim().slice(0, 80);
        if (!Number.isInteger(cents) || cents <= 0 || cents > compta.MAX_CENTS || !sup || !compta.isDate(String(a.date))) return;
        out.push({ type: 'depense', status: 'pending', titre: 'Dépense', avant: 'Rien d’enregistré', apres: act.name + ' · ' + sup + ' · ' + (cents / 100).toFixed(2).replace('.', ',') + ' $ · ' + a.date + ' (total, sans calcul de taxes)',
          data: { activityId: act.id, supplier: sup, amount: cents, date: String(a.date) } });
      } else if (a.type === 'tache') {
        const t = String(a.titre || '').trim().slice(0, 300), cat = resolveCat(act.id, a.categorie); if (!t || !cat) return;
        const due = /^\d{4}-\d{2}-\d{2}$/.test(String(a.echeance || '')) ? String(a.echeance) : null;
        out.push({ type: 'tache', status: 'pending', titre: 'Tâche', avant: 'Rien d’enregistré', apres: act.name + ' · ' + cat.label + ' · ' + t + (due ? ' · pour le ' + due : ''), data: { activityId: act.id, key: cat.key, label: t, dueDate: due } });
      }
    } catch (e) { /* proposition écartée */ }
  });
  return { text: notes.length ? (text + ' ' + notes.join(' ')).trim() : text, proposals: out.length ? out : null, erreurs: notes.length };
}

// Valide (ou refuse) UNE proposition d'un message de Noèsis : seul moment où quelque chose est écrit, au nom du compte, par les routes et fonctions de l'app.
function decide(userId, messageId, index, accept) {
  const row = db.prepare('SELECT id, volet, proposals FROM noesis_discussion WHERE id = ? AND userId = ? AND role = ?').get(Number(messageId), userId, 'assistant');
  const list = row && row.proposals ? JSON.parse(row.proposals) : null, p = list && list[Number(index)];
  if (!p) throw bad('Proposition introuvable.', 404);
  if (p.status !== 'pending') throw bad('Cette proposition a déjà reçu une réponse.', 409);
  if (accept && p.type !== 'aller') {
    const d = p.data;
    if (p.type === 'objectif_echeance') { try { objectifs.modifierEcheance(userId, d.id, d.endDate); } catch (e) { throw bad(e && e.statusCode ? e.message : 'Échéance refusée.'); } }
    else if (p.type === 'objectif') {
      if (!member(userId, d.body.activityId)) throw bad('Activité introuvable.', 403);
      try { objectifs.checkEcheance(d.body, null, true); if (objectifs.occupant(userId, d.body)) throw bad('Cette case est maintenant occupée : rien n’a été remplacé.', 409); objectifs.creer(userId, d.body); }
      catch (e) { throw e && e.status ? e : bad(e && e.statusCode ? e.message : 'Objectif refusé.'); }
    } else
    if (!member(userId, d.activityId)) throw bad('Activité introuvable.', 403);
    if (p.type === 'temps') {
      const body = { activityId: d.activityId, startTime: d.startTime, endTime: d.endTime, category: d.category }; if (d.note) body.note = d.note;
      const r = appeler(require('../routes/history'), 'post', '/history', userId, { body });
      if (r.status >= 400) throw bad((r.body && r.body.error) || 'Refusé.');
    } else if (p.type === 'depense') {
      if (!compta.activityAllowed(userId, d.activityId)) throw bad('La comptabilité n’est pas activée pour cette activité.', 403);
      try { compta.createEntry(userId, d.activityId, { type: 'ach', date: d.date, supplier: d.supplier, category: '6400', amount: d.amount, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: true, receipt: false }); }
      catch (e) { throw bad(e && e.status ? e.message : 'Dépense refusée.'); }
    } else if (p.type === 'tache') {
      try { goalstasks.addCategoryTask(d.activityId, userId, d.key, d.label, d.dueDate ? { dueDate: d.dueDate } : {}); }
      catch (e) { throw bad(e && e.statusCode ? e.message : 'Tâche refusée.'); }
    }
  }
  p.status = accept ? 'done' : 'refused';
  db.prepare('UPDATE noesis_discussion SET proposals = ? WHERE id = ?').run(JSON.stringify(list), row.id);
  return { proposals: list, volet: row.volet };
}

// Tours en cours (un par compte et par volet) : le tour va jusqu'au bout sur le serveur même si le client est parti (fermeture, autre page, application en arrière-plan) ;
// à la réouverture, le client relit l'historique et ce marqueur pour afficher l'attente (chrono) ou la réponse arrivée entre-temps.
const enCours = new Map();
const filesTour = new Map(); // file d'attente : un seul tour à la fois par compte et par volet, les messages envoyés pendant l'attente passent à la suite
function pendingMs(userId, volet) { const e = enCours.get(userId + '|' + volet); return e ? Date.now() - e.t : null; }
// Envoie un message ; renvoie { messages: [message de l'utilisateur, réponse de Noèsis] } ou { messages: [..], notice } si l'IA est indisponible.
async function send(userId, volet, rawText, rawFiles, rawTz, rawModele) {
  checkVolet(volet);
  const text = String(rawText || '').trim().slice(0, MAX_TEXT), files_ = cleanFiles(rawFiles), files = files_;
  if (!text && !files.length) throw bad('Message vide.');
  const now = new Date().toISOString();
  const meta = files.map((f) => ({ name: f.name, mime: f.mime }));
  const uid = db.prepare('INSERT INTO noesis_discussion (userId, volet, role, text, files, createdAt) VALUES (?,?,?,?,?,?)').run(userId, volet, 'user', text, meta.length ? JSON.stringify(meta) : null, now).lastInsertRowid;
  const mine = { id: Number(uid), role: 'user', text, files: meta, proposals: null, createdAt: now };
  const key = userId + '|' + volet, e0 = enCours.get(key) || { t: Date.now(), n: 0 }; e0.n++; enCours.set(key, e0);
  const prev = filesTour.get(key) || Promise.resolve();
  const run = prev.then(() => tour(userId, volet, uid, text, files_, mine, rawTz));
  filesTour.set(key, run.catch(() => {}));
  try { return await run; } finally { const e = enCours.get(key); if (e && --e.n <= 0) enCours.delete(key); else if (e) e.t = Date.now(); }
}
// Chaque tour DOIT finir par une sortie dans l'historique : la réponse, ou un message d'échec court (le sondage de l'écran le trouve et arrête « Noèsis réfléchit »).
function echec(userId, volet, mine, texte, extra) {
  let id = 0; try { id = Number(db.prepare('INSERT INTO noesis_discussion (userId, volet, role, text, createdAt) VALUES (?,?,?,?,?)').run(userId, volet, 'assistant', texte, new Date().toISOString()).lastInsertRowid); } catch (e) { console.error('[discussion-noesis] échec non enregistré', e && e.message); }
  return Object.assign({ messages: [mine, { id, role: 'assistant', text: texte, files: [], proposals: null, createdAt: new Date().toISOString() }] }, extra || {});
}
async function tour(userId, volet, uid, text, files, mine, rawTz) {
  const prior = db.prepare('SELECT role, text FROM noesis_discussion WHERE userId = ? AND volet = ? AND id != ? ORDER BY id DESC LIMIT ?').all(userId, volet, uid, HISTORY).reverse();
  const msgs = prior.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text }));
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  const merged = []; msgs.forEach((m) => { const l = merged[merged.length - 1]; if (l && l.role === m.role) l.content += '\n' + m.content; else merged.push(m); });
  if (merged.length && merged[merged.length - 1].role === 'user') merged.pop(); // alternance stricte : on repart d'un dernier message de Noèsis
  merged.push({ role: 'user', content: blocks(text, files) });
  try {
    const tz = tzOf(rawTz), sys = systemPrompt(userId, volet, tz, null), t0 = Date.now();
    // Tour simple (hors Graphique, sans pièce jointe, message court) : modèle rapide d'abord ; repli sur le fort si la réponse est vide ou si les actions annoncées sont illisibles.
    const fm = aimodels.fastModelRaw(), rapide = !files.length && text.length <= 400 && fm && fm !== 'off';
    let full = '', parsed = null;
    if (rapide) { try { full = await callModel(userId, sys, merged, fm); parsed = parseActions(userId, full, tz); if (!parsed.text || (/ACTIONS\s*:/.test(full) && !(parsed.proposals && parsed.proposals.length)) || parsed.erreurs) parsed = null; } catch (e) { if (e && (e.aiBlocked || e.aiUnsupported)) throw e; parsed = null; } }
    if (!parsed) { full = await callModel(userId, sys, merged); parsed = parseActions(userId, full, tz); }
    console.log('[discussion-noesis] tour ' + volet + ' : ' + (Date.now() - t0) + ' ms au total' + (rapide ? (parsed && full ? '' : '') : ' (modèle fort d\'emblée)'));
    const reply = parsed.text;
    if (!reply) return echec(userId, volet, mine, 'Noèsis n’a pas pu répondre. Réessayez dans un instant.');
    const rt = new Date().toISOString(), echecs = creerModeles(userId, parsed); if (echecs.length) parsed.text = (parsed.text + '\n\n' + echecs.join(' ')).trim(); // Noèsis crée le modèle du début à la fin, sans écran
    const rid = db.prepare('INSERT INTO noesis_discussion (userId, volet, role, text, proposals, createdAt) VALUES (?,?,?,?,?,?)').run(userId, volet, 'assistant', reply, parsed.proposals ? JSON.stringify(parsed.proposals) : null, rt).lastInsertRowid;
    return { messages: [mine, { id: Number(rid), role: 'assistant', text: reply, files: [], proposals: parsed.proposals, createdAt: rt }] };
  } catch (err) {
    if (err && err.aiBlocked) return echec(userId, volet, mine, err.message, { blocked: true });
    if (err && err.aiUnsupported) return echec(userId, volet, mine, 'Cette pièce jointe n’est pas prise en charge avec votre fournisseur.');
    console.error('[discussion-noesis]', err && err.message);
    return echec(userId, volet, mine, 'Noèsis n’a pas pu répondre à temps. Réessayez dans un instant.');
  }
}


module.exports = { pendingMs, creerModeles, list, resume, send, decide, parseActions, VOLETS, checkVolet, activitiesOf };
