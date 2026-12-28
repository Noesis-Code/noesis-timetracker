# Comptabilité — T18 Stocks (28 déc. 2026)

Tâche T18 de `docs/compta/feuille-de-route.md` (demande explicite d'Émilien). Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : registre d'articles par activité (quantités en milli-unités, montants en cents entiers). Entrée : liée facultativement à un achat catégorie 1200, sans écriture supplémentaire (pas de double comptabilité). Sortie et perte : écritures `sto` D 5000 ou D 5100 / C 1200 au coût moyen pondéré (demi vers le haut en BigInt) ; la sortie qui vide le stock prend exactement le solde restant ; stock insuffisant refusé. Annulation d'une sortie ou perte par écriture inverse (quantité et valeur rétablies) ; mois verrouillé refusé ; accès comptable en lecture seule ; export Loi 25 et classement des tables à jour. Garde-fou : `GET /api/compta/stocks` renvoie `stockValue`, `ledgerValue` (solde du compte 1200) et `gap` ; avertissement dans la fenêtre « Stocks » quand ils diffèrent, jamais de blocage. Interface : bouton « Stocks » dans le pied du Journal, fenêtre articles / mouvement Entrée-Sortie-Perte / derniers mouvements avec Annuler confirmé. Plan comptable inchangé (29 comptes). Sans article, les sorties sont identiques à staging.

Limites : coût moyen sur l'état courant (non rétroactif), pas de lots ni de péremption ; l'écran ne lie pas une entrée à un achat (le serveur le permet). Traitement comptable à valider par un comptable.

Vérifié par le testeur : 80 vérifications du test stocks, tous les tests compta à 0 échec, suite verrouillée identique à staging, scénarios indépendants (coût moyen, arrondis, annulation, plafond d'achat lié, isolation, mois verrouillé), captures 390 et 360 px sans débordement (deux défauts d'affichage corrigés puis recapturés). Écart connu : ✕ de 32 px (composant commun).

Checklist R1–R30 : composants existants seulement, aucune couleur nouvelle (trois petites règles CSS d'espacement), vouvoiement R57. R30 : plan = captures ci-dessus.
