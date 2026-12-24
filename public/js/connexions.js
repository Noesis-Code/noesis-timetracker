/* Connexions (24 déc. 2026) : ligne « Connexions » de Réglages > Paramètres, maquette docs/produit/connexions-visuels/ (captures 390 et 360 px).
 *  - Liste des fournisseurs ouverts à ce compte (GET /api/connexions) : « Non connecté », « Connecté · il y a 2 h », « À reconnecter ».
 *  - Fournisseur non connecté : pop-up de consentement (interrupteur d'autorisation, texte provisoire à rédiger par Émilien, Loi 25), puis redirection vers le fournisseur.
 *  - Fournisseur connecté : pop-up de détail (Actualiser ou Reconnecter ; « Retirer la connexion » tout en bas, en rouge, avec confirmation TMT.ui.confirm).
 *  La ligne reste MASQUÉE tant qu'aucun fournisseur n'est ouvert au compte : rien ne change pour les autres comptes.
 * Serveur : server/routes/connexions.js (couche commune, jetons chiffrés, jamais envoyés ici). Composants réels : settingsSectionHeader, communityMembersModal, toggleSwitch, cmpBtn.
 * Loi 25 : aucun jeton, code ni adresse d'autorisation gardés ici ; rien en console. */
(function () {
  'use strict';
  var TMT = window.TMT = window.TMT || {};
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var CONSENT_VERSION = 'provisoire-1'; // version du texte de consentement ; à remplacer par la version rédigée par Émilien
  var S = { providers: [], allowed: false, msg: '', busy: false };
  var group = document.getElementById('connReglGroup'), head = document.getElementById('connReglHead'), body = document.getElementById('connReglBody');
  if (!group || !head || !body) return;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function call(method, url, payload) {
    var o = { method: method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } };
    if (payload !== undefined) o.body = JSON.stringify(payload);
    return fetch(url, o).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || tr('Erreur du serveur.')); return j; }); });
  }
  function ago(iso) {
    var ms = iso ? Date.parse(iso) : NaN; if (isNaN(ms)) return '';
    var m = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (m < 1) return tr('à l’instant');
    if (m < 60) return tr('il y a') + ' ' + m + ' min';
    var h = Math.round(m / 60); if (h < 48) return tr('il y a') + ' ' + h + ' h';
    return tr('il y a') + ' ' + Math.round(h / 24) + ' ' + tr('jours');
  }
  function day(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function statusText(c) {
    if (!c) return tr('Non connecté');
    if (c.status === 'NEEDS_RECONNECT') return tr('À reconnecter');
    if (c.status === 'RATE_LIMITED') return tr('Réessayez plus tard');
    if (c.status === 'PROVIDER_DOWN') return tr('Indisponible');
    var a = ago(c.lastSyncAt || c.createdAt); return a ? tr('Connecté') + ' · ' + a : tr('Connecté');
  }

  // ---------- pop-up (composant existant : communityMembersModal, comme la maquette) ----------
  function popup(title) {
    var veil = el('div', 'communityMembersModal'), card = el('div', 'communityMembersModalCard cmpGlass'), hd = el('div', 'profileSubWindowHeader');
    veil.setAttribute('role', 'dialog'); veil.setAttribute('aria-modal', 'true');
    hd.appendChild(el('p', 'sectionTitle', title));
    var old = document.querySelector('.connVeil'); if (old) old.remove(); // un seul pop-up à la fois
    veil.classList.add('connVeil');
    function close() { veil.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape' && !document.querySelector('.cmpConfirmVeil')) close(); }
    document.addEventListener('keydown', onKey);
    hd.appendChild(TMT.ui.closeBtn(close, tr('Fermer')));
    card.appendChild(hd);
    var b = el('div', 'connPop'); card.appendChild(b); veil.appendChild(card);
    veil.addEventListener('click', function (e) { if (e.target === veil) close(); });
    document.body.appendChild(veil);
    return { body: b, close: close };
  }
  function line(text) { return el('p', 'hint connPopText', text); }
  function kv(k, v) { var r = el('div', 'notifRow'); r.appendChild(el('span', 'notifRowLabel', k)); r.appendChild(el('span', 'settingsRowValue', v)); return r; }
  function button(label, cls) { var b = el('button', cls || 'cmpBtn', label); b.type = 'button'; return b; }

  function startFlow(p, pop, btn) {
    if (S.busy) return; S.busy = true; btn.disabled = true;
    call('POST', '/api/connexions/' + encodeURIComponent(p.id) + '/start', { consent: true, consentVersion: CONSENT_VERSION }).then(function (d) {
      if (!d || typeof d.authorizeUrl !== 'string' || !/^https:\/\//.test(d.authorizeUrl)) throw new Error(tr('Réponse inattendue. Réessayez.'));
      window.location.href = d.authorizeUrl; // retour : /api/connexions/:id/callback puis /?connexion=…&statut=…
    }).catch(function (e) { S.busy = false; btn.disabled = false; msgIn(pop.body, e.message); });
  }
  function msgIn(box, text) { var m = box.querySelector('.connPopMsg'); if (!m) { m = el('p', 'msg connPopMsg'); box.appendChild(m); } m.textContent = text || ''; }

  function openConsent(p) {
    var pop = popup(tr('Connecter') + ' ' + p.label), b = pop.body;
    b.appendChild(line(tr('Noèsis lira') + ' ' + p.reads + '. ' + p.neverDoes));
    b.appendChild(line(tr('Vous vous connectez chez') + ' ' + p.label + ' : ' + tr('Noèsis ne voit jamais votre mot de passe.')));
    b.appendChild(line(tr('Vous pouvez retirer la connexion à tout moment : les données importées sont alors supprimées.')));
    var row = el('label', 'notifRow connPopSpace'), sw = el('span', 'toggleSwitch'), cb = el('input'); cb.type = 'checkbox'; cb.setAttribute('role', 'switch');
    row.appendChild(el('span', 'notifRowLabel', tr('J’autorise cette lecture')));
    sw.appendChild(cb); sw.appendChild(el('span', 'toggleSwitchTrack')); row.appendChild(sw); b.appendChild(row);
    var go = button(tr('Continuer vers') + ' ' + p.label); go.classList.add('connPopSpace'); go.disabled = true; b.appendChild(go);
    cb.addEventListener('change', function () { go.disabled = !cb.checked; });
    go.addEventListener('click', function () { if (cb.checked) startFlow(p, pop, go); });
  }

  function openDetail(p) {
    var c = p.connection, pop = popup(p.label), b = pop.body, bad = c.status === 'NEEDS_RECONNECT';
    if (bad) b.appendChild(line(p.label + ' ' + tr('a refusé l’accès. Reconnectez-vous pour reprendre la mise à jour.')));
    var list = el('div', 'cmpList');
    if (c.accountLabel) list.appendChild(kv(tr('Compte'), c.accountLabel));
    if (!bad) { list.appendChild(kv(tr('Accès'), tr('Lecture seule'))); list.appendChild(kv(tr('Autorisé le'), day(c.consentAt))); }
    list.appendChild(kv(tr('Dernière mise à jour'), c.lastSyncAt ? ago(c.lastSyncAt) : tr('jamais')));
    b.appendChild(list);
    var main = button(bad ? tr('Reconnecter') : tr('Actualiser')); main.classList.add('connPopGap'); b.appendChild(main);
    var del = button(tr('Retirer la connexion'), 'settingsDeleteBtn'); del.classList.add('connPopGap'); b.appendChild(del);
    main.addEventListener('click', function () {
      if (bad) return startFlow(p, pop, main);
      if (S.busy) return; S.busy = true; main.disabled = true; msgIn(b, '');
      call('POST', '/api/connexions/' + encodeURIComponent(p.id) + '/sync').then(function () { S.busy = false; pop.close(); load(); }, function (e) { S.busy = false; main.disabled = false; msgIn(b, e.message); load(); });
    });
    del.addEventListener('click', function () {
      TMT.ui.confirm(tr('Retirer') + ' ' + p.label + ' ?\n' + tr('La connexion et les données importées de') + ' ' + p.label + ' ' + tr('seront supprimées.'), { ok: tr('Retirer'), danger: true }).then(function (ok) {
        if (!ok || S.busy) return; S.busy = true; del.disabled = true;
        call('DELETE', '/api/connexions/' + encodeURIComponent(p.id)).then(function (r) { S.busy = false; pop.close(); S.msg = r && r.revoked === false ? tr('Connexion retirée. Révoquez aussi l’accès dans votre compte chez') + ' ' + p.label + '.' : ''; load(); }, function (e) { S.busy = false; del.disabled = false; msgIn(b, e.message); });
      });
    });
  }

  // ---------- liste ----------
  function paint() {
    body.textContent = '';
    if (S.msg) body.appendChild(el('p', 'msg connMsg', S.msg));
    var list = el('div', 'cmpList');
    S.providers.forEach(function (p) {
      var row = el('button', 'settingsSectionHeader'); row.type = 'button';
      row.appendChild(el('span', 'sectionTitle', p.label)); row.appendChild(el('span', 'settingsRowValue', statusText(p.connection))); row.appendChild(TMT.ui.chev(false));
      row.addEventListener('click', function () { S.msg = ''; if (p.connection) openDetail(p); else openConsent(p); });
      list.appendChild(row);
    });
    body.appendChild(list);
    body.appendChild(el('p', 'hint connHint', tr('Lecture seule. Vos mots de passe ne passent jamais par Noèsis. Retirez une connexion quand vous voulez.')));
  }
  var seq = 0;
  function load() {
    var mine = ++seq; // seule la réponse la plus récente est appliquée
    return call('GET', '/api/connexions').then(function (d) {
      if (mine !== seq) return;
      S.providers = d.providers || []; S.allowed = !!d.allowed;
      var any = S.providers.some(function (p) { return p.connection; });
      group.classList.toggle('hidden', !(S.providers.length && (S.allowed || any)));
      paint();
    }, function () { if (mine === seq) group.classList.add('hidden'); });
  }

  // Retour du fournisseur : /?connexion=<id>&statut=ok|erreur ; on nettoie l'adresse, on affiche un message, on rouvre l'écran.
  (function back() {
    var q; try { q = new URLSearchParams(window.location.search); } catch (e) { return; }
    if (!q.get('connexion')) return;
    S.msg = q.get('statut') === 'ok' ? tr('Connexion établie.') : tr('La connexion a échoué. Réessayez.');
    try { window.history.replaceState(null, '', window.location.pathname + window.location.hash); } catch (e) { /* ignoré */ }
    setTimeout(function () { var b = document.getElementById('profileSettingsBtn'); if (b) b.click(); setTimeout(function () { if (!group.classList.contains('hidden')) head.click(); }, 600); }, 1500);
  })();

  head.addEventListener('click', load);
  document.addEventListener('tmt:modules', function () { load(); }); // profil connu : on sait si la ligne doit apparaître
  load();
  TMT.connexions = { reload: load };
})();
