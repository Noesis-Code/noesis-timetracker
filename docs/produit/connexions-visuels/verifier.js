// Vérifie l'écran « Connexions » RÉEL (public/js/connexions.js) dans Chromium, sur un serveur de test avec le fournisseur fictif, puis prend les
// captures « ui-*.png » (390 et 360 px) à comparer à la maquette (R64). Usage : node docs/produit/connexions-visuels/verifier.js
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.NOESIS_DATA_DIR = require(path.join(ROOT, 'test/lib/tmpdir')).mkTmp('tmt-ui-');
const MAIL = require(path.join(ROOT, 'test/lib/tmpdir')).mkTmp('tmt-ui-mail-');
process.env.NOESIS_MAIL_DIR = MAIL;
process.env.CONNEXIONS_SECRET = 'cle-de-test-seulement-0123456789-abcdefghij'; // jamais une vraie clé
process.env.CONNEXIONS_ALLOWED_USER_IDS = '*';
const { chromium } = require('playwright');
const { startServer } = require(path.join(ROOT, 'test/fonctionnel-lib'));
let failed = 0;
const assert = (c, l) => { if (c) console.log('  ok  ' + l); else { failed++; console.log('  FAIL ' + l); } };

async function run(width, serverOpts) {
  console.log('--- ' + width + ' px');
  const s = await startServer(), b = await chromium.launch();
  const c = await b.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, baseURL: s.base });
  await c.addInitScript("Object.defineProperty(navigator,'standalone',{get:()=>true});");
  const email = 'ui@exemple.test';
  await c.request.post('/api/email-code', { data: { email } });
  const mails = fs.readdirSync(MAIL).sort().map((n) => JSON.parse(fs.readFileSync(path.join(MAIL, n), 'utf8'))).filter((m) => m.to === email);
  const code = (mails[mails.length - 1].text.match(/[0-9]{6}/) || [])[0];
  const r = await c.request.post('/api/profile', { data: { name: 'Camille', lastName: 'Démo', phone: '5145550100', email, pin: 'Xk9#Longue-2026!', termsAccepted: true, emailCode: code } });
  const pg = await c.newPage();
  const errors = []; pg.on('pageerror', (e) => errors.push(e.message));
  await pg.goto('/');
  await pg.evaluate(([k, v]) => localStorage.setItem(k, v), ['noesis_profile', JSON.stringify(await r.json())]);
  await pg.reload(); await pg.waitForTimeout(7000);
  await pg.fill('#bsLockUser', email); await pg.fill('#bsLockPwd', 'Xk9#Longue-2026!');
  await pg.keyboard.press('Enter'); await pg.waitForTimeout(5000);
  const shot = async (n) => { await pg.waitForTimeout(600); await pg.screenshot({ path: path.join(__dirname, 'ui-' + n + '-' + width + '.png') }); };
  const click = (sel, text) => pg.evaluate(([q, t]) => { const e = [...document.querySelectorAll(q)].find((x) => !t || x.textContent.indexOf(t) >= 0); if (e) e.click(); return !!e; }, [sel, text || '']);
  const visible = (sel) => pg.evaluate((q) => { const e = document.querySelector(q); return !!e && e.getBoundingClientRect().width > 0 && !e.classList.contains('hidden'); }, sel);

  await click('#profileSettingsBtn'); await pg.waitForTimeout(1500);
  assert(await visible('#connReglGroup'), 'Réglages : la ligne « Connexions » est visible pour un compte autorisé');
  await shot('01-reglages');
  await click('#connReglHead'); await pg.waitForTimeout(1200);
  assert((await pg.evaluate(() => document.querySelector('#settingsSubTitle').textContent)) === 'Connexions', 'sous-écran : titre « Connexions »');
  const rowTxt = await pg.evaluate(() => document.querySelector('#connReglBody').innerText.replace(/\s+/g, ' '));
  assert(/Test fictif\s*Non connecté/.test(rowTxt) && /Lecture seule\. Vos mots de passe ne passent jamais par Noèsis/.test(rowTxt), 'liste : fournisseur « Non connecté » et mention de lecture seule');
  await shot('02-liste-vide');
  await click('#connReglBody .settingsSectionHeader'); await pg.waitForTimeout(800);
  assert(await visible('.communityMembersModal:not(.hidden)'), 'consentement : le pop-up s\'ouvre');
  assert(await pg.evaluate(() => document.querySelector('.communityMembersModal:not(.hidden) .cmpBtn').disabled), 'consentement : bouton inactif tant que l\'interrupteur est éteint');
  await shot('03a-consentement-inactif');
  await click('.communityMembersModal:not(.hidden) .toggleSwitch input'); await pg.evaluate(() => { const i = document.querySelector('.communityMembersModal:not(.hidden) .toggleSwitch input'); if (!i.checked) i.click(); });
  await pg.waitForTimeout(400);
  assert(!(await pg.evaluate(() => document.querySelector('.communityMembersModal:not(.hidden) .cmpBtn').disabled)), 'consentement : bouton actif une fois l\'interrupteur allumé');
  await shot('03-consentement');
  // « Continuer » : navigation vers le fournisseur (interceptée), puis retour simulé par le serveur de test.
  let authUrl = '';
  await pg.route('https://fake.invalid/**', (route) => { authUrl = route.request().url(); route.abort(); });
  await click('.communityMembersModal:not(.hidden) .cmpBtn'); await pg.waitForTimeout(2500);
  assert(/^https:\/\/fake\.invalid\/authorize\?/.test(authUrl) && /code_challenge_method=S256/.test(authUrl), 'redirection vers le fournisseur avec PKCE S256');
  const state = new URL(authUrl).searchParams.get('state');
  await pg.goto('/api/connexions/fake/callback?code=ok-code&state=' + encodeURIComponent(state));
  await pg.waitForTimeout(7000);
  if (await pg.evaluate(() => !!document.querySelector('#bsLockUser'))) { await pg.fill('#bsLockUser', email); await pg.fill('#bsLockPwd', 'Xk9#Longue-2026!'); await pg.keyboard.press('Enter'); }
  await pg.waitForTimeout(6000);
  assert(!/connexion=/.test(pg.url()), 'retour : l\'adresse est nettoyée');
  const afterBack = await pg.evaluate(() => (document.querySelector('#connReglBody') ? document.querySelector('#connReglBody').innerText.replace(/\s+/g, ' ') : ''));
  assert(/Connexion établie\./.test(afterBack) && /Connecté/.test(afterBack), 'retour : message « Connexion établie. » et état « Connecté »');
  await shot('04-connecte');
  await click('#connReglBody .settingsSectionHeader'); await pg.waitForTimeout(800);
  const det = await pg.evaluate(() => document.querySelector('.communityMembersModal:not(.hidden)').innerText.replace(/\s+/g, ' '));
  assert(/Compte fictif/.test(det) && /Lecture seule/.test(det) && /Autorisé le/.test(det) && /Actualiser/.test(det) && /Retirer la connexion/.test(det), 'détail : compte, accès, date, Actualiser, Retirer la connexion');
  await shot('05-detail');
  await click('.communityMembersModal:not(.hidden) .cmpBtn', 'Actualiser'); await pg.waitForTimeout(2000);
  assert(!(await visible('.communityMembersModal:not(.hidden)')), 'Actualiser : synchro faite, pop-up refermé');
  await click('#connReglBody .settingsSectionHeader'); await pg.waitForTimeout(600);
  await click('.communityMembersModal:not(.hidden) .settingsDeleteBtn'); await pg.waitForTimeout(800);
  assert(await visible('.cmpConfirmCard'), 'retrait : confirmation réelle');
  await shot('07-retrait');
  await click('.cmpConfirmCard .cmpBtn', 'Retirer'); await pg.waitForTimeout(2500);
  const fin = await pg.evaluate(() => document.querySelector('#connReglBody').innerText.replace(/\s+/g, ' '));
  assert(/Non connecté/.test(fin) && !/Connecté ·/.test(fin), 'après le retrait : de nouveau « Non connecté »');
  assert(!(await visible('.communityMembersModal:not(.hidden)')), 'après le retrait : pop-up refermé');
  assert(errors.length === 0, 'aucune erreur JavaScript dans la page' + (errors.length ? ' : ' + errors[0] : ''));
  await b.close(); s.stop();
}
(async () => { for (const w of [390, 360]) await run(w); console.log(failed ? '\n' + failed + ' échec(s).' : '\nTout est vert.'); process.exit(failed ? 1 : 0); })().catch((e) => { console.error(e); process.exit(1); });
