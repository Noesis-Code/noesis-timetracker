// Prévient quand une fiche de docs/produit dépasse 40 lignes (règle d'Émilien, 8 déc. 2026).
const fs = require('fs'), path = require('path');
const MAX = 40;
let bad = 0;
(function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name.endsWith('.md')) {
      const n = fs.readFileSync(p, 'utf8').split('\n').length - 1;
      if (n > MAX) { console.log('TROP LONG (' + n + ' lignes) : ' + p); bad++; }
    }
  }
})(path.join(__dirname, '..', 'docs', 'produit'));
console.log(bad ? bad + ' fiche(s) à découper.' : 'Toutes les fiches font ' + MAX + ' lignes ou moins.');
process.exit(bad ? 1 : 0);
