const { GoogleGenerativeAI } = require('@google/generative-ai');
const { validateMermaidSyntax } = require('../utils/validateMermaidSyntax');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

function getModel() {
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

const NOTE_GENERATION_PROMPT = ({ subject, topic, courseClass, mode, difficulty }) => `
You are an expert exam-prep content generator. Generate exam-oriented study notes as STRICT JSON ONLY - no markdown, no prose outside the JSON, no code fences.

Input:
- Subject: ${subject}
- Class/Course level: ${courseClass}
- Topic: ${topic}
- Mode: ${mode}
- Difficulty: ${difficulty}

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

async function callGeminiForJSON(prompt, retriesLeft = 2) {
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
      fixed.push(diagram);
      continue;
    }

    console.warn(`Diagram "${diagram.title}" failed validation: ${check.error}. Attempting fix...`);

    try {
      const fixPrompt = DIAGRAM_FIX_PROMPT(diagram.syntax, check.error);
      const corrected = await callGeminiForJSON(fixPrompt);
      const recheck = validateMermaidSyntax(corrected.syntax);

      if (recheck.valid) {
        fixed.push({ type: corrected.type || 'flowchart', title: corrected.title || diagram.title, syntax: corrected.syntax });
      } else {
        console.warn(`Diagram "${diagram.title}" still invalid after fix attempt: ${recheck.error}. Dropping it.`);
      }
    } catch (err) {
      console.warn(`Diagram fix attempt threw an error: ${err.message}. Dropping diagram.`);
    }
  }

  return fixed;
}

async function generateNoteContent({ subject, topic, courseClass, mode, difficulty }) {
  const prompt = NOTE_GENERATION_PROMPT({ subject, topic, courseClass, mode, difficulty });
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

module.exports = { generateNoteContent, generateQuizContent, generateFlashcardContent, generateChatReply, callGeminiForJSON };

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