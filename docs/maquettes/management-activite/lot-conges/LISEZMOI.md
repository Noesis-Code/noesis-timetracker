# Management : lot « Demande de congé avec approbation » (29 déc. 2026)
Branche `claude/team-conges`. Fiche : `docs/fonctionnalites/management.md` (section « Demandes de congé avec approbation »). Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant, `origin/staging`, sans congés) et `final-<écran>-390|360.png` (après), 780×1688 et 720×1600 px (facteur 2), quantifiées (96 couleurs).

## Demande (tâche 7 du chantier Team, citée telle quelle depuis `docs/fonctionnalites/CHANTIER-TEAM.md`)
« **7. Demande de congé avec approbation.**
Constat : seule une absence peut être marquée (`abs.set`).
Fini quand : un employé demande des dates avec un motif, son responsable ou la Direction accepte ou refuse, les deux sont notifiés, une demande acceptée marque l'absence aux bonnes dates. »

## Plan (R30), honnêtement
Pas de maquette séparée validée pour ces formulaires. Le plan = les captures `plan-acteur-accueil-*` et `plan-responsable-accueil-*` de `origin/staging` : les accueils de l'employé et du responsable, sans ligne de congé. Les écrans ajoutés **réutilisent les composants existants** : `head`, `gl`, `gr` (listes de verre à flèche ›), `bt`, `entryCard`, les champs `mgIn`, la zone d'écriture commune (`discussionComposer`, envoi dans la zone), les boutons `mini`, l'étiquette d'état `lblSt` (En attente / Acceptée / Refusée). Aucune règle CSS nouvelle, aucun fichier CSS touché.

## Décisions de produit (à confirmer par Gaspard)
- **Motif facultatif** : la tâche dit « avec un motif » ; je l'ai rendu facultatif (200 caractères) pour ne pas forcer l'employé à justifier. Le motif du refus l'est aussi.
- **Absence calculée, jamais stockée** : une demande acceptée n'écrit rien dans `doc.ABS` ; la vue calcule `ABSC` (dernier jour du congé) pour les congés acceptés qui couvrent aujourd'hui (jour de Toronto). Refuser ou annuler retire donc les jours sans toucher aux absences posées à la main.
- **Qui décide** : la Direction, ou le **responsable direct** de la personne (`boss`, compte relié) ; jamais pour soi-même. Un Responsable qui demande est décidé par son propre responsable, sinon par la Direction. Un autre Responsable (hors équipe directe) ne voit pas la demande et reçoit 403. Visionneur : aucune demande, aucune décision.
- **Accepté puis refusé possible** : le responsable peut revenir sur une acceptation (les jours sont retirés, le demandeur est prévenu) ; une demande refusée ne se rouvre pas ; le demandeur annule tant que c'est en attente, la Direction à tout moment (sans notification).
- **Pas de réglage de notification « Congé »** : comme l'assignation, seuls les réglages généraux de la personne s'appliquent ; textes génériques (sans nom, date ni motif). À la demande : le responsable direct s'il a un compte relié, sinon la Direction ; à la décision : le demandeur.
- Pas de « Demander un congé » pour la Direction (elle n'a pas de fiche d'employé).

