# Fiche Réglages et Profil — groupe g1
Captures `captures/g1/`. Justifications : `justifications-reglages-profil.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Réglages (liste) | 4 | 3 | 3 | 3 | 4 | 3,5 | à retoucher | reglages-390/360 |
| Préférences (Langue, Notifications, Modules) | 4 | 3 | 4 | 3 | 3 | 3,5 | à retoucher | modules-390 |
| Mon IA | 2 | 2 | 3 | 3 | 3 | 2,5 | à refaire | mon-ia-390 |
| Capitale (Réglages) | 2 | 2 | 3 | 3 | 3 | 2,5 | à refaire | capitale-390 |
| Mes données | 4 | 3 | 4 | 4 | 3 | 3,5 | à retoucher | mes-donnees-390 |
| Profil (page de l’avatar) | 2 | 3 | 2 | 4 | 4 | 3,0 | à retoucher | profil-390 |

**Réglages (liste)** — ✕ et crayons sous 44 px ; deux mots pour la même chose (Paramètres, Préférences) ; « Capitale ». Correction : ✕ 44 px ; renommer « Capitale » en « Argent » ou « Capital » comme le tiroir ; fusionner Paramètres/Préférences. Effort : petit. `public/index.html (#settingsCloseBtn, .historyRowIconBtn), public/styles.css`
**Préférences (Langue, Notifications, Modules)** — Interrupteurs 40×22 px ; noms des modules différents du tiroir. Correction : Mêmes mots que le tiroir ; zone de toucher 44 px. Effort : petit. `public/js/modules.js`
**Mon IA** — Écran technique en Réglages (Partiel/Absent, adresse de connexion). Correction : Retirer Partiel/Absent des Réglages (choix déjà demandé à la 1re tâche) ; Mon IA : un seul bouton « Connecter mon IA ». Effort : moyen. `public/js/connexion-ia.js`
**Capitale (Réglages)** — Vocabulaire de paie et phrase circulaire. Correction : « Capitale » → même nom que le tiroir ; « TIP » → « Pourboire » ; retirer la phrase d’aide. Effort : petit. `public/js/capitale-reglages.js`
**Mes données** — Boutons 12 px ; (i) 20×20 px. Correction : Boutons à 14 px / 44 px. Effort : petit. `public/app.js (#externalCalendarSaveBtn, #exportDataBtn)`
**Profil (page de l’avatar)** — Page « Profil » qui montre un fil de messages ; icônes sans libellé de 32 px. Correction : Libellés sous les icônes (ou menu « ⋯ ») ; titre « Communauté » ; zones à 44 px ; retirer « + » non expliqué. Effort : moyen. `public/index.html (#profileFollowsBtn, #profileNotifBtn, #addProjectBtn), public/styles.css`
