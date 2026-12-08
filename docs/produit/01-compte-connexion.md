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
- Écran 1 = le chargement, CODÉ sur staging (8 déc., de76b952) : icône N inchangée ; le N est déjà là et grandit (petit : min(34vh, 250px)) ; plan de construction peu chargé (repères pointillés, croix blanches, cercles à la Léonard) ; puis le N rétrécit (50 %), « NOÈSIS » s'efface, la phrase « Une plateforme où chacun déclare son but. » s'écrit en grand dessous. Durée ~6,5 s (à raccourcir ?).
- EN COURS (maquette v14, localhost:4193, pas codée) : triangle-but en contour fin dès le départ puis rempli ; ronds réduits (cible centrale + 1 rond autour du but) ; repères alignés sur les sommets et bords de l'icône ; N plus petit.
- 8 déc. 2026 : phrase « Une plateforme où chacun déclare son but. » REFUSÉE (encore dans le code staging, à remplacer ; phrase à définir). Écriture : style ANCIEN, luxueux, notre propre style, jamais cheap ; pistes maquette : Pinyon Script, Italianno, Cormorant italique, Petit Formal, Great Vibes (aucune choisie).

## À décider avec Émilien
- Parcours cible exact, écran par écran, en retirant tout le superflu (S1).
- Faut-il garder la recherche par nom, ou connexion par courriel seulement ?
- Les deux cases facultatives restent-elles à la création ?
