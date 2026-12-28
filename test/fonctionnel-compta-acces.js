// Test fonctionnel HTTP : Comptabilité T07, accès comptable en lecture seule. Invitation d'un compte existant (par pseudo), lecture et exports OK, TOUTE écriture refusée (403 compta_lecture_seule :
// parcours du routeur Express puis essai réel sur chaque route non-GET), génération des récurrentes non déclenchée, révocation immédiate, ré-invitation, auto-retrait, refus sans fuite, isolation,
// export du profil (Loi 25) et suppression de compte. Les sorties d'un propriétaire sans invité ne changent pas (les autres tests compta le couvrent).
// Usage : node test/fonctionnel-compta-acces.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;
const PIN = 'Xk9#Longue-2026!';

// Partie 1 : parcours du routeur (routes réelles, chargées avec une base temporaire).
function routesOfRouters() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmt-acces-'));
  process.env.NOESIS_DATA_DIR = dir;
  const names = ['compta', 'compta-factures', 'compta-versements', 'compta-budget', 'compta-banque', 'compta-acces'];
  const out = [];
  names.forEach((n) => {
    const r = require('../server/routes/' + n);
    r.stack.forEach((l) => { if (l.route) Object.keys(l.route.methods).forEach((m) => out.push({ file: n, method: m.toUpperCase(), path: l.route.path })); });
  });
  const base = require('../server/routes/compta');
  const idx = fs.readFileSync(path.join(__dirname, '..', 'server', 'index.js'), 'utf8');
  const first = idx.indexOf("require('./routes/compta')");
  const later = names.filter((n) => n !== 'compta').map((n) => idx.indexOf("require('./routes/" + n + "')"));
  const guardFirst = base.stack.findIndex((l) => !l.route && l.handle === base.guard);
  const firstRoute = base.stack.findIndex((l) => l.route);
  fs.rmSync(dir, { recursive: true, force: true });
  return { out, guardOk: guardFirst >= 0 && guardFirst < firstRoute, orderOk: first > 0 && later.every((i) => i > first), whitelist: base.VIEWER_WRITE };
}

