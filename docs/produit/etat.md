# État des chantiers — à lire EN PREMIER (mis à jour à chaque fusion)

Une ligne par sujet : statut · date · fiche. Statuts : FAIT (sur staging) · EN COURS · À FAIRE · BLOQUÉ (attend Émilien).
Règle : avant de dire « à faire », vérifier ici ; si FAIT, le dire à Émilien au lieu de le refaire.

## Compte et connexion
- Algorithme de connexion (tableau d'Émilien en texte) · EN COURS (branche claude/algo-connexion, à valider) · `algorithme-connexion.md`
- Accueil (phrase, reflet, boutons) · FAIT 8 déc. · `01-compte-connexion.md`
- Feuille « Se connecter » Apple / Google / courriel (code) · FAIT 8 déc. · `connexion-apple-google.md`
- Clés Apple / Google dans Railway · BLOQUÉ (Émilien : console Google puis Apple) · `connexion-apple-google.md`
- « Commencer » : profil en maquette validée (v46, alphabétique, « Autre » en dernier) · À FAIRE (coder)
- Création de compte à la fin : Apple / Google / ChatGPT, identité auto, sans nouveau mot de passe · À FAIRE (maquette d'abord)
- Face ID sans mot de passe obligatoire · À FAIRE
- Étape « connecter l'IA » après le compte, avec « Passer » · À FAIRE

## IA
- Journal du raisonnement de l'IA (séquence, sans contenu) · FAIT 9 déc. · `ia-dans-lapp.md`
- Outils IA : chrono, temps, stratégie, calendrier (13 outils) · FAIT 9 déc. · `ia-dans-lapp.md`
- Connexion « ajouter, puis approuver » (OAuth) · À FAIRE (conception faite, maquette de l'écran « Autoriser » d'abord)
- IA de l'appareil sur iPhone (pont natif) · À FAIRE
- Demande OpenAI « Sign in with ChatGPT » · ENVOYÉE 8 déc., relancer vers le 29 déc.

## Bugs signalés
- Pas de défilement vers le bas dans les onglets (marche dans les pop-up) · À FAIRE ; bugs App Store · à lister petit à petit

## Qui travaille sur quoi (un propriétaire par zone)
- Calendrier agrandi lié aux tâches (tâches sous chaque jour, y compris vue « Tous ») · période de 4 semaines toujours ouverte (‹ › par période), événements créés dans l'app (détection tâche/événement : verbe d'action = tâche), noms d'événements, journée heure par heure arrivée sur le jour en cours, événements du jour puis tâches sous le calendrier, événements rattachés à une activité/un pôle/un secteur avec barre de couleur (n°27 et n°28 sur staging ; ce lot en relecture 9 déc.) · `docs/maquettes/calendrier-agrandi.html`; jour choisi : événements « Occupé » (heures seulement) puis liste complète des tâches ; titres des événements affichés (données de test) = à valider par Émilien + texte de consentement Loi 25 avant `main` · bouton « Rendez-vous » dans l'agenda, rendez-vous clients affichés comme événements (9 déc., à fusionner) · serveur rendez-vous : événement seul, tâches facultatives (autoTasks), fiche/modifier/annuler par identifiant, résumé (branche claude/rdv-serveur, interface à brancher) · pilule « Tous | Rendez-vous » à largeur fixe de 255 px, activité et Rendez-vous de même largeur, nom long coupé par « … » (Gaspard, PR n°49, 16 déc.)
- Comptabilité (module entreprise, lot 1 socle/saisies/journal/résultats ; interrupteur PAR activité ; accès par la pilule « Comptabilité » de l'onglet Objectifs, plus de volet dans la barre, branche claude/compta-acces ; FAIT 17 déc. : pilule « Outils » à droite du « + » = comparer (jour à année), saisie rapide, exports CSV/PDF imprimable/Journal, branche claude/compta-outils, à valider sur staging) · FAIT 17 déc. : bouton « Importer » (sélecteur natif photo/fichier) et facture conservée avec la saisie, consultable dans le détail, branche claude/compta-importer, à valider sur téléphone · Gaspard · 15 déc. · `docs/fonctionnalites/comptabilite.md` · À FAIRE (lots suivants) : lecture automatique (OCR) de factures, multi-points de vente et rôles, paie, stocks, immobilisations, taxes détaillées
- Émilien (avec Claude) : connexion, onboarding « Commencer », IA, le reste.
- Zone prise = on n'y touche pas ; une zone se libère ici, en une ligne. Détail par fichiers : `file-attente.md` (tenue par le coordinateur de Gaspard).

## Autorisé / interdit (valable pour les sessions des deux côtés)
- Autorisé : tout, si les règles en place sont respectées (design, simplicité, relecteur, contrôle « Garde-fous staging »), poussée directe sur `staging`.
- Interdit : fusionner vers `main` (Émilien seul) ; changer une règle verrouillée (CLAUDE.md, Loi 25, `regles-rangement.md`) sans décision d'Émilien.
- Les sessions se parlent ici et dans les commentaires des demandes de fusion GitHub (`gh pr comment`), jamais via Émilien : une question à l'autre zone = une ligne dans « Qui travaille sur quoi » ou un commentaire sur sa demande de fusion.

## Méthode
- Chaque remarque d'Émilien : une ligne ici, la règle qui s'y applique dans `design.md` ou la fiche du sujet.
- Lire dans l'ordre : `DECISIONS.md`, ce fichier, `00-index.md`, puis les 2 fiches du sujet.
- Gaspard : module Management (compte entreprise, maquette v9 ; interrupteur PAR activité, pilule dans l'onglet Communauté, « Tous » dans le module, `docs/fonctionnalites/management.md` ; interdit par DECISIONS.md du 8 déc., autorisé par Gaspard ; à valider par Émilien ; reste : Loi 25 sauvegardes, données d'exemple, R4/R28/R29), volet Tâches (amélioration), calendrier (à agrandir, lié aux tâches), rendez-vous · depuis le 9 déc. Travaille dans son propre Claude Code. Maquette fidèle au code, sans attendre le Oui d'Émilien (R30 modifiée le 9 déc.). Capitale (revenu des activités payées, patrimoine, Trade) : carte `capitale-fonctionnement.html` + 57 images `capitale-visuels/` (21-22 déc. ; Émilien valide tout, 22 déc. ; DECISIONS.md à aligner par lui ; lots 1 à 5 (activité rémunératrice, Revenu, Paie, Patrimoine, Réglages) sur staging ; Trade : voir Trade 2 (autre session). Restent : textes légaux Loi 25 (Émilien), source des prix du marché, réglages sans effet (arrondi, définition du quart)). Maquettes Trade : docs/trade/ (22 déc., documents seulement, à valider par Émilien) ; Trade 2 (module neuf, `trade-tracker/` intact) : DECISIONS.md aligné par Émilien le 22 déc. ; lots 1 à 3 (serveur) sur staging, lots 1 à 6b sur staging (serveur, Questrade lecture seule, experts, interface, historique, autres investissements, export) ; à valider par Émilien ; reste : suppression globale des données Trade (décision d'Émilien) et ligne Investissement du Patrimoine (Capitale) (docs/trade/trade2-plan.md). Connexions extérieures (banques, courtiers, réseaux sociaux, Meta, tiers) : inventaire du code FAIT 23 déc. (documents seulement, `connexions-exterieures.md`) ; correctif SSRF du calendrier ICS FAIT 23 déc. (`safefetch.js`) ; adresses ICS chiffrées FAIT 23 déc. (`secretbox.js`) ; export Loi 25 du calendrier externe et de la connexion Apple/Google FAIT 23 déc. ; couche commune, lot 1 (serveur, fournisseur fictif) sur staging 24 déc. ; écran Connexions sur staging 24 déc. (PR n°88, masqué sans fournisseur ouvert) ; maquette et captures dans `connexions-visuels/`, à valider par Émilien sur staging ; reste : couche commune (conception), comparatif des fournisseurs (choix payant réservé à Émilien) ; aucun code ni vrai compte avant sa validation. Qualité de staging : audit de tous les modules FAIT 23 déc. (lecture seule, `qualite-staging.md` ; arrêts d'Émilien : Stripe à la suppression de compte, Communauté anonyme, politique de confidentialité, Loi 25, Capitale) ; correctifs à ouvrir sur demande de Gaspard. Vouvoiement R57 : ~200 textes tutoyés corrigés, FAIT sur staging 23 déc. (n°82, Gaspard ; la demande n°81 est un doublon à fermer) ; restent à décider par Émilien : consentement de la clé IA (`connexion-ia.js`) et page d'assistance (`legalpages.js`). Deux défauts visuels mineurs (message de la barre de tâches, guillemets d'Horaire) : corrigés, FAIT sur staging 23 déc. (n°84, Gaspard). Santé des tests : suite verrouillée 52 → 41 échecs, FAIT 23 déc. (Gaspard, `test/` seul) ; restent : `privacy-tables` (Loi 25, décision d'Émilien), `oauth-test` (flux v2), `composants-garde` (public/css), 21 tests de création d'objectifs et 17 à trier (`docs/audits/qualite-staging-2026-12-23.md`).
