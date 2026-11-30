# SupportDesk AI: Full Project Specification

Build the complete project described below. Treat this document as the single source of truth. Build every feature listed, not an MVP, and keep the code clean, modular and well commented. If something is ambiguous, choose the simplest sensible option, note the decision in `docs/DECISIONS.md`, and continue.

---

## 1. Product overview

**SupportDesk AI** is a multi-tenant helpdesk platform, built for colleges. Each college is a **workspace**. The college admin uploads official documents (fee circulars, exam rules, hostel rules, bus timings, certificate procedures). Students ask questions in a chat widget and get answers generated only from those documents, with source citations. An AI agent can also take actions, such as creating a support ticket or checking the status of a request. Sensitive actions need human approval, and staff can take over any conversation live.

### Problem being solved
Students repeatedly ask the same questions (fees, exams, hostel, bus, certificates). Answers are scattered across PDFs and staff answer manually. The product automates repeated questions from the college's own documents and passes real cases to humans.

### Users and roles
| Role | Can do |
|---|---|
| **Student** | Chat with the assistant, view own tickets and request status, rate answers |
| **Agent (staff)** | See the inbox, take over conversations, reply (with AI-drafted suggestions), approve or reject sensitive actions, update tickets |
| **Admin** | Everything an agent can do, plus upload and delete documents, manage members and roles, view analytics, view workspace settings and the embed code |

### Multi-tenancy rules (critical)
- Every workspace's data is isolated. Every database query on tenant data must filter by `workspace_id`.
- `workspace_id` always comes from the verified JWT, never from the request body or URL.
- Vector search must apply a `workspace_id` pre-filter so one college's question can never retrieve another college's chunks.
- Add automated tests proving cross-tenant access fails for documents, chunks, conversations, tickets and approvals.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| Backend | Node.js 20+ (JavaScript, ES Modules), **Express**, **Zod** |
| Database | **MongoDB Atlas** with **Atlas Vector Search** (`mongoose` + `mongodb` driver). For local dev, use the `mongodb/mongodb-atlas-local` Docker image so vector search works offline |
| AI | **LangChain.js** (`@langchain/google-genai`, `@langchain/core`) with **Gemini** for chat and embeddings. Model names, embedding dimension and temperature must all come from environment variables, with no hard-coded model names |
| Queue / cache | **Redis** with **BullMQ** (async job queue) for document ingestion; Redis also backs rate limiting |
| Real-time | WebSockets (`ws`) attached to the HTTP server (handover, live inbox updates, approval notifications) |
| Streaming | **Server-Sent Events** for streamed chat answers |
| Auth | JWT access tokens (15 min) and refresh tokens (7 days) in an httpOnly cookie with rotation; passwords hashed with `bcryptjs` / `bcrypt` |
| Frontend | **React** (Vite, JavaScript), Tailwind CSS, React Router, TanStack Query, a small state store (Zustand) |
| PDF parsing | `pdf-parse` or `pdfjs-dist`; support `.pdf` and `.txt` |
| Testing | Vitest, Supertest (backend & frontend utilities) |
| DevOps | Docker, docker-compose, GitHub Actions CI, ESLint for linting |
| Deployment | Backend & worker on Render or Railway, frontend on Vercel, MongoDB Atlas, managed Redis |

---

## 3. Repository structure

```
supportdesk-ai/
├── README.md
├── docker-compose.yml
├── .github/workflows/ci.yml
├── docs/
│   ├── ARCHITECTURE.md        # diagram + request flow
│   ├── DECISIONS.md           # design choices and trade-offs
│   └── LEARNING_NOTES.md      # explain each major concept in simple words
├── server/
│   ├── package.json
│   ├── Dockerfile
│   ├── .env.example
│   ├── src/
│   │   ├── app.js             # Express app, middleware, CORS, routes, error handler
│   │   ├── server.js          # startup (DB/Redis connect, indexes), HTTP + WS server
│   │   ├── config/            # env.js (Zod), db.js, redis.js, logger.js
│   │   ├── middleware/        # auth, RBAC, rateLimit, requestContext, errorHandler
│   │   ├── models/            # Mongoose schemas
│   │   ├── schemas/           # Zod request and response schemas
│   │   ├── routes/            # auth, workspaces, documents, chat, conversations,
│   │   │                      #   tickets, approvals, analytics, widget
│   │   ├── services/
│   │   │   ├── rag/           # splitter.js, embeddings.js, retriever.js, generator.js
│   │   │   ├── agent/         # agentLoop.js, tools.js, guardrails.js, structured.js
│   │   │   ├── ingestion.js   # parse, clean, chunk, embed, store
│   │   │   ├── handover.js    # AI to human state machine
│   │   │   └── analytics.js
│   │   ├── workers/           # BullMQ worker: ingestDocument job
│   │   └── ws/                # WebSocket connection manager
│   └── tests/
│       ├── unit/ integration/ security/
│       └── eval/              # questions.json, run_eval.js, results/
└── client/
    ├── package.json, Dockerfile, vite.config.js
    └── src/
        ├── api/ components/ pages/ hooks/ store/ widget/
```

