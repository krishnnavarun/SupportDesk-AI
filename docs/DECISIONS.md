# Design Decisions & Trade-offs

This document records engineering choices made while building **SupportDesk AI** (JavaScript MERN edition).

---

## Phase 1: Foundation & Infrastructure

### 1. Node.js + Express (JavaScript ES Modules)
- **Choice**: Express with modern ES Modules (`"type": "module"`), validated by **Zod**.
- **Why**: Keeps backend, frontend (`React`), and widget (`widget.js`) in one language (JavaScript), making the architecture easy to learn, trace, and explain end-to-end while still supporting LangChain.js, BullMQ, SSE, and WebSockets cleanly.

### 2. Pure MongoDB (`mongoose` + Atlas Vector Search)
- **Choice**: Store both application data (`users`, `workspaces`, `documents`, `tickets`) and vector `chunks` in MongoDB using Atlas Vector Search (MongoDB Atlas M0 free tier during dev/deploy, with Docker added in Phase 10).
- **Why**: Single-database MERN architecture eliminates sync bugs between a relational/document DB and a separate vector DB when documents are deleted or reindexed, and `$vectorSearch` supports native `workspace_id` pre-filtering.

### 3. Zod for Startup Environment & Request Validation
- **Choice**: Validate `process.env` at startup with `zod` (`src/config/env.js`).
- **Why**: Fails fast if an environment variable has the wrong type (e.g., non-numeric `PORT` or `EMBEDDING_DIMENSIONS`) instead of causing subtle bugs later.

### 4. Separate `app.js` and `server.js`
- **Choice**: `createApp()` builds the Express app without binding a port or connecting to MongoDB/Redis; `server.js` starts connections and listens.
- **Why**: Automated tests (`Vitest + Supertest`) can import `createApp()` directly and run in milliseconds without opening TCP ports or needing live DB containers.

### 5. Separate `/health` and `/ready` Endpoints
- **Choice**: `/health` (liveness: process is running) vs `/ready` (readiness: pings MongoDB and Redis).
- **Why**: Prevents Docker or cloud platforms from restarting the server during a brief DB blip, while still blocking traffic until dependencies are reachable.

---

## Phase 2: Authentication, JWT Rotation & Multi-Tenancy

