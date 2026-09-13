const FlashcardDeck = require('../models/FlashcardDeck');
const Note = require('../models/Note');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const { generateFlashcardContent } = require('../services/geminiService');
const { asyncHandler } = require('../middleware/errorHandler');

const GENERATE_COST = 1;

// POST /api/flashcards/generate
const generateFlashcards = asyncHandler(async (req, res) => {
  const { topic, numCards = 8, noteId = null } = req.body;

  if (!topic) {
    return res.status(400).json({ success: false, message: 'topic is required' });
  }
  if (numCards < 1 || numCards > 20) {
    return res.status(400).json({ success: false, message: 'numCards must be between 1 and 20' });
  }

  const freshUser = await User.findById(req.user._id);
  if (freshUser.credits < GENERATE_COST) {
    return res.status(402).json({ success: false, message: 'Not enough credits. Please top up to continue.' });
  }

  let sourceContent = null;
  if (noteId) {
    const note = await Note.findOne({ _id: noteId, userId: req.user._id });
    if (note) {
      sourceContent = note.sections.map((s) => `${s.heading}: ${s.points.join(' ')}`).join('\n');
    }
  }

  let cards;
  try {
    cards = await generateFlashcardContent({ topic, numCards, sourceContent });
  } catch (err) {
    console.error('Flashcard generation failed:', err.message);
    return res.status(502).json({ success: false, message: 'AI flashcard generation failed. Please try again.' });
  }

  const deck = new FlashcardDeck({
    userId: req.user._id,
    noteId,
    topic,
    cards,
  });
  await deck.save();

  freshUser.credits -= GENERATE_COST;
  await freshUser.save();
  await Transaction.create({ userId: freshUser._id, type: 'deduction', amount: -GENERATE_COST });

  res.status(201).json({ success: true, deck: deck.toClientJSON(), creditsRemaining: freshUser.credits });
});

// PATCH /api/flashcards/:deckId/cards/:cardId
const updateCardStatus = asyncHandler(async (req, res) => {
  const { status } = req.body; // 'learning' | 'mastered'

  if (!['learning', 'mastered'].includes(status)) {
    return res.status(400).json({ success: false, message: 'status must be "learning" or "mastered"' });
  }

  const deck = await FlashcardDeck.findOne({ _id: req.params.deckId, userId: req.user._id });
  if (!deck) return res.status(404).json({ success: false, message: 'Deck not found' });

  const card = deck.cards.find((c) => c.id === req.params.cardId);
  if (!card) return res.status(404).json({ success: false, message: 'Card not found' });

  card.status = status;
  await deck.save();

  res.json({ success: true, deck: deck.toClientJSON() });
});

// GET /api/flashcards
const listDecks = asyncHandler(async (req, res) => {
  const decks = await FlashcardDeck.find({ userId: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, decks: decks.map((d) => d.toClientJSON()) });
});

// GET /api/flashcards/:id
const getDeck = asyncHandler(async (req, res) => {
  const deck = await FlashcardDeck.findOne({ _id: req.params.id, userId: req.user._id });
  if (!deck) return res.status(404).json({ success: false, message: 'Deck not found' });
  res.json({ success: true, deck: deck.toClientJSON() });
});

module.exports = { generateFlashcards, updateCardStatus, listDecks, getDeck };