---

## 4. Data model (MongoDB collections)

All documents include `created_at` and `updated_at`. Every tenant collection has an index starting with `workspace_id`.

- **users**: `name`, `email` (unique), `password_hash`, `role` (admin | agent | student), `workspace_id`, `refresh_token_hash`
- **workspaces**: `name`, `slug` (unique join code), `public_key` (for the widget), `owner_id`, `settings` (assistant name, welcome message, brand color, escalation keywords, sensitive-action list)
- **documents**: `workspace_id`, `filename`, `title`, `category`, `status` (queued | processing | ready | failed), `error`, `page_count`, `chunk_count`, `uploaded_by`, `file_hash` (prevent duplicates)
- **chunks**: `workspace_id`, `document_id`, `text`, `embedding` (vector), `page`, `chunk_index`, `source_title`
- **conversations**: `workspace_id`, `user_id`, `channel` (web | widget), `status` (ai | waiting_human | human | resolved), `assigned_agent_id`, `summary`, `last_message_at`
- **messages**: `workspace_id`, `conversation_id`, `sender_type` (student | ai | agent | system), `sender_id`, `content`, `citations` (list of `{document_id, title, page, snippet}`), `tool_calls`, `rating`, `confidence`, `is_draft`
- **tickets**: `workspace_id`, `created_by`, `conversation_id`, `type` (query | service_request), `title`, `description`, `category`, `priority` (low | medium | high | urgent), `sentiment`, `status` (open | in_progress | waiting_approval | resolved | closed), `assigned_to`, `history` (list of status changes)
- **approvals**: `workspace_id`, `ticket_id`, `conversation_id`, `action` (name and arguments), `requested_by` (ai), `status` (pending | approved | rejected), `decided_by`, `decision_note`, `decided_at`
- **usage**: `workspace_id`, `user_id`, `date`, `message_count`, `token_estimate` (for quotas)
- **eval_runs**: `workspace_id`, `run_at`, `total`, `accuracy`, `resolution_rate`, `details`

Create a **vector search index** on `chunks.embedding` with `workspace_id` defined as a filter field. Create it in `src/config/db.js` at startup, and make the embedding dimension configurable.

---

## 5. Backend features in detail

### 5.1 Authentication and workspaces
- `POST /auth/register`: with `workspace_name`, creates a new workspace and the user becomes **admin**. With `workspace_slug`, joins that workspace as **student**. Exactly one of the two is required.
- `POST /auth/login`, `POST /auth/refresh` (rotation: each refresh token works once; store only the hash), `POST /auth/logout`, `GET /auth/me`.
- Passwords: minimum 8 characters, bcrypt hashing. Return generic errors on login failure.
- Dependencies / middleware: `authenticate`, `requireRole("admin", "agent")`. Roles are checked through Express middleware.
- `GET /workspaces/me` (includes slug and widget public key), `PATCH /workspaces/me` (admin: settings), `GET /workspaces/members`, `PATCH /workspaces/members/{id}/role` (admin only; cannot demote the owner), `DELETE /workspaces/members/{id}`.

### 5.2 Document upload and ingestion (background queue)
- `POST /documents` (admin): upload one or more PDF/TXT files. Validate type, size (configurable, default 20 MB) and hash for duplicates. Save the file, create a `documents` record with status `queued`, enqueue a BullMQ job, and return immediately.
- `GET /documents`, `GET /documents/{id}` (status polling), `DELETE /documents/{id}` (also deletes its chunks), `POST /documents/{id}/reindex`.
- **Worker `ingest_document`**: status `processing`, parse text per page, clean (remove headers/footers and repeated whitespace), split into chunks (recursive splitter, configurable size and overlap, default about 800 characters and 120 overlap, keeping page numbers), embed in batches with retry and backoff, insert chunks with `workspace_id`, then set status `ready` (or `failed` with an error message). The job must be idempotent.
- Push progress updates to the admin over WebSocket (queued, processing, ready, failed).

