# Comptabilité — T01 Rapport TPS/TVQ (27 déc. 2026)

Tâche T01 de `docs/compta/feuille-de-route.md` (demande explicite d'Émilien dans la feuille de route). Feu vert général d'Émilien sur Capitale relayé par Gaspard.

Livré : bloc « Taxes (TPS/TVQ) » sous les chiffres de Résultats (perçues 2200/2210, récupérables 1300/1310, net par taxe et total, « à remettre » ou « à recouvrer » selon le signe) ; route `GET /api/compta/tax-report` ; page « Rapport TPS/TVQ » dans la fenêtre Exporter (CSV et PDF). Une seule logique de taxes : le résumé réutilise `taxFigures`.

Vérifié par le testeur : rapport = calcul indépendant du journal (mois, 28 jours, année, jour, plage vide, annulations sans double compte, mois verrouillé), net = `taxesDue` du résumé, résumé identique octet pour octet à staging. Captures 390 et 360 px : cas normal, solde négatif, plage vide, fenêtre Exporter ; aucun débordement. Le bloc se place avant « Prévu contre réel ». PDF séparés non testés dans un navigateur (réponse HTTP seulement). Traitement fiscal marqué « à valider par un comptable ».

Checklist R1–R30, R44–R52, F1–F5 : composants existants seulement, aucune couleur, vouvoiement R57, aucun texte légal. R30 : plan = captures ci-dessus.
