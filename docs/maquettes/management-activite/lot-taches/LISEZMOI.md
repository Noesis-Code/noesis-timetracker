# Management : lot E « Tâches partagées et heure prévue » (27 déc. 2026)
Branche `claude/management-taches`. Fiche : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant, `origin/staging`) et `final-<écran>-390|360.png` (après, la branche), 2x, 390×844 et 360×800.

## Demande de Gaspard
Sa liste de priorités du 24 déc. : « Équipe et groupes, Rôles réels, Tâches partagées, Invitations et rappels, Salaire, dossier du salarié » (il reste ici « Tâches partagées »). Et sa demande du 27 déc. : « les retards, les avances ».

## Contenu du lot
- **Tâches partagées (`co`)** : une tâche garde son responsable (`who`) et peut s’ouvrir à d’autres personnes (jusqu’à 10). Affichage « Julie + 1 » dans la ligne de la tâche. Chaque co-responsable la voit et peut la cocher ; la validation et la réassignation ne changent pas.
- **Heure prévue (`due`)** : champ d’heure facultatif dans le menu ⋯ de la tâche. À la complétion, le serveur calcule l’avance (`aheadH`) si la tâche est terminée avant l’heure prévue.
- **Menu ⋯** : « Ajouter une personne », « Retirer <nom> », « Heure prévue : hh:mm (changer) » (modale avec champ d’heure et « Retirer l’heure prévue »). Ouvert aussi au Responsable ayant le droit « Réassigner » (avant : Direction seulement).
- **Rapport du jour** : « Retards et avances » ; retard calculé à partir de l’heure prévue quand elle existe, nouvelle sous-section « En avance ».
- Notifications (lot D) : les co-assignés sont prévenus comme le responsable.

## Plan (R30), honnêtement
Le plan = les captures `plan-*` de `origin/staging` avant le lot, avec exactement les mêmes données de test que le final (les champs `co`, `due` et `aheadH` y sont sans effet). Elles montrent donc ce qui change : pas de « Julie + 1 », menu à trois entrées, « Aucune avance à signaler… ». Il n’y avait **pas de plan antérieur** pour le menu ⋯ avec « Ajouter une personne » / « Retirer » / « Heure prévue » ni pour la modale d’heure : ces écrans sont nouveaux, d’où l’absence de `plan-modale-heure-*` (le plan du menu est celui de staging, trois entrées). Aucune maquette séparée n’a été faite.

## Captures et mise en place
- Données (deux bases temporaires, mêmes données) : 7 tâches sur deux sites ; « Ranger la vitrine » = Julie + Léa, en retard de 3 h, heure prévue il y a 3 h ; 2 tâches terminées en avance (1,5 h et 1 h) ; une tâche sans personne ; une à valider. Comptes reliés (Julie = Alex, Marc = Sam, Léa = Jamie) en posant `P[].uid` et l’appartenance à l’activité dans la base temporaire.
- Écrans : `liste-taches` (Rapport du jour : Réalisées et Non réalisées avec « Julie + 1 »), `menu-options` (menu ⋯, Direction), `modale-heure` (final seulement), `rapport-retards` (Retards et avances), `acteur-co` / `acteur-co-bas` (accueil de Léa, co-assignée, vue Acteur).
- Aucun débordement horizontal mesuré aux deux largeurs ; aucune erreur de page.

## Limites et défauts relevés (non corrigés, aucun code touché par ce rapport)
- **Heure à deux formats** : le champ d’heure natif de la modale suit la langue du navigateur (« 01:55 PM » sous Chrome en anglais), alors que le menu affiche « 13:55 ». Sous un navigateur français, les deux sont en 24 h.
- **Décimale** : « en avance de 1.5 h » (point) alors que le français attend « 1,5 h » (`final-rapport-retards-*`).
- Dans « Retards et avances », la ligne d’une tâche partagée n’indique que le responsable (« Julie Lambert »), pas « + 1 » ; la liste Non réalisées le fait.
- La vue Acteur d’un co-assigné montre la tâche partagée sans mention des autres personnes (`final-acteur-co-390.png`).
- Un texte peut renvoyer « h » seul à la ligne à 390 px (« en avance de / 1 h »), sans gêne de lecture.
- La barre des volets flottante (« + » et avatar) recouvre le contenu qui passe dessous (comportement existant, le contenu reste atteignable en défilant).
- Aucun texte coupé ni chevauchement de texte vu sur les captures finales, hormis ce recouvrement existant.
