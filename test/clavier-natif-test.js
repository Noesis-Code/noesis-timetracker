// Clavier natif (Capacitor iOS) : simule window.Capacitor + keyboardWillShow {keyboardHeight: 336} dans un faux DOM (sans navigateur) et vérifie
// que native-shell.js expose la hauteur, que dockKeyboard() pose la barre au-dessus du clavier et qu'un champ/pop-up recouvert est remonté.
// Les rectangles sont calculés par un mini-modèle (pas de vraie mise en page) : la vérification sur appareil reste à faire. Usage : node test/clavier-natif-test.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } };

function makeEnv(platform) {
  const listeners = {}, docListeners = {};
  const classes = new Set(), props = {};
  const win = {
    innerHeight: 800, innerWidth: 390,
    Capacitor: { getPlatform: () => platform, Plugins: { Keyboard: { setAccessoryBarVisible() {} } } },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    dispatchEvent(ev) { (listeners[ev.type] || []).slice().forEach((f) => f(ev)); return true; },
    requestAnimationFrame() { return 1; },
    getComputedStyle: (el) => el._cs || { position: 'static', overflowY: 'visible' },
    fetch() {}, Headers: class { set() {} }, XMLHttpRequest: function () {}, URL, Request: class {},
    setTimeout: (f) => { win._pending.push(f); return win._pending.length; }, clearTimeout() {},
    CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } },
    _pending: [],
  };
  const doc = {
    documentElement: { style: { setProperty: (k, v) => { props[k] = v; } }, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) } },
    body: { tagName: 'BODY' },
    addEventListener(t, f) { (docListeners[t] = docListeners[t] || []).push(f); },
    activeElement: null,
  };
  win.window = win; win.document = doc; win.Navigator = function () {}; win.navigator = {};
  win.getComputedStyle = win.getComputedStyle.bind(win);
  win.fireKb = (type, h) => { const e = { type, keyboardHeight: h }; (listeners[type] || []).slice().forEach((f) => f(e)); };
  win.runPending = () => { const p = win._pending.splice(0); p.forEach((f) => f()); };
  return { win, doc, classes, props, ctx: vm.createContext(Object.assign(win, { globalThis: win, console })) };
}
const load = (env, file) => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8'), env.ctx, { filename: file });

// Élément simulé : rectangle absolu (top, height) ; translate (style.translate) le déplace ; parent pour la remontée.
function box(top, height, parent, cs) {
  const el = { tagName: 'DIV', parentElement: parent || null, style: {}, _cs: cs, scrollHeight: 0, clientHeight: 0, _scrollDy: 0 };
  el.getBoundingClientRect = () => {
    let t = top - el._scrollDy;
    for (let n = el; n && n.style; n = n.parentElement) t += (n.style.translate ? parseFloat(n.style.translate.split(' ')[1]) : 0);
    return { top: t, bottom: t + height, height };
  };
  el.scrollIntoView = () => {};
  return el;
}

// 1. Plateforme iOS : événements -> hauteur, variable, classe, événement tmt-kb.
{
  const env = makeEnv('ios');
  load(env, 'js/native-shell.js');
  let got = null; env.win.addEventListener('tmt-kb', (e) => { got = e.detail && e.detail.height; });
  env.win.fireKb('keyboardWillShow', 336);
  assert(env.win.TMT_KB_NATIVE === 336, 'TMT_KB_NATIVE = 336 après keyboardWillShow');
  assert(env.props['--kb-native'] === '336px', '--kb-native = 336px');
  assert(env.classes.has('kbOpen'), 'classe kbOpen posée');
  assert(got === 336, 'événement tmt-kb émis');

  // 2. dockKeyboard : la barre est au-dessus du clavier (bas de la barre <= innerHeight - 336).
  load(env, 'js/composants.js');
  const dockListeners = {};
  const dock = { style: { setProperty(k, v) { dock.style[k] = v; } }, contains: () => false, addEventListener() {} };
  const field = { addEventListener() {} };
  env.win.TMT.ui.dockKeyboard(dock, field);
  let n = 0; env.win.requestAnimationFrame = (f) => { if (n++ < 2) f(); return 0; };
  env.win.dispatchEvent({ type: 'tmt-kb' });
  const bottom = parseFloat(dock.style.bottom);
  assert(bottom >= 336, 'barre fixe : bottom = ' + dock.style.bottom + ' (>= 336, donc au-dessus du clavier)');
  assert(dock.style['--dock-vh'] === '464px', '--dock-vh = innerHeight - clavier');
  env.win.fireKb('keyboardWillHide'); n = 0;
  env.win.dispatchEvent({ type: 'tmt-kb' });
  assert(env.classes.has('kbOpen') === false && env.win.TMT_KB_NATIVE === 0, 'fermeture : kbOpen retirée, hauteur 0');
  assert(dock.style.bottom === '', 'barre revenue à sa place normale');

  // 3. Pop-up centré (parent fixed) : un champ à y=600..640 est recouvert par un clavier de 336 (limite 800-336-8 = 456) -> la carte remonte.
  env.win.fireKb('keyboardWillShow', 336);
  const overlay = box(0, 800, env.doc.body, { position: 'fixed', overflowY: 'visible' });
  const card = box(300, 380, overlay, { position: 'static', overflowY: 'visible' });
  const input = box(600, 40, card, { position: 'static', overflowY: 'visible' }); input.tagName = 'INPUT'; input.type = 'text';
  env.doc.activeElement = input;
  env.win.runPending();
  assert(input.getBoundingClientRect().bottom <= 800 - 336, 'pop-up centré : champ remonté au-dessus du clavier (bas = ' + input.getBoundingClientRect().bottom + ')');

  // 4. Pop-up qui défile : scrollIntoView appelé sur le champ.
  env.win.fireKb('keyboardWillHide'); env.win.dispatchEvent({ type: 'tmt-kb' });
  env.win.fireKb('keyboardWillShow', 336);
  const ov2 = box(0, 800, env.doc.body, { position: 'fixed', overflowY: 'visible' });
  const sc = box(100, 700, ov2, { position: 'static', overflowY: 'auto' }); sc.scrollHeight = 1200; sc.clientHeight = 700;
  const inp2 = box(650, 40, sc, { position: 'static', overflowY: 'visible' }); inp2.tagName = 'TEXTAREA';
  let scrolled = false; inp2.scrollIntoView = (o) => { scrolled = o && o.block === 'center'; inp2._scrollDy = 250; };
  env.doc.activeElement = inp2;
  env.win.runPending();
  assert(scrolled, 'zone qui défile : scrollIntoView({block:"center"}) sur le champ');
  assert(inp2.getBoundingClientRect().bottom <= 800 - 336, 'zone qui défile : champ au-dessus du clavier');
}

// 4. PWA (pas de coque) : aucun effet, dockKeyboard garde visualViewport.
{
  const env = makeEnv('web');
  load(env, 'js/native-shell.js');
  assert(env.win.TMT_KB_NATIVE === undefined && !env.classes.has('kbOpen'), 'PWA : native-shell n\'installe rien');
}
// 5. Android : native-shell sort tôt, le code clavier reste sur visualViewport.
{
  const env = makeEnv('android');
  load(env, 'js/native-shell.js');
  assert(env.win.TMT_KB_NATIVE === undefined, 'Android : TMT_KB_NATIVE non défini (resize natif, visualViewport conservé)');
}
process.exit(failed ? 1 : 0);
