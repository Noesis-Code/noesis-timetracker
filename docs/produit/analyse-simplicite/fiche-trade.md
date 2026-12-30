# Fiche Trade (groupe g6)

Trade (module `trade2`, éteint par défaut) joué base vide et base pleine ; ancien Trade Tracker : signalé seulement (code en partie bloqué). Contrastes gris sable 6,9 à 7:1 ; bouton « Connecter » inactif 3,7:1. Justifications : `justifications-trade.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Trade — Activer le module | 2 | 2 | 3 | 1 | 2 | 2,0 | à refaire | trade-activer-vide-390.png |
| Trade — Bienvenue (base vide) | 3 | 2 | 3 | 3 | 3 | 3,0 | à retoucher | trade-bienvenue-390.png |
| Trade — Portefeuille (base pleine) | 3 | 3 | 4 | 4 | 3 | 3,5 | à retoucher | trade-portefeuille-390.png |
| Trade — Répartition et Historique (vides) | 4 | 4 | 4 | 4 | 3 | 4,0 | clair | — |
| Trade — Nouvelle position (formulaire) | 4 | 3 | 2 | 3 | 3 | 3,0 | à retoucher | trade-position-form-390.png |
| Trade — Paramètres de Trade | 3 | 3 | 4 | 3 | 3 | 3,0 | à retoucher | trade-reglage-390.png |
| Trade — Guide de connexion Questrade | 4 | 2 | 3 | 4 | 4 | 3,5 | à retoucher | trade-guide-390.png |
| Trade — Projection (pop-up vide) | 3 | 3 | 4 | 4 | 3 | 3,5 | à retoucher | — |
| Ancien Trade Tracker (iframe) | 2 | 3 | 4 | 2 | 2 | 2,5 | à refaire | — |

**Écrans < 4 : problème → correction la plus simple (effort, fichier)**

- **Trade — Activer le module** — Trade n’apparaît pas dans le tiroir tant qu’on ne l’a pas allumé dans Réglages > Capitale > Modules (« Capitale » ≠ « Capital » du tiroir) ; l’interrupteur existe aussi dans Préférences > Modules ; aucun texte ne dit ce qu’est Trade. → Un seul interrupteur (celui du tiroir/Capital) ; écrire « Capital » partout ; une ligne d’explication « Suivre vos placements (lecture seule) ». (moyen ; `public/js/modules.js:138, capitale-reglages.js:198`)
- **Trade — Bienvenue (base vide)** — « Jeton Questrade » / « Collez votre jeton » sans dire où l’obtenir (il faut ouvrir le Guide) ; trois actions de poids différent (Connecter pâle, Guide, Saisir à la main) ; « Réglage module » flotte en haut sans nom d’écran. → Mettre « Saisir mes positions à la main » en premier (sans compte) ; remplacer « jeton » par « code d’accès Questrade » ; retirer « Réglage module » tant que rien n’est connecté. (moyen ; `public/js/trade2.js:158`)
- **Trade — Portefeuille (base pleine)** — « Total des investissements 84 175 $ » mais « Positions 0 $ » et « Aucune position pour l’instant » : le total vient des « Autres investissements » saisis ailleurs, sans le dire ; lignes Dividendes/Frais à 0 $. → Écrire sous le total « dont 84 175 $ en autres investissements » ; retirer les lignes à 0 $ (Dividendes, Frais) tant qu’elles sont vides. (petit ; `public/js/trade2.js:225`)
- **Trade — Nouvelle position (formulaire)** — 9 champs (symbole, nom, secteur, pays, compte, date, quantité, prix, import CSV) ; « CELIAPP » non expliqué ; date au format 12/30/2026 dans une app française ; ✕ 32 px. → Ne garder que Symbole, Quantité, Prix à l’achat ; replier Nom/Secteur/Pays/Compte sous « Plus de détails » ; format de date local. (moyen ; `public/js/trade2.js (openPositionForm)`)
- **Trade — Paramètres de Trade** — Le bouton s’appelle « Réglage module » et la fenêtre « Paramètres de Trade » ; « Autres investissements » y figure déjà dans le Portefeuille (deux entrées). → Un seul mot : « Réglages » (bouton) / « Réglages de Trade » (titre) ; retirer « Autres investissements » d’ici ou du Portefeuille. (petit ; `public/js/trade2.js:1046`)
- **Trade — Guide de connexion Questrade** — « jeton d’actualisation », « API centre », 3 sections et 7 étapes dans une fenêtre qui défile. → Réduire à 4 étapes avec un lien direct vers le portail ; expliquer « jeton » en une phrase au début. (moyen ; `public/js/trade2.js (openGuide)`)
- **Trade — Projection (pop-up vide)** — « Saisissez vos hypothèses pour voir la projection » : « hypothèses » non illustrées. → Écrire « Indiquez un montant par mois et un rendement pour voir une projection » (2 champs). (petit ; `public/js/trade2.js`)
- **Ancien Trade Tracker (iframe)** — Écran de remplacement « Module désactivé : « Trade Tracker ». Réactivez-le dans Réglages > Modules. » : chemin inexact ; ✕ en haut à gauche (règle : à droite). Code partiellement bloqué : signalé seulement. → Signalé à Émilien/Gaspard : fusionner avec Trade (un seul nom) ; corriger la phrase ou retirer l’écran. (moyen ; `public/js/trade.js`)
