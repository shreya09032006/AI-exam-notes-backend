const mongoose = require('mongoose');

const sectionSchema = new mongoose.Schema(
  {
    heading: { type: String, required: true },
    points: [{ type: String }],
  },
  { _id: false }
);

const questionAnswerSchema = new mongoose.Schema(
  {
    question: { type: String, required: true },
    answer: { type: String, required: true },
  },
  { _id: false }
);
const chartSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['bar', 'line', 'pie'], required: true },
    title: { type: String, required: true },
    data: [{ type: mongoose.Schema.Types.Mixed }], // array of { label/name: string, value: number, ... }
  },
  { _id: false }
);

const diagramSchema = new mongoose.Schema(
  {
    type: { type: String, default: 'flowchart' },
    title: { type: String, required: true },
    syntax: { type: String, required: true }, // validated Mermaid syntax
  },
  { _id: false }
);

const noteSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subject: { type: String, required: true },
    topic: { type: String, required: true },
    class: { type: String, required: true },
    mode: { type: String, enum: ['Detailed', 'Revision'], default: 'Detailed' },
    difficulty: { type: String, default: 'Standard' },
    sections: [sectionSchema],
    importantQuestions: [questionAnswerSchema],
    charts: [chartSchema],
    diagrams: [diagramSchema],
    revisionSummary: [{ type: String }],
    source: { type: String, enum: ['manual', 'classroom'], default: 'manual', index: true },
  },
  { timestamps: true }
);

noteSchema.methods.toClientJSON = function () {
  return {
    id: this._id,
    subject: this.subject,
    topic: this.topic,
    class: this.class,
    mode: this.mode,
    difficulty: this.difficulty,
    createdAt: this.createdAt.toISOString().split('T')[0],
    sections: this.sections,
    importantQuestions: this.importantQuestions,
    charts: this.charts,
    diagrams: this.diagrams,
    revisionSummary: this.revisionSummary,
    source: this.source || 'manual',
  };
};

module.exports = mongoose.model('Note', noteSchema);
