# Fiche Communauté (volet « Client » du menu, section « Communauté ») — groupe g2
Captures `captures/g2/` (390 et 360 px). Justifications : `captures/g2/justifications-communaute.tsv`.

| Écran | a | b | c | d | e | Global | Verdict | Capture |
|---|---|---|---|---|---|---|---|---|
| Membres (fil) | 3 | 3,5 | 3,5 | 3 | 3,5 | 3,5 | à retoucher | communaute-390/360 |
| Communautés (vide) | 3,5 | 3,5 | 2,5 | 3 | 3,5 | 3,0 | à retoucher | communaute-communautes-390 |
| Réseau personnel | 2,5 | 2 | 3 | 3 | 3 | 2,5 | à refaire | communaute-reseau-390 |
| Profil d'un membre | 3,5 | 3,5 | 3 | 3,5 | 3,5 | 3,5 | à retoucher | communaute-profil-390/360 |

**Membres** — le menu appelle la section « Communauté » et la ligne « Client » (deux mots pour le même volet) ; l'écran n'a pas de titre (R38) : 5 pastilles « A S J L N » (initiales seules, noms absents) puis un fil de publications ; rien ne dit « voici vos abonnés » et aucun champ de publication n'est visible. Points de pagination 17 × 44 px (rond 6 px). La « + » du menu recouvre la 1re ligne en bas. Correction : noms sous les pastilles ; mot unique « Communauté » partout (menu, aria) ; un texte d'amorce sur le fil vide. Effort : petit. `public/js/barre-volets.js` (libellé), `public/js/membres-ui.js`.

**Communautés (vide)** — « Aucune communauté pour l'instant. » + bouton « Créer une communauté » 155 × 29 px en 12 px (< 13 px, < 44 px) ; ne dit pas à quoi sert une communauté. Correction : bouton 44 px / 15 px et une phrase d'usage. Effort : petit. `public/app.js` (page Communautés), `public/styles.css`.

**Réseau personnel** — vocabulaire d'analyste : onglets « Accueil · Toile · Pistes · Globe », « Mode événement » (bascule 40 × 22 px), « Contacts récents » vides. Aucun mot ne dit ce que fait un onglet. Correction : « Contacts · Liens · Suivi · Carte » si ces fonctions restent ; sinon cacher Toile/Pistes/Globe tant qu'il n'y a aucun contact. Effort : moyen. `public/index.html` l. 1605, `public/js/relation.js`.

**Profil d'un membre** — bonne carte (Répartition « Cette semaine · 11 h 37 total », anneau, % par activité) mais « Se désabonner » rouge 108 × 29 px à 12 px en haut, « Projets : Aucun projet partagé » avant les statistiques, deux menus « ⋮ » 32 px sans libellé (période, granularité). Correction : statistiques d'abord, bouton de désabonnement en bas (R4), « ⋮ » → libellé de la période. Effort : petit. `public/app.js` (`viewProfileModal`).

Non atteint : compte neuf sans module Communauté (le clic sur le volet n'a pas ouvert l'onglet : reste sur le Chrono) ; classements : aucun écran de classement trouvé. Fil à vide non capturé.
Ne pas toucher : recherche en haut (une seule), ✕ en haut à droite, un seul accent violet, vouvoiement du fil.
