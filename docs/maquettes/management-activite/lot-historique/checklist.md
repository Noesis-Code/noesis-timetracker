# Lot Rapport du jour : historique, checklist R1–R30, R46–R52, R57, F1–F5 (docs/regles/regles-rangement.md)
Plan = Rapport du jour actuel de staging, sans ligne d'historique (`LISEZMOI.md`). Captures du plan : `plan-*` ; finales : `final-*` (390 et 360 px). Tout est coché ; la justification suit chaque règle.

- [x] R1 Une action principale par écran : Rapport du jour = lire ; liste = ouvrir un jour ; détail = lire.
- [x] R2 Au plus 7 éléments : une ligne ajoutée au Rapport ; la liste est un seul groupe de 30 lignes, le détail 9 compteurs et une liste de titres (lecture seule, aucune action).
- [x] R3 Aucun séparateur ajouté : listes de verre existantes (`gl`, `gr`).
- [x] R4 Aucune suppression ni action destructrice : tout est en lecture seule (le seul écrit est le serveur).
- [x] R5 Mots courts et constants : « Historique (30 jours) », « Faites », « Non faites », « À faire », « À valider », « Bloquées », « En retard », « Incidents », « Exporter ».
- [x] R6 Espacements existants (8/12/16/24 px) : aucune règle CSS ajoutée ; aucun débordement (390/390 et 360/360 mesurés).
- [x] R7 Lignes et liens du module (`gr`, `.mgLink`) réutilisés tels quels ; hauteurs 44 px et texte non remesurés dans ce lot.
- [x] R8 État vide écrit : « Aucun jour enregistré pour l'instant. Le rapport est conservé chaque jour à l'heure du résumé. » ; détail d'un jour disparu : « Ce jour n'est plus dans l'historique. » ; « Aucune tâche non réalisée. ».
- [x] R9 Aucune fonction retirée : le Rapport du jour et son export CSV/PDF sont inchangés.
- [x] R10 Captures avant/après à 390 et 360 px dans ce dossier (plan = staging).
- [x] R11 Palette violet cendré, jetons existants seulement.
- [x] R12 Aucune couleur nouvelle : la pastille d'incident est `var(--danger)`, comme celles du Rapport.
- [x] R13 ✕ de fermeture en haut à droite de la liste et du détail (composant `head`).
- [x] R14 Verre existant (`gl`, `gr`), aucun fond plein nouveau.
- [x] R15 Flèche › existante sur la ligne du Rapport et sur chaque jour.
- [x] R16 Non concerné : aucune couleur de pôle ou de secteur.
- [x] R17 Aucun verre fort nouveau.
- [x] R18 Barre des volets non touchée.
- [x] R19 Accueil non touché ; une seule ligne ajoutée, en tête du Rapport du jour (Direction seulement).
- [x] R20 Non concerné : aucune page de statistiques déplacée.
- [x] R21 Flèche de déroulement à droite de chaque ligne.
- [x] R22 Séparateur pleine largeur entre les lignes, comme les autres listes.
- [x] R23 Mêmes lignes, flèches et liens que le reste du module.
- [x] R24 Aucune confirmation ni verre fort ajouté.
- [x] R25 Aucune nouvelle marque secondaire.
- [x] R26 Aucune fonction retirée côté contrôles.
- [x] R27 Aucun éditeur nouveau : lecture seule (vérifié : aucun champ de saisie dans le détail).
- [x] R28 Aucune action destructrice ; la purge des jours au-delà de 30 est automatique et sans perte d'autre donnée.
- [x] R29 Composants partagés réutilisés (`head`, `gl`, `gr`, `bt`, `.dotc`, `.mgLink`) ; aucun recopié.
- [x] R30 Plan = captures `plan-*` de staging, pas de maquette séparée validée (dit dans LISEZMOI) ; final-* conformes à la tâche 6.
- [x] R46 Non concerné : aucun libellé à flèches ‹ ›.
- [x] R47 Non concerné : couleurs d'entreprise inchangées.
- [x] R48-R49 Retirées de la règle : sans objet.
- [x] R50 Non concerné : aucun formulaire, aucun champ.
- [x] R51 Dernière ligne de chaque liste sans trait.
- [x] R52 Aucun bouton inactif ajouté ; « Exporter » n'apparaît que lorsqu'il y a des jours (état vide : absent, vérifié).
- [x] R57 Vouvoiement : « Aucun jour enregistré pour l'instant. Le rapport est conservé chaque jour à l'heure du résumé. », aucune forme au tutoiement ; texte du résumé inchangé.
- [x] F1 Aucun onglet ajouté.
- [x] F2 Chaque fonction vit à un endroit : l'historique se lit au Rapport du jour ; le résumé se règle dans « Notifications par rôle ».
- [x] F3 Non concerné : pas de produit annexe.
- [x] F4 Aucun réglage nouveau : l'heure du résumé et son interrupteur existent déjà (lot D).
- [x] F5 Une ligne ajoutée au Rapport et deux pages de lecture ; aucune autre entrée ; rien d'autre n'est déplacé.

Mesures (navigateur réel) : liste = 30 lignes (27 déc. → 28 nov.), 8 pastilles d'incident ; défilement horizontal nul à 390 px (390/390) et 360 px (360/360) ; PNG 780×1688 (390 px) et 720×1600 (360 px) ; CSV 32 lignes × 11 colonnes ; 0 erreur JavaScript de page.
