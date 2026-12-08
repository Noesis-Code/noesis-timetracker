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
- Mot de passe oublié : lien par courriel (`/api/password/forgot`, `/password/reset`).
- Nom oublié : courriel + mot de passe (`/api/login-email`).
- Déconnexion : `/api/session/logout`, `/logout-all`.

## Installation (PWA)
Écran d'installation seulement à la création ou récupération d'un profil, sur téléphone et tablette, jamais sur ordinateur.

## Décisions
- 8 déc. 2026 : création et connexion ultra simples et guidées, un seul sujet par écran (jamais tout sur le même écran), inspirées de Finary (le nom écrit « Finari » : l'app de finance).
- Connexion/création par compte Apple, compte Google ou courriel. Sécurité excellente et suffisante, sans excès.
- Écran 1 = le chargement : icône N inchangée. À l'ouverture le N est DÉJÀ là et grandit en plein écran (effet d'ouverture d'une app iPhone). Puis plan de construction inspiré de Logo Construct (Framer) : longs repères pointillés qui traversent tout l'écran (horizontaux, verticaux, diagonaux à l'angle du N, angles écrits), points d'ancrage carrés aux sommets des 3 pièces basses, lignes fines parallèles à leurs bords ; et cercles à la Léonard de Vinci / plans d'architecture : carré + grand cercle, cercles concentriques, rayons tous les 30°, 2 cercles excentrés. Maquette v8 : localhost:4187, en attente du oui.

## À décider avec Émilien
- Parcours cible exact, écran par écran, en retirant tout le superflu (S1).
- Faut-il garder la recherche par nom, ou connexion par courriel seulement ?
- Les deux cases facultatives restent-elles à la création ?