(async () => {
  const R = routesOfRouters();
  const writes = R.out.filter((r) => r.method !== 'GET' && r.method !== 'HEAD');
  assert(R.guardOk, 'la garde de /api/compta est montée AVANT toute route du routeur principal');
  assert(R.orderOk, 'tous les routeurs compta-* sont montés après routes/compta.js (donc derrière la garde)');
  assert(R.out.every((r) => r.path.startsWith('/compta')), 'toutes les routes compta vivent sous /compta (aucune route hors garde)');
  assert(writes.length >= 20, 'routes d\'écriture énumérées : ' + writes.length);
  assert(JSON.stringify(R.whitelist) === JSON.stringify(['/access/leave']), "liste blanche des écritures d'un invité = se retirer seulement");

  const s = await startServer();
  try {
    const own = await newUser(s.base, 'own'), vw = await newUser(s.base, 'vw'), ti = await newUser(s.base, 'ti'), v2 = await newUser(s.base, 'v2');
    const O = own.c, V = vw.c, A = own.activityId;
    const B = (await O.post('/api/activities', { name: 'Activité B' })).body.id;
    await O.put('/api/activities/' + A, { userId: own.id, comptaOn: true }); await O.put('/api/activities/' + B, { userId: own.id, comptaOn: true });
    const rg = '&gran=month&ref=2026-03-10', q = (p, id) => '/api/compta/' + p + (p.includes('?') ? '&' : '?') + 'activityId=' + (id || A);

    // Données du propriétaire
    const e1 = (await O.post('/api/compta/entries', { activityId: A, type: 'ach', date: '2026-03-05', supplier: 'Fournisseur Secret', category: '1200', amount: 5000, taxMode: 'tpstvq', tpsNo: '', tvqNo: '', paid: true })).body;
    await O.post('/api/compta/entries', { activityId: B, type: 'ach', date: '2026-03-05', supplier: 'Autre Activité', category: '1200', amount: 1000, taxMode: 'detaxe', tpsNo: '', tvqNo: '', paid: true });
    const cl = (await O.post('/api/compta/clients', { activityId: A, name: 'Client A' })).body;
    const inv = (await O.post('/api/compta/factures', { activityId: A, clientId: cl.id, date: '2026-01-05', dueDate: '2026-02-04', taxMode: 'tpstvq', notes: '', lines: [{ description: 'Abonnement', qty: 1, unit: 10000 }] })).body;
    const rec = (await O.post('/api/compta/recurrentes', { activityId: A, invoiceId: inv.id, day: 10 })).body;
    assert(e1 && e1.id && inv && inv.id && rec && rec.id, 'données du propriétaire créées');

    // Sans accès : refus ; invitations
    assert((await V.get(q('journal?x=1' + rg))).status === 403, 'sans accès : 403');
    assert((await V.get('/api/compta-acces/mine')).body.length === 0, "aucune activité invitée au départ");
    const bad1 = await O.post('/api/compta/access', { activityId: A, viewer: 'Pseudo-Inexistant' });
    assert(bad1.status === 400 && bad1.body.code === 'invitation_impossible', 'compte inconnu refusé');
    const self = await O.post('/api/compta/access', { activityId: A, viewer: 'Testown' });
    assert(self.status === 400 && self.body.code === 'soi_meme', "s'inviter soi-même refusé");
    assert((await O.post('/api/compta/access', { activityId: A, viewer: '' })).status === 400 && (await O.post('/api/compta/access', { activityId: A, viewer: 'Testvw', extra: 1 })).status === 400 && (await O.post('/api/compta/access', { activityId: A, viewer: { $ne: 1 } })).status === 400, 'validation stricte (vide, champ inconnu, objet)');
    // Un compte qui fait déjà partie de l'activité : même refus générique (aucune fuite)
    const bid = (await O.post('/api/activities/' + A + '/invite', { pseudo: 'Testti' })).status; // invitation d'activité classique (mécanisme existant), pour obtenir un membre
    const inv2 = (await ti.c.get('/api/invites')).body; if (inv2.length) await ti.c.post('/api/invites/' + inv2[0].id + '/accept', {});
    const bad2 = await O.post('/api/compta/access', { activityId: A, viewer: 'Testti' });
    assert(bad2.status === 400 && bad2.body.error === bad1.body.error && bad2.body.code === bad1.body.code, 'membre de l\'activité : même message que compte inconnu (aucune fuite)');

    const ok = await O.post('/api/compta/access', { activityId: A, viewer: 'testvw' });
    assert(ok.status === 201 && ok.body.id > 0 && ok.body.viewer === 'Testvw', 'invitation (pseudo, casse ignorée) : 201');
    assert((await O.post('/api/compta/access', { activityId: A, viewer: 'Testvw' })).status === 409, 'doublon actif refusé');
    assert((await V.get('/api/compta-acces/mine')).body.length === 1 && (await V.get('/api/compta-acces/mine')).body[0].activityId === A && (await V.get('/api/compta-acces/mine')).body[0].ownerName === 'Testown', 'activité listée pour l\'invité (propriétaire nommé)');
    assert((await ti.c.get('/api/compta-acces/mine')).body.length === 0, 'un tiers ne voit rien');

    // Lecture OK sur toutes les GET
    const J = (await V.get(q('journal?x=1' + rg))).body;
    assert(J.entries && J.entries.some((e) => e.label.includes('Fournisseur Secret')), "l'invité lit le journal du propriétaire (pas le sien)");
    const gets = ['journal?x=1' + rg, 'summary?x=1' + rg, 'results?x=1' + rg, 'tax-report?x=1' + rg, 'balance-sheet?date=2026-03-31', 'budget?month=2026-03', 'budget-vs-actual?x=1' + rg, 'treasury', 'breakeven', 'factures', 'factures/' + inv.id,
      'soumissions', 'clients', 'achats', 'recurrentes', 'export?format=csv' + rg, 'export?format=journal' + rg, 'export?format=pdf' + rg, 'export/page?pages=home,saisies,journal&format=csv' + rg, 'export/page?pages=home,journal&format=pdf' + rg,
      'bank/lines', 'bank/summary', 'accounts', 'opening-balances', 'courriel/reglages', 'courriel/journal', 'mentions', 'rapport-jour', 'access'];
    for (const g of gets) { const r = await V.get(q(g)); assert(r.status === 200, 'invité : GET ' + g.split('?')[0] + ' = ' + r.status); }
    assert((await V.get(q('entries/' + e1.id + '/receipt'))).status !== 403, 'justificatif : pas refusé par la garde');
    const exp = await V.get(q('export?format=csv' + rg)); assert(exp.text.includes('Fournisseur Secret'), "l'export CSV de l'invité contient les données du propriétaire");
    const acc = (await V.get(q('access'))).body; assert(acc.role === 'viewer' && acc.access.length === 1 && acc.access[0].owner === 'Testown' && !JSON.stringify(acc).includes('Testvw'), "l'invité ne voit que son propre accès");

    // Génération des récurrentes : non déclenchée par l'invité
    for (let i = 0; i < 2; i++) assert((await V.get(q('factures') + '&testToday=2026-03-10')).body.filter((d) => d.recurrente).length === 0, "l'invité ne déclenche aucune génération de brouillon récurrent");
    assert((await O.get(q('factures') + '&testToday=2026-03-10')).body.filter((d) => d.recurrente).length === 1, 'le propriétaire, lui, génère le brouillon (comportement inchangé)');

    // Toute écriture refusée : parcours du routeur, essai réel de chaque route non-GET
    const before = JSON.stringify((await O.get(q('journal?x=1' + rg))).body) + JSON.stringify((await O.get(q('clients'))).body) + JSON.stringify((await O.get(q('access'))).body);
    const fill = (p) => '/api' + p.replace(':id', '1').replace(':number', '1010').replace(':month', '2026-03');
    let refused = 0;
    for (const w of writes) {
      if (w.path === '/compta/access/leave') continue;
      const url = fill(w.path) + '?activityId=' + A;
      const body = w.method === 'DELETE' ? undefined : { activityId: A, viewer: 'Testti', date: '2026-03-01', label: 'X', lines: [], name: 'X', text: '1 X' };
      const res = await ({ POST: () => V.post(url, body), PUT: () => V.put(url, body), PATCH: () => V.patch(url, body), DELETE: () => V.del(url) })[w.method]();
      if (res.status === 403 && res.body && res.body.code === 'compta_lecture_seule') refused++; else assert(false, 'ÉCRITURE NON REFUSÉE : ' + w.method + ' ' + w.path + ' -> ' + res.status);
    }
    assert(refused === writes.length - 1 && refused >= 20, 'chaque route non-GET (' + refused + ') répond 403 compta_lecture_seule à l\'invité');
    assert(JSON.stringify((await O.get(q('journal?x=1' + rg))).body) + JSON.stringify((await O.get(q('clients'))).body) + JSON.stringify((await O.get(q('access'))).body) === before, 'aucune donnée du propriétaire modifiée par ces essais');
    // Corps sans activityId ou avec une autre activité : jamais d'écriture
    assert((await V.post('/api/compta/entries', { type: 'chg' })).status === 400, 'sans activityId : 400');
    assert((await V.post('/api/compta/entries', { activityId: B, type: 'chg' })).status === 403, 'écriture visant l\'activité B : 403');
    assert((await V.post('/api/compta/access/' + ok.body.id + '/revoke', { activityId: A })).status === 403, "l'invité ne peut pas révoquer");
    assert((await V.post('/api/compta/access', { activityId: A, viewer: 'Testv2' })).status === 403, "l'invité ne peut pas inviter");

    // Isolation : l'activité B du même propriétaire reste fermée ; un tiers aussi
    assert((await V.get(q('journal?x=1' + rg, B))).status === 403, "invité de A : activité B du même propriétaire en 403");
    assert((await v2.c.get(q('journal?x=1' + rg))).status === 403 && (await v2.c.get(q('access'))).status === 403, 'tiers sans accès : 403');
    assert((await V.get('/api/compta/journal?activityId=' + vw.activityId + rg)).status === 200, "ses propres livres restent les siens (séparés)");
    assert(!(await V.get('/api/compta/journal?activityId=' + vw.activityId + rg)).text.includes('Fournisseur Secret'), 'données séparées');

    // Export du profil (Loi 25) : propriétaire ET invité voient chacun leurs accès
    await O.post('/api/session/reauth', { password: PIN }); await V.post('/api/session/reauth', { password: PIN });
    const eo = (await O.get('/api/profile/export')).body.compta.acces, ev = (await V.get('/api/profile/export')).body.compta.acces;
    assert(eo.donnes.length === 1 && eo.donnes[0].viewer === 'Testvw' && eo.recus.length === 0, 'export du propriétaire : accès donnés');
    assert(ev.recus.length === 1 && ev.recus[0].owner === 'Testown' && ev.donnes.length === 0, "export de l'invité : accès reçus");

    // Révocation immédiate
    const list = (await O.get(q('access'))).body; assert(list.role === 'owner' && list.access.length === 1, 'propriétaire : liste des invités');
    assert((await v2.c.post('/api/compta/access/' + ok.body.id + '/revoke', { activityId: A })).status === 403, "un tiers ne révoque pas");
    assert((await O.post('/api/compta/access/999999/revoke', { activityId: A })).status === 404, 'accès inconnu : 404');
    assert((await O.post('/api/compta/access/' + ok.body.id + '/revoke', { activityId: A })).status === 200, 'révocation par le propriétaire');
    const after = await V.get(q('journal?x=1' + rg));
    assert(after.status === 403 && after.body.code === 'compta_off', 'révocation immédiate : le prochain appel de l\'invité = 403 compta_off');
    assert((await V.get('/api/compta-acces/mine')).body.length === 0, 'activité retirée de la liste de l\'invité');
    assert((await O.post('/api/compta/access/' + ok.body.id + '/revoke', { activityId: A })).status === 404, 'double révocation : 404');
    const l2 = (await O.get(q('access'))).body.access; assert(l2.length === 1 && l2[0].revokedAt, "l'historique est conservé (accès marqué retiré)");
    // Ré-invitation puis auto-retrait
    const re = await O.post('/api/compta/access', { activityId: A, viewer: 'Testvw' });
    assert(re.status === 201 && (await V.get(q('journal?x=1' + rg))).status === 200, 'ré-invitation après révocation : accès rétabli');
    assert((await O.post('/api/compta/access/leave', { activityId: A })).status === 404, "le propriétaire n'a pas d'accès à quitter");
    assert((await V.post('/api/compta/access/leave', { activityId: A, x: 1 })).status === 400, 'leave : champ inconnu refusé');
    assert((await V.post('/api/compta/access/leave', { activityId: A })).status === 200 && (await V.get(q('journal?x=1' + rg))).status === 403, "auto-retrait de l'invité : accès fermé aussitôt");
    // Propriétaire qui éteint la comptabilité : l'accès cesse aussi
    await O.post('/api/compta/access', { activityId: A, viewer: 'Testvw' });
    await O.put('/api/activities/' + A, { userId: own.id, comptaOn: false });
    assert((await V.get(q('journal?x=1' + rg))).status === 403 && (await V.get('/api/compta-acces/mine')).body.length === 0, 'comptabilité éteinte par le propriétaire : accès fermé');
    await O.put('/api/activities/' + A, { userId: own.id, comptaOn: true });
    assert((await V.get(q('journal?x=1' + rg))).status === 200, 'rallumée : l\'accès (non révoqué) reprend');

    // Suppression : le compte de l'invité efface ses lignes ; celui du propriétaire efface les siennes
    const d1 = await V.del('/api/profile/' + vw.id, { pin: PIN }); assert(d1.status === 200, 'suppression du compte invité : ' + d1.status);
    assert((await O.get(q('access'))).body.access.every((x) => x.viewer !== 'Testvw'), "lignes de l'invité effacées avec son compte (cascade)");
    await O.post('/api/compta/access', { activityId: A, viewer: 'Testv2' });
    assert((await v2.c.get('/api/compta-acces/mine')).body.length === 1, 'second invité en place');
    const d2 = await O.del('/api/profile/' + own.id, { pin: PIN }); assert(d2.status === 200, 'suppression du compte propriétaire : ' + d2.status);
    assert((await v2.c.get('/api/compta-acces/mine')).body.length === 0 && (await v2.c.get(q('journal?x=1' + rg))).status === 403, 'accès effacés avec le compte propriétaire (cascade)');
  } catch (e) { console.log('  FAIL exception : ' + (e && e.stack || e)); T.failed++; }
  finally { s.stop(); }
  console.log(T.failed ? '\n' + T.failed + ' échec(s)' : '\nTout est passé (' + T.passed + ')');
  process.exit(T.failed ? 1 : 0);
})();
