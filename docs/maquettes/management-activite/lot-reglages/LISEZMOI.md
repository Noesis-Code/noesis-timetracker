# Management : lot « Réglages et accueil » (24 déc. 2026)
Branche `claude/management-vide-purge`. Fiche fonctionnelle : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures finales : `final-*-390.png` et `final-*-360.png`.

## Contenu du lot
- Réglages du module (vocabulaire et postes, formation, journal, notifications, escalade, seuils), état vide utilisable.
- Bouton « Communauté » retiré du module ; incident escaladé retiré des réglages de l'accueil.
- Accueil : pôles et secteurs de l'activité à la place de « Entreprises » ; tuiles cliquables ; ligne « Rapport du jour » ; réglages en haut à droite du module.
- Nettoyage : règles CSS mortes de l'ancienne pilule « Management » supprimées de `public/css/management.css`.

## Plan (R30), honnêtement
Il n'y a pas de nouvelle maquette séparée. Le plan visuel est la maquette interactive v9 (`public/js/management.js`, validée par Gaspard), telle qu'elle est sur `origin/staging` avant ce lot, plus ses directives écrites ci-dessous, citées telles quelles. Ses captures sont `plan-<écran>-390.png` et `plan-<écran>-360.png` (état « avant », données d'exemple de staging visibles, une activité allumée) ; les captures `final-*` (même suffixes) montrent le résultat et sont conformes au plan modifié par les directives.
- Écrans du plan capturés : accueil (`plan-accueil-donnees`), réglages, vocabulaire-postes, formation, notifications, escalade, seuils, journal, formulaire-poste.
- Non capturé : `plan-accueil-vide`. La maquette v9 n'a pas d'état vide (elle affiche toujours ses données d'exemple) ; l'état vide est une nouveauté du lot, sans plan antérieur.
- `plan-formulaire-poste` : sur la maquette v9, « + poste » n'ouvre pas de formulaire (fenêtre « type de chaque activité » en fond de l'app puis message « Cet ajout se fera depuis les réglages dans une prochaine version ») ; l'éditeur de poste est une nouveauté du lot.
- Les écarts plan → final viennent des directives ci-dessous : plus de « Modèle de journée type », plus de bouton « Communauté », plus de ligne « Incident escaladé » sur l'accueil, pôles et secteurs à la place de « Entreprises », tuiles cliquables, ligne « Rapport du jour », réglages en haut à droite du module.

## Directives de Gaspard (citées telles quelles)
Messages de Gaspard dans la session du 24 déc. 2026.
1. « Je veux que tu enlève le parametrage de incidnet escaladé de la page d'accueil » (autre formulation du même jour : « Je veux qque tu enlève le parametrage de incidnet escaladé de la page d'accueil »)
2. « Je veux aussi que les responsable puisse remplir une feuille d'incident sur des emplyer et je veux que les employer puisse signaler un incident aussi et donné leurs avis ou des suggestions »
3. « les avis et suiggestion monte d'abord à leur responsable alors que les incident vont directement au directeur »
4. « Je ne veux pas Entreprise sur la page d'accueil lorsqu'une entreprise est déja sélectionné je veux les poles » (réponse : les pôles de l'activité)
5. « et les secteurs »
6. « Je veux pouvoir cliquer sur avancement et À traiter et Escaladé  et je veux un nouveau avec les messages des responsable ou salarie » (répété : « Je veux pouvoir cliquer sur avancement et À traiter et Escaladé »)
7. « je veux en dessous un moyen rapide de voir les rapport du jour sur les taches uniquement »
8. « réglage du module doit rester dans le module en haut à droite »
9. « modèle de journée type soit supprimé » (retire `doc.MOD`, `server/lib/management.js:30`, et la ligne « Modèle de journée type » des réglages)
10. « Je ne veux plus le bouton Communauté » (retire la pilule « Communauté » du module)
11. « Le responsable ne peux assigner des tache cas sont équipe »

## Tâche 2 du chantier d'Émilien (27 déc. 2026), citée telle quelle
« Bilan de fin de journée avec de vrais produits. Constat : les produits sont codés en dur (var PR dans public/js/management.js). Fini quand : la Direction ajoute, modifie et supprime produits et prix dans les réglages du module, enregistrés dans le document de l'activité et validés par le serveur ; aucun produit d'exemple ; état vide clair ; un bilan déjà envoyé garde son total même si un prix change. »
Réalisé : ligne « Produits et prix » dans Réglages du module (liste, ajout, modification, suppression avec confirmation), `doc.PROD`, bilan envoyé en copie figée. Détail : `docs/fonctionnalites/management.md`. À valider visuellement : page « Produits et prix » et écran de bilan vide, à 390 px et 360 px (captures non faites).
