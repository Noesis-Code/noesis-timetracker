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
- capitale | Gaspard | EN COURS | docs/produit/capitale-fonctionnement.html,maquettes/capitale | fonctionnement global (carte) validé par Émilien le 20 déc. ; maquette non poussée, pas de code ; Trade bloqué par DECISIONS.md (7 déc.)
- trade-explication | Gaspard | SUR STAGING | docs/trade | image objectifs/besoins/limites validée par Émilien le 20 déc. 2026 14h55 (cité par Gaspard) ; code Trade toujours bloqué : DECISIONS.md non modifié
