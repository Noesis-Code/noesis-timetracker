# Comptabilité — T17 Plusieurs devises (28 déc. 2026)

Tâche T17 de `docs/compta/feuille-de-route.md` (demande explicite d'Émilien). Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : factures, soumissions, achats et charges en USD, EUR ou GBP (liste fermée), taux du jour saisi à la main (6 décimales, entier en millionièmes, aucun taux automatique ni connexion externe). Le journal reste toujours en CAD ; devise, taux et montant étranger sont conservés sur le document (colonnes ajoutées par migration idempotente). Conversion au cent, demi vers le haut, en entiers. Un document en devise ne porte ni TPS ni TVQ (détaxé ou exonéré seulement, sinon 400). Paiement dans la devise du document avec le taux du jour obligatoire : le client ou fournisseur est soldé au taux du document, la banque au taux du paiement, l'écart est écrit dans la même écriture à 4900 Gain de change ou 6950 Perte de change ; le dernier paiement solde exactement le reste en CAD. Notes de crédit et factures récurrentes sur une facture en devise : refusées avec un message clair (409 `facture_devise`). Écritures manuelles, soldes de départ et ventes du jour : CAD seulement. Plan comptable : 29 comptes, 26 protégés (4900 et 6950 ajoutés). Export Loi 25 mis à jour. Sans devise étrangère, les sorties sont identiques à staging.

Ancien test modifié légitimement : `test/fonctionnel-compta-plan.js` (27→29 comptes, protégés 24→26). Traitement du change à valider par un comptable.

Vérifié par le testeur : 111 vérifications du test devises, 28 tests compta à 0 échec, journal équilibré (débits = crédits, SQL indépendant), non-régression sans devise octet pour octet, captures 390 et 360 px sans débordement. Constante `RATE_SCALE` ajoutée pour ne pas déclencher le test des prix IA. Écarts connus : ✕ de 32 px (composant commun) ; la liste des factures montre le montant en CAD (le montant étranger est dans le détail) ; « Répéter cette facture » reste visible sur une facture en devise et refuse à l'enregistrement ; textes sans traduction anglaise.

Checklist R1–R30 : composants existants seulement, aucune couleur ni CSS nouveau, vouvoiement R57. R30 : plan = captures ci-dessus.
