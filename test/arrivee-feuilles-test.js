// Feuilles vitrées pleine page de l'arrivée (11 déc. 2026) : composant unique, ✕ = étape précédente, fond de l'accueil conservé. Usage : node test/arrivee-feuilles-test.js
const fs = require('fs'), path = require('path');
const pub = path.join(__dirname, '..', 'public');
const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8'), app = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
const cmp = fs.readFileSync(path.join(pub, 'css/composants.css'), 'utf8'), reg = fs.readFileSync(path.join(pub, 'css/reglages.css'), 'utf8');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
assert(/id="onbSteps" class="cmpGlass cmpSheetFull hidden"/.test(html) && /id="onbActivities" class="cmpGlass cmpSheetFull hidden"/.test(html), 'les feuilles de l\'arrivée : même verre .cmpGlass + même composant pleine page .cmpSheetFull');
assert(/\.cmpSheetFull \{[^}]*position: fixed; inset: 0/.test(cmp) && !/#[0-9a-fA-F]{6}\b|rgb\(/.test(cmp.slice(cmp.indexOf('.cmpSheetFull {'), cmp.indexOf('/* Règles de saisie'))), 'feuille pleine page : toute la page, aucune couleur en dur');
assert(/id="onbStepsClose" aria-label="Retour"/.test(html) && /class="cmpClose" id="onbActivitiesBack"/.test(html) && !/onbExitArrow|cmpNavArrow onbExit/.test(html + reg), '✕ officiel .cmpClose, plus de flèche ‹');
assert(/\.cmpSheetFull > \.cmpClose \{[^}]*right: 8px/.test(cmp) && /\.cmpSheetFull \.lead \{[^}]*min-height: 44px/.test(cmp), 'titre à la hauteur de la ✕ (même ligne, 44 px), ✕ à droite');
assert(/\.cmpChoice \{[^}]*min-height: 64px[^}]*border-radius: var\(--radius-md\)/.test(cmp) && /className = 'cmpChoice'/.test(app) && /class="cmpChoices" id="onbProfileChoices"/.test(html), 'cases de choix larges et rectangulaires : composant unique .cmpChoice');
assert(/function onbClose\(\)[\s\S]{0,700}PREV = \{ details: 'profil', ia: 'details', activites: 'ia' \}/.test(app) && /\$\('onbStepsClose'\)\.addEventListener\('click', onbClose\)/.test(app) && /\$\('onbActivitiesBack'\)\.addEventListener\('click', onbClose\)/.test(app), '✕ : une étape en arrière (Activités > Mon IA > Détails > Profil)');
assert(/onbCurStep === 'profil'[^\n]*bsLockExit\(\)/.test(app) && !/onbCurStep === 'profil'[^\n]*location\.reload/.test(app), 'sur Profil : retour à « Commencer » en place (bsLockExit), sans rechargement');
assert(/step: prev, back: true/.test(app), 'le recul demande au serveur de redescendre l\'étape de reprise');
assert(/onbDraft\.name/.test(app) && /\$\('onbDetailName'\)\.value = onbDraft\.name/.test(app) && /onbProfileType = onbDraft\.type/.test(app), 'réponses saisies conservées et restaurées au retour');
assert(/removeSplash\(true\)/.test(html) && /#bootSplash\.bsArrival \{ z-index: 0; \}/.test(html) && /bsArrivalEnd/.test(app) && /window\.bsArrivalWanted/.test(app), 'le fond coloré de l\'accueil reste sous les feuilles jusqu\'à la fin de l\'arrivée');
assert(/#onboarding:has\(#onbSteps:not\(\.hidden\)\)[^{]*\{ background: none/.test(reg), 'l\'écran #onboarding est transparent (le fond de l\'accueil se voit à travers le verre)');
assert(app.includes("onbCurStep === 'details' && !$('onbPhoneOtp').classList.contains('hidden')) { onbDetailMode(false)") && html.slice(html.indexOf('id="onbSteps"'), html.indexOf('id="onbExisting"')).includes('id="onbPhoneOtp"'), 'Détails : numéro et 6 cases du code texto DANS la feuille ; ✕ sur les 6 cases revient au formulaire');
assert(app.includes("api('POST', '/api/profile/onboarding/restart')"), 'sur Profil : la ✕ efface ce que l arrivée a créé (route dédiée) avant le retour à Commencer');
console.log(failed ? '\n' + failed + ' échec(s)' : '\nOK');
process.exit(failed ? 1 : 0);
