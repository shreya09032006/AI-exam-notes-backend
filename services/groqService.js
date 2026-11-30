// Groq (OpenAI-compatible API) - used as a fallback when Gemini fails.
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_TEXT_MODEL = 'openai/gpt-oss-120b';
const BACKUP_TEXT_MODEL = 'openai/gpt-oss-20b';
const DEFAULT_VISION_MODEL = 'qwen/qwen3.8-27b'; // preview model; override with GROQ_VISION_MODEL if Groq changes it

// Models Groq has shut down. An old GROQ_MODEL / GROQ_VISION_MODEL value pointing at one of these is ignored.
const RETIRED = new Set([
  'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen/qwen3-32b', 'qwen/qwen3.6-27b',
  'meta-llama/llama-4-scout-17b-16e-instruct', 'meta-llama/llama-4-maverick-17b-128e-instruct',
  'moonshotai/kimi-k2-instruct', 'moonshotai/kimi-k2-instruct-0905',
]);

const groqEnabled = () =>
  Boolean(process.env.GROQ_API_KEY) && process.env.GROQ_API_KEY !== 'PASTE_KEY_HERE';

let warned = false;
function pick(envName, fallback) {
  const v = (process.env[envName] || '').trim();
  if (!v) return fallback;
  if (RETIRED.has(v)) {
    if (!warned) { console.warn(`${envName}=${v} was shut down by Groq - using ${fallback} instead. Update it in your .env / Render settings.`); warned = true; }
    return fallback;
  }
  return v;
}
const textModels = () => [...new Set([pick('GROQ_MODEL', DEFAULT_TEXT_MODEL), BACKUP_TEXT_MODEL])];
const visionModel = () => pick('GROQ_VISION_MODEL', DEFAULT_VISION_MODEL);

async function groqCall(model, messages, { json = false, plain = false, maxTokens } = {}) {
  const body = {
    model,
    messages,
    temperature: json ? 0.3 : 0.6,
    max_completion_tokens: maxTokens || (json ? 8000 : 1024),
  };
  if (!plain) {
    if (json) body.response_format = { type: 'json_object' };
    if (model.startsWith('openai/gpt-oss')) { body.reasoning_effort = 'low'; body.include_reasoning = false; }
  }
  const res = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const detail = await res.text();
    const err = new Error(`Groq ${res.status}: ${detail.slice(0, 200)}`);
    err.status = res.status;
    err.body = detail;
    throw err;
  }
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('Groq returned an empty response');
  return text;
}

const modelGone = (e) => e.status === 404 || /model_not_found|decommission|does not exist|no longer supported/i.test(e.body || '');

// Try each model in turn, but only move on when the model itself is unavailable
async function withModels(models, run) {
  let last;
  for (const m of models) {
    try { return await run(m); } catch (e) {
      last = e;
      if (!modelGone(e)) throw e;
      console.warn(`Groq model ${m} is unavailable (${e.status}), trying the next one...`);
    }
  }
  throw last;
}

// One-shot JSON generation (same prompts Gemini gets).
async function groqGenerate(prompt) {
  const messages = [{ role: 'user', content: prompt }];
  return withModels(textModels(), async (m) => {
    try { return await groqCall(m, messages, { json: true }); } catch (e) {
      if (e.status !== 400 || modelGone(e)) throw e;
      return groqCall(m, messages, { plain: true, maxTokens: 8000 }); // JSON mode / reasoning options rejected -> plain call
    }
  });
}

// Chat. History uses Gemini's shape: [{ role: 'user' | 'model', parts: [{ text }] }]
async function groqChat(history, message) {
  const messages = [
    ...history.map((h) => ({
      role: h.role === 'model' ? 'assistant' : 'user',
      content: (h.parts || []).map((p) => p.text).join(''),
    })),
    { role: 'user', content: typeof message === 'string' ? message : JSON.stringify(message) },
  ];
  return withModels(textModels(), (m) => groqCall(m, messages));
}

// Read text out of one image (png / jpeg / webp)
async function groqVision(prompt, mimeType, base64) {
  const messages = [{ role: 'user', content: [
    { type: 'text', text: prompt },
    { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } },
  ] }];
  return withModels([visionModel()], (m) => groqCall(m, messages, { maxTokens: 4000 }));
}

module.exports = { groqEnabled, groqGenerate, groqChat, groqVision };
