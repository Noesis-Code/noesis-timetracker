# Fiche Objectifs — calendrier (volet Tâches) et création d'une tâche (2/2)

Captures : `captures/g3/<nom>-390.png` et `-360.png`. Axes : a compréhension · b vocabulaire · c hiérarchie · d chemin · e états.

| Écran | a | b | c | d | e | Glob. | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Tâche : choix « Partiel / Absent » (1re fois) | 2 | 2 | 4 | 4 | 3 | 3.0 | à retoucher | tache-choix-ia |
| Tâche : « Rangement proposé » Oui / Non | 2 | 2 | 4 | 3 | 2 | 2.5 | à refaire | tache-rangement |

**Tâche : choix « Partiel / Absent » (1re fois)** — Interrompt la création de la tâche (3e fenêtre) avec « Partiel / Absent » sans lien clair avec la tâche en cours.
→ Poser par défaut « Partiel » sans question (le choix reste dans Réglages › Mon IA). (effort petit · public/js/ (Mon IA, aiModeChoice))
**Tâche : « Rangement proposé » Oui / Non** — Phrase « Où la tâche est rangée : Écrire… → Finir mon rapport annuel, semaine du Dec 28 » : flèche, jargon « Rangement », mois en anglais (la date suit la langue de l'appareil : TMT.dateLocale est une fonction passée comme code de langue).
→ Reformuler « Ajouter à l'objectif « Finir mon rapport annuel » ? » ; appeler TMT.dateLocale() dans aujourdhui.js, objectifs-page3.js, objectifs-creer.js, rdv-agenda.js. (effort petit · public/js/aujourdhui.js)

Bug de date : `TMT.dateLocale` (app.js:16988) est la fonction, passée telle quelle comme code de langue : les mois suivent la langue de l'appareil (« Dec 7 – Jan 3 »).
