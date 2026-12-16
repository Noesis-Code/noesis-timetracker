# Module Management : checklist R1–R30 (docs/regles/regles-rangement.md)
Captures 390 et 360 px dans ce dossier : groupe, accueil entreprise (390), fiche site, planning, réglages. [x] = respecté ; [ ] = non respecté, avec la raison.

- [x] R1 Une action principale par écran : un seul bouton violet (`btn-primary`) ; le reste en bouton discret ou en lien.
- [ ] R2 Au plus 7 éléments : les listes de tâches et d'équipe dépassent 7 (contenu de données) ; les menus sont regroupés par blocs titrés et l'accueil replie « À traiter » après 3 lignes.
- [x] R3 Blocs séparés par de l'espace (24 px) et ordre d'usage, le plus fréquent en haut.
- [ ] R4 « Départ de l'employé » est en bas de la fiche mais en bouton discret, pas en rouge : à passer au rouge officiel avec confirmation.
- [x] R5 Mots courts et vocabulaire neutre (Site, Équipe, Planning, Objectifs), vouvoiement partout (R57).
- [ ] R6 Espacements : 8/12/16/24 px sauf quelques écarts de 4 px (grille du planning, colonnes de notifications).
- [ ] R7 Cibles ≥ 44 px (cellules du planning, pastilles `.mini` : 44 px) ; seule la lettre des cellules du planning est à 12 px (grille serrée à 360 px).
- [x] R8 Réglages avancés rangés dans « Réglages du module » ; aucune option par défaut affichée sur l'accueil.
- [x] R9 Rien d'ajouté sans équivalent retiré ailleurs : port fidèle de la maquette v9, décor de maquette retiré (cadre téléphone, sélecteurs, cadres orange).
- [x] R10 Capture 390 et 360 px jointes (nouveau module : pas d'état « avant »).
- [ ] R11 Palette : jetons de l'app partout ; seules les 4 couleurs de postes du planning (M, S, C et les points d'entreprise) sont des hexadécimaux, en données (voir R16).
- [x] R12 États : `--good-text` vert, `--partial` jaune, `--danger` rouge, rien d'autre (plus de #E08A69 ni #C2694A).
- [x] R13 ✕ en haut à droite via `.cmpClose` sur les pages ouvertes et les fenêtres.
- [x] R14 Verre : `.gl`, cartes, bandeau, fenêtre (`.cmpGlass`) utilisent les jetons de verre.
- [ ] R15 Une icône nouvelle : l'organigramme du bouton Management dans la barre des volets (aucun équivalent existant).
- [x] R16 Couleurs de sites et d'entreprises = couleurs de données (pastilles), validées par la maquette ; validées par l'échappement `C()`.
- [x] R17 Aucun verre fort ajouté : le bouton du volet réutilise `.tabBtn`.
- [x] R18 Volet Management réservé aux comptes entreprise ; entrée ajoutée à la barre des volets, retirable comme les autres.
- [x] R19 Sans objet (pas de section Activités).
- [x] R20 Sans objet (pas de statistiques de temps).
- [x] R21 Chevrons `›` à droite de la cellule, au même emplacement partout.
- [x] R22 Séparateurs pleine largeur (`.gr + .gr::before`, de bord à bord), aucun sous la dernière ligne.
- [ ] R23 Les pastilles `.mini` du module sont propres au module (Oui/Non, Visible, Verrouillé) : à rapprocher de `.cmpSeg` si Émilien le demande.
- [x] R24 Aucun verre fort ajouté ; éléments inactifs sans fond.
- [x] R25 Sans objet (pas de croix de retrait d'onglet).
- [x] R26 Fonction retirée, élément retiré : le sélecteur de secteur n'existe plus.
- [x] R27 Composants existants réutilisés : `.cmpClose`, `.cmpSubTabs`, `.cmpSeg`, `.cmpAdd`, `.tasksPopRow`.
- [ ] R28 Les confirmations (verrouiller un site, départ d'un employé) utilisent la fenêtre de choix du module, pas `TMT.ui.confirm` : à migrer.
- [ ] R29 Nouveaux composants locaux (`.gl/.gr`, `.stats`, `.mini`) à mutualiser dans `composants.css` si le module est adopté.
- [x] R30 Captures prises avant livraison (ce dossier) ; module neuf, rien à comparer.

Autres : R38 (pas de titre de module) respecté, la page de réglages s'intitule « Réglages du module ». Planning : les couleurs M/S/C sont maintenant dans `management.css` (classes `.mgCell.cM/cS/cC`), plus dans le JS ; rendu identique.
