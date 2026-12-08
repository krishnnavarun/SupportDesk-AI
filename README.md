# SupportDesk AI

An AI-powered, multi-tenant helpdesk built for colleges using the **MERN stack (JavaScript)**, **MongoDB Atlas Vector Search**, **LangChain.js + Gemini**, and **Redis + BullMQ**. Admins upload college documents, students ask questions and get streamed answers with cited sources, and an AI agent creates and tracks tickets. When the AI can't help or an action is sensitive, human staff approve or take over live.

> **Status:** In development (building step-by-step with learning notes). See the roadmap below.

---

## Problem

Students ask the same questions again and again: fees, exams, hostel, bus timings, certificates. The answers are scattered across PDFs and circulars, and staff answer them manually. SupportDesk AI answers repeated questions automatically from the college's own documents and passes real cases to humans.

---

## Features

### Core
- Multi-tenant workspaces (one per college) with strict `workspace_id` isolation
- Role-based access: `admin`, `agent` (staff), `student`
- JWT authentication with `httpOnly` refresh-token rotation
- PDF/TXT upload and background ingestion via BullMQ (parse, clean, chunk, embed, store)
- Grounded RAG answers with clickable source citations, filtered per workspace
- Server-Sent Events (SSE) token streaming and rolling conversation memory

### AI Agent (LangChain.js + Gemini)
- Tool calling: `kb_search`, `lookup_request`, `create_ticket`, `get_ticket_status`, `request_approval`
- Structured output (category, priority, sentiment) validated with Zod
- Human-in-the-loop approval for sensitive actions (fee refunds, certificates, hostel changes)
- Guardrails: prompt-injection defence, off-topic refusal, and tenant PII protection

### Human Layer & Quality
- Agent inbox with AI-drafted replies
- Real-time handover from AI to human staff (`ws` WebSockets)
- Admin analytics: top questions, AI resolution rate, handover rate, unanswered topics
- Embeddable floating chat widget (`widget.js` + iframe) with origin checks and rate limiting
- 40-question evaluation suite with accuracy and resolution metrics
- Docker Compose, GitHub Actions CI, and deployment guides

---

## How It Works

```text
Student question
      |
      v
Auth (JWT) --> workspace_id + role
      |
      v
Embed question (Gemini) --> Atlas Vector Search (filtered by workspace_id)
      |
      v
LangChain.js + retrieved chunks --> streamed answer with [n] citations (SSE)
      |
      +--> needs an action? --> Agent calls a tool (create_ticket, request_approval...)
      |
      +--> low confidence / human requested? --> Staff inbox via WebSockets
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React (Vite, JavaScript), Tailwind CSS, React Router, TanStack Query, Zustand |
| Backend | Node.js, Express (JavaScript, ES Modules), Zod |
| Database | MongoDB Atlas + Atlas Vector Search (`mongoose` / `mongodb` driver; `mongodb-atlas-local` for offline dev) |
| AI | LangChain.js (`@langchain/google-genai`, `@langchain/core`) + Google Gemini |
| Queue & Cache | Redis + BullMQ (background document ingestion & rate limiting) |
| Real-time | Server-Sent Events (chat streaming) & WebSockets (`ws` for live inbox/handover) |
| Testing & Lint | Vitest, Supertest, ESLint |
| DevOps | Docker, Docker Compose, GitHub Actions CI |

---

## Project Structure

```text
SupportDesk-AI/
├── README.md
├── spec.md
├── docker-compose.yml
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DECISIONS.md
│   └── LEARNING_NOTES.md
├── server/
│   ├── package.json
│   ├── .env.example
│   ├── src/
│   │   ├── app.js              # Express app, middleware, routes, error handler
│   │   ├── server.js           # DB/Redis connection, index setup, HTTP + WS server
│   │   ├── config/             # env.js (Zod), db.js, redis.js, logger.js
│   │   ├── models/             # Mongoose schemas
│   │   ├── middleware/         # auth, RBAC, rateLimit, errorHandler
│   │   ├── routes/             # auth, workspaces, documents, chat, tickets, approvals, analytics, widget
│   │   ├── services/
│   │   │   ├── rag/            # splitter, embeddings, retriever, generator
│   │   │   ├── agent/          # tools, guardrails, agentLoop
│   │   │   └── ...             # auth, workspace, ingestion, handover, analytics
│   │   ├── workers/            # BullMQ document ingestion worker
│   │   └── ws/                 # WebSocket room manager
│   └── tests/
│       ├── unit/
│       ├── integration/
│       ├── security/
│       └── eval/               # 40-question evaluation suite
└── client/                     # React app: chat, inbox, admin, embeddable widget
```

---

## Getting Started

```bash
# 1. Clone
git clone https://github.com/krishnnavarun/supportdesk-ai.git
cd supportdesk-ai

# 2. Backend
cd server
npm install
cp .env.example .env            # add your MongoDB Atlas URI, Redis URL, secrets & GOOGLE_API_KEY
npm run dev

# 3. Frontend (added in Phase 3)
cd ../client
npm install
npm run dev
```

*(Docker setup is saved for Phase 10 at the end of the project.)*

Health check is available at `http://localhost:8000/health` and readiness at `http://localhost:8000/ready`.

---

## Environment Variables

| Variable | Description |
|---|---|
| `PORT` | Backend HTTP port (default `8000`) |
| `MONGO_URI` | MongoDB connection string |
| `REDIS_URL` | Redis connection string |
| `JWT_ACCESS_SECRET` | Secret for short-lived access tokens |
| `JWT_REFRESH_SECRET` | Secret for rotating refresh tokens |
| `GOOGLE_API_KEY` | Gemini API key |
| `CLIENT_URL` | Frontend URL (for CORS) |

See [server/.env.example](file:///c:/Users/krish/Documents/SupportDesk-AI/server/.env.example) for the complete list.

---

## Roadmap

- [x] **Phase 1:** Express foundation, MongoDB Atlas + Redis config, Zod env validation, health checks
- [x] **Phase 2:** Auth, JWT refresh-token rotation, workspaces, and RBAC
- [x] **Phase 3:** React shell (login, register, protected routes, light/dark layout)
- [x] **Phase 4:** PDF/TXT upload and BullMQ background ingestion pipeline
- [x] **Phase 5:** Grounded RAG with Atlas Vector Search (`workspace_id` pre-filter), citations & SSE streaming
- [x] **Phase 6:** LangChain.js agent with tools, Zod structured output, and guardrails
- [x] **Phase 7:** Human approval flow, agent inbox, AI-drafted replies & WebSocket handover
- [x] **Phase 8:** Admin analytics, Redis rate limiting, daily quotas & embeddable chat widget
- [ ] **Phase 9:** Unit, integration, cross-tenant security tests & 40-question RAG evaluation
- [ ] **Phase 10:** Dockerfiles, GitHub Actions CI & deployment guide

---

## Evaluation

Results will be added here once the 40-question evaluation suite is complete (accuracy, refusal correctness, injection resistance, tool-use correctness, and resolution rate).

## What I'm Learning

This is a learning-by-building project. Key topics: multi-tenancy, JWT refresh-token rotation, embeddings and vector search, RAG grounding & citations, LangChain.js tool-calling agents, human-in-the-loop design, and evaluating LLM applications.

## Author

**Krishnavarun K** — BE CSE, Sri Eshwar College of Engineering · GitHub: [@krishnnavarun](https://github.com/krishnnavarun)

## License

To be decided.
