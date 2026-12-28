// Usage : node test/trade2-alertes-test.js — Trade 2, lot 5 (28 déc. 2026) : ALERTES à seuils fixés par l'utilisateur, message neutre. Validation, désactivées par défaut (création comprise),
// interrupteur global, franchissement unique puis réarmement (écritures manuelles et synchros), chiffre notifié = chiffre de getAllocation / getPortfolio, répartition vide, isolement, module inactif,
// export, suppression globale, cascade, aucun mot de conseil, aucun nom de titre. AUCUNE vraie notification : sendToUsers est remplacé par un espion.
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2a-');
process.env.TRADE2_BROKER = 'demo';
process.env.TRADE2_TOKEN_KEY = 'a-test-key-of-enough-length';
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const X = require('../server/lib/trade2/experts');
const S = require('../server/lib/trade2/sync');
const A = require('../server/lib/trade2/alerts');
const push = require('../server/lib/push');
const { buildUserExport } = require('../server/lib/dataexport');
const { moduleGate } = require('../server/lib/modulegate');

// Espion : aucune notification réelle ne part.
const sent = [];
push.sendToUsers = (ids, payload) => { sent.push({ ids, payload }); };

const now0 = new Date().toISOString();
const USERS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'af'];
USERS.forEach((id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, 'Nom-' + id, now0));
process.env.TRADE2_ALLOWED_USER_IDS = 'a1,a2,a3,a4,a5,a6';
['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].forEach((u) => M.setModules(u, { trade2: true }));
const TODAY = T.calc.todayMontreal();
const day = (n) => T.calc.addDays(TODAY, n);
const cnt = (sql, ...a) => Number(db.prepare(sql).get(...a).n);
const FORBID = /acheter|vendre|rééquilibr|reequilibr|envisager|risque|opportunité|opportunite|trop/i;

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base;
const texts = [];
const call = async (user, method, url, body) => {
  S.resetLimits(); X.resetLimits();
  const r = await fetch(base + '/api/trade2' + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  if (/\/(alerts|prefs)/.test(url)) texts.push(text);
  return { status: r.status, body: j, text };
};
// Position manuelle d'une quantité, au prix donné (en cents) ; renvoie l'id de la position.
const mk = async (u, symbol, sector, qty, priceCents, extra) => {
  const p = await call(u, 'POST', '/positions', Object.assign({ symbol, name: symbol + ' inc.', sector, accountType: 'CELI' }, extra));
  await call(u, 'POST', '/positions/' + p.body.id + '/purchases', { date: day(-5), quantity: qty, priceCents });
  return p.body.id;
};
const setQty = async (u, posId, purchaseId, qty, priceCents) => call(u, 'PUT', '/purchases/' + purchaseId, { date: day(-5), quantity: qty, priceCents });
const newAlert = async (u, def) => { const r = await call(u, 'POST', '/alerts', def); return r.body; };
const sector = (name, op, pct, extra) => Object.assign({ kind: 'allocation', by: 'sector', category: name, op, thresholdPct: pct }, extra);

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    // ================= 1. Gabarit fixe du message =================
    const NB = '\u00a0';
    assert(A.bodyOf({ kind: 'allocation', category: 'Technologie', op: 'above', thresholdPct: 30 }, 31.2, '2026-12-28') === 'Votre seuil «' + NB + 'Technologie plus de 30' + NB + '%' + NB + '» est atteint : 31,2' + NB + '% (au 28 déc. 2026).', 'gabarit : répartition (guillemets français, espaces insécables)');
    assert(A.bodyOf({ kind: 'value', op: 'below', thresholdCents: 5000000 }, 4912000, '2026-12-28') === 'Votre seuil «' + NB + 'Valeur totale moins de 50' + NB + '000' + NB + '$' + NB + '» est atteint : 49' + NB + '120' + NB + '$ (au 28 déc. 2026).', 'gabarit : valeur totale');
    assert(A.bodyOf({ kind: 'value', op: 'below', thresholdCents: 100, label: 'Mon seuil' }, 99, '2026-01-05') === 'Votre seuil «' + NB + 'Mon seuil' + NB + '» est atteint : 0,99' + NB + '$ (au 5 janv. 2026).', 'gabarit : nom saisi par l’utilisateur, montant avec cents');
    assert(!FORBID.test(A.bodyOf({ kind: 'allocation', category: 'Technologie', op: 'below', thresholdPct: 5 }, 4.9, '2026-12-28')), 'gabarit : aucun mot de conseil');

    // ================= 2. Validation et module =================
    let r = await call('a1', 'GET', '/alerts');
    assert(r.status === 200 && r.body.alerts.length === 0 && r.body.max === 20, 'liste vide au départ');
    const bad = [
      [{}, 'corps vide'], [{ kind: 'autre', op: 'above', thresholdCents: 1 }, 'kind inconnu'], [sector('Tech', 'egal', 5), 'op inconnu'],
      [sector('Tech', 'above', 5, { by: 'bidon' }), 'by inconnu'], [sector('', 'above', 5), 'catégorie vide'], [sector('x'.repeat(41), 'above', 5), 'catégorie trop longue'],
      [sector('Tech', 'above', -1), 'seuil négatif'], [sector('Tech', 'above', 100.1), 'seuil > 100'], [sector('Tech', 'above', 30.55), 'deux décimales'], [sector('Tech', 'above', '30'), 'seuil texte'], [sector('Tech', 'above', null), 'seuil nul'],
      [sector('Tech', 'above', 5, { thresholdCents: 100 }), 'seuil en dollars sur une répartition'],
      [{ kind: 'value', op: 'below', thresholdCents: -1 }, 'montant négatif'], [{ kind: 'value', op: 'below', thresholdCents: 1.5 }, 'montant non entier'], [{ kind: 'value', op: 'below', thresholdCents: T.MAX_CENTS + 1 }, 'montant au-delà du plafond'],
      [{ kind: 'value', op: 'below' }, 'montant absent'], [{ kind: 'value', op: 'below', thresholdCents: 100, by: 'sector' }, 'regroupement sur une valeur totale'], [{ kind: 'value', op: 'below', thresholdCents: 100, thresholdPct: 5 }, 'pourcentage sur une valeur totale'],
      [sector('Tech', 'above', 5, { label: 'a' }), 'nom trop court'], [sector('Tech', 'above', 5, { label: 'a'.repeat(41) }), 'nom trop long'], [sector('Tech', 'above', 5, { label: 'ab\u0007c' }), 'nom avec caractère de contrôle'],
      [sector('Tech', 'above', 5, { inconnu: 1 }), 'champ inconnu'], [sector('Tech', 'above', 5, { enabled: true }), 'création activée'],
    ];
    for (const [b, l] of bad) { r = await call('a1', 'POST', '/alerts', b); assert(r.status === 400, 'refusé (400) : ' + l); }
    assert((await call('a1', 'POST', '/alerts', [1])).status === 400, 'refusé : corps tableau');
    assert(cnt("SELECT COUNT(*) n FROM trade2_alerts WHERE userId = 'a1'") === 0, 'rien n’est écrit par une saisie refusée');
    r = await call('a1', 'POST', '/alerts', sector('Technologie', 'above', 30.5, { label: '  Mon  seuil  ' }));
    assert(r.status === 201 && r.body.enabled === false && r.body.label === 'Mon seuil' && r.body.name === 'Mon seuil' && r.body.thresholdPct === 30.5 && r.body.lastTriggeredAt === null, 'création : DÉSACTIVÉE par défaut, nom nettoyé');
    assert(cnt("SELECT enabled n FROM trade2_alerts WHERE id = ?", r.body.id) === 0, 'en base : enabled = 0');
    r = await call('a1', 'POST', '/alerts', { kind: 'value', op: 'above', thresholdCents: 100000, enabled: false });
    assert(r.status === 201 && r.body.enabled === false && r.body.name === 'Valeur totale plus de 1' + NB + '000' + NB + '$', 'valeur totale : créée désactivée, nom généré à partir des réglages de l’utilisateur');
    const idVal = r.body.id;
    assert((await call('a1', 'POST', '/alerts', { kind: 'value', op: 'below', thresholdCents: 0 })).status === 201, 'seuil 0 $ accepté (borne)');
    assert((await call('a1', 'POST', '/alerts', sector('Technologie', 'below', 100))).status === 201 && (await call('a1', 'POST', '/alerts', sector('Technologie', 'below', 0))).status === 201, 'seuils 0 et 100 % acceptés (bornes)');
    // Plafond de 20
    for (let i = 0; i < 20; i++) r = await call('a5', 'POST', '/alerts', { kind: 'value', op: 'above', thresholdCents: 1000 + i });
    assert(cnt("SELECT COUNT(*) n FROM trade2_alerts WHERE userId = 'a5'") === 20 && r.status === 201, '20 alertes créées');
    r = await call('a5', 'POST', '/alerts', { kind: 'value', op: 'above', thresholdCents: 5 });
    assert(r.status === 409 && cnt("SELECT COUNT(*) n FROM trade2_alerts WHERE userId = 'a5'") === 20, 'la 21e est refusée (409), plafond par compte');
    assert((await call('a1', 'POST', '/alerts', { kind: 'value', op: 'above', thresholdCents: 5 })).status === 201, 'le plafond est propre à chaque compte');
    // Modification
    const a1list = (await call('a1', 'GET', '/alerts')).body.alerts;
    const idAlloc = a1list[0].id;
    r = await call('a1', 'PUT', '/alerts/' + idAlloc, { thresholdPct: 40, op: 'below', label: '' });
    assert(r.status === 200 && r.body.thresholdPct === 40 && r.body.op === 'below' && r.body.label === null && r.body.name === 'Technologie moins de 40' + NB + '%' && r.body.enabled === false, 'modification : seuil, sens, nom effacé, reste désactivée');
    assert((await call('a1', 'PUT', '/alerts/' + idAlloc, {})).status === 400 && (await call('a1', 'PUT', '/alerts/' + idAlloc, { enabled: 'oui' })).status === 400 && (await call('a1', 'PUT', '/alerts/' + idAlloc, { thresholdPct: 101 })).status === 400 && (await call('a1', 'PUT', '/alerts/' + idAlloc, { zut: 1 })).status === 400, 'PUT : corps vide, enabled non booléen, seuil hors bornes, champ inconnu refusés');
    r = await call('a1', 'PUT', '/alerts/' + idVal, { kind: 'allocation', by: 'account', category: 'CELI', thresholdPct: 10 });
    assert(r.status === 200 && r.body.kind === 'allocation' && r.body.thresholdCents === null && r.body.by === 'account', 'changement de type : seules les valeurs du nouveau type sont gardées');
    assert((await call('a1', 'PUT', '/alerts/' + idVal, { kind: 'value' })).status === 400, 'changement de type sans montant : refusé');
    assert((await call('a1', 'PUT', '/alerts/abc', { enabled: true })).status === 400 && (await call('a1', 'PUT', '/alerts/99999999', { enabled: true })).status === 404 && (await call('a1', 'DELETE', '/alerts/99999999')).status === 404, 'identifiant invalide 400, introuvable 404');
    // Module inactif
    for (const [m, u, b] of [['GET', '/alerts'], ['POST', '/alerts', { kind: 'value', op: 'above', thresholdCents: 1 }], ['PUT', '/alerts/1', { enabled: true }], ['DELETE', '/alerts/1'], ['PUT', '/prefs', { alertsEnabled: true }]].map((x) => [x[0], x[1], x[2]])) {
      r = await call('af', m, u, b);
      assert(r.status === 403 && r.body.code === 'module_off', 'module inactif : ' + m + ' ' + u + ' -> 403 module_off');
    }
    assert(cnt("SELECT COUNT(*) n FROM trade2_alerts WHERE userId = 'af'") === 0 && cnt("SELECT COUNT(*) n FROM trade2_prefs WHERE userId = 'af'") === 0, 'module inactif : rien d’écrit');
    assert((await call(null, 'GET', '/alerts')).status === 401 || (await call(null, 'GET', '/alerts')).status === 403, 'sans session : refusé');

    // ================= 3. Interrupteur global =================
    r = await call('a1', 'GET', '/prefs');
    assert(r.status === 200 && r.body.alertsEnabled === false && r.body.compareEnabled === false && r.body.autoSync === false, 'interrupteur global éteint par défaut (et les autres préférences intactes)');
    assert((await call('a1', 'PUT', '/prefs', { alertsEnabled: 'oui' })).status === 400 && (await call('a1', 'PUT', '/prefs', {})).status === 400, 'préférence : valeur non booléenne ou corps vide refusés');
    await call('a2', 'PUT', '/prefs', { autoSync: true });
    r = await call('a2', 'PUT', '/prefs', { alertsEnabled: true });
    assert(r.status === 200 && r.body.alertsEnabled === true && r.body.autoSync === true, 'allumer les alertes ne touche pas l’option de synchro');
    r = await call('a2', 'PUT', '/prefs', { autoSync: false });
    assert(r.body.alertsEnabled === true && r.body.autoSync === false, 'changer l’option de synchro ne touche pas l’interrupteur des alertes');
    await call('a2', 'PUT', '/prefs', { alertsEnabled: false });

    // ================= 4. Franchissement unique, puis réarmement (écritures manuelles) =================
    // a1 : Technologie 312,00 $ + Santé 688,00 $ = 1 000,00 $ -> Technologie 31,2 %
    const symName = 'ZZSECRET';
    const posTech = await mk('a1', symName, 'Technologie', 1, 31200);
    const posSante = await mk('a1', 'SANTEX', 'Santé', 1, 68800);
    const buyId = (id) => db.prepare('SELECT id FROM trade2_purchases WHERE positionId = ?').get(id).id;
    assert(T.getAllocation('a1', 'sector').groups.find((g) => g.label === 'Technologie').pct === 31.2, 'situation de départ : Technologie 31,2 %');
    db.prepare("DELETE FROM trade2_alerts WHERE userId = 'a1'").run();
    const al = await newAlert('a1', sector('Technologie', 'above', 40));
    const alVal = await newAlert('a1', { kind: 'value', op: 'below', thresholdCents: 90000, label: 'Mon plancher' });
    const spy0 = sent.length;
    // Global éteint : activer l'alerte puis modifier ne notifie rien.
    await call('a1', 'PUT', '/alerts/' + al.id, { enabled: true });
    await call('a1', 'PUT', '/alerts/' + alVal.id, { enabled: true });
    await setQty('a1', posTech, buyId(posTech), 3, 31200); // Technologie > 40 %, mais l'interrupteur global est éteint
    assert(sent.length === spy0, 'interrupteur global éteint : aucune notification, même avec des alertes activées');
    assert(A.evaluate('a1') === 0 && sent.length === spy0, 'interrupteur global éteint : évaluation directe sans effet');
    await setQty('a1', posTech, buyId(posTech), 1, 31200); // retour à 31,2 %
    // Allumer : la situation du moment est retenue sans notification.
    await call('a1', 'PUT', '/prefs', { alertsEnabled: true });
    assert(sent.length === spy0, 'allumer l’interrupteur ne notifie pas (situation du moment retenue)');
    // Franchissement : Technologie passe à 3 x 312 / (936 + 688) = 57,6 %
    await setQty('a1', posTech, buyId(posTech), 3, 31200);
    const got = sent.slice(spy0);
    const alloc = T.getAllocation('a1', 'sector');
    const tech = alloc.groups.find((g) => g.label === 'Technologie').pct;
    assert(got.length === 1 && got[0].ids.length === 1 && got[0].ids[0] === 'a1', 'franchissement : une seule notification, au propriétaire seulement');
    const body1 = got[0].payload.body;
    assert(body1 === A.bodyOf({ kind: 'allocation', category: 'Technologie', op: 'above', thresholdPct: 40 }, tech, TODAY), 'le corps suit le gabarit fixe');
    assert(body1.includes(String(tech.toFixed(1)).replace('.', ',') + NB + '%') && body1.includes('Technologie plus de 40' + NB + '%'), 'chiffre notifié = chiffre de getAllocation (' + tech + ' %)');
    assert(got[0].payload.module === 'trade2' && got[0].payload.url === '/' && got[0].payload.title === 'Trade', 'canal : module trade2, l’application s’ouvre simplement');
    assert(!body1.includes(symName) && !body1.includes('SANTEX') && !/inc\./.test(body1) && !/\d+ (titres?|parts?|actions?)/.test(body1) && !FORBID.test(body1) && !FORBID.test(got[0].payload.title), 'aucun nom de titre, aucune quantité, aucun mot de conseil dans la notification');
    const row = db.prepare('SELECT lastTriggeredAt, lastValue FROM trade2_alerts WHERE id = ?').get(al.id);
    assert(row.lastTriggeredAt && row.lastValue === tech, 'dernière fois atteinte et valeur constatée mémorisées');
    // Toujours au-dessus : pas de seconde notification.
    await setQty('a1', posTech, buyId(posTech), 4, 31200);
    await call('a1', 'GET', '/portfolio');
    assert(sent.length === spy0 + 1, 'toujours au-dessus du seuil : pas de seconde notification');
    // Redescend : réarmée ; remonte : nouvelle notification.
    await setQty('a1', posTech, buyId(posTech), 1, 31200);
    assert(sent.length === spy0 + 1 && db.prepare('SELECT armed FROM trade2_alerts WHERE id = ?').get(al.id).armed === 1, 'redevenue fausse : réarmée sans notification');
    await setQty('a1', posTech, buyId(posTech), 5, 31200);
    assert(sent.length === spy0 + 2 && sent[sent.length - 1].payload.body.includes('Technologie plus de 40'), 'nouveau franchissement : nouvelle notification');
    // Valeur totale : 1 000 $ au départ (plancher 900 $) ; une position retirée la fait passer sous le seuil. Alerte déjà désarmée si vraie à l'allumage.
    const before = sent.length;
    await call('a1', 'DELETE', '/positions/' + posTech); // reste Santé 688 $ < 900 $
    const dv = sent.slice(before);
    const pf = T.getPortfolio('a1');
    assert(dv.length === 1 && dv[0].payload.body === A.bodyOf({ kind: 'value', op: 'below', thresholdCents: 90000, label: 'Mon plancher' }, pf.totalCents, TODAY) && dv[0].payload.body.includes('688' + NB + '$'), 'valeur totale : chiffre notifié = totalCents de getPortfolio (688 $), nom saisi repris');
    assert(!FORBID.test(dv[0].payload.body) && !dv[0].payload.body.includes('SANTEX'), 'valeur totale : message neutre, sans nom de titre');
    // Désactiver une alerte : plus aucune notification.
    await call('a1', 'PUT', '/alerts/' + al.id, { enabled: false });
    await setQty('a1', posSante, buyId(posSante), 1, 68800);
    const n2 = sent.length;
    await mk('a1', 'GROSTECH', 'Technologie', 10, 100000);
    assert(sent.length === n2, 'alerte désactivée : aucune notification');
    // Activer une alerte dont la condition est déjà vraie : aucune notification (pas de franchissement).
    await call('a1', 'PUT', '/alerts/' + al.id, { enabled: true });
    assert(sent.length === n2, 'activation avec condition déjà vraie : aucune notification, seul un franchissement notifie');

    // ================= 5. Synchronisations (manuelle et automatique) =================
    const data = (qty) => ({ accounts: [{ externalId: 'Q1', type: 'CELI', positions: [{ symbol: 'QQQ', name: 'Titre Q', sector: 'Marché', currency: 'CAD', quantity: qty, avgCost: 100, lastPrice: 100 }] }] });
    let cur = data(10);
    S.setConnector(() => ({ fetchPortfolio: async () => cur }));
    assert((await call('a2', 'POST', '/broker/token', { token: 'SECRET-a2-token-0123456789abcdef' })).status === 200, 'jeton factice enregistré');
    const sv = await newAlert('a2', { kind: 'value', op: 'below', thresholdCents: 50000 }); // moins de 500 $
    await call('a2', 'PUT', '/prefs', { alertsEnabled: true });
    await call('a2', 'PUT', '/alerts/' + sv.id, { enabled: true });
    const s0 = sent.length;
    r = await call('a2', 'POST', '/sync');
    assert(r.status === 200 && sent.length === s0, 'synchro 1 (valeur 1 000 $, au-dessus du plancher) : aucune notification');
    cur = data(4);
    r = await call('a2', 'POST', '/sync');
    const pf2 = T.getPortfolio('a2');
    assert(r.status === 200 && sent.length === s0 + 1 && pf2.totalCents === 40000 && sent[s0].payload.body === A.bodyOf({ kind: 'value', op: 'below', thresholdCents: 50000 }, 40000, TODAY) && sent[s0].payload.body.includes('400' + NB + '$'), 'synchro 2 (400 $) : une notification, chiffre = getPortfolio');
    assert(!sent[s0].payload.body.includes('QQQ') && !sent[s0].payload.body.includes('Titre Q'), 'synchro : aucun nom de titre dans la notification');
    cur = data(3);
    await call('a2', 'POST', '/sync');
    assert(sent.length === s0 + 1, 'synchro 3 (toujours en dessous) : pas de seconde notification');
    cur = data(7);
    await call('a2', 'POST', '/sync');
    assert(sent.length === s0 + 1, 'synchro 4 (700 $) : réarmée sans notification');
    cur = data(2);
    await call('a2', 'POST', '/sync');
    assert(sent.length === s0 + 2 && sent[s0 + 1].payload.body.includes('200' + NB + '$'), 'synchro 5 (200 $) : nouveau franchissement, nouvelle notification');
    // Synchro automatique : même chemin (sync.sync, kind auto)
    cur = data(9);
    await S.sync('a2', Date.now(), { kind: 'auto' });
    cur = data(1);
    await S.sync('a2', Date.now(), { kind: 'auto' });
    assert(sent.length === s0 + 3 && sent[s0 + 2].payload.body.includes('100' + NB + '$'), 'synchro automatique : mêmes alertes évaluées');
    // Échec de synchro : aucune évaluation
    S.setConnector(() => ({ fetchPortfolio: async () => { throw new Error('panne'); } }));
    const nf = sent.length; await call('a2', 'POST', '/sync');
    assert(sent.length === nf, 'synchro en échec : aucune évaluation');
    S.setConnector(null);

    // ================= 6. Répartition vide et isolement =================
    const ev = await newAlert('a4', { kind: 'value', op: 'below', thresholdCents: 100000 });
    const ea = await newAlert('a4', sector('Technologie', 'below', 10));
    await call('a4', 'PUT', '/prefs', { alertsEnabled: true });
    await call('a4', 'PUT', '/alerts/' + ev.id, { enabled: true }); await call('a4', 'PUT', '/alerts/' + ea.id, { enabled: true });
    const ne = sent.length;
    assert(A.evaluate('a4') === 0 && sent.length === ne, 'répartition vide : aucune évaluation, aucune notification');
    await call('a4', 'GET', '/portfolio'); await call('a4', 'GET', '/allocation?by=sector');
    assert(sent.length === ne && db.prepare('SELECT armed FROM trade2_alerts WHERE id = ?').get(ev.id).armed === 1, 'répartition vide : l’état n’est pas modifié');
    r = await call('a2', 'GET', '/alerts');
    assert(r.body.alerts.length === 1 && r.body.alerts[0].id === sv.id, 'liste : seulement les alertes du compte');
    assert((await call('a2', 'PUT', '/alerts/' + ev.id, { enabled: false })).status === 404 && (await call('a2', 'DELETE', '/alerts/' + ev.id)).status === 404 && cnt('SELECT COUNT(*) n FROM trade2_alerts WHERE id = ?', ev.id) === 1, 'isolement : modifier ou supprimer l’alerte d’autrui = 404, intacte');
    // Catégorie absente du portefeuille = 0,0 % (comme les cibles) ; comparaison insensible à la casse et aux espaces
    await mk('a6', 'AAA', 'Énergie', 1, 10000);
    const lowCat = await newAlert('a6', sector('  énergie ', 'below', 50)); // 100 % : pas en dessous de 50
    await call('a6', 'PUT', '/prefs', { alertsEnabled: true }); await call('a6', 'PUT', '/alerts/' + lowCat.id, { enabled: true });
    const abs = await newAlert('a6', sector('Inexistante', 'above', 0)); // 0,0 % : pas au-dessus de 0
    await call('a6', 'PUT', '/alerts/' + abs.id, { enabled: true });
    const n6 = sent.length;
    await mk('a6', 'BBB', 'Santé', 1, 10000);
    assert(sent.length === n6, 'ni « Énergie moins de 50 % » (50 %, pas en dessous) ni catégorie absente « plus de 0 % » ne notifient');

    // ================= 7. Export, suppression globale, cascade =================
    const ex1 = buildUserExport('a1').trade2;
    assert(ex1.alerts.length === 2 && ex1.prefs[0].alertsEnabled === 1 && buildUserExport('a3').trade2.alerts.length === 0, 'export de compte : alertes et interrupteur, isolement');
    assert(ex1.alerts.every((x) => !('armed' in x) && !('userId' in x)), 'export : état interne et identifiant de compte absents');
    const exOnly = (await call('a1', 'GET', '/export')).body;
    assert(exOnly.alerts.length === 2, 'export Trade (GET /export) : alertes incluses');
    const sum = (await call('a1', 'GET', '/data/summary')).body;
    assert(sum.alerts === 2, 'résumé de suppression : alertes comptées');
    r = await call('a1', 'DELETE', '/data', { confirm: 'SUPPRIMER' });
    assert(r.status === 200 && r.body.deleted.alerts === 2 && cnt("SELECT COUNT(*) n FROM trade2_alerts WHERE userId = 'a1'") === 0 && cnt("SELECT COUNT(*) n FROM trade2_prefs WHERE userId = 'a1'") === 0, 'suppression globale : alertes et interrupteur effacés');
    assert(cnt("SELECT COUNT(*) n FROM trade2_alerts WHERE userId = 'a2'") === 1 && (await call('a2', 'GET', '/prefs')).body.alertsEnabled === true, 'suppression globale : l’autre compte est intact');
    assert((await call('a1', 'GET', '/prefs')).body.alertsEnabled === false && (await call('a1', 'GET', '/alerts')).body.alerts.length === 0, 'après suppression : alertes éteintes et liste vide');
    await newAlert('a3', { kind: 'value', op: 'above', thresholdCents: 1 });
    db.exec('PRAGMA foreign_keys = ON');
    db.prepare("DELETE FROM users WHERE id = 'a3'").run();
    assert(cnt("SELECT COUNT(*) n FROM trade2_alerts WHERE userId = 'a3'") === 0, 'suppression du compte : cascade');
    assert((await call('a2', 'DELETE', '/alerts/' + sv.id)).status === 200 && cnt('SELECT COUNT(*) n FROM trade2_alerts WHERE id = ?', sv.id) === 0, 'suppression d’une alerte');

    // ================= 8. Aucun mot de conseil, aucune notification réelle =================
    const all = texts.join('\n') + '\n' + sent.map((s) => s.payload.title + ' ' + s.payload.body).join('\n');
    assert(texts.length > 80 && sent.length >= 5 && !FORBID.test(all), 'aucun mot interdit (acheter, vendre, rééquilibr, envisager, risque, opportunité, trop) dans ' + texts.length + ' réponses et ' + sent.length + ' notifications');
    assert(!/rouge|vert\b|bon\b|mauvais/i.test(sent.map((s) => s.payload.body).join(' ')), 'aucun jugement dans les notifications');
    assert(push.pushEnabled() === false, 'aucune clé d’envoi configurée : rien n’est réellement envoyé');
  } catch (e) { failed++; console.log('  FAIL exception', e); }
  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTous les tests passent');
  process.exit(failed ? 1 : 0);
})();
