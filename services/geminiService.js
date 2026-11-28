const { GoogleGenerativeAI } = require('@google/generative-ai');
const { validateMermaidSyntax } = require('../utils/validateMermaidSyntax');
 
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const { createResilientModel } = require('./resilientModel');
const { groqEnabled, groqGenerate } = require('./groqService');

// Gemini first; if it errors (quota/outage) the model wrapper retries the same call on Groq.
function getModel() {
  return createResilientModel(getGeminiModel());
}

// Last resort: if Gemini (including its own JSON retries) still fails, ask Groq once.
async function callGeminiForJSON(prompt, retriesLeft = 2) {
  try {
    return await callGeminiForJSONPrimary(prompt, retriesLeft);
  } catch (err) {
    if (err.groqTried || !groqEnabled()) throw err;
    console.warn('Gemini JSON path failed (' + String(err.message).slice(0, 120) + '). Falling back to Groq...');
    err.groqTried = true;
    try {
      return extractJSON(await groqGenerate(prompt));
    } catch (groqErr) {
      console.warn('Groq JSON fallback also failed: ' + String(groqErr.message).slice(0, 120));
      throw err;
    }
  }
}
 
function getGeminiModel() {
  return genAI.getGenerativeModel({ model: process.env.GEMINI_MODEL || 'gemini-2.5-flash' });
}
 
function extractJSON(rawText) {
  const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1) {
    throw new Error('No JSON object found in Gemini response');
  }
  const jsonSlice = cleaned.slice(firstBrace, lastBrace + 1);
  // Trailing commas before a closing bracket/brace are a common Gemini
  // mistake and invalid JSON - strip them before attempting to parse.
  const sanitized = jsonSlice.replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(sanitized);
}
 
