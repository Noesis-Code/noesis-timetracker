## Ce que ça change (2 lignes)

## Écran touché (design)
- [ ] Aucun fichier de `public/` touché (sinon remplir ce qui suit)
- [ ] Maquette validée par Émilien AVANT le code (lien ou capture)
- [ ] Capture à 390 px et 360 px de chaque écran touché
- [ ] Checklist de `docs/regles/regles-rangement.md` (R1 à R30) cochée, ou chaque règle non respectée justifiée en une phrase
- [ ] Aucune couleur, bouton, option ou écran nouveau non demandé
- [ ] Nouveauté visuelle : à ajouter dans `docs/produit/design.md` seulement après validation d'Émilien

## Relecture automatique
Relecteur : (verdict de l'agent `relecteur`, OK ou problèmes corrigés)

## Vérifications
- [ ] `node --check` sur chaque `.js` touché, `node test/run-tests.js` sans nouvel échec
- [ ] `git diff origin/staging` ne contient que le voulu
- [ ] `docs/produit/etat.md` mis à jour

La session qui a ouvert la demande se relit seule avec l'agent `relecteur`, fusionne vers `staging` quand le contrôle « Garde-fous staging » est vert, sans attendre Émilien. Il valide sur `staging` avant `main`.
