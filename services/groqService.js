// Groq (OpenAI-compatible API) - used as a fallback when Gemini fails.
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

const groqEnabled = () =>
  Boolean(process.env.GROQ_API_KEY) && process.env.GROQ_API_KEY !== 'PASTE_KEY_HERE';

async function groqCall(messages, { json = false } = {}) {
  const body = {
    model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    messages,
    temperature: json ? 0.3 : 0.6,
    max_completion_tokens: json ? 6000 : 1024,
  };
  if (json) body.response_format = { type: 'json_object' };

  const res = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const data = await res.json();
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('Groq returned an empty response');
  return text;
}

// One-shot JSON generation (same prompts Gemini gets).
async function groqGenerate(prompt) {
  const messages = [{ role: 'user', content: prompt }];
  try {
    return await groqCall(messages, { json: true });
  } catch (err) {
    if (!err.message.startsWith('Groq 400')) throw err; // JSON mode rejected -> retry without it
    return groqCall(messages);
  }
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
  return groqCall(messages);
}

module.exports = { groqEnabled, groqGenerate, groqChat };
