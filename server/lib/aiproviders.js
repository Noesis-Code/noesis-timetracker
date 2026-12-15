// Fournisseurs d'IA autres qu'Anthropic pour la clé API personnelle (« Noèsis utilise mon IA », 14 déc. 2026).
// Les appelants parlent tous le format Anthropic (/v1/messages) : ici on traduit la requête vers OpenAI (Chat Completions) ou Google (generateContent)
// et on renvoie une Response au FORMAT ANTHROPIC (content[].text, usage, stop_reason). Appelé uniquement par aibudget.fetchAnthropic.
// Pris en charge : texte système, messages texte et images base64, max_tokens. Non pris en charge (levé en erreur, l'appelant retombe sur son repli sans IA) :
// outils (tools/tool_use), blocs « document » (PDF), tout autre type de bloc.
// cache_control, thinking, output_config, temperature : ignorés (propres à Anthropic ; la température est omise car les modèles à raisonnement la refusent).

// SEUL endroit des modèles tiers : « rapide » = petit modèle, « fort » = grand modèle (vérifiés dans la documentation des fournisseurs le 14 déc. 2026).
const MODELS = {
  openai: { fast: 'gpt-6-luna', strong: 'gpt-6.2-sol' },
  google: { fast: 'gemini-3.5-flash-lite', strong: 'gemini-3.8-flash' },
};
const ENDPOINTS = {
  openai: 'https://api.openai.com/v1/chat/completions',
  google: (model) => 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
};
// Validation d'une clé : liste des modèles (aucun nom de modèle impliqué, aucun jeton consommé).
const VALIDATION = {
  openai: { url: 'https://api.openai.com/v1/models', headers: (k) => ({ authorization: 'Bearer ' + k }), invalid: [401, 403] },
  google: { url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', headers: (k) => ({ 'x-goog-api-key': k }), invalid: [400, 401, 403] }, // Google répond 400 « API key not valid »
};
const REASONING_HEADROOM = 2048; // marge de jetons pour la réflexion interne des modèles tiers (sinon elle mange la réponse)

const isExternal = (p) => p === 'openai' || p === 'google';
function unsupported(what) { return Object.assign(new Error('Appel IA non pris en charge avec ce fournisseur : ' + what), { aiUnsupported: true }); }
function tierOf(model) { return /haiku|lite|luna|mini|fast/i.test(String(model || '')) ? 'fast' : 'strong'; }

function systemText(s) {
  if (s == null) return '';
  if (typeof s === 'string') return s;
  if (Array.isArray(s)) return s.map((b) => { if (!b || b.type !== 'text') throw unsupported('bloc système'); return b.text || ''; }).filter(Boolean).join('\n\n');
  throw unsupported('texte système');
}
// Blocs d'un message Anthropic -> liste neutre [{ text } | { image: { mime, data } }].
function parts(content) {
  if (typeof content === 'string') return [{ text: content }];
  if (!Array.isArray(content)) throw unsupported('contenu de message');
  return content.map((b) => {
    if (b && b.type === 'text') return { text: String(b.text || '') };
    if (b && b.type === 'image' && b.source && b.source.type === 'base64' && b.source.data) return { image: { mime: b.source.media_type || 'image/png', data: b.source.data } };
    throw unsupported(b && b.type ? 'bloc « ' + b.type + ' »' : 'bloc');
  });
}
function checkBody(b) {
  if (!b || typeof b !== 'object') throw unsupported('corps illisible');
  if (Array.isArray(b.tools) && b.tools.length) throw unsupported('outils');
  if (!Array.isArray(b.messages) || !b.messages.length) throw unsupported('messages');
}

function toOpenAI(b, model) {
  checkBody(b);
  const msgs = [];
  const sys = systemText(b.system); if (sys) msgs.push({ role: 'system', content: sys });
  b.messages.forEach((m) => {
    const ps = parts(m.content);
    const content = ps.every((p) => p.text !== undefined) ? ps.map((p) => p.text).join('\n')
      : ps.map((p) => (p.text !== undefined ? { type: 'text', text: p.text } : { type: 'image_url', image_url: { url: 'data:' + p.image.mime + ';base64,' + p.image.data } }));
    msgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content });
  });
  return { model, messages: msgs, max_completion_tokens: (Number(b.max_tokens) || 1024) + REASONING_HEADROOM, reasoning_effort: 'low' };
}
function fromOpenAI(j, model) {
  const ch = j && j.choices && j.choices[0];
  const text = ch && ch.message && typeof ch.message.content === 'string' ? ch.message.content : '';
  const u = (j && j.usage) || {};
  return { id: (j && j.id) || 'openai', type: 'message', role: 'assistant', model: (j && j.model) || model, content: [{ type: 'text', text }],
    stop_reason: ch && ch.finish_reason === 'length' ? 'max_tokens' : 'end_turn', usage: { input_tokens: u.prompt_tokens || 0, output_tokens: u.completion_tokens || 0 } };
}

