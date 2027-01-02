// Module « Management » (maquette v9) : un document JSON par ACTIVITÉ et par compte entreprise (activity_members.managementOn allumé), avec numéro de version (contrôle de concurrence).
// Les données du personnel qu'il contient (Loi 25) vivent dans management_act_docs : supprimées avec le compte ou l'activité, incluses dans l'export.
// Ancienne table management_docs (un document par compte, avant le 16 déc. 2026) : reprise une seule fois par la première activité qui enregistre, puis la ligne est effacée.
// Aucun contenu n'est journalisé.
const db = require('../db');
const responsables = require('./responsables');
const recur = require('./managementrec'); // tâches récurrentes et listes de contrôle (fonctions pures)

const MAX_BYTES = 1024 * 1024;
const MAX_INC = 200, MAX_INC_TXT = 1000; // incidents signalés conservés (les plus anciens réglés sont purgés au-delà) et longueur du message
const MAX_NOTES = 20, MAX_NOTE_TXT = 500, MAX_NOTE_KEYS = 2000; // notes sur une tâche : par tâche, longueur
const MAX_FILS = 300, MAX_FILS_BYTES = 250 * 1024, FIL_KEEP_DAYS = 60; // fils de messages (option « fils », 2 janv. 2027) : fils au plus, taille totale des notes, conservation après la clôture de la tâche ou de l'incident
const MAX_CONG = 200, MAX_CONG_WHY = 200, MAX_CONG_DAYS = 60, CONG_PAST_DAYS = 7; // demandes de congé conservées (les plus anciennes décidées sont purgées au-delà), longueur du motif, durée d'une demande, retard toléré sur la date de début
const MAX_LOG = 500; // entrées du journal conservées : les plus récentes d'abord, les plus anciennes sont purgées

// L'activité existe, la personne en est membre et y a allumé « Management ».
function isOn(userId, activityId) {
  const r = db.prepare('SELECT managementOn FROM activity_members WHERE userId = ? AND activityId = ?').get(userId, activityId);
  return !!r && r.managementOn === 1;
}

function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }

function get(userId, activityId) {
  const r = db.prepare('SELECT doc, version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(userId, activityId);
  if (r) return { doc: parse(r.doc), version: r.version };
  const old = db.prepare('SELECT doc FROM management_docs WHERE userId = ?').get(userId); // reprise de l'ancien document du compte
  return { doc: old ? parse(old.doc) : null, version: 0 };
}

// Organisation : sites (SITES[clé] = { n, ent }), entreprises (ENT), employés (P : poste, site, responsable direct `boss`). On ne contrôle que les rubriques présentes (un ancien
// document partiel reste accepté) ; les références doivent exister et la hiérarchie ne doit pas boucler. Renvoie un message d'erreur ou null.
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x, min, max) => typeof x === 'string' && x.trim().length >= min && x.length <= max;
// Instant ISO (UTC, posé par le client pour l'heure prévue `due`, par le serveur pour `doneAt`), borné à 2000-2099.
const isoOk = (x) => { if (typeof x !== 'string' || x.length > 40) return false; const m = Date.parse(x); return !isNaN(m) && m >= Date.UTC(2000, 0, 1) && m < Date.UTC(2100, 0, 1); };
const dayNum = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const dayOk = (s) => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const t = dayNum(s); return new Date(t).toISOString().slice(0, 10) === s && s >= '2000-01-01' && s < '2100-01-01'; };
const hasCo = (t, id) => !!id && Array.isArray(t.co) && t.co.includes(id);
// Fin d'une tâche : doneAt (instant) et, si terminée avant l'heure prévue, aheadH (heures d'avance, 0,1 près) ; effacés si la tâche n'est plus terminée.
function setAhead(t) {
  delete t.aheadH;
  if (!isoOk(t.due) || !isoOk(t.doneAt)) return;
  const h = Math.round((Date.parse(t.due) - Date.parse(t.doneAt)) / 36e5 * 10) / 10;
  if (h > 0) t.aheadH = h;
}
function markDone(t, done, byName) {
  if (!done) { delete t.doneAt; delete t.aheadH; delete t.doneBy; return; }
  t.doneAt = new Date().toISOString(); setAhead(t);
  if (t.rid && byName) t.doneBy = String(byName).slice(0, 60); // occurrence d'une tâche récurrente : qui l'a faite (et doneAt : quand)
}
function stampDone(doc, byName) { // document enregistré en entier (Direction) : mêmes champs, posés par le serveur
  if (!doc || !Array.isArray(doc.T)) return;
  doc.T.forEach((t) => {
    if (!isObj(t)) return;
    if (t.st !== 'done') { delete t.doneAt; delete t.aheadH; delete t.doneBy; return; }
    if (!isoOk(t.doneAt)) { t.doneAt = new Date().toISOString(); if (t.rid) t.doneBy = String(byName || 'Direction').slice(0, 60); }
    if (t.doneBy !== undefined && !(t.rid && typeof t.doneBy === 'string' && t.doneBy.length <= 60)) delete t.doneBy;
    setAhead(t);
  });
}
const OPT_KEYS = ['chrono', 'pointage', 'fils']; // options du module (Réglages, Options) ; chaque étape ajoute la sienne ; absentes = éteintes
const optOn = (doc, k) => !!doc && isObj(doc.OPT) && doc.OPT[k] === 1;
// Lien d'une tâche vers un objectif hebdomadaire du plan collectif : copie { id, l (intitulé tronqué à 120), p (pôle) }, posée par le serveur.
const obOk = (x) => isObj(x) && Number.isInteger(x.id) && x.id > 0 && typeof x.l === 'string' && x.l.length <= 120 && (x.p === undefined || (typeof x.p === 'string' && x.p.length <= 40)) && Object.keys(x).every((k) => k === 'id' || k === 'l' || k === 'p');
// Champs écrits par le serveur seulement (ops task.obj et chrono.info) : un PUT de la Direction ne peut ni les injecter ni les effacer ; les totaux calculés (TM, OBJ, CH) ne sont jamais enregistrés.
function keepServerOwned(doc, prev) {
  delete doc.TM; delete doc.OBJ; delete doc.CH; delete doc.PT; // PT (pointages) : calculé à la lecture, jamais enregistré
  const pt = new Map(list(prev && prev.T).filter(isObj).map((t) => [String(t.id), t])), pp = new Map(people(prev).filter(isObj).map((x) => [x.id, x]));
  list(doc.T).forEach((t) => { if (!isObj(t)) return; const o = pt.get(String(t.id)); if (o && isObj(o.ob)) t.ob = o.ob; else delete t.ob; });
  people(doc).forEach((x) => { if (!isObj(x)) return; const o = pp.get(x.id); if (o && o.ci) x.ci = o.ci; else delete x.ci; if (o && o.pi) x.pi = o.pi; else delete x.pi; });
}
const MAX_PROD = 100, MAX_PRIX = 1e6;
const cents = (n) => Math.round(n * 100) / 100;
// Bilan envoyé : copie figée { l: [{ n, p, q }], t } (nom et prix unitaire AU MOMENT de l'envoi). Ancien format (produits d'exemple) : { idProduit: quantité }, conservé tel quel.
function bilanOk(b) {
  if (!isObj(b)) return false;
  if (Array.isArray(b.l)) {
    return b.l.length <= MAX_PROD && b.l.every((x) => isObj(x) && str(x.n, 1, 60) && Number.isFinite(x.p) && x.p >= 0 && x.p <= MAX_PRIX && Number.isFinite(x.q) && x.q >= 0 && x.q <= 1e6) && Number.isFinite(b.t) && b.t >= 0;
  }
  const ks = Object.keys(b);
  return ks.length <= 100 && ks.every((k) => /^[\w-]{1,40}$/.test(k) && Number.isFinite(b[k]) && b[k] >= 0 && b[k] <= 1e6);
}
// Le total d'un bilan est toujours recalculé ici (jamais pris du client).
function stampBilans(doc) {
  if (!doc || !isObj(doc.BIL)) return;
  Object.keys(doc.BIL).forEach((k) => { const b = doc.BIL[k]; if (isObj(b) && Array.isArray(b.l)) b.t = cents(b.l.reduce((a, x) => a + x.p * x.q, 0)); });
}
function validateOrg(doc, memberIds, oldUids, oldHeritier) {
  const ents = new Set(), sites = new Set(), people = new Map(), uids = new Set();
  if ('heritier' in doc && doc.heritier !== '' && doc.heritier !== null) { // héritier désigné : membre de l'activité qui reprend le module si le compte de la Direction est supprimé
    if (!str(doc.heritier, 1, 40)) return 'Héritier invalide.';
    if (memberIds && !memberIds.has(doc.heritier) && doc.heritier !== oldHeritier) return 'L’héritier doit être membre de l’activité.';
  }
  if ('OPT' in doc && (!isObj(doc.OPT) || Object.keys(doc.OPT).some((k) => !OPT_KEYS.includes(k) || (doc.OPT[k] !== 0 && doc.OPT[k] !== 1)))) return 'Options invalides.'; // options de la Direction (éteintes par défaut) : chrono sur les tâches, puis pointage et fils (étapes suivantes)
  if ('ENT' in doc) {
    if (!Array.isArray(doc.ENT) || doc.ENT.length > 100) return 'Entreprises invalides.';
    for (const e of doc.ENT) {
      if (!isObj(e) || !str(e.id, 1, 40) || !str(e.n, 1, 80)) return 'Entreprise invalide (nom de 1 à 80 caractères).';
      if (ents.has(e.id)) return 'Entreprise en double.';
      ents.add(e.id);
    }
  }
  if ('SITES' in doc) {
    if (!isObj(doc.SITES) || Object.keys(doc.SITES).length > 500) return 'Sites invalides.';
    for (const k of Object.keys(doc.SITES)) {
      const x = doc.SITES[k];
      if (!/^[\w-]{1,40}$/.test(k) || !isObj(x) || !str(x.n, 1, 80)) return 'Site invalide (nom de 1 à 80 caractères).';
      if (x.ent !== undefined && x.ent !== '' && ('ENT' in doc) && !ents.has(x.ent)) return 'Site rattaché à une entreprise inexistante.';
      sites.add(k);
    }
  }
  if ('P' in doc) {
    if (!Array.isArray(doc.P) || doc.P.length > 1000) return 'Employés invalides.';
    const postes = isObj(doc.VOC) && Array.isArray(doc.VOC.postes) ? doc.VOC.postes : null;
    if (postes && (postes.length > 200 || postes.some((x) => !str(x, 1, 40)))) return 'Postes invalides.';
    for (const p of doc.P) {
      if (!isObj(p) || !str(p.id, 1, 40) || !str(p.n, 1, 80)) return 'Employé invalide (nom de 1 à 80 caractères).';
      if (people.has(p.id)) return 'Employé en double.';
      if (p.role !== undefined && (typeof p.role !== 'string' || p.role.length > 40)) return 'Poste invalide.';
      if (postes && p.role && !postes.includes(p.role)) return 'Poste inexistant : ' + p.role.slice(0, 40) + '.';
      if (p.site !== undefined && ('SITES' in doc) && !sites.has(p.site)) return 'Employé rattaché à un site inexistant.';
      if (p.boss !== undefined && typeof p.boss !== 'string') return 'Responsable invalide.';
      if (p.uid !== undefined && p.uid !== '') { // compte réel relié à l'employé (rôles réels)
        if (!str(p.uid, 1, 40)) return 'Compte relié invalide.';
        if (uids.has(p.uid)) return 'Un même compte ne peut pas être relié à deux employés.';
        if (memberIds && !(oldUids && oldUids.has(p.uid)) && !memberIds.has(p.uid)) return 'Le compte relié doit être membre de l’activité.';
        uids.add(p.uid);
      }
      if (p.ro !== undefined && p.ro !== '' && p.ro !== 'vis') return 'Droit de l’employé invalide.';
      if (p.ancien !== undefined && typeof p.ancien !== 'boolean') return 'Statut d’ancien employé invalide.'; // fiche conservée après le départ de l'employé (compte supprimé ou parti)
      if (p.ancienDate !== undefined && (typeof p.ancienDate !== 'string' || p.ancienDate.length > 40)) return 'Date de départ invalide.';
      if (p.ci !== undefined && !isoOk(p.ci)) return 'Date d’information invalide.'; // acceptation de l'information sur le chrono : posée par le serveur (op chrono.info)
      if (p.pi !== undefined && !isoOk(p.pi)) return 'Date d’information invalide.'; // acceptation de l'information sur le pointage : posée par le serveur (op pointage.info)
      people.set(p.id, p);
    }
    for (const p of doc.P) {
      if (!p.boss) continue;
      if (!people.has(p.boss)) return 'Responsable inexistant pour ' + p.n.slice(0, 40) + '.';
      const seen = new Set([p.id]);
      for (let c = people.get(p.boss); c; c = c.boss ? people.get(c.boss) : null) {
        if (seen.has(c.id)) return 'La hiérarchie des responsables ne peut pas boucler.';
        seen.add(c.id);
      }
    }
  }
  if ('T' in doc && Array.isArray(doc.T)) {
    for (const t of doc.T) {
      if (!isObj(t)) return 'Tâche invalide.';
      if (t.site !== undefined && ('SITES' in doc) && !sites.has(t.site)) return 'Tâche rattachée à un site inexistant.';
      if (t.who && ('P' in doc) && !people.has(t.who)) return 'Tâche assignée à un employé inexistant.';
      if (t.co !== undefined) { // tâche partagée : personnes qui s'ajoutent au responsable `who`
        if (!Array.isArray(t.co) || t.co.length > 10) return 'Personnes de la tâche invalides (10 au plus).';
        const seenCo = new Set();
        for (const c of t.co) {
          if (!str(c, 1, 40)) return 'Personne de la tâche invalide.';
          if (seenCo.has(c) || c === t.who) return 'Personne en double sur la tâche.';
          if (('P' in doc) && !people.has(c)) return 'Tâche partagée avec un employé inexistant.';
          seenCo.add(c);
        }
      }
      if (t.ob !== undefined && !obOk(t.ob)) return 'Lien vers un objectif invalide.'; // posé par le serveur (op task.obj)
      if (t.due !== undefined && !isoOk(t.due)) return 'Heure prévue invalide.';
      if (t.doneAt !== undefined && !isoOk(t.doneAt)) return 'Heure de fin invalide.';
      if (t.aheadH !== undefined && !(Number.isFinite(t.aheadH) && t.aheadH > 0 && t.aheadH <= 8800)) return 'Avance invalide.';
    }
  }
  const rbad = recur.validate(doc, (k) => !('SITES' in doc) || sites.has(k), (id) => !('P' in doc) || people.has(id)); // REC, RGEN, ARCH, rid/day/chk des tâches
  if (rbad) return rbad;
  if ('PROD' in doc) { // produits du bilan de fin de journée (Direction) : aucun produit par défaut
    if (!Array.isArray(doc.PROD) || doc.PROD.length > MAX_PROD) return 'Produits invalides (' + MAX_PROD + ' au plus).';
    const ids = new Set();
    for (const x of doc.PROD) {
      if (!isObj(x) || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || !str(x.n, 1, 60)) return 'Produit invalide (nom de 1 à 60 caractères).';
      if (!Number.isFinite(x.p) || x.p < 0 || x.p > MAX_PRIX) return 'Prix invalide (de 0 à ' + MAX_PRIX + ').';
      if (ids.has(x.id)) return 'Produit en double.';
      ids.add(x.id);
    }
  }
  if ('BIL' in doc) {
    if (!isObj(doc.BIL) || Object.keys(doc.BIL).length > 500) return 'Bilans invalides.';
    for (const k of Object.keys(doc.BIL)) if (!/^[\w-]{1,40}$/.test(k) || !bilanOk(doc.BIL[k])) return 'Bilan invalide.';
  }
  if ('CERT' in doc && Array.isArray(doc.CERT) && ('P' in doc) && doc.CERT.some((c) => !isObj(c) || !people.has(c.p))) return 'Formation rattachée à un employé inexistant.';
  if ('INC' in doc) { // incidents signalés : posés par le serveur seulement (ops incident.*) ; `who` et `tk` peuvent viser une fiche ou une tâche supprimée depuis (donnée de l'employeur conservée)
    if (!Array.isArray(doc.INC) || doc.INC.length > MAX_INC) return 'Incidents invalides (' + MAX_INC + ' au plus).';
    const iids = new Set();
    for (const x of doc.INC) {
      if (!isObj(x) || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id)) return 'Incident invalide.';
      if (iids.has(x.id)) return 'Incident en double.';
      iids.add(x.id);
      if (!str(x.who, 1, 40) || !str(x.txt, 1, MAX_INC_TXT) || !isoOk(x.at) || (x.st !== 'open' && x.st !== 'done')) return 'Incident invalide.';
      if (x.tk !== undefined && x.tk !== null && !(Number.isFinite(x.tk) || str(x.tk, 1, 40))) return 'Tâche liée à l’incident invalide.';
      if (x.doneAt !== undefined && !isoOk(x.doneAt)) return 'Date de règlement invalide.';
      if (x.doneBy !== undefined && !str(x.doneBy, 0, 60)) return 'Auteur du règlement invalide.';
    }
  }
  if ('NOTES' in doc) { // notes sur les tâches : posées par le serveur seulement (ops task.note*), indexées par identifiant de tâche ; `who` peut viser une fiche supprimée depuis, la tâche aussi (donnée de l'employeur conservée)
    if (!isObj(doc.NOTES) || Object.keys(doc.NOTES).length > 2000) return 'Notes invalides.';
    for (const k of Object.keys(doc.NOTES)) {
      const a = doc.NOTES[k];
      if (!/^[\w-]{1,40}$/.test(k) || !Array.isArray(a) || a.length > MAX_NOTES) return 'Notes invalides (' + MAX_NOTES + ' au plus par tâche).';
      const nids = new Set();
      for (const x of a) {
        if (!isObj(x) || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || nids.has(x.id)) return 'Note invalide.';
        nids.add(x.id);
        if (typeof x.who !== 'string' || x.who.length > 40 || !str(x.txt, 1, MAX_NOTE_TXT) || !isoOk(x.at) || (x.n !== undefined && !str(x.n, 0, 60))) return 'Note invalide.';
      }
    }
  }
  if ('CONG' in doc) { // demandes de congé : posées par le serveur seulement (ops conge.*) ; `p` peut viser une fiche supprimée depuis (donnée de l'employeur conservée)
    if (!Array.isArray(doc.CONG) || doc.CONG.length > MAX_CONG) return 'Demandes de congé invalides (' + MAX_CONG + ' au plus).';
    const gids = new Set();
    for (const x of doc.CONG) {
      if (!isObj(x) || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || gids.has(x.id)) return 'Demande de congé invalide.';
      gids.add(x.id);
      if (!str(x.p, 1, 40) || !dayOk(x.from) || !dayOk(x.to) || x.to < x.from || !isoOk(x.at) || (x.st !== 'ask' && x.st !== 'ok' && x.st !== 'no')) return 'Demande de congé invalide.';
      if (x.why !== undefined && !str(x.why, 0, MAX_CONG_WHY)) return 'Motif du congé invalide.';
      if (x.dwhy !== undefined && !str(x.dwhy, 0, MAX_CONG_WHY)) return 'Motif du refus invalide.';
      if (x.by !== undefined && !str(x.by, 1, 40)) return 'Décideur du congé invalide.';
      if (x.dAt !== undefined && !isoOk(x.dAt)) return 'Date de décision invalide.';
    }
  }
  if ('RJ' in doc) { // historique du Rapport du jour : instantanés compacts posés par le serveur seulement (managementnotif.runManagementHistory) ; aucun nom d'employé en champ, les titres de tâches sont du texte libre de la Direction (peuvent contenir un nom) ; purgés à 30 jours et supprimés avec l'activité ou le compte
    const e = rjError(doc.RJ); if (e) return e;
  }
  return null;
}

