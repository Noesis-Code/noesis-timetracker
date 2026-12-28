# Checklist R1–R30, R46–R52, R57, F1–F5 : lot « Note sur une tâche ou un blocage »
Captures : `plan-*` (staging, sans notes) et `final-*` (390 et 360 px). Tout est coché ; la justification suit chaque règle (les défauts connus sont dans `LISEZMOI.md`).

- [x] R1 Une action principale par écran : « Ajouter une note » = écrire et envoyer ; la ligne « N notes » = lire.
- [x] R2 Au plus 7 éléments : fenêtre de saisie = titre, ✕, zone d'écriture avec son bouton d'envoi ; chaque note = auteur · date, texte, « Supprimer » (seulement les siennes).
- [x] R3 Aucun séparateur ajouté : cartes `entryCard` et lien `mgLink` existants.
- [x] R4 Aucune suppression de données d'autrui : on ne supprime que SA note (la Direction, par son rôle, toutes) ; « Note supprimée » est dit ; le journal garde la trace sans le texte.
- [x] R5 Mots courts et constants : « Ajouter une note », « N notes », « Supprimer », « Note ajoutée », « Note supprimée ».
- [x] R6 Espacements existants ; aucune règle CSS ajoutée ; aucun débordement horizontal (mesuré 390/390 et 360/360, liste dépliée et fenêtre de saisie).
- [x] R7 Boutons `mini` et fenêtre de menu ⋯ réutilisés tels quels ; hauteurs non remesurées dans ce lot.
- [x] R8 État vide : aucune ligne « 0 note » (la ligne n'apparaît qu'à partir d'une note) ; message clair à la limite de 20 notes.
- [x] R9 Aucune fonction retirée : les lignes du menu ⋯ (personne, heure prévue, verrou, visibilité, validation) sont inchangées pour la Direction et le Responsable autorisé.
- [x] R10 Captures avant/après à 390 et 360 px dans ce dossier (plan = staging).
- [x] R11 Palette violet cendré, jetons existants seulement.
- [x] R12 Aucune couleur nouvelle.
- [x] R13 ✕ de fermeture en haut à droite de la fenêtre de saisie (composant `cmpClose`).
- [x] R14 Verre existant (`cmpGlass`, `entryCard`), aucun fond plein nouveau.
- [x] R15 Non concerné : aucune ligne à flèche › ajoutée ; la ligne « N notes » porte la flèche de déroulement ▴ ▾.
- [x] R16 Non concerné : aucune couleur de pôle ou de secteur.
- [x] R17 Aucun verre fort nouveau.
- [x] R18 Barre des volets non touchée.
- [x] R19 Aucun accueil modifié : une ligne repliable sous les tâches qui ont des notes, un choix de plus dans le menu ⋯.
- [x] R20 Non concerné : aucune page de statistiques déplacée.
- [x] R21 Flèche de déroulement ▴ ▾ à droite du compte de notes, comme les autres lignes repliables.
- [x] R22 Non concerné : pas de liste à séparateurs ajoutée.
- [x] R23 Mêmes lignes, liens et cartes que le reste du module (incidents).
- [x] R24 Aucune confirmation ni verre fort ajouté ; la suppression d'une note se fait en un geste, annoncée par un message.
- [x] R25 Aucune nouvelle marque secondaire.
- [x] R26 Aucune fonction retirée côté contrôles.
- [x] R27 Mécanique existante réutilisée : zone d'écriture commune (`discussionComposer`) avec envoi dans la zone ; aucun éditeur nouveau.
- [x] R28 Aucune action destructrice sur des données d'autrui sans droit : serveur refuse (403) tout autre que l'auteur ou la Direction.
- [x] R29 Composants partagés réutilisés (fenêtre ⋯, `discussionComposer`, `entryCard`, `mgLink`, `mini`) ; aucun recopié.
- [x] R30 Plan = captures `plan-*` de staging, pas de maquette séparée validée (dit dans `LISEZMOI.md`) ; final-* conformes à la tâche 9 (texte seulement, photo non faite).
- [x] R46 Non concerné : aucun libellé à flèches ‹ ›.
- [x] R47 Non concerné : couleurs d'entreprise inchangées.
- [x] R48-R49 Retirées de la règle : sans objet.
- [x] R50 Non concerné : pas de bouton Enregistrer de pop-up ; l'envoi se fait par le bouton de la zone d'écriture.
- [x] R51 Non concerné : pas de liste `gl` ajoutée ; la dernière note d'une tâche est une carte seule.
- [x] R52 Aucun bouton inactif ajouté : « Envoyer » reste actif, une note vide ou trop longue est dite par un message (« Écrivez votre note », « Note trop longue (500 caractères au plus). »).
- [x] R57 Vouvoiement : « Votre note, visible par votre responsable et la direction… », « Écrivez votre note », « supprimez-en une avant d'en ajouter » ; aucune forme au tutoiement.
- [x] F1 Aucun onglet ajouté.
- [x] F2 Chaque fonction vit à un endroit : on écrit depuis le menu ⋯ de la tâche, on lit sous la tâche (et dans le détail du blocage pour la Direction).
- [x] F3 Non concerné : pas de produit annexe.
- [x] F4 Aucun réglage nouveau : aucune notification, aucune option.
- [x] F5 Un choix ajouté au menu ⋯, une ligne repliable sous la tâche ; aucune autre entrée.

Mesures (navigateur réel) : 31 vérifications, 0 échec ; défilement horizontal nul à 390 px et 360 px ; PNG 780×1688 (390 px) et 720×1600 (360 px) ; 0 erreur JavaScript de page.
