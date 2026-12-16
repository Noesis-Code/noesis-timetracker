# Management par activité : checklist R1–R30 (docs/regles/regles-rangement.md)
Plan validé par Gaspard le 16 déc. 2026 (`1-` à `5-`). Captures finales à 390 et 360 px : `final-*`. [x] = respecté ; [ ] = non respecté, avec la raison. Seuls changent : l'interrupteur de la fiche d'activité, la pilule de l'onglet Communauté et la puce « Tous ▾ » du module ; le reste du module est inchangé (voir `docs/maquettes/management/checklist.md`).

- [x] R1 Une action principale par écran : aucun bouton violet ajouté ; la pilule et la puce sont des boutons discrets.
- [x] R2 Au plus 7 éléments : la liste de la puce a « Tous » + une ligne par activité allumée ; la page « Tous » a 2 chiffres + une ligne par activité.
- [x] R3 Blocs séparés par de l'espace, ordre d'usage : puce « Tous ▾ » en haut, résumé, liste.
- [x] R4 Aucune action destructrice ajoutée (éteindre l'interrupteur n'efface aucune donnée).
- [x] R5 Mots courts et vouvoiement : « Management », « Communauté », « Tous », « Touchez une activité pour l'ouvrir ».
- [x] R6 Espacements 8/12/16 px (marge de 12 px sous la rangée de la puce).
- [x] R7 Cibles ≥ 44 px : pilule (composant `.tasksFilterRow`), lignes de la liste (`.tasksChoice`) et de « Tous » (`.gr`).
- [x] R8 L'interrupteur est rangé dans « Avancé » de la fiche de l'activité, éteint par défaut.
- [x] R9 Un volet de la barre et un interrupteur de module retirés : rien n'est ajouté sans équivalent retiré.
- [x] R10–R14 Aucune couleur nouvelle (jetons existants) ; couleurs d'activité validées par `C()` ; aucune fermeture ✕ ajoutée.
- [x] R15–R22 Composants existants seulement : `.tasksFilterRow`, `.tasksFilter` + `.tasksFilterPanel`, `.tasksChoice`, `.toggleSwitch`, `.gr`/`.gl` ; aucun composant recopié.
- [x] R23–R30 Aucune nouvelle technique d'interaction ; liste refermée au toucher ailleurs ; captures 390/360 px jointes ; plan validé avant le code.
