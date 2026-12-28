// Module « Management » : tâches récurrentes et listes de contrôle (28 déc. 2026, tâche 5 du chantier Team). Fonctions PURES (aucun accès base) : management.js les appelle sous verrou.
//  - doc.REC : modèles [{ id, l, who?, site, days: [0..6] (0 = dimanche ; vide = tous les jours), chk: [{ id, l }] (20 au plus), on }] (50 au plus), gérés par la Direction (PUT du document).
//  - Occurrence = tâche de T avec `rid` (modèle), `day` (AAAA-MM-JJ, fuseau America/Toronto comme le reste du serveur) et `chk` [{ id, l, d, by?, at? }] ; id déterministe 'o<rid>_<jour>' : pas de doublon possible.
//  - doc.RGEN : { rid: dernier jour généré } (posé par le serveur) : une occurrence supprimée ou archivée n'est jamais regénérée, un redémarrage ou un double appel ne produit rien de plus.
//  - doc.ARCH : occurrences de plus de 14 jours, forme compacte (500 au plus) ; soupape : si le document dépasse BUDGET octets, les plus anciennes occurrences passées sont archivées plus tôt.
const { isoDateOf, DEFAULT_TIMEZONE } = require('./dates');

const MAX_REC = 50, MAX_CHK = 20, MAX_ARCH = 500, KEEP_DAYS = 14, MAX_L = 80, BUDGET = 600 * 1024;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x) => (Array.isArray(x) ? x : []);
const idOk = (x) => typeof x === 'string' && /^[\w-]{1,30}$/.test(x);
const dayRe = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (now) => isoDateOf(now, DEFAULT_TIMEZONE);
const weekdayOf = (day) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10))).getUTCDay();
const addDays = (day, n) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n)).toISOString().slice(0, 10);
const occId = (rid, day) => 'o' + rid + '_' + day;

// Renvoie un message d'erreur ou null (REC, RGEN, ARCH, et rid/day/chk des tâches de `doc.T`).
function validate(doc, hasSite, hasPerson) {
  if ('REC' in doc) {
    if (!Array.isArray(doc.REC) || doc.REC.length > MAX_REC) return 'Tâches récurrentes invalides (' + MAX_REC + ' au plus).';
    const ids = new Set();
    for (const m of doc.REC) {
      if (!isObj(m) || !idOk(m.id) || typeof m.l !== 'string' || !m.l.trim() || m.l.length > MAX_L) return 'Tâche récurrente invalide (titre de 1 à ' + MAX_L + ' caractères).';
      if (ids.has(m.id)) return 'Tâche récurrente en double.';
      ids.add(m.id);
      if (m.who !== undefined && m.who !== '' && (typeof m.who !== 'string' || m.who.length > 40 || !hasPerson(m.who))) return 'Tâche récurrente assignée à un employé inexistant.';
      if (m.site !== undefined && m.site !== '' && (typeof m.site !== 'string' || !hasSite(m.site))) return 'Tâche récurrente rattachée à un site inexistant.';
      if (!Array.isArray(m.days) || m.days.length > 7 || m.days.some((d, i) => !Number.isInteger(d) || d < 0 || d > 6 || m.days.indexOf(d) !== i)) return 'Jours de la tâche récurrente invalides.';
      if (!Array.isArray(m.chk) || m.chk.length > MAX_CHK) return 'Points à cocher invalides (' + MAX_CHK + ' au plus).';
      const cids = new Set();
      for (const c of m.chk) {
        if (!isObj(c) || !idOk(c.id) || typeof c.l !== 'string' || !c.l.trim() || c.l.length > MAX_L || cids.has(c.id)) return 'Point à cocher invalide (texte de 1 à ' + MAX_L + ' caractères).';
        cids.add(c.id);
      }
      if (typeof m.on !== 'boolean') return 'État de la tâche récurrente invalide.';
    }
  }
  if ('RGEN' in doc) {
    if (!isObj(doc.RGEN) || Object.keys(doc.RGEN).length > MAX_REC * 2) return 'Génération des tâches récurrentes invalide.';
    for (const k of Object.keys(doc.RGEN)) if (!idOk(k) || typeof doc.RGEN[k] !== 'string' || !dayRe.test(doc.RGEN[k])) return 'Génération des tâches récurrentes invalide.';
  }
  if ('ARCH' in doc) {
    if (!Array.isArray(doc.ARCH) || doc.ARCH.length > MAX_ARCH) return 'Archive des tâches récurrentes invalide.';
    for (const a of doc.ARCH) {
      if (!isObj(a) || !idOk(a.rid) || typeof a.day !== 'string' || !dayRe.test(a.day) || typeof a.done !== 'boolean') return 'Archive des tâches récurrentes invalide.';
      if (a.who !== undefined && (typeof a.who !== 'string' || a.who.length > 40)) return 'Archive des tâches récurrentes invalide.';
      if (a.by !== undefined && (typeof a.by !== 'string' || a.by.length > 60)) return 'Archive des tâches récurrentes invalide.';
      if (a.at !== undefined && (typeof a.at !== 'string' || a.at.length > 40)) return 'Archive des tâches récurrentes invalide.';
      if (!Number.isInteger(a.chkDone) || !Number.isInteger(a.chkTotal) || a.chkDone < 0 || a.chkTotal < a.chkDone || a.chkTotal > MAX_CHK) return 'Archive des tâches récurrentes invalide.';
    }
  }
  const keys = new Set();
  for (const t of list(doc.T)) {
    if (!isObj(t)) continue;
    if (t.rid !== undefined || t.day !== undefined) {
      if (!idOk(t.rid) || typeof t.day !== 'string' || !dayRe.test(t.day)) return 'Occurrence de tâche récurrente invalide.';
      const k = t.rid + '|' + t.day;
      if (keys.has(k)) return 'Occurrence en double (même tâche récurrente, même jour).';
      keys.add(k);
    }
    if (t.chk !== undefined) {
      if (!Array.isArray(t.chk) || t.chk.length > MAX_CHK) return 'Points à cocher invalides (' + MAX_CHK + ' au plus).';
      const cids = new Set();
      for (const c of t.chk) {
        if (!isObj(c) || !idOk(c.id) || typeof c.l !== 'string' || !c.l.trim() || c.l.length > MAX_L || typeof c.d !== 'boolean' || cids.has(c.id)) return 'Point à cocher invalide.';
        cids.add(c.id);
        if (c.by !== undefined && (typeof c.by !== 'string' || c.by.length > 60)) return 'Point à cocher invalide.';
        if (c.at !== undefined && (typeof c.at !== 'string' || c.at.length > 40 || isNaN(Date.parse(c.at)))) return 'Point à cocher invalide.';
      }
    }
  }
  return null;
}

