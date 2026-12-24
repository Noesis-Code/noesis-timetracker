# Maquette « Connexions » (24 déc. 2026) — à valider par Émilien, aucun code d'écran

Captures 390 px et 360 px faites sur la VRAIE app (vrais composants de Réglages, pop-up, interrupteur, confirmation), contenu inséré par `generer.js` ; rien n'est modifié dans `public/`. Banque, Questrade, Meta : un seul parcours.

| # | Capture | Ce qu'on y voit |
|---|---|---|
| 01 | `01-reglages` | Nouvelle ligne « Connexions » (Banque, courtier, Meta) sous « Mes données » |
| 02 | `02-liste-vide` | Trois lignes « Non connecté » ; mention « lecture seule, jamais votre mot de passe » |
| 03 | `03-consentement` | Pop-up : ce qui est lu, interrupteur d'autorisation, bouton « Continuer vers Questrade » |
| 04 | `04-connecte` | Questrade « Connecté · il y a 2 h » |
| 05 | `05-detail` | Compte, accès, date d'autorisation, mise à jour ; « Actualiser » ; « Retirer la connexion » en bas, en rouge |
| 06 | `06-reconnecter` | Jeton refusé : message clair, bouton « Reconnecter » |
| 07 | `07-retrait` | Confirmation réelle (`TMT.ui.confirm`), « Retirer » en rouge |

## À valider (rien de nouveau sans Émilien)
1. Une ligne « Connexions » dans Réglages (R9 : l'importation de calendrier de « Mes données » est aussi une connexion ; F2 propose qu'elle migre ici plus tard, sans rien retirer maintenant).
2. Les textes, au vouvoiement. **Le texte de consentement est un exemple : sa rédaction légale (Loi 25) reste à Émilien.**
3. Hauteur du pop-up : celle du composant existant (80 % de l'écran).

## Checklist (R1 à R9, R11 à R29, R37 à R64 pertinentes)
R1 [x] une action principale par écran (la liste n'en a aucune, le pop-up une). R2 [x] 3 lignes et 1 phrase. R3 [x] espace, pas de trait ajouté. R4 [x] « Retirer » seul en bas. R5 [x] mots courts. R6 [x] 8/12/16/24 px. R7 [x] 44 px, texte ≥ 13 px. R8 [x] aucune option affichée. R9 [ ] une ligne ajoutée à Réglages, aucune retirée : justifiée par la demande de Gaspard, à valider. R11-R12 [x] violet seul ; rouge pour retirer ; aucun état en couleur (« À reconnecter » est du texte). R13 [x] ✕ en haut à droite des pop-up ; « ‹ Retour » comme les autres sous-écrans. R14, R31, R59 [x] composants de verre existants. R15 [x] aucune icône nouvelle. R17, R24 [x] aucun verre fort. R23, R29 [x] aucun composant recopié. R28 [x] confirmation `TMT.ui.confirm`. R37 [x] icônes sans cadre. R38 [x] titre de sous-écran, pas de titre de module. R43 [x] retrait avec confirmation. R51 [x] dernière ligne sans trait. R52 [x] bouton actif ; l'état inactif (interrupteur éteint) reprend le violet pâle du composant. R57 [x] vouvoiement. R61 [x] texte à gauche. R64 [ ] à mesurer au codage.
F1 [x] aucun onglet. F2 [~] voir point 1. F4-F5 [x] rien retiré.

## Pas encore décidé
Banque : Flinks fait saisir le mot de passe dans sa fenêtre (contraire à « jamais de mot de passe d'un tiers ») : décision d'Émilien avant de brancher. Voir `connexions-comparatif.md`.

## Écran réel (24 déc. 2026, staging) : `ui-*.png` et `verifier.js`
Codé dans `public/js/connexions.js` (+ `css/connexions.css`, ligne dans `index.html`, assets dans `sw.js`). La ligne reste MASQUÉE tant qu'aucun fournisseur n'est ouvert au compte (liste d'accès + clés) : rien ne change pour les autres. `node docs/produit/connexions-visuels/verifier.js` rejoue tout le parcours dans Chromium (390 et 360 px) avec le fournisseur fictif : 30 vérifications.
Écarts avec la maquette (R64) : (1) le pop-up est compact (hauteur du contenu), la maquette montrait 80 % de l'écran ; (2) un message « Connexion établie. » / « La connexion a échoué. Réessayez. » s'affiche en haut de la liste au retour du fournisseur (absent de la maquette, nécessaire) ; (3) le fournisseur fictif remplace Banque, Questrade et Meta tant que les vrais fournisseurs ne sont pas branchés ; (4) « Reconnecter » relance la connexion sans redemander le consentement déjà donné. Le sous-écran « ‹ Retour » vient du mécanisme standard de Réglages (la ligne est une section dépliable que l'app présente en sous-écran), donc identique à la maquette.

