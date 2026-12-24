// Génère les captures de la maquette « Connexions » (390 et 360 px) à partir de la VRAIE app : ouvre Réglages, y insère les lignes et les
// pop-ups avec les composants réels (settingsSectionHeader, communityMembersModal, toggleSwitch, cmpBtn, TMT.ui.confirm). Aucun code de l'app n'est modifié.
// Usage : node docs/produit/connexions-visuels/generer.js   (Playwright et les dépendances du dépôt requis)
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.NOESIS_DATA_DIR = require(path.join(ROOT, 'test/lib/tmpdir')).mkTmp('tmt-maq-');
const MAIL = require(path.join(ROOT, 'test/lib/tmpdir')).mkTmp('tmt-maq-mail-');
process.env.NOESIS_MAIL_DIR = MAIL;
const { chromium } = require('playwright');
const { startServer } = require(path.join(ROOT, 'test/fonctionnel-lib'));
const OUT = __dirname;

const ROW = (t, v) => `<button type="button" class="settingsSectionHeader"><span class="sectionTitle">${t}</span><span class="settingsRowValue">${v}</span><span class="cmpChev" aria-hidden="true"></span></button>`;
const HINT = '<p class="hint" style="margin:16px 4px 0">Lecture seule. Vos mots de passe ne passent jamais par Noèsis. Retirez une connexion quand vous voulez.</p>';
const LIST = (a, b, c) => `<div class="cmpList">${ROW('Compte bancaire', a)}${ROW('Questrade', b)}${ROW('Meta Business', c)}</div>${HINT}`;
const KV = (k, v) => `<div class="notifRow"><span class="notifRowLabel">${k}</span><span class="settingsRowValue">${v}</span></div>`;
const SWITCH = (label, on) => `<div class="notifRow"><span class="notifRowLabel">${label}</span><label class="toggleSwitch"><input type="checkbox" role="switch" ${on ? 'checked' : ''} aria-label="${label}"><span class="toggleSwitchTrack"></span></label></div>`;
const CONSENT = (nom) => `<div class="activitiesList" style="padding:0 4px">
  <p class="hint" style="margin:0 0 12px">Noèsis lira vos comptes, vos positions et vos achats. Aucun ordre ne sera jamais passé.</p>
  <p class="hint" style="margin:0 0 12px">Vous vous connectez chez ${nom} : Noèsis ne voit jamais votre mot de passe.</p>
  <p class="hint" style="margin:0 0 16px">Vous pouvez retirer la connexion à tout moment : les données importées sont alors supprimées.</p>
  ${SWITCH('J’autorise cette lecture', true)}
  <button type="button" class="cmpBtn" style="margin-top:16px">Continuer vers ${nom}</button></div>`;
const DETAIL = (rows, texte, bouton) => `<div class="activitiesList" style="padding:0 4px">${texte ? `<p class="hint" style="margin:0 0 16px">${texte}</p>` : ''}
  <div class="cmpList">${rows}</div>
  <button type="button" class="cmpBtn" style="margin-top:24px">${bouton}</button>
  <button type="button" class="settingsDeleteBtn" style="margin-top:24px">Retirer la connexion</button></div>`;

async function ouvrir(width) {
  const s = await startServer();
  const b = await chromium.launch();
  const c = await b.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, baseURL: s.base });
  await c.addInitScript("Object.defineProperty(navigator,'standalone',{get:()=>true});");
  const email = 'maquette@exemple.test';
  await c.request.post('/api/email-code', { data: { email } });
  const mails = fs.readdirSync(MAIL).sort().map((n) => JSON.parse(fs.readFileSync(path.join(MAIL, n), 'utf8'))).filter((m) => m.to === email);
  const code = (mails[mails.length - 1].text.match(/[0-9]{6}/) || [])[0];
  const r = await c.request.post('/api/profile', { data: { name: 'Camille', lastName: 'Démo', phone: '5145550100', email, pin: 'Xk9#Longue-2026!', termsAccepted: true, emailCode: code } });
  const pg = await c.newPage();
  await pg.goto('/');
  await pg.evaluate(([k, v]) => localStorage.setItem(k, v), ['noesis_profile', JSON.stringify(await r.json())]);
  await pg.reload(); await pg.waitForTimeout(7000);
  await pg.fill('#bsLockUser', email); await pg.fill('#bsLockPwd', 'Xk9#Longue-2026!');
  await pg.keyboard.press('Enter'); await pg.waitForTimeout(5000);
  return { s, b, pg };
}

