# Checklist R1–R57 / F1–F5 : étapes d'arrivée en pages plein écran (11 déc. 2026)

Décision d'Émilien : Profil (`#onbProfileStep`), Détails (`#onbDetailStep`), Mon IA (`#onbAiStep`) et création d'activités (`#onbActivities`) sont des pages plein écran sur le fond `--bg` (violet foncé), sans carte, pop-up, feuille ni image. Contenu écrit sur la page avec les mêmes titre, champs et boutons que la feuille de connexion. Flèche `‹` en haut à droite = retour au début sans enregistrer ; balayage horizontal = étape précédente (sans effet sur Profil). Captures 390 et 360 px dans `captures-etapes-arrivee/` (01 Profil, 01b Profil choisi, 02 Détails, 03 IA, 04 Activités, 05 retour au début ; pas de captures « avant » : l'ancien rendu était une carte centrée sur fond uni).

Cochées (conformes) : R1 (un bouton violet par écran) · R2 · R3 · R4 · R5 · R6 (espacements 12/24) · R7 (cibles 44 px et plus, texte 13 px et plus) · R8 · R9 (rien d'ajouté sauf la flèche voulue, la ✕ retirée) · R11 · R12 · R14 (champs et boutons en verre calme, jetons `--glass-bg`, `--sep`) · R15 (aucune icône dessinée : `‹` de `.cmpNavArrow`) · R16 · R17 · R18 · R19 · R20 · R21 · R22 · R23 · R24 · R25 · R26 · R27 (balayage : pas de mécanique réutilisable, le `.cmpNav` est propre aux navigations par flèches ; écouteur local minimal) · R28 · R29 (`.cmpNavArrow` partagé, rien recopié) · R30 (décision directe d'Émilien) · R31–R35 · R36 · R46–R57 : sans objet ou inchangés (aucune confirmation, aucun enregistrement nouveau).
Aucune couleur en dur : `--bg`, `--glass-bg`, `--sep`, `--purple`, `--violet-soft`, `--text`, `--text-light`, `--on-action`.

Justifiées :
- R13 (✕ en haut à droite) : exception décidée par Émilien le 11 déc. 2026, écrite dans `docs/regles/regles-rangement.md` à côté de R13.
- R29 : `.spIn`, `.spO`, `.spMain`, `.spHint` n'existent que sous `#bootSplash` (bloc qu'on ne devait pas toucher) ; leurs valeurs sont reprises dans `css/reglages.css` pour `#onbSteps` et `#onbActivities`. À factoriser dans `composants.css` quand l'accueil sera libre.
- R6 « jamais de carte dans une carte » : la carte `.entryCard` de l'étape Activités et la carte glassée de `.onboarding-card` sont retirées pour ces pages.
F1–F5 : sans objet (aucune fonction ajoutée ni déplacée).
