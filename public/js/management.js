/* Module « Management » (déc. 2026, maquette interactive v9 validée) : pilotage d'une entreprise ou d'un groupe d'entreprises (sites, équipes, tâches, validations,
 * objectifs, planning, formation, escalade, journal). Volet #tab-management, réservé aux comptes entreprise (TMT.modules.managementAllowed).
 * Activation (16 déc. 2026, Gaspard) : « Management » s'allume PAR ACTIVITÉ (fiche de l'activité, Avancé ; activities.managementOn), comme Comptabilité. Aucun volet dans la barre : une pilule en haut
 * de l'onglet Communauté ouvre le module (« Communauté » pour en sortir). Plusieurs activités allumées : puce « Tous ▾ » DANS le module seulement (Tous = résumé par activité ; sinon une activité à la fois).
 * Persistance : UN document par activité, GET/PUT /api/management?activityId= (server/routes/management.js) ; PUT débattu (800 ms), version de base, 409 = « modifié ailleurs ».
 * Données du personnel confidentielles (Loi 25) : appels fetch directs, aucune copie hors ligne (ni localStorage ni cache), rien en console.
 * Mise en page : css/management.css (jetons seulement) ; composants partagés : .cmpClose, .cmpSeg, .cmpSubTabs, .cmpAdd, .btn, .tasksPopRow, TMT.ui.confirm. */
