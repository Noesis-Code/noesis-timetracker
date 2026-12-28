# Management : lot « Note sur une tâche ou un blocage » (30 déc. 2026)
Branche `claude/team-notes`. Fiche : `docs/fonctionnalites/management.md` (section « Notes sur une tâche ou un blocage »). Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant, `origin/staging`, sans notes) et `final-<écran>-390|360.png` (après), 780×1688 et 720×1600 px (facteur 2), quantifiées (96 couleurs).

## Demande (tâche 9 du chantier Team, citée telle quelle depuis `docs/fonctionnalites/CHANTIER-TEAM.md`)
« **9. Note sur une tâche ou un blocage.**
Fini quand : l'employé ajoute une note visible par son responsable et la Direction.
Photo : réutiliser le stockage de pièces jointes existant seulement si aucun coût ni nouveau stockage n'est requis ; sinon s'arrêter. »

## Plan (R30), honnêtement
Pas de maquette séparée validée pour cet ajout. Le plan = les captures `plan-acteur-taches-*` (accueil de l'employé : ses tâches, sans menu ⋯ ni notes) et `plan-responsable-equipe-*` (fiche d'un employé vue par son responsable, sans notes) de `origin/staging`. L'ajout **réutilise les composants existants** : la fenêtre de menu ⋯ (`mgModal`, `cmpGlass`, ✕ `cmpClose`), la zone d'écriture commune (`discussionComposer`, bouton d'envoi dans la zone), la carte `entryCard mgMsg` (déjà celle des incidents), le lien `mgLink` et le bouton `mini`. Aucune règle CSS nouvelle, aucun fichier CSS touché.

## Photo : NON FAITE (arrêt prévu par la règle du chantier)
Le seul stockage de pièces jointes existant, `note_attachments`, est lié aux sessions du Chrono (image en data URL dans la base SQLite). Le réutiliser pour Management demanderait une nouvelle table et du volume disque, donc un coût : la règle de la tâche dit de s'arrêter. Rien n'a été codé pour la photo. **Décision à prendre par Émilien** si la photo est voulue (stockage, taille, durée de conservation, Loi 25).

## Contenu du lot (texte seulement)
- **Stockage** : `doc.NOTES = { idTâche: [{ id, who, txt, at, n? }] }`, comme `INC` (incidents) et non `T[].notes` : le PUT de la Direction ne touche jamais aux notes (le serveur reprend les siennes, `management-merge.js` aussi), alors qu'un champ dans la tâche aurait été écrasé par un brouillon périmé ou une tâche réécrite. 20 notes au plus par tâche, texte de 1 à 500 caractères. Aucune nouvelle table, aucun volume disque.
- **Qui écrit** : l'Acteur sur SES tâches (ou co-assignées), le Responsable dans son équipe ou son site, la Direction partout. Visionneur et compte sans fiche : 403. Une tâche bloquée accepte une note (c'est le « blocage » de la demande).
- **Qui lit** : l'auteur, son ou ses responsables (chaîne `boss`) et la Direction. Un co-assigné ne voit pas les notes des autres Acteurs ; le Visionneur n'en reçoit aucune ; une note n'est jamais envoyée pour une tâche que le rôle ne voit pas.
- **Qui supprime** : l'auteur, la Direction. Ni un collègue, ni le Responsable.
- **Client** : menu ⋯ d'une tâche → « Ajouter une note » (un Acteur sans droit de réassigner n'y voit que cette ligne) ; ligne repliable « N notes » sous la tâche ; auteur · date · texte échappé ; « Supprimer » sur ses notes. Visible aussi dans le détail d'un blocage et d'un incident lié (Direction).
- **Aucune nouvelle notification** (décision de périmètre : la tâche ne la demande pas). Journal signé par le serveur, sans le texte de la note. Export Loi 25 du salarié : `managementFiche.notes` (les siennes seulement).

