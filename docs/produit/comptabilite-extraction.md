# Comptabilité : extraction hors du volet Capital (conception, 22 déc. 2026)

Demande de Gaspard. Statut : CONCEPTION, aucun code. Le code de la Comptabilité est celui de Gaspard (15-17 déc.) ; la disposition actuelle du volet Capital (Comptabilité à côté du Patrimoine) est une décision d'Émilien des 19-20 déc. : son accord écrit est demandé avant tout code.

## Les trois modules (décidés par Gaspard le 22 déc.)
- **Capitale** : finances personnelles. Revenu (activités Salarié : taux, pourboires, paie), Patrimoine (Comptes et actifs), Partage du patrimoine. Les sorties de Projet y arrivent en « provisoire ».
- **Trade** : analyse des investissements, répartition par secteur et par moyen. Volet activable seul, SANS activité ni type (précisé par Gaspard).
- **Comptabilité** : gestion comptable d'un projet (journal, saisies, résultats, mois verrouillés, factures, pilule Outils). Volet à part.

## Type d'activité : un seul par activité
Perso (aucun module financier) | Salarié (active l'activité rémunératrice de Capitale) | Projet (active la Comptabilité). Choisi à la création, modifiable. Les activités existantes n'ont aucun type : l'app pose la question à l'utilisateur (un choix par activité). Le type n'existe pas dans le code : colonne à créer (activity_members ou activities), migration additive.

## Ce qui bouge (inventaire du 22 déc., fichiers de départ)
- **Client** : `public/js/compta.js` (l. 55-77 : 4 panneaux, points #comptaPageDots, pager) est coupé : Revenu et Patrimoine restent dans Capital ; la Comptabilité garde Accueil, Saisies, Journal, Résultats dans son propre volet (nouveau `#tab-…`, nouvelle ligne du tiroir `barre-volets.js` + icône MOD_ICONS, mode de la pilule Outils du slot, sélecteurs `:has(#tab-compta)` de `barre-volets.css`, `bureau.js` IDS, `discussion-noesis.js` et `objectifs-temps.js` qui lisent l'icône « Capital », `modules.js`, `sw.js`).
- **CSS partagé à découpler** : les classes `.compta*` de `compta.css` servent aussi au Patrimoine (`capital-patrimoine.js`), à Revenu (`capitale-revenu.js`) et à Management : les passer dans un fichier commun avant de déplacer quoi que ce soit.
- **Raccourcis Chrono** « + Rentrée / + Sortie » (`#chronoComptaRow`, `app.js`) : dépendent de `comptaOn` ; à relier au type Projet.
- **Réglages Capitale** : le bouton « Partager » appelle `switchTab('compta')` puis le 4e point (`capitale-reglages.js` openShare) : à réécrire.
- **Interrupteurs** : `activity_members.comptaOn/comptaSet` (par activité, allumés par défaut) ; devient « type Projet » (même donnée migrée), à décider.
- **Serveur** : `routes/compta.js`, `lib/compta.js`, tables `compta_*` ne bougent pas (déjà autonomes) ; couplage seulement avec `mesures.js` (mesure « argent » du Graphique) et `discussion-noesis.js` (dépense créée par l'assistant).
- **Loi 25** : aucune table nouvelle pour l'extraction ; le champ de type d'activité est classé dans `privacy-tables-test.js`.

## À trancher (questions restantes)
1. « Partager et reçus » est le partage du PATRIMOINE (avec une personne liée, Total ou Pourcentages) et les patrimoines reçus, pas de la comptabilité : proposition = reste dans Capital, renommée « Partage ».
2. Sortie de projet : un versement à soi saisi dans la Comptabilité apparaît en « provisoire » dans Revenu de Capitale puis se répartit comme une paie (décidé) ; la forme exacte (salaire, dividende, remboursement) reste à définir.
3. Une activité Salarié qui devient Projet : que deviennent ses quarts et sa paie ? (données conservées, module éteint, comme aujourd'hui.)
4. Trade : le lien « Lier Capitale et Trade à une activité » (lot 5, Paramétrage avancé) ne sert qu'à la couleur des anneaux ; avec « Trade sans activité » il devient facultatif pour Trade seulement.

## Lots proposés (après accord d'Émilien sur la disposition du volet Capital)
1. Découpler le CSS commun et le pager (aucun changement visible). 2. Type d'activité (colonne, question à l'utilisateur, fiche d'activité). 3. Volet Comptabilité séparé (tiroir, barre, Outils) et volet Capital réduit à Revenu + Patrimoine + Partage. 4. Sorties de projet vers Capitale (provisoire).

Besoins détaillés par type : `docs/produit/comptabilite-besoins.md`.
