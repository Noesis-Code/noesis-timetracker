/* Export du Rapport du jour (Team) : CSV et vue imprimable, fonctions pures testées par test/management-test.js.
 * Tout se fait côté client à partir de ce que l'écran affiche déjà : rien n'est envoyé au serveur.
 * Un élément : { l (tâche), who, site, st (statut ou motif), dur (h), due, done (hh:mm), dl (écart en h : retard positif, avance négative) }. */
(function (root) {
  'use strict';
  var HEAD = ['Section', 'Tâche', 'Personne(s)', 'Site', 'Statut / Motif', 'Durée (h)', 'Heure prévue', 'Heure faite', 'Avance / Retard (h)'];
  var SECTIONS = [['inc', 'Incident'], ['sig', 'Incident signalé'], ['done', 'Réalisée'], ['undone', 'Non réalisée'], ['none', 'Non affiliée'], ['prob', 'Problème'], ['late', 'Retard'], ['ahead', 'Avance']];
  // Protège contre l'injection de formule tableur : une cellule qui commence par = + - @ (ou tabulation / retour chariot) reçoit une apostrophe.
  function safe(v) { var s = v == null ? '' : String(v); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; }
  function cell(v) { return '"' + safe(v).replace(/"/g, '""') + '"'; }
  function num(v) { return v == null || v === '' ? '' : String(v).replace('.', ','); }
  function rowsOf(model) {
    var out = [];
    SECTIONS.forEach(function (s) { (model[s[0]] || []).forEach(function (t) { out.push([s[1], t.l, t.who, t.site, t.st, num(t.dur), t.due || '', t.done || '', num(t.dl)]); }); });
    return out;
  }
  // meta : { act (activité), date (AAAA-MM-JJ), by (rôle) } ; BOM UTF-8 pour Excel, séparateur « ; ».
  function toCsv(meta, model) {
    var lines = [['Rapport du jour', meta.act, meta.date, 'Exporté par ' + meta.by].map(cell).join(';'), HEAD.map(cell).join(';')];
    // colonnes numériques (durée, écart) : nombres produits par l'application, le signe « - » d'une avance doit rester
    rowsOf(model).forEach(function (r) { lines.push(r.map(function (v, i) { return (i === 5 || i === 8) && /^-?\d+(,\d+)?$/.test(v) ? '"' + v + '"' : cell(v); }).join(';')); });
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }
  function fileName(date, ext) { return 'rapport-du-jour-' + date + '.' + ext; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Vue imprimable (HTML échappé) : une table par section non vide.
  function toPrintHtml(meta, model) {
    var h = '<h1>Rapport du jour</h1><p>' + esc(meta.act) + ' · ' + esc(meta.date) + ' · Exporté par ' + esc(meta.by) + '</p>', any = false;
    SECTIONS.forEach(function (s) {
      var l = model[s[0]] || []; if (!l.length) return; any = true;
      h += '<h2>' + esc(s[1]) + ' (' + l.length + ')</h2><table><thead><tr>' + HEAD.slice(1).map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        l.map(function (t) { return '<tr>' + [t.l, t.who, t.site, t.st, num(t.dur), t.due, t.done, num(t.dl)].map(function (v) { return '<td>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
    });
    return h + (any ? '' : '<p>Aucun élément à afficher.</p>');
  }
  // Historique (30 jours) : une ligne par jour, mêmes règles de cellule que le rapport. meta : { act, date }.
  var HHEAD = ['Jour', 'Faites', 'Non faites', 'À faire', 'À valider', 'Bloquées', 'En retard', 'Incidents', 'Sans personne', 'En avance', 'Tâches'];
  function toHistCsv(meta, days) {
    var lines = [['Historique du rapport du jour', meta.act, meta.date].map(cell).join(';'), HHEAD.map(cell).join(';')];
    (days || []).forEach(function (x) { lines.push([x.day, x.done, Math.max(0, x.n - x.done), x.todo, x.pend, x.blk, x.late, x.inc, x.nonAff, x.adv, x.n].map(cell).join(';')); });
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }
  var api = { toHistCsv: toHistCsv, rowsOf: rowsOf, toCsv: toCsv, toPrintHtml: toPrintHtml, fileName: fileName, safe: safe, cell: cell };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else (root.TMT = root.TMT || {}).managementExport = api;
})(typeof window !== 'undefined' ? window : this);
