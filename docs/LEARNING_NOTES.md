# SupportDesk AI — Learning Notes

Plain-language explanations of every core backend, database, and AI concept used in this project.

---

## Phase 1: Express & Infrastructure Foundations

### 1. How an Express App Flows (`app.js` + `server.js`)
Think of Express as an **assembly line** of middleware functions:
1. Request enters `helmet()` (adds browser security headers).
2. `cors()` checks if the frontend origin (`http://localhost:5173`) is allowed.
3. `express.json()` parses incoming JSON bodies into `req.body`; `cookieParser()` reads cookies into `req.cookies`.
4. `requestContext` gives the request a unique `X-Request-ID` and starts a timer.
5. Your route (`health.routes.js`) handles the request and sends `res.json(...)`.
6. If anything throws or calls `next(err)`, `errorHandler` catches it at the end and returns `{ "error": "...", "details": ... }`.

### 2. Why `app.js` and `server.js` are Separate Files
- **`app.js`** builds the Express app (`createApp()`). It does NOT call `.listen()`.
- **`server.js`** connects MongoDB and Redis, creates the vector index, and starts `.listen(8000)`.
- **Benefit**: In tests (`healthAndConfig.test.js`), Supertest tests `createApp()` directly in memory—fast and clean!

### 3. `AsyncLocalStorage` (`config/logger.js`)
- When 10 students call `/chat` simultaneously, their `console.log` lines get mixed together.
- Node's `AsyncLocalStorage` keeps a per-request `{ requestId }` automatically attached across every `await` inside that request, so every JSON log line shows which request produced it.

### 4. Zod Environment Validation (`config/env.js`)
- `process.env.PORT` is always a string in Node (`"8000"`). `z.coerce.number()` converts it to `8000` and checks rules once at startup.

### 5. MongoDB Atlas Vector Search Pre-Filter (`config/db.js`)
- In `ensureVectorIndex()`, we create `chunks_vector_index` on `chunks.embedding` with `workspace_id` marked as `"type": "filter"`.
- Later in Phase 5, when a student from College A asks a question, MongoDB filters down to **College A's chunks first** before measuring vector similarity—guaranteeing College B's PDFs can never leak into College A's answer.

---

## Phase 2: Auth, JWT Rotation & Multi-Tenant Workspaces

### 1. Why Two Tokens (Access + Refresh)?
- **Access Token (15 minutes)**: Sent in `Authorization: Bearer <token>`, stored only in React memory (never `localStorage`). Short lifetime limits damage if leaked.
- **Refresh Token (7 days)**: Stored in an `httpOnly` cookie that browser JavaScript cannot read. Used only at `POST /auth/refresh` to silently obtain a new access token.

### 2. Refresh Token Rotation & Reuse Detection (`auth.service.js`)
- Every time `/auth/refresh` succeeds, the old refresh token becomes **single-use dead**: its SHA-256 hash in MongoDB is atomically swapped (`findOneAndUpdate`) with a brand-new token's hash (each token has a unique `jti`).
- If an attacker replays an already-used token, the hash no longer matches—so the server immediately wipes `refresh_token_hash = null` to lock out the compromised session!

### 3. Express Auth & RBAC Middleware (`middleware/auth.js`)
- `authenticate` verifies the Bearer JWT, queries MongoDB by both `_id` and `workspace_id` from the token, and attaches `req.user`.
- `requireRole("admin")` checks `req.user.role` and returns `403 Forbidden` if unauthorized.
- **Golden Rule**: `req.user.workspaceId` ALWAYS comes from the verified JWT—never from `req.body` or URL params.

---

## Phase 3: React Shell & Silent Refresh Auth Flow

### 1. Why Silent Refresh on Page Reload?
- Because `accessToken` lives in Zustand memory (not `localStorage`), pressing `F5` wipes React's memory.
- On app startup (`App.jsx`), `bootstrapSession()` calls `POST /auth/refresh` with `credentials: "include"`. The browser automatically attaches the `httpOnly` cookie, and our Express server returns a fresh 15-minute `access_token` seamlessly!

