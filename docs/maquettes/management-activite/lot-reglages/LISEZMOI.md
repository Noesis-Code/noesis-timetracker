# Management : lot « Réglages et accueil » (24 déc. 2026)
Branche `claude/management-vide-purge`. Fiche fonctionnelle : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures finales : `final-*-390.png` et `final-*-360.png`.

## Contenu du lot
- Réglages du module (vocabulaire et postes, formation, journal, notifications, escalade, seuils), état vide utilisable.
- Bouton « Communauté » retiré du module ; incident escaladé retiré des réglages de l'accueil.
- Accueil : pôles et secteurs de l'activité à la place de « Entreprises » ; tuiles cliquables ; ligne « Rapport du jour » ; réglages en haut à droite du module.
- Nettoyage : règles CSS mortes de l'ancienne pilule « Management » supprimées de `public/css/management.css`.

## Plan (R30), honnêtement
Il n'y a pas de nouvelle maquette séparée. Le plan visuel est la maquette interactive v9 (`public/js/management.js`, validée par Gaspard) plus ses directives écrites ci-dessous, citées telles quelles. Les captures `final-*` sont conformes à ce plan.

## Directives de Gaspard (citées telles quelles)
1. « Je veux que tu enlève le parametrage de incidnet escaladé de la page d'accueil »
2. « Je veux aussi que les responsable puisse remplir une feuille d'incident sur des emplyer et je veux que les employer puisse signaler un incident aussi et donné leurs avis ou des suggestions »
3. « les avis et suiggestion monte d'abord à leur responsable alors que les incident vont directement au directeur »
4. « Je ne veux pas Entreprise sur la page d'accueil lorsqu'une entreprise est déja sélectionné je veux les poles » (réponse : les pôles de l'activité)
5. « et les secteurs »
6. « Je veux pouvoir cliquer sur avancement et À traiter et Escaladé  et je veux un nouveau avec les messages des responsable ou salarie »
7. « je veux en dessous un moyen rapide de voir les rapport du jour sur les taches uniquement »
8. « réglage du module doit rester dans le module en haut à droite »