const NOTE_GENERATION_PROMPT = ({ subject, topic, courseClass, mode, difficulty, sourceContent = null }) => `
You are an expert exam-prep content generator. Generate exam-oriented study notes as STRICT JSON ONLY - no markdown, no prose outside the JSON, no code fences.
 
Input:
- Subject: ${subject}
- Class/Course level: ${courseClass}
- Topic: ${topic}
- Mode: ${mode}
- Difficulty: ${difficulty}
${sourceContent ? `- Source material (from the student's Google Classroom). Base the notes ONLY on this material - do not add facts it does not support. If it is thin, keep the notes short instead of padding:\n${sourceContent}` : ''}
 
Return an object with EXACTLY this shape:
{
  "sections": [ { "heading": "string", "points": ["string", "string", "string"] } ],
  "importantQuestions": [ { "question": "string", "answer": "string" } ],
  "charts": [ { "type": "bar" | "line" | "pie", "title": "string", "data": [ { "name": "string", "value": number } ] } ],
  "diagrams": [ { "type": "flowchart", "title": "string", "syntax": "string" } ],
  "revisionSummary": ["string", "string", "string"]
}
 
Rules:
- Include 3-5 sections, each with 3-5 concise exam-focused bullet points.
- Include 4-6 important exam questions, each with a concise 1-3 sentence model answer.
- Include exactly 1 chart if the topic has meaningfully comparable/numeric data, otherwise an empty array.
- Include exactly 1 diagram that visually explains the core process/relationship in this topic.
- revisionSummary should have 3-5 ultra-condensed one-line takeaways.
 
CRITICAL rules for the "syntax" field of each diagram (this is rendered by Mermaid.js and MUST be syntactically valid):
- The syntax string must start with EXACTLY one of: "graph TD", "graph LR", or "sequenceDiagram" (as the first line).
- Use short node labels (3-6 words max). NEVER use colons ":" inside node labels. NEVER use double quotes inside node labels.
- Use simple arrows only: "-->" for graph diagrams, or "->>"/"-->>" for sequenceDiagram.
- Keep it to 5-8 nodes/steps maximum - simple and correct beats detailed and broken.
- Do not use parentheses () inside node bracket labels; if you need parentheses, remove them.
 
COLOR RULES (graph TD / graph LR diagrams only - skip this for sequenceDiagram):
- Right after the declaration line, define exactly these 4 color classes, verbatim:
  classDef start fill:#22c55e,stroke:#15803d,color:#ffffff
  classDef process fill:#3b82f6,stroke:#1d4ed8,color:#ffffff
  classDef decision fill:#f59e0b,stroke:#b45309,color:#ffffff
  classDef finish fill:#ef4444,stroke:#b91c1c,color:#ffffff
- Assign every single node one of these classes using the ":::" shorthand right after its label, based on its role: "start" for the first/entry node, "decision" for any {diamond} branching node, "finish" for terminal/end nodes, and "process" for everything else in between.
- Every node must have exactly one class assigned - do not leave any node uncolored.
 
Example of a CORRECT diagram syntax for a graph:
"graph TD\\n    classDef start fill:#22c55e,stroke:#15803d,color:#ffffff\\n    classDef process fill:#3b82f6,stroke:#1d4ed8,color:#ffffff\\n    classDef decision fill:#f59e0b,stroke:#b45309,color:#ffffff\\n    classDef finish fill:#ef4444,stroke:#b91c1c,color:#ffffff\\n    A[Input Received]:::start --> B[Process Data]:::process\\n    B --> C{Valid?}:::decision\\n    C -->|Yes| D[Save Result]:::finish\\n    C -->|No| E[Return Error]:::finish"
 
Example of a CORRECT diagram syntax for a sequence (no color classes needed here):
"sequenceDiagram\\n    User->>Server: Send Request\\n    Server->>Database: Query Data\\n    Database-->>Server: Return Result\\n    Server-->>User: Send Response"
 
Return ONLY the JSON object, nothing else.
`;
 
const DIAGRAM_FIX_PROMPT = (originalSyntax, error) => `
The following Mermaid diagram syntax is invalid and failed validation with this error: "${error}"
 
Invalid syntax:
${originalSyntax}
 
Fix it and return ONLY a corrected JSON object in this exact shape, nothing else, no markdown fences:
{ "type": "flowchart", "title": "string", "syntax": "corrected mermaid syntax string" }
 
Follow these rules strictly for the corrected syntax:
- Must start with exactly one of: "graph TD", "graph LR", or "sequenceDiagram"
- No colons or double quotes inside node labels
- No parentheses inside node bracket labels
- Simple arrows only: "-->" or "->>"/"-->>"
- Keep it to 5-8 nodes maximum
- If this is a graph TD/LR diagram, keep (or add) these 4 classDef color classes right after the declaration and assign every node one of them with ":::className": classDef start fill:#22c55e,stroke:#15803d,color:#ffffff / classDef process fill:#3b82f6,stroke:#1d4ed8,color:#ffffff / classDef decision fill:#f59e0b,stroke:#b45309,color:#ffffff / classDef finish fill:#ef4444,stroke:#b91c1c,color:#ffffff
`;
 
const QUIZ_GENERATION_PROMPT = ({ topic, difficulty, numQuestions, sourceContent }) => `
You are an expert exam-prep quiz generator. Generate a multiple-choice quiz as STRICT JSON ONLY - no markdown, no prose outside the JSON, no code fences.
 
Input:
- Topic: ${topic}
- Difficulty: ${difficulty}
- Number of questions: ${numQuestions}
${sourceContent ? `- Base the questions on this study material:\n${sourceContent}` : ''}
 
Return an object with EXACTLY this shape:
{
  "questions": [
    {
      "question": "string",
      "options": ["string", "string", "string", "string"],
      "correctAnswerIndex": 0,
      "explanation": "string"
    }
  ]
}
 
Rules:
- Generate exactly ${numQuestions} questions.
- Each question must have exactly 4 options.
- correctAnswerIndex must be an integer 0-3 pointing to the correct option's position in the options array.
- "explanation" should be a 1-2 sentence explanation of why the correct answer is right, shown to the user after they answer.
- Options should be plausible and similar in length - avoid making the correct answer obviously longer or more detailed than distractors.
- Questions should test real understanding of ${topic}, not trivial recall.
- Do not repeat the same question twice.
 
Return ONLY the JSON object, nothing else.
`;
 
async function callGeminiForJSONPrimary(prompt, retriesLeft = 2) {
  const model = getModel();
  const result = await model.generateContent(prompt);
  const rawText = result.response.text();
 
  try {
    return extractJSON(rawText);
  } catch (err) {
    // Gemini occasionally returns text that's almost-but-not-quite valid JSON
    // (e.g. an unescaped apostrophe inside a string breaks the syntax).
    // Retrying with a fresh generation usually produces valid output rather
    // than trying to textually patch broken JSON.
    if (retriesLeft > 0) {
      console.warn(`JSON parse failed (${err.message}). Retrying generation - ${retriesLeft} attempt(s) left...`);
      return callGeminiForJSON(prompt, retriesLeft - 1);
    }
    throw new Error(`Gemini returned invalid JSON after retries: ${err.message}`);
  }
}
 
async function validateAndFixDiagrams(diagrams) {
  const fixed = [];

  for (const diagram of diagrams || []) {
    const check = validateMermaidSyntax(diagram.syntax);

    if (check.valid) {
      fixed.push({
        type: diagram.type || 'flowchart',
        title: diagram.title || 'Concept Diagram',
        syntax: diagram.syntax,
      });
      continue;
    }

    console.warn(`Diagram "${diagram.title}" failed validation: ${check.error}. Attempting fix...`);

    try {
      const fixPrompt = DIAGRAM_FIX_PROMPT(diagram.syntax, check.error);
      const corrected = await callGeminiForJSON(fixPrompt);
      const recheck = validateMermaidSyntax(corrected.syntax);

      if (recheck.valid) {
        fixed.push({
          type: corrected.type || 'flowchart',
          title: corrected.title || diagram.title || 'Concept Diagram',
          syntax: corrected.syntax,
        });
      } else {
        console.warn(`Diagram "${diagram.title}" still invalid after fix attempt: ${recheck.error}. Dropping it.`);
      }
    } catch (err) {
      console.warn(`Diagram fix attempt threw an error: ${err.message}. Dropping diagram.`);
    }
  }

  return fixed;
}
 
async function generateNoteContent({ subject, topic, courseClass, mode, difficulty, sourceContent = null }) {
  const prompt = NOTE_GENERATION_PROMPT({ subject, topic, courseClass, mode, difficulty, sourceContent });
  const parsed = await callGeminiForJSON(prompt);
 
  const validatedDiagrams = await validateAndFixDiagrams(parsed.diagrams);
 
  return {
    sections: parsed.sections || [],
    importantQuestions: parsed.importantQuestions || [],
    charts: parsed.charts || [],
    diagrams: validatedDiagrams,
    revisionSummary: parsed.revisionSummary || [],
  };
}
 
function validateQuizQuestions(questions) {
  if (!Array.isArray(questions)) return [];
 
  return questions
    .filter((q) => {
      if (!q.question || !Array.isArray(q.options) || q.options.length !== 4) return false;
      if (typeof q.correctAnswerIndex !== 'number' || q.correctAnswerIndex < 0 || q.correctAnswerIndex > 3) return false;
      return true;
    })
    .map((q) => ({ ...q, explanation: q.explanation || '' }));
}
 
async function generateQuizContent({ topic, difficulty = 'Medium', numQuestions = 5, sourceContent = null }) {
  const prompt = QUIZ_GENERATION_PROMPT({ topic, difficulty, numQuestions, sourceContent });
  const parsed = await callGeminiForJSON(prompt);
 
  const validQuestions = validateQuizQuestions(parsed.questions);
 
  if (validQuestions.length === 0) {
    throw new Error('Gemini returned no valid quiz questions');
  }
 
  return validQuestions;
}
 
const FLASHCARD_GENERATION_PROMPT = ({ topic, numCards, sourceContent }) => `
You are an expert exam-prep flashcard generator. Generate a flashcard deck as STRICT JSON ONLY - no markdown, no prose outside the JSON, no code fences.
 
Input:
- Topic: ${topic}
- Number of cards: ${numCards}
${sourceContent ? `- Base the cards on this study material:\n${sourceContent}` : ''}
 
Return an object with EXACTLY this shape:
{
  "cards": [
    { "question": "string", "answer": "string" }
  ]
}
 
Rules:
- Generate exactly ${numCards} cards.
- "question" should be a short prompt, term, or question (front of card).
- "answer" should be a concise, exam-ready explanation (back of card) - 1-3 sentences max.
- Cover distinct sub-concepts within ${topic}, do not repeat the same concept twice.
 
Return ONLY the JSON object, nothing else.
`;
 
function validateFlashcards(cards) {
  if (!Array.isArray(cards)) return [];
  return cards.filter((c) => c.question && c.answer);
}
 
async function generateFlashcardContent({ topic, numCards = 8, sourceContent = null }) {
  const prompt = FLASHCARD_GENERATION_PROMPT({ topic, numCards, sourceContent });
  const parsed = await callGeminiForJSON(prompt);
 
  const validCards = validateFlashcards(parsed.cards);
 
  if (validCards.length === 0) {
    throw new Error('Gemini returned no valid flashcards');
  }
 
  // Assign stable ids and default status - matches the frontend's card shape
  return validCards.map((c, i) => ({
    id: `card-${Date.now()}-${i}`,
    question: c.question,
    answer: c.answer,
    status: 'learning',
  }));
}
 
const CHAT_SYSTEM_PROMPT = (noteContext) => `
You are a helpful, encouraging study assistant helping a student understand their exam notes.
${noteContext ? `The student is currently viewing these notes:\n\n${noteContext}\n\nGround your answers in this material when relevant. If they ask something unrelated to it, you can still help, but prefer connecting back to their notes when it makes sense.` : 'The student has not opened a specific note, so answer generally and helpfully.'}
 
Keep answers concise (2-5 sentences unless the question genuinely needs more), clear, and exam-focused. Use plain text only - no markdown formatting, no code fences.
`;
 
// Plain conversational reply (not JSON) - this is a chat feature, not a
// structured-content generator, so we skip the JSON extraction pipeline.
async function generateChatReply({ noteContext, history = [], message }) {
  const model = getModel();
 
  const systemPrompt = CHAT_SYSTEM_PROMPT(noteContext);
 
  // Gemini's chat session expects alternating user/model turns with no
  // leading system role, so we prepend context as the first user turn
  // paired with a model acknowledgment, then replay prior history.
  const chatHistory = [
    { role: 'user', parts: [{ text: systemPrompt }] },
    { role: 'model', parts: [{ text: 'Understood, I\'m ready to help with the student\'s questions.' }] },
    ...history.map((h) => ({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.content }],
    })),
  ];
 
  const chat = model.startChat({ history: chatHistory });
  const result = await chat.sendMessage(message);
  return result.response.text().trim();
}
 
const PASTPAPER_ANALYSIS_PROMPT = ({ subject, combinedPaperText, numPapers }) => `
You are an expert exam-pattern analyst. You are given the extracted text from ${numPapers} previous years' exam papers for the subject "${subject}". Analyze them and return STRICT JSON ONLY - no markdown, no prose outside the JSON, no code fences.
 
Extracted paper text (papers are separated by "---PAPER BREAK---"):
${combinedPaperText}
 
FIRST, detect the paper's section/mark structure - look for section headers and mark indicators (e.g. "Section A (2 marks each)", "Q1-Q5 (4 marks)", "[10]", "(2 Marks)"). Most exam papers are divided into sections by mark value (e.g. short-answer 2-mark questions, medium 4-mark questions, long-answer 10-mark questions).
 
Return an object with EXACTLY this shape:
{
  "topicFrequency": [ { "topic": "string", "count": number, "percentage": number } ],
  "highYieldTopics": ["string", "string", "string"],
  "markStructure": [ { "section": "string", "marksPerQuestion": number, "questionCount": number } ],
  "predictedQuestions": [ { "question": "string", "likelihood": "High" | "Medium" | "Low", "marks": number, "section": "string", "basedOnTopics": ["string"] } ],
  "insights": "string"
}
 
Rules:
- Identify 5-10 distinct recurring topics across the papers. "count" is how many of the ${numPapers} papers touched on that topic (max ${numPapers}). "percentage" is count/${numPapers}*100, rounded. Be precise and honest here - do NOT default every topic to 100%. If a topic only appears in some papers, its percentage must reflect that. Topics genuinely common to all papers can be 100%, but vary the numbers realistically based on what you actually observe.
- "highYieldTopics" should be the 3-5 topics with the highest frequency/importance.
- "markStructure" should list each distinct mark-value section you detected (e.g. 2-mark section, 4-mark section, 10-mark section), with roughly how many questions typically appear in that section. If no clear mark structure is detectable, return an empty array.
- Generate 6-10 "predictedQuestions" total, DISTRIBUTED ACROSS the detected mark values (e.g. if you detected 2, 4, and 10 mark sections, generate roughly 2-3 predicted questions for EACH mark value, not just one flat list). Each predicted question MUST include its "marks" value and "section" name matching one of the entries in markStructure. If no mark structure was detected, set "marks" to null and "section" to "".
- Higher-mark questions should be more comprehensive/detailed in phrasing than lower-mark questions, matching how real exam papers scale question depth with marks.
- Set "likelihood" based on how consistently that pattern appeared across the papers.
- "insights" should be a 2-3 sentence plain-language summary of the overall pattern, mentioning the mark structure if detected (e.g. "This paper has 2, 4, and 10 mark sections. Networking protocols appeared in the 10-mark section in both years...").
- Base everything on what is ACTUALLY present in the provided paper text - do not invent topics or structure that doesn't appear.
 
Return ONLY the JSON object, nothing else.
`;
 
function validatePastPaperAnalysis(parsed, numPapers) {
  const topicFrequency = Array.isArray(parsed.topicFrequency) ? parsed.topicFrequency : [];
  const highYieldTopics = Array.isArray(parsed.highYieldTopics) ? parsed.highYieldTopics : [];
  const predictedQuestions = Array.isArray(parsed.predictedQuestions)
    ? parsed.predictedQuestions
        .filter((q) => q.question && ['High', 'Medium', 'Low'].includes(q.likelihood))
        .map((q) => ({
          ...q,
          marks: typeof q.marks === 'number' ? q.marks : null,
          section: q.section || '',
        }))
    : [];
  const markStructure = Array.isArray(parsed.markStructure)
    ? parsed.markStructure.filter((s) => s.section && typeof s.marksPerQuestion === 'number')
    : [];
 
  if (topicFrequency.length === 0 || predictedQuestions.length === 0) {
    throw new Error('Gemini returned incomplete past paper analysis');
  }
 
  return {
    topicFrequency,
    highYieldTopics,
    markStructure,
    predictedQuestions,
    insights: parsed.insights || '',
  };
}
 
// Gemini's self-reported topic percentages are unreliable in practice (it
// tends to lazily report 100% for every topic it selected, since it already
// filtered for "recurring" topics). This independently recomputes count and
// percentage by checking whether each topic's keywords actually appear in
// each individual paper's raw text - giving genuinely varied, trustworthy numbers.
// Generic words that appear across many unrelated networking topics - matching
// on these alone causes false positives (e.g. "DNS Protocol" would falsely
// match any paper mentioning "DHCP protocol" or "SMTP protocol", since both
// share the word "protocol" despite being completely different topics).
const GENERIC_FILLER_WORDS = new Set([
  'protocol', 'protocols', 'layer', 'layers', 'model', 'models', 'network',
  'networking', 'networks', 'control', 'mechanism', 'mechanisms', 'address',
  'addressing', 'based', 'using', 'working', 'process', 'system', 'systems',
  'management', 'and', 'the', 'for', 'with',
]);
 
function recomputeTopicFrequency(topicFrequency, paperTexts) {
  return topicFrequency.map((t) => {
    const keywords = t.topic
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !GENERIC_FILLER_WORDS.has(w));
 
    // If every word in the topic was generic (rare edge case), fall back to
    // the original unfiltered keywords rather than matching nothing at all.
    const effectiveKeywords = keywords.length > 0
      ? keywords
      : t.topic.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
 
    const count = paperTexts.filter((text) => {
      const lowerText = text.toLowerCase();
      return effectiveKeywords.some((kw) => {
        // Handle simple plural/singular mismatches (e.g. topic keyword
        // "firewalls" should still match paper text containing "firewall").
        const singular = kw.endsWith('s') && kw.length > 4 ? kw.slice(0, -1) : kw;
        return lowerText.includes(kw) || lowerText.includes(singular);
      });
    }).length;
 
    const percentage = paperTexts.length > 0 ? Math.round((count / paperTexts.length) * 100) : 0;
 
    return { topic: t.topic, count, percentage };
  });
}
 
async function generatePastPaperAnalysis({ subject, combinedPaperText, numPapers, paperTexts }) {
  const prompt = PASTPAPER_ANALYSIS_PROMPT({ subject, combinedPaperText, numPapers });
  const parsed = await callGeminiForJSON(prompt);
  const validated = validatePastPaperAnalysis(parsed, numPapers);
 
  const correctedTopicFrequency = recomputeTopicFrequency(validated.topicFrequency, paperTexts);
 
  // Gemini's own "high-yield" picks come from the same call where it guessed
  // (often unreliable) percentages, so they can drift out of sync with our
  // corrected numbers above. Rebuild the high-yield list directly from the
  // corrected data instead - every topic at the highest frequency tier,
  // capped at 6 so the UI doesn't get overcrowded.
  const maxPercentage = Math.max(...correctedTopicFrequency.map((t) => t.percentage), 0);
  const highYieldTopics = correctedTopicFrequency
    .filter((t) => t.percentage === maxPercentage && maxPercentage > 0)
    .map((t) => t.topic)
    .slice(0, 6);
 
  return {
    ...validated,
    topicFrequency: correctedTopicFrequency,
    highYieldTopics: highYieldTopics.length > 0 ? highYieldTopics : validated.highYieldTopics,
  };
}
 
module.exports = {
  generateNoteContent,
  generateQuizContent,
  generateFlashcardContent,
  generateChatReply,
  generatePastPaperAnalysis,
  callGeminiForJSON,
};
 