## Vérifications faites (navigateur réel, Chromium 390 et 360 px, serveur réel, base temporaire)
Comptes : Direction (compte entreprise), Marc (Responsable), Julie (Acteur, responsable direct Marc), Léa (Acteur du site Plateau, sous Sophie), Sophie (Responsable hors de l'équipe de Marc), Paul (Visionneur), reliés par de vraies invitations. 42 vérifications, 0 échec. Aujourd'hui = lundi 28 déc. 2026.
1. **Demande** : Julie choisit aujourd'hui → demain avec un motif, envoie : « Mes demandes (1) » En attente + Annuler. Sans dates, ou dernier jour avant le premier : refusé avec message, rien d'enregistré. Chevauchement (demain → après-demain) refusé. Dates invalides côté serveur (30 fév., texte, fin avant début, 61 jours, début trop ancien, date manquante) : 400, aucune demande ajoutée.
2. **Acceptation** : Marc voit « Demandes de congé (1) » (Julie seulement), accepte. Julie apparaît en congé aujourd'hui : accueil de l'Acteur (« Vous êtes marqué(e) absent(e) · en congé jusqu'au 29 déc. 2026 »), fiche vue par le Responsable et par la Direction (« absent(e) · en congé jusqu'au … »). `ABS` reste vide, `ABSC.p2` = demain.
3. **Droits** : la Direction voit les 3 demandes (Julie, Léa, Marc) ; Marc voit Julie et la sienne, pas Léa ; Sophie voit Léa seulement ; Visionneur aucune. Décisions refusées (403) : Sophie pour Julie, Marc pour Léa et pour lui-même, Visionneur, Acteurs. Demande du Visionneur : 403.
4. **Refus d'une demande acceptée** : la Direction refuse avec motif, Julie n'est plus absente, l'absence posée à la main pour Hugo (`abs.set`) reste intacte ; une refusée ne se rouvre pas (400). Julie voit « Refusée · refus : Période chargée ».
5. **Annulation** : seconde demande en attente créée sans motif, annulée par l'Acteur : disparue, la refusée reste ; annuler une demande décidée ou celle d'un autre : refusé.
6. **Notifications (`planImmediate`, documents réels du serveur)** : demande de Julie → Marc seul, `congeAsk` ; demandeur sans responsable, ou responsable sans compte relié → la Direction ; acceptation et refus → Julie seule (`congeOk`, `congeNo`) ; aucun nom, date ni motif dans les textes ; l'auteur du changement n'est jamais prévenu.
7. **Document périmé** : PUT de la Direction sur version périmée → 409, toutes les demandes intactes ; PUT à jour qui tente d'écrire `CONG` (demande forgée) et `ABSC` → 200, `CONG` du serveur conservé, aucune demande forgée, `ABSC` recalculé par le serveur.
8. Aucune erreur JavaScript de page (Acteur, Responsable, Direction), aucun défilement horizontal à 390 et 360 px.
Tests : `node --check` sur chaque `.js` touché ; `test/management-test.js` 324 réussis ; `test/management-notif-test.js` OK sous `TZ=UTC` et `TZ=America/Toronto` ; `management-rec-test.js` 70 réussis ; `scripts/check-fiches.js` OK ; suite complète : 310 réussies, 46 échecs sur la branche contre 309 et 48 sur `origin/staging` extrait : **aucun échec propre à la branche** (les 46 échecs sont aussi ceux de staging ; staging en a 2 de plus : intégrité des fichiers et garde des sources, dues à l'extraction hors Git).

## Limites et défauts relevés
- **Champs de dates** (corrigé) : chaque champ est pleine largeur (44 px de haut, `color-scheme: dark` donc icône du calendrier claire), libellé au-dessus ; date complète visible (« 12/28/2026 ») et aucun débordement horizontal, mesurés à 390 et 360 px (captures `final-conge-formulaire-*` refaites). Le format affiché (mois/jour/année) est celui du navigateur.
- **Planning à cases** : la grille Planning n'est atteignable, dans l'interface réelle, ni depuis l'accueil de la Direction (liste des pôles) ni depuis celui du Responsable (« Mon équipe ») ; son rendu de l'absence du jour (case « A ») utilise la même fonction `absOf` que la fiche et l'accueil, vérifiés, mais n'a pas de capture. Elle reste donc non vérifiée visuellement ; la phrase de validation de la tâche 7 renvoie à la fiche de l'employé et à son accueil.
- **Pas de rappel** avant le début d'un congé accepté (non demandé).
- La Direction voit « Demandes de congé (N) » même pour des demandes qui relèvent d'un responsable relié ; elle peut décider à sa place (voulu).
