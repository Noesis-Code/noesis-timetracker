/* Module « Management » (déc. 2026, maquette interactive v9 validée) : pilotage d'une entreprise ou d'un groupe d'entreprises (sites, équipes, tâches, validations,
 * objectifs, planning, formation, escalade, journal). Volet #tab-management.
 * Activation (16 déc. 2026, Gaspard) : « Management » s'allume PAR ACTIVITÉ (fiche de l'activité, Avancé ; activities.managementOn), comme Comptabilité. Aucun volet dans la barre : une pilule en haut
 * de l'onglet Communauté ouvre le module (« Communauté » pour en sortir). Plusieurs activités allumées : puce « Tous ▾ » DANS le module seulement (Tous = résumé par activité ; sinon une activité à la fois).
 * Persistance : UN document par activité, GET/PUT /api/management?activityId= (server/routes/management.js) ; PUT débattu (800 ms), version de base, 409 = « modifié ailleurs ».
 * Données du personnel confidentielles (Loi 25) : appels fetch directs, aucune copie hors ligne (ni localStorage ni cache), rien en console.
 * Rôles réels (25 déc. 2026) : le serveur renvoie `me` (Direction, Responsable, Acteur, Visionneur) ; hors Direction, vue filtrée, aucune écriture du document complet (PUT réservé à la Direction), tout passe par POST /api/management/op. Invitation par lien : fiche employé (Direction), arrivée par /?mgmtInvite=.
 * Mise en page : css/management.css (jetons seulement) ; composants partagés : .cmpClose, .cmpSeg, .cmpSubTabs, .cmpAdd, .btn, .tasksPopRow, TMT.ui.confirm. */
