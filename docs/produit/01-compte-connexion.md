# 01 — Création de compte et connexion

État réel de staging au 8 déc. 2026 (lu dans le code). Les décisions d'Émilien pour ce parcours s'écrivent dans « Décisions ».

## Création (écran `#onboarding`, `public/index.html`)
1. Type : Individu / Entreprise (`#onbTypeStep`) — mis de côté, voir `mis-de-cote/compte-entreprise.md`.
2. Identité : prénom, nom, téléphone, courriel, mot de passe (10 caractères ou plus) + confirmation.
3. Cases : conditions et confidentialité (obligatoire, 16 ans ou plus) ; usage commercial et « trouvable à la connexion » (facultatives).
4. Modules (`#onbModStep`) — mis de côté, voir `mis-de-cote/choix-des-modules.md`.
5. « Crée tes activités » (individu) : nom et couleur de la première activité.
- Serveur : `POST /api/profile` (`server/routes/profile.js`).

## Connexion
- Recherche par nom complet (3 caractères), puis écran du mot de passe.
- Face ID / passkey (`/api/passkey/login/*`, `public/js/passkey.js`).
- Mot de passe oublié : code par texto au numéro vérifié seulement (`/api/password/forgot-sms`, `/reset-sms-verify`, `/reset-sms`) ; l'ancien lien par courriel est supprimé (11 déc. 2026).
- Nom oublié : courriel + mot de passe (`/api/login-email`).
- Déconnexion : `/api/session/logout`, `/logout-all`.

## Installation (PWA)
Écran d'installation seulement à la création ou récupération d'un profil, sur téléphone et tablette, jamais sur ordinateur.

## Décisions
- 8 déc. 2026 : création et connexion ultra simples et guidées, un seul sujet par écran (jamais tout sur le même écran), inspirées de Finary (le nom écrit « Finari » : l'app de finance).
- Connexion/création par compte Apple, compte Google ou courriel. Sécurité excellente et suffisante, sans excès.
- Écran 1 = le chargement, CODÉ sur staging (8 déc., de76b952) : icône N inchangée ; le N est déjà là et grandit (petit : min(34vh, 250px)) ; plan de construction peu chargé (repères pointillés, croix blanches, cercles à la Léonard) ; puis le N rétrécit (50 %), « NOÈSIS » s'efface, la phrase « Une plateforme où chacun déclare son but. » s'écrit en grand dessous. Durée ~6,5 s (à raccourcir ?).
- CODÉ (maquette v21, sans angles, 8 déc. 2026) : N déjà à sa taille ; plan construit en désordre (un point n'apparaît qu'après le trait qui passe par lui) ; un seul cercle, autour du triangle ; le triangle se colorie en dernier, NOÈSIS (Jost léger, très espacé) apparaît en même temps ; pas de phrase. Angles et degrés essayés puis REFUSÉS. Ne remplace PAS le N des attentes (TMT.ui.loader).
- 8 déc. 2026 : le N N'A PAS de croissance propre. Il est déjà à sa taille finale dès l'ouverture ; c'est l'ouverture iOS de l'icône (zoom jusqu'à la page pleine) qui le fait grandir. Ensuite il ne fait que rapetisser. À retirer du code (bsGrow).
- 8 déc. 2026 : phrase « Une plateforme où chacun déclare son but. » REFUSÉE et retirée de l'écran ; nouvelle phrase à définir plus tard (écriture moderne, jamais cheap).
- CODÉ (maquette v34, 8 déc. 2026) : après le coloriage (6,4 s) le plan et NOÈSIS s'effacent, le N rapetisse (×0,24) et monte de 10vh ; à 7,4 s, même fondu (1,8 s) pour la phrase lilas « Viser haut. Planifier juste. / Converger ici. » (reflet lilas qui traverse les 2 lignes, v41 ; bande courte, 3,2 s, de gauche à droite ; boutons à 12 s) (remplace « Ici s'associent ceux qui choisissent l'œuvre », mise de côté) (Jost 300), « Commencer » (pilule violette) et « J'ai déjà un compte » (lilas). Seulement si aucun profil mémorisé (html.bsNew) : l'écran reste, ne s'efface que par un appui (Commencer = création, J'ai déjà un compte = recherche du profil) ; connecté = v21 inchangé. Filet : écran retiré à 12 s si les boutons ne sont pas actifs. Feuille « Se connecter » (v35) au clic sur « J'ai déjà un compte » : Apple/Google = « Bientôt disponible » (pas de serveur), courriel = connexion existante. Écrans de création/connexion à refaire plus tard.

- CODÉ (8 déc. 2026) : vraie connexion Apple / Google / courriel dans la feuille « Se connecter » (« Commencer » inchangé). Compte créé en une seconde avec nom et courriel du fournisseur. Détails, variables et tâches d'Émilien : `connexion-apple-google.md`.

## À décider avec Émilien
- Parcours cible exact, écran par écran, en retirant tout le superflu (S1).
- Faut-il garder la recherche par nom, ou connexion par courriel seulement ?
- Les deux cases facultatives restent-elles à la création ?
