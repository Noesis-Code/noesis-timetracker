// Staging seulement : triple toucher (3 en moins de 1,2 s) sur le N de l'accueil ouvre /diag-coller.html.
// Le serveur répond 404 à /api/diag/coller/ping hors staging : sur production, rien ne se passe.
(function () {
  var hits = [], busy = false;
  function onN(x, y) {
    var n = document.querySelector('#bootSplash .spN');
    if (!n) return false;
    var r = n.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && r.width > 0;
  }
  document.addEventListener('pointerdown', function (e) {
    if (busy || !onN(e.clientX, e.clientY)) { return; }
    var now = Date.now();
    hits = hits.filter(function (t) { return now - t < 1200; });
    hits.push(now);
    if (hits.length < 3) return;
    hits = []; busy = true;
    fetch('/api/diag/coller/ping', { cache: 'no-store' }).then(function (r) {
      if (r.ok) location.href = '/diag-coller.html';
      else busy = false;
    }, function () { busy = false; });
  }, true);
})();
