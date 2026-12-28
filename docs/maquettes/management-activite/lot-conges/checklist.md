# Lot Demande de congé : checklist R1–R30, R46–R52, R57, F1–F5 (docs/regles/regles-rangement.md)
Plan = accueils de l'Acteur et du Responsable de staging, sans ligne de congé (`LISEZMOI.md`). Captures du plan : `plan-*` ; finales : `final-*` (390 et 360 px). Tout est coché ; la justification suit chaque règle (les défauts connus sont dans `LISEZMOI.md`).

- [x] R1 Une action principale par écran : « Demander un congé » = choisir des dates et envoyer ; « Demandes de congé » = accepter ou refuser.
- [x] R2 Au plus 7 éléments : formulaire = 2 dates + motif + envoi, puis la liste « Mes demandes » ; page de décision = une carte par demande, 2 boutons.
- [x] R3 Aucun séparateur ajouté : listes de verre existantes (`gl`, `gr`), cartes `entryCard`.
- [x] R4 Aucune suppression de données de l'utilisateur ; « Annuler » ne vaut que pour sa propre demande en attente ; refuser une demande acceptée est une décision du responsable, annoncée au demandeur.
- [x] R5 Mots courts et constants : « Demander un congé », « Premier jour », « Dernier jour », « Mes demandes », « En attente », « Acceptée », « Refusée », « Accepter », « Refuser », « Annuler ».
- [x] R6 Espacements existants ; aucune règle CSS ajoutée ; aucun débordement horizontal (mesuré 390/390 et 360/360). Champs de dates pleine largeur (corrigé : libellé au-dessus, 44 px, date complète, icône claire).
- [x] R7 Boutons `mini` et lignes `gr` du module réutilisés tels quels ; hauteurs de lignes 44 px non remesurées dans ce lot ; champs de date natifs.
- [x] R8 États vides écrits : « Aucune demande pour l'instant. », « Aucune demande en attente. » ; la ligne « Demandes de congé (N) » n'apparaît que s'il y en a.
- [x] R9 Aucune fonction retirée : `abs.set` (absence à la main) et ses boutons sont inchangés.
- [x] R10 Captures avant/après à 390 et 360 px dans ce dossier (plan = staging).
- [x] R11 Palette violet cendré, jetons existants seulement.
- [x] R12 Aucune couleur nouvelle : En attente = orange, Acceptée = vert, Refusée = rouge, comme les étiquettes d'état du module.
- [x] R13 ✕ de fermeture en haut à droite des deux pages (composant `head`).
- [x] R14 Verre existant (`gl`, `gr`, `entryCard`), aucun fond plein nouveau.
- [x] R15 Flèche › existante sur « Demander un congé » et « Demandes de congé (N) ».
- [x] R16 Non concerné : aucune couleur de pôle ou de secteur.
- [x] R17 Aucun verre fort nouveau.
- [x] R18 Barre des volets non touchée.
- [x] R19 Accueils : une ligne ajoutée à l'accueil de l'Acteur et du Responsable, une à celui de la Direction (seulement s'il y a des demandes) ; rien d'autre n'est déplacé.
- [x] R20 Non concerné : aucune page de statistiques déplacée.
- [x] R21 Flèche de déroulement à droite des lignes ouvrables.
- [x] R22 Séparateur pleine largeur entre les lignes, comme les autres listes.
- [x] R23 Mêmes lignes, flèches et liens que le reste du module.
- [x] R24 Aucune confirmation ni verre fort ajouté ; le refus ouvre une zone de motif facultatif avec « Retour ».
- [x] R25 Aucune nouvelle marque secondaire.
- [x] R26 Aucune fonction retirée côté contrôles.
- [x] R27 Mécanique existante réutilisée : zone d'écriture commune avec envoi dans la zone, étiquettes d'état, boutons `mini` ; aucun éditeur nouveau.
- [x] R28 Aucune action destructrice sur des données d'autrui : annuler = sa propre demande en attente ; la purge au-delà de 200 demandes ne retire que les plus anciennes décidées.
- [x] R29 Composants partagés réutilisés (`head`, `gl`, `gr`, `bt`, `entryCard`, `mgIn`, `lblSt`, `mini`) ; aucun recopié.
- [x] R30 Plan = captures `plan-*` de staging, pas de maquette séparée validée (dit dans `LISEZMOI.md`) ; final-* conformes à la tâche 7.
- [x] R46 Non concerné : aucun libellé à flèches ‹ ›.
- [x] R47 Non concerné : couleurs d'entreprise inchangées.
- [x] R48-R49 Retirées de la règle : sans objet.
- [x] R50 Non concerné : pas de bouton Enregistrer de pop-up ; l'envoi se fait par le bouton de la zone d'écriture commune (règle « bouton d'envoi DANS la zone »).
- [x] R51 Dernière ligne de chaque liste sans trait (listes `gl` existantes).
- [x] R52 Aucun bouton inactif ajouté : « Envoyer » reste actif, les dates manquantes ou inversées sont dites par un message (« Choisissez les deux dates », « Le dernier jour précède le premier »).
- [x] R57 Vouvoiement : « Votre demande est transmise à votre responsable, ou à la direction », « Choisissez vos dates », « Votre demande de congé a été acceptée. », « Une demande de congé attend votre décision. » ; aucune forme au tutoiement (fr et en).
- [x] F1 Aucun onglet ajouté.
- [x] F2 Chaque fonction vit à un endroit : la demande se fait depuis l'accueil de l'employé, la décision depuis l'accueil du responsable ou de la Direction ; l'absence se lit où elle se lisait déjà (fiche, accueil de l'Acteur).
- [x] F3 Non concerné : pas de produit annexe.
- [x] F4 Aucun réglage nouveau : pas de réglage de notification « Congé », les réglages généraux de la personne s'appliquent.
- [x] F5 Une ligne ajoutée par accueil et deux pages ; aucune autre entrée.

Mesures (navigateur réel) : 42 vérifications, 0 échec ; défilement horizontal nul à 390 px et 360 px ; PNG 780×1688 (390 px) et 720×1600 (360 px) ; 0 erreur JavaScript de page.
