# docs/ — où est quoi

Tout nouveau document va dans le sous-dossier de son sujet et est listé ici.

## Refonte par fonction (8 déc. 2026)
- `docs/produit/00-index.md` : routeur des fiches courtes (design, 01 compte et connexion, `mis-de-cote/`). À lire avec `DECISIONS.md` avant tout travail.

- `docs/produit/capitale-fonctionnement.html` : carte du fonctionnement global de Capitale (flux, impacts, objectifs, besoins, limites, décisions à trancher), 20 déc. 2026
- `docs/produit/comptabilite-extraction.md` : conception de l'extraction de la Comptabilité hors du volet Capital (trois modules, type d'activité Perso/Salarié/Projet, inventaire, lots), 22 déc. 2026 ; lot 1 (type d'activité, volets séparés) codé
- `docs/produit/comptabilite-besoins.md` : besoins par type d'activité (Perso, Salarié, Projet) pour Capitale et la Comptabilité, 22 déc. 2026, aucun code
- `compta/` : `outils-cercle-2026-12-23.md` (écran Comptabilité : Outils en cercle, pilule Objectifs retirée), captures 390 et 360 px.
- `docs/produit/capitale-visuels/` : images du parcours Capitale appliqué au staging (index.html, 57 images 390 px, legendes.json), 22 déc. 2026
- `docs/produit/seed-gmo-demo.md` : profil de test « GMO Vins Spiritueux » rempli de données fictives sur staging (règles, contenu, relancer, retirer) ; captures et LISEZMOI dans `docs/produit/gmo-demo/`, 28 déc. 2026
- `docs/produit/copie-prod-vers-staging.md` : copie à sens unique prod → staging du compte d'Émilien (sauvegardes R2, prod gagne, exclusions de sécurité, variables, commandes), 23 déc. 2026
- `docs/produit/connexions-exterieures.md` (+ `-courtiers`, `-acces`, `-services`, `-comparatif`, `-meta`, `-meta-prix`, `-couche-commune`, `-couche-donnees`, maquette dans `connexions-visuels/`) : inventaire des connexions extérieures lu dans le code (Questrade, calendriers, connexion, IA/MCP, Stripe, push, courriel), constats de sécurité et Loi 25, 23 déc. 2026, aucun code
- `docs/produit/file-attente.md` + `.claude/agents/coordinateur-gaspard.md` : coordinateur de Gaspard (staging seulement, file d'attente par fichiers, garde `scripts/gaspard-garde.js`).

## Les 6 piliers (à la racine du dépôt, sauf le dernier)
- `CLAUDE.md` : fonctionnement du dépôt, cartographie, règles produit.
- `CHANTIERS.md` : missions des sept chantiers permanents.
- `BACKLOG.md` : file de travail tenue par le coordinateur.
- `SIMPLIFICATION.md` : principes de simplicité, journal des refus.
- `DESIGN.md` : lexique de design.
- `docs/compta/feuille-de-route.md` : feuille de route Comptabilité T01 à T18 (suivi coché, décisions réservées), 27 déc. 2026.
- `docs/regles/regles-rangement.md` : règles de design et de rangement.
- `docs/regles/graphique-regles-validees.md` : règles du Graphique validées par Émilien (axes, croix, courbes, légende, Paramètres), verrouillées par `test/graphique-regles-verrouillees-test.js`.
- `docs/objectifs/structure-validee-2026-11-12.md` : structure des objectifs validée par Émilien (cadre, types, temps, parcours) ; à lire avant tout code sur la création d'objectif, l'arbre, le Temps, le Chrono.

## Sous-dossiers
- `regles/` : règles de travail (`regles-rangement`, `brief-chantier`, `boucle-veille`, `modele-tache`, `intentions`) ; `efvp-horaire.md` (projet d'EFVP Loi 25 du module Horaire, à signer).
- `audits/` : audits, benchmarks, écarts de design, performance, fiabilité, sécurité, accessibilité, fuseaux, PWA.
- `audits/qualite-staging-2026-12-23.md` : audit de qualité de tous les modules de staging (23 déc. 2026) : arrêts, défauts par gravité, santé des tests, parcours 390/360 px ; synthèse : `produit/qualite-staging.md`.
- `audits/verification-navigateur-arbre.md` : vérification navigateur (Chrome + CDP) de l’arbre des objectifs : décalage de page, nombre de lignes, semaine courante (scripts `scripts/verif-*.js`).
- `audits/checklist-feuille-courriel.md` : checklist R1–R36 / F1–F5 de la feuille « Continuer avec » (courriel, code, mot de passe dans la même feuille, 10 déc. 2026), captures dans `audits/captures-feuille-courriel/`.
- `audits/checklist-connexion-code-courriel.md` : checklist R1–R30 / F1–F5 de la connexion par courriel + code (10 déc. 2026), captures dans `audits/captures-connexion-code/`.
- `audits/checklist-face-id.md`: checklist R1–R36 / F1–F5 de Face ID (clé d'accès WebAuthn) à la connexion (10 déc. 2026), captures dans `audits/face-id/`.
- `audits/checklist-consentement-profil.md` : checklist R1–R36 / F1–F5 du consentement Loi 25 par case cochée à l'étape « profil » (10 déc. 2026), captures dans `audits/captures-consentement-profil/`.
- `audits/checklist-mot-de-passe-feuille.md` : checklist R1–R57 / F1–F5 de l’étape « Créez votre mot de passe » obligatoire dans la feuille de connexion (10 déc. 2026), captures dans `audits/captures-mot-de-passe-feuille/`.
- `audits/checklist-etapes-arrivee.md` : checklist R1–R57 / F1–F5 des étapes d'arrivée (Profil, Détails, Mon IA, Activités) en pages plein écran, flèche retour et balayage (11 déc. 2026), captures dans `audits/captures-etapes-arrivee/`.
- `audits/checklist-verrou.md` : checklist R1–R57 / F1–F5 du mot de passe pour tous (Apple/Google compris), de l'écran de verrouillage (2 h, mot de passe ou Face ID) et de la route de déverrouillage ; captures dans `audits/captures-verrou/` (11 déc. 2026)
- `audits/checklist-algo-connexion.md` : checklist R1–R29 / F1–F5 de l'algorithme de connexion (preuve d'identification, session après le mot de passe, création en trois écrans) ; captures dans `audits/captures-algo-connexion/` (11 déc. 2026)
- `produit/algorithme-connexion.md` : le tableau de connexion d'Émilien en texte, source de vérité (séquences, routes, anciens clients)
- `audits/checklist-mdp-consentement.md` : checklist R1–R57 / F1–F5 du mot de passe allégé (10+, majuscule, minuscule, chiffre, symbole) et de la case de consentement dans la feuille (10 déc. 2026), captures dans `audits/captures-mdp-consentement/`.
- `audits/audit-design-20-nov-2026.md` : audit design du 20 nov. 2026 (écarts R6/R7/R29/R5/F2 trouvés, en suspens).
- `ia/` : `ia-appels.md`, document IA unique (appels, modèles, budget, échecs, coûts) ; `objectifs-durees.md`, base de durées des objectifs (date butoir proposée sans IA) ; `durees-taches.md`, durée d'une tâche (fourchette stockée, micro-étapes, plan en 3 phases) ; `rangement-taches.md`, rangement des tâches dans les objectifs (modèle, choix, apprentissage, consentement).
- `expansion/` : offre payante (accès, résiliation, courriels, Stripe, taxes, parcours commercial) ; `connecteur-ia-libre.md` (outils d'écriture du connecteur IA, gratuits) ; `lecture-organisation-ia-cadrage.md` (lecture anonyme de l'organisation IA, à trancher).
- `basic/` : offre gratuite (contrastes) ; `module-horaire.md` (module « Horaire » : horaires du personnel d'un restaurant, backend).
- `precision/` : génération et estimation des tâches, tri.
- `questions/` : `questions-emilien.md`, fichier unique des questions à Émilien.
- `journal/` : journaux de chantiers, bilans, relectures croisées, plan de semaine.
  - `journal/diagnostic-mesures-iphone.md` : mode diagnostic invisible (mesures de mise en page iPhone sur staging, `?diag=1`).
  - `journal/sauvegarde-modeles-exemples-retires-2026-12-29.json` : copie des 3 modèles d'exemple multi-niveaux retirés (Jacopo réduit, Casino, Noèsis + Jacopo).
- `simplifications/` : `propositions.md`, liste vivante unique des propositions de simplification (S1 à S15 et suivantes).
- `fonctionnalites/` : `patrimoine.md` (volet Capital : pages Comptes et actifs, Partager et Reçus), `comptabilite.md` (module Comptabilité, lot 1 : interrupteur par activité, journal, saisies, résultats), `management.md` (module Management : interrupteur par activité, pilule de l'onglet Communauté, « Tous », document par activité), `rendez-vous.md` (prise de rendez-vous, phase 1), `chantiers-planifies.md`, les 5 tâches planifiées qui font avancer les chantiers (rythme, exécution, rapports, rotation), `captures-chantiers.md` (une capture 390 px par chantier), `tiroir-taches.md` (tiroir des tâches mis de côté le 6 nov. 2026, code au repos dans `repos-tiroir/`).
- `fonctionnalites/CHANTIER-TEAM.md` : chantier Team (module Management) d'Émilien du 27 déc. 2026 : 9 tâches à exécuter dans l'ordre, règles et cas d'arrêt ; coché au fil des fusions.
- `maquettes/management-activite/lot-reglages/` : lot Réglages et accueil du module Management (LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures finales 390 et 360 px).
- `maquettes/management-activite/lot-equipe/` : lot 2 « Équipe et groupes » du module Management (LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan et finales 390 et 360 px).
- `maquettes/management-activite/lot-interface/` : lot C Management « Interface des rôles et des invitations » (LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, maquette validée `maquette.html`, captures plan et finales 390 et 360 px).
- `maquettes/management-activite/lot-croix/` : lot Management « Croix, incidents escaladés, pôles » (LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan et finales 390 et 360 px).
- `maquettes/management-activite/lot-rapport/` : lot Management « Rapport du jour » (LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan et finales 390 et 360 px : Direction, Responsable, Acteur, détail d'un incident).
- `maquettes/management-activite/lot-taches/` : lot Management E « Tâches partagées et heure prévue » (LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan (staging) et finales 390 et 360 px : liste « Julie + 1 », menu ⋯, heure prévue, retards et avances, vue Acteur co-assigné).
- `maquettes/management-activite/lot-export/` : lot Management « Exporter le Rapport du jour » (LISEZMOI avec extrait CSV, checklist R1–R30/R46–R52/R57/F1–F5, captures plan et finales 390 et 360 px : page, fenêtre d'export, aperçu PDF).
- `maquettes/management-activite/lot-incident/` : lot Management « Signaler un incident » (tâche 4 du chantier Team ; LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan (staging, ligne « Bientôt ») et finales 390 et 360 px : formulaire, Mes incidents, Rapport du jour, détail, réglé, export).
- `maquettes/management-activite/lot-recurrentes/` : lot Management « Tâches récurrentes et listes de contrôle » (tâche 5 du chantier Team ; LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan (staging, sans points) et finales 390 et 360 px : Réglages, état vide, formulaire, modèles, liste de l'Acteur avec points, Rapport du jour).
- `maquettes/management-activite/lot-historique/` : lot Management « Rapport du jour : envoi automatique et historique » (tâche 6 du chantier Team ; LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan (staging, sans historique) et finales 390 et 360 px : Rapport avec la ligne d'historique, liste des 30 jours, détail d'un jour, état vide).
- `maquettes/management-activite/lot-conges/` : lot Management « Demande de congé avec approbation » (tâche 7 du chantier Team ; LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan (staging, sans congés) et finales 390 et 360 px : accueils Acteur, Responsable et Direction, formulaire, demandes, décision et refus, absence du jour).
- `maquettes/management-activite/lot-liens/` : lot Management « Lier Team au Chrono et aux objectifs » (demande de Gaspard du 2 janv. 2027 ; LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan (staging, sans lien) et finales 390 et 360 px : page Options, menu ⋯ « Lier à un objectif », liste des objectifs, fenêtre d'information « à valider », tâche avec ▶/■ et temps, vues Direction et Responsable).
- `maquettes/management-activite/lot-pointage/` : lot Management « Pointage Arrivée/Départ » (étape 2, demande de Gaspard du 2 janv. 2027 ; LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures avant (staging), plan (maquettes a posteriori) et finales 390 et 360 px : page Options, accueil de l'employé, fenêtre d'information « à valider », Présents du Rapport du jour, correction).
- `maquettes/management-activite/lot-notes/` : lot Management « Note sur une tâche ou un blocage » (tâche 9 du chantier Team, texte seulement, photo non faite ; LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan (staging, sans notes) et finales 390 et 360 px : menu ⋯ de l'Acteur, saisie, ligne « N notes » repliée et dépliée, limite de 20 notes, équipe du Responsable, détail d'un blocage et d'un incident lié pour la Direction).
- `maquettes/management-activite/lot-bilan/` : lot Management « Produits et prix du bilan de fin de journée » (LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan (staging, produits d’exemple) et finales 390 et 360 px).
- `maquettes/management-activite/lot-notifclient/` : lot Management « ouverture depuis une notification et fiche d’employé seulement » (LISEZMOI, checklist R1–R30/R46–R52/R57/F1–F5, captures plan (staging) et finales 390 et 360 px : sélecteur du chrono de l’employé avant/après, volet Team ouvert depuis le lien).
- [ia/strategie-modele.md](ia/strategie-modele.md) : stratégie d'une catégorie en modèle modulable (six familles, règles signal/seuil/action, défauts Noèsis, héritage, ce qui est actif).
- `img/`, `maquettes/` : images et maquettes (dont `maquettes/comptabilite.html`, module Comptabilité, maquette complète de Gaspard dont seul le lot 1 est codé ; captures `img/compta-lot1-compare-*.png` = maquette contre app).
- [legal/propositions-comptes-entreprise-2026-10-30.md](legal/propositions-comptes-entreprise-2026-10-30.md) : propositions de mise à jour des CGU et de la politique pour les comptes entreprise (à faire relire par un juriste)
- [legal/adresses-publiques.md](legal/adresses-publiques.md) : adresses web publiques de la politique, des CGU et des mentions légales (App Store, Google Play), générées sans dupliquer le texte
- [legal/renommage-noesis-2026-11-01.md](legal/renommage-noesis-2026-11-01.md) : le nom du produit est « Noèsis » seul depuis le 1er novembre 2026, sans changement de fond
- [legal/audit-conformite-2026-10-30.md](legal/audit-conformite-2026-10-30.md) : audit des documents légaux contre le code (corrigé, à faire par Émilien, limites)
- [objectifs/cas-de-figure-objectifs.md](objectifs/cas-de-figure-objectifs.md) : dossier des cas de figure du module Objectifs (cas, comportement attendu, état réel du code, priorités des correctifs)
- [objectifs/parametres-objectif.md](objectifs/parametres-objectif.md) : inventaire court des paramètres d’un objectif (existant, défaut, placement visible ou Avancé), à valider par Émilien
- [objectifs/navigation-arbre.md](objectifs/navigation-arbre.md) : règle unique de navigation de l’arbre (niveaux, entrée = toucher, sortie = flèche, aucune entrée cachée).
- [objectifs/heures-et-taches.md](objectifs/heures-et-taches.md) : la capacité de tâches d'une personne = sa part des heures des objectifs en cours (source unique, repli, ajustement du temps)
- [objectifs/retard.md](objectifs/retard.md) : retard d'un objectif de période (un test, un message : report silencieux sur la période suivante, seuil de 20 %, état « retard », définitions choisies, lot 1 sans interface)
- [objectifs/scenarios-retard.md](objectifs/scenarios-retard.md) : Compte B de test (staging) : cinq activités S1 à S5, une par scénario de la règle de retard, données calculées par rapport au jour de création, ce que Gaspard fait et voit
- [membres/appartenance-par-categorie.md](membres/appartenance-par-categorie.md) : modèle d'appartenance d'un membre à une catégorie (activité, pôle, secteur), routes (formes JSON), portée par endpoint, règles des activités partagées (objectifs, tâches), endroits du client qui créent des tâches.
- [mobile/coques-sans-achat.md](mobile/coques-sans-achat.md) : coques iOS/Android sans aucun élément d'achat d'Expansion (détection, éléments retirés, refus serveur, points non vérifiés)
- [mobile/testflight-staging.md](mobile/testflight-staging.md) : TestFlight lié à staging (identifiant `.staging`, fiche et icône séparées, étapes Apple d'Émilien, limites)
- `connecteurs/` : guide pour connecter chaque connecteur (`guide-connexion.md` : index et modèle commun ; `questrade.md` ; une fiche par connecteur ajoutée au branchement réel).
- `trade/` : Trade Tracker (connexion, délais, intégration) ; `trade2-socle.md` (module Trade 2, socle serveur) ; `trade2-ui1-checklist.md` et `captures/ui1-*.png` (lot 4, interface 1 : checklist R1 à R57, captures 390 et 360 px) ; `trade2-ui2-checklist.md` et `captures/ui2-*.png` (lot 5, Historique : checklist R1 à R57, captures 390 et 360 px) ; `trade2-ui3-checklist.md` et `captures/ui3-*.png` (lot 6a, Experts : checklist R1 à R57, captures 390 et 360 px) ; `trade2-ui4-checklist.md` et `captures/ui4-*.png` (lot 6b, Autres investissements et Mes données : checklist R1 à R57, captures 390 et 360 px) ; `mode-expert-avertissement.md` (texte validé de l'écran « Avant de devenir expert », version 1) ; `trade2-ui5-checklist.md` et `captures/ui5-*.png` (lot 7b, mode expert contrôlé : checklist R1 à R57, captures 390 et 360 px) ; `suppression-donnees-texte.md` (texte PROPOSÉ de la suppression globale, à valider par Émilien) ; `trade2-ui6-checklist.md` et `captures/ui6-*.png` (lot 8b : synchro automatique, USD, historique des autres investissements, ligne Patrimoine, suppression globale) ; `trade2-ui7-checklist.md`, `captures/ui7-*.png` et `questrade-connexion-texte.md` (lot 9 : connexion à Questrade par bouton OAuth ; texte de consentement PROPOSÉ, à valider par Émilien).
- `produit/analyse-simplicite/` : analyse de simplicité de toute l'app (30 déc. 2026, lecture seule) : `00-index.md` (note 3,0/5, 125 écrans), synthèses, top 10 des frictions, vocabulaire, plan en 12 lots, à ne pas toucher, fiches par module, captures 390/360 px
