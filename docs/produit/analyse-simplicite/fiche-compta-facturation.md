# Comptabilité — Facturation : émettre et suivre une facture (groupe g5)

Scénario 5 joué en entier (voir `captures/g5/scenarios.md`). Fichiers : `public/js/compta-factures.js`, `css/compta-factures.css`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Facturation (liste, 4 onglets) | 3 | 3 | 2 | 3 | 3 | 3,0 | à retoucher | factu-vide-390/360, factu-390 |
| Nouveau client | 4 | 3 | 4 | 3 | 4 | 3,5 | à retoucher | client-nouveau-390 |
| Nouvelle facture (formulaire) | 4 | 3 | 3 | 3 | 4 | 3,5 | à retoucher | facture-form-390/360 |
| Facture brouillon / émise (détail) | 3 | 3 | 2 | 2 | 3 | 2,5 | à refaire | facture-detail-390, facture-emise-390/360 |
| Envoi par courriel | 3 | 2 | 3 | 1 | 3 | 2,5 | à refaire | facture-envoyer-390 |

## Liste — à retoucher
- **Problème** : à vide, 17 commandes (4 onglets, 6 pastilles, recherche, tri, 4 boutons) et « Aucune facture. » seul. Retirer pastilles, recherche et tri tant qu’il y a moins de 5 factures ; remplacer le vide par « Créez votre première facture » ; effort moyen ; `compta-factures.js` (render, l. ~550). « Achats » (factures à payer) cohabite avec « Ventes » : onglet à sortir de Facturation (la page Saisies traite déjà les achats).
- Statut dit de deux façons : pastille « À envoyer » / carte « brouillon » ; « à recevoir » / « En retard ». Un seul mot partout (« À envoyer »).

## Nouveau client / Nouvelle facture — à retoucher
- Nouveau client : 4 champs dont « N° de taxes » (jargon, facultatif) ; seul le nom est requis. Retirer l’adresse et le n° de taxes du formulaire initial ; effort petit. Après l’enregistrement la fenêtre se ferme sans revenir à la facture : il faut retoucher « Nouvelle facture » (touches 8-9). Rouvrir la facture avec le client choisi ; effort petit.
- Facture : 9 champs (Client, Date, Échéance préremplie +30 j sans explication, Devise USD/EUR/GBP, Description, Quantité, Prix, Taxes, Notes). Retirer Devise et Notes du premier plan (« Options ») ; effort petit. Champs `input` en bordure native inset (cf. `css/compta-commun.css` l. 28) ; ✕ 32×32 px.

## Détail / envoi — à refaire
- **Problème 1** : « Émettre la facture » (verbe comptable) agit sans confirmation, sans message ; le numéro F-2026-001 apparaît seul. Une facture émise ne se modifie plus : à dire avant. Renommer « Finaliser la facture » + confirmation d’une ligne ; effort petit.
- **Problème 2** : une facture émise propose 8 actions ; le seul bouton violet est « Enregistrer un paiement », alors que l’étape suivante est « Envoyer par courriel », plus bas (hors écran à 390 px). Mettre « Envoyer » en premier, regrouper Note de crédit / Relance / Répéter / Annuler dans « Plus » ; effort moyen ; `compta-factures.js` l. 94-107.
- **Problème 3 (impasse)** : « Envoyer » répond « Renseignez d’abord votre adresse d’expéditeur (Courriel et signature) » : il faut fermer, descendre en bas de la liste, ouvrir « Courriel et signature », puis revenir (≥ 8 touches). Remplir l’expéditeur avec le courriel du compte et ne rien demander ; effort moyen.
- Bandeau « Envoi simulé : aucun courriel n’est parti. Un fournisseur doit être connecté. » (« fournisseur » = service de courriel) : à retirer hors test ou reformuler.
