SupportDesk AI

An AI-powered, multi-tenant helpdesk built for colleges. Admins upload college documents, students ask questions and get answers with cited sources, and an AI agent creates and tracks tickets. When the AI can't help, human staff take over.

Status: In development. See the roadmap for what is done and what is next.

Problem

Students ask the same questions again and again: fees, exams, hostel, bus timings, certificates. The answers are scattered across PDFs and circulars, and staff answer them manually. SupportDesk AI answers the repeated questions automatically from the college's own documents and passes real cases to humans.

Features

Core

Multi-tenant workspaces (one per college) with isolated data
Role-based access: admin, agent (staff), student
JWT authentication with refresh tokens
PDF upload and background ingestion (parse, chunk, embed, store)
RAG answers with source citations, filtered per workspace
Streaming responses (Server-Sent Events) and conversation memory

AI agent

Tool calling: kb_search, lookup_request, create_ticket, get_ticket_status, request_approval
Structured output (category, priority, sentiment) validated with Pydantic
Human approval for sensitive actions
Guardrails: prompt-injection defence and off-topic refusal

Human layer

Agent inbox with AI-drafted replies
Real-time handover from AI to a human (WebSockets)
Admin analytics: top questions, resolution rate, unanswered topics

Quality

Evaluation set of 40 questions with accuracy and resolution rate
Docker, CI, and a live deployment with an embeddable chat widget
How it works
Student question
      |
      v
Auth (JWT) --> workspace + role
      |
      v
Embed question --> Vector search (this workspace only)
      |
      v
LLM + retrieved chunks --> answer with citations (streamed)
      |
      +--> needs an action? --> Agent calls a tool (create_ticket, ...)
      |
      +--> can't answer? --> ticket created --> staff inbox
Tech stack
Layer	Technology
Frontend	React, Tailwind CSS
Backend	FastAPI, Pydantic, Uvicorn
Database	MongoDB Atlas (data + Vector Search)
AI	LangChain, Gemini
Queue	Redis
Real-time	WebSockets, SSE
DevOps	Docker, GitHub Actions
Project structure (planned)
supportdesk-ai/
├── client/                 # React app: chat, inbox, admin, widget
├── server/
│   ├── app/
│   │   ├── routers/        # auth, workspaces, documents, chat, tickets, analytics
│   │   ├── models/         # database models
│   │   ├── schemas/        # Pydantic request/response models
│   │   ├── services/       # ingestion, retrieval, agent, tools
│   │   ├── core/           # config, security, dependencies
│   │   └── main.py
│   └── tests/eval/         # evaluation questions + runner
├── docker-compose.yml
└── .github/workflows/
Getting started
bash
# 1. Clone
git clone https://github.com/krishnnavarun/supportdesk-ai.git
cd supportdesk-ai

# 2. Start MongoDB and Redis
docker compose up -d

# 3. Backend
cd server
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env            # add your keys
uvicorn app.main:app --reload

# 4. Frontend
cd ../client
npm install
npm run dev

API docs are available at http://localhost:8000/docs once the server is running.

Environment variables
Variable	Description
MONGO_URI	MongoDB connection string
REDIS_URL	Redis connection string
JWT_ACCESS_SECRET	Secret for access tokens
JWT_REFRESH_SECRET	Secret for refresh tokens
GOOGLE_API_KEY	Gemini API key
CLIENT_URL	Frontend URL (for CORS)
Roadmap
[ ] Auth, workspaces, and roles
[ ] React shell (login, register, chat UI)
[ ] PDF upload and ingestion pipeline
[ ] RAG with citations and per-workspace filtering
[ ] Streaming responses and conversation memory
[ ] Agent with tools and structured output
[ ] Human approval flow
[ ] Agent inbox and real-time handover
[ ] Admin analytics
[ ] Embeddable chat widget
[ ] Rate limiting and usage quotas
[ ] Evaluation script and results
[ ] Docker, CI, and deployment
Evaluation

Results will be added here once the evaluation set is complete (40 questions: accuracy and resolution rate).

What I'm learning

This is a learning-by-building project. Key topics: multi-tenancy, JWT refresh-token rotation, embeddings and vector search, RAG, tool-calling agents, human-in-the-loop design, and evaluating LLM applications.

Author

Krishnavarun K: BE CSE, Sri Eshwar College of Engineering GitHub: @krishnnavarun

License

To be decided.
