// Wraps a Gemini model so any API failure (quota, outage, 5xx) falls back to Groq.
const { groqEnabled, groqGenerate, groqChat } = require('./groqService');

const brief = (err) => String((err && err.message) || err).slice(0, 120);
const asResult = (text) => ({ response: { text: () => text } });

function createResilientModel(geminiModel) {
  return {
    async generateContent(prompt) {
      try {
        return await geminiModel.generateContent(prompt);
      } catch (err) {
        if (!groqEnabled()) throw err;
        console.warn(`Gemini failed (${brief(err)}). Falling back to Groq...`);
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
