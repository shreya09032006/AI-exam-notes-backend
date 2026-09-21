const mongoose = require('mongoose');
 
const topicFrequencySchema = new mongoose.Schema(
  {
    topic: { type: String, required: true },
    count: { type: Number, required: true }, // how many papers mentioned it
    percentage: { type: Number, required: true }, // % of analyzed papers
  },
  { _id: false }
);
 
const predictedQuestionSchema = new mongoose.Schema(
  {
    question: { type: String, required: true },
    likelihood: { type: String, enum: ['High', 'Medium', 'Low'], required: true },
    marks: { type: Number, default: null }, // e.g. 2, 4, 10 - null if the papers had no clear mark structure
    section: { type: String, default: '' }, // e.g. "Section A" - empty if not detected
    basedOnTopics: [{ type: String }],
  },
  { _id: false }
);
 
const markStructureSchema = new mongoose.Schema(
  {
    section: { type: String, required: true }, // e.g. "Section A"
    marksPerQuestion: { type: Number, required: true },
    questionCount: { type: Number, required: true },
  },
  { _id: false }
);
 
const pastPaperAnalysisSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subject: { type: String, required: true },
    papersAnalyzed: { type: Number, required: true },
    topicFrequency: [topicFrequencySchema],
    highYieldTopics: [{ type: String }],
    markStructure: [markStructureSchema],
    predictedQuestions: [predictedQuestionSchema],
    insights: { type: String, default: '' }, // short plain-language summary
  },
  { timestamps: true }
);
 
pastPaperAnalysisSchema.methods.toClientJSON = function () {
  return {
    id: this._id,
    subject: this.subject,
    papersAnalyzed: this.papersAnalyzed,
    topicFrequency: this.topicFrequency,
    highYieldTopics: this.highYieldTopics,
    markStructure: this.markStructure,
    predictedQuestions: this.predictedQuestions,
    insights: this.insights,
    createdAt: this.createdAt.toISOString().split('T')[0],
  };
};
 
module.exports = mongoose.model('PastPaperAnalysis', pastPaperAnalysisSchema);
 