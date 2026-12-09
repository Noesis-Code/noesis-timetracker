// Tests : outils d'action du connecteur IA (9 déc. 2026) — chrono, feuille de temps, statistiques, stratégie, calendrier.
// Cloisonnés par compte, journalisés, réversibles, invisibles si le module est désactivé ; aucune logique recopiée (routes rappelées).
const http = require('http');
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-mcp-act-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging';
process.env.PORT = require('child_process').execFileSync(process.execPath, ['-e', "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close();})"]).toString().trim();
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const db = require('../server/db');
const aitokens = require('../server/lib/aitokens');
const goals = require('../server/lib/goals');
const modules = require('../server/lib/modules');

['A', 'B'].forEach((u) => db.prepare("INSERT INTO users (id, name, createdAt) VALUES (?,?,datetime('now'))").run(u, u));
const actA = Number(db.prepare("INSERT INTO activities (name, ownerId, createdAt) VALUES ('ProjetA','A','')").run().lastInsertRowid);
const act2 = Number(db.prepare("INSERT INTO activities (name, ownerId, createdAt) VALUES ('Autre','A','')").run().lastInsertRowid);
const actB = Number(db.prepare("INSERT INTO activities (name, ownerId, createdAt) VALUES ('ProjetB','B','')").run().lastInsertRowid);
[[actA, 'A'], [act2, 'A'], [actB, 'B']].forEach(([a, u]) => db.prepare("INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?,?,'#fff','')").run(a, u));
[actA, act2, actB].forEach((a) => goals.addCategory(a, 'Production'));
const poleA = goals.categoriesForActivity(actA)[0].key, pole2 = goals.categoriesForActivity(act2)[0].key;
const tokA = aitokens.createToken('A', 'w', true), tokRO = aitokens.createToken('A', 'ro', false);

require('../server/index.js');
const waitReady = async () => { for (let i = 0; i < 200; i++) { const ok = await new Promise((r) => { const q = http.get({ port: process.env.PORT, host: 'localhost', path: '/healthz' }, (res) => { res.resume(); r(res.statusCode === 200); }); q.on('error', () => r(false)); }); if (ok) return; await new Promise((r) => setTimeout(r, 100)); } };
const call = (token, body) => new Promise((resolve, reject) => {
  const data = JSON.stringify(body);
  const r = http.request({ port: process.env.PORT, host: 'localhost', path: '/mcp', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), 'X-Forwarded-Proto': 'https', Authorization: 'Bearer ' + token } }, (res) => {
    let b = ''; res.on('data', (c) => b += c); res.on('end', () => resolve({ status: res.statusCode, body: b ? JSON.parse(b) : null }));
  }); r.on('error', reject); r.end(data);
});
let rid = 0;
const tool = async (tok, name, args) => { const r = await call(tok.token, { jsonrpc: '2.0', id: ++rid, method: 'tools/call', params: { name, arguments: args } }); return r.status !== 200 ? { status: r.status } : r.body.result; };
const ok = (r) => r && !r.isError && r.content;
const data = (r) => JSON.parse(r.content[0].text);
const running = () => db.prepare("SELECT * FROM running_timers WHERE userId = 'A'").get();
const nEntries = () => db.prepare("SELECT COUNT(*) n FROM time_entries WHERE userId = 'A'").get().n;
const iso = (h) => new Date(Date.now() - h * 3600000).toISOString();

