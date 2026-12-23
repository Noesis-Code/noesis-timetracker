# Connexions — Meta Business (pages officielles collées par Gaspard le 23 déc. 2026)
- Versions : v25.0 annoncée le 18 févr. 2026, v27.0 citée le 30 juin 2026. Produits : Facebook, Instagram, Messenger, WhatsApp, Threads, publicités.
- WhatsApp : « Embedded Signup v4 » simplifie l'inscription d'une entreprise cliente (blogue du 3 déc. 2025) : piste pour un parcours très simple.
- « Login with Facebook » : bêta ouverte depuis le 27 août 2026 (connexion en un geste) ; à lire avant de choisir.
- **Vérification d'entreprise** (page mise à jour le 7 juill. 2023) : obligatoire pour l'« accès avancé » aux permissions et pour toute application dont les utilisateurs sont d'AUTRES entreprises ; sans elle, ces utilisateurs ne peuvent pas accorder les permissions. Un administrateur de l'entreprise la fait dans Business Manager ; documents, délai, coût : non sur la page.
- **Revue d'application** (page mise à jour le 17 déc. 2026) : obligatoire dès que l'application sert des personnes sans rôle sur elle ; Meta teste l'application, et si elle ne peut pas y accéder, toute la demande est rejetée. Pour un Tech Provider : pièce d'identité et selfie (Persona) possibles. Plafonds : 3 demandes en cours, 15 par 30 jours (compte développeur) ; demander toutes les permissions en une seule fois. Délai de décision : non sur la page.
- Sans vérification ni revue, seuls les comptes ayant un rôle sur l'application (administrateur, développeur, testeur) peuvent s'en servir : suffisant pour tester sur staging avec nos propres comptes.
- **Jetons** (page mise à jour le 30 juin 2026) : le jeton d'utilisateur de départ expire en quelques heures ; échangé côté serveur (avec le secret de l'application, jamais côté client), il dure environ **60 jours** et ne se prolonge pas une fois expiré : l'utilisateur doit alors se reconnecter. Le jeton de **Page** obtenu à partir d'un jeton d'utilisateur de longue durée **n'expire pas** (sauf cas d'invalidation) et exige un rôle sur la Page. Version courante de l'API sur cette page : v27.0.

## Permissions (référence du 17 déc. 2026) : seulement ce qui sert à nos besoins
- **Statistiques, lecture seule** : `pages_show_list`, `pages_read_engagement`, `read_insights` (Facebook) ; `instagram_basic` + `instagram_manage_insights`, ou `instagram_business_basic` (connexion Instagram) ; `ads_read` (publicités). `business_management` est exigée en dépendance de plusieurs autres.
- **Publier** (écriture) : `pages_manage_posts` ; `instagram_content_publish` ou `instagram_business_content_publish` ; `ads_management` pour gérer des publicités. Hors lecture seule : arrêt et validation d'Émilien.
- **WhatsApp Business** : `whatsapp_business_management` (comptes, numéros, modèles, webhooks) et `whatsapp_business_messaging` (envoyer des messages, appels).
- Chaque permission demande en revue d'application une vidéo de démonstration et des exemples d'usage ; en choisir trop est une cause fréquente de refus.
- Une permission inutilisée 90 jours doit être accordée de nouveau ; un « Data Use Checkup » annuel et des questions sur la gestion des données peuvent s'ajouter.
- Prix WhatsApp, délais et documents des procédures : non lus.

## Facebook Login for Business (page mise à jour le 19 nov. 2026) : la voie « simple » recommandée par Meta
- Solution préférée de Meta pour un fournisseur technologique (Tech Provider) qui sert d'autres entreprises : on crée dans le tableau de bord une **configuration** (type de jeton, actifs, permissions) ; l'utilisateur la voit et l'accorde en un seul écran, avec un numéro de configuration dans notre code. Toutes les permissions demandées doivent être accordées, sinon aucune ne l'est.
- Les permissions utiles ci-dessus y sont toutes prises en charge (Pages, Instagram, publicités, WhatsApp). `public_profile` ne se demande jamais seule, et son accès avancé est requis avant la mise en ligne.
- **Deux types de jeton.** Jeton d'utilisateur : lié au compte Facebook personnel, courte durée, pour les gestes faits en direct. **Jeton d'utilisateur système** (« Business Integration System User ») : lié à l'entreprise cliente, **n'expire pas par défaut** (60 jours possibles), pour les tâches automatiques comme la lecture des statistiques ; flux « code d'autorisation » seulement, web seulement.
- Pour le jeton système : l'application doit être reliée à notre propre portefeuille d'entreprise, distinct de celui du client ; le client doit avoir ou créer un portefeuille d'entreprise. Il peut couper l'accès à tout moment (Business Manager, Paramètres, Intégrations, Applications connectées) ; jeton d'utilisateur : Facebook, Paramètres, Sécurité, Intégrations d'entreprise.
- WhatsApp passe par une configuration « Embedded Signup » ; l'accès avancé exige la revue d'application et l'examen continu.

## Suppression des données à la demande de l'utilisateur (page mise à jour le 7 nov. 2025)
- Obligatoire : la politique de confidentialité doit dire comment demander la suppression, et l'application doit indiquer dans ses réglages soit une **adresse de rappel** (callback), soit une page d'instructions.
- Rappel : quand l'utilisateur retire l'application dans Facebook et demande la suppression, Meta envoie un POST signé (HMAC-SHA256 avec le secret de l'application ; **la signature doit être vérifiée**) contenant l'identifiant de l'utilisateur propre à l'application. Notre réponse : un JSON avec l'adresse d'une page de suivi lisible et un code de confirmation ; tout refus doit y être justifié. Adresse en https.
- Il faut donc **conserver, pour chaque connexion Meta, cet identifiant** afin de retrouver et effacer les données synchronisées. Meta envoie aussi tous les 21 jours une liste d'identifiants à supprimer (téléchargeable 60 jours) ; aucune preuve de suppression exigée ; l'inaction n'entraîne pas de désactivation mais Meta attend une suppression rapide.
- Suppression de données et texte de confidentialité : **décision d'Émilien** avant tout code.

## WhatsApp : inscription intégrée « Embedded Signup » (page mise à jour le 11 déc. 2026)
- Versions 2 et 3 retirées le 15 oct. 2026 : seule la **v4** existe. Le compte WhatsApp Business se scinde (compte WhatsApp pour le numéro, compte de messagerie pour modèles, facturation, webhooks) ; les identifiants existants ne changent pas (bêta).
- Parcours du client dans une fenêtre : connexion Facebook ou Meta Business, conditions, choix du portefeuille d'entreprise et du compte WhatsApp, saisie et vérification du numéro, nom affiché. Retour : `waba_id`, `phone_number_id` et un code que NOTRE SERVEUR échange contre un jeton d'entreprise, puis inscrit le numéro et abonne l'application aux webhooks. Les données du client lui appartiennent et il garde l'accès complet à WhatsApp Manager.
- Un numéro déjà utilisé dans l'application WhatsApp Business exige un parcours « coexistence » personnalisé ; les numéros sont réservés à l'API Cloud.
- Limites : 10 nouveaux comptes par 7 jours ; 200 après vérification d'entreprise, revue d'application et vérification d'accès. Autorisations `whatsapp_business_management` et `whatsapp_business_messaging` en accès avancé avant d'inscrire des clients.
- Facturation : comme fournisseur technologique (pas partenaire de solution), **chaque client ajoute sa carte** à son compte de messagerie. Les prix par message ne sont pas sur cette page.
- Essai : compte « bac à sable » gratuit, valide 90 jours, un seul à la fois, messages d'essai à 5 destinataires : bon pour tester sur staging sans vrai client.

