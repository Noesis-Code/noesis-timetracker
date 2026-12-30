# Fiche Objectifs — calendrier (volet Tâches) et création d'une tâche (1/2)

Captures : `captures/g3/<nom>-390.png` et `-360.png`. Axes : a compréhension · b vocabulaire · c hiérarchie · d chemin · e états.

| Écran | a | b | c | d | e | Glob. | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Volet Tâches : calendrier de 4 semaines (compte avec données) | 3 | 2 | 2 | 3 | 3 | 2.5 | à refaire | taches-calendrier |
| Volet Tâches : premier usage (aucune tâche) | 2 | 3 | 2 | 3 | 3 | 2.5 | à refaire | taches-vide |
| Tâche : proposition « Noèsis propose » (activité/pôle/date) | 3 | 2 | 3 | 3 | 3 | 3.0 | à retoucher | tache-propose |

**Volet Tâches : calendrier de 4 semaines (compte avec données)** — Libellés « P13 », « S52 » (10 px) et « 44 / 53 » sans légende ; 37 cibles <44 px (jours 36×36, flèches 14 px de large) ; 15 textes <13 px ; les tâches ne sont visibles qu'après défilement et se cachent derrière la barre d'écriture ; carte « Prise de rendez-vous » au-dessus du calendrier.
→ Retirer « S52/P13 » de chaque rangée (garder dans le titre), remplacer « 44 / 53 » par « 44 tâches faites sur 53 », déplacer la carte Rendez-vous hors de l'écran principal. (effort moyen · public/js/aujourdhui.js + calendrier-numeros.js)
**Volet Tâches : premier usage (aucune tâche)** — Un calendrier vide + une carte « Prise de rendez-vous… clients » occupent l'écran ; le seul guide « Écrivez votre tâche en bas » est partiellement masqué par la barre d'écriture.
→ Masquer la carte Rendez-vous tant qu'aucune tâche n'existe ; remplacer le calendrier vide par la phrase d'invite. (effort petit · public/js/aujourdhui.js)
**Tâche : proposition « Noèsis propose » (activité/pôle/date)** — « Pôle : Mon travail » répète l'activité (pôle par défaut = même nom) ; date au format 12/30/2026 selon l'appareil ; il faut retoucher ↑ pour valider (2e envoi).
→ Ne pas afficher le pôle quand il n'y en a qu'un ; format de date lié à la langue de l'app. (effort petit · public/js/objectifs-creer.js ou aujourdhui.js (bulle de proposition))
