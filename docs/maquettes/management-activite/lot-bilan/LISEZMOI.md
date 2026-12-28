# Management : lot « Produits et prix du bilan de fin de journée » (28 déc. 2026)
Branche `claude/team-bilan`. Fiche : `docs/fonctionnalites/management.md`. Checklist : `checklist.md`. Captures : `plan-<écran>-390|360.png` (avant, staging) et `final-<écran>-390|360.png` (après).

## Demande d’Émilien (tâche 2 du chantier Team, citée telle quelle depuis `docs/fonctionnalites/CHANTIER-TEAM.md`)
« **2. Bilan de fin de journée avec de vrais produits.**
Constat : les produits sont codés en dur (`var PR` dans `public/js/management.js`).
Fini quand : la Direction ajoute, modifie et supprime produits et prix dans les réglages du module, enregistrés dans le document de l’activité et validés par le serveur ; aucun produit d’exemple ; état vide clair ; un bilan déjà envoyé garde son total même si un prix change. »

## Contenu du lot
- Nouvelle ligne **« Produits et prix »** dans Réglages du module (Direction seulement) ; page de liste : un produit = nom + prix, « Ajouter un produit », toucher un produit pour le modifier ou le supprimer (confirmation). Document de l’activité : `doc.PROD = [{ id, n, p }]`, validé par le serveur (nom 1 à 60 caractères, prix de 0 à 1 000 000, 100 produits au plus, ids uniques).
- Plus aucun produit par défaut : l’état vide est écrit (réglages et écran de bilan). Le Responsable voit un message neutre ; la Direction y trouve un lien vers les réglages.
- Le bilan envoyé est une **copie figée** `BIL[site] = { l: [{ n, p, q }], t }` : changer un prix ou supprimer un produit ensuite ne change pas son total. Le total est recalculé côté serveur. Les anciens bilans `{ idProduit: quantité }` restent lus avec les prix d’exemple d’origine.

## Plan (R30), honnêtement
Pas de maquette séparée : la page « Produits et prix » **réutilise les composants de « Postes »** (`edBlk`, `vrow`, `edForm`, confirmation de suppression `TMT.ui.confirm`) ; seul le formulaire (nom + prix) est propre à ce lot. Le plan = les captures `plan-*` de l’écran de bilan de `origin/staging` (338ba67) avec ses **quatre produits d’exemple codés en dur** (Baguette, Croissant, Pain au levain, Éclair), vu par le Responsable (accueil, saisie, bilan envoyé).
- Captures finales : Réglages › Produits et prix (vide, ajout, liste, modification, confirmation de suppression), bilan vide vu par le Responsable, saisie, accueil du Responsable avec bilan envoyé, et accueil avec un ancien bilan `{ id: quantité }`.
- Données de test fictives : activité de test, deux sites, Marc Roy Responsable relié par une invitation réelle (compte « Sam »), Direction = compte d’Émilien de test.

## Vérifications faites (navigateur réel, Chromium, 390 et 360 px, sauvegarde temporaire)
21 contrôles, tous réussis sauf une ligne expliquée plus bas : état vide ; ajout de 3 produits (enregistrés côté serveur avec identifiants) ; modification d’un prix (6 $) ; suppression avec confirmation ; bilan vide (message neutre) puis saisie 10 baguettes, 5 croissants, 2 pains au levain → **35,00 $** affiché et enregistré (`t = 35`, trois lignes figées) ; prix passé à 9 $ puis produit supprimé : le bilan envoyé garde 35,00 $ et ses 3 lignes ; un ancien bilan `{ bag: 10, cro: 5 }` (accepté par le serveur) s’affiche « Reçu : 23,00 $ » ; aucune erreur JavaScript de page.
Tests : `node test/management-test.js` 250 réussis, 0 échec ; `check-fiches` OK ; suite complète 310 réussis, 43 échecs sur la branche contre 308 et 45 sur `staging` extrait : **aucun échec propre à la branche** (ces 43 échecs sont aussi rouges sur staging ; cause non analysée ici, `trade-tracker` n’a pas de `node_modules` dans cet environnement).

## Limites et défauts relevés (non corrigés, aucun code touché par ce rapport)
- **Écran périmé de la Direction** (corrigé le 27 déc. 2026) : après un 409, `mergeOwned(local, server, base)` (`public/js/management-merge.js`) fait une fusion à trois voies (`base` = dernier document synchronisé) : le serveur fait foi pour les liens de comptes, `BIL`, `ABS`, `LOG` (entrées locales non envoyées en tête) et l’état des tâches modifié par opération ; le brouillon local garde la configuration et ce que la Direction a changé elle-même ; une tâche supprimée localement reste supprimée sauf si le serveur l’a modifiée depuis. Sans `base`, repli : état des tâches (st, doneAt, aheadH, blockedAt, blockedH, msg, co) repris du serveur. Tests dans `test/management-test.js`.
- **Lien vers les réglages sur l’écran de bilan** : il s’affiche pour `S.role === 'dir'`, or l’écran n’est atteint que par la carte du Responsable (rôle `resp`, y compris en aperçu de la Direction) : d’après le code, la Direction ne le voit jamais. Non vérifié en navigateur.
- Le sous-titre du bilan vide nomme « Julie Lambert » (premier employé non responsable du site) : comportement existant.
- Le Responsable voit une réponse 403 de `GET /api/management?activityId=…` avant l’acceptation de son invitation : identique sur staging, sans lien avec ce lot.
