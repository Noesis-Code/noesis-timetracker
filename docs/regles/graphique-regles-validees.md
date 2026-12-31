# Graphique : règles validées par Émilien (inventaire du 31 déc. 2026)

Source unique. Toute modification du Graphique relit ce fichier, et chaque règle a une assertion dans `test/graphique-regles-verrouillees-test.js`. Une règle n'est jamais changée sans l'accord d'Émilien.

## Axe des dates (toutes les vues : analyse Chrono sans modèle, Lignes, Barres, prévision)
1. Une seule fréquence d'axe (Jour, Semaine, Période, Année) = celle choisie en bas (bouton 1J/1S/1P/1A). L'axe ne montre jamais une autre fréquence (pas de « P10 » quand la fréquence est Semaine). Aucun changement automatique de fréquence.
2. UN trait par unité de la fréquence, toujours présent, même quand l'inscription disparaît ; tous de même longueur.
3. Nuances : trait avec inscription = blanc 0,7 ; sans inscription = gris 0,35 (nuances de l'axe des ordonnées). Aucune ligne d'axe sous les dates ; seule la ligne du 0 existe et peut se décoller des traits.
4. Inscriptions : Jour = nom du mois au 1er, puis le numéro du jour : chaque jour s'écrit à partir de 34 px par jour, sinon seulement le lundi ; Semaine = S1…S53 à partir de 34 px par semaine, sinon S1 S5 S9 S13… ; Période = P1…P13 tant que ça tient (dès 20 px par période), sinon l'année au début de chaque année ; Année = chaque année, puis la 1re de chaque bloc de 5 ans (4 traits entre).
5. Limites : dézoom bloqué quand les traits ne sont plus distincts (~8 px ; Période jusqu'à ~7,5 ans) ; zoom avant bloqué à 2 graduations.
6. Ouverture, et à chaque changement de fréquence : assez large pour que les traits soient distincts (Jour ≈ 35 j, Semaine ≈ 100 j, Période ≈ 1 an avec P1 à P13 visibles, Année ≈ 8 ans). Au moins 3 traits dans toutes les vues.
7. Période, semaine, année s'écrivent par leur numéro (« Période 11 (2028) »), jamais par une date (sauf Jour).
8. Une année = 13 périodes de 28 jours, calée sur le premier lundi de janvier.

## Axe des ordonnées
9. Pas de fréquence dans les étiquettes (« 8 M$ », jamais « / période »). Nombres abrégés k, M, G ; au plus une décimale utile ; heures et petites valeurs inchangées (« 4,5 h »).
10. Le tracé gagne la place : marge droite mesurée sur les étiquettes les plus longues.
11. Traits et inscriptions blancs/gris selon règle 3 ; l'axe peut descendre sous 0 (valeurs négatives), la ligne du 0 reste au bon niveau.
12. Les valeurs apparaissent sur l'axe des ordonnées quand la croix touche une courbe (jamais dans la légende).

## Croix
13. Elle se colle à une courbe à moins de 6 px (1 mm sur iPhone), distance perpendiculaire ; se décolle au-delà de 6 px.
14. Croix collée = « Modifier » disponible pour le modèle de cette courbe, même avec plusieurs modèles ; sans courbe collée, le N ouvre le tableau général du ou des modèles (une section par modèle, lecture seule).

## Couleurs et traits des courbes
15. Pointillé réservé aux secteurs, partout.
16. Modèles d'une même activité : le plus négatif en rouge #E0626B, le plus positif en vert #6FC9A0, ceux du milieu à la couleur de l'activité ; 2 modèles = rouge + vert ; à partir de 4 modèles, les modèles du milieu se distinguent par l'épaisseur. Activités différentes : chacune sa couleur.
17. Pastilles de source : activité = pleine, pôle = anneau de la nuance du pôle, secteur = pointillé de la nuance du pôle.

## Légende
18. Flèche blanche centrée au-dessus du N ; panneau : pastille de la couleur de la courbe + nom du modèle (petit trait d'épaisseur si différente), sans valeur. Pas de noms sur les courbes.

## Ligne « aujourd'hui » et grisé
19. (Code : seuls la suppression de la ligne et du grisé pour les modèles est faite ; les petits espaces à droite/gauche et le cas « les deux » avec ligne ne sont pas encore codés.) Analyse seule : pas de ligne, la courbe s'arrête à aujourd'hui, petit espace à droite (design). Prévision seule : pas de ligne, petit espace à gauche. Les deux : ligne pointillée « aujourd'hui » et AUCUN grisé (couleurs identiques).

## Paramètres du modèle
20. Titre = nom du modèle (modifiable au toucher), ✕ en haut à droite. Dessous une ligne sans cadre : symbole + mot court pour Catégorie, Unité, Fréquence. Sources (pastilles avec ✕ rouge dans l'angle, recherche), Relation de la source, Variables de la source : posées sur le fond, sans cadre. Tableau V1.. et corbeille pour TOUS les modèles. Bouton « Appliquer aux objectifs » et N fixes en bas (gris puis violet).

## Vocabulaire
Source = activité/pôle/secteur ; Variable ; Relation ; Modèle ; « Appliquer aux objectifs » n'écrit que les sources présentes, ne supprime rien.
