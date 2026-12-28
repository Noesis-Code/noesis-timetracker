# Note d'étude : relier d'autres courtiers à Trade (lecture seule)

Pour : Émilien · 28 déc. 2026 · **Étude seulement. Rien n'est codé, rien n'est souscrit** (lot 2 de la mission du 28 déc. : « rien de codé avant le choix d'Émilien »). Sources consultées le 28 déc. 2026 ; plusieurs sont des pages de concurrents (marketing), à prendre avec prudence. Tout ce qui n'est pas confirmé est marqué « à confirmer » ; « sur devis » = prix non publié.

## 1. Courtiers directs : presque aucune API officielle
- **Wealthsimple** : aucun programme développeur officiel ni API publique. L'accès passe par des agrégateurs ou par des bibliothèques non officielles (GraphQL interne), qui peuvent casser sans préavis. Sources : API Evangelist, Open Banking Tracker, ws-api (PyPI).
- **Disnat, Banque Nationale Courtage direct, RBC, TD, BMO InvestorLine, CIBC, Qtrade, Virtual Brokers** : aucune API ou accès développeur public trouvé (cela ne prouve pas qu'il n'en existe aucun : confirmation à demander à chaque courtier).
- **Interactive Brokers Canada** : interfaces existantes (Client Portal Web API, TWS) ; conditions pour un compte individuel canadien en lecture seule non confirmées ; données de marché parfois payantes. À confirmer auprès d'IBKR.
- **Questrade** : déjà branché par l'API officielle.

**Conclusion 1** : hors Questrade, un branchement direct n'est pas réaliste, sauf peut-être Interactive Brokers.

## 2. Agrégateurs
| Agrégateur | Couverture canadienne | Prix | Notes |
|---|---|---|---|
| SnapTrade | Wealthsimple (identifiant + NIP chez l'agrégateur), Questrade (OAuth), BMO InvestorLine, CIBC Investor's Edge, TD (bêta), Interactive Brokers ; Disnat et Qtrade non trouvés | 100 $/mois + environ 1 à 2 $ par utilisateur connecté et par mois (devise à confirmer) ; gratuit jusqu'à 5 connexions | Le guide d'accès dit « développeurs canadiens non supportés pour le moment » (ambigu : à confirmer par écrit) |
| Wealthica | Plus de 150 institutions canadiennes (affirmé par le fournisseur) | Sur devis ; gratuit jusqu'à 100 utilisateurs via Fintech Station (Finance Montréal), admissibilité à vérifier | API ouverte aux développeurs depuis 2024 ; le plus proche du besoin |
| Flinks | Plus de 75 plateformes d'investissement (chiffre de 2020) | Starter 500 $/mois, Scale 1 250 $/mois ; minimum mensuel, contrat d'un an | Majoritairement détenue par la Banque Nationale |
| Plaid | Forte pour les grandes banques ; courtiers non vérifiés | Non public ; essai gratuit plafonné à 10 connexions | Couverture d'investissement à confirmer |
| Finicity, Yodlee | Non vérifié | Sur devis | Orientés grandes entreprises |

**Identifiants** : SnapTrade, Wealthica et Flinks offrent une fenêtre de connexion hébergée par l'agrégateur ; Trade ne voit jamais les identifiants, seulement un jeton ou un identifiant d'utilisateur. Un jeton chez Trade reste de la responsabilité de Trade.

**Cadre légal** : la Loi sur les services bancaires axés sur les consommateurs a reçu la sanction royale en mars 2026 ; règlement proposé publié le 27 juin 2026 ; lignes directrices d'accréditation de la Banque du Canada en consultation jusqu'au 8 déc. 2026. Régime pas encore en vigueur : pas de voie directe à court terme ; à surveiller (Trade devrait-il être accrédité, ou passer par un agrégateur accrédité ?).

## 3. Import de fichiers (CSV / relevés)
Aucun contrat, aucun identifiant, aucun jeton : risque de fuite le plus faible, coût direct nul. Contreparties : mise à jour manuelle, un format par courtier (lecture à prévoir pour chaque format). Loi 25 : conservation limitée, suppression à la demande. **Un import CSV générique des positions et achats est livré dans le lot 2** (format unique de Trade) ; les formats propres à chaque courtier restent à chiffrer.

## 4. Risques
- **Grattage d'écran avec identifiants : exclu** (conditions d'utilisation des courtiers ; ruptures sans préavis).
- **AMF / ACVM** : rester un outil de suivi (lecture seule, aucun ordre, aucune recommandation). Un agrégateur capable de passer des ordres (SnapTrade) doit rester désactivé et invisible. Cette note n'est pas un avis juridique.
- **Fuite de jetons** : chiffrement au repos, jamais dans les journaux, révocation à la demande, avis d'incident prévu ; ne conserver que les jetons, jamais les identifiants.
- **Dépendance fournisseur** : prix et couverture peuvent changer ; prévoir une sortie (import de fichiers).

## 5. Comparatif
| Option | Couverture | Lecture seule | Coût estimé | Risque |
|---|---|---|---|---|
| API directe d'un courtier (hors Questrade) | Aucune trouvée ; IBKR à étudier | Oui si disponible | IBKR : données parfois payantes | Faible, couverture quasi nulle |
| SnapTrade | Wealthsimple, BMO, CIBC, TD (bêta), IBKR | Oui (trading à laisser éteint) | 100 $/mois + ~1 à 2 $/utilisateur ; 5 connexions gratuites | Moyen (éligibilité canadienne à confirmer) |
| Wealthica | 150+ institutions (affirmé) | Oui | Sur devis ; gratuit ≤ 100 utilisateurs (Fintech Station) | Moyen-faible |
| Flinks | 75+ plateformes (2020) | Oui | 500 $/mois (Starter), 1 250 $/mois + contrat d'un an | Moyen |
| Plaid | Courtiers à confirmer | Oui | Sur devis ; essai 10 connexions | Moyen |
| Import CSV | Tous les courtiers qui exportent | Oui | 0 $ de licence | Le plus faible |
| Grattage d'écran | — | — | — | **Exclu** |

## 6. Classement (simplicité, coût, risque)
1. **Import de fichiers** : livré (format Trade) ; sert de repli si un agrégateur disparaît.
2. **Wealthica, après un devis gratuit** : prix, courtiers couverts (Disnat, Banque Nationale, Qtrade, RBC), admissibilité à l'offre Fintech Station. Demander un devis n'engage rien.
3. **SnapTrade en essai** : prix public clair, 5 connexions gratuites, utile pour un pilote avec Wealthsimple, après clarification écrite sur les développeurs canadiens.
Flinks (500 $/mois minimum, contrat d'un an) est disproportionné tant que le nombre d'utilisateurs est faible.

## 7. Ce que seul Émilien peut décider
- Souscrire à un agrégateur ou accepter un minimum mensuel (toute dépense ou abonnement) : rien n'est souscrit, aucune inscription n'a été faite.
- Autoriser des demandes de devis au nom de Noèsis (Wealthica, SnapTrade).
- Accepter qu'un tiers détienne les liens avec les courtiers des utilisateurs (conformité Loi 25, avis juridique si souhaité).
- Fixer les courtiers prioritaires (par exemple Wealthsimple et Disnat).

Aucun code avant son choix.