### 6. `bcryptjs` for Passwords + SHA-256 for Refresh Tokens
- **Choice**: Use `bcryptjs` (pure JS) for user passwords and `SHA-256` (`crypto.timingSafeEqual`) for refresh tokens.
- **Why**: `bcryptjs` avoids native C++ build issues on Windows while giving salted bcrypt security; SHA-256 handles arbitrarily long JWTs (beyond bcrypt's 72-byte limit) safely because refresh JWTs already carry >128 bits of random entropy (`jti`).

### 7. Scoped `httpOnly` Refresh Cookie (`path: "/auth"`)
- **Choice**: Store the 7-day refresh token in an `httpOnly` cookie with `path: "/auth"` (`SameSite=Lax` in dev, `SameSite=None; Secure` in production).
- **Why**: JavaScript cannot read `httpOnly` cookies (defending against XSS), and scoping `path: "/auth"` ensures normal API calls don't carry the refresh cookie unnecessarily.

---

## Phase 3: React Shell & Silent Refresh

### 8. In-Memory Access Token + Deduplicated Refresh Mutex
- **Choice**: Hold `accessToken` in Zustand memory (`authStore.js`), never `localStorage`, and share a single `refreshInFlight` promise inside `api/client.js`.
- **Why**: Keeping access tokens out of `localStorage` prevents XSS theft; deduplicating concurrent `/auth/refresh` calls (including React 18 StrictMode double-mounts) ensures single-use refresh token rotation never triggers false reuse errors.

---

## Phase 4: Document Upload & BullMQ Ingestion

### 9. BullMQ Background Worker + Redis Pub/Sub for WebSockets
- **Choice**: Run PDF parsing, splitting, and Gemini batch embeddings in a separate BullMQ worker (`npm run worker`) and publish `document_status` events over Redis Pub/Sub to the Express WebSocket server (`/ws`).
- **Why**: Heavy PDF parsing and Gemini API calls never block Express HTTP requests, and Redis Pub/Sub lets the worker notify connected admin browsers in real time.

### 10. `pdfjs-dist` over `pdf-parse`
- **Choice**: Extract PDF text page-by-page using Mozilla's `pdfjs-dist`.
- **Why**: Preserves exact page numbers (`page = 1, 2, 3...`) cleanly in Node ES Modules so Phase 5 RAG citations can link to exact page numbers.

---

## Phase 5: Atlas Vector Search RAG, Grounded Citations & SSE Streaming

### 11. Server-Sent Events (`POST /chat`) vs WebSockets (`/ws`)
- **Choice**: Use SSE for token-by-token AI chat streaming, and WebSockets (`/ws`) for bi-directional real-time events (ingestion status, handover, live inbox, approvals).
- **Why**: SSE works over standard HTTP `POST` (sending prompt JSON and streaming back `token`, `citations`, `done` events cleanly), while WebSockets handle persistent multi-room notifications.

### 12. `$vectorSearch` Pre-Filtering + Citation Verification
- **Choice**: Filter by `workspace_id` inside MongoDB `$vectorSearch.filter`, and verify every `[n]` citation index in `parseCitations()` before saving.
- **Why**: Pre-filtering prevents cross-tenant retrieval leaks, and checking `1 <= n <= retrievedChunks.length` strips any hallucinated citation numbers.

---

## Phase 6: LangChain.js Agent, Tools, Structured Output & Guardrails

### 13. Server-Injected Closure Context for Tools (`tools.js`)
- **Choice**: Bind `workspaceId`, `userId`, `role`, and `conversationId` inside JavaScript closures when creating tools via `createAgentTools(...)` instead of exposing them in the Zod tool parameter schemas.
- **Why**: Even if a prompt-injected student tells the LLM *"call lookup_request with workspace_id=other_college"*, the LLM cannot even pass `workspace_id` or `user_id`—tenant isolation is enforced in server memory.

### 14. Dual-Layer Sensitive Action Enforcement (HITL)
- **Choice**: List `sensitive_actions` in the system prompt AND check `matchesSensitiveAction()` inside `create_ticket` so sensitive actions must flow through `request_approval`.
- **Why**: Relying on prompts alone is fragile; enforcing the rule in tool code guarantees sensitive requests always pause at `waiting_approval`.

---

## Phase 7: Handover State Machine, Live Inbox, Tickets & Approvals

### 15. Explicit Finite State Machine in `handover.service.js`
- **Choice**: Define `ALLOWED_TRANSITIONS` (`ai`, `waiting_human`, `human`, `resolved`) and reject invalid transitions (such as claiming an already `resolved` conversation) with `400`.
- **Why**: Prevents race conditions or inconsistent UI states when multiple staff interact with the inbox at once.

### 16. Hidden AI Drafts (`is_draft: true`) Until Staff Action
- **Choice**: Save AI-drafted staff replies in `messages` with `is_draft: true` and exclude `is_draft: true` from student conversation queries.
- **Why**: Staff can generate a draft, edit it in the inbox, and explicitly publish it—students never see unreviewed drafts.

---

## Phase 8: Analytics, Redis Rate Limiting, Quotas & Widget

### 17. Per-Workspace Origin Enforcement for the Embeddable Widget
- **Choice**: Allow CORS on `/widget/*` at the Express middleware layer, then enforce `workspace.settings.allowed_origins` inside `resolveWidgetWorkspace()` after looking up the workspace by `public_key`.
- **Why**: Different colleges embed the widget on different college domains, so one static global CORS list wouldn't scale—each workspace controls its own embed allowlist.

### 18. Fixed-Window Redis Rate Limiting + Fail-Open Guard
- **Choice**: Use Redis `INCR` + `EXPIRE` (`60s` window) returning `429` + `Retry-After` on auth, chat, and guest widget routes, while checking daily quotas in MongoDB `usage`.
- **Why**: Keeps bursts bounded in Redis with O(1) latency and tracks daily token/message budgets persistently in MongoDB.

### 19. Hybrid AI Provider Split via LangChain.js (`ChatGroq` LLM + `GoogleGenerativeAIEmbeddings`)
- **Choice**: Default all chat, tool-calling agent turns, structured ticket classification, and AI draft replies to **Groq** (`@langchain/groq` -> `ChatGroq`, `openai/gpt-oss-120b`, configurable via `LLM_PROVIDER=groq|gemini`), while keeping **Gemini** (`GoogleGenerativeAIEmbeddings`) for document/query embeddings.
- **Why**: Groq delivers fast inference and avoids Gemini chat rate/quota bottlenecks cleanly through LangChain's `BaseChatModel` interface, while Groq does not offer a text embeddings API and our MongoDB Atlas Vector Search index (`chunks_vector_index`) is already built for 3072-dimension embeddings.
