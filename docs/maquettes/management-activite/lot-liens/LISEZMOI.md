# Management : lot « Lier Team au Chrono et aux objectifs » (2 janv. 2027)
Branche `claude/team-liens2`. Fiche : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures : `avant-*` (staging, sans le lot), `plan-*` (maquettes a posteriori, 390 px) et `final-<écran>-390|360.png` (après), 780×1688 et 720×1600 px (facteur 2), quantifiées (96 couleurs).

## Demande (Gaspard, 2 janv. 2027)
Lier Team au Chrono et aux objectifs : l'employé chronomètre ses tâches Team, le temps se totalise par tâche et par objectif ; la Direction relie une tâche à un objectif hebdomadaire du plan collectif.

## Proposition validée
- Lien = **plan collectif** de l'activité (jamais les objectifs personnels de quelqu'un).
- **Option A** : le temps est **calculé en direct** à la lecture à partir des lignes `time_entries` (jamais copié dans le document Team).
- **Options éteintes par défaut** : page « Options » des Réglages du module, interrupteur « Chrono sur les tâches » (Non au départ).

## Plan (R30), honnêtement
Aucune maquette validée n'existait pour cet ajout. Les **plan-*** de ce dossier (`plan-tache`, `plan-liste-objectifs`, `plan-options`, `plan-info`, 390 px) sont des **maquettes HTML statiques écrites après le code** (a posteriori), qui réutilisent les feuilles de style et les classes existantes (`gl`, `gr`, `tasksPopRow`, `mini`, `mgModal`) : le rendu final leur est comparé ici. Les anciennes captures de `origin/staging` (sans le lot) sont conservées sous `avant-*`.
Écarts plan -> final : (1) plan-tache : le final ajoute la marge de page, l'avatar et l'en-tête réels ; la ligne (titre, détail court, ▶/■, ⋯) est identique ; (2) plan-liste-objectifs : identique (pastille de pôle + nom du pôle) ; les nuances exactes viennent de `TMT.poleColor` ; (3) plan-options : le final ajoute l'en-tête de page habituel du module ; (4) plan-info : identique. Aucun autre écart relevé.
Option Chrono ÉTEINTE : aucun changement visible (`final-tache-option-eteinte-*` : le bouton « Bloquée ? » de staging est présent, ni ▶ ni ■, aucun détail d'objectif ; vérifié par la liste des actions du DOM : `mb:1 mb:2 mb:3 mb:4`, aucun `cstart`). « Signaler un blocage » n'entre dans le menu ⋯ que lorsque l'option est allumée.

## PHRASE D'INFORMATION PROVISOIRE (à faire valider)
Le texte « à valider » montré à l'employé au premier démarrage est **provisoire** : « Le temps que vous chronométrez sur vos tâches Team est visible par votre responsable et la Direction, en total par tâche. Votre autre Chrono reste privé. » Le **texte légal (Loi 25) reste à fournir par Émilien ou Gaspard** ; il n'a pas été rédigé ici. Le serveur garde l'instant de lecture (`ci`, posé par le serveur, jamais par le client) et refuse tout démarrage sans lui (403 `chrono_info`).

## Contenu du lot
- **Options** : `doc.OPT = { chrono: 0|1 }`, validée (clés inconnues ou valeurs autres que 0/1 : 400), Direction seulement. Réglages → ligne « Options » (« Aucune option activée » / « Chrono sur les tâches : activé »). L'ancien lien « Options » devient **« Plus de réglages »** (repli).
- **Lien** : menu ⋯ d'une tâche → « Lier à un objectif » (Direction, ou Responsable avec le droit « réassigner »). Le serveur vérifie l'objectif (activité, semaine courante) et **copie** `{ id, l, p }` (intitulé tronqué à 120, pôle = clé du pôle, jamais un secteur). « Retirer le lien » dans la même liste.
- **Chrono** : ▶ / ■ sur une tâche assignée (ou co-assignée) à l'Acteur ou au Responsable ; UN chrono par compte ; le départ est refusé tant qu'un autre tourne (409 `chrono_running`, message « Un chrono est déjà en cours. », le premier n'est pas touché). À l'arrêt : UNE ligne `time_entries` (`mgTaskId`, `goalCategory` = pôle du lien), donc dans la feuille de temps de l'employé. Routes sous `/api/management/chrono/*` : ouvertes à l'employé de portée « - » (le Chrono normal et `/api/goals/*` lui restent fermés, 403 `ACCES_FICHE_SEULE`).
- **Lecture** : l'Acteur voit ses minutes et son chrono en cours ; le Responsable et la Direction, un **total par tâche** et, sur l'objectif, « X h · N/M tâches faites » ; jamais une session individuelle ; le Visionneur rien.
- Export Loi 25 : `time_entries[].mgTaskId` ; suppression du compte : les lignes de l'employé disparaissent, les totaux se recalculent.

## Décisions du développeur (à confirmer)
- Clés **calculées** `TM` (minutes par tâche), `OBJ` (objectifs) et `CH` (chrono en cours) : ajoutées à la vue, jamais enregistrées ; un PUT qui les injecte est accepté mais elles sont ignorées, comme `ci` et `ob` (le serveur garde les siens).
- **Arrêt permis** même si l'option ou Team sont éteints depuis : le temps déjà chronométré n'est jamais perdu. Le **démarrage** est refusé (403 `option_off` ou `management_off`).
- **Démarrage refusé sans `ci`** (403 `chrono_info`) : la fenêtre d'information s'affiche d'abord.
- **Repli « Plus de réglages »** pour l'ancien lien « Options » du module.
- Le chrono en cours **des autres** n'est compté dans les totaux qu'**après l'arrêt** (l'employé voit le sien en direct).

## Vérifications faites (navigateur réel, Chromium 390 et 360 px, serveur réel sur base temporaire)
Comptes : Direction (entreprise, portée normale), Julie/Alex (Acteur, portée « - »), Lucas/Léo (Acteur co-assigné), Marc/Sam (Responsable, boss de Julie), Vic/Jamie (Visionneur), Rita/Noa (Responsable d'un autre site), reliés par de vraies invitations. Objectifs hebdomadaires créés par les routes goals (pôles Production et Vente). **plus de 70 vérifications, 0 défaut du lot** (les rares « FAIL » d'un premier passage venaient d'attentes de test erronées : pôle stocké sous forme de clé `c1`, chrono en cours des autres non compté, seconde de décalage).
1. **Option** : éteinte au départ (aucun ▶, start 403 `option_off`), allumée par l'interrupteur, enregistrée (`OPT.chrono=1`).
2. **Lien** : menu ⋯ → liste des 2 objectifs de la semaine ; liens posés (copie id, intitulé, pôle) ; l'employé voit l'intitulé seulement (aucun total), ne relie pas (403), objectif d'une autre activité ou inexistant refusé (404).
3. **Chrono** : fenêtre d'information au premier ▶, puis démarrage ; temps écoulé affiché (départ reculé de 47 min en base) ; 2e démarrage refusé sans toucher au 1er ; `/api/timer/start` et `/api/activities/:id/goals` 403 `ACCES_FICHE_SEULE` ; arrêt = UNE ligne (`mgTaskId=1`, `goalCategory=c1`, ≈47 min) ; aucune autre ligne.
4. **Lecture** : Direction et Responsable : totaux par tâche et par objectif (« 1 h 37 · 1/2 tâches faites ») ; aucune session ni `userId`/`durationSeconds` dans leurs vues ; Responsable d'un autre site : aucun temps ni objectif ; Visionneur : aucun `TM`/`OBJ`/`CH` ; Acteur co-assigné : seulement ses minutes ; Responsable, Noa et Visionneur ne démarrent pas un chrono sur la tâche d'autrui (403).
5. **Option éteinte** (interrupteur) : ▶ ■ absents, liens et totaux masqués, start / objectifs / `task.obj` 403 `option_off` ; l'arrêt d'un chrono en cours reste permis (200, temps conservé) ; rallumée, les totaux reviennent.
6. **Team éteint** : démarrage 403 `management_off`, arrêt 200, liste des objectifs 403, temps conservés en base.
7. **Suppression du compte de Julie** : export avec `mgTaskId` sur ses 6 lignes ; lignes supprimées, totaux sans ses minutes (tâche 1 absente, tâche 2 = 20 min de Léo), fiche conservée « ancien employé », lien d'objectif conservé, minutes de Léo intactes.
8. **Direction (portée normale)** : Chrono normal start/stop sans régression (ligne `mgTaskId` nul).
9. **Concurrence** : PUT périmé 409 ; PUT sans `ob`/`ci` : ils survivent ; PUT qui injecte `TM`/`OBJ`/`CH`/`ci`/`ob` : ignoré ; `OPT` à clé inconnue : 400.
10. **Erreurs JavaScript de page** : 0.

## Défauts visuels corrigés (2 janv. 2027, recapturés à 390 et 360 px, `final-*` remplacées)
- **Ligne de tâche de l'employé** : option allumée seulement, « Bloquée ? » est déplacé dans le menu ⋯ (« Signaler un blocage ») ; le détail est raccourci (temps, puis intitulé de l'objectif tronqué à 26 caractères, sans le mot « objectif », sans « chrono en cours » : le ■ le dit). Mesure : une tâche au titre court tient sur 2 lignes (ligne de 90 à 110 px), une tâche au titre long de 3 lignes sur 5 (136 à 155 px) au lieu de 5 à 7 ; aucun débordement horizontal.
- **Total d'objectif** : « (1 h 38 · 1/3 faites) » n'est affiché qu'une fois par objectif et par écran (sur la première tâche liée dessinée).
- **Pôle dans la liste « Lier à un objectif »** : pastille à la nuance du pôle (`TMT.poleColor`, composant existant) et nom du pôle sous l'intitulé ; la route renvoie `{ id, l, p, pn, pi }` (nom et rang du pôle).

## Réserves connues (hors lot ou à décider)
- **À valider par Émilien : renommage « Options » -> « Plus de réglages »** du repli existant de Réglages (Produits, Objectifs, Journal…). Il sert à garder UNE seule page « Options » (options du module, demandée par Gaspard) ; sans accord, on peut renommer la nouvelle page plutôt que l'ancien repli.
- La fiche d'un employé parti garde `ci` (date de lecture de l'information) ; à purger si Émilien le souhaite.
- `/api/goals/capture/badges` renvoie une entrée à zéro pour l'activité d'un employé de portée « - » : **déjà le cas sur `origin/staging`**, non lié à ce lot.
- L'export personnel est plafonné à 1000 lignes de temps (existant).

## Vérifications automatiques
`node --check` sur les `.js` touchés ; `management-test` 363 / 0, `management-chrono-test` 106 / 0, `management-rec-test` 70 / 0, `management-notif-test` OK (TZ=UTC et TZ=America/Toronto) ; `check-fiches` OK ; `server/db.js` : +8 lignes, fins de ligne CRLF intactes ; `node test/run-tests.js` : 303 passées / 58 échouées sur la branche contre 301 / 59 sur `origin/staging` : **aucun échec propre à la branche** (un test de date, `glisse-coherence`, a échoué une fois dans la suite et réussit seul ; `guard-integrity` et `garde-sources` échouent seulement sur la copie sans `.git`). Tests touchant le Chrono relancés seul à seul (refactor de `routes/timer.js`) : mêmes échecs que staging (`fonctionnel-chrono` « durée exacte = 7200 s », `fonctionnel-parcours`, `langue-bascule`, `fiabilite-basic`, `a11y-chrono-stats`).
