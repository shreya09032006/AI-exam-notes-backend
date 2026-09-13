const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { generateFlashcards, updateCardStatus, listDecks, getDeck } = require('../controllers/flashcardController');

router.post('/generate', protect, generateFlashcards);
router.patch('/:deckId/cards/:cardId', protect, updateCardStatus);
router.get('/', protect, listDecks);
router.get('/:id', protect, getDeck);

module.exports = router;
