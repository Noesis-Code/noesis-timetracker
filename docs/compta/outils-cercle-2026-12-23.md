# Comptabilité : Outils en cercle, pilule « Objectifs » retirée (23 déc. 2026, Gaspard)

- La pilule « Objectifs » en haut de l'écran Comptabilité est retirée (code, style et règle `--top-row` associés) : plus aucun lien vers Objectifs dans l'écran, le tiroir des volets suffit.
- Le bouton « Outils » de la barre du bas devient une clé à molette dans un cercle de 44 px (la bulle de l'IA fait 52 px), à droite du pied de barre, à gauche de la bulle N ; `aria-label` « Outils » ; violet quand la carte est ouverte.
- Nouvelle icône (clé à molette) à faire valider par Émilien (R15).
- Captures à 390 et 360 px : `captures/outils-accueil-*.png`, `captures/outils-carte-ouverte-*.png`.
- Limite connue, hors lot : Échap ne ferme pas la carte d'outils (aucun gestionnaire n'existait avant ce changement).
