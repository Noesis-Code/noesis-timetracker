// Usage : node test/gaspard-garde-test.js — garde de la session de Gaspard (scripts/gaspard-garde.js) contre de vrais dépôts git
// temporaires (un distant nu + clones) : jamais main, base de la demande revérifiée avant chaque poussée, file d'attente d'Émilien,
// fichiers verrouillés, design par demande de fusion, et refus du hook PreToolUse.
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { mkTmp } = require('./lib/tmpdir');
const garde = require('../scripts/gaspard-garde.js');
const SCRIPT = path.join(__dirname, '..', 'scripts', 'gaspard-garde.js');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

const sh = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ' : ' + r.stderr); return r.stdout.trim(); };
const write = (cwd, f, t) => { fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true }); fs.writeFileSync(path.join(cwd, f), t); };
const commit = (cwd, f, t, m) => { write(cwd, f, t); sh(cwd, 'add', '-A'); sh(cwd, 'commit', '-q', '-m', m || 'c'); };
const garder = (cwd, ...a) => { const r = spawnSync('node', [SCRIPT, ...a], { cwd, encoding: 'utf8', env: { ...process.env, GASPARD_ROOT: cwd, GASPARD_REMOTE: 'origin' } }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; };

const tmp = mkTmp('tmt-gaspard-');
const bare = path.join(tmp, 'remote.git');
sh(tmp, 'init', '-q', '--bare', '-b', 'staging', bare);
sh(tmp, 'clone', '-q', bare, 'emilien');
const em = path.join(tmp, 'emilien');
for (const c of [['config', 'user.email', 'e@x.test'], ['config', 'user.name', 'Emilien']]) sh(em, ...c);
commit(em, 'public/app.js', 'a\n', 'base'); commit(em, 'server/a.js', 'a\n'); commit(em, 'docs/x.md', 'x\n');
write(em, 'docs/produit/file-attente.md', '- algo-connexion | Émilien | EN COURS | server/connexion/ | test\n- calendrier | Gaspard | EN COURS | server/cal.js | test\n');
sh(em, 'add', '-A'); sh(em, 'commit', '-q', '-m', 'file'); sh(em, 'push', '-q', 'origin', 'HEAD:staging');
sh(em, 'push', '-q', 'origin', 'HEAD:main');
sh(tmp, 'clone', '-q', '-b', 'staging', bare, 'gaspard');
const ga = path.join(tmp, 'gaspard');
for (const c of [['config', 'user.email', 'g@x.test'], ['config', 'user.name', 'Gaspard']]) sh(ga, ...c);
const remoteTip = (b) => sh(bare, 'rev-parse', b);
const mainAvant = remoteTip('main');

console.log('— ouverture');
let r = garder(ga, 'ouvrir', 'rdv', '--fichiers', 'server/a.js,docs/x.md');
assert(r.code === 0 && sh(ga, 'rev-parse', '--abbrev-ref', 'HEAD') === 'claude/rdv', 'ouvrir crée claude/rdv depuis origin/staging');
r = garder(ga, 'ouvrir', 'conn', '--fichiers', 'server/connexion/login.js');
assert(r.code === 3 && /chantier d'Émilien/.test(r.out), 'zone d\'un chantier d\'Émilien refusée sans validation');
assert(sh(ga, 'rev-parse', '--abbrev-ref', 'HEAD') === 'claude/rdv', 'aucune branche créée pour la demande refusée');

console.log('— poussée normale');
commit(ga, 'server/a.js', 'b\n', 'rdv');
r = garder(ga, 'verifier', 'rdv');
assert(r.code === 0 && /CONFORME/.test(r.out), 'verifier : conforme quand staging n\'a pas bougé');
r = garder(ga, 'pousser', 'rdv', '--dry-run');
assert(r.code === 0 && /Simulation/.test(r.out), 'pousser --dry-run ne pousse rien');

console.log('— staging bouge (Émilien pousse un autre fichier)');
commit(em, 'docs/autre.md', 'o\n', 'emilien autre'); sh(em, 'push', '-q', 'origin', 'HEAD:staging');
r = garder(ga, 'verifier', 'rdv');
assert(r.code === 4 && /STAGING A BOUGÉ/.test(r.out), 'verifier : staging a bougé = bloqué (code 4)');
r = garder(ga, 'pousser', 'rdv');
assert(r.code === 4 && remoteTip('staging') === sh(em, 'rev-parse', 'HEAD'), 'pousser refusé, staging inchangé');
r = garder(ga, 'rebaser', 'rdv');
assert(r.code === 0, 'rebaser (aucun fichier en commun) réussit');
r = garder(ga, 'verifier', 'rdv');
assert(r.code === 0, 'verifier conforme après rebase');
r = garder(ga, 'pousser', 'rdv');
assert(r.code === 0 && sh(bare, 'log', '-1', '--format=%s', 'staging') === 'rdv', 'pousser met le commit sur staging');
assert(remoteTip('main') === mainAvant, 'main n\'a pas bougé');

console.log('— même fichier modifié des deux côtés');
sh(ga, 'switch', '-q', '--detach', 'origin/staging');
r = garder(ga, 'ouvrir', 'cal', '--fichiers', 'server/a.js');
assert(r.code === 0, 'nouvelle demande ouverte sur le staging à jour');
commit(ga, 'server/a.js', 'gaspard\n', 'cal');
sh(em, 'pull', '-q', '--rebase', 'origin', 'staging'); commit(em, 'server/a.js', 'emilien\n', 'emilien a'); sh(em, 'push', '-q', 'origin', 'HEAD:staging');
r = garder(ga, 'verifier', 'cal');
assert(r.code === 3 && /modifiés des deux côtés/.test(r.out), 'chevauchement détecté (code 3)');
r = garder(ga, 'rebaser', 'cal');
assert(r.code === 3 && /BLOQUÉ/.test(r.out), 'rebaser refuse sans accord d\'Émilien');
r = garder(ga, 'pousser', 'cal');
assert(r.code !== 0 && sh(bare, 'log', '-1', '--format=%s', 'staging') === 'emilien a', 'rien n\'est poussé');

console.log('— fichiers verrouillés, hors zone, design');
sh(ga, 'switch', '-q', '--detach', 'origin/staging');
garder(ga, 'ouvrir', 'verrou', '--fichiers', 'docs/');
commit(ga, 'CLAUDE.md', 'x\n', 'v');
r = garder(ga, 'verifier', 'verrou');
assert(r.code !== 0 && /verrouillés/.test(r.out) && /Hors de la zone/.test(r.out), 'CLAUDE.md : verrouillé et hors zone');
sh(ga, 'switch', '-q', '--detach', 'origin/staging');
garder(ga, 'ouvrir', 'design', '--fichiers', 'public/');
commit(ga, 'public/app.js', 'z\n', 'd');
const avant = remoteTip('staging');
r = garder(ga, 'pousser', 'design');
assert(r.code === 0 && remoteTip('staging') === avant && /refs\/heads\/claude\/design|claude\/design/.test(r.out + sh(bare, 'branch', '--list', 'claude/design')), 'public/ : branche claude/design poussée, staging intact');

console.log('— hook PreToolUse');
const B = (command) => garde.refuseTool('Bash', { command });
const refus = [
  'git push origin HEAD:main', 'git push', 'git push --force origin staging', 'git -C /x push origin staging',
  'git checkout main', 'git switch staging', 'git merge origin/main', 'git stash', 'git reset --hard origin/main', 'git rebase origin/staging',
  'git branch -D claude/x', 'gh pr merge 12', 'gh pr create --base main --title x', 'gh pr create --title x', 'gh api -X PUT repos/a/b/pulls/1/merge',
  'gh api -X POST repos/a/b/git/refs -f ref=refs/heads/main', 'gh api repos/a/b/pulls -f base=main -f head=x', 'gh repo delete a/b', 'railway up', 'railway up --environment production',
  'curl -X POST https://web-production-15a4a.up.railway.app/api/x', 'powershell ./deploy.ps1', 'cd x && git push origin staging',
];
for (const c of refus) assert(!!B(c), 'refusé : ' + c);
const permis = [
  'git status', 'git fetch origin staging', 'git log --oneline origin/staging', 'git diff origin/staging', 'git commit -m "push to main later"',
  'git add -A', 'git worktree add ../wt -b claude/x origin/staging', 'node scripts/gaspard-garde.js pousser rdv', 'gh pr create --base staging --title x',
  'gh pr view 3', 'gh api repos/Noesis-Code/noesis-timetracker/pulls -f base=staging -f head=claude/x -f title=x', 'gh api repos/a/b/pulls/3', 'railway logs --environment staging', 'node --check public/app.js',
  'git commit -m "$(cat <<\'EOF\'\nfusion main\nEOF\n)"',
];
for (const c of permis) assert(!B(c), 'permis : ' + c.split('\n')[0]);
assert(!!garde.refuseTool('Edit', { file_path: '/r/CLAUDE.md' }) && !!garde.refuseTool('Write', { file_path: '/r/scripts/gaspard-garde.js' }) && !garde.refuseTool('Edit', { file_path: '/r/public/app.js' }), 'Edit : fichiers verrouillés refusés, le reste permis');
assert(!!garde.refuseTool('mcp__TiMeTracker__creer_tache', {}) && !garde.refuseTool('mcp__TimeTracker_-_Staging__creer_tache', {}), 'MCP TiMeTracker (production) refusé, Staging permis');
assert(!garde.refuseTool('mcp__Railway__list-services', {}) && !!garde.refuseTool('mcp__Railway__redeploy', { environment: 'production' }) && !garde.refuseTool('mcp__Railway__redeploy', { environment: 'staging' }) && !!garde.refuseTool('mcp__Railway__set-variables', { x: 1 }), 'MCP Railway : lecture permise, écriture seulement sur staging explicite');
assert(!!garde.refuseTool('mcp__plugin_github_github__merge_pull_request', {}) && !!garde.refuseTool('mcp__plugin_github_github__create_pull_request', { base: 'main' }) && !garde.refuseTool('mcp__plugin_github_github__create_pull_request', { base: 'staging' }), 'MCP GitHub : fusion et main refusés, demande vers staging permise');
let h = spawnSync('node', [SCRIPT, 'hook'], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push origin main' } }), encoding: 'utf8', env: { ...process.env, TMT_ROLE: 'gaspard' } });
assert(h.status === 2 && /REFUSÉ/.test(h.stderr), 'hook actif (TMT_ROLE=gaspard) : code 2 et message');
const env2 = { ...process.env }; delete env2.TMT_ROLE;
h = spawnSync('node', [SCRIPT, 'hook'], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push origin main' } }), encoding: 'utf8', env: env2 });
assert(h.status === 0, 'hook inactif sans TMT_ROLE : sessions d\'Émilien inchangées');
assert(remoteTip('main') === mainAvant, 'main du distant jamais modifié pendant toute la suite');

console.log(failed ? failed + ' échec(s).' : 'Garde de Gaspard : tout passe.');
process.exit(failed ? 1 : 0);