// PURE : les occurrences à créer pour le jour courant (aucune mutation). Jours manqués : jamais de rattrapage (seul le jour courant).
function planOccurrences(doc, now) {
  const day = dayOf(now), wd = weekdayOf(day), out = [];
  const have = new Set(list(doc.T).filter((t) => isObj(t) && t.rid).map((t) => t.rid + '|' + t.day));
  const gen = isObj(doc.RGEN) ? doc.RGEN : {};
  list(doc.REC).forEach((m) => {
    if (!isObj(m) || m.on === false || !idOk(m.id)) return;
    if (m.days.length && !m.days.includes(wd)) return;
    if ((gen[m.id] || '') >= day || have.has(m.id + '|' + day)) return;
    const person = m.who ? list(doc.P).find((p) => isObj(p) && p.id === m.who && !p.ancien) : null; // personne partie : tâche non affiliée
    const site = m.site && (!isObj(doc.SITES) || Object.prototype.hasOwnProperty.call(doc.SITES, m.site)) ? m.site : '';
    out.push({ rid: m.id, day, task: { id: occId(m.id, day), l: m.l, site, sec: '', who: person ? person.id : '', st: 'todo', rec: m.days.length && m.days.length < 7 ? 'jours choisis' : 'chaque jour', rid: m.id, day, chk: m.chk.map((c) => ({ id: c.id, l: c.l, d: false })) } });
  });
  return out;
}

// Archive compacte d'une occurrence : qui l'a faite, quand, combien de points.
function compact(t) {
  const chk = list(t.chk), a = { rid: t.rid, day: t.day, done: t.st === 'done', chkDone: chk.filter((c) => c.d).length, chkTotal: chk.length };
  if (t.who) a.who = t.who;
  if (t.st === 'done' && t.doneBy) a.by = String(t.doneBy).slice(0, 60);
  if (t.st === 'done' && typeof t.doneAt === 'string') a.at = t.doneAt;
  return a;
}

