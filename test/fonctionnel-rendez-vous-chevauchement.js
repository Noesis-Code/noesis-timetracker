// Test fonctionnel : une personne n'a jamais deux rendez-vous en même temps, tous endroits confondus (11 déc. 2026, décisions de Gaspard).
// La vue des réglages renvoie `elsewhere` (heures offertes AILLEURS par la même personne) et `taken` par personne. Aucune dépendance à l'heure de la journée
// (jours futurs seulement). Usage : node test/fonctionnel-rendez-vous-chevauchement.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-rdv-ch-');
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-rdv-ch-mail-');
const { startServer, client, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
const book = (anon, tok, date, time, n) => anon.post('/api/rdv/' + tok + '/reserver', { date, time, prenom: 'Pat', nom: n || 'Test', courriel: 'pat@exemple.test', note: '', consentement: true, site: '' });
(async () => {
  const s = await startServer();
  try {
    const anon = client(s.base, 'America/Toronto');
    const { c, activityId: A } = await newUser(s.base, 'rdvch');
    const other = await newUser(s.base, 'rdvch2');
    const base = `/api/activities/${A}/goals/categories`;
    const P = (await c.post(base, { label: 'PoleChev' })).body.categories.find((p) => p.label === 'PoleChev').key;
    const S = (await c.post(`${base}/${P}/secteurs`, { label: 'SecChev' })).body.secteurs.find((x) => x.label === 'SecChev').key;
    const url = (k) => `/api/activities/${A}/rendez-vous/${k}`;
    const all = (from, to) => { const o = {}; ['1', '2', '3', '4', '5', '6', '7'].forEach((d) => { o[d] = { from, to }; }); return o; };
    // Activité : 9 h à 11 h, 30 min, sans battement. Pôle : 10 h à 12 h, 30 min, battement 15 min (10:00, 10:45, 11:30).
    const rA = await c.put(url('_'), { enabled: true, duration: 30, buffer: 0, avail: all('09:00', '11:00') });
    const rP = await c.put(url(P), { enabled: true, duration: 30, buffer: 15, avail: all('10:00', '12:00') });
    assert(rA.status === 200 && rP.status === 200, 'deux endroits activés');
    // ailleurs : un compte étranger offre aussi des heures
    await other.c.put(`/api/activities/${other.activityId}/rendez-vous/_`, { enabled: true, duration: 30, buffer: 0, avail: all('09:00', '11:00') });

    // ---- elsewhere ----
    const vA = (await c.get(url('_'))).body, vP = (await c.get(url(P))).body, vS = (await c.get(url(S))).body;
    const dates = (await anon.get('/api/rdv/' + rA.body.token)).body.days.map((d) => d.date);
    const D = dates[3];
    assert(D && vA.elsewhere && Array.isArray(vA.elsewhere[D]), 'activité : elsewhere a le jour ' + D);
    const eA = vA.elsewhere[D];
    assert(eA.map((x) => x.time).join() === '10:00,10:45,11:30', 'activité : heures offertes par le pôle (durée + battement) : ' + JSON.stringify(eA));
    assert(eA.every((x) => x.duration === 30 && x.buffer === 15 && /› PoleChev$/.test(x.where) && x.where.split(' › ').length === 2), 'libellé « Activité › Pôle », durée et battement du pôle');
    assert(vP.elsewhere[D].map((x) => x.time).join() === '09:00,09:30,10:00,10:30' && vP.elsewhere[D].every((x) => x.where.split(' › ').length === 1), 'pôle : voit l’activité (libellé sans « › »), jamais lui-même');
    assert(vS.elsewhere[D].every((x) => x.where.split(' › ').length === 1) && vS.elsewhere[D].length === 4, 'secteur sans ligne propre : exclut le pôle dont il hérite, voit l’activité');
    const sem = vA.elsewhere['sem-1'];
    assert(sem && sem.map((x) => x.time).join() === '10:00,10:45,11:30', 'semaine type : sem-1 donne la plage du pôle');
    assert(Object.keys(vA.elsewhere).every((k) => /^(\d{4}-\d{2}-\d{2}|sem-[1-7])$/.test(k)), 'clés AAAA-MM-JJ ou sem-N');
    const ex = JSON.stringify(vA.elsewhere) + JSON.stringify(vP.elsewhere);
    assert(ex.indexOf(other.activityId + '#') === -1 && (await other.c.get(`/api/activities/${other.activityId}/rendez-vous/_`)).body.elsewhere[D] === undefined, 'aucune fuite entre comptes : l’autre compte n’a rien ailleurs');
    assert(vA.elsewhere[D].length === 3 && vP.elsewhere[D].length === 4, 'les heures de l’autre compte ne sont dans aucune vue');
    // jour précis ajusté (créneau retiré / ajouté) pris en compte
    await c.put(url(P), { enabled: true, duration: 30, buffer: 15, avail: all('10:00', '12:00'), slots: { [D]: { '10:00': false, '15:00': true } } });
    const eA2 = (await c.get(url('_'))).body.elsewhere[D].map((x) => x.time).join();
    assert(eA2 === '10:45,11:30,15:00', 'jour précis du pôle : 10:00 retiré, 15:00 ajouté : ' + eA2);
    await c.put(url(P), { enabled: true, duration: 30, buffer: 15, avail: all('10:00', '12:00') });
    // un endroit désactivé n'est plus « ailleurs »
    await c.put(url(S), { enabled: false, duration: 30, buffer: 0, avail: all('09:00', '10:00') });
    assert((await c.get(url('_'))).body.elsewhere[D].length === 3, 'un endroit désactivé n’apparaît pas');
    // rétrocompatible : un enregistrement ne dépend pas d'elsewhere
    assert((await c.put(url('_'), { enabled: true, duration: 30, buffer: 0, avail: all('09:00', '11:00'), elsewhere: { x: 1 } })).status === 200, 'enregistrer n’exige ni ne garde elsewhere');

    // ---- une réservation sur un endroit retire l'heure de l'autre lien, et grise l'heure dans les réglages ----
    const tokA = rA.body.token, tokP = rP.body.token;
    const b1 = await book(anon, tokP, D, '10:00');
    assert(b1.status === 201, 'réservation sur le pôle ' + b1.status);
    const pubA = (await anon.get('/api/rdv/' + tokA)).body.days.find((d) => d.date === D).times;
    assert(!pubA.includes('10:00') && pubA.includes('09:00') && pubA.includes('09:30') && pubA.includes('10:30'), 'lien de l’activité : 10:00 retiré, 09:00 09:30 10:30 gardés : ' + pubA);
    const dup = await book(anon, tokA, D, '10:00', 'Autre');
    assert(dup.status === 409 && dup.body.code === 'pris', 'même heure sur l’autre endroit : refusée (409)');
    const vA2 = (await c.get(url('_'))).body;
    assert((vA2.taken[D] || []).includes('10:00'), 'taken : un rendez-vous d’un AUTRE endroit de la personne grise l’heure : ' + JSON.stringify(vA2.taken));
    assert((vA2.takenSpans[D] || []).some((x) => x.time === '10:00' && x.duration === 30), 'takenSpans : heure et durée du rendez-vous');
    assert(!(await other.c.get(`/api/activities/${other.activityId}/rendez-vous/_`)).body.taken[D], 'taken : rien chez un autre compte');
    // sur le pôle : 10:00 retiré, la grille suivante (10:45, 11:30) reste offerte
    const pubP = (await anon.get('/api/rdv/' + tokP)).body.days.find((d) => d.date === D).times;
    assert(!pubP.includes('10:00') && pubP.includes('10:45') && pubP.includes('11:30'), 'lien du pôle : 10:00 retiré, 10:45 et 11:30 gardés : ' + pubP);
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
