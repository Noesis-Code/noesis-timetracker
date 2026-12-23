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

## Courtier : Questrade (page « Authorization », collée par Gaspard le 23 déc.)
- **Connexion par redirection possible, sans coller de jeton** : flux « Authorization Code » (côté serveur) et « Implicit » ; mot de passe et « client credentials » refusés. L'utilisateur se connecte chez Questrade (`login.questrade.com`), autorise, puis revient chez nous avec un code échangé contre un jeton d'accès et un jeton de rafraîchissement.
- Il faut d'abord enregistrer une **application** dans le Centre API de Questrade (clé = `client_id`). La page parle d'« application personnelle » et propose « Devenir partenaire » : **non écrit** : une application personnelle peut-elle servir des clients autres que son propriétaire ? partenariat, coût, délai ?
- Des portées peuvent être demandées (liste non donnée) ; PKCE et `state` non mentionnés. Choisir « Authorization Code » : « Implicit » met les jetons dans l'adresse de retour. Durée du jeton d'accès : 300 s dans un exemple, 1800 s dans l'autre.
- Une licence est à accepter (application personnelle, ou application d'un tiers pour les utilisateurs) : **légal, décision d'Émilien**.

## Meta Business (page d'accueil developers.facebook.com, collée par Gaspard le 23 déc.)
- Versions courantes : Graph API et Marketing API v25.0 (annonce du 18 févr. 2026). Produits : Facebook, Instagram, Messenger, WhatsApp, Threads, publicités.
- WhatsApp : « Embedded Signup v4 » simplifie l'inscription d'une entreprise cliente (blogue du 3 déc. 2025) : piste pour un parcours très simple.
- « Login with Facebook » : bêta ouverte depuis le 27 août 2026 (connexion en un geste) ; à lire avant de choisir.
- Cette page ne dit rien des permissions, de la revue d'application, de la vérification d'entreprise, des jetons ni des prix.

## Non vérifié (site illisible depuis cette session)
- **Questrade** (suite) : limites de débit, portées exactes, taux de change USD, environnement d'essai.
- **Meta Business** : permissions, revue d'application, vérification d'entreprise, jetons, prix WhatsApp : pages précises à fournir.
- **Cadre canadien de la banque axée sur le consommateur** (canada.ca) : délai dépassé. Wealthsimple, Interactive Brokers : non cherchés.

## Arrêts avant tout code
Saisir ses identifiants bancaires dans une fenêtre tierce contredit la règle « jamais de mot de passe d'un compte tiers » : décision d'Émilien. Aussi : textes de consentement et Loi 25, coût, vrais comptes.
