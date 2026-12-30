# Fiche Menus, tiroir, barres — groupe g1
Captures `captures/g1/`. Justifications : `justifications-menus.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Tiroir des volets | 3 | 2 | 4 | 4 | 4 | 3,5 | à retoucher | volets-390/360 |
| Barre du bas (N « Volets » + « + » « Assistant ») | 2 | 3 | 4 | 3 | 3 | 3,0 | à retoucher | chrono-vide-390, assistant-390 |
| Assistant (fenêtre du « + ») | 2 | 3 | 4 | 4 | 3 | 3,0 | à retoucher | assistant-390 |

**Tiroir des volets** — Noms de groupes/volets abstraits et différents des Réglages. Correction : Groupes supprimés ou nommés « Temps / Équipe / Objectifs » ; « Client »→« Clients », « Team »→« Équipe ». Effort : moyen. `public/js/barre-volets.js, public/js/modules.js`
**Barre du bas (N « Volets » + « + » « Assistant »)** — Icône « + » trompeuse. Correction : Remplacer le « + » par une bulle de discussion ; afficher le nom du volet courant. Effort : petit. `public/js/barre-volets.js`
**Assistant (fenêtre du « + »)** — Ouvre une IA sans dire ce qu’elle sait faire. Correction : Message d’accueil « Que souhaitez-vous noter ou planifier ? ». Effort : petit. `public/app.js (#tabbarAi, .dnText)`
