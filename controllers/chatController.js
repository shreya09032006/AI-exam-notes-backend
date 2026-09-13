const Note = require('../models/Note');
const { generateChatReply } = require('../services/geminiService');
const { asyncHandler } = require('../middleware/errorHandler');

// POST /api/chat/message
// Free feature - no credit deduction, since it's a lightweight engagement
// feature rather than a full content-generation call.
const sendMessage = asyncHandler(async (req, res) => {
  const { message, noteId = null, history = [] } = req.body;

  if (!message || !message.trim()) {
    return res.status(400).json({ success: false, message: 'message is required' });
  }
  if (history.length > 20) {
    return res.status(400).json({ success: false, message: 'Conversation too long - please start a new chat.' });
  }

  let noteContext = null;
  if (noteId) {
    const note = await Note.findOne({ _id: noteId, userId: req.user._id });
    if (note) {
      const questionsText = note.importantQuestions.map((q) => `Q: ${q.question}\nA: ${q.answer}`).join('\n');
      noteContext = `Subject: ${note.subject}\nTopic: ${note.topic}\n\n${note.sections
        .map((s) => `${s.heading}:\n${s.points.join('\n')}`)
        .join('\n\n')}\n\n${questionsText}`;
    }
  }

  let reply;
  try {
    reply = await generateChatReply({ noteContext, history, message });
  } catch (err) {
    console.error('Chat generation failed:', err.message);
    return res.status(502).json({ success: false, message: 'AI chat failed. Please try again.' });
  }

  res.json({ success: true, reply });
});

module.exports = { sendMessage };