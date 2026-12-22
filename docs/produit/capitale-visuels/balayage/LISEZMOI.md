# Balayage du volet Capital (22 déc. 2026)

Cause : la zone de balayage (`.comptaPages`) n'avait que la hauteur du contenu de la page courante ; sur une page courte (Revenu sans activité rémunératrice : ~90 px, Comptes et actifs, Partager et reçus) le balayage ne marchait qu'en haut de l'écran. Correction : `min-height: calc(100dvh - 164px)` sur `.comptaPages` (`public/css/compta.css`), même composant `TMT.slidePager`.

- `avant_390_N.png` : avant (N = 0 Revenu, 1 Comptabilité, 2 Comptes et actifs, 3 Partager et reçus).
- `apres_390_N.png`, `apres_360_N.png` : après.
