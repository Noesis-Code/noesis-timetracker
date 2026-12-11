// Collage dans les champs (11 déc. 2026) : aucun champ de saisie n'est en user-select:none ; icône « coller » (.cmpPaste) visible champ vide seulement ; clic = lecture du presse-papier. Usage : node test/coller-champs-test.js
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const R = path.join(__dirname, '..');
let failed = 0; const ok = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');
// 1) CSS : aucune règle user-select:none ne vise un input/textarea (ni un champ de la feuille)
const files = ['public/styles.css', 'public/index.html'].concat(fs.readdirSync(path.join(R, 'public/css')).map((n) => 'public/css/' + n));
let bad = [];
for (const f of files) {
  const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*user-select\s*:\s*none[^{}]*)\}/g; let m;
  while ((m = re.exec(css))) if (m[1].split(',').some((s) => /(^|[\s>+~])(input|textarea)\b|\.spIn\b|\.bsOtpIn\b|^\s*\*\s*$|\[contenteditable/.test(s.trim()) )) bad.push(f + ' : ' + m[1].trim().slice(0, 60));
}
ok(bad.length === 0, 'aucun input/textarea (ni *) en user-select:none' + (bad.length ? ' : ' + bad.join(' | ') : ''));
const st = read('public/styles.css');
ok(/input, textarea[^{]*\{[^}]*user-select: text/.test(st), 'styles.css autorise la sélection dans input/textarea');
const idx = read('public/index.html');
ok(/#bootSplash \.spSh input \{[^}]*user-select: text/.test(idx) && /#bootSplash\.bsSheet \{ touch-action: manipulation/.test(idx), 'feuille de connexion : sélection et collage explicitement permis');
ok(!/id="bsCode"[^>]*maxlength/.test(idx), 'code à 6 cases : pas de maxlength (un code collé « 123 456 » est nettoyé en JS)');
// 3) Aucun gestionnaire n'annule contextmenu/selectstart sur un champ : un preventDefault de ces événements ne vise qu'un bouton ou doit exclure input/textarea/contenteditable
const js = ['public/app.js', 'public/index.html'].concat(fs.readdirSync(path.join(R, 'public/js')).map((n) => 'public/js/' + n));
const badJs = [];
for (const f of js) for (const l of read(f).split(String.fromCharCode(10))) {
  if (/addEventListener\(\s*['"](contextmenu|selectstart)['"]/.test(l) && /preventDefault|return false/.test(l)) {
    if (/document\.|window\.|body\./.test(l) || !/input, textarea|btn\.|bubAct\./.test(l)) badJs.push(f + ' : ' + l.trim().slice(0, 70));
  }
  if (/\bon(contextmenu|selectstart)\s*=/.test(l)) badJs.push(f + ' : ' + l.trim().slice(0, 70));
}
ok(badJs.length === 0, 'aucun contextmenu/selectstart annulé globalement ou sur un conteneur pouvant contenir un champ' + (badJs.length ? ' : ' + badJs.join(' | ') : ''));
ok(/closest\('input, textarea, \[contenteditable\]'\)\) \|\| \(o\.ignoreSel/.test(read('public/js/composants.js')), "l'appui long de glisser (holdDrag) ignore les champs de saisie");
if (failed) { console.log(failed + ' échec(s)'); process.exit(1); } console.log('OK');
