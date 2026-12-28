# Feuille de route Comptabilité pour Claude Code

27 déc. 2026 · Émilien Morel-Obaton (document source : artefact « Feuille de route Comptabilité pour Claude Code »).

## Mode d'emploi
Ce fichier vit sous `docs/compta/feuille-de-route.md`. Lire CLAUDE.md, `docs/produit/etat.md`, `docs/fonctionnalites/comptabilite.md`, puis ce fichier : prendre la première tâche non cochée de « Suivi », la réaliser en entier selon les règles ci-dessous, la cocher, passer à la suivante sans demander de confirmation. Si une tâche est bloquée, noter la raison sous sa ligne et passer à la suivante qui n'en dépend pas. Ne jamais toucher à `main` ni exécuter la section « Décisions réservées ». Après une interruption, reprendre à la première case non cochée.

## Boucle pour chaque tâche
1. Mettre `staging` à jour et vérifier dans le code que la fonction n'existe pas déjà.
2. Créer la branche `claude/compta-<sujet>` (et son worktree).
3. Changement d'écran : d'abord la capture du plan (R30).
4. Développer, faire vérifier par l'agent `testeur` et contrôler par l'agent `relecteur`.
5. Fusionner vers `staging` seulement si les tests et le contrôle « Garde-fous staging » sont verts.
6. Mettre à jour `docs/fonctionnalites/comptabilite.md` et `docs/produit/etat.md`, puis cocher la tâche ici.
7. Passer à la tâche suivante.

## Règles à respecter
Les règles de `CLAUDE.md` priment. Ce document vaut demande explicite pour les écrans et boutons nécessaires aux tâches listées, et pour elles seulement.
- Le journal reste immuable : aucune écriture modifiée ni supprimée, correction par écriture inverse.
- Chaque écriture est équilibrée, montants en cents entiers, mois verrouillés respectés.
- Chaque requête est filtrée par utilisateur et par activité, module allumé (sinon 403).
- Toute nouvelle table est incluse dans l'export et la suppression du compte (Loi 25).
- Migrations idempotentes, sans destruction de données existantes.
- Interface au vouvoiement, en mode sombre, captures à 390 et 360 px.
- Une tâche = un ajout simple, sans option ni réglage en plus.
- Aucune dépense, aucun abonnement, aucun envoi de données à un tiers.
- Chaque tâche ajoute ou complète un test `test/fonctionnel-compta-*.js`, et `node test/run-tests.js` passe.
- Zone partagée avec Gaspard : lire « Qui travaille sur quoi » dans `etat.md` avant de commencer.

## Suivi
Ordre qui tient compte des dépendances.
- [x] T01 · Rapport TPS/TVQ (27 déc., staging)
- [x] T02 · Plan comptable modifiable (27 déc., staging)
- [x] T03 · Écriture de journal manuelle (27 déc., staging)
- [x] T04 · Soldes de départ (après T02 et T03) (27 déc., staging)
- [x] T05 · Bilan comptable (après T04) (27 déc., staging)
- [x] T06 · Rapprochement bancaire par CSV (après T02) (27 déc., staging)
- [x] T07 · Accès comptable en lecture seule (28 déc., staging)
- [x] T08 · Paiements partiels et acomptes (28 déc., staging)
- [x] T09 · Notes de crédit (après T08) (28 déc., staging)
- [x] T10 · Plusieurs justificatifs par saisie (28 déc., staging)
- [x] T11 · Ventes hors facture (bilan de fin de journée) (28 déc., staging)
- [x] T12 · Facture à partir du temps (28 déc., staging)
- [x] T13 · Clôture d'exercice et dossier de fin d'année (après T05) (28 déc., staging)
- [x] T14 · Factures récurrentes : autres fréquences (28 déc., staging)
- [x] T15 · Pièce jointe aux factures et soumissions (28 déc., staging)
- [x] T16 · Immobilisations et amortissement (après T02)
- [x] T17 · Plusieurs devises (après T06)
- [ ] T18 · Stocks (après T02)

