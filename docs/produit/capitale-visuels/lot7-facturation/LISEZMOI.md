# Comptabilité, lot 7 « Facturation aux clients » : captures du code (23 déc. 2026)

Captures réelles à 390 px et 360 px (`-390.png`, `-360.png`), données de démonstration. Avant/après : `00-avant-saisies` (origin/staging, 4 sous-pages) et `00-apres-saisies` (5 sous-pages, « Facturation » ajoutée). Tout le reste est NOUVEAU.

- `01` Factures (filtre Toutes / À recevoir / En retard / Payées) ; `02` filtre « En retard » ; `03` brouillon (Émettre, Modifier, Aperçu / PDF) ; `03b` facture en retard (date de paiement, Marquer payée, Relance, Annuler) ; `04` texte de relance à copier
- `05` nouvelle facture (client, dates, lignes, taxes, total calculé) ; `06` Soumissions ; `07` détail d'une soumission (statut, Transformer en facture) ; `08` Clients ; `09` fiche client (Archiver, Supprimer refusé si des documents existent) ; `10` Mes mentions ; `11` Saisies : la vente d'une facture émise apparaît (type « Vente »)

## Règles de fonctionnement
Montants en centimes, taxes par le moteur de `compta.js` (TPS 5 %, TVQ 9,975 %). Numéro `F-AAAA-001` / `S-AAAA-001` attribué à l'ÉMISSION (un brouillon supprimé ne laisse aucun trou), continu par activité et par année, jamais réutilisé : une facture annulée garde son numéro (statut « annulée »). Émission = vente au journal (D 1100 Comptes clients / C 4000 Ventes, 2200, 2210), refusée (409) si le mois est verrouillé. Paiement = D 1010 / C 1100. « En retard » est calculé (échéance dépassée), « Expirée » aussi (soumission). Une facture émise ne se modifie plus (annulation = écritures inverses + nouvelle facture). Une soumission ne touche jamais le journal. PDF : page HTML imprimable (« Enregistrer en PDF », même mécanisme que l'export Comptabilité, aucune dépendance), générée à la volée, jamais stockée. Relance : texte à copier, aucun courriel envoyé, aucune donnée à un tiers.

## Mentions légales : à valider par Émilien / Gaspard
Le PDF ne porte QUE ce que l'utilisateur saisit dans « Mes mentions » (nom, adresse, courriel, n° TPS / TVQ) ; aucun numéro ni texte légal n'est inventé ni prérempli. Les mentions exigées sur une facture dépendent de la juridiction (Québec, autres provinces, autres pays) : à valider par Émilien / Gaspard avant tout usage réel.

## Checklist R1–R29 (résumé)
R1–R10 ok : une action principale par fenêtre (violet), sélecteur et filtre repliés dans `.cmpSeg`, 5 éléments par écran (sélecteur, filtre, Nouvelle…, liste, Mes mentions), actions rares en bas et en rouge avec confirmation, aucune option ajoutée hors demande. R11–R13 ok : palette en place, ✕ en haut à droite de chaque fenêtre. R14–R28 ok : composants existants (`modal()` de compta.js, `TMT.ui.addBtn/removeBtn/confirm`, `.cmpSeg`, `.cmpBtn`, `.comptaLine`, `.comptaField`), cibles 44 px, texte 14 px au moins, vouvoiement. R29 ok : `TMT.ui.dockEnregistrer` réutilisé, rien recopié. R50 ok (Enregistrer décollé), R51 ok.
Écarts justifiés : (1) la rangée des sous-pages passe à 14 px avec 8 px d'écart pour que cinq mots tiennent à 360 px (css/compta-factures.css) ; (2) retirer une ligne dans l'éditeur d'une facture BROUILLON ne demande pas de confirmation (rien n'est enregistré avant « Enregistrer ») ; (3) les champs de date gardent l'aspect de ceux de « Nouvelle saisie » (même composant).

## R30
Plan visuel = besoins de Gaspard du 22 déc. 2026 (`../../comptabilite-besoins.md`) et feu vert général d'Émilien sur Capitale relayé par Gaspard. Oui visuel d'Émilien à confirmer avant main.
