// Test fonctionnel : profil de test « GMO Vins Spiritueux », passage « un an de données » (server/lib/seed-gmo-an.js, drapeau gmo-demo-v2 ; l'ancien passage v1 : seed-gmo-staging.js). Serveur réel, base temporaire, staging simulé.
// Vérifie : gardes (production, profil absent), remplissage de chaque module visible par l'API du profil, cohérence comptable (journal équilibré, Revenu = Historique),
// idempotence (redémarrages), autre profil intact, aucune donnée Trade, aucun courriel en clair dans le dépôt. Aucun courriel réel : l'empreinte est injectée (NODE_ENV=test).
// Usage : node test/fonctionnel-gmo-demo.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { startServer, client, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

const EMAIL = 'gmo-test-profil@exemple.test';
const SHA = crypto.createHash('sha256').update(EMAIL).digest('hex');
const ROOT = path.join(__dirname, '..');
const todayTo = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

function bootStaging(dir, port, extra) {
  const env = Object.assign({}, process.env, { NOESIS_DATA_DIR: dir, PORT: String(port), NOESIS_HOST: '127.0.0.1', ANTHROPIC_API_KEY: '', RAILWAY_ENVIRONMENT_NAME: 'staging', NODE_ENV: 'test', NOESIS_BACKDATE_LIMIT_OFF: '1',
    NOESIS_MAIL_DIR: path.join(dir, 'mail'), NOESIS_TEST_GMO_SHA: SHA, SEED_STATS_DEMO: '0', SEED_COMMUNITIES_DEMO: '0', SEED_NETWORK_DEMO: '0', SEED_OBJECTIFS_DEMO: '0' }, extra || {});
  const child = spawn('node', [path.join(ROOT, 'server', 'index.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  return (async () => {
    for (let i = 0; i < 200; i++) {
      try { const r = await fetch('http://127.0.0.1:' + port + '/api/session/me'); if (r.status) return { child, log: () => out }; } catch (e) { /* pas prêt */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    child.kill(); throw new Error('serveur non démarré : ' + out);
  })();
}
const stopChild = (s) => new Promise((res) => { s.child.once('exit', res); s.child.kill(); });

(async () => {
  // ---- Gardes (processus enfant, base temporaire) ----
  const tmp = require('./lib/tmpdir').mkTmp;
  const guard = (envName, sha, withUser) => {
    const d = tmp('tmt-gmo-g-');
    const code = `const db=require(${JSON.stringify(path.join(ROOT, 'server', 'db'))});
      if (${withUser ? 'true' : 'false'}) db.prepare("INSERT INTO users (id,name,lastName,email,createdAt) VALUES ('g1','G','M',?,?)").run(${JSON.stringify(EMAIL)}, new Date().toISOString());
      const r=require(${JSON.stringify(path.join(ROOT, 'server', 'lib', 'seed-gmo-staging'))}).seedGmoOnStaging();
      console.log('R='+JSON.stringify(r)); console.log('N='+db.prepare('SELECT COUNT(*) n FROM activities').get().n);`;
    const r = spawnSync('node', ['-e', code], { env: Object.assign({}, process.env, { NOESIS_DATA_DIR: d, RAILWAY_ENVIRONMENT_NAME: envName, NODE_ENV: 'test', NOESIS_TEST_GMO_SHA: sha }), encoding: 'utf8' });
    return { r: ((r.stdout.match(/R=(.*)/) || [])[1]) || '', n: Number((r.stdout.match(/N=(\d+)/) || [])[1]) };
  };
  assert(guard('production', SHA, true).r === 'null' && guard('production', SHA, true).n === 0, 'production : rien n\'est écrit');
  assert(guard('', SHA, true).r === 'null' && guard('', SHA, true).n === 0, 'hors Railway (local) : rien n\'est écrit');
  const absent = guard('staging', SHA, false);
  assert(/profil absent/.test(absent.r) && absent.n === 0, 'staging sans profil correspondant : rien n\'est fait');
  const other = guard('staging', crypto.createHash('sha256').update('autre@exemple.test').digest('hex'), true);
  assert(/profil absent/.test(other.r) && other.n === 0, 'staging, profil avec une AUTRE empreinte : rien n\'est écrit');

  // ---- Boot 1 (non staging) : création du profil cible et d'un autre profil ----
  const s1 = await startServer();
  const port = Number(new URL(s1.base).port);
  const gmo = client(s1.base);
  const cr = await gmo.post('/api/profile', { name: 'Gmo', lastName: 'Test', phone: '5145550111', email: EMAIL, pin: 'Xk9#Longue-2026!', termsAccepted: true });
  assert(cr.status === 201, 'profil cible créé (' + cr.status + ')');
  const autre = await newUser(s1.base, 'Autre');
  const beforeOther = { act: (await autre.c.get('/api/activities')).body.length, pat: (await autre.c.get('/api/patrimoine')).body.accounts.length };
  s1.child.kill(); await new Promise((r) => setTimeout(r, 300));

  // ---- Boot 2 : le remplissage se fait au démarrage ----
  const s2 = await bootStaging(s1.dir, port);
  assert(/\[gmo-demo\] remplissage terminé : \d+ bloc\(s\) faits, 0 ignoré\(s\), 0 erreur\(s\)/.test(s2.log()), 'remplissage au démarrage sans erreur : ' + (s2.log().match(/\[gmo-demo\][^\n]*/g) || []).join(' | '));
  assert(!s2.log().includes(EMAIL), 'le courriel n\'est jamais écrit dans les journaux');
  const fillMs = Number((s2.log().match(/\((\d+) ms\)/) || [])[1]);
  assert(fillMs > 0 && fillMs < 10000, 'remplissage complet sur base neuve en moins de 10 s (' + fillMs + ' ms)');
  console.log('  [mesure] remplissage : ' + fillMs + ' ms');
  const g = (u) => gmo.get(u);
  const acts = (await g('/api/activities')).body;
  const by = (n) => acts.find((a) => a.name === n);
  const A1 = by('GMO Vins Spiritueux'), A2 = by('Sommelier — Restaurant Le Cellier'), A3 = by('Perso');
  assert(acts.length === 3 && A1 && A2 && A3, '3 activités du profil');
  assert(A1 && A1.activityType === 'projet' && A1.comptaOn === true && A1.managementOn === true, 'GMO : type Projet, Comptabilité et Team allumées');
  assert(A2 && A2.activityType === 'salarie' && A3 && A3.activityType === 'perso', 'types Salarié et Perso');
  const cats = (await g('/api/activities/' + A1.id + '/goals/categories')).body;
  assert(JSON.stringify(cats).includes('Achats et fournisseurs') && JSON.stringify(cats).includes('Spiritueux'), 'pôles et secteurs de GMO');
  // Chrono
  const hist = (await g('/api/history?period=month&date=' + todayTo)).body;
  const hRows = hist.entries || hist.sessions || hist.rows || [];
  assert(JSON.stringify(hist).length > 500 && (hRows.length > 20 || JSON.stringify(hist).includes('Service du soir')), 'Chrono : l\'historique du mois contient du temps');
  const yearHist = (await g('/api/history?period=year&date=' + todayTo)).body;
  assert(JSON.stringify(yearHist).includes('Inventaire') || JSON.stringify(yearHist).includes('Service du soir'), 'Chrono : temps sur plusieurs semaines');
  // Objectifs et tâches
  const ov = (await g('/api/activities/' + A1.id + '/goals/tasks/overview?today=' + todayTo)).body;
  const ovS = JSON.stringify(ov);
  assert(ovS.includes('Achats et fournisseurs') && ov.total >= 30 && ov.groups.some((x) => x.label === 'Vins' && x.tasks.length > 0), 'tâches de GMO classées par pôle/secteur');
  const goalsAll = (await g('/api/activities/' + A1.id + '/goals/all')).body;
  assert(JSON.stringify(goalsAll).includes('Renouveler la sélection') || JSON.stringify(goalsAll).includes('Négocier les prix'), 'objectifs périodiques par pôle/secteur');
  // Capitale
  const rev = (await g('/api/capitale/revenue?gran=month&ref=' + todayTo)).body;
  const hmo = (await g('/api/capitale/history?gran=month&ref=' + todayTo)).body;
  const blk = (rev.blocks || [])[0] || {}, hb = (hmo.totals || [])[0] || {};
  assert(blk.totalCents > 0 && (hmo.shifts || []).length > 0, 'Capitale : Revenu et Historique du mois ont des quarts');
  assert(blk.totalCents - (blk.versementsCents || 0) === hb.totalCents, 'Revenu = Historique (quarts du mois : ' + (blk.totalCents - (blk.versementsCents || 0)) + ' = ' + hb.totalCents + ')');
  assert(blk.tipCents > 0 && blk.overtimeCents > 0 && blk.vacationCents > 0 && blk.hasDeductions === true, 'Capitale : pourboires, heures supplémentaires, congés payés et retenues présents');
  const revY = (await g('/api/capitale/revenue?gran=year&ref=' + todayTo)).body, hisY = (await g('/api/capitale/history?gran=year&ref=' + todayTo)).body;
  assert((revY.blocks[0].totalCents - revY.blocks[0].versementsCents) === hisY.totals[0].totalCents, 'Revenu = Historique sur l\'année');
  assert(revY.blocks[0].versementsCents > 0, 'versements à soi dans Revenu (année)');
  const done = (await g('/api/capitale/payouts?status=confirmed')).body.payouts, pend = (await g('/api/capitale/payouts?status=pending')).body.payouts;
  assert(done.filter((p) => typeof p.id === 'number').length === 25, '25 paies validées (' + done.filter((p) => typeof p.id === 'number').length + ')');
  assert(pend.filter((p) => typeof p.id === 'number').length === 1, '1 paie en cours, à répartir');
  const bank = (await g('/api/capitale/activities/' + A2.id)).body;
  assert(bank && JSON.stringify(bank).length > 10, 'réglages Salarié lisibles');
  const sa = (await g('/api/capitale/activities/' + A2.id + '/salarie')).body;
  assert(sa && sa.vacationPct === 4 && sa.retenues.length === 2 && sa.overtime.thresholdHours === 32 && sa.bank.balanceMinutes === 330, 'Salarié : seuil, congés payés %, retenues nommées, banque d\'heures');
  // Patrimoine
  const pt = (await g('/api/patrimoine')).body;
  const kinds = new Set(pt.accounts.map((a) => a.kind));
  assert(['bank', 'invest', 'actions', 'or', 'cash', 'crypto', 'immobilier'].every((k) => kinds.has(k)), 'Patrimoine : comptes et actifs variés (' + [...kinds].join(',') + ')');
  const nwPts = (await g('/api/patrimoine/networth')).body.points;
  assert(nwPts.length >= 12 && new Set(nwPts.map((x) => x.date.slice(0, 7))).size >= 12 && nwPts[nwPts.length - 1].netCents > nwPts[0].netCents && nwPts.every((x) => x.netCents === x.assetsCents - x.debtsCents) && nwPts[0].date >= addDays(todayTo, -366), 'courbe du patrimoine : un point par mois sur 12 mois, qui monte, net = actifs moins dettes à chaque point');
  assert(pt.accounts.some((a) => a.kind === 'immobilier' && a.valueCents > 0), 'un bien immobilier avec valeur');
  assert(pt.shares.length === 1 && Object.values(pt.shares[0].levels).includes('pct') && Object.values(pt.shares[0].levels).includes('total'), 'partage mixte Montant / Pourcentage');
  assert((await g('/api/patrimoine/debts')).body.debts.length === 2, 'dettes');
  assert(nwPts.length >= 12, 'valeur nette dans le temps');
  // Communauté
  const fo = (await g('/api/follows/following')).body, fr = (await g('/api/follows/followers')).body;
  assert(JSON.stringify(fo).includes('Exemple-GMO') && JSON.stringify(fr).includes('Exemple-GMO'), 'abonnements acceptés dans les deux sens');
  const grp = (await g('/api/community/groups')).body.groups;
  assert(grp.some((x) => /vins et spiritueux/.test(x.name)), 'un groupe');
  const feed = (await g('/api/community/following-feed')).body;
  assert(JSON.stringify(feed).includes('Rhône') || JSON.stringify(feed).includes('dégustation') || JSON.stringify(feed).length > 100, 'publications dans le flux');
  // Team
  const mg = (await g('/api/management?activityId=' + A1.id)).body;
  assert(mg.doc && mg.doc.P.length === 4 && mg.doc.T.length >= 6 && mg.version >= 1, 'Team : équipe de 4 personnes, rôles et tâches');
  // Comptabilité
  const q = '?activityId=' + A1.id, from = addDays(todayTo, -366);
  const sum = (await g('/api/compta/summary' + q + '&from=' + from + '&to=' + todayTo)).body;
  assert(sum && JSON.stringify(sum).length > 50, 'Comptabilité : résumé');
  const jr = (await g('/api/compta/journal' + q + '&from=' + from + '&to=' + todayTo)).body;
  const entries = jr.entries || jr;
  let dSum = 0, cSum = 0, unbalanced = 0;
  entries.forEach((e) => { let d = 0, c = 0; (e.lines || []).forEach((l) => { d += l.debit; c += l.credit; }); dSum += d; cSum += c; if (d !== c) unbalanced++; });
  assert(entries.length > 250 && dSum === cSum && unbalanced === 0, 'journal équilibré, écriture par écriture (' + entries.length + ' écritures)');
  const fac = (await g('/api/compta/factures' + q)).body, sou = (await g('/api/compta/soumissions' + q)).body, cli = (await g('/api/compta/clients' + q)).body;
  const st = (l) => l.map((x) => x.status);
  assert(cli.length === 9, '9 clients');
  const issued = fac.filter((x) => x.status !== 'brouillon');
  assert(issued.length >= 60 && issued.length <= 80 && fac.filter((x) => x.status === 'brouillon').length === 2, '60 à 80 factures émises et 2 brouillons (' + issued.length + ')');
  const sts = new Set(st(fac));
  assert(sts.has('payee') && sts.has('retard') && sts.has('annulee') && sts.has('recevoir') && sts.has('partielle'), 'factures : payée, en retard, annulée, à recevoir (' + [...sts].join(',') + ')');
  assert(sou.length === 6 && ['expiree', 'acceptee', 'envoyee', 'refusee'].every((x) => new Set(st(sou)).has(x)), '6 soumissions : envoyée, acceptée, expirée, refusée (' + st(sou).join(',') + ')');
  const ach = (await g('/api/compta/achats' + q)).body;
  assert(ach.length >= 25 && new Set(ach.map((x) => x.supplier)).size === 5 && new Set(ach.map((x) => x.status)).has('retard') && new Set(ach.map((x) => x.status)).has('payee'), 'achats : payés, à payer, en retard');
  const mentions = (await g('/api/compta/mentions' + q)).body;
  assert(/fictive/.test(mentions.name) && mentions.tpsNo === '000000000RT0001', 'mentions de facture fictives');
  const M = (n) => { const d = new Date(todayTo.slice(0, 7) + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };
  const bgt = (await g('/api/compta/budget' + q + '&month=' + M(1))).body;
  assert(bgt.hasBudget === true && bgt.categories.some((x) => x.actual > 0 && x.budget > 0), 'budget par catégorie avec réel');
  const tr = await g('/api/compta/treasury' + q), be = await g('/api/compta/breakeven' + q);
  assert(tr.status === 200 && be.status === 200, 'trésorerie et seuil de rentabilité répondent');
  const ver = entries.filter((e) => e.type === 'ver');
  assert(ver.length >= 18 && ver.some((e) => /Dividende/.test(e.label)) && ver.some((e) => /avance/i.test(e.label)) && ver.some((e) => /Retrait/.test(e.label)), 'versements à soi sur l\'année (' + ver.length + ' : salaire, dividendes, avance, retraits)');
  const rs = (await g('/api/compta/results' + q + '&gran=year&ref=' + todayTo)).status, bY = await g('/api/compta/budget' + q + '&month=' + M(6));
  assert(rs === 200 && bY.status === 200 && bY.body.hasBudget === true, 'Résultats annuels et budget d\'un mois lointain répondent');
  // Autre profil intact et accès refusé aux données du profil cible
  const afterOther = { act: (await autre.c.get('/api/activities')).body.length, pat: (await autre.c.get('/api/patrimoine')).body.accounts.length };
  assert(JSON.stringify(afterOther) === JSON.stringify(beforeOther), 'un autre profil n\'est pas touché');
  assert((await autre.c.get('/api/compta/summary?activityId=' + A1.id + '&month=' + M(0))).status === 403, 'l\'autre profil n\'accède pas à la comptabilité du profil cible');
  const snap = async () => JSON.stringify([(await g('/api/activities')).body.length, entries.length, fac.length, pt.accounts.length, (await g('/api/patrimoine')).body.accounts.length, (await g('/api/compta/journal' + q + '&from=' + from + '&to=' + todayTo)).body.entries.length,
    JSON.stringify((await g('/api/activities/' + A1.id + '/goals/tasks/overview?today=' + todayTo)).body).length, (await g('/api/management?activityId=' + A1.id)).body.version, (await g('/api/history?period=year&date=' + todayTo)).body.length || JSON.stringify((await g('/api/history?period=year&date=' + todayTo)).body).length]);
  const snap2 = await snap();
  await stopChild(s2);

  // ---- Vérifications de base (serveur arrêté) : liaison, partage reçu, Trade ----
  const chk = spawnSync('node', ['-e', `const db=require(${JSON.stringify(path.join(ROOT, 'server', 'db'))}); const pat=require(${JSON.stringify(path.join(ROOT, 'server', 'lib', 'patrimoine'))});
    const f=db.prepare("SELECT id FROM users WHERE email='gmo-demo-1@exemple.test'").get();
    const rc=pat.received(f.id);
    const tt=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'trade%'").all().map(x=>db.prepare('SELECT COUNT(*) n FROM '+x.name).get().n).reduce((a,b)=>a+b,0);
    const fk=db.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE 'gmo-demo-%@exemple.test'").get().n;
    const c=require(${JSON.stringify(path.join(ROOT, 'server', 'lib', 'compta'))}); const u=db.prepare("SELECT id FROM users WHERE email=?").get(${JSON.stringify(EMAIL)}).id; const aid=db.prepare("SELECT id FROM activities WHERE name='GMO Vins Spiritueux'").get().id;
    const mo=(n)=>{const d=new Date(c.today().slice(0,7)+'-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth()-n); return d.toISOString().slice(0,7);};
    const lock=[c.isLocked(u,aid,mo(2)),c.isLocked(u,aid,mo(1)),c.isLocked(u,aid,mo(0))];
    const tk={done:db.prepare('SELECT COUNT(*) n FROM sub_project_items WHERE done=1').get().n, late:db.prepare("SELECT COUNT(*) n FROM sub_project_items WHERE done=0 AND dueDate < ?").get(c.today()).n, planned:db.prepare("SELECT COUNT(*) n FROM sub_project_items WHERE done=0 AND dueDate > ?").get(c.today()).n};
    const ym=(d)=>d.toISOString().slice(0,7), q1=(s,...a)=>db.prepare(s).get(...a), todayS=c.today(), minDay=(()=>{const d=new Date(todayS+'T12:00:00Z'); d.setUTCFullYear(d.getUTCFullYear()-1); d.setUTCDate(d.getUTCDate()-1); return d.toISOString().slice(0,10);})();
    const seqs=db.prepare("SELECT year, COUNT(*) n, MAX(seq) mx, COUNT(DISTINCT seq) dn FROM compta_docs WHERE kind='inv' AND number IS NOT NULL GROUP BY year").all();
    const unb=q1("SELECT COUNT(*) n FROM (SELECT e.id FROM compta_entries e JOIN compta_lines l ON l.entryId=e.id GROUP BY e.id HAVING SUM(l.debit)<>SUM(l.credit))").n;
    const extra={ nLocked:db.prepare("SELECT COUNT(DISTINCT month) n FROM compta_lock_log WHERE locked=1").get().n, lock0:lock[2], seqOk:seqs.length>0&&seqs.every(x=>x.n===x.mx&&x.dn===x.n), unb,
      tFuture:q1("SELECT COUNT(*) n FROM time_entries WHERE startTime > ?", new Date().toISOString()).n, tMonths:q1("SELECT COUNT(DISTINCT substr(isoDate,1,7)) n FROM time_entries").n, tMin:q1("SELECT MIN(isoDate) d FROM time_entries").d, tCount:q1('SELECT COUNT(*) n FROM time_entries').n,
      cFuture:q1('SELECT COUNT(*) n FROM compta_entries WHERE date > ?', todayS).n, cMonths:q1("SELECT COUNT(DISTINCT substr(date,1,7)) n FROM compta_entries").n, cMin:q1("SELECT MIN(date) d FROM compta_entries").d,
      dFuture:q1("SELECT COUNT(*) n FROM compta_docs WHERE date > ?", todayS).n, doneFuture:q1("SELECT COUNT(*) n FROM sub_project_items WHERE done=1 AND doneAt > ?", new Date().toISOString()).n,
      pMonths:q1("SELECT COUNT(DISTINCT substr(createdAt,1,7)) n FROM profile_posts").n, pMin:q1("SELECT MIN(createdAt) d FROM profile_posts").d, pFuture:q1("SELECT COUNT(*) n FROM profile_posts WHERE createdAt > ?", new Date().toISOString()).n,
      shifts:q1('SELECT COUNT(*) n FROM capitale_shifts').n, flags:db.prepare("SELECT name FROM migration_flags").all().map(x=>x.name), minDay };
    console.log('OUT='+JSON.stringify({ extra, lock, tk,  rc: rc.length ? { level: rc[0].level, n: rc[0].accounts.length, kinds: [...new Set(rc[0].accounts.map(a=>a.level))] } : null, trade: tt, fake: fk }));`],
    { env: Object.assign({}, process.env, { NOESIS_DATA_DIR: s1.dir, RAILWAY_ENVIRONMENT_NAME: '', NODE_ENV: 'test' }), encoding: 'utf8' });
  const o = JSON.parse((chk.stdout.match(/OUT=(.*)/) || [, '{}'])[1]);
  assert(o.rc && o.rc.level === 'mixte' && o.rc.kinds.includes('total') && o.rc.kinds.includes('pct'), 'partage reçu côté profil lié : niveaux Montant et Pourcentage mélangés');
  assert(o.extra.nLocked === 9 && o.extra.lock0 === false, '9 mois verrouillés (les plus anciens), le mois courant ouvert (' + o.extra.nLocked + ')');
  assert(o.tk.done > 400 && o.tk.late >= 3 && o.tk.late <= 45 && o.tk.planned >= 10, 'tâches : faites, quelques-unes en retard, des planifiées (' + JSON.stringify(o.tk) + ')');
  assert(o.fake === 3, '3 profils fictifs liés (@exemple.test)');
  const X = o.extra;
  assert(X.tMonths >= 12 && X.tMin >= X.minDay && X.tFuture === 0 && X.tCount > 600, 'Chrono : temps sur 12 mois distincts, du plus ancien >= aujourd\'hui moins 12 mois, jamais dans le futur (' + X.tMonths + ' mois, ' + X.tCount + ' entrées)');
  assert(X.cMonths >= 12 && X.cMin >= X.minDay && X.cFuture === 0 && X.dFuture === 0, 'Comptabilité : écritures sur 12 mois distincts, aucune date future (' + X.cMonths + ' mois)');
  assert(X.unb === 0 && X.seqOk === true, 'journal équilibré en SQL, numéros de facture continus sans trou (' + X.unb + ')');
  assert(X.doneFuture === 0 && X.pFuture === 0 && X.pMonths >= 11 && X.pMin.slice(0, 10) >= X.minDay, 'tâches faites et publications : jamais dans le futur, publications sur 11 mois ou plus (' + X.pMonths + ')');
  assert(X.shifts > 200 && X.flags.includes('gmo-demo-v2'), 'quarts de Capitale rémunérés ; drapeau gmo-demo-v2 posé (' + X.shifts + ')');
  assert(o.trade === 0, 'aucune donnée dans les tables Trade');

  // ---- Boot 3 : le redémarrage ne duplique RIEN ----
  const s3 = await bootStaging(s1.dir, port);
  assert(!/remplissage terminé/.test(s3.log()), 'second démarrage : aucun remplissage');
  const snap3 = await snap();
  assert(snap2 === snap3, 'second démarrage : aucune donnée dupliquée');
  await stopChild(s3);
  try { fs.rmSync(s1.dir, { recursive: true, force: true }); } catch (e) { /* ignoré */ }

  // ---- Nouvelle tentative automatique, échec à mi-parcours, passages concurrents, activité ajoutée à la main ----
  const seedLib = JSON.stringify(path.join(ROOT, 'server', 'lib', 'seed-gmo-staging')), dbLib = JSON.stringify(path.join(ROOT, 'server', 'db'));
  const mkUser = `db.prepare("INSERT INTO users (id,name,lastName,email,createdAt) VALUES ('g1','G','M',?,?)").run(${JSON.stringify(EMAIL)}, new Date().toISOString());`;
  const child = (dir, code, extra) => spawnSync('node', ['-e', code], { env: Object.assign({}, process.env, { NOESIS_DATA_DIR: dir, RAILWAY_ENVIRONMENT_NAME: 'staging', NODE_ENV: 'test', NOESIS_TEST_GMO_SHA: SHA }, extra || {}), encoding: 'utf8' });
  const state = `{ const q=(s)=>db.prepare(s).get().n; console.log('S='+JSON.stringify({flag:q("SELECT COUNT(*) n FROM migration_flags WHERE name='gmo-demo-v2'"),act:q('SELECT COUNT(*) n FROM activities'),fake:q("SELECT COUNT(*) n FROM users WHERE email LIKE 'gmo-demo-%'"),pat:q('SELECT COUNT(*) n FROM patrimoine_accounts'),ent:q('SELECT COUNT(*) n FROM time_entries'),cmp:q('SELECT COUNT(*) n FROM compta_entries'),post:q('SELECT COUNT(*) n FROM profile_posts'),tk:q('SELECT COUNT(*) n FROM sub_project_items'),pts:q('SELECT COUNT(*) n FROM patrimoine_networth_points'),prefs:q('SELECT COUNT(*) n FROM capitale_prefs'),pay:q('SELECT COUNT(*) n FROM capitale_payouts')})); }`;
  const stt = (r) => JSON.parse((r.stdout.match(/S=(.*)/) || [, '{}'])[1]);
  const dF = tmp('tmt-gmo-f-');
  // Activité vide (cas réel : créée à l'inscription) + modules du profil : l'échec simulé doit TOUT remettre comme avant.
  const mkEmpty = `db.prepare("INSERT INTO activities (name,requiresNote,active,ownerId,createdAt) VALUES ('Mon activité',0,1,'g1',?)").run(new Date().toISOString()); db.prepare("INSERT INTO activity_members (activityId,userId,color,joinedAt) VALUES (1,'g1','#4B75A0',?)").run(new Date().toISOString());`;
  const before = `const a0=db.prepare("SELECT a.name n, m.activityType t, m.comptaOn c, m.managementOn g FROM activities a JOIN activity_members m ON m.activityId=a.id").all(); const mod0=db.prepare("SELECT modules m FROM users WHERE id='g1'").get().m; console.log('B='+JSON.stringify([a0,mod0]));`;
  const after = `const a1=db.prepare("SELECT a.name n, m.activityType t, m.comptaOn c, m.managementOn g FROM activities a JOIN activity_members m ON m.activityId=a.id").all(); const mod1=db.prepare("SELECT modules m FROM users WHERE id='g1'").get().m; console.log('B='+JSON.stringify([a1,mod1]));`;
  const bb = (r) => (r.stdout.match(/B=(.*)/) || [, ''])[1];
  const rb0 = child(dF, `const db=require(${dbLib}); ${mkUser} ${mkEmpty} ${before}`, { RAILWAY_ENVIRONMENT_NAME: '' });
  const f1 = stt(child(dF, `const db=require(${dbLib}); const r=require(${seedLib}).seedGmoOnStaging(); console.log('R='+!!(r&&r.rolledBack)); ${state}`, { NOESIS_TEST_GMO_FAIL: 'team' }));
  const rb1 = child(dF, `const db=require(${dbLib}); ${after}`, { RAILWAY_ENVIRONMENT_NAME: '' });
  assert(f1.flag === 0 && f1.act === 1 && f1.fake === 0 && f1.pat === 0 && f1.ent === 0 && f1.cmp === 0 && f1.tk === 0 && f1.prefs === 0 && f1.pay === 0, 'échec simulé à mi-parcours : tout est défait, drapeau non posé (' + JSON.stringify(f1) + ')');
  assert(bb(rb0) && bb(rb0) === bb(rb1), 'échec simulé : l\'activité réutilisée retrouve son nom et ses réglages, users.modules est remis comme avant, capitale_prefs retiré');
  const f2 = stt(child(dF, `const db=require(${dbLib}); const L=require(${seedLib}); L.seedGmoOnStaging(); L.seedGmoOnStaging(); ${state}`));
  assert(f2.flag === 1 && f2.act === 3 && f2.fake === 3 && f2.ent > 600, 'après l\'échec, le passage suivant remplit (activité vide réutilisée : 3 activités) ; un passage répété ne duplique rien (' + JSON.stringify(f2) + ')');
  // Nettoyage : le profil GMO supprimé par la suppression de compte existante, les 3 profils fictifs et leurs publications partent au démarrage suivant.
  const cl = child(dF, `const db=require(${dbLib}); const u=db.prepare("SELECT * FROM users WHERE id='g1'").get(); require(${JSON.stringify(path.join(ROOT, 'server', 'lib', 'accountdeletion'))}).deleteAccountData(u);
    const n0=db.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE 'gmo-demo-%'").get().n; require(${seedLib}).seedGmoOnStaging();
    console.log('C='+JSON.stringify([n0, db.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE 'gmo-demo-%'").get().n, db.prepare('SELECT COUNT(*) n FROM profile_posts').get().n, db.prepare('SELECT COUNT(*) n FROM community_posts').get().n, db.prepare('SELECT COUNT(*) n FROM users').get().n]));`);
  assert((cl.stdout.match(/C=(.*)/) || [, ''])[1] === '[3,0,0,0,0]', 'profil GMO supprimé : les 3 profils fictifs et leurs publications sont retirés, rien d\'autre (' + (cl.stdout.match(/C=(.*)/) || [])[1] + ')');
  // Activité du propriétaire AVEC données : jamais touchée, les activités fictives se créent à côté sous un nom distinct.
  const dM = tmp('tmt-gmo-m-');
  const m0 = `db.prepare("INSERT INTO activities (name,requiresNote,active,ownerId,createdAt) VALUES ('GMO Vins Spiritueux',0,1,'g1',?)").run(new Date().toISOString()); db.prepare("INSERT INTO activity_members (activityId,userId,color,joinedAt) VALUES (1,'g1','#4B75A0',?)").run(new Date().toISOString());
    db.prepare("INSERT INTO time_entries (userId,activityId,note,startTime,endTime,durationSeconds,isoDate,dayOfWeek) VALUES ('g1',1,'Ma saisie',?,?,3600,?,'lundi')").run('2026-01-05T15:00:00.000Z','2026-01-05T16:00:00.000Z','2026-01-05');`;
  const m1 = stt(child(dM, `const db=require(${dbLib}); ${mkUser} ${m0} require(${seedLib}).seedGmoOnStaging(); ${state} console.log('M='+JSON.stringify(db.prepare("SELECT (SELECT name FROM activities WHERE id=1) n, (SELECT COUNT(*) FROM time_entries WHERE activityId=1) t, (SELECT COUNT(*) FROM compta_entries WHERE activityId=1) c, (SELECT COUNT(*) FROM sub_projects WHERE activityId=1) s, (SELECT COUNT(*) FROM activities WHERE name LIKE '%(démo)') d, (SELECT activityType FROM activity_members WHERE activityId=1) ty").get()))`));
  const mm = JSON.parse((child(dM, `const db=require(${dbLib}); console.log('M='+JSON.stringify(db.prepare("SELECT (SELECT name FROM activities WHERE id=1) n, (SELECT COUNT(*) FROM time_entries WHERE activityId=1) t, (SELECT COUNT(*) FROM compta_entries WHERE activityId=1) c, (SELECT COUNT(*) FROM sub_projects WHERE activityId=1) s, (SELECT COUNT(*) FROM activities WHERE name LIKE '%(démo)') d, (SELECT activityType FROM activity_members WHERE activityId=1) ty").get()))`, { RAILWAY_ENVIRONMENT_NAME: '' }).stdout.match(/M=(.*)/) || [, '{}'])[1]);
  assert(m1.flag === 1 && m1.act === 4 && m1.fake === 3 && mm.n === 'GMO Vins Spiritueux' && mm.t === 1 && mm.c === 0 && mm.s === 0 && mm.ty === null && mm.d === 1, 'activité du propriétaire avec données : intacte (nom, saisie, aucune écriture), fictives à côté sous un nom distinct (' + JSON.stringify(mm) + ')');
  // Activité du propriétaire avec UN SEUL message de Discussion : non vide, intacte (nom, message), fictives à côté.
  const dD = tmp('tmt-gmo-d-');
  const d0 = `db.prepare("INSERT INTO activities (name,requiresNote,active,ownerId,createdAt) VALUES ('Discussion perso',0,1,'g1',?)").run(new Date().toISOString()); db.prepare("INSERT INTO activity_members (activityId,userId,color,joinedAt) VALUES (1,'g1','#4B75A0',?)").run(new Date().toISOString()); db.prepare("INSERT INTO activity_messages (activityId,userId,body,createdAt) VALUES (1,'g1','Mon message',?)").run(new Date().toISOString());`;
  const dq = `console.log('M='+JSON.stringify(db.prepare("SELECT (SELECT name FROM activities WHERE id=1) n, (SELECT COUNT(*) FROM activity_messages WHERE activityId=1) m, (SELECT activityType FROM activity_members WHERE activityId=1) ty").get()))`;
  const dd = stt(child(dD, `const db=require(${dbLib}); ${mkUser} ${d0} require(${seedLib}).seedGmoOnStaging(); ${state}`));
  const ddm = JSON.parse(((child(dD, `const db=require(${dbLib}); ${dq}`, { RAILWAY_ENVIRONMENT_NAME: '' }).stdout.match(/M=(.*)/)) || [, '{}'])[1]);
  assert(dd.flag === 1 && dd.act === 4 && ddm.n === 'Discussion perso' && ddm.m === 1 && ddm.ty === null, 'activité du propriétaire avec un seul message de Discussion : non vide, intacte, fictives à côté (' + JSON.stringify(ddm) + ')');
  // Rollback simulé : une activité vide réutilisée + une autre activité du propriétaire (message et saisie) : rien du propriétaire n'est supprimé.
  const dB = tmp('tmt-gmo-b-');
  const b0 = mkEmpty + ` db.prepare("INSERT INTO activities (name,requiresNote,active,ownerId,createdAt) VALUES ('Autre',0,1,'g1',?)").run(new Date().toISOString()); db.prepare("INSERT INTO activity_members (activityId,userId,color,joinedAt) VALUES (2,'g1','#4B75A0',?)").run(new Date().toISOString()); db.prepare("INSERT INTO activity_messages (activityId,userId,body,createdAt) VALUES (2,'g1','Message à garder',?)").run(new Date().toISOString()); db.prepare("INSERT INTO time_entries (userId,activityId,note,startTime,endTime,durationSeconds,isoDate,dayOfWeek) VALUES ('g1',2,'Saisie à garder','2026-01-05T15:00:00.000Z','2026-01-05T16:00:00.000Z',3600,'2026-01-05','lundi')").run();`;
  const bq = `console.log('Q='+JSON.stringify(db.prepare("SELECT (SELECT COUNT(*) FROM activities) a, (SELECT name FROM activities WHERE id=1) n, (SELECT COUNT(*) FROM activity_messages) m, (SELECT COUNT(*) FROM time_entries) t").get()))`;
  const bf = child(dB, `const db=require(${dbLib}); ${mkUser} ${b0} const r=require(${seedLib}).seedGmoOnStaging(); console.log('RB='+!!(r&&r.rolledBack)); ${bq}`, { NOESIS_TEST_GMO_FAIL: 'team' });
  assert(/RB=true/.test(bf.stdout) && (bf.stdout.match(/Q=(.*)/) || [])[1] === '{"a":2,"n":"Mon activité","m":1,"t":1}', 'rollback simulé : l\'activité réutilisée est restaurée, le message et la saisie du propriétaire sont intacts (' + (bf.stdout.match(/Q=(.*)/) || [])[1] + ')');
  // Patrimoine du propriétaire : jamais touché, les paies ne sont pas validées (elles y ajouteraient des montants), le reste est rempli.
  const dP = tmp('tmt-gmo-p-');
  const pp = stt(child(dP, `const db=require(${dbLib}); ${mkUser} ${mkEmpty} const pat=require(${JSON.stringify(path.join(ROOT, 'server', 'lib', 'patrimoine'))}); pat.addAccount('g1',{name:'Mon compte',kind:'bank',valueCents:100000},'manuel'); const r=require(${seedLib}).seedGmoOnStaging(); console.log('K='+JSON.stringify(r.skipped)); ${state} console.log('V='+db.prepare("SELECT valueCents v FROM patrimoine_accounts").all().map(x=>x.v).join(','));`));
  const ppr = child(dP, `const db=require(${dbLib}); console.log('V='+db.prepare("SELECT valueCents v, name n FROM patrimoine_accounts").all().map(x=>x.v+x.n).join(','));`, { RAILWAY_ENVIRONMENT_NAME: '' });
  assert(pp.flag === 1 && pp.pat === 1 && /100000Mon compte$/.test((ppr.stdout.match(/V=(.*)/) || [, ''])[1]) && pp.ent > 600 && pp.pay === 0, 'patrimoine du propriétaire : intact (un seul compte, même valeur), paies non validées, le reste est rempli (' + JSON.stringify(pp) + ')');
  // Passage v1 (3 mois) déjà fait, puis v2 : aucun doublon, modules déjà remplis ignorés (une ligne chacun), historique du patrimoine complété.
  const dV = tmp('tmt-gmo-v-');
  const vv = child(dV, `const db=require(${dbLib}); ${mkUser} const L=require(${seedLib}); L.seedGmoFor(db,'g1',{}); ${state.replace("'S='", "'S1='")} const r=L.seedGmoOnStaging(); console.log('RZ='+JSON.stringify([r.done.length, r.skipped.length, r.errors.length])); ${state}`);
  const vS1 = JSON.parse((vv.stdout.match(/S1=(.*)/) || [, '{}'])[1]), vS2 = stt(vv);
  assert(vS1.act === 3 && vS2.act === 3 && vS2.ent === vS1.ent && vS2.cmp === vS1.cmp && vS2.tk === vS1.tk && vS2.pat === vS1.pat && vS2.fake === 3 && vS2.flag === 1, 'après un ancien passage v1 : v2 ne duplique rien (activités, temps, écritures, tâches, comptes) ' + JSON.stringify([vS1, vS2]) + vv.stderr.slice(-300));
  assert(/\[gmo-demo\] module ignoré — [^\n]+ : déjà remplie/.test(vv.stdout) && !vv.stdout.includes('gmo-test-profil') && vS2.pts >= 12 && vS2.post >= vS1.post, 'modules déjà remplis : une ligne de journal chacun, sans courriel ; historique du patrimoine et publications complétés sur l\'année');
  // Profil créé APRÈS le premier passage : le minuteur le trouve tout seul.
  const dR = tmp('tmt-gmo-r-');
  spawnSync('node', ['-e', `require(${dbLib});`], { env: Object.assign({}, process.env, { NOESIS_DATA_DIR: dR, RAILWAY_ENVIRONMENT_NAME: '', NODE_ENV: 'test' }) });
  fs.mkdirSync(path.join(dR, 'mail'), { recursive: true });
  const portR = require('./lib/freeport')();
  const sR = await bootStaging(dR, portR, { NOESIS_GMO_RETRY_MS: '400' });
  assert(/profil de démonstration absent/.test(sR.log()) && !/remplissage terminé/.test(sR.log()), 'premier passage au démarrage : profil absent, rien fait');
  child(dR, `const db=require(${dbLib}); ${mkUser}`, { RAILWAY_ENVIRONMENT_NAME: '' });
  let rr = {};
  for (let i = 0; i < 60 && !/remplissage terminé/.test(sR.log()); i++) await new Promise((r) => setTimeout(r, 500)); // on attend le journal du serveur : un second processus ouvert pendant le remplissage bloquerait la base
  rr = stt(child(dR, `const db=require(${dbLib}); ${state}`, { RAILWAY_ENVIRONMENT_NAME: '' }));
  assert(rr.flag === 1 && rr.act === 3, 'profil créé après le démarrage : la nouvelle tentative automatique le remplit (' + JSON.stringify(rr) + ')');
  assert((sR.log().match(/profil de démonstration absent/g) || []).length === 1, 'les tentatives sans profil ne journalisent rien');
  await stopChild(sR);

  // ---- Hygiène du dépôt : pas de courriel en clair, aucune dépendance à Trade ----
  const src = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'seed-gmo-staging.js'), 'utf8');
  assert(!/gmo\.vins/i.test(src) && !/@gmail\./i.test(src) && src.includes('a81549475bac67b14463bf521cc01d8bc6f727909aa237802dec59ad752ca4e6'), 'seul l\'empreinte du courriel figure dans le code');
  assert(!/require\([^)]*trade/i.test(src), 'le seed ne charge rien de Trade');
  const an = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'seed-gmo-an.js'), 'utf8');
  assert(!/gmo\.vins/i.test(an) && !/require\([^)]*trade/i.test(an) && (an.match(/[\w.+-]+@[\w.-]+/g) || []).every((x) => /@exemple\.test$/.test(x)) && !/a81549475bac/.test(an), 'seed un an : aucun courriel réel (seulement @exemple.test), aucune dépendance à Trade');
  console.log(`\n${T.passed} réussis, ${T.failed} échoués`);
  process.exit(T.failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