### 2. Why `refreshInFlight` Mutex Matters
- Remember from Phase 2: every refresh token can only be used **once**.
- If two components simultaneously fail with `401` and both call `/auth/refresh`, the second one would look like token theft! Storing the active `Promise` in `refreshInFlight` guarantees only one refresh request hits the backend.

### 3. Role-Protected Routing (`ProtectedRoute.jsx`)
- Routes are wrapped in `<ProtectedRoute allowedRoles={["admin"]} />` so students cannot visit `/documents`, `/members`, `/analytics`, or `/settings`—and even if someone bypasses React UI, the Express `requireRole("admin")` middleware still enforces it on the server.

---

## Phase 4: Document Upload, Chunking, Embeddings & BullMQ

### 1. Why a Background Queue (BullMQ)?
- Embedding a 50-page college handbook with Gemini takes several seconds. If `POST /documents` waited for that, the browser request could time out.
- Instead, `POST /documents` validates the file, saves it safely outside the web root, stores status `"queued"` in MongoDB, drops a job into **Redis (BullMQ)**, and returns `202 Accepted` immediately!

### 2. Magic-Byte File Validation (`ingestion.service.js`)
- Never trust a filename extension alone (someone can rename `virus.exe` to `fees.pdf`).
- Every `.pdf` upload must start with `%PDF-`, and `.txt` uploads cannot contain binary NUL (`0x00`) bytes. We also compute a SHA-256 `file_hash` to block duplicate uploads inside the same college workspace.

