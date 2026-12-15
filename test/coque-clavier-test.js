// Coque iOS : native-shell.js n'appelle pas le plugin Keyboard (barre d'accessoires intacte, menu « Coller » des champs) et aucun écouteur global ne bloque contextmenu/selectstart.
const fs = require('fs'), path = require('path'), assert = require('assert');
const shell = fs.readFileSync(path.join(__dirname, '../public/js/native-shell.js'), 'utf8');
assert(!/setAccessoryBarVisible/.test(shell.replace(/\/\/.*$/gm, '')), 'native-shell.js ne doit plus masquer la barre d\'accessoires');
for (const f of ['public/index.html', 'public/app.js', 'public/js/composants.js', 'public/js/verrou.js']) {
  const t = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert(!/document\.addEventListener\(\s*['"](selectstart|contextmenu)['"]/.test(t), f + ' : écouteur global bloquant la sélection');
}
console.log('coque-clavier-test : OK');
