# Comptabilité — fenêtres (pop-up) : défilement propre (24 déc. 2026)

Besoin de Gaspard 24 déc. : fenêtres plus professionnelles, défilement vertical propre, aucun glissement de droite à gauche. Feu vert général d'Émilien sur Capitale relayé par Gaspard ; Oui visuel d'Émilien à confirmer avant main.

CSS seulement (`public/css/compta.css`, classes `.comptaVeil`, `.comptaCard`, `.comptaCardBody`) : fond figé derrière la fenêtre, pas de défilement latéral, barre de défilement masquée, largeur bornée. Seule la rangée des types de saisie reste défilante.

Captures « après » à 390 et 360 px : Saisies, Nouvelle saisie, détail, Nouvelle facture, facture brouillon et émise, Relance, Mes mentions, Client. Captures « avant » : seulement 390 px (complètes) et, à 360 px, Saisies et Nouvelle saisie (le test « avant » s'est arrêté). L'ancien CSS ne débordait déjà pas avec les données de test : le correctif verrouille le comportement (fond figé, aucun glissement latéral) plutôt que de réparer un débordement observé. Mesures : scrollWidth = clientWidth partout.

Checklist R1–R30, R46–R52, F1–F5 : aucun bouton, option, texte ni couleur ajouté (jetons existants) ; R13 ✕ conservé ; R50 bouton Enregistrer décollé inchangé ; R30 : CSS de verrouillage sans changement d'apparence ; plan = les captures « après » ci-dessus (aucun écran nouveau).
