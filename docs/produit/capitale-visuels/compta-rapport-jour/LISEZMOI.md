# Comptabilité — rapport du jour dans l'Accueil (24 déc. 2026)

Besoin de Gaspard 24 déc. : voir vite le rapport du jour ou de la veille. Choix de Gaspard : contenu = ventes et factures ; navigation = flèches ‹ ›. Feu vert général d'Émilien sur Capitale relayé par Gaspard ; Oui visuel d'Émilien à confirmer avant main.

Bloc « Ventes et factures » en haut de l'Accueil : factures émises (nombre, total), paiements reçus, à recevoir, dont en retard ; ‹ › jour par jour, jamais après aujourd'hui ; une ligne touchée ouvre la facture. Route `GET /api/compta/rapport-jour` (calcul serveur, montants en cents).

Captures 390 et 360 px : aujourd'hui, hier, jour vide, flèche › désactivée, facture ouverte. scrollWidth = clientWidth ; les 4 chiffres de l'Accueil restent sous le bloc.

Points mineurs connus : les lignes de titre (« Factures émises », « Paiements reçus ») ont peu de hiérarchie face au détail ; un nom de client long est coupé par « … » (montant lisible).

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement (.cmpNav--sm, .comptaList, .cmpGlass, .cmpSepRow), aucune couleur, aucun bouton hors flèches, vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus (code et capture produits ensemble, Oui visuel d'Émilien à confirmer avant main).
