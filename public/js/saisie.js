// Contrôles de saisie UNIQUES (courriel, téléphone, mot de passe), partagés par le client (<script src="/js/saisie.js">) et le serveur (require).
// Une seule règle par type : toute autre validation de ces champs dans l'app doit passer par ici.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Saisie = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // Courriel : quelque chose, « @ », un domaine avec au moins un point, sans espace. Le « + », les points, tirets et sous-domaines passent.
  var EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
  function normalizeEmail(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
  function isValidEmail(v) { var e = normalizeEmail(v); return e.length <= 254 && EMAIL_RE.test(e); }

  // Téléphone : tous les formats courants (espaces, tirets, points, parenthèses, +1, « poste »). On nettoie au lieu de refuser ;
  // seul ce qui ne contient manifestement pas de numéro (moins de 7 chiffres) est refusé.
  function normalizePhone(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
  function isValidPhone(v) {
    var p = normalizePhone(v);
    return p.length <= 40 && p.replace(/\D/g, '').length >= 7;
  }

  // Format international (E.164) pour les textos : « +» suivi de 8 à 15 chiffres. Un numéro nord-américain à 10 chiffres (ou 11 avec le 1) reçoit +1 ; « 00 » vaut « + ». Autre chose : '' (refusé).
  function toE164(v) {
    var raw = normalizePhone(v).replace(/\s*(poste|ext\.?|x)\s*\d+\s*$/i, ''), plus = raw.charAt(0) === '+' || raw.slice(0, 2) === '00', d = raw.replace(/\D/g, '');
    if (raw.slice(0, 2) === '00') d = d.slice(2);
    if (!plus) { if (d.length === 10) d = '1' + d; else if (!(d.length === 11 && d.charAt(0) === '1')) return ''; if (!/^1[2-9]\d{2}[2-9]\d{6}$/.test(d)) return ''; } // sans « + » : seulement un vrai numéro nord-américain (indicatif régional 2 à 9) ; un 06… français sans +33 devenait +1 06… et ne recevait jamais de texto
    if (d.charAt(0) === '1' && !/^1[2-9]\d{2}[2-9]\d{6}$/.test(d)) return ''; // +1 : toujours un vrai numéro nord-américain (10 chiffres, indicatif régional 2 à 9)
    return d.length >= 8 && d.length <= 15 && d.charAt(0) !== '0' ? '+' + d : '';
  }

  // Mot de passe : une seule règle de forme (10 déc. 2026) : 10 caractères ou plus avec majuscule, minuscule, chiffre et symbole. Aucune autre vérification.
  var PASSWORD_MIN = 10;
  var PASSWORD_MAX = 128;
  var MSG_PASSWORD_MIN = '10 caractères ou plus, avec majuscule, minuscule, chiffre et symbole.';
  function passwordProblem(pw) {
    if (typeof pw !== 'string' || !pw) return 'Choisissez un mot de passe.';
    if (pw.length < PASSWORD_MIN || !/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/[0-9]/.test(pw) || !/[^A-Za-z0-9]/.test(pw)) return MSG_PASSWORD_MIN;
    if (pw.length > PASSWORD_MAX) return 'Le mot de passe est trop long (128 caractères au plus).';
    return '';
  }

  // Phrase des règles : tout élément portant data-rule-for="<id du champ>" et hidden apparaît dès le 1er caractère tapé dans ce champ, puis reste affiché (création et changement de mot de passe seulement).
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('input', function (e) {
      var el = e.target;
      if (!el || !el.id || !el.value) return;
      var hints = document.querySelectorAll('[data-rule-for="' + el.id + '"]');
      for (var i = 0; i < hints.length; i++) hints[i].hidden = false;
    });
  }

  return { EMAIL_RE: EMAIL_RE, normalizeEmail: normalizeEmail, isValidEmail: isValidEmail, normalizePhone: normalizePhone, isValidPhone: isValidPhone, toE164: toE164,
    PASSWORD_MIN: PASSWORD_MIN, PASSWORD_MAX: PASSWORD_MAX, MSG_PASSWORD_MIN: MSG_PASSWORD_MIN, passwordProblem: passwordProblem };
});
