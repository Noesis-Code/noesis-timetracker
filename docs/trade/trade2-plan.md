# Trade 2 : plan de développement par lots (22 déc. 2026)

Feu vert d'Émilien cité par Gaspard le 22 déc. 2026 à 9 h 35 : créer « Trade 2 » (module neuf, `trade-tracker/` n'est pas touché), puis coder le module. DECISIONS.md reste à aligner par Émilien (fichier verrouillé pour le coordinateur).

Maquette de référence : `docs/trade/module-complet-maquette.html` (écrans A à E). Version commentable : artefact claude.ai.

## Décisions de conception
- Module dans le serveur TMT (session, base et Loi 25 existantes), clé `trade2`, désactivé par défaut, activable pour les ids de `TRADE2_ALLOWED_USER_IDS`.
- Les « autres investissements » (cash, or, argent, achats physiques) réutilisent `patrimoine_accounts` ; le partage Total/Pourcentages de Patrimoine existe déjà.
- Montants en cents entiers, CAD seulement.
- Les nouveaux éléments d'interface (bouton flottant de synchronisation, historique plein écran, popups) restent soumis à la validation d'Émilien au moment de chaque demande de fusion.

## Lots (une branche `claude/trade2-<lot>` chacun, dans cet ordre)
1. **Socle serveur** : module, tables (positions, achats, prix), calculs (portefeuille, répartition, historique 31 j / 365 j / depuis le 1er achat), routes, classement Loi 25, tests.
2. **Courtier Questrade** (lecture seule) : jeton chiffré par utilisateur, synchronisation, journal, bouton de synchro, renouvellement du jeton.
3. **Experts** : option de comparaison, suivre un expert (invitation avec acceptation ou code, au choix de l'expert), écarts par secteur et par valeur, répartition et achats de l'expert.
4. **Interface 1** (`public/`) : mise en route, Paramètres, Portefeuille, Répartition + Positions (camembert au design de l'app), popups de détail.
5. **Interface 2** : Historique (aperçu 31 jours, plein écran, menus Fréquence et Trié par, appui long, courbe d'une valeur avec points d'achat).
6. **Interface 3** : onglet Expert (menu déroulant si plusieurs), popups d'écarts, Autres investissements, lien avec la ligne Investissement de Patrimoine (Capitale), Mes données (export et suppression).

Chaque lot : tests, relecteur ; pour `public/` : demande de fusion avec checklist R1 à R57 et captures à 390 et 360 px.

## État au 22 déc. 2026
Lots 1 à 6 livrés sur staging (6 = experts, autres investissements, export). DECISIONS.md aligné par Émilien le 22 déc. À faire : validation d'Émilien sur staging (menus déroulants, bouton flottant, appui long) ; suppression globale des données Trade (décision réservée) ; ligne Investissement du Patrimoine (fichiers Capitale) ; positions en USD (taux de change non fourni par Questrade).
