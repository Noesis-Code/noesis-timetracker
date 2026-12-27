# Management : lot « Ouverture depuis une notification et fiche d’employé seulement » (27 déc. 2026)
Branche `claude/management-notifclient`. Fiche : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant, `origin/staging`) et `final-<écran>-390|360.png` (après, la branche), 2x, 390×844 et 360×800.

## Contenu du lot (petit lot, aucun nouvel écran, aucun CSS)
Il referme deux limites connues des lots D (rappels) et C (rôles réels) :
- **Lot D** : l’adresse `/?notif=management&activityId=N` des notifications n’était pas reconnue par l’app. Elle l’est : `openTabFromNotification` ouvre le volet Team sur l’activité N si le module y est allumé pour la personne (`TMT.management.openActivity`) ; activité inconnue ou module éteint : l’app s’ouvre normalement, sans erreur.
- **Lot C** : un employé relié (portée « - ») voyait encore l’activité dans le sélecteur du chrono. `GET /api/activities` renvoie `ficheSeule` ; le client la retire de `TMT.getActivitiesCache()` (chrono, objectifs, stats, communauté) ; Team lit `TMT.getAllActivities()`. La Direction ne change pas.

## Plan (R30), honnêtement
- Le plan du sélecteur du chrono = `plan-chrono-employe-*` (`origin/staging`, mêmes données) : l’employé relié y voit « Boulangerie Rive ». Le final montre qu’elle a disparu de la liste.
- **Il n’y a pas de plan visuel pour l’ouverture depuis une notification** : c’est un comportement, pas un écran. `final-team-notification-*` montre le volet Team existant tel qu’il s’ouvre (vue de l’employé : « Mes tâches du jour »). Sur staging la même adresse ne change rien (reste sur le Chrono), d’où l’absence de `plan-team-notification-*`. Aucune maquette séparée.

## Captures et mise en place
Base temporaire (dev-seed) ; activité « Boulangerie Rive » avec Management allumé ; Alex relié à la fiche « Julie » par un lien d’invitation accepté par l’API (portée « - »). Captures du compte d’Alex. Le volet Team de `final-team-notification-*` est ouvert par le message `NOTIFICATION_CLICK` du service worker (app déjà ouverte).

## Limites et défauts relevés (non corrigés dans ce lot)
- **Ouverture à froid (app fermée, `/?notif=…` dans l’adresse)** : en Chromium sans service worker actif, l’app retombe sur le Chrono. Cause : l’adresse est nettoyée tout de suite (`history.replaceState`), puis `modules.js#openFirstTab` (réponse des modules) rouvre le premier volet, car sa garde `location.search` ne voit plus `notif=`. Même résultat avec `?notif=community` : défaut existant, pas propre à ce lot. L’ouverture « à chaud » (clic sur la notification app ouverte) fonctionne.
- **Objectifs** : `GET /api/objectifs/structure` (serveur) renvoie encore l’activité en fiche seule ; la bulle « Boulangerie Rive » apparaît donc dans l’arbre des objectifs de l’employé. Chrono, Stats et Communauté : absente.
- Les écrans qui relisent `/api/activities` eux-mêmes (`aujourdhui.js`, `objectifs-temps.js`, `scenarios.js`, préchargement hors ligne) ne filtrent pas `ficheSeule`.
- Aucun débordement horizontal vu aux deux largeurs ; aucune erreur de page.
