# File d'attente de staging — qui travaille sur quoi, par fichiers

Tenue par le coordinateur de Gaspard (`.claude/agents/coordinateur-gaspard.md`), lue par `scripts/gaspard-garde.js`.
Format : `- sujet | propriétaire | statut | zone (fichiers ou dossiers, virgules) | note`.
Statuts : EN COURS · SUR STAGING (à valider par Émilien) · EN FILE · FAIT (retirer une fois validé).
Un chantier d'Émilien EN COURS ou SUR STAGING bloque Gaspard sur sa zone, sauf validation confirmée d'Émilien. Zone `?` = à préciser.
Maximum 40 lignes (`node scripts/check-fiches.js`).

- algo-connexion | Émilien | EN COURS | ? | branche claude/algo-connexion, à valider (état.md)
- commencer-profil | Émilien | EN FILE | ? | maquette v46 validée, à coder (état.md)
- ia-connexion-oauth | Émilien | EN FILE | ? | maquette de l'écran « Autoriser » d'abord (état.md)
- calendrier-agrandi | Gaspard | SUR STAGING | public/js/objectifs-page3.js,public/css/objectifs-page3.css,server/lib/calendarfeed.js,server/routes/calendar.js | maquette docs/maquettes/calendrier-agrandi.html ; titres d'événements et Loi 25 à valider avant main
- rendez-vous | Gaspard | EN COURS | server/lib/calendarfeed.js,server/routes/calendar.js | serveur sur claude/rdv-serveur, interface à brancher
- comptabilite | Gaspard | SUR STAGING | ? | lots suivants à faire (OCR, paie, stocks…) ; docs/fonctionnalites/comptabilite.md
- management | Gaspard | EN COURS | ? | à valider par Émilien ; docs/fonctionnalites/management.md
- capitale | Gaspard | SUR STAGING (lots 1 à 5, 22 déc.) | docs/produit/capitale-fonctionnement.html,docs/produit/capitale-visuels,public/js/capitale-activite.js,server/lib/capitale.js,server/routes/capitale.js | carte + 57 images + code des lots 1 à 5 (Trade : voir trade2, autre session) ; Émilien valide TOUT (feu vert relayé par Gaspard, 22 déc.) ; reste : DECISIONS.md du 7 déc. à aligner par Émilien, Loi 25 : textes légaux à écrire par Émilien (données de paie)
- trade-explication | Gaspard | SUR STAGING | docs/trade | image objectifs/besoins/limites validée par Émilien le 20 déc. 2026 14h55 (cité par Gaspard) ; code Trade toujours bloqué : DECISIONS.md non modifié
- trade-maquette | Gaspard | SUR STAGING (22 déc.) | docs/trade | maquette du module Trade (documents seulement, aucun code) ; à valider par Émilien avant tout code ; version commentable : artefact claude.ai
- capitale-balayage | Gaspard | SUR STAGING (22 déc.) | public/css/compta.css | balayage au doigt entre les pages du volet Capital sur toute la hauteur
- comptabilite-extraction | Gaspard | EN COURS (conception + besoins par type, 22 déc.) | docs/produit/comptabilite-extraction.md | Comptabilité hors de Capital, type d'activité ; aucun code ; accord d'Émilien demandé sur la disposition du volet Capital
- compta-type-volet | Gaspard | SUR STAGING (23 déc.) | public/, server/ | type d'activité Perso/Salarié/Projet, volet Comptabilité séparé de Capital ; Oui visuel d'Émilien à confirmer
- capitale-salarie | Gaspard | SUR STAGING (23 déc.) | public/, server/ | Salarié : retenues et net, prévision de paie, heures supplémentaires, congés, banque d'heures
- compta-facturation | Gaspard | SUR STAGING (23 déc.) | public/, server/ | Comptabilité : factures, clients, soumissions, suivi des paiements ; mentions légales à valider
- compta-versements | Gaspard | SUR STAGING (23 déc.) | public/, server/ | Comptabilité : versements à soi (salaire, dividende, avance, retrait) vers Revenu de Capitale en provisoire ; traitement comptable à valider
- compta-budget | Gaspard | SUR STAGING (23 déc.) | public/, server/ | Comptabilité : budget par catégorie, prévu contre réel, trésorerie prévue, seuil de rentabilité (estimations)
- connexions-exterieures | Gaspard | EN COURS (inventaire, 23 déc.) | docs/produit/connexions-* | inventaire des connexions tierces dans le code ; conception de la couche commune ensuite ; documents seulement, aucun code ni fournisseur engagé
- qualite-staging | Gaspard | SUR STAGING (audit, 23 déc.) | docs/produit/qualite-staging.md,docs/audits/qualite-staging-2026-12-23.md | audit en lecture seule de tous les modules ; aucun code ; correctifs = demandes séparées sur accord de Gaspard
- calendrier-ssrf | Gaspard | SUR STAGING (23 déc.) | server/lib/externalcalendar.js,server/lib/safefetch.js,server/routes/calendar.js,test/cal-externe-ssrf-test.js | calendrier ICS : le serveur ne lit que des adresses https publiques (résolution contrôlée, redirections revalidées, taille plafonnée) ; correctif de sécurité, aucun écran
- capitale-partage | Gaspard | SUR STAGING (23 déc.) | public/, server/ | Partager mon patrimoine : biens immobiliers, niveau par compte, nouveaux comptes inclus, cash en %, blocage
- vouvoiement | Gaspard | SUR STAGING (n°82, 23 déc.) | public/,server/,trade-tracker/public/,test/ | R57 : ~200 textes tutoyés passés au vouvoiement (libellés, erreurs serveur, i18n, ancien Trade) ; textes juridiques et consentement laissés (décision d'Émilien)
- defauts-visuels-mineurs | Gaspard | SUR STAGING (n°84, 23 déc.) | public/css/aujourdhui.css,public/js/aujourdhui.js,public/js/horaire.js,public/i18n.js | message de la barre de tâches en bulle de verre commune ; guillemets d'Horaire en espaces insécables
- tests-sante | Gaspard | SUR STAGING (23 déc.) | test/ | 11 échecs de la suite résorbés (52 → 41) : orphelins, isolation, dossiers temporaires, horloge, tests périmés ; aucun code d'application touché
- connexions-url-chiffrees | Gaspard | SUR STAGING (23 déc.) | server/lib/secretbox.js,server/lib/externalcalendar.js,test/cal-externe-chiffrement-test.js | adresses de calendrier ICS chiffrées au repos (AES-256-GCM), anciennes adresses reprises au démarrage ; exige CONNEXIONS_SECRET (ou AI_KEY_SECRET / DRIVE_TOKEN_KEY) sur Railway ; aucun écran
- connexions-export-loi25 | Gaspard | SUR STAGING (24 déc.) | server/lib/dataexport.js,test/export-connexions-test.js,test/privacy-tables-test.js | export Loi 25 : calendrier externe (domaine et date, jamais l'adresse), événements créés dans l'app, connexion Apple/Google (fournisseur et date) ; aucun écran
- connexions-conception | Gaspard | SUR STAGING (24 déc.) | docs/produit/connexions-couche-commune.md,docs/produit/connexions-couche-donnees.md,docs/produit/connexions-visuels | conception de la couche commune + maquette de l'écran « Connexions » (captures 390/360, à valider par Émilien) ; documents seulement
- capitale-historique | Gaspard | SUR STAGING (24 déc.) | public/, server/ | Historique de Capitale : quarts rémunérés seulement, montants gagnés, détail en lecture seule
- connexions-lot1 | Gaspard | SUR STAGING (24 déc.) | server/lib/connexions,server/routes/connexions.js,server/index.js,server/lib/dataexport.js,test/connexions-test.js,test/fonctionnel-connexions.js | couche commune des connexions, lot 1 : OAuth/PKCE, jetons chiffrés, retrait réel, journal, export ; fournisseur FICTIF seulement (CONNEXIONS_FAKE=1 + CONNEXIONS_ALLOWED_USER_IDS) ; aucun écran
- connexions-ecran | Gaspard | EN COURS (demande de fusion, 24 déc.) | public/js/connexions.js,public/css/connexions.css,public/index.html,public/sw.js,docs/produit/connexions-visuels | écran « Connexions » de Réglages selon la maquette ; masqué sans fournisseur ouvert au compte ; Émilien valide sur staging avant main
- trade2 | Gaspard | SUR STAGING (24 déc.) | server/lib/trade2,server/routes/trade2.js,server/lib/dataexport.js,server/index.js,public/js/trade2.js,public/css/trade2.css,public/js/compta.js,public/sw.js,test,docs/trade | Trade 2 lots 1 à 9 : serveur, Questrade (jeton ou bouton OAuth), experts contrôlés, interface, historique, USD, synchro auto, suppression globale ; textes (avertissement expert, suppression, consentement Questrade) à valider par Émilien avant main ; TRADE2_* à définir sur Railway
