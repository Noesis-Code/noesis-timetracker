#!/usr/bin/env node
// Garde de la session « coordinateur de Gaspard » (voir .claude/agents/coordinateur-gaspard.md).
// Deux rôles :
//   1. Commandes du flux de travail : ouvrir / verifier / rebaser / pousser / fusionner.
//      Elles ne touchent que `staging` (jamais `main`) et refusent de pousser si `staging` a bougé depuis
//      la demande sans que la branche ait été remise à jour ET revérifiée, ou si la branche touche la zone
//      d'un chantier d'Émilien (docs/produit/file-attente.md) sans sa validation confirmée.
//   2. `hook` : garde PreToolUse de Claude Code (voir .claude/settings.json). Actif seulement si
//      TMT_ROLE=gaspard ; sans cette variable il laisse tout passer (sessions d'Émilien inchangées).
// Aucune dépendance. Codes de sortie : 0 ok · 2 refus du hook · 3 bloqué (chevauchement) · 4 à rebaser · 1 autre erreur.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.GASPARD_ROOT || path.resolve(__dirname, '..');
const REMOTE = process.env.GASPARD_REMOTE || 'origin';
const TARGET = 'staging';
const REPO_RE = /Noesis-Code\/noesis-timetracker(?:\.git)?\/?$/i;
const QUEUE = 'docs/produit/file-attente.md';
// Règles verrouillées et garde lui-même : jamais modifiables par la session de Gaspard.
const LOCKED = ['CLAUDE.md', 'DECISIONS.md', 'docs/regles/regles-rangement.md', '.claude/settings.json',
  '.claude/agents/coordinateur-gaspard.md', 'scripts/gaspard-garde.js', '.github/workflows/'];

// ---------- git ----------
function git(args, opt = {}) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0 && !opt.soft) throw new Error('git ' + args.join(' ') + ' : ' + (r.stderr || r.stdout || '').trim());
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
const g = (...a) => git(a).out;
const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const tip = () => g('rev-parse', REMOTE + '/' + TARGET);
const fetchStaging = () => git(['fetch', '--quiet', REMOTE, TARGET]);
const branchNow = () => g('rev-parse', '--abbrev-ref', 'HEAD');

function checkRemote() {
  const url = g('config', '--get', 'remote.' + REMOTE + '.url');
  if (!process.env.GASPARD_REMOTE && !REPO_RE.test(url)) throw new Error('Le dépôt distant (' + REMOTE + ') n\'est pas Noesis-Code/noesis-timetracker : arrêt.');
}

// ---------- état local d'une demande (jamais commité) ----------
const stateFile = (sujet) => path.join(path.resolve(ROOT, g('rev-parse', '--git-common-dir')), 'gaspard', sujet + '.json');
function loadState(sujet) { try { return JSON.parse(fs.readFileSync(stateFile(sujet), 'utf8')); } catch (e) { return null; } }
function saveState(sujet, st) { const f = stateFile(sujet); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(st, null, 2)); }
const checkSujet = (s) => { if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(s || '')) throw new Error('Sujet invalide (minuscules, chiffres, tirets) : ' + s); };

// ---------- file d'attente ----------
// Ligne : - sujet | propriétaire | statut | zone (chemins séparés par des virgules, préfixes de dossier ou « * ») | note
function parseQueue(text) {
  return lines(text || '').filter((l) => l.startsWith('- ') && l.split('|').length >= 4).map((l) => {
    const p = l.slice(2).split('|').map((x) => x.trim());
    return { sujet: p[0], proprio: p[1], statut: p[2], zone: p[3].split(',').map((x) => x.trim()).filter((x) => x && x !== '?'), note: p[4] || '' };
  });
}
function readQueue() {
  const live = git(['show', REMOTE + '/' + TARGET + ':' + QUEUE], { soft: true });
  if (live.ok) return parseQueue(live.out);
  try { return parseQueue(fs.readFileSync(path.join(ROOT, QUEUE), 'utf8')); } catch (e) { return []; }
}
const touches = (file, zone) => zone.some((z) => z === file || (z.endsWith('*') ? file.startsWith(z.slice(0, -1)) : file.startsWith(z.endsWith('/') ? z : z + '/')));
const isEmilien = (e) => /[ée]milien/i.test(e.proprio) && /EN COURS|SUR STAGING/i.test(e.statut);
function conflitsEmilien(files) {
  const out = [];
  for (const e of readQueue().filter(isEmilien)) {
    const hit = files.filter((f) => touches(f, e.zone));
    if (hit.length) out.push({ sujet: e.sujet, statut: e.statut, fichiers: hit });
  }
  return out;
}
const lockedHits = (files) => files.filter((f) => LOCKED.some((l) => f === l || (l.endsWith('/') && f.startsWith(l))));

