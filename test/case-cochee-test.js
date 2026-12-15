// Case « J'accepte » de la feuille d'accueil : l'état coché doit avoir un rendu visible (violet de l'app + coche sombre, jetons existants), décoché = verre.
const fs = require('node:fs');
const path = require('node:path');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const checked = (html.match(/#bootSplash \.spChk input:checked \{([^}]*)\}/) || [])[1] || '';
const tick = (html.match(/#bootSplash \.spChk input:checked::after \{([^}]*)\}/) || [])[1] || '';
assert(/background:\s*var\(--purple\)/.test(checked), 'cochée : fond violet (jeton --purple)');
assert(/border-width:\s*0 2px 2px 0/.test(tick) && /var\(--on-action\)/.test(tick) && /content:\s*""/.test(tick), 'cochée : coche sombre (jeton --on-action)');
assert(!/#[0-9a-fA-F]{3,8}\b|rgb\(/.test(checked + tick), 'aucune couleur en dur dans le rendu coché');
assert(/\.spChk input \{[^}]*position: relative/.test(html), 'la case positionne sa coche');
// activation de Continuer : écouteur change sur la case
assert(/i === 'bsTerms'\) pwdState\(\)/.test(html), 'cocher la case recalcule Continuer');
if (failed) { console.log(failed + ' échec(s)'); process.exit(1); }
console.log('Case cochée : OK');
