const mongoose = require('mongoose');

const cardSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    question: { type: String, required: true },
    answer: { type: String, required: true },
    status: { type: String, enum: ['learning', 'mastered'], default: 'learning' },
  },
  { _id: false }
);

const flashcardDeckSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    noteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Note', default: null },
    topic: { type: String, required: true },
    cards: [cardSchema],
  },
  { timestamps: true }
);

flashcardDeckSchema.methods.toClientJSON = function () {
  return {
    id: this._id,
    topic: this.topic,
    cards: this.cards,
    createdAt: this.createdAt.toISOString().split('T')[0],
  };
};

module.exports = mongoose.model('FlashcardDeck', flashcardDeckSchema);
