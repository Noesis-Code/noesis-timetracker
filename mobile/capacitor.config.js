// Config Capacitor commune. Android : le contenu vient du serveur (server.url). iOS (CAP_TARGET=ios) : les fichiers de public/ sont dans le paquet
// (www-ios, produit par scripts/prepare-ios.js) et l'app appelle le serveur de production par son API (public/js/native-shell.js).
const SERVER = process.env.CAP_SERVER || 'https://web-production-15a4a.up.railway.app';
const ios = process.env.CAP_TARGET === 'ios';
// Build TestFlight « staging en direct » (CAP_IOS_STAGING=1) : iOS charge le site de staging à distance (server.url), un seul build suit toujours le dernier staging déployé.
// JAMAIS pour l'App Store : Apple refuse une coque qui ne charge qu'une adresse distante (4.2). Cookies et fetch restent ceux du WebView (même origine), sans CapacitorHttp.
const iosStaging = ios && process.env.CAP_IOS_STAGING === '1';
// Identifiant distinct pour staging : fiche App Store Connect, profils et icône séparés de la production (ne remplace plus l'app de production sur l'iPhone).
const STAGING_APP_ID = 'com.compagnienoesis.app.staging';
const STAGING_SERVER = process.env.CAP_STAGING_SERVER || 'https://web-staging-6d1b.up.railway.app';

module.exports = iosStaging
  ? {
      appId: STAGING_APP_ID,
      appName: 'Noèsis STAGING',
      webDir: 'www-ios',
      backgroundColor: '#000000',
      server: { url: STAGING_SERVER, cleartext: false },
      plugins: { Keyboard: { resize: 'none' } },
    }
  : ios
  ? {
      appId: 'com.compagnienoesis.app',
      appName: 'Noèsis',
      webDir: 'www-ios',
      backgroundColor: '#000000',
      plugins: { CapacitorHttp: { enabled: true }, CapacitorCookies: { enabled: true }, Keyboard: { resize: 'none' } },
    }
  : {
      appId: 'com.compagnienoesis.app',
      appName: 'Noèsis',
      webDir: 'www',
      backgroundColor: '#000000',
      server: { url: SERVER, cleartext: false, androidScheme: 'https' },
      android: { allowMixedContent: false },
    };
// Android staging (CAP_ANDROID_STAGING=1, APK de test seulement) : charge le site de staging ; la production ne change pas.
if (process.env.CAP_ANDROID_STAGING === '1' && !ios) { module.exports.appName = 'Noèsis STAGING'; module.exports.server.url = STAGING_SERVER; }
