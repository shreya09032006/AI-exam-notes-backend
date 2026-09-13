# AI Exam Notes Generator — Backend

Node.js + Express + MongoDB + Gemini backend.

## Setup
1. `npm install`
2. Fill in `.env` (`MONGO_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash` or newer if that's deprecated by the time you read this)
3. `npm run dev`
4. Check `http://localhost:5000/health`

## Endpoints

**Auth**
- `POST /api/auth/signup` — { name, email, password }
- `POST /api/auth/login` — { email, password }
- `GET /api/auth/me`

**Notes** (all require `Authorization: Bearer <token>`)
- `POST /api/notes/generate` — { subject, topic, courseClass, mode, difficulty }
- `GET /api/notes` — list all
- `GET /api/notes/:id`
- `DELETE /api/notes/:id`

**Quiz**
- `POST /api/quiz/generate` — { topic, difficulty, numQuestions, noteId? } — noteId optional, grounds questions in an existing note's content
- `POST /api/quiz/:id/submit` — { answers: [0,2,1,3,...] } — array of selected option indices, scores it and saves
- `GET /api/quiz` — list all
- `GET /api/quiz/:id`

**Flashcards**
- `POST /api/flashcards/generate` — { topic, numCards, noteId? }
- `PATCH /api/flashcards/:deckId/cards/:cardId` — { status: "learning" | "mastered" }
- `GET /api/flashcards` — list all
- `GET /api/flashcards/:id`

## Test quiz generation
```
curl -X POST http://localhost:5000/api/quiz/generate \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"topic":"Newton'"'"'s Laws of Motion","difficulty":"Medium","numQuestions":5}'
```

## Test flashcard generation
```
curl -X POST http://localhost:5000/api/flashcards/generate \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"topic":"Newton'"'"'s Laws of Motion","numCards":6}'
```

## Status
Phase 1 (auth) ✅
Phase 2 (notes + diagram validation) ✅
Phase 3 (quiz + flashcard generation) ✅ — this step
Phase 4 (credits/Stripe polish, frontend integration, deployment) — next
