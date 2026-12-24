# Management : lot 2 « Équipe et groupes » (24 déc. 2026)
Branche `claude/management-equipe`. Fiche fonctionnelle : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant) et `final-<écran>-390|360.png` (après).

## Contenu du lot
- Page « Équipe et groupes » (Réglages du module, et accueil vide) : créer, modifier, supprimer (avec confirmation) des entreprises, des sites rattachés à une entreprise et des employés (poste choisi parmi les Postes, site, responsable direct).
- Le responsable et la direction découlent de la hiérarchie (responsable direct), plus des noms de postes figés ; la hiérarchie ne peut pas boucler.
- Refus clairs : poste utilisé par une personne, entreprise ou site non vide, employé avec tâches en cours (« Départ de l’employé »).
- Validation serveur de l’organisation (`server/lib/management.js`, références existantes, pas de boucle). Aucun exemple : le module reste vide tant que l’utilisateur n’ajoute rien.

## Directive de Gaspard (citée telle quelle)
Message de Gaspard dans la session du 24 déc. 2026 : « Équipe et groupes » parmi ses priorités. Ses réponses : « Équipe et groupes, Rôles réels, Tâches partagées, Invitations et rappels, Salaire, dossier du salarié ». Ce lot traite le premier ; les autres restent à faire (lots suivants).

## Plan (R30), honnêtement
Il n’y a pas de maquette séparée pour ce lot. Le plan = l’état de `origin/staging` avant le lot (lot 1 fusionné), capturé avec les mêmes données de test (une entreprise, deux sites, trois employés, une formation) : `plan-*`. Les `final-*` montrent la branche avec les mêmes données.
- Écrans avec plan : accueil vide (`accueil-vide`), accueil avec données (`accueil-donnees`), réglages, formation, aperçu Responsable (`apercu-responsable`), modification d’un poste (`poste-modifier`), suppression d’un poste utilisé (`refus-poste`).
- Plan : `refus-poste` montre la confirmation « Supprimer « Vendeuse » ? » : sur staging, un poste utilisé par une personne pouvait être supprimé ; le refus est nouveau. `formulaire-employe` du plan est l’écran « arrivée » de staging, absent depuis l’accueil avec ce jeu de données (non capturé, `arr:` introuvable) : pas de plan.
- Sans plan (nouveautés du lot, absentes de staging) : `equipe` (page Équipe et groupes), `formulaire-employe`, `formulaire-site`, `accueil-vide-formulaire` (ajout d’une entreprise depuis l’accueil vide).
- Les données de l’accueil montrent « Pôles : Chargement… » sur plan et final : la base de test n’a pas de pôles chargés pour cette activité, ce n’est pas une régression du lot.