// ---------- commandes ----------
function ouvrir(sujet, opt) {
  checkSujet(sujet); checkRemote(); fetchStaging();
  const zone = (opt.fichiers || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!zone.length) throw new Error('Précisez --fichiers a,b (zone prévue : fichiers ou dossiers que la demande touchera).');
  const conf = conflitsEmilien(zone);
  const validation = (opt.validation || '').trim();
  if (conf.length && validation.length < 10) {
    return { ok: false, code: 3, msg: 'BLOQUÉ : la zone demandée est celle d\'un chantier d\'Émilien (' + conf.map((c) => c.sujet + ' [' + c.statut + '] : ' + c.fichiers.join(', ')).join(' ; ') + '). Demandez sa validation, puis relancez avec --validation "<sa réponse>".' };
  }
  const branche = 'claude/' + sujet;
  if (branchNow() !== branche) {
    if (git(['rev-parse', '--verify', '--quiet', 'refs/heads/' + branche], { soft: true }).ok) throw new Error('La branche ' + branche + ' existe déjà : placez-vous dessus (ou utilisez `rebaser`).');
    if (g('status', '--porcelain')) throw new Error('Arbre de travail non propre : validez ou rangez (commit WIP, jamais git stash).');
    git(['switch', '-c', branche, REMOTE + '/' + TARGET]);
  }
  const base = tip();
  saveState(sujet, { sujet, base, ouvert: new Date().toISOString(), zone, validation: validation || null });
  return { ok: true, msg: 'Demande ouverte : ' + branche + ' basée sur ' + REMOTE + '/' + TARGET + '@' + base.slice(0, 9) + (conf.length ? ' (chevauchement validé par Émilien)' : '') + '.' };
}

function verifier(sujet, opt = {}) {
  checkSujet(sujet); checkRemote();
  const st = loadState(sujet); const problemes = []; const notes = [];
  if (!st) return { ok: false, code: 1, problemes: ['Demande non ouverte : lancez `ouvrir ' + sujet + ' --fichiers ...`.'] };
  if (!opt.sansFetch) fetchStaging();
  const branche = 'claude/' + sujet; const t = tip();
  if (branchNow() !== branche) problemes.push('Branche courante ' + branchNow() + ' ≠ ' + branche + '.');
  if (g('status', '--porcelain')) problemes.push('Arbre de travail non propre (changements non validés).');
  const mine = lines(g('diff', '--name-only', REMOTE + '/' + TARGET + '...HEAD'));
  let code = 1;
  if (t !== st.base) {
    const since = lines(g('diff', '--name-only', st.base, t));
    const chevauche = mine.filter((f) => since.includes(f));
    const dernier = g('log', '-1', '--format=%an, %ar : %s', t);
    problemes.push('STAGING A BOUGÉ depuis la demande (' + st.base.slice(0, 9) + ' → ' + t.slice(0, 9) + ', ' + since.length + ' fichier(s) ; dernier commit : ' + dernier + ').');
    if (chevauche.length) { problemes.push('Fichiers modifiés des deux côtés : ' + chevauche.join(', ') + ' → arrêt, prévenez Émilien ; ne pas pousser.'); code = 3; }
    else { problemes.push('Aucun fichier en commun : `rebaser ' + sujet + '`, relancez les tests, puis `verifier` à nouveau.'); code = 4; }
  } else if (!git(['merge-base', '--is-ancestor', t, 'HEAD'], { soft: true }).ok) {
    problemes.push('La branche ne contient pas ' + REMOTE + '/' + TARGET + ' : `rebaser ' + sujet + '`.'); code = 4;
  }
  if (!mine.length) problemes.push('Aucun changement par rapport à ' + REMOTE + '/' + TARGET + '.');
  if (mine.length && !lines(g('log', '--format=%h', REMOTE + '/' + TARGET + '..HEAD')).length) problemes.push('Aucun commit sur la branche.');
  const verrou = lockedHits(mine);
  if (verrou.length) problemes.push('Fichiers verrouillés (règles d\'Émilien ou garde) : ' + verrou.join(', ') + '.');
  const dehors = mine.filter((f) => !touches(f, st.zone));
  if (dehors.length) problemes.push('Hors de la zone déclarée à l\'ouverture (' + st.zone.join(', ') + ') : ' + dehors.slice(0, 8).join(', ') + ' → arrêt, signalez-le (la demande a débordé).');
  const conf = conflitsEmilien(mine);
  if (conf.length && !st.validation) { problemes.push('Zone d\'un chantier d\'Émilien sans sa validation : ' + conf.map((c) => c.sujet + ' (' + c.fichiers.join(', ') + ')').join(' ; ') + '.'); code = 3; }
  const parPR = mine.some((f) => f.startsWith('public/') || f.startsWith('trade-tracker/public/'));
  if (parPR) notes.push('Le design (public/) passe par une demande de fusion vers staging (modèle .github/pull_request_template.md) : `pousser` envoie la branche, jamais directement sur staging.');
  return { ok: !problemes.length, code: problemes.length ? code : 0, problemes, notes, fichiers: mine, parPR, base: st.base, tip: t, branche };
}

