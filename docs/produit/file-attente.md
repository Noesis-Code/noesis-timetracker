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
- capitale | Gaspard | EN COURS (lots 1 et 2 sur staging ; lot 3 Paie en demande de fusion, 22 déc.) | docs/produit/capitale-fonctionnement.html,docs/produit/capitale-visuels,public/js/capitale-activite.js,server/lib/capitale.js,server/routes/capitale.js | carte + 57 images + code des lots 1 à 3 ; Émilien valide TOUT (feu vert relayé par Gaspard, 22 déc.) ; reste : DECISIONS.md du 7 déc. à aligner par Émilien, Loi 25 : textes légaux à écrire par Émilien (données de paie)
- trade-explication | Gaspard | SUR STAGING | docs/trade | image objectifs/besoins/limites validée par Émilien le 20 déc. 2026 14h55 (cité par Gaspard) ; code Trade toujours bloqué : DECISIONS.md non modifié
- trade-maquette | Gaspard | SUR STAGING (22 déc.) | docs/trade | maquette du module Trade (documents seulement, aucun code) ; à valider par Émilien avant tout code ; version commentable : artefact claude.ai
- trade2-socle | Gaspard | SUR STAGING (22 déc.) | server/lib/trade2,server/routes/trade2.js,server/lib/modules.js,server/lib/modulegate.js,server/lib/dataexport.js,server/index.js,test,docs/trade | Trade 2 lot 1 : serveur seulement, module trade2 inactif par défaut (TRADE2_ALLOWED_USER_IDS) ; plan docs/trade/trade2-plan.md ; feu vert d'Émilien cité par Gaspard le 22 déc. 9h35
- trade2-questrade | Gaspard | SUR STAGING (22 déc.) | server/lib/trade2,server/routes/trade2.js,server/lib/dataexport.js,test,docs/trade | Trade 2 lot 2 : Questrade lecture seule (jeton chiffré, synchro sur demande, journal) ; TRADE2_TOKEN_KEY à définir sur Railway
