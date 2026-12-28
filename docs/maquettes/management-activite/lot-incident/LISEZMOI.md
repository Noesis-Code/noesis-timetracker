# Management : lot « Signaler un incident » (28 déc. 2026)
Branche `claude/team-incident`. Fiche : `docs/fonctionnalites/management.md` (section « Incidents signalés »). Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant, staging) et `final-<écran>-390|360.png` (après).

## Demande (tâche 4 du chantier Team, citée telle quelle depuis `docs/fonctionnalites/CHANTIER-TEAM.md`)
« **4. Signaler un incident depuis l'accueil de l'employé** (aujourd'hui « Bientôt »).
Fini quand : un Acteur ou un Responsable saisit un message, lié ou non à une de ses tâches ; l'incident apparaît dans le Rapport du jour, suit l'escalade et les notifications existantes, peut être marqué réglé et entre au journal. Visionneur : refusé. »

Décision de Gaspard du 24 déc. 2026 : **incidents : la Direction seulement** (l'auteur voit seulement les siens ; ni son responsable ni ses collègues).

## Plan (R30), honnêtement
Pas de maquette séparée validée pour le formulaire. Le plan = les captures `plan-*` de `origin/staging` : l'accueil de l'Acteur avec la ligne **« Signaler un incident, donner un avis — Bientôt »** (inerte), l'accueil du Responsable (sans la ligne) et le Rapport du jour de la Direction. La maquette du dossier et des messages de Gaspard (écran « Employé : envoyer un message ») **n'a pas encore reçu de réponse** : ce lot ne fait que le type **Incident**, ni avis, ni suggestion, ni messagerie. Le formulaire réutilise la zone d'écriture commune (`.composerBubble` + `.cmpSend`) et les lignes de liste existantes.

## Contenu du lot
- Ligne « Signaler un incident / Écrire à la direction » (ou « N incident(s) en cours ») sur l'accueil de l'Acteur et du Responsable ; absente pour le Visionneur. Page : menu facultatif « Tâche concernée » (ses tâches seulement), message de 1 à 1 000 caractères, envoi dans la zone d'écriture, bandeau « Incident signalé à la direction. », liste « Mes incidents » (Ouvert / Réglé).
- Rapport du jour (Direction) : les incidents ouverts s'ajoutent à la section Incidents (« Signalé par X · date »), cliquables ; détail avec « Marquer réglé » / « Rouvrir ». Export CSV et PDF : section « Incident signalé ».
- Serveur : ops `incident.add`, `incident.done`, `incident.reopen` ; auteur, date et statut posés par le serveur ; journal sans recopier le message ; `INC` jamais écrit par le document complet de la Direction.
- Notification : la Direction est prévenue (« Un incident a été signalé. », sans contenu ni nom) selon le réglage existant « Incident escaladé » ; un rappel après le délai d'escalade du niveau Direction (2 h par défaut).

## Vérifications faites (navigateur réel, Chromium, 390 et 360 px, base temporaire, 36 contrôles, tous réussis)
Comptes de test : Direction (Emilien), deux Acteurs (fiches Julie et Léa), un Responsable (Marc), un Visionneur (Vincent), reliés par de vraies invitations (jeton créé par la Direction, accepté par chaque compte).
1. Acteur : ligne présente, formulaire, tâche liée, envoi → bandeau + « Mes incidents (1) » Ouvert ; message avec retour à la ligne conservé ; tâche d'un collègue 403, message vide 400, 1 001 caractères 400 ; auteur/statut/date envoyés par le client ignorés.
2. Responsable : idem ; Visionneur : pas de ligne, API 403.
3. Direction : l'incident est au Rapport du jour (« Signalé par Julie Lambert »), dans le CSV (section « Incident signalé », auteur, message, tâche liée) et dans la vue imprimable du PDF ; détail, « Marquer réglé » (statut, date, auteur, entrée au journal), « Rouvrir » ; un Acteur et un Responsable reçoivent 403 sur « réglé ».
4. Isolation : un Acteur ne voit pas ceux d'un autre ; le Responsable ne voit pas ceux de son équipe ; le Visionneur reçoit une liste vide ; la Direction les voit tous.
5. Notifications (fonction `onChange` avec envoi simulé, base copiée) : voir les limites ci-dessous.
6. Document périmé : PUT de la Direction avec une version ancienne → 409, l'incident ajouté entre-temps survit ; PUT à jour mais sans `INC` → les incidents survivent.
7. Aucune erreur JavaScript de page.
Tests : `node test/management-test.js` 286 réussis, 0 échec ; `test/management-notif-test.js` OK ; `check-fiches` OK ; suite complète : 305 réussies, 49 échecs sur la branche contre 303 et 51 sur `origin/staging` extrait (ac48269) : **aucun échec propre à la branche** (mêmes 96 lignes de détail d'échec, dont `innerhtml-statique`, `limites-caracteres`, `composants-garde` ; `E(NET.error)` existe déjà sur staging).

## Limites et défauts relevés (non corrigés)
- **Aucune notification par défaut** : dans un document neuf, `NOTIF.on` est vide, donc « Incident escaladé » = Non pour la Direction ; l'ajout d'un incident n'envoie rien (0 envoi) tant que la Direction n'a pas mis « Oui » (Réglages › Notifications). Même comportement que les autres notifications d'escalade. Avec « Oui » : 1 envoi à la Direction, texte générique, sans le message ni le nom. Le rappel suit le même réglage.
- **Un rappel par incident**, pas un seul rappel groupé : 4 incidents ouverts depuis plus de 2 h = 4 notifications (une seule fois chacun, rien au balayage suivant).
- **Un incident réglé disparaît du Rapport du jour** (seuls les ouverts y figurent) et la Direction n'a pas d'autre liste des réglés (seulement le journal, sans le message) : « Rouvrir » n'est atteignable que depuis la page de détail déjà ouverte. À décider avec Gaspard.
- Le libellé de l'ancienne ligne « Signaler un incident, donner un avis » est devenu « Signaler un incident » : l'avis n'a plus d'entrée tant que son lot n'est pas fait.
- La zone d'écriture montre la poignée de redimensionnement du navigateur (coin bas droit), non retirée.
- Le titre « Rapport du jour » passe sur deux lignes à 360 px (bouton « Exporter » du lot précédent).
- Le Visionneur voit une réponse 403 de `GET /api/management?activityId=…` dans le réseau (déjà vue sur staging, sans lien avec ce lot).
- Le push réel n'a pas été envoyé (aucune clé VAPID ici) : le contenu est vérifié dans `push.js` et par l'envoi simulé.
