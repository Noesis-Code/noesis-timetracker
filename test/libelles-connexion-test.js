// Libellés de la feuille de connexion (11 déc. 2026, Émilien) : titre du code, bouton « Changer de courriel », règles compactes, écran légal sans « Bienvenue ».
const fs = require('fs'), path = require('path');
const pub = path.join(__dirname, '..', 'public');
const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'css', 'composants.css'), 'utf8');
const i18n = fs.readFileSync(path.join(pub, 'i18n.js'), 'utf8');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
assert(/bsCodeView: 'Entrez le code'/.test(html) && !/Entrez le code reçu/.test(html + i18n) && /'Entrez le code': 'Enter the code'/.test(i18n), 'vue du code : titre « Entrez le code »');
assert(/<button type="button" class="spO" id="bsBack">Changer de courriel<\/button>/.test(html), '« Changer de courriel » = bouton .spO (comme Continuer avec Google), pas .spMain');
assert(/class="spLk" id="bsResend">Renvoyer le code</.test(html), '« Renvoyer le code » reste un lien');
assert(/bsLegalView: 'Conditions et politiques'/.test(html) && /view\('bsLegalView'\)/.test(html) && !/view\('bsLegalView', T\('Bienvenue/.test(html) && /'Conditions et politiques': /.test(i18n), 'écran légal : titre « Conditions et politiques », plus de « Bienvenue {nom} »');
assert(/T\('Bienvenue \{name\}\.'/.test(html), 'les écrans 1 et de reconnaissance gardent « Bienvenue {nom}. »');
const rule = (css.match(/\.cmpRule \{[^}]*\}/) || [''])[0];
assert(/font-size: 13px/.test(rule) && /flex-wrap: wrap/.test(css.match(/\.cmpRules \{[^}]*\}/)[0]) && /width: 12px; height: 12px/.test(css), 'règles du mot de passe : 13 px minimum (R7), pastille 12 px, disposition en ligne qui passe à la ligne');
assert((html.match(/class="cmpRule"/g) || []).length === 5 && !/bsPwdConfView[\s\S]{0,400}cmpRule/.test(html.split('id="bsLegalView"')[0].split('id="bsPwdConfView"')[1] || ''), 'cinq règles, aucune sur l\'écran « Confirmez »');
if (failed) { console.log(failed + ' échec(s)'); process.exit(1); }
console.log('Libellés de connexion : OK');