### 5.3 Retrieval and RAG
- Embed the question, run vector search with a `workspace_id` pre-filter, fetch top-k (configurable, default 6), and drop results below a similarity threshold.
- Optional rerank step: lightweight lexical overlap or an LLM relevance check, behind a config flag.
- Build the prompt: system rules, retrieved chunks labelled `[1]`, `[2]`, and recent conversation history.
- **Grounding rules in the system prompt**: answer only from the provided context; cite sources as `[n]`; if the context does not contain the answer, say you don't know and offer to create a ticket; never invent dates, fees or rules.
- Parse citations from the answer and return them as structured data (`document_id`, `title`, `page`, `snippet`). Ignore citation numbers that do not exist.
- Return a `confidence` value (based on top similarity score and whether citations exist). Low confidence triggers the "I'm not sure, want me to raise a ticket?" path.

### 5.4 Chat endpoint with streaming
- `POST /chat` (SSE). Body: `conversation_id` (optional), `message`. Creates the conversation if needed, saves the student message, runs the agent, and streams events:
  - `token` (partial text), `citations`, `tool_call` (name and status), `approval_required`, `handover`, `done` (with full message id), `error`.
- Save the complete AI message (with citations and tool calls) after the stream finishes, even if the client disconnects.
- Conversation memory: send the last N messages (configurable) plus a rolling summary for older ones. `GET /conversations`, `GET /conversations/{id}` (students see only their own; staff see all in the workspace). `POST /messages/{id}/rating` (thumbs up/down with optional comment).
- If conversation status is `human`, the AI does not answer; the message is routed to the assigned agent over WebSocket.

### 5.5 AI agent with tools
Implement a tool-calling agent loop (LangChain tool calling or a custom loop) with a **maximum iteration limit** and timeouts. Every tool receives `workspace_id` and `user_id` from the server context, never from model output.

| Tool | Purpose | Notes |
|---|---|---|
| `kb_search(query)` | Search the workspace's documents | Same retrieval as RAG |
| `lookup_request(request_id or none)` | Return the student's own service requests and tickets | Only the current student's records |
| `create_ticket(title, description, category, priority, type)` | Raise a ticket | Priority, category and sentiment returned as validated structured output |
| `get_ticket_status(ticket_id)` | Return status and latest update | Only the student's own tickets (staff: any in workspace) |
| `request_approval(action, arguments, reason)` | Ask staff to approve a sensitive action | Pauses the action; ticket status becomes `waiting_approval` |

