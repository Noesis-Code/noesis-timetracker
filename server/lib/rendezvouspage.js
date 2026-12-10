// Page PUBLIQUE de réservation (lien /rdv/<jeton>, accessible sans compte). Une seule page HTML fixe : aucune donnée n'y est insérée côté serveur,
// tout arrive par l'API publique (server/routes/rendezvous.js) et s'affiche en textContent (jamais innerHTML) : aucun risque d'injection.
// Palette « Violet cendré » (R11), sombre uniquement, mêmes jetons que les pages légales (server/lib/legalpages.js). Textes en français, courts.
// TEXTE DE CONSENTEMENT : brouillon, à faire valider par un juriste avant la mise en production.
const PAGE = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>Rendez-vous - Noèsis</title>
<style>
:root{--bg:#0b0a0a;--text:#f3eee8;--sand:#a59e96;--purple:#9c8cc8;--on:#15111c;--line:rgba(243,238,232,.12);--glass:rgba(243,238,232,.05);--danger:#e0626b;--off:#544b69}
*{box-sizing:border-box}
html{background:var(--bg);color-scheme:dark}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background-image:radial-gradient(ellipse 80% 22% at 50% 100%,rgba(156,140,200,.28),transparent 70%);background-attachment:fixed;min-height:100vh}
main{max-width:480px;margin:0 auto;padding:32px 16px 104px;position:relative}
.org{text-align:center;font-size:13px;color:var(--sand)}
h1{text-align:center;font-size:18px;font-weight:600;margin:4px 0 12px}
p{margin:0 0 12px}
.hint{color:var(--sand);font-size:12px;line-height:1.5}
.msg{min-height:20px;font-size:14px;color:var(--danger)}
.back{position:absolute;left:4px;top:24px;width:44px;height:44px;background:none;border:0;color:var(--sand);font-size:18px;cursor:pointer}
.nav{display:flex;align-items:center;justify-content:space-between;gap:8px}
.nav button{flex:none;width:44px;height:44px;background:none;border:0;color:var(--sand);font-size:18px;cursor:pointer}
.nav button:disabled{opacity:.3;cursor:default}
.nav div{flex:1;min-width:0;text-align:center;font-size:14px;font-weight:600}
.cal{padding:8px;border:1px solid var(--line);border-radius:14px}
.grid7{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}
.grid7 .wd{text-align:center;font-size:13px;color:var(--sand);margin-bottom:4px}
.cal .cell{display:flex;justify-content:center;margin-top:4px}
.cal button{position:relative;width:40px;height:36px;border-radius:18px;background:none;border:0;color:var(--text);font:inherit;font-size:14px;cursor:pointer}
.cal button:disabled{color:var(--sand);opacity:.45;cursor:default}
.cal button[aria-pressed=true]{background:var(--purple);color:var(--on);font-weight:600}
.cal button i{position:absolute;left:50%;bottom:3px;margin-left:-2px;width:4px;height:4px;border-radius:50%;background:var(--purple)}
.cal button[aria-pressed=true] i{background:var(--on)}
.when{font-size:12px;color:var(--sand);margin:16px 0 8px}
.times{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.times button{height:44px;border-radius:10px;font-size:13px;background:var(--glass);color:var(--sand);border:1px solid var(--line);font-family:inherit;cursor:pointer}
.times button[aria-pressed=true]{border-color:var(--purple);color:var(--purple)}
.row2{display:flex;gap:8px}
.row2>*{flex:1;min-width:0}
input[type=text],input[type=email],textarea{display:block;width:100%;min-height:48px;padding:0 16px;margin-bottom:8px;background:var(--glass);border:1px solid var(--line);border-radius:10px;color:var(--text);font:inherit;font-size:15px}
textarea{min-height:104px;padding:12px 16px;line-height:1.45;resize:vertical}
label.cap{display:block;font-size:12px;color:var(--sand);margin:8px 0}
input:focus,textarea:focus,button:focus-visible{outline:2px solid var(--purple);outline-offset:2px}
.consent{display:flex;gap:12px;align-items:flex-start;margin:16px 0;font-size:13px;color:var(--text)}
.consent input{flex:0 0 auto;width:24px;height:24px;margin:2px 0 0;accent-color:var(--purple)}
.go{position:fixed;left:16px;right:16px;bottom:16px;max-width:448px;margin:0 auto;height:52px;border:0;border-radius:999px;background:var(--purple);color:var(--on);font:inherit;font-size:16px;font-weight:600;cursor:pointer}
.go:disabled{background:var(--off);color:var(--sand);cursor:default}
.card{padding:16px;border-radius:14px;background:var(--glass);border:1px solid var(--line)}
a{color:#c4b9e6}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.hidden{display:none}
</style>
</head>
<body>
<main>
<div class="org" id="org"></div>
<h1 id="title">Prendre rendez-vous</h1>
<button type="button" class="back hidden" id="back" aria-label="Précédent">‹</button>
<div id="state" class="hint" style="text-align:center">Chargement…</div>
<div id="step1" class="hidden">
  <div class="nav"><button type="button" id="prev" aria-label="Précédent">‹</button><div id="month"></div><button type="button" id="next" aria-label="Suivant">›</button></div>
  <div class="cal"><div class="grid7" id="wds"></div><div class="grid7" id="cells"></div></div>
  <div id="timesWrap" class="hidden"><div class="when" id="when"></div><div class="times" id="times"></div></div>
  <p class="hint hidden" id="pause" style="margin-top:12px">Un temps de pause est gardé entre les rendez-vous : certaines heures n’apparaissent pas.</p>
  <button type="button" class="go" id="cont" disabled>Continuer</button>
</div>
<form id="step2" class="hidden" autocomplete="on" novalidate>
  <div class="row2"><input id="prenom" type="text" maxlength="60" autocomplete="given-name" placeholder="Prénom" aria-label="Prénom" required><input id="nom" type="text" maxlength="60" autocomplete="family-name" placeholder="Nom" aria-label="Nom" required></div>
  <input id="courriel" type="email" maxlength="254" autocomplete="email" placeholder="Courriel" aria-label="Courriel" required>
  <label class="cap" for="note">Pourquoi voulez-vous ce rendez-vous ?</label><textarea id="note" maxlength="500"></textarea>
  <div class="hp" aria-hidden="true"><label for="site">Ne pas remplir</label><input id="site" type="text" tabindex="-1" autocomplete="off"></div>
  <label class="consent"><input id="consent" type="checkbox"><span id="consentTxt"></span></label>
  <p class="hint">Un courriel de confirmation est envoyé à cette adresse. Aucun compte n’est créé.</p>
  <div class="msg" id="msg" role="alert"></div>
  <button type="submit" class="go" id="go" disabled>Réserver</button>
</form>
<div id="done" class="hidden"></div>
</main>
<script>
(function () {
  var token = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '');
  var api = '/api/rdv/' + encodeURIComponent(token);
  var $ = function (id) { return document.getElementById(id); };
  var data = null, sel = { date: null, time: null }, view = null; // view : { y, m } du mois affiché
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var LETTRES = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function dateTxt(iso) { var p = iso.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2])); return cap(JOURS[d.getUTCDay()]) + ' ' + p[2] + ' ' + MOIS[p[1] - 1]; }
  function timeTxt(t) { var p = t.split(':'); return Number(p[0]) + ':' + p[1]; }
  function endTxt(t, min) { var p = t.split(':').map(Number), m = p[0] * 60 + p[1] + min; return Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2); }
  function iso(y, m, d) { return y + '-' + ('0' + (m + 1)).slice(-2) + '-' + ('0' + d).slice(-2); }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function say(txt) { $('state').textContent = txt || ''; show('state', !!txt); }
  function get(url) { return fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); }); }
  function step(n) {
    show('step1', n === 1); show('step2', n === 2); show('done', n === 3); show('back', n === 2);
    $('title').textContent = n === 1 ? 'Prendre rendez-vous' : n === 2 ? dateTxt(sel.date) + ', ' + timeTxt(sel.time) : 'Rendez-vous confirmé';
    window.scrollTo(0, 0);
  }
  function monthOf(d) { var p = d.split('-').map(Number); return { y: p[0], m: p[1] - 1 }; }
  function idx(v) { return v.y * 12 + v.m; }

  function paintCal() {
    var avail = {}; data.days.forEach(function (d) { avail[d.date] = d; });
    var first = monthOf(data.days[0].date), last = monthOf(data.days[data.days.length - 1].date);
    $('month').textContent = cap(MOIS[view.m]) + (view.y !== new Date().getFullYear() ? ' ' + view.y : '');
    $('prev').disabled = idx(view) <= idx(first); $('next').disabled = idx(view) >= idx(last);
    var cells = $('cells'); cells.textContent = '';
    var lead = (new Date(Date.UTC(view.y, view.m, 1)).getUTCDay() + 6) % 7, n = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
    for (var i = 0; i < lead; i++) cells.appendChild(el('div', 'cell'));
    for (var d = 1; d <= n; d++) {
      var key = iso(view.y, view.m, d), c = el('div', 'cell'), b = el('button', null, String(d)); b.type = 'button';
      b.setAttribute('aria-label', dateTxt(key));
      if (avail[key]) { b.appendChild(el('i')); b.setAttribute('aria-pressed', key === sel.date ? 'true' : 'false'); b.addEventListener('click', pick.bind(null, key)); } else b.disabled = true;
      c.appendChild(b); cells.appendChild(c);
    }
  }
  function pick(key) { sel.date = key; sel.time = null; paintCal(); paintTimes(); }
  function paintTimes() {
    var box = $('times'); box.textContent = '';
    var day = data.days.filter(function (d) { return d.date === sel.date; })[0];
    show('timesWrap', !!day); show('pause', !!day && data.buffer > 0);
    $('cont').disabled = !(day && sel.time);
    if (!day) return;
    $('when').textContent = dateTxt(day.date) + ' · ' + data.duration + ' min';
    day.times.forEach(function (t) {
      var b = el('button', null, timeTxt(t)); b.type = 'button'; b.setAttribute('aria-pressed', t === sel.time ? 'true' : 'false');
      b.addEventListener('click', function () { sel.time = t; paintTimes(); });
      box.appendChild(b);
    });
  }
  var first = true;
  function load() {
    get(api + (first ? '?v=1' : '')).then(function (r) {
      if (r.status === 429) { say('Trop de demandes. Réessayez dans quelques minutes.'); return; }
      if (r.status !== 200) { show('step1', false); say('Ce lien n’est plus actif.'); return; }
      first = false; data = r.body;
      var keep = sel.date && data.days.some(function (d) { return d.date === sel.date; }) ? sel.date : null;
      sel.date = keep; if (!keep || !data.days.filter(function (d) { return d.date === keep && d.times.indexOf(sel.time) >= 0; }).length) sel.time = null;
      $('org').textContent = data.name;
      $('consentTxt').textContent = '';
      var s1 = el('span', null, 'J’accepte que Noèsis transmette mon prénom, mon nom, mon courriel et ma note à ' + data.name + ' pour organiser ce rendez-vous. Ces renseignements sont conservés chez Noèsis et hébergés chez Railway (Amsterdam, Pays-Bas). Le rendez-vous apparaîtra dans l’agenda de ' + data.name + ' et pourra être lu par les outils qu’il y connecte (calendrier externe, IA). Je peux demander leur retrait à tout moment en écrivant à admin@compagnienoesis.com. ');
      var a = el('a', null, 'Politique de confidentialité'); a.href = '/confidentialite'; a.target = '_blank'; a.rel = 'noopener noreferrer';
      $('consentTxt').appendChild(s1); $('consentTxt').appendChild(a);
      if (!data.days.length) { show('step1', false); say('Aucune disponibilité pour le moment. Revenez plus tard.'); return; }
      say(''); if (!view) { view = monthOf(sel.date || data.days[0].date); }
      step(1); paintCal(); paintTimes();
    }).catch(function () { say('Impossible de charger les disponibilités. Réessayez dans un instant.'); });
  }
  LETTRES.forEach(function (l) { $('wds').appendChild(el('div', 'wd', l)); });
  $('prev').addEventListener('click', function () { view = view.m ? { y: view.y, m: view.m - 1 } : { y: view.y - 1, m: 11 }; paintCal(); });
  $('next').addEventListener('click', function () { view = view.m < 11 ? { y: view.y, m: view.m + 1 } : { y: view.y + 1, m: 0 }; paintCal(); });
  $('cont').addEventListener('click', function () { if (sel.time) { step(2); sync(); } });
  $('back').addEventListener('click', function () { step(1); });
  function sync() { $('go').disabled = !$('consent').checked || !$('prenom').value.trim() || !$('nom').value.trim() || !$('courriel').value.trim(); }
  ['prenom', 'nom', 'courriel', 'consent'].forEach(function (id) { $(id).addEventListener('input', sync); $(id).addEventListener('change', sync); });
  $('step2').addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('go').disabled) return;
    $('go').disabled = true; $('msg').textContent = '';
    var mail = $('courriel').value.trim(), who = $('prenom').value.trim() + ' ' + $('nom').value.trim();
    fetch(api + '/reserver', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({
      date: sel.date, time: sel.time, prenom: $('prenom').value, nom: $('nom').value, courriel: $('courriel').value, note: $('note').value, consentement: $('consent').checked, site: $('site').value
    }) }).then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); }).then(function (r) {
      if (r.status === 201) {
        step(3);
        var box = $('done'); box.textContent = '';
        var card = el('div', 'card');
        card.appendChild(el('div', null, dateTxt(r.body.date) + ' · ' + timeTxt(r.body.time) + ' à ' + endTxt(r.body.time, r.body.duration)));
        var who2 = el('div', 'hint', who + ' avec ' + r.body.name + (r.body.platform ? ' · ' + r.body.platform : '')); who2.style.marginTop = '8px'; who2.style.fontSize = '13px'; card.appendChild(who2);
        box.appendChild(card);
        var acc = el('a', null, 'Créer mon compte (facultatif)'); acc.href = '/'; acc.target = '_blank'; acc.rel = 'noopener noreferrer'; acc.style.cssText = 'display:block;margin-top:16px;text-align:center;font-size:14px';
        box.appendChild(acc);
        var note = el('p', 'hint', 'Un courriel de confirmation vient d’être envoyé à ' + mail + '. Sans compte, vous n’avez rien à faire : aucun compte n’est créé sans votre accord.'); note.style.marginTop = '16px'; note.style.fontSize = '13px'; box.appendChild(note);
        return;
      }
      if (r.status === 409) { sel.time = null; step(1); say('Ce créneau vient d’être pris. Choisissez-en un autre.'); load(); return; }
      $('msg').textContent = r.status === 429 ? 'Trop de demandes. Réessayez dans quelques minutes.' : (r.body && r.body.error) || 'Impossible d’envoyer pour le moment.';
      sync();
    }).catch(function () { $('msg').textContent = 'Impossible d’envoyer pour le moment.'; sync(); });
  });
  load();
})();
</script>
</body>
</html>
`;
module.exports = { PAGE };