(function () {
  'use strict';
  var root = document.getElementById('tab-management');
  if (!root) return;
  var TMT = window.TMT = window.TMT || {};
  var G = 'var(--good-text)', O = 'var(--partial)', R = 'var(--danger)'; // R12 : vert / jaune / rouge, aucune autre couleur d'état
  var DAY_MS = 864e5;

  // ---------- données (document du compte) ----------
  var SITES, ENT, HIST, P, T, OB, PERM, VOC, CERT, ESC, PLAN, NOTIF, BIL, LOG, ABS, THR, THL, PROD, REC = [], INC = [], NOTES = {}, RJH = [], CONG = [], ABSC = {}, OPT = {}, TM = {}, OBJ = {}, CH = null, PT = null, HER = ''; // OPT : options de la Direction (chrono) ; TM, OBJ, CH : totaux et chrono en cours calculés par le serveur (jamais enregistrés) ; HER : héritier du module (uid d'un compte relié)
  var DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'], PC = { M: 'Matin, 6 h à 14 h', S: 'Soir, 12 h à 20 h', R: 'Repos', C: 'Congé' };
  var MAX_LOG = 500; // entrées du journal conservées (les plus anciennes sont purgées au-delà)
  var NT = ['Alerte urgente', 'Validation à faire', 'Résumé de fin de journée', 'Certificat à renouveler', 'Incident remonté à la direction'], NR = ['Direction', 'Responsable', 'Acteur'];
  var PL = { create: 'Créer des tâches', check: 'Cocher les tâches', reassign: 'Réassigner', validate: 'Valider les tâches', obj: 'Voir les objectifs' };
  var LEG = { bag: 1.6, cro: 1.4, lev: 5.5, ecl: 3.2 }; // prix des anciens bilans d'exemple (lecture seule : ils gardent leur total)
  var MOT = ['Procédure critique', 'Contrôle qualité', 'Audit en cours'], FIN = ['Sans fin', 'Jusqu’à dimanche', 'Jusqu’à la fin du mois'];
  var VL = { auto: 'Automatique', resp: 'Responsable', dir: 'Direction' }, VN = { auto: 'resp', resp: 'dir', dir: 'auto' };
  var RK = { 'Tous': 1, 'Responsables': 2, 'Direction': 3 }, NX = { 'Tous': 'Responsables', 'Responsables': 'Direction', 'Direction': 'Tous' };

  // Document vide valide : un compte réel ne reçoit jamais de données d'exemple (déc. 2026).
  function defVoc() { return { lv: [{ n: 'Groupe', h: 'Regroupe plusieurs entreprises' }, { n: 'Entreprise', h: 'Une activité, une direction' }, { n: 'Site', h: 'Là où l’équipe travaille' }, { n: 'Équipe', h: 'Les personnes d’un site' }], postes: [], sec: [] }; }
  function defThl() { return [{ n: 'Dès le retard', h: 0 }, { n: 'Après 1 h de retard', h: 1 }, { n: 'Après 2 h de retard', h: 2 }]; }
  function emptyDoc() {
    return {
      v: 1, SITES: {}, ENT: [], HIST: {}, P: [], T: [], OB: [],
      PERM: { resp: { create: 1, check: 1, reassign: 1, validate: 1, obj: 1 }, act: { create: 1, check: 1, reassign: 0, validate: 0, obj: 0 }, vis: { create: 0, check: 1, reassign: 0, validate: 0, obj: 0 } },
      VOC: defVoc(), CERT: [], ESC: { grp: 1, lv: {} }, PLAN: {}, NOTIF: { on: {}, hrs: {} }, BIL: {}, PROD: [], REC: [], ABS: {}, THR: 0, THL: defThl(), LOG: []
    };
  }
  // Un ancien document d'exemple (drapeau seed) est lu comme vide.
  function isEmpty() { return !P.length && !ENT.length && !T.length && !Object.keys(SITES).length; }
  function uniq(a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }); }
  function setDoc(d) { // droits (PERM) : les clés absentes (vue filtrée, ancien document) prennent la valeur par défaut
    SITES = d.SITES; ENT = d.ENT; HIST = d.HIST; P = d.P; T = d.T; OB = d.OB; PERM = Object.assign({}, emptyDoc().PERM, d.PERM || {}); CERT = (d.CERT || []).map(function (c) { return Object.assign({ freq: 0 }, c); }); PLAN = d.PLAN; BIL = d.BIL; PROD = Array.isArray(d.PROD) ? d.PROD : []; REC = Array.isArray(d.REC) ? d.REC : []; LOG = Array.isArray(d.LOG) ? d.LOG : []; INC = Array.isArray(d.INC) ? d.INC : []; NOTES = d.NOTES && typeof d.NOTES === 'object' && !Array.isArray(d.NOTES) ? d.NOTES : {}; RJH = Array.isArray(d.RJ) ? d.RJ : []; CONG = Array.isArray(d.CONG) ? d.CONG : []; ABSC = d.ABSC && typeof d.ABSC === 'object' ? d.ABSC : {}; OPT = d.OPT && typeof d.OPT === 'object' && !Array.isArray(d.OPT) ? d.OPT : {}; TM = d.TM && typeof d.TM === 'object' ? d.TM : {}; OBJ = d.OBJ && typeof d.OBJ === 'object' ? d.OBJ : {}; CH = d.CH && typeof d.CH === 'object' ? d.CH : null; PT = d.PT && typeof d.PT === 'object' && Array.isArray(d.PT.rows) ? d.PT : null; ABS = d.ABS || {}; HER = typeof d.heritier === 'string' ? d.heritier : '';
    VOC = d.VOC && typeof d.VOC === 'object' ? d.VOC : defVoc();
    if (!Array.isArray(VOC.lv)) VOC.lv = defVoc().lv;
    if (!Array.isArray(VOC.postes)) VOC.postes = uniq(P.map(function (x) { return x.role; }));
    if (!Array.isArray(VOC.sec)) VOC.sec = uniq(T.map(function (x) { return x.sec; }));
    P.forEach(function (x) { if (x.role && VOC.postes.indexOf(x.role) === -1) VOC.postes.push(x.role); }); // aucun poste orphelin
    ESC = d.ESC && typeof d.ESC === 'object' ? d.ESC : {}; if (!ESC.lv || typeof ESC.lv !== 'object') ESC.lv = {}; if (ESC.grp === undefined) ESC.grp = 1;
    NOTIF = d.NOTIF && typeof d.NOTIF === 'object' ? d.NOTIF : { on: {} }; if (!NOTIF.on) NOTIF.on = {};
    if (!NOTIF.hrs) { NOTIF.hrs = {}; var m = /^(\d{1,2}) h$/.exec(NOTIF.hour || ''); if (m) NOTIF.hrs[2] = ('0' + m[1]).slice(-2) + ':00'; } delete NOTIF.hour;
    THL = Array.isArray(d.THL) && d.THL.length ? d.THL : defThl(); THR = Math.min(Math.max(+d.THR || 0, 0), THL.length - 1);
  }
  function docOut() { return { v: 1, SITES: SITES, ENT: ENT, HIST: HIST, P: P, T: T, OB: OB, PERM: PERM, VOC: VOC, CERT: CERT, ESC: ESC, PLAN: PLAN, NOTIF: NOTIF, BIL: BIL, PROD: PROD, REC: REC, LOG: LOG.slice(0, MAX_LOG), ABS: ABS, THR: THR, THL: THL, OPT: OPT, heritier: HER }; }

  // ---------- réseau : chargement, enregistrement débattu ----------
  var NET = { loaded: false, loading: false, error: '', version: 0, saved: '', timer: null, saving: false, again: false, note: '', act: null, me: null, invites: [], links: {}, retry: false }; // me : rôle réel (serveur) ; invites : liens en attente (Direction) ; links : URL montrée à la création seulement
  function REAL() { return !!NET.me && NET.me.role !== 'dir'; } // employé relié (Responsable, Acteur, Visionneur) : vue filtrée, écritures par opérations ciblées
  // Activités qui ont allumé « Management » (cache des activités de app.js) ; ACT.cur = id de l'activité affichée, ou 'all' (« Tous », résumé) quand il y en a plusieurs.
  var ACT = { cur: null, open: false, sums: {}, sumsBusy: false };
  function acts() { return ((TMT.getAllActivities ? TMT.getAllActivities() : TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a && a.managementOn === true; }); }
  function hasAny() { return acts().length > 0; }
  function ensureCur() {
    var l = acts();
    if (!l.length) { ACT.cur = null; return; }
    if (l.length === 1) { ACT.cur = l[0].id; return; }
    if (ACT.cur !== 'all' && !l.some(function (a) { return a.id === ACT.cur; })) ACT.cur = 'all';
  }
  function req(method, body, keep, act) {
    var o = { method: method, credentials: 'same-origin', cache: 'no-store', headers: {} };
    if (keep) o.keepalive = true;
    if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(Object.assign({ activityId: act }, body)); }
    return fetch('/api/management' + (method === 'GET' ? '?activityId=' + encodeURIComponent(act) : ''), o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; });
    });
  }
  function load() {
    ensureCur();
    if (ACT.cur === 'all') return loadSums();
    if (ACT.cur == null) { NET.loaded = false; NET.error = 'Allumez « Team » dans les réglages d’une activité (Avancé).'; return draw(); }
    if (NET.loading) return; NET.loading = true; NET.error = ''; NET.act = ACT.cur; draw();
    req('GET', undefined, false, NET.act).then(function (x) {
      NET.loading = false;
      if (x.status === 403 && x.d && x.d.code === 'management_off') { NET.error = 'Team est éteint pour cette activité (réglages de l’activité, Avancé).'; return draw(); }
      if (x.status === 403 && x.d && x.d.code === 'management_forbidden') { NET.error = 'Vous n’avez pas accès à Team pour cette activité.'; return draw(); }
      if (!x.ok) { NET.error = x.status >= 500 ? 'Serveur en redémarrage. Réessayez dans un instant.' : (x.d && x.d.error) || 'Erreur serveur.'; return draw(); }
      var doc = x.d.doc && typeof x.d.doc === 'object' && Array.isArray(x.d.doc.P) ? x.d.doc : null;
      if (NET.act !== ACT.cur) { NET.loaded = false; return load(); } // l'activité a changé pendant le chargement
      NET.me = x.d.me && x.d.me.role ? x.d.me : { role: 'dir', personId: '' }; NET.invites = Array.isArray(x.d.invites) ? x.d.invites : [];
      setDoc(doc && !doc.seed ? doc : emptyDoc()); NET.version = x.d.version || 0; NET.saved = doc && !doc.seed ? JSON.stringify(docOut()) : ''; NET.loaded = true;
      if (REAL()) { S.preview = false; if (S.role !== NET.me.role) S.stack.length = 0; }
      if (!S.stack.length) resetView(REAL() ? NET.me.role : 'grp');
      if (NET.fil) { var pf = NET.fil; NET.fil = null; if (pf.inc && filOn() && INC.some(function (q) { return q.id === pf.inc; })) { push('inc', pf.inc); filOpen(null, pf.inc); } else if (pf.task) filOpen(pf.task); } // notification d'un fil : la fenêtre s'ouvre directement (rien si le fil n'est plus visible)
      draw();
    }, function () { NET.loading = false; NET.error = 'Connexion impossible. Réessayez.'; draw(); });
  }
  function dirty() { return NET.loaded && !REAL() && JSON.stringify(docOut()) !== NET.saved; }
  function schedule() { if (!dirty()) return; clearTimeout(NET.timer); NET.timer = setTimeout(save, 800); }
  function save(keep) {
    clearTimeout(NET.timer);
    if (!NET.loaded || !dirty()) return;
    if (NET.saving) { NET.again = true; return; }
    NET.saving = true; NET.again = false;
    var snap = JSON.stringify(docOut());
    req('PUT', { doc: JSON.parse(snap), baseVersion: NET.version }, keep === true, NET.act).then(function (x) {
      NET.saving = false;
      if (x.ok) { NET.version = x.d.version || NET.version + 1; NET.saved = snap; if (Array.isArray(x.d.gen) && x.d.gen.length) { var sd = JSON.parse(snap); x.d.gen.forEach(function (g) { if (!tk(g.id)) { T.push(g); sd.T.push(JSON.parse(JSON.stringify(g))); } }); NET.saved = JSON.stringify(sd); draw(); } NET.note = ''; NET.retry = false; if (NET.again || dirty()) schedule(); return; }
      if (x.status === 409) { // modifié ailleurs (ex. un employé a accepté un lien) : on recharge, on garde le brouillon local et on reprend du serveur ce qu'il possède (liens employé-compte), puis UN seul nouvel essai
        if (NET.retry) { NET.retry = false; NET.note = 'Une modification simultanée empêche l’enregistrement : vos changements restent à l’écran, ils seront renvoyés à votre prochaine modification.'; draw(); return; }
        NET.retry = true;
        req('GET', undefined, false, NET.act).then(function (g) {
          if (!g.ok || !g.d.doc || !Array.isArray(g.d.doc.P) || !TMT.managementMerge) { NET.retry = false; NET.note = 'Ce module a été modifié ailleurs : rechargez pour voir la version la plus récente. Vos changements restent à l’écran.'; draw(); return; }
          var base0 = null; try { base0 = NET.saved ? JSON.parse(NET.saved) : null; } catch (e0) { base0 = null; } setDoc(TMT.managementMerge.mergeOwned(docOut(), g.d.doc, base0)); NET.version = g.d.version || NET.version; NET.invites = Array.isArray(g.d.invites) ? g.d.invites : NET.invites; NET.saved = ''; NET.note = '';
          save(); draw();
        }, function () { NET.retry = false; NET.note = 'Connexion impossible : vos changements seront enregistrés dès le retour du réseau.'; draw(); });
        return;
      }
      NET.note = 'Enregistrement impossible pour le moment. Nouvel essai dans un instant.';
      draw(); if (x.status !== 403) NET.timer = setTimeout(save, 6000);
    }, function () { NET.saving = false; NET.note = 'Connexion impossible : vos changements seront enregistrés dès le retour du réseau.'; draw(); NET.timer = setTimeout(save, 6000); });
  }

  // ---------- activités : « Tous » (résumé) et puce de choix (seulement s'il y a plusieurs activités allumées) ----------
  function sumOf(doc) {
    if (!doc || !Array.isArray(doc.T)) return null;
    return { d: doc.T.filter(function (t) { return t.st === 'done'; }).length, t: doc.T.length, a: doc.T.filter(function (t) { return t.st === 'pending' || t.st === 'blocked'; }).length };
  }
  function loadSums() {
    if (ACT.sumsBusy) return; ACT.sumsBusy = true; ACT.sums = {}; NET.error = ''; draw();
    Promise.all(acts().map(function (a) { return req('GET', undefined, false, a.id).then(function (x) { ACT.sums[a.id] = x.ok ? sumOf(x.d.doc) : null; }, function () { ACT.sums[a.id] = null; }); })).then(function () { ACT.sumsBusy = false; if (ACT.cur === 'all') draw(); });
  }
  function flush(cb, n) {
    clearTimeout(NET.timer);
    if ((!dirty() && !NET.saving) || (n || 0) > 25) return cb();
    save(); setTimeout(function () { flush(cb, (n || 0) + 1); }, 200);
  }
  function pickAct(id) {
    ACT.open = false;
    var next = id === 'all' ? 'all' : Number(id);
    if (next === ACT.cur) return draw();
    flush(function () {
      NET.loaded = false; NET.loading = false; NET.error = ''; NET.note = ''; ACT.cur = next; S.stack.length = 0; load();
    });
  }
  function chip() {
    var l = acts(); if (l.length < 2) return '';
    var cur = ACT.cur === 'all' ? 'Tous' : ((l.filter(function (a) { return a.id === ACT.cur; })[0] || {}).name || 'Tous');
    var items = [['all', 'Tous', null]].concat(l.map(function (a) { return [a.id, a.name, a.color]; }));
    return '<div class="tasksFilter comptaScope mgScope"><button type="button" class="caSubProjectBtn tasksFilterBtn on" data-a="scope" aria-expanded="' + (ACT.open ? 'true' : 'false') + '"><span>' + E(cur) + '</span></button>' +
      (ACT.open ? '<div class="tasksFilterPanel cmpGlass mgScopePanel">' + items.map(function (x) { return '<button type="button" class="tasksChoice' + (String(x[0]) === String(ACT.cur) ? ' on' : '') + '" data-a="actpick:' + x[0] + '">' + (x[2] ? '<span class="tasksDot" style="background:' + C(x[2]) + '"></span>' : '') + E(x[1]) + '</button>'; }).join('') + '</div>' : '') + '</div>';
  }
  function tousPage() {
    var l = acts(), tot = { d: 0, t: 0, a: 0 };
    var rows = l.map(function (a) {
      var m = ACT.sums[a.id]; if (m) { tot.d += m.d; tot.t += m.t; tot.a += m.a; }
      return gr('<span class="dotc" style="background:' + C(a.color) + '"></span>', E(a.name), m ? m.d + ' / ' + m.t + ' faites' + (m.a ? ' · ' + m.a + ' à traiter' : '') : (ACT.sumsBusy ? 'Chargement…' : 'Aucune donnée pour le moment'), 'actpick:' + a.id, m && m.t ? '<b>' + Math.round(100 * m.d / m.t) + ' %</b>' : '');
    }).join('');
    return '<div class="mgTop mgTopS">' + chip() + '<span class="grow"></span></div>' + stats([[tot.t ? Math.round(100 * tot.d / tot.t) + ' %' : '0 %', 'Avancement'], [tot.a, 'À traiter', tot.a ? O : '']]) + bt('Activités', 'Touchez une activité pour l’ouvrir') + gl(rows) + '<div class="hint">Chaque activité a sa propre équipe.</div>';
  }

  // ---------- état d'écran (jamais enregistré) ----------
  var S = { role: 'dir', grp: true, view: 'grp', preview: false, stack: [], tab: 'today', filter: 'all', toast: '', modal: null, draft: {}, ed: null, gt: 'ap', allA: false, jf: { who: 'all', per: 'all', act: 'all' } };
  function resetView(v) {
    S.view = v; S.role = (v === 'grp' || v === 'ent') ? 'dir' : v; S.grp = v === 'grp';
    S.stack = v === 'grp' ? [{ p: 'group' }] : v === 'ent' ? [{ p: 'home' }] : (v === 'act' || v === 'vis') ? [{ p: 'me' }] : [{ p: 'rhome' }];
    S.tab = 'today'; S.filter = v === 'resp' ? rs() : 'all'; S.modal = null; S.gt = 'ap'; S.allA = false;
  }

  // ---------- aides ----------
  function C(c) { return /^(#[0-9a-fA-F]{3,8}|var\(--[a-z-]+\))$/.test(String(c)) ? c : 'transparent'; } // couleur de donnée : seule une valeur hexadécimale va dans un style
  function E(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var vr = function () { return S.role === 'dir' ? 3 : 2; };
  // Organisation réelle du document : sites (SITES[clé] = { n, ent }), entreprises (ENT), employés (P, responsable direct = boss).
  var siteKeys = function () { return Object.keys(SITES); };
  var siteName = function (k) { return (SITES[k] || {}).n || ''; };
  function entOf(id) { return ENT.filter(function (e) { return e.id === id; })[0]; }
  function siteEnt(k) { var s = SITES[k] || {}; return s.ent || (entOf('bak') ? 'bak' : ''); }
  function entSites(e) { return siteKeys().filter(function (k) { return siteEnt(k) === e.id; }); }
  // Un responsable = un employé qui a au moins un subordonné direct (les noms de postes sont libres). Ancien document sans hiérarchie : le poste « Responsable » vaut toujours responsable.
  function isResp(x) { return P.some(function (q) { return q.boss === x.id; }) || (!P.some(function (q) { return q.boss; }) && x.role === 'Responsable'); }
  function respPerson() { if (REAL() && NET.me.role === 'resp') return person(NET.me.personId) || null; var l = P.filter(isResp); return l.filter(function (x) { return x.boss; })[0] || l[0]; }
  function rs() { if (REAL()) { var m0 = person(NET.me.personId); return m0 && SITES[m0.site] ? m0.site : siteKeys()[0]; } var r = respPerson() || P[0]; return r && SITES[r.site] ? r.site : siteKeys()[0]; } // site du responsable (aperçu et rôle Responsable)
  function meId(role) { if (REAL()) return NET.me.personId; var np = P.filter(function (x) { return !isResp(x); }), p = role === 'vis' ? (np[np.length - 1] || P[0]) : (np[0] || P[0]); return p ? p.id : ''; }
  function chain(p) { var o = [], c = p, n = 0; while (c && c.boss && n++ < 50) { o.push(c.boss); c = person(c.boss); } return o; } // responsables successifs au-dessus de p
  function inTeam(p) { var r = respPerson(); if (!r) return true; return p.boss ? chain(p).indexOf(r.id) !== -1 : p.site === r.site; } // l'équipe d'un responsable : ses subordonnés (sinon son site)
  var scope = function () { return S.role === 'dir' ? siteKeys() : (rs() ? [rs()] : []); };
  var vt = function (t) { return scope().indexOf(t.site) !== -1 && RK[t.vis || 'Tous'] <= vr(); };
  var seeObj = function (o) { return (o.lvl !== 'Groupe' || S.grp) && RK[o.vis] <= vr() && (S.role === 'dir' || ((!o.site || o.site === rs()) && PERM.resp.obj)); };
  var person = function (id) { return P.filter(function (x) { return x.id === id; })[0]; };
  var cur = function () { return S.stack[S.stack.length - 1]; };
  var pn = function (id) { return (person(id) || {}).n || ''; };
  var WHO = function () { var pr = (TMT.getProfile && TMT.getProfile()) || {}; return { dir: pr.name || 'Direction', resp: (respPerson() || {}).n || 'Responsable', act: pn(meId('act')) || 'Acteur', vis: pn(meId('vis')) || 'Visionneur' }[S.role]; };
  function isoDay(n) { return n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2); }
  function cut(x, n) { x = String(x == null ? '' : x); return x.length > n ? x.slice(0, n - 1) + '…' : x; }
  // Journal : qui, quand, quoi, valeur avant -> après (o : a = ajout | modif | suppr, k = rubrique, b = avant, f = après). Borné : textes coupés, MAX_LOG entrées au plus.
  function lg(w, o) {
    o = o || {}; var n = new Date();
    LOG.unshift({ d: isoDay(n), t: n.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }), who: cut(WHO(), 60), w: cut(w, 300), a: o.a || 'modif', k: cut(o.k || '', 40), b: cut(o.b, 160), f: cut(o.f, 160) });
    if (LOG.length > MAX_LOG) LOG.length = MAX_LOG;
  }
  function isToday(l) { return !l.d || l.d === 'Aujourd’hui' || l.d === isoDay(new Date()); }
  function dayLbl(l) { if (isToday(l)) return 'Aujourd’hui'; var a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(l.d || ''); return a ? new Date(+a[1], a[2] - 1, +a[3]).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }) : String(l.d); }
  var thrH = function () { return (THL[THR] || { h: 0 }).h; };
  function need(k, msg) { if (REAL() && S.role === 'vis') { toast('Votre rôle est en lecture seule.'); return true; } if (S.role !== 'dir' && !PERM[S.role === 'resp' ? 'resp' : S.role][k]) { toast('Droit retiré par la direction : ' + msg); return true; } return false; }
  function toast(m) { S.toast = m; draw(); clearTimeout(toast.t); toast.t = setTimeout(function () { S.toast = ''; draw(); }, 2400); }
  var av = function (n, sz) { sz = sz || 34; return '<span class="mgAv" style="width:' + sz + 'px;height:' + sz + 'px;font-size:' + Math.round(sz / 2.4) + 'px">' + E(String(n)[0]) + '</span>'; };
  var dot = function (c) { return '<span class="sbar" style="background:' + C(c) + '"></span>'; };
  var btn = function (t, a, pri) { return '<button class="btn ' + (pri === false ? 'ghost' : 'btn-primary') + ' btnx" data-a="' + a + '">' + t + '</button>'; };
  var wide = function (t, a, pri) { return '<button class="btn ' + (pri === false ? 'ghost' : 'btn-primary') + '" data-a="' + a + '">' + t + '</button>'; };
  var lateList = function () { return T.filter(function (x) { return x.late && x.st !== 'done' && (x.lateH || 0) >= thrH(); }); };
  function st(s) {
    var t = T.filter(function (x) { return x.site === s && vt(x); });
    var f = function (fn) { return t.filter(fn).length; };
    return { n: t.length, done: f(function (x) { return x.st === 'done'; }), late: f(function (x) { return x.late && x.st !== 'done' && (x.lateH || 0) >= thrH(); }), pend: f(function (x) { return x.st === 'pending'; }), blk: f(function (x) { return x.st === 'blocked'; }), none: f(function (x) { return !x.who; }) };
  }
  function cd(c) { var a = c.exp.split('-').map(Number); var n = new Date(); return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / DAY_MS); }
  function certs() { return CERT.filter(function (c) { return person(c.p) && scope().indexOf(person(c.p).site) !== -1 && cd(c) <= 30; }); }
  function alerts() { return { cert: certs(), pend: T.filter(function (x) { return x.st === 'pending' && x.valBy !== 'resp'; }), blk: T.filter(function (x) { return x.st === 'blocked'; }), late: lateList(), none: T.filter(function (x) { return !x.who && x.st !== 'done'; }) }; }
  function nAlerts() { var a = alerts(); return (a.cert.length ? 1 : 0) + (a.pend.length ? 1 : 0) + a.blk.length + (a.late.length ? 1 : 0) + (a.none.length ? 1 : 0); }
  function pstat(p) {
    if (absOf(p.id)) return ['Absent(e)', O];
    var t = T.filter(function (x) { return mine(x, p.id); });
    if (t.some(function (x) { return x.st === 'blocked'; })) return ['Bloqué', R];
    if (t.some(function (x) { return x.late && x.st !== 'done'; })) return ['En retard', R];
    var k = t.filter(function (x) { return x.st === 'pending'; }).length;
    if (k) return [k + ' à valider', O];
    return ['Tout va bien', G];
  }
  function sub(items, c, pre) { return '<div class="cmpSubTabs">' + items.map(function (i) { return '<button class="' + (i[0] === c ? 'active' : '') + '" data-a="' + pre + ':' + i[0] + '">' + i[1] + '</button>'; }).join('') + '</div>'; }
  function bt(t, h) { return '<div class="cmpBlockTitle mgBt">' + t + '</div>' + (h ? '<div class="hint mgBtHint">' + h + '</div>' : ''); }
  function gl(r) { return '<div class="gl">' + r + '</div>'; }
  function gr(lead, t, h, a, right) { return '<div class="gr"' + (a ? ' data-a="' + a + '" role="button" tabindex="0"' : '') + '>' + (lead || '') + '<div class="grow"><b>' + t + '</b>' + (h ? '<small>' + h + '</small>' : '') + '</div>' + (right || '') + (a ? '<span class="chev">›</span>' : '') + '</div>'; }
  function stats(L) { return '<div class="stats">' + L.map(function (x) { return '<div' + (x[3] ? ' data-a="' + x[3] + '" role="button" tabindex="0"' : '') + '><div class="big"' + (x[2] ? ' style="color:' + x[2] + '"' : '') + '>' + x[0] + '</div><div class="lbl">' + x[1] + '</div></div>'; }).join('') + '</div>'; }
  var crumb = function (t) { return '<button class="crumb" data-a="back">‹ ' + t + '</button>'; };
  function head(title, subt, back) { return '<div class="wh"><div class="grow">' + (title ? '<div class="pageT">' + title + '</div>' : '') + (subt ? '<div class="pageS">' + subt + '</div>' : '') + '</div>' + (back && S.role === 'dir' && (cur() || {}).p !== 'reglages' ? '<button class="mgLink" data-a="go:reglages">Réglages ›</button>' : '') + (back ? '<button class="cmpClose" data-a="back" aria-label="Fermer">✕</button>' : '') + '</div>'; }
  function seg(items, active, pre) { return '<div class="segScroll"><div class="cmpSeg">' + items.map(function (i) { return '<button class="' + (i[0] === active ? 'on' : '') + '" data-a="' + pre + ':' + i[0] + '">' + i[1] + '</button>'; }).join('') + '</div></div>'; }
  var money = function (n) { return n.toFixed(2).replace('.', ','); };
  var lk = function (t, h, a) { return '<div class="entryCard mgLk" data-a="' + a + '" role="button" tabindex="0"><div class="row2"><div class="grow"><b>' + t + '</b><div class="hint">' + h + '</div></div><span class="hint">›</span></div></div>'; };
  var ids = function () { return S.role === 'dir' ? (S.filter === 'all' || !SITES[S.filter] ? siteKeys() : [S.filter]) : scope(); };
  var tk = function (i) { return T.filter(function (t) { return t.id == i; })[0]; };

  // Tâche partagée : t.co = personnes qui s'ajoutent au responsable t.who. « Julie + 1 » (une autre personne), les noms jusqu'à deux autres, sinon « Julie + N ».
  function coN(t) { return (t.co || []).map(pn).filter(Boolean); }
  function crewLbl(t) { var c = coN(t); if (!c.length) return ''; var w = t.who ? pn(t.who) : ''; return E(c.length === 1 ? (w ? w + ' + 1' : c[0]) : c.length === 2 ? (w ? [w].concat(c) : c).join(', ') : (w ? w : c[0]) + ' + ' + (w ? c.length : c.length - 1)); }
  function mine(t, id) { return t.who === id || (t.co || []).indexOf(id) !== -1; }
  // Liste de contrôle d'une occurrence (tâche récurrente) : « 2/4 points » sous le titre, points repliables (toucher le texte), coche = composant commun, auteur et heure posés par le serveur.
  var CHKO = {};
  function chkSum(t) { var c = t.chk || [], n = c.filter(function (x) { return x.d; }).length; return c.length ? ' · ' + n + '/' + c.length + ' point' + (c.length > 1 ? 's' : '') : ''; }
  function chkList(t) {
    if (!t.chk || !t.chk.length || !CHKO[t.id]) return '';
    return '<div class="mgChk">' + t.chk.map(function (c) { return '<div class="tasksPopRow' + (c.d ? ' done' : '') + '"><button class="tasksPopCheck" aria-label="Cocher le point" ' + (c.d ? 'aria-pressed="true"' : '') + ' data-a="pchk:' + E(String(t.id)) + ':' + E(c.id) + '"></button><div class="tasksPopText"><b>' + E(c.l) + '</b>' + (c.d && c.by ? '<small>' + E(c.by) + (c.at ? ' · ' + hhmm(c.at) : '') + '</small>' : '') + '</div></div>'; }).join('') + '</div>';
  }
  function pchkAct(id, pid) {
    var t = tk(id), c = t && (t.chk || []).filter(function (x) { return x.id === pid; })[0];
    if (!t || !c || (S.role !== 'dir' && t.lock) || need('check', 'cocher')) return;
    var go = function () { runOps([{ op: 'task.chk', id: t.id, pid: pid, d: !c.d }]); };
    if (REAL()) go(); else flush(go); // la Direction enregistre d'abord son brouillon : l'opération renvoie le document du serveur
  }
  // Notes sur une tâche (texte seulement, posées et lues par le serveur) : ligne repliable « N notes » sous la tâche ; « Supprimer » pour les siennes (la Direction supprime toutes).
  function noteList(t) { return Array.isArray(NOTES[String(t.id)]) ? NOTES[String(t.id)] : []; }
  function noteAuthor(n) { if (!n.who) return n.n || 'Direction'; var p = person(n.who); return p ? p.n + (p.ancien ? ' (ancien employé)' : '') : (n.n || 'Ancien employé'); }
  function noteCard(key, n, me0) { return '<div class="entryCard mgMsg"><small>' + E(noteAuthor(n)) + ' · ' + E(incWhen(n.at)) + '</small><div>' + E(n.txt) + '</div>' + (S.role === 'dir' || (n.who && n.who === me0) ? '<button type="button" class="mini" data-a="notedel:' + E(key) + ':' + E(n.id) + '">Supprimer</button>' : '') + '</div>'; }
  function noteBlock(t) {
    var l = noteList(t); if (!l.length) return '';
    var open = !!NOTEO[String(t.id)], me0 = meId(S.role);
    return '<div class="mgNotes"><button type="button" class="mgLink" data-a="notes:' + E(String(t.id)) + '" aria-expanded="' + open + '">' + (filOn() ? 'Fil : ' + l.length + ' message' : l.length + ' note') + (l.length > 1 ? 's' : '') + (open ? ' ▴' : ' ▾') + '</button>' +
      (open ? l.map(function (n) { return noteCard(String(t.id), n, me0); }).join('') : '') + '</div>';
  }
  var NOTEO = {};
  // Fils de messages (option « Fils de messages ») : le fil d'une tâche est sa liste de notes, celui d'un incident la clé « inc-<id> » ; le serveur décide qui le voit et l'écrit.
  var FILINFO = 'Texte provisoire, à valider. Visible par les personnes du fil seulement ; conservé 60 jours après la clôture, puis supprimé. N’y écrivez aucun renseignement sensible.';
  function filOn() { return OPT.fils === 1; }
  function filInChain(r, p) { for (var c = p, n = 0; c && c.boss && n++ < 50; c = person(c.boss)) if (c.boss === r) return true; return false; }
  function filSee(t) { // même règle que le serveur : personne assignée, co-assignés, leur chaîne de responsables, Direction
    if (S.role === 'dir') return true; if (S.role === 'vis') return false;
    var me0 = meId(S.role), crew = [t.who].concat(t.co || []).filter(Boolean);
    return crew.indexOf(me0) !== -1 || (S.role === 'resp' && crew.some(function (id) { var p = person(id); return !!p && filInChain(me0, p); }));
  }
  function filKey(m) { return m.inc ? 'inc-' + m.inc : String(m.note); }
  function filMsgs(m) { var l = Array.isArray(NOTES[filKey(m)]) ? NOTES[filKey(m)] : [], me0 = meId(S.role); return l.length ? '<div class="mgFil">' + l.map(function (n) { return noteCard(filKey(m), n, me0); }).join('') + '</div>' : '<div class="hint mgEmpty">Aucun message pour l’instant.</div>'; }
  function filHint(m) { return m.inc ? (S.role === 'dir' ? 'Votre message, visible par l’auteur de l’incident…' : 'Votre message, visible par la direction…') : (S.role === 'dir' ? 'Votre message, visible par les personnes de la tâche et leurs responsables…' : 'Votre message, visible par les personnes de la tâche, leurs responsables et la direction…'); }
  function filOpen(taskId, incId) { // ouvre la fenêtre du fil ; faux si le fil n'existe pas ou n'est pas visible
    if (!filOn() || S.role === 'vis') return false;
    S.noteTxt = '';
    if (incId) { var ix = INC.filter(function (q) { return q.id === incId; })[0]; if (!ix) return false; S.modal = { t: 'Fil de l’incident', items: [], inc: ix.id, fil: 1, msg: FILINFO }; return true; }
    var tx = tk(taskId); if (!tx || !filSee(tx)) return false;
    S.modal = { t: 'Fil de « ' + tx.l + ' »', items: [], note: tx.id, fil: 1, msg: FILINFO }; return true;
  }
  function noteSend() {
    var M = S.modal, m = M && (M.inc ? M.inc : M.note), txt = String(S.noteTxt || '').trim();
    if (m === undefined || m === null || S.noteBusy) return;
    if (!txt) { toast(M.fil ? 'Écrivez votre message' : 'Écrivez votre note'); return; }
    if (S.preview || (S.role === 'vis')) { toast('Aperçu : aucun message n’est envoyé.'); return; }
    var body = M.fil ? (M.inc ? { op: 'fil.add', inc: M.inc, txt: txt } : { op: 'fil.add', id: m, txt: txt }) : { op: 'task.note', id: m, txt: txt };
    var go = function () { S.noteBusy = true; post('/api/management/op', body).then(function (x) { S.noteBusy = false; if (opDone(x)) { S.noteTxt = ''; NOTEO[String(m)] = true; if (M.fil) toast('Message envoyé'); else { S.modal = null; toast('Note ajoutée'); } } draw(); }); };
    if (REAL()) go(); else flush(go);
  }
  function noteDel(id, nid) {
    var inc = String(id).indexOf('inc-') === 0, op = !filOn() ? { op: 'task.note.del', id: Number(id) == id ? Number(id) : id, nid: nid } : inc ? { op: 'fil.del', inc: String(id).slice(4), nid: nid } : { op: 'fil.del', id: Number(id) == id ? Number(id) : id, nid: nid };
    var go = function () { runOps([op], function () { toast(filOn() ? 'Message supprimé' : 'Note supprimée'); }); };
    if (REAL()) go(); else flush(go);
  }
  // ---------- pointage Arrivée/Départ (option « Pointage Arrivée/Départ ») : séparé du Chrono, jour et heures de Toronto ----------
  var PTINFO = 'Texte provisoire, à valider. Votre arrivée et votre départ sont enregistrés avec l’heure. Vous les voyez ; votre responsable direct, les responsables de votre équipe et la Direction aussi. Une correction garde son auteur, sa date et son motif. Les pointages sont conservés 12 mois, puis supprimés. Aucun lieu n’est enregistré.';
  var PTZ = 'America/Toronto';
  function ptOn() { return OPT.pointage === 1 && !!PT; }
  function ptTime(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('fr-CA', { timeZone: PTZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
  function ptDate(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('fr-CA', { timeZone: PTZ, day: 'numeric', month: 'short' }); }
  function ptHM(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('en-GB', { timeZone: PTZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
  function ptDayPlus(day) { return new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + 1)).toISOString().slice(0, 10); }
  function ptISO(day, hm) { // instant de l'heure murale « hm » du jour « day » à Toronto (deux passes : heure d'été comprise)
    var g = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), +hm.slice(0, 2), +hm.slice(3, 5));
    var off = function (t) { var p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: PTZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t)).forEach(function (x) { p[x.type] = x.value; }); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t; };
    var t = g - off(g); t = g - off(t); return new Date(t).toISOString();
  }
  function ptCard() { // bouton unique Arrivée / Départ de l'accueil de l'employé
    if (!ptOn() || !REAL() || S.preview || !NET.me || (S.role !== 'act' && S.role !== 'resp')) return '';
    var mineR = PT.rows.filter(function (r) { return r.p === NET.me.personId; }), open = mineR.filter(function (r) { return !r.out; })[0], done = mineR.filter(function (r) { return r.out && r.day === PT.day; });
    var ms = done.reduce(function (n, r) { return n + Date.parse(r.out) - Date.parse(r.in); }, 0);
    return gl(gr(null, 'Pointage', open ? 'Arrivée à ' + ptTime(open.in) : done.length ? 'Aujourd’hui : ' + hmin(Math.round(ms / 6e4)) : 'Pas encore pointé(e) aujourd’hui', null, '<button class="mini' + (open ? ' on' : '') + '" data-a="' + (open ? 'ptout' : 'ptin') + '" aria-label="' + (open ? 'Pointer mon départ' : 'Pointer mon arrivée') + '">' + (open ? 'Départ' : 'Arrivée') + '</button>'));
  }
  function ptCan(r) { var p = person(r.p); return S.role === 'dir' || (S.role === 'resp' && REAL() && !!p && !!NET.me && p.boss === NET.me.personId); } // Direction, ou responsable DIRECT de la personne
  function ptSection() { // « Présents » du Rapport du jour : aujourd'hui et la semaine (Direction et Responsable)
    if (!ptOn() || (S.role !== 'dir' && S.role !== 'resp')) return '';
    var today = PT.rows.filter(function (r) { return r.day === PT.day || !r.out; }).sort(function (a, b) { return a.in < b.in ? -1 : 1; }), here = today.filter(function (r) { return !r.out; }).length, wk = {}, who = [];
    PT.rows.forEach(function (r) { if (!r.out) return; var w = wk[r.p] || (wk[r.p] = { ms: 0, days: {} }); if (!w.n) who.push(r.p); w.n = 1; w.ms += Date.parse(r.out) - Date.parse(r.in); w.days[r.day] = 1; });
    var line = function (r) { var fx = r.fx[r.fx.length - 1]; return gr(null, E(pn(r.p) || 'Ancien employé'), 'Arrivée ' + ptTime(r.in) + (r.out ? ' · Départ ' + ptTime(r.out) : ' · présent(e)') + (r.day !== PT.day ? ' · depuis le ' + E(fday(r.day)) : '') + (fx ? ' · corrigé : ' + E(cut(fx.why, 40)) : ''), null, ptCan(r) ? '<button class="mini" data-a="ptfix:' + r.id + '" aria-label="Corriger le pointage">⋯</button>' : ''); };
    return bt('Présents (' + here + ')', 'Arrivées et départs d’aujourd’hui') + (today.length ? gl(today.map(line).join('')) : '<div class="hint mgEmpty">Aucun pointage aujourd’hui.</div>') +
      bt('Pointages de la semaine') + (who.length ? gl(who.map(function (id) { var w = wk[id]; return gr(null, E(pn(id) || 'Ancien employé'), hmin(Math.round(w.ms / 6e4)) + ' · ' + plural(Object.keys(w.days).length, 'jour')); }).join('')) : '<div class="hint mgEmpty">Aucune semaine à afficher.</div>');
  }
  function ptfix() { // correction d'un pointage (Direction, responsable direct) : motif obligatoire
    var d = S.pf, r = d && PT && PT.rows.filter(function (x) { return x.id === d.id; })[0];
    if (!r) return head('Corriger un pointage', '', 1) + '<div class="hint mgEmpty">Ce pointage n’est plus disponible.</div>';
    return head('Corriger un pointage', E(pn(r.p)) + ' · ' + E(fday(r.day)), 1) +
      '<div class="entryCard"><b>Arrivée</b><input class="mgIn" type="time" data-f="pfin" value="' + E(d.in) + '" aria-label="Arrivée"><b>Départ</b><input class="mgIn" type="time" data-f="pfout" value="' + E(d.out) + '" aria-label="Départ">' +
      '<div class="discussionComposer"><div class="composerBubble"><textarea data-f="pfwhy" rows="3" maxlength="200" placeholder="Motif de la correction (obligatoire)" aria-label="Motif">' + E(d.why) + '</textarea><div class="rowActions"><button type="button" class="cmpSend" data-a="ptsend" aria-label="Enregistrer la correction"></button></div></div></div></div>' +
      '<div class="hint">La correction garde son auteur, sa date et son motif ; la personne les voit.</div>' +
      (r.fx.length ? bt('Corrections (' + r.fx.length + ')') + gl(r.fx.slice().reverse().map(function (f) { return gr(null, E(cut(f.why, 90)), E(f.by || '') + ' · ' + E(ptDate(f.at)) + ' · ' + ptTime(f.at)); }).join('')) : '');
  }
  function ptPost(body, msg) {
    post('/api/management/op', body).then(function (x) { if (!x.ok) { fail(x, 'Le pointage ne peut pas être enregistré.'); return; } PT = x.d.PT && Array.isArray(x.d.PT.rows) ? x.d.PT : PT; if (x.d.me && x.d.me.role) NET.me = x.d.me; if (msg) toast(msg); else draw(); });
  }
  function ptIn() {
    var me0 = NET.me && person(NET.me.personId); if (!me0) return;
    if (!me0.pi) { S.modal = { t: 'Pointage (texte à valider)', msg: PTINFO, items: [['J’ai compris, pointer mon arrivée', 'ptinfo']] }; return draw(); }
    ptPost({ op: 'pointage.in' }, 'Arrivée enregistrée');
  }
  function ptRefresh() { // relit seulement les pointages (le brouillon de la Direction n'est jamais touché)
    if (OPT.pointage !== 1) return;
    fetch('/api/management?activityId=' + encodeURIComponent(NET.act), { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }, function () { return null; }).then(function (d) { if (d && d.doc && d.doc.PT && Array.isArray(d.doc.PT.rows)) { PT = d.doc.PT; draw(); } });
  }
  function ptSend() {
    var d = S.pf, r = d && PT && PT.rows.filter(function (x) { return x.id === d.id; })[0]; if (!r || d.busy) return;
    if (!String(d.why || '').trim()) { toast('Indiquez le motif de la correction'); return; }
    if (!d.in) { toast('Indiquez l’heure d’arrivée'); return; }
    var body = { op: 'pointage.fix', id: r.id, why: String(d.why).trim() };
    if (d.in !== d.in0) body.in = ptISO(r.day, d.in);
    if (d.out && d.out !== d.out0) body.out = ptISO(d.out <= d.in ? ptDayPlus(r.day) : r.day, d.out);
    if (body.in === undefined && body.out === undefined) { toast('Aucune heure n’a changé'); return; }
    d.busy = true;
    post('/api/management/op', body).then(function (x) { d.busy = false; if (!x.ok) { fail(x, 'La correction ne peut pas être enregistrée.'); return; } PT = x.d.PT && Array.isArray(x.d.PT.rows) ? x.d.PT : PT; S.pf = null; if (S.stack.length > 1) S.stack.pop(); toast('Correction enregistrée'); });
  }
  // ---------- chrono sur les tâches (option « Chrono sur les tâches ») ----------
  var CINFO = 'Le temps que vous chronométrez sur vos tâches Team est visible par votre responsable et la Direction, en total par tâche. Votre autre Chrono reste privé.';
  var AGG = {}; // objectifs dont le total est déjà affiché dans l'écran en cours de dessin (remis à zéro par draw)
  function chOn() { return OPT.chrono === 1; }
  function hmin(m) { m = Math.max(0, Math.round(m)); var h = Math.floor(m / 60), r = m % 60; return h ? h + ' h' + (r ? ' ' + ('0' + r).slice(-2) : '') : r + ' min'; }
  function mineT(t) { return REAL() && !!NET.me && mine(t, NET.me.personId); }
  function chRun(t) { return !!CH && CH.t === String(t.id); }
  // Détail ajouté sous la tâche : temps cumulé, objectif relié (Direction et Responsable : temps et tâches faites de l'objectif). Vide quand l'option est éteinte.
  function chInfo(t) {
    if (!chOn()) return '';
    var a = [], m = TM[String(t.id)];
    if (m) a.push(hmin(m));
    if (t.ob) { var o = OBJ[t.ob.id], first = !AGG[t.ob.id]; AGG[t.ob.id] = 1; a.push(E(cut(t.ob.l, 26)) + (o && o.gone ? ' (supprimé)' : '') + (first && o && !o.gone && (S.role === 'dir' || S.role === 'resp') ? ' (' + hmin(o.min) + ' · ' + o.done + '/' + o.n + ' faites)' : '')); } // le total de l'objectif n'est affiché qu'une fois par écran dessiné
    return a.length ? ' · ' + a.join(' · ') : '';
  }
  function chBtn(t) { // un seul bouton ▶ / ■ sur une tâche qui m'est assignée
    if (!chOn() || S.preview || t.st === 'done' || !mineT(t) || (S.role !== 'act' && S.role !== 'resp')) return '';
    var r = chRun(t);
    return '<button class="mini' + (r ? ' on' : '') + '" data-a="' + (r ? 'cstop' : 'cstart:' + t.id) + '" aria-label="' + (r ? 'Arrêter le chrono' : 'Démarrer le chrono') + '">' + (r ? '■' : '▶') + '</button>';
  }
  // Chrono en cours sur une tâche qui n'est plus la mienne (retirée ou réassignée) : l'employé doit toujours pouvoir l'arrêter.
  function chBar() {
    if (!chOn() || !CH || !REAL() || S.preview || (tk(CH.t) && mine(tk(CH.t), NET.me.personId))) return '';
    return '<div class="gl">' + gr(null, 'Chrono en cours', 'Sur une tâche qui ne vous est plus assignée', null, '<button class="mini on" data-a="cstop" aria-label="Arrêter le chrono">■</button>') + '</div>';
  }
  function refetch(after) { // relit la vue (totaux et chrono) de l'employé ; jamais un brouillon à perdre hors Direction
    req('GET', undefined, false, NET.act).then(function (x) {
      if (x.ok && x.d.doc && Array.isArray(x.d.doc.P)) { setDoc(x.d.doc); NET.version = x.d.version || NET.version; NET.saved = JSON.stringify(docOut()); }
      if (after) after(); draw();
    }, function () { draw(); });
  }
  function cStart(id) {
    var t = tk(id), me0 = NET.me && person(NET.me.personId); if (!t || !me0) return;
    if (!me0.ci) { S.modal = { t: 'Chrono sur vos tâches', msg: CINFO, items: [['J’ai compris, démarrer le chrono', 'cinfo:' + id]] }; return draw(); }
    post('/api/management/chrono/start', { taskId: t.id }).then(function (x) { if (!x.ok) { fail(x, 'Le chrono ne peut pas démarrer.'); return; } refetch(function () { toast('Chrono démarré'); }); });
  }
  function cStop() {
    post('/api/management/chrono/stop', {}).then(function (x) { if (!x.ok) { fail(x, 'Le chrono ne peut pas s’arrêter.'); return; } refetch(function () { toast('Temps enregistré : ' + hmin(Math.round((x.d.seconds || 0) / 60))); }); });
  }
  function linkObj(id, obj) { // relie la tâche à un objectif (ou retire le lien) : Direction, ou Responsable avec le droit de réassigner ; le serveur copie intitulé et pôle
    var t = tk(id); if (!t) return; S.modal = null;
    var go = function () { runOps([{ op: 'task.obj', id: t.id, obj: obj }], function () { toast(obj ? 'Tâche reliée à l’objectif' : 'Lien retiré'); }); };
    if (REAL()) go(); else flush(go);
  }
  function poleDot(o) { var ac = acts().filter(function (a) { return a.id === NET.act; })[0], c = ac && TMT.poleColor && o.pn ? TMT.poleColor(ac.color, o.pi || 0) : ''; return c ? '<span class="dotc" style="background:' + C(c) + '"></span>' : null; } // nuance du pôle (composant commun TMT.poleColor)
  function linkList(id) {
    var t = tk(id); if (!t) return;
    fetch('/api/management/objectifs?activityId=' + encodeURIComponent(NET.act), { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; }); }, function () { return { ok: false, status: 0, d: {} }; }).then(function (x) {
      if (!x.ok) { fail(x, 'Les objectifs ne sont pas disponibles.'); return; }
      var L = Array.isArray(x.d.objectifs) ? x.d.objectifs : [];
      S.modal = { t: 'Relier « ' + t.l + ' » à un objectif', msg: L.length ? 'Objectifs de cette semaine.' : 'Aucun objectif cette semaine dans le plan de l’activité.', items: L.map(function (o) { return [cut(o.l, 90), 'lobk:' + t.id + ':' + o.id, poleDot(o), o.pn ? cut(o.pn, 40) : '']; }).concat(t.ob ? [['Retirer le lien', 'lobn:' + t.id]] : []) };
      draw();
    });
  }
  function trow(t) {
    var p = t.who ? person(t.who) : null;
    var s = '↻ ' + E(t.rec) + chkSum(t) + chInfo(t) + (coN(t).length ? ' · ' + crewLbl(t) : '') + (t.late && t.st !== 'done' ? ' · <span style="color:' + O + '">en retard</span>' : '') + (t.st === 'pending' ? ' · à valider' : '') + (t.st === 'blocked' ? ' · <span style="color:' + R + '">bloquée</span>' : '') +
      (t.lock ? ' · <span style="color:var(--purple)">verrouillée' + (t.lockWhy ? ' (' + E(t.lockWhy) + (t.lockEnd ? ', ' + E(t.lockEnd.toLowerCase()) : '') + ')' : '') + '</span>' : '') +
      (t.valBy && t.valBy !== 'auto' ? ' · validation : ' + E(VL[t.valBy] || '').toLowerCase() : '') + (t.vis && t.vis !== 'Tous' && S.role === 'dir' ? ' · caché (' + E(t.vis) + ')' : '');
    return '<div class="tasksPopRow' + (t.st === 'done' ? ' done' : '') + '"><button class="tasksPopCheck" aria-label="Cocher la tâche" ' + (t.st === 'done' ? 'aria-pressed="true"' : '') + ' data-a="chk:' + t.id + '"></button><div class="tasksPopText"' + (t.chk && t.chk.length ? ' data-a="chko:' + E(String(t.id)) + '" role="button" tabindex="0"' : '') + '><b>' + E(t.l) + '</b><small>' + s + '</small></div>' +
      (p ? '<span data-a="person:' + p.id + '" class="mgPerson" role="button" tabindex="0" aria-label="' + E(p.n) + '">' + av(p.n, 28) + '</span>' : (t.st === 'done' ? '' : '<button class="brq" data-a="pick:' + t.id + '">Assigner</button>')) +
      chBtn(t) + (S.role !== 'vis' ? '<button class="mini" data-a="opt:' + t.id + '" aria-label="Options de la tâche">⋯</button>' : '') + '</div>' + chkList(t) + noteBlock(t);
  }
  function entNums(e) {
    var d = 0, t = 0, a = 0;
    entSites(e).forEach(function (k) { var s = st(k); d += s.done; t += s.n; a += T.filter(function (x) { return x.site === k && vt(x) && (x.st === 'pending' || x.st === 'blocked' || (!x.who && x.st !== 'done')); }).length; });
    return { d: d, t: t, a: a };
  }
  function spark(v) { return '<div class="mgSpark">' + v.map(function (x, k) { return '<i style="height:' + Math.max(3, Math.round(x * 0.34)) + 'px;' + (k === v.length - 1 ? 'background:var(--purple)' : '') + '"></i>'; }).join('') + '</div>'; }
  var topLink = function () { return S.role === 'dir' && S.stack.length === 1 ? '<div class="mgTop' + (acts().length > 1 ? ' mgTopS' : '') + '">' + chip() + '<button class="mgLink" data-a="go:reglages">Réglages ›</button></div>' : ''; };
  var pctO = function (o) { return Math.min(100, Math.round(100 * o.val / o.cible)); };

  // ---------- pages ----------
  // Pôles et secteurs réels de l'activité affichée (même route que le Chrono et Objectifs) ; un secteur n'a jamais de couleur : celle de son pôle.
  var POLES = {};
  function loadPoles(id) {
    if (POLES[id] !== undefined || !TMT.api) return;
    POLES[id] = null;
    TMT.api('GET', '/api/activities/' + id + '/goals/categories').then(function (d) { POLES[id] = ((d && d.categories) || []).filter(function (c) { return c.inScope !== false; }); }).catch(function () { POLES[id] = []; }).then(function () { if (ACT.cur === id && NET.loaded && !S.stack.length) draw(); });
  }
  // Tâches réelles de l'activité (route existante, déjà limitée à la portée de l'utilisateur) ; celles d'un secteur comptent dans leur pôle.
  var PTASKS = {};
  function loadPoleTasks(id) {
    if (PTASKS[id] !== undefined || !TMT.api) return;
    PTASKS[id] = null;
    TMT.api('GET', '/api/activities/' + id + '/goals/tasks/overview').then(function (d) {
      var m = {};
      ((d && d.groups) || []).forEach(function (g) { (m[g.poleKey] = m[g.poleKey] || []).push.apply(m[g.poleKey], (g.tasks || []).map(function (t) { return { label: t.label, done: !!t.done, sec: g.isPole ? '' : g.label }; })); });
      PTASKS[id] = m;
    }).catch(function () { PTASKS[id] = false; }).then(function () { if (ACT.cur === id && NET.loaded && ['group', 'pole'].indexOf((cur() || {}).p) !== -1) draw(); });
  }
  function polesBlock() {
    var id = ACT.cur, l = POLES[id], act = acts().filter(function (x) { return x.id === id; })[0] || {}, pt;
    loadPoles(id);
    if (S.role === 'dir') loadPoleTasks(id);
    pt = PTASKS[id];
    if (!l) return bt('Pôles') + '<div class="hint">' + (POLES[id] === null ? 'Chargement…' : 'Pôles indisponibles pour le moment.') + '</div>';
    if (!l.length) return bt('Pôles') + '<div class="hint">Aucun pôle dans cette activité.</div>';
    return bt('Pôles', S.role === 'dir' ? (pt === null || pt === undefined ? 'Chargement des tâches…' : pt === false ? 'Tâches indisponibles pour le moment.' : 'Touchez un pôle pour voir ses tâches') : '') + gl(l.map(function (c, i) {
      var col = (TMT.poleColor && act.color ? TMT.poleColor(act.color, i) : act.color) || '', ts = pt && pt[c.key], nb = ts ? ts.filter(function (t) { return t.done; }).length + ' / ' + ts.length + ' faites' : pt ? '0 / 0 faites' : '';
      return gr('<span class="dotc" style="background:' + C(col) + '"></span>', E(c.label), (c.secteurs || []).length ? (c.secteurs || []).map(function (x) { return E(x.label); }).join(' · ') : 'Aucun secteur', S.role === 'dir' && pt ? 'pole:' + c.key : '', nb ? '<span class="hint">' + nb + '</span>' : '');
    }).join(''));
  }
  function pole() {
    var id = ACT.cur, k = cur().k, c = ((POLES[id] || []).filter(function (x) { return x.key === k; })[0]) || {}, ts = (PTASKS[id] || {})[k] || [];
    var grp = function (t, f) { var r = ts.filter(f); return bt(t + ' (' + r.length + ')') + (r.length ? gl(r.map(function (x) { return gr(null, E(x.label), x.sec ? E(x.sec) : ''); }).join('')) : '<div class="hint">Aucune tâche.</div>'); };
    return head(E(c.label || 'Pôle'), ts.length ? ts.filter(function (t) { return t.done; }).length + ' / ' + ts.length + ' faites' : '', 1) + (ts.length ? grp('Faites', function (t) { return t.done; }) + grp('À faire', function (t) { return !t.done; }) : '<div class="hint mgEmpty">Aucune tâche dans ce pôle.</div>');
  }
  function group() {
    if (isEmpty()) return topLink() + '<div class="hint mgEmpty">Aucune équipe pour l’instant. Commencez par une entreprise, puis ses sites, puis ses employés. Les réglages du module restent disponibles ci-dessus.</div>' + ((S.ed && (S.ed.k === 'ent' || S.ed.k === 'site' || S.ed.k === 'emp')) ? edForm() : '<button class="cmpAdd" data-a="ed:ent:-1"><b>+</b> Ajouter une entreprise</button><button class="cmpAdd" data-a="ed:site:-1"><b>+</b> Ajouter un site</button><button class="cmpAdd" data-a="ed:emp:-1"><b>+</b> Ajouter un employé</button>');
    var nums = ENT.map(entNums), D = nums.reduce(function (a, x) { return a + x.d; }, 0), Tt = nums.reduce(function (a, x) { return a + x.t; }, 0), A = nums.reduce(function (a, x) { return a + x.a; }, 0);
    var esc = T.filter(function (t) { return t.st === 'blocked' && ESC.grp && t.blockedH >= escH('grp'); });
    var pc = function (n) { return n.t ? Math.round(100 * n.d / n.t) : 0; };
    var sites = siteKeys().map(function (k) { var x = st(k); return { n: siteName(k), e: (entOf(siteEnt(k)) || {}).n || '', p: x.n ? Math.round(100 * x.done / x.n) : 0 }; }).sort(function (a, b) { return b.p - a.p; });
    var gt = S.gt || 'ap', b;
    if (gt === 'ap') {
      b = stats([[Tt ? Math.round(100 * D / Tt) + ' %' : '0 %', 'Avancement', '', 'go:avancg'], [A, 'À traiter', A ? O : '', 'go:atraiter'], [esc.length, 'Remontés à la direction', esc.length ? R : '', 'go:incidents']]) + jourLine() + cgLines() +
        (typeof ACT.cur === 'number' ? polesBlock() : bt('Entreprises', 'Touchez une entreprise pour l’ouvrir') + gl(ENT.map(function (e, i) { var n = nums[i]; return gr('<span class="dotc" style="background:' + C(e.c) + '"></span>', E(e.n), n.d + ' / ' + n.t + ' faites' + (n.a ? ' · ' + n.a + ' à traiter' : ''), 'aper:' + e.id, '<b>' + pc(n) + ' %</b>'); }).join(''))) +
        gl(gr(null, 'Équipe et groupes', plural(ENT.length, 'entreprise') + ' · ' + plural(siteKeys().length, 'site') + ' · ' + plural(P.length, 'employé'), 'go:equipe')) + (S.ed && (S.ed.k === 'ent' || S.ed.k === 'site' || S.ed.k === 'emp') ? edForm() : !siteKeys().length ? '<button class="cmpAdd" data-a="ed:site:-1"><b>+</b> Ajouter un site</button>' : !P.length ? '<button class="cmpAdd" data-a="ed:emp:-1"><b>+</b> Ajouter un employé</button>' : '') + '<div class="hint">Seule la direction du groupe voit cette page. Chaque entreprise ne voit que ses données.</div>';
    } else {
      b = '<div class="mgBlock"><b>Comparaison sur 7 jours</b><div class="mgGap"></div>' + ENT.map(function (e, i) {
        var h = (HIST[e.id] || [60, 60, 60, 60, 60, 60]).concat([pc(nums[i])]), avg = Math.round(h.slice(0, 6).reduce(function (a, x) { return a + x; }, 0) / 6), dl = h[5] - avg;
        return '<div class="mgCmp"><div class="row2"><span class="dotc" style="background:' + C(e.c) + '"></span><b>' + E(e.n) + '</b></div><div class="hint">Hier ' + h[5] + ' % · ' + (dl >= 0 ? '▲ +' : '▼ ') + dl + ' pts par rapport à la moyenne (' + avg + ' %)</div>' + spark(h) + '</div>';
      }).join('') + '<div class="row2 mgDays">' + ['V', 'S', 'D', 'L', 'M', 'M', 'Auj.'].map(function (d) { return '<div class="grow hint">' + d + '</div>'; }).join('') + '</div><div class="hint">La dernière barre (violette) est aujourd’hui, encore en cours.</div><div class="mgGap"></div><b>Classement des sites</b><div class="mgGap"></div>' +
        sites.map(function (x, k) { return '<div class="row2 mgRank"><b class="mgRk">' + (k + 1) + '</b><div class="grow"><b>' + E(x.n) + '</b><div class="hint">' + E(x.e) + '</div></div><b>' + x.p + ' %</b></div>'; }).join('') + '</div>';
    }
    return topLink() + sub([['ap', 'Aperçu'], ['cp', 'Comparaison']], gt, 'gt') + b;
  }
  // Détails des tuiles de statistiques (Avancement / À traiter / En retard), en lignes de liste communes.
  function avancg() {
    var nums = ENT.map(entNums);
    return head('Avancement', 'Tâches faites sur le total, par entreprise', 1) + gl(ENT.map(function (e, i) { var n = nums[i]; return gr('<span class="dotc" style="background:' + C(e.c) + '"></span>', E(e.n), n.d + ' / ' + n.t + ' faites', '', '<b>' + (n.t ? Math.round(100 * n.d / n.t) : 0) + ' %</b>'); }).join(''));
  }
  function atraiter() {
    var nums = ENT.map(entNums), l = ENT.filter(function (e, i) { return nums[i].a; });
    return head('À traiter', 'Éléments en attente, par entreprise', 1) + (l.length ? gl(l.map(function (e) { var n = nums[ENT.indexOf(e)]; return gr('<span class="dotc" style="background:' + C(e.c) + '"></span>', E(e.n), n.a + ' à traiter', 'aper:' + e.id); }).join('')) : '<div class="entryCard"><b>Tout est à jour</b></div>');
  }
  // Rapport du jour (27 déc. 2026) : cinq sections (incidents, réalisées / non réalisées, non affiliées, problèmes, retards et avances), tout filtré comme le reste de la page (ids(), vt) et par le serveur selon le rôle.
  function localDay() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function jourList() { var I = ids(), today = localDay(); return T.filter(function (t) { return I.indexOf(t.site) !== -1 && vt(t) && (!t.rid || t.day === today); }); } // une occurrence compte comme une tâche, celle d'aujourd'hui seulement
  function jourLine() { var l = jourList(); return gl(gr(null, 'Rapport du jour', l.filter(function (t) { return t.st === 'done'; }).length + ' / ' + l.length + ' tâches faites aujourd’hui', 'go:rapportj')); }
  // Incident = tâche bloquée dont le délai d'escalade (direction du groupe) est atteint ; l'escalade n'est connue que de la Direction (ESC n'est pas envoyé aux employés).
  function isInc(t) { return S.role === 'dir' && t.st === 'blocked' && !!ESC.grp && t.blockedH >= escH('grp'); }
  function lvlOf(h) { var L = escLevels().sort(function (a, b) { return escH(a.k) - escH(b.k); }), c = null, n = null; L.forEach(function (x) { if (escH(x.k) <= h) c = x; else if (!n) n = x; }); return { c: c, n: n }; }
  function whoN(t) { var p = t.who ? person(t.who) : null; return p ? p.n : 'Sans personne'; }
  function rline(t, extra, multi) { return E(whoN(t)) + (multi && SITES[t.site] ? ' · ' + E(siteName(t.site)) : '') + (extra ? ' · ' + extra : ''); }
  var RJ = null; // dernier Rapport du jour affiché : l'export reprend exactement ces listes (rien de plus que l'écran)
  function rapportj() {
    var l = jourList(), multi = ids().length > 1, canAs = S.role === 'dir' || (S.role === 'resp' && PERM.resp.reassign);
    var sig = sigList(), inc = l.filter(isInc), done = l.filter(function (t) { return t.st === 'done'; }), undone = l.filter(function (t) { return t.st !== 'done'; });
    var none = undone.filter(function (t) { return !t.who; }), prob = l.filter(function (t) { return t.st === 'blocked' && !isInc(t); });
    var nowMs = Date.now(), dueLate = function (t) { return t.st !== 'done' && t.due && Date.parse(t.due) < nowMs; }, lateOf = function (t) { return dueLate(t) ? Math.round((nowMs - Date.parse(t.due)) / 36e5 * 10) / 10 : (t.lateH || 0); };
    var late = l.filter(function (t) { return t.st !== 'done' && (dueLate(t) || t.late) && lateOf(t) >= thrH(); });
    var ahead = done.filter(function (t) { return t.aheadH > 0; }), hasDue = l.some(function (t) { return t.due; });
    var empty = function (m) { return '<div class="hint mgEmpty">' + m + '</div>'; }, rows = function (a) { return a.length ? gl(a.join('')) : ''; }, rl = function (m) { return '<div class="tasksPopList">' + m.map(function (t) { var r = trow(t); return multi && SITES[t.site] ? r.replace('</small>', ' · ' + E(siteName(t.site)) + '</small>') : r; }).join('') + '</div>'; };
    RJ = { sig: sig, inc: inc, done: done, undone: undone, none: none, prob: prob, late: late, ahead: ahead, lateOf: lateOf, multi: multi };
    return head('Rapport du jour', l.length + ' tâche' + (l.length > 1 ? 's' : '') + ' aujourd’hui', 1).replace('<button class="cmpClose"', '<button class="mgLink" data-a="rpx">Exporter</button><button class="cmpClose"') +
      (S.role === 'dir' && !REAL() ? gl(gr(null, 'Historique (30 jours)', RJH.length ? plural(RJH.length, 'jour') + ' enregistré' + (RJH.length > 1 ? 's' : '') : 'Aucun jour enregistré', 'go:rjhist')) : '') +
      ptSection() + bt('Incidents (' + (sig.length + inc.length) + ')') + (sig.length || inc.length ? rows(sig.map(function (x) { return gr(null, E(incCut(x.txt, 90)), 'Signalé par ' + E(incAuthor(x)) + ' · ' + E(incWhen(x.at)), 'incident:' + x.id); }).concat(inc.map(function (t) { return gr(null, E(t.l), rline(t, 'bloquée depuis ' + t.blockedH + ' h', multi), 'incident:' + t.id); }))) : empty(S.role === 'dir' ? 'Aucun incident remonté.' : 'Les incidents escaladés sont suivis par la direction.')) +
      bt('Tâches réalisées et non réalisées', done.length + ' faite' + (done.length > 1 ? 's' : '') + ' / ' + undone.length + ' non faite' + (undone.length > 1 ? 's' : '')) +
      bt('Réalisées (' + done.length + ')') + (done.length ? rl(done) : empty('Aucune tâche réalisée.')) +
      bt('Non réalisées (' + undone.length + ')') + (undone.length ? rl(undone) : empty('Aucune tâche non réalisée.')) +
      bt('Tâches non affiliées (' + none.length + ')') + (none.length ? rows(none.map(function (t) { return gr(null, E(t.l), (multi && SITES[t.site] ? E(siteName(t.site)) + ' · ' : '') + 'Sans personne' + (canAs ? ' · à assigner' : ''), canAs ? 'go:assign' : ''); })) : empty('Aucune tâche non affiliée.')) +
      bt('Problèmes (' + prob.length + ')', 'Blocages et pannes déclarés, hors incidents remontés') + (prob.length ? rows(prob.map(function (t) { return gr(null, E(t.l), rline(t, (t.msg ? E(t.msg) : 'sans motif') + ' · depuis ' + (t.blockedH || 0) + ' h', multi), 'incident:' + t.id); })) : empty('Aucun problème déclaré.')) +
      bt('Retards et avances', late.length + ' en retard' + (hasDue ? ' · ' + ahead.length + ' en avance' : '')) + (late.length ? rows(late.map(function (t) { var h = lateOf(t); return gr(null, E(t.l), rline(t, 'en retard' + (h ? ' de ' + h + ' h' : ''), multi)); })) : empty('Aucun retard.')) +
      (hasDue ? bt('En avance (' + ahead.length + ')') + (ahead.length ? rows(ahead.map(function (t) { return gr(null, E(t.l), rline(t, 'en avance de ' + String(t.aheadH).replace('.', ',') + ' h', multi)); })) : empty('Aucune tâche terminée avant son heure prévue.')) : empty('Aucune avance à signaler : les tâches n’ont pas d’heure prévue, l’avance ne peut pas être calculée.'));
  }
  // Historique du Rapport du jour (Direction, lecture seule) : un instantané compact par jour, posé par le serveur (30 jours au plus).
  function rjDate(day) { var a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || ''); return a ? new Date(+a[1], a[2] - 1, +a[3]).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' }) : String(day); }
  function rjhist() {
    var L = RJH.slice().sort(function (a, b) { return a.day < b.day ? 1 : -1; });
    return head('Historique du rapport', '30 derniers jours', 1).replace('<button class="cmpClose"', (L.length ? '<button class="mgLink" data-a="rjx">Exporter</button>' : '') + '<button class="cmpClose"') +
      (L.length ? gl(L.map(function (x) { return gr(x.inc ? '<span class="dotc" style="background:var(--danger)"></span>' : '', E(rjDate(x.day)), x.done + ' faite' + (x.done > 1 ? 's' : '') + ' / ' + Math.max(0, x.n - x.done) + ' non faite' + (x.n - x.done > 1 ? 's' : '') + (x.inc ? ' · ' + plural(x.inc, 'incident') : ''), 'rjday:' + x.day); }).join('')) : '<div class="hint mgEmpty">Aucun jour enregistré pour l’instant. Le rapport est conservé chaque jour à l’heure du résumé.</div>');
  }
  function rjday() {
    var x = RJH.filter(function (r) { return r.day === cur().k; })[0];
    if (!x) return head('Rapport du jour', '', 1) + '<div class="hint mgEmpty">Ce jour n’est plus dans l’historique.</div>';
    var c = function (t, v) { return gr(null, t, '', '', '<b>' + v + '</b>'); }, und = Array.isArray(x.und) ? x.und : [];
    return head(E(rjDate(x.day)), plural(x.n, 'tâche'), 1) +
      gl(c('Faites', x.done) + c('Non faites', Math.max(0, x.n - x.done)) + c('À faire', x.todo) + c('À valider', x.pend) + c('Bloquées', x.blk) + c('En retard', x.late) + c('Incidents', x.inc) + c('Sans personne', x.nonAff) + c('En avance', x.adv)) +
      bt('Non réalisées', und.length < Math.max(0, x.n - x.done) ? 'Les ' + und.length + ' premières' : '') + (und.length ? gl(und.map(function (s) { return gr(null, E(s)); }).join('')) : '<div class="hint mgEmpty">Aucune tâche non réalisée.</div>');
  }
  function exportHistorique() {
    var X = TMT.managementExport; if (!X || !RJH.length) { toast('Export impossible sur cet appareil.'); draw(); return; }
    var a0 = acts().filter(function (a) { return a.id === ACT.cur; })[0], meta = { act: (a0 && a0.name) || '', date: localDay() };
    try { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([X.toHistCsv(meta, RJH.slice().sort(function (p, q) { return p.day < q.day ? 1 : -1; }))], { type: 'text/csv;charset=utf-8' })); a.download = 'historique-rapport-' + meta.date + '.csv'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast('Historique exporté'); } catch (e) { toast('Export impossible sur cet appareil.'); }
  }
  // Détail d'un incident ou d'un blocage (tâche bloquée) : niveau d'escalade actuel et suivant, historique du journal sur cette tâche (Direction seulement : le journal et l'escalade ne sont pas envoyés aux autres rôles).
  function incident() {
    var si = INC.filter(function (x) { return x.id === cur().k; })[0]; if (si) return incSigPage(si); // incident signalé par un employé (identifiant « i… ») ; sinon tâche bloquée
    var t = tk(cur().k);
    if (!t || t.st !== 'blocked' || !vt(t)) return head('Incident', '', 1) + '<div class="hint mgEmpty">Cet incident n’existe plus ou la tâche n’est plus bloquée.</div>';
    var dir = S.role === 'dir', lv = dir ? lvlOf(t.blockedH || 0) : {}, key = '« ' + t.l + ' »', hist = dir ? LOG.filter(function (x) { return String(x.w || '').indexOf(key) !== -1; }).slice(0, 12) : [];
    return head(E(t.l), isInc(t) ? 'Incident remonté à la direction' : 'Tâche bloquée', 1) + gl(
      gr(null, 'Site', E(siteName(t.site)) || '—') + gr(null, 'Personne', E(whoN(t)), t.who && person(t.who) ? 'person:' + t.who : '') + gr(null, 'Bloquée depuis', (t.blockedH || 0) + ' h') +
      (dir ? gr(null, 'Niveau actuel', lv.c ? E(lv.c.n) + ' · dès ' + escH(lv.c.k) + ' h' : 'Aucun niveau atteint') + gr(null, 'Niveau suivant', lv.n ? E(lv.n.n) + ' · dans ' + Math.max(0, +(escH(lv.n.k) - (t.blockedH || 0)).toFixed(1)) + ' h (à ' + escH(lv.n.k) + ' h)' : 'Dernier niveau atteint') : '') +
      gr(null, 'Message de blocage', t.msg ? E(t.msg) : 'Aucun message')) + noteBlock(t) +
      (dir ? bt('Historique (' + hist.length + ')') + (hist.length ? gl(hist.map(function (x) { return gr(null, E(x.w), E(dayLbl(x)) + ' · ' + E(x.t || '') + ' · ' + E(x.who || '')); }).join('')) : '<div class="hint mgEmpty">Aucune entrée du journal pour cette tâche.</div>') : '');
  }
  // ---------- incidents signalés (28 déc. 2026) : l'employé écrit à la direction ; seule la direction les lit tous et les marque réglés (le serveur fait foi) ----------
  function incOpen() { return INC.filter(function (x) { return x.st === 'open'; }).length; }
  function incCut(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function incWhen(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' }) + ' · ' + hhmm(iso); }
  function incAuthor(x) { if (x.who === undefined && S.role !== 'dir') return 'vous'; var p = person(x.who); return p ? p.n : 'Ancien employé'; }
  function incTask(x) { var t = x.tk != null ? tk(x.tk) : null; return t ? t.l : ''; }
  function sigList() { return S.role === 'dir' ? INC.filter(function (x) { return x.st === 'open'; }).sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); }) : []; }
  function sig() {
    var id = meId(S.role), mt = T.filter(function (x) { return mine(x, id); }), I = INC.slice().sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); }), d = S.inc = S.inc || { txt: '', tk: '' };
    return head('Signaler un incident', 'Votre message est transmis à la direction', 1) +
      '<div class="entryCard"><b>Tâche concernée (facultatif)</b><select data-f="inctk" aria-label="Tâche concernée"><option value="">Aucune tâche</option>' + mt.map(function (x) { return '<option value="' + E(x.id) + '"' + (String(x.id) === String(d.tk) ? ' selected' : '') + '>' + E(incCut(x.l, 60)) + '</option>'; }).join('') + '</select>' +
      '<div class="discussionComposer"><div class="composerBubble"><textarea data-f="inctxt" rows="4" maxlength="1000" placeholder="Décrivez l’incident…" aria-label="Message">' + E(d.txt) + '</textarea><div class="rowActions"><button type="button" class="cmpSend" data-a="isend" aria-label="Envoyer"></button></div></div></div></div>' +
      '<div class="hint">Seule la direction lit votre message. N’y écrivez ni mot de passe ni renseignement sensible.</div>' +
      bt('Mes incidents (' + I.length + ')') + (I.length ? gl(I.map(function (x) { return gr(null, E(incCut(x.txt, 140)), E(incWhen(x.at)) + (x.tk != null ? ' · ' + (incTask(x) ? E(incCut(incTask(x), 40)) : 'tâche supprimée') : ''), filOn() ? 'incident:' + x.id : '', lblSt(x.st === 'done' ? { t: 'Réglé', c: G } : { t: 'Ouvert', c: O })); }).join('')) : '<div class="hint mgEmpty">Aucun incident signalé pour l’instant.</div>');
  }
  function filRow(x) { if (!filOn() || S.role === 'vis') return ''; var l = NOTES['inc-' + x.id] || []; return gr(null, 'Fil de messages', l.length ? plural(l.length, 'message') : 'Aucun message', 'fili:' + x.id); }
  function incSigPage(x) {
    var tn = incTask(x), dir = S.role === 'dir';
    return head('Incident signalé', 'Signalé par ' + E(incAuthor(x)), 1) +
      gl(gr(null, 'Date', E(incWhen(x.at))) + gr(null, 'Statut', x.st === 'done' ? 'Réglé' + (x.doneAt ? ' · ' + E(incWhen(x.doneAt)) : '') + (x.doneBy ? ' · ' + E(x.doneBy) : '') : 'Ouvert') + (x.tk != null ? gr(null, 'Tâche liée', tn ? E(tn) : 'Tâche supprimée') : '') + filRow(x)) +
      bt('Message') + '<div class="entryCard mgMsg">' + E(x.txt) + '</div>' +
      (x.tk != null && tk(x.tk) ? noteBlock(tk(x.tk)) : '') +
      (dir ? '<div class="mgCtl">' + (x.st === 'done' ? wide('Rouvrir', 'increo:' + x.id, false) : wide('Marquer réglé', 'incdone:' + x.id)) + '</div>' : '');
  }
  function incSend() {
    var i = S.inc = S.inc || { txt: '', tk: '' }, txt = String(i.txt || '').trim();
    if (i.busy) return;
    if (!txt) { toast('Écrivez votre message'); return; }
    if (!REAL()) { toast('Aperçu : aucun incident n’est envoyé.'); return; }
    var o = { op: 'incident.add', txt: txt }; if (i.tk) o.tk = i.tk;
    i.busy = true;
    post('/api/management/op', o).then(function (x) { i.busy = false; if (opDone(x)) { S.inc = { txt: '', tk: '' }; toast('Incident signalé à la direction.'); } else draw(); });
  }
  function incSet(id, op) { // Direction : le document local est d'abord enregistré (l'opération renvoie le document du serveur)
    flush(function () { runOps([{ op: op, id: id }], function () { toast(op === 'incident.done' ? 'Incident marqué comme réglé' : 'Incident rouvert'); }); });
  }
  function avanch() {
    var I = ids(), T_ = T.filter(function (t) { return I.indexOf(t.site) !== -1 && vt(t); });
    return head('Avancement', 'Tâches faites sur le total, par site', 1) + gl(I.map(function (k) { var l = T_.filter(function (t) { return t.site === k; }), d = l.filter(function (t) { return t.st === 'done'; }).length; return gr(null, E(siteName(k)), d + ' / ' + l.length + ' faites', '', '<b>' + (l.length ? Math.round(100 * d / l.length) : 0) + ' %</b>'); }).join(''));
  }
  function retard() {
    var I = ids(), l = T.filter(function (t) { return I.indexOf(t.site) !== -1 && vt(t) && t.late && t.st !== 'done' && (t.lateH || 0) >= thrH(); });
    return head('En retard', l.length ? l.length + ' tâche' + (l.length > 1 ? 's' : '') : '', 1) + (l.length ? '<div class="tasksPopList">' + l.map(trow).join('') + '</div>' + wide('Relancer', 'relance', false) : '<div class="entryCard"><b>Aucune tâche en retard</b></div>');
  }
  function aper(id) {
    var e = entOf(id); if (!e) return crumb('Groupe') + '<div class="hint">Entreprise introuvable.</div>';
    var ks = entSites(e), n = entNums(e), ei = ENT.indexOf(e);
    return crumb('Groupe') + '<div class="pageT mgPad">' + E(e.n) + '</div>' + stats([[n.t ? Math.round(100 * n.d / n.t) + ' %' : '0 %', 'Avancement'], [n.a, 'À traiter']]) + bt('Sites', ks.length ? 'Touchez un site pour l’ouvrir' : '') +
      (S.ed && (S.ed.k === 'site' || S.ed.k === 'ent') ? edForm() : '') +
      (ks.length ? gl(ks.map(function (k) { var x = st(k); return gr(null, E(siteName(k)), x.done + ' / ' + x.n + ' faites', 'site:' + k, '<b>' + (x.n ? Math.round(100 * x.done / x.n) : 0) + ' %</b>'); }).join('')) : '<div class="hint mgEmpty">Aucun site dans cette entreprise.</div>') +
      (S.ed ? '' : '<button class="cmpAdd" data-a="ed:site:-1:' + e.id + '"><b>+</b> Ajouter un site</button>' + wide('Modifier l’entreprise', 'ed:ent:' + ei, false));
  }
  function home() {
    var I = ids(), a = alerts(), inS = function (t) { return I.indexOf(t.site) !== -1; }, mgr = S.role === 'dir';
    var T_ = T.filter(function (t) { return inS(t) && vt(t); }), done = T_.filter(function (t) { return t.st === 'done'; }).length, late = T_.filter(function (t) { return t.late && t.st !== 'done' && (t.lateH || 0) >= thrH(); }).length;
    var pvl = mgr ? a.pend.filter(inS) : T_.filter(function (t) { return t.st === 'pending' && t.valBy === 'resp'; });
    var h = topLink() + (S.grp && S.stack.length > 1 ? crumb('Groupe') : '') + (mgr ? seg([['all', 'Tous']].concat(siteKeys().map(function (k) { return [k, E(siteName(k))]; })), SITES[S.filter] ? S.filter : 'all', 'flt') : '<div class="hint">' + E(siteName(rs())) + ' · votre site</div>') +
      stats([[T_.length ? Math.round(100 * done / T_.length) + ' %' : '0 %', 'Avancement', '', 'go:avanch'], [late, 'En retard', late ? R : '', 'go:retard'], [pvl.length, 'À valider', pvl.length ? O : '', 'go:valider']]) + jourLine() +
      sub([['today', 'Aujourd’hui'], ['team', 'Équipe'], ['plan', 'Planning'], ['res', 'Résultats']], S.tab, 'tab');
    if (S.tab === 'today') {
      var rows = [], pl = function (n) { return n > 1 ? 's' : ''; };
      if (pvl.length) rows.push([O, pvl.length + ' tâche' + pl(pvl.length) + ' à valider', 'Terminées, en attente d’accord', 'go:valider']);
      a.blk.filter(inS).forEach(function (t) { rows.push([R, 'Tâche bloquée', E(person(t.who).n) + ' · ' + E(t.msg) + ' · depuis ' + t.blockedH + ' h', 'person:' + t.who]); });
      var lt = a.late.filter(inS); if (lt.length) rows.push([R, lt.length + ' tâche' + pl(lt.length) + ' en retard', Object.keys(lt.reduce(function (m, t) { m[person(t.who).n] = 1; return m; }, {})).map(E).join(', '), 'relance']);
      var ce = a.cert.filter(function (c) { return I.indexOf(person(c.p).site) !== -1; }); if (ce.length) rows.push([O, ce.length + ' certificat' + pl(ce.length) + ' à renouveler', ce.map(function (c) { return E(person(c.p).n); }).join(', '), 'go:formation']);
      var nn = a.none.filter(inS); if (nn.length) rows.push([O, nn.length + ' tâche' + pl(nn.length) + ' sans personne', 'À assigner', 'go:assign']);
      var shown = S.allA ? rows : rows.slice(0, 3);
      h += bt('À traiter (' + rows.length + ')') + gl(shown.length ? shown.map(function (r) { return gr(dot(r[0]), r[1], r[2], r[3]); }).join('') + (rows.length > 3 ? '<div class="gr more" data-a="allA" role="button" tabindex="0"><div class="grow mgMore"><b>' + (S.allA ? 'Réduire' : 'Tout voir (' + rows.length + ')') + '</b></div></div>' : '') : gr(dot(G), 'Tout est à jour', 'Rien à traiter pour le moment'));
      if (mgr && S.filter === 'all') h += bt('Sites', 'Touchez un site pour le filtrer') + gl(siteKeys().map(function (k) { var x = st(k); return gr(null, E(siteName(k)), x.done + ' / ' + x.n + ' faites · ' + x.late + ' en retard', 'flt:' + k, '<b>' + (x.n ? Math.round(100 * x.done / x.n) : 0) + ' %</b>'); }).join(''));
      I.forEach(function (k) {
        var l = T_.filter(function (x) { return x.site === k; }); if (!l.length) return;
        if (I.length > 1) h += bt('Tâches · ' + E(siteName(k))) + '<div class="tasksPopList">' + l.map(trow).join('') + '</div>';
        else secs(l).forEach(function (sc) { var m = l.filter(function (x) { return x.sec === sc; }); if (m.length) h += bt(E(sc)) + '<div class="tasksPopList">' + m.map(trow).join('') + '</div>'; });
      });
      if (mgr && I.length === 1 && T_.length) h += '<button class="btn ghost mgDanger" data-a="slk:' + I[0] + '">' + (T_.every(function (x) { return x.lock; }) ? 'Déverrouiller tout le site' : 'Verrouiller tout le site') + '</button>';
    } else if (S.tab === 'team') {
      var tp = P.filter(function (p) { return I.indexOf(p.site) !== -1; });
      h += (tp.length ? gl(tp.map(function (p) { var s = pstat(p); return gr(av(p.n, 36), E(p.n), E(p.role) + (I.length > 1 ? ' · ' + E(siteName(p.site)) : '') + ' · <span style="color:' + s[1] + '">' + s[0] + '</span>', 'person:' + p.id); }).join('')) : '<div class="hint mgEmpty">Aucun employé dans ce site.</div>') +
        (mgr ? '<button class="cmpAdd" data-a="arr:' + I[0] + '"><b>+</b> Ajouter un employé</button>' : '') + (mgr && I.length === 1 ? (S.ed && S.ed.k === 'site' ? edForm() : wide('Modifier le site', 'ed:site:' + siteKeys().indexOf(I[0]), false)) : '') + (mgr ? gl(gr(null, 'Formation et conformité', 'Certificats de l’équipe', 'go:formation')) : '');
    } else if (S.tab === 'plan') {
      h += I.map(function (k) { return (I.length > 1 ? bt(E(siteName(k))) : '') + planView(k); }).join('');
    } else {
      h += bt('Objectifs') + (I.map(function (k) { return OB.filter(function (o) { return o.site === k && seeObj(o); }).map(function (o) { return objc(o); }).join(''); }).join('') || '<div class="hint">Aucun objectif visible.</div>') + gl(gr(null, 'Objectifs de l’activité', 'Ouvrir le module Objectifs', 'goalsmod')) + I.map(function (k) { return bilCard(k); }).join('');
    }
    return h;
  }
  function secs(l) { return Object.keys(l.reduce(function (m, t) { m[t.sec] = 1; return m; }, {})); }
  // Qui reprend l'équipe (champ heritier) : une personne reliée à un compte reprend l'activité et le module si la Direction supprime son compte (enregistré dans le document, champ heritier).
  function heritierCard() {
    var L = P.filter(function (x) { return x.uid && !x.ancien; }), known = L.some(function (x) { return x.uid === HER; });
    var o = [['', 'Aucun']].concat(L.map(function (x) { return [x.uid, x.n + (isResp(x) ? ' (responsable)' : '')]; })).concat(HER && !known ? [[HER, 'Compte non relié à une fiche']] : []);
    return '<div class="entryCard"><b>Qui reprend l’équipe si vous supprimez votre compte</b><select data-f="her:x" aria-label="Qui reprend l’équipe si vous supprimez votre compte">' + o.map(function (x) { return '<option value="' + E(x[0]) + '"' + (x[0] === HER ? ' selected' : '') + '>' + E(x[1]) + '</option>'; }).join('') + '</select><div class="hint">Seules les personnes reliées à un compte peuvent être choisies. Sans personne, les données de l’équipe sont effacées.</div></div>';
  }
  function reglages() {
    var nl = escLevels().length;
    var opt = S.opt ? gl(
      gr(null, 'Produits et prix', PROD.length ? plural(PROD.length, 'produit') : 'Aucun produit', 'go:prod') + gr(null, 'Tâches récurrentes', REC.length ? plural(REC.length, 'modèle') : 'Aucune tâche récurrente', 'go:rec') + gr(null, 'Aperçu par rôle', 'Voir le module comme un autre rôle', 'go:apercu') +
      gr(null, 'Objectifs', 'Ouvrir le module Objectifs de cette activité', 'goalsmod') + gr(null, 'Formation et conformité', CERT.length + ' formation' + (CERT.length > 1 ? 's' : '') + ' suivie' + (CERT.length > 1 ? 's' : ''), 'go:formation') +
      gr(null, 'Journal des changements', LOG.length + ' entrée' + (LOG.length > 1 ? 's' : '') + ' · exportable', 'go:journal') + gr(null, 'Qui est prévenu en cas d’incident', nl + ' niveau' + (nl > 1 ? 'x' : '') + ' · un délai par niveau', 'go:escalade') + gr(null, 'Seuil de retard', E((THL[THR] || {}).n || ''), 'go:seuils')) : '';
    return head('Réglages', '', 1) + gl(gr(null, 'Vocabulaire et postes', VOC.postes.length + ' poste' + (VOC.postes.length > 1 ? 's' : '') + ' · ' + VOC.sec.length + ' section' + (VOC.sec.length > 1 ? 's' : ''), 'go:voc') + gr(null, 'Droits des rôles', 'Responsable, Acteur, Visionneur', 'go:droits') + gr(null, 'Notifications par rôle', 'Qui reçoit quoi, et à quelle heure', 'go:notifs') + gr(null, 'Options', optSum(), 'go:opts')) + heritierCard() +
      '<button type="button" class="mgLink" data-a="opt" aria-expanded="' + (S.opt ? 'true' : 'false') + '">Plus de réglages ' + (S.opt ? '▴' : '▾') + '</button>' + opt;
  }
  // Page « Options » (Direction) : une ligne par option, éteinte par défaut ; chaque étape ajoute la sienne. Éteinte, rien de la fonction n'est visible ni accepté par le serveur.
  var OPTS = [['chrono', 'Chrono sur les tâches', 'Vos employés chronomètrent leurs tâches ; le temps se totalise par tâche et par objectif'], ['pointage', 'Pointage Arrivée/Départ', 'Vos employés pointent leur arrivée et leur départ ; vous voyez qui est présent'], ['fils', 'Fils de messages', 'Un fil de messages sur chaque tâche et chaque incident, visible par ses personnes seulement']];
  function optSum() { var on = OPTS.filter(function (o) { return OPT[o[0]] === 1; }); return on.length ? (on.length === 1 ? on[0][1] + ' : activé' : on.length + ' options activées') : 'Aucune option activée'; }
  function opts() {
    return head('Options', 'Activer une fonction du module', 1) + gl(OPTS.map(function (o) { return gr(null, o[1], o[2], null, '<button class="mini ' + (OPT[o[0]] === 1 ? 'on' : '') + '" data-a="osw:' + o[0] + '" aria-pressed="' + (OPT[o[0]] === 1 ? 'true' : 'false') + '" aria-label="' + E(o[1]) + '">' + (OPT[o[0]] === 1 ? 'Oui' : 'Non') + '</button>'); }).join('')) +
      '<div class="hint">Le temps chronométré par un employé est visible par son responsable et par la Direction, en total par tâche et par objectif.</div>';
  }
  function pvName(v) { var r = (respPerson() || {}).n, a = pn(meId('act')), x = pn(meId('vis')); return { grp: 'Direction du groupe', ent: 'Direction d’entreprise', resp: 'Responsable' + (r ? ' (' + r + ')' : ''), act: 'Acteur' + (a ? ' (' + a + ')' : ''), vis: 'Visionneur' + (x ? ' (' + x + ')' : '') }[v]; }
  function apercu() {
    var L = [['grp', 'Toutes les entreprises'], ['ent', 'Les sites d’une entreprise'], ['resp', 'Son site seulement'], ['act', 'Ses tâches'], ['vis', 'Lecture et cochage']];
    return head('Aperçu par rôle', 'Voir le module comme un autre rôle', 1) + (P.length ? '' : '<div class="hint mgEmpty">Ajoutez d’abord un site et des employés pour voir un aperçu.</div>') + gl(L.map(function (x) { return gr(null, pvName(x[0]), x[1], 'view:' + x[0], S.view === x[0] ? '<span class="hint">Affiché</span>' : ''); }).join('')) + '<div class="hint">Un bandeau vous permet de quitter l’aperçu à tout moment. Vos changements restent enregistrés.</div>';
  }
  // ---------- congés (28 déc. 2026, tâche 7) : l'employé demande des dates, son responsable direct ou la Direction accepte ou refuse ; le serveur fait foi (demandeur, droits, chevauchements) ----------
  // Absence du jour : posée à la main (ABS) ou congé accepté couvrant aujourd'hui (ABSC, calculé par le serveur, jamais enregistré par la Direction).
  function absOf(id) { return ABS[id] || (ABSC[id] ? 'en congé jusqu’au ' + cgD(ABSC[id]) : ''); }
  function cgD(s) { var a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return a ? new Date(+a[1], a[2] - 1, +a[3]).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
  function cgRange(c) { return c.from === c.to ? cgD(c.from) : 'du ' + cgD(c.from) + ' au ' + cgD(c.to); }
  function cgCanDec(c) { return S.role === 'dir' || (REAL() && S.role === 'resp' && c.p !== NET.me.personId && (person(c.p) || {}).boss === NET.me.personId); } // même règle que le serveur : Direction, ou responsable direct de la personne (jamais pour soi)
  function cgPending() { return CONG.filter(function (c) { return c.st === 'ask' && cgCanDec(c); }); }
  function cgLines() { // lignes d'accueil : « Demander un congé » (Acteur, Responsable) et « Demandes de congé (N) » (seulement s'il y en a en attente)
    var n = cgPending().length, ask = S.role !== 'dir' && S.role !== 'vis';
    return (ask || n) ? gl((ask ? gr(null, 'Demander un congé', 'Choisissez vos dates', 'go:conge') : '') + (n ? gr(null, 'Demandes de congé (' + n + ')', 'À accepter ou à refuser', 'go:conges', '<span class="hint" style="color:' + O + '">En attente</span>') : '')) : '';
  }
  function cgSt(x) { return lblSt(x === 'ok' ? { t: 'Acceptée', c: G } : x === 'no' ? { t: 'Refusée', c: R } : { t: 'En attente', c: O }); }
  function conge() {
    var id = meId(S.role), d = S.cg = S.cg || { from: '', to: '', why: '' }, L = CONG.filter(function (c) { return c.p === id; }).sort(function (a, b) { return a.from < b.from ? 1 : a.from > b.from ? -1 : 0; });
    return head('Demander un congé', 'Votre demande est transmise à votre responsable, ou à la direction', 1) +
      '<div class="entryCard"><b>Premier jour</b><input class="mgIn" type="date" data-f="cgfrom" value="' + E(d.from) + '" aria-label="Premier jour"><b>Dernier jour</b><input class="mgIn" type="date" data-f="cgto" value="' + E(d.to) + '" aria-label="Dernier jour">' +
      '<div class="discussionComposer"><div class="composerBubble"><textarea data-f="cgwhy" rows="3" maxlength="200" placeholder="Motif (facultatif)" aria-label="Motif">' + E(d.why) + '</textarea><div class="rowActions"><button type="button" class="cmpSend" data-a="cgsend" aria-label="Envoyer"></button></div></div></div></div>' +
      '<div class="hint">Une demande couvre 60 jours au plus. Une fois acceptée, vous êtes marqué(e) absent(e) pendant ces jours.</div>' +
      bt('Mes demandes (' + L.length + ')') + (L.length ? gl(L.map(function (c) { return gr(null, E(cgRange(c)), (c.why ? E(incCut(c.why, 80)) : 'Sans motif') + (c.dwhy ? ' · refus : ' + E(incCut(c.dwhy, 80)) : ''), '', cgSt(c.st) + (c.st === 'ask' ? '<button class="mini" data-a="cgcancel:' + E(c.id) + '">Annuler</button>' : '')); }).join('')) : '<div class="hint mgEmpty">Aucune demande pour l’instant.</div>');
  }
  function conges() {
    var L = cgPending().sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : 0; });
    return head('Demandes de congé', 'Acceptez ou refusez ; la personne est prévenue', 1) + (L.length ? L.map(function (c) {
      var open = S.cgNo === c.id;
      return '<div class="entryCard"><b>' + E(pn(c.p) || 'Ancien employé') + '</b><div class="hint">' + E(cgRange(c)) + '</div>' + (c.why ? '<div class="hint">Motif : ' + E(c.why) + '</div>' : '') +
        (open ? '<div class="discussionComposer"><div class="composerBubble"><textarea data-f="cgdwhy" rows="2" maxlength="200" placeholder="Motif du refus (facultatif)" aria-label="Motif du refus">' + E(S.cgWhy || '') + '</textarea><div class="rowActions"><button type="button" class="cmpSend" data-a="cgnosend:' + E(c.id) + '" aria-label="Refuser"></button></div></div></div><div class="row2 mgCtl"><button class="mini" data-a="cgnoback">Retour</button></div>'
          : '<div class="row2 mgCtl"><button class="mini" data-a="cgok:' + E(c.id) + '">Accepter</button><button class="mini" data-a="cgno:' + E(c.id) + '">Refuser</button></div>') + '</div>';
    }).join('') : '<div class="hint mgEmpty">Aucune demande en attente.</div>');
  }
  function cgSend() {
    var d = S.cg = S.cg || { from: '', to: '', why: '' };
    if (d.busy) return;
    if (!d.from || !d.to) { toast('Choisissez les deux dates'); return; }
    if (d.to < d.from) { toast('Le dernier jour précède le premier'); return; }
    if (!REAL()) { toast('Aperçu : aucune demande n’est envoyée.'); return; }
    d.busy = true;
    post('/api/management/op', { op: 'conge.ask', from: d.from, to: d.to, why: String(d.why || '').trim() }).then(function (x) { d.busy = false; if (opDone(x)) { S.cg = { from: '', to: '', why: '' }; toast('Demande envoyée.'); } else draw(); });
  }
  function cgOp(o, msg) { if (!REAL() && S.role !== 'dir') { toast('Aperçu : aucune décision n’est envoyée.'); return; } flush(function () { runOps([o], function () { S.cgNo = ''; S.cgWhy = ''; toast(msg); }); }); }
  // Accueil du Responsable (maquette « interface », 25 déc. 2026) : son équipe seulement ; il assigne à son équipe, jamais à d'autres ; aucun réglage du module.
  function actName() { return (acts().filter(function (x) { return x.id === ACT.cur; })[0] || {}).name || ''; }
  function rhome() {
    var r = respPerson(), k = rs(), T_ = T.filter(vt), done = T_.filter(function (t) { return t.st === 'done'; }).length;
    var late = T_.filter(function (t) { return t.late && t.st !== 'done' && (t.lateH || 0) >= thrH(); }).length, pv = T_.filter(function (t) { return t.st === 'pending' && t.valBy === 'resp'; }).length;
    var team = P.filter(function (x) { return r && x.id !== r.id && !x.ancien && inTeam(x); });
    return '<div class="pageT mgPad">' + E(actName()) + '</div>' +
      stats([[T_.length ? Math.round(100 * done / T_.length) + ' %' : '0 %', 'Avancement', '', 'go:avanch'], [pv, 'À valider', pv ? O : '', 'go:valider'], [late, 'En retard', late ? R : '', 'go:retard']]) + ptCard() + jourLine() +
      bt('Mon équipe') + (team.length ? gl(team.map(function (p) {
        var tt = T.filter(function (y) { return mine(y, p.id); }), l = tt.filter(function (y) { return y.late && y.st !== 'done'; }).length;
        return gr(av(p.n, 36), E(p.n), tt.filter(function (y) { return y.st === 'done'; }).length + ' / ' + tt.length + ' faites' + (l ? ' · ' + l + ' en retard' : ''), 'person:' + p.id);
      }).join('')) : '<div class="hint mgEmpty">Aucun employé dans votre équipe.</div>') +
      gl(gr(null, 'Signaler un incident', incOpen() ? plural(incOpen(), 'incident') + ' en cours' : 'Écrire à la direction', 'go:sig')) + cgLines() +
      wide('+ Assigner une tâche à mon équipe', 'go:assign', false) + '<div class="hint">La liste de personnes ne montre que les membres de votre équipe.</div>' + bilCard(k);
  }
  function objc(o, d) {
    d = d || 0;
    var par = OB.filter(function (z) { return z.id === o.parent; })[0];
    var ctl = S.role === 'dir' ? '<div class="row2 mgCtl"><button class="mini" data-a="ovz:' + o.id + '">Visible : ' + o.vis + '</button><button class="mini ' + (o.lock ? 'on' : '') + '" data-a="olk:' + o.id + '">' + (o.lock ? 'Verrouillé' : 'Libre') + '</button></div>' : '<div class="hint">' + (o.lock ? 'Verrouillé par la direction' : 'Modifiable') + '</div>';
    return '<div class="entryCard" style="margin-left:' + d * 14 + 'px;' + (d ? 'border-left:3px solid var(--purple)' : '') + '"><div class="row2"><div class="grow"><b>' + E(o.t) + '</b><div class="hint">' + o.lvl + (o.site ? ' · ' + E(siteName(o.site)) : '') + ' · échéance ' + E(o.due) + '</div></div><b>' + pctO(o) + ' %</b></div><div class="hint">' + o.val + ' / ' + o.cible + ' ' + E(o.unit) + '</div><div class="pbar"><i style="width:' + pctO(o) + '%"></i></div>' +
      (par && seeObj(par) ? '<div class="hint">Contribue à : ' + E(par.t) + '</div>' : '') + ctl + '</div>';
  }
  // ---------- accès à l'application (lien d'invitation) : fiche employé, liste Équipe ----------
  function inv(id) { return NET.invites.filter(function (x) { return x.personId === id; })[0]; }
  function fday(d) { var a = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return a ? new Date(+a[1], a[2] - 1, +a[3]).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' }) : ''; }
  // État de la fiche : ancien employé, compte relié, invitation en attente ou sans compte.
  function acctSt(p) { if (p.ancien) return { k: 'old', t: 'Ancien' }; if (p.uid) return { k: 'linked', t: 'Relié', c: G }; if (inv(p.id)) return { k: 'wait', t: 'Invitation envoyée', c: O }; return { k: 'none', t: 'Sans compte' }; }
  function lblSt(s) { return '<span class="hint"' + (s.c ? ' style="color:' + s.c + '"' : '') + '>' + s.t + '</span>'; }
  function accessBlock(p) {
    var s = acctSt(p), i = inv(p.id), body;
    if (s.k === 'old') body = '<span class="hint">Ancien employé' + (p.ancienDate ? ' · depuis le ' + E(fday(p.ancienDate)) : '') + '</span><div class="hint">Son compte n’est plus relié. Sa fiche et son historique restent chez vous.</div><div class="mgCtl">' + wide('Supprimer la fiche', 'delf:' + p.id, false) + '</div>';
    else if (s.k === 'linked') body = '<span class="hint" style="color:' + G + '">Compte relié</span><div class="hint">Cette personne voit ses tâches et sa fiche. Elle ne voit rien d’autre de cette activité.</div><div class="mgCtl">' + wide('Retirer l’accès', 'rmacc:' + p.id, false) + '</div>';
    else if (s.k === 'wait') {
      var d = Math.max(1, Math.ceil((new Date(i.expiresAt) - Date.now()) / DAY_MS)), u = NET.links[p.id];
      body = '<span class="hint" style="color:' + O + '">Invitation en attente · expire dans ' + d + ' jour' + (d > 1 ? 's' : '') + '</span>' +
        (u ? '<div class="mgUrl">' + E(u) + '</div><div class="row2 mgCtl">' + btn('Copier le lien', 'invcp:' + p.id) + btn('Révoquer', 'invr:' + p.id, false) + '</div>' : '<div class="hint">Le lien n’est montré qu’à sa création. Créez-en un nouveau pour le renvoyer.</div><div class="row2 mgCtl">' + btn('Nouveau lien', 'invc:' + p.id) + btn('Révoquer', 'invr:' + p.id, false) + '</div>') +
        '<div class="hint">Le lien ne sert qu’une fois. Un nouveau lien annule l’ancien.</div>';
    } else body = '<div class="hint">Cette personne n’a pas de compte relié à cette fiche. Créez un lien et envoyez-le-lui : elle crée son compte (ou se connecte) et accepte.</div><div class="mgCtl">' + wide('Créer le lien d’invitation', 'invc:' + p.id) + '</div>';
    return bt('Accès à l’application') + '<div class="entryCard">' + body + '</div>';
  }
  function pers(id) {
    var p = person(id); if (!p) return head('', '', 1) + '<div class="hint">Personne introuvable.</div>';
    var t = T.filter(function (x) { return mine(x, id); }), b = t.filter(function (x) { return x.st === 'blocked'; })[0];
    var n = function (s) { return t.filter(function (y) { return y.st === s; }).length; };
    return head('', '', 1) + (S.ed && S.ed.k === 'emp' ? edForm() : '') + '<div class="row2 mgPad">' + av(p.n, 48) + '<div class="grow"><b>' + E(p.n) + '</b><div class="hint">' + E(p.role) + ' · ' + E(siteName(p.site)) + (p.boss && person(p.boss) ? ' · responsable : ' + E(pn(p.boss)) : '') + ' · ' + (absOf(id) ? 'absent(e) · ' + E(absOf(id)) : 'présent(e)') + '</div></div></div>' + (S.role === 'dir' && !REAL() ? accessBlock(p) : '') +
      '<div class="row2 mgKpis"><div class="entryCard grow"><b>' + n('done') + ' / ' + t.length + '</b><div class="hint">faites</div></div><div class="entryCard grow"><b style="color:' + R + '">' + n('blocked') + '</b><div class="hint">bloquée</div></div><div class="entryCard grow"><b>' + n('pending') + '</b><div class="hint">à valider</div></div></div>' +
      (b ? '<div class="entryCard" style="border-color:' + R + '"><b>' + E(b.l) + '</b><div class="hint" style="color:' + R + '">Bloquée : « ' + E(b.msg) + ' »</div><div class="row2 mgCtl">' + btn('Répondre', 'reply:' + b.id, false) + btn('Réassigner', 'reas:' + b.id, false) + '</div></div>' : '') +
      '<div class="tasksPopList">' + (t.filter(function (y) { return y !== b; }).map(trow).join('') || '<div class="hint">Aucune tâche assignée.</div>') + '</div>' + certCard(id) +
      (p.ancien ? '' : wide('+ Assigner une tâche à ' + E(p.n), 'add:' + id) + wide(ABS[id] ? 'Marquer présent(e)' : 'Marquer absent(e)', 'abs:' + id, false)) + (S.role === 'dir' ? wide('Modifier l’employé', 'ed:emp:' + P.indexOf(p), false) + (p.ancien ? '' : wide('Départ de l’employé', 'dep:' + id, false)) : '');
  }
  function valider() {
    var l = T.filter(function (x) { return x.st === 'pending' && vt(x) && (S.role === 'dir' ? x.valBy !== 'resp' : x.valBy === 'resp'); });
    return head('Valider', l.length ? l.length + ' tâche' + (l.length > 1 ? 's' : '') + ' en attente de ' + (S.role === 'dir' ? 'votre accord' : 'votre validation') : '', 1) +
      (l.length ? l.map(function (t) { return '<div class="entryCard"><b>' + E(t.l) + '</b><div class="hint">' + E(pn(t.who)) + ' · ' + E(siteName(t.site)) + ' · ' + E(t.ago || '') + '</div><div class="row2 mgCtl">' + btn('Refuser', 'no:' + t.id, false) + '<span class="grow"></span>' + btn('Valider', 'ok:' + t.id) + '</div></div>'; }).join('') + wide('Tout valider (' + l.length + ')', 'okall') + (S.role === 'dir' ? wide('Déléguer aux responsables', 'dlg', false) : '') : '<div class="entryCard"><b>Tout est validé</b></div>');
  }
  function assign() {
    var l = T.filter(function (x) { return !x.who && x.st !== 'done' && vt(x); });
    return head('Assigner', 'Tâches sans personne', 1) + (l.map(function (t) { return '<div class="entryCard"><b>' + E(t.l) + '</b><div class="hint">' + E(siteName(t.site)) + '</div><div class="row2 mgChips">' + P.filter(function (p) { return p.site === t.site && !absOf(p.id) && !p.ancien && (S.role === 'dir' || (!isResp(p) && inTeam(p))); }).map(function (p) { return '<button class="mini" data-a="set:' + t.id + ':' + p.id + '">' + E(p.n) + '</button>'; }).join('') + '</div></div>'; }).join('') || '<div class="entryCard"><b>Tout est assigné</b></div>');
  }
  function droits() {
    return head('Droits des rôles', 'Réglables par la direction', 1) + [['resp', 'Responsable'], ['act', 'Acteur'], ['vis', 'Visionneur']].map(function (rn) {
      return '<div class="entryCard"><b>' + rn[1] + '</b>' + Object.keys(PL).map(function (k) { return '<div class="row2 mgCtl"><div class="grow hint">' + PL[k] + '</div><button class="mini ' + (PERM[rn[0]][k] ? 'on' : '') + '" data-a="pm:' + rn[0] + ':' + k + '">' + (PERM[rn[0]][k] ? 'Oui' : 'Non') + '</button></div>'; }).join('') + '</div>';
    }).join('') + '<div class="hint">Les droits sont hérités vers le bas : un site suit son entreprise.</div>';
  }
  // Bilan envoyé : copie figée { l: [{ n, p, q }], t } ; ancien format { idProduit: quantité } lu avec les prix d'exemple d'origine.
  function bilTot(b) { return Array.isArray(b.l) ? +b.t || 0 : Object.keys(b).reduce(function (a, id) { return a + (+b[id] || 0) * (LEG[id] || 0); }, 0); }
  function bilCopy(d) { var l = PROD.filter(function (p) { return d[p.id] > 0; }).map(function (p) { return { n: p.n, p: p.p, q: d[p.id] }; }); return { l: l, t: Math.round(l.reduce(function (a, x) { return a + x.p * x.q; }, 0) * 100) / 100 }; }
  function bilCard(k) {
    var b = BIL[k], tot = b ? bilTot(b) : 0;
    return '<div class="entryCard mgBilan"><div class="row2">' + dot(b ? G : O) + '<div class="grow"><b>Bilan de fin de journée</b><div class="hint">' + (b ? 'Reçu : ' + money(tot) + ' $ de ventes' : 'Total vendu à saisir par l’employé') + '</div></div>' + btn(b ? 'Modifier' : 'Saisir', 'bs:' + k, false) + '</div></div>';
  }
  function saisie(k) {
    var d = S.draft[k] = S.draft[k] || {}, w = (P.filter(function (x) { return x.site === k && !isResp(x); })[0] || {}).n || '', tot = PROD.reduce(function (a, p) { return a + (d[p.id] || 0) * p.p; }, 0);
    var ent = head('Bilan de fin de journée', (w ? E(w) + ' · ' : '') + E(siteName(k)), 1);
    if (!PROD.length) return ent + '<div class="hint mgEmpty">' + (S.role === 'dir' ? 'Aucun produit. Ajoutez vos produits et leurs prix pour saisir le bilan de fin de journée.' : 'Aucun produit n’est encore défini pour le bilan de fin de journée.') + '</div>' + (S.role === 'dir' ? gl(gr(null, 'Produits et prix', 'Ajouter vos produits', 'go:prod')) : '');
    return ent + '<div class="entryCard"><div class="pageS">Saisissez le total vendu aujourd’hui pour chaque produit.</div>' +
      PROD.map(function (p) { return '<div class="row2 mgQty"><div class="grow"><b>' + E(p.n) + '</b><div class="hint">' + money(p.p) + ' $</div></div><button class="mini" data-a="q:' + k + ':' + p.id + '-" aria-label="Retirer un ' + E(p.n) + '">−</button><b class="mgNum">' + (d[p.id] || 0) + '</b><button class="mini" data-a="q:' + k + ':' + p.id + '+" aria-label="Ajouter un ' + E(p.n) + '">+</button></div>'; }).join('') +
      '<div class="row2"><div class="grow"><b>Résultat du jour</b></div><b class="mgTotal">' + money(tot) + ' $</b></div></div>' + wide('Envoyer le bilan', 'bsend:' + k);
  }
  function planView(k) {
    var ps = P.filter(function (p) { return p.site === k; });
    var wd = (new Date().getDay() + 6) % 7;
    return '<div class="entryCard"><div class="row2 mgPlanH"><div class="mgPlanN"></div>' + DAYS.map(function (d, i) { return '<div class="grow hint mgPlanD' + (i === wd ? ' now' : '') + '">' + d + '</div>'; }).join('') + '<div class="mgPlanT hint">h</div></div>' +
      ps.map(function (p) {
        var pl = PLAN[p.id] || ['R', 'R', 'R', 'R', 'R', 'R', 'R'], h = pl.filter(function (x) { return x === 'M' || x === 'S'; }).length * 8;
        return '<div class="row2 mgPlanR"><div class="mgPlanN hint"><b>' + E(p.n) + '</b></div>' + pl.map(function (c, i) { var a = i === wd && absOf(p.id); return '<button class="mgCell c' + c + (a ? ' abs' : '') + (i === wd ? ' now' : '') + '" aria-label="' + E(p.n) + ' ' + DAYS[i] + '" data-a="cell:' + p.id + ':' + i + '"">' + (a ? 'A' : c === 'R' ? '' : c) + '</button>'; }).join('') + '<div class="mgPlanT hint">' + h + '</div></div>';
      }).join('') + '<div class="hint">M matin 6 h à 14 h · S soir 12 h à 20 h · C congé · A absent aujourd’hui. Touchez une case pour la changer. La colonne h donne les heures prévues, reprises par le module Chrono.</div></div>';
  }
  function arrivee() { return head('Arrivée d’un employé', 'Nom, poste, site et responsable direct', 1) + (S.ed && S.ed.k === 'emp' ? edForm() : '') + '<div class="hint">L’invitation par courriel n’est pas encore envoyée : l’employé est ajouté à l’équipe.</div>'; }
  function formation() {
    var L = CERT.filter(function (c) { return person(c.p) && scope().indexOf(person(c.p).site) !== -1; });
    var add = S.ed && S.ed.k === 'cert' ? edForm() : P.length ? '<button class="cmpAdd" data-a="ed:cert:-1"><b>+</b> Ajouter une formation</button>' : '<div class="hint mgEmpty">Aucune personne dans l’équipe : ajoutez d’abord un employé pour suivre sa formation.</div>';
    return head('Formation et conformité', L.length + ' formation' + (L.length > 1 ? 's' : '') + ' suivie' + (L.length > 1 ? 's' : ''), 1) + add + (L.length ? '' : '<div class="hint mgEmpty">Aucune formation suivie pour l’instant.</div>') + L.slice().sort(function (a, b) { return cd(a) - cd(b); }).map(function (c) {
      var d = cd(c), x = d < 0 ? ['Expiré', R] : d <= 30 ? ['Expire bientôt', O] : ['Valide', G], pr = person(c.p), i = CERT.indexOf(c);
      return '<div class="entryCard mgLk" data-a="ed:cert:' + i + '" role="button" tabindex="0"><div class="row2">' + dot(x[1]) + '<div class="grow"><b>' + E(pr.n) + ' · ' + E(c.n) + '</b><div class="hint">' + (d < 0 ? 'Expiré depuis ' + (-d) + ' jours' : x[0] + ' · dans ' + d + ' jours') + ' (' + E(c.exp) + ')' + (c.freq ? ' · tous les ' + c.freq + ' mois' : '') + '</div></div><span class="hint">›</span></div>' + (d <= 30 ? '<div class="row2 mgCtl">' + btn('Rappeler', 'crm:' + i, false) + btn('Marquer renouvelé', 'crn:' + i) + '</div>' : '') + '</div>';
    }).join('') + '<div class="hint">Touchez une formation pour la modifier ou la supprimer. Une alerte apparaît dans « À traiter » 30 jours avant l’expiration.</div>';
  }
  function certCard(id) {
    var L = CERT.filter(function (c) { return c.p === id; }); if (!L.length) return '';
    return '<div class="entryCard"><b>Formation et conformité</b>' + L.map(function (c) { var d = cd(c); return '<div class="row2 mgCtl">' + dot(d < 0 ? R : d <= 30 ? O : G) + '<div class="grow hint">' + E(c.n) + ' · ' + (d < 0 ? 'expiré' : 'dans ' + d + ' jours') + '</div></div>'; }).join('') + '</div>';
  }
  function escLevels() {
    var L = P.filter(function (p) { return isResp(p); }).map(function (p) { return { k: 'resp:' + p.id, n: 'Responsable' + ' · ' + p.n + (SITES[p.site] ? ' (' + SITES[p.site].n + ')' : ''), d: 0 }; }); // la hiérarchie (responsable direct) fixe qui est au-dessus de l'équipe
    var b = +ESC.delay || 2;
    L.push({ k: 'dir', n: 'Direction de l’entreprise', d: b });
    if (ESC.grp) L.push({ k: 'grp', n: 'Direction du groupe', d: b * 2 });
    return L;
  }
  function escH(k) { var v = ESC.lv && ESC.lv[k]; if (v !== undefined && v !== null && v !== '' && !isNaN(+v)) return +v; var l = escLevels().filter(function (x) { return x.k === k; })[0]; return l ? l.d : (+ESC.delay || 2) * 2; }
  function escalade() {
    var L = escLevels();
    return head('Qui est prévenu en cas d’incident', 'Une tâche bloquée remonte, niveau par niveau, jusqu’à la direction', 1) +
      '<div class="entryCard"><div class="row2"><div class="grow"><b>Prévenir la direction du groupe</b></div><button class="mini ' + (ESC.grp ? 'on' : '') + '" data-a="escg">' + (ESC.grp ? 'Active' : 'Inactive') + '</button></div></div>' +
      '<h2 class="sectionTitle mgSec">Délai par niveau</h2>' + L.map(function (x) {
        return '<div class="entryCard"><div class="row2"><div class="grow"><b>' + E(x.n) + '</b><div class="hint">Atteint après ce nombre d’heures de blocage</div></div><input class="mgIn" type="number" min="0" max="999" step="0.5" inputmode="decimal" data-f="esc:' + E(x.k) + '" value="' + escH(x.k) + '" aria-label="Délai en heures : ' + E(x.n) + '"><span class="hint">h</span></div></div>';
      }).join('') + '<div class="hint">Une ligne par niveau : un responsable par personne au-dessus de l’équipe, puis la direction. Saisissez le délai de votre choix.</div>' +
      gl(gr(null, 'Incidents remontés', 'Voir les tâches bloquées qui ont atteint un niveau', 'go:incidents')) + wide('Simuler 2 h de plus', 'escsim', false);
  }
  function incidents() {
    var L = escLevels();
    var lvl = function (h) { var r = 'Aucun niveau'; L.slice().sort(function (a, b) { return escH(a.k) - escH(b.k); }).forEach(function (x) { if (escH(x.k) <= h) r = x.n; }); return r; };
    var I = T.filter(function (t) { return t.st === 'blocked' && ESC.grp && t.blockedH >= escH('grp'); });
    return head('Incidents remontés', 'Tâches bloquées qui ont atteint le délai prévu', 1) +
      (I.length ? gl(I.map(function (t) { return gr(null, E(t.l), E((SITES[t.site] || {}).n || '') + ' · ' + E(person(t.who).n) + ' · bloquée depuis ' + t.blockedH + ' h · niveau : ' + E(lvl(t.blockedH)) + (t.msg ? ' · ' + E(t.msg) : '')); }).join('')) : '<div class="hint mgEmpty">Aucun incident remonté.</div>') +
      '<button class="mgLink" data-a="go:escalade">Qui est prévenu ›</button>';
  }
  function notifs() {
    return head('Notifications par rôle', 'Qui reçoit quoi, et à quelle heure', 1) + '<div class="entryCard"><div class="row2 mgNH"><div class="grow"></div>' + NR.map(function (r) { return '<div class="mgNC hint"><b>' + r + '</b></div>'; }).join('') + '</div>' +
      NT.map(function (t, i) { return '<div class="row2 mgNR"><div class="grow hint">' + t + '<br><input class="mgIn" type="time" data-f="nh:' + i + '" value="' + E(NOTIF.hrs[i] || '') + '" aria-label="Heure : ' + E(t) + '"></div>' + NR.map(function (r, j) { return '<div class="mgNC"><button class="mini ' + (NOTIF.on[i + '|' + j] ? 'on' : '') + '" data-a="nt:' + i + ':' + j + '">' + (NOTIF.on[i + '|' + j] ? 'Oui' : 'Non') + '</button></div>'; }).join('') + '</div>'; }).join('') + '</div>' +
      '<div class="hint">Choisissez l’heure de chaque notification. Sans heure, elle part dès que l’événement a lieu.</div>';
  }
  var AL = { ajout: 'Ajout', modif: 'Modification', suppr: 'Suppression' };
  function jfilter(l) { return (S.jf.who === 'all' || l.who === S.jf.who) && (S.jf.per === 'all' || isToday(l)) && (S.jf.act === 'all' || (l.a || 'modif') === S.jf.act); }
  function journal() {
    var L = LOG.filter(jfilter), whos = uniq(LOG.map(function (l) { return l.who; }));
    return head('Journal des changements', 'Qui a changé quoi, quand, et de quelle valeur à quelle valeur', 1) + seg([['all', 'Tout le monde']].concat(whos.map(function (w) { return [encodeURIComponent(w), E(w)]; })), S.jf.who === 'all' ? 'all' : encodeURIComponent(S.jf.who), 'jf') +
      seg([['all', 'Toute la période'], ['today', 'Aujourd’hui']], S.jf.per, 'jp') + seg([['all', 'Tout'], ['ajout', 'Ajouts'], ['modif', 'Modifications'], ['suppr', 'Suppressions']], S.jf.act, 'ja') +
      (L.length ? '' : '<div class="hint mgEmpty">Aucun changement enregistré pour l’instant.</div>') +
      L.map(function (l) { return '<div class="entryCard"><div class="row2"><b>' + E(l.who) + '</b><span class="grow"></span><span class="hint">' + E(dayLbl(l)) + ' · ' + E(l.t) + '</span></div><div class="hint"><b>' + AL[l.a || 'modif'] + '</b>' + (l.k ? ' · ' + E(l.k) : '') + '</div><div class="hint">' + E(l.w) + '</div>' + (l.b || l.f ? '<div class="hint">Avant : ' + E(l.b || '—') + '</div><div class="hint">Après : ' + E(l.f || '—') + '</div>' : '') + '</div>'; }).join('') + wide('Exporter (' + L.length + ' lignes, CSV)', 'jx');
  }
  function sel(name, opts, cur) { return '<select data-f="' + name + '" aria-label="' + E(name) + '">' + opts.map(function (o) { return '<option value="' + E(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + E(o[1]) + '</option>'; }).join('') + '</select>'; }
  function fld(label, name, val, type, extra) { return '<b>' + label + '</b><input data-f="' + name + '" type="' + (type || 'text') + '" value="' + E(val) + '"' + (extra || '') + ' aria-label="' + E(label) + '">'; }
  function uid(pre) { return pre + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function edInit(k, i, z) {
    if (k === 'ent') return { n: i >= 0 ? ENT[i].n : '' };
    if (k === 'site') { var sk = i >= 0 ? siteKeys()[i] : ''; return i >= 0 ? { n: SITES[sk].n, ent: siteEnt(sk) } : { n: '', ent: z || (ENT[0] || {}).id || '' }; }
    if (k === 'emp') { if (i >= 0) return { n: P[i].n, role: P[i].role, site: P[i].site, boss: P[i].boss || '' }; var st0 = z && SITES[z] ? z : siteKeys()[0], rp0 = P.filter(function (x) { return x.site === st0 && isResp(x); })[0]; return { n: '', role: VOC.postes[0] || '', site: st0, boss: rp0 ? rp0.id : '' }; }
    if (k === 'lv') return i >= 0 ? Object.assign({}, VOC.lv[i]) : { n: '', h: '' };
    if (k === 'poste') return { n: i >= 0 ? VOC.postes[i] : '' };
    if (k === 'sec') return { n: i >= 0 ? VOC.sec[i] : '' };
    if (k === 'thr') return i >= 0 ? { n: THL[i].n, h: THL[i].h } : { n: '', h: 1 };
    if (k === 'rec') return i >= 0 ? { n: REC[i].l, who: REC[i].who || '', site: REC[i].site || '', days: REC[i].days.slice(), chk: REC[i].chk.map(function (c) { return c.l; }).join('\n') } : { n: '', who: '', site: z || siteKeys()[0] || '', days: [], chk: '' };
    if (k === 'prod') return i >= 0 ? { n: PROD[i].n, p: PROD[i].p } : { n: '', p: '' };
    return i >= 0 ? Object.assign({}, CERT[i]) : { p: P[0] ? P[0].id : '', n: '', exp: '', freq: 12 };
  }
  var EDT = { lv: 'Niveau', poste: 'Poste', sec: 'Section', thr: 'Seuil de retard', prod: 'Produit', rec: 'Tâche récurrente', cert: 'Formation', ent: 'Entreprise', site: 'Site', emp: 'Employé' };
  function edForm() {
    var e = S.ed, v = e.v, f = '';
    if (e.k === 'lv') f = fld('Nom', 'n', v.n, 'text', ' maxlength="40"') + fld('Description', 'h', v.h, 'text', ' maxlength="80"');
    else if (e.k === 'poste' || e.k === 'sec') f = fld('Nom', 'n', v.n, 'text', ' maxlength="40"');
    else if (e.k === 'ent') f = fld('Nom de l’entreprise', 'n', v.n, 'text', ' maxlength="80"');
    else if (e.k === 'site') f = fld('Nom du site', 'n', v.n, 'text', ' maxlength="80"') + '<b>Entreprise</b>' + sel('ent', ENT.map(function (x) { return [x.id, x.n]; }), v.ent);
    else if (e.k === 'emp') {
      var no = e.i >= 0 ? [P[e.i].id].concat(P.filter(function (q) { return chain(q).indexOf(P[e.i].id) !== -1; }).map(function (q) { return q.id; })) : [];
      f = fld('Nom', 'n', v.n, 'text', ' maxlength="80" placeholder="Prénom et nom"') + '<b>Poste</b>' + (VOC.postes.length ? sel('role', VOC.postes.map(function (x) { return [x, x]; }), v.role) : '<div class="hint">Aucun poste : ajoutez-en dans Réglages, Vocabulaire et postes.</div>') +
        '<b>Site</b>' + sel('site', siteKeys().map(function (k) { return [k, siteName(k)]; }), v.site) + '<b>Responsable direct</b>' + sel('boss', [['', 'Aucun']].concat(P.filter(function (q) { return no.indexOf(q.id) === -1; }).map(function (q) { return [q.id, q.n + ' · ' + q.role]; })), v.boss);
    }
    else if (e.k === 'rec') f = fld('Titre', 'n', v.n, 'text', ' maxlength="80"') + '<b>Site</b>' + sel('site', siteKeys().map(function (k) { return [k, siteName(k)]; }), v.site) + '<b>Personne</b>' + sel('who', [['', 'Personne (non affiliée)']].concat(P.filter(function (q) { return !q.ancien; }).map(function (q) { return [q.id, q.n]; })), v.who) +
      '<b>Jours</b><div class="row2 mgRecDays">' + DAYS.map(function (d, i) { var wd = (i + 1) % 7; return '<button class="mini' + (v.days.indexOf(wd) !== -1 ? ' on' : '') + '" data-a="recd:' + wd + '" aria-pressed="' + (v.days.indexOf(wd) !== -1) + '">' + d + '</button>'; }).join('') + '</div><div class="hint">Aucun jour choisi : la tâche revient chaque jour.</div>' +
      '<b>Points à cocher</b><textarea data-f="chk" rows="4" aria-label="Points à cocher (un par ligne)" placeholder="Un point par ligne, 20 au plus">' + E(v.chk) + '</textarea>';
    else if (e.k === 'prod') f = fld('Nom du produit', 'n', v.n, 'text', ' maxlength="60"') + fld('Prix unitaire ($)', 'p', v.p, 'number', ' min="0" max="1000000" step="0.01" inputmode="decimal"');
    else if (e.k === 'thr') f = fld('Nom du niveau', 'n', v.n, 'text', ' maxlength="40"') + fld('Retard avant alerte (heures)', 'h', v.h, 'number', ' min="0" max="999" step="0.5" inputmode="decimal"');
    else f = '<b>Personne</b><select data-f="p" aria-label="Personne">' + P.map(function (x) { return '<option value="' + E(x.id) + '"' + (x.id === v.p ? ' selected' : '') + '>' + E(x.n) + '</option>'; }).join('') + '</select>' + fld('Formation ou certificat', 'n', v.n, 'text', ' maxlength="80"') + fld('Date d’expiration', 'exp', v.exp, 'date') + fld('Fréquence de renouvellement (mois, 0 = aucune)', 'freq', v.freq, 'number', ' min="0" max="120" step="1" inputmode="numeric"');
    return '<div class="entryCard"><div class="sectionTitle mgFT">' + (e.i >= 0 ? 'Modifier' : 'Ajouter') + ' : ' + EDT[e.k].toLowerCase() + '</div>' + f + '<div class="row2 mgCtl">' + (e.i >= 0 ? btn('Supprimer', 'eddel', false) : '') + '<span class="grow"></span>' + btn('Annuler', 'edno', false) + btn('Enregistrer', 'edsave') + '</div></div>';
  }
  function edDesc(k, o) {
    if (o == null) return '';
    if (k === 'lv') return o.n + (o.h ? ' (' + o.h + ')' : '');
    if (k === 'thr') return o.n + ' : ' + o.h + ' h';
    if (k === 'rec') return o.l + ' · ' + recDays(o) + (o.chk.length ? ' · ' + plural(o.chk.length, 'point') : '');
    if (k === 'prod') return o.n + ' : ' + money(o.p) + ' $';
    if (k === 'ent') return o.n;
    if (k === 'site') return o.n + ' · ' + ((entOf(o.ent) || {}).n || 'sans entreprise');
    if (k === 'emp') return o.n + ' · ' + o.role + ' · ' + siteName(o.site) + (o.boss && person(o.boss) ? ' · responsable : ' + pn(o.boss) : '');
    if (k === 'cert') return (person(o.p) ? person(o.p).n : '?') + ' · ' + o.n + ' · expire le ' + o.exp + (o.freq ? ' · tous les ' + o.freq + ' mois' : ' · sans renouvellement');
    return String(o);
  }
  function edList(k) { return k === 'lv' ? VOC.lv : k === 'poste' ? VOC.postes : k === 'sec' ? VOC.sec : k === 'thr' ? THL : k === 'prod' ? PROD : k === 'rec' ? REC : CERT; }
  function plural(n, w) { return n + ' ' + w + (n > 1 ? 's' : ''); }
  // Retire un employé sans rien laisser d'orphelin : tâches ouvertes confiées à `to` (ou sans personne), subordonnés rattachés à son propre responsable, formations, planning, absence et délai d'escalade effacés.
  function removePerson(p, to) {
    T.forEach(function (t) { if (t.who === p.id) t.who = t.st !== 'done' && to ? to : null; if (t.co) { t.co = t.co.filter(function (c) { return c !== p.id && c !== t.who; }); if (!t.co.length) delete t.co; } });
    P.forEach(function (q) { if (q.boss === p.id) q.boss = p.boss && p.boss !== q.id ? p.boss : ''; });
    P.splice(P.indexOf(p), 1); CERT = CERT.filter(function (c) { return c.p !== p.id; }); delete PLAN[p.id]; delete ABS[p.id]; delete ESC.lv['resp:' + p.id];
  }
  function orgSave() {
    var e = S.ed, v = e.v, n = String(v.n || '').trim(), old = null, before = null, it, ok = true;
    if (!n) { toast('Saisissez un nom'); return; }
    var same = function (a) { return String(a).toLowerCase() === n.toLowerCase(); };
    if (e.k === 'ent') {
      if (ENT.some(function (x, j) { return j !== e.i && same(x.n); })) { toast('Cette entreprise existe déjà'); return; }
      old = e.i >= 0 ? ENT[e.i] : null; before = old && Object.assign({}, old);
      if (old) old.n = n; else ENT.push(old = { id: uid('e'), n: n, c: 'var(--purple)' });
      it = old;
    } else if (e.k === 'site') {
      if (!entOf(v.ent)) { toast('Choisissez une entreprise'); return; }
      var ks = siteKeys(), sk = e.i >= 0 ? ks[e.i] : '';
      if (ks.some(function (k) { return k !== sk && siteEnt(k) === v.ent && same(siteName(k)); })) { toast('Ce site existe déjà dans cette entreprise'); return; }
      before = sk ? { n: SITES[sk].n, ent: siteEnt(sk) } : null;
      if (sk) { SITES[sk].n = n; SITES[sk].ent = v.ent; } else SITES[uid('s')] = { n: n, ent: v.ent };
      it = { n: n, ent: v.ent };
    } else {
      if (VOC.postes.indexOf(v.role) === -1) { toast('Choisissez un poste'); return; }
      if (!SITES[v.site]) { toast('Choisissez un site'); return; }
      old = e.i >= 0 ? P[e.i] : null;
      var boss = v.boss || '';
      if (boss && (!person(boss) || (old && (boss === old.id || chain(person(boss)).indexOf(old.id) !== -1)))) { toast('Ce responsable créerait une boucle dans la hiérarchie'); return; }
      if (old && old.site !== v.site && T.some(function (t) { return t.who === old.id && t.st !== 'done'; })) { toast('Confiez d’abord ses tâches en cours à un collègue avant de changer son site'); return; }
      before = old && Object.assign({}, old);
      if (old) { old.n = n; old.role = v.role; old.site = v.site; old.boss = boss; it = old; }
      else { it = { id: uid('n'), n: n, role: v.role, site: v.site, boss: boss, c: 'var(--purple)' }; P.push(it); PLAN[it.id] = ['M', 'M', 'M', 'M', 'M', 'R', 'R']; }
    }
    S.ed = null;
    lg(EDT[e.k] + ' « ' + n + ' » ' + (before ? 'modifié' : 'ajouté'), { a: before ? 'modif' : 'ajout', k: EDT[e.k], b: before ? edDesc(e.k, before) : '', f: edDesc(e.k, it) });
    toast(before ? 'Modification enregistrée' : 'Ajout enregistré');
    if (e.k === 'emp' && !before && cur().p === 'arrivee') S.stack.pop();
  }
  function orgDel() {
    var e = S.ed, old, nm, msg = '', go;
    if (e.k === 'ent') {
      old = ENT[e.i]; if (!old) return; nm = old.n; var ns = entSites(old).length;
      if (ns) { toast('Cette entreprise compte ' + plural(ns, 'site') + ' : supprimez-les ou changez leur entreprise d’abord'); return; }
      go = function () { ENT.splice(ENT.indexOf(old), 1); };
    } else if (e.k === 'site') {
      var k = siteKeys()[e.i]; old = SITES[k]; if (!old) return; nm = old.n;
      var ne = P.filter(function (x) { return x.site === k; }).length, nt = T.filter(function (x) { return x.site === k; }).length, no = OB.filter(function (x) { return x.site === k; }).length;
      if (ne || nt || no) { toast('Ce site compte ' + [ne ? plural(ne, 'employé') : '', nt ? plural(nt, 'tâche') : '', no ? plural(no, 'objectif') : ''].filter(Boolean).join(', ') + ' : déplacez-les ou retirez-les d’abord'); return; }
      go = function () { delete SITES[k]; delete BIL[k]; delete S.draft[k]; if (S.filter === k) S.filter = 'all'; };
    } else {
      old = P[e.i]; if (!old) return; nm = old.n;
      var open = T.filter(function (t) { return t.who === old.id && t.st !== 'done'; }).length, subs = P.filter(function (q) { return q.boss === old.id; }).length;
      if (open) { toast(nm + ' a ' + plural(open, 'tâche') + ' en cours : utilisez « Départ de l’employé » pour les confier à un collègue'); return; }
      if (subs) msg = ' ' + plural(subs, 'subordonné') + ' auront pour responsable ' + (old.boss && person(old.boss) ? pn(old.boss) : 'personne') + '.';
      go = function () { removePerson(old, null); if (cur().p === 'pers') S.stack.pop(); };
    }
    var snap = e.k === 'site' ? { n: old.n, ent: siteEnt(siteKeys()[e.i]) } : Object.assign({}, old), b = edDesc(e.k, snap), kk = e.k;
    var done = function () { go(); S.ed = null; lg(EDT[kk] + ' « ' + nm + ' » supprimé', { a: 'suppr', k: EDT[kk], b: b, f: '' }); toast('Suppression enregistrée'); schedule(); draw(); };
    if (TMT.ui && typeof TMT.ui.confirm === 'function') TMT.ui.confirm('Supprimer « ' + nm + ' » ?' + msg, { danger: true, ok: 'Supprimer' }).then(function (y) { if (y) done(); });
    else done();
  }
  function edSave() {
    if (S.ed.k === 'ent' || S.ed.k === 'site' || S.ed.k === 'emp') return orgSave();
    var e = S.ed, v = e.v, n = String(v.n || '').trim(), L = edList(e.k), old = e.i >= 0 ? L[e.i] : null, it;
    if (!n) { toast('Saisissez un nom'); return; }
    if (e.k === 'lv') it = { n: n, h: String(v.h || '').trim() };
    else if (e.k === 'poste' || e.k === 'sec') {
      if (L.some(function (x, j) { return j !== e.i && String(x).toLowerCase() === n.toLowerCase(); })) { toast('Ce nom existe déjà'); return; }
      it = n;
      if (old && old !== n) { if (e.k === 'poste') P.forEach(function (x) { if (x.role === old) x.role = n; }); else T.forEach(function (x) { if (x.sec === old) x.sec = n; }); }
    } else if (e.k === 'rec') {
      if (n.length > 80) { toast('Titre : 80 caractères au plus'); return; }
      if (!old && L.length >= 50) { toast('50 tâches récurrentes au plus'); return; }
      if (!v.site || !SITES[v.site]) { toast('Choisissez un site'); return; }
      var pts = String(v.chk || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      if (pts.length > 20) { toast('20 points au plus'); return; }
      if (pts.some(function (x) { return x.length > 80; })) { toast('Point : 80 caractères au plus'); return; }
      var used = {}, prevC = old ? old.chk.slice() : [];
      it = { id: old ? old.id : uid('rc'), l: n, who: v.who || '', site: v.site, days: (v.days || []).slice().sort(function (a, b) { return a - b; }), chk: pts.map(function (l) { // un point inchangé garde son identifiant
        var f = prevC.filter(function (c) { return c.l === l && !used[c.id]; })[0], id = f ? f.id : uid('c'); while (used[id]) id = uid('c'); used[id] = 1; return { id: id, l: l }; }), on: old ? old.on : true };
    } else if (e.k === 'prod') {
      if (L.some(function (x, j) { return j !== e.i && String(x.n).toLowerCase() === n.toLowerCase(); })) { toast('Ce produit existe déjà'); return; }
      var pr = Math.round(Number(v.p) * 100) / 100; if (v.p === '' || isNaN(pr) || pr < 0 || pr > 1e6) { toast('Saisissez un prix entre 0 et 1 000 000'); return; }
      if (!old && L.length >= 100) { toast('100 produits au plus'); return; }
      it = { id: old ? old.id : uid('pr'), n: n, p: pr };
    } else if (e.k === 'thr') {
      var h = Number(v.h); if (v.h === '' || isNaN(h) || h < 0 || h > 999) { toast('Saisissez un nombre d’heures entre 0 et 999'); return; }
      it = { n: n, h: h };
    } else {
      var fq = Math.round(Number(v.freq === '' ? 0 : v.freq));
      if (!person(v.p)) { toast('Choisissez une personne'); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.exp || '') || isNaN(Date.parse(v.exp))) { toast('Saisissez la date d’expiration'); return; }
      if (isNaN(fq) || fq < 0 || fq > 120) { toast('Fréquence : de 0 à 120 mois'); return; }
      it = { p: v.p, n: n, exp: v.exp, freq: fq };
    }
    if (old) L[e.i] = it; else L.push(it);
    S.ed = null;
    lg(EDT[e.k] + ' « ' + n + ' » ' + (old ? 'modifié' : 'ajouté'), { a: old ? 'modif' : 'ajout', k: EDT[e.k], b: edDesc(e.k, old), f: edDesc(e.k, it) });
    toast(old ? 'Modification enregistrée' : 'Ajout enregistré');
  }
  function edDel() {
    if (S.ed.k === 'ent' || S.ed.k === 'site' || S.ed.k === 'emp') return orgDel();
    var e = S.ed, L = edList(e.k), old = L[e.i]; if (old == null) return;
    var used = e.k === 'poste' ? P.filter(function (x) { return x.role === old; }).length : e.k === 'sec' ? T.filter(function (x) { return x.sec === old; }).length : 0;
    if (used) { toast('« ' + old + ' » est utilisé par ' + plural(used, e.k === 'poste' ? 'personne' : 'tâche') + ' : changez‑le d’abord'); return; }
    var nm = e.k === 'rec' ? old.l : e.k === 'lv' || e.k === 'thr' || e.k === 'cert' || e.k === 'prod' ? old.n : old;
    if (e.k === 'thr' && L.length < 2) { toast('Gardez au moins un niveau'); return; }
    var go = function () {
      L.splice(e.i, 1);
      if (e.k === 'thr') { if (e.i < THR) THR--; else if (e.i === THR) THR = 0; THR = Math.min(Math.max(THR, 0), THL.length - 1); }
      S.ed = null; lg(EDT[e.k] + ' « ' + nm + ' » supprimé', { a: 'suppr', k: EDT[e.k], b: edDesc(e.k, old), f: '' }); toast('Suppression enregistrée'); schedule(); draw();
    };
    if (TMT.ui && typeof TMT.ui.confirm === 'function') TMT.ui.confirm('Supprimer « ' + nm + ' » ?', { danger: true, ok: 'Supprimer' }).then(function (y) { if (y) go(); });
    else go();
  }
  function vrow(k, label, hint, i, right, a) { return gr(null, E(label), E(hint), a || 'ed:' + k + ':' + i, right); }
  function seuils() {
    return head('Seuil de retard', 'Choisissez et nommez vos niveaux', 1) + (S.ed && S.ed.k === 'thr' ? edForm() : '<button class="cmpAdd" data-a="ed:thr:-1"><b>+</b> Ajouter un niveau</button>') +
      gl(THL.map(function (l, i) { return gr(null, E(l.n), l.h ? 'Alerte après ' + l.h + ' h de retard' : 'Alerte dès le retard', 'ed:thr:' + i, '<button class="mini' + (i === THR ? ' on' : '') + '" data-a="thrs:' + i + '">' + (i === THR ? 'Actif' : 'Choisir') + '</button>'); }).join('')) +
      '<div class="hint">Une tâche en retard n’apparaît dans les alertes qu’une fois le niveau actif atteint. Touchez un niveau pour le modifier ou le supprimer.</div>';
  }
  // Bloc commun « titre, formulaire en ligne, lignes touchables, bouton d'ajout » (Vocabulaire et postes, Équipe et groupes).
  function edBlk(open, k, title, arr, row, addLbl, none, noAdd) { return bt(title) + (open === k ? edForm() : '') + (arr.length ? gl(arr.map(row).join('')) : '<div class="hint mgEmpty">' + none + '</div>') + (open || noAdd ? '' : '<button class="cmpAdd" data-a="ed:' + k + ':-1"><b>+</b> ' + addLbl + '</button>'); }
  function equipe() {
    var open = S.ed && (S.ed.k === 'ent' || S.ed.k === 'site' || S.ed.k === 'emp') ? S.ed.k : '';
    var step = !ENT.length ? 'ent' : !siteKeys().length ? 'site' : 'emp'; // un seul « Ajouter » à la fois, selon l'étape
    return head('Équipe et groupes', 'Entreprises, sites et employés', 1) +
      edBlk(open, 'ent', 'Entreprises', ENT, function (x, i) { return vrow('ent', x.n, plural(entSites(x).length, 'site'), i); }, 'Ajouter une entreprise', 'Aucune entreprise pour l’instant.', step !== 'ent') +
      (!open && step !== 'ent' ? '<button type="button" class="mgLink" data-a="ed:ent:-1">+ Entreprise</button>' : '') +
      edBlk(open, 'site', 'Sites', siteKeys(), function (k, i) { return vrow('site', siteName(k), (entOf(siteEnt(k)) || {}).n || '', i); }, 'Ajouter un site', ENT.length ? 'Aucun site pour l’instant.' : 'Ajoutez d’abord une entreprise.', step !== 'site') +
      edBlk(open, 'emp', 'Employés', P, function (x, i) { var s = acctSt(x), r = vrow('emp', x.n, s.k === 'old' ? 'Ancien employé' + (x.ancienDate ? ' · ' + fday(x.ancienDate) : '') : x.role + ' · ' + siteName(x.site) + (x.boss && person(x.boss) ? ' · responsable : ' + pn(x.boss) : ''), i, lblSt(s), 'person:' + x.id); return s.k === 'old' ? r.replace('<div class="gr"', '<div class="gr" style="opacity:.6"') : r; }, 'Ajouter un employé', siteKeys().length ? 'Aucun employé pour l’instant.' : 'Ajoutez d’abord un site.', step !== 'emp');
  }
  function voc() {
    var open = S.ed && (S.ed.k === 'lv' || S.ed.k === 'poste' || S.ed.k === 'sec') ? S.ed.k : '';
    var blk = function (k, title, arr, row, addLbl, none) { return edBlk(open, k, title, arr, row, addLbl, none); };
    return head('Vocabulaire et postes', 'Les noms s’adaptent à votre secteur', 1) +
      blk('lv', 'Niveaux de l’organisation', VOC.lv, function (x, i) { return vrow('lv', x.n, x.h, i); }, 'Ajouter un niveau', 'Aucun niveau.') +
      blk('poste', 'Postes', VOC.postes, function (x, i) { return vrow('poste', x, 'Poste proposé à l’arrivée d’un employé', i); }, 'Ajouter un poste', 'Aucun poste pour l’instant.') +
      blk('sec', 'Sections de tâches', VOC.sec, function (x, i) { return vrow('sec', x, 'Regroupe les tâches', i); }, 'Ajouter une section', 'Aucune section pour l’instant.') +
      '<div class="hint">Touchez un élément pour le modifier ou le supprimer. Les droits (Responsable, Acteur, Visionneur) restent les mêmes dans tous les secteurs.</div>';
  }
  function prod() {
    var open = S.ed && S.ed.k === 'prod' ? 'prod' : '';
    return head('Produits et prix', 'Utilisés pour le bilan de fin de journée', 1) +
      edBlk(open, 'prod', 'Produits', PROD, function (x, i) { return vrow('prod', x.n, money(x.p) + ' $', i); }, 'Ajouter un produit', 'Aucun produit. Ajoutez vos produits et leurs prix pour saisir le bilan de fin de journée.') +
      '<div class="hint">Touchez un produit pour le modifier ou le supprimer. Un bilan déjà envoyé garde son total, même si un prix change ensuite.</div>';
  }
  function recDays(m) { var d = m.days || []; return !d.length || d.length === 7 ? 'chaque jour' : DAYS.filter(function (x, i) { return d.indexOf((i + 1) % 7) !== -1; }).join(' ').toLowerCase(); }
  function recPage() {
    var open = S.ed && S.ed.k === 'rec' ? 'rec' : '';
    return head('Tâches récurrentes', 'Reviennent chaque jour ou à des jours choisis', 1) +
      edBlk(open, 'rec', 'Modèles', REC, function (x, i) { return vrow('rec', x.l, recDays(x) + (x.who && person(x.who) ? ' · ' + pn(x.who) : '') + (x.chk.length ? ' · ' + plural(x.chk.length, 'point') : ''), i, '<button class="mini' + (x.on ? ' on' : '') + '" data-a="recon:' + i + '">' + (x.on ? 'Actif' : 'En pause') + '</button>'); }, 'Ajouter une tâche récurrente', siteKeys().length ? 'Aucune tâche récurrente. Ajoutez par exemple l’ouverture ou la fermeture, avec ses points à cocher.' : 'Ajoutez d’abord un site.') +
      '<div class="hint">Chaque jour prévu, la tâche apparaît dans la liste de la personne avec ses points à cocher ; chaque point garde qui l’a coché et quand. Les occurrences terminées depuis plus de 14 jours sont archivées.</div>';
  }
  function me() {
    var id = meId(S.role), p = person(id); if (!p) return '<div class="hint">Profil introuvable.</div>';
    var t = T.filter(function (x) { return mine(x, id); }), L = CERT.filter(function (c) { return c.p === id; }).sort(function (u, v) { return cd(u) - cd(v); }), obj = OB.filter(seeObj);
    var row = function (x) { return '<div class="tasksPopRow' + (x.st === 'done' ? ' done' : '') + '"><button class="tasksPopCheck" aria-label="Cocher la tâche" ' + (x.st === 'done' ? 'aria-pressed="true"' : '') + ' data-a="chk:' + x.id + '"></button><div class="tasksPopText"' + (x.chk && x.chk.length ? ' data-a="chko:' + E(String(x.id)) + '" role="button" tabindex="0"' : '') + '><b>' + E(x.l) + '</b><small>↻ ' + E(x.rec) + chkSum(x) + chInfo(x) + (x.late && x.st !== 'done' ? ' · <span style="color:' + O + '">en retard</span>' : '') + (x.st === 'pending' ? ' · en attente de validation' : '') + (x.st === 'blocked' ? ' · <span style="color:' + R + '">bloquée</span>' : '') + (x.lock ? ' · <span style="color:var(--purple)">verrouillée</span>' : '') + '</small></div>' + (x.st === 'blocked' || chOn() ? '' : '<button class="mini" data-a="mb:' + x.id + '">Bloquée ?</button>') + chBtn(x) + (S.role !== 'vis' ? '<button class="mini" data-a="opt:' + x.id + '" aria-label="Options de la tâche">⋯</button>' : '') + '</div>' + chkList(x) + noteBlock(x); };
    var cm = L.length ? E(L[0].n) + ' · ' + (cd(L[0]) < 0 ? 'expirée' : 'expire dans ' + cd(L[0]) + ' jours') + (L.length > 1 ? ' · ' + (L.length - 1) + ' autre' + (L.length > 2 ? 's' : '') : '') : 'Aucune formation suivie';
    return '<div class="pageT mgPad">' + E(actName()) + '</div><div class="pageS">' + E(p.n) + ' · ' + E(p.role) + ' · ' + E(siteName(p.site)) + (S.role === 'vis' ? ' · lecture seule' : '') + '</div>' +
      stats([[t.filter(function (x) { return x.st === 'done'; }).length + ' / ' + t.length, 'Faites'], [t.filter(function (x) { return x.late && x.st !== 'done'; }).length, 'En retard', t.some(function (x) { return x.late && x.st !== 'done'; }) ? O : ''], [t.filter(function (x) { return x.st === 'blocked'; }).length, 'Bloquée', t.some(function (x) { return x.st === 'blocked'; }) ? R : G]]) +
      (absOf(id) ? '<div class="entryCard" style="border-color:' + R + '"><b>Vous êtes marqué(e) absent(e)</b><div class="hint">' + E(absOf(id)) + '</div></div>' : '') +
      ptCard() + bt('Mes tâches du jour', 'Cochez une tâche quand elle est terminée') + '<div class="tasksPopList">' + (t.map(row).join('') || '<div class="hint">Aucune tâche pour aujourd’hui.</div>') + '</div>' +
      bt('Mon dossier') + gl(gr(null, 'Formation et conformité', cm) + (S.role === 'vis' ? '' : gr(null, 'Signaler un incident', incOpen() ? plural(incOpen(), 'incident') + ' en cours' : 'Écrire à la direction', 'go:sig'))) + (S.role === 'vis' ? '' : cgLines()) +
      (obj.length ? bt('Mes objectifs') + obj.map(function (o) { return objc(o); }).join('') : '');
  }

  // ---------- rendu ----------
  var PAGES = { ptfix: ptfix, opts: opts, rjhist: rjhist, rjday: rjday, reglages: reglages, equipe: equipe, me: me, group: group, pole: pole, arrivee: arrivee, formation: formation, escalade: escalade, incidents: incidents, notifs: notifs, saisie: function () { return saisie(cur().k); }, aper: function () { return aper(cur().k); }, prod: prod, rec: recPage, home: home, rhome: rhome, pers: function () { return pers(cur().k); }, valider: valider, avancg: avancg, atraiter: atraiter, avanch: avanch, rapportj: rapportj, inc: incident, sig: sig, conge: conge, conges: conges, retard: retard, assign: assign, seuils: seuils, droits: droits, journal: journal, voc: voc, apercu: apercu };
  var ALLOWED = ['me', 'rhome', 'pers', 'valider', 'assign', 'avanch', 'retard', 'rapportj', 'inc', 'sig', 'conge', 'conges', 'saisie', 'ptfix']; // pages ouvertes aux employés reliés
  function draw() {
    var h; AGG = {};
    if (INV.info || INV.err) {
      h = inviteHtml();
    } else if (ACT.cur === 'all') {
      h = tousPage();
    } else if (!NET.loaded) {
      h = '<div class="mgState">' + (NET.error ? '<p class="hint">' + E(NET.error) + '</p>' + (/réservé|Allumez|éteint/.test(NET.error) ? '' : '<button class="btn btn-primary btnx" data-a="reload">Réessayer</button>') : '<p class="hint">Chargement…</p>') + '</div>';
    } else {
      if (REAL() && ALLOWED.indexOf(cur().p) === -1) { S.stack.length = 0; resetView(NET.me.role); } // un employé n'atteint jamais les réglages ni les pages de la Direction
      var f = PAGES[cur().p] || group, body = '';
      try { body = f(); } catch (e) { body = '<div class="mgState"><p class="hint">Cet écran n’a pas pu s’afficher.</p><button class="btn btn-primary btnx" data-a="reset">Revenir à l’accueil</button></div>'; }
      h = (S.preview ? '<div class="mgBanner"><span class="grow">Aperçu : ' + pvName(S.view) + '</span><button class="mgLink" data-a="endprev">Quitter l’aperçu</button></div>' : '') + (NET.note ? '<div class="mgNote hint">' + E(NET.note) + '</div>' : '') + chBar() + body;
    }
    var top = root.scrollTop;
    root.innerHTML = '<div class="mgScr" id="mgScr">' + h + '</div>' + (S.toast ? '<div class="mgToast" role="status">' + E(S.toast) + '</div>' : '') +
      (S.modal ? '<div class="mgModalBg" data-a="close"><div class="mgModal cmpGlass" role="dialog" aria-modal="true"><div class="row2"><b class="grow mgMT">' + E(S.modal.t) + '</b><button class="cmpClose" data-a="mclose" aria-label="Fermer">✕</button></div><div class="mgModalBody">' + (S.modal.msg ? '<div class="hint mgModalMsg">' + E(S.modal.msg) + '</div>' : '') + (S.modal.time ? '<input type="time" class="mgTime" data-tm="' + E(S.modal.time.id) + '" value="' + E(S.modal.time.v) + '" aria-label="Heure prévue">' : '') + (S.modal.fil ? filMsgs(S.modal) : '') + (S.modal.note !== undefined || S.modal.inc ? '<div class="discussionComposer"><div class="composerBubble"><textarea data-f="notetxt" rows="3" maxlength="500" placeholder="' + (S.modal.fil ? filHint(S.modal) : S.role === 'dir' ? 'Votre note, visible par la direction…' : 'Votre note, visible par votre responsable et la direction…') + '" aria-label="Note">' + E(S.noteTxt || '') + '</textarea><div class="rowActions"><button type="button" class="cmpSend" data-a="nsend" aria-label="Envoyer"></button></div></div></div>' : '') + (S.modal.items.length ? gl(S.modal.items.map(function (i) { return gr(i[2] || null, E(i[0]), i[3] ? E(i[3]) : '', i[1]); }).join('')) : '') + '</div></div></div>' : '');
    root.scrollTop = top;
    var fl = root.querySelector('.mgFil'); if (fl) fl.scrollTop = fl.scrollHeight; // fil ouvert : le message le plus récent est en bas de la liste, la zone d'écriture reste visible
  }
  function push(p, k) { S.stack.push({ p: p, k: k }); window.scrollTo(0, 0); }

  // ---------- actions (délégation) ----------
  function act(a, x, y, z) {
    var grd = function (t) { if (S.role !== 'dir' && t.lock) { toast('Tâche verrouillée' + (t.lockWhy ? ' : ' + t.lockWhy : ' par la direction')); return true; } return false; };
    var nextId = function () { return T.reduce(function (m, t) { return Math.max(m, Number(t.id) || 0); }, 0) + 1; };
    if (a === 'back' || a === 'go' || a === 'reset' || a === 'view' || a === 'tab' || a === 'aper' || a === 'person' || a === 'site' || a === 'flt' || a === 'ent') S.ed = null;
    if (a === 'chko') { CHKO[x] = !CHKO[x]; draw(); return; }
    if (a === 'pchk') { pchkAct(x, y); return; }
    if (a === 'go' && x === 'rapportj') ptRefresh();
    if (a === 'ptin') { ptIn(); return; }
    if (a === 'ptout') { ptPost({ op: 'pointage.out' }, 'Départ enregistré'); return; }
    if (a === 'ptinfo') { S.modal = null; runOps([{ op: 'pointage.info' }], function () { ptPost({ op: 'pointage.in' }, 'Arrivée enregistrée'); }); return; }
    if (a === 'ptfix') { var pr = PT && PT.rows.filter(function (q) { return String(q.id) === String(x); })[0]; if (!pr || !ptCan(pr)) return; S.pf = { id: pr.id, in: ptHM(pr.in), in0: ptHM(pr.in), out: pr.out ? ptHM(pr.out) : '', out0: pr.out ? ptHM(pr.out) : '', why: '' }; push('ptfix'); draw(); return; }
    if (a === 'ptsend') { ptSend(); return; }
    if (a === 'cstart') { cStart(x); return; }
    if (a === 'cstop') { cStop(); return; }
    if (a === 'cinfo') { S.modal = null; runOps([{ op: 'chrono.info' }], function () { cStart(x); }); return; }
    if (a === 'lobj') { linkList(x); return; }
    if (a === 'lobk') { linkObj(x, Number(y)); return; }
    if (a === 'lobn') { linkObj(x, null); return; }
    if (a === 'osw') { if (!OPTS.some(function (o) { return o[0] === x; })) return; OPT[x] = OPT[x] === 1 ? 0 : 1; lg('Option « ' + OPTS.filter(function (o) { return o[0] === x; })[0][1] + ' » ' + (OPT[x] === 1 ? 'activée' : 'éteinte'), { k: 'Réglages', b: OPT[x] === 1 ? 'Éteinte' : 'Activée', f: OPT[x] === 1 ? 'Activée' : 'Éteinte' }); schedule(); draw(); return; }
    if (a === 'actpick') { pickAct(x); return; } // choix d'activité (puce « Tous ▾ » et résumé) ; « pick » reste l'assignation d'une tâche
    if (a === 'cok' || a === 'cor' || a === 'dued') { shareAct(a, x, y); return; }
    if (REAL() && OPA[a]) { opAct(a, x, y, z); return; } // employé relié : opérations ciblées du serveur, jamais le PUT du document
    if (a === 'quit') { save(true); if (typeof TMT.switchTab === 'function') TMT.switchTab('community'); return; }
    if (a === 'goalsmod') { openObjectives(); return; }
    if (a === 'opt' && x === undefined) { S.opt = !S.opt; draw(); return; }
    if (a === 'scope') { ACT.open = !ACT.open; draw(); return; }
    if (a === 'back') { if (S.stack.length > 1) S.stack.pop(); }
    else if (a === 'reload') { NET.loaded = false; load(); return; }
    else if (a === 'reset') { resetView(S.view); }
    else if (a === 'go') push(x);
    else if (a === 'view') { if (!siteKeys().length || !P.length) { toast('Ajoutez d’abord un site et des employés pour voir un aperçu.'); return; } resetView(x); S.preview = true; }
    else if (a === 'endprev') { S.preview = false; resetView('grp'); }
    else if (a === 'ent') { push('home'); S.filter = 'all'; S.tab = 'today'; }
    else if (a === 'gt') S.gt = x;
    else if (a === 'allA') S.allA = !S.allA;
    else if (a === 'mclose') S.modal = null;
    else if (a === 'aper') push('aper', x);
    else if (a === 'pole') push('pole', x);
    else if (a === 'site') { S.filter = x; S.tab = 'team'; push('home'); }
    else if (a === 'person') push('pers', x);
    else if (a === 'incident') push('inc', x);
    else if (a === 'rjday') push('rjday', x);
    else if (a === 'rjx') exportHistorique();
    else if (a === 'isend') { incSend(); return; }
    else if (a === 'cgsend') { cgSend(); return; }
    else if (a === 'cgcancel') { cgOp({ op: 'conge.cancel', id: x }, 'Demande annulée'); return; }
    else if (a === 'cgok') { cgOp({ op: 'conge.decide', id: x, ok: true }, 'Demande acceptée'); return; }
    else if (a === 'cgno') { S.cgNo = x; S.cgWhy = ''; }
    else if (a === 'cgnoback') { S.cgNo = ''; S.cgWhy = ''; }
    else if (a === 'cgnosend') { var cgw = String(S.cgWhy || '').trim(); cgOp(cgw ? { op: 'conge.decide', id: x, ok: false, dwhy: cgw } : { op: 'conge.decide', id: x, ok: false }, 'Demande refusée'); return; }
    else if (a === 'incdone' || a === 'increo') { incSet(x, a === 'incdone' ? 'incident.done' : 'incident.reopen'); return; }
    else if (a === 'tab') S.tab = x;
    else if (a === 'flt') S.filter = x;
    else if (a === 'ed') { var ei = +y; if (x === 'cert' && !P.length) { toast('Ajoutez d’abord un employé'); return; } if (x === 'rec' && ei < 0 && !siteKeys().length) { toast('Ajoutez d’abord un site'); return; } if (x === 'site' && !ENT.length) { toast('Ajoutez d’abord une entreprise'); return; } if (x === 'emp' && ei < 0 && !siteKeys().length) { toast('Ajoutez d’abord un site'); return; } if (x === 'emp' && ei < 0 && !VOC.postes.length) { toast('Ajoutez d’abord un poste (Vocabulaire et postes)'); return; } S.ed = { k: x, i: ei, v: edInit(x, ei, z) }; }
    else if (a === 'edno') S.ed = null;
    else if (a === 'edsave') edSave();
    else if (a === 'eddel') { edDel(); return; }
    else if (a === 'recd') { var wdx = +x, dl = S.ed && S.ed.v.days, dix = dl ? dl.indexOf(wdx) : -1; if (dl) { if (dix === -1) dl.push(wdx); else dl.splice(dix, 1); } }
    else if (a === 'recon') { var rm = REC[+x]; if (rm) { rm.on = !rm.on; lg('Tâche récurrente « ' + rm.l + ' » ' + (rm.on ? 'réactivée' : 'mise en pause'), { k: 'Tâche récurrente' }); } }
    else if (a === 'thrs') { var thb = THL[THR] ? THL[THR].n : ''; THR = +x; lg('Seuil de retard actif : « ' + THL[THR].n + ' »', { a: 'modif', k: 'Seuil de retard', b: thb, f: THL[THR].n }); }
    else if (a === 'chk') { var t = tk(x); if (!t || grd(t) || need('check', 'cocher')) return; if (t.st === 'done' || t.st === 'pending') t.st = 'todo'; else if (t.valBy === 'dir' || t.valBy === 'resp') { t.st = 'pending'; t.ago = 'à l’instant'; t.late = 0; toast('Envoyée en validation (' + VL[t.valBy].toLowerCase() + ')'); } else { t.st = 'done'; t.late = 0; } }
    else if (a === 'ok') { if (need('validate', 'valider')) return; tk(x).st = 'done'; lg('Tâche « ' + tk(x).l + ' » validée'); toast('Tâche validée'); }
    else if (a === 'no') { if (need('validate', 'valider')) return; tk(x).st = 'todo'; lg('Tâche « ' + tk(x).l + ' » refusée'); toast('Tâche refusée, renvoyée à ' + person(tk(x).who).n); }
    else if (a === 'okall') { if (need('validate', 'valider')) return; T.forEach(function (t) { if (t.st === 'pending' && vt(t) && (S.role === 'dir' ? t.valBy !== 'resp' : t.valBy === 'resp')) t.st = 'done'; }); lg('Validation groupée'); toast('Toutes les tâches sont validées'); }
    else if (a === 'dlg') { T.forEach(function (t) { if (t.st === 'pending' && t.valBy !== 'resp') t.valBy = 'resp'; }); lg('Validations déléguées aux responsables'); toast('Validations déléguées aux responsables'); }
    else if (a === 'relance') toast('Rappel envoyé aux personnes en retard');
    else if (a === 'reply') { var tr1 = tk(x); tr1.st = 'todo'; tr1.msg = ''; lg('Réponse à ' + person(tr1.who).n + ' : tâche « ' + tr1.l + ' » débloquée'); toast('Réponse envoyée à ' + person(tr1.who).n + ', tâche débloquée'); }
    else if (a === 'reas') { var t2 = tk(x); if (grd(t2) || need('reassign', 'réassigner')) return; S.modal = { t: 'Réassigner « ' + t2.l + ' » à', items: P.filter(function (p) { return p.site === t2.site && p.id !== t2.who && !isResp(p) && !absOf(p.id) && !p.ancien && (S.role === 'dir' || inTeam(p)); }).map(function (p) { return [p.n, 'set:' + t2.id + ':' + p.id]; }) }; }
    else if (a === 'add') { if (need('reassign', 'assigner')) return; var p3 = person(x); S.modal = { t: 'Assigner à ' + p3.n, items: T.filter(function (t) { return !t.who && t.site === p3.site; }).map(function (t) { return [t.l, 'set:' + t.id + ':' + p3.id]; }) }; }
    else if (a === 'pick') { if (need('reassign', 'assigner')) return; var t4 = tk(x); S.modal = { t: 'Assigner « ' + t4.l + ' » à', items: P.filter(function (p) { return p.site === t4.site && !absOf(p.id) && !p.ancien && (S.role === 'dir' || (!isResp(p) && inTeam(p))); }).map(function (p) { return [p.n, 'set:' + t4.id + ':' + p.id]; }) }; }
    else if (a === 'set') { var t5 = tk(x), p5 = person(y); if (grd(t5)) { S.modal = null; draw(); return; } if (S.role !== 'dir' && (scope().indexOf(p5.site) === -1 || isResp(p5) || !inTeam(p5))) { S.modal = null; toast('Un responsable n’assigne qu’aux membres de son équipe'); return; } t5.who = y; if (t5.co) { t5.co = t5.co.filter(function (c) { return c !== y; }); if (!t5.co.length) delete t5.co; } if (t5.st === 'blocked') { t5.st = 'todo'; t5.msg = ''; } S.modal = null; lg('Tâche « ' + t5.l + ' » assignée à ' + p5.n); toast('Tâche assignée à ' + p5.n); }
    else if (a === 'abs') { if (ABS[x]) { var n6 = person(x).n; delete ABS[x]; lg(n6 + ' marqué(e) présent(e)'); } else S.modal = { t: 'Absence de ' + person(x).n, items: [['Aujourd’hui', 'abd:' + x + ':0'], ['Cette semaine', 'abd:' + x + ':1'], ['Congé planifié', 'abd:' + x + ':2']] }; }
    else if (a === 'abd') {
      var L7 = ['aujourd’hui', 'cette semaine', 'congé planifié'], p7 = person(x); ABS[x] = L7[y]; lg(p7.n + ' absent(e) : ' + L7[y]);
      var rest = T.filter(function (t) { return t.who === x && t.st !== 'done'; }), c7 = freest(p7);
      S.modal = rest.length && c7 ? { t: p7.n + ' est absent(e) : remplacement', items: [['Réassigner ses ' + rest.length + ' tâche' + (rest.length > 1 ? 's' : '') + ' à ' + c7.n + ' (proposé)', 'rpl:' + x + ':' + c7.id], ['Garder les tâches', 'close']] } : null;
    }
    else if (a === 'rpl') { var n8 = 0; T.forEach(function (t) { if (t.who === x && t.st !== 'done' && !(S.role !== 'dir' && t.lock)) { t.who = y; n8++; } }); S.modal = null; lg(n8 + ' tâche(s) de ' + person(x).n + ' réassignée(s) à ' + person(y).n); toast(n8 + ' tâche(s) réassignée(s) à ' + person(y).n); }
    else if (a === 'close') S.modal = null;
    else if (a === 'opt') {
      var t9 = tk(x), canR = S.role === 'dir' || (S.role === 'resp' && PERM.resp.reassign), nt = (filOn() ? (filSee(t9) ? [['Écrire dans le fil', 'nota:' + x]] : []) : [['Ajouter une note', 'nota:' + x]]).concat(chOn() && REAL() && t9.st !== 'blocked' && mine(t9, NET.me.personId) ? [['Signaler un blocage', 'mb:' + x]] : []), shr = !canR ? [] : [['Ajouter une personne', 'coa:' + x]].concat((t9.co || []).map(function (c) { return ['Retirer ' + pn(c), 'cor:' + x + ':' + c]; })).concat([['Heure prévue : ' + (t9.due ? hhmm(t9.due) : 'aucune') + ' (changer)', 'dueq:' + x]]).concat(chOn() && !S.preview ? [['Lier à un objectif' + (t9.ob ? ' : ' + cut(t9.ob.l, 30) : ''), 'lobj:' + x]] : []);
      S.modal = { t: t9.l, items: nt.concat(S.role === 'dir' ? [[t9.lock ? 'Déverrouiller la tâche' : 'Verrouiller la tâche…', (t9.lock ? 'lk:' : 'lkm:') + x], ['Visibilité : ' + (t9.vis || 'Tous') + ' (changer)', 'vz:' + x], ['Validation : ' + VL[t9.valBy || 'auto'] + ' (changer)', 'vl:' + x]] : []).concat(shr) };
    }
    else if (a === 'fili') { if (!filOpen(null, x)) return; }
    else if (a === 'nota') { var t32 = tk(x); if (!t32 || S.role === 'vis') return; if (filOn()) { if (!filOpen(t32.id)) return; } else { S.noteTxt = ''; S.modal = { t: 'Note sur « ' + t32.l + ' »', items: [], note: t32.id }; } }
    else if (a === 'notes') { NOTEO[x] = !NOTEO[x]; }
    else if (a === 'notedel') { noteDel(x, y); return; }
    else if (a === 'nsend') { noteSend(); return; }
    else if (a === 'coa') { var t30 = tk(x); if (!t30 || grd(t30) || need('reassign', 'assigner')) return; S.modal = { t: 'Ajouter une personne à « ' + t30.l + ' »', items: P.filter(function (q) { return q.site === t30.site && q.id !== t30.who && (t30.co || []).indexOf(q.id) === -1 && !q.ancien && (S.role === 'dir' || (!isResp(q) && inTeam(q))); }).map(function (q) { return [q.n, 'cok:' + t30.id + ':' + q.id]; }) }; }
    else if (a === 'dueq') { var t31 = tk(x); if (!t31 || grd(t31) || need('reassign', 'planifier')) return; S.modal = { t: 'Heure prévue de « ' + t31.l + ' »', time: { id: t31.id, v: t31.due ? hhmm(t31.due) : '' }, items: t31.due ? [['Retirer l’heure prévue', 'dued:' + t31.id]] : [] }; }
    else if (a === 'lk') { var t10 = tk(x); t10.lock = 0; t10.lockWhy = ''; t10.lockEnd = ''; S.modal = null; lg('Tâche « ' + t10.l + ' » déverrouillée'); toast('Tâche déverrouillée'); }
    else if (a === 'lkm') S.modal = { t: 'Motif du verrouillage', items: MOT.map(function (m, i) { return [m, 'lm:' + x + ':' + i]; }) };
    else if (a === 'lm') { tk(x).lockWhy = MOT[y]; S.modal = { t: 'Durée du verrouillage', items: FIN.map(function (m, i) { return [m, 'lf:' + x + ':' + i]; }) }; }
    else if (a === 'lf') { var t11 = tk(x); t11.lock = 1; t11.lockEnd = y == 0 ? '' : FIN[y]; S.modal = null; lg('Tâche « ' + t11.l + ' » verrouillée (' + t11.lockWhy + (t11.lockEnd ? ', ' + t11.lockEnd.toLowerCase() : '') + ')'); toast('Tâche verrouillée : ' + t11.lockWhy + (t11.lockEnd ? ', ' + t11.lockEnd.toLowerCase() : '')); }
    else if (a === 'vz') { var t12 = tk(x); t12.vis = NX[t12.vis || 'Tous']; S.modal = null; lg('Tâche « ' + t12.l + ' » visible pour : ' + t12.vis); toast('Visible pour : ' + (t12.vis === 'Tous' ? 'tous' : t12.vis === 'Responsables' ? 'responsables et direction' : 'direction seulement')); }
    else if (a === 'vl') { var t13 = tk(x); t13.valBy = VN[t13.valBy || 'auto']; S.modal = null; lg('Tâche « ' + t13.l + ' » : validation ' + VL[t13.valBy].toLowerCase()); toast('Validation : ' + VL[t13.valBy].toLowerCase()); }
    else if (a === 'mb') S.modal = { t: 'Pourquoi la tâche est-elle bloquée ?', items: ['Matériel en panne', 'Produit manquant', 'J’ai besoin d’aide'].map(function (m) { return [m, 'mbk:' + x + ':' + encodeURIComponent(m)]; }) };
    else if (a === 'mbk') { var t14 = tk(x); t14.st = 'blocked'; t14.msg = decodeURIComponent(y); t14.blockedH = 0; S.modal = null; lg('Tâche « ' + t14.l + ' » signalée bloquée : ' + t14.msg); toast('Signalée à votre responsable'); }
    else if (a === 'slk') { var all0 = T.filter(function (z) { return z.site === x; }).every(function (z) { return z.lock; }); S.modal = { t: (all0 ? 'Déverrouiller' : 'Verrouiller') + ' tout ' + SITES[x].n + ' ?', items: [[all0 ? 'Oui, déverrouiller' : 'Oui, verrouiller (motif : Contrôle qualité)', 'slky:' + x], ['Annuler', 'close']] }; }
    else if (a === 'slky') { S.modal = null; var t17 = T.filter(function (z) { return z.site === x; }), all = t17.every(function (z) { return z.lock; }); t17.forEach(function (z) { z.lock = all ? 0 : 1; z.lockWhy = all ? '' : 'Contrôle qualité'; z.lockEnd = all ? '' : 'Jusqu’à dimanche'; }); lg(SITES[x].n + ' : ' + (all ? 'tâches déverrouillées' : 'site verrouillé (Contrôle qualité)')); toast(all ? 'Site déverrouillé' : 'Tout le site est verrouillé'); }
    else if (a === 'ovz') { var o18 = OB.filter(function (z) { return z.id == x; })[0]; o18.vis = NX[o18.vis]; lg('Objectif « ' + o18.t + ' » visible pour : ' + o18.vis); }
    else if (a === 'olk') { var o19 = OB.filter(function (z) { return z.id == x; })[0]; o19.lock = o19.lock ? 0 : 1; lg('Objectif « ' + o19.t + ' » ' + (o19.lock ? 'verrouillé' : 'déverrouillé')); }
    else if (a === 'pm') { var pb = PERM[x][y] ? 'Oui' : 'Non'; PERM[x][y] = PERM[x][y] ? 0 : 1; lg('Droit « ' + PL[y] + ' » ' + (PERM[x][y] ? 'accordé' : 'retiré') + ' : ' + { resp: 'Responsable', act: 'Acteur', vis: 'Visionneur' }[x], { k: 'Droits', b: pb, f: PERM[x][y] ? 'Oui' : 'Non' }); }
    else if (a === 'bs') { S.draft[x] = S.draft[x] || {}; push('saisie', x); }
    else if (a === 'q') { var d21 = S.draft[x] = S.draft[x] || {}, id21 = y.slice(0, -1), dl = y.slice(-1) === '+' ? 1 : -1; d21[id21] = Math.max(0, (d21[id21] || 0) + dl); }
    else if (a === 'bsend') { var d22 = S.draft[x] || {}; if (!PROD.length) { toast('Aucun produit : ajoutez-les dans Réglages, Produits et prix'); return; } if (!PROD.some(function (p) { return d22[p.id] > 0; })) { toast('Saisissez au moins un produit'); return; } BIL[x] = bilCopy(d22); S.draft[x] = {}; S.stack.pop(); lg('Bilan de fin de journée reçu : ' + SITES[x].n); toast('Bilan envoyé'); }
    else if (a === 'cell') { var p23 = person(x); S.modal = { t: p23.n + ' · ' + DAYS[y], items: Object.keys(PC).map(function (c) { return [PC[c], 'cl:' + x + ':' + y + ':' + c]; }) }; }
    else if (a === 'cl') { if (!PLAN[x]) PLAN[x] = ['R', 'R', 'R', 'R', 'R', 'R', 'R']; PLAN[x][y] = z; S.modal = null; lg('Planning de ' + person(x).n + ' (' + DAYS[y] + ') : ' + PC[z].toLowerCase()); toast('Planning mis à jour : ' + PC[z]); }
    else if (a === 'arr') { if (need('create', 'ajouter un employé')) return; if (!siteKeys().length) { toast('Ajoutez d’abord un site'); return; } if (!VOC.postes.length) { toast('Ajoutez d’abord un poste (Réglages, Vocabulaire et postes)'); return; } S.ed = { k: 'emp', i: -1, v: edInit('emp', -1, x) }; push('arrivee'); }
    else if (a === 'dep') {
      var p25 = person(x), rest25 = T.filter(function (t) { return t.who === x && t.st !== 'done'; }), c25 = freest(p25);
      S.modal = { t: 'Départ de ' + p25.n, items: (c25 ? [['Retirer l’accès et confier ses ' + rest25.length + ' tâche(s) à ' + c25.n, 'depy:' + x + ':' + c25.id]] : []).concat([['Retirer l’accès, tâches sans personne', 'depy:' + x + ':-'], ['Annuler', 'close']]) };
    }
    else if (a === 'depy') { var p26 = person(x); removePerson(p26, y === '-' ? null : y); S.modal = null; S.stack.pop(); lg('Départ de ' + p26.n + ' : accès retiré' + (y === '-' ? '' : ', tâches confiées à ' + pn(y)), { a: 'suppr', k: 'Employé', b: edDesc('emp', p26), f: '' }); toast('Accès de ' + p26.n + ' retiré'); }
    else if (a === 'crm') toast('Rappel envoyé à ' + person(CERT[x].p).n);
    else if (a === 'crn') { var c27 = CERT[x], b27 = c27.exp; c27.exp = addM(c27.exp, c27.freq || 12); lg('Certificat « ' + c27.n + ' » renouvelé : ' + person(c27.p).n, { k: 'Formation', b: b27, f: c27.exp }); toast('Certificat renouvelé jusqu’au ' + c27.exp); }
    else if (a === 'escg') { ESC.grp = ESC.grp ? 0 : 1; lg('Escalade au groupe ' + (ESC.grp ? 'activée' : 'désactivée'), { k: 'Escalade', b: ESC.grp ? 'Inactive' : 'Active', f: ESC.grp ? 'Active' : 'Inactive' }); }
    else if (a === 'escsim') { T.forEach(function (t) { if (t.st === 'blocked') t.blockedH = (t.blockedH || 0) + 2; if (t.late && t.st !== 'done') t.lateH = (t.lateH || 0) + 2; }); toast('Deux heures de plus se sont écoulées'); }
    else if (a === 'nt') { var k28 = x + '|' + y, b28 = NOTIF.on[k28] ? 'Oui' : 'Non'; NOTIF.on[k28] = NOTIF.on[k28] ? 0 : 1; lg('Notification « ' + NT[x] + ' » pour ' + NR[y] + ' : ' + (NOTIF.on[k28] ? 'oui' : 'non'), { k: 'Notifications', b: b28, f: NOTIF.on[k28] ? 'Oui' : 'Non' }); }
    else if (a === 'jf') S.jf.who = x === 'all' ? 'all' : decodeURIComponent(x);
    else if (a === 'jp') S.jf.per = x;
    else if (a === 'ja') S.jf.act = x;
    else if (a === 'jx') exportCsv();
    else if (a === 'rpx') S.modal = { t: 'Exporter le rapport du jour', items: [['Fichier CSV (Excel)', 'rpx1:csv'], ['PDF (impression)', 'rpx1:pdf']] };
    else if (a === 'rpx1') { S.modal = null; exportRapport(x); }
    else if (a === 'invc') { invCreate(x); return; }
    else if (a === 'invcp') { invCopy(x); return; }
    else if (a === 'invr') { invRevoke(x); return; }
    else if (a === 'rmacc') { rmAccess(x); return; }
    else if (a === 'delf') { var di = P.indexOf(person(x)); if (di < 0) return; S.ed = { k: 'emp', i: di, v: edInit('emp', di) }; edDel(); return; }
    else if (a === 'invok') { invAccept(); return; }
    else if (a === 'invno') { invDecline(); return; }
    else if (a === 'invx') { invDecline(); return; }
    schedule(); draw();
  }
  function addM(s, m) { var a = s.split('-').map(Number), d = new Date(Date.UTC(a[0], a[1] - 1 + m, 1)), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(a[2], last)); return d.toISOString().slice(0, 10); }
  // Objectifs : on renvoie au module Objectifs, sur l'activité de ce document (fenêtre de l'activité, fonction publique de fenetre-activite.js).
  function openObjectives() {
    save(true);
    var l = (TMT.getActivitiesCache && TMT.getActivitiesCache()) || [], id = String(NET.act != null ? NET.act : ACT.cur), i = -1;
    l.forEach(function (a, n) { if (String(a.id) === id) i = n; });
    if (typeof TMT.switchTab === 'function') TMT.switchTab('objectives');
    if (i >= 0 && typeof TMT.openGoalsForActivity === 'function') setTimeout(function () { TMT.openGoalsForActivity(i); }, 0);
  }
  function freest(p) { return P.filter(function (q) { return q.site === p.site && q.id !== p.id && !isResp(q) && !absOf(q.id) && !q.ancien; }).sort(function (u, v) { return T.filter(function (t) { return t.who === u.id; }).length - T.filter(function (t) { return t.who === v.id; }).length; })[0]; }
  // Export du Rapport du jour (CSV ou PDF par l'impression du navigateur) : mêmes listes que l'écran, rien n'est envoyé au serveur.
  function exportRapport(fmt) {
    var X = TMT.managementExport; if (!RJ || !X) { toast('Export impossible sur cet appareil.'); draw(); return; }
    var d = new Date(), date = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    var hm = function (iso) { if (!iso) return ''; var x = new Date(iso); return isNaN(x) ? '' : ('0' + x.getHours()).slice(-2) + ':' + ('0' + x.getMinutes()).slice(-2); };
    var item = function (t, st, dur, dl) { return { l: t.l, who: whoN(t) + (coN(t).length ? ', ' + coN(t).join(', ') : ''), site: RJ.multi || ids().length === 1 ? siteName(t.site) : '', st: st, dur: dur, due: hm(t.due), done: hm(t.doneAt), dl: dl }; };
    var stOf = function (t) { return (t.st === 'done' ? 'Faite' + (t.doneBy ? ' par ' + t.doneBy : '') : t.st === 'blocked' ? 'Bloquée' : t.st === 'pending' ? 'À valider' : 'À faire') + chkSum(t); };
    var map = function (a, f) { return a.map(f); }, M = {
      sig: map(RJ.sig, function (x) { return { l: x.txt, who: incAuthor(x), site: '', st: 'Signalé le ' + x.at.slice(0, 10) + ' ' + hm(x.at) + (incTask(x) ? ' · tâche : ' + incTask(x) : ''), due: '', done: '' }; }),
      inc: map(RJ.inc, function (t) { return item(t, 'Bloquée' + (t.msg ? ' : ' + t.msg : ''), t.blockedH || 0); }),
      done: map(RJ.done, function (t) { return item(t, stOf(t)); }),
      undone: map(RJ.undone, function (t) { return item(t, stOf(t)); }),
      none: map(RJ.none, function (t) { return item(t, 'Sans personne'); }),
      prob: map(RJ.prob, function (t) { return item(t, t.msg || 'Sans motif', t.blockedH || 0); }),
      late: map(RJ.late, function (t) { return item(t, 'En retard', undefined, RJ.lateOf(t) || ''); }),
      ahead: map(RJ.ahead, function (t) { return item(t, 'En avance', undefined, -t.aheadH); })
    };
    var a0 = acts().filter(function (a) { return a.id === ACT.cur; })[0], meta = { act: ACT.cur === 'all' ? 'Toutes les activités' : (a0 && a0.name) || '', date: date, by: ({ dir: 'Direction', resp: 'Responsable', act: 'Acteur', vis: 'Visionneur' })[(NET.me && NET.me.role) || S.role] || S.role };
    if (fmt === 'csv') {
      try { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([X.toCsv(meta, M)], { type: 'text/csv;charset=utf-8' })); a.download = X.fileName(date, 'csv'); document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast('Rapport exporté'); } catch (e) { toast('Export impossible sur cet appareil.'); }
      return;
    }
    // PDF : vue imprimable limitée au rapport (css/management.css, @media print) puis « Enregistrer en PDF » du navigateur.
    draw();
    var box = document.createElement('div'); box.id = 'mgPrint'; box.innerHTML = X.toPrintHtml(meta, M); document.body.appendChild(box); document.body.classList.add('mgPrinting');
    var title = document.title; document.title = X.fileName(date, 'pdf').replace(/\.pdf$/, '');
    var end = function () { window.removeEventListener('afterprint', end); box.remove(); document.body.classList.remove('mgPrinting'); document.title = title; };
    window.addEventListener('afterprint', end); setTimeout(function () { try { window.print(); } catch (e) { end(); toast('Impression impossible sur cet appareil.'); } }, 50);
  }
  function exportCsv() {
    var q = function (s) { return '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"'; };
    var L = LOG.filter(jfilter);
    var csv = '﻿Jour;Heure;Qui;Action;Rubrique;Changement;Avant;Après\n' + L.map(function (l) { return [l.d || 'Aujourd’hui', l.t, l.who, AL[l.a || 'modif'], l.k || '', l.w, l.b || '', l.f || ''].map(q).join(';'); }).join('\n');
    try { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'journal-management.csv'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast('Journal exporté'); } catch (e) { toast('Export impossible sur cet appareil.'); }
  }

  root.addEventListener('click', function (e) {
    if (ACT.open && !(e.target.closest && e.target.closest('.mgScope'))) { ACT.open = false; draw(); } // la liste des activités se referme au toucher ailleurs
    var el = e.target.closest('[data-a]'); if (!el || !root.contains(el)) return;
    var a = el.dataset.a.split(':');
    if (a[0] === 'close' && !e.target.classList.contains('mgModalBg')) return;
    act(a[0], a[1], a[2], a[3]);
  });
  root.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role="button"][data-a]')) { e.preventDefault(); e.target.click(); } });
  root.addEventListener('input', function (e) {
    var f = e.target.dataset && e.target.dataset.f; if (f === 'notetxt') { S.noteTxt = e.target.value; return; } if (f === 'inctxt') { (S.inc = S.inc || { txt: '', tk: '' }).txt = e.target.value; return; } if (f === 'cgfrom' || f === 'cgto' || f === 'cgwhy') { (S.cg = S.cg || { from: '', to: '', why: '' })[f.slice(2)] = e.target.value; return; } if (f === 'cgdwhy') { S.cgWhy = e.target.value; return; } if ((f === 'pfin' || f === 'pfout' || f === 'pfwhy') && S.pf) { S.pf[f.slice(2)] = e.target.value; return; } if (f && f.indexOf(':') === -1 && S.ed) S.ed.v[f] = e.target.value;
  });
  // Délais d'escalade et heures de notification : enregistrés à la fin de la saisie (sans redessiner pendant la frappe).
  root.addEventListener('change', function (e) {
    if (e.target.dataset && e.target.dataset.tm) { setDue(e.target.dataset.tm, e.target.value); return; }
    var f = e.target.dataset && e.target.dataset.f; if (!f) return;
    if (f === 'cgfrom' || f === 'cgto' || f === 'cgwhy' || f === 'cgdwhy' || f === 'notetxt' || f === 'pfin' || f === 'pfout' || f === 'pfwhy') return; // déjà repris à la frappe
    if (f === 'inctk') { (S.inc = S.inc || { txt: '', tk: '' }).tk = e.target.value; return; }
    if (f.indexOf(':') === -1) { if (S.ed) S.ed.v[f] = e.target.value; return; }
    var k = f.slice(f.indexOf(':') + 1), v = e.target.value;
    if (f.indexOf('esc:') === 0) {
      var h = Number(v); if (v === '' || isNaN(h) || h < 0 || h > 999) { toast('Saisissez un délai en heures (0 à 999)'); return; }
      var b = escH(k); ESC.lv[k] = h;
      var nm = (escLevels().filter(function (x) { return x.k === k; })[0] || {}).n || k;
      lg('Délai d’escalade « ' + nm + ' » modifié', { k: 'Escalade', b: b + ' h', f: h + ' h' });
    } else if (f === 'her:x') {
      var uname = function (u) { var q = P.filter(function (x) { return x.uid && x.uid === u; })[0]; return q ? q.n : u ? 'Compte non relié' : 'Aucun'; }, oh = HER; HER = v;
      lg('Qui reprend l’équipe modifié', { k: 'Réglages', b: uname(oh), f: uname(v) });
    } else if (f.indexOf('nh:') === 0) {
      var bb = NOTIF.hrs[k] || ''; if (v) NOTIF.hrs[k] = v; else delete NOTIF.hrs[k];
      lg('Heure de « ' + NT[k] + ' » modifiée', { k: 'Notifications', b: bb || 'Sans heure', f: v || 'Sans heure' });
    }
    schedule(); draw();
  });

  // ---------- tâche partagée et heure prévue : Direction = document local (enregistré en entier), employé relié = opérations ciblées ----------
  function hhmm(iso) { var d = new Date(iso); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function shareAct(a, x, y) {
    var t = tk(x); S.modal = null; if (!t || (S.role !== 'dir' && t.lock) || need('reassign', 'assigner')) return draw();
    var list = (t.co || []).filter(function (c) { return a !== 'cor' || c !== y; }); if (a === 'cok' && list.indexOf(y) === -1) list.push(y);
    if (a === 'dued') return setDue(x, '');
    if (REAL()) return runOps([{ op: 'task.co', id: t.id, co: list }], function () { toast(a === 'cok' ? 'Personne ajoutée à la tâche' : 'Personne retirée de la tâche'); });
    if (list.length) t.co = list; else delete t.co;
    lg('Tâche « ' + t.l + ' » partagée avec : ' + (coN(t).join(', ') || 'personne d’autre'), { k: 'Tâches' }); toast(a === 'cok' ? 'Personne ajoutée à la tâche' : 'Personne retirée de la tâche'); draw();
  }
  function setDue(id, v) { // v = « HH:MM » du jour (champ d'heure natif) ou '' ; stocké en instant ISO UTC
    var t = tk(id), iso = '';
    if (v) { var m = /^(\d{2}):(\d{2})$/.exec(v), d = new Date(); if (!m) return; d.setHours(+m[1], +m[2], 0, 0); iso = d.toISOString(); }
    S.modal = null; if (!t || (S.role !== 'dir' && t.lock) || need('reassign', 'planifier')) return draw();
    if (REAL()) return runOps([{ op: 'task.due', id: t.id, due: iso }], function () { toast(iso ? 'Heure prévue enregistrée' : 'Heure prévue retirée'); });
    if (iso) t.due = iso; else delete t.due;
    lg('Tâche « ' + t.l + ' » : heure prévue ' + (iso ? v : 'retirée'), { k: 'Tâches' }); toast(iso ? 'Heure prévue enregistrée' : 'Heure prévue retirée'); draw();
  }

  // ---------- employé relié : écritures par opérations ciblées (POST /api/management/op) ----------
  // Le serveur contrôle droit et périmètre, signe le journal et renvoie la vue filtrée ; jamais de PUT du document complet hors Direction (403).
  var OPA = { chk: 1, ok: 1, no: 1, okall: 1, set: 1, abd: 1, abs: 1, rpl: 1, mbk: 1, reply: 1, bsend: 1 };
  function post(url, body) {
    return fetch(url, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ activityId: NET.act }, body)) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; });
    }, function () { return { ok: false, status: 0, d: {} }; });
  }
  function fail(x, dflt) { toast(x.status === 0 ? 'Connexion impossible. Réessayez.' : x.status === 403 ? (x.d && x.d.error) || 'Votre rôle ne permet pas cette action.' : (x.d && x.d.error) || dflt || 'Action impossible pour le moment.'); }
  function opDone(x) {
    if (!x.ok) { fail(x); return false; }
    setDoc(x.d.doc); NET.version = x.d.version || NET.version; NET.saved = JSON.stringify(docOut()); NET.note = ''; if (x.d.me && x.d.me.role) NET.me = x.d.me;
    return true;
  }
  function runOps(list, after) {
    var i = 0;
    (function next() {
      if (i >= list.length) { if (after) after(); draw(); return; }
      post('/api/management/op', list[i++]).then(function (x) { if (opDone(x)) next(); else draw(); });
    })();
  }
  function opAct(a, x, y) {
    var lockd = function (t) { if (t && t.lock) { toast('Tâche verrouillée' + (t.lockWhy ? ' : ' + t.lockWhy : ' par la direction')); return true; } return false; };
    var L7 = ['aujourd’hui', 'cette semaine', 'congé planifié'], t, p;
    if (a === 'chk') {
      t = tk(x); if (!t || lockd(t) || need('check', 'cocher')) return;
      return runOps([{ op: 'task.set', id: t.id, st: t.st === 'done' || t.st === 'pending' ? 'todo' : 'done' }], function () { var n = tk(x); if (n && n.st === 'pending') toast('Envoyée en validation (' + (VL[n.valBy] || '').toLowerCase() + ')'); });
    }
    if (a === 'ok' || a === 'no') { if (need('validate', 'valider')) return; t = tk(x); return runOps([{ op: 'task.validate', id: t.id, ok: a === 'ok' }], function () { toast(a === 'ok' ? 'Tâche validée' : 'Tâche refusée'); }); }
    if (a === 'okall') {
      if (need('validate', 'valider')) return;
      return runOps(T.filter(function (q) { return q.st === 'pending' && vt(q) && q.valBy === 'resp'; }).map(function (q) { return { op: 'task.validate', id: q.id, ok: true }; }), function () { toast('Toutes les tâches sont validées'); });
    }
    if (a === 'set') {
      t = tk(x); p = person(y); S.modal = null; if (!t || !p || lockd(t)) return draw();
      return runOps([{ op: 'task.assign', id: t.id, who: p.id }], function () { toast('Tâche assignée à ' + p.n); });
    }
    if (a === 'mbk') { t = tk(x); S.modal = null; return runOps([{ op: 'task.set', id: t.id, st: 'blocked', note: decodeURIComponent(y) }], function () { toast('Signalée à votre responsable'); }); }
    if (a === 'reply') { t = tk(x); return runOps([{ op: 'task.set', id: t.id, st: 'todo', note: '' }], function () { toast('Tâche débloquée'); }); }
    if (a === 'abs') {
      p = person(x); if (!p) return;
      if (!ABS[x]) { S.modal = { t: 'Absence de ' + p.n, items: [['Aujourd’hui', 'abd:' + x + ':0'], ['Cette semaine', 'abd:' + x + ':1'], ['Congé planifié', 'abd:' + x + ':2']] }; return draw(); }
      return runOps([{ op: 'abs.set', personId: x, value: '' }]);
    }
    if (a === 'abd') {
      p = person(x); S.modal = null;
      return runOps([{ op: 'abs.set', personId: x, value: L7[y] }], function () {
        var rest = T.filter(function (q) { return q.who === x && q.st !== 'done'; }), c = freest(p);
        S.modal = rest.length && c ? { t: p.n + ' est absent(e) : remplacement', items: [['Réassigner ses ' + rest.length + ' tâche' + (rest.length > 1 ? 's' : '') + ' à ' + c.n + ' (proposé)', 'rpl:' + x + ':' + c.id], ['Garder les tâches', 'close']] } : null;
      });
    }
    if (a === 'rpl') {
      S.modal = null; var to = person(y);
      return runOps(T.filter(function (q) { return q.who === x && q.st !== 'done' && !q.lock; }).map(function (q) { return { op: 'task.assign', id: q.id, who: y }; }), function () { toast('Tâches réassignées à ' + (to ? to.n : '')); });
    }
    if (a === 'bsend') {
      var d = S.draft[x] || {}; if (!PROD.length) { toast('Aucun produit défini par la direction'); return; } if (!PROD.some(function (p) { return d[p.id] > 0; })) { toast('Saisissez au moins un produit'); return; }
      return runOps([{ op: 'bilan.send', site: x, data: JSON.parse(JSON.stringify(d)) }], function () { S.draft[x] = {}; S.stack.pop(); toast('Bilan envoyé'); });
    }
  }

  // ---------- Direction : lien d'invitation d'un employé, retrait d'accès ----------
  function invCreate(id) {
    flush(function () { // la fiche doit exister côté serveur avant d'y attacher un lien
      post('/api/management/invite', { personId: id }).then(function (x) {
        if (!x.ok) return fail(x, 'Création du lien impossible.');
        NET.links[id] = x.d.url; NET.invites = NET.invites.filter(function (q) { return q.personId !== id; }).concat([{ personId: id, expiresAt: x.d.expiresAt }]); draw();
      });
    });
  }
  function invCopy(id) {
    var u = NET.links[id]; if (!u) return;
    try { navigator.clipboard.writeText(u).then(function () { toast('Lien copié'); }, function () { toast('Copie impossible : sélectionnez le lien.'); }); } catch (e) { toast('Copie impossible : sélectionnez le lien.'); }
  }
  function invRevoke(id) {
    post('/api/management/invite/revoke', { personId: id }).then(function (x) {
      if (!x.ok) return fail(x, 'Révocation impossible.');
      delete NET.links[id]; NET.invites = NET.invites.filter(function (q) { return q.personId !== id; }); toast('Lien révoqué');
    });
  }
  // « Retirer l'accès » : même route que l'exclusion d'un membre de l'activité ; la fiche reste, au statut « ancien employé » (serveur : detachAccount).
  function rmAccess(id) {
    var p = person(id); if (!p || !p.uid) return;
    var go = function () {
      flush(function () {
        fetch('/api/activities/' + encodeURIComponent(NET.act) + '/members/' + encodeURIComponent(p.uid), { method: 'DELETE', credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; });
        }, function () { return { ok: false, status: 0, d: {} }; }).then(function (x) {
          if (!x.ok) return fail(x, 'Retrait impossible pour le moment.');
          toast('Accès retiré'); NET.loaded = false; NET.loading = false; load();
        });
      });
    };
    if (TMT.ui && typeof TMT.ui.confirm === 'function') TMT.ui.confirm('Retirer l’accès de ' + p.n + ' ? Sa fiche est conservée, au statut « ancien employé ».', { danger: true, ok: 'Retirer' }).then(function (y) { if (y) go(); });
    else go();
  }

  // ---------- arrivée par lien : /?mgmtInvite=<jeton> ----------
  // Le jeton est gardé (sans donnée personnelle) jusqu'à la connexion ou la création du compte, puis l'écran d'acceptation s'ouvre ; il est retiré de l'adresse dès l'arrivée.
  var INV_KEY = 'tmt:mgmtInvite', INV = { info: null, err: '', tok: '', busy: false, shown: false };
  (function grab() {
    try {
      var u = new URLSearchParams(location.search), t = u.get('mgmtInvite');
      if (!t) return;
      localStorage.setItem(INV_KEY, JSON.stringify({ t: t, at: Date.now() }));
      u.delete('mgmtInvite'); var qs = u.toString(); history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
    } catch (e) { /* stockage indisponible : le lien devra être rouvert après connexion */ }
  })();
  function invTok() { try { var o = JSON.parse(localStorage.getItem(INV_KEY) || 'null'); if (o && o.t && Date.now() - o.at < 7 * DAY_MS) return String(o.t); localStorage.removeItem(INV_KEY); } catch (e) { /* illisible */ } return ''; }
  function invDrop() { try { localStorage.removeItem(INV_KEY); } catch (e) { /* rien à retirer */ } INV.info = null; INV.err = ''; INV.tok = ''; INV.shown = false; }
  function invCheck() {
    if (INV.shown || INV.busy) return;
    var t = invTok(); if (!t || !(TMT.getProfile && TMT.getProfile())) return; // pas encore connecté : le jeton attend
    INV.busy = true; INV.tok = t;
    fetch('/api/management/invite/info', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t }) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; });
    }, function () { return { ok: false, status: 0, d: {} }; }).then(function (x) {
      INV.busy = false;
      if (x.status === 0 || x.status === 401) return; // hors ligne ou pas connecté : on réessaiera
      INV.shown = true;
      if (x.ok) INV.info = x.d; else INV.err = (x.d && x.d.error) || 'Ce lien d’invitation ne peut pas être utilisé.';
      invOpen(0);
    });
  }
  // L'écran s'ouvre quand l'app a fini de s'afficher (l'écran de chargement a disparu et l'app a choisi son premier volet) : sinon elle reprendrait la main sur le volet.
  function invOpen(n) {
    if (!INV.info && !INV.err) return;
    if (document.getElementById('bootSplash') && n < 60) return void setTimeout(function () { invOpen(n + 1); }, 300);
    setTimeout(function () { if (!INV.info && !INV.err) return; if (typeof TMT.switchTab === 'function') TMT.switchTab('management'); else draw(); }, 500);
  }
  function inviteHtml() {
    if (INV.err) return '<div class="mgInv"><div class="pageT mgInvC">Invitation</div><div class="hint mgInvC">' + E(INV.err) + '</div>' + wide('Fermer', 'invx', false) + '</div>';
    var i = INV.info, ini = String(i.activityName || '?').split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
    return '<div class="mgInv"><span class="mgAv" style="width:56px;height:56px;font-size:20px">' + E(ini) + '</span>' +
      '<div class="pageT mgInvC">' + E(i.activityName) + ' vous invite</div>' +
      '<div class="pageS mgInvC">Vous rejoignez l’équipe' + (i.role ? ' en tant que ' + E(i.role) : '') + '. ' + E(i.personName) + ', est-ce bien vous ?</div>' +
      '<div class="entryCard"><b>Ce que votre employeur voit</b><div class="hint">Votre nom, votre poste, vos tâches de l’équipe, vos formations et vos objectifs d’équipe. Vous voyez les mêmes informations vous concernant.</div>' +
      '<b>Ce qui reste privé</b><div class="hint">Vos autres activités, vos objectifs personnels, votre chrono et votre classement ne sont jamais visibles ni accessibles depuis cette équipe.</div></div>' +
      wide('Accepter l’invitation', 'invok') + wide('Refuser', 'invno', false) +
      '<div class="hint mgInvC">Vous pourrez quitter l’équipe quand vous voulez. Votre fiche passera au statut « ancien employé ».</div></div>';
  }
  function invAccept() {
    if (INV.busy) return; INV.busy = true;
    fetch('/api/management/invite/accept', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: INV.tok }) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; });
    }, function () { return { ok: false, status: 0, d: {} }; }).then(function (x) {
      INV.busy = false;
      if (x.status === 0) return toast('Connexion impossible. Réessayez.');
      if (!x.ok) { INV.info = null; INV.err = (x.d && x.d.error) || 'Cette invitation ne peut pas être acceptée.'; return draw(); }
      var aid = x.d.activityId; invDrop();
      var open = function () { NET.loaded = false; NET.loading = false; NET.error = ''; S.stack.length = 0; ensureCur(); if (acts().some(function (q) { return q.id === aid; })) ACT.cur = aid; load(); };
      if (typeof TMT.refreshActivities === 'function') TMT.refreshActivities().then(open, open); else open();
      toast('Invitation acceptée');
    });
  }
  function invDecline() { invDrop(); NET.loaded = false; NET.loading = false; if (typeof TMT.switchTab === 'function') TMT.switchTab('chrono'); else draw(); }
  document.addEventListener('tmt:activites', invCheck);

  // ---------- ouverture du volet (on suit la classe .hidden de la section, comme Horaire) ----------
  function onShow() {
    if (root.classList.contains('hidden')) { save(true); return; }
    if (!NET.loaded && !NET.loading) load(); else draw();
  }
  new MutationObserver(onShow).observe(root, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', function () { if (document.hidden) save(true); });
  window.addEventListener('pagehide', function () { save(true); });
  // Plus de pilule « Communauté » (Gaspard, déc. 2026) : on entre par la ligne « Team » du tiroir, on sort par la ✕ de l'écran d'accueil ou par le tiroir.
  function inModule() { return !root.classList.contains('hidden'); }
  function onActivities() {
    if (inModule()) { var prev = ACT.cur; ensureCur(); if (prev !== ACT.cur) { NET.loaded = false; NET.loading = false; S.stack.length = 0; load(); } else draw(); }
  }
  document.addEventListener('tmt:activites', onActivities);
  function openActivity(id, fil) { // notification : choisit l'activité si le module y est allumé ; false sinon ; `fil` { task, inc } : ouvre ce fil une fois l'activité chargée
    var a = acts().filter(function (x) { return String(x.id) === String(id); })[0];
    if (!a) return false;
    NET.fil = fil && (fil.task || fil.inc) ? { task: fil.task || '', inc: fil.inc || '' } : null;
    ACT.cur = a.id; NET.loaded = false; NET.loading = false; S.stack.length = 0; return true;
  }
  TMT.management = { openActivity: openActivity, hasAny: hasAny, refresh: function () { NET.loaded = false; load(); } };
  onShow();
  invCheck();
})();
