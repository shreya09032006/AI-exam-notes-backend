const Note = require('../models/Note');
const Quiz = require('../models/Quiz');
const FlashcardDeck = require('../models/FlashcardDeck');
const { asyncHandler } = require('../middleware/errorHandler');

// DELETE /api/history/clear-all
// Wipes every note, quiz, and flashcard deck belonging to the logged-in user.
// Credits and account info are untouched - this only clears generated content.
const clearAllHistory = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const [notesResult, quizzesResult, decksResult] = await Promise.all([
    Note.deleteMany({ userId }),
    Quiz.deleteMany({ userId }),
    FlashcardDeck.deleteMany({ userId }),
  ]);

  res.json({
    success: true,
    message: 'All history cleared',
    deleted: {
      notes: notesResult.deletedCount,
      quizzes: quizzesResult.deletedCount,
      flashcardDecks: decksResult.deletedCount,
    },
  });
});

module.exports = { clearAllHistory };