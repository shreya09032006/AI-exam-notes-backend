const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { generateQuiz, submitQuiz, listQuizzes, getQuiz } = require('../controllers/quizController');

router.post('/generate', protect, generateQuiz);
router.post('/:id/submit', protect, submitQuiz);
router.get('/', protect, listQuizzes);
router.get('/:id', protect, getQuiz);

module.exports = router;
