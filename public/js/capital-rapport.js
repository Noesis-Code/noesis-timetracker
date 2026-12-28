/* Capital, Patrimoine, lot 4 « Rapports » (28 déc. 2026, mission d'Émilien) : ligne « Exporter pour le comptable » sous la valeur nette ; elle ouvre une petite fenêtre
 * (année en liste déroulante native, bouton « Télécharger le fichier »). Le fichier CSV est produit par GET /api/patrimoine/report?year=AAAA (compte connecté seulement),
 * téléchargé par un lien temporaire révoqué ensuite ; rien n'est conservé. Composants communs seulement (TMT.patrimoine.kit, TMT.capitalePatrimoine.select, TMT.ui.closeBtn).
 * Appelé par js/capital-dettes.js (TMT.capitalRapport.open). Fiche : docs/fonctionnalites/patrimoine.md */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var live = [];

  function open() {
    var k = TMT.patrimoine && TMT.patrimoine.kit; if (!k) return;
    var el = k.el, cur = new Date().getFullYear(), year = String(cur), busy = false;
    var years = []; for (var y = cur; y >= cur - 5; y--) years.push([String(y), String(y)]);
    var veil = el('div', 'cmpConfirmVeil t2Veil'), card = el('div', 'cmpConfirmCard cmpGlass t2Card'), head = el('div', 't2CardHead'), body = el('div', 't2CardBody');
    var title = tr('Exporter pour le comptable');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', title);
    var m = {};
    function onKey(e) { if (e.key === 'Escape' && live[live.length - 1] === m) { e.stopPropagation(); m.close(); } }
    m.close = function () { var i = live.indexOf(m); if (i >= 0) live.splice(i, 1); document.removeEventListener('keydown', onKey, true); veil.remove(); };
    head.appendChild(el('p', 'cmpBlockTitle', title)); head.appendChild(TMT.ui.closeBtn(m.close, tr('Fermer')));
    card.appendChild(head); card.appendChild(body); veil.appendChild(card);
    veil.addEventListener('click', function (e) { if (e.target === veil) m.close(); });
    document.addEventListener('keydown', onKey, true);
    body.appendChild(TMT.capitalePatrimoine.select('Année', years, function () { return year; }, function (v) { year = v; }));
    var msg = el('p', 'msg comptaMsg'), btn = k.saveBtn('Télécharger le fichier', true);
    body.appendChild(el('p', 'comptaDetailSub', tr('Le fichier est généré à votre demande et n’est pas conservé.')));
    body.appendChild(msg); body.appendChild(btn);
    btn.addEventListener('click', function () {
      if (busy) return; busy = true; btn.disabled = true; btn.classList.add('cmpBtnInactif'); msg.textContent = '';
      fetch('/api/patrimoine/report?year=' + encodeURIComponent(year), { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error('http');
        return r.blob();
      }).then(function (blob) {
        var url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = 'patrimoine-' + year + '.csv'; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      }).catch(function () { msg.textContent = tr('Le fichier n’a pas pu être produit. Réessayez.'); }).then(function () { busy = false; btn.disabled = false; btn.classList.remove('cmpBtnInactif'); });
    });
    document.body.appendChild(veil); live.push(m);
  }
  TMT.capitalRapport = { open: open };
})();