function rebaser(sujet, opt) {
  checkSujet(sujet); checkRemote();
  const st = loadState(sujet); if (!st) throw new Error('Demande non ouverte.');
  fetchStaging();
  if (branchNow() !== 'claude/' + sujet) throw new Error('Placez-vous sur claude/' + sujet + '.');
  if (g('status', '--porcelain')) throw new Error('Arbre de travail non propre.');
  const t = tip();
  const since = t === st.base ? [] : lines(g('diff', '--name-only', st.base, t));
  const mine = lines(g('diff', '--name-only', REMOTE + '/' + TARGET + '...HEAD'));
  const chevauche = mine.filter((f) => since.includes(f));
  if (chevauche.length && (opt.confirme || '').trim().length < 10) {
    return { ok: false, code: 3, msg: 'BLOQUÉ : ' + chevauche.join(', ') + ' modifié(s) sur staging depuis la demande. Prévenez Émilien ; avec son accord relancez `rebaser --confirme "<sa réponse>"`.' };
  }
  const r = git(['rebase', REMOTE + '/' + TARGET], { soft: true });
  if (!r.ok) { git(['rebase', '--abort'], { soft: true }); return { ok: false, code: 3, msg: 'Conflit au rebase (abandonné, rien perdu) : ' + r.err.split('\n')[0] + ' — prévenez Émilien.' }; }
  saveState(sujet, { ...st, base: t, rebase: new Date().toISOString() });
  return { ok: true, msg: 'Rebasé sur ' + REMOTE + '/' + TARGET + '@' + t.slice(0, 9) + '. Relancez les tests du périmètre (node --check, suite-verrouillee.sh) puis `verifier`.' };
}

function pousser(sujet, opt) {
  const v = verifier(sujet);
  if (!v.ok) return { ok: false, code: v.code, msg: v.problemes.join('\n') };
  fetchStaging();
  if (tip() !== v.base) return { ok: false, code: 4, msg: 'STAGING A BOUGÉ pendant la vérification : relancez `verifier`.' };
  const dest = v.parPR ? 'refs/heads/' + v.branche : 'refs/heads/' + TARGET;
  if (opt.dryRun) return { ok: true, msg: 'Simulation : tout est conforme, `git push ' + REMOTE + ' HEAD:' + dest + '` serait lancé.' };
  const r = git(['push', REMOTE, 'HEAD:' + dest], { soft: true });
  if (!r.ok) return { ok: false, code: 4, msg: 'Poussée refusée (pas de --force) : ' + r.err.split('\n').slice(-2).join(' ') + ' — `rebaser` puis `verifier`.' };
  return { ok: true, msg: v.parPR
    ? 'Branche ' + v.branche + ' poussée. Ouvrez la demande : gh api repos/Noesis-Code/noesis-timetracker/pulls -f title=... -f head=' + v.branche + ' -f base=' + TARGET + ' -f body=... puis lancez l\'agent relecteur, puis `fusionner <n°>`.'
    : 'Poussé sur ' + TARGET + '. Ajoutez/mettez à jour la ligne de ' + QUEUE + ' (statut SUR STAGING) et ' + 'docs/produit/etat.md.' };
}

