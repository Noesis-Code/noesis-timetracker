# Comptabilité — Outils : Exporter (icône ↓) (groupe g5)

La pilule « Outils » a été retirée (27 déc. 2026) : « Outils » = l’icône d’export à droite du menu des pages (`public/js/compta.js` l. 1322).

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Exporter (période, pages, format) | 3 | 3 | 3 | 4 | 4 | 3,5 | à retoucher | exporter-390 |

## Exporter — à retoucher
- **Problème 1 (a)** : le bouton n’a **aucun libellé** : seule une icône « télécharger » 44×44 px (nom accessible « Exporter », rien à l’écran). L’utilisateur ne sait pas ce qu’elle fait. Ajouter le mot « Exporter » à côté de l’icône ; effort petit ; `compta.js` (`comptaExportBtn`).
- **Problème 2 (c)** : 5 granularités (Jour, Sem., Période, Mois, Année) + 8 interrupteurs de pages + PDF/CSV = 15 contrôles dans une fenêtre qui défile (726 px) ; seul « Accueil » est coché au départ. Présélectionner la page affichée, retirer « Période » et « Sem. » ; effort petit.
- **Problème 3 (b)** : « Rapport TPS/TVQ » n’existe pas comme page du menu ; la phrase « choisissez Imprimer, puis Enregistrer en PDF » décrit une manœuvre du navigateur. Reformuler : « Le PDF s’ouvre : touchez Partager > Enregistrer » ; effort petit.

## Bien fait
- Bouton « Exporter » fixe en bas, ✕ en haut à droite, aucune action destructrice.
- Les autres anciens « outils » (comparer, saisie rapide) sont retirés : ne pas les remettre.

## Remarque transversale
- La fenêtre « Courriel et signature » (Facturation) propose « Copie cachée à moi-même » et « Répondre à » : réglages à retirer (utiliser le courriel du compte). Voir fiche Facturation.
