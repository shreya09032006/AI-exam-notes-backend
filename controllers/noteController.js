const Note = require('../models/Note');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const { generateNoteContent } = require('../services/geminiService');
const { asyncHandler } = require('../middleware/errorHandler');

const GENERATE_COST = 1; // credits per note generation

// POST /api/notes/generate
const generateNote = asyncHandler(async (req, res) => {
  const { subject, topic, courseClass, mode = 'Detailed', difficulty = 'Standard', sourceContent = null } = req.body;

  if (!subject || !topic || !courseClass) {
    return res.status(400).json({ success: false, message: 'subject, topic, and courseClass are required' });
  }

  const freshUser = await User.findById(req.user._id);
  if (freshUser.credits < GENERATE_COST) {
    return res.status(402).json({ success: false, message: 'Not enough credits. Please top up to continue.' });
  }

  // Generate content BEFORE deducting credits - a failed generation shouldn't cost the user
  let content;
  try {
    content = await generateNoteContent({ subject, topic, courseClass, mode, difficulty, sourceContent: typeof sourceContent === 'string' ? sourceContent.slice(0, 20000) : null });
  } catch (err) {
    console.error('Gemini generation failed:', err.message);
    return res.status(502).json({ success: false, message: 'AI generation failed. Please try again.' });
  }

  const note = new Note({
    source: typeof sourceContent === 'string' && sourceContent.trim() ? 'classroom' : 'manual',
    userId: req.user._id,
    subject,
    topic,
    class: courseClass,
    mode,
    difficulty,
    ...content,
  });
  await note.save();

  // Deduct credit only after successful save
  freshUser.credits -= GENERATE_COST;
  await freshUser.save();
  await Transaction.create({ userId: freshUser._id, type: 'deduction', amount: -GENERATE_COST });

  res.status(201).json({
    success: true,
    note: note.toClientJSON(),
    creditsRemaining: freshUser.credits,
  });
});

// GET /api/notes
const listNotes = asyncHandler(async (req, res) => {
  const notes = await Note.find({ userId: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, notes: notes.map((n) => n.toClientJSON()) });
});

// GET /api/notes/:id
const getNote = asyncHandler(async (req, res) => {
  const note = await Note.findOne({ _id: req.params.id, userId: req.user._id });
  if (!note) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true, note: note.toClientJSON() });
});

// DELETE /api/notes/:id
const deleteNote = asyncHandler(async (req, res) => {
  const note = await Note.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!note) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true, message: 'Note deleted' });
});

module.exports = { generateNote, listNotes, getNote, deleteNote };