function ghJson(args) { const r = spawnSync('gh', args, { cwd: ROOT, encoding: 'utf8' }); if (r.status !== 0) throw new Error('gh ' + args.join(' ') + ' : ' + (r.stderr || '').trim()); return JSON.parse(r.stdout); }
function fusionner(num) {
  checkRemote();
  const url = g('config', '--get', 'remote.' + REMOTE + '.url').replace(/^.*github\.com[/:]/, '').replace(/\.git$/, '');
  const pr = ghJson(['api', 'repos/' + url + '/pulls/' + num]);
  if (pr.base.ref !== TARGET) return { ok: false, code: 1, msg: 'REFUS : la demande vise ' + pr.base.ref + ', pas ' + TARGET + '.' };
  const m = /^claude\/(.+)$/.exec(pr.head.ref); if (!m) return { ok: false, code: 1, msg: 'REFUS : branche ' + pr.head.ref + ' hors de claude/<sujet>.' };
  const st = loadState(m[1]); if (!st) return { ok: false, code: 1, msg: 'REFUS : aucune demande ouverte pour ' + m[1] + ' (état local absent).' };
  fetchStaging(); git(['fetch', '--quiet', REMOTE, pr.head.ref]);
  const t = tip();
  if (t !== st.base) return { ok: false, code: 4, msg: 'STAGING A BOUGÉ depuis la demande (' + st.base.slice(0, 9) + ' → ' + t.slice(0, 9) + ') : `rebaser`, retester, repousser la branche, `verifier`.' };
  if (!git(['merge-base', '--is-ancestor', t, 'FETCH_HEAD'], { soft: true }).ok) return { ok: false, code: 4, msg: 'La branche de la demande ne contient pas staging à jour : `rebaser` puis `pousser`.' };
  const files = lines(g('diff', '--name-only', t, 'FETCH_HEAD'));
  const conf = conflitsEmilien(files);
  if (lockedHits(files).length) return { ok: false, code: 1, msg: 'REFUS : fichiers verrouillés dans la demande : ' + lockedHits(files).join(', ') };
  if (conf.length && !st.validation) return { ok: false, code: 3, msg: 'REFUS : zone d\'un chantier d\'Émilien sans sa validation (' + conf.map((c) => c.sujet).join(', ') + ').' };
  const checks = ghJson(['api', 'repos/' + url + '/commits/' + pr.head.sha + '/check-runs']).check_runs || [];
  if (!checks.length || checks.some((c) => c.status !== 'completed' || c.conclusion !== 'success')) return { ok: false, code: 1, msg: 'REFUS : contrôle « Garde-fous staging » absent ou pas vert (jamais de fusion avec un contrôle rouge).' };
  if (!/relecteur *:/i.test(pr.body || '')) return { ok: false, code: 1, msg: 'REFUS : ligne « Relecteur : OK » absente de la description.' };
  const r = spawnSync('gh', ['api', '-X', 'PUT', 'repos/' + url + '/pulls/' + num + '/merge', '-f', 'sha=' + pr.head.sha], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) return { ok: false, code: 1, msg: 'Fusion refusée : ' + (r.stderr || r.stdout).trim().split('\n')[0] };
  return { ok: true, msg: 'Demande ' + num + ' fusionnée dans ' + TARGET + ' (jamais main). Mettez à jour ' + QUEUE + ' et docs/produit/etat.md.' };
}

