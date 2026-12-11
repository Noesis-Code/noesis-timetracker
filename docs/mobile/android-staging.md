# Android « staging » (APK de test, 11 déc. 2026)

Une app Android « Noèsis STAGING » qui charge le site de staging, pour tester le natif sur un vrai téléphone. Rien n'est publié.
- Lancer : GitHub > Actions > Android > Run workflow > branche voulue > cible = `staging` (la cible `production` garde le comportement habituel).
- Télécharger : l'exécution terminée > Artifacts > `noesis-staging-apk` (zip contenant `app-debug.apk`).
- Installer : copier l'APK sur le téléphone et l'ouvrir (autoriser les sources inconnues), ou `adb install app-debug.apk`.
- Identifiant `com.compagnienoesis.app.staging` : coexiste avec la production ; nom « Noèsis STAGING », icône à bandeau orange (`scripts/icone-staging.js`).
- Signé en debug (aucune clé, aucun secret) ; ce job ne produit aucun AAB et n'a aucune étape de publication : rien ne part vers le Play Store.
- Limites : site distant (`server.url`), session propre à l'app (connexion à refaire) ; pas de service worker utile en coque ; biométrie et notifications natives seulement si leurs modules sont dans la branche construite.
