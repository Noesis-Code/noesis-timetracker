// Arrivée inachevée (12 déc. 2026) : tant que la personne n'a pas créé sa première activité, rien n'est gardé : le même courriel repart d'un compte neuf. Une arrivée terminée n'est JAMAIS effacée. Usage : node test/reprise-compte-inacheve-test.js
process.env.NOESIS_DATA_DIR = require('./lib/tmpdir').mkTmp('tmt-reprise-');
process.env.NODE_ENV = 'test';
process.env.NOESIS_MAIL_DIR = require('./lib/tmpdir').mkTmp('tmt-reprise-mail-');
const fs = require('fs'), path = require('path');
const express = require('express');
const db = require('../server/db');
const { verifyPinRecord } = require('../server/lib/auth');
let failed = 0;
function assert(c, l) { if (c) console.log('  ok  ' + l); else { failed += 1; console.log('  FAIL ' + l); } }
const app = express(); app.set('trust proxy', 1); let ipN = 0; app.use(express.json());
app.use(require('../server/lib/session').middleware);
app.use('/api', require('../server/routes/session'));
app.use('/api', require('../server/routes/profile'));
const OLD = 'Zq7-vitrail-lumen-83', NEW = 'Xk9-fenetre-clair-42';
(async () => {
  const srv = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port + '/api';
  const call = async (method, p, body, cookie) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.7.' + Math.floor(++ipN / 200) + '.' + (ipN % 200), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, json: await r.json().catch(() => ({})), cookie: set };
  };
  const lastCode = (to) => { const f = fs.readdirSync(process.env.NOESIS_MAIL_DIR).sort().map((n) => JSON.parse(fs.readFileSync(path.join(process.env.NOESIS_MAIL_DIR, n), 'utf8'))).filter((m) => m.to === to); return f.length ? (f[f.length - 1].text.match(/\b(\d{6})\b/) || [])[1] : null; };
  const emailProof = async (email) => { await call('POST', '/email-code', { email }); return call('POST', '/email-verify', { email, code: lastCode(email), lang: 'fr', v: 2 }); };
  const email = 'inacheve@exemple.com';
  const users = () => db.prepare('SELECT COUNT(*) n FROM users').get().n;
  let r = await emailProof(email);
  const id = r.json.id;
  r = await call('POST', '/profile/' + id + '/set-pin', { pin: OLD, termsAccepted: true, proof: r.json.proof });
  const oldCookie = r.cookie;
  assert(r.status === 200 && r.json.onboardingStep === 'profil', 'départ : compte à l\'étape profil');
  db.prepare("UPDATE users SET onboardingStep = 'details', phone = '+15145550101', phoneVerifiedAt = ? WHERE id = ?").run(new Date().toISOString(), id); // même numéro vérifié : l'arrivée n'est pas finie
  const n0 = users();
  const p1 = await emailProof(email);
  assert(p1.status === 201 && p1.json.isNew === true && p1.json.state === 'create' && p1.json.onboardingStep === 'profil' && p1.json.termsExplicit === false && !p1.cookie, 'arrivée jamais terminée : même courriel + code = compte neuf (Créez), consentement à refaire, aucune session');
  assert(p1.json.id !== id && users() === n0, 'ancien compte effacé, un seul compte pour ce courriel');
  assert(!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id), 'rien de l\'ancienne arrivée n\'est gardé');
  assert((await call('GET', '/profile/' + id, null, oldCookie)).status !== 200 || (await call('GET', '/profile/' + id, null, oldCookie)).json.hasPassword === undefined, 'ancienne session sans effet');
  r = await call('POST', '/profile/' + p1.json.id + '/set-pin', { pin: NEW, termsAccepted: true, proof: p1.json.proof });
  assert(r.status === 200 && !!r.cookie && r.json.onboardingStep === 'profil', 'nouveau mot de passe choisi, session posée');
  const lp = await emailProof(email);
  assert(lp.status === 201 && lp.json.isNew === true, 'toujours inachevée : on repart encore à neuf');

  // Arrivée terminée (une activité) : jamais effacée.
  for (const step of [null, 'activites']) {
    const mail = 'termine' + (step || 'fini') + '@exemple.com';
    let v = await emailProof(mail);
    const tid = v.json.id;
    await call('POST', '/profile/' + tid + '/set-pin', { pin: OLD, termsAccepted: true, proof: v.json.proof });
    db.prepare("INSERT INTO activities (name, ownerId) VALUES ('Mon activité', ?)").run(tid);
    db.prepare('UPDATE users SET onboardingStep = ? WHERE id = ?').run(step, tid);
    v = await emailProof(mail);
    assert(v.status === 200 && v.json.state === 'login' && v.json.id === tid && !v.cookie, 'arrivée terminée (' + (step || 'fini') + ') : état login, jamais écrasée');
  }
  // Compte ancien, étape vide, sans activité : jamais effacé non plus.
  let v = await emailProof('ancien-vide@exemple.com');
  await call('POST', '/profile/' + v.json.id + '/set-pin', { pin: OLD, termsAccepted: true, proof: v.json.proof });
  db.prepare('UPDATE users SET onboardingStep = NULL WHERE id = ?').run(v.json.id);
  const oid = v.json.id;
  v = await emailProof('ancien-vide@exemple.com');
  assert(v.json.state === 'login' && v.json.id === oid, 'compte ancien (étape vide) : protégé');

  srv.close();
  console.log(failed ? '\n' + failed + ' échec(s)' : '\nTout passe.');
  process.exit(failed ? 1 : 0);
})();
