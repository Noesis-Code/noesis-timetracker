# Mis de côté : choisir ses modules

**Décision d'Émilien, 8 déc. 2026** : plus de possibilité d'ajouter ou d'enlever des modules. Rien n'est supprimé. (Voir aussi `DECISIONS.md`, ligne « Modules ».)

## Ce qui disparaît de l'interface
- Création de compte : étape « Choisis tes modules » (`#onbModStep`, liste `#onbModulesList`).
- Réglages : section Modules (activer / désactiver).

## Où est le code (gardé)
- Client : `public/app.js` (`TMT.modules.mountChoice`, ligne 1831), module `TMT.modules`.
- Serveur : `server/lib/modules.js` (`defaults()`), `server/routes/profile.js` (`/profile/:id/modules`, ligne 765).
- Base : colonnes `modules`, `modulesChosen` de `users`.

## Réactiver plus tard
Remettre l'étape à la création et la section dans Réglages ; les valeurs existantes sont conservées.

## À décider avec Émilien
- Quels modules tout nouveau compte reçoit sans choix (aujourd'hui : `defaults()` côté serveur).
- Les volets actuels restent-ils tous visibles ?
- Que devient le « + » de la barre des volets (ajout d'un module) ?
