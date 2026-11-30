<div align="center">

# ⚙️ Study Genie API

### The brain behind Study Genie: AI note generation, Google Classroom reading, quizzes, flashcards, past-paper analysis, credits and payments.

![Node.js](https://img.shields.io/badge/Node.js-20+-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?logo=mongodb&logoColor=white)
![Gemini](https://img.shields.io/badge/Google_Gemini-4285F4?logo=googlegemini&logoColor=white)
![Groq](https://img.shields.io/badge/Groq-fallback-F55036)
![Razorpay](https://img.shields.io/badge/Razorpay-0C2451?logo=razorpay&logoColor=white)

**⚙️ This is the backend.** &nbsp;|&nbsp; **🖥️ Frontend repo → [AI-exam-notes-frontend1](https://github.com/shreya09032006/AI-exam-notes-frontend1)**

</div>

<p align="center">🎬 <b>Demo video:</b> <a href="https://lnkd.in/p/dKKamrRB">Watch Study Genie in action</a></p>

---

## ✨ Overview

This is the REST API that powers **Study Genie**, an AI exam-prep platform. It authenticates students, generates structured notes with AI, reads study material out of Google Classroom and Drive (PDFs, scans, slides, documents, images), builds quizzes and flashcards, analyses past question papers, and handles credits and payments.

> 🖥️ **See the app, screenshots and full feature tour in the frontend repo:**
> **[shreya09032006/AI-exam-notes-frontend1](https://github.com/shreya09032006/AI-exam-notes-frontend1)**

---

## 🖼️ In action

The API powers these screens in the [frontend](https://github.com/shreya09032006/AI-exam-notes-frontend1):

| Dashboard & credits | Classroom notes with diagrams |
|---|---|
| ![Dashboard](docs/screenshots/01-dashboard.png) | ![Classroom diagram](docs/screenshots/07-classroom-diagram.png) |

| Exam Cram revision | Past paper analysis |
|---|---|
| ![Exam Cram](docs/screenshots/08-exam-cram.png) | ![Past paper analysis](docs/screenshots/10-past-analysis.png) |

---

## 🚀 What the API does

| Area | Capabilities |
|---|---|
| 🔐 **Auth** | Google Sign-In, JWT-protected routes, per-user data |
| 📝 **Notes** | AI-generated structured notes (sections, key points, exam answers, diagrams, revision summary) with credit deduction |
| 🎓 **Google Classroom** | List classes, posts and attached files; read file contents; search all classes by topic |
| 📄 **File reading** | Google Docs / Slides / Sheets, text PDFs, **scanned PDFs & images via AI vision**, PPTX, DOCX, plain text |
| ❓ **Quizzes** | Generate topic quizzes, store attempts and scores |
| 🗂️ **Flashcards** | Generate decks, track mastered / needs-review |
| 💬 **Note chat** | Questions answered from the note's own content |
| 📊 **Past Paper Analyzer** | Upload previous-year PDFs → ranked, mark-wise list of likely questions |
| 💳 **Payments** | Razorpay orders and verification, credits and subscription plans |
| 🛡️ **AI resilience** | Gemini first; automatic Groq fallback if Gemini errors or is overloaded |

---

## 🏆 USPs

- **Understands real student files.** Text PDFs are parsed locally; scanned pages, photos and screenshots are read by AI vision, with diagrams described and labels captured.
- **Topic-aware reading.** Large files are chunked and ranked, so only the parts relevant to the requested topic go to the AI. That means better notes and lower cost.
- **Two-provider AI with automatic failover.** One configured Gemini model, then Groq straight away, so users don't wait on retries.
- **Clear, honest errors.** When a Drive file can't be read, the API says why (API not enabled, permission missing, file too large) instead of silently using less data.
- **Privacy-minded Classroom access.** Google tokens are short-lived, read-only, passed per request, and never stored.
- **Credit system built in.** Usage is metered per feature, which makes the platform ready for paid plans.

---

## 🧱 Tech stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 20.16+ (22 LTS recommended) |
| Framework | Express |
| Database | MongoDB (Mongoose) |
| AI (primary) | Google Gemini via `@google/generative-ai` |
| AI (fallback) | Groq (OpenAI-compatible API), including a vision model for images |
| Documents | `pdf-parse` (PDF text), `jszip` (PPTX / DOCX) |
| Google | Classroom API + Drive API (REST) |
| Payments | Razorpay |
| Auth | JWT + Google Sign-In |

---

## 🔗 How the two repos fit together

```mermaid
flowchart LR
    F[Frontend<br/>React + Vite] -- REST + JWT --> API[This API<br/>Node + Express]
    API --> DB[(MongoDB)]
    API --> G1[Gemini]
    API -.fallback.-> G2[Groq]
    API -- user's Google token --> GC[(Classroom & Drive)]
    API --> RP[Razorpay]
```

**The frontend lives in a separate repo:** 👉 **[shreya09032006/AI-exam-notes-frontend1](https://github.com/shreya09032006/AI-exam-notes-frontend1)**

---

## 🔌 API at a glance

All routes except sign-in/health require `Authorization: Bearer <token>`.

| Group | Base path | Notes |
|---|---|---|
| Notes | `/api/notes` | e.g. `POST /api/notes/generate` |
| Classroom | `/api/classroom` | `POST /courses`, `/content`, `/extract`, `/gather` (Google token sent in the request body) |
| Other groups | see `routes/` | Auth, quizzes, flashcards, past papers, payments |

Google problems from the Classroom endpoints return **HTTP 400** (not 401), so the frontend doesn't log the user out when only the Google token has expired.

---

## ⚙️ Getting started

### Prerequisites
- **Node.js 20.16+** and **npm**
- A **MongoDB** database ([MongoDB Atlas](https://www.mongodb.com/atlas) free tier works)
- A **Gemini API key** from [Google AI Studio](https://aistudio.google.com/)
- *(Recommended)* a **Groq API key** from [console.groq.com](https://console.groq.com/) for the fallback
- *(For payments)* **Razorpay test keys**
- *(For Classroom)* Google Cloud project with **Classroom API** and **Drive API** enabled (see frontend README)

### 1. Clone and install
```bash
git clone https://github.com/shreya09032006/AI-exam-notes-backend.git
cd AI-exam-notes-backend
npm install
```

### 2. Create your environment file
```bash
cp .env.example .env
```

| Variable | Example | Purpose |
|---|---|---|
| `PORT` | `5000` | Server port |
| `MONGO_URI` | `mongodb+srv://user:pass@cluster.mongodb.net/studygenie` | Database connection |
| `JWT_SECRET` | *long random string* | Signs login tokens |
| `GEMINI_API_KEY` | `AIza...` | Primary AI |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Which Gemini model to use |
| `GROQ_API_KEY` | `gsk_...` | Fallback AI (optional but recommended) |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Groq text model |
| `GROQ_VISION_MODEL` | `qwen/qwen3.8-27b` | Groq image model (optional) |
| `RAZORPAY_KEY_ID` | `rzp_test_...` | Razorpay key |
| `RAZORPAY_KEY_SECRET` | *secret* | Razorpay secret |
| `CLIENT_URL` | `http://localhost:5173` | Frontend origin allowed by CORS |

> ⚠️ Never commit `.env`. It is listed in `.gitignore`. Variable names should match what `process.env.*` reads in your code (`grep -rhoE "process\.env\.[A-Z_]+" --include=*.js . --exclude-dir=node_modules | sort -u`).

### 3. Run
```bash
npm run dev      # development with auto-reload (nodemon)
npm start        # production
```
Open the frontend (`http://localhost:5173`) and sign in.

### 4. Packages
`npm install` installs everything in `package.json`. Key dependencies:

```bash
npm install express mongoose cors dotenv jsonwebtoken
npm install @google/generative-ai
npm install pdf-parse@2.4.5 jszip@3.10.1
npm install razorpay
npm install -D nodemon
```

---

## 🤖 How the AI pipeline works

1. **Gather**: the student's topic plus any chosen Classroom posts and Drive files.
2. **Read**: each file type goes to the right reader; scans and images use AI vision (Gemini first, Groq for images as backup).
3. **Select**: text is chunked and scored against the topic; the best chunks within a size budget are kept.
4. **Generate**: Gemini writes structured JSON notes. On error or overload, **Groq takes over** with the same prompt.
5. **Store**: notes are saved to the user's library, credits deducted, quiz and flashcards can be built on top.

---

## 📁 Project structure

```
├── config/          database and service configuration
├── controllers/     request handlers (notes, classroom, payments, ...)
├── middleware/      auth (protect), error handling
├── models/          Mongoose schemas
├── routes/          Express routers
├── services/        Gemini, Groq, vision, Drive/Classroom readers
├── utils/           helpers
└── server.js        app entry
```

---

## 🧪 Deployment notes
- **Render** (or similar): set the same environment variables in the dashboard and use `npm start`.
- Free tiers sleep when idle, so the first request can be slow.
- MongoDB Atlas free clusters pause after inactivity; resume them if the server can't connect.
- Large PDFs and images use memory; use a plan with at least 1 GB RAM for heavy Classroom use.

---

## 🔒 Security
- Keep every key in `.env` or your host's secret settings, never in code.
- Restrict CORS to your frontend's origin.
- Rotate any key that is ever shown publicly.

---

<div align="center">

**🖥️ See the app and screenshots → [AI-exam-notes-frontend1](https://github.com/shreya09032006/AI-exam-notes-frontend1)**

Made with ☕ by [@shreya09032006](https://github.com/shreya09032006)

</div>
