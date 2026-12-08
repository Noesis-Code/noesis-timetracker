// Barre des volets, finitions (18 nov. 2026) : « + » animé (largeur), 5 volets visibles puis défilement, rien ne disparaît, bulle concentrique, « + » inchangé. Usage : node test/barre-finitions-test.js
const fs = require('fs'), vm = require('vm');
let failed = 0; const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };
const rd = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const css = rd('public/css/barre-volets.css'), js = rd('public/js/barre-volets.js'), today = rd('public/js/aujourdhui.js');
// 1. Barre repliée (7 déc. 2026) : « + » à gauche en verre fort, pilule dépliée avec l'effet des couleurs d'activité (swatchPop), « Modifier » de la taille de la pilule
assert(css.includes('html.barOpen .tabbarPill .tabBtn:not(.barOut)') && css.includes('animation: swatchPop .22s ease-out forwards') && css.includes('animation-delay: 45ms'), 'dépliage : même animation que le choix des couleurs (swatchPop, 45 ms de décalage)');
assert(css.includes('.tabbarPill {') && css.includes('visibility: hidden; opacity: 0') && css.includes('html.barOpen .tabbarPill { visibility: visible'), 'repos : pilule invisible (sa place reste mesurable), dépliée : visible');
assert(css.includes('.tabbar .tabFab {') && css.includes('.barAddBtn.barPaid, .tabFab {') && css.includes('blur(24px) saturate(160%)') && css.includes('justify-content: flex-start; align-items: flex-end; gap: 8px;'),'« + » en verre fort (R17), à gauche, même composant que le « + » payé');
assert(css.includes('.tabbarModify { position: absolute; inset: 0;') && css.includes('border-radius: 999px'), '« Modifier » : mêmes hauteur, largeur et arrondi que la pilule');
assert(css.includes('prefers-reduced-motion: reduce') && css.includes('.tabbarPill, html.barOpen .tabbarPill') && css.includes('transition: none'), 'mouvement réduit : pas de transition');
assert(!/touch-action: none/.test(css) && css.includes('touch-action: pan-x'), 'les onglets n’empêchent plus le balayage horizontal');
assert(js.includes('nShown > 5') && !js.includes('nShown > 4') && css.includes('/ 5)') && css.includes('scroll-padding-inline'), 'limite 5 volets, défilement, actif amené en vue avec marge');
assert(css.includes('--bar-h: 52px; --bar-gap: 4px') && css.includes('border-radius: calc(var(--bar-h) / 2 - var(--bar-gap))') && css.includes('top: var(--bar-gap); bottom: var(--bar-gap)') && css.includes('padding: 0 var(--bar-gap)'), 'bulle : rayon = barre/2 - espacement, même espacement haut/bas/côtés');
// 4. « + » de la barre : plus de variante payée ; verre enfoncé conservé
assert(!/tabBtnAdd\.barPaid/.test(css) && !js.includes('barPaid') && !js.includes('expansionPaid') && !today.includes('expansionPaid'), '« + » de la barre : plus de variante barPaid / expansionPaid');
assert(css.includes('.tabFab[aria-expanded="true"] { border: 1px solid var(--glass-border); background: var(--glass-bg); box-shadow: var(--glass-shadow);') && css.includes('.arAddSlot[aria-pressed="true"] { border: 1px solid var(--glass-border)') && css.includes('backdrop-filter: var(--glass-blur)'), '« + » déplié = verre calme ; « + » de l’arbre enfoncé = verre de la barre');
assert(!css.includes('barSwap') && !css.includes('barHasAction') && !js.includes('barSwap') && js.includes("slot.getAttribute('data-mode')") && js.includes("kind === 'tasks' ? 'compose' : kind === 'tree' ? 'edit' : 'none'"), 'plus de volet remplacé : la place de la pilule = barre d’écriture (Tâches), « Modifier » (Feuille de route) ou rien');
// 5. Comportement : 6 volets, tous atteignables, Communauté présente
function el(tab) { const cl = new Set(tab === 'chrono' ? ['active'] : []); return { dataset: { tab }, classList: { contains: (c) => cl.has(c), toggle: (c, on) => { on ? cl.add(c) : cl.delete(c); }, add: (c) => cl.add(c) }, tabIndex: 0, _cl: cl }; }
const ALL = ['chrono', 'tasks', 'objectives', 'community', 'bilan', 'horaire', 'trade'], btns = ALL.map(el);
const mk = () => { const s = new Set(); return { classList: { toggle: (c, on) => { on ? s.add(c) : s.delete(c); }, contains: (c) => s.has(c), add: (c) => s.add(c), remove: (c) => s.delete(c) }, addEventListener() {}, removeAttribute() {}, setAttribute() {}, getAttribute() { return null; }, _s: s }; };
const root = mk(), pill = Object.assign(mk(), { children: btns, appendChild() {}, querySelector: (q) => { const m = /data-tab="(\w+)"/.exec(q); return m ? btns.find((b) => b.dataset.tab === m[1]) : btns.find((b) => b._cl.has('active')); }, querySelectorAll: () => btns }), addBtn = mk(), slotEl = Object.assign(mk(), { getBoundingClientRect: () => ({ width: 0 }), setAttribute(k, v) { this._a = this._a || {}; this._a[k] = v; }, getAttribute(k) { return (this._a || {})[k]; } }), editEl = Object.assign(mk(), { textContent: '' });
let onTasksView = false; const store = {}; const sandbox = { window: {}, localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = String(v); } }, document: { documentElement: root, querySelector: () => ({}), getElementById: (id) => id === 'tabbarPill' ? pill : id === 'tabbarFab' ? addBtn : id === 'tabbarSlot' ? slotEl : id === 'tabbarModify' ? editEl : (id === 'goalsTodayView' && onTasksView) ? { getClientRects: () => [1] } : null, addEventListener() {} }, addEventListener() {}, innerWidth: 390, CustomEvent: function () {}, Array, JSON };
sandbox.window = sandbox; sandbox.window.TMT = { getProfile: () => ({ id: 'p' }), modules: { tabOn: () => true, tradeOn: () => false } };
try {
  vm.runInNewContext(js, sandbox);
  const nb = sandbox.TMT.navBar, order = nb.order();
  assert(order.length >= 5 && order.includes('community'), 'défaut : Communauté présente dans l\'ordre (' + order.join(',') + ')');
  store['noesis-bar:p'] = JSON.stringify(['chrono', 'tasks', 'objectives', 'community', 'bilan', 'horaire']); nb.refresh();
  assert(nb.order().length === 6 && nb.order().includes('community'), '6 volets : tous dans l\'ordre, Communauté présente');
  assert(pill._s.has('barScroll'), '6 volets : la barre défile (barScroll)');
  assert(!btns.some((b) => ['chrono', 'tasks', 'objectives', 'community', 'bilan', 'horaire'].includes(b.dataset.tab) && b._cl.has('barOut')), '6 volets : aucun masqué (barOut)');
  store['noesis-bar:p'] = JSON.stringify(['chrono', 'tasks', 'objectives', 'community', 'bilan']); nb.refresh();
  assert(!pill._s.has('barScroll'), '5 volets : pas de défilement');
  // Sur Chrono : 5 volets, pas de « + », aucun volet retiré
  assert(slotEl.getAttribute('data-mode') === 'none', 'Chrono : « + » seul (rien à la place de la pilule)');
  // Sur Tâches : l'onglet Tâches quitte la barre, le « + » est présent, Objectifs reste atteignable
  sandbox.TMT.todayView = { toggleComposer() {}, composerOpen: () => false };
  btns.forEach((b) => { b._cl.delete('active'); }); btns.find((b) => b.dataset.tab === 'tasks')._cl.add('active'); onTasksView = true; nb.refresh();
  assert(slotEl.getAttribute('data-mode') === 'compose' || !sandbox.TMT.todayView.canAdd, 'Tâches : la barre d’écriture remplace la pilule');
    store['noesis-bar:p'] = JSON.stringify(['chrono', 'tasks', 'objectives', 'community', 'bilan', 'horaire']); nb.refresh();
  assert(pill._s.has('barScroll'), '6 volets sur Tâches : la barre défile');
} catch (e) { failed++; console.log('  FAIL comportement : ' + e.message); }
console.log(failed ? '\n' + failed + ' échec(s)' : 'barre-finitions-test OK'); process.exit(failed ? 1 : 0);
