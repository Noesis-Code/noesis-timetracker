// Test fonctionnel HTTP : Team x Fils de messages (2 janv. 2027, étape 3) — option éteinte (403 option_off), fil de TÂCHE (assignée, co-assignés, chaîne de responsables, Direction) et fil d'INCIDENT (auteur et Direction),
// Visionneur, portée « - », plafonds (20 messages, 300 fils, 250 Ko), purge à 60 jours (temps injecté), injection par PUT, notification générique dédoublonnée, export, suppression de compte.
// Usage : node test/management-fils-test.js (serveur réel, données temporaires, aucun appel réseau).
const fs = require('fs');
const path = require('path');
const { startServer, makeCounter, newUser } = require('./fonctionnel-lib');
const T = makeCounter(); const assert = T.assert;

(async () => {
  const s = await startServer();
  try {
    process.env.NOESIS_DATA_DIR = s.dir;
    const db = require('../server/db');
    const mg = require('../server/lib/management');
    const N = require('../server/lib/managementnotif');
    const { deleteAccountData } = require('../server/lib/accountdeletion');
    const { buildUserExport } = require('../server/lib/dataexport');
    const merge = require('../public/js/management-merge.js');
    const ent = await newUser(s.base, 'fd', undefined, { accountType: 'entreprise' }), A = ent.activityId;
    const now = () => new Date().toISOString();
    const mk = async (tag) => {
      const u = await newUser(s.base, tag);
      db.prepare('INSERT INTO activity_members (activityId, userId, color, joinedAt, managementOn) VALUES (?, ?, ?, ?, 1)').run(A, u.id, '#888', now());
      db.prepare("INSERT OR REPLACE INTO member_scopes (activityId, userId, categoryKey, addedBy, addedAt) VALUES (?, ?, '-', NULL, ?)").run(A, u.id, now());
      return u;
    };
    const uR = await mk('fr'), uA = await mk('fa'), uB = await mk('fb'), uV = await mk('fv'), uR2 = await mk('fs'), uZ = await mk('fz'), uC = await mk('fc');
    const q = (id) => '/api/management?activityId=' + id;
    // Chef (n8, site s2, sans responsable) -> Marc (n1) -> Julie (n2) et Sam (n3) ; Rita (n6, site s2) -> Zoe (n5) ; Vic (n4, Visionneur).
    const baseDoc = (extra) => Object.assign({
      ENT: [{ id: 'e1', n: 'Boulangerie' }], SITES: { s1: { n: 'Centre', ent: 'e1' }, s2: { n: 'Banlieue', ent: 'e1' } }, VOC: { postes: ['Responsable', 'Vendeur'] },
      P: [{ id: 'n8', n: 'Chef', role: 'Responsable', site: 's2', boss: '', uid: uC.id }, { id: 'n1', n: 'Marc', role: 'Responsable', site: 's1', boss: 'n8', uid: uR.id },
        { id: 'n2', n: 'Julie', role: 'Vendeur', site: 's1', boss: 'n1', uid: uA.id }, { id: 'n3', n: 'Sam', role: 'Vendeur', site: 's1', boss: 'n1', uid: uB.id },
        { id: 'n4', n: 'Vic', role: 'Vendeur', site: 's1', boss: 'n1', uid: uV.id, ro: 'vis' },
        { id: 'n6', n: 'Rita', role: 'Responsable', site: 's2', boss: '', uid: uR2.id }, { id: 'n5', n: 'Zoe', role: 'Vendeur', site: 's2', boss: 'n6', uid: uZ.id }],
      T: [{ id: 1, l: 'Ouvrir', site: 's1', who: 'n2', st: 'todo' }, { id: 2, l: 'Livrer', site: 's1', who: 'n3', co: ['n2'], st: 'todo' }, { id: 3, l: 'Nettoyer', site: 's2', who: 'n5', st: 'todo' }, { id: 4, l: 'Inventaire', site: 's1', who: '', st: 'todo' }],
      PERM: { resp: { create: 1, check: 1, reassign: 1, validate: 1, obj: 1 }, act: { create: 1, check: 1, reassign: 0, validate: 0, obj: 0 }, vis: { create: 0, check: 1, reassign: 0, validate: 0, obj: 0 } },
      ESC: { grp: 1, lv: {} }, NOTIF: { on: {}, hrs: {} },
    }, extra || {});
    const ver = async () => (await ent.c.get(q(A))).body.version;
    const putDoc = async (doc) => ent.c.put('/api/management', { activityId: A, doc, baseVersion: await ver() });
    const op = (u, body) => u.c.post('/api/management/op', Object.assign({ activityId: A }, body));
    const view = async (u) => (await u.c.get(q(A))).body.doc;
    const nk = async (u, k) => ((await view(u)).NOTES || {})[k] || [];
    const stored = () => mg.get(ent.id, A).doc;
    const raw = (fn) => { const d = stored(); fn(d); db.prepare('UPDATE management_act_docs SET doc = ?, version = version + 1 WHERE userId = ? AND activityId = ?').run(JSON.stringify(d), ent.id, A); };
    assert((await putDoc(baseDoc())).status === 200, 'document de départ enregistré (option éteinte par défaut)');

    // ---- A. Option éteinte ----
    let r = await op(uA, { op: 'incident.add', txt: 'Le four est en panne', tk: 1 });
    const incId = r.body.doc.INC[0].id;
    assert(r.status === 200 && /^[\w-]{1,40}$/.test('inc-' + incId), 'incident de Julie créé (clé de fil valide)');
    r = await op(uA, { op: 'task.note', id: 1, txt: 'Note avant les fils' });
    assert(r.status === 200, 'la note existante fonctionne, option éteinte');
    for (const [u, nm] of [[uA, 'Acteur'], [uR, 'Responsable'], [ent, 'Direction'], [uV, 'Visionneur']]) {
      const a1 = await op(u, { op: 'fil.add', id: 1, txt: 'x' }), a2 = await op(u, { op: 'fil.add', inc: incId, txt: 'x' });
      assert(nm === 'Visionneur' ? a1.status === 403 && a2.status === 403 : a1.status === 403 && a1.body.code === 'option_off' && a2.status === 403 && a2.body.code === 'option_off', 'option éteinte : fil.add ' + nm + ' refusé (' + a1.status + ')');
    }
    assert((await op(ent, { op: 'fil.del', id: 1, nid: 'x' })).body.code === 'option_off', 'option éteinte : fil.del 403 option_off');
    assert(!('inc-' + incId in ((await view(ent)).NOTES || {})), 'option éteinte : aucun fil d’incident');
    assert((await nk(uA, '1')).length === 1 && (await nk(uB, '1')).length === 0 && !Object.keys((await view(uA)).NOTES).some((k) => k.startsWith('inc-')), 'option éteinte : règle des notes inchangée (l’auteur voit la sienne, un autre Acteur aucune)');

    // ---- B. Activation par la Direction ----
    for (const bad of [{ fils: 2 }, { fils: true }, { fils: '1' }]) assert((await putDoc(baseDoc({ OPT: bad }))).status === 400, 'OPT invalide refusée : ' + JSON.stringify(bad));
    assert((await uR.c.put('/api/management', { activityId: A, doc: baseDoc({ OPT: { fils: 1 } }), baseVersion: await ver() })).status === 403, 'un Responsable ne modifie pas les options');
    assert((await putDoc(baseDoc({ OPT: { fils: 1 } }))).status === 200 && (await view(ent)).OPT.fils === 1, 'OPT { fils: 1 } acceptée (Direction)');
    assert((await nk(uA, '1')).length === 1, 'les notes déjà posées deviennent les premiers messages du fil');

    // ---- C. Fil de TÂCHE ----
    r = await op(uA, { op: 'fil.add', id: 1, txt: 'Je commence à 7 h' });
    assert(r.status === 200 && r.body.doc.NOTES['1'].length === 2, 'Julie (assignée) écrit dans le fil de sa tâche');
    const seen = async (k) => { const o = {}; for (const [n, u] of [['Julie', uA], ['Sam', uB], ['Marc', uR], ['Chef', uC], ['Rita', uR2], ['Zoe', uZ], ['Vic', uV], ['Dir', ent]]) o[n] = (await nk(u, k)).length; return o; };
    let sv = await seen('1');
    assert(sv.Julie === 2 && sv.Marc === 2 && sv.Chef === 2 && sv.Dir === 2, 'fil de tâche : l’assignée, sa chaîne de responsables (Marc, Chef) et la Direction le lisent en entier');
    assert(sv.Sam === 0 && sv.Rita === 0 && sv.Zoe === 0 && sv.Vic === 0, 'fil de tâche : un autre Acteur, un responsable hors chaîne, un autre site et le Visionneur ne le voient pas');
    for (const [u, nm] of [[uB, 'autre Acteur'], [uR2, 'responsable hors chaîne'], [uZ, 'autre site'], [uV, 'Visionneur']]) assert((await op(u, { op: 'fil.add', id: 1, txt: 'intrus' })).status === 403, 'fil de tâche : écriture refusée (' + nm + ')');
    assert((await op(uR, { op: 'fil.add', id: 1, txt: 'Merci Julie' })).status === 200 && (await op(uC, { op: 'fil.add', id: 1, txt: 'Bien reçu' })).status === 200 && (await op(ent, { op: 'fil.add', id: 1, txt: 'Parfait' })).status === 200, 'la chaîne (Marc, Chef) et la Direction écrivent');
    const vj = (await nk(uA, '1')), chefMsg = vj.find((m) => m.txt === 'Bien reçu');
    assert(vj.length === 5 && chefMsg && chefMsg.n === 'Chef' && vj.find((m) => m.txt === 'Parfait').who === '', 'Julie lit tout le fil, y compris le message d’un responsable hors de son site (nom joint) et celui de la Direction');
    assert(!JSON.stringify(await view(uA)).includes(uC.id) && !JSON.stringify(await view(uA)).includes(uR.id), 'aucun identifiant de compte dans la vue');
    // co-assigné
    assert((await op(uB, { op: 'fil.add', id: 2, txt: 'Livraison à 10 h' })).status === 200 && (await op(uA, { op: 'fil.add', id: 2, txt: 'Je viens aider' })).status === 200, 'tâche partagée : l’assigné et le co-assigné écrivent');
    sv = await seen('2');
    assert(sv.Julie === 2 && sv.Sam === 2 && sv.Marc === 2 && sv.Chef === 2 && sv.Dir === 2 && sv.Rita === 0 && sv.Zoe === 0 && sv.Vic === 0, 'tâche partagée : le co-assigné lit le message de l’assigné (et inversement), pas les autres');
    // tâche sans personne, autre site
    assert((await op(uR, { op: 'fil.add', id: 4, txt: 'Qui s’en charge ?' })).status === 403 && (await op(uA, { op: 'fil.add', id: 4, txt: 'x' })).status === 403 && (await op(ent, { op: 'fil.add', id: 4, txt: 'Je m’en occupe' })).status === 200, 'tâche sans personne : seule la Direction écrit');
    assert((await op(uR, { op: 'fil.add', id: 3, txt: 'x' })).status === 403 && (await op(uR2, { op: 'fil.add', id: 3, txt: 'Rita écrit' })).status === 200, 'responsable : seulement les fils de sa chaîne');
    assert((await op(ent, { op: 'fil.add', id: 99, txt: 'x' })).status === 404 && (await op(ent, { op: 'fil.add', id: 'inc-zzz', txt: 'x' })).status === 400, 'tâche inconnue 404 ; clé d’incident donnée comme tâche 400');
    assert((await op(uA, { op: 'fil.add', id: 1, txt: '   ' })).status === 400 && (await op(uA, { op: 'fil.add', id: 1, txt: 'a'.repeat(501) })).status === 400, 'message vide ou trop long refusé');
    // suppression
    const mine = (await nk(uA, '1')).find((m) => m.txt === 'Je commence à 7 h');
    assert((await op(uB, { op: 'fil.del', id: 1, nid: mine.id })).status === 403 && (await op(uR, { op: 'fil.del', id: 1, nid: mine.id })).status === 403, 'supprimer le message d’autrui : refusé (même le responsable)');
    assert((await op(uA, { op: 'fil.del', id: 1, nid: mine.id })).status === 200 && (await nk(uA, '1')).every((m) => m.id !== mine.id), 'l’auteur supprime son message');
    const chefM = (await nk(ent, '1')).find((m) => m.txt === 'Bien reçu');
    assert((await op(ent, { op: 'fil.del', id: 1, nid: chefM.id })).status === 200, 'la Direction supprime un message');

    // ---- D. Fil d'INCIDENT : auteur et Direction seulement ----
    r = await op(uA, { op: 'fil.add', inc: incId, txt: 'Le technicien vient demain ?' });
    assert(r.status === 200 && r.body.doc.NOTES['inc-' + incId].length === 1, 'Julie (auteur) écrit dans le fil de son incident');
    assert((await op(ent, { op: 'fil.add', inc: incId, txt: 'Oui, à 9 h' })).status === 200, 'la Direction répond');
    const ik = 'inc-' + incId;
    for (const [u, nm] of [[uR, 'Marc, sa chaîne de responsables'], [uC, 'Chef'], [uB, 'Sam'], [uV, 'Vic (Visionneur)'], [uR2, 'Rita']]) {
      assert((await nk(u, ik)).length === 0 && (await op(u, { op: 'fil.add', inc: incId, txt: 'intrus' })).status === 403, 'fil d’incident : ni lu ni écrit par ' + nm);
    }
    assert((await nk(uA, ik)).length === 2 && (await nk(ent, ik)).length === 2, 'fil d’incident : Julie et la Direction lisent les deux messages');
    assert((await op(ent, { op: 'fil.add', inc: 'inconnu', txt: 'x' })).status === 404, 'incident inconnu : 404');
    assert((await op(uA, { op: 'fil.del', inc: incId, nid: (await nk(uA, ik))[1].id })).status === 403, 'l’auteur ne supprime pas le message de la Direction');
    assert(!Object.keys((await view(uR)).NOTES).some((k) => k.startsWith('inc-')) && !(await view(uR)).INC.length, 'la chaîne de responsables ne reçoit ni le fil ni l’incident');

    // ---- E. Portée « - » : fiche seule, sans « Management » allumé pour elle ----
    db.prepare('UPDATE activity_members SET managementOn = 0 WHERE activityId = ? AND userId = ?').run(A, uB.id);
    assert((await op(uB, { op: 'fil.add', id: 2, txt: 'Depuis ma fiche' })).status === 200 && (await nk(uB, '2')).some((m) => m.txt === 'Depuis ma fiche'), 'portée « - » : écrit et lit ses fils par /management/op');
    db.prepare('UPDATE activity_members SET managementOn = 1 WHERE activityId = ? AND userId = ?').run(A, uB.id);

    // ---- F. Injection par PUT : NOTES et INC viennent du serveur ----
    const before = JSON.stringify(stored().NOTES);
    const forged = baseDoc({ OPT: { fils: 1 }, NOTES: { 1: [{ id: 'nx', who: '', txt: 'faux', at: now() }], 'inc-zzz': [{ id: 'ny', who: '', txt: 'faux', at: now() }] }, INC: [{ id: 'zzz', who: 'n2', txt: 'faux', at: now(), st: 'open' }] });
    assert((await putDoc(forged)).status === 200 && JSON.stringify(stored().NOTES) === before && !stored().INC.some((x) => x.id === 'zzz'), 'PUT de la Direction : NOTES et INC ne sont ni injectés ni effacés');
    assert((await putDoc(baseDoc({ OPT: { fils: 1 }, T: [{ id: 2, l: 'Livrer', site: 's1', who: 'n3', co: ['n2'], st: 'todo' }] }))).status === 200 && !('1' in stored().NOTES) && '2' in stored().NOTES, 'une tâche retirée emporte son fil');
    await putDoc(baseDoc({ OPT: { fils: 1 } })); // remet les quatre tâches (le fil de la tâche 1 est perdu : refait plus bas)

    // ---- G. Plafonds ----
    for (let i = 0; i < 25; i++) { const x = await op(uA, { op: 'fil.add', id: 1, txt: 'm' + i }); if (x.status !== 200) break; }
    assert((await nk(uA, '1')).length === 20 && (await op(uA, { op: 'fil.add', id: 1, txt: 'de trop' })).status === 400, '20 messages au plus par fil');
    const fill = (keys, msgs, len) => raw((d) => { d.NOTES = {}; for (let i = 0; i < keys; i++) d.NOTES['k' + i] = Array.from({ length: msgs }, (_, j) => ({ id: 'm' + i + '_' + j, who: '', n: 'Direction', txt: 'z'.repeat(len), at: now() })); d.T = (d.T || []).concat(Array.from({ length: keys }, (_, i) => ({ id: 'k' + i, l: 'T' + i, site: 's1', who: 'n2', st: 'todo' })).filter((t) => !d.T.some((x) => x.id === t.id))); });
    fill(300, 1, 5);
    const r300 = await op(ent, { op: 'fil.add', id: 1, txt: '301e fil' });
    assert(r300.status === 400 && /fils/.test(r300.body.error), '300 fils au plus : le 301e est refusé');
    assert((await op(ent, { op: 'fil.add', id: 'k5', txt: 'dans un fil existant' })).status === 200, 'un fil déjà ouvert accepte un message au plafond de fils');
    fill(26, 20, 500);
    assert(Buffer.byteLength(JSON.stringify(stored().NOTES), 'utf8') >= 250 * 1024, 'jeu d’essai : plus de 250 Ko de messages');
    const rB = await op(ent, { op: 'fil.add', id: 1, txt: 'trop lourd' });
    assert(rB.status === 400 && /taille/.test(rB.body.error), '250 Ko au total : message refusé');
    assert((await op(ent, { op: 'task.note', id: 1, txt: 'par la note' })).status === 400, 'la note (même liste) suit les mêmes plafonds, option allumée');
    raw((d) => { d.NOTES = {}; d.T = d.T.filter((t) => typeof t.id === 'number'); });

    // ---- H. Purge 60 jours après la clôture (temps injecté) ----
    const ref = new Date('2027-03-01T12:00:00.000Z'), ago = (days, min) => new Date(ref.getTime() - days * 864e5 - (min || 0) * 6e4).toISOString();
    raw((d) => {
      d.NOTES = {}; const add = (k) => { d.NOTES[k] = [{ id: 'p' + k, who: '', n: 'Direction', txt: 'm', at: now() }]; };
      d.T.find((t) => t.id === 1).st = 'done'; d.T.find((t) => t.id === 1).doneAt = ago(61);
      d.T.find((t) => t.id === 2).st = 'done'; d.T.find((t) => t.id === 2).doneAt = ago(60, -1); // 59 j 23 h 59
      d.T.find((t) => t.id === 3).st = 'done'; d.T.find((t) => t.id === 3).doneAt = ago(60); // exactement 60 j
      add('1'); add('2'); add('3'); add('4');
      d.INC = [{ id: 'iold', who: 'n2', txt: 'vieux', at: ago(90), st: 'done', doneAt: ago(75) }, { id: 'inew', who: 'n2', txt: 'récent', at: ago(10), st: 'done', doneAt: ago(10) }, { id: 'iopen', who: 'n2', txt: 'ouvert', at: ago(90), st: 'open' }];
      add('inc-iold'); add('inc-inew'); add('inc-iopen');
    });
    const v0 = mg.get(ent.id, A).version;
    const setFils = (v) => db.prepare('UPDATE management_act_docs SET doc = ? WHERE userId = ? AND activityId = ?').run(JSON.stringify(Object.assign(JSON.parse(db.prepare('SELECT doc FROM management_act_docs WHERE userId = ? AND activityId = ?').get(ent.id, A).doc), { OPT: { fils: v } })), ent.id, A);
    setFils(0);
    assert(mg.purgeFils(ref) === 0 && Object.keys(stored().NOTES).length === 7, 'purge : option éteinte, aucune note n’est supprimée');
    setFils(1);
    assert(mg.purgeFils(ref) === 3, 'purge : trois fils supprimés (tâche close à 61 j, tâche close à 60 j pile, incident réglé à 75 j)');
    const left = Object.keys(stored().NOTES).sort();
    assert(left.join() === '2,4,inc-inew,inc-iopen', 'purge : restent la tâche close à 59 j 23 h 59, la tâche ouverte, l’incident réglé depuis 10 j et l’incident ouvert (' + left.join() + ')');
    assert(mg.purgeFils(ref) === 0 && mg.get(ent.id, A).version === v0 + 1, 'purge idempotente ; le document est versionné une seule fois');
    assert(mg.purgeFils(new Date(ref.getTime() + 2 * 864e5)) === 1 && !('2' in stored().NOTES), 'deux jours plus tard : le fil de la tâche 2 part à son tour');
    raw((d) => { d.T.find((t) => t.id === 4).st = 'done'; d.T.find((t) => t.id === 4).doneAt = new Date(Date.now() - 61 * 864e5).toISOString(); });
    const prevOff = process.env.NOESIS_MANAGEMENT_NOTIF; process.env.NOESIS_MANAGEMENT_NOTIF = '0';
    N.startManagementNotif();
    if (prevOff === undefined) delete process.env.NOESIS_MANAGEMENT_NOTIF; else process.env.NOESIS_MANAGEMENT_NOTIF = prevOff;
    assert(!('4' in stored().NOTES), 'démarrage : la purge des fils tourne même avec NOESIS_MANAGEMENT_NOTIF=0');
    const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'lib', 'managementnotif.js'), 'utf8');
    assert(/function startManagementNotif\(\) \{\s*try \{ mg\.purgePointages[^\n]*\n\s*try \{ mg\.purgeFils[^\n]*\n\s*if \(process\.env\.NOESIS_MANAGEMENT_NOTIF === '0'/.test(src), 'source : purgeFils précède le test NOESIS_MANAGEMENT_NOTIF=0');
    assert(/const tick = \(\) => \{ try \{ mg\.purgePointages[^\n]*?try \{ mg\.purgeFils\(\);[^\n]*?try \{ mg\.runRecurring/.test(src), 'source : purgeFils en tête de tick, avant le balayage');
    await putDoc(baseDoc({ OPT: { fils: 1 } })); // tâches remises à l'état de départ

    // ---- I. Notification générique, dédoublonnée ----
    const calls = [], send = (u, t, dt) => calls.push({ u, t, dt });
    const changed = async (fn, actor) => { const b = stored(); await fn(); N.onChange(A, b, stored(), actor.id, send); return calls.splice(0); };
    const set = (x) => new Set(x.length ? x[0].u : []);
    let c = await changed(() => op(uA, { op: 'fil.add', id: 1, txt: 'Bonjour secret' }), uA);
    assert(c.length === 1 && c[0].t === 'thread' && c[0].dt.taskId === 1, 'message de tâche : une notification « thread » avec le numéro de tâche');
    const sc = set(c);
    assert(sc.has(uR.id) && sc.has(uC.id) && sc.has(ent.id) && !sc.has(uA.id) && !sc.has(uB.id) && !sc.has(uR2.id) && !sc.has(uV.id) && !sc.has(uZ.id), 'destinataires : chaîne de responsables et Direction ; ni l’auteur, ni un autre Acteur, ni le Visionneur, ni un autre site');
    const dj = JSON.stringify(c[0].dt);
    assert(!/Julie|Ouvrir|secret|Bonjour/.test(dj) && Object.keys(c[0].dt).sort().join() === 'activityId,activityName,key,taskId', 'données de la notification : ni nom, ni titre de tâche, ni contenu');
    const b2 = stored(); N.onChange(A, b2, b2, uA.id, send);
    assert(calls.length === 0, 'aucun nouveau message : rien');
    const lastAt = stored().NOTES['1'].slice(-1)[0].id;
    const bx = JSON.parse(JSON.stringify(stored())); bx.NOTES['1'] = bx.NOTES['1'].filter((m) => m.id !== lastAt);
    N.onChange(A, bx, stored(), uA.id, send);
    assert(calls.length === 0 && db.prepare("SELECT COUNT(*) n FROM management_notif_log WHERE activityId = ? AND dedupKey = ?").get(A, 'fil:1:' + lastAt).n === 1, 'même message rejoué : dédoublonné par management_notif_log');
    calls.length = 0;
    c = await changed(() => op(uB, { op: 'fil.add', id: 2, txt: 'Coucou' }), uB);
    const s2 = set(c);
    assert(c.length === 1 && s2.has(uA.id) && s2.has(uR.id) && s2.has(uC.id) && s2.has(ent.id) && !s2.has(uB.id) && !s2.has(uR2.id), 'tâche partagée : le co-assigné est prévenu');
    c = await changed(() => op(uA, { op: 'incident.add', txt: 'Fuite' }), uA); calls.length = 0;
    const inc2 = stored().INC.find((x) => x.txt === 'Fuite').id;
    c = await changed(() => op(uA, { op: 'fil.add', inc: inc2, txt: 'Détail confidentiel' }), uA);
    assert(c.length === 1 && c[0].dt.incId === inc2 && set(c).size === 1 && set(c).has(ent.id) && !JSON.stringify(c[0].dt).includes('confidentiel'), 'message d’incident par l’auteur : la Direction seulement (ni la chaîne, ni le contenu)');
    c = await changed(() => op(ent, { op: 'fil.add', inc: inc2, txt: 'Reçu' }), ent);
    assert(c.length === 1 && set(c).size === 1 && set(c).has(uA.id), 'réponse de la Direction : l’auteur de l’incident seulement');
    c = await changed(() => op(ent, { op: 'fil.add', id: 4, txt: 'Sans personne' }), ent);
    assert(c.length === 0, 'tâche sans personne écrite par la Direction : personne d’autre à prévenir');
    db.prepare('UPDATE activity_members SET notifyEnabled = 0 WHERE activityId = ? AND userId = ?').run(A, uR.id);
    c = await changed(() => op(uA, { op: 'fil.add', id: 1, txt: 'Autre' }), uA);
    assert(!set(c).has(uR.id) && set(c).has(uC.id), 'notifications de l’activité refusées par la personne : rien pour elle');
    db.prepare('UPDATE activity_members SET notifyEnabled = 1 WHERE activityId = ? AND userId = ?').run(A, uR.id);
    const pushSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'lib', 'push.js'), 'utf8'), appSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    assert(/thread: \(\) => 'Un nouveau message est arrivé dans un fil\.'/.test(pushSrc) && /'&taskId=' \+ data\.taskId/.test(pushSrc) && /'&incId=' \+ data\.incId/.test(pushSrc) && /'thread'\];/.test(pushSrc), 'push.js : texte générique au vouvoiement et adresse &taskId / &incId');
    assert(/notifIdParam\(params, 'taskId'\)/.test(appSrc) && /notifIdParam\(params, 'incId'\)/.test(appSrc), 'app.js : &taskId / &incId transmis au module');

    // ---- J. Option éteinte après coup ----
    assert((await putDoc(baseDoc({ OPT: { fils: 0 } }))).status === 200, 'la Direction éteint l’option');
    assert(!Object.keys((await view(uA)).NOTES).some((k) => k.startsWith('inc-')) && (await op(uA, { op: 'fil.add', id: 1, txt: 'x' })).body.code === 'option_off', 'option éteinte : plus de fil d’incident dans la vue, écriture refusée');
    c = await changed(() => op(uA, { op: 'task.note', id: 1, txt: 'Note simple' }), uA);
    assert(c.length === 0, 'option éteinte : une note n’envoie aucune notification de fil');
    assert((await nk(uA, '2')).length === 0 && (await nk(uB, '2')).length === 1, 'option éteinte : un co-assigné revient à la règle des notes (il ne lit pas celles des autres)');
    assert(inChainOk(mg), 'inChain : un responsable est dans la chaîne, pas un pair');
    await putDoc(baseDoc({ OPT: { fils: 1 } }));

    // ---- K. Fusion 409 (management-merge.js) : les messages viennent du serveur, aucun n'est écrasé ----
    const mgd = merge.mergeOwned({ P: [], T: [], NOTES: { 1: [{ id: 'old' }] } }, { P: [], T: [], NOTES: { 1: [{ id: 'old' }, { id: 'autrui' }], 'inc-i1': [{ id: 'z' }] } }, null);
    assert(mgd.NOTES['1'].length === 2 && mgd.NOTES['1'][1].id === 'autrui' && mgd.NOTES['inc-i1'], 'fusion : les messages d’autrui du serveur sont repris tels quels');
    assert(!('NOTES' in merge.mergeOwned({ P: [], T: [], NOTES: { 1: [{ id: 'old' }] } }, { P: [], T: [] }, null)), 'fusion : un fil local sans équivalent serveur est retiré (purge)');

    // ---- L. Export et suppression de compte ----
    const exA = buildUserExport(uA.id), fiche = exA.managementFiche.find((x) => x.activityId === A);
    assert(fiche && fiche.notes.some((n) => n.tk === '1' && n.txt === 'Bonjour secret') && fiche.notes.some((n) => n.tk === 'inc-' + inc2 && /confidentiel/.test(n.txt)), 'export de l’employé : ses messages de fil (tâche et incident) y figurent');
    assert(!fiche.notes.some((n) => n.txt === 'Coucou'), 'export de l’employé : pas les messages d’autrui');
    const exD = buildUserExport(ent.id).management.find((x) => x.activityId === A);
    assert(exD && exD.doc.NOTES && exD.doc.NOTES['inc-' + inc2].length === 2 && exD.doc.NOTES['1'].length >= 1, 'export de la Direction : tous les fils sont dans le document');
    deleteAccountData(db.prepare('SELECT * FROM users WHERE id = ?').get(uA.id));
    const after = stored();
    assert(after.P.some((x) => x.id === 'n2' && x.ancien) && !JSON.stringify(after).includes(uA.id), 'suppression du compte : fiche « ancien employé », aucun identifiant de compte dans le document');
    assert(after.NOTES['1'].some((m) => m.who === 'n2') && (await nk(ent, 'inc-' + inc2)).some((m) => m.who === 'n2'), 'ses messages restent attribués à la fiche de l’ancien employé (comme ses notes), lisibles par la Direction');
    assert((await nk(uB, '2')).some((m) => m.txt === 'Coucou'), 'le fil partagé reste lisible par les autres participants');
    assert(!(await view(uR2)).NOTES['1'] && (await nk(uR, '1')).length >= 1, 'après la suppression, la visibilité reste la même pour les autres');
  } catch (e) {
    T.failed++; console.log('  FAIL exception : ' + (e && e.stack || e));
  } finally {
    s.stop();
  }
  console.log(`${T.passed} ok, ${T.failed} échec(s)`);
  process.exit(T.failed ? 1 : 0);

  function inChainOk(mg) {
    const doc = { P: [{ id: 'a', boss: '' }, { id: 'b', boss: 'a' }, { id: 'c', boss: 'b' }, { id: 'd', boss: '' }] };
    const P = doc.P, g = (id) => P.find((x) => x.id === id);
    return mg.inChain(doc, g('a'), g('c')) && mg.inChain(doc, g('b'), g('c')) && !mg.inChain(doc, g('d'), g('c')) && !mg.inChain(doc, g('c'), g('a')) && !mg.inChain(doc, g('c'), g('c'));
  }
})();
