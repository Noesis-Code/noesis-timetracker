# Plan de correction en 12 lots indépendants (aucun lancé : Gaspard choisit)

Priorité = impact sur la compréhension ÷ effort. Retirer avant d'ajouter. Fichiers très partagés (`app.js`, `index.html`, `styles.css`, `i18n.js`) : un seul agent à la fois dessus.

| Lot | Contenu | Zone de fichiers | Effort | Impact |
|---|---|---|---|---|
| 1 | Arrivée : retirer « type d'activité » (Perso par défaut) et « Connecter votre IA » ; « Commencer » actif en ~2 s ; phrase « Touchez une activité » | `public/app.js`, `public/index.html`, `public/js/connexion-ia.js` | petit | très fort |
| 2 | Écrans vides : un bouton (Chrono, Objectifs sans activité, Tâches, Team, Revenu) + vouvoiement R57 | `index.html`, `i18n.js`, `js/objectifs-arbre.js`, `js/management.js`, `js/capitale-revenu.js` | petit | très fort |
| 3 | Vocabulaire commun (`vocabulaire-1/2.md`) : Capital, Temps, Team, Réglages, Pourboire… | `i18n.js`, `js/modules.js`, `js/capitale-reglages.js` | petit | fort |
| 4 | Statistiques lisibles : légende, phrase de lecture, « Cette semaine », axes ≥13 px, vide | `js/objectifs-temps.js`, bloc Stats d'`app.js` | moyen | très fort |
| 5 | Objectifs : carte visible après création, repères « 2026-2030 », création au toucher d'une case, formulaire réduit à Titre + Suivant | `js/objectifs-arbre.js`, `js/objectifs-creer.js` | moyen | fort |
| 6 | Dates : `TMT.dateLocale` passée comme code de langue (mois en anglais) | `aujourdhui.js`, `objectifs-page3.js`, `objectifs-creer.js`, `rdv-agenda.js` | petit | moyen |
| 7 | Facture : expéditeur prérempli, « Envoyer » en premier, confirmation à l'émission (zone session Comptabilité) | `js/compta-factures.js` | moyen | fort |
| 8 | Compta : « Saisir une dépense », Journal/Bilan sous « Pour votre comptable » (session Comptabilité) | `js/compta.js`, `css/compta-commun.css` | moyen | fort |
| 9 | Capital Revenu : anneau + total + « Détail › » ; cohérence Revenu/Historique | `js/capitale-revenu.js` | moyen | fort |
| 10 | Capital Partage : une question à la fois, ✕ en haut | `js/capital-patrimoine.js` | grand | moyen |
| 11 | Trade et Team (sessions Trade 2 et Team) : un interrupteur nommé, « Code d'accès », bouton dans Team vide ; calendrier ICS : aide visible | `js/trade2.js`, `js/management.js`, `js/connexions.js` | moyen | moyen |
| 12 | Cibles et contrastes : ✕ 32→44 px, bouton d'activité 35→44, texte rouge 2,77:1, champs natifs Compta | `styles.css`, `css/compta-commun.css` | petit | moyen |

Ordre conseillé : 1, 2, 3, 4, 6, 5, 7, 12, 9, 8, 11, 10. Lots 7, 8, 11 : accord des sessions propriétaires (Comptabilité, Team, Trade 2).
Lots 1, 2, 3, 12 touchent `public/` : maquette/capture du plan (R30), checklist R1–R57, captures 390 et 360 px.
