/* « Connecter mon IA » (section « Mon IA » des Réglages) — accès au serveur MCP, en lecture seule par défaut.
 * Essentiel : état (connectée ou non), UN bouton principal, une phrase d'aide, un bouton pour révoquer.
 * Le reste est replié sous « Détails ». Le jeton n'est montré qu'une fois, à la création. Voir server/routes/mcp.js. */
(function () {
  'use strict';
  var box = document.getElementById('aiConnectBox');
  var head = document.getElementById('aiConnectHeader');
  if (!box || !head) return;
  var tr = function (s) { return typeof window.t === 'function' ? window.t(s) : s; };
  var loaded = false, shown = null, detailsOpen = false, canWrite = false, writeInit = false;
  var WKEY = 'tmt_ai_can_write';
  // Un clic dans la section ne doit jamais atteindre le gestionnaire global « clic hors du panneau » (le bouton cliqué peut être retiré du DOM au repaint).
  box.addEventListener('click', function (e) { e.stopPropagation(); });

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function call(method, url, body) {
    return fetch(url, { method: method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(tr(d.error || 'Erreur.')); return d; }); },
        function (e) { try { e.message = tr('Connexion impossible. Réessayez.'); } catch (e2) {} throw e; }); // coupure réseau : plus de « Load failed » brut
  }
  function fmt(iso) {
    if (!iso) return tr('jamais utilisé');
    try { return tr('dernière utilisation : ') + new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; }
  }
  function copyBtn(value, field) {
    var b = el('button', 'iconBtn', tr('Copier')); b.type = 'button';
    b.addEventListener('click', function () {
      var done = function () { b.textContent = tr('Copié'); setTimeout(function () { b.textContent = tr('Copier'); }, 1500); };
      if (navigator.clipboard) navigator.clipboard.writeText(value).then(done, function () { field.select(); }); else field.select();
    });
    return b;
  }
  function copyLine(value) {
    var line = el('div', 'aiConnectCopyLine');
    var inp = el('input', 'aiConnectField'); inp.type = 'text'; inp.readOnly = true; inp.value = value;
    inp.addEventListener('focus', function () { inp.select(); });
    line.appendChild(inp); line.appendChild(copyBtn(value, inp));
    return line;
  }

  // Crée une adresse : si des accès existent déjà, ils sont d'abord révoqués (une seule adresse active à la fois).
  function create(data, consentement) {
    var old = data.tokens.slice();
    var chain = Promise.resolve();
    old.forEach(function (tk) { chain = chain.then(function () { return call('DELETE', '/api/ai-tokens/' + tk.id); }); });
    return chain.then(function () { return call('POST', '/api/ai-tokens', { label: 'Claude', canWrite: canWrite, consentement: consentement === true ? true : undefined }); })
      .then(function (r) { shown = r; return refresh(); });
  }
  function revokeAll(data) {
    var chain = Promise.resolve();
    data.tokens.forEach(function (tk) { chain = chain.then(function () { return call('DELETE', '/api/ai-tokens/' + tk.id); }); });
    return chain.then(function () { shown = null; return refresh(); });
  }

  // Conditions de la connexion d'une IA (14 déc. 2026, Émilien) : une seule case « J'accepte les conditions de connexion », le détail s'ouvre en lisant le lien. Même texte que la section 4.6 de la politique de confidentialité.
  function conditionsTexte() {
    return [tr("Ce que votre IA peut faire : lire et modifier, avec votre accès, vos tâches, vos objectifs, vos sessions de temps, votre stratégie et votre calendrier. Chaque modification est inscrite au journal et s'annule pendant 30 jours. Elle n'a accès ni à la Communauté, ni aux messages, ni aux autres membres, ni à votre mot de passe ni à la sécurité du compte."),
      tr("Ce que Noèsis lit : ce qui passe par les outils de connexion (la catégorie, l'objectif, la nature, la raison et la confiance choisis par votre IA, et vos corrections). Noèsis ne voit jamais les instructions ni le modèle de votre IA."),
      tr("À quoi cela sert : de façon anonyme et regroupée, à améliorer le classement et le service de Noèsis. Rien n'est revendu."),
      tr("Votre fournisseur d'IA : tout ce que votre IA lit chez Noèsis est traité selon les conditions de ce fournisseur, hors de Noèsis."),
      tr("Vous pouvez révoquer l'accès à tout moment, dans Réglages. L'adresse de connexion contient votre accès : ne la partagez pas.")].join(String.fromCharCode(10,10));
  }
  // Page « Connecter votre IA » du parcours d'arrivée : deux sections ; « Mon IA utilise Noèsis » (une case, un bouton) et « Noèsis utilise mon IA » (avancé, bientôt).
  var accepte = false;
  function paintArrivee(data, msgText, connected) {
    var card = el('div', 'aiArrCard');
    card.appendChild(el('div', 'aiArrTitle', tr('Mon IA utilise Noèsis')));
    if (shown) {
      card.appendChild(copyLine((data.origin || window.TMT_SERVER_ORIGIN || location.origin) + '/mcp/t/' + shown.token));
      // Étapes à suivre (14 déc. 2026, Émilien) : numérotées, bien marquées, sous l'adresse.
      var steps = el('ol', 'aiArrSteps');
      [tr("Copiez l'adresse ci-dessus (elle ne sera plus affichée)."), tr("Ouvrez votre IA (Claude, ChatGPT…) : Paramètres, puis Connecteurs."), tr("Touchez « Ajouter un connecteur personnalisé »."), tr("Collez l'adresse, puis validez."), tr("Revenez ici et touchez « J'ai copié ».")].forEach(function (s) { steps.appendChild(el('li', null, s)); });
      card.appendChild(steps);
      var ok = el('button', 'spO spMain', tr("J'ai copié")); ok.type = 'button';
      ok.addEventListener('click', function () { shown = null; paint(data); });
      card.appendChild(ok);
    } else if (connected) {
      card.appendChild(el('p', 'spHint', tr('Connectée. Vous pouvez la révoquer dans Réglages.')));
    } else {
      var lab = el('label', 'spChk'); var cb = el('input'); cb.type = 'checkbox'; cb.checked = accepte; lab.appendChild(cb);
      var sp = el('span'); sp.appendChild(document.createTextNode(tr("J'accepte les ") + ' '));
      var lk = el('a', null, tr('conditions de connexion')); lk.href = '#'; sp.appendChild(lk); lab.appendChild(sp);
      lk.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (window.TMT && TMT.ui && TMT.ui.confirm) TMT.ui.confirm(conditionsTexte(), { choices: [{ value: true, label: tr('Fermer') }] }); });
      card.appendChild(lab);
      var go = el('button', 'spO spMain', tr('Connecter')); go.type = 'button'; go.disabled = !accepte;
      cb.addEventListener('change', function () { accepte = cb.checked; go.disabled = !accepte; });
      go.addEventListener('click', function () { if (!accepte) return; canWrite = true; go.disabled = true; create(data, true).catch(function (e) { paint(data, e.message); }); });
      card.appendChild(go);
    }
    box.appendChild(card);
    box.appendChild(paintCle());
    box.appendChild(el('p', 'spMsg', msgText || ''));
  }

  // « Noèsis utilise mon IA » (14 déc. 2026) : ligne repliée « Avancé » (chevron à droite, R21) ; dépliée, la clé API de l'utilisateur (chiffrée côté serveur, jamais réaffichée).
  var cleOpen = false, cleAccepte = false, cleInfo = null, cleMsg = '', cleProv = null, cleMenu = false;
  // IA au choix (14 déc. 2026) : on choisit d'abord l'IA, puis ses étapes pour obtenir une clé API, puis la clé (un seul fournisseur actif par compte).
  var CLE_IA = [
    { id: 'anthropic', name: 'Claude', steps: ["Ouvrez console.anthropic.com et connectez-vous.", "Allez dans API Keys, puis touchez Create Key.", "Ajoutez du crédit (facturation) : l'API est facturée à part de votre abonnement Claude.", "Copiez la clé et collez-la ci-dessous."] },
    { id: 'openai', name: 'ChatGPT', steps: ["Ouvrez platform.openai.com et connectez-vous.", "Allez dans API keys, puis touchez Create new secret key.", "Ajoutez du crédit (facturation) : l'API est facturée à part de votre abonnement ChatGPT.", "Copiez la clé et collez-la ci-dessous."] },
    { id: 'google', name: 'Gemini', steps: ["Ouvrez aistudio.google.com et connectez-vous.", "Touchez Get API key, puis Create API key.", "Copiez la clé et collez-la ci-dessous."] }
  ];
  function cleIa(id) { for (var i = 0; i < CLE_IA.length; i++) if (CLE_IA[i].id === id) return CLE_IA[i]; return null; }
  function conditionsCle() {
    return [tr("Noèsis envoie au fournisseur que tu as choisi (Anthropic, OpenAI ou Google), avec ta clé, les données nécessaires pour organiser tes tâches."),
      tr("Les coûts sont à ta charge, chez ton fournisseur."),
      tr("Ta clé est chiffrée, jamais affichée, et tu peux la retirer à tout moment."),
      tr("Noèsis ne voit pas tes autres données chez ce fournisseur.")].join(String.fromCharCode(10, 10));
  }
  function paintCle() {
    var wrap = el('div');
    function render() {
      wrap.innerHTML = '';
      var card = el('div', 'aiArrCard');
      var head = el('button', 'aiArrHead'); head.type = 'button'; head.setAttribute('aria-expanded', cleOpen ? 'true' : 'false');
      head.appendChild(el('span', 'aiArrTitle', cleOpen ? tr('Noèsis utilise mon IA') : tr('Avancé')));
      if (window.TMT && TMT.ui && TMT.ui.chev) head.appendChild(TMT.ui.chev(cleOpen));
      head.addEventListener('click', function () {
        cleOpen = !cleOpen;
        if (cleOpen && !cleInfo) call('GET', '/api/ai-key').then(function (d) { cleInfo = d; render(); }, function () { cleInfo = { configured: false }; render(); });
        render();
      });
      card.appendChild(head);
      wrap.appendChild(card);
      if (!cleOpen || !cleInfo) return;
      if (cleInfo.configured) {
        var row = el('div', 'aiArrKeyRow'); var savedIa = cleIa(cleInfo.provider); row.appendChild(el('span', 'spHint', tr('Clé enregistrée') + ' (' + (savedIa ? savedIa.name + ', ' : '') + tr('se termine par') + ' ' + cleInfo.last4 + ')'));
        var rm = el('button', 'cmpRemove'); rm.type = 'button'; rm.title = tr('Retirer'); rm.setAttribute('aria-label', tr('Retirer'));
        rm.addEventListener('click', function () {
          var run = function () { return call('DELETE', '/api/ai-key').then(function () { cleInfo = { configured: false }; cleAccepte = false; cleMsg = ''; render(); }, function (e) { cleMsg = e.message; render(); }); };
          if (window.TMT && typeof window.TMT.confirmDelete === 'function') window.TMT.confirmDelete({ title: tr('Retirer la clé ?'), text: tr("Noèsis n'utilisera plus ta clé : les fonctions IA reprendront avec le crédit de Noèsis."), onConfirm: run }); else run();
        });
        row.appendChild(rm); card.appendChild(row);
      } else {
        // 1. Choix de l'IA : menu déroulant en verre (.statsPeriodMenu, comme le pays du téléphone).
        var pw = el('div', 'statsPeriodMenuWrap aiArrPickWrap');
        var pb = el('button', 'aiArrPick'); pb.type = 'button'; pb.setAttribute('aria-expanded', cleMenu ? 'true' : 'false');
        pb.appendChild(el('span', null, cleProv ? cleIa(cleProv).name : tr('Choisir mon IA')));
        if (window.TMT && TMT.ui && TMT.ui.chev) pb.appendChild(TMT.ui.chev(cleMenu));
        pb.addEventListener('click', function () { cleMenu = !cleMenu; render(); });
        pw.appendChild(pb);
        if (cleMenu) {
          var pm = el('div', 'statsPeriodMenu aiArrPickMenu');
          CLE_IA.forEach(function (ia) {
            var it = el('button', 'statsPeriodMenuItem' + (ia.id === cleProv ? ' active' : ''), ia.name); it.type = 'button';
            it.addEventListener('click', function () { cleProv = ia.id; cleMenu = false; cleMsg = ''; render(); });
            pm.appendChild(it);
          });
          pw.appendChild(pm);
        }
        card.appendChild(pw);
        if (!cleProv) { if (cleMsg) card.appendChild(el('p', 'spHint', cleMsg)); return; }
        // 2. Étapes propres à cette IA.
        var st = el('ol', 'aiArrSteps');
        cleIa(cleProv).steps.forEach(function (s) { st.appendChild(el('li', null, tr(s))); });
        card.appendChild(st);
        var inp = el('input', 'aiConnectField'); inp.type = 'password'; inp.placeholder = tr('Clé API'); inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('aria-label', tr('Clé API'));
        card.appendChild(inp);
        var lab = el('label', 'spChk'); var cb = el('input'); cb.type = 'checkbox'; cb.checked = cleAccepte; lab.appendChild(cb);
        var sp = el('span'); sp.appendChild(document.createTextNode(tr("J'accepte les") + ' '));
        var lk = el('a', null, tr('conditions de connexion')); lk.href = '#'; sp.appendChild(lk); lab.appendChild(sp);
        lk.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (window.TMT && TMT.ui && TMT.ui.confirm) TMT.ui.confirm(conditionsCle(), { choices: [{ value: true, label: tr('Fermer') }] }); });
        card.appendChild(lab);
        var go = el('button', 'spO spMain', tr('Enregistrer')); go.type = 'button'; go.disabled = true;
        var upd = function () { cleAccepte = cb.checked; go.disabled = !(cleAccepte && inp.value.trim()); };
        cb.addEventListener('change', upd); inp.addEventListener('input', upd);
        go.addEventListener('click', function () {
          if (go.disabled) return; go.disabled = true; cleMsg = '';
          call('PUT', '/api/ai-key', { provider: cleProv, key: inp.value.trim() }).then(function (d) { cleInfo = d; cleMsg = ''; render(); }, function (e) { cleMsg = e.message; render(); });
        });
        card.appendChild(go);
      }
      if (cleMsg) card.appendChild(el('p', 'spHint', cleMsg));
    }
    render();
    return wrap;
  }

  function paint(data, msgText) {
    box.innerHTML = '';
    if (!writeInit) {
      writeInit = true;
      if (data.tokens.length) canWrite = !!data.tokens[0].canWrite;
      else { try { canWrite = localStorage.getItem(WKEY) === '1'; } catch (e) {} }
    }
    var connected = data.tokens.length > 0;
    if (box.closest('#onbAiStep')) return paintArrivee(data, msgText, connected);
    var top = el('div', 'notifRow');
    top.appendChild(el('span', 'notifRowLabel', tr('Connecter mon IA')));
    top.appendChild(el('span', 'hint', connected ? tr('Connectée') : tr('Non connectée')));
    box.appendChild(top);
    box.appendChild(el('p', 'hint', tr("Branchez Noèsis à votre IA (Claude, ChatGPT…) : elle lit vos tâches et vos objectifs ; en écriture (case ci-dessous), elle peut aussi les organiser.")));

    if (shown) {
      var full = (data.origin || window.TMT_SERVER_ORIGIN || location.origin) + '/mcp/t/' + shown.token;
      box.appendChild(el('p', 'aiConnectWarn', tr("Copiez cette adresse maintenant : elle ne sera plus affichée.")));
      box.appendChild(copyLine(full));
      box.appendChild(el('p', 'hint', tr("Collez-la dans claude.ai > Paramètres > Connecteurs > Ajouter un connecteur personnalisé. Elle contient votre accès : ne la partagez pas.")));
      var ok = el('button', 'btn btn-primary btn-small', tr("J'ai copié")); ok.type = 'button';
      ok.addEventListener('click', function () { shown = null; paint(data); });
      box.appendChild(ok);
    } else {
      var main = el('button', 'btn btn-primary btn-small', connected ? tr('Générer une nouvelle adresse') : tr("Créer l'adresse de connexion")); main.type = 'button';
      main.addEventListener('click', function () {
        // Consentement (18 nov. 2026) : une seule fenêtre au moment de connecter, pas redemandée une fois acceptée ; sans accepter, rien ne se connecte.
        var go = function (accepte) { main.disabled = true; create(data, accepte).catch(function (e) { paint(data, e.message); }); };
        if (data.consentement || !(window.TMT && TMT.ui && typeof TMT.ui.confirm === 'function')) return go(data.consentement === true);
        var texte = [tr("Votre IA range vos tâches avec les outils de Noèsis. En la connectant, vous acceptez que Noèsis lise ce qui passe par ces outils : la catégorie et l'objectif choisis, la nature, la raison et la confiance, et vos corrections."),
          tr("Ces données servent, de façon anonyme et regroupée, à améliorer le classement de Noèsis. Noèsis ne voit jamais les instructions ni le modèle de votre IA."), tr("Vous pouvez vous déconnecter à tout moment.")].join('\n');
        TMT.ui.confirm(texte, { choices: [{ value: true, label: tr("J'accepte et je connecte") }, { value: false, label: tr('Annuler'), quiet: true }] })
          .then(function (yes) { if (yes) go(true); });
      });
      var wl = el('label', 'aiConnectWrite');
      var wc = el('input'); wc.type = 'checkbox'; wc.checked = canWrite;
      wc.addEventListener('change', function () { canWrite = wc.checked; try { localStorage.setItem(WKEY, canWrite ? '1' : '0'); } catch (e) {} });
      wl.appendChild(wc);
      wl.appendChild(el('span', null, ' ' + tr("Autoriser l'IA à écrire (créer, modifier, ordonner, planifier, objectifs)")));
      box.appendChild(wl);
      box.appendChild(main);
      if (connected) {
        var rev = el('button', 'iconBtn btnBrique btnDanger', tr("Révoquer l'accès")); rev.type = 'button';
        rev.addEventListener('click', function () {
          var run = function () { return revokeAll(data); };
          if (window.TMT && typeof window.TMT.confirmDelete === 'function') {
            window.TMT.confirmDelete({ title: tr("Révoquer l'accès ?"), text: tr("Votre IA ne pourra plus lire vos tâches ni vos objectifs. Vous pourrez recréer une adresse à tout moment."), onConfirm: run });
          } else { run().catch(function (e) { paint(data, e.message); }); }
        });
        box.appendChild(rev);
      }
    }

    var det = el('button', 'iconBtn', detailsOpen ? tr('Masquer les détails') : tr('Détails')); det.type = 'button';
    det.addEventListener('click', function () { detailsOpen = !detailsOpen; paint(data); });
    box.appendChild(det);
    if (detailsOpen) {
      var d = el('div', 'aiConnectDetails');
      d.appendChild(el('p', 'hint', tr("Vous pouvez révoquer l'accès à tout moment. Une nouvelle adresse remplace l'ancienne.")));
      data.tokens.forEach(function (tk) {
        d.appendChild(el('p', 'hint', fmt(tk.lastUsedAt) + (tk.canWrite ? ' · ' + tr('écriture autorisée') : ' · ' + tr('lecture seule'))));
      });
      d.appendChild(el('p', 'hint', tr("Avec l'écriture, l'IA peut créer, modifier, ordonner et planifier vos tâches, définir vos objectifs et en retirer (de façon réversible). Chaque écriture est au journal et s'annule pendant 30 jours. Une nouvelle adresse applique votre choix.")));
      if (data.url) { d.appendChild(el('p', 'hint', tr('Adresse du serveur'))); d.appendChild(copyLine(data.url)); }
      box.appendChild(d);
    }
    box.appendChild(el('p', 'msg', msgText || ''));
  }

  function refresh() {
    return call('GET', '/api/ai-tokens').then(function (d) { paint(d); loaded = true; }).catch(function (e) { box.textContent = e.message; });
  }
  head.addEventListener('click', function () { if (!shown) refresh(); });
  box.addEventListener('tmt:show', function () { if (!shown) refresh(); }); // affichée dans le parcours d'arrivée (hors Réglages)
})();
