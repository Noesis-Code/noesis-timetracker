// Usage : node test/trade2-projection-test.js — Trade 2, lot 14 (28 déc. 2026) : PROJECTION (hypothèses saisies, aucune valeur par défaut, formule vérifiée à la main) et CIBLES de répartition
// (écart réel - cible en points, catégorie absente, total différent de 100, jamais de titre ni de montant à transiger). Isolement, module inactif, export, suppression globale, aucune fuite vers les experts, aucun mot de conseil.
const express = require('express');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-trade2p-');
process.env.TRADE2_TOKEN_KEY = 'a'.repeat(64);
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const db = require('../server/db');
const M = require('../server/lib/modules');
const T = require('../server/lib/trade2');
const X = require('../server/lib/trade2/experts');
const { buildUserExport } = require('../server/lib/dataexport');
const { moduleGate } = require('../server/lib/modulegate');
const calc = T.calc;

const now0 = new Date().toISOString();
const USERS = ['p1', 'p2', 'p3', 'pf', 'pz'];
USERS.forEach((id) => db.prepare('INSERT OR IGNORE INTO users (id, name, createdAt) VALUES (?, ?, ?)').run(id, 'Nom-' + id, now0));
process.env.TRADE2_ALLOWED_USER_IDS = 'p1,p2,p3,pf';
['p1', 'p2', 'p3', 'pf'].forEach((u) => M.setModules(u, { trade2: true }));
const TODAY = calc.todayMontreal();
const day = (n) => calc.addDays(TODAY, n);
const cnt = (sql, ...a) => Number(db.prepare(sql).get(...a).n);

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.userId = req.get('x-user') || null; next(); });
app.use(moduleGate);
app.use('/api', require('../server/routes/trade2'));
const srv = app.listen(0, '127.0.0.1');
let base;
const texts = [];
const call = async (user, method, url, body) => {
  X.resetLimits();
  const r = await fetch(base + '/api/trade2' + url, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, user ? { 'x-user': user } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* vide */ }
  if (/\/(projection|targets)/.test(url)) texts.push(text);
  return { status: r.status, body: j, text };
};
const mk = async (u, symbol, sector, qty, priceCents, extra) => {
  const p = await call(u, 'POST', '/positions', Object.assign({ symbol, sector, accountType: 'CELI' }, extra));
  await call(u, 'POST', '/positions/' + p.body.id + '/purchases', { date: day(-5), quantity: qty, priceCents });
  return p;
};

