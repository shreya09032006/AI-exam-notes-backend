const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema(
  {
    question: { type: String, required: true },
    options: [{ type: String, required: true }],
    correctAnswerIndex: { type: Number, required: true },
    explanation: { type: String, default: '' },
  },
  { _id: false }
);

const quizSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    noteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Note', default: null },
    topic: { type: String, required: true },
    difficulty: { type: String, default: 'Medium' },
    questions: [questionSchema],
    score: { type: Number, default: null },
    totalQuestions: { type: Number, required: true },
  },
  { timestamps: true }
);

quizSchema.methods.toClientJSON = function () {
  return {
    id: this._id,
    topic: this.topic,
    difficulty: this.difficulty,
    questions: this.questions,
    score: this.score,
    totalQuestions: this.totalQuestions,
    createdAt: this.createdAt.toISOString().split('T')[0],
  };
};

module.exports = mongoose.model('Quiz', quizSchema);
