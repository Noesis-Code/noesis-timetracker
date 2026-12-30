# Capital › Comptes et actifs (g4) — 390 et 360 px, données fictives

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Comptes et actifs (données) | 4 | 3 | 2 | 3 | 3 | 3,0 | à retoucher | comptes-390 / -360 |
| Comptes et actifs (vide) | 3 | 3 | 3 | 4 | 3 | 3,0 | à retoucher | vide-comptes-390 |
| Ajouter un actif | 2 | 3 | 2 | 3 | 3 | 2,5 | à refaire | ajout-actif-390 / -360 |
| Détail d’un type / compte (inline) | 4 | 3 | 3 | 3 | 3 | 3,0 | à retoucher | comptes-390 (déroulé) |
| Dettes + Ajouter une dette | 4 | 3 | 4 | 3 | 3 | 3,5 | à retoucher | dettes-390 |
| Valeur nette dans le temps | 3 | 2 | 4 | 4 | 3 | 3,0 | à retoucher | valeur-nette-390 |
| Exporter pour le comptable | 4 | 3 | 4 | 4 | 4 | 4,0 | clair | export-390 |

## Comptes et actifs (données) — 3,0
- **Problème** : 2 filtres (« Tous les secteurs ▾ », « Tous les lieux ▾ ») sans mode d’emploi : « secteur » désigne ici une étiquette de patrimoine, pas le secteur d’activité du reste de l’app ; 7 types + 2 boutons + indice « Fichier CSV : nom ; type ; valeur » + Dettes (2 lignes + bouton) + Valeur nette + Export = plus de 7 blocs sur 2 écrans ; « Importer un fichier » est un 2e bouton plein, aussi visible que « Ajouter un actif » (R1 : une action principale) ; noms de types différents d’un écran à l’autre (« Compte bancaire » / « Banque », « Investissement » / « Placement »).
- **Correction la plus simple** : retirer les deux filtres (Lieu/Secteur : champs facultatifs de l’actif) ; ranger « Importer un fichier » et « Exporter pour le comptable » dans un seul menu « ⋯ » ; un seul nom par type.
- **Effort** : moyen — `public/js/capital-patrimoine.js`, `capitale-patrimoine.js` (filtres), `capital-dettes.js` l. 116-117.

## Comptes et actifs (vide) — 3,0
- **Problème** : « Aucun compte ni actif pour l’instant. » + 2 boutons presque égaux ; « Valeur nette 0,00 $ », « Dettes 0 dette · 0,00 $ » et l’export s’affichent alors qu’il n’y a rien (information inutile).
- **Correction** : à vide, ne garder que « Ajouter un actif » ; **petit** — `capital-patrimoine.js` l. 61-72, `capital-dettes.js` l. 111-117.

## Ajouter un actif — 2,5
- **Problème** : deux façons dans le même formulaire (« Décrire l’actif à Noèsis » + bouton « Noèsis propose », puis saisie manuelle) ; 7 champs (description, Nom, Type, Valeur, Lieu, Secteur, Enregistrer) ; les 9 types sont une rangée qui défile (606 px de large dans 290 px à 360 px : « Cash, Crypto, Immobilier, Autre » invisibles) ; champs à bord blanc natif.
- **Correction** : Nom + Valeur + Type en liste déroulante ; Lieu/Secteur retirés (voir plus haut) ; garder « Noèsis propose » seulement si l’IA est activée ; **moyen** — `capital-patrimoine.js` l. 90-125.

## Détail d’un type / compte — 3,0
- **Problème** : le toucher d’un type déroule les comptes puis, au toucher d’un compte, un formulaire complet (9 types, Valeur, Lieu, Secteur, Enregistrer, Supprimer) dans la liste ; le compte « Compte bancaire » apparaît sous le type « Compte bancaire » (même mot deux fois). **Correction** : retirer Lieu/Secteur ; **petit** — `capital-patrimoine.js`.

## Dettes — 3,5 · Valeur nette dans le temps — 3,0
- **Problème** : « Valeur nette » (sous-titre « Actifs moins dettes ») est du jargon financier collé à « Exporter pour le comptable » dans la même carte ; l’écran « Valeur nette dans le temps » liste 12 mois de chiffres sans courbe. **Correction** : dire « Ce que vous possédez moins ce que vous devez » ; séparer l’export ; **petit** — `capital-dettes.js` l. 59-85, 116-117.

## À ne pas toucher
- Export : une année, une phrase (« Le fichier est généré à votre demande et n’est pas conservé. »), un bouton violet.