(async () => {
  await new Promise((r) => srv.once('listening', r));
  base = 'http://127.0.0.1:' + srv.address().port;
  try {
    // ================= 1. Formule de projection (calc pur), cas calculés à la main =================
    // Cas A, cotisation 0 : 1 000,00 $ à 12 % par an, 1 an : 100 000 x 1,01^12 = 112 682,503... -> 112 683 cents ; croissance 12 683.
    let r = calc.projection(100000, { returnPct: 12, monthlyCents: 0, years: 1 });
    assert(r.finalCents === 112683 && r.contributionsCents === 0 && r.growthCents === 12683 && r.tooLarge === false, 'projection, cotisation 0 : 112 683 cents (100 000 x 1,01^12)');
    // Cas B, rendement 0 % : 100 000 + 10 000 x 24 = 340 000 ; croissance 0.
    r = calc.projection(100000, { returnPct: 0, monthlyCents: 10000, years: 2 });
    assert(r.finalCents === 340000 && r.contributionsCents === 240000 && r.growthCents === 0, 'projection, rendement 0 % : 340 000 cents, croissance 0');
    // Cas C, général : 100 000 x 1,01^12 + 10 000 x (1,01^12 - 1) / 0,01 = 112 682,503 + 126 825,030 = 239 507,533 -> 239 508 ; cotisations 120 000 ; croissance 19 508.
    r = calc.projection(100000, { returnPct: 12, monthlyCents: 10000, years: 1 });
    assert(r.finalCents === 239508 && r.contributionsCents === 120000 && r.growthCents === 19508 && r.startCents + r.contributionsCents + r.growthCents === r.finalCents, 'projection, cas général : 239 508 cents ; départ + cotisations + croissance = total');
    // Cas D, rendement négatif : 100 000 x (1 - 0,12/12)^12 = 100 000 x 0,99^12 = 88 637,... -> 88 638 (0,99^12 = 0,886384...) ; croissance négative.
    r = calc.projection(100000, { returnPct: -12, monthlyCents: 0, years: 1 });
    assert(r.finalCents === Math.round(100000 * Math.pow(0.99, 12)) && r.growthCents < 0, 'projection, rendement négatif : croissance négative (fait)');
    r = calc.projection(1e11, { returnPct: 100, monthlyCents: 100000000, years: 80 });
    assert(r.tooLarge === true && r.finalCents === undefined, 'résultat démesuré : aucun montant renvoyé (tooLarge)');

    // ================= 2. Routes de projection =================
    await mk('p1', 'AAA', 'Technologie', 10, 7000);
    await mk('p1', 'BBB', 'Énergie', 10, 3000);
    let res = await call('p1', 'GET', '/projection');
    assert(res.status === 200 && res.body.assumptions === null && res.body.result === null, 'GET sans hypothèses : aucune hypothèse et aucun résultat (aucune valeur par défaut)');
    assert(cnt("SELECT COUNT(*) n FROM trade2_projection WHERE userId = 'p1'") === 0, 'GET n’enregistre rien');
    const ok = { returnPct: 12, monthlyCents: 0, years: 1 };
    res = await call('p1', 'PUT', '/projection', ok);
    assert(res.status === 200 && res.body.result.startCents === 100000 && res.body.result.finalCents === 112683 && res.body.assumptions.years === 1, 'PUT : hypothèses enregistrées, calcul sur la valeur du portefeuille (1 000 $) = 112 683 cents');
    assert(/n’est pas une prévision/.test(res.body.note), 'phrase factuelle présente');
    res = await call('p1', 'PUT', '/projection', { returnPct: 12.345, monthlyCents: 10000, years: 1 });
    assert(res.body.assumptions.returnPct === 12.35 || res.body.assumptions.returnPct === 12.34, 'rendement arrondi à 2 décimales : ' + res.body.assumptions.returnPct);
    res = await call('p1', 'PUT', '/projection', { returnPct: 12, monthlyCents: 10000, years: 1 });
    assert(res.body.result.finalCents === 239508 && res.body.result.growthCents === 19508, 'GET/PUT et calc concordent (239 508 cents)');
    const bad = [{}, { returnPct: 12, monthlyCents: 0 }, { returnPct: -50.01, monthlyCents: 0, years: 1 }, { returnPct: 100.01, monthlyCents: 0, years: 1 }, { returnPct: '12', monthlyCents: 0, years: 1 }, { returnPct: null, monthlyCents: 0, years: 1 },
      { returnPct: 5, monthlyCents: -1, years: 1 }, { returnPct: 5, monthlyCents: 100000001, years: 1 }, { returnPct: 5, monthlyCents: 1.5, years: 1 }, { returnPct: 5, monthlyCents: 0, years: 0 }, { returnPct: 5, monthlyCents: 0, years: 81 }, { returnPct: 5, monthlyCents: 0, years: 2.5 }, { returnPct: 5, monthlyCents: 0, years: null }];
    let rejected = 0; for (const b of bad) { const x = await call('p1', 'PUT', '/projection', b); if (x.status === 400 && typeof x.body.error === 'string') rejected++; }
    assert(rejected === bad.length, 'bornes de validation : ' + rejected + '/' + bad.length + ' saisies invalides refusées (400)');
    for (const b of [{ returnPct: -50, monthlyCents: 0, years: 1 }, { returnPct: 100, monthlyCents: 100000000, years: 80 }, { returnPct: 0, monthlyCents: 0, years: 1 }]) assert((await call('p1', 'PUT', '/projection', b)).status === 200, 'bornes incluses acceptées : ' + JSON.stringify(b));
    assert((await call('p1', 'PUT', '/projection', ok)).status === 200, 'hypothèses de nouveau valides');
    assert((await call('p2', 'GET', '/projection')).body.assumptions === null, 'isolement : l’autre compte n’a aucune hypothèse');
    await call('p2', 'PUT', '/projection', { returnPct: 3, monthlyCents: 500, years: 7 });
    assert((await call('p1', 'GET', '/projection')).body.assumptions.years === 1 && (await call('p2', 'GET', '/projection')).body.assumptions.years === 7, 'isolement : chaque compte garde les siennes');
    res = await call('p2', 'DELETE', '/projection');
    assert(res.status === 200 && res.body.assumptions === null && res.body.result === null && cnt("SELECT COUNT(*) n FROM trade2_projection WHERE userId = 'p2'") === 0 && cnt("SELECT COUNT(*) n FROM trade2_projection WHERE userId = 'p1'") === 1, 'DELETE : effacées pour ce compte seulement');
    for (const [m, u, b] of [['GET', '/projection'], ['PUT', '/projection', ok], ['DELETE', '/projection'], ['GET', '/targets?by=sector'], ['PUT', '/targets?by=sector', { targets: [{ label: 'A', pct: 100 }] }], ['DELETE', '/targets?by=sector']]) {
      const x = await call('pz', m, u, b); assert(x.status === 403 && x.body.code === 'module_off', 'module inactif : ' + m + ' ' + u + ' = 403 module_off');
    }
    assert((await call(null, 'GET', '/projection')).status === 401 && (await call(null, 'GET', '/targets?by=sector')).status === 401, 'sans session : 401');
    assert(cnt("SELECT COUNT(*) n FROM trade2_projection WHERE userId = 'pz'") === 0, 'module inactif : rien écrit');

    // ================= 3. Cibles =================
    res = await call('p1', 'GET', '/targets?by=sector');
    assert(res.status === 200 && res.body.targets.length === 0 && res.body.rows.length === 0 && res.body.totalPct === null, 'aucune cible par défaut');
    assert((await call('p1', 'GET', '/targets?by=banane')).status === 400 && (await call('p1', 'GET', '/targets')).status === 400, 'regroupement invalide ou absent : 400');
    // Réel : Technologie 70 000 / Énergie 30 000 = 70,0 % / 30,0 %. Cibles 65 / 35 / Santé 10 (absente) : écarts +5,0 / -5,0 / -10,0 ; total 110 %.
    res = await call('p1', 'PUT', '/targets?by=sector', { targets: [{ label: 'Technologie', pct: 65 }, { label: 'énergie', pct: 35 }, { label: 'Santé', pct: 10 }] });
    const row = (b, l) => b.rows.find((x) => x.label === l);
    assert(res.status === 200 && row(res.body, 'Technologie').gapPoints === 5 && row(res.body, 'Technologie').actualPct === 70 && row(res.body, 'énergie').gapPoints === -5, 'écart = réel - cible : +5,0 et -5,0 (correspondance sans égard à la casse)');
    assert(row(res.body, 'Santé').actualPct === 0 && row(res.body, 'Santé').gapPoints === -10, 'catégorie ciblée absente du portefeuille : réel 0,0 %, écart -10,0');
    assert(res.body.totalPct === 110 && res.body.message === 'Le total de vos cibles est de 110 %.', 'total différent de 100 : enregistré tel quel, message neutre');
    res = await call('p1', 'PUT', '/targets?by=sector', { targets: [{ label: 'Technologie', pct: 70 }, { label: 'Énergie', pct: 30 }] });
    assert(res.body.message === null && res.body.totalPct === 100 && res.body.rows.every((x) => x.gapPoints === 0 && !Object.is(x.gapPoints, -0)), 'total 100 : pas de message ; écart nul = 0 (jamais -0)');
    // Arrondi à 1 décimale : tout est en CELI (100,0 %) ; cible 33,33 -> 66,67 -> 66,7.
    res = await call('p1', 'PUT', '/targets?by=account', { targets: [{ label: 'CELI', pct: 33.33 }, { label: 'REER', pct: 66.67 }] });
    assert(row(res.body, 'CELI').gapPoints === 66.7 && row(res.body, 'REER').actualPct === 0 && row(res.body, 'REER').gapPoints === -66.7, 'vue Compte : 100 - 33,33 = 66,7 ; REER absent : -66,7');
    assert((await call('p1', 'GET', '/targets?by=sector')).body.targets.length === 2, 'chaque vue garde ses cibles');
    // Devise et pays.
    res = await call('p1', 'PUT', '/targets?by=currency', { targets: [{ label: 'CAD', pct: 90 }, { label: 'USD', pct: 10 }] });
    assert(row(res.body, 'CAD').actualPct === 100 && row(res.body, 'CAD').gapPoints === 10 && row(res.body, 'USD').gapPoints === -10, 'vue Devise : écarts +10,0 et -10,0');
    res = await call('p1', 'PUT', '/targets?by=country', { targets: [{ label: 'Canada', pct: 100 }] });
    assert(res.status === 200 && row(res.body, 'Canada').actualPct === 0 && !(await call('p1', 'GET', '/allocation?by=country')).body.groups.some((g) => g.label === 'Canada'), 'vue Pays : cible sans pays saisi = réel 0,0 %, rien déduit');
    const badT = [{}, { targets: [] }, { targets: 'x' }, { targets: [{ label: '', pct: 5 }] }, { targets: [{ label: 'A', pct: -1 }] }, { targets: [{ label: 'A', pct: 100.01 }] }, { targets: [{ label: 'A', pct: '5' }] },
      { targets: [{ label: 'A', pct: 5 }, { label: ' a ', pct: 5 }] }, { targets: [{ label: 'x'.repeat(41), pct: 5 }] }, { targets: [{ label: 'A\nB', pct: 5 }] }, { targets: [{ pct: 5 }] },
      { targets: Array.from({ length: 51 }, (_, i) => ({ label: 'C' + i, pct: 1 })) }];
    let rej = 0; for (const b of badT) { const x = await call('p1', 'PUT', '/targets?by=sector', b); if (x.status === 400) rej++; }
    assert(rej === badT.length && (await call('p1', 'GET', '/targets?by=sector')).body.targets.length === 2, 'validation des cibles : ' + rej + '/' + badT.length + ' refusées, les cibles enregistrées restent');
    assert((await call('p2', 'GET', '/targets?by=sector')).body.targets.length === 0, 'isolement : l’autre compte n’a aucune cible');
    // Rien à transiger : aucune clé de titre, quantité ni montant dans la réponse.
    const t1 = (await call('p1', 'GET', '/targets?by=sector')).text;
    assert(!/symbol|quantity|valueCents|amountCents|AAA|BBB|"cents"/i.test(t1), 'réponse des cibles : aucun titre, quantité ni montant');

    // ================= 4. Aucune fuite vers les experts =================
    await call('p1', 'PUT', '/prefs', { compareEnabled: true }); await call('pf', 'PUT', '/prefs', { compareEnabled: true });
    const ACK = { exposureAck: true, exposureAckVersion: X.EXPOSURE_ACK_VERSION };
    const st = await call('p1', 'PUT', '/expert/settings', Object.assign({ enabled: true, consent: true, displayName: 'Lea', mode: 'code' }, ACK));
    await call('p1', 'PUT', '/expert/settings', Object.assign({ delayHours: 0, showAmounts: true }, ACK));
    await call('pf', 'POST', '/experts/follow', { code: st.body.code, consent: true });
    const E = db.prepare('SELECT publicId FROM trade2_experts WHERE userId = ?').get('p1').publicId;
    let seen = 0, leaks = 0;
    for (const amounts of [true, false]) {
      await call('p1', 'PUT', '/expert/settings', { showAmounts: amounts });
      for (const u of ['/experts/' + E + '/portfolio', '/experts/' + E + '/positions/AAA', '/experts/' + E + '/compare', '/experts']) {
        const x = await call('pf', 'GET', u); seen += x.status === 200 ? 1 : 0;
        if (/targets|targetPct|gapPoints|projection|assumptions|monthlyCents|returnPct|"years"|Cible|cible|Santé/.test(x.text)) leaks++;
      }
    }
    assert(seen >= 6 && leaks === 0, 'vues d’expert : ni cibles, ni écarts, ni hypothèses (' + seen + ' réponses lues)');
    assert(!/targets|projection/i.test(require('fs').readFileSync(require('path').join(__dirname, '../server/lib/trade2/experts.js'), 'utf8').replace(/\/\/.*$/gm, '')), 'experts.js ne lit ni les cibles ni la projection');

    // ================= 5. Export, suppression globale, cascade =================
    const ex = await call('p1', 'GET', '/export');
    assert(ex.status === 200 && ex.body.projection.length === 1 && ex.body.projection[0].years === 1 && ex.body.targets.length >= 6 && ex.body.targets.some((t) => t.view === 'sector' && t.label === 'Technologie' && t.pctHundredths === 7000), 'export Trade : hypothèses et cibles présentes');
    assert(buildUserExport('p1').trade2.projection.length === 1 && buildUserExport('p2').trade2.projection.length === 0 && buildUserExport('p2').trade2.targets.length === 0, 'export de compte (dataexport) : mêmes données, isolement');
    await call('p2', 'PUT', '/projection', { returnPct: 1, monthlyCents: 0, years: 1 });
    await call('p2', 'PUT', '/targets?by=sector', { targets: [{ label: 'Z', pct: 100 }] });
    const sum = (await call('p1', 'GET', '/data/summary')).body;
    assert(sum.projection === 1 && sum.targets >= 6, 'résumé de suppression : hypothèses et cibles comptées');
    res = await call('p1', 'DELETE', '/data', { confirm: 'SUPPRIMER' });
    assert(res.status === 200 && res.body.deleted.projection === 1 && cnt("SELECT COUNT(*) n FROM trade2_projection WHERE userId = 'p1'") === 0 && cnt("SELECT COUNT(*) n FROM trade2_targets WHERE userId = 'p1'") === 0, 'suppression globale : hypothèses et cibles effacées');
    assert(cnt("SELECT COUNT(*) n FROM trade2_projection WHERE userId = 'p2'") === 1 && cnt("SELECT COUNT(*) n FROM trade2_targets WHERE userId = 'p2'") === 1, 'suppression globale : l’autre compte est intact');
    await call('p3', 'PUT', '/projection', { returnPct: 1, monthlyCents: 0, years: 1 }); await call('p3', 'PUT', '/targets?by=account', { targets: [{ label: 'CELI', pct: 100 }] });
    db.exec('PRAGMA foreign_keys = ON');
    db.prepare("DELETE FROM users WHERE id = 'p3'").run();
    assert(cnt("SELECT COUNT(*) n FROM trade2_projection WHERE userId = 'p3'") === 0 && cnt("SELECT COUNT(*) n FROM trade2_targets WHERE userId = 'p3'") === 0, 'suppression du compte : cascade');

    // ================= 6. Aucun mot de conseil =================
    const all = texts.join('\n');
    assert(texts.length > 30 && !/acheter|vendre|rééquilibr|reequilibr|il faudrait|devriez|conseil|recommand|trop /i.test(all), 'aucun mot de conseil dans ' + texts.length + ' réponses des routes projection et cibles');
  } catch (e) { failed++; console.log('  FAIL exception', e); }
  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTous les tests passent');
  process.exit(failed ? 1 : 0);
})();