(async () => {
  await waitReady();
  try {
    const list = (await call(tokA.token, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).body.result.tools;
    const by = Object.fromEntries(list.map((t) => [t.name, t]));
    const nouveaux = ['chrono_etat', 'chrono_demarrer', 'chrono_arreter', 'chrono_changer', 'lire_feuille_de_temps', 'ajouter_entree_temps', 'corriger_entree_temps', 'lire_statistiques', 'lire_statistiques_activite', 'lire_strategie', 'ecrire_strategie', 'ecrire_strategie_categorie', 'lire_calendrier'];
    assert(nouveaux.every((n) => by[n]), 'les 13 outils sont listés');
    assert(nouveaux.every((n) => by[n].inputSchema.additionalProperties === false && by[n].description), 'schémas stricts et descriptions');
    const lecture = ['chrono_etat', 'lire_feuille_de_temps', 'lire_statistiques', 'lire_statistiques_activite', 'lire_strategie', 'lire_calendrier'];
    assert(nouveaux.every((n) => by[n].annotations.readOnlyHint === lecture.includes(n)), 'readOnlyHint correct');
    const roList = (await call(tokRO.token, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).body.result.tools.map((t) => t.name);
    assert(roList.includes('chrono_etat') && !roList.includes('chrono_demarrer') && !roList.includes('ecrire_strategie'), 'jeton lecture seule : lectures visibles, écritures cachées');
    assert((await tool(tokRO, 'chrono_demarrer', { activityId: actA })).status === 403, 'jeton lecture seule : écriture refusée');

    // Chrono
    assert(data(await tool(tokA, 'chrono_etat', {})).running === false, 'chrono_etat : arrêté');
    assert((await tool(tokA, 'chrono_demarrer', { activityId: actB })).isError, "démarrer sur l'activité d'un autre : refusé");
    const d = await tool(tokA, 'chrono_demarrer', { activityId: actA, categorie: poleA });
    assert(ok(d) && running() && running().goalCategory === poleA, 'chrono_demarrer : démarre avec catégorie');
    assert(data(await tool(tokA, 'chrono_demarrer', { activityId: actA })).deja_en_marche === true, 'déjà en marche : sans effet');
    assert(ok(await tool(tokA, 'annuler_modification', { journal: data(d).journal })) && !running(), 'annuler le démarrage');
    await tool(tokA, 'chrono_demarrer', { activityId: actA, categorie: poleA });
    assert(ok(await tool(tokA, 'chrono_changer', { categorie: null })) && running().goalCategory === null, 'chrono_changer : catégorie détachée');
    const ch = await tool(tokA, 'chrono_changer', { activityId: act2, categorie: pole2 });
    assert(ok(ch) && running().activityId === act2 && nEntries() === 1, "chrono_changer : change d'activité (session enregistrée)");
    assert(ok(await tool(tokA, 'annuler_modification', { journal: data(ch).journal })) && running().activityId === actA && nEntries() === 0, 'annuler le changement : chrono et session rétablis');
    db.prepare("UPDATE running_timers SET goalCategory = ? WHERE userId = 'A'").run(poleA);
    const st = await tool(tokA, 'chrono_arreter', {});
    assert(ok(st) && !running() && nEntries() === 1, 'chrono_arreter : session enregistrée');
    assert((await tool(tokA, 'chrono_arreter', {})).isError, 'arrêter sans chrono : refusé');
    assert(ok(await tool(tokA, 'annuler_modification', { journal: data(st).journal })) && running() && running().activityId === actA && nEntries() === 0, "annuler l'arrêt : chrono relancé, session retirée");
    await tool(tokA, 'chrono_arreter', {});
    db.prepare("DELETE FROM time_entries WHERE userId = 'A'").run();

    // chrono_changer : échec du démarrage après l'arrêt = cas partiel journalisé et annulable
    await tool(tokA, 'chrono_demarrer', { activityId: actA, categorie: poleA });
    db.prepare('CREATE TRIGGER tmp_bloque BEFORE INSERT ON running_timers WHEN NEW.activityId = ' + act2 + " BEGIN SELECT RAISE(ABORT, 'bloque'); END").run();
    const part = await tool(tokA, 'chrono_changer', { activityId: act2, categorie: pole2 });
    db.prepare('DROP TRIGGER tmp_bloque').run();
    const jp = part.isError && /journal=(\d+)/.exec(part.content[0].text);
    assert(jp && !running() && nEntries() === 1, 'chrono_changer : échec du démarrage -> session gardée, cas journalisé');
    assert(jp && ok(await tool(tokA, 'annuler_modification', { journal: Number(jp[1]) })) && running() && running().activityId === actA && nEntries() === 0, "annuler l'échec partiel : chrono rétabli");
    await tool(tokA, 'chrono_arreter', {});
    // Annulation refusée si l'entrée a changé depuis
    const stX = await tool(tokA, 'chrono_demarrer', { activityId: actA, categorie: poleA });
    const arX = await tool(tokA, 'chrono_arreter', {});
    db.prepare("UPDATE time_entries SET note = 'modifiée à la main' WHERE id = ?").run(data(arX).entryId);
    const refus = await tool(tokA, 'annuler_modification', { journal: data(arX).journal });
    assert(refus.isError && /modifiée depuis/.test(refus.content[0].text) && db.prepare('SELECT 1 FROM time_entries WHERE id = ?').get(data(arX).entryId), "annuler un arrêt dont l'entrée a changé : refusé, rien supprimé");
    db.prepare("DELETE FROM time_entries WHERE userId = 'A'").run();
    // Fuseau et décalage ISO
    assert((await tool(tokA, 'chrono_etat', { fuseau: 'Pas/Unfuseau' })).isError, 'fuseau invalide refusé');
    assert(ok(await tool(tokA, 'lire_statistiques', { portee: 'aujourdhui', fuseau: 'America/Vancouver' })), 'fuseau valide accepté');
    assert((await tool(tokA, 'ajouter_entree_temps', { activityId: actA, debut: iso(3).replace('Z', ''), fin: iso(2), categorie: poleA })).isError, 'heure ISO sans décalage refusée');

    // Feuille de temps : ajouter, corriger, annuler
    assert((await tool(tokA, 'ajouter_entree_temps', { activityId: actA, debut: 'demain', fin: iso(1), categorie: poleA })).isError, 'entrée : date invalide refusée');
    assert((await tool(tokA, 'ajouter_entree_temps', { activityId: actB, debut: iso(3), fin: iso(2), categorie: poleA })).isError, "entrée dans l'activité d'un autre : refusée");
    assert((await tool(tokA, 'ajouter_entree_temps', { activityId: actA, debut: iso(2), fin: iso(3), categorie: poleA })).isError, 'entrée : fin avant le début refusée');
    const ad = await tool(tokA, 'ajouter_entree_temps', { activityId: actA, debut: iso(3), fin: iso(2), categorie: poleA, note: 'revue' });
    const eid = ok(ad) && data(ad).entryId;
    assert(eid && db.prepare('SELECT durationSeconds FROM time_entries WHERE id = ?').get(eid).durationSeconds === 3600, 'ajouter_entree_temps : entrée de 1 h créée');
    const co = await tool(tokA, 'corriger_entree_temps', { entryId: eid, fin: iso(1.5), note: 'revue 2' });
    assert(ok(co) && db.prepare('SELECT durationSeconds FROM time_entries WHERE id = ?').get(eid).durationSeconds === 5400, 'corriger_entree_temps : durée corrigée');
    assert(ok(await tool(tokA, 'annuler_modification', { journal: data(co).journal })) && db.prepare('SELECT durationSeconds, note FROM time_entries WHERE id = ?').get(eid).note === 'revue', "annuler la correction : état d'avant");
    db.prepare("INSERT INTO time_entries (userId, activityId, note, startTime, endTime, durationSeconds, isoDate, dayOfWeek) VALUES ('B', ?, '', ?, ?, 60, '2026-01-01', 'x')").run(actB, iso(9), iso(8));
    const idB = db.prepare("SELECT id FROM time_entries WHERE userId = 'B'").get().id;
    assert((await tool(tokA, 'corriger_entree_temps', { entryId: idB, note: 'piraté' })).isError, "corriger l'entrée d'un autre : refusé");
    const ts = await tool(tokA, 'lire_feuille_de_temps', { periode: 'semaine' });
    assert(ok(ts) && !JSON.stringify(data(ts)).includes('ProjetB'), 'lire_feuille_de_temps : lecture, sans les données de B');
    assert(ok(await tool(tokA, 'lire_feuille_de_temps', { periode: 'mois', activityId: actA })), 'feuille par activité');
    assert((await tool(tokA, 'lire_feuille_de_temps', { periode: 'annee', activityId: actA })).isError && (await tool(tokA, 'lire_feuille_de_temps', { activityId: actB })).isError, "feuille : année par activité et activité d'un autre refusées");
    assert(ok(await tool(tokA, 'annuler_modification', { journal: data(ad).journal })) && !db.prepare('SELECT 1 FROM time_entries WHERE id = ?').get(eid), "annuler l'ajout");

    // Statistiques
    assert(ok(await tool(tokA, 'lire_statistiques', { portee: 'aujourdhui' })) && ok(await tool(tokA, 'lire_statistiques', { portee: 'semaine' })) && ok(await tool(tokA, 'lire_statistiques', { portee: 'total' })), 'lire_statistiques : trois portées');
    assert((await tool(tokA, 'lire_statistiques', { portee: 'x' })).isError, 'statistiques : portée invalide refusée');
    assert(ok(await tool(tokA, 'lire_statistiques_activite', { activityId: actA })) && (await tool(tokA, 'lire_statistiques_activite', { activityId: actB })).isError, 'statistiques par activité : la sienne seulement');

    // Stratégie
    const stratMod = require('../server/lib/strategy'); let revues = 0; const sr = stratMod.scheduleReview; stratMod.scheduleReview = () => { revues++; };
    const s1 = await tool(tokA, 'ecrire_strategie',{ activityId: actA, but: 'Lancer', priorites: ['p1', 'p2'] });
    assert(ok(s1) && data(await tool(tokA, 'lire_strategie', { activityId: actA })).strategy.goal === 'Lancer', 'ecrire_strategie puis lire_strategie');
    assert(revues === 0, 'ecrire_strategie : aucune revue IA de Noèsis déclenchée'); stratMod.scheduleReview = sr;
    assert((await tool(tokA, 'ecrire_strategie', { activityId: actA, priorites: ['a', 'b', 'c', 'd'] })).isError && (await tool(tokA, 'ecrire_strategie', { activityId: actB, but: 'x' })).isError, "stratégie : 4 priorités et activité d'un autre refusées");
    assert(ok(await tool(tokA, 'annuler_modification', { journal: data(s1).journal })) && data(await tool(tokA, 'lire_strategie', { activityId: actA })).strategy.goal === '', 'annuler la stratégie');
    const sc = await tool(tokA, 'ecrire_strategie_categorie', { activityId: actA, categorie: poleA, modifications: { nature: { kind: 'projet' } } });
    assert(ok(sc) && data(await tool(tokA, 'lire_strategie', { activityId: actA, categorie: poleA })).propre.kind === 'projet', 'ecrire_strategie_categorie : écrit');
    assert(ok(await tool(tokA, 'annuler_modification', { journal: data(sc).journal })) && data(await tool(tokA, 'lire_strategie', { activityId: actA, categorie: poleA })).propre.kind === null, 'annuler la stratégie de catégorie');
    assert((await tool(tokA, 'ecrire_strategie_categorie', { activityId: actA, categorie: poleA, modifications: {} })).isError, 'modifications vides refusées');

    // Calendrier
    goals.setMainGoal(actA, poleA, 1, 'Objectif', '', undefined);
    const goalstasks = require('../server/lib/goalstasks');
    goalstasks.addCategoryTask(actA, 'A', poleA, 'En retard', { dueDate: '2026-01-05', noSpellfix: true });
    const photo = () => JSON.stringify(db.prepare('SELECT * FROM sub_project_items ORDER BY id').all()) + JSON.stringify(db.prepare('SELECT * FROM goal_periods ORDER BY id').all());
    const avantCal = photo();
    const cal = await tool(tokA, 'lire_calendrier', { activityId: actA, pole: poleA, periode: 1, fuseau: 'America/Vancouver' });
    assert(photo() === avantCal, 'lire_calendrier : lecture pure (aucune tâche ni période modifiée)');
    assert(ok(cal) && Array.isArray(data(cal).days || data(cal).jours || Object.keys(data(cal))), 'lire_calendrier : lecture');
    assert((await tool(tokA, 'lire_calendrier', { activityId: actA, pole: poleA, periode: 99 })).isError && (await tool(tokA, 'lire_calendrier', { activityId: actB, pole: poleA, periode: 1 })).isError, 'calendrier : période et activité invalides refusées');

    // Modules : outil invisible et refusé si le module est désactivé
    modules.setModules('A', { stats: false });
    const l2 = (await call(tokA.token, { jsonrpc: '2.0', id: 3, method: 'tools/list' })).body.result.tools.map((t) => t.name);
    assert(!l2.includes('chrono_demarrer') && !l2.includes('lire_statistiques') && l2.includes('lire_strategie'), 'module Statistiques désactivé : outils chrono/temps/stats masqués');
    assert((await tool(tokA, 'chrono_demarrer', { activityId: actA })).isError, 'appel refusé si le module est désactivé');
    assert(db.prepare("SELECT COUNT(*) n FROM ai_write_log WHERE userId = 'B'").get().n === 0, 'rien écrit au nom de B');
    assert(!JSON.stringify(db.prepare('SELECT * FROM ai_write_log').all()).includes(tokA.token), 'journal sans jeton');
  } catch (e) { failed++; console.log('  FAIL exception', e); }
  console.log(failed ? 'ÉCHEC' : 'OK');
  process.exit(failed ? 1 : 0);
})();