// Historique du Rapport du jour (28 déc. 2026) : 30 jours au plus, un instantané par jour { day, done, todo, pend, blk, late, inc, nonAff, adv, n, und? } (und : 10 titres au plus, 60 caractères).
// Le serveur vise 1,5 Ko par jour (managementnotif.snapshot) ; la limite de validation est plus large (3 Ko) pour qu'un instantané posé par le serveur ne puisse jamais être refusé.
const MAX_RJ = 30, MAX_RJ_BYTES = 3000, RJ_COUNTS = ['done', 'todo', 'pend', 'blk', 'late', 'inc', 'nonAff', 'adv', 'n'];
function rjEntryOk(x) {
  if (!isObj(x) || typeof x.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.day)) return false;
  if (RJ_COUNTS.some((k) => !Number.isInteger(x[k]) || x[k] < 0 || x[k] > 100000)) return false;
  if (x.und !== undefined && (!Array.isArray(x.und) || x.und.length > 10 || x.und.some((s) => typeof s !== 'string' || s.length > 60))) return false;
  if (Object.keys(x).some((k) => k !== 'day' && k !== 'und' && !RJ_COUNTS.includes(k))) return false;
  return Buffer.byteLength(JSON.stringify(x), 'utf8') <= MAX_RJ_BYTES;
}
function rjError(rj) {
  const m = 'Historique du rapport invalide.';
  if (!Array.isArray(rj) || rj.length > MAX_RJ) return m;
  const days = new Set();
  for (const x of rj) { if (!rjEntryOk(x) || days.has(x.day)) return m; days.add(x.day); }
  return null;
}
// Le RJ stocké vient du serveur : jamais de refus à cause de lui. Un jour invalide est retiré en silence (le reste est gardé), au plus 30 jours.
function rjClean(rj) {
  const days = new Set();
  return (Array.isArray(rj) ? rj : []).filter((x) => { if (!rjEntryOk(x) || days.has(x.day)) return false; days.add(x.day); return true; }).sort((a, c) => (a.day < c.day ? -1 : 1)).slice(-MAX_RJ);
}

// Notes : nettoyage silencieux (comme rjClean) d'un NOTES stocké, jamais un refus. Retire les clés sans tâche dans doc.T (tâche supprimée, occurrence archivée : la clé n'est jamais réutilisée par un nouvel identifiant), les notes d'un auteur dont la fiche n'existe plus, les entrées invalides ; borne à 20 par tâche et 2000 tâches. Réutilisée par put(), op() et runRecurring.
// Fils (option « fils ») : le fil d'un incident est la clé « inc-<id> » de NOTES ; il part avec l'incident (purgé au-delà de 200 incidents ou retiré).
function pruneNotes(doc) {
  if (!doc) return;
  if (!isObj(doc.NOTES)) { delete doc.NOTES; return; }
  const hasInc = Array.isArray(doc.INC), iids = new Set(hasInc ? doc.INC.filter(isObj).map((x) => 'inc-' + x.id) : []);
  const hasT = Array.isArray(doc.T), ids = new Set(hasT ? doc.T.filter(isObj).map((t) => String(t.id)) : []), hasP = Array.isArray(doc.P), pids = new Set(hasP ? doc.P.filter(isObj).map((x) => x.id) : []), out = {};
  let n = 0;
  for (const k of Object.keys(doc.NOTES)) {
    if (n >= MAX_NOTE_KEYS) break;
    if (!/^[\w-]{1,40}$/.test(k) || (k.startsWith('inc-') ? (hasInc && !iids.has(k)) : (hasT && !ids.has(k))) || !Array.isArray(doc.NOTES[k])) continue;
    const seen = new Set(), a = [];
    for (const x of doc.NOTES[k]) {
      if (a.length >= MAX_NOTES) break;
      if (!isObj(x) || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || seen.has(x.id) || typeof x.who !== 'string' || x.who.length > 40 || !str(x.txt, 1, MAX_NOTE_TXT) || !isoOk(x.at) || (x.n !== undefined && !str(x.n, 0, 60))) continue;
      if (x.who && hasP && !pids.has(x.who)) continue; // employé supprimé : ses notes partent avec sa fiche (un ancien employé garde la sienne)
      seen.add(x.id); a.push(x);
    }
    if (a.length) { out[k] = a; n++; }
  }
  if (n) doc.NOTES = out; else delete doc.NOTES;
}

