# Comptabilité — T16 Immobilisations et amortissement (28 déc. 2026)

Tâche T16 de `docs/compta/feuille-de-route.md` (demande explicite d'Émilien). Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : registre des biens (`compta_assets`, `compta_depreciation`), amortissement linéaire mensuel en cents entiers (dotation = plancher((coût − résiduel) / durée), dernier mois = solde restant ; premier mois = mois complet d'acquisition). Passation d'un mois par appel (`POST /api/compta/immobilisations/amortissement`) : une écriture `amo` par bien, débit 6900 Dotation, crédit 1590 Amortissement cumulé, au dernier jour du mois ; tout ou rien, rejouable sans doublon, mois futur refusé ; l'annulation libère le mois ; coût et durée non modifiables après une dotation (409 `amortissement_commence`) ; sortir un bien n'écrit aucune cession (le coût reste en 1500). Plan comptable : 1500, 1590, 6900 ajoutés (27 comptes, 24 protégés), 1500 proposé en catégorie d'achat. Le Bilan affiche « Immobilisations nettes » (coût, amortissement cumulé, valeur nette) seulement s'il y a un solde ; export et clôture d'exercice (T13) en tiennent compte ; export Loi 25 et classement `privacy-tables-test.js` mis à jour.

Garde-fou : `GET /api/compta/immobilisations` renvoie `ledgerCost`, `registerCost` et `gap`. Un bien dont le coût n'est pas au journal fausserait la valeur nette du bilan : un avertissement est affiché dans la fenêtre « Immobilisations » et répété dans la confirmation de passation ; le serveur ne bloque jamais.

Anciens tests modifiés légitimement : `test/fonctionnel-compta-plan.js` (24→27 comptes, protégés 21→24, catégories achat + 1500) et `test/fonctionnel-compta-ouverture.js` (compte personnalisé 1500 → 1600). Aucun barème fiscal : traitement à valider par un comptable.

Vérifié par le testeur : 107 vérifications du test immo, 25 tests compta à 0 échec, 133 sorties d'une activité sans immobilisation identiques à staging (hors trois comptes au plan), équilibre du bilan à 0 à chaque étape, 5 passations simultanées = 1 dotation par bien. Captures 390 et 360 px : aucun débordement. Écart connu : ✕ de 32 px (composant commun).

Checklist R1–R30 : composants existants seulement, aucune couleur nouvelle (deux petites règles CSS d'espacement et d'alignement), vouvoiement R57. R30 : plan = captures ci-dessus.