(function () {
  'use strict';
  var root = document.getElementById('tab-management');
  if (!root) return;
  var TMT = window.TMT = window.TMT || {};
  var G = 'var(--good-text)', O = 'var(--partial)', R = 'var(--danger)'; // R12 : vert / jaune / rouge, aucune autre couleur d'état
  var DAY_MS = 864e5;

  // ---------- données (document du compte) ----------
  var SITES, ENT, HIST, P, T, OB, PERM, MOD, CERT, ESC, PLAN, NOTIF, BIL, LOG, ABS, THR, SEED;
  var DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'], PC = { M: 'Matin, 6 h à 14 h', S: 'Soir, 12 h à 20 h', R: 'Repos', C: 'Congé' };
  var NT = ['Alerte urgente', 'Validation à faire', 'Résumé de fin de journée', 'Certificat à renouveler', 'Incident escaladé'], NR = ['Direction', 'Responsable', 'Acteur'];
  var PL = { create: 'Créer des tâches', check: 'Cocher les tâches', reassign: 'Réassigner', validate: 'Valider les tâches', obj: 'Voir les objectifs' };
  var PR = [{ id: 'bag', n: 'Baguette', p: 1.6 }, { id: 'cro', n: 'Croissant', p: 1.4 }, { id: 'lev', n: 'Pain au levain', p: 5.5 }, { id: 'ecl', n: 'Éclair', p: 3.2 }];
  var MOT = ['Procédure critique', 'Contrôle qualité', 'Audit en cours'], FIN = ['Sans fin', 'Jusqu’à dimanche', 'Jusqu’à la fin du mois'];
  var VL = { auto: 'Automatique', resp: 'Responsable', dir: 'Direction' }, VN = { auto: 'resp', resp: 'dir', dir: 'auto' };
  var RK = { 'Tous': 1, 'Responsables': 2, 'Direction': 3 }, NX = { 'Tous': 'Responsables', 'Responsables': 'Direction', 'Direction': 'Tous' };
  var ME = { act: 'julie', vis: 'samir' };

  // Données d'exemple (boulangerie à deux sites), proposées tant que le compte n'a rien enregistré ; les échéances de certificats sont relatives à aujourd'hui.
  function seed() {
    var today = Date.now(), iso = function (n) { return new Date(today + n * DAY_MS).toISOString().slice(0, 10); };
    return {
      v: 1, seed: true,
      SITES: { cv: { n: 'Centre-ville', c: '#A0674B', r: 'Marc', ri: 'M' }, q: { n: 'Quartier', c: '#4B98A0', r: 'Nadia', ri: 'N' } },
      ENT: [{ id: 'bak', n: 'Boulangerie Fontaine', c: '#A0674B', sub: '2 sites' },
        { id: 'pat', n: 'Pâtisserie Fontaine', c: '#914BA0', sub: '2 sites', sites: [{ n: 'Marché', d: 6, t: 7, a: 0, c: '#B07CC0' }, { n: 'Gare', d: 5, t: 7, a: 1, c: '#8E5AA0' }] },
        { id: 'tra', n: 'Traiteur Fontaine', c: '#4B75A0', sub: '1 site', sites: [{ n: 'Cuisine centrale', d: 5, t: 9, a: 3, c: '#4B75A0' }] }],
      HIST: { bak: [55, 60, 58, 62, 65, 59], pat: [72, 75, 70, 78, 80, 76], tra: [60, 58, 65, 55, 62, 57] },
      P: [{ id: 'marc', n: 'Marc', role: 'Responsable', site: 'cv', c: '#A0674B' }, { id: 'samir', n: 'Samir', role: 'Boulanger', site: 'cv', c: '#4B75A0' }, { id: 'julie', n: 'Julie', role: 'Vendeuse', site: 'cv', c: '#A0864B' },
        { id: 'nadia', n: 'Nadia', role: 'Responsable', site: 'q', c: '#4BA075' }, { id: 'hugo', n: 'Hugo', role: 'Boulanger', site: 'q', c: '#4B98A0' }, { id: 'lea', n: 'Lea', role: 'Vendeuse', site: 'q', c: '#914BA0' }],
      T: [
        { id: 1, l: 'Pétrir et cuire 80 baguettes', lock: 1, lockWhy: 'Procédure critique', lockEnd: '', site: 'cv', sec: 'Production', who: 'samir', st: 'todo', late: 1, lateH: 2.5, rec: 'chaque jour' },
        { id: 2, l: 'Préparer la pâte à croissants', site: 'cv', sec: 'Production', who: 'samir', st: 'done', rec: 'chaque jour' },
        { id: 3, l: 'Contrôler les stocks de farine', site: 'cv', sec: 'Production', who: null, st: 'todo', rec: 'chaque semaine' },
        { id: 4, l: 'Dresser la vitrine du matin', site: 'cv', sec: 'Vente', who: 'julie', st: 'todo', late: 1, lateH: 0.5, rec: 'chaque jour' },
        { id: 5, l: 'Compter la caisse de fermeture', site: 'cv', sec: 'Vente', who: null, st: 'todo', rec: 'chaque jour' },
        { id: 6, l: 'Prendre les commandes de gâteaux', site: 'cv', sec: 'Vente', who: 'julie', st: 'pending', valBy: 'dir', rec: 'chaque jour', ago: 'il y a 20 min' },
        { id: 7, l: 'Cuire les pains au levain', site: 'q', sec: 'Production', who: 'hugo', st: 'blocked', blockedH: 3, msg: 'Four en panne depuis ce matin', rec: 'chaque jour' },
        { id: 8, l: 'Préparer les viennoiseries du week-end', site: 'q', sec: 'Production', who: 'hugo', st: 'pending', valBy: 'dir', rec: 'chaque semaine', ago: 'il y a 1 h' },
        { id: 9, l: 'Nettoyer le four à sole', site: 'q', sec: 'Production', who: 'hugo', st: 'todo', rec: 'chaque semaine' },
        { id: 10, l: 'Dresser la vitrine du matin', site: 'q', sec: 'Vente', who: 'lea', st: 'done', rec: 'chaque jour' },
        { id: 11, l: 'Faire l’inventaire de la vitrine', site: 'q', sec: 'Vente', who: null, st: 'todo', rec: 'chaque semaine' },
        { id: 12, l: 'Compter la caisse de fermeture', site: 'q', sec: 'Vente', who: null, st: 'todo', rec: 'chaque jour' }],
      OB: [
        { id: 5, lvl: 'Groupe', t: 'Croissance du chiffre d’affaires du groupe', site: null, cible: 8, val: 3.2, unit: '%', due: '31 déc. 2027', parent: null, vis: 'Direction', lock: 0 },
        { id: 3, lvl: 'Entreprise', t: 'Marge annuelle de la boulangerie', site: null, cible: 12, val: 9, unit: '%', due: '31 déc. 2027', parent: 5, vis: 'Direction', lock: 0 },
        { id: 1, lvl: 'Site', t: 'Atteindre 120 baguettes vendues par jour', site: 'cv', cible: 120, val: 48, unit: 'par jour', due: '31 janv. 2027', parent: 3, vis: 'Responsables', lock: 1 },
        { id: 2, lvl: 'Site', t: 'Réduire le gaspillage de 10 %', site: 'q', cible: 10, val: 1.5, unit: '%', due: '31 mars 2027', parent: 3, vis: 'Tous', lock: 0 },
        { id: 4, lvl: 'Site', t: 'Former un second boulanger', site: 'cv', cible: 5, val: 3, unit: 'modules suivis', due: '28 févr. 2027', parent: 3, vis: 'Tous', lock: 0 }],
      PERM: { resp: { create: 1, check: 1, reassign: 1, validate: 1, obj: 1 }, act: { create: 1, check: 1, reassign: 0, validate: 0, obj: 0 }, vis: { create: 0, check: 1, reassign: 0, validate: 0, obj: 0 } },
      MOD: { v: 1, items: [{ l: 'Contrôler la température des fours', sec: 'Production', rec: 'chaque jour', on: 1 }, { l: 'Nettoyer la vitrine et le comptoir', sec: 'Vente', rec: 'chaque jour', on: 1 }, { l: 'Ouvrir la caisse', sec: 'Vente', rec: 'chaque jour', on: 1 }, { l: 'Vérifier la chaîne du froid', sec: 'Production', rec: 'chaque jour', on: 0 }], sites: { cv: 1, q: 1 }, local: { cv: 1, q: 0 } },
      CERT: [{ p: 'samir', n: 'Hygiène alimentaire', exp: iso(18) }, { p: 'julie', n: 'Hygiène alimentaire', exp: iso(203) }, { p: 'marc', n: 'Gestion d’équipe', exp: iso(295) }, { p: 'hugo', n: 'Sécurité incendie', exp: iso(-10) }, { p: 'lea', n: 'Hygiène alimentaire', exp: iso(95) }, { p: 'nadia', n: 'Sécurité incendie', exp: iso(10) }],
      ESC: { delay: 2, grp: 1 },
      PLAN: { marc: ['M', 'M', 'M', 'M', 'M', 'R', 'R'], samir: ['M', 'M', 'R', 'M', 'C', 'M', 'R'], julie: ['S', 'S', 'S', 'S', 'R', 'S', 'S'], nadia: ['M', 'M', 'M', 'M', 'M', 'R', 'R'], hugo: ['M', 'R', 'M', 'M', 'M', 'M', 'R'], lea: ['S', 'S', 'R', 'S', 'S', 'S', 'R'] },
      NOTIF: { on: { '0|0': 1, '0|1': 1, '1|0': 1, '1|1': 1, '2|0': 1, '2|1': 1, '3|0': 1, '3|1': 1, '4|0': 1 }, hour: '20 h' },
      BIL: { cv: null, q: null }, ABS: {}, THR: 0,
      LOG: [{ d: 'Hier', t: '17:40', who: 'Marc', w: 'Tâche « Compter la caisse de fermeture » assignée à Samir' }, { d: 'Hier', t: '16:05', who: 'Direction', w: 'Droit « Valider les tâches » accordé : Responsable' },
        { t: '08:12', who: 'Direction', w: 'Tâche « Pétrir et cuire 80 baguettes » verrouillée (Procédure critique)' }, { t: '08:30', who: 'Marc', w: 'Tâche « Dresser la vitrine du matin » assignée à Julie' },
        { t: '09:05', who: 'Direction', w: 'Objectif « Marge annuelle de la boulangerie » visible pour : Direction' }]
    };
  }
  function setDoc(d) {
    SITES = d.SITES; ENT = d.ENT; HIST = d.HIST; P = d.P; T = d.T; OB = d.OB; PERM = d.PERM; MOD = d.MOD; CERT = d.CERT; ESC = d.ESC; PLAN = d.PLAN; NOTIF = d.NOTIF; BIL = d.BIL; LOG = d.LOG; ABS = d.ABS || {}; THR = d.THR || 0; SEED = !!d.seed;
  }
  function docOut() { return { v: 1, seed: SEED, SITES: SITES, ENT: ENT, HIST: HIST, P: P, T: T, OB: OB, PERM: PERM, MOD: MOD, CERT: CERT, ESC: ESC, PLAN: PLAN, NOTIF: NOTIF, BIL: BIL, LOG: LOG.slice(0, 200), ABS: ABS, THR: THR }; }

  // ---------- réseau : chargement, enregistrement débattu ----------
  var NET = { loaded: false, loading: false, error: '', version: 0, saved: '', timer: null, saving: false, again: false, note: '', act: null };
  // Activités qui ont allumé « Management » (cache des activités de app.js) ; ACT.cur = id de l'activité affichée, ou 'all' (« Tous », résumé) quand il y en a plusieurs.
  var ACT = { cur: null, open: false, sums: {}, sumsBusy: false };
  function acts() { return ((TMT.getActivitiesCache && TMT.getActivitiesCache()) || []).filter(function (a) { return a && a.managementOn === true; }); }
  function hasAny() { return !!(TMT.modules && TMT.modules.managementAllowed && TMT.modules.managementAllowed()) && acts().length > 0; }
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
    if (ACT.cur == null) { NET.loaded = false; NET.error = 'Allumez « Management » dans les réglages d’une activité (Avancé).'; return draw(); }
    if (NET.loading) return; NET.loading = true; NET.error = ''; NET.act = ACT.cur; draw();
    req('GET', undefined, false, NET.act).then(function (x) {
      NET.loading = false;
      if (x.status === 403 && x.d && x.d.code === 'management_off') { NET.error = 'Management est éteint pour cette activité (réglages de l’activité, Avancé).'; return draw(); }
      if (x.status === 403) { NET.error = 'Le module Management est réservé aux comptes entreprise.'; return draw(); }
      if (!x.ok) { NET.error = x.status >= 500 ? 'Serveur en redémarrage. Réessayez dans un instant.' : (x.d && x.d.error) || 'Erreur serveur.'; return draw(); }
      var doc = x.d.doc && typeof x.d.doc === 'object' && Array.isArray(x.d.doc.P) ? x.d.doc : null;
      if (NET.act !== ACT.cur) { NET.loaded = false; return load(); } // l'activité a changé pendant le chargement
      setDoc(doc || seed()); NET.version = x.d.version || 0; NET.saved = doc ? JSON.stringify(docOut()) : ''; NET.loaded = true;
      if (!S.stack.length) resetView('grp');
      draw();
    }, function () { NET.loading = false; NET.error = 'Connexion impossible. Réessayez.'; draw(); });
  }
  function dirty() { return NET.loaded && JSON.stringify(docOut()) !== NET.saved; }
  function schedule() { if (!dirty()) return; clearTimeout(NET.timer); NET.timer = setTimeout(save, 800); }
  function save(keep) {
    clearTimeout(NET.timer);
    if (!NET.loaded || !dirty()) return;
    if (NET.saving) { NET.again = true; return; }
    NET.saving = true; NET.again = false;
    var snap = JSON.stringify(docOut());
    req('PUT', { doc: JSON.parse(snap), baseVersion: NET.version }, keep === true, NET.act).then(function (x) {
      NET.saving = false;
      if (x.ok) { NET.version = x.d.version || NET.version + 1; NET.saved = snap; NET.note = ''; if (NET.again || dirty()) schedule(); return; }
      if (x.status === 409) { // modifié ailleurs : on reprend la version du serveur
        NET.note = 'Ce module a été modifié ailleurs : la version la plus récente est affichée.';
        if (x.d && x.d.doc && Array.isArray(x.d.doc.P)) { setDoc(x.d.doc); NET.version = x.d.version || NET.version; NET.saved = JSON.stringify(docOut()); draw(); }
        else { NET.loaded = false; NET.loading = false; load(); }
        return;
      }
      NET.note = x.status === 403 ? 'Enregistrement refusé : module réservé aux comptes entreprise.' : 'Enregistrement impossible pour le moment. Nouvel essai dans un instant.';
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
      (ACT.open ? '<div class="tasksFilterPanel cmpGlass mgScopePanel">' + items.map(function (x) { return '<button type="button" class="tasksChoice' + (String(x[0]) === String(ACT.cur) ? ' on' : '') + '" data-a="pick:' + x[0] + '">' + (x[2] ? '<span class="tasksDot" style="background:' + C(x[2]) + '"></span>' : '') + E(x[1]) + '</button>'; }).join('') + '</div>' : '') + '</div>';
  }
  function tousPage() {
    var l = acts(), tot = { d: 0, t: 0, a: 0 };
    var rows = l.map(function (a) {
      var m = ACT.sums[a.id]; if (m) { tot.d += m.d; tot.t += m.t; tot.a += m.a; }
      return gr('<span class="dotc" style="background:' + C(a.color) + '"></span>', E(a.name), m ? m.d + ' / ' + m.t + ' faites' + (m.a ? ' · ' + m.a + ' à traiter' : '') : (ACT.sumsBusy ? 'Chargement…' : 'Aucune donnée pour le moment'), 'pick:' + a.id, m && m.t ? '<b>' + Math.round(100 * m.d / m.t) + ' %</b>' : '');
    }).join('');
    return '<div class="mgTop mgTopS">' + chip() + '</div>' + stats([[tot.t ? Math.round(100 * tot.d / tot.t) + ' %' : '0 %', 'Avancement'], [tot.a, 'À traiter', tot.a ? O : '']]) + bt('Activités', 'Touchez une activité pour l’ouvrir') + gl(rows) + '<div class="hint">Chaque activité a son propre Management.</div>';
  }

  // ---------- état d'écran (jamais enregistré) ----------
  var S = { role: 'dir', grp: true, view: 'grp', preview: false, stack: [], tab: 'today', filter: 'all', toast: '', modal: null, draft: {}, nw: { n: '', poste: 'Boulanger', lvl: 'Acteur', site: 'cv' }, gt: 'ap', allA: false, jf: { who: 'all', per: 'all' } };
  function resetView(v) {
    S.view = v; S.role = (v === 'grp' || v === 'ent') ? 'dir' : v; S.grp = v === 'grp';
    S.stack = v === 'grp' ? [{ p: 'group' }] : v === 'ent' ? [{ p: 'home' }] : (v === 'act' || v === 'vis') ? [{ p: 'me' }] : [{ p: 'pdv', k: 'cv' }];
    S.tab = 'today'; S.filter = v === 'resp' ? 'cv' : 'all'; S.modal = null; S.gt = 'ap'; S.allA = false;
  }

  // ---------- aides ----------
  function C(c) { return /^#[0-9a-fA-F]{3,8}$/.test(String(c)) ? c : 'transparent'; } // couleur de donnée : seule une valeur hexadécimale va dans un style
  function E(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var vr = function () { return S.role === 'dir' ? 3 : 2; };
  var scope = function () { return S.role === 'dir' ? ['cv', 'q'] : ['cv']; };
  var vt = function (t) { return scope().indexOf(t.site) !== -1 && RK[t.vis || 'Tous'] <= vr(); };
  var seeObj = function (o) { return (o.lvl !== 'Groupe' || S.grp) && RK[o.vis] <= vr() && (S.role === 'dir' || ((!o.site || o.site === 'cv') && PERM.resp.obj)); };
  var person = function (id) { return P.filter(function (x) { return x.id === id; })[0]; };
  var cur = function () { return S.stack[S.stack.length - 1]; };
  var WHO = function () { return { dir: 'Direction', resp: 'Marc', act: 'Julie', vis: 'Samir' }[S.role]; };
  function lg(w) { LOG.unshift({ d: 'Aujourd’hui', t: new Date().toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }), who: WHO(), w: w }); if (LOG.length > 200) LOG.length = 200; }
  function need(k, msg) { if (S.role !== 'dir' && !PERM[S.role === 'resp' ? 'resp' : S.role][k]) { toast('Droit retiré par la direction : ' + msg); return true; } return false; }
  function toast(m) { S.toast = m; draw(); clearTimeout(toast.t); toast.t = setTimeout(function () { S.toast = ''; draw(); }, 2400); }
  var av = function (n, sz) { sz = sz || 34; return '<span class="mgAv" style="width:' + sz + 'px;height:' + sz + 'px;font-size:' + Math.round(sz / 2.4) + 'px">' + E(String(n)[0]) + '</span>'; };
  var dot = function (c) { return '<span class="sbar" style="background:' + C(c) + '"></span>'; };
  var btn = function (t, a, pri) { return '<button class="btn ' + (pri === false ? 'ghost' : 'btn-primary') + ' btnx" data-a="' + a + '">' + t + '</button>'; };
  var wide = function (t, a, pri) { return '<button class="btn ' + (pri === false ? 'ghost' : 'btn-primary') + '" data-a="' + a + '">' + t + '</button>'; };
  var lateList = function () { return T.filter(function (x) { return x.late && x.st !== 'done' && (x.lateH || 0) >= THR; }); };
  function st(s) {
    var t = T.filter(function (x) { return x.site === s && vt(x); });
    var f = function (fn) { return t.filter(fn).length; };
    return { n: t.length, done: f(function (x) { return x.st === 'done'; }), late: f(function (x) { return x.late && x.st !== 'done' && (x.lateH || 0) >= THR; }), pend: f(function (x) { return x.st === 'pending'; }), blk: f(function (x) { return x.st === 'blocked'; }), none: f(function (x) { return !x.who; }) };
  }
  function cd(c) { var a = c.exp.split('-').map(Number); var n = new Date(); return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / DAY_MS); }
  function certs() { return CERT.filter(function (c) { return person(c.p) && scope().indexOf(person(c.p).site) !== -1 && cd(c) <= 30; }); }
  function alerts() { return { cert: certs(), pend: T.filter(function (x) { return x.st === 'pending' && x.valBy !== 'resp'; }), blk: T.filter(function (x) { return x.st === 'blocked'; }), late: lateList(), none: T.filter(function (x) { return !x.who; }) }; }
  function nAlerts() { var a = alerts(); return (a.cert.length ? 1 : 0) + (a.pend.length ? 1 : 0) + a.blk.length + (a.late.length ? 1 : 0) + (a.none.length ? 1 : 0); }
  function pstat(p) {
    if (ABS[p.id]) return ['Absent(e)', O];
    var t = T.filter(function (x) { return x.who === p.id; });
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
  function stats(L) { return '<div class="stats">' + L.map(function (x) { return '<div><div class="big"' + (x[2] ? ' style="color:' + x[2] + '"' : '') + '>' + x[0] + '</div><div class="lbl">' + x[1] + '</div></div>'; }).join('') + '</div>'; }
  var crumb = function (t) { return '<button class="crumb" data-a="back">‹ ' + t + '</button>'; };
  function head(title, subt, back) { return '<div class="wh"><div class="grow">' + (title ? '<div class="pageT">' + title + '</div>' : '') + (subt ? '<div class="pageS">' + subt + '</div>' : '') + '</div>' + (back ? '<button class="cmpClose" data-a="back" aria-label="Fermer">✕</button>' : '') + '</div>'; }
  function seg(items, active, pre) { return '<div class="segScroll"><div class="cmpSeg">' + items.map(function (i) { return '<button class="' + (i[0] === active ? 'on' : '') + '" data-a="' + pre + ':' + i[0] + '">' + i[1] + '</button>'; }).join('') + '</div></div>'; }
  var money = function (n) { return n.toFixed(2).replace('.', ','); };
  var lk = function (t, h, a) { return '<div class="entryCard mgLk" data-a="' + a + '" role="button" tabindex="0"><div class="row2"><div class="grow"><b>' + t + '</b><div class="hint">' + h + '</div></div><span class="hint">›</span></div></div>'; };
  var ids = function () { return S.role === 'dir' ? (S.filter === 'all' ? ['cv', 'q'] : [S.filter]) : ['cv']; };
  var tk = function (i) { return T.filter(function (t) { return t.id == i; })[0]; };

  function trow(t) {
    var p = t.who ? person(t.who) : null;
    var s = '↻ ' + E(t.rec) + (t.late && t.st !== 'done' ? ' · <span style="color:' + O + '">en retard</span>' : '') + (t.st === 'pending' ? ' · à valider' : '') + (t.st === 'blocked' ? ' · <span style="color:' + R + '">bloquée</span>' : '') +
      (t.lock ? ' · <span style="color:var(--purple)">verrouillée' + (t.lockWhy ? ' (' + E(t.lockWhy) + (t.lockEnd ? ', ' + E(t.lockEnd.toLowerCase()) : '') + ')' : '') + '</span>' : '') +
      (t.valBy && t.valBy !== 'auto' ? ' · validation : ' + E(VL[t.valBy] || '').toLowerCase() : '') + (t.fromMod ? ' · modèle v' + t.fromMod : '') + (t.vis && t.vis !== 'Tous' && S.role === 'dir' ? ' · caché (' + E(t.vis) + ')' : '');
    return '<div class="tasksPopRow"><button class="tasksPopCheck" aria-label="Cocher la tâche" ' + (t.st === 'done' ? 'aria-pressed="true"' : '') + ' data-a="chk:' + t.id + '"></button><div class="tasksPopText"><b>' + E(t.l) + '</b><small>' + s + '</small></div>' +
      (p ? '<span data-a="person:' + p.id + '" class="mgPerson" role="button" tabindex="0" aria-label="' + E(p.n) + '">' + av(p.n, 28) + '</span>' : '<button class="brq" data-a="pick:' + t.id + '">Assigner</button>') +
      (S.role === 'dir' ? '<button class="mini" data-a="opt:' + t.id + '" aria-label="Options de la tâche">⋯</button>' : '') + '</div>';
  }
  function entNums(e) {
    if (e.id === 'bak') { var n = 0, d = 0; ['cv', 'q'].forEach(function (k) { var s = st(k); n += s.n; d += s.done; }); return { d: d, t: n, a: nAlerts() }; }
    var s = e.sites; return { d: s.reduce(function (a, x) { return a + x.d; }, 0), t: s.reduce(function (a, x) { return a + x.t; }, 0), a: s.reduce(function (a, x) { return a + x.a; }, 0) };
  }
  function spark(v) { return '<div class="mgSpark">' + v.map(function (x, k) { return '<i style="height:' + Math.max(3, Math.round(x * 0.34)) + 'px;' + (k === v.length - 1 ? 'background:var(--purple)' : '') + '"></i>'; }).join('') + '</div>'; }
  var topLink = function () { return S.role === 'dir' && S.stack.length === 1 ? '<div class="mgTop' + (acts().length > 1 ? ' mgTopS' : '') + '">' + chip() + '<button class="mgLink" data-a="go:reglages">Réglages du module ›</button></div>' : ''; };
  var pctO = function (o) { return Math.min(100, Math.round(100 * o.val / o.cible)); };

  // ---------- pages ----------
  function group() {
    var nums = ENT.map(entNums), D = nums.reduce(function (a, x) { return a + x.d; }, 0), Tt = nums.reduce(function (a, x) { return a + x.t; }, 0), A = nums.reduce(function (a, x) { return a + x.a; }, 0);
    var esc = T.filter(function (t) { return t.st === 'blocked' && ESC.grp && t.blockedH >= ESC.delay * 2; });
    var pc = function (n) { return n.t ? Math.round(100 * n.d / n.t) : 0; };
    var sites = [].concat(ENT.filter(function (e) { return e.sites; }).reduce(function (a, e) { return a.concat(e.sites.map(function (x) { return { n: x.n, e: e.n.split(' ')[0], p: x.t ? Math.round(100 * x.d / x.t) : 0, w: 70 }; })); }, []),
      ['cv', 'q'].map(function (k) { var x = st(k); return { n: SITES[k].n, e: 'Boulangerie', p: x.n ? Math.round(100 * x.done / x.n) : 0, w: k === 'cv' ? 61 : 58 }; })).sort(function (a, b) { return b.p - a.p; });
    var gt = S.gt || 'ap', b;
    if (gt === 'ap') {
      b = stats([[Tt ? Math.round(100 * D / Tt) + ' %' : '0 %', 'Avancement'], [A, 'À traiter', A ? O : ''], [esc.length, 'Escaladé' + (esc.length > 1 ? 's' : ''), esc.length ? R : '']]) +
        (esc.length ? gl(gr(dot(R), 'Incident escaladé au groupe', esc.map(function (t) { return E(t.l) + ' · ' + E(SITES[t.site].n) + ' · ' + t.blockedH + ' h'; }).join(' ; '), 'go:escalade')) : '') +
        bt('Entreprises', 'Touchez une entreprise pour l’ouvrir') + gl(ENT.map(function (e, i) { var n = nums[i]; return gr('<span class="dotc" style="background:' + C(e.c) + '"></span>', E(e.n), n.d + ' / ' + n.t + ' faites' + (n.a ? ' · ' + n.a + ' à traiter' : ''), (e.id === 'bak' ? 'ent:' : 'aper:') + e.id, '<b>' + pc(n) + ' %</b>'); }).join('')) +
        '<div class="hint">Seule la direction du groupe voit cette page. Chaque entreprise ne voit que ses données.</div>';
    } else {
      b = '<div class="mgBlock"><b>Comparaison sur 7 jours</b><div class="mgGap"></div>' + ENT.map(function (e, i) {
        var h = (HIST[e.id] || [60, 60, 60, 60, 60, 60]).concat([pc(nums[i])]), avg = Math.round(h.slice(0, 6).reduce(function (a, x) { return a + x; }, 0) / 6), dl = h[5] - avg;
        return '<div class="mgCmp"><div class="row2"><span class="dotc" style="background:' + C(e.c) + '"></span><b>' + E(e.n) + '</b></div><div class="hint">Hier ' + h[5] + ' % · ' + (dl >= 0 ? '▲ +' : '▼ ') + dl + ' pts par rapport à la moyenne (' + avg + ' %)</div>' + spark(h) + '</div>';
      }).join('') + '<div class="row2 mgDays">' + ['V', 'S', 'D', 'L', 'M', 'M', 'Auj.'].map(function (d) { return '<div class="grow hint">' + d + '</div>'; }).join('') + '</div><div class="hint">La dernière barre (violette) est aujourd’hui, encore en cours.</div><div class="mgGap"></div><b>Classement des sites</b><div class="mgGap"></div>' +
        sites.map(function (x, k) { return '<div class="row2 mgRank"><b class="mgRk">' + (k + 1) + '</b><div class="grow"><b>' + E(x.n) + '</b><div class="hint">' + E(x.e) + ' · moyenne 7 jours : ' + x.w + ' %</div></div><b>' + x.p + ' %</b></div>'; }).join('') + '</div>';
    }
    return topLink() + sub([['ap', 'Aperçu'], ['cp', 'Comparaison']], gt, 'gt') + b;
  }
  function aper(id) {
    var e = ENT.filter(function (x) { return x.id === id; })[0]; if (!e || !e.sites) return crumb('Groupe') + '<div class="hint">Entreprise introuvable.</div>';
    var d = e.sites.reduce(function (a, x) { return a + x.d; }, 0), t = e.sites.reduce(function (a, x) { return a + x.t; }, 0);
    return crumb('Groupe') + '<div class="pageT mgPad">' + E(e.n) + '</div>' + stats([[t ? Math.round(100 * d / t) + ' %' : '0 %', 'Avancement'], [e.sites.reduce(function (a, x) { return a + x.a; }, 0), 'À traiter']]) + bt('Sites') +
      gl(e.sites.map(function (x) { return gr(null, E(x.n), x.d + ' / ' + x.t + ' faites' + (x.a ? ' · ' + x.a + ' à traiter' : ''), '', '<b>' + (x.t ? Math.round(100 * x.d / x.t) : 0) + ' %</b>'); }).join('')) +
      '<div class="hint">Aperçu : les écrans détaillés de cette entreprise reprennent ceux de la Boulangerie Fontaine (données d’exemple).</div>';
  }
  function home() {
    var I = ids(), a = alerts(), inS = function (t) { return I.indexOf(t.site) !== -1; }, mgr = S.role === 'dir';
    var T_ = T.filter(function (t) { return inS(t) && vt(t); }), done = T_.filter(function (t) { return t.st === 'done'; }).length, late = T_.filter(function (t) { return t.late && t.st !== 'done' && (t.lateH || 0) >= THR; }).length;
    var pvl = mgr ? a.pend.filter(inS) : T_.filter(function (t) { return t.st === 'pending' && t.valBy === 'resp'; });
    var h = topLink() + (S.grp && S.stack.length > 1 ? crumb('Groupe') : '') + (mgr ? seg([['all', 'Tous'], ['cv', E(SITES.cv.n)], ['q', E(SITES.q.n)]], S.filter, 'flt') : '<div class="hint">' + E(SITES.cv.n) + ' · votre site</div>') +
      stats([[T_.length ? Math.round(100 * done / T_.length) + ' %' : '0 %', 'Avancement'], [late, 'En retard', late ? R : ''], [pvl.length, 'À valider', pvl.length ? O : '']]) +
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
      if (mgr && S.filter === 'all') h += bt('Sites', 'Touchez un site pour le filtrer') + gl(['cv', 'q'].map(function (k) { var x = st(k); return gr(null, E(SITES[k].n), x.done + ' / ' + x.n + ' faites · ' + x.late + ' en retard', 'flt:' + k, '<b>' + (x.n ? Math.round(100 * x.done / x.n) : 0) + ' %</b>'); }).join(''));
      I.forEach(function (k) {
        var l = T_.filter(function (x) { return x.site === k; }); if (!l.length) return;
        if (I.length > 1) h += bt('Tâches · ' + E(SITES[k].n)) + '<div class="tasksPopList">' + l.map(trow).join('') + '</div>';
        else secs(l).forEach(function (sc) { var m = l.filter(function (x) { return x.sec === sc; }); if (m.length) h += bt(E(sc)) + '<div class="tasksPopList">' + m.map(trow).join('') + '</div>'; });
      });
      if (mgr && I.length === 1 && T_.length) h += '<button class="btn ghost mgDanger" data-a="slk:' + I[0] + '">' + (T_.every(function (x) { return x.lock; }) ? 'Déverrouiller tout le site' : 'Verrouiller tout le site') + '</button>';
    } else if (S.tab === 'team') {
      h += gl(P.filter(function (p) { return I.indexOf(p.site) !== -1; }).map(function (p) { var s = pstat(p); return gr(av(p.n, 36), E(p.n), E(p.role) + (I.length > 1 ? ' · ' + E(SITES[p.site].n) : '') + ' · <span style="color:' + s[1] + '">' + s[0] + '</span>', 'person:' + p.id); }).join('')) +
        (mgr ? '<button class="cmpAdd" data-a="arr:' + I[0] + '"><b>+</b> Ajouter un employé</button>' : '') + (mgr ? gl(gr(null, 'Formation et conformité', 'Certificats de l’équipe', 'go:formation')) : '');
    } else if (S.tab === 'plan') {
      h += I.map(function (k) { return (I.length > 1 ? bt(E(SITES[k].n)) : '') + planView(k); }).join('');
    } else {
      h += bt('Objectifs') + (I.map(function (k) { return OB.filter(function (o) { return o.site === k && seeObj(o); }).map(function (o) { return objc(o); }).join(''); }).join('') || '<div class="hint">Aucun objectif visible.</div>') + gl(gr(null, 'Arbre complet des objectifs', 'Du groupe aux sites', 'go:obj')) + I.map(function (k) { return bilCard(k); }).join('');
    }
    return h;
  }
  function secs(l) { return Object.keys(l.reduce(function (m, t) { m[t.sec] = 1; return m; }, {})); }
  function reglages() {
    return head('Réglages du module', '', 1) + bt('Organisation') + gl(gr(null, 'Vocabulaire et organisation', 'Niveaux, postes, sections', 'go:voc') + gr(null, 'Modèle de journée type', 'Tâches communes · version ' + MOD.v, 'go:modele') + gr(null, 'Droits des rôles', 'Responsable, Acteur, Visionneur', 'go:droits') + gr(null, 'Aperçu par rôle', 'Voir le module comme un autre rôle', 'go:apercu')) +
      gl(gr(null, 'Objectifs', 'Du groupe aux sites · ' + OB.filter(seeObj).length, 'go:obj')) + bt('Suivi et conformité') + gl(gr(null, 'Formation et conformité', CERT.length + ' certificats suivis', 'go:formation')) +
      gl(gr(null, 'Journal des changements', LOG.length + ' entrées · exportable', 'go:journal') + gr(null, 'Notifications par rôle', 'Qui reçoit quoi, et à quelle heure', 'go:notifs')) +
      bt('Alertes et règles') + gl(gr(null, 'Escalade des incidents', 'Délai : ' + ESC.delay + ' h', 'go:escalade') + gr(null, 'Seuil de retard', ['Dès le retard', 'Après 1 h', 'Après 2 h'][THR], 'thrm')) +
      (SEED ? '<div class="hint">Données d’exemple : ce module est présenté avec une boulangerie fictive à deux sites. Vos changements sont enregistrés dans votre compte.</div>' : '');
  }
  function apercu() {
    var L = [['grp', 'Direction du groupe', 'Toutes les entreprises'], ['ent', 'Direction d’entreprise', 'Les sites d’une entreprise'], ['resp', 'Responsable (Marc)', 'Son site seulement'], ['act', 'Acteur (Julie)', 'Ses tâches'], ['vis', 'Visionneur (Samir)', 'Lecture et cochage']];
    return head('Aperçu par rôle', 'Voir le module comme un autre rôle', 1) + gl(L.map(function (x) { return gr(null, x[1], x[2], 'view:' + x[0], S.view === x[0] ? '<span class="hint">Affiché</span>' : ''); }).join('')) + '<div class="hint">Un bandeau vous permet de quitter l’aperçu à tout moment. Vos changements restent enregistrés.</div>';
  }
  function pdv(k) {
    var s = SITES[k], t = T.filter(function (x) { return x.site === k && vt(x); }), b = '', todo = st(k);
    var pv = t.filter(function (x) { return x.st === 'pending' && x.valBy === (S.role === 'dir' ? 'dir' : 'resp'); }).length;
    if (S.tab === 'today') {
      b += stats([[todo.done + ' / ' + todo.n, 'Faites', todo.done === todo.n ? G : ''], [todo.late, 'En retard', todo.late ? R : G], [pv, 'À valider', pv ? O : G]]) + '<div class="pbar"><i style="width:' + (todo.n ? Math.round(100 * todo.done / todo.n) : 0) + '%"></i></div>' +
        (pv ? '<div class="entryCard" style="border-color:' + R + '"><div class="row2"><div class="grow"><b>' + pv + ' tâche' + (pv > 1 ? 's' : '') + ' à valider</b><div class="hint">Terminées, en attente d’accord</div></div>' + btn('Valider', 'go:valider') + '</div></div>' : '');
      secs(t).forEach(function (sec) { var l = t.filter(function (x) { return x.sec === sec; }); b += '<h2 class="sectionTitle mgSec">' + E(sec) + '</h2><div class="tasksPopList">' + l.map(trow).join('') + '</div>'; });
      b += bilCard(k);
      if (S.role === 'dir' && t.length) b += wide(t.every(function (x) { return x.lock; }) ? 'Déverrouiller tout le site' : 'Verrouiller tout le site', 'slk:' + k, false);
    } else if (S.tab === 'team') {
      var ks = S.role !== 'dir' ? ['cv'] : S.filter === 'all' ? ['cv', 'q'] : [S.filter];
      b += (S.role !== 'dir' ? '' : seg([['all', 'Tous'], ['cv', E(SITES.cv.n)], ['q', E(SITES.q.n)]], S.filter, 'flt')) + '<div class="grid2">' + P.filter(function (p) { return ks.indexOf(p.site) !== -1; }).map(function (p) {
        var x = pstat(p), tt = T.filter(function (y) { return y.who === p.id; });
        return '<div class="entryCard" data-a="person:' + p.id + '" role="button" tabindex="0" style="' + (ABS[p.id] ? 'opacity:.6' : '') + '">' + av(p.n, 44) + '<div class="mgName"><b>' + E(p.n) + '</b></div><div class="hint">' + E(p.role) + ' · ' + E(SITES[p.site].n) + '</div><div class="row2 mgCenter">' + dot(x[1]) + '<span class="hint">' + x[0] + '</span></div>' +
          (p.role !== 'Responsable' ? '<div class="hint">' + tt.filter(function (y) { return y.st === 'done'; }).length + ' / ' + tt.length + ' faite' + (tt.length > 1 ? 's' : '') + '</div>' : '') + '</div>';
      }).join('') + '</div>' + wide('+ Ajouter un employé', 'arr:' + k) + lk('Formation et conformité', 'Certificats de l’équipe', 'go:formation');
    } else if (S.tab === 'plan') b += planView(k);
    else b += OB.filter(function (o) { return o.site === k && seeObj(o); }).map(function (o) { return objc(o); }).join('') || '<div class="hint">Aucun objectif visible pour ce site.</div>';
    return head(E(s.n), 'Responsable : ' + (k === 'cv' ? 'Marc Lemoine' : 'Nadia Roy'), S.stack.length > 1) + seg([['today', 'Aujourd’hui'], ['team', 'Équipe'], ['plan', 'Planning'], ['obj', 'Objectifs']], S.tab, 'tab') + b;
  }
  function objc(o, d) {
    d = d || 0;
    var par = OB.filter(function (z) { return z.id === o.parent; })[0];
    var ctl = S.role === 'dir' ? '<div class="row2 mgCtl"><button class="mini" data-a="ovz:' + o.id + '">Visible : ' + o.vis + '</button><button class="mini ' + (o.lock ? 'on' : '') + '" data-a="olk:' + o.id + '">' + (o.lock ? 'Verrouillé' : 'Libre') + '</button></div>' : '<div class="hint">' + (o.lock ? 'Verrouillé par la direction' : 'Modifiable') + '</div>';
    return '<div class="entryCard" style="margin-left:' + d * 14 + 'px;' + (d ? 'border-left:3px solid var(--purple)' : '') + '"><div class="row2"><div class="grow"><b>' + E(o.t) + '</b><div class="hint">' + o.lvl + (o.site ? ' · ' + E(SITES[o.site].n) : '') + ' · échéance ' + E(o.due) + '</div></div><b>' + pctO(o) + ' %</b></div><div class="hint">' + o.val + ' / ' + o.cible + ' ' + E(o.unit) + '</div><div class="pbar"><i style="width:' + pctO(o) + '%"></i></div>' +
      (par && seeObj(par) ? '<div class="hint">Contribue à : ' + E(par.t) + '</div>' : '') + ctl + '</div>';
  }
  function obj() {
    var vis = OB.filter(seeObj), roots = vis.filter(function (o) { return !vis.filter(function (z) { return z.id === o.parent; })[0]; });
    var rec = function (o, d) { return objc(o, d) + vis.filter(function (z) { return z.parent === o.id; }).map(function (z) { return rec(z, d + 1); }).join(''); };
    return head('Objectifs', 'Du groupe aux sites', 1) + (roots.map(function (o) { return rec(o, 0); }).join('') || '<div class="hint">Aucun objectif visible pour votre niveau.</div>');
  }
  function pers(id) {
    var p = person(id); if (!p) return head('', '', 1) + '<div class="hint">Personne introuvable.</div>';
    var t = T.filter(function (x) { return x.who === id; }), b = t.filter(function (x) { return x.st === 'blocked'; })[0];
    var n = function (s) { return t.filter(function (y) { return y.st === s; }).length; };
    return head('', '', 1) + '<div class="row2 mgPad">' + av(p.n, 48) + '<div class="grow"><b>' + E(p.n) + '</b><div class="hint">' + E(p.role) + ' · ' + E(SITES[p.site].n) + ' · ' + (ABS[id] ? 'absent(e) · ' + E(ABS[id]) : 'présent(e)') + '</div></div></div>' +
      '<div class="row2 mgKpis"><div class="entryCard grow"><b>' + n('done') + ' / ' + t.length + '</b><div class="hint">faites</div></div><div class="entryCard grow"><b style="color:' + R + '">' + n('blocked') + '</b><div class="hint">bloquée</div></div><div class="entryCard grow"><b>' + n('pending') + '</b><div class="hint">à valider</div></div></div>' +
      (b ? '<div class="entryCard" style="border-color:' + R + '"><b>' + E(b.l) + '</b><div class="hint" style="color:' + R + '">Bloquée : « ' + E(b.msg) + ' »</div><div class="row2 mgCtl">' + btn('Répondre', 'reply:' + b.id, false) + btn('Réassigner', 'reas:' + b.id, false) + '</div></div>' : '') +
      '<div class="tasksPopList">' + (t.filter(function (y) { return y !== b; }).map(trow).join('') || '<div class="hint">Aucune tâche assignée.</div>') + '</div>' + certCard(id) +
      wide('+ Assigner une tâche à ' + E(p.n), 'add:' + id) + wide(ABS[id] ? 'Marquer présent(e)' : 'Marquer absent(e)', 'abs:' + id, false) + (S.role === 'dir' ? wide('Départ de l’employé', 'dep:' + id, false) : '');
  }
  function valider() {
    var l = T.filter(function (x) { return x.st === 'pending' && vt(x) && (S.role === 'dir' ? x.valBy !== 'resp' : x.valBy === 'resp'); });
    return head('Valider', l.length ? l.length + ' tâche' + (l.length > 1 ? 's' : '') + ' en attente de ' + (S.role === 'dir' ? 'votre accord' : 'votre validation') : '', 1) +
      (l.length ? l.map(function (t) { return '<div class="entryCard"><b>' + E(t.l) + '</b><div class="hint">' + E(person(t.who).n) + ' · ' + E(SITES[t.site].n) + ' · ' + E(t.ago || '') + '</div><div class="row2 mgCtl">' + btn('Refuser', 'no:' + t.id, false) + '<span class="grow"></span>' + btn('Valider', 'ok:' + t.id) + '</div></div>'; }).join('') + wide('Tout valider (' + l.length + ')', 'okall') + (S.role === 'dir' ? wide('Déléguer aux responsables', 'dlg', false) : '') : '<div class="entryCard"><b>Tout est validé</b></div>');
  }
  function assign() {
    var l = T.filter(function (x) { return !x.who && vt(x); });
    return head('Assigner', 'Tâches sans personne', 1) + (l.map(function (t) { return '<div class="entryCard"><b>' + E(t.l) + '</b><div class="hint">' + E(SITES[t.site].n) + '</div><div class="row2 mgChips">' + P.filter(function (p) { return p.site === t.site && !ABS[p.id]; }).map(function (p) { return '<button class="mini" data-a="set:' + t.id + ':' + p.id + '">' + E(p.n) + '</button>'; }).join('') + '</div></div>'; }).join('') || '<div class="entryCard"><b>Tout est assigné</b></div>');
  }
  function modele() {
    return head('Modèle de journée type', 'Modèle central, version ' + MOD.v, 1) + '<h2 class="sectionTitle mgSec">Tâches du modèle</h2>' + MOD.items.map(function (i, n) { return '<div class="entryCard"><div class="row2"><div class="grow"><b>' + E(i.l) + '</b><div class="hint">' + E(i.sec) + ' · ' + E(i.rec) + '</div></div><button class="mini ' + (i.on ? 'on' : '') + '" data-a="mt:' + n + '">' + (i.on ? 'Incluse' : 'Exclue') + '</button></div></div>'; }).join('') +
      '<h2 class="sectionTitle mgSec">Diffusion et dérogations</h2>' + ['cv', 'q'].map(function (k) { return '<div class="entryCard" style="border-left:4px solid ' + SITES[k].c + '"><div class="row2"><div class="grow"><b>' + E(SITES[k].n) + '</b></div><button class="mini ' + (MOD.sites[k] ? 'on' : '') + '" data-a="ms:' + k + '">' + (MOD.sites[k] ? 'Diffusé' : 'Non diffusé') + '</button></div><div class="row2 mgCtl"><div class="grow hint">Le responsable peut modifier les tâches du modèle</div><button class="mini ' + (MOD.local[k] ? 'on' : '') + '" data-a="ml:' + k + '">' + (MOD.local[k] ? 'Oui' : 'Non') + '</button></div></div>'; }).join('') +
      wide('Diffuser (version ' + (MOD.v + 1) + ')', 'dif') + '<div class="hint">Sans dérogation, les tâches du modèle sont verrouillées pour les responsables (motif : modèle central).</div>';
  }
  function droits() {
    return head('Droits des rôles', 'Réglables par la direction', 1) + [['resp', 'Responsable'], ['act', 'Acteur'], ['vis', 'Visionneur']].map(function (rn) {
      return '<div class="entryCard"><b>' + rn[1] + '</b>' + Object.keys(PL).map(function (k) { return '<div class="row2 mgCtl"><div class="grow hint">' + PL[k] + '</div><button class="mini ' + (PERM[rn[0]][k] ? 'on' : '') + '" data-a="pm:' + rn[0] + ':' + k + '">' + (PERM[rn[0]][k] ? 'Oui' : 'Non') + '</button></div>'; }).join('') + '</div>';
    }).join('') + '<div class="hint">Les droits sont hérités vers le bas : un site suit son entreprise.</div>';
  }
  function bilCard(k) {
    var b = BIL[k], tot = b ? PR.reduce(function (a, p) { return a + (b[p.id] || 0) * p.p; }, 0) : 0;
    return '<div class="entryCard mgBilan"><div class="row2">' + dot(b ? G : O) + '<div class="grow"><b>Bilan de fin de journée</b><div class="hint">' + (b ? 'Reçu : ' + money(tot) + ' $ de ventes' : 'Total vendu à saisir par l’employé') + '</div></div>' + btn(b ? 'Modifier' : 'Saisir', 'bs:' + k, false) + '</div></div>';
  }
  function saisie(k) {
    var d = S.draft[k] = S.draft[k] || {}, w = k === 'cv' ? 'Julie' : 'Lea', tot = PR.reduce(function (a, p) { return a + (d[p.id] || 0) * p.p; }, 0);
    return head('Bilan de fin de journée', w + ' · ' + E(SITES[k].n), 1) + '<div class="entryCard"><div class="pageS">Saisissez le total vendu aujourd’hui pour chaque produit. Les prix sont donnés en exemple, ils seront définis dans les Paramètres de l’entreprise.</div>' +
      PR.map(function (p) { return '<div class="row2 mgQty"><div class="grow"><b>' + E(p.n) + '</b><div class="hint">' + money(p.p) + ' $</div></div><button class="mini" data-a="q:' + k + ':' + p.id + '-" aria-label="Retirer un ' + E(p.n) + '">−</button><b class="mgNum">' + (d[p.id] || 0) + '</b><button class="mini" data-a="q:' + k + ':' + p.id + '+" aria-label="Ajouter un ' + E(p.n) + '">+</button></div>'; }).join('') +
      '<div class="row2"><div class="grow"><b>Résultat du jour</b></div><b class="mgTotal">' + money(tot) + ' $</b></div></div>' + wide('Envoyer le bilan', 'bsend:' + k);
  }
  function planView(k) {
    var ps = P.filter(function (p) { return p.site === k; });
    var wd = (new Date().getDay() + 6) % 7;
    return '<div class="entryCard"><div class="row2 mgPlanH"><div class="mgPlanN"></div>' + DAYS.map(function (d, i) { return '<div class="grow hint mgPlanD' + (i === wd ? ' now' : '') + '">' + d + '</div>'; }).join('') + '<div class="mgPlanT hint">h</div></div>' +
      ps.map(function (p) {
        var pl = PLAN[p.id] || ['R', 'R', 'R', 'R', 'R', 'R', 'R'], h = pl.filter(function (x) { return x === 'M' || x === 'S'; }).length * 8;
        return '<div class="row2 mgPlanR"><div class="mgPlanN hint"><b>' + E(p.n) + '</b></div>' + pl.map(function (c, i) { var a = i === wd && ABS[p.id]; return '<button class="mgCell c' + c + (a ? ' abs' : '') + (i === wd ? ' now' : '') + '" aria-label="' + E(p.n) + ' ' + DAYS[i] + '" data-a="cell:' + p.id + ':' + i + '"">' + (a ? 'A' : c === 'R' ? '' : c) + '</button>'; }).join('') + '<div class="mgPlanT hint">' + h + '</div></div>';
      }).join('') + '<div class="hint">M matin 6 h à 14 h · S soir 12 h à 20 h · C congé · A absent aujourd’hui. Touchez une case pour la changer. La colonne h donne les heures prévues, reprises par le module Chrono.</div></div>';
  }
  function arrivee() {
    var w = S.nw, chips = function (arr, c, pre) { return '<div class="row2 mgChips">' + arr.map(function (x) { return '<button class="mini ' + (x[0] === c ? 'on' : '') + '" data-a="' + pre + ':' + x[0] + '">' + (x[1] || x[0]) + '</button>'; }).join('') + '</div>'; };
    return head('Arrivée d’un employé', 'Création de l’accès', 1) + '<div class="entryCard"><b>Nom</b><input id="mgNwn" type="text" maxlength="80" value="' + E(w.n) + '" placeholder="Prénom et nom" aria-label="Nom de l’employé"><b>Poste</b>' + chips(['Boulanger', 'Vendeur(se)'].map(function (x) { return [x]; }), w.poste, 'np') + '<b>Droits</b>' + chips(['Acteur', 'Visionneur'].map(function (x) { return [x]; }), w.lvl, 'nl') + '<b>Site</b>' + chips([['cv', E(SITES.cv.n)], ['q', E(SITES.q.n)]], w.site, 'ns') + '</div>' +
      wide('Créer l’accès et inviter', 'mk') + '<div class="hint">La personne reçoit une invitation et ne voit que son site. Au départ, ses tâches sont reprises par un collègue.</div>';
  }
  function formation() {
    var L = CERT.filter(function (c) { return person(c.p) && scope().indexOf(person(c.p).site) !== -1; });
    return head('Formation et conformité', L.length + ' certificats suivis', 1) + L.slice().sort(function (a, b) { return cd(a) - cd(b); }).map(function (c) {
      var d = cd(c), x = d < 0 ? ['Expiré', R] : d <= 30 ? ['Expire bientôt', O] : ['Valide', G], pr = person(c.p), i = CERT.indexOf(c);
      return '<div class="entryCard"><div class="row2">' + dot(x[1]) + '<div class="grow"><b>' + E(pr.n) + ' · ' + E(c.n) + '</b><div class="hint">' + x[0] + ' · ' + (d < 0 ? 'expiré depuis ' + (-d) + ' jours' : 'dans ' + d + ' jours') + ' (' + E(c.exp) + ')</div></div></div>' + (d <= 30 ? '<div class="row2 mgCtl">' + btn('Rappeler', 'crm:' + i, false) + btn('Marquer renouvelé', 'crn:' + i) + '</div>' : '') + '</div>';
    }).join('') + '<div class="hint">Une alerte apparaît dans « À traiter » 30 jours avant l’expiration.</div>';
  }
  function certCard(id) {
    var L = CERT.filter(function (c) { return c.p === id; }); if (!L.length) return '';
    return '<div class="entryCard"><b>Formation et conformité</b>' + L.map(function (c) { var d = cd(c); return '<div class="row2 mgCtl">' + dot(d < 0 ? R : d <= 30 ? O : G) + '<div class="grow hint">' + E(c.n) + ' · ' + (d < 0 ? 'expiré' : 'dans ' + d + ' jours') + '</div></div>'; }).join('') + '</div>';
  }
  function escalade() {
    return head('Escalade des incidents', 'Une tâche bloquée remonte au niveau supérieur', 1) + '<div class="entryCard"><b>Délai avant escalade</b><div class="row2 mgChips">' + [1, 2, 4].map(function (h) { return '<button class="mini ' + (ESC.delay === h ? 'on' : '') + '" data-a="escd:' + h + '">' + h + ' h</button>'; }).join('') + '</div><div class="hint">Responsable, puis direction de l’entreprise après ce délai.</div></div>' +
      '<div class="entryCard"><div class="row2"><div class="grow"><b>Escalade à la direction du groupe</b><div class="hint">Après le double du délai (' + ESC.delay * 2 + ' h)</div></div><button class="mini ' + (ESC.grp ? 'on' : '') + '" data-a="escg">' + (ESC.grp ? 'Active' : 'Inactive') + '</button></div></div><h2 class="sectionTitle mgSec">Incidents en cours</h2>' +
      (T.filter(function (t) { return t.st === 'blocked'; }).map(function (t) { var lvl = t.blockedH >= ESC.delay * 2 && ESC.grp ? 'Direction du groupe' : t.blockedH >= ESC.delay ? 'Direction' : 'Responsable'; return '<div class="entryCard"><b>' + E(t.l) + '</b><div class="hint">' + E(SITES[t.site].n) + ' · bloquée depuis ' + t.blockedH + ' h · niveau actuel : ' + lvl + '</div></div>'; }).join('') || '<div class="hint">Aucun incident en cours.</div>') + wide('Simuler 2 h de plus', 'escsim', false);
  }
  function notifs() {
    return head('Notifications par rôle', 'Qui reçoit quoi', 1) + '<div class="entryCard"><div class="row2 mgNH"><div class="grow"></div>' + NR.map(function (r) { return '<div class="mgNC hint"><b>' + r + '</b></div>'; }).join('') + '</div>' +
      NT.map(function (t, i) { return '<div class="row2 mgNR"><div class="grow hint">' + t + '</div>' + NR.map(function (r, j) { return '<div class="mgNC"><button class="mini ' + (NOTIF.on[i + '|' + j] ? 'on' : '') + '" data-a="nt:' + i + ':' + j + '">' + (NOTIF.on[i + '|' + j] ? 'Oui' : 'Non') + '</button></div>'; }).join('') + '</div>'; }).join('') + '</div>' +
      '<div class="entryCard"><b>Heure du résumé de fin de journée</b><div class="row2 mgChips">' + ['18 h', '20 h', '22 h'].map(function (h) { return '<button class="mini ' + (NOTIF.hour === h ? 'on' : '') + '" data-a="nh:' + h.replace(' ', '') + '">' + h + '</button>'; }).join('') + '</div></div>';
  }
  function journal() {
    var L = LOG.filter(function (l) { return (S.jf.who === 'all' || l.who === S.jf.who) && (S.jf.per === 'all' || (l.d || 'Aujourd’hui') === 'Aujourd’hui'); });
    return head('Journal des changements', 'Qui a changé quoi, et quand', 1) + seg([['all', 'Tout le monde'], ['Direction', 'Direction'], ['Marc', 'Marc']], S.jf.who, 'jf') + seg([['all', 'Toute la période'], ['today', 'Aujourd’hui']], S.jf.per, 'jp') +
      L.map(function (l) { return '<div class="entryCard"><div class="row2"><b>' + E(l.who) + '</b><span class="grow"></span><span class="hint">' + E(l.d || 'Aujourd’hui') + ' · ' + E(l.t) + '</span></div><div class="hint">' + E(l.w) + '</div></div>'; }).join('') + wide('Exporter (' + L.length + ' lignes, CSV)', 'jx');
  }
  function voc() {
    var roles = Object.keys(P.reduce(function (m, p) { m[p.role] = 1; return m; }, {})), sc = secs(T);
    return head('Vocabulaire et organisation', 'Les noms s’adaptent à votre secteur', 1) + bt('Niveaux de l’organisation') + gl(gr(null, 'Groupe', 'Regroupe plusieurs entreprises') + gr(null, 'Entreprise', 'Une activité, une direction') + gr(null, 'Site', 'Là où l’équipe travaille') + gr(null, 'Équipe', 'Les personnes d’un site')) +
      bt('Postes') + gl(roles.map(function (r) { return gr(null, E(r), 'Poste proposé à l’arrivée d’un employé'); }).join('')) + '<button class="cmpAdd" data-a="vocadd"><b>+</b> Ajouter un poste</button>' +
      bt('Sections de tâches') + gl(sc.map(function (r) { return gr(null, E(r), 'Regroupe les tâches du modèle'); }).join('')) + '<button class="cmpAdd" data-a="vocadd"><b>+</b> Ajouter une section</button><div class="hint">Les droits (Responsable, Acteur, Visionneur) restent les mêmes dans tous les secteurs.</div>';
  }
  function me() {
    var id = ME[S.role], p = person(id); if (!p) return '<div class="hint">Profil introuvable.</div>';
    var t = T.filter(function (x) { return x.who === id; }), pr = PERM[S.role], rn = S.role === 'act' ? 'Acteur' : 'Visionneur', free = T.filter(function (x) { return !x.who && x.site === p.site; });
    var row = function (x) { return '<div class="tasksPopRow"><button class="tasksPopCheck" aria-label="Cocher la tâche" ' + (x.st === 'done' ? 'aria-pressed="true"' : '') + ' data-a="chk:' + x.id + '"></button><div class="tasksPopText"><b>' + E(x.l) + '</b><small>↻ ' + x.rec + (x.late && x.st !== 'done' ? ' · <span style="color:' + O + '">en retard</span>' : '') + (x.st === 'pending' ? ' · en attente de validation' : '') + (x.st === 'blocked' ? ' · <span style="color:' + R + '">bloquée</span>' : '') + (x.lock ? ' · <span style="color:var(--purple)">verrouillée</span>' : '') + '</small></div>' + (x.st === 'blocked' ? '' : '<button class="mini" data-a="mb:' + x.id + '">Bloquée ?</button>') + '</div>'; };
    var perm = Object.keys(PL).filter(function (k) { return k !== 'obj'; }).map(function (k) { return '<div class="row2 mgCtl">' + dot(pr[k] ? G : R) + '<div class="grow hint">' + PL[k] + '</div><span class="hint">' + (pr[k] ? 'Autorisé' : 'Non autorisé') + '</span></div>'; }).join('');
    return '<div class="row2 mgPad">' + av(p.n, 44) + '<div class="grow"><b class="mgBig">' + E(p.n) + '</b><div class="hint">' + E(p.role) + ' · ' + E(SITES[p.site].n) + ' · ' + rn + '</div></div></div>' +
      stats([[t.filter(function (x) { return x.st === 'done'; }).length + ' / ' + t.length, 'Faites'], [t.filter(function (x) { return x.st === 'todo'; }).length, 'À faire', t.some(function (x) { return x.late && x.st !== 'done'; }) ? O : ''], [t.filter(function (x) { return x.st === 'blocked'; }).length, 'Bloquée', t.some(function (x) { return x.st === 'blocked'; }) ? R : G]]) +
      (ABS[id] ? '<div class="entryCard" style="border-color:' + R + '"><b>Vous êtes marqué(e) absent(e)</b><div class="hint">' + E(ABS[id]) + '</div></div>' : '') +
      bt('À faire aujourd’hui', 'Cochez une tâche quand elle est terminée') + '<div class="tasksPopList">' + (t.map(row).join('') || '<div class="hint">Aucune tâche pour aujourd’hui.</div>') + '</div>' +
      (pr.create ? bt('Créer une tâche', 'Votre rôle vous permet d’ajouter vos propres tâches') + wide('+ Créer une tâche pour moi', 'mk2', false) + (free.length ? '<div class="hint mgPad">Tâches sans personne dans votre site</div>' + free.map(function (x) { return '<div class="entryCard"><div class="row2"><div class="grow"><b>' + E(x.l) + '</b></div>' + btn('Je la prends', 'take:' + x.id, false) + '</div></div>'; }).join('') : '') : bt('Créer une tâche', 'Votre rôle ne permet pas d’en créer') + '<div class="hint">Demandez à votre responsable. Vous pouvez seulement cocher les tâches qui vous sont attribuées.</div>') +
      bt('Mes droits : ' + rn, 'Réglés par la direction') + '<div class="entryCard">' + perm + '</div>' + bt('Ma formation') + (certCard(id) || '<div class="hint">Aucun certificat suivi.</div>');
  }

  // ---------- rendu ----------
  var PAGES = { reglages: reglages, me: me, group: group, arrivee: arrivee, formation: formation, escalade: escalade, notifs: notifs, saisie: function () { return saisie(cur().k); }, aper: function () { return aper(cur().k); }, home: home, pdv: function () { return pdv(cur().k); }, pers: function () { return pers(cur().k); }, valider: valider, assign: assign, obj: obj, modele: modele, droits: droits, journal: journal, voc: voc, apercu: apercu };
  var PV = { grp: 'Direction du groupe', ent: 'Direction d’entreprise', resp: 'Responsable (Marc)', act: 'Acteur (Julie)', vis: 'Visionneur (Samir)' };
  function draw() {
    var h;
    if (ACT.cur === 'all') {
      h = tousPage();
    } else if (!NET.loaded) {
      h = '<div class="mgState">' + (NET.error ? '<p class="hint">' + E(NET.error) + '</p>' + (/réservé|Allumez|éteint/.test(NET.error) ? '' : '<button class="btn btn-primary btnx" data-a="reload">Réessayer</button>') : '<p class="hint">Chargement…</p>') + '</div>';
    } else {
      var f = PAGES[cur().p] || group, body = '';
      try { body = f(); } catch (e) { body = '<div class="mgState"><p class="hint">Cet écran n’a pas pu s’afficher.</p><button class="btn btn-primary btnx" data-a="reset">Revenir à l’accueil</button></div>'; }
      h = (S.preview ? '<div class="mgBanner"><span class="grow">Aperçu : ' + PV[S.view] + '</span><button class="mgLink" data-a="endprev">Quitter l’aperçu</button></div>' : '') + (NET.note ? '<div class="mgNote hint">' + E(NET.note) + '</div>' : '') + body;
    }
    var top = root.scrollTop;
    root.innerHTML = '<div class="mgScr" id="mgScr">' + h + '</div>' + (S.toast ? '<div class="mgToast" role="status">' + E(S.toast) + '</div>' : '') +
      (S.modal ? '<div class="mgModalBg" data-a="close"><div class="mgModal cmpGlass" role="dialog" aria-modal="true"><div class="row2"><b class="grow mgMT">' + E(S.modal.t) + '</b><button class="cmpClose" data-a="mclose" aria-label="Fermer">✕</button></div><div class="mgModalBody">' + gl(S.modal.items.map(function (i) { return gr(null, E(i[0]), '', i[1]); }).join('')) + '</div></div></div>' : '');
    root.scrollTop = top;
  }
  function push(p, k) { S.stack.push({ p: p, k: k }); if (p === 'pdv') { S.tab = 'today'; S.filter = k; } window.scrollTo(0, 0); }

  // ---------- actions (délégation) ----------
  function act(a, x, y, z) {
    var grd = function (t) { if (S.role !== 'dir' && t.lock) { toast('Tâche verrouillée' + (t.lockWhy ? ' : ' + t.lockWhy : ' par la direction')); return true; } return false; };
    var nextId = function () { return T.reduce(function (m, t) { return Math.max(m, t.id); }, 0) + 1; };
    if (a === 'pick') { pickAct(x); return; }
    if (a === 'scope') { ACT.open = !ACT.open; draw(); return; }
    if (a === 'back') { if (S.stack.length > 1) S.stack.pop(); }
    else if (a === 'reload') { NET.loaded = false; load(); return; }
    else if (a === 'reset') { resetView(S.view); }
    else if (a === 'go') push(x);
    else if (a === 'view') { resetView(x); S.preview = true; }
    else if (a === 'endprev') { S.preview = false; resetView('grp'); }
    else if (a === 'ent') { push('home'); S.filter = 'all'; S.tab = 'today'; }
    else if (a === 'gt') S.gt = x;
    else if (a === 'allA') S.allA = !S.allA;
    else if (a === 'mclose') S.modal = null;
    else if (a === 'aper') push('aper', x);
    else if (a === 'person') push('pers', x);
    else if (a === 'tab') S.tab = x;
    else if (a === 'flt') S.filter = x;
    else if (a === 'thrm') S.modal = { t: 'Seuil de retard avant alerte', items: [['Dès le retard', 'thr:0'], ['Après 1 h de retard', 'thr:1'], ['Après 2 h de retard', 'thr:2']] };
    else if (a === 'thr') { THR = +x; S.modal = null; lg('Seuil de retard réglé : ' + ['dès le retard', 'après 1 h', 'après 2 h'][THR]); }
    else if (a === 'chk') { var t = tk(x); if (!t || grd(t) || need('check', 'cocher')) return; if (t.st === 'done' || t.st === 'pending') t.st = 'todo'; else if (t.valBy === 'dir' || t.valBy === 'resp') { t.st = 'pending'; t.ago = 'à l’instant'; t.late = 0; toast('Envoyée en validation (' + VL[t.valBy].toLowerCase() + ')'); } else { t.st = 'done'; t.late = 0; } }
    else if (a === 'ok') { if (need('validate', 'valider')) return; tk(x).st = 'done'; lg('Tâche « ' + tk(x).l + ' » validée'); toast('Tâche validée'); }
    else if (a === 'no') { if (need('validate', 'valider')) return; tk(x).st = 'todo'; lg('Tâche « ' + tk(x).l + ' » refusée'); toast('Tâche refusée, renvoyée à ' + person(tk(x).who).n); }
    else if (a === 'okall') { if (need('validate', 'valider')) return; T.forEach(function (t) { if (t.st === 'pending' && vt(t) && (S.role === 'dir' ? t.valBy !== 'resp' : t.valBy === 'resp')) t.st = 'done'; }); lg('Validation groupée'); toast('Toutes les tâches sont validées'); }
    else if (a === 'dlg') { T.forEach(function (t) { if (t.st === 'pending' && t.valBy !== 'resp') t.valBy = 'resp'; }); lg('Validations déléguées aux responsables'); toast('Validations déléguées aux responsables'); }
    else if (a === 'relance') toast('Rappel envoyé aux personnes en retard');
    else if (a === 'reply') { var tr1 = tk(x); tr1.st = 'todo'; tr1.msg = ''; lg('Réponse à ' + person(tr1.who).n + ' : tâche « ' + tr1.l + ' » débloquée'); toast('Réponse envoyée à ' + person(tr1.who).n + ', tâche débloquée'); }
    else if (a === 'reas') { var t2 = tk(x); if (grd(t2) || need('reassign', 'réassigner')) return; S.modal = { t: 'Réassigner « ' + t2.l + ' » à', items: P.filter(function (p) { return p.site === t2.site && p.id !== t2.who && p.role !== 'Responsable' && !ABS[p.id]; }).map(function (p) { return [p.n, 'set:' + t2.id + ':' + p.id]; }) }; }
    else if (a === 'add') { if (need('reassign', 'assigner')) return; var p3 = person(x); S.modal = { t: 'Assigner à ' + p3.n, items: T.filter(function (t) { return !t.who && t.site === p3.site; }).map(function (t) { return [t.l, 'set:' + t.id + ':' + p3.id]; }) }; }
    else if (a === 'pick') { if (need('reassign', 'assigner')) return; var t4 = tk(x); S.modal = { t: 'Assigner « ' + t4.l + ' » à', items: P.filter(function (p) { return p.site === t4.site && !ABS[p.id]; }).map(function (p) { return [p.n, 'set:' + t4.id + ':' + p.id]; }) }; }
    else if (a === 'set') { var t5 = tk(x), p5 = person(y); if (grd(t5)) { S.modal = null; draw(); return; } t5.who = y; if (t5.st === 'blocked') { t5.st = 'todo'; t5.msg = ''; } S.modal = null; lg('Tâche « ' + t5.l + ' » assignée à ' + p5.n); toast('Tâche assignée à ' + p5.n); }
    else if (a === 'abs') { if (ABS[x]) { var n6 = person(x).n; delete ABS[x]; lg(n6 + ' marqué(e) présent(e)'); } else S.modal = { t: 'Absence de ' + person(x).n, items: [['Aujourd’hui', 'abd:' + x + ':0'], ['Cette semaine', 'abd:' + x + ':1'], ['Congé planifié', 'abd:' + x + ':2']] }; }
    else if (a === 'abd') {
      var L7 = ['aujourd’hui', 'cette semaine', 'congé planifié'], p7 = person(x); ABS[x] = L7[y]; lg(p7.n + ' absent(e) : ' + L7[y]);
      var rest = T.filter(function (t) { return t.who === x && t.st !== 'done'; }), c7 = freest(p7);
      S.modal = rest.length && c7 ? { t: p7.n + ' est absent(e) : remplacement', items: [['Réassigner ses ' + rest.length + ' tâche' + (rest.length > 1 ? 's' : '') + ' à ' + c7.n + ' (proposé)', 'rpl:' + x + ':' + c7.id], ['Garder les tâches', 'close']] } : null;
    }
    else if (a === 'rpl') { var n8 = 0; T.forEach(function (t) { if (t.who === x && t.st !== 'done' && !(S.role !== 'dir' && t.lock)) { t.who = y; n8++; } }); S.modal = null; lg(n8 + ' tâche(s) de ' + person(x).n + ' réassignée(s) à ' + person(y).n); toast(n8 + ' tâche(s) réassignée(s) à ' + person(y).n); }
    else if (a === 'close') S.modal = null;
    else if (a === 'opt') { var t9 = tk(x); S.modal = { t: t9.l, items: [[t9.lock ? 'Déverrouiller la tâche' : 'Verrouiller la tâche…', (t9.lock ? 'lk:' : 'lkm:') + x], ['Visibilité : ' + (t9.vis || 'Tous') + ' (changer)', 'vz:' + x], ['Validation : ' + VL[t9.valBy || 'auto'] + ' (changer)', 'vl:' + x]] }; }
    else if (a === 'lk') { var t10 = tk(x); t10.lock = 0; t10.lockWhy = ''; t10.lockEnd = ''; S.modal = null; lg('Tâche « ' + t10.l + ' » déverrouillée'); toast('Tâche déverrouillée'); }
    else if (a === 'lkm') S.modal = { t: 'Motif du verrouillage', items: MOT.map(function (m, i) { return [m, 'lm:' + x + ':' + i]; }) };
    else if (a === 'lm') { tk(x).lockWhy = MOT[y]; S.modal = { t: 'Durée du verrouillage', items: FIN.map(function (m, i) { return [m, 'lf:' + x + ':' + i]; }) }; }
    else if (a === 'lf') { var t11 = tk(x); t11.lock = 1; t11.lockEnd = y == 0 ? '' : FIN[y]; S.modal = null; lg('Tâche « ' + t11.l + ' » verrouillée (' + t11.lockWhy + (t11.lockEnd ? ', ' + t11.lockEnd.toLowerCase() : '') + ')'); toast('Tâche verrouillée : ' + t11.lockWhy + (t11.lockEnd ? ', ' + t11.lockEnd.toLowerCase() : '')); }
    else if (a === 'vz') { var t12 = tk(x); t12.vis = NX[t12.vis || 'Tous']; S.modal = null; lg('Tâche « ' + t12.l + ' » visible pour : ' + t12.vis); toast('Visible pour : ' + (t12.vis === 'Tous' ? 'tous' : t12.vis === 'Responsables' ? 'responsables et direction' : 'direction seulement')); }
    else if (a === 'vl') { var t13 = tk(x); t13.valBy = VN[t13.valBy || 'auto']; S.modal = null; lg('Tâche « ' + t13.l + ' » : validation ' + VL[t13.valBy].toLowerCase()); toast('Validation : ' + VL[t13.valBy].toLowerCase()); }
    else if (a === 'mb') S.modal = { t: 'Pourquoi la tâche est-elle bloquée ?', items: ['Matériel en panne', 'Produit manquant', 'J’ai besoin d’aide'].map(function (m) { return [m, 'mbk:' + x + ':' + encodeURIComponent(m)]; }) };
    else if (a === 'mbk') { var t14 = tk(x); t14.st = 'blocked'; t14.msg = decodeURIComponent(y); t14.blockedH = 0; S.modal = null; lg('Tâche « ' + t14.l + ' » signalée bloquée : ' + t14.msg); toast('Signalée à votre responsable'); }
    else if (a === 'mk2') { if (need('create', 'créer une tâche')) return; S.modal = { t: 'Créer une tâche pour moi', items: ['Nettoyer le plan de travail', 'Ranger la réserve', 'Contrôler les dates de péremption'].map(function (m) { return [m, 'mk3:' + encodeURIComponent(m)]; }) }; }
    else if (a === 'mk3') { var id15 = ME[S.role], p15 = person(id15); T.push({ id: nextId(), l: decodeURIComponent(x), site: p15.site, sec: p15.role === 'Vendeuse' ? 'Vente' : 'Production', who: id15, st: 'todo', rec: 'une fois' }); S.modal = null; lg(p15.n + ' crée la tâche « ' + decodeURIComponent(x) + ' »'); toast('Tâche ajoutée à votre liste'); }
    else if (a === 'take') { if (need('create', 'prendre une tâche')) return; var t16 = tk(x); t16.who = ME[S.role]; lg(person(t16.who).n + ' prend la tâche « ' + t16.l + ' »'); toast('Tâche ajoutée à votre liste'); }
    else if (a === 'slk') { var all0 = T.filter(function (z) { return z.site === x; }).every(function (z) { return z.lock; }); S.modal = { t: (all0 ? 'Déverrouiller' : 'Verrouiller') + ' tout ' + SITES[x].n + ' ?', items: [[all0 ? 'Oui, déverrouiller' : 'Oui, verrouiller (motif : Contrôle qualité)', 'slky:' + x], ['Annuler', 'close']] }; }
    else if (a === 'slky') { S.modal = null; var t17 = T.filter(function (z) { return z.site === x; }), all = t17.every(function (z) { return z.lock; }); t17.forEach(function (z) { z.lock = all ? 0 : 1; z.lockWhy = all ? '' : 'Contrôle qualité'; z.lockEnd = all ? '' : 'Jusqu’à dimanche'; }); lg(SITES[x].n + ' : ' + (all ? 'tâches déverrouillées' : 'site verrouillé (Contrôle qualité)')); toast(all ? 'Site déverrouillé' : 'Tout le site est verrouillé'); }
    else if (a === 'ovz') { var o18 = OB.filter(function (z) { return z.id == x; })[0]; o18.vis = NX[o18.vis]; lg('Objectif « ' + o18.t + ' » visible pour : ' + o18.vis); }
    else if (a === 'olk') { var o19 = OB.filter(function (z) { return z.id == x; })[0]; o19.lock = o19.lock ? 0 : 1; lg('Objectif « ' + o19.t + ' » ' + (o19.lock ? 'verrouillé' : 'déverrouillé')); }
    else if (a === 'pm') { PERM[x][y] = PERM[x][y] ? 0 : 1; lg('Droit « ' + PL[y] + ' » ' + (PERM[x][y] ? 'accordé' : 'retiré') + ' : ' + { resp: 'Responsable', act: 'Acteur', vis: 'Visionneur' }[x]); }
    else if (a === 'mt') MOD.items[x].on = MOD.items[x].on ? 0 : 1;
    else if (a === 'ms') MOD.sites[x] = MOD.sites[x] ? 0 : 1;
    else if (a === 'ml') MOD.local[x] = MOD.local[x] ? 0 : 1;
    else if (a === 'dif') {
      var ks = ['cv', 'q'].filter(function (k) { return MOD.sites[k]; }), its = MOD.items.filter(function (i) { return i.on; });
      if (!ks.length || !its.length) { toast('Choisissez au moins un site et une tâche'); return; }
      MOD.v++; var id20 = nextId();
      ks.forEach(function (k) { its.forEach(function (i) { T.push({ id: id20++, l: i.l, site: k, sec: i.sec, who: null, st: 'todo', rec: i.rec, lock: MOD.local[k] ? 0 : 1, lockWhy: MOD.local[k] ? '' : 'Modèle central', lockEnd: '', fromMod: MOD.v }); }); });
      lg('Modèle de journée type v' + MOD.v + ' diffusé : ' + ks.length * its.length + ' tâches'); toast('Modèle v' + MOD.v + ' diffusé : ' + ks.length * its.length + ' tâches créées, sans personne');
    }
    else if (a === 'bs') { S.draft[x] = S.draft[x] || {}; push('saisie', x); }
    else if (a === 'q') { var d21 = S.draft[x] = S.draft[x] || {}, id21 = y.slice(0, -1), dl = y.slice(-1) === '+' ? 1 : -1; d21[id21] = Math.max(0, (d21[id21] || 0) + dl); }
    else if (a === 'bsend') { var d22 = S.draft[x] || {}; if (!Object.keys(d22).some(function (k) { return d22[k] > 0; })) { toast('Saisissez au moins un produit'); return; } BIL[x] = JSON.parse(JSON.stringify(d22)); S.draft[x] = {}; S.stack.pop(); lg('Bilan de fin de journée reçu : ' + SITES[x].n); toast('Bilan envoyé'); }
    else if (a === 'cell') { var p23 = person(x); S.modal = { t: p23.n + ' · ' + DAYS[y], items: Object.keys(PC).map(function (c) { return [PC[c], 'cl:' + x + ':' + y + ':' + c]; }) }; }
    else if (a === 'cl') { if (!PLAN[x]) PLAN[x] = ['R', 'R', 'R', 'R', 'R', 'R', 'R']; PLAN[x][y] = z; S.modal = null; lg('Planning de ' + person(x).n + ' (' + DAYS[y] + ') : ' + PC[z].toLowerCase()); toast('Planning mis à jour : ' + PC[z]); }
    else if (a === 'arr') { if (need('create', 'ajouter un employé')) return; S.nw = { n: '', poste: 'Boulanger', lvl: 'Acteur', site: x }; push('arrivee'); }
    else if (a === 'np') S.nw.poste = x;
    else if (a === 'nl') S.nw.lvl = x;
    else if (a === 'ns') S.nw.site = x;
    else if (a === 'mk') {
      var w = S.nw; if (!w.n.trim()) { toast('Saisissez le nom de l’employé'); return; }
      var id24 = 'n' + Date.now(); P.push({ id: id24, n: w.n.trim().split(' ')[0], role: w.poste, site: w.site, c: '#6A8CC8' }); PLAN[id24] = ['M', 'M', 'M', 'M', 'M', 'R', 'R'];
      lg('Accès créé : ' + w.n.trim() + ' (' + w.poste + ', ' + w.lvl + ', ' + SITES[w.site].n + ')'); S.stack.pop(); toast('Accès créé pour ' + w.n.trim() + '. L’invitation sera envoyée par courriel.');
    }
    else if (a === 'dep') {
      var p25 = person(x), rest25 = T.filter(function (t) { return t.who === x && t.st !== 'done'; }), c25 = freest(p25);
      S.modal = { t: 'Départ de ' + p25.n, items: (c25 ? [['Retirer l’accès et confier ses ' + rest25.length + ' tâche(s) à ' + c25.n, 'depy:' + x + ':' + c25.id]] : []).concat([['Retirer l’accès, tâches sans personne', 'depy:' + x + ':-'], ['Annuler', 'close']]) };
    }
    else if (a === 'depy') { var p26 = person(x); T.forEach(function (t) { if (t.who === x && t.st !== 'done') t.who = y === '-' ? null : y; }); P.splice(P.indexOf(p26), 1); CERT = CERT.filter(function (c) { return c.p !== x; }); delete PLAN[x]; S.modal = null; S.stack.pop(); lg('Départ de ' + p26.n + ' : accès retiré' + (y === '-' ? '' : ', tâches confiées à ' + person(y).n)); toast('Accès de ' + p26.n + ' retiré'); }
    else if (a === 'crm') toast('Rappel envoyé à ' + person(CERT[x].p).n);
    else if (a === 'crn') { var c27 = CERT[x], q = c27.exp.split('-').map(Number); c27.exp = (q[0] + 1) + '-' + String(q[1]).padStart(2, '0') + '-' + String(q[2]).padStart(2, '0'); lg('Certificat « ' + c27.n + ' » renouvelé : ' + person(c27.p).n); toast('Certificat renouvelé jusqu’au ' + c27.exp); }
    else if (a === 'escd') { ESC.delay = +x; lg('Délai d’escalade réglé à ' + x + ' h'); }
    else if (a === 'escg') { ESC.grp = ESC.grp ? 0 : 1; lg('Escalade au groupe ' + (ESC.grp ? 'activée' : 'désactivée')); }
    else if (a === 'escsim') { T.forEach(function (t) { if (t.st === 'blocked') t.blockedH = (t.blockedH || 0) + 2; if (t.late && t.st !== 'done') t.lateH = (t.lateH || 0) + 2; }); toast('Deux heures de plus se sont écoulées'); }
    else if (a === 'nt') { var k28 = x + '|' + y; NOTIF.on[k28] = NOTIF.on[k28] ? 0 : 1; lg('Notification « ' + NT[x] + ' » pour ' + NR[y] + ' : ' + (NOTIF.on[k28] ? 'oui' : 'non')); }
    else if (a === 'nh') { NOTIF.hour = x.replace('h', ' h'); lg('Heure du résumé : ' + NOTIF.hour); }
    else if (a === 'jf') S.jf.who = x;
    else if (a === 'jp') S.jf.per = x;
    else if (a === 'vocadd') toast('Cet ajout se fera depuis les réglages dans une prochaine version.');
    else if (a === 'jx') exportCsv();
    schedule(); draw();
  }
  function freest(p) { return P.filter(function (q) { return q.site === p.site && q.id !== p.id && q.role !== 'Responsable' && !ABS[q.id]; }).sort(function (u, v) { return T.filter(function (t) { return t.who === u.id; }).length - T.filter(function (t) { return t.who === v.id; }).length; })[0]; }
  function exportCsv() {
    var q = function (s) { return '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"'; };
    var L = LOG.filter(function (l) { return (S.jf.who === 'all' || l.who === S.jf.who) && (S.jf.per === 'all' || (l.d || 'Aujourd’hui') === 'Aujourd’hui'); });
    var csv = '﻿Jour;Heure;Qui;Changement\n' + L.map(function (l) { return [l.d || 'Aujourd’hui', l.t, l.who, l.w].map(q).join(';'); }).join('\n');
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
  root.addEventListener('input', function (e) { if (e.target.id === 'mgNwn') S.nw.n = e.target.value; });

  // ---------- ouverture du volet (on suit la classe .hidden de la section, comme Horaire) ----------
  function onShow() {
    if (root.classList.contains('hidden')) { save(true); return; }
    if (!NET.loaded && !NET.loading) load(); else draw();
  }
  new MutationObserver(onShow).observe(root, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', function () { if (document.hidden) save(true); });
  window.addEventListener('pagehide', function () { save(true); });
  // ---------- Pilule d'accès (16 déc. 2026) : seule porte d'entrée du module, en haut de l'onglet Communauté ----------
  // Même composant que la pilule « Comptabilité » d'Objectifs (.tasksFilterRow réduit à l'avatar + un bouton). Visible seulement si une activité a allumé Management et si Communauté est allumée dans la barre ;
  // le libellé suit l'écran : « Management » -> « Communauté ». La puce « Tous ▾ » n'existe jamais ici, seulement dans le module.
  var pillRow = document.createElement('div'), pillBtn = document.createElement('button');
  pillRow.className = 'tasksFilterRow mgmtPill hidden'; pillBtn.type = 'button'; pillBtn.className = 'caSubProjectBtn tasksFilterBtn mgmtPillBtn';
  pillRow.appendChild(pillBtn); document.body.appendChild(pillRow);
  function inModule() { return !root.classList.contains('hidden'); }
  // 17 déc. 2026 (Émilien) : dans l'onglet Communauté, « Management » est en bas de la page, même verre que « Historique » / « Archives » (la barre déplacée cachait l'ancienne place) ; la pilule du haut ne sert plus que de retour « Communauté » dans le module.
  var comPage = document.getElementById('communityPage1'), bottomBtn = null;
  if (comPage) {
    bottomBtn = document.createElement('button'); bottomBtn.type = 'button'; bottomBtn.className = 'mgmtBottomBtn hidden';
    comPage.appendChild(bottomBtn);
    bottomBtn.addEventListener('click', function () { if (typeof TMT.switchTab === 'function') TMT.switchTab('management'); });
  }
  function paintPill() {
    var comOn = !!document.querySelector('.tabBtn.active[data-tab="community"]');
    pillRow.classList.toggle('hidden', !(hasAny() && comOn && inModule()));
    var tr = typeof window.t === 'function' ? window.t : function (x) { return x; };
    pillBtn.textContent = tr('Communauté');
    if (bottomBtn) { bottomBtn.textContent = tr('Management'); bottomBtn.classList.toggle('hidden', !hasAny()); }
  }
  pillBtn.addEventListener('click', function () { if (typeof TMT.switchTab === 'function') TMT.switchTab('community'); });
  if (window.MutationObserver) {
    var po = new MutationObserver(paintPill);
    po.observe(root, { attributes: true, attributeFilter: ['class'] });
    document.querySelectorAll('.tabBtn').forEach(function (b) { po.observe(b, { attributes: true, attributeFilter: ['class'] }); });
  }
  function onActivities() {
    paintPill();
    if (inModule()) { var prev = ACT.cur; ensureCur(); if (prev !== ACT.cur) { NET.loaded = false; NET.loading = false; S.stack.length = 0; load(); } else draw(); }
  }
  document.addEventListener('tmt:activites', onActivities); document.addEventListener('tmt:modules', paintPill);
  paintPill();
  TMT.management = { hasAny: hasAny, refresh: function () { NET.loaded = false; load(); } };
  onShow();
})();
