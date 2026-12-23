# Connexions — comparatif des fournisseurs (23 déc. 2026, partiel)

Demande de Gaspard : connecter très facilement Meta Business, Questrade et un compte de banque. **Aucun fournisseur n'est choisi ni engagé : le choix payant est réservé à Émilien.** Seuls les faits lus sur les sites officiels figurent ici (lus avec `curl`, pages de documentation).

## Banque : Flinks (docs.flinks.com, lu le 23 déc.)
- Parcours (Flinks Connect, fenêtre intégrée) : consentement, choix de la banque, **identifiant et mot de passe bancaires saisis dans la fenêtre de Flinks**, question de sécurité (MFA), choix du compte. Flinks affirme que ces identifiants ne passent pas par nos serveurs ; l'OAuth (redirection vers la banque) est surtout offert par des banques américaines.
- Banques canadiennes listées : ATB, BMO, CIBC, Coast Capital, Desjardins, EQBank, Laurentienne, Meridian, National, RBC, Scotia, Simplii, Tangerine, TD.
- Données au Canada : une instance par pays, les données ne quittent pas leur pays d'origine.
- Aussi : actualisation de nuit, reconnexion guidée, relevés PDF, import de relevés (Upload), version hébergée « Express », version mobile par vue web.
- **Placements : le produit « Investments » est retiré le 30 avril 2026** (page Flinks) : ni Questrade ni Wealthsimple par cette voie.
- Prix, délai d'approbation, SOC 2, Loi 25 : non publiés sur les pages lues (« contactez les ventes » probable) ; à demander.

## Banque : Plaid (plaid.com/pricing, lu le 23 déc.)
- Forfait « Pay as You Go » : 0 $/mois, sans minimum ni engagement, sans plafond d'usage, essai gratuit en bac à sable. Tarifs unitaires non affichés sur la page ; forfaits Growth et Custom sur contrat.
- Couverture canadienne, mode d'accès (OAuth ou identifiants), Loi 25 : non lus.

## Courtier : Questrade (pages Authorization, Getting started et Rate limiting, collées par Gaspard le 23 déc.)
- **Connexion par redirection possible, sans coller de jeton** : flux « Authorization Code » (côté serveur) et « Implicit » ; mot de passe et « client credentials » refusés. L'utilisateur se connecte chez Questrade (`login.questrade.com`), autorise, puis revient chez nous avec un code échangé contre un jeton d'accès et un jeton de rafraîchissement.
- Pour obtenir un `client_id` : se connecter à Questrade, activer le « Centre API » (accepter l'accord d'accès à l'API), puis « Enregistrer une application personnelle ». **Écrire (passer des ordres) est réservé aux partenaires** ; une application personnelle lit les comptes et les données de marché. Partenariat (entreprise ou développeur) : demande par courriel à l'équipe API de Questrade ; coût et délai non écrits. **Non écrit : une application personnelle peut-elle servir des clients autres que son propriétaire ?** La page de partenariat laisse penser que non.
- Un environnement d'essai existe (serveur « practice », compte d'essai). Le jeton d'accès dure **300 s (5 min)** ; le jeton de rafraîchissement sert à en obtenir un nouveau. Notre code Trade 2 suppose 30 min par défaut : à vérifier.
- Limites de débit : appels de compte 30 par seconde et 30 000 par heure ; données de marché 20 par seconde et 15 000 par heure ; réponse 429 avec les en-têtes `X-RateLimit-Remaining` et `X-RateLimit-Reset`.
- Des portées peuvent être demandées (liste non donnée) ; PKCE et `state` non mentionnés. Choisir « Authorization Code » : « Implicit » met les jetons dans l'adresse de retour.
- Une licence est à accepter (application personnelle, ou application d'un tiers pour les utilisateurs) : **légal, décision d'Émilien**.

## Meta Business (détail : `connexions-meta.md`)
- Vérification d'entreprise + revue d'application obligatoires dès que l'application sert d'autres entreprises ; sans elles, seuls les comptes ayant un rôle sur l'application peuvent s'en servir (assez pour tester sur staging).
- Jeton d'utilisateur : environ 60 jours, puis reconnexion ; jeton de Page : sans expiration. WhatsApp : inscription intégrée « Embedded Signup v4 ».

## Non vérifié (site illisible depuis cette session)
- **Questrade** (suite) : portées exactes, taux de change USD, délai et coût du partenariat.
- **Meta Business** : prix WhatsApp, documents et délais des deux procédures : pages à fournir.
- **Cadre canadien de la banque axée sur le consommateur** (canada.ca) : délai dépassé. Wealthsimple, Interactive Brokers : non cherchés.

## Arrêts avant tout code
Saisir ses identifiants bancaires dans une fenêtre tierce contredit la règle « jamais de mot de passe d'un compte tiers » : décision d'Émilien. Aussi : textes de consentement et Loi 25, coût, vrais comptes.
