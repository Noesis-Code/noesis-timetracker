# Comptabilité — prévu contre réel dans Résultats et trésorerie avec budget (24 déc. 2026)

Besoin de Gaspard (enchaînement autonome du 24 déc.). Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : bloc « Prévu contre réel » sous les chiffres de Résultats (route `GET /api/compta/budget-vs-actual`, mêmes calculs que Budget, mois entiers de la plage ; invisible sans charge budgétée ou sur une plage sans mois entier : jour, semaine, période de 28 jours dans un mois plus long) ; trésorerie à 8 semaines qui compte le budget des charges du mois en cours et des suivants, réparti par jour, « dont budget estimé » par semaine, sans double compte avec le réalisé, les récurrentes et les achats à payer, sans prévoir de ventes. Estimations étiquetées comme telles.

Limite connue : la période de 28 jours ne couvre pas de mois entier dans la plupart des cas, donc le bloc n'y apparaît pas (mois et année seulement).

Captures 390 et 360 px : Résultats du mois avec le bloc, sans budget (aucun bloc), vue semaine (aucun bloc), trésorerie avec « dont budget estimé ». Aucun débordement du document. Calcul de contrôle à la main : budget 3 100 $, réalisé 200 $, achat à payer 500 $ → budget estimé 2 400 $, le 500 $ compté une fois à l'échéance.

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement (une règle CSS dans compta-budget.css), aucune couleur, vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
