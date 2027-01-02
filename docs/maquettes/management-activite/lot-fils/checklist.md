# Checklist R1–R30, R46–R52, R57, F1–F5 : lot « Fils de messages »
Captures : `avant-*` (staging), `plan-*` (maquettes faites après le code, dit dans `LISEZMOI.md`), `final-eteint-*` (option éteinte, identique à staging sauf la page Options) et `final-*` (option allumée, 390 et 360 px). Tout est coché ; la justification suit chaque règle (les défauts connus sont dans `LISEZMOI.md`).

- [x] R1 Une action principale par écran : Options = activer ; fenêtre du fil = écrire ; page d'un incident = lire et régler (inchangée) ; ligne « Fil de messages » = ouvrir le fil.
- [x] R2 Au plus 7 éléments : fenêtre du fil = titre, ✕, information, liste des messages, zone d'écriture avec son envoi ; ligne de page d'incident = titre et nombre de messages.
- [x] R3 Aucun séparateur ajouté : listes `gl`, lignes `gr` et cartes `entryCard` existantes.
- [x] R4 Aucune suppression de données d'autrui : on ne supprime que son message (la Direction tous) ; la purge à 60 jours après la clôture est annoncée dans l'information ; rien n'est modifié en silence.
- [x] R5 Mots courts et constants : « Fil », « Écrire dans le fil », « Fil de messages », « Supprimer ».
- [x] R6 Espacements existants ; une seule règle CSS ajoutée (liste défilante du fil, 3 lignes) ; aucun débordement horizontal à 390 et 360 px (captures).
- [x] R7 Boutons `mini` et `cmpSend` réutilisés ; la fenêtre du fil est la fenêtre de la note (`mgModal`).
- [x] R8 État vide : « Aucun message pour l’instant. » ; pas de bloc « Fil » tant qu'aucun message n'existe.
- [x] R9 Aucune fonction retirée ; option éteinte = écrans identiques à staging au pixel (voir `LISEZMOI.md`, une minute d'horodatage près) sauf la page Options.
- [x] R10 Captures avant/après à 390 et 360 px dans ce dossier.
- [x] R11 Palette violet cendré, jetons existants seulement.
- [x] R12 Aucune couleur nouvelle.
- [x] R13 ✕ de fermeture en haut à droite de la fenêtre (`cmpClose`) et des pages.
- [x] R14 Verre existant (`cmpGlass`, `gl`), aucun fond plein nouveau.
- [x] R15 Lignes cliquables avec flèche › comme leurs voisines (ligne « Fil de messages », lignes de « Mes incidents »).
- [x] R16 Non concerné : aucune couleur de pôle ou de secteur.
- [x] R17 Aucun verre fort nouveau.
- [x] R18 Barre des volets non touchée.
- [x] R19 Aucun ajout aux accueils : le fil s'ouvre depuis le menu ⋯ de la tâche et la page de l'incident existants.
- [x] R20 Non concerné : aucune page de statistiques déplacée.
- [x] R21 Flèche › à droite des lignes d'action, comme le reste du module.
- [x] R22 Non concerné : pas de liste à séparateurs ajoutée.
- [x] R23 Mêmes lignes, cartes et fenêtres que le reste du module.
- [x] R24 Aucune confirmation ajoutée ; l'envoi est un geste direct annoncé (« Message envoyé »).
- [x] R25 Aucune nouvelle marque secondaire : l'auteur et l'heure réutilisent la ligne `small` de la note.
- [x] R26 Aucune fonction retirée côté contrôles (« Ajouter une note » devient « Écrire dans le fil » seulement quand l'option est allumée).
- [x] R27 Mécanique existante réutilisée (ops, note, fusion 409 inchangée, fenêtre de la note) ; aucun éditeur nouveau.
- [x] R28 Serveur : rôle, option, périmètre (assignée, co-assignés, chaîne, auteur de l'incident, Direction) et auteur du message vérifiés ; 403 pour Visionneur, hors périmètre, option éteinte ; testé (88 vérifications).
- [x] R29 Composants partagés réutilisés (`gl`/`gr`, `mini`, `mgModal`, `entryCard`, `cmpSend`, `discussionComposer`) ; aucun recopié.
- [x] R30 plan-* = maquettes faites après le code (dit franchement dans `LISEZMOI.md`), avant-* = staging, final-* conformes à la demande de Gaspard du 2 janv. 2027.
- [x] R46 Non concerné : aucun libellé à flèches ‹ ›.
- [x] R47 Non concerné : couleurs d'entreprise inchangées.
- [x] R48-R49 Retirées de la règle : sans objet.
- [x] R50 Non concerné : pas de bouton Enregistrer de pop-up ; le bouton d'envoi est DANS la zone d'écriture (règle produit). L'interrupteur de l'option s'applique directement.
- [x] R51 Listes `gl` : la dernière ligne n'a pas de séparateur (composant existant).
- [x] R52 Aucun bouton inactif ajouté ; un message vide donne un message d'aide (« Écrivez votre message »), le bouton ne se grise jamais.
- [x] R57 Vouvoiement : « Votre message, visible par… », « N’y écrivez aucun renseignement sensible », « Écrivez votre message », « Un nouveau message est arrivé dans un fil. » ; aucune forme au tutoiement. Texte légal à fournir.
- [x] F1 Aucun onglet ajouté.
- [x] F2 Chaque fonction vit à un endroit : activer dans Options, écrire depuis le menu ⋯ de la tâche ou la page de l'incident.
- [x] F3 Non concerné : pas de produit annexe.
- [x] F4 Un seul réglage nouveau (« Fils de messages »), éteint par défaut, demandé par Gaspard.
- [x] F5 Une ligne de menu, une ligne de page d'incident, une fenêtre ; aucune autre entrée.

Mesures (navigateur réel) : PNG 780×1688 (390 px) et 720×1688 (360 px) ; écrans capturés sans débordement horizontal visible.
