# Management : lot « Croix, incidents escaladés, pôles » (25 déc. 2026)
Branche `claude/management-croix`. Fiche : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant) et `final-<écran>-390|360.png` (après).

## Trois demandes de Gaspard (citées telles quelles, 25 déc. 2026)
1. « Enleve la croix en haut à droite » : la croix ✕ « quitter » est retirée de l'en-tête de l'accueil du module (vue « Tous » et vue d'une activité). Les ✕ des pages de détail (retour) sont conservées (R13 : fermeture d'un plein écran).
2. « Quand je clique sur le rectangle escalade je veux voir l'incident pas les parametre » : la tuile « Escaladé » de l'accueil ouvre la nouvelle page « Incidents escaladés » (tâches bloquées dont le délai d'escalade est atteint, avec site, personne, durée et niveau). Les réglages de l'escalade restent accessibles par « Réglages › ».
3. « Je veux voir les tâches réalisées ou non dans les pôles et je veux que sur la page d'accueil il y ait le nombre de tâches faites par pôle » : chaque pôle de l'accueil affiche « X / Y faites » (tâches réelles de l'app, `GET /api/activities/:id/goals/tasks/overview`) ; toucher un pôle ouvre la page du pôle (Faites / À faire, secteur en sous-texte).

## Plan (R30), honnêtement
Pas de maquette séparée : le plan = l'état de `origin/staging` avant le lot, avec les mêmes données de test (module : une entreprise avec tâches ; app : pôles Production, Vente, Administration et 7 tâches dont 3 cochées).
- Demande 1 : `accueil-une-activite`, `accueil-plusieurs-tous`, `accueil-plusieurs-activite` (en-tête, avec/sans croix) ; `detail` (page Avancement, ✕ conservée).
- Demande 2 : plan `tuile-escalade` = la tuile menait aux réglages de l'escalade ; final `tuile-escalade` (un incident) et `tuile-escalade-vide` (aucun incident ; sans plan, page nouvelle).
- Demande 3 : `accueil-poles` (plan : pôles sans compteur ; final : compteurs) ; `page-pole` sans plan (page nouvelle, absente de staging).
- Défaut visuel mineur relevé (non corrigé, aucun code touché) : sur la page Incidents, le lien d'en-tête « Réglages › » et le lien du bas « Réglages de l'escalade › » mènent au même endroit (doublon) ; à 360 px le titre passe sur deux lignes sans gêne. L'en-tête de l'accueil, réduit à « Réglages du module › » ou à la puce d'activité, n'est ni vide ni chevauché.
