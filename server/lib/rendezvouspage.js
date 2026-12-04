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
:root{--bg:#0b0a0a;--text:#f3eee8;--sand:#a59e96;--purple:#9c8cc8;--on:#15111c;--line:rgba(243,238,232,.12);--glass:rgba(255,255,255,.05);--seg:rgba(156,140,200,.16);--danger:#e0626b;--off:#544b69}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:480px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:22px;margin:0 0 8px}
h2{font-size:13px;font-weight:600;margin:24px 0 8px}
p{margin:0 0 12px}
.hint{color:var(--sand);font-size:14px}
.msg{min-height:20px;font-size:14px;color:var(--danger)}
.seg{display:flex;margin:0 0 16px}
.seg button{flex:1;min-height:44px;background:none;border:0;color:var(--sand);font:inherit;font-size:14px;cursor:pointer;border-radius:8px}
.seg button[aria-pressed=true]{background:var(--seg);color:var(--text);font-weight:600}
.days{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
.days button,.times button{min-height:44px;padding:8px 12px;background:var(--glass);border:1px solid var(--line);border-radius:12px;color:var(--text);font:inherit;font-size:14px;cursor:pointer}
.times{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.days button[aria-pressed=true],.times button[aria-pressed=true]{border-color:var(--purple);color:var(--purple)}
label{display:block;font-size:13px;font-weight:600;margin:12px 0 8px}
input[type=text],input[type=email],textarea{width:100%;min-height:44px;padding:8px 12px;background:var(--glass);border:1px solid var(--line);border-radius:12px;color:var(--text);font:inherit}
textarea{min-height:96px;resize:vertical}
input:focus,textarea:focus,button:focus-visible{outline:2px solid var(--purple);outline-offset:2px}
.consent{display:flex;gap:12px;align-items:flex-start;margin:16px 0;font-size:14px;color:var(--text)}
.consent input{flex:0 0 auto;width:24px;height:24px;margin:2px 0 0;accent-color:var(--purple)}
.go{width:100%;min-height:52px;margin-top:8px;background:var(--purple);border:0;border-radius:14px;color:var(--on);font:inherit;font-weight:600;cursor:pointer}
.go:disabled{background:var(--off);cursor:default}
a{color:#c4b9e6}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.hidden{display:none}
</style>
</head>
<body>
<main>
<h1 id="title">Rendez-vous</h1>
<p class="hint" id="sub"></p>
<div id="state" class="hint">Chargement…</div>
<div id="pick" class="hidden">
  <div id="durWrap" class="hidden"><h2>Durée</h2><div class="seg" id="dur" role="group" aria-label="Durée"></div></div>
  <h2>Jour</h2>
  <div class="days" id="days"></div>
  <div id="timesWrap" class="hidden"><h2>Heure</h2><div class="times" id="times"></div></div>
  <form id="form" class="hidden" autocomplete="on" novalidate>
    <h2>Tes coordonnées</h2>
    <label for="prenom">Prénom</label><input id="prenom" type="text" maxlength="60" autocomplete="given-name" required>
    <label for="nom">Nom</label><input id="nom" type="text" maxlength="60" autocomplete="family-name" required>
    <label for="courriel">Courriel</label><input id="courriel" type="email" maxlength="254" autocomplete="email" required>
    <label for="note">Pourquoi ce rendez-vous ?</label><textarea id="note" maxlength="500"></textarea>
    <div class="hp" aria-hidden="true"><label for="site">Ne pas remplir</label><input id="site" type="text" tabindex="-1" autocomplete="off"></div>
    <label class="consent"><input id="consent" type="checkbox"><span id="consentTxt"></span></label>
    <div class="msg" id="msg" role="alert"></div>
    <button type="submit" class="go" id="go" disabled>Confirmer le rendez-vous</button>
  </form>
</div>
<div id="done" class="hidden"></div>
</main>
<script>
(function () {
  var token = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '');
  var api = '/api/rdv/' + encodeURIComponent(token);
  var $ = function (id) { return document.getElementById(id); };
  var data = null, sel = { date: null, time: null, duree: null };
  var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function dateTxt(iso) { var p = iso.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2])); return JOURS[d.getUTCDay()] + ' ' + p[2] + ' ' + MOIS[p[1] - 1]; }
  function timeTxt(t) { var p = t.split(':'); return Number(p[0]) + ' h ' + p[1]; }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function say(txt) { $('state').textContent = txt || ''; show('state', !!txt); }
  function get(url) { return fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); }); }

  function paintDur() {
    var box = $('dur'); box.textContent = '';
    show('durWrap', data.durations.length > 1);
    data.durations.forEach(function (d) {
      var b = el('button', null, d + ' min'); b.type = 'button'; b.setAttribute('aria-pressed', d === data.duration ? 'true' : 'false');
      b.addEventListener('click', function () { if (d !== data.duration) load(d); });
      box.appendChild(b);
    });
  }
  function paintDays() {
    var box = $('days'); box.textContent = '';
    data.days.forEach(function (day) {
      var b = el('button', null, dateTxt(day.date)); b.type = 'button'; b.setAttribute('aria-pressed', day.date === sel.date ? 'true' : 'false');
      b.addEventListener('click', function () { sel.date = day.date; sel.time = null; paintDays(); paintTimes(); });
      box.appendChild(b);
    });
  }
  function paintTimes() {
    var box = $('times'); box.textContent = '';
    var day = data.days.filter(function (d) { return d.date === sel.date; })[0];
    show('timesWrap', !!day);
    show('form', !!(day && sel.time));
    if (!day) return;
    day.times.forEach(function (t) {
      var b = el('button', null, timeTxt(t)); b.type = 'button'; b.setAttribute('aria-pressed', t === sel.time ? 'true' : 'false');
      b.addEventListener('click', function () { sel.time = t; paintTimes(); show('form', true); });
      box.appendChild(b);
    });
  }
  function load(duree) {
    get(api + (duree ? '?duree=' + encodeURIComponent(duree) : '')).then(function (r) {
      if (r.status === 429) { say('Trop de demandes. Réessaie dans quelques minutes.'); return; }
      if (r.status !== 200) { show('pick', false); say('Ce lien n’est plus actif.'); return; }
      data = r.body; sel.duree = data.duration;
      var keep = sel.date && data.days.some(function (d) { return d.date === sel.date; }) ? sel.date : null;
      sel.date = keep; if (!keep || !data.days.filter(function (d) { return d.date === keep && d.times.indexOf(sel.time) >= 0; }).length) sel.time = null;
      $('title').textContent = 'Rendez-vous avec ' + data.name;
      $('sub').textContent = 'Heure de ' + (data.tz === 'America/Toronto' ? 'Montréal' : data.tz.replace(/_/g, ' ')) + '.';
      $('consentTxt').textContent = '';
      var s1 = el('span', null, 'J’accepte que Noèsis transmette mon prénom, mon nom, mon courriel et ma note à ' + data.name + ' pour organiser ce rendez-vous. Ces renseignements sont conservés chez Noèsis et hébergés chez Railway (Amsterdam, Pays-Bas). Le rendez-vous apparaîtra dans l’agenda de ' + data.name + ' et pourra être lu par les outils qu’il y connecte (calendrier externe, IA). Je peux demander leur retrait à tout moment en écrivant à admin@compagnienoesis.com. ');
      var a = el('a', null, 'Politique de confidentialité'); a.href = '/confidentialite'; a.target = '_blank'; a.rel = 'noopener noreferrer';
      $('consentTxt').appendChild(s1); $('consentTxt').appendChild(a);
      if (!data.days.length) { show('pick', false); say('Aucune disponibilité pour le moment. Reviens plus tard.'); return; }
      say(''); show('pick', true); paintDur(); paintDays(); paintTimes();
    }).catch(function () { say('Impossible de charger les disponibilités. Réessaie dans un instant.'); });
  }
  function sync() { $('go').disabled = !$('consent').checked || !$('prenom').value.trim() || !$('nom').value.trim() || !$('courriel').value.trim(); }
  ['prenom', 'nom', 'courriel', 'consent'].forEach(function (id) { $(id).addEventListener('input', sync); $(id).addEventListener('change', sync); });
  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('go').disabled) return;
    $('go').disabled = true; $('msg').textContent = '';
    fetch(api + '/reserver', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({
      date: sel.date, time: sel.time, duree: sel.duree, prenom: $('prenom').value, nom: $('nom').value, courriel: $('courriel').value, note: $('note').value, consentement: $('consent').checked, site: $('site').value
    }) }).then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); }).then(function (r) {
      if (r.status === 201) {
        show('pick', false); say('');
        var box = $('done'); box.textContent = '';
        box.appendChild(el('h1', null, 'Rendez-vous confirmé'));
        box.appendChild(el('p', null, dateTxt(r.body.date) + ' à ' + timeTxt(r.body.time) + ' (' + r.body.duration + ' min) avec ' + r.body.name + '.'));
        box.appendChild(el('p', 'hint', 'Aucun courriel n’est envoyé : garde cette page. Pour modifier ou annuler, écris directement à ' + r.body.name + '.'));
        show('done', true);
        return;
      }
      if (r.status === 409) { sel.time = null; $('msg').textContent = 'Ce créneau vient d’être pris. Choisis-en un autre.'; load(sel.duree); return; }
      $('msg').textContent = r.status === 429 ? 'Trop de demandes. Réessaie dans quelques minutes.' : (r.body && r.body.error) || 'Impossible d’envoyer pour le moment.';
      sync();
    }).catch(function () { $('msg').textContent = 'Impossible d’envoyer pour le moment.'; sync(); });
  });
  load(null);
})();
</script>
</body>
</html>
`;
module.exports = { PAGE };
