# Qualité de staging — inventaire par module (23 déc. 2026)

Audit en lecture seule demandé par Gaspard ; détail, preuves et captures : `docs/audits/qualite-staging-2026-12-23.md`. Rien n'est corrigé : chaque correctif = une demande (branche `claude/<sujet>`).
États : fonctionne · partiel · fragile · non testé. Constats = rapports d'agents (V = lu ou exécuté, S = supposé), pas tous rejoués.

| Module | État | Dernier chantier | Risques principaux | Tests |
|---|---|---|---|---|
| Chrono | partiel | anneau du Chrono, 20 déc. | hors ligne > 48 h perdu ; arrêt > 24 h bloqué ; 500 sur dates invalides | `chrono-horloge` 3 ✗ |
| Statistiques | partiel | Répartition, 20 déc. | semaine glissante vs lundi (à arbitrer) ; offsets → 500 | `a11y-chrono-stats` 2 ✗ |
| Feuille de route, tâches | fragile (dates) | périodes, déc. | semaine en UTC ; GET qui écrit ; plafond de 5 côté client | tests périmés |
| Objectifs | fragile (tests) | refonte création | 21 tests périmés ; flux de référence à confirmer | `objectif-hebdo` 8 ✗ |
| Calendrier, rendez-vous | partiel | calendrier agrandi, 16 déc. | SSRF import externe ; courriel à un anonyme ; heure d'été | aucun test `.ics` |
| Notifications | partiel | — | SSRF `endpoint` push ; abonnements morts | aucun test |
| Hors ligne | partiel | — | perte de session ; 2xx HTML retiré | `offline-*` verts |
| Communauté | fragile | — | lecture anonyme `/community/groups` (ARRÊT Loi 25) | verts |
| Profil, paramètres | partiel | connexion v2, 11 déc. | `set-pin` sans session ; focus ; zoom ; tutoiement | `oauth`, `verrou` ✗ |
| Loi 25 (export, suppression) | fragile | — | 11 tables non classées ; Stripe non résilié | `privacy-tables` 14 ✗ |
| Connecteur IA | fonctionne | libre, 21 oct. | jetons non révoqués au « tous les appareils » | `mcp` vert |
| Paiement (Stripe) | fonctionne, fragile en bord | Expansion | abonnement après suppression ; politique sans Stripe | verts |
| Comptabilité | fonctionne | lots 7 à 9, 23 déc. | modale sans focus ; paiement avant achat | 360 ok |
| Management, Team | fonctionne | v9, 9 déc. | validation faible ; id de compte supprimé | 35 ok |
| Capitale | fragile | lot 8, 23 déc. | partage après blocage ; 2 réglages sans effet (autre session) | 89+ ok |
| Trade 2 | fonctionne | lot 6b, 22 déc. | synchro supprime des positions ; Loi 25 ; pas de test UI | verts |
| Ancien Trade | fonctionne | — | tutoiement ; `trade_events_seen` | `trade-e2e` ✗ |
| Horaire | non testé | — | 11 tutoiements | — |
| Coque, design | partiel | — | focus ; zoom ; cibles < 44 px ; `dateLocale` anglais | — |

## Gravité (détail dans l'audit)
- **Arrêts (décision d'Émilien)** : Stripe non résilié à la suppression ; `/community/groups` anonyme ; politique sans Stripe ni Twilio ; partage de patrimoine après blocage et réglages de paie (Capitale) ; 11 tables Loi 25 ; `trade_events_seen` ; consentement parental.
- **Majeurs** : perte de sessions hors ligne ; SSRF (push, calendrier) ; `set-pin` ; semaine UTC ; synchro Trade ; jetons IA ; 500 sur dates ; libellés de dates en anglais ; focus clavier absent ; zoom interdit ; cibles tactiles.
- **Gains rapides** : vouvoiement (R57, ~30 sites) ; `dateLocale` ; `maximum-scale` ; marges basses ; `aria-label` ; doublon `sw.js` ; en-têtes serveur.
- **Tests** : 51 échecs en suite verrouillée, aucun dû au bac à sable ; ~1 h de correctifs `test/` règle 14 groupes.

## Suite proposée (à ouvrir seulement sur demande de Gaspard)
1. `test/` seul : isolation des données, horloge, orphelins, comptes de test (~14 groupes). 2. Vouvoiement et `dateLocale` (`public/` : demande de fusion, R1 à R57). 3. Bornes et validation serveur (500). 4. SSRF push et calendrier. 5. Focus, zoom, cibles : visuel, validation d'Émilien.
