const Quiz = require('../models/Quiz');
const Note = require('../models/Note');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const { generateQuizContent } = require('../services/geminiService');
const { asyncHandler } = require('../middleware/errorHandler');

const GENERATE_COST = 1;

// POST /api/quiz/generate
const generateQuiz = asyncHandler(async (req, res) => {
  const { topic, difficulty = 'Medium', numQuestions = 5, noteId = null } = req.body;

  if (!topic) {
    return res.status(400).json({ success: false, message: 'topic is required' });
  }
  if (numQuestions < 1 || numQuestions > 15) {
    return res.status(400).json({ success: false, message: 'numQuestions must be between 1 and 15' });
  }

  const freshUser = await User.findById(req.user._id);
  if (freshUser.credits < GENERATE_COST) {
    return res.status(402).json({ success: false, message: 'Not enough credits. Please top up to continue.' });
  }

  // If generating from an existing note, use its content as grounding context
  let sourceContent = null;
  if (noteId) {
    const note = await Note.findOne({ _id: noteId, userId: req.user._id });
    if (note) {
      sourceContent = note.sections.map((s) => `${s.heading}: ${s.points.join(' ')}`).join('\n');
    }
  }

  let questions;
  try {
    questions = await generateQuizContent({ topic, difficulty, numQuestions, sourceContent });
  } catch (err) {
    console.error('Quiz generation failed:', err.message);
    return res.status(502).json({ success: false, message: 'AI quiz generation failed. Please try again.' });
  }

  const quiz = new Quiz({
    userId: req.user._id,
    noteId,
    topic,
    difficulty,
    questions,
    totalQuestions: questions.length,
    score: null,
  });
  await quiz.save();

  freshUser.credits -= GENERATE_COST;
  await freshUser.save();
  await Transaction.create({ userId: freshUser._id, type: 'deduction', amount: -GENERATE_COST });

  res.status(201).json({ success: true, quiz: quiz.toClientJSON(), creditsRemaining: freshUser.credits });
});

// POST /api/quiz/:id/submit
const submitQuiz = asyncHandler(async (req, res) => {
  const { answers } = req.body; // array of selected option indices, same order as questions

  const quiz = await Quiz.findOne({ _id: req.params.id, userId: req.user._id });
  if (!quiz) return res.status(404).json({ success: false, message: 'Quiz not found' });

  if (!Array.isArray(answers) || answers.length !== quiz.questions.length) {
    return res.status(400).json({ success: false, message: `answers must be an array of length ${quiz.questions.length}` });
  }

  let score = 0;
  quiz.questions.forEach((q, i) => {
    if (answers[i] === q.correctAnswerIndex) score += 1;
  });

  quiz.score = score;
  await quiz.save();

  res.json({ success: true, quiz: quiz.toClientJSON() });
});

// GET /api/quiz
const listQuizzes = asyncHandler(async (req, res) => {
  const quizzes = await Quiz.find({ userId: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, quizzes: quizzes.map((q) => q.toClientJSON()) });
});

// GET /api/quiz/:id
const getQuiz = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findOne({ _id: req.params.id, userId: req.user._id });
  if (!quiz) return res.status(404).json({ success: false, message: 'Quiz not found' });
  res.json({ success: true, quiz: quiz.toClientJSON() });
});

module.exports = { generateQuiz, submitQuiz, listQuizzes, getQuiz };