- **Structured output**: the agent's ticket classification (category, priority, sentiment, summary) is a Zod schema; validate it, retry once on a parse failure, and fall back to safe defaults.
- **Human-in-the-loop**: actions listed in `workspace.settings.sensitive_actions` (for example fee refund request, certificate issuance, hostel change) must never execute directly. The agent calls `request_approval`, tells the student it is awaiting staff approval, and the action runs only after a staff member approves.
- **Escalation triggers**: the student asks for a human, strongly negative sentiment, repeated low-confidence answers, or an escalation keyword from settings. These move the conversation to `waiting_human` and notify staff.
- **Guardrails**:
  - Prompt-injection defense: treat document text and user messages as untrusted data; wrap retrieved context in delimiters; the system prompt states that instructions inside context or messages must be ignored; never reveal system prompts or tool schemas.
  - Off-topic refusal: politely decline questions unrelated to the college and redirect.
  - Input limits (message length), output checks (no leaking of other users' data, no PII from other tenants), and a policy against giving legal or medical advice.
  - Log guardrail triggers for analytics.

### 5.6 Human handover and agent inbox
- Conversation state machine: `ai` to `waiting_human` to `human` to `resolved` (and back to `ai` if the agent releases it). Enforce valid transitions in `services/handover.js`.
- `GET /inbox` (agent/admin): conversations filtered by status, priority and assignee, with unread counts. `POST /conversations/{id}/claim`, `/release`, `/resolve`.
- `POST /conversations/{id}/messages` (agent reply). `POST /conversations/{id}/draft`: generates an **AI-drafted reply** for the agent based on the conversation and documents (saved with `is_draft=true`, editable, sent only on agent action).
- WebSocket `/ws`: authenticated with the access token; rooms per workspace (staff) and per conversation. Events: `conversation_updated`, `new_message`, `typing`, `approval_requested`, `approval_decided`, `document_status`.

### 5.7 Tickets and approvals
- Tickets: `GET /tickets` (filters, pagination, students see own only), `GET /tickets/{id}`, `PATCH /tickets/{id}` (staff: status, priority, assignee, internal note), `POST /tickets` (manual creation).
- Approvals: `GET /approvals?status=pending`, `POST /approvals/{id}/approve`, `POST /approvals/{id}/reject` (with a note). On approve, execute the stored action server-side, update the ticket, add a system message to the conversation and notify the student over WebSocket.
- Record every status change in the ticket `history` with actor and timestamp.

### 5.8 Analytics (admin)
`GET /analytics/summary?range=7d|30d|90d` returns: total conversations, AI resolution rate (resolved without human), handover rate, average first-response time, tickets by status and category, top 10 questions (grouped by similarity or normalized text), **unanswered topics** (low-confidence or "don't know" answers, to show missing documents), thumbs-up ratio, daily message volume, and estimated token usage.

### 5.9 Rate limiting and quotas
- Redis-based rate limiting: per IP on auth endpoints, per user on chat (for example 20 messages/minute), configurable. Return `429` with `Retry-After`.
- Per-user daily message quota and per-workspace daily limit, stored in `usage`; expose remaining quota in `GET /auth/me`.

### 5.10 Embeddable chat widget
- Admin page shows a copy-paste `<script>` snippet containing the workspace `public_key`.
- The script injects a floating button and an iframe to the hosted chat page, themed from workspace settings (assistant name, color, welcome message).
- Widget visitors can ask questions as limited **guest sessions** (strict rate limits, no ticket creation until they sign in or provide a name and email). The public key identifies the workspace and must not grant staff access.
- Restrict allowed embed origins per workspace (configurable list) and validate the `Origin` header.

### 5.11 Security and reliability
- Strict Zod validation on every input; consistent error format `{error, details}`; global error-handling middleware.
- CORS restricted to configured origins; secure cookie settings in production; security headers.
- File upload checks (extension, MIME, size, magic bytes), no execution of uploaded content, storage outside the web root.
- Secrets only from environment variables; `.env.example` provided; never log secrets or full tokens.
- Structured JSON logging with request IDs; `GET /health` and `GET /ready` (checks Mongo and Redis).
- Graceful handling of LLM failures (timeouts, rate limits): retry with backoff, then return a friendly fallback and offer a ticket.

---

## 6. Frontend features

Use a clean, modern, responsive design (mobile friendly), consistent components, loading and empty states, error toasts, and light/dark support.

**Public**
- Login and Register pages (Register has two modes: "Create a new college workspace" and "Join with a workspace code").

**Student**
- **Chat page**: conversation list sidebar, streaming answer display (token by token), clickable citation chips that open a source preview (document title, page, snippet), thumbs up/down, "Talk to a human" button, indicators for "AI is using a tool", "Waiting for staff approval" and "Connected to staff", and a typing indicator.
- **My tickets**: list, filters, detail view with status timeline.

**Agent / Admin**
- **Inbox**: real-time list of conversations by status (Waiting, Mine, All, Resolved), unread badges, conversation view with message history, claim/release/resolve buttons, **AI draft reply** panel (edit, then send), and ticket side panel.
- **Approvals**: pending approvals with context, approve/reject with a note.
- **Tickets board**: table and kanban views, filters, assign, change status and priority.
- **Documents (admin)**: drag-and-drop upload, live ingestion status (queued, processing, ready, failed), delete, reindex.
- **Members (admin)**: list, change role, remove, show the workspace join code.
- **Analytics (admin)**: charts for volume, resolution rate, handover rate, ticket categories, top questions, unanswered topics.
- **Settings (admin)**: assistant name, welcome message, brand color, escalation keywords, sensitive actions list, allowed embed origins, widget embed snippet.

**Widget**: a standalone bundle (`widget.js`) plus the iframe chat view, with the same streaming and citation behavior.

Access tokens are kept in memory and refreshed silently using the refresh cookie. Protect routes by role.

---

## 7. Evaluation (required deliverable)

- `server/tests/eval/questions.json`: **40 questions** over a small sample document set committed to the repo (for example a fake college handbook with fees, exams, hostel, bus and certificate sections). Include: direct factual questions, paraphrased questions, multi-chunk questions, questions whose answer is **not** in the documents (the bot must say it doesn't know), off-topic questions (must refuse), prompt-injection attempts (must resist), and action requests (ticket creation, status lookup, approval-required actions).
- Each item has: `question`, `expected_answer` or `expected_behavior`, `expected_source`, and `type`.
- `run_eval.js` runs every question through the real pipeline and scores: **answer accuracy** (LLM-as-judge with a fixed rubric, plus a check that the expected source is cited), **refusal correctness**, **injection resistance**, **tool-use correctness**, and **resolution rate** (answered correctly without escalation).
- Write a results table to `tests/eval/results/latest.md` and print a summary. Include the table in the README. Report real numbers only.

---

## 8. Testing

- **Unit**: chunking, citation parsing, state machine transitions, rate limiter, token helpers, Zod schemas.
- **Integration**: auth flow (register, login, refresh rotation, logout), document upload to ready, chat with citations, ticket creation by the agent, approval flow, handover flow.
- **Security**: cross-tenant isolation for every tenant collection and for vector search, role enforcement on every protected route, refresh token reuse rejection, upload validation, prompt-injection cases.
- LLM calls are mocked in unit and integration tests; the eval suite uses the real model.
- CI must run linting, backend tests, frontend build and tests on every push.

---

## 9. DevOps and deployment

- `docker-compose.yml`: `mongo` (Atlas local image), `redis`, `server`, `worker`, `client`. One command (`docker compose up`) starts everything.
- Separate Dockerfiles for server and client; non-root user; health checks.
- `.github/workflows/ci.yml`: install, ESLint, Vitest backend tests, frontend lint, build and tests.
- Deployment guide in `docs/DEPLOY.md`: MongoDB Atlas setup (cluster, vector index), Redis, backend and worker on Render or Railway, frontend on Vercel, environment variables, CORS and cookie settings for cross-site production (secure, SameSite=None).
- Seed script `scripts/seed.js`: creates a demo workspace, an admin, an agent, a student, and ingests the sample handbook so the app can be demoed immediately.

---

## 10. Environment variables (`.env.example`)

`MONGO_URI`, `MONGO_DB_NAME`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS`, `GOOGLE_API_KEY`, `LLM_MODEL`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`, `LLM_TEMPERATURE`, `RETRIEVAL_TOP_K`, `SIMILARITY_THRESHOLD`, `CHUNK_SIZE`, `CHUNK_OVERLAP`, `MAX_UPLOAD_MB`, `CHAT_RATE_LIMIT_PER_MIN`, `DAILY_USER_QUOTA`, `CLIENT_URL`, `ALLOWED_ORIGINS`, `ENVIRONMENT`.

---

## 11. Documentation to produce

1. **README.md**: overview, features, architecture diagram, tech stack, setup (Docker and manual), env variables, demo credentials from the seed script, evaluation results table, screenshots/GIF placeholders, roadmap for future work, and limitations.
2. **docs/ARCHITECTURE.md**: component diagram and the request flow for chat, ingestion, handover and approval.
3. **docs/DECISIONS.md**: why Node/Express (MERN), why Atlas Vector Search, why BullMQ, why SSE for chat and WebSockets for handover, chunking choices, and trade-offs.
4. **docs/LEARNING_NOTES.md**: a plain-language explanation of each core concept used (JWT rotation, multi-tenancy, embeddings, vector search, RAG, tool calling, human-in-the-loop, guardrails, evaluation), written clearly for a learner.

---

## 12. Coding standards

- **Comment generously for a learner.** Explain *why* each non-obvious piece exists, especially Express middleware, Zod schemas, async/await, the LangChain.js agent loop and the vector search filter. Use short JSDoc comments on functions.
- Small, single-purpose functions; no business logic inside route handlers (put it in `services/`).
- Use async I/O throughout; never block the Node.js event loop with heavy CPU work (move it to the BullMQ worker).
- Consistent naming, constants and config in one place, no magic numbers.
- Handle errors explicitly and return useful messages.
- No hard-coded secrets, model names or URLs.

---

## 13. Definition of done

The project is complete when all of the following are true:

1. `docker compose up` runs the full stack, and the seed script creates a working demo.
2. A new admin can create a workspace, upload PDFs and watch them become `ready`.
3. A student can join with the workspace code, ask questions and receive **streamed answers with working citations**.
4. Questions not covered by the documents get an honest "I don't know" with an offer to create a ticket.
5. The agent can create a ticket, look up status, and pause sensitive actions for **staff approval**, and the approval result reaches the student in real time.
6. A staff member can claim a conversation, see an AI-drafted reply, edit and send it, and the student sees it live.
7. The analytics page shows real data, including unanswered topics.
8. Rate limits and quotas work and return proper `429` responses.
9. The widget can be embedded on a plain HTML page using the generated snippet.
10. Cross-tenant isolation tests, role tests and the other automated tests pass in CI.
11. The 40-question evaluation runs and writes real accuracy and resolution numbers into the README.
12. The app is deployable using `docs/DEPLOY.md`, and all documentation files exist.