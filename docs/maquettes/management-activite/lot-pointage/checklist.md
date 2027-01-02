# Checklist R1–R30, R46–R52, R57, F1–F5 : lot « Pointage Arrivée/Départ »
Captures : `avant-*` (staging), `plan-*` (maquettes faites après le code, dit dans `LISEZMOI.md`), `final-eteint-*` (option éteinte, identique à staging sauf la page Options) et `final-*` (option allumée, 390 et 360 px). Tout est coché ; la justification suit chaque règle (les défauts connus sont dans `LISEZMOI.md`).

- [x] R1 Une action principale par écran : Options = activer ; carte Pointage = un bouton Arrivée / Départ ; Rapport = lire les présents ; page de correction = corriger.
- [x] R2 Au plus 7 éléments : carte Pointage = titre, détail, un bouton ; fenêtre d'information = titre, ✕, texte, un bouton ; page de correction = 2 heures, un motif, l'envoi.
- [x] R3 Aucun séparateur ajouté : listes `gl` et lignes `gr` existantes.
- [x] R4 Aucune suppression de données d'autrui : une correction conserve l'avant, l'après, l'auteur, la date et le motif ; la purge à 12 mois est annoncée dans l'information.
- [x] R5 Mots courts et constants : « Pointage », « Arrivée », « Départ », « Présents », « Corriger un pointage ».
- [x] R6 Espacements existants ; aucune règle CSS ajoutée ; aucun débordement horizontal à 390 et 360 px (mesuré).
- [x] R7 Boutons `mini` réutilisés (Arrivée, Départ, ⋯) ; le formulaire de correction réutilise `entryCard`, `mgIn`, le composeur de `conge` ; hauteurs non remesurées.
- [x] R8 États vides : « Aucun pointage aujourd’hui. », « Aucune semaine à afficher. », « Pas encore pointé(e) aujourd’hui ».
- [x] R9 Aucune fonction retirée ; l'option éteinte ne change aucun écran (pixels identiques, voir `LISEZMOI.md`).
- [x] R10 Captures avant/après à 390 et 360 px dans ce dossier.
- [x] R11 Palette violet cendré, jetons existants seulement.
- [x] R12 Aucune couleur nouvelle (Départ actif = `mini on` existant).
- [x] R13 ✕ de fermeture en haut à droite de la fenêtre (`cmpClose`) et des pages (Options, Rapport, Correction).
- [x] R14 Verre existant (`cmpGlass`, `gl`), aucun fond plein nouveau.
- [x] R15 Lignes cliquables avec flèche › comme leurs voisines (ligne « Options » de Réglages, bouton de la fenêtre d'information).
- [x] R16 Non concerné : aucune couleur de pôle ou de secteur.
- [x] R17 Aucun verre fort nouveau.
- [x] R18 Barre des volets non touchée.
- [x] R19 Un seul ajout aux accueils : la carte Pointage, présente seulement option allumée ; aucune autre entrée.
- [x] R20 Non concerné : aucune page de statistiques déplacée.
- [x] R21 Flèche › à droite des lignes d'action, comme le reste du module.
- [x] R22 Non concerné : pas de liste à séparateurs ajoutée.
- [x] R23 Mêmes lignes, cartes et fenêtres que le reste du module.
- [x] R24 Aucune confirmation ajoutée ; un pointage est un geste direct annoncé (« Arrivée enregistrée », « Départ enregistré ») ; la correction exige un motif.
- [x] R25 Aucune nouvelle marque secondaire : le détail réutilise la ligne `small` de `gr`.
- [x] R26 Aucune fonction retirée côté contrôles.
- [x] R27 Mécanique existante réutilisée (ops, fusion 409, page en pile, composeur du congé) ; aucun éditeur nouveau.
- [x] R28 Serveur : droits, option, Team, fiche, périmètre et responsable direct vérifiés ; 403 pour Visionneur, Direction sans fiche, responsable hors équipe ; testé.
- [x] R29 Composants partagés réutilisés (`gl`/`gr`, `mini`, `mgModal`, `entryCard`, `cmpSend`, `head`, `bt`) ; aucun recopié.
- [x] R30 plan-* = maquettes faites après le code (dit franchement dans `LISEZMOI.md`), avant-* = staging, final-* conformes à la demande de Gaspard du 2 janv. 2027.
- [x] R46 Non concerné : aucun libellé à flèches ‹ ›.
- [x] R47 Non concerné : couleurs d'entreprise inchangées.
- [x] R48-R49 Retirées de la règle : sans objet.
- [x] R50 Non concerné : pas de bouton Enregistrer de pop-up ; le bouton d'envoi de la correction est DANS la zone d'écriture (règle produit), comme « Demander un congé ». L'interrupteur de l'option s'applique directement.
- [x] R51 Listes `gl` : la dernière ligne n'a pas de séparateur (composant existant).
- [x] R52 Aucun bouton inactif ajouté : la carte Pointage est absente (et non grisée) quand l'option est éteinte ; le bouton d'envoi ne se grise jamais (un message dit ce qui manque).
- [x] R57 Vouvoiement : « Votre arrivée et votre départ sont enregistrés… », « Lisez d’abord l’information… », « Vous êtes déjà pointé(e)… », « Indiquez le motif… » ; aucune forme au tutoiement. Texte légal à fournir.
- [x] F1 Aucun onglet ajouté.
- [x] F2 Chaque fonction vit à un endroit : activer dans Options, pointer sur l'accueil, lire et corriger dans le Rapport du jour.
- [x] F3 Non concerné : pas de produit annexe.
- [x] F4 Un seul réglage nouveau (« Pointage Arrivée/Départ »), éteint par défaut, demandé par Gaspard.
- [x] F5 Un bouton, une section du rapport, une page de correction ; aucune autre entrée.

Mesures (navigateur réel) : PNG 780×1688 (390 px) et 720×1688 (360 px) ; 0 erreur JavaScript de page ; scrollWidth = largeur de la fenêtre sur tous les écrans.
