# Comptabilité — envoi par courriel, structure (24 déc. 2026)

Besoin de Gaspard 24 déc. : envoyer factures et relances depuis l'app avec son courriel pro et sa signature. Feu vert général d'Émilien sur Capitale relayé par Gaspard. Fournisseur NON choisi (coût et Loi 25 : décision d'Émilien, questions dans `docs/produit/comptabilite-courriel-questions.md`).

Livré : fournisseur « simulé » seulement (aucun appel réseau, ni Resend ni mail.js), réglages par activité (expéditeur, nom affiché, répondre à, signature saisie par l'utilisateur, Cci à soi), modèles de facture et de relance, aperçu modifiable, bouton « Envoyer par courriel » (détail d'une facture émise, fenêtre Relance), journal sans corps ni signature, export Loi 25, cascade de suppression. Envoi toujours sur geste explicite, une seule adresse, en-têtes protégés contre l'injection. Tant que le fournisseur est simulé l'écran dit « Envoi simulé : aucun courriel n'est parti. Un fournisseur doit être connecté. » avant et après l'envoi. Pas d'envoi automatique des récurrentes.

Captures 390 et 360 px (30) : détail, aperçu, erreur sans expéditeur, réglages vides et remplis, après envoi simulé, ligne d'envoi, Relance. Aucun débordement du document. Après les captures, le message d'erreur ou de résultat de l'aperçu a été placé AU-DESSUS du bouton Envoyer (il était hors écran) : les captures 03 et 07 montrent l'ancien emplacement.

Points connus : l'en-tête des fenêtres de la Comptabilité déborde de 6 px (existant, hors de ce lot) ; les boutons flottants « + » et « N » chevauchent le bas des fenêtres (général) ; l'adresse du client s'affiche en entier dans la ligne du journal.

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement, aucune couleur, vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
