// Tests : journal de raisonnement du connecteur IA (séquence seulement, consentement requis, anonyme, sessions par inactivité).
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-airais-');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const db = require('../server/db');
const ar = require('../server/lib/aireasoning');
const apprentissage = require('../server/lib/taches-apprentissage');
['U', 'V'].forEach((u) => db.prepare("INSERT INTO users (id, name, createdAt) VALUES (?,?,datetime('now'))").run(u, u));
const U = { userId: 'U', tokenId: 1 }, V = { userId: 'V', tokenId: 2 };

// Sans consentement : rien d'enregistré.
ar.logCall(V, 'lister_activites', {}, {});
assert(db.prepare('SELECT COUNT(*) n FROM ai_call_log').get().n === 0, 'sans consentement : aucune ligne');

apprentissage.setConsent('U', true, 'connecteur');
// Niveaux déduits.
assert(ar.levelOf('objectifs', { horizon: 'hebdomadaire' }) === 'semaine', 'niveau : lecture hebdomadaire = semaine');
assert(ar.levelOf('creer_objectif', { niveau: 'secteur' }) === 'secteur', 'niveau : objectif de secteur');
assert(ar.levelOf('creer_objectif', { niveau: 'pole', fin: '2040-01-01' }, Date.parse('2026-12-09')) === 'pluriannuel', 'niveau : échéance lointaine = pluriannuel');
assert(ar.levelOf('creer_objectifs', { objectifs: [{ niveau: 'pole', fin: '2027-12-31' }, { niveau: 'secteur' }] }, Date.parse('2026-12-09')) === 'mixte', 'niveau : lot mixte');
assert(ar.batchOf({ objectifs: [1, 2, 3], activityId: 1 }) === 3 && ar.batchOf({ activityId: 1 }) === 1, 'taille de lot');

// Session macro -> micro avec lecture d'abord.
const secret = 'TITRE-CONFIDENTIEL-XYZ';
ar.logCall(U, 'initialize', null, { clientName: 'claude-ai', clientVersion: '0.1.0' });
ar.logCall(U, 'lister_activites', {}, {});
ar.logCall(U, 'arbre_objectifs', { activityId: 1 }, {});
ar.logCall(U, 'creer_objectifs', { activityId: 1, objectifs: [{ niveau: 'pole', fin: '2027-12-31', titre: secret }, { niveau: 'pole', fin: '2027-06-30', titre: secret }] }, { write: true });
ar.logCall(U, 'creer_objectif', { niveau: 'secteur', titre: secret }, { write: true });
const sid = db.prepare('SELECT sessionId FROM ai_call_log ORDER BY id DESC LIMIT 1').get().sessionId;
ar.logCall(U, 'creer_tache', { activityId: 1, titre: secret }, { write: true });
ar.logCall(U, 'creer_tache', { activityId: 1, titre: secret }, { write: true });
assert(db.prepare('SELECT COUNT(DISTINCT sessionId) n FROM ai_call_log').get().n === 1, 'une seule session dans la fenêtre');
const p = ar.sessionProfile(sid);
assert(p.sens === 'macro_micro' && JSON.stringify(p.niveaux) === '["annuel","secteur","tache"]', 'sens macro -> micro');
assert(p.lectureAvantEcriture === true, 'lecture avant écriture');
assert(p.tailleMoyenneLot === (2 + 1 + 1 + 1) / 4, 'taille moyenne des lots');
assert(p.tachesParObjectif === 2 / 3, 'tâches par objectif');
assert(p.client && p.client.nom === 'claude-ai', "nom de l'IA (initialize)");
assert(!JSON.stringify(db.prepare('SELECT * FROM ai_call_log').all()).includes(secret), 'aucun contenu (titre) enregistré');
const agg = ar.aggregate();
assert(agg.sessions === 1 && agg.sens.macro_micro === 1 && !JSON.stringify(agg).includes('"U"') && !('tokenId' in agg), 'agrégat anonyme');

// Nouvelle session après 15 min d'inactivité.
db.prepare('UPDATE ai_call_log SET at = ?').run(new Date(Date.now() - 30 * 60000).toISOString());
ar.logCall(U, 'creer_tache', { activityId: 1 }, { write: true });
assert(db.prepare('SELECT COUNT(DISTINCT sessionId) n FROM ai_call_log').get().n === 2, 'inactivité > 15 min : nouvelle session');

// Sens inverse et écriture sans lecture.
const rows = [{ tool: 'creer_tache', isWrite: 1, level: 'tache', batch: 1, at: '2026-12-01T10:00:00Z' }, { tool: 'creer_objectif', isWrite: 1, level: 'annuel', batch: 1, at: '2026-12-01T10:01:00Z' }];
const q = ar.profileOfRows(rows);
assert(q.sens === 'micro_macro' && q.lectureAvantEcriture === false && q.dureeSecondes === 60, 'micro -> macro, sans lecture, durée');

// Purge à 90 jours.
db.prepare('UPDATE ai_call_log SET at = ?').run(new Date(Date.now() - 100 * 86400000).toISOString());
ar.logCall(U, 'lister_activites', {}, {});
assert(db.prepare('SELECT COUNT(*) n FROM ai_call_log').get().n === 1, 'purge des lignes de plus de 90 jours');

// Retrait du consentement : séquences effacées.
apprentissage.retirerContributions('U');
assert(db.prepare('SELECT COUNT(*) n FROM ai_call_log').get().n === 0, 'retrait du consentement : séquences effacées');
console.log(failed ? '\n' + failed + ' échec(s)' : '\nTous les tests passent.');
process.exit(failed ? 1 : 0);
