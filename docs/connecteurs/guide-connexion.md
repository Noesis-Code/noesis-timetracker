# Guide : connecter un connecteur

Index et modèle commun (27 déc. 2026). **Une fiche par connecteur**, dans `docs/connecteurs/<id>.md`, écrite quand le connecteur est réellement branché. Vouvoiement (R57), phrases courtes, aucune capture de données personnelles.

## Connecteurs
| Connecteur | Fiche | État |
|---|---|---|
| Questrade (courtier, lecture seule) | `questrade.md` | Branché sur staging (bouton + jeton manuel) |
| Banque | `banque.md` | À écrire au branchement (fournisseur à décider par Émilien) |
| Meta Business | `meta.md` | À écrire au branchement (application Meta à décider par Émilien) |

## Modèle d'une fiche (mêmes titres, dans cet ordre)
1. **À quoi ça sert** : ce que vous voyez dans l'application une fois connecté.
2. **Ce que Noèsis lit / ne fait jamais** : la liste exacte des données lues ; ce qui est impossible (acheter, vendre, publier, déplacer de l'argent).
3. **Avant de commencer** : compte nécessaire, droits, ce qu'il faut avoir sous la main.
4. **Étapes** : numérotées, une action par étape, avec les mots exacts des boutons de l'application.
5. **Retirer l'accès** : dans l'application ET chez le fournisseur ; ce qui est effacé.
6. **Si ça ne marche pas** : message affiché → cause probable → quoi faire.

## Règles
- Les mots des boutons et des messages sont ceux de l'écran (`public/`) : un changement de texte à l'écran se répercute dans la fiche.
- Une fiche ne promet rien que le connecteur ne fait pas aujourd'hui.
- Aucun secret (clé, jeton, identifiant client) dans une fiche.
