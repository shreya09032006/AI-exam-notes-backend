const { PDFParse } = require('pdf-parse');
const PastPaperAnalysis = require('../models/PastPaperAnalysis');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const { generatePastPaperAnalysis } = require('../services/geminiService');
const { asyncHandler } = require('../middleware/errorHandler');
 
const GENERATE_COST = 2; // costs more than a single note since it's a heavier analysis task
const MAX_PAPERS = 3;
 
// POST /api/pastpapers/analyze
// Expects multipart/form-data with up to 3 files under the field name "papers",
// plus a "subject" text field.
const analyzePapers = asyncHandler(async (req, res) => {
  const { subject } = req.body;
  const files = req.files;
 
  if (!subject) {
    return res.status(400).json({ success: false, message: 'subject is required' });
  }
  if (!files || files.length === 0) {
    return res.status(400).json({ success: false, message: 'At least one PDF is required' });
  }
  if (files.length > MAX_PAPERS) {
    return res.status(400).json({ success: false, message: `Please upload at most ${MAX_PAPERS} papers at a time` });
  }
 
  const freshUser = await User.findById(req.user._id);
  if (freshUser.credits < GENERATE_COST) {
    return res.status(402).json({ success: false, message: `Not enough credits. This analysis costs ${GENERATE_COST} credits.` });
  }
 
  // Extract text from every uploaded PDF before calling Gemini - a failed
  // extraction shouldn't cost the user any credits.
  let extractedTexts;
  try {
    extractedTexts = await Promise.all(
      files.map(async (file) => {
        const parser = new PDFParse({ data: file.buffer });
        try {
          const result = await parser.getText();
          return result.text.trim();
        } finally {
          await parser.destroy();
        }
      })
    );
  } catch (err) {
    console.error('PDF extraction failed:', err.message);
    return res.status(400).json({ success: false, message: 'Could not read one of the uploaded PDFs. Please check the files and try again.' });
  }
 
  const usableTexts = extractedTexts.filter((t) => t && t.length > 20);
  if (usableTexts.length === 0) {
    return res.status(400).json({ success: false, message: 'No readable text found in the uploaded PDFs (they may be scanned images).' });
  }
 
  // Cap combined text length to keep the prompt a reasonable size
  const combinedPaperText = usableTexts.map((t) => t.slice(0, 8000)).join('\n---PAPER BREAK---\n');
 
  let analysisResult;
  try {
    analysisResult = await generatePastPaperAnalysis({
      subject,
      combinedPaperText,
      numPapers: usableTexts.length,
      paperTexts: usableTexts,
    });
  } catch (err) {
    console.error('Past paper analysis failed:', err.message);
    return res.status(502).json({ success: false, message: 'AI analysis failed. Please try again.' });
  }
 
  const analysis = new PastPaperAnalysis({
    userId: req.user._id,
    subject,
    papersAnalyzed: usableTexts.length,
    ...analysisResult,
  });
  await analysis.save();
 
  freshUser.credits -= GENERATE_COST;
  await freshUser.save();
  await Transaction.create({ userId: freshUser._id, type: 'deduction', amount: -GENERATE_COST });
 
  res.status(201).json({
    success: true,
    analysis: analysis.toClientJSON(),
    creditsRemaining: freshUser.credits,
  });
});
 
// GET /api/pastpapers
const listAnalyses = asyncHandler(async (req, res) => {
  const analyses = await PastPaperAnalysis.find({ userId: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, analyses: analyses.map((a) => a.toClientJSON()) });
});
 
// GET /api/pastpapers/:id
const getAnalysis = asyncHandler(async (req, res) => {
  const analysis = await PastPaperAnalysis.findOne({ _id: req.params.id, userId: req.user._id });
  if (!analysis) return res.status(404).json({ success: false, message: 'Analysis not found' });
  res.json({ success: true, analysis: analysis.toClientJSON() });
});
 
// DELETE /api/pastpapers/:id
const deleteAnalysis = asyncHandler(async (req, res) => {
  const analysis = await PastPaperAnalysis.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!analysis) return res.status(404).json({ success: false, message: 'Analysis not found' });
  res.json({ success: true, message: 'Analysis deleted' });
});
 
module.exports = { analyzePapers, listAnalyses, getAnalysis, deleteAnalysis };
 