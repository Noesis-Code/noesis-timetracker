# Capitale, lot 11 : Historique de Capitale (24 déc. 2026)

Demande de Gaspard (24 déc. 2026) : « L'Historique de Capitale doit être différent de l'Historique du Chrono et ne compter que les heures rémunératrices, avec les montants gagnés ; au clic, le détail. »
R30 : plan visuel = cette demande, feu vert général d'Émilien sur Capitale relayé par Gaspard ; Oui visuel d'Émilien à confirmer avant `main`.

## Captures (390 px et 360 px, suffixes `-390` / `-360`)
- `01` : page Revenu, bouton « Historique » (inchangé visuellement).
- `02` : AVANT = cible de l'ancien bouton, l'Historique du Chrono (toutes les entrées). Il est conservé tel quel, montants des quarts compris.
- `03` : APRÈS = nouvel Historique de Capitale : période ‹ ›, filtre « Toutes les activités », totaux (heures payées, pourboires, montant), quarts rémunérés groupés par jour.
- `04` : détail d'un quart en lecture seule (horaire, heures payées, taux, salaire, puis, si présents : heures supplémentaires, pourboires, exceptionnel, congés payés, brut/retenues/net ; statut).
- `05`, `06` : menu ⋮ « Période » ouvert, hors fenêtre (Revenu, inchangé) et dans la fenêtre Historique (relevé au-dessus du voile par une règle de `capitale-revenu.css` ; Mois et Année testés, le menu se ferme).

## Fonctionnement
- Serveur : `GET /api/capitale/history?gran=&ref=&activityId=` (`history()` de `server/lib/capitale.js`), mêmes validations, période, calculs et arrondis que `/revenue` ; plafond de 500 lignes ; un bloc de totaux par devise.
- Client : `openHistory()` et `openShiftDetail()` de `public/js/capitale-revenu.js` ; `header()`/`scope()` de Revenu sont réutilisés (période, filtre), `K.modal` (✕ en haut à droite), `detailRow`, `.capList`, `.cmpSepRow`.
- Test : `test/fonctionnel-capitale-historique.js` (22 vérifications).

## Écarts et choix
- Montant d'une ligne = brut (comme l'anneau de Revenu) ; le net par quart est dans le détail (retenue arrondie quart par quart, donc l'arrondi peut différer de quelques cents du net de période de Revenu).
- Les versements à soi d'un Projet (lot 8) ne sont pas des heures : absents de l'Historique, présents dans le total de Revenu.
- Le contenu de la fenêtre dépasse 7 lignes : une seule liste de détail (regroupement R2), sans bouton.

## Checklist
R1 [x] aucune action principale nécessaire (lecture seule) ; R2 [x] voir ci-dessus ; R3 [x] ; R4 [x] aucune action destructrice ; R5 [x] mots existants de Revenu ; R6 [x] 8/12/16/24 ; R7 [x] lignes 56 px ;
R8 [x] filtre masqué avec une seule activité ; R9 [x] rien ajouté sans demande ; R11 [x] ; R12 [x] aucune couleur ajoutée ; R13 [x] ✕ en haut à droite ; R14 [x] `.cmpGlass` ; R15 [x] ; R16 [x] ;
R17 [x] verre calme ; R18 [x] barre des volets non touchée ; R19 [x] n/a ; R20 [x] n/a ; R21 [x] n/a ; R22 [x] `.cmpSepRow` pleine largeur ; R23 [x] ; R24 [x] ; R25 [x] n/a ; R26 [x] ;
R27 [x] ; R28 [x] n/a ; R29 [x] composants réutilisés, rien recopié ; R30 [x] voir en-tête ; R46 [x] balayage via `.cmpNav` ; R47 [x] n/a ; R48-R49 [x] n/a ; R50 [x] n/a (pas d'Enregistrer) ;
R51 [x] dernière ligne sans trait ; R52 [x] n/a ; F1-F5 [x] aucun onglet ajouté, l'Historique du Chrono n'est pas retiré (F5). R10 : captures 390 et 360 jointes [x].
