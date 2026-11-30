const { groqEnabled, groqVision } = require('./groqService');

const MAX_BYTES = 10 * 1024 * 1024;
const GROQ_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const PROMPT = 'Transcribe all readable text from this file exactly as written, in reading order. ' +
  'Include questions, numbers, formulas, table contents and headings. ' +
  'If there are diagrams, pictures or charts, add a short description of what they show, including any labels. ' +
  'Do not summarise and do not add anything that is not in the file. If there is nothing readable, reply only: NO_TEXT';

const readable = (t) => Boolean(t) && t.trim().length >= 30 && !/^NO_TEXT\b/i.test(t.trim());
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), ms))]);
const brief = (e) => String((e && e.message) || e).slice(0, 160);

async function viaGemini(buf, mimeType) {
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set');
  const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
    .getGenerativeModel({ model: process.env.GEMINI_MODEL || 'gemini-2.5-flash' });
  const r = await withTimeout(model.generateContent([PROMPT, { inlineData: { mimeType, data: buf.toString('base64') } }]), 90000);
  return r.response.text();
}

async function visionText(buf, mimeType) {
  if (buf.length > MAX_BYTES) throw new Error('file is larger than 10 MB, too big to read with AI');

  let gemErr = null;
  try {
    const out = await viaGemini(buf, mimeType);
    if (readable(out)) return out.trim();
  } catch (e) {
    gemErr = e;
    console.warn('Gemini could not read the file: ' + brief(e));
  }
  if (!gemErr) throw new Error('no readable text found, even when read by AI');

  if (!GROQ_TYPES.has(mimeType)) throw new Error('Gemini could not read this file right now, and the Groq backup cannot read PDFs - try again in a minute');
  if (!groqEnabled()) throw new Error('Gemini could not read this image right now and the Groq backup is not set up');
  try {
    const out = await groqVision(PROMPT, mimeType, buf.toString('base64'));
    if (readable(out)) return out.trim();
  } catch (e) {
    console.warn('Groq vision backup failed: ' + brief(e));
    throw new Error('neither Gemini nor the Groq backup could read this image right now');
  }
  throw new Error('no readable text found, even when read by AI');
}

module.exports = { visionText };
