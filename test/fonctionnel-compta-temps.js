// Test fonctionnel HTTP : Comptabilité T12, facture à partir du temps. Heures du chrono proposées sur une période (seulement celles de l'utilisateur et de l'activité), brouillon par jour ou en total
// (quantités arrondies au centième d'heure, prix = taux, taxes exactes), heures déjà facturées jamais reproposées (409), sous-ensemble coché, libération à la suppression du brouillon et à l'annulation
// de la facture (pas par une note de crédit), concurrence, validation, 403 hors Comptabilité et pour un invité en lecture seule, export du profil, suppression de compte, sorties inchangées.
// Usage : node test/fonctionnel-compta-temps.js
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
const PIN = 'Xk9#Longue-2026!', TZ = 'America/Toronto';

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'tp1', TZ), o = await newUser(s.base, 'tp2', TZ), ti = await newUser(s.base, 'ti', TZ), vw = await newUser(s.base, 'vw', TZ);
    const c = u.c, A = u.activityId, B = (await c.post('/api/activities', { name: 'Autre activité' })).body.id;
    const bd = (b) => Object.assign({ activityId: A }, b);
    const lst = (from, to, cl) => (cl || c).get('/api/compta/temps-facturable?activityId=' + A + '&from=' + from + '&to=' + to);
    const post = (b, cl) => (cl || c).post('/api/compta/factures/depuis-temps', bd(b));
    // Une entrée de temps manuelle (heure locale 11 h + décalage) : durée en secondes
    const entry = async (cl, act, day, startHour, secs, note) => {
      const st = new Date(day + 'T' + String(startHour + 4).padStart(2, '0') + ':00:00Z'), en = new Date(st.getTime() + secs * 1000);
      const r = await cl.post('/api/history', { activityId: act, startTime: st.toISOString(), endTime: en.toISOString(), note: note || '' });
      assert(r.status === 201, 'entrée de temps créée : ' + r.status + ' ' + JSON.stringify(r.body));
      return r.body.id;
    };
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + o.activityId, { userId: o.id, comptaOn: true });
    const cl = (await c.post('/api/compta/clients', bd({ name: 'Client Temps' }))).body;

    // Sans Comptabilité : 403
    assert((await lst('2026-11-01', '2026-11-30', ti.c)).status === 403, 'sans Comptabilité : 403');
    // Données : Nov 2 (1 h + 1 h 30), Nov 3 (1234 s), Nov 4 (1000 s), Nov 5 (30 s : trop court, ignorée), Dec 1 (hors période)
    const e1 = await entry(c, A, '2026-11-02', 8, 3600, 'Première'), e2 = await entry(c, A, '2026-11-02', 10, 5400), e3 = await entry(c, A, '2026-11-03', 8, 1234), e4 = await entry(c, A, '2026-11-04', 8, 1000);
    const eShort = await entry(c, A, '2026-11-05', 8, 30), eDec = await entry(c, A, '2026-12-01', 8, 3600), eB = await entry(c, B, '2026-11-02', 13, 3600);
    // Un autre membre de la même activité (T12 : ses heures ne sont jamais proposées au propriétaire des livres)
    await c.post('/api/activities/' + A + '/invite', { pseudo: 'Testti' });
    const inv0 = (await ti.c.get('/api/invites')).body; if (inv0.length) await ti.c.post('/api/invites/' + inv0[0].id + '/accept', {});
    const eMember = await entry(ti.c, A, '2026-11-02', 15, 3600);
    const eOther = await entry(o.c, o.activityId, '2026-11-02', 8, 3600);

    // Liste facturable
    const l1 = await lst('2026-11-01', '2026-11-30');
    assert(l1.status === 200 && l1.body.items.length === 4 && l1.body.totalSeconds === 3600 + 5400 + 1234 + 1000, 'liste : 4 entrées du propriétaire sur l’activité, total en secondes : ' + JSON.stringify(l1.body.totalSeconds));
    assert(l1.body.items[0].id === e1 && l1.body.items[0].date === '2026-11-02' && l1.body.items[0].seconds === 3600 && l1.body.items[0].note === 'Première', 'entrée : id, date, durée, note');
    const ids = l1.body.items.map((i) => i.id);
    assert(![eShort, eDec, eB, eMember, eOther].some((x) => ids.includes(x)), 'ni trop courte, ni hors période, ni autre activité, ni autre membre, ni autre compte');
    for (const [f, t] of [['2026-11-01', '2025-01-01'], ['2026-1-01', '2026-11-30'], ['x', 'y'], ['2026-02-30', '2026-03-01'], ['2025-01-01', '2026-11-30']]) assert((await lst(f, t)).status === 400, 'période invalide refusée : ' + f + ' ' + t);
    assert((await c.get('/api/compta/temps-facturable?activityId=' + A)).status === 400, 'période absente : 400');
    assert((await lst('2026-11-01', '2026-11-30', o.c)).status === 403, 'activité d’un autre compte : 403');
    const before = (await c.get('/api/compta/factures?activityId=' + A)).body;
    assert(Array.isArray(before) && before.length === 0, 'aucune facture avant usage');

    // Validation du POST
    const good = { clientId: cl.id, from: '2026-11-01', to: '2026-11-30', rate: 10000, timeEntryIds: [e1, e2, e3, e4], taxMode: 'tpstvq', groupBy: 'jour', date: '2026-11-30', dueDate: '2026-12-30' };
    const bads = [['rate 0', { rate: 0 }], ['rate négatif', { rate: -5 }], ['rate décimal', { rate: 99.5 }], ['rate texte', { rate: '100' }], ['rate énorme', { rate: 1e15 }], ['client inconnu', { clientId: 999999 }, 404],
      ['clientId texte', { clientId: 'x' }], ['taxMode', { taxMode: 'zzz' }], ['groupBy', { groupBy: 'mois' }], ['aucune entrée', { timeEntryIds: [] }], ['entrées absentes', { timeEntryIds: undefined }],
      ['entrée texte', { timeEntryIds: ['a'] }], ['doublons', { timeEntryIds: [e1, e1] }], ['plage trop longue', { from: '2025-01-01' }], ['fin avant début', { from: '2026-12-01', to: '2026-11-01' }],
      ['échéance avant date', { dueDate: '2026-11-01' }], ['date invalide', { date: '2026-13-01' }], ['hors plage', { timeEntryIds: [eDec] }],
      ['entrée d’un autre membre', { timeEntryIds: [e1, eMember] }, 404], ['entrée d’une autre activité', { timeEntryIds: [eB] }, 404], ['entrée d’un autre compte', { timeEntryIds: [eOther] }, 404],
      ['entrée inexistante', { timeEntryIds: [99999999] }, 404], ['entrée trop courte', { timeEntryIds: [eShort] }, 404]];
    for (const [name, patch, code] of bads) {
      const r = await post(Object.assign({}, good, patch));
      assert(r.status === (code || 400), 'refus (' + name + ') : ' + r.status + ' ' + JSON.stringify(r.body));
    }
    assert((await c.get('/api/compta/factures?activityId=' + A)).body.length === 0 && (await lst('2026-11-01', '2026-11-30')).body.items.length === 4, 'aucun refus n’a laissé de brouillon ni de lien');

    // Brouillon par jour
    const d1 = await post(good);
    assert(d1.status === 200 && d1.body.stored === 'brouillon' && d1.body.number === null && d1.body.entryId === null && d1.body.notes === '', 'brouillon créé : ni numéro, ni écriture, notes vides');
    assert(d1.body.lines.length === 3 && d1.body.lines.every((l) => l.unit === 10000), '3 lignes (un jour chacune), prix unitaire = taux');
    assert(d1.body.lines[0].qty === 2.5 && d1.body.lines[1].qty === 0.34 && d1.body.lines[2].qty === 0.28, 'quantités arrondies au centième d’heure : ' + d1.body.lines.map((l) => l.qty));
    assert(d1.body.lines[0].total === 25000 && d1.body.lines[1].total === 3400 && d1.body.lines[2].total === 2800 && d1.body.subtotal === 31200, 'montants des lignes et sous-total exacts');
    assert(d1.body.tps === 1560 && d1.body.tvq === 3112 && d1.body.total === 35872, 'TPS 5 %, TVQ 9,975 % et total exacts : ' + d1.body.tps + ' ' + d1.body.tvq + ' ' + d1.body.total);
    assert(/Activité tp1 — heures du 2 nov\. 2026/.test(d1.body.lines[0].description), 'description : activité + jour : ' + d1.body.lines[0].description);
    assert((await c.get('/api/compta/journal?activityId=' + A + '&gran=month&ref=2026-11-10')).body.entries.filter((e) => e.type === 'vte').length === 0, 'un brouillon n’a aucune écriture au journal');
    // Pas reproposées, 409 si renvoyées
    assert((await lst('2026-11-01', '2026-11-30')).body.items.length === 0 && (await lst('2026-11-01', '2026-11-30')).body.totalSeconds === 0, 'heures déjà facturées : liste vide');
    const re = await post(good); assert(re.status === 409 && re.body.code === 'heures_deja_facturees', 'mêmes heures renvoyées : 409');
    assert((await post(Object.assign({}, good, { timeEntryIds: [e1] }))).status === 409, 'une seule heure déjà facturée : 409');
    assert((await c.get('/api/compta/factures?activityId=' + A)).body.length === 1, 'le refus n’a pas créé de second brouillon');
    // Même forme qu’une facture ordinaire
    const plain = (await c.post('/api/compta/factures', bd({ clientId: cl.id, date: '2026-11-30', dueDate: '2026-12-30', taxMode: 'detaxe', notes: '', lines: [{ description: 'x', qty: 1, unit: 100 }] }))).body;
    assert(JSON.stringify(Object.keys(plain)) === JSON.stringify(Object.keys(d1.body)), 'même forme de facture (aucun champ ajouté)');
    await c.del('/api/compta/factures/' + plain.id + '?activityId=' + A);
    // Modifier les lignes du brouillon : les liens restent (par entrée)
    const up = await c.put('/api/compta/factures/' + d1.body.id, bd({ clientId: cl.id, date: '2026-11-30', dueDate: '2026-12-30', taxMode: 'tpstvq', notes: '', lines: [{ description: 'Ajustée', qty: 1, unit: 100 }] }));
    assert(up.status === 200 && (await lst('2026-11-01', '2026-11-30')).body.items.length === 0, 'lignes modifiées : les heures restent liées');
    // Suppression du brouillon : libère
    assert((await c.del('/api/compta/factures/' + d1.body.id + '?activityId=' + A)).status === 200, 'brouillon supprimé');
    assert((await lst('2026-11-01', '2026-11-30')).body.items.length === 4, 'suppression du brouillon : les 4 heures redeviennent proposables');

    // Un total, sous-ensemble : e1 + e3 seulement
    const d2 = await post(Object.assign({}, good, { timeEntryIds: [e1, e3], groupBy: 'tout', taxMode: 'detaxe' }));
    assert(d2.status === 200 && d2.body.lines.length === 1 && d2.body.lines[0].qty === 1.34 && d2.body.lines[0].total === 13400 && d2.body.total === 13400 && d2.body.tps === 0, 'total : une ligne, (3600+1234)/36 = 134,2 -> 1,34 h, hors taxes : ' + JSON.stringify(d2.body.lines));
    assert(/du 1 nov\. 2026 au 30 nov\. 2026/.test(d2.body.lines[0].description), 'description : période : ' + d2.body.lines[0].description);
    const l2 = await lst('2026-11-01', '2026-11-30'); assert(l2.body.items.map((i) => i.id).sort().join() === [e2, e4].sort().join(), 'seules les cochées sont liées ; les autres restent proposables');
    // Une seule entrée de 1000 s : 27,78 -> 28 centièmes
    const d3 = await post(Object.assign({}, good, { timeEntryIds: [e4], groupBy: 'tout', taxMode: 'exonere' }));
    assert(d3.status === 200 && d3.body.lines[0].qty === 0.28 && d3.body.total === 2800, 'une entrée de 1000 s -> 0,28 h');
    // Concurrence : deux créations avec les mêmes entrées
    const par = await Promise.all([post(Object.assign({}, good, { timeEntryIds: [e2], groupBy: 'tout' })), post(Object.assign({}, good, { timeEntryIds: [e2], groupBy: 'tout' }))]);
    const sts = par.map((r) => r.status).sort(); assert(sts[0] === 200 && sts[1] === 409, 'concurrence : une passe, l’autre 409 : ' + sts);
    const d4 = par.find((r) => r.status === 200).body;
    assert((await lst('2026-11-01', '2026-11-30')).body.items.length === 0, 'toutes les heures sont facturées');

    // Émission puis annulation : libère ; note de crédit : ne libère rien
    assert((await c.post('/api/compta/factures/' + d2.body.id + '/emettre', bd({}))).body.number === 'F-2026-001', 'émission (numéro pris à l’émission seulement)');
    assert((await lst('2026-11-01', '2026-11-30')).body.items.length === 0, 'facture émise : heures toujours liées');
    assert((await c.post('/api/compta/factures/' + d3.body.id + '/emettre', bd({}))).status === 200, 'deuxième facture émise');
    const cn = await c.post('/api/compta/factures/' + d3.body.id + '/notes-credit', bd({ all: true }));
    assert(cn.status === 200 || cn.status === 201, 'note de crédit créée : ' + cn.status);
    assert((await lst('2026-11-01', '2026-11-30')).body.items.length === 0, 'une note de crédit ne libère aucune heure');
    assert((await c.post('/api/compta/factures/' + d2.body.id + '/annuler', bd({}))).status === 200, 'facture annulée');
    const l3 = await lst('2026-11-01', '2026-11-30'); assert(l3.body.items.map((i) => i.id).sort().join() === [e1, e3].sort().join(), 'annulation : ses heures (e1, e3) redeviennent proposables, pas les autres');
    // Les heures libérées peuvent être refacturées
    assert((await post(Object.assign({}, good, { timeEntryIds: [e1, e3], groupBy: 'jour' }))).status === 200, 'heures libérées refacturées');

    // Invité en lecture seule (T07) : ni création ni lecture du temps
    assert((await c.post('/api/compta/access', bd({ viewer: 'Testvw' }))).status === 201, 'invité ajouté');
    const gv = await lst('2026-11-01', '2026-11-30', vw.c);
    assert(gv.status === 403 && gv.body.code === 'compta_lecture_seule', 'invité : lecture du temps refusée (403)');
    const pv = await post(Object.assign({}, good, { timeEntryIds: [e2] }), vw.c);
    assert(pv.status === 403 && pv.body.code === 'compta_lecture_seule', 'invité : création refusée (403 compta_lecture_seule)');

    // Export du profil et suppression de compte
    assert((await c.post('/api/session/reauth', { password: PIN })).status === 200, 'revérification du mot de passe');
    const ex = await c.get('/api/profile/export');
    assert(ex.status === 200 && Array.isArray(ex.body.compta.billedTime) && ex.body.compta.billedTime.length >= 3 && ex.body.compta.billedTime.every((r) => r.timeEntryId > 0 && r.docId > 0), 'export du profil : compta.billedTime');
    await o.c.post('/api/session/reauth', { password: PIN });
    assert(d4 && (await o.c.get('/api/profile/export')).body.compta.billedTime.length === 0, 'l’export d’un autre compte ne contient aucun lien');
    assert((await c.del('/api/profile/' + u.id, { pin: PIN })).status === 200, 'suppression du compte (les liens suivent)');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
