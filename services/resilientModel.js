// One Gemini model (GEMINI_MODEL from .env), then Groq straight away if it fails.
const { groqEnabled, groqGenerate, groqChat } = require('./groqService');

const brief = (err) => String((err && err.message) || err).slice(0, 120);
const asResult = (text) => ({ response: { text: () => text } });
const shortName = (m) => String(m.model || '').replace(/^models\//, '');

// Same model settings (JSON mode, system prompt) but with the model name from GEMINI_MODEL
function pickModel(base) {
  const want = (process.env.GEMINI_MODEL || '').trim();
  if (!want || want === shortName(base)) return base;
  try {
    const { GenerativeModel } = require('@google/generative-ai');
    return new GenerativeModel(base.apiKey, {
      model: want,
      generationConfig: base.generationConfig,
      safetySettings: base.safetySettings,
      tools: base.tools,
      toolConfig: base.toolConfig,
      systemInstruction: base.systemInstruction,
    }, base._requestOptions);
  } catch (e) { return base; }
}

function createResilientModel(geminiBase) {
  const geminiModel = pickModel(geminiBase);
  return {
    async generateContent(prompt) {
      try {
        return await geminiModel.generateContent(prompt);
      } catch (err) {
        if (!groqEnabled()) throw err;
        console.warn(`Gemini ${shortName(geminiModel)} failed (${brief(err)}). Falling back to Groq...`);
        try {
          return asResult(await groqGenerate(prompt));
        } catch (groqErr) {
          console.warn(`Groq fallback also failed: ${brief(groqErr)}`);
          throw err;
        }
      }
    },

    startChat(opts = {}) {
      const geminiChat = geminiModel.startChat(opts);
      return {
        async sendMessage(message) {
          try {
            return await geminiChat.sendMessage(message);
          } catch (err) {
            if (!groqEnabled()) throw err;
            console.warn(`Gemini chat failed (${brief(err)}). Falling back to Groq...`);
            try {
              return asResult(await groqChat(opts.history || [], message));
            } catch (groqErr) {
              console.warn(`Groq chat fallback also failed: ${brief(groqErr)}`);
              throw err;
            }
          }
        },
      };
    },
  };
}

module.exports = { createResilientModel };
