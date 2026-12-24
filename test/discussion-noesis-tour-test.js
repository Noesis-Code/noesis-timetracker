// Chaque tour de la Discussion Noèsis finit par une SORTIE dans l'historique (réponse, carte « Modèle créé » ou échec court), même si le modèle plante, ne répond jamais ou renvoie n'importe quoi. Usage : node test/discussion-noesis-tour-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-dn-tour-');
process.env.RAILWAY_ENVIRONMENT_NAME = 'staging'; process.env.ANTHROPIC_API_KEY = 'x'; process.env.AI_TIMEOUT_DISCUSSION_MS = '300';
const db = require('../server/db');
require('../server/lib/seed-staging').seedStagingData(db);
const aib = require('../server/lib/aibudget'), D = require('../server/lib/discussion-noesis'), M = require('../server/lib/modeles');
let failed = 0; const ok = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };
const A = db.prepare('SELECT id FROM users LIMIT 1').get().id, now = new Date().toISOString();
['Jacopo', 'Noèsis'].forEach((n) => { const r = db.prepare('INSERT INTO activities (name, ownerId, createdAt) VALUES (?, ?, ?)').run(n, A, now); db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt) VALUES (?, ?, ?, ?)').run(r.lastInsertRowid, A, '#674EA7', now); });
const reponse = (text) => ({ ok: true, json: async () => ({ content: [{ type: 'text', text }] }) });
const action = { type: 'modele', nouveau: true, base: 'mois', nom: 'Quitter Jacopo', mois: 24, unites: { y: { t: 'devise', u: '$' } },
  variables: [{ nom: 'Revenu Jacopo', formule: '', domaine: 'capital', unite: '$', activite: 'Jacopo' }, { nom: 'Revenu Noèsis de départ', formule: '', domaine: 'capital', unite: '$', activite: 'Noèsis' }, { nom: 'Croissance Noèsis', formule: '', domaine: 'capital', unite: '%', activite: 'Noèsis' }],
  relation: 'V2 × (1 + V3)^t', but: { cible: 3000, unite: '$' },
  scenarios: [{ nom: 'Prudent', valeurs: { 'Revenu Noèsis de départ': 400, 'Croissance Noèsis': 10 } }, { nom: 'Réaliste', valeurs: { 'Revenu Noèsis de départ': 400, 'Croissance Noèsis': 15 } }, { nom: 'Ambitieux', valeurs: { 'Revenu Noèsis de départ': 400, 'Croissance Noèsis': 20 } }] };
const cas = async (nom, comportement, verifie) => {
  aib.fetchAnthropic = comportement;
  const t = Date.now(), r = await D.send(A, 'graphique', 'Quitter Jacopo', [], 'America/Toronto'), dt = Date.now() - t;
  const h = D.list(A, 'graphique'), dernier = h[h.length - 1];
  ok(dt < 3000 && D.pendingMs(A, 'graphique') == null, nom + ' : le tour se termine (' + dt + ' ms), plus « en cours »');
  ok(dernier && dernier.role === 'assistant' && dernier.text, nom + ' : une sortie est enregistrée dans l\'historique');
  if (verifie) verifie(r, dernier);
};
(async () => {
  await cas('nominal', async () => reponse('Modèle créé.\nACTIONS: ' + JSON.stringify([action])), (r, d) => { ok(d.proposals && d.proposals[0].type === 'modele' && d.proposals[0].titre === 'Modèle créé', 'carte « Modèle créé »'); ok(M.lister(A).some((x) => x.nom === 'Quitter Jacopo'), 'le modèle existe vraiment'); });
  await cas('le modèle plante', async () => { throw new Error('boum'); });
  await cas('ne répond jamais', () => new Promise(() => {}));
  await cas('JSON invalide', async () => reponse('Voilà.\nACTIONS: [{"type":"modele", pas du json'));
  await cas('réponse vide', async () => reponse(''));
  await cas('modèle refusé (relation fausse)', async () => reponse('Ok.\nACTIONS: ' + JSON.stringify([Object.assign({}, action, { nom: 'Faux', relation: 'V9 + ?' })])));
  await cas('HTTP 500', async () => ({ ok: false, status: 500, json: async () => ({}) }));
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nOK'); process.exit(failed ? 1 : 0);
})();
