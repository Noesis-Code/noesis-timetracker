# Fiche Statistiques (Graphique + Répartition du Chrono) — groupe g2
Scénario joué : « comprendre ma semaine ». Captures : `captures/g2/` (390 et 360 px). Mesures : Playwright, compte fictif.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Graphique (Lignes) | 1,5 | 2 | 2 | 2 | 3 | 2,0 | à refaire | graphique-390/360 |
| Graphique (Barres) | 2,5 | 2 | 2,5 | 3 | 3 | 2,5 | à refaire | graphique-barres-390/360 |
| Bibliothèque de modèles | 2,5 | 2 | 2,5 | 3 | 3 | 2,5 | à refaire | graphique-biblio-390/360 |
| Graphique à vide | 1,5 | 2 | 2 | 1,5 | 1,5 | 1,5 | à refaire | graphique-vide-390 |
| Répartition du Chrono, période | 2 | 2 | 4 | 2,5 | 3 | 2,5 | à refaire | chrono-semaine-390/360 |

**1. Graphique (Lignes/Barres)** — l'écran s'ouvre sur des courbes sans titre, sans légende, sans nom d'activité (aucun texte hors « Lignes/Barres », « P12 », « P13 », « 5 h… 55 h », « Bibliothèque », « 1S ») ; les étiquettes d'axe font 10 px ; la valeur n'apparaît qu'après un APPUI LONG (« 6,3 h · Semaine du 30 déc. »), un simple toucher ne fait rien ; le dernier point plonge de 51 h à 6 h (semaine en cours, non expliquée).
- Correction : afficher d'abord, en tête, une phrase de lecture (« Heures par semaine, par activité ») et la légende = noms des activités déjà colorées ; axe ≥ 13 px ; un toucher affiche la valeur ; marquer le dernier point « en cours ». Retirer « P12/P13 » (étiquettes d'axe en dates).
- Effort : moyen. Fichiers : `public/js/objectifs-temps.js`, `public/css/objectifs-temps.css`.

**2. Barres** — barres empilées sans légende ; graduations toutes les 5 h (22 étiquettes à 10 px, 390 px). Correction : graduation 20 h ; même légende que Lignes. Effort : petit. `objectifs-temps.js`.

**3. Bibliothèque** — « Bibliothèque » (nom du bouton du bas) n'indique pas « choisir ce qu'on mesure » ; une seule carte au miniature vide « Feuille de temps · heures » ; DEUX chemins pour ajouter (le « + » de la carte ET le bouton « + Modèle ») ; filtre « Heures par semaine » coupé (136 > 109 px à 360). Correction : renommer le bouton « Mesures », retirer « + Modèle » (garder le « + » de la carte), filtres sur 2 lignes ou retirés (une seule unité = pas de filtre). Effort : petit. `objectifs-temps.js` (modLibrary/modNodes).

**4. Graphique à vide** — texte « Aucun objectif. » (le Graphique n'est pas les objectifs) et 22 graduations de 0,05 h à 1 h sans courbe. Correction : message « Aucun temps enregistré. Démarrez le chrono pour voir votre semaine ici. », axe 0-1 h en 2 graduations. Effort : petit. `objectifs-temps.js` l. 615.

**5. Répartition par période (Chrono)** — la SEULE vue claire de « ma semaine » (anneau + 90 h 13 + lignes %) est cachée derrière un toucher invisible sur l'anneau ou le libellé « Aujourd'hui » : il boucle Aujourd'hui → « S52 » → « P13 » → « 2026 » sans menu ni indice (aria « Changer de période »). « S52 » et « P13 » sont inexpliqués (28 jours/période). À vide, le toucher ne change rien.
- Correction : libellés en clair (« Cette semaine », « Cette période de 4 semaines », « Cette année ») ; jamais « S52/P13 ». Effort : petit. `public/app.js` l. 4253-4259 (`gridRangeLabel`, `statsLabel`).

Constat transversal : les cartes les plus claires (anneau, total, % par activité) existent déjà pour un autre membre (Communauté > profil, « Cette semaine · 11 h 37 total ») mais pas pour soi dans Graphique. Exception : aucune règle verrouillée contredite (R56 : feuille du bas permise au Graphique).