async function capturer(width) {
  const { s, b, pg } = await ouvrir(width);
  const shot = async (nom) => { await pg.waitForTimeout(500); await pg.screenshot({ path: path.join(OUT, nom + '-' + width + '.png') }); };
  const reglages = async () => { await pg.evaluate(() => document.querySelector('#profileSettingsBtn').click()); await pg.waitForTimeout(1500); };
  // 1. Réglages avec la nouvelle ligne « Connexions » (après « Mes données »)
  await reglages();
  await pg.evaluate((row) => {
    const g = [...document.querySelectorAll('.settingsGroup')].find((x) => /Mes données/.test(x.querySelector('.sectionTitle').textContent));
    const n = document.createElement('div'); n.className = 'settingsGroup'; n.innerHTML = row; g.after(n);
  }, ROW('Connexions', 'Banque, courtier, Meta'));
  await shot('01-reglages');
  // 2. Sous-écran « Connexions » : on ouvre le vrai sous-écran « Mes données », puis on remplace son titre et son contenu.
  await pg.evaluate(() => [...document.querySelectorAll('.settingsSectionHeader')].find((h) => /Mes données/.test(h.textContent)).click());
  await pg.waitForTimeout(1000);
  const sous = async (html) => pg.evaluate((h) => { document.querySelector('#settingsSubTitle').textContent = 'Connexions'; const body = document.querySelector('.settingsGroupBody:not(.hidden)'); body.innerHTML = h; }, html);
  await sous(LIST('Non connecté', 'Non connecté', 'Non connecté'));
  await shot('02-liste-vide');
  // 3. Pop-up de consentement (Questrade)
  const popup = (titre, html) => pg.evaluate(([t, h]) => { const m = document.querySelector('#communityMembersModal'); document.querySelector('#communityMembersModalTitle').textContent = t; const l = document.querySelector('#communityMembersModalList'); l.innerHTML = h; l.style.minHeight = '0'; l.style.flex = 'none'; l.style.height = 'auto'; const a = document.querySelector('#activityMembersActions'); if (a) a.classList.add('hidden'); m.classList.remove('hidden'); }, [titre, html]);
  const fermer = () => pg.evaluate(() => document.querySelector('#communityMembersModal').classList.add('hidden'));
  await popup('Connecter Questrade', CONSENT('Questrade'));
  await shot('03-consentement');
  await fermer();
  // 4. Connecté
  await sous(LIST('Non connecté', 'Connecté · il y a 2 h', 'Non connecté'));
  await shot('04-connecte');
  // 5. Détail d'une connexion
  await popup('Questrade', DETAIL(KV('Compte', 'Compte principal') + KV('Accès', 'Lecture seule') + KV('Autorisé le', '24 déc. 2026') + KV('Dernière mise à jour', 'il y a 2 h'), '', 'Actualiser'));
  await shot('05-detail');
  // 6. À reconnecter
  await fermer();
  await sous(LIST('Non connecté', 'À reconnecter', 'Non connecté'));
  await popup('Questrade', DETAIL(KV('Compte', 'Compte principal') + KV('Dernière mise à jour', 'il y a 3 jours'), 'Questrade a refusé l’accès. Reconnectez-vous pour reprendre la mise à jour.', 'Reconnecter'));
  await shot('06-reconnecter');
  // 7. Confirmation du retrait (fenêtre réelle TMT.ui.confirm : rouge seulement pour retirer)
  await fermer();
  await pg.evaluate(() => { TMT.ui.confirm('Retirer Questrade ?\nLa connexion et les données importées de Questrade seront supprimées.', { ok: 'Retirer', danger: true }); });
  await shot('07-retrait');
  await b.close(); s.stop();
}
(async () => { for (const w of [390, 360]) await capturer(w); console.log('Captures écrites dans', OUT); process.exit(0); })().catch((e) => { console.error(e); process.exit(1); });
