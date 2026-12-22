# Balayage du volet Capital (22 déc. 2026)

**Cause** : la zone de balayage (`.comptaPages`, `TMT.slidePager`) n'avait que la hauteur du contenu de la page : Revenu sans activité rémunératrice 90 px, Comptes et actifs 233 px, Partager et reçus 212 px. Balayer plus bas ne faisait rien.

**Correctif** (`public/css/compta.css`, aucune hauteur en dur) : `#content` devient une colonne tant que le volet est affiché, `#tab-compta` et `.comptaPages` prennent `flex: 1 0 auto` (remplissent l'espace libre, ne rétrécissent jamais : une page longue défile comme avant). Une première version `min-height: calc(100dvh - 164px)` ajoutait 139 px de défilement (scrollHeight 983 pour 844) : abandonnée.

## Mesures (Playwright, volet Capital, compte de test)
| Écran | Page | scrollHeight / innerHeight avant | après | bas de la zone avant | après |
|---|---|---|---|---|---|
| 390x844 | Revenu / Comptabilité / Comptes / Partager | 844 / 844 (les 4) | 844 / 844 (les 4) | 158 / 664 / 301 / 280 | 730 (les 4) |
| 360x740 | Revenu / Comptes / Partager | 740 / 740 | 740 / 740 | 158 / 301 / 280 | 626 |
| 360x740 | Comptabilité (contenu long) | 899 / 740 | 899 / 740 (reste défilable) | 664 | 664 |

## Balayages (CDP tactile, à 20 %, 50 % et 80 % de la hauteur, vers la gauche et la droite)
Avant : Revenu ne changeait presque jamais ; Comptabilité changeait à 20 et 50 % seulement (390) ; Comptes et actifs et Partager et reçus à 20 % seulement. Après : les 4 pages changent à toutes les hauteurs, dans les deux sens (extrémités : aucun mouvement, normal).

## Checklist R1 à R29 (résumé)
Correctif invisible : aucune couleur, aucun élément, bouton, réglage ni texte nouveau ; mise en page identique (mêmes marges) ; fermetures, glisser-déposer, confirmations non touchés ; jetons seulement ; pas de plan R30 (aucun changement visuel). Le contour rouge des captures est ajouté à l'écran pour la capture, jamais dans le CSS.

## Captures (contour rouge = zone de balayage)
`avant_390_N.png`, `apres_390_N.png`, `avant_360_N.png`, `apres_360_N.png` ; N = 0 Revenu, 1 Comptabilité, 2 Comptes et actifs, 3 Partager et reçus.
