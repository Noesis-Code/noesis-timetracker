# Checklist R1–R29, F1–F5 : algorithme de connexion (branche claude/algo-connexion)

Captures 390 px et 360 px (WebP) : `docs/audits/captures-algo-connexion/` (code, mot de passe vide et avec la règle, confirmation vide et différente, écran légal décoché et coché, verrou). « Avant » : staging (feuille unique avec deux champs et la case sur un seul écran), non rejoué ici. Vues touchées : `#bsPassView`, `#bsPwdNewView`, `#bsPwdConfView` (nouvelle), `#bsLegalView` (nouvelle), `#bsLockView` de `public/index.html`. Plan R30 : décisions d'Émilien du 11 déc. (écrans un champ par écran, maquette A de l'écran légal).

- R1 : une action principale en violet par écran : coché.
- R2 : au plus 7 éléments : coché (écran légal : 3 lignes, 1 case, 1 bouton).
- R3 : un champ par écran : coché.
- R4 : « Mot de passe oublié » est un lien discret, aucune action destructrice : coché.
- R5 : mots courts, « Mot de passe oublié » sans « ? » partout (fr et EN) : coché.
- R6 : espacements 12 px (`.bsView` gap) : coché.
- R7 : cibles 44 px (lignes `.bsRow` min-height 44) : coché ; texte 13 px au moins : coché.
- R8, R9 : un écran retiré (deux champs + case), deux ajoutés en échange d'un seul champ ; « Face ID » bouton retiré, phrase « Entrez votre mot de passe » retirée : coché.
- R10 : captures + checklist : fournis.
- R11/R12 : aucune couleur nouvelle ; `#F3EEE8`, `#C4B9E6` et le filet `rgba(243,238,232,.12)` déjà présents dans le même bloc de styles : coché.
- R13 : ✕ en haut à droite sur chaque écran, aucun Retour : coché.
- R14/R17 : verre existant de la feuille, aucun fond plein ajouté : coché.
- R15, R16 : sans objet.
- R18, R19, R20, R21, R23, R24, R26, R27 : sans objet (pas de barre des volets, de réglages, de pagination ni de flèche de dépliage).
- R22 : lignes de l'écran légal d'un bord à l'autre de la cellule, sans carte : coché.
- R25 : sans objet (pas de marque secondaire).
- R28 : pas de confirmation native ; Quitter = ✕ violet : coché.
- R29 : œil (`cmpEye`) et ✕ (`cmpClose`) réutilisés, jamais recopiés ; `.bsRow` est un style de ligne local de la feuille : à rapprocher d'un composant de liste partagé si Émilien le demande.
- F1 à F5 : sans objet (aucun onglet, aucune fusion de fonction) ; F2 : la proposition « Activer Face ID ? » vit à un seul endroit (étape Détails), retirée de la création du mot de passe et de la connexion.
- Écart connu : le rendu « case cochée = carré violet + ✓ sombre » de `claude/code-ouverture-et-accepte` n'est pas sur staging ; la case garde son rendu actuel (verre) ; non redéfini ici.
