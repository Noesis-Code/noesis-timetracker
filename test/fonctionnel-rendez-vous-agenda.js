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
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
