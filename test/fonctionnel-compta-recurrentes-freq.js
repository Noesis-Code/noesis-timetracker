// Test fonctionnel HTTP : factures récurrentes, autres fréquences (T14) : hebdomadaire, trimestrielle (trimestres civils), annuelle ; toujours des brouillons, jamais de doublon.
// La date est simulée par testToday (NODE_ENV=test). Usage : node test/fonctionnel-compta-recurrentes-freq.js
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    const u = await newUser(s.base, 'rfq1'), o = await newUser(s.base, 'rfq2');
    const c = u.c, A = u.activityId, B = o.activityId;
    const bd = (b) => Object.assign({ activityId: A }, b);
    const q = (p) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + A;
    const list = (day) => c.get(q('factures') + '&testToday=' + day);
    const gens = async (day, id) => (await list(day)).body.filter((d) => d.recurrente && (id ? true : true));
    await c.put('/api/activities/' + A, { userId: u.id, comptaOn: true });
    await o.c.put('/api/activities/' + B, { userId: o.id, comptaOn: true });
    const cl = (await c.post('/api/compta/clients', bd({ name: 'Client Fréquence' }))).body;
    const inv = (await c.post('/api/compta/factures', bd({ clientId: cl.id, date: '2026-01-05', dueDate: '2026-02-04', taxMode: 'tpstvq', notes: '', lines: [{ description: 'Service', qty: 1, unit: 10000 }] }))).body;
    const mk = async (b) => c.post('/api/compta/recurrentes', bd(Object.assign({ invoiceId: inv.id }, b)));
    const clear = async (id) => c.del('/api/compta/recurrentes/' + id + '?activityId=' + A);

    // Validation par fréquence
    const badBodies = [{ freq: 'jamais', day: 5 }, { freq: 'hebdomadaire' }, { freq: 'hebdomadaire', dow: 0 }, { freq: 'hebdomadaire', dow: 8 }, { freq: 'hebdomadaire', dow: 1, day: 5 }, { freq: 'hebdomadaire', dow: 1, month: 1 },
      { freq: 'mensuelle', day: 5, dow: 1 }, { freq: 'mensuelle', day: 5, month: 1 }, { day: 5, month: 2 }, { freq: 'trimestrielle', day: 5 }, { freq: 'trimestrielle', day: 5, month: 4 }, { freq: 'trimestrielle', month: 1 },
      { freq: 'annuelle', day: 5 }, { freq: 'annuelle', day: 5, month: 13 }, { freq: 'annuelle', day: 29, month: 2 }, { freq: 'annuelle', month: 2 }, { freq: 'annuelle', day: 5, month: 2, dow: 1 }, { freq: 'mensuelle', day: 5, inconnu: 1 }];
    for (const b of badBodies) assert((await mk(b)).status === 400, 'refusé : ' + JSON.stringify(b));
    assert((await c.get(q('recurrentes'))).body.length === 0, 'aucun modèle créé par les requêtes refusées');

    // Mensuel : inchangé (freq par défaut, clé AAAA-MM)
    const mo = await mk({ day: 10 });
    assert(mo.status === 200 && mo.body.freq === 'mensuelle' && mo.body.day === 10 && mo.body.dow === null && mo.body.month === null, 'mensuel par défaut : freq mensuelle, day 10');
    assert((await list('2026-03-09')).body.filter((d) => d.recurrente).length === 0 && (await list('2026-03-10')).body.filter((d) => d.recurrente).length === 1 && (await list('2026-03-30')).body.filter((d) => d.recurrente).length === 1, 'mensuel : le 10, un seul');
    assert((await c.get(q('recurrentes'))).body[0].lastPeriod === '2026-03', 'mensuel : lastPeriod AAAA-MM');
    await clear(mo.body.id);

    // Hebdomadaire : mercredi (dow 3). 2026-03-09 est un lundi.
    const wk = await mk({ freq: 'hebdomadaire', dow: 3 });
    assert(wk.status === 200 && wk.body.freq === 'hebdomadaire' && wk.body.dow === 3 && wk.body.day === null, 'hebdomadaire créé');
    assert((await gens('2026-03-10')).length === 0, 'mardi : pas avant le mercredi');
    let l = await gens('2026-03-11'); assert(l.length === 1 && l[0].stored === 'brouillon' && l[0].number === null && l[0].date === '2026-03-11', 'mercredi : un brouillon daté du mercredi, sans numéro');
    assert((await c.get(q('recurrentes'))).body[0].lastPeriod === '2026-S11', 'clé de semaine ISO 2026-S11');
    const par = await Promise.all([1, 2, 3, 4, 5, 6].map(() => list('2026-03-13')));
    assert(par.every((r) => r.status === 200) && (await gens('2026-03-15')).length === 1, 'lectures concurrentes et dimanche : un seul brouillon par semaine');
    assert((await gens('2026-03-18')).length === 2, 'semaine suivante : un nouveau brouillon');
    assert((await gens('2026-04-15')).length === 3, 'semaines manquées : un seul brouillon (pas de rattrapage)');
    assert((await c.get(q('journal?month=2026-04'))).body.entries.filter((e) => e.type === 'vte').length === 0, 'aucune écriture au journal');
    await clear(wk.body.id);
    // Semaine 53 (2026-12-28 lundi = 2026-S53) et passage d'année (2027-01-04 = 2027-S01)
    const w2 = await mk({ freq: 'hebdomadaire', dow: 1 });
    l = await gens('2026-12-28'); assert(l.length >= 1 && (await c.get(q('recurrentes'))).body[0].lastPeriod === '2026-S53', 'semaine 53 : 2026-S53');
    const n53 = (await gens('2027-01-03')).length; assert(n53 === l.length, '3 janvier 2027 (dimanche) : encore la semaine 53, pas de nouveau');
    assert((await gens('2027-01-04')).length === n53 + 1 && (await c.get(q('recurrentes'))).body[0].lastPeriod === '2027-S01', '4 janvier 2027 : 2027-S01, un nouveau brouillon');
    await clear(w2.body.id);

    // Trimestrielle : 2e mois du trimestre, jour 15 (T1 : 15 févr.)
    const tq = await mk({ freq: 'trimestrielle', month: 2, day: 15 });
    assert(tq.status === 200 && tq.body.freq === 'trimestrielle' && tq.body.month === 2 && tq.body.day === 15, 'trimestrielle créée');
    assert((await gens('2025-01-20')).length === 0 && (await gens('2025-02-14')).length === 0, 'avant le 15 février : rien');
    const before = (await gens('2025-02-15')).length; assert(before === 1, '15 février : un brouillon');
    assert((await gens('2025-03-31')).length === 1 && (await c.get(q('recurrentes'))).body[0].lastPeriod === '2025-T1', 'un seul par trimestre (2025-T1)');
    assert((await gens('2025-05-14')).length === 1 && (await gens('2025-05-15')).length === 2, 'T2 : le 15 mai');
    assert((await gens('2025-12-20')).length === 3, 'T4 : le 15 novembre est atteint le 20 décembre (un seul, pas de rattrapage T3)');
    assert((await gens('2026-02-15')).length === 4 && (await c.get(q('recurrentes'))).body[0].lastPeriod === '2026-T1', 'T4 puis T1 de l’année suivante');
    await clear(tq.body.id);

    // Annuelle : 28 février, bissextile sans effet
    const an = await mk({ freq: 'annuelle', month: 2, day: 28 });
    assert(an.status === 200 && an.body.month === 2, 'annuelle créée');
    assert((await gens('2028-02-27')).length === 0, 'avant la date : rien (2028 bissextile)');
    assert((await gens('2028-02-28')).length === 1 && (await gens('2028-12-31')).length === 1 && (await c.get(q('recurrentes'))).body[0].lastPeriod === '2028', 'un seul par année (clé 2028)');
    assert((await gens('2029-02-28')).length === 2, 'année suivante : un nouveau');
    // Changement de fréquence : annuelle -> mensuelle le jour même d'un brouillon déjà fait cette année : brouillon de 2029-02-28 est dans l'année, pas dans le mois de mars
    assert((await c.patch('/api/compta/recurrentes/' + an.body.id + '?testToday=2029-02-28', bd({ freq: 'annuelle', month: 2, day: 28 }))).body.lastPeriod === '2029', 'changement de fréquence : période courante déjà générée, conservée');
    assert((await gens('2029-06-01')).length === 2, 'pas de régénération indue');
    const ch = await c.patch('/api/compta/recurrentes/' + an.body.id + '?testToday=2029-03-05', bd({ freq: 'mensuelle', day: 5 }));
    assert(ch.status === 200 && ch.body.freq === 'mensuelle' && ch.body.dow === null && ch.body.month === null && ch.body.lastPeriod === null, 'vers mensuelle : lastPeriod NULL (aucun brouillon dans le mois)');
    assert((await c.patch('/api/compta/recurrentes/' + an.body.id, bd({ freq: 'hebdomadaire', dow: 9 }))).status === 400 && (await c.patch('/api/compta/recurrentes/' + an.body.id, bd({ freq: 'hebdomadaire', dow: 2, active: true }))).status === 400 && (await c.patch('/api/compta/recurrentes/' + an.body.id, bd({ dow: 2 }))).status === 400 && (await c.patch('/api/compta/recurrentes/' + an.body.id, bd({ active: true, inconnu: 1 }))).status === 400, 'PATCH incohérent refusé');
    // Pause / reprise / suppression : les brouillons restent
    await c.patch('/api/compta/recurrentes/' + an.body.id, bd({ active: false }));
    const nb = (await gens('2030-06-01')).length; assert(nb === 2, 'en pause : rien');
    await c.patch('/api/compta/recurrentes/' + an.body.id, bd({ active: true }));
    await clear(an.body.id);
    assert((await list('2030-06-02')).body.filter((d) => d.stored === 'brouillon').length >= 2, 'suppression du modèle : brouillons conservés');

    // Invité T07 et isolation
    assert((await o.c.get('/api/compta/recurrentes?activityId=' + B)).body.length === 0 && (await o.c.post('/api/compta/recurrentes', { activityId: B, invoiceId: inv.id, freq: 'hebdomadaire', dow: 1 })).status === 404, 'isolation entre comptes');

    // Export
    const e1 = await mk({ freq: 'trimestrielle', month: 3, day: 7 });
    assert((await c.post('/api/session/reauth', { password: 'Xk9#Longue-2026!' })).status === 200, 'revérification du mot de passe');
    const ex = await c.get('/api/profile/export'), r0 = ex.body.compta && ex.body.compta.recurrentes && ex.body.compta.recurrentes.find((x) => x.id === e1.body.id);
    assert(r0 && r0.freq === 'trimestrielle' && r0.month === 3 && r0.day === 7 && 'dow' in r0, 'export du compte : freq, dow, month');
  } finally { s.stop(); }
  console.log(`\n${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