// Applique génération + archivage sur `doc` (mutation). Renvoie { created, archived }. Idempotent : un second appel au même instant ne change rien.
function apply(doc, now) {
  if (!isObj(doc)) return { created: 0, archived: 0, tasks: [] };
  const hasRec = Array.isArray(doc.REC) && doc.REC.length, hasOcc = list(doc.T).some((t) => isObj(t) && t.rid);
  if (!hasRec && !hasOcc && !doc.ARCH && !doc.RGEN) return { created: 0, archived: 0, tasks: [] };
  const plan = hasRec ? planOccurrences(doc, now) : [];
  if (plan.length) {
    if (!Array.isArray(doc.T)) doc.T = [];
    if (!isObj(doc.RGEN)) doc.RGEN = {};
    plan.forEach((o) => { doc.T.push(o.task); doc.RGEN[o.rid] = o.day; });
  }
  if (isObj(doc.RGEN)) { const ids = new Set(list(doc.REC).map((m) => m && m.id)); Object.keys(doc.RGEN).forEach((k) => { if (!ids.has(k)) delete doc.RGEN[k]; }); if (!Object.keys(doc.RGEN).length) delete doc.RGEN; }
  const today = dayOf(now), limit = addDays(today, -KEEP_DAYS), arch = Array.isArray(doc.ARCH) ? doc.ARCH : [];
  const isOcc = (t) => isObj(t) && t.rid && typeof t.day === 'string';
  const take = (pred) => { const keep = [], gone = []; list(doc.T).forEach((t) => (isOcc(t) && pred(t) ? gone : keep).push(t)); return { keep, gone }; };
  const seen = new Set(arch.map((a) => a.rid + '|' + a.day)), put = (t) => { const k = t.rid + '|' + t.day; if (!seen.has(k)) { seen.add(k); arch.push(compact(t)); } }; // jamais deux entrées pour la même occurrence
  let r = take((t) => t.day < limit), n = r.gone.length;
  if (n) { doc.T = r.keep; r.gone.forEach(put); }
  // Soupape : document trop gros (beaucoup de modèles x points) -> les plus anciennes occurrences passées partent plus tôt (jamais celles d'aujourd'hui).
  let size = Buffer.byteLength(JSON.stringify(doc), 'utf8');
  if (size > BUDGET) {
    const old = list(doc.T).filter((t) => isOcc(t) && t.day < today).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    const gone = new Set();
    for (const t of old) { if (size <= BUDGET) break; gone.add(t); put(t); size -= Buffer.byteLength(JSON.stringify(t), 'utf8'); n += 1; }
    if (gone.size) doc.T = list(doc.T).filter((t) => !gone.has(t));
  }
  if (n || arch.length) {
    arch.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    if (arch.length > MAX_ARCH) arch.splice(0, arch.length - MAX_ARCH); // les plus anciennes sont purgées
    if (arch.length) doc.ARCH = arch; else delete doc.ARCH;
  }
  return { created: plan.length, archived: n, tasks: plan.map((o) => o.task) };
}

// Points cochés : le serveur seul pose `by` et `at`. Le document complet de la Direction (PUT) ne peut pas en inventer : un point inchangé garde ce que le serveur avait, un point nouvellement coché reçoit l'auteur et l'instant du serveur.
function stampChk(doc, prev, byName) {
  const old = new Map();
  list(prev && prev.T).forEach((t) => { if (isObj(t) && Array.isArray(t.chk)) old.set(String(t.id), new Map(t.chk.filter(isObj).map((c) => [c.id, c]))); });
  const now = new Date().toISOString();
  list(doc.T).forEach((t) => {
    if (!isObj(t) || !Array.isArray(t.chk)) return;
    const o = old.get(String(t.id));
    t.chk.forEach((c) => {
      if (!isObj(c)) return;
      const p = o && o.get(c.id);
      if (!c.d) { delete c.by; delete c.at; return; }
      if (p && p.d && p.by && p.at) { c.by = p.by; c.at = p.at; return; }
      c.by = String(byName || 'Direction').slice(0, 60); c.at = now;
    });
  });
}

module.exports = { validate, planOccurrences, apply, stampChk, compact, dayOf, weekdayOf, occId, MAX_REC, MAX_CHK, MAX_ARCH, KEEP_DAYS, BUDGET };
