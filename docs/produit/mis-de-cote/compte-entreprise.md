# Mis de côté : compte « Entreprise »

**Décision d'Émilien, 8 déc. 2026** : à la création, plus de choix Individu / Entreprise. Tout le monde crée un compte individuel. Rien n'est supprimé.

## Ce qui disparaît de l'interface
- Écran « Qui êtes-vous ? » (Individu / Entreprise) : `public/index.html` bloc `#onbTypeStep`, boutons `#onbTypeIndividu`, `#onbTypeEntreprise`.
- Libellés propres à l'entreprise (nom de l'entreprise, nom du responsable) et option « Masquer l'entreprise » des Réglages (`settingsHideCompanyRow`).

## Où est le code (gardé)
- Client : `public/app.js` (`onbChooseType`, `onbAccountType`, vers la ligne 1840).
- Serveur : `server/routes/profile.js` (`accountType = 'entreprise'`, ligne 465 ; `hide-company`, ligne 586).
- Base : colonnes `accountType`, `hideCompany`, `companyName`, `managerName` de `users`.

## Réactiver plus tard
Remettre l'écran de choix en tête de la création et réafficher la ligne des Réglages. Les comptes entreprise existants gardent leurs données.

## État
À faire quand Émilien le demande : masquer l'écran. Pas encore fait.
