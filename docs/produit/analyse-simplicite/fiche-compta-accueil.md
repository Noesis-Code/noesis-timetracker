# Comptabilité — Accueil et menu des sous-pages (groupe g5)

Mesures : 390 et 360 px, données GMO (fictives) et activité vide. Captures : `captures/g5/`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Accueil (chiffres du jour/mois) | 3 | 3 | 3 | 3 | 3 | 3,0 | à retoucher | accueil-390, accueil-360 |
| Menu des sous-pages (7 entrées) | 3 | 3 | 3 | 3 | 4 | 3,0 | à retoucher | tiroir-390, accueil-390 |

## Accueil — à retoucher
- **Problème 1** : deux sélecteurs de période (« Déc. 2026 ‹ › » en haut, « ‹ Aujourd’hui › » sous « Ventes et factures »). Sur GMO, « Factures émises 0 · 0,00 $ » (aujourd’hui) côtoie « À recevoir 38 699,45 $ » (total) et « Ventes 28 420 $ » (mois) : trois périodes sans le dire.
  Correction la plus simple : retirer le sélecteur « Aujourd’hui » (garder le mois du haut) et nommer le bloc « Factures » ; effort petit ; `public/js/compta.js` (pageHome, l. 265).
- **Problème 2** : phrase d’aide « alimentées par les factures et le Bilan de fin de journée » (3e nom du « Bilan » : page Bilan, saisie « Bilan du jour »). Retirer la phrase ; effort petit ; `compta.js`.
- **Problème 3** : à vide, six lignes à « 0,00 $ » et un « — » (« après les premières ventes ») sans geste proposé. Remplacer l’ensemble par une phrase + un bouton « Créer une facture » (vers Facturation) tant qu’aucune saisie n’existe ; effort moyen ; `compta.js`.
- **Problème 4** : le bouton d’activité mesure 176×35 px (< 44) ; la puce de page « Accueil » est grise alors que les autres pages sont violettes : l’accent désigne la page, pas l’action (+ Saisir est gris). Hauteur 44 px et même style pour toutes les pages ; effort petit ; `css/compta.css`.

## Menu des sous-pages — à retoucher
- **Problème** : 7 entrées (Accueil, Saisies, Journal, Résultats, Bilan, Facturation, Budget) au même poids ; « Bilan » (page) et « Bilan du jour » (saisie) ; pas d’entrée « Factures » : la tâche la plus fréquente d’un nouvel utilisateur est au 6e rang.
  Correction : remonter Facturation en 2e position, regrouper Journal/Bilan sous « Pour votre comptable » ; effort petit ; tableau `PAGES` de `compta.js` l. 23.

## Bien fait (ne pas toucher)
- Navigation du mois (‹ ›) à 44×44 ; aucun texte < 13 px ni débordement horizontal mesuré à 360 px ; contrastes calculés ≥ 6,9:1 pour le texte secondaire.
- Accès par le tiroir « Volets » : 2 touches depuis n’importe quel écran (`tiroir-390`).
