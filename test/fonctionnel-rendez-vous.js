// Test fonctionnel : prise de rendez-vous, phase 1 (créneaux, héritage, double réservation, consentement, fuseau et lundi, limites).
// Usage : node test/fonctionnel-rendez-vous.js (serveur réel, données temporaires, aucun appel réseau externe).
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-rdv-unit-'); // pour charger server/lib/rendezvous.js (fonctions pures de date) sans toucher aux vraies données
const { startServer, client, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

const ALL_DAYS = {}; ['1', '2', '3', '4', '5', '6', '7'].forEach((d) => { ALL_DAYS[d] = { from: '09:00', to: '11:00' }; });
const cfg = (o) => Object.assign({ enabled: true, duration: 30, buffer: 0, avail: ALL_DAYS }, o || {});
const MONTREAL = 'America/Toronto';
const MAILDIR = require('./lib/tmpdir').mkTmp('tmt-rdv-mail-'); process.env.NOESIS_MAIL_DIR = MAILDIR; // banc d'essai : les courriels sont écrits dans ce dossier (server/lib/mail.js)
const mails = () => require('fs').readdirSync(MAILDIR).map((n) => JSON.parse(require('fs').readFileSync(require('path').join(MAILDIR, n), 'utf8')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Ancienne réservation (avant le 9 déc. 2026) : une tâche liée par itemId. Créée par l'API puis liée directement dans la base du serveur d'essai.
const { DatabaseSync } = require('node:sqlite');
function legacyMaker(srv, c, A) {
  const sdb = new DatabaseSync(require('path').join(srv.dir, 'noesis.db'));
  return {
    sdb,
    bookingId: (name) => sdb.prepare('SELECT id FROM rdv_bookings WHERE name = ?').get(name).id,
    async make(name, label, cat, date) {
      const t = await c.post(`/api/activities/${A}/goals/categories/${cat}/tasks`, { label, dueDate: date });
      sdb.prepare('UPDATE rdv_bookings SET itemId = ? WHERE name = ?').run(t.body.id, name);
      return t.body;
    },
  };
}
const findTask = (o, re) => { if (Array.isArray(o)) { for (const x of o) { const r = findTask(x, re); if (r) return r; } } else if (o && typeof o === 'object') { if (typeof o.label === 'string' && re.test(o.label) && o.id != null) return o; for (const k of Object.keys(o)) { const r = findTask(o[k], re); if (r) return r; } } return null; };

(async () => {
  const pub = (base) => client(base, MONTREAL); // visiteur anonyme : aucun témoin de session

  // ---- fonctions pures : fuseau et lundi ----
  const lib = require('../server/lib/rendezvous');
  assert(lib.isoWeekday('2026-12-07') === 1 && lib.isoWeekday('2026-12-06') === 7 && lib.isoWeekday('2026-12-13') === 7, 'la semaine commence le lundi (lundi = 1, dimanche = 7)');
  assert(lib.zonedEpoch('2026-12-07', 540, 'America/Toronto') === Date.UTC(2026, 11, 7, 14, 0), '9 h à Montréal en hiver = 14 h UTC');
  assert(lib.zonedEpoch('2026-12-07', 540, 'America/Halifax') === Date.UTC(2026, 11, 7, 13, 0), '9 h à Halifax = 13 h UTC');
  assert(lib.zonedEpoch('2026-03-07', 540, 'America/Toronto') === Date.UTC(2026, 2, 7, 14, 0) && lib.zonedEpoch('2026-03-09', 540, 'America/Toronto') === Date.UTC(2026, 2, 9, 13, 0), 'heure d’été : 9 h = 14 h UTC avant le 8 mars, 13 h UTC après');
  const mon = { avail: { 1: { from: '09:00', to: '11:00' } }, buffer: 0 };
  assert(JSON.stringify(lib.gridFor(mon, '2026-12-07', 30)) === JSON.stringify([540, 570, 600, 630]), 'tranches de 30 min de 9 h à 11 h');
  assert(JSON.stringify(lib.gridFor({ avail: mon.avail, buffer: 15 }, '2026-12-07', 30)) === JSON.stringify([540, 585, 630]), 'battement de 15 min : 9 h, 9 h 45, 10 h 30');
  assert(lib.gridFor(mon, '2026-12-08', 30).length === 0, 'mardi sans disponibilité : aucun créneau');
  const tue = { avail: { 2: { from: '09:00', to: '10:00' } }, buffer: 0 };
  assert(JSON.stringify(lib.gridFor(tue, '2026-12-08', 15)) === JSON.stringify([540, 555, 570, 585]), 'tranches de 15 min');
  assert(lib.gridFor(tue, '2026-12-08', 45).length === 1, 'tranches de 45 min : un seul créneau dans l’heure');

  // ---- purge des coordonnées après 90 jours (nom, courriel, note) ----
  const rdb = require('../server/db');
  rdb.exec('PRAGMA foreign_keys = OFF');
  const ins = rdb.prepare("INSERT INTO rdv_bookings (ownerUserId, activityId, categoryKey, startMs, endMs, durationMin, name, email, note, consentAt, consentVersion, createdAt) VALUES ('u', 1, '', ?, ?, 30, 'Vieux Nom', 'v@exemple.test', 'vieille note', 'x', 'rdv-1', 'x')");
  const NOW = Date.now(), DAY = 86400000;
  ins.run(NOW - 100 * DAY, NOW - 100 * DAY + 1800000); ins.run(NOW - 10 * DAY, NOW - 10 * DAY + 1800000);
  const mkItem = (label) => Number(rdb.prepare("INSERT INTO sub_project_items (subProjectId, label, done, position, createdAt) VALUES (999, ?, 0, 0, 'x')").run(label).lastInsertRowid);
  const itOld = mkItem('Rendez-vous à 9 h 00 (30 min) – Vieux Nom'), itNew = mkItem('Rendez-vous à 9 h 00 (30 min) – Vieux Nom'), itOther = mkItem('Appeler Vieux – Nom');
  rdb.prepare('UPDATE rdv_bookings SET itemId = ? WHERE startMs < ?').run(itOld, NOW - 50 * DAY);
  rdb.prepare('UPDATE rdv_bookings SET itemId = ? WHERE startMs >= ?').run(itNew, NOW - 50 * DAY);
  lib.purgeOldContacts(NOW);
  const lab = (id) => rdb.prepare('SELECT label FROM sub_project_items WHERE id = ?').get(id).label;
  assert(lab(itOld) === 'Rendez-vous à 9 h 00 (30 min)', 'purge : le nom est aussi retiré du titre de la tâche (flux calendrier, IA, exports, partages)');
  assert(lab(itNew) === 'Rendez-vous à 9 h 00 (30 min) – Vieux Nom' && lab(itOther) === 'Appeler Vieux – Nom', 'purge : une tâche récente ou étrangère au rendez-vous n’est pas touchée');
  rdb.prepare("UPDATE sub_project_items SET dueDate = '2031-01-01' WHERE id IN (?, ?)").run(itNew, itOther); // planificateur simulé
  const dd = (id) => rdb.prepare('SELECT dueDate FROM sub_project_items WHERE id = ?').get(id).dueDate;
  assert(dd(itNew) !== '2031-01-01' && dd(itOther) === '2031-01-01', 'planificateur : le jour d’une tâche de rendez-vous ne change pas, celui d’une autre tâche change');
  const rows = rdb.prepare('SELECT name, email, note, startMs FROM rdv_bookings ORDER BY startMs').all();
  assert(rows[0].name === '' && rows[0].email === '' && rows[0].note === '', 'purge : après 90 jours, nom, courriel et note sont effacés');
  assert(rows[1].name === 'Vieux Nom' && rows[1].email !== '' && rows[1].note !== '', 'purge : un rendez-vous récent est conservé');
  assert(require('fs').readFileSync(require('path').join(__dirname, '..', 'server', 'lib', 'rendezvous.js'), 'utf8').includes('setInterval(() => purgeOldContacts(), 24 * 3600 * 1000).unref()'), 'purge : tâche planifiée quotidienne enregistrée');
  // anciennes données : une liste de durées (15/30/45) enregistrée avant le curseur reste lisible, la première valeur est reprise
  const insSet = rdb.prepare("INSERT INTO rdv_settings (activityId, categoryKey, userId, enabled, durations, buffer, avail, tz, updatedAt) VALUES (?, '', 'u', 1, ?, ?, '{}', 'America/Toronto', '2026-01-01')");
  insSet.run(990, '[15,30,45]', 10); insSet.run(991, '[45]', 0); insSet.run(992, 'pas du json', 5);
  const lg = (a) => lib.resolve(a, '_').settings;
  assert(lg(990).duration === 15 && lg(990).buffer === 10 && lg(991).duration === 45 && lg(992).duration === 30, 'anciennes données : liste 15/30/45 reprise à sa première valeur, valeur illisible = 30 min');
  assert(JSON.stringify(lib.gridFor({ avail: { 1: { from: '09:00', to: '12:00' } }, buffer: 7 }, '2026-12-07', 7)) === JSON.stringify([540, 554, 568, 582, 596, 610, 624, 638, 652, 666, 680, 694, 708, 722, 736, 750, 764, 778, 792, 806, 820, 834, 848, 862, 876, 890, 904, 918, 932, 946, 960, 974, 988, 1002, 1016, 1030, 1044, 1058, 1072, 1086, 1100, 1114, 1128, 1142, 1156, 1170, 1184, 1198, 1212, 1226, 1240, 1254, 1268, 1282, 1296, 1310, 1324, 1338, 1352, 1366, 1380, 1394, 1408, 1422, 1436].filter((m) => m + 7 <= 720)), 'curseur : durée 7 min et battement 7 min = un créneau toutes les 14 min');
  rdb.exec('PRAGMA foreign_keys = ON');

  const s = await startServer();
  try {
    const anon = pub(s.base);
    const u = await newUser(s.base, 'rdv');
    const { c, activityId: A } = u;
    const other = await newUser(s.base, 'rdv2');
    const url = (k) => `/api/activities/${A}/rendez-vous/${k}`;
    const base = `/api/activities/${A}/goals/categories`;
    const p1 = (await c.post(base, { label: 'P1' })).body.categories.find((p) => p.label === 'P1').key;
    const sec = async (label) => (await c.post(`${base}/${p1}/secteurs`, { label })).body.secteurs.find((x) => x.label === label).key;
    const s1 = await sec('S1'), s2 = await sec('S2');
    const overview = async () => JSON.stringify((await c.get(`/api/activities/${A}/goals/tasks/overview`)).body);

    // ---- droits et validation ----
    assert((await anon.get(url('_'))).status === 401, 'réglages : refusé sans session');
    assert((await other.c.get(url('_'))).status === 403, 'réglages : refusé à un non-membre');
    assert((await other.c.put(url('_'), cfg())).status === 403, 'enregistrement refusé à un non-membre');
    let r = await c.get(url('_'));
    assert(r.status === 200 && r.body.settings.enabled === false && !r.body.token, 'départ : désactivé, aucun lien');
    assert((await c.put(url('_'), cfg({ duration: 4 }))).status === 400, 'durée sous 5 min refusée');
    assert((await c.put(url('_'), cfg({ duration: 241 }))).status === 400, 'durée au-dessus de 240 min refusée');
    assert((await c.put(url('_'), cfg({ duration: 7.5 }))).status === 400, 'durée non entière refusée');
    assert((await c.put(url('_'), cfg({ duration: undefined }))).status === 400, 'durée absente refusée');
    assert((await c.put(url('_'), cfg({ buffer: 61 }))).status === 400, 'battement au-dessus de 60 min refusé');
    assert((await c.put(url('_'), cfg({ buffer: -1 }))).status === 400, 'battement négatif refusé');
    for (const [d, b] of [[5, 0], [7, 7], [45, 1], [90, 60], [240, 0]]) {
      const ok = await c.put(url('_'), cfg({ duration: d, buffer: b }));
      assert(ok.status === 200 && ok.body.settings.duration === d && ok.body.settings.buffer === b, 'curseur : durée ' + d + ' min, battement ' + b + ' min enregistrés tels quels');
    }
    assert((await c.put(url('_'), cfg())).status === 200, 'retour à 30 min / 0 min');
    assert((await c.put(url('_'), cfg({ avail: { 1: { from: '11:00', to: '09:00' } } }))).status === 400, 'fin avant le début refusée');
    assert((await c.put(url('_'), cfg({ avail: { 1: { from: '09:10', to: '10:00' } } }))).status === 400, 'heure hors tranche de 15 min refusée');
    assert((await c.put(url('_'), cfg({ avail: { 8: { from: '09:00', to: '10:00' } } }))).status === 400, 'jour inconnu refusé');
    assert((await c.put(url('zzz'), cfg())).status === 400, 'clé de catégorie inconnue refusée');

    // ---- l'activité règle : tous les jours de 9 h à 11 h ----
    r = await c.put(url('_'), cfg());
    const tokA = r.body.token;
    assert(r.status === 200 && r.body.settings.enabled && tokA && tokA.length >= 20, 'réglages de l’activité enregistrés, lien non devinable créé');

    // ---- créneaux d'un jour précis et plateformes ----
    {
      const day = (await anon.get('/api/rdv/' + tokA)).body.days[2];
      const first = day.times[0], rest = r.body.settings;
      const cut = await c.put(url('_'), cfg({ slots: { [day.date]: { [first]: false, '20:00': true } }, platforms: [{ name: 'Zoom', url: 'https://zoom.example/abc' }] }));
      assert(cut.status === 200 && cut.body.settings.slots[day.date][first] === false && cut.body.settings.platforms.length === 1 && cut.body.settings.platforms[0].id, 'jour précis et plateforme enregistrés');
      const after = (await anon.get('/api/rdv/' + tokA)).body.days.filter((d) => d.date === day.date)[0];
      assert(after && !after.times.includes(first) && after.times.includes('20:00'), 'créneau retiré disparaît, créneau ajouté apparaît');
      const pt = cut.body.platformLinks[cut.body.settings.platforms[0].id];
      assert(pt && pt !== tokA && (await anon.get('/api/rdv/' + pt)).body.platform === 'Zoom', 'un lien par plateforme : la page connaît la plateforme');
      assert((await c.put(url('_'), cfg({ platforms: [{ name: 'X', url: 'http://non-https.example' }] }))).status === 400, 'adresse de plateforme non https refusée');
      assert((await c.put(url('_'), cfg({ slots: { '2026-13-45': { '09:00': true } } }))).status === 400, 'jour invalide refusé');
      const bk = await anon.post('/api/rdv/' + pt + '/reserver', { date: day.date, time: after.times[0], prenom: 'Pat', nom: 'Test', courriel: 'pat@exemple.test', note: '', consentement: true, site: '' });
      assert(bk.status === 201 && bk.body.platform === 'Zoom', 'réservation par le lien Zoom : plateforme gardée ' + bk.status + ' ' + JSON.stringify(bk.body));
      assert((await c.put(url('_'), cfg())).status === 200 && (await anon.get('/api/rdv/' + pt)).status === 404, 'plateforme retirée : son lien ne marche plus');
      void rest;
    }
    // ---- page publique, sans compte ----
    let v = await anon.get(`/api/rdv/${tokA}`);
    await anon.get(`/api/rdv/${tokA}?v=1`); await anon.get(`/api/rdv/${tokA}`); // une seule visite compte : l'ouverture de la page (?v=1)
    const stv = await c.get(url('_'));
    assert(stv.body.stats && stv.body.stats.visits === 1 && stv.body.stats.bookings === 1 && stv.body.stats.rate === 100, 'trois chiffres : 1 visite, 1 rendez-vous (par Zoom), taux 100 %');
    assert(v.status === 200 && v.body.days.length >= 14, 'page publique : au moins deux semaines de jours offerts (' + (v.body.days || []).length + ')');
    const span = (Date.parse(v.body.days[v.body.days.length - 1].date) - Date.parse(v.body.days[0].date)) / 86400000;
    assert(span >= 14, 'les jours offerts s’étalent sur au moins 14 jours');
    assert(Object.keys(v.body).sort().join() === 'buffer,consentVersion,days,duration,horizonDays,name,platform,tz' && !/userId|email|token/i.test(JSON.stringify(v.body)), 'n’expose que le nom d’affichage, la durée, le fuseau et les créneaux');
    assert((await anon.get('/api/rdv/inconnuinconnuinconnu12')).status === 404 && (await anon.get('/api/rdv/x')).status === 404, 'jeton inconnu ou mal formé : introuvable');
    const pg = await fetch(s.base + `/rdv/${tokA}`);
    const html = await pg.text();
    assert(pg.status === 200 && /Réserver/.test(html) && /Je peux demander leur retrait/.test(html) && /outils qu’il y connecte [(]calendrier externe, IA[)]/.test(html) && /id="consent"/.test(html), 'la page publique existe avec le texte de consentement et la case');
    assert(pg.headers.get('referrer-policy') === 'no-referrer' && /noindex/.test(pg.headers.get('x-robots-tag') || ''), 'page publique : pas de référent, pas d’indexation');
    assert(/Aucune disponibilité pour le moment/.test(html) && /Ce créneau vient d’être pris/.test(html) && /Ce lien n’est plus actif/.test(html), 'la page gère « aucune disponibilité », « créneau déjà pris » et « lien inactif »');

    // ---- réservation : consentement, entrées, double réservation ----
    const day = v.body.days[1], time = day.times[0];
    const form = (o) => Object.assign({ date: day.date, time, prenom: 'Jean', nom: 'Tremblay', courriel: 'jean@exemple.test', note: 'Parler du projet', consentement: true }, o || {});
    const post = (tok, b) => anon.post(`/api/rdv/${tok}/reserver`, b);
    assert((await post(tokA, form({ consentement: false }))).status === 422 && (await post(tokA, form({ consentement: undefined }))).status === 422, 'sans consentement coché : refusé (422)');
    assert((await post(tokA, form({ consentement: 'true' }))).status === 422, 'le consentement doit être exactement « vrai »');
    assert((await post(tokA, form({ courriel: 'pas-un-courriel' }))).status === 400, 'courriel invalide refusé');
    assert((await post(tokA, form({ prenom: '' }))).status === 400 && (await post(tokA, form({ nom: 'x'.repeat(61) }))).status === 400, 'prénom/nom requis et bornés');
    assert((await post(tokA, form({ note: 'x'.repeat(501) }))).status === 400, 'note bornée à 500 caractères');
    assert((await post(tokA, form({ date: '2026-02-31' }))).status === 400 && (await post(tokA, form({ time: '25:00' }))).status === 400, 'date ou heure impossible refusée');
    assert((await post(tokA, form({ site: 'robot' }))).status === 400, 'champ piège rempli : refusé');
    assert((await post(tokA, form({ date: '2020-01-06' }))).status === 409, 'jour passé : refusé');
    assert((await post(tokA, form({ time: '09:10' }))).status === 409, 'heure hors grille : refusée');
    assert((await post(tokA, form({ date: lib.addDays(v.body.days[0].date, 40) }))).status === 409, 'au-delà de l’horizon : refusé');
    const ok = await post(tokA, form());
    assert(ok.status === 201 && ok.body.ok && ok.body.name, 'réservation valide : confirmée (201)');
    v = await anon.get(`/api/rdv/${tokA}`);
    assert(!(v.body.days.find((d) => d.date === day.date) || { times: [] }).times.includes(time), 'le créneau pris n’est plus offert');
    const dup = await post(tokA, form({ prenom: 'Autre' }));
    assert(dup.status === 409 && dup.body.code === 'pris', 'double réservation du même créneau impossible (409 « pris »)');
    const time2 = day.times[1];
    const race = await Promise.all([1, 2, 3, 4].map((i) => post(tokA, form({ time: time2, prenom: 'P' + i }))));
    assert(race.filter((x) => x.status === 201).length === 1 && race.filter((x) => x.status === 409).length === 3, 'quatre demandes simultanées : une seule passe');

    // ---- un rendez-vous est un événement, PAS une tâche (9 déc. 2026) ----
    const lg = legacyMaker(s, c, A);
    let ov = await overview();
    assert(!/Rendez-vous à/.test(ov), 'aucune tâche créée par une réservation (événement seulement)');
    const evDay = async (d) => ((await c.get(`/api/calendar/events?from=${d}&to=${d}&tz=300`)).body.days || {})[d] || [];
    const evJean = (await evDay(day.date)).find((x) => x.name === 'Jean Tremblay');
    assert(evJean && evJean.rdv && evJean.rdvId && evJean.title === 'Rendez-vous – Jean Tremblay' && evJean.via === '' && evJean.from === time, 'l’événement du jour porte rdv, rdvId, name, via et l’heure');
    assert(!/jean@exemple|Parler du projet/.test(JSON.stringify(await evDay(day.date))), 'ni courriel ni note dans l’événement');
    // Ancienne réservation liée à une tâche : tout continue de marcher (détails par itemId, suppression de la tâche = efface la ligne)
    const tJean = await lg.make('Jean Tremblay', 'Rendez-vous à 9 h 00 (30 min) – Jean Tremblay', s1, day.date);
    ov = await overview();
    assert(/Rendez-vous à 9 h 00 \(30 min\) – Jean Tremblay"/.test(ov) && !/jean@exemple|Parler du projet/.test(ov), 'ancienne réservation : tâche liée, sans courriel ni note');
    assert((await evDay(day.date)).some((x) => x.name === 'Jean Tremblay'), 'ancienne réservation : toujours un événement (la tâche reste, pas d’exclusion)');
    const det = await c.get('/api/rendez-vous/' + tJean.id);
    assert(det.status === 200 && det.body.email === 'jean@exemple.test' && det.body.note === 'Parler du projet', 'ancienne réservation : courriel et note par la route par tâche');
    assert((await other.c.get('/api/rendez-vous/' + tJean.id)).status === 404 && (await anon.get('/api/rendez-vous/' + tJean.id)).status === 401, 'les détails ne sont lisibles que par le propriétaire');
    assert((await c.del('/api/sub-project-items/' + tJean.id)).status < 300, 'la tâche de l’ancienne réservation est supprimée');
    assert((await c.get('/api/rendez-vous/' + tJean.id)).status === 404, 'supprimer la tâche liée efface la ligne (compatibilité)');
    v = await anon.get(`/api/rdv/${tokA}`);
    assert((v.body.days.find((d) => d.date === day.date) || { times: [] }).times.includes(time), 'et le créneau est de nouveau offert');
    assert((await post(tokA, form({ prenom: 'Nouveau' }))).status === 201, 'il peut être réservé à nouveau');

    // ---- héritage : secteur -> pôle -> activité ----
    r = await c.get(url(s1));
    assert(r.status === 200 && r.body.inherited && r.body.source === 'activite' && r.body.settings.enabled && r.body.token && r.body.token !== tokA, 'le secteur reprend les réglages de l’activité (avec son propre lien)');
    const tokS1 = r.body.token;
    v = await anon.get(`/api/rdv/${tokS1}`);
    assert(v.status === 200 && v.body.days.length >= 14, 'la page publique du secteur offre les disponibilités héritées');
    const taken = v.body.days.find((d) => d.date === day.date);
    assert(!taken || !taken.times.includes(time), 'un créneau déjà pris par un autre lien n’est plus offert (même personne)');
    assert((await post(tokS1, form())).status === 409, 'double réservation impossible d’un lien à l’autre');
    // le pôle règle : seulement le lundi, de 9 h à 10 h
    r = await c.put(url(p1), cfg({ avail: { 1: { from: '09:00', to: '10:00' } }, duration: 20, buffer: 7 }));
    const tokP = r.body.token;
    assert(r.status === 200 && !r.body.inherited && r.body.canRevert, 'le pôle a ses propres réglages');
    r = await c.get(url(s2));
    assert(r.body.inherited && r.body.source === 'pole' && r.body.settings.buffer === 7 && Object.keys(r.body.settings.avail).join() === '1', 'un secteur reprend ceux de son pôle (et non ceux de l’activité)');
    v = await anon.get(`/api/rdv/${r.body.token}`);
    const mondays = v.body.days.every((d) => d.weekday === 1 && new Date(d.date + 'T12:00:00Z').getUTCDay() === 1);
    assert(v.status === 200 && mondays && v.body.days.length >= 3 && v.body.duration === 20, 'pôle : lundis seulement, durée de 20 min');
    assert(v.body.days[0].times.join() === '09:00,09:27', 'durée 20 min + battement 7 min dans l’heure : 9 h 00 et 9 h 27 (pas de 27 min calculé par le code)');
    // le secteur règle lui-même : désactivé -> lien inactif ; retour à l'héritage -> actif
    r = await c.put(url(s1), cfg({ enabled: false }));
    assert(r.status === 200 && !r.body.inherited && r.body.canRevert, 'le secteur a ses propres réglages (désactivé)');
    assert((await anon.get(`/api/rdv/${tokS1}`)).status === 404, 'désactivé : le lien n’est plus actif (404)');
    assert((await post(tokS1, form({ time: '09:00' }))).status === 404, 'désactivé : réservation impossible');
    r = await c.del(url(s1));
    assert(r.status === 200 && r.body.inherited && r.body.source === 'pole' && (await anon.get(`/api/rdv/${tokS1}`)).status === 200, 'retour à l’héritage : le lien refonctionne');
    assert((await c.del(url('_'))).status === 400, 'l’activité n’hérite de rien');

    // ---- rattachement : l'événement porte le pôle/secteur du lien ----
    v = await anon.get(`/api/rdv/${tokP}`);
    const dP = v.body.days[0];
    const rp = await post(tokP, { date: dP.date, time: dP.times[0], prenom: 'Lise', nom: 'Roy', courriel: 'lise@exemple.test', note: '', consentement: true });
    assert(rp.status === 201, 'réservation par le lien d’un pôle');
    const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const p2 = (await c.post(base, { label: 'P2' })).body.categories.find((x) => x.label === 'P2').key;
    r = await c.put(url(p2), cfg({ duration: 20, buffer: 7, avail: { 1: { from: '09:00', to: '11:00' } } }));
    const tokP2 = r.body.token;
    assert(r.status === 200 && tokP2 && tokP2 !== tokA && tokP2 !== tokP && tokP2 !== tokS1, 'jetons distincts : un lien par pôle, par secteur et pour l’activité');
    v = await anon.get('/api/rdv/' + tokP2);
    const dP2 = v.body.days[0];
    assert(v.body.duration === 20 && dP2.times.length >= 2 && dP2.times.every((t, i) => !i || mins(t) - mins(dP2.times[i - 1]) >= 27), 'pôle : durée 20 min, battement 7 min = un départ au plus toutes les 27 min');
    assert((await post(tokP2, { date: dP2.date, time: dP2.times[0], prenom: 'Pia', nom: 'Dion', courriel: 'pia@exemple.test', note: '', consentement: true })).status === 201, 'réservation par le lien d’un pôle sans secteur');
    const rs2 = await c.get(url(s2));
    const dS2 = (await anon.get('/api/rdv/' + rs2.body.token)).body.days[0];
    assert((await post(rs2.body.token, { date: dS2.date, time: dS2.times[0], prenom: 'Sam', nom: 'Roux', courriel: 'sam@exemple.test', note: '', consentement: true })).status === 201, 'réservation par le lien d’un secteur');
    const evOf = async (d, nom) => (await evDay(d)).find((x) => x.name === nom);
    const ePia = await evOf(dP2.date, 'Pia Dion'), eSam = await evOf(dS2.date, 'Sam Roux'), eLise = await evOf(dP.date, 'Lise Roy');
    assert(ePia && ePia.pole === p2 && !ePia.sectorKey && String(ePia.act) === String(A), 'l’événement est rattaché au pôle du lien');
    assert(eSam && eSam.pole === p1 && eSam.sectorKey === s2 && eSam.sector === 'S2', 'l’événement est rattaché au secteur du lien');
    assert(eLise && eLise.pole === p1 && !eLise.sectorKey, 'lien d’un pôle qui a des secteurs : événement au niveau du pôle');
    assert(!/Rendez-vous à/.test(await overview()), 'toujours aucune tâche');

    // ---- réglage autoTasks : tâches de préparation, non liées ----
    const p3 = (await c.post(base, { label: 'P3' })).body.categories.find((x) => x.label === 'P3').key;
    const tsk = [{ title: 'Préparer le dossier', minutes: 30, when: 'veille' }, { title: 'Appeler pour suivi', minutes: 10, when: 'lendemain' }, { title: 'Imprimer', minutes: 5, when: 'jour' }];
    const base3 = { avail: { 1: { from: '09:00', to: '11:00' }, 2: { from: '09:00', to: '11:00' }, 3: { from: '09:00', to: '11:00' }, 4: { from: '09:00', to: '11:00' }, 5: { from: '09:00', to: '11:00' }, 6: { from: '09:00', to: '11:00' }, 7: { from: '09:00', to: '11:00' } } };
    r = await c.get(url(p3));
    assert(r.status === 200 && r.body.settings.autoTasks === false && Array.isArray(r.body.settings.tasks), 'autoTasks : faux par défaut');
    for (const bad of [{ autoTasks: 'oui' }, { autoTasks: true, tasks: Array(6).fill(tsk[0]) }, { autoTasks: true, tasks: [{ title: 'x', minutes: 0, when: 'jour' }] }, { autoTasks: true, tasks: [{ title: 'x', minutes: 241, when: 'jour' }] }, { autoTasks: true, tasks: [{ title: 'x', minutes: 5, when: 'avant' }] }, { autoTasks: true, tasks: [{ title: '', minutes: 5, when: 'jour' }] }, { autoTasks: true, tasks: [{ title: 'x'.repeat(101), minutes: 5, when: 'jour' }] }, { autoTasks: true, tasks: 'x' }]) {
      assert((await c.put(url(p3), cfg(Object.assign({}, base3, bad)))).status === 400, 'autoTasks : entrée invalide refusée ' + JSON.stringify(bad).slice(0, 50));
    }
    r = await c.put(url(p3), cfg(Object.assign({}, base3, { autoTasks: true, tasks: [] })));
    assert(r.status === 200 && r.body.settings.autoTasks === true && JSON.stringify(r.body.settings.tasks) === JSON.stringify([{ title: 'Préparer le rendez-vous', minutes: 15, when: 'veille' }]), 'autoTasks sans définition : tâche par défaut (15 min, veille)');
    r = await c.put(url(p3), cfg(Object.assign({}, base3, { autoTasks: true, tasks: tsk })));
    const tokP3 = r.body.token;
    assert(r.status === 200 && r.body.settings.tasks.length === 3 && (await c.get(url(p3))).body.settings.tasks[1].when === 'lendemain', 'tâches de préparation enregistrées');
    v = await anon.get('/api/rdv/' + tokP3);
    const d3 = v.body.days[3];
    assert((await post(tokP3, { date: d3.date, time: d3.times[0], prenom: 'Max', nom: 'Roch', courriel: 'max@exemple.test', note: 'confidentiel', consentement: true })).status === 201, 'réservation avec tâches de préparation');
    ov = await overview();
    const ovj = JSON.parse(ov);
    const t1 = findTask(ovj, /^Préparer le dossier – Max Roch$/), t2 = findTask(ovj, /^Appeler pour suivi – Max Roch$/), t3 = findTask(ovj, /^Imprimer – Max Roch$/);
    assert(t1 && t2 && t3 && !/max@exemple|confidentiel/.test(ov), '3 tâches créées avec « – Prénom Nom », sans courriel ni note');
    const dueOf = (id) => lg.sdb.prepare('SELECT dueDate, medianMinutes FROM sub_project_items WHERE id = ?').get(id);
    assert(dueOf(t1.id).dueDate === lib.addDays(d3.date, -1) && dueOf(t2.id).dueDate === lib.addDays(d3.date, 1) && dueOf(t3.id).dueDate === d3.date && dueOf(t1.id).medianMinutes === 30, 'jour = veille / lendemain / jour du rendez-vous, durée de la définition');
    const bk3 = lg.sdb.prepare("SELECT id, itemId FROM rdv_bookings WHERE name = 'Max Roch'").get();
    assert(bk3 && bk3.itemId == null, 'les tâches ne sont pas liées à la réservation (itemId nul)');
    await c.del('/api/sub-project-items/' + t3.id);
    assert((await c.get('/api/rdv-bookings/' + bk3.id)).status === 200, 'supprimer une tâche ne supprime pas le rendez-vous');
    assert((await evOf(d3.date, 'Max Roch')), 'le rendez-vous reste un événement');

    // ---- états : aucune disponibilité ----
    await c.put(url('_'), cfg({ avail: {} }));
    v = await anon.get(`/api/rdv/${tokA}`);
    assert(v.status === 200 && v.body.days.length === 0, 'aucune disponibilité : réponse vide (200, aucun jour) que la page affiche');
    assert((await post(tokA, form())).status === 409, 'aucune disponibilité : réservation refusée');

    // ---- lot 3 : message type, courriels au client, déplacer, annuler, bouton du profil ----
    assert((await c.put(url('_'), cfg({ message: 'x'.repeat(501) }))).status === 400, 'message type : 500 caractères au plus');
    r = await c.put(url('_'), cfg({ message: '  Merci de ta confiance.  ' }));
    assert(r.status === 200 && r.body.settings.message === 'Merci de ta confiance.' && (await c.get(url('_'))).body.settings.message === 'Merci de ta confiance.', 'message type enregistré (espaces retirés)');
    assert((await c.put(url('_'), cfg())).body.settings.message === '', 'message type vide : accepté (message par défaut au courriel)');
    await c.put(url('_'), cfg({ message: 'Merci de ta confiance.' }));
    v = await anon.get('/api/rdv/' + tokA);
    const dm = v.body.days[v.body.days.length - 1], tm = dm.times[dm.times.length - 1];
    const nBefore = mails().length;
    assert((await post(tokA, { date: dm.date, time: tm, prenom: 'Zoé', nom: 'Martin', courriel: 'zoe@exemple.test', note: 'privé', consentement: true })).status === 201, 'lot 3 : réservation');
    for (let i = 0; i < 20 && mails().length === nBefore; i++) await sleep(100);
    const m1 = mails().slice(nBefore)[0];
    assert(m1 && m1.to === 'zoe@exemple.test' && /Rendez-vous confirmé/.test(m1.subject) && /Merci de ta confiance\./.test(m1.text) && /à \d+ h \d\d \(30 min\)/.test(m1.text) && !/privé/.test(m1.text), 'courriel de confirmation au client avec le message type, sans la note');
    const taskZ = await lg.make('Zoé Martin', 'Rendez-vous à ' + Number(tm.slice(0, 2)) + ' h ' + tm.slice(3) + ' (30 min) – Zoé Martin', s1, dm.date); // ancienne réservation liée (compatibilité)
    assert(taskZ && findTask(JSON.parse(await overview()), /Rendez-vous à .* – Zoé Martin/), 'ancienne réservation : tâche visible dans le volet Tâches');
    assert((await other.c.get('/api/rendez-vous/' + taskZ.id)).status === 404 && (await other.c.post('/api/rendez-vous/' + taskZ.id + '/annuler')).status === 404 && (await other.c.post('/api/rendez-vous/' + taskZ.id + '/deplacer', { date: dm.date, time: '10:00' })).status === 404, 'déplacer, annuler et détails : réservés au propriétaire');
    assert((await anon.post('/api/rendez-vous/' + taskZ.id + '/annuler')).status === 401, 'annuler : refusé sans session');
    r = await c.get('/api/rendez-vous/' + taskZ.id);
    assert(r.body.mail === 'ok' && r.body.email === 'zoe@exemple.test', 'détails : état du courriel de confirmation (ok)');
    assert((await c.post('/api/rendez-vous/' + taskZ.id + '/deplacer', { date: '2020-01-01', time: '10:00' })).status === 400, 'déplacer vers le passé : refusé');
    assert((await c.post('/api/rendez-vous/' + taskZ.id + '/deplacer', { date: dm.date, time: '10:03' })).status === 400, 'déplacer : heure par pas de 5 min');
    assert((await c.post('/api/rendez-vous/' + taskZ.id + '/deplacer', { date: 'abc', time: '10:00' })).status === 400, 'déplacer : date invalide refusée');
    const n2 = mails().length;
    r = await c.post('/api/rendez-vous/' + taskZ.id + '/deplacer', { date: v.body.days[0].date, time: '10:15' });
    assert(r.status === 200 && r.body.mail === 'ok', 'déplacer : accepté, client prévenu');
    const m2 = mails().slice(n2)[0];
    assert(m2 && m2.to === 'zoe@exemple.test' && /déplacé/.test(m2.subject) && /Nouveau moment/.test(m2.text) && /Ancien moment/.test(m2.text) && /Merci de ta confiance\./.test(m2.text), 'courriel de déplacement : ancien et nouveau moments, message type');
    assert(/Rendez-vous à 10 h 15 \(30 min\) – Zoé Martin/.test(JSON.stringify(findTask(JSON.parse(await overview()), /Zoé Martin/))), 'la tâche suit le déplacement (heure du titre)');
    // un autre rendez-vous (sans tâche) : opérations par identifiant de réservation
    const dz = v.body.days[0];
    const other1 = dz.times.find((t) => t !== '10:15' && t !== '10:30' && t !== '10:00');
    assert(!!other1, 'créneau libre pour le second rendez-vous');
    const n4 = mails().length;
    assert((await post(tokA, { date: dz.date, time: other1, prenom: 'Luc', nom: 'Gagné', courriel: 'luc@exemple.test', note: 'à rappeler', consentement: true })).status === 201, 'second rendez-vous réservé');
    for (let i = 0; i < 20 && mails().length === n4; i++) await sleep(100);
    const idL = lg.bookingId('Luc Gagné'), B = '/api/rdv-bookings/' + idL;
    assert((await c.post(B + '/deplacer', { date: dz.date, time: '10:15' })).status === 409, 'déplacer par identifiant sur un autre rendez-vous : refusé (chevauchement)');
    // fiche
    const fv = await c.get(B);
    assert(fv.status === 200 && fv.body.id === idL && fv.body.date === dz.date && fv.body.time === other1 && /^\d\d:\d\d$/.test(fv.body.endTime) && fv.body.duration === 30 && fv.body.name === 'Luc Gagné' && fv.body.email === 'luc@exemple.test' && fv.body.note === 'à rappeler'
      && fv.body.via === '' && fv.body.calendarName === 'TimeTracker (rendez-vous)' && fv.body.activityName === 'Activité rdv' && fv.body.client === null && new RegExp('^https://[^/]+/rdv/' + tokA + '$').test(fv.body.linkUrl)
      && fv.body.aff && String(fv.body.aff.act) === String(A) && fv.body.aff.pole === null, 'fiche : date, heure, fin, durée, nom, courriel, lien, activité, calendrier, note, rattachement du lien, client nul : ' + JSON.stringify(fv.body));
    assert((await other.c.get(B)).status === 404 && (await anon.get(B)).status === 401, 'fiche : propriétaire seulement');
    assert((await other.c.post(B + '/annuler')).status === 404 && (await other.c.post(B + '/deplacer', { date: dz.date, time: '10:45' })).status === 404 && (await anon.post(B + '/annuler')).status === 401, 'déplacer / annuler par identifiant : propriétaire seulement');
    // modifier : note, rattachement
    let pr = await c.patch(B, { note: 'x'.repeat(501) });
    assert(pr.status === 400, 'modifier : note de 501 caractères refusée');
    pr = await c.patch(B, { note: 'Nouvelle note' });
    assert(pr.status === 200 && (await c.get(B)).body.note === 'Nouvelle note', 'modifier : note mise à jour');
    pr = await c.patch(B, { act: A, pole: p2 });
    let fa = (await c.get(B)).body;
    assert(pr.status === 200 && fa.aff && fa.aff.pole === p2 && fa.aff.sectorKey === null && fa.affModified === true, 'modifier : rattachement au pôle P2');
    assert((await evOf(dz.date, 'Luc Gagné')).pole === p2, 'l’événement suit le rattachement modifié');
    pr = await c.patch(B, { act: A, pole: p1, sectorKey: s1, sectorLabel: 'S1' });
    assert(pr.status === 200 && (await evOf(dz.date, 'Luc Gagné')).sectorKey === s1, 'modifier : rattachement à un secteur');
    assert((await c.patch(B, { act: other.activityId, pole: p1 })).status === 400, 'modifier : activité dont le propriétaire n’est pas membre refusée');
    assert((await other.c.patch(B, { note: 'pirate' })).status === 404, 'modifier : autre compte refusé');
    pr = await c.patch(B, { none: true });
    const evNone = await evOf(dz.date, 'Luc Gagné');
    assert(pr.status === 200 && (await c.get(B)).body.aff === null && evNone && evNone.act === null && evNone.pole === null, 'modifier : « aucun » explicite = aucun rattachement');
    // modifier : date et heure (courriel au client, ancien et nouveau)
    assert((await c.patch(B, { date: '2020-01-01', time: '10:00' })).status === 400, 'modifier : le passé est refusé');
    assert((await c.patch(B, { date: dz.date, time: '10:15' })).status === 409, 'modifier : chevauchement refusé');
    const n5 = mails().length;
    pr = await c.patch(B, { date: dz.date, time: '10:45' });
    const m5 = mails().slice(n5)[0];
    assert(pr.status === 200 && pr.body.mail === 'ok' && m5 && m5.to === 'luc@exemple.test' && /déplacé/.test(m5.subject) && /Nouveau moment/.test(m5.text) && /Ancien moment/.test(m5.text) && !/rappeler|Nouvelle note/.test(m5.text), 'modifier : date/heure déplacent et préviennent le client (ancien et nouveau moment, sans la note)');
    assert((await c.get(B)).body.time === '10:45' && (await evOf(dz.date, 'Luc Gagné')).from === '10:45', 'modifier : la fiche et l’événement montrent le nouveau moment');
    const n6 = mails().length;
    assert((await c.patch(B, { date: dz.date, time: '10:45', note: 'idem' })).status === 200 && mails().length === n6, 'modifier : même moment = aucun courriel');
    pr = await c.post(B + '/deplacer', { date: dz.date, time: '11:30' });
    assert(pr.status === 200 && pr.body.mail === 'ok', 'déplacer par identifiant : accepté, client prévenu');
    // résumé
    let sm = await c.get('/api/rendez-vous/summary');
    assert(sm.status === 200 && sm.body.enabled === true && sm.body.links >= 1 && sm.body.bookings >= 1 && sm.body.visits >= 1 && Number.isInteger(sm.body.rate) && sm.body.rate >= 0 && sm.body.rate <= 100, 'résumé : liens actifs, rendez-vous, visites, taux entier : ' + JSON.stringify(sm.body));
    const so = await other.c.get('/api/rendez-vous/summary');
    assert(so.status === 200 && so.body.enabled === false && so.body.links === 0 && so.body.bookings === 0 && so.body.visits === 0 && so.body.rate === 0, 'résumé : rien d’un autre compte ne fuit');
    assert((await anon.get('/api/rendez-vous/summary')).status === 401, 'résumé : session requise');
    // annulation par identifiant
    const n7 = mails().length;
    pr = await c.post(B + '/annuler');
    const m7 = mails().slice(n7)[0];
    assert(pr.status === 200 && pr.body.mail === 'ok' && m7 && /annulé/.test(m7.subject) && m7.to === 'luc@exemple.test' && (await c.get(B)).status === 404 && !(await evOf(dz.date, 'Luc Gagné')), 'annuler par identifiant : client prévenu, ligne et événement supprimés');
    // annuler : le client est prévenu, la tâche disparaît, le créneau se libère
    const n3 = mails().length;
    r = await c.post('/api/rendez-vous/' + taskZ.id + '/annuler');
    const m3 = mails().slice(n3)[0];
    assert(r.status === 200 && r.body.mail === 'ok' && m3 && /annulé/.test(m3.subject) && m3.to === 'zoe@exemple.test', 'annuler : client prévenu par courriel');
    assert(!findTask(JSON.parse(await overview()), /Zoé Martin/) && (await c.get('/api/rendez-vous/' + taskZ.id)).status === 404, 'annuler : tâche et coordonnées supprimées');
    // profil Communauté : le jeton du lien actif apparaît pour un visiteur, jamais pour soi
    await u.c.put('/api/profile/' + u.id + '/modules', { modules: { community: true } }); await other.c.put('/api/profile/' + other.id + '/modules', { modules: { community: true } }); // le profil exige le module Communauté
    const pv = await other.c.get('/api/profile/' + u.id + '/public');
    assert(pv.status === 200 && pv.body.rdvToken === tokA, 'profil d’un expert : jeton du lien de réservation (bouton Réserver)');
    assert((await c.get('/api/profile/' + u.id + '/public')).body.rdvToken === null, 'pas de bouton Réserver sur son propre profil');
    assert((await c.get('/api/profile/' + other.id + '/public')).body.rdvToken === null, 'pas de lien actif : pas de bouton');
    await c.put(url('_'), cfg({ enabled: false }));
    const pv2 = (await other.c.get('/api/profile/' + u.id + '/public')).body.rdvToken;
    assert(pv2 !== tokA, 'lien de l’activité désactivé : son jeton n’est plus montré (le bouton reprend un autre lien actif du pôle ou du secteur, sinon disparaît)');

    // ---- fuseau de la personne qui règle ----
    const uv = await newUser(s.base, 'rdv3', 'America/Vancouver');
    const rv = await uv.c.put(`/api/activities/${uv.activityId}/rendez-vous/_`, cfg());
    v = await anon.get(`/api/rdv/${rv.body.token}`);
    assert(v.body.tz === 'America/Vancouver', 'le fuseau de la personne qui règle est mémorisé');
  } finally { s.stop(); }

  // ---- limites de débit (serveur dédié, limites activées) ----
  process.env.NOESIS_RDV_LIMIT = '1';
  delete process.env.NOESIS_MAIL_DIR; // ni dossier d'essai ni RESEND_API_KEY : l'envoi échoue, le repli doit être visible
  const s2 = await startServer();
  try {
    const u = await newUser(s2.base, 'rdvl');
    const t = (await u.c.put(`/api/activities/${u.activityId}/rendez-vous/_`, cfg())).body.token;
    const a2 = pub(s2.base);
    // repli visible : l'envoi échoue -> la réservation reste valable, la tâche montre « courriel non envoyé » et l'adresse pour écrire soi-même
    await u.c.post('/api/activities/' + u.activityId + '/goals/categories', { label: 'P1' }); // un pôle pour recevoir la tâche
    const vv = (await a2.get('/api/rdv/' + t)).body, dd = vv.days[1];
    assert((await a2.post('/api/rdv/' + t + '/reserver', { date: dd.date, time: dd.times[0], prenom: 'Ève', nom: 'Roy', courriel: 'eve@exemple.test', note: '', consentement: true })).status === 201, 'repli : réservation acceptée même si le courriel ne peut pas partir');
    const lg2 = legacyMaker(s2, u.c, u.activityId), p1k = (await u.c.get('/api/activities/' + u.activityId + '/goals/categories')).body.categories[0].key;
    const tk = await lg2.make('Ève Roy', 'Rendez-vous à ' + Number(dd.times[0].slice(0, 2)) + ' h ' + dd.times[0].slice(3) + ' (30 min) – Ève Roy', p1k, dd.date); // ancienne réservation liée
    assert(!!findTask((await u.c.get('/api/goals/today?today=' + dd.date + '&day=' + dd.date)).body, /Ève Roy/), 'le rendez-vous apparaît comme tâche dans l’onglet Tâches (même route), le jour du rendez-vous');
    for (let i = 0; i < 20 && (await u.c.get('/api/rendez-vous/' + tk.id)).body.mail !== 'failed'; i++) await sleep(100);
    const dt = await u.c.get('/api/rendez-vous/' + tk.id);
    assert(dt.body.mail === 'failed' && dt.body.email === 'eve@exemple.test', 'repli : état « failed » et adresse du client lus par la tâche');
    const cn = await u.c.post('/api/rendez-vous/' + tk.id + '/annuler');
    assert(cn.status === 200 && cn.body.mail === 'failed' && cn.body.email === 'eve@exemple.test', 'repli : annuler renvoie l’adresse quand le courriel ne part pas');
    let last = 0;
    for (let i = 0; i < 8; i++) last = (await a2.post(`/api/rdv/${t}/reserver`, { consentement: false })).status;
    assert(last === 429, 'trop de réservations depuis une même adresse : limité (429)');
  } finally { s2.stop(); delete process.env.NOESIS_RDV_LIMIT; }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
