# Connexions — comparatif des fournisseurs (23 déc. 2026, partiel)

Demande de Gaspard : connecter très facilement Meta Business, Questrade et un compte de banque. *Aucun fournisseur n'est choisi ni engagé : le choix payant est réservé à Émilien.* Seuls les faits lus sur les sites officiels figurent ici (lus avec curl, pages de documentation).

## Banque : Flinks (docs.flinks.com, lu le 23 déc.)
- Parcours (Flinks Connect, fenêtre intégrée) : consentement, choix de la banque, *identifiant et mot de passe bancaires saisis dans la fenêtre de Flinks*, question de sécurité (MFA), choix du compte. Flinks affirme que ces identifiants ne passent pas par nos serveurs ; l'OAuth (redirection vers la banque) est surtout offert par des banques américaines.
- Banques canadiennes listées : ATB, BMO, CIBC, Coast Capital, Desjardins, EQBank, Laurentienne, Meridian, National, RBC, Scotia, Simplii, Tangerine, TD.
- Données au Canada : une instance par pays, les données ne quittent pas leur pays d'origine.
- Aussi : actualisation de nuit, reconnexion guidée, relevés PDF, import de relevés (Upload), version hébergée « Express », version mobile par vue web.
- *Placements : le produit « Investments » est retiré le 30 avril 2026* (page Flinks) : ni Questrade ni Wealthsimple par cette voie.
- Prix, délai d'approbation, SOC 2, Loi 25 : non publiés sur les pages lues (« contactez les ventes » probable) ; à demander.

## Banque : Plaid (plaid.com/pricing, lu le 23 déc.)
- Forfait « Pay as You Go » : 0 $/mois, sans minimum ni engagement, sans plafond d'usage, essai gratuit en bac à sable. Tarifs unitaires non affichés sur la page ; forfaits Growth et Custom sur contrat.
- Couverture canadienne, mode d'accès (OAuth ou identifiants), Loi 25 : non lus.

## Non vérifié (site illisible depuis cette session)
- *Questrade* : le site bloque les accès automatisés (Cloudflare). Inconnu : OAuth pour une application tierce, ou jeton collé à la main seulement ; partenariat, portées, limites. Aujourd'hui Trade 2 utilise le jeton collé.
- *Meta Business* : la documentation n'a pas pu être lue (réponse d'erreur). Inconnu : permissions, revue d'application, vérification d'entreprise, jetons, WhatsApp.
- *Cadre canadien de la banque axée sur le consommateur* (canada.ca) : délai dépassé. Wealthsimple, Interactive Brokers : non cherchés.

## Arrêts avant tout code
Saisir ses identifiants bancaires dans une fenêtre tierce contredit la règle « jamais de mot de passe d'un compte tiers » : décision d'Émilien. Aussi : textes de consentement et Loi 25, coût, vrais comptes.
