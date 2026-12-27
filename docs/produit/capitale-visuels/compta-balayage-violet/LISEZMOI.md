# Comptabilité — balayage entre les pages et menu violet (27 déc. 2026)

Besoin de Gaspard 27 déc. : balayer à droite ou à gauche pour passer de page en page ; le menu déroulant devient violet hors Accueil. Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : balayage horizontal entre Accueil, Saisies, Journal, Résultats, Facturation, Budget (TMT.slidePager, comme Capital et Horaire ; gauche = suivante, droite = précédente, sans boucle, zone sur toute la hauteur, synchronisé avec le menu). Sans effet depuis une rangée défilante, un champ (recherche, tri), une fenêtre ouverte ou le menu ouvert. Le libellé du mois garde son balayage (R46). Bouton du menu violet hors Accueil (jetons du bouton d'action, contraste mesuré 6,2:1), inchangé sur Accueil.

Corrigé après un premier essai : le titre de la page voisine restait affiché sous le contenu après un balayage (panneau voisin non remis à zéro) ; vérifié ensuite par vrais gestes tactiles à chaque page, captures remplacées. Limites : pendant le glissement la page voisine n'affiche que son titre (la vraie page se construit à l'arrivée) ; après un balayage annulé le panneau voisin, caché, garde son texte (sans effet visuel) ; Capital testé avec un compte Projet (pas d'activité Salarié).

Captures 390 et 360 px : Accueil (menu normal), chaque autre page (menu violet), mi-glissement, menu ouvert, bas de page après balayage. Aucun débordement.

Checklist R1–R30, R44–R52, F1–F5 : composant commun réutilisé, aucune couleur nouvelle, vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
