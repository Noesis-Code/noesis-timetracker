// Lecture automatique des reçus (Comptabilité, Saisir une dépense > Achat / Charge) : règles PURES du préremplissage (testées dans test/fonctionnel-compta-recus.js).
// L'IA propose, ne décide jamais : un champ déjà rempli ou modifié par la personne n'est JAMAIS écrasé ; un champ absent de la proposition reste vide ; rien n'est enregistré ici.
(function (root) {
  function centsText(n) { return (n / 100).toFixed(2).replace('.', ','); }
  // F : état du formulaire ; fields : { vendor, date, amountCents, tps, tvq, tpsNo, tvqNo } (champs absents = vides) ; touched : clés déjà touchées à la main. Retourne les clés préremplies.
  function fill(F, fields, touched) {
    var done = [], t = touched || {}, f = fields || {};
    if (f.vendor && !String(F.supplier || '').trim() && !t.supplier) { F.supplier = f.vendor; done.push('supplier'); }
    if (f.date && !t.date) { F.date = f.date; done.push('date'); }
    if (f.amountCents > 0 && !String(F.amount || '').trim() && !t.amount) { F.amount = centsText(f.amountCents); done.push('amount'); }
    if (f.tpsNo && !String(F.tpsNo || '').trim() && !t.tpsNo) { F.tpsNo = f.tpsNo; done.push('tpsNo'); }
    if (f.tvqNo && !String(F.tvqNo || '').trim() && !t.tvqNo) { F.tvqNo = f.tvqNo; done.push('tvqNo'); }
    if (f.tps > 0 && f.tvq === 0 && !F.currency && F.taxMode === 'tpstvq' && !t.taxMode) { F.taxMode = 'tps'; done.push('taxMode'); } // reçu avec TPS seulement
    return done;
  }
  var api = { fill: fill, centsText: centsText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else { root.TMT = root.TMT || {}; root.TMT.comptaRecus = api; }
})(typeof window !== 'undefined' ? window : this);