function toGoogle(b) {
  checkBody(b);
  const out = { contents: b.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user',
    parts: parts(m.content).map((p) => (p.text !== undefined ? { text: p.text } : { inline_data: { mime_type: p.image.mime, data: p.image.data } })) })),
  generationConfig: { maxOutputTokens: (Number(b.max_tokens) || 1024) + REASONING_HEADROOM } };
  const sys = systemText(b.system); if (sys) out.system_instruction = { parts: [{ text: sys }] };
  return out;
}
function fromGoogle(j, model) {
  const c = j && j.candidates && j.candidates[0];
  const text = c && c.content && Array.isArray(c.content.parts) ? c.content.parts.filter((p) => p && typeof p.text === 'string' && !p.thought).map((p) => p.text).join('') : '';
  const u = (j && j.usageMetadata) || {};
  return { id: 'google', type: 'message', role: 'assistant', model: (j && j.modelVersion) || model, content: [{ type: 'text', text }],
    stop_reason: c && c.finishReason === 'MAX_TOKENS' ? 'max_tokens' : 'end_turn', usage: { input_tokens: u.promptTokenCount || 0, output_tokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) } };
}

// Appel complet. doFetch(url, init) = le fetch avec reprises d'aibudget (aucune logique dupliquée ici). Renvoie une Response au format Anthropic.
async function call(provider, key, init, doFetch) {
  if (!isExternal(provider)) throw unsupported('fournisseur');
  let b; try { b = JSON.parse(init && init.body); } catch (e) { throw unsupported('corps illisible'); }
  const model = MODELS[provider][tierOf(b.model)];
  let url, headers, payload;
  if (provider === 'openai') { url = ENDPOINTS.openai; headers = { authorization: 'Bearer ' + key, 'content-type': 'application/json' }; payload = toOpenAI(b, model); }
  else { url = ENDPOINTS.google(model); headers = { 'x-goog-api-key': key, 'content-type': 'application/json' }; payload = toGoogle(b); }
  const res = await doFetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal: init && init.signal });
  if (!res.ok) return res; // erreur du fournisseur : statut et corps tels quels (les appelants traitent déjà un statut d'échec)
  let j; try { j = await res.json(); } catch (e) { return new Response('{"error":"réponse illisible"}', { status: 502, headers: { 'content-type': 'application/json' } }); }
  const out = provider === 'openai' ? fromOpenAI(j, model) : fromGoogle(j, model);
  return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
}

// Validation d'une clé : { ok, invalid, status }. Lève si le fournisseur est injoignable.
async function validateKey(provider, key) {
  const v = VALIDATION[provider]; if (!v) throw unsupported('fournisseur');
  const res = await fetch(v.url, { method: 'GET', headers: v.headers(key), signal: AbortSignal.timeout(15000) });
  return { ok: res.ok, invalid: v.invalid.includes(res.status), status: res.status };
}

module.exports = { MODELS, isExternal, call, validateKey, toOpenAI, toGoogle, fromOpenAI, fromGoogle };
