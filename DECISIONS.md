# DÉCISIONS EN VIGUEUR — TimeTracker (Noèsis)

**À lire EN PREMIER, avant CLAUDE.md, les règles de design et toute proposition.** Une ligne par décision d'Émilien, datée. Une décision plus récente annule l'ancienne (« annule : … »). En cas de conflit avec un autre document, ce fichier gagne. Chaque décision se note ICI dans le tour même où Émilien la donne.

## Mis de côté — ne jamais mentionner ni proposer
- **Trade Tracker** : RÉINTÉGRÉ le 22 déc. 2026 sur ordre d'Émilien. Gaspard peut développer Trade (module indépendant de Capital, dont « Trade 2 ») sur staging, sans autre accord. Annule la mise de côté du 7 déc. 2026.

- **Compte Entreprise** et **choix des modules** (ajouter/enlever) : mis de côté le 8 déc. 2026 pour simplifier ; interface retirée seulement quand Émilien le demande, code gardé. Fiches : `docs/produit/mis-de-cote/`.

## Volets et barre (7 déc. 2026)
- Chrono = 2 pages seulement : Chrono | Statistiques (Feuille de temps + Répartition). Plus de 3e page « activités partagées », plus de graphique dans le Chrono.
- Volet **Graphique** (remplace Bilan) : y vit le graphique « Arbre dans le temps ». Il s'affiche aussi avec le Chrono seul (courbe du temps travaillé) ; il propose moins d'options quand la Feuille de route n'est pas activée.
- Feuille de route et Tâches : deux volets séparés.
- Barre des volets : repliée au repos, seul le « + » en verre fort, **à gauche**. Le toucher déplie la barre (effet des couleurs d'activité) ; choisir un volet la replie. Tâches sélectionné : la barre « Nouvelle tâche » prend la place. Feuille de route sélectionné : bouton « Modifier » pleine largeur, cadre pointillé gris + texte violet, vert liquide au clic.
- Haut de l'écran : plus de barre noire ; le contenu défile sous l'heure ; profil à gauche et réglages à droite flottants ; les contrôles interactifs restent sous la zone de sécurité ; dégradé noir discret pour la lisibilité de l'heure.
- Fenêtres du bas **autorisées** (exception à « aucune fenêtre du bas », R56) : paramètres du graphique et détail d'une activité du Chrono. Titre centré, ✕ officiel `.cmpClose` en haut à droite, sans poignée, fond `.cmpGlass`.
- Modules : en réflexion (peut-on activer/désactiver ?). Piste en discussion : cœur fixe Chrono/Tâches/Graphique ; Feuille de route et Communauté au choix. **Pas décidé, ne pas coder.**

## Graphique (7 déc. 2026)
- Équation : résultat = temps × rendement ; rendement = mesure ÷ heure ; efficacité = rendement réel ÷ visé. Le temps est un bloc séparé (heures/semaine, jours travaillés, pauses/vacances).
- Seulement **4 mesures** : Devise, Personnes, Volume, Taux. Les variables de « Simulation boucle » sont rangées DANS une mesure. La mesure se relie à l'objectif, pas à la description. Pas de choix période/variable.
- Mode **cumulatif par défaut, toujours** : courbes empilées qui ne se croisent jamais, halo propre en bas. Option **Comparer** (scénarios d'une même sélection) : courbes libres, sans remplissage.
- Aucun cadre autour du graphique. Anciennes barres de la chronologie des objectifs supprimées.
- Choix de l'activité : même menu « Où » que la création de tâches. ✕ de fermeture = composant officiel.
- « Marché » = données publiques externes, jamais les autres utilisateurs.

## Méthode de travail
- **Refonte par fonction (8 déc. 2026)** : `docs/produit/00-index.md` route chaque message vers sa fiche (design, 01 compte et connexion, etc.). Relire la fiche EN ENTIER à chaque message, jamais survoler ; fiche de plus de 40 lignes = prévenir Émilien et la découper (`node scripts/check-fiches.js`). Un écart au design : le signaler, attendre le oui, coder ; la nouveauté entre dans `design.md` seulement après sa validation du rendu.
- Visuel nouveau : maquette sur localhost d'abord, puis le oui d'Émilien (R30) ; quand il dit « code sur staging », coder sans redemander.
- Réponses courtes (2–4 lignes), recommandation d'abord, une phrase « Règle proposée : … » à la fin. Questions de discussion en prose, pas de menus à choix quand il veut juste discuter.
- Ne faire QUE ce qui est demandé ; ne rien ajouter, ne rien mentionner d'autre. Lister toute suppression avant de la faire.
- Un agent qui touche `public/` lit R1–R56 en entier et joint la checklist ; le rapport dit ce qui est vérifié ET non vérifié.
