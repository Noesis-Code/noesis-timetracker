# Fiche Objectifs — rendez-vous

Captures : `captures/g3/<nom>-390.png` et `-360.png`. Axes : a compréhension · b vocabulaire · c hiérarchie · d chemin · e états.

| Écran | a | b | c | d | e | Glob. | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Rendez-vous : pop-up (Réglages | Statistiques) | 3 | 3 | 4 | 4 | 3 | 3.5 | à retoucher | rdv-popup |
| Rendez-vous : étape 1 sur 3 (durée, battement) | 3 | 2 | 3 | 3 | 3 | 3.0 | à retoucher | rdv-etape1 |

**Rendez-vous : pop-up (Réglages | Statistiques)** — La carte dit « laissez vos clients réserver » mais le pop-up n'explique rien : un interrupteur « Prise de rendez-vous » nu.
→ Une phrase sous le titre du pop-up (« Vos clients réservent un créneau sans compte »). (effort petit · public/js/rendez-vous.js + rdv-agenda.js)
**Rendez-vous : étape 1 sur 3 (durée, battement)** — « Battement » est un mot technique (temps de pause entre deux rendez-vous) ; trois étapes pour activer une option.
→ Renommer « Pause entre deux rendez-vous » ; garder 30 min / 0 min par défaut et sauter l'étape 1. (effort petit · public/js/rendez-vous.js)

Non atteint : fiche d'un rendez-vous pris, page publique /rdv/<jeton>, bloc Bilan (aucune donnée dans le jeu fictif).
