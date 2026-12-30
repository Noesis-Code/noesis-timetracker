# Fiche Team / Management (groupe g6)

Base pleine (profil fictif GMO) et base vide, 390 et 360 px, sombre. Aucun débordement horizontal mesuré à 360 px (4 écrans). Captures : `captures/g6/`. Justifications : `justifications-team.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Team — rien d’allumé (vide) | 2 | 2 | 3 | 1 | 2 | 2,0 | à refaire | team-vide-390.png |
| Team — Tous (vue d’ensemble) | 4 | 3 | 4 | 4 | 3 | 3,5 | à retoucher | team-accueil-390.png |
| Team — Aperçu d’une activité | 3 | 2 | 3 | 3 | 4 | 3,0 | à retoucher | team-apercu-390.png |
| Team — Tâches d’un pôle | 4 | 4 | 3 | 3 | 4 | 3,5 | à retoucher | team-pole-390.png |
| Team — Équipe et groupes | 3 | 2 | 2 | 3 | 4 | 3,0 | à retoucher | team-equipe-390.png |
| Team — Rapport du jour | 3 | 3 | 2 | 3 | 3 | 3,0 | à retoucher | team-rapport-390.png |
| Team — Comparaison | 3 | 3 | 3 | 4 | 3 | 3,0 | à retoucher | team-comparaison-390.png |
| Team — Réglages du module | 2 | 2 | 1 | 3 | 3 | 2,0 | à refaire | team-reglages-390.png |
| Team — Ajouter entreprise / site / employé | 3 | 3 | 4 | 3 | 3 | 3,0 | à retoucher | — |
| Activité > Avancé > Management (interrupteur) | 2 | 2 | 2 | 2 | 3 | 2,0 | à refaire | — |

**Écrans < 4 : problème → correction la plus simple (effort, fichier)**

- **Team — rien d’allumé (vide)** — Impasse : un seul message (« Allumez « Management » dans les réglages d’une activité (Avancé). »), aucun bouton ; le tiroir dit « Team », le message dit « Management » ; sans activité, le chemin fait 8 touches ou plus. → Retirer le mot « Management » (écrire « Team ») et mettre dans le message UN bouton « Ouvrir les réglages de l’activité » qui mène à l’interrupteur ; sans activité, proposer « Ajouter une activité ». (petit ; `public/js/management.js:79`)
- **Team — Tous (vue d’ensemble)** — Trois lignes sur quatre affichent « Aucune donnée pour le moment » ; la note du bas dit « Management » (le tiroir dit « Team »). → Écrire « Team » dans la note ; masquer les activités sans équipe ou écrire « Pas encore d’équipe » + « Touchez pour la créer ». (petit ; `public/js/management.js:156`)
- **Team — Aperçu d’une activité** — Vocabulaire : « Escaladé », « À traiter », « Pôles », « Comparaison » sans explication ; deux liens « Réglages du module › » / « Réglages › » selon l’écran ; pas de ✕ pour revenir à « Tous ». → Remplacer « Escaladé » par « Remontés à la direction » ; garder UN seul libellé « Réglages » ; ajouter le retour par la puce d’activité (déjà là) sans second lien. (petit ; `public/js/management.js:341`)
- **Team — Tâches d’un pôle** — La croix ✕ mesure 32×32 px (44 requis) et le lien « Réglages › » est collé à côté ; le bouton flottant recouvre la dernière ligne. → Agrandir la zone tactile de ✕ à 44 px (composant .cmpClose) ; retirer « Réglages › » des sous-écrans (un seul accès dans l’Aperçu) ; marge basse pour le bouton flottant. (petit ; `public/css/management.css`)
- **Team — Équipe et groupes** — Trois listes + trois boutons « Ajouter » + un paragraphe de 5 lignes (« assignation des tâches », « escalade des incidents ») ; « Ajouter un employé » reste actif sans site (message passager). → Retirer le paragraphe d’aide (ou le réduire à une phrase) ; n’afficher « Ajouter un employé » qu’après un site ; un seul « Ajouter » visible à la fois selon l’étape. (moyen ; `public/js/management.js:343`)
- **Team — Rapport du jour** — 54 lignes « Réalisées » d’un coup ; cases de 28 px ; initiales H/M/N/O et icône ↻ sans libellé ; « Incidents (0) / Aucun incident escaladé » en tête. → Replier « Réalisées » par défaut (compteur seul) ; cases à 44 px ; remplacer les initiales par le prénom ou les retirer ; retirer « Incidents (0) » quand c’est vide. (moyen ; `public/js/management.js`)
- **Team — Comparaison** — Barres toutes grises sans valeur, « ▲ +0 pts par rapport à la moyenne (60 %) » ; lettres V S D L M M ambiguës ; « Hier 60 % » mais classement des sites 93 % / 87 %. → Retirer « pts par rapport à la moyenne » quand l’écart est 0 ; écrire les jours en entier ou retirer l’axe ; vérifier la source du pourcentage. (petit ; `public/js/management.js:345`)
- **Team — Réglages du module** — 13 lignes + une carte « Héritier du module » (liste déroulante + 4 lignes d’explication) ; « Équipe et groupes » et « Objectifs » en doublon d’autres entrées ; jargon (« Escalade des incidents », « Seuil de retard »). → Replier tout sous « Avancé » sauf 4 lignes (Équipe, Postes, Droits, Notifications) ; retirer « Équipe et groupes » d’ici (déjà dans l’Aperçu) ; mettre « Héritier » tout en bas. (grand ; `public/js/management.js:518`)
- **Team — Ajouter entreprise / site / employé** — Trois boutons « Ajouter » égaux, sans action principale ; « Enregistrer » violet actif avec le champ vide ; après l’entreprise, l’employé se trouve dans une autre page (Équipe et groupes). → Ne montrer que « Ajouter une entreprise » au départ ; désactiver (violet pâle) « Enregistrer » tant que le nom est vide (R52) ; enchaîner site puis employé dans le même écran. (moyen ; `public/js/management.js:334`)
- **Activité > Avancé > Management (interrupteur)** — L’interrupteur « Management » est le 4e bloc d’un menu « Avancé » (Activité rémunératrice ?, Public, Arbre, Type, Management, Rendez-vous…) sans phrase d’explication ; chemin 7 touches : ☰ ⚙ ✎ Avancé Management Enregistrer ✕. → Écrire « Team » ; ajouter une phrase d’une ligne sous le libellé ; proposer l’activation depuis l’écran Team vide (voir 1re ligne). (moyen ; `public/js/app.js (fiche activité), index.html`)
