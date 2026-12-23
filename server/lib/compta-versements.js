// Comptabilité, lot 8 « Versements à soi » (23 déc. 2026) : côté JOURNAL d'un versement qu'un Projet se fait à lui-même (salaire, dividende, remboursement d'avance, retrait).
// Même moteur d'écritures, mêmes verrous de mois et même annulation que compta.js : D (compte de l'entreprise selon la forme) / C 1010 Banque, toujours équilibrée, jamais modifiée ni supprimée.
// Le côté Capitale (revenu provisoire, répartition, Patrimoine) est dans capitale-versements.js. Aucun impôt ni retenue n'est calculé ici : le traitement comptable et fiscal
// de chaque forme est à valider par un comptable. Rien n'est journalisé en clair (Loi 25).
const c = require('./compta');
const ver = require('./capitale-versements');

// v : { date, form, amount (cents entiers), note }. Le journal et le revenu provisoire s'enregistrent ensemble (tout ou rien) ; la tâche « Paie à répartir » suit.
function create(userId, aid, v) {
  const f = ver.FORMS[v.form];
  if (!f) c.fail(400, 'Forme de versement invalide.');
  if (!Number.isInteger(v.amount) || v.amount <= 0 || v.amount > ver.MAX_CENTS) c.fail(400, 'Le montant doit être supérieur à 0 et ne pas dépasser 1 000 000 $.');
  c.assertOpen(userId, aid, v.date);
  const made = c.tx(() => {
    const label = f.label + (v.note ? ' — ' + v.note : ''); // le type « Versement à soi » est affiché à côté (liste des saisies, export)
    const entryId = c.insertEntry(userId, aid, { date: v.date, label, source: 'saisie', type: 'ver', category: v.form },
      [{ account: f.account, debit: v.amount, credit: 0 }, { account: '1010', debit: 0, credit: v.amount }]);
    const id = ver.add(userId, aid, entryId, { date: v.date, form: v.form, cents: v.amount, note: v.note });
    return { entryId, id };
  });
  ver.makeTask(userId, aid, made.id, { date: v.date, form: v.form });
  return c.view(c.loadEntry(userId, aid, made.entryId));
}

module.exports = { create, FORMS: ver.FORMS };
