# Management : lot « Rapport du jour » (27 déc. 2026)
Branche `claude/management-rapport`. Fiche : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant) et `final-<écran>-390|360.png` (après). Les pages longues ont trois prises : haut (sans suffixe), `-milieu-` et `-bas-`.

## Demande de Gaspard (citée telle quelle, 27 déc. 2026)
« Rapport du jour je veux : les incidents (peux cliquer dessus pour avoir les détails) ; les tâches réalisées et les tâches non réalisées ; les tâches non affiliées ; les problèmes (blocage, panne, ...) ; les retards, les avances »

## Contenu du lot
La page « Rapport du jour » (accueil → ligne « Rapport du jour ») passe en cinq sections, chacune avec son compteur et une ligne discrète « Aucun… » si elle est vide :
1. **Incidents** : tâches bloquées dont le délai d’escalade est atteint ; chaque ligne ouvre une page de détail (site, personne, durée, niveau actuel et suivant, message, historique du journal). Direction seulement : un Responsable voit « Les incidents escaladés sont suivis par la direction. ».
2. **Réalisées / non réalisées** : « X faites / Y non faites », puis deux listes.
3. **Non affiliées** : tâches ouvertes sans personne ; touchées (Direction, ou Responsable avec le droit Réassigner), elles mènent à la page Assigner.
4. **Problèmes** : blocages et pannes non escaladés, avec le motif tel que saisi ; touchés, ils ouvrent le même détail.
5. **Retards et avances** : tâches en retard au-dessus du seuil ; l’avance n’est pas calculable.

## Plan (R30), honnêtement
Pas de nouvelle maquette séparée : le plan = les captures `plan-*` de la page actuelle de `origin/staging` (ancienne page, tâches groupées Faites / En cours / À valider / En retard / Bloquées), avec les mêmes données de test que le final. Écrans sans plan : le détail d’un incident (`incident-direction`, `probleme-direction`), page nouvelle absente de staging.
- Données de test (cinq sections remplies) : 11 tâches sur deux sites, 2 faites, 2 sans personne, 1 bloquée « Panne du four… » (non escaladée), 2 incidents (blocages de 30 h et 6 h, escalade du groupe active, délai de 4 h dépassé), 2 en retard.
- Vues : Direction (tout), Responsable (Marc, son site seulement), Acteur (Julie : l’accueil de l’Acteur n’a pas la ligne « Rapport du jour », sa vue est sa liste de tâches, `accueil-acteur`). Comptes reliés par invitation réelle (API) puis acceptation par un second compte.

## Limites et défauts relevés (non corrigés, aucun code touché par ce rapport)
- **Avance** : sans heure ou échéance prévue sur les tâches, l’avance ne peut pas être calculée ; la page le dit (« Aucune avance à signaler : les tâches n’ont pas d’heure prévue… »). Aucun champ n’a été ajouté.
- Un texte comme « en retard de 5 h » peut laisser « h » seul sur la ligne suivante à 390 px (`final-rapport-direction-bas-390.png`) : sans gêne de lecture, nombre et unité séparés.
- Comme sur les autres pages défilantes, la barre des volets flottante (« + » et avatar) recouvre le contenu qui passe dessous (comportement existant, le contenu reste atteignable en défilant).
- Aucun débordement horizontal, aucun texte coupé, aucun chevauchement de texte mesuré ou vu aux deux largeurs ; aucune erreur de page dans le navigateur.