### 3. Chunking & Embeddings (`splitter.js` + `embeddings.js`)
- **Cleaning**: Repeated headers/footers across pages are stripped so embeddings capture real answers, not boilerplate page numbers.
- **Recursive splitting**: `RecursiveCharacterTextSplitter` breaks text into ~800-character chunks with 120-character overlap (so sentences at boundaries aren't cut in half), keeping each chunk's `page` number.
- **Embeddings**: LangChain's `GoogleGenerativeAIEmbeddings` turns each chunk into a 768-number vector (`embedding`) representing its meaning, stored in MongoDB `chunks`.
- **Idempotency**: Before inserting chunks, the worker deletes any old chunks for that `document_id`, so retrying a failed job never creates duplicates.

---

## Phase 5: Retrieval-Augmented Generation (RAG), Citations & SSE

### 1. Why Pre-Filter `workspace_id` Inside `$vectorSearch`?
- If you searched all colleges first and filtered afterwards in JavaScript, College B's chunks could crowd out College A's top-6 slots.
- Putting `filter: { workspace_id: ObjectId(workspaceId) }` inside `$vectorSearch` forces MongoDB Atlas to scan **only** the current student's college chunks.

### 2. How Grounded Citations Work (`generator.js`)
1. Retrieved chunks are numbered `[1]`, `[2]`, ... inside `<retrieved_context>` delimiters.
2. Gemini is instructed to answer **only** from those excerpts and cite `[1]`, `[2]` inline.
3. `parseCitations()` extracts `[n]`, drops invalid numbers, and saves `{ document_id, title, page, snippet }` on the AI message in MongoDB.
4. Clicking a citation chip in React opens the exact page number and text snippet!

### 3. Saving Messages Even If the User Closes the Tab
- `POST /chat` tracks `req.on("close")`. If a student closes their browser mid-stream, `handleChatTurn()` stops writing SSE bytes to `res` **but finishes reading the Gemini stream and saves the complete AI reply to MongoDB** so conversation history never breaks.

---

## Phase 6: AI Agent, Tool Calling, Structured Output & Guardrails

### 1. How a Tool-Calling Agent Loop Works (`agentLoop.js`)
1. **Input Guardrails** check for prompt injection, medical/legal advice, or message length limits before the LLM is even called.
2. **Escalation Triggers** check if the student asked for a human, hit workspace `escalation_keywords`, sounded strongly frustrated, or got 2 low-confidence replies in a row.
3. **The Loop (`MAX_AGENT_ITERATIONS = 5`)**:
   - We bind our 5 tools (`model.bindTools(tools)`) so Gemini can either reply in text OR return `tool_calls` (like `kb_search` or `create_ticket`).
   - Whenever Gemini requests a tool, our server runs the JavaScript tool function, attaches the result as a `ToolMessage`, and sends it back to Gemini until it produces a final grounded answer.

### 2. Structured Output with Zod (`structured.js`)
- When creating a ticket, `model.withStructuredOutput(ticketClassificationSchema)` asks Gemini to fill out a strict `{ category, priority, sentiment, summary }` JSON shape.
- If parsing fails, we retry once, then fall back to safe defaults (`category: "general"`, `priority: "medium"`) so ticket creation never crashes.

### 3. Human-in-the-Loop (`request_approval`)
- Actions like `fee_refund`, `certificate_issuance`, or `hostel_change` never run automatically. Instead, `request_approval` creates a `Ticket` (`waiting_approval`) + a pending `Approval` record and notifies staff over WebSockets.

---

## Phase 7: Human Handover, Agent Inbox, Tickets & Approvals

### 1. Conversation State Machine (`handover.service.js`)
- Conversations follow clear transitions: `ai` $\rightarrow$ `waiting_human` $\rightarrow$ `human` $\rightarrow$ `resolved` (or released back from `human` $\rightarrow$ `ai`).
- While status is `human`, `chat.service.js` skips calling the AI agent completely and forwards student messages directly to staff over `/ws`!

### 2. Real-Time Multi-Room WebSockets (`wsServer.js`)
- Each connected user joins `user:<workspaceId>:<userId>`.
- Staff also join `staff:<workspaceId>`, and active chat viewers join `conv:<workspaceId>:<convId>`.
- When staff claim a chat, send a reply, or approve a pending action, Redis Pub/Sub broadcasts `new_message`, `conversation_updated`, and `approval_decided` live to both staff and the student.

### 3. Ticket Audit History (`ticket.service.js`)
- Every status, priority, or assignee change pushes a `{ status, note, actor_id, actor_role, changed_at }` entry into `ticket.history` so both students and admins have a full timeline.

---

## Phase 8: Analytics, Rate Limiting, Quotas & Embeddable Widget

### 1. Why Both Rate Limiting (Redis) AND Daily Quotas (MongoDB)?
- **Rate Limiting (`rateLimit.js`)** stops sudden bursts (e.g., 20 messages/minute) using fast in-memory Redis counters and returns HTTP `429` with a `Retry-After` header.
- **Daily Quotas (`quota.service.js`)** protect your Gemini API bill across an entire day (e.g., 100 messages/day per student and 1,000/day per college) stored in the `usage` collection.

### 2. Unanswered Topics Analytics (`analytics.service.js`)
- Beyond counting total chats, we group student questions where the AI returned low confidence (`< 0.5`) or "I don't know" into **Unanswered Topics**—telling the college admin *which missing PDFs to upload next*!

### 3. How the Embeddable Widget Works (`widget.js` + `WidgetChatPage.jsx`)
- A college website adds one `<script src=".../widget.js" data-public-key="pk_...">` tag.
- `widget.js` fetches theme settings from `GET /widget/config`, draws a floating button in the college's brand color, and opens an `<iframe>` to `/widget`.
- `public_key` **never** grants staff access—guests can ask read-only RAG questions and must enter a name + email before creating a support ticket.

### 4. Why LangChain Makes Switching Chat Models Easy (`createChatModel`)
- Our RAG generator, tool-calling agent, ticket classifier (`withStructuredOutput`), and draft generator all talk to a single `createChatModel()` factory in `generator.js`.
- Changing from Gemini (`ChatGoogleGenerativeAI`) to Groq (`ChatGroq` via `@langchain/groq`) only required swapping the model class inside `createChatModel()`—while keeping `GoogleGenerativeAIEmbeddings` for vector search because Groq only serves LLM inference and not embeddings.
