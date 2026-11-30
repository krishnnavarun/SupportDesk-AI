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
