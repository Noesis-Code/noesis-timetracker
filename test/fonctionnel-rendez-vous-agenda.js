// Test fonctionnel : les rendez-vous pris par des clients apparaissent comme événements du calendrier (9 déc. 2026), rattachés au pôle/secteur du lien.
// Usage : node test/fonctionnel-rendez-vous-agenda.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-rdv-ag-');
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-rdv-ag-mail-');
const { startServer, client, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
(async () => {
  const s = await startServer();
  try {
    const anon = client(s.base, 'America/Toronto');
    const { c, activityId: A } = await newUser(s.base, 'rdvag');
    const base = `/api/activities/${A}/goals/categories`;
    const p1 = (await c.post(base, { label: 'P1' })).body.categories.find((p) => p.label === 'P1').key;
    const sk = (await c.post(`${base}/${p1}/secteurs`, { label: 'S1' })).body.secteurs.find((x) => x.label === 'S1').key;
    const days = {}; ['1', '2', '3', '4', '5', '6', '7'].forEach((d) => { days[d] = { from: '09:00', to: '11:00' }; });
    const put = await c.put(`/api/activities/${A}/rendez-vous/${sk}`, { enabled: true, duration: 30, buffer: 0, avail: days });
    assert(put.status === 200, 'réglages enregistrés ' + put.status);
    const tok = put.body.token;
    assert(tok, 'lien obtenu');
    const day = (await anon.get('/api/rdv/' + tok)).body.days.find((d) => d.times.length);
    const bk = await anon.post('/api/rdv/' + tok + '/reserver', { date: day.date, time: day.times[0], prenom: 'Pat', nom: 'Test', courriel: 'pat@exemple.test', note: 'secret', consentement: true, site: '' });
    assert(bk.status === 201, 'réservation acceptée ' + bk.status);
    const ev = await c.get(`/api/calendar/events?from=${day.date}&to=${day.date}&tz=300`);
    const list = ev.body && ev.body.days && ev.body.days[day.date];
    const e = list && list.find((x) => x.rdv);
    assert(e && e.title === 'Rendez-vous – Pat Test', 'le rendez-vous est un événement du jour : ' + JSON.stringify(list));
    assert(e && String(e.act) === String(A) && e.pole === p1 && e.sectorKey === sk && e.sector === 'S1', 'rattaché au pôle et au secteur du lien : ' + JSON.stringify(e));
    assert(e && e.from === day.times[0], 'heure du client : ' + (e && e.from) + ' attendu ' + day.times[0]);
    assert(JSON.stringify(list).indexOf('pat@exemple') === -1 && JSON.stringify(list).indexOf('secret') === -1, 'ni courriel ni note dans l’événement');
    assert(e && e.rdvId > 0 && e.name === 'Pat Test' && e.via === '', 'événement : rdvId, nom du client et plateforme (vide)');
    assert(!/Rendez-vous à/.test(JSON.stringify((await c.get(`/api/activities/${A}/goals/tasks/overview`)).body)), 'la réservation ne crée aucune tâche');
    // événements personnels : id et note, lecture et modification par identifiant
    const other = await newUser(s.base, 'rdvag2');
    const cr = await c.post('/api/calendar/user-events', { title: 'Dentiste', day: day.date, from: '14:00', to: '15:00', note: 'Apporter la carte', activityId: A, poleKey: p1 });
    assert(cr.status === 201 && cr.body.id > 0, 'événement personnel créé');
    const ev2 = (await c.get(`/api/calendar/events?from=${day.date}&to=${day.date}&tz=300`)).body.days[day.date].find((x) => x.own);
    assert(ev2 && ev2.id === cr.body.id && ev2.note === 'Apporter la carte', 'événement personnel : id et note dans la liste');
    const g1 = await c.get('/api/calendar/user-events/' + cr.body.id);
    assert(g1.status === 200 && g1.body.title === 'Dentiste' && g1.body.from === '14:00' && g1.body.to === '15:00' && g1.body.note === 'Apporter la carte' && String(g1.body.activityId) === String(A) && g1.body.poleKey === p1 && g1.body.allDay === false, 'GET événement : tous les champs');
    const pa = await c.patch('/api/calendar/user-events/' + cr.body.id, { title: 'Dentiste 2', day: day.date, from: '15:00', to: '16:30', allDay: false, note: 'Autre note', activityId: A, poleKey: p1, sectorKey: sk, sectorLabel: 'S1' });
    assert(pa.status === 200 && pa.body.title === 'Dentiste 2' && pa.body.from === '15:00' && pa.body.sectorKey === sk && pa.body.note === 'Autre note', 'PATCH événement : modifié');
    assert((await c.patch('/api/calendar/user-events/' + cr.body.id, { title: 'x', day: day.date, from: '16:00', to: '15:00' })).status === 400, 'PATCH : heures invalides refusées');
    assert((await c.patch('/api/calendar/user-events/' + cr.body.id, { title: 'x', day: day.date, from: '10:00', to: '11:00', note: 'n'.repeat(501) })).status === 400, 'PATCH : note de 501 caractères refusée');
    assert((await c.patch('/api/calendar/user-events/' + cr.body.id, { title: 'x', day: day.date, from: '10:00', to: '11:00', activityId: other.activityId })).status === 400, 'PATCH : activité dont on n’est pas membre refusée');
    assert((await other.c.get('/api/calendar/user-events/' + cr.body.id)).status === 404 && (await other.c.patch('/api/calendar/user-events/' + cr.body.id, { title: 'pirate', day: day.date, from: '10:00', to: '11:00' })).status === 404, 'événement d’un autre compte : 404');
    assert([400, 401].includes((await anon.get('/api/calendar/user-events/' + cr.body.id)).status), 'sans session : refusé');
    // aucun courriel ni note de rendez-vous chez un autre compte
    const evOther = await other.c.get(`/api/calendar/events?from=${day.date}&to=${day.date}&tz=300`);
    assert(!evOther.body.days || !JSON.stringify(evOther.body.days).match(/Pat|pat@|secret|Dentiste/), 'un autre compte ne voit ni le rendez-vous ni l’événement');
    assert(JSON.stringify((await c.get(`/api/calendar/events?from=${day.date}&to=${day.date}&tz=300`)).body).indexOf('pat@exemple') === -1, 'aucune fuite de courriel dans les événements');
    // GET /api/rendez-vous/places : seulement les endroits activés de CETTE personne (9 déc. 2026, visibilité du bouton)
    assert((await anon.get('/api/rendez-vous/places')).status === 401, 'places : sans session refusé');
    const pl = await c.get('/api/rendez-vous/places');
    assert(pl.status === 200 && pl.body.places.length === 1, 'places : un endroit activé : ' + JSON.stringify(pl.body));
    const p0 = pl.body.places[0];
    assert(String(p0.act) === String(A) && p0.pole === p1 && p0.sectorKey === sk && p0.sectorLabel === 'S1' && p0.poleLabel === 'P1' && p0.links === 1 && p0.bookings === 1, 'places : activité, pôle, secteur, liens, rendez-vous : ' + JSON.stringify(p0));
    const pe = await c.put(`/api/activities/${A}/rendez-vous/${p1}`, { enabled: false, duration: 30, buffer: 0, avail: days });
    assert(pe.status === 200 && (await c.get('/api/rendez-vous/places')).body.places.length === 1, 'places : une ligne désactivée n’est pas listée, l’héritage n’ajoute rien');
    const pe2 = await c.put(`/api/activities/${A}/rendez-vous/_`, { enabled: true, duration: 30, buffer: 0, avail: days });
    assert(pe2.status === 200 && (await c.get('/api/rendez-vous/places')).body.places.length === 2, 'places : l’activité activée est listée à part (sans pôle)');
    assert((await c.get('/api/rendez-vous/places')).body.places.some((x) => x.pole === null && x.sectorKey === null), 'places : activité = pole null');
    assert((await other.c.get('/api/rendez-vous/places')).body.places.length === 0, 'places : aucun endroit d’un autre compte');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