// ---------- hook PreToolUse (TMT_ROLE=gaspard) ----------
const READ_GIT = new Set(['log', 'diff', 'show', 'status', 'fetch', 'ls-remote', 'rev-parse', 'merge-base', 'branch', 'cat-file', 'ls-files', 'blame', 'remote', 'config', 'worktree', 'add', 'commit', 'restore', 'rm', 'mv']);
const RAILWAY_LECTURE = /^(list-|get-|describe-|search-|fetch-|whoami|environment-status|domain-status|railql-(query|schema|validate)|check-|sandbox-(status|show|check))/;
function gitSub(tokens) {
  let i = 1;
  while (i < tokens.length && tokens[i].startsWith('-')) { i += /^-(C|c)$|^--(git-dir|work-tree)$/.test(tokens[i]) ? 2 : 1; }
  return { sub: tokens[i] || '', rest: tokens.slice(i + 1) };
}
function refuseBash(cmd) {
  const flat = cmd.replace(/"[^"]*"|'[^']*'/g, '""');
  if (/web-production-15a4a/.test(cmd) && /-X\s*(POST|PUT|PATCH|DELETE)|--request|\s-d\s|--data|\s-F\s|--form/i.test(cmd)) return 'Aucune écriture sur l\'environnement de production.';
  if (/deploy\.ps1|\bpowershell\b/i.test(flat)) return 'Le script de déploiement est réservé à Émilien.';
  for (const seg of flat.split(/;|&&|\|\||\||\n/)) {
    const tk = seg.trim().replace(/^(?:\w+=\S*\s+)+/, '').split(/\s+/).filter(Boolean);
    if (!tk.length) continue;
    if (tk[0] === 'git') {
      const { sub, rest } = gitSub(tk);
      if (sub === 'push') return 'Poussée directe interdite : utilisez `node scripts/gaspard-garde.js pousser <sujet>` (staging seulement, après vérification de la base).';
      if (sub === 'rebase') return 'Utilisez `node scripts/gaspard-garde.js rebaser <sujet>` (met à jour la base de la demande).';
      if (['merge', 'stash', 'update-ref', 'filter-branch', 'reflog', 'gc', 'clean'].includes(sub) || (sub === 'reset' && rest.includes('--hard'))) return '`git ' + sub + '` interdit pour cette session (historique partagé, jamais de git stash).';
      if (/^(checkout|switch)$/.test(sub) && rest.some((x) => /^(?:origin\/)?(main|master|staging|production)$/.test(x))) return 'Ne travaillez jamais directement sur main/staging : branche claude/<sujet> (scripts/gaspard-garde.js ouvrir).';
      if (!READ_GIT.has(sub) && rest.concat(sub).some((x) => /(^|[/:])(main|master)$/.test(x))) return 'Aucune commande git ne doit cibler main.';
      if (/^(branch)$/.test(sub) && rest.some((x) => /^-[dDmM]$|--delete|--move/.test(x))) return 'Suppression/renommage de branche : réservé à Émilien.';
    } else if (tk[0] === 'gh') {
      const sub = tk[1], sub2 = tk[2];
      if (sub === 'pr') {
        if (['view', 'list', 'diff', 'checks', 'status', 'comment'].includes(sub2)) continue;
        if (sub2 === 'create' && /(--base|-B)[= ]+staging\b/.test(cmd)) continue;
        return 'Demandes de fusion : seulement `gh pr create --base staging`, puis `node scripts/gaspard-garde.js fusionner <n°>` (jamais de gh pr merge).';
      }
      if (sub === 'api') {
        const m = /(?:-X|--method)[= ]*(\w+)/i.exec(cmd); const method = m ? m[1].toUpperCase() : (/\s(-f|-F|--field|--raw-field|--input)\b/.test(cmd) ? 'POST' : 'GET');
        if (method === 'GET') continue;
        if (/\/pulls(\s|$)/.test(cmd) && /base=staging\b/.test(cmd) && method === 'POST') continue;
        if (/\/(issues|pulls)\/\d+\/comments(\s|$)/.test(cmd) && method === 'POST') continue;
        return 'Écriture GitHub refusée : seules sont permises la création d\'une demande vers staging (base=staging) et les commentaires.';
      }
      if ((sub === 'run' && ['list', 'view', 'watch'].includes(sub2)) || (sub === 'issue' && ['list', 'view', 'comment'].includes(sub2)) || sub === 'auth') continue;
      return '`gh ' + (sub || '') + ' ' + (sub2 || '') + '` non autorisé pour cette session.';
    } else if (tk[0] === 'railway') {
      if (!/(--environment|-e)[= ]+staging\b/.test(cmd)) return 'Railway : seulement avec --environment staging.';
    }
  }
  return null;
}
function refuseTool(name, input) {
  const raw = JSON.stringify(input || {});
  if (name === 'Bash') return refuseBash(String((input || {}).command || ''));
  if (/^(Edit|Write|NotebookEdit)$/.test(name)) {
    const p = String((input || {}).file_path || '').replace(/\\/g, '/');
    const hit = LOCKED.find((l) => p.endsWith('/' + l) || p === l || (l.endsWith('/') && p.includes('/' + l)));
    return hit ? 'Fichier verrouillé (' + hit + ') : décision d\'Émilien requise.' : null;
  }
  if (name.startsWith('mcp__TiMeTracker__')) return 'Ce connecteur est celui de la production d\'Émilien : utilisez seulement « TimeTracker - Staging ».';
  if (name.startsWith('mcp__Railway__')) {
    const n = name.slice('mcp__Railway__'.length);
    if (RAILWAY_LECTURE.test(n)) return /production/i.test(raw) && !/^(list-|get-|describe-|search-|fetch-|whoami)/.test(n) ? 'Railway : pas de production.' : null;
    return (/staging/i.test(raw) && !/production/i.test(raw)) ? null : 'Railway : action d\'écriture seulement si elle nomme explicitement l\'environnement staging (et jamais production).';
  }
  if (/github/i.test(name) && name.startsWith('mcp__')) {
    if (/merge|delete|push_files|create_or_update_file|update_pull_request_branch/i.test(name)) return 'Action GitHub interdite : passez par scripts/gaspard-garde.js.';
    if (/"(?:base|branch|ref|head)":"(?:refs\/heads\/)?(?:main|master)"/.test(raw)) return 'Aucune action GitHub ne doit cibler main.';
    if (/create_pull_request/i.test(name) && !/"base":"staging"/.test(raw)) return 'Les demandes de fusion visent staging (base = staging).';
  }
  return null;
}
function hook() {
  if (process.env.TMT_ROLE !== 'gaspard') return 0;
  let data = ''; try { data = fs.readFileSync(0, 'utf8'); } catch (e) { /* stdin vide */ }
  let ev = {}; try { ev = JSON.parse(data || '{}'); } catch (e) { process.stderr.write('Garde de Gaspard : entrée illisible, action refusée par prudence.\n'); return 2; }
  const why = refuseTool(String(ev.tool_name || ''), ev.tool_input);
  if (why) { process.stderr.write('REFUSÉ (garde de Gaspard) : ' + why + '\n'); return 2; }
  return 0;
}

