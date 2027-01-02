# Management : lot « Fils de messages » (2 janv. 2027, étape 3)
Branche `claude/team-fils`. Fiche : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures : `avant-*` (staging, option absente), `plan-*` (maquettes HTML statiques, 390 px), `final-eteint-*` (ce lot, option ÉTEINTE) et `final-<écran>-390|360.png` (option allumée), 780×1688 et 720×1688 px (facteur 2), quantifiées (96 couleurs).

## Demande (Gaspard, 2 janv. 2027)
Fils de messages sur les tâches et les incidents, en RÉUTILISANT la note existante ; option éteinte par défaut, activée par la Direction dans la page « Options » (une ligne de plus) ; aucun nouvel écran ni bouton non demandé ; rien dans les journaux du serveur ; vouvoiement ; aucun texte juridique inventé.

## Plan (R30), honnêtement
Aucune maquette validée n'existait. Les **plan-*** (`plan-options`, `plan-tache`, `plan-fil`, `plan-incident`, `plan-fil-incident`, 390 px) sont des **maquettes HTML statiques réalisées APRÈS l'écriture du code d'interface** (et non avant, contrairement à la consigne) ; elles réutilisent les feuilles de style et les classes existantes (`gl`, `gr`, `mini`, `mgModal`, `entryCard`, `mgMsg`, `discussionComposer`). Je n'ai pas pu respecter l'ordre demandé : le rendu final leur est comparé ici.
Écarts plan -> final : (1) plan-options : identique ; (2) plan-tache : le final ajoute le reste de l'accueil de l'employé ; (3) plan-fil : identique, sauf que le final fait défiler la liste des messages (la zone d'écriture reste visible) ; (4) plan-incident : identique ; le final ajoute, pour la Direction, le bloc « Fil : N messages » de la tâche liée, déjà présent avant ce lot ; (5) plan-fil-incident : identique.
**Option ÉTEINTE** : `final-eteint-*` comparées pixel à pixel aux `avant-*` de staging (même jeu de données, même script) : accueil de l'employé, menu ⋯ d'une tâche, accueil de la Direction et Réglages sont **identiques au pixel** à 390 et 360 px ; « Signaler un incident » ne diffère que d'un chiffre (la minute de l'horodatage de l'incident, 14 px de large : deux exécutions, deux instants) ; seule la page « Options » change (une ligne de plus, « Fils de messages », sur « Non »).

## Contenu du lot
- **Option** : `OPT.fils` (0/1, éteinte par défaut, clé déjà acceptée par la validation), ligne « Fils de messages » de la page Options ; la ligne « Options » de Réglages la résume comme les autres.
- **Fil d'une tâche** = la liste de notes existante de la tâche. Lu et écrit par la personne assignée, les co-assignés, leur chaîne de responsables (stricte) et la Direction ; pas le Visionneur. Dans le menu ⋯ de la tâche, « Ajouter une note » devient « Écrire dans le fil » (option allumée) ; sous la tâche, « Fil : N messages » remplace « N notes » ; la fenêtre du fil (titre, information provisoire, messages qui défilent, zone d'écriture avec le bouton d'envoi commun) réutilise la fenêtre de la note.
- **Fil d'un incident** = clé `inc-<id>` de la même liste. Lu et écrit par son auteur et la Direction seulement (pas la chaîne de responsables). Une ligne « Fil de messages » sur la page de l'incident ouvre la même fenêtre ; les lignes de « Mes incidents » de l'employé ouvrent cette page quand l'option est allumée.
- **Plafonds** 20 messages par fil, 300 fils, 250 Ko ; **purge** 60 jours après la clôture de la tâche ou de l'incident (au démarrage et à chaque balayage Team) ; **notification** générique « Un nouveau message est arrivé dans un fil. » aux autres personnes du fil (sans nom ni contenu, une fois par message), adresse `&taskId=` ou `&incId=` : Team s'ouvre et la fenêtre du fil avec.

## PHRASE D'INFORMATION PROVISOIRE (à faire valider)
« Texte provisoire, à valider. Visible par les personnes du fil seulement ; conservé 60 jours après la clôture, puis supprimé. N’y écrivez aucun renseignement sensible. » Le **texte légal (Loi 25) reste à fournir par Émilien ou Gaspard** ; il n'a pas été rédigé ici. La durée de 60 jours est celle demandée.

## Décisions du développeur (à confirmer)
- Pas de droit `PERM` nouveau et pas d'entrée dans `OP_RIGHT` : `fil.add` et `fil.del` vérifient le rôle et le périmètre dans l'opération (Visionneur refusé plus haut, option, tâche ou incident visible). Ajouter un droit « écrire dans un fil » demanderait un réglage de plus.
- `task.note` reste et alimente le même fil ; quand l'option est allumée, elle suit les mêmes plafonds.
- La purge à 60 jours s'applique à toutes les notes d'une tâche close (la note et le fil sont une seule liste), et seulement quand l'option « Fils de messages » est allumée : option éteinte, les notes existantes ne sont jamais purgées.
- Suppression du compte d'un employé : comme pour ses notes, la fiche reste « ancien employé » et ses messages restent attribués à cette fiche (visibles de la Direction et des participants du fil) jusqu'à la purge.
- Une tâche sans personne assignée : seule la Direction lit et écrit son fil.
- Un responsable qui n'est pas dans la chaîne de la personne (pair, autre site) ne voit pas le fil, même s'il voit la tâche.
- La fusion 409 n'a rien à ajouter : `NOTES` vient toujours du serveur (`management-merge.js`), jamais du brouillon de la Direction.

## Vérifications faites
- `test/management-fils-test.js` : **88 / 0** (serveur réel, appels directs à temps injecté) : option éteinte (403 `option_off`, aucun fil d'incident), validation de `OPT`, fil de tâche (assignée, chaîne Marc et Chef, Direction, autre Acteur, responsable hors chaîne, autre site, Visionneur), tâche partagée (co-assigné), tâche sans personne, fil d'incident (auteur et Direction seulement), portée « - », injection par PUT (`NOTES` et `INC`), tâche retirée = fil retiré, plafonds (20, 300, 250 Ko), purge à la minute près (60 j pile purgé, 59 j 23 h 59 gardé, idempotente, au démarrage avec `NOESIS_MANAGEMENT_NOTIF=0`, en tête de `tick`), notification (destinataires, texte et données génériques, dédoublonnage, réglage de la personne), option éteinte après coup, fusion, export, suppression du compte.
- `management-test` 363 / 0, `management-chrono-test` 106 / 0, `management-rec-test` 70 / 0, `management-notif-test` OK, `management-pointage-test` 83 / 0 ; `privacy-tables-test` : aucune table ajoutée, ses échecs sont ceux de `origin/staging` (tables étrangères à ce lot) ; `node --check` sur chaque `.js` touché.
- `node test/run-tests.js` : **306 passées / 57 échouées** sur la branche contre **305 / 57** sur une copie de `origin/staging` ; la liste des échecs est identique (un test de plus passe : le nouveau).
- Navigateur réel (Chromium 390 et 360 px, serveur réel sur base temporaire) : écrans capturés ci-dessus ; envoi d'un message vérifié à l'écran (le message apparaît, la zone se vide).

## Défauts connus et réserves
- **Ouverture par notification** : vérifiée avec un test qui passe par l'écran de déverrouillage ; dans ce banc, l'application revient à Chrono après le déverrouillage et il a fallu ouvrir Team à la main pour voir la fenêtre du fil s'ouvrir d'elle-même. À valider sur staging avec une vraie notification (application fermée, puis ouverte).
- Pour la Direction, la page d'un incident lié à une tâche montre deux blocs : « Fil de messages » (l'incident) et « Fil : N messages » (la tâche, déjà présent avant ce lot) ; à trier si Gaspard le souhaite.
- L'information provisoire occupe quatre lignes en haut de la fenêtre ; la liste des messages défile, la zone d'écriture reste visible.
- Les captures utilisent des horodatages du moment ; les messages de démonstration sont posés par les opérations réelles.
- Aucune pièce jointe ni réaction, pas de modification d'un message (suppression seulement), pas d'accusé de lecture : non demandés.
