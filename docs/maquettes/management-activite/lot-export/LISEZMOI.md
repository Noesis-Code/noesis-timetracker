# Management : lot « Exporter le Rapport du jour » (27-28 déc. 2026)
Branche `claude/team-export`. Fiche : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant) et `final-<écran>-390|360.png` (après).

## Demande de Gaspard (citée telle quelle, 27-28 déc. 2026)
« Rajoute un bouton exporter »
Réponses données aux deux questions : périmètre « Rapport du jour » ; format « Les deux » (CSV et PDF).

## Contenu du lot
- Un bouton **« Exporter »** dans l’en-tête de la page « Rapport du jour », entre « Réglages › » (Direction) et la croix ✕. Un toucher ouvre une petite fenêtre : **Fichier CSV (Excel)** ou **PDF (impression)**.
- **CSV** : `rapport-du-jour-AAAA-MM-JJ.csv`, BOM UTF-8 (accents corrects dans Excel), séparateur `;`, une ligne d’identification (activité, date, « Exporté par <rôle> »), une ligne d’en-tête, puis **une ligne par élément affiché** dans les sept listes de la page (Incident, Réalisée, Non réalisée, Non affiliée, Problème, Retard, Avance). Une tâche qui figure dans deux listes de la page figure donc deux fois, avec sa section. Une cellule qui commence par `=`, `+`, `-` ou `@` reçoit une apostrophe devant (protection contre l’injection de formule dans un tableur).
- **PDF** : vue imprimable `#mgPrint` (une table par section non vide) ; le navigateur ouvre sa fenêtre d’impression, l’utilisateur choisit « Enregistrer en PDF ». **Aucune dépendance ajoutée**, aucune route serveur, rien n’est envoyé : l’export reprend exactement les listes de l’écran, donc les droits sont ceux de l’écran (le Responsable n’exporte ni incidents escaladés ni journal ; il ne voit que son périmètre).
- Colonne **« Durée (h) »** : c’est le **temps de blocage** (heures depuis le signalement), car les tâches n’ont pas de champ de durée. Colonnes : Section, Tâche, Personne(s), Site, Statut / Motif, Durée (h), Heure prévue, Heure faite, Avance / Retard (h) (retard positif, avance négative).

## Plan (R30), honnêtement
Pas de nouvelle maquette séparée : le plan = les captures `plan-*` de la page « Rapport du jour » de `origin/staging` (b8ab0b14), **sans bouton**, avec les mêmes données de test que le final. Vues : Direction et Responsable (Acteur et Visionneur n’ont pas la page).
- Données de test fictives : activité de test, 11 tâches sur deux sites, 3 faites (dont 2 en avance), 1 sans personne, 2 en retard, 3 bloquées dont 2 incidents (30 h et 6 h) et un problème « Panne du four… », 4 titres qui commencent par `=`, `+`, `-`, `@` pour vérifier la neutralisation. Comptes reliés par invitation réelle (API) : Responsable et Acteur.
- Captures finales : page avec bouton (Direction, Responsable), fenêtre d’export (Direction), aperçu PDF (Direction ; `final-apercu-pdf-*` = page 1, `-p2-` = page 2 ; PDF produit par le navigateur en média impression, A4, la mise en page ne dépend pas de la largeur d’écran, d’où deux fichiers identiques à 390 et 360).

## Extrait du CSV (Direction, données fictives)
```
"Rapport du jour";"Développement Noèsis";"2026-12-27";"Exporté par Direction"
"Section";"Tâche";"Personne(s)";"Site";"Statut / Motif";"Durée (h)";"Heure prévue";"Heure faite";"Avance / Retard (h)"
"Incident";"Réception de la livraison";"Léa Gagné";"Boulangerie Centre-ville";"Bloquée : Livraison manquante";"30";"";"";""
"Incident";"'-Nettoyer la trancheuse";"Julie Lambert";"Boulangerie Centre-ville";"Bloquée : Pièce cassée";"6";"";"";""
"Réalisée";"Commande de farine";"Marc Roy";"Boulangerie Centre-ville";"Faite";"";"18:07";"15:55";""
"Non réalisée";"'=SOMME(A1:A9) Compter la caisse";"Julie Lambert";"Boulangerie Centre-ville";"À faire";"";"";"";""
"Problème";"'@Panne du four : Four 2";"Julie Lambert";"Boulangerie Centre-ville";"Panne du four, thermostat bloqué";"1";"";"";""
"Retard";"'+Étiqueter les viennoiseries";"Léa Gagné";"Boulangerie Centre-ville";"En retard";"";"";"";"5"
"Avance";"Commande de farine";"Marc Roy";"Boulangerie Centre-ville";"En avance";"";"18:07";"15:55";"-2,2"
```
Direction : 19 lignes de données (2 + 3 + 8 + 1 + 1 + 2 + 2). Responsable (même activité, un site) : 16 lignes, aucune « Incident » (il voit « Les incidents escaladés sont suivis par la direction. »), 3 « Problème ».

## Vérifications faites (navigateur réel, Chromium, 390 et 360 px)
Bouton visible et sans débordement horizontal (aucun recouvrement de « Réglages › » ni de ✕, écart d’au moins 12 px) ; téléchargement CSV intercepté et relu (BOM, en-têtes, colonnes, une ligne par élément, cellules neutralisées, contenu identique aux compteurs de la page pour la Direction et pour le Responsable) ; en média impression, seul `#mgPrint` reste affiché (ni barre des volets ni reste de l’app), PDF A4 de 2 pages lu en image ; aucune erreur JavaScript de page.

## Limites et défauts relevés (non corrigés, aucun code touché par ce rapport)
- **Titre sur deux lignes** : pour la Direction, « Rapport du jour » passe sur deux lignes (« Rapport du / jour ») à 390 et 360 px parce que « Exporter » s’ajoute à « Réglages › » (voir `final-rapport-direction-*` contre `plan-rapport-direction-*`) ; à 360 px le sous-titre « 11 tâches aujourd’hui » passe aussi sur deux lignes. Pas de chevauchement ni de texte coupé. Pour le Responsable (sans « Réglages › »), le titre reste sur une ligne.
- Dans le PDF, la largeur des colonnes varie d’une table à l’autre (mise en page automatique) ; lisible, pas de texte coupé.
- Le PDF dépend de la fenêtre d’impression du navigateur (« Enregistrer en PDF ») : sur certains téléphones l’option se nomme autrement.
- La console du navigateur du Responsable note deux réponses 403 de `GET /api/management?activityId=…` pour des activités où ce compte n’a pas accès : comportement existant du chargement de la liste, sans lien avec l’export.