// ---------- CLI ----------
function opts(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') o.dryRun = true;
    else if (a.startsWith('--')) { const k = a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase()); o[k] = argv[++i]; } else o._.push(a);
  }
  return o;
}
function main() {
  const [cmd, ...rest] = process.argv.slice(2); const o = opts(rest);
  if (cmd === 'hook') process.exit(hook());
  try {
    let r;
    if (cmd === 'ouvrir') r = ouvrir(o._[0], o);
    else if (cmd === 'verifier') { const v = verifier(o._[0]); r = { ok: v.ok, code: v.code, msg: v.ok ? 'CONFORME : base ' + v.base.slice(0, 9) + ' = staging actuel, ' + v.fichiers.length + ' fichier(s) : ' + v.fichiers.join(', ') + (v.notes.length ? '\n' + v.notes.join('\n') : '') : v.problemes.join('\n') }; }
    else if (cmd === 'rebaser') r = rebaser(o._[0], o);
    else if (cmd === 'pousser') r = pousser(o._[0], o);
    else if (cmd === 'fusionner') r = fusionner(o._[0]);
    else { console.log('Usage : gaspard-garde.js ouvrir <sujet> --fichiers a,b [--validation "..."] | verifier <sujet> | rebaser <sujet> [--confirme "..."] | pousser <sujet> [--dry-run] | fusionner <n°> | hook'); process.exit(1); }
    console.log(r.msg); process.exit(r.ok ? 0 : (r.code || 1));
  } catch (e) { console.error('ERREUR : ' + e.message); process.exit(1); }
}
if (require.main === module) main();
module.exports = { refuseTool, refuseBash, parseQueue, touches };
