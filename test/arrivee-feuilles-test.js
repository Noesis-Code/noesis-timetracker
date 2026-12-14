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
assert(/function onbClose\(\)[\s\S]{0,1200}bsLockExit\(\)/.test(app) && /ONB_PREV\[onbCurStep\]\) \{ onbGoBack/.test(app) && /\$\('onbStepsClose'\)\.addEventListener\('click', onbClose\)/.test(app) && /\$\('onbActivitiesBack'\)\.addEventListener\('click', onbClose\)/.test(app), "✕ à partir de la 2e page = page précédente ; 1re page : quitte vers Commencer (déconnexion locale)");
assert(/bsArrival'\) && window\.bsLockExit\) \{[^\n]*bsLockExit\(\)/.test(app), '✕ : retour à « Commencer » en place (bsLockExit), sans rechargement');
assert(/step: prev, back: true/.test(app), 'le recul demande au serveur de redescendre l\'étape de reprise');
assert(/onbDraft\.name/.test(app) && /\$\('onbDetailName'\)\.value = onbDraft\.name/.test(app) && /onbProfileType = onbDraft\.type/.test(app), 'réponses saisies conservées et restaurées au retour');
assert(/removeSplash\(true\)/.test(html) && /#bootSplash\.bsArrival \{ z-index: 0; \}/.test(html) && /bsArrivalEnd/.test(app) && /window\.bsArrivalWanted/.test(app), 'le fond coloré de l\'accueil reste sous les feuilles jusqu\'à la fin de l\'arrivée');
assert(/#onboarding:has\(#onbSteps:not\(\.hidden\)\)[^{]*\{ background: none/.test(reg), 'l\'écran #onboarding est transparent (le fond de l\'accueil se voit à travers le verre)');
assert(app.includes("onbSheetOpen('onbSheetPhone')") && html.includes('id="onbSheetPhone"') && html.slice(html.indexOf('id="onbSheetPhone"'), html.indexOf('id="onbFaceStep"')).includes('id="onbPhoneOtp"') && app.includes("$('onbSheetPhoneClose').addEventListener('click', onbSheetClose)"), 'Détails : les 6 cases du code texto sont dans une feuille qui monte du bas (page Identité immobile derrière) ; ✕ la ferme et revient au formulaire');
assert(/noesis_arrival_wiped/.test(app) && /noesis_arrival_wiped/.test(html) && /prA\.onboardingStep/.test(html), "rechargement pendant l'arrivée : profil local effacé (index.html), jamais « Bienvenue »");
// Profil = domaine (12 déc. 2026)
assert(/ONB_PROFILE_TYPES = \[\['affaires', 'Affaires'\], \['art', 'Art'\], \['carriere', 'Carrière'\], \['etudes', 'Études'\], \['famille', 'Famille'\], \['sante', 'Santé'\], \['autre', 'Autre'\]\]/.test(app), 'Profil : 7 choix d\'un mot, ordre alphabétique, « Autre » en dernier, valeurs stables');
const profBlock = html.slice(html.indexOf('id="onbProfileStep"'), html.indexOf('id="onbDetailStep"'));
assert(/Dans quel domaine souhaitez-vous exceller \?/.test(profBlock) && !/Continuer/.test(profBlock) && !/onbProfileNext/.test(html + app), 'Profil : nouveau titre, plus de bouton Continuer');
assert(/id="onbSheetOther"/.test(html) && /id="onbSheetBiz"/.test(html) && /Quel est votre statut \?/.test(html) && /\.cmpSheetUp \{[^}]*transform: translateY\(105%\)/.test(cmp), 'feuilles montantes « Autre » et « Affaires » (.cmpSheetUp, format Mon courriel)');
assert(/ONB_BIZ_TYPES = \[\['entreprise', 'Entreprise'\], \['independant', 'Indépendant'\], \['autre', 'Autre'\]\]/.test(app) && /profileDetail === 'entreprise'/.test(app), 'Affaires : Entreprise, Indépendant, Autre ; Entreprise = nom d\'entreprise à Détails (compte individuel)');
assert(/function onbParts/.test(app) && !/translateX\(100%\)/.test(app) && /prefers-reduced-motion/.test(app) && /onbResume\(target, 'back'\)/.test(app) && /onbResume\('details', 'fwd'\)/.test(app) && /onbResume\('faceid', 'fwd'\)/.test(app) && /id="onbFaceYes"/.test(html) && /id="onbDetailSecCo"/.test(html) && /id="onbDetailSecResp"/.test(html), 'transition de contenu seul (boutons latéraux, titre qui roule), écran Face ID, sections Entreprise');
assert(!/\.cmpSheetUp[^{]*\{[^}]*(#[0-9a-fA-F]{3,6}\b|rgb\()/.test(cmp), 'feuille montante : aucune couleur en dur');
assert(['onbDetailCompany', 'onbDetailDomain', 'onbDetailName', 'onbDetailLast', 'onbDetailPhone'].map((i) => html.indexOf('id="' + i + '"')).every((v, i, a) => v > 0 && (i === 0 || v > a[i - 1])) && /<select class="spIn hidden" id="onbDetailDomain"/.test(html) && (html.match(/<option value="[a-z]+">/g) || []).length >= 15, 'Détails : ordre entreprise, domaine (liste déroulante de 15), prénom, nom, cellulaire');
assert(app.includes("function onbIsCompany()") && app.includes("$('onbDetailCompany').classList.toggle('hidden', code || onbPhoneOnly || !onbIsCompany())") && !/select.spIn[^}]*#[0-9a-fA-F]{3,6}b/.test(reg), 'Détails : champs entreprise seulement pour Affaires > Entreprise, aucune couleur en dur');
assert(/p\.state === 'resume'/.test(html) && /window\.bsResumeDone = function/.test(app) && /onbResume\(np\.onboardingStep\)/.test(app), "reprise d'une arrivée inachevée : l'état 'resume' ferme la feuille et reprend à l'étape sauvegardée, sans mot de passe");
console.log(failed ? '\n' + failed + ' échec(s)' : '\nOK');
process.exit(failed ? 1 : 0);