## Détail des tâches
- **T01 · Rapport TPS/TVQ** — Dans Résultats, afficher pour la période choisie les taxes perçues (2200, 2210), récupérables (1300, 1310) et le solde net, avec export CSV et PDF. *Terminé quand :* les totaux égalent ceux du journal, annulations comprises.
- **T02 · Plan comptable modifiable** — Ajouter, renommer et masquer des comptes par activité, avec numéro et type. Les comptes du moteur (banque, taxes, clients, fournisseurs) restent protégés. *Terminé quand :* un nouveau compte fonctionne dans les saisies, le budget, les résultats et les exports, et les anciennes écritures sont inchangées.
- **T03 · Écriture de journal manuelle** — Date, libellé et au moins deux lignes débit ou crédit. *Terminé quand :* une écriture déséquilibrée ou dans un mois verrouillé est refusée, et l'annulation fonctionne.
- **T04 · Soldes de départ** — Soldes des comptes à la date de début, en une écriture d'ouverture équilibrée avec 3000 Capital. *Terminé quand :* les soldes apparaissent au journal et ne faussent pas les résultats.
- **T05 · Bilan comptable** — Nouvelle sous-page « Bilan » : actif, passif et capitaux propres à une date, résultat cumulé inclus, avec export. *Terminé quand :* actif = passif + capitaux propres sur les données de test.
- **T06 · Rapprochement bancaire par CSV** — Importer un relevé, proposer les correspondances par montant et date, faire valider chaque ligne par l'utilisateur, créer les saisies manquantes. *Terminé quand :* un second import ne crée aucun doublon et l'écart avec le compte 1010 est affiché.
- **T07 · Accès comptable en lecture seule** — Inviter un compte Noèsis existant sur une activité ; il consulte et exporte, sans rien écrire ; accès révocable. *Terminé quand :* toute écriture par l'invité renvoie 403 et la révocation est immédiate.
- **T08 · Paiements partiels et acomptes** — Plusieurs paiements par facture et par achat, solde restant affiché. *Terminé quand :* un total payé supérieur au dû est refusé et les retards portent sur le solde.
- **T09 · Notes de crédit** — Corriger tout ou partie d'une facture émise par une note numérotée qui inverse la vente et les taxes. *Terminé quand :* le solde client, le rapport TPS/TVQ et les résultats en tiennent compte.
- **T10 · Plusieurs justificatifs par saisie** — Plusieurs fichiers, Remplacer et Retirer. *Terminé quand :* contrôles de type et de taille actifs, un mois verrouillé n'autorise que l'ajout.
- **T11 · Ventes hors facture** — Ventes d'une journée (comptant, carte, taxes, écart de caisse) qui soldent le compte 1030 ; partir de `docs/maquettes/comptabilite.html`. *Terminé quand :* les ventes apparaissent dans les résultats sans double compte avec les factures.
- **T12 · Facture à partir du temps** — Brouillon prérempli avec les heures du chrono d'une période et un taux horaire ; l'utilisateur valide. *Terminé quand :* les heures déjà facturées ne sont pas reproposées.
- **T13 · Clôture d'exercice et dossier de fin d'année** — Verrouiller l'exercice, reporter le résultat, exporter journal, états, rapport de taxes et justificatifs. *Terminé quand :* les soldes d'ouverture de l'année suivante sont justes ; traitement marqué « à valider par un comptable ».
- **T14 · Factures récurrentes : autres fréquences** — Hebdomadaire, trimestrielle, annuelle, toujours en brouillon. *Terminé quand :* aucun doublon, modèles mensuels existants inchangés.
- **T15 · Pièce jointe aux factures et soumissions** — Un fichier par document, mêmes contrôles que les justificatifs. *Terminé quand :* le fichier est exporté et supprimé avec le compte.
- **T16 · Immobilisations et amortissement** — Registre des biens et amortissement linéaire en écritures. *Terminé quand :* le bilan montre la valeur nette.
- **T17 · Plusieurs devises** — Saisie en devise étrangère avec taux entré à la main, gain ou perte de change au paiement. *Terminé quand :* le journal reste équilibré en CAD.
- **T18 · Stocks** — Articles, quantités, entrées, sorties et pertes, liés aux comptes 1200, 5000 et 5100. *Terminé quand :* la valeur du stock égale le solde du compte 1200.

## Décisions réservées à Émilien et Gaspard
Claude Code n'exécute pas ces points tant que la décision n'est pas inscrite ici.
| Sujet | Décision à prendre |
|---|---|
| Envoi réel des courriels | Fournisseur, coût et conformité Loi 25 (voir `docs/produit/comptabilite-courriel-questions.md`) |
| Lecture automatique des reçus | Service utilisé, coût et envoi des images à un tiers |
| Connexion directe aux banques | Fournisseur payant et conformité |
| Paie | Service de paie à relier |
| Saisie rapide | Remettre ou non le bouton, retiré avec le menu Outils |
| Comparaison avec la période précédente | Remettre ou non cet affichage, retiré avec le menu Outils |
| Traitement comptable et fiscal | Validation par un comptable avant la mise en production |
| Passage en production | Fusion de `staging` vers `main` après vos essais |