// Renvoie { ok:true, version } | { ok:false, status, error, version? }.
function put(userId, activityId, doc, baseVersion, actorId) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, status: 400, error: 'Document invalide.' };
  if (!Number.isInteger(baseVersion) || baseVersion < 0) return { ok: false, status: 400, error: 'Version invalide.' };
  if (Array.isArray(doc.LOG) && doc.LOG.length > MAX_LOG) doc.LOG = doc.LOG.slice(0, MAX_LOG);
  if ('MOD' in doc) delete doc.MOD; // « Modèle de journée type » supprimé (déc. 2026)
  const actorName = authorName(actorId || userId, 'dir', null);
  stampBlocked(doc); stampDone(doc, actorName);
  const members = new Set(db.prepare('SELECT userId FROM activity_members WHERE activityId = ?').all(activityId).map((r) => r.userId));
  const prev = get(userId, activityId).doc, oldUids = new Set(people(prev).filter((x) => x && x.uid).map((x) => x.uid)); // un uid déjà enregistré dont le compte est parti ne bloque pas
  if (prev && isObj(prev.RGEN)) doc.RGEN = prev.RGEN; else delete doc.RGEN; // jours déjà générés et archive des occurrences : écrits par le serveur seulement
  if (prev && Array.isArray(prev.ARCH)) doc.ARCH = prev.ARCH; else delete doc.ARCH;
  if (prev && Array.isArray(prev.INC)) doc.INC = prev.INC; else delete doc.INC; // incidents : jamais écrits par le document complet (ops incident.* seulement), le brouillon périmé de la Direction ne les efface pas
  if (prev && Array.isArray(prev.CONG)) doc.CONG = prev.CONG; else delete doc.CONG; // demandes de congé : jamais écrites par le document complet (ops conge.* seulement)
  if (prev && isObj(prev.NOTES)) doc.NOTES = prev.NOTES; else delete doc.NOTES; // notes sur les tâches (reprises du serveur, nettoyées sans refus ; la liste des tâches du PUT fait foi) : jamais écrites par le document complet (ops task.note* seulement), le brouillon périmé d'une personne ne les efface pas ni ne les modifie
  pruneNotes(doc);
  keepServerOwned(doc, prev);
  delete doc.ABSC; // absences calculées des congés acceptés : jamais enregistrées (vue seulement)
  if (prev && Array.isArray(prev.RJ)) doc.RJ = rjClean(prev.RJ); else delete doc.RJ; // historique du rapport : écrit par le serveur seulement
  const bad = (doc.heritier && doc.heritier === userId) ? 'Vous ne pouvez pas être votre propre héritier.' : validateOrg(doc, members, oldUids, prev && prev.heritier);
  if (bad) return { ok: false, status: 400, error: bad };
  recur.stampChk(doc, prev, actorName); const gen = recur.apply(doc, new Date()); pruneNotes(doc); // points cochés (auteur et instant du serveur), occurrences du jour (idempotent), archivage
  stampBilans(doc);
  let json;
  try { json = JSON.stringify(doc); } catch (e) { return { ok: false, status: 400, error: 'Document invalide.' }; }
  if (Buffer.byteLength(json, 'utf8') > MAX_BYTES) return { ok: false, status: 400, error: 'Document trop volumineux (1 Mo au plus).' };
  db.exec('BEGIN IMMEDIATE');
  try {
    const cur = db.prepare('SELECT version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(userId, activityId);
    const curV = cur ? cur.version : 0;
    if (curV !== baseVersion) { db.exec('ROLLBACK'); return { ok: false, status: 409, error: 'Le document a changé ailleurs. Rechargez.', version: curV }; }
    const next = curV + 1, now = new Date().toISOString();
    if (cur) db.prepare('UPDATE management_act_docs SET doc = ?, version = ?, updatedAt = ? WHERE userId = ? AND activityId = ?').run(json, next, now, userId, activityId);
    else {
      db.prepare('INSERT INTO management_act_docs (userId, activityId, doc, version, updatedAt) VALUES (?, ?, ?, ?, ?)').run(userId, activityId, json, next, now);
      db.prepare('DELETE FROM management_docs WHERE userId = ?').run(userId); // l'ancien document du compte est désormais dans cette activité
    }
    db.exec('COMMIT');
    notifyChange(activityId, prev, doc, userId);
    return { ok: true, version: next, gen: gen.tasks }; // occurrences créées par cet enregistrement : le client de la Direction les ajoute à son brouillon
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}

// Rappels (lot D) : l'instant du blocage est posé par le serveur (blockedAt) pour que l'escalade se mesure en temps réel ; retiré dès que la tâche n'est plus bloquée.
// Une tâche déjà bloquée à la main (blockedH seul, ancien client) reçoit un blockedAt déduit de ses heures de blocage.
function stampBlocked(doc) {
  if (!doc || !Array.isArray(doc.T)) return;
  const now = Date.now();
  doc.T.forEach((t) => {
    if (!isObj(t)) return;
    if (t.st !== 'blocked') { delete t.blockedAt; return; }
    if (typeof t.blockedAt !== 'string' || isNaN(Date.parse(t.blockedAt))) t.blockedAt = new Date(now - (Number(t.blockedH) > 0 ? Number(t.blockedH) : 0) * 36e5).toISOString();
  });
}
// Notifications déclenchées par un changement (tâche assignée, tâche à valider) : ne lève jamais et n'attend rien (require tardif : managementnotif dépend de ce fichier).
function notifyChange(activityId, before, after, actorId) {
  try { require('./managementnotif').onChange(activityId, before, after, actorId); } catch (e) { console.warn('[management] notifications :', e.message); }
}

// ---- Rôles réels (24 déc. 2026) : le serveur est l'autorité. Le document reste UN par activité, sa clé est le propriétaire de l'activité. ----
function docOwner(activityId) {
  const a = db.prepare('SELECT ownerId FROM activities WHERE id = ?').get(activityId);
  return a && a.ownerId ? a.ownerId : null;
}
const isMember = (userId, activityId) => !!db.prepare('SELECT 1 FROM activity_members WHERE userId = ? AND activityId = ?').get(userId, activityId);
const people = (doc) => (doc && Array.isArray(doc.P) ? doc.P : []);
const list = (x) => (Array.isArray(x) ? x : []);
// Même définition que isResp côté client : au moins un subordonné direct (ancien document sans hiérarchie : le poste « Responsable »).
function isRespP(doc, x) { const P = people(doc); return P.some((q) => q.boss === x.id) || (!P.some((q) => q.boss) && x.role === 'Responsable'); }
// Équipe d'un responsable r : ses subordonnés directs et indirects ; une personne sans responsable direct est de l'équipe si elle est du même site.
function inTeam(doc, r, p) {
  if (!p || !r) return false;
  if (!p.boss) return p.site === r.site;
  const P = people(doc);
  for (let c = p, n = 0; c && c.boss && n++ < 50; c = P.find((q) => q.id === c.boss)) if (c.boss === r.id) return true;
  return false;
}
// Fils de messages (option « fils ») : qui voit quoi. `r` est un responsable direct ou indirect de `p` (chaîne des `boss`, bornée).
function inChain(doc, r, p) {
  const P = people(doc);
  for (let c = p, n = 0; c && c.boss && n++ < 50; c = P.find((q) => q.id === c.boss)) if (c.boss === r.id) return true;
  return false;
}
// Fil d'une TÂCHE : la personne assignée (who), les co-assignés (co), leur chaîne de responsables et la Direction ; jamais le Visionneur.
function filSeesTask(doc, role, me, t) {
  if (role === 'dir') return isObj(t);
  if (role === 'vis' || !me || !isObj(t)) return false;
  const crew = [t.who].concat(list(t.co)).filter(Boolean);
  if (crew.includes(me.id)) return true;
  return role === 'resp' && crew.some((id) => { const p = people(doc).find((x) => x.id === id); return !!p && inChain(doc, me, p); });
}
// Fil d'un INCIDENT : son auteur et la Direction seulement (pas la chaîne de responsables, pas le Visionneur).
function filSeesInc(role, me, x) { return isObj(x) && (role === 'dir' || (role !== 'vis' && !!me && x.who === me.id)); }
// { role: 'dir'|'resp'|'act'|'vis', personId } ou null si le compte n'a aucun accès à ce document.
function roleOf(userId, activityId, doc) {
  if (!isMember(userId, activityId)) return null;
  if (responsables.isManager(userId, activityId)) return { role: 'dir', personId: '' };
  const p = people(doc).find((x) => x.uid && x.uid === userId);
  if (!p) return null;
  return { role: p.ro === 'vis' ? 'vis' : isRespP(doc, p) ? 'resp' : 'act', personId: p.id };
}
function canAccess(userId, activityId) {
  const owner = docOwner(activityId);
  if (!owner || !isMember(userId, activityId)) return false;
  if (responsables.isManager(userId, activityId)) return true;
  return !!roleOf(userId, activityId, get(owner, activityId).doc);
}
// Le document tel que ce rôle a le droit de le voir (copie : le document stocké n'est jamais modifié).
const VIEW_KEYS = ['v', 'OPT', 'SITES', 'ENT', 'HIST', 'P', 'T', 'OB', 'PERM', 'VOC', 'CERT', 'PLAN', 'BIL', 'PROD', 'ABS', 'THR', 'THL'];
// Congés acceptés qui couvrent aujourd'hui : { idPersonne: dernier jour du congé }, pour les personnes de `ids`. Jamais enregistré : calculé à chaque lecture, donc les absences posées à la main ne sont pas touchées.
function absc(doc, ids) {
  const today = recur.dayOf(new Date()), P = people(doc), out = {};
  list(doc.CONG).forEach((c) => { if (isObj(c) && c.st === 'ok' && c.from <= today && today <= c.to && ids.has(c.p) && P.some((x) => x.id === c.p && !x.ancien) && !(out[c.p] >= c.to)) out[c.p] = c.to; });
  return out;
}
// Chrono sur les tâches (option « chrono ») : totaux calculés à la lecture, jamais enregistrés. Seule lecture de time_entries : les lignes de CETTE activité portant un mgTaskId, agrégées par tâche visible
// (l'Acteur ne reçoit que SES minutes + son chrono en cours ; le Responsable et la Direction, un total par tâche de leur périmètre, jamais les sessions ni les heures).
// TM { idTâche: minutes } ; OBJ { idObjectif: { min, n, done, gone? } } (Direction et Responsable) ; CH { t, s } : mon chrono en cours sur une tâche Team de cette activité.
function chronoExtras(activityId, role, me, doc, T) {
  const out = {};
  if (!activityId || role === 'vis' || !optOn(doc, 'chrono')) return out;
  const ids = new Set(T.map((t) => String(t.id))), uid = me && me.uid, all = role === 'dir' || role === 'resp', sec = {};
  db.prepare('SELECT mgTaskId AS k, userId, SUM(durationSeconds) AS s FROM time_entries WHERE activityId = ? AND mgTaskId IS NOT NULL GROUP BY mgTaskId, userId').all(activityId)
    .forEach((x) => { if (ids.has(x.k) && (all || x.userId === uid)) sec[x.k] = (sec[x.k] || 0) + x.s; });
  const run = uid ? db.prepare('SELECT startTime, mgTaskId FROM running_timers WHERE userId = ? AND activityId = ? AND mgTaskId IS NOT NULL').get(uid, activityId) : null;
  if (run) {
    out.CH = { t: run.mgTaskId, s: run.startTime };
    if (ids.has(run.mgTaskId)) sec[run.mgTaskId] = (sec[run.mgTaskId] || 0) + Math.max(0, Math.round((Date.now() - Date.parse(run.startTime)) / 1000));
  }
  out.TM = {}; Object.keys(sec).forEach((k) => { const m = Math.round(sec[k] / 60); if (m > 0) out.TM[k] = m; });
  if (all) {
    const obj = {};
    T.forEach((t) => {
      if (!isObj(t.ob)) return;
      const o = obj[t.ob.id] || (obj[t.ob.id] = { s: 0, n: 0, done: 0 });
      o.n++; if (t.st === 'done') o.done++; o.s += sec[String(t.id)] || 0;
    });
    out.OBJ = {};
    Object.keys(obj).forEach((id) => {
      const o = { min: Math.round(obj[id].s / 60), n: obj[id].n, done: obj[id].done };
      if (!db.prepare('SELECT 1 FROM goal_weekly WHERE id = ?').get(Number(id))) o.gone = 1; // objectif supprimé depuis : l'intitulé copié reste, le client l'indique
      out.OBJ[id] = o;
    });
  }
  return out;
}
// ---- Pointage Arrivée/Départ (option « pointage », 2 janv. 2027) : table management_pointages, jamais le document ni le Chrono. ----
const PT_KEEP_MONTHS = 12; // conservation proposée (à valider) : purge serveur au-delà
const MAX_PT_ROWS = 500, MAX_PT_FIX = 20, MAX_PT_WHY = 200, MAX_PT_SPAN_H = 24;
let ptClock = () => new Date(); // temps injectable (tests)
const ptDay = (d) => recur.dayOf(d); // jour ISO à l'heure de Toronto
const ptAdd = (day, n) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n)).toISOString().slice(0, 10);
const ptWeekStart = (day) => ptAdd(day, -((recur.weekdayOf(day) + 6) % 7)); // lundi de la semaine du jour
const ptFixes = (r) => { try { const a = JSON.parse(r.fixes); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
// PT { day, wk (lundi), rows: [{ id, p, day, in, out|null, fx: [{ at, by, why }] }] } : le Visionneur ne reçoit rien ; l'employé ses pointages ; le Responsable ceux de son équipe ; la Direction tous.
// Lignes : la semaine en cours (du lundi à aujourd'hui) et tout pointage encore ouvert.
function pointageExtras(activityId, role, me, doc) {
  if (!activityId || role === 'vis' || !optOn(doc, 'pointage')) return {};
  const day = ptDay(ptClock()), wk = ptWeekStart(day), P = people(doc);
  let ok;
  if (role === 'dir') ok = () => true;
  else if (!me) return {};
  else if (role === 'resp') { const team = new Set(P.filter((x) => inTeam(doc, me, x)).map((x) => x.id)); team.add(me.id); ok = (id) => team.has(id); }
  else ok = (id) => id === me.id;
  const rows = db.prepare('SELECT id, personId, day, inAt, outAt, fixes FROM management_pointages WHERE activityId = ? AND (day >= ? OR outAt IS NULL) ORDER BY inAt DESC').all(activityId, wk)
    .filter((r) => ok(r.personId)).slice(0, MAX_PT_ROWS)
    .map((r) => ({ id: r.id, p: r.personId, day: r.day, in: r.inAt, out: r.outAt || null, fx: ptFixes(r).map((f) => ({ at: f.at, by: f.by, why: f.why })) }));
  return { PT: { day, wk, rows } };
}
// Contexte commun : activité, document, rôle réel, fiche (Acteur et Responsable seulement, comme le chrono). `lenient` : le départ reste permis si l'option ou Team sont éteints depuis.
function pointageGate(userId, activityId, lenient) {
  const owner = docOwner(activityId);
  if (!owner || !isMember(userId, activityId)) return bad(403, 'Accès refusé.', 'management_forbidden');
  const doc = get(owner, activityId).doc, r = doc ? roleOf(userId, activityId, doc) : null;
  if (!r || (r.role !== 'act' && r.role !== 'resp')) return bad(403, 'Accès refusé.', 'management_forbidden');
  const me = people(doc).find((x) => x.id === r.personId);
  if (!me || me.ancien) return bad(403, 'Accès refusé.', 'management_forbidden');
  if (!lenient) {
    if (!isOn(userId, activityId)) return bad(403, 'Team est éteint pour cette activité.', 'management_off');
    if (!optOn(doc, 'pointage')) return optOff();
  }
  return { ok: true, owner, doc, r, me };
}
const docVersion = (owner, activityId) => (db.prepare('SELECT version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(owner, activityId) || {}).version || 0;
// Opérations pointage.in / .out / .fix : écrites dans leur table, le document n'est ni relu pour écriture ni versionné. Renvoie { ok, version, PT, me } ou { ok:false, status, error, code }.
function pointageOp(userId, activityId, name, b) {
  const now = ptClock();
  if (name === 'pointage.fix') return pointageFix(userId, activityId, b, now);
  const g = pointageGate(userId, activityId, name === 'pointage.out');
  if (!g.ok) return g;
  const open = db.prepare('SELECT id FROM management_pointages WHERE activityId = ? AND userId = ? AND outAt IS NULL ORDER BY id DESC LIMIT 1').get(activityId, userId);
  if (name === 'pointage.in') {
    if (!g.me.pi) return bad(403, 'Lisez d’abord l’information sur le pointage.', 'pointage_info');
    if (open) return bad(409, 'Vous êtes déjà pointé(e) : un seul pointage ouvert à la fois.', 'pointage_open');
    db.prepare('INSERT INTO management_pointages (activityId, ownerId, personId, userId, day, inAt, outAt, fixes) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)').run(activityId, g.owner, g.me.id, userId, ptDay(now), now.toISOString(), '[]');
  } else {
    if (!open) return bad(409, 'Aucun pointage ouvert.', 'pointage_none');
    db.prepare('UPDATE management_pointages SET outAt = ? WHERE id = ?').run(now.toISOString(), open.id);
  }
  return { ok: true, version: docVersion(g.owner, activityId), PT: pointageExtras(activityId, g.r.role, g.me, g.doc).PT || null, me: g.r };
}
// Correction : la Direction ou le responsable DIRECT de la personne ; motif obligatoire ; avant et après conservés dans `fixes` (auteur, date, motif).
function pointageFix(userId, activityId, b, now) {
  const owner = docOwner(activityId);
  if (!owner || !isMember(userId, activityId)) return bad(403, 'Accès refusé.', 'management_forbidden');
  const doc = get(owner, activityId).doc, r = doc ? roleOf(userId, activityId, doc) : null;
  if (!r || (r.role !== 'dir' && r.role !== 'resp')) return bad(403, 'Accès refusé.', 'management_forbidden');
  if (!isOn(userId, activityId)) return bad(403, 'Team est éteint pour cette activité.', 'management_off');
  if (!optOn(doc, 'pointage')) return optOff();
  const row = Number.isInteger(b.id) ? db.prepare('SELECT * FROM management_pointages WHERE id = ? AND activityId = ?').get(b.id, activityId) : null;
  if (!row) return bad(404, 'Pointage introuvable.');
  const p = people(doc).find((x) => x.id === row.personId), me = r.personId ? people(doc).find((x) => x.id === r.personId) : null;
  if (r.role === 'resp' && !(p && me && p.boss === me.id)) return bad(403, 'Seuls la Direction et le responsable direct corrigent un pointage.');
  const why = typeof b.why === 'string' ? b.why.trim() : '';
  if (!why) return bad(400, 'Le motif de la correction est obligatoire.');
  if (why.length > MAX_PT_WHY) return bad(400, 'Motif trop long (' + MAX_PT_WHY + ' caractères au plus).');
  const inAt = b.in === undefined ? row.inAt : b.in, outAt = b.out === undefined ? row.outAt : b.out;
  if (!isoOk(inAt) || (outAt !== null && !isoOk(outAt))) return bad(400, 'Heure invalide.');
  if (inAt === row.inAt && outAt === row.outAt) return bad(400, 'Rien à corriger.');
  if (row.outAt !== null && outAt === null) return bad(400, 'Un départ saisi ne s’efface pas.');
  if (outAt !== null && (Date.parse(outAt) <= Date.parse(inAt) || Date.parse(outAt) - Date.parse(inAt) > MAX_PT_SPAN_H * 36e5)) return bad(400, 'Le départ doit suivre l’arrivée, de ' + MAX_PT_SPAN_H + ' h au plus.');
  if (Date.parse(inAt) > now.getTime() + 6e4 || (outAt !== null && Date.parse(outAt) > now.getTime() + 6e4)) return bad(400, 'Une heure ne peut pas être dans le futur.');
  const fixes = ptFixes(row);
  if (fixes.length >= MAX_PT_FIX) return bad(400, 'Trop de corrections sur ce pointage.');
  fixes.push({ at: now.toISOString(), by: authorName(userId, r.role, me), byId: r.personId || '', why, bi: row.inAt, bo: row.outAt, ai: inAt, ao: outAt });
  db.prepare('UPDATE management_pointages SET inAt = ?, outAt = ?, day = ?, fixes = ? WHERE id = ?').run(inAt, outAt, ptDay(new Date(inAt)), JSON.stringify(fixes), row.id);
  return { ok: true, version: docVersion(owner, activityId), PT: pointageExtras(activityId, r.role, me, doc).PT || null, me: r };
}
// Purge : tout pointage dont le jour a plus de 12 mois (temps injectable). Appelée par le balayage Team (managementnotif). Renvoie le nombre de lignes supprimées.
function purgePointages(now) {
  now = now instanceof Date ? now : ptClock();
  const d = new Date(now.getTime()); d.setUTCMonth(d.getUTCMonth() - PT_KEEP_MONTHS);
  return db.prepare('DELETE FROM management_pointages WHERE day < ?').run(ptDay(d)).changes;
}

// Plafonds des fils : 300 fils au plus (clés de NOTES) et 250 Ko de messages au total ; refus sans rien perdre.
function filCapError(doc, key) {
  const N = isObj(doc.NOTES) ? doc.NOTES : {};
  if (!(key in N) && Object.keys(N).length >= MAX_FILS) return 'Trop de fils ouverts (' + MAX_FILS + ') : la direction doit en supprimer quelques-uns avant d’en ouvrir un nouveau.';
  if (Buffer.byteLength(JSON.stringify(N), 'utf8') >= MAX_FILS_BYTES) return 'Les fils ont atteint leur taille maximale : supprimez d’anciens messages avant d’en ajouter.';
  return null;
}
// Purge : le fil d'une tâche ou d'un incident clos depuis plus de 60 jours est supprimé (temps injectable). Appelée par le balayage Team (managementnotif) et au démarrage ; ne lève jamais. Renvoie le nombre de fils supprimés.
function purgeFils(now) {
  now = now instanceof Date ? now : new Date();
  const cut = now.getTime() - FIL_KEEP_DAYS * 864e5;
  let purged = 0;
  const old = (x) => isObj(x) && x.st === 'done' && typeof x.doneAt === 'string' && !isNaN(Date.parse(x.doneAt)) && Date.parse(x.doneAt) <= cut;
  let rows = [];
  try { rows = db.prepare("SELECT userId, activityId FROM management_act_docs WHERE doc LIKE '%\"NOTES\"%'").all(); } catch (e) { return 0; }
  for (const x of rows) {
    try {
      db.exec('BEGIN IMMEDIATE');
      const row = db.prepare('SELECT doc, version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(x.userId, x.activityId), doc = row && parse(row.doc);
      let n = 0;
      if (doc && isObj(doc.NOTES) && optOn(doc, 'fils')) { // option éteinte : les notes existantes ne sont jamais purgées
        list(doc.T).filter(old).forEach((t) => { if (String(t.id) in doc.NOTES) { delete doc.NOTES[String(t.id)]; n++; } });
        list(doc.INC).filter(old).forEach((i) => { if ('inc-' + i.id in doc.NOTES) { delete doc.NOTES['inc-' + i.id]; n++; } });
      }
      if (n) {
        if (!Object.keys(doc.NOTES).length) delete doc.NOTES;
        db.prepare('UPDATE management_act_docs SET doc = ?, version = ?, updatedAt = ? WHERE userId = ? AND activityId = ?').run(JSON.stringify(doc), row.version + 1, now.toISOString(), x.userId, x.activityId);
        purged += n;
      }
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } console.warn('[management] purge des fils ignorée :', e.message); }
  }
  return purged;
}

function viewFor(role, personId, doc, activityId) {
  if (!doc) return doc;
  if (role === 'dir') {
    const a = absc(doc, new Set(people(doc).map((x) => x.id))), add = Object.assign(Object.keys(a).length ? { ABSC: a } : {}, chronoExtras(activityId, 'dir', null, doc, list(doc.T).filter(isObj)), pointageExtras(activityId, 'dir', null, doc));
    return Object.keys(add).length ? Object.assign({}, doc, add) : doc;
  }
  const full = JSON.parse(JSON.stringify(doc)), P = people(full), me = P.find((x) => x.id === personId), d = {};
  VIEW_KEYS.forEach((k) => { if (k in full) d[k] = full[k]; }); // liste blanche : toute nouvelle clé reste masquée (journal, notifications, escalade… : Direction seulement)
  // Incidents : chacun ne voit que ses propres envois (jamais ceux des autres, pas même son responsable) ; le Visionneur n'en a pas.
  d.INC = role === 'vis' || !me ? [] : list(full.INC).filter((x) => x && x.who === me.id).map((x) => { const o = { id: x.id, txt: x.txt, at: x.at, st: x.st }; if (x.tk !== undefined && x.tk !== null) o.tk = x.tk; return o; });
  if (!me) { d.CONG = []; d.P = []; d.T = []; d.CERT = []; d.ABS = {}; d.PLAN = {}; d.BIL = {}; delete d.PROD; d.OB = []; d.SITES = {}; d.ENT = []; d.HIST = {}; return d; }
  const byKey = (o, ok) => { const r = {}; if (o && typeof o === 'object') Object.keys(o).forEach((k) => { if (ok(k)) r[k] = o[k]; }); return r; };
  let vis; // identifiants d'employés visibles
  if (role === 'resp') {
    const team = new Set(P.filter((x) => inTeam(d, me, x)).map((x) => x.id)); team.add(me.id);
    vis = new Set(P.filter((x) => x.site === me.site || team.has(x.id)).map((x) => x.id));
    const sk = new Set([me.site]), ent = d.SITES && d.SITES[me.site] ? d.SITES[me.site].ent : undefined;
    d.SITES = byKey(d.SITES, (k) => sk.has(k));
    d.ENT = Array.isArray(d.ENT) ? d.ENT.filter((e) => e.id === ent) : [];
    d.HIST = byKey(d.HIST, (k) => k === ent);
    d.T = (d.T || []).filter((t) => t.site === me.site || team.has(t.who) || (Array.isArray(t.co) && t.co.some((c) => team.has(c))));
    d.OB = (d.OB || []).filter((o) => !o.site || o.site === me.site);
    d.BIL = byKey(d.BIL, (k) => k === me.site);
    d.CERT = (d.CERT || []).filter((c) => vis.has(c.p));
    d.P = P.filter((x) => vis.has(x.id));
  } else { // acteur ou visionneur : ses tâches, les collègues du site (noms seulement), ses propres formation et absence
    vis = new Set([me.id]);
    d.T = (d.T || []).filter((t) => t.who === me.id || hasCo(t, me.id)); // ses tâches, y compris celles qu'il partage
    const shared = new Set(); d.T.forEach((t) => { shared.add(t.who); (t.co || []).forEach((c) => shared.add(c)); }); // les personnes de ces tâches restent nommées
    d.P = P.filter((x) => x.id === me.id || x.site === me.site || shared.has(x.id)).map((x) => x.id === me.id ? x : { id: x.id, n: x.n, site: x.site });
    d.CERT = (d.CERT || []).filter((c) => c.p === me.id);
    d.SITES = byKey(d.SITES, (k) => k === me.site);
    d.ENT = []; d.HIST = {}; d.OB = []; d.BIL = {}; delete d.PROD; // pas de bilan à saisir : produits inutiles
    d.PERM = byKey(d.PERM, (k) => k === role);
  }
  d.ABS = byKey(d.ABS, (k) => vis.has(k)); d.PLAN = byKey(d.PLAN, (k) => vis.has(k));
  if (!optOn(full, 'chrono')) d.T.forEach((t) => { delete t.ob; }); // option éteinte : rien du lien ni du chrono n'est visible
  d.P.forEach((x) => { if (x.id !== me.id) { delete x.ci; delete x.pi; } }); // l'acceptation de l'information est propre à chaque personne
  Object.assign(d, chronoExtras(activityId, role, me, full, d.T), pointageExtras(activityId, role, me, full));
  const ab = absc(full, vis); if (Object.keys(ab).length) d.ABSC = ab;
  // Notes sur les tâches : l'auteur, les responsables de l'auteur (chaîne hiérarchique, même règle que l'équipe) et la Direction ; un co-assigné ne voit pas celles des autres Acteurs ; le Visionneur aucune.
  // Option « fils » allumée : le fil d'une tâche (ses notes) est lu en entier par les personnes du fil (assignée, co-assignés, chaîne de responsables, Direction) et le fil d'un incident
  // (clé « inc-<id> ») par son auteur seulement ; le nom d'un auteur absent de la vue est ajouté (un fil nomme ses participants). Éteinte : règle des notes ci-dessus, aucun fil d'incident.
  d.NOTES = {};
  if (role !== 'vis') {
    const fils = optOn(full, 'fils'), shown = new Set(d.T.map((t) => String(t.id))), inView = new Set(d.P.map((x) => x.id));
    const all = (a) => list(a).filter(isObj).map((n) => { const o = { id: n.id, who: n.who, txt: n.txt, at: n.at }; if (n.who && !inView.has(n.who)) { const p = P.find((x) => x.id === n.who); if (p) o.n = String(p.n).slice(0, 60); } return o; });
    Object.keys(full.NOTES || {}).forEach((k) => {
      let out;
      if (k.startsWith('inc-')) { if (!fils || !list(full.INC).some((x) => isObj(x) && 'inc-' + x.id === k && filSeesInc(role, me, x))) return; out = all(full.NOTES[k]); }
      else if (!shown.has(k)) return;
      else if (fils) { if (!filSeesTask(full, role, me, list(full.T).find((t) => isObj(t) && String(t.id) === k))) return; out = all(full.NOTES[k]); }
      else out = list(full.NOTES[k]).filter((n) => isObj(n) && (n.who === me.id || (role === 'resp' && n.who && inTeam(full, me, P.find((x) => x.id === n.who))))).map((n) => ({ id: n.id, who: n.who, txt: n.txt, at: n.at }));
      if (out.length) d.NOTES[k] = out;
    });
  }
  // Demandes de congé : chacun voit les siennes ; un Responsable voit aussi celles de son équipe ; le Visionneur aucune.
  const tm = role === 'resp' ? new Set(P.filter((x) => inTeam(full, me, x)).map((x) => x.id)) : new Set();
  d.CONG = role === 'vis' ? [] : list(full.CONG).filter((c) => isObj(c) && (c.p === me.id || tm.has(c.p))).map((c) => { const o = { id: c.id, p: c.p, from: c.from, to: c.to, st: c.st }; if (c.why) o.why = c.why; if (c.dwhy) o.dwhy = c.dwhy; return o; });
  return d;
}

// Le propriétaire change : le document Management (clé = propriétaire) suit. N'écrase jamais un document existant du nouveau propriétaire :
// s'il est vide (ni employé ni tâche) il est remplacé par celui de l'ancien ; sinon les deux restent tels quels (l'ancien est supprimé avec son compte, avertissement).
function transferDoc(activityId, fromUserId, toUserId) {
  if (!fromUserId || !toUserId || fromUserId === toUserId) return 'none';
  const from = db.prepare('SELECT doc FROM management_act_docs WHERE userId = ? AND activityId = ?').get(fromUserId, activityId);
  if (!from) return 'none';
  const to = db.prepare('SELECT doc FROM management_act_docs WHERE userId = ? AND activityId = ?').get(toUserId, activityId);
  if (to) {
    const d = parse(to.doc) || {}, empty = !(Array.isArray(d.P) && d.P.length) && !(Array.isArray(d.T) && d.T.length);
    if (!empty) { console.warn('[management] transfert : l\'activité ' + activityId + ' a déjà un document chez le nouveau propriétaire, aucun écrasement'); return 'kept'; }
    db.prepare('DELETE FROM management_act_docs WHERE userId = ? AND activityId = ?').run(toUserId, activityId);
  }
  db.prepare('UPDATE management_act_docs SET userId = ? WHERE userId = ? AND activityId = ?').run(toUserId, fromUserId, activityId);
  db.prepare('UPDATE management_pointages SET ownerId = ? WHERE ownerId = ? AND activityId = ?').run(toUserId, fromUserId, activityId);
  return 'moved';
}

// ---- Opérations ciblées (POST /api/management/op) : droit + périmètre vérifiés ici, auteur du journal connu du serveur. ----
const bad = (status, error, code) => (code ? { ok: false, status, error, code } : { ok: false, status, error });
const optOff = () => bad(403, 'Cette option est éteinte par la Direction.', 'option_off');
const ABS_VALUES = ['aujourd’hui', 'cette semaine', 'congé planifié'];
const TASK_ST = ['todo', 'done', 'pending', 'blocked'];
const OP_RIGHT = { 'task.chk': 'check', 'task.add': 'create', 'task.set': 'check', 'task.assign': 'reassign', 'task.validate': 'validate', 'task.co': 'reassign', 'task.due': 'reassign', 'task.obj': 'reassign' };

function authorName(userId, role, me) {
  if (me) return me.n;
  const u = db.prepare('SELECT name, lastName FROM users WHERE id = ?').get(userId) || {};
  return [u.name, u.lastName].filter(Boolean).join(' ') || 'Direction';
}
function pushLog(doc, who, w, o) {
  const n = new Date(), cut = (x, k) => { x = String(x == null ? '' : x); return x.length > k ? x.slice(0, k - 1) + '…' : x; };
  o = o || {};
  if (!Array.isArray(doc.LOG)) doc.LOG = [];
  doc.LOG.unshift({ d: n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2), t: n.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }), ts: n.toISOString(), who: cut(who, 60), w: cut(w, 300), a: o.a || 'modif', k: cut(o.k || '', 40), b: cut(o.b, 160), f: cut(o.f, 160) });
  if (doc.LOG.length > MAX_LOG) doc.LOG.length = MAX_LOG;
}

// Applique l'opération sur `doc` (déjà chargé). Renvoie null (succès) ou { status, error }.
function applyOp(doc, r, me, op, b, userId, activityId) {
  const P = people(doc), T = Array.isArray(doc.T) ? doc.T : (doc.T = []), dir = r.role === 'dir';
  if (r.role === 'vis') return bad(403, 'Votre rôle ne permet pas de modifier.');
  const perm = (k) => dir || !!(doc.PERM && doc.PERM[r.role] && doc.PERM[r.role][k]);
  const right = OP_RIGHT[op];
  if (right && !perm(right)) return bad(403, 'Droit retiré par la direction.');
  const who = authorName(userId, r.role, me);
  const person = (id) => P.find((x) => x.id === id);
  const inScope = (t) => dir || (r.role === 'act' ? t.who === me.id || hasCo(t, me.id) : (t.who ? inTeam(doc, me, person(t.who)) || t.who === me.id || (Array.isArray(t.co) && t.co.some((c) => c === me.id || inTeam(doc, me, person(c)))) : t.site === me.site));
  const task = () => { const t = T.find((x) => x.id === b.id); return t; };
  const assignable = (p) => !!p && (dir || (r.role === 'resp' ? !isRespP(doc, p) && inTeam(doc, me, p) : p.site === me.site && !isRespP(doc, p)));
  // Personnes qui partagent la tâche avec `who` : une liste d'au plus 10 identifiants d'employés, jamais le responsable lui-même ; hors Direction, uniquement son équipe (ou soi-même).
  const cleanCo = (list, whoId, prevCo) => {
    if (!Array.isArray(list) || list.length > 10) return { error: bad(400, 'Personnes de la tâche invalides (10 au plus).') };
    const out = [];
    for (const id of list) {
      const p = person(id), kept = !!(prevCo && prevCo.includes(id)); // une personne déjà sur la tâche reste (même devenue ancien employé)
      if (!p || (p.ancien && !kept)) return { error: bad(400, 'Employé inexistant.') };
      if (id === whoId || out.includes(id)) continue;
      if (!dir && !(prevCo && prevCo.includes(id)) && !assignable(p) && id !== me.id) return { error: bad(403, 'Un responsable n’assigne qu’aux membres de son équipe.') };
      out.push(id);
    }
    return { co: out };
  };
  if (op === 'task.add') {
    if (typeof b.l !== 'string' || !b.l.trim() || b.l.length > 200) return bad(400, 'Intitulé invalide.');
    let site = typeof b.site === 'string' ? b.site : '', whoId = typeof b.who === 'string' ? b.who : '';
    if (r.role === 'act') { whoId = me.id; site = me.site; } // un acteur ne crée que pour lui
    else if (!dir) { site = me.site; if (whoId && !assignable(person(whoId)) && whoId !== me.id) return bad(403, 'Un responsable n’assigne qu’aux membres de son équipe.'); }
    if (whoId && !person(whoId)) return bad(400, 'Employé inexistant.');
    if (site && doc.SITES && !Object.prototype.hasOwnProperty.call(doc.SITES, site)) return bad(400, 'Site inexistant.');
    const id = T.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
    const nt = { id, l: b.l.trim(), site, sec: typeof b.sec === 'string' ? b.sec.slice(0, 40) : '', who: whoId, st: 'todo', rec: 'une fois' };
    if (b.due !== undefined && b.due !== '') { if (!isoOk(b.due)) return bad(400, 'Heure prévue invalide.'); nt.due = b.due; }
    if (b.co !== undefined && r.role !== 'act') { const c = cleanCo(b.co, whoId); if (c.error) return c.error; if (c.co.length) nt.co = c.co; }
    T.push(nt);
    pushLog(doc, who, 'Tâche « ' + b.l.trim() + ' » créée', { a: 'ajout', k: 'Tâches' });
    return null;
  }
  if (op === 'task.obj') { // lien d'une tâche vers un objectif hebdomadaire du plan collectif de l'activité : le serveur vérifie l'objectif et COPIE intitulé et pôle (l'employé ne lit jamais les objectifs)
    if (!optOn(doc, 'chrono')) return optOff();
    const t = task();
    if (!t) return bad(404, 'Tâche introuvable.');
    if (!inScope(t)) return bad(403, 'Cette tâche est hors de votre périmètre.');
    if (!dir && (r.role === 'act' || t.lock)) return bad(403, r.role === 'act' ? 'Seuls la direction et les responsables relient une tâche.' : 'Tâche verrouillée par la direction.');
    if (b.obj === null || b.obj === '') {
      if (t.ob) { delete t.ob; pushLog(doc, who, 'Tâche « ' + t.l + ' » : lien vers un objectif retiré', { k: 'Tâches' }); }
      return null;
    }
    const oid = Number(b.obj);
    if (!Number.isInteger(oid) || oid <= 0) return bad(400, 'Objectif invalide.');
    if (!require('./modules').isEnabled(userId, 'roadmap')) return bad(403, 'Le module Objectifs est éteint.', 'module_off');
    const g = weeklyOf(activityId, oid);
    if (!g) return bad(404, 'Objectif introuvable pour cette activité.');
    t.ob = { id: g.id, l: g.l, p: g.p };
    pushLog(doc, who, 'Tâche « ' + t.l + ' » reliée à un objectif', { k: 'Tâches' });
    return null;
  }
  if (op === 'chrono.info') { // la personne a lu l'information sur le chrono des tâches : l'instant est celui du serveur, jamais fourni par le client
    if (!optOn(doc, 'chrono')) return optOff();
    if (dir || !me) return bad(403, 'Seul un employé accepte cette information.');
    if (!me.ci) { me.ci = new Date().toISOString(); pushLog(doc, who, 'Information sur le chrono des tâches lue', { k: 'Chrono' }); }
    return null;
  }
  if (op === 'pointage.info') { // la personne a lu l'information sur le pointage : l'instant est celui du serveur
    if (!optOn(doc, 'pointage')) return optOff();
    if (dir || !me) return bad(403, 'Seul un employé accepte cette information.');
    if (!me.pi) { me.pi = new Date().toISOString(); pushLog(doc, who, 'Information sur le pointage lue', { k: 'Pointage' }); }
    return null;
  }
  if (op === 'task.chk') { // coche d'un point de la liste de contrôle d'une occurrence : l'auteur et l'instant sont ceux du serveur ; mêmes droits et périmètre que task.set
    const t = task();
    if (!t || !Array.isArray(t.chk)) return bad(404, 'Tâche introuvable.');
    if (!inScope(t)) return bad(403, 'Cette tâche est hors de votre périmètre.');
    if (!dir && t.lock) return bad(403, 'Tâche verrouillée par la direction.');
    const c = t.chk.find((x) => isObj(x) && x.id === b.pid);
    if (!c) return bad(404, 'Point introuvable.');
    if (typeof b.d !== 'boolean') return bad(400, 'État du point invalide.');
    c.d = b.d;
    if (b.d) { c.by = who.slice(0, 60); c.at = new Date().toISOString(); } else { delete c.by; delete c.at; }
    return null; // pas d'entrée au journal : chaque point garde son auteur et son instant
  }
  if (op === 'task.set' || op === 'task.assign' || op === 'task.validate' || op === 'task.co' || op === 'task.due') {
    const t = task();
    if (!t) return bad(404, 'Tâche introuvable.');
    if (!inScope(t)) return bad(403, 'Cette tâche est hors de votre périmètre.');
    if (!dir && t.lock) return bad(403, 'Tâche verrouillée par la direction.');
    if ((op === 'task.assign' || op === 'task.co' || op === 'task.due') && r.role === 'act') return bad(403, 'Seuls la direction et les responsables assignent et planifient.'); // un co-responsable coche, il ne réassigne pas
    if (op === 'task.co') { // b.co = nouvelle liste complète (ajout ou retrait d'une personne)
      const c = cleanCo(b.co, t.who, t.co); if (c.error) return c.error;
      const prev = Array.isArray(t.co) ? t.co : [];
      if (c.co.length) t.co = c.co; else delete t.co;
      const nm = (ids) => ids.map((i) => (person(i) || {}).n || '').filter(Boolean).join(', ');
      pushLog(doc, who, 'Tâche « ' + t.l + ' » partagée avec : ' + (nm(c.co) || 'personne d’autre'), { k: 'Tâches', b: nm(prev), f: nm(c.co) });
      return null;
    }
    if (op === 'task.due') {
      if (b.due === '' || b.due === null) delete t.due; else if (isoOk(b.due)) t.due = b.due; else return bad(400, 'Heure prévue invalide.');
      if (t.st === 'done') setAhead(t);
      pushLog(doc, who, 'Tâche « ' + t.l + ' » : heure prévue ' + (t.due ? new Date(t.due).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'retirée'), { k: 'Tâches' });
      return null;
    }
    if (op === 'task.set') {
      const st = b.st === undefined ? t.st : b.st;
      if (!TASK_ST.includes(st)) return bad(400, 'Statut invalide.');
      const note = typeof b.note === 'string' ? b.note.slice(0, 300) : undefined;
      let next = st;
      if (!dir && st === 'done' && (t.valBy === 'dir' || t.valBy === 'resp')) next = 'pending'; // à valider : jamais « faite » directement
      if (next === 'done' && t.st === 'pending' && r.role !== 'dir' && !perm('validate')) return bad(403, 'Droit retiré par la direction.');
      const prev = t.st; t.st = next;
      if (next === 'done' && prev !== 'done') markDone(t, true, who); else if (next !== 'done') markDone(t, false);
      if (next === 'blocked') { t.msg = note || t.msg || ''; t.blockedH = 0; if (prev !== 'blocked') t.blockedAt = new Date().toISOString(); } else if (note !== undefined) t.msg = note;
      pushLog(doc, who, 'Tâche « ' + t.l + ' » : ' + prev + ' → ' + next, { k: 'Tâches', b: prev, f: next });
      return null;
    }
    if (op === 'task.assign') {
      const target = b.who === '' ? null : person(b.who);
      if (b.who !== '' && !target) return bad(400, 'Employé inexistant.');
      if (target && !assignable(target)) return bad(403, 'Un responsable n’assigne qu’aux membres de son équipe.');
      if (!target && !dir) return bad(403, 'Seule la direction retire l’assignation.');
      const prev = t.who; t.who = target ? target.id : '';
      if (target && Array.isArray(t.co)) { t.co = t.co.filter((c) => c !== target.id); if (!t.co.length) delete t.co; } // le nouveau responsable n'est plus « en plus »
      if (t.st === 'blocked') { t.st = 'todo'; t.msg = ''; }
      pushLog(doc, who, 'Tâche « ' + t.l + ' » assignée à ' + (target ? target.n : 'personne'), { k: 'Tâches', b: (person(prev) || {}).n || '', f: target ? target.n : '' });
      return null;
    }
    if (t.st !== 'pending') return bad(400, 'La tâche n’est pas en attente de validation.');
    if (!dir && t.valBy !== 'resp') return bad(403, 'Cette tâche est validée par la direction.');
    t.st = b.ok === false ? 'todo' : 'done'; markDone(t, t.st === 'done', who);
    pushLog(doc, who, 'Tâche « ' + t.l + ' » ' + (b.ok === false ? 'refusée' : 'validée'), { k: 'Tâches', b: 'pending', f: t.st });
    return null;
  }
  if (op === 'task.note' || op === 'task.note.del') { // note sur une tâche (y compris bloquée) : l'auteur est celui que le serveur connaît ; le texte n'est jamais recopié au journal
    if (!isObj(doc.NOTES)) doc.NOTES = {};
    if (op === 'task.note') {
      const t = task();
      if (!t) return bad(404, 'Tâche introuvable.');
      if (!inScope(t)) return bad(403, 'Cette tâche est hors de votre périmètre.');
      const key = String(t.id), arr = Array.isArray(doc.NOTES[key]) ? doc.NOTES[key] : [];
      const txt = typeof b.txt === 'string' ? b.txt.trim() : '';
      if (!txt) return bad(400, 'Écrivez votre note.');
      if (txt.length > MAX_NOTE_TXT) return bad(400, 'Note trop longue (' + MAX_NOTE_TXT + ' caractères au plus).');
      if (arr.length >= MAX_NOTES) return bad(400, 'Cette tâche a déjà ' + MAX_NOTES + ' notes : supprimez-en une avant d’en ajouter.');
      if (!(key in doc.NOTES) && Object.keys(doc.NOTES).length >= MAX_NOTE_KEYS) return bad(400, 'Trop de tâches portent déjà des notes (' + MAX_NOTE_KEYS + ') : supprimez-en quelques-unes avant d’en ajouter.');
      const fc = optOn(doc, 'fils') ? filCapError(doc, key) : null; // mêmes plafonds que le fil quand l'option est allumée (la note est le premier message du fil)
      if (fc) return bad(400, fc);
      const n = { id: 'n' + require('crypto').randomBytes(6).toString('hex'), who: dir ? '' : me.id, txt, at: new Date().toISOString() };
      if (dir) n.n = who.slice(0, 60);
      arr.push(n); doc.NOTES[key] = arr;
      pushLog(doc, who, 'Note ajoutée sur la tâche « ' + t.l + ' »', { a: 'ajout', k: 'Tâches' });
      return null;
    }
    // Suppression : l'auteur (même si la tâche a été réassignée ou n'est plus dans son périmètre) ou la Direction ; la tâche peut ne plus exister.
    const key = String(b.id), arr = Array.isArray(doc.NOTES[key]) ? doc.NOTES[key] : [];
    const n = arr.find((x) => isObj(x) && x.id === b.nid);
    if (!n) return bad(404, 'Note introuvable.');
    if (!dir && !(me && n.who === me.id)) return bad(403, 'Seul l’auteur supprime sa note.');
    arr.splice(arr.indexOf(n), 1);
    if (arr.length) doc.NOTES[key] = arr; else delete doc.NOTES[key];
    const t = task();
    pushLog(doc, who, 'Note supprimée sur ' + (t ? 'la tâche « ' + t.l + ' »' : 'une tâche retirée'), { k: 'Tâches' });
    return null;
  }
  if (op === 'fil.add' || op === 'fil.del') { // fil de messages d'une tâche (b.id) ou d'un incident (b.inc) : les notes de la tâche, ou la clé « inc-<id> » ; option « fils » (éteinte : 403 option_off) ; le Visionneur est refusé plus haut
    if (!optOn(doc, 'fils')) return optOff();
    if (!dir && !me) return bad(403, 'Accès refusé.');
    const isInc = b.inc !== undefined && b.inc !== null, key = isInc ? 'inc-' + String(b.inc) : String(b.id);
    if (!/^[\w-]{1,40}$/.test(key) || (!isInc && key.startsWith('inc-'))) return bad(400, isInc ? 'Incident invalide.' : 'Tâche invalide.');
    if (!isObj(doc.NOTES)) doc.NOTES = {};
    const arr = Array.isArray(doc.NOTES[key]) ? doc.NOTES[key] : [];
    if (op === 'fil.add') {
      const x = isInc ? list(doc.INC).find((i) => isObj(i) && i.id === String(b.inc)) : null, t = isInc ? null : task();
      if (isInc ? !x : !t) return bad(404, isInc ? 'Incident introuvable.' : 'Tâche introuvable.');
      if (isInc ? !filSeesInc(r.role, me, x) : !filSeesTask(doc, r.role, me, t)) return bad(403, 'Ce fil est hors de votre périmètre.');
      const txt = typeof b.txt === 'string' ? b.txt.trim() : '';
      if (!txt) return bad(400, 'Écrivez votre message.');
      if (txt.length > MAX_NOTE_TXT) return bad(400, 'Message trop long (' + MAX_NOTE_TXT + ' caractères au plus).');
      if (arr.length >= MAX_NOTES) return bad(400, 'Ce fil a déjà ' + MAX_NOTES + ' messages : supprimez-en un avant d’en ajouter.');
      const fc = filCapError(doc, key);
      if (fc) return bad(400, fc);
      const n = { id: 'n' + require('crypto').randomBytes(6).toString('hex'), who: dir ? '' : me.id, txt, at: new Date().toISOString() };
      if (dir) n.n = who.slice(0, 60);
      arr.push(n); doc.NOTES[key] = arr;
      pushLog(doc, who, 'Message ajouté dans le fil ' + (isInc ? 'd’un incident' : 'de la tâche « ' + t.l + ' »'), { a: 'ajout', k: isInc ? 'Incidents' : 'Tâches' }); // le texte n'est jamais recopié au journal
      return null;
    }
    const n = arr.find((x) => isObj(x) && x.id === b.nid); // suppression : l'auteur ou la Direction (la tâche ou l'incident peut ne plus être dans le périmètre de l'auteur)
    if (!n) return bad(404, 'Message introuvable.');
    if (!dir && !(me && n.who === me.id)) return bad(403, 'Seul l’auteur supprime son message.');
    arr.splice(arr.indexOf(n), 1);
    if (arr.length) doc.NOTES[key] = arr; else delete doc.NOTES[key];
    pushLog(doc, who, 'Message supprimé dans le fil ' + (isInc ? 'd’un incident' : 'd’une tâche'), { k: isInc ? 'Incidents' : 'Tâches' });
    return null;
  }
  if (op === 'abs.set') {
    const p = person(b.personId);
    if (!p) return bad(400, 'Employé inexistant.');
    if (!dir && (r.role === 'act' ? p.id !== me.id : !(p.id === me.id || inTeam(doc, me, p)))) return bad(403, 'Cette personne est hors de votre périmètre.');
    if (b.value !== '' && !ABS_VALUES.includes(b.value)) return bad(400, 'Absence invalide.');
    if (!doc.ABS || typeof doc.ABS !== 'object') doc.ABS = {};
    if (b.value === '') delete doc.ABS[p.id]; else doc.ABS[p.id] = b.value;
    pushLog(doc, who, p.n + (b.value === '' ? ' marqué(e) présent(e)' : ' absent(e) : ' + b.value), { k: 'Absences' });
    return null;
  }
  if (op === 'bilan.send') {
    if (r.role === 'act') return bad(403, 'Votre rôle ne permet pas d’envoyer un bilan.');
    const site = b.site;
    if (typeof site !== 'string' || !(doc.SITES && Object.prototype.hasOwnProperty.call(doc.SITES, site))) return bad(400, 'Site inexistant.');
    if (!dir && site !== me.site) return bad(403, 'Ce site est hors de votre périmètre.');
    const d = b.data, prod = Array.isArray(doc.PROD) ? doc.PROD : [];
    if (!d || typeof d !== 'object' || Array.isArray(d) || Object.keys(d).length > MAX_PROD || Object.keys(d).some((k) => !/^[\w-]{1,40}$/.test(k) || !Number.isFinite(d[k]) || d[k] < 0 || d[k] > 1e6)) return bad(400, 'Bilan invalide.');
    if (!prod.length) return bad(400, 'Aucun produit n’est défini : la Direction doit les ajouter dans les réglages du module.');
    if (!Object.keys(d).every((k) => prod.some((x) => x.id === k))) return bad(400, 'Produit inexistant.');
    if (!Object.keys(d).some((k) => d[k] > 0)) return bad(400, 'Saisissez au moins un produit.');
    if (!doc.BIL || typeof doc.BIL !== 'object') doc.BIL = {};
    const l = prod.filter((x) => d[x.id] > 0).map((x) => ({ n: x.n, p: x.p, q: d[x.id] })); // copie figée : nom et prix du moment
    doc.BIL[site] = { l, t: cents(l.reduce((a, x) => a + x.p * x.q, 0)) };
    pushLog(doc, who, 'Bilan de fin de journée reçu : ' + doc.SITES[site].n, { k: 'Bilan' });
    return null;
  }
  if (op === 'conge.ask') { // Acteur ou Responsable pour soi (le Visionneur est refusé plus haut) ; la personne est celle que le serveur connaît, jamais un champ du client ; motif facultatif
    if (dir || !me) return bad(403, 'Seul un employé demande un congé.');
    if (!dayOk(b.from) || !dayOk(b.to)) return bad(400, 'Dates invalides.');
    if (b.to < b.from) return bad(400, 'La date de fin précède la date de début.');
    if ((dayNum(b.to) - dayNum(b.from)) / 864e5 + 1 > MAX_CONG_DAYS) return bad(400, 'Une demande couvre ' + MAX_CONG_DAYS + ' jours au plus.');
    if (dayNum(b.from) < dayNum(recur.dayOf(new Date())) - CONG_PAST_DAYS * 864e5) return bad(400, 'La date de début est trop ancienne.');
    const why = b.why === undefined || b.why === null ? '' : typeof b.why === 'string' ? b.why.trim() : null;
    if (why === null || why.length > MAX_CONG_WHY) return bad(400, 'Motif trop long (' + MAX_CONG_WHY + ' caractères au plus).');
    if (!Array.isArray(doc.CONG)) doc.CONG = [];
    if (doc.CONG.some((x) => isObj(x) && x.p === me.id && (x.st === 'ask' || x.st === 'ok') && x.from <= b.to && b.from <= x.to)) return bad(400, 'Ces dates chevauchent une autre demande en attente ou acceptée.');
    if (doc.CONG.length >= MAX_CONG) { // purge des plus anciennes demandes décidées ; si toutes sont en attente, on refuse plutôt que d'en perdre une
      const old = doc.CONG.filter((x) => x.st !== 'ask').sort((a, c) => Date.parse(a.at) - Date.parse(c.at));
      while (doc.CONG.length >= MAX_CONG && old.length) doc.CONG.splice(doc.CONG.indexOf(old.shift()), 1);
      if (doc.CONG.length >= MAX_CONG) return bad(400, 'Trop de demandes en attente : la direction doit en traiter quelques-unes.');
    }
    const c = { id: 'g' + require('crypto').randomBytes(6).toString('hex'), p: me.id, from: b.from, to: b.to, st: 'ask', at: new Date().toISOString() };
    if (why) c.why = why;
    doc.CONG.push(c);
    pushLog(doc, who, 'Demande de congé du ' + b.from + ' au ' + b.to, { a: 'ajout', k: 'Congés' });
    return null;
  }
  if (op === 'conge.cancel' || op === 'conge.decide') {
    const c = list(doc.CONG).find((x) => isObj(x) && x.id === b.id);
    if (!c) return bad(404, 'Demande introuvable.');
    const q = person(c.p), nm = q ? q.n : 'un ancien employé';
    if (op === 'conge.cancel') { // le demandeur tant que la demande est en attente ; la Direction à tout moment (les jours marqués disparaissent avec la demande)
      if (!dir && !(me && c.p === me.id && c.st === 'ask')) return bad(403, 'Seul le demandeur annule une demande en attente.');
      doc.CONG.splice(doc.CONG.indexOf(c), 1);
      pushLog(doc, who, 'Demande de congé de ' + nm + ' annulée', { k: 'Congés' });
      return null;
    }
    // Décision : la Direction, ou le responsable DIRECT de la personne (jamais pour soi-même ni pour quelqu'un hors de son équipe directe).
    if (!dir && !(r.role === 'resp' && q && c.p !== me.id && q.boss === me.id)) return bad(403, 'Cette demande est hors de votre périmètre.');
    if (typeof b.ok !== 'boolean') return bad(400, 'Décision invalide.');
    const dwhy = b.dwhy === undefined || b.dwhy === null ? '' : typeof b.dwhy === 'string' ? b.dwhy.trim() : null;
    if (dwhy === null || dwhy.length > MAX_CONG_WHY) return bad(400, 'Motif trop long (' + MAX_CONG_WHY + ' caractères au plus).');
    if (!(c.st === 'ask' || (c.st === 'ok' && b.ok === false))) return bad(400, 'Cette demande est déjà décidée.'); // une demande acceptée peut encore être refusée (les jours sont alors retirés)
    const prevSt = c.st;
    c.st = b.ok ? 'ok' : 'no'; c.by = dir ? 'dir' : me.id; c.dAt = new Date().toISOString();
    if (!b.ok && dwhy) c.dwhy = dwhy; else delete c.dwhy;
    pushLog(doc, who, 'Demande de congé de ' + nm + ' du ' + c.from + ' au ' + c.to + (b.ok ? ' acceptée' : ' refusée'), { k: 'Congés', b: prevSt === 'ok' ? 'Acceptée' : 'En attente', f: b.ok ? 'Acceptée' : 'Refusée' });
    return null;
  }
  if (op === 'incident.add') { // Acteur ou Responsable (le Visionneur est refusé plus haut) ; l'auteur est celui que le serveur connaît, jamais un champ du client
    if (dir || !me) return bad(403, 'Seul un employé signale un incident.');
    const txt = typeof b.txt === 'string' ? b.txt.trim() : '';
    if (!txt) return bad(400, 'Écrivez votre message.');
    if (txt.length > MAX_INC_TXT) return bad(400, 'Message trop long (' + MAX_INC_TXT + ' caractères au plus).');
    let tkId;
    if (b.tk !== undefined && b.tk !== null && b.tk !== '') {
      const t = T.find((x) => isObj(x) && String(x.id) === String(b.tk));
      if (!t) return bad(400, 'Tâche inexistante.');
      if (!inScope(t)) return bad(403, 'Cette tâche est hors de votre périmètre.');
      tkId = t.id;
    }
    if (!Array.isArray(doc.INC)) doc.INC = [];
    if (doc.INC.length >= MAX_INC) { // purge des plus anciens incidents réglés ; si tous sont ouverts, on refuse plutôt que d'en perdre un
      const done = doc.INC.filter((x) => x.st === 'done').sort((a, c) => Date.parse(a.at) - Date.parse(c.at));
      while (doc.INC.length >= MAX_INC && done.length) doc.INC.splice(doc.INC.indexOf(done.shift()), 1);
      if (doc.INC.length >= MAX_INC) return bad(400, 'Trop d’incidents ouverts : la direction doit en régler quelques-uns.');
    }
    const inc = { id: 'i' + require('crypto').randomBytes(6).toString('hex'), who: me.id, txt, at: new Date().toISOString(), st: 'open' };
    if (tkId !== undefined) inc.tk = tkId;
    doc.INC.push(inc);
    pushLog(doc, who, 'Incident signalé' + (tkId !== undefined ? ' (tâche liée)' : ''), { a: 'ajout', k: 'Incidents' }); // le contenu du message n'est pas recopié au journal
    return null;
  }
  if (op === 'incident.done' || op === 'incident.reopen') { // marquer réglé : Direction seulement
    if (!dir) return bad(403, 'Seule la direction marque un incident comme réglé.');
    const inc = list(doc.INC).find((x) => x && x.id === b.id);
    if (!inc) return bad(404, 'Incident introuvable.');
    const toDone = op === 'incident.done';
    if ((inc.st === 'done') === toDone) return null; // déjà dans cet état
    inc.st = toDone ? 'done' : 'open';
    if (toDone) { inc.doneAt = new Date().toISOString(); inc.doneBy = who.slice(0, 60); } else { delete inc.doneAt; delete inc.doneBy; }
    const au = person(inc.who);
    pushLog(doc, who, 'Incident de ' + (au ? au.n : 'un ancien employé') + (toDone ? ' marqué réglé' : ' rouvert'), { k: 'Incidents', b: toDone ? 'Ouvert' : 'Réglé', f: toDone ? 'Réglé' : 'Ouvert' });
    return null;
  }
  return bad(400, 'Opération inconnue.');
}

// Renvoie { ok:true, version, doc, me } | { ok:false, status, error }. Pas de 409 : l'opération est relue et appliquée sous verrou.
function op(userId, activityId, name, body) {
  const owner = docOwner(activityId);
  if (!owner || !isMember(userId, activityId)) return bad(403, 'Accès refusé.');
  if (name === 'pointage.in' || name === 'pointage.out' || name === 'pointage.fix') return pointageOp(userId, activityId, name, body || {}); // table à part : le document n'est ni réécrit ni versionné
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db.prepare('SELECT doc, version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(owner, activityId);
    const doc = row ? parse(row.doc) : null;
    if (!doc) { db.exec('ROLLBACK'); return bad(404, 'Aucun document Management pour cette activité.'); }
    const r = roleOf(userId, activityId, doc);
    if (!r) { db.exec('ROLLBACK'); return bad(403, 'Accès refusé.'); }
    const me = r.personId ? people(doc).find((x) => x.id === r.personId) : null;
    const before = parse(row.doc);
    recur.apply(doc, new Date()); // occurrences du jour : générées ici aussi (idempotent)
    pruneNotes(doc); // notes d'une tâche retirée ou archivée, NOTES stocké invalide : nettoyés avant l'opération
    const out = applyOp(doc, r, me, name, body || {}, userId, activityId);
    if (out) { db.exec('ROLLBACK'); return out; }
    pruneNotes(doc);
    const json = JSON.stringify(doc);
    if (Buffer.byteLength(json, 'utf8') > MAX_BYTES) { db.exec('ROLLBACK'); return bad(400, 'Document trop volumineux (1 Mo au plus).'); }
    const next = row.version + 1;
    db.prepare('UPDATE management_act_docs SET doc = ?, version = ?, updatedAt = ? WHERE userId = ? AND activityId = ?').run(json, next, new Date().toISOString(), owner, activityId);
    db.exec('COMMIT');
    notifyChange(activityId, before, doc, userId);
    return { ok: true, version: next, doc: viewFor(r.role, r.personId, doc, activityId), me: r };
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}

// ---- Chrono sur les tâches (option « chrono », 2 janv. 2027) : objectifs de la semaine, démarrage et arrêt d'un chrono relié à UNE tâche assignée. ----
// Un seul chrono par compte (running_timers : clé = compte). Le temps est écrit dans time_entries (mgTaskId), donc dans la feuille de temps de l'employé ; le document ne reçoit jamais de minutes.
// Intitulé et pôle d'un objectif hebdomadaire de l'activité (jamais un secteur : le temps remonte au pôle), ou null.
function weeklyOf(activityId, id) {
  const w = db.prepare('SELECT w.id, w.text, p.category FROM goal_weekly w JOIN goal_periods p ON p.id = w.periodId WHERE w.id = ? AND p.activityId = ?').get(id, activityId);
  const l = w && String(w.text || '').trim();
  if (!l) return null;
  const pole = require('./goals').resolveToPole(activityId, w.category);
  return { id: w.id, l: l.length > 120 ? l.slice(0, 119) + '…' : l, p: typeof pole === 'string' && pole.length <= 40 ? pole : undefined };
}
// Contexte commun des routes du chrono : activité, document, rôle réel, fiche. Acteur et Responsable seulement (le Visionneur et la Direction sans fiche sont refusés).
function chronoGate(userId, activityId, lenient) {
  const owner = docOwner(activityId);
  if (!owner || !isMember(userId, activityId)) return bad(403, 'Accès refusé.', 'management_forbidden');
  const doc = get(owner, activityId).doc, r = doc ? roleOf(userId, activityId, doc) : null;
  if (!r || (r.role !== 'act' && r.role !== 'resp')) return bad(403, 'Accès refusé.', 'management_forbidden');
  const me = people(doc).find((x) => x.id === r.personId);
  if (!me || me.ancien) return bad(403, 'Accès refusé.', 'management_forbidden');
  if (!lenient) { // l'arrêt reste possible même si l'option ou Team sont éteints depuis : le temps déjà chronométré n'est jamais perdu
    if (!isOn(userId, activityId)) return bad(403, 'Team est éteint pour cette activité.', 'management_off');
    if (!optOn(doc, 'chrono')) return optOff();
  }
  return { ok: true, doc, r, me };
}
function chronoStart(userId, activityId, taskId) {
  const g = chronoGate(userId, activityId);
  if (!g.ok) return g;
  if (!g.me.ci) return bad(403, 'Lisez d’abord l’information sur le chrono des tâches.', 'chrono_info');
  const act = db.prepare('SELECT active FROM activities WHERE id = ?').get(activityId);
  if (!act || !act.active) return bad(400, 'Activité invalide.');
  const t = list(g.doc.T).find((x) => isObj(x) && String(x.id) === String(taskId));
  if (!t) return bad(404, 'Tâche introuvable.');
  if (t.who !== g.me.id && !hasCo(t, g.me.id)) return bad(403, 'Cette tâche ne vous est pas assignée.');
  if (t.st === 'done') return bad(400, 'Cette tâche est déjà faite.');
  const cats = require('./categories');
  let key = isObj(t.ob) && t.ob.p ? cats.resolveToPole(activityId, t.ob.p) : null; // jamais un secteur ; un pôle retiré depuis : pas de catégorie
  if (key && !cats.isValidCategoryOrSecteurForActivity(activityId, key)) key = null;
  const startTime = new Date().toISOString();
  try {
    db.prepare('INSERT INTO running_timers (userId, activityId, startTime, note, goalCategory, mgTaskId) VALUES (?, ?, ?, ?, ?, ?)').run(userId, activityId, startTime, '', key, String(t.id));
  } catch (e) {
    if (db.prepare('SELECT 1 FROM running_timers WHERE userId = ?').get(userId)) return bad(409, 'Un chrono est déjà en cours.', 'chrono_running'); // jamais touché
    throw e;
  }
  return { ok: true, startTime, taskId: String(t.id) };
}
function chronoStop(userId, activityId, timezone) {
  const g = chronoGate(userId, activityId, true);
  if (!g.ok) return g;
  const running = db.prepare('SELECT * FROM running_timers WHERE userId = ?').get(userId);
  if (!running || running.activityId !== activityId || !running.mgTaskId) return bad(400, 'Aucun chrono sur une tâche de cette activité n’est en cours.');
  const startTime = new Date(running.startTime);
  let stopTime = new Date();
  if (stopTime <= startTime) stopTime = new Date(startTime.getTime() + 1000);
  const msg = require('./timerstop').checkStop(userId, startTime, stopTime, false);
  if (msg) return bad(400, msg);
  const saved = require('./timerstop').saveEntry(userId, running, startTime, stopTime, '', running.goalCategory || null, timezone); // la catégorie a été fixée au démarrage, aucun choix à refaire
  return { ok: true, taskId: running.mgTaskId, seconds: saved.durationSeconds, entryId: saved.entryId };
}
// Objectifs hebdomadaires de la semaine courante du plan collectif, { id, l, p } seulement (Direction ; Responsable avec le droit « réassigner »), pour relier une tâche.
function weeklyGoals(userId, activityId) {
  const owner = docOwner(activityId);
  if (!owner || !isMember(userId, activityId)) return bad(403, 'Accès refusé.', 'management_forbidden');
  const doc = get(owner, activityId).doc, r = doc ? roleOf(userId, activityId, doc) : null;
  if (!r || (r.role !== 'dir' && !(r.role === 'resp' && doc.PERM && doc.PERM.resp && doc.PERM.resp.reassign))) return bad(403, 'Accès refusé.', 'management_forbidden');
  if (!isOn(userId, activityId)) return bad(403, 'Team est éteint pour cette activité.', 'management_off');
  if (!optOn(doc, 'chrono')) return optOff();
  if (!require('./modules').isEnabled(userId, 'roadmap')) return { ok: true, list: [] }; // Objectifs éteint : aucun nouvel objectif listé (les liens déjà posés restent)
  const goals = require('./goals'), cats = require('./categories'), today = goals.todayLocal();
  const rows = db.prepare("SELECT w.id, w.weekIndex, p.startDate, p.endDate FROM goal_weekly w JOIN goal_periods p ON p.id = w.periodId WHERE p.activityId = ? AND p.startDate <= ? AND p.endDate >= ? AND TRIM(w.text) <> '' ORDER BY p.category, w.weekIndex, w.id").all(activityId, today, today);
  const out = [];
  rows.forEach((x) => { const b = goals.weekBoundsIn({ startDate: x.startDate, endDate: x.endDate }, x.weekIndex); if (b.start <= today && today <= b.end) { const o = weeklyOf(activityId, x.id); if (o) { const e = { id: o.id, l: o.l }; if (o.p) { e.p = o.p; const cs = cats.categoriesForActivity(activityId), i = cs.findIndex((c) => c.key === o.p); e.pn = cats.categoryLabelFor(activityId, o.p); e.pi = i < 0 ? 0 : i; } out.push(e); } } });
  return { ok: true, list: out };
}

// ---- Invitation d'un employé par lien (24 déc. 2026) : jeton à usage unique, HACHÉ en base (jamais le jeton lui-même), 7 jours, lié à (activité, fiche), révocable. ----
// Le mécanisme activity_invites vise un pseudo précis (toUserId obligatoire) : il ne convient pas à un lien ; table dédiée, sans donnée personnelle (empreinte, identifiant de fiche, dates).
db.exec(`CREATE TABLE IF NOT EXISTS management_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tokenHash TEXT NOT NULL UNIQUE,
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  personId TEXT NOT NULL,
  createdBy TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  usedAt TEXT,
  revokedAt TEXT
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_mgmt_invites_act ON management_invites(activityId, personId)');
// Rappels (lot D) : mémoire des envois, clé sans donnée personnelle (identifiants de fiche et de tâche, date), purgée après 30 jours ; cascade avec l'activité ; vidée des sauvegardes.
db.exec(`CREATE TABLE IF NOT EXISTS management_notif_log (
  activityId INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  dedupKey TEXT NOT NULL,
  sentAt TEXT NOT NULL,
  PRIMARY KEY (activityId, dedupKey)
)`);
const INVITE_DAYS = 7;
const hashToken = (t) => require('crypto').createHash('sha256').update(String(t)).digest('hex');

function ownerRow(activityId) {
  const owner = docOwner(activityId);
  const row = owner ? db.prepare('SELECT doc, version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(owner, activityId) : null;
  return { owner, row, doc: row ? parse(row.doc) : null };
}

// Direction seulement (vérifié par la route). Renvoie { ok, token, expiresAt } | { ok:false, status, error }. Un nouveau lien remplace (révoque) les liens en attente de la même fiche.
function inviteCreate(userId, activityId, personId) {
  if (typeof personId !== 'string' || !personId) return bad(400, 'Fiche invalide.');
  const { doc } = ownerRow(activityId);
  const p = people(doc).find((x) => x.id === personId);
  if (!p) return bad(404, 'Fiche introuvable.');
  if (p.ancien) return bad(409, 'Cette fiche est celle d’un ancien employé.');
  if (p.uid) return bad(409, 'Cette fiche est déjà reliée à un compte.');
  const now = new Date(), token = require('crypto').randomBytes(32).toString('base64url'), exp = new Date(now.getTime() + INVITE_DAYS * 864e5).toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM management_invites WHERE expiresAt < ?').run(new Date(now.getTime() - 30 * 864e5).toISOString()); // ménage : liens échus depuis plus de 30 jours
    db.prepare('UPDATE management_invites SET revokedAt = ? WHERE activityId = ? AND personId = ? AND usedAt IS NULL AND revokedAt IS NULL').run(now.toISOString(), activityId, personId);
    db.prepare('INSERT INTO management_invites (tokenHash, activityId, personId, createdBy, createdAt, expiresAt) VALUES (?, ?, ?, ?, ?, ?)').run(hashToken(token), activityId, personId, userId, now.toISOString(), exp);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
  return { ok: true, token, expiresAt: exp };
}

// Liens en attente (non utilisés, non révoqués, non expirés) d'une activité : fiche et échéance seulement, jamais le jeton ni son empreinte. Pour la vue Direction.
function pendingInvites(activityId) {
  return db.prepare('SELECT personId, expiresAt FROM management_invites WHERE activityId = ? AND usedAt IS NULL AND revokedAt IS NULL AND expiresAt > ? ORDER BY id').all(activityId, new Date().toISOString()).map((r) => ({ personId: r.personId, expiresAt: r.expiresAt }));
}

function inviteRevoke(activityId, personId) {
  const r = db.prepare('UPDATE management_invites SET revokedAt = ? WHERE activityId = ? AND personId = ? AND usedAt IS NULL AND revokedAt IS NULL').run(new Date().toISOString(), activityId, String(personId || ''));
  return { ok: true, revoked: Number(r.changes) || 0 };
}

// Lecture seule d'un lien (écran « vous êtes invité » avant d'accepter) : nom de l'activité, poste et nom de la fiche pour le porteur du lien connecté ; mêmes refus que l'acceptation, rien n'est consommé.
function inviteInfo(userId, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return bad(404, 'Lien d’invitation introuvable.');
  const inv = db.prepare('SELECT * FROM management_invites WHERE tokenHash = ?').get(hashToken(token));
  if (!inv) return bad(404, 'Lien d’invitation introuvable.');
  if (inv.revokedAt) return bad(410, 'Ce lien a été révoqué par la Direction.');
  if (inv.usedAt) return bad(410, 'Ce lien a déjà été utilisé.');
  if (inv.expiresAt < new Date().toISOString()) return bad(410, 'Ce lien a expiré. Demandez-en un nouveau à la Direction.');
  const act = db.prepare('SELECT id, name, active FROM activities WHERE id = ?').get(inv.activityId);
  if (!act || !act.active) return bad(404, 'Cette activité n’existe plus.');
  const { doc } = ownerRow(inv.activityId), P = people(doc), p = P.find((x) => x.id === inv.personId);
  if (!p) return bad(404, 'Cette fiche n’existe plus.');
  if (p.uid || p.ancien) return bad(409, 'Cette fiche est déjà reliée à un compte.');
  if (responsables.isManager(userId, inv.activityId)) return bad(409, 'Votre compte dirige déjà cette activité : il ne peut pas être relié à une fiche d’employé.');
  if (P.some((x) => x.uid === userId)) return bad(409, 'Votre compte est déjà relié à une autre fiche de cette activité.');
  return { ok: true, activityName: act.name, personName: p.n, role: p.role || '' };
}

// Le compte connecté utilise le lien : membre de l'activité à portée « aucune » ('-' : ni objectifs, ni chrono, ni classement, ni Communauté), fiche reliée, jeton consommé, le tout en une transaction.
function inviteAccept(userId, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return bad(404, 'Lien d’invitation introuvable.');
  db.exec('BEGIN IMMEDIATE');
  try {
    const inv = db.prepare('SELECT * FROM management_invites WHERE tokenHash = ?').get(hashToken(token));
    const fail = (st, msg) => { db.exec('ROLLBACK'); return bad(st, msg); };
    if (!inv) return fail(404, 'Lien d’invitation introuvable.');
    if (inv.revokedAt) return fail(410, 'Ce lien a été révoqué par la Direction.');
    if (inv.usedAt) return fail(410, 'Ce lien a déjà été utilisé.');
    if (inv.expiresAt < new Date().toISOString()) return fail(410, 'Ce lien a expiré. Demandez-en un nouveau à la Direction.');
    const act = db.prepare('SELECT id, active FROM activities WHERE id = ?').get(inv.activityId);
    if (!act || !act.active) return fail(404, 'Cette activité n’existe plus.');
    const { owner, row, doc } = ownerRow(inv.activityId);
    const P = people(doc), p = P.find((x) => x.id === inv.personId);
    if (!row || !p) return fail(404, 'Cette fiche n’existe plus.');
    if (p.uid || p.ancien) return fail(409, 'Cette fiche est déjà reliée à un compte.');
    if (responsables.isManager(userId, inv.activityId)) return fail(409, 'Votre compte dirige déjà cette activité : il ne peut pas être relié à une fiche d’employé.');
    if (P.some((x) => x.uid === userId)) return fail(409, 'Votre compte est déjà relié à une autre fiche de cette activité.');
    const now = new Date().toISOString();
    if (!isMember(userId, inv.activityId)) {
      const u = db.prepare('SELECT theme FROM users WHERE id = ?').get(userId);
      const palette = require('./theme').paletteFor(u && u.theme), n = db.prepare('SELECT COUNT(*) AS n FROM activity_members WHERE activityId = ?').get(inv.activityId).n;
      db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(inv.activityId, userId, palette[n % palette.length], now);
      require('./portee').poserALAcceptation(inv.activityId, userId, require('./portee').AUCUNE, inv.createdBy); // portée '-' : l'employé ne voit RIEN d'autre de l'activité
    } // déjà membre (compte existant de l'activité) : sa portée actuelle n'est jamais réduite en silence
    db.prepare('UPDATE activity_members SET managementOn = 1 WHERE activityId = ? AND userId = ?').run(inv.activityId, userId); // l'employé doit retrouver le module même s'il l'avait éteint
    p.uid = userId;
    db.prepare('UPDATE management_act_docs SET doc = ?, version = ?, updatedAt = ? WHERE userId = ? AND activityId = ?').run(JSON.stringify(doc), row.version + 1, now, owner, inv.activityId);
    db.prepare('UPDATE management_invites SET usedAt = ? WHERE id = ?').run(now, inv.id);
    db.exec('COMMIT');
    return { ok: true, activityId: inv.activityId };
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } throw e; }
}

// Départ d'un salarié (compte supprimé, activité quittée ou membre exclu) : sa fiche est CONSERVÉE, le lien `uid` retiré, statut « ancien employé » (l'employeur peut la supprimer).
// À appeler dans la transaction de l'appelant. Tous les documents de l'activité (propriétaire actuel ou ancien) sont examinés ; ne lève jamais.
function detachAccount(activityId, userId) {
  try {
    const rows = db.prepare('SELECT userId, doc, version FROM management_act_docs WHERE activityId = ?').all(activityId), day = new Date().toISOString().slice(0, 10), now = new Date().toISOString();
    rows.forEach((r) => {
      const doc = parse(r.doc), hit = people(doc).filter((x) => x.uid === userId);
      if (!hit.length) return;
      hit.forEach((x) => { delete x.uid; x.ancien = true; x.ancienDate = day; });
      if (Array.isArray(doc.T)) doc.T.forEach((t) => { if (isObj(t) && Array.isArray(t.co)) { t.co = t.co.filter((c) => !hit.some((x) => x.id === c)); if (!t.co.length) delete t.co; } }); // plus de partage avec un ancien employé
      db.prepare('UPDATE management_act_docs SET doc = ?, version = ?, updatedAt = ? WHERE userId = ? AND activityId = ?').run(JSON.stringify(doc), r.version + 1, now, r.userId, activityId);
    });
    db.prepare('UPDATE management_invites SET revokedAt = ? WHERE activityId = ? AND createdBy = ? AND usedAt IS NULL AND revokedAt IS NULL').run(new Date().toISOString(), activityId, userId);
  } catch (e) { console.warn('[management] detachAccount :', e.message); }
}

// Héritier désigné (champ `heritier` du document) du compte qui part : renvoie son uid s'il est encore membre de l'activité (le partant doit déjà en être retiré), sinon null.
function heritierOf(activityId, fromUserId) {
  const r = db.prepare('SELECT doc FROM management_act_docs WHERE userId = ? AND activityId = ?').get(fromUserId, activityId);
  const h = r && parse(r.doc) && parse(r.doc).heritier;
  return typeof h === 'string' && h && h !== fromUserId && isMember(h, activityId) ? h : null;
}

// Génération des occurrences du jour pour toutes les activités (minuteur de managementnotif.js, aussi après un redémarrage) : idempotent grâce à doc.RGEN ; ne lève jamais.
function runRecurring(now) {
  now = now instanceof Date ? now : new Date();
  let created = 0;
  const rows = db.prepare("SELECT userId, activityId FROM management_act_docs WHERE doc LIKE '%\"REC\":[{%' OR doc LIKE '%\"rid\"%'").all();
  for (const x of rows) {
    try {
      db.exec('BEGIN IMMEDIATE');
      const row = db.prepare('SELECT doc, version FROM management_act_docs WHERE userId = ? AND activityId = ?').get(x.userId, x.activityId), doc = row && parse(row.doc);
      const out = doc ? recur.apply(doc, now) : { created: 0, archived: 0 };
      if (doc && out.archived) pruneNotes(doc); // occurrences archivées : leurs notes partent avec elles
      if (out.created || out.archived) {
        const json = JSON.stringify(doc);
        if (Buffer.byteLength(json, 'utf8') > MAX_BYTES) { db.exec('ROLLBACK'); console.warn('[management] tâches récurrentes : document trop volumineux, activité ' + x.activityId); continue; }
        db.prepare('UPDATE management_act_docs SET doc = ?, version = ?, updatedAt = ? WHERE userId = ? AND activityId = ?').run(json, row.version + 1, now.toISOString(), x.userId, x.activityId);
        created += out.created;
      }
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ } console.warn('[management] tâches récurrentes de l\'activité ' + x.activityId + ' ignorées :', e.message); }
  }
  return { created };
}

module.exports = { purgeFils, filSeesTask, filSeesInc, inChain, purgePointages, setPointageClock: (f) => { ptClock = typeof f === 'function' ? f : () => new Date(); }, runRecurring, inviteCreate, inviteAccept, inviteRevoke, inviteInfo, pendingInvites, detachAccount, heritierOf, get, put, isOn, transferDoc, docOwner, roleOf, canAccess, viewFor, op, chronoStart, chronoStop, weeklyGoals, inTeam, isRespP, MAX_BYTES, MAX_LOG, MAX_INC, MAX_CONG };