## Décisions de produit (à confirmer par Gaspard)
- Les notes sont **sans notification** ; le responsable les lit en ouvrant la fiche de l'employé ou la tâche.
- **Limite de 20 notes** par tâche (message : « Cette tâche a déjà 20 notes : supprimez-en une avant d'en ajouter. ») et **500 caractères** (le champ s'arrête à 500, le serveur refuse 501).
- Les notes d'une tâche supprimée ou d'un ancien employé sont conservées côté employeur (« Ancien employé »).

## Vérifications faites (navigateur réel, Chromium 390 et 360 px, serveur réel sur base temporaire)
Comptes : Direction (compte entreprise), Julie (Acteur), Léa (Acteur co-assignée à la même tâche), Marc (Responsable, boss de Julie), Paul (Responsable d'un autre site), Vic (Visionneur), reliés par de vraies invitations. 31 vérifications, 0 échec.
1. **Ajout** : Julie ouvre ⋯ sur sa tâche → « Ajouter une note » → écrit, envoie par la flèche de la zone d'écriture ; la ligne « 1 note ▴ » s'affiche dépliée, se replie et se déplie.
2. **Visibilité** : Marc et la Direction voient la note ; Léa (co-assignée) voit la tâche mais pas la note ; Paul (hors équipe) aucune ; Vic aucune et son écriture est refusée (403).
3. **Blocage** : note sur la tâche bloquée « Réparer le four » visible dans le détail du blocage (Direction) et dans le détail de l'incident signalé lié à cette tâche.
4. **Bornes** : texte vide → « Écrivez votre note » ; 501 caractères (limite du champ levée à la main) → « Note trop longue (500 caractères au plus). » ; 21e note → message ci-dessus ; rien d'enregistré dans les trois cas.
5. **Suppression** : Léa et Marc refusés (403) sur la note de Julie ; Julie supprime la sienne depuis l'interface (« Note supprimée ») ; la Direction supprime celle de Julie.
6. **Concurrence** : un PUT périmé de la Direction → 409 ; après fusion, un PUT qui injecte `NOTES` est accepté mais les notes injectées sont ignorées et les vraies survivent.
7. **Menu ⋯ d'un Acteur sans droit de réassigner** : une seule ligne, « Ajouter une note » ; le Visionneur n'a ni ⋯ ni note.
8. **Échappement** : une note contenant `<b>URGENT</b> <img onerror=…> &amp;` s'affiche comme texte ; aucun script exécuté.
9. **Erreurs JavaScript de page** : 0.
Mesures : défilement horizontal nul à 390 et 360 px (liste dépliée et fenêtre de saisie) ; flèche d'envoi à l'intérieur de la zone d'écriture.

## Défauts visuels connus (non corrigés, non bloquants)
- Les dates des notes (« 28 déc. · 17:06 ») suivent le fuseau du navigateur alors que l'« Historique » du blocage affiche l'heure de Toronto (« 12 h 06 ») : même écart que les incidents existants (`incWhen`).
- La carte de la tâche bloquée dans la fiche vue par le Responsable (« Répondre / Réassigner ») n'affiche pas la ligne « N notes » ; la note se lit dans le détail du blocage de la Direction et sous la tâche de l'employé.
- À 360 px, le titre de la fenêtre de saisie (« Note sur « Commande de farine » ») passe à la ligne et laisse le guillemet fermant seul.
- Le champ de saisie est en 15 px (composant commun existant) : sur iPhone, le navigateur peut agrandir la page à la prise de focus (inchangé depuis les autres zones d'écriture du module).
- Après l'envoi, le message « Note ajoutée » recouvre brièvement le bas de la liste (visible sur `final-acteur-note-depliee-*`).

## Vérifications automatiques
`node --check` sur les 5 `.js` touchés ; `node test/management-test.js` 355 / 0 échec ; `node test/management-notif-test.js` OK ; `node scripts/check-fiches.js` OK ; `node test/run-tests.js` : 313 passées, 46 échouées sur la branche contre 311 / 48 sur `origin/staging` : **aucun échec propre à la branche** (les 46 sont tous présents sur staging, dont `composants-garde` : `--sep` dans trois CSS non touchés).